import {portDisplayName} from '../portNames';
import type {Board} from '../board';

export const UI_KEY='network-atlas-ui-v1';
export type UiMemory={at:number;device?:string;port?:string;tab?:'physical'|'config'|'desktop'|'cli';view?:string;lastAction?:string};
export const loadUi=():UiMemory|null=>{try{const v=JSON.parse(localStorage.getItem(UI_KEY)||'null');return v&&typeof v.at==='number'?v:null;}catch{return null;}};
export const saveUi=(m:UiMemory)=>{try{localStorage.setItem(UI_KEY,JSON.stringify(m));}catch{/* full */}};
const ago=(t:number)=>{const s=Math.max(1,Math.round((Date.now()-t)/1000));return s<90?'a moment ago':s<3600?`${Math.round(s/60)} minutes ago`:s<86400*2?`${Math.round(s/3600)} hours ago`:`${Math.round(s/86400)} days ago`;};

/** Welcome back: pick up exactly where you left off — the device and tab you were on, your exercise, and the best next step. */
export function WelcomeBack({board,mem,exercise,next,onResume,onExercise,onNext,onDismiss}:{board:Board;mem:UiMemory;exercise?:{title:string;done:number;total:number};next?:{title:string;why:string};onResume:()=>void;onExercise:()=>void;onNext:()=>void;onDismiss:()=>void}){
 const dev=board.devices.find(d=>d.id===mem.device);
 return <section className="welcome-back" role="dialog" aria-label="Welcome back" tabIndex={-1} ref={el=>el?.focus()} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();onDismiss();}}}>
  <header><strong>Welcome back</strong><span className="fine">last here {ago(mem.at)}</span><button onClick={onDismiss} aria-label="Dismiss welcome back">×</button></header>
  <div className="wb-actions">
   {dev&&<button className="primary" onClick={onResume}><b>Continue on {dev.name}</b><small>{mem.tab==='cli'?'CLI':mem.tab==='config'?'Config tab':mem.tab==='desktop'?'Desktop':'Physical view'}{mem.port?` · ${portDisplayName(dev,mem.port)}`:''}{mem.lastAction&&!/^(Undid|Redid|Went back)/.test(mem.lastAction)?` · last: ${mem.lastAction.length>60?mem.lastAction.slice(0,60).replace(/\s+\S*$/,'')+'…':mem.lastAction}`:''}</small></button>}
   {exercise&&<button onClick={onExercise}><b>Resume “{exercise.title}”</b><small>{exercise.done} of {exercise.total} steps done</small></button>}
   {next&&<button onClick={onNext}><b>Suggested next: {next.title}</b><small>{next.why}</small></button>}
  </div>
  <p className="fine">Your workspace and exercise progress are saved in this browser automatically; undo history lasts until you close the tab.</p>
 </section>;
}
