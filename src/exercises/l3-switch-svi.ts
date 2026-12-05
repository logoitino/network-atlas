import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,net,hasRoute,reach,type ExerciseModule} from './kit.ts';
import type {Board} from '../board.ts';

const svi=(b:Board,v:string,ip:string)=>{const s=net(b,'dsw1').svis?.[v];return !s?.ip?`DSW1 has no interface Vlan${v} address.`:s.ip!==ip||s.mask!=='255.255.255.0'?`Vlan${v} should be ${ip} 255.255.255.0.`:s.shutdown?`Vlan${v} is shut down.`:'';};
export const exercise:Exercise={
 id:'l3-switch-svi',title:'Layer 3 switch: SVIs and ip routing',level:'Core',track:'Routing',minutes:20,
 summary:'Turn a Catalyst 9300 into the gateway for two VLANs, add a routed uplink to the WAN router and a default route to reach the outside.',
 concept:'A Layer 3 switch routes between VLANs itself using a virtual interface (SVI) per VLAN, and forwards everything else to a default route.',
 objectives:['Enable ip routing on a multilayer switch','Create switched virtual interfaces as VLAN gateways','Configure a routed port (no switchport) and a default route'],
 setup:()=>board([
  dev('r1','router','R1',580,100,{net:{ifaces:{Cu1:{ip:'10.10.0.1',mask:'255.255.255.252'}},loopbacks:{'0':{ip:'203.0.113.1',mask:'255.255.255.255',description:'Internet test address'}},routes:[{prefix:'10.10.0.0',mask:'255.255.0.0',nextHop:'10.10.0.2'}]}}),
  dev('dsw1','switch','DSW1',580,290,{portProfiles:{Cu1:{mode:'access',vlan:10},Cu2:{mode:'access',vlan:20}},net:{vlans:{'10':'STAFF','20':'LAB'}}}),
  host('pc1','PC1',340,480,'10.10.10.11','255.255.255.0','10.10.10.1'),host('pc2','PC2',820,480,'10.10.20.12','255.255.255.0','10.10.20.1'),
 ],[wire('c1','pc1','Cu1','dsw1','Cu1','cat6-ethernet'),wire('c2','pc2','Cu1','dsw1','Cu2','cat6-ethernet'),wire('c3','dsw1','Cu24','r1','Cu1','cat6-ethernet')]),
 tasks:[
  {id:'routing',title:'Enable ip routing on DSW1',why:'Without it a Catalyst only switches; SVIs would be management addresses, not gateways.',
   check:({board:b})=>net(b,'dsw1').ipRouting?pass():fail('ip routing is not enabled on DSW1.'),hint:'Global config: ip routing.',
   solution:[{device:'dsw1',mode:'cli',lines:['configure terminal','ip routing','end']}],focus:{device:'dsw1'}},
  {id:'svi10',title:'Create interface Vlan10 with 10.10.10.1/24',why:'The SVI is the routed interface for every port in VLAN 10.',
   check:({board:b})=>problems([svi(b,'10','10.10.10.1')]),hint:'interface vlan 10 → ip address 10.10.10.1 255.255.255.0 → no shutdown.',
   solution:[{device:'dsw1',mode:'cli',lines:['configure terminal','interface vlan 10','ip address 10.10.10.1 255.255.255.0','no shutdown','end']}],focus:{device:'dsw1'}},
  {id:'svi20',title:'Create interface Vlan20 with 10.10.20.1/24',
   check:({board:b})=>problems([svi(b,'20','10.10.20.1')]),hint:'Same as Vlan10.',
   solution:[{device:'dsw1',mode:'cli',lines:['configure terminal','interface vlan 20','ip address 10.10.20.1 255.255.255.0','no shutdown','end']}],focus:{device:'dsw1'}},
  {id:'intervlan',title:'Verify PC1 reaches PC2 through DSW1',
   check:({board:b})=>problems([!(hasRoute(b,'dsw1','10.10.10.0','C').length&&hasRoute(b,'dsw1','10.10.20.0','C').length)&&'DSW1 is missing a connected route for VLAN 10 or 20.',!reach(b,'pc1','10.10.20.12')&&'PC1 cannot ping PC2.']),
   hint:'show ip route on DSW1 should list both /24s as C.',solution:[{device:'dsw1',mode:'cli',lines:['show ip route']},{device:'pc1',mode:'host',lines:['ping 10.10.20.12']}],focus:{device:'pc1',port:'Cu1'}},
  {id:'uplink',title:'Make DSW1 GigabitEthernet1/0/24 a routed port with 10.10.0.2/30',why:'no switchport turns a switch port into a router interface — a point-to-point /30 to R1, no VLAN or STP involved.',
   check:({board:b})=>{const i=net(b,'dsw1').ifaces?.Cu24;return !i?.routed?fail('Gi1/0/24 is still a switchport.'):i.ip!=='10.10.0.2'||i.mask!=='255.255.255.252'?fail('Gi1/0/24 needs ip address 10.10.0.2 255.255.255.252.'):pass();},
   hint:'interface Gi1/0/24 → no switchport → ip address 10.10.0.2 255.255.255.252.',
   solution:[{device:'dsw1',mode:'cli',lines:['configure terminal','interface GigabitEthernet1/0/24','no switchport','ip address 10.10.0.2 255.255.255.252','no shutdown','end']}],focus:{device:'dsw1',port:'Cu24'}},
  {id:'default',title:'Add a default route on DSW1 via R1 (10.10.0.1) and ping 203.0.113.1 from PC1',why:'Anything not in the routing table follows 0.0.0.0/0 to the WAN router.',
   check:({board:b})=>problems([!hasRoute(b,'dsw1','0.0.0.0',['S*','S']).some(r=>r.nextHop==='10.10.0.1')&&'DSW1 has no default route via 10.10.0.1.',!reach(b,'pc1','203.0.113.1')&&'PC1 cannot reach 203.0.113.1.']),
   hint:'ip route 0.0.0.0 0.0.0.0 10.10.0.1.',
   solution:[{device:'dsw1',mode:'cli',lines:['configure terminal','ip route 0.0.0.0 0.0.0.0 10.10.0.1','end']},{device:'pc1',mode:'host',lines:['ping 203.0.113.1']}],focus:{device:'dsw1',port:'Cu24'}},
 ],
 debrief:'DSW1 now routes between VLANs in hardware and forwards everything else to R1 — the standard campus distribution design.',
};
export default {exercise} satisfies ExerciseModule;
