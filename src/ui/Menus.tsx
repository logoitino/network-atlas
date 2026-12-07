import {useEffect,useRef,useState} from 'react';

export type MenuItem={label:string;run?:()=>void;shortcut?:string;disabled?:boolean;checked?:boolean;children?:MenuItem[];danger?:boolean;
 /** why the item is disabled / what it does (tooltip) */title?:string}|'-';
export type Menu={label:string;items:MenuItem[]};

function Items({items,close,level=0}:{items:MenuItem[];close:()=>void;level?:number}){
 const [sub,setSub]=useState(-1);
 return <ul className={`menu-list${level?' sub':''}`} role="menu">{items.map((it,i)=>it==='-'?<li key={i} className="menu-sep" role="separator"/>:
  <li key={i} role="none" title={it.title} className={it.children?'has-sub':''} onPointerEnter={()=>setSub(it.children?i:-1)}>
   <button role="menuitem" aria-haspopup={it.children?'menu':undefined} aria-checked={it.checked} disabled={it.disabled&&!it.title} aria-disabled={it.disabled||undefined} title={it.title} className={`${it.checked?'checked':''}${it.danger?' danger':''}`}
    onClick={()=>{if(it.children){setSub(i);return;}if(it.disabled)return;close();it.run?.();}}>
    <span className="mi-check" aria-hidden="true">{it.checked?'✓':''}</span><span className="mi-label">{it.label}</span>{it.shortcut&&<kbd>{it.shortcut}</kbd>}{it.children&&<span className="mi-arrow" aria-hidden="true">▸</span>}
   </button>
   {it.children&&sub===i&&<Items items={it.children} close={close} level={level+1}/>}
  </li>)}</ul>;
}

/** Desktop-style menu bar: every builder tool is reachable from here. */
export function MenuBar({menus}:{menus:Menu[]}){
 const [open,setOpen]=useState(-1),[burger,setBurger]=useState(false),ref=useRef<HTMLElement>(null);
 useEffect(()=>{if(open<0&&!burger)return;const off=(e:PointerEvent)=>{if(!ref.current?.contains(e.target as Node)){setOpen(-1);setBurger(false);}};const esc=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();setOpen(-1);}};window.addEventListener('pointerdown',off);window.addEventListener('keydown',esc,true);return()=>{window.removeEventListener('pointerdown',off);window.removeEventListener('keydown',esc,true);};},[open,burger]);
 // v33 (B14): below 600 px the top menus fold behind one ☰ button (shown by CSS only on small screens)
 return <nav ref={ref} className={`menu-bar${burger?' burger-open':''}`} role="menubar" aria-label="Builder menu">{menus.map((m,i)=><div key={m.label} className="menu-top">
  <button role="menuitem" aria-haspopup="menu" aria-expanded={open===i} onClick={()=>setOpen(open===i?-1:i)} onPointerEnter={()=>{if(open>=0)setOpen(i);}}>{m.label}</button>
  {open===i&&<Items items={m.items} close={()=>{setOpen(-1);setBurger(false);}}/>}
 </div>)}<button type="button" className="menu-burger" aria-label="Menu" aria-expanded={burger} onClick={()=>{setBurger(b=>!b);setOpen(-1);}}>☰ Menu</button></nav>;
}

/** Right-click menu at the pointer. */
export function ContextMenu({x,y,title,items,onClose}:{x:number;y:number;title?:string;items:MenuItem[];onClose:()=>void}){
 const ref=useRef<HTMLDivElement>(null);const [pos,setPos]=useState({x,y});
 useEffect(()=>{const r=ref.current?.getBoundingClientRect();if(r){setPos({x:Math.min(x,window.innerWidth-r.width-8),y:Math.min(y,window.innerHeight-r.height-8)});}},[x,y]);
 useEffect(()=>{const off=(e:PointerEvent)=>{if(!ref.current?.contains(e.target as Node))onClose();};const esc=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();onClose();}};window.addEventListener('pointerdown',off);window.addEventListener('keydown',esc,true);const sc=()=>onClose();window.addEventListener('wheel',sc,{passive:true});return()=>{window.removeEventListener('pointerdown',off);window.removeEventListener('keydown',esc,true);window.removeEventListener('wheel',sc);};},[onClose]);
 return <div ref={ref} className="context-menu" style={{left:pos.x,top:pos.y}} role="dialog" aria-label={title?`${title} actions`:'Actions'} onContextMenu={e=>e.preventDefault()}>
  {title&&<div className="cm-title">{title}</div>}
  <Items items={items} close={onClose}/>
 </div>;
}
