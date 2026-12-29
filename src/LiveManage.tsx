import {labEnableSecret,commandsFor} from './cli/intents.ts';
import {emitCommand} from './ui/commandBus.ts';
import {deviceIp} from './cli/remote.ts';
import {hasFacilityPanel} from './dc/devicePower.ts';
import {consoleSource} from './service.ts';
/** CLI header: a cabled console names its terminal server / laptop (service plane). */
const consoleHead=(b:Board,d:Device)=>{const c=consoleSource(b,d);return c?`Connected via console from ${c.via} to ${d.name}`:`Connected to ${d.name}`;};
import type {NetRuntime,SimEvent} from './net/types.ts';
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {boardGeneration,readCliState,writeCliState} from './ui/surfaceState.ts';
import {at,carrier,medium,ports,type Board,type Device} from './board.ts';
import {deviceOnline,hasDualPsu,portOptic,psuPair,transceivers,type OpticKind} from './hardware.ts';
import {activeCliDeviceId,cliName,cliPrompt,consoleBanner,consoleStartCli,initialCli,runLiveCli,explainCommand,nextCommands,completions,highlightCli,type Completion,type CliSession,type CliResult} from './manage.ts';
import {poeBudget} from './portTelemetry.ts';
import {portProfile,type Hop} from './switching.ts';
import {deviceModelLabel} from './references.ts';
import {appendLog,splitPaste,paginate,pagerAction,supportsInlineQuestionHelp,editLineShortcut,setLineAndCaret,tabStep,CliLog,quickCommands,type Pager,type TabState} from './ui/cliKit.tsx';
import {ghostFor,GhostText,ModeCrumbs,helpBanner} from './ui/cliGuide.tsx';
import {exitToExec as exitCmds} from './cli/guidance.ts';
import {flavorOf} from './cli/common.ts';
import {takeFocus} from './ui/cliDock.ts';
import {clonePeers,cloneConfigScript,tweakChecklist,checkClonePaste} from './ui/configClone.ts';

export type PastePreset={nonce:number;deviceId:string;sourceId?:string;script?:string;targetRef?:Device};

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
 onQueueConsumed,
 rt,
 onEvents,
 dock,
 onBottom,
 pastePreset,
 onPastePresetConsumed,
}:{
 /** v77: drawn as the CLI tab of the bottom panel: device tabs on the left, one tool strip at a time, the terminal gets the rest */
 dock?:{bar:ReactNode;/** bumped when the CLI was opened on purpose: only then does it take the keyboard */focusKey:number;onSide:()=>void;onUsed:()=>void};
 /** in the side panel: move the CLI back to the bottom */onBottom?:()=>void;
 /** v78: pre-fill Paste config (e.g. "Load & tweak from CORE-1" in a Real-world build) */
 pastePreset?:PastePreset|null;
 onPastePresetConsumed?:(nonce:number)=>void;
 queued?:{id:number;deviceId?:string;lines:string[]}|null;
 onQueueConsumed?:(id:number)=>void;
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
 const defaultLog=()=>`${consoleHead(board,device)} (${deviceModelLabel(device)}). Type ? for help.`+(consoleBanner(device)?`\n\n${consoleBanner(device)}`:'');
 const initSaved=useRef(readCliState(device.id));
 const [session,setSession]=useState<CliSession>(()=>initSaved.current?.session??consoleStartCli(device));
 const [cmd,setCmd]=useState(()=>initSaved.current?.draft??'');
 const [sugOpen,setSugOpen]=useState(false),[sugIdx,setSugIdx]=useState(0);
 const sugs=useMemo<Completion[]>(()=>{if(!sugOpen||!cmd)return [];try{return completions(device,session,cmd,board).filter(c=>c.word!=='<cr>');}catch{return [];}},[sugOpen,cmd,device,session,board]);
 /* a completion's insert is the whole line with only the last token replaced (assist.ts) — never prepend the lead again */
 const directRef=useRef<HTMLInputElement>(null);
 const activeTarget=useRef<'direct'|'bar'>('bar'),[activeSrc,setActiveSrc]=useState<'direct'|'bar'>('bar');
 const markTarget=(src:'direct'|'bar')=>{activeTarget.current=src;setActiveSrc(src);};
 const focusCliInput=()=>{const el=activeTarget.current==='direct'?(directRef.current??inRef.current):(inRef.current??directRef.current);if(el&&document.activeElement!==el)el.focus({preventScroll:true});};
 /** after a command: back to the prompt, unless the learner has already gone to the map or another panel */
 const backToInput=()=>{const a=document.activeElement;if(inDockPanel&&a&&a!==document.body&&!a.closest('.bottom-dock'))return;focusCliInput();};
 const acceptSug=(c?:Completion)=>{if(!c||!c.word)return;setCmd(c.insert.replace(/ {2,}$/,' '));setSugIdx(0);focusCliInput();};
 const [pager,setPager]=useState<Pager|null>(null),tabSt=useRef<TabState>(null),[pasteOpen,setPasteOpen]=useState(false),[pasteText,setPasteText]=useState('');
 const [cloneSrcId,setCloneSrcId]=useState(''),[cloneTargetRef,setCloneTargetRef]=useState<Device|undefined>(),[tweaksOpen,setTweaksOpen]=useState(false);
 const [history,setHistory]=useState<string[]>(()=>initSaved.current?.history??[]);
 const [histIdx,setHistIdx]=useState(-1),draftBeforeHist=useRef('');
 const [activePort,setActivePort]=useState<string>(()=>initSaved.current?.activePort??(ports(device)[0]||'Cu1'));
 const [log,setLog]=useState(()=>initSaved.current?.log??defaultLog());
 const outRef=useRef<HTMLPreElement>(null),inRef=useRef<HTMLInputElement>(null);
 /* console playback (boot after `reload`): lines appear over sim time; any key or Skip finishes it */
 const play=useRef<{rest:string[];timer?:number}|null>(null);const [booting,setBooting]=useState(false);
 const cancelPlay=()=>{const p=play.current;if(p?.timer)window.clearTimeout(p.timer);play.current=null;setBooting(false);};
 const finishPlay=()=>{const p=play.current;if(!p)return;if(p.timer)window.clearTimeout(p.timer);if(p.rest.length)setLog(prev=>appendLog(prev,'\n'+p.rest.join('\n')));play.current=null;setBooting(false);window.setTimeout(()=>focusCliInput(),0);};
 const startPlay=(lines:string[],ms:number)=>{cancelPlay();play.current={rest:[...lines]};setBooting(true);const tick=()=>{const p=play.current;if(!p)return;const n=Math.max(1,Math.ceil(p.rest.length/40));const chunk=p.rest.splice(0,n);setLog(prev=>appendLog(prev,'\n'+chunk.join('\n')));if(!p.rest.length){finishPlay();return;}p.timer=window.setTimeout(tick,ms*n);};play.current.timer=window.setTimeout(tick,ms);};
 useEffect(()=>()=>{cancelPlay();},[]);

 const gen=useRef(boardGeneration()).current;
 const ownerId=useRef(device.id);
 useEffect(()=>{
  if(ownerId.current===device.id)return;
  cancelPlay();
  ownerId.current=device.id;
  const saved=readCliState(device.id);
  setSession(saved?.session??consoleStartCli(device));
  setActivePort(saved?.activePort??(ports(device)[0]||'Cu1'));
  setLog(saved?.log??defaultLog());
  setHistory(saved?.history??[]);
  setCmd(saved?.draft??'');
  setHistIdx(-1);
  setPager(null);
  setCloneSrcId('');
  setCloneTargetRef(undefined);
  setTweaksOpen(false);
 },[device.id]);
 useLayoutEffect(()=>{
  if(ownerId.current!==device.id)return;
  writeCliState(device.id,{session,log,history,draft:cmd,activePort},gen);
 },[device.id,session,log,history,cmd,activePort,gen]);

 /* scrolling: CliLog sticks to the newest output unless the user scrolled up */
 /** leaving --More-- without paging to the end: the transcript keeps a marker that the output was cut */
 const quitPager=()=>{setPager(null);setLog(prev=>appendLog(prev,'\n --More-- (output truncated)'));};
 const inDockPanel=Boolean(dock),focusKey=dock?.focusKey??0;
 useEffect(()=>{if(inDockPanel)return;const h=window.setTimeout(()=>inRef.current?.focus({preventScroll:true}),0);return()=>window.clearTimeout(h);},[device.id,inDockPanel]); /* keyboard focus in the command box when the console opens */
 /* at the bottom a click on the map only shows the device: Delete, P and the arrow keys still belong to the map until the learner clicks in the CLI, presses Enter or opens it with a CLI button */
 const shownDev=useRef(device.id);
 useEffect(()=>{const moved=shownDev.current!==device.id;shownDev.current=device.id;if(!inDockPanel)return;if(takeFocus(focusKey))window.setTimeout(()=>focusCliInput(),0);
  else if(moved){const a=document.activeElement;if(a===inRef.current||a===directRef.current)(a as HTMLElement).blur();} /* the map showed another device: what is typed next must not land in its CLI by surprise */},[focusKey,inDockPanel,device.id]); // eslint-disable-line react-hooks/exhaustive-deps
 const [strip,setStripRaw]=useState<CliStrip>(readStrip),setStrip=(s:CliStrip)=>{setStripRaw(s);try{localStorage.setItem('atlas.cli.strip',s);}catch{/* private mode */}};
 // Like a console session with logging on: new syslog lines appear as the network changes.
 const seenLogs=useRef<{dev:string;last:string}>({dev:'',last:''});
 /* v48 re-check: reading the device's log builds an engine context (~0.4 s on a 2000-device world) — do it once the edit has
    painted (idle, at most 400 ms later) instead of inside the commit */
 useEffect(()=>{let done=false;const go=()=>{if(done)return;done=true;const l=rt?.logs?.(board,device.id)??[];const seen=seenLogs.current,last=l[l.length-1]??'';
  if(seen.dev===device.id&&last&&last!==seen.last){const i=seen.last?l.lastIndexOf(seen.last):-1;const fresh=l.slice(i+1).filter(x=>!/SYS-5-CONFIG_I/.test(x));if(fresh.length)setLog(prev=>{
   /* one message per state change: a line the command already printed (no shutdown → %LINK-3-UPDOWN) is not echoed again from the log */
   const tail=String(prev).slice(-6000);const msgOf=(x:string)=>{const k=x.indexOf('%');return k>=0?x.slice(k):x;};const nw=fresh.filter(x=>!tail.includes(msgOf(x)));return nw.length?appendLog(prev,'\n'+nw.join('\n')):prev;});}
  seenLogs.current={dev:device.id,last};};
  const w=window as Window&{requestIdleCallback?:(f:()=>void,o?:{timeout:number})=>number;cancelIdleCallback?:(h:number)=>void};
  if(board.devices.length<300){go();return;}const ric=typeof w.requestIdleCallback==="function"&&typeof w.cancelIdleCallback==="function";const h=ric?w.requestIdleCallback!(go,{timeout:400}):window.setTimeout(go,50);
  return ()=>{if(ric)w.cancelIdleCallback!(h);else window.clearTimeout(h);};},[board,device.id]); // eslint-disable-line react-hooks/exhaustive-deps
 // Suggested commands from the live guide run here, one after another, exactly as if typed.
 const lastQueued=useRef(0);
 useEffect(()=>{
  if(!queued||queued.id===lastQueued.current)return;
  if(queued.deviceId&&queued.deviceId!==device.id)return;
  lastQueued.current=queued.id;onQueueConsumed?.(queued.id);
  // Batches run from privileged EXEC (an implicit `enable`), like pasting after logging in.
  const first0=queued.lines[0]?.trim().toLowerCase();
  let b=board,sess=first0==='system support diagnostic-cli'||(first0==='enable'&&queued.lines.length===1)?consoleStartCli(device):initialCli,out='',trace:ReturnType<typeof runLiveCli>['trace'];
  for(const line of queued.lines){const trimmed=line.trim().toLowerCase();if(trimmed==='enable'&&sess.mode!=='user')continue;if(trimmed==='system support diagnostic-cli'&&sess.ftd==='diag')continue;
   const curDev=b.devices.find(x=>x.id===device.id)??device,execId=activeCliDeviceId(device.id,sess),pr=cliPrompt(curDev,sess),res=runLiveCli(b,device.id,sess,line,rt);if(res.events?.length)onEvents?.(res.events,line);emitCommand(execId,line,res.output);out+=`\n\n${pr} ${line}\n${res.output}`;b=res.board;sess=res.session;if(res.trace)trace=res.trace;
   /* v41 P1-7: `enable` on a device with an enable secret prompts Password: — the lab knows the secret and supplies it, visibly */
   if((sess as {confirm?:string}).confirm==='password'){const sec=labEnableSecret(b.devices.find(x=>x.id===device.id)??device);if(sec){const r2=runLiveCli(b,device.id,sess,sec,rt);out+=`${'*'.repeat(Math.min(8,sec.length))}   (enable secret supplied from the lab)${r2.output?`\n${r2.output}`:''}`;b=r2.board;sess=r2.session;}}}
  setSession(sess);setLog(prev=>appendLog(prev,out));setHistory(h=>[...queued.lines.slice().reverse(),...h].slice(0,25));
  if(b!==board){const key=queued.lines.filter(l=>!/^(configure terminal|conf t|end|exit|enable|write memory)$/i.test(l.trim())&&!l.startsWith(' '));const ifs=key.filter(l=>/^interface /i.test(l)).map(l=>l.replace(/^interface\s+/i,'').replace(/GigabitEthernet/,'Gi').replace(/TenGigabitEthernet/,'Te'));const what=ifs.length?`${ifs.length>3?`${ifs.slice(0,3).join(', ')} +${ifs.length-3}`:ifs.join(', ')}: ${queued.lines.filter(l=>l.startsWith(' ')).map(l=>l.trim()).filter((v,i,a)=>a.indexOf(v)===i).slice(0,2).join('; ')}`:key.slice(0,2).join('; ');onUpdateBoard(b,`${device.name}: ${what||`${queued.lines.length} commands`}`,Boolean(trace));}
  if(trace)onTraceResult(trace.links,trace.hops,trace.message);
 },[queued?.id]);

 /** several lines at once (a paste or the paste area): each runs in the session the previous one left, with its own echo and output;
     an error doesn't stop the rest — like pasting into a terminal */
 function execLines(lines:string[]){dock?.onUsed();let b=board,sess=session,out='',errs=0,trace:ReturnType<typeof runLiveCli>['trace'];const hist:string[]=[];
  for(const line of lines){const trimmed=line.trim().toLowerCase();if(trimmed==='enable'&&sess.mode!=='user')continue;if(trimmed==='system support diagnostic-cli'&&sess.ftd==='diag')continue;
   const curDev=b.devices.find(x=>x.id===device.id)??device,execId=activeCliDeviceId(device.id,sess),pr=cliPrompt(curDev,sess); /* a pasted `hostname` changes the next prompt */const secret=sess.confirm==='password'||sess.confirm==='conpass'||(sess.pending as {stage?:string}|undefined)?.stage==='pass';const res=runLiveCli(b,device.id,sess,line,rt);if(res.events?.length)onEvents?.(res.events,line);
   const st=(res as {stream?:{lines:string[]}}).stream;const body=st?st.lines.join('\n'):res.output;
   if(!secret&&line.trim())emitCommand(execId,line,body);
   if(/% ?(Invalid|Incomplete|Unknown|Ambiguous)|syntax error|Unknown command|^Error:/im.test(body))errs++;
   out+=`\n${pr} ${secret?'':line}${body?`\n${body}`:''}`;b=res.board;sess=res.session;if(res.trace)trace=res.trace;if(!secret&&line.trim())hist.unshift(line);
   if((sess as {confirm?:string}).confirm==='password'){const sec=labEnableSecret(b.devices.find(x=>x.id===device.id)??device);if(sec){const r2=runLiveCli(b,device.id,sess,sec,rt);out+=`${'*'.repeat(Math.min(8,sec.length))}   (enable secret supplied from the lab)${r2.output?`\n${r2.output}`:''}`;b=r2.board;sess=r2.session;}}}
  setSession(sess);setPager(null);setLog(prev=>appendLog(prev,'\n'+out));setHistory(h=>[...hist,...h].slice(0,50));setHistIdx(-1);tabSt.current=null;
  if(b!==board)onUpdateBoard(b,`Live CLI on ${device.name}: pasted ${lines.length} line${lines.length===1?'':'s'}${errs?` (${errs} with errors)`:''}`,Boolean(trace));if(trace)onTraceResult(trace.links,trace.hops,trace.message);
  window.setTimeout(backToInput,0);}
 const secret=session.confirm==='password'||session.confirm==='conpass'||(session.pending as {stage?:string}|undefined)?.stage==='pass';
 const ghostTxt=useMemo(()=>pager||booting||secret?'':ghostFor(device,session,cmd,board),[device,session,cmd,board,pager,booting,secret]);
 function exec(raw:string,baseSession=session){dock?.onUsed();
  if(!raw.trim()&&!baseSession.confirm&&!baseSession.setup&&!baseSession.pending){setLog(prev=>appendLog(prev,`\n${cliPrompt(device,baseSession)}`));window.setTimeout(()=>focusCliInput(),0);return;} /* Enter on an empty line: a fresh prompt; at a [confirm]/[default] prompt it answers it */
  const prompt=cliPrompt(device,baseSession);tabSt.current=null;
  const isSecret=baseSession.confirm==='password'||baseSession.confirm==='conpass'||(baseSession.pending as {stage?:string}|undefined)?.stage==='pass'; /* passwords are not echoed on a console */
  const execId=activeCliDeviceId(device.id,baseSession);
  const res=runLiveCli(board,device.id,baseSession,raw,rt) as CliResult&{noMore?:boolean};
  const st0=(res as {stream?:{lines:string[];ms:number}}).stream;
  if(!isSecret&&raw.trim())emitCommand(execId,raw,st0?st0.lines.join('\n'):res.output);
  if(res.events?.length)onEvents?.(res.events,raw);
  setSession(res.session);
  const st=(res as {stream?:{lines:string[];ms:number}}).stream;
  const shown=isSecret?'':raw;
  if(st){setLog(prev=>appendLog(prev,`\n\n${prompt} ${shown}`));startPlay(st.lines,st.ms);}
  else{if(/^\s*% ?(Invalid|Incomplete|Ambiguous|Unknown|Unrecognized)|^\s*(syntax error|unknown command|error:)/im.test(res.output))window.dispatchEvent(new Event('atlas:cli-error')); /* v46: the Mission Guide's stuck detection */
   const pg=paginate(helpBanner(device,baseSession,raw,board)+res.output,res.session,res.noMore);setLog(prev=>appendLog(prev,`\n\n${prompt} ${shown}${pg.shown?`\n${pg.shown}`:''}`));setPager(pg.pager);} // --More-- paging (terminal length / | no-more)
  if(!isSecret&&raw.trim())setHistory(h=>[raw,...h.filter(x=>x!==raw)].slice(0,25));
  setHistIdx(-1);draftBeforeHist.current='';
  setCmd('');
  if(res.board!==board)onUpdateBoard(res.board,`Live CLI on ${device.name}: ${raw}`,Boolean(res.trace));
  if(res.trace)onTraceResult(res.trace.links,res.trace.hops,res.trace.message);
  window.setTimeout(backToInput,0); // stay in the active CLI input (direct terminal or bottom prompt) after every command
 }
 const handleInputChange=(val:string)=>{if(pager)quitPager();setCmd(val);setSugOpen(true);setSugIdx(0);tabSt.current=null;};
 const handlePaste=(e:React.ClipboardEvent<HTMLInputElement>)=>{const sp=splitPaste(cmd,e.clipboardData.getData('text'));if(!sp)return;e.preventDefault();setSugOpen(false);execLines(sp.lines);setCmd(sp.rest);};
 const advancePagerPage=()=>{if(!pager)return;const r=pagerAction(pager,' ',false,false,session);if(r.add)setLog(prev=>appendLog(prev,r.add));setPager(r.pager);};
 const handleKeyDown=(e:React.KeyboardEvent<HTMLInputElement>)=>{
  if(play.current){if(['Shift','Control','Alt','Meta','CapsLock'].includes(e.key))return;e.preventDefault();finishPlay();return;}
  if((e.key==='z'||e.key==='Z')&&e.ctrlKey&&!e.metaKey){e.preventDefault();if(pager)setPager(null);execLines(exitCmds(device,session));return;} // v46: Ctrl+Z → back to exec (quitting --More-- too), every vendor
  if(pager){
   const r=pagerAction(pager,e.key,e.ctrlKey,e.metaKey,session,e.altKey,Boolean(window.getSelection()?.toString()));
   if(r.kind==='ignore')return;
   e.preventDefault();e.stopPropagation();
   if(r.add)setLog(prev=>appendLog(prev,r.add));
   else if(r.kind==='quit'){setLog(prev=>appendLog(prev,'\n --More-- (output truncated)'));if(e.ctrlKey&&e.key.toLowerCase()==='u')setCmd('');}
   setPager(r.pager);
   window.setTimeout(()=>focusCliInput(),0);
   return;
  }
  // Real-life `?` inline context help: prints matching options immediately while keeping `cmd` on the prompt line
  if(e.key==='?'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&supportsInlineQuestionHelp(device,session,cmd)){
   e.preventDefault();e.stopPropagation();setSugOpen(false);
   const qRaw=cmd+'?';
   const res=runLiveCli(board,device.id,session,qRaw,rt) as CliResult&{noMore?:boolean};
   const pr=cliPrompt(device,session);
   const pg=paginate(helpBanner(device,session,qRaw,board)+res.output,res.session,res.noMore);
   setLog(prev=>appendLog(prev,`\n\n${pr} ${qRaw}${pg.shown?`\n${pg.shown}`:''}`));
   setPager(pg.pager);
   window.setTimeout(()=>focusCliInput(),0);
   return;
  }
  // Ctrl+C interrupt (when no text is selected so copy-to-clipboard works normally)
  if(e.ctrlKey&&!e.metaKey&&!e.altKey&&(e.key==='c'||e.key==='C')){
   const inpEl=e.currentTarget;
   if(window.getSelection()?.toString()||(inpEl.selectionStart!==null&&inpEl.selectionEnd!==null&&inpEl.selectionStart!==inpEl.selectionEnd))return;
   e.preventDefault();setSugOpen(false);tabSt.current=null;setHistIdx(-1);
   if(session.setup||session.confirm||session.pending){setSession(s=>({...s,setup:undefined,confirm:undefined,pending:undefined}));setLog(prev=>appendLog(prev,'\n^C'));setCmd('');return;}
   const ex=exitCmds(device,session);
   if(!cmd&&ex.length>0&&!['junos','panos','iosxr'].includes(flavorOf(device))){execLines(ex);return;}
   setLog(prev=>appendLog(prev,`\n${cliPrompt(device,session)} ${secret?'':cmd}^C`));setCmd('');return;
  }
  // Readline / IOS shortcuts: Ctrl+A, Ctrl+E, Ctrl+U, Ctrl+W, Ctrl+L
  {const inpEl=e.currentTarget;const sc=editLineShortcut(cmd,inpEl.selectionStart??cmd.length,inpEl.selectionEnd??cmd.length,e.key,e.ctrlKey,e.metaKey,e.altKey);
   if(sc){e.preventDefault();e.stopPropagation();if(sc.kind==='clear'){setLog('');return;}setLineAndCaret(inpEl,sc.cursor,()=>{setCmd(sc.cmd);setSugOpen(Boolean(sc.cmd));});tabSt.current=null;return;}}
  if(e.key==='Enter'){e.preventDefault();e.stopPropagation();setSugOpen(false);exec(cmd);return;}
  const open=sugOpen&&sugs.length>0&&cmd.length>0;
  if(open&&(e.key==='ArrowDown'||e.key==='ArrowUp')){e.preventDefault();setSugIdx(i=>(i+(e.key==='ArrowDown'?1:-1)+sugs.length)%sugs.length);return;}
  if(e.key==='Tab'&&open&&sugIdx>0){e.preventDefault();acceptSug(sugs[sugIdx]);return;} // a suggestion picked with the arrows
  if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();setSugOpen(false);return;}
  if((e.key==='z'||e.key==='Z')&&e.ctrlKey&&!e.metaKey){e.preventDefault();execLines(exitCmds(device,session));return;} // v46: Ctrl+Z → back to exec (IOS habit), every vendor
  if((e.key==='Tab'&&!tabSt.current||e.key==='ArrowRight'&&(e.currentTarget as HTMLInputElement).selectionStart===cmd.length)&&ghostTxt){e.preventDefault();setCmd(cmd+ghostTxt);setSugOpen(false);return;} // v46: accept the ghost text
  if(e.key==='Tab'){e.preventDefault();const r=tabStep(device,session,cmd,board,tabSt.current);tabSt.current=r.state;setCmd(r.cmd);if(r.list){const pr=cliPrompt(device,session);setLog(prev=>appendLog(prev,`\n\n${pr} ${r.state?.base??cmd}\n${r.list!.join("  ")}`));}setSugOpen(false);}
  else if(e.key==='ArrowUp'&&history.length){e.preventDefault();if(histIdx<0)draftBeforeHist.current=cmd;const n=Math.min(history.length-1,histIdx+1);setHistIdx(n);setCmd(history[n]);}
  else if(e.key==='ArrowDown'){e.preventDefault();const n=histIdx-1;if(n>=-1){setHistIdx(n);setCmd(n>=0?history[n]:draftBeforeHist.current);}}
  else if(e.key==='Escape'){e.stopPropagation();onClose();}
 };

 const online=deviceOnline(device);
 const [p1,p2]=psuPair(device);
 const peers=board.devices.filter(x=>x.id!==device.id&&x.kind!=='patch');
 const selectedPortValid=ports(device).includes(activePort)?activePort:ports(device)[0];
 const selectedPortCable=board.cables.find(c=>xPortMatch(c,device.id,selectedPortValid));
 const selectedPortUp=selectedPortCable?carrier(board,selectedPortCable):false;

 const status=<><span className={online?'hover-pill up':'hover-pill off'}>{online?'Online':'Offline'}</span>
    {hasDualPsu(device.kind)&&<span className="hover-pill">PSU {Number(p1)+Number(p2)}/2</span>}</>;
 const head=<header className="live-drawer-head">
   <div className="live-drawer-title">
    <span className="tag">LIVE MANAGEMENT</span>
    <select aria-label="Managed device" value={device.id} onChange={e=>onSelectDevice(e.target.value)}>
     {board.devices.filter(x=>x.kind!=='patch').map(x=><option key={x.id} value={x.id}>{x.name} · {deviceModelLabel(x)}</option>)}
    </select>
    {status}
   </div>
   <div className="live-drawer-btns">
    <button onClick={onOpenChassis}>3D &amp; Teardown</button>
    <button className="danger-btn" onClick={()=>onDeleteDevice(device.id)}>Delete device</button>
    {onBottom&&<button onClick={onBottom} title="Show the CLI across the bottom of the screen instead">Move to the bottom</button>}
    <button onClick={onClose}>Close live console</button>
   </div>
  </header>;
 const portStrip=<div className="live-port-strip scroll-menu" role="group" aria-label="Live port telemetry matrix">
   {ports(device).map(p=>{
    const c=board.cables.find(x=>xPortMatch(x,device.id,p));
    const up=c?carrier(board,c):false;
    const disabled=device.disabled.includes(p);
    const prof=device.kind==='switch'?portProfile(device,p):null;
    const cls=disabled?'port-chip admin-off':c?(up?'port-chip link-up':'port-chip link-down'):'port-chip idle';
    return <button key={p} className={cls+(selectedPortValid===p?' selected-chip':'')} onClick={()=>setActivePort(p)}>
     <strong>{cliName(device,p)}</strong>
     <small>{disabled?'shut':c?(up?'up':'down'):'free'} · {device.kind==='firewall'&&/^(HSCI|HA\d|ha\d?$)/i.test(cliName(device,p))?'HA':prof?(prof.mode==='trunk'?'trunk':`v${prof.vlan}`):`v${device.vlan}`}{medium(p)==='fiber'?` · ${portOptic(device,p)}`:''}</small>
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
  </div>;
 const chips=<div className="live-cli-chips scroll-menu" role="group" aria-label="Quick diagnostic commands">
   {quickCommands(device,selectedPortValid?cliName(device,selectedPortValid):undefined).map(q=><button key={q.label} title={q.cmd} onClick={()=>exec(q.cmd,['ios','nxos','eos'].includes(flavorOf(device))?initialCli:session)}>{q.label}</button>)}
   {poeBudget(device)&&flavorOf(device)==='ios'&&<button title="show power inline" onClick={()=>exec('show power inline',initialCli)}>PoE</button>}
   {/* v41: ping a peer's address in this device's own syntax (execute ping, ping host, ping -c …) — no DNS in the lab */}
   {(()=>{const pr=peers.find(x=>deviceIp(x)!=='0.0.0.0');if(!pr)return null;const r=commandsFor(device,'ping',{target:deviceIp(pr)});if(r.kind!=='cli'||!r.body.length)return null;const cmd=r.body[0];
    return <button title={cmd} onClick={()=>exec(cmd,['ios','nxos','eos'].includes(flavorOf(device))?initialCli:session)}>Ping {pr.name}</button>;})()}
   {!dock&&<button type="button" className="cli-paste-btn" aria-expanded={pasteOpen} onClick={()=>setPasteOpen(v=>!v)}>Paste config…</button>}
  </div>;
 const donePaste=()=>{setPasteText('');setCloneSrcId('');setCloneTargetRef(undefined);setTweaksOpen(false);if(dock)setStrip('');else setPasteOpen(false);};
 const pasteVisible=dock?strip==='paste':pasteOpen;
 const cloneList=useMemo(()=>pasteVisible?clonePeers(board,device):[],[pasteVisible,board,device]);
 const cloneSrc=cloneSrcId?at(board,cloneSrcId):undefined;
 const cloneTweaks=useMemo(()=>cloneSrc?tweakChecklist(cloneSrc,device,cloneTargetRef):[],[cloneSrc,device,cloneTargetRef]);
 const cloneWarnings=useMemo(()=>pasteVisible&&pasteText.trim()?checkClonePaste(board,device,cloneSrc,pasteText,cloneTargetRef):[],[pasteVisible,board,device,cloneSrc,pasteText,cloneTargetRef]);
 useEffect(()=>{
  if(!pastePreset||pastePreset.deviceId!==device.id)return;
  const src=pastePreset.sourceId?at(board,pastePreset.sourceId):undefined;
  const txt=pastePreset.script??(src?cloneConfigScript(src):'');
  setCloneSrcId(src?.id??'');
  setCloneTargetRef(pastePreset.targetRef);
  setPasteText(txt);
  setTweaksOpen(false);
  if(dock)setStrip('paste');else setPasteOpen(true);
  onPastePresetConsumed?.(pastePreset.nonce);
 },[pastePreset,device.id,board]); // eslint-disable-line react-hooks/exhaustive-deps
 const loadFromPeer=(id:string)=>{
  setCloneSrcId(id);setTweaksOpen(false);
  if(!id)return;
  const src=at(board,id);if(src)setPasteText(cloneConfigScript(src));
 };
 const pasteArea=<div className="cli-paste-area">
  {cloneList.length>0&&<div className="cli-clone-bar">
   <label><span>Load from:</span><select aria-label="Load config from another device" value={cloneSrcId} onChange={e=>loadFromPeer(e.target.value)}>
    <option value="">Choose a configured device…</option>
    {cloneList.map(p=><option key={p.id} value={p.id}>{p.name} ({p.role} · {p.lines} lines)</option>)}
   </select></label>
   {cloneTweaks.length>0&&<button type="button" className="cli-clone-btn" aria-expanded={tweaksOpen} onClick={()=>setTweaksOpen(v=>!v)}>What to change ({cloneTweaks.length})</button>}
   {pasteText.trim()&&(cloneWarnings.length>0
    ?<button type="button" className="cli-clone-warn" aria-expanded={tweaksOpen} title={cloneWarnings.map(w=>w.message).join('\n')} onClick={()=>setTweaksOpen(v=>!v)}>⚠ {cloneWarnings.length} check{cloneWarnings.length===1?'':'s'}</button>
    :cloneSrc&&<span className="cli-clone-ok" role="status">✓ Ready for {device.name}</span>)}
  </div>}
  {tweaksOpen&&(cloneWarnings.length>0||cloneTweaks.length>0)&&<div className="cli-clone-pop" role="region" aria-label="What to change before pasting">
   <div className="cli-clone-pop-head"><strong>Before running on {device.name}</strong><button type="button" aria-label="Close checklist" onClick={()=>setTweaksOpen(false)}>×</button></div>
   {cloneWarnings.map((w,i)=><p key={`w${i}`} className={`cli-cw ${w.severity}`}>⚠ {w.message}</p>)}
   {cloneTweaks.length>0&&<ul>{cloneTweaks.map(t=><li key={t.id}><b>{t.field}:</b> <code>{t.current}</code>{t.suggested?<> → <code>{t.suggested}</code></>:null} <span className="cli-cw-why">— {t.why}</span></li>)}</ul>}
  </div>}
  <textarea aria-label="Paste commands, one per line" value={pasteText} onChange={e=>setPasteText(e.target.value)} placeholder={'configure terminal\nhostname R1\ninterface Gi0/0/1\n description uplink\nend'} rows={dock?3:4} spellCheck={false}/>
  <div className="lg-actions"><span className="fine">{pasteText.split(/\r?\n/).filter(l=>l.trim()).length} lines · each runs in order, like pasting into a terminal</span><button type="button" onClick={donePaste}>Cancel</button><button type="button" className="primary" disabled={!pasteText.trim()} title={`${pasteText.split(/\r?\n/).filter(l=>l.trim()).length} lines, run in order like pasting into a terminal`} onClick={()=>{execLines(pasteText.replace(/\r\n?/g,'\n').replace(/\n+$/,'').split('\n'));donePaste();}}>Run lines</button></div></div>;
 const terminal=<CliLog
   preRef={outRef}
   className="live-cli-log"
   label="Live console output"
   text={log}
   renderLine={ln=>{try{return highlightCli(ln,vendorOf(device)).map((sg,k)=><span key={k} className={`hl-${sg.cls}`}>{sg.text}</span>);}catch{return ln;}}}
   direct={{
    prompt:cliPrompt(device,session),
    cmd,
    ghostText:activeSrc==='direct'?ghostTxt:'',
    pager,
    booting,
    secret,
    ariaLabel:`${device.name} direct CLI input`,
    inputRef:directRef,
    onFocus:()=>markTarget('direct'),
    onBlur:()=>window.setTimeout(()=>{if(document.activeElement!==inRef.current&&document.activeElement!==directRef.current)setSugOpen(false);},150),
    onChange:handleInputChange,
    onKeyDown:handleKeyDown,
    onPaste:handlePaste,
    onMoreClick:advancePagerPage,
   }}
  />;
 const crumbs=<ModeCrumbs d={device} s={session} onExit={ls=>execLines(ls)}/>;
 const form=<div className="live-cli-form" role="group" aria-label="CLI command input">
   {sugOpen&&cmd.length>0&&sugs.length>0&&<ul className="cli-sugs" role="listbox" aria-label="Command suggestions">{sugs.slice(0,8).map((c,i)=><li key={c.word+i} role="option" aria-selected={i===sugIdx} className={i===sugIdx?'on':''} onMouseDown={ev=>{ev.preventDefault();acceptSug(c);}}><b className={`k-${c.kind}`}>{c.word}</b><span>{c.help}</span></li>)}<li className="cli-sugs-foot">↑↓ choose · Tab accept · Esc close</li></ul>}
   {booting&&<button type="button" className="cli-skip" onClick={finishPlay} title="Show the rest of the boot output now">Booting… skip ⏭</button>}
   <label htmlFor="live-cli-input">{booting?'':pager?'--More--':cliPrompt(device,session)}</label>
   <span className="cli-input-wrap"><GhostText cmd={cmd} ghostText={activeSrc==='bar'?ghostTxt:''}/>
   <input
    ref={inRef}
    id="live-cli-input"
    type={secret?'password':'text'}
    value={cmd}
    onFocus={()=>markTarget('bar')}
    onChange={e=>handleInputChange(e.target.value)}
    onBlur={()=>window.setTimeout(()=>{if(document.activeElement!==inRef.current&&document.activeElement!==directRef.current)setSugOpen(false);},150)}
    onPaste={handlePaste}
    onKeyDown={handleKeyDown}
    autoComplete="off"
    spellCheck={false}
    placeholder={pager?'Space: next page · Enter: next line · q: quit':'Type a command — or click directly in the CLI above (? for help)'} title={`Click directly inside the CLI terminal or type here · ? for help · Tab completes · conf t · int ${cliName(device,ports(device)[0]||'Cu1')}`}
   /></span>
   <button type="button" className="cli-explain-btn" title="Explain this command in plain English" onClick={()=>{const line=cmd.trim()||history[0]||'';if(line)setLog(prev=>appendLog(prev,`\n\n# ${line}\n# ${explainCommand(device,line).replace(/\n/g,'\n# ')}`));focusCliInput();}}>Explain</button>
   <button type="button" onClick={()=>{setSugOpen(false);if(pager&&!cmd.trim()){advancePagerPage();focusCliInput();return;}exec(cmd);}}>Execute</button>
  </div>;
 const next=(()=>{let nx:{cmd:string;why:string}[]=[];try{nx=nextCommands(board,device.id,session);}catch{nx=[];}return nx.length>0&&<div className="cli-next" role="group" aria-label="Suggested next commands"><span>Next:</span>{nx.map(n=><button key={n.cmd} title={n.why} onClick={()=>{if(pager)setPager(null);setCmd(n.cmd.replace(/…$/,''));focusCliInput();}}>{n.cmd}</button>)}</div>;})();
 if(dock)return <section className="live-drawer in-dock" aria-label={`Device CLI — ${device.name}`}>
  <div className="cd-bar">{dock.bar}{crumbs}
   <div className="cd-tools" role="group" aria-label="CLI tools">{CLI_STRIPS.map(([k,l,t])=><button key={k} type="button" aria-pressed={strip===k} title={t} onClick={()=>setStrip(strip===k?'':k)}>{l}</button>)}</div></div>
  {strip==='quick'?chips:strip==='ports'?portStrip:strip==='paste'?pasteArea:strip==='device'?<div className="cd-device" role="group" aria-label={`${device.name} actions`}><b>{deviceModelLabel(device)}</b>{status}
   <button type="button" onClick={onOpenChassis}>3D &amp; Teardown</button><button type="button" onClick={dock.onSide} title="Put the CLI in the Configure panel on the right, with a second console down here">Move the CLI to the side panel</button><button type="button" className="danger-btn" onClick={()=>onDeleteDevice(device.id)}>Delete device</button></div>:null}
  {terminal}
  <div className="cd-foot">{form}{next}</div>
 </section>;
 return <section className="live-drawer" aria-label="Live device management">
  {head}
  {portStrip}
  {chips}
  {pasteOpen&&pasteArea}
  {terminal}
  {crumbs}
  {form}
  {next}
 </section>;
}

/** The tools beside the terminal in the bottom panel. Everything the side panel stacks above its terminal is here, one strip at a time. */
type CliStrip=''|'quick'|'ports'|'paste'|'device';
const CLI_STRIPS:[Exclude<CliStrip,''>,string,string][]=[['quick','Quick commands','Run the common show commands with one click'],['ports','Ports','Every port with its state: shut, no shut, change the optic'],['paste','Paste config','Paste many lines; each runs in order'],['device','Device','Power, 3D view, delete, and where the CLI sits']];
const readStrip=():CliStrip=>{try{const v=localStorage.getItem('atlas.cli.strip');return v==='quick'||v==='ports'||v==='device'?v:'';}catch{return '';}};

function xPortMatch(c:{a:{device:string;port:string};b:{device:string;port:string}},devId:string,port:string){
 return (c.a.device===devId&&c.a.port===port)||(c.b.device===devId&&c.b.port===port);
}

/** syntax-highlight dialect from the CLI flavor (the engine's own flavor detection) */
function vendorOf(d:Device):'ios'|'junos'|'nxos'|'sonic'{const f=flavorOf(d);return f==='junos'?'junos':f==='nxos'?'nxos':f==='sonic'?'sonic':'ios';}
