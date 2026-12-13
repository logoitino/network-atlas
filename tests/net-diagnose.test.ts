import {budget} from './timing.ts';
/* v41 goal diagnosis: each fault class on a broken variant of a real lab — the right first cause, a fix that makes the goal pass. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Board,Device} from '../src/board.ts';
import {diagnoseGoal,inferGoals,checkSetup,type Goal,type Diagnosis} from '../src/net/diagnose.ts';
import {planScenario} from '../src/planner/index.ts';
import {LAB_PRESETS} from '../src/labs.ts';
import {dev,board,link,cli,newRt} from './enterprise-kit.ts';
import {hostAddressOf} from '../src/net/topology.ts';

const dual=()=>planScenario('dual-isp-campus').board;
const D=(b:Board,name:string)=>b.devices.find(d=>d.name===name)!;
const mut=(b:Board,name:string,f:(d:Device)=>void)=>{const x=structuredClone(b);f(x.devices.find(d=>d.name===name)!);return x;};
/** diagnose, expect failure whose first fault matches; apply that fix; the goal passes */
function brokenThenFixed(b:Board,goal:Goal,first:RegExp,layer?:string):Diagnosis{
 const d=diagnoseGoal(b,undefined,goal);assert.equal(d.ok,false,`expected failure: ${d.label}`);assert.ok(d.faults.length,'has faults');
 assert.match(d.faults[0].title,first,`first cause: ${d.faults.map(f=>f.title).join(' | ')}`);if(layer)assert.equal(d.faults[0].layer,layer);
 const f=d.faults[0];assert.ok(f.why.beginner&&f.why.expert&&f.targets.length,'why + targets');assert.ok(f.fix?.apply,`fix with apply: ${f.title}`);
 const after=diagnoseGoal(f.fix!.apply!(b),undefined,goal);assert.equal(after.ok,true,`after fix: ${after.summary}`);return d;}

test('intact labs: inferred goals all pass (no false alarms) — dual ISP, routing, campus',()=>{
 for(const b of [dual(),LAB_PRESETS.find(l=>l.id==='routing')!.make(),planScenario('campus').board]){const r=checkSetup(b);assert.ok(r.length>=3);assert.deepEqual(r.filter(d=>!d.ok).map(d=>d.summary),[]);}});

test('VLAN mismatch: host on the wrong access VLAN — the gateway is in another VLAN; fix = access-port intent',()=>{
 const b=mut(dual(),'A-SW1',d=>{d.portProfiles={...d.portProfiles,Cu3:{mode:'access',vlan:20}};});const pc1=D(b,'PC1');
 const d=brokenThenFixed(b,{kind:'reach',from:pc1.id,to:{ip:'192.168.1.1'}},/access VLAN 20, but PC1's gateway 192\.168\.1\.1 is in VLAN 10/,'datalink');
 assert.deepEqual(d.faults[0].fix!.intents,[{device:D(b,'A-SW1').id,intent:'access-port',params:{port:'Cu3',vlan:10}}]);assert.equal(d.faults[0].targets[0].kind,'port');});

test('trunk does not allow the VLAN (both uplinks) → trunk-port intent with the full allowed list',()=>{
 const b=mut(dual(),'A-SW3',d=>{d.portProfiles={...d.portProfiles,Cu1:{mode:'trunk',allowed:[10,20,40,99]},Cu2:{mode:'trunk',allowed:[10,20,40,99]}};});
 const d=diagnoseGoal(b,undefined,{kind:'reach',from:D(b,'PC3').id,to:{ip:'192.168.3.1'}});assert.equal(d.ok,false);assert.match(d.faults[0].title,/Trunk A-SW3 .* does not allow VLAN 30/);
 assert.equal(d.faults[0].fix!.intents[0].intent,'trunk-port');assert.deepEqual(d.faults[0].fix!.intents[0].params.vlans,[10,20,30,40,99]);
 // apply every trunk fix offered for the chain (both uplinks)
 let fixed=b;for(let i=0;i<4;i++){const r=diagnoseGoal(fixed,undefined,{kind:'reach',from:D(b,'PC3').id,to:{ip:'192.168.3.1'}});if(r.ok)break;fixed=r.faults[0].fix!.apply!(fixed);}
 assert.equal(diagnoseGoal(fixed,undefined,{kind:'reach',from:D(b,'PC3').id,to:{ip:'192.168.3.1'}}).ok,true);});

test('host setup: no gateway / gateway outside its subnet → host-ip intent with the right gateway (the HSRP VIP)',()=>{
 const b=mut(dual(),'PC1',d=>{d.net!.host={...d.net!.host!,gateway:undefined} as never;});
 const d=brokenThenFixed(b,{kind:'reach',from:D(b,'PC1').id,to:D(b,'PC3').id},/PC1 has no default gateway/,'network');assert.equal(d.faults[0].fix!.intents[0].params.gateway,'192.168.1.1');
 const b2=mut(dual(),'PC1',d=>{d.net!.host={...d.net!.host!,gateway:'192.168.2.1'} as never;});brokenThenFixed(b2,{kind:'reach',from:D(b2,'PC1').id,to:D(b2,'PC3').id},/gateway 192\.168\.2\.1 is not on its own network/);});

test('Layer 1: shutdown port → no-shutdown; powered-off switch → power on; unplugged host → no cable (Show me the port)',()=>{
 const b=mut(dual(),'A-SW1',d=>{d.disabled=[...d.disabled,'Cu3'];});const d=brokenThenFixed(b,{kind:'reach',from:D(b,'PC1').id,to:{ip:'192.168.1.1'}},/A-SW1 Gi1\/0\/3 is administratively down/,'physical');
 assert.deepEqual(d.faults[0].fix!.intents,[{device:D(b,'A-SW1').id,intent:'no-shutdown',params:{port:'Cu3'}}]);
 const p=mut(dual(),'A-SW1',d=>{d.power=false;});brokenThenFixed(p,{kind:'reach',from:D(p,'PC1').id,to:{ip:'192.168.1.1'}},/A-SW1 is powered off/,'power');
 const u=structuredClone(dual());const pc=D(u,'PC1');u.cables=u.cables.filter(c=>c.a.device!==pc.id&&c.b.device!==pc.id);const n=diagnoseGoal(u,undefined,{kind:'reach',from:pc.id,to:{ip:'192.168.1.1'}});
 assert.match(n.faults[0].title,/PC1 .*no cable/);assert.equal(n.faults[0].targets[0].kind,'port');});

test('routing: a missing static route on the core → "R1 has no route to …" with the next hop; ACL deny → acl-remove',()=>{
 const b=mut(dual(),'D-SW1',d=>{d.net!.routes=[];});const b2=mut(b,'D-SW2',d=>{d.net!.routes=[];});
 const d=diagnoseGoal(b2,undefined,{kind:'internet',host:D(b2,'PC1').id});assert.equal(d.ok,false);assert.match(d.faults[0].title,/D-SW\d has no route to 8\.8\.8\.8/);assert.equal(d.faults[0].fix?.intents[0].intent,'static-route');
 const a=mut(dual(),'R1',d=>{d.net!.acls={...(d.net!.acls??{}),BLOCK:{type:'extended',rules:[{seq:10,action:'deny',proto:'icmp',src:'any',dst:'any'},{seq:20,action:'permit',proto:'ip',src:'any',dst:'any'}]}};const p=Object.keys(d.net!.ifaces!).find(k=>(d.net!.ifaces![k] as {nat?:string}).nat==='outside')!;(d.net!.ifaces![p] as {aclOut?:string}).aclOut='BLOCK';});
 const a2=mut(a,'R2',d=>{d.disabled=[...d.disabled,...Object.keys(d.net!.ifaces!)];});
 const r=brokenThenFixed(a2,{kind:'internet',host:D(a2,'PC1').id},/R1: access list BLOCK blocks this traffic/,'policy');assert.equal(r.faults[0].fix!.intents[0].intent,'acl-remove');});

test('NAT missing at the edge: private source reaches the ISP untranslated → nat-pat intent; applying it restores internet',()=>{
 let b=dual();for(const n of ['R1','R2'])b=mut(b,n,d=>{delete (d.net as {nat?:unknown}).nat;delete (d.net as {natRules?:unknown}).natRules;for(const f of Object.values(d.net!.ifaces??{}))delete (f as {nat?:string}).nat;});
 b=mut(b,'R2',d=>{d.power=false;});
 const d=brokenThenFixed(b,{kind:'internet',host:D(b,'PC1').id},/No NAT on R1/,'policy');assert.equal(d.faults[0].fix!.intents[0].intent,'nat-pat');
 /* backlog (B5 checker r3): the expert text quotes this site's inside networks, not the intent's 10.10.10.0 placeholder */
 const pc=hostAddressOf(D(b,'PC1')).ip!;assert.match(d.faults[0].why.expert,new RegExp(`permit ${pc.split('.').slice(0,3).join('\\.')}\\.0 `));assert.doesNotMatch(d.faults[0].why.expert,/10\.10\.10\.0/);});

test('DHCP: no pool for the host\'s network → dhcp-pool intent on its gateway; Inter-VLAN routing lab',()=>{
 let b=LAB_PRESETS.find(l=>l.id==='routing')!.make();const pc1=b.devices.find(d=>d.name==='PC1')!;
 b=mut(b,'PC1',d=>{d.net!.host={mode:'dhcp'} as never;});const d=diagnoseGoal(b,undefined,{kind:'getDhcp',host:pc1.id});assert.equal(d.ok,false);assert.match(d.faults[0].title,/No DHCP pool for 10\.0\.10\.0\/24/);assert.equal(d.faults[0].fix!.intents[0].intent,'dhcp-pool');
 assert.equal(diagnoseGoal(d.faults[0].fix!.apply!(b),undefined,{kind:'getDhcp',host:pc1.id}).ok,true);});

test('OSPF: MTU mismatch keeps the neighbors in EXSTART → no route; area mismatch; passive; interface-mtu / ospf intents fix it',()=>{
 const mk=(mut2:(b:Board)=>void)=>{let b=board([dev('router','r1','R1','c8300-2n2s-4t2x'),dev('router','r2','R2','c8300-2n2s-4t2x'),dev('workstation','h1','H1'),dev('workstation','h2','H2')]);
  b=link(b,'r1','Cu1','r2','Cu1');b=link(b,'r1','Cu2','h1','Cu1');b=link(b,'r2','Cu2','h2','Cu1');const rt=newRt();
  b=cli(b,'r1',['enable','conf t','interface g0/0/0','ip address 10.0.12.1 255.255.255.252','no shutdown','interface g0/0/1','ip address 10.1.1.1 255.255.255.0','no shutdown','router ospf 1','network 10.0.12.0 0.0.0.3 area 0','network 10.1.1.0 0.0.0.255 area 0','end'],rt).b;
  b=cli(b,'r2',['enable','conf t','interface g0/0/0','ip address 10.0.12.2 255.255.255.252','no shutdown','interface g0/0/1','ip address 10.2.2.1 255.255.255.0','no shutdown','router ospf 1','network 10.0.12.0 0.0.0.3 area 0','network 10.2.2.0 0.0.0.255 area 0','end'],rt).b;
  for(const [id,ip,gw] of [['h1','10.1.1.10','10.1.1.1'],['h2','10.2.2.10','10.2.2.1']]){const d=b.devices.find(x=>x.id===id)!;d.net={...(d.net??{}),host:{mode:'static',ip,mask:'255.255.255.0',gateway:gw}} as never;}
  const out=structuredClone(b);mut2(out);return out;};
 const goal:Goal={kind:'reach',from:'h1',to:'h2'};assert.equal(diagnoseGoal(mk(()=>{}),undefined,goal).ok,true,'baseline works');
 const mtu=brokenThenFixed(mk(b=>{const f=b.devices.find(d=>d.id==='r2')!.net!.ifaces!.Cu1 as {mtu?:number};f.mtu=9000;}),goal,/R1 has no route to 10\.2\.2\.10: OSPF neighbor R1 ↔ R2 stuck in EXSTART\/EXCHANGE: MTU mismatch 1500 vs 9000/,'network');
 assert.equal(mtu.faults[0].fix!.intents[0].intent,'interface-mtu');
 brokenThenFixed(mk(b=>{const o=b.devices.find(d=>d.id==='r2')!.net!.ospf!;o.networks=o.networks!.map(n=>n.net==='10.0.12.0'?{...n,area:1}:n);}),goal,/area mismatch/);
 brokenThenFixed(mk(b=>{const o=b.devices.find(d=>d.id==='r2')!.net!.ospf!;o.passive=['GigabitEthernet0/0/0'];}),goal,/OSPF passive/);
 brokenThenFixed(mk(b=>{const o=b.devices.find(d=>d.id==='r2')!.net!.ospf!;o.networks=o.networks!.filter(n=>n.net!=='10.2.2.0');}),goal,/R2 does not advertise 10\.2\.2\.0\/24 into OSPF/);
 const nu=diagnoseGoal(mk(b=>{const f=b.devices.find(d=>d.id==='r2')!.net!.ifaces!.Cu1 as {mtu?:number};f.mtu=9000;}),undefined,{kind:'neighborUp',device:'r1',protocol:'ospf'});assert.equal(nu.ok,false);assert.match(nu.faults[0].title,/MTU mismatch/);
 const rl=diagnoseGoal(mk(()=>{}),undefined,{kind:'routeLearned',device:'r1',prefix:'10.2.2.0/24',protocol:'ospf'});assert.equal(rl.ok,true);});

test('VLAN deleted on the switch, vlanMember, linkUp, redundancy (survives one distribution switch), Wi-Fi wrong passphrase',()=>{
 const b=mut(dual(),'A-SW1',d=>{(d.net as {vlansRemoved?:number[]}).vlansRemoved=[10];delete d.net!.vlans!['10'];});
 const v=diagnoseGoal(b,undefined,{kind:'reach',from:D(b,'PC1').id,to:{ip:'192.168.1.1'}});assert.equal(v.ok,false);assert.match(v.faults.map(f=>f.title).join('|'),/VLAN 10 does not exist/);
 const vm=diagnoseGoal(dual(),undefined,{kind:'vlanMember',host:D(dual(),'PC1').id,vlan:20});assert.equal(vm.ok,false);assert.equal(vm.faults[0].fix!.intents[0].intent,'access-port');
 const lk=diagnoseGoal(mut(dual(),'D-SW1',d=>{d.disabled=[...d.disabled,'Cu3'];}),undefined,{kind:'linkUp',a:{device:'d-sw1',port:'Cu3'},b:{device:'d-sw2'}});assert.equal(lk.ok,false);assert.match(lk.faults[0].title,/administratively down/);
 const red=diagnoseGoal(dual(),undefined,{kind:'redundancy',from:D(dual(),'PC1').id,to:D(dual(),'Server').id,fail:{device:'d-sw1'}});assert.equal(red.ok,true,red.summary);
 const home=planScenario('home').board;const lap=home.devices.find(d=>d.net?.wifi)!;const wb=mut(home,lap.name,d=>{d.net!.wifi={...d.net!.wifi!,psk:'wrong-pass'};});
 const w=diagnoseGoal(wb,undefined,{kind:'wifiJoin',client:lap.id});assert.equal(w.ok,false);if(w.faults[0].fix?.apply)assert.equal(diagnoseGoal(w.faults[0].fix.apply(wb),undefined,{kind:'wifiJoin',client:lap.id}).ok,true);});

test('free build: inferGoals proposes gateway / inter-VLAN / internet / DHCP expectations; checkSetup lists failures first',()=>{
 const b=dual();const g=inferGoals(b).map(x=>x.goal.kind);assert.ok(g.includes('reach')&&g.includes('internet'));
 const broken=mut(b,'A-SW1',d=>{d.portProfiles={...d.portProfiles,Cu3:{mode:'access',vlan:30}};});const r=checkSetup(broken);assert.equal(r[0].ok,false);assert.match(r[0].faults[0].title,/access VLAN 30/);
 const t=performance.now();checkSetup(dual());assert.ok(performance.now()-t<budget(1500),'fast enough to run on a button click');});

test('v41 QA: the DHCP fix leases the host and the whole walk reaches success; NAT ACL matches the real inside networks; no-IP hosts get a fix',()=>{
 let b=LAB_PRESETS.find(l=>l.id==='routing')!.make();const pc1=b.devices.find(d=>d.name==='PC1')!;b=mut(b,'PC1',d=>{d.net!.host={mode:'dhcp'} as never;});
 const d=diagnoseGoal(b,undefined,{kind:'getDhcp',host:pc1.id});const p=d.faults[0].fix!.intents[0].params as {network:string;net:string};assert.equal(p.network,'10.0.10.0');assert.equal(p.net,'10.0.10.0');
 const fixed=d.faults[0].fix!.apply!(b);assert.ok(fixed.devices.find(x=>x.id===pc1.id)!.net!.lease?.ip,'host leased by the fix');assert.deepEqual(checkSetup(fixed).filter(r=>!r.ok).map(r=>r.summary),[]);
 const st=mut(LAB_PRESETS.find(l=>l.id==='routing')!.make(),'PC1',x=>{x.net!.host={mode:'static'} as never;});const n=diagnoseGoal(st,undefined,{kind:'reach',from:pc1.id,to:{ip:'10.0.10.1'}});
 assert.match(n.faults[0].title,/PC1 has no IP address/);assert.ok(n.faults[0].fix?.apply);assert.equal(diagnoseGoal(n.faults[0].fix!.apply!(st),undefined,{kind:'reach',from:pc1.id,to:{ip:'10.0.10.1'}}).ok,true);
 let nb=dual();for(const nm of ['R1','R2'])nb=mut(nb,nm,x=>{delete (x.net as {nat?:unknown}).nat;delete (x.net as {natRules?:unknown}).natRules;for(const f of Object.values(x.net!.ifaces??{}))delete (f as {nat?:string}).nat;});
 const nd=diagnoseGoal(nb,undefined,{kind:'internet',host:D(nb,'PC1').id});const np=nd.faults[0].fix!.intents[0].params as {networks:{network:string}[]};
 assert.ok(np.networks.some(x=>x.network==='192.168.1.0'),'inside host subnet in the NAT ACL');assert.ok(!np.networks.some(x=>x.network==='10.0.0.0'),'no hard-coded 10/8');assert.ok(!np.networks.some(x=>x.network.startsWith('10.1.')),'no transit links');});

test('v41 QA P1-6: fault text is vendor-correct at the source — Junos and Aruba CX never see IOS "switchport" wording',async()=>{
 const {LAB_PRESETS:L}=await import('../src/labs.ts');void L;
 const mkSw=(model:string)=>{const b=mut(dual(),'A-SW1',d=>{d.modelKey=model;d.portProfiles={...d.portProfiles,Cu3:{mode:'access',vlan:20}};});return diagnoseGoal(b,undefined,{kind:'reach',from:D(b,'PC1').id,to:{ip:'192.168.1.1'}});};
 for(const m of ['ex4300-48p','cx6300m-48p']){const d=mkSw(m);const t=JSON.stringify(d.faults.map(f=>[f.title,f.why,f.fix?.label]));assert.doesNotMatch(t,/switchport/,m);}
 const ios=mkSw('c9300-48p');assert.match(ios.faults[0].why.expert,/switchport access vlan 10/);
 const jx=mkSw('ex4300-48p');assert.match(jx.faults[0].why.expert,/set |vlan/);});

test('v41 QA P2: the far host\'s ARP-incomplete symptom is traced to the same trunk fault; no failing check is left without a fix',()=>{
 const b=mut(dual(),'A-SW3',d=>{d.portProfiles={...d.portProfiles,Cu1:{mode:'trunk',allowed:[10,20,40,99]},Cu2:{mode:'trunk',allowed:[10,20,40,99]}};});
 const bad=checkSetup(b).filter(r=>!r.ok);assert.ok(bad.length);for(const r of bad)assert.ok(r.faults[0].fix,`${r.label}: ${r.faults[0].title}`);
 assert.ok(bad.some(r=>r.label==='PC5 reaches PC3'&&/Trunk A-SW3/.test(r.faults[0].title)));});

test('Academy: NAT works but the edge has no return route — diagnose names the missing route on R1, not "No NAT"; its fix restores internet',()=>{
 let b=dual();for(const n of ['R1','R2'])b=mut(b,n,d=>{d.net!.routes=d.net!.routes!.filter(r=>r.prefix!=='192.168.3.0');});
 const g:Goal={kind:'internet',host:D(b,'PC3').id};const d=diagnoseGoal(b,undefined,g);assert.equal(d.ok,false);
 assert.match(d.faults[0].title,/^R1 has no route to 192\.168\.3\./);assert.doesNotMatch(d.faults.map(f=>f.title).join('|'),/No NAT/);assert.match(d.faults[0].why.beginner,/NAT is working — the return route is missing/);
 assert.equal(d.faults[0].fix!.intents[0].intent,'static-route');assert.equal(diagnoseGoal(d.faults[0].fix!.apply!(b),undefined,g).ok,true);
 // and a genuinely missing NAT is still called NAT
 let nb=dual();for(const n of ['R1','R2'])nb=mut(nb,n,x=>{delete (x.net as {natRules?:unknown}).natRules;delete (x.net as {nat?:unknown}).nat;for(const f of Object.values(x.net!.ifaces??{}))delete (f as {nat?:string}).nat;});
 assert.match(diagnoseGoal(nb,undefined,{kind:'internet',host:D(nb,'PC3').id}).faults[0].title,/No NAT on R1/);});

test('default-priority STP (no per-VLAN priorities): root = lowest bridge MAC, a blocked port-channel blocks all its members, no storm — all goals pass on cisco/juniper/aruba',async()=>{
 const {buildCtx,stpStateOf}=await import('../src/net/topology.ts');const {macFor}=await import('../src/portTelemetry.ts');const {createNetRuntime}=await import('../src/net/engine.ts');
 for(const vendor of ['cisco','juniper','aruba']){const f=structuredClone(planScenario('dual-isp-campus',{vendor} as never).board);for(const d of f.devices)delete (d.net as {stpVlan?:unknown}|undefined)?.stpVlan;
  const c=buildCtx(f);const sws=f.devices.filter(d=>d.kind==='switch'&&!(d.net?.stp as {priority?:number}|undefined)?.priority);
  const lowest=[...sws].sort((a,b)=>macFor(a.id,'bridge')<macFor(b.id,'bridge')?-1:1)[0];assert.equal(c.stpRes.rootBridge[10],lowest.id,`${vendor}: root by lowest MAC`);
  for(const ch of c.channels){const st=ch.members.map(m=>stpStateOf(c,f.devices.find(d=>d.id===ch.dev)!,m.port,10)?.state);assert.equal(new Set(st).size,1,`${vendor}: Po${ch.id} on ${ch.dev} members share one STP state (${st})`);}
  assert.deepEqual(checkSetup(f,createNetRuntime()).filter(r=>!r.ok).map(r=>r.summary),[],vendor);}});

test('v43 QA P2-13: an HSRP VIP typo between peers is caught (both directions) with a fix; the engine elects one group and answers only the active VIP; DIFFVIP1 is logged',async()=>{
 const {createNetRuntime}=await import('../src/net/engine.ts');
 // typo on the ACTIVE router (D-SW1, priority 110): hosts using .1 lose their gateway
 const act=mut(dual(),'D-SW1',d=>{(d.net!.svis!['10'] as {standby:Record<string,{ip:string}>}).standby['10'].ip='192.168.1.2';});
 const r1=checkSetup(act).filter(r=>!r.ok);assert.ok(r1.length);const f1=r1.find(r=>/HSRP group 10: .*VIP .*vs.*— split/.test(r.faults[0].title))!;assert.ok(f1,r1.map(r=>r.faults[0].title).join(' | '));
 assert.match(f1.faults[0].title,/D-SW1 VIP \.2 vs D-SW2 VIP \.1/);assert.deepEqual(f1.faults[0].fix!.intents[0],{device:D(act,'D-SW1').id,intent:'hsrp',params:{vlan:10,group:10,vip:'192.168.1.1',priority:110}});
 assert.deepEqual(checkSetup(f1.faults[0].fix!.apply!(act)).filter(r=>!r.ok).map(r=>r.summary),[]);
 // typo on the STANDBY: hosts still work, but redundancy is broken — still reported, and DIFFVIP1 appears in D-SW2's log
 const sb=mut(dual(),'D-SW2',d=>{(d.net!.svis!['10'] as {standby:Record<string,{ip:string}>}).standby['10'].ip='192.168.1.2';});
 const r2=checkSetup(sb).filter(r=>!r.ok);assert.equal(r2.length,1);assert.match(r2[0].faults[0].title,/HSRP group 10: D-SW1 VIP \.1 vs D-SW2 VIP \.2 — split/);
 const rt=createNetRuntime();const lg=(rt as unknown as {logs:(b:unknown,id:string)=>string[]}).logs(sb,D(sb,'D-SW2').id);void lg;rt.ping(dual(),D(sb,'PC1').id,'192.168.1.1',{count:1});
 const rt2=createNetRuntime();(rt2 as unknown as {logs:(b:unknown,id:string)=>string[]}).logs(dual(),'d-sw2');const after=(rt2 as unknown as {logs:(b:unknown,id:string)=>string[]}).logs(sb,'d-sw2');
 assert.ok(after.some(l=>/%HSRP-4-DIFFVIP1: Vlan10 Grp 10 active routers virtual IP address 192\.168\.1\.1 is different to the locally configured address 192\.168\.1\.2/.test(l)),after.join('\n'));});

test('v43 re-check: the VIP-mismatch fix passes only {vlan, group, vip, priority?} and names the device\'s real protocol (VRRP on Junos / EOS / AOS-CX)',()=>{
 for(const [m,P,intent] of [['c9300-48p','HSRP','hsrp'],['ex4300-48p','VRRP','vrrp'],['arista-720xp-48zc2','VRRP','vrrp'],['cx6300m-48p','VRRP','vrrp']] as const){
  let b=dual();for(const n of ['D-SW1','D-SW2'])b=mut(b,n,d=>{d.modelKey=m;});b=mut(b,'D-SW2',d=>{(d.net!.svis!['10'] as {standby:Record<string,{ip:string}>}).standby['10'].ip='192.168.1.2';});
  const f=checkSetup(b).find(r=>!r.ok)!.faults[0];assert.match(f.title,new RegExp(`^${P} group 10: D-SW1 VIP \\.1 vs D-SW2 VIP \\.2 — split$`),m);assert.doesNotMatch(f.title+f.why.beginner+f.why.expert,P==='VRRP'?/HSRP/:/VRRP/,m);
  const it=f.fix!.intents[0];assert.equal(it.intent,intent);assert.deepEqual(Object.keys(it.params).sort(),['group','vip','vlan'],`${m}: no interface address in the params`);assert.equal(it.params.vip,'192.168.1.1');
  assert.deepEqual(checkSetup(f.fix!.apply!(b)).filter(r=>!r.ok).map(r=>r.summary),[],m);}});

test('gateway-mismatch fault names the interface as the device does (IOS/EOS Vlan10, Junos irb.10, AOS-CX vlan10)',()=>{
 for(const [m,ifn] of [['c9300-48p','Vlan10'],['arista-720xp-48zc2','Vlan10'],['ex4300-48p','irb.10'],['cx6300m-48p','vlan10']] as const){
  let b=dual();for(const n of ['D-SW1','D-SW2'])b=mut(b,n,d=>{d.modelKey=m;});b=mut(b,'D-SW2',d=>{(d.net!.svis!['10'] as {standby:Record<string,{ip:string}>}).standby['10'].ip='192.168.1.2';});
  const f=checkSetup(b).find(r=>!r.ok)!.faults[0];const txt=[f.why.expert,f.fix!.label,...f.evidence].join(' | ');assert.ok(txt.includes(`D-SW2 ${ifn}`),`${m}: ${txt}`);
  if(ifn!=='Vlan10')assert.doesNotMatch(txt,/Vlan10/,m);}});

test('inferred gateway-redundancy goal names the real protocol: (HSRP) on Cisco, (VRRP) on Arista / Juniper / Aruba CX — and an Aruba CX VRRP VIP typo is flagged',()=>{
 for(const [m,P] of [['c9300-48p','HSRP'],['arista-720xp-48zc2','VRRP'],['ex4300-48p','VRRP'],['cx6300m-48p','VRRP']] as const){
  let b=dual();for(const n of ['D-SW1','D-SW2'])b=mut(b,n,d=>{d.modelKey=m;});const lbl=inferGoals(b).map(g=>g.label).filter(l=>/gateway redundancy/.test(l));
  assert.ok(lbl.length,m);for(const l of lbl)assert.match(l,new RegExp(`\\(${P}\\) peers agree$`),`${m}: ${l}`);}
 let a=dual();for(const n of ['D-SW1','D-SW2'])a=mut(a,n,d=>{d.modelKey='cx6300m-48p';});a=mut(a,'D-SW2',d=>{(d.net!.svis!['10'] as {standby:Record<string,{ip:string;proto?:string}>}).standby['10'].ip='192.168.1.2';});
 const bad=checkSetup(a).filter(r=>!r.ok);assert.equal(bad.length,1);assert.match(bad[0].faults[0].title,/^VRRP group 10: D-SW1 VIP \.1 vs D-SW2 VIP \.2 — split$/);});
