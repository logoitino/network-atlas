import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,net,accessProblem,reach,type ExerciseModule} from './kit.ts';

const PCS:[string,string,number,string][]=[['pc1','Cu1',10,'10.0.10.11'],['pc2','Cu2',10,'10.0.10.12'],['pc3','Cu3',20,'10.0.20.13'],['pc4','Cu4',20,'10.0.20.14']];
export const exercise:Exercise={
 id:'vlans-access',title:'VLANs and access ports',level:'Core',track:'Switching',minutes:15,
 summary:'Split one access switch into a SALES and an ENGINEERING broadcast domain and put each desk port in the right VLAN.',
 concept:'VLANs split one switch into separate broadcast domains; an access port belongs to exactly one VLAN.',
 objectives:['Create and name VLANs in the VLAN database','Configure static access ports (switchport mode access / access vlan)','Use interface range for several ports at once','Verify with show vlan brief'],
 setup:()=>board([
  dev('sw1','switch','SW1',580,180),
  host('pc1','PC1',200,440,'10.0.10.11','255.255.255.0','10.0.10.1'),host('pc2','PC2',440,460,'10.0.10.12','255.255.255.0','10.0.10.1'),
  host('pc3','PC3',720,460,'10.0.20.13','255.255.255.0','10.0.20.1'),host('pc4','PC4',960,440,'10.0.20.14','255.255.255.0','10.0.20.1'),
 ],PCS.map(([pc,port])=>wire(`c-${pc}`,pc,'Cu1','sw1',port,'cat6-ethernet'))),
 tasks:[
  {id:'vlan10',title:'Create VLAN 10 named SALES on SW1',why:'A VLAN is a separate broadcast domain; naming it documents its purpose in show vlan.',
   check:({board:b})=>{const v=net(b,'sw1').vlans?.['10'];return v==='SALES'?pass():fail(v?`VLAN 10 exists but is named ${v}.`:'VLAN 10 does not exist yet.');},
   hint:'vlan 10 → name SALES.',solution:[{device:'sw1',mode:'cli',lines:['configure terminal','vlan 10','name SALES','end']}],focus:{device:'sw1'}},
  {id:'vlan20',title:'Create VLAN 20 named ENGINEERING on SW1',
   check:({board:b})=>{const v=net(b,'sw1').vlans?.['20'];return v==='ENGINEERING'?pass():fail(v?`VLAN 20 exists but is named ${v}.`:'VLAN 20 does not exist yet.');},
   hint:'vlan 20 → name ENGINEERING.',solution:[{device:'sw1',mode:'cli',lines:['configure terminal','vlan 20','name ENGINEERING','end']}],focus:{device:'sw1'}},
  {id:'sales-ports',title:'Put GigabitEthernet1/0/1–2 (PC1, PC2) in VLAN 10 as access ports',why:'switchport mode access stops DTP from negotiating a trunk on a desk port.',
   check:({board:b})=>problems([accessProblem(b,'sw1','Cu1',10),accessProblem(b,'sw1','Cu2',10)]),
   hint:'interface range GigabitEthernet1/0/1 - 2 → switchport mode access → switchport access vlan 10.',
   solution:[{device:'sw1',mode:'cli',lines:['configure terminal','interface range GigabitEthernet1/0/1 - 2','switchport mode access','switchport access vlan 10','end']}],focus:{device:'sw1',port:'Cu1'}},
  {id:'eng-ports',title:'Put GigabitEthernet1/0/3–4 (PC3, PC4) in VLAN 20 as access ports',
   check:({board:b})=>problems([accessProblem(b,'sw1','Cu3',20),accessProblem(b,'sw1','Cu4',20)]),
   hint:'interface range GigabitEthernet1/0/3 - 4 → switchport mode access → switchport access vlan 20.',
   solution:[{device:'sw1',mode:'cli',lines:['configure terminal','interface range GigabitEthernet1/0/3 - 4','switchport mode access','switchport access vlan 20','end']}],focus:{device:'sw1',port:'Cu3'}},
  {id:'verify',title:'Verify PC1 reaches PC2 (VLAN 10) and PC3 reaches PC4 (VLAN 20)',why:'Hosts in the same VLAN and subnet talk directly at Layer 2; different VLANs need a router.',
   check:({board:b})=>problems([PCS.some(([pc,port,v])=>accessProblem(b,'sw1',port,v))&&'Finish the access-port tasks first.',!reach(b,'pc1','10.0.10.12')&&'PC1 cannot ping PC2.',!reach(b,'pc3','10.0.20.14')&&'PC3 cannot ping PC4.']),
   hint:'Run show vlan brief on SW1, then ping from PC1 and PC3.',
   solution:[{device:'sw1',mode:'cli',lines:['show vlan brief']},{device:'pc1',mode:'host',lines:['ping 10.0.10.12']},{device:'pc3',mode:'host',lines:['ping 10.0.20.14']}],focus:{device:'pc1',port:'Cu1'}},
 ],
 debrief:'Two broadcast domains on one switch. PC1 cannot reach PC3 until something routes between VLAN 10 and VLAN 20 — that is the router-on-a-stick and SVI exercises.',
};
export default {exercise} satisfies ExerciseModule;
