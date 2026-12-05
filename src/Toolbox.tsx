import {useEffect,useRef,type ReactNode} from 'react';
export function Toolbox({open,onToggle,children,id}:{open:boolean;onToggle:(open:boolean)=>void;children:ReactNode;id:string}){
 const button=useRef<HTMLButtonElement>(null);useEffect(()=>{if(!open)return;const key=(e:KeyboardEvent)=>{if(!e.defaultPrevented&&e.key==='Escape'&&document.getElementById(id)?.contains(document.activeElement)){onToggle(false);button.current?.focus();}};document.addEventListener('keydown',key);return()=>document.removeEventListener('keydown',key);},[open,onToggle,id]);
 return <aside className="toolbox" aria-label="Lab toolbox"><div className="toolbox-top"><strong>Toolbox</strong><button ref={button} onClick={()=>onToggle(!open)} aria-controls={id} aria-expanded={open}>{open?'Hide tools':'Show tools'}</button></div><div id={id} hidden={!open}>{children}</div></aside>;
}
