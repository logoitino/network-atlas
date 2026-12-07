import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,runCfg,type ExerciseModule} from './kit.ts';
/** requires: MQC QoS in the IOS CLI (class-map / policy-map / priority / service-policy) rendered in running-config — v34 engine work. */
const LAN='255.255.255.0',P30='255.255.255.252';
export const exercise:Exercise={
 id:'qos-voice',title:'QoS: give voice priority on the WAN',level:'Advanced',track:'Traffic',minutes:12,
 summary:'Calls break up when backups run over R1\'s 100 Mb/s WAN. Classify voice (DSCP EF) and give it a priority queue outbound.',
 concept:'QoS cannot add bandwidth; it decides who goes first when a link is full. Voice gets a strict-priority queue, everything else shares the rest fairly.',
 objectives:['Classify traffic with a class-map (DSCP EF)','Give it a priority queue in a policy-map','Apply the policy outbound on the WAN'],
 setup:()=>board([dev('r1','router','R1',360,200,{net:{ifaces:{Cu1:{ip:'10.0.10.1',mask:LAN},Cu2:{ip:'10.0.12.1',mask:P30}}}}),dev('r2','router','R2',760,200,{net:{ifaces:{Cu2:{ip:'10.0.12.2',mask:P30}}}}),host('ph1','PH1',300,420,'10.0.10.21',LAN,'10.0.10.1')],
  [wire('w','r1','Cu2','r2','Cu2','cat6-ethernet'),wire('p','ph1','Cu1','r1','Cu1','cat6-ethernet')]),
 tasks:[
  {id:'classify',title:'Create class-map VOICE matching DSCP EF',why:'IP phones mark voice EF (46); the router only has to read the mark.',
   check:({board:b})=>/class-map match-(any|all) VOICE[^!]*match dscp ef/.test(runCfg(b,'r1'))?pass():fail('No class-map VOICE matching dscp ef.'),hint:'class-map match-any VOICE → match dscp ef.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','class-map match-any VOICE','match dscp ef','end']}],focus:{device:'r1'}},
  {id:'policy',title:'Policy WAN-OUT: priority 20 percent for VOICE, fair-queue for the rest; apply it outbound on GigabitEthernet0/0/1',why:'The priority queue is policed to 20 % so voice cannot starve other traffic.',
   check:({board:b})=>{const t=runCfg(b,'r1');return problems([!/policy-map WAN-OUT[^!]*class VOICE[^!]*priority percent 20/.test(t)&&'WAN-OUT does not give VOICE priority percent 20.',!/interface GigabitEthernet0\/0\/1[^!]*service-policy output WAN-OUT/.test(t)&&'WAN-OUT is not applied outbound on GigabitEthernet0/0/1.']);},
   hint:'policy-map WAN-OUT → class VOICE → priority percent 20 → class class-default → fair-queue; interface GigabitEthernet0/0/1 → service-policy output WAN-OUT.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','policy-map WAN-OUT','class VOICE','priority percent 20','exit','class class-default','fair-queue','exit','exit','interface GigabitEthernet0/0/1','service-policy output WAN-OUT','end','show policy-map interface GigabitEthernet0/0/1']}],focus:{device:'r1',port:'Cu2'}},
 ],
 debrief:'Voice now leaves R1 first whenever the WAN is congested; check the class counters with show policy-map interface.',
};
export default {exercise} satisfies ExerciseModule;
