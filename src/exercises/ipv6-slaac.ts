import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,runCfg,hostOut,type ExerciseModule} from './kit.ts';
/** requires: IPv6 on IOS (ipv6 unicast-routing, interface ipv6 address, RA/SLAAC, ipv6 dhcp pool stateless) + host SLAAC in ipconfig — v34 engine work. */
export const exercise:Exercise={
 id:'ipv6-slaac',title:'IPv6 with SLAAC and stateless DHCPv6',level:'Core',track:'Services',minutes:15,
 summary:'Give the LAN an IPv6 prefix. PC1 builds its own address from the router\'s advertisements (SLAAC) and learns its DNS server from stateless DHCPv6.',
 concept:'With SLAAC the router only advertises the /64 prefix; each host makes its own address. Stateless DHCPv6 adds extras such as DNS without tracking addresses.',
 objectives:['Enable IPv6 routing and address an interface','Understand router advertisements and SLAAC','Hand out DNS with stateless DHCPv6 (O flag)'],
 setup:()=>board([dev('r1','router','R1',560,160,{net:{ifaces:{Cu1:{ip:'192.168.1.1',mask:'255.255.255.0'}}}}),dev('sw1','switch','SW1',560,320),host('pc1','PC1',420,480,'192.168.1.11','255.255.255.0','192.168.1.1')],
  [wire('u','sw1','Cu4','r1','Cu1','cat6-ethernet'),wire('p','pc1','Cu1','sw1','Cu1','cat6-ethernet')]),
 tasks:[
  {id:'routing',title:'On R1, enable IPv6 routing and give GigabitEthernet0/0/0 2001:db8:10::1/64',why:'ipv6 unicast-routing makes R1 a router: it starts sending router advertisements for the /64.',
   check:({board:b})=>{const t=runCfg(b,'r1');return problems([!/^ipv6 unicast-routing/m.test(t)&&'R1 is not routing IPv6 (ipv6 unicast-routing).',!/ipv6 address 2001:DB8:10::1\/64/im.test(t)&&'GigabitEthernet0/0/0 has no 2001:db8:10::1/64.']);},
   hint:'ipv6 unicast-routing → interface GigabitEthernet0/0/0 → ipv6 address 2001:db8:10::1/64.',solution:[{device:'r1',mode:'cli',lines:['configure terminal','ipv6 unicast-routing','interface GigabitEthernet0/0/0','ipv6 address 2001:db8:10::1/64','end']}],focus:{device:'r1',port:'Cu1'}},
  {id:'slaac',title:'Confirm PC1 built a 2001:db8:10::/64 address by SLAAC',why:'No DHCP server was needed: PC1 combined the advertised prefix with its own interface ID.',
   check:({board:b})=>/2001:db8:10:/i.test(hostOut(b,'pc1','ipconfig'))?pass():fail('PC1 has no 2001:db8:10:: address yet.'),hint:'ipconfig on PC1 shows the IPv6 address and the router\'s link-local as gateway.',
   solution:[{device:'pc1',mode:'host',lines:['ipconfig']}],focus:{device:'pc1'}},
  {id:'dhcpv6',title:'Hand out DNS 2001:db8:10::53 with stateless DHCPv6 (pool V6, O flag)',why:'The O (other-config) flag tells hosts to keep their SLAAC address but ask DHCPv6 for DNS.',
   check:({board:b})=>{const t=runCfg(b,'r1');return problems([!/^ipv6 dhcp pool V6/m.test(t)&&'No ipv6 dhcp pool V6.',!/dns-server 2001:DB8:10::53/im.test(t)&&'The pool has no dns-server 2001:db8:10::53.',!/ipv6 nd other-config-flag/m.test(t)&&'Set ipv6 nd other-config-flag on the LAN interface.',!/ipv6 dhcp server V6/m.test(t)&&'Attach the pool: ipv6 dhcp server V6.']);},
   hint:'ipv6 dhcp pool V6 → dns-server 2001:db8:10::53; interface → ipv6 nd other-config-flag → ipv6 dhcp server V6.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','ipv6 dhcp pool V6','dns-server 2001:db8:10::53','exit','interface GigabitEthernet0/0/0','ipv6 nd other-config-flag','ipv6 dhcp server V6','end']}],focus:{device:'r1',port:'Cu1'}},
 ],
 debrief:'PC1 runs dual-stack: its IPv6 address comes from SLAAC and its DNS server from stateless DHCPv6.',
};
export default {exercise} satisfies ExerciseModule;
