/* Facility device panel: one consistent view for every non-network unit (UPS, generators, chillers, switchgear, CRAH,
   CDU, floor PDU / RPP, busway). Tabs: Setpoints · Monitoring · Supply · Alarms. No CLI, no config. The front panel
   mimics the real unit (UPS LCD + LEDs, CRAH controller screen, generator controller, PDU meter). */
import {useMemo,useRef,useState} from 'react';
import type {Board,Device} from '../board.ts';
import {deviceFacility,fibreMap,resetDeviceSetpoints,setDeviceSetpoint} from './devicePower.ts';
import {resetSetpoints,setSetpoint} from './setpoints.ts';
import {UNIT_GROUPS,type FacilityUnit,type FrontPanel as FP} from './units.ts';
import {Sparkline} from './DcMonitor.tsx';

const LED={green:'#22c55e',amber:'#f59e0b',red:'#ef4444',blue:'#3b82f6'};
const STATE:Record<FacilityUnit['state'],{label:string;cls:string}>={normal:{label:'Normal',cls:'ok'},warning:{label:'Warning',cls:'warn'},alarm:{label:'Alarm',cls:'bad'},off:{label:'Off',cls:'bad'},standby:{label:'Standby',cls:'idle'}};
/** Front-panel mock-up: bezel, backlit display and status LEDs as on the real unit. */
export function FrontPanel({kind,front,name}:{kind:FacilityUnit['kind'];front:FP;name:string}){
 const lcd=kind==='ups'||kind==='generator'?'#0f2e1a':kind==='crah'||kind==='cdu'||kind==='chiller'?'#0b1f33':'#1c1917',txt=kind==='ups'||kind==='generator'?'#86efac':kind==='pdu'||kind==='rpp'||kind==='busway'||kind==='switchgear'?'#fca5a5':'#7dd3fc';
 const w=300,h=34+front.screen.length*16+22;
 return <svg className="dcf-front" viewBox={`0 0 ${w} ${h}`} width="100%" role="img" aria-label={`${name} front panel`}>
  <rect x={1} y={1} width={w-2} height={h-2} rx={8} fill="#2b3138" stroke="#111827"/>
  <text x={12} y={17} fill="#cbd5e1" fontSize={10} fontWeight={700}>{name.toUpperCase().slice(0,40)}</text>
  <rect x={12} y={24} width={w-24} height={front.screen.length*16+8} rx={3} fill={lcd} stroke="#0b0f14"/>
  {front.screen.map((l,i)=><text key={i} x={18} y={40+i*16} fill={txt} fontFamily="ui-monospace,Menlo,monospace" fontSize={12}>{l}</text>)}
  {front.leds.map((l,i)=><g key={l.label} transform={`translate(${12+i*(w-24)/front.leds.length},${h-14})`}><circle r={4} cx={4} cy={0} fill={l.on?LED[l.color]:'#4b5563'} stroke="#111827"/>{l.on&&<circle r={7} cx={4} cy={0} fill={LED[l.color]} opacity={.25}/>}<text x={12} y={3} fontSize={8.5} fill="#cbd5e1">{l.label}</text></g>)}
 </svg>;
}
type Tab='setpoints'|'monitoring'|'supply'|'alarms';
export function FacilityDevicePanel({unit,board,siteId,onChange,hist,onBack,setter,reset}:{unit:FacilityUnit;board:Board;siteId:string;onChange:(b:Board,msg:string)=>void;hist:Map<string,number[]>;onBack?:()=>void;/** Board-level devices: write a setpoint on the device instead of the DC model. */setter?:(key:string,v:unknown)=>Board;reset?:()=>Board}){
 const [tab,setTab]=useState<Tab>('monitoring'),s=STATE[unit.state],spId=unit.kind==='ups'?'ups':unit.kind==='generator'?'generator':unit.kind==='chiller'?'chiller':unit.id;
 const set=(key:string,v:unknown,label:string,u?:string)=>onChange(setter?setter(key,v):setSetpoint(board,siteId,spId,unit.kind,key,v),`${unit.name}: ${label} → ${typeof v==='boolean'?(v?'on':'off'):v}${u?` ${u}`:''}.`);
 const plantNote=unit.kind==='ups'&&unit.setpoints.length?'UPS setpoints apply to every module of the UPS system (shared controller).':unit.setpoints.length===0&&['ups','generator','chiller'].includes(unit.kind)?`Setpoints are shared by every ${unit.kind==='ups'?'UPS module':unit.kind==='generator'?'generator':'chiller'} of the plant: open the first one to change them.`:'';
 return <div className="dcf">
  <div className="dcf-head">{onBack&&<button className="dcf-back" onClick={onBack} aria-label="Back to the facility list">‹</button>}<div><b>{unit.name}</b><small>{unit.model}</small></div><span className={`dcf-state ${s.cls}`}>{s.label}</span></div>
  <FrontPanel kind={unit.kind} front={unit.front} name={unit.name}/>
  <div className="dc-tabs dcf-tabs">{([['setpoints','Setpoints'],['monitoring','Monitoring'],['supply','Supply'],['alarms',`Alarms${unit.alarms.length?` (${unit.alarms.length})`:''}`]] as [Tab,string][]).map(([k,l])=><button key={k} className={tab===k?'on':''} onClick={()=>setTab(k)}>{l}</button>)}</div>
  {tab==='setpoints'&&<div className="dcf-sp">{plantNote&&<p className="dc-note">{plantNote}</p>}
   {unit.setpoints.filter(d=>!d.alarm).map(d=><label key={d.key} className="dcf-row"><span className="dcf-l">{d.label}</span>
    {d.kind==='bool'?<input type="checkbox" checked={Boolean(d.value)} onChange={e=>set(d.key,e.target.checked,d.label)}/>
    :d.kind==='select'?<select value={String(d.value)} onChange={e=>set(d.key,e.target.value,d.label)}>{d.options!.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>
    :<span className="dcf-num"><input type="range" min={d.min} max={d.max} step={d.step} value={Number(d.value)} onChange={e=>set(d.key,+e.target.value,d.label,d.unit)} aria-label={d.label}/><b>{Number(d.value)}{d.unit?` ${d.unit}`:''}</b></span>}
    <small>{d.effect}{d.limit&&<em> {d.limit}</em>}</small></label>)}
   {unit.setpoints.some(d=>d.alarm)&&<h5>Alarm thresholds</h5>}
   {unit.setpoints.filter(d=>d.alarm).map(d=><label key={d.key} className="dcf-row"><span className="dcf-l">{d.label.replace(/^Alarm: /,'')}</span><span className="dcf-num"><input type="number" min={d.min} max={d.max} step={d.step} value={Number(d.value)} onChange={e=>set(d.key,+e.target.value,d.label,d.unit)}/>{d.unit&&<em>{d.unit}</em>}</span><small>{d.effect}</small></label>)}
   {unit.setpoints.length>0&&<button className="dcf-reset" onClick={()=>onChange(reset?reset():resetSetpoints(board,siteId,spId),`${unit.name}: setpoints back to design defaults.`)}>Reset to design defaults</button>}
  </div>}
  {tab==='monitoring'&&<div className="dcf-mon"><table className="dcf-t"><tbody>{unit.readings.map(r=>{const h=hist.get(`${unit.id}:${r.key}`);return <tr key={r.key} className={r.tone??''}><td>{r.label}</td><td><b>{r.value}</b>{r.unit&&<span> {r.unit}</span>}</td><td>{h&&h.length>2&&<Sparkline data={h} w={90} h={16}/>}</td></tr>;})}</tbody></table><p className="dc-note">{unit.mgmt}</p></div>}
  {tab==='supply'&&<div className="dcf-sup">{unit.supply.length?<table className="dcf-t"><thead><tr><th>Feeds</th><th>Load</th><th>Headroom</th></tr></thead><tbody>{unit.supply.map((x,i)=><tr key={i} className={x.pct!==undefined&&x.pct>80?'bad':x.pct!==undefined&&x.pct>60?'warn':''}><td>{x.name}</td><td>{x.kW} kW{x.pct!==undefined&&<span> · {x.pct} %</span>}</td><td>{x.headroomKW!==undefined?`${x.headroomKW} kW${x.capacityKW?` of ${x.capacityKW}`:''}`:'—'}</td></tr>)}</tbody></table>:<p className="dc-note">Nothing downstream yet.</p>}</div>}
  {tab==='alarms'&&<div className="dcf-al">{unit.alarms.length?unit.alarms.map(a=><div key={a.id} className={`dcm-alarm ${a.severity}`}><b>{a.message}</b><small>{a.action}</small></div>):<p className="dc-note">No active alarms. Thresholds are under Setpoints.</p>}</div>}
 </div>;
}
export function FacilityList({units,onPick}:{units:FacilityUnit[];onPick:(id:string)=>void}){
 return <div className="dcf-list">{UNIT_GROUPS.map(g=>{const us=units.filter(u=>u.kind===g.kind);if(!us.length)return null;return <div key={g.kind}><h5>{g.label}</h5>{us.map(u=>{const s=STATE[u.state],main=u.readings.find(r=>typeof r.value==='number'&&r.unit)??u.readings[0];return <button key={u.id} className="dcf-item" onClick={()=>onPick(u.id)}><i className={`dcf-dot ${s.cls}`}/><span>{u.name}</span><small>{main?`${main.value}${main.unit?` ${main.unit}`:''}`:''}</small></button>;})}</div>;})}</div>;
}

/** Facility panel for a board-level non-network device (rack PDU, ORv3 / HPR power shelf, BBU shelf): mount it in the
    Builder inspector in place of Config / CLI when `hasFacilityPanel(device)`. Passive patch gear shows its read-only
    fibre map; everything else renders nothing (keep its existing panels — e.g. the console server's port map). */
export function FacilityPanel({board,device,onChange}:{board:Board;device:Device;onChange:(b:Board,msg:string)=>void}){
 const hist=useRef(new Map<string,number[]>()).current,unit=useMemo(()=>deviceFacility(board,device),[board,device]);
 if(!unit){const fm=fibreMap(device);if(!fm.length&&device.kind==='patch')return <div className="dcf"><div className="dcf-head"><div><b>{device.name}</b><small>Passive rack gear: no power, no setpoints, nothing to monitor</small></div></div><p className="dc-note">{/(blank)/.test(device.modelKey??'')?'Blanking panel: keeps cold supply air from bypassing the equipment through empty U.':/(hcm|vcm)/.test(device.modelKey??'')?'Cable manager: routes patch cords at the right bend radius; keeps fronts and rears clear for airflow and service.':/shelf/.test(device.modelKey??'')?'Cantilever shelf: carries desktop or non-rack gear; mind the static load rating.':'Copper patch panel: each front jack maps 1:1 to its rear punch-down; label both ends (TIA-606).'}</p></div>;return fm.length?<div className="dcf"><div className="dcf-head"><div><b>{device.name}</b><small>Passive — no power, no setpoints</small></div></div><h5>Fibre map (front → rear)</h5><table className="dcf-t"><tbody>{fm.map(x=><tr key={x.front}><td>{x.front}</td><td>{x.rear}</td></tr>)}</tbody></table></div>:null;}
 for(const r of unit.readings)if(typeof r.n==='number'){const k=`${unit.id}:${r.key}`,h=hist.get(k)??[];if(h.at(-1)!==r.n){h.push(r.n);if(h.length>60)h.shift();hist.set(k,h);}}
 return <FacilityDevicePanel unit={unit} board={board} siteId="" onChange={onChange} hist={hist} setter={(k,v)=>setDeviceSetpoint(board,device.id,k,v)} reset={()=>resetDeviceSetpoints(board,device.id)}/>;
}
