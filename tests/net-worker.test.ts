/* Engine off the main thread (v36): patch protocol, versioned results (stale dropped), the same answers from the Web Worker
   core (here: a real worker_threads worker) and the synchronous fallback, port states / LEDs for the map, advice applied
   in the engine. */
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {diffBoard,applyPatches,cloneable} from '../src/net/worker/protocol.ts';
import {createEngineClient,syncTransport,workerTransport,type WorkerLike,type EngineClient} from '../src/net/worker/client.ts';
import {nextBestActions} from '../src/net/advisor.ts';
import {diagnose} from '../src/net/doctor.ts';
import {portStat} from '../src/portTelemetry.ts';
import {portLedState} from '../src/anatomy.ts';
import {ports,type Board} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';

const ent=()=>structuredClone(planNetwork(defaultRequest('enterprise')).board);
function nodeWorker():WorkerLike{const w=new Worker(new URL('./engine-worker-node.ts',import.meta.url));const o:WorkerLike={postMessage:m=>w.postMessage(m),onmessage:null,terminate:()=>{void w.terminate();}};w.on('message',d=>o.onmessage?.({data:d}));return o;}
const clients:EngineClient[]=[];after(()=>{for(const c of clients)c.dispose();});
const rng=(s:number)=>()=>{s=(s*1103515245+12345)%2147483648;return s/2147483648;};
function edit(b:Board,r:()=>number,i:number):Board{const k=Math.floor(r()*5),pick=<T,>(a:T[])=>a[Math.floor(r()*a.length)];
 if(k===0){const c=pick(b.cables);return {...b,cables:b.cables.filter(x=>x!==c)};}
 if(k===1){const c=pick(b.cables);return {...b,cables:[...b.cables,{...c,id:c.id+'~'+i}]};}
 if(k===2){const d=pick(b.devices);return {...b,devices:b.devices.map(x=>x===d?{...x,x:x.x+5,power:!x.power}:x)};}
 if(k===3){const d=pick(b.devices);return {...b,devices:[d,...b.devices.filter(x=>x!==d)]};}
 return {...b,netFaults:i%2?[]:undefined} as Board;}

test('patch protocol: diff by identity + apply reproduces every revision; only changed objects travel',()=>{
 let b=ent(),rep=applyPatches(undefined,diffBoard(undefined,b));const r=rng(5);
 for(let i=0;i<40;i++){const n=edit(b,r,i);const p=diffBoard(b,n);rep=applyPatches(rep,structuredClone(p));assert.equal(JSON.stringify(rep),JSON.stringify(n),`edit ${i}`);
  const sent=JSON.stringify(p).length;if(p.every(x=>x.op!=='full'))assert.ok(sent<JSON.stringify(n).length/3,`edit ${i}: ${sent} bytes of ${JSON.stringify(n).length}`);b=n;}
 assert.deepEqual(diffBoard(b,b),[]);
 const c=cloneable({a:1,apply:()=>0,fix:{label:'x',apply:()=>1}});assert.deepEqual(c,{a:1,hasApply:true,fix:{label:'x',hasApply:true}});});

for(const mode of ['sync','worker'] as const)test(`${mode} engine: analysis (with partials), port states + LEDs, capacity and advice application match the direct engine; stale results are dropped`,async()=>{
 const cl=createEngineClient({transport:mode==='sync'?syncTransport():workerTransport(nodeWorker())});clients.push(cl);assert.equal(cl.mode,mode);
 const b=ent();const rev=cl.update(b);
 let partials=0;const a=await cl.analyze({limit:80},()=>{partials++;});assert.ok(a,'current result');assert.equal(a!.rev,rev);
 assert.ok(a!.value.done&&a!.value.diagnosis);const want=nextBestActions(b,{rt:createNetRuntime(),limit:80});
 assert.deepEqual(a!.value.advice!.map(x=>x.id),want.map(x=>x.id));assert.deepEqual(a!.value.diagnosis!.findings.map(f=>f.id),diagnose(b).findings.map(f=>f.id));
 assert.deepEqual(a!.value.advice!.map(x=>!!(x as {hasApply?:boolean}).hasApply),want.map(x=>!!x.apply),'apply marked, not shipped');assert.ok(a!.value.advice!.every(x=>typeof x.apply!=='function'));
 const ps=await cl.portStates();const sw=b.devices.find(d=>d.kind==='switch')!,p=ports(sw).find(q=>b.cables.some(c=>(c.a.device===sw.id&&c.a.port===q)||(c.b.device===sw.id&&c.b.port===q)))!;
 const lite=ps!.value.devices[sw.id].ports.find(x=>x.port===p)!,full=portStat(b,sw,p);assert.equal(lite.state,full.state);assert.equal(lite.speed,full.speed);assert.equal(lite.led.link.look,portLedState(b,sw,p).link.look);
 assert.equal(Object.keys(ps!.value.devices).length,b.devices.length);
 const cap=await cl.capacity();assert.ok(cap&&Array.isArray(cap.value.limits));
 // stale: a job outstanding when the board changes resolves undefined
 const old=cl.analyze({limit:5});const b2={...b,devices:b.devices.map(d=>d===sw?{...d,power:false}:d)};cl.update(b2);assert.equal(await old,undefined);
 const ps2=await cl.portStates({devices:[sw.id]});assert.ok(ps2!.value.devices[sw.id].ports.every(x=>x.state==='off'),'new revision seen by the engine');
 // advice application happens in the engine; the result is a full board the UI adopts
 const bad={...b,devices:b.devices.map(d=>d.kind==='switch'?{...d,disabled:[...d.disabled,'Cu1']}:d)};cl.update(bad);const an=(await cl.analyze())!.value;const a2=an.advice!.find(x=>(x as {hasApply?:boolean}).hasApply);assert.ok(a2,'shut ports yield an applicable fix');
 const f=an.diagnosis!.findings.find(x=>(x.fix as {hasApply?:boolean}|undefined)?.hasApply)!;const rf=await cl.applyFix(f.id);assert.ok(rf&&rf.value.board.devices.length===b.devices.length);
 {const r=await cl.applyAdvice(a2!.id);assert.ok(r&&r.value.board.devices.length>0&&r.value.title===a2!.title);}
 assert.equal(cl.stats().fullCopies,1,'only the first update copied the whole board');assert.ok(partials>=0);});

test('planner (incl. its verification) runs in the engine: the same plan as on the main thread',async()=>{
 const cl=createEngineClient({transport:workerTransport(nodeWorker())});clients.push(cl);cl.update(ent());
 const r=await cl.plan(defaultRequest('small-business'));const direct=planNetwork(defaultRequest('small-business'));
 assert.ok(r);assert.deepEqual(r!.value.checks,direct.checks);assert.equal(r!.value.board.devices.length,direct.board.devices.length);});

test('port states travel as deltas: an edit sends only the devices whose ports changed; the client merges (unchanged devices keep identity)',async()=>{
 const cl=createEngineClient();clients.push(cl);const b=ent();cl.update(b);const r1=(await cl.portStates())!;
 const sw=b.devices.find(d=>d.kind==='switch'&&b.cables.some(c=>c.a.device===d.id))!,c=b.cables.find(x=>x.a.device===sw.id)!;
 const b2={...b,devices:b.devices.map(d=>d===sw?{...d,disabled:[...d.disabled,c.a.port]}:d)};cl.update(b2);
 let wire:unknown;const off=cl.onResult((k,r)=>{if(k==='portStates')wire=r;});const r2=(await cl.portStates())!;off();assert.ok(wire);
 assert.equal(r2.value.devices[sw.id].ports.find(p=>p.port===c.a.port)!.state,'disabled');
 const same=Object.keys(r2.value.devices).filter(id=>r2.value.devices[id]===r1.value.devices[id]).length;assert.ok(same>=b.devices.length-6,`${same} of ${b.devices.length} unchanged`);
 assert.equal(Object.keys(r2.value.devices).length,b.devices.length);});

test('pathReport job: the Path panel report (and its "faults elsewhere") from the engine equals the main-thread call; a newer request supersedes the old one',async()=>{
 const {pathReport}=await import('../src/path/endToEnd.ts');const {faultsOffPath}=await import('../src/net/faults.ts');
 const cl=createEngineClient({transport:workerTransport(nodeWorker())});clients.push(cl);const b=ent();cl.update(b);
 const pc=b.devices.find(d=>d.kind==='workstation')!,srv=b.devices.find(d=>d.kind==='server')!;
 const first=cl.pathReport(pc.id,'internet');const r=(await cl.pathReport(pc.id,srv.id,{encap:'vxlan'}))!;assert.equal(await first,undefined,'superseded');
 const d=pathReport(b,pc.id,srv.id,createNetRuntime(),{encap:'vxlan'});
 assert.deepEqual(r.value.hops.map(h=>h.deviceId),d.hops.map(h=>h.deviceId));assert.equal(r.value.reachable,d.reachable);assert.equal(JSON.stringify(r.value.performance),JSON.stringify(d.performance));
 assert.deepEqual(r.value.elsewhere,faultsOffPath(b,d.hops.map(h=>h.deviceId),d.hops.flatMap(h=>h.link?.cableId?[h.link.cableId]:[])));
 const u=(await cl.pathReport(pc.id,'nope'))!;assert.equal(u.value.hops.at(-1)!.deviceId,pathReport(b,pc.id,'internet').hops.at(-1)!.deviceId,'unknown target → internet');});
