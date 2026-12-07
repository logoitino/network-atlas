import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,runCfg,cliOut,type ExerciseModule} from './kit.ts';
/** requires: interface tracking (track N interface … line-protocol) and standby track decrement in the IOS CLI + engine — v34 engine work. */
const LAN='255.255.255.0',P30='255.255.255.252';
export const exercise:Exercise={
 id:'hsrp-tracking',title:'HSRP with uplink tracking',level:'Advanced',track:'Routing',minutes:15,
 summary:'R1 is the active HSRP gateway for VLAN 10 (10.0.10.1). If its WAN uplink fails it should hand the gateway to R2 automatically.',
 concept:'Tracking lowers a router\'s HSRP priority when an uplink goes down, so the standby router (with preempt) takes over the virtual gateway.',
 objectives:['Track an interface\'s line protocol','Decrement HSRP priority on failure','Verify failover with show standby brief'],
 setup:()=>board([
  dev('r1','router','R1',360,200,{net:{ifaces:{Cu1:{ip:'10.0.10.2',mask:LAN,standby:[{group:1,ip:'10.0.10.1',priority:110,preempt:true}]},Cu2:{ip:'10.0.1.1',mask:P30}}} as never}),
  dev('r2','router','R2',760,200,{net:{ifaces:{Cu1:{ip:'10.0.10.3',mask:LAN,standby:[{group:1,ip:'10.0.10.1',priority:100,preempt:true}]},Cu2:{ip:'10.0.2.1',mask:P30}}} as never}),
  dev('sw1','switch','SW1',560,360),host('pc1','PC1',560,520,'10.0.10.11',LAN,'10.0.10.1'),dev('isp','router','ISP',560,60)],
  [wire('a','r1','Cu1','sw1','Cu1','cat6-ethernet'),wire('b','r2','Cu1','sw1','Cu2','cat6-ethernet'),wire('p','pc1','Cu1','sw1','Cu3','cat6-ethernet'),wire('w1','r1','Cu2','isp','Cu1','cat6-ethernet'),wire('w2','r2','Cu2','isp','Cu2','cat6-ethernet')]),
 tasks:[
  {id:'track',title:'On R1, track GigabitEthernet0/0/1 and decrement HSRP group 1 by 20 when it goes down',why:'110 − 20 = 90 < R2\'s 100, so R2 preempts.',
   check:({board:b})=>{const t=runCfg(b,'r1');return problems([!/^track 1 interface GigabitEthernet0\/0\/1 line-protocol/m.test(t)&&'No track 1 on GigabitEthernet0/0/1.',!/standby 1 track 1 decrement 20/.test(t)&&'HSRP group 1 does not use track 1 (decrement 20).']);},
   hint:'track 1 interface GigabitEthernet0/0/1 line-protocol; interface GigabitEthernet0/0/0 → standby 1 track 1 decrement 20.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','track 1 interface GigabitEthernet0/0/1 line-protocol','interface GigabitEthernet0/0/0','standby 1 track 1 decrement 20','end']}],focus:{device:'r1',port:'Cu1'}},
  {id:'failover',title:'Shut R1 GigabitEthernet0/0/1 and confirm R2 becomes active',why:'This is exactly what happens when the uplink fails for real.',
   check:({board:b})=>/Gi0\/0\/0\s+1\s+\d+\s+P?\s*Active/.test(cliOut(b,'r2','show standby brief'))?pass():fail('R2 is not the active HSRP router yet.'),hint:'interface GigabitEthernet0/0/1 → shutdown on R1; show standby brief on R2.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','interface GigabitEthernet0/0/1','shutdown','end']},{device:'r2',mode:'cli',lines:['show standby brief']}],focus:{device:'r2',port:'Cu1'}},
 ],
 debrief:'PC1 kept the same gateway (10.0.10.1) — only the router behind it changed.',
};
export default {exercise} satisfies ExerciseModule;
