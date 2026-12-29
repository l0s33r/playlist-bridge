// Official API only: no backend, cookies, scraped endpoints, private keys or audio.
export function parsePlaylistLink(value) {
  let u; try {u=new URL(value.trim())} catch {throw Error('Paste an HTTPS playlist link.')}
  if(u.protocol!=='https:'||u.username||u.password||u.port)throw Error('Use an official HTTPS playlist link.');
  let m;
  if(u.hostname==='open.spotify.com'&&(m=u.pathname.match(/^\/(?:intl-[a-z]{2}\/)?playlist\/([A-Za-z0-9]{22})\/?$/)))return {provider:'spotify',id:m[1]};
  if(u.hostname==='music.apple.com'&&(m=u.pathname.match(/^\/([a-z]{2})\/playlist\/[^/]+\/(pl\.[a-zA-Z0-9_-]{1,128})\/?$/)))return {provider:'apple',storefront:m[1],id:m[2]};
  if(['music.yandex.ru','music.yandex.com','music.yandex.kz'].includes(u.hostname)){
    // Current shared playlists use a UUID (sometimes preceded by a playlist-kind
    // prefix), while previously shared links still use username + numeric ID.
    const uuid='[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}';
    const modern=new RegExp('^/playlists/(?:(?:lk|ar|ps)\\.)?'+uuid+'/?
  throw Error('Unsupported playlist link. Open shared short links in your browser and copy the full playlist address.');
}
const prefix='playlist-bridge.pending.v2';
const random = () => [...crypto.getRandomValues(new Uint8Array(32))].map(n=>n.toString(16).padStart(2,'0')).join('');
export async function createSpotifyAuth({clientId,playlist,redirect,target,region,language}) {
  if(!/^[a-f0-9]{32}$/i.test(clientId))throw Error('Enter your registered Spotify application Client ID (not its secret).');
  const verifier=random(), nonce=random();
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  const challenge=btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
  const q=new URLSearchParams({client_id:clientId,response_type:'code',redirect_uri:redirect,scope:'playlist-read-private playlist-read-collaborative',state:nonce,code_challenge_method:'S256',code_challenge:challenge});
  const pending={clientId,id:playlist.id,redirect,target,region,language,nonce,verifier,created:Date.now()};
  return {pending,authorization:'https://accounts.spotify.com/authorize?'+q};
}
export function savePending(pending,storage=sessionStorage){storage.setItem(prefix,JSON.stringify(pending))}
export function takePending(query,redirect,storage=sessionStorage,now=Date.now()){
  const serialized=storage.getItem(prefix);storage.removeItem(prefix);
  let p;try{p=JSON.parse(serialized)}catch{throw Error('Invalid OAuth state. Start again.')}
  if(!p||p.redirect!==redirect||p.nonce!==query.get('state')||!Number.isFinite(p.created)||now-p.created>600000||p.created>now)throw Error('Expired or invalid OAuth state. Start again.');
  if(query.has('error'))throw Error('Spotify permission was declined or unavailable.');
  if(!query.get('code'))throw Error('Spotify did not return an authorization code.');
  return p;
}
async function request(url,options,fetcher){
  const r=await fetcher(url,{...options,credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
  if(!r.ok){
    if(r.status===429)throw Error('Provider rate limit. Wait and try again.');
    if([401,403,404].includes(r.status))throw Error('Provider denied access or the playlist is not available to this app/account ('+r.status+').');
    throw Error('Provider request failed ('+r.status+').');
  }
  return r.json();
}
export async function exchangeSpotify(p,code,fetcher=fetch){
  const body=new URLSearchParams({client_id:p.clientId,grant_type:'authorization_code',code,redirect_uri:p.redirect,code_verifier:p.verifier});
  const result=await request('https://accounts.spotify.com/api/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body},fetcher);
  if(typeof result.access_token!=='string'||!result.access_token)throw Error('Spotify did not issue an access token.');
  return result.access_token;
}
export async function spotifyTracks(id,token,fetcher=fetch){
  if(!/^[A-Za-z0-9]{22}$/.test(id))throw Error('Invalid Spotify ID.');
  const root='https://api.spotify.com/v1/playlists/'+id;
  const options={headers:{Authorization:'Bearer '+token}};
  const meta=await request(root+'?fields=name',options,fetcher);
  let offset=0,items=[],pages=0;
  while(offset<10000){
    if(++pages>250)throw Error('Playlist pagination exceeded the request limit.');
    const page=await request(root+'/items?limit=50&offset='+offset,options,fetcher);
    if(!Array.isArray(page.items))throw Error('Unexpected Spotify playlist response.');
    if(!page.items.length&&page.next)throw Error('Spotify pagination did not advance.');
    items.push(...page.items.map(x=>x.item??x.track).filter(Boolean).filter(x=>x.type==='track'||!x.type));
    offset+=page.items.length;
    if(!page.next)break;
    if(offset>=10000)throw Error('Playlist exceeds the 10,000-item workspace limit.');
  }
  return {playlists:[{name:meta.name||'Spotify playlist',tracks:items.map(x=>({title:x.name,artists:x.artists,album:x.album?.name,duration_ms:x.duration_ms,isrc:x.external_ids?.isrc,url:x.external_urls?.spotify}))}]};
}
export async function appleTracks(link,token,fetcher=fetch){
  if(!/^[a-z]{2}$/.test(link.storefront)||!/^pl\.[a-zA-Z0-9_-]{1,128}$/.test(link.id))throw Error('Invalid Apple Music playlist.');
  if(!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)||token.length>4096)throw Error('Enter an authorized Apple Music developer JWT, not an Apple account password or user session token.');
  const path='/v1/catalog/'+link.storefront+'/playlists/'+link.id;
  const root='https://api.music.apple.com', options={headers:{Authorization:'Bearer '+token}};
  const meta=await request(root+path+'?include=tracks',options,fetcher);
  const plist=meta.data?.[0];
  if(!plist)throw Error('Playlist not found in the selected storefront.');
  let page=plist.relationships?.tracks??await request(root+path+'/tracks',options,fetcher),items=[],visited=new Set();
  while(true){
    if(!Array.isArray(page.data))throw Error('Unexpected Apple Music playlist response.');
    items.push(...page.data);
    if(items.length>10000)throw Error('Playlist exceeds the 10,000-item workspace limit.');
    if(!page.next)break;
    let next=new URL(page.next,root);
    if(next.origin!==root||next.pathname!==path+'/tracks'||visited.has(next.href)||visited.size>=200)throw Error('Unsafe or repeated pagination URL.');
    visited.add(next.href);page=await request(next.href,options,fetcher);
  }
  return {playlists:[{name:plist.attributes?.name||'Apple Music playlist',tracks:items.filter(x=>x.type==='songs').map(x=>{const a=x.attributes??{};return {title:a.name,artist:a.artistName,album:a.albumName,duration_ms:a.durationInMillis,isrc:a.isrc,url:a.url}})}]};
},'i');
    const legacy=/^\/users\/[A-Za-z0-9_.@%+-]+\/playlists\/\d+\/?$/;
    if(modern.test(u.pathname)||legacy.test(u.pathname))return {provider:'yandex',url:u.origin+u.pathname};
  }
  throw Error('Unsupported playlist link. Open shared short links in your browser and copy the full playlist address.');
}
const prefix='playlist-bridge.pending.v2';
const random = () => [...crypto.getRandomValues(new Uint8Array(32))].map(n=>n.toString(16).padStart(2,'0')).join('');
export async function createSpotifyAuth({clientId,playlist,redirect,target,region,language}) {
  if(!/^[a-f0-9]{32}$/i.test(clientId))throw Error('Enter your registered Spotify application Client ID (not its secret).');
  const verifier=random(), nonce=random();
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  const challenge=btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
  const q=new URLSearchParams({client_id:clientId,response_type:'code',redirect_uri:redirect,scope:'playlist-read-private playlist-read-collaborative',state:nonce,code_challenge_method:'S256',code_challenge:challenge});
  const pending={clientId,id:playlist.id,redirect,target,region,language,nonce,verifier,created:Date.now()};
  return {pending,authorization:'https://accounts.spotify.com/authorize?'+q};
}
export function savePending(pending,storage=sessionStorage){storage.setItem(prefix,JSON.stringify(pending))}
export function takePending(query,redirect,storage=sessionStorage,now=Date.now()){
  const serialized=storage.getItem(prefix);storage.removeItem(prefix);
  let p;try{p=JSON.parse(serialized)}catch{throw Error('Invalid OAuth state. Start again.')}
  if(!p||p.redirect!==redirect||p.nonce!==query.get('state')||!Number.isFinite(p.created)||now-p.created>600000||p.created>now)throw Error('Expired or invalid OAuth state. Start again.');
  if(query.has('error'))throw Error('Spotify permission was declined or unavailable.');
  if(!query.get('code'))throw Error('Spotify did not return an authorization code.');
  return p;
}
async function request(url,options,fetcher){
  const r=await fetcher(url,{...options,credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
  if(!r.ok){
    if(r.status===429)throw Error('Provider rate limit. Wait and try again.');
    if([401,403,404].includes(r.status))throw Error('Provider denied access or the playlist is not available to this app/account ('+r.status+').');
    throw Error('Provider request failed ('+r.status+').');
  }
  return r.json();
}
export async function exchangeSpotify(p,code,fetcher=fetch){
  const body=new URLSearchParams({client_id:p.clientId,grant_type:'authorization_code',code,redirect_uri:p.redirect,code_verifier:p.verifier});
  const result=await request('https://accounts.spotify.com/api/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body},fetcher);
  if(typeof result.access_token!=='string'||!result.access_token)throw Error('Spotify did not issue an access token.');
  return result.access_token;
}
export async function spotifyTracks(id,token,fetcher=fetch){
  if(!/^[A-Za-z0-9]{22}$/.test(id))throw Error('Invalid Spotify ID.');
  const root='https://api.spotify.com/v1/playlists/'+id;
  const options={headers:{Authorization:'Bearer '+token}};
  const meta=await request(root+'?fields=name',options,fetcher);
  let offset=0,items=[],pages=0;
  while(offset<10000){
    if(++pages>250)throw Error('Playlist pagination exceeded the request limit.');
    const page=await request(root+'/items?limit=50&offset='+offset,options,fetcher);
    if(!Array.isArray(page.items))throw Error('Unexpected Spotify playlist response.');
    if(!page.items.length&&page.next)throw Error('Spotify pagination did not advance.');
    items.push(...page.items.map(x=>x.item??x.track).filter(Boolean).filter(x=>x.type==='track'||!x.type));
    offset+=page.items.length;
    if(!page.next)break;
    if(offset>=10000)throw Error('Playlist exceeds the 10,000-item workspace limit.');
  }
  return {playlists:[{name:meta.name||'Spotify playlist',tracks:items.map(x=>({title:x.name,artists:x.artists,album:x.album?.name,duration_ms:x.duration_ms,isrc:x.external_ids?.isrc,url:x.external_urls?.spotify}))}]};
}
export async function appleTracks(link,token,fetcher=fetch){
  if(!/^[a-z]{2}$/.test(link.storefront)||!/^pl\.[a-zA-Z0-9_-]{1,128}$/.test(link.id))throw Error('Invalid Apple Music playlist.');
  if(!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)||token.length>4096)throw Error('Enter an authorized Apple Music developer JWT, not an Apple account password or user session token.');
  const path='/v1/catalog/'+link.storefront+'/playlists/'+link.id;
  const root='https://api.music.apple.com', options={headers:{Authorization:'Bearer '+token}};
  const meta=await request(root+path+'?include=tracks',options,fetcher);
  const plist=meta.data?.[0];
  if(!plist)throw Error('Playlist not found in the selected storefront.');
  let page=plist.relationships?.tracks??await request(root+path+'/tracks',options,fetcher),items=[],visited=new Set();
  while(true){
    if(!Array.isArray(page.data))throw Error('Unexpected Apple Music playlist response.');
    items.push(...page.data);
    if(items.length>10000)throw Error('Playlist exceeds the 10,000-item workspace limit.');
    if(!page.next)break;
    let next=new URL(page.next,root);
    if(next.origin!==root||next.pathname!==path+'/tracks'||visited.has(next.href)||visited.size>=200)throw Error('Unsafe or repeated pagination URL.');
    visited.add(next.href);page=await request(next.href,options,fetcher);
  }
  return {playlists:[{name:plist.attributes?.name||'Apple Music playlist',tracks:items.filter(x=>x.type==='songs').map(x=>{const a=x.attributes??{};return {title:a.name,artist:a.artistName,album:a.albumName,duration_ms:a.durationInMillis,isrc:a.isrc,url:a.url}})}]};
}