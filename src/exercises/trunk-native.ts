import type {Exercise} from './types.ts';
import {board,dev,host,wire,problems,net,trunkProblem,reach,type ExerciseModule} from './kit.ts';
import type {Device} from '../board.ts';

const sw=(id:string,name:string,x:number):Device=>dev(id,'switch',name,x,200,{portProfiles:{Cu1:{mode:'access',vlan:10},Cu2:{mode:'access',vlan:20}},net:{vlans:{'10':'SALES','20':'ENGINEERING'}}});
export const exercise:Exercise={
 id:'trunk-native',title:'802.1Q trunk between two switches',level:'Core',track:'Switching',minutes:15,
 summary:'Carry VLAN 10 and VLAN 20 between two floors over one fiber link using an 802.1Q trunk with an unused native VLAN 99.',
 concept:'A trunk carries many VLANs over one link by tagging each frame; both ends must agree on the native (untagged) VLAN.',
 objectives:['Configure switchport mode trunk and an allowed-VLAN list','Move the native (untagged) VLAN off VLAN 1','Verify with show interfaces trunk'],
 setup:()=>board([sw('sw1','SW1',340),sw('sw2','SW2',820),
  host('pc1','PC1',180,460,'10.0.10.11','255.255.255.0','10.0.10.1'),host('pc3','PC3',420,480,'10.0.20.13','255.255.255.0','10.0.20.1'),
  host('pc2','PC2',740,480,'10.0.10.12','255.255.255.0','10.0.10.1'),host('pc4','PC4',980,460,'10.0.20.14','255.255.255.0','10.0.20.1')],
  [wire('t1','sw1','Fo1','sw2','Fo1','om4-lc-lc'),wire('a1','pc1','Cu1','sw1','Cu1','cat6-ethernet'),wire('a2','pc3','Cu1','sw1','Cu2','cat6-ethernet'),wire('a3','pc2','Cu1','sw2','Cu1','cat6-ethernet'),wire('a4','pc4','Cu1','sw2','Cu2','cat6-ethernet')]),
 tasks:[
  {id:'vlan99',title:'Create VLAN 99 named NATIVE on SW1 and SW2',why:'A dedicated, unused native VLAN keeps untagged frames out of user VLANs (and away from VLAN 1).',
   check:({board:b})=>problems(['sw1','sw2'].map(s=>net(b,s).vlans?.['99']!=='NATIVE'&&`${s.toUpperCase()} has no VLAN 99 named NATIVE.`)),
   hint:'vlan 99 → name NATIVE on both switches.',
   solution:['sw1','sw2'].map(device=>({device,mode:'cli' as const,lines:['configure terminal','vlan 99','name NATIVE','end']})),focus:{device:'sw1'}},
  {id:'trunk1',title:'Make SW1 TenGigabitEthernet1/1/1 a trunk: allowed VLANs 10,20,99, native VLAN 99',why:'A trunk tags each frame with its 802.1Q VLAN ID so one link carries many VLANs.',
   check:({board:b})=>problems([trunkProblem(b,'sw1','Fo1',[10,20,99],99)]),hint:'interface Te1/1/1 → switchport mode trunk → switchport trunk native vlan 99 → switchport trunk allowed vlan 10,20,99.',
   solution:[{device:'sw1',mode:'cli',lines:['configure terminal','interface TenGigabitEthernet1/1/1','switchport mode trunk','switchport trunk native vlan 99','switchport trunk allowed vlan 10,20,99','end']}],focus:{device:'sw1',port:'Fo1'}},
  {id:'trunk2',title:'Configure the matching trunk on SW2 TenGigabitEthernet1/1/1',why:'Both ends must agree on trunking and native VLAN, or CDP reports a native VLAN mismatch and untagged traffic leaks between VLANs.',
   check:({board:b})=>problems([trunkProblem(b,'sw2','Fo1',[10,20,99],99)]),hint:'Same commands as SW1.',
   solution:[{device:'sw2',mode:'cli',lines:['configure terminal','interface TenGigabitEthernet1/1/1','switchport mode trunk','switchport trunk native vlan 99','switchport trunk allowed vlan 10,20,99','end']}],focus:{device:'sw2',port:'Fo1'}},
  {id:'verify',title:'Verify PC1 ↔ PC2 (VLAN 10) and PC3 ↔ PC4 (VLAN 20) across the trunk',
   check:({board:b})=>problems([!reach(b,'pc1','10.0.10.12')&&'PC1 cannot ping PC2 across the trunk.',!reach(b,'pc3','10.0.20.14')&&'PC3 cannot ping PC4 across the trunk.']),
   hint:'show interfaces trunk on both switches, then ping.',
   solution:[{device:'sw1',mode:'cli',lines:['show interfaces trunk']},{device:'pc1',mode:'host',lines:['ping 10.0.10.12']},{device:'pc3',mode:'host',lines:['ping 10.0.20.14']}],focus:{device:'pc1',port:'Cu1'}},
 ],
 debrief:'One fiber, two VLANs, tagged. Native VLAN 99 is unused by hosts, so untagged frames cannot hop into a user VLAN.',
};
export default {exercise} satisfies ExerciseModule;
