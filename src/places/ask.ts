/* "Can a guest reach the vault?" — a plain question about two devices, answered by sending real traffic through the simulated network.
   The answer names the way the traffic went and, when a rule stopped it, the device, the list and the line that did. */
import {at,type Board,type Device} from '../board.ts';
import {diagnoseGoal,type Diagnosis} from '../net/diagnose.ts';
import {createNetRuntime} from '../net/engine.ts';
import {hostAddressOf} from '../net/topology.ts';
import type {AclRule,SimEvent} from '../net/types.ts';

export type Blocker={device:string;list:string;/** the interface it sits on, as the device names it */where?:string;/** the matching line as its command line shows it */line:string};
export type Answer={yes:boolean;/** one sentence */say:string;path:string[];blocker?:Blocker;/** it got there and the far end answered, only not with what was asked for */answered?:boolean;/** the fault when something other than a rule stopped it */fault?:Diagnosis['faults'][number]};
const APP:Record<number,string>={80:'http',443:'https',22:'ssh',53:'dns',23:'telnet'};
const addr=(a:string,w?:string)=>w&&w!=='0.0.0.0'?`${a} ${w}`:w==='0.0.0.0'?`host ${a}`:a;
export const ruleText=(r:AclRule)=>`${r.seq} ${r.action} ${r.proto??'ip'} ${addr(r.src,r.srcWild)} ${addr(r.dst??'any',r.dstWild)}${r.dport!==undefined?` eq ${r.dport}`:''}`;
/** Devices are named the way the map names them; an address is accepted for the far end. */
const find=(b:Board,x:string):Device|undefined=>at(b,x)??b.devices.find(d=>d.name===x);
/** What a program on the far end is called in a sentence. */
const SERVES:Record<number,string>={80:'web page (HTTP)',443:'web page (HTTPS)',22:'login (SSH)',23:'login (Telnet)',53:'name lookup (DNS)'};
/** Drops that are part of a normal day: a frame not copied onto a standby link, the first packet lost while an address is looked up. */
const ROUTINE=/while ARP completes|not flooded|Port blocked by STP/;
/** Can `from` reach `to`? With something switched off, the plain cause comes first: the same question with everything on tells whether
    that is all that is wrong, and which of the devices on the way are off. */
export function ask(b:Board,from:string,to:string,port?:number):Answer{
 const now=(x:Board):Answer=>{try{return askNow(x,from,to,port);}catch{const s=find(x,from),t=find(x,to);return {yes:false,say:`No. ${s?.name??from} gets no answer from ${t?.name??(to==='8.8.8.8'?'the internet':to)}.`,path:s?[s.id]:[]};}};
 const a=now(b);if(a.yes||a.blocker||a.answered||/powered off/i.test(a.fault?.title??'')||b.devices.every(d=>d.power))return a;
 const on=now({...b,devices:b.devices.map(d=>d.power?d:{...d,power:true})}),off=on.path.filter(x=>!at(b,x)?.power);if(!on.yes||!off.length)return a;
 const names=off.map(x=>at(b,x)!.name),list=names.length>1?`${names.slice(0,-1).join(', ')} and ${names.at(-1)}`:names[0];
 return {yes:false,say:`No. ${list} ${names.length>1?'are':'is'} switched off, and there is no other way.`,path:on.path.slice(0,on.path.indexOf(off[0]))};
}
function askNow(b:Board,from:string,to:string,port?:number):Answer{
 const src=find(b,from),dst=find(b,to),name=dst?.name??(to==='8.8.8.8'?'the internet':to);
 if(!src)return {yes:false,say:`${from} is not on this map.`,path:[]};if(!dst&&!/^\d+(\.\d+){3}$/.test(to))return {yes:false,say:`${to} is not on this map.`,path:[]};
 const app=port?APP[port]:undefined,label=port?(app??`TCP ${port}`).toUpperCase():'';
 const d=diagnoseGoal(b,undefined,{kind:'reach',from:src.id,to:dst?dst.id:{ip:to},...(port?{port,proto:'tcp'}:{})}),f=d.faults[0];
 const ip=dst?hostAddressOf(dst).ip:to,far=dst?.id??b.devices.find(x=>Object.values(x.net?.loopbacks??{}).some(l=>l.ip===to))?.id;
 if(!ip||!hostAddressOf(src).ip)return {yes:d.ok,say:d.ok?`Yes. ${src.name} reaches ${name}.`:f?`No. ${f.title}.`:`No. ${src.name} gets no answer from ${name}.`,path:[],...(d.ok||!f?{}:{fault:f})};
 /* the packets themselves: where they went, and the first thing that stopped one */
 const rt=createNetRuntime() as unknown as {request:(b:Board,from:string,q:{app:string;target:string})=>{events:SimEvent[];app:{summary:string}};ping:(b:Board,from:string,to:string,o:{count:number})=>{events:SimEvent[]}};
 const r=app?rt.request(b,src.id,{app,target:ip}):rt.ping(b,src.id,ip,{count:4}),ev=r.events.filter(e=>e.kind!=='ARP'),cut=ev.findIndex(e=>e.action==='drop'&&!ROUTINE.test(e.reason??'')),cause=cut>=0?ev[cut]:undefined;
 const hops:{id:string;got:boolean}[]=[];for(const e of cause&&!d.ok?ev.slice(0,cut+1):ev){if(!at(b,e.device))continue;const l=hops.at(-1),got=e.action==='receive';if(l?.id===e.device)l.got||=got;else hops.push({id:e.device,got});}
 /* "there" = the far end received it; an access point that only passes its clients' traffic on has not */
 const seq=hops.map(h=>h.id),arrived=hops.map((h,i)=>h.id===far&&h.got?i:-1).filter(i=>i>=0),there=arrived.at(-1)??-1;
 const way=(end:number)=>seq.slice(Math.max(0,seq.lastIndexOf(src.id,end)),end+1),first=arrived[0]??-1,path=first>=0?way(first):way(seq.length-1);
 if(d.ok)return {yes:true,say:`Yes. ${src.name} reaches ${name}${label?` with ${label}`:''}.`,path};
 const m=/denied by ACL (\S+)(?: (?:line (\d+)|implicit deny) on (\S+) (?:in|out))?/.exec(cause?.reason??''),by=cause?at(b,cause.device):undefined;
 if(m&&by){const rule=by.net?.acls?.[m[1]]?.rules.find(q=>String(q.seq)===m[2]),blocker={device:by.id,list:m[1],...(m[3]?{where:m[3]}:{}),line:rule?ruleText(rule):'deny ip any any (the unwritten last line of every list)'};
  return there>=0&&by.id!==far?{yes:false,say:`No. ${src.name} reaches ${name}, but ${by.name} drops the answer on its way back.`,path:[...way(there),...seq.slice(there+1)],blocker}
   :{yes:false,say:`No. ${by.name} drops it before it gets anywhere near ${name}.`,path:way(seq.length-1),blocker};}
 const said='app' in r?(r as {app:{summary:string}}).app.summary:'';
 /* the far end answered: the network did its job, whatever the program there said */
 if(!cause&&/refused/i.test(said))return {yes:false,say:`No. ${name} answers, but it offers no ${SERVES[port!]}. The network is fine.`,path,answered:true};
 if(!cause&&/permission denied|authentication|login invalid/i.test(said))return {yes:true,say:`Yes. ${src.name} reaches ${name}, which asks for a login.`,path};
 const real=d.faults.find(x=>!x.evidence.some(e=>ROUTINE.test(e)));
 return {yes:false,say:real?`No. ${real.title}.`:by&&cause?.reason?`No. ${by.name}: ${cause.reason}.`:`No. ${src.name} gets no answer from ${name}.`,path:by?way(seq.length-1):path,...(real?{fault:real}:{})};
}
