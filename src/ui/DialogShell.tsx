/* v39 (B-1): the shared modal dialog shell — backdrop (click outside closes), role="dialog" + aria-modal, initial focus on
   the first control, Tab / Shift+Tab trapped inside, Esc closes, and focus returns to whatever opened it. */
import {useEffect,useRef,type ReactNode} from 'react';

const FOCUSABLE='button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function DialogShell({label,onClose,className='',children,initialFocus}:{label:string;onClose:()=>void;className?:string;children:ReactNode;
 /** selector of the control to focus first (default: the first focusable after the close button) */initialFocus?:string}){
 const box=useRef<HTMLElement>(null),opener=useRef<Element|null>(null);
 useEffect(()=>{opener.current=document.activeElement;const el=box.current;if(!el)return;
  const pick=(initialFocus&&el.querySelector<HTMLElement>(initialFocus))||[...el.querySelectorAll<HTMLElement>(FOCUSABLE)].find(x=>!x.closest('.dlg-head'))||el;
  pick.focus();
  return()=>{const o=opener.current as HTMLElement|null;requestAnimationFrame(()=>{if(o&&o!==document.body&&o.isConnected&&typeof o.focus==='function')o.focus();else document.querySelector<HTMLElement>('[role=menubar] [role=menuitem][tabindex="0"]')?.focus(); /* the opening menu item is gone: back to the menu bar */});};},[]); // eslint-disable-line react-hooks/exhaustive-deps
 const onKey=(e:React.KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose();return;}
  if(e.key!=='Tab')return;const el=box.current;if(!el)return;const fs=[...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(x=>x.offsetParent!==null);if(!fs.length)return;
  const first=fs[0],last=fs[fs.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}};
 return <div className="palette-backdrop dlg-backdrop" onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}}>
  <section ref={box} className={`cmd-palette dlg-shell ${className}`} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onKeyDown={onKey}>
   <header className="dlg-head"><h2>{label}</h2><button type="button" className="dlg-close" aria-label={`Close ${label.toLowerCase()}`} onClick={onClose}>×</button></header>
   <div className="dlg-body">{children}</div>
  </section>
 </div>;
}
