import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,linkProblem,cableOn,reach,seat,plug,unplug,type ExerciseModule,type UiSolver} from './kit.ts';

export const exercise:Exercise={
 id:'ts-fiber-down',title:'Troubleshoot: dark fiber uplinks',level:'Core',track:'Troubleshooting',minutes:15,
 summary:'Both access switches lost their uplinks after a weekend maintenance. Read the port LEDs, transceivers and interface status to find a wrong optic, a wrong cable and a shut port.',
 concept:'A dark fiber link is usually Layer 1: mismatched optic and fiber types, the wrong patch, or a port that was shut down.',
 objectives:['Match optics to fiber: SR ↔ OM4 multimode, LR ↔ OS2 single-mode','Read show interfaces status (notconnect vs disabled)','Restore a shut port'],
 setup:()=>board([
  dev('dsw1','switch','DSW1',580,130,{optics:{Fo1:'SR',Fo2:'LR'},disabled:['Fo2']}),
  dev('asw1','switch','ASW1',300,330,{optics:{Fo1:'LR'}}),
  dev('asw2','switch','ASW2',860,330,{optics:{Fo1:'LR'}}),
  host('pc1','PC1',260,520,'10.0.0.11'),host('pc2','PC2',900,520,'10.0.0.12'),
 ],[wire('u1','dsw1','Fo1','asw1','Fo1','om4-lc-lc'),wire('u2','dsw1','Fo2','asw2','Fo1','om4-lc-lc'),wire('h1','pc1','Cu1','asw1','Cu1','cat6-ethernet'),wire('h2','pc2','Cu1','asw2','Cu1','cat6-ethernet')]),
 tasks:[
  {id:'optic',title:'Replace the optic in ASW1 TenGigabitEthernet1/1/1 so it matches the OM4 run',why:'OM4 is multimode (850 nm): it needs SR at both ends. An LR (1310 nm single-mode) module on multimode has no usable signal.',
   check:({board:b})=>{const p=linkProblem(b,'dsw1','Fo1');return p?fail(p):pass();},hint:'Inspect both ends of the DSW1 Te1/1/1 ↔ ASW1 link: DSW1 has SR, ASW1 has…?',
   solution:[{device:'asw1',mode:'cli',lines:['show interfaces status']},{device:'asw1',mode:'ui',lines:['Pull the LR optic from ASW1 Te1/1/1','Optics tray → drag an SR optic onto ASW1 Te1/1/1']}],focus:{device:'asw1',port:'Fo1'}},
  {id:'cable',title:'Replace the DSW1 Te1/1/2 ↔ ASW2 Te1/1/1 patch with OS2 single-mode fiber',why:'Both ends carry LR optics (single-mode, 10 km) but someone patched aqua OM4 multimode between them.',
   check:({board:b})=>{const c=cableOn(b,'dsw1','Fo2');if(!c)return fail('DSW1 Te1/1/2 has no cable.');const o=c.a.device==='dsw1'?c.b:c.a;return o.device!=='asw2'||o.port!=='Fo1'?fail('DSW1 Te1/1/2 must go to ASW2 Te1/1/1.'):c.type!=='os2-lc-lc'?fail(`The patch is ${c.type??'untyped'}; LR optics need OS2 single-mode (yellow).`):pass();},
   hint:'Remove the aqua OM4 patch and run yellow OS2 LC–LC between the same two ports.',
   solution:[{device:'dsw1',mode:'ui',lines:['Delete the OM4 cable on DSW1 Te1/1/2','Pick OS2 single-mode duplex and connect DSW1 Te1/1/2 → ASW2 Te1/1/1']}],focus:{device:'dsw1',port:'Fo2'},ghost:{a:{device:'dsw1',port:'Fo2'},b:{device:'asw2',port:'Fo1'},type:'os2-lc-lc'}},
  {id:'noshut',title:'Re-enable DSW1 TenGigabitEthernet1/1/2',why:'"disabled" in show interfaces status means administratively shut — no optic or cable will bring it up.',
   check:({board:b})=>{const p=linkProblem(b,'dsw1','Fo2');return p?fail(p):pass();},hint:'show interfaces status on DSW1, then no shutdown on Te1/1/2.',
   solution:[{device:'dsw1',mode:'cli',lines:['show interfaces status','configure terminal','interface TenGigabitEthernet1/1/2','no shutdown','end']}],focus:{device:'dsw1',port:'Fo2'}},
  {id:'verify',title:'Verify PC1 reaches PC2 across both uplinks',check:({board:b})=>reach(b,'pc1','10.0.0.12')?pass():fail('PC1 still cannot reach PC2.'),
   hint:'All uplink LEDs should be green now.',solution:[{device:'pc1',mode:'host',lines:['ping 10.0.0.12']}],focus:{device:'pc1',port:'Cu1'}},
 ],
 debrief:'Layer 1 checklist for fiber: optic type matches fiber type at both ends, correct patch, port not shut.',
};
export const ui:Record<string,UiSolver>={
 optic:b=>seat(b,'asw1','Fo1','SR'),
 cable:b=>plug(unplug(b,'dsw1','Fo2'),'dsw1','Fo2','asw2','Fo1','os2-lc-lc'),
};
export default {exercise,ui} satisfies ExerciseModule;
