import type {Exercise,ExerciseTask} from './types.ts';
import {board,dev,wire,pass,fail,problems,cableOn,linkProblem,reach,plug,realPortName,type ExerciseModule,type UiSolver} from './kit.ts';
import type {Board,Device} from '../board.ts';

const R='rk1',R2='rk2',LAN='255.255.255.0';
const PP=(p:string)=>realPortName({kind:'patch',modelKey:'cch-01u'},p);
type Run={id:string;a:string;pa:string;z:string;pz:string;title:string;why?:string};
/* Two panels joined by a pre-installed rear permanent link (OM4 trunk): PP1 (server rack) adapter LC 01's rear (LC 02) runs to
   PP2 (network rack) adapter LC 01's rear (LC 02); likewise LC 03/04. Students only patch the front sides. */
const TRUNKS=[['tr1','Fo2','Fo2'],['tr2','Fo4','Fo4']] as const;
const RUNS:Run[]=[
 {id:'srv1-pp',a:'srv1',pa:'Fo1',z:'pp1',pz:'Fo1',title:`Patch SRV1 OCP port 1 (ens1f0) to PP1 ${PP('Fo1')} (front) with OM4`,why:'Servers never cable straight to the switch: they patch to the panel in their own rack, and the permanent link carries the circuit to the network rack.'},
 {id:'pp-sw1',a:'pp2',pa:'Fo1',z:'sw1',pz:'Fo1',title:`Patch PP2 ${PP('Fo1')} (front) to SW1 TenGigabitEthernet1/1/1 with OM4`,why:`PP1 ${PP('Fo1')} and PP2 ${PP('Fo1')} are the two ends of one permanent link (the rear OM4 trunk between the panels): same position, both racks.`},
 {id:'srv2-pp',a:'srv2',pa:'Fo1',z:'pp1',pz:'Fo3',title:`Patch SRV2 OCP port 1 (ens1f0) to PP1 ${PP('Fo3')} (front) with OM4`},
 {id:'pp-sw2',a:'pp2',pa:'Fo3',z:'sw1',pz:'Fo2',title:`Patch PP2 ${PP('Fo3')} (front) to SW1 TenGigabitEthernet1/1/2 with OM4`},
];
function runProblem(b:Board,r:Run):string{
 const c=cableOn(b,r.a,r.pa);if(!c)return `${r.title.replace(/^Patch /,'').split(' to ')[0]} has no cable yet.`;
 const o=c.a.device===r.a?c.b:c.a;if(o.device!==r.z||o.port!==r.pz)return `That cable lands on the wrong port — follow the ghost cable.`;
 return c.type==='om4-lc-lc'?'':`Use OM4 LC–LC multimode (SR optics), not ${c.type??'an untyped cable'}.`;
}
const runTask=(r:Run):ExerciseTask=>({id:r.id,title:r.title,why:r.why,check:({board:b})=>{const p=runProblem(b,r);return p?fail(p):pass();},
 hint:'Pick OM4 multimode duplex in the tray and click the two highlighted ports.',solution:[{device:r.a,mode:'ui',lines:['Pick OM4 multimode duplex',`Connect ${r.title.replace(/^Patch /,'').replace(' with OM4','').replace(' to ',' → ')}`]}],
 focus:{device:r.a,port:r.pa},ghost:{a:{device:r.a,port:r.pa},b:{device:r.z,port:r.pz},type:'om4-lc-lc'}});
const srv=(id:string,name:string,u:number,ip:string):Device=>dev(id,'server',name,200,u>3?330:420,{modelKey:'r660',rack:R,unit:u,net:{host:{mode:'static',ip,mask:LAN}}});
export const exercise:Exercise={
 id:'patch-panel-cabling',title:'Structured cabling via a patch panel',level:'Core',track:'Cabling',minutes:15,
 summary:'Connect two servers in Rack 1 to the access switch in Rack 2 the structured way: server → PP1 → permanent link → PP2 → switch. The rear OM4 trunk between the panels is already installed.',
 concept:'Permanent links run panel-to-panel at the rear; you only ever patch the front ports with short cords.',
 objectives:['Understand a permanent link: rear trunk between two panels, patch cords on the fronts','Keep every segment of a fiber channel the same type (OM4 + SR)','Trace a link end to end across both panels'],
 setup:()=>board([dev('pp1','patch','PP1',200,140,{modelKey:'cch-01u',rack:R,unit:42}),srv('srv1','SRV1',1,'10.0.0.21'),srv('srv2','SRV2',3,'10.0.0.22'),dev('pp2','patch','PP2',560,140,{modelKey:'cch-01u',rack:R2,unit:42}),dev('sw1','switch','SW1',560,240,{rack:R2,unit:41})],
  TRUNKS.map(([id,a,z])=>wire(id,'pp1',a,'pp2',z,'om4-lc-lc')),[{id:R,name:'Rack 1',units:42},{id:R2,name:'Rack 2',units:42}]),
 tasks:[...RUNS.map(runTask),
  {id:'verify',title:'Verify both servers have link through the panel and SRV1 reaches SRV2',
   check:({board:b})=>problems([linkProblem(b,'srv1','Fo1'),linkProblem(b,'srv2','Fo1'),!reach(b,'srv1','10.0.0.22')&&'SRV1 cannot ping SRV2.']),hint:'Every segment (patch cord, trunk, patch cord) must be OM4 with SR at both active ends.',
   solution:[{device:'srv1',mode:'host',lines:['ping -c 3 10.0.0.22']}],focus:{device:'srv1',port:'Fo1'}},
 ],
 debrief:'Structured cabling: the permanent link runs panel to panel at the rear, short front patch cords do the rest, and the panels themselves are just glass.',
};
export const ui:Record<string,UiSolver>=Object.fromEntries(RUNS.map(r=>[r.id,(b:Board)=>plug(b,r.a,r.pa,r.z,r.pz,'om4-lc-lc')]));
export default {exercise,ui} satisfies ExerciseModule;
