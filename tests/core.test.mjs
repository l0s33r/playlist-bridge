import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_BYTES, MAX_TRACKS,normalize,normalISRC,safeTrackURL,canonicalTrack,parseLine,parseDelimited,parseImport,parseAppleXML,makeRows,buildIndex,findMatch,searchURL,destinationURL,exportCSV,exportJSON,exportText,DEMO_SOURCE,DEMO_TARGET } from '../core.mjs';

const pick=(input,name='x.csv')=>parseImport(input,name).groups[0].tracks;
const track=(title,artist='Paper Satellites',extra={})=>canonicalTrack({title,artist,...extra});

test('Unicode normalization is stable, preserves version terms',()=>{
  assert.equal(normalize('Écho — Live (2025)'), 'echo live 2025');
  assert.equal(normalize('Тишина'), 'тишина');
  assert.notEqual(normalize('Glass Echo'),normalize('Glass Echo - Live'));
});
test('ISRC normalized and validated',()=>{
  assert.equal(normalISRC('us-aaa-26-00001'),'USAAA2600001');
  assert.equal(normalISRC('invalid'),'');
});
test('safe links: exact HTTPS track URL hosts only',()=>{
  assert.equal(safeTrackURL('spotify:track:0123456789012345678901'),'https://open.spotify.com/track/0123456789012345678901');
  assert.equal(safeTrackURL('https://open.spotify.com/intl-de/track/0123456789012345678901?si=secret'),'https://open.spotify.com/track/0123456789012345678901');
  assert.equal(safeTrackURL('https://music.apple.com/us/album/sample/1234?i=5678&secret=1'),'https://music.apple.com/us/album/sample/1234?i=5678');
  assert.equal(safeTrackURL('https://music.yandex.ru/album/123/track/456?x=y'),'https://music.yandex.ru/album/123/track/456');
  for(const value of ['javascript:alert(1)','http://music.yandex.ru/track/456','https://open.spotify.com.evil.test/track/0123456789012345678901','https://evil.test/?next=https://open.spotify.com','https://user:pass@music.yandex.ru/track/1','https://music.yandex.ru:9999/track/1','https://music.apple.com/us/album/something/1','https://open.spotify.com/playlist/0123456789012345678901'])assert.equal(safeTrackURL(value),'',value);
});
test('CSV supports escaped quotes, Unicode, commas and multiline fields',()=>{
  const input='\uFEFFTitle,Artist,Album,Duration (ms),ISRC\r\n"Night, Circuit","Soft ""Voltage""","Live\nAt Relay",190000,USAAA2600001';
  const rows=pick(input);
  assert.equal(rows[0].title,'Night, Circuit');
  assert.equal(rows[0].artist,'Soft "Voltage"');
  assert.equal(rows[0].album,'Live At Relay');
  assert.equal(rows[0].durationMs,190000);
});
test('auto-delimiter handles semicolon and tabular Apple export',()=>{
  const rows=pick('Название;Исполнитель;Альбом\nТишина;Эхо;Первый','library.csv');
  assert.equal(rows[0].title,'Тишина');
  assert.equal(rows[0].artist,'Эхо');
  const apple=pick('Name\tArtist\tAlbum\tTime\nStatic Bloom\tPaper Satellites\tRoom\t3:05','apple.txt');
  assert.equal(apple[0].durationMs,185000);
});
test('CSV parser errors rather than truncating malformed input',()=>{
  assert.throws(()=>parseDelimited('Title,Artist\n"unclosed'),/Unclosed/);
  assert.throws(()=>pick('Company,Email\nX,x@x.test'),/Title/);
});
test('Spotify playlist JSON preserves playlist grouping and ordering',()=>{
  const raw={playlists:[{name:'Morning',items:[{track:{trackName:'One',artistName:'Fiction',albumName:'Folder',trackUri:'spotify:track:0123456789012345678901'},episode:null},{track:{trackName:'Two',artistName:'Fiction'}},{track:null,episode:{title:'Podcast'}},{track:null,localTrack:{title:'Three',artist:'Fiction'}}]},{name:'Night',items:[{track:{trackName:'Four'}}]}]};
  const result=parseImport(JSON.stringify(raw),'Playlist1.json');
  assert.deepEqual(result.groups.map(g=>g.name),['Morning','Night']);
  assert.deepEqual(result.groups[0].tracks.map(t=>t.title),['One','Two','Three']);
  assert.equal(result.groups[0].tracks[0].url,'https://open.spotify.com/track/0123456789012345678901');
  assert.equal(result.skipped,1);
});
test('Apple and Yandex-style local metadata wrappers',()=>{
  const rows=pick(JSON.stringify({data:[{type:'songs',attributes:{name:'Echo',artistName:'Fiction',albumName:'Relay',durationInMillis:190000,isrc:'USAAA2600002'}},{track:{title:'Window',artists:[{name:'Fiction'},{name:'Guest'}],album:{name:'Room'},durationMs:200000}}]}),'tracks.json');
  assert.deepEqual(rows.map(r=>r.title),['Echo','Window']);
  assert.equal(rows[0].durationMs,190000);
  assert.equal(rows[1].artist,'Fiction, Guest');
});
test('streaming history and podcasts are not treated as playlist tracks',()=>{
  assert.equal(canonicalTrack({ts:'2026-12-28',ms_played:40,master_metadata_track_name:'History'}),null);
  assert.equal(canonicalTrack({type:'episode',name:'Episode'}),null);
});
test('plain text separates artist and title with spaced separators',()=>{
  assert.deepEqual(pick('Paper Satellites — Glass Echo\nSoft Voltage - Night Circuit\nWindow','pasted').map(r=>[r.artist,r.title]),[['Paper Satellites','Glass Echo'],['Soft Voltage','Night Circuit'],['','Window']]);
  assert.equal(parseLine('https://open.spotify.com/playlist/abcdef'),null);
});
test('M3U ignores media locations',()=>{
  const result=pick('#EXTM3U\n#EXTINF:180,Paper Satellites - Glass Echo\nfile:///private/audio.mp3\n#EXTINF:123,Soft Voltage - Window\nhttps://example.test/track.mp3','x.m3u');
  assert.deepEqual(result.map(t=>t.title),['Glass Echo','Window']);
  assert.equal(result[0].url,'');
});
test('plain playlist links and invalid JSON produce actionable errors',()=>{
  assert.throws(()=>pick('https://open.spotify.com/playlist/abcd','x.txt'),/No usable/);
  assert.throws(()=>pick('{broken','x.json'),/Invalid JSON/);
});
test('XML rejects unknown DTD and entity before parsing',()=>{
  class NeverCalled{parseFromString(){throw new Error('Parser must not be called');}}
  assert.throws(()=>parseAppleXML('<!DOCTYPE plist [<!ENTITY evil SYSTEM "file:///etc/passwd">]><plist/>',NeverCalled),/Unsupported XML/);
});
test('bounded input and row limits',()=>{
  assert.throws(()=>parseImport('x'.repeat(MAX_BYTES+1)),/8 MiB/);
  assert.throws(()=>parseImport(Array(MAX_TRACKS+1).fill('Fiction — Track').join('\n'),'x.txt'),/10,000/);
});
test('dedup preserves repeated rows and first occurrence',()=>{
  const rows=makeRows([track('Echo','Band',{isrc:'USAAA2600001'}),track('Window','Band'),track('Echo','Band',{isrc:'USAAA2600001'}),track('Window','Band')]);
  assert.deepEqual(rows.map(r=>r.duplicateOf),[null,null,0,1]);
  assert.equal(rows.length,4);
});
test('different recording codes and versions are not deduplicated',()=>{
  const rows=makeRows([track('Echo','Band',{isrc:'USAAA2600001'}),track('Echo','Band',{isrc:'USAAA2600002'}),track('Echo - Live','Band'),track('Echo',''),track('Echo','')]);
  assert.deepEqual(rows.map(r=>r.duplicateOf),[null,null,null,null,null]);
});
test('conflicting durations are not deduplicated even with equal ISRC',()=>{
  const rows=makeRows([track('Echo','Band',{isrc:'USAAA2600001',durationMs:1000}),track('Echo','Band',{isrc:'USAAA2600001',durationMs:20000})]);
  assert.equal(rows[1].duplicateOf,null);
});
test('matching is explicitly unchecked without a reference',()=>{
  assert.equal(findMatch(track('Echo'),null).status,'unchecked');
});
test('unique ISRC and exact metadata have distinct statuses',()=>{
  const source=track('Echo','Band',{isrc:'USAAA2600001',durationMs:200000});
  assert.equal(findMatch(source,buildIndex([track('Echo (remastered)','Band',{isrc:'USAAA2600001',durationMs:200000})])).status,'isrc');
  assert.equal(findMatch(source,buildIndex([track('echo','band',{durationMs:200000})])).status,'metadata');
});
test('conflicting ISRC, duration and alternate versions require review',()=>{
  const s=track('Echo','Band',{isrc:'USAAA2600001',durationMs:200000});
  assert.equal(findMatch(s,buildIndex([track('Echo','Band',{isrc:'USAAA2600002',durationMs:200000})])).status,'review');
  assert.equal(findMatch(s,buildIndex([track('Echo','Band',{durationMs:240000})])).status,'review');
  assert.equal(findMatch(s,buildIndex([track('Echo - Live','Band')])).status,'review');
});
test('same title from another artist only suggests review',()=>{
  assert.equal(findMatch(track('Echo','Band A'),buildIndex([track('Echo','Band B')])).status,'review');
});
test('multiple candidates are bounded and explicitly ambiguous',()=>{
  const s=track('Echo','Band');
  const reference=Array.from({length:1000},(_,i)=>track('Echo','Band',{album:'Album '+i}));
  const m=findMatch(s,buildIndex(reference));
  assert.equal(m.status,'review');assert.equal(m.total,1000);assert.equal(m.candidates.length,8);
});
test('not found means only reference not found',()=>{
  assert.equal(findMatch(track('Unknown'),buildIndex([track('Echo')])).status,'notfound');
});
test('links are encoded, only use fixed provider domains',()=>{
  const t=track('a&b?c','Fiction');
  assert.equal(new URL(searchURL('spotify',t)).hostname,'open.spotify.com');
  assert.equal(new URL(searchURL('apple',t,'../../evil')).pathname,'/us/search');
  assert.equal(new URL(searchURL('yandex',t)).searchParams.get('text'),'Fiction a&b?c');
  assert.throws(()=>searchURL('evil',t),/Unknown/);
  assert.equal(destinationURL('apple',track('Echo','Band',{url:'https://music.yandex.ru/track/123'})).startsWith('https://music.apple.com/'),true);
});
test('export CSV neutralizes formula cells and leaves source JSON intact',()=>{
  const rows=makeRows([track('=1+1','+Band',{album:'@X'})]);
  const csv=exportCSV(rows,'spotify');assert(csv.includes("\"'=1+1\"")&&csv.includes("\"'+Band\"")&&csv.includes("\"'@X\""));
  assert.equal(JSON.parse(exportJSON(rows,'Playlist','other','spotify')).tracks[0].title,'=1+1');
});
test('JSON plan restores selected route and completion flags',()=>{
  const rows=makeRows([track('Echo'),track('Window')]);rows[0].done=true;
  const data=parseImport(exportJSON(rows,'Saved','spotify','apple'),'saved.json');
  assert.deepEqual(data.plan,{source:'spotify',target:'apple'});
  assert.equal(makeRows(data.groups[0].tracks)[0].done,true);
  assert.equal(makeRows(data.groups[0].tracks)[1].done,false);
  assert.equal(exportText(rows),'Paper Satellites — Echo\nPaper Satellites — Window\n');
});
test('fictional demo exercises duplicate, candidate and missing states',()=>{
  const rows=makeRows(pick(DEMO_SOURCE)),ref=buildIndex(pick(DEMO_TARGET));
  assert.equal(rows.length,6);
  assert.equal(rows.filter(r=>r.duplicateOf!==null).length,1);
  const states=rows.map(r=>findMatch(r.track,ref).status);
  assert(states.includes('isrc')&&states.includes('metadata')&&states.includes('review')&&states.includes('notfound'));
});

test('text export uses explicitly selected destination candidates',()=>{
 const rows=makeRows([track('Original','Band')]); rows[0].candidate={track:track('Alternate','Band')};
 assert.equal(exportText(rows),'Band — Alternate\n');
});
