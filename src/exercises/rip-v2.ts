import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,hasRoute,reach,runCfg,type ExerciseModule} from './kit.ts';
/** requires: RIPv2 in the IOS CLI + engine (router rip / version 2 / network / no auto-summary; R routes) — v34 engine work. */
const P30='255.255.255.252',LAN='255.255.255.0';
export const exercise:Exercise={
 id:'rip-v2',title:'RIP version 2 between two routers',level:'Core',track:'Routing',minutes:12,
 summary:'Two branch routers each have a LAN. Share their networks with RIPv2 instead of static routes.',
 concept:'RIP routers advertise every network they know to their neighbours every 30 s; the hop count picks the path (16 = unreachable).',
 objectives:['Enable RIPv2 and advertise classful networks','Turn off auto-summary','Read R routes in the routing table'],
 setup:()=>board([dev('r1','router','R1',300,200,{net:{ifaces:{Cu1:{ip:'10.0.12.1',mask:P30},Cu2:{ip:'192.168.1.1',mask:LAN}}}}),dev('r2','router','R2',800,200,{net:{ifaces:{Cu1:{ip:'10.0.12.2',mask:P30},Cu2:{ip:'192.168.2.1',mask:LAN}}}}),
  host('pc1','PC1',260,440,'192.168.1.11',LAN,'192.168.1.1'),host('pc2','PC2',840,440,'192.168.2.11',LAN,'192.168.2.1')],
  [wire('w','r1','Cu1','r2','Cu1','cat6-ethernet'),wire('l1','pc1','Cu1','r1','Cu2','cat6-ethernet'),wire('l2','pc2','Cu1','r2','Cu2','cat6-ethernet')]),
 tasks:[
  {id:'r1',title:'On R1, run RIPv2 for 10.0.0.0 and 192.168.1.0 with no auto-summary',why:'Version 2 carries subnet masks; auto-summary would advertise 10.0.0.0/8 instead of the real /30.',
   check:({board:b})=>{const t=runCfg(b,'r1');return problems([!/^router rip/m.test(t)&&'R1 has no router rip.',!/^ version 2/m.test(t)&&'R1 is not running version 2.',!/^ network 10\.0\.0\.0/m.test(t)&&'R1 does not advertise 10.0.0.0.',!/^ network 192\.168\.1\.0/m.test(t)&&'R1 does not advertise 192.168.1.0.',!/^ no auto-summary/m.test(t)&&'Add no auto-summary.']);},
   hint:'router rip → version 2 → network 10.0.0.0 → network 192.168.1.0 → no auto-summary.',solution:[{device:'r1',mode:'cli',lines:['configure terminal','router rip','version 2','network 10.0.0.0','network 192.168.1.0','no auto-summary','end']}],focus:{device:'r1',port:'Cu1'}},
  {id:'r2',title:'On R2, run RIPv2 for 10.0.0.0 and 192.168.2.0 with no auto-summary',
   check:({board:b})=>hasRoute(b,'r1','192.168.2.0',['R']).length?pass():fail('R1 has not learned 192.168.2.0/24 by RIP yet.'),
   hint:'Same as R1 with its own LAN.',solution:[{device:'r2',mode:'cli',lines:['configure terminal','router rip','version 2','network 10.0.0.0','network 192.168.2.0','no auto-summary','end']}],focus:{device:'r2',port:'Cu1'}},
  {id:'verify',title:'Ping PC2 (192.168.2.11) from PC1',check:({board:b})=>reach(b,'pc1','192.168.2.11')?pass():fail('PC1 cannot reach PC2 yet.'),hint:'show ip route rip on both routers.',
   solution:[{device:'pc1',mode:'host',lines:['ping 192.168.2.11']}],focus:{device:'pc1'}},
 ],
 debrief:'Each router now learns the other LAN as an R route (AD 120, 1 hop). RIP is simple but slow to converge — fine for tiny networks only.',
};
export default {exercise} satisfies ExerciseModule;
