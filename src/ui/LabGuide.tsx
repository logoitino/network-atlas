import {cageOf} from '../fitting';
import {FitModeSwitch} from './optics/FitModeSwitch';
import {gestureActive} from '../motion/mapCamera';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {Board} from '../board';
import type {NetRuntime} from '../net/types';
import type {Exercise,ExerciseTask} from '../exercises/types';
import {EXERCISES,UI_SOLVERS,catalogStages} from '../exercises/index.ts';
import {CCIE_EI_CAPSTONE_ID,CCIE_EI_EXERCISE_IDS,CCIE_EI_TECHNOLOGIES} from '../exercises/ccieTrack.ts';
import {adaptiveHint} from '../exercises/skills.ts';
import {matchSearch,searchCcieTechnologies,searchExercises} from '../search.ts';
import {SearchBar} from './SearchBar.tsx';

import type {ExerciseState} from './builderSession.ts';
export {EXERCISE_KEY,loadExerciseState,saveExerciseState,type ExerciseState} from './builderSession.ts';
export const findExercise=(id?:string)=>EXERCISES.find(e=>e.id===id);

// v33 (B20): every level pill passes WCAG AA (≥4.5:1) with white 10 px text
const LEVEL_COLOR:Record<string,string>={Starter:'#0f7a47',Core:'#2a62bf','Advanced':'#6b43bf','Data center':'#a35500'};
function runCheck(t:ExerciseTask,board:Board,rt:NetRuntime){try{return t.check({board,rt});}catch(e){return {ok:false,detail:`Check error: ${(e as Error).message}`};}}
const fmtTime=(ms:number)=>{const s=Math.max(0,Math.floor(ms/1000));return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;};

/** Floating Packet-Tracer-style activity panel inside the Network Builder. */
export function LabGuide({board,rt,state,setState,onStart,onRunSolution,onFocus,onClose,onApplyBoard,onTask,onShow3D,in3D,onProgress,checkYourself,onCheckYourself}:{
 /** After the exercise: a few exam questions about what was just done. */onCheckYourself?:(ex:Exercise)=>void;/** how many there are */checkYourself?:(ex:Exercise)=>number;
 onApplyBoard:(b:Board,msg:string)=>void;onTask?:(t:ExerciseTask|null)=>void;onShow3D?:(t:ExerciseTask)=>void;in3D?:boolean;onProgress?:(id:string,p:{best:number;completed:boolean;hintsUsed:number;answersShown:number;timeS:number})=>void;
 board:Board;rt:NetRuntime;state:ExerciseState|null;setState:(s:ExerciseState|null)=>void;
 onStart:(ex:Exercise)=>void;onRunSolution:(sol:NonNullable<ExerciseTask['solution']>[number])=>void;onFocus:(f:NonNullable<ExerciseTask['focus']>)=>void;onClose:()=>void;
}){
 const ex=findExercise(state?.id);
 const [minLocal,setMinLocal]=useState(false),[pos,setPos]=useState<{x:number;y:number}|null>(null),[filter,setFilter]=useState('All'),[query,setQuery]=useState('');
 const min=state?state.minimized:minLocal,sel=state?.selected;
 const setMin=(v:boolean)=>state?setState({...state,minimized:v}):setMinLocal(v);
 const drag=useRef<{dx:number;dy:number}|null>(null),box=useRef<HTMLElement>(null);
 const [now,setNow]=useState(Date.now());
 useEffect(()=>{if(!ex)return;const t=window.setInterval(()=>{if(!gestureActive())setNow(Date.now());},1000); /* no commit while the map camera moves */return()=>window.clearInterval(t);},[ex?.id]);
 const results=useMemo(()=>ex?ex.tasks.map(t=>({t,r:runCheck(t,board,rt)})):[],[ex,board,rt]);
 const pts=(t:ExerciseTask)=>t.points??1,total=results.reduce((a,x)=>a+pts(x.t),0),got=results.reduce((a,x)=>a+(x.r.ok?pts(x.t):0),0);
 const pct=total?Math.round(got/total*100):0,current=results.find(x=>!x.r.ok),done=Boolean(ex)&&!current;
 const selId=sel&&results.some(x=>x.t.id===sel)?sel:current?.t.id??'';
 const selTask=results.find(x=>x.t.id===selId);
 useEffect(()=>{if(!ex||!state)return;onProgress?.(ex.id,{best:total?got/total:0,completed:done,hintsUsed:state.hints?.length??0,answersShown:state.revealed?.length??0,timeS:Math.round((Date.now()-state.startedAt)/1000)});},[ex?.id,got,total,done,state?.hints?.length,state?.revealed?.length]);
 // Adaptive help: count edits made while the selected task still fails; offer the hint, then the answer.
 const tries=useRef<{task:string;n:number;board:Board|null}>({task:'',n:0,board:null});
 if(selTask&&!selTask.r.ok){if(tries.current.task!==selTask.t.id)tries.current={task:selTask.t.id,n:0,board};else if(tries.current.board!==board){tries.current.n++;tries.current.board=board;}}
 const help=selTask&&!selTask.r.ok?adaptiveHint(selTask.t,tries.current.n):'none';
 useEffect(()=>{onTask?.(selTask&&!selTask.r.ok?selTask.t:null);},[selId,selTask?.r.ok,ex?.id]);
 useEffect(()=>()=>onTask?.(null),[]);
 const prevDone=useRef<Set<string>>(new Set());
 const [flash,setFlash]=useState('');
 useEffect(()=>{const nowDone=new Set(results.filter(x=>x.r.ok).map(x=>x.t.id));const newly=[...nowDone].find(id=>!prevDone.current.has(id));if(newly&&prevDone.current.size+1>=1&&ex){setFlash(newly);window.setTimeout(()=>setFlash(''),1400);}prevDone.current=nowDone;},[results]);
 const style=pos?{left:pos.x,top:pos.y,right:'auto'}:undefined;
 const onDown=(e:React.PointerEvent)=>{if((e.target as HTMLElement).closest('button,input,select'))return;const r=box.current?.getBoundingClientRect(),p=box.current?.offsetParent?.getBoundingClientRect();if(!r||!p)return;drag.current={dx:e.clientX-r.left+p.left,dy:e.clientY-r.top+p.top};(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);};
 const onMove=(e:React.PointerEvent)=>{const d=drag.current;if(!d)return;const p=box.current?.offsetParent?.getBoundingClientRect();if(!p)return;setPos({x:Math.max(0,Math.min(p.width-120,e.clientX-d.dx)),y:Math.max(0,Math.min(p.height-40,e.clientY-d.dy))});};
 const tracks=['All','CCIE EI',...new Set(EXERCISES.map(e=>e.track))];
 const baseExercises=filter==='All'?EXERCISES:filter==='CCIE EI'?EXERCISES.filter(e=>CCIE_EI_EXERCISE_IDS.has(e.id)):EXERCISES.filter(e=>e.track===filter);
 const visibleExercises=useMemo(()=>searchExercises(query,baseExercises),[query,baseExercises]);
 if(min)return <button className={`lab-guide-pill${done?' done':''}`} style={style} onClick={()=>setMin(false)} aria-label="Open exercise panel">{ex?<><b>{pct}%</b> {ex.title}</>:<>Exercises</>}</button>;
 return <section ref={box} className="lab-guide" style={style} role="dialog" aria-label="Exercise panel">
  <header onPointerDown={onDown} onPointerMove={onMove} onPointerUp={()=>{drag.current=null;}}>
   <span className="lg-grip" aria-hidden="true">⋮⋮</span>
   <strong>{ex?ex.title:'Guided exercises'}</strong>
   <span className="lg-spacer"/>
   {ex&&<span className="lg-timer" title="Time on this exercise">{fmtTime(now-(state?.startedAt??now))}</span>}
   <button onClick={()=>setMin(true)} aria-label="Minimize exercise panel">–</button>
   <button onClick={onClose} aria-label="Close exercise panel">×</button>
  </header>
  {!ex?<div className="lg-body">
   <SearchBar value={query} onChange={setQuery} ariaLabel="Search guided exercises" placeholder="Search 67 exercises: OSPF, VLAN, BGP, EVPN, GRE, PoE…" count={visibleExercises.length} total={baseExercises.length} compact onEnterFirst={()=>visibleExercises[0]&&onStart(visibleExercises[0])}/>
   <p className="fine">{filter==='CCIE EI'?'CCIE Enterprise Infrastructure v1.1/v1.2: practice each of the 16 blueprint protocols in isolation, or launch the full 23-node multi-layer capstone.':'Each exercise loads a starting topology and checks your work live. Configure with the CLI, the Config tab or the Desktop.'}</p>
   <div className="lg-filters" role="group" aria-label="Exercise tracks">{tracks.map(t=><button key={t} aria-pressed={filter===t} onClick={()=>setFilter(t)}>{t}</button>)}</div>
   <ol className="lg-catalog">{visibleExercises.map(e=><li key={e.id}><button onClick={()=>onStart(e)} aria-label={`Start ${e.title}`}>
    <span className="lg-level" style={{background:LEVEL_COLOR[e.level]}}>{e.level}</span><strong>{e.title}</strong><small>{e.summary}</small><span className="lg-meta">{e.track} · {e.tasks.length} tasks · ~{e.minutes} min</span></button></li>)}
    {!visibleExercises.length&&EXERCISES.length>0&&<li className="atlas-search-empty"><span>No exercises match “{query}”{filter!=='All'?` in ${filter}`:''}.</span><button type="button" onClick={()=>{setQuery('');if(filter!=='All')setFilter('All');}}>Clear filter</button></li>}
    {!EXERCISES.length&&<li className="fine">Exercises are loading in the next build.</li>}</ol>
  </div>:<div className="lg-body">
   <div className="lg-progress" aria-label={`Completion ${pct}%`}><div><span style={{width:`${pct}%`}}/></div><b>{pct}%</b><small>{got}/{total} pts</small></div>
   {ex.concept&&pct===0&&<p className="lg-concept"><b>What you'll learn:</b> {ex.concept}</p>}
   {done&&<div className="lg-done" role="status"><strong>Activity complete</strong><p>{ex.debrief??'Every check passes. Nice work.'}</p>{(()=>{const i=EXERCISES.indexOf(ex),n=EXERCISES[i+1];return n?<button className="primary" onClick={()=>onStart(n)}>Next: {n.title}</button>:null;})()}{onCheckYourself&&(()=>{const n=checkYourself?.(ex)??0;return n?<button onClick={()=>onCheckYourself(ex)}>Check yourself: {n===1?'1 question':`${n} questions`}</button>:null;})()}</div>}
   <ol className="lg-tasks">{results.map(({t,r},i)=>{const open=t.id===selId,hinted=state?.hints?.includes(t.id),shown=state?.revealed?.includes(t.id);return <li key={t.id} className={`${r.ok?'ok':''}${open?' open':''}${flash===t.id?' flash':''}`}>
    <button className="lg-task-head" onClick={()=>{if(state)setState({...state,selected:open?undefined:t.id});if(t.focus)onFocus(t.focus);}} aria-expanded={open}><span className="lg-check" aria-hidden="true">{r.ok?'✓':i+1}</span><span>{t.title}</span></button>
    {open&&<div className="lg-task-body">
     {t.why&&<p className="lg-why">{t.why}</p>}
     {!r.ok&&r.detail&&<p className="lg-detail">{r.detail}</p>}
     {!r.ok&&t.ghost&&[t.ghost.a,t.ghost.b].some(e=>{const d=board.devices.find(x=>x.id===e.device);return d&&cageOf(d,e.port);})&&<FitModeSwitch/>}
     {r.ok&&<p className="lg-okline">Passed{r.detail?` — ${r.detail}`:''}</p>}
     <div className="lg-actions">
      {t.hint&&!r.ok&&<button onClick={()=>setState(state?{...state,hints:[...new Set([...(state.hints??[]),t.id])]}:null)}>Hint</button>}
      {t.solution&&!r.ok&&<button onClick={()=>setState(state?{...state,revealed:[...new Set([...(state.revealed??[]),t.id])]}:null)}>Show answer</button>}
      {t.focus&&<button onClick={()=>onFocus(t.focus!)}>Go to device</button>}
      {t.focus&&onShow3D&&<button className={in3D?'on3d':''} onClick={()=>onShow3D(t)} title="Fly the 3D camera to this step">{in3D?'Focus in 3D':'Show in 3D'}</button>}
     </div>
     {open&&!r.ok&&!hinted&&help==='hint'&&t.hint&&<p className="lg-nudge">Stuck? The hint points you at the next thing to check. <button onClick={()=>setState(state?{...state,hints:[...new Set([...(state.hints??[]),t.id])]}:null)}>Show hint</button></p>}
     {open&&!r.ok&&!shown&&help==='answer'&&t.solution&&<p className="lg-nudge">Still not passing — compare your work with the model answer. <button onClick={()=>setState(state?{...state,revealed:[...new Set([...(state.revealed??[]),t.id])]}:null)}>Show answer</button></p>}
     {hinted&&t.hint&&<p className="lg-hint">💡 {t.hint}</p>}
     {shown&&t.solution&&t.solution.map((s,k)=><div key={k} className="lg-sol"><div className="lg-sol-head"><span>{s.mode==='cli'?'CLI':s.mode==='host'?'Command prompt':'Steps'} · {board.devices.find(d=>d.id===s.device)?.name??s.device}</span>{s.mode!=='ui'&&!r.ok&&<button onClick={()=>onRunSolution(s)}>Run it</button>}{s.mode==='ui'&&!r.ok&&(UI_SOLVERS as Record<string,Record<string,(b:Board)=>Board>>)[ex.id]?.[t.id]&&<button onClick={()=>onApplyBoard((UI_SOLVERS as Record<string,Record<string,(b:Board)=>Board>>)[ex.id][t.id](board),`Did it for you: ${t.title}`)}>Do it for me</button>}</div><pre>{s.lines.join('\n')}</pre></div>)}
    </div>}
   </li>;})}</ol>
   <div className="lg-foot"><button onClick={()=>{if(window.confirm('Restart this exercise? Your current topology will be replaced (Ctrl+Z brings it back).'))onStart(ex);}}>Restart</button><button onClick={()=>setState(null)}>All exercises</button></div>
  </div>}
 </section>;
}

/** Catalog page for the Guided exercises tab: a numbered learning path by stage, with progress and the next activity. */
export function ExerciseCatalog({onOpen}:{onOpen:(id:string)=>void}){
 const [query,setQuery]=useState(''),[lvl,setLvl]=useState<string>('All');
 const stages=catalogStages();
 let prog:Record<string,{completedAt?:number;best?:number}>={};try{prog=JSON.parse(localStorage.getItem('network-atlas-progress-v1')||'{}').exercises??{};}catch{prog={};}
 const all=stages.flatMap(s=>s.exercises),next=all.find(e=>!prog[e.id]?.completedAt);
 const doneN=all.filter(e=>prog[e.id]?.completedAt).length;
 const base=useMemo(()=>lvl==='All'?all:all.filter(e=>e.level===lvl),[lvl,all]);
 const ranked=useMemo(()=>searchExercises(query,base),[query,base]);
 const matchingIds=useMemo(()=>new Set(ranked.map(e=>e.id)),[ranked]);
 const ccieMatches=useMemo(()=>searchCcieTechnologies(query).filter(t=>lvl==='All'||all.find(e=>e.id===t.exerciseId)?.level===lvl),[query,lvl,all]);
 const capstoneMatches=useMemo(()=>(lvl==='All'||lvl==='Advanced')&&(!query.trim()||matchSearch(query,'CCIE Enterprise Infrastructure v1.2 Full-Stack Lab','23-node capstone ospf eigrp bgp mpls vxlan evpn mst lacp hsrp gre ipsec nat qos')>=0),[query,lvl]);
 const firstMatch=ranked[0];
 let n=0;
 return <section className="ex-catalog" aria-label="Guided exercise catalog">
  <header><h2>Guided exercises</h2><p>A step-by-step path from your first switch to a data center. Each activity opens beside your topology with live checks, hints and model answers. New to networking? Start with <b>Zero to network</b>.</p>
   <div style={{display:'grid',gap:8,maxWidth:860,marginBottom:8}}>
    <SearchBar value={query} onChange={setQuery} ariaLabel="Search guided exercise catalog" placeholder="Search all 67 guided exercises & 16 CCIE EI protocol labs (OSPF, VLAN, LACP, BGP, EVPN, GRE, DHCP, IPv6)…" count={ranked.length} total={base.length} onEnterFirst={()=>firstMatch&&onOpen(firstMatch.id)}/>
    <div className="lg-filters" role="group" aria-label="Filter by difficulty">
     {(['All','Starter','Core','Advanced','Data center'] as const).map(l=><button key={l} type="button" aria-pressed={lvl===l} onClick={()=>setLvl(l)}>{l==='All'?'All levels':l}</button>)}
    </div>
   </div>
   <div className="ex-progress"><div className="sk-bar"><span style={{width:`${Math.round(doneN/Math.max(1,all.length)*100)}%`}}/></div><span>{doneN} of {all.length} complete</span>{next&&<button className="primary" onClick={()=>onOpen(next.id)}>{doneN?'Continue':'Start'}: {next.title}</button>}</div></header>
  {(ccieMatches.length>0||capstoneMatches)&&<div className="ex-track" aria-label="CCIE Enterprise Infrastructure 16-technology track">
   <h3><span className="ex-stage-n">EI</span>CCIE Enterprise Infrastructure v1.2 — 16 Protocol Labs &amp; 23-Node Capstone<small>{CCIE_EI_TECHNOLOGIES.filter(t=>prog[t.exerciseId]?.completedAt).length}/16</small></h3>
   <p className="fine" style={{margin:'0 0 10px'}}>Single out and master each of the 16 CCIE EI v1.1/v1.2 blueprint technologies in its own focused topology, or test everything together in the 23-node full-stack lab (also available fully working under <b>File ▸ Load lab ▸ CCIE Enterprise Infrastructure v1.2</b>).</p>
   <div className="ex-grid">
    {ccieMatches.map(t=>{
     const ti=CCIE_EI_TECHNOLOGIES.indexOf(t);
     const done=Boolean(prog[t.exerciseId]?.completedAt);
     return <button key={t.id} className={`ex-card${done?' done':''}`} onClick={()=>onOpen(t.exerciseId)} aria-label={`Practice ${t.name}: open focused lab`}>
      <span className="ex-num">{done?'✓':ti+1}</span>
      <span className="lg-level" style={{background:'#1e5b88'}}>{t.domain}</span>
      <strong>{t.name}</strong>
      <small>{t.blurb}</small>
      <span className="lg-meta">Single-protocol lab · Click to practice</span>
     </button>;
    })}
    {capstoneMatches&&<button className={`ex-card${prog[CCIE_EI_CAPSTONE_ID]?.completedAt?' done':''}`} onClick={()=>onOpen(CCIE_EI_CAPSTONE_ID)} aria-label="Open CCIE Enterprise Infrastructure v1.2 23-Node Full-Stack Lab">
     <span className="ex-num">{prog[CCIE_EI_CAPSTONE_ID]?.completedAt?'✓':'★'}</span>
     <span className="lg-level" style={{background:'#6b43bf'}}>23-Node Capstone</span>
     <strong>CCIE Enterprise Infrastructure v1.2 — Full-Stack Lab</strong>
     <small>ISP-R1 · WAN-R1/R2 · FW-1/FW-2 (GRE+IPsec) · CORE-R1..R4 (iBGP/MPLS) · DISTR-R1..R4 (OSPF/EIGRP/EVPN/HSRP) · ACCESS-SW1..SW4 (LACP/MST) · VLANs 10–60</small>
     <span className="lg-meta">5 multi-layer tasks · ~45 min</span>
    </button>}
   </div>
  </div>}
  {stages.map((st,si)=>{
   const sd=st.exercises.filter(e=>prog[e.id]?.completedAt).length;
   const shownEx=st.exercises.filter(e=>{n++;return matchingIds.has(e.id);});
   if(!shownEx.length)return null;
   return <div key={st.stage} className="ex-track"><h3><span className="ex-stage-n">{si+1}</span>{st.stage}<small>{sd}/{st.exercises.length}</small></h3><div className="ex-grid">{shownEx.map(e=>{const idxNum=all.indexOf(e)+1;const done=Boolean(prog[e.id]?.completedAt),isNext=next?.id===e.id;return <button key={e.id} className={`ex-card${done?' done':''}${isNext?' next':''}`} onClick={()=>onOpen(e.id)} aria-label={`Open ${e.title} in Network Builder`}>
    <span className="ex-num">{done?'✓':idxNum}</span><span className="lg-level" style={{background:LEVEL_COLOR[e.level]}}>{e.level}</span><strong>{e.title}</strong><small>{e.summary}</small><span className="lg-meta">{e.tasks.length} tasks · ~{e.minutes} min{isNext?' · Up next':''}</span></button>;})}</div></div>;
  })}
  {matchingIds.size===0&&ccieMatches.length===0&&!capstoneMatches&&<div className="atlas-search-empty"><span>No guided exercises match “{query}”{lvl!=='All'?` (${lvl})`:''}.</span><button type="button" onClick={()=>{setQuery('');setLvl('All');}}>Clear filter</button></div>}
 </section>;
}
