/* Ian's decision (2026-12-11, docs/PLAN-stp-priorities.md): every spanning-tree root the app designs or recommends uses Cisco's
   `root primary` / `root secondary` values, 24576 for the root and 28672 for the backup, on every vendor, in that OS's spelling
   (AOS-CX 6 / 7 × 4096, Junos 24k / 28k). Before this, the build plan, campus planner, Studio suggestion and the non-IOS
   "make root" intents used 4096 / 8192 while the Doctor and the dual-ISP / full-build presets used 24576 / 28672. */
import test from 'node:test';import assert from 'node:assert/strict';
import {make,type Device} from '../src/board.ts';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {buildPlan} from '../src/net/build.ts';
import {commandsFor} from '../src/cli/intents.ts';
import {flavorOf} from '../src/cli/common.ts';
import {stpPriority} from '../src/net/topology.ts';
import {suggestionsFor} from '../src/planner/suggest.ts';
import {EXERCISES} from '../src/exercises/index.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const OK=new Set([24576,28672]);
const TIERS=['small-business','commercial','enterprise'] as const,VENDORS=['cisco','arista','juniper','aruba'] as const;
/** the bridge priority a taught line sets, in 802.1D units */
function prioOf(d:Device,line:string):number|undefined{let m=line.match(/bridge-priority (\d+)k\b/);if(m)return +m[1]*1024;
 m=line.match(/(?:^|\s)priority (\d+)$/);if(!m||!/spanning-tree|stp/.test(line))return undefined;return flavorOf(d)==='aruba'?+m[1]*4096:+m[1];}

test('planner: every pinned root/backup in every tier and vendor is 24576 or 28672',()=>{
 for(const t of TIERS)for(const v of VENDORS){const b=planNetwork({...defaultRequest(t),vendor:v} as never).board;
  for(const d of b.devices.filter(x=>x.kind==='switch')){const n=d.net;const vl=[...new Set([1,...Object.keys(n?.vlans??{}).map(Number),...Object.keys(n?.stpVlan??{}).map(Number)])];
   for(const x of vl){const p=stpPriority(d,x).prio;if(p!==32768)assert.ok(OK.has(p),`${t}/${v} ${d.name} VLAN ${x}: priority ${p}`);}}}
});

test('planner text: no 4096 / 8192 root left in the rationale or config notes',()=>{
 for(const t of TIERS)for(const v of VENDORS){const {board:_b,...rest}=planNetwork({...defaultRequest(t),vendor:v} as never) as Any;
  /* checker F1: the notes speak the root switch's OS: no IOS per-VLAN line on Junos or AOS-CX (AOS-CX refuses priorities above 15) */
  if(v==='juniper'||v==='aruba')assert.doesNotMatch(JSON.stringify(rest.config??[]),/spanning-tree vlan 1-4094 priority/,`${t}/${v} config notes`);
  if(v==='aruba')assert.match(JSON.stringify(rest.config??[]),/spanning-tree priority 6/,`${t}/${v}`);if(v==='juniper')assert.match(JSON.stringify(rest.config??[]),/bridge-priority 24k/,`${t}/${v}`);
  assert.doesNotMatch(JSON.stringify(rest),/priority \(?(4096|8192)\b|\/ 8192\b|\b4k\b|\b8k\b/,`${t}/${v}`);}
});

test('build plan: every root line it types sets 24576 or 28672, in the OS\'s spelling',()=>{
 let n=0;for(const t of TIERS)for(const v of VENDORS){const b=planNetwork({...defaultRequest(t),vendor:v} as never,{unconfigured:true}).board;
  for(const s of buildPlan(b).steps)for(const c of s.cli??[]){const d=b.devices.find(x=>x.id===c.device);if(!d)continue;
   for(const l of c.lines){const p=prioOf(d,l);if(p===undefined)continue;n++;assert.ok(OK.has(p),`${t}/${v} ${d.name}: ${l}`);}}}
 assert.ok(n>10,`found ${n} root lines`);
});

test('"make this switch the root" intent: 24576 on every OS that types a number (IOS keeps root primary)',()=>{
 const dev=(m:string,net:Any={setupDone:true}):Device=>({...make('switch',0),id:'d',name:'SW1',modelKey:m,net} as Any);
 for(const d of [dev('nexus-93180yc-fx'),dev('arista-720xp-48zc2'),dev('arista-720xp-48zc2',{setupDone:true,stp:{mode:'rapid-pvst'}}),dev('ex4300-48p'),dev('cx-6300m-48lg4c'),dev('cx-6300m-48lg4c',{setupDone:true,stp:{mode:'rapid-pvst'}}),dev('sn2410')]){
  const r=commandsFor(d,'stp-root',{vlan:10},{wrap:false}) as Any;const ls:string[]=(r.body??[]).map((x:Any)=>typeof x==='string'?x:x.line??String(x));
  const ps=ls.map(l=>prioOf(d,l)).filter(x=>x!==undefined);assert.deepEqual(ps,[24576],`${d.modelKey} ${JSON.stringify(d.net?.stp??{})}: ${ls.join(' | ')}`);}
 assert.ok((commandsFor(dev('c9300-48p'),'stp-root',{vlan:10},{wrap:false}) as Any).body.includes('spanning-tree vlan 10 root primary'));
});

test('Studio suggestion and the spanning-tree lesson recommend 24576 / 28672',()=>{
 const b=planNetwork({...defaultRequest('commercial'),vendor:'cisco'} as never).board;
 const un={...b,devices:b.devices.map(d=>d.kind==='switch'?{...d,net:{...d.net,stp:undefined,stpVlan:undefined,mst:undefined}}:d)} as Any;
 const s=suggestionsFor(un).find(x=>x.id==='stp-root');assert.ok(s,'stp-root suggestion');assert.match(s!.detail,/24576/);assert.match(s!.detail,/28672/);assert.doesNotMatch(s!.detail,/4096|8192/);
 const ex=(EXERCISES as Any[]).find(e=>e.id==='stp-root-portfast');const t=ex.tasks.find((x:Any)=>x.id==='root');
 assert.match(`${t.title} ${t.hint} ${t.solution[0].lines.join(' ')}`,/24576/);assert.doesNotMatch(`${t.title} ${t.hint} ${t.solution[0].lines.join(' ')}`,/4096/);
});

/* Small-business gap (found by the checker, 2026-12-11): the planner pins ACC-1 (the switch behind the firewall) at 24576, but
   the build plan typed no root for it, so a from-scratch build left it at 32768 and it won only by MAC. A from-scratch build must
   pin exactly the switches the plan pins, in both directions (no root missing, none extra), apart from the named gaps below. */
const KNOWN:Record<string,string[]>={
 // HANDOFF 8b: an all-Arista campus is classed as a data-centre fabric (EOS in DC_FLAV), so it roots the access pairs, not the cores
 'commercial/arista':['CORE-1','CORE-2','ACC-1-1','ACC-1-2'],
 'enterprise/arista':['B1-DIST-1','B1-DIST-2','B2-DIST-1','B2-DIST-2','B3-DIST-1','B3-DIST-2','B1-ACC-1-1','B1-ACC-2-1','B1-ACC-3-1','B2-ACC-1-1','B2-ACC-2-1','B2-ACC-3-1','B3-ACC-1-1','B3-ACC-2-1','B3-ACC-3-1'],
 // HANDOFF 8b: the build routes the DC-DIST pair link (/31s), so each DC-DIST roots its own VLAN 50; the planner bridges it (DC-DIST-2 backup)
 ...Object.fromEntries(['cisco','juniper','aruba','unifi','mixed'].map(v=>[`enterprise/${v}`,['DC-DIST-2']])),
 // HANDOFF 8b: UniFi / FortiSwitch: the build types no STP root line on them (the planner still pins one)
 ...Object.fromEntries(['small-business/unifi','small-business/mixed','sb3/unifi','sb8/unifi','sb8/mixed','sb60/unifi','sb120/unifi'].map(k=>[k,['ACC-1']])),
 'commercial/unifi':['CORE-1','CORE-2'],
};
test('build plan reproduces the planned roots both ways: a from-scratch build pins the same switches as the plan, none missing or extra',()=>{
 const boards:[string,(u:boolean)=>Any][]=[];
 for(const t of ['home','small-business','commercial','enterprise'] as const)for(const v of [...VENDORS,'unifi','mixed'])boards.push([`${t}/${v}`,u=>planNetwork({...defaultRequest(t),vendor:v} as never,u?{unconfigured:true}:undefined).board]);
 for(const users of [3,8,60,120])for(const v of ['cisco','juniper','aruba','unifi','mixed'])boards.push([`sb${users}/${v}`,u=>planNetwork({...defaultRequest('small-business'),users,vendor:v} as never,u?{unconfigured:true}:undefined).board]);
 const bad:string[]=[];
 for(const [label,mk] of boards){const planned=mk(false);let b=mk(true);
  for(let i=0;i<300;i++){const st=buildPlan(b).steps.find(s=>!s.done&&s.apply);if(!st)break;b=st.apply!(b);}
  for(const d of planned.devices.filter((x:Device)=>x.kind==='switch')){const x=b.devices.find((y:Device)=>y.id===d.id);if(!x||KNOWN[label]?.includes(d.name))continue;
   for(const vl of [1,...Object.keys(x.net?.vlans??{}).map(Number)]){const want=stpPriority(d,vl).prio,got=stpPriority(x,vl).prio; /* every VLAN the build creates on the switch */
    if(want!==got){bad.push(`${label} ${d.name} VLAN ${vl}: planned ${want}, built ${got}`);break;}}}}
 assert.deepEqual(bad,[]);
});

test('checker round 1: a build step that stores a root types one (FortiSwitch / UniFi get neither); an edge root keeps its block\'s STP mode',async()=>{
 const {planScenario}=await import('../src/planner/index.ts');
 for(const [label,b0] of [['sb/unifi',planNetwork({...defaultRequest('small-business'),vendor:'unifi'} as never,{unconfigured:true}).board],['sb/mixed',planNetwork({...defaultRequest('small-business'),vendor:'mixed'} as never,{unconfigured:true}).board],['sb/cisco',planNetwork({...defaultRequest('small-business'),vendor:'cisco'} as never,{unconfigured:true}).board],['app-hosting',planScenario('app-hosting' as never,{},{unconfigured:true}).board]] as const){
  for(const st of buildPlan(b0).steps.filter(s=>/^build:l2:/.test(s.id))){const d=b0.devices.find(x=>x.id===st.device)!;const after=st.apply!(b0).devices.find(x=>x.id===d.id)!;
   const stored=stpPriority(after,1).prio!==stpPriority(d,1).prio,typed=(st.cli??[]).some(c=>c.lines.some(l=>prioOf(d,l)!==undefined));
   assert.equal(stored,typed,`${label} ${st.title}: Apply ${stored?'stores':'does not store'} a root, the CLI ${typed?'types':'does not type'} one`);}}
 const b=planScenario('app-hosting' as never,{},{unconfigured:true}).board;const st=buildPlan(b).steps.find(s=>/^build:l2:/.test(s.id)&&(s.cli??[]).some(c=>c.lines.some(l=>/priority/.test(l))))!;
 assert.ok(st,'app-hosting: an edge root step');assert.ok(!(st.cli??[]).some(c=>c.lines.includes('spanning-tree mode rapid-pvst')),'an edge root does not switch mode alone');
});
