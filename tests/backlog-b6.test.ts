/* Backlog batch B6 (found by builders / checkers on 2026-12-13).
   1. DHCP pool exclusions: Apply and the planners store a pool's exclusions as runs ('x.1-x.20'); the AOS-CX, Junos, UniFi WAN client,
      Linux dnsmasq and FTD displays tested single addresses against that list as a Set, so an Apply-built pool showed (or leased)
      .1/.2 where the engine leases .21. IOS kept the pool's exclusions out of its running-config and lost them on the next
      `ip dhcp excluded-address` (it holds exclusions globally). One reader now: src/net/dhcpPool.ts.
   2. app-hosting: the EDGE-FW HA pair had no heartbeat link, so both units ran as primary (split brain) and WEB-1's traffic took
      either unit; a session-aware FortiGate drops a reply that returns through the other one. Now a heartbeat cable joins them,
      EDGE-FW-1 is active and EDGE-FW-2 stands by.
   3. The generic build never gave EDGE-FW-2 an inside interface (the leaves hang off EDGE-FW-1's router-on-a-stick), so its NAT and
      SSH steps could not be typed. A FortiGate cabled to a twin by a heartbeat link is an HA member: the build joins the pair
      (FGCP: the secondary takes the primary's configuration) instead of configuring the secondary on its own. */
import test from 'node:test';import assert from 'node:assert/strict';
import {make,type Device} from '../src/board.ts';
import {exclRuns,poolSpan,isExcluded} from '../src/net/dhcpPool.ts';
import {arubaRunning} from '../src/cli/aruba.ts';
import {junosSet} from '../src/cli/junos.ts';
import {ftdRunning} from '../src/cli/ftd.ts';
import {commandsFor} from '../src/cli/intents.ts';
import {compileUnifi,defaultSite} from '../src/cli/unifi.ts';
import {newLab,place,cable,cli,sh,dev,ifn,type Lab} from './scenario-net-kit.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const N='10.9.10',POOL=()=>({name:'USERS',network:`${N}.0`,mask:'255.255.255.0',gateway:`${N}.1`,dns:'8.8.8.8',excluded:[`${N}.1-${N}.20`]}); /* what Apply / campus.ts store */
const box=(kind:Any,modelKey:string,net:Any):Device=>({...make(kind,0),id:'d',name:'D',modelKey,net:{setupDone:true,...net}} as Any);

test('1: the shared reader takes every stored shape: runs, IOS "A B", single addresses, one-per-address lists; overlaps merge',()=>{
 assert.deepEqual(exclRuns([`${N}.30 ${N}.31`,`${N}.1-${N}.20`,`${N}.40`,`${N}.21`]).length,3,'.1-.21 merge, .30-.31, .40');
 assert.equal(poolSpan(POOL())!.first,`${N}.21`);assert.equal(poolSpan(POOL())!.last,`${N}.254`);
 assert.deepEqual(poolSpan({...POOL(),excluded:[`${N}.1 ${N}.20`,`${N}.250-${N}.254`]}),{first:`${N}.21`,last:`${N}.249`},'two runs trim both ends');
 assert.deepEqual(poolSpan({...POOL(),excluded:Array.from({length:20},(_,i)=>`${N}.${i+1}`)}),{first:`${N}.21`,last:`${N}.254`},'a CLI parser\'s one-per-address list');
 assert.ok(isExcluded(`${N}.1`,[`${N}.1 ${N}.1`]),'the Doctor\'s gateway-only exclusion');assert.equal(poolSpan({...POOL(),excluded:[`${N}.1-${N}.254`]}),undefined,'nothing left to lease');
});

test('1: an Apply-built pool (.1-.20 excluded) shows .21 as its first address on AOS-CX, Junos, FTD and Linux dnsmasq',()=>{
 assert.match(arubaRunning(box('switch','cx-6300m-48lg4c',{dhcpPools:[POOL()]})),new RegExp(`range ${N}\\.21 ${N}\\.254 prefix-len 24`),'AOS-CX dhcp-server range');
 assert.ok(junosSet(box('switch','ex4300-48p',{dhcpPools:[POOL()]})).includes(`set access address-assignment pool USERS family inet range R1 low ${N}.21 high ${N}.254`),'Junos address-assignment range');
 assert.match(ftdRunning(box('firewall','fpr-1140',{ifaces:{Cu2:{ip:`${N}.1`,mask:'255.255.255.0',nat:'inside'}},dhcpPools:[POOL()]})),new RegExp(`dhcpd address ${N}\\.21-${N}\\.254 inside`),'FTD dhcpd address (was a fixed .100-.200 the engine never used)');
 const L=newLab();place(L,'server','SRV-1','r660' as never);L.b.devices[0].net={host:{mode:'static',ip:`${N}.5`,mask:'255.255.255.0'},dhcpPools:[POOL()]} as Any;
 assert.match(sh(L,'srv-1','cat /etc/dnsmasq.conf').out,new RegExp(`dhcp-range=USERS,${N}\\.21,${N}\\.254,255\\.255\\.255\\.0`),'dnsmasq dhcp-range');
});

/** an IOS router serving POOL() to one DHCP PC */
function iosLab():Lab{const L=newLab();place(L,'router','R1','c8300-2n2s-4t2x' as never);place(L,'workstation','PC1','optiplex-7010t' as never);
 const r=dev(L,'r1'),port=Object.keys(r.net?.ifaces??{})[0]??'Cu1';void port;cable(L,'r1','Cu2','pc1','Cu1');
 L.b={...L.b,devices:L.b.devices.map(d=>d.id==='r1'?{...d,net:{...d.net,setupDone:true,ipRouting:true,ifaces:{Cu2:{ip:`${N}.1`,mask:'255.255.255.0'}},dhcpPools:[POOL()]}}:d.id==='pc1'?{...d,net:{...d.net,host:{mode:'dhcp'}}}:d) as Any};return L;}
const lease=(L:Lab)=>{L.b=L.rt.dhcpRenew(L.b,'pc1').board;return dev(L,'pc1').net?.lease?.ip;};

test('1: IOS holds exclusions globally: an Apply-built pool\'s .1-.20 shows as `ip dhcp excluded-address`, and survives the next typed exclusion',()=>{
 const L=iosLab();assert.equal(lease(L),`${N}.21`,'the engine leases .21 (it always read runs)');
 assert.match(cli(L,'r1',['show running-config']),new RegExp(`^ip dhcp excluded-address ${N}\\.1 ${N}\\.20$`,'m'),'running-config shows the exclusion the pool enforces');
 cli(L,'r1',['configure terminal',`ip dhcp excluded-address ${N}.21`,'end']);
 const run=cli(L,'r1',['show running-config']);assert.match(run,new RegExp(`^ip dhcp excluded-address ${N}\\.1 ${N}\\.20$`,'m'));assert.match(run,new RegExp(`^ip dhcp excluded-address ${N}\\.21$`,'m'));
 L.b={...L.b,devices:L.b.devices.map(d=>d.id==='pc1'?{...d,net:{...d.net,lease:undefined}}:d) as Any};assert.equal(lease(L),`${N}.22`,'.1-.20 still excluded after a typed exclusion (it used to reset the pool to .21 only, so the PC got .2)');
 cli(L,'r1',['configure terminal',`no ip dhcp excluded-address ${N}.1 ${N}.20`,'end']);assert.doesNotMatch(cli(L,'r1',['show running-config']),new RegExp(`excluded-address ${N}\\.1 `),'and `no` removes it like any typed exclusion');
});

test('1: the dhcp-pool intent types one IOS line per run, whatever shape the exclusions are stored in',()=>{
 const r=box('router','c8300-2n2s-4t2x',{});const lines=(ex:string[])=>((commandsFor(r,'dhcp-pool',{poolName:'P',net:`${N}.0`,mask:'255.255.255.0',gw:`${N}.1`,dns:'8.8.8.8',excluded:ex},{wrap:false}) as Any).body as string[]).filter(l=>/excluded/.test(l));
 assert.deepEqual(lines([`${N}.1-${N}.20`]),[`ip dhcp excluded-address ${N}.1 ${N}.20`],'a run (was typed as `… 10.9.10.1-10.9.10.20 …`, which IOS refuses)');
 assert.deepEqual(lines([`${N}.1 ${N}.1`]),[`ip dhcp excluded-address ${N}.1`],'IOS form, one address');
 assert.deepEqual(lines([`${N}.1-${N}.10`,`${N}.250-${N}.254`]),[`ip dhcp excluded-address ${N}.1 ${N}.10`,`ip dhcp excluded-address ${N}.250 ${N}.254`],'two runs, two lines');
});

test('1: a UniFi gateway WAN in DHCP mode leases past an upstream Apply-built pool\'s exclusions',()=>{
 const L=newLab();place(L,'router','UP','c8300-2n2s-4t2x' as never);place(L,'router','UDM','udm-pro' as never);
 const gw=dev(L,'udm'),s=defaultSite(L.b,gw);cable(L,'up','Cu2','udm',s.wan.wan1.port);
 L.b={...L.b,devices:L.b.devices.map(d=>d.id==='up'?{...d,net:{...d.net,setupDone:true,ifaces:{Cu2:{ip:`${N}.1`,mask:'255.255.255.0'}},dhcpPools:[POOL()]}}:d) as Any};
 s.wan.wan1={...s.wan.wan1,mode:'dhcp'};const r=compileUnifi(L.b,'udm',s);
 assert.ok(r.notes.some(n=>n.includes(`${N}.21/24 via DHCP from`)),`WAN lease: ${r.notes.join(' | ')}`);void ifn;
});

test('1: the Packet Tracer export starts an Apply-built pool at .21 (START_IP), and PT\'s own form still round-trips',async()=>{
 const {writePtServices}=await import('../src/interop/pt/services.ts');const start=(p:Any)=>JSON.stringify(writePtServices({dhcpPools:[p]} as Any).nodes).match(/"START_IP","attrs":\{\},"text":"([\d.]+)"/)?.[1];
 assert.equal(start(POOL()),`${N}.21`,'Apply\'s run (was the network address: only PT\'s own `net prev` form was read)');assert.equal(start({...POOL(),excluded:[`${N}.0 ${N}.99`]}),`${N}.100`,'PT\'s own import form still round-trips');
 /* checker round 1: no exclusion and tail-only exclusions agree — START_IP is the first usable address (was the network address with none) */
 assert.equal(start({...POOL(),excluded:undefined}),`${N}.1`,'no exclusion');assert.equal(start({...POOL(),excluded:[`${N}.250-${N}.254`]}),`${N}.1`,'tail-only exclusion');
});

/** the app-hosting board as Apply builds it, WEB-1 pinging the internet test host */
async function appHosting(){const {planScenario}=await import('../src/planner/index.ts');const {createNetRuntime}=await import('../src/net/engine.ts');
 const L:Lab={b:planScenario('app-hosting' as never,{} as never).board,rt:createNetRuntime(),log:[]};return L;}
const out=(L:Lab)=>{L.rt.ping(L.b,'web-1','8.8.8.8',{count:1});const p=L.rt.ping(L.b,'web-1','8.8.8.8',{count:3});return {ok:p.ok,devs:new Set((p.events??[]).map((e:Any)=>e.device as string))};};

test('2: app-hosting: EDGE-FW-1 is the active unit and EDGE-FW-2 stands by (a heartbeat link joins them), so WEB-1 reaches the internet through EDGE-FW-1 only, also once FortiOS tracks sessions',async()=>{
 const L=await appHosting();const h1=L.rt.haStatus(L.b,'edge-fw-1'),h2=L.rt.haStatus(L.b,'edge-fw-2');
 assert.equal(h1.role,'primary',h1.reason);assert.equal(h2.role,'secondary',`EDGE-FW-2: ${h2.reason}`);
 const hb=L.b.cables.find(c=>[c.a.device,c.b.device].sort().join()==='edge-fw-1,edge-fw-2');assert.ok(hb,'a heartbeat cable between the units');
 for(const id of ['edge-fw-1','edge-fw-2'])assert.deepEqual((dev(L,id).net as Any).ha.hbPorts,[hb!.a.device===id?hb!.a.port:hb!.b.port],`${id} heartbeats on that cable`);
 assert.match(cli(L,'edge-fw-1',['get system ha status']),/Primary: EDGE-FW-1[\s\S]*Secondary: EDGE-FW-2/,'FortiOS shows the cluster');
 let r=out(L);assert.ok(r.ok,'WEB-1 reaches 8.8.8.8');assert.ok(r.devs.has('edge-fw-1'),'through the active unit');assert.ok(!r.devs.has('edge-fw-2'),'never the standby (both ways)');
 /* any FortiOS edit turns on the session-aware model, which drops a reply that returns through the unit that did not see the request */
 cli(L,'edge-fw-1',['config system global','set hostname EDGE-FW-1','end']);r=out(L);assert.ok(r.ok,'still reaches 8.8.8.8 with sessions tracked');assert.ok(!r.devs.has('edge-fw-2'));
 /* failover: EDGE-FW-1 dies, EDGE-FW-2 takes over; the leaves' and the ISP's floating routes follow it */
 L.b={...L.b,devices:L.b.devices.map(d=>d.id==='edge-fw-1'?{...d,power:false}:d) as Any};r=out(L);assert.ok(r.ok,'WEB-1 still reaches 8.8.8.8 after a failover');assert.ok(r.devs.has('edge-fw-2')&&!r.devs.has('edge-fw-1'),'through EDGE-FW-2 alone');
});

/** type every build step's CLI in order (hosts through their shell), the way a learner works through the plan; returns the board and any step left undone */
async function typeBuild(b0:Any){const {buildPlan}=await import('../src/net/build.ts');const {runLiveCli,runHostSession,initialCli}=await import('../src/manage.ts');const {createNetRuntime}=await import('../src/net/engine.ts');
 const rt=createNetRuntime();let b=b0;const errs:string[]=[];
 for(let i=0;i<120;i++){const s=buildPlan(b).steps.find((x:Any)=>!x.done);if(!s)return {b,rt,stuck:undefined,errs};
  for(const c of s.cli){const d=b.devices.find((x:Any)=>x.id===c.device);let ss:Any=d.kind==='server'||d.kind==='workstation'?{}:initialCli;
   for(const l of c.lines){const r:Any=d.kind==='server'||d.kind==='workstation'?runHostSession(b,rt,c.device,ss,l):runLiveCli(b,c.device,ss,l,rt);b=r.board;ss=r.session;if(/parse error|Command fail|% Invalid/.test(r.output))errs.push(`${s.id} ${c.device}: ${l} → ${r.output.split('\n')[0]}`);}}
  const P=buildPlan(b);if(!(P.steps.find((x:Any)=>x.id===s.id)?.done??!P.active))return {b,rt,stuck:s,errs};} /* a finished plan goes quiet: buildPlan hides its steps once every one is done */
 return {b,rt,stuck:{id:'(loop)'},errs};}

test('3: the generic build treats EDGE-FW-2 as EDGE-FW-1\'s HA member: no addressing / NAT / SSH steps of its own, one HA step for the pair, and every step can be typed to the end',async()=>{
 const {planScenario}=await import('../src/planner/index.ts');const {buildPlan}=await import('../src/net/build.ts');
 const u=planScenario('app-hosting' as never,{} as never,{unconfigured:true}).board;const st=buildPlan(u).steps;
 assert.deepEqual(st.filter((s:Any)=>s.device==='edge-fw-2'||s.cli.some((c:Any)=>c.device==='edge-fw-2')).map((s:Any)=>s.id),['build:ha:edge-fw-1'],'EDGE-FW-2 appears only in the HA step');
 assert.ok(!JSON.stringify(st).includes('port16"\\n  set ip')&&!st.some((s:Any)=>s.cli.some((c:Any)=>c.lines.some((l:string)=>/edit "port16"/.test(l)))),'the heartbeat link is not addressed as a routed /31');
 const ha=st.find((s:Any)=>s.id==='build:ha:edge-fw-1')!;assert.deepEqual(ha.cli.map((c:Any)=>c.device),['edge-fw-1','edge-fw-2'],'typed on both units');
 for(const c of ha.cli){assert.ok(c.lines.includes('config system ha')&&c.lines.includes('  set mode a-p')&&c.lines.includes('  set hbdev "port16" 50')&&c.lines.includes('  set override enable'),c.lines.join('|')); /* override is per unit (not synced): on both */}
 assert.ok(ha.cli[0].lines.includes('  set priority 150')&&ha.cli[1].lines.includes('  set priority 100'),'the primary wins the election');
 const r=await typeBuild(u);assert.equal(r.stuck?.id,undefined,`a step that typing cannot complete: ${r.stuck?.id} (${r.errs.join(' | ')})`);assert.deepEqual(r.errs,[],'no FortiOS line refused');
 {const P=buildPlan(r.b);assert.ok(!P.active&&P.design.mode==='campus'&&P.steps.every((x:Any)=>x.done),'the plan is finished, not abandoned');}
 r.rt.ping(r.b,'web-1','8.8.8.8',{count:1});const pg=r.rt.ping(r.b,'web-1','8.8.8.8',{count:3});assert.ok(pg.ok,'the typed build reaches the internet');assert.ok(!(pg.events??[]).some((e:Any)=>e.device==='edge-fw-2'),'through the primary only');
 assert.equal(r.rt.haStatus(r.b,'edge-fw-1').role,'primary');assert.equal(r.rt.haStatus(r.b,'edge-fw-2').role,'secondary');
 const applied=st.reduce((b:Any,s:Any)=>s.apply(b),u);assert.equal(r.rt.haStatus(applied,'edge-fw-2').role,'secondary','Apply stores what the typed lines store');
});

/* ---- checker round 1 (NO-GO on a65e5f6) ---- */
test('R1-2: an IOS pool sub-mode edit (dns-server, network, lease…) keeps Apply\'s exclusions on every pool (commercial/cisco CORE-1)',async()=>{
 const {planNetwork}=await import('../src/planner/index.ts');const {createNetRuntime}=await import('../src/net/engine.ts');
 const L:Lab={b:planNetwork({tier:'commercial',vendor:'cisco'} as Any).board,rt:createNetRuntime(),log:[]};
 const core=L.b.devices.find((d:Any)=>d.net?.dhcpPools?.length&&d.kind!=='server')!,p0=(core.net as Any).dhcpPools[0],pfx=p0.network.split('.').slice(0,3).join('.')+'.';
 const pc=L.b.devices.find((d:Any)=>d.net?.lease?.ip?.startsWith(pfx))!;assert.equal(pc.net!.lease!.ip,`${pfx}21`,'Apply leases .21');
 const runs=()=>cli(L,core.id,['show running-config']).split('\n').filter(l=>/^ip dhcp excluded-address/.test(l)).length;const before=runs();assert.ok(before>=5,'one line per pool');
 cli(L,core.id,['configure terminal',`ip dhcp pool ${p0.name}`,'dns-server 1.1.1.1','end']);
 assert.equal(runs(),before,'every pool keeps its exclusion in the running-config (the edit used to rebuild all pools from the empty global list)');
 L.b={...L.b,devices:L.b.devices.map(d=>d.id===pc.id?{...d,net:{...d.net,lease:undefined}}:d) as Any};L.b=L.rt.dhcpRenew(L.b,pc.id).board;
 assert.equal(dev(L,pc.id).net?.lease?.ip,`${pfx}21`,'a renewing PC still gets .21, not .4');
});

/** ISP – FW-A, FW-A – FW-B (two FortiGate-100F cabled directly), each with its own LAN switch and PC: an internal segmentation firewall, not an HA pair */
function segLab(){const L=newLab();place(L,'router','ISP','c8300-2n2s-4t2x' as never,{name:'ISP'});place(L,'firewall','FW-A','fortigate-100f' as never,{name:'FW-A'});place(L,'firewall','FW-B','fortigate-100f' as never,{name:'FW-B'});
 place(L,'switch','SW-A',undefined,{name:'SW-A'});place(L,'workstation','PC-A','optiplex-7010t' as never);place(L,'switch','SW-B',undefined,{name:'SW-B'});place(L,'workstation','PC-B','optiplex-7010t' as never);
 L.b={...L.b,devices:L.b.devices.map((d:Any)=>d.id==='isp'?{...d,net:{setupDone:true,ifaces:{Cu1:{ip:'8.8.8.8',mask:'255.255.255.255'},Cu2:{ip:'203.0.113.1',mask:'255.255.255.252'}}}}:d)};
 cable(L,'isp','Cu2','fw-a','Cu1');cable(L,'fw-a','Cu5','fw-b','Cu5');cable(L,'fw-a','Cu3','sw-a','Cu1');cable(L,'sw-a','Cu2','pc-a','Cu1');cable(L,'fw-b','Cu3','sw-b','Cu1');cable(L,'sw-b','Cu2','pc-b','Cu1');return L;}

test('R1-3: two FortiGates cabled to each other are an HA pair only when they serve the same neighbours: a segmentation firewall keeps its own LAN block',async()=>{
 const {buildPlan}=await import('../src/net/build.ts');const D=buildPlan(segLab().b).design;
 assert.deepEqual(D.ha,[],'FW-B has its own LAN (SW-B, PC-B): not a standby of FW-A');
 assert.ok(D.blocks.some((k:Any)=>k.hosts.some((h:Any)=>h.id==='pc-b')),'PC-B\'s LAN is still built');assert.ok(D.l3.some((d:Any)=>d.id==='fw-b'),'FW-B routes');
});

test('R1-5/7: each pair gets its own HA group name (two pairs never merge), and the HA step tells the twin units apart by role',async()=>{
 const {planScenario}=await import('../src/planner/index.ts');const {buildPlan}=await import('../src/net/build.ts');
 const u=planScenario('app-hosting' as never,{} as never,{unconfigured:true}).board;const ha=buildPlan(u).steps.find((s:Any)=>s.id==='build:ha:edge-fw-1')!;
 const gn=ha.cli.map((c:Any)=>c.lines.find((l:string)=>/set group-name/.test(l)));assert.equal(gn[0],gn[1],'one name on both units');assert.doesNotMatch(gn[0],/"HA-1"/,'not a fixed name every pair would share');
 assert.match(gn[0],/"HA-EDGE-FW-1"/,'named after the primary');
 const applied=ha.apply(u);assert.equal((applied.devices.find((d:Any)=>d.id==='edge-fw-2').net as Any).ha.group,'HA-EDGE-FW-1','Apply stores the same name');
 /* both units are "FortiGate-100F" on an unconfigured board: the text names them by role and the heartbeat port, never "FortiGate-100F to FortiGate-100F" */
 assert.doesNotMatch(ha.title,/FortiGate-100F to FortiGate-100F/);assert.match(ha.title,/primary/);assert.match(ha.title,/secondary/);assert.doesNotMatch(ha.why,/elect FortiGate-100F active and FortiGate-100F/);
});

test('R1-9/11: UniFi DHCP starts at the pool\'s first leasable address; FTD never leases its own interface address',async()=>{
 const {unifiSiteFor}=await import('../src/planner/wifi.ts');
 const L=newLab();place(L,'router','UDM','udm-pro' as never);L.b={...L.b,devices:L.b.devices.map(d=>({...d,net:{dhcpPools:[{...POOL(),excluded:[`${N}.1-${N}.20`,`${N}.250-${N}.254`]}]}})) as Any};
 const s=unifiSiteFor(L.b,'udm',{} as Any,[{id:10,name:'USERS',subnet:`${N}.0/24`,gateway:`${N}.1`,purpose:''}])!;
 assert.equal(s.networks[0].dhcp.start,`${N}.21`,'first leasable (was the highest exclusion end + 1, capped near the top)');
 assert.equal(s.networks[0].dhcp.end,`${N}.249`,'exclusions at the top of the pool trim its end (B6 checker r2)');
 const fw=(ex?:string[])=>ftdRunning(box('firewall','fpr-1140',{ifaces:{Cu2:{ip:`${N}.1`,mask:'255.255.255.0',nat:'inside'}},dhcpPools:[{...POOL(),excluded:ex}]}));
 assert.match(fw(undefined),new RegExp(`dhcpd address ${N}\\.2-${N}\\.254 inside`),'no exclusions: the range skips the interface\'s own .1 (ASA/FTD refuse a range that holds it)');
 assert.match(fw([`${N}.200-${N}.254`]),new RegExp(`dhcpd address ${N}\\.2-${N}\\.199 inside`),'and stays inside the subnet\'s leasable span');
});

/* ---- FortiOS checks once B1 is on main (checker findings 1 and 4) ---- */
test('R1-1: a FortiGate shows an Apply-built pool from .21 (start-ip) and still leases ≥ .21 after a FortiOS edit (small-business/juniper FW-1); firewall.ts reads the shared helper',async()=>{
 const {planNetwork}=await import('../src/planner/index.ts');const {createNetRuntime}=await import('../src/net/engine.ts');const {poolSpans}=await import('../src/cli/firewall.ts');const {freeSpans}=await import('../src/net/dhcpPool.ts');
 const L:Lab={b:planNetwork({tier:'small-business',vendor:'juniper'} as Any).board,rt:createNetRuntime(),log:[]};const fw=L.b.devices.find(d=>d.name==='FW-1')!,p0=(fw.net as Any).dhcpPools[0],pfx=p0.network.split('.').slice(0,3).join('.')+'.';
 const start=new RegExp(`set start-ip ${pfx.replace(/\./g,'\\.')}21\\b`);
 assert.match(cli(L,fw.id,['show system dhcp server']),start,'start-ip .21 (the excluded list holds runs)');
 cli(L,fw.id,['config system global','set hostname FW-1','end']);
 assert.match(cli(L,fw.id,['show system dhcp server']),start,'still .21 after an edit recompiles the FortiOS config');
 const pc=L.b.devices.find(d=>d.net?.lease?.ip?.startsWith(pfx))!;L.b={...L.b,devices:L.b.devices.map(d=>d.id===pc.id?{...d,net:{...d.net,lease:undefined}}:d) as Any};L.b=L.rt.dhcpRenew(L.b,pc.id).board;
 const ip=dev(L,pc.id).net?.lease?.ip!;assert.ok(Number(ip.split('.')[3])>=21,`lease after the edit: ${ip}`);
 /* one exclusion reader: FortiOS ip-ranges are the shared free stretches, gateway left out */
 const P={...POOL(),excluded:[`${N}.1-${N}.20`,`${N}.100 ${N}.110`]};assert.deepEqual(poolSpans(P as Any),freeSpans(P,{skip:[P.gateway]}).map(x=>({a:x.first,z:x.last})));assert.deepEqual(poolSpans(P as Any).map(x=>x.a),[`${N}.21`,`${N}.111`]);
});

test('R1-4: app-hosting HA survives FortiOS: `show system ha` prints the cluster, roles stay primary / secondary after an edit on either unit, and the build\'s Apply equals its typed lines',async()=>{
 const L=await appHosting();const sh=cli(L,'edge-fw-1',['show system ha']);
 for(const l of [/config system ha/,/set mode a-p/,/set hbdev "port16" 50/,/set group-name "HA-EDGE-FW-1"/,/set session-pickup enable/,/set priority 150/,/set override enable/])assert.match(sh,l,'show system ha prints the cluster');
 cli(L,'edge-fw-1',['config system global','set hostname EDGE-FW-1','end']);cli(L,'edge-fw-2',['config system global','set hostname EDGE-FW-2','end']);
 assert.equal(L.rt.haStatus(L.b,'edge-fw-1').role,'primary','EDGE-FW-1 stays primary after FortiOS edits');assert.equal(L.rt.haStatus(L.b,'edge-fw-2').role,'secondary','EDGE-FW-2 stays secondary');
 const r=out(L);assert.ok(r.ok&&!r.devs.has('edge-fw-2'),'and the path still avoids the standby');
 /* the build's HA step: Apply stores what typing the step's lines stores */
 const {planScenario}=await import('../src/planner/index.ts');const {buildPlan}=await import('../src/net/build.ts');const {runLiveCli,initialCli}=await import('../src/manage.ts');const {createNetRuntime}=await import('../src/net/engine.ts');
 const u=planScenario('app-hosting' as never,{} as never,{unconfigured:true}).board;const st=buildPlan(u).steps.find((s:Any)=>s.id==='build:ha:edge-fw-1')!;
 let typed=u;const rt=createNetRuntime();for(const c of st.cli){let s:Any=initialCli;for(const l of c.lines){const x=runLiveCli(typed,c.device,s,l,rt);typed=x.board;s=x.session;}}
 const applied=st.apply(u),pick=(b:Any,id:string)=>({...(b.devices.find((d:Any)=>d.id===id).net as Any).ha});
 for(const id of ['edge-fw-1','edge-fw-2'])assert.deepEqual(pick(applied,id),pick(typed,id),`${id}: Apply == typed`);
});
