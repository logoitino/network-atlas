/* Trace card: one physical run end to end — every cable with its printed labels, type and length, every passive
   panel it passes through, and the engine's carrier verdict for the run. */
import type {Board} from '../../board';
import type {TraceRun} from './trace';
import {CABLE_TYPES} from '../../cabling';

export function TraceCard({board,run,label,lengthOf,status,endLabels,onClose,onFocus}:{board:Board;run:TraceRun;
 label:(e:{device:string;port:string})=>string;lengthOf:(cableId:string)=>string;status:(cableId:string)=>{up:boolean;reason:string};
 endLabels:(cableId:string)=>[string,string];onClose:()=>void;onFocus:(e:{device:string;port:string})=>void}){
 const down=run.hops.map(h=>({h,s:status(h.cable.id)})).filter(x=>!x.s.up);
 const first=run.hops[0],last=run.hops[run.hops.length-1];
 const [la]=endLabels(first.cable.id),[,lb]=endLabels(last.cable.id);
 void board;
 return <section className="dnd-trace" role="dialog" aria-label="Cable trace" onPointerDown={e=>e.stopPropagation()}>
  <header><b>Trace · {run.hops.length} cable{run.hops.length===1?'':'s'}{run.panels.length?` · ${run.panels.length} patch panel${run.panels.length===1?'':'s'}`:''}</b><button type="button" aria-label="Close trace" onClick={onClose}>×</button></header>
  <p className={down.length?'warn':'ok'}>{down.length?`Run is broken at ${label(down[0].h.from)} ↔ ${label(down[0].h.to)}: ${down[0].s.reason}`:'Carrier up end to end.'}</p>
  <ol>
   <li className="end"><button type="button" onClick={()=>onFocus(run.start)}>{label(run.start)}</button><small className="flag">{la}</small></li>
   {run.hops.map((h,i)=><li key={h.cable.id} className={`hop${status(h.cable.id).up?'':' down'}`}>
    <span className="cab">{h.cable.type?CABLE_TYPES[h.cable.type]?.label??h.cable.type:`${h.cable.media} (legacy)`} · {lengthOf(h.cable.id)}</span>
    {i<run.hops.length-1&&<button type="button" className="panel" onClick={()=>onFocus(h.to)}>{label(h.to)} → {label(run.hops[i+1].from)} <small>(through-run)</small></button>}
   </li>)}
   <li className="end"><button type="button" onClick={()=>onFocus(run.end)}>{label(run.end)}</button><small className="flag">{lb}</small></li>
  </ol>
 </section>;
}
