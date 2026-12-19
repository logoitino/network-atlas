import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,net,hasRoute,reach,type ExerciseModule} from './kit.ts';
import {ospfNeighborsFor} from '../net/engine.ts';

const M24='255.255.255.0',P30='255.255.255.252';
export const exercise:Exercise={
 id:'ospf-multi-area',title:'Multi-area OSPF & ABR inter-area routing',level:'Advanced',track:'Routing',minutes:25,
 summary:'Connect Area 10 (branch router BR-1) to the Area 0 backbone (CORE-1) through an Area Border Router (ABR-1), verify O IA Type-3 summary routes, and summarize Area 10 at the ABR.',
 concept:'Multi-area OSPF confines SPF recalculations and Type-1/Type-2 LSA flooding to each area. Every non-zero area must attach to Area 0 through an Area Border Router (ABR), which originates Type-3 Summary LSAs (shown as O IA in the routing table).',
 objectives:['Configure Area 0 between CORE-1 and ABR-1','Configure Area 10 between ABR-1 and BR-1','Summarize Area 10 prefixes at ABR-1 and verify O IA routes and end-to-end ping'],
 setup:()=>board([
  host('hqpc','HQ-PC1',114,260,'10.0.1.10',M24,'10.0.1.1'),
  dev('core1','router','CORE-1',287,260,{net:{ifaces:{Cu1:{ip:'10.0.1.1',mask:M24},Cu2:{ip:'172.16.0.1',mask:P30}},loopbacks:{'0':{ip:'1.1.1.1',mask:'255.255.255.255'}}}}),
  dev('abr1','router','ABR-1',489,260,{net:{ifaces:{Cu1:{ip:'172.16.0.2',mask:P30},Cu2:{ip:'172.16.10.1',mask:P30}},loopbacks:{'0':{ip:'2.2.2.2',mask:'255.255.255.255'}}}}),
  dev('br1','router','BR-1',690,260,{net:{ifaces:{Cu1:{ip:'172.16.10.2',mask:P30},Cu2:{ip:'10.10.1.1',mask:M24}},loopbacks:{'0':{ip:'3.3.3.3',mask:'255.255.255.255'}}}}),
  host('brpc','BR-PC1',849,260,'10.10.1.10',M24,'10.10.1.1'),
 ],[
  wire('w1','hqpc','Cu1','core1','Cu1','cat6-ethernet'),
  wire('w2','core1','Cu2','abr1','Cu1','cat6-ethernet'),
  wire('w3','abr1','Cu2','br1','Cu1','cat6-ethernet'),
  wire('w4','br1','Cu2','brpc','Cu1','cat6-ethernet'),
 ]),
 tasks:[
  {id:'core-a0',title:'Enable OSPF Area 0 on CORE-1 for its LAN (10.0.1.0/24) and backbone link (172.16.0.0/30)',
   why:'Area 0 is the OSPF backbone: all inter-area traffic transits Area 0.',
   check:({board:b})=>{const o=net(b,'core1').ospf;return o&&o.routerId==='1.1.1.1'&&o.networks.length>=2?pass():fail('Configure router ospf 1 on CORE-1 with router-id 1.1.1.1 and Area 0 networks.');},
   hint:'On CORE-1: router ospf 1; router-id 1.1.1.1; network 10.0.1.0 0.0.0.255 area 0; network 172.16.0.0 0.0.0.3 area 0.',
   solution:[{device:'core1',mode:'cli',lines:['configure terminal','router ospf 1','router-id 1.1.1.1','network 10.0.1.0 0.0.0.255 area 0','network 172.16.0.0 0.0.0.3 area 0','end']}],
   focus:{device:'core1'}},
  {id:'abr',title:'Configure ABR-1 in Area 0 (172.16.0.0/30) and Area 10 (172.16.10.0/30) with summary range 10.10.0.0/16',
   why:'A router with interfaces in Area 0 and another area becomes an ABR, translating intra-area topology into compact Type-3 Summary LSAs.',
   check:({board:b})=>{const o=net(b,'abr1').ospf;const a0=o?.networks.some(x=>x.area===0),a10=o?.networks.some(x=>x.area===10);const rgs=(o?.areas?.['10'] as {ranges?:{prefix:string;mask:string}[]}|undefined)?.ranges??[];const hasSum=rgs.some(r=>r.prefix==='10.10.0.0'&&r.mask==='255.255.0.0');return a0&&a10&&hasSum?pass():fail('ABR-1 needs 172.16.0.0/30 in area 0, 172.16.10.0/30 in area 10, and area 10 range 10.10.0.0 255.255.0.0.');},
   hint:'On ABR-1: router ospf 1; router-id 2.2.2.2; network 172.16.0.0 0.0.0.3 area 0; network 172.16.10.0 0.0.0.3 area 10; area 10 range 10.10.0.0 255.255.0.0.',
   solution:[{device:'abr1',mode:'cli',lines:['configure terminal','router ospf 1','router-id 2.2.2.2','network 172.16.0.0 0.0.0.3 area 0','network 172.16.10.0 0.0.0.3 area 10','area 10 range 10.10.0.0 255.255.0.0','end']}],
   focus:{device:'abr1'}},
  {id:'br-a10',title:'Enable OSPF Area 10 on BR-1 (172.16.10.0/30 and 10.10.1.0/24) and verify HQ-PC1 pings BR-PC1',
   why:'BR-1 only floods Type-1 LSAs inside Area 10; ABR-1 summarizes Area 10 so CORE-1 learns 10.10.0.0/16 as one compact O IA summary route.',
   check:({board:b})=>problems([
    ospfNeighborsFor(b,'abr1').filter(x=>x.state==='FULL').length<2&&'ABR-1 does not yet have two FULL OSPF neighbors.',
    !hasRoute(b,'core1','10.10.0.0','O').some(r=>r.ia&&r.mask==='255.255.0.0')&&'CORE-1 has not learned the summarized 10.10.0.0/16 O IA route from ABR-1.',
    !reach(b,'hqpc','10.10.1.10')&&'HQ-PC1 cannot ping BR-PC1 (10.10.1.10) yet.',
   ]),
   hint:'On BR-1: router ospf 1; router-id 3.3.3.3; network 172.16.10.0 0.0.0.3 area 10; network 10.10.1.0 0.0.0.255 area 10.',
   solution:[{device:'br1',mode:'cli',lines:['configure terminal','router ospf 1','router-id 3.3.3.3','network 172.16.10.0 0.0.0.3 area 10','network 10.10.1.0 0.0.0.255 area 10','end']}],
   focus:{device:'br1'}},
 ],
 debrief:'ABR-1 isolated Area 10 link-state flooding from Area 0 and injected O IA Type-3 summary routes across the backbone.',
};
export default {exercise} satisfies ExerciseModule;
