/* Walkthrough card: one step at a time, pointing at the real target, advancing when the board check passes. */
import {useEffect,useRef} from 'react';

export function WalkCard({title,step,index,total,targetText,done,canCheck,onNext,onBack,onShow,onClose}:{title:string;step:string;index:number;total:number;
 targetText?:string;done:boolean;canCheck:boolean;onNext:()=>void;onBack:()=>void;onShow:()=>void;onClose:()=>void}){
 const nextRef=useRef(onNext);nextRef.current=onNext;
 const advanced=useRef(-1),start=useRef<{i:number;done:boolean}>({i:-1,done:false});
 if(start.current.i!==index)start.current={i:index,done};
 const already=done&&start.current.done;
 // Auto-advance a moment after the board shows the learner just did the step; a step already true when shown waits for Next.
 useEffect(()=>{if(!done||already||advanced.current===index)return;const t=window.setTimeout(()=>{advanced.current=index;nextRef.current();},900);return ()=>window.clearTimeout(t);},[done,already,index]);
 return <section className={`dnd-walk${done?' is-done':''}`} role="dialog" aria-label="Procedure walkthrough" onPointerDown={e=>e.stopPropagation()}>
  <header><b>{title}</b><small>Step {index+1} of {total}</small><button type="button" aria-label="Close walkthrough" onClick={onClose}>×</button></header>
  <div className="bar"><i style={{width:`${((index+(done?1:0))/total)*100}%`}}/></div>
  <p className="step">{done?'✓ ':''}{step}</p>
  {targetText&&<p className="where">Here: <b>{targetText}</b></p>}
  <p className="how">{already?'Already true on this device — check it, then press Next.':done?'Done — moving on…':canCheck?'Do it on the highlighted part; this step completes itself when the lab sees it.':'A real-world step the lab cannot see — do it, then press Next.'}</p>
  <footer><button type="button" onClick={onBack} disabled={index===0}>Back</button>{targetText&&<button type="button" onClick={onShow}>Show me</button>}{canCheck&&!done&&<button type="button" className="skip" onClick={()=>{if(window.confirm('Skip this step? The lab has not seen it done — in the field this is where faults come from.'))onNext();}}>Skip</button>}<button type="button" className="primary" onClick={onNext} disabled={canCheck&&!done&&!already} title={canCheck&&!done?'Completes itself when the lab sees the step done':undefined}>{index===total-1?'Finish':'Next'}</button></footer>
 </section>;
}
