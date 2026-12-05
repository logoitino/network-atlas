import {useMemo,useState} from 'react';
import type {Board} from '../board';
import type {Flow,TrafficResult} from '../net/traffic';
import {defaultFlows,presetMix} from '../net/traffic';

/* Shared traffic snapshot so port telemetry (tooltips, deep dive, health) can show measured load. */
let current:TrafficResult|null=null;
export const setTrafficSnapshot=(t:TrafficResult|null)=>{current=t;};
export const portTraffic=(device:string,port:string)=>{const p=current?.ports[`${device}:${port}`];return p?{inBps:p.inBps,outBps:p.outBps}:undefined;};

const APPS:{id:NonNullable<Flow['app']>;label:string;mix?:'web'|'east-west'|'elephant'|'voice'}[]=[
 {id:'web',label:'Web (TCP 443)',mix:'web'},{id:'storage',label:'East-west RPC',mix:'east-west'},{id:'backup',label:'Backup elephant (TCP)',mix:'elephant'},{id:'voice',label:'Voice (UDP RTP)',mix:'voice'},{id:'video',label:'Video (UDP)'},{id:'custom',label:'Custom'},
];
export const fmtMbps=(m:number)=>m>=1000?`${(m/1000).toFixed(m>=10000?0:1)} Gb/s`:m>=1?`${m.toFixed(m>=100?0:1)} Mb/s`:`${Math.round(m*1000)} kb/s`;
export const utilColor=(u:number)=>u>=1?'#d23b3b':u>=.8?'#e07a1f':u>=.5?'#e0b000':u>0?'#17a35f':'#9aa8af';

/** Packet Tracer "Traffic Generator"-style panel: define flows, run them, read per-flow results. */
export function TrafficPanel({board,flows,setFlows,running,setRunning,result,onClose,onShowPath}:{board:Board;flows:Flow[];setFlows:(f:Flow[])=>void;running:boolean;setRunning:(b:boolean)=>void;result:TrafficResult|null;onClose:()=>void;onShowPath:(cables:string[])=>void}){
 const hosts=board.devices.filter(d=>d.kind!=='patch'&&(d.kind as string)!=='power');
 const [f,setF]=useState({src:hosts[0]?.id??'',dst:hosts[1]?.id??'',app:'web' as NonNullable<Flow['app']>,rate:'100'});
 const byId=useMemo(()=>new Map(result?.flows.map(r=>[r.id,r])??[]),[result]);
 const name=(id:string)=>board.devices.find(d=>d.id===id)?.name??id;
 const add=()=>{if(!f.src||!f.dst||f.src===f.dst)return;const tpl=APPS.find(a=>a.id===f.app)?.mix;const base=tpl?presetMix(tpl):{proto:f.app==='video'||f.app==='voice'?'udp' as const:'tcp' as const,rateMbps:100};setFlows([...flows,{...base,app:f.app,id:'f'+Date.now().toString(36)+flows.length,src:f.src,dst:f.dst,rateMbps:Math.max(.01,Number(f.rate)||base.rateMbps)}]);};
 const tot=result?result.flows.reduce((a,r)=>a+r.deliveredMbps,0):0;
 return <section className="traffic-panel" role="dialog" aria-label="Traffic generator">
  <header><strong>Traffic generator</strong><span className={`tg-state${running?' on':''}`}>{running?'● Running':'Stopped'}</span><span className="lg-spacer"/>
   <button className={running?'':'primary'} onClick={()=>setRunning(!running)} disabled={!flows.length}>{running?'Stop':'Start'}</button>
   <button onClick={onClose} aria-label="Close traffic generator">×</button></header>
  <div className="tg-body">
   <div className="tg-add">
    <label><span>From</span><select value={f.src} onChange={e=>setF({...f,src:e.target.value})} aria-label="Flow source">{hosts.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
    <label><span>To</span><select value={f.dst} onChange={e=>setF({...f,dst:e.target.value})} aria-label="Flow destination">{hosts.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
    <label><span>App</span><select value={f.app} onChange={e=>setF({...f,app:e.target.value as NonNullable<Flow['app']>})} aria-label="Flow application">{APPS.map(a=><option key={a.id} value={a.id}>{a.label}</option>)}</select></label>
    <label><span>Mb/s</span><input value={f.rate} onChange={e=>setF({...f,rate:e.target.value})} aria-label="Flow rate in Mb/s" inputMode="decimal"/></label>
    <button onClick={add}>Add flow</button>
   </div>
   <div className="tg-presets"><button onClick={()=>setFlows(defaultFlows(board))}>Suggest flows for this network</button>{flows.length>0&&<button onClick={()=>setFlows([])}>Clear</button>}</div>
   {result&&running&&<div className="tg-summary"><b>{fmtMbps(tot)}</b> delivered · {result.flows.filter(r=>!r.ok).length} failed · {Object.values(result.links).filter(l=>l.util>=.8).length} hot links</div>}
   {result&&running&&result.warnings.length>0&&<ul className="tg-warn">{result.warnings.slice(0,4).map((w,i)=><li key={i}>{w}</li>)}</ul>}
   <table className="tg-flows"><thead><tr><th>Flow</th><th>Offered</th><th>Delivered</th><th>Latency</th><th>Loss</th><th/></tr></thead>
    <tbody>{flows.map(fl=>{const r=running?byId.get(fl.id):undefined;return <tr key={fl.id} className={r&&!r.ok?'bad':''} onClick={()=>r&&onShowPath(r.path.map(h=>h.cable).filter((c):c is string=>Boolean(c)))} title={r?.reason??(r?`${r.hops} hops${r.bottleneck?` · bottleneck ${fmtMbps(r.bottleneck.capacityMbps)}`:''}`:'')}>
     <td><span className={`tg-app app-${fl.app??'custom'}`}>{fl.app??fl.proto}</span> {name(fl.src)} → {name(fl.dst)}</td><td>{fmtMbps(fl.rateMbps)}</td>
     <td>{r?(r.ok?fmtMbps(r.deliveredMbps):'—'):''}</td><td>{r?.ok?`${r.latencyMs.toFixed(2)} ms`:''}</td><td className={r&&r.lossPct>1?'warn':''}>{r?(r.ok?`${r.lossPct.toFixed(1)}%`:r.reason??'fail'):''}</td>
     <td><button aria-label="Remove flow" onClick={e=>{e.stopPropagation();setFlows(flows.filter(x=>x.id!==fl.id));}}>×</button></td></tr>;})}
     {!flows.length&&<tr><td colSpan={6} className="fine">No flows yet. Add one, or let the lab suggest typical traffic for this network.</td></tr>}</tbody></table>
   <p className="fine">Steady-state model: links fill to their negotiated speed, TCP shares fairly, UDP drops the excess, and routing/ECMP/STP decide each path. Click a flow to highlight its path. Counters feed every port tooltip and the CLI's show interfaces.</p>
  </div>
 </section>;
}
