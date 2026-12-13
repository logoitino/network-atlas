/* Full-screen Certification Exam Center workspace (#exams) for CCNA 200-301, CCNP ENCOR 350-401 & CCNP ENARSI 300-410.
   Supports Single Choice, Choose-Two Multi-Select, CLI Exhibits, Drag-and-Drop/Select Matching, toggleable 3-step
   "Tips & Tricks" Question Dissection Coach, Cisco No-Backtrack Timed Simulation, and 300–1000 Scaled Score Reports. */
import {useEffect,useMemo,useState} from 'react';
import {
 EXAM_STRATEGY_CARDS,
 EXAM_TRACKS,
 buildExamSession,
 examItemsForTrack,
 examTrackById,
 gradeExamItem,
 loadExamHistory,
 saveExamAttempt,
 scoreExam,
 type ExamAttemptRecord,
 type ExamItem,
 type ExamResponse,
 type ExamTrackId,
} from '../learn/examCenter';
import {consumeExamFocus,examItemsForTopics,type ExamFocusHandoff} from '../learn/examContext';
import type {CcnaLabItem} from '../learn/ccna';
import {withViewTransition} from '../motion/viewTransition';
import './exam-center.css';

const CIDR_REF:[string,string,string,string,string][]=[
 ['/24','255.255.255.0','0.0.0.255','256','254'],
 ['/25','255.255.255.128','0.0.0.127','128','126'],
 ['/26','255.255.255.192','0.0.0.63','64','62'],
 ['/27','255.255.255.224','0.0.0.31','32','30'],
 ['/28','255.255.255.240','0.0.0.15','16','14'],
 ['/29','255.255.255.248','0.0.0.7','8','6'],
 ['/30','255.255.255.252','0.0.0.3','4','2'],
];

type FormatFilter='all'|'exhibit'|'multi'|'match';
type ExamStage='lobby'|'active'|'report';

function fmtClock(sec:number):string{
 const s=Math.max(0,Math.floor(sec));
 const m=Math.floor(s/60),r=s%60;
 return `${String(m).padStart(2,'0')}:${String(r).padStart(2,'0')}`;
}

/** Deterministic shuffled right-hand options for a Drag-and-Drop / Matching item (rotated so order never trivially matches left[i]). */
function shuffledRights(item:ExamItem):string[]{
 const rs=(item.pairs??[]).map(p=>p.right);
 const out=[...rs].sort((a,b)=>b.localeCompare(a));
 if(out.length>1&&out.every((v,i)=>v===rs[i]))out.push(out.shift()!);
 return out;
}

export function ExamCenter({
 onOpenLab,
 onBack,
}:{
 onOpenLab:(lab:CcnaLabItem)=>void;
 onBack:()=>void;
}){
 const [trackId,setTrackId]=useState<ExamTrackId>('ccna-200-301');
 const [mode,setMode]=useState<'study'|'timed'>('study');
 const [noBacktrack,setNoBacktrack]=useState(false);
 const [count,setCount]=useState<number>(10);
 const [fmtFilter,setFmtFilter]=useState<FormatFilter>('all');
 const [tipsOn,setTipsOn]=useState(true);
 const [stage,setStage]=useState<ExamStage>('lobby');
 const [seed,setSeed]=useState(1);

 // Active exam state
 const [items,setItems]=useState<ExamItem[]>([]);
 const [idx,setIdx]=useState(0);
 const [responses,setResponses]=useState<Record<string,ExamResponse>>({});
 const [checked,setChecked]=useState<Record<string,boolean>>({});
 const [revealed,setRevealed]=useState<Record<string,boolean>>({});
 const [flagged,setFlagged]=useState<Record<string,boolean>>({});
 const [scratchOpen,setScratchOpen]=useState(false);
 const [scratchText,setScratchText]=useState('');
 const [focusBanner,setFocusBanner]=useState<ExamFocusHandoff|null>(null);
 const [dragRight,setDragRight]=useState<string|null>(null);
 const [secLeft,setSecLeft]=useState(0);
 const [history,setHistory]=useState<ExamAttemptRecord[]>(()=>loadExamHistory());

 // Consume any Builder -> Exam Center topic deep-link handoff cleanly on mount
 useEffect(()=>{
  const f=consumeExamFocus();
  if(!f||!f.topics.length)return;
  const focused=examItemsForTopics(f.topics,12);
  if(!focused.length)return;
  setFocusBanner(f);
  setMode('study');
  setNoBacktrack(false);
  setItems(focused);
  setIdx(0);
  setResponses({});
  setChecked({});
  setRevealed({});
  setFlagged({});
  setTipsOn(true);
  setStage('active');
 },[]);

 const track=useMemo(()=>examTrackById(trackId),[trackId]);
 const fullBank=useMemo(()=>examItemsForTrack(trackId),[trackId]);
 const filteredPool=useMemo(()=>{
  if(fmtFilter==='all')return fullBank;
  if(fmtFilter==='exhibit')return fullBank.filter(x=>Boolean(x.exhibit));
  return fullBank.filter(x=>x.format===fmtFilter);
 },[fullBank,fmtFilter]);

 // Countdown timer in Timed Exam Mode
 useEffect(()=>{
  if(stage!=='active'||mode!=='timed')return;
  if(secLeft<=0){finishExam();return;}
  const id=window.setInterval(()=>setSecLeft(s=>Math.max(0,s-1)),1000);
  return()=>window.clearInterval(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[stage,mode,secLeft<=0]);

 const startExam=()=>{
  const nextSeed=seed+1;
  setSeed(nextSeed);
  const want=Math.min(count,filteredPool.length);
  const session=fmtFilter==='all'
   ?buildExamSession(trackId,want,nextSeed)
   :filteredPool.slice(0,want);
  if(!session.length)return;
  withViewTransition(()=>{
   setFocusBanner(null);
   setItems(session);
   setIdx(0);
   setResponses({});
   setChecked({});
   setRevealed({});
   setFlagged({});
   setTipsOn(mode==='study');
   setSecLeft(Math.max(60,session.length*75));
   setStage('active');
  },{kind:'screen'});
 };

 const finishExam=()=>{
  const res=scoreExam(trackId,items,responses);
  // Save single-track attempts into Exam History (skip cross-track focused Builder drills so track history stays pure)
  if(!focusBanner){
   const rec:ExamAttemptRecord={
    id:`ex-${Date.now().toString(36)}`,
    track:trackId,
    mode,
    at:Date.now(),
    correct:res.correct,
    total:res.total,
    pct:res.pct,
    scaled:res.scaled,
    passed:res.passed,
   };
   setHistory(saveExamAttempt(rec));
  }
  withViewTransition(()=>setStage('report'),{kind:'screen'});
 };

 const active=items[idx];
 const activeResp=active?responses[active.id]:undefined;
 const isChecked=active?Boolean(checked[active.id]||revealed[active.id]):false;
 const isRight=active&&isChecked?gradeExamItem(active,activeResp)&&!revealed[active.id]:false;

 const setSingle=(choice:number)=>{
  if(!active||(mode==='study'&&isChecked))return;
  setResponses(r=>({...r,[active.id]:{format:'single',choice}}));
 };

 const toggleMulti=(choice:number)=>{
  if(!active||(mode==='study'&&isChecked))return;
  const need=active.pickCount??2;
  const prev=activeResp?.format==='multi'?activeResp.choices:[];
  const has=prev.includes(choice);
  let next=has?prev.filter(x=>x!==choice):[...prev,choice];
  if(next.length>need)next=next.slice(next.length-need);
  setResponses(r=>({...r,[active.id]:{format:'multi',choices:next}}));
 };

 const setMatchPair=(left:string,right:string)=>{
  if(!active||(mode==='study'&&isChecked))return;
  const prev=activeResp?.format==='match'?activeResp.mapping:{};
  setResponses(r=>({...r,[active.id]:{format:'match',mapping:{...prev,[left]:right}}}));
 };

 const hasAnswer=(item:ExamItem,resp:ExamResponse|undefined):boolean=>{
  if(!resp||resp.format!==item.format)return false;
  if(item.format==='single'&&resp.format==='single')return true;
  if(item.format==='multi'&&resp.format==='multi')return resp.choices.length===(item.pickCount??2);
  if(item.format==='match'&&resp.format==='match')return (item.pairs??[]).every(p=>Boolean(resp.mapping[p.left]));
  return false;
 };

 // Keyboard speed flow during an active exam: 1-4 / A-D picks choices, Enter checks/advances, T toggles Tips, R reveals, F flags
 useEffect(()=>{
  if(stage!=='active'||!active)return;
  const onKey=(e:KeyboardEvent)=>{
   if(e.metaKey||e.ctrlKey||e.altKey)return;
   const t=e.target as HTMLElement|null;
   if(t&&(t.tagName==='INPUT'||t.tagName==='TEXTAREA'||t.tagName==='SELECT'||t.isContentEditable))return;
   const k=e.key.toLowerCase();
   if(k==='t'){e.preventDefault();setTipsOn(v=>!v);return;}
   if(k==='f'){e.preventDefault();setFlagged(fl=>({...fl,[active.id]:!fl[active.id]}));return;}
   if(k==='r'&&mode==='study'&&!isChecked){
    e.preventDefault();
    setRevealed(r=>({...r,[active.id]:true}));
    setResponses(r=>{const n={...r};delete n[active.id];return n;});
    return;
   }
   const pickMap:Record<string,number>={'1':0,'2':1,'3':2,'4':3,a:0,b:1,c:2,d:3};
   if(k in pickMap&&(active.format==='single'||active.format==='multi')&&active.choices&&pickMap[k]<active.choices.length){
    e.preventDefault();
    if(active.format==='single')setSingle(pickMap[k]);else toggleMulti(pickMap[k]);
    return;
   }
   if(e.key==='Enter'){
    // Never hijack native Enter activation on focused buttons, links, summaries, or radio controls
    if(t?.closest('button,a,summary,[role="button"],[role="radio"]'))return;
    e.preventDefault();
    if(mode==='study'&&!isChecked&&hasAnswer(active,activeResp)){setChecked(c=>({...c,[active.id]:true}));return;}
    if(mode==='timed'&&noBacktrack&&!hasAnswer(active,activeResp))return;
    if(idx+1<items.length)withViewTransition(()=>setIdx(i=>i+1),{kind:'screen'});
    else finishExam();
   }
  };
  window.addEventListener('keydown',onKey);
  return()=>window.removeEventListener('keydown',onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[stage,active,activeResp,isChecked,idx,items.length,mode]);

 const report=useMemo(()=>stage==='report'?scoreExam(trackId,items,responses):null,[stage,trackId,items,responses]);

 return <main className="exam-center" aria-label="Certification Exam Center">
  <header className="exam-topbar">
   <div className="exam-brand">
    <span className="exam-kicker">CERTIFICATION EXAM CENTER</span>
    <h1>{focusBanner?`${focusBanner.deviceName?`${focusBanner.deviceName} · `:''}${focusBanner.label}`:track.title}</h1>
   </div>
   <div className="exam-top-actions">
    {stage==='active'&&<>
     {mode==='timed'&&<span className={`exam-clock${secLeft<120?' low':''}`} aria-live="polite">⏱ {fmtClock(secLeft)}</span>}
     <button type="button" aria-pressed={scratchOpen} onClick={()=>setScratchOpen(v=>!v)} title="Open subnetting, wildcard & scratchpad whiteboard">Scratchpad</button>
     <button type="button" className={tipsOn?'primary':undefined} aria-pressed={tipsOn} onClick={()=>setTipsOn(v=>!v)} title="Toggle 3-step Question Dissection Coach (T)">
      {tipsOn?'Tips & Tricks: ON':'Tips & Tricks: OFF'}
     </button>
     <button type="button" onClick={finishExam}>Finish &amp; Score</button>
    </>}
    {stage!=='lobby'&&<button type="button" onClick={()=>withViewTransition(()=>{setFocusBanner(null);setStage('lobby');},{kind:'screen'})}>Exam Lobby</button>}
    <button type="button" onClick={onBack}>{focusBanner?.deviceName?`← Back to ${focusBanner.deviceName}`:'← Network Builder'}</button>
   </div>
  </header>

  {stage==='lobby'&&<div className="exam-shell">
   <div className="exam-notice" role="note">
    <strong>Original Cisco-Format Exam Simulator:</strong> Covers all official blueprint domains, CLI exhibits, “Choose two” multi-select, Drag &amp; Drop matching, and timed no-backtrack pacing — with a toggleable <strong>Tips &amp; Tricks Question Dissection Coach</strong>. Original simulator practice (not copyrighted Cisco exam dumps or official Cisco certification).
   </div>

   <section className="exam-tracks" aria-label="Certification tracks">
    {EXAM_TRACKS.map(t=>{
     const n=examItemsForTrack(t.id).length;
     const on=t.id===trackId;
     return <button key={t.id} type="button" className={`exam-track-card${on?' is-on':''}`} aria-pressed={on} onClick={()=>{setTrackId(t.id);setFmtFilter('all');setCount(c=>Math.min(c,n));}}>
      <div className="exam-track-head"><span className="exam-badge">{t.level} · {t.code}</span><small>{n} items</small></div>
      <h2>{t.title}</h2>
      <p>{t.subtitle}</p>
      <div className="exam-dom-chips">{t.domains.map(d=><span key={d.id}>{d.number}. {d.title} ({d.weightPct}%)</span>)}</div>
     </button>;
    })}
   </section>

   <section className="exam-config-card" aria-label="Exam session settings">
    <div className="exam-cfg-grid">
     <div>
      <h3>1 · Exam Mode</h3>
      <div className="exam-seg" role="radiogroup" aria-label="Exam mode">
       <button type="button" role="radio" aria-checked={mode==='study'} className={mode==='study'?'is-on':''} onClick={()=>{setMode('study');setNoBacktrack(false);}}>Guided Study (Instant Feedback + Tips)</button>
       <button type="button" role="radio" aria-checked={mode==='timed'} className={mode==='timed'?'is-on':''} onClick={()=>{setMode('timed');setNoBacktrack(true);}}>Timed Cisco Simulation (300–1000 Score)</button>
      </div>
      {mode==='timed'&&<label className="exam-check"><input type="checkbox" checked={noBacktrack} onChange={e=>setNoBacktrack(e.target.checked)}/><span>Enforce Cisco No-Backtrack rule (cannot return to previous questions)</span></label>}
     </div>

     <div>
      <h3>2 · Question Count &amp; Format</h3>
      <div className="exam-seg" role="group" aria-label="Question count">
       {[10,20,fullBank.length].filter((v,i,a)=>v<=fullBank.length&&a.indexOf(v)===i).map(n=><button key={n} type="button" className={count===n?'is-on':''} onClick={()=>setCount(n)}>{n===fullBank.length?`Full Bank (${n})`:`${n} Questions`}</button>)}
      </div>
      <div className="exam-seg" role="group" aria-label="Question format filter">
       {([['all','All formats'],['exhibit','CLI Exhibits'],['multi','Choose Two'],['match','Drag & Drop']] as [FormatFilter,string][]).map(([k,lbl])=>{
        const avail=k==='all'?fullBank.length:k==='exhibit'?fullBank.filter(x=>x.exhibit).length:fullBank.filter(x=>x.format===k).length;
        return <button key={k} type="button" disabled={!avail} className={fmtFilter===k?'is-on':''} onClick={()=>setFmtFilter(k)}>{lbl} ({avail})</button>;
       })}
      </div>
     </div>
    </div>

    <div className="exam-launch-row">
     <button type="button" className="primary exam-start-btn" disabled={!filteredPool.length} onClick={startExam}>
      Start {track.code} {mode==='timed'?'Timed Exam':'Guided Practice'} ({Math.min(count,filteredPool.length)} questions) ▸
     </button>
    </div>
   </section>

   <details className="exam-strategy" open>
    <summary><strong>Cisco Exam Tips &amp; Question Dissection Cheat Sheet</strong> — how to dissect questions in under 15 seconds</summary>
    <div className="exam-strategy-grid">
     {EXAM_STRATEGY_CARDS.map(c=><article key={c.title} className="exam-strat-card">
      <h4>{c.title}</h4>
      <ul>{c.points.map(pt=><li key={pt}>{pt}</li>)}</ul>
     </article>)}
    </div>
   </details>

   {history.length>0&&<section className="exam-history" aria-label="Recent exam attempts">
    <h3>Recent Attempts</h3>
    <table><thead><tr><th>Exam</th><th>Mode</th><th>Score</th><th>Scaled</th><th>Result</th></tr></thead>
     <tbody>{history.slice(0,6).map(h=><tr key={h.id}>
      <td>{examTrackById(h.track).title}</td>
      <td>{h.mode==='timed'?'Timed Sim':'Study'}</td>
      <td>{h.correct}/{h.total} ({h.pct}%)</td>
      <td><strong>{h.scaled}</strong> / 1000</td>
      <td><span className={`exam-pill ${h.passed?'pass':'fail'}`}>{h.passed?'PASS':'REVIEW'}</span></td>
     </tr>)}</tbody>
    </table>
   </section>}
  </div>}

  {stage==='active'&&active&&<>
   {focusBanner&&<div className="exam-focus-banner" role="status">
    <span><strong>Focused from Network Builder:</strong> {focusBanner.deviceName?`${focusBanner.deviceName} · `:''}{focusBanner.label} ({items.length} matching CCNA/CCNP questions)</span>
    <button type="button" onClick={()=>withViewTransition(()=>{setFocusBanner(null);setStage('lobby');},{kind:'screen'})}>Switch Track</button>
   </div>}
   {scratchOpen&&<section className="exam-scratch" aria-label="Subnetting and Wildcard Scratchpad">
    <div className="exam-scratch-head"><strong>Subnetting &amp; Wildcard Whiteboard</strong><button type="button" onClick={()=>setScratchOpen(false)}>Close</button></div>
    <div className="exam-scratch-grid">
     <table><thead><tr><th>CIDR</th><th>Subnet Mask</th><th>Wildcard</th><th>Block</th><th>Usable</th></tr></thead>
      <tbody>{CIDR_REF.map(([c,m,w,b,u])=><tr key={c}><td><code>{c}</code></td><td><code>{m}</code></td><td><code>{w}</code></td><td>{b}</td><td>{u}</td></tr>)}</tbody>
     </table>
     <textarea aria-label="Exam scratch notes" placeholder="Scratchpad notes (subnet boundaries, binary math, STP tie-breakers)…" value={scratchText} onChange={e=>setScratchText(e.target.value)}/>
    </div>
   </section>}
   <div className={`exam-stage${tipsOn?' has-tips':''}`}>
   <article className="exam-q-card" aria-label="Exam question" key={active.id}>
    <div className="exam-q-head">
     <span className="exam-badge">{active.exhibit?'CLI Exhibit':active.format==='multi'?`Choose ${active.pickCount??2}`:active.format==='match'?'Drag & Drop Match':'Single Choice'}</span>
     <span className="exam-dom-lbl">{focusBanner?active.track.toUpperCase():`Domain ${track.domains.find(d=>d.id===active.domain)?.number}: ${track.domains.find(d=>d.id===active.domain)?.title}`}</span>
     <button type="button" className={`exam-flag-btn${flagged[active.id]?' is-flag':''}`} aria-pressed={Boolean(flagged[active.id])} onClick={()=>setFlagged(fl=>({...fl,[active.id]:!fl[active.id]}))} title="Flag this question for review (F)">{flagged[active.id]?'⚑ Flagged':'⚐ Flag'}</button>
     <strong className="exam-counter">Question {idx+1} of {items.length}</strong>
    </div>
    <progress className="exam-prog" max={items.length} value={idx+1} aria-label="Exam progress"/>
    {!(mode==='timed'&&noBacktrack)&&items.length>1&&<nav className="exam-nav-strip" aria-label="Question navigator">
     {items.map((it,i)=>{
      const ans=hasAnswer(it,responses[it.id]);
      const fl=Boolean(flagged[it.id]);
      const navLabel=`Question ${i+1}${ans?', answered':''}${fl?', flagged':''}`;
      return <button key={it.id} type="button" aria-label={navLabel} className={`exam-nav-pill${i===idx?' is-on':''}${ans?' is-ans':''}${fl?' is-flag':''}`} aria-current={i===idx?'step':undefined} onClick={()=>withViewTransition(()=>setIdx(i),{kind:'screen'})}>{i+1}{fl?'⚑':''}</button>;
     })}
    </nav>}

    <p className="exam-prompt">{active.q}</p>

    {active.exhibit&&<pre className="exam-exhibit" aria-label="CLI output exhibit">{active.exhibit}</pre>}

    {active.format==='single'&&active.choices&&<div className="exam-choices" role="radiogroup" aria-label="Answer choices">
     {active.choices.map((c,i)=>{
      const picked=activeResp?.format==='single'&&activeResp.choice===i;
      const cls=mode==='study'&&isChecked?(i===active.answer?' ok':picked?' bad':''):picked?' is-picked':'';
      return <button key={c} type="button" role="radio" aria-checked={picked} className={`exam-choice${cls}`} disabled={mode==='study'&&isChecked} onClick={()=>setSingle(i)}>
       <span className="exam-letter">{String.fromCharCode(65+i)}</span>
       <span>{c}</span>
      </button>;
     })}
    </div>}

    {active.format==='multi'&&active.choices&&<div className="exam-choices" role="group" aria-label={`Choose ${active.pickCount??2} answers`}>
     <small className="exam-subhint">Select exactly {active.pickCount??2} options ({activeResp?.format==='multi'?activeResp.choices.length:0}/{active.pickCount??2} selected)</small>
     {active.choices.map((c,i)=>{
      const picked=activeResp?.format==='multi'&&activeResp.choices.includes(i);
      const cls=mode==='study'&&isChecked?(active.answers?.includes(i)?' ok':picked?' bad':''):picked?' is-picked':'';
      return <button key={c} type="button" aria-pressed={picked} className={`exam-choice${cls}`} disabled={mode==='study'&&isChecked} onClick={()=>toggleMulti(i)}>
       <span className="exam-letter">{picked?'✓':String.fromCharCode(65+i)}</span>
       <span>{c}</span>
      </button>;
     })}
    </div>}

    {active.format==='match'&&active.pairs&&(()=>{
     const rights=shuffledRights(active);
     const mapping=activeResp?.format==='match'?activeResp.mapping:{};
     return <div className="exam-match" aria-label="Drag and drop matching">
      <div className="exam-match-pool" aria-label="Draggable answer bank">
       <small>Drag an answer chip onto a row below (or use the dropdown on each row):</small>
       <div className="exam-chip-bank">
        {rights.map(r=><button key={r} type="button" draggable={!(mode==='study'&&isChecked)} className={`exam-drag-chip${Object.values(mapping).includes(r)?' used':''}`} onDragStart={e=>{e.dataTransfer?.setData('text/plain',r);setDragRight(r);}} onDragEnd={()=>setDragRight(null)}>{r}</button>)}
       </div>
      </div>
      <div className="exam-match-rows">
       {active.pairs.map(p=>{
        const chosen=mapping[p.left]??'';
        const rowCls=mode==='study'&&isChecked?(chosen===p.right?' ok':' bad'):'';
        return <div key={p.left} className={`exam-match-row${rowCls}`} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(dragRight)setMatchPair(p.left,dragRight);}}>
         <strong className="exam-match-left">{p.left}</strong>
         <select aria-label={`Match for ${p.left}`} disabled={mode==='study'&&isChecked} value={chosen} onChange={e=>setMatchPair(p.left,e.target.value)}>
          <option value="">Drop or select match…</option>
          {rights.map(r=><option key={r} value={r}>{r}</option>)}
         </select>
        </div>;
       })}
      </div>
     </div>;
    })()}

    {mode==='study'&&isChecked&&<div className={`exam-feedback ${isRight||revealed[active.id]?'ok':'bad'}`} role="status">
     <p className="exam-verdict">{revealed[active.id]?'Answer revealed — study why it works:':isRight?'✓ Correct!':'✕ Not quite — review the exact reasoning:'}</p>
     {active.format==='single'&&active.choices&&active.answer!==undefined&&<p><strong>Correct answer ({String.fromCharCode(65+active.answer)}):</strong> {active.choices[active.answer]}</p>}
     {active.format==='multi'&&active.choices&&active.answers&&<p><strong>Correct answers:</strong> {active.answers.map(i=>`${String.fromCharCode(65+i)}) ${active.choices![i]}`).join(' · ')}</p>}
     {active.format==='match'&&active.pairs&&<ul>{active.pairs.map(p=><li key={p.left}><strong>{p.left}</strong> → {p.right}</li>)}</ul>}
     <p><strong>Why:</strong> {active.explain}</p>
     {active.verifyCmd&&<p><strong>Verify CLI:</strong> <code>{active.verifyCmd}</code></p>}
     {active.labLink&&<div className="exam-lab-cta"><button type="button" onClick={()=>onOpenLab(active.labLink!)}>Practice this in Live Lab: {active.labLink.label} ▸</button></div>}
    </div>}

    <div className="exam-q-foot">
     <button type="button" disabled={idx<=0||(mode==='timed'&&noBacktrack)} title={mode==='timed'&&noBacktrack?'Cisco No-Backtrack mode is active':'Previous question'} onClick={()=>withViewTransition(()=>setIdx(i=>Math.max(0,i-1)),{kind:'screen'})}>← Previous</button>
     {mode==='study'&&!isChecked&&<>
      <button type="button" className="primary" disabled={!hasAnswer(active,activeResp)} onClick={()=>setChecked(c=>({...c,[active.id]:true}))}>Check answer</button>
      <button type="button" onClick={()=>{setRevealed(r=>({...r,[active.id]:true}));setResponses(r=>{const n={...r};delete n[active.id];return n;});}}>I don’t know — show me the answer</button>
     </>}
     {idx+1<items.length
      ?<button type="button" className={mode==='timed'||isChecked?'primary':undefined} onClick={()=>withViewTransition(()=>setIdx(i=>i+1),{kind:'screen'})}>Next question ▸</button>
      :<button type="button" className="primary" onClick={finishExam}>Submit &amp; See Score Report ▸</button>}
    </div>
   </article>

   {tipsOn&&<aside className="exam-tips-panel" aria-label="Tips and Tricks Dissection Coach">
    <div className="exam-tips-head">
     <span className="exam-kicker">TIPS &amp; TRICKS COACH</span>
     <h3>How to Dissect This Fast</h3>
    </div>
    <div className="exam-tip-step">
     <strong>1 · Where to look first</strong>
     <p>{active.tips.lookFirst}</p>
    </div>
    <div className="exam-tip-step">
     <strong>2 · Traps to eliminate fast</strong>
     <p>{active.tips.eliminate}</p>
    </div>
    <div className="exam-tip-step is-rule">
     <strong>3 · Speed rule / anchor</strong>
     <p>{active.tips.speedRule}</p>
    </div>
    {active.verifyCmd&&<div className="exam-tip-step">
     <strong>CLI command to remember</strong>
     <code>{active.verifyCmd}</code>
    </div>}
    <small className="exam-kb-hint">Shortcuts: 1–4 / A–D select · Enter check/next · T tips · F flag · R reveal</small>
   </aside>}
  </div></>}

  {stage==='report'&&report&&<div className="exam-shell" aria-label="Cisco-style Score Report">
   <section className={`exam-score-hero ${report.passed?'pass':'fail'}`}>
    <div>
     <span className="exam-kicker">{focusBanner?`FOCUSED DRILL · ${focusBanner.label}`:`${track.title} · ${mode==='timed'?'TIMED SIMULATION':'GUIDED PRACTICE'}`}</span>
     <h2>{report.scaled} / 1000 — {report.passed?'PASS':'KEEP PRACTICING'}</h2>
     <p>{report.correct} of {report.total} correct ({report.pct}%) · Target passing score: {report.passScaled} / 1000 <small>(original simulator practice, not an official Cisco score)</small></p>
    </div>
    <div className="exam-score-btns">
     <button type="button" className="primary" onClick={startExam}>Take Fresh Shuffle ↻</button>
     <button type="button" onClick={()=>withViewTransition(()=>{setFocusBanner(null);setStage('lobby');},{kind:'screen'})}>Change Track / Settings</button>
    </div>
   </section>

   <section className="exam-domains-report" aria-label="Score by exam domain">
    <h3>Section Score Breakdown</h3>
    <div className="exam-dom-bars">
     {report.byDomain.filter(d=>d.total>0).map(d=><div key={d.id} className="exam-dom-bar">
      <div className="exam-dom-bar-head"><strong>Domain {d.number}: {d.title} ({d.weightPct}%)</strong><span>{d.correct}/{d.total} ({d.pct}%)</span></div>
      <progress max={100} value={d.pct} aria-label={`${d.title} score`}/>
     </div>)}
    </div>
   </section>

   {report.missed.length>0&&<section className="exam-missed" aria-label="Missed questions review">
    <h3>Review Missed Questions ({report.missed.length})</h3>
    {report.missed.map(m=><article key={m.id} className="exam-missed-card">
     <h4>{m.q}</h4>
     {m.exhibit&&<pre className="exam-exhibit">{m.exhibit}</pre>}
     {m.format==='single'&&m.choices&&m.answer!==undefined&&<p><strong>Correct answer:</strong> {m.choices[m.answer]}</p>}
     {m.format==='multi'&&m.choices&&m.answers&&<p><strong>Correct answers:</strong> {m.answers.map(i=>m.choices![i]).join(' · ')}</p>}
     {m.format==='match'&&m.pairs&&<ul>{m.pairs.map(p=><li key={p.left}><strong>{p.left}</strong> → {p.right}</li>)}</ul>}
     <p><strong>Why:</strong> {m.explain}</p>
     <p className="exam-missed-tip"><strong>Fast dissection tip:</strong> {m.tips.speedRule}</p>
     {m.labLink&&<button type="button" onClick={()=>onOpenLab(m.labLink!)}>Practice in Live Lab: {m.labLink.label} ▸</button>}
    </article>)}
   </section>}
  </div>}
 </main>;
}
