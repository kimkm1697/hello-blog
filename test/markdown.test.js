import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parser, serializer } from '../src/lib/rich-markdown.js';
import { linkCards, safeMarkdown } from '../src/lib/markdown-plugins.js';

function roundTrip(body) {
  const doc = parser.parse(body);
  doc.check();
  const markdown = serializer.serialize(doc);
  assert.ok(parser.parse(markdown).eq(doc), 'Changed content after saving: ' + markdown);
  return markdown;
}

test('existing posts keep structure after rich-text editing', () => {
  const dir = 'src/content/posts/';
  for (const file of readdirSync(dir).filter(name=>name.endsWith('.md'))) {
    const body = readFileSync(dir + file,'utf8').replace(/^---\r?\n[\s\S]*?\n---\r?\n/,'');
    roundTrip(body);
  }
});

test('Korean formatting, nested marks and table cells', () => {
  const body = '# 제목\n\n## 소제목\n\n### 세부 항목\n\n<span class="ink-blue"><u>**밑줄**</u></span>과 *기울임*\n\n| 제목 | 본문 |\n| --- | --- |\n| 왼쪽 \\| 오른쪽 | **예시** |';
  assert.equal(roundTrip(body).trim(),body);
});

test('cards stay distinct from regular links', () => {
  const body = '[공식 문서![](/hello-blog/images/astro-guide.svg)](https://docs.astro.build/ko/ "card:설명")\n\n[일반 링크](https://example.com/)';
  assert.equal(roundTrip(body),body);
  const doc = parser.parse(body);
  assert.equal(doc.firstChild.type.name,'card');
  assert.equal(doc.lastChild.type.name,'paragraph');
});

test('unsupported markup and non-web URLs cannot create active cards', () => {
  const html = {type:'html',value:'<script>'};
  const link = {type:'link',url:'javascript:alert(1)'};
  safeMarkdown()({type:'root',children:[html,link]});
  assert.equal(html.type,'text');
  assert.equal(link.url,'#');
  const bad = {type:'element', tagName:'a', properties:{href:'data:text/html,no',title:'card:test'},children:[]};
  linkCards()({type:'element',tagName:'p',children:[bad]});
  assert.equal(bad.properties.className,undefined);
});
