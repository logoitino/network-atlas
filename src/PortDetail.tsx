import {useLayoutEffect,useRef,useState} from 'react';
import {PortCard,PortCardTip,type PortAction} from './ui/portview/PortCard';
import type {NetRuntime} from './net/types';
import {at,cableLabel,ports,type Board,type Device} from './board';
import {realPortName} from './references';
import {panelSpec} from './panels';
import {portTraffic} from './ui/TrafficPanel';
import {devicePower} from './power';
import {explainEndpoint} from './explain';
import {deviceHealth,fmtCount,fmtMac,fmtRate,poeSummary,portStat,type PortStat} from './portTelemetry';

const STATE_TXT:Record<PortStat['state'],string>={up:'Up',down:'Down (no carrier)',disabled:'Admin down',notconnect:'Not connected',off:'No power'};
export const stateClass=(s:PortStat['state'])=>s==='up'?'st-up':s==='down'?'st-down':s==='notconnect'?'st-idle':'st-off';

/** Hover tooltip for a single port (v40: the pro-grade PortCard). `x,y` is the card's anchor point as before (above the port, or
    below it with `below`); pass `anchor` (the port's rect) and `bounds` (the container size) for smart placement that never
    covers the port. Press P while hovering to pin it. */
export function PortTip({board,device,port,x,y,below,rt,anchor,bounds,target}:{board:Board;device:Device;port:string;x:number;y:number;below?:boolean;rt?:NetRuntime;anchor?:{x:number;y:number;w:number;h:number};bounds?:{w:number;h:number};target?:{x:number;y:number}}){
 const host=useRef<HTMLSpanElement>(null);const [box,setBox]=useState<{w:number;h:number}|null>(bounds??null);
 useLayoutEffect(()=>{if(bounds)return;const p=host.current?.parentElement;if(p)setBox({w:p.clientWidth,h:p.clientHeight});},[bounds]);
 // legacy anchor point → the port's own rect (the card is placed so it never covers it)
 const a=anchor??{x:x-9,y:below?y-16-9:y+14-9,w:18,h:18};
 return <span ref={host} className="port-tip-host">{box&&<PortCardTip board={board} device={device} port={port} rt={rt} anchor={a} bounds={box} target={target}/>}</span>;
}

/** Deep port view (inspector): header, jack close-up with live LEDs, link/switching/PoE/optics/neighbor/counters, actions. */
export function PortDeepDive({board,device,port,rt,onAction}:{board:Board;device:Device;port:string;rt?:NetRuntime;onAction?:(a:PortAction)=>void}){
 return <PortCard board={board} device={device} port={port} rt={rt} mode="deep" onAction={onAction}/>;
}

/** Device health: temperature, uptime, PoE budget and a clickable port matrix laid out like the faceplate. */
export function DeviceHealth({board,device,onPort}:{board:Board;device:Device;onPort:(p:string)=>void}){
 const h=deviceHealth(board,device),poe=poeSummary(board,device),spec=panelSpec(device);
 const jacks=spec.jacks.filter(j=>j.slot||j.type!=='blank'),minX=Math.min(...jacks.map(j=>j.x)),maxX=Math.max(...jacks.map(j=>j.x+j.w)),minY=Math.min(...jacks.map(j=>j.y)),maxY=Math.max(...jacks.map(j=>j.y+j.h));
 const byslot=new Map(h.stats.map(s=>[s.port,s]));
 return <section className="dev-health" aria-label="Device health">
  <div className="dh-stats"><span><b>{h.up}</b>/{ports(device).length} up</span>{h.down>0&&<span className="warn"><b>{h.down}</b> down</span>}{device.kind!=='patch'&&<span>{h.temp?`${h.temp} °C`:'—'}</span>}{device.kind!=='patch'&&<span>up {h.uptime}</span>}</div>
  {device.kind!=='patch'&&(()=>{const pw=devicePower(device,{traffic:portTraffic(device.id,ports(device)[0]??'')?.util??0,board});if(pw.shelf){const s=pw.shelf;return <div className="dh-power" title="Share of the rack busbar load; rectifier efficiency is a Titanium-class curve (approx)"><span>⚡ {(s.outputW/1000).toFixed(1)} kW out · {(s.inputW/1000).toFixed(1)} kW in</span><span>η {s.efficiencyPct}% · {s.loadPct}% of {(s.capacityW/1000).toFixed(0)} kW</span><span>1 of {s.shelves} shelves ({s.sharePct}% share)</span><span>{Math.round(s.lossW*3.412)} BTU/hr loss</span></div>;}return <div className="dh-power" title={pw.illustrative?'Typical figures, illustrative':''}><span>⚡ {Math.round(pw.actualW)} W now</span><span>typ {Math.round(pw.typicalW)} / max {Math.round(pw.maxW)} W</span>{pw.psus.count>0&&<span>{pw.psus.count}× {pw.psus.ratingW} W PSU{pw.psus.redundant?' · redundant':''}</span>}<span>{Math.round(pw.actualW*3.412)} BTU/hr</span></div>;})()}
  {poe&&<div className="dh-poe"><span>PoE budget</span><div className="util"><span style={{width:`${Math.min(100,poe.used/poe.budget*100)}%`}}/></div><b>{poe.used} / {poe.budget} W</b></div>}
  {jacks.length>0&&<svg className="dh-matrix" viewBox={`${minX-2} ${minY-2} ${maxX-minX+4} ${maxY-minY+4}`} role="group" aria-label="Port matrix">
   {jacks.map(j=>{const s=j.slot?byslot.get(j.slot):undefined;return <g key={j.label} className={`dh-jack ${s?stateClass(s.state):'st-na'}${j.slot?' sim':''}`} onClick={()=>j.slot&&onPort(j.slot)}><title>{j.label}{s?` · ${s.state}`:' · not simulated'}</title><rect x={j.x} y={j.y} width={j.w} height={j.h} rx={j.type==='rj45'?.6:.4}/></g>;})}
  </svg>}
 </section>;
}
export {at,realPortName};
