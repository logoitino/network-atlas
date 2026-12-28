import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {boardGeneration,readDesktopApp,readHostPrompt,writeDesktopApp,writeHostPrompt} from './surfaceState.ts';
import {emitCommand} from './commandBus.ts';
import type {Board,Device} from '../board.ts';
import type {NetConfig,NetRuntime,SimEvent} from '../net/types.ts';
import {okIp,okMask} from './ConfigTab.tsx';
import {WebBrowser} from './WebBrowser.tsx';
import './wifi-app.css';
import {mailAccount,setMailAccount,sendMail,receiveMail,inboxOf,deleteMail,type MailAccount} from '../net/mailClient.ts';
import {hostOs,hostPrompt,hasWifiNic,wifiScan,wifiConnect,wifiForget,wifiStatus} from '../hostShell.ts';
import {takeFocus} from './cliDock.ts';
import {CliLog,paginate,pagerAction,supportsInlineQuestionHelp,editLineShortcut,setLineAndCaret,splitPaste,type Pager} from './cliKit.tsx';
import {abortHostPending} from './runtime.ts';
import {exitToExec as exitCmds} from '../cli/guidance.ts';
import type {CliSession} from '../manage.ts';

export type DesktopApp='ip'|'wifi'|'cmd'|'web'|'mail';
let pendingApp:{device:string;app:DesktopApp}|null=null;
/** Open a host's Desktop on one app (the tab may not be mounted yet: it picks the request up when it mounts). */
export function openDesktopApp(device:string,app:DesktopApp){pendingApp={device,app};writeDesktopApp(device,app,boardGeneration());if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('atlas:desktop-app',{detail:{device,app}}));}
/** Notify an open Desktop Command Prompt / Terminal that external code (`Type it in the shell`) updated its prompt log. */
export function syncHostPromptUI(device:string){if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('atlas:host-prompt',{detail:{device}}));}
/** Packet Tracer-style Desktop tab for end devices: IP Configuration, Wi-Fi (wireless clients), Command Prompt / Terminal, Web Browser. */
export function DesktopTab({board,device,rt,onNet,onBoard,run,onEvents}:{board:Board;device:Device;rt?:NetRuntime;onNet:(net:NetConfig,msg:string)=>void;onBoard:(b:Board,msg:string)=>void;run?:(line:string)=>{board:Board;output:string;events?:SimEvent[];prompt?:string;pagerSession?:CliSession;remoteDev?:Device;execDevId?:string;noMore?:boolean};onEvents?:(e:SimEvent[],label:string,meta?:import('./SimPanel.tsx').AppMeta)=>void}){
 const [app,setApp]=useState<DesktopApp>(()=>{const w=pendingApp;pendingApp=null;return w&&w.device===device.id?w.app:(readDesktopApp(device.id)??'ip');}); /* v41 QA: "Open terminal" lands on the Terminal / Command Prompt */
 const appOwner=useRef(device.id);
 useEffect(()=>{if(appOwner.current!==device.id){appOwner.current=device.id;const w=pendingApp;if(w&&w.device===device.id){pendingApp=null;setApp(w.app);}else setApp(readDesktopApp(device.id)??'ip');}else if(pendingApp&&pendingApp.device===device.id){setApp(pendingApp.app);pendingApp=null;}
  const f=(e:Event)=>{const d=(e as CustomEvent<{device:string;app:DesktopApp}>).detail;if(d?.device===device.id){setApp(d.app);pendingApp=null;}};window.addEventListener('atlas:desktop-app',f);return()=>window.removeEventListener('atlas:desktop-app',f);},[device.id]);
 const gen=useRef(boardGeneration()).current;
 useLayoutEffect(()=>{if(appOwner.current===device.id)writeDesktopApp(device.id,app,gen);},[device.id,app,gen]);
 const wifi=hasWifiNic(device),os=hostOs(device),linux=os!=='windows',appl=os==='appliance';
 return <section className="desktop-tab" aria-label="Desktop">
  <div className="desk-apps" role="tablist">
   <button role="tab" aria-selected={app==='ip'} onClick={()=>setApp('ip')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H4zM9 20h6M12 16v4" fill="none" stroke="currentColor" strokeWidth="1.7"/></svg>IP Configuration</button>
   {wifi&&<button role="tab" aria-selected={app==='wifi'} onClick={()=>setApp('wifi')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19h.01M8.5 15.5a5 5 0 0 1 7 0M5 12a10 10 0 0 1 14 0M2 8.5a15 15 0 0 1 20 0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>Wi-Fi</button>}
   <button role="tab" aria-selected={app==='cmd'} onClick={()=>setApp('cmd')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4zM7 10l3 2-3 2M12 15h5" fill="none" stroke="currentColor" strokeWidth="1.7"/></svg>{appl?'Device Shell':linux?'Terminal':'Command Prompt'}</button>
   {!appl&&<button role="tab" aria-selected={app==='web'} onClick={()=>setApp('web')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" fill="none" stroke="currentColor" strokeWidth="1.7"/></svg>Web Browser</button>}
   {os==='windows'&&<button role="tab" aria-selected={app==='mail'} onClick={()=>setApp('mail')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18v12H3zM3 7l9 6 9-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/></svg>Email</button>}
  </div>
  {app==='mail'&&os==='windows'?<EmailApp board={board} device={device} rt={rt} onBoard={onBoard} onEvents={onEvents}/>:app==='wifi'&&wifi?<WifiApp board={board} device={device} rt={rt} onBoard={onBoard} onEvents={onEvents}/>:app==='web'&&!appl&&rt?<WebBrowser board={board} device={device} rt={rt} onEvents={onEvents}/>:app==='ip'?<IpConfig board={board} device={device} rt={rt} onNet={onNet} onBoard={onBoard} onEvents={onEvents}/>:<Prompt key={device.id} device={device} run={run} onBoard={onBoard} onEvents={onEvents} linux={linux}/>}
 </section>;
}

/** Wi-Fi app: scan the SSIDs in range, connect with a passphrase (then DHCP), or forget the network — exactly how a laptop joins. */
function WifiApp({board,device,rt,onBoard,onEvents}:{board:Board;device:Device;rt?:NetRuntime;onBoard:(b:Board,msg:string)=>void;onEvents?:(e:SimEvent[],label:string,meta?:import('./SimPanel.tsx').AppMeta)=>void}){
 const nets=wifiScan(board,device),[pick,setPick]=useState(''),[psk,setPsk]=useState(''),[eapUser,setEapUser]=useState(''),[msg,setMsg]=useState('');
 const cur=device.net?.wifi,joined=nets.some(n=>n.inUse),hasCred=Boolean(cur&&(cur.psk||(cur as {user?:string}).user));
 const secLabel=(s:string)=>s==='open'?'Open':s==='wpa3-enterprise'?'Secured (WPA3-Enterprise · 802.1X)':s==='wpa2-enterprise'?'Secured (WPA2-Enterprise · 802.1X)':s==='wpa3'?'Secured (WPA3)':'Secured (WPA2)';
 const connect=(ssid:string,sec:string)=>{if(!rt){setMsg('Simulator not ready.');return;}const ent=sec.endsWith('-enterprise'),open=sec==='open';const r=wifiConnect(board,rt,device,ssid,open||ent?undefined:psk,ent?eapUser:undefined,ent?psk:undefined);setMsg(r.message);if(r.ok){onBoard(r.board,`${device.name} joined Wi-Fi ${ssid}.`);if(r.events?.length)onEvents?.(r.events,`DHCP ${device.name}`);setPick('');setPsk('');setEapUser('');}};
 return <div className="wifi-app">
  <h4>Wi-Fi</h4>
  <p className="fine" aria-live="polite">{joined?wifiStatus(board,device):cur&&!hasCred?`Not connected — pick ${cur.ssid} and enter its credentials.`:cur?wifiStatus(board,device):'Not connected.'}</p>
  {cur&&hasCred&&<button onClick={()=>{onBoard(wifiForget(board,device),`${device.name} forgot Wi-Fi ${cur.ssid}.`);setMsg(`Forgot ${cur.ssid}.`);}}>Forget {cur.ssid}</button>}
  <ul className="wifi-list" aria-label="Networks in range">
   {nets.length?nets.map(n=><li key={n.ssid} className={n.inUse?'in-use':''}>
    <button className="wifi-net" aria-expanded={pick===n.ssid} onClick={()=>{setPick(pick===n.ssid?'':n.ssid);setMsg('');}}>
     <span className="wifi-bars" aria-label={`Signal ${n.signal}%`}>{n.signal>75?'▂▄▆█':n.signal>50?'▂▄▆':n.signal>25?'▂▄':'▂'}</span>
     <strong>{n.ssid}</strong><small>{n.inUse?'Connected · ':''}{secLabel(n.security)}</small></button>
    {pick===n.ssid&&!n.inUse&&<div className="wifi-join" role="group" aria-label={`Join ${n.ssid}`}>
     {n.security.endsWith('-enterprise')&&<label className="cfg-field"><span>802.1X Username</span><input type="text" value={eapUser} autoFocus onChange={e=>setEapUser(e.target.value)} aria-label={`802.1X username for ${n.ssid}`}/></label>}
     {n.security!=='open'&&<label className="cfg-field"><span>{n.security.endsWith('-enterprise')?'802.1X Password':'Network security key'}</span><input type="password" value={psk} autoFocus={!n.security.endsWith('-enterprise')} onChange={e=>setPsk(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();connect(n.ssid,n.security);}}} aria-label={`Passphrase for ${n.ssid}`}/></label>}
     <button type="button" className="primary" onClick={()=>connect(n.ssid,n.security)}>Connect</button></div>}
   </li>):<li className="fine">No networks in range — no powered access point is broadcasting an SSID yet.</li>}
  </ul>
  {msg&&<p className="fine" role="status">{msg}</p>}
 </div>;
}

/** Email app (like Packet Tracer's): account settings → Compose/Send (SMTP) and Receive (POP3) with an inbox and the server's real replies. */
function EmailApp({board,device,rt,onBoard,onEvents}:{board:Board;device:Device;rt?:NetRuntime;onBoard:(b:Board,msg:string)=>void;onEvents?:(e:SimEvent[],label:string)=>void}){
 const acct=mailAccount(device);
 const [view,setView]=useState<'inbox'|'compose'|'settings'>(acct?'inbox':'settings'),[msg,setMsg]=useState(''),[inbox,setInbox]=useState(()=>inboxOf(device.id)),[open,setOpen]=useState(-1);
 const [f,setF]=useState<MailAccount>(acct??{name:'',address:'',user:'',password:'',smtp:'',pop3:''}),[c,setC]=useState({to:'',subject:'',body:''});
 useEffect(()=>{setInbox(inboxOf(device.id));setOpen(-1);setMsg('');setF(mailAccount(device)??{name:'',address:'',user:'',password:'',smtp:'',pop3:''});},[device.id]);
 const save=()=>{const r=setMailAccount(board,device.id,f);if(r.problem){setMsg(r.problem);return;}onBoard(r.board!,`${device.name}: mail account ${f.address}.`);setMsg('Saved.');setView('inbox');};
 const send=()=>{if(!rt)return;const r=sendMail(board,rt,device.id,c);setMsg(r.message);if(r.events.length)onEvents?.(r.events,`SMTP ${device.name}`);if(r.ok){setC({to:'',subject:'',body:''});setView('inbox');}};
 const recv=()=>{if(!rt)return;const r=receiveMail(board,rt,device.id);setInbox(r.inbox);setMsg(r.ok?(r.fresh?`${r.fresh} new message${r.fresh===1?'':'s'}.`:'No new messages.'):r.message);if(r.events.length)onEvents?.(r.events,`POP3 ${device.name}`);};
 const fld=(k:keyof MailAccount,label:string,type='text')=><label key={k} className="cfg-field"><span>{label}</span><input type={type} value={f[k]??''} onChange={e=>setF({...f,[k]:e.target.value})} aria-label={label}/></label>;
 return <div className="mail-app">
  <div className="mail-bar"><button aria-pressed={view==='inbox'} onClick={()=>setView('inbox')} disabled={!acct}>Inbox</button><button aria-pressed={view==='compose'} onClick={()=>setView('compose')} disabled={!acct}>Compose</button><button onClick={recv} disabled={!acct}>Receive</button><button aria-pressed={view==='settings'} onClick={()=>setView('settings')}>Settings</button></div>
  {view==='settings'&&<div className="mail-form" role="group" aria-label="Mail account settings"><h4>Mail account</h4>
   {fld('name','Your name')}{fld('address','Email address')}<p className="fine">Incoming (POP3) and outgoing (SMTP) servers: an IP address or a DNS name.</p>{fld('pop3','Incoming mail server (POP3)')}{fld('smtp','Outgoing mail server (SMTP)')}{fld('user','User name')}{fld('password','Password','password')}
   <button type="button" className="primary" onClick={save}>Save</button></div>}
  {view==='compose'&&<div className="mail-form" role="group" aria-label="New email message"><h4>New message</h4>
   <label className="cfg-field"><span>To</span><input value={c.to} onChange={e=>setC({...c,to:e.target.value})} aria-label="To"/></label>
   <label className="cfg-field"><span>Subject</span><input value={c.subject} onChange={e=>setC({...c,subject:e.target.value})} aria-label="Subject"/></label>
   <textarea value={c.body} rows={5} onChange={e=>setC({...c,body:e.target.value})} aria-label="Message"/><button type="button" className="primary" onClick={send}>Send</button></div>}
  {view==='inbox'&&<ul className="mail-list" aria-label="Inbox">{inbox.length?[...inbox].reverse().map((m,ri)=>{const i=inbox.length-1-ri;return <li key={i}><button className="mail-row" aria-expanded={open===i} onClick={()=>setOpen(open===i?-1:i)}><strong>{m.subject||'(no subject)'}</strong><small>{m.from}</small></button>
   {open===i&&<div className="mail-body"><small>From {m.from} · To {m.to}</small><pre>{m.body}</pre><button onClick={()=>{setInbox(deleteMail(device.id,i));setOpen(-1);}}>Delete</button></div>}</li>;}):<li className="fine">Inbox is empty — press Receive to download new mail.</li>}</ul>}
  {msg&&<p className="fine" role="status">{msg}</p>}
 </div>;
}

function IpConfig({board,device,rt,onNet,onBoard,onEvents}:{board:Board;device:Device;rt?:NetRuntime;onNet:(n:NetConfig,msg:string)=>void;onBoard:(b:Board,msg:string)=>void;onEvents?:(e:SimEvent[],label:string,meta?:import('./SimPanel.tsx').AppMeta)=>void}){
 const net=device.net??{},h=net.host??{mode:'static' as const};
 const [f,setF]=useState({ip:h.ip??'',mask:h.mask??'',gateway:h.gateway??'',dns:h.dns??''}),[msg,setMsg]=useState('');
 useEffect(()=>{setF({ip:h.ip??'',mask:h.mask??'',gateway:h.gateway??'',dns:h.dns??''});setMsg('');},[device.id,h.ip,h.mask,h.gateway,h.dns,h.mode]);
 const live=rt?.hostAddress(board,device.id);
 const save=()=>{
  for(const [k,v] of Object.entries(f))if(v&&!(k==='mask'?okMask(v):okIp(v)))return setMsg(`${k==='ip'?'IPv4 address':k==='mask'?'Subnet mask':k==='gateway'?'Default gateway':'DNS server'} is not valid.`);
  if(f.ip&&!f.mask)return setMsg('Enter a subnet mask (e.g. 255.255.255.0).');
  onNet({...net,host:{mode:'static',ip:f.ip||undefined,mask:f.mask||undefined,gateway:f.gateway||undefined,dns:f.dns||undefined},lease:undefined},`${device.name}: static IP ${f.ip||'cleared'}${f.mask?` / ${f.mask}`:''}${f.gateway?`, gateway ${f.gateway}`:''}.`);setMsg('Saved.');
 };
 const dhcp=()=>{
  const n={...net,host:{...h,mode:'dhcp' as const}};onNet(n,`${device.name}: DHCP enabled.`);
  if(!rt){setMsg('DHCP request sent.');return;}
  const b2={...board,devices:board.devices.map(v=>v.id===device.id?{...v,net:n}:v)};
  const r=rt.dhcpRenew(b2,device.id);onBoard(r.board,r.result.ok?`${device.name} got a DHCP lease.`:`${device.name}: DHCP request failed.`);onEvents?.(r.result.events,`DHCP ${device.name}`,{src:device.id,dst:'DHCP server',app:'DHCP',ok:r.result.ok,summary:r.result.ok?'lease acquired':'no DHCP offer'});
  setMsg(r.result.ok?'DHCP request successful.':'DHCP request failed. (APIPA is being used)');
 };
 return <div className="ipcfg">
  <h4>IP Configuration</h4>
  <div className="ipcfg-mode" role="radiogroup" aria-label="Addressing">
   <label><input type="radio" name={`m-${device.id}`} checked={h.mode==='dhcp'} onChange={dhcp}/> DHCP</label>
   <label><input type="radio" name={`m-${device.id}`} checked={h.mode!=='dhcp'} onChange={()=>onNet({...net,host:{...h,mode:'static'},lease:undefined},`${device.name}: static addressing.`)}/> Static</label>
   {h.mode==='dhcp'&&<button onClick={dhcp}>Renew</button>}
  </div>
  {(['ip','mask','gateway','dns'] as const).map(k=><label key={k} className="cfg-field"><span>{k==='ip'?'IPv4 Address':k==='mask'?'Subnet Mask':k==='gateway'?'Default Gateway':'DNS Server'}</span>
   <input value={h.mode==='dhcp'?(k==='ip'?live?.ip:k==='mask'?live?.mask:k==='gateway'?live?.gateway:live?.dns)??'':f[k]} disabled={h.mode==='dhcp'} placeholder={k==='mask'?'255.255.255.0':k==='ip'?'10.0.10.11':''} onChange={e=>setF({...f,[k]:e.target.value})} onBlur={()=>h.mode!=='dhcp'&&save()} onKeyDown={e=>{if(e.key==='Enter')save();}} aria-label={k==='ip'?'IPv4 Address':k==='mask'?'Subnet Mask':k==='gateway'?'Default Gateway':'DNS Server'}/></label>)}
  <p className="fine" aria-live="polite">{msg||(h.mode==='dhcp'?(live?.ip?'Leased from DHCP.':'Waiting for a DHCP server…'):'Tab out or press Enter to apply.')}</p>
 </div>;
}

let promptN=0;
/** `dock`: the same prompt at the bottom of the screen. Two can be open on one computer (Desktop tab and bottom panel): they share one session. */
export function Prompt({device,run,onBoard,onEvents,linux,dock}:{dock?:{focusKey:number;onUsed:()=>void};device:Device;run?:(line:string)=>{board:Board;output:string;events?:SimEvent[];prompt?:string;pagerSession?:CliSession;remoteDev?:Device;execDevId?:string;noMore?:boolean};onBoard:(b:Board,msg:string)=>void;onEvents?:(e:SimEvent[],label:string,meta?:import('./SimPanel.tsx').AppMeta)=>void;linux:boolean}){
 const ps0=linux?hostPrompt(device)+(hostPrompt(device).endsWith(' ')?'':' '):'C:\\>';
 const saved=useRef(readHostPrompt(device.id));
 const [remotePs,setRemotePs]=useState<string|null>(()=>saved.current?.remotePs??null),ps=remotePs??ps0;
 const appl=hostOs(device)==='appliance';
 const [log,setLog]=useState(()=>saved.current?.log??(appl?`Embedded Appliance Shell (${device.name}) — type 'show ip' or 'help'\n`:linux?`Last login: lab console\n`:`Network Atlas PC Command Line 1.0\n`)),[cmd,setCmd]=useState(()=>(dock?saved.current?.dockCmd:saved.current?.cmd)??''),[hist,setHist]=useState<string[]>(()=>saved.current?.hist??[]),[hi,setHi]=useState(-1);
 const [pager,setPager]=useState<Pager|null>(()=>saved.current?.pager??null),pgSes=useRef<CliSession|undefined>(saved.current?.pgSes),remoteDev=useRef<Device|undefined>(saved.current?.remoteDev),draftBeforeHist=useRef('');
 const barRef=useRef<HTMLInputElement>(null),directRef=useRef<HTMLInputElement>(null),activeTarget=useRef<'direct'|'bar'>('bar');
 const focusTermInput=()=>{const el=activeTarget.current==='direct'?(directRef.current??barRef.current):(barRef.current??directRef.current);if(el&&document.activeElement!==el)el.focus({preventScroll:true});};
 const inDock=Boolean(dock),atPassword=useRef(false);
 const gen=useRef(boardGeneration()).current;
 useLayoutEffect(()=>{const o=readHostPrompt(device.id),secret=(s?:string|null)=>/^password:?$/i.test((s??'').trim()),gone=secret(o?.remotePs)&&!secret(remotePs); /* the login ended here: a password half typed in the other, closed prompt goes with it */
  writeHostPrompt(device.id,{log,cmd:inDock?(gone?'':o?.cmd??''):cmd,dockCmd:inDock?cmd:gone?'':o?.dockCmd,hist,remotePs,pager,pgSes:pgSes.current,remoteDev:remoteDev.current},gen);},[device.id,log,cmd,hist,remotePs,pager,gen,inDock]);
 const [me]=useState(()=>++promptN);
 /* One session, however many prompts show it: output, prompt, --More-- page and login travel to the other one on every change (a command,
    a page, Ctrl+C). The half-typed line does not: it belongs to the prompt it was typed in. */
 const seen=useRef({log,hist,remotePs,pager});
 useEffect(()=>{const f=(e:Event)=>{const dt=(e as CustomEvent<{device:string;from?:number}>).detail;if(dt?.device!==device.id||dt.from===me)return;const s=readHostPrompt(device.id);if(!s)return;
   pgSes.current=s.pgSes;remoteDev.current=s.remoteDev;seen.current={log:s.log,hist:s.hist,remotePs:s.remotePs,pager:s.pager??null};setLog(s.log);setHist(s.hist);setRemotePs(s.remotePs);setPager(s.pager??null);if(dt.from===undefined)setCmd(s.cmd);else if(atPassword.current)setCmd('');/* a half-typed password never turns into a visible line */};
  window.addEventListener('atlas:host-prompt',f);return()=>window.removeEventListener('atlas:host-prompt',f);},[device.id,me]);
 useEffect(()=>{const o=seen.current;if(o.log===log&&o.hist===hist&&o.remotePs===remotePs&&o.pager===pager)return;seen.current={log,hist,remotePs,pager};window.dispatchEvent(new CustomEvent('atlas:host-prompt',{detail:{device:device.id,from:me}}));},[log,hist,remotePs,pager,device.id,me]);
 const focusKey=dock?.focusKey??0;
 useEffect(()=>{if(dock&&takeFocus(focusKey))window.setTimeout(()=>focusTermInput(),0);},[focusKey]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{if(dock&&hist.length)dock.onUsed();},[hist.length]); // eslint-disable-line react-hooks/exhaustive-deps
 const isSecret=/^(Password|password):?$/.test(ps.trim());atPassword.current=isSecret;
 const isLoginPrompt=isSecret||/^Username:?$/i.test(ps.trim());
 const execLine=(rawLine:string,paged=true,keepCmd=false)=>{
  const line=rawLine.trim();const prevRemote=remoteDev.current;if(!keepCmd){setCmd('');setHi(-1);draftBeforeHist.current='';}
  if(!line&&!isLoginPrompt&&ps.trim()!==''){setLog(l=>l+ps+'\n');window.setTimeout(()=>focusTermInput(),0);return;}
  if(!isSecret&&!keepCmd&&line)setHist(h=>[line,...h.filter(x=>x!==line)].slice(0,30));
  if((line==='cls'||line==='clear')&&!remotePs){setLog('');setPager(null);window.setTimeout(()=>focusTermInput(),0);return;}
  const r=run?run(rawLine):{board:undefined as unknown as Board,output:'Command prompt is starting…'};
  if(!isLoginPrompt&&line)emitCommand(r.execDevId??(prevRemote??r.remoteDev)?.id??device.id,line,r.output);
  pgSes.current=r.pagerSession;remoteDev.current=r.remoteDev;
  const masked=isSecret||ps.trim()===''?'':rawLine;
  let shownOut=r.output;
  if(paged&&r.pagerSession){const pg=paginate(r.output,r.pagerSession,r.noMore);shownOut=pg.shown;setPager(pg.pager);}else setPager(null);
  setLog(l=>(l+ps+masked+'\n'+shownOut+(shownOut&&!shownOut.endsWith('\n')?'\n':'' )).slice(-20000));
  {const np=r.prompt;setRemotePs(np===undefined||np===ps0.trim()||np===ps0?null:np===''?'Password: ':np.endsWith(' ')?np:np+' ');}
  if(r.board)onBoard(r.board,`${device.name}: ${line}`);if(r.events?.length)onEvents?.(r.events,`${device.name}: ${line}`);
  window.setTimeout(()=>focusTermInput(),0);
 };
 const advancePager=()=>{if(!pager)return;const r=pagerAction(pager,' ',false,false,pgSes.current);if(r.add)setLog(l=>(l+r.add.replace(/^\n/,'')+'\n').slice(-20000));setPager(r.pager);};
 const onTermKeyDown=(e:React.KeyboardEvent<HTMLInputElement>)=>{
  if((e.key==='z'||e.key==='Z')&&e.ctrlKey&&!e.metaKey&&pgSes.current&&remoteDev.current){
   e.preventDefault();if(pager)setPager(null);for(const l of exitCmds(remoteDev.current,pgSes.current))execLine(l,false);return;
  }
  if(pager){
   const r=pagerAction(pager,e.key,e.ctrlKey,e.metaKey,pgSes.current,e.altKey,Boolean(window.getSelection()?.toString()));
   if(r.kind==='ignore')return;
   e.preventDefault();e.stopPropagation();
   if(r.add)setLog(l=>(l+r.add.replace(/^\n/,'')+'\n').slice(-20000));
   else if(r.kind==='quit'){setLog(l=>(l+' --More-- (output truncated)\n').slice(-20000));if(e.ctrlKey&&e.key.toLowerCase()==='u')setCmd('');}
   setPager(r.pager);
   window.setTimeout(()=>focusTermInput(),0);
   return;
  }
  if(e.key==='?'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&pgSes.current&&remoteDev.current&&supportsInlineQuestionHelp(remoteDev.current,pgSes.current,cmd)){
   e.preventDefault();e.stopPropagation();execLine(cmd+'?',true,true);return;
  }
  if(e.ctrlKey&&!e.metaKey&&!e.altKey&&(e.key==='c'||e.key==='C')){
   const inpEl=e.currentTarget;
   if(window.getSelection()?.toString()||(inpEl.selectionStart!==null&&inpEl.selectionEnd!==null&&inpEl.selectionStart!==inpEl.selectionEnd))return;
   e.preventDefault();
   const aborted=abortHostPending(device.id);
   setLog(l=>l+ps+(isSecret?'':cmd)+'^C\n');
   if(aborted&&!pgSes.current)setRemotePs(null);
   setCmd('');setHi(-1);return;
  }
  {const inpEl=e.currentTarget;const sc=editLineShortcut(cmd,inpEl.selectionStart??cmd.length,inpEl.selectionEnd??cmd.length,e.key,e.ctrlKey,e.metaKey,e.altKey);
   if(sc){e.preventDefault();e.stopPropagation();if(sc.kind==='clear'){setLog('');return;}setLineAndCaret(inpEl,sc.cursor,()=>setCmd(sc.cmd));return;}}
  if(e.key==='Enter'){e.preventDefault();e.stopPropagation();execLine(cmd,true);}
  else if(e.key==='ArrowUp'&&hist.length){e.preventDefault();if(hi<0)draftBeforeHist.current=cmd;const n=Math.min(hist.length-1,hi+1);setHi(n);setCmd(hist[n]);}
  else if(e.key==='ArrowDown'){e.preventDefault();const n=hi-1;if(n>=-1){setHi(n);setCmd(n>=0?hist[n]:draftBeforeHist.current);}}
  else if(e.key==='Escape')e.stopPropagation();
 };
 const onTermPaste=(e:React.ClipboardEvent<HTMLInputElement>)=>{const sp=splitPaste(cmd,e.clipboardData.getData('text'));if(!sp)return;e.preventDefault();for(const l of sp.lines)execLine(l,false);setCmd(sp.rest);};
 return <div className={`term${linux?' linux':''}`}>
  <CliLog
   className="term-log"
   label="Command output"
   text={log.replace(/\n$/,'')}
   direct={{
    prompt:ps,
    cmd,
    pager,
    secret:isSecret,
    ariaLabel:linux?'Inline shell prompt':'Inline command-line prompt',
    inputRef:directRef,
    onFocus:()=>{activeTarget.current='direct';},
    onChange:v=>{if(pager)setPager(null);setCmd(v);},
    onKeyDown:onTermKeyDown,
    onPaste:onTermPaste,
    onMoreClick:advancePager,
   }}
  />
  <div className="term-row" role="group" aria-label={linux?'Terminal command':'Command prompt'}><label htmlFor={`term-${dock?'dock-':''}${device.id}`}>{pager?'--More--':ps}</label><input ref={barRef} id={`term-${dock?'dock-':''}${device.id}`} value={cmd} autoComplete="off" spellCheck={false} type={isSecret?'password':'text'} aria-label={linux?'Terminal input':'Command prompt input'} onFocus={()=>{activeTarget.current='bar';}} onChange={e=>{if(pager)setPager(null);setCmd(e.target.value);}} onPaste={onTermPaste} onKeyDown={onTermKeyDown} placeholder={pager?'Space: next page · Enter: next line · q: quit':appl?'show ip · ip address dhcp · ping 10.0.10.1 …':linux?'ip addr · ping -c 3 10.0.10.1 · traceroute …':'ipconfig · ping 10.0.10.1 · tracert …'}/><button type="button" className="term-run" onClick={()=>{if(pager&&!cmd.trim()){advancePager();focusTermInput();return;}execLine(cmd,true);}}>Run</button></div>
 </div>;
}
