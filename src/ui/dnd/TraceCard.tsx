/* Trace card: one physical run end to end — every cable with its printed labels, type and length, every passive
   panel it passes through, and the engine's carrier verdict for the run. */
import type {Board} from '../../board';
import type {TraceRun} from './trace';
import {CABLE_TYPES} from '../../cabling';

export function TraceCard({board,run,label,lengthOf,status,endLabels,onClose,onFocus,compact,onExpand,onRouteDrag,managers,onRouteVia,routeVia}:{board:Board;run:TraceRun;compact?:boolean;onExpand?:()=>void;
 label:(e:{device:string;port:string})=>string;lengthOf:(cableId:string)=>string;status:(cableId:string)=>{up:boolean;reason:string};
 endLabels:(cableId:string)=>[string,string];onClose:()=>void;onFocus:(e:{device:string;port:string})=>void;
 /** Press on a cable row and release on a horizontal cable manager on the elevation to route it through that manager. */onRouteDrag?:(ev:React.PointerEvent,cableId:string)=>void;
 managers?:{id:string;name:string}[];onRouteVia?:(cableId:string,managerId:string)=>void;routeVia?:(cableId:string)=>string}){
 const down=run.hops.map(h=>({h,s:status(h.cable.id)})).filter(x=>!x.s.up);
 const first=run.hops[0],last=run.hops[run.hops.length-1];
 const [la]=endLabels(first.cable.id),[,lb]=endLabels(last.cable.id);
 void board;
 if(compact)return <button type="button" className={`dnd-trace-pill${down.length?' warn':''}`} aria-label="Show cable trace" onPointerDown={e=>e.stopPropagation()} onClick={onExpand}>⤳ Trace · {run.hops.length} cable{run.hops.length===1?'':'s'}{run.panels.length?` via ${run.panels.length} panel${run.panels.length===1?'':'s'}`:''}{down.length?' · broken':''}</button>;
 return <section className="dnd-trace" role="dialog" aria-label="Cable trace" onPointerDown={e=>e.stopPropagation()}>
  <header><b>Trace · {run.hops.length} cable{run.hops.length===1?'':'s'}{run.panels.length?` · ${run.panels.length} patch panel${run.panels.length===1?'':'s'}`:''}</b><button type="button" aria-label="Close trace" onClick={onClose}>×</button></header>
  <p className={down.length?'warn':'ok'}>{down.length?`Run is broken at ${label(down[0].h.from)} ↔ ${label(down[0].h.to)}: ${down[0].s.reason}`:'Carrier up end to end.'}</p>
  <ol>
   <li className="end"><button type="button" onClick={()=>onFocus(run.start)}>{label(run.start)}</button><small className="flag">{la}</small></li>
   {run.hops.map((h,i)=><li key={h.cable.id} className={`hop${status(h.cable.id).up?'':' down'}`}>
    <span className={`cab${onRouteDrag?' grab':''}`} title={onRouteDrag?'Drag onto a horizontal cable manager to route this cable through it':undefined} onPointerDown={onRouteDrag?ev=>onRouteDrag(ev,h.cable.id):undefined}>{onRouteDrag?'⠿ ':''}{h.cable.type?CABLE_TYPES[h.cable.type]?.label??h.cable.type:`${h.cable.media} (legacy)`} · {lengthOf(h.cable.id)}{routeVia?.(h.cable.id)?` · via ${routeVia(h.cable.id)}`:''}</span>
    {managers&&managers.length>0&&onRouteVia&&<select className="via" aria-label="Route through cable manager" value="" onChange={e=>{if(e.target.value)onRouteVia(h.cable.id,e.target.value);}}><option value="">Route via manager…</option>{managers.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select>}
    {i<run.hops.length-1&&<button type="button" className="panel" onClick={()=>onFocus(h.to)}>{label(h.to)} → {label(run.hops[i+1].from)} <small>(through-run)</small></button>}
   </li>)}
   <li className="end"><button type="button" onClick={()=>onFocus(run.end)}>{label(run.end)}</button><small className="flag">{lb}</small></li>
  </ol>
 </section>;
}
