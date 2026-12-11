/* Ask Network Atlas & CCNA 200-301 Coach — answers natural-language networking questions across 12 core topics
   (BGP, alternatives, Home & Branch/Campus/DC device-benefit builds, STP/LACP, HSRP, DHCP/NAT, IPv6, ACLs, Fiber/PoE/DC)
   plus a 6-domain CCNA study plan with persistent readiness tracking and a 10-question cross-domain Mock Quiz. */
import {useEffect,useMemo,useState} from 'react';
import {
 STARTER_QUESTIONS,
 answerQuestion,
 type BuildTierId,
 type CoachAction,
} from '../learn/askCoach';
import {
 CCNA_DOMAINS,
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
} from '../learn/ccna';
import {loadPopQuizEnabled,savePopQuizEnabled} from '../learn/popQuiz';
import {withViewTransition} from '../motion/viewTransition';
import './learn-v40.css';

export function AskCoach({
 initialTab='ask',
 initialQuery='',
 onAction,
 onOpenCcnaLab,
 onClose,
}:{
 initialTab?:'ask'|'ccna';
 initialQuery?:string;
 onAction:(action:CoachAction)=>void;
 onOpenCcnaLab:(lab:CcnaLabItem)=>void;
 onClose?:()=>void;
}){
 const [tab,setTab]=useState<'ask'|'ccna'>(initialTab);
 const [query,setQuery]=useState(initialQuery);
 const [submitted,setSubmitted]=useState(initialQuery||STARTER_QUESTIONS[0]);
 const [buildTier,setBuildTier]=useState<BuildTierId>('prosumer-home');
 const [ccnaDom,setCcnaDom]=useState<CcnaDomainId>('fundamentals');
 const [ccnaQIdx,setCcnaQIdx]=useState(0);
 const [ccnaPicked,setCcnaPicked]=useState<number|undefined>(undefined);
 const [ccnaRevealed,setCcnaRevealed]=useState(false);
 const [ccnaProg,setCcnaProg]=useState<CcnaProgress>(()=>loadCcnaProgress());
 const [mock,setMock]=useState<{qs:CcnaQuestion[];idx:number;picked?:number;revealed:boolean;score:number;missed:CcnaDomainId[];done:boolean}|null>(null);
 const [mockSeed,setMockSeed]=useState(1);
 const [popOn,setPopOn]=useState<boolean>(()=>loadPopQuizEnabled());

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
  if(id===ccnaDom&&!mock)return;
  withViewTransition(()=>{setMock(null);setCcnaDom(id);setCcnaQIdx(0);setCcnaPicked(undefined);setCcnaRevealed(false);},{kind:'screen'});
 };

 const saveCcna=(qId:string,ok:boolean)=>{
  const next=recordCcnaAnswer(ccnaProg,qId,ok);
  setCcnaProg(next);
  saveCcnaProgress(next);
 };

 const nextCcnaQ=()=>{
  withViewTransition(()=>{setCcnaQIdx(i=>(i+1)%domQuestions.length);setCcnaPicked(undefined);setCcnaRevealed(false);},{kind:'screen'});
 };

 const startMock=()=>{
  const seed=mockSeed+1;
  setMockSeed(seed);
  withViewTransition(()=>{setMock({qs:buildCcnaMock(10,seed),idx:0,picked:undefined,revealed:false,score:0,missed:[],done:false});},{kind:'screen'});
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
   <form className="coach-search" onSubmit={e=>{e.preventDefault();ask(query);}}>
    <input type="search" aria-label="Ask a networking question" placeholder="Ask: What is BGP? Build a home or campus network? STP, HSRP, IPv6, ACLs, Fiber, CCNA…" value={query} onChange={e=>setQuery(e.target.value)}/>
    <button type="submit" className="primary">Ask</button>
   </form>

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
     <strong>CCNA 200-301 Readiness:</strong> {readiness.answered}/{readiness.total} questions checked{readiness.answered>0?` · ${readiness.accuracy}% accuracy`:''} <small>(simulator practice, not official Cisco exam)</small>
     <progress max={readiness.total} value={readiness.answered} aria-label="CCNA question progress"/>
    </div>
    <div className="drill-meta-right">
     <label className="coach-pop-toggle"><input type="checkbox" checked={popOn} onChange={e=>togglePop(e.target.checked)}/><span>Pop quizzes in labs</span></label>
     <button type="button" className={mock?'':'primary'} onClick={startMock}>{mock?'Restart 10-Q Mock':'Take 10-Q CCNA Mock'}</button>
    </div>
   </div>

   <nav className="drill-decks" aria-label="CCNA exam domains">
    {CCNA_DOMAINS.map(d=>{
     const st=ccnaDomainStats(ccnaProg,d.id);
     return <button key={d.id} type="button" className={`drill-deck-btn${!mock&&d.id===domain.id?' is-on':''}${st.answered===st.total&&st.accuracy>=75?' is-mastered':''}`} aria-pressed={!mock&&d.id===domain.id} onClick={()=>pickDomain(d.id)}>
      <span className="drill-layer">{d.weightPct}%</span>
      <span>{d.number}. {d.title}</span>
      {st.answered>0&&<small>{st.correct}/{st.total}</small>}
     </button>;
    })}
   </nav>

   {mock?(()=>{
    if(mock.done){
     const weak=[...new Set(mock.missed)];
     return <article className="coach-card" aria-label="CCNA Mock Quiz results">
      <h4>CCNA 10-Question Mock Complete — {mock.score} / {mock.qs.length} ({Math.round((mock.score/mock.qs.length)*100)}%)</h4>
      <p className="fine">{weak.length?'Focus your next hands-on labs on the domains you missed below:':'Clean sweep across all 6 CCNA domains! Try another fresh shuffle or jump into live labs.'}</p>
      {weak.length>0&&<div className="coach-starters">{weak.map(did=>{const dm=CCNA_DOMAINS.find(x=>x.id===did)!;return <button key={did} type="button" className="drill-deck-btn" onClick={()=>pickDomain(did)}>Review Domain {dm.number}: {dm.title} ▸</button>;})}</div>}
      <div className="g-actions"><button type="button" className="primary" onClick={startMock}>New 10-Q Mock ↻</button><button type="button" onClick={()=>withViewTransition(()=>setMock(null),{kind:'screen'})}>Back to 6-Domain Plan</button></div>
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
   })():<article className="coach-card" key={domain.id}>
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
