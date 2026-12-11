/* Ask Network Atlas & CCNA 200-301 Coach — answers natural-language networking questions (BGP, alternatives,
   Home network builds with selectable device options & benefits, and a complete 6-domain CCNA study plan
   combining hands-on labs + multiple-choice questions with "Show me the answer"). */
import {useEffect,useMemo,useState} from 'react';
import {
 HOME_TIERS,
 STARTER_QUESTIONS,
 answerQuestion,
 type CoachAction,
 type HomeTierId,
} from '../learn/askCoach';
import {
 CCNA_DOMAINS,
 ccnaQuestionsForDomain,
 type CcnaDomainId,
 type CcnaLabItem,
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
 const [homeTier,setHomeTier]=useState<HomeTierId>('prosumer-home');
 const [ccnaDom,setCcnaDom]=useState<CcnaDomainId>('fundamentals');
 const [ccnaQIdx,setCcnaQIdx]=useState(0);
 const [ccnaPicked,setCcnaPicked]=useState<number|undefined>(undefined);
 const [ccnaRevealed,setCcnaRevealed]=useState(false);
 const [popOn,setPopOn]=useState<boolean>(()=>loadPopQuizEnabled());

 useEffect(()=>{setTab(initialTab);},[initialTab]);
 useEffect(()=>{if(initialQuery){setQuery(initialQuery);setSubmitted(initialQuery);}},[initialQuery]);

 const answer=useMemo(()=>answerQuestion(submitted),[submitted]);
 const selectedHome=useMemo(()=>HOME_TIERS.find(t=>t.id===homeTier)??HOME_TIERS[1],[homeTier]);
 const domain=useMemo(()=>CCNA_DOMAINS.find(d=>d.id===ccnaDom)??CCNA_DOMAINS[0],[ccnaDom]);
 const domQuestions=useMemo(()=>ccnaQuestionsForDomain(domain.id),[domain.id]);
 const activeCcnaQ=domQuestions[ccnaQIdx%domQuestions.length];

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
   if(resolved.id==='ccna')setTab('ccna');else setTab('ask');
  },{kind:'screen'});
 };

 const pickDomain=(id:CcnaDomainId)=>{
  if(id===ccnaDom)return;
  withViewTransition(()=>{setCcnaDom(id);setCcnaQIdx(0);setCcnaPicked(undefined);setCcnaRevealed(false);},{kind:'screen'});
 };

 const nextCcnaQ=()=>{
  withViewTransition(()=>{setCcnaQIdx(i=>(i+1)%domQuestions.length);setCcnaPicked(undefined);setCcnaRevealed(false);},{kind:'screen'});
 };

 const togglePop=(on:boolean)=>{setPopOn(on);savePopQuizEnabled(on);};

 return <section className="coach-panel" aria-label="Ask Network Atlas and CCNA coach">
  <header>
   <div>
    <h3>Ask Network Atlas · CCNA Coach</h3>
    <p className="fine">Ask about protocols, compare alternatives, choose home/enterprise devices with benefits, or follow the CCNA practical + MCQ plan.</p>
   </div>
   {onClose&&<button type="button" className="plab-close" onClick={onClose} aria-label="Close coach">×</button>}
  </header>

  <nav className="coach-tabs" role="tablist" aria-label="Coach sections">
   <button type="button" role="tab" aria-selected={tab==='ask'} className={`drill-deck-btn${tab==='ask'?' is-on':''}`} onClick={()=>switchTab('ask')}>Ask &amp; Build Advisor</button>
   <button type="button" role="tab" aria-selected={tab==='ccna'} className={`drill-deck-btn${tab==='ccna'?' is-on':''}`} onClick={()=>switchTab('ccna')}>CCNA 200-301 Study Plan</button>
  </nav>

  {tab==='ask'&&<div className="coach-body">
   <form className="coach-search" onSubmit={e=>{e.preventDefault();ask(query);}}>
    <input type="search" aria-label="Ask a networking question" placeholder="Ask: What is BGP? Build a home network? Study for CCNA?" value={query} onChange={e=>setQuery(e.target.value)}/>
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

    {answer.deviceOptions&&<section className="coach-home-tiers" aria-label="Home device options and benefits">
     <h5>Choose your devices — see what benefit you get</h5>
     <div className="coach-tier-tabs" role="radiogroup" aria-label="Home device tiers">
      {answer.deviceOptions.map(t=><button key={t.id} type="button" role="radio" aria-checked={t.id===homeTier} className={`drill-deck-btn${t.id===homeTier?' is-on':''}`} onClick={()=>withViewTransition(()=>setHomeTier(t.id),{kind:'screen'})}>{t.title.split(' (')[0]}</button>)}
     </div>
     <div className="coach-tier-detail">
      <p><strong>{selectedHome.title}</strong> — {selectedHome.subtitle}</p>
      <p><strong>Devices included:</strong> {selectedHome.devices.join(' · ')}</p>
      <div className="coach-two">
       <div><strong>Why we chose these protocols</strong><ul>{selectedHome.protocols.map(pr=><li key={pr.name}><b>{pr.name}:</b> {pr.why}</li>)}</ul></div>
       <div><strong>Benefits if you choose these devices</strong><ul>{selectedHome.benefits.map(b=><li key={b}>✓ {b}</li>)}</ul></div>
      </div>
      <p className="fine"><strong>Honest trade-off:</strong> {selectedHome.tradeoff}</p>
      <div className="g-actions">
       <button type="button" className="primary" onClick={()=>onAction({label:'Build it for me on the map ▸',kind:'build-home',tier:selectedHome.id})}>Build {selectedHome.title.split(' (')[0]} on map ▸</button>
       <button type="button" onClick={()=>onAction({label:'Build unconfigured & guide me',kind:'build-home-guided',tier:selectedHome.id})}>Build unconfigured &amp; guide me step-by-step</button>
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
   <div className="drill-meta">
    <span><strong>CCNA 200-301 Blueprint</strong> · 6 domains (100% coverage) · Simulator study plan (not official Cisco certification).</span>
    <label className="coach-pop-toggle"><input type="checkbox" checked={popOn} onChange={e=>togglePop(e.target.checked)}/><span>Pop quizzes during hands-on labs</span></label>
   </div>

   <nav className="drill-decks" aria-label="CCNA exam domains">
    {CCNA_DOMAINS.map(d=><button key={d.id} type="button" className={`drill-deck-btn${d.id===domain.id?' is-on':''}`} aria-pressed={d.id===domain.id} onClick={()=>pickDomain(d.id)}>
     <span className="drill-layer">{d.weightPct}%</span>
     <span>{d.number}. {d.title}</span>
    </button>)}
   </nav>

   <article className="coach-card" key={domain.id}>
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
        return <button key={c} type="button" className={`acad-choice${cls}`} disabled={done} onClick={()=>setCcnaPicked(i)}>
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
       {ccnaPicked===undefined&&!ccnaRevealed&&<button type="button" onClick={()=>setCcnaRevealed(true)}>I don’t know — show me the answer</button>}
       <button type="button" className="primary" onClick={nextCcnaQ}>Next CCNA question ↻</button>
      </div>
     </section>
    </div>
   </article>
  </div>}
 </section>;
}
