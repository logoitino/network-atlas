import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,net,pname,type ExerciseModule} from './kit.ts';
import {stpFor} from '../net/engine.ts';
import type {Device} from '../board.ts';

const TRUNK={mode:'trunk' as const,allowed:[1,10]};
const acc=(id:string,name:string,x:number,o:Partial<Device>={}):Device=>dev(id,'switch',name,x,380,{portProfiles:{Fo1:TRUNK,Fo2:TRUNK,Cu1:{mode:'access',vlan:10}},...o,net:{vlans:{'10':'USERS'},...o.net}});
export const exercise:Exercise={
 id:'stp-root-portfast',title:'Spanning tree: root bridge and PortFast',level:'Core',track:'Switching',minutes:15,
 summary:'A triangle of switches loops by design. An access switch won the root election by accident — make the distribution switch root and speed up edge ports.',
 concept:'Spanning tree blocks redundant links to stop loops; you choose which switch is the root and let host ports come up instantly.',
 objectives:['Read the root bridge and port roles in show spanning-tree','Influence the election with bridge priority','Use PortFast and BPDU Guard on host ports'],
 setup:()=>board([
  dev('dsw1','switch','DSW1',580,130,{portProfiles:{Fo1:TRUNK,Fo2:TRUNK},net:{vlans:{'10':'USERS'}}}),
  acc('asw1','ASW1',300,{net:{stp:{priority:28672}}}),acc('asw2','ASW2',860),
  host('pc1','PC1',220,540,'10.0.10.11'),host('pc2','PC2',940,540,'10.0.10.12'),
 ],[wire('l1','dsw1','Fo1','asw1','Fo1','om4-lc-lc'),wire('l2','dsw1','Fo2','asw2','Fo1','om4-lc-lc'),wire('l3','asw1','Fo2','asw2','Fo2','om4-lc-lc'),
  wire('h1','pc1','Cu1','asw1','Cu1','cat6-ethernet'),wire('h2','pc2','Cu1','asw2','Cu1','cat6-ethernet')]),
 tasks:[
  {id:'root',title:'Make DSW1 the root bridge for VLAN 1 and VLAN 10 (priority 24576)',why:'The lowest bridge ID wins. Traffic should converge on the distribution layer, not an access closet switch.',
   check:({board:b})=>{const r=stpFor(b).rootBridge;const bad=[1,10].filter(v=>r[v]!=='dsw1');return bad.length?fail(`Root for VLAN ${bad.join(' and ')} is ${b.devices.find(d=>d.id===r[bad[0]])?.name??'unknown'}, not DSW1.`):pass();},
   hint:'On DSW1: spanning-tree vlan 1,10 priority 24576 (ASW1 currently has 28672).',
   solution:[{device:'dsw1',mode:'cli',lines:['configure terminal','spanning-tree vlan 1,10 priority 24576','end']}],focus:{device:'dsw1'}},
  {id:'blocked',title:'Confirm the ASW1–ASW2 link (TenGigabitEthernet1/1/2) is the blocked alternate path',why:'With DSW1 as root, both access switches use their direct uplink and the cross-link is the one STP blocks.',
   check:({board:b})=>{const p=stpFor(b).ports.filter(x=>x.vlan===10&&x.role==='alternate');const ok=p.length===1&&['asw1','asw2'].includes(p[0].device)&&p[0].port==='Fo2';return ok?pass():fail(p.length?`VLAN 10 blocks ${pname(b,p[0].device,p[0].port)}, not the ASW1–ASW2 cross-link.`:'No alternate (blocking) port found in VLAN 10.');},
   hint:'show spanning-tree vlan 10 on ASW2 — look for Altn BLK.',solution:[{device:'asw2',mode:'cli',lines:['show spanning-tree vlan 10']}],focus:{device:'asw2',port:'Fo2'}},
  {id:'portfast',title:'Enable PortFast and BPDU Guard on ASW1 and ASW2 GigabitEthernet1/0/1',why:'Host ports skip listening/learning (no 30 s DHCP delay); BPDU Guard err-disables the port if someone plugs in a switch.',
   check:({board:b})=>problems(['asw1','asw2'].flatMap(s=>{const i=net(b,s).ifaces?.Cu1;return [!i?.portfast&&`${s.toUpperCase()} Gi1/0/1 has no PortFast.`,!i?.bpduguard&&`${s.toUpperCase()} Gi1/0/1 has no BPDU Guard.`];})),
   hint:'interface Gi1/0/1 → spanning-tree portfast → spanning-tree bpduguard enable.',
   solution:['asw1','asw2'].map(device=>({device,mode:'cli' as const,lines:['configure terminal','interface GigabitEthernet1/0/1','spanning-tree portfast','spanning-tree bpduguard enable','end']})),focus:{device:'asw1',port:'Cu1'}},
 ],
 debrief:'DSW1 is root, the cross-link blocks, and edge ports come up instantly but are protected from rogue switches.',
};
export default {exercise} satisfies ExerciseModule;
