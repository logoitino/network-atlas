/* v40: "Why?" chip — asks the learn agent's Why layer about what the learner is looking at; renders nothing when there is no
   answer. Click opens a small explanation popover (Esc / click outside closes). */
import {useEffect,useRef,useState} from 'react';
import {useLearnSlots,whyFor,type WhyCtx} from '../learn/slots';
import './onboarding/onboarding.css';

export function WhyChip({ctx,label='Why?'}:{ctx:WhyCtx;label?:string}){
 useLearnSlots(); // re-render when learn registers its Why layer
 const e=whyFor(ctx),[open,setOpen]=useState(false),ref=useRef<HTMLSpanElement>(null);
 useEffect(()=>{if(!open)return;const off=(ev:PointerEvent)=>{if(!ref.current?.contains(ev.target as Node))setOpen(false);};const esc=(ev:KeyboardEvent)=>{if(ev.key==='Escape'){ev.stopPropagation();setOpen(false);}};
  window.addEventListener('pointerdown',off);window.addEventListener('keydown',esc,true);return()=>{window.removeEventListener('pointerdown',off);window.removeEventListener('keydown',esc,true);};},[open]);
 if(!e)return null;
 return <span className="why-chip-wrap" ref={ref}>
  <button type="button" className="why-chip" aria-expanded={open} aria-label={`${label} ${e.title}`} onClick={()=>setOpen(o=>!o)}>{label}</button>
  {open&&<span className="why-pop" role="dialog" aria-label={e.title}><strong>{e.title}</strong>{e.layer?<span className="why-layer">Layer {e.layer}</span>:null}<span className="why-body">{e.why}</span></span>}
 </span>;
}
