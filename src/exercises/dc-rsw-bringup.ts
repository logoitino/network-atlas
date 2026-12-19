import type {Exercise,ExerciseTask} from './types.ts';
import {board,fixedPod,pass,fail,problems,cableOn,linkProblem,hasRoute,reach,plug,type ExerciseModule,type UiSolver} from './kit.ts';
import type {Board} from '../board.ts';

/** rsw001 (Wedge 400) racked but unpatched: no sled DACs, no plane uplinks, no optics seated on those ports. */
function setup():Board{
 const p=fixedPod(),touch=(d:string,port:string)=>d==='rsw001'||(d.startsWith('node1')&&port==='Fo1')||(d.startsWith('fsw')&&port==='Fo1');
 const cables=p.cables.filter(c=>!(c.a.device==='rsw001'||c.b.device==='rsw001'));
 const devices=p.devices.map(d=>{if(!d.optics)return d;const o=Object.fromEntries(Object.entries(d.optics).filter(([port])=>!touch(d.id,port)));const {optics:_,...rest}=d;return Object.keys(o).length?{...d,optics:o}:rest;});
 return board(devices,cables,p.racks);
}
const SLEDS=[['node101','Fo1','Ethernet0'],['node102','Fo2','Ethernet4'],['node103','Fo3','Ethernet8']] as const;
const upIf=(n:number)=>`Ethernet${128+(n-1)*8}`;
const plane=(n:number):ExerciseTask=>({id:`plane${n}`,title:`Uplink rsw001 ${upIf(n)} to fsw00${n} (plane ${n}) Ethernet0 with 200G-FR4 over OS2`,
 why:n===1?'Each RSW connects once to every fabric plane; FR4 is a 4-wavelength single-mode optic on a duplex LC OS2 jumper — the tray seats a QSFP56 200G-FR4 at both ends.':undefined,
 check:({board:b})=>{const c=cableOn(b,'rsw001',`Fo${4+n}`);if(!c)return fail(`rsw001 ${upIf(n)} has no uplink yet.`);const o=c.a.device==='rsw001'?c.b:c.a;
  if(o.device!==`fsw00${n}`||o.port!=='Fo1')return fail(`rsw001 ${upIf(n)} must land on fsw00${n} Ethernet0 (plane ${n}).`);if(c.type!=='os2-lc-lc')return fail('Fabric uplinks run 200G-FR4 on OS2 duplex LC.');
  const l=linkProblem(b,'rsw001',`Fo${4+n}`);return l?fail(l):pass();},
 hint:`OS2 LC–LC from rsw001 ${upIf(n)} to fsw00${n}.p001 Ethernet0.`,
 solution:[{device:'rsw001',mode:'ui',lines:['Pick OS2 single-mode duplex (200G-FR4 optics are seated automatically)',`Connect rsw001 ${upIf(n)} → fsw00${n} Ethernet0`]}],focus:{device:'rsw001',port:`Fo${4+n}`},ghost:{a:{device:'rsw001',port:`Fo${4+n}`},b:{device:`fsw00${n}`,port:'Fo1'},type:'os2-lc-lc'}});
export const exercise:Exercise={
 id:'dc-rsw-bringup',title:'Bring up a rack switch (RSW)',level:'Data center',track:'Data center',minutes:25,
 summary:'A new Wedge 400 SONiC rack switch is racked in ORv3 rack 001 but unpatched. Cable the Yosemite sleds with QSFP28 DACs and uplink once to each of the four Minipack2 fabric planes.',
 concept:'A rack switch connects its servers with short DACs and uplinks once to each fabric plane so traffic can use every path.',
 objectives:['Use passive DACs for in-rack server links and single-mode optics for fabric uplinks','Map RSW uplink ports to fabric planes','Verify ECMP routes to another rack once all planes are up'],
 setup,
 tasks:[
  {id:'sleds',title:'Connect the three Yosemite V3 sleds to rsw001 Ethernet0–Ethernet8 with QSFP28 100G passive DACs',why:'In-rack runs are under 3 m: passive copper DACs are cheaper, cooler and lower latency than optics.',
   check:({board:b})=>problems(SLEDS.map(([h,port,name])=>{const c=cableOn(b,'rsw001',port);if(!c)return `rsw001 ${name} has no cable (to ${h}).`;const o=c.a.device==='rsw001'?c.b:c.a;
    return o.device!==h?`rsw001 ${name} should go to ${h}.`:c.type!=='qsfp28-dac'?`${h} should use a QSFP28 DAC.`:linkProblem(b,'rsw001',port);})),
   hint:'QSFP28 DAC from each sled NIC (eth0) to the matching RSW downlink.',
   solution:[{device:'rsw001',mode:'ui',lines:['Pick QSFP28 100G passive DAC','Connect node101 eth0 → rsw001 Ethernet0, node102 → Ethernet4, node103 → Ethernet8']}],focus:{device:'rsw001',port:'Fo1'},ghost:{a:{device:'node101',port:'Fo1'},b:{device:'rsw001',port:'Fo1'},type:'qsfp28-dac'}},
  plane(1),plane(2),plane(3),plane(4),
  {id:'verify',title:'Verify rsw001 has 4 ECMP paths to rack 002 (10.2.1.0/24) and node101 reaches node201',why:'Every plane advertises the other rack\'s prefix, so the RSW installs four equal-cost next hops.',
   check:({board:b})=>{const n=hasRoute(b,'rsw001','10.2.1.0').length;return problems([n<4&&`rsw001 has ${n} path${n===1?'':'s'} to 10.2.1.0/24, expected 4.`,!reach(b,'node101','10.2.1.11')&&'node101 cannot reach node201 (10.2.1.11).']);},
   hint:'show ip route on rsw001, then ping from the sled.',
   solution:[{device:'rsw001',mode:'cli',lines:['show lldp table','show ip route']},{device:'node101',mode:'host',lines:['ping -c 3 10.2.1.11']}],focus:{device:'rsw001',port:'Fo5'}},
 ],
 debrief:'Rack 001 is in service: three sleds on DACs, four planes on 200G-FR4, four-way ECMP to the rest of the pod.',
};
export const ui:Record<string,UiSolver>={
 sleds:b=>SLEDS.reduce((x,[h,port])=>plug(x,h,'Fo1','rsw001',port,'qsfp28-dac'),b),
 plane1:b=>plug(b,'rsw001','Fo5','fsw001','Fo1','os2-lc-lc'),plane2:b=>plug(b,'rsw001','Fo6','fsw002','Fo1','os2-lc-lc'),
 plane3:b=>plug(b,'rsw001','Fo7','fsw003','Fo1','os2-lc-lc'),plane4:b=>plug(b,'rsw001','Fo8','fsw004','Fo1','os2-lc-lc'),
};
export default {exercise,ui} satisfies ExerciseModule;
