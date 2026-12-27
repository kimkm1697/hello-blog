import { parse, stringify } from 'yaml';
import { Editor, Mark } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import Image from '@tiptap/extension-image';
import { Markdown } from '@tiptap/markdown';
import { categories, bookGenres } from './categories';
const $ = id => document.getElementById(id);
const repo = '/repos/kimkm1697/hello-blog';
const folder = 'src/content/posts';
const branch = 'main';
const base = $('studio').dataset.base;
const storageKey = 'kevins-notes-drafts-v1';
const kinds = {article:'일반 글',review:'책 후기','reading-log':'독서 기록'};
const allowedIds = categories.map(c=>c.id);
const allowedBookGenres = bookGenres.map(g=>g.id);
const slugPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,179}$/;
let token = '', remote = [], drafts = [], current, busy = false, dirty = false;
let sourceMode=false, previewData='', previewPath='';
const inkValues=['green','red','muted'];
const Ink=Mark.create({
  name:'ink',
  addAttributes(){return {ink:{default:'green',parseHTML:el=>inkValues.includes(el.dataset.ink)?el.dataset.ink:'green',renderHTML:attrs=>({'data-ink':inkValues.includes(attrs.ink)?attrs.ink:'green'})}};},
  parseHTML(){return [{tag:'span[data-ink]'}];},
  renderHTML({HTMLAttributes}){return ['span',HTMLAttributes,0];},
  markdownTokenName:'ink',
  parseMarkdown(token, helpers){return helpers.applyMark('ink',helpers.parseInline(token.tokens||[]),{ink:token.ink});},
  renderMarkdown(node,helpers){return '<span data-ink="'+(inkValues.includes(node.attrs?.ink)?node.attrs.ink:'green')+'">'+helpers.renderChildren(node)+'</span>';},
  markdownTokenizer:{name:'ink',level:'inline',start:src=>src.indexOf('<span data-ink="'),tokenize(src,_tokens,lexer){const m=src.match(/^<span data-ink="(green|red|muted)">([\s\S]+?)<\/span>/);if(m)return {type:'ink',raw:m[0],ink:m[1],tokens:lexer.inlineTokens(m[2])};}}
});
const rich=new Editor({
  element:$('rich-body'),extensions:[StarterKit.configure({link:{openOnClick:false,autolink:false}}),TableKit,Image,Ink,Markdown],
  content:'',contentType:'markdown',
  editorProps:{attributes:{'aria-label':'서식 있는 본문',role:'textbox','aria-multiline':'true'}},
  onUpdate:({editor})=>{if(sourceMode)return;$('body').value=editor.getMarkdown();dirty=true;if(current)updateEditor();},
  onSelectionUpdate:()=>refreshToolbar()
});
function refreshToolbar(){
 const act={bold:'bold',italic:'italic',underline:'underline',quote:'blockquote',bullet:'bulletList',ordered:'orderedList'};
 document.querySelectorAll('[data-format]').forEach(btn=>{
 const f=btn.dataset.format;const active=act[f]?rich.isActive(act[f]):/^h[123]$/.test(f)?rich.isActive('heading',{level:Number(f[1])}):inkValues.includes(f)?rich.isActive('ink',{ink:f}):false;
 btn.setAttribute('aria-pressed',String(active));
 });
}
function loadRich(){
 try{rich.commands.setContent($('body').value,{contentType:'markdown',emitUpdate:false});}
 catch(e){sourceMode=true;notice('서식 모드에서 열 수 없는 문서입니다. Markdown 원문을 유지합니다.',true);}
 $('body').hidden=!sourceMode;$('rich-body').hidden=sourceMode;$('rich-toolbar').hidden=sourceMode;
 $('mode-toggle').textContent=sourceMode?'서식 편집기로 돌아가기':'Markdown 원문';
}
function askLink(card){
 const value=prompt('링크 주소 (https://...)');if(!value)return;
 let url;try{url=new URL(value);if(!['http:','https:'].includes(url.protocol))throw Error();}catch{return notice('올바른 http 또는 https 링크를 입력하세요.',true);}
 const title=prompt('링크 제목',rich.state.doc.textBetween(rich.state.selection.from,rich.state.selection.to)||url.hostname);if(!title)return;
 const summary=card?prompt('카드에 표시할 한 줄 설명 (선택)',''):undefined;if(card&&summary===null)return;
 if(card){const pos=rich.state.selection.$to.depth?rich.state.selection.$to.after(1):rich.state.selection.to;rich.chain().focus().insertContentAt(pos,[{type:'paragraph',content:[{type:'text',text:title,marks:[{type:'link',attrs:{href:url.href,title:'card:'+summary}}]}]},{type:'paragraph'}]).run();}
 else rich.chain().focus().insertContent({type:'text',text:title,marks:[{type:'link',attrs:{href:url.href}}]}).run();
}
function format(f){
 if(busy||sourceMode)return;const c=rich.chain().focus();
 if(f==='paragraph')c.setParagraph().run();
 else if(/^h[123]$/.test(f))c.toggleHeading({level:Number(f[1])}).run();
 else if(f==='bold')c.toggleBold().run();else if(f==='italic')c.toggleItalic().run();else if(f==='underline')c.toggleUnderline().run();
 else if(inkValues.includes(f))c.setMark('ink',{ink:f}).run();else if(f==='no-color')c.unsetMark('ink').run();
 else if(f==='quote')c.toggleBlockquote().run();else if(f==='bullet')c.toggleBulletList().run();else if(f==='ordered')c.toggleOrderedList().run();
 else if(f==='table')c.insertTable({rows:3,cols:2,withHeaderRow:true}).run();else if(f==='row')c.addRowAfter().run();else if(f==='column')c.addColumnAfter().run();else if(f==='delete-row')c.deleteRow().run();else if(f==='delete-column')c.deleteColumn().run();
 else if(f==='undo')c.undo().run();else if(f==='redo')c.redo().run();else if(f==='link'||f==='card')askLink(f==='card');
 refreshToolbar();
}
function updatePreview(){
 const path=$('thumbnail').value;
 $('preview-image').src=previewData&&previewPath===path?previewData:path||base+'/images/default-share.png';
 $('preview-title').textContent=$('title').value.trim()||'제목 없는 글';
 $('preview-description').textContent=$('description').value;
}
async function socialFile(file){
 const bm=await createImageBitmap(file);const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=630;
 const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,1200,630);
 const scale=Math.max(1200/bm.width,630/bm.height);ctx.drawImage(bm,(1200-bm.width*scale)/2,(630-bm.height*scale)/2,bm.width*scale,bm.height*scale);bm.close();
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.88));if(!blob)throw Error('이미지 변환 실패');
 return {blob,preview:canvas.toDataURL('image/jpeg',.88)};
}

function notice(message, error=false) {
  const el=$('notice'); el.hidden=false; el.textContent=message; el.classList.toggle('error',error);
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
    && ['description','bookTitle','bookAuthor','bookGenre','bookCover','thumbnail','parent','progress'].every(k=>doc.meta[k]===undefined||typeof doc.meta[k]==='string')
    && typeof doc.body==='string' && (doc.sha===null || /^[0-9a-f]{40}$/i.test(doc.sha));
}
function loadDrafts() {
  try {const raw=JSON.parse(localStorage.getItem(storageKey)||'[]');drafts=Array.isArray(raw)?raw.filter(validDoc):[];}
  catch {drafts=[];notice('저장된 로컬 초안을 읽을 수 없습니다. 백업 파일을 확인하세요.',true);}
}
function persist(next) {
  localStorage.setItem(storageKey,JSON.stringify(next));drafts=next;
}
function status() {
  $('connection-status').textContent=token?'GitHub 연결됨':'연결되지 않음';
  $('connect-open').hidden=!!token; $('disconnect').hidden=!token;
  $('refresh').disabled=!token||busy;
  $('publish').disabled=!token||busy;
  $('image').disabled=!token||busy;
  $('cover-image').disabled=!token||busy;
  $('thumbnail-image').disabled=!token||busy;$('thumbnail-clear').disabled=busy;
  $('thumbnail-upload-label').classList.toggle('disabled',!token||busy);
  $('thumbnail-upload-label').setAttribute('aria-disabled',String(!token||busy));
  $('mode-toggle').disabled=busy;rich.setEditable(!busy,false);
  $('cover-upload-label').classList.toggle('disabled',!token||busy);
  $('cover-upload-label').setAttribute('aria-disabled',String(!token||busy));
  $('upload-label').classList.toggle('disabled',!token||busy);
  $('upload-label').setAttribute('aria-disabled',String(!token||busy));
  $('connect').disabled=busy;
  $('disconnect').disabled=busy;
  $('local-save').disabled=busy;
  $('discard').disabled=busy;
  $('import').disabled=busy;
  for(const id of ['title','date','book-title','book-author','book-genre','book-cover','parent','progress','description','tags','body']) $(id).disabled=busy;
  $('category').disabled=busy||current?.meta.kind!=='article';
  document.querySelectorAll('[data-format]').forEach(e=>e.disabled=busy);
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
  const response=await fetch('https://api.github.com'+path,{method:options.method||'GET',
    headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token,'X-GitHub-Api-Version':'2022-11-28',...(options.body?{'Content-Type':'application/json'}:{})},
    body:options.body?JSON.stringify(options.body):undefined,redirect:'error',cache:'no-store',credentials:'omit'});
  const result=await response.json();
  if(!response.ok) {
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
  return [...map.values()].sort((a,b)=>b.meta.date.localeCompare(a.meta.date)||b.id.localeCompare(a.id));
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
function renderDocuments() {
  const filter=$('filter').value, list=$('documents');list.replaceChildren();
  let docs=combined().filter(d=>filter==='all'||(filter==='local'?d.origin==='local':d.meta.kind===filter));
  if(!docs.length){const p=document.createElement('p');p.className='empty';p.textContent=token?'아직 등록된 문서가 없습니다.':'GitHub 연결 후 공개 글을 불러올 수 있습니다.';list.append(p);}
  for(const d of docs){
    const button=document.createElement('button');button.type='button';button.className='doc'+(current?.id===d.id?' active':'');button.disabled=busy;
    const title=document.createElement('span');title.textContent=d.meta.title||'제목 없는 글';
    const sub=document.createElement('small');sub.textContent=kinds[d.meta.kind]+' · '+d.meta.date+' · '+(d.origin==='local'?'로컬 초안':d.meta.draft?'저장소 초안(공개 원본)':'발행됨');
    button.append(title,sub);button.addEventListener('click',()=>{if(canNavigate())open(d)});list.append(button);
  }
}
function canNavigate(){return !dirty||confirm('아직 저장하지 않은 변경 사항이 있습니다. 이동할까요?');}
function open(doc) {
  current=structuredClone(doc);
  const m=current.meta; const kind=m.kind;
  $('doc-kind').textContent=kinds[kind];
  $('title').value=m.title||'';$('date').value=m.date||today();$('description').value=m.description||'';
  $('tags').value=(m.tags||[]).join(', ');$('body').value=current.body||'';$('thumbnail').value=m.thumbnail||'';loadRich();
  $('book-title').value=m.bookTitle||'';$('book-author').value=m.bookAuthor||'';$('progress').value=m.progress||'';
  $('book-genre').value=allowedBookGenres.includes(m.bookGenre)?m.bookGenre:'other';$('book-cover').value=m.bookCover||'';
  $('book-extra').hidden=kind!=='review';$('book-fields').hidden=kind!=='review';$('log-fields').hidden=kind!=='reading-log';
  $('reading-note').hidden=kind==='article';
  for(const o of $('category').options)o.disabled=kind==='article'?o.value==='reading':o.value!=='reading';
  $('category').value=kind==='article'?(m.category==='reading'?'journal':m.category):'reading';
  $('category').disabled=kind!=='article';
  $('book-title').required=kind==='review';$('parent').required=kind==='reading-log';
  renderParents(m.parent);
  dirty=false;updateEditor();renderDocuments();status();
}
function updateEditor() {
  $('editor-title').textContent=$('title').value.trim()||'제목 없는 글';
  const local=drafts.some(d=>d.id===current.id);
  $('doc-state').textContent=dirty?'저장되지 않음':local?'로컬 초안':current.sha?'저장소 문서':'미저장';
  $('discard').hidden=!local;updatePreview();
}
function collect() {
  const kind=current.meta.kind;
  const meta={...current.meta,title:$('title').value.trim(),date:$('date').value,description:$('description').value.trim(),category:kind==='article'?$('category').value:'reading',tags:$('tags').value.split(',').map(s=>s.trim()).filter(Boolean),kind};
  delete meta.thumbnail;if($('thumbnail').value)meta.thumbnail=$('thumbnail').value;
  delete meta.bookTitle;delete meta.bookAuthor;delete meta.bookGenre;delete meta.bookCover;delete meta.progress;delete meta.parent;
  if(kind==='review'){meta.bookTitle=$('book-title').value.trim();meta.bookAuthor=$('book-author').value.trim();meta.bookGenre=$('book-genre').value;const cover=$('book-cover').value.trim();if(cover)meta.bookCover=cover;}
  if(kind==='reading-log'){meta.parent=$('parent').value;meta.progress=$('progress').value.trim();}
  return {id:current.id,sha:current.sha,meta,body:$('body').value};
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
  if(doc.meta.thumbnail&&(!doc.meta.thumbnail.startsWith(base+'/images/')||!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*\.(?:jpg|jpeg|png|webp)$/i.test(doc.meta.thumbnail.slice((base+'/images/').length))))throw new Error('대표 이미지 경로가 올바르지 않습니다.');
  const bodyWithoutMarks=doc.body.replace(/<\/?u>|<span data-ink="(?:green|red|muted)">|<\/span>/g,'');
  if(publishing && /<\/?[A-Za-z][\w-]*(?:\s|\/?>)/.test(bodyWithoutMarks))throw new Error('보안을 위해 HTML 태그 대신 Markdown 형식을 사용하세요.');
}
function insertText(text) {
  const el=$('body');const start=el.selectionStart,end=el.selectionEnd;
  el.setRangeText(text,start,end,'end');el.focus();dirty=true;updateEditor();
}
function saveLocal() {
  try {const doc=collect();validate(doc);persist([...drafts.filter(d=>d.id!==doc.id),doc]);open(doc);notice('이 브라우저에 초안을 저장했습니다. 공개되지 않으며 다른 기기와 자동 동기화되지 않습니다.');}
  catch(e){notice(e.message||'로컬 저장 실패',true);}
}
async function connect() {
  if(busy)return;
  let candidate=$('token').value.trim();$('token').value='';
  if(!candidate){notice('토큰을 입력하세요.',true);return;}
  token=candidate;candidate='';lock(true);
  try {
    const [user,repository]=await Promise.all([api('/user'),api(repo)]);
    if(user.login.toLowerCase()!=='kimkm1697'||repository.full_name.toLowerCase()!=='kimkm1697/hello-blog')throw new Error('블로그 소유자 계정의 토큰을 사용하세요.');
    if(repository.permissions?.push===false)throw new Error('저장소에 쓰기 권한이 없는 계정입니다.');
    $('auth-panel').hidden=true;const errors=await refresh();if(!errors)notice('GitHub에 연결되었습니다. 토큰은 이 탭의 메모리에만 있습니다.');
  }catch(e){token='';remote=[];renderDocuments();notice(e.message||'GitHub 연결 실패',true);}
  finally {lock(false);}
}
async function publish(event) {
  event.preventDefault();if(!token||busy)return;
  try {
    const doc=collect();validate(doc,true);
    if(!confirm('“'+doc.meta.title+'”을 공개 GitHub 저장소에 반영할까요? 원문과 변경 이력도 공개됩니다.'))return;
    lock(true);
    const body={message:'Publish: '+doc.meta.title.slice(0,80),content:textTo64(serialize(doc)),branch};
    if(doc.sha)body.sha=doc.sha;
    const result=await api(repo+'/contents/'+folder+'/'+encodeURIComponent(doc.id)+'.md',{method:'PUT',body});
    const saved={...doc,sha:result.content.sha,meta:{...doc.meta,draft:false}};
    remote=[...remote.filter(d=>d.id!==doc.id),saved];
    try {persist(drafts.filter(d=>d.id!==doc.id));}
    catch {drafts=drafts.filter(d=>d.id!==doc.id);notice('발행 커밋은 성공했으나 로컬 초안 정리에 실패했습니다. 백업을 확인하세요.',true);open(saved);return;}
    open(saved);notice('GitHub 커밋 완료. GitHub Actions에서 배포가 성공하면 공개 페이지에 반영됩니다.');
  }catch(e){notice(e.message||'발행 실패',true);}
  finally{lock(false);}
}
async function upload(file,asCover=false,asThumbnail=false) {
  if(!file||!token||busy)return;
  const formats={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','image/avif':'avif'};
  if(!formats[file.type]||file.size>8*1024*1024){notice('JPEG, PNG, WebP, GIF, AVIF 형식의 8MB 이하 이미지를 선택하세요.',true);return;}
  if(!confirm('선택한 사진은 즉시 공개 GitHub 저장소에 저장됩니다. 위치 정보 등 개인 정보가 없는 사진인지 확인했나요?'))return;
  lock(true);
  try {
    const normalized=asThumbnail?await socialFile(file):null;
    const name=uid()+'.'+(asThumbnail?'jpg':formats[file.type]),path='public/images/'+name;
    await api(repo+'/contents/'+path,{method:'PUT',body:{message:'Upload image: '+name,content:bytesTo64(new Uint8Array(await (normalized?.blob||file).arrayBuffer())),branch}});
    if(asThumbnail){previewData=normalized.preview;previewPath=base+'/images/'+name;$('thumbnail').value=previewPath;dirty=true;updateEditor();notice('대표 이미지를 업로드했습니다. 글을 발행하면 공유 카드에도 반영됩니다.');}
    else if(asCover){$('book-cover').value=base+'/images/'+name;dirty=true;updateEditor();notice('책 표지를 업로드했습니다. 후기를 저장하면 책 목록에도 표시됩니다.');}
    else{if(sourceMode)insertText('\n![사진 설명]('+base+'/images/'+name+')\n');else{rich.setEditable(true,false);rich.chain().focus().setImage({src:base+'/images/'+name,alt:'사진 설명'}).run();}notice('사진을 GitHub에 업로드했습니다. 삽입된 Markdown의 “사진 설명”을 바꿔 주세요.');}
  }catch(e){notice(e.message||'사진 업로드 실패',true);}finally{lock(false);}
}
function exportBackup(){
  const blob=new Blob([JSON.stringify({version:1,drafts},null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='kevins-notes-drafts-'+today()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function importBackup(file){
  if(!file||file.size>10*1024*1024)return notice('10MB 이하의 백업 JSON 파일을 선택하세요.',true);
  try {
    const data=JSON.parse(await file.text());
    if(data.version!==1||!Array.isArray(data.drafts)||!data.drafts.every(validDoc))throw new Error('올바른 백업 파일이 아닙니다.');
    if(!confirm(data.drafts.length+'개의 초안을 가져올까요? 같은 ID의 기존 로컬 초안은 유지합니다.'))return;
    const map=new Map(data.drafts.map(d=>[d.id,d]));for(const d of drafts)map.set(d.id,d);
    persist([...map.values()]);renderDocuments();renderParents($('parent').value);notice('로컬 초안 백업을 가져왔습니다.');
  }catch(e){notice(e.message||'백업 가져오기 실패',true);}
}
$('connect-open').addEventListener('click',()=>{$('auth-panel').hidden=!$('auth-panel').hidden;if(!$('auth-panel').hidden)$('token').focus();});
$('connect').addEventListener('click',connect);
$('disconnect').addEventListener('click',()=>{token='';remote=[];$('token').value='';renderDocuments();renderParents($('parent').value);status();notice('GitHub 연결을 해제했습니다. 로컬 초안은 유지됩니다.');});
$('refresh').addEventListener('click',async()=>{lock(true);try{const errors=await refresh();if(!errors)notice('저장소의 최신 목록을 불러왔습니다. 편집 중인 문서는 그대로 유지됩니다.');}catch(e){notice(e.message,true);}finally{lock(false);}});
$('filter').addEventListener('change',renderDocuments);
document.querySelectorAll('[data-new]').forEach(btn=>btn.addEventListener('click',()=>{if(canNavigate())open(defaultDoc(btn.dataset.new));}));
document.querySelectorAll('[data-format]').forEach(btn=>{btn.addEventListener('mousedown',e=>e.preventDefault());btn.addEventListener('click',()=>format(btn.dataset.format));});
$('mode-toggle').addEventListener('click',()=>{sourceMode=!sourceMode;loadRich();if(sourceMode)$('body').focus();else rich.commands.focus();});
$('thumbnail-clear').addEventListener('click',()=>{$('thumbnail').value='';previewData='';previewPath='';dirty=true;updateEditor();});
$('thumbnail-image').addEventListener('change',e=>{const file=e.target.files[0];e.target.value='';upload(file,false,true);});
$('editor-form').addEventListener('input',()=>{dirty=true;updateEditor();});
$('editor-form').addEventListener('submit',publish);
$('local-save').addEventListener('click',saveLocal);
$('discard').addEventListener('click',()=>{if(confirm('이 브라우저의 초안만 삭제할까요? 이미 공개된 글은 삭제하지 않습니다.')){try {persist(drafts.filter(d=>d.id!==current.id));const r=remote.find(d=>d.id===current.id);open(r||defaultDoc());notice('로컬 초안을 삭제했습니다.');}catch(e){notice(e.message,true);}}});
$('image').addEventListener('change',e=>{const file=e.target.files[0];e.target.value='';upload(file);});
$('cover-image').addEventListener('change',e=>{const file=e.target.files[0];e.target.value='';upload(file,true);});
$('export').addEventListener('click',exportBackup);
$('import').addEventListener('change',e=>{const file=e.target.files[0];e.target.value='';importBackup(file);});
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
loadDrafts();open(defaultDoc());
