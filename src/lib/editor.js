import { shortcuts, slashMenu, fitField } from './writing-tools.js';
import { Fragment } from 'prosemirror-model';
import { EditorState, NodeSelection, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { baseKeymap, lift, setBlockType, toggleMark, wrapIn } from 'prosemirror-commands';
import { keymap } from 'prosemirror-keymap';
import { history, undo, redo } from 'prosemirror-history';
import { wrapInList, splitListItem, liftListItem } from 'prosemirror-schema-list';
import { tableEditing, isInTable, goToNextCell, addColumnAfter, addRowAfter, deleteColumn, deleteRow, deleteTable } from 'prosemirror-tables';
import { schema, parser, serializer } from './rich-markdown';
import { cardImage, webUrl } from './format';
import { previewUrl } from './preview-fields';
import { createLookup } from './link-preview';

const $ = id => document.getElementById(id);
const { nodes, marks } = schema;

export function editor(onChange, notice) {
  let source = false, changed = false, locked = false;
  const lookup = createLookup($('studio').dataset.site, JSON.parse($('studio').dataset.posts));
  const pending = new Set();
  let cycle = 0;
  const autoKey = 'kevins-notes-auto-card';
  function setAuto(value) {
    $('dialog-auto').checked = $('auto-card').checked = value;
    try { localStorage.setItem(autoKey, String(value)); } catch {}
  }
  try { setAuto(localStorage.getItem(autoKey) !== 'false'); } catch {}
  $('auto-card').onchange = $('dialog-auto').onchange = event => setAuto(event.target.checked);
  const commands = {
    strong:toggleMark(marks.strong), em:toggleMark(marks.em), underline:toggleMark(marks.underline),
    undo, redo, rowAdd:addRowAfter, colAdd:addColumnAfter, colDel:deleteColumn, rowDel:deleteRow, tableDel:deleteTable
  };
  const slash = slashMenu();
  const plugins = [
    ...shortcuts(),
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
    handleKeyDown:slash.handleKeyDown,
    dispatchTransaction(tr) {
      view.updateState(view.state.apply(tr));
      slash.update(view,tr);
      if (tr.docChanged) { changed = true; onChange(); }
      toolbar();
    },
    handlePaste(_, event, _slice, plain) {
      if (locked || !$('auto-card').checked || plain) return false;
      const {empty,$from} = view.state.selection;
      const text = event.clipboardData?.getData('text/plain').trim();
      if (!empty || $from.depth !== 1 || $from.parent.type !== nodes.paragraph || $from.parent.content.size ||
          !/^https?:\/\/\S+$/i.test(text || '')) return false;
      const url = webUrl(text);
      if (!url || !previewUrl(text)) {
        pasteMessage('제한된 주소는 조회하지 않았습니다. 공개 전 주소를 확인하세요.');
        return false;
      }
      const node = nodes.card.create({url:url.href, title:url.hostname,retry:url.origin!==$('studio').dataset.site});
      insertBlock(node);
      completeCard(node);
      return true;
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
    $('font-color').parentElement.className='color-tool ink-'+$('font-color').value;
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
    // Chromium can leave its native caret at the noneditable boundary of a
    // leading atom even though the model points into the following paragraph.
    if (node.type === nodes.card && !start && view.hasFocus() && view.state.selection.empty) {
      const {node:container,offset} = view.domAtPos(view.state.selection.from);
      window.getSelection()?.collapse(container,offset);
    }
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

  let statusTimer;
  function pasteMessage(text) {
    clearTimeout(statusTimer);
    if(text)statusTimer=setTimeout(()=>{$('paste-status').hidden=true;},5000);
    $('paste-status').hidden = !text;
    $('paste-status').textContent = text;
  }
  // Use node identity instead of a saved position: authors can type, undo, edit or
  // remove the card while the request is in flight.
  async function completeCard(node) {
    const generation = cycle;
    pending.add(node);
    pasteMessage('링크 정보를 불러오는 중입니다. 이어서 작성하세요.');
    try {
      const data = await lookup(node.attrs.url);
      if (generation !== cycle || source) return;
      let position;
      view.state.doc.forEach((child,pos) => { if (child === node) position = pos; });
      if (position === undefined) { pasteMessage(''); return; }
      const attrs = {...node.attrs,...data,retry:false,title:data.title || node.attrs.title};
      view.dispatch(view.state.tr.setNodeMarkup(position,nodes.card,attrs).setMeta('addToHistory',false));
      pasteMessage('링크 카드를 만들었습니다. 두 번 눌러 내용을 수정할 수 있습니다.');
    } catch (error) {
      if (generation === cycle) pasteMessage(lookupError(error) + (node.attrs.retry ? ' 발행 시 다시 조회합니다.' : '') + ' 두 번 누르면 직접 수정할 수 있습니다.');
    } finally { pending.delete(node); }
  }
  function lookupError(error) {
    if (error.name === 'AbortError') return '응답 시간이 초과됐습니다.';
    return error.constructor === Error ? error.message : '링크 정보를 불러오지 못했습니다.';
  }

  const dialog = $('link-dialog');
  let editingCard, asCard, linkRange, lookupId = 0, lastInput, task, retry = false;
  const edited = new Set();
  function previewImage() {
    const path = cardImage($('link-image').value);
    $('card-preview').hidden = !path;
    if (path) $('card-preview').src = path;
    else $('card-preview').removeAttribute('src');
  }
  function selectImage(path) {
    path = cardImage(path);
    if (path && ![...$('link-image').options].some(opt => opt.value === path)) {
      const remote = webUrl(path);
      const option = new Option(remote ? '웹 이미지 · '+remote.hostname : path.split('/').pop(),path);
      if (remote) option.dataset.remote = 'true';
      $('link-image').add(option);
    }
    $('link-image').value = path;
    previewImage();
  }
  function stopLookup() {
    lookupId++;
    task = null;
    $('lookup-state').textContent = '';
  }
  function autofill(refresh=false) {
    if (!asCard || !dialog.open) return;
    const raw = $('link-url').value.trim();
    if (!previewUrl(raw)) {
      $('lookup-state').textContent = '공개 HTTPS 주소만 조회할 수 있습니다.';
      return;
    }
    const id = ++lookupId;
    lastInput = raw;
    $('lookup-state').textContent = '제목과 설명, 이미지를 불러오는 중…';
    if (refresh) edited.clear();
    task = lookup(raw,refresh).then(data => {
      if (lookupId !== id || !dialog.open || $('link-url').value.trim() !== raw) return;
      retry=false;
      if (!edited.has('link-label')) $('link-label').value = data.title;
      if (!edited.has('link-summary')) $('link-summary').value = data.summary;
      if (!edited.has('link-image')) selectImage(data.image);
      $('lookup-state').textContent = data.image ? '정보를 불러왔습니다.' : '이미지가 없어 글만 표시합니다.';
    }).catch(error => {
      if (lookupId === id) {
        retry = previewUrl(raw)?.origin!==$('studio').dataset.site;
        $('lookup-state').textContent = lookupError(error) + (retry ? ' 주소만 적용하면 발행 시 다시 조회합니다.' : '');
      }
    }).finally(() => { if (lookupId === id) task = null; });
  }
  for (const id of ['link-label','link-summary','link-image'])
    $(id).addEventListener('input', () => edited.add(id));
  $('link-url').addEventListener('input', event => {
    stopLookup();
    if (!asCard) return;
    retry=false;
    if (lastInput && lastInput !== $('link-url').value.trim()) {
      if (!edited.has('link-label')) $('link-label').value = '';
      if (!edited.has('link-summary')) $('link-summary').value = '';
      if (!edited.has('link-image')) selectImage('');
      lastInput = '';
    }
    if ($('dialog-auto').checked && event.inputType === 'insertFromPaste') autofill();
  });
  $('lookup').onclick = () => { if (!task) autofill(true); };
  $('card-preview').onerror = () => { $('card-preview').hidden = true; };
  $('rich-body').addEventListener('error', event => {
    if (event.target.matches?.('.link-card img')) event.target.hidden = true;
  }, true);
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
    stopLookup();
    edited.clear();
    $('link-image').querySelectorAll('[data-remote]').forEach(option => option.remove());
    $('lookup-options').hidden = !card;
    $('dialog-heading').textContent = card ? '링크 카드' : '링크';
    $('card-options').hidden = !card;
    $('unlink').hidden = card || !doc.rangeHasMark(from,to,marks.link);
    $('link-url').value = attrs.url || mark?.attrs.href || '';
    lastInput = $('link-url').value;
    retry = !!attrs.retry;
    $('link-label').value = attrs.title || doc.textBetween(from,to,' ');
    if (!editingCard && $('link-label').value) edited.add('link-label');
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
  dialog.addEventListener('close', () => { stopLookup(); view.focus(); });
  $('link-form').onsubmit = async event => {
    event.preventDefault();
    const url = webUrl($('link-url').value);
    if (!url) { $('dialog-error').textContent = 'http 또는 https 웹 주소를 입력하세요.'; return; }
    if (asCard && !task && $('dialog-auto').checked && lastInput !== $('link-url').value.trim() && !edited.size) autofill();
    if (task) {
      const id = lookupId;
      await task;
      if (!dialog.open || id !== lookupId || locked) return;
    }
    const title = $('link-label').value.trim() || url.hostname;
    const {from,to} = linkRange;
    const {tr} = view.state;
    if (asCard) {
      const attrs = {url:url.href,title,summary:$('link-summary').value.trim(),image:$('link-image').value};
      attrs.retry = retry && $('dialog-auto').checked && !edited.size && title===url.hostname && !attrs.summary && !attrs.image;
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
    slash.close();
    source = markdown;
    $('paste-options').hidden = source;
    pasteMessage('');
    $('body').hidden = !source;
    $('writing-area').hidden = source;
    if(source) fitField($('body'));
    $('mode-toggle').textContent = source ? '서식 편집' : 'Markdown 원문';
  }
  function load(body) {
    cycle++;
    pending.clear();
    $('body').value = body;
    try {
      let doc = parser.parse(body);
      doc.check();
      if ([nodes.card,nodes.table].includes(doc.lastChild?.type)) {
        doc = doc.copy(doc.content.append(Fragment.from(nodes.paragraph.create())));
      }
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
    if (pending.size) { pasteMessage('링크 조회가 끝나면 원문을 볼 수 있습니다.'); return; }
    if (source) load($('body').value);
    else { $('body').value = read(); setMode(true); }
  };
  return {
    load, read,
    focus(){ if(source)$('body').focus(); else view.focus(); },
    get resolving() { return pending.size > 0; },
    document() { return source ? parser.parse($('body').value) : view.state.doc; },
    selectImage(path) { edited.add('link-image'); selectImage(path); },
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
