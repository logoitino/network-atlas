import {useMemo,useRef,useState} from 'react';
import type {Board} from '../board';
import type {NetRuntime} from '../net/types';
import type {Progress} from '../exercises/skills';
import {HealthTab} from './HealthTab';
import {CapacityTab} from './CapacityTab';
import {deviceModelLabel} from '../references';
const deviceLabelFor=(model:string)=>{try{return deviceModelLabel({kind:'switch',modelKey:model} as never)||model;}catch{return model;}};
import {SkillsTab} from './SkillsTab';
import {PLAN_QUESTIONS,defaultRequest,planNetwork,suggestionsFor,type NetworkTier,type Plan,type PlanRequest} from '../planner/index';

const TIERS:{id:NetworkTier;label:string;blurb:string;icon:string}[]=[
 {id:'home',label:'Home',blurb:'Internet router, Wi-Fi, a few devices',icon:'M3 11l9-7 9 7v9h-6v-6H9v6H3z'},
 {id:'small-business',label:'Small business',blurb:'5–50 users, VLANs, PoE phones & APs',icon:'M4 20V8l8-4 8 4v12M9 20v-6h6v6'},
 {id:'commercial',label:'Commercial / branch',blurb:'50–300 users, redundant edge, L3 core',icon:'M3 20h18M5 20V6h6v14M13 20V10h6v10'},
 {id:'enterprise',label:'Enterprise campus',blurb:'300+ users, 3-tier, multi-site WAN',icon:'M2 20h20M4 20V9l4-3 4 3v11M12 20V5l5-3 5 3v15'},
 {id:'data-center',label:'Data center',blurb:'Spine/leaf fabric, racks, ECMP',icon:'M5 3h14v18H5zM8 7h8M8 11h8M8 15h8'},
];

/** Floating network planner: pick a tier, answer a few questions, review the design and build it. */
export type AssistantTab='health'|'capacity'|'tips'|'plan'|'skills';
export function PlannerPanel({engine,onAddSite,board,rt,onBuild,onAdd,onClose,onApply,onFocus,onRunCli,progress,onStartExercise,initialTab}:{engine?:import('../net/worker/browser').EngineClient;onAddSite?:(p:Plan,tier:string)=>void;board:Board;rt:NetRuntime;onBuild:(p:Plan)=>void;onAdd:(kind:string,modelKey:string)=>void;onClose:()=>void;onApply:(b:Board,msg:string)=>void;onFocus:(f:{device:string;port?:string})=>void;onRunCli:(device:string,lines:string[])=>void;progress:Progress;onStartExercise:(id:string)=>void;initialTab?:AssistantTab}){
 const [tier,setTier]=useState<NetworkTier|null>(null),[req,setReq]=useState<PlanRequest|null>(null),[step,setStep]=useState<'tier'|'ask'|'plan'|'tips'|'health'|'capacity'|'skills'>(initialTab==='plan'?'tier':initialTab??(board.devices.length?'health':'tier'));
 const [pos,setPos]=useState<{x:number;y:number}|null>(null);const drag=useRef<{dx:number;dy:number}|null>(null),box=useRef<HTMLElement>(null);
 const plan=useMemo(()=>{if(step!=='plan'||!req)return null;try{return planNetwork(req);}catch(e){return {error:(e as Error).message} as unknown as Plan;}},[step,req]);
 const tips=useMemo(()=>{try{return suggestionsFor(board);}catch{return [];}},[board]);
 const qs=tier?PLAN_QUESTIONS.filter(q=>q.tiers.includes(tier)):[];
 const style=pos?{left:pos.x,top:pos.y,right:'auto'}:undefined;
 const pick=(t:NetworkTier)=>{setTier(t);setReq(defaultRequest(t));setStep('ask');};
 const err=(plan as unknown as {error?:string})?.error;
 return <section ref={box} className="planner" style={style} role="dialog" aria-label="Assistant">
  <header onPointerDown={e=>{if((e.target as HTMLElement).closest('button'))return;const r=box.current?.getBoundingClientRect(),p=box.current?.offsetParent?.getBoundingClientRect();if(!r||!p)return;drag.current={dx:e.clientX-r.left+p.left,dy:e.clientY-r.top+p.top};(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);}}
   onPointerMove={e=>{const d=drag.current;if(!d)return;setPos({x:Math.max(0,e.clientX-d.dx),y:Math.max(0,e.clientY-d.dy)});}} onPointerUp={()=>{drag.current=null;}}>
   <span className="lg-grip" aria-hidden="true">⋮⋮</span><strong>Assistant</strong><span className="lg-spacer"/>
   <div className="pl-steps" role="tablist">
    <button role="tab" aria-selected={step==='health'} onClick={()=>setStep('health')}>Health</button>
    <button role="tab" aria-selected={step==='capacity'} onClick={()=>setStep('capacity')}>Capacity</button>
    <button role="tab" aria-selected={step==='tips'} onClick={()=>setStep('tips')}>Suggestions{tips.length?` (${tips.length})`:''}</button>
    <button role="tab" aria-selected={step==='tier'||step==='ask'||step==='plan'} onClick={()=>setStep(tier?(req?'ask':'tier'):'tier')}>Plan a network</button>
    <button role="tab" aria-selected={step==='skills'} onClick={()=>setStep('skills')}>My skills</button>
   </div>
   <button onClick={onClose} aria-label="Close assistant">×</button>
  </header>
  <div className="pl-body" key={step}>
   {step==='health'&&<HealthTab engine={engine} board={board} rt={rt} onApply={onApply} onFocus={onFocus} onRunCli={onRunCli}/>}
   {step==='capacity'&&<CapacityTab engine={engine} board={board} onFocus={id=>onFocus({device:id})} onApply={onApply}/>}
   {step==='skills'&&<SkillsTab progress={progress} onStart={onStartExercise}/>}
   {step==='tips'&&<div className="pl-tips">
    {!tips.length?<p className="fine">No suggestions for this network right now. Plan a new network to get a full design.</p>:
    <ul>{tips.map((s,i)=><li key={i}><span className="pl-tier">{TIERS.find(t=>t.id===s.tier)?.label??s.tier}</span><strong>{s.title}</strong><p>{s.detail}</p>
     {s.action?.kind==='add-device'&&<button onClick={()=>onAdd((s.action as {deviceKind:string}).deviceKind,(s.action as {modelKey:string}).modelKey)}>Add it</button>}
     {s.action?.kind==='open-planner'&&<button onClick={()=>pick((s.action as {tier:NetworkTier}).tier)}>Plan this</button>}</li>)}</ul>}
   </div>}
   {step==='tier'&&<div className="pl-tiers">{TIERS.map(t=><button key={t.id} onClick={()=>pick(t.id)} aria-label={`Plan a ${t.label} network`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={t.icon} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/></svg><strong>{t.label}</strong><small>{t.blurb}</small></button>)}</div>}
   {step==='ask'&&tier&&req&&<div className="pl-ask">
    <p className="pl-crumb"><button onClick={()=>setStep('tier')}>‹ Network type</button> {TIERS.find(t=>t.id===tier)?.label}</p>
    {qs.map(q=>{const v=(req as Record<string,unknown>)[q.id as string],id=`plq-${String(q.id)}`,hid=`${id}-help`;
     // the control's accessible name is the short label; the help sentence is described, not part of the name
     return <div key={q.id as string} className="pl-q">
     <label htmlFor={id}><span>{q.label}</span><small id={hid}>{q.help}</small></label>
     {q.kind==='boolean'?<input id={id} aria-describedby={hid} type="checkbox" checked={Boolean(v)} onChange={e=>setReq({...req,[q.id]:e.target.checked})}/>:
      q.kind==='choice'?<select id={id} aria-describedby={hid} value={String(v??q.default)} onChange={e=>setReq({...req,[q.id]:e.target.value})}>{q.choices?.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}</select>:
      <input id={id} aria-describedby={hid} type="number" min={q.min} max={q.max} value={Number(v??q.default)} onChange={e=>setReq({...req,[q.id]:Math.max(q.min??0,Math.min(q.max??1e6,Number(e.target.value)||0))})}/>}
    </div>;})}
    <button className="primary" onClick={()=>setStep('plan')}>Design my network</button>
   </div>}
   {step==='plan'&&plan&&(err?<p className="lg-detail">Could not design that: {err}</p>:<div className="pl-plan">
    <p className="pl-crumb"><button onClick={()=>setStep('ask')}>‹ Requirements</button> {plan.title}</p>
    <p className="pl-summary"><b>{plan.topology}.</b> {plan.summary}</p>
    <div className="pl-scale">{plan.scale.maxUsers>0&&<span>Up to <b>{plan.scale.maxUsers}</b> users</span>}<span>Uplinks <b>{plan.scale.uplinkGbps} Gb/s</b></span><span>Oversubscription <b>{plan.scale.oversubscription}</b></span></div>
    {plan.warnings.length>0&&<ul className="ex-warn">{plan.warnings.map((w,i)=><li key={i}>{w}</li>)}</ul>}
    <h5>Why this design</h5><ul className="ex-why">{plan.rationale.map((r,i)=><li key={i}>{r}</li>)}</ul>
    <h5>Bill of materials</h5><table className="cfg-table pl-bom"><thead><tr><th>Role</th><th>Model</th><th>Qty</th></tr></thead><tbody>{plan.bom.map((it,i)=><tr key={i} title={it.why}><td>{it.role}</td><td>{it.label}{it.ports?<small> · {it.ports}</small>:null}</td><td>{it.qty}</td></tr>)}</tbody></table>
    {plan.equipment&&<details className="pl-equip" open><summary>Equipment recommendations · {plan.equipment.items.length}</summary>
     <ul className="eq-list">{plan.equipment.items.map((it,i)=><li key={i}><div><b>{(it as {title?:string}).title??`${it.qty}× ${deviceLabelFor(it.model)}`}</b><span className="eq-role">{it.role}</span></div><p>{it.why}</p>{it.alternatives.length>0&&<p className="eq-alt">Alternatives: {it.alternatives.map((a,k)=><span key={k}><b>{(a as {label?:string}).label??deviceLabelFor(a.model)}</b> — {a.tradeoff}{k<it.alternatives.length-1?'; ':''}</span>)}</p>}</li>)}</ul>
     {plan.equipment.limitations.length>0&&<><h6>Limitations to know</h6><ul className="ex-warn">{plan.equipment.limitations.map((l,i)=><li key={i}>{l}</li>)}</ul></>}
     {plan.equipment.tips.length>0&&<><h6>Get the best performance</h6><ul className="ex-why">{plan.equipment.tips.map((l,i)=><li key={i}>{l}</li>)}</ul></>}
     {plan.equipment.assumptions.length>0&&<details><summary>Assumptions</summary><ul className="ex-why">{plan.equipment.assumptions.map((l,i)=><li key={i}>{l}</li>)}</ul></details>}
    </details>}
    <details><summary>Why each device</summary><ul className="ex-why">{plan.bom.map((it,i)=><li key={i}><b>{it.label}</b> — {it.why}</li>)}</ul></details>
    {plan.vlans.length>0&&<><h5>VLANs &amp; IP plan</h5><table className="cfg-table"><thead><tr><th>VLAN</th><th>Subnet</th><th>Gateway</th><th>Use</th></tr></thead><tbody>{plan.vlans.map((v,i)=><tr key={`${v.id}-${v.subnet}-${i}`}><td>{v.id} {v.name}</td><td>{v.subnet}</td><td>{v.gateway}</td><td>{v.purpose}</td></tr>)}</tbody></table></>}
    <details><summary>Cabling ({plan.cabling.length})</summary><ul className="ex-why">{plan.cabling.slice(0,30).map((c,i)=><li key={i}><b>{c.from} → {c.to}</b>: {c.cable} — {c.why}</li>)}</ul></details>
    <details><summary>Configuration steps</summary><ol className="ex-why">{plan.config.map((c,i)=><li key={i}>{c}</li>)}</ol></details>
    <div className="pl-checks">{plan.checks.map((c,i)=><span key={i} className={c.ok?'ok':'bad'}>{c.ok?'✓':'✕'} {c.label}</span>)}</div>
    <div className="pl-actions"><button className="primary pl-build" onClick={()=>onBuild(plan)}>Build it on the map</button><button onClick={()=>{if(!req)return;try{onBuild(planNetwork(req,{unconfigured:true}));}catch(e){alert((e as Error).message);}}} title="Places and cables every device with factory settings, then opens a step-by-step build guide with the exact commands for each device">Build unconfigured — guide me from scratch</button>{onAddSite&&<button onClick={()=>onAddSite(plan,String(tier??'small-business'))}>Add to the world as a site</button>}<span className="fine">Build replaces the workspace (Ctrl+Z undoes it); “Add to the world” keeps your other networks and places this one in its own building. Fully cabled and configured.</span></div>
   </div>)}
  </div>
 </section>;
}
