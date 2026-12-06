import {useState} from 'react';
import type {Board} from '../board';
import type {NetRuntime} from '../net/types';
import type {AiJobResult} from '../net/ai';

/** Run a simulated collective (all-reduce) training step over the GPU fabric and see what limits it. */
export function AiJobPanel({board,rt,onFocus,onClose}:{board:Board;rt:NetRuntime&{aiJob?:(b:Board,o:{gpus:number;pattern:'ring'|'tree';sizeMB:number})=>AiJobResult};onFocus:(id:string)=>void;onClose:()=>void}){
 const [gpus,setGpus]=useState(0),[pattern,setPattern]=useState<'ring'|'tree'>('ring'),[size,setSize]=useState(1024);
 const [res,setRes]=useState<AiJobResult|null>(null),[err,setErr]=useState('');
 const run=()=>{setErr('');try{if(!rt.aiJob)throw new Error('This build has no AI fabric model.');setRes(rt.aiJob(board,{gpus:gpus||100000,pattern,sizeMB:size}));}catch(e){setRes(null);setErr((e as Error).message);}};
 const fmt=(n:number)=>!Number.isFinite(n)?'did not complete':n>=1000?`${(n/1000).toFixed(2)} s`:`${n.toFixed(1)} ms`;
 return <section className="ai-job" role="dialog" aria-label="AI training job simulator">
  <header><strong>AI job simulator</strong><small>RoCEv2 all-reduce over the GPU fabric · estimates, not packet-level</small><span className="lg-spacer"/><button onClick={onClose} aria-label="Close AI job simulator">×</button></header>
  <div className="ai-form">
   <label>GPUs <small>(0 = every GPU)</small><input type="number" min={0} max={100000} value={gpus} onChange={e=>setGpus(Math.max(0,Number(e.target.value)||0))}/></label>
   <label>Pattern<select value={pattern} onChange={e=>setPattern(e.target.value as 'ring'|'tree')}><option value="ring">Ring all-reduce</option><option value="tree">Tree all-reduce</option></select></label>
   <label>Gradient size (MB)<input type="number" min={1} max={1000000} value={size} onChange={e=>setSize(Math.max(1,Number(e.target.value)||1))}/></label>
   <button className="primary" onClick={run}>Run job</button>
  </div>
  {err&&<p className="ai-err">{err}</p>}
  {res&&!res.ok&&res.reason&&<p className="ai-err">{res.reason.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}(#\d+)?/gi,'a flow')}</p>}
  {res&&<div className="ai-res">
   <div className="ai-kpis">
    <div><small>Step time</small><b>{fmt(res.jctMs)}</b></div>
    <div><small>Fabric</small><b className={res.lossless?'ok':'bad'}>{res.lossless?'Lossless (PFC end-to-end)':'Lossy'}</b></div>
    <div><small>PFC pauses</small><b>{res.pfcPauses.toLocaleString()}</b></div>
    <div><small>ECN marks</small><b>{res.ecnMarks.toLocaleString()}</b></div>
    <div><small>Drops</small><b className={res.drops?'bad':'ok'}>{res.drops.toLocaleString()}</b></div>
    <div><small>Fabric load</small><b>{(res.fabricLoadMbps/1000).toFixed(0)} Gb/s</b></div>
   </div>
   <p className="ai-bn"><b>Bottleneck — {res.bottleneck.kind}</b>: {res.bottleneck.detail}{res.bottleneck.device&&<> <button onClick={()=>onFocus(res.bottleneck.device!)}>Show</button></>}</p>
   <p className="fine">{res.gpus} GPUs on {res.hosts.length} hosts in {res.domains.length} NVLink domain{res.domains.length===1?'':'s'}.</p>
   {res.steps.length>0&&<table className="cfg-table"><thead><tr><th>Phase</th><th>Time</th></tr></thead><tbody>{res.steps.map((s,i)=><tr key={i}><td>{s.name}</td><td>{fmt(s.ms)}</td></tr>)}</tbody></table>}
   {res.notes.length>0&&<ul className="ai-notes">{res.notes.map((n,i)=><li key={i}>{n}</li>)}</ul>}
  </div>}
 </section>;
}
