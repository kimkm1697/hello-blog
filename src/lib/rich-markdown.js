import { privateImage,privateName } from './draft-cloud.js';
import MarkdownIt from 'markdown-it';
import { Schema } from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';
import { schema as common, MarkdownParser, MarkdownSerializer, defaultMarkdownParser, defaultMarkdownSerializer } from 'prosemirror-markdown';
import { tags, colors, cardImage, cardPrefix, pendingPrefix, webUrl } from './format.js';

const card = {
  group:'block', atom:true, draggable:true,
  attrs:{url:{}, title:{}, summary:{default:''}, image:{default:''}, retry:{default:false}},
  toDOM({attrs}) {
    const copy = ['span', {class:'card-copy'}, ['span', {class:'card-title'}, attrs.title]];
    if (attrs.summary) copy.push(['span', {class:'card-summary'}, attrs.summary]);
    copy.push(['span', {class:'card-domain'}, webUrl(attrs.url)?.hostname + ' ↗']);
    const dom = ['div', {class:'link-card', title:'두 번 눌러 링크 카드 수정'}, copy];
    const src = cardImage(attrs.image);
    if (privateName(src)) dom.push(privateImage(src,''));
    else if (src) dom.push(['img', {src, alt:'',referrerpolicy:'no-referrer'}]);
    return dom;
  }
};

const marks = common.spec.marks.addToStart('underline', {
  parseDOM:[{tag:'u'}, {style:'text-decoration=underline'}],
  toDOM:() => ['u',0]
}).addToStart('ink', {
  attrs:{color:{}},
  parseDOM:Object.keys(colors).map(color => ({tag:'span.ink-' + color, attrs:{color}})),
  toDOM:mark => ['span', {class:'ink-' + mark.attrs.color}, 0]
});
export const schema = new Schema({
  nodes:common.spec.nodes.update('image',{
    ...common.spec.nodes.get('image'),
    toDOM(node){
      return privateName(node.attrs.src) ? privateImage(node.attrs.src,node.attrs.alt) : common.nodes.image.spec.toDOM(node);
    }
  }).append({...tableNodes({tableGroup:'block',cellContent:'paragraph'}),card}),
  marks
});

const md = MarkdownIt('commonmark', {html:false}).enable('table');
md.inline.ruler.before('autolink','studio-format',(state,silent) => {
  if (state.src[state.pos] !== '<') return false;
  for (const [tag, type] of tags) {
    if (!state.src.startsWith(tag,state.pos)) continue;
    if (!silent) {
      const token = state.push(type,'',type === 'hardbreak' ? 0 : tag[1] === '/' ? -1 : 1);
      if (type === 'ink_open') token.meta = tag.match(/ink-(\w+)/)[1];
    }
    state.pos += tag.length;
    return true;
  }
  return false;
});

// A card remains a clickable Markdown link on GitHub. Convert only a complete paragraph.
function readCard(children) {
  const [open,label] = children;
  if (open?.type !== 'link_open' || label?.type !== 'text' || children.at(-1).type !== 'link_close') return;
  if (children.length !== 3 && !(children.length === 4 && children[2].type === 'image')) return;
  const title = open.attrGet('title');
  const url = webUrl(open.attrGet('href'));
  const image = children.length === 4 ? children[2].attrGet('src') : '';
  const retry = title?.startsWith(pendingPrefix);
  if (!url || (!retry && !title?.startsWith(cardPrefix))) return;
  return {url:url.href,retry,title:label.content,summary:title.slice(retry?pendingPrefix.length:cardPrefix.length),image:cardImage(image)};
}

md.core.ruler.after('text_join', 'studio-blocks', state => {
  const result = [];
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === 'paragraph_open' && tokens[i+1]?.type === 'inline' && tokens[i+2]?.type === 'paragraph_close') {
      const data = readCard(tokens[i+1].children);
      if (data) {
        const node = new state.Token('card','',0);
        node.meta = data;
        result.push(node);
        i += 2;
        continue;
      }
    }
    if (token.type === 'inline' && ['td_open','th_open'].includes(tokens[i-1]?.type)) {
      result.push(new state.Token('paragraph_open','p',1),token,new state.Token('paragraph_close','p',-1));
    } else result.push(token);
  }
  state.tokens = result;
});

export const parser = new MarkdownParser(schema, md, {
  ...defaultMarkdownParser.tokens,
  underline:{mark:'underline'}, ink:{mark:'ink', getAttrs:t => ({color:t.meta})},
  table:{block:'table'}, thead:{ignore:true}, tbody:{ignore:true},
  tr:{block:'table_row'}, th:{block:'table_header'}, td:{block:'table_cell'},
  card:{node:'card',getAttrs:t => t.meta}
});

const base = defaultMarkdownSerializer;
export const serializer = new MarkdownSerializer({
  ...base.nodes,
  card(state,node) {
    const {title, image, url, summary} = node.attrs;
    const src = cardImage(image);
    const thumb = src ? '![](' + src + ')' : '';
    const href = webUrl(url).href.replace(/\(/g,'%28').replace(/\)/g,'%29');
    const description = summary.replace(/\\/g,'\\\\').replace(/"/g,'\\"');
    state.write('[' + state.esc(title) + thumb + '](' + href + ' "' + (node.attrs.retry ? pendingPrefix : cardPrefix) + description + '")');
    state.closeBlock(node);
  },
  table(state,table) {
    table.forEach((row,offset,index) => {
      const cells = [];
      row.forEach(cell => {
        const text = serializer.serialize(cell).replace(/\|/g,'\\|').replace(/\\?\n/g,'<br>');
        cells.push(text);
      });
      state.write('| ' + cells.join(' | ') + ' |\n');
      if (!index) state.write('| ' + cells.map(() => '---').join(' | ') + ' |\n');
    });
    state.closeBlock(table);
  }
}, {
  ...base.marks,
  underline:{open:'<u>',close:'</u>'},
  ink:{open:(_,mark) => '<span class="ink-' + mark.attrs.color + '">',close:'</span>'}
}, {escapeExtraCharacters:/</g});
