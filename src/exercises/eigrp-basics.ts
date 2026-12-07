import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,hasRoute,reach,runCfg,type ExerciseModule} from './kit.ts';
/** requires: EIGRP in the IOS CLI + engine (router eigrp AS / network wildcard / D routes, neighbors) — v34 engine work. */
const P30='255.255.255.252',LAN='255.255.255.0';
export const exercise:Exercise={
 id:'eigrp-basics',title:'EIGRP between two routers',level:'Core',track:'Routing',minutes:12,
 summary:'Run EIGRP AS 100 between R1 and R2 so both LANs are learned dynamically.',
 concept:'EIGRP neighbours must share the same autonomous-system number; they exchange routes once and then only changes, choosing paths by bandwidth and delay.',
 objectives:['Enable EIGRP with a matching AS number','Advertise exact networks with wildcard masks','Verify neighbours and D routes'],
 setup:()=>board([dev('r1','router','R1',300,200,{net:{ifaces:{Cu1:{ip:'10.0.12.1',mask:P30},Cu2:{ip:'192.168.1.1',mask:LAN}}}}),dev('r2','router','R2',800,200,{net:{ifaces:{Cu1:{ip:'10.0.12.2',mask:P30},Cu2:{ip:'192.168.2.1',mask:LAN}}}}),
  host('pc1','PC1',260,440,'192.168.1.11',LAN,'192.168.1.1'),host('pc2','PC2',840,440,'192.168.2.11',LAN,'192.168.2.1')],
  [wire('w','r1','Cu1','r2','Cu1','cat6-ethernet'),wire('l1','pc1','Cu1','r1','Cu2','cat6-ethernet'),wire('l2','pc2','Cu1','r2','Cu2','cat6-ethernet')]),
 tasks:[
  {id:'r1',title:'On R1, run EIGRP 100 for 10.0.12.0/30 and 192.168.1.0/24',why:'Wildcard masks advertise exactly these networks, nothing more.',
   check:({board:b})=>{const t=runCfg(b,'r1');return problems([!/^router eigrp 100/m.test(t)&&'R1 has no router eigrp 100.',!/^ network 10\.0\.12\.0 0\.0\.0\.3/m.test(t)&&'Advertise 10.0.12.0 0.0.0.3.',!/^ network 192\.168\.1\.0 0\.0\.0\.255/m.test(t)&&'Advertise 192.168.1.0 0.0.0.255.']);},
   hint:'router eigrp 100 → network 10.0.12.0 0.0.0.3 → network 192.168.1.0 0.0.0.255.',solution:[{device:'r1',mode:'cli',lines:['configure terminal','router eigrp 100','network 10.0.12.0 0.0.0.3','network 192.168.1.0 0.0.0.255','end']}],focus:{device:'r1',port:'Cu1'}},
  {id:'r2',title:'On R2, run EIGRP 100 for 10.0.12.0/30 and 192.168.2.0/24',why:'The AS number must match or the routers never become neighbours.',
   check:({board:b})=>hasRoute(b,'r1','192.168.2.0',['D']).length?pass():fail('R1 has no D route to 192.168.2.0/24 yet — check the AS numbers match.'),
   hint:'Same AS (100) on both routers.',solution:[{device:'r2',mode:'cli',lines:['configure terminal','router eigrp 100','network 10.0.12.0 0.0.0.3','network 192.168.2.0 0.0.0.255','end','show ip eigrp neighbors']}],focus:{device:'r2',port:'Cu1'}},
  {id:'verify',title:'Ping PC2 (192.168.2.11) from PC1',check:({board:b})=>reach(b,'pc1','192.168.2.11')?pass():fail('PC1 cannot reach PC2 yet.'),hint:'show ip route eigrp.',
   solution:[{device:'pc1',mode:'host',lines:['ping 192.168.2.11']}],focus:{device:'pc1'}},
 ],
 debrief:'EIGRP neighbours formed on AS 100 and each router learned the far LAN as a D route (AD 90).',
};
export default {exercise} satisfies ExerciseModule;
