import {useMemo,useState} from 'react';
import type {Board} from '../board';
import type {NetRuntime} from '../net/types';
import {CAREER_LEVELS,levelStatus,nextLevel,isUnlocked,levelLive,byYou,completionCard,type CompletionCard,type CareerLevel,type CareerLevelId,type CareerProgress} from '../learn/career.ts';
import {EXERCISES} from '../exercises/index.ts';
import {searchCareerLevels} from '../search.ts';
import {SearchBar} from './SearchBar.tsx';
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
 const [query,setQuery]=useState('');
 const visibleLevels=useMemo(()=>searchCareerLevels(query),[query]);
 const activeId=visibleLevels.some(l=>l.id===open)?open:(visibleLevels[0]?.id??open);
 const level=CAREER_LEVELS.find(l=>l.id===activeId)!;
 const status=useMemo(()=>levelStatus(board,rt,level),[board,rt,level]);
 const done=CAREER_LEVELS.filter(l=>progress.career?.levels?.[l.id]?.completedAt).length;
 return <section className="career" aria-label="Career path">
  <header className="career-head">
   <h4>Career path</h4>
   <p>From a living-room network to an AI pod — {done} of {CAREER_LEVELS.length} levels complete.</p>
   <SearchBar value={query} onChange={setQuery} ariaLabel="Search career path levels and concepts" placeholder="Search career levels, roles & concepts (Wi-Fi, VLAN, OSPF, BGP, Data Center, AI pod)…" count={visibleLevels.length} total={CAREER_LEVELS.length} compact onEnterFirst={()=>visibleLevels[0]&&setOpen(visibleLevels[0].id)}/>
  </header>
  <ol className="career-track">
   {visibleLevels.map(l=>{const r=progress.career?.levels?.[l.id],unlocked=isUnlocked(progress,l.id),complete=!!r?.completedAt,isCur=current?.id===l.id;
    const state=complete?'complete':isCur?'current':unlocked?'open':'locked';
    return <li key={l.id} className={`career-node ${state}${activeId===l.id?' selected':''}`}>
     <button className="career-node-btn" onClick={()=>setOpen(l.id)} aria-expanded={activeId===l.id} aria-label={`Level ${l.n}: ${l.title} (${state})`}>
      <span className="career-dot" aria-hidden="true">{complete?<svg viewBox="0 0 24 24"><path d={l.badge.icon}/></svg>:state==='locked'?<svg viewBox="0 0 24 24"><path d="M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z"/></svg>:l.n}</span>
      <span className="career-node-text"><strong>{l.title}</strong><small>{complete?(r?.badge?`Badge: ${l.badge.name}`:'Completed (guided)'):l.role}</small></span>
     </button>
     {activeId===l.id&&<LevelCard level={l} status={status} unlocked={unlocked} complete={complete} live={levelLive(progress,l.id)} badge={!!r?.badge} you={byYou(progress,l.id)} handsOn={!!r?.handsOnBadge} onStart={()=>onStartLevel(l.id)} onOpen={onOpen} nextId={CAREER_LEVELS.find(x=>x.n===l.n+1)?.id} onStartNext={onStartLevel}/>}
    </li>;})}
  </ol>
  {!visibleLevels.length&&<div className="atlas-search-empty"><span>No career levels match “{query}”.</span><button type="button" onClick={()=>setQuery('')}>Clear search</button></div>}
 </section>;
}

function LevelCard({level:l,status,unlocked,complete,live,badge,you,handsOn,onStart,onOpen,nextId,onStartNext}:{nextId?:CareerLevelId;onStartNext?:(id:CareerLevelId)=>void;level:CareerLevel;status:ReturnType<typeof levelStatus>;unlocked:boolean;complete:boolean;live:boolean;badge:boolean;you?:{done:number;total:number};handsOn?:boolean;onStart:()=>void;onOpen:(t:string)=>void}){
 // objectives are scored only on this level's own loaded build (A7/A8): otherwise show the goals
 const scored=live||complete,pct=scored?Math.round(status.done/status.total*100):0;
 return <div className="career-card">
  <div className="career-card-head"><span className="career-role">Role: {l.role}</span>
   <button className="primary" disabled={!unlocked} onClick={onStart}>{complete?'Replay level':live?'Continue level':'Start level'}</button></div>
  {!unlocked&&<small className="career-locked">Complete the previous level to unlock.</small>}
  <p className="career-summary">{l.summary}</p>
  {complete&&<p className="career-earned">{badge?`Badge earned: ${l.badge.name}`:`Completed with help — rebuild it hands-on to earn "${l.badge.name}".`}{you?` ${you.done} of ${you.total} steps done by you.`:''}</p>}
  <div className="career-progress" role="progressbar" aria-valuemin={0} aria-valuemax={status.total} aria-valuenow={status.done} aria-label="Objectives met"><span style={{width:`${pct}%`}}/></div>
  <h5>Objectives <small>{scored?`${status.done}/${status.total} · checked live on your board`:'Starts when you begin this level'}</small></h5>
  <ul className="career-objectives">
   {status.objectives.map(o=>{const def=l.objectives.find(x=>x.id===o.id),ok=scored&&o.ok;return <li key={o.id} className={ok?'ok':'todo'}>
    <span className="career-check" aria-hidden="true">{ok?'✓':'○'}</span>
    <div><strong>{o.label}</strong><small>{!scored?def?.why:ok?o.detail:o.detail||def?.why}</small></div></li>;})}
  </ul>
  {l.concepts.length>0&&<><h5>Concepts unlocked</h5><div className="career-concepts">
   {l.concepts.map(c=><button key={c.label} onClick={()=>onOpen(c.exercise?`exercise:${c.exercise}`:`skill:${c.skill}`)} title={exTitle(c.exercise)??c.label}>{c.label}</button>)}
  </div></>}
  <div className="career-extras">
   <div className="career-drill"><strong>Failure drill · {l.drill.title}</strong><small>{l.drill.scenario}</small>{!scored&&<small className="career-after"><span aria-hidden="true">🔒 </span>Unlocks after you build this level</small>}<button disabled={!scored} title={scored?undefined:'Build the level first'} onClick={()=>onOpen(`drill:${l.id}`)}>Run drill</button></div>
   <div className="career-quiz"><strong>Quick quiz</strong><small>3 questions on {l.quiz.slice(0,3).join(', ')}.</small>{!scored&&<small className="career-after"><span aria-hidden="true">🔒 </span>Unlocks after you build this level</small>}<button disabled={!scored} title={scored?undefined:'Build the level first'} onClick={()=>onOpen(`quiz:${l.id}`)}>Take quiz</button></div>
   {l.handsOn&&<div className={`career-quiz career-handson${handsOn?' earned':''}`}><strong>{handsOn?'✓ ':''}{l.handsOn.badge.name}</strong><small>Optional badge: complete the walkthrough step by step on the board.</small><button disabled={!unlocked} onClick={()=>onOpen(`procedure:${l.handsOn!.procedure}`)}>{handsOn?'Replay walkthrough':'Start walkthrough'}</button></div>}
  </div>
  {complete&&nextId?<p className="career-next"><strong>Next:</strong> {l.next} <button className="primary" onClick={()=>onStartNext?.(nextId)}>Start {CAREER_LEVELS.find(x=>x.id===nextId)?.title}</button></p>:complete?<p className="career-next"><strong>Next:</strong> {l.next}</p>:null}
 </div>;
}
/** End-of-level card (LRN-2): what you did, badge or "rebuild hands-on", and a one-click start of the next level. */
export function LevelCompleteCard({card,onStartLevel,onClose}:{card:CompletionCard;onStartLevel:(id:CareerLevelId)=>void;onClose:()=>void}){
 return <section className="career-complete" role="dialog" aria-label={card.title}>
  <header>{card.badge&&<svg viewBox="0 0 24 24" aria-hidden="true"><path d={card.badge.icon}/></svg>}<h4>{card.title}</h4><button onClick={onClose} aria-label="Close">×</button></header>
  <p>{card.body}</p>
  <div className="career-actions">{card.next&&<button className="primary" onClick={()=>onStartLevel(card.next!.id)} title={card.next.why}>{card.next.label}</button>}
   {card.rebuild&&<button onClick={()=>onStartLevel(card.level)} title={card.rebuild.why}>{card.rebuild.label}</button>}</div>
 </section>;
}
export {completionCard};
export default CareerPath;
