import test from 'node:test';
import assert from 'node:assert/strict';
import {DraftCloud,mediaNames,publicCopy} from '../src/lib/draft-cloud.js';

test('two clients with the same owner key can resume a draft, a different draft id cannot',async()=>{
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const doc={id:'phone',body:'private text'};
  const phone=new DraftCloud('',{}), desktop=new DraftCloud('',{validate:d=>!!d.body});
  phone.key=desktop.key=key;
  const sealed=await phone.seal('drafts/phone',new TextEncoder().encode(JSON.stringify(doc)));
  assert.equal(new TextDecoder().decode(sealed).includes(doc.body),false);
  assert.deepEqual(await desktop.decode('phone',sealed),doc);
  await assert.rejects(desktop.decode('other',sealed));
});

test('publishing rewrites only the media in the approved version, without changing the draft',()=>{
  const file='private-'+crypto.randomUUID()+'.jpg';
  const current={meta:{thumbnail:'/hello-blog/images/'+file},body:'![](/hello-blog/images/'+file+')'};
  assert.deepEqual(mediaNames(current),[file]);
  assert.equal(mediaNames(publicCopy(current)).length,0);
  assert.equal(publicCopy(current).meta.thumbnail,current.meta.thumbnail.replace('private-','photo-'));
  assert.deepEqual(mediaNames(current),[file]);
});

test('a second edit made during upload is sent against the acknowledged revision',async()=>{
  const cached=new Map();
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    setItem:(k,v)=>cached.set(k,v),removeItem:k=>cached.delete(k)
  }});
  try{
    const cloud=new DraftCloud('',{status:()=>{}});
    cloud.key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    const calls=[];
    cloud.request=async path=>{
      calls.push(path);
      assert.equal([...cached.values()].some(x=>x.includes('private text')),false);
      if(calls.length===1)cloud.stage({id:'sample',body:'private text 2'});
      return Response.json({rev:calls.length});
    };
    assert.equal(await cloud.stage({id:'sample',body:'private text 1'}),true);
    assert.equal(calls.length,2);
    assert.match(calls[0],/base=0/);
    assert.match(calls[1],/base=1/);
    assert.equal(cached.size,0);
    assert.equal(cloud.revision('sample'),2);
  }finally{delete globalThis.localStorage;}
});
