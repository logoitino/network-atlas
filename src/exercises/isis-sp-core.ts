import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,net,reach,type ExerciseModule} from './kit.ts';

const M24='255.255.255.0',P30='255.255.255.252';
export const exercise:Exercise={
 id:'isis-sp-core',title:'Integrated IS-IS multi-vendor service-provider core',level:'Advanced',track:'Routing',minutes:25,
 summary:'Bring up a Level-2 Integrated IS-IS backbone across Cisco IOS-XE (PE-WEST), Cisco IOS XR (P-CORE), and Juniper Junos (PE-EAST) using ISO NET addresses and wide metrics.',
 concept:'IS-IS runs directly over Layer 2 (CLNS, no IP encapsulation for hellos), places each router wholly inside one area (unlike OSPF where area borders sit on links), and forms Level-2 backbone adjacencies seamlessly across different area IDs.',
 objectives:['Configure ISO NET (49.0001... / 49.0002...) and Level-2-only wide metrics on IOS-XE, IOS XR and Junos','Enable point-to-point IS-IS on core links and passive IS-IS on customer LANs','Verify show isis neighbors / show isis adjacency and end-to-end reachability'],
 setup:()=>board([
  host('wpc','WEST-PC',100,280,'10.1.0.10',M24,'10.1.0.1'),
  dev('pew','router','PE-WEST',266,280,{modelKey:'c8300-2n2s-4t2x',net:{ifaces:{Cu1:{ip:'10.1.0.1',mask:M24},Fo1:{ip:'172.16.12.1',mask:P30}}}}),
  dev('pcore','router','P-CORE',474,280,{modelKey:'asr9902',net:{ifaces:{Fo1:{ip:'172.16.12.2',mask:P30,routed:true},Fo2:{ip:'172.16.23.1',mask:P30,routed:true}}}}),
  dev('pee','router','PE-EAST',683,280,{modelKey:'mx204',net:{ifaces:{Fo1:{ip:'172.16.23.2',mask:P30},Fo2:{ip:'10.3.0.1',mask:M24}}}}),
  dev('sw3','switch','SW-EAST',834,280,{modelKey:'c9300-48p'}),
  host('epc','EAST-PC',964,280,'10.3.0.10',M24,'10.3.0.1'),
 ],[
  wire('w1','wpc','Cu1','pew','Cu1','cat6-ethernet'),
  wire('w2','pew','Fo1','pcore','Fo1','om4-lc-lc'),
  wire('w3','pcore','Fo2','pee','Fo1','om4-lc-lc'),
  wire('w4','pee','Fo2','sw3','Fo1','om4-lc-lc'),
  wire('w5','sw3','Cu1','epc','Cu1','cat6-ethernet'),
 ]),
 tasks:[
  {id:'isis-ios',title:'Configure Level-2 IS-IS (NET 49.0001.0000.0000.0001.00) on Cisco IOS-XE router PE-WEST',
   why:'Every IS-IS router is identified by an ISO Network Entity Title (AFI 49 + area ID + 6-byte System ID + NSEL 00).',
   check:({board:b})=>{const c=net(b,'pew');return c.isis?.net==='49.0001.0000.0000.0001.00'&&c.ifaces?.Fo1?.isis?pass():fail('Configure router isis CORE with net 49.0001.0000.0000.0001.00 and enable ip router isis CORE on Gi0/0/0 and Te0/0/4.');},
   hint:'On PE-WEST: interface Gi0/0/0; ip router isis CORE; interface Te0/0/4; ip router isis CORE; isis network point-to-point; router isis CORE; net 49.0001.0000.0000.0001.00; is-type level-2-only; metric-style wide; passive-interface Gi0/0/0.',
   solution:[{device:'pew',mode:'cli',lines:['configure terminal','interface Gi0/0/0','ip router isis CORE','exit','interface Te0/0/4','ip router isis CORE','isis network point-to-point','exit','router isis CORE','net 49.0001.0000.0000.0001.00','is-type level-2-only','metric-style wide','passive-interface Gi0/0/0','end']}],
   focus:{device:'pew'}},
  {id:'isis-xr',title:'Configure Level-2 IS-IS (NET 49.0002.0000.0000.0002.00) and commit on IOS XR router P-CORE',
   why:'IOS XR stages IS-IS configuration in a candidate buffer until `commit` activates it atomically.',
   check:({board:b})=>{const c=net(b,'pcore');return c.isis?.net==='49.0002.0000.0000.0002.00'&&c.ifaces?.Fo1?.isis&&c.ifaces?.Fo2?.isis?pass():fail('Configure router isis CORE on P-CORE for TenGigE0/0/0/12 and TenGigE0/0/0/13 and commit.');},
   hint:'On P-CORE: configure → router isis CORE → is-type level-2-only → net 49.0002.0000.0000.0002.00 → address-family ipv4 unicast → metric-style wide → exit → interface TenGigE0/0/0/12 (point-to-point) → interface TenGigE0/0/0/13 (point-to-point) → commit.',
   solution:[{device:'pcore',mode:'cli',lines:['configure','router isis CORE','is-type level-2-only','net 49.0002.0000.0000.0002.00','address-family ipv4 unicast','metric-style wide','exit','interface TenGigE0/0/0/12','point-to-point','address-family ipv4 unicast','exit','exit','interface TenGigE0/0/0/13','point-to-point','address-family ipv4 unicast','exit','exit','commit','end']}],
   focus:{device:'pcore'}},
  {id:'isis-junos',title:'Configure Level-2 IS-IS (NET 49.0002.0000.0000.0003.00) on Juniper MX204 PE-EAST and verify reachability',
   why:'Junos enables CLNS per transit interface (`family iso`), places the ISO NET on `lo0.0`, and installs Level-2 IS-IS routes at preference 18.',
   check:({board:b,rt})=>problems([
    (rt.isisNeighbors?.(b,'pcore').length??0)<2&&'P-CORE does not yet have two Up IS-IS adjacencies.',
    !reach(b,'wpc','10.3.0.10')&&'WEST-PC cannot ping EAST-PC (10.3.0.10) across the IS-IS core yet.',
   ]),
   hint:'On PE-EAST: configure → set interfaces lo0 unit 0 family iso address 49.0002.0000.0000.0003.00 → set interfaces xe-0/1/0 unit 0 family iso → set interfaces xe-0/1/1 unit 0 family iso → set protocols isis level 1 disable → set protocols isis interface xe-0/1/0.0 point-to-point → set protocols isis interface xe-0/1/1.0 passive → commit and-quit.',
   solution:[{device:'pee',mode:'cli',lines:['configure','set interfaces lo0 unit 0 family iso address 49.0002.0000.0000.0003.00','set interfaces xe-0/1/0 unit 0 family iso','set interfaces xe-0/1/1 unit 0 family iso','set protocols isis level 1 disable','set protocols isis interface xe-0/1/0.0 point-to-point','set protocols isis interface xe-0/1/1.0 passive','commit and-quit']}],
   focus:{device:'pee'}},
 ],
 debrief:'You built a three-vendor Level-2 IS-IS core (IOS-XE AD 115, IOS XR AD 115, Junos preference 18) across areas 49.0001 and 49.0002 with wide metrics.',
};
export default {exercise} satisfies ExerciseModule;
