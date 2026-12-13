/* HANDOFF 8b, batch 1 (Ian: "do all", 2026-12-11): the build plan and the planners pin the same spanning-tree roots.
   - FortiSwitch and UniFi: the build types a root (FortiSwitchOS `config switch stp instance` / edit "0" / set priority; a UniFi
     Settings step), the FortiSwitch CLI parses and prints it, and the planner's note speaks that OS.
   - A block behind a firewall or router roots its first switch cabled to the gateway and, when it has one, a backup: a second switch
     cabled to the gateway, else the root's neighbour that fans out to other switches (commercial UniFi CORE-2).
   - The data-centre planner pins each rack's gateway pair (root on the active gateway, backup on the other) and the OOB switch;
     app-hosting, colo-mmr and the capstone HQ core pin the switches the build pins; the dual-ISP and full-build labs root VLAN 1 too. */
import test from 'node:test';import assert from 'node:assert/strict';
import {make,blank,type Board,type Device} from '../src/board.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {planNetwork,planScenario} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {buildPlan,inferDesign} from '../src/net/build.ts';
import {stpPriority} from '../src/net/topology.ts';
import {commandsFor} from '../src/cli/intents.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const BAD=/Command fail|Unknown action|not found|parse error/;
function cli(d:Device,lines:string[]){let b:Board={...blank(),devices:[d]};let s:Any=consoleStartCli(d);const out:string[]=[];
 for(const l of lines){const r=runLiveCli(b,d.id,s,l);b=r.board;s=r.session;out.push(r.output);}return {out,d:b.devices.find(x=>x.id===d.id)!};}
const fsw=():Device=>({...make('switch',0),id:'fs',name:'FS1',modelKey:'fs-148f-poe',net:{setupDone:true}} as Any);
/** run every build step that has an apply, from scratch */
function built(b0:Board){let b=b0;for(let i=0;i<400;i++){const st=buildPlan(b).steps.find(s=>!s.done&&s.apply);if(!st)break;b=st.apply!(b);}return b;}
const tier=(t:string,v:string,u=false)=>planNetwork({...defaultRequest(t as never),vendor:v} as never,u?{unconfigured:true}:undefined).board;
const scen=(id:string,v='cisco',u=false)=>planScenario(id as never,{vendor:v} as never,u?{unconfigured:true}:undefined).board;
const byName=(b:Board,n:string)=>b.devices.find(d=>d.name===n)!;

test('FortiSwitch CLI: `config switch stp instance` / edit "0" / set priority roots the switch, prints back, and refuses a bad value',()=>{
 const r=cli(fsw(),['config switch stp instance','edit "0"','set priority 24576','next','end','show switch stp instance']);
 assert.ok(!r.out.some(o=>BAD.test(o)),r.out.join('\n'));assert.equal(stpPriority(r.d,10).prio,24576);assert.equal(stpPriority(r.d,1).prio,24576);
 assert.match(r.out.at(-1)!,/set priority 24576/);
 const bad=cli(fsw(),['config switch stp instance','edit "0"','set priority 24000']);assert.match(bad.out.at(-1)!,/parse error/,'not a multiple of 4096');
 const over=cli(fsw(),['config switch stp instance','edit "0"','set priority 65536']);assert.match(over.out.at(-1)!,/parse error/,'above 61440');
});

test('build plan: FortiSwitch and UniFi blocks type a root, and Apply stores exactly it (small business mixed / UniFi, commercial UniFi)',()=>{
 for(const [lab,b0,root,bk] of [['sb/mixed',tier('small-business','mixed',true),'ACC-1',undefined],['sb/unifi',tier('small-business','unifi',true),'ACC-1',undefined],['commercial/unifi',tier('commercial','unifi',true),'CORE-1','CORE-2']] as const){
  const names=tier(lab.startsWith('sb')?'small-business':'commercial',lab.split('/')[1]);const id=(n:string)=>byName(names,n).id;
  const steps=buildPlan(b0).steps.filter(s=>/^build:l2:/.test(s.id));
  const rs=steps.find(s=>s.device===id(root))!;assert.ok(rs,`${lab}: an L2 step on ${root}`);
  assert.ok((rs.cli??[]).some(c=>c.lines.some(l=>/set priority 24576|Spanning Tree › Priority 24576/.test(l))),`${lab} ${root}: ${JSON.stringify(rs.cli)}`);
  assert.equal(stpPriority(rs.apply!(b0).devices.find(d=>d.id===id(root))!,1).prio,24576,`${lab} ${root} Apply`);
  if(bk){const bs=steps.find(s=>s.device===id(bk))!;assert.ok((bs.cli??[]).some(c=>c.lines.some(l=>/Priority 28672/.test(l))),`${lab} ${bk} backup`);assert.equal(stpPriority(bs.apply!(b0).devices.find(d=>d.id===id(bk))!,1).prio,28672);}}
});

test('build plan: the FortiSwitch root lines are ones the FortiSwitch CLI accepts, and they store the same priority',()=>{
 const b0=tier('small-business','mixed',true),names=tier('small-business','mixed');const acc=byName(names,'ACC-1');
 const st=buildPlan(b0).steps.find(s=>s.id===`build:l2:${acc.id}`)!;const lines=st.cli[0].lines;const i=lines.indexOf('config switch stp instance');assert.ok(i>=0,lines.join(' | '));
 const r=cli(fsw(),lines.slice(i,i+5));assert.ok(!r.out.some(o=>BAD.test(o)),r.out.join('\n'));assert.equal(stpPriority(r.d,1).prio,24576);
});

test('planner notes speak FortiSwitch / UniFi, not the IOS per-VLAN line',()=>{
 for(const v of ['unifi','mixed'] as const){const {board:_b,...rest}=planNetwork({...defaultRequest('small-business'),vendor:v} as never) as Any;const cfg=JSON.stringify(rest.config??[]);
  assert.doesNotMatch(cfg,/spanning-tree vlan 1-4094 priority 24576 on Access switch 1/,v);
  assert.match(cfg,v==='unifi'?/Spanning Tree › Priority 24576/:/config switch stp instance/,v);}
});

test('"make this switch the root" on a FortiSwitch types the instance-0 priority (it was refused as "set by the FortiGate")',()=>{
 const r=commandsFor(fsw(),'stp-root',{vlan:10},{wrap:false}) as Any;const ls:string[]=(r.body??[]).map((x:Any)=>typeof x==='string'?x:x.line??String(x));
 assert.ok(ls.some(l=>/set priority 24576/.test(l)),JSON.stringify(r));
});

test('data-centre planner: each rack pair roots on the active gateway (24576) with the other leaf as backup (28672), and the OOB switch roots its own network',()=>{
 for(const v of ['cisco','arista','juniper','aruba']){const b=tier('data-center',v);
  const leaves=b.devices.filter(d=>/^leaf-\d+b?$/.test(d.name));assert.ok(leaves.length>=2,`${v}: leaves`);
  for(const l of leaves)assert.equal(stpPriority(l,10).prio,/b$/.test(l.name)?28672:24576,`${v} ${l.name}`);
  const oob=b.devices.find(d=>/^MGMT-SW/.test(d.name));if(oob)assert.equal(stpPriority(oob,1).prio,24576,`${v} ${oob.name}`);}
});

test('scenarios: app-hosting and colo-mmr root the leaf pair under the firewall, the capstone roots HQ-CORE-1, dual-ISP / full-build root VLAN 1',()=>{
 for(const v of ['cisco','arista','juniper','aruba']){
  for(const [id,r,bk] of [['app-hosting','LEAF-1','LEAF-2'],['colo-mmr','CAGE-LEAF-1','CAGE-LEAF-2']] as const){const b=scen(id,v);
   assert.equal(stpPriority(byName(b,r),1).prio,24576,`${id}/${v} ${r}`);assert.equal(stpPriority(byName(b,bk),1).prio,28672,`${id}/${v} ${bk}`);}
  assert.equal(stpPriority(byName(scen('capstone',v),'HQ-CORE-1'),10).prio,24576,`capstone/${v}`);
  for(const [id,a,z] of [['dual-isp-campus','D-SW1','D-SW2'],['full-build','DIST-1','DIST-2']] as const){const b=scen(id,v);
   assert.equal(stpPriority(byName(b,a),1).prio,24576,`${id}/${v} ${a} VLAN 1`);assert.equal(stpPriority(byName(b,z),1).prio,28672,`${id}/${v} ${z} VLAN 1`);}}
});

/* both ways, like stp-priorities test 6, for the data-centre tier and the scenario labs: a from-scratch build pins the switches the
   plan pins. The scenarios use their own VLAN numbers (the build infers a generic 10/20/30/50 design), so a scenario switch is
   compared on VLAN 1 and on the VLANs both boards carry. */
const KNOWN:Record<string,string[]>={
 /* the generic build reads the capstone's routed EVPN spine as the leaves' Layer 2 gateway and roots it; the plan rightly does not
    (spine–leaf links are routed /31s with an anycast gateway on the leaves) */
 ...Object.fromEntries(['cisco','arista','juniper','aruba','fortinet','unifi','mixed'].map(v=>[`capstone/${v}`,['DC-SPINE-1']])),
};
test('build plan reproduces the planned roots both ways on the data-centre tier and every scenario lab',async()=>{
 const {SCENARIOS}=await import('../src/planner/scenarios/index.ts');const bad:string[]=[];
 const boards:[string,(u:boolean)=>Board][]=[];
 for(const v of ['cisco','arista','juniper','aruba','mixed','meta-ocp'])boards.push([`data-center/${v}`,u=>tier('data-center',v,u)]);
 for(const s of SCENARIOS as Any[])for(const v of ['cisco','arista','juniper','aruba','fortinet','unifi','mixed'])boards.push([`${s.id}/${v}`,u=>scen(s.id,v,u)]);
 for(const [lab,mk] of boards){let planned:Board,b:Board;try{planned=mk(false);b=mk(true);}catch{continue;}
  if(inferDesign(b).mode==='none')continue; /* no generic build plan for this board (e.g. full-build on Arista): nothing to compare */
  b=built(b);
  for(const d of planned.devices.filter(x=>x.kind==='switch')){const x=b.devices.find(y=>y.id===d.id);if(!x||KNOWN[lab]?.includes(d.name))continue;
   /* B3 round 1: on the DC tier a switch whose plan has its own VLAN numbers (MGMT-SW-1: the plan's OOB VLAN 999, the build's VLAN 10)
      is compared like a scenario switch: before, a hidden switch-wide priority made VLAN 10 "planned 24576" on a switch with no VLAN 10 */
   const pv=new Set(Object.keys(d.net?.vlans??{}));const vl=[1,...Object.keys(x.net?.vlans??{}).filter(v=>(lab.startsWith('data-center')&&(!pv.size||pv.has('10')))||pv.has(v)).map(Number)];
   for(const v of vl){const want=stpPriority(d,v).prio,got=stpPriority(x,v).prio;if(want!==got){bad.push(`${lab} ${d.name} VLAN ${v}: planned ${want}, built ${got}`);break;}}}}
 assert.deepEqual(bad,[]);
});

test('the FortiSwitch root line is explained as spanning tree (a FortiGate HA priority, 0-255, keeps its HA reason)',async()=>{
 const {lineWhy}=await import('../src/learn/lineWhy.ts');
 assert.match(lineWhy('  set priority 24576')!,/spanning-tree root/);assert.match(lineWhy('set priority 200')!,/High availability/);
});

test('Doctor root fix on a FortiSwitch / Junos switch types that OS\'s line (not the IOS per-VLAN one), the CLI takes it, and Apply stores what it stores',async()=>{
 const {stpRootFix}=await import('../src/net/doctor.ts');
 for(const m of ['fs-148f-poe','ex4300-48p']){const d:Device={...make('switch',0),id:'s',name:'SW1',modelKey:m,net:{setupDone:true}} as Any;
  const fx=stpRootFix(d,[10,20]) as Any;const lines:string[]=fx.cli[0].lines;assert.ok(!lines.some(l=>/spanning-tree vlan/.test(l)),`${m}: ${lines.join(' | ')}`);
  const r=cli(d,lines);assert.ok(!r.out.some(o=>BAD.test(o)||/syntax error|unknown command/i.test(o)),`${m}: ${r.out.join('\n')}`);
  assert.equal(stpPriority(r.d,10).prio,24576,`${m} typed`);
  const ap=fx.apply({...blank(),devices:[d]}).devices[0];assert.equal(stpPriority(ap,10).prio,24576,`${m} Apply`);assert.deepEqual(ap.net.stp,r.d.net?.stp,`${m}: Apply stores exactly what the CLI stores`);}
});

test('checker round 1: UniFi "make root" and the Doctor fix give the UniFi Settings step; the FortiSwitch make-root verify shows STP; the Junos build step stores what the CLI stores',async()=>{
 const {stpRootFix}=await import('../src/net/doctor.ts');const {verifyFor}=await import('../src/cli/intents.ts') as Any;
 const ub=tier('small-business','unifi');const u=byName(ub,'ACC-1');
 const r=commandsFor(u,'stp-root',{vlan:10},{wrap:false}) as Any;assert.ok(!r.u&&r.kind!=='unsupported',JSON.stringify(r));assert.match(JSON.stringify(r),/Spanning Tree/);assert.match(JSON.stringify(r),/24576/);
 const fx=stpRootFix(u,[10,20]) as Any;assert.doesNotMatch(JSON.stringify(fx.cli??[]),/spanning-tree vlan/);assert.match(fx.label,/Spanning Tree › Priority 24576/);
 assert.equal(stpPriority(fx.apply({...blank(),devices:[u]}).devices[0],10).prio,24576);
 /* checker round 2: the verify runs on the app's own FortiSwitch CLI and shows the priority */
 {const v:string[]=verifyFor(fsw(),'stp-root',{vlan:10});assert.ok(v.length,'a verify');const r2=cli(fsw(),['config switch stp instance','edit "0"','set priority 24576','next','end',...v]);
  assert.ok(!r2.out.some(o=>BAD.test(o)),r2.out.join('\n'));assert.match(r2.out.at(-1)!,/set priority 24576/);}
 assert.equal(fx.cli,undefined,'a GUI fix has no CLI box');assert.equal(fx.device,u.id,'the GUI fix names its switch');
 const jb=tier('small-business','juniper',true),jn=tier('small-business','juniper');const acc=byName(jn,'ACC-1');const st=buildPlan(jb).steps.find(s=>s.id===`build:l2:${acc.id}`)!;
 const line=st.cli[0].lines.find(l=>/bridge-priority/.test(l))!;assert.ok(line,'a Junos root line');
 const typed=cli({...jb.devices.find(d=>d.id===acc.id)!,net:{setupDone:true}} as Any,['configure',line,'commit and-quit']).d;const ap=st.apply!(jb).devices.find(d=>d.id===acc.id)!;
 assert.deepEqual(ap.net?.stp,typed.net?.stp,'Junos: Apply stores what `set protocols rstp bridge-priority` stores');
});

test('checker round 2: the Doctor\'s UniFi root advice targets the switch to change (the core), not the switch that won by MAC',async()=>{
 const {diagnose}=await import('../src/net/doctor.ts');const {nextBestActions}=await import('../src/net/advisor.ts');
 const b=tier('small-business','unifi');for(const d of b.devices)if(d.kind==='switch'&&d.net){delete d.net.stp;delete (d.net as Any).stpVlan;delete (d.net as Any).mst;}
 const f=diagnose(b).findings.find(x=>/^design:stp-root:/.test(x.id));assert.ok(f,'an stp-root finding');const core=f!.id.split(':').pop()!;
 assert.equal((f!.fix as Any).device,core);const a=(nextBestActions(b,{limit:60}) as Any[]).find(y=>y.id===`doctor:${f!.id}`);assert.ok(a,'advice');assert.equal(a.target.device,core,'advice target');
});
