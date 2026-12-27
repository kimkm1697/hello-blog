import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchFields, publicAddress } from '../src/lib/build-preview.js';
import { linkCards } from '../src/lib/markdown-plugins.js';
import { previewUrl } from '../src/lib/preview-fields.js';

test('previews require public HTTPS destinations on all hops',async()=>{
  for(const ip of ['127.0.0.1','0.0.0.0','10.0.0.1','192.168.3.4','169.254.169.254','168.63.129.16','172.20.0.1','100.64.0.1','::1']) {
    assert.equal(publicAddress(ip),false);
  }
  assert.equal(publicAddress('1.1.1.1'),true);
  for(const url of ['https://localhost/', 'http://example.org/', 'https://internal.lan',
    'https://example.org/?token=private', 'https://any.workers.dev/','https://user@example.org/']){
    assert.equal(previewUrl(url),null);
    let n=0;
    await fetchFields('https://example.org/',async()=>{n++;return {location:url};});
    assert.equal(n,1);
  }
});

test('build reads metadata on redirected public pages and limits redirects',async()=>{
  const calls=[];
  const data=await fetchFields('https://example.org/?utm_source=post#hash',async url=>{
    calls.push(url.href);
    if(calls.length===1)return {location:'/ko/'};
    if(calls.length===2)return {html:'<meta http-equiv="refresh" content="0;url=/ko/basics/index">'};
    return {html:'<title>기본</title><meta property="og:title" content="한글 &amp; 제목"><meta name="description" content="기록"><meta property="og:image" content="cover.jpg">'};
  });
  assert.deepEqual(calls,['https://example.org/','https://example.org/ko/','https://example.org/ko/basics/index']);
  assert.deepEqual(data,{title:'한글 & 제목',description:'기록',image:{url:'https://example.org/ko/basics/cover.jpg'}});
  let n=0;
  await fetchFields('https://example.org/',async()=>{n++;return {location:'/loop'};});
  assert.equal(n,5);
});

test('no network task is queued for drafts, manual content or a regular link',()=>{
  const before=process.env.GITHUB_ACTIONS;
  process.env.GITHUB_ACTIONS='true';
  try{
    for(const [draft,title,value] of [[true,'card-auto:','example.org'],[false,'card:','example.org'],
      [false,'card-auto:소개','example.org'],[false,'card-auto:','직접 입력한 제목'],[false,undefined,'링크']]){
      const link={type:'element',tagName:'a',properties:{href:'https://example.org',title},children:[{type:'text',value}]};
      assert.equal(linkCards()({type:'element',tagName:'p',children:[link]},{data:{astro:{frontmatter:{draft}}}}),undefined);
    }
  }finally{ if(before===undefined)delete process.env.GITHUB_ACTIONS;else process.env.GITHUB_ACTIONS=before; }
});
