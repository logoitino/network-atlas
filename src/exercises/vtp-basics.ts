import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,runCfg,type ExerciseModule} from './kit.ts';
import {createNetRuntime} from '../net/engine.ts';
export const exercise:Exercise={
 id:'vtp-basics',title:'VTP: one place to create VLANs',level:'Advanced',track:'Switching',minutes:12,
 summary:'Make SW1 the VTP server and SW2 a client in domain LAB, then create VLAN 30 once on SW1 and watch SW2 learn it over the trunk.',
 concept:'VTP copies the VLAN database from a server to clients in the same domain over trunks; the highest revision number wins, so a stray switch can wipe your VLANs.',
 objectives:['Set the VTP domain, mode and password','Propagate a VLAN over a trunk','Know the revision-number risk'],
 setup:()=>board([dev('sw1','switch','SW1',300,200,{portProfiles:{Fo1:{mode:'trunk',allowed:[1,30]}}}),dev('sw2','switch','SW2',800,200,{portProfiles:{Fo1:{mode:'trunk',allowed:[1,30]}}}),host('pc1','PC1',260,440,'10.0.30.11','255.255.255.0','10.0.30.1')],
  [wire('t','sw1','Fo1','sw2','Fo1','om4-lc-lc'),wire('p','pc1','Cu1','sw1','Cu1','cat6-ethernet')]),
 tasks:[
  {id:'server',title:'On SW1, set VTP domain LAB, mode server and password Str0ng!Lab',why:'Only switches with the same domain and password exchange VLANs.',
   check:({board:b})=>{const t=runCfg(b,'sw1');return problems([!/vtp domain LAB/.test(t)&&'SW1 is not in VTP domain LAB.',!/vtp mode server/.test(t)&&'SW1 is not the VTP server.']);},
   hint:'vtp domain LAB → vtp mode server → vtp password Str0ng!Lab.',solution:[{device:'sw1',mode:'cli',lines:['configure terminal','vtp domain LAB','vtp mode server','vtp password Str0ng!Lab','end']}],focus:{device:'sw1'}},
  {id:'client',title:'On SW2, join domain LAB as a client with the same password',why:'Clients cannot create VLANs; they take the server\'s database.',
   check:({board:b})=>{const t=runCfg(b,'sw2');return problems([!/vtp domain LAB/.test(t)&&'SW2 is not in VTP domain LAB.',!/vtp mode client/.test(t)&&'SW2 is not a VTP client.']);},
   hint:'vtp domain LAB → vtp mode client → vtp password Str0ng!Lab.',solution:[{device:'sw2',mode:'cli',lines:['configure terminal','vtp domain LAB','vtp mode client','vtp password Str0ng!Lab','end']}],focus:{device:'sw2'}},
  {id:'vlan',title:'Create VLAN 30 named SALES on SW1 and confirm SW2 learned it',why:'One change on the server reaches every client — no typing VLANs on each switch.',
   check:({board:b})=>{const v=createNetRuntime().vtpStatus?.(b,'sw2');return v?.vlans?.['30']?pass(`SW2 learned VLAN 30 (${v.vlans['30']}) at revision ${v.revision}`):fail(`SW2 does not have VLAN 30 yet${v?.problem?` — ${v.problem}`:''}.`);},hint:'vlan 30 → name SALES on SW1; show vtp status / show vlan brief on SW2.',
   solution:[{device:'sw1',mode:'cli',lines:['configure terminal','vlan 30','name SALES','end']},{device:'sw2',mode:'cli',lines:['show vlan brief']}],focus:{device:'sw2'}},
 ],
 debrief:'SW2 learned VLAN 30 from SW1 over the trunk. In production many teams use VTP transparent (or v3 with a primary server) to avoid revision-number accidents.',
};
export default {exercise} satisfies ExerciseModule;
