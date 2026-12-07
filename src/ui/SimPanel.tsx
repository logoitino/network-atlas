import {useEffect,useState} from 'react';
import type {PduKind,SimEvent} from '../net/types';

export type PduRecord={pending?:boolean;id:number;src:string;dst:string;srcName:string;dstName:string;kind:'ICMP'|'TRACE'|'DHCP';ok:boolean;time:string;events:SimEvent[];output:string[]};
const KINDS:PduKind[]=['ARP','ICMP','DHCP','STP','OSPF','BGP','LLDP','DNS'];
export const PDU_COLOR:Record<string,string>={ARP:'#e0a400',ICMP:'#d9479a',DHCP:'#2f9e6a',STP:'#6b7c84',OSPF:'#7a4fd0',BGP:'#a35a1f',LLDP:'#4a7ab0',DNS:'#1f8fb8'};

/** Bottom-right mode switch + scenario list (Packet Tracer's Realtime/Simulation corner). */
export function ModeSwitch({mode,setMode}:{mode:'realtime'|'simulation';setMode:(m:'realtime'|'simulation')=>void}){
 return <div className="mode-switch" role="group" aria-label="Simulation mode">
  <button aria-pressed={mode==='realtime'} onClick={()=>setMode('realtime')} title="Realtime: traffic completes instantly">Realtime</button>
  <button aria-pressed={mode==='simulation'} onClick={()=>setMode('simulation')} title="Simulation: step through every frame">Simulation</button>
 </div>;
}

export function PduList({pdus,selected,onSelect,onDelete,onClear}:{pdus:PduRecord[];selected?:number;onSelect:(id:number)=>void;onDelete:(id:number)=>void;onClear:()=>void}){
 const [open,setOpen]=useState(false);
 if(!pdus.length)return null;
 const last=pdus[pdus.length-1];
 return <div className="pdu-wrap">
  <button className={`pdu-pill ${last.pending?'':last.ok?'ok':'bad'}`} aria-expanded={open} onClick={()=>setOpen(!open)} title="PDU list">{last.pending?'…':last.ok?'✓':'✕'} {pdus.length} PDU{pdus.length===1?'':'s'} {open?'▾':'▴'}</button>
  {open&&<section className="pdu-list" aria-label="PDU list">
  <header><strong>Scenario</strong><span><button onClick={onClear}>Delete all</button> <button onClick={()=>setOpen(false)} aria-label="Close PDU list">×</button></span></header>
  <table><thead><tr><th>Last status</th><th>Source</th><th>Destination</th><th>Type</th><th>Time</th><th/></tr></thead>
   <tbody>{pdus.map(p=><tr key={p.id} aria-selected={p.id===selected} onClick={()=>onSelect(p.id)}><td className={p.pending?'':p.ok?'ok':'bad'}>{p.pending?'In progress':p.ok?'Successful':'Failed'}</td><td>{p.srcName}</td><td>{p.dstName}</td><td>{p.kind}</td><td>{p.time}</td><td><button aria-label="Delete PDU" onClick={e=>{e.stopPropagation();onDelete(p.id);}}>×</button></td></tr>)}</tbody>
  </table>
 </section>}
 </div>;
}

/** Simulation panel: event list, play/step controls, protocol filters, PDU detail. */
export function SimPanel({events,names,cursor,setCursor,playing,setPlaying,onClose,onReset}:{events:SimEvent[];names:(id:string)=>string;cursor:number;setCursor:(n:number)=>void;playing:boolean;setPlaying:(b:boolean)=>void;onClose:()=>void;onReset:()=>void}){
 const [filters,setFilters]=useState<Set<string>>(()=>new Set(KINDS));
 const [detail,setDetail]=useState<SimEvent|null>(null);
 const [speed,setSpeed]=useState(700);
 // Like Packet Tracer, the list grows as frames are captured — future events (and the outcome) stay hidden.
 const shown=events.slice(0,Math.max(0,cursor+1)).filter(e=>filters.has(e.kind));
 useEffect(()=>{if(!playing)return;if(cursor>=events.length-1){setPlaying(false);return;}const t=window.setTimeout(()=>setCursor(cursor+1),speed);return()=>window.clearTimeout(t);},[playing,cursor,events.length,speed]);
 useEffect(()=>{document.querySelector('.sim-events tr[aria-current=true]')?.scrollIntoView({block:'nearest'});},[cursor]);
 return <section className="sim-panel" aria-label="Simulation panel">
  <header>
   <strong>Simulation</strong><span className="sim-count">{events.length?`${Math.max(0,cursor+1)} captured${cursor>=events.length-1?' · done':''}`:'no events'}</span>
   <div className="sim-ctrl" role="group" aria-label="Playback">
    <button onClick={()=>{setPlaying(false);setCursor(-1);onReset();}} title="Reset simulation" aria-label="Reset simulation">↺</button>
    <button onClick={()=>{setPlaying(false);setCursor(Math.max(-1,cursor-1));}} title="Back" aria-label="Step back">◀</button>
    <button className="primary" onClick={()=>setPlaying(!playing)} aria-label={playing?'Pause':'Play'}>{playing?'❚❚':'▶'}</button>
    <button onClick={()=>{setPlaying(false);setCursor(Math.min(events.length-1,cursor+1));}} title="Capture / forward" aria-label="Step forward">▶|</button>
   </div>
   <label className="sim-speed" title="Play speed"><input type="range" min="150" max="1500" step="50" value={1650-speed} onChange={e=>setSpeed(1650-Number(e.target.value))} aria-label="Play speed"/></label>
   <button className="sim-close" onClick={onClose} aria-label="Close simulation panel">×</button>
  </header>
  <div className="sim-filters" role="group" aria-label="Event filters">{KINDS.map(k=><label key={k} style={{['--c' as string]:PDU_COLOR[k]}}><input type="checkbox" checked={filters.has(k)} onChange={e=>{const n=new Set(filters);if(e.target.checked)n.add(k);else n.delete(k);setFilters(n);}}/>{k}</label>)}</div>
  <div className="sim-events-wrap">
   {!events.length?<p className="fine">Use <b>Quick ping (ICMP)</b> (envelope tool, P) and click a source then a destination, or run ping/tracert from a device. Each frame appears here.</p>:
   <table className="sim-events"><thead><tr><th>Time (ms)</th><th>Last device</th><th>At device</th><th>Type</th><th/></tr></thead>
    <tbody>{shown.map(e=>{const idx=events.indexOf(e);return <tr key={e.seq} aria-current={idx===cursor} className={`${idx<=cursor?'seen':''} act-${e.action}`} onClick={()=>{setPlaying(false);setCursor(idx);}}>
     <td>{e.time.toFixed(2)}</td><td>{e.lastDevice?names(e.lastDevice):e.action==='send'?'—':names(eventPrev(events,idx))}</td><td>{names(e.device)}</td>
     <td><span className="pdu-chip" style={{background:PDU_COLOR[e.kind]}}>{e.kind}</span>{e.action==='drop'&&<span className="drop-x" title={e.reason}>✕</span>}</td>
     <td><button onClick={ev=>{ev.stopPropagation();setDetail(e);}} aria-label={`Details for event ${e.seq}`}>i</button></td></tr>;})}</tbody></table>}
  </div>
  {cursor>=0&&events[cursor]&&<div className={`sim-now act-${events[cursor].action}`}><b>{events[cursor].summary}</b>{events[cursor].reason&&<span> — {events[cursor].reason}</span>}</div>}
  {detail&&<PduDetail e={detail} names={names} onClose={()=>setDetail(null)}/>}
 </section>;
}
function eventPrev(events:SimEvent[],idx:number){const e=events[idx];if(e.nextDevice)return e.device;for(let i=idx-1;i>=0;i--)if(events[i].nextDevice===e.device)return events[i].device;return e.device;}

export function PduDetail({e,names,onClose}:{e:SimEvent;names:(id:string)=>string;onClose:()=>void}){
 const [tab,setTab]=useState<'osi'|'formats'>('osi');
 const L=(arr:string[])=>{const by=new Map<number,string[]>();for(const l of arr){const m=l.match(/^Layer\s*(\d)/i);const n=m?Number(m[1]):0;by.set(n,[...(by.get(n)??[]),l.replace(/^Layer\s*\d\s*:?\s*/i,'')]);}return by;};
 const inL=L(e.layers.in),outL=L(e.layers.out);
 return <div className="palette-backdrop" onPointerDown={ev=>{if(ev.target===ev.currentTarget)onClose();}}>
  <div className="cmd-palette pdu-detail" role="dialog" aria-label="PDU information">
   <header><strong>PDU information at device: {names(e.device)}</strong><button onClick={onClose} aria-label="Close PDU information">×</button></header>
   <div className="pd-tabs pdu-tabs" role="tablist"><button role="tab" aria-selected={tab==='osi'} onClick={()=>setTab('osi')}>OSI Model</button><button role="tab" aria-selected={tab==='formats'} onClick={()=>setTab('formats')}>PDU Formats</button></div>
   <p className="pdu-sum"><span className="pdu-chip" style={{background:PDU_COLOR[e.kind]}}>{e.kind}</span> {e.summary}</p>
   {tab==='osi'?<div className="osi">
    <div><h4>In layers</h4><ol>{[7,6,5,4,3,2,1].map(n=><li key={n} className={inL.has(n)?'on':''}><b>Layer {n}</b>{(inL.get(n)??[]).map((t,i)=><span key={i}>{t}</span>)}</li>)}</ol></div>
    <div><h4>Out layers</h4><ol>{[7,6,5,4,3,2,1].map(n=><li key={n} className={outL.has(n)?'on':''}><b>Layer {n}</b>{(outL.get(n)??[]).map((t,i)=><span key={i}>{t}</span>)}</li>)}</ol></div>
   </div>:<div className="pdu-formats">{(e.headers??[]).length?e.headers!.map((h,i)=><section key={i}><h4>{h.layer}</h4><div className="hdr-grid">{h.fields.map(([k,v],j)=><div key={j}><small>{k}</small><b>{v}</b></div>)}</div></section>):<p className="fine">No header detail for this event.</p>}</div>}
   <p className={`pdu-act act-${e.action}`}><b>{e.action.toUpperCase()}</b>{e.reason?` · ${e.reason}`:''}</p>
  </div>
 </div>;
}
