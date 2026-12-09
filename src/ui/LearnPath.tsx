import {DAY_ONE,LADDER,ladderDone,nextOnLadder,type LearnProgress,type LadderItem,type GuideCompletion} from '../learn/dayOne';
import {whyFor,type WhyTopic} from '../learn/why';
import type {LearnerLevel} from '../learn/levels';
import {FidelityBadge} from './FidelityBadge';
import type {Device} from '../board';
import './learn-v40.css';

/** v40 learning path: the Day-one lessons and the ladder (Day one → Home → … → Expert), with the recommended next item. */
export function LearnPath({progress,onOpen,onClose}:{progress:LearnProgress;onOpen:(item:LadderItem)=>void;onClose?:()=>void}){
 const done=ladderDone(progress),next=nextOnLadder(progress);
 return <section className="lpath" aria-label="Learning path">
  <header><h3>Your learning path</h3>{onClose&&<button className="plab-close" onClick={onClose} aria-label="Close learning path">×</button>}</header>
  {next&&<article className="lpath-next"><p className="fine">{next.done} of {next.total} done · {next.reason}</p><button className="primary" onClick={()=>onOpen(next.item)}>Next: {next.item.title} ▸</button></article>}
  <ol className="lpath-stages">{LADDER.map(st=>{const n=st.items.filter(i=>done.has(i.id)).length;return <li key={st.id} className={next?.stage.id===st.id?'is-current':n===st.items.length?'is-done':''}>
   <details open={next?.stage.id===st.id}><summary><strong>{st.title}</strong> <small>{n}/{st.items.length}</small></summary><p className="fine">{st.blurb}</p>
    <ul>{st.items.map(i=><li key={i.id}><button className={done.has(i.id)?'is-done':''} onClick={()=>onOpen(i)}>{done.has(i.id)?'✓ ':''}{i.title}</button></li>)}</ul></details></li>;})}</ol>
  <p className="fine">Day one has {DAY_ONE.length} short lessons — each ends with something working on your map.</p>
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
export function GuideCompleteCard({card,onNext,onBack}:{card:GuideCompletion;onNext?:(item:LadderItem)=>void;onBack?:()=>void}){
 return <article className="g-complete" role="status" aria-live="polite">
  <div className="g-confetti" aria-hidden="true">{Array.from({length:14},(_,i)=><i key={i} style={{['--i' as string]:i}}/>)}</div>
  <div className="g-badge" aria-hidden="true">✓</div>
  <h3>{card.title}</h3><p className="g-win">{card.win}</p>
  {card.achieved.length>0&&<details><summary>What you did ({card.achieved.length})</summary><ul>{card.achieved.map(a=><li key={a}>{a}</li>)}</ul></details>}
  <div className="g-actions">{card.next&&onNext&&<button className="primary" autoFocus onClick={()=>onNext(card.next!.item)}>{card.next.label}</button>}{onBack&&<button onClick={onBack}>{card.back}</button>}</div>
 </article>;
}
