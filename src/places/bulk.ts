/* Add many devices to one switch in one go: named, cabled to free ports, put in a VLAN, addressed, and drawn in rings around it. */
import {MAX_CABLES,MAX_DEVICES,MAX_X,MAX_Y,MIN_X,MIN_Y,at,make,ports,type Board,type Device,type Kind} from '../board.ts';
import type {ApplianceModel} from '../references.ts';
import {acceptsCable,plugCable} from '../liveGuide.ts';
import {physicalPortForSlot} from '../physicalPorts.ts';
import {createNetRuntime} from '../net/engine.ts';
import {withBoardCache} from '../hardware.ts';
import {footprint,ringPlaces} from './ring.ts';

export const BULK_KINDS:{id:string;label:string;many:string;name:string;kind:Kind;model:ApplianceModel}[]=[
 {id:'pc',label:'PCs',many:'PCs',name:'PC',kind:'workstation',model:'optiplex-7010t'},
 {id:'laptop',label:'Laptops (wired)',many:'laptops',name:'LAPTOP',kind:'workstation',model:'precision-5680'},
 {id:'phone',label:'IP phones',many:'phones',name:'PHONE',kind:'phone',model:'cp-8841'},
 {id:'server',label:'Servers',many:'servers',name:'SERVER',kind:'server',model:'r660'}];
/** Copper ports of a switch that are free and on. */
export function freeCopper(b:Board,sw:string):string[]{const d=at(b,sw);if(!d)return [];const used=new Set(b.cables.flatMap(c=>[c.a,c.b]).filter(e=>e.device===sw).map(e=>e.port));
 return ports(d).filter(p=>!used.has(p)&&!d.disabled.includes(p)&&String(physicalPortForSlot(d,p)?.connector)==='RJ45'&&d.portProfiles?.[p]?.mode!=='trunk'&&!d.net?.ifaces?.[p]?.routed&&!d.net?.ifaces?.[p]?.channelGroup&&acceptsCable(b,{device:sw,port:p},'cat6-ethernet').ok);}
/** VLANs worth offering on a switch: its own database, with their names. */
export const vlansOf=(b:Board,sw:string):{id:number;name:string}[]=>Object.entries(at(b,sw)?.net?.vlans??{}).map(([v,name])=>({id:Number(v),name})).filter(v=>v.id!==1).sort((a,z)=>a.id-z.id);
/** What the switch already serves: the VLAN and the room most of its devices are in, so "more of the same" is the default. */
export function usualOn(b:Board,sw:string):{vlan?:number;zone?:string}{const d=at(b,sw),vl=new Map<number,number>(),zn=new Map<string,number>(),add=<K,>(m:Map<K,number>,k:K)=>m.set(k,(m.get(k)??0)+1);
 for(const c of b.cables){const me=c.a.device===sw?c.a:c.b.device===sw?c.b:undefined;if(!me)continue;const x=at(b,(me===c.a?c.b:c.a).device);if(!x||!['workstation','phone','server','ap'].includes(x.kind))continue;const p=d?.portProfiles?.[me.port];if(p?.mode==='access')add(vl,p.vlan);if(x.zone&&x.site===d?.site)add(zn,x.zone);}
 const top=<K,>(m:Map<K,number>)=>[...m].sort((x,y)=>y[1]-x[1])[0]?.[0];return {...(top(vl)!==undefined?{vlan:top(vl)}:{}),...(top(zn)!==undefined?{zone:top(zn)}:{})};}
export type BulkResult={board:Board;ids:string[];/** how many got an address by DHCP */leased:number;message:string};
export function bulkAdd(b0:Board,o:{hub:string;what:string;count:number;vlan:number;zone?:string}):BulkResult|{error:string}{
 const hub=at(b0,o.hub),k=BULK_KINDS.find(x=>x.id===o.what);if(!hub||hub.kind!=='switch'||!k)return {error:'Pick a switch first.'};
 if(!hub.power)return {error:`${hub.name} is switched off. Switch it on first.`};
 /* ports nobody has set up go first; one already in another VLAN is used only when nothing else is left */
 const own=(p:string)=>{const q=hub.portProfiles?.[p];return q?.mode==='access'&&q.vlan!==o.vlan&&q.vlan!==1?1:0;},free=freeCopper(b0,o.hub).sort((x,y)=>own(x)-own(y)),n=Math.floor(o.count);if(!(n>=1))return {error:'Choose how many to add.'};
 if(!free.length)return {error:`${hub.name} has no free copper port.`};if(n>free.length)return {error:`${hub.name} has ${free.length} free copper port${free.length===1?'':'s'}. Add ${free.length} here and the rest on another switch.`};
 if(b0.devices.length+n>MAX_DEVICES)return {error:`This map holds ${MAX_DEVICES} devices; there is room for ${MAX_DEVICES-b0.devices.length} more.`};
 if(b0.cables.length+n>MAX_CABLES)return {error:`This map holds ${MAX_CABLES} cables; there is room for ${MAX_CABLES-b0.cables.length} more.`};
 const names=new Set(b0.devices.map(d=>d.name.toLowerCase())),last=b0.devices.reduce((m,d)=>{const q=new RegExp(`^${k.name}-(\\d+)$`,'i').exec(d.name);return q?Math.max(m,Number(q[1])):m;},0),ids:string[]=[];let i=last;
 const fresh=Array.from({length:n},(_,j):Device=>{do i++;while(names.has(`${k.name}-${String(i).padStart(2,'0')}`.toLowerCase()));const d:Device={...make(k.kind,b0.devices.length+j),name:`${k.name}-${String(i).padStart(2,'0')}`,modelKey:k.model,vlan:o.vlan,net:{host:{mode:'dhcp'}},...(hub.site?{site:hub.site,...(o.zone??hub.zone?{zone:o.zone??hub.zone}:{})}:{})};ids.push(d.id);return d;});
 // places: rings around the switch, skipping any spot another device already uses
 const box=fresh.map(footprint).reduce((a,x)=>({w:Math.max(a.w,x.w),h:Math.max(a.h,x.h)}),{w:0,h:0}),taken=b0.devices.filter(d=>d.id!==hub.id).map(d=>({x:d.x,y:d.y,...footprint(d)}));
 let spots:{x:number;y:number}[]=[];for(let want=n;want<=n+4*b0.devices.length+200;want=Math.ceil(want*1.6)+4){spots=ringPlaces(want,box,footprint(hub)).at.map(p=>({x:hub.x+p.x,y:hub.y+p.y})).filter(p=>p.x>=MIN_X&&p.x<=MAX_X&&p.y>=MIN_Y&&p.y<=MAX_Y&&!taken.some(t=>Math.abs(t.x-p.x)<(t.w+box.w)/2+12&&Math.abs(t.y-p.y)<(t.h+box.h)/2+12));if(spots.length>=n)break;}
 if(spots.length<n)return {error:'There is no free space around this switch. Move it to an open part of the map and try again.'};
 fresh.forEach((d,j)=>Object.assign(d,spots[j]));
 let b:Board={...b0,devices:[...b0.devices,...fresh]};
 for(let j=0;j<n;j++){const d=fresh[j],p=ports(d).find(q=>String(physicalPortForSlot(d,q)?.connector)==='RJ45')??ports(d)[0],r=plugCable(b,{device:d.id,port:p},{device:hub.id,port:free[j]},'cat6-ethernet');if(!r.board)return {error:`${d.name} could not be cabled: ${r.reason}`};b=r.board;}
 b={...b,devices:b.devices.map(d=>d.id===hub.id?{...d,portProfiles:{...d.portProfiles,...Object.fromEntries(free.slice(0,n).map(p=>[p,{mode:'access' as const,vlan:o.vlan}]))}}:d)};
 // addresses: ask the network's own DHCP server, one after another, so no two get the same
 const rt=createNetRuntime();let leased=0;
 for(const id of ids){const r=withBoardCache(b,()=>rt.dhcpRenew(b,id));if(!r.result.ok)break;b=r.board;leased++;}
 const who=`${n} ${n===1?k.many.replace(/s$/,''):k.many}`;
 return {board:b,ids,leased,message:`${who} added to ${hub.name} in VLAN ${o.vlan}. ${leased===n?`${n===1?'It has an address':'All have an address'} from DHCP.`:leased?`${leased} got an address; the DHCP pool is full.`:'No DHCP server answers in this VLAN yet, so they have no address.'}`};
}
