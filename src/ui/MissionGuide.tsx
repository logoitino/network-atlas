import {useEffect,useMemo,useRef,useState} from 'react';
import type {Board} from '../board';
import type {LearnerLevel} from '../learn/levels';
import type {GuideTarget} from '../learn/howto';
import {mission,startMission,milestoneState,doThisStep,missionDone,boardOf,syncBoard,showMe,explain,newStuck,noteProgress,noteCliError,noteCheckFail,stuckReason,nextHelp,narrate,whyNotWorking,cliFor,prepareAll,setGuidance,stepView,revealHint,coachFailure,coachCheck,type MissionRun,type Help,type Walk,type Guidance,type RefusedCoaching,type CheckCoaching} from '../learn/mission';
import {onCliFailure} from '../cli/failure';
import './mission-guide.css';

type Props={board:Board;level?:LearnerLevel;mission:{id:string;title?:string;vendor?:string};onBoard:(b:Board,msg:string)=>void;onShow?:(t:GuideTarget|{kind:'devices'|'path'|'building';ids:string[]})=>void;
 /** type CLI lines at a device (the guide's "Type it") */onType?:(device:string,lines:string[])=>void;onDoIt?:(stepTitle:string)=>void;onClose?:()=>void;
 /** increments whenever the learner's CLI refuses a line (stuck detection) */cliErrorCount?:number;onReflect?:(missionId:string,milestoneId:string,line:string)=>void;
 /** starting guidance level (the learner can switch any time) */guidance?:Guidance;
 /** every mistake (refused line, failed checkpoint) as a lesson for the Academy journal — the host persists it (logMistake) */onMistake?:(missionId:string,lesson:string)=>void};
/** v46 Mission Guide: milestones of a hard build, one smallest next step at a time, with checkpoint, Show me, Do this step,
    Explain, escalating help when stuck, "what unblocks the most" and a narrated design tour. */
const LEVELS:{id:Guidance;label:string;tip:string}[]=[{id:'guided',label:'Guided',tip:'Exact commands with the reason for every line'},{id:'hints',label:'Hints',tip:'No commands shown — ask for a hint when you need one'},{id:'solo',label:'Solo',tip:'Only the milestone checks'}];
export function MissionGuide({board,level='beginner',mission:mref,onBoard,onShow,onType,onDoIt,onClose,cliErrorCount=0,onReflect,guidance:g0,onMistake}:Props){
 const m=mission(mref.id);const [run,setRun]=useState<MissionRun|null>(null);const [help,setHelp]=useState<Help|null>(null);const [stuck,setStuck]=useState(newStuck());const [tour,setTour]=useState<number|null>(null);const [note,setNote]=useState<string|null>(null);const [why,setWhy]=useState(false);const [walk,setWalk]=useState<Walk|null>(null);const [showPrep,setShowPrep]=useState(false);
 const [refused,setRefused]=useState<RefusedCoaching|null>(null);const [checkCoach,setCheckCoach]=useState<CheckCoaching|null>(null);
 useEffect(()=>{if(!m)return;const r=startMission(m.id,Date.now(),{...(mref.vendor?{vendor:mref.vendor}:{}),...(g0?{guidance:g0}:{})});setRun(r);onBoard(boardOf(r),`Mission: ${m.title}`);setStuck(newStuck());},[m?.id,mref.vendor]);// eslint-disable-line react-hooks/exhaustive-deps
 // learner edits in the workspace count: keep the mission's board in step with the canvas
 useEffect(()=>{if(run&&!missionDone(run)&&boardOf(run)!==board)setRun(syncBoard(run,board));},[board]);// eslint-disable-line react-hooks/exhaustive-deps
 const prevErr=useRef(cliErrorCount);useEffect(()=>{if(cliErrorCount>prevErr.current)setStuck(s=>noteCliError(s));prevErr.current=cliErrorCount;},[cliErrorCount]);
 const st=useMemo(()=>run&&!missionDone(run)?milestoneState(run,run.current):null,[run,board]);
 useEffect(()=>{if(st)setStuck(s=>noteProgress(s,st.steps.done));},[st?.steps.done]);// eslint-disable-line react-hooks/exhaustive-deps
 const [now,setNow]=useState(Date.now());useEffect(()=>{const h=window.setInterval(()=>setNow(Date.now()),15000);return()=>window.clearInterval(h);},[]);
 const runRef=useRef(run);runRef.current=run;
 // refused lines anywhere in the console: the device's error + recovery + what the line was for, logged once as a lesson
 useEffect(()=>onCliFailure(f=>{const r=runRef.current;if(!r||missionDone(r))return;const c=coachFailure(f,{run:r,level});setRefused(c);if(m)onMistake?.(m.id,c.lesson);}),[m?.id,level]);// eslint-disable-line react-hooks/exhaustive-deps
 const gl:Guidance=run?.guidance??'guided';
 const reason=stuckReason(stuck,now,gl);
 const failCheck=(r:MissionRun)=>{const k=coachCheck(r,level);setCheckCoach(k);setWalk(k.walk??null);setHelp(null);if(m)onMistake?.(m.id,k.lesson);};
 if(!m)return null;if(!run)return <section className="msn"><p>Preparing the mission…</p></section>;
 const total=run.defs.length;
 if(missionDone(run))return <section className="msn" aria-label="Mission complete"><header><h3>{m.title}</h3>{onClose&&<button className="msn-x" onClick={onClose} aria-label="Close">×</button>}</header>
  <p className="msn-win">Mission complete. {total} milestones, every checkpoint green.</p><h4>What you learned</h4><ol>{run.learned.map((l,i)=><li key={i}>{l}</li>)}</ol></section>;
 const step=st?.next;const m2=run.defs[run.current]??run.defs[0];const cli=step?cliFor(run,step):undefined;const ex=step&&why?explain(run,step,level):null;const stops=tour!==null?narrate(board,level):[];
 const sv=step?stepView(run,step,level):undefined;
 return <section className="msn" aria-label={`Mission ${m.title}`}><header><h3>{m.title}</h3>{onClose&&<button className="msn-x" onClick={onClose} aria-label="Close">×</button>}</header>
  <div className="msn-levels" role="radiogroup" aria-label="How much help">{LEVELS.map(x=><button key={x.id} role="radio" aria-checked={gl===x.id} className={gl===x.id?'on':''} title={x.tip} onClick={()=>setRun(setGuidance(run,x.id))}>{x.label}</button>)}</div>
  <ol className="msn-rail" aria-label="Milestones">{run.defs.map((x,i)=><li key={x.id} className={i<run.current?'done':i===run.current?'now':''} title={x.title}><span>{i<run.current?'✓':i+1}</span></li>)}</ol>
  {st&&<div className="msn-card"><p className="msn-kicker">Milestone {run.current+1} of {total}</p><h4>{st.title}</h4><p className="msn-goal">{st.goal}</p><p className="msn-why">{st.why}</p>
   <div className="msn-progress" role="progressbar" aria-valuenow={st.steps.done} aria-valuemax={st.steps.total}><i style={{width:`${st.steps.total?100*st.steps.done/st.steps.total:100}%`}}/></div>
   {m2.prep&&step?<div className="msn-prep"><p>{st.steps.total-st.steps.done} preparation steps left: racking, cabling, labels and each device’s name, users and management.</p>
     <div className="msn-actions"><button className="primary" onClick={()=>{const r=prepareAll(run);setRun(r);onBoard(boardOf(r),'Devices prepared');setHelp(null);}}>Prepare the devices for me</button><button className="msn-link" onClick={()=>setShowPrep(x=>!x)} aria-expanded={showPrep}>{showPrep?'Hide the steps':'I’ll do it myself'}</button></div>
     {run.defs[run.current+1]&&<p className="msn-then">Then: <b>{run.defs[run.current+1].title}</b></p>}</div>:null}
   {step&&gl==='solo'&&!m2.prep?<div className="msn-solo"><p className="msn-kicker">Solo</p><p>Build this milestone your way. When you think it is done, check it.</p><div className="msn-actions"><button className="primary" onClick={()=>{const s2=milestoneState(run,run.current);if(s2.done){setCheckCoach(null);setNote('Checkpoint green — well done.');}else failCheck(run);}}>Check my setup</button></div></div>
   :step&&(!m2.prep||showPrep)?<div className="msn-next"><p className="msn-kicker">Next</p><p><b>{step.title}</b></p>
     {gl==='hints'&&sv&&<p className="msn-concept">{sv.concept}</p>}
     {cli&&sv?.lines&&<ol className="msn-lines" aria-label={`Commands for ${cli.deviceName}`}>{sv.lines.map((l,i)=><li key={i} className={l.kind==='password'?'msn-pw':''}><code>{l.kind==='password'?`${l.text}   ← enable secret (lab)`:l.text}</code>{l.why&&<small>{l.why}</small>}</li>)}</ol>}{(gl==='guided'||sv?.lines)&&step.do.ui&&<ul>{step.do.ui.slice(0,6).map(u=><li key={u}>{u}</li>)}{step.do.ui.length>6&&<li className="fine">…and {step.do.ui.length-6} more</li>}</ul>}
     {gl==='hints'&&sv&&sv.hintStage<2&&<div className="msn-actions"><button className="primary" onClick={()=>setRun(revealHint(run,step.id))}>{sv.hintStage===0?'Hint':'Show the command'}</button>{onShow&&<button className="msn-link" onClick={()=>{const t=showMe(run,step);if(t)onShow(t);}}>Show me where</button>}</div>}
     {(gl==='guided'||sv?.canDoIt)&&<div className="msn-actions">{cli&&onType&&gl==='guided'?<button className="primary" onClick={()=>onType(cli.device,step.do.cli!.lines)}>Type it</button>:<button className="primary" onClick={()=>{const r=doThisStep(run);setRun(r.run);onBoard(boardOf(r.run),r.did?`Done for you: ${r.did}`:'Next milestone');if(r.did)onDoIt?.(r.did);setHelp(null);}}>Do this step</button>}
      {onShow&&<button className="msn-link" onClick={()=>{const t=showMe(run,step);if(t)onShow(t);}}>Show me</button>}
      {cli&&onType&&<button className="msn-link" onClick={()=>{const r=doThisStep(run);setRun(r.run);onBoard(boardOf(r.run),r.did?`Done for you: ${r.did}`:'Next milestone');if(r.did)onDoIt?.(r.did);setHelp(null);}}>Do it for me</button>}
      <button className="msn-link" onClick={()=>setWhy(w=>!w)} aria-expanded={why}>Explain</button></div>}
     {ex&&<div className="msn-explain"><p>{ex.why}</p>{ex.chips.map(c=><p key={c.title}><b>{c.title}.</b> {c.why}</p>)}</div>}</div>
   :!step?<div className="msn-check"><p className="msn-kicker">Checkpoint</p><ul>{st.checks.map(c=><li key={c.id} className={c.ok?'ok':'bad'}>{c.ok?'✓':'✕'} {c.label}{!c.ok&&<small> — {c.detail}</small>}</li>)}</ul>
     {st.done?<button className="primary" onClick={()=>{const md=run.defs[run.current];const r=doThisStep(run);setRun(r.run);if(r.learned){setNote(r.learned);onReflect?.(m.id,md.id,r.learned);}const nb=boardOf(r.run,Math.min(r.run.current,total-1));if(nb!==board)onBoard(nb,'Next milestone');}}>Continue ▸</button>
      :<button onClick={()=>{failCheck(run);setStuck(s=>noteCheckFail(s,st.id));}}>Why isn’t it working?</button>}</div>:null}
  </div>}
  {refused&&<div className="msn-coach is-refused" role="status"><p className="msn-kicker">That line was refused on {refused.deviceName}</p><pre>{refused.line}{'\n'}{refused.error}</pre>
   {refused.recovery?.equivalent?<p>{refused.recovery.note??'On this device it is:'} <code>{refused.recovery.equivalent.join(' · ')}</code></p>:refused.recovery?.didYouMean?<p>Did you mean <code>{refused.recovery.didYouMean}</code>?</p>:null}
   {refused.recovery?.hint&&<p>{refused.recovery.hint}</p>}{refused.note&&<p>{refused.note}</p>}<p><b>What it was for:</b> {refused.intent}</p>{refused.expected&&<p><b>This step’s line here:</b> <code>{refused.expected}</code></p>}
   {refused.block&&gl!=='solo'&&<details open={refused.block.length<=4}><summary>{refused.block.length<=4?'Which of these did you mean?':`This step’s lines on ${refused.deviceName} (${refused.block.length})`}</summary><pre>{refused.block.join('\n')}</pre></details>}
   <div className="msn-actions">{refused.typeLines&&onType&&gl!=='solo'&&<button className="primary" onClick={()=>onType(refused.device,refused.typeLines!)}>Type the right line</button>}<button className="msn-link" onClick={()=>setRefused(null)}>Got it</button></div></div>}
  {checkCoach&&<div className="msn-coach is-check" role="status"><p className="msn-kicker">Why the check failed</p><p>{checkCoach.text}</p>
   {checkCoach.fix?.map(f=><div key={f.device}><p><b>Fix on {f.deviceName}:</b></p><pre>{f.lines.join('\n')}</pre>{onType&&gl!=='solo'&&<button onClick={()=>onType(f.device,f.lines)}>Type the fix</button>}</div>)}
   <div className="msn-actions"><button className="msn-link" onClick={()=>setCheckCoach(null)}>Got it</button></div></div>}
  {walk&&<PacketWalk walk={walk} onShow={onShow}/>}
  {note&&<p className="msn-learned" role="status">✦ {note}</p>}
  {(reason||help)&&<div className="msn-help" role="status">{help?<p>{help.text}</p>:<p>Looks like this one is tricky. Want a hand?</p>}
   <div className="msn-actions">{help?.target&&onShow&&<button onClick={()=>onShow(help.target!)}>Show me</button>}{help?.level==='do'?<button onClick={()=>{const r=doThisStep(run);setRun(r.run);onBoard(boardOf(r.run),r.did?`Done for you: ${r.did}`:'');setHelp(null);}}>Do it</button>
    :<button onClick={()=>{const h=nextHelp(run,stuck);if(h.help)setHelp(h.help);setStuck(h.stuck);}}>{help?'More help':'Yes, please'}</button>}<button onClick={()=>{setHelp(null);setStuck(newStuck(Date.now(),st?.steps.done??0));}}>Not now</button></div></div>}
  <div className="msn-foot"><button onClick={()=>setTour(t=>t===null?0:null)}>{tour===null?'Walk me through this design':'End the tour'}</button></div>
  {tour!==null&&stops[tour]&&<div className="msn-tour" aria-live="polite"><p className="msn-kicker">{stops[tour].layer.toUpperCase()} · {tour+1}/{stops.length}</p><h4>{stops[tour].title}</h4><p>{stops[tour].text}</p>{stops[tour].walk&&<PacketWalk walk={stops[tour].walk!} onShow={onShow}/>}
   <div className="msn-actions">{onShow&&<button onClick={()=>onShow(stops[tour].focus)}>Show me</button>}<button disabled={tour===0} onClick={()=>setTour(tour-1)}>Back</button><button disabled={tour>=stops.length-1} onClick={()=>setTour(tour+1)}>Next</button></div></div>}
 </section>;
}

/** The packet walk: one row per step with its layer badge; the failing hop is highlighted with its reason; each row focuses the path. */
export function PacketWalk({walk,onShow}:{walk:Walk;onShow?:Props['onShow']}){
 return <div className="msn-walk"><p className="msn-kicker">{walk.ok?'Packet walk':'Packet walk — where it stops'}</p><ol>{walk.steps.map(s=><li key={s.n} className={!s.ok?'bad':walk.failAt&&s.n>walk.failAt?'after':''}>
  <button onClick={()=>onShow?.(s.focus)} aria-label={`Show step ${s.n} on ${s.deviceName}`}><span className={`msn-badge l-${s.layer}`}>{s.badge}</span><span className="msn-step"><b>{s.deviceName}</b> {s.text}</span></button></li>)}</ol>
  <p className="msn-sum">{walk.summary}</p></div>;
}
