/* Cable colouring for 2D and 3D. 'type' follows TIA-598 jacket colours for fibre; copper colours are a site convention (no standard); the other
   modes recolour by VLAN, link speed or health so a busy map can be read at a glance. */
import {carrier,type Board,type Cable} from './board.ts';
import {portProfile} from './switching.ts';
import {at} from './board.ts';

export type CableColorMode='type'|'vlan'|'speed'|'status';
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
export function cableColor(b:Board,c:Cable,mode:CableColorMode,speedG?:number):{color:string;dash?:string;label:string}{
 if(mode==='status'){const up=carrier(b,c);return up?{color:'#16a34a',label:'Link up'}:{color:'#dc2626',dash:'6 5',label:'Link down'};}
 if(mode==='vlan'){const v=cableVlan(b,c);return v.trunk?{color:'#111827',dash:'10 3 2 3',label:'802.1Q trunk'}:{color:vlanColor(v.vlan??1),label:`VLAN ${v.vlan??1}`};}
 if(mode==='speed'){const s=speedG??(c.media==='fiber'?10:1);const row=[...SPEED_COLOR].reverse().find(([g])=>s>=g)??SPEED_COLOR[0];return {color:row[1],label:row[2]};}
 const t=CABLE_TYPE_COLOR[c.type??c.media]??CABLE_TYPE_COLOR.copper;return {color:t.color,label:t.label};
}
export function cableLegendItems(b:Board,mode:CableColorMode):{color:string;dash?:string;label:string}[]{
 const seen=new Map<string,{color:string;dash?:string;label:string}>();
 for(const c of b.cables){const k=cableColor(b,c,mode);seen.set(k.label,k);}
 return [...seen.values()].sort((x,y)=>x.label.localeCompare(y.label,undefined,{numeric:true}));
}
