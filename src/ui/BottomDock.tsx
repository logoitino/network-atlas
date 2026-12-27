import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {boardGeneration,readDockCliState,writeDockCliState} from './surfaceState.ts';
import {emitCommand} from './commandBus.ts';
import type {Board} from '../board.ts';
import type {NetRuntime} from '../net/types.ts';
import {activeCliDeviceId,runLiveCli,consoleStartCli,cliPrompt,explainCommand,nextCommands,type CliResult} from '../manage.ts';
import type {CliSession} from '../cli/ios.ts';
import {PDU_COLOR,type PduRecord} from './SimPanel.tsx';
import {appendLog,splitPaste,paginate,pagerAction,supportsInlineQuestionHelp,editLineShortcut,setLineAndCaret,tabStep,CliLog,useFocusOn,type Pager,type TabState} from './cliKit.tsx';
import {ghostFor,GhostText,ModeCrumbs,helpBanner} from './cliGuide.tsx';
import {exitToExec as exitCmds} from '../cli/guidance.ts';
import {flavorOf} from '../cli/common.ts';
import {minimizeWin,restoreWin} from './contextSwitch.ts';
import {dockStartHeight} from './cliDock.ts';

/** v34: one bottom dock, like Packet Tracer's lower workspace — Events (always-on log) · Simulation · PDUs/Scenarios ·
    Console · Check results. Resizable by its top edge; it sits below the map (never over its centre). */
export type DockTab='events'|'sim'|'pdus'|'console'|'check'|'tools';
/* v77: the CLI comes first. It is what the panel opens on, and the bar stays pinned at the bottom when it is minimized */
const TABS:[DockTab,string][]=[['console','CLI'],['events','Events'],['sim','Simulation'],['pdus','PDUs / Scenarios'],['check','Check results'],['tools','Test & tools']];
/** the restore request already carried out: a dock that remounts (the 3D hardware view closed) keeps the state it was left in */
let restored=0;

/** v49 dock window state — docked (below the map), minimized (tab strip only) or floating (a movable, resizable panel) —
    remembered per window-size class and clamped to the viewport on load and on every resize. */
type DockWin={mode:'docked'|'minimized'|'floating';x:number;y:number;w:number;h:number;/** where a minimized dock goes back to (ui/contextSwitch.ts restoreWin) */back?:'docked'|'floating'};
const winKey=()=>`atlas.dock.win.${Math.round(window.innerWidth/320)}x${Math.round(window.innerHeight/240)}`;
const MIN_W=360,MIN_H=160;
function clampWin(w:DockWin):DockWin{const W=window.innerWidth,H=window.innerHeight;const ww=Math.max(MIN_W,Math.min(w.w,W-16)),hh=Math.max(MIN_H,Math.min(w.h,H-80));
 return {...w,w:ww,h:hh,x:Math.max(8,Math.min(w.x,W-ww-8)),y:Math.max(56,Math.min(w.y,H-hh-8))};}
function loadWin():DockWin{const d:DockWin={mode:'docked',x:Math.round(window.innerWidth*.5-320),y:Math.round(window.innerHeight*.45),w:640,h:320};
 try{const j=JSON.parse(localStorage.getItem(winKey())??'null');if(j&&typeof j==='object'&&['docked','minimized','floating'].includes(j.mode))return clampWin({...d,...j});}catch{/* private mode */}return clampWin(d);}
/** docked height cap: the map keeps at least half of the column */
export const dockCap=()=>Math.max(120,Math.round(Math.min(window.innerHeight*.5,window.innerHeight-360)));

export function BottomDock({consoleLabel,startMin,stow,onMode,slim,tab,setTab,onClose,height,setHeight,badges,children,restore,minimize,escIdle,linked}:{/** 'Console' when the CLI lives in the side panel */consoleLabel?:string;/** come up as the slim bar */startMin?:boolean;/** bump: down to the slim bar, wherever the dock is */stow?:number;onMode?:(m:DockWin['mode'])=>void;/** what the slim bar shows: the CLI's device and prompt */slim?:ReactNode;/** the "working on" chip for the device the console acts on */linked?:ReactNode;/** v51: true when Esc on the map has nothing else to do (no menu, dialog or selection pending) */escIdle?:()=>boolean;tab:DockTab;setTab:(t:DockTab)=>void;onClose:()=>void;height:number;setHeight:(h:number)=>void;badges?:Partial<Record<DockTab,string|number>>;children:Partial<Record<DockTab,ReactNode>>;/** bump to un-minimize (e.g. Simulation opened) */restore?:number;/** bump to minimize a floating dock (a panel opened in front of it, task 0 follow-up) */minimize?:number}){
 const drag=useRef<{y:number;h:number}|null>(null);
 const [win,setWinRaw]=useState<DockWin>(()=>{const w=loadWin();return startMin&&w.mode==='docked'?minimizeWin(w):w;});
 const setWin=(f:(w:DockWin)=>DockWin)=>setWinRaw(w=>{const n=clampWin(f(w));try{localStorage.setItem(winKey(),JSON.stringify(n));}catch{/* private mode */}return n;});
 useEffect(()=>{if((restore??0)===restored)return;restored=restore??0;if(restore)setWin(restoreWin);},[restore]); // eslint-disable-line react-hooks/exhaustive-deps
 const minSeen=useRef(minimize);useEffect(()=>{if(minimize===minSeen.current)return;minSeen.current=minimize;setWin(w=>w.mode==='floating'?minimizeWin(w):w);},[minimize]); /* only a bump after mount: the dock remounts with the old count */ // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{if(startMin)setWin(w=>w);},[]); /* remember it: a second mount must not find the old, open state */ // eslint-disable-line react-hooks/exhaustive-deps
 const stowSeen=useRef(stow);useEffect(()=>{if(stow===stowSeen.current)return;stowSeen.current=stow;setWin(minimizeWin);},[stow]); // eslint-disable-line react-hooks/exhaustive-deps
 useLayoutEffect(()=>{onMode?.(win.mode);},[win.mode]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{const mv=(e:PointerEvent)=>{const d=drag.current;if(!d)return;setHeight(Math.max(120,Math.min(dockCap(),d.h+(d.y-e.clientY))));};const up=()=>{drag.current=null;};
  window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up);return()=>{window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up);};},[setHeight]);
 /* owner bug (v47/v48): a saved height that no longer fits is clamped back on load and on every resize; the floating panel too */
 useEffect(()=>{const fit=()=>{if(height>dockCap())setHeight(dockCap());setWinRaw(w=>{const k=loadWinFor();return k?clampWin(k):clampWin(w);});};fit();window.addEventListener('resize',fit);return ()=>window.removeEventListener('resize',fit);},[height,setHeight]);
 const loadWinFor=()=>{try{const j=JSON.parse(localStorage.getItem(winKey())??'null');return j&&typeof j==='object'?{...win,...j} as DockWin:null;}catch{return null;}};
 // floating: drag by the header, resize from the corner; dragging it to the bottom edge docks it again
 const move=useRef<{kind:'move'|'size';px:number;py:number;w:DockWin}|null>(null);
 useEffect(()=>{const mv=(e:PointerEvent)=>{const m=move.current;if(!m)return;const dx=e.clientX-m.px,dy=e.clientY-m.py;
   setWinRaw(()=>clampWin(m.kind==='move'?{...m.w,x:m.w.x+dx,y:m.w.y+dy}:{...m.w,w:m.w.w+dx,h:m.w.h+dy}));};
  const up=(e:PointerEvent)=>{const m=move.current;if(!m)return;move.current=null;if(m.kind==='move'&&e.clientY>window.innerHeight-24){setWin(w=>({...w,mode:'docked'}));return;}setWin(w=>w);};
  window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up);return ()=>{window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up);};},[]);// eslint-disable-line react-hooks/exhaustive-deps
 const minRef=useRef(false);minRef.current=win.mode==='minimized';
 const mode=win.mode,floating=mode==='floating',minimized=mode==='minimized';
 const style=floating?{position:'fixed' as const,left:win.x,top:win.y,width:win.w,height:win.h}:minimized?{height:'auto'}:{height:`max(120px, min(${Math.round(height)}px, 50vh, calc(100vh - 360px)))`};
 /* Esc minimizes the dock when it is what you are working in (focus inside it, or your last click was in it) */
 const ref=useRef<HTMLElement|null>(null),lastIn=useRef(false),escIdleRef=useRef(escIdle);escIdleRef.current=escIdle;
 useEffect(()=>{const down=(e:PointerEvent)=>{lastIn.current=Boolean(ref.current&&e.target instanceof Node&&ref.current.contains(e.target));};
  const key=(e:KeyboardEvent)=>{if(e.key!=='Escape'||!ref.current||minRef.current)return;/* the pinned bar has nothing to put away: Esc goes on to the map, the city or the open panel */const el=document.activeElement;const inside=el&&ref.current.contains(el);
   const onMap=!inside&&!lastIn.current&&(!el||el===document.body||Boolean((el as HTMLElement).closest?.('.map-stage,.builder-diagram,.scene,main.builder'))&&!(el as HTMLElement).closest?.('input,textarea,select,[contenteditable],.terminal,.xterm,.dock-inspector'));
   if(!(inside||lastIn.current||(onMap&&escIdleRef.current?.())))return;
   if(el&&(el as HTMLElement).closest?.('input,textarea,select')&&(el as HTMLInputElement).value)return;if(ref.current.querySelector('.cli-more-pill,.cli-direct-input.is-pager'))return;if(document.querySelector('[role=dialog][aria-modal=true]'))return;
   if(document.querySelector('.explain-card'))return; /* a card opened from a line of the console closes first */
   e.stopPropagation();lastIn.current=false;setWin(minimizeWin);};
  window.addEventListener('pointerdown',down,true);window.addEventListener('keydown',key,true);return ()=>{window.removeEventListener('pointerdown',down,true);window.removeEventListener('keydown',key,true);};},[]);// eslint-disable-line react-hooks/exhaustive-deps
 return <section ref={ref} className={`bottom-dock dock-${mode}${linked&&tab==='console'?' is-linked':''}${tab==='console'&&consoleLabel!=='Console'?' on-cli':''}`} style={style} aria-label="Bottom dock" data-dock-mode={mode}>
  {!floating&&!minimized&&<div className="bd-resize" role="separator" aria-orientation="horizontal" aria-label="Resize the bottom dock" title="Drag to resize · double-click to reset" tabIndex={0} onDoubleClick={()=>setHeight(dockStartHeight(window.innerHeight))} onPointerDown={e=>{drag.current={y:e.clientY,h:Math.min(height,dockCap())};e.preventDefault();}}
   onKeyDown={e=>{if(e.key==='ArrowUp'){setHeight(Math.min(dockCap(),height+24));e.preventDefault();}if(e.key==='ArrowDown'){setHeight(Math.max(120,height-24));e.preventDefault();}}}/>}
  <header className="bd-tabs" role="tablist" aria-label="Bottom dock tabs" onPointerDown={e=>{if(!floating||(e.target as HTMLElement).closest('button'))return;move.current={kind:'move',px:e.clientX,py:e.clientY,w:win};e.preventDefault();}} onDoubleClick={e=>{if((e.target as HTMLElement).closest('button'))return;setWin(w=>w.mode==='minimized'?restoreWin(w):minimizeWin(w));}}>
   {floating&&<span className="bd-grip" aria-hidden="true" title="Drag to move · drag to the bottom edge to dock">⠿</span>}
   {TABS.map(([k,l0])=>{const l=k==='console'?consoleLabel??l0:l0;return <button key={k} type="button" role="tab" aria-selected={tab===k} onClick={()=>{setTab(k);if(minimized)setWin(restoreWin);}}>{l}{badges?.[k]!==undefined&&badges[k]!==0&&badges[k]!==''?<span className="bd-badge">{badges[k]}</span>:null}</button>;})}
   {minimized?slim:tab==='console'&&linked}
   <span className="lg-spacer"/>
   <span className="bd-win" role="group" aria-label="Dock window">
    <button type="button" className="bd-btn" aria-label={minimized?'Restore the bottom dock':'Minimize the bottom dock'} title={minimized?'Restore (⌘J / Ctrl+J)':'Minimize to the bar (Esc or ⌘J / Ctrl+J)'} onClick={()=>setWin(minimized?restoreWin:minimizeWin)}>{minimized?'▴':'▾'}</button>
    {floating?<button type="button" className="bd-btn" aria-label="Dock the panel" title="Dock below the map" onClick={()=>setWin(w=>({...w,mode:'docked'}))}>⤓</button>
     :<button type="button" className="bd-btn" aria-label="Pop out the bottom dock" title="Pop out as a floating panel" onClick={()=>setWin(w=>({...w,mode:'floating'}))}>⧉</button>}
    <button type="button" className="bd-close" aria-label="Close the bottom dock" title="Close and hide the bar (⌘J / Ctrl+J brings it back)" onClick={onClose}>×</button>
   </span>
  </header>
  {!minimized&&<div className="bd-body" role="tabpanel" aria-label={TABS.find(t=>t[0]===tab)?.[1]}>{children[tab]??null}</div>}
  {floating&&<div className="bd-corner" role="separator" aria-label="Resize the floating panel" onPointerDown={e=>{move.current={kind:'size',px:e.clientX,py:e.clientY,w:win};e.preventDefault();}}/>}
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
  <div className="cmd-palette complex-pdu" role="dialog" aria-label="Complex PDU">
   <header><strong>{s.edit!==undefined?'Edit PDU':'Create complex PDU'}</strong><button type="button" onClick={onClose} aria-label="Close complex PDU">×</button></header>
   <div className="cp-grid">
    <label>Protocol<select value={s.proto} onChange={e=>{const p=COMPLEX_PROTOS.find(x=>x[0]===e.target.value);set({proto:e.target.value,port:p?.[1]});}}>{COMPLEX_PROTOS.map(([p])=><option key={p}>{p}</option>)}</select></label>
    <label>Source<select value={s.src} onChange={e=>set({src:e.target.value})}>{hosts.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
    <label>Destination (device, IP or name)<input list="cp-dests" value={s.dst} onChange={e=>set({dst:e.target.value})} onKeyDown={e=>{if(e.key==='Enter'&&s.src&&s.dst){e.preventDefault();onCreate(s);}}} placeholder="10.0.20.12" required/><datalist id="cp-dests">{hosts.filter(d=>d.id!==s.src).map(d=><option key={d.id} value={d.name}/>)}</datalist></label>
    {s.proto!=='ICMP'&&<label>Port<input type="number" min={1} max={65535} value={s.port??''} onChange={e=>set({port:Number(e.target.value)||undefined})}/></label>}
    <label>TTL<input type="number" min={1} max={255} value={s.ttl} onChange={e=>set({ttl:Number(e.target.value)||32})}/></label>
    <label>Size (bytes)<input type="number" min={0} max={9000} value={s.size} onChange={e=>set({size:Number(e.target.value)||0})}/></label>
    <label className="cp-periodic"><input type="checkbox" checked={Boolean(s.periodic)} onChange={e=>set({periodic:e.target.checked?5:undefined})}/>Periodic{s.periodic?<> every <input type="number" min={1} max={600} value={s.periodic} onChange={e=>set({periodic:Math.max(1,Number(e.target.value)||5)})} aria-label="Interval (s)"/> s</>:' (one shot)'}</label>
   </div>
   <div className="lg-actions"><button type="button" onClick={onClose}>Cancel</button><button type="button" className="primary" disabled={!s.src||!s.dst} onClick={()=>{if(s.src&&s.dst)onCreate(s);}}>{s.edit!==undefined?'Save PDU':'Create PDU'}</button></div>
  </div>
 </div>;
}

/** Console tab: the CLI of the selected device, with its own session per device (mode, prompt and paging persist between commands).
    All hooks run before any early return (no hook-order change when the selection goes from none to a device). */
export function DockConsole({board,deviceId,rt,names,onBoard}:{board:Board;deviceId?:string;rt:NetRuntime;names:(id:string)=>string;onBoard:(b:Board,msg:string)=>void}){
 const sessions=useRef(new Map<string,CliSession>()),[logs,setLogs]=useState<Record<string,string>>({}),[line,setLine]=useState(()=>deviceId?(readDockCliState(deviceId)?.draft??''):'');
 const [pagers,setPagers]=useState<Record<string,Pager|null>>({}),[,force]=useState(0),tabSt=useRef<TabState>(null),inp=useRef<HTMLInputElement>(null),directInp=useRef<HTMLInputElement>(null),activeTarget=useRef<'direct'|'bar'>('bar'),[activeSrc,setActiveSrc]=useState<'direct'|'bar'>('bar'),hist=useRef<string[]>(deviceId?(readDockCliState(deviceId)?.history??[]):[]),hIdx=useRef(-1),draftBeforeHist=useRef('');
 const markDockTarget=(src:'direct'|'bar')=>{activeTarget.current=src;setActiveSrc(src);};
 const focusDockInput=()=>{const el=activeTarget.current==='direct'?(directInp.current??inp.current):(inp.current??directInp.current);if(el&&document.activeElement!==el)el.focus({preventScroll:true});};
 const d=deviceId?board.devices.find(x=>x.id===deviceId):undefined;
 const prevDev=useRef(d?.id);
 if(d&&!sessions.current.has(d.id)){const saved=readDockCliState(d.id);if(saved)sessions.current.set(d.id,saved.session);}
 useEffect(()=>{
  if(prevDev.current===d?.id)return;
  prevDev.current=d?.id;
  const saved=d?readDockCliState(d.id):undefined;
  setLine(saved?.draft??'');hist.current=saved?.history?[...saved.history]:[];hIdx.current=-1;draftBeforeHist.current='';
 },[d?.id]);
 const gen=useRef(boardGeneration()).current;
 useLayoutEffect(()=>{
  if(!d||prevDev.current!==d.id)return;
  const ses=sessions.current.get(d.id)??consoleStartCli(d);
  const text=logs[d.id]??readDockCliState(d.id)?.log??`Connected to ${d.name}. Type ? for help.\n`;
  writeDockCliState(d.id,{session:ses,log:text,history:[...hist.current],draft:line},gen);
 },[d?.id,logs,line,gen]);
 useFocusOn(inp,d?.id);
 if(!d)return <p className="fine">Select a switch, router or firewall to open its console here.</p>;
 const ses0=sessions.current.get(d.id)??consoleStartCli(d);let pr='';try{pr=cliPrompt(d,ses0);}catch{pr=`${d.name}>`;}
 const pager=pagers[d.id]??null;
 const curLog=logs[d.id]??readDockCliState(d.id)?.log??`Connected to ${d.name}. Type ? for help.\n`;
 const add=(t:string)=>setLogs(l=>({...l,[d.id]:appendLog(l[d.id]??readDockCliState(d.id)?.log??`Connected to ${d.name}. Type ? for help.\n`,t)}));
 /** run lines in order in this device's session; one board update for the batch */
 const runAll=(lines:string[],paged:boolean)=>{let b=board,ses=sessions.current.get(d.id)??consoleStartCli(d),out='',pg:Pager|null=null;
  for(const raw of lines){let p0=pr;try{p0=cliPrompt(b.devices.find(x=>x.id===d.id)??d,ses);}catch{/* keep */}
   if(!raw.trim()&&!ses.confirm&&!ses.setup&&!ses.pending){out+=`${p0}\n`;continue;} // blank Enter: a fresh prompt (or the answer to [confirm] / [default])
   const sBefore=ses,execId=activeCliDeviceId(d.id,sBefore);const secretIn=sBefore.confirm==='password'||sBefore.confirm==='conpass'||(sBefore.pending as {stage?:string}|undefined)?.stage==='pass';
   const r=runLiveCli(b,d.id,ses,raw,rt) as CliResult&{noMore?:boolean};ses=r.session;b=r.board;const st=(r as {stream?:{lines:string[]}}).stream;let body=st?st.lines.join('\n'):r.output;
   if(!secretIn&&raw.trim())emitCommand(execId,raw,body);
   body=helpBanner(b.devices.find(x=>x.id===d.id)??d,sBefore,raw,b)+body;
   if(paged&&lines.length===1){const P=paginate(body,ses,r.noMore);body=P.shown;pg=P.pager;}
   out+=`${p0} ${secretIn?'':raw}\n${body}${body&&!body.endsWith('\n')?'\n':''}`;if(!secretIn&&raw.trim())hist.current=[raw,...hist.current.filter(x=>x!==raw)].slice(0,50);}
  sessions.current.set(d.id,ses);add(out);setPagers(m=>({...m,[d.id]:pg}));hIdx.current=-1;draftBeforeHist.current='';tabSt.current=null;force(x=>x+1);
  if(b!==board)onBoard(b,`${names(d.id)}: ${lines.length>1?`pasted ${lines.length} lines`:lines[0]}`);
  window.setTimeout(()=>focusDockInput(),0);};
 const curSes=sessions.current.get(d.id)??consoleStartCli(d);
 const isSecret=curSes.confirm==='password'||curSes.confirm==='conpass'||(curSes.pending as {stage?:string}|undefined)?.stage==='pass';
 const gh=pager||isSecret?'':ghostFor(d,curSes,line,board);
 const advanceDockPager=()=>{if(!pager)return;const r=pagerAction(pager,' ',false,false,curSes);if(r.add)add(r.add.replace(/^\n/,'')+'\n');setPagers(m=>({...m,[d.id]:r.pager}));};
 const onDockChange=(val:string)=>{if(pager)setPagers(m=>({...m,[d.id]:null}));setLine(val);tabSt.current=null;};
 const onDockPaste=(e:React.ClipboardEvent<HTMLInputElement>)=>{const sp=splitPaste(line,e.clipboardData.getData('text'));if(!sp)return;e.preventDefault();runAll(sp.lines,false);setLine(sp.rest);};
 const onDockKeyDown=(e:React.KeyboardEvent<HTMLInputElement>)=>{
  const ses=sessions.current.get(d.id)??consoleStartCli(d);
  if((e.key==='z'||e.key==='Z')&&e.ctrlKey&&!e.metaKey){e.preventDefault();if(pager)setPagers(m=>({...m,[d.id]:null}));runAll(exitCmds(d,ses),false);return;}
  if(pager){
   const r=pagerAction(pager,e.key,e.ctrlKey,e.metaKey,ses,e.altKey,Boolean(window.getSelection()?.toString()));
   if(r.kind==='ignore')return;
   e.preventDefault();e.stopPropagation();
   if(r.add)add(r.add.replace(/^\n/,'')+'\n');
   else if(r.kind==='quit'){add(' --More-- (output truncated)\n');if(e.ctrlKey&&e.key.toLowerCase()==='u')setLine('');}
   setPagers(m=>({...m,[d.id]:r.pager}));
   window.setTimeout(()=>focusDockInput(),0);
   return;
  }
  if(e.key==='?'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&supportsInlineQuestionHelp(d,ses,line)){
   e.preventDefault();e.stopPropagation();
   const qRaw=line+'?';
   const r=runLiveCli(board,d.id,ses,qRaw,rt) as CliResult&{noMore?:boolean};
   const pg=paginate(helpBanner(d,ses,qRaw,board)+r.output,r.session,r.noMore);
   add(`${pr} ${qRaw}\n${pg.shown}${pg.shown&&!pg.shown.endsWith('\n')?'\n':''}`);
   setPagers(m=>({...m,[d.id]:pg.pager}));
   window.setTimeout(()=>focusDockInput(),0);
   return;
  }
  if(e.ctrlKey&&!e.metaKey&&!e.altKey&&(e.key==='c'||e.key==='C')){
   const inpEl=e.currentTarget;
   if(window.getSelection()?.toString()||(inpEl.selectionStart!==null&&inpEl.selectionEnd!==null&&inpEl.selectionStart!==inpEl.selectionEnd))return;
   e.preventDefault();tabSt.current=null;hIdx.current=-1;
   if(ses.setup||ses.confirm||ses.pending){sessions.current.set(d.id,{...ses,setup:undefined,confirm:undefined,pending:undefined});add('^C\n');setLine('');force(x=>x+1);return;}
   const ex=exitCmds(d,ses);
   if(!line&&ex.length>0&&!['junos','panos','iosxr'].includes(flavorOf(d))){runAll(ex,false);return;}
   add(`${pr} ${isSecret?'':line}^C\n`);setLine('');return;
  }
  {const inpEl=e.currentTarget;const sc=editLineShortcut(line,inpEl.selectionStart??line.length,inpEl.selectionEnd??line.length,e.key,e.ctrlKey,e.metaKey,e.altKey);
   if(sc){e.preventDefault();e.stopPropagation();if(sc.kind==='clear'){setLogs(l=>({...l,[d.id]:''}));return;}setLineAndCaret(inpEl,sc.cursor,()=>setLine(sc.cmd));tabSt.current=null;return;}}
  if(e.key==='Enter'){e.preventDefault();e.stopPropagation();runAll([line],true);setLine('');return;}
  if((e.key==='z'||e.key==='Z')&&e.ctrlKey&&!e.metaKey){e.preventDefault();runAll(exitCmds(d,ses),false);return;}
  if((e.key==='Tab'&&!tabSt.current||e.key==='ArrowRight'&&(e.currentTarget as HTMLInputElement).selectionStart===line.length)&&gh){e.preventDefault();setLine(line+gh);return;}
  if(e.key==='Tab'){e.preventDefault();const r=tabStep(d,ses,line,board,tabSt.current);tabSt.current=r.state;setLine(r.cmd);if(r.list)add(`${pr} ${r.state?.base??line}\n${r.list.join("  ")}\n`);}
  else if(e.key==='ArrowUp'&&hist.current.length){e.preventDefault();if(hIdx.current<0)draftBeforeHist.current=line;hIdx.current=Math.min(hist.current.length-1,hIdx.current+1);setLine(hist.current[hIdx.current]);}
  else if(e.key==='ArrowDown'){e.preventDefault();const n=hIdx.current-1;if(n>=-1){hIdx.current=n;setLine(n>=0?hist.current[n]:draftBeforeHist.current);}}
 };
 return <div className="dock-console">
  <CliLog
   className="dc-log"
   label={`${d.name} console output`}
   text={curLog.replace(/\n$/,'')}
   direct={{
    prompt:pr,
    cmd:line,
    ghostText:activeSrc==='direct'?gh:'',
    pager,
    secret:isSecret,
    ariaLabel:`${d.name} direct CLI input`,
    inputRef:directInp,
    onFocus:()=>markDockTarget('direct'),
    onChange:onDockChange,
    onKeyDown:onDockKeyDown,
    onPaste:onDockPaste,
    onMoreClick:advanceDockPager,
   }}
  />
  <ModeCrumbs d={d} s={curSes} onExit={ls=>runAll(ls,false)}/>
  <div className="dc-form" role="group" aria-label={`${d.name} console command`}><span className="dc-prompt">{pager?'--More--':pr}</span>
   <span className="cli-input-wrap"><GhostText cmd={line} ghostText={activeSrc==='bar'?gh:''}/><input ref={inp} type={isSecret?'password':'text'} aria-label={`${d.name} console input`} value={line} autoComplete="off" spellCheck={false} placeholder={pager?'Space: next page · Enter: next line · q: quit':'Type a command — or click in the CLI above (? for help · Tab completes)'}
    onFocus={()=>markDockTarget('bar')}
    onChange={e=>onDockChange(e.target.value)}
    onPaste={onDockPaste}
    onKeyDown={onDockKeyDown}/></span>
   <button type="button" className="cli-explain-btn" title="Explain this command in plain English" onClick={()=>{const target=line.trim()||hist.current[0]||'';if(target)add(`# ${target}\n# ${explainCommand(d,target).replace(/\n/g,'\n# ')}\n`);focusDockInput();}}>Explain</button>
   <button type="button" onClick={()=>{if(pager&&!line.trim()){advanceDockPager();focusDockInput();return;}runAll([line],true);setLine('');}}>Execute</button></div>
  {(()=>{let nx:{cmd:string;why:string}[]=[];try{nx=nextCommands(board,d.id,curSes);}catch{nx=[];}return nx.length>0&&<div className="cli-next" role="group" aria-label="Suggested next commands"><span>Next:</span>{nx.map(n=><button key={n.cmd} type="button" title={n.why} onClick={()=>{if(pager)setPagers(m=>({...m,[d.id]:null}));setLine(n.cmd.replace(/…$/,''));focusDockInput();}}>{n.cmd}</button>)}</div>;})()}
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
