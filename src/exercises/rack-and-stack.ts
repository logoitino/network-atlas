import type {Exercise,ExerciseTask} from './types.ts';
import {board,dev,pass,fail,problems,D,patch,type ExerciseModule,type UiSolver} from './kit.ts';
import {mountIssue,type Board} from '../board.ts';

const R='rk1';
const PLAN=[
 {id:'pp1',name:'PP1',u:42,what:'the fiber patch panel',why:'Patch panels go at the very top so trunk cables drop straight in from the overhead tray.'},
 {id:'sw1',name:'SW1',u:41,what:'access switch SW1',why:'The switch sits right under the panel: patch cords stay short and tidy.'},
 {id:'srv1',name:'SRV1',u:2,what:'server SRV1',why:'Heaviest gear goes lowest: servers at the bottom keep the rack stable (U1 left free for cable access).'},
 {id:'srv2',name:'SRV2',u:4,what:'server SRV2',why:'Stack upward from the bottom; the 1 U gap gets a blanking panel later.'},
] as const;
function placed(b:Board,id:string,name:string,u:number):string{
 const d=D(b,id);if(!d)return `${name} is missing.`;
 if(d.rack!==R)return `${name} is not mounted in Rack 1.`;
 if(d.unit!==u)return `${name} is at U${d.unit}; mount it at U${u}.`;
 return mountIssue(b,d,R,d.unit);
}
const mountTask=(p:typeof PLAN[number]):ExerciseTask=>({id:`mount-${p.id}`,title:`Mount ${p.what} at U${p.u} in Rack 1`,why:p.why,
 check:({board:b})=>{const x=placed(b,p.id,p.name,p.u);return x?fail(x):pass();},hint:`Drag ${p.name} onto Rack 1 and drop it at U${p.u} (U1 is at the bottom).`,
 solution:[{device:p.id,mode:'ui',lines:[`Data Center → Rack elevation → drag ${p.name} into Rack 1 at U${p.u}`]}],focus:{device:p.id}});
export const exercise:Exercise={
 id:'rack-and-stack',title:'Rack and stack',level:'Starter',track:'Cabling',minutes:10,
 summary:'Mount a patch panel, an access switch and two 1 U servers at the right rack units in a 42 U, 19-inch rack, then power everything on.',
 concept:'Rack units (U) are counted from the bottom; plan where each device goes so cables are short and heavy gear sits low.',
 objectives:['Count rack units (U1 at the bottom, 1 U = 44.45 mm)','Plan a rack elevation: panel and switch on top, heavy servers at the bottom','Avoid overlapping devices'],
 setup:()=>board([
  dev('pp1','patch','PP1',180,120,{modelKey:'cch-01u',power:false}),
  dev('sw1','switch','SW1',180,220,{power:false}),
  dev('srv1','server','SRV1',180,340,{modelKey:'r660',power:false}),
  dev('srv2','server','SRV2',180,440,{modelKey:'r660',power:false}),
 ],[],[{id:R,name:'Rack 1',units:42}]),
 tasks:[...PLAN.map(mountTask),
  {id:'power',title:'Power on SW1, SRV1 and SRV2',why:'Both PSUs of each device plug into the rack\'s A and B PDUs.',
   check:({board:b})=>problems(['sw1','srv1','srv2'].map(id=>!D(b,id)?.power&&`${D(b,id)?.name} is off.`)),hint:'Select each device and press its power button.',
   solution:[{device:'sw1',mode:'ui',lines:['Power on SW1, SRV1 and SRV2']}],focus:{device:'sw1'}},
 ],
 debrief:'A clean elevation: passive panel on top, switch under it, servers lower with a gap — every device at a known U.',
};
const mount=(b:Board,id:string,unit:number):Board=>{const d=D(b,id)!;const why=mountIssue(b,d,R,unit);if(why)throw new Error(`${id}@U${unit}: ${why}`);return patch(b,id,x=>({...x,rack:R,unit}));};
export const ui:Record<string,UiSolver>={
 ...Object.fromEntries(PLAN.map(p=>[`mount-${p.id}`,(b:Board)=>mount(b,p.id,p.u)])),
 power:b=>['sw1','srv1','srv2'].reduce((x,id)=>patch(x,id,d=>({...d,power:true})),b),
};
export default {exercise,ui} satisfies ExerciseModule;
