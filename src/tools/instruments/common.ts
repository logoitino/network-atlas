/* Field test instruments — shared helpers. Every instrument is a pure function over the simulated board: it reads the
   cable run, terminations, lengths, optics and faults the engine already models and returns an honest, simulated
   reading (never a real measurement). Standards cited per instrument. */
import {at,type Board,type Cable,type Device,type Endpoint} from '../../board.ts';
import {patchPartner} from '../../panels.ts';
import {cableLength} from '../../path/lengths.ts';
import {realPortName} from '../../physicalPorts.ts';

export const SIMULATED='Simulated reading — derived from the lab model (lengths, terminations, optics, injected faults), not a measurement.';
export type RunHop={device:Device;port:string};
/** A cable run end to end through passive patch panels: segments in order, the two active ends, and each panel crossed. */
export type Run={segments:Cable[];ends:RunHop[];panels:{device:Device;inPort:string;outPort:string}[];lengthM:number;segLengthM:number[]};
const segLen=(b:Board,c:Cable)=>{try{const L=cableLength(b,c);return c.media==='copper'&&(!c.type||c.type.startsWith('cat'))?L.premisesM:L.meters;}catch{return c.lengthM??2;}};
const cableAt=(b:Board,e:Endpoint,skip?:Cable)=>b.cables.find(c=>c!==skip&&((c.a.device===e.device&&c.a.port===e.port)||(c.b.device===e.device&&c.b.port===e.port)));
const other=(c:Cable,e:Endpoint)=>c.a.device===e.device&&c.a.port===e.port?c.b:c.a;

/** Follow a cable both ways through patch panels (front ↔ rear partner port) to the active ends. */
export function traceRun(b:Board,cableId:string):Run|undefined{
 const start=b.cables.find(c=>c.id===cableId);if(!start)return;
 const walk=(from:Endpoint,via:Cable):{segs:Cable[];end:RunHop|undefined;panels:Run['panels']}=>{
  const segs:Cable[]=[],panels:Run['panels']=[];let cur=via,e=from;
  for(let i=0;i<8;i++){const d=at(b,e.device);if(!d)return {segs,end:undefined,panels};
   if(d.kind!=='patch')return {segs,end:{device:d,port:e.port},panels};
   const p=patchPartner(e.port);if(!p)return {segs,end:{device:d,port:e.port},panels};
   const next=cableAt(b,{device:d.id,port:p},cur);panels.push({device:d,inPort:e.port,outPort:p});
   if(!next)return {segs,end:{device:d,port:p},panels};
   segs.push(next);e=other(next,{device:d.id,port:p});cur=next;}
  return {segs,end:undefined,panels};};
 const A=walk(start.a,start),B=walk(start.b,start);
 const segments=[...[...A.segs].reverse(),start,...B.segs],segLengthM=segments.map(c=>segLen(b,c));
 return {segments,ends:[A.end,B.end].filter(Boolean) as RunHop[],panels:[...A.panels.reverse(),...B.panels],lengthM:Math.round(segLengthM.reduce((s,x)=>s+x,0)*10)/10,segLengthM};
}
export const hopName=(h:RunHop)=>`${h.device.name} ${realPortName(h.device,h.port).split(' · ')[0]}`;
/** Deterministic 0–1 from a string (stable per cable so a re-test reads the same). */
export function frac(s:string):number{let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return ((h>>>0)%10000)/10000;}
export const r1=(n:number)=>Math.round(n*10)/10,r2=(n:number)=>Math.round(n*100)/100;
export const isDirtyEnd=(d:Device,p:string)=>Boolean((d as {hw?:{dirty?:Record<string,boolean>}}).hw?.dirty?.[p]);
export const damageOf=(c:Cable)=>(c as unknown as {damage?:{lossDb?:number;bend?:boolean;break?:boolean;atM?:number}}).damage;
