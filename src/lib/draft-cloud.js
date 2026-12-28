import {studioApi} from './github-login.js';

const prefix='studio-outbox-v2/';
const encoder=new TextEncoder();
const text=new TextDecoder();
const uuid=()=>crypto.randomUUID();
const binary=data=>Uint8Array.from(atob(data.replaceAll('-','+').replaceAll('_','/')),ch=>ch.charCodeAt(0));
function b64(data){
  let raw='';
  for(let i=0;i<data.length;i+=32768)raw+=String.fromCharCode(...data.subarray(i,i+32768));
  return btoa(raw);
}
const asset=/\/hello-blog\/images\/(private-[a-f0-9-]{36}\.(?:jpg|png|webp|gif|avif))/g;
export function mediaNames(doc) {
  return [...new Set([...JSON.stringify(doc).matchAll(asset)].map(m=>m[1]))];
}
export function publicCopy(doc){
  return JSON.parse(JSON.stringify(doc).replace(asset,(_,name)=>'/hello-blog/images/'+name.replace('private-','photo-')));
}
export const privateName=src=>typeof src==='string'&&src.startsWith('/hello-blog/images/private-')?src.split('/').pop():null;
const media=new Map();
const loading=new Map();
let provider;
export function releaseMedia(){
  provider=null;
  for(const {url} of media.values())URL.revokeObjectURL(url);
  media.clear();loading.clear();
}
function remember(name,blob){
  const entry={url:URL.createObjectURL(blob),blob};
  media.set(name,entry);
  return entry;
}
async function getMedia(name){
  if(media.has(name))return media.get(name);
  if(!provider)throw Error('사진을 보려면 로그인하세요.');
  if(!loading.has(name)){
    const source=provider;
    const pending=source.fetchMedia(name).then(blob=>{
      if(provider!==source)throw Error('로그인이 만료되었습니다.');
      return remember(name,blob);
    }).finally(()=>loading.delete(name));
    loading.set(name,pending);
  }
  return loading.get(name);
}
export function showImage(el,src){
  const name=privateName(src);
  el.hidden=!src;
  delete el.dataset.private;
  if(!name){if(src)el.src=src;else el.removeAttribute('src');return el;}
  el.removeAttribute('src');
  el.dataset.private=name;
  if(media.has(name))el.src=media.get(name).url;
  else getMedia(name).then(({url})=>{if(el.dataset.private===name)el.src=url;})
    .catch(()=>{if(el.dataset.private===name)el.alt='비공개 사진을 불러오지 못했습니다.';});
  return el;
}
export function privateImage(src,alt){
  const el=document.createElement('img');
  el.alt=alt||'';
  return showImage(el,src);
}

// Only encrypted pending changes are cached locally. The key is fetched after owner verification.
export class DraftCloud {
  revisions=new Map();
  queue=new Map();
  device=uuid();
  ready=false;
  stopped=false;
  constructor(ticket,events){this.ticket=ticket;this.events=events;}
  async request(path,options={}){
    if(this.stopped)throw Error('로그인이 종료되었습니다.');
    const res=await fetch(studioApi+path,{...options,credentials:'omit',redirect:'error',cache:'no-store',
      signal:AbortSignal.timeout(35000),headers:{...options.headers,Authorization:'Bearer '+this.ticket}});
    if(this.stopped)throw Error('로그인이 종료되었습니다.');
    if(res.status===401||res.status===403){this.events.expired();throw Error('다시 로그인하세요.');}
    if(res.status===409)throw Object.assign(Error('다른 기기에서 먼저 수정한 글입니다.'),{conflict:true});
    if(!res.ok)throw Error(({413:'초안 크기 제한을 초과했습니다.',422:path==='/publish'?'GitHub에서 발행 요청을 처리하지 못했습니다. 내 문서에서 최신 글을 확인하세요.':'첨부한 사진을 확인하세요.',507:'비공개 저장 공간이 부족합니다.'})[res.status]||'동기화 연결을 확인하세요.');
    return res;
  }
  async seal(name,bytes){
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const box=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(name)},this.key,bytes);
    const result=new Uint8Array(iv.length+box.byteLength);
    result.set(iv);result.set(new Uint8Array(box),iv.length);
    return result;
  }
  async unseal(name,data){
    const bytes=new Uint8Array(data);
    return crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12),additionalData:encoder.encode(name)},this.key,bytes.subarray(12));
  }
  async decode(id,bytes){
    const doc=JSON.parse(text.decode(await this.unseal('drafts/'+id,bytes)));
    if(doc?.id!==id||!this.events.validate(doc))throw Error('초안 형식이 올바르지 않습니다.');
    return doc;
  }
  async start(){
    const index=await (await this.request('/drafts')).json();
    this.key=await crypto.subtle.importKey('raw',binary(index.key),'AES-GCM',false,['encrypt','decrypt']);
    this.ready=true;provider=this;
    const recovered=[];
    for(const key of Object.keys(localStorage).filter(k=>k.startsWith(prefix))){
      try{
        const {id,base,op,box}=JSON.parse(localStorage.getItem(key));
        const doc=await this.decode(id,binary(box));
        if(index.items.some(r=>r.op===op)){localStorage.removeItem(key);continue;}
        recovered.push({doc,base,key});
      }catch{this.events.problem('복구하지 못한 암호화 초안이 있습니다.');}
    }
    await this.pull(index.items);
    return recovered;
  }
  revision(id){return this.revisions.get(id)||0;}
  async pull(items){
    if(!items)items=(await (await this.request('/drafts')).json()).items;
    for(const row of items){
      if(this.stopped)return;
      const id=row.name.slice(7);
      const skip=()=>this.queue.has(id)||this.events.protected(id)||this.stopped;
      if(this.revision(id)>=row.rev||skip())continue;
      let doc=null,rev=row.rev;
      if(!row.removed){
        const response=await this.request('/drafts/'+id);
        doc=await this.decode(id,await response.arrayBuffer());
        rev=Number(response.headers.get('X-Revision'));
      }
      if(skip()||rev<=this.revision(id))continue;
      this.revisions.set(id,rev);
      this.events.receive(id,doc);
    }
  }
  stage(doc,cleanup){
    const id=doc.id;
    const previous=this.queue.get(id);
    const entry={doc,op:uuid(),base:this.revision(id),cleanup:cleanup||previous?.cleanup,key:prefix+this.device+'/'+id};
    this.queue.set(id,entry);
    entry.prepared=this.seal('drafts/'+id,encoder.encode(JSON.stringify(doc))).then(bytes=>{
      entry.bytes=bytes;
      if(this.queue.get(id)===entry)this.backup(entry);
    }).catch(error=>{entry.failed=error;});
    this.events.status('동기화 중…');
    return this.flush();
  }
  backup(entry){
    const {doc,base,op,bytes,key}=entry;
    if(!bytes)return;
    try{
      localStorage.setItem(key,JSON.stringify({id:doc.id,base,op,box:b64(bytes)}));
      entry.backed=true;
    }catch{entry.backed=false;}
  }
  async drain(){
    while(this.queue.size&&!this.stopped){
      const [id,entry]=this.queue.entries().next().value;
      await entry.prepared;
      if(this.queue.get(id)!==entry)continue;
      if(entry.failed)throw entry.failed;
      let result;
      try{
        const res=await this.request('/drafts/'+id+'?base='+entry.base+'&op='+entry.op,{
          method:'PUT',headers:{'Content-Type':'application/octet-stream','X-Studio-Assets':mediaNames(entry.doc).join(',')},
          body:entry.bytes,keepalive:entry.bytes.length<56000
        });
        result=await res.json();
      }catch(e){
        if(!e.conflict)throw e;
        if(this.queue.get(id)!==entry)continue;
        const fork=this.events.fork(entry.doc);
        this.queue.delete(id);
        this.stage(fork,()=>{localStorage.removeItem(entry.key);entry.cleanup?.();});
        this.events.problem('동시에 수정한 원고를 별도 사본으로 보존했습니다. 내 문서에서 두 버전을 확인하세요.');
        this.events.conflict(id);
        continue;
      }
      this.revisions.set(id,result.rev);
      const last=this.queue.get(id);
      if(last===entry){
        this.queue.delete(id);
        localStorage.removeItem(entry.key);
        entry.cleanup?.();
      }else if(last){
        last.base=result.rev;
        this.backup(last);
      }
    }
    if(!this.stopped)this.events.status('비공개 동기화 완료');
  }
  flush(){
    if(!this.running&&!this.queue.size)return Promise.resolve(true);
    if(!this.running)this.running=this.drain().then(()=>true).catch(e=>{
      if(!this.stopped)this.events.status(this.unprotected?'저장 실패 · 탭을 닫지 마세요':'동기화 대기 · 기기에 암호화 저장',true,e.message);
      return false;
    }).finally(()=>{this.running=null;});
    return this.running;
  }
  get unprotected(){return [...this.queue.values()].some(entry=>!entry.backed);}
  async remove(id){
    const rev=this.revision(id);
    if(!rev)return;
    const res=await this.request('/drafts/'+id+'?delete=yes&base='+rev+'&op='+uuid(),{method:'PUT'});
    this.revisions.set(id,(await res.json()).rev);
  }
  async upload(file,ext){
    const name='private-'+uuid()+'.'+ext;
    const data=await this.seal('media/'+name,await file.arrayBuffer());
    await this.request('/media/'+name+'?base=0&op='+uuid(),{method:'PUT',body:data,headers:{'Content-Type':'application/octet-stream'}});
    remember(name,file);
    return '/hello-blog/images/'+name;
  }
  async fetchMedia(name){
    const res=await this.request('/media/'+name);
    const bytes=await this.unseal('media/'+name,await res.arrayBuffer());
    const type='image/'+name.split('.').pop().replace('jpg','jpeg');
    return new Blob([bytes],{type});
  }
  async publish(doc,body){
    const names=mediaNames(doc);
    const images=[];
    for(const name of names){
      const {blob}=await getMedia(name);
      const content=b64(new Uint8Array(await blob.arrayBuffer()));
      const {sha}=await (await this.request('/stage',{method:'POST',body:JSON.stringify({content})})).json();
      images.push(name.replace('private-','photo-')+':'+sha);
    }
    return (await this.request('/publish',{method:'POST',body:JSON.stringify({...body,sha:doc.sha,id:doc.id,images,revision:this.revision(doc.id)})})).json();
  }
  stop(){this.stopped=true;this.key=null;this.ticket='';releaseMedia();}
}
