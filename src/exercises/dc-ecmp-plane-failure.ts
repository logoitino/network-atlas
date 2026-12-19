import type {Exercise} from './types.ts';
import {fixedPod,pass,fail,problems,D,hasRoute,reach,type ExerciseModule} from './kit.ts';
import type {Board} from '../board.ts';

const paths=(b:Board)=>hasRoute(b,'rsw001','10.2.1.0');
export const exercise:Exercise={
 id:'dc-ecmp-plane-failure',title:'ECMP across four planes and a plane failure',level:'Data center',track:'Traffic',minutes:15,
 summary:'Inspect four-way ECMP from rsw001 to rack 002, then take plane 3 out by disabling its fabric port in SONiC and prove traffic keeps flowing on the remaining three planes.',
 concept:'With equal-cost paths through several planes, losing one plane reduces capacity but does not break connectivity.',
 objectives:['Read ECMP next hops in SONiC show ip route','Disable a port on an FSW with sudo config interface shutdown','Explain why a plane failure costs 25% capacity but no reachability'],
 setup:fixedPod,
 tasks:[
  {id:'ecmp',title:'Confirm rsw001 has 4 equal-cost next hops to 10.2.1.0/24',why:'One BGP path per plane: flows are hashed (5-tuple) across all four.',
   check:({board:b})=>{const p=paths(b);return p.length===4?pass():fail(`rsw001 shows ${p.length} next hop${p.length===1?'':'s'} to 10.2.1.0/24.`);},
   hint:'show ip route on rsw001.',solution:[{device:'rsw001',mode:'cli',lines:['show ip route']}],focus:{device:'rsw001',port:'Fo5'}},
  {id:'fail',title:'Fail plane 3: disable fsw003 Ethernet0 (its link to rsw001)',why:'Disabling the FSW side simulates a plane or optic failure as seen from the rack.',
   check:({board:b})=>D(b,'fsw003')?.disabled.includes('Fo1')?pass():fail('fsw003 Ethernet0 is still enabled.'),hint:'On fsw003: sudo config interface shutdown Ethernet0.',
   solution:[{device:'fsw003',mode:'cli',lines:['show interfaces status Ethernet0','sudo config interface shutdown Ethernet0']}],focus:{device:'fsw003',port:'Fo1'}},
  {id:'survive',title:'Verify rsw001 now uses 3 paths and node101 still reaches node201',why:'BGP withdraws the plane-3 path; the remaining planes absorb the flows.',
   check:({board:b})=>{const p=paths(b);return problems([!D(b,'fsw003')?.disabled.includes('Fo1')&&'Disable plane 3 first.',p.length!==3&&`rsw001 shows ${p.length} paths, expected 3.`,p.some(r=>r.nextHop==='10.200.0.4')&&'Plane 3 (10.200.0.4) is still a next hop.',!reach(b,'node101','10.2.1.11')&&'node101 cannot reach 10.2.1.11.']);},
   hint:'show ip route on rsw001, then ping from node101.',
   solution:[{device:'rsw001',mode:'cli',lines:['show ip route']},{device:'node101',mode:'host',lines:['ping -c 3 10.2.1.11']}],focus:{device:'rsw001',port:'Fo7'}},
 ],
 debrief:'Four planes means any single plane can fail with 75% of capacity left and zero lost reachability — the core idea of a multi-plane Clos fabric.',
};
export default {exercise} satisfies ExerciseModule;
