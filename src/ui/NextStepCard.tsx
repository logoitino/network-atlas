import {portDisplayName} from '../portNames';
import {useState} from 'react';
import type {Board} from '../board';
import type {Advice} from '../net/advisor';

const KIND:Record<Advice['kind'],{label:string;cls:string}>={setup:{label:'Next step',cls:'k-setup'},fix:{label:'Fix',cls:'k-fix'},verify:{label:'Check it',cls:'k-verify'},learn:{label:'Learn',cls:'k-learn'},improve:{label:'Improve',cls:'k-improve'}};

/** The single most useful next action for what is selected, placed at the top of the inspector — apply it, do it in the CLI to learn, or verify. */
/** advice from the engine worker has no function, only `hasApply` (applied through the worker) */
const canApply=(a:{apply?:unknown;hasApply?:boolean})=>Boolean(a.apply||a.hasApply);
export function NextStepCard({board,advice,onApply,onCli,onVerify,onFocus,level,dismissed,onDismiss}:{board:Board;advice:Advice[];onApply:(a:Advice)=>void;onCli:(a:Advice)=>void;onVerify:(a:Advice)=>void;onFocus:(a:Advice)=>void;level:'beginner'|'intermediate'|'expert';dismissed:Set<string>;onDismiss:(id:string)=>void}){
 const [more,setMore]=useState(false);
 const list=advice.filter(a=>!dismissed.has(a.id)&&(level!=='expert'||a.kind==='fix'));
 if(!list.length)return null;
 const show=more?list.slice(0,5):list.slice(0,1);
 const name=(id:string)=>board.devices.find(d=>d.id===id)?.name??id;
 return <section className="next-step" aria-label="Suggested next step">
  {show.map((a,i)=><div key={a.id} className={`ns-item ${KIND[a.kind].cls}${i?' ns-more':''}`}>
   <div className="ns-head"><span className="ns-kind">{KIND[a.kind].label}</span><button className="ns-title" onClick={()=>onFocus(a)} title={`Show ${name(a.target.device)}${a.target.port?` ${(()=>{const d=board.devices.find(x=>x.id===a.target.device);return d?portDisplayName(d,a.target.port):a.target.port;})()}`:''}`}>{a.title}</button><button className="ns-x" aria-label="Not now" title="Not now" onClick={()=>onDismiss(a.id)}>×</button></div>
   {level!=='expert'&&<p className="ns-why">{a.why}</p>}
   <div className="ns-act">
    {a.cli&&a.cli.length>0&&<button className={level==='beginner'?'':'primary'} onClick={()=>onCli(a)} title={a.cli.map(c=>c.lines.join('\n')).join('\n')}>Do it in the CLI</button>}
    {canApply(a)&&<button className={level==='beginner'||!a.cli?.length?'primary':''} onClick={()=>onApply(a)}>{a.kind==='verify'?'Run check':'Apply for me'}</button>}
    {a.verify&&!canApply(a)&&<button className="primary" onClick={()=>{onVerify(a);if(a.kind==='verify')onDismiss(a.id);}}>Run <code>{a.verify.command}</code></button>}
    {!canApply(a)&&!a.cli?.length&&!a.verify&&<button className="primary" onClick={()=>onFocus(a)}>Show me</button>}
    {a.cli&&a.cli.length>0&&level!=='beginner'&&<code className="ns-peek">{a.cli[0].lines.find(l=>!/^(configure terminal|end)$/.test(l))??''}</code>}
   </div>
  </div>)}
  {list.length>1&&level!=='expert'&&<button className="ns-toggle" onClick={()=>setMore(m=>!m)}>{more?'Show less':`${list.length-1} more suggestion${list.length===2?'':'s'}`}</button>}
 </section>;
}
