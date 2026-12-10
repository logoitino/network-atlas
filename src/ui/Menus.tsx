import {useEffect,useLayoutEffect,useRef,useState} from 'react';

export type MenuItem={label:string;run?:()=>void;shortcut?:string;disabled?:boolean;checked?:boolean;children?:MenuItem[];danger?:boolean;
 /** why the item is disabled / what it does (tooltip) */title?:string}|'-';
export type Menu={label:string;items:MenuItem[]};

/* v39 (B-3): WAI-ARIA menubar keyboard model — roving tabindex on the top items; Left/Right move between top menus (an
   open menu follows), Down / Enter / Space open a menu on its first item (Up on its last), Up/Down/Home/End move inside,
   Right opens a submenu (Left closes it), Enter/Space activate, Esc closes one level and returns focus, Tab closes,
   and typing a letter jumps to the next item starting with it. */
type Nav={onPrev?:()=>void;onNext?:()=>void;onEscape:()=>void};
const typeahead=(list:HTMLElement[],key:string,from:number)=>{if(key.length!==1||!/\S/.test(key))return -1;const k=key.toLowerCase();for(let n=1;n<=list.length;n++){const i=(from+n)%list.length;if((list[i].textContent??'').trim().toLowerCase().replace(/^✓/,'').trim().startsWith(k))return i;}return -1;};
function Items({items,close,level=0,focus,nav}:{items:MenuItem[];close:()=>void;level?:number;focus?:'first'|'last';nav:Nav}){
 const [sub,setSub]=useState(-1),[subFocus,setSubFocus]=useState<'first'|'last'|undefined>(undefined),ul=useRef<HTMLUListElement>(null);
 const buttons=()=>[...(ul.current?.querySelectorAll<HTMLButtonElement>(':scope > li > button[role=menuitem]')??[])].filter(b=>!b.disabled); /* disabled items cannot take focus: skipped */
 useEffect(()=>{if(!focus)return;const bs=buttons();(focus==='last'?bs[bs.length-1]:bs[0])?.focus();},[focus]); // eslint-disable-line react-hooks/exhaustive-deps
 const onKey=(e:React.KeyboardEvent<HTMLUListElement>)=>{const bs=buttons(),i=bs.indexOf(document.activeElement as HTMLButtonElement);if(i<0)return;
  const go=(k:number)=>{e.preventDefault();e.stopPropagation();bs[(k+bs.length)%bs.length]?.focus();setSub(-1);};
  const idx=Number(bs[i].dataset.idx),it=items[idx] as Exclude<MenuItem,'-'>|undefined;
  switch(e.key){
   case 'ArrowDown':go(i+1);break;case 'ArrowUp':go(i-1);break;case 'Home':go(0);break;case 'End':go(bs.length-1);break;
   case 'ArrowRight':e.preventDefault();e.stopPropagation();if(it?.children){setSub(idx);setSubFocus('first');}else nav.onNext?.();break;
   case 'ArrowLeft':e.preventDefault();e.stopPropagation();if(level>0)nav.onEscape();else nav.onPrev?.();break;
   case 'Escape':e.preventDefault();e.stopPropagation();nav.onEscape();break;
   case 'Tab':close();break;
   default:{if(!e.ctrlKey&&!e.metaKey&&e.key.length===1)e.stopPropagation();const j=typeahead(bs,e.key,i);if(j>=0){e.preventDefault();bs[j].focus();}}}};
 let n=0;
 return <ul ref={ul} className={`menu-list${level?' sub':''}`} role="menu" onKeyDown={onKey}>{items.map((it,i)=>it==='-'?<li key={i} className="menu-sep" role="separator"/>:!it.label?null:
  <li key={i} role="none" title={it.title} className={it.children?'has-sub':''} onPointerEnter={()=>{setSub(it.children?i:-1);setSubFocus(undefined);}}>
   <button role="menuitem" data-idx={i} data-n={n++} tabIndex={-1} aria-haspopup={it.children?'menu':undefined} aria-expanded={it.children?sub===i:undefined} aria-checked={it.checked} disabled={it.disabled&&!it.title} aria-disabled={it.disabled||undefined} title={it.title} className={`${it.checked?'checked':''}${it.danger?' danger':''}`}
    onClick={()=>{if(it.children){setSub(i);setSubFocus('first');return;}if(it.disabled)return;close();it.run?.();}}>
    <span className="mi-check" aria-hidden="true">{it.checked?'✓':''}</span><span className="mi-label">{it.label}</span>{it.shortcut&&<kbd>{it.shortcut}</kbd>}{it.children&&<span className="mi-arrow" aria-hidden="true">▸</span>}
   </button>
   {it.children&&sub===i&&<Items items={it.children} close={close} level={level+1} focus={subFocus} nav={{onEscape:()=>{setSub(-1);buttons().find(b=>Number(b.dataset.idx)===i)?.focus();},onNext:nav.onNext,onPrev:nav.onPrev}}/>}
  </li>)}</ul>;
}

/** Desktop-style menu bar: every builder tool is reachable from here (mouse, touch and keyboard). */
export function MenuBar({menus}:{menus:Menu[]}){
 const [open,setOpen]=useState(-1),[burger,setBurger]=useState(false),[focusIn,setFocusIn]=useState<'first'|'last'|undefined>(undefined),[active,setActive]=useState(0),ref=useRef<HTMLElement>(null);
 const tops=()=>[...(ref.current?.querySelectorAll<HTMLButtonElement>(':scope > .menu-top > button[role=menuitem]')??[])];
 useEffect(()=>{if(open<0&&!burger)return;const off=(e:PointerEvent)=>{if(!ref.current?.contains(e.target as Node)){setOpen(-1);setBurger(false);}};window.addEventListener('pointerdown',off);return()=>window.removeEventListener('pointerdown',off);},[open,burger]);
 const focusTop=(i:number)=>{const n=menus.length,k=(i+n)%n;setActive(k);tops()[k]?.focus();return k;};
 const closeAll=(refocus=true)=>{const was=open;setOpen(-1);setFocusIn(undefined);setBurger(false);if(refocus&&was>=0)requestAnimationFrame(()=>tops()[was]?.focus());};
 const openAt=(i:number,f:'first'|'last'|undefined)=>{const k=focusTop(i);setOpen(k);setFocusIn(f);};
 const onTopKey=(e:React.KeyboardEvent<HTMLButtonElement>,i:number)=>{
  /* keys typed on the menu bar belong to it — never to the app's single-letter shortcuts */
  if(!e.ctrlKey&&!e.metaKey&&!e.altKey&&(e.key.length===1||/^Arrow|^(Home|End|Enter|Escape)$/.test(e.key)))e.stopPropagation();
  switch(e.key){
   case 'ArrowRight':e.preventDefault();if(open>=0)openAt(i+1,'first');else focusTop(i+1);break;
   case 'ArrowLeft':e.preventDefault();if(open>=0)openAt(i-1,'first');else focusTop(i-1);break;
   case 'ArrowDown':case 'Enter':case ' ':e.preventDefault();openAt(i,'first');break;
   case 'ArrowUp':e.preventDefault();openAt(i,'last');break;
   case 'Home':e.preventDefault();focusTop(0);break;case 'End':e.preventDefault();focusTop(menus.length-1);break;
   case 'Escape':if(open>=0){e.preventDefault();e.stopPropagation();closeAll();}break;
   default:{const j=typeahead(tops(),e.key,i);if(j>=0){e.preventDefault();focusTop(j);}}}};
 // v33 (B14): below 600 px the top menus fold behind one ☰ button (shown by CSS only on small screens)
 return <nav ref={ref} className={`menu-bar${burger?' burger-open':''}`} role="menubar" aria-label="Builder menu">{menus.map((m,i)=><div key={m.label} className="menu-top">
  <button role="menuitem" tabIndex={i===active?0:-1} aria-haspopup="menu" aria-expanded={open===i} onKeyDown={e=>onTopKey(e,i)} onFocus={()=>setActive(i)}
   onClick={()=>{if(open===i){setOpen(-1);setFocusIn(undefined);}else{setOpen(i);setActive(i);setFocusIn(undefined);}}} onPointerEnter={()=>{if(open>=0){setOpen(i);setActive(i);setFocusIn(undefined);}}}>{m.label}</button>
  {open===i&&<Items items={m.items} close={()=>closeAll(false)} focus={focusIn} nav={{onPrev:()=>openAt(i-1,'first'),onNext:()=>openAt(i+1,'first'),onEscape:()=>closeAll()}}/>}
 </div>)}<button type="button" className="menu-burger" aria-label="Menu" aria-expanded={burger} onClick={()=>{setBurger(b=>!b);setOpen(-1);}}>☰ Menu</button></nav>;
}

/** Right-click menu at the pointer. */
/** v50: where a context menu opens. It starts AT the pointer (its top-left on the click point); if it would leave the window it
    flips to the other side of the pointer (its right / bottom edge on the click point), and only when it fits neither way is it
    clamped (and scrolls) — never slid to some other spot. Exported for tests. */
export function placeMenu(x:number,y:number,w:number,h:number,W=window.innerWidth,H=window.innerHeight,m=8):{x:number;y:number;maxH?:number;flipX:boolean;flipY:boolean}{
 let px=x,flipX=false;if(px+w>W-m){if(x-w>=m){px=x-w;flipX=true;}else px=Math.max(m,W-m-w);}
 let py=y,flipY=false,maxH:number|undefined;if(py+h>H-m){if(y-h>=m){py=y-h;flipY=true;}else{/* fits neither way: use the larger side and scroll */const below=H-m-y,above=y-m;if(above>below){flipY=true;maxH=above;py=y-above;}else maxH=below;}}
 return {x:Math.round(px),y:Math.round(py),...(maxH?{maxH:Math.floor(maxH)}:{}),flipX,flipY};
}
export function ContextMenu({x,y,title,items,onClose}:{x:number;y:number;title?:string;items:MenuItem[];onClose:()=>void}){
 const ref=useRef<HTMLDivElement>(null);const [pos,setPos]=useState<{x:number;y:number;maxH?:number;flipX?:boolean;flipY?:boolean}>({x,y});
 /* measured before the first paint, so the menu never shows at a wrong spot first */
 useLayoutEffect(()=>{const el=ref.current;if(!el)return;el.style.maxHeight='';/* layout size, not the on-screen box: the pop-in animation scales it */setPos(placeMenu(x,y,el.offsetWidth,el.offsetHeight));},[x,y,items.length]);
 useEffect(()=>{const off=(e:PointerEvent)=>{if(!ref.current?.contains(e.target as Node))onClose();};const esc=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();onClose();}};window.addEventListener('pointerdown',off);window.addEventListener('keydown',esc,true);const sc=()=>onClose();window.addEventListener('wheel',sc,{passive:true});return()=>{window.removeEventListener('pointerdown',off);window.removeEventListener('keydown',esc,true);window.removeEventListener('wheel',sc);};},[onClose]);
 return <div ref={ref} className={`context-menu${pos.flipX?' flip-x':''}${pos.flipY?' flip-y':''}`} data-anchor-x={Math.round(x)} data-anchor-y={Math.round(y)} style={{left:pos.x,top:pos.y,...(pos.maxH?{maxHeight:pos.maxH,overflowY:'auto' as const}:{}),['--pop-origin' as string]:`${pos.flipY?'bottom':'top'} ${pos.flipX?'right':'left'}`}} role="dialog" aria-label={title?`${title} actions`:'Actions'} onContextMenu={e=>e.preventDefault()}>
  {title&&<div className="cm-title">{title}</div>}
  <Items items={items} close={onClose} focus="first" nav={{onEscape:onClose}}/>
 </div>;
}
