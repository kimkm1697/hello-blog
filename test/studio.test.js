import test from 'node:test';
import assert from 'node:assert/strict';
import { createLookup, metadata } from '../src/lib/link-preview.js';
import { publicUrl, cardImage } from '../src/lib/format.js';
import { parser, schema, serializer } from '../src/lib/rich-markdown.js';
import { readingStats, withHistory } from '../src/lib/drafts.js';

const page='https://news.example.org/post';
const src='https://images.example.org/post.webp?w=640&h=360';

test('public lookups skip local, credential, private and signed URLs', () => {
  for (const value of ['http://localhost/', 'http://127.1/', 'http://[::1]/', 'http://build.internal',
    'https://user:pass@news.example.org/', page+'?api_key=foo',page+'?access_token=abc',
    'https://docs.google.com/document/d/foo','https://foo.example.org/drafts/21','file:///foo']) {
    assert.equal(publicUrl(value),null,value);
  }
  assert.equal(publicUrl(page+'#part').href,page);
  assert.equal(cardImage('http://images.example.org/thumb.jpg'),'');
  assert.equal(cardImage('https://images.example.org/photo.svg'),'');
  assert.equal(cardImage(src),src);
});

test('card fields and a web thumbnail survive Markdown serialization', () => {
  const data=metadata({title:'오늘 [기록] 1',description:'둘째 줄\n그리고 "인용문"',image:{url:src}});
  const card=schema.nodes.card.create({url:page,...data});
  const text=serializer.serialize(schema.nodes.doc.create(null,[card]));
  assert.ok(parser.parse(text).firstChild.eq(card));
  assert.equal(data.summary,'둘째 줄 그리고 "인용문"');
  assert.throws(()=>metadata({image:{url:'data:,bad'}}));
});

test('same-site lookup uses the published index, cache and requests stay isolated',async t=>{
  const site='https://blog.example.org';
  const store=new Map();
  const requests=[];
  const original={location:globalThis.location,localStorage:globalThis.localStorage,fetch:globalThis.fetch};
  t.after(()=>Object.assign(globalThis,original));
  globalThis.location={origin:site};
  globalThis.localStorage={getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)};
  globalThis.fetch=async (url,options)=>{
    requests.push([url,options]);
    if (options.body.endsWith('/quota'))return new Response('',{status:429});
    return Response.json({status:'success',data:{title:'자동 제목',description:'설명',image:{url:src}}});
  };
  const lookup=createLookup(site,[{path:'/posts/one',title:'내 글',image:{url:'/hello-blog/images/one.jpg'}}]);
  assert.equal((await lookup(site+'/posts/one/?utm_source=link')).title,'내 글');
  await assert.rejects(()=>lookup(site+'/admin/'));
  await assert.rejects(()=>lookup('http://10.0.0.1'));
  assert.equal(requests.length,0);
  const [a,b]=await Promise.all([lookup(page+'?utm_source=li#part'),lookup(page)]);
  assert.deepEqual(a,b);
  assert.deepEqual(a,await lookup(page));
  assert.equal(requests.length,1);
  const [url,opts]=requests[0];
  assert.equal(url,'https://hello-blog-cards.kimkm1697.workers.dev/preview');
  assert.equal(opts.method,'POST');
  assert.equal(opts.body,page);
  assert.equal(opts.credentials,'omit');
  assert.equal(opts.headers,undefined);
  await lookup(page,true);
  assert.equal(requests.length,2);
  await assert.rejects(()=>lookup(page+'/quota'),/잠시 후/);
});

test('draft history is bounded, flat and spaced, and never changes file identity',()=>{
  const doc={id:'a',sha:'f'.repeat(40),meta:{title:'초안'},body:'버전 1'};
  let saved=withHistory(doc,null,false,100);
  saved=withHistory({...doc,body:'버전 2'},saved,false,1400);
  saved=withHistory({...doc,body:'버전 3'},saved,false,2800);
  assert.equal(saved.versions.length,1);
  saved=withHistory({...doc,body:'버전 4'},saved,false,67000);
  assert.equal(saved.versions[0].body,'버전 3');
  for (let i=5;i<=19;i++) saved=withHistory({...doc,body:'버전 '+i},saved,true,67000+i);
  assert.equal(saved.versions.length,10);
  assert.equal(saved.versions[0].versions,undefined);
  const old=saved.versions[2];
  const restored=withHistory({...doc,body:old.body},saved,true);
  assert.equal(restored.body,'버전 16');
  assert.equal(restored.versions[0].body,'버전 19');
  assert.equal(restored.sha,doc.sha);
});

test('character count excludes Markdown syntax and URLs',()=>{
  assert.equal(readingStats(parser.parse('**가나다**')),'3자 · 약 1분');
  assert.equal(readingStats(parser.parse('[문서]('+page+' "card:설명")')),'2자 · 약 1분');
  assert.match(readingStats(parser.parse('가'.repeat(451))),/2분/);
});

test('failed automatic cards retain the publish marker, handwritten cards do not',()=>{
  const markdown='[news.example.org]('+page+' "card-auto:")';
  const pending=parser.parse(markdown);
  assert.equal(pending.firstChild.attrs.retry,true);
  assert.equal(serializer.serialize(pending),markdown);
  assert.equal(parser.parse(markdown.replace('card-auto:','card:')).firstChild.attrs.retry,false);
});
