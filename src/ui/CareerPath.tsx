import {useMemo,useState} from 'react';
import type {Board} from '../board';
import type {NetRuntime} from '../net/types';
import {CAREER_LEVELS,levelStatus,nextLevel,isUnlocked,type CareerLevel,type CareerLevelId,type CareerProgress} from '../learn/career';
import {EXERCISES} from '../exercises/index';
import './career-path.css';

type Props={board:Board;rt?:NetRuntime;progress:CareerProgress;
 /** Start (or resume) a level — the host wires this to the planner's unconfigured build, a preset or a World site. */
 onStartLevel:(levelId:CareerLevelId)=>void;
 /** Open a related target: 'exercise:<id>', 'skill:<id>', 'drill:<levelId>', 'quiz:<levelId>'. */
 onOpen:(target:string)=>void};

const exTitle=(id?:string)=>EXERCISES.find(e=>e.id===id)?.title;

/** Career path: a vertical journey from a home network to an AI pod, with the current level's live objectives. */
export function CareerPath({board,rt,progress,onStartLevel,onOpen}:Props){
 const current=nextLevel(progress);
 const [open,setOpen]=useState<CareerLevelId>(current?.id??CAREER_LEVELS[CAREER_LEVELS.length-1].id);
 const level=CAREER_LEVELS.find(l=>l.id===open)!;
 const status=useMemo(()=>levelStatus(board,rt,level),[board,rt,level]);
 const done=CAREER_LEVELS.filter(l=>progress.career?.levels?.[l.id]?.completedAt).length;
 return <section className="career" aria-label="Career path">
  <header className="career-head">
   <h4>Career path</h4>
   <p>From a living-room network to an AI pod — {done} of {CAREER_LEVELS.length} levels complete.</p>
  </header>
  <ol className="career-track">
   {CAREER_LEVELS.map(l=>{const r=progress.career?.levels?.[l.id],unlocked=isUnlocked(progress,l.id),complete=!!r?.completedAt,isCur=current?.id===l.id;
    const state=complete?'complete':isCur?'current':unlocked?'open':'locked';
    return <li key={l.id} className={`career-node ${state}${open===l.id?' selected':''}`}>
     <button className="career-node-btn" onClick={()=>setOpen(l.id)} aria-expanded={open===l.id} aria-label={`Level ${l.n}: ${l.title} (${state})`}>
      <span className="career-dot" aria-hidden="true">{complete?<svg viewBox="0 0 24 24"><path d={l.badge.icon}/></svg>:state==='locked'?<svg viewBox="0 0 24 24"><path d="M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z"/></svg>:l.n}</span>
      <span className="career-node-text"><strong>{l.title}</strong><small>{complete?`Badge: ${l.badge.name}`:l.role}</small></span>
     </button>
     {open===l.id&&<LevelCard level={l} status={status} unlocked={unlocked} complete={complete} handsOn={!!r?.handsOnBadge} onStart={()=>onStartLevel(l.id)} onOpen={onOpen}/>}
    </li>;})}
  </ol>
 </section>;
}

function LevelCard({level:l,status,unlocked,complete,handsOn,onStart,onOpen}:{level:CareerLevel;status:ReturnType<typeof levelStatus>;unlocked:boolean;complete:boolean;handsOn?:boolean;onStart:()=>void;onOpen:(t:string)=>void}){
 const pct=Math.round(status.done/status.total*100);
 return <div className="career-card">
  <p className="career-summary">{l.summary}</p>
  <div className="career-progress" role="progressbar" aria-valuemin={0} aria-valuemax={status.total} aria-valuenow={status.done} aria-label="Objectives met"><span style={{width:`${pct}%`}}/></div>
  <h5>Objectives <small>{status.done}/{status.total} · checked live on your board</small></h5>
  <ul className="career-objectives">
   {status.objectives.map(o=>{const def=l.objectives.find(x=>x.id===o.id);return <li key={o.id} className={o.ok?'ok':'todo'}>
    <span className="career-check" aria-hidden="true">{o.ok?'✓':'○'}</span>
    <div><strong>{o.label}</strong><small>{o.ok?o.detail:o.detail||def?.why}</small></div></li>;})}
  </ul>
  {l.concepts.length>0&&<><h5>Concepts unlocked</h5><div className="career-concepts">
   {l.concepts.map(c=><button key={c.label} onClick={()=>onOpen(c.exercise?`exercise:${c.exercise}`:`skill:${c.skill}`)} title={exTitle(c.exercise)??c.label}>{c.label}</button>)}
  </div></>}
  <div className="career-extras">
   <div className="career-drill"><strong>Failure drill · {l.drill.title}</strong><small>{l.drill.scenario}</small><button disabled={!unlocked} onClick={()=>onOpen(`drill:${l.id}`)}>Run drill</button></div>
   <div className="career-quiz"><strong>Quick quiz</strong><small>3 questions on {l.quiz.slice(0,3).join(', ')}.</small><button disabled={!unlocked} onClick={()=>onOpen(`quiz:${l.id}`)}>Take quiz</button></div>
   {l.handsOn&&<div className={`career-quiz career-handson${handsOn?' earned':''}`}><strong>{handsOn?'✓ ':''}{l.handsOn.badge.name}</strong><small>Optional badge: complete the walkthrough step by step on the board.</small><button disabled={!unlocked} onClick={()=>onOpen(`procedure:${l.handsOn!.procedure}`)}>{handsOn?'Replay walkthrough':'Start walkthrough'}</button></div>}
  </div>
  {complete?<p className="career-next"><strong>Next:</strong> {l.next}</p>:null}
  <div className="career-actions">
   <button className="primary" disabled={!unlocked} onClick={onStart}>{complete?'Replay level':status.done>0?'Continue level':'Start level'}</button>
   {!unlocked&&<small>Complete the previous level to unlock.</small>}
  </div>
 </div>;
}
export default CareerPath;
