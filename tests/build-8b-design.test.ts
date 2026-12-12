/* HANDOFF 8b, batch 2 (Ian: "do all", 2026-12-11): the build plan builds the design the planner draws.
   - A server-distribution pair (enterprise / campus DC-DIST-1 and -2, each with servers, cabled to each other) is one gateway pair:
     one VLAN 50 subnet with a shared gateway, the link between them stays a Layer 2 LACP trunk, DC-DIST-2 is the backup root.
     Before, the build routed that link (/31s) and gave each switch its own VLAN 50 subnet and root.
   - Cameras (hosts the planners name CAM-n) go in VLAN 40, CAMERAS, as every campus planner puts them; before, they landed in VLAN 10.
   - A carrier fibre that lands on a passive patch panel (colo-mmr MMR-PANEL) says to check the cross-connect at the panel, not
     "your edge's optic". */
import test from 'node:test';import assert from 'node:assert/strict';
import type {Board,Device} from '../src/board.ts';
import {planNetwork,planScenario} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {buildPlan,inferDesign} from '../src/net/build.ts';
import {buildGuide} from '../src/planner/guide.ts';
import {stpPriority} from '../src/net/topology.ts';
import {portProfile} from '../src/switching.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
function built(b0:Board){let b=b0;for(let i=0;i<400;i++){const st=buildPlan(b).steps.find(s=>!s.done&&s.apply);if(!st)break;b=st.apply!(b);}return b;}
const tier=(t:string,v:string,u=false)=>planNetwork({...defaultRequest(t as never),vendor:v} as never,u?{unconfigured:true}:undefined).board;
const byName=(b:Board,n:string)=>b.devices.find(d=>d.name===n)!;
const linkPorts=(b:Board,a:Device,z:Device)=>b.cables.filter(c=>(c.a.device===a.id&&c.b.device===z.id)||(c.b.device===a.id&&c.a.device===z.id)).map(c=>c.a.device===a.id?[c.a.port,c.b.port]:[c.b.port,c.a.port]);

test('enterprise / campus: the DC-DIST pair is one gateway pair: a Layer 2 LACP trunk between them, one VLAN 50 subnet with a shared gateway, DC-DIST-2 the backup root',()=>{
 for(const [lab,mk] of [['enterprise',(v:string,u?:boolean)=>tier('enterprise',v,u)],['campus',(v:string,u?:boolean)=>planScenario('campus' as never,{vendor:v} as never,u?{unconfigured:true}:undefined).board]] as const)
 for(const v of ['cisco','arista','juniper','aruba']){const names=mk(v),b0=mk(v,true);const d1=byName(names,'DC-DIST-1'),d2=byName(names,'DC-DIST-2');
  const D=inferDesign(b0);const blk=D.blocks.filter(k=>k.gws.some(g=>g.id===d1.id||g.id===d2.id));
  assert.equal(blk.length,1,`${lab}/${v}: one block for the pair, got ${blk.length}`);assert.deepEqual(blk[0].gws.map(g=>g.id).sort(),[d1.id,d2.id].sort());
  assert.ok(!D.p2p.some(l=>[l.a.id,l.b.id].sort().join()===[d1.id,d2.id].sort().join()),`${lab}/${v}: the pair link is not routed`);
  const b=built(b0),x1=b.devices.find(d=>d.id===d1.id)!,x2=b.devices.find(d=>d.id===d2.id)!;
  for(const [p1,p2] of linkPorts(b,x1,x2)){assert.equal(portProfile(x1,p1).mode,'trunk',`${lab}/${v} DC-DIST-1 ${p1}`);assert.equal(portProfile(x2,p2).mode,'trunk',`${lab}/${v} DC-DIST-2 ${p2}`);
   assert.ok(!x1.net?.ifaces?.[p1]?.ip&&!x2.net?.ifaces?.[p2]?.ip,`${lab}/${v}: no /31 on the pair link`);}
  assert.equal(stpPriority(x1,50).prio,24576,`${lab}/${v} DC-DIST-1 root`);assert.equal(stpPriority(x2,50).prio,28672,`${lab}/${v} DC-DIST-2 backup`);}
});

test('cameras: the build puts a CAM-n host in VLAN 40 (CAMERAS) with its own pool, as the planner does',()=>{
 for(const v of ['cisco','juniper','aruba','mixed']){const names=tier('small-business',v),b=built(tier('small-business',v,true));const cam=byName(names,'CAM-1');
  const c=b.cables.find(x=>x.a.device===cam.id||x.b.device===cam.id)!;const sw=b.devices.find(d=>d.id===(c.a.device===cam.id?c.b.device:c.a.device))!;const port=c.a.device===cam.id?c.b.port:c.a.port;
  assert.deepEqual(portProfile(sw,port),{mode:'access',vlan:40},`${v}: CAM-1's port`);assert.equal(sw.net?.vlans?.['40'],'CAMERAS',`${v}: VLAN 40 on ${sw.name}`);
  const pools=b.devices.flatMap(d=>(d.net?.dhcpPools??[]) as Any[]);assert.ok(pools.some(p=>/CAMERAS$/.test(p.name)&&/\.40\.0$/.test(p.network)),`${v}: a CAMERAS pool`);}
});

test('colo-mmr: the carrier fibre into the meet-me-room panel says to check the cross-connect, not "your edge\'s optic"',()=>{
 const st=buildGuide(planScenario('colo-mmr' as never,{vendor:'cisco'} as never).board).filter(s=>/fiber to the MMR-PANEL/.test(s.title)); /* the carrier steps (the cross-connect has its own step since 2026-12-12) */
 assert.ok(st.length>=1,'a step for the carrier fibre');
 for(const s of st){assert.doesNotMatch(`${s.title} ${s.why}`,/your edge's optic|ISP fiber handoff/,s.title);assert.match(String(s.verify),/cross-connect at the panel/);}
 const app=buildGuide(planScenario('app-hosting' as never,{vendor:'cisco'} as never).board).find(s=>/^ISP fiber handoff/.test(s.title));assert.ok(app,'a plain fibre handoff keeps its wording');
});

test('checker round 1: the colo carrier steps name their carrier and verify optics in the edge router\'s own OS; the app-hosting how-to has no MLAG fault; the DC plan says spanning tree stays inside each rack',async()=>{
 const g=buildGuide(planScenario('colo-mmr' as never,{vendor:'cisco'} as never).board).filter(s=>/fiber to the MMR-PANEL/.test(s.title));
 assert.equal(new Set(g.map(s=>s.title)).size,g.length,'one title per carrier: '+g.map(s=>s.title).join(' | '));
 for(const s of g){assert.doesNotMatch(String(s.verify),/show interfaces transceiver/,'EDGE-RTR is Junos');assert.match(String(s.verify),/show interfaces diagnostics optics/);}
 const {HOWTO_META}=await import('../src/learn/howtos.ts') as Any;const ah=(HOWTO_META as Any[]).find(h=>h.id==='app-hosting');assert.ok(ah,'app-hosting how-to');assert.doesNotMatch(JSON.stringify(ah.faults),/MLAG peer link|check the MLAG domain/);
 const {board:_b,...dc}=planNetwork({...defaultRequest('data-center'),vendor:'cisco'} as never) as Any;const txt=JSON.stringify(dc);
 assert.doesNotMatch(txt,/there is no spanning tree in the fabric/);assert.match(txt,/Spanning tree: spanning-tree vlan/);
});
