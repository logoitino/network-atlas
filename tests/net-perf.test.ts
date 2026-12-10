import {budget} from './timing.ts';
/* Performance budget: the UI runs diagnose / nextBestActions on every board change. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {importAsSiteDetailed} from '../src/world/sites.ts';
import {blank,type Board} from '../src/board.ts';
import {diagnose} from '../src/net/doctor.ts';
import {nextBestActions} from '../src/net/advisor.ts';
import {buildCtx} from '../src/net/topology.ts';
import {createNetRuntime} from '../src/net/engine.ts';

const TIERS=['home','small-business','commercial','enterprise','data-center'] as const;
function world(minDevices=0):Board{let b=blank();for(let i=0;i<5||b.devices.length<minDevices;i++){const t=TIERS[i%5];b=importAsSiteDetailed(b,planNetwork(defaultRequest(t)).board,t==='data-center'?'datacenter':t,{name:`${t}-${i}`}).board;}return b;}
/** A fresh board object with one port shut on device i — what the UI hands the engine after an edit. */
const edited=(b:Board,i:number):Board=>({...b,devices:b.devices.map((d,j)=>j===i?{...d,disabled:[...d.disabled,'Cu1']}:d)});
const median=(xs:number[])=>[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)];
const time=(f:()=>unknown)=>{const t=performance.now();f();return performance.now()-t;};

test('5-site world (≈180 devices): diagnose and nextBestActions < 200 ms per edit (shared test box)',()=>{
 const b=world();assert.ok(b.devices.length>=150,`${b.devices.length} devices`);diagnose(b);nextBestActions(b,{});
 const dg=[1,2,3].map(i=>time(()=>diagnose(edited(b,i)))),ad=[4,5,6].map(i=>time(()=>nextBestActions(edited(b,i),{})));
 assert.ok(median(dg)<budget(200),`diagnose ${dg.map(x=>x.toFixed(0)).join('/')} ms`);assert.ok(median(ad)<budget(200),`advisor ${ad.map(x=>x.toFixed(0)).join('/')} ms`);
});

test('≈2000-device world: topology rebuild after an edit stays well under a second; results stay correct after in-place edits',()=>{
 const b=world(1900);assert.ok(b.devices.length>=1900);buildCtx(b);
 const bc=[1,2,3].map(i=>time(()=>buildCtx(edited(b,i))));assert.ok(median(bc)<budget(600),`buildCtx ${bc.map(x=>x.toFixed(0)).join('/')} ms`);
 // in-place mutation must never return stale link state (memo keys include the end devices' state)
 const rt=createNetRuntime(),pc=b.devices.find(d=>d.kind==='workstation'&&/PC-1/.test(d.name))!;const cab=b.cables.find(c=>c.a.device===pc.id||c.b.device===pc.id)!;
 const sw=b.devices.find(d=>d.id===(cab.a.device===pc.id?cab.b.device:cab.a.device))!,port=cab.a.device===pc.id?cab.b.port:cab.a.port;
 assert.equal(rt.ipBrief(b,sw.id).find(r=>r.iface===rt.ipBrief(b,sw.id).find(x=>x.status==='up')?.iface)?.status,'up');
 sw.disabled=[...sw.disabled,port];assert.ok(!buildCtx(b).links.find(l=>l.cables.includes(cab.id))!.up,'in-place shutdown seen immediately');
 sw.disabled=sw.disabled.filter(p=>p!==port);assert.ok(buildCtx(b).links.find(l=>l.cables.includes(cab.id))!.up,'and undone');
});

test('islands: a world whose sites meet only at the internet POP builds per island + one routing pass, identical to a one-piece build; two sites reusing one HSRP VIP plan each keep their own active gateway',async()=>{
 const {setIncrementalTopology}=await import('../src/net/topology.ts');
 let b=blank();for(let i=0;i<10;i++){const t=TIERS[i%5];b=importAsSiteDetailed(b,planNetwork(defaultRequest(t)).board,t==='data-center'?'datacenter':t,{name:`${t}-${i}`}).board;}
 const view=(c:ReturnType<typeof buildCtx>)=>{const per=new Map<string,unknown[]>();for(const r of c.stpRes.ports){const l=per.get(r.device)??[];l.push([r.port,r.vlan,r.role,r.state,r.cost]);per.set(r.device,l);}
  return JSON.stringify({links:c.links.map(l=>[l.id,l.a.dev.id,l.a.port,l.b.dev.id,l.b.port,l.up,l.reason,l.speed,l.eff]),ifs:[...c.ifs].map(([k,v])=>[k,v.map(i=>[i.name,i.ip,i.mask,i.up,i.vlan,!!i.vip])]),
   stp:[...c.stp].sort((x,y)=>x[0]<y[0]?-1:1),rows:[...per].sort(),root:c.stpRes.rootBridge,rib:[...c.rib].map(([k,v])=>[k,v.map(r=>[r.code,r.prefix,r.mask,r.nextHop,r.iface,r.ad,r.metric])]),
   peer:[...c.peer].map(([k,v])=>[k,v.link.id,v.peer.dev.id,v.peer.port]).sort(),adj:[...c.adj].map(([k,v])=>[k,v.map(a=>[a.me.key,a.nbr.key,a.state])]),bgp:[...c.bgpInfo],vlans:c.vlans});};
 const ed=edited(b,3);setIncrementalTopology(false);let one:string;try{one=view(buildCtx(structuredClone(ed)));}finally{setIncrementalTopology(true);}
 buildCtx(b);const isl=view(buildCtx(ed));assert.equal(isl,one,'island build ≡ one-piece build');
 const c=buildCtx(ed);const vip=(id:string)=>(c.ifs.get(id)??[]).filter(i=>i.vip).map(i=>i.ip).sort();
 const cores=b.devices.filter(d=>/^bldg-\d+-core-1$/.test(d.id)).map(d=>d.id);assert.equal(cores.length,2);assert.deepEqual(vip(cores[0]),vip(cores[1]));assert.ok(vip(cores[1]).length>0,'the second site has its own active HSRP gateway');});

test('v48 QA: show standby brief elects per site (every site has an Active core) and console shows on a big world stay fast',async()=>{
 const {hsrpState}=await import('../src/cli/ios.ts');const {createNetRuntime}=await import('../src/net/engine.ts');const {runLiveCli,consoleStartCli}=await import('../src/manage.ts');
 let b=blank();for(let i=0;i<10;i++){const t=TIERS[i%5];b=importAsSiteDetailed(b,planNetwork(defaultRequest(t)).board,t==='data-center'?'datacenter':t,{name:`${t}-${i}`}).board;}
 const rt=createNetRuntime();const dev=(id:string)=>b.devices.find(d=>d.id===id)!;
 for(const k of [1,2]){const st=['core-1','core-2'].map(c=>hsrpState(b,dev(`bldg-${k}-${c}`),rt));assert.ok(st[0].length>0);
  for(let g=0;g<st[0].length;g++)assert.deepEqual([st[0][g].state,st[1][g].state].sort(),['Active','Standby'],`bldg-${k} group ${st[0][g].group}`);}
 const sp=b.devices.find(d=>/^dc-\d+-spine-1$/.test(d.id))!;let s=consoleStartCli(sp);s=runLiveCli(b,sp.id,s,'enable',rt).session;
 const t0=performance.now();runLiveCli(b,sp.id,s,'show ip interface brief',rt);const ms=performance.now()-t0;assert.ok(ms<budget(3000),`show ip interface brief ${ms.toFixed(0)} ms`);});

test('v48 re-check: on a 10-site world a host ping, a core switch shutdown / no shutdown (CLI + events + live guide) and an unscoped faceplate read stay interactive',async()=>{
 const {createNetRuntime}=await import('../src/net/engine.ts');const {runLiveCli,consoleStartCli}=await import('../src/manage.ts');const {syncPowerFeeds}=await import('../src/service.ts');
 const {liveSuggestion}=await import('../src/liveGuide.ts');const {portStat}=await import('../src/portTelemetry.ts');const {ports}=await import('../src/board.ts');
 let b=blank();for(let i=0;i<10;i++){const t=TIERS[i%5];b=importAsSiteDetailed(b,planNetwork(defaultRequest(t)).board,t==='data-center'?'datacenter':t,{name:`${t}-${i}`}).board;}
 b=syncPowerFeeds(b);const rt=createNetRuntime() as ReturnType<typeof createNetRuntime>&{events:(b:Board)=>unknown[]};rt.events(b);liveSuggestion(b,{});
 const time=(f:()=>void)=>{const t0=performance.now();f();return performance.now()-t0;};const med=(xs:number[])=>[...xs].sort((x,y)=>x-y)[Math.floor(xs.length/2)];
 // host ping (PC → its gateway and the internet): the result is right and the call is quick
 const pc=b.devices.find(d=>d.id==='bldg-2-pc-1')!;let s=consoleStartCli(pc);const gw=pc.net?.host?.gateway??pc.net?.lease?.gateway??'10.20.10.1';
 const pings:number[]=[];for(const t of [gw,'8.8.8.8',gw]){let out='';pings.push(time(()=>{const r=runLiveCli(b,pc.id,s,`ping ${t}`,rt);s=r.session;out=r.output;}));assert.match(out,/!!!|Reply from|bytes from|100 percent|0% packet loss|Received = [1-9]/,`ping ${t}: ${out.slice(-160)}`);}
 assert.ok(med(pings)<budget(600),`host ping median ${med(pings).toFixed(0)} ms (${pings.map(x=>x.toFixed(0)).join('/')})`);
 // a core switch: every port read outside any cache scope (a faceplate render) stays well under a second
 const core=b.devices.find(d=>d.id==='bldg-2-core-1')!;const fp=time(()=>{for(const p of ports(core))portStat(b,core,p);});assert.ok(fp<budget(2000),`unscoped faceplate of ${ports(core).length} ports: ${fp.toFixed(0)} ms`);
 // shutdown / no shutdown on that core: the command plus the events refresh plus the live guide
 let cs=consoleStartCli(core);for(const c of ['enable','configure terminal',`interface ${Object.keys(core.net!.ifaces!)[0]}`])cs=runLiveCli(b,core.id,cs,c,rt).session;
 const edits:number[]=[];for(const c of ['shutdown','no shutdown','shutdown','no shutdown']){edits.push(time(()=>{const r=runLiveCli(b,core.id,cs,c,rt);cs=r.session;b=r.board;rt.events(b);liveSuggestion(b,{});}));}
 assert.ok(med(edits)<budget(1000),`core edit median ${med(edits).toFixed(0)} ms (${edits.map(x=>x.toFixed(0)).join('/')})`);});
