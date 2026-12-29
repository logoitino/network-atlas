/* Full-screen Certification Exam Center workspace (#exams) for:
   - Cisco CCNA 200-301, CCNP ENCOR 350-401, CCNP ENARSI 300-410
   - Arista ACE-A EOS Foundations & Arista ACE-P DC EVPN-VXLAN & Automation
   Features persistent active-exam pause/resume (survives Exam Home, workspace switches, and browser Back until
   explicitly Submitted or Cancelled), Fisher-Yates unseen-first question & A/B/C/D choice randomization,
   3-step Tips & Tricks Dissection Coach, and 300–1000 Scaled Score Reports. */
import {useEffect,useMemo,useRef,useState} from 'react';
import {
 ALL_EXAM_ITEMS,
 EXAM_STRATEGY_CARDS,
 EXAM_TRACKS,
 applyChoiceOrder,
 buildChoiceOrders,
 buildExamSession,
 buildFilteredExamSession,
 examItemById,
 examItemsForTrack,
 examTrackById,
 gradeExamItem,
 loadExamHistory,
 randomExamSeed,
 saveExamAttempt,
 scoreExam,
 type ExamAttemptRecord,
 type ExamItem,
 type ExamResponse,
 type ExamTrackId,
} from '../learn/examCenter';
import {
 clearActiveExam,
 loadActiveExam,
 loadMissedExamIds,
 loadSeenExamIds,
 pauseActiveExam,
 recordExamResults,
 recordSeenExamIds,
 resetSeenExamIds,
 saveActiveExam,
 useActiveExam,
 type ActiveExamSnapshot,
} from '../learn/examState';
import {consumeExamFocus,consumeExamTrack,examItemsForTopics,subscribeExamTrack,type ExamFocusHandoff} from '../learn/examContext.ts';
import type {CcnaLabItem} from '../learn/ccna.ts';
import {withViewTransition} from '../motion/viewTransition.ts';
import {matchSearch,searchExamBank} from '../search.ts';
import {SearchBar} from './SearchBar.tsx';
import {SituationCard} from './SituationFigure.tsx';
import {exampleFor} from '../learn/workedExamples.ts';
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

type FormatFilter='all'|'situation'|'exhibit'|'multi'|'match';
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

function hydrateItems(snap:ActiveExamSnapshot):ExamItem[]{
 return snap.itemIds
  .map(id=>examItemById(id))
  .filter((x):x is ExamItem=>Boolean(x))
  .map(it=>applyChoiceOrder(it,snap.choiceOrders[it.id]));
}

/** A similar problem, solved. Offered before answering in study mode; closed until the learner asks. */
export function WorkedExampleCard({item}:{item:ExamItem}){
 const e=exampleFor(item);if(!e)return null;
 return <details className="exam-example">
  <summary><strong>New to this? See a worked example first</strong><small>{e.title}</small></summary>
  <div>
   <p>{e.setup}</p>
   {e.show&&<pre className="exam-exhibit">{e.show}</pre>}
   <ol>{e.steps.map(s=><li key={s}>{s}</li>)}</ol>
   <p><strong>Answer:</strong> {e.answer}</p>
   <p className="exam-example-rule"><strong>Remember:</strong> {e.remember}</p>
  </div>
 </details>;
}
/** The right answer, why it is right, and why each other choice is wrong. The learner's own pick comes first. */
function AnswerReview({item,resp}:{item:ExamItem;resp?:ExamResponse}){
 const right=item.format==='single'?[item.answer!]:item.answers??[],L=(i:number)=>String.fromCharCode(65+i);
 const picked=resp?.format==='single'?[resp.choice]:resp?.format==='multi'?resp.choices:[];
 const wrong=(item.choices??[]).map((c,i)=>({c,i,why:item.whyNot?.[i]})).filter(x=>x.why&&!right.includes(x.i)),mine=wrong.filter(x=>picked.includes(x.i)),rest=wrong.filter(x=>!picked.includes(x.i));
 return <>
  {item.format==='single'&&item.choices&&item.answer!==undefined&&<p><strong>Correct answer ({L(item.answer)}):</strong> {item.choices[item.answer]}</p>}
  {item.format==='multi'&&item.choices&&item.answers&&<p><strong>Correct answers:</strong> {item.answers.map(i=>`${L(i)}) ${item.choices![i]}`).join(' · ')}</p>}
  {item.format==='match'&&item.pairs&&<ul>{item.pairs.map(p=><li key={p.left}><strong>{p.left}</strong> → {p.right}</li>)}</ul>}
  <p><strong>Why:</strong> {item.explain}</p>
  {mine.map(x=><p key={x.i} className="exam-whynot"><strong>You chose {L(x.i)}:</strong> {x.why}</p>)}
  {rest.length>0&&<details className="exam-others"><summary>Why {mine.length?'the others are':rest.length===1?'the other one is':'the others are'} wrong</summary><ul>{rest.map(x=><li key={x.i}><strong>{L(x.i)}) {x.c}</strong><br/>{x.why}</li>)}</ul></details>}
 </>;
}

export function ExamCenter({
 running,onRoute,
 onOpenLab,
 onOpenSituation,
 onBack,
}:{
 running:boolean;
 onRoute:(run:boolean,replace?:boolean)=>void;
 onOpenLab:(lab:CcnaLabItem)=>void;
 onOpenSituation:(id:string)=>void;
 onBack:()=>void;
}){
 const savedBoot=useMemo(()=>loadActiveExam(),[]);
 const activeSnap=useActiveExam();

 const [trackId,setTrackId]=useState<ExamTrackId>(()=>consumeExamTrack()??savedBoot?.trackId??'ccna-200-301');
 const [mode,setMode]=useState<'study'|'timed'>(()=>savedBoot?.mode??'study');
 const [noBacktrack,setNoBacktrack]=useState<boolean>(()=>savedBoot?.noBacktrack??false);
 const [count,setCount]=useState<number>(20);
 const [fmtFilter,setFmtFilter]=useState<FormatFilter>('all');
 const [topicQuery,setTopicQuery]=useState<string>('');
 const [tipsOn,setTipsOn]=useState<boolean>(()=>savedBoot?.tipsOn??true);
 const [stage,setStage]=useState<ExamStage>(()=>{
  if(savedBoot&&running&&hydrateItems(savedBoot).length>0)return 'active';
  return 'lobby';
 });

 // Active exam state (rehydrated seamlessly from savedBoot if an exam was already in progress)
 const [sessionId,setSessionId]=useState<string>(()=>savedBoot?.id??'');
 const [items,setItems]=useState<ExamItem[]>(()=>savedBoot?hydrateItems(savedBoot):[]);
 const [choiceOrders,setChoiceOrders]=useState<Record<string,number[]>>(()=>savedBoot?.choiceOrders??{});
 const [idx,setIdx]=useState<number>(()=>savedBoot?Math.min(savedBoot.idx,Math.max(0,hydrateItems(savedBoot).length-1)):0);
 const [responses,setResponses]=useState<Record<string,ExamResponse>>(()=>savedBoot?.responses??{});
 const [checked,setChecked]=useState<Record<string,boolean>>(()=>savedBoot?.checked??{});
 const [revealed,setRevealed]=useState<Record<string,boolean>>(()=>savedBoot?.revealed??{});
 const [flagged,setFlagged]=useState<Record<string,boolean>>(()=>savedBoot?.flagged??{});
 const [scratchOpen,setScratchOpen]=useState(false);
 const [scratchText,setScratchText]=useState<string>(()=>savedBoot?.scratchText??'');
 const [focusBanner,setFocusBanner]=useState<ExamFocusHandoff|null>(()=>savedBoot?.focusBanner??null);
 const [dragRight,setDragRight]=useState<string|null>(null);
 const [secLeft,setSecLeft]=useState<number>(()=>savedBoot?.secLeft??0);
 const [startedAt,setStartedAt]=useState<number>(()=>savedBoot?.startedAt??Date.now());
 const [confirmCancel,setConfirmCancel]=useState(false);
 const [confirmReplace,setConfirmReplace]=useState(false);
 const [history,setHistory]=useState<ExamAttemptRecord[]>(()=>loadExamHistory());
 const [seenTick,setSeenTick]=useState(0);
 const stageRef=useRef<ExamStage>(stage);
 stageRef.current=stage;

 const [pendingFocus,setPendingFocus]=useState<ExamFocusHandoff|null>(null);
 function beginFocus(f:ExamFocusHandoff){
  const rawFocused=f.itemIds?f.itemIds.map(examItemById).filter((x):x is ExamItem=>Boolean(x)).slice(0,f.max??20):examItemsForTopics(f.topics,f.max??12);
  if(!rawFocused.length)return;
  const seed=randomExamSeed();
  const orders=buildChoiceOrders(rawFocused,seed);
  const focused=rawFocused.map(it=>applyChoiceOrder(it,orders[it.id]));
  for(const t of new Set(focused.map(x=>x.track)))recordSeenExamIds(t,focused.filter(x=>x.track===t).map(x=>x.id),examItemsForTrack(t).length);
  stageRef.current='active';
  const sid=`ex-${Date.now().toString(36)}`;
  const now=Date.now();
  setSessionId(sid);
  setFocusBanner(f);
  setMode('study');
  setNoBacktrack(false);
  setChoiceOrders(orders);
  setItems(focused);
  setIdx(0);
  setResponses({});
  setChecked({});
  setRevealed({});
  setFlagged({});
  setTipsOn(true);
  setSecLeft(focused.length*75);
  setStartedAt(now);
  setStage('active');
  saveActiveExam({
   id:sid,trackId,mode:'study',noBacktrack:false,itemIds:focused.map(x=>x.id),choiceOrders:orders,
   idx:0,responses:{},checked:{},revealed:{},flagged:{},tipsOn:true,secLeft:focused.length*75,
   scratchText:'',focusBanner:f,startedAt:now,updatedAt:now,paused:false,
  });
  onRoute(true);
  setScratchText('');setPendingFocus(null);setConfirmCancel(false);setConfirmReplace(false);
 }
 useEffect(()=>{
  const f=consumeExamFocus();if(!f||!(f.topics.length||f.itemIds?.length))return;
  if(loadActiveExam())setPendingFocus(f);else beginFocus(f);
 },[]); // eslint-disable-line react-hooks/exhaustive-deps

 // Keep active exam snapshot continuously persisted whenever any field changes during an active exam
 useEffect(()=>{
  if(stage!=='active'||stageRef.current!=='active'||!items.length||!sessionId)return;
  saveActiveExam({
   id:sessionId,trackId,mode,noBacktrack,
   itemIds:items.map(x=>x.id),choiceOrders,idx,responses,checked,revealed,flagged,
   tipsOn,secLeft,scratchText,focusBanner,startedAt,updatedAt:Date.now(),paused:false,
  });
 },[stage,sessionId,trackId,mode,noBacktrack,items,choiceOrders,idx,responses,checked,revealed,flagged,tipsOn,secLeft,scratchText,focusBanner,startedAt]);

 // Auto-pause the active exam timer when leaving Exam Center (never discard!)
 useEffect(()=>{
  return()=>{
   if(stageRef.current==='active')pauseActiveExam();
  };
 },[]);

 // The workspace router owns browser and in-app traversal. A history entry never stores exam answers.
 useEffect(()=>{
  if(!running&&stageRef.current==='active'&&stage==='active'){
   stageRef.current='lobby';pauseActiveExam();setConfirmCancel(false);setStage('lobby');
  }else if(running&&stageRef.current==='lobby'&&loadActiveExam())resumeSavedExam();
 },[running]); // eslint-disable-line react-hooks/exhaustive-deps

 useEffect(()=>{
  const apply=(id:ExamTrackId)=>{
   if(stageRef.current==='active'){stageRef.current='lobby';pauseActiveExam();setConfirmCancel(false);setStage('lobby');}
   else if(stageRef.current==='report'){stageRef.current='lobby';setFocusBanner(null);setStage('lobby');}
   setTrackId(id);setFmtFilter('all');setConfirmReplace(false);setCount(c=>Math.min(c,examItemsForTrack(id).length));
  };
  const req=consumeExamTrack();
  if(req)apply(req);
  return subscribeExamTrack(apply);
 },[]);

 // Warn before closing browser tab while a live exam is running (standard non-sandboxed browsers)
 useEffect(()=>{
  if(stage!=='active')return;
  const onUnload=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
  window.addEventListener('beforeunload',onUnload);
  return()=>window.removeEventListener('beforeunload',onUnload);
 },[stage]);

 const track=useMemo(()=>examTrackById(trackId),[trackId]);
 const fullBank=useMemo(()=>examItemsForTrack(trackId),[trackId]);
 const seenCount=useMemo(()=>loadSeenExamIds(trackId).length,[trackId,seenTick]);
 const missedIds=useMemo(()=>loadMissedExamIds(trackId).filter(id=>examItemById(id)),[trackId,seenTick,stage]);
 const practiseMissed=(ids:string[],label:string)=>{const f:ExamFocusHandoff={topics:[],label,itemIds:ids};if(loadActiveExam())setPendingFocus(f);else beginFocus(f);};
 const filteredPool=useMemo(()=>{
  const base=topicQuery.trim()?searchExamBank(topicQuery,trackId):fullBank;
  if(fmtFilter==='all')return base;
  if(fmtFilter==='situation')return base.filter(x=>Boolean(x.situation));
  if(fmtFilter==='exhibit')return base.filter(x=>Boolean(x.exhibit));
  return base.filter(x=>x.format===fmtFilter);
 },[fullBank,fmtFilter,topicQuery,trackId]);

 // Countdown timer in Timed Exam Mode (runs ONLY while actively viewing the exam)
 useEffect(()=>{
  if(stage!=='active'||mode!=='timed')return;
  if(secLeft<=0){finishExam();return;}
  const id=window.setInterval(()=>setSecLeft(s=>Math.max(0,s-1)),1000);
  return()=>window.clearInterval(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[stage,mode,secLeft<=0]);

 const startExamNow=()=>{
  const seed=randomExamSeed();
  const seenIds=loadSeenExamIds(trackId);
  const want=Math.min(count,filteredPool.length);
  const rawSession=fmtFilter==='all'&&!topicQuery.trim()
   ?buildExamSession(trackId,want,{seed,seenIds,shuffleChoices:false})
   :buildFilteredExamSession(filteredPool,want,{seed,seenIds,shuffleChoices:false});
  if(!rawSession.length)return;
  const orders=buildChoiceOrders(rawSession,seed^0x9e3779b9);
  const session=rawSession.map(it=>applyChoiceOrder(it,orders[it.id]));
  recordSeenExamIds(trackId,session.map(x=>x.id),fullBank.length);
  setSeenTick(t=>t+1);
  const sid=`ex-${Date.now().toString(36)}`;
  const now=Date.now();
  const dur=Math.max(60,session.length*75);
  const nextTips=mode==='study';
  setConfirmCancel(false);
  setConfirmReplace(false);
  stageRef.current='active';
  withViewTransition(()=>{
   setSessionId(sid);
   setFocusBanner(null);
   setChoiceOrders(orders);
   setItems(session);
   setIdx(0);
   setResponses({});
   setChecked({});
   setRevealed({});
   setFlagged({});
   setScratchText('');
   setTipsOn(nextTips);
   setSecLeft(dur);
   setStartedAt(now);
   setStage('active');
  },{kind:'screen'});
  saveActiveExam({
   id:sid,trackId,mode,noBacktrack,itemIds:session.map(x=>x.id),choiceOrders:orders,
   idx:0,responses:{},checked:{},revealed:{},flagged:{},tipsOn:nextTips,secLeft:dur,
   scratchText:'',focusBanner:null,startedAt:now,updatedAt:now,paused:false,
  });
  onRoute(true);
 };

 const handleStartClick=()=>{
  if(activeSnap&&stage==='lobby'&&!confirmReplace){
   setConfirmReplace(true);
   return;
  }
  startExamNow();
 };

 const resumeSavedExam=()=>{
  const snap=loadActiveExam();
  if(!snap)return;
  const restored=hydrateItems(snap);
  if(!restored.length){clearActiveExam();return;}
  setConfirmCancel(false);
  setConfirmReplace(false);
  stageRef.current='active';
  withViewTransition(()=>{
   setSessionId(snap.id);
   setTrackId(snap.trackId);
   setMode(snap.mode);
   setNoBacktrack(snap.noBacktrack);
   setChoiceOrders(snap.choiceOrders);
   setItems(restored);
   setIdx(Math.min(snap.idx,restored.length-1));
   setResponses(snap.responses);
   setChecked(snap.checked);
   setRevealed(snap.revealed);
   setFlagged(snap.flagged);
   setTipsOn(snap.tipsOn);
   setSecLeft(snap.secLeft);
   setScratchText(snap.scratchText);
   setFocusBanner(snap.focusBanner);
   setStartedAt(snap.startedAt);
   setStage('active');
  },{kind:'screen'});
  saveActiveExam({...snap,paused:false});
  onRoute(true);
 };

 const pauseToLobby=()=>{
  stageRef.current='lobby';
  pauseActiveExam();
  setConfirmCancel(false);
  withViewTransition(()=>setStage('lobby'),{kind:'screen'});
  onRoute(false,true);
 };

 const cancelExamConfirmed=()=>{
  stageRef.current='lobby';
  clearActiveExam();
  setConfirmCancel(false);
  setConfirmReplace(false);
  setSessionId('');
  setItems([]);
  setFocusBanner(null);
  withViewTransition(()=>setStage('lobby'),{kind:'screen'});
  onRoute(false,true);
 };

 const finishExam=()=>{
  stageRef.current='report';
  const res=scoreExam(trackId,items,responses);
  recordExamResults(items.filter(it=>revealed[it.id]||hasAnswer(it,responses[it.id])).map(it=>({trackId:it.track,id:it.id,right:!revealed[it.id]&&gradeExamItem(it,responses[it.id])})));
  setSeenTick(t=>t+1);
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
  clearActiveExam();
  setConfirmCancel(false);
  withViewTransition(()=>setStage('report'),{kind:'screen'});
  onRoute(false,true);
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
 const savedAnsweredCount=activeSnap?Object.keys(activeSnap.responses).length:0;

 return <main className="exam-center" aria-label="Certification Exam Center">
  <header className="exam-topbar">
   <div className="exam-brand">
    <span className="exam-kicker">CERTIFICATION EXAM CENTER · CISCO &amp; ARISTA</span>
    <h1>{focusBanner?`${focusBanner.deviceName?`${focusBanner.deviceName} · `:''}${focusBanner.label}`:stage==='lobby'?'CCNA, CCNP & Arista Network Engineering Exams':track.title}</h1>
   </div>
   <div className="exam-top-actions">
    {stage==='active'&&<>
     {mode==='timed'&&<span className={`exam-clock${secLeft<120?' low':''}`} aria-live="polite">⏱ {fmtClock(secLeft)}</span>}
     <button type="button" aria-pressed={scratchOpen} onClick={()=>setScratchOpen(v=>!v)} title="Open subnetting, wildcard & scratchpad whiteboard">Scratchpad</button>
     <button type="button" className={tipsOn?'primary':undefined} aria-pressed={tipsOn} onClick={()=>setTipsOn(v=>!v)} title="Toggle 3-step Question Dissection Coach (T)">
      {tipsOn?'Tips & Tricks: ON':'Tips & Tricks: OFF'}
     </button>
     <button type="button" onClick={pauseToLobby} title="Return to Exam Center Home — your answers and timer stay paused safely">← Exam Home (Pause)</button>
     {!confirmCancel
      ?<button type="button" className="exam-danger-btn" onClick={()=>setConfirmCancel(true)} title="Discard this exam attempt">Cancel Exam</button>
      :<span className="exam-confirm-inline">
       <button type="button" className="exam-danger-solid" onClick={cancelExamConfirmed}>Confirm Cancel</button>
       <button type="button" onClick={()=>setConfirmCancel(false)}>Keep Going</button>
      </span>}
     <button type="button" className="primary" onClick={finishExam}>Finish &amp; Score</button>
    </>}
    {stage==='report'&&<button type="button" onClick={()=>withViewTransition(()=>{setFocusBanner(null);setStage('lobby');},{kind:'screen'})}>← Exam Home</button>}
    <button type="button" onClick={()=>{if(stage==='active')pauseActiveExam();onBack();}}>{focusBanner?.deviceName?`← Back to ${focusBanner.deviceName}`:'← Network Builder'}</button>
   </div>
  </header>

  {stage==='lobby'&&<div className="exam-shell">
   {pendingFocus&&<section className="exam-notice" aria-label="Device practice request">
    <strong>{pendingFocus.deviceName?`${pendingFocus.deviceName} · `:''}{pendingFocus.label}</strong>
    <p>{activeSnap?'Starting this drill will discard your paused attempt. Resume it below to keep working instead.':'Start a focused practice session.'}</p>
    <button type="button" className={activeSnap?'exam-danger-btn':'primary'} onClick={()=>beginFocus(pendingFocus)}>{activeSnap?(pendingFocus.deviceName?'Replace paused exam with device practice':'Replace paused exam with this practice'):(pendingFocus.deviceName?'Start device practice':'Start practice')}</button>{' '}
    <button type="button" onClick={()=>setPendingFocus(null)}>Dismiss</button>
   </section>}
   {activeSnap&&<section className="exam-resume-banner" role="region" aria-label="Paused exam in progress">
    <div>
     <span className="exam-kicker">EXAM IN PROGRESS · AUTO-SAVED &amp; PAUSED</span>
     <strong>{activeSnap.focusBanner?activeSnap.focusBanner.label:examTrackById(activeSnap.trackId).title} — Question {activeSnap.idx+1} of {activeSnap.itemIds.length}</strong>
     <small>{savedAnsweredCount} answered · {activeSnap.mode==='timed'?`⏱ ${fmtClock(activeSnap.secLeft)} remaining (paused while away)`:'Guided Study mode'} · Stays saved until you finish or cancel.</small>
    </div>
    <div className="exam-resume-btns">
     <button type="button" className="primary" onClick={resumeSavedExam}>Resume Exam ▸</button>
     {!confirmCancel
      ?<button type="button" className="exam-danger-btn" onClick={()=>setConfirmCancel(true)}>Cancel Exam</button>
      :<span className="exam-confirm-inline">
       <button type="button" className="exam-danger-solid" onClick={cancelExamConfirmed}>Confirm Cancel</button>
       <button type="button" onClick={()=>setConfirmCancel(false)}>Keep</button>
      </span>}
    </div>
   </section>}

   <div className="exam-notice" role="note">
    <strong>{ALL_EXAM_ITEMS.length}-Question Multi-Vendor Exam Simulator (Cisco CCNA/CCNP + Arista ACE-A/ACE-P):</strong> Every session shuffles both question order (prioritizing unseen questions first) and A/B/C/D answer letters, and stays saved across navigation until you finish or cancel. Original simulator practice — not copyrighted vendor exam dumps.
   </div>

   <div style={{marginBottom:12}}>
    <SearchBar value={topicQuery} onChange={setTopicQuery} ariaLabel="Search exam topics and questions" placeholder="Filter exam questions by protocol, command, or domain (OSPF, BGP, EVPN, STP, IPv6, ACL, NAT)…" count={filteredPool.length} total={fullBank.length}/>
   </div>

   {missedIds.length>0&&<section className="exam-missed-banner" aria-label="Practise what you missed">
    <div><strong>{missedIds.length===1?'1 question':`${missedIds.length} questions`} to practise again in {track.code}</strong><small>These are the ones you got wrong or looked up. A question leaves this list when you answer it right.</small></div>
    <button type="button" className="primary" onClick={()=>practiseMissed(missedIds,`Practise again · ${track.code}`)}>Practise what I missed ▸</button>
   </section>}

   <section className="exam-tracks" aria-label="Certification tracks">
    {EXAM_TRACKS.map(t=>{
     const n=topicQuery.trim()?searchExamBank(topicQuery,t.id).length:examItemsForTrack(t.id).length;
     const on=t.id===trackId;
     if(topicQuery.trim()&&n===0&&matchSearch(topicQuery,`${t.code} ${t.title}`,t.subtitle)<0&&!on)return null;
     return <button key={t.id} type="button" className={`exam-track-card${on?' is-on':''}`} aria-pressed={on} onClick={()=>{setTrackId(t.id);setFmtFilter('all');setConfirmReplace(false);setCount(c=>Math.min(c,examItemsForTrack(t.id).length));}}>
      <div className="exam-track-head"><span className="exam-badge">{t.level} · {t.code}</span><small>{topicQuery.trim()?`${n} matching`:`${n} questions`}</small></div>
      <h2>{t.title}</h2>
      <p>{t.subtitle}</p>
      {t.note&&<p className="exam-track-note">{t.note}</p>}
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
       <button type="button" role="radio" aria-checked={mode==='timed'} className={mode==='timed'?'is-on':''} onClick={()=>{setMode('timed');setNoBacktrack(!trackId.startsWith('arista-'));}}>Timed Simulation (300–1000 Score)</button>
      </div>
      {mode==='timed'&&<label className="exam-check"><input type="checkbox" checked={noBacktrack} onChange={e=>setNoBacktrack(e.target.checked)}/><span>Enforce Cisco No-Backtrack rule (cannot return to previous questions)</span></label>}
     </div>

     <div>
      <h3>2 · Question Count, Format &amp; Rotation</h3>
      <div className="exam-seg" role="group" aria-label="Question count">
       {[10,20,40,fullBank.length].filter((v,i,a)=>v<=fullBank.length&&a.indexOf(v)===i).map(n=><button key={n} type="button" className={count===n?'is-on':''} onClick={()=>setCount(n)}>{n===fullBank.length?`Full Bank (${n})`:`${n} Questions`}</button>)}
      </div>
      <div className="exam-seg" role="group" aria-label="Question format filter">
       {([['all','All formats'],['situation','With a situation'],['exhibit','CLI Exhibits'],['multi','Choose Two'],['match','Drag & Drop']] as [FormatFilter,string][]).map(([k,lbl])=>{
        const avail=k==='all'?fullBank.length:k==='situation'?fullBank.filter(x=>x.situation).length:k==='exhibit'?fullBank.filter(x=>x.exhibit).length:fullBank.filter(x=>x.format===k).length;
        return <button key={k} type="button" disabled={!avail} className={fmtFilter===k?'is-on':''} onClick={()=>setFmtFilter(k)}>{lbl} ({avail})</button>;
       })}
      </div>
      <div className="exam-rot-note">
       <span>Smart rotation: <strong>{Math.max(0,fullBank.length-seenCount)}</strong> unseen of {fullBank.length} in {track.code} (questions &amp; A–D choices randomized every run).</span>
       {seenCount>0&&<button type="button" className="exam-rot-reset" onClick={()=>{resetSeenExamIds(trackId);setSeenTick(t=>t+1);}}>Reset rotation</button>}
      </div>
     </div>
    </div>

    <div className="exam-launch-row">
     {confirmReplace&&activeSnap
      ?<div className="exam-confirm-inline">
       <span className="exam-dom-lbl">Replace your paused {examTrackById(activeSnap.trackId).code} exam?</span>
       <button type="button" className="exam-danger-solid" onClick={startExamNow}>Yes, Start Fresh Exam</button>
       <button type="button" className="primary" onClick={resumeSavedExam}>Resume Paused Exam</button>
       <button type="button" onClick={()=>setConfirmReplace(false)}>Cancel</button>
      </div>
      :<button type="button" className="primary exam-start-btn" disabled={!filteredPool.length} onClick={handleStartClick}>
       Start {track.code} {mode==='timed'?'Timed Exam':'Guided Practice'} ({Math.min(count,filteredPool.length)} randomized questions) ▸
      </button>}
    </div>
   </section>

   <details className="exam-strategy" open>
    <summary><strong>Cisco &amp; Arista Exam Tips &amp; Question Dissection Cheat Sheet</strong> — how to dissect questions in under 15 seconds</summary>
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
     <tbody>{history.slice(0,8).map(h=><tr key={h.id}>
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
    <span><strong>{focusBanner.itemIds?'Practice again:':'Focused practice:'}</strong> {focusBanner.deviceName?`${focusBanner.deviceName} · `:''}{focusBanner.label} ({items.length} {items.length===1?'question':'questions'})</span>
    <button type="button" onClick={pauseToLobby}>← Exam Home</button>
   </div>}
   {scratchOpen&&<section className="exam-scratch" aria-label="Subnetting and Wildcard Scratchpad">
    <div className="exam-scratch-head"><strong>Subnetting &amp; Wildcard Whiteboard</strong><button type="button" onClick={()=>setScratchOpen(false)}>Close</button></div>
    <div className="exam-scratch-grid">
     <table><thead><tr><th>CIDR</th><th>Subnet Mask</th><th>Wildcard</th><th>Block</th><th>Usable</th></tr></thead>
      <tbody>{CIDR_REF.map(([c,m,w,b,u])=><tr key={c}><td><code>{c}</code></td><td><code>{m}</code></td><td><code>{w}</code></td><td>{b}</td><td>{u}</td></tr>)}</tbody>
     </table>
     <textarea aria-label="Exam scratch notes" placeholder="Scratchpad notes (subnet boundaries, binary math, STP/BGP tie-breakers, EVPN types)…" value={scratchText} onChange={e=>setScratchText(e.target.value)}/>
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

    {active.situation&&<SituationCard id={active.situation}/>}

    <p className="exam-prompt">{active.q}</p>

    {active.exhibit&&<pre className="exam-exhibit" aria-label="CLI output exhibit">{active.exhibit}</pre>}

    {mode==='study'&&!isChecked&&<WorkedExampleCard item={active}/>}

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
     <AnswerReview item={active} resp={revealed[active.id]?undefined:activeResp}/>
     {active.verifyCmd&&<p><strong>Verify CLI:</strong> <code>{active.verifyCmd}</code></p>}
     {active.situation&&<div className="exam-lab-cta"><button type="button" onClick={()=>{pauseActiveExam();onOpenSituation(active.situation!);}}>Open this network and try it (your exam stays paused) ▸</button></div>}
     {active.labLink&&<div className="exam-lab-cta"><button type="button" onClick={()=>{pauseActiveExam();onOpenLab(active.labLink!);}}>Practice this in Live Lab (Exam stays paused): {active.labLink.label} ▸</button></div>}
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

  {stage==='report'&&report&&<div className="exam-shell" aria-label="Certification Score Report">
   <section className={`exam-score-hero ${report.passed?'pass':'fail'}`}>
    <div>
     <span className="exam-kicker">{focusBanner?`FOCUSED DRILL · ${focusBanner.label}`:`${track.title} · ${mode==='timed'?'TIMED SIMULATION':'GUIDED PRACTICE'}`}</span>
     <h2>{report.scaled} / 1000 — {report.passed?'PASS':'KEEP PRACTICING'}</h2>
     <p>{report.correct} of {report.total} correct ({report.pct}%) · Target passing score: {report.passScaled} / 1000 <small>(original simulator practice, not an official vendor score)</small></p>
    </div>
    <div className="exam-score-btns">
     {report.missed.length>0&&<button type="button" className="primary" onClick={()=>practiseMissed(report.missed.map(m=>m.id),'Questions from your last session')}>Practise {report.missed.length===1?'this one':`these ${report.missed.length}`} again ▸</button>}
     <button type="button" className={report.missed.length?undefined:'primary'} onClick={startExamNow}>Take Fresh Randomized Shuffle ↻</button>
     <button type="button" onClick={()=>withViewTransition(()=>{setFocusBanner(null);setStage('lobby');},{kind:'screen'})}>← Exam Home / Switch Track</button>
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
     {m.situation&&<SituationCard id={m.situation}/>}
     <h4>{m.q}</h4>
     {m.exhibit&&<pre className="exam-exhibit">{m.exhibit}</pre>}
     <AnswerReview item={m} resp={responses[m.id]}/>
     <p className="exam-missed-tip"><strong>Fast dissection tip:</strong> {m.tips.speedRule}</p>
     {m.situation&&<button type="button" onClick={()=>onOpenSituation(m.situation!)}>Open this network and try it ▸</button>}
     {m.labLink&&<button type="button" onClick={()=>onOpenLab(m.labLink!)}>Practice in Live Lab: {m.labLink.label} ▸</button>}
    </article>)}
   </section>}
  </div>}
 </main>;
}
