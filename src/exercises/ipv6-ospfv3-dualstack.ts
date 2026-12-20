import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,hostOut,type ExerciseModule} from './kit.ts';
import {runLiveCli,initialCli} from '../manage.ts';

const M24='255.255.255.0',P30='255.255.255.252';
export const exercise:Exercise={
 id:'ipv6-ospfv3-dualstack',title:'Dual-stack IPv6 & multi-area OSPFv3 dynamic routing',level:'Advanced',track:'Routing',minutes:20,
 summary:'Enable IPv6 unicast routing and OSPFv3 process 1 across DISTR-R1 (Area 0) and DISTR-R3 (ABR Area 0 / Area 10) so PC1 (2001:db8:10::10) pings PC3 (2001:db8:40::10).',
 concept:'OSPFv3 (RFC 5340) forms adjacencies over IPv6 link-local addresses (`fe80::`) and is configured per interface (`ipv6 ospf 1 area <A>`) rather than with IPv4 `network` wildcard statements.',
 objectives:['Enable `ipv6 unicast-routing` and `ipv6 router ospf 1` (`router-id 2.2.2.1`) on DISTR-R1','Assign `2001:db8:10::1/64` (Area 0) on Gi0/0/0 and `2001:db8:13::1/64` (Area 0) on Gi0/0/1 of DISTR-R1','Verify OSPFv3 FULL adjacency with DISTR-R3 and IPv6 ping from PC1 to 2001:db8:40::10'],
 setup:()=>{
  let b=board([
   dev('pc1','workstation','PC1',110,280,{net:{host:{mode:'static',ip:'10.10.10.10',mask:M24,gateway:'10.10.10.1'},host6:{mode:'static',addr:'2001:db8:10::10',len:64,gateway:'2001:db8:10::1'}}}),
   dev('d1','router','DISTR-R1',360,280,{modelKey:'c8300-2n2s-4t2x',net:{ifaces:{Cu1:{ip:'10.10.10.1',mask:M24},Cu2:{ip:'10.1.13.1',mask:P30}}}}),
   dev('d3','router','DISTR-R3',660,280,{modelKey:'c8300-2n2s-4t2x',net:{ifaces:{Cu1:{ip:'10.1.13.2',mask:P30},Cu2:{ip:'10.40.40.1',mask:M24}}}}),
   dev('pc3','workstation','PC3',900,280,{net:{host:{mode:'static',ip:'10.40.40.10',mask:M24,gateway:'10.40.40.1'},host6:{mode:'static',addr:'2001:db8:40::10',len:64,gateway:'2001:db8:40::1'}}}),
  ],[
   wire('w1','pc1','Cu1','d1','Cu1','cat6-ethernet'),
   wire('w2','d1','Cu2','d3','Cu1','cat6-ethernet'),
   wire('w3','d3','Cu2','pc3','Cu1','cat6-ethernet'),
  ]);
  let s=initialCli;
  for(const l of ['configure terminal','ipv6 unicast-routing','ipv6 router ospf 1','router-id 2.2.2.3','exit','interface Gi0/0/0','ipv6 address 2001:db8:13::2/64','ipv6 ospf 1 area 0','exit','interface Gi0/0/1','ipv6 address 2001:db8:40::1/64','ipv6 ospf 1 area 10','end']){const r=runLiveCli(b,'d3',s,l);b=r.board;s=r.session;}
  return b;
 },
 tasks:[
  {id:'ospfv3-proc',title:'Enable `ipv6 unicast-routing` and `ipv6 router ospf 1` (`router-id 2.2.2.1`) on DISTR-R1',
   why:'OSPFv3 requires an explicit 32-bit IPv4-formatted router-id when no IPv4 loopback is present, and `ipv6 unicast-routing` activates IPv6 packet forwarding.',
   check:({board:b})=>{const n=b.devices.find(d=>d.id==='d1')?.net;return n?.ipv6Routing&&n?.ospfv3?.routerId==='2.2.2.1'?pass():fail('Configure ipv6 unicast-routing and ipv6 router ospf 1 → router-id 2.2.2.1 on DISTR-R1.');},
   hint:'On DISTR-R1: ipv6 unicast-routing → ipv6 router ospf 1 → router-id 2.2.2.1.',
   solution:[{device:'d1',mode:'cli',lines:['configure terminal','ipv6 unicast-routing','ipv6 router ospf 1','router-id 2.2.2.1','end']}],
   focus:{device:'d1'}},
  {id:'ospfv3-ifs',title:'Address Gi0/0/0 (`2001:db8:10::1/64`) and Gi0/0/1 (`2001:db8:13::1/64`) in OSPFv3 Area 0 on DISTR-R1, then verify PC1 pings `2001:db8:40::10`',
   why:'DISTR-R3 acts as an OSPFv3 ABR translating Area 10 (`2001:db8:40::/64`) into inter-area (`OI`) IPv6 routes in Area 0.',
   check:({board:b})=>problems([
    !/Reply from 2001:db8:40::10|bytes=32|0% packet loss/i.test(hostOut(b,'pc1','ping 2001:db8:40::10'))&&'PC1 (2001:db8:10::10) cannot ping PC3 (2001:db8:40::10) over OSPFv3 yet.',
   ]),
   hint:'On DISTR-R1: interface Gi0/0/0 → ipv6 address 2001:db8:10::1/64 → ipv6 ospf 1 area 0 → exit → interface Gi0/0/1 → ipv6 address 2001:db8:13::1/64 → ipv6 ospf 1 area 0.',
   solution:[{device:'d1',mode:'cli',lines:['configure terminal','interface Gi0/0/0','ipv6 address 2001:db8:10::1/64','ipv6 ospf 1 area 0','exit','interface Gi0/0/1','ipv6 address 2001:db8:13::1/64','ipv6 ospf 1 area 0','end']}],
   focus:{device:'d1'}},
 ],
 debrief:'DISTR-R1 and DISTR-R3 formed an OSPFv3 adjacency over IPv6 link-local addresses and routed inter-area IPv6 traffic between Area 0 and Area 10.',
};
export default {exercise} satisfies ExerciseModule;
