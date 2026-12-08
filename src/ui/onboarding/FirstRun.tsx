/* v40 guided first run (teach the app by doing) and the progression ladder / next-step card. */
import {useEffect,useRef,useState} from 'react';
import {FIRST_RUN_STEPS,LADDER,finishFirstRun,nextRung,setFirstRunStep,setLadderFolded,setTier,useOnboarding,type FirstRunCtx,type RungId} from './onboarding';
import {ringElement,clearHighlight} from '../highlight';
import './onboarding.css';

export function FirstRunCoach({ctx,onClose,onAssist}:{ctx:FirstRunCtx;onClose?:()=>void;onAssist?:(step:string)=>void}){
 const s=useOnboarding(),fr=s.firstRun,step=fr&&!fr.done?Math.min(fr.step,FIRST_RUN_STEPS.length):FIRST_RUN_STEPS.length;
 const start=useRef<FirstRunCtx>(ctx),[cheer,setCheer]=useState('');
 useEffect(()=>{start.current=ctx;},[step]); // eslint-disable-line react-hooks/exhaustive-deps -- each step measures from where it began
 const cur=FIRST_RUN_STEPS[step];
 const auto=cur&&cur.id!=='tray'&&cur.done(ctx,start.current);
 useEffect(()=>{if(!auto)return;setCheer(['Nice!','That’s it!','Perfect.','Great!','You got it.'][step%5]);const t=window.setTimeout(()=>{setCheer('');clearHighlight();step+1>=FIRST_RUN_STEPS.length?finishFirstRun():setFirstRunStep(step+1);},900);return()=>window.clearTimeout(t);},[auto,step]);
 useEffect(()=>{if(!cur?.target)return;const el=document.querySelector(cur.target);if(el)ringElement(el,cur.title,4500);return()=>clearHighlight();},[step]); // eslint-disable-line react-hooks/exhaustive-deps
 if(!fr||fr.done||!cur)return null;
 const show=()=>{const el=cur.target?document.querySelector(cur.target):null;if(el){el.scrollIntoView({block:'nearest',inline:'nearest'});ringElement(el,cur.title,6000);}};
 return <aside className={`first-run${auto?' fr-done':''}`} role="region" aria-label="First run">
  <header><span className="fr-kicker">Getting started · {step+1} of {FIRST_RUN_STEPS.length}</span><button type="button" className="fr-x" aria-label="Skip the first run" onClick={()=>{clearHighlight();finishFirstRun(true);onClose?.();}}>Skip</button></header>
  <ol className="fr-dots" aria-hidden="true">{FIRST_RUN_STEPS.map((x,i)=><li key={x.id} className={i<step?'done':i===step?'now':''}/>)}</ol>
  <h3>{auto?cheer||'Done':cur.title}</h3>
  <p>{cur.body}</p>
  <div className="fr-actions">
   {step>0&&<button type="button" onClick={()=>setFirstRunStep(step-1)}>Back</button>}
   {cur.target&&<button type="button" onClick={show}>Show me</button>}
   {cur.assist&&onAssist&&<button type="button" onClick={()=>onAssist(cur.id)}>{cur.assist}</button>}
   <button type="button" className="primary" onClick={()=>{clearHighlight();step+1>=FIRST_RUN_STEPS.length?finishFirstRun():setFirstRunStep(step+1);}}>{cur.id==='tray'?'Got it':step+1>=FIRST_RUN_STEPS.length?'Finish':'Next'}</button>
  </div>
 </aside>;
}

export function Ladder({onStart,dayOneReady}:{onStart:(id:RungId)=>void;dayOneReady:boolean}){
 const s=useOnboarding(),rungs=LADDER.filter(r=>r.id!=='dayone'||dayOneReady),nx=nextRung({...s,done:dayOneReady?s.done:[...s.done,'dayone']});
 if(!s.experience)return null;
 if(s.firstRun&&!s.firstRun.done)return null; // the coach is the next step while the first run is on
 const doneN=rungs.filter(r=>s.done.includes(r.id)).length;
 if(s.ladderFolded??true)return <button type="button" className="ladder-pill" onClick={()=>setLadderFolded(false)} aria-label={`Your path: ${doneN} of ${rungs.length} done${nx?` — next: ${nx.title}`:''}`}>
  <span className="lp-ring" style={{['--p' as string]:`${Math.round(doneN/rungs.length*100)}`}}/>{nx?`Next: ${nx.title}`:'Path complete'}</button>;
 return <aside className="ladder" role="region" aria-label="Your path">
  <header><strong>Your path</strong><small>{doneN} of {rungs.length}</small><button type="button" className="ld-fold" aria-label="Fold your path" onClick={()=>setLadderFolded(true)}>–</button></header>
  <ol>{rungs.map(r=>{const done=s.done.includes(r.id),now=nx?.id===r.id;return <li key={r.id} className={done?'done':now?'now':''}>
   <span className="ld-mark" aria-hidden="true">{done?'✓':''}</span><span className="ld-text"><b>{r.title}</b><small>{r.sub}</small></span>
   {now&&<button type="button" className="primary" onClick={()=>onStart(r.id)}>Start</button>}</li>;})}</ol>
  {s.tier!=='all'&&<footer><span>Some tools are tucked away while you learn.</span><button type="button" onClick={()=>setTier('all')}>Show everything</button></footer>}
 </aside>;
}
