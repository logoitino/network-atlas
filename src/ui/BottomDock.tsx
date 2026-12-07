import {useEffect,useRef,useState,type ReactNode} from 'react';
import type {Board} from '../board';
import type {NetRuntime} from '../net/types';
import {runLiveCli,consoleStartCli,cliPrompt} from '../manage';
import type {CliSession} from '../cli/ios';
import {PDU_COLOR,type PduRecord} from './SimPanel';

/** v34: one bottom dock, like Packet Tracer's lower workspace — Events (always-on log) · Simulation · PDUs/Scenarios ·
    Console · Check results. Resizable by its top edge; it sits below the map (never over its centre). */
export type DockTab='events'|'sim'|'pdus'|'console'|'check';
const TABS:[DockTab,string][]=[['events','Events'],['sim','Simulation'],['pdus','PDUs / Scenarios'],['console','Console'],['check','Check results']];

export function BottomDock({tab,setTab,onClose,height,setHeight,badges,children}:{tab:DockTab;setTab:(t:DockTab)=>void;onClose:()=>void;height:number;setHeight:(h:number)=>void;badges?:Partial<Record<DockTab,string|number>>;children:Partial<Record<DockTab,ReactNode>>}){
 const drag=useRef<{y:number;h:number}|null>(null);
 useEffect(()=>{const mv=(e:PointerEvent)=>{const d=drag.current;if(!d)return;setHeight(Math.max(120,Math.min(window.innerHeight*.7,d.h+(d.y-e.clientY))));};const up=()=>{drag.current=null;};
  window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up);return()=>{window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up);};},[setHeight]);
 return <section className="bottom-dock" style={{height}} aria-label="Bottom dock">
  <div className="bd-resize" role="separator" aria-orientation="horizontal" aria-label="Resize the bottom dock" tabIndex={0} onPointerDown={e=>{drag.current={y:e.clientY,h:height};e.preventDefault();}}
   onKeyDown={e=>{if(e.key==='ArrowUp'){setHeight(Math.min(window.innerHeight*.7,height+24));e.preventDefault();}if(e.key==='ArrowDown'){setHeight(Math.max(120,height-24));e.preventDefault();}}}/>
  <header className="bd-tabs" role="tablist" aria-label="Bottom dock tabs">
   {TABS.map(([k,l])=><button key={k} type="button" role="tab" aria-selected={tab===k} onClick={()=>setTab(k)}>{l}{badges?.[k]!==undefined&&badges[k]!==0&&badges[k]!==''?<span className="bd-badge">{badges[k]}</span>:null}</button>)}
   <span className="lg-spacer"/><button type="button" className="bd-close" aria-label="Close the bottom dock" onClick={onClose}>×</button>
  </header>
  <div className="bd-body" role="tabpanel" aria-label={TABS.find(t=>t[0]===tab)?.[1]}>{children[tab]??null}</div>
 </section>;
}

/** One line of the always-on network event log (syslog-like). */
export type NetEvent={id:number;t:number;device:string;kind:string;sev:number;text:string};
export const EVENT_KINDS=['LINK','LINEPROTO','STP','ADJ','DHCP','ERRDIS','FAULT','CONFIG','POWER','OTHER'] as const;
/** Map an IOS-style syslog line to a kind + severity ("%LINK-3-UPDOWN: …" → LINK, 3). */
export function classifyLog(line:string):{kind:string;sev:number}{
 const m=line.match(/%([A-Z0-9_]+)-(\d)-([A-Z0-9_]+)/),fac=m?.[1]??'',sev=m?Number(m[2]):6,mn=m?.[3]??'';
 const kind=/^LINK$/.test(fac)?'LINK':/LINEPROTO/.test(fac)?'LINEPROTO':/SPANTREE|STP/.test(fac)?'STP':/OSPF|BGP|EIGRP|RIP|ADJCHG|NBR/.test(fac+mn)?'ADJ':/DHCP/.test(fac)?'DHCP':/ERR_?DISABLE|PM-4-ERR/.test(fac+mn)?'ERRDIS':/SYS|CONFIG/.test(fac)?'CONFIG':/POWER|PSU|ENVMON/.test(fac)?'POWER':'OTHER';
 return {kind,sev};
}
const SEV=['emerg','alert','crit','error','warn','notice','info','debug'];
export function EventLog({events,names,onFocus,onClear}:{events:NetEvent[];names:(id:string)=>string;onFocus:(device:string)=>void;onClear:()=>void}){
 const [dev,setDev]=useState(''),[kinds,setKinds]=useState<Set<string>>(()=>new Set(EVENT_KINDS)),[q,setQ]=useState(''),[maxSev,setMaxSev]=useState(7);
 const devs=[...new Set(events.map(e=>e.device))];
 const shown=events.filter(e=>(!dev||e.device===dev)&&kinds.has(e.kind)&&e.sev<=maxSev&&(!q||e.text.toLowerCase().includes(q.toLowerCase())));
 const list=useRef<HTMLDivElement>(null);useEffect(()=>{const el=list.current;if(el&&el.scrollHeight-el.scrollTop-el.clientHeight<60)el.scrollTop=el.scrollHeight;},[events.length]);
 return <div className="ev-log">
  <div className="ev-filters" role="group" aria-label="Event log filters">
   <select aria-label="Device" value={dev} onChange={e=>setDev(e.target.value)}><option value="">All devices</option>{devs.map(d=><option key={d} value={d}>{names(d)}</option>)}</select>
   <select aria-label="Severity" value={maxSev} onChange={e=>setMaxSev(Number(e.target.value))}>{SEV.map((s,i)=><option key={s} value={i}>≤ {i} {s}</option>)}</select>
   {EVENT_KINDS.map(k=><label key={k} className="ev-kind"><input type="checkbox" checked={kinds.has(k)} onChange={e=>{const n=new Set(kinds);if(e.target.checked)n.add(k);else n.delete(k);setKinds(n);}}/>{k}</label>)}
   <input type="search" aria-label="Search events" placeholder="Search…" value={q} onChange={e=>setQ(e.target.value)}/>
   <span className="lg-spacer"/><small>{shown.length}/{events.length}{events.length>=500?' (last 500)':''}</small><button type="button" onClick={onClear}>Clear</button>
  </div>
  <div className="ev-list" ref={list} role="log" aria-label="Network events">{!shown.length?<p className="fine">No events yet — link changes, adjacencies, STP changes, DHCP leases, err-disable and faults appear here as they happen.</p>:
   <table><thead><tr><th>Time</th><th>Device</th><th>Kind</th><th>Event</th></tr></thead><tbody>{shown.map(e=><tr key={e.id} className={`sev-${e.sev}`} onClick={()=>onFocus(e.device)} title="Click to focus the device">
    <td>{new Date(e.t).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'})}</td><td>{names(e.device)}</td><td><span className={`ev-chip k-${e.kind}`}>{e.kind}</span></td><td>{e.text}</td></tr>)}</tbody></table>}</div>
 </div>;
}

/** PDU list as a docked table (Packet Tracer's "User Created PDU" list) with scenarios. */
export type Scenario={id:string;name:string};
export function PduTable({pdus,scenarios,scenario,setScenario,onNewScenario,onDeleteScenario,onFire,onEdit,onDelete,onClear,onComplex,selected,onSelect}:{pdus:PduRecord[];scenarios:Scenario[];scenario:string;setScenario:(id:string)=>void;onNewScenario:()=>void;onDeleteScenario:()=>void;onFire:(id:number)=>void;onEdit:(id:number)=>void;onDelete:(id:number)=>void;onClear:()=>void;onComplex:()=>void;selected?:number;onSelect:(id:number)=>void}){
 return <div className="pdu-table">
  <div className="pt-bar"><label>Scenario <select aria-label="Scenario" value={scenario} onChange={e=>setScenario(e.target.value)}>{scenarios.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
   <button type="button" onClick={onNewScenario}>New</button><button type="button" onClick={onDeleteScenario} disabled={scenarios.length<2}>Delete</button><span className="lg-spacer"/>
   <button type="button" className="primary" onClick={onComplex}>Complex PDU…</button><button type="button" onClick={onClear} disabled={!pdus.length}>Delete all</button></div>
  {!pdus.length?<p className="fine">No PDUs in this scenario. Use Send test ping (P) on the map, or Complex PDU… for a protocol, port, TTL, size and a periodic interval.</p>:
  <table><thead><tr><th>Fire</th><th>Last status</th><th>Source</th><th>Destination</th><th>Type</th><th>Color</th><th>Time</th><th>Periodic</th><th>Num</th><th>Edit</th><th>Delete</th></tr></thead>
   <tbody>{pdus.map((p,i)=><tr key={p.id} aria-selected={p.id===selected} onClick={()=>onSelect(p.id)}>
    <td><button type="button" aria-label={`Fire PDU ${i}`} title="Send it again" onClick={e=>{e.stopPropagation();onFire(p.id);}}>▶</button></td>
    <td className={p.pending?'':p.ok?'ok':'bad'} title={p.info}>{p.pending?'In progress':p.ok?'Successful':'Failed'}{!p.ok&&p.info?` — ${p.info}`:''}</td>
    <td>{p.srcName}</td><td>{p.dstName}</td><td>{p.kind}</td><td><span className="pt-swatch" style={{background:p.color??PDU_COLOR[p.kind]??PDU_COLOR[p.kind==='TRACE'?'ICMP':p.kind]??'#868e96'}} aria-label={`Colour ${p.kind}`} title={p.kind}/></td><td>{p.time}</td><td>{p.periodic?`every ${p.periodic} s`:'N'}</td><td>{p.num??i}</td>
    <td><button type="button" aria-label={`Edit PDU ${i}`} onClick={e=>{e.stopPropagation();onEdit(p.id);}}>✎</button></td><td><button type="button" aria-label={`Delete PDU ${i}`} onClick={e=>{e.stopPropagation();onDelete(p.id);}}>×</button></td></tr>)}</tbody></table>}
 </div>;
}

/** Complex PDU dialog: protocol, source, destination, port, TTL, size, one-shot or periodic. */
export type ComplexSpec={proto:string;src:string;dst:string;port?:number;ttl:number;size:number;periodic?:number;edit?:number};
export const COMPLEX_PROTOS:[string,number|undefined][]=[['ICMP',undefined],['HTTP',80],['HTTPS',443],['DNS',53],['SSH',22],['TELNET',23],['FTP',21],['TFTP',69],['NTP',123],['SNMP',161],['SYSLOG',514]];
export function ComplexPduDialog({board,init,onCreate,onClose}:{board:Board;init:Partial<ComplexSpec>;onCreate:(s:ComplexSpec)=>void;onClose:()=>void}){
 const hosts=board.devices.filter(d=>d.kind!=='patch');
 const [s,setS]=useState<ComplexSpec>({proto:'ICMP',src:hosts[0]?.id??'',dst:'',ttl:32,size:32,...init});
 const set=(p:Partial<ComplexSpec>)=>setS(v=>({...v,...p}));
 return <div className="palette-backdrop" onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}}>
  <form className="cmd-palette complex-pdu" role="dialog" aria-label="Complex PDU" onSubmit={e=>{e.preventDefault();if(s.src&&s.dst)onCreate(s);}}>
   <header><strong>{s.edit!==undefined?'Edit PDU':'Create complex PDU'}</strong><button type="button" onClick={onClose} aria-label="Close complex PDU">×</button></header>
   <div className="cp-grid">
    <label>Protocol<select value={s.proto} onChange={e=>{const p=COMPLEX_PROTOS.find(x=>x[0]===e.target.value);set({proto:e.target.value,port:p?.[1]});}}>{COMPLEX_PROTOS.map(([p])=><option key={p}>{p}</option>)}</select></label>
    <label>Source<select value={s.src} onChange={e=>set({src:e.target.value})}>{hosts.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
    <label>Destination (device, IP or name)<input list="cp-dests" value={s.dst} onChange={e=>set({dst:e.target.value})} placeholder="10.0.20.12" required/><datalist id="cp-dests">{hosts.filter(d=>d.id!==s.src).map(d=><option key={d.id} value={d.name}/>)}</datalist></label>
    {s.proto!=='ICMP'&&<label>Port<input type="number" min={1} max={65535} value={s.port??''} onChange={e=>set({port:Number(e.target.value)||undefined})}/></label>}
    <label>TTL<input type="number" min={1} max={255} value={s.ttl} onChange={e=>set({ttl:Number(e.target.value)||32})}/></label>
    <label>Size (bytes)<input type="number" min={0} max={9000} value={s.size} onChange={e=>set({size:Number(e.target.value)||0})}/></label>
    <label className="cp-periodic"><input type="checkbox" checked={Boolean(s.periodic)} onChange={e=>set({periodic:e.target.checked?5:undefined})}/>Periodic{s.periodic?<> every <input type="number" min={1} max={600} value={s.periodic} onChange={e=>set({periodic:Math.max(1,Number(e.target.value)||5)})} aria-label="Interval (s)"/> s</>:' (one shot)'}</label>
   </div>
   <div className="lg-actions"><button type="button" onClick={onClose}>Cancel</button><button type="submit" className="primary" disabled={!s.src||!s.dst}>{s.edit!==undefined?'Save PDU':'Create PDU'}</button></div>
  </form>
 </div>;
}

/** Console tab: the CLI of the selected device, with its own session (mode persists between commands). */
export function DockConsole({board,deviceId,rt,names,onBoard}:{board:Board;deviceId?:string;rt:NetRuntime;names:(id:string)=>string;onBoard:(b:Board,msg:string)=>void}){
 const sessions=useRef(new Map<string,CliSession>()),[logs,setLogs]=useState<Record<string,string>>({}),[line,setLine]=useState('');
 const pre=useRef<HTMLPreElement>(null);useEffect(()=>{if(pre.current)pre.current.scrollTop=pre.current.scrollHeight;},[logs,deviceId]);
 const d=deviceId?board.devices.find(x=>x.id===deviceId):undefined;
 if(!d)return <p className="fine">Select a switch, router or firewall to open its console here.</p>;
 // the prompt follows the session mode (R1> → R1# → R1(config)# → R1(config-if)#), per device
 const [,force]=useState(0);const ses0=sessions.current.get(d.id)??consoleStartCli(d);let pr='';try{pr=cliPrompt(d,ses0);}catch{pr=`${d.name}>`;}
 const run=(raw:string)=>{const ses=sessions.current.get(d.id)??consoleStartCli(d);let p0=pr;try{p0=cliPrompt(d,ses);}catch{/* keep */}const r=runLiveCli(board,d.id,ses,raw,rt);sessions.current.set(d.id,r.session);setLogs(l=>({...l,[d.id]:`${l[d.id]??''}${p0} ${raw}\n${r.output}${r.output&&!r.output.endsWith('\n')?'\n':''}`}));force(x=>x+1);if(r.board&&r.board!==board)onBoard(r.board,`${names(d.id)}: ${raw}`);};
 return <div className="dock-console"><pre ref={pre} aria-label={`${d.name} console output`}>{logs[d.id]??`Connected to ${d.name}. Type ? for help.\n`}</pre>
  <form onSubmit={e=>{e.preventDefault();if(line.trim()){run(line.trim());setLine('');}}}><span className="dc-prompt">{pr}</span><input aria-label={`${d.name} console input`} value={line} onChange={e=>setLine(e.target.value)} placeholder="Type a command (? for help)"/><button type="submit">Run</button></form></div>;
}

/** Check results: the build guide's checks (or the health findings) as pass/fail rows with a total. */
export function CheckResults({rows,onFocus}:{rows:{title:string;ok:boolean;detail:string;device?:string}[];onFocus:(device:string)=>void}){
 const ok=rows.filter(r=>r.ok).length;
 return <div className="check-results"><p className="cr-total" aria-live="polite"><b>{ok} of {rows.length}</b> checks pass</p>
  {!rows.length?<p className="fine">No checks for this board yet. Start a Career level or build from the Assistant to get a guide with commissioning checks.</p>:
  <ul>{rows.map((r,i)=><li key={i} className={r.ok?'ok':'bad'} onClick={()=>r.device&&onFocus(r.device)}><span aria-hidden="true">{r.ok?'✓':'✕'}</span><b>{r.title}</b><small>{r.detail}</small></li>)}</ul>}
 </div>;
}

/** "Where am I": a mode ribbon across the top of the map. Simulation shows the sim clock and progress; Realtime shows uptime. */
export function ModeRibbon({mode,t,cursor,total,playing,start,onOpen,onPlay,onStep}:{mode:'realtime'|'simulation';t?:number;cursor:number;total:number;playing:boolean;start:number;onOpen:()=>void;onPlay:()=>void;onStep:()=>void}){
 const [,tick]=useState(0);useEffect(()=>{if(mode!=='realtime')return;const h=window.setInterval(()=>tick(x=>x+1),1000);return()=>window.clearInterval(h);},[mode]);
 if(mode==='realtime'){const up=Math.floor((Date.now()-start)/1000),hh=String(Math.floor(up/3600)).padStart(2,'0'),mm=String(Math.floor(up/60)%60).padStart(2,'0'),ss=String(up%60).padStart(2,'0');
  return <div className="mode-ribbon rt" role="timer" aria-label="Realtime clock">REALTIME · up {hh}:{mm}:{ss}</div>;}
 return <div className="mode-ribbon sim" role="group" aria-live="polite" aria-label="Simulation status"><b>SIMULATION</b><span>t = {(t??0).toFixed(2)} ms</span><span>{Math.max(0,cursor+1)}/{total} events</span><span>{playing?'playing':total&&cursor>=total-1?'done':'paused'}</span>
  <button type="button" onClick={onPlay} aria-label={playing?'Pause simulation':'Play simulation'}>{playing?'❚❚':'▶'}</button><button type="button" onClick={onStep} aria-label="Step one event" disabled={!total||cursor>=total-1}>▶|</button><button type="button" onClick={onOpen}>Event list</button></div>;
}
