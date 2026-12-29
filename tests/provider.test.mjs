import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parsePlaylistLink,createSpotifyAuth,savePending,takePending,exchangeSpotify,spotifyTracks,appleTracks} from '../provider.mjs';
const id='0123456789012345678901';
const resp=(data,status=200)=>({ok:status===200,status,json:async()=>data});
test('strict link parsing',()=>{
assert.deepEqual(parsePlaylistLink('https://open.spotify.com/intl-ru/playlist/'+id+'?si=secret'),{provider:'spotify',id});
assert.deepEqual(parsePlaylistLink('https://music.apple.com/us/playlist/fiction/pl.example'),{provider:'apple',storefront:'us',id:'pl.example'});
assert.equal(parsePlaylistLink('https://music.yandex.ru/users/example/playlists/123').provider,'yandex');
for(const x of ['https://open.spotify.com.evil/playlist/'+id,'http://open.spotify.com/playlist/'+id,'https://evil@open.spotify.com/playlist/'+id,'https://open.spotify.com:444/playlist/'+id])assert.throws(()=>parsePlaylistLink(x));});
test('modern public Yandex links, legacy links and regional Apple links',()=>{
 const fixtures=[
 ['https://music.yandex.ru/playlists/c6d6c277-ba3a-dbe4-88f8-76da502fa02c?utm_source=share','https://music.yandex.ru/playlists/c6d6c277-ba3a-dbe4-88f8-76da502fa02c'],
 ['https://music.yandex.ru/playlists/lk.71baaa42-0bf5-4183-8bb6-85de810301cb','https://music.yandex.ru/playlists/lk.71baaa42-0bf5-4183-8bb6-85de810301cb'],
 ['https://music.yandex.ru/playlists/ar.fd6e0fdc-3ae7-47bb-9c91-8e4bd737f8f0','https://music.yandex.ru/playlists/ar.fd6e0fdc-3ae7-47bb-9c91-8e4bd737f8f0'],
 ['https://music.yandex.kz/playlists/ps.6a098c6c-be76-4e0f-813a-8963bab7c78e','https://music.yandex.kz/playlists/ps.6a098c6c-be76-4e0f-813a-8963bab7c78e'],
 ['https://music.yandex.ru/users/music-blog/playlists/2542?utm_source=share','https://music.yandex.ru/users/music-blog/playlists/2542']
 ];
 for(const [input,url] of fixtures)assert.deepEqual(parsePlaylistLink(input),{provider:'yandex',url});
 assert.deepEqual(parsePlaylistLink('https://music.apple.com/ru/playlist/%D1%85%D0%B8%D1%82%D1%8B/pl.9ab8947a745d4f1ca98f3b533ac646a0'),{provider:'apple',storefront:'ru',id:'pl.9ab8947a745d4f1ca98f3b533ac646a0'});
 for(const input of ['https://music.yandex.ru/playlists/not-a-uuid','https://music.yandex.ru.evil.test/playlists/c6d6c277-ba3a-dbe4-88f8-76da502fa02c','https://music.yandex.ru/playlists/c6d6c277-ba3a-dbe4-88f8-76da502fa02c/other','https://spotify.link/abc','https://music.yandex.ru/users/example/playlists'])assert.throws(()=>parsePlaylistLink(input));
});
test('PKCE state one shot and token endpoint only',async()=>{
const redirect='https://example.com/';const {pending,authorization}=await createSpotifyAuth({clientId:'a'.repeat(32),playlist:{id},redirect,target:'apple'});
const url=new URL(authorization);assert.equal(url.origin,'https://accounts.spotify.com');assert.equal(url.searchParams.get('code_challenge_method'),'S256');assert.notEqual(url.searchParams.get('code_challenge'),pending.verifier);
const m=new Map(),storage={setItem:(k,v)=>m.set(k,v),getItem:k=>m.get(k),removeItem:k=>m.delete(k)};
savePending(pending,storage);assert.throws(()=>takePending(new URLSearchParams({state:'bad',code:'yes'}),redirect,storage));assert.equal(m.size,0);
savePending(pending,storage);assert.throws(()=>takePending(new URLSearchParams({state:pending.nonce,code:'yes'}),redirect,storage,pending.created+600001));assert.equal(m.size,0);
savePending(pending,storage);assert.equal(takePending(new URLSearchParams({state:pending.nonce,code:'yes'}),redirect,storage).id,id);assert.equal(m.size,0);
assert.equal(await exchangeSpotify(pending,'yes',async(url,o)=>{assert.equal(url,'https://accounts.spotify.com/api/token');assert.equal(o.credentials,'omit');assert.equal(o.redirect,'error');assert.equal(o.body.get('code_verifier'),pending.verifier);return resp({access_token:'synthetic'})}),'synthetic');
});
test('Spotify pagination metadata only and no arbitrary next host',async()=>{const seen=[];let result=await spotifyTracks(id,'synthetic',async(url,o)=>{seen.push(url);assert.ok(url.startsWith('https://api.spotify.com/'));assert.equal(o.headers.Authorization,'Bearer synthetic');if(url.endsWith('fields=name'))return resp({name:'Fiction'});if(url.endsWith('offset=0'))return resp({items:[{item:{type:'track',name:'Window',artists:[{name:'Example'}],preview_url:'never-returned'}}],next:'https://evil.test/'});return resp({items:[{track:{type:'episode',name:'skip'}}],next:null})});assert.equal(seen.length,3);assert.equal(result.playlists[0].tracks[0].title,'Window');assert.equal(result.playlists[0].tracks[0].preview_url,undefined);assert.equal(result.playlists[0].tracks.length,1);
await assert.rejects(spotifyTracks(id,'synthetic',async()=>resp({},429)),/rate limit/);});
test('Apple public catalog pagination and hostile redirects rejected',async()=>{
const link={storefront:'us',id:'pl.example'};
const token='a.b.c';
let n=0;const result=await appleTracks(link,token,async(url,o)=>{assert.ok(url.startsWith('https://api.music.apple.com/'));assert.equal(o.credentials,'omit');n++;return n===1?resp({data:[{attributes:{name:'Fiction'},relationships:{tracks:{data:[{type:'songs',attributes:{name:'Window',artistName:'Example',previews:[{url:'ignored'}]}}],next:'/v1/catalog/us/playlists/pl.example/tracks?offset=1'}}}]}):resp({data:[{type:'music-videos',attributes:{name:'skip'}}]})});
assert.equal(n,2);assert.equal(result.playlists[0].tracks[0].title,'Window');assert.equal(result.playlists[0].tracks[0].previews,undefined);
await assert.rejects(appleTracks(link,token,async()=>resp({data:[{relationships:{tracks:{data:[],next:'https://evil.test/'}}}]})),/Unsafe/);
});