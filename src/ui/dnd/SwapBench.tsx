/* Hands-on swap bench: animates a field-replaceable part (optic, PSU, fan, line card / module) through the hardware
   agent's pose stages with swapPlan's real step timings, shows its warnings first, gates optic insertion behind an
   inspect-and-clean step, lets the learner slide a new part into the bay by dragging it (or with the keyboard),
   and commits board changes at the stage where they really happen (cord out → PSU loses input; fibre out → link
   drops; rotors stop → airflow lost; ejectors open → the card's ports go down; seated → the new part works). */
import {useEffect,useRef,useState} from 'react';
import {opticPose,psuPose,fanPose,modulePose,type PartPose,type SwapPlan,type SwapStep,type OpticStage,type PsuStage,type FanStage,type ModuleStage} from '../../poses';
import {animate,ease,reducedMotion,springElement,SPRING} from '../../motion/index';
import {useStore,type Store} from '../../motion/store';
import {FibreScope} from './FibreScope';
import {psuSeatedTip} from './psuTip.ts';

export type SwapPart='optic'|'psu'|'fan'|'module';
export interface SwapJob{id:number;part:SwapPart;/** Device and slot for the 3D views (PSU/fan number, optic port, module bay). */deviceId:string;slot:string|number;dir:'remove'|'insert'|'replace';deviceName:string;slotLabel:string;plan:SwapPlan;
 /** Extra warnings computed by the host (e.g. remaining PSU capacity below load). */extra:string[];
 /** PSU jobs: the device's own power-supply command (planner/commission psuShow); null = no CLI for it; absent = unknown device (B4-3). */psuCmd?:string|null;
 latch?:string;
 /** Optic insert: whether the fibre end-face starts dirty (active fault or seeded), for the hands-on scope step. */startsDirty?:boolean;
 /** The part was already carried to the bay (optics-tray drop): skip the drag-in step. */skipDrag?:boolean;
 /** Optic insert into a port with no cable yet: the last step leaves the module ready instead of mating a fibre. */noCable?:boolean;
 /** Opened from the module picker: hand back to it once the part is in, without a Close press. */autoClose?:boolean;
 /** For 'replace': applied when the old part comes out (its ports go down) before the new one is seated. */mid?:()=>void}

function poseFor(part:SwapPart,stage:string,latch?:string):PartPose{
 if(part==='optic')return opticPose(stage as OpticStage,{latch:latch==='pull-tab'?'pull-tab':'bail'});
 if(part==='psu')return psuPose(stage as PsuStage,{latch:latch==='lever'||latch==='thumbscrew'?latch:'release-tab'});
 if(part==='fan')return fanPose(stage as FanStage);
 return modulePose(stage as ModuleStage);
}
/** Insertion wording: the pose tips describe removal, so arriving at a stage while inserting needs its own action. */
const INSERT_TIP:Record<SwapPart,Record<string,string>>={
 optic:{sliding:'Remove the dust plugs, check the optic matches the fibre (SR = multimode, LR/FR = single-mode) and slide it straight into the cage until it clicks.',unlatched:'Close the bail clasp (or release the pull-tab) to lock the module.','cable-out':'Mate the cleaned fibre: push the LC/MPO in until the latch clicks.',seated:'Seated and latched; watch the port LED for link.'},
 psu:{sliding:'Match the airflow colour, support the PSU and slide it in on its guides.',unlatched:'Push until it seats in the backplane — the latch clicks / lever closes / thumbscrews tighten.','cord-out':'Plug the power cord in and close the retention clip.',seated:'' /* psuSeatedTip(job.psuCmd): the device's own command */},
 fan:{sliding:'Match the airflow direction and slide the fan module in.',unlatched:'Push until the release latch clicks.',seated:'Rotors spin up; status LED green.'},
 module:{sliding:'Slide the new card in on its guides, supporting it underneath.','ejectors-open':'Close both ejector levers to seat it, then tighten the captive screws.',seated:'Card powers up (OIR); status LED green.'},
};
const EFFECT_STAGE:Record<SwapPart,string>={optic:'cable-out',psu:'cord-out',fan:'sliding',module:'ejectors-open'};
type Row=SwapStep&{ins:boolean};

export type BenchPose={out:number;latch:{part:string;deg:number;open:boolean};led?:'off'|'green'|'amber'|'red'|'blue'};
const NO_DRAG:Store<number|null>={get:()=>null,set(){},subscribe:()=>()=>{}};
export function SwapBench({job,onCommit,onDone,onCancel,onSkipClean,onCleanResult,onPose,drag3d=NO_DRAG}:{job:SwapJob;onCommit:()=>void;onDone:()=>void;onCancel:()=>void;onSkipClean?:()=>void;
 /** true = mated without a clean pass (dirty end-face left in the path). */onCleanResult?:(dirtyLeft:boolean)=>void;
 /** Interpolated pose every frame, for the 3D views (null when the bench closes). */onPose?:(p:BenchPose|null)=>void;
 /** Total metres dragged along the insertion axis in a 3D view since the press (+ = out). */drag3d?:Store<number|null>}){
 const rem:Row[]=job.plan.steps.map(s=>({...s,ins:false})),ins:Row[]=[...job.plan.steps].reverse().map(s=>({...s,ins:true}));
 const steps:Row[]=job.dir==='remove'?rem:job.dir==='insert'?ins:[...rem,...ins.slice(1)];
 const insertStart=job.dir==='insert'?0:job.dir==='replace'?rem.length-1:-1;// index of the 'out' pose the new part starts from
 const warn=[...job.plan.warnings,...job.extra];
 const needsClean=job.part==='optic'&&job.dir!=='remove';
 // Stop for a decision only when the warning means an outage beyond the part itself (last PSU, capacity, a live link); informational notes just show.
 const severe=job.extra.length>0||job.plan.warnings.some(w=>/only working|lose power|shut ?down/i.test(w));
 const first=!job.plan.allowed?'done':severe&&job.dir==='remove'&&job.part!=='fan'?'confirm':job.dir==='insert'?(needsClean?'clean':job.skipDrag?'run':'drag'):'run';
 const [phase,setPhase]=useState<'confirm'|'clean'|'drag'|'run'|'done'>(first);
 const [idx,setIdx]=useState(0),[p,setP]=useState(0),committed=useRef(false),midDone=useRef(false),[since,setSince]=useState<number|null>(null),[,tick]=useState(0);
 const [dragOut,setDragOut]=useState<number|null>(null),dragRef=useRef<{x:number;out:number}|null>(null),partRef=useRef<SVGGElement>(null);
 const at=(i:number)=>steps[Math.max(0,Math.min(i,steps.length-1))];
 const cur=poseFor(job.part,at(idx).stage,job.latch),nxt=poseFor(job.part,at(idx+1).stage,job.latch);
 useEffect(()=>{if(phase!=='done'||!job.autoClose||!job.plan.allowed)return;const t=window.setTimeout(onDone,700);return()=>window.clearTimeout(t);},[phase]); // eslint-disable-line react-hooks/exhaustive-deps
 const commitOnce=()=>{if(!committed.current){committed.current=true;onCommit();}};
 // run the stage sequence with the plan's real per-step timings
 useEffect(()=>{if(phase!=='run'||!steps.length)return;
  if(idx>=steps.length-1){commitOnce();setPhase('done');return;}
  if(idx===insertStart&&job.dir==='replace'&&dragOut===null){if(needsClean&&!midDone.current){/* unreachable for modules */}setPhase('drag');return;}
  const ms=Math.max(200,steps[idx+1].ms||400);
  const tw=animate(v=>setP(v),{ease:ease.inOutCubic,duration:reducedMotion()?1:ms});
  tw.done.then(()=>{const nx=steps[idx+1];
   if(!nx.ins&&nx.stage===EFFECT_STAGE[job.part]){if(job.dir==='replace'){if(!midDone.current){midDone.current=true;job.mid?.();}}else commitOnce();if(job.part==='fan'&&job.dir==='remove')setSince(Date.now());}
   if(nx.ins&&idx+1===steps.length-1)commitOnce();
   setP(0);setIdx(i=>i+1);});
  return ()=>tw.cancel();
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[phase,idx]);
 useEffect(()=>{if(since===null)return;const id=window.setInterval(()=>tick(n=>n+1),500);return ()=>window.clearInterval(id);},[since]);
 // geometry: px per metre so the whole part travel fits the art box
 const depth=job.part==='psu'?.34:job.part==='optic'?.07:job.part==='fan'?.14:.42,pxPerM=150/depth,bodyW=job.part==='optic'?120:150;
 const outPose=poseFor(job.part,'out',job.latch),slidePose=poseFor(job.part,'sliding',job.latch);
 const dragging=phase==='drag';
 const out=dragging?(dragOut??outPose.out):cur.out+(nxt.out-cur.out)*p,deg=dragging?outPose.latch.deg:cur.latch.deg+(nxt.latch.deg-cur.latch.deg)*p,led=dragging?outPose.led:p<.5?cur.led:nxt.led;
 const d3=useStore(drag3d),base3d=useRef<number|null>(null);
 useEffect(()=>{if(!dragging||d3===null)return;if(Math.abs(d3)<1e-4||base3d.current===null){base3d.current=dragOut??outPose.out;}const o=Math.max(slidePose.out,Math.min(outPose.out+.02,base3d.current+d3));setDragOut(o);if(o<=slidePose.out+.002){base3d.current=null;startSlide();}
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[d3,dragging]);
 useEffect(()=>{onPose?.({out,latch:{part:cur.latch.part,deg,open:deg>1},...(led?{led}:{})});},[out,deg,led]);// eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>()=>onPose?.(null),[]);// eslint-disable-line react-hooks/exhaustive-deps
 // Esc: cancel while nothing has changed yet; close once the job is done (a half-done physical swap cannot be un-done by a key).
 useEffect(()=>{const k=(e:KeyboardEvent)=>{if(e.key!=='Escape')return;if(phase==='done'){e.stopPropagation();e.preventDefault();onDone();}else if(!committed.current&&!midDone.current){e.stopPropagation();e.preventDefault();onCancel();}};window.addEventListener('keydown',k,true);return ()=>window.removeEventListener('keydown',k,true);},[phase,onDone,onCancel]);
 const startSlide=()=>{setDragOut(null);setIdx(insertStart+1);setP(0);setPhase('run');if(partRef.current)springElement(partRef.current,{translate:'4px 0px'},{translate:'0px 0px'},SPRING.seat);};
 const onDown=(e:React.PointerEvent<SVGGElement>)=>{if(!dragging)return;e.preventDefault();(e.currentTarget as Element).setPointerCapture(e.pointerId);dragRef.current={x:e.clientX,out:dragOut??outPose.out};};
 const onMove=(e:React.PointerEvent<SVGGElement>)=>{const d=dragRef.current;if(!d||!dragging)return;const svg=(e.currentTarget.ownerSVGElement)!;const k=svg.viewBox.baseVal.width/svg.getBoundingClientRect().width;const o=Math.max(slidePose.out,Math.min(outPose.out+.02,d.out+(e.clientX-d.x)*k/pxPerM));setDragOut(o);};
 const onUp=()=>{if(!dragRef.current)return;dragRef.current=null;if((dragOut??outPose.out)<=slidePose.out+.002)startSlide();};
 const cordIn=job.dir==='remove'?idx===0&&p<.5:phase==='done'||(at(idx).ins&&idx>=steps.length-2&&p>.5);
 const rowNow=at(idx+(p>.5?1:0));
 const elapsed=since?Math.round((Date.now()-since)/1000):0;
 const title=job.dir==='remove'?'Removing':job.dir==='insert'?'Inserting':'Replacing';
 return <div className="dnd-swap" role="dialog" aria-label={`${title} ${job.slotLabel}`} onPointerDown={e=>e.stopPropagation()}
  onKeyDown={e=>{if(dragging&&(e.key==='Enter'||e.key===' ')){e.preventDefault();startSlide();}}}>
  <header><b>{title} {job.slotLabel}</b><small>{job.deviceName} · {job.plan.hotSwap?'hot-swap':/hot-swap capable/i.test(job.plan.reason)?'last working PSU (hot-swap capable)':'not hot-swap'}</small></header>
  <svg viewBox="-20 -40 360 110" className="dnd-swap-art" aria-hidden="true" data-stage={dragging?'drag':rowNow?.stage} data-out={out.toFixed(3)}>
   <rect x="-10" y="-30" width="170" height="90" rx="3" className="bay"/><text x="75" y="-34" textAnchor="middle" className="cap">{job.part==='optic'?'cage':job.part==='module'?'slot':'bay'} (chassis)</text>
   <g ref={partRef} className={`dnd-swap-part${dragging?' draggable':''}`} transform={`translate(${out*pxPerM} 0)`} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
    <rect x="0" y={job.part==='optic'?0:-20} width={bodyW} height={job.part==='optic'?26:70} rx="2" className={`part part-${job.part}`}/>
    {job.part==='psu'&&Array.from({length:9},(_,i)=><line key={i} x1={20+i*12} x2={20+i*12} y1={-12} y2={40} className="vent"/>)}
    {job.part==='module'&&Array.from({length:8},(_,i)=><rect key={i} x={14+i*16} y="6" width="11" height="9" rx="1" className="cage"/>)}
    {job.part==='fan'&&[35,105].map(cx=><g key={cx}><circle cx={cx} cy="15" r="26" className="vent-ring"/><g className={`rotor${led==='green'?' spin':''}`} style={{transformOrigin:`${cx}px 15px`}}>{[0,120,240].map(a=><path key={a} d={`M${cx} 15 l20 -6 a20 20 0 0 0 -6 -8z`} transform={`rotate(${a} ${cx} 15)`} className="blade"/>)}</g></g>)}
    {led&&<circle cx={bodyW-10} cy={job.part==='optic'?6:-12} r="4" className={`led led-${led}`}/>}
    {job.part==='module'?[-14,44].map(y=><g key={y} transform={`translate(${bodyW} ${y}) rotate(${-Math.min(90,deg)})`}><rect x="0" y="-3" width="26" height="6" rx="2" className="latch latch-ejector"/></g>)
     :<g transform={`translate(${bodyW} ${job.part==='optic'?13:15}) rotate(${-Math.min(90,deg%360)})`}><rect x="0" y="-3" width={job.part==='optic'?22:28} height="6" rx="2" className={`latch latch-${cur.latch.part}`}/></g>}
    {cordIn&&job.part!=='fan'&&job.part!=='module'&&<path d={`M${bodyW+(job.part==='optic'?22:30)} ${job.part==='optic'?13:15} C ${bodyW+70} 20, ${bodyW+90} 70, ${bodyW+140} 70`} className={`cord cord-${job.part}`}/>}
   </g>
   {dragging&&<text x="250" y="-28" textAnchor="middle" className="cap hint">← drag the {job.part==='optic'?'optic':job.part==='module'?'card':job.part==='psu'?'PSU':'fan'} into the {job.part==='optic'?'cage':'bay'}</text>}
  </svg>
  <ol className="dnd-swap-steps">{steps.slice(1).map((s,i)=><li key={i} className={i+1<=idx||phase==='done'&&job.plan.allowed?'done':i===idx&&phase==='run'?'now':''}>{s.ins?(job.part==='psu'&&s.stage==='seated'?psuSeatedTip(job.psuCmd):job.noCable&&job.part==='optic'&&s.stage==='cable-out'?'The module is locked in. Leave its dust cap on until the cable is ready.':job.noCable&&job.part==='optic'&&s.stage==='seated'?'Seated. Plug the cable next.':INSERT_TIP[job.part][s.stage]??poseFor(job.part,s.stage,job.latch).tip):poseFor(job.part,s.stage,job.latch).tip}<span>{(s.ms/1000).toFixed(1)} s</span></li>)}</ol>
  {!job.plan.allowed&&<p className="dnd-swap-warn">⛔ {job.plan.reason}</p>}
  {phase!=='confirm'&&job.plan.allowed&&warn.length>0&&<p className="dnd-swap-note">ℹ {warn.join(' ')}</p>}
  {phase==='confirm'&&<div className="dnd-swap-gate"><p className="dnd-swap-warn">⚠ {warn.join(' ')}</p><button className="danger" onClick={()=>setPhase('run')}>Continue anyway</button><button onClick={onCancel}>Cancel</button></div>}
  {phase==='clean'&&<FibreScope seed={job.id} startsDirty={Boolean(job.startsDirty)} onPass={()=>{onCleanResult?.(false);setPhase(job.skipDrag?'run':'drag');}} onSkip={()=>{onCleanResult?.(true);onSkipClean?.();setPhase(job.skipDrag?'run':'drag');}}/>}
  {dragging&&<div className="dnd-swap-gate"><p>Drag the part left into the {job.part==='optic'?'cage':'bay'} — or press the button.</p><button autoFocus onClick={startSlide}>Slide it in</button>{job.dir==='insert'&&<button onClick={onCancel}>Cancel</button>}</div>}
  {since!==null&&<p className={`dnd-swap-timer${elapsed>=60?' hot':''}`} role="timer">Fan out for {elapsed} s — replace within ~60–120 s or the switch may shut down on temperature.</p>}
  {phase==='done'&&<footer><span>{job.plan.allowed?(job.dir==='remove'?'Part out.':'Seated.'):''} {job.plan.reason}</span><button onClick={onDone}>Close</button></footer>}
 </div>;
}
