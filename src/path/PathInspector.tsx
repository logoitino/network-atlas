/* Path Inspector: end-to-end path & length engineering view (end user → ISP, or device → device). */
import {useEffect,useMemo,useState} from 'react';
import type {EngineClient,PathReportResult} from '../net/worker/browser.ts';
import type {Board,Device} from '../board.ts';
import type {NetRuntime} from '../net/types.ts';
import {deviceRole,ROLE_STYLE,type Role} from '../roles.ts';
import {rateLabel} from '../portTelemetry.ts';
import {pathReport,applyFix,internetNode,type PathHop,type PathLink,type PathReport,type Suggestion} from './endToEnd.ts';
import {setCableLength,ENDPOINT_ROLES,lengthLabel,type LengthPart} from './lengths.ts';
import {orderPlan} from './order.ts';
import {fmtTime,fmtTimeUs} from './format.ts';
import type {Verdict} from './budget.ts';
import {ENCAP_OVERHEAD,type Encap,type PathPerformance} from './performance.ts';
import {faultsOffPath} from '../net/faults.ts';
import './path.css';

export type PathInspectorProps={/** v36: engine worker client (Path traces off the UI thread) */engine?:EngineClient;board:Board;rt?:NetRuntime;fromId?:string;onChange:(b:Board,msg:string)=>void;onFocus:(deviceId:string)=>void;onClose:()=>void;
 /** Optional: open the World view to place devices in sites/zones (enables geometric lengths and the Wi-Fi heat map). */onPlaceSites?:()=>void};

const PART_COLOR:Record<LengthPart,string>={'patch cord':'#60a5fa',horizontal:'#2563eb','riser/backbone':'#7c3aed','tray route':'#0d9488',slack:'#cbd5e1','service loop':'#94a3b8','outside plant':'#d97706',drop:'#f59e0b'};
const ACCESS_SHORT:Record<string,string>={gpon:'provider GPON',fibre:'provider fibre',dsl:'provider DSL loop',coax:'provider coax'};
const VERDICT_TXT:Record<Verdict,string>={pass:'Within spec',warn:'Marginal',fail:'Out of spec',unknown:'Not assessed'};
const fmtM=(m:number)=>m>=1000?`${(m/1000).toFixed(m>=10000?1:2)} km`:`${m.toFixed(m<10?1:0)} m`;
const fmtMs=fmtTime,fmtUs=fmtTimeUs;

function RoleIcon({role,size=30}:{role:Role;size?:number}){
 const s=ROLE_STYLE[role];
 return <span className="pi-icon" style={{width:size,height:size,background:s.color}} title={s.label}>
  <svg viewBox="0 0 24 24" width={size*0.62} height={size*0.62} aria-hidden="true"><path d={s.icon} fill="none" stroke={s.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"/></svg>
 </span>;
}

/** Cable cross-section: twisted pairs, duplex / MPO fibres, twinax, or a radio symbol. */
function CrossSection({link}:{link:PathLink}){
 const m=link.budget?.medium,jacket=link.color,t=link.cableType??'';
 if(link.wireless)return <svg viewBox="0 0 64 64" className="pi-xs" aria-label="Wi-Fi radio"><circle cx="32" cy="32" r="30" fill="#fdf2f8" stroke={jacket} strokeWidth="2"/>{[10,18,26].map(r=><path key={r} d={`M${32-r} ${40-r*0.35}a${r} ${r} 0 0 1 ${2*r} 0`} fill="none" stroke={jacket} strokeWidth="2.5" strokeLinecap="round"/>)}<circle cx="32" cy="44" r="3" fill={jacket}/></svg>;
 const ring=<circle cx="32" cy="32" r="29" fill="#f8fafc" stroke={jacket} strokeWidth="5"/>;
 if(m==='cat5e'||m==='cat6'||m==='cat6a'||m==='cat8'){
  const pairs=['#2563eb','#f97316','#16a34a','#92400e'];
  return <svg viewBox="0 0 64 64" className="pi-xs" aria-label="Four twisted pairs">{ring}{m!=='cat5e'&&m!=='cat6'&&<circle cx="32" cy="32" r="24" fill="none" stroke="#a3a3a3" strokeWidth="1.5" strokeDasharray="2 1.5"/>}{(m==='cat6'||m==='cat6a')&&<path d="M32 12V52M12 32H52" stroke="#cbd5e1" strokeWidth="2"/>}
   {pairs.map((c,i)=>{const a=Math.PI/4+i*Math.PI/2,cx=32+Math.cos(a)*11,cy=32+Math.sin(a)*11;return <g key={c}><circle cx={cx-3} cy={cy} r="4" fill={c}/><circle cx={cx+3} cy={cy} r="4" fill="#fff" stroke={c} strokeWidth="2"/></g>;})}</svg>;
 }
 if(m==='dac'||m==='aec')return <svg viewBox="0 0 64 64" className="pi-xs" aria-label="Twinax">{ring}{[0,1,2,3].map(i=>{const a=i*Math.PI/2,cx=32+Math.cos(a)*12,cy=32+Math.sin(a)*12;return <g key={i}><circle cx={cx} cy={cy} r="6.5" fill="#e5e7eb" stroke="#6b7280"/><circle cx={cx-2.3} cy={cy} r="1.8" fill="#b45309"/><circle cx={cx+2.3} cy={cy} r="1.8" fill="#b45309"/></g>;})}</svg>;
 if(t.startsWith('mpo'))return <svg viewBox="0 0 64 64" className="pi-xs" aria-label="MPO-12 ribbon">{ring}<rect x="12" y="27" width="40" height="10" rx="2" fill="#fff" stroke="#94a3b8"/>{Array.from({length:12},(_,i)=><circle key={i} cx={14.5+i*3.2} cy="32" r="1.3" fill={['#2563eb','#f97316','#16a34a','#92400e','#64748b','#f8fafc','#dc2626','#111827','#facc15','#7c3aed','#ec4899','#22d3ee'][i]} stroke="#475569" strokeWidth=".3"/>)}</svg>;
 return <svg viewBox="0 0 64 64" className="pi-xs" aria-label="Duplex fiber"><circle cx="22" cy="32" r="13" fill="#f8fafc" stroke={jacket} strokeWidth="4"/><circle cx="42" cy="32" r="13" fill="#f8fafc" stroke={jacket} strokeWidth="4"/>{[22,42].map(x=><g key={x}><circle cx={x} cy="32" r="5" fill="#fef3c7" stroke="#d6d3d1"/><circle cx={x} cy="32" r={m==='os2'?1:2.4} fill="#0ea5e9"/></g>)}</svg>;
}

function marginalReason(link:PathLink):string{
 const b=link.budget;if(!link.up)return link.reason;if(!b)return '';
 const r=b.reach,o=b.gpon??b.optical;
 if(r.verdict==='fail')return r.note;
 if(o?.verdict==='fail')return `optical loss ${o.lossDb} dB exceeds the ${o.budgetDb} dB budget.`;
 if(b.poe?.verdict==='fail')return b.poe.notes[0]??'PoE cannot be delivered.';
 if(b.access?.verdict==='fail')return `provider access — ${b.access.note}`;
 if(r.verdict==='warn')return `${fmtM(r.lengthM)} is past the ${r.limitM} m nominal ${r.standard} reach.`;
 if(o?.verdict==='warn')return `optical margin ${o.marginDb} dB, below the ${o.requiredMarginDb} dB design margin (${o.standard}).`;
 if(b.poe?.verdict==='warn')return `PoE drop ${b.poe.dropV} V (${Math.round(b.poe.dropV/b.poe.pseV*100)} % of ${b.poe.pseV} V).`;
 if(b.access?.verdict==='warn')return `provider access — ${b.access.note}`;
 return '';
}

function Gauge({pct,verdict,label}:{pct:number;verdict:Verdict;label:string}){
 const w=Math.max(2,Math.min(100,pct));
 return <div className="pi-gauge" title={label}><div className={`pi-gauge-fill ${verdict}`} style={{width:`${w}%`}}/>{pct>100&&<span className="pi-gauge-over">{pct}%</span>}<span className="pi-gauge-cap"/></div>;
}

function LengthBar({link}:{link:PathLink}){
 const parts=link.length.breakdown,total=Math.max(0.1,parts.reduce((s,p)=>s+p.m,0));
 // log-ish scale so a 2 m cord next to 2 km of outside plant stays visible
 const weight=(m:number)=>Math.max(0.06,Math.log10(1+m)/Math.log10(1+total));const sum=parts.reduce((s,p)=>s+weight(p.m),0);
 return <div className="pi-lenbar-wrap"><div className="pi-lenbar">{parts.map((p,i)=><span key={i} style={{flex:weight(p.m)/sum,background:PART_COLOR[p.part]}} title={`${p.part}: ${fmtM(p.m)}`}/>)}</div>
  <ul className="pi-legend">{parts.map((p,i)=><li key={i}><i style={{background:PART_COLOR[p.part]}}/>{p.part} <b>{fmtM(p.m)}</b></li>)}</ul></div>;
}

function LengthEditor({link,onSet}:{link:PathLink;onSet:(m:number|undefined)=>void}){
 const [v,setV]=useState('');const explicit=link.length.basis==='explicit'||(link.length.basis==='wan'&&link.length.notes.some(n=>/user-entered/.test(n)));
 return <div className="pi-edit" role="group" aria-label="Measured cable length">
  <label>Measured length<input id={link.cableId?`pi-len-${link.cableId}`:undefined} type="number" min="0.1" step="0.1" inputMode="decimal" placeholder={String(link.length.meters)} value={v} onChange={e=>setV(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();const n=Number(v);if(Number.isFinite(n)&&n>0){onSet(n);setV('');}}}} aria-label="Measured cable length in metres"/><span>m</span></label>
  <button type="button" disabled={!v} onClick={()=>{const n=Number(v);if(Number.isFinite(n)&&n>0){onSet(n);setV('');}}}>Set</button>{explicit&&<button type="button" className="ghost" onClick={()=>onSet(undefined)}>Use estimate</button>}
 </div>;
}

function LinkCard({board,hop,next,link,open,onToggle,onSetLength}:{board:Board;hop:PathHop;next:PathHop;link:PathLink;open:boolean;onToggle:()=>void;onSetLength:(m:number|undefined)=>void}){
 const b=link.budget,v:Verdict=!link.up?'fail':b?.verdict??'unknown',r=b?.reach;
 return <div className={`pi-link ${v}`}>
  <div className="pi-rail" style={{background:link.wireless?`repeating-linear-gradient(${link.color} 0 5px,transparent 5px 9px)`:link.color}}/>
  <button className="pi-link-head" onClick={onToggle} aria-expanded={open}>
   <span className="pi-link-title">{link.label}</span>
   <span className="pi-chips"><span className={`pi-chip len-${lengthLabel(link.length).tone}`} title={lengthLabel(link.length).badge}>{link.length.wan?`${lengthLabel(link.length).text} hand-off + ${fmtM(link.length.meters-link.length.wan.handoffM)} ${ACCESS_SHORT[link.length.wan.access]}`:link.wireless?'radio':lengthLabel(link.length).text}{!link.wireless&&link.length.confidence==='typical'&&' · est.'}</span><span className="pi-chip">{link.speedLabel}</span>{r&&r.limitM>0&&<span className={`pi-chip ${r.verdict}`}>{r.standard} · {r.pct}%</span>}{link.poe&&<span className="pi-chip poe">PoE c{link.poe.cls} · {link.poe.watts} W</span>}<span className={`pi-dot ${v}`} title={VERDICT_TXT[v]}/></span>
   <span className="pi-caret">{open?'▾':'▸'}</span>
  </button>
  {open&&<div className="pi-link-body">
   {v!=='pass'&&v!=='unknown'&&<p className={`pi-why ${v}`}>{VERDICT_TXT[v]}: {marginalReason(link)}</p>}
   <div className="pi-grid">
    <div className="pi-xs-box"><CrossSection link={link}/><div className="pi-small">{link.connector}</div></div>
    <dl className="pi-kv">
     <dt>Ports</dt><dd>{hop.outPortName??'—'} → {next.inPortName??'—'}</dd>
     <dt>Speed</dt><dd>{link.speedLabel} · {link.duplex}</dd>
     {b&&<><dt>Medium</dt><dd>{b.mediumLabel}{b.optic?` · ${b.optic.standard}`:''}</dd></>}
     <dt>Length basis</dt><dd>{link.length.basis}{link.length.wan?` · our ${fmtM(link.length.wan.handoffM)} hand-off cord + ${fmtM(link.length.meters-link.length.wan.handoffM)} ${ACCESS_SHORT[link.length.wan.access]}`:''}</dd>
     <dt>Status</dt><dd>{link.reason}</dd>
    </dl>
   </div>
   {!link.wireless&&<><h4>Length <span className={`pi-lenbadge ${lengthLabel(link.length).tone}`}>{lengthLabel(link.length).badge}</span></h4><LengthBar link={link}/>{(()=>{const c=board.cables.find(x=>x.id===link.cableId);const P=c&&orderPlan(board,c);return P?<p className="pi-note">{P.picked!==undefined?`Ordered ${P.picked} m for a ${P.confidence==='measured'?'':'≈ '}${P.runText} run${P.fits?'':' — too short'}.`:P.autoLabel.replace(/^Auto: /,'Order: ')}</p>:null;})()}</>}
   {r&&r.limitM>0&&<><h4>Reach <span className="pi-sub">{r.standard} on {b!.mediumLabel}</span></h4><Gauge pct={r.pct} verdict={r.verdict} label={r.note}/><div className="pi-gauge-scale"><span>{fmtM(r.lengthM)} used</span><span>limit {fmtM(r.limitM)}</span></div><p className="pi-note">{r.note}</p></>}
   {b?.optical&&<><h4>Optical budget <span className="pi-sub">{b.optical.standard} @ {b.optical.wavelengthNm} nm</span></h4><BudgetTable o={b.optical}/></>}
   {b?.access&&(b.access.kind==='dsl'||b.access.kind==='coax')&&<><h4>Provider access <span className="pi-sub">{b.access.label}</span></h4><p className="pi-note">{b.access.note}</p></>}
   {b?.gpon&&<><h4>GPON access budget <span className="pi-sub">class {b.gpon.cls}, 1:{b.gpon.split}</span></h4><BudgetTable o={b.gpon}/></>}
   {b?.poe&&<><h4>PoE <span className="pi-sub">{b.poe.std}</span></h4><dl className="pi-kv cols"><dt>Class</dt><dd>{b.poe.cls} · {b.poe.pdW} W at PD</dd><dt>PSE</dt><dd>{b.poe.pseV} V min</dd><dt>Loop R</dt><dd>{b.poe.loopOhm} Ω ({b.poe.pairs}-pair, {b.poe.awg} AWG)</dd><dt>Current</dt><dd>{b.poe.currentA} A</dd><dt>Drop</dt><dd className={b.poe.verdict}>{b.poe.dropV} V → {b.poe.pdV} V at PD</dd><dt>Cable loss</dt><dd>{b.poe.lossW} W</dd></dl>{b.poe.notes.map(n=><p key={n} className="pi-note">{n}</p>)}</>}
   {b?.copperNote&&<p className="pi-note">{b.copperNote}</p>}
   <h4>Latency on this link</h4>
   <div className="pi-lat"><span>serialization <b>{fmtUs(link.latency.serializationUs)}</b></span><span>propagation <b>{fmtUs(link.latency.propagationUs)}</b></span>{link.latency.wifiUs>0&&<span>Wi-Fi airtime <b>{fmtUs(link.latency.wifiUs)}</b></span>}</div>
   {!link.wireless&&link.cableId&&<LengthEditor link={link} onSet={onSetLength}/>}
   {(link.length.notes.length>0||(b?.assumptions.length??0)>0)&&<details className="pi-assume"><summary>Basis & assumptions</summary><ul>{[...link.length.notes,...(b?.assumptions??[]),...(b?.optical?.notes??[])].map((n,i)=><li key={i}>{n}</li>)}</ul></details>}
  </div>}
 </div>;
}

function BudgetTable({o}:{o:{items:{label:string;db:number}[];lossDb:number;budgetDb:number;marginDb:number;requiredMarginDb:number;verdict:Verdict;txMinDbm?:number;rxSensDbm?:number}}){
 const pct=o.budgetDb>0?Math.round(o.lossDb/o.budgetDb*100):100;
 return <div className="pi-budget">
  <Gauge pct={pct} verdict={o.verdict} label={`Loss ${o.lossDb} of ${o.budgetDb} dB`}/>
  <table><tbody>{o.items.map(i=><tr key={i.label}><td>{i.label}</td><td>{i.db.toFixed(2)} dB</td></tr>)}
   <tr className="sum"><td>Total loss</td><td>{o.lossDb.toFixed(2)} dB</td></tr>
   <tr><td>Power budget{o.txMinDbm!==undefined?` (Tx typ ${o.txMinDbm} dBm, Rx alarm ${o.rxSensDbm} dBm)`:''}</td><td>{o.budgetDb.toFixed(2)} dB</td></tr>
   <tr className={`sum ${o.verdict}`}><td>Margin {o.requiredMarginDb?`(want ≥ ${o.requiredMarginDb} dB)`:''}</td><td>{o.marginDb.toFixed(2)} dB</td></tr></tbody></table>
 </div>;
}

function HopRow({hop,last,onFocus}:{hop:PathHop;last:boolean;onFocus:(id:string)=>void}){
 return <div className="pi-hop">
  <RoleIcon role={hop.role}/>
  <div className="pi-hop-main">
   <div className="pi-hop-top"><button className="pi-name" onClick={()=>onFocus(hop.deviceId)} title="Show on map">{hop.name}</button><span className="pi-role">{hop.roleLabel}</span>{hop.forwardUs>0&&<span className="pi-fwd" title={hop.forwardBasis==='spec'?'Datasheet latency':'Typical forwarding latency (assumption)'}>{fmtUs(hop.forwardUs)}</span>}</div>
   <div className="pi-model">{hop.model}</div>
   <div className="pi-l3">
    {hop.inPortName&&<span>in <b>{hop.inPortName}</b></span>}{hop.outPortName&&!last&&<span>out <b>{hop.outPortName}</b></span>}
    {hop.l3.vlan!==undefined&&<span>VLAN {hop.l3.vlan}</span>}{hop.l3.subnet&&<span>{hop.l3.subnet}</span>}{hop.l3.gateway&&<span>gw {hop.l3.gateway}</span>}{hop.l3.note&&<span className="muted">{hop.l3.note}</span>}
   </div>
   {hop.l3.nat&&<div className="pi-nat">NAT · {hop.l3.nat}</div>}
  </div>
 </div>;
}

function Assumptions({r,onSetLength,onPlaceSites}:{r:PathReport;onSetLength:(cableId:string)=>void;onPlaceSites?:()=>void}){
 const a=r.assumptions;if(!a.length)return null;const typical=a.filter(x=>/typical|assumed/.test(x.text)).length;
 return <div className={`pi-assumptions ${typical?'strong':''}`} role="note">
  <div className="pi-asm-head"><b>{typical?`${typical} input${typical===1?' is':'s are'} assumed`:'Estimated inputs'}</b><span>Results are only as good as these — replace them with real values.</span>{onPlaceSites&&a.some(x=>x.action==='place-sites')&&<button className="pi-fix" onClick={onPlaceSites}>Place sites</button>}</div>
  <ul>{a.slice(0,6).map((x,i)=><li key={i}><span>{x.text}</span>{x.action==='set-length'&&x.cableId&&<button onClick={()=>onSetLength(x.cableId!)}>Set length</button>}{x.action==='place-sites'&&onPlaceSites&&<button onClick={onPlaceSites}>Place sites</button>}</li>)}{a.length>6&&<li className="pi-small">+ {a.length-6} more estimated inputs</li>}</ul>
 </div>;
}

function Totals({r,elsewhere=0}:{r:PathReport;elsewhere?:number}){
 const t=r.totals,worst=t.health.verdict;
 return <div className="pi-totals">
  <div><span>End-to-end length</span><b>{fmtM(t.lengthM)}</b><small>{t.lengthM>t.premisesM+1?`${fmtM(t.premisesM)} on premises`:`${t.hops} hops`}</small></div>
  <div><span>Latency one-way</span><b>{fmtMs(t.oneWayMs)}</b><small>RTT {fmtMs(t.rttMs)}</small></div>
  <div><span>Bottleneck</span><b>{t.bottleneck?rateLabel(t.bottleneck.mbps):'—'}</b><small title={t.bottleneck?.label}>{t.bottleneck?.label??''}</small></div>
  <div><span>Health</span><b className={worst}>{VERDICT_TXT[worst]}</b><small title={t.health.reason}>{worst==='pass'?`${t.spofs.length} single point${t.spofs.length===1?'':'s'} of failure`:t.health.reason}{elsewhere>0?` · ${elsewhere} fault${elsewhere===1?'':'s'} elsewhere on the board`:''}</small></div>
 </div>;
}

const fmtMbps=(m:number)=>!Number.isFinite(m)?'—':m>=1000?`${(m/1000).toFixed(m>=10000?0:1)} Gb/s`:`${Math.round(m)} Mb/s`;
function Performance({p,onFocus}:{p:PathPerformance;onFocus:(id:string)=>void}){
 return <section className="pi-perf">
  <h3>Performance</h3>
  <div className="pi-perf-grid">
   <div><span>TCP throughput</span><b>{fmtMbps(p.tcp.mbps)}</b><small>limited by {p.tcp.limitedBy}</small></div>
   <div><span>RTT</span><b>{fmtMs(p.rttMs)}</b><small title={p.rttBasis}>{p.rttBasis}</small></div>
   <div><span>Jitter idle → loaded</span><b>{fmtTime(p.jitter.idleMs)} → {fmtTime(p.jitter.loadedMs)}</b><small>{p.jitter.worstQueue?`queue at ${p.jitter.worstQueue.hop}`:'no congested hop'}</small></div>
   <div><span>MTU / overlay</span><b>{p.mtu.pathMtu} B{p.mtu.overheadB?` − ${p.mtu.overheadB} B`:''}</b><small className={p.mtu.fragmentation?'warn':''}>{p.mtu.fragmentation?'fragmentation risk':`MSS ${p.mssBytes} B`}</small></div>
  </div>
  <h4>What limits performance here</h4>
  <ol className="pi-limits">{p.limiters.slice(0,6).map((l,i)=><li key={i} className={l.contention?'shared':''}><div className="pi-lim-top"><b>{l.factor}</b><span>{fmtMbps(l.mbps)}</span></div><p className="pi-small">{l.fix}</p>{l.deviceId&&<button className="ghost" onClick={()=>onFocus(l.deviceId!)}>Show on map</button>}</li>)}</ol>
  {p.wifi&&<><h4>Wi-Fi hop <span className="pi-sub">{p.wifi.apName}</span></h4><dl className="pi-kv cols"><dt>RSSI</dt><dd className={p.wifi.rssiDbm<-67?'warn':''}>{p.wifi.rssiDbm} dBm ({p.wifi.rssiSource})</dd><dt>Rate</dt><dd>MCS {p.wifi.mcs} · {p.wifi.phyMbps} Mb/s PHY</dd><dt>Channel</dt><dd>{p.wifi.band} · {p.wifi.widthMhz} MHz</dd><dt>Sharing</dt><dd>{p.wifi.coChannelAps} co-ch · {p.wifi.clients} clients</dd><dt>Effective</dt><dd>{fmtMbps(p.wifi.effectiveMbps)}</dd><dt>Airtime</dt><dd>{fmtTime(p.wifi.airtimeMs)}</dd></dl>{p.wifi.notes.slice(0,2).map(n=><p key={n} className="pi-note">{n}</p>)}</>}
  {p.firewalls.length>0&&<><h4>Firewall / NAT</h4>{p.firewalls.map(f=><div key={f.deviceId} className="pi-fw"><b>{f.name}</b>{f.sessionPct!==undefined&&<span className={f.sessionPct>=80?'warn':''}> · sessions {f.sessionPct}% of {(f.maxSessions??f.natEntries)!.toLocaleString('en-US')}</span>}{f.notes.slice(0,2).map(n=><p key={n} className="pi-small">{n}</p>)}</div>)}</>}
  {(p.mtu.notes.length>0||p.jitter.notes.length>0)&&<details className="pi-assume"><summary>TCP, jitter and MTU detail</summary><ul>{[...p.tcp.notes,...p.jitter.notes,...p.mtu.notes].map((n,i)=><li key={i}>{n}</li>)}{p.jitter.queues.map(q=><li key={q.deviceId}>{q.hop}: {q.queueMB} MB queue drains at {fmtMbps(q.drainMbps)} → {fmtTime(q.queueMs)} ({q.basis==='spec'?`25 % of the ${q.bufferMB} MB shared buffer`:'buffer assumed'}).</li>)}</ul></details>}
 </section>;
}

export default function PathInspector({engine,board,rt,fromId,onChange,onFocus,onClose,onPlaceSites}:PathInspectorProps){
 const devices=useMemo(()=>[...board.devices].filter(d=>d.kind!=='power').sort((a,b)=>{const ea=ENDPOINT_ROLES.has(deviceRole(a,board))?0:1,eb=ENDPOINT_ROLES.has(deviceRole(b,board))?0:1;return ea-eb||a.name.localeCompare(b.name,undefined,{numeric:true});}),[board]);
 /* a beginner traces from a PC to the Internet: PC first, then laptop/phone, then any other endpoint (never an AP by default) */
 const defFrom=(fromId&&board.devices.some(d=>d.id===fromId)?fromId:undefined)??devices.find(d=>d.kind==='workstation')?.id??devices.find(d=>d.kind==='phone')?.id??devices.find(d=>ENDPOINT_ROLES.has(deviceRole(d,board))&&d.kind!=='ap')?.id??devices.find(d=>ENDPOINT_ROLES.has(deviceRole(d,board)))?.id??devices.find(d=>d.kind==='server')?.id??devices[0]?.id??'';
 const [from,setFrom]=useState(defFrom);const [to,setTo]=useState<string>('internet');const [encap,setEncap]=useState<Encap|'auto'>('auto');const [open,setOpen]=useState<Record<number,boolean>>({});
 const src=board.devices.some(d=>d.id===from)?from:defFrom;
 const toId=to==='internet'||board.devices.some(d=>d.id===to)?to:'internet',opts=encap==='auto'?{}:{encap};
 // v36: with the engine worker the trace runs off the UI thread; the last result stays on screen while a new one computes
 const local=useMemo(()=>!engine&&src?pathReport(board,src,toId,rt,opts):undefined,[engine,board,src,toId,rt,encap]); // eslint-disable-line react-hooks/exhaustive-deps
 const [remote,setRemote]=useState<{key:string;r:PathReportResult}|null>(null),[pending,setPending]=useState(false);
 useEffect(()=>{if(!engine||!src){setRemote(null);return;}let alive=true;setPending(true);const key=`${src}>${toId}>${encap}`;
  const go=(n:number)=>{engine.update(board);engine.pathReport(src,toId,opts).then(r=>{if(!alive)return;if(r){setRemote({key,r:r.value});setPending(false);}else if(n>0)go(n-1);else setPending(false);}).catch(()=>{if(alive)setPending(false);});};
  go(4);return()=>{alive=false;};},[engine,board,src,toId,encap]); // eslint-disable-line react-hooks/exhaustive-deps
 const report:PathReportResult|ReturnType<typeof pathReport>|undefined=engine?remote?.r:local;
 const elsewhere=report?('elsewhere' in report?(report as PathReportResult).elsewhere:faultsOffPath(board,report.hops.map(h=>h.deviceId),report.hops.flatMap(h=>h.link?.cableId?[h.link.cableId]:[]))):0;
 const inet=internetNode(board);
 const opt=(d:Device)=><option key={d.id} value={d.id}>{d.name} · {ROLE_STYLE[deviceRole(d,board)].label}</option>;
 const fix=(s:Suggestion)=>{if(!s.fix)return;const r=applyFix(board,s.fix);if('error' in r)onChange(board,r.error);else onChange(r.board,r.msg);};
 const focusOf=(s:Suggestion)=>s.deviceId??(s.cableId?board.cables.find(c=>c.id===s.cableId)?.a.device:undefined);
 return <section className="pi" aria-label="Path inspector">
  <header className="pi-head"><div><h2>Path &amp; length engineering</h2><p>Every hop, cable, length and budget from the end user to the {inet?'ISP':'network edge'}.</p></div><button className="pi-x" onClick={onClose} aria-label="Close path inspector">×</button></header>
  <div className="pi-pick">
   <label>From<select value={src} onChange={e=>{setFrom(e.target.value);setOpen({});}}>{devices.map(opt)}</select></label>
   <span className="pi-arrow">→</span>
   <label>To<select value={to} onChange={e=>{setTo(e.target.value);setOpen({});}}><option value="internet">{inet?`Internet (via ${inet.name})`:'Internet / network edge'}</option>{devices.filter(d=>d.id!==src).map(opt)}</select></label>
   <label className="pi-narrow">Overlay<select value={encap} onChange={e=>setEncap(e.target.value as Encap|'auto')}><option value="auto">Auto-detect</option>{(Object.keys(ENCAP_OVERHEAD) as Encap[]).map(k=><option key={k} value={k}>{k==='none'?'None':`${ENCAP_OVERHEAD[k].label.split(' (')[0]} +${ENCAP_OVERHEAD[k].bytes} B`}</option>)}</select></label>
  </div>
  {engine&&pending&&<p className="pi-computing" role="status" aria-live="polite">computing…</p>}
  {!report?<p className="pi-empty">{engine&&pending&&src?'Tracing the path…':'Add devices to trace a path.'}</p>:<>
   <Totals r={report} elsewhere={elsewhere}/>
   <Assumptions r={report} onPlaceSites={onPlaceSites} onSetLength={cid=>{const i=report.hops.findIndex(h=>h.link?.cableId===cid);if(i<0)return;setOpen(o=>({...o,[i]:true}));setTimeout(()=>{const el=document.getElementById(`pi-len-${cid}`) as HTMLInputElement|null;el?.scrollIntoView({block:'center',behavior:'smooth'});el?.focus();},60);}}/>
   {report.source==='topology'&&<p className="pi-banner">{report.reason?`Physical cable path — traffic is not forwarded: ${report.reason}.`:report.notes.find(n=>/No ISP/.test(n))??'Physical cable path (topology search).'}</p>}
   <div className="pi-body">
    <ol className="pi-timeline">{report.hops.map((h,i)=>{const nx=report.hops[i+1];return <li key={h.deviceId+i}>
     <HopRow hop={h} last={!nx} onFocus={onFocus}/>
     {h.link&&nx&&<LinkCard board={board} hop={h} next={nx} link={h.link} open={Boolean(open[i])} onToggle={()=>setOpen(o=>({...o,[i]:!o[i]}))} onSetLength={m=>onChange(setCableLength(board,h.link!.cableId!,m),m===undefined?'Cable length reset to the estimate.':`Cable length set to ${m} m.`)}/>}
    </li>;})}</ol>
    <aside className="pi-side">
     {report.performance&&<Performance p={report.performance} onFocus={onFocus}/>}
     <h3>Findings</h3>
     <ul className="pi-sugg">{report.suggestions.map((s,i)=><li key={i} className={s.severity}><span className="pi-sev">{s.severity==='ok'?'OK':s.severity}</span><p>{s.text}</p>
      <div className="pi-act">{focusOf(s)&&<button onClick={()=>onFocus(focusOf(s)!)}>Show on map</button>}{s.fix&&<button className="pi-fix" onClick={()=>fix(s)}>{s.fix.label}</button>}</div></li>)}</ul>
     {report.totals.oversub.length>0&&<><h3>Oversubscription</h3><table className="pi-table"><tbody>{report.totals.oversub.map(o=><tr key={o.deviceId}><td>{o.name}<small className="pi-small" style={{display:'block'}}>{o.tier==='leaf'?'DC leaf · guideline ≤ 3:1':o.tier==='access'?'campus access · guideline ≤ 20:1':'distribution / core'}</small></td><td>downlink {rateLabel(o.accessMbps)} : uplink {rateLabel(o.uplinkMbps)}</td><td className={o.limit&&o.ratio>o.limit?'warn':''}>= {o.ratio} : 1{o.limit?<small className="pi-small" style={{display:'block'}}>{o.ratio>o.limit?`over the ${o.limit} : 1 guideline`:o.ratio<=o.limit/2?`well under ${o.limit} : 1`:`within ${o.limit} : 1`}</small>:null}</td></tr>)}</tbody></table></>}
     {report.performance&&report.performance.failures.length>0&&<><h3>Failure causes on this path</h3><ul className="pi-fail">{report.performance.failures.slice(0,12).map((f,i)=><li key={i} className={f.severity}><span className="pi-sev">{f.active?'ACTIVE · ':''}{f.layer} · {f.severity}{f.cause?` · ${f.cause}`:''}</span><p><b>{f.title}</b></p><p className="pi-small">{f.detail}</p>{f.fix&&<p className="pi-small"><b>Fix:</b> {f.fix}</p>}{f.symptoms&&<p className="pi-small"><b>Symptoms:</b> {f.symptoms.slice(0,3).join('; ')}</p>}{f.deviceId&&<div className="pi-act"><button onClick={()=>onFocus(f.deviceId!)}>Show on map</button></div>}</li>)}</ul></>}
     <details className="pi-assume"><summary>How this is calculated</summary><ul>{report.notes.map((n,i)=><li key={i}>{n}</li>)}<li>Path source: {report.source==='engine'?'live forwarding decision (VLAN, STP, routing, ECMP)':'topology search over cables'}. Environment: {report.env}.</li></ul></details>
    </aside>
   </div>
  </>}
 </section>;
}
