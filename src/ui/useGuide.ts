import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import type {Board} from '../board';
import {initProgress,tickProgress,assistStep,assistRest,careerScore,markStep,failCheck,credit,currentStep,targetOf,saveProgress,loadProgress,stepsFor,type HowTo,type GuideProgress,type GuideMode,type GuideStep,type GuideTarget} from '../learn/howto';
import {levelPolicy,type LearnerLevel} from '../learn/levels';

import {readGuideSession,writeGuideSession,clearGuideSession} from './builderSession.ts';
/** React state for one open guide (v38): progress that ticks from the board (idle, ~250 ms after a change), "Do it for me",
    manual ticks, hint ladder and learner credit (steps the build already had are never credited — `pre`).
    The panel shell (UX) renders it; `onBoard` replaces the board for "Do it for me". */
export function useGuide(howTo:HowTo|undefined,board:Board,o:{onBoard:(b:Board,msg:string)=>void;level?:LearnerLevel;onProgress?:(c:ReturnType<typeof credit>)=>void}){
 const id=howTo?.id??'',hintAfter=levelPolicy(o.level??'beginner').hintAfterFails;
 const [initial]=useState(()=>readGuideSession(id));
 const [mode,setMode]=useState<GuideMode>(()=>initial.mode??howTo?.mode??(o.level==='expert'?'expert':'simple'));
 const [p,setP]=useState<GuideProgress|undefined>(()=>howTo?(loadProgress(initial.progress)??initProgress(howTo,board)):undefined);
 const lastId=useRef(id);
 // a different guide: load or start its progress against the current board
 useEffect(()=>{if(!howTo||lastId.current===id)return;lastId.current=id;const saved=readGuideSession(id);setMode(saved.mode??howTo.mode);setP(loadProgress(saved.progress)??initProgress(howTo,board));},[id]);// eslint-disable-line react-hooks/exhaustive-deps
 // tick from the board when the browser is idle
 useEffect(()=>{if(!howTo||!p)return;let idle=0;const tm=window.setTimeout(()=>{const run=()=>setP(cur=>cur?tickProgress(howTo,cur,board):cur);
   const ric=(window as unknown as {requestIdleCallback?:(f:()=>void,o?:{timeout:number})=>number}).requestIdleCallback;idle=ric?ric(run,{timeout:600}):window.setTimeout(run,0);},250);
  return()=>{window.clearTimeout(tm);const cic=(window as unknown as {cancelIdleCallback?:(h:number)=>void}).cancelIdleCallback;if(idle)(cic??window.clearTimeout)(idle);};},[board,howTo]);// eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{if(p&&howTo)writeGuideSession(id,saveProgress(p),mode);},[p,mode]);// eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{if(p&&howTo)o.onProgress?.(credit(howTo,p));},[p]);// eslint-disable-line react-hooks/exhaustive-deps
 const steps=useMemo(()=>howTo?stepsFor(howTo,mode):[],[howTo,mode]);
 const cur=howTo&&p?currentStep(howTo,p,mode):undefined;
 const doIt=useCallback((sid:string)=>{if(!howTo||!p)return;const s=howTo.steps.find(x=>x.id===sid);const r=assistStep(howTo,p,board,sid);setP(r.progress);if(r.board!==board)o.onBoard(r.board,`Done for you: ${s?.title??sid}`);},[howTo,p,board]);// eslint-disable-line react-hooks/exhaustive-deps
 const check=useCallback((sid:string)=>{if(!howTo||!p)return;const s=howTo.steps.find(x=>x.id===sid);if(!s?.check)return {ok:false,detail:'Nothing to check — mark it done when finished.'};
  let r;try{r=s.check(board);}catch(e){r={ok:false,detail:(e as Error).message};}setP(r.ok?markStep(p,sid):failCheck(p,sid,hintAfter));return r;},[howTo,p,board,hintAfter]);
 return {mode,setMode,steps,progress:p,current:cur,
  /** The live target for a step (for highlight.ts). */target:(s:GuideStep):GuideTarget|undefined=>targetOf(s,board),
  doIt,check,mark:(sid:string,on=true)=>p&&setP(markStep(p,sid,on)),
  doRest:()=>{if(!howTo||!p)return;const r=assistRest(howTo,p,board);setP(r.progress);if(r.board!==board)o.onBoard(r.board,restMessage(howTo.steps.filter(x=>!r.progress.done.has(x.id)&&x.realGear).length,undefined,howTo.steps.some(x=>!r.progress.done.has(x.id)&&x.onDemand&&x.requiresCheck)));},
  /** Career scoring for recordLevel (hands-on = total − assisted; pre-done steps excluded; verified = verify checks pass). */careerScore:()=>howTo&&p?careerScore(howTo,p,board):undefined,
  /** v38 (UX): replace progress after the panel applied steps itself (chunked "Do the rest" on big guides). */setProgress:(pr:GuideProgress)=>setP(pr),
  hintLevel:(sid:string)=>p?.hint[sid]??0,
  /** Ask for the next hint level manually (nudge → hint → answer). Functional update: a reveal fired in the same
      tick (Walk-me-through) is never clobbered back to a nudge. */moreHint:(sid:string)=>setP(cur=>cur?{...cur,hint:{...cur.hint,[sid]:Math.min(3,(cur.hint[sid]??0)+1) as 0|1|2|3}}:cur),
  /** Walk-me-through: reveal the step's answer at once (what to type / click). Like "Show the answer" it changes
      no progress, so the learner still does the step themselves and keeps full credit. */reveal:(sid:string)=>setP(cur=>cur?{...cur,hint:{...cur.hint,[sid]:3 as 0|1|2|3}}:cur),
  credit:howTo&&p?credit(howTo,p):undefined,
  /** Start fresh on the current board (call when a build starts, so an earlier attempt's progress is not reused). */
  reset:()=>{if(!howTo)return;clearGuideSession(id);setMode(howTo.mode);setP(initProgress(howTo,board));}};
}

/** v41: what "Do the rest for me" leaves behind — the "On real gear" steps are read, not simulated, so say so instead of
    looking unfinished. */
export function restMessage(realGear:number,built?:number,checkRemaining=false):string{
 const head=built!==undefined?`Built the rest for you: ${built} step${built===1?'':'s'}.`:'Built the rest for you.';
 if(checkRemaining)return `${head} Select Check to verify the result.`;
 return realGear?`${head} All simulated steps done · ${realGear} “On real gear” step${realGear===1?'':'s'} left to read — they can’t be simulated, so tick them once you’ve read them.`:`${head} Every step is done.`;
}
