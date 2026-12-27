import { EditorState, NodeSelection, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { baseKeymap, lift, setBlockType, toggleMark, wrapIn } from 'prosemirror-commands';
import { keymap } from 'prosemirror-keymap';
import { history, undo, redo } from 'prosemirror-history';
import { wrapInList, splitListItem, liftListItem } from 'prosemirror-schema-list';
import { tableEditing, isInTable, goToNextCell, addColumnAfter, addRowAfter, deleteColumn, deleteRow, deleteTable } from 'prosemirror-tables';
import { schema, parser, serializer } from './rich-markdown';
import { localImage, webUrl } from './format';

const $ = id => document.getElementById(id);
const { nodes, marks } = schema;

export function editor(onChange, notice) {
  let source = false, changed = false, locked = false;
  const commands = {
    strong:toggleMark(marks.strong), em:toggleMark(marks.em), underline:toggleMark(marks.underline),
    undo, redo, rowAdd:addRowAfter, colAdd:addColumnAfter, colDel:deleteColumn, rowDel:deleteRow, tableDel:deleteTable
  };
  const plugins = [
    history(),
    keymap({
      'Mod-b':commands.strong, 'Mod-i':commands.em, 'Mod-u':commands.underline,
      'Mod-z':undo, 'Mod-y':redo, 'Shift-Mod-z':redo,
      'Mod-k':() => { linkDialog(false); return true; },
      Enter:splitListItem(nodes.list_item),
      Tab:goToNextCell(1), 'Shift-Tab':goToNextCell(-1)
    }),
    keymap(baseKeymap), tableEditing()
  ];
  const view = new EditorView($('rich-body'), {
    state:EditorState.create({schema,plugins}),
    attributes:{role:'textbox','aria-label':'본문','aria-multiline':'true',lang:'ko'},
    editable:() => !locked,
    scrollMargin:{top:170,bottom:60,left:0,right:0},
    dispatchTransaction(tr) {
      view.updateState(view.state.apply(tr));
      if (tr.docChanged) { changed = true; onChange(); }
      toolbar();
    },
    handleDoubleClickOn(_,pos,node,start) {
      if (locked || node.type !== nodes.card) return false;
      view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc,start)));
      linkDialog(true);
      return true;
    }
  });
  const run = command => command(view.state, view.dispatch, view);
  const inside = type => {
    const {$from} = view.state.selection;
    for (let i = $from.depth; i > 0; i--) if ($from.node(i).type === type) return i;
    return 0;
  };
  function toolbar() {
    const state = view.state;
    const {$from,from,to,empty} = state.selection;
    const active = state.storedMarks || $from.marks();
    $('font-color').value = marks.ink.isInSet(active)?.attrs.color || '';
    $('block-style').value = String($from.parent.attrs.level || 0);
    const inTable = isInTable(state);
    $('table-tools').hidden = !inTable;
    $('block-style').disabled = locked || inTable;
    for (const btn of document.querySelectorAll('[data-tool]')) {
      const key = btn.dataset.tool;
      btn.disabled = locked || (inTable && ['blockquote','ordered_list','bullet_list','table','card'].includes(key));
      if (marks[key]) {
        const on = empty ? marks[key].isInSet(active) : state.doc.rangeHasMark(from,to,marks[key]);
        btn.setAttribute('aria-pressed', String(!!on));
      } else if (['blockquote','bullet_list','ordered_list'].includes(key)) {
        btn.setAttribute('aria-pressed',String(!!inside(nodes[key])));
      }
    }
  }

  function insertBlock(node) {
    const tr = view.state.tr.replaceSelectionWith(node);
    let start;
    const end = tr.selection.from;
    tr.doc.descendants((child,pos) => {
      if (child === node) start = pos;
    });
    if (start === undefined) return;
    const after = start + node.nodeSize;
    if (after === tr.doc.content.size) tr.insert(after,nodes.paragraph.create());
    const cursor = node.type === nodes.table ? start + 4 : Math.min(end + 1,after + 1);
    tr.setSelection(TextSelection.near(tr.doc.resolve(cursor)));
    view.dispatch(tr.scrollIntoView());
  }
  function insertTable() {
    const cell = type => type.createAndFill();
    const row = type => nodes.table_row.create(null,[cell(type),cell(type)]);
    insertBlock(nodes.table.create(null,[row(nodes.table_header),row(nodes.table_cell),row(nodes.table_cell)]));
  }
  function leaveTable() {
    const {selection,tr} = view.state;
    const pos = selection.$from.after(inside(nodes.table));
    if (tr.doc.resolve(pos).nodeAfter?.type !== nodes.paragraph) tr.insert(pos,nodes.paragraph.create());
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc,pos+1)).scrollIntoView());
  }

  const dialog = $('link-dialog');
  let editingCard, asCard, linkRange;
  function previewImage() {
    const path = $('link-image').value;
    $('card-preview').hidden = !localImage(path);
    if (localImage(path)) $('card-preview').src = path;
  }
  function selectImage(path) {
    if (localImage(path) && ![...$('link-image').options].some(opt => opt.value === path))
      $('link-image').add(new Option(path.split('/').pop(),path));
    $('link-image').value = path;
    previewImage();
  }
  function linkDialog(card) {
    const {selection,doc} = view.state;
    let {from,to,$from} = selection;
    const mark = marks.link.isInSet($from.marks());
    if (!card && selection.empty && mark) {
      const start = $from.start();
      while (from > start && doc.rangeHasMark(from-1,from,marks.link)) from--;
      while (to < $from.end() && doc.rangeHasMark(to,to+1,marks.link)) to++;
    }
    asCard = card;
    editingCard = card && selection.node?.type === nodes.card;
    linkRange = {from,to};
    const attrs = editingCard ? selection.node.attrs : {};
    $('dialog-heading').textContent = card ? '링크 카드' : '링크';
    $('card-options').hidden = !card;
    $('unlink').hidden = card || !doc.rangeHasMark(from,to,marks.link);
    $('link-url').value = attrs.url || mark?.attrs.href || '';
    $('link-label').value = attrs.title || doc.textBetween(from,to,' ');
    $('link-summary').value = attrs.summary || '';
    selectImage(attrs.image || '');
    $('dialog-error').textContent = '';
    dialog.showModal();
    $('link-url').focus();
  }
  $('link-image').addEventListener('change',previewImage);
  $('link-cancel').onclick = () => dialog.close();
  $('unlink').onclick = () => {
    view.dispatch(view.state.tr.removeMark(linkRange.from,linkRange.to,marks.link));
    dialog.close();
  };
  dialog.addEventListener('close', () => view.focus());
  $('link-form').onsubmit = event => {
    event.preventDefault();
    const url = webUrl($('link-url').value);
    if (!url) { $('dialog-error').textContent = 'http 또는 https 웹 주소를 입력하세요.'; return; }
    const title = $('link-label').value.trim() || url.hostname;
    const {from,to} = linkRange;
    const {tr} = view.state;
    if (asCard) {
      const attrs = {url:url.href,title,summary:$('link-summary').value.trim(),image:$('link-image').value};
      if (editingCard) view.dispatch(tr.setNodeMarkup(from,nodes.card,attrs));
      else insertBlock(nodes.card.create(attrs));
    } else {
      const mark = marks.link.create({href:url.href});
      if (tr.doc.textBetween(from,to) === title) tr.addMark(from,to,mark);
      else tr.replaceWith(from,to,schema.text(title,[mark]));
      view.dispatch(tr.scrollIntoView());
    }
    dialog.close();
  };

  const bar = document.querySelector('.toolbar');
  bar.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
  bar.addEventListener('click', e => {
    const tool = e.target.closest('[data-tool]')?.dataset.tool;
    if (!tool || locked) return;
    if (tool === 'link' || tool === 'card') return linkDialog(tool === 'card');
    if (tool === 'table') insertTable();
    else if (tool === 'afterTable') leaveTable();
    else if (tool === 'blockquote') run(inside(nodes.blockquote) ? lift : wrapIn(nodes.blockquote));
    else if (tool.endsWith('_list')) run(inside(nodes[tool]) ? liftListItem(nodes.list_item) : wrapInList(nodes[tool],{tight:true}));
    else run(commands[tool]);
    view.focus();
  });
  $('block-style').onchange = e => {
    const level = Number(e.target.value);
    run(level ? setBlockType(nodes.heading,{level}) : setBlockType(nodes.paragraph));
    view.focus();
  };
  $('font-color').onchange = e => {
    const color = e.target.value;
    const {tr,selection:{from,to,empty}} = view.state;
    if (empty) tr.removeStoredMark(marks.ink);
    else tr.removeMark(from,to,marks.ink);
    if (color) {
      const mark = marks.ink.create({color});
      if (empty) tr.addStoredMark(mark);
      else tr.addMark(from,to,mark);
    }
    view.dispatch(tr);
    view.focus();
  };
  function setMode(markdown) {
    source = markdown;
    $('body').hidden = !source;
    $('writing-area').hidden = source;
    $('mode-toggle').textContent = source ? '서식 편집' : 'Markdown 원문';
  }
  function load(body) {
    $('body').value = body;
    try {
      const doc = parser.parse(body);
      doc.check();
      view.updateState(EditorState.create({doc,plugins}));
      changed = false;
      setMode(false);
      toolbar();
    } catch {
      setMode(true);
      notice('서식을 변환하지 못해 Markdown 원문을 열었습니다.',true);
    }
  }
  // Preserve the exact source when only metadata was edited.
  function read() { return source || !changed ? $('body').value : serializer.serialize(view.state.doc); }
  $('mode-toggle').onclick = () => {
    if (source) load($('body').value);
    else { $('body').value = read(); setMode(true); }
  };
  return {
    load, read, selectImage,
    lock(value) {
      locked = value;
      view.setProps({editable:() => !locked});
      for (const el of document.querySelectorAll('#font-color,#mode-toggle,#link-form button,#link-form select,#link-form input:not([type=file])')) el.disabled = locked;
      toolbar();
    },
    insertImage(src,alt) {
      view.dispatch(view.state.tr.replaceSelectionWith(nodes.image.create({src,alt})).scrollIntoView());
      view.focus();
    }
  };
}
