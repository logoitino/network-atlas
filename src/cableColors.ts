/* Cable colouring for 2D and 3D. 'type' follows TIA-598 jacket colours for fibre; copper colours are a site convention (no standard); the other
   modes recolour by VLAN, link speed or health so a busy map can be read at a glance. */
import {carrier,type Board,type Cable} from './board.ts';
import {portProfile} from './switching.ts';
import {at} from './board.ts';
import {hostAddressOf} from './net/topology.ts';

export type CableColorMode='type'|'vlan'|'subnet'|'vrf'|'speed'|'status';
export const CABLE_TYPE_COLOR:Record<string,{color:string;label:string}>={
 'cat6-ethernet':{color:'#2563eb',label:'Cat6 copper (blue · site convention — copper has no standard colour)'},
 'cat6a-ethernet':{color:'#7c3aed',label:'Cat6A copper (violet · site convention)'},
 'om4-lc-lc':{color:'#06b6d4',label:'OM4 multimode (aqua, TIA-598; erika violet also used)'},
 'om3-lc-lc':{color:'#22d3ee',label:'OM3 multimode (aqua, TIA-598)'},
 'om5-lc-lc':{color:'#84cc16',label:'OM5 wideband multimode (lime green, TIA-598)'},
 'os2-lc-lc':{color:'#eab308',label:'OS2 single-mode (yellow, TIA-598)'},
 'os2-sc-apc':{color:'#eab308',label:'OS2 SC/APC drop (yellow jacket, green APC connectors)'},
 'os2-armored-osp':{color:'#1f2937',label:'OS2 armoured outside plant (black jacket)'},
 'mpo12-om4':{color:'#0ea5b7',label:'MPO-12 OM4 trunk (aqua, TIA-598)'},
 'mpo12-om4-apc':{color:'#0ea5b7',label:'MPO-12 APC OM4 trunk (aqua jacket, green APC connectors)'},
 'mpo24-om4':{color:'#0ea5b7',label:'MPO-24 OM4 trunk (aqua, TIA-598)'},
 'mpo12-om5':{color:'#65a30d',label:'MPO-12 OM5 trunk (lime green)'},
 'mpo12-os2':{color:'#eab308',label:'MPO-12 OS2 trunk (yellow, TIA-598)'},
 'sfp28-dac':{color:'#1f2937',label:'SFP28 DAC twinax (black)'},
 'qsfp28-dac':{color:'#374151',label:'QSFP28 DAC (black)'},
 'qsfp56-dac':{color:'#4b5563',label:'QSFP56 DAC (charcoal)'},
 'qsfpdd-dac':{color:'#111827',label:'QSFP-DD DAC (black)'},
 'qsfp28-aoc':{color:'#0e7490',label:'QSFP28 AOC (aqua jacket, OM3/OM4 inside)'},
 copper:{color:'#2563eb',label:'Copper'},fiber:{color:'#06b6d4',label:'Fiber'},
};
/* Golden-angle hues: neighbouring VLAN numbers (10, 20, 30…) get clearly different colours. */
export const vlanColor=(v:number)=>v===1?'#64748b':`hsl(${Math.round((v*137.508)%360)} 72% 42%)`;
export const SPEED_COLOR:[number,string,string][]=[[1,'#94a3b8','≤1G'],[10,'#2563eb','10G'],[25,'#0891b2','25G'],[100,'#9333ea','100G'],[200,'#db2777','200G'],[400,'#ea580c','400G'],[800,'#b91c1c','800G'],[1600,'#7f1d1d','1.6T']];

function cableVlan(b:Board,c:Cable):{vlan?:number;trunk:boolean}{
 for(const e of [c.a,c.b]){const d=at(b,e.device);if(d?.kind==='switch'){const p=portProfile(d,e.port);if(p.mode==='trunk')return {trunk:true};return {vlan:p.vlan,trunk:false};}}
 const d=at(b,c.a.device)??at(b,c.b.device);return {vlan:d?.vlan,trunk:false};
}
/* v49: colour by VLAN / subnet / VRF from ONE colour-blind-safe palette (Okabe–Ito + Tol) with a dash pattern as a second cue;
   each distinct value on the board gets the next palette slot (sorted), so the map, the legend and 3D agree. */
export const SEG_PALETTE=['#0072B2','#E69F00','#009E73','#CC79A7','#D55E00','#56B4E9','#332288','#117733','#882255','#999933','#44AA99','#AA4499'];
export const SEG_DASH=['','8 3','2 3','10 3 2 3','5 5','1 3','12 4','4 2 1 2'];
export const segStyle=(i:number)=>({color:SEG_PALETTE[i%SEG_PALETTE.length],dash:SEG_DASH[Math.floor(i/SEG_PALETTE.length)%SEG_DASH.length]||undefined});
const ip2n=(ip:string)=>ip.split('.').reduce((a,x)=>(a*256+(Number(x)&255))>>>0,0),n2ip=(n:number)=>[24,16,8,0].map(k=>(n>>>k)&255).join('.');
const prefixLen=(mask:string)=>ip2n(mask).toString(2).replace(/0+$/,'').length;
function netOf(ip?:string,mask?:string):string|undefined{if(!ip||!mask||!/^\d+\.\d+\.\d+\.\d+$/.test(ip)||!/^\d+\.\d+\.\d+\.\d+$/.test(mask))return;const m=ip2n(mask);return `${n2ip((ip2n(ip)&m)>>>0)}/${prefixLen(mask)}`;}
type IfV={ip?:string;mask?:string;vrf?:string};
/** the subnet a cable carries: an addressed end (routed port / host NIC), else the access VLAN's SVI subnet, else "VLAN n" */
export function cableSubnet(b:Board,c:Cable):string{
 for(const e of [c.a,c.b]){const d=at(b,e.device);if(!d)continue;const i=(d.net?.ifaces?.[e.port]??{}) as IfV;const n=netOf(i.ip,i.mask);if(n)return n;
  if(d.kind==='workstation'||d.kind==='server'||d.kind==='phone'||d.kind==='ap'){const h=hostAddressOf(d);const hn=netOf(h.ip,h.mask);if(hn)return hn;}}
 const v=cableVlan(b,c);if(v.trunk)return '802.1Q trunk';if(v.vlan){for(const d of b.devices){const svi=d.net?.svis?.[String(v.vlan)];const n=netOf(svi?.ip,svi?.mask);if(n)return n;}return `VLAN ${v.vlan}`;}
 return 'Unaddressed';
}
/** the VRF a cable's routed ends sit in ("global" when none) */
export function cableVrf(b:Board,c:Cable):string{for(const e of [c.a,c.b]){const d=at(b,e.device);const v=(d?.net?.ifaces?.[e.port] as IfV|undefined)?.vrf;if(v)return v;}return 'global (default VRF)';}
const segCache=new WeakMap<Board,Map<string,string[]>>();
function segIndex(b:Board,mode:'vlan'|'subnet'|'vrf',key:string):number{let m=segCache.get(b);if(!m){m=new Map();segCache.set(b,m);}
 let keys=m.get(mode);if(!keys){const set=new Set<string>();for(const c of b.cables)set.add(mode==='vlan'?String(cableVlan(b,c).vlan??1):mode==='subnet'?cableSubnet(b,c):cableVrf(b,c));keys=[...set].sort((x,y)=>x.localeCompare(y,undefined,{numeric:true}));m.set(mode,keys);}
 return Math.max(0,keys.indexOf(key));}
export function cableColor(b:Board,c:Cable,mode:CableColorMode,speedG?:number):{color:string;dash?:string;label:string}{
 if(mode==='subnet'){const k=cableSubnet(b,c);if(k==='802.1Q trunk')return {color:'#111827',dash:'10 3 2 3',label:'802.1Q trunk (several subnets)'};return {...segStyle(segIndex(b,'subnet',k)),label:k};}
 if(mode==='vrf'){const k=cableVrf(b,c);return {...segStyle(segIndex(b,'vrf',k)),label:`VRF ${k}`};}
 if(mode==='status'){const up=carrier(b,c);return up?{color:'#16a34a',label:'Link up'}:{color:'#dc2626',dash:'6 5',label:'Link down'};}
 if(mode==='vlan'){const v=cableVlan(b,c);return v.trunk?{color:'#111827',dash:'10 3 2 3',label:'802.1Q trunk (tagged · several VLANs)'}:{...segStyle(segIndex(b,'vlan',String(v.vlan??1))),label:`VLAN ${v.vlan??1}`};}
 if(mode==='speed'){const s=speedG??(c.media==='fiber'?10:1);const row=[...SPEED_COLOR].reverse().find(([g])=>s>=g)??SPEED_COLOR[0];return {color:row[1],label:row[2]};}
 const t=CABLE_TYPE_COLOR[c.type??c.media]??CABLE_TYPE_COLOR.copper;return {color:t.color,label:t.label};
}
export function cableLegendItems(b:Board,mode:CableColorMode):{color:string;dash?:string;label:string}[]{
 const seen=new Map<string,{color:string;dash?:string;label:string}>();
 for(const c of b.cables){const k=cableColor(b,c,mode);seen.set(k.label,k);}
 return [...seen.values()].sort((x,y)=>x.label.localeCompare(y.label,undefined,{numeric:true}));
}
