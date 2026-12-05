import {at,key,ports,cableTypesForPair,CABLE_TYPES,cableLabel,type Board,type Cable,type CableType,type Device} from './board.ts';
import {deviceOnline,portOptic} from './hardware.ts';
import {autoLink} from './liveGuide.ts';
import {realPortName as physicalPortName} from './physicalPorts.ts';
import {detachFromStack} from './stacking.ts';
import type {NetRuntime} from './net/types.ts';
import {cliName,flavorOf} from './cli/common.ts';
import {runIos,completeIos,prompt as iosPrompt,type CliSession,type CliResult} from './cli/ios.ts';
import {runJunos,junosPrompt,completeJunos} from './cli/junos.ts';
import {runFboss,fbossPrompt} from './cli/fboss.ts';
import {coachTip,setCliTips,cliTipsOn,explainCommand,nextCommands,type NextCmd} from './cli/coach.ts';
export {setCliTips,cliTipsOn,explainCommand,nextCommands,type NextCmd};

export {cliName};
export type {CliSession,CliMode,CliResult} from './cli/ios.ts';
/** Privileged EXEC (`Hostname#`) so UI command batches run without `enable`. */
export const initialCli:CliSession={mode:'exec',port:''};
/** Where an interactive console starts: IOS/EOS user EXEC (`Switch>`) like Packet Tracer; NX-OS, Junos and FBOSS log in privileged. */
export const consoleStartCli=(d:Device):CliSession=>{const f=flavorOf(d);return f==='ios'||f==='eos'||f==='host'?{mode:'user',port:''}:initialCli;};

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
 const f=flavorOf(d);
 if(f==='junos')return junosPrompt(d,s);
 if(f==='fboss')return fbossPrompt(d,s);
 return iosPrompt(d,s);
}

export function autocompleteCli(d:Device,s:CliSession,raw:string):string{
 const f=flavorOf(d);
 if(f==='fboss')return raw;
 if(f==='junos')return completeJunos(d,s,raw);
 return completeIos(d,s,raw);
}

/** Run one console line on a device. `rt` (the L2/L3 engine) powers ping/traceroute/ARP/MAC/routes when supplied. */
export function runLiveCli(b:Board,deviceId:string,session:CliSession,raw:string,rt?:NetRuntime):CliResult{
 const d=at(b,deviceId);
 if(!d)return {board:b,session,output:'Device no longer exists.'};
 if(d.kind==='patch')return {board:b,session:initialCli,output:'Passive patch panel has no management CPU or CLI.'};
 if(!deviceOnline(d))return {board:b,session:initialCli,output:`No console response: ${d.name} has no power (check power button and seated PSUs).`};
 const f=flavorOf(d);
 const t=raw.trim().toLowerCase();
 if(t==='no tips'||t==='tips'||t==='tips off'||t==='tips on'){setCliTips(t==='tips'||t==='tips on');return {board:b,session,output:`Coaching tips ${cliTipsOn()?'enabled':'disabled'}.`};}
 const res=f==='junos'?runJunos(b,d,session,raw,rt):f==='fboss'?runFboss(b,d,session,raw,rt):runIos(b,d,session,raw,rt);
 const tip=coachTip(d,session,raw,res.output);
 return tip?{...res,output:`${res.output}\n${tip}`}:res;
}
