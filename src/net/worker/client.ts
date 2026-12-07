/* Engine client (v36): the main-thread API over the engine core. The board stays authoritative on the main thread; each
   update sends only the patches since the previous revision; jobs run at the latest revision and their results come back
   versioned — results for an older revision are dropped (the promise resolves `undefined`). One API whether the core runs
   in a Web Worker (browser.ts) or synchronously on this thread (tests, Node, no Worker support). */
import type {Board} from '../../board.ts';
import type {Flow,TrafficResult} from '../traffic.ts';
import type {PerfReport} from '../perf.ts';
import type {AnalysisSnapshot} from '../idle.ts';
import type {CapacityReport} from '../../capacity.ts';
import type {Plan,PlanRequest} from '../../planner/types.ts';
import type {PortStat} from '../../portTelemetry.ts';
import type {PathReport} from '../../path/endToEnd.ts';
import type {PerfOptions} from '../../path/performance.ts';
import type {faultsOffPath} from '../faults.ts';
/** the Path panel's report plus the "N faults elsewhere" count it shows beside the totals */
export type PathReportResult=PathReport&{elsewhere:ReturnType<typeof faultsOffPath>};
import {diffBoard,type AnalyzeSel,type FromEngine,type Job,type JobKind,type PortStatesResult,type PortStatesWire,type DevicePortStates,type ToEngine} from './protocol.ts';
import {createEngineCore} from './core.ts';

export type Transport={kind:'worker'|'sync';post(m:ToEngine):void;listen(cb:(m:FromEngine)=>void):void;terminate():void;/** main-thread ms spent posting (structured clone) */postMs?:()=>number};
/** The engine on this thread (no Worker): same messages, replies delivered asynchronously so callers see one behaviour. */
export function syncTransport(opts:{sliceMs?:number}={}):Transport{let cb:(m:FromEngine)=>void=()=>{};let alive=true;
 const core=createEngineCore(m=>{if(alive)setTimeout(()=>cb(m),0);},{sliceMs:opts.sliceMs??10}); /* short slices: it shares the UI thread */
 return {kind:'sync',post:m=>core.handle(m),listen:f=>{cb=f;},terminate:()=>{alive=false;}};}
/** A Worker-like object (Web Worker or Node worker_threads adapter). */
export type WorkerLike={postMessage(m:unknown):void;onmessage:((e:{data:unknown})=>void)|null;terminate():void};
export function workerTransport(w:WorkerLike):Transport{let spent=0;const now=()=>(globalThis.performance??Date).now();
 return {kind:'worker',post:m=>{const t=now();w.postMessage(m);spent+=now()-t;},listen:f=>{w.onmessage=e=>f(e.data as FromEngine);},terminate:()=>w.terminate(),postMs:()=>spent};}

export type EngineResult<T>={rev:number;value:T;ms:number};
type Pending={kind:JobKind;key:string;resolve:(v:EngineResult<unknown>|undefined)=>void;reject:(e:Error)=>void;onPartial?:(s:unknown)=>void};
export type EngineClient={
 readonly mode:'worker'|'sync';readonly rev:number;
 /** send the board's changes since the last update (full copy the first time / after `resync`); returns the new revision */
 update(board:Board):number;
 /** force a full copy next update (lab load, undo jump, import) */
 resync(board:Board):number;
 analyze(sel?:AnalyzeSel,onPartial?:(s:AnalysisSnapshot)=>void):Promise<EngineResult<AnalysisSnapshot>|undefined>;
 portStates(opts?:{devices?:string[];flows?:Flow[]}):Promise<EngineResult<PortStatesResult>|undefined>;
 portDetail(device:string,port:string):Promise<EngineResult<Omit<PortStat,'cable'>>|undefined>;
 traffic(flows:Flow[]):Promise<EngineResult<TrafficResult>|undefined>;
 performance(flows?:Flow[]):Promise<EngineResult<PerfReport>|undefined>;
 capacity():Promise<EngineResult<CapacityReport>|undefined>;
 plan(req:PlanRequest,opts?:{unconfigured?:boolean}):Promise<EngineResult<Plan>|undefined>;
 /** the Path panel's pathReport(board, src, to, rt, opts) — unknown `to` falls back to 'internet' as the panel does */
 pathReport(src:string,to:'internet'|string,opts?:PerfOptions):Promise<EngineResult<PathReportResult>|undefined>;
 applyAdvice(id:string,sel?:AnalyzeSel):Promise<EngineResult<{board:Board;title:string}>|undefined>;
 applyFix(findingId:string):Promise<EngineResult<{board:Board;title:string}>|undefined>;
 /** every current-revision result, whoever asked (e.g. to keep a store in sync); returns an unsubscribe */
 onResult(cb:(kind:JobKind,r:EngineResult<unknown>)=>void):()=>void;
 /** main-thread cost so far: diffing + posting (ms) and the number of messages */
 stats():{diffMs:number;postMs:number;updates:number;fullCopies:number;jobs:number;dropped:number};
 dispose():void};

export function createEngineClient(opts:{transport?:Transport}={}):EngineClient{
 let psCache:Record<string,DevicePortStates>={},psBase=false;
 const tr=opts.transport??syncTransport();let rev=0,last:Board|undefined,id=0,forceFull=false;
 const pending=new Map<number,Pending>(),subs=new Set<(k:JobKind,r:EngineResult<unknown>)=>void>();
 const st={diffMs:0,updates:0,fullCopies:0,jobs:0,dropped:0};const now=()=>(globalThis.performance??Date).now();
 tr.listen(m=>{if(m.t==='ready')return;const p=pending.get(m.id);if(!p)return;
  if(m.t==='partial'){if(m.rev===rev)p.onPartial?.(m.value);return;}
  pending.delete(m.id);
  if(m.t==='error'){if(m.rev===rev)p.reject(new Error(m.message));else{st.dropped++;p.resolve(undefined);}return;}
  if(m.rev!==rev){st.dropped++;p.resolve(undefined);return;} /* stale: a newer revision exists */
  const r={rev:m.rev,value:m.value,ms:m.ms};p.resolve(r);if(m.kind!=='portStates')for(const f of subs)f(m.kind,r);}); /* portStates notifies after merging */
 const job=<T>(j:Job,key='',onPartial?:(s:unknown)=>void):Promise<EngineResult<T>|undefined>=>{
  // a newer request of the same kind and key supersedes the old one
  for(const [k,p] of pending)if(p.kind===j.kind&&p.key===key){tr.post({t:'cancel',id:k});pending.delete(k);st.dropped++;p.resolve(undefined);}
  const n=++id;st.jobs++;return new Promise((resolve,reject)=>{pending.set(n,{kind:j.kind,key,resolve:resolve as Pending['resolve'],reject,onPartial});tr.post({t:'job',id:n,rev,job:j});});};
 const update=(board:Board)=>{if(board===last&&!forceFull)return rev;const t=now();const patches=forceFull||!last?[{op:'full' as const,board}]:diffBoard(last,board);st.diffMs+=now()-t;
  if(!patches.length){last=board;return rev;}
  if(patches[0].op==='full')st.fullCopies++;forceFull=false;last=board;rev++;st.updates++;tr.post({t:'sync',rev,patches});
  for(const [k,p] of pending){pending.delete(k);st.dropped++;p.resolve(undefined);} /* jobs of the old revision are void */
  return rev;};
 return {
  get mode(){return tr.kind;},get rev(){return rev;},
  update,resync:(b)=>{forceFull=true;return update(b);},
  analyze:(sel,onPartial)=>job({kind:'analyze',...(sel?{sel}:{})},JSON.stringify(sel??{}),onPartial as (s:unknown)=>void),
  portStates:async(o={})=>{const r=await job<PortStatesWire>({kind:'portStates',...o,...(psBase?{}:{reset:true})},JSON.stringify(o.devices??null));if(!r)return undefined;
   if(r.value.full&&!o.devices)psCache={};const next:Record<string,DevicePortStates>={...psCache,...r.value.changed};for(const id of r.value.removed)delete next[id];psCache=next;psBase=true;
   const value:PortStatesResult={devices:o.devices?Object.fromEntries(o.devices.filter(id=>next[id]).map(id=>[id,next[id]])):next};const res={...r,value};if(r.rev===rev)for(const f of subs)f('portStates',res);return res;},
  portDetail:(device,port)=>job({kind:'portDetail',device,port},device+'|'+port),
  traffic:(flows)=>job({kind:'traffic',flows}),
  performance:(flows)=>job({kind:'performance',...(flows?{flows}:{})}),
  capacity:()=>job({kind:'capacity'}),
  plan:(req,o)=>job({kind:'plan',req,...(o?{opts:o}:{})},JSON.stringify(req)),
  pathReport:(src,to,o)=>job({kind:'pathReport',src,to,...(o?{opts:o}:{})}),
  applyAdvice:(aid,sel)=>job({kind:'applyAdvice',id:aid,...(sel?{sel}:{})},aid),
  applyFix:(fid)=>job({kind:'applyFix',findingId:fid},fid),
  onResult:(cb)=>{subs.add(cb);return ()=>{subs.delete(cb);};},
  stats:()=>({diffMs:Math.round(st.diffMs*100)/100,postMs:Math.round((tr.postMs?.()??0)*100)/100,updates:st.updates,fullCopies:st.fullCopies,jobs:st.jobs,dropped:st.dropped}),
  dispose:()=>{for(const p of pending.values())p.resolve(undefined);pending.clear();tr.terminate();}};}
