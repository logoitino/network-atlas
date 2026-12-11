import {DAY_ONE,LADDER,ladderDone,nextOnLadder,type LearnProgress,type LadderItem,type GuideCompletion} from '../learn/dayOne';
import {whyFor,type WhyTopic} from '../learn/why';
import type {LearnerLevel} from '../learn/levels';
import {FidelityBadge} from './FidelityBadge';
import type {Device} from '../board';
import './learn-v40.css';

/** v40 learning path: the Day-one lessons and the ladder (Day one → Home → … → Expert), with the recommended next item. */
export function LearnPath({progress,onOpen,onDrills,onCcna,onClose}:{progress:LearnProgress;onOpen:(item:LadderItem)=>void;onDrills?:()=>void;onCcna?:()=>void;onClose?:()=>void}){
 const done=ladderDone(progress),next=nextOnLadder(progress);
 return <section className="lpath" aria-label="Learning path">
  <header><h3>Your learning path</h3><p className="fine">From your first cable to advanced network design and operations.</p>{onClose&&<button className="plab-close" onClick={onClose} aria-label="Close learning path">×</button>}</header>
  {next?<article className="lpath-next"><strong>Recommended next</strong><p className="fine">{next.stage.title} · {next.done} of {next.total} activities complete</p><div className="g-actions"><button className="primary" onClick={()=>onOpen(next.item)}>Next: {next.item.title} ▸</button>{onDrills&&<button type="button" onClick={onDrills}>Skill drills ↻</button>}{onCcna&&<button type="button" onClick={onCcna}>CCNA study plan</button>}</div></article>:<p className="fine" role="status">Recommended path complete. Reopen any activity to practice again.{onDrills&&<> <button type="button" onClick={onDrills}>Open skill drills ↻</button></>}{onCcna&&<> <button type="button" onClick={onCcna}>CCNA study plan</button></>}</p>}
  <nav aria-label="Learning chapters"><ol className="lpath-stages">{LADDER.map((st,idx)=>{const n=st.items.filter(i=>done.has(i.id)).length,current=next?.stage.id===st.id,following=LADDER[idx+1];return <li key={st.id} className={current?'is-current':n===st.items.length?'is-done':''}>
   <details open={current}><summary><strong>{st.title}</strong> <small>{n} of {st.items.length} complete</small></summary><p className="fine">{st.blurb}</p>
    <p className="lpath-proof"><strong>What you’ll prove</strong><br/>{st.proof}</p>
    <ul aria-label={`${st.title} checklist`}>{st.items.map(i=>{const complete=done.has(i.id);return <li key={i.id}><button type="button" className={complete?'is-done':''} aria-current={next?.item.id===i.id?'step':undefined} onClick={()=>onOpen(i)}>{complete?<><span aria-hidden="true">✓ </span><span className="lpath-sr">Complete: </span></>:null}{i.title}</button></li>;})}</ul>
    {following&&<p className="fine lpath-after">After {st.title}: {following.title}</p>}</details></li>;})}</ol></nav>
  <p className="fine">Day one has {DAY_ONE.length} short lessons. Follow the recommended order or open any chapter. Progress here is simulator practice, not certification or practical sign-off.</p>
 </section>;
}
/** "Why?" chips (guide step card, port card, inspector): tap one to read why and what happens if you don't. */
export function WhyChips({items,level='beginner',device}:{items:({topic:WhyTopic}|WhyTopic)[];level?:LearnerLevel;/** render commands in this device's syntax */device?:Device}){
 // entries already rendered for a level/device (stepWhy, whyForPort) are shown as they are; bare topics are rendered here
 const list=items.map(x=>typeof x==='string'?whyFor(x,level,device):'why' in x&&(x as {level?:string}).level===level?x as ReturnType<typeof whyFor>:whyFor(x.topic,level,device)).filter((x):x is NonNullable<typeof x>=>!!x);
 if(!list.length)return null;
 return <div className="why-chips">{list.map(w=><details key={`${w.topic}-${w.level}`} className={`why-chip why-${w.kind} why-${w.level}`}><summary><b>Why? {w.title.replace(/^Why /,'')}</b> <span className="why-teaser">{w.teaser}</span> <small className="why-depth">{w.level==='beginner'?'Beginner':w.level==='intermediate'?'Intermediate':'Expert'}</small></summary><p>{w.why}</p><p className="why-if"><strong>If you didn't:</strong> {w.whatIf}</p>{w.cite&&<p className="why-fid"><FidelityBadge cites={w.cite} compact/></p>}</details>)}</div>;
}

/** The win moment at the end of a guide (inside the guide panel): what you achieved, a small celebration (none with
    reduced motion), "Next lesson ▸" and "Back to path". */
export function GuideCompleteCard({card,onNext,onRepeat,onBack}:{card:GuideCompletion;onNext?:(item:LadderItem)=>void;onRepeat?:()=>void;onBack?:()=>void}){
 return <article className="g-complete" role="status" aria-live="polite">
  <div className="g-confetti" aria-hidden="true">{Array.from({length:14},(_,i)=><i key={i} style={{['--i' as string]:i}}/>)}</div>
  <div className="g-badge" aria-hidden="true">✓</div>
  <h3>{card.title}</h3><p className="g-win">{card.win}</p>
  {card.achieved.length>0&&<details><summary>What you did ({card.achieved.length})</summary><ul>{card.achieved.map(a=><li key={a}>{a}</li>)}</ul></details>}
  <div className="g-actions">{card.next&&onNext&&<button className="primary" autoFocus onClick={()=>onNext(card.next!.item)}>{card.next.label}</button>}{onRepeat&&<button type="button" onClick={onRepeat}>Practice again ↻</button>}{onBack&&<button onClick={onBack}>{card.back}</button>}</div>
 </article>;
}
