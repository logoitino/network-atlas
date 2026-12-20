import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,reach,type ExerciseModule} from './kit.ts';
import {runLiveCli,initialCli} from '../manage.ts';

const M24='255.255.255.0',P30='255.255.255.252';
export const exercise:Exercise={
 id:'iosxe-vxlan-evpn',title:'Cisco IOS-XE campus VXLAN BGP EVPN (`interface nve1`)',level:'Advanced',track:'Switching',minutes:25,
 summary:'Stretch VLAN 10 (VNI 10010) between Cisco Catalyst 9300 distribution switches DISTR-R1 (2.2.2.1) and DISTR-R3 (2.2.2.3) in BGP ASN 65000 across a routed OSPF/MPLS core.',
 concept:'In CCIE Enterprise Infrastructure fabrics, Catalyst 9000 switches act as VXLAN VTEPs using `l2vpn evpn`, `vlan configuration <VLAN> / member vni <VNI>`, `interface nve1` sourced from Loopback0 (2.2.2.0/24), and `address-family l2vpn evpn` in BGP.',
 objectives:['Map VLAN 10 to VNI 10010 and configure interface nve1 (source Loopback0, BGP host-reachability) on DISTR-R1','Activate neighbor 2.2.2.3 under router bgp 65000 address-family l2vpn evpn','Verify show nve peers and ping from PC1 (10.10.10.10) to PC3 (10.10.10.30) across CORE-R2'],
 setup:()=>{
  let b=board([
   host('pc1','PC1',90,360,'10.10.10.10',M24),
   dev('d1','switch','DISTR-R1',280,290,{modelKey:'c9300-48p',optics:{Fo1:'SR'},portProfiles:{Cu1:{mode:'access',vlan:10}},net:{license:'network-advantage',ipRouting:true,vlans:{'10':'CORP_DATA'},loopbacks:{'0':{ip:'2.2.2.1',mask:'255.255.255.255'}},ifaces:{Fo1:{ip:'172.16.1.2',mask:P30,routed:true,mtu:9198}},ospf:{pid:1,routerId:'2.2.2.1',networks:[{net:'172.16.1.0',wildcard:'0.0.0.3',area:0},{net:'2.2.2.1',wildcard:'0.0.0.0',area:0}]},bgp:{asn:65000,routerId:'2.2.2.1',neighbors:[{ip:'2.2.2.3',remoteAs:65000,updateSource:'Loopback0'} as never],networks:[]}} as never}),
   dev('core','router','CORE-R2',500,160,{modelKey:'c8300-2n2s-4t2x',optics:{Fo1:'SR',Fo2:'SR'},net:{loopbacks:{'0':{ip:'1.1.1.2',mask:'255.255.255.255'}},ifaces:{Fo1:{ip:'172.16.1.1',mask:P30,mtu:9198},Fo2:{ip:'172.16.2.1',mask:P30,mtu:9198}},ospf:{pid:1,routerId:'1.1.1.2',networks:[{net:'172.16.0.0',wildcard:'0.0.255.255',area:0},{net:'1.1.1.2',wildcard:'0.0.0.0',area:0}]}}}),
   dev('d3','switch','DISTR-R3',720,290,{modelKey:'c9300-48p',optics:{Fo1:'SR'},portProfiles:{Cu1:{mode:'access',vlan:10}},net:{license:'network-advantage',ipRouting:true,vlans:{'10':'CORP_DATA'},loopbacks:{'0':{ip:'2.2.2.3',mask:'255.255.255.255'}},ifaces:{Fo1:{ip:'172.16.2.2',mask:P30,routed:true,mtu:9198}},ospf:{pid:1,routerId:'2.2.2.3',networks:[{net:'172.16.2.0',wildcard:'0.0.0.3',area:0},{net:'2.2.2.3',wildcard:'0.0.0.0',area:0}]},bgp:{asn:65000,routerId:'2.2.2.3',neighbors:[{ip:'2.2.2.1',remoteAs:65000,updateSource:'Loopback0'} as never],networks:[]}} as never}),
   host('pc3','PC3',910,360,'10.10.10.30',M24),
  ],[
   wire('w1','pc1','Cu1','d1','Cu1','cat6-ethernet'),
   wire('w2','d1','Fo1','core','Fo1','om4-lc-lc'),
   wire('w3','core','Fo2','d3','Fo1','om4-lc-lc'),
   wire('w4','d3','Cu1','pc3','Cu1','cat6-ethernet'),
  ]);
  let s=initialCli;
  for(const l of ['configure terminal','l2vpn evpn','replication-type ingress','exit','vlan configuration 10','member vni 10010','exit','interface nve1','no shutdown','source-interface Loopback0','host-reachability protocol bgp','member vni 10010 ingress-replication','exit','router bgp 65000','address-family l2vpn evpn','neighbor 2.2.2.1 activate','neighbor 2.2.2.1 send-community both','end']){const r=runLiveCli(b,'d3',s,l);b=r.board;s=r.session;}
  return b;
 },
 tasks:[
  {id:'nve1',title:'Configure l2vpn evpn, map VLAN 10 → VNI 10010 (`vlan configuration 10` / `member vni 10010`), and bring up `interface nve1` on DISTR-R1',
   why:'`vlan configuration 10` binds VLAN 10 to 24-bit VXLAN VNI 10010, and `interface nve1` encapsulates Ethernet frames in UDP 4789 sourced from Loopback0 (2.2.2.1).',
   check:({board:b})=>{const eos=(b.devices.find(d=>d.id==='d1')?.net as {eos?:{vxlan?:{src?:string;vlanVni?:Record<string,number>}}})?.eos;return eos?.vxlan?.src==='Loopback0'&&eos?.vxlan?.vlanVni?.['10']===10010?pass():fail('Configure vlan configuration 10 → member vni 10010 and interface nve1 → source-interface Loopback0 on DISTR-R1.');},
   hint:'l2vpn evpn → replication-type ingress → exit → vlan configuration 10 → member vni 10010 → exit → interface nve1 → no shutdown → source-interface Loopback0 → host-reachability protocol bgp → member vni 10010 ingress-replication.',
   solution:[{device:'d1',mode:'cli',lines:['configure terminal','l2vpn evpn','replication-type ingress','exit','vlan configuration 10','member vni 10010','exit','interface nve1','no shutdown','source-interface Loopback0','host-reachability protocol bgp','member vni 10010 ingress-replication','end']}],
   focus:{device:'d1'}},
  {id:'evpn-af',title:'Activate neighbor 2.2.2.3 under `router bgp 65000` → `address-family l2vpn evpn` on DISTR-R1 and verify PC1 pings PC3',
   why:'MP-BGP L2VPN EVPN exchanges Type-2 MAC/IP and Type-3 IMET routes between 2.2.2.1 and 2.2.2.3 so VTEPs discover hosts without data-plane flood-and-learn.',
   check:({board:b})=>problems([
    !reach(b,'pc1','10.10.10.30')&&'PC1 (10.10.10.10) cannot ping PC3 (10.10.10.30) across VNI 10010 yet.',
   ]),
   hint:'On DISTR-R1: router bgp 65000 → address-family l2vpn evpn → neighbor 2.2.2.3 activate → neighbor 2.2.2.3 send-community both.',
   solution:[{device:'d1',mode:'cli',lines:['configure terminal','router bgp 65000','address-family l2vpn evpn','neighbor 2.2.2.3 activate','neighbor 2.2.2.3 send-community both','end']}],
   focus:{device:'d1'}},
 ],
 debrief:'DISTR-R1 and DISTR-R3 formed an IOS-XE BGP EVPN overlay (`nve1`, VNI 10010, ASN 65000) and bridged VLAN 10 seamlessly across CORE-R2.',
};
export default {exercise} satisfies ExerciseModule;
