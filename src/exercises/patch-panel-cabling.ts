import type {Exercise,ExerciseTask} from './types.ts';
import {board,dev,pass,fail,problems,cableOn,linkProblem,reach,plug,realPortName,type ExerciseModule,type UiSolver} from './kit.ts';
import type {Board,Device} from '../board.ts';

const R='rk1',LAN='255.255.255.0';
const PP=(p:string)=>realPortName({kind:'patch',modelKey:'cch-01u'},p);
type Run={id:string;a:string;pa:string;z:string;pz:string;title:string;why?:string};
const RUNS:Run[]=[
 {id:'srv1-pp',a:'srv1',pa:'Fo1',z:'pp1',pz:'Fo1',title:`Patch SRV1 OCP port 1 (ens1f0) to PP1 ${PP('Fo1')} with OM4`,why:'Servers never cable straight to the switch: everything lands on the patch panel so moves are a short patch cord, not a new run.'},
 {id:'pp-sw1',a:'pp1',pa:'Fo2',z:'sw1',pz:'Fo1',title:`Patch PP1 ${PP('Fo2')} to SW1 TenGigabitEthernet1/1/1 with OM4`,why:`${PP('Fo1')} and ${PP('Fo2')} are the two ends of one passive LC through-run: light goes in one side and out the other.`},
 {id:'srv2-pp',a:'srv2',pa:'Fo1',z:'pp1',pz:'Fo3',title:`Patch SRV2 OCP port 1 (ens1f0) to PP1 ${PP('Fo3')} with OM4`},
 {id:'pp-sw2',a:'pp1',pa:'Fo4',z:'sw1',pz:'Fo2',title:`Patch PP1 ${PP('Fo4')} to SW1 TenGigabitEthernet1/1/2 with OM4`},
];
function runProblem(b:Board,r:Run):string{
 const c=cableOn(b,r.a,r.pa);if(!c)return `${r.title.replace(/^Patch /,'').split(' to ')[0]} has no cable yet.`;
 const o=c.a.device===r.a?c.b:c.a;if(o.device!==r.z||o.port!==r.pz)return `That cable lands on the wrong port — follow the ghost cable.`;
 return c.type==='om4-lc-lc'?'':`Use OM4 LC–LC multimode (SR optics), not ${c.type??'an untyped cable'}.`;
}
const runTask=(r:Run):ExerciseTask=>({id:r.id,title:r.title,why:r.why,check:({board:b})=>{const p=runProblem(b,r);return p?fail(p):pass();},
 hint:'Pick OM4 LC–LC in the tray and click the two highlighted ports.',solution:[{device:r.a,mode:'ui',lines:['Pick OM4 LC–LC fiber',`Connect ${r.title.replace(/^Patch /,'').replace(' with OM4','').replace(' to ',' → ')}`]}],
 focus:{device:r.a,port:r.pa},ghost:{a:{device:r.a,port:r.pa},b:{device:r.z,port:r.pz},type:'om4-lc-lc'}});
const srv=(id:string,name:string,u:number,ip:string):Device=>dev(id,'server',name,200,u>29?330:420,{modelKey:'r660',rack:R,unit:u,net:{host:{mode:'static',ip,mask:LAN}}});
export const exercise:Exercise={
 id:'patch-panel-cabling',title:'Structured cabling via a patch panel',level:'Core',track:'Cabling',minutes:15,
 summary:'Connect two servers to the access switch the structured way: server → patch panel → switch, using the panel\'s passive LC through-runs.',
 concept:'A patch panel is a passive junction: permanent runs end on it and short patch cords connect it to the switch.',
 objectives:['Understand a patch panel as a passive through-run (no power, no optics)','Keep both halves of a fiber path the same type (OM4 + SR)','Trace a link end to end across the panel'],
 setup:()=>board([dev('sw1','switch','SW1',200,120,{rack:R,unit:42}),dev('pp1','patch','PP1',200,200,{modelKey:'cch-01u',rack:R,unit:41}),srv('srv1','SRV1',30,'10.0.0.21'),srv('srv2','SRV2',28,'10.0.0.22')],[],[{id:R,name:'Rack 1',units:42}]),
 tasks:[...RUNS.map(runTask),
  {id:'verify',title:'Verify both servers have link through the panel and SRV1 reaches SRV2',
   check:({board:b})=>problems([linkProblem(b,'srv1','Fo1'),linkProblem(b,'srv2','Fo1'),!reach(b,'srv1','10.0.0.22')&&'SRV1 cannot ping SRV2.']),hint:'Every hop must be OM4 with SR at both active ends.',
   solution:[{device:'srv1',mode:'host',lines:['ping -c 3 10.0.0.22']}],focus:{device:'srv1',port:'Fo1'}},
 ],
 debrief:'Structured cabling: permanent runs end on the panel, short patch cords do the rest, and the panel itself is just glass.',
};
export const ui:Record<string,UiSolver>=Object.fromEntries(RUNS.map(r=>[r.id,(b:Board)=>plug(b,r.a,r.pa,r.z,r.pz,'om4-lc-lc')]));
export default {exercise,ui} satisfies ExerciseModule;
