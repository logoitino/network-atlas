import {hasFacilityPanel} from './dc/devicePower';
import {consoleSource} from './service';
/** CLI header: a cabled console names its terminal server / laptop (service plane). */
const consoleHead=(b:Board,d:Device)=>{const c=consoleSource(b,d);return c?`Connected via console from ${c.via} to ${d.name}`:`Connected to ${d.name}`;};
import type {NetRuntime,SimEvent} from './net/types';
import {useEffect,useMemo,useRef,useState} from 'react';
import {at,carrier,medium,ports,type Board,type Device} from './board';
import {deviceOnline,hasDualPsu,portOptic,psuPair,transceivers,type OpticKind} from './hardware';
import {autocompleteCli,cliName,cliPrompt,consoleBanner,consoleStartCli,initialCli,runLiveCli,explainCommand,nextCommands,completions,highlightCli,type Completion,type CliSession} from './manage';
import {poeBudget} from './portTelemetry';
import {portProfile,type Hop} from './switching';
import {deviceModelLabel} from './references';

export type HoverAnchor={id:string;x:number;y:number;topEdge:number;bottomEdge:number};

export function HoverTools({
 board,
 anchor,
 stageWidth,
 toolsOpen,
 linkSource,
 onKeep,
 onLeave,
 onDismiss,
 onManage,
 onChassis,
 onDisassemble,
 onRotate,
 onQuickLink,
 onStackAdd,
 onTogglePower,
 onDelete,
}:{
 board:Board;
 anchor:HoverAnchor;
 stageWidth:number;
 toolsOpen:boolean;
 linkSource:string;
 onKeep:()=>void;
 onLeave:()=>void;
 onDismiss:()=>void;
 onManage:(id:string)=>void;
 onChassis:(id:string)=>void;
 onDisassemble:(id:string)=>void;
 onRotate:(id:string)=>void;
 onQuickLink:(id:string)=>void;
 onStackAdd:(id:string)=>void;
 onTogglePower:(id:string)=>void;
 onDelete:(id:string)=>void;
}){
 const d=at(board,anchor.id);
 if(!d)return null;
 const online=deviceOnline(d);
 const attached=board.cables.filter(c=>c.a.device===d.id||c.b.device===d.id);
 const upCount=attached.filter(c=>carrier(board,c)).length;
 const placeBelow=anchor.topEdge<128;
 const top=placeBelow?anchor.bottomEdge+8:anchor.topEdge-8;
 const rightReserve=toolsOpen&&stageWidth>=920?376:12;
 const left=Math.max(10,Math.min(Math.max(10,stageWidth-rightReserve-370),anchor.x-182));
 const linkingOther=Boolean(linkSource&&linkSource!==d.id);
 const linkingSelf=linkSource===d.id;

 return <div
  className={placeBelow?'hover-palette below':'hover-palette above'}
  role="toolbar"
  aria-label={`Quick tools for ${d.name}`}
  style={{left:`${left}px`,top:`${top}px`}}
  onPointerEnter={onKeep}
  onPointerMove={onKeep}
  onPointerLeave={onLeave}
  onPointerDown={e=>e.stopPropagation()}
 >
  <div className="hover-palette-head">
   <div>
    <strong>{d.name}</strong>
    <small className="hover-sub">{deviceModelLabel(d)}</small>
   </div>
   <div className="hover-head-right">
    <span className={online?'hover-pill up':'hover-pill off'}>
     {d.kind==='patch'?'Passive':online?'Online':'Off'} · {upCount}/{ports(d).length} up
    </span>
    <button className="hover-close" aria-label="Close quick tools" onClick={onDismiss}>×</button>
   </div>
  </div>
  <div className="hover-palette-actions scroll-menu">
   {d.kind!=='patch'&&d.kind!=='power'&&!hasFacilityPanel(d)&&<button onClick={()=>onManage(d.id)}>Live manage</button>}
   <button onClick={()=>onChassis(d.id)}>3D view</button>
   <button onClick={()=>onDisassemble(d.id)}>Disassemble</button>
   <button aria-pressed={linkingSelf} onClick={()=>onQuickLink(d.id)}>{linkingOther?'Link here':linkingSelf?'Cancel link':'Quick link'}</button>
   <button onClick={()=>onRotate(d.id)}>Turn 45°</button>
   <button onClick={()=>onStackAdd(d.id)}>Stack +1</button>
   {d.kind!=='patch'&&<button onClick={()=>onTogglePower(d.id)}>{d.power?'Power off':'Power on'}</button>}
   <button className="danger-btn" onClick={()=>onDelete(d.id)}>Delete</button>
  </div>
 </div>;
}

const OPTIC_ORDER:OpticKind[]=['SR','LR','DAC','empty'];

export function LiveManageDrawer({
 board,
 device,
 onSelectDevice,
 onUpdateBoard,
 onTraceResult,
 onOpenChassis,
 onDeleteDevice,
 onClose,
 queued,
 rt,
 onEvents,
}:{
 queued?:{id:number;lines:string[]}|null;
 rt?:NetRuntime;
 onEvents?:(events:SimEvent[],line:string)=>void;
 board:Board;
 device:Device;
 onSelectDevice:(id:string)=>void;
 onUpdateBoard:(next:Board,msg:string,keepPath?:boolean)=>void;
 onTraceResult:(links:string[],hops:Hop[],msg:string)=>void;
 onOpenChassis:()=>void;
 onDeleteDevice:(id:string)=>void;
 onClose:()=>void;
}){
 const [session,setSession]=useState<CliSession>(()=>consoleStartCli(device));
 const [cmd,setCmd]=useState('');
 const [sugOpen,setSugOpen]=useState(false),[sugIdx,setSugIdx]=useState(0);
 const sugs=useMemo<Completion[]>(()=>{if(!sugOpen||!cmd)return [];try{return completions(device,session,cmd,board).filter(c=>c.word!=='<cr>');}catch{return [];}},[sugOpen,cmd,device,session,board]);
 const acceptSug=(c?:Completion)=>{if(!c)return;setCmd(cur=>{const lead=/\s$/.test(cur)?cur:cur.replace(/\S+$/,'');return lead+c.insert+(/^</.test(c.insert)?'':' ');});setSugIdx(0);inRef.current?.focus();};
 const [history,setHistory]=useState<string[]>([]);
 const [histIdx,setHistIdx]=useState(-1);
 const [activePort,setActivePort]=useState<string>(ports(device)[0]||'Cu1');
 const [log,setLog]=useState(()=>`${consoleHead(board,device)} (${deviceModelLabel(device)}). Type ? or click a telemetry chip.`+(consoleBanner(device)?`\n\n${consoleBanner(device)}`:''));
 const outRef=useRef<HTMLPreElement>(null),inRef=useRef<HTMLInputElement>(null);
 /* console playback (boot after `reload`): lines appear over sim time; any key or Skip finishes it */
 const play=useRef<{rest:string[];timer?:number}|null>(null);const [booting,setBooting]=useState(false);
 const finishPlay=()=>{const p=play.current;if(!p)return;if(p.timer)window.clearTimeout(p.timer);if(p.rest.length)setLog(prev=>(prev+'\n'+p.rest.join('\n')).slice(-18000));play.current=null;setBooting(false);window.setTimeout(()=>inRef.current?.focus(),0);};
 const startPlay=(lines:string[],ms:number)=>{play.current={rest:[...lines]};setBooting(true);const tick=()=>{const p=play.current;if(!p)return;const n=Math.max(1,Math.ceil(p.rest.length/40));const chunk=p.rest.splice(0,n);setLog(prev=>(prev+'\n'+chunk.join('\n')).slice(-18000));if(!p.rest.length){finishPlay();return;}p.timer=window.setTimeout(tick,ms*n);};play.current.timer=window.setTimeout(tick,ms);};
 useEffect(()=>()=>{if(play.current?.timer)window.clearTimeout(play.current.timer);},[]);

 useEffect(()=>{
  setSession(consoleStartCli(device));
  setActivePort(ports(device)[0]||'Cu1');
  setLog(`${consoleHead(board,device)} (${deviceModelLabel(device)}). Type ? for live commands.`+(consoleBanner(device)?`\n\n${consoleBanner(device)}`:''));
 },[device.id]);

 useEffect(()=>{if(outRef.current)outRef.current.scrollTop=outRef.current.scrollHeight;},[log]);
 // Like a console session with logging on: new syslog lines appear as the network changes.
 const seenLogs=useRef<{dev:string;last:string}>({dev:'',last:''});
 useEffect(()=>{const l=rt?.logs?.(board,device.id)??[];const seen=seenLogs.current,last=l[l.length-1]??'';
  if(seen.dev===device.id&&last&&last!==seen.last){const i=seen.last?l.lastIndexOf(seen.last):-1;const fresh=l.slice(i+1).filter(x=>!/SYS-5-CONFIG_I/.test(x));if(fresh.length)setLog(prev=>(prev+'\n'+fresh.join('\n')).slice(-18000));}
  seenLogs.current={dev:device.id,last};},[board,device.id]);
 // Suggested commands from the live guide run here, one after another, exactly as if typed.
 const lastQueued=useRef(0);
 useEffect(()=>{
  if(!queued||queued.id===lastQueued.current)return;lastQueued.current=queued.id;
  // Batches run from privileged EXEC (an implicit `enable`), like pasting after logging in.
  let b=board,sess=initialCli,out='',trace:ReturnType<typeof runLiveCli>['trace'];
  for(const line of queued.lines){const pr=cliPrompt(device,sess),res=runLiveCli(b,device.id,sess,line,rt);if(res.events?.length)onEvents?.(res.events,line);out+=`\n\n${pr} ${line}\n${res.output}`;b=res.board;sess=res.session;if(res.trace)trace=res.trace;}
  setSession(sess);setLog(prev=>(prev+out).slice(-18000));setHistory(h=>[...queued.lines.slice().reverse(),...h].slice(0,25));
  if(b!==board){const key=queued.lines.filter(l=>!/^(configure terminal|conf t|end|exit|enable|write memory)$/i.test(l.trim())&&!l.startsWith(' '));const ifs=key.filter(l=>/^interface /i.test(l)).map(l=>l.replace(/^interface\s+/i,'').replace(/GigabitEthernet/,'Gi').replace(/TenGigabitEthernet/,'Te'));const what=ifs.length?`${ifs.length>3?`${ifs.slice(0,3).join(', ')} +${ifs.length-3}`:ifs.join(', ')}: ${queued.lines.filter(l=>l.startsWith(' ')).map(l=>l.trim()).filter((v,i,a)=>a.indexOf(v)===i).slice(0,2).join('; ')}`:key.slice(0,2).join('; ');onUpdateBoard(b,`${device.name}: ${what||`${queued.lines.length} commands`}`,Boolean(trace));}
  if(trace)onTraceResult(trace.links,trace.hops,trace.message);
 },[queued?.id]);

 function exec(raw:string,baseSession=session){
  if(!raw.trim())return;
  const prompt=cliPrompt(device,baseSession);
  const secret=baseSession.confirm==='password'||baseSession.confirm==='conpass'||(baseSession.pending as {stage?:string}|undefined)?.stage==='pass'; /* passwords are not echoed on a console */
  const res=runLiveCli(board,device.id,baseSession,raw,rt);
  if(res.events?.length)onEvents?.(res.events,raw);
  setSession(res.session);
  const st=(res as {stream?:{lines:string[];ms:number}}).stream;
  const shown=secret?'':raw;
  if(st){setLog(prev=>(prev+`\n\n${prompt} ${shown}`).slice(-18000));startPlay(st.lines,st.ms);}
  else setLog(prev=>(prev+`\n\n${prompt} ${shown}\n${res.output}`).slice(-18000));
  if(!secret)setHistory(h=>[raw,...h.filter(x=>x!==raw)].slice(0,25));
  setHistIdx(-1);
  setCmd('');
  if(res.board!==board)onUpdateBoard(res.board,`Live CLI on ${device.name}: ${raw}`,Boolean(res.trace));
  if(res.trace)onTraceResult(res.trace.links,res.trace.hops,res.trace.message);
 }

 const online=deviceOnline(device);
 const [p1,p2]=psuPair(device);
 const peers=board.devices.filter(x=>x.id!==device.id&&x.kind!=='patch');
 const selectedPortValid=ports(device).includes(activePort)?activePort:ports(device)[0];
 const selectedPortCable=board.cables.find(c=>xPortMatch(c,device.id,selectedPortValid));
 const selectedPortUp=selectedPortCable?carrier(board,selectedPortCable):false;

 return <section className="live-drawer" aria-label="Live device management">
  <header className="live-drawer-head">
   <div className="live-drawer-title">
    <span className="tag">LIVE MANAGEMENT</span>
    <select aria-label="Managed device" value={device.id} onChange={e=>onSelectDevice(e.target.value)}>
     {board.devices.filter(x=>x.kind!=='patch').map(x=><option key={x.id} value={x.id}>{x.name} · {deviceModelLabel(x)}</option>)}
    </select>
    <span className={online?'hover-pill up':'hover-pill off'}>{online?'Online':'Offline'}</span>
    {hasDualPsu(device.kind)&&<span className="hover-pill">PSU {Number(p1)+Number(p2)}/2</span>}
   </div>
   <div className="live-drawer-btns">
    <button onClick={onOpenChassis}>3D &amp; Teardown</button>
    <button className="danger-btn" onClick={()=>onDeleteDevice(device.id)}>Delete device</button>
    <button onClick={onClose}>Close live console</button>
   </div>
  </header>

  <div className="live-port-strip scroll-menu" role="group" aria-label="Live port telemetry matrix">
   {ports(device).map(p=>{
    const c=board.cables.find(x=>xPortMatch(x,device.id,p));
    const up=c?carrier(board,c):false;
    const disabled=device.disabled.includes(p);
    const prof=device.kind==='switch'?portProfile(device,p):null;
    const cls=disabled?'port-chip admin-off':c?(up?'port-chip link-up':'port-chip link-down'):'port-chip idle';
    return <button key={p} className={cls+(selectedPortValid===p?' selected-chip':'')} onClick={()=>setActivePort(p)}>
     <strong>{cliName(device,p)}</strong>
     <small>{disabled?'shut':c?(up?'up':'down'):'free'} · {prof?(prof.mode==='trunk'?'trunk':`v${prof.vlan}`):`v${device.vlan}`}{medium(p)==='fiber'?` · ${portOptic(device,p)}`:''}</small>
    </button>;
   })}
   {selectedPortValid&&<div className="port-inline-ops">
    <button onClick={()=>{
     const off=device.disabled.includes(selectedPortValid);
     const disabled=off?device.disabled.filter(x=>x!==selectedPortValid):[...device.disabled,selectedPortValid];
     onUpdateBoard({...board,devices:board.devices.map(x=>x.id===device.id?{...x,disabled}:x)},`${device.name} ${cliName(device,selectedPortValid)} ${off?'enabled':'shut down'} live.`);
    }}>{device.disabled.includes(selectedPortValid)?`No shut ${cliName(device,selectedPortValid)}`:`Shut ${cliName(device,selectedPortValid)}`}</button>
    {medium(selectedPortValid)==='fiber'&&<button onClick={()=>{
     const cur=portOptic(device,selectedPortValid);
     const nextOp=OPTIC_ORDER[(OPTIC_ORDER.indexOf(cur)+1)%OPTIC_ORDER.length];
     onUpdateBoard({...board,devices:board.devices.map(x=>x.id===device.id?{...x,optics:{...device.optics,[selectedPortValid]:nextOp}}:x)},`${device.name} ${cliName(device,selectedPortValid)} optic → ${transceivers[nextOp].short}.`);
    }}>Cycle optic ({portOptic(device,selectedPortValid)})</button>}
    <span className="fine">{selectedPortCable?(selectedPortUp?'Carrier up':'Carrier down'):'Uncabled'}</span>
   </div>}
  </div>

  <div className="live-cli-chips scroll-menu" role="group" aria-label="Quick diagnostic commands">
   <button onClick={()=>exec('show interfaces status',initialCli)}>Interfaces</button>
   {selectedPortValid&&<button onClick={()=>exec(`show interfaces ${cliName(device,selectedPortValid)}`,initialCli)}>{cliName(device,selectedPortValid)} detail</button>}
   {selectedPortValid&&medium(selectedPortValid)==='fiber'&&<button onClick={()=>exec(`show interfaces ${cliName(device,selectedPortValid)} transceiver detail`,initialCli)}>{cliName(device,selectedPortValid)} DOM</button>}
   {poeBudget(device)&&<button onClick={()=>exec('show power inline',initialCli)}>PoE</button>}
   {device.kind==='switch'&&<button onClick={()=>exec('show mac address-table',initialCli)}>MAC table</button>}
   <button onClick={()=>exec('show interfaces transceiver',initialCli)}>Optics DOM</button>
   <button onClick={()=>exec('show lldp neighbors',initialCli)}>LLDP Neighbors</button>
   <button onClick={()=>exec('show vlan brief',initialCli)}>VLANs</button>
   <button onClick={()=>exec('show environment',initialCli)}>Power &amp; Temp</button>
   {vendorOf(device)==='ios'&&device.kind==='switch'&&<button onClick={()=>exec('show stack',initialCli)}>Stack</button>}
   {peers[0]&&<button onClick={()=>exec(`ping ${peers[0].name}`,initialCli)}>Ping {peers[0].name}</button>}
  </div>

  <pre ref={outRef} className="live-cli-log" role="log" aria-label="Live console output">{log.split('\n').map((ln,i)=><span key={i} className="hl-line">{(()=>{try{return highlightCli(ln,vendorOf(device)).map((sg,k)=><span key={k} className={`hl-${sg.cls}`}>{sg.text}</span>);}catch{return ln;}})()}{'\n'}</span>)}</pre>
  <form className="live-cli-form" onSubmit={e=>{e.preventDefault();setSugOpen(false);exec(cmd);}}>
   {sugOpen&&cmd.length>0&&sugs.length>0&&<ul className="cli-sugs" role="listbox" aria-label="Command suggestions">{sugs.slice(0,8).map((c,i)=><li key={c.word+i} role="option" aria-selected={i===sugIdx} className={i===sugIdx?'on':''} onMouseDown={ev=>{ev.preventDefault();acceptSug(c);}}><b className={`k-${c.kind}`}>{c.word}</b><span>{c.help}</span></li>)}<li className="cli-sugs-foot">↑↓ choose · Tab accept · Esc close</li></ul>}
   {booting&&<button type="button" className="cli-skip" onClick={finishPlay} title="Show the rest of the boot output now">Booting… skip ⏭</button>}
   <label htmlFor="live-cli-input">{booting?'':cliPrompt(device,session)}</label>
   <input
    ref={inRef}
    id="live-cli-input"
    value={cmd}
    onChange={e=>{setCmd(e.target.value);setSugOpen(true);setSugIdx(0);}}
    onBlur={()=>window.setTimeout(()=>setSugOpen(false),150)}
    onKeyDown={e=>{
     if(play.current){e.preventDefault();finishPlay();return;}
     const open=sugOpen&&sugs.length>0&&cmd.length>0;
     if(open&&(e.key==='ArrowDown'||e.key==='ArrowUp')){e.preventDefault();setSugIdx(i=>(i+(e.key==='ArrowDown'?1:-1)+sugs.length)%sugs.length);return;}
     if(e.key==='Tab'&&open){e.preventDefault();acceptSug(sugs[sugIdx]);return;}
     if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();setSugOpen(false);return;}
     if(e.key==='Tab'){e.preventDefault();setCmd(c=>autocompleteCli(device,session,c));}
     else if(e.key==='ArrowUp'&&history.length){e.preventDefault();const n=Math.min(history.length-1,histIdx+1);setHistIdx(n);setCmd(history[n]);}
     else if(e.key==='ArrowDown'){e.preventDefault();const n=histIdx-1;setHistIdx(n);setCmd(n>=0?history[n]:'');}
     else if(e.key==='Escape'){e.stopPropagation();onClose();}
    }}
    autoComplete="off"
    spellCheck={false}
    placeholder="Type a command (? for help)" title={`? for help · Tab completes · conf t · int ${cliName(device,ports(device)[0]||'Cu1')} · sh ip int br · ping <ip>`}
   />
   <button type="button" className="cli-explain-btn" title="Explain this command in plain English" onClick={()=>{const line=cmd.trim()||history[0]||'';if(line)setLog(prev=>(prev+`\n\n# ${line}\n# ${explainCommand(device,line).replace(/\n/g,'\n# ')}`).slice(-18000));}}>Explain</button>
   <button type="submit">Execute</button>
  </form>
  {(()=>{let nx:{cmd:string;why:string}[]=[];try{nx=nextCommands(board,device.id,session);}catch{nx=[];}return nx.length>0&&<div className="cli-next" role="group" aria-label="Suggested next commands"><span>Next:</span>{nx.map(n=><button key={n.cmd} title={n.why} onClick={()=>{setCmd(n.cmd.replace(/…$/,''));inRef.current?.focus();}}>{n.cmd}</button>)}</div>;})()}
 </section>;
}

function xPortMatch(c:{a:{device:string;port:string};b:{device:string;port:string}},devId:string,port:string){
 return (c.a.device===devId&&c.a.port===port)||(c.b.device===devId&&c.b.port===port);
}

function vendorOf(d:Device):'ios'|'junos'|'nxos'|'fboss'{const k=`${d.modelKey??''} ${d.reference??''}`.toLowerCase();return /ex4|qfx|junos|srx|mx\d/.test(k)?'junos':/nexus|n9k|n3k|93180/.test(k)?'nxos':/wedge|minipack|backpack|fboss/.test(k)?'fboss':'ios';}
