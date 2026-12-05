import type {Exercise,ExerciseTask} from './types.ts';
import {board,dev,wire,pass,fail,problems,net,hasRoute,type ExerciseModule} from './kit.ts';
import {ospfNeighborsFor} from '../net/engine.ts';
import type {Board} from '../board.ts';

const P30='255.255.255.252';
const R=[{id:'r1',n:1,a:'10.0.0.1',b:'10.0.0.10',x:300,y:160},{id:'r2',n:2,a:'10.0.0.2',b:'10.0.0.5',x:860,y:160},{id:'r3',n:3,a:'10.0.0.6',b:'10.0.0.9',x:580,y:460}];
function ospfProblem(b:Board,id:string,n:number):string{
 const c=net(b,id),o=c.ospf,lo=c.loopbacks?.['0'],name=id.toUpperCase(),rid=`${n}.${n}.${n}.${n}`;
 const covers=(ip:string)=>(o?.networks??[]).some(x=>x.area===0&&ipIn(ip,x.net,x.wildcard));
 return [!lo||lo.ip!==rid?`${name} needs interface Loopback0 ${rid}/32.`:'',!o?`${name} has no router ospf 1.`:'',o&&o.routerId!==rid?`${name} router-id should be ${rid}.`:'',
  o&&!Object.values(c.ifaces??{}).every(i=>!i.ip||covers(i.ip))?`${name}: not every transit link is in area 0.`:'',o&&lo&&!covers(lo.ip)?`${name}: Loopback0 is not advertised in area 0.`:''].filter(Boolean).join(' ');
}
const n2=(s:string)=>s.split('.').reduce((a,x)=>a*256+Number(x),0);
const ipIn=(ip:string,netw:string,wild:string)=>{const w=n2(wild);return (n2(ip)|w)===(n2(netw)|w);};
const routerTask=(r:typeof R[number]):ExerciseTask=>({id:`ospf-${r.id}`,title:`Enable OSPF area 0 on ${r.id.toUpperCase()} with Loopback0 ${r.n}.${r.n}.${r.n}.${r.n} as router-id`,
 why:r.n===1?'A loopback never goes down, so it makes a stable router-id and a reachable management address.':undefined,
 check:({board:b})=>{const p=ospfProblem(b,r.id,r.n);return p?fail(p):pass();},
 hint:`interface loopback 0 → ip address ${r.n}.${r.n}.${r.n}.${r.n} 255.255.255.255; router ospf 1 → router-id ${r.n}.${r.n}.${r.n}.${r.n} → network 10.0.0.0 0.0.0.255 area 0 → network ${r.n}.${r.n}.${r.n}.${r.n} 0.0.0.0 area 0.`,
 solution:[{device:r.id,mode:'cli',lines:['configure terminal','interface loopback 0',`ip address ${r.n}.${r.n}.${r.n}.${r.n} 255.255.255.255`,'exit','router ospf 1',`router-id ${r.n}.${r.n}.${r.n}.${r.n}`,'network 10.0.0.0 0.0.0.255 area 0',`network ${r.n}.${r.n}.${r.n}.${r.n} 0.0.0.0 area 0`,'end']}],focus:{device:r.id}});
export const exercise:Exercise={
 id:'ospf-single-area',title:'OSPF single area with loopback router-IDs',level:'Advanced',track:'Routing',minutes:25,
 summary:'Three routers in a triangle. Enable OSPF area 0 everywhere, pin router-IDs to loopbacks, then verify adjacencies and learned routes.',
 concept:'OSPF routers discover each other and share link-state information so every router computes the best paths automatically.',
 objectives:['Configure router ospf with network/wildcard statements','Set explicit router-IDs from loopbacks','Verify with show ip ospf neighbor and show ip route ospf'],
 setup:()=>board(R.map(r=>dev(r.id,'router',r.id.toUpperCase(),r.x,r.y,{net:{ifaces:{Cu1:{ip:r.a,mask:P30},Cu2:{ip:r.b,mask:P30}}}})),
  [wire('w12','r1','Cu1','r2','Cu1','cat6-ethernet'),wire('w23','r2','Cu2','r3','Cu1','cat6-ethernet'),wire('w31','r3','Cu2','r1','Cu2','cat6-ethernet')]),
 tasks:[...R.map(routerTask),
  {id:'neighbors',title:'Verify every router has two FULL OSPF neighbors',why:'FULL means the link-state databases are synchronized.',
   check:({board:b})=>problems(R.map(r=>{const f=ospfNeighborsFor(b,r.id).filter(x=>x.state==='FULL');return f.length<2&&`${r.id.toUpperCase()} has ${f.length} FULL neighbor${f.length===1?'':'s'}.`;})),
   hint:'show ip ospf neighbor on each router.',solution:[{device:'r1',mode:'cli',lines:['show ip ospf neighbor']}],focus:{device:'r1',port:'Cu1'}},
  {id:'routes',title:'Verify R1 learns 2.2.2.2/32, 3.3.3.3/32 and 10.0.0.4/30 via OSPF',why:'R1 is not attached to the R2–R3 link, so 10.0.0.4/30 arrives as an O route — over two equal-cost paths.',
   check:({board:b})=>problems(['2.2.2.2','3.3.3.3','10.0.0.4'].map(p=>!hasRoute(b,'r1',p,'O').length&&`R1 has no OSPF route to ${p}.`)),
   hint:'show ip route ospf on R1.',solution:[{device:'r1',mode:'cli',lines:['show ip route ospf']}],focus:{device:'r1',port:'Cu1'}},
 ],
 debrief:'OSPF found every path itself, including ECMP to 10.0.0.4/30. Stable loopback router-IDs make show output and troubleshooting predictable.',
};
export default {exercise} satisfies ExerciseModule;
