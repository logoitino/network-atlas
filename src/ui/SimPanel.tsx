import {readableInk} from './readableInk.ts';
import {gestureActive} from '../motion/mapCamera';
import {useEffect,useRef,useState} from 'react';
import type {SimEvent} from '../net/types';
import {pduSides,type Header} from '../net/pduView.ts';
import {challengesFor,type DeviceRole} from '../learn/pduChallenge.ts';
import './pdu-detail.css';

/** One user-created PDU (Packet Tracer's PDU list row). `info` is the application's own verdict ("TCP RST (port 80 closed)"). */
export type PduRecord={pending?:boolean;id:number;/** PDU number in its scenario (Packet Tracer "Num") */num?:number;src:string;dst:string;srcName:string;dstName:string;kind:string;ok:boolean;time:string;events:SimEvent[];output:string[];info?:string;color?:string;periodic?:number;fire?:()=>void};
/** What a desktop app / CLI command reports about its own request: carried to the PDU list and the status line. */
export type AppMeta={src?:string;dst?:string;app?:string;ok?:boolean;summary?:string};
/** v34 (P0-1): every PduKind is filterable, grouped like a learner thinks about them; all start visible. */
// Kinds are listed by name (a TS union can't be enumerated at runtime); kinds the engine adds later still appear in an
// automatic "Other" group as soon as an event carries them, and start visible.
export const KIND_GROUPS:[string,string[]][]=[['L2',['ARP','STP','CDP','LLDP','LACP','VTP','PPP','PPPoE']],['L3',['ICMP','ICMPv6','NDP','DHCP','DHCPv6','DNS']],['Routing',['OSPF','OSPFv3','ISIS','BGP','RIP','EIGRP']],['Apps',['TCP','UDP','HTTP','HTTPS','SSH','TELNET','FTP','TFTP','NTP','SNMP','SYSLOG','SMTP','POP3']],['Security',['IKE','ESP','WireGuard','RADIUS','TACACS']],['Redundancy',['HSRP','VRRP','HA']]]; // group named apart from the "HA" kind (firewall HA heartbeats)
const KINDS:string[]=KIND_GROUPS.flatMap(([,k])=>k);
export const PDU_COLOR:Record<string,string>={CDP:'#2b6f8f',ARP:'#e0a400',ICMP:'#d9479a',DHCP:'#2f9e6a',STP:'#6b7c84',OSPF:'#7a4fd0',ISIS:'#5c3dc4',BGP:'#a35a1f',LLDP:'#4a7ab0',DNS:'#1f8fb8',LACP:'#5b6f2a',TCP:'#3b5bdb',UDP:'#5c7cfa',HTTP:'#0b7285',HTTPS:'#087f5b',SSH:'#495057',TELNET:'#868e96',FTP:'#9c36b5',TFTP:'#ae3ec9',NTP:'#1098ad',SNMP:'#e8590c',SYSLOG:'#c92a2a',IKE:'#5f3dc4',ESP:'#7048e8',WireGuard:'#88171a',HSRP:'#d6336c',VRRP:'#a61e4d',HA:'#c2255c'};

/** Bottom-right mode switch + scenario list (Packet Tracer's Realtime/Simulation corner). */
export function ModeSwitch({mode,setMode}:{mode:'realtime'|'simulation';setMode:(m:'realtime'|'simulation')=>void}){
 return <div className="mode-switch" role="group" aria-label="Simulation mode">
  <button aria-pressed={mode==='realtime'} onClick={()=>setMode('realtime')} title="Realtime: traffic completes instantly">Realtime</button>
  <button aria-pressed={mode==='simulation'} onClick={()=>setMode('simulation')} title="Simulation: step through every frame">Simulation</button>
 </div>;
}

export function PduList({pdus,selected,onSelect,onDelete,onClear,onOpen}:{pdus:PduRecord[];selected?:number;onSelect:(id:number)=>void;onDelete:(id:number)=>void;onClear:()=>void;onOpen?:()=>void}){
 const [open,setOpen0]=useState(false);const setOpen=(v:boolean)=>{if(v&&onOpen){onOpen();return;}setOpen0(v);};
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
export function SimPanel({events,names,roleOf,onHellos,cursor,setCursor,playing,setPlaying,onClose,onReset}:{events:SimEvent[];names:(id:string)=>string;/** device role for Challenge me (switch / router / host…) */roleOf?:(id:string)=>DeviceRole;/** PT parity 2b: capture one round of STP/CDP/LLDP/HSRP/VRRP/RIP/EIGRP/OSPF hellos */onHellos?:()=>void;cursor:number;setCursor:(n:number)=>void;playing:boolean;setPlaying:(b:boolean)=>void;onClose:()=>void;onReset:()=>void}){
 const [filters,setFilters]=useState<Set<string>>(()=>new Set(KINDS)),seenOther=useRef(new Set<string>());
 const [detail,setDetail]=useState<SimEvent|null>(null);
 const [speed,setSpeed]=useState(700);
 /* Packet Tracer's "Edit Filters": the protocol checkboxes fold away so the event list keeps its room; Show all / Show none stay in reach */
 const [editFilters,setEditFilters]=useState(false);
 // Like Packet Tracer, the list grows as frames are captured — future events (and the outcome) stay hidden.
 const seen=events.slice(0,Math.max(0,cursor+1));
 // the event under the cursor is never filtered away; everything else follows the filters, and the hidden count is shown
 const shown=seen.filter((e,i)=>i===cursor||filters.has(e.kind)),hidden=seen.length-shown.length;
 const present=new Set(events.map(e=>e.kind as string)),other=[...present].filter(k=>!KINDS.includes(k));
 const groups:[string,string[]][]=other.length?[...KIND_GROUPS,['Other',other]]:KIND_GROUPS;
 useEffect(()=>{if(other.length)setFilters(f=>{const miss=other.filter(k=>!seenOther.current.has(k));if(!miss.length)return f;for(const k of miss)seenOther.current.add(k);return new Set([...f,...miss]);});},[other.join(',')]);
 useEffect(()=>{if(!playing)return;if(cursor>=events.length-1){setPlaying(false);return;}let t=0;const step=()=>{if(gestureActive()){t=window.setTimeout(step,120);return;}setCursor(cursor+1);};t=window.setTimeout(step,speed); /* v36.2: playback waits while the map camera moves (no re-render mid-gesture) */return()=>window.clearTimeout(t);},[playing,cursor,events.length,speed]);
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
  <div className="sim-filters" role="group" aria-label="Event filters">
   <span className="sim-fbtns"><button type="button" onClick={()=>setFilters(new Set([...KINDS,...other]))}>Show all</button><button type="button" onClick={()=>setFilters(new Set())}>Show none</button>
    {onHellos&&<button type="button" className="sim-hellos" onClick={onHellos} title="Capture one round of the protocols' own frames: STP BPDUs, CDP, LLDP, HSRP/VRRP, RIP, EIGRP, OSPF and IS-IS hellos">Capture protocol hellos</button>}
    <button type="button" className="sim-edit-filters" aria-expanded={editFilters} onClick={()=>setEditFilters(v=>!v)}>{editFilters?'Done':'Edit filters'} · {[...KINDS,...other].filter(k=>filters.has(k)).length} of {KINDS.length+other.length} shown</button>
    {hidden>0&&<em className="sim-hidden" aria-live="polite">{hidden} hidden by filters</em>}</span>
   {editFilters&&groups.map(([g,ks])=><fieldset key={g} className="sim-fgroup"><legend><button type="button" title={`Toggle all ${g}`} onClick={()=>{const n=new Set(filters),on=ks.every(k=>n.has(k));for(const k of ks)if(on)n.delete(k);else n.add(k);setFilters(n);}}>{g}</button></legend>
    {ks.map(k=><label key={k} className={present.has(k)?'has':''} style={{['--c' as string]:PDU_COLOR[k]}}><input type="checkbox" checked={filters.has(k)} onChange={e=>{const n=new Set(filters);if(e.target.checked)n.add(k);else n.delete(k);setFilters(n);}}/>{k}</label>)}</fieldset>)}
  </div>
  <div className="sim-events-wrap">
   {!events.length?<p className="fine">Use <b>Send test ping</b> (envelope tool, P) and click a source then a destination, or run ping/tracert from a device. Each frame appears here.{onHellos?<> To watch the network talk to itself, <button type="button" className="link-btn" onClick={onHellos}>capture protocol hellos</button> — one round of STP, CDP, LLDP, HSRP, VRRP, RIP, EIGRP, OSPF and IS-IS frames.</>:null}</p>:
   <table className="sim-events"><thead><tr><th>Time (ms)</th><th>Last device</th><th>At device</th><th>Type</th><th>Info</th><th/></tr></thead>
    <tbody>{shown.map(e=>{const idx=events.indexOf(e);return <tr key={e.seq} aria-current={idx===cursor} className={`${idx<=cursor?'seen':''} act-${e.action}`} onClick={()=>{setPlaying(false);setCursor(idx);}}>
     <td>{e.time.toFixed(2)}</td><td>{e.lastDevice?names(e.lastDevice):e.action==='send'?'—':names(eventPrev(events,idx))}</td><td>{names(e.device)}</td>
     <td><span className="pdu-chip" style={{background:readableInk(PDU_COLOR[e.kind]??'#5b6b73')}}>{e.kind}</span>{e.action==='drop'&&<span className="drop-x" title={e.reason}>✕</span>}</td>
     <td className="sim-info" title={e.summary}>{e.summary}{e.action==='drop'&&e.reason?` — ${e.reason}`:''}</td>
     <td><button onClick={ev=>{ev.stopPropagation();setDetail(e);}} aria-label={`Details for event ${e.seq}`}>i</button></td></tr>;})}</tbody></table>}
  </div>
  {cursor>=0&&events[cursor]&&<div className={`sim-now act-${events[cursor].action}`}><b>{events[cursor].summary}</b>{events[cursor].reason&&<span> — {events[cursor].reason}</span>}</div>}
  {detail&&<PduDetail e={detail} events={events} names={names} roleOf={roleOf} onClose={()=>setDetail(null)}/>}
 </section>;
}
function eventPrev(events:SimEvent[],idx:number){const e=events[idx];if(e.nextDevice)return e.device;for(let i=idx-1;i>=0;i--)if(events[i].nextDevice===e.device)return events[i].device;return e.device;}

/* Packet Tracer's PDU Information window: OSI Model, Inbound and Outbound PDU Details (with what this device changed), and
   Challenge me. The header data is the same the old "PDU Formats" tab showed: a frame that arrives is on the Inbound tab, a
   frame that leaves on the Outbound tab. */
type PduTab='osi'|'in'|'out'|'challenge';
const HeaderList=({hs,empty}:{hs?:Header[];empty:string})=>hs?.length?<div className="pdu-formats">{hs.map((h,i)=><section key={i}><h4>{h.layer}</h4><div className="hdr-grid">{h.fields.map(([k,v],j)=><div key={j}><small>{k}</small><b>{v}</b></div>)}</div></section>)}</div>:<p className="fine pdu-empty">{empty}</p>;
export function PduDetail({e,events,names,roleOf,onClose}:{e:SimEvent;events?:SimEvent[];names:(id:string)=>string;roleOf?:(id:string)=>DeviceRole;onClose:()=>void}){
 const idx=events?events.indexOf(e):-1,sides=idx>=0&&events?pduSides(events,idx):{inbound:e.action==='forward'||e.action==='send'||e.action==='flood'||e.action==='reply'?undefined:e.headers,outbound:e.action==='forward'||e.action==='send'||e.action==='flood'||e.action==='reply'?e.headers:undefined,changes:[] as string[]};
 const [tab,setTab]=useState<PduTab>('osi');
 const L=(arr:string[])=>{const by=new Map<number,string[]>();for(const l of arr){const m=l.match(/^Layer\s*(\d)/i);const n=m?Number(m[1]):0;by.set(n,[...(by.get(n)??[]),l.replace(/^Layer\s*\d\s*:?\s*/i,'')]);}return by;};
 const inL=L(e.layers.in),outL=L(e.layers.out);
 const qs=challengesFor(e,names(e.device),roleOf?.(e.device)??'other',{routed:sides.changes.some(c=>/^(TTL|Hop limit)/.test(c)),transit:Boolean('from' in sides&&sides.from),continues:Boolean('continues' in sides&&sides.continues),thenDrops:Boolean('thenDrops' in sides&&sides.thenDrops),...('dropReason' in sides&&sides.dropReason?{dropReason:sides.dropReason as string}:{})}),[picked,setPicked]=useState<Record<string,string>>({});
 const tabs:[PduTab,string][]=[['osi','OSI Model'],['in','Inbound PDU Details'],['out','Outbound PDU Details'],['challenge','Challenge me']];
 return <div className="palette-backdrop" onPointerDown={ev=>{if(ev.target===ev.currentTarget)onClose();}}>
  <div className="cmd-palette pdu-detail" role="dialog" aria-label="PDU information">
   <header><strong>PDU information at device: {names(e.device)}</strong><button onClick={onClose} aria-label="Close PDU information">×</button></header>
   <div className="pd-tabs pdu-tabs" role="tablist" aria-label="PDU information views" onKeyDown={ev=>{if(ev.key!=='ArrowRight'&&ev.key!=='ArrowLeft')return;ev.preventDefault();const k=tabs.findIndex(([t])=>t===tab),n=tabs[(k+(ev.key==='ArrowRight'?1:tabs.length-1))%tabs.length][0];setTab(n);(ev.currentTarget.querySelectorAll<HTMLElement>('[role=tab]')[tabs.findIndex(([t])=>t===n)])?.focus();}}>
    {tabs.map(([t,l])=><button key={t} role="tab" aria-selected={tab===t} tabIndex={tab===t?0:-1} onClick={()=>setTab(t)}>{l}</button>)}</div>
   <p className="pdu-sum"><span className="pdu-chip" style={{background:readableInk(PDU_COLOR[e.kind]??'#5b6b73')}}>{e.kind}</span> {e.summary}</p>
   {tab==='osi'?<div className="osi">
    <div><h4>In layers</h4><ol>{[7,6,5,4,3,2,1].map(n=><li key={n} className={inL.has(n)?'on':''}><b>Layer {n}</b>{(inL.get(n)??[]).map((t,i)=><span key={i}>{t}</span>)}</li>)}</ol></div>
    <div><h4>Out layers</h4><ol>{[7,6,5,4,3,2,1].map(n=><li key={n} className={outL.has(n)?'on':''}><b>Layer {n}</b>{(outL.get(n)??[]).map((t,i)=><span key={i}>{t}</span>)}</li>)}</ol></div>
   </div>:tab==='in'?<>
    <p className="fine pdu-side-note">{sides.inbound?(('from' in sides&&sides.from)?`The frame as ${names(sides.from as string)} put it on the wire toward ${names(e.device)}.`:`The frame as it reached ${names(e.device)}.`):''}</p>
    <HeaderList hs={sides.inbound} empty={e.action==='send'?`Nothing arrives: the PDU is created at ${names(e.device)}.`:'No inbound header detail for this event.'}/></>
   :tab==='out'?<>
    {sides.changes.length>0&&<section className="pdu-changes" aria-label={`What ${names(e.device)} changed`}><h4>What {names(e.device)} changed</h4><ul>{sides.changes.map((c,i)=><li key={i}>{c}</li>)}</ul></section>}
    {sides.outbound&&!sides.changes.length&&sides.inbound&&<p className="fine pdu-side-note">{names(e.device)} sent the frame on unchanged.</p>}
    <HeaderList hs={sides.outbound} empty={e.action==='drop'?`Nothing leaves: ${names(e.device)} dropped it.`:e.action==='receive'?(('continues' in sides&&sides.continues)?`${names(e.device)} takes the frame in here and sends the packet on in the next event — open that event to see what left.`:('thenDrops' in sides&&sides.thenDrops)?`Nothing leaves: ${names(e.device)} drops the packet in a later event — open it for the reason.`:`Nothing leaves: the PDU is for ${names(e.device)}.`):'No outbound header detail for this event.'}/></>
   :<div className="pdu-challenge">{qs.map(q=>{const p=picked[q.id],ok=p===q.answer;return <fieldset key={q.id} className="pc-q"><legend>{q.prompt}</legend>
     <div className="pc-choices" role="radiogroup" aria-label={q.prompt}>{q.choices.map(c=><button key={c.id} type="button" role="radio" aria-checked={p===c.id} className={p?(c.id===q.answer?'is-right':p===c.id?'is-wrong':''):''} disabled={Boolean(p)} onClick={()=>setPicked(x=>({...x,[q.id]:c.id}))}>{c.label}</button>)}</div>
     {p&&<p className={`pc-result ${ok?'ok':'no'}`} role="status">{ok?'Correct. ':'Not quite. '}{q.explain}</p>}</fieldset>;})}
    {Object.keys(picked).length>0&&<button type="button" className="pc-again" onClick={()=>setPicked({})}>Try again</button>}</div>}
   <p className={`pdu-act act-${e.action}`}><b>{e.action.toUpperCase()}</b>{e.reason?` · ${e.reason}`:''}</p>
  </div>
 </div>;
}
