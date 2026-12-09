import {useEffect,useRef,useState,type ReactNode} from 'react';
import {emitCommand} from './commandBus';
import type {Board} from '../board';
import type {NetRuntime} from '../net/types';
import {runLiveCli,consoleStartCli,cliPrompt} from '../manage';
import type {CliSession} from '../cli/ios';
import {PDU_COLOR,type PduRecord} from './SimPanel';
import {appendLog,splitPaste,paginate,pagerKey,tabStep,CliLog,useFocusOn,type Pager,type TabState} from './cliKit';
import {ghostFor,GhostText,ModeCrumbs,helpBanner} from './cliGuide';
import {exitToExec as exitCmds} from '../cli/guidance';

/** v34: one bottom dock, like Packet Tracer's lower workspace — Events (always-on log) · Simulation · PDUs/Scenarios ·
    Console · Check results. Resizable by its top edge; it sits below the map (never over its centre). */
export type DockTab='events'|'sim'|'pdus'|'console'|'check'|'tools';
const TABS:[DockTab,string][]=[['events','Events'],['sim','Simulation'],['pdus','PDUs / Scenarios'],['console','Console'],['check','Check results'],['tools','Test & tools']];

export function BottomDock({tab,setTab,onClose,height,setHeight,badges,children}:{tab:DockTab;setTab:(t:DockTab)=>void;onClose:()=>void;height:number;setHeight:(h:number)=>void;badges?:Partial<Record<DockTab,string|number>>;children:Partial<Record<DockTab,ReactNode>>}){
 const drag=useRef<{y:number;h:number}|null>(null);
 useEffect(()=>{const mv=(e:PointerEvent)=>{const d=drag.current;if(!d)return;setHeight(Math.max(120,Math.min(window.innerHeight*.6,window.innerHeight-360,d.h+(d.y-e.clientY))));};const up=()=>{drag.current=null;};
  window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up);return()=>{window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up);};},[setHeight]);
 /* owner bug (v47/v48): a dock height saved on a taller window (or a dragged-out dock before a resize) could exceed the map's
    space — the map collapsed to 0 px and only the dock showed. The drawn height is always capped so the map keeps ≥ 40 % of the
    view, and a remembered height that no longer fits is clamped back on load and on every window resize. */
 useEffect(()=>{const fit=()=>{const cap=Math.max(120,Math.round(Math.min(window.innerHeight*.6,window.innerHeight-360)));if(height>cap)setHeight(cap);};fit();window.addEventListener('resize',fit);return ()=>window.removeEventListener('resize',fit);},[height,setHeight]);
 return <section className="bottom-dock" style={{height:`max(120px, min(${Math.round(height)}px, 60vh, calc(100vh - 360px)))`}} aria-label="Bottom dock">
  <div className="bd-resize" role="separator" aria-orientation="horizontal" aria-label="Resize the bottom dock" title="Drag to resize · double-click to reset" tabIndex={0} onDoubleClick={()=>setHeight(300)} onPointerDown={e=>{drag.current={y:e.clientY,h:Math.min(height,window.innerHeight*.6,window.innerHeight-360)};e.preventDefault();}}
   onKeyDown={e=>{if(e.key==='ArrowUp'){setHeight(Math.min(window.innerHeight*.6,window.innerHeight-360,height+24));e.preventDefault();}if(e.key==='ArrowDown'){setHeight(Math.max(120,height-24));e.preventDefault();}}}/>
  <header className="bd-tabs" role="tablist" aria-label="Bottom dock tabs">
   {TABS.map(([k,l])=><button key={k} type="button" role="tab" aria-selected={tab===k} onClick={()=>setTab(k)}>{l}{badges?.[k]!==undefined&&badges[k]!==0&&badges[k]!==''?<span className="bd-badge">{badges[k]}</span>:null}</button>)}
   <span className="lg-spacer"/><button type="button" className="bd-close" aria-label="Close the bottom dock" onClick={onClose}>×</button>
  </header>
  <div className="bd-body" role="tabpanel" aria-label={TABS.find(t=>t[0]===tab)?.[1]}>{children[tab]??null}</div>
 </section>;
}

/** One line of the always-on network event log (syslog-like). */
export type NetEvent={id:number;t:number;device:string;kind:string;sev:number;text:string;/** v43 (rt.events): port, mnemonic, the canonical message explainLine keys on */port?:string;mnemonic?:string;message?:string};
export const EVENT_KINDS=['LINK','LINEPROTO','STP','ADJ','FHRP','LACP','DHCP','ERRDIS','OPTIC','POWER','SECURITY','CONFIG','FAULT','OTHER'] as const;
/** the engine's event kinds (src/net/events.ts) → the Events view's kind chips */
export const KIND_OF:Record<string,string>={link:'LINK',errdisable:'ERRDIS',stp:'STP',ospf:'ADJ',bgp:'ADJ',routing:'ADJ',fhrp:'FHRP',lacp:'LACP',poe:'POWER',env:'POWER',optic:'OPTIC',macflap:'STP',dhcp:'DHCP',config:'CONFIG',security:'SECURITY',other:'OTHER'};
/** Map an IOS-style syslog line to a kind + severity ("%LINK-3-UPDOWN: …" → LINK, 3). */
export function classifyLog(line:string):{kind:string;sev:number}{
 const m=line.match(/%([A-Z0-9_]+)-(\d)-([A-Z0-9_]+)/),fac=m?.[1]??'',sev=m?Number(m[2]):6,mn=m?.[3]??'';
 const kind=/^LINK$/.test(fac)?'LINK':/LINEPROTO/.test(fac)?'LINEPROTO':/SPANTREE|STP/.test(fac)?'STP':/OSPF|BGP|EIGRP|RIP|ADJCHG|NBR/.test(fac+mn)?'ADJ':/DHCP/.test(fac)?'DHCP':/ERR_?DISABLE|PM-4-ERR/.test(fac+mn)?'ERRDIS':/SYS|CONFIG/.test(fac)?'CONFIG':/POWER|PSU|ENVMON/.test(fac)?'POWER':'OTHER';
 return {kind,sev};
}
const SEV=['emerg','alert','crit','error','warn','notice','info','debug'];
export function EventLog({events,names,portName,onFocus,onClear,onExplain}:{events:NetEvent[];names:(id:string)=>string;portName?:(device:string,port:string)=>string;onFocus:(device:string,port?:string)=>void;onClear:()=>void;/** v43: open "Explain this" for a line */onExplain?:(e:NetEvent,el:Element)=>void}){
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
   <table><thead><tr><th>Time</th><th>Device</th><th>Sev</th><th>Kind</th><th>Event</th><th aria-label="Explain"/></tr></thead><tbody>{shown.map(e=><tr key={e.id} className={`sev-${e.sev}`} data-explain-device={e.device} data-explain={e.message??e.text} tabIndex={0} onClick={()=>onFocus(e.device,e.port)} onKeyDown={ev=>{if(ev.key==='Enter')onFocus(e.device,e.port);}} title="Click to show the device / port on the map">
    <td>{new Date(e.t).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'})}</td><td>{names(e.device)}{e.port?<small> {portName?portName(e.device,e.port):e.port}</small>:null}</td><td><span className={`ev-sev s${e.sev}`} title={`RFC 5424 severity ${e.sev}`}>{e.sev} {SEV[e.sev]??''}</span></td><td><span className={`ev-chip k-${e.kind}`}>{e.kind}</span></td><td className="ev-text">{e.text}</td>
    <td>{onExplain&&<button type="button" className="ev-explain" aria-label={`Explain: ${e.text}`} onClick={ev=>{ev.stopPropagation();onExplain(e,ev.currentTarget.closest('tr')!);}}>Explain</button>}</td></tr>)}</tbody></table>}</div>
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
    <td>{p.srcName}</td><td>{p.dstName}</td><td>{p.kind}</td><td><span className="pt-swatch" style={{background:p.color??PDU_COLOR[p.kind]??PDU_COLOR[p.kind==='TRACE'?'ICMP':p.kind]??'#868e96'}} aria-label={`Color ${p.kind}`} title={p.kind}/></td><td>{p.time}</td><td>{p.periodic?`every ${p.periodic} s`:'N'}</td><td>{p.num??i}</td>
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

/** Console tab: the CLI of the selected device, with its own session per device (mode, prompt and paging persist between commands).
    All hooks run before any early return (no hook-order change when the selection goes from none to a device). */
export function DockConsole({board,deviceId,rt,names,onBoard}:{board:Board;deviceId?:string;rt:NetRuntime;names:(id:string)=>string;onBoard:(b:Board,msg:string)=>void}){
 const sessions=useRef(new Map<string,CliSession>()),[logs,setLogs]=useState<Record<string,string>>({}),[line,setLine]=useState('');
 const [pagers,setPagers]=useState<Record<string,Pager|null>>({}),[,force]=useState(0),tabSt=useRef<TabState>(null),inp=useRef<HTMLInputElement>(null),hist=useRef<string[]>([]),hIdx=useRef(-1);
 const d=deviceId?board.devices.find(x=>x.id===deviceId):undefined;
 useFocusOn(inp,d?.id);
 if(!d)return <p className="fine">Select a switch, router or firewall to open its console here.</p>;
 const ses0=sessions.current.get(d.id)??consoleStartCli(d);let pr='';try{pr=cliPrompt(d,ses0);}catch{pr=`${d.name}>`;}
 const pager=pagers[d.id]??null;
 const add=(t:string)=>setLogs(l=>({...l,[d.id]:appendLog(l[d.id]??`Connected to ${d.name}. Type ? for help.\n`,t)}));
 /** run lines in order in this device's session; one board update for the batch */
 const runAll=(lines:string[],paged:boolean)=>{for(const l of lines)emitCommand(d.id,l);let b=board,ses=sessions.current.get(d.id)??consoleStartCli(d),out='',pg:Pager|null=null;
  for(const raw of lines){let p0=pr;try{p0=cliPrompt(b.devices.find(x=>x.id===d.id)??d,ses);}catch{/* keep */}
   if(!raw.trim()&&!ses.confirm&&!ses.setup&&!ses.pending){out+=`${p0}\n`;continue;} // blank Enter: a fresh prompt (or the answer to [confirm] / [default])
   const ses0=ses;const r=runLiveCli(b,d.id,ses,raw,rt);ses=r.session;b=r.board;const st=(r as {stream?:{lines:string[]}}).stream;let body=st?st.lines.join('\n'):r.output;
   if(paged&&lines.length===1){const P=paginate(body,ses);body=P.shown;pg=P.pager;}
   body=helpBanner(b.devices.find(x=>x.id===d.id)??d,ses0,raw,b)+body;out+=`${p0} ${raw}\n${body}${body&&!body.endsWith('\n')?'\n':''}`;if(raw.trim())hist.current=[raw,...hist.current.filter(x=>x!==raw)].slice(0,50);}
  sessions.current.set(d.id,ses);add(out);setPagers(m=>({...m,[d.id]:pg}));hIdx.current=-1;tabSt.current=null;force(x=>x+1);
  if(b!==board)onBoard(b,`${names(d.id)}: ${lines.length>1?`pasted ${lines.length} lines`:lines[0]}`);
  window.setTimeout(()=>inp.current?.focus({preventScroll:true}),0);};
 const curSes=sessions.current.get(d.id)??consoleStartCli(d);const gh=pager?'':ghostFor(d,curSes,line,board);
 return <div className="dock-console"><CliLog className="dc-log" label={`${d.name} console output`} text={(logs[d.id]??`Connected to ${d.name}. Type ? for help.\n`)+(pager?' --More-- ':'')}/>
  <ModeCrumbs d={d} s={curSes} onExit={ls=>runAll(ls,false)}/>
  <form onSubmit={e=>{e.preventDefault();if(pager&&!line)return;runAll([line],true);setLine('');}}><span className="dc-prompt">{pager?'--More--':pr}</span>
   <span className="cli-input-wrap"><GhostText cmd={line} ghostText={gh}/><input ref={inp} aria-label={`${d.name} console input`} value={line} autoComplete="off" spellCheck={false} placeholder={pager?'Space: next page · Enter: next line · q: quit':'Type a command (? for help · Tab completes)'}
    onChange={e=>{if(pager)setPagers(m=>({...m,[d.id]:null}));setLine(e.target.value);tabSt.current=null;}}
    onPaste={e=>{const sp=splitPaste(line,e.clipboardData.getData('text'));if(!sp)return;e.preventDefault();runAll(sp.lines,false);setLine(sp.rest);}}
    onKeyDown={e=>{const ses=sessions.current.get(d.id)??consoleStartCli(d);
     if(pager&&e.key.length===1&&e.key!==' '&&e.key.toLowerCase()!=='q'){setPagers(m=>({...m,[d.id]:null}));}
     else if(pager){e.preventDefault();const r=pagerKey(pager,e.key===' '||e.key==='Enter'?e.key:'q',ses);if(r.add)add(r.add.replace(/^\n/,'')+'\n');setPagers(m=>({...m,[d.id]:r.pager}));return;}
     if((e.key==='z'||e.key==='Z')&&e.ctrlKey){e.preventDefault();runAll(exitCmds(d,ses),false);return;}
     if((e.key==='Tab'&&!tabSt.current||e.key==='ArrowRight'&&(e.currentTarget as HTMLInputElement).selectionStart===line.length)&&gh){e.preventDefault();setLine(line+gh);return;}
     if(e.key==='Tab'){e.preventDefault();const r=tabStep(d,ses,line,board,tabSt.current);tabSt.current=r.state;setLine(r.cmd);if(r.list)add(`${pr} ${r.state?.base??line}\n${r.list.join("  ")}\n`);}
     else if(e.key==='ArrowUp'&&hist.current.length){e.preventDefault();hIdx.current=Math.min(hist.current.length-1,hIdx.current+1);setLine(hist.current[hIdx.current]);}
     else if(e.key==='ArrowDown'){e.preventDefault();hIdx.current=Math.max(-1,hIdx.current-1);setLine(hIdx.current>=0?hist.current[hIdx.current]:'');}}}/></span>
   <button type="submit">Run</button></form>
 </div>;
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
const upText=(start:number)=>{const up=Math.floor((Date.now()-start)/1000),hh=String(Math.floor(up/3600)).padStart(2,'0'),mm=String(Math.floor(up/60)%60).padStart(2,'0'),ss=String(up%60).padStart(2,'0');return `REALTIME · up ${hh}:${mm}:${ss}`;};
export function ModeRibbon({mode,t,cursor,total,playing,start,onOpen,onPlay,onStep}:{mode:'realtime'|'simulation';t?:number;cursor:number;total:number;playing:boolean;start:number;onOpen:()=>void;onPlay:()=>void;onStep:()=>void}){
 // v36: the uptime clock writes its own text once a second — no React commit (none may land mid-gesture)
 const clock=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(mode!=='realtime')return;const h=window.setInterval(()=>{const c=clock.current;if(!c)return;const tx=c.firstChild;if(tx&&tx.nodeType===3)(tx as Text).nodeValue=upText(start);else c.textContent=upText(start);},1000); /* v45 QA P2-13: change the text node's value — replacing the node re-ran every :has() rule over the whole stage (~110 ms a second on large boards) */return()=>window.clearInterval(h);},[mode,start]);
 if(mode==='realtime')return <div ref={clock} className="mode-ribbon rt" role="timer" aria-label="Realtime clock">{upText(start)}</div>;
 return <div className="mode-ribbon sim" role="group" aria-live="polite" aria-label="Simulation status"><b>SIMULATION</b><span>t = {(t??0).toFixed(2)} ms</span><span>{Math.max(0,cursor+1)}/{total} events</span><span>{playing?'playing':total&&cursor>=total-1?'done':'paused'}</span>
  <button type="button" onClick={onPlay} aria-label={playing?'Pause simulation':'Play simulation'}>{playing?'❚❚':'▶'}</button><button type="button" onClick={onStep} aria-label="Step one event" disabled={!total||cursor>=total-1}>▶|</button><button type="button" onClick={onOpen}>Event list</button></div>;
}
