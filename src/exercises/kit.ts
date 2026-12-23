/* Shared building blocks for guided exercises: deterministic topology builders, small read-only check
   helpers and the registry type for programmatic 'ui' solutions (used by tests and "Show me" buttons).
   Nothing here mutates a Board passed in; builders return parseBoard-validated boards. */
import {LAYOUT_REV} from '../boardMigrate.ts';
import {portDisplayName} from '../portNames.ts';
import {parseBoard,CABLE_TYPES,at,ports,type Board,type Cable,type CableType,type Device,type Rack} from '../board.ts';
import {linkDetail} from '../hardware.ts';
import {portProfile} from '../switching.ts';
import {realPortName} from '../references.ts';
import {plugCable} from '../liveGuide.ts';
import {createNetRuntime,routesFor,type AppRequest} from '../net/engine.ts';
import {metaPodPreset} from '../presets.ts';
import type {NetConfig,RouteEntry} from '../net/types.ts';
import type {CheckResult,Exercise} from './types.ts';
import type {OpticKind} from '../hardware.ts';

export type UiSolver=(b:Board)=>Board;
/** An exercise plus programmatic equivalents of its 'ui' solution steps, keyed by task id. */
export type ExerciseModule={exercise:Exercise;ui?:Record<string,UiSolver>};

const DEFAULT_MODEL:Partial<Record<Device['kind'],Device['modelKey']>>={switch:'c9300-48p',router:'c8300-2n2s-4t2x'};
/** A device with a stable id (exercise boards must be deterministic). */
export function dev(id:string,kind:Device['kind'],name:string,x:number,y:number,o:Partial<Device>={}):Device{
 const m=DEFAULT_MODEL[kind];
 return {id,kind,name,x,y,power:true,vlan:1,rack:'',unit:1,disabled:[],...(m?{modelKey:m}:{}),...o};
}
export const host=(id:string,name:string,x:number,y:number,ip?:string,mask='255.255.255.0',gateway?:string,o:Partial<Device>={}):Device=>
 dev(id,'workstation',name,x,y,{...(ip?{net:{host:{mode:'static',ip,mask,...(gateway?{gateway}:{})}}}:{net:{host:{mode:'dhcp'}}}),...o});
export const wire=(id:string,a:string,pa:string,z:string,pz:string,type:CableType):Cable=>({id,a:{device:a,port:pa},b:{device:z,port:pz},media:CABLE_TYPES[type].media,type});
/** Build and validate (throws on an invalid board, so a broken setup fails loudly in tests). */
export function board(devices:Device[],cables:Cable[]=[],racks:Rack[]=[]):Board{
 return parseBoard(JSON.stringify({version:1,layoutRev:LAYOUT_REV,devices,racks,cables}));
}

// ---------------------------------------------------------------- check helpers
export const pass=(detail?:string):CheckResult=>({ok:true,...(detail?{detail}:{})});
export const fail=(detail:string):CheckResult=>({ok:false,detail});
/** First failing result wins; all pass → ok. */
export function all(...rs:(()=>CheckResult)[]):CheckResult{for(const r of rs){const x=r();if(!x.ok)return x;}return pass();}
/** Collects every problem so the learner sees what is still wrong. */
export function problems(list:(string|false|undefined|null|'')[]):CheckResult{const p=list.filter(Boolean) as string[];return p.length?fail(p.join(' ')):pass();}
export const D=(b:Board,id:string):Device|undefined=>at(b,id);
export const net=(b:Board,id:string):NetConfig=>at(b,id)?.net??{};
export const pname=(b:Board,id:string,port:string)=>{const d=at(b,id);return d?`${d.name} ${portDisplayName(d,port)}`:port;};
export const cableOn=(b:Board,id:string,port:string)=>b.cables.find(c=>(c.a.device===id&&c.a.port===port)||(c.b.device===id&&c.b.port===port));
export const cableBetween=(b:Board,a:string,z:string)=>b.cables.filter(c=>(c.a.device===a&&c.b.device===z)||(c.a.device===z&&c.b.device===a));
/** Engine reasons name simulator slots ("ASW1 Fo1"); show the real port names instead. */
function friendly(b:Board,c:Cable,text:string):string{
 for(const e of [c.a,c.b]){const d=at(b,e.device);if(d)text=text.split(`${d.name} ${e.port}`).join(`${d.name} ${portDisplayName(d,e.port)}`);}
 return text;
}
/** Why this port has no working link ('' when the link is up and not shut). */
export function linkProblem(b:Board,id:string,port:string):string{
 const d=at(b,id);if(!d)return `${id} is missing.`;
 const c=cableOn(b,id,port);if(!c)return `${pname(b,id,port)} has no cable.`;
 if(d.disabled.includes(port))return `${pname(b,id,port)} is administratively down (shutdown).`;
 const l=linkDetail(b,c);if(!l.up)return friendly(b,c,l.reason);
 const o=c.a.device===id?c.b:c.a,od=at(b,o.device);if(od?.disabled.includes(o.port))return `${pname(b,o.device,o.port)} is administratively down (shutdown).`;
 return '';
}
export const profile=(b:Board,id:string,port:string)=>{const d=at(b,id);return d?portProfile(d,port):undefined;};
export function accessProblem(b:Board,id:string,port:string,vlan:number):string{
 const d=at(b,id),p=d&&d.portProfiles?.[port];
 if(!p||p.mode!=='access')return `${pname(b,id,port)} is not statically set to switchport mode access.`;
 return p.vlan===vlan?'':`${pname(b,id,port)} is in VLAN ${p.vlan}, not VLAN ${vlan}.`;
}
export function trunkProblem(b:Board,id:string,port:string,need:number[],native?:number):string{
 const d=at(b,id),p=d?.portProfiles?.[port];
 if(!p||p.mode!=='trunk')return `${pname(b,id,port)} is not in switchport mode trunk.`;
 const miss=need.filter(v=>!p.allowed.includes(v));
 if(miss.length)return `${pname(b,id,port)} trunk does not allow VLAN ${miss.join(', ')}.`;
 const nv=d?.net?.ifaces?.[port]?.nativeVlan??1;
 if(native!==undefined&&nv!==native)return `${pname(b,id,port)} native VLAN is ${nv}, expected ${native}.`;
 return '';
}
export const hasRoute=(b:Board,id:string,prefix:string,code?:RouteEntry['code']|RouteEntry['code'][])=>routesFor(b,id).filter(r=>r.prefix===prefix&&(!code||(Array.isArray(code)?code.includes(r.code):r.code===code)));
/** Reachability on a throw-away runtime so the learner's ARP/MAC caches are never warmed by a check. */
export function reach(b:Board,from:string,ip:string):boolean{
 const r=createNetRuntime().ping(b,from,ip,{count:5});
 return Boolean(r.replies?.some(x=>x.type==='echo-reply')??r.ok);
}

// ---------------------------------------------------------------- ui solver helpers
export function patch(b:Board,id:string,fn:(d:Device)=>Device):Board{return {...b,devices:b.devices.map(d=>d.id===id?fn(structuredClone(d)):d)};}
export function plug(b:Board,a:string,pa:string,z:string,pz:string,type:CableType):Board{
 const r=plugCable(b,{device:a,port:pa},{device:z,port:pz},type);
 if(!r.board)throw new Error(`plug ${a}:${pa} ↔ ${z}:${pz} (${type}) failed: ${r.reason}`);
 return r.board;
}
export const unplug=(b:Board,id:string,port:string):Board=>({...b,cables:b.cables.filter(c=>!((c.a.device===id&&c.a.port===port)||(c.b.device===id&&c.b.port===port)))});
export const seat=(b:Board,id:string,port:string,optic:OpticKind):Board=>patch(b,id,d=>({...d,optics:{...d.optics,[port]:optic}}));
export const setHost=(b:Board,id:string,h:NonNullable<NetConfig['host']>):Board=>patch(b,id,d=>({...d,net:{...d.net,host:h}}));
export {ports,realPortName};

// ---------------------------------------------------------------- OCP pod with stable ids
/** metaPodPreset() with deterministic ids: devices by short hostname (rsw001, fsw003, node101…), racks rk-net/rk-001/rk-002. */
export function fixedPod():Board{
 const p=metaPodPreset(),map=new Map<string,string>();
 for(const d of p.devices)map.set(d.id,d.name.split('.')[0]);
 p.racks.forEach((r,i)=>map.set(r.id,i===0?'rk-net':`rk-00${i}`));
 const devices=p.devices.map(d=>({...d,id:map.get(d.id)!,y:d.y+40,rack:map.get(d.rack)??d.rack}));
 const racks=p.racks.map(r=>({...r,id:map.get(r.id)!}));
 const cables=p.cables.map((c,i)=>({...c,id:`cab-${i+1}`,a:{...c.a,device:map.get(c.a.device)!},b:{...c.b,device:map.get(c.b.device)!}}));
 return board(devices,cables,racks);
}

// ---------------------------------------------------------------- config / service helpers (robust to storage shape)
import {runningConfig} from '../cli/ios.ts';
import {runHostCommand} from '../hostShell.ts';
import {runLiveCli,initialCli} from '../manage.ts';
/** IOS running-config text of a device ('' if missing). Checks match on this so they survive NetConfig field renames. */
export const runCfg=(b:Board,id:string):string=>{const d=at(b,id);if(!d)return '';try{return runningConfig(d);}catch{return '';}};
/** Output of a privileged-EXEC CLI command (e.g. a show) on a throw-away runtime: the board is untouched. */
export const cliOut=(b:Board,id:string,line:string):string=>{try{return runLiveCli(b,id,initialCli,line,createNetRuntime()).output;}catch(e){return String(e);}};
/** Output of a host command on a throw-away runtime (the board and the learner's caches are untouched). */
export const hostOut=(b:Board,id:string,line:string):string=>{try{return runHostCommand(b,createNetRuntime(),id,line).output;}catch(e){return String(e);}};
/** Application request (rt.request: dns/http/https/ssh/telnet/ntp/snmp/syslog/tftp/ftp) on a throw-away runtime. */
export function svc(b:Board,from:string,app:AppRequest['app'],target:string,extra:Omit<AppRequest,'app'|'target'>={}):{ok:boolean;detail:string}{
 try{const rt=createNetRuntime();let r=rt.request(b,from,{app,target,...extra});
  // first packets can be dropped while each router hop resolves ARP (IOS behaviour); retry on the same scratch runtime
  for(let i=0;i<3&&!r.app?.ok&&/ARP/.test(r.app?.summary??'');i++)r=rt.request(b,from,{app,target,...extra});
  return {ok:Boolean(r.app?.ok),detail:r.app?.summary??r.reason??''};}catch(e){return {ok:false,detail:String(e)};}
}
