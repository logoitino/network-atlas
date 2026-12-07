/* Engine core (v36): owns a board replica and runs the batch jobs — analysis (topology → doctor → build plan → advisor),
   port states / LEDs for the map, traffic, performance, capacity, planner (incl. its verification) and advice / fix
   application. Shared by the Web Worker and the synchronous fallback, so both give the same answers. */
import type {Board,Device} from '../../board.ts';
import {ports} from '../../board.ts';
import {applyPatches,cloneable,type FromEngine,type Job,type ToEngine,type PortStatesResult,type PortStatesWire,type DevicePortStates,type PortStateLite} from './protocol.ts';
import {createAnalysis} from '../idle.ts';
import {nextBestActions} from '../advisor.ts';
import {diagnose} from '../doctor.ts';
import {simulateTraffic} from '../traffic.ts';
import {performanceReport} from '../perf.ts';
import {capacityReport} from '../../capacity.ts';
import {planNetwork} from '../../planner/index.ts';
import {pathReport} from '../../path/endToEnd.ts';
import {faultsOffPath} from '../faults.ts';
import {portStat,poeBudget,type PortTraffic} from '../../portTelemetry.ts';
import {portLedState} from '../../anatomy.ts';
import {createNetRuntime} from '../engine.ts';
import {useBoardForRender,withBoardCache} from '../../hardware.ts';

const now=()=>(globalThis.performance??Date).now();
const tick=()=>new Promise<void>(r=>setTimeout(r,0));

export type EngineCore={handle(m:ToEngine):void;readonly rev:number;readonly board:Board|undefined};
/** `post` receives every reply; `sliceMs` bounds each analysis slice (the worker yields between slices so a newer revision
    or a cancel can pre-empt stale work). */
export function createEngineCore(post:(m:FromEngine)=>void,opts:{sliceMs?:number}={}):EngineCore{
 let board:Board|undefined,rev=-1;const rt=createNetRuntime();const cancelled=new Set<number>();const slice=opts.sliceMs??25;
 const stale=(r:number,id:number)=>r<rev||cancelled.has(id);
 const send=(id:number,r:number,job:Job,value:unknown,t0:number)=>{if(stale(r,id)){cancelled.delete(id);return;}post({t:'result',id,rev:r,kind:job.kind,value:cloneable(value),ms:Math.round((now()-t0)*10)/10});};
 const fail=(id:number,r:number,job:Job,e:unknown)=>post({t:'error',id,rev:r,kind:job.kind,message:e instanceof Error?e.message:String(e)});
 async function analyze(id:number,r:number,job:Extract<Job,{kind:'analyze'}>,b:Board){const t0=now();
  const a=createAnalysis(b,{rt,limit:job.sel?.limit??80,...(job.sel?.device?{device:job.sel.device}:{}),...(job.sel?.port?{port:job.sel.port}:{})});
  let lastPartial=0;
  for(;;){if(stale(r,id)){a.cancel();cancelled.delete(id);return;}
   const s=a.step(slice);
   if(s.done){send(id,r,job,s,t0);return;}
   if(s.findings.length!==lastPartial&&!stale(r,id)){lastPartial=s.findings.length;post({t:'partial',id,rev:r,kind:'analyze',value:cloneable({...s,findings:s.findings})});}
   await tick();}}
 function portStates(b:Board,job:Extract<Job,{kind:'portStates'}>):PortStatesResult{
  const want=job.devices?new Set(job.devices):undefined;let load:Record<string,{inBps:number;outBps:number}>|undefined;
  if(job.flows?.length){try{load=simulateTraffic(b,job.flows).ports as Record<string,{inBps:number;outBps:number}>;}catch{load=undefined;}}
  const out:Record<string,DevicePortStates>={};
  return withBoardCache(b,()=>{for(const d of b.devices){if(want&&!want.has(d.id))continue;const ps=ports(d);
   const stats=ps.map(p=>portStat(b,d,p,load?.[`${d.id}|${p}`]??load?.[`${d.id}:${p}`] as PortTraffic|undefined));
   const budget=poeBudget(d);const sum=budget?{budget,used:Math.round(stats.reduce((t,s)=>t+(s.poe?.watts??0),0)*10)/10,rows:stats.filter(s=>s.poe)}:null;
   const rows:PortStateLite[]=stats.map((st,i)=>{const led=portLedState(b,d,ps[i],{st,sum:sum as never});const lk=(l:typeof led.link)=>({look:l.look,color:l.color,blink:!!l.blink,...((l as {hz?:number}).hz!==undefined?{hz:(l as {hz?:number}).hz}:{})});
    return {port:ps[i],name:st.name,state:st.state,reason:st.reason,speed:st.speed,speedLabel:st.speedLabel,mode:st.mode,...(st.poe?{poe:{status:st.poe.status,watts:st.poe.watts,cls:st.poe.cls}}:{}),
     ...(st.dom?{dom:{status:st.dom.status,rx:st.dom.rx,tx:st.dom.tx}}:{}),crc:st.counters.crc,inRate:st.counters.inRate,outRate:st.counters.outRate,util:st.counters.util,
     ...(st.neighbor?{neighbor:{device:st.neighbor.device,name:st.neighbor.name,port:st.neighbor.port,portName:st.neighbor.portName}}:{}),led:{link:lk(led.link),...(led.poe?{poe:lk(led.poe)}:{})}};});
   out[d.id]={device:d.id,up:rows.filter(x=>x.state==='up').length,down:rows.filter(x=>x.state==='down').length,...(sum?{poe:{budget:sum.budget,used:sum.used}}:{}),ports:rows};}
   return {devices:out};});}
 /* last portStates answer per device (JSON) → send only what changed; `reset` when the client asked without a baseline */
 const lastPs=new Map<string,string>();
 function psDelta(res:PortStatesResult,job:Extract<Job,{kind:'portStates'}>):PortStatesWire{const full=!!(job as {reset?:boolean}).reset;if(full&&!job.devices)lastPs.clear();const changed:Record<string,DevicePortStates>={};
  for(const [id,v] of Object.entries(res.devices)){const j=JSON.stringify(v);if(full||lastPs.get(id)!==j){changed[id]=v;lastPs.set(id,j);}}
  const removed=job.devices?[]:[...lastPs.keys()].filter(id=>!res.devices[id]);for(const id of removed)lastPs.delete(id);return {changed,removed,full};}
 async function run(id:number,r:number,job:Job){const b=board;if(!b){fail(id,r,job,new Error('no board yet'));return;}const t0=now();
  try{useBoardForRender(b); /* the replica revision is immutable: caches persist across this revision's jobs */
   switch(job.kind){
    case 'analyze':await analyze(id,r,job,b);return;
    case 'portStates':send(id,r,job,psDelta(portStates(b,job),job),t0);return;
    case 'portDetail':{const d=b.devices.find(x=>x.id===job.device);if(!d)throw new Error(`no device ${job.device}`);const {cable:_c,...st}=portStat(b,d,job.port);send(id,r,job,st,t0);return;}
    case 'traffic':send(id,r,job,simulateTraffic(b,job.flows),t0);return;
    case 'performance':send(id,r,job,performanceReport(b,job.flows),t0);return;
    case 'capacity':send(id,r,job,capacityReport(b),t0);return;
    case 'plan':send(id,r,job,planNetwork(job.req,job.opts??{}),t0);return;
    case 'pathReport':{const to=job.to==='internet'||b.devices.some(d=>d.id===job.to)?job.to:'internet';const rep=pathReport(b,job.src,to,rt,job.opts??{});
     send(id,r,job,{...rep,elsewhere:faultsOffPath(b,rep.hops.map(h=>h.deviceId),rep.hops.flatMap(h=>h.link?.cableId?[h.link.cableId]:[]))},t0);return;}
    case 'applyAdvice':{const a=nextBestActions(b,{rt,limit:job.sel?.limit??80,...(job.sel?.device?{device:job.sel.device}:{})}).find(x=>x.id===job.id);if(!a?.apply)throw new Error(`advice ${job.id} is no longer current`);
     send(id,r,job,{board:a.apply(b),title:a.title},t0);return;}
    case 'applyFix':{const f=diagnose(b,{rt}).findings.find(x=>x.id===job.findingId);if(!f?.fix?.apply)throw new Error(`finding ${job.findingId} has no fix (or is resolved)`);
     send(id,r,job,{board:f.fix.apply(b),title:f.fix.label},t0);return;}}}
  catch(e){fail(id,r,job,e);}}
 return {
  handle(m){if(m.t==='sync'){board=applyPatches(board,m.patches);rev=m.rev;return;}
   if(m.t==='cancel'){cancelled.add(m.id);return;}
   if(m.rev<rev)return; /* a job for an old revision: the client already dropped it */
   void run(m.id,m.rev,m.job);},
  get rev(){return rev;},get board(){return board;}};}
/** a device's ports, exported for the client's narrow refreshes */
export const portsOf=(d:Device)=>ports(d);
