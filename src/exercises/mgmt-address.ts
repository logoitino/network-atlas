/* requires: IOS `ip default-gateway` on a Layer 2 switch (stored and used for the switch's own traffic) — not in the
   CLI yet. Listed in PENDING_EXERCISES until the model answer passes. */
import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,net,runCfg,reach,type ExerciseModule} from './kit.ts';

const LAN='255.255.255.0';
export const exercise:Exercise={
 id:'mgmt-address',title:'Give the switch a management address',level:'Starter',track:'Switching',minutes:10,
 summary:'A Layer 2 switch needs an IP address only so you can manage it remotely. Put one on interface Vlan1, point it at the router, and ping it from a PC.',
 concept:'Switches forward frames without an IP address; the management address (on a VLAN interface) is just how you reach the switch itself.',
 objectives:['Configure an SVI as the management interface','Set ip default-gateway on a Layer 2 switch','Test reachability with ping'],
 setup:()=>board([dev('r1','router','R1',580,100,{net:{ifaces:{Cu1:{ip:'192.168.1.1',mask:LAN},Cu2:{ip:'10.9.9.1',mask:LAN}}}}),dev('sw1','switch','SW1',580,280),
  host('pc1','PC1',340,460,'192.168.1.11',LAN,'192.168.1.1'),host('adm','ADMIN',820,460,'10.9.9.10',LAN,'10.9.9.1')],
  [wire('u','sw1','Cu24','r1','Cu1','cat6-ethernet'),wire('h','pc1','Cu1','sw1','Cu1','cat6-ethernet'),wire('a','adm','Cu1','r1','Cu2','cat6-ethernet')]),
 tasks:[
  {id:'svi',title:'Give SW1 interface Vlan1 the address 192.168.1.2/24 and bring it up',why:'Interface Vlan1 is shut by default on a new switch.',
   check:({board:b})=>{const s=net(b,'sw1').svis?.['1'];return s?.ip==='192.168.1.2'&&!s.shutdown?pass():fail(s?.ip?'Vlan1 is shut down or has the wrong address.':'Vlan1 has no IP address.');},
   hint:'interface vlan 1 → ip address 192.168.1.2 255.255.255.0 → no shutdown.',solution:[{device:'sw1',mode:'cli',lines:['configure terminal','interface vlan 1','ip address 192.168.1.2 255.255.255.0','no shutdown','end']}],focus:{device:'sw1'}},
  {id:'local',title:'Ping SW1 (192.168.1.2) from PC1',check:({board:b})=>reach(b,'pc1','192.168.1.2')?pass():fail('PC1 cannot ping SW1.'),hint:'Same subnet: no gateway needed.',
   solution:[{device:'pc1',mode:'host',lines:['ping 192.168.1.2']}],focus:{device:'pc1',port:'Cu1'}},
  {id:'gateway',title:'Set SW1\'s default gateway to R1 (192.168.1.1)',why:'Without it the switch can answer only hosts on its own subnet.',
   check:({board:b})=>/^ip default-gateway 192\.168\.1\.1$/m.test(runCfg(b,'sw1'))?pass():fail('No ip default-gateway 192.168.1.1.'),hint:'ip default-gateway 192.168.1.1 (global config).',
   solution:[{device:'sw1',mode:'cli',lines:['configure terminal','ip default-gateway 192.168.1.1','end']}],focus:{device:'sw1'}},
  {id:'remote',title:'Ping SW1 from ADMIN on the other subnet (10.9.9.10)',check:({board:b})=>reach(b,'adm','192.168.1.2')?pass():fail('ADMIN cannot reach SW1 through R1.'),hint:'Replies need SW1\'s default gateway.',
   solution:[{device:'adm',mode:'host',lines:['ping 192.168.1.2']}],focus:{device:'adm',port:'Cu1'}},
 ],
 debrief:'SW1 is now reachable for management from anywhere R1 can route.',
};
export default {exercise} satisfies ExerciseModule;
