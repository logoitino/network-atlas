import type {Exercise,ExerciseTask} from './types.ts';
import {board,dev,pass,fail,problems,cableOn,linkProblem,pname,plug,type ExerciseModule,type UiSolver} from './kit.ts';
import {portOptic,type OpticKind} from '../hardware.ts';
import type {Board,CableType} from '../board.ts';

type Link={id:string;a:string;pa:string;z:string;pz:string;type:CableType;optic:OpticKind;title:string;why:string;wrong:string};
const LINKS:Link[]=[
 {id:'campus',a:'sw1',pa:'Fo1',z:'sw2',pz:'Fo1',type:'os2-lc-lc',optic:'LR',title:'Join SW1 Te1/1/1 to SW2 Te1/1/1 in Building B (2 km) with the right optic and fiber',
  why:'2 km is far beyond multimode reach (10GBASE-SR ≈ 400 m on OM4). 10GBASE-LR on OS2 single-mode reaches 10 km.',wrong:'2 km needs 10GBASE-LR on OS2 single-mode.'},
 {id:'row',a:'sw1',pa:'Fo2',z:'sw3',pz:'Fo1',type:'om4-lc-lc',optic:'SR',title:'Join SW1 Te1/1/2 to SW3 Te1/1/1 in row 2 (60 m) with the cheapest optic that reaches',
  why:'Within a room, 850 nm SR optics on OM4 multimode are the cheapest option and reach ~400 m at 10G.',wrong:'60 m in the same room is a job for 10GBASE-SR on OM4.'},
 {id:'rack',a:'srv1',pa:'Fo1',z:'leaf1',pz:'Fo3',type:'sfp28-dac',optic:'DAC',title:'Connect SRV1 OCP port 1 to LEAF1 TwentyFiveGigE1/0/5 in the same rack (2 m)',
  why:'Inside a rack, a passive SFP28 DAC (twinax with fixed plugs) is cheapest, lowest power and lowest latency — no optics at all.',wrong:'2 m in-rack between two SFP28 ports is a 25G SFP28 DAC.'},
];
function linkCheck(b:Board,l:Link):string{
 const c=cableOn(b,l.a,l.pa);if(!c)return `${pname(b,l.a,l.pa)} has no cable yet.`;
 const o=c.a.device===l.a?c.b:c.a;if(o.device!==l.z||o.port!==l.pz)return `${pname(b,l.a,l.pa)} must connect to ${pname(b,l.z,l.pz)}.`;
 const da=b.devices.find(d=>d.id===l.a)!,dz=b.devices.find(d=>d.id===l.z)!;
 if(c.type!==l.type||portOptic(da,l.pa)!==l.optic||portOptic(dz,l.pz)!==l.optic)return `${l.wrong} (now: ${c.type??'untyped'}, ${portOptic(da,l.pa)} / ${portOptic(dz,l.pz)}).`;
 return linkProblem(b,l.a,l.pa);
}
const linkTask=(l:Link):ExerciseTask=>({id:l.id,title:l.title,why:l.why,check:({board:b})=>{const p=linkCheck(b,l);return p?fail(p):pass();},
 hint:l.optic==='DAC'?'A DAC has its plugs built in: pick SFP28 passive DAC twinax and click both ports.':`Seat a ${l.optic==='LR'?'10GBASE-LR':'10GBASE-SR'} optic in both cages (Optics tray), then patch ${l.type==='os2-lc-lc'?'OS2 single-mode duplex (yellow)':'OM4 multimode duplex (aqua)'}.`,
 solution:[{device:l.a,mode:'ui',lines:l.optic==='DAC'?['Pick SFP28 passive DAC twinax','Click the two highlighted ports']:[`Optics tray → drag a ${l.optic} optic onto both highlighted ports`,`Pick ${l.type==='os2-lc-lc'?'OS2 single-mode duplex':'OM4 multimode duplex'} and click the two ports`]}],
 focus:{device:l.a,port:l.pa},ghost:{a:{device:l.a,port:l.pa},b:{device:l.z,port:l.pz},type:l.type}});
export const exercise:Exercise={
 id:'optics-101',title:'Optics 101: SR, LR or DAC?',level:'Starter',track:'Cabling',minutes:10,
 summary:'Three links, three distances: pick single-mode LR for the campus run, multimode SR for the next row and a DAC inside the rack — every cage starts empty.',
 concept:'Optics are chosen by distance: a DAC inside the rack, short-reach (SR) multimode in the room, long-reach (LR) single-mode across a campus.',
 objectives:['Match optic to distance: DAC (≤ 5 m), SR + OM4 (≤ ~400 m), LR + OS2 (≤ 10 km)','Know that both ends need the same optic','Recognize cage types (SFP+, SFP28) on the faceplate'],
 setup:()=>board([
  dev('sw1','switch','SW1',360,140,{optics:{Fo1:'empty',Fo2:'empty'}}),dev('sw2','switch','SW2',960,120,{optics:{Fo1:'empty'}}),dev('sw3','switch','SW3',700,320,{optics:{Fo1:'empty'}}),
  dev('leaf1','switch','LEAF1',300,400,{modelKey:'c9500-48y4c',optics:{Fo3:'empty'}}),dev('srv1','server','SRV1',300,520,{modelKey:'r660',optics:{Fo1:'empty'}}),
 ]),
 tasks:[...LINKS.map(linkTask),
  {id:'verify',title:'Verify all three links are up with matching optics at both ends',check:({board:b})=>problems(LINKS.map(l=>linkCheck(b,l))),hint:'Inspect each port: green LED and the same optic at both ends.',
   solution:[{device:'sw1',mode:'cli',lines:['show interfaces status']}],focus:{device:'sw1',port:'Fo1'}},
 ],
 debrief:'DAC in the rack, SR in the room, LR across campus. Cost and power rise with reach — choose the shortest-reach option that works.',
};
export const ui:Record<string,UiSolver>=Object.fromEntries(LINKS.map(l=>[l.id,(b:Board)=>plug(b,l.a,l.pa,l.z,l.pz,l.type)]));
export default {exercise,ui} satisfies ExerciseModule;
