import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,net,reach,type ExerciseModule} from './kit.ts';

const LAN='255.255.255.0',P30='255.255.255.252';
export const exercise:Exercise={
 id:'nat-pat',title:'PAT to the internet',level:'Advanced',track:'Services',minutes:20,
 summary:'The office uses private 192.168.1.0/24 addresses; the ISP knows only R1\'s public 203.0.113.2. Configure PAT (NAT overload) so every PC shares that address.',
 concept:'PAT lets a whole private network share one public address by translating each connection to a unique port.',
 objectives:['Mark NAT inside and outside interfaces','Match inside hosts with a standard ACL','Configure ip nat inside source list … interface … overload and read show ip nat translations'],
 setup:()=>board([
  dev('r1','router','R1',560,220,{net:{ifaces:{Cu1:{ip:'192.168.1.1',mask:LAN},Cu2:{ip:'203.0.113.2',mask:P30}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'203.0.113.1'}]}}),
  dev('isp','router','ISP',900,140,{net:{ifaces:{Cu1:{ip:'203.0.113.1',mask:P30}},loopbacks:{'0':{ip:'198.51.100.1',mask:'255.255.255.255',description:'internet web server'}}}}),
  dev('sw1','switch','SW1',360,360),host('pc1','PC1',200,520,'192.168.1.11',LAN,'192.168.1.1'),host('pc2','PC2',520,520,'192.168.1.12',LAN,'192.168.1.1'),
 ],[wire('wan','r1','Cu2','isp','Cu1','cat6-ethernet'),wire('lan','sw1','Cu24','r1','Cu1','cat6-ethernet'),wire('h1','pc1','Cu1','sw1','Cu1','cat6-ethernet'),wire('h2','pc2','Cu1','sw1','Cu2','cat6-ethernet')]),
 tasks:[
  {id:'roles',title:'Mark R1 GigabitEthernet0/0/0 as ip nat inside and GigabitEthernet0/0/1 as ip nat outside',
   check:({board:b})=>{const i=net(b,'r1').ifaces??{};return problems([i.Cu1?.nat!=='inside'&&'Gi0/0/0 is not ip nat inside.',i.Cu2?.nat!=='outside'&&'Gi0/0/1 is not ip nat outside.']);},
   hint:'interface Gi0/0/0 → ip nat inside; interface Gi0/0/1 → ip nat outside.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','interface GigabitEthernet0/0/0','ip nat inside','interface GigabitEthernet0/0/1','ip nat outside','end']}],focus:{device:'r1',port:'Cu1'}},
  {id:'acl',title:'Create standard ACL 1 permitting 192.168.1.0/24',check:({board:b})=>(net(b,'r1').acls?.['1']?.rules.length??0)>0?pass():fail('ACL 1 has no permit for 192.168.1.0 0.0.0.255.'),
   hint:'access-list 1 permit 192.168.1.0 0.0.0.255.',solution:[{device:'r1',mode:'cli',lines:['configure terminal','access-list 1 permit 192.168.1.0 0.0.0.255','end']}],focus:{device:'r1'}},
  {id:'overload',title:'Translate ACL 1 to Gi0/0/1\'s address with overload (PAT)',why:'Overload multiplexes many inside hosts onto one public IP using source ports.',
   check:({board:b})=>{const o=net(b,'r1').nat?.overload;return o?.acl==='1'&&o.iface==='Cu2'?pass():fail('No ip nat inside source list 1 interface GigabitEthernet0/0/1 overload.');},
   hint:'ip nat inside source list 1 interface GigabitEthernet0/0/1 overload.',solution:[{device:'r1',mode:'cli',lines:['configure terminal','ip nat inside source list 1 interface GigabitEthernet0/0/1 overload','end']}],focus:{device:'r1',port:'Cu2'}},
  {id:'verify',title:'Ping 198.51.100.1 from PC1 and PC2, then show ip nat translations',why:'The ISP has no route to 192.168.1.0/24 — replies only come back because they are addressed to 203.0.113.2.',
   check:({board:b})=>problems([!reach(b,'pc1','198.51.100.1')&&'PC1 cannot reach 198.51.100.1.',!reach(b,'pc2','198.51.100.1')&&'PC2 cannot reach 198.51.100.1.']),
   hint:'Check inside/outside roles and the ACL.',solution:[{device:'pc1',mode:'host',lines:['ping 198.51.100.1']},{device:'pc2',mode:'host',lines:['ping 198.51.100.1']},{device:'r1',mode:'cli',lines:['show ip nat translations']}],focus:{device:'pc1',port:'Cu1'}},
 ],
 debrief:'PAT lets a whole LAN share one public address; the translation table maps each inside socket to a unique outside port.',
};
export default {exercise} satisfies ExerciseModule;
