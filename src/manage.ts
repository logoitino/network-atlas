import {at,key,ports,cableTypesForPair,CABLE_TYPES,cableLabel,type Board,type Cable,type CableType,type Device} from './board.ts';
import {deviceOnline,portOptic} from './hardware.ts';
import {realPortName as physicalPortName} from './physicalPorts.ts';
import {detachFromStack} from './stacking.ts';
import type {NetRuntime} from './net/types.ts';
import {cliName,flavorOf} from './cli/common.ts';
import {runIos,completeIos,prompt as iosPrompt,type CliSession,type CliResult} from './cli/ios.ts';
import {runJunos,junosPrompt,completeJunos} from './cli/junos.ts';
import {runFboss,fbossPrompt} from './cli/fboss.ts';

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
 const priority:readonly CableType[]=['om4-lc-lc','os2-lc-lc','sfp28-dac','cat6-ethernet','cat6a-ethernet'];
 let best:{a:Cable['a'];b:Cable['b'];type:CableType;rank:number}|undefined;
 for(const pa of ports(a))for(const pz of ports(z)){
  const src={device:a.id,port:pa},dst={device:z.id,port:pz},fits=cableTypesForPair(b,src,dst);
  const dac=fits.includes('sfp28-dac')&&portOptic(a,pa)==='DAC'&&portOptic(z,pz)==='DAC';
  const rank=dac?-1:priority.findIndex(type=>fits.includes(type));
  if(rank>=-1&&fits.length&&(rank>=0||dac)&&(!best||rank<best.rank))best={a:src,b:dst,type:dac?'sfp28-dac':priority[rank],rank};
 }
 if(!best)return {board:b,ok:false,message:`No compatible free port/cable combination between ${a.name} and ${z.name}. Check port types and fitted optics.`};
 const cable:Cable={id:key(),a:best.a,b:best.b,media:CABLE_TYPES[best.type].media,type:best.type};
 return {board:{...b,cables:[...b.cables,cable]},ok:true,message:`Linked ${a.name} ${physicalPortName(a,cable.a.port)} ↔ ${z.name} ${physicalPortName(z,cable.b.port)} with ${cableLabel(cable)}.`};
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
 if(f==='junos')return runJunos(b,d,session,raw,rt);
 if(f==='fboss')return runFboss(b,d,session,raw,rt);
 return runIos(b,d,session,raw,rt);
}
