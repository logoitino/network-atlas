import type {Exercise} from './types.ts';
import type {Board} from '../board.ts';
import {problems,pass,fail,patch,reach,net,type ExerciseModule} from './kit.ts';
import {planScenario} from '../planner/index.ts';

/* v39: the owner's reference campus (planner scenario `dual-isp-campus`): two providers, R1/R2 NAT edge, D-SW1/D-SW2
   with HSRP and an LACP EtherChannel, dual-homed access. Three things are broken in setup — the learner fixes HSRP,
   the EtherChannel and the backup default route, then proves the design survives losing R1. */
const VL=[10,20,30,40];
function broken():Board{
 let b=planScenario('dual-isp-campus').board;
 // deterministic ids (the planner mints random cable ids and timestamps) and a layout inside the exercise canvas
 const xs=b.devices.map(d=>d.x),ys=b.devices.map(d=>d.y),[x0,x1,y0,y1]=[Math.min(...xs),Math.max(...xs),Math.min(...ys),Math.max(...ys)];
 const sx=(x:number)=>Math.round(80+(x-x0)*(1020/Math.max(1,x1-x0))),sy=(y:number)=>Math.round(80+(y-y0)*(480/Math.max(1,y1-y0)));
 b={...b,devices:b.devices.map(d=>({...d,x:sx(d.x),y:sy(d.y)})),cables:b.cables.map(({createdAt:_c,...c},i)=>({...c,id:`c${i+1}`})),
  ...(b.serviceCables?{serviceCables:b.serviceCables.map(({createdAt:_c,...c},i)=>({...c,id:`s${i+1}`}))}:{})} as Board;
 // D-SW1 lost its HSRP priority/preempt (both switches at 100, nobody preempts)
 b=patch(b,'d-sw1',d=>{for(const v of VL){const s=d.net?.svis?.[String(v)];const g=s?.standby?.[String(v)];if(g){g.priority=100;g.preempt=false;}}return d;});
 // D-SW2 Gi1/0/4 fell out of Port-channel1
 b=patch(b,'d-sw2',d=>{const i=d.net?.ifaces?.Cu4;if(i)delete i.channelGroup;return d;});
 // D-SW1 has only its primary default route
 b=patch(b,'d-sw1',d=>{if(d.net?.routes)d.net.routes=d.net.routes.filter(r=>!(r.prefix==='0.0.0.0'&&r.nextHop==='10.1.4.1'));return d;});
 return b;
}
const off=(b:Board,id:string):Board=>({...b,devices:b.devices.map(d=>d.id===id?{...d,power:false}:d)});
export const exercise:Exercise={
 id:'dual-isp-campus',title:'Dual-ISP campus: HSRP, EtherChannel and a backup default',level:'Advanced',track:'Routing',minutes:25,
 summary:'The reference campus — two providers, two NAT routers, an HSRP distribution pair joined by an EtherChannel, four dual-homed access switches — has three faults. Fix them and prove the campus survives losing R1.',
 concept:'Redundancy only works when every layer agrees: one HSRP router must be active (priority + preempt), both EtherChannel members must bundle, and each distribution switch needs a second way out.',
 objectives:['Make one switch the HSRP active gateway with priority and preempt','Bundle both links of an LACP EtherChannel','Add a floating default route (administrative distance)','Prove failover by taking a router away'],
 setup:broken,
 tasks:[
  {id:'hsrp',title:'On D-SW1, make HSRP groups 10–40 active: priority 110 and preempt',why:'With equal priorities and no preempt the gateway stays wherever it landed; 110 + preempt keeps D-SW1 active and takes the role back after a reboot.',
   check:({board:b})=>{const s=net(b,'d-sw1').svis??{};return problems(VL.map(v=>{const g=s[String(v)]?.standby?.[String(v)];return !g?`VLAN ${v}: no HSRP group ${v} on D-SW1.`:(g.priority??100)<=100?`VLAN ${v}: D-SW1 priority is ${g.priority??100} — the task asks for 110.`:!g.preempt?`VLAN ${v}: preempt is off.`:'';}));},
   hint:'interface Vlan10 → standby 10 priority 110 → standby 10 preempt; repeat for 20, 30 and 40.',
   solution:[{device:'d-sw1',mode:'cli',lines:['configure terminal',...VL.flatMap(v=>[`interface Vlan${v}`,`standby ${v} priority 110`,`standby ${v} preempt`]),'end']}],focus:{device:'d-sw1',open:'cli'}},
  {id:'etherchannel',title:'Put D-SW2 GigabitEthernet1/0/4 back into Port-channel1 (LACP active)',why:'A bundle with one member is a single point of failure, and the stray port is blocked by spanning tree instead of carrying traffic.',
   check:({board:b})=>{const i=net(b,'d-sw2').ifaces??{};return problems(['Cu3','Cu4'].map(p=>{const cg=i[p]?.channelGroup;return !cg?`D-SW2 GigabitEthernet1/0/${p.slice(2)} is not in a channel group.`:cg.id!==1?`D-SW2 GigabitEthernet1/0/${p.slice(2)} is in channel group ${cg.id}, not 1.`:cg.mode!=='active'&&cg.mode!=='passive'?`D-SW2 GigabitEthernet1/0/${p.slice(2)} uses mode ${cg.mode} — LACP needs active (or passive).`:'';}));},
   hint:'interface GigabitEthernet1/0/4 → channel-group 1 mode active; check with show etherchannel summary (Po1 SU, both ports P).',
   solution:[{device:'d-sw2',mode:'cli',lines:['configure terminal','interface GigabitEthernet1/0/4','channel-group 1 mode active','end','show etherchannel summary']}],focus:{device:'d-sw2',port:'Cu4',open:'cli'}},
  {id:'backup',title:'On D-SW1, add a backup default route via R2 (10.1.4.1) with administrative distance 10',why:'A floating static route stays out of the table until the primary (via R1, distance 1) disappears.',
   check:({board:b})=>{const r=(net(b,'d-sw1').routes??[]).find(x=>x.prefix==='0.0.0.0'&&x.nextHop==='10.1.4.1');return !r?fail('D-SW1 has no default route via 10.1.4.1.'):(r.ad??1)<=1?fail(`The route via 10.1.4.1 has distance ${r.ad??1}: it would load-share with R1 instead of waiting — use 10.`):pass(`Backup default via R2, distance ${r.ad}.`);},
   hint:'ip route 0.0.0.0 0.0.0.0 10.1.4.1 10',
   solution:[{device:'d-sw1',mode:'cli',lines:['configure terminal','ip route 0.0.0.0 0.0.0.0 10.1.4.1 10','end']}],focus:{device:'d-sw1',port:'Cu2',open:'cli'}},
  {id:'drill',title:'Drill: power off R1 — PC1 must still reach 8.8.8.8',why:'The test that matters: with a router gone, HSRP keeps the gateway and the backup default sends traffic to R2, which NATs it out its own circuit.',
   check:({board:b})=>reach(off(b,'r1'),'pc1','8.8.8.8')?pass('With R1 off, PC1 still reaches 8.8.8.8 through D-SW1 → R2.'):fail('With R1 off, PC1 cannot reach 8.8.8.8 — check the backup default on D-SW1 and the HSRP gateway.'),
   hint:'Start ping -t 8.8.8.8 on PC1, power R1 off (select it → Physical → power), watch replies resume, power it back on.',
   solution:[{device:'pc1',mode:'host',lines:['ping 8.8.8.8']}],focus:{device:'r1'}},
 ],
 debrief:'One gateway address (.1) per VLAN, two switches behind it; two links behaving as one; two ways out. Each router also NATs per circuit (a route-map per outside interface), so losing one provider on a router keeps working too — try pulling R1\'s ISP-1 cable.',
};
export default {exercise} satisfies ExerciseModule;
