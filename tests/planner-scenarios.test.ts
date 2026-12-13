/* The how-to scenarios (src/planner/scenarios): every one builds a complete, verified network from catalog hardware,
   and the build guide types it back from factory. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {planNetwork,defaultRequest,planScenario,SCENARIOS,type ScenarioId} from '../src/planner/index.ts';
import {applianceModels,references} from '../src/references.ts';
import {isPdu,servicePorts} from '../src/service.ts';
import {runRemainingSteps} from '../src/ui/guideRunner.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import type {Board} from '../src/board.ts';

// the catalogue is the appliance list plus the reference chassis (a leaf can be either)
const CATALOG=new Set([...Object.values(applianceModels).flat().map(m=>(m as {key:string}).key),...Object.keys(references)]);

test('every scenario builds a verified network from catalog hardware',()=>{
 assert.equal(SCENARIOS.length,17);
 for(const s of SCENARIOS){
  const plan=planScenario(s.id);
  const bad=plan.checks.filter(c=>!c.ok);
  assert.deepEqual(bad.map(c=>c.label),[],`${s.id}: ${bad.length} checks fail`);
  assert.ok(plan.checks.length>=5,`${s.id}: only ${plan.checks.length} checks`);
  // catalog only: no invented models
  for(const d of plan.board.devices){const key=String(d.reference??d.modelKey??'');
   if(key)assert.ok(CATALOG.has(key),`${s.id}: ${d.name} uses ${key}, which is not in the catalog`);}
  // every rack the plan builds has A/B PDUs, and every PSU a cord
  for(const r of plan.board.racks){
   if((r as {standard?:string}).standard==='orv3')continue;
   const pdus=plan.board.devices.filter(d=>d.rack===r.id&&isPdu(d));
   assert.ok(pdus.length>=2,`${s.id}: ${r.name} has ${pdus.length} PDU(s)`);
  }
  const unfed=plan.board.devices.filter(d=>(d.hw?.psus??[]).some(p=>p.unfed));
  assert.deepEqual(unfed.map(d=>d.name),[],`${s.id}: PSUs with no cord`);
  // the plan says what it is and what the lab cannot do
  assert.ok(plan.title.length>5&&plan.summary.length>80,`${s.id}: thin summary`);
  assert.ok(s.teaches.length>=3&&s.goal.length>20,`${s.id}: thin scenario info`);
  assert.ok(plan.buildGuide.length>20,`${s.id}: ${plan.buildGuide.length} build steps`);
 }
});

test('scenario device names are stable (the how-to guides quote them)',()=>{
 const want:Partial<Record<ScenarioId,string[]>>={
  'sdwan-branch':['ISP-A','ISP-B','HQ-FW','HQ-CORE','HQ-SRV-1','BR1-FW','BR1-SW','BR1-PC-1','BR2-FW','BR2-SW','BR2-PC-1'],
  'app-hosting':['ISP / Internet','EDGE-FW-1','EDGE-FW-2','LEAF-1','LEAF-2','WEB-1','WEB-2','APP-1','APP-2','DB-1','SVC-DNS','MON-1','BASTION-1','OOB-SW','CONSOLE-1'],
  'multisite-vpn':['ISP / Internet','HQ-FW','HQ-SW','HQ-SRV-1','SITE1-RTR','SITE1-SW','SITE1-PC-1'],
  'colo-mmr':['CARRIER-1','CARRIER-2','EDGE-RTR-1','EDGE-RTR-2','CAGE-FW','CAGE-LEAF-1','CAGE-LEAF-2','CAGE-SRV-1','CAGE-SRV-2'],
  'dr-pair':['ISP / Internet','PRI-RTR','PRI-FW','PRI-SW','PRI-APP-1','PRI-DB-1','PRI-DNS','DR-RTR','DR-FW','DR-SW','DR-APP-1','DR-DB-1'],
 };
 for(const [id,names] of Object.entries(want)){
  const have=new Set(planScenario(id as ScenarioId).board.devices.map(d=>d.name));
  for(const n of names)assert.ok(have.has(n),`${id}: no device named ${n}`);
 }
});

test('dual-ISP campus replays from factory on every vendor',()=>{
 // every vendor variant rebuilds from factory: same reachability, and the shared gateway in that vendor's syntax
 for(const vendor of ['cisco','juniper','aruba','arista'] as const){
  const plan=planScenario('dual-isp-campus',{vendor:vendor as never},{unconfigured:true});
  const r=runRemainingSteps(plan.board,plan.buildGuide,new Set(),createNetRuntime(),new Map());
  assert.deepEqual(r.problems.map(p=>p.reason),[],`${vendor}: the guide did not apply cleanly`);
  for(const v of plan.buildGuide.filter(s=>s.phase==='verify'&&s.check)){
   const res=v.check!(r.board as Board);assert.ok(res.ok,`${vendor}: ${v.title} — ${res.detail}`);}
  // backup defaults keep their distance through the rebuild: an equal-cost second default would send traffic for
  // the primary router out through the backup one (EOS/NX-OS write it as `ip route P/L NH DISTANCE`)
  for(const sw of ['D-SW1','D-SW2']){const rr=(r.board as Board).devices.find(d=>d.name===sw)!.net?.routes??[];
   assert.ok(rr.some(x=>x.prefix==='0.0.0.0'&&(x as {ad?:number}).ad===10),`${vendor}: ${sw} lost the distance on its backup default`);}
  // the shared gateway survives the rebuild, in that vendor's own syntax
  const d1=(r.board as Board).devices.find(d=>d.name==='D-SW1')!;
  const sb=d1.net?.svis?.['10']?.standby?.['10'];
  assert.equal(sb?.ip,'192.168.1.1',`${vendor}: gateway lost in the rebuild`);
  assert.equal((sb as {proto?:string})?.proto,vendor==='cisco'?undefined:'vrrp',`${vendor}: protocol lost in the rebuild`);
 }
});

test('a scenario built from factory by its own guide ends up working',()=>{
 // one per pattern family, so the suite stays quick: a tunnel design, a published-service design, a two-site design
 for(const id of ['sdwan-branch','multisite-vpn','dr-pair'] as ScenarioId[]){
  const plan=planScenario(id,{},{unconfigured:true});
  const r=runRemainingSteps(plan.board,plan.buildGuide,new Set(),createNetRuntime(),new Map());
  assert.deepEqual(r.problems.map(p=>p.reason),[],`${id}: the guide did not apply cleanly`);
  // the verify steps of the guide re-run against the rebuilt board
  const verify=plan.buildGuide.filter(s=>s.phase==='verify'&&s.check);
  assert.ok(verify.length>0,`${id}: no verification steps`);
  for(const v of verify){const res=v.check!(r.board as Board);assert.ok(res.ok,`${id}: ${v.title} — ${res.detail}`);}
 }
});

test('SD-WAN branch: the vendor variants the how-to teaches all build and verify',()=>{
 const want:Record<string,string>={cisco:'c8300-2n2s-4t2x',fortinet:'fortigate-100f',meraki:'mx68'};
 for(const [vendor,model] of Object.entries(want)){
  const plan=planScenario('sdwan-branch',{vendor:vendor as never});
  assert.deepEqual(plan.checks.filter(c=>!c.ok).map(c=>c.label),[],`${vendor}: checks fail`);
  const edges=plan.board.devices.filter(d=>/^BR\d-FW$/.test(d.name));
  assert.equal(edges.length,2,`${vendor}: branch edges`);
  for(const e of edges)assert.equal(e.modelKey,model,`${vendor}: ${e.name}`);
  // both overlays exist on every branch edge, whatever the vendor
  for(const e of edges)assert.equal((e.net?.vpn?.ipsec??[]).length,2,`${vendor}: ${e.name} tunnels`);
  // branch to branch through the hub: the route exists on each spoke and the ping actually crosses
  for(const e of edges){const other=e.name==='BR1-FW'?'10.42.0.0':'10.41.0.0';
   assert.ok((e.net?.routes??[]).some(r=>r.prefix===other&&/^Tunnel/.test(r.iface??'')),`${vendor}: ${e.name} has no overlay route to the other branch`);}
  const rt=createNetRuntime(),pc=(n:string)=>plan.board.devices.find(d=>d.name===n)!.id;
  assert.ok(rt.ping(plan.board,pc('BR1-PC-1'),'10.42.0.10',{count:4}).replies?.some(r=>r.type==='echo-reply'),`${vendor}: BR1 PC cannot reach BR2 PC`);
 }
});

test('dual-ISP campus: the reference topology, address for address (v39)',()=>{
 const plan=planScenario('dual-isp-campus');const b=plan.board;
 const dev=(n:string)=>b.devices.find(d=>d.name===n);
 for(const n of ['ISP-1','ISP-2','R1','R2','D-SW1','D-SW2','A-SW1','A-SW2','A-SW3','A-SW4','PC1','PC2','PC3','PC4','PC5','Server'])assert.ok(dev(n),`missing ${n}`);
 const ip=(d:string,pred:(x:{ip?:string})=>boolean)=>Object.values(dev(d)!.net?.ifaces??{}).some(pred);
 // the provider circuits of the drawing, in RFC 5737 documentation space (v49 QA): a /30 per circuit
 for(const [rtr,addr] of [['R1','198.51.100.2'],['R1','198.51.100.6'],['R2','198.51.100.10'],['R2','198.51.100.14']] as const)
  assert.ok(ip(rtr,x=>x.ip===addr),`${rtr} has no uplink on ${addr}`);
 for(const d of ['ISP-1','ISP-2','R1','R2'])for(const x of Object.values(dev(d)!.net?.ifaces??{}))
  if(x.ip)assert.ok(!/^(1\.1\.1\.|2\.2\.2\.|3\.3\.3\.|4\.4\.4\.|5\.5\.5\.)/.test(x.ip),`${d} still uses live address space (${x.ip})`);
 // routed links to both distribution switches
 for(const [rtr,net] of [['R1','10.1.1.'],['R1','10.1.3.'],['R2','10.1.2.'],['R2','10.1.4.']] as const)
  assert.ok(ip(rtr,x=>Boolean(x.ip?.startsWith(net))),`${rtr} has no ${net}0/24 link`);
 // SVIs and the shared gateway
 for(const v of [10,20,30,40]){const n=v/10;
  assert.equal(dev('D-SW1')!.net?.svis?.[String(v)]?.ip,`192.168.${n}.254`);
  assert.equal(dev('D-SW2')!.net?.svis?.[String(v)]?.ip,`192.168.${n}.253`);
  for(const [sw,prio] of [['D-SW1',110],['D-SW2',100]] as const){
   const sb=dev(sw)!.net?.svis?.[String(v)]?.standby?.[String(v)];
   assert.equal(sb?.ip,`192.168.${n}.1`,`${sw} VLAN ${v} HSRP address`);assert.equal(sb?.priority,prio);}
 }
 // a two-member EtherChannel between the distribution switches, and dual-homed access switches
 const members=b.cables.filter(c=>[c.a.device,c.b.device].every(x=>[dev('D-SW1')!.id,dev('D-SW2')!.id].includes(x)));
 assert.equal(members.length,2,'EtherChannel members');
 for(const c of members)for(const e of [c.a,c.b])assert.equal(b.devices.find(d=>d.id===e.device)!.net?.ifaces?.[e.port]?.channelGroup?.id,1);
 for(const a of ['A-SW1','A-SW2','A-SW3','A-SW4']){
  const up=b.cables.filter(c=>[c.a.device,c.b.device].includes(dev(a)!.id)&&[c.a.device,c.b.device].some(x=>[dev('D-SW1')!.id,dev('D-SW2')!.id].includes(x)));
  assert.equal(up.length,2,`${a} uplinks`);}
 // the endpoints sit in the VLANs the drawing gives them, behind the HSRP gateway
 for(const [pc,vlan] of [['PC1',10],['PC5',20],['PC2',20],['PC3',30],['PC4',40],['Server',40]] as const){
  const h=dev(pc)!.net?.host;assert.equal(h?.gateway,`192.168.${vlan/10}.1`,`${pc} gateway`);
  assert.ok(h?.ip?.startsWith(`192.168.${vlan/10}.`),`${pc} address`);}
 // the spanning-tree root follows the HSRP active gateway, and the management VLAN is a real VLAN on every switch
 for(const v of [10,20,30,40,99]){
  assert.equal(dev('D-SW1')!.net?.stpVlan?.[String(v)],24576,`D-SW1 should be root for VLAN ${v}`);
  assert.equal(dev('D-SW2')!.net?.stpVlan?.[String(v)],28672,`D-SW2 should be backup root for VLAN ${v}`);}
 assert.equal(dev('D-SW1')!.net?.svis?.['99']?.ip,'192.168.99.254');
 assert.equal(dev('D-SW1')!.net?.svis?.['99']?.standby?.['99']?.ip,'192.168.99.1');
 for(const [i,a] of ['A-SW1','A-SW2','A-SW3','A-SW4'].entries()){
  assert.equal(dev(a)!.net?.vlans?.['99'],'MGMT',`${a} VLAN 99`);
  assert.equal(dev(a)!.net?.svis?.['99']?.ip,`192.168.99.1${i+1}`,`${a} management address`);
  assert.equal((dev(a)!.net as {defaultGateway?:string}).defaultGateway,'192.168.99.1',`${a} default gateway`);}
 // the lab tells the user how to log in (the plan text carries the credentials)
 assert.match(plan.summary+plan.rationale.join(' '),/Enable-2026!/);
 assert.deepEqual(plan.checks.filter(c=>!c.ok).map(c=>c.label),[]);
});

test('dual-ISP campus: it survives a dead distribution switch, router or uplink',()=>{
 const b=planScenario('dual-isp-campus').board;
 const id=(n:string)=>b.devices.find(d=>d.name===n)!.id;
 const off=(n:string)=>({...b,devices:b.devices.map(d=>d.name===n?{...d,power:false}:d)});
 const cut=(a:string,z:string)=>({...b,cables:b.cables.filter(c=>!([c.a.device,c.b.device].includes(id(a))&&[c.a.device,c.b.device].includes(id(z))))});
 const works=(board:Board,label:string)=>{const rt=createNetRuntime();
  assert.ok(rt.ping(board,id('PC1'),'8.8.8.8',{count:4}).replies?.some(r=>r.type==='echo-reply'),`${label}: PC1 lost the internet`);
  assert.ok(rt.ping(board,id('PC2'),'192.168.4.10',{count:4}).replies?.some(r=>r.type==='echo-reply'),`${label}: PC2 lost the server`);};
 works(b,'healthy');works(off('D-SW1'),'D-SW1 down');works(off('R1'),'R1 down');works(cut('A-SW1','D-SW1'),'A-SW1 uplink cut');
 // losing a provider circuit moves the traffic AND its translation to the other circuit of the same router
 for(const [label,board] of [['ISP-1 cable pulled',cut('R1','ISP-1')],['R1 circuit to ISP-1 shut',{...b,devices:b.devices.map(d=>d.name==='R1'?{...d,disabled:['Cu1']}:d)}]] as const){
  const rt=createNetRuntime(),r=rt.ping(board,id('PC1'),'8.8.8.8',{count:4});
  assert.ok(r.replies?.some(x=>x.type==='echo-reply'),`${label}: PC1 lost the internet`);
  const nat=(r.events??[]).map(e=>e.summary??'').find(x=>/NAT: inside local 192\.168\.1\.11/.test(x));
  assert.match(nat??'',/inside global 198\.51\.100\.6/,`${label}: should translate to R1's ISP-2 address, not its dead ISP-1 one`);
 }
 // and while both are up, the primary circuit's address is the one that goes out
 {const rt=createNetRuntime(),r=rt.ping(b,id('PC1'),'8.8.8.8',{count:3});
  const nat=(r.events??[]).map(e=>e.summary??'').find(x=>/NAT: inside local 192\.168\.1\.11/.test(x));
  assert.match(nat??'',/inside global 198\.51\.100\.2/,'healthy: PC1 leaves by ISP-1');}
});

test('first-hop redundancy is the one that vendor really runs (HSRP / VRRP / VARP)',async()=>{
 const {flavorOf}=await import('../src/cli/common.ts');
 const {runningConfig}=await import('../src/cli/ios.ts');
 const {junosSet}=await import('../src/cli/junos.ts');
 // the campus tier planner, swapped across every vendor it offers
 for(const [vendor,want] of [['cisco',/^\s*standby \d+ ip /m],['juniper',/vrrp-group \d+ virtual-address /],['aruba',/vrrp \d+ address-family ipv4/],['arista',/^\s*vrrp \d+ ipv4 /m]] as const){
  const plan=planNetwork({...defaultRequest('commercial'),vendor:vendor as never,redundancy:'high'});
  const core=plan.board.devices.find(d=>/core-1/i.test(d.name))!;
  const sb=core.net?.svis?.['10']?.standby?.['10'];
  assert.ok(sb,`${vendor}: no first-hop redundancy on the core`);
  // Cisco keeps HSRP (no proto); everyone else is marked VRRP so the engine and the renderers agree
  assert.equal((sb as {proto?:string}).proto,vendor==='cisco'?undefined:'vrrp',`${vendor}: wrong protocol stored`);
  const f=flavorOf(core),cfg=f==='junos'?junosSet(core).join('\n'):runningConfig(core);
  assert.match(cfg,want,`${vendor}: the generated config does not use that vendor's FHRP syntax`);
  if(vendor!=='cisco')assert.ok(!/^\s*standby \d+ ip /m.test(cfg),`${vendor}: still writes Cisco HSRP lines`);
  assert.deepEqual(plan.checks.filter(c=>!c.ok).map(c=>c.label),[],`${vendor}: checks fail`);
 }
});

test('dual-ISP campus: a vendor swap keeps the design and uses that vendor FHRP',()=>{
 for(const vendor of ['cisco','juniper','aruba','arista'] as const){
  const plan=planScenario('dual-isp-campus',{vendor:vendor as never});
  assert.deepEqual(plan.checks.filter(c=>!c.ok).map(c=>c.label),[],`${vendor}: checks fail`);
  const d1=plan.board.devices.find(d=>d.name==='D-SW1')!,d2=plan.board.devices.find(d=>d.name==='D-SW2')!;
  for(const v of [10,20,30,40,99]){
   const a=d1.net?.svis?.[String(v)]?.standby?.[String(v)],b=d2.net?.svis?.[String(v)]?.standby?.[String(v)];
   assert.equal(a?.ip,`192.168.${v===99?99:v/10}.1`,`${vendor}: VLAN ${v} shared gateway`);
   assert.equal((a as {proto?:string})?.proto,vendor==='cisco'?undefined:'vrrp',`${vendor}: VLAN ${v} protocol`);
   assert.equal(a?.priority,110);assert.equal(b?.priority,100);}
  assert.match(plan.title,vendor==='cisco'?/HSRP/:/VRRP/);
  // every variant replays from factory, so none carries a "cannot rebuild" warning
  assert.ok(!plan.warnings.some(w=>/variant: the lab is built and verified/.test(w)),`${vendor}: stale replay warning`);
 }
});

test('dual-ISP campus: the summary speaks each vendor\'s own syntax (no Cisco-only commands on other vendors)',()=>{
 // phrases that only exist on Cisco IOS; `channel-group N mode active` is also EOS syntax, so it is only banned on
 // Junos and AOS-CX. The router line stays IOS on purpose: R1/R2 are Catalyst 8300s in every variant, and so are the
 // Arista variant's access switches (Catalyst 9200L), so their `ip default-gateway` is right there and only there.
 const ciscoOnly=[/standby \S+ ip/,/root (primary|secondary)/,/\bHSRP\b/,/EtherChannel/];
 const want:Record<string,RegExp[]>={
  arista:[/spanning-tree mode rapid-pvst/,/spanning-tree vlan-id [\d,]+ priority 24576/,/vrrp <vlan> ipv4/,/channel-group 1 mode active/,/ip route 0\.0\.0\.0\/0 <own router>/,/Access: Catalyst switches running IOS.*`ip default-gateway 192\.168\.99\.1`/],
  juniper:[/set protocols vstp vlan \S+ bridge-priority 24k/,/vrrp-group <vlan> virtual-address/,/802\.3ad ae1/,/set routing-options static route 0\.0\.0\.0\/0/],
  aruba:[/spanning-tree vlan [\d,]+ priority 6/,/router vrrp enable/,/interface lag 1/,/lag 1/,/no shutdown/]};
 for(const [vendor,need] of Object.entries(want)){
  const p=planScenario('dual-isp-campus',{vendor:vendor as never});
  const switches=p.config.filter(l=>/^(Distribution|Access):/.test(l)).join(' ');
  const prose=[p.summary,p.topology,...p.rationale,...p.warnings,switches,...p.cabling.map(c=>c.why),...p.bom.map(b=>b.why)].join(' ');
  for(const re of [...ciscoOnly,...(vendor==='arista'?[]:[/channel-group/,/ip default-gateway/])])assert.ok(!re.test(prose),`${vendor}: Cisco-only ${re} in the summary`);
  if(vendor==='arista'){const acc=switches.slice(switches.indexOf('Access:'));assert.doesNotMatch(acc,/ip route 0\.0\.0\.0\/0/,'arista: the IOS access switches use ip default-gateway');assert.doesNotMatch(switches.slice(0,switches.indexOf('Access:')),/ip default-gateway/,'arista: the EOS pair routes');}
  for(const re of need)assert.match(switches,re,`${vendor}: summary is missing ${re}`);
 }
 // and Cisco keeps its own
 const c=planScenario('dual-isp-campus').config.join(' ');
 for(const re of [/root primary/,/standby <vlan> ip/,/channel-group 1 mode active/,/ip default-gateway/])assert.match(c,re);
});

/* ── v45 deep-networking scenarios: BGP TE, MPLS L3VPN, 802.1X NAC, multicast ──────────────────────────────────────── */
import {scenarioBuilder} from '../src/planner/scenarios/build.ts';
import {LAB_PRESETS} from '../src/labs.ts';
import {runHostCommand} from '../src/hostShell.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
const DEEP=['bgp-te','mpls-l3vpn','dot1x-nac','multicast-video'] as const;
const NAMES45:Record<typeof DEEP[number],string[]>={
 'bgp-te':['ISP-A','ISP-B','INET','EDGE-A','EDGE-B','RR-1','RR-2','CORE-1','HOST-1'],
 'mpls-l3vpn':['PE-1','P-1','PE-2','RED-CE-1','RED-CE-2','BLUE-CE-1','BLUE-CE-2','RED-PC-1','RED-PC-2','BLUE-PC-1','BLUE-PC-2'],
 'dot1x-nac':['CORE-1','ACC-1','RADIUS-1','SRV-1','PC-1','PC-2','PHONE-1','PRN-1'],
 'multicast-video':['SRC-1','R1','RP-1','R2','R3','SW-2','SW-3','RX-1','RX-2','PC-NOJOIN']};
const extraOf=(id:typeof DEEP[number])=>(scenarioBuilder(id) as unknown as (r:unknown)=>{extra:(b:Board)=>{label:string;ok:boolean}[]})(defaultRequest('commercial')).extra;
const nid=(b:Board,n:string)=>b.devices.find(d=>d.name===n)!.id;
const cutLink=(b:Board,a:string,z:string):Board=>({...b,cables:b.cables.filter(c=>!([c.a.device,c.b.device].includes(nid(b,a))&&[c.a.device,c.b.device].includes(nid(b,z))))});
const powerOff=(b:Board,n:string):Board=>({...b,devices:b.devices.map(d=>d.name===n?{...d,power:false}:d)});

test('v45 scenarios: stable names, every check (including the protocol checks) green, and a lab preset each',()=>{
 for(const id of DEEP){
  const p=planScenario(id);const have=new Set(p.board.devices.map(d=>d.name));
  for(const n of NAMES45[id])assert.ok(have.has(n),`${id}: no device named ${n}`);
  assert.deepEqual(p.checks.filter(c=>!c.ok).map(c=>c.label),[],`${id}: checks fail`);
  assert.ok(p.checks.length>=7,`${id}: only ${p.checks.length} checks`);
  const pre=LAB_PRESETS.find(x=>x.id===id);assert.ok(pre,`${id}: no lab preset`);
  assert.deepEqual(pre!.make().devices.map(d=>d.name).sort(),p.board.devices.map(d=>d.name).sort(),`${id}: preset differs from the scenario`);
 }
});

test('v45 scenarios replay from factory: 0 refusals, every verify step green, and the protocol checks hold on the rebuilt board',()=>{
 for(const id of DEEP){
  const u=planScenario(id,{},{unconfigured:true});
  const r=runRemainingSteps(u.board,u.buildGuide,new Set(),createNetRuntime(),new Map());
  assert.deepEqual(r.problems.map(p=>p.reason),[],`${id}: the guide did not apply cleanly`);
  for(const v of u.buildGuide.filter(s=>s.phase==='verify'&&s.check)){const res=v.check!(r.board as Board);assert.ok(res.ok,`${id}: ${v.title} — ${res.detail}`);}
  assert.deepEqual(extraOf(id)(r.board as Board).filter(c=>!c.ok).map(c=>c.label),[],`${id}: protocol checks fail after the rebuild`);
 }
});

test('BGP TE drill: losing ISP-A moves outbound and inbound to ISP-B',()=>{
 const b=cutLink(planScenario('bgp-te').board,'EDGE-A','ISP-A'),rt=createNetRuntime();
 assert.ok(rt.ping(b,nid(b,'HOST-1'),'8.8.8.8',{count:4}).replies?.some(x=>x.type==='echo-reply'),'HOST-1 lost the internet');
 const best=rt.bgpTable?.(b,nid(b,'INET'))?.find(r=>r.prefix==='203.0.113.0')?.paths.find(p=>p.best);
 assert.equal(best?.asPath[0],64502,'INET should now reach the enterprise through ISP-B (the prepended path is the only one left)');
});

test('MPLS L3VPN drill: the VPN depends on the label-switched core',()=>{
 const b=powerOff(planScenario('mpls-l3vpn').board,'P-1');
 assert.ok(!createNetRuntime().ping(b,nid(b,'RED-PC-1'),'10.2.0.10',{count:3}).replies?.some(x=>x.type==='echo-reply'),'RED still crosses with P-1 down');
});

test('802.1X drill: with RADIUS down every port lands in the critical VLAN',()=>{
 const b=powerOff(planScenario('dot1x-nac').board,'RADIUS-1');
 const s=createNetRuntime().authSessions?.(b,nid(b,'ACC-1'))??[];
 assert.ok(s.length>=4&&s.every(x=>x.vlan===950),`sessions: ${s.map(x=>`${x.method}/${x.status}/${x.vlan}`).join(' ')}`);
});

test('multicast drills: a receiver that leaves stops receiving; without IGMP snooping the unjoined PC is flooded',()=>{
 let b=planScenario('multicast-video').board;
 b=runHostCommand(b,createNetRuntime(),nid(b,'RX-2'),'pkill iperf').board;
 const left=(createNetRuntime().mcastSend?.(b,nid(b,'SRC-1'),'239.1.1.1')?.receivers??[]).map(String);
 assert.ok(left.includes(nid(b,'RX-1'))&&!left.includes(nid(b,'RX-2')),`receivers after RX-2 left: ${left.join(', ')}`);
 let b2=planScenario('multicast-video').board;const sw=nid(b2,'SW-2');let s=consoleStartCli(b2.devices.find(d=>d.id===sw)!);
 // the stream reaches PC-NOJOIN's port only when the switch stops snooping (the PC then discards it: it never joined)
 const reaches=(b:Board)=>(createNetRuntime().mcastSend?.(b,nid(b,'SRC-1'),'239.1.1.1')?.events??[]).some(e=>e.device===nid(b,'PC-NOJOIN'));
 assert.ok(!reaches(b2),'with snooping on the stream must not reach PC-NOJOIN');
 for(const l of ['enable','Enable-2026!','configure terminal','no ip igmp snooping','end']){const r=runLiveCli(b2,sw,s,l);b2=r.board;s=r.session;}
 assert.ok(reaches(b2),'with snooping off SW-2 floods the stream to PC-NOJOIN');
});

/* ── v46: capstone, vendor variants and mission milestones ──────────────────────────────────────────────────────── */
import {missionPlan,MISSION_SCENARIOS} from '../src/planner/mission.ts';
import {milestoneStatus} from '../src/net/mission.ts';

test('full-build: every role once — router, firewall with three zones, switches and a bonded server in the DMZ',()=>{
 for(const [label,o] of [['cisco + FortiGate',{}],['cisco + PAN-OS',{budget:'high'}],['arista edge',{vendor:'arista'}],['juniper edge',{vendor:'juniper'}],['windows servers',{server:'windows'}]] as const){
  const plan=planScenario('full-build',o as never);
  for(const n of ['ISP','EDGE-RTR','FW-1','DIST-1','DIST-2','ACC-1','SRV-1','SRV-2','PC-1','PHONE-1'])assert.ok(plan.board.devices.some(d=>d.name===n),`${label}: no device named ${n}`);
  assert.deepEqual(plan.checks.filter(c=>!c.ok).map(c=>c.label),[],`${label}: checks`);
  // every role the guided path has to configure is present exactly once
  const of=(k:string)=>plan.board.devices.filter(d=>d.kind===k).length;
  // the edge router is a switch model on the Arista and Juniper variants (what those vendors route with here)
  // two servers: SRV-1 published in the DMZ, SRV-2 inside serving DHCP and DNS to the users
  assert.equal(of('firewall'),1);assert.equal(of('server'),2);assert.ok(of('switch')+of('router')>=5,`${label}: router and switches`);
  assert.ok(plan.board.devices.some(d=>d.name==='EDGE-RTR'&&(d.net?.routes??[]).some(r=>r.prefix==='0.0.0.0')),`${label}: the edge router has a default route`);
  const fw=plan.board.devices.find(d=>d.name==='FW-1')!;
  const addressed=Object.values(fw.net?.ifaces??{}).filter(x=>x.ip);assert.equal(addressed.length,3,`${label}: outside, inside and DMZ legs`);
  const srv=plan.board.devices.find(d=>d.name==='SRV-1')!;
  assert.equal((srv.net?.hostExtra as {bond?:{members:string[]}}|undefined)?.bond?.members.length,2,`${label}: the server is bonded`);
  assert.equal(srv.net?.host?.gateway,'10.0.60.1',`${label}: the firewall is the DMZ gateway`);
  for(const sw of ['DIST-1','DIST-2'])assert.ok(!plan.board.devices.find(d=>d.name===sw)!.net?.svis?.['60'],`${label}: ${sw} must not route the DMZ`);
  const u=planScenario('full-build',o as never,{unconfigured:true});
  const r=runRemainingSteps(u.board,u.buildGuide,new Set(),createNetRuntime(),new Map());
  assert.deepEqual(r.problems.map(p=>p.reason),[],`${label}: the guide did not apply cleanly`);
  for(const v of u.buildGuide.filter(s=>s.phase==='verify'&&s.check)){const res=v.check!(r.board as Board);assert.ok(res.ok,`${label}: ${v.title} — ${res.detail}`);}
 }
 // the inside services server: scopes for the user VLANs, a zone, and both gateways relaying to it
 const fb=planScenario('full-build').board,srv2=fb.devices.find(d=>d.name==='SRV-2')!;
 assert.equal((srv2.net?.dhcpPools??[]).length,2,'SRV-2 serves the data and voice VLANs');
 assert.ok((srv2.net?.services?.dns?.records??[]).some(r=>r.name==='web.corp.lab'),'SRV-2 answers for the DMZ server');
 for(const n of ['DIST-1','DIST-2'])for(const v of [10,20])
  assert.ok((fb.devices.find(d=>d.name===n)!.net?.helpers?.[`Vlan${v}`]??[]).includes('10.0.10.10'),`${n} Vlan${v} relays DHCP to SRV-2`);
 // the Windows variant builds both servers with PowerShell (teaming, addressing, the DHCP and DNS roles)
 const win=planScenario('full-build',{server:'windows'} as never,{unconfigured:true});
 const winCli=win.buildGuide.filter(s=>s.device===win.board.devices.find(d=>d.name==='SRV-2')!.id).flatMap(s=>s.cli??[]);
 for(const c of ['powershell','New-NetLbfoTeam','New-NetIPAddress','Set-DnsClientServerAddress','Install-WindowsFeature DHCP','Add-DhcpServerv4Scope','Install-WindowsFeature DNS','Add-DnsServerPrimaryZone','New-NetFirewallRule'])
  assert.ok(winCli.some(l=>l.includes(c)),`the Windows build types ${c}`);
 assert.ok(!winCli.some(l=>/^ip (addr|link) /.test(l)),'no Linux commands in the Windows build');
 assert.ok(LAB_PRESETS.some(p=>p.id==='full-build'),'full-build lab preset');
 // the milestones are grouped by role, in build order
 const ms=missionPlan('full-build');
 assert.deepEqual(ms.map(m=>m.id.split(':')[1]).filter(x=>['physical','l2','l3','services','endpoints'].includes(x)),['physical','l2','l3','services','endpoints']);
 for(const m of ms)assert.ok(m.steps.length>0&&m.title,`${m.id}`);
});

test('capstone: every design in one network, all checks green, and it replays from factory',()=>{
 const plan=planScenario('capstone');
 for(const n of ['ISP-A','ISP-B','HQ-EDGE-1','HQ-EDGE-2','HQ-CORE-1','HQ-ACC-1','HQ-PC-1','HQ-PHONE-1','HQ-RX-1','RADIUS-1','HQ-WAN-1','PE-1','P-1','PE-2','BR1-RTR','BR1-PC-1','BR2-RTR','BR2-PC-1','DC-BORDER-1','DC-SPINE-1','DC-LEAF-1','DC-LEAF-2','DC-SRV-1','DC-VIDEO-1'])
  assert.ok(plan.board.devices.some(d=>d.name===n),`no device named ${n}`);
 assert.deepEqual(plan.checks.filter(c=>!c.ok).map(c=>c.label),[],'capstone checks');
 assert.ok(plan.checks.length>=15,`${plan.checks.length} checks`);
 // every catalog model, A/B PDUs in each rack, nothing unfed
 for(const d of plan.board.devices){const key=String(d.reference??d.modelKey??'');if(key)assert.ok(CATALOG.has(key),`${d.name} uses ${key}`);}
 assert.deepEqual(plan.board.devices.filter(d=>(d.hw?.psus??[]).some(p=>p.unfed)).map(d=>d.name),[]);
 const u=planScenario('capstone',{},{unconfigured:true});
 const r=runRemainingSteps(u.board,u.buildGuide,new Set(),createNetRuntime(),new Map());
 assert.deepEqual(r.problems.map(p=>p.reason),[],'capstone did not replay from factory');
 for(const v of u.buildGuide.filter(s=>s.phase==='verify'&&s.check)){const res=v.check!(r.board as Board);assert.ok(res.ok,`${v.title} — ${res.detail}`);}
 assert.ok(LAB_PRESETS.some(p=>p.id==='capstone'),'capstone lab preset');
});

test('capstone drills: a dead leaf or a dead edge router changes nothing a user sees',()=>{
 const b=planScenario('capstone').board,id=(n:string)=>b.devices.find(d=>d.name===n)!.id;
 for(const dead of ['DC-LEAF-1','DC-LEAF-2','HQ-EDGE-1']){
  const off={...b,devices:b.devices.map(d=>d.name===dead?{...d,power:false}:d)},rt=createNetRuntime();
  assert.ok(rt.ping(off,id('HQ-PC-1'),'10.60.10.11',{count:4}).replies?.some(x=>x.type==='echo-reply'),`${dead} down: HQ lost the data centre`);
  assert.ok(rt.ping(off,id('HQ-PC-1'),'8.8.8.8',{count:4}).replies?.some(x=>x.type==='echo-reply'),`${dead} down: HQ lost the internet`);}
});

test('vendor variants: the hard scenarios build, verify and replay on each vendor the CLI supports',()=>{
 // Junos is absent from bgp-te: `set protocols bgp group X local-address` is accepted but not stored, so the
 // loopback-sourced iBGP sessions never establish (reported to the CLI agent)
 const want:Record<string,string[]>={'bgp-te':['cisco','arista'],'multicast-video':['cisco','arista','juniper'],'dot1x-nac':['cisco','juniper'],'dual-isp-campus':['cisco','arista','juniper','aruba']};
 for(const [id,vendors] of Object.entries(want))for(const vendor of vendors){
  const plan=planScenario(id as ScenarioId,{vendor:vendor as never});
  assert.deepEqual(plan.checks.filter(c=>!c.ok).map(c=>c.label),[],`${id}/${vendor}: checks`);
  const u=planScenario(id as ScenarioId,{vendor:vendor as never},{unconfigured:true});
  const r=runRemainingSteps(u.board,u.buildGuide,new Set(),createNetRuntime(),new Map());
  assert.deepEqual(r.problems.map(p=>p.reason),[],`${id}/${vendor}: the guide did not apply cleanly`);
  for(const v of u.buildGuide.filter(s=>s.phase==='verify'&&s.check)){const res=v.check!(r.board as Board);assert.ok(res.ok,`${id}/${vendor}: ${v.title} — ${res.detail}`);}
 }
});

test('mission milestones: ordered, aligned with the guide, and every checkpoint true once its milestone is done',()=>{
 for(const id of MISSION_SCENARIOS){
  const ms=missionPlan(id as ScenarioId);
  assert.ok(ms.length>=4,`${id}: ${ms.length} milestones`);
  const u=planScenario(id as ScenarioId,{},{unconfigured:true}),steps=u.buildGuide;
  // every guide step belongs to exactly one milestone, in order
  const ids=ms.flatMap(m=>m.steps);assert.equal(ids.length,steps.length,`${id}: milestones cover every step`);
  assert.deepEqual(ids,steps.map((_,i)=>`${id}:${i}`),`${id}: milestones are contiguous and in guide order`);
  for(const m of ms){assert.ok(m.title&&m.why,`${id}/${m.id}: title and why`);
   for(const c of m.checkpoint)assert.ok(c.id&&c.kind,`${id}/${m.id}: checkpoint shape`);}
  // replay milestone by milestone: each checkpoint must hold once its own milestone is applied
  let b=u.board as Board;const done=new Set<number>();const rt=createNetRuntime();
  for(const m of ms){const idx=m.steps.map(s=>Number(s.split(':').pop()));
   const r=runRemainingSteps(b,steps.slice(0,Math.max(...idx)+1),new Set(done),rt,new Map());b=r.board as Board;idx.forEach(i=>done.add(i));
   const bad=milestoneStatus(b,m.checkpoint).filter(x=>!x.ok);
   assert.deepEqual(bad.map(x=>`${x.id}: ${x.detail}`),[],`${id}/${m.id}: checkpoint not met after its own steps`);}
 }
});

test('N2 (EOS MSTP): the Arista commercial board\'s spanning-tree roots come from what running-config shows — replaying its spanning-tree lines onto wiped switches gives the same roots',async()=>{
 const {runningConfig}=await import('../src/cli/ios.ts');const {flavorOf}=await import('../src/cli/common.ts');const K=await import('./scenario-net-kit.ts');
 const plan=planNetwork({...defaultRequest('commercial'),vendor:'arista' as never,redundancy:'high'});const b=plan.board;
 const eos=b.devices.filter(d=>d.kind==='switch'&&flavorOf(d)==='eos');assert.ok(eos.some(d=>/^CORE-1$/.test(d.name)),'the Arista variant has EOS cores');
 const roots=createNetRuntime().stp(b).rootBridge,core1=b.devices.find(d=>d.name==='CORE-1')!.id;
 for(const v of Object.keys(roots))assert.equal(roots[+v],core1,`VLAN ${v}: CORE-1 is the root the board text teaches`);
 // every switch forgets its spanning-tree settings, then gets back exactly the global spanning-tree lines its running-config prints
 const L=K.newLab();L.b={...b,devices:b.devices.map(d=>eos.includes(d)?{...d,net:{...d.net,stp:undefined,stpVlan:undefined,mst:undefined}}:d)};
 for(const d of eos)K.cli(L,d.id,['configure terminal',...runningConfig(d).split('\n').filter(l=>/^spanning-tree /.test(l)),'end']);
 assert.deepEqual(createNetRuntime().stp(L.b).rootBridge,roots,'running-config reproduces the roots');
 // and no EOS switch prints a per-VLAN priority that MSTP ignores
 for(const d of eos)assert.doesNotMatch(runningConfig(d),/^spanning-tree vlan-id \d+ priority/m,`${d.name}: a per-VLAN priority does nothing in MSTP`);
});

test('N1 (EOS): the Arista dual-ISP distribution pair runs rapid-pvst, so the taught per-VLAN priorities pick the root — in the plan, its running-config, the how-to / Mission steps and the board they rebuild',async()=>{
 const {runningConfig}=await import('../src/cli/ios.ts');const {startMission,milestoneSteps}=await import('../src/learn/mission.ts');const K=await import('./scenario-net-kit.ts');
 const roots=(b:Board)=>createNetRuntime().stp(b).rootBridge,id=(b:Board,n:string)=>b.devices.find(d=>d.name===n)!.id;
 const plan=planScenario('dual-isp-campus',{vendor:'arista' as never}),b=plan.board,d1=b.devices.find(d=>d.name==='D-SW1')!;
 for(const v of [10,20,30,40,99])assert.equal(roots(b)[v],d1.id,`D-SW1 is the planned root for VLAN ${v}`);
 // swapping the taught priorities moves the root: they are what elects it, not MAC order
 const sw={...b,devices:b.devices.map(d=>/^D-SW[12]$/.test(d.name)?{...d,net:{...d.net,stpVlan:Object.fromEntries(Object.keys(d.net!.stpVlan!).map(v=>[v,d.name==='D-SW1'?28672:24576]))}}:d)};
 for(const v of [10,20,30,40,99])assert.equal(roots(sw)[v],id(b,'D-SW2'),`swapped priorities: D-SW2 roots VLAN ${v}`);
 const cfg=runningConfig(d1);assert.match(cfg,/^spanning-tree mode rapid-pvst$/m);assert.match(cfg,/^spanning-tree vlan-id (?:[\d,-]+,)?10(?:,[\d,-]+)? priority 24576$/m); /* EOS prints one compressed list per priority (2026-12-13) */
 const L=K.newLab();L.b=b;assert.match(K.cli(L,d1.id,['show spanning-tree vlan 10']),/Bridge ID\s+Priority\s+24586\s+\(priority 24576 sys-id-ext 10\)/,'show spanning-tree prints the taught priority');
 // the how-to and the Mission guide type the mode before the per-VLAN priorities, and the board they rebuild elects the same roots
 const start=planScenario('dual-isp-campus',{vendor:'arista' as never},{unconfigured:true});
 const cl=start.buildGuide.find(s=>s.phase==='l2'&&/^D-SW1:/.test(s.title))!.cli??[];const mi=cl.indexOf('spanning-tree mode rapid-pvst'),pi=cl.findIndex(l=>/^spanning-tree vlan-id [\d,-]+ priority/.test(l));
 assert.ok(mi>=0&&mi<pi,`guide: mode at ${mi}, first vlan-id priority at ${pi}`);
 const r=runRemainingSteps(start.board,start.buildGuide,new Set(),createNetRuntime(),new Map());assert.deepEqual(r.problems.map(p=>p.reason),[]);
 for(const v of [10,20,30,40,99])assert.equal(roots(r.board as Board)[v],id(r.board as Board,'D-SW1'),`rebuilt from the guide: D-SW1 roots VLAN ${v}`);
 const run=startMission('dual-isp',0,{vendor:'arista'}),l2=run.defs.findIndex(d=>/l2|Layer 2|VLANs/i.test(`${d.id} ${d.title}`));assert.ok(l2>=0,run.defs.map(d=>d.id).join(','));
 assert.ok(milestoneSteps(run,l2).some(s=>s.do.cli?.lines.includes('spanning-tree mode rapid-pvst')),'Mission l2 milestone teaches the mode');
 // IOS / Junos keep their default mode; AOS-CX, which defaults to MSTP like EOS, stores rapid-pvst (`spanning-tree mode rpvst`,
 // task 7); D-SW1 still roots every VLAN in each
 for(const v of ['cisco','juniper','aruba'] as const){const p=planScenario('dual-isp-campus',{vendor:v as never}).board,x=p.devices.find(d=>d.name==='D-SW1')!;
  assert.equal(x.net?.stp?.mode,v==='aruba'?'rapid-pvst':undefined,`${v}: mode`);for(const vl of [10,20,30,40,99])assert.equal(roots(p)[vl],x.id,`${v}: D-SW1 roots VLAN ${vl}`);}
});
