/* Engine worker protocol (v36): the main thread keeps the authoritative board and sends small change messages; the
   worker (or the synchronous fallback) keeps a replica and answers batch jobs, versioned by board revision.
   Everything here is structured-clone safe (no functions). */
import type {Board,Cable,Device} from '../../board.ts';
import type {Flow} from '../traffic.ts';
import type {PlanRequest} from '../../planner/types.ts';
import type {PerfOptions} from '../../path/performance.ts';

/** One change to the replica. `full` replaces it (lab load / undo jump / import); the rest are keyed by stable ids. */
export type Patch=
 |{op:'full';board:Board}
 |{op:'devices';/** new id order when it changed (adds / removes / reorders) */order?:string[];set:Device[];del:string[]}
 |{op:'cables';order?:string[];set:Cable[];del:string[]}
 |{op:'meta';/** board-level fields other than devices/cables (racks, sites, netFaults, …); undefined = removed */fields:Record<string,unknown>};

export type AnalyzeSel={device?:string;port?:string;limit?:number};
export type Job=
 |{kind:'analyze';sel?:AnalyzeSel}
 |{kind:'portStates';/** only these devices (default: every device) */devices?:string[];/** client has no baseline: send everything */reset?:boolean;/** traffic generator flows whose loads drive counters / activity LEDs */flows?:Flow[]}
 |{kind:'portDetail';device:string;port:string}
 |{kind:'traffic';flows:Flow[]}
 |{kind:'performance';flows?:Flow[]}
 |{kind:'capacity'}
 |{kind:'plan';req:PlanRequest;opts?:{unconfigured?:boolean}}
 |{kind:'pathReport';src:string;to:'internet'|string;opts?:PerfOptions}
 |{kind:'applyAdvice';id:string;sel?:AnalyzeSel}
 |{kind:'applyFix';findingId:string};
export type JobKind=Job['kind'];

export type ToEngine=
 |{t:'sync';rev:number;patches:Patch[]}
 |{t:'job';id:number;rev:number;job:Job}
 |{t:'cancel';id:number};
export type FromEngine=
 |{t:'result';id:number;rev:number;kind:JobKind;value:unknown;/** compute time inside the engine (ms) */ms:number}
 |{t:'partial';id:number;rev:number;kind:'analyze';value:unknown}
 |{t:'error';id:number;rev:number;kind:JobKind;message:string}
 |{t:'ready'};

/** Compact per-port state for the map / faceplates (one entry per port). */
export type PortLedLook={look:string;color:string;blink:boolean;hz?:number};
export type PortStateLite={port:string;name:string;state:'up'|'down'|'disabled'|'notconnect'|'off';reason:string;speed:number;speedLabel:string;mode:string;
 poe?:{status:string;watts:number;cls:number};dom?:{status:string;rx:number;tx:number};crc:number;inRate:number;outRate:number;util:number;
 neighbor?:{device:string;name:string;port:string;portName:string};led:{link:PortLedLook;poe?:PortLedLook}};
export type DevicePortStates={device:string;up:number;down:number;poe?:{budget:number;used:number};ports:PortStateLite[]};
export type PortStatesResult={devices:Record<string,DevicePortStates>};
/** On the wire: only devices whose port states changed since the previous portStates answer (the client merges, so unchanged
    devices keep their object identity — cheap React memo). */
export type PortStatesWire={changed:Record<string,DevicePortStates>;removed:string[];full:boolean};

/** Diff two board revisions into patches by reference identity (boards are immutable revisions: unchanged objects keep their
    identity), so the cost is O(devices + cables) pointer compares and the message carries only what changed. */
export function diffBoard(prev:Board|undefined,next:Board):Patch[]{
 if(!prev)return [{op:'full',board:next}];if(prev===next)return [];
 const out:Patch[]=[];
 const arr=<T extends {id:string}>(a:readonly T[],b:readonly T[],op:'devices'|'cables')=>{if(a===b)return;
  const pa=new Map(a.map(x=>[x.id,x] as const));const set:T[]=[];for(const x of b)if(pa.get(x.id)!==x)set.push(x);
  const nb=new Set(b.map(x=>x.id));const del=a.filter(x=>!nb.has(x.id)).map(x=>x.id);
  const sameOrder=a.length===b.length&&a.every((x,i)=>x.id===b[i].id);
  if(!set.length&&!del.length&&sameOrder)return;
  out.push({op,...(sameOrder?{}:{order:b.map(x=>x.id)}),set,del} as unknown as Patch);};
 arr(prev.devices,next.devices,'devices');arr(prev.cables,next.cables,'cables');
 const fields:Record<string,unknown>={};let any=false;
 const keys=new Set([...Object.keys(prev),...Object.keys(next)]);for(const k of keys){if(k==='devices'||k==='cables')continue;const a=(prev as Record<string,unknown>)[k],b=(next as Record<string,unknown>)[k];if(a!==b){fields[k]=b;any=true;}}
 if(any)out.push({op:'meta',fields});
 return out;}

/** Apply patches to a replica; returns a new board object (changed arrays are new, untouched objects keep identity). */
export function applyPatches(cur:Board|undefined,patches:Patch[]):Board{
 let b=cur;
 for(const p of patches){
  if(p.op==='full'){b=p.board;continue;}
  if(!b)throw new Error('engine replica: patch before the first full board');
  if(p.op==='meta'){const nb={...b} as Record<string,unknown>;for(const [k,v] of Object.entries(p.fields)){if(v===undefined)delete nb[k];else nb[k]=v;}b=nb as unknown as Board;continue;}
  const key=p.op==='devices'?'devices':'cables';const list=(b[key] as {id:string}[]);const m=new Map(list.map(x=>[x.id,x] as const));
  for(const id of p.del)m.delete(id);for(const x of p.set as {id:string}[])m.set(x.id,x);
  const order=p.order??list.map(x=>x.id).filter(id=>m.has(id)).concat((p.set as {id:string}[]).map(x=>x.id).filter(id=>!list.some(y=>y.id===id)));
  b={...b,[key]:order.map(id=>m.get(id)).filter(Boolean)} as Board;}
 if(!b)throw new Error('engine replica: no board');
 return b;}

/** Deep copy that drops functions (advice `apply`, finding `fix.apply`), marking where one was, so results can cross postMessage. */
export function cloneable<T>(v:T):T{const seen=new WeakMap<object,unknown>();
 const go=(x:unknown):unknown=>{if(x===null||typeof x!=='object')return typeof x==='function'?undefined:x;if(seen.has(x as object))return seen.get(x as object);
  if(Array.isArray(x)){const a:unknown[]=[];seen.set(x,a);for(const y of x)a.push(typeof y==='function'?null:go(y));return a;}
  if(x instanceof Map){const m=new Map();seen.set(x,m);for(const [k,y] of x)if(typeof y!=='function')m.set(k,go(y));return m;}
  if(x instanceof Set){const s=new Set();seen.set(x,s);for(const y of x)s.add(go(y));return s;}
  const o:Record<string,unknown>={};seen.set(x as object,o);for(const [k,y] of Object.entries(x as object)){if(typeof y==='function'){if(k==='apply')o.hasApply=true;continue;}o[k]=go(y);}return o;};
 return go(v) as T;}
