import {runOpengear,runNodegrid,nodegridPrompt} from './cli/opengear.ts';
import {markImmutable} from './net/topology.ts';
import {withBoardCache} from './hardware.ts';
import {complete,completeLine,quickCommands as vendorQuickCommands,completeFlavorOf} from './cli/complete.ts';
export {complete,completeLine,vendorQuickCommands,completeFlavorOf};
import {startHostApp,runHostApp,type HostApp} from './cli/hostapps.ts';
import {at,key,ports,cableTypesForPair,CABLE_TYPES,cableLabel,type Board,type Cable,type CableType,type Device} from './board.ts';
import {deviceOnline,portOptic} from './hardware.ts';
import {autoLink} from './liveGuide.ts';
import {realPortName as physicalPortName} from './physicalPorts.ts';
import {detachFromStack} from './stacking.ts';
import type {NetRuntime} from './net/types.ts';
import {cliName,flavorOf,setCliBoard,curBoard} from './cli/common.ts';
import {runIos,completeIos,prompt as iosPrompt,consoleAuthList,type CliSession,type CliResult} from './cli/ios.ts';
import {runJunos,junosPrompt,completeJunos} from './cli/junos.ts';
import {runSonic,sonicPrompt} from './cli/sonic.ts';
import {runIosXr,iosxrPrompt} from './cli/iosxr.ts';
import {runCiena,cienaPrompt} from './cli/ciena.ts';
import {runF5,f5Prompt,runIse,isePrompt,runNetcloud,netcloudPrompt,runRouterOs,routerOsPrompt} from './cli/platforms.ts';
import {runFortios,fosPrompt,runPanos,panosPrompt} from './cli/firewall.ts';
import {runAruba,arubaPrompt} from './cli/aruba.ts';
import {runFtdClish,ftdRunning,ftdPrompt} from './cli/ftd.ts';
import {runNvue,nvuePrompt} from './cli/nvue.ts';
import {runAppliance,appliancePrompt,hasCli,cliAccess} from './cli/appliance.ts';
import {bootLog,needsSetup,runSetup,type SetupState} from './cli/boot.ts';
import {startRemote,continueLogin,closesHop,closeVty,sourceIp} from './cli/remote.ts';
import {runHostCommand,hostPrompt,hostOs} from './hostShell.ts';
import type {SimEvent} from './net/types.ts';
import {hostLabel} from './cli/common.ts';
import {coachTip,setCliTips,cliTipsOn,explainCommand,nextCommands,type NextCmd} from './cli/coach.ts';
import {recover,recoveryText} from './cli/guidance.ts';
import {effectivePagerSession} from './cli/terminalKeys.ts';
import {failureFor,emitCliFailure,type CliFailure} from './cli/failure.ts';
export {completions,cliContextHelp,highlightCli,configDiff,unsavedChanges,currentConfig,type Completion,type Seg,type DiffLine} from './cli/assist.ts';
export {setCliTips,cliTipsOn,explainCommand,nextCommands,type NextCmd};

export {cliName,hasCli,cliAccess};
export {cliPortName} from './cli/common.ts';
export type {CliSession,CliMode,CliResult} from './cli/ios.ts';
/** Privileged EXEC (`Hostname#`) so UI command batches run without `enable`. */
export const initialCli:CliSession={mode:'exec',port:''};
/** Where an interactive console starts: IOS/EOS user EXEC (`Switch>`) like Packet Tracer; NX-OS, Junos and FBOSS log in privileged. */
export const consoleStartCli=(d:Device):CliSession=>{const f=flavorOf(d);if(f==='ftd')return {mode:'exec',port:'',ftd:'clish'};if(needsSetup(d))return {mode:'user',port:'',setup:{step:0,vals:{},wait:true}};if(consoleAuthList(d))return {mode:'user',port:'',confirm:'conuser'};return f==='ios'||f==='eos'||f==='host'?{mode:'user',port:''}:f==='ap'&&/^cw|^c9\d|aironet/.test(String(d.modelKey??''))?{mode:'user',port:''}:initialCli;};

export function deleteDevice(b:Board,deviceId:string):{board:Board;removed?:Device;message:string}{
 const target=at(b,deviceId);
 if(!target)return {board:b,message:'Device not found.'};
 const removedCables=b.cables.filter(c=>c.a.device===deviceId||c.b.device===deviceId).length;
 const devices=detachFromStack(b.devices,deviceId).filter(d=>d.id!==deviceId);
 const cables=b.cables.filter(c=>c.a.device!==deviceId&&c.b.device!==deviceId);
 return {
  board:{...b,devices,cables},
  removed:target,
  message:`Deleted ${target.name}${removedCables?` and disconnected ${removedCables} cable${removedCables===1?'':'s'}`:''}.`,
 };
}

export function quickLinkDevices(b:Board,fromId:string,toId:string):{board:Board;ok:boolean;message:string}{
 const a=at(b,fromId),z=at(b,toId);
 if(!a||!z||a.id===z.id)return {board:b,ok:false,message:'Choose two different devices to link.'};
 // Respect optics the user already chose: two DAC-selected SFP28 cages get the twinax directly.
 for(const pa of ports(a))for(const pz of ports(z)){const src={device:a.id,port:pa},dst={device:z.id,port:pz};
  if(portOptic(a,pa)==='DAC'&&portOptic(z,pz)==='DAC'&&cableTypesForPair(b,src,dst).includes('sfp28-dac')){const cable:Cable={id:key(),a:src,b:dst,media:CABLE_TYPES['sfp28-dac'].media,type:'sfp28-dac'};return {board:{...b,cables:[...b.cables,cable]},ok:true,message:`Linked ${a.name} ${physicalPortName(a,pa)} ↔ ${z.name} ${physicalPortName(z,pz)} with ${cableLabel(cable)}.`};}}
 const r=autoLink(b,fromId,toId);
 if(!r.board||!r.a||!r.z)return {board:b,ok:false,message:r.reason||`No compatible free port/cable combination between ${a.name} and ${z.name}. Check port types and fitted optics.`};
 const c=r.board.cables.at(-1)!;
 return {board:r.board,ok:true,message:`Linked ${a.name} ${physicalPortName(a,r.a.port)} ↔ ${z.name} ${physicalPortName(z,r.z.port)} with ${cableLabel(c)}${r.seated.length?` (seated ${r.seated.join(', ')})`:''}.`};
}

export function cliPrompt(d:Device,s:CliSession):string{
 if(s.setup||s.pending||s.confirm==='password'||s.confirm==='conuser'||s.confirm==='conpass'||s.confirm==='conret')return '';
 const hop=s.remote?.at(-1);if(hop)return hop.dev.kind==='server'||hop.dev.kind==='workstation'?hostPrompt(hop.dev):cliPrompt(hop.dev,hop.session);
 const f=flavorOf(d);
 if(f==='opengear'){const og=(s as {og?:{target:string;session:CliSession;menu?:boolean}}).og;const cb=curBoard();const t=og&&!og.menu&&og.target&&cb?at(cb,og.target):undefined;return og?.menu?'Connect to port >':t?cliPrompt(t,og!.session):og?'':`root@${hostLabel(d).toLowerCase()}:~#`;} /* the console adds the space after the prompt */
 if(f==='nodegrid'){const og=(s as {og?:{target:string;session:CliSession;menu?:boolean}}).og;const cb=curBoard();const t=og&&!og.menu&&og.target&&cb?at(cb,og.target):undefined;return t?cliPrompt(t,og!.session):og?'':nodegridPrompt(d,s as never,cliPrompt);}
 if(f==='junos')return junosPrompt(d,s);
 if(f==='sonic')return sonicPrompt(d,s);
 if(f==='iosxr')return iosxrPrompt(d,s);
 if(f==='ciena')return cienaPrompt(d,s);
 if(f==='f5')return f5Prompt(d,s);
 if(f==='ise')return isePrompt(d,s);
 if(f==='netcloud')return netcloudPrompt(d);
 if(f==='routeros')return routerOsPrompt(d);
 if(f==='ftd'&&s.ftd==='clish')return ftdPrompt(d,s);
 if(f==='nvue')return nvuePrompt(d);
 if(f==='fortios')return fosPrompt(d,s);
 if(f==='panos')return panosPrompt(d,s);
 if(f==='aruba')return arubaPrompt(d,s);
 if(f==='host')return (s as CliSession&{hostPrompt?:string}).hostPrompt??hostPrompt(d);
 if(f==='ap'||f==='unifi'||f==='meraki'||f==='nvos'||f==='webui'||f==='none')return appliancePrompt(d,s);
 return iosPrompt(d,s);
}

export function autocompleteCli(d:Device,s:CliSession,raw:string):string{
 const hop=s.remote?.at(-1);if(hop)return autocompleteCli(hop.dev,hop.session,raw);
 const f=flavorOf(d);
 if(f==='webui'||f==='none'||f==='meraki')return raw;
 if(f==='ftd'&&s.ftd==='diag')return completeIos(d,{...s,ftd:undefined},raw);
 const vty=(s as {vty?:{mode?:string}}).vty;if(f==='sonic'&&vty)return completeLine('vtysh',vty.mode==='exec'?'exec':'config',raw,d,s);
 if(f!=='junos'&&f!=='ios'&&f!=='nxos'&&f!=='eos')return completeLine(completeFlavorOf(d),s.mode,raw,d,s); /* one completion engine for every vendor (src/cli/complete.ts) */
 if(f==='junos')return completeJunos(d,s,raw);
 return completeIos(d,s,raw);
}

/** Text to print when a console is opened (the System Configuration Dialog on a factory-fresh IOS device). */
export function consoleBanner(d:Device):string{return needsSetup(d)?'Press RETURN to get started!':consoleAuthList(d)?`${(d.net as {banner?:string}|undefined)?.banner?`\n${(d.net as {banner?:string}|undefined)?.banner}\n`:''}\nUser Access Verification\n\nUsername: `:'';}
export {bootLog,needsSetup};

const SSH_RE=[/^ssh\s+(?:-v\s+[12]\s+)?-l\s+(\S+)\s+(\S+)$/i,/^ssh\s+(?:(\S+)@)?(\S+)$/i];
function remoteCmd(line:string):{proto:'ssh'|'telnet';user?:string;target:string}|undefined{
 const t=line.trim();let m=t.match(/^telnet\s+(\S+)(?:\s+23)?$/i);if(m)return {proto:'telnet',target:m[1]};
 m=t.match(SSH_RE[0]);if(m)return {proto:'ssh',user:m[1],target:m[2]};
 m=t.match(/^ssh\s+-l\s+(\S+)\s+(\S+)$/i)??t.match(SSH_RE[1]);if(m&&!/^-/.test(m[2]))return {proto:'ssh',user:m[1],target:m[2]};
}

/** Run one console line on a device. `rt` (the L2/L3 engine) powers ping/traceroute/ARP/MAC/routes when supplied. */
/** One console command runs against one immutable board revision: share link / run / telemetry caches across everything it reads
    (a `show` that walks every port of a big world otherwise re-evaluates every cable per port). A command that edits returns a new
    board object, which the scope never matches. */
export function runLiveCli(b:Board,deviceId:string,session:CliSession,raw:string,rt?:NetRuntime):CliResult{
 const hasNoMore=!session.confirm&&!session.setup&&!session.pending&&((raw.match(/"/g)?.length??0)%2===0)&&/\s+\|\s*no-more\s*$/i.test(raw);
 const effRaw=hasNoMore?raw.replace(/\s+\|\s*no-more\s*$/i,''):raw;
 const r=withBoardCache(b,()=>runLiveCli0(b,deviceId,session,effRaw,rt));
 if(hasNoMore)(r as CliResult&{noMore?:boolean}).noMore=true;
 /* v49 guide: per-line failure context ({line, device, mode, error, recovery, intentGuess}) on the result + to onCliFailure subscribers */
 {const d0=at(b,deviceId);if(d0&&raw.trim()){let fx:ReturnType<typeof failureFor>;try{fx=failureFor(b,d0,session,raw,r.output);}catch{fx=undefined;}if(fx){(r as CliResult&{failure?:unknown}).failure=fx;emitCliFailure(fx);}}}if(r.board!==b)markImmutable(r.board); /* a fresh board the CLI just made: the runtime may share one context for it between this command, the log read and the event stream */return r;}
function runLiveCli0(b:Board,deviceId:string,session:CliSession,raw:string,rt?:NetRuntime):CliResult{
 const d=at(b,deviceId);setCliBoard(b);
 if(!d)return {board:b,session,output:'Device no longer exists.'};
 if(d.kind==='patch')return {board:b,session:initialCli,output:'Passive patch panel has no management CPU or CLI.'};
 if(!deviceOnline(d))return {board:b,session:initialCli,output:`No console response: ${d.name} has no power (check power button and seated PSUs).`};
 const f=flavorOf(d);
 const t=raw.trim().toLowerCase();
 if(t==='no tips'||t==='tips'||t==='tips off'||t==='tips on'){setCliTips(t==='tips'||t==='tips on');return {board:b,session,output:`Coaching tips ${cliTipsOn()?'enabled':'disabled'}.`};}
 // initial configuration dialog
 if(session.setup){const r=runSetup(b,d,session as CliSession&{setup:SetupState},raw);if(r.replay&&raw.trim()&&!/^!/.test(raw.trim())){const nx=runLiveCli(r.board,deviceId,r.session,raw,rt);const pr=cliPrompt(at(r.board,deviceId)!,r.session);return {...nx,output:`${r.output}\n${pr} ${raw.trim()}\n${nx.output}`.replace(/\n$/,'')};}return {board:r.board,session:r.session,output:r.output};}
 // ssh / telnet login in progress, or a remote session
 if(session.pending){const r=continueLogin(b,d,session,raw,rt);return {board:r.board??b,session:r.session,output:r.output};}
 const hop=session.remote?.at(-1);
 if(hop){
  const td=at(b,hop.deviceId);
  const close=()=>({board:closeVty(b,hop,sourceIp(d)),session:{...session,remote:session.remote!.slice(0,-1)},output:`\n[Connection to ${hop.name} closed by foreign host]`});
  if(!td||!deviceOnline(td))return close();
  if(!hop.session.remote&&!hop.session.pending&&closesHop({...hop,dev:td},raw))return close();
  let r:CliResult;
  if(td.kind==='server'||td.kind==='workstation'){
   const rc=remoteCmd(raw);if(rc&&!hop.session.pending&&!hop.session.remote?.length){const st=startRemote(b,td,hop.session,rc.proto,rc.target,rc.user,rt);r={board:st.board??b,session:st.session,output:st.output};}
   else if(hop.session.pending||hop.session.remote?.length){r=runLiveCli(b,td.id,hop.session,raw,rt);}
   else{const hr=rt?runHostCommand(b,rt,td.id,raw):{board:b,output:'(network engine not loaded)'};r={board:hr.board,session:hop.session,output:hr.output,...(hr.events?{events:hr.events}:{})};}
  }else r=runLiveCli(b,td.id,hop.session,raw,rt);
  const nd=at(r.board,td.id)??td;
  return {...r,session:{...session,remote:[...session.remote!.slice(0,-1),{...hop,name:hostLabel(nd),dev:nd,session:r.session}]}};
 }
 if(f==='opengear')return runOpengear(b,d,session,raw,rt,runLiveCli,consoleStartCli);
 if(f==='nodegrid')return runNodegrid(b,d,session,raw,rt,runLiveCli,consoleStartCli);
 /* Hosts (Windows laptops/PCs, Linux servers) run the host shell when a live NetRuntime is present — never fall through to Cisco IOS in the UI; legacy hardware-only tests without `rt` still fall through to `runIos`. */
 if(f==='host'&&rt){
  const r=runHostSession(b,rt,deviceId,{pending:session.pending,remote:session.remote,app:(session as CliSession&{hostApp?:HostApp}).hostApp},raw);
  const nextS:CliSession&{hostApp?:HostApp;hostPrompt?:string}={
   ...session,pending:r.session.pending,remote:r.session.remote,hostApp:r.session.app,hostPrompt:r.prompt,
   history:raw.trim()?[...(session.history??[]),raw.trim()].slice(-50):session.history,
  };
  return {board:r.board,session:nextS,output:r.output,...(r.events?{events:r.events}:{})};
 }
 /* `?` context help on the regex-grammar consoles (AOS-CX, FortiOS, PAN-OS, SONiC, IOS XR, Ciena, ISE, F5, NetCloud, RouterOS, NVOS, AP, UniFi), from the vendor completion trees */
 if((f==='aruba'||f==='fortios'||f==='panos'||f==='sonic'||f==='iosxr'||f==='ciena'||f==='ise'||f==='f5'||f==='netcloud'||f==='routeros'||f==='nvos'||f==='ap'||f==='unifi')&&!(session as {f5Bash?:boolean}).f5Bash&&/\?$/.test(raw.trimEnd())&&!(raw.trimEnd()==='?'&&(f==='sonic'||f==='iosxr'||f==='ciena'||f==='unifi'||f==='ap'||f==='nvos'||f==='f5'||f==='ise'||f==='netcloud'||f==='routeros'))&&!(session as {confirm?:string}).confirm){const line=raw.trimEnd().slice(0,-1);const vty=(session as {vty?:{mode:string}}).vty;const r=complete(f==='sonic'&&vty?'vtysh':completeFlavorOf(d),vty?vty.mode==='exec'?'exec':'config':session.mode,line,d,session);
  const words=[...new Set(r.candidates)].sort();const out=!words.length?(f==='fortios'?'command parse error before \''+(line.trim().split(/\s+/).pop()??'')+'\'':f==='panos'?'Invalid syntax.':f==='sonic'?`Error: No such command "${line.trim()}"`:f==='ciena'?`SHELL PARSER FAILURE: '${line.trim()}'`:f==='ise'?`% Invalid command '${line.trim()}'`:'% Unrecognized command')
   :f==='panos'?words.map(w=>`> ${w}`).join('\n'):f==='fortios'?words.join('\n'):words.map(w=>`  ${w}`).join('\n')+((/\s$/.test(line)||!line)&&!words.some(w=>w.startsWith('<'))?'\n  <cr>':'');
  return {board:b,session,output:out};}
 const inExec=f==='junos'||(f==='sonic'&&!(session as {vty?:unknown}).vty)||f==='ciena'||f==='f5'||f==='netcloud'||f==='routeros'||f==='nvue'||f==='fortios'||session.mode==='user'||session.mode==='exec';
 const rc=inExec?remoteCmd(raw):undefined;
 if(rc&&f==='ios'&&rc.proto==='ssh'&&!/-l\s/.test(raw)&&!rc.user)return {board:b,session,output:'% No user specified nor available for SSH client'};
 if(rc){const st=startRemote(b,d,session,rc.proto,rc.target,rc.user,rt);return {board:st.board??b,session:st.session,output:st.output};}
 if(f==='ftd'){
  if(session.ftd==='clish')return runFtdClish(b,d,session,raw,rt,runIos);
  const tl=raw.trim();
  // The FTD diagnostic CLI (LINA) is read-only: configuration is owned by FDM/FMC (here: the Config tab), so configure/write are refused as on the device.
  if(session.ftd==='diag'&&/^(conf(i(g(u(r(e)?)?)?)?)?)?(\s+t(e(r(m(i(n(a(l)?)?)?)?)?)?)?)?$|^(wr(i(te?)?)?)(\s+mem\S*)?$|^copy\s+run/i.test(tl)&&/^(conf|wr|copy)/i.test(tl)){const pr=cliPrompt(d,session);return {board:b,session:{...session,history:[...(session.history??[]),tl].slice(-50)},output:`${' '.repeat(pr.length+1)}^\nERROR: % Invalid input detected at '^' marker.\n% Tip: the FTD diagnostic CLI is read-only — configure this firewall in the Config tab (Firepower Device Manager), or from FMC.`};}
  if(session.ftd==='diag'&&session.mode==='user'&&/^(exit|logout|quit)$/.test(tl))return {board:b,session:{mode:'exec',port:'',ftd:'clish',history:session.history},output:'Console connection detached.'};
  if(/^(show running-config|show run|sh run)$/.test(tl)&&(session.mode==='exec'||session.mode==='user'))return {board:b,session,output:ftdRunning(d)};}
 const res=f==='junos'?runJunos(b,d,session,raw,rt):f==='sonic'?runSonic(b,d,session,raw,rt):f==='iosxr'?runIosXr(b,d,session,raw,rt):f==='ciena'?runCiena(b,d,session,raw,rt):f==='f5'?runF5(b,d,session,raw,rt):f==='ise'?runIse(b,d,session,raw,rt):f==='netcloud'?runNetcloud(b,d,session,raw,rt):f==='routeros'?runRouterOs(b,d,session,raw,rt):f==='nvue'?runNvue(b,d,session,raw,rt):f==='fortios'?runFortios(b,d,session,raw,rt):f==='panos'?runPanos(b,d,session,raw,rt):f==='aruba'?runAruba(b,d,session,raw,rt):f==='ap'||f==='unifi'||f==='meraki'||f==='nvos'||f==='webui'||f==='none'?runAppliance(b,d,session,raw,rt):runIos(b,d,session,raw,rt);
 if(f==='ftd'&&session.ftd==='diag'&&!res.session.ftd)res.session={...res.session,ftd:'diag'};
 /* v46 gentle recovery: this vendor's exact equivalent of another vendor's syntax wins over a generic coach tip; one tip, never two */
 const consoleTip=/(^|\n)% Tip:|Not simulated in Network Atlas/.test(res.output);const rcv=cliTipsOn()&&!consoleTip?recover(d,session,raw,res.output,b):undefined;
 if(rcv?.equivalent?.strong)return {...res,output:`${res.output}\n${recoveryText(rcv)}`};
 const tip=coachTip(d,session,raw,res.output);
 if(tip)return {...res,output:`${res.output}\n${tip}`};
 if(rcv){const t=recoveryText(rcv);if(t)return {...res,output:`${res.output}\n${t}`};}
 return res;
}

/** Resolve the device id that actually executes commands in `s` (walking nested `remote` SSH/Telnet hops and serial console sessions). */
export function activeCliDeviceId(localId:string,s?:Partial<CliSession>|null):string{
 let cur=s,id=localId;
 while(cur){
  if(cur.remote?.length){const h=cur.remote[cur.remote.length-1];id=h.dev.id;cur=h.session;continue;}
  const og=(cur as {og?:{target?:string;session?:CliSession;menu?:boolean}}).og;
  if(og&&!og.menu&&og.target){id=og.target;cur=og.session;continue;}
  break;
 }
 return id;
}
/** Stateful host console (Windows/Linux): like runHostCommand, but supports ssh/telnet into other devices. */
export type HostSession={pending?:CliSession['pending'];remote?:CliSession['remote'];/** interactive client running in the command prompt (ftp>, nslookup >) */app?:HostApp};
export function runHostSession(b:Board,rt:NetRuntime,deviceId:string,session:HostSession,line:string):{board:Board;session:HostSession;output:string;prompt:string;events?:SimEvent[];failure?:CliFailure;pagerSession?:CliSession;remoteDev?:Device;execDevId?:string;noMore?:boolean}{
 const d=at(b,deviceId);if(!d)return {board:b,session,output:'Device no longer exists.',prompt:'',execDevId:deviceId};
 const cs:CliSession={mode:'exec',port:'',...session};
 const execDevId=activeCliDeviceId(deviceId,cs);
 const promptOf=(x:CliSession)=>x.pending?(x.pending.stage==='user'?'Username: ':'Password: '):x.remote?.length?cliPrompt(d,x):hostPrompt(d);
 const pgSesOf=(x:CliSession):{ses?:CliSession;dev?:Device}=>{let cur:CliSession|undefined=x,dev:Device|undefined;while(cur?.remote?.length){const hops:NonNullable<CliSession['remote']>=cur.remote;const h=hops[hops.length-1];if(h.dev.kind==='server'||h.dev.kind==='workstation'){cur=h.session;dev=undefined;}else{dev=h.dev;cur=h.session;}}if(!dev)return {};return {ses:(effectivePagerSession(x)??cur) as CliSession,dev};};
 if(session.app&&!session.pending&&!session.remote?.length){const r=runHostApp(b,rt,d,session.app,line);return {board:r.board,session:{...session,app:r.app},output:r.output,prompt:r.app?(r.prompt??''):hostPrompt(d),execDevId:deviceId,...(r.events?{events:r.events}:{})};}
 if(!session.pending&&!session.remote?.length&&(d.kind==='workstation'||d.kind==='server')){const os=hostOs(d);if(os==='windows'||os==='linux'){const r=startHostApp(b,rt,d,line.trim(),os);if(r)return {board:r.board,session:{...session,app:r.app},output:r.output,prompt:r.app?(r.prompt??''):hostPrompt(d),execDevId:deviceId,...(r.events?{events:r.events}:{})};}}
 if(cs.pending||cs.remote?.length){const r=runLiveCli(b,deviceId,cs,line,rt) as CliResult&{noMore?:boolean};const {ses:ps,dev:rd}=pgSesOf(r.session);return {board:r.board,session:{pending:r.session.pending,remote:r.session.remote},output:r.output,prompt:promptOf(r.session),execDevId,...(ps?{pagerSession:ps}:{}),...(rd?{remoteDev:rd}:{}),...(r.noMore?{noMore:true}:{}),...(r.events?{events:r.events}:{})};}
 const rc=remoteCmd(line);
 if(rc){const st=startRemote(b,d,cs,rc.proto,rc.target,rc.user,rt);const {ses:ps,dev:rd}=pgSesOf(st.session);return {board:st.board??b,session:{pending:st.session.pending,remote:st.session.remote},output:st.output,prompt:promptOf(st.session),execDevId:deviceId,...(ps?{pagerSession:ps}:{}),...(rd?{remoteDev:rd}:{})};}
 const r=runHostCommand(b,rt,deviceId,line);
 {let fx:ReturnType<typeof failureFor>;try{fx=failureFor(b,d,cs,line,r.output);}catch{fx=undefined;}if(fx){emitCliFailure(fx);return {board:r.board,session,output:r.output,prompt:hostPrompt(d),execDevId:deviceId,...(r.events?{events:r.events}:{}),failure:fx};}} /* v49 guide: host shell failures too */
 return {board:r.board,session,output:r.output,prompt:hostPrompt(d),execDevId:deviceId,...(r.events?{events:r.events}:{})};
}
// v41: the intent catalogue (src/cli/intents.ts) validates generated lines through this console
import {registerIntentRuntime} from './cli/intents.ts';
import {createNetRuntime as __rt} from './net/engine.ts';
registerIntentRuntime({runLiveCli,runHostSession,consoleStartCli,createNetRuntime:__rt});
export {commandsFor,verifyFor,intentsFor,isCommandValidFor,checkLines,INTENTS,INTENT_ALIASES,type Intent,type IntentParams,type IntentResult} from './cli/intents.ts';
export {explainLine,MESSAGES as MESSAGE_CATALOGUE,SEVERITY_NAME,type Explained} from './cli/messages.ts';
