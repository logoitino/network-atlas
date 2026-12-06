import {useMemo,useState} from 'react';
import type {Board,Device} from '../board';
import {PROCEDURE_CATEGORIES,searchProcedures,procedureById,procedureFor,checkProcedure,type ProcCategory,type Procedure} from '../learn/procedures';
import './procedure-library.css';

type Props={board?:Board;device?:Device;
 /** Open this procedure first (e.g. from procedureFor() when the learner drags or does something). */initialId?:string;
 onClose?:()=>void;
 /** Start the interactive walkthrough for a procedure (button hidden when absent). */onWalk?:(id:string)=>void};

/** Procedures library: search + categories, then the real-life steps with checkboxes, tools, safety and common mistakes. */
export function ProcedureLibrary({board,device,initialId,onClose,onWalk}:Props){
 const [q,setQ]=useState('');const [cat,setCat]=useState<ProcCategory|undefined>();
 const [sel,setSel]=useState<string|undefined>(initialId);
 const [done,setDone]=useState<Record<string,boolean[]>>({});
 const list=useMemo(()=>searchProcedures(q,cat),[q,cat]);
 const p=sel?procedureById(sel):undefined;
 return <section className="proc-lib" aria-label="Procedures library">
  <header className="proc-head">
   <h4>Procedures</h4>
   {onClose&&<button className="proc-close" onClick={onClose} aria-label="Close procedures">×</button>}
  </header>
  {!p&&<>
   <input className="proc-search" type="search" placeholder="Search: optic, console, PSU, rack…" value={q} onChange={e=>setQ(e.target.value)} aria-label="Search procedures"/>
   <div className="proc-cats" role="tablist" aria-label="Procedure categories">
    <button role="tab" aria-selected={!cat} onClick={()=>setCat(undefined)}>All</button>
    {PROCEDURE_CATEGORIES.map(c=><button key={c} role="tab" aria-selected={cat===c} onClick={()=>setCat(c)}>{c}</button>)}
   </div>
   <ul className="proc-list">
    {list.map(x=><li key={x.id}><button onClick={()=>setSel(x.id)}><strong>{x.title}</strong><small>{x.category} · {x.steps.length} steps</small><span>{x.summary}</span></button></li>)}
    {!list.length&&<li className="proc-empty">No procedure matches “{q}”.</li>}
   </ul>
  </>}
  {p&&<ProcedureView p={p} board={board} device={device} checked={done[p.id]??[]} onToggle={i=>setDone(d=>{const cur=[...(d[p.id]??[])];cur[i]=!cur[i];return {...d,[p.id]:cur};})} onBack={()=>setSel(undefined)} onWalk={onWalk}/>}
 </section>;
}

function ProcedureView({p,board,device,checked,onToggle,onBack,onWalk}:{p:Procedure;board?:Board;device?:Device;checked:boolean[];onToggle:(i:number)=>void;onBack:()=>void;onWalk?:(id:string)=>void}){
 const live=board?checkProcedure(p,{board,device}):null;
 const notes=device?procedureFor({action:p.id,device})?.notes??[]:[];
 const n=checked.filter(Boolean).length;
 return <div className="proc-view">
  <button className="proc-back" onClick={onBack}>‹ All procedures</button>
  <h5>{p.title}</h5><p className="proc-summary">{p.summary}</p>
  {onWalk&&<button className="primary proc-walk" onClick={()=>onWalk(p.id)}>Walk me through it</button>}
  {notes.map(x=><p key={x} className="proc-note">{x}</p>)}
  {live&&<p className={`proc-live ${live.ok?'ok':'todo'}`} role="status">{live.ok?'✓':'○'} {live.detail}</p>}
  <div className="proc-cols">
   <div><h6>Tools</h6><ul>{p.tools.map(t=><li key={t}>{t}</li>)}</ul></div>
   <div className="proc-safety"><h6>Safety</h6><ul>{p.safety.map(t=><li key={t}>{t}</li>)}</ul></div>
  </div>
  <h6>Steps <small>{n}/{p.steps.length}</small></h6>
  <ol className="proc-steps">
   {p.steps.map((s,i)=>{const r=board&&s.check?s.check({board,device}):null;return <li key={i} className={checked[i]?'done':''}>
    <label><input type="checkbox" checked={!!checked[i]} onChange={()=>onToggle(i)}/><span><strong>{s.text}</strong>{s.detail&&<small>{s.detail}</small>}{r&&<em className={r.ok?'ok':'todo'}>{r.ok?'✓':'○'} {r.detail}</em>}</span></label>
   </li>;})}
  </ol>
  <h6>Common mistakes</h6><ul className="proc-mistakes">{p.mistakes.map(t=><li key={t}>{t}</li>)}</ul>
 </div>;
}
export default ProcedureLibrary;
