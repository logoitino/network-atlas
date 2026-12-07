import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,runCfg,type ExerciseModule} from './kit.ts';
import {createNetRuntime} from '../net/engine.ts';
import {runLiveCli,initialCli} from '../manage.ts';
import type {Board} from '../board.ts';
/** Type lines at a device (privileged) — the HSRP groups are built through the real CLI so the stored shape is the engine's. */
const cfg=(b:Board,id:string,lines:string[])=>{let s=initialCli;for(const l of ['configure terminal',...lines,'end']){const r=runLiveCli(b,id,s,l);b=r.board;s=r.session;}return b;};
const LAN='255.255.255.0',P30='255.255.255.252';
export const exercise:Exercise={
 id:'hsrp-tracking',title:'HSRP with uplink tracking',level:'Advanced',track:'Routing',minutes:15,
 summary:'R1 is the active HSRP gateway for VLAN 10 (10.0.10.1). If its WAN uplink fails it should hand the gateway to R2 automatically.',
 concept:'Tracking lowers a router\'s HSRP priority when an uplink goes down, so the standby router (with preempt) takes over the virtual gateway.',
 objectives:['Track an interface\'s line protocol','Decrement HSRP priority on failure','Verify failover with show standby brief'],
 setup:()=>{let b=board([
  dev('r1','router','R1',360,200,{net:{ifaces:{Cu1:{ip:'10.0.10.2',mask:LAN},Cu2:{ip:'10.0.1.1',mask:P30}}}}),
  dev('r2','router','R2',760,200,{net:{ifaces:{Cu1:{ip:'10.0.10.3',mask:LAN},Cu2:{ip:'10.0.2.1',mask:P30}}}}),
  dev('sw1','switch','SW1',560,360),host('pc1','PC1',560,520,'10.0.10.11',LAN,'10.0.10.1'),dev('isp','router','ISP',560,80)],
  [wire('a','r1','Cu1','sw1','Cu1','cat6-ethernet'),wire('b','r2','Cu1','sw1','Cu2','cat6-ethernet'),wire('p','pc1','Cu1','sw1','Cu3','cat6-ethernet'),wire('w1','r1','Cu2','isp','Cu1','cat6-ethernet'),wire('w2','r2','Cu2','isp','Cu2','cat6-ethernet')]);
  b=cfg(b,'r1',['interface GigabitEthernet0/0/0','standby 1 ip 10.0.10.1','standby 1 priority 110','standby 1 preempt']);
  return cfg(b,'r2',['interface GigabitEthernet0/0/0','standby 1 ip 10.0.10.1','standby 1 preempt']);},
 tasks:[
  {id:'track',title:'On R1, track GigabitEthernet0/0/1 and decrement HSRP group 1 by 20 when it goes down',why:'110 − 20 = 90 < R2\'s 100, so R2 preempts.',
   check:({board:b})=>{const t=runCfg(b,'r1');return problems([!/^track 1 interface GigabitEthernet0\/0\/1 line-protocol/m.test(t)&&'No track 1 on GigabitEthernet0/0/1.',!/standby 1 track 1 decrement 20/.test(t)&&'HSRP group 1 does not use track 1 (decrement 20).']);},
   hint:'track 1 interface GigabitEthernet0/0/1 line-protocol; interface GigabitEthernet0/0/0 → standby 1 track 1 decrement 20.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','track 1 interface GigabitEthernet0/0/1 line-protocol','interface GigabitEthernet0/0/0','standby 1 track 1 decrement 20','end']}],focus:{device:'r1',port:'Cu1'}},
  {id:'failover',title:'Shut R1 GigabitEthernet0/0/1 and confirm R2 becomes active',why:'This is exactly what happens when the uplink fails for real.',
   check:({board:b})=>{const r=createNetRuntime().ping(b,'pc1','10.0.10.1',{count:3});const owner=[...r.events].reverse().find(e=>e.kind==='ICMP'&&e.device!=='pc1'&&e.device!=='sw1')?.device;return r.ok&&owner==='r2'?pass('R2 now answers for 10.0.10.1'):fail(owner==='r1'?'R1 still owns the virtual gateway 10.0.10.1 — is its uplink down and the track decrement 20?':'PC1 cannot reach its gateway 10.0.10.1.');},hint:'interface GigabitEthernet0/0/1 → shutdown on R1; show standby brief on R2.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','interface GigabitEthernet0/0/1','shutdown','end']},{device:'r2',mode:'cli',lines:['show standby brief']}],focus:{device:'r2',port:'Cu1'}},
 ],
 debrief:'PC1 kept the same gateway (10.0.10.1) — only the router behind it changed.',
};
export default {exercise} satisfies ExerciseModule;
