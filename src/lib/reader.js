import { showImage,privateImage,privateName } from './draft-cloud.js';
import { DOMSerializer } from 'prosemirror-model';
import { schema } from './rich-markdown';
import { cardImage, webUrl } from './format';
import { readingStats } from './drafts';

const $ = id => document.getElementById(id);
const defaults = DOMSerializer.fromSchema(schema);
const renderer = new DOMSerializer({
  ...defaults.nodes,
  image({attrs}) {
    const src = cardImage(attrs.src);
    if(privateName(src))return privateImage(src,attrs.alt);
    return src ? ['img',{src,alt:attrs.alt || '',referrerpolicy:'no-referrer'}] : ['span',attrs.alt || '사진'];
  },
  card(node) {
    const dom = defaults.nodes.card(node);
    dom[0] = 'a';
    dom[1] = {class:'link-card',href:webUrl(node.attrs.url)?.href,target:'_blank',rel:'noopener noreferrer'};
    return dom;
  }
}, {
  ...defaults.marks,
  link(mark) {
    const href = webUrl(mark.attrs.href)?.href;
    return href ? ['a',{href,target:'_blank',rel:'noopener noreferrer'},0] : ['span',0];
  }
});

export function setupReader(writing, hero, notice) {
  const dialog = $('reader');
  const sheet = $('reader-sheet');
  const scroll = dialog.querySelector('.reader-scroll');
  function resize(size) {
    sheet.dataset.size = size;
    for (const button of dialog.querySelectorAll('[data-size]')) {
      button.setAttribute('aria-pressed',String(button.dataset.size === size));
    }
  }
  for (const button of dialog.querySelectorAll('button[data-size]'))
    button.onclick = () => resize(button.dataset.size);
  $('preview-open').onclick = () => {
    try {
      const doc = writing.document();
      $('reader-copy').replaceChildren(renderer.serializeFragment(doc.content));
      $('reader-title').textContent = $('title').value.trim() || '제목 없는 글';
      $('reader-byline').textContent = ['Kevin', $('category').selectedOptions[0]?.text, $('date').value.replaceAll('-','.'), readingStats(doc)].filter(Boolean).join('   ·   ');
      $('reader-tags').textContent = $('tags').value.split(',').map(t=>t.trim()).filter(Boolean).map(t=>'#'+t).join('   ');
      const src = hero.preview();
      $('reader-hero').hidden = !src;
      if (src) {
        showImage($('reader-hero'),src);
        $('reader-hero').alt = $('thumbnail-alt').value;
      } else $('reader-hero').removeAttribute('src');
      resize(innerWidth < 600 ? 'mobile' : 'desktop');
      dialog.showModal();
      scroll.scrollTop = 0;
    } catch {
      notice('미리보기를 만들 수 없습니다. Markdown 원문을 확인하세요.',true);
    }
  };
  $('preview-close').onclick = () => dialog.close();
  dialog.addEventListener('error',e=>{if(e.target.tagName === 'IMG') e.target.hidden = true;},true);
}
