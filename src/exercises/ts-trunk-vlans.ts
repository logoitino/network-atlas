import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,net,accessProblem,trunkProblem,reach,type ExerciseModule} from './kit.ts';
import type {Board} from '../board.ts';

const nativeOf=(b:Board,s:string)=>net(b,s).ifaces?.Fo1?.nativeVlan??1;
export const exercise:Exercise={
 id:'ts-trunk-vlans',title:'Troubleshoot: native VLAN mismatch and a wrong access VLAN',level:'Core',track:'Troubleshooting',minutes:15,
 summary:'A ticket says "Engineering on floor 2 cannot reach floor 1, and CDP keeps logging native VLAN mismatch." Find and fix every fault on SW1/SW2.',
 concept:'When two VLANs can\'t talk across a trunk, compare both ends: allowed VLANs, native VLAN and the access VLAN of each port.',
 objectives:['Use show interfaces trunk and show vlan brief to compare both ends of a link','Recognize a native VLAN mismatch','Fix allowed-VLAN lists and access VLAN assignments'],
 setup:()=>board([
  dev('sw1','switch','SW1',340,200,{portProfiles:{Cu1:{mode:'access',vlan:10},Cu2:{mode:'access',vlan:20},Fo1:{mode:'trunk',allowed:[10,20,99]}},net:{vlans:{'10':'SALES','20':'ENGINEERING','99':'NATIVE'},ifaces:{Fo1:{nativeVlan:99}}}}),
  dev('sw2','switch','SW2',820,200,{portProfiles:{Cu1:{mode:'access',vlan:10},Cu2:{mode:'access',vlan:30},Fo1:{mode:'trunk',allowed:[10,99]}},net:{vlans:{'10':'SALES','20':'ENGINEERING','30':'GUEST','99':'NATIVE'}}}),
  host('pc1','PC1',180,460,'10.0.10.11','255.255.255.0','10.0.10.1'),host('pc3','PC3',420,480,'10.0.20.13','255.255.255.0','10.0.20.1'),
  host('pc2','PC2',740,480,'10.0.10.12','255.255.255.0','10.0.10.1'),host('pc4','PC4',980,460,'10.0.20.14','255.255.255.0','10.0.20.1'),
 ],[wire('t1','sw1','Fo1','sw2','Fo1','om4-lc-lc'),wire('a1','pc1','Cu1','sw1','Cu1','cat6-ethernet'),wire('a2','pc3','Cu1','sw1','Cu2','cat6-ethernet'),wire('a3','pc2','Cu1','sw2','Cu1','cat6-ethernet'),wire('a4','pc4','Cu1','sw2','Cu2','cat6-ethernet')]),
 tasks:[
  {id:'native',title:'Fix the native VLAN mismatch on the SW1–SW2 trunk (both ends native VLAN 99)',why:'Untagged frames on mismatched natives land in the wrong VLAN on the far side — a silent VLAN leak.',
   check:({board:b})=>{const a=nativeOf(b,'sw1'),z=nativeOf(b,'sw2');return a===99&&z===99?pass():fail(`Native VLAN is ${a} on SW1 Te1/1/1 and ${z} on SW2 Te1/1/1.`);},
   hint:'Compare show interfaces trunk on both switches. The site standard is native VLAN 99.',
   solution:[{device:'sw2',mode:'cli',lines:['show interfaces trunk','configure terminal','interface TenGigabitEthernet1/1/1','switchport trunk native vlan 99','end']}],focus:{device:'sw2',port:'Fo1'}},
  {id:'allowed',title:'Allow VLAN 20 on SW2 TenGigabitEthernet1/1/1',why:'A VLAN missing from the allowed list is pruned on that trunk — its frames are dropped.',
   check:({board:b})=>problems([trunkProblem(b,'sw2','Fo1',[10,20,99])]),hint:'switchport trunk allowed vlan add 20.',
   solution:[{device:'sw2',mode:'cli',lines:['configure terminal','interface TenGigabitEthernet1/1/1','switchport trunk allowed vlan add 20','end']}],focus:{device:'sw2',port:'Fo1'}},
  {id:'access',title:'Move PC4\'s port SW2 GigabitEthernet1/0/2 into VLAN 20',why:'PC4 is addressed for Engineering (10.0.20.0/24) but its port was left in GUEST VLAN 30.',
   check:({board:b})=>problems([accessProblem(b,'sw2','Cu2',20)]),hint:'show vlan brief on SW2.',
   solution:[{device:'sw2',mode:'cli',lines:['show vlan brief','configure terminal','interface GigabitEthernet1/0/2','switchport access vlan 20','end']}],focus:{device:'sw2',port:'Cu2'}},
  {id:'verify',title:'Verify PC3 reaches PC4 and PC1 still reaches PC2',
   check:({board:b})=>problems([!reach(b,'pc3','10.0.20.14')&&'PC3 cannot ping PC4.',!reach(b,'pc1','10.0.10.12')&&'PC1 cannot ping PC2.']),hint:'Ping from PC3 and PC1.',
   solution:[{device:'pc3',mode:'host',lines:['ping 10.0.20.14']},{device:'pc1',mode:'host',lines:['ping 10.0.10.12']}],focus:{device:'pc3',port:'Cu1'}},
 ],
 debrief:'Three faults, one symptom. Always compare both ends of a trunk: mode, allowed list and native VLAN.',
};
export default {exercise} satisfies ExerciseModule;
