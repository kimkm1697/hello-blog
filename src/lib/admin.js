import { DraftCloud, mediaNames, publicCopy } from './draft-cloud';
import { studioApi, startLogin, readRedirect, savedSession, clearSession, logout } from './github-login';
import { fitField, initDesk } from './writing-tools';
import { parse, stringify } from 'yaml';
import { categories, bookGenres } from './categories';
import { editor } from './editor';
import { thumbnail } from './thumbnail';
import { tags, localImage } from './format';
import { readingStats, withHistory } from './drafts';
import { setupReader } from './reader';
import { requestTabSession, watchOwnerPresence } from './owner-presence';
import { publicationStatus } from './publication-status';
const $ = id => document.getElementById(id);
const repo = '/repos/kimkm1697/hello-blog';
const folder = 'src/content/posts';
const branch = 'main';
const base = $('studio').dataset.base;
const publication = publicationStatus(base);
const storageKey = 'kevins-notes-drafts-v1';
const kinds = {article:'일반 글',review:'책 후기','reading-log':'독서 기록'};
const allowedIds = categories.map(c=>c.id);
const allowedBookGenres = bookGenres.map(g=>g.id);
const slugPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,179}$/;
const editId = value => typeof value==='string' && slugPattern.test(value) ? value : null;
let requestedPost=editId(new URLSearchParams(location.search).get('edit'));
let token = '', remote = [], drafts = [], current, busy = false, dirty = false;
let viaApp=false, leaving=false, expires, cloud, syncing, conflictPull=false;
let lastSync=0, initialLoad=false, closing=false;
let autoStart;

let saveTimer, countTimer, storageConflict = false;
function markDirty() {
  if(!dirty)autoStart=Date.now();
  dirty=true;
  $('resume-draft').hidden=true;
  if(viaApp)$('mobile-sync').textContent='입력 중';
  updateEditor();
  clearTimeout(saveTimer);
  saveTimer=setTimeout(()=>saveDraft(false),Math.max(0,Math.min(950,4500-(Date.now()-autoStart))));
}
const writing = editor(markDirty,notice);
const hero = thumbnail(base,markDirty,lock,upload);
setupReader(writing,hero,notice);

let noticeTimer;
function notice(message, error=false) {
  clearTimeout(noticeTimer);
  const el=$('notice');
  (document.querySelector('.drawer[open]') || $('studio')).append(el);
  noticeTimer=setTimeout(()=>{el.hidden=true;},error?9000:4800);
   el.hidden=false; el.textContent=message; el.classList.toggle('error',error);
}
function today() {
  return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
}
function uid() {return today()+'-'+crypto.randomUUID().slice(0,12);}
function defaultDoc(kind='article') {
  return {id:uid(),sha:null,meta:{kind,title:'',date:today(),description:'',category:kind==='article'?'journal':'reading',tags:[]},body:''};
}
function validDoc(doc) {
  return doc && typeof doc.id==='string' && slugPattern.test(doc.id) && doc.meta && Object.hasOwn(kinds,doc.meta.kind)
    && typeof doc.meta.title==='string' && typeof doc.meta.date==='string'
    && /^\d{4}-\d{2}-\d{2}$/.test(doc.meta.date) && allowedIds.includes(doc.meta.category)
    && Array.isArray(doc.meta.tags) && doc.meta.tags.every(t=>typeof t==='string')
    && ['description','shareDescription','thumbnail','thumbnailAlt','bookTitle','bookAuthor','bookGenre','bookCover','parent','progress'].every(k=>doc.meta[k]===undefined||typeof doc.meta[k]==='string')
    && typeof doc.body==='string' && (doc.sha===null || /^[0-9a-f]{40}$/i.test(doc.sha))
    && (!doc.versions || (Array.isArray(doc.versions) && doc.versions.length<=10 && doc.versions.every(v=>
      Number.isFinite(v?.savedAt) && v.meta?.kind===doc.meta.kind &&
      validDoc({id:doc.id,sha:doc.sha,meta:v.meta,body:v.body}))));
}
function loadDrafts() {
  try {const raw=JSON.parse(localStorage.getItem(storageKey)||'[]');drafts=Array.isArray(raw)?raw.filter(validDoc):[];}
  catch {drafts=[];notice('저장된 로컬 초안을 읽을 수 없습니다. 백업 파일을 확인하세요.',true);}
}
function persist(next) {
  if(viaApp){
    if(!cloud?.ready)throw Error('비공개 저장소에 연결 중입니다. 잠시 후 다시 저장하세요.');
    const prior=new Map(drafts.map(d=>[d.id,d]));
    drafts=next;
    for(const doc of drafts)if(doc!==prior.get(doc.id))cloud.stage(doc);
  }else{localStorage.setItem(storageKey,JSON.stringify(next));drafts=next;}
}
function status() {
  $('connection-status').textContent=token?'kimkm1697 · 연결됨':'로그인하면 발행할 수 있어요';
  $('github-login').hidden=!!token;
  $('publish').hidden=!token;
  $('library-connect').disabled=$('github-login').disabled=busy;
  $('library-connect').hidden=!!token;
  $('upload-label').title=cloud?.ready?'비공개 사진 첨부':'GitHub 로그인 후 사진 첨부';
  if(requestedPost&&!token){
    $('sync-tip').textContent='GitHub로 로그인하면 요청한 글을 열어 수정할 수 있습니다.';
  }else{
    $('sync-tip').textContent=cloud?.ready?'본인만 볼 수 있습니다. 초안과 첨부 사진은 로그인한 기기에서 이어 쓸 수 있어요.':'로그인하면 이 브라우저의 초안도 다른 기기와 비공개로 동기화됩니다.';
  }
  $('sync-tip').hidden=!!token&&!viaApp;
  $('sync-line').hidden=!viaApp;
  $('discard').textContent=cloud?.ready?'모든 기기에서 초안 삭제':'이 브라우저에서 초안 삭제';
  $('connect-open').hidden=!!token; $('disconnect').hidden=!token;
  $('refresh').disabled=!token||busy;
  $('publish').disabled=!token||busy;
  $('image').disabled=!cloud?.ready||busy;
  $('cover-image').disabled=!cloud?.ready||busy;
  $('cover-upload-label').classList.toggle('disabled',!cloud?.ready||busy);
  $('cover-upload-label').setAttribute('aria-disabled',String(!cloud?.ready||busy));
  $('upload-label').classList.toggle('disabled',busy);
  $('upload-label').disabled=busy;
  $('connect').disabled=busy;
  $('disconnect').disabled=busy;
  $('local-save').disabled=busy;
  $('preview-open').disabled=busy;
  $('download-md').disabled=busy;
  $('history-open').disabled=busy || !drafts.find(d=>d.id===current?.id)?.versions?.length;
  $('discard').disabled=busy;
  $('import').disabled=busy;
  for(const id of ['title','date','book-title','book-author','book-genre','book-cover','parent','progress','description','tags','body']) $(id).disabled=busy;
  $('category').disabled=busy||current?.meta.kind!=='article';
  for (const id of ['thumbnail-file','thumbnail-alt','thumbnail-clear','share-description']) $(id).disabled=busy;
  $('thumbnail-upload').disabled=$('card-file').disabled=!cloud?.ready||busy;
  $('card-upload-label').classList.toggle('disabled',!cloud?.ready||busy);
  $('resume-draft').disabled=busy;
  writing.lock(busy);
  document.querySelectorAll('[data-new],.doc').forEach(e=>e.disabled=busy);
}
function lock(value) {busy=value;status();}
function bytesTo64(bytes) {
  let raw='';for(let i=0;i<bytes.length;i+=32768)raw+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(raw);
}
function textTo64(value){return bytesTo64(new TextEncoder().encode(value));}
function decode64(value){return new TextDecoder().decode(Uint8Array.from(atob(value.replace(/\s/g,'')),ch=>ch.charCodeAt(0)));}
async function api(path,options={}) {
  if(!token)throw new Error('먼저 GitHub에 연결하세요.');
  if(path!=='/user'&&!path.startsWith(repo))throw new Error('허용되지 않은 요청입니다.');
  const response=await fetch((viaApp?studioApi:'https://api.github.com')+path,{method:options.method||'GET',
    headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token,...(viaApp?{}:{'X-GitHub-Api-Version':'2022-11-28'}),...(options.body?{'Content-Type':'application/json'}:{})},
    body:options.body?JSON.stringify(options.body):undefined,redirect:'error',cache:'no-store',credentials:'omit'});
  const result=await response.json();
  if(!response.ok) {
    if(response.status===401&&viaApp){
      expireLogin();
      throw Error('로그인이 만료되었습니다. 초안을 유지한 채 다시 로그인하세요.');
    }
    if(response.status===401)throw new Error('토큰이 유효하지 않거나 만료되었습니다. 연결을 해제하고 새 토큰으로 연결하세요.');
    if(response.status===403)throw new Error('GitHub 권한이 부족합니다. hello-blog의 Contents Read and write 권한과 만료일을 확인하세요.');
    if(response.status===409||response.status===422)throw new Error('파일이 다른 곳에서 변경되었거나 이름이 충돌합니다. 로컬 초안을 백업하고 최신 글을 다시 불러오세요.');
    throw new Error('GitHub 요청 실패 ('+response.status+'): '+(result.message||''));
  }
  return result;
}
function parseDoc(file) {
  const text=decode64(file.content).replace(/^\uFEFF/,'');
  const match=text.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/);
  if(!match)throw new Error(file.name+'의 Markdown 메타데이터가 올바르지 않습니다.');
  const meta=parse(match[1])||{};
  const id=file.name.replace(/\.md$/,'');
  const doc={id,sha:file.sha,meta:{...meta,kind:meta.kind||'article',date:String(meta.date||today()),category:meta.category||'journal',title:String(meta.title||id),tags:Array.isArray(meta.tags)?meta.tags.map(String):[]},body:text.slice(match[0].length)};
  if(!validDoc(doc))throw new Error(file.name+'의 형식이 호환되지 않습니다.');
  return doc;
}
function serialize(doc) {
  const meta={...doc.meta,draft:false};
  return '---\n'+stringify(meta,{lineWidth:0})+'---\n\n'+doc.body.trim()+'\n';
}
async function refresh() {
  const list=await api(repo+'/contents/'+folder+'?ref='+branch);
  const files=list.filter(e=>e.type==='file'&&/\.md$/i.test(e.name));
  const results=[];let errors=[];
  for(let i=0;i<files.length;i+=5) {
    const batch=await Promise.allSettled(files.slice(i,i+5).map(async e=>parseDoc(await api(repo+'/contents/'+folder+'/'+encodeURIComponent(e.name)+'?ref='+branch))));
    for(const x of batch){if(x.status==='fulfilled')results.push(x.value);else errors.push(x.reason.message);}
  }
  remote=results;renderDocuments();renderParents($('parent').value);
  if(errors.length)notice('일부 글을 읽지 못했습니다: '+errors.join('; '),true);
  return errors.length;
}
function combined() {
  const map=new Map(remote.map(d=>[d.id,{...d,origin:'remote'}]));
  for(const d of drafts)map.set(d.id,{...d,origin:'local'});
  return [...map.values()].sort((a,b)=>Number(b.origin==='local')-Number(a.origin==='local')||
    (b.savedAt||0)-(a.savedAt||0)||b.meta.date.localeCompare(a.meta.date)||b.id.localeCompare(a.id));
}
function renderParents(selected) {
  const options=combined().filter(d=>d.meta.kind==='review');
  $('parent').replaceChildren(new Option('책 후기 선택',''));
  for(const d of options) {
    const published=remote.some(r=>r.id===d.id && r.meta.kind==='review'&&!r.meta.draft);
    $('parent').append(new Option((d.meta.bookTitle||d.meta.title||'제목 없는 책')+(published?'':' (로컬/미발행)'),d.id));
  }
  if(selected && !options.some(d=>d.id===selected))$('parent').append(new Option('미연결: '+selected,selected));
  $('parent').value=selected||'';
}
function renderResume(){
  const button=$('resume-draft');
  const last=cloud?.ready&&drafts.reduce((a,b)=>!a||(b.savedAt||0)>(a.savedAt||0)?b:a,null);
  button.hidden=!last||!current||dirty||!!current.sha||!!current.savedAt||current.meta.kind!=='article'||
    !!$('title').value||!!$('description').value||!!current.body||hero.pending||drafts.some(d=>d.id===current.id);
  if(!button.hidden){
    button.querySelector('span').textContent=last.meta.title||'제목 없는 글';
    button.onclick=()=>{if(!busy&&canNavigate())open(drafts.find(d=>d.id===last.id)||last);};
  }
  button.disabled=busy;
}
function renderDocuments() {
  renderResume();
  const filter=$('filter').value, list=$('documents');list.replaceChildren();
  let docs=combined();
  if(filter==='published'){
    const publishedIds=new Set(remote.filter(d=>!d.meta.draft).map(d=>d.id));
    docs=docs.filter(d=>publishedIds.has(d.id));
  }else if(filter==='local'){
    docs=docs.filter(d=>d.origin==='local');
  }else if(filter!=='all'){
    docs=docs.filter(d=>d.meta.kind===filter);
  }
  const search=$('search').value.trim().toLocaleLowerCase();
  if(search)docs=docs.filter(d=>d.meta.title.toLocaleLowerCase().includes(search));
  if(!docs.length){const p=document.createElement('p');p.className='empty';p.textContent=search?'검색 결과가 없습니다.':token?'아직 등록된 문서가 없습니다.':'GitHub 연결 후 공개 글을 불러올 수 있습니다.';list.append(p);}
  for(const d of docs){
    const button=document.createElement('button');button.type='button';button.className='doc'+(current?.id===d.id?' active':'');button.disabled=busy;
    const title=document.createElement('span');title.textContent=d.meta.title||'제목 없는 글';
    const sub=document.createElement('small');sub.textContent=kinds[d.meta.kind]+' · '+d.meta.date+' · '+(d.origin==='local'?(cloud?.ready?(cloud.queue.has(d.id)?'동기화 대기':'비공개 초안'):'이 기기 초안'):d.meta.draft?'저장소 초안(공개 원본)':'발행됨');
    if(d.origin==='local'&&d.savedAt)sub.textContent=kinds[d.meta.kind]+' · '+sub.textContent.split(' · ').pop()+' · '+timeLabel(d.savedAt);
    if(d.origin==='local'&&cloud?.ready)button.classList.add('private-doc');
    button.append(title,sub);button.addEventListener('click',()=>{if(canNavigate())open(drafts.find(row=>row.id===d.id)||d)});list.append(button);
  }
}
function canNavigate(){
  if(dirty && !saveDraft(false) && !confirm('초안을 저장할 수 없습니다. 변경 사항을 두고 이동할까요?'))return false;
  if(hero.pending && !confirm('아직 업로드하지 않은 대표 이미지 선택이 사라집니다. 이동할까요?'))return false;
  if(writing.resolving && !confirm('링크 조회가 끝나기 전입니다. 주소만 남기고 이동할까요?'))return false;
  return true;
}
function openRequestedPost(){
  if(!requestedPost)return false;
  if(viaApp&&!cloud?.ready){
    notice('비공개 저장소 연결을 확인한 뒤 글을 다시 열어 주세요.',true);
    return true;
  }
  const published=remote.find(d=>d.id===requestedPost&&!d.meta.draft);
  if(!published){
    notice('요청한 글을 불러오지 못했습니다. 내 문서에서 발행된 글을 확인하거나 목록을 새로고침해 주세요.',true);
    return true;
  }
  if(canNavigate()){
    open(drafts.find(d=>d.id===published.id)||published);
  }
  return true;
}
function open(doc, {keepEditRequest=false}={}) {
  if(!keepEditRequest&&requestedPost){
    requestedPost=null;
    const url=new URL(location.href);
    if(url.searchParams.has('edit')){
      url.searchParams.delete('edit');
      history.replaceState(history.state,'',url);
    }
  }
  clearTimeout(saveTimer);
  storageConflict=false;
  for(const dialog of document.querySelectorAll('.drawer[open]')) dialog.close();
  $('search').value='';
  $('save-state').classList.remove('error');
  $('notice').hidden=true;
  current=structuredClone(doc);
  const m=current.meta; const kind=m.kind;
  $('doc-kind').textContent=kinds[kind];
  $('title').value=m.title||'';$('date').value=m.date||today();$('description').value=m.description||'';
  $('tags').value=(m.tags||[]).join(', ');writing.load(current.body||'');hero.open(m);
  $('share-description').value=m.shareDescription||'';
  $('book-title').value=m.bookTitle||'';$('book-author').value=m.bookAuthor||'';$('progress').value=m.progress||'';
  $('book-genre').value=allowedBookGenres.includes(m.bookGenre)?m.bookGenre:'other';$('book-cover').value=m.bookCover||'';
  $('book-extra').hidden=kind!=='review';$('book-fields').hidden=kind!=='review';$('log-fields').hidden=kind!=='reading-log';
  $('reading-note').hidden=kind==='article';
  for(const o of $('category').options)o.disabled=kind==='article'?o.value==='reading':o.value!=='reading';
  $('category').value=kind==='article'?(m.category==='reading'?'journal':m.category):'reading';
  $('category').disabled=kind!=='article';
  $('book-title').required=kind==='review';$('parent').required=kind==='reading-log';
  renderParents(m.parent);
  $('cover-shortcut').hidden=kind==='reading-log';
  fitField($('title'));fitField($('description'));
  dirty=false;updateEditor();renderDocuments();status();
  window.scrollTo(0,0);
  $('reading-stats').textContent='0자';
  $('save-state').textContent=doc.savedAt ? (cloud?.ready?'비공개 초안 · ':'이 기기 초안 · ')+timeLabel(doc.savedAt) : cloud?.ready?'비공개 동기화 켜짐':'이 기기에 자동 저장';
  if(viaApp&&cloud?.ready)syncStatus(cloud.queue.size?'동기화 대기':'비공개 동기화 완료');
}
function timeLabel(value) {
  return new Date(value).toLocaleString('ko-KR',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});
}
function updateEditor() {
  clearTimeout(countTimer);
  countTimer=setTimeout(()=>{
    try { $('reading-stats').textContent=readingStats(writing.document()); }
    catch { $('reading-stats').textContent=''; }
  },180);
  $('display-date').textContent=$('date').value.replaceAll('-','. ');
  $('board-name').textContent=$('category').selectedOptions[0]?.text || '게시판';
  $('editor-title').textContent=$('title').value.trim()||'제목 없는 글';
  $('preview-title').textContent=$('editor-title').textContent;
  const summary=$('share-description').value.trim()||$('description').value.trim()||'Product, Technology & Business — 프로덕트와 기술, 비즈니스에 대한 기록';
  $('preview-summary').textContent=summary;
  $('share-length').textContent='공유 요약 '+Array.from(summary).length+'자 · LinkedIn 권장 100자 이상';
  const local=drafts.some(d=>d.id===current.id);
  $('doc-state').textContent=dirty?'저장되지 않음':local?(cloud?.ready?'비공개 초안':'이 기기 초안'):current.sha?'저장소 문서':'미저장';
  $('discard').hidden=!local;
  if(dirty)$('save-state').textContent='저장 중…';
}
function collect(publishing=false) {
  const kind=current.meta.kind;
  const meta={...current.meta,title:$('title').value.trim(),date:$('date').value,description:$('description').value.trim(),category:kind==='article'?$('category').value:'reading',tags:$('tags').value.split(',').map(s=>s.trim()).filter(Boolean),kind};
  delete meta.bookTitle;delete meta.bookAuthor;delete meta.bookGenre;delete meta.bookCover;delete meta.progress;delete meta.parent;
  if(kind==='review'){meta.bookTitle=$('book-title').value.trim();meta.bookAuthor=$('book-author').value.trim();meta.bookGenre=$('book-genre').value;const cover=$('book-cover').value.trim();if(cover)meta.bookCover=cover;}
  if(kind==='reading-log'){meta.parent=$('parent').value;meta.progress=$('progress').value.trim();}
  hero.collect(meta,publishing);
  const share=$('share-description').value.trim();
  if(kind!=='reading-log'&&share)meta.shareDescription=share;
  else delete meta.shareDescription;
  return {id:current.id,sha:current.sha,meta,body:writing.read()};
}
function validate(doc,publishing=false) {
  if(!validDoc(doc)||!doc.meta.title.trim())throw new Error('제목과 작성일을 입력하세요.');
  if(doc.meta.kind==='review'&&!doc.meta.bookTitle)throw new Error('책 제목을 입력하세요.');
  if(doc.meta.kind==='review'){
    if(!allowedBookGenres.includes(doc.meta.bookGenre))throw new Error('책 분야를 선택하세요.');
    if(doc.meta.bookCover&&(!doc.meta.bookCover.startsWith(base+'/images/')||!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*\.(?:jpg|jpeg|png|webp|gif|avif)$/i.test(doc.meta.bookCover.slice((base+'/images/').length))))throw new Error('업로드한 표지 경로를 사용하거나 표지 입력을 비워 두세요.');
  }
  if(doc.meta.kind==='reading-log'&&!combined().some(d=>d.id===doc.meta.parent && d.meta.kind==='review'))throw new Error('연결할 책 후기를 먼저 만들고 저장하세요.');
  if(publishing&&doc.meta.kind==='reading-log'&&!remote.some(d=>d.id===doc.meta.parent&&d.meta.kind==='review'&&!d.meta.draft))throw new Error('독서 기록을 공개하려면 먼저 연결된 책 후기를 발행하세요.');
  if(doc.meta.thumbnail && (!localImage(doc.meta.thumbnail)||!doc.meta.thumbnail.startsWith(base+'/images/')||!doc.meta.thumbnail.endsWith('.jpg')))throw new Error('대표 이미지 업로드를 이용하세요.');
  const html=doc.body.match(/(?<!\\)<\/?[A-Za-z][\w-]*(?:\s[^>]*)?\/?>/g)||[];
  if(publishing && html.some(tag=>!tags.has(tag)))throw new Error('편집기에서 지원하는 서식 외에 직접 작성한 HTML 태그는 발행할 수 없습니다.');
}
function saveDraft(manual) {
  clearTimeout(saveTimer);
  if(!dirty && !manual)return true;
  try {
    if(storageConflict)throw Error('다른 탭이 이 초안을 변경했습니다. Markdown을 내려받고 문서를 다시 열어 주세요.');
    const doc=collect();
    if(!validDoc(doc))throw Error('작성일 등 입력을 확인하세요.');
    const previous=drafts.find(d=>d.id===doc.id) || (current.sha ? current : null);
    const saved=withHistory(doc,previous,manual);
    persist([...drafts.filter(d=>d.id!==doc.id),saved]);
    dirty=false;
    updateEditor();
    renderDocuments();
    $('history-open').disabled=busy||!saved.versions.length;
    $('save-state').classList.remove('error');
    if(!viaApp)$('save-state').textContent=(manual?'로컬 저장':'자동 저장')+' · '+timeLabel(saved.savedAt)+(hero.pending?' · 미업로드 이미지 제외':'');
    return true;
  } catch(e) {
    $('save-state').classList.add('error');
    $('save-state').textContent=e.name==='QuotaExceededError'?'저장 공간이 부족합니다. Markdown을 내려받으세요.':e.message||'로컬 저장 실패';
    notice($('save-state').textContent,true);
    return false;
  }
}
function saveLocal() {
  if(saveDraft(true)&&!viaApp)notice('이 기기에 저장했습니다. GitHub로 로그인하면 비공개로 동기화됩니다.');
}
function syncStatus(message,error=false,detail=''){
  for(const id of ['save-state','sync-line','mobile-sync']){
    const el=$(id);
    if(!el)continue;
    el.classList.toggle('error',error);
    el.title=detail||message;
    if(id==='mobile-sync'){
      el.textContent=error?'저장 확인':message.includes('완료')?'동기화됨':'동기화 중';
      el.hidden=!viaApp;
    }else if(!dirty||id!=='save-state')el.textContent=message;
  }
  if(!initialLoad&&viaApp)renderDocuments();
}
function copyDraft(original){
  return {...original,id:uid(),sha:null,savedAt:Date.now(),
    meta:{...original.meta,title:('[충돌 사본] '+(original.meta.title||'제목 없는 글')).slice(0,140)}};
}
function forkDraft(doc){
  const fork=copyDraft(doc);
  drafts=[...drafts.filter(d=>d.id!==doc.id),fork];
  if(current.id===doc.id){
    current.id=fork.id;current.sha=null;
    $('title').value=('[충돌 사본] '+($('title').value||'제목 없는 글')).slice(0,140);
    fitField($('title'));updateEditor();
  }
  renderDocuments();renderParents($('parent').value);
  return fork;
}
function expireLogin(){
  if(!viaApp||closing)return;
  if(dirty&&!saveDraft(false))return notice('로그인이 만료되었습니다. 현재 원고를 내려받아 주세요.',true);
  closing=true;
  const end=async()=>{
    await Promise.all([...cloud?.queue.values()||[]].map(e=>e.prepared));
    if(cloud?.unprotected){closing=false;notice('로그인이 만료되었습니다. 저장하지 못한 원고를 내려받아 주세요.',true);return;}
    clearSession();cloud?.stop();
    sessionStorage.setItem('studio-expired','1');
    location.replace(location.pathname);
  };
  end().catch(()=>{closing=false;notice('저장하지 못한 원고를 내려받아 주세요.',true);});
}
async function startCloud(){
  initialLoad=true;
  const original=drafts;
  const priorValue=localStorage.getItem(storageKey);
  // Keep the current screen intact until the complete authenticated index is available.
  const loaded=new Map();
  const next=new DraftCloud(token,{
    validate:validDoc, status:syncStatus, expired:expireLogin,
    problem:message=>notice(message,true), fork:forkDraft,
    conflict:()=>{conflictPull=true;setTimeout(syncNow,150);},
    protected:id=>!initialLoad&&(busy||(id===current.id&&(dirty||hero.pending||writing.resolving||!!document.querySelector('dialog[open]:not(#library)')))),
    receive:(id,doc)=>{
      if(initialLoad){if(doc)loaded.set(id,doc);return;}
      drafts=drafts.filter(d=>d.id!==id);
      if(doc)drafts.push(doc);
      if(id===current.id){
        const library=$('library').open;
        open(doc||remote.find(d=>d.id===id)||defaultDoc());
        if(library)$('library-open').click();
        notice(doc?'다른 기기에서 수정한 내용을 불러왔습니다.':'다른 기기에서 이 초안을 정리했습니다.');
      }
      renderDocuments();renderParents($('parent').value);
    }
  });
  try{
    const recovered=await next.start();
    if(!viaApp||closing){next.stop();return;}
    cloud=next;
    let copies=0;
    const local=original.map(doc=>({doc,base:0}));
    const writingId=current.id;
    for(const entry of [...recovered,...local]){
      let {doc}=entry;
      const known=loaded.get(doc.id);
      if(known&&known.body===doc.body&&JSON.stringify(known.meta)===JSON.stringify(doc.meta)){
        if(entry.key)localStorage.removeItem(entry.key);
        continue;
      }
      if((known&&next.revision(doc.id)!==entry.base)||next.revision(doc.id)>entry.base||next.queue.has(doc.id)){
        const duplicate=copyDraft(doc);
        if(!entry.key&&writingId===doc.id){
          current.id=duplicate.id;current.sha=null;$('title').value=duplicate.meta.title;fitField($('title'));
        }
        doc=duplicate;copies++;
      }
      loaded.set(doc.id,doc);
      next.stage(doc,entry.key?()=>localStorage.removeItem(entry.key):undefined);
    }
    drafts=[...loaded.values()];
    if(copies)notice('겹치는 초안을 별도 사본으로 보존했습니다.',true);
    const migrated=await next.flush();
    if(migrated)syncStatus('비공개 동기화 완료');
    if((migrated||!next.unprotected)&&localStorage.getItem(storageKey)===priorValue&&original.length)
      localStorage.removeItem(storageKey);
    renderDocuments();renderParents($('parent').value);
    updateEditor();
    lastSync=Date.now();
  }catch(e){next.stop();cloud=null;drafts=original;throw e;}
  finally{initialLoad=false;}
}
async function syncNow(){
  if(!viaApp||busy||closing||initialLoad||document.hidden)return;
  if(syncing)return syncing;
  lastSync=Date.now();
  syncing=(async()=>{
    if(!cloud?.ready){lock(true);try{await startCloud();}finally{lock(false);}return;}
    const active=cloud;
    if(!await active.flush())return;
    conflictPull=false;
    await active.pull();
    if(!active.stopped){
      lastSync=Date.now();
      if(!active.queue.size&&!dirty)syncStatus('비공개 동기화 완료');
    }
  })().catch(e=>{if(viaApp)syncStatus('동기화 대기 · 자동 재시도',true,e.message);}).finally(()=>{syncing=null;});
  return syncing;
}
setInterval(()=>{if(conflictPull||Date.now()-lastSync>=20000)syncNow();},5000);
window.addEventListener('online',syncNow);
window.addEventListener('focus',()=>{if(Date.now()-lastSync>3000)syncNow();});
$('library').addEventListener('toggle',()=>{if($('library').open)syncNow();});
window.addEventListener('pagehide',()=>{if(dirty&&!closing)saveDraft(false);});

function clearLogin(){
  publication.clear();
  cloud?.stop();cloud=null;
  clearTimeout(expires);
  clearSession();
  viaApp=false;token='';remote=[];$('token').value='';
  renderDocuments();renderParents($('parent').value);status();
}
async function restoreLogin(){
  const redirect=readRedirect();
  const doc=redirect?.document;
  requestedPost=editId(doc?.editId)||requestedPost;
  const local=drafts.find(d=>d.id===doc?.id);
  open(local||defaultDoc(doc&&Object.hasOwn(kinds,doc.kind)?doc.kind:'article'),{keepEditRequest:true});
  if(doc?.image)hero.restore(doc.image);
  if(doc?.panel==='library'||doc?.panel==='settings')$(doc.panel+'-open').click();
  else if(requestedPost)$('library-open').click();
  const previous=savedSession();
  if(!redirect&&!previous&&!requestedPost){
    try{if(sessionStorage.getItem('studio-expired')){sessionStorage.removeItem('studio-expired');notice('로그인이 만료되었습니다. 내 문서에서 다시 로그인하세요.');}}catch{}
    return;
  }
  lock(true);
  try {
    if(!redirect&&!previous){
      $('sync-tip').textContent='다른 탭에 열린 스튜디오의 로그인을 확인하는 중입니다.';
    }
    const active=redirect?await redirect.exchange():previous||await requestTabSession();
    if(!active)return;
    const {ticket,expiry}=active;
    viaApp=true;token=ticket;
    syncStatus('비공개 초안 불러오는 중…');
    expires=setTimeout(expireLogin,Math.max(1,expiry*1000-Date.now()));
    const [cloudResult,postsResult]=await Promise.allSettled([startCloud(),refresh()]);
    if(closing)return;
    if(cloudResult.status==='rejected'){syncStatus('동기화 대기 · 연결 확인',true);notice('비공개 저장소 연결을 확인하세요. 새로고침으로 다시 시도할 수 있어요.',true);return;}
    if(postsResult.status==='rejected')throw postsResult.reason;
    const errors=postsResult.value;
    if(openRequestedPost())return;
    if(doc&&!local&&!doc.image){
      const match=drafts.find(d=>d.id===doc.id)||remote.find(d=>d.id===doc.id);
      if(match)open(match);
    }
    if(redirect&&!errors)notice('GitHub에 로그인했습니다. 발행할 내용을 확인하세요.');
  }catch(e){notice(e.message||'GitHub 로그인에 실패했습니다.',true);}
  finally{lock(false);}
}
$('github-login').onclick=async()=>{
  if(busy||token)return;
  if(writing.resolving)return notice('링크 정보를 불러온 후 로그인하세요.');
  if(storageConflict||!saveDraft(false))return notice('초안을 저장할 수 없습니다. 백업 후 다시 로그인하세요.',true);
  lock(true);
  try {
    const doc={id:current.id,kind:current.meta.kind,panel:document.querySelector('.drawer[open]')?.id,image:await hero.snapshot(),editId:requestedPost};
    leaving=true;
    await startLogin(doc);
  }catch(e){leaving=false;lock(false);notice(e.message||'로그인 페이지를 열 수 없습니다.',true);}
};
window.addEventListener('pageshow',e=>{
  if(e.persisted&&leaving){leaving=false;lock(false);readRedirect();}
  if(e.persisted&&viaApp&&!savedSession())expireLogin();
});
async function connect() {
  if(busy||token)return;
  let candidate=$('token').value.trim();$('token').value='';
  if(!candidate){notice('토큰을 입력하세요.',true);return;}
  token=candidate;candidate='';lock(true);
  try {
    const [user,repository]=await Promise.all([api('/user'),api(repo)]);
    if(user.login.toLowerCase()!=='kimkm1697'||repository.full_name.toLowerCase()!=='kimkm1697/hello-blog')throw new Error('블로그 소유자 계정의 토큰을 사용하세요.');
    if(repository.permissions?.push===false)throw new Error('저장소에 쓰기 권한이 없는 계정입니다.');
    $('auth-panel').hidden=true;
    const errors=await refresh();
    if(!openRequestedPost()&&!errors)notice('GitHub에 연결되었습니다. 토큰은 이 탭의 메모리에만 있습니다.');
  }catch(e){token='';remote=[];renderDocuments();notice(e.message||'GitHub 연결 실패',true);}
  finally {lock(false);}
}
async function publish(event) {
  event.preventDefault();if(!token||busy)return;
  let saving=false;
  try {
    if(writing.resolving)throw Error('링크 정보를 불러온 후 발행하세요.');
    if(storageConflict)throw Error('다른 탭의 변경이 있습니다. Markdown을 백업하고 최신 문서를 열어 주세요.');
    const doc=collect(true);validate(doc,true);
    if(!viaApp&&mediaNames(doc).length)throw Error('비공개 사진이 있습니다. GitHub로 로그인해 발행하세요.');
    if(!confirm('“'+doc.meta.title+'”과 사용한 사진을 공개 GitHub 저장소에 반영할까요? 위치 정보 등 개인 정보가 없는지 확인하세요.'))return;
    lock(true);
    $('settings').close();
    saving=true;
    if(viaApp){
      publication.preparing(doc.meta.title);
      if(!cloud?.ready||!saveDraft(false)||!await cloud.flush()||cloud.queue.size||current.id!==doc.id)
        throw Error('비공개 초안 동기화 상태를 확인하고 다시 발행하세요.');
    }
    const output=viaApp?publicCopy(doc):doc;
    const body={message:'Publish: '+doc.meta.title.slice(0,80),content:textTo64(serialize(output)),branch};
    if(doc.sha)body.sha=doc.sha;
    publication.saving(doc.meta.title);
    const result=viaApp?await cloud.publish(doc,body):await api(repo+'/contents/'+folder+'/'+encodeURIComponent(doc.id)+'.md',{method:'PUT',body});
    saving=false;
    publication.saved(doc,result);
    const saved={...output,sha:result.content.sha,meta:{...output.meta,draft:false}};
    remote=[...remote.filter(d=>d.id!==doc.id),saved];
    try {if(cloud)await cloud.remove(doc.id);persist(drafts.filter(d=>d.id!==doc.id));}
    catch {open(saved);notice('발행 커밋은 성공했습니다. 최신 비공개 초안이 남아 있으니 내 문서에서 확인하세요.',true);return;}
    open(saved);
  }catch(e){
    if(saving)publication.error(e.message||'내 문서에서 저장 결과를 확인하세요.');
    else notice(e.message||'발행 실패',true);
  }
  finally{lock(false);}
}
async function upload(file,mode='body') {
  if(!file||!cloud?.ready||busy)return;
  const formats={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','image/avif':'avif'};
  const error=message=>{if(mode==='card')$('dialog-error').textContent=message;else notice(message,true);};
  if(!formats[file.type]||file.size>8*1024*1024){error('JPEG, PNG, WebP, GIF, AVIF 형식의 8MB 이하 이미지를 선택하세요.');return;}
  lock(true);
  try {
    const src=await cloud.upload(file,formats[file.type]);
    if(mode==='cover'){$('book-cover').value=src;markDirty();}
    else if(mode==='thumbnail')hero.uploaded(src);
    else if(mode==='card'){writing.selectImage(src);$('dialog-error').textContent='비공개 사진을 첨부했습니다.';return;}
    else writing.insertImage(src,prompt('사진 설명을 입력하세요.')||'');
    saveDraft(false);
    notice('비공개로 첨부했습니다. 이 글을 발행할 때 함께 공개됩니다.');
  }catch(e){error(e.message||'사진 업로드 실패');}finally{lock(false);}
}
function exportBackup(){
  if(dirty&&!saveDraft(false))return;
  const blob=new Blob([JSON.stringify({version:1,drafts},null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='kevins-notes-drafts-'+today()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function importBackup(file){
  if(!file||file.size>10*1024*1024)return notice('10MB 이하의 백업 JSON 파일을 선택하세요.',true);
  try {
    const data=JSON.parse(await file.text());
    if(data.version!==1||!Array.isArray(data.drafts)||!data.drafts.every(validDoc))throw new Error('올바른 백업 파일이 아닙니다.');
    if(!confirm(data.drafts.length+'개의 초안을 가져올까요? 같은 ID의 기존 초안은 유지합니다.'))return;
    const map=new Map(data.drafts.map(d=>[d.id,d]));for(const d of drafts)map.set(d.id,d);
    persist([...map.values()]);renderDocuments();renderParents($('parent').value);notice('초안 백업을 가져왔습니다.');
  }catch(e){notice(e.message||'백업 가져오기 실패',true);}
}
$('connect-open').addEventListener('click',()=>{$('auth-panel').hidden=!$('auth-panel').hidden;if(!$('auth-panel').hidden)$('token').focus();});
$('connect').addEventListener('click',connect);
$('disconnect').addEventListener('click',async()=>{
  if(busy)return;
  if(viaApp&&(!saveDraft(false)||cloud?.unprotected&&!(await cloud.flush())&&cloud.unprotected))return notice('변경 사항을 저장한 후 로그아웃하세요.',true);
  if(hero.pending&&!confirm('아직 첨부하지 않은 대표 이미지 선택이 사라집니다. 로그아웃할까요?'))return;
  const ticket=viaApp?token:null;
  lock(true);
  if(ticket){closing=true;$('studio').hidden=true;await cloud?.flush();}
  clearLogin();
  const revoked=!ticket||await logout(ticket);
  lock(false);
  if(ticket){location.replace(location.pathname);return;}
  notice(revoked?'로그아웃했습니다. 로컬 초안은 유지됩니다.':'이 탭에서 로그아웃했습니다. GitHub 세션 해제 여부는 확인하지 못했습니다.',!revoked);
});
$('refresh').addEventListener('click',async()=>{
  await syncNow();
  lock(true);
  try{
    const errors=await refresh();
    if(!openRequestedPost()&&!errors)notice('발행된 글 목록을 갱신했습니다.');
  }catch(e){notice(e.message,true);}
  finally{lock(false);}
});
$('filter').addEventListener('change',renderDocuments);
document.querySelectorAll('[data-new]').forEach(btn=>btn.addEventListener('click',()=>{if(canNavigate())open(defaultDoc(btn.dataset.new));}));
$('editor-form').addEventListener('input',e=>{if(e.target.type!=='file'&&!['auto-card','token'].includes(e.target.id)&&!e.target.closest('#writing-area'))markDirty();});
$('editor-form').addEventListener('submit',event=>{
  if(event.submitter!==$('publish')||!$('settings').open){event.preventDefault();return;}
  publish(event);
});
$('settings').addEventListener('keydown',e=>{
  if(e.key==='Enter'&&e.target.tagName==='INPUT'&&!e.isComposing){
    e.preventDefault();
    if(e.target.id==='token')connect();
  }
});
$('local-save').addEventListener('click',saveLocal);
$('discard').addEventListener('click',async()=>{
  if(busy||!confirm((viaApp?'모든 기기에서 이 비공개 초안을 삭제할까요?':'이 브라우저의 초안을 삭제할까요?')+' 발행된 글은 그대로 유지됩니다.'))return;
  const id=current.id;
  lock(true);
  try{
    clearTimeout(saveTimer);
    if(viaApp){
      if(!cloud?.ready||!await cloud.flush()||current.id!==id)throw Error('동기화 상태를 먼저 확인하세요.');
      await cloud.remove(id);
    }
    persist(drafts.filter(d=>d.id!==id));
    open(remote.find(d=>d.id===id)||defaultDoc());notice('초안을 삭제했습니다.');
  }catch(e){notice(e.message,true);}finally{lock(false);}
});
$('image').addEventListener('change',e=>{const file=e.target.files[0];e.target.value='';upload(file);});
$('cover-image').addEventListener('change',e=>{const file=e.target.files[0];e.target.value='';upload(file,'cover');});
$('card-file').addEventListener('change',e=>{const file=e.target.files[0];e.target.value='';upload(file,'card');});
$('export').addEventListener('click',exportBackup);
$('import').addEventListener('change',e=>{const file=e.target.files[0];e.target.value='';importBackup(file);});
window.addEventListener('beforeunload',e=>{
  if(!closing&&!leaving&&((dirty&&!saveDraft(false))||cloud?.unprotected||hero.pending||writing.resolving)){e.preventDefault();e.returnValue='';}
});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&dirty)saveDraft(false);
  if(!document.hidden)syncNow();
});
window.addEventListener('storage',event=>{
  if(viaApp)return;
  if(event.key!==storageKey&&event.key!==null)return;
  const prior=drafts.find(d=>d.id===current.id);
  loadDrafts();
  const next=drafts.find(d=>d.id===current.id);
  if(JSON.stringify(prior)!==JSON.stringify(next)){
    storageConflict=true;
    notice('다른 탭에서 현재 문서를 변경했습니다. 편집 내용을 Markdown으로 내려받고 최신 문서를 다시 여세요.',true);
  }
  renderDocuments();
});
window.addEventListener('keydown',event=>{
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'&&!document.querySelector('dialog[open]')){
    event.preventDefault();
    if(!busy)saveLocal();
  }
});
$('download-md').onclick=()=>{
  const doc=collect();
  const markdown='---\n'+stringify({...doc.meta,draft:true},{lineWidth:0})+'---\n\n'+doc.body+'\n';
  const url=URL.createObjectURL(new Blob([markdown],{type:'text/markdown;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url;link.download=doc.id+'.md';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};
$('history-close').onclick=()=>$('history').close();
$('history-open').onclick=()=>{
  if((dirty&&!saveDraft(true))||storageConflict)return;
  const doc=drafts.find(d=>d.id===current.id);
  if(!doc?.versions?.length)return;
  $('versions').replaceChildren();
  for (const snapshot of doc.versions){
    const row=document.createElement('section');
    const title=document.createElement('strong'), time=document.createElement('time');
    const text=document.createElement('pre'), restore=document.createElement('button');
    title.textContent=snapshot.meta.title||'제목 없는 글';
    time.textContent=timeLabel(snapshot.savedAt);
    text.textContent=snapshot.body||'본문 없음';
    restore.type='button';restore.textContent='이 버전 복원';
    restore.onclick=()=>{
      if(storageConflict||!confirm('이전 버전을 초안으로 복원할까요? 현재 초안도 이력에 남습니다.'))return;
      if(hero.pending&&!confirm('업로드하지 않은 대표 이미지 선택이 사라집니다. 복원할까요?'))return;
      const restored=withHistory({id:doc.id,sha:doc.sha,meta:snapshot.meta,body:snapshot.body},doc,true);
      try {
        persist([...drafts.filter(d=>d.id!==doc.id),restored]);
        $('history').close();
        open(restored);
        notice('이전 버전을 초안에 복원했습니다. 공개된 글은 그대로입니다.');
      }catch { $('history').close();notice('저장 공간을 확인하세요. 복원하지 못했습니다.',true); }
    };
    row.append(title,time,text,restore);
    $('versions').append(row);
  }
  $('history').showModal();
};
initDesk(writing,renderDocuments);
watchOwnerPresence();
loadDrafts();restoreLogin();
