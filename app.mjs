import {parsePlaylistLink,createSpotifyAuth,savePending,takePending,exchangeSpotify,spotifyTracks,appleTracks} from './provider.mjs?v=1.2.1';
import {MAX_BYTES,parseImport,makeRows,buildIndex,findMatch,normalize,SERVICES,searchURL,destinationURL,exportCSV,exportJSON,exportText,DEMO_SOURCE,DEMO_TARGET} from './core.mjs?v=1.0.1';
import {en,ru,errorRu} from './i18n.mjs?v=1.0.1';

const $=id=>document.getElementById(id);
let lang=(navigator.language||'').toLowerCase().startsWith('ru')?'ru':'en';
function tr(key,values={}){
  const s=(lang==='ru'?ru:en)[key]??en[key]??key;
  return s.replace(/\{(\w+)\}/g,(_,a)=>String(values[a]??''));
}
const PAGE=30;
const state={source:'spotify',target:'apple',region:'us',sourceData:null,targetData:null,targetIndex:null,group:0,groupRows:new Map(),rows:[],matches:new Map(),page:0,filter:'all',search:'',dedup:true,demo:false,notices:{source:null,target:null,export:null}};
let fileSequence={source:0,target:0};
function node(tag,cls,text){
  const el=document.createElement(tag);
  if(cls)el.className=cls;
  if(text!==undefined)el.textContent=String(text);
  return el;
}
function link(label,url,cls=''){
  const a=node('a',cls,label);
  a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;
}
function button(label,cls,handler,row,action){
  const b=node('button',cls,label);b.type='button';
  if(row!==undefined){b.dataset.row=String(row);b.dataset.action=action;}
  b.addEventListener('click',handler);return b;
}
function notice(which,key,values={},error=false,extra=''){
  state.notices[which]=key?{key,values,error,extra}:null;
  showNotice(which);
}
function showNotice(which){
  const el=$(which==='export'?'exportStatus':which+'Status');
  const n=state.notices[which];
  if(!n){el.hidden=true;el.textContent='';return;}
  el.hidden=false;el.classList.toggle('error',!!n.error);
  const tail=typeof n.extra==='string'&&n.extra?(lang==='ru'?errorRu[n.extra]||n.extra:n.extra):'';
  let msg=tr(n.key,n.values)+(tail?' '+tail:'');
  if(n.values.skipped)msg+=' '+tr('skipped',{n:n.values.skipped});
  if(n.values.restored)msg+=' '+tr('restored');
  el.textContent=msg;
}
function applyTranslation(){
  document.documentElement.lang=lang;
  document.querySelectorAll('[data-t]').forEach(el=>{el.textContent=tr(el.dataset.t);});
  document.querySelectorAll('[data-placeholder]').forEach(el=>{el.placeholder=tr(el.dataset.placeholder);});
  $('lang').textContent=lang==='ru'?'EN':'RU';
  $('lang').setAttribute('aria-label',lang==='ru'?'Switch to English':'Переключить на русский');
  $('swap').setAttribute('aria-label',tr('swap'));
  $('motion').dataset.t=paused?'resume':'pause';$('motion').textContent=tr(paused?'resume':'pause');
  $('trackList').setAttribute('aria-label',lang==='ru'?'Треки плейлиста':'Playlist tracks');
  $('copyFallback').setAttribute('aria-label',lang==='ru'?'Текст для копирования вручную':'Text to copy manually');
  updateRoute();
  ['source','target','export'].forEach(showNotice);
  if(state.demo&&state.sourceData)$('sourceGroup').querySelector('option')?.replaceChildren(document.createTextNode(tr('demoSource')+' ('+state.sourceData.groups[0].tracks.length+')'));
  renderReview();
}
function setDirections(source,target){
  state.source=source;state.target=target;
  $('sourceService').value=source;$('targetService').value=target;updateRoute();
}
const cap=s=>s[0].toUpperCase()+s.slice(1);
function updateRoute(){
  $('sourceHint').textContent=tr('source'+cap(state.source));
  $('targetHint').textContent=tr('target'+cap(state.target));
  const guide=$('sourceGuide');
  guide.hidden=!SERVICES[state.source];
  if(SERVICES[state.source])guide.href=SERVICES[state.source].export;else guide.removeAttribute('href');
  $('officialGuide').href=SERVICES[state.target].guide;
  $('nativeImport').hidden=state.target!=='yandex';
  $('destinationSteps').textContent=tr('official'+cap(state.target));
  $('regionRow').hidden=state.target!=='apple';
  $('region').value=state.region;
  $('swap').disabled=state.source==='other'||!!state.sourceData||!!state.targetData;
}
$('sourceService').addEventListener('change',()=>{state.source=$('sourceService').value;updateRoute();});
$('targetService').addEventListener('change',()=>{
  const next=$('targetService').value;if(next===state.target)return;
  state.target=next;
  const hadData=!!state.targetData||[...state.groupRows.values()].some(rows=>rows.some(r=>r.done||r.candidate));
  clearTarget(false);
  for(const rows of state.groupRows.values())rows.forEach(r=>{r.done=false;r.candidate=null;});
  if(hadData)notice('target','targetReset');
  updateRoute();recalculate();
});
$('region').addEventListener('change',()=>{state.region=$('region').value;renderReview();});
$('swap').addEventListener('click',()=>{if(!state.sourceData&&!state.targetData&&SERVICES[state.source])setDirections(state.target,state.source);});
$('lang').addEventListener('click',()=>{lang=lang==='ru'?'en':'ru';applyTranslation();});

function selectGroup(i,keepProgress=true){
  state.group=i;const group=state.sourceData?.groups[i];
  if(group&&!state.groupRows.has(i)){
    const rows=makeRows(group.tracks);if(!keepProgress)rows.forEach(r=>r.done=false);state.groupRows.set(i,rows);
  }
  state.rows=state.groupRows.get(i)||[];
  state.page=0;state.search='';state.filter='all';
  $('search').value='';$('filter').value='all';$('sourceGroup').value=String(i);
  recalculate();
}
function fillGroupOptions(){
  const select=$('sourceGroup');select.replaceChildren();
  if(!state.sourceData){$('sourceGroupRow').hidden=true;return;}
  state.sourceData.groups.forEach((g,i)=>{
    const opt=node('option','',(state.demo?tr('demoSource'):g.name)+' ('+g.tracks.length+')');
    opt.value=String(i);select.append(opt);
  });
  $('sourceGroupRow').hidden=state.sourceData.groups.length<2;
}
$('sourceGroup').addEventListener('change',()=>selectGroup(Number($('sourceGroup').value)));
function importData(which,text,name,isDemo=false){
  try{
    const parsed=parseImport(text,name);
    if(which==='source'){
      state.demo=isDemo;state.sourceData=parsed;state.groupRows=new Map();notice('export',null);$('copyFallback').hidden=true;
      if(parsed.plan&&!isDemo){
        clearTarget(false);setDirections(parsed.plan.source,parsed.plan.target);
      }
      fillGroupOptions();selectGroup(0,!!parsed.plan);
      const n=parsed.groups.reduce((a,g)=>a+g.tracks.length,0);
      notice('source','sourceLoaded',{n,groups:parsed.groups.length,skipped:parsed.skipped,restored:!!parsed.plan});
    }else{
      state.targetData=parsed;
      const unique=makeRows(parsed.groups.flatMap(g=>g.tracks)).filter(r=>r.duplicateOf===null).map(r=>r.track);
      state.targetIndex=buildIndex(unique);
      for(const rows of state.groupRows.values())rows.forEach(r=>r.candidate=null);
      notice('target','targetLoaded',{n:unique.length,skipped:parsed.skipped});
      recalculate();
    }
    updateRoute();return true;
  }catch(e){
    notice(which,'error',{},true,e instanceof Error?e.message:String(e));return false;
  }
}
function clearSource(){
  ++fileSequence.source;
  state.sourceData=null;state.rows=[];state.groupRows.clear();state.matches.clear();state.demo=false;
  $('sourcePaste').value='';$('sourceFile').value='';$('sourceGroup').replaceChildren();$('sourceGroupRow').hidden=true;
  notice('source','cleared');notice('export',null);$('copyFallback').hidden=true;updateRoute();renderReview();
}
function clearTarget(show=true){
  ++fileSequence.target;
  state.targetData=null;state.targetIndex=null;
  $('targetPaste').value='';$('targetFile').value='';
  for(const rows of state.groupRows.values())rows.forEach(r=>r.candidate=null);
  if(show)notice('target','cleared');else notice('target',null);
  updateRoute();recalculate();
}
$('sourceClear').addEventListener('click',clearSource);
$('targetClear').addEventListener('click',()=>clearTarget());
function importPasted(which){
  ++fileSequence[which];
  const value=$(which+'Paste').value;
  if(importData(which,value,lang==='ru'?'Вставленный список':'Pasted tracks'))$(which+'File').value='';
}
$('sourceImport').addEventListener('click',()=>importPasted('source'));
$('targetImport').addEventListener('click',()=>importPasted('target'));
async function readFile(which,file){
  if(!file)return;
  const seq=++fileSequence[which];
  if(!/\.(csv|tsv|json|txt|xml|m3u8?)$/i.test(file.name)){notice(which,'errorFile',{},true);return;}
  if(file.size>MAX_BYTES){notice(which,'errorLarge',{},true);return;}
  notice(which,'sourceBusy');
  try{
    const bytes=await file.arrayBuffer();
    if(seq!==fileSequence[which])return;
    const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    if(importData(which,text,file.name))$(which+'Paste').value='';
  }catch(e){if(seq===fileSequence[which])notice(which,'error',{},true,e instanceof Error?e.message:String(e));}
}
for(const which of ['source','target']){
  const input=$(which+'File'),drop=$(which+'Drop');
  input.addEventListener('change',()=>readFile(which,input.files?.[0]));
  drop.addEventListener('dragover',e=>{e.preventDefault();drop.classList.add('dragging');});
  drop.addEventListener('dragleave',e=>{e.preventDefault();drop.classList.remove('dragging');});
  drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('dragging');const f=e.dataTransfer?.files?.[0];if(f)readFile(which,f);});
}
$('demo').addEventListener('click',()=>{
  // Fictional example, no copyrighted audio, no provider network calls.
  clearTarget(false);setDirections('spotify','apple');
  $('sourcePaste').value=DEMO_SOURCE;$('targetPaste').value=DEMO_TARGET;$('comparePane').open=true;
  importData('source',DEMO_SOURCE,'sample.csv',true);
  importData('target',DEMO_TARGET,'reference.csv');
  notice('source','demoNotice');
  $('workspace').scrollIntoView({behavior:prefersReduced.matches?'auto':'smooth',block:'start'});
});
function recalculate(){
  const memo=new Map();
  state.matches=new Map(state.rows.map(r=>{
    const t=r.track,key=JSON.stringify([t.title,t.artist,t.album,t.isrc,t.durationMs]);
    if(!memo.has(key))memo.set(key,findMatch(t,state.targetIndex));
    return [r.id,memo.get(key)];
  }));
  renderReview();
}
function included(r){return !r.excluded&&!(state.dedup&&r.duplicateOf!==null);}
function includedRows(){return state.rows.filter(included);}
function matchFor(r){return state.matches.get(r.id)||{status:'unchecked',candidates:[],total:0};}
function visibleRows(){
  const q=normalize(state.search);
  return state.rows.filter(r=>{
    const m=matchFor(r);
    if(q&&!normalize([r.track.title,r.track.artist,r.track.album,r.track.isrc].join(' ')).includes(q))return false;
    switch(state.filter){
      case 'pending':return included(r)&&!r.done;
      case 'done':return included(r)&&r.done;
      case 'matches':return included(r)&&m.candidates.length>0;
      case 'review':return included(r)&&m.status==='review';
      case 'notfound':return included(r)&&m.status==='notfound';
      case 'excluded':return !included(r);
      default:return true;
    }
  });
}
function durationText(ms){
  if(ms===null)return '';
  const s=Math.round(ms/1000);
  return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
}
function candidateLabel(c){
  const t=c.track,d=durationText(t.durationMs);
  return t.title+' · '+(t.artist||tr('unknownArtist'))+(t.album?' · '+t.album:'')+(d?' · '+d:'');
}
function statusBadge(r,m){
  if(!included(r))return node('span','badge excluded',r.excluded?tr('manualExcluded'):tr('dupExcluded',{n:r.duplicateOf+1}));
  if(r.done)return node('span','badge done',tr('addedStatus'));
  return node('span','badge '+m.status,tr(m.status));
}
function rowElement(r){
  const t=r.track,m=matchFor(r),li=node('article','track-row'+(!included(r)?' is-excluded':''));
  li.id='row-'+r.id;
  const main=node('div','track-main'),num=node('span','track-number',String(r.id+1).padStart(2,'0')),copy=node('div','');
  const title=node('h5','',t.title);copy.append(title,node('p','',t.artist||tr('unknownArtist')));
  if(t.album)copy.append(node('p','',t.album));
  const meta=node('p','track-meta');
  const values=[durationText(t.durationMs),t.isrc].filter(Boolean);
  if(values.length)meta.textContent=values.join(' / ');
  if(t.url){if(values.length)meta.append(document.createTextNode(' · '));meta.append(link(tr('sourceLink'),t.url));}
  if(meta.textContent)copy.append(meta);
  main.append(num,copy);
  const check=node('div','match-cell');
  check.append(statusBadge(r,m));
  if(included(r)&&!r.done){
    check.append(node('p','candidate-description',tr(m.status+'Hint')));
    if(m.candidates.length){
      const select=node('select','candidate-select');select.dataset.row=String(r.id);select.dataset.action='candidate';
      select.setAttribute('aria-label',tr('candidate')+' — '+t.title);
      const original=node('option','',tr('original'));original.value='source';select.append(original);
      m.candidates.forEach(c=>{
        const opt=node('option','',candidateLabel(c));opt.value=String(c.index);select.append(opt);
      });
      select.value=r.candidate?String(r.candidate.index):'source';
      select.addEventListener('change',()=>{
        r.candidate=select.value==='source'?null:m.candidates.find(c=>String(c.index)===select.value)||null;
        renderReview();
      });
      check.append(select,node('p','candidate-description',tr('candidateCount',{n:m.total})));
      if(r.candidate)check.append(node('p','candidate-description',candidateLabel(r.candidate)));
      if(m.total>m.candidates.length)check.append(node('p','candidate-description',tr('candidateLimit')));
    }
  }else if(!included(r)&&!r.excluded&&r.duplicateOf!==null){
    check.append(node('p','candidate-description',tr('dupHint')));
  }
  const actions=node('div','row-actions');
  const destTrack=r.candidate?.track||t;
  const url=destinationURL(state.target,destTrack,state.region);
  const direct=url!==searchURL(state.target,destTrack,state.region);
  const a=link(direct?tr('openCandidate'):tr('openTrack',{service:SERVICES[state.target].name}),url,'button ghost');
  a.dataset.row=String(r.id);a.dataset.action='open';
  a.setAttribute('aria-label',a.textContent+' — '+t.title);
  actions.append(a);
  const mark=button(r.done?tr('undoDone'):tr('addDone'),'button secondary',()=>{
    r.done=!r.done;notice('export',null);renderReview();
  },r.id,'mark');
  mark.disabled=!included(r);mark.setAttribute('aria-pressed',String(r.done));mark.setAttribute('aria-label',mark.textContent+' — '+t.title);
  actions.append(mark);
  const exclude=button(r.excluded?tr('include'):tr('exclude'),'quiet',()=>{r.excluded=!r.excluded;notice('export',null);renderReview();},r.id,'exclude');
  exclude.setAttribute('aria-label',exclude.textContent+' — '+t.title);
  exclude.disabled=state.dedup&&r.duplicateOf!==null&&!r.excluded;
  actions.append(exclude);
  li.append(main,check,actions);return li;
}
function restoreFocus(active){
  if(active.row===undefined||!active.action)return;
  const row=$('row-'+active.row);
  const control=row?.querySelector('[data-action="'+active.action+'"]');
  if(control&&!control.disabled)control.focus({preventScroll:true});
}
function renderReview(){
  const available=state.rows.length>0;$('empty').hidden=available;$('reviewPanel').hidden=!available;
  if(!available)return;
  const active={row:document.activeElement?.dataset?.row,action:document.activeElement?.dataset?.action};
  $('playlistTitle').textContent=state.demo?tr('demoSource'):state.sourceData.groups[state.group].name;
  $('dedup').checked=state.dedup;
  const chosen=includedRows(),done=chosen.filter(r=>r.done).length;
  $('statTotal').textContent=state.rows.length;$('statSelected').textContent=chosen.length;
  $('statDuplicates').textContent=state.rows.filter(r=>r.duplicateOf!==null).length;$('statDone').textContent=done;
  $('progress').max=Math.max(1,chosen.length);$('progress').value=done;
  $('progress').setAttribute('aria-label',tr('progress',{done,total:chosen.length}));
  $('progressText').textContent=tr('progress',{done,total:chosen.length});
  const rows=visibleRows(),pages=Math.max(1,Math.ceil(rows.length/PAGE));
  state.page=Math.min(state.page,pages-1);
  const start=state.page*PAGE,shown=rows.slice(start,start+PAGE);
  const list=$('trackList');list.replaceChildren(...shown.map(rowElement));
  if(!shown.length)list.append(node('p','no-results',tr('noMatch')));
  $('pageText').textContent=tr('page',{start:rows.length?start+1:0,end:start+shown.length,total:rows.length});
  $('prev').disabled=state.page===0;$('next').disabled=state.page>=pages-1;
  for(const id of ['copy','csv','json','txt'])$(id).disabled=!chosen.length;
  restoreFocus(active);
}
$('dedup').addEventListener('change',()=>{state.dedup=$('dedup').checked;state.page=0;renderReview();});
$('filter').addEventListener('change',()=>{state.filter=$('filter').value;state.page=0;renderReview();});
$('search').addEventListener('input',()=>{state.search=$('search').value;state.page=0;renderReview();});
$('prev').addEventListener('click',()=>{state.page=Math.max(0,state.page-1);renderReview();$('trackList').scrollIntoView({block:'start'});});
$('next').addEventListener('click',()=>{state.page++;renderReview();$('trackList').scrollIntoView({block:'start'});});
function filename(ext){
  const raw=state.sourceData?.groups[state.group]?.name||'playlist';
  return (raw.normalize('NFKC').replace(/[^a-z0-9\p{L}\p{N}_.-]+/giu,'-').replace(/^\.+/,'').slice(0,70)||'playlist')+'-bridge.'+ext;
}
function download(type){
  const r=includedRows();if(!r.length){notice('export','emptyExport');return;}
  const result=type==='csv'?exportCSV(r,state.target,state.region):type==='json'?exportJSON(r,state.sourceData.groups[state.group].name,state.source,state.target):exportText(r);
  const mime={csv:'text/csv',json:'application/json',txt:'text/plain'}[type];
  const url=URL.createObjectURL(new Blob([result],{type:mime+';charset=utf-8'}));
  const a=node('a','');a.href=url;a.download=filename(type);document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  notice('export','downloaded',{n:r.length});$('copyFallback').hidden=true;
}
for(const kind of ['csv','json','txt'])$(kind).addEventListener('click',()=>download(kind));
$('copy').addEventListener('click',async()=>{
  const pending=includedRows().filter(r=>!r.done);
  if(!pending.length){notice('export','noPending');return;}
  const content=exportText(pending).trimEnd();
  try{
    if(!navigator.clipboard)throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText(content);
    $('copyFallback').hidden=true;notice('export','copied',{n:pending.length});
  }catch{
    const fallback=$('copyFallback');fallback.hidden=false;fallback.value=content;fallback.focus();fallback.select();
    notice('export','copyManual');
  }
});

// A tiny ASCII signal passing between two circles. Purely visual; no audio,
// external dependencies, random flashes, or background work while hidden.
const prefersReduced=matchMedia('(prefers-reduced-motion: reduce)');
let paused=prefersReduced.matches, animation=null, artVisible=true, frameIndex=0;
const cols=59,rows=19;
function drawSignal(t){
  const width=cols,height=rows,points=Array.from({length:height},()=>Array(width).fill(' '));
  const put=(x,y,ch)=>{x=Math.round(x);y=Math.round(y);if(x>=0&&x<width&&y>=0&&y<height)points[y][x]=ch;};
  const mid=9,glyphs='.:;+=*#';
  for(const cx of [8,50]){
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const r=Math.hypot((x-cx)/1.55,y-mid);
      if(r>3.5&&r<4.6)put(x,y,'·');
      if(r>5.1&&r<5.55)put(x,y,'.');
    }
    put(cx,mid,'o');put(cx-1,mid,'[');put(cx+1,mid,']');
  }
  for(let x=15;x<44;x++){
    const phase=(x-15)/29,edge=Math.sin(phase*Math.PI),amplitude=2.2*edge+1.1;
    const wave=mid+Math.sin(x*.59-t*.24)*amplitude;
    put(x,mid,'.');put(x,wave,glyphs[Math.min(6,Math.floor(Math.abs(Math.sin(x*.28-t*.19))*7))]);
    if(edge>.5)put(x,mid-Math.sin(x*.59-t*.24)*amplitude*.75,':');
    if(Math.abs(((x+t)%18)-9)<1.5)put(x,wave,'@');
  }
  for(let x=18;x<=40;x+=4){put(x,2,'·');put(x,16,'·');}
  const labels=[['S R C',5,17],['D S T',48,17],['[ metadata ]',24,14]];
  for(const [label,x,y] of labels)for(let j=0;j<label.length;j++)put(x+j,y,label[j]);
  $('signalArt').textContent=points.map(r=>r.join('')).join('\n');
}
function syncMotion(){
  if(animation){clearInterval(animation);animation=null;}
  $('motion').setAttribute('aria-pressed',String(paused));$('motion').dataset.t=paused?'resume':'pause';$('motion').textContent=tr(paused?'resume':'pause');
  if(!paused&&!document.hidden&&artVisible)animation=setInterval(()=>drawSignal(++frameIndex),100);
}
$('motion').addEventListener('click',()=>{paused=!paused;syncMotion();});
prefersReduced.addEventListener?.('change',e=>{paused=e.matches;syncMotion();});
document.addEventListener('visibilitychange',syncMotion);
if('IntersectionObserver' in window){
  new IntersectionObserver(entries=>{artVisible=entries.some(e=>e.isIntersecting);syncMotion();}).observe($('signalArt'));
}
drawSignal(frameIndex);applyTranslation();syncMotion();

const redirectURI=location.origin+location.pathname;
$('redirectUri').textContent=redirectURI;
function linkMessage(message){$('linkStatus').textContent=message;$('linkStatus').hidden=false;}
function loadProviderResult(provider,result,target=state.target,region=state.region){
  ++fileSequence.source;
  if(provider===target)target=provider==='spotify'?'apple':'spotify';
  clearTarget(false);setDirections(provider,target);
  state.region=region;$('region').value=region;
  if(importData('source',JSON.stringify(result),provider+'.json'))linkMessage(tr('linkComplete'));
  else linkMessage(tr('linkFailed'));
}
$('loadLink').addEventListener('click',async()=>{
  $('yandexLink').hidden=true;
  $('loadLink').disabled=true;
  try{
    const parsed=parsePlaylistLink($('playlistLink').value);
    if(parsed.provider==='yandex'){
      $('yandexLink').href=parsed.url;$('yandexLink').hidden=false;linkMessage(tr('yandexManual'));return;
    }
    if(parsed.provider==='spotify'){
      if(!$('clientId').value.trim()){$('linkCredentials').open=true;linkMessage(tr('clientNeeded'));return;}
      const {pending,authorization}=await createSpotifyAuth({clientId:$('clientId').value.trim(),playlist:parsed,redirect:redirectURI,target:state.target,region:state.region,language:lang});
      savePending(pending);location.assign(authorization);return;
    }
    const token=$('appleToken').value.trim();
    if(!token){$('linkCredentials').open=true;linkMessage(tr('appleNeeded'));return;}
    $('appleToken').value='';linkMessage(tr('linkBusy'));
    loadProviderResult('apple',await appleTracks(parsed,token));
  }catch(e){linkMessage(tr('linkFailed')+' '+String(e?.message??e));}
  finally{$('loadLink').disabled=false;}
});
void (async()=>{
  const query=new URLSearchParams(location.search);
  if(!query.has('code')&&!query.has('error'))return;
  history.replaceState(null,'',location.pathname+location.hash);
  try{
    const p=takePending(query,redirectURI);
    if(['en','ru'].includes(p.language)){lang=p.language;applyTranslation();}
    linkMessage(tr('linkBusy'));$('loadLink').disabled=true;
    const token=await exchangeSpotify(p,query.get('code'));
    loadProviderResult('spotify',await spotifyTracks(p.id,token),p.target,p.region);
    $('workspace').scrollIntoView();
  }catch(e){linkMessage(tr('linkFailed')+' '+String(e?.message??e));}
  finally{$('loadLink').disabled=false;}
})();

/* Start with the user’s destination, not developer credentials. */
const quickGuides={
 spotify:{url:'https://support.spotify.com/article/importing-your-playlists-to-spotify/',guide:'https://support.spotify.com/article/importing-your-playlists-to-spotify/',en:'Spotify mobile: Your Library → Import your music from other apps. Pick the source, sign in there and confirm your selection.',ru:'Spotify на телефоне: Медиатека → Импорт музыки из других приложений. Выберите источник, войдите и подтвердите нужные плейлисты.'},
 apple:{url:'https://music.apple.com/',guide:'https://support.apple.com/en-gb/118249',en:'Apple Music: sign in, click your profile → Transfer Music, select the supported source. Requires a subscription; unavailable in some regions including Russia.',ru:'Apple Music: войдите, откройте профиль → Transfer Music, выберите поддерживаемый источник. Нужна подписка; в том числе в России перенос недоступен.'},
 yandex:{url:'https://music.yandex.ru/import',guide:'https://yandex.ru/support/music/ru/collection/sync-and-transfer',en:'Sign in on Yandex Music, select the source service and pick the collection to import. Follow its availability and authorization requirements.',ru:'Войдите в Яндекс Музыку, выберите исходный сервис и коллекцию, затем запустите импорт. Доступность зависит от сервиса.'}
};
const qtext={
 en:{label:'Playlist link or track list',move:'Move to',go:'Continue →',status:'Paste Spotify, Apple Music or Yandex Music links or track names. Open short links in your browser first. No developer keys required for guided transfer.',open:'Open transfer ↗',help:'Official guide ↗',source:'Open source ↗',local:'Use local list',file:'Choose a file',advanced:'Advanced tools ↘',bad:'That link is not a supported full playlist link. Open the playlist in your browser and copy its complete URL, or paste track names.',same:'The playlist is already on your chosen service. Open it there or choose a different destination.',detected:'Source: ',none:'Choose a destination to use its official transfer route.',notice:'Playlist Bridge does not send your link to this service or import automatically. Choose the source and playlist during its authorized transfer.',ready:'Local track list loaded.',invalid:'Could not read the list. Use one Artist — Track per line.'},
 ru:{label:'Ссылка на плейлист или список треков',move:'Куда перенести',go:'Продолжить →',status:'Вставьте ссылку или список треков. Spotify, Apple Music и Яндекс Музыка. Короткую ссылку сначала откройте в браузере. Для официального переноса ключи разработчика не нужны.',open:'Открыть перенос ↗',help:'Официальная инструкция ↗',source:'Открыть источник ↗',local:'Список вручную',file:'Выбрать файл',advanced:'Расширенные инструменты ↘',bad:'Нужна полная ссылка на поддерживаемый плейлист. Откройте плейлист в браузере и скопируйте адрес или вставьте названия треков.',same:'Плейлист уже в выбранном сервисе. Откройте его или смените сервис назначения.',detected:'Источник: ',none:'Выберите сервис назначения для официального переноса.',notice:'Playlist Bridge не отправляет ссылку в сервис и не выполняет импорт автоматически. Выберите источник и плейлист в официальном переносе.',ready:'Локальный список загружен.',invalid:'Не удалось прочитать список. Вставьте по одному «Исполнитель — Трек» на строку.'}
};
let currentQuick=null;
function paintQuick(){
  const t=qtext[lang];
  document.querySelector('label[for=quickInput]').textContent=t.label;
  $('quickInput').placeholder=lang==='ru'?'Ссылка Spotify, Apple Music или Яндекс Музыки':'Spotify, Apple Music or Yandex Music playlist link';
  $('playlistLink').placeholder=$('quickInput').placeholder;
  $('quickFormats').textContent=lang==='ru'?'Spotify: /playlist/… · Apple Music: /ru/playlist/… · Яндекс Музыка: /playlists/UUID или /users/…/playlists/…':'Spotify: /playlist/… · Apple Music: /us/playlist/… · Yandex Music: /playlists/UUID or /users/…/playlists/…';
  for(const [id,key] of Object.entries({quickTargetLabel:'move',quickContinue:'go',quickNative:'open',quickGuide:'help',quickSource:'source',quickLocal:'local',quickFile:'file',quickAdvanced:'advanced'}))$(id).textContent=t[key];
  if(!currentQuick){$('quickStatus').textContent=t.status;return;}
  const {provider,target,error,loaded}=currentQuick;
  if(error){$('quickStatus').textContent=t[error];return;}
  if(loaded){$('quickStatus').textContent=t.ready;return;}
  const same=provider===target;
  $('quickStatus').textContent=same?t.same:provider?t.detected+SERVICES[provider].name:t.none;
  $('quickInstructions').textContent=same?'':quickGuides[target][lang]+' '+t.notice;
  $('quickNative').hidden=same;$('quickGuide').hidden=same;
}
function showQuick(){
  const value=$('quickInput').value.trim(),target=$('quickTarget').value;
  $('quickResult').hidden=true;$('quickSource').hidden=true;
  let parsed=null;
  if(/^https?:\/\//i.test(value)){
    try{parsed=parsePlaylistLink(value);}catch{currentQuick={error:'bad'};paintQuick();return;}
  }else if(value){
    setDirections('other',target);
    $('sourcePaste').value=value;
    const ok=importData('source',value,'playlist.txt');
    currentQuick=ok?{loaded:true}:{error:'invalid'};
    paintQuick();
    if(ok)$('reviewPanel').scrollIntoView({block:'start'});
    return;
  }
  currentQuick={provider:parsed?.provider,target};
  if(parsed){
    $('playlistLink').value=value;
    const full=new URL(value); $('quickSource').href=parsed.url||full.origin+full.pathname;$('quickSource').hidden=false;
    setDirections(parsed.provider,target);
  }else setDirections(state.source,target);
  $('quickNative').href=quickGuides[target].url;$('quickGuide').href=quickGuides[target].guide;
  $('quickResult').hidden=false;paintQuick();
}
$('quickContinue').addEventListener('click',showQuick);
$('quickInput').addEventListener('keydown',e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();showQuick();}});
$('quickInput').addEventListener('input',()=>{currentQuick=null;$('quickResult').hidden=true;paintQuick();});
$('quickTarget').addEventListener('change',()=>{if(currentQuick)showQuick();});
$('quickLocal').addEventListener('click',()=>{$('sourcePaste').scrollIntoView({block:'center'});$('sourcePaste').focus({preventScroll:true});});
$('quickFile').addEventListener('click',()=>{setDirections('other',$('quickTarget').value);$('sourceFile').click();});
$('lang').addEventListener('click',paintQuick);
paintQuick();
