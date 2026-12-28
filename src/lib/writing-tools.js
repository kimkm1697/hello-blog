import { inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import { schema } from './rich-markdown.js';

const $ = id => document.getElementById(id);
const { nodes } = schema;
export function shortcuts() {
  return [
    inputRules({rules:[
      textblockTypeInputRule(/^(#{1,3}) $/,nodes.heading,match=>({level:match[1].length})),
      wrappingInputRule(/^> $/,nodes.blockquote),
      wrappingInputRule(/^[-*+] $/,nodes.bullet_list,{tight:true}),
      wrappingInputRule(/^(\d{1,3})\. $/,nodes.ordered_list,m=>({order:Number(m[1]),tight:true}),
        (m,node)=>node.attrs.order+node.childCount===Number(m[1]))
    ]}),
    keymap({Backspace:undoInputRule})
  ];
}

// Retain the slash as ordinary text until the author chooses a command.
export function slashMenu() {
  const menu=$('commands');
  const items=Array.from(menu.querySelectorAll('button'));
  let active=0, view;
  function current(v) {
    const {empty,$from}=v.state.selection;
    return empty && $from.depth===1 && $from.parent.type===nodes.paragraph &&
      $from.parent.textContent==='/' && $from.parentOffset===1;
  }
  function close(){
    menu.hidden=true;
    view?.dom.removeAttribute('aria-activedescendant');
  }
  function place(){
    if(menu.hidden)return;
    const {bottom,top,left}=view.coordsAtPos(view.state.selection.from);
    const visible=window.visualViewport;
    const maxY=visible ? visible.height+visible.offsetTop : innerHeight;
    const minY=visible?.offsetTop||0;
    const below=maxY-bottom-24, above=top-minY-78;
    const drop=below>=Math.min(370,above);
    menu.style.maxHeight=Math.max(100,Math.min(drop?below:above,375))+'px';
    const y=drop ? bottom+6 : top-menu.offsetHeight-6;
    menu.style.left=Math.max(8,Math.min(left,innerWidth-menu.offsetWidth-8))+'px';
    menu.style.top=Math.max(minY+8,Math.min(y,maxY-menu.offsetHeight-8))+'px';
  }
  function select(i) {
    active=(i+items.length)%items.length;
    items.forEach((item,j)=>item.setAttribute('aria-selected',String(j===active)));
    view.dom.setAttribute('aria-activedescendant',items[active].id);
    items[active].scrollIntoView({block:'nearest'});
  }
  function apply(item){
    close();
    if(!view.editable || !current(view))return;
    const action=item.dataset.command;
    const {from}=view.state.selection;
    view.dispatch(view.state.tr.delete(from-1,from));
    if(action.startsWith('h')){
      $('block-style').value=action.slice(1);
      $('block-style').dispatchEvent(new Event('change'));
    } else if(action==='photo')$('upload-label').click();
    else document.querySelector('[data-tool="'+action+'"]').click();
  }
  items.forEach((item,i)=>{
    item.id='cmd-'+i;
    item.onmousedown=e=>e.preventDefault();
    item.onclick=()=>apply(item);
  });
  document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))close();});
  window.addEventListener('scroll',place,{passive:true});
  window.addEventListener('resize',place);
  window.visualViewport?.addEventListener('resize',place);
  window.visualViewport?.addEventListener('scroll',place);
  return {
    update(v,tr){
      view=v;
      if(!current(v))return close();
      if(tr.docChanged && menu.hidden && v.hasFocus() && !v.composing){
        menu.hidden=false;
        place();select(0);
      }
    },
    handleKeyDown(v,e){
      if(menu.hidden || e.isComposing || !current(v))return false;
      if(e.key==='Escape'){close();e.stopPropagation();return true;}
      if(e.key==='ArrowUp'||e.key==='ArrowDown'){select(active+(e.key==='ArrowUp'?-1:1));return true;}
      if(e.key==='Enter'){apply(items[active]);return true;}
      close();return false;
    },close
  };
}

export function fitField(el) {
  if(el.hidden)return;
  el.style.height='auto';
  el.style.height=el.scrollHeight+2+'px';
}

export function initDesk(writing, refresh) {
  for(const drawer of document.querySelectorAll('.drawer')){
    const trigger=$(drawer.id+'-open');
    if(trigger)trigger.onclick=()=>{
      drawer.showModal();
      const panel=drawer.querySelector('.drawer-content');
      if(panel)panel.scrollTop=0;
      if(drawer.id==='library' && !matchMedia('(pointer:coarse)').matches)$('search').focus();
    };
    drawer.addEventListener('click',e=>{
      if(e.target.closest('[data-close]') || e.clientX<drawer.getBoundingClientRect().left ||
          e.clientX>drawer.getBoundingClientRect().right) drawer.close();
    });
  }
  $('search').oninput=refresh;
  $('board').onclick=()=>{$('settings-open').click();$('category').focus();};
  $('cover-shortcut').onclick=()=>{
    $('settings-open').click();
    $('thumbnail-fields').scrollIntoView({block:'center'});
  };
  $('library-connect').onclick=()=>$('github-login').click();
  $('upload-label').onclick=()=>{
    if($('image').disabled) $('settings-open').click();
    else $('image').click();
  };
  for(const id of ['title','description','body']){
    const el=$(id);
    el.addEventListener('input',()=>{
      if(id!=='body')el.value=el.value.replace(/[\r\n]+/g,' ');
      fitField(el);
    });
    el.addEventListener('keydown',e=>{
      if(id==='body'||e.key!=='Enter'||e.isComposing||e.keyCode===229)return;
      e.preventDefault();writing.focus();
    });
  }
  window.addEventListener('resize',()=>['title','description','body'].forEach(id=>fitField($(id))));
  $('editor-form').addEventListener('invalid',e=>{
    if(e.target.closest('#settings')&&!$('settings').open)$('settings').showModal();
    if(e.target===$('title'))$('settings').close();
  },true);
  function focusMode(){
    const active=document.body.classList.toggle('focused');
    document.body.classList.remove('show-format');
    $('focus-format').setAttribute('aria-expanded','false');
    $('focus-toggle').setAttribute('aria-pressed',String(active));
    $('focus-toggle').title=active?'집중 모드 종료 (Esc)':'집중 모드 (⌘/Ctrl + Shift + F)';
    $('focus-toggle').setAttribute('aria-label',active?'집중 모드 종료':'집중 모드');
    if(!['title','description','body'].includes(document.activeElement.id))writing.focus();
  }
  $('focus-toggle').onclick=focusMode;
  $('focus-format').onclick=()=>{
    const visible=document.body.classList.toggle('show-format');
    $('focus-format').setAttribute('aria-expanded',String(visible));
    if(visible)$('block-style').focus();else writing.focus();
  };
  document.addEventListener('keydown',e=>{
    if(document.querySelector('dialog[open]')||e.isComposing)return;
    if(((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==='f') ||
       (e.key==='Escape' && document.body.classList.contains('focused'))){
      e.preventDefault();focusMode();
    }
  });
}
