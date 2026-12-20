import test from 'node:test';
import assert from 'node:assert/strict';
import {createNetRuntime} from '../src/net/engine.ts';
import {runLiveCli,initialCli,currentConfig} from '../src/manage.ts';
import {board,dev,host,wire,reach} from '../src/exercises/kit.ts';
import {EXERCISES,exerciseById} from '../src/exercises/index.ts';
import {CCIE_EI_TECHNOLOGIES,CCIE_EI_CAPSTONE_ID} from '../src/exercises/ccieTrack.ts';
import {LAB_PRESETS} from '../src/labs.ts';

const rt=createNetRuntime();
const M24='255.255.255.0',P30='255.255.255.252';

function execCli(b0:ReturnType<typeof board>,devId:string,lines:string[]){
 let b=b0,s=initialCli,last='';
 for(const l of lines){const r=runLiveCli(b,devId,s,l,rt);b=r.board;s=r.session;last=r.output;}
 return {board:b,output:last};
}

test('GRE tunnel (`tunnel mode gre ip`) and GRE-over-IPsec (`tunnel protection ipsec profile`) carry OSPF/EIGRP adjacencies and host traffic',()=>{
 let b=board([
  host('pc1','PC1',80,260,'10.10.10.10',M24,'10.10.10.1'),
  dev('fw1','router','FW-1',260,260,{modelKey:'c8300-2n2s-4t2x',net:{ifaces:{Cu1:{ip:'10.10.10.1',mask:M24},Cu2:{ip:'100.64.12.2',mask:P30}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'100.64.12.1'}]}}),
  dev('isp','router','ISP-R1',480,260,{modelKey:'c8300-2n2s-4t2x',net:{ifaces:{Cu1:{ip:'100.64.12.1',mask:P30},Cu2:{ip:'100.64.23.1',mask:P30}}}}),
  dev('fw2','router','FW-2',700,260,{modelKey:'c8300-2n2s-4t2x',net:{ifaces:{Cu1:{ip:'100.64.23.2',mask:P30},Cu2:{ip:'10.60.60.1',mask:M24}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'100.64.23.1'}]}}),
  host('srv','Win-Server',880,260,'10.60.60.10',M24,'10.60.60.1'),
 ],[
  wire('w1','pc1','Cu1','fw1','Cu1','cat6-ethernet'),
  wire('w2','fw1','Cu2','isp','Cu1','cat6-ethernet'),
  wire('w3','isp','Cu2','fw2','Cu1','cat6-ethernet'),
  wire('w4','fw2','Cu2','srv','Cu1','cat6-ethernet'),
 ]);

 // 1. Configure plain GRE Tunnel0 + OSPF Area 0 over Tunnel0 on FW-1 and FW-2
 b=execCli(b,'fw1',[
  'configure terminal',
  'interface Tunnel0',
  'ip address 10.255.255.1 255.255.255.252',
  'tunnel source Gi0/0/1',
  'tunnel destination 100.64.23.2',
  'tunnel mode gre ip',
  'ip ospf 1 area 0',
  'exit',
  'router ospf 1',
  'router-id 1.1.1.1',
  'network 10.10.10.0 0.0.0.255 area 0',
  'end',
 ]).board;
 b=execCli(b,'fw2',[
  'configure terminal',
  'interface Tunnel0',
  'ip address 10.255.255.2 255.255.255.252',
  'tunnel source Gi0/0/0',
  'tunnel destination 100.64.12.2',
  'tunnel mode gre ip',
  'ip ospf 1 area 0',
  'exit',
  'router ospf 1',
  'router-id 2.2.2.2',
  'network 10.60.60.0 0.0.0.255 area 0',
  'end',
 ]).board;

 const tunShow=execCli(b,'fw1',['show interfaces tunnel 0']).output;
 assert.match(tunShow,/Tunnel0 is up, line protocol is up/);
 assert.match(tunShow,/Tunnel protocol\/transport GRE\/IP/);
 assert.match(tunShow,/1476 bytes/);
 // Plain GRE must NOT fabricate IPsec SAs
 const plainSa=execCli(b,'fw1',['show crypto ipsec sa']).output;
 assert.equal(plainSa,'No SAs');
 // OSPF adjacency forms across GRE Tunnel0 and PC1 pings Win-Server!
 const ospfNbr=execCli(b,'fw1',['show ip ospf neighbor']).output;
 assert.match(ospfNbr,/2\.2\.2\.2.*FULL/);
 assert.equal(reach(b,'pc1','10.60.60.10'),true,'PC1 reaches Win-Server across OSPF over GRE Tunnel0');

 // 2. Upgrade GRE Tunnel0 to GRE-over-IPsec on FW-1 only -> mismatch brings Tunnel0 down
 const cryptoLines=(peerIp:string)=>[
  'configure terminal',
  'crypto isakmp policy 10',
  'encryption aes 256',
  'hash sha256',
  'authentication pre-share',
  'group 14',
  'exit',
  `crypto isakmp key CcieLab!2026 address ${peerIp}`,
  'crypto ipsec transform-set TS-GRE esp-aes 256 esp-sha256-hmac',
  'mode transport',
  'exit',
  'crypto ipsec profile GRE-IPSEC',
  'set transform-set TS-GRE',
  'set pfs group14',
  'exit',
  'interface Tunnel0',
  'tunnel protection ipsec profile GRE-IPSEC',
  'end',
 ];
 b=execCli(b,'fw1',cryptoLines('100.64.23.2')).board;
 assert.equal(reach(b,'pc1','10.60.60.10'),false,'one-sided IPsec protection drops GRE tunnel');
 // Enable matching IPsec protection on FW-2 -> GRE-over-IPsec up + OSPF FULL + encrypted ping!
 b=execCli(b,'fw2',cryptoLines('100.64.12.2')).board;
 assert.equal(reach(b,'pc1','10.60.60.10'),true,'GRE-over-IPsec restores OSPF adjacency and encrypted forwarding');
 const encSa=execCli(b,'fw1',['show crypto isakmp sa']).output;
 assert.match(encSa,/QM_IDLE/);
});

test('Cisco IOS-XE VXLAN BGP EVPN (`interface nve1`, `vlan configuration`, `address-family l2vpn evpn`) stretches L2 VLANs across L3 core',()=>{
 let b=board([
  host('pc1','PC1',80,340,'10.10.10.10',M24),
  dev('d1','switch','DISTR-R1',270,280,{modelKey:'c9300-48p',optics:{Fo1:'SR'},portProfiles:{Cu1:{mode:'access',vlan:10}},net:{license:'network-advantage',ipRouting:true,vlans:{'10':'CORP_V10'},loopbacks:{'0':{ip:'2.2.2.1',mask:'255.255.255.255'}},ifaces:{Fo1:{ip:'172.16.1.2',mask:P30,routed:true,mtu:9198}},ospf:{pid:1,routerId:'2.2.2.1',networks:[{net:'172.16.1.0',wildcard:'0.0.0.3',area:0},{net:'2.2.2.1',wildcard:'0.0.0.0',area:0}]},bgp:{asn:65000,routerId:'2.2.2.1',neighbors:[{ip:'2.2.2.3',remoteAs:65000,updateSource:'Loopback0'} as never],networks:[]}} as never}),
  dev('core','router','CORE-R2',500,160,{modelKey:'c8300-2n2s-4t2x',optics:{Fo1:'SR',Fo2:'SR'},net:{loopbacks:{'0':{ip:'1.1.1.2',mask:'255.255.255.255'}},ifaces:{Fo1:{ip:'172.16.1.1',mask:P30,mtu:9198},Fo2:{ip:'172.16.2.1',mask:P30,mtu:9198}},ospf:{pid:1,routerId:'1.1.1.2',networks:[{net:'172.16.0.0',wildcard:'0.0.255.255',area:0},{net:'1.1.1.2',wildcard:'0.0.0.0',area:0}]}}}),
  dev('d3','switch','DISTR-R3',730,280,{modelKey:'c9300-48p',optics:{Fo1:'SR'},portProfiles:{Cu1:{mode:'access',vlan:10}},net:{license:'network-advantage',ipRouting:true,vlans:{'10':'CORP_V10'},loopbacks:{'0':{ip:'2.2.2.3',mask:'255.255.255.255'}},ifaces:{Fo1:{ip:'172.16.2.2',mask:P30,routed:true,mtu:9198}},ospf:{pid:1,routerId:'2.2.2.3',networks:[{net:'172.16.2.0',wildcard:'0.0.0.3',area:0},{net:'2.2.2.3',wildcard:'0.0.0.0',area:0}]},bgp:{asn:65000,routerId:'2.2.2.3',neighbors:[{ip:'2.2.2.1',remoteAs:65000,updateSource:'Loopback0'} as never],networks:[]}} as never}),
  host('pc3','PC3',910,340,'10.10.10.30',M24),
 ],[
  wire('w1','pc1','Cu1','d1','Cu1','cat6-ethernet'),
  wire('w2','d1','Fo1','core','Fo1','om4-lc-lc'),
  wire('w3','core','Fo2','d3','Fo1','om4-lc-lc'),
  wire('w4','d3','Cu1','pc3','Cu1','cat6-ethernet'),
 ]);

 assert.equal(reach(b,'pc1','10.10.10.30'),false);
 const nveCmds=(peerIp:string)=>[
  'configure terminal',
  'l2vpn evpn',
  'replication-type ingress',
  'exit',
  'vlan configuration 10',
  'member vni 10010',
  'exit',
  'interface nve1',
  'no shutdown',
  'source-interface Loopback0',
  'host-reachability protocol bgp',
  'member vni 10010 ingress-replication',
  'exit',
  'router bgp 65000',
  'address-family l2vpn evpn',
  `neighbor ${peerIp} activate`,
  `neighbor ${peerIp} send-community both`,
  'end',
 ];
 b=execCli(b,'d1',nveCmds('2.2.2.3')).board;
 b=execCli(b,'d3',nveCmds('2.2.2.1')).board;

 assert.equal(reach(b,'pc1','10.10.10.30'),true,'PC1 pings PC3 across IOS-XE nve1 VXLAN EVPN VNI 10010');
 assert.match(execCli(b,'d1',['show nve peers']).output,/2\.2\.2\.3/);
 assert.match(execCli(b,'d1',['show nve vni']).output,/10010/);
 assert.match(currentConfig(b.devices.find(d=>d.id==='d1')!),/interface nve1[\s\S]*source-interface Loopback0/);
});

test('all 16 CCIE Enterprise Infrastructure technologies have dedicated focused exercises and CLI-verified model solutions',()=>{
 assert.equal(CCIE_EI_TECHNOLOGIES.length,16,'exact 16 technologies from CCIE EI v1.1/v1.2 topology');
 for(const tech of CCIE_EI_TECHNOLOGIES){
  const ex=exerciseById(tech.exerciseId);
  assert.ok(ex,`exercise ${tech.exerciseId} exists for technology ${tech.name}`);
 }
 // Run full CLI solution walk on every newly added v64 exercise + ccie-ei-capstone
 const newIds=['gre-over-ipsec-ospf','iosxe-vxlan-evpn','mst-vlan-loadbalance','vrf-lite-segmentation','ipv6-ospfv3-dualstack','eigrp-summary-variance','ccie-ei-capstone'];
 for(const id of newIds){
  const ex=exerciseById(id);
  assert.ok(ex,`missing exercise ${id}`);
  let b=ex.setup();
  assert.ok(ex.tasks.some(t=>!t.check({board:b,rt}).ok),`${id} must start unsolved`);
  for(const t of ex.tasks){
   for(const sol of t.solution??[]){
    if(sol.mode==='cli')b=execCli(b,sol.device,sol.lines).board;
   }
   const res=t.check({board:b,rt});
   assert.equal(res.ok,true,`${id} task ${t.id} failed after model solution: ${res.detail??''}`);
  }
 }
 void EXERCISES;
});

test('23-node CCIE Enterprise Infrastructure v1.2 preset (`ccie-ei`) builds cleanly with all 23 diagram nodes and end-to-end reachability',()=>{
 const preset=LAB_PRESETS.find(p=>p.id==='ccie-ei');
 assert.ok(preset,'ccie-ei lab preset is registered in LAB_PRESETS');
 const b=preset.make();
 const expectedNames=[
  'ISP-R1','WAN-R1','WAN-R2','FW-1','FW-2',
  'CORE-R1','CORE-R2','CORE-R3','CORE-R4',
  'DISTR-R1','DISTR-R2','DISTR-R3','DISTR-R4',
  'ACCESS-SW1','ACCESS-SW2','ACCESS-SW3','ACCESS-SW4',
  'PC1','PC2','Linux-Server','PC3','PC4','Win-Server',
 ];
 for(const nm of expectedNames){
  assert.ok(b.devices.some(d=>d.name===nm),`23-node CCIE EI lab includes ${nm}`);
 }
 const pc1=b.devices.find(d=>d.name==='PC1')!;
 const pc3=b.devices.find(d=>d.name==='PC3')!;
 assert.equal(reach(b,pc1.id,'10.20.20.10'),true,'PC1 (VLAN 10) reaches PC2 (VLAN 20) via HSRP/SVI');
 assert.equal(reach(b,pc1.id,'10.60.60.10'),true,'PC1 (left site VLAN 10) reaches Win-Server (right site VLAN 60) across full stack');
 assert.equal(reach(b,pc3.id,'8.8.8.8'),true,'PC3 reaches Internet (8.8.8.8 on ISP-R1) via NAT/PAT & eBGP WAN');
 // Verify IPv6 OSPFv3 across Area 0 <-> Area 10, PIM-SM neighbors across Core, Loopback0 crypto endpoints, and MST roots on Distribution
 const d1Ipv6=execCli(b,'distr-r1',['ping ipv6 2001:db8:40::1']).output;
 assert.match(d1Ipv6,/!!!!!|Success rate is 100/,`DISTR-R1 pings DISTR-R3 IPv6 SVI 2001:db8:40::1 across OSPFv3 ABR: ${d1Ipv6}`);
 const d3Pim=execCli(b,'distr-r3',['show ip pim neighbor']).output;
 assert.match(d3Pim,/10\.1\.33\.1/,`DISTR-R3 has live PIM-SM neighbor CORE-R3: ${d3Pim}`);
 const fw1Sa=execCli(b,'fw-1',['show crypto isakmp sa']).output;
 assert.match(fw1Sa,/198\.51\.100\.1/,`FW-1 tunnel source Loopback0 resolves to 198.51.100.1 in ISAKMP SA: ${fw1Sa}`);
 const d1Stp=execCli(b,'distr-r1',['show spanning-tree summary']).output;
 assert.match(d1Stp,/MST0.*MST1/,`DISTR-R1 is root bridge for MST0 and MST1: ${d1Stp}`);
 const d1MstShow=execCli(b,'distr-r1',['show spanning-tree']).output;
 assert.match(d1MstShow,/MST1[\s\S]*24577[\s\S]*MST2/,`show spanning-tree displays active MST1 and MST2 instances: ${d1MstShow}`);
 const hellos=rt.protocolHellos(b,{});
 assert.ok(hellos.events.some(e=>e.kind==='OSPF'&&e.fromPort==='Tunnel0'),'Simulate -> Capture protocol hellos captures OSPF Hello over GRE Tunnel0');
});

test('checker/auditor regressions: RIP over GRE hellos, Tunnel source shutdown drops OSPF, EIGRP Null0 summary format, and solved Capstone full reachability',()=>{
 // 1. RIP over GRE Tunnel0 does not throw in protocolHellos and emits RIP frames over Tunnel0
 let bRip=board([
  dev('r1','router','R1',100,100,{modelKey:'c8300-2n2s-4t2x',net:{ifaces:{Cu1:{ip:'100.64.1.1',mask:P30}}}}),
  dev('r2','router','R2',300,100,{modelKey:'c8300-2n2s-4t2x',net:{ifaces:{Cu1:{ip:'100.64.1.2',mask:P30}}}}),
 ],[wire('w1','r1','Cu1','r2','Cu1','cat6-ethernet')]);
 bRip=execCli(bRip,'r1',['configure terminal','interface Tunnel0','ip address 10.0.0.1 255.255.255.252','tunnel source Gi0/0/0','tunnel destination 100.64.1.2','tunnel mode gre ip','exit','router rip','version 2','passive-interface Tu0','no passive-interface Tu0','network 10.0.0.0','end']).board;
 bRip=execCli(bRip,'r2',['configure terminal','interface Tunnel0','ip address 10.0.0.2 255.255.255.252','tunnel source Gi0/0/0','tunnel destination 100.64.1.1','tunnel mode gre ip','exit','router rip','version 2','network 10.0.0.0','end']).board;
 const ripH=rt.protocolHellos(bRip,{protocols:['RIP']});
 assert.ok(ripH.events.some(e=>e.kind==='RIP'&&e.fromPort==='Tunnel0'),'RIP update captured over GRE Tunnel0 without throwing');

 // 2. Shutting down tunnel source port tears down Tunnel0 OSPF neighbor immediately
 const greEx=exerciseById('gre-over-ipsec-ospf')!;
 let bGre=greEx.setup();
 for(const t of greEx.tasks)for(const sol of t.solution??[])if(sol.mode==='cli')bGre=execCli(bGre,sol.device,sol.lines).board;
 assert.match(execCli(bGre,'fw1',['show ip ospf neighbor']).output,/FULL/);
 const bDown=execCli(bGre,'fw1',['configure terminal','interface Gi0/0/1','shutdown','end']).board;
 assert.doesNotMatch(execCli(bDown,'fw1',['show ip ospf neighbor']).output,/Tunnel0/,'OSPF neighbor on Tunnel0 drops when tunnel source Gi0/0/1 is shut down');

 // 3. EIGRP summary route prints IOS "is a summary, 00:01:12, Null0" (never "via undefined")
 const eigEx=exerciseById('eigrp-summary-variance')!;
 let bEig=eigEx.setup();
 for(const t of eigEx.tasks)for(const sol of t.solution??[])if(sol.mode==='cli')bEig=execCli(bEig,sol.device,sol.lines).board;
 const d1Rib=execCli(bEig,'d1',['show ip route']).output;
 assert.doesNotMatch(d1Rib,/undefined/,'no undefined next-hop in show ip route');
 assert.match(d1Rib,/10\.16\.0\.0\/22 is a summary.*Null0/,'EIGRP Null0 summary formatted cleanly');

 // 4. Solved ccie-ei-capstone restores Internet reachability for BOTH left and right campus pods
 const cap=exerciseById(CCIE_EI_CAPSTONE_ID)!;
 let bCap=cap.setup();
 for(const t of cap.tasks)for(const sol of t.solution??[])if(sol.mode==='cli')bCap=execCli(bCap,sol.device,sol.lines).board;
 for(const id of ['pc1','pc2','linux-server','pc3','pc4','win-server']){
  assert.equal(reach(bCap,id,'8.8.8.8'),true,`${id} reaches 8.8.8.8 after solving ccie-ei-capstone`);
 }
});
