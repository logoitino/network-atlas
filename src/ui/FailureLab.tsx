import {useMemo,useState} from 'react';
import type {Board} from '../board';
import {FAULT_CATALOG,faultTargets,pickMystery,faultsOf,liveFaults,injectFault,clearFault,catalogEntry,detectFor,type Cause,type FaultTarget,type CatalogEntry} from '../net/faults';

const LAYER:Record<number,string>={0:'Facility / power',1:'L1 physical',2:'L2 switching',3:'L3 routing',4:'L4 transport',7:'L7 services'};

/* targets: only where the cause can really happen on this board (src/net/faults.ts applicable / faultTargets) */
const targetsFor=(b:Board,e:CatalogEntry)=>faultTargets(b,e.cause);

/** Failure lab: break the network on purpose (29 real causes), see the symptoms, find it with the right commands, fix it. "Mystery" mode hides which fault was injected. */
export function FailureLab({board,onChange,onFocus,onClose}:{board:Board;onChange:(b:Board,msg:string)=>void;onFocus:(deviceId:string)=>void;onClose:()=>void}){
 const [cause,setCause]=useState<Cause>(FAULT_CATALOG[0].cause),[ti,setTi]=useState(0),[mystery,setMystery]=useState<string|null>(null),[reveal,setReveal]=useState(false),[guess,setGuess]=useState<Cause|''>('');
 const entry=catalogEntry(cause),targets=useMemo(()=>targetsFor(board,entry),[board,entry]),active=liveFaults(board); /* B3: a fault the learner undid by hand is no longer listed */
 const groups=useMemo(()=>{const m=new Map<number,CatalogEntry[]>();FAULT_CATALOG.forEach(e=>{const a=m.get(e.layer)??[];a.push(e);m.set(e.layer,a);});return [...m.entries()].sort((a,b)=>(a[0]||9)-(b[0]||9));},[]);
 const focusOf=(t:FaultTarget)=>t.device??(t.cable?board.cables.find(c=>c.id===t.cable)?.a.device:undefined);
 function inject(c:Cause,t:FaultTarget,hidden=false){let nb=injectFault(board,c,t);let f=faultsOf(nb).at(-1);if(hidden&&f){const nf=faultsOf(nb).map(x=>x.id===f!.id?{...x,hidden:true}:x);nb={...nb,netFaults:nf} as Board;f=nf.at(-1);}onChange(nb,hidden?'Something just broke. Use ping, the CLI and the Health tab to find it.':`Injected: ${catalogEntry(c).title}`);if(hidden&&f){setMystery(f.id);setReveal(false);setGuess('');}}
 function randomMystery(){const m=pickMystery(board);if(!m)return;inject(m.cause,m.t,true);}
 const isHidden=(f:{hidden?:boolean})=>Boolean(f.hidden);
 const myst=active.find(f=>isHidden(f as {hidden?:boolean}))??(mystery&&reveal?active.find(f=>f.id===mystery):undefined);
 return <section className="fail-lab" role="dialog" aria-label="Failure lab">
  <header><strong>Failure lab</strong><small>Break it on purpose · find it · fix it — {FAULT_CATALOG.length} real causes</small><span className="lg-spacer"/><button onClick={onClose} aria-label="Close failure lab">×</button></header>
  <div className="fl-body">
   <div className="fl-pick">
    <label>Cause<select value={cause} onChange={e=>{setCause(e.target.value as Cause);setTi(0);}}>{groups.map(([l,es])=><optgroup key={l} label={LAYER[l]??`Layer ${l}`}>{es.map(e=><option key={e.cause} value={e.cause}>{e.title}</option>)}</optgroup>)}</select></label>
    <label>Where<select value={ti} onChange={e=>setTi(Number(e.target.value))} disabled={!targets.length}>{targets.length?targets.map((t,i)=><option key={i} value={i}>{t.label}</option>):<option>No suitable {entry.needs} on this board</option>}</select></label>
    <div className="lg-actions"><button className="primary" disabled={!targets.length} onClick={()=>inject(cause,targets[ti].t)}>Inject</button><button onClick={randomMystery} title="Inject a random fault without telling you which one">Mystery fault</button></div>
    {active.some(f=>isHidden(f as {hidden?:boolean}))&&!reveal?<div className="fl-entry"><p><b>Cause details hidden</b> while a mystery fault is active.</p><p className="fine">Diagnose it from symptoms first; reveal or fix it to browse causes again.</p></div>:<div className="fl-entry"><p><b>{LAYER[entry.layer]}</b> · {entry.title}</p><p className="fine"><b>Symptoms:</b> {entry.symptoms.join(' · ')}</p><p className="fine"><b>Why:</b> {entry.rootCause}</p><p className="fine"><b>Fix:</b> {entry.fix}</p></div>}
   </div>
   <div className="fl-active">
    <h5>Active faults ({active.length})</h5>
    {myst&&<div className="fl-mystery"><p><b>Mystery fault active.</b> Diagnose it: ping across the network, check LEDs and counters, run the vendor commands, open Health.</p>
     <label>Your diagnosis<select value={guess} onChange={e=>setGuess(e.target.value as Cause)}><option value="">Choose a cause…</option>{FAULT_CATALOG.map(e=><option key={e.cause} value={e.cause}>{e.title}</option>)}</select></label>
     <div className="lg-actions"><button className="primary" disabled={!guess} onClick={()=>{setReveal(true);setMystery(myst.id);if(guess===myst.cause)onChange({...board,netFaults:faultsOf(board).map(x=>x.id===myst.id?{...x,hidden:false}:x)} as Board,'Correct diagnosis — the fault is revealed. Now fix it.');}}>Check</button><button onClick={()=>{setReveal(true);setMystery(myst.id);onChange({...board,netFaults:faultsOf(board).map(x=>x.id===myst.id?{...x,hidden:false}:x)} as Board,'Mystery fault revealed.');}}>Reveal</button></div>
     {reveal&&!isHidden(myst as {hidden?:boolean})&&<p className={guess===myst.cause?'fl-ok':'fl-bad'}>{guess===myst.cause?'✓ Correct — ':guess?'✕ Not quite — ':''}it was <b>{catalogEntry(myst.cause).title}</b>. {catalogEntry(myst.cause).fix}</p>}</div>}
    {active.length===0&&<p className="fine">Nothing is broken. Inject a cause, or try a mystery fault.</p>}
    <ul>{active.map(f=>{const e=catalogEntry(f.cause),hidden=isHidden(f as {hidden?:boolean}),d=detectFor(board,f);const fd=focusOf(f.target);return <li key={f.id}><div><b>{hidden?'Mystery fault':e.title}</b>{!hidden&&<small> · {LAYER[e.layer]}</small>}</div>
     {!hidden&&d.commands.length>0&&<p className="fine">Detect on {d.vendor}: {d.commands.map((c,i)=><code key={i}>{c}</code>)}</p>}
     {!hidden&&d.realGear.length>0&&<div className="fl-realgear"><small>On real gear (not simulated here — read only):</small><ul>{d.realGear.map((c,i)=><li key={i}><code>{c}</code></li>)}</ul></div>}
     <div className="lg-actions">{fd&&!hidden&&<button onClick={()=>onFocus(fd)}>Show</button>}<button onClick={()=>{onChange(clearFault(board,f.id),`Fixed: ${e.title}`);if(f.id===mystery)setMystery(null);}}>Fix it</button></div></li>;})}</ul>
   </div>
  </div>
 </section>;
}
