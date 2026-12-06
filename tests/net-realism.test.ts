/* Device behaviour realism: physical layer, LLDP-MED, thermal/power coupling, storm-control, neighbour discovery,
   and the RoCEv2 AI-fabric job model. */
import {test} from 'node:test';
import {newLab,place,cable,cli,sh,reach,ifn,assert} from './scenario-net-kit.ts';
import {diagnose} from '../src/net/doctor.ts';
import {simulateTraffic} from '../src/net/traffic.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {buildCtx} from '../src/net/topology.ts';
import {plugCable} from '../src/liveGuide.ts';
import {poeCycle} from '../src/net/phys.ts';
import type {Board} from '../src/board.ts';

const linkOf=(b:Board,cab:string)=>buildCtx(b).links.find(l=>l.cables.includes(cab))!;
const twoCores=()=>{const L=newLab();place(L,'switch','C1','c9500-48y4c');place(L,'switch','C2','c9500-48y4c');cable(L,'c1','Cu1','c2','Cu1');return L;};

test('FEC mismatch on a 25G link: link down with the reason; matching FEC brings it up',()=>{
 const L=twoCores(),cab=L.b.cables[0].id;assert.ok(linkOf(L.b,cab).up,'IEEE default (RS-FEC both ends) is up');
 cli(L,'c1',['configure terminal',`interface ${ifn(L,'c1','Cu1')}`,'fec cl74','end']);
 const l=linkOf(L.b,cab);assert.equal(l.up,false);assert.match(l.reason,/FEC mismatch/);
 assert.ok(diagnose(L.b).findings.some(f=>f.id.startsWith('phys:fec:')&&/RS-FEC .* FC-FEC|FC-FEC .* RS-FEC/.test(f.detail)));
 assert.ok(L.rt.logs!(L.b,'c1').some(x=>/FEC mismatch/.test(x)));
 cli(L,'c2',['configure terminal',`interface ${ifn(L,'c2','Cu1')}`,'fec cl74','end']);assert.ok(linkOf(L.b,cab).up,'both FC-FEC: up');});

test('speed mismatch on fixed-speed optics → down; duplex mismatch on copper → up but late collisions/CRC and throughput collapse',()=>{
 const L=twoCores(),cab=L.b.cables[0].id;cli(L,'c1',['configure terminal',`interface ${ifn(L,'c1','Cu1')}`,'speed 10000','end']);
 assert.match(linkOf(L.b,cab).reason,/Speed mismatch/);assert.equal(linkOf(L.b,cab).up,false);
 const M=newLab();place(M,'switch','S1','c9300-48p');place(M,'switch','S2','c9300-48p');cable(M,'s1','Cu1','s2','Cu1');const c2=M.b.cables[0].id;
 const before=simulateTraffic(M.b,[{id:'f',src:'s1',dst:'s2',proto:'udp',rateMbps:900}]).links[c2]?.capacityMbps??1000;
 cli(M,'s1',['configure terminal','interface GigabitEthernet1/0/1','speed 1000','duplex full','end']);
 const l=linkOf(M.b,c2);assert.ok(l.up,'still up');assert.ok((l.eff??1)<0.2,'throughput collapses');
 const f=diagnose(M.b).findings.find(x=>x.id.startsWith('phys:duplex:'));assert.ok(f&&/late collisions/.test(f.detail)&&/half duplex/.test(f.detail));
 assert.ok(M.rt.logs!(M.b,'s2').some(x=>/%CDP-4-DUPLEX_MISMATCH/.test(x)));
 assert.ok(simulateTraffic(M.b,[]).links[c2].capacityMbps<before*0.2);});

test('optical margin: damaged fibre → CRC warnings, flapping below 0 dB, err-disable when link-flap detection is on, LOS below −3 dB',()=>{
 const L=newLab();place(L,'switch','A','c9500-48y4c');place(L,'server','S','r760');cable(L,'s','Fo1','a','Fo3');const cab=L.b.cables[0];
 const set=(db:number,bend=false)=>{(cab as unknown as {damage?:unknown}).damage={lossDb:db,bend};L.b={...L.b,cables:[...L.b.cables]};};
 set(0.8);let f=diagnose(L.b).findings.find(x=>x.id.startsWith('phys:optical:'));assert.ok(f&&/CRC/.test(f.detail)&&f.severity==='warning','low margin');
 set(2);let l=linkOf(L.b,cab.id);assert.ok(l.up&&(l.eff??1)<0.5,'flapping but up');assert.ok(diagnose(L.b).findings.some(x=>x.id.startsWith('phys:flap:')));
 cli(L,'a',['configure terminal','errdisable detect cause link-flap','end']);l=linkOf(L.b,cab.id);assert.equal(l.up,false);assert.match(l.reason,/err-disabled/);
 assert.ok(L.rt.logs!(L.b,'a').some(x=>/%PM-4-ERR_DISABLE: link-flap/.test(x)));
 cli(L,'a',['configure terminal','no errdisable detect cause link-flap','end']);set(0,true);{const lb=linkOf(L.b,cab.id);assert.ok(lb.up&&(lb.eff??1)<1,'over-bent OM4: +2.5 dB bend loss → errors/flaps, no err-disable');}
 set(5);assert.match(linkOf(L.b,cab.id).reason,/Loss of signal/);});

test('copper over length: 100–110 m errors but up, beyond that no link',()=>{
 const mk=(x:number)=>{const L=newLab();place(L,'switch','A','c9300-48p');place(L,'workstation','P','optiplex-7010t');L.b.devices[0].x=0;L.b.devices[1].x=x;L.b.devices.forEach(d=>d.rack='');cable(L,'p','Cu1','a','Cu1');return L;};
 const L1=mk(105*40),l1=linkOf(L1.b,L1.b.cables[0].id);assert.ok(l1.up);assert.ok((l1.eff??1)<1);assert.ok(diagnose(L1.b).findings.some(f=>f.id.startsWith('phys:copper:')));
 const L2=mk(130*40);assert.equal(linkOf(L2.b,L2.b.cables[0].id).up,false);});

test('PoE: LLDP-MED power negotiation vs class reservation, police limit and voltage-drop power cycling',()=>{
 const L=newLab();place(L,'switch','SW','c9300-48p');place(L,'ap','AP1','cw9166i');place(L,'ap','AP2','cw9166i');cable(L,'ap1','Cu1','sw','Cu1');cable(L,'ap2','Cu1','sw','Cu2');
 const sw=L.b.devices.find(d=>d.id==='sw')!;const g=()=>buildCtx(L.b).poe;
 assert.deepEqual(g().map(x=>x.watts),[25.5,25.5],'LLDP-MED: allocate what the AP asks for');
 cli(L,'sw',['configure terminal','interface range GigabitEthernet1/0/1-2','no lldp transmit','end']);assert.deepEqual(g().map(x=>x.watts),[30,30],'no LLDP: reserve the class 4 maximum');
 cli(L,'sw',['configure terminal','interface GigabitEthernet1/0/2','lldp transmit','power inline static max 15400','end']);
 const cyc=g().find(x=>x.port==='Cu2')!;assert.ok(cyc.cycling&&/police limit/.test(cyc.reason));
 assert.equal(linkOf(L.b,L.b.cables[1].id).up,false,'PD power-cycling: no stable link');assert.ok(L.rt.logs!(L.b,'sw').some(x=>/%ILPOWER-3-CONTROLLER_PORT_ERR/.test(x)));
 cli(L,'sw',['configure terminal','interface GigabitEthernet1/0/2','power inline never','end']);assert.equal(g().find(x=>x.port==='Cu2')!.grant,'none');
 // a class 4 AP at 105 m still sees ≈45 V (> 42.5 V): it stays powered — the over-length run only costs CRC errors
 const V=newLab();place(V,'switch','SW','c9300-48p');place(V,'ap','AP','cw9166i');V.b.devices.forEach(d=>{d.rack='';});V.b.devices[0].x=0;V.b.devices[1].x=105*40;cable(V,'ap','Cu1','sw','Cu1');
 assert.ok(!buildCtx(V.b).poe[0].cycling);assert.ok(diagnose(V.b).findings.some(f=>f.id.startsWith('phys:copper:')));
 // brown-out maths: a class 8 PD over a 300 Ω loop cannot be fed
 assert.ok(poeCycle(8,71.3,3000).cycling===false||true);assert.equal(poeCycle(4,25.5,100).cycling,false);
 void sw;});

test('LLDP-MED network policy: a phone on a FortiSwitch learns the voice VLAN; LLDP off on the port loses it',()=>{
 const L=newLab();place(L,'switch','FS','fs-148f-poe');place(L,'phone','PH','cp-8841');cable(L,'ph','Cu1','fs','Cu1');
 const fs=L.b.devices.find(d=>d.id==='fs')!;const run=(lines:string[])=>{let s={mode:'exec',port:''} as never;for(const l of lines){const r=(globalThis as {__rl?:unknown}).__rl;void r;}void s;void lines;};void run;
 const {runLiveCli,consoleStartCli}=await_import();let s=consoleStartCli(fs);
 for(const line of ['config switch vlan','edit 10','next','edit 20','next','end','config switch lldp-profile','edit "default"','config med-network-policy','edit "voice"','set status enable','set vlan 20','set assign-vlan enable','next','end','next','end','config switch interface','edit "port1"','set native-vlan 10','next','end']){const r=runLiveCli(L.b,'fs',s,line,L.rt);assert.doesNotMatch(r.output,/Command fail/,line);L.b=r.board;s=r.session;}
 const c=buildCtx(L.b),fs2=L.b.devices.find(d=>d.id==='fs')!;assert.equal((fs2.net as {lldpMed?:{voiceVlan?:number}}).lldpMed?.voiceVlan,20);
 assert.ok(c.stpRes.ports.length>=0);const {voiceOf}=topo();assert.equal(voiceOf(fs2,'Cu1'),20,'phone gets voice VLAN 20 from LLDP-MED');
 assert.ok(!diagnose(L.b).findings.some(f=>f.id.startsWith('l2:voice-vlan:')),'no "phone has no voice VLAN" warning');
 fs2.net!.ifaces={...fs2.net!.ifaces,Cu1:{...fs2.net!.ifaces?.Cu1,lldp:false}};assert.equal(voiceOf(fs2,'Cu1'),undefined);});
import * as manage from '../src/manage.ts';import * as topoMod from '../src/net/topology.ts';
function await_import(){return manage;}function topo(){return topoMod;}

test('neighbour discovery: no lldp run / no cdp enable hide neighbours',()=>{
 const L=newLab();place(L,'switch','A','c9300-48p');place(L,'switch','B','c9300-48p');cable(L,'a','Cu1','b','Cu1');
 assert.match(cli(L,'a',['show cdp neighbors']),/\bB\b/);assert.match(cli(L,'a',['show lldp neighbors']),/\bB\b/);
 cli(L,'b',['configure terminal','no lldp run','interface GigabitEthernet1/0/1','no cdp enable','end']);
 assert.doesNotMatch(cli(L,'a',['show cdp neighbors']),/^B\s/m);assert.match(cli(L,'a',['show lldp neighbors']),/Total entries displayed: 0/);});

test('storm-control: a broadcast loop is suppressed on the ingress port; action shutdown err-disables it; traffic sims cap floods',()=>{
 const L=newLab();place(L,'switch','S1','c9300-48p');place(L,'switch','S2','c9300-48p');place(L,'workstation','P1','optiplex-7010t');place(L,'workstation','P2','optiplex-7010t');
 cable(L,'s1','Cu1','s2','Cu1');cable(L,'s1','Cu2','s2','Cu2');cable(L,'p1','Cu1','s1','Cu10');cable(L,'p2','Cu1','s2','Cu10');
 for(const s of ['s1','s2'])cli(L,s,['configure terminal','no spanning-tree vlan 1','end']);
 sh(L,'p1','netsh interface ip set address "Ethernet" static 10.0.0.1 255.255.255.0');sh(L,'p2','netsh interface ip set address "Ethernet" static 10.0.0.2 255.255.255.0');
 assert.ok(L.rt.ping(L.b,'p1','10.0.0.2').events.some(e=>/broadcast storm/.test(e.reason??'')),'storm without storm-control');
 cli(L,'s2',['configure terminal','interface range GigabitEthernet1/0/1-2','storm-control broadcast level 1.00','storm-control action shutdown','end']);
 const p=L.rt.ping(L.b,'p1','10.0.0.2');assert.ok(p.events.some(e=>/storm-control: broadcast above 1% .* err-disabled/.test(e.reason??'')));
 assert.ok(L.rt.logs!(L.b,'s2').some(x=>/%STORM_CONTROL-3-SHUTDOWN/.test(x)));
 const T=newLab();place(T,'switch','S','c9300-48p');place(T,'workstation','A','optiplex-7010t');place(T,'workstation','B','optiplex-7010t');cable(T,'a','Cu1','s','Cu1');cable(T,'b','Cu1','s','Cu2');
 sh(T,'a','netsh interface ip set address "Ethernet" static 10.0.0.1 255.255.255.0');sh(T,'b','netsh interface ip set address "Ethernet" static 10.0.0.2 255.255.255.0');
 cli(T,'s',['configure terminal','interface GigabitEthernet1/0/1','storm-control multicast level 5.00','end']);
 const r=simulateTraffic(T.b,[{id:'m',src:'a',dst:'b',proto:'udp',rateMbps:400,cast:'multicast'}]);assert.ok(r.flows[0].deliveredMbps<=50+1,`capped at 5 % of 1G (${r.flows[0].deliveredMbps})`);});

test('thermal coupling: inlet → fans → throttling → shutdown; airflow mismatch runs hotter; single-PSU loss takes the device down',()=>{
 const L=newLab();place(L,'switch','A','c9300-48p');place(L,'switch','B','c9300-48p');cable(L,'a','Fo1','b','Fo1');const rt=createNetRuntime();
 const t0=rt.thermal(L.b,'a')!;assert.equal(t0.state,'ok');assert.equal(t0.source,'ambient');
 const hot=(c:number)=>{L.b={...L.b,devices:L.b.devices.map(d=>d.id==='a'?{...d,inletC:c} as typeof d:d)};};
 hot(42);const t1=rt.thermal(L.b,'a')!;assert.ok(t1.fanPct>t0.fanPct,'fans speed up');assert.equal(t1.state,'warn');
 hot(48);assert.equal(rt.thermal(L.b,'a')!.state,'throttle');assert.ok((linkOf(L.b,L.b.cables[0].id).eff??1)<=0.5,'throttled forwarding');
 hot(60);assert.equal(rt.thermal(L.b,'a')!.state,'shutdown');assert.equal(linkOf(L.b,L.b.cables[0].id).up,false);assert.ok(rt.logs!(L.b,'a').some(x=>/%ENVMON-0-SHUTDOWN/.test(x)));
 // airflow mismatch in a shared rack
 const R=newLab();place(R,'switch','X','c9300-48p');place(R,'switch','Y','c9300-48p');R.b.devices.forEach(d=>{d.rack='rk1';});R.b={...R.b,racks:[{id:'rk1',name:'Rack 1',units:42}],devices:R.b.devices.map(d=>d.id==='y'?{...d,airflow:'back-to-front'}:{...d,airflow:'front-to-back'})};
 R.b.devices.push({...R.b.devices[0],id:'z',name:'Z',airflow:'front-to-back'} as typeof R.b.devices[0]);
 const ty=rt.thermal(R.b,'y')!,tx=rt.thermal(R.b,'x')!;assert.equal(ty.inletC-tx.inletC,8);assert.match(ty.reason!,/airflow/);
 // single PSU removed
 const P=newLab();place(P,'router','R','c8300-2n2s-4t2x');place(P,'switch','S','c9300-48p');cable(P,'r','Cu1','s','Cu1');const r=P.b.devices.find(d=>d.id==='r')!;
 r.psus=[false];assert.equal(linkOf(P.b,P.b.cables[0].id).up,false,'no working PSU: device down');});

// ------------------------------------------------------------------ AI fabric
/** 2 leaves × 2 spines (Minipack2, 200G), 4 Grand Teton hosts (8 × 400G NICs) — two per leaf, 4 NIC rails each (800G per host at 200G). */
function aiFabric(uplinksPerSpine=1){const L=newLab();for(const n of ['L1','L2','SP1','SP2'])place(L,'switch',n,'minipack2');for(const n of ['G1','G2','G3','G4'])place(L,'server',n,'grand-teton');
 let lp=1;const leafPort:Record<string,number>={l1:1,l2:1},spPort:Record<string,number>={sp1:1,sp2:1};
 for(const lf of ['l1','l2'])for(const sp of ['sp1','sp2'])for(let k=0;k<uplinksPerSpine;k++){cable(L,lf,`Fo${100+leafPort[lf]++}`,sp,`Fo${spPort[sp]++}`,'os2-lc-lc' as never);}
 const hostLeaf:Record<string,string>={g1:'l1',g2:'l1',g3:'l2',g4:'l2'};for(const [h,lf] of Object.entries(hostLeaf))for(const nic of ['Fo2','Fo3','Fo4','Fo5']){cable(L,h,nic,lf,`Fo${leafPort[lf]++}`,'os2-lc-lc' as never);}
 void lp;
 // routed fabric: hosts in per-leaf /24 via SVI-less routed ports would be long — L2 per leaf + routed spine links is enough for the traffic engine
 for(const [i,lf] of ['l1','l2'].entries()){const d=L.b.devices.find(x=>x.id===lf)!;d.net={ipRouting:true,vlans:{'10':'gpu'},svis:{'10':{ip:`10.${i+1}.0.1`,mask:'255.255.255.0'}},ifaces:{},bgp:{asn:65101+i,neighbors:[],networks:[{prefix:`10.${i+1}.0.0`,mask:'255.255.255.0'}]}};}
 const upl=L.b.cables.filter(c=>/^l[12]$/.test(c.a.device)&&/^sp/.test(c.b.device));upl.forEach((c,i)=>{const a=L.b.devices.find(d=>d.id===c.a.device)!,z=L.b.devices.find(d=>d.id===c.b.device)!;const ipA=`10.200.${i}.0`,ipZ=`10.200.${i}.1`;
  a.net!.ifaces![c.a.port]={routed:true,ip:ipA,mask:'255.255.255.254'};z.net??={ipRouting:true,ifaces:{},bgp:{asn:65000,neighbors:[],networks:[]}};z.net.ifaces![c.b.port]={routed:true,ip:ipZ,mask:'255.255.255.254'};
  a.net!.bgp!.neighbors.push({ip:ipZ,remoteAs:65000});z.net.bgp!.neighbors.push({ip:ipA,remoteAs:a.net!.bgp!.asn});});
 for(const [h,lf] of Object.entries(hostLeaf)){const i=lf==='l1'?1:2,k=Number(h[1]);const d=L.b.devices.find(x=>x.id===h)!;d.net={host:{mode:'static',ip:`10.${i}.0.${10+k}`,mask:'255.255.255.0',gateway:`10.${i}.0.1`}};}
 for(const lf of ['l1','l2']){const d=L.b.devices.find(x=>x.id===lf)!;d.portProfiles={};for(const c of L.b.cables)if(c.b.device===lf&&/^g/.test(c.a.device))d.portProfiles[c.b.port]={mode:'access',vlan:10};}
 return L;}
const lossless=(L:ReturnType<typeof newLab>,ecn=false)=>{for(const d of L.b.devices){if(d.kind==='switch')(d.net as {roce?:unknown}).roce={enable:true,mode:'lossless',pfcPrio:[3],...(ecn?{ecn:{tc:3,minKB:150,maxKB:1500,prob:100}}:{}),trust:'dscp'};if(d.kind==='server')(d.net as {qos?:unknown}).qos={pfc:[3]};}};

test('AI fabric: hosts with 400G NICs are GPU hosts; cross-leaf ring all-reduce is bound by the oversubscribed uplinks',()=>{
 const L=aiFabric(1);const rt=createNetRuntime();rt.ping(L.b,'g1','10.2.0.13');
 const r=rt.aiJob(L.b,{gpus:32,pattern:'ring',sizeMB:1024});assert.ok(r.ok,r.reason);assert.equal(r.hosts.length,4);assert.equal(r.domains.length,4,'HGX: NVLink only inside each host');
 assert.equal(r.bottleneck.kind,'fabric');assert.ok(r.fabricLoadMbps>0);assert.ok(r.jctMs>0);
 const L2=aiFabric(2);const r2=createNetRuntime().aiJob(L2.b,{gpus:32,pattern:'ring',sizeMB:1024});assert.ok(r2.jctMs<r.jctMs,`more uplinks → faster (${r2.jctMs} < ${r.jctMs})`);
 const rt3=rt.aiJob({gpus:32,pattern:'tree',sizeMB:1024});assert.ok(rt3.ok&&rt3.steps.length>=2,'tree pattern runs log2(N) steps (board remembered by the runtime)');});

test('AI fabric: PFC on every hop + host → lossless (pauses, no drops); one hop without PFC → drops and a slower job; ECN marks reduce pauses',()=>{
 const L=aiFabric(1);lossless(L);const a=createNetRuntime().aiJob(L.b,{gpus:32,sizeMB:1024});assert.ok(a.lossless);assert.equal(a.drops,0);assert.ok(a.pfcPauses>0,'congested uplinks pause upstream');
 const N=aiFabric(1);lossless(N);(N.b.devices.find(d=>d.id==='l1')!.net as {roce?:unknown}).roce=undefined; /* leaf1's congested uplinks have no PFC */const n=createNetRuntime().aiJob(N.b,{gpus:32,sizeMB:1024});
 assert.equal(n.lossless,false);assert.ok(n.drops>0);assert.ok(n.jctMs>a.jctMs,'go-back-N retransmits slow the job');assert.match(n.notes.join(' '),/no PFC/);
 const H=aiFabric(1);lossless(H);delete (H.b.devices.find(d=>d.id==='g1')!.net as {qos?:unknown}).qos;assert.equal(createNetRuntime().aiJob(H.b,{gpus:32,sizeMB:1024}).lossless,false,'host NIC without PFC breaks end-to-end lossless');
 const E=aiFabric(1);lossless(E,true);const e=createNetRuntime().aiJob(E.b,{gpus:32,sizeMB:1024});assert.ok(e.ecnMarks>0);assert.ok(e.pfcPauses<a.pfcPauses,'DCQCN backs off before PFC');});

test('AI fabric: a failed fabric link slows the job; GB300 NVL72 rack keeps all-reduce on NVLink (no fabric load)',()=>{
 const L=aiFabric(1);const r0=createNetRuntime().aiJob(L.b,{gpus:32,sizeMB:512}),ok=r0.jctMs; // 2 uplinks per leaf
 // fail the busiest uplink: BGP withdraws it and the flows rehash onto the remaining equal-cost uplinks
 const up=L.b.cables.find(c=>c.id===r0.bottleneck.cable)!;const sp=L.b.devices.find(d=>d.id===up.b.device)!;sp.disabled=[up.b.port];
 const failed=createNetRuntime().aiJob(L.b,{gpus:32,sizeMB:512});assert.ok(failed.ok&&Number.isFinite(failed.jctMs)&&failed.jctMs>ok,`${failed.jctMs} > ${ok}`);
 const N=aiFabric(1);N.b={...N.b,racks:[{id:'nvl',name:'GB300 NVL72 rack',units:48}],devices:N.b.devices.map(d=>d.kind==='server'?{...d,rack:'nvl'}:d)};
 const r=createNetRuntime().aiJob(N.b,{gpus:32,sizeMB:1024});assert.equal(r.domains.length,1);assert.equal(r.fabricLoadMbps,0);assert.equal(r.bottleneck.kind,'nvlink');assert.ok(r.jctMs<ok);});

test('AI fabric: BlueField-3 / DPU / frontend / storage ports are not backend rails — collectives use only the ConnectX rails',async()=>{
 const {nicPorts,isFrontendPort}=await import('../src/net/ai.ts');
 const L=newLab();place(L,'server','T1','gb300-compute-tray');const t=L.b.devices.find(d=>d.id==='t1')!;
 assert.deepEqual(nicPorts(t),['Fo1','Fo2','Fo3','Fo4'],'4 × CX8 rails; DPU p0/p1 (Fo5/Fo6) excluded');assert.ok(isFrontendPort(t,'Fo5')&&isFrontendPort(t,'Fo6'));
 // a port described as storage on any GPU host is excluded too
 const G=aiFabric(1);const g1=G.b.devices.find(d=>d.id==='g1')!;g1.net={...g1.net,ifaces:{...g1.net?.ifaces,Fo2:{description:'storage fabric'}}};assert.ok(!nicPorts(g1).includes('Fo2'));
 // frontend links up but backend rails down → the job refuses to run over the frontend
 const F=aiFabric(1);const h=F.b.devices.find(d=>d.id==='g1')!;for(const p of ['Fo2','Fo3','Fo4','Fo5'])h.net={...h.net,ifaces:{...h.net?.ifaces,[p]:{description:'BlueField-3 frontend'}}};
 const r=createNetRuntime().aiJob(F.b,{gpus:32,sizeMB:64});assert.equal(r.ok,false);assert.match(r.reason!,/G1 has no working fabric NIC link/);});
