/* Hands-on swap bench: animates a field-replaceable part (optic, PSU, fan, module) through the hardware agent's
   pose stages with swapPlan's real step timings, shows its warnings first, gates optic insertion behind an
   inspect-and-clean step, and commits the board change at the stage where the real effect happens
   (cord out → PSU loses input; fibre out → link drops; rotors stop → airflow lost; insert → seated). */
import {useEffect,useRef,useState} from 'react';
import {opticPose,psuPose,fanPose,modulePose,type PartPose,type SwapPlan,type OpticStage,type PsuStage,type FanStage,type ModuleStage} from '../../poses';
import {animate,ease,reducedMotion} from '../../motion/index';

export type SwapPart='optic'|'psu'|'fan'|'module';
export interface SwapJob{id:number;part:SwapPart;dir:'remove'|'insert';deviceName:string;slotLabel:string;plan:SwapPlan;
 /** Extra warnings computed by the host (e.g. remaining PSU capacity below load). */extra:string[];
 latch?:string;opticLabel?:string}

function poseFor(part:SwapPart,stage:string,latch?:string):PartPose{
 if(part==='optic')return opticPose(stage as OpticStage,{latch:latch==='pull-tab'?'pull-tab':'bail'});
 if(part==='psu')return psuPose(stage as PsuStage,{latch:latch==='lever'||latch==='thumbscrew'?latch:'release-tab'});
 if(part==='fan')return fanPose(stage as FanStage);
 return modulePose(stage as ModuleStage);
}
/** Insertion wording: the pose tips describe removal, so arriving at a stage while inserting needs its own action. */
const INSERT_TIP:Record<SwapPart,Record<string,string>>={
 optic:{sliding:'Remove the dust plugs, check the optic matches the fibre (SR = multimode, LR/FR = single-mode) and slide it straight into the cage until it clicks.',unlatched:'Close the bail clasp (or release the pull-tab) to lock the module.','cable-out':'Mate the cleaned fibre: push the LC/MPO in until the latch clicks.',seated:'Seated and latched; watch the port LED for link.'},
 psu:{sliding:'Match the airflow colour, support the PSU and slide it in on its guides.',unlatched:'Push until it seats in the backplane — the latch clicks / lever closes / thumbscrews tighten.','cord-out':'Plug the power cord in and close the retention clip.',seated:'PSU LED green: confirm with show environment power.'},
 fan:{sliding:'Match the airflow direction and slide the fan module in.',unlatched:'Push until the release latch clicks.',seated:'Rotors spin up; status LED green.'},
 module:{sliding:'Slide the card in on its guides, supporting it underneath.','ejectors-open':'Close both ejector levers to seat it, then tighten the captive screws.',seated:'Card powers up (OIR); status LED green.'},
};
const EFFECT_STAGE:Record<SwapPart,string>={optic:'cable-out',psu:'cord-out',fan:'sliding',module:'ejectors-open'};

export function SwapBench({job,onCommit,onDone,onCancel,onSkipClean}:{job:SwapJob;onCommit:()=>void;onDone:()=>void;onCancel:()=>void;onSkipClean?:()=>void}){
 const steps=job.dir==='remove'?job.plan.steps:[...job.plan.steps].reverse();
 const warn=[...job.plan.warnings,...job.extra];
 const needsClean=job.part==='optic'&&job.dir==='insert';
 // Stop for a decision only when the warning means an outage beyond the part itself (last PSU, capacity, a live link); informational notes just show.
 const severe=job.extra.length>0||job.plan.warnings.some(w=>/only working|lose power|shut ?down/i.test(w));
 const [phase,setPhase]=useState<'confirm'|'clean'|'run'|'done'>(!job.plan.allowed?'done':severe&&job.dir==='remove'&&job.part!=='fan'?'confirm':needsClean?'clean':'run');
 const [idx,setIdx]=useState(0),[p,setP]=useState(0),committed=useRef(false),[since,setSince]=useState<number|null>(null),[,tick]=useState(0);
 const cur=poseFor(job.part,steps[Math.min(idx,steps.length-1)]?.stage??'seated',job.latch),nxt=poseFor(job.part,steps[Math.min(idx+1,steps.length-1)]?.stage??'seated',job.latch);
 // run the stage sequence with the plan's real per-step timings
 useEffect(()=>{if(phase!=='run'||!steps.length)return;
  if(idx>=steps.length-1){if(!committed.current){committed.current=true;onCommit();}setPhase('done');return;}
  const ms=Math.max(200,steps[idx+1].ms||400);
  const tw=animate(v=>setP(v),{ease:ease.inOutCubic,duration:reducedMotion()?1:ms});
  tw.done.then(()=>{const stage=steps[idx+1].stage;
   if(!committed.current&&((job.dir==='remove'&&stage===EFFECT_STAGE[job.part])||(job.dir==='insert'&&idx+1===steps.length-1))){committed.current=true;onCommit();if(job.part==='fan'&&job.dir==='remove')setSince(Date.now());}
   setP(0);setIdx(i=>i+1);});
  return ()=>tw.cancel();
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[phase,idx]);
 useEffect(()=>{if(since===null)return;const id=window.setInterval(()=>tick(n=>n+1),500);return ()=>window.clearInterval(id);},[since]);
 // interpolated pose for drawing
 const out=cur.out+(nxt.out-cur.out)*p,deg=cur.latch.deg+(nxt.latch.deg-cur.latch.deg)*p,led=p<.5?cur.led:nxt.led;
 const depth=job.part==='psu'?.34:job.part==='optic'?.07:job.part==='fan'?.14:.42,pxPerM=150/depth,bodyW=job.part==='optic'?150*.8:150;
 const cordIn=job.dir==='remove'?idx===0&&p<.5:idx>=steps.length-2&&p>.5||phase==='done'&&job.dir==='insert';
 const stageNow=steps[Math.min(idx+(p>.5?1:0),steps.length-1)];
 const elapsed=since?Math.round((Date.now()-since)/1000):0;
 return <div className="dnd-swap" role="dialog" aria-label={`${job.dir==='remove'?'Remove':'Insert'} ${job.slotLabel}`} onPointerDown={e=>e.stopPropagation()}>
  <header><b>{job.dir==='remove'?'Removing':'Inserting'} {job.slotLabel}</b><small>{job.deviceName} · {job.plan.hotSwap?'hot-swap':'not hot-swap'}</small></header>
  <svg viewBox="-20 -40 360 110" className="dnd-swap-art" aria-hidden="true" data-stage={stageNow?.stage} data-out={out.toFixed(3)}>
   <rect x="-10" y="-30" width="170" height="90" rx="3" className="bay"/><text x="75" y="-34" textAnchor="middle" className="cap">{job.part==='optic'?'cage':'bay'} (chassis)</text>
   <g transform={`translate(${out*pxPerM} 0)`}>
    <rect x="0" y={job.part==='optic'?0:-20} width={bodyW} height={job.part==='optic'?26:70} rx="2" className={`part part-${job.part}`}/>
    {job.part==='psu'&&Array.from({length:9},(_,i)=><line key={i} x1={20+i*12} x2={20+i*12} y1={-12} y2={40} className="vent"/>)}
    {job.part==='fan'&&[35,105].map(cx=><g key={cx}><circle cx={cx} cy="15" r="26" className="vent-ring"/><g className={`rotor${led==='green'?' spin':''}`} style={{transformOrigin:`${cx}px 15px`}}>{[0,120,240].map(a=><path key={a} d={`M${cx} 15 l20 -6 a20 20 0 0 0 -6 -8z`} transform={`rotate(${a} ${cx} 15)`} className="blade"/>)}</g></g>)}
    {led&&<circle cx={bodyW-10} cy={job.part==='optic'?6:-12} r="4" className={`led led-${led}`}/>}
    {/* latch hardware at the handle end */}
    <g transform={`translate(${bodyW} ${job.part==='optic'?13:15}) rotate(${-Math.min(90,deg%360)})`}><rect x="0" y="-3" width={job.part==='optic'?22:28} height="6" rx="2" className={`latch latch-${cur.latch.part}`}/></g>
    {cordIn&&<path d={`M${bodyW+(job.part==='optic'?22:30)} ${job.part==='optic'?13:15} C ${bodyW+70} 20, ${bodyW+90} 70, ${bodyW+140} 70`} className={`cord cord-${job.part}`}/>}
   </g>
  </svg>
  <ol className="dnd-swap-steps">{steps.slice(1).map((s,i)=><li key={s.stage} className={i+1<=idx||phase==='done'&&job.plan.allowed?'done':i===idx&&phase==='run'?'now':''}>{job.dir==='insert'?(INSERT_TIP[job.part][s.stage]??poseFor(job.part,s.stage,job.latch).tip):poseFor(job.part,s.stage,job.latch).tip}<span>{(s.ms/1000).toFixed(1)} s</span></li>)}</ol>
  {!job.plan.allowed&&<p className="dnd-swap-warn">⛔ {job.plan.reason}</p>}
  {phase!=='confirm'&&job.plan.allowed&&warn.length>0&&<p className="dnd-swap-note">ℹ {warn.join(' ')}</p>}
  {phase==='confirm'&&<div className="dnd-swap-gate"><p className="dnd-swap-warn">⚠ {warn.join(' ')}</p><button className="danger" onClick={()=>setPhase('run')}>Continue anyway</button><button onClick={onCancel}>Cancel</button></div>}
  {phase==='clean'&&<div className="dnd-swap-gate"><p><b>Inspect &amp; clean first.</b> Scope both the optic's receptacle and the fibre end-face; clean with a one-click cleaner until the scope shows no debris, then mate.</p><button onClick={()=>setPhase('run')}>Inspected &amp; cleaned</button><button className="danger" onClick={()=>{onSkipClean?.();setPhase('run');}}>Skip (risk of dirty-fibre loss)</button><button onClick={onCancel}>Cancel</button></div>}
  {since!==null&&<p className={`dnd-swap-timer${elapsed>=60?' hot':''}`} role="timer">Fan out for {elapsed} s — replace within ~60–120 s or the switch may shut down on temperature.</p>}
  {phase==='done'&&<footer><span>{job.plan.allowed?(job.dir==='remove'?'Part out.':'Seated.'):''} {job.plan.reason}</span><button onClick={onDone}>Close</button></footer>}
 </div>;
}
