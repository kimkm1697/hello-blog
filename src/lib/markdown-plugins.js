import { visit } from 'unist-util-visit';
import { tags, cardPrefix, cardImage, webUrl } from './format.js';

export function safeMarkdown() {
  return tree => visit(tree, node => {
    if (node.type === 'html' && !tags.has(node.value)) node.type = 'text';
    if (['link', 'image', 'definition'].includes(node.type)) {
      const url = node.url.replace(/[\s\u0000-\u001f]/g, '');
      if (/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^(https?:|mailto:|tel:)/i.test(url)) node.url = '#';
    }
  });
}

const span = (name, value) => ({
  type:'element', tagName:'span', properties:{className:[name]},
  children:[{type:'text', value}]
});

// Keep ordinary Markdown link behavior outside standalone, explicitly marked cards.
export function linkCards() {
  return tree => visit(tree, 'element', p => {
    if (p.tagName !== 'p' || p.children.length !== 1) return;
    const link = p.children[0];
    if (link.tagName !== 'a' || !link.properties.title?.startsWith(cardPrefix)) return;
    const url = webUrl(link.properties.href);
    if (!url) return;
    const summary = link.properties.title.slice(cardPrefix.length).trim();
    const image = link.children.find(child => child.tagName === 'img' && cardImage(child.properties.src));
    const name = link.children.filter(child => child.type === 'text').map(child => child.value).join('').trim();
    const copy = [span('card-title', name || url.hostname)];
    if (summary) copy.push(span('card-summary', summary));
    copy.push(span('card-domain', url.hostname + ' ↗'));
    link.properties = {className:['link-card'], href:url.href, target:'_blank', rel:['noopener','noreferrer']};
    link.children = [{type:'element',tagName:'span',properties:{className:['card-copy']},children:copy}];
    if (image) {
      image.properties = {src:cardImage(image.properties.src), alt:'', loading:'lazy', referrerPolicy:'no-referrer'};
      link.children.push(image);
    }
  });
}
