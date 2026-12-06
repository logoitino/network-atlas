import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,net,reach,type ExerciseModule} from './kit.ts';
import {etherChannels} from '../net/features.ts';
import type {Board} from '../board.ts';

const PORTS=['Cu23','Cu24'];
const memberProblem=(b:Board,s:string)=>{const n=net(b,s).ifaces??{};const bad=PORTS.filter(p=>n[p]?.channelGroup?.id!==1||n[p]?.channelGroup?.mode!=='active');return bad.length?`${s.toUpperCase()} Gi1/0/23–24 are not both in channel-group 1 mode active.`:'';};
const poTrunk=(b:Board,s:string)=>{const d=b.devices.find(x=>x.id===s);return PORTS.every(p=>d?.portProfiles?.[p]?.mode==='trunk')?'':`${s.toUpperCase()} Port-channel1 is not a trunk on both members.`;};
export const exercise:Exercise={
 id:'etherchannel-lacp',title:'EtherChannel with LACP',level:'Advanced',track:'Switching',minutes:15,
 summary:'Bundle two 1G links between SW1 and SW2 into one LACP port-channel so both carry traffic instead of STP blocking one.',
 concept:'EtherChannel bundles several links into one logical link so all of them carry traffic instead of spanning tree blocking extras.',
 objectives:['Configure channel-group N mode active (LACP)','Configure the logical Port-channel interface as a trunk','Read show etherchannel summary flags (SU, P)'],
 setup:()=>board([dev('sw1','switch','SW1',340,200,{net:{stp:{priority:4096}}}),dev('sw2','switch','SW2',820,200),
  host('pc1','PC1',260,460,'10.0.0.11'),host('pc2','PC2',900,460,'10.0.0.12')],
  [wire('l23','sw1','Cu23','sw2','Cu23','cat6-ethernet'),wire('l24','sw1','Cu24','sw2','Cu24','cat6-ethernet'),wire('h1','pc1','Cu1','sw1','Cu1','cat6-ethernet'),wire('h2','pc2','Cu1','sw2','Cu1','cat6-ethernet')]),
 tasks:[
  {id:'sw1',title:'Bundle SW1 GigabitEthernet1/0/23–24 into channel-group 1 mode active',why:'LACP (802.3ad) negotiates the bundle with the far end and removes members that are miscabled.',
   check:({board:b})=>problems([memberProblem(b,'sw1')]),hint:'interface range Gi1/0/23 - 24 → channel-group 1 mode active.',
   solution:[{device:'sw1',mode:'cli',lines:['configure terminal','interface range GigabitEthernet1/0/23 - 24','channel-group 1 mode active','end']}],focus:{device:'sw1',port:'Cu23'}},
  {id:'sw2',title:'Bundle SW2 GigabitEthernet1/0/23–24 into channel-group 1 mode active',
   check:({board:b})=>problems([memberProblem(b,'sw2')]),hint:'Same as SW1 (active/active or active/passive both work).',
   solution:[{device:'sw2',mode:'cli',lines:['configure terminal','interface range GigabitEthernet1/0/23 - 24','channel-group 1 mode active','end']}],focus:{device:'sw2',port:'Cu23'}},
  {id:'trunk',title:'Make interface Port-channel1 an 802.1Q trunk on both switches',why:'Configure the logical interface; members inherit it and must stay identical.',
   check:({board:b})=>problems([poTrunk(b,'sw1'),poTrunk(b,'sw2')]),hint:'interface port-channel 1 → switchport mode trunk.',
   solution:['sw1','sw2'].map(device=>({device,mode:'cli' as const,lines:['configure terminal','interface port-channel 1','switchport mode trunk','end']})),focus:{device:'sw1',port:'Cu23'}},
  {id:'verify',title:'Verify Po1 is up (SU) with both members bundled (P) and PC1 reaches PC2',
   check:({board:b})=>{const po=etherChannels(b,'sw1').find(x=>x.id===1);if(!po)return fail('SW1 has no Port-channel1.');const unb=po.members.filter(m=>m.state!=='P');return problems([!po.up&&'Po1 is down.',po.protocol!=='LACP'&&'Po1 is not running LACP.',unb.length>0&&`${unb.map(m=>m.name).join(', ')} not bundled (${unb.map(m=>m.state).join('/')}).`,!reach(b,'pc1','10.0.0.12')&&'PC1 cannot ping PC2.']);},
   hint:'show etherchannel summary — look for Po1(SU) and Gi1/0/23(P) Gi1/0/24(P).',
   solution:[{device:'sw1',mode:'cli',lines:['show etherchannel summary']},{device:'pc1',mode:'host',lines:['ping 10.0.0.12']}],focus:{device:'sw1',port:'Cu23'}},
 ],
 debrief:'Two links, one logical port: STP sees a single Po1, LACP keeps both members forwarding and hashes flows across them.',
};
export default {exercise} satisfies ExerciseModule;
