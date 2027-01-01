import {useEffect,useMemo} from 'react';
import type {Board} from '../board';
import type {GuideStep,GuideTarget} from '../learn/howto';
import type {LearnerLevel} from '../learn/levels';
import {explainStepFailure,layerNum,type Fault,type Diagnosis,type RenderedFix} from '../learn/guidedFix';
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
