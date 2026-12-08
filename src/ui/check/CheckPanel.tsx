/* v41 Check my setup: runs the engine's diagnosis on the learner's own goals ("I expect…") or the inferred ones, lists what
   fails with the first cause highlighted, explains why (at the learner's level), and guides the fix — Show me (ring + the
   path on the map, failing hop in red), Type it (into the device's console), Do it for me, Re-check — then celebrates. */
import {useEffect,useMemo,useState} from 'react';
import type {Board} from '../../board';
import type {NetRuntime} from '../../net/types';
import {commandsFor} from '../../cli/intents';
import {checkSetup,diagnoseGoal,inferGoals,goalLabel,blockedOnPurpose,type Diagnosis,type Fault,type Goal} from './checkApi';
import type {IntentParams} from '../../cli/intents';
import './check.css';

type Level='beginner'|'intermediate'|'expert';
export type CheckHost={onShow:(d:Diagnosis,f?:Fault)=>void;onClearShow:()=>void;onTypeIt:(device:string,lines:string[])=>void;onDoIt:(b:Board,msg:string)=>void;onGoals:(g:{goal:Goal;label:string}[]|undefined)=>void};

/** The CLI lines of a fault's fix, vendor-correct for each device (commandsFor), grouped per device. */
export function fixLines(b:Board,f:Fault):{device:string;name:string;lines:string[];gui?:string[]}[]{
 const out:{device:string;name:string;lines:string[];gui?:string[]}[]=[];
 for(const it of f.fix?.intents??[]){const d=b.devices.find(x=>x.id===it.device);if(!d)continue;const r=commandsFor(d,it.intent,it.params as IntentParams,{wrap:true});
  let e=out.find(x=>x.device===d.id);if(!e){e={device:d.id,name:d.name,lines:[]};out.push(e);}
  if(r.kind==='cli')e.lines.push(...r.lines);else if(r.kind==='gui')e.gui=[...(e.gui??[]),...r.steps];}
 return out;
}

export function CheckPanel({board,rt,level,host,compact,onClose,runToken}:{board:Board;rt?:NetRuntime;level:Level;host:CheckHost;compact?:boolean;onClose?:()=>void;/** bump to re-run (keyboard / toolbar) */runToken?:number}){
 const [res,setRes]=useState<Diagnosis[]|null>(null),[open,setOpen]=useState(0),[builder,setBuilder]=useState(false),[busy,setBusy]=useState(false);
 const run=()=>{setBusy(true);window.setTimeout(()=>{try{setRes(checkSetup(board,rt));setOpen(0);}finally{setBusy(false);}},10);};
 useEffect(()=>{run();},[runToken]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>()=>host.onClearShow(),[]); // eslint-disable-line react-hooks/exhaustive-deps
 const failing=res?.filter(r=>!r.ok)??[],passing=res?.filter(r=>r.ok&&!blockedOnPurpose(r))??[],held=res?.filter(blockedOnPurpose)??[],own=(board.goals??[]).length>0;
 const recheckOne=(i:number)=>{if(!res)return;const r=res[i];const nx=diagnoseGoal(board,rt,r.goal);const next=[...res];next[i]={...nx,label:r.label};setRes(next);if(nx.ok)host.onClearShow();};
 useEffect(()=>{const f=failing[0];if(f)host.onShow(f,f.faults[0]);else host.onClearShow();},[res]); // eslint-disable-line react-hooks/exhaustive-deps -- draw the first failing path as soon as results arrive
 const why=(f:Fault)=>level==='expert'?f.why.expert:f.why.beginner;
 return <section className={`check-panel${compact?' compact':''}`} aria-label="Check my setup">
  <header className="ck-head"><strong>Check my setup</strong>
   {res&&<span className={`ck-score ${failing.length?'bad':'ok'}`}>{failing.length?`${failing.length} of ${res.length} failing`:`${res.length} of ${res.length} working`}</span>}
   <span className="ck-spacer"/>
   <button type="button" onClick={run} disabled={busy} aria-label="Re-check everything">{busy?'Checking…':'Re-check'}</button>
   {onClose&&<button type="button" className="ck-x" aria-label="Close Check" onClick={onClose}>×</button>}</header>
  <p className="ck-sub">{own?'Checking what you said you expect.':'Checking what this network is usually expected to do.'} <button type="button" className="ck-link" onClick={()=>setBuilder(b=>!b)}>{builder?'Hide':'I expect…'}</button></p>
  {builder&&<GoalBuilder board={board} onAdd={g=>{host.onGoals([...(board.goals??[]) as {goal:Goal;label:string}[],g]);}} onClear={()=>host.onGoals(undefined)} own={(board.goals??[]) as {goal:Goal;label:string}[]} onRemove={i=>{const gs=[...(board.goals??[])] as {goal:Goal;label:string}[];gs.splice(i,1);host.onGoals(gs.length?gs:undefined);}}/>}
  {!res?<p className="ck-busy" role="status">Checking…</p>
   :!res.length?<p className="ck-empty">Nothing to check yet — add devices with addresses, or say what you expect (I expect…).</p>
   :!failing.length?<div className="ck-success" role="status"><span className="ck-tick" aria-hidden="true">✓</span><strong>Everything checks out</strong><span>{passing.length} {passing.length===1?'expectation works':'expectations work'}: {passing.slice(0,3).map(r=>r.label).join(' · ')}{passing.length>3?' …':''}</span>{held.length>0&&<HeldList held={held} host={host}/>}</div>
   :<><ol className="ck-list">{res.map((r,i)=>blockedOnPurpose(r)?null:r.ok?<li key={i} className="ck-ok"><span className="ck-dot" aria-hidden="true">✓</span>{r.label}</li>:
    <li key={i} className={`ck-fail${open===i?' open':''}`}>
     <button type="button" className="ck-goal" aria-expanded={open===i} onClick={()=>{setOpen(open===i?-1:i);host.onShow(r,r.faults[0]);}}><span className="ck-dot bad" aria-hidden="true">✕</span><span>{r.label}</span></button>
     {open===i&&<div className="ck-detail">
      <p className="ck-summary">{r.summary}</p>
      {r.faults.map((f,k)=><article key={f.id} className={`ck-fault sev-${f.severity}${k===0?' first':''}`}>
       {k===0&&<span className="ck-first">First cause</span>}<span className="ck-layer">{f.layer}</span>
       <h4>{f.title}</h4><p>{why(f)}</p>
       {f.evidence.length>0&&<details className="ck-ev"><summary>Evidence</summary><ul>{f.evidence.map((e,j)=><li key={j}><code>{e}</code></li>)}</ul></details>}
       <FixBox board={board} f={f} host={host} onAfter={()=>window.setTimeout(()=>recheckOne(i),60)} onShow={()=>host.onShow(r,f)}/>
      </article>)}
      {!r.faults.length&&<p className="ck-none">No single cause was found — try Show me to follow the path.</p>}
      <div className="ck-actions"><button type="button" onClick={()=>host.onShow(r,r.faults[0])}>Show me</button><button type="button" onClick={()=>recheckOne(i)}>Re-check</button></div>
     </div>}
    </li>)}</ol>{held.length>0&&<HeldList held={held} host={host}/>}</>}
 </section>;
}

function FixBox({board,f,host,onAfter,onShow}:{board:Board;f:Fault;host:CheckHost;onAfter:()=>void;onShow:()=>void}){
 const lines=useMemo(()=>fixLines(board,f),[board,f]);
 if(!f.fix)return <div className="ck-fix"><button type="button" onClick={onShow}>Show me</button></div>;
 return <div className="ck-fix">
  <p className="ck-fixlabel"><b>Fix:</b> {f.fix.label}</p>
  {lines.map(l=><div key={l.device} className="ck-cmds"><span className="ck-dev">{l.name}</span>{l.lines.length>0&&<pre>{l.lines.join('\n')}</pre>}{l.gui&&<ol>{l.gui.map((s,i)=><li key={i}>{s}</li>)}</ol>}</div>)}
  {f.fix.gui&&!lines.some(l=>l.gui)&&<ol className="ck-gui">{f.fix.gui.map((s,i)=><li key={i}>{s}</li>)}</ol>}
  <div className="ck-actions">
   <button type="button" onClick={onShow}>Show me</button>
   {lines.some(l=>l.lines.length)&&<button type="button" onClick={()=>{for(const l of lines)if(l.lines.length)host.onTypeIt(l.device,l.lines);}}>Type it</button>}
   {(f.fix.apply||lines.some(l=>l.lines.length))&&<button type="button" className="primary" onClick={()=>{
    if(f.fix!.apply){try{host.onDoIt(f.fix!.apply(board),`Fixed: ${f.fix!.label}`);}catch(e){host.onDoIt(board,`Could not apply the fix: ${(e as Error).message}`);}}
    else for(const l of lines)if(l.lines.length)host.onTypeIt(l.device,l.lines);
    onAfter();}}>Do it for me</button>}
  </div>
 </div>;
}

/** Blocked on purpose? — an inferred expectation stopped only by an access list / zone policy: shown apart, not as a failure. */
function HeldList({held,host}:{held:Diagnosis[];host:CheckHost}){
 return <div className="ck-held" role="group" aria-label="Blocked on purpose?"><strong>Blocked on purpose?</strong>
  <ul>{held.map((r,i)=><li key={i}><span className="ck-dot info" aria-hidden="true">i</span><span><b>{r.label}</b><small>{r.summary}</small></span><button type="button" onClick={()=>host.onShow(r,r.faults[0])}>Show me</button></li>)}</ul>
  <p className="fine">Keep the block if the isolation is intended (guests, cameras); otherwise open the access list or zone policy shown.</p></div>;
}
/** "I expect…": build a goal from plain choices (who, what, to whom). */
function GoalBuilder({board,own,onAdd,onRemove,onClear}:{board:Board;own:{goal:Goal;label:string}[];onAdd:(g:{goal:Goal;label:string})=>void;onRemove:(i:number)=>void;onClear:()=>void}){
 const devs=board.devices.filter(d=>d.kind!=='patch'&&d.kind!=='power'),[kind,setKind]=useState<'reach'|'block'|'internet'|'getDhcp'|'vlanMember'|'linkUp'>('reach');
 const [from,setFrom]=useState(devs[0]?.id??''),[to,setTo]=useState(devs[1]?.id??''),[vlan,setVlan]=useState(10);
 const make=():Goal|null=>{if(!from)return null;switch(kind){case 'reach':case 'block':return to?{kind:'reach',from,to,...(kind==='block'?{expect:'block' as const}:{})}:null;case 'internet':return {kind:'internet',host:from};case 'getDhcp':return {kind:'getDhcp',host:from};
  case 'vlanMember':return {kind:'vlanMember',host:from,vlan};case 'linkUp':return to?{kind:'linkUp',a:{device:from},b:{device:to}}:null;}};
 const needsTo=kind==='reach'||kind==='block'||kind==='linkUp';
 const inferred=useMemo(()=>inferGoals(board).slice(0,6),[board]);
 return <div className="ck-builder">
  <div className="ck-row"><span>I expect</span>
   <select aria-label="Device" value={from} onChange={e=>setFrom(e.target.value)}>{devs.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select>
   <select aria-label="Expectation" value={kind} onChange={e=>setKind(e.target.value as typeof kind)}><option value="reach">to reach</option><option value="block">NOT to reach</option><option value="internet">to reach the internet</option><option value="getDhcp">to get an address by DHCP</option><option value="vlanMember">to be in VLAN</option><option value="linkUp">to have a working link to</option></select>
   {needsTo&&<select aria-label="Target" value={to} onChange={e=>setTo(e.target.value)}>{devs.filter(d=>d.id!==from).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select>}
   {kind==='vlanMember'&&<input aria-label="VLAN" type="number" min={1} max={4094} value={vlan} onChange={e=>setVlan(Number(e.target.value)||1)}/>}
   <button type="button" className="primary" onClick={()=>{const g=make();if(g)onAdd({goal:g,label:goalLabel(board,g)});}}>Add</button></div>
  {own.length>0?<ul className="ck-own">{own.map((g,i)=><li key={i}>{g.label}<button type="button" aria-label={`Remove: ${g.label}`} onClick={()=>onRemove(i)}>×</button></li>)}<li className="ck-own-clear"><button type="button" onClick={onClear}>Use the inferred expectations instead</button></li></ul>
   :inferred.length>0&&<div className="ck-inferred"><span>Suggested:</span>{inferred.map((x,i)=><button key={i} type="button" title={x.why} onClick={()=>onAdd({goal:x.goal,label:x.label})}>+ {x.label}</button>)}</div>}
 </div>;
}
