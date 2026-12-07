import {useEffect,useRef,useState} from 'react';
import type {TeachingCard} from '../learn/moments';
import {quizFor} from '../learn/quiz';
import {levelPolicy,type LearnerLevel} from '../learn/levels';

const LAYER:Record<number,string>={1:'L1 Physical',2:'L2 Data link',3:'L3 Network',4:'L4 Transport',7:'L7 Application'};

/** Explain-as-you-go: a short teaching moment after each change — what happened, why, the OSI layer, what to try next, and an optional quick check. */
export function TeachingToast({card,level,autoQuiz,seed,onTry,onClose,shift,docked}:{card:TeachingCard;level:LearnerLevel;autoQuiz:boolean;seed:number;onTry?:()=>void;onClose:()=>void;shift?:boolean;docked?:boolean}){
 const pol=levelPolicy(level);
 const [quiz,setQuiz]=useState<ReturnType<typeof quizFor>>(null),[pick,setPick]=useState<number|null>(null),[hover,setHover]=useState(false);
 const timer=useRef<number>(0);
 useEffect(()=>{window.clearTimeout(timer.current);if(hover||quiz)return;timer.current=window.setTimeout(onClose,pol.showConcept?14000:9000);return()=>window.clearTimeout(timer.current);},[hover,quiz,card]);
 return <section className={`teach-toast l${card.layer}${shift?' shift':''}${docked?' docked':''}`} role="region" aria-live="polite" aria-label="What just happened" onPointerEnter={()=>setHover(true)} onPointerLeave={()=>setHover(false)}>
  <header><span className="tt-layer">{LAYER[card.layer]??`L${card.layer}`}</span><strong>{card.title}</strong><button onClick={onClose} aria-label="Close explanation">×</button></header>
  <p>{card.what}{pol.showWhy&&card.why?<> <span className="tt-why">{card.why}</span></>:null}</p>
  {pol.showConcept&&card.concept&&<p className="tt-concept">💡 {card.concept}</p>}
  {card.details&&card.details.length>1&&<details className="tt-details"><summary>Details ({card.details.length} changes)</summary><ul>{card.details.map((d,k)=><li key={k}>{d}</li>)}</ul></details>}
  {!quiz&&<div className="tt-act">{card.tryNext&&<button className="primary" onClick={onTry} title={(card as {tryWhy?:string}).tryWhy??card.tryNext}>{card.tryNext.length>56?card.tryNext.slice(0,54).replace(/\s+\S*$/,'')+'…':card.tryNext}</button>}<button className={autoQuiz?'tt-nudge':''} onClick={()=>setQuiz(quizFor(card,seed+1))}>{autoQuiz?'Quick check — 1 question':'Quick check'}</button></div>}
  {quiz&&<div className="tt-quiz"><p className="tt-q">{quiz.q}</p><div className="tt-choices">{quiz.choices.map((c,i)=><button key={i} className={pick===null?'':i===quiz.answer?'right':i===pick?'wrong':''} disabled={pick!==null} onClick={()=>setPick(i)}>{c}</button>)}</div>
   {pick!==null&&<p className={pick===quiz.answer?'tt-ok':'tt-bad'}>{pick===quiz.answer?'Correct — ':'Not quite — '}{quiz.explain}</p>}
   <div className="tt-act">{pick!==null&&<button onClick={onClose}>Done</button>}{pick===null&&<button onClick={()=>setQuiz(null)}>Skip</button>}</div></div>}
 </section>;
}
