/* Set or clear a switch's bridge priority the way its own CLI does (backlog B3): the Config tab field, the stp-root-access fault and its
   undo all go through here, so each stores exactly what the typed line stores (checker B1 rule) and the running-config shows the line
   that put it there. Before, the field and the fault wrote a switch-wide `stp.priority` that IOS / NX-OS / EOS never print: the engine
   elected on it, but nothing a learner could read or type showed or removed it.
   Per OS, matching each parser (ios.ts, v34b.ts, aruba.ts, junos.ts, firewall.ts):
   IOS / NX-OS / EOS rapid-pvst → `spanning-tree vlan(-id) 1-4094 priority P` (stpVlan; NX-OS keeps its usable VLANs);
   EOS MSTP → `spanning-tree mst 0 priority P` (mst.priority['0']); AOS-CX MSTP → `spanning-tree priority P/4096` (stp.priority);
   AOS-CX rpvst → `spanning-tree vlan <its VLANs> priority P/4096` (stpVlan); Junos → `set protocols rstp bridge-priority Pk`
   (stp.priority + mode); FortiSwitchOS → instance 0 `set priority P`; UniFi → its Settings step (stp.priority). */
import type {Board,Device} from '../board.ts';
import type {NetConfig} from './types.ts';
import {flavorOf} from '../cli/common.ts';
import {stpIsMst,stpPriority} from './topology.ts';
import {specFor} from '../specs/index.ts';

export type StpSet={net:NetConfig;/** the lines that store it, in the switch's own syntax (inside config mode) or its GUI step */lines:string[];gui?:boolean};
const ALL=Array.from({length:4094},(_,i)=>i+1);
/* NX-OS takes a range across its reserved VLANs and keeps only the usable ones (ios.ts stpUsable) */
const usable=(d:Device)=>{if(flavorOf(d)!=='nxos')return ALL;const res=specFor(d)?.reservedVlans??[[3968,4095]];return ALL.filter(v=>!res.some(([a,z])=>v>=a&&v<=z));};
/* AOS-CX rpvst runs a limited number of VLAN instances, so the line lists the switch's own VLANs (as the build plan types them) */
const cxVlans=(d:Device)=>[...new Set([1,...Object.keys(d.net?.vlans??{}).map(Number)])].sort((a,z)=>a-z);
/** The form for `prio` (a multiple of 4096, 0-61440), or the `no` form when undefined; undefined for a switch with no modelled CLI
    priority (FBOSS runs no spanning tree, NVOS switch trays and Cumulus here store none). */
/** Junos: does this board's design run VSTP (per-VLAN priorities on a Junos switch, the dual-ISP Juniper distribution pair)? Then a
    priority belongs in VSTP: an RSTP bridge priority does not take part in a VSTP VLAN's election (checker round 1) */
export const junosVstp=(b:Board)=>b.devices.some(x=>x.kind==='switch'&&flavorOf(x)==='junos'&&Object.keys(x.net?.stpVlan??{}).length>0);
/** Junos VLAN names as junos.ts prints them in `set protocols vstp vlan <name>`: VLAN 1 is the factory `default` */
export const junosVlanName=(d:Device,v:number)=>d.net?.vlans?.[String(v)]??(v===1?'default':`vlan${v}`);
/* Junos writes 0 as `0` (it takes 0 or 4k…60k), every other priority in k */
const jk=(p:number)=>p===0?'0':`${p/1024}k`;
export function stpPrioritySet(d:Device,prio:number|undefined,o:{vstp?:boolean}={}):StpSet|undefined{
 const f=String(flavorOf(d)),n:NetConfig=structuredClone(d.net??{}),P=prio;
 const perVlan=(vs:number[],v:number|undefined)=>{const m={...(n.stpVlan??{})};for(const x of vs)if(v===undefined)delete m[String(x)];else m[String(x)]=v;n.stpVlan=m;};
 const swPrio=(v:number|undefined,extra:Partial<NonNullable<NetConfig['stp']>>={})=>{const s={...(n.stp??{}),...extra};if(v===undefined)delete s.priority;else s.priority=v;n.stp=s;};
 /* MST bridges (EOS default; IOS / NX-OS after `spanning-tree mode mst`) elect on MST 0: a per-VLAN priority does nothing there */
 if((f==='ios'||f==='nxos')&&!stpIsMst(d)||(f==='eos'&&!stpIsMst(d))){const k=f==='eos'?'vlan-id':'vlan';perVlan(usable(d),P);return {net:n,lines:[P===undefined?`no spanning-tree ${k} 1-4094 priority`:`spanning-tree ${k} 1-4094 priority ${P}`]};}
 if(f==='eos'||f==='ios'||f==='nxos'){const pr={...(n.mst?.priority??{})};if(P===undefined)delete pr['0'];else pr['0']=P;n.mst={instances:{},...(n.mst??{}),priority:pr};return {net:n,lines:[P===undefined?'no spanning-tree mst 0 priority':`spanning-tree mst 0 priority ${P}`]};}
 if(f==='aruba'){if(stpIsMst(d)){swPrio(P);return {net:n,lines:[P===undefined?'no spanning-tree priority':`spanning-tree priority ${P/4096}`]};}
  const vs=cxVlans(d);perVlan(vs,P);return {net:n,lines:[P===undefined?`no spanning-tree vlan ${vs.join(',')} priority`:`spanning-tree vlan ${vs.join(',')} priority ${P/4096}`]};}
 if(f==='junos'){
  /* a switch already running VSTP, or one in a VSTP design: one `vstp vlan` line per VLAN it has (junos.ts stores stpVlan) */
  if(o.vstp??Object.keys(d.net?.stpVlan??{}).length>0){const vs=[...new Set([1,...Object.keys(d.net?.vlans??{}).map(Number),...Object.keys(d.net?.stpVlan??{}).map(Number)])].sort((a,z)=>a-z);perVlan(vs,P);
   return {net:n,lines:vs.map(v=>P===undefined?`delete protocols vstp vlan ${junosVlanName(d,v)} bridge-priority`:`set protocols vstp vlan ${junosVlanName(d,v)} bridge-priority ${jk(P)}`)};}
  swPrio(P,P===undefined?{}:{mode:'rapid-pvst'});return {net:n,lines:[P===undefined?'delete protocols rstp bridge-priority':`set protocols rstp bridge-priority ${jk(P)}`]};} /* junos.ts stores the mode with the priority */
 if(f==='fortios'&&d.kind==='switch'){swPrio(P);return {net:n,lines:['config switch stp instance',' edit "0"',P===undefined?'  unset priority':`  set priority ${P}`,' next','end']};}
 if(f==='unifi'){swPrio(P);return {net:n,lines:[`Devices › ${d.name} › Settings › Spanning Tree › Priority ${P??32768}`],gui:true};}
 return undefined;}
/** The lines as a fix types them from the switch prompt (privileged on IOS / EOS, as the Doctor's other fixes start): config mode in,
    commit / end out. FortiSwitchOS lines carry their own `config … end`. */
export function stpCfgLines(d:Device,lines:string[]):string[]{const f=String(flavorOf(d));return f==='junos'?['configure',...lines,'commit and-quit']:f==='fortios'?lines:['configure terminal',...lines,'end'];}
/** Does this switch have a modelled priority line (the Config tab shows the field only then)? Cheap: no state is built. */
export const hasStpPriority=(d:Device)=>{const f=String(flavorOf(d));return d.kind==='switch'&&['ios','nxos','eos','aruba','junos','fortios','unifi'].includes(f);};
/** The priority the switch elects with for VLAN 1 (its MST 0 / CIST on an MST bridge), and whether something set it: what the
    Config tab shows, so a hidden value from an old save is visible rather than a blank 32768. */
export function stpShown(d:Device,b?:Board):{prio:number;configured:boolean;scope:string}{const p=stpPriority(d,1,undefined,b),f=String(flavorOf(d)); /* with the board: what the election uses (Junos RSTP-only in a VSTP VLAN bids the default) */
 return {prio:p.prio,configured:p.prio!==32768||(p.mst?d.net?.mst?.priority?.['0']!==undefined||d.net?.stp?.priority!==undefined:d.net?.stpVlan?.['1']!==undefined||d.net?.stp?.priority!==undefined),
  scope:p.mst?(f==='aruba'?'MSTP: the CIST (every VLAN not mapped to an instance)':'MSTP: MST instance 0 (every VLAN not mapped to an instance)'):f==='junos'?(Object.keys(d.net?.stpVlan??{}).length?'VSTP: every VLAN':'RSTP: the whole switch'):'Rapid PVST+: every VLAN'};}
