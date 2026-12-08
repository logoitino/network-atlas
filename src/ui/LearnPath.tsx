import {DAY_ONE,LADDER,ladderDone,nextOnLadder,type LearnProgress,type LadderItem} from '../learn/dayOne';
import {whyFor,type WhyTopic} from '../learn/why';
import type {LearnerLevel} from '../learn/levels';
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
export function WhyChips({items,level='beginner'}:{items:({topic:WhyTopic}|WhyTopic)[];level?:LearnerLevel}){
 const list=items.map(x=>typeof x==='string'?whyFor(x,level):whyFor(x.topic,level)).filter((x):x is NonNullable<typeof x>=>!!x);
 if(!list.length)return null;
 return <div className="why-chips">{list.map(w=><details key={w.topic} className={`why-chip why-${w.kind}`}><summary>Why? {w.title.replace(/^Why /,'')}</summary><p>{w.why}</p><p className="why-if"><strong>If you didn't:</strong> {w.whatIf}</p></details>)}</div>;
}
