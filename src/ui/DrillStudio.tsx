/* Unlimited procedural Skill Drills UI — Apple-grade layout matching _consistency.py button/header tokens.
   Supports Adaptive Mixed Review (locked to current question while reading feedback), 4-vendor CLI syntax
   switching, keyboard shortcuts (1-4 / A-D, Enter), persistent per-deck rep counters, and "Practice this angle again". */
import {useEffect,useMemo,useState} from 'react';
import {
 DRILL_DECKS,
 DRILL_VENDORS,
 deckStats,
 generateDrill,
 loadDrillProgress,
 pickMixedDeck,
 recordDrillAttempt,
 saveDrillProgress,
 verifyForVendor,
 type DrillDeckId,
 type DrillLabLink,
 type DrillProgress,
 type DrillVendor,
} from '../learn/drills.ts';
import {useSessionField} from '../motion/useSessionField.ts';
import {withViewTransition} from '../motion/viewTransition.ts';
import {searchDrillDecks} from '../search.ts';
import {SearchBar} from './SearchBar.tsx';
import './learn-v40.css';

type Mode='mixed'|DrillDeckId;

export function DrillStudio({
 initialDeck,
 onOpenLab,
 onClose,
}:{
 initialDeck?:DrillDeckId;
 onOpenLab?:(lab:DrillLabLink)=>void;
 onClose?:()=>void;
}){
 const [progress,setProgress]=useSessionField<DrillProgress>('drill.progress',loadDrillProgress);
 const [mode,setMode]=useSessionField<Mode>('drill.mode',initialDeck??'mixed');
 const [mixedStep,setMixedStep]=useSessionField('drill.step',0);
 const [mixedDeck,setMixedDeck]=useSessionField<DrillDeckId>('drill.deck',()=>pickMixedDeck(progress,0));
 const [vendor,setVendor]=useSessionField<DrillVendor>('drill.vendor','cisco');
 const [rep,setRep]=useSessionField('drill.rep',()=>progress[initialDeck??pickMixedDeck(progress,0)]?.lastRep??0);
 const [picked,setPicked]=useSessionField<number|undefined>('drill.picked',undefined);
 const [deckQuery,setDeckQuery]=useState('');
 const shownDecks=useMemo(()=>searchDrillDecks(deckQuery),[deckQuery]);

 useEffect(()=>{
  if(initialDeck&&initialDeck!==mode){
   setMode(initialDeck);
   setRep(progress[initialDeck]?.lastRep??0);
   setPicked(undefined);
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[initialDeck]);

 // Lock activeDeckId to explicit state so answering a Mixed Review rep never swaps the question while reading feedback
 const activeDeckId:DrillDeckId=mode==='mixed'?mixedDeck:mode;
 const deck=useMemo(()=>DRILL_DECKS.find(d=>d.id===activeDeckId)??DRILL_DECKS[0],[activeDeckId]);
 const q=useMemo(()=>generateDrill(deck.id,rep),[deck.id,rep]);
 const stats=deckStats(progress,deck.id);
 const vendorCmd=verifyForVendor(deck.id,rep,vendor);
 const isPonRep=deck.id==='physical-dc'&&Math.abs(Math.floor(rep))%4===1;
 const masteredCount=DRILL_DECKS.filter(d=>deckStats(progress,d.id).mastery==='mastered').length;

 const chooseMode=(next:Mode)=>{
  if(next===mode)return;
  withViewTransition(()=>{
   setMode(next);
   setPicked(undefined);
   if(next==='mixed'){
    const target=pickMixedDeck(progress,mixedStep);
    setMixedDeck(target);
    setRep(progress[target]?.lastRep??0);
   }else{
    setRep(progress[next]?.lastRep??0);
   }
  },{kind:'screen'});
 };

 const pickChoice=(idx:number)=>{
  if(picked!==undefined)return;
  const ok=idx===q.answer;
  setPicked(idx);
  const next=recordDrillAttempt(progress,deck.id,ok,rep);
  setProgress(next);
  saveDrillProgress(next);
 };

 const nextRep=(sameAngle=false)=>{
  withViewTransition(()=>{
   setPicked(undefined);
   if(sameAngle){
    // +4 keeps the exact same procedural angle (rep % 4) while rolling fresh numbers/scenarios
    setRep(r=>r+4);
    return;
   }
   if(mode==='mixed'){
    const nextStep=mixedStep+1;
    setMixedStep(nextStep);
    const nextDeck=pickMixedDeck(progress,nextStep);
    setMixedDeck(nextDeck);
    setRep(nextDeck===activeDeckId?rep+1:(progress[nextDeck]?.lastRep??0));
   }else{
    setRep(r=>r+1);
   }
  },{kind:'screen'});
 };

 // Keyboard-first rapid repetition: 1-4 / A-D picks an answer; Enter / Space advances once answered (never hijacking focused action buttons or terminal)
 useEffect(()=>{
  const onKey=(e:KeyboardEvent)=>{
   const t=e.target as HTMLElement|null;
   if(t&&(t.tagName==='INPUT'||t.tagName==='TEXTAREA'||t.tagName==='SELECT'||t.isContentEditable||t.closest('.terminal,.xterm')))return;
   if(e.metaKey||e.ctrlKey||e.altKey)return;
   const k=e.key.toLowerCase();
   if(picked===undefined){
    const map:Record<string,number>={'1':0,'2':1,'3':2,'4':3,a:0,b:1,c:2,d:3};
    if(k in map){e.preventDefault();pickChoice(map[k]);}
   }else if(e.key==='Enter'||e.key===' '){
    if(t?.closest('.g-actions button,.plab-close,.drill-decks button:not(.is-on)'))return;
    e.preventDefault();nextRep(false);
   }
  };
  window.addEventListener('keydown',onKey);
  return()=>window.removeEventListener('keydown',onKey);
 });

 const masteryLabel=stats.mastery==='mastered'?'Mastered ✓':stats.mastery==='solid'?'Solid':stats.mastery==='practicing'?'Practicing':'New';

 return <section className="drill-studio" aria-label="Skill drills">
  <header>
   <div><h3>Skill drills · repetition</h3><p className="fine">Fresh procedural reps every click · {masteredCount}/{DRILL_DECKS.length} decks mastered · keys <kbd>1–4</kbd> &amp; <kbd>Enter</kbd></p></div>
   {onClose&&<button type="button" className="plab-close" onClick={onClose} aria-label="Close skill drills">×</button>}
  </header>

  <SearchBar value={deckQuery} onChange={setDeckQuery} ariaLabel="Search skill drill decks" placeholder="Filter drill topics (subnetting, VLAN, STP, OSPF, BGP, ACL, optics)…" count={shownDecks.length} total={DRILL_DECKS.length} compact onEnterFirst={()=>shownDecks[0]&&chooseMode(shownDecks[0].id)}/>
  <nav className="drill-decks" aria-label="Drill topics">
   {!deckQuery.trim()&&<button type="button" className={`drill-deck-btn${mode==='mixed'?' is-on':''}`} aria-pressed={mode==='mixed'} onClick={()=>chooseMode('mixed')}>
    <span className="drill-layer">ALL</span>
    <span>Mixed review (adaptive)</span>
   </button>}
   {shownDecks.map(d=>{
    const st=deckStats(progress,d.id);
    return <button key={d.id} type="button" className={`drill-deck-btn${mode===d.id?' is-on':''}${st.mastery==='mastered'?' is-mastered':''}`} aria-pressed={mode===d.id} onClick={()=>chooseMode(d.id)}>
     <span className="drill-layer">{d.layer}</span>
     <span>{d.title}</span>
     {st.attempts>0&&<small>{st.mastery==='mastered'?'✓':`${st.accuracy}%`}</small>}
    </button>;
   })}
  </nav>

  <div className="drill-meta" role="status" aria-live="polite">
   <span><strong>{deck.title}</strong> · {deck.summary}</span>
   <div className="drill-meta-right">
    <span className="drill-stats">{masteryLabel} · {stats.attempts} rep{stats.attempts===1?'':'s'}{stats.attempts>0?` · ${stats.accuracy}%`:''}{stats.streak>1?` · 🔥 ${stats.streak} streak`:''}</span>
    <select className="drill-vendor" aria-label="CLI vendor syntax" value={vendor} onChange={e=>setVendor(e.target.value as DrillVendor)}>
     {DRILL_VENDORS.map(v=><option key={v.id} value={v.id}>{v.label}</option>)}
    </select>
   </div>
  </div>

  <article className="drill-card" key={q.id}>
   <div className="drill-card-head"><span className="drill-angle">{mode==='mixed'?`${deck.layer} · ${deck.title} — `:''}{q.angle}</span><small>Rep #{rep+1}</small></div>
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
    <p><strong>Verify on real gear ({isPonRep?'PON OLT / Ciena SAOS':DRILL_VENDORS.find(v=>v.id===vendor)?.label}):</strong> <code>{vendorCmd}</code></p>
    <p><strong>Common field trap:</strong> {q.trap}</p>
   </div>}

   <div className="g-actions">
    <button type="button" className="primary" onClick={()=>nextRep(false)}>{picked===undefined?'Skip to fresh rep ↻':'Next rep ↻'}</button>
    {picked!==undefined&&picked!==q.answer&&<button type="button" onClick={()=>nextRep(true)}>Practice this angle again ↻</button>}
    {onOpenLab&&<button type="button" onClick={()=>onOpenLab(deck.lab)}>{deck.lab.label} ▸</button>}
   </div>
  </article>
 </section>;
}
