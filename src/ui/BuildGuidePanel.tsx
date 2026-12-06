import {useMemo,useState} from 'react';
import type {Board} from '../board';
import type {BuildStep,BuildPhase} from '../planner/guide';

const PHASE:Record<BuildPhase,string>={rack:'Rack & mount',power:'Power',cable:'Cabling',console:'Console in',base:'Base config',l2:'Switching (L2)',l3:'Routing (L3)',services:'Services',endpoints:'End devices',verify:'Verify',save:'Save'};
export const GUIDE_KEY='network-atlas-build-guide';

/** Step-by-step build guide: physical work first, then each device's config in its own CLI, verified as you go. */
export function BuildGuidePanel({board,steps,title,onRunCli,onApply,onFocus,onClose}:{board:Board;steps:BuildStep[];title:string;onRunCli:(device:string,lines:string[],shell:'console'|'host')=>void;onApply:(s:BuildStep)=>void;onFocus:(device:string)=>void;onClose:()=>void}){
 const [done,setDone]=useState<Set<number>>(()=>{try{const v=JSON.parse(sessionStorage.getItem(GUIDE_KEY+':'+title)||'[]');return new Set(v);}catch{return new Set();}});
 const [open,setOpen]=useState<number>(()=>steps.findIndex((_,i)=>!done.has(i)));
 const mark=(i:number,v:boolean)=>setDone(s=>{const n=new Set(s);if(v)n.add(i);else n.delete(i);try{sessionStorage.setItem(GUIDE_KEY+':'+title,JSON.stringify([...n]));}catch{/* */}return n;});
 const phases=useMemo(()=>{const m=new Map<BuildPhase,number[]>();steps.forEach((s,i)=>{const a=m.get(s.phase)??[];a.push(i);m.set(s.phase,a);});return [...m.entries()];},[steps]);
 const name=(id?:string)=>board.devices.find(d=>d.id===id)?.name??id??'';
 const pct=Math.round(done.size/Math.max(1,steps.length)*100);
 return <section className="build-guide" role="dialog" aria-label="Build guide">
  <header><div><strong>Build guide</strong><small>{title}</small></div><span className="lg-spacer"/><button onClick={onClose} aria-label="Close build guide">×</button></header>
  <div className="bg-progress"><div className="sk-bar"><span style={{width:`${pct}%`}}/></div><span>{done.size}/{steps.length} steps</span></div>
  <ol className="bg-phases">{phases.map(([ph,idx])=>{const pd=idx.filter(i=>done.has(i)).length;return <li key={ph} className={pd===idx.length?'done':''}>
   <h5>{PHASE[ph]??ph} <small>{pd}/{idx.length}</small></h5>
   <ul>{idx.map(i=>{const s=steps[i],o=open===i;return <li key={i} className={`bg-step${done.has(i)?' done':''}${o?' open':''}`}>
    <div className="bg-head"><input type="checkbox" aria-label={`Done: ${s.title}`} checked={done.has(i)} onChange={e=>mark(i,e.target.checked)}/><button className="bg-title" onClick={()=>{setOpen(o?-1:i);if(s.device)onFocus(s.device);}}>{s.title}</button>{s.device&&<span className="bg-dev">{name(s.device)}</span>}</div>
    {o&&<div className="bg-body"><p>{s.why}</p>
     {s.ui&&<ol className="bg-ui">{s.ui.map((u,k)=><li key={k}>{u}</li>)}</ol>}
     {s.cli&&s.cli.length>0&&<pre className="f-cli">{s.cli.join('\n')}</pre>}
     <div className="lg-actions">
      {s.cli&&s.cli.length>0&&s.device&&<button className="primary" onClick={()=>{onRunCli(s.device!,s.cli!,s.shell??'console');mark(i,true);setOpen(steps.findIndex((_,k)=>k>i&&!done.has(k)));}}>Type it in the {s.shell==='host'?'shell':'CLI'}</button>}
      {s.apply&&<button className={s.cli?.length?'':'primary'} onClick={()=>{onApply(s);mark(i,true);setOpen(steps.findIndex((_,k)=>k>i&&!done.has(k)));}}>{s.ui?'Do it for me':'Apply'}</button>}
      {s.cli?.length&&<button onClick={()=>navigator.clipboard?.writeText(s.cli!.join('\n'))}>Copy</button>}
      {s.verify&&s.device&&<button onClick={()=>onRunCli(s.device!,[s.verify!],s.shell??'console')}>Verify: <code>{s.verify}</code></button>}
      {!s.cli?.length&&!s.apply&&<button className="primary" onClick={()=>{mark(i,true);setOpen(steps.findIndex((_,k)=>k>i&&!done.has(k)));}}>Mark done</button>}
     </div></div>}
   </li>;})}</ul></li>;})}</ol>
 </section>;
}
