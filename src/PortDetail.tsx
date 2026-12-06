import {useState} from 'react';
import {at,cableLabel,ports,type Board,type Device} from './board';
import {realPortName} from './references';
import {panelSpec} from './panels';
import {portTraffic} from './ui/TrafficPanel';
import {devicePower} from './power';
import {explainEndpoint} from './explain';
import {deviceHealth,fmtCount,fmtMac,fmtRate,poeSummary,portStat,type PortStat} from './portTelemetry';

const STATE_TXT:Record<PortStat['state'],string>={up:'Up',down:'Down (no carrier)',disabled:'Admin down',notconnect:'Not connected',off:'No power'};
export const stateClass=(s:PortStat['state'])=>s==='up'?'st-up':s==='down'?'st-down':s==='notconnect'?'st-idle':'st-off';

/** Hover tooltip for a single port — read-only, follows the pointer target. */
export function PortTip({board,device,port,x,y,below}:{board:Board;device:Device;port:string;x:number;y:number;below?:boolean}){
 const s=portStat(board,device,port,portTraffic(device.id,port));
 return <div className={`port-tip${below?' below':''}`} style={{left:x,top:y}} role="tooltip">
  <div className="pt-head"><span className={`pt-dot ${stateClass(s.state)}`}/><strong>{s.name}</strong><span className="pt-slot">{port}</span></div>
  <div className="pt-grid">
   <span>State</span><b>{STATE_TXT[s.state]}</b>
   <span>Speed</span><b>{s.speedLabel}{s.state==='up'?` · ${s.duplex}`:''}</b>
   <span>Mode</span><b>{s.mode}</b>
   {device.net?.ifaces?.[port]?.description&&<><span>Description</span><b>{device.net.ifaces[port].description}</b></>}
   {device.net?.ifaces?.[port]?.ip&&<><span>IP</span><b>{device.net.ifaces[port].ip}/{device.net.ifaces[port].mask}</b></>}
   {s.cable&&<><span>Cable</span><b>{cableLabel(s.cable)}{s.lengthM?` · ${s.lengthM} m`:''}</b></>}
   {s.neighbor&&<><span>Neighbor</span><b>{s.neighbor.name} {s.neighbor.portName}</b></>}
   {s.poe&&s.poe.status!=='none'&&<><span>PoE</span><b>{s.poe.status==='delivering'?`${s.poe.watts} W · class ${s.poe.cls}`:s.poe.status}</b></>}
   {s.dom&&<><span>Rx / Tx</span><b className={`dom-${s.dom.status}`}>{s.dom.rx<=-30?'LOS':`${s.dom.rx} dBm`} / {s.dom.tx} dBm</b></>}
  </div>
  {s.state!=='up'&&s.state!=='notconnect'&&<div className="pt-reason">{s.reason}</div>}
  {(()=>{try{const ex=explainEndpoint(board,{device:device.id,port});return <div className="pt-why">{ex.summary}</div>;}catch{return null;}})()}
  <div className="pt-hint">Right-click for actions · Explain shows why</div>
 </div>;
}

function Meter({value,min,max,lowWarn,highWarn,unit}:{value:number;min:number;max:number;lowWarn?:number;highWarn?:number;unit:string}){
 const pct=(v:number)=>Math.max(0,Math.min(100,(v-min)/(max-min)*100));
 return <div className="meter" aria-label={`${value} ${unit}`}>
  <div className="meter-track">
   {lowWarn!==undefined&&<span className="meter-zone low" style={{width:`${pct(lowWarn)}%`}}/>}
   {highWarn!==undefined&&<span className="meter-zone high" style={{left:`${pct(highWarn)}%`,right:0}}/>}
   <span className="meter-needle" style={{left:`${pct(value)}%`}}/>
  </div>
  <div className="meter-scale"><span>{min}</span><b>{value<=-30?'LOS':`${value} ${unit}`}</b><span>{max}</span></div>
 </div>;
}

/** Deep port view: link, optics DOM, traffic counters, neighbours/MAC table, PoE. */
export function PortDeepDive({board,device,port}:{board:Board;device:Device;port:string}){
 const s=portStat(board,device,port,portTraffic(device.id,port));
 const tabs=[['link','Link'],...(s.dom?[['optics','Optics']]:[]),['traffic','Traffic'],['neighbors','Neighbors'],...(s.poe?[['poe','PoE']]:[])] as [string,string][];
 const [tab,setTab]=useState('link');const active=tabs.some(t=>t[0]===tab)?tab:'link';
 return <section className="port-deep" aria-label="Port details">
  <div className="pd-tabs" role="tablist">{tabs.map(([k,l])=><button key={k} role="tab" aria-selected={active===k} onClick={()=>setTab(k)}>{l}</button>)}</div>
  {active==='link'&&<dl className="pd-grid">
   <dt>State</dt><dd><span className={`pt-dot ${stateClass(s.state)}`}/>{STATE_TXT[s.state]}</dd>
   {s.state!=='up'&&<><dt>Why</dt><dd>{s.reason}</dd></>}
   <dt>Speed / duplex</dt><dd>{s.speedLabel}{s.state==='up'?` · ${s.duplex}-duplex`:''}</dd>
   <dt>Connector</dt><dd>{s.connector}</dd>
   <dt>Media</dt><dd>{s.cable?`${cableLabel(s.cable)}${s.lengthM?` · ~${s.lengthM} m`:''}`:'none'}</dd>
   <dt>Mode</dt><dd>{s.mode}</dd>
   <dt>MTU</dt><dd>{s.mtu} bytes</dd>
   <dt>MAC</dt><dd className="mono">{fmtMac(s.mac,'cisco')}</dd>
   <dt>Last change</dt><dd>{s.lastChange}{s.flaps?` · ${s.flaps} flap${s.flaps===1?'':'s'}`:''}</dd>
  </dl>}
  {active==='optics'&&s.dom&&<div className="pd-optics">
   <div className="pd-row"><span>Rx power</span><Meter value={s.dom.rx} min={-20} max={4} lowWarn={s.dom.lowWarn} highWarn={s.dom.highWarn} unit="dBm"/></div>
   <div className="pd-row"><span>Tx power</span><Meter value={s.dom.tx} min={-20} max={4} lowWarn={s.dom.lowWarn} highWarn={s.dom.highWarn} unit="dBm"/></div>
   <dl className="pd-grid">
    <dt>Wavelength</dt><dd>{s.dom.wavelength} nm</dd><dt>Temperature</dt><dd>{s.dom.temp} °C</dd><dt>Voltage</dt><dd>{s.dom.volt} V</dd><dt>Laser bias</dt><dd>{s.dom.bias} mA</dd>
    <dt>Rx warning</dt><dd>{s.dom.lowWarn} dBm low · alarm {s.dom.lowAlarm} dBm</dd><dt>Status</dt><dd className={`dom-${s.dom.status}`}>{s.dom.status==='ok'?'Within thresholds':s.dom.status==='los'?'Loss of signal — check far-end optic, cable and polarity':s.dom.status==='low'?'Low light — clean connectors, check bends':'Too hot — add attenuation'}</dd>
   </dl>
  </div>}
  {active==='traffic'&&<div>
   <div className="pd-row"><span>Utilization</span><div className="util"><span style={{width:`${Math.min(100,s.counters.util)}%`}}/></div><b>{s.counters.util}%</b></div>
   <dl className="pd-grid">
    <dt>Input rate</dt><dd>{fmtRate(s.counters.inRate)}</dd><dt>Output rate</dt><dd>{fmtRate(s.counters.outRate)}</dd>
    <dt>Packets in</dt><dd>{fmtCount(s.counters.inPkts)}</dd><dt>Packets out</dt><dd>{fmtCount(s.counters.outPkts)}</dd>
    <dt>Input errors</dt><dd className={s.counters.inErr?'warn':''}>{fmtCount(s.counters.inErr)}</dd><dt>CRC</dt><dd className={s.counters.crc?'warn':''}>{fmtCount(s.counters.crc)}</dd><dt>Output drops</dt><dd>{fmtCount(s.counters.drops)}</dd>
   </dl>
  </div>}
  {active==='neighbors'&&<div>
   {s.neighbor?<div className="pd-neighbor"><strong>LLDP</strong><span>{s.neighbor.name} · {s.neighbor.portName}</span><small>{s.neighbor.model}{s.neighbor.via?` · via patch panel ${s.neighbor.via}`:''}</small></div>:<p className="fine">No LLDP neighbor (link must be up).</p>}
   {device.kind==='switch'&&<><h4 className="pd-h">MAC addresses learned on this port</h4>{s.macs.length?<table className="pd-table"><thead><tr><th>VLAN</th><th>MAC</th><th>Host</th></tr></thead><tbody>{s.macs.map(m=><tr key={m.mac}><td>{m.vlan}</td><td className="mono">{fmtMac(m.mac,'cisco')}</td><td>{m.name}</td></tr>)}</tbody></table>:<p className="fine">None learned.</p>}</>}
  </div>}
  {active==='poe'&&s.poe&&<dl className="pd-grid">
   <dt>Status</dt><dd>{s.poe.status==='delivering'?`Delivering to ${s.poe.device}`:s.poe.status==='none'?'No powered device':s.poe.status}</dd>
   <dt>Draw</dt><dd>{s.poe.watts} W of {s.poe.max} W (802.3at)</dd><dt>Class</dt><dd>{s.poe.cls||'—'}</dd>
  </dl>}
 </section>;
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
