import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,hasRoute,reach,type ExerciseModule} from './kit.ts';
import type {Board} from '../board.ts';

const P30='255.255.255.252',LAN='255.255.255.0';
const via=(b:Board,r:string,prefix:string,nh:string)=>hasRoute(b,r,prefix,['S','S*']).some(x=>x.nextHop===nh);
export const exercise:Exercise={
 id:'static-routes',title:'Static and default routes across three routers',level:'Core',track:'Routing',minutes:20,
 summary:'Branch R1 and data-center R3 hang off core R2. Write the minimum static routing so the two LANs reach each other — defaults at the edges, specific routes in the core.',
 concept:'Routers only know networks they are attached to; static and default routes tell them where everything else is — in both directions.',
 objectives:['Read a routing table (C, L, S, S*)','Configure next-hop static routes and a default route','Trace the path hop by hop'],
 setup:()=>board([
  dev('r1','router','R1',260,220,{net:{ifaces:{Cu1:{ip:'10.0.12.1',mask:P30},Cu2:{ip:'192.168.1.1',mask:LAN}}}}),
  dev('r2','router','R2',580,140,{net:{ifaces:{Cu1:{ip:'10.0.12.2',mask:P30},Cu2:{ip:'10.0.23.1',mask:P30}}}}),
  dev('r3','router','R3',900,220,{net:{ifaces:{Cu1:{ip:'10.0.23.2',mask:P30},Cu2:{ip:'192.168.3.1',mask:LAN}}}}),
  host('pc1','PC1',200,470,'192.168.1.11',LAN,'192.168.1.1'),dev('srv1','server','SRV1',960,470,{net:{host:{mode:'static',ip:'192.168.3.10',mask:LAN,gateway:'192.168.3.1'}}}),
 ],[wire('w12','r1','Cu1','r2','Cu1','cat6-ethernet'),wire('w23','r2','Cu2','r3','Cu1','cat6-ethernet'),wire('l1','pc1','Cu1','r1','Cu2','cat6-ethernet'),wire('l3','srv1','Cu2','r3','Cu2','cat6-ethernet')]),
 tasks:[
  {id:'r1default',title:'On R1, add a default route to R2 (10.0.12.2)',why:'A stub branch has one way out; a default route is simpler than listing every remote network.',
   check:({board:b})=>via(b,'r1','0.0.0.0','10.0.12.2')?pass():fail('R1 has no 0.0.0.0/0 via 10.0.12.2.'),hint:'ip route 0.0.0.0 0.0.0.0 10.0.12.2.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','ip route 0.0.0.0 0.0.0.0 10.0.12.2','end']}],focus:{device:'r1',port:'Cu1'}},
  {id:'r2routes',title:'On R2, add routes to 192.168.1.0/24 via R1 and 192.168.3.0/24 via R3',why:'The core must know every LAN explicitly — a default here would bounce packets back and forth.',
   check:({board:b})=>problems([!via(b,'r2','192.168.1.0','10.0.12.1')&&'R2 has no route to 192.168.1.0/24 via 10.0.12.1.',!via(b,'r2','192.168.3.0','10.0.23.2')&&'R2 has no route to 192.168.3.0/24 via 10.0.23.2.']),
   hint:'ip route 192.168.1.0 255.255.255.0 10.0.12.1 and ip route 192.168.3.0 255.255.255.0 10.0.23.2.',
   solution:[{device:'r2',mode:'cli',lines:['configure terminal','ip route 192.168.1.0 255.255.255.0 10.0.12.1','ip route 192.168.3.0 255.255.255.0 10.0.23.2','end']}],focus:{device:'r2',port:'Cu1'}},
  {id:'r3default',title:'On R3, add a default route to R2 (10.0.23.1)',
   check:({board:b})=>via(b,'r3','0.0.0.0','10.0.23.1')?pass():fail('R3 has no 0.0.0.0/0 via 10.0.23.1.'),hint:'ip route 0.0.0.0 0.0.0.0 10.0.23.1.',
   solution:[{device:'r3',mode:'cli',lines:['configure terminal','ip route 0.0.0.0 0.0.0.0 10.0.23.1','end']}],focus:{device:'r3',port:'Cu1'}},
  {id:'verify',title:'Ping and trace SRV1 (192.168.3.10) from PC1',why:'Every router on the path — and on the way back — needs a route; tracert shows each hop.',
   check:({board:b})=>reach(b,'pc1','192.168.3.10')?pass():fail('PC1 cannot reach SRV1 yet.'),hint:'If it fails, check the return path from R3.',
   solution:[{device:'pc1',mode:'host',lines:['ping 192.168.3.10','tracert 192.168.3.10']}],focus:{device:'pc1',port:'Cu1'}},
 ],
 debrief:'Defaults at the stubs, specifics in the core. Next, let OSPF build these tables for you.',
};
export default {exercise} satisfies ExerciseModule;
