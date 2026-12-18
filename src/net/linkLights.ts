/* Link lights (Packet Tracer parity, made truthful): a small light at each end of a cable, the way the port LED on the
   real box would read it. Green = link up and forwarding; amber = link up but STP keeps the port from forwarding (blocking
   or still learning in every VLAN it carries); red = no link (cable down, port shut, far end dead). Pure: Builder passes
   the link verdict and the STP rows, the map draws. */
import type {StpPortRole} from './types.ts';

export type LightColour='green'|'amber'|'red';
export type EndLight={colour:LightColour;why:string};
export type EndInput={device:string;port:string;name:string;adminDown?:boolean;passive?:boolean};

const strip=(p:string)=>p.replace(/\/\d$/,'');
/** STP rows indexed by device|port and device|cage, built once per STP run (the map asks for two ends per cable per frame). */
export type StpIndex={exact:Map<string,StpPortRole[]>;cage:Map<string,StpPortRole[]>};
const indexCache=new WeakMap<readonly StpPortRole[],StpIndex>();
export function indexStp(rows:readonly StpPortRole[]):StpIndex{
 const hit=indexCache.get(rows);if(hit)return hit;const exact=new Map<string,StpPortRole[]>(),cage=new Map<string,StpPortRole[]>();
 const push=(m:Map<string,StpPortRole[]>,k:string,r:StpPortRole)=>{const l=m.get(k);if(l)l.push(r);else m.set(k,[r]);};
 for(const r of rows){push(exact,`${r.device}|${r.port}`,r);push(cage,`${r.device}|${strip(r.port)}`,r);}
 const ix={exact,cage};indexCache.set(rows,ix);return ix;
}
/** STP rows for one port, matched the way the engine names ports (a breakout lane /N maps to its cage; a lane's own rows win). */
export function stpRowsFor(rows:readonly StpPortRole[],device:string,port:string):StpPortRole[]{
 const ix=indexStp(rows);return ix.exact.get(`${device}|${port}`)??ix.cage.get(`${device}|${strip(port)}`)??[];
}

/** The light at one end. `up` is the cable's link verdict; `reason` explains a down link. */
export function endLight(end:EndInput,up:boolean,reason:string,rows:readonly StpPortRole[]):EndLight|undefined{
 if(end.passive)return undefined; /* a patch panel or keystone has no LED */
 if(end.adminDown)return {colour:'red',why:`${end.name} is shut down (administratively down).`};
 if(!up)return {colour:'red',why:reason?`No link: ${reason.replace(/\.$/,'')}.`:'No link.'};
 const mine=stpRowsFor(rows,end.device,end.port);
 if(mine.length&&mine.every(r=>r.state!=='forwarding')){
  const learning=mine.some(r=>r.state==='learning'),vl=[...new Set(mine.map(r=>r.vlan))].sort((a,b)=>a-b);
  return {colour:'amber',why:`${end.name}: link up, but spanning tree ${learning?'is still learning':'blocks this port'} (${mine[0].role} port, VLAN${vl.length>1?'s':''} ${vl.join(', ')}) — no frames forwarded, so the loop stays broken.`};
 }
 const blocked=mine.filter(r=>r.state!=='forwarding').map(r=>r.vlan);
 return {colour:'green',why:`${end.name}: link up and forwarding${blocked.length?` (blocked by STP in VLAN ${blocked.join(', ')} only)`:''}.`};
}

/** Short legend line used by the map legend and the tour. */
export const LIGHT_LEGEND:Record<LightColour,string>={green:'link up, forwarding',amber:'link up, held by spanning tree',red:'no link'};
