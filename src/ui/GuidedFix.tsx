import {useEffect,useMemo,useState} from 'react';
import type {Board} from '../board';
import type {GuideStep,GuideTarget} from '../learn/howto';
import type {LearnerLevel} from '../learn/levels';
import {explainStepFailure,expectations,startFixWalk,recheckFixWalk,applyCurrentFix,fixWalkSuccess,renderFix,faultWhy,GOAL_KINDS,goalFromForm,goalLabel,layerNum,intendedBlock,notIntended,type Goal,type Fault,type Diagnosis,type FixWalk,type RenderedFix} from '../learn/guidedFix';
import './guided-fix.css';

type Hooks={/** the diagnosis behind what is shown (path drawing) */onDiagnosis?:(d:Diagnosis,f?:Fault)=>void;/** highlight a target on the map / faceplate / menu (highlight.ts showTarget) */onShow?:(t:GuideTarget)=>void;
 /** type these lines into the device's console (or the host's shell) so the learner watches it */onType?:(device:string,lines:string[])=>void;onBoard:(b:Board,msg:string)=>void};

function FixBlock({fix,onType,onApply}:{fix:RenderedFix;onType?:Hooks['onType'];onApply?:()=>void}){
 return <div className="gf-fix"><p className="gf-fix-label"><b>Fix:</b> {fix.label}</p>
  {fix.steps.map((s,i)=><div key={i} className="gf-fix-step">{s.deviceName&&<span className="gf-dev">{s.deviceName}</span>}
   {s.kind==='cli'?<pre>{s.lines.join('\n')}</pre>:s.kind==='gui'?<ol>{s.lines.map(l=><li key={l}>{l}</li>)}</ol>:<p className="fine">{s.note}</p>}
   {s.kind==='cli'&&onType&&<button onClick={()=>onType(s.device,s.lines)}>Type it</button>}{s.verify.length>0&&<span className="fine"> Check with: <code>{s.verify[0]}</code></span>}</div>)}
  {fix.canApply&&onApply&&<button className="primary" onClick={onApply}>Fix it for me</button>}</div>;
}
/** Guide step card, below a failed Check: "Why it failed" — the first fault (level-aware), Show me, the fix, Re-check. */
export function WhyItFailed({board,step,detail,level='beginner',onRecheck,...h}:Hooks&{board:Board;step:GuideStep;detail:string;level?:LearnerLevel;onRecheck:()=>void}){
 const x=useMemo(()=>{try{return explainStepFailure(board,step,detail,level);}catch{return undefined;}},[board,step,detail,level]);
 useEffect(()=>{if(x?.diagnosis)h.onDiagnosis?.(x.diagnosis,x.fault);},[x]); // eslint-disable-line react-hooks/exhaustive-deps
 if(!x)return null;
 if(!x.fault)return <section className="gf-why" aria-label="Why it failed"><h4>Why it failed</h4><p>{x.why}</p>
  {x.advice&&x.advice.length>0&&<><p className="gf-fix-label"><b>What to do:</b></p><ol className="gf-advice">{x.advice.map(a=><li key={a}>{a}</li>)}</ol></>}
  <div className="gf-actions">{x.target&&h.onShow&&<button onClick={()=>h.onShow!(x.target!)}>Show me</button>}<button onClick={onRecheck}>Re-check</button></div></section>;
 const f=x.fault;
 return <section className="gf-why" aria-label="Why it failed"><h4>Why it failed</h4>
  {x.goalLabel&&<p className="fine">Expected: {x.goalLabel}</p>}
  <p className="gf-title"><span className={`gf-layer l${layerNum(f.layer)}`}>L{layerNum(f.layer)}</span> {f.title}</p><p>{x.why}</p>
  {f.evidence.length>0&&level!=='beginner'&&<ul className="gf-evidence">{f.evidence.slice(0,3).map(e=><li key={e}><code>{e}</code></li>)}</ul>}
  <div className="gf-actions">{f.targets[0]&&h.onShow&&<button onClick={()=>h.onShow!(f.targets[0])}>Show me</button>}<button onClick={onRecheck}>Re-check</button></div>
  {x.fix&&<FixBlock fix={x.fix} onType={h.onType} onApply={f.fix?.apply?()=>{h.onBoard(f.fix!.apply!(board),`Fixed: ${f.title}`);window.setTimeout(onRecheck,50);}:undefined}/>}
  {x.more>0&&<p className="fine">{x.more} more thing{x.more===1?'':'s'} to look at after this one.</p>}
 </section>;
}
/** Reusable (not mounted by default — UX owns the docked Check panel): "Check my setup" — what we think you expect (+ your own "I expect…" goals), then one fault at a time with
    Show me / the fix / Fix it for me / Re-check, ending in a success card. */
export function CheckMySetup({board,level='beginner',goals,onGoals,onClose,...h}:Hooks&{board:Board;level?:LearnerLevel;goals?:{goal:Goal;label:string}[];onGoals?:(g:{goal:Goal;label:string}[])=>void;onClose?:()=>void}){
 const exp=useMemo(()=>{try{return expectations(goals?{...board,goals} as Board:board);}catch{return [];}},[board,goals]);
 const [off,setOff]=useState<Set<string>>(new Set()),[walk,setWalk]=useState<FixWalk|null>(null),[kind,setKind]=useState<Goal['kind']>('reach'),[form,setForm]=useState<Record<string,string>>({});
 const key=(g:Goal)=>JSON.stringify(g);const chosen=exp.filter(e=>!off.has(key(e.goal)));
 const devs=board.devices.filter(d=>d.kind!=='patch'&&d.kind!=='power');const pick=(k:string)=>k==='host'?devs.filter(d=>['workstation','server','phone'].includes(d.kind)):k==='router'?devs.filter(d=>['router','switch','firewall'].includes(d.kind)):devs;
 const addGoal=()=>{const g=goalFromForm(kind,form);if(!g)return;onGoals?.([...(goals??[]),{goal:g,label:goalLabel(board,g)}]);setForm({});};
 const done=walk?fixWalkSuccess(walk):undefined,f=walk?.current?.fault,fix=f?renderFix(board,f):undefined;
 useEffect(()=>{const d=walk?.current?walk.results[walk.current.goalIdx]:undefined;if(d)h.onDiagnosis?.(d,walk!.current!.fault);},[walk]); // eslint-disable-line react-hooks/exhaustive-deps
 return <section className="gf-check" aria-label="Check my setup"><header><h3>Check my setup</h3>{onClose&&<button className="plab-close" onClick={onClose} aria-label="Close">×</button>}</header>
  {!walk&&<>
   <p className="fine">What should work on this network? Untick anything you don't expect, or add your own.</p>
   <ul className="gf-goals">{exp.map(e=><li key={key(e.goal)}><label><input type="checkbox" checked={!off.has(key(e.goal))} onChange={ev=>{const n=new Set(off);if(ev.target.checked)n.delete(key(e.goal));else n.add(key(e.goal));setOff(n);}}/> {e.label}</label><small> — {e.why}</small></li>)}</ul>
   {onGoals&&<details className="gf-builder"><summary>I expect…</summary>
    <select aria-label="Expectation" value={kind} onChange={e=>{setKind(e.target.value as Goal['kind']);setForm({});}}>{GOAL_KINDS.map(k=><option key={k.kind} value={k.kind}>{k.label}</option>)}</select>
    {GOAL_KINDS.find(k=>k.kind===kind)!.fields.map(fl=>fl.pick==='text'||fl.pick==='number'?<input key={fl.key} aria-label={fl.label} placeholder={fl.label} value={form[fl.key]??''} onChange={e=>setForm({...form,[fl.key]:e.target.value})}/>
     :fl.pick==='goal'?<select key={fl.key} aria-label={fl.label} value={form[fl.key]??''} onChange={e=>setForm({...form,[fl.key]:e.target.value})}><option value="">{fl.label}…</option>{exp.map((x,i)=><option key={i} value={String(i)}>{x.label}</option>)}</select>
     :<select key={fl.key} aria-label={fl.label} value={form[fl.key]??''} onChange={e=>setForm({...form,[fl.key]:e.target.value})}><option value="">{fl.label}…</option>{pick(fl.pick).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select>)}
    <button onClick={addGoal}>Add</button></details>}
   <button className="primary" disabled={!chosen.length} onClick={()=>setWalk(startFixWalk(board,chosen,undefined,[...off]))}>Check {chosen.length} expectation{chosen.length===1?'':'s'}</button></>}
  {walk&&!done&&<>
   <ul className="gf-results">{walk.results.map((r,i)=><li key={i} className={r.ok?'ok':r.blockedOnPurpose?'info':i===walk.current?.goalIdx?'on':'bad'}>{r.ok?'✓':r.blockedOnPurpose?'?':'✕'} {r.label}{r.blockedOnPurpose&&<span className="gf-intended"> — {r.summary} <button onClick={()=>{const k=intendedBlock(r.goal);if(k&&onGoals){onGoals([...(goals??[]),{goal:k.goal,label:goalLabel(board,k.goal)}]);setWalk(w=>w?{...w,results:w.results.map((x,j)=>j===i?{...x,ok:true,blockedOnPurpose:false,summary:'Blocked on purpose (you said so)'}:x)}:w);}}}>Yes, intended</button> <button onClick={()=>setWalk(notIntended(walk,i,board))}>No, it should work</button></span>}</li>)}</ul>
   {f&&<article className="gf-fault"><p className="gf-title"><span className={`gf-layer l${layerNum(f.layer)}`}>L{layerNum(f.layer)}</span> {f.title}</p><p>{faultWhy(f,level,board)}</p>
    {level!=='beginner'&&f.evidence.length>0&&<ul className="gf-evidence">{f.evidence.slice(0,3).map(e=><li key={e}><code>{e}</code></li>)}</ul>}
    <div className="gf-actions">{f.targets[0]&&h.onShow&&<button onClick={()=>h.onShow!(f.targets[0])}>Show me</button>}<button onClick={()=>setWalk(recheckFixWalk(walk,board))}>I fixed it — re-check</button></div>
    {fix&&<FixBlock fix={fix} onType={h.onType} onApply={f.fix?.apply?()=>{const r=applyCurrentFix(walk,board);h.onBoard(r.board,`Fixed: ${f.title}`);setWalk(r.walk);}:undefined}/>}
    {!fix&&<p className="fine">No automatic fix for this one — use Show me, change it on the device, then re-check.</p>}</article>}
   {!f&&<p>Some expectations still fail but no cause was found — re-check after your next change.</p>}<button onClick={()=>setWalk(null)}>Back to expectations</button></>}
  {done&&<article className="g-complete" role="status"><div className="g-badge" aria-hidden="true">✓</div><h3>{done.title}</h3><p className="g-win">{done.body}</p>
   {done.fixed.length>0&&<details><summary>What was fixed</summary><ul>{done.fixed.map(x=><li key={x}>{x}</li>)}</ul></details>}<div className="g-actions"><button onClick={()=>setWalk(null)}>Check again</button>{onClose&&<button onClick={onClose}>Close</button>}</div></article>}
 </section>;
}
