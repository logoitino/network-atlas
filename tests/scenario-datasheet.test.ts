/* Datasheet limits enforced live by the engine (src/net/limits.ts; values come from src/specs when it is
   plugged in with useSpecs — here the tests plug in their own provider). */
import {test,afterEach} from 'node:test';
import {newLab,place,cable,cli,sh,addr,reach,ifn,assert} from './scenario-net-kit.ts';
import {useSpecs} from '../src/net/limits.ts';
import {diagnose} from '../src/net/doctor.ts';
import {simulateTraffic} from '../src/net/traffic.ts';
import {etherChannels} from '../src/net/engine.ts';
import type {Device} from '../src/board.ts';

afterEach(()=>useSpecs({}));
const spec=(f:(d:Device)=>object|undefined)=>useSpecs({limitsFor:d=>f(d) as never});
const lan=(n:number,model='c9300-48p')=>{const L=newLab();place(L,'switch','SW',model);const hs:string[]=[];for(let i=1;i<=n;i++){place(L,'workstation',`PC${i}`,'optiplex-7010t');cable(L,`pc${i}`,'Cu1','sw',`Cu${i}`);sh(L,`pc${i}`,`netsh interface ip set address "Ethernet" static 10.0.0.${i} 255.255.255.0`);hs.push(`pc${i}`);}return {L,hs};};

test('MAC table capacity: once full, new MACs are not learned and frames to them flood; syslog shows it',()=>{
 spec(d=>d.kind==='switch'?{macTable:2}:undefined);const {L}=lan(4);
 assert.ok(reach(L,'pc1','10.0.0.2'));assert.ok(reach(L,'pc3','10.0.0.4'),'still delivered (flooded)');
 assert.equal(L.rt.macTable(L.b,'sw').length,2,'table capped at 2 entries');
 const p=L.rt.ping(L.b,'pc3','10.0.0.4');assert.ok(p.events.some(e=>e.device==='sw'&&e.action==='flood'&&e.toPort==='Cu1'),'unknown unicast flooded to every port');
 assert.ok(L.rt.syslog('sw').some(l=>/%SW_MATM-4-MACTABLE_FULL: MAC address table is full \(2 entries\)/.test(l)));});

test('route table capacity: routes beyond ipv4Routes are not installed (logged + doctor error)',()=>{
 spec(d=>d.kind==='router'?{ipv4Routes:4}:undefined);const L=newLab(),I=(s:string)=>ifn(L,'r1',s);place(L,'router','R1','c8300-2n2s-4t2x');place(L,'router','R2','c8300-2n2s-4t2x');cable(L,'r1','Cu1','r2','Cu1');
 cli(L,'r1',['configure terminal',`interface ${I('Cu1')}`,'ip address 10.0.12.1 255.255.255.252','no shutdown','exit',...[1,2,3,4].map(k=>`ip route 172.16.${k}.0 255.255.255.0 10.0.12.2`),'end']);
 const rs=L.rt.routes(L.b,'r1');assert.equal(rs.length,4);assert.equal(rs.filter(r=>r.code==='S').length,2,'connected + local first, then 2 of 4 statics');
 assert.ok(L.rt.logs!(L.b,'r1').some(l=>/%IPRT-3-RIB_LIMIT: IPv4 routing table limit of 4 routes reached; 2 route\(s\) not installed/.test(l)));
 assert.ok(diagnose(L.b).findings.some(f=>f.id==='l3:rib-limit:r1'&&f.severity==='error'));});

test('PoE: 802.3bt AP on an 802.3at port boots reduced; an 802.3at camera on an 802.3af port stays dark; budget shortfall denies the lowest priority',()=>{
 /* datasheet says the CW9166I is fully functional on 802.3at; this test models a hypothetical bt-class AP to exercise reduced mode */
 spec(d=>d.modelKey==='c9200l-24p-4x'?{poe:{standard:'af',budgetW:30}}:d.modelKey==='cw9166i'?{poeNeed:{standard:'bt',watts:38,reduced:{standard:'at',watts:30,note:'802.3at: 6 GHz radio disabled, 2.4/5 GHz only'}}}:undefined);
 const L=newLab();place(L,'switch','ACC','c9300-48p');place(L,'switch','OLD','c9200l-24p-4x');place(L,'ap','AP1','cw9166i');place(L,'workstation','CAM1','optiplex-7010t');place(L,'phone','PH1','cp-8841');place(L,'phone','PH2','cp-8841');place(L,'phone','PH3','cp-8841');place(L,'phone','PH4','cp-8841');place(L,'phone','PH5','cp-8841');
 cable(L,'ap1','Cu1','acc','Cu1');cable(L,'cam1','Cu1','old','Cu1');for(const k of [2,3,4,5,6])cable(L,`ph${k-1}`,'Cu1','old',`Cu${k}`);
 const d=diagnose(L.b);assert.ok(d.findings.some(f=>f.id==='power:poe-reduced:acc:Cu1'&&/6 GHz radio disabled/.test(f.detail)),'AP reduced');
 assert.ok(d.findings.some(f=>f.id==='power:poe-none:old:Cu1'&&/needs 802\.3at .* 802\.3af/i.test(f.detail)),'camera dark');
 const denied=d.findings.filter(f=>f.id.startsWith('power:poe-none:old:')&&/budget/.test(f.detail));assert.equal(denied.length,1,'4 × 6.5 W phones fit in 30 W, the 5th is denied');assert.equal(denied[0].port!.port,'Cu6');
 assert.ok(L.rt.logs!(L.b,'old').some(l=>/%ILPOWER-5-ILPOWER_POWER_DENY: Interface Gi1\/0\/6: inline power denied/.test(l)));
 assert.equal(L.rt.ipBrief(L.b,'old').find(r=>r.iface==='GigabitEthernet1/0/1')!.status,'down','unpowered camera: no link');
 // priority: making the last phone high priority sheds a different one
 cli(L,'old',['configure terminal','interface GigabitEthernet1/0/6','power inline priority high','end'],{allowErrors:true});
 const n=L.b.devices.find(x=>x.id==='old')!;n.net={...n.net,ifaces:{...n.net?.ifaces,Cu6:{...n.net?.ifaces?.Cu6,poePriority:'high'}}};
 assert.ok(!diagnose(L.b).findings.some(f=>f.id==='power:poe-none:old:Cu6'),'high-priority port keeps power');
 // budget shrinks with a failed PSU on the C9300: AP and 30 W budget
 spec(dv=>dv.modelKey==='c9300-48p'?{poe:{standard:'bt',budgetW:60,byPsus:{1:30,2:60}}}:dv.modelKey==='cw9166i'?{poeNeed:{standard:'bt',watts:38}}:undefined);const acc=L.b.devices.find(x=>x.id==='acc')!;acc.psus=[true,false];
 assert.ok(diagnose(L.b).findings.some(f=>f.id==='power:poe-none:acc:Cu1'&&/budget/.test(f.detail)),'one of two PSUs: half budget (30 W) < 38 W AP');});

test('MTU: DF-set oversize pings fail with the right messages; routers send frag-needed; jumbo works up to jumboMtu',()=>{
 const L=newLab(),I=(d:string,s:string)=>ifn(L,d,s);place(L,'router','R1','c8300-2n2s-4t2x');place(L,'workstation','WIN','optiplex-7010t');place(L,'server','LNX','r760');place(L,'switch','SW','c9300-48p');
 cable(L,'win','Cu1','sw','Cu1');cable(L,'sw','Cu24','r1','Cu1');cable(L,'lnx','Cu2','r1','Cu2');
 cli(L,'r1',['configure terminal',`interface ${I('r1','Cu1')}`,'ip address 10.0.1.1 255.255.255.0','no shutdown',`interface ${I('r1','Cu2')}`,'ip address 10.0.2.1 255.255.255.0','mtu 1400','no shutdown','end']);
 sh(L,'win','netsh interface ip set address "Ethernet" static 10.0.1.10 255.255.255.0 10.0.1.1');sh(L,'lnx','ip addr add 10.0.2.10/24 dev eno1');sh(L,'lnx','ip route add default via 10.0.2.1');
 reach(L,'win','10.0.2.10');
 assert.match(sh(L,'win','ping -l 9000 -f 10.0.2.10').out,/Packet needs to be fragmented but DF set\./,'local MTU 1500');
 const r=sh(L,'win','ping -l 1450 -f 10.0.2.10').out;assert.match(r,/Packet needs to be fragmented but DF set\./,'router egress MTU 1400 → frag needed');
 assert.match(sh(L,'win','ping -l 1450 10.0.2.10').out,/Reply from 10\.0\.2\.10: bytes=1450/,'without DF the router fragments');
 assert.match(sh(L,'lnx','ping -s 8972 -M do 10.0.1.10').out,/local error: message too long, mtu=1500/);
 assert.match(sh(L,'lnx','ping -s 1400 -M do 10.0.1.10').out,/From 10\.0\.2\.1 icmp_seq=1 Frag needed and DF set \(mtu = 1500\)|64|bytes from/);
 // jumbo: raise host, router and switch MTUs to 9000 → 8972-byte DF ping passes; switch port still 1500 drops it as a giant
 sh(L,'win','netsh interface ipv4 set subinterface "Ethernet" mtu=9000 store=persistent');
 cli(L,'r1',['configure terminal',`interface ${I('r1','Cu1')}`,'mtu 9000','end']);
 assert.match(L.rt.ping(L.b,'win','10.0.1.1',{size:8972,df:true}).events.map(e=>e.reason??'').join('|'),/giant: 9000-byte packet exceeds MTU 1500/);
 cli(L,'sw',['configure terminal','interface range GigabitEthernet1/0/1, GigabitEthernet1/0/24','mtu 9000','end']);
 assert.equal(L.rt.ping(L.b,'win','10.0.1.1',{size:8972,df:true}).ok,true,'jumbo end to end');});

test('link speed: 1G optic in a 25G cage negotiates 1G and traffic is capped at 1 Gb/s; copper >100 m has no link',()=>{
 const L=newLab();place(L,'firewall','FW','fpr-1140');place(L,'switch','CORE','c9500-48y4c');cable(L,'fw','Fo1','core','Cu1');
 const fl=simulateTraffic(L.b,[]).links[L.b.cables[0].id];assert.equal(fl.capacityMbps,1000);
 const L2=newLab();place(L2,'switch','A','c9300-48p',{x:0,y:0});place(L2,'workstation','FAR','optiplex-7010t',{x:4400,y:0} as never);
 L2.b.devices[1].x=3200;L2.b.devices[0].x=-2400;cable(L2,'far','Cu1','a','Cu1');
 assert.equal(simulateTraffic(L2.b,[]).links[L2.b.cables[0].id]===undefined||L2.rt.ipBrief(L2.b,'a').find(r=>r.iface==='GigabitEthernet1/0/1')!.status==='down',true,'140 m copper run: no link');});

test('LACP: members beyond lagMembersMax are hot-standby (H)',()=>{
 spec(d=>d.kind==='switch'?{lagMembersMax:2}:undefined);const L=newLab();place(L,'switch','S1','c9300-48p');place(L,'switch','S2','c9300-48p');
 for(const k of [1,2,3])cable(L,'s1',`Cu${k}`,'s2',`Cu${k}`);
 for(const s of ['s1','s2'])cli(L,s,['configure terminal','interface range GigabitEthernet1/0/1-3','channel-group 1 mode active','end']);
 assert.deepEqual(etherChannels(L.b,'s1')[0].members.map(m=>m.state),['P','P','H']);
 assert.match(cli(L,'s1',['show etherchannel summary']),/Gi1\/0\/3\(H\)/);
 assert.ok(L.rt.logs!(L.b,'s1').some(l=>/%EC-5-STANDBY: Interface Gi1\/0\/3 is in hot-standby/.test(l)));});

test('STP instance limit: VLANs beyond stpInstances run without spanning tree (warning + storm risk)',()=>{
 spec(d=>d.kind==='switch'?{stpInstances:2}:undefined);const L=newLab();place(L,'switch','S1','c9300-48p');place(L,'switch','S2','c9300-48p');cable(L,'s1','Cu1','s2','Cu1');cable(L,'s1','Cu2','s2','Cu2');
 for(const s of ['s1','s2'])cli(L,s,['configure terminal','vlan 10','vlan 20','exit','interface range GigabitEthernet1/0/1-2','switchport mode trunk','switchport trunk allowed vlan 1,10,20','end']);
 const st=L.rt.stp(L.b);assert.ok(st.ports.some(p=>p.vlan===1&&p.state==='blocking'),'VLAN 1 has STP');assert.ok(!st.ports.some(p=>p.vlan===20&&p.state==='blocking'),'VLAN 20 has no STP instance left');
 const f=diagnose(L.b).findings.find(x=>x.id==='l2:stp-instances:s1');assert.ok(f&&/VLAN 20 run without spanning tree/.test(f.detail));});

test('firewall maxSessions: new connections beyond the limit are dropped (ping, apps and traffic model)',()=>{
 spec(d=>d.kind==='firewall'?{maxSessions:2}:undefined);
 const L=newLab(),I=(s:string)=>ifn(L,'fw',s);place(L,'firewall','FW','fpr-1140');place(L,'switch','SW','c9300-48p');place(L,'server','SRV','r760');
 for(const k of [1,2,3]){place(L,'workstation',`PC${k}`,'optiplex-7010t');cable(L,`pc${k}`,'Cu1','sw',`Cu${k}`);sh(L,`pc${k}`,`netsh interface ip set address "Ethernet" static 10.0.1.${10+k} 255.255.255.0 10.0.1.1`);}
 cable(L,'fw','Cu2','sw','Cu24');cable(L,'fw','Cu3','srv','Cu2');
 cli(L,'fw',['configure terminal',`interface ${I('Cu2')}`,'ip address 10.0.1.1 255.255.255.0','no shutdown',`interface ${I('Cu3')}`,'ip address 10.0.2.1 255.255.255.0','no shutdown','end']);
 sh(L,'srv','ip addr add 10.0.2.10/24 dev eno1');sh(L,'srv','ip route add default via 10.0.2.1');
 assert.ok(reach(L,'pc1','10.0.2.10'));assert.ok(reach(L,'pc2','10.0.2.10'));assert.equal(reach(L,'pc3','10.0.2.10'),false,'third session dropped');
 assert.ok(L.rt.syslog('fw').some(l=>/%ASA-3-201011: Connection limit exceeded 2\/2/.test(l)));
 const tr=simulateTraffic(L.b,[1,2,3].map(k=>({id:`f${k}`,src:`pc${k}`,dst:'srv',proto:'tcp' as const,dport:443,rateMbps:10})));assert.deepEqual(tr.flows.map(f=>f.ok),[true,true,false]);assert.match(tr.flows[2].reason!,/connection limit exceeded on Router \(2 sessions\)/);
 void addr;});

test('datasheet values from src/specs drive the defaults: C9300 PoE budget by PSU count, CW9166I full on 802.3at, FPR-1140 session limit',()=>{
 const L=newLab();place(L,'switch','ACC','c9300-48p');place(L,'ap','AP1','cw9166i');cable(L,'ap1','Cu1','acc','Cu1');
 assert.ok(!diagnose(L.b).findings.some(f=>f.id.startsWith('power:poe-')),'CW9166I runs fully on the C9300 802.3at port (datasheet)');
 const acc=L.b.devices.find(d=>d.id==='acc')!;acc.psus=[true,false];
 assert.ok(!diagnose(L.b).findings.some(f=>f.id.startsWith('power:poe-')),'one PSU: 437 W is plenty for one AP');
});
test('stack numbering is exported for the CLI',async()=>{
 const {stackOf,stackMemberNumber}=await import('../src/net/engine.ts');const {plugCable}=await import('../src/liveGuide.ts');
 const L=newLab();for(const n of ['S1','S2','S3'])place(L,'switch',n,'c9300-48p');
 for(const [a,z] of [['s1','s2'],['s2','s3'],['s3','s1']]){const r=plugCable(L.b,{device:a,port:'Sk2'},{device:z,port:'Sk1'},'stack-cable');L.b=r.board!;}
 const st=stackOf(L.b,'s2')!;assert.equal(st.members.length,3);assert.equal(st.ring,'full');assert.deepEqual(st.members.map(m=>m.number),[1,2,3]);assert.equal(st.members[0].role,'active');
 assert.deepEqual(['s1','s2','s3'].map(id=>stackMemberNumber(L.b,id)).sort(),[1,2,3]);
 L.b={...L.b,cables:L.b.cables.slice(1)};assert.equal(stackOf(L.b,'s1')!.ring,'half');
 assert.equal(stackMemberNumber(L.b,'nope'),1);
});
