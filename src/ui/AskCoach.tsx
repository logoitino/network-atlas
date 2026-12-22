/* Ask Network Atlas & CCNA 200-301 Coach — answers natural-language networking questions across 12 core topics
   (BGP, alternatives, Home & Branch/Campus/DC device-benefit builds, STP/LACP, HSRP, DHCP/NAT, IPv6, ACLs, Fiber/PoE/DC)
   plus a 6-domain CCNA study plan with persistent readiness tracking and a 10-question cross-domain Mock Quiz. */
import {useSessionField} from '../motion/useSessionField.ts';
import {useEffect,useMemo,useState} from 'react';
import {ALL_EXAM_ITEMS} from '../learn/examCenter.ts';
import {
 STARTER_QUESTIONS,
 answerQuestion,
 type BuildTierId,
 type CoachAction,
} from '../learn/askCoach.ts';
import {
 CCNA_DOMAINS,
 CCNA_QUESTIONS,
 buildCcnaMock,
 ccnaDomainStats,
 ccnaQuestionsForDomain,
 ccnaReadiness,
 loadCcnaProgress,
 recordCcnaAnswer,
 saveCcnaProgress,
 type CcnaDomainId,
 type CcnaLabItem,
 type CcnaProgress,
 type CcnaQuestion,
} from '../learn/ccna.ts';
import {
 CCNA_BOOTCAMP_MODULES,
 ADVANCED_BOOTCAMP_MODULES,
 bootcampSummary,
 flashcardStats,
 loadBootcampJourney,
 loadFlashcardProgress,
 pickNextFlashcards,
 rateFlashcard,
 saveBootcampJourney,
 saveFlashcardProgress,
 setBootcampDone,
 type BootcampJourney,
 type FlashcardProgress,
 type FlashcardRating,
} from '../learn/ccnaBootcamp.ts';
import {loadPopQuizEnabled,savePopQuizEnabled} from '../learn/popQuiz.ts';
import {withViewTransition} from '../motion/viewTransition.ts';
import {matchSearch} from '../search.ts';
import {SearchBar} from './SearchBar.tsx';
import './learn-v40.css';

export function AskCoach({
 initialTab='ask',
 initialQuery='',
 onAction,
 onOpenCcnaLab,
 onTabChange,
 onClose,
}:{
 initialTab?:'ask'|'ccna';
 initialQuery?:string;
 onAction:(action:CoachAction)=>void;
 onOpenCcnaLab:(lab:CcnaLabItem)=>void;
 onTabChange?:(tab:'ask'|'ccna')=>void;
 onClose?:()=>void;
}){
 const [tab,setTabRaw]=useState<'ask'|'ccna'>(initialTab);
 const setTab=(next:'ask'|'ccna')=>{setTabRaw(next);onTabChange?.(next);};
 const [query,setQuery]=useSessionField('coach.query',initialQuery);
 const [submitted,setSubmitted]=useSessionField('coach.submitted',initialQuery||STARTER_QUESTIONS[0]);
 const [buildTier,setBuildTier]=useSessionField<BuildTierId>('coach.tier','prosumer-home');
 const [ccnaMode,setCcnaMode]=useSessionField<'domains'|'journey'|'cards'>('ccna.mode','domains');
 const [ccnaDom,setCcnaDom]=useSessionField<CcnaDomainId>('ccna.domain','fundamentals');
 const [ccnaQIdx,setCcnaQIdx]=useSessionField('ccna.question',0);
 const [ccnaPicked,setCcnaPicked]=useSessionField<number|undefined>('ccna.pick',undefined);
 const [ccnaRevealed,setCcnaRevealed]=useSessionField('ccna.reveal',false);
 const [ccnaProg,setCcnaProg]=useSessionField<CcnaProgress>('ccna.progress',loadCcnaProgress);
 const [journey,setJourney]=useSessionField<BootcampJourney>('ccna.journey',loadBootcampJourney);
 const [lessonId,setLessonId]=useSessionField<string>('ccna.lesson',()=>bootcampSummary(journey).nextId);
 const [lessonQIdx,setLessonQIdx]=useSessionField('ccna.lessonIndex',0);
 const [lessonPicked,setLessonPicked]=useSessionField<number|undefined>('ccna.lessonPick',undefined);
 const [lessonRevealed,setLessonRevealed]=useSessionField('ccna.lessonReveal',false);
 const [cardDom,setCardDom]=useSessionField<CcnaDomainId|'all'>('ccna.cardDomain','all');
 const [cardProg,setCardProg]=useSessionField<FlashcardProgress>('ccna.cards',loadFlashcardProgress);
 const [cardIdx,setCardIdx]=useSessionField('ccna.cardIndex',0);
 const [cardFlipped,setCardFlipped]=useSessionField('ccna.flipped',false);
 const [mock,setMock]=useSessionField<{qs:CcnaQuestion[];idx:number;picked?:number;revealed:boolean;score:number;missed:CcnaDomainId[];done:boolean}|null>('ccna.mock',null);
 const [mockSeed,setMockSeed]=useSessionField('ccna.seed',1);
 const [popOn,setPopOn]=useState<boolean>(()=>loadPopQuizEnabled());
 const [ccnaSearch,setCcnaSearch]=useState('');

 useEffect(()=>{setTab(initialTab);},[initialTab]);
 useEffect(()=>{if(initialQuery){setQuery(initialQuery);setSubmitted(initialQuery);}},[initialQuery]);

 const answer=useMemo(()=>answerQuestion(submitted),[submitted]);
 const selectedTier=useMemo(()=>{
  if(!answer.deviceOptions?.length)return undefined;
  return answer.deviceOptions.find(t=>t.id===buildTier)??answer.deviceOptions[1]??answer.deviceOptions[0];
 },[answer.deviceOptions,buildTier]);

 const domain=useMemo(()=>CCNA_DOMAINS.find(d=>d.id===ccnaDom)??CCNA_DOMAINS[0],[ccnaDom]);
 const domQuestions=useMemo(()=>ccnaQuestionsForDomain(domain.id),[domain.id]);
 const activeCcnaQ=domQuestions[ccnaQIdx%domQuestions.length];
 const readiness=useMemo(()=>ccnaReadiness(ccnaProg),[ccnaProg]);
 const jSum=useMemo(()=>bootcampSummary(journey),[journey]);
 const allBootcamp=useMemo(()=>[...CCNA_BOOTCAMP_MODULES,...ADVANCED_BOOTCAMP_MODULES],[]);
 const matchedModules=useMemo(()=>ccnaSearch.trim()?allBootcamp.filter(m=>matchSearch(ccnaSearch,`${m.days} ${m.title}`,`${m.keyFacts.join(' ')} ${m.labs.map(l=>l.label).join(' ')}`)>=0):allBootcamp,[ccnaSearch,allBootcamp]);
 const lessonPos=Math.max(0,allBootcamp.findIndex(m=>m.id===lessonId));
 const activeLesson=allBootcamp[lessonPos]??CCNA_BOOTCAMP_MODULES[0];
 const lessonQs=useMemo(()=>activeLesson.questionIds.map(id=>{const cq=CCNA_QUESTIONS.find(q=>q.id===id);if(cq)return cq;const ex=ALL_EXAM_ITEMS.find(q=>q.id===id);return ex&&ex.choices&&ex.answer!==undefined?{id:ex.id,domain:activeLesson.domain,topic:ex.topic,q:ex.q,choices:ex.choices,answer:ex.answer,explain:ex.explain,verifyCmd:ex.verifyCmd} as CcnaQuestion:undefined;}).filter((q):q is CcnaQuestion=>Boolean(q)),[activeLesson]);
 const activeLessonQ=lessonQs[lessonQIdx%Math.max(1,lessonQs.length)];
 const cardDeck=useMemo(()=>pickNextFlashcards(cardProg,cardDom==='all'?undefined:cardDom),[cardProg,cardDom]);
 const activeCard=cardDeck[cardIdx%Math.max(1,cardDeck.length)];
 const cStats=useMemo(()=>flashcardStats(cardProg,cardDom==='all'?undefined:cardDom),[cardProg,cardDom]);

 const switchTab=(next:'ask'|'ccna')=>{
  if(next===tab)return;
  withViewTransition(()=>setTab(next),{kind:'screen'});
 };

 const ask=(q:string)=>{
  const trimmed=q.trim();if(!trimmed)return;
  const resolved=answerQuestion(trimmed);
  withViewTransition(()=>{
   setQuery(trimmed);
   setSubmitted(trimmed);
   if(resolved.deviceOptions?.length)setBuildTier((resolved.deviceOptions[1]??resolved.deviceOptions[0]).id);
   if(resolved.id==='ccna')setTab('ccna');else setTab('ask');
  },{kind:'screen'});
 };

 const pickDomain=(id:CcnaDomainId)=>{
  if(id===ccnaDom&&!mock&&ccnaMode==='domains')return;
  withViewTransition(()=>{setMock(null);setCcnaMode('domains');setCcnaDom(id);setCcnaQIdx(0);setCcnaPicked(undefined);setCcnaRevealed(false);},{kind:'screen'});
 };

 const switchCcnaMode=(next:'domains'|'journey'|'cards')=>{
  withViewTransition(()=>{setMock(null);setCcnaMode(next);setCardFlipped(false);},{kind:'screen'});
 };

 const selectLesson=(id:string)=>{
  withViewTransition(()=>{setLessonId(id);setLessonQIdx(0);setLessonPicked(undefined);setLessonRevealed(false);},{kind:'screen'});
 };

 const completeAndNextLesson=()=>{
  const nextJ=setBootcampDone(journey,activeLesson.id,true);
  setJourney(nextJ);saveBootcampJourney(nextJ);
  const nextMod=allBootcamp[lessonPos+1];
  if(nextMod)selectLesson(nextMod.id);
 };

 const gradeCard=(rating:FlashcardRating)=>{
  if(!activeCard)return;
  const curPos=cardIdx%Math.max(1,cardDeck.length);
  const afterId=cardDeck[(curPos+1)%Math.max(1,cardDeck.length)]?.id;
  const next=rateFlashcard(cardProg,activeCard.id,rating);
  const nextDeck=pickNextFlashcards(next,cardDom==='all'?undefined:cardDom);
  const nextIdx=afterId?nextDeck.findIndex(c=>c.id===afterId):-1;
  setCardProg(next);saveFlashcardProgress(next);
  withViewTransition(()=>{setCardFlipped(false);setCardIdx(nextIdx>=0?nextIdx:0);},{kind:'screen'});
 };

 const saveCcna=(qId:string,ok:boolean)=>{
  const next=recordCcnaAnswer(ccnaProg,qId,ok);
  setCcnaProg(next);
  saveCcnaProgress(next);
 };

 const nextCcnaQ=()=>{
  withViewTransition(()=>{setCcnaQIdx(i=>(i+1)%domQuestions.length);setCcnaPicked(undefined);setCcnaRevealed(false);},{kind:'screen'});
 };

 const startMock=(count=10)=>{
  const seed=mockSeed+1;
  setMockSeed(seed);
  withViewTransition(()=>{setMock({qs:buildCcnaMock(count,seed),idx:0,picked:undefined,revealed:false,score:0,missed:[],done:false});},{kind:'screen'});
 };

 const answerMock=(choiceIdx:number)=>{
  if(!mock||mock.picked!==undefined||mock.revealed)return;
  const q=mock.qs[mock.idx],ok=choiceIdx===q.answer;
  saveCcna(q.id,ok);
  setMock({...mock,picked:choiceIdx,score:mock.score+(ok?1:0),missed:ok?mock.missed:[...mock.missed,q.domain]});
 };

 const revealMock=()=>{
  if(!mock||mock.picked!==undefined||mock.revealed)return;
  const q=mock.qs[mock.idx];
  saveCcna(q.id,false);
  setMock({...mock,revealed:true,missed:[...mock.missed,q.domain]});
 };

 const nextMock=()=>{
  if(!mock)return;
  withViewTransition(()=>{
   if(mock.idx+1>=mock.qs.length)setMock({...mock,done:true});
   else setMock({...mock,idx:mock.idx+1,picked:undefined,revealed:false});
  },{kind:'screen'});
 };

 const togglePop=(on:boolean)=>{setPopOn(on);savePopQuizEnabled(on);};

 return <section className="coach-panel" aria-label="Ask Network Atlas and CCNA coach">
  <header>
   <div>
    <h3>Ask Network Atlas · CCNA Coach</h3>
    <p className="fine">Ask about any protocol, compare alternatives, choose home or enterprise devices with benefits, or follow the CCNA practical + MCQ plan.</p>
   </div>
   {onClose&&<button type="button" className="plab-close" onClick={onClose} aria-label="Close coach">×</button>}
  </header>

  <nav className="coach-tabs" role="tablist" aria-label="Coach sections">
   <button type="button" role="tab" aria-selected={tab==='ask'} className={`drill-deck-btn${tab==='ask'?' is-on':''}`} onClick={()=>switchTab('ask')}>Ask &amp; Build Advisor</button>
   <button type="button" role="tab" aria-selected={tab==='ccna'} className={`drill-deck-btn${tab==='ccna'?' is-on':''}`} onClick={()=>switchTab('ccna')}>CCNA 200-301 Study Plan</button>
  </nav>

  {tab==='ask'&&<div className="coach-body">
   <div className="coach-search" role="search">
    <input type="search" aria-label="Ask a networking question" placeholder="Ask: What is BGP? Build a home or campus network? STP, HSRP, IPv6, ACLs, Fiber, CCNA…" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();ask(query);}}}/>
    <button type="button" className="primary" onClick={()=>ask(query)}>Ask</button>
   </div>

   <div className="coach-starters" aria-label="Example questions">
    {STARTER_QUESTIONS.map(sq=><button key={sq} type="button" className="drill-deck-btn" onClick={()=>ask(sq)}>{sq.length>62?sq.slice(0,61)+'…':sq}</button>)}
   </div>

   <article className="coach-card" key={answer.id}>
    <small className="coach-kicker">{answer.kicker}</small>
    <h4>{answer.title}</h4>

    <div className="coach-grid">
     <div><strong>What it is</strong><p>{answer.what}</p></div>
     <div><strong>Why a company / network needs it</strong><p>{answer.whyCompany}</p></div>
     <div><strong>When to use it (and when not to)</strong><p>{answer.whenNeeded}</p></div>
    </div>

    {answer.deviceOptions&&selectedTier&&<section className="coach-home-tiers" aria-label="Device options and benefits">
     <h5>Choose your devices — see what benefit you get</h5>
     <div className="coach-tier-tabs" role="radiogroup" aria-label="Device tiers">
      {answer.deviceOptions.map(t=><button key={t.id} type="button" role="radio" aria-checked={t.id===selectedTier.id} className={`drill-deck-btn${t.id===selectedTier.id?' is-on':''}`} onClick={()=>withViewTransition(()=>setBuildTier(t.id),{kind:'screen'})}>{t.title.split(' (')[0]}</button>)}
     </div>
     <div className="coach-tier-detail">
      <p><strong>{selectedTier.title}</strong> — {selectedTier.subtitle}</p>
      <p><strong>Devices included:</strong> {selectedTier.devices.join(' · ')}</p>
      <div className="coach-two">
       <div><strong>Why we chose these protocols</strong><ul>{selectedTier.protocols.map(pr=><li key={pr.name}><b>{pr.name}:</b> {pr.why}</li>)}</ul></div>
       <div><strong>Benefits if you choose these devices</strong><ul>{selectedTier.benefits.map(b=><li key={b}>✓ {b}</li>)}</ul></div>
      </div>
      <p className="fine"><strong>Honest trade-off:</strong> {selectedTier.tradeoff}</p>
      <div className="g-actions">
       <button type="button" className="primary" onClick={()=>onAction({label:'Build it for me on the map ▸',kind:'build-home',tier:selectedTier.id})}>Build {selectedTier.title.split(' (')[0]} on map ▸</button>
       <button type="button" onClick={()=>onAction({label:'Build unconfigured & guide me',kind:'build-home-guided',tier:selectedTier.id})}>Build unconfigured &amp; guide me step-by-step</button>
      </div>
     </div>
    </section>}

    {answer.compare&&<div className="plab-table-wrap">
     <h5>How it compares to alternatives</h5>
     <table className="plab-table">
      <thead><tr><th>Option</th>{answer.compare.cols.map(c=><th key={c}>{c}</th>)}</tr></thead>
      <tbody>{answer.compare.rows.map(row=><tr key={row.option} className={row.recommended?'is-rec':''}><th>{row.option}</th>{row.cells.map((c,i)=><td key={i}>{c}</td>)}</tr>)}</tbody>
     </table>
    </div>}

    <details open={!answer.deviceOptions} className="coach-steps"><summary><strong>Step-by-step setup ({answer.setupSteps.length} steps)</strong></summary>
     <ol>{answer.setupSteps.map(s=><li key={s.title}><b>{s.title}</b> — {s.detail}{s.cli&&<pre className="coach-cli">{s.cli}</pre>}</li>)}</ol>
    </details>

    {!answer.deviceOptions&&<div className="g-actions">
     {answer.actions.map(act=><button key={act.label} type="button" className={act.primary?'primary':undefined} onClick={()=>{if(act.kind==='open-ccna')switchTab('ccna');else onAction(act);}}>{act.label}</button>)}
    </div>}
   </article>
  </div>}

  {tab==='ccna'&&<div className="coach-body">
   <div className="drill-meta coach-readiness">
    <div className="coach-readiness-info">
     <strong>CCNA 200-301 Readiness:</strong> {readiness.answered}/{readiness.total} questions checked{readiness.answered>0?` · ${readiness.accuracy}% accuracy`:''} · {jSum.done}/{jSum.total} journey lessons <small>(simulator practice, not official Cisco exam)</small>
     <progress max={readiness.total} value={readiness.answered} aria-label="CCNA question progress"/>
    </div>
    <div className="drill-meta-right">
     <label className="coach-pop-toggle"><input type="checkbox" checked={popOn} onChange={e=>togglePop(e.target.checked)}/><span>Pop quizzes in labs</span></label>
     <button type="button" className={mock?'':'primary'} onClick={()=>startMock(10)}>{mock?'Restart 10-Q Mock':'Take 10-Q CCNA Mock'}</button>
     <button type="button" onClick={()=>startMock(25)} title="Balanced 25-question CCNA Mini Exam across all 6 domains">25-Q Mini Exam</button>
     <button type="button" onClick={()=>{location.hash='exams';}} title="Open the dedicated full-screen CCNA & CCNP Exam Center with Tips & Tricks Dissection Coach">Open Exam Center (CCNA &amp; CCNP) ▸</button>
    </div>
   </div>

   <div style={{marginBottom:8}}>
    <SearchBar value={ccnaSearch} onChange={v=>{setCcnaSearch(v);if(v.trim()&&ccnaMode!=='journey')switchCcnaMode('journey');}} ariaLabel="Search CCNA study plan lessons and labs" placeholder="Search 24 study-plan lessons & labs (OSPF, VLAN, STP, IPv6, ACL, NAT, IS-IS, EVPN)…" count={matchedModules.length} total={allBootcamp.length} compact onEnterFirst={()=>{if(matchedModules[0]){switchCcnaMode('journey');selectLesson(matchedModules[0].id);}}}/>
    {ccnaSearch.trim()&&matchedModules.length>0&&<div className="coach-starters" style={{marginTop:6}} aria-label="Matching study modules">
     {matchedModules.map(m=><button key={m.id} type="button" className={`drill-deck-btn${m.id===activeLesson.id?' is-on':''}`} onClick={()=>{switchCcnaMode('journey');selectLesson(m.id);}}>{m.days}: {m.title}</button>)}
    </div>}
   </div>

   <div className="coach-subtabs" role="tablist" aria-label="CCNA study mode">
    <button type="button" role="tab" aria-selected={!mock&&ccnaMode==='domains'} className={`drill-deck-btn${!mock&&ccnaMode==='domains'?' is-on':''}`} onClick={()=>switchCcnaMode('domains')}>By Domain (60 Qs)</button>
    <button type="button" role="tab" aria-selected={!mock&&ccnaMode==='journey'} className={`drill-deck-btn${!mock&&ccnaMode==='journey'?' is-on':''}`} onClick={()=>switchCcnaMode('journey')}>Day-by-Day Journey ({jSum.done}/{jSum.total})</button>
    <button type="button" role="tab" aria-selected={!mock&&ccnaMode==='cards'} className={`drill-deck-btn${!mock&&ccnaMode==='cards'?' is-on':''}`} onClick={()=>switchCcnaMode('cards')}>Anki Flashcards ({cStats.mastered}/{cStats.total})</button>
   </div>

   {!mock&&ccnaMode==='domains'&&<nav className="drill-decks" aria-label="CCNA exam domains">
    {CCNA_DOMAINS.map(d=>{
     const st=ccnaDomainStats(ccnaProg,d.id);
     return <button key={d.id} type="button" className={`drill-deck-btn${d.id===domain.id?' is-on':''}${st.answered===st.total&&st.accuracy>=75?' is-mastered':''}`} aria-pressed={d.id===domain.id} onClick={()=>pickDomain(d.id)}>
      <span className="drill-layer">{d.weightPct}%</span>
      <span>{d.number}. {d.title}</span>
      {st.answered>0&&<small>{st.correct}/{st.total}</small>}
     </button>;
    })}
   </nav>}

   {mock?(()=>{
    if(mock.done){
     const weak=[...new Set(mock.missed)];
     return <article className="coach-card" aria-label="CCNA Mock Quiz results">
      <h4>CCNA {mock.qs.length}-Question Mock Complete — {mock.score} / {mock.qs.length} ({Math.round((mock.score/mock.qs.length)*100)}%)</h4>
      <p className="fine">{weak.length?'Focus your next hands-on labs on the domains you missed below:':'Clean sweep across all 6 CCNA domains! Try another fresh shuffle or jump into live labs.'}</p>
      {weak.length>0&&<div className="coach-starters">{weak.map(did=>{const dm=CCNA_DOMAINS.find(x=>x.id===did)!;return <button key={did} type="button" className="drill-deck-btn" onClick={()=>pickDomain(did)}>Review Domain {dm.number}: {dm.title} ▸</button>;})}</div>}
      <div className="g-actions"><button type="button" className="primary" onClick={()=>startMock(mock.qs.length)}>New {mock.qs.length}-Q Mock ↻</button><button type="button" onClick={()=>withViewTransition(()=>setMock(null),{kind:'screen'})}>Back to CCNA Plan</button></div>
     </article>;
    }
    const mq=mock.qs[mock.idx],dm=CCNA_DOMAINS.find(x=>x.id===mq.domain)!,done=mock.picked!==undefined||mock.revealed;
    return <article className="coach-card" aria-label="CCNA Mock Quiz" key={mq.id}>
     <div className="drill-card-head"><strong>CCNA Mock · Domain {dm.number}: {dm.title}</strong><small>Question {mock.idx+1} of {mock.qs.length} · Score {mock.score}</small></div>
     <p className="drill-prompt">{mq.q}</p>
     <div className="drill-choices" role="group" aria-label="Mock quiz choices">
      {mq.choices.map((c,i)=>{const cls=!done?'':i===mq.answer?' ok':i===mock.picked?' bad':'';
       return <button key={c} type="button" className={`acad-choice${cls}`} disabled={done} onClick={()=>answerMock(i)}><span className="drill-letter">{String.fromCharCode(65+i)}</span> {c}</button>;})}
     </div>
     {done&&<div className={`drill-feedback ${mock.picked===mq.answer||mock.revealed?'ok':'bad'}`} role="status">
      <p className="drill-verdict">{mock.revealed?'Answer revealed:':mock.picked===mq.answer?'✓ Correct!':'✕ Not quite:'}</p>
      <p><strong>Answer ({String.fromCharCode(65+mq.answer)}):</strong> {mq.choices[mq.answer]}</p>
      <p><strong>Why:</strong> {mq.explain}</p>
      {mq.verifyCmd&&<p><strong>Verify:</strong> <code>{mq.verifyCmd}</code></p>}
     </div>}
     <div className="g-actions">
      {!done&&<button type="button" onClick={revealMock}>I don’t know — show me the answer</button>}
      {done&&<button type="button" className="primary" onClick={nextMock}>{mock.idx+1>=mock.qs.length?'Finish Mock & See Weak Domains ▸':'Next mock question ▸'}</button>}
      <button type="button" onClick={()=>withViewTransition(()=>setMock(null),{kind:'screen'})}>Exit mock</button>
     </div>
    </article>;
   })():ccnaMode==='journey'?<article className="coach-card" aria-label="CCNA Day-by-Day Bootcamp Journey" key={activeLesson.id}>
    <div className="coach-journey-bar">
     <div className="coach-readiness-info">
      <strong>{lessonPos<CCNA_BOOTCAMP_MODULES.length?`CCNA Journey: Lesson ${lessonPos+1} of ${CCNA_BOOTCAMP_MODULES.length}`:`Advanced Extension: Module ${lessonPos-CCNA_BOOTCAMP_MODULES.length+1} of ${ADVANCED_BOOTCAMP_MODULES.length}`}</strong> ({jSum.done} completed · {jSum.pct}%)
      <progress max={jSum.total} value={jSum.done} aria-label="CCNA journey progress"/>
     </div>
     {jSum.nextId!==activeLesson.id&&<button type="button" onClick={()=>selectLesson(jSum.nextId)}>Continue where I left off ▸</button>}
    </div>
    <nav className="coach-journey-steps" aria-label="CCNA 20 lessons roadmap">
     {CCNA_BOOTCAMP_MODULES.map((m,i)=>{const isDone=Boolean(journey[m.id]);const isCur=m.id===activeLesson.id;
      return <button key={m.id} type="button" className={`coach-jstep${isCur?' is-on':''}${isDone?' is-done':''}`} aria-current={isCur?'step':undefined} title={`${m.days}: ${m.title}`} onClick={()=>selectLesson(m.id)}>{isDone?'✓':i+1}</button>;})}
    </nav>
    <nav className="coach-journey-steps" aria-label="Advanced CCNP, Data Center and Service Provider extension">
     <small style={{alignSelf:'center',marginRight:6,opacity:0.8}}>Advanced (Days 64–75):</small>
     {ADVANCED_BOOTCAMP_MODULES.map((m,i)=>{const isDone=Boolean(journey[m.id]);const isCur=m.id===activeLesson.id;
      return <button key={m.id} type="button" className={`coach-jstep${isCur?' is-on':''}${isDone?' is-done':''}`} aria-current={isCur?'step':undefined} title={`${m.days}: ${m.title}`} onClick={()=>selectLesson(m.id)}>{isDone?'✓':`A${i+1}`}</button>;})}
    </nav>
    <div className="drill-card-head">
     <div><span className="coach-kicker">{activeLesson.days} · Domain {CCNA_DOMAINS.find(x=>x.id===activeLesson.domain)?.number}</span><h4>{lessonPos+1}. {activeLesson.title}</h4></div>
     <label className="coach-pop-toggle"><input type="checkbox" checked={Boolean(journey[activeLesson.id])} onChange={e=>{const n=setBootcampDone(journey,activeLesson.id,e.target.checked);setJourney(n);saveBootcampJourney(n);}}/><span>Completed</span></label>
    </div>
    <div className="coach-facts">
     <h5>Key exam takeaways</h5>
     <ul>{activeLesson.keyFacts.map(f=><li key={f}>{f}</li>)}</ul>
    </div>
    <div className="coach-ccna-split">
     <section aria-label="Lesson hands-on labs">
      <h5>1 · Hands-on practical lab{activeLesson.labs.length>1?'s':''}</h5>
      <ul className="coach-lab-list">{activeLesson.labs.map(l=><li key={`${l.kind}:${l.ref}`}><button type="button" onClick={()=>{if(!popOn)togglePop(true);onOpenCcnaLab(l);}}>{l.label} ▸</button></li>)}</ul>
     </section>
     {activeLessonQ&&<section className="coach-ccna-quiz" aria-label="Lesson exam check">
      <div className="drill-card-head"><h5>2 · Lesson exam check</h5><small>Q{(lessonQIdx%lessonQs.length)+1} of {lessonQs.length}</small></div>
      <p className="drill-prompt">{activeLessonQ.q}</p>
      <div className="drill-choices" role="group" aria-label="Lesson question choices">
       {activeLessonQ.choices.map((c,i)=>{const done=lessonPicked!==undefined||lessonRevealed;const cls=!done?'':i===activeLessonQ.answer?' ok':i===lessonPicked?' bad':'';
        return <button key={c} type="button" className={`acad-choice${cls}`} disabled={done} onClick={()=>{setLessonPicked(i);saveCcna(activeLessonQ.id,i===activeLessonQ.answer);}}><span className="drill-letter">{String.fromCharCode(65+i)}</span> {c}</button>;})}
      </div>
      {(lessonPicked!==undefined||lessonRevealed)&&<div className={`drill-feedback ${lessonPicked===activeLessonQ.answer||lessonRevealed?'ok':'bad'}`} role="status">
       <p className="drill-verdict">{lessonRevealed?'Answer revealed:':lessonPicked===activeLessonQ.answer?'✓ Correct!':'✕ Not quite:'}</p>
       <p><strong>Answer ({String.fromCharCode(65+activeLessonQ.answer)}):</strong> {activeLessonQ.choices[activeLessonQ.answer]}</p>
       <p><strong>Why:</strong> {activeLessonQ.explain}</p>
       {activeLessonQ.verifyCmd&&<p><strong>Verify:</strong> <code>{activeLessonQ.verifyCmd}</code></p>}
      </div>}
      <div className="g-actions">
       {lessonPicked===undefined&&!lessonRevealed&&<button type="button" onClick={()=>{setLessonRevealed(true);saveCcna(activeLessonQ.id,false);}}>I don’t know — show me the answer</button>}
       {lessonQs.length>1&&<button type="button" onClick={()=>withViewTransition(()=>{setLessonQIdx(i=>(i+1)%lessonQs.length);setLessonPicked(undefined);setLessonRevealed(false);},{kind:'screen'})}>Next lesson question ↻</button>}
      </div>
     </section>}
    </div>
    <div className="g-actions">
     <button type="button" disabled={lessonPos<=0} onClick={()=>selectLesson(allBootcamp[lessonPos-1].id)}>← Previous lesson</button>
     {lessonPos<allBootcamp.length-1
      ?<button type="button" className="primary" onClick={completeAndNextLesson}>Complete &amp; Next lesson ▸</button>
      :<button type="button" className="primary" onClick={()=>{completeAndNextLesson();startMock(25);}}>Finish Final Lesson &amp; Take 25-Q Exam ▸</button>}
    </div>
   </article>:ccnaMode==='cards'?<article className="coach-card" aria-label="CCNA Spaced-Repetition Flashcards">
    <div className="drill-card-head">
     <div><h4>CCNA Anki-Style Flashcards</h4><small>{cStats.mastered}/{cStats.total} mastered · {cStats.dueAgain} due again · Cards you miss resurface first</small></div>
     <select aria-label="Flashcard domain filter" value={cardDom} onChange={e=>{setCardDom(e.target.value as CcnaDomainId|'all');setCardIdx(0);setCardFlipped(false);}}>
      <option value="all">All 6 domains (48 cards)</option>
      {CCNA_DOMAINS.map(d=><option key={d.id} value={d.id}>D{d.number}: {d.title} (8 cards)</option>)}
     </select>
    </div>
    {activeCard&&<div className={`coach-flashcard${cardFlipped?' is-flipped':''}`}>
     <div className="coach-flash-head"><span className="coach-kicker">{activeCard.tag} · Domain {CCNA_DOMAINS.find(x=>x.id===activeCard.domain)?.number}</span><small>Card {(cardIdx%cardDeck.length)+1} of {cardDeck.length}{cardProg[activeCard.id]?` · Last: ${cardProg[activeCard.id].rating}`:''}</small></div>
     <p className="coach-flash-front">{activeCard.front}</p>
     {cardFlipped?<div className="coach-flash-back" role="status">
      <p>{activeCard.back}</p>
      {activeCard.cli&&<p><strong>CLI verify:</strong> <code>{activeCard.cli}</code></p>}
     </div>:<div className="g-actions"><button type="button" className="primary" onClick={()=>setCardFlipped(true)}>Show answer</button></div>}
     {cardFlipped&&<div className="g-actions">
      <button type="button" onClick={()=>gradeCard('again')}>Again (Review soon)</button>
      <button type="button" onClick={()=>gradeCard('good')}>Good</button>
      <button type="button" className="primary" onClick={()=>gradeCard('easy')}>Easy (Mastered) ✓</button>
     </div>}
    </div>}
   </article>:<article className="coach-card" key={domain.id}>
    <h4>Domain {domain.number}: {domain.title} ({domain.weightPct}% of exam)</h4>
    <p className="fine">{domain.focus}</p>

    <div className="coach-ccna-split">
     <section aria-label="Hands-on practical labs">
      <h5>1 · Practical labs (with live pop quizzes {popOn?'ON':'OFF'})</h5>
      <ul className="coach-lab-list">{domain.labs.map(l=><li key={`${l.kind}:${l.ref}`}><button type="button" onClick={()=>{if(!popOn)togglePop(true);onOpenCcnaLab(l);}}>{l.label} ▸</button></li>)}</ul>
     </section>

     <section className="coach-ccna-quiz" aria-label="CCNA multiple-choice practice">
      <div className="drill-card-head"><h5>2 · CCNA multiple-choice check</h5><small>Q{(ccnaQIdx%domQuestions.length)+1} of {domQuestions.length}</small></div>
      <p className="drill-prompt">{activeCcnaQ.q}</p>
      <div className="drill-choices" role="group" aria-label="CCNA choices">
       {activeCcnaQ.choices.map((c,i)=>{
        const done=ccnaPicked!==undefined||ccnaRevealed;
        const cls=!done?'':i===activeCcnaQ.answer?' ok':i===ccnaPicked?' bad':'';
        return <button key={c} type="button" className={`acad-choice${cls}`} disabled={done} onClick={()=>{setCcnaPicked(i);saveCcna(activeCcnaQ.id,i===activeCcnaQ.answer);}}>
         <span className="drill-letter">{String.fromCharCode(65+i)}</span> {c}
        </button>;
       })}
      </div>
      {(ccnaPicked!==undefined||ccnaRevealed)&&<div className={`drill-feedback ${ccnaPicked===activeCcnaQ.answer||ccnaRevealed?'ok':'bad'}`} role="status">
       <p className="drill-verdict">{ccnaRevealed?'Answer revealed — review why it works:':ccnaPicked===activeCcnaQ.answer?'✓ Correct!':'✕ Not quite — review the answer:'}</p>
       <p><strong>Answer ({String.fromCharCode(65+activeCcnaQ.answer)}):</strong> {activeCcnaQ.choices[activeCcnaQ.answer]}</p>
       <p><strong>Why:</strong> {activeCcnaQ.explain}</p>
       {activeCcnaQ.verifyCmd&&<p><strong>Verify:</strong> <code>{activeCcnaQ.verifyCmd}</code></p>}
      </div>}
      <div className="g-actions">
       {ccnaPicked===undefined&&!ccnaRevealed&&<button type="button" onClick={()=>{setCcnaRevealed(true);saveCcna(activeCcnaQ.id,false);}}>I don’t know — show me the answer</button>}
       <button type="button" className="primary" onClick={nextCcnaQ}>Next CCNA question ↻</button>
      </div>
     </section>
    </div>
   </article>}
  </div>}
 </section>;
}
