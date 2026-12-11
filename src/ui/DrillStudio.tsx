/* Unlimited procedural Skill Drills UI — Apple-grade layout matching _consistency.py button/header tokens. */
import {useEffect,useMemo,useState} from 'react';
import {
 DRILL_DECKS,
 deckStats,
 generateDrill,
 loadDrillProgress,
 recordDrillAttempt,
 saveDrillProgress,
 type DrillDeckId,
 type DrillLabLink,
 type DrillProgress,
} from '../learn/drills';
import {withViewTransition} from '../motion/viewTransition';
import './learn-v40.css';

export function DrillStudio({
 initialDeck,
 onOpenLab,
 onClose,
}:{
 initialDeck?:DrillDeckId;
 onOpenLab?:(lab:DrillLabLink)=>void;
 onClose?:()=>void;
}){
 const [deckId,setDeckId]=useState<DrillDeckId>(()=>initialDeck??DRILL_DECKS[0].id);
 const [rep,setRep]=useState(0);
 const [picked,setPicked]=useState<number|undefined>(undefined);
 const [progress,setProgress]=useState<DrillProgress>(()=>loadDrillProgress());

 useEffect(()=>{if(initialDeck){setDeckId(initialDeck);setPicked(undefined);}},[initialDeck]);

 const deck=useMemo(()=>DRILL_DECKS.find(d=>d.id===deckId)??DRILL_DECKS[0],[deckId]);
 const q=useMemo(()=>generateDrill(deck.id,rep),[deck.id,rep]);
 const stats=deckStats(progress,deck.id);

 const chooseDeck=(id:DrillDeckId)=>{
  if(id===deckId)return;
  withViewTransition(()=>{setDeckId(id);setPicked(undefined);setRep(r=>r+1);},{kind:'screen'});
 };

 const pickChoice=(idx:number)=>{
  if(picked!==undefined)return;
  const ok=idx===q.answer;
  setPicked(idx);
  const next=recordDrillAttempt(progress,deck.id,ok);
  setProgress(next);
  saveDrillProgress(next);
 };

 const nextRep=()=>{
  withViewTransition(()=>{setRep(r=>r+1);setPicked(undefined);},{kind:'screen'});
 };

 const masteryLabel=stats.mastery==='mastered'?'Mastered ✓':stats.mastery==='solid'?'Solid':stats.mastery==='practicing'?'Practicing':'New';

 return <section className="drill-studio" aria-label="Skill drills">
  <header>
   <div><h3>Skill drills · repetition</h3><p className="fine">Fresh procedural reps every click — build speed across every layer and protocol.</p></div>
   {onClose&&<button type="button" className="plab-close" onClick={onClose} aria-label="Close skill drills">×</button>}
  </header>

  <nav className="drill-decks" aria-label="Drill topics">
   {DRILL_DECKS.map(d=>{
    const st=deckStats(progress,d.id);
    return <button key={d.id} type="button" className={`drill-deck-btn${d.id===deck.id?' is-on':''}${st.mastery==='mastered'?' is-mastered':''}`} aria-pressed={d.id===deck.id} onClick={()=>chooseDeck(d.id)}>
     <span className="drill-layer">{d.layer}</span>
     <span>{d.title}</span>
     {st.attempts>0&&<small>{st.mastery==='mastered'?'✓':`${st.accuracy}%`}</small>}
    </button>;
   })}
  </nav>

  <div className="drill-meta" role="status" aria-live="polite">
   <span><strong>{deck.title}</strong> · {deck.summary}</span>
   <span className="drill-stats">{masteryLabel} · {stats.attempts} rep{stats.attempts===1?'':'s'}{stats.attempts>0?` · ${stats.accuracy}%`:''}{stats.streak>1?` · 🔥 ${stats.streak} streak`:''}</span>
  </div>

  <article className="drill-card" key={q.id}>
   <div className="drill-card-head"><span className="drill-angle">{q.angle}</span><small>Rep #{rep+1}</small></div>
   <p className="drill-prompt">{q.prompt}</p>
   <div className="drill-choices" role="group" aria-label="Answer choices">
    {q.choices.map((c,i)=>{
     const cls=picked===undefined?'':i===q.answer?' ok':i===picked?' bad':'';
     return <button key={c} type="button" className={`acad-choice${cls}`} disabled={picked!==undefined} onClick={()=>pickChoice(i)}>
      <span className="drill-letter">{String.fromCharCode(65+i)}</span> {c}
     </button>;
    })}
   </div>

   {picked!==undefined&&<div className={`drill-feedback ${picked===q.answer?'ok':'bad'}`} role="status">
    <p className="drill-verdict">{picked===q.answer?'✓ Correct — locked in.':'✕ Not quite — here is the full angle:'}</p>
    <p><strong>Why:</strong> {q.why}</p>
    <p><strong>Verify on real gear:</strong> <code>{q.verifyCmd}</code></p>
    <p><strong>Common field trap:</strong> {q.trap}</p>
   </div>}

   <div className="g-actions">
    <button type="button" className="primary" onClick={nextRep}>{picked===undefined?'Skip to fresh rep ↻':'Next rep ↻'}</button>
    {onOpenLab&&<button type="button" onClick={()=>onOpenLab(deck.lab)}>{deck.lab.label} ▸</button>}
   </div>
  </article>
 </section>;
}
