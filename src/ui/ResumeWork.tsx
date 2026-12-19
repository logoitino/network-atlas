import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {recentWork,subscribeWork,workLabel,type WorkTarget} from './recentWork.ts';

export function ResumeWork({route,onResume}:{route:string;onResume:(t:WorkTarget)=>void}){
 const targets=useSyncExternalStore(subscribeWork,recentWork,recentWork),[open,setOpen]=useState(false);
 const host=useRef<HTMLSpanElement>(null),trigger=useRef<HTMLButtonElement>(null);
 useEffect(()=>{setOpen(false);},[route,targets.length===0]);
 useEffect(()=>{if(!open)return;const outside=(e:PointerEvent)=>{if(!host.current?.contains(e.target as Node))setOpen(false);};
  const escape=(e:KeyboardEvent)=>{if(e.key!=='Escape')return;e.preventDefault();e.stopPropagation();setOpen(false);trigger.current?.focus();};
  window.addEventListener('pointerdown',outside,true);window.addEventListener('keydown',escape,true);
  return()=>{window.removeEventListener('pointerdown',outside,true);window.removeEventListener('keydown',escape,true);};},[open]);
 if(!targets.length)return null;
 return <span className="ws-resume" ref={host}>
  <button type="button" ref={trigger} className="ws-resume-btn" aria-label="Resume work" aria-expanded={open} aria-controls={open?'ws-recent-work':undefined} title="Reopen a recent panel on this lab" onClick={()=>setOpen(v=>!v)}>
   <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4 3 8l4 4M3 8h8a5 5 0 0 1 0 10h-1"/></svg><span>Resume<span className="ws-resume-long"> work</span></span>
  </button>
  {open&&<span className="ws-recent-work" id="ws-recent-work" role="group" aria-label="Recent panels on this lab">
   <strong>Recent panels</strong><small>Reopen a panel without changing your lab.</small>
   {targets.map(t=><button key={t.id} type="button" onClick={()=>{setOpen(false);onResume(t);}}>{workLabel(t)}</button>)}
  </span>}
 </span>;
}
