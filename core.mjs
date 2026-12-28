// Playlist Bridge — deterministic, local metadata processing.
export const MAX_BYTES = 8 * 1024 * 1024;
export const MAX_TRACKS = 10000;
const clean = (v,max=500) => typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,' ').replace(/\s+/gu,' ').trim().slice(0,max) : '';
const str = (...values) => values.find(v=>typeof v==='string'&&v.trim()) || '';
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const artistsName = v => Array.isArray(v) ? v.map(a=>typeof a==='string'?a:a?.name).filter(a=>typeof a==='string').join(', ') : (typeof v==='string'?v:'');
export function normalize(v) {
  return clean(v).normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
export function normalISRC(v) {
  const s=clean(v,30).replace(/[\s-]/g,'').toUpperCase();
  return /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(s)?s:'';
}
export function safeTrackURL(value) {
  const text=clean(value,1200);
  const uri=text.match(/^spotify:track:([A-Za-z0-9]{22})$/);
  if(uri)return 'https://open.spotify.com/track/'+uri[1];
  try{
    const u=new URL(text);
    if(u.protocol!=='https:'||u.username||u.password||u.port)return '';
    const path=u.pathname;
    if(u.hostname==='open.spotify.com' && /^\/(?:intl-[a-z]{2}\/)?track\/[A-Za-z0-9]{22}\/?$/.test(path)){
      return 'https://open.spotify.com/track/'+path.split('/').filter(Boolean).at(-1);
    }
    if(u.hostname==='music.apple.com' && /^\/[a-z]{2}\/(?:song|album)\/[^/]+\/\d+\/?$/i.test(path)){
      if(path.includes('/album/') && !/^\d+$/.test(u.searchParams.get('i')||''))return '';
      return u.origin+path+(/^\d+$/.test(u.searchParams.get('i')||'')?'?i='+u.searchParams.get('i'):'');
    }
    if((u.hostname==='music.yandex.ru'||u.hostname==='music.yandex.com') && /^\/(?:album\/\d+\/)?track\/\d+\/?$/.test(path))return u.origin+path;
  }catch{}
  return '';
}
function duration(value,unit='ms'){
  if(typeof value==='string'&&/^\d{1,3}:\d{2}(?::\d{2})?$/.test(value.trim())){
    const p=value.trim().split(':').map(Number);
    const s=p.reduce((sum,x)=>sum*60+x,0);
    return s>0&&s<=43200?s*1000:null;
  }
  if((typeof value!=='number'&&typeof value!=='string')||!String(value).trim())return null;
  const n=Number(value)*(unit==='s'?1000:1);
  return Number.isFinite(n)&&n>0&&n<=43200000?Math.round(n):null;
}
export function canonicalTrack(raw) {
  if(typeof raw==='string') return parseLine(raw);
  if(!object(raw))return null;
  if((Object.hasOwn(raw,'ts')&&Object.hasOwn(raw,'ms_played'))||(Object.hasOwn(raw,'endTime')&&Object.hasOwn(raw,'msPlayed')))return null;
  // Account exports and public metadata JSON use wrappers of different shapes.
  if(raw.episode || raw.type==='episode'||raw.type==='episodes'||raw.type==='podcasts'||raw.type==='audiobooks'||raw.type==='music-videos'||raw.type==='library-music-videos')return null;
  let r=raw;
  if(Object.hasOwn(raw,'track'))r=object(raw.track)?raw.track:(object(raw.localTrack)?raw.localTrack:null);
  else if(object(raw.item))r=raw.item;
  if(!object(r)||['episode','episodes','podcast','audiobook','music-videos','library-music-videos'].includes(r.type))return null;
  if(object(r.attributes))r={...r,...r.attributes};
  const title=clean(str(r.title,r.trackName,r.track_name,r.name,r.Name,r.master_metadata_track_name));
  if(!title)return null;
  const artist=clean(str(r.artist,r.artistName,r.artist_name,r.Artist,r.master_metadata_album_artist_name,artistsName(r.artist),artistsName(r.artists),artistsName(r.artistNames)));
  const album=clean(str(typeof r.album==='string'?r.album:r.album?.name,r.albumName,r.album_name,r.Album,r.master_metadata_album_album_name));
  const isrc=normalISRC(str(r.isrc,r.ISRC,r.external_ids?.isrc));
  let durationMs=null;
  for(const val of [r.durationMs,r.duration_ms,r.durationMillis,r.durationInMillis,r.totalTime,r['Total Time']]){
    durationMs=duration(val);
    if(durationMs!==null)break;
  }
  if(durationMs===null)durationMs=duration(r.durationSeconds??r.duration_seconds??r.duration??r.Time,'s');
  const url=safeTrackURL(str(r.url,r.trackUri,r.track_uri,r.uri,r.spotify_track_uri,r.external_urls?.spotify,r.URL));
  return {title,artist,album,isrc,durationMs,url};
}
export function parseLine(line) {
  const t=clean(line,1000);
  if(!t||t.startsWith('#')||/^(?:https?:\/\/|spotify:|file:)/i.test(t))return null;
  // Only explicit, spaced separators, never a hyphen within an artist name.
  const m=t.match(/^(.+?)\s+(?:—|–|-|\|)\s+(.+)$/u);
  return {title:clean(m?m[2]:t),artist:clean(m?m[1]:''),album:'',isrc:'',durationMs:null,url:''};
}
function delimiterFor(text) {
  let quote=false,counts={',':0,';':0,'\t':0};
  for(let i=0;i<Math.min(text.length,20000);i++){
    const c=text[i];
    if(c==='"'){if(quote&&text[i+1]==='"')i++;else quote=!quote;}
    else if(!quote&&(c==='\n'||c==='\r'))break;
    else if(!quote&&Object.hasOwn(counts,c))counts[c]++;
  }
  return Object.keys(counts).sort((a,b)=>counts[b]-counts[a])[0];
}
export function parseDelimited(text,delimiter=delimiterFor(text)) {
  if(![',',';','\t'].includes(delimiter))throw new Error('Unsupported separator.');
  const rows=[];let row=[],field='',inQuote=false,closed=false;
  const pushField=()=>{row.push(field);field='';closed=false; if(row.length>160)throw new Error('Too many columns.');};
  const pushRow=()=>{pushField(); if(row.some(x=>x.trim()))rows.push(row); row=[]; if(rows.length>MAX_TRACKS+1)throw new Error('More than 10,000 rows. Split the file.');};
  for(let i=0;i<text.length;i++){
    let c=text[i];
    if(inQuote){
      if(c==='"'){
        if(text[i+1]==='"'){field+='"';i++;}
        else{inQuote=false;closed=true;}
      }else field+=c;
    }else if(c===delimiter)pushField();
    else if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;pushRow();}
    else if(c==='"'&&!field&&!closed)inQuote=true;
    else if(closed){if(!/\s/u.test(c))throw new Error('Unexpected text after quoted field.');}
    else field+=c;
    if(field.length>100000)throw new Error('A field is too large.');
  }
  if(inQuote)throw new Error('Unclosed quoted field.');
  if(row.length||field||closed)pushRow();
  return rows;
}
const headerAliases={
 title:['title','name','song','song title','song name','track','track title','track name','название','название трека','трек','композиция'],
 artist:['artist','artists','artist name','artist names','artist name s','artist s','track artists','исполнитель','исполнители','артист'],
 album:['album','album title','album name','альбом'],
 isrc:['isrc'],
 durationMs:['duration ms','duration in ms','duration milliseconds','durationms','total time','ms'],
 durationSeconds:['duration','duration s','duration seconds','time','длительность','время'],
 url:['url','uri','track url','track uri','spotify uri','spotify id url','spotify track uri','source url','link','ссылка']
};
const headerKey=v=>normalize(v).replace(/_/g,' ');
function looksDelimited(text){
  const first=text.split(/\r\n|\r|\n/,1)[0];
  if(!/[,;\t]/.test(first))return false;
  return first.split(/[,;\t]/).some(v=>headerAliases.title.includes(headerKey(v)));
}
function csvGroup(text,name){
  const rows=parseDelimited(text);
  if(!rows.length)throw new Error('No CSV/TSV rows found.');
  const h=rows[0].map(headerKey);
  const map={};
  for(const [field,aliases] of Object.entries(headerAliases))map[field]=h.findIndex(v=>aliases.includes(v));
  if(map.title<0)throw new Error('A CSV/TSV file needs a Title, Track Name or Name column.');
  return {name,items:rows.slice(1).map(row=>Object.fromEntries(Object.entries(map).filter(([,i])=>i>=0).map(([k,i])=>[k,row[i]??''])))};
}
function childArray(value){
  if(Array.isArray(value))return value;
  if(!object(value))return null;
  for(const v of [value.tracks,value.items,value.data,value.songs,value.library,value.playlistItems]){
    if(Array.isArray(v))return v;
    if(object(v)&&Array.isArray(v.items))return v.items;
    if(object(v)&&Array.isArray(v.data))return v.data;
  }
  return null;
}
function jsonGroups(raw,name){
  const list=Array.isArray(raw?.playlists)?raw.playlists:null;
  if(list){
    if(list.length>500)throw new Error('More than 500 playlists in this file.');
    return list.map((p,i)=>({name:clean(str(p?.name,p?.title,p?.playlistName,p?.playlist),150)||'Playlist '+(i+1),items:childArray(p)||[]}));
  }
  const arr=childArray(raw);
  if(!arr)throw new Error('JSON must contain tracks, items, data, or playlists.');
  if(Array.isArray(raw)&&raw.length&&raw.every(p=>object(p)&&childArray(p)!==null))return raw.map((p,i)=>({name:clean(str(p.name,p.title),150)||'Playlist '+(i+1),items:childArray(p)}));
  return [{name:clean(str(raw?.playlist,raw?.name,raw?.title),150)||name,items:arr}];
}
function plistValue(node,depth=0,counter={n:0}){
  if(!node||depth>18||++counter.n>500000)throw new Error('XML is too complex.');
  const children=Array.from(node.children||[]);
  if(node.localName==='dict'){
    if(children.length%2!==0)throw new Error('Malformed Apple XML dictionary.');
    const out=Object.create(null);
    for(let i=0;i<children.length;i+=2){
      if(children[i].localName!=='key')throw new Error('Malformed Apple XML key.');
      out[children[i].textContent]=plistValue(children[i+1],depth+1,counter);
    }
    return out;
  }
  if(node.localName==='array')return children.map(n=>plistValue(n,depth+1,counter));
  if(node.localName==='string'||node.localName==='date')return node.textContent;
  if(node.localName==='integer'||node.localName==='real')return Number(node.textContent);
  if(node.localName==='true')return true;
  if(node.localName==='false')return false;
  return null;
}
export function parseAppleXML(text,Parser=globalThis.DOMParser){
  if(!Parser)throw new Error('Apple XML requires a browser.');
  // Strip just Apple's well-known external plist declaration; reject every
  // other DTD/entity declaration. No external entity or network resolution.
  const safe=text.replace(/<!DOCTYPE\s+plist\s+PUBLIC\s+"-\/\/Apple(?: Computer)?\/\/DTD PLIST 1\.0\/\/EN"\s+"https?:\/\/www\.apple\.com\/DTDs\/PropertyList-1\.0\.dtd"\s*>/i,'');
  if(/<!DOCTYPE|<!ENTITY/i.test(safe))throw new Error('Unsupported XML declaration.');
  const doc=new Parser().parseFromString(safe,'application/xml');
  if(doc.getElementsByTagName('parsererror').length||doc.documentElement?.localName!=='plist')throw new Error('Invalid Apple Music XML.');
  const root=plistValue(doc.documentElement.children[0]);
  if(!object(root)||!object(root.Tracks))throw new Error('This XML has no Apple Music Tracks dictionary.');
  const tracks=root.Tracks;
  const playlists=Array.isArray(root.Playlists)?root.Playlists.filter(p=>Array.isArray(p?.['Playlist Items'])):[];
  if(playlists.length>500)throw new Error('More than 500 playlists in this file.');
  if(playlists.length)return playlists.map((p,i)=>({name:clean(p.Name,150)||'Playlist '+(i+1),
    items:p['Playlist Items'].map(item=>tracks[String(item?.['Track ID'])]||null)}));
  return [{name:'Apple Music library',items:Object.values(tracks)}];
}
function plainGroups(text,name){
  const lines=text.split(/\r\n|\r|\n/);
  // M3U extended playlists: use only human-readable EXTINF metadata.
  if(lines.some(x=>/^#EXTM3U\b/i.test(x)||/^#EXTINF:/i.test(x))){
    return [{name,items:lines.filter(x=>/^#EXTINF:/i.test(x)).map(x=>x.replace(/^#EXTINF:[^,]*,/,''))}];
  }
  return [{name,items:lines.filter(x=>x.trim()&&!x.trim().startsWith('#'))}];
}
export function parseImport(raw,fileName='Playlist',Parser=globalThis.DOMParser) {
  if(typeof raw!=='string')throw new Error('Expected a text metadata file.');
  if(raw.length>MAX_BYTES||new TextEncoder().encode(raw).length>MAX_BYTES)throw new Error('File exceeds 8 MiB. Split it first.');
  const text=raw.replace(/^\uFEFF/,'').trim();
  if(!text)throw new Error('No metadata to import.');
  const ext=(fileName.match(/\.([^.]+)$/)?.[1]||'').toLowerCase();
  const name=clean(fileName.replace(/\.[^.]+$/,''),150)||'Playlist';
  let groups,plan=null;
  if(ext==='json'||/^[\[{]/.test(text)){
    try{const data=JSON.parse(text);groups=jsonGroups(data,name);if(object(data)&&data.schema==='playlist-bridge/v1'&&['spotify','apple','yandex','other'].includes(data.source)&&['spotify','apple','yandex'].includes(data.target)&&Array.isArray(data.tracks)){plan={source:data.source,target:data.target};}}catch(e){throw new Error(e instanceof SyntaxError?'Invalid JSON. Check that you selected a playlist export.':e.message);}
  }else if(ext==='xml'||/^<\?xml|^<plist/i.test(text)){
    groups=parseAppleXML(text,Parser);
  }else if(ext==='csv'||ext==='tsv'||looksDelimited(text)){
    groups=[csvGroup(text,name)];
  }else if(ext==='m3u'||ext==='m3u8'||ext==='txt'||ext===''||!['json','xml'].includes(ext)){
    groups=plainGroups(text,name);
  }
  let total=0,skipped=0;
  const result=[];
  for(const g of groups||[]){
    if(!Array.isArray(g.items))continue;
    total+=g.items.length;
    if(total>MAX_TRACKS)throw new Error('More than 10,000 metadata rows. Split the export.');
    const tracks=[];
    for(const rawTrack of g.items){
      const track=canonicalTrack(rawTrack);
      if(track){if(plan&&rawTrack.confirmed_added===true)track.confirmedAdded=true;tracks.push(track);}else skipped++;
    }
    if(tracks.length)result.push({name:g.name,tracks});
  }
  if(!result.length)throw new Error('No usable tracks. Import metadata, not audio or bare streaming links.');
  return {groups:result,skipped,plan};
}
function titleArtist(t) {return normalize(t.title)+'\u0001'+normalize(t.artist);}
function metadataKey(t){
  if(!normalize(t.artist))return '';
  return 'meta:'+titleArtist(t)+'\u0001'+normalize(t.album)+'\u0001'+(t.durationMs===null?'?':Math.round(t.durationMs/1000));
}
export function makeRows(tracks) {
  const seen=new Map();
  return tracks.map((track,i)=>{
    const key=track.isrc?'isrc:'+track.isrc:metadataKey(track);
    const prev=key&&seen.has(key)?seen.get(key):null;
    const conflict=prev!==null&&track.durationMs!==null&&tracks[prev].durationMs!==null&&Math.abs(track.durationMs-tracks[prev].durationMs)>5000;
    const duplicateOf=conflict?null:prev;
    if(key&&prev===null)seen.set(key,i);
    return {id:i,track,duplicateOf,done:track.confirmedAdded===true,excluded:false,candidate:null};
  });
}
function softTitle(v){
  return normalize(clean(v).replace(/\s*[\[(][^\])]*(?:live|remaster(?:ed)?|remix|version|edit|acoustic|demo|mono|stereo|instrumental)[^\])]*[\])]\s*$/i,'').replace(/\s+-\s+(?:live|remaster(?:ed)?|remix|version|edit|acoustic|demo|mono|stereo|instrumental).*$/i,''));
}
function add(map,key,v){
  if(!key)return;const bucket=map.get(key)||{values:[],total:0};bucket.total++;if(bucket.values.length<128)bucket.values.push(v);map.set(key,bucket);
}
export function buildIndex(tracks){
  const isrc=new Map(),exact=new Map(),soft=new Map(),title=new Map();
  tracks.forEach((t,i)=>{const v={track:t,index:i};add(isrc,t.isrc,v);if(normalize(t.artist)){
    add(exact,titleArtist(t),v);add(soft,softTitle(t.title)+'\u0001'+normalize(t.artist),v);
  }add(title,normalize(t.title),v);});
  return {isrc,exact,soft,title};
}
function badISRC(a,b){return a.isrc&&b.isrc&&a.isrc!==b.isrc;}
function durationGap(a,b){return a.durationMs!==null&&b.durationMs!==null?Math.abs(a.durationMs-b.durationMs):null;}
function orderCandidates(t,values){
  const score=x=>(normalize(t.album)&&normalize(t.album)===normalize(x.track.album)?4:0)+(durationGap(t,x.track)!==null&&durationGap(t,x.track)<=3000?3:0)+(x.track.url?1:0);
  return values.slice().sort((a,b)=>score(b)-score(a)||a.index-b.index).slice(0,8);
}
export function findMatch(t,index){
  if(!index)return {status:'unchecked',candidates:[],total:0};
  const none={values:[],total:0};
  const exactISRC=t.isrc?index.isrc.get(t.isrc)||none:none;
  if(exactISRC.total){
    const good=exactISRC.values.filter(x=>durationGap(t,x.track)===null||durationGap(t,x.track)<=5000);
    const matches=good.length?good:exactISRC.values;
    return {status:matches.length===1&&good.length&&exactISRC.total===1?'isrc':'review',candidates:orderCandidates(t,matches),total:exactISRC.total};
  }
  const exactBucket=normalize(t.artist)?index.exact.get(titleArtist(t))||none:none;
  const exact=exactBucket.values.filter(x=>!badISRC(t,x.track));
  if(exact.length){
    const close=exact.filter(x=>durationGap(t,x.track)===null||durationGap(t,x.track)<=5000);
    const m=close.length?close:exact;
    return {status:m.length===1&&close.length&&exactBucket.total===1?'metadata':'review',candidates:orderCandidates(t,m),total:exactBucket.total};
  }
  const variants=normalize(t.artist)?index.soft.get(softTitle(t.title)+'\u0001'+normalize(t.artist))||none:none;
  const sameTitle=index.title.get(normalize(t.title))||none;
  const alternative=variants.total?variants:sameTitle;
  if(alternative.total)return {status:'review',candidates:orderCandidates(t,alternative.values),total:alternative.total};
  return {status:'notfound',candidates:[],total:0};
}
export const SERVICES={
 spotify:{name:'Spotify',guide:'https://support.spotify.com/us/article/importing-your-playlists-to-spotify/',export:'https://support.spotify.com/us/article/understanding-your-data/'},
 apple:{name:'Apple Music',guide:'https://support.apple.com/en-gb/118249',export:'https://support.apple.com/en-tj/guide/music/mus27cd5060f/1.6/mac/26'},
 yandex:{name:'Yandex Music',guide:'https://yandex.ru/support/music/ru/collection/sync-and-transfer',export:'https://yandex.ru/support/music/ru/collection/manage-and-search'}
};
export function searchURL(service,track,region='us'){
  const term=[track.artist,track.title].filter(Boolean).join(' ');
  const q=encodeURIComponent(term);
  if(service==='spotify')return 'https://open.spotify.com/search/'+q;
  if(service==='apple')return 'https://music.apple.com/'+(/^[a-z]{2}$/.test(region)?region:'us')+'/search?term='+q;
  if(service==='yandex')return 'https://music.yandex.ru/search?text='+q;
  throw new Error('Unknown destination.');
}
export function destinationURL(service,track,region='us'){
  const safe=safeTrackURL(track.url);
  if(safe){
    const host=new URL(safe).hostname;
    if((service==='spotify'&&host==='open.spotify.com')||(service==='apple'&&host==='music.apple.com')||(service==='yandex'&&host.startsWith('music.yandex.')))return safe;
  }
  return searchURL(service,track,region);
}
function csvCell(v){
  let s=String(v??'');
  // CSV is also opened in spreadsheets; neutralize formula-leading cells.
  if(/^[\s]*[=+\-@]/.test(s)||/^[\t\r]/.test(s))s="'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
}
export function exportCSV(rows,target,region='us'){
  const headers=['title','artist','album','isrc','duration_ms','source_url','target','target_search','confirmed_added'];
  return '\uFEFF'+[headers,...rows.map(r=>[r.track.title,r.track.artist,r.track.album,r.track.isrc,r.track.durationMs,r.track.url,target,destinationURL(target,r.candidate?.track||r.track,region),r.done?'yes':'no'])].map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
}
export function exportJSON(rows,name,source,target){
  return JSON.stringify({schema:'playlist-bridge/v1',name,source,target,tracks:rows.map(r=>({...r.track,confirmed_added:r.done,selected_candidate:r.candidate?.track||null}))},null,2)+'\n';
}
export function exportText(rows){
  return rows.map(r=>{const t=r.candidate?.track||r.track;return [t.artist,t.title].filter(Boolean).join(' — ');}).join('\n')+'\n';
}
export const DEMO_SOURCE='title,artist,album,isrc,duration_ms\nGlass Echo,Paper Satellites,Signal Room,USAAA2600001,192000\nNorth Window,Archive Current,Winter Logic,USAAA2600002,224000\nStatic Bloom,Paper Satellites,Signal Room,,181000\nNorth Window,Archive Current,Winter Logic,USAAA2600002,224000\nNight Circuit - Live,Soft Voltage,After Hours,,245000\nUnlisted Signal,Mirror Relay,Lost Lines,,205000';
export const DEMO_TARGET='title,artist,album,isrc,duration_ms\nGlass Echo,Paper Satellites,Signal Room,USAAA2600001,192000\nNorth Window,Archive Current,Winter Logic,USAAA2600002,224000\nStatic Bloom,Paper Satellites,Signal Room,,181000\nNight Circuit,Soft Voltage,After Hours,,234000\nNight Circuit - Live,Soft Voltage,Live at the Relay,,249000\nNight Circuit - Live,Soft Voltage,Alternate Session,,247000';
