import type {Exercise} from './types.ts';
import {board,dev,wire,pass,fail,problems,net,cableOn,linkProblem,hasRoute,plug,type ExerciseModule,type UiSolver} from './kit.ts';
import {simulateTraffic,type Flow} from '../net/traffic.ts';
import type {Board} from '../board.ts';

const LAN='255.255.255.0',P30='255.255.255.252';
/** Two calls between sites plus a UDP replication job that floods the 1G WAN. */
export const FLOWS:Flow[]=[
 {id:'call-1',src:'ph1',dst:'ph2',proto:'udp',dport:16384,rateMbps:0.1,app:'voice',dscp:46,label:'PH1 → PH2 call'},
 {id:'call-2',src:'ph2',dst:'ph1',proto:'udp',dport:16386,rateMbps:0.1,app:'voice',dscp:46,label:'PH2 → PH1 call'},
 {id:'backup',src:'bk1',dst:'bk2',proto:'udp',dport:7000,rateMbps:1500,app:'backup',label:'BK1 replication'},
];
const voiceWarnings=(b:Board)=>simulateTraffic(b,FLOWS).warnings.filter(w=>/voice|call|PH\d/i.test(w));
const phone=(id:string,name:string,x:number,y:number,ip:string,gw:string)=>dev(id,'phone',name,x,y,{modelKey:'cp-8841',net:{host:{mode:'static',ip,mask:LAN,gateway:gw}}});
const srv=(id:string,name:string,x:number,y:number,ip:string,gw:string)=>dev(id,'server',name,x,y,{net:{host:{mode:'static',ip,mask:LAN,gateway:gw}}});
export const exercise:Exercise={
 id:'traffic-voice',title:'Voice quality behind a saturated WAN',level:'Advanced',track:'Traffic',minutes:20,
 summary:'Calls between the branch and HQ break up whenever the nightly replication runs. Both share a 1 Gb/s WAN link between R1 and R2. Build a 10G path and move the routes onto it.',
 concept:'Voice needs little bandwidth but very low loss and jitter, so it suffers first when a link is saturated by bulk traffic.',
 objectives:['Correlate voice loss/jitter with a congested link','Add a parallel 10G routed link','Change static routes and verify voice is clean'],
 setup:()=>board([
  dev('r1','router','R1',360,200,{net:{ifaces:{Cu1:{ip:'10.0.0.1',mask:P30},Fo2:{ip:'192.168.10.1',mask:LAN}},routes:[{prefix:'192.168.20.0',mask:LAN,nextHop:'10.0.0.2'}]}}),
  dev('r2','router','R2',800,200,{net:{ifaces:{Cu1:{ip:'10.0.0.2',mask:P30},Fo2:{ip:'192.168.20.1',mask:LAN}},routes:[{prefix:'192.168.10.0',mask:LAN,nextHop:'10.0.0.1'}]}}),
  dev('sw1','switch','SW1',260,380),dev('sw2','switch','SW2',900,380),
  phone('ph1','PH1',140,540,'192.168.10.21','192.168.10.1'),srv('bk1','BK1',380,540,'192.168.10.50','192.168.10.1'),
  phone('ph2','PH2',1000,540,'192.168.20.21','192.168.20.1'),srv('bk2','BK2',780,540,'192.168.20.50','192.168.20.1'),
 ],[wire('wan','r1','Cu1','r2','Cu1','cat6-ethernet'),wire('l1','sw1','Fo1','r1','Fo2','om4-lc-lc'),wire('l2','sw2','Fo1','r2','Fo2','om4-lc-lc'),
  wire('p1','ph1','Cu1','sw1','Cu1','cat6-ethernet'),wire('b1','bk1','Fo1','sw1','Fo2','om4-lc-lc'),wire('p2','ph2','Cu1','sw2','Cu1','cat6-ethernet'),wire('b2','bk2','Fo1','sw2','Fo2','om4-lc-lc')]),
 tasks:[
  {id:'cable',title:'Cable a 10G WAN: R1 TenGigabitEthernet0/0/4 → R2 TenGigabitEthernet0/0/4 over OM4',
   check:({board:b})=>{const c=cableOn(b,'r1','Fo1');if(!c)return fail('R1 Te0/0/4 has no cable.');const o=c.a.device==='r1'?c.b:c.a;if(o.device!=='r2'||o.port!=='Fo1')return fail('R1 TenGi0/0/4 must go to R2 TenGi0/0/4.');const l=linkProblem(b,'r1','Fo1');return l?fail(l):pass();},
   hint:'OM4 multimode duplex; SR optics are seated automatically.',solution:[{device:'r1',mode:'ui',lines:['Pick OM4 multimode duplex','Connect R1 Te0/0/4 → R2 Te0/0/4']}],focus:{device:'r1',port:'Fo1'},ghost:{a:{device:'r1',port:'Fo1'},b:{device:'r2',port:'Fo1'},type:'om4-lc-lc'}},
  {id:'address',title:'Address the new link: R1 10.0.0.5/30, R2 10.0.0.6/30',
   check:({board:b})=>problems([net(b,'r1').ifaces?.Fo1?.ip!=='10.0.0.5'&&'R1 Te0/0/4 needs 10.0.0.5 255.255.255.252.',net(b,'r2').ifaces?.Fo1?.ip!=='10.0.0.6'&&'R2 Te0/0/4 needs 10.0.0.6 255.255.255.252.',!hasRoute(b,'r1','10.0.0.4','C').length&&'R1 has no connected route for 10.0.0.4/30 yet.']),
   hint:'interface TenGigabitEthernet0/0/4 → ip address … → no shutdown on both routers.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','interface TenGigabitEthernet0/0/4','ip address 10.0.0.5 255.255.255.252','no shutdown','end']},{device:'r2',mode:'cli',lines:['configure terminal','interface TenGigabitEthernet0/0/4','ip address 10.0.0.6 255.255.255.252','no shutdown','end']}],focus:{device:'r1',port:'Fo1'}},
  {id:'reroute',title:'Point both sites\' static routes at the 10G link',why:'Static routes do not move by themselves; replace the next hop on both routers so traffic is symmetric.',
   check:({board:b})=>problems([!hasRoute(b,'r1','192.168.20.0','S').some(r=>r.nextHop==='10.0.0.6')&&'R1 still routes 192.168.20.0/24 via the 1G link.',hasRoute(b,'r1','192.168.20.0','S').some(r=>r.nextHop==='10.0.0.2')&&'Remove R1\'s old route via 10.0.0.2.',!hasRoute(b,'r2','192.168.10.0','S').some(r=>r.nextHop==='10.0.0.5')&&'R2 still routes 192.168.10.0/24 via the 1G link.',hasRoute(b,'r2','192.168.10.0','S').some(r=>r.nextHop==='10.0.0.1')&&'Remove R2\'s old route via 10.0.0.1.']),
   hint:'no ip route … 10.0.0.2, then ip route 192.168.20.0 255.255.255.0 10.0.0.6 (and the mirror on R2).',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','no ip route 192.168.20.0 255.255.255.0 10.0.0.2','ip route 192.168.20.0 255.255.255.0 10.0.0.6','end']},{device:'r2',mode:'cli',lines:['configure terminal','no ip route 192.168.10.0 255.255.255.0 10.0.0.1','ip route 192.168.10.0 255.255.255.0 10.0.0.5','end']}],focus:{device:'r2',port:'Fo1'}},
  {id:'verify',title:'Verify the traffic simulation shows no voice warnings',check:({board:b})=>{const w=voiceWarnings(b);return w.length?fail(w.join(' ')):pass();},
   hint:'Tools → Traffic generator: replication now uses ~15% of the 10G link.',solution:[{device:'ph1',mode:'ui',lines:['Tools → Traffic generator → run the exercise flows: no warning mentions the calls']}],focus:{device:'ph1'}},
 ],
 debrief:'Voice needs low loss and jitter more than bandwidth. Separate or upgrade the path (or add QoS) so bulk transfers cannot starve it.',
};
export const ui:Record<string,UiSolver>={cable:b=>plug(b,'r1','Fo1','r2','Fo1','om4-lc-lc')};
export default {exercise,ui} satisfies ExerciseModule;
