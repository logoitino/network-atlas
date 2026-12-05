import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,net,trunkProblem,hasRoute,linkProblem,reach,type ExerciseModule} from './kit.ts';
import type {Board} from '../board.ts';

const sub=(b:Board,k:string,ip:string)=>{const s=net(b,'r1').ifaces?.Cu1?.sub?.[k];return !s?`R1 has no subinterface GigabitEthernet0/0/0.${k}.`:s.vlan!==Number(k)?`Gi0/0/0.${k} must use encapsulation dot1Q ${k}.`:s.ip!==ip||s.mask!=='255.255.255.0'?`Gi0/0/0.${k} needs ip address ${ip} 255.255.255.0.`:'';};
export const exercise:Exercise={
 id:'router-on-a-stick',title:'Router-on-a-stick inter-VLAN routing',level:'Core',track:'Routing',minutes:20,
 summary:'Route between VLAN 10 and VLAN 20 with one physical router port split into 802.1Q subinterfaces.',
 concept:'A router can be the gateway for several VLANs on one physical port by using a tagged subinterface per VLAN.',
 objectives:['Trunk a switch port to a router','Create dot1Q subinterfaces as each VLAN\'s default gateway','Bring up the parent interface and verify with show ip route and ping'],
 setup:()=>board([
  dev('r1','router','R1',580,110,{disabled:['Cu1','Cu2','Fo1','Fo2']}),
  dev('sw1','switch','SW1',580,300,{portProfiles:{Cu1:{mode:'access',vlan:10},Cu2:{mode:'access',vlan:20}},net:{vlans:{'10':'SALES','20':'ENGINEERING'}}}),
  host('pc1','PC1',340,480,'10.0.10.11','255.255.255.0','10.0.10.1'),host('pc2','PC2',820,480,'10.0.20.12','255.255.255.0','10.0.20.1'),
 ],[wire('c1','pc1','Cu1','sw1','Cu1','cat6-ethernet'),wire('c2','pc2','Cu1','sw1','Cu2','cat6-ethernet'),wire('c3','sw1','Cu24','r1','Cu1','cat6-ethernet')]),
 tasks:[
  {id:'trunk',title:'Make SW1 GigabitEthernet1/0/24 an 802.1Q trunk allowing VLANs 10 and 20',why:'The router needs tagged frames to know which VLAN (and so which subinterface) each packet belongs to.',
   check:({board:b})=>problems([trunkProblem(b,'sw1','Cu24',[10,20])]),hint:'interface Gi1/0/24 → switchport mode trunk → switchport trunk allowed vlan 10,20.',
   solution:[{device:'sw1',mode:'cli',lines:['configure terminal','interface GigabitEthernet1/0/24','switchport mode trunk','switchport trunk allowed vlan 10,20','end']}],focus:{device:'sw1',port:'Cu24'}},
  {id:'sub10',title:'Create R1 GigabitEthernet0/0/0.10 (dot1Q 10) with 10.0.10.1/24',why:'Each subinterface is the default gateway for one VLAN.',
   check:({board:b})=>problems([sub(b,'10','10.0.10.1')]),hint:'interface Gi0/0/0.10 → encapsulation dot1Q 10 → ip address 10.0.10.1 255.255.255.0.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','interface GigabitEthernet0/0/0.10','encapsulation dot1Q 10','ip address 10.0.10.1 255.255.255.0','end']}],focus:{device:'r1',port:'Cu1'}},
  {id:'sub20',title:'Create R1 GigabitEthernet0/0/0.20 (dot1Q 20) with 10.0.20.1/24',
   check:({board:b})=>problems([sub(b,'20','10.0.20.1')]),hint:'Same pattern as .10.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','interface GigabitEthernet0/0/0.20','encapsulation dot1Q 20','ip address 10.0.20.1 255.255.255.0','end']}],focus:{device:'r1',port:'Cu1'}},
  {id:'noshut',title:'Bring up R1 GigabitEthernet0/0/0 (no shutdown)',why:'Router interfaces ship administratively down; subinterfaces follow the parent.',
   check:({board:b})=>{const p=linkProblem(b,'r1','Cu1');if(p)return fail(p);return hasRoute(b,'r1','10.0.10.0','C').length&&hasRoute(b,'r1','10.0.20.0','C').length?pass():fail('R1 has no connected routes for both VLAN subnets yet (check the subinterfaces).');},
   hint:'interface Gi0/0/0 → no shutdown, then show ip route.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','interface GigabitEthernet0/0/0','no shutdown','end','show ip route']}],focus:{device:'r1',port:'Cu1'}},
  {id:'verify',title:'Ping PC2 (10.0.20.12) from PC1',why:'The first echo may time out while ARP resolves the gateway — that is normal.',
   check:({board:b})=>reach(b,'pc1','10.0.20.12')?pass():fail('PC1 still cannot reach PC2 through R1.'),hint:'Check the trunk, both subinterfaces and that Gi0/0/0 is up.',
   solution:[{device:'pc1',mode:'host',lines:['ping 10.0.20.12']}],focus:{device:'pc1',port:'Cu1'}},
 ],
 debrief:'One router port, two VLAN gateways. The trunk is the "stick"; traffic hairpins through R1, which is why bigger sites use L3 switch SVIs instead.',
};
export default {exercise} satisfies ExerciseModule;
