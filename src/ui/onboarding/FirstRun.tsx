/* v40 guided first run (teach the app by doing) and the progression ladder / next-step card. */
import {useEffect,useRef,useState} from 'react';
import {FIRST_RUN_STEPS,finishFirstRun,setFirstRunStep,setLadderFolded,setTier,useOnboarding,type FirstRunCtx} from './onboarding';
import {nextOnLadder,type LadderItem,type LearnProgress} from '../../learn/dayOne';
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

/** The persistent next step (learn's ladder, Day one → … → Expert): a pill that always says what to do next, unfolding
    into a small card after each milestone. "See the whole path" opens learn's Learning path panel. */
export function NextStepPill({progress,onOpen,onPath}:{progress:LearnProgress;onOpen:(item:LadderItem)=>void;onPath:()=>void}){
 const s=useOnboarding(),nx=nextOnLadder(progress);
 if(!s.experience)return null;
 if(s.firstRun&&!s.firstRun.done)return null; // the app first run is the next step while it is on
 const pct=nx?Math.round(nx.done/nx.total*100):100;
 if(s.ladderFolded??true)return <div className="ladder-pill-wrap">
  <button type="button" className="ladder-pill" onClick={()=>nx?onOpen(nx.item):onPath()} aria-label={nx?`Next step: ${nx.item.title}`:'Learning path complete'}>
   <span className="lp-ring" style={{['--p' as string]:`${pct}`}}/>{nx?<>Next: {nx.item.title}</>:'Path complete'}</button>
  <button type="button" className="ladder-pill-more" aria-label="Open your learning path" onClick={()=>setLadderFolded(false)}>▾</button></div>;
 return <aside className="ladder" role="region" aria-label="Your path">
  <header><strong>Your path</strong><small>{nx?`${nx.done} of ${nx.total} · ${nx.stage.title}`:'complete'}</small><button type="button" className="ld-fold" aria-label="Fold your path" onClick={()=>setLadderFolded(true)}>–</button></header>
  {nx&&<div className="ld-next"><p className="fine">{nx.reason}</p><button type="button" className="primary" onClick={()=>{setLadderFolded(true);onOpen(nx.item);}}>Next: {nx.item.title} ▸</button></div>}
  <div className="ld-foot"><button type="button" onClick={()=>{setLadderFolded(true);onPath();}}>See the whole path</button>
   {s.tier!=='all'&&<button type="button" onClick={()=>setTier('all')} title="Some tools are tucked away while you learn">Show everything</button>}</div>
 </aside>;
}
