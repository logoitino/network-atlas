import type {Exercise} from './types.ts';
import {board,fixedPod,pass,fail,problems,net,linkProblem,hasRoute,seat,type ExerciseModule,type UiSolver} from './kit.ts';
import type {Board} from '../board.ts';

/** Fault: plane 3's FSW port toward rsw002 got a 200G-FR4 module; rsw002 (Wedge 100S, QSFP28) runs 100G-CWDM4. */
function setup():Board{const p=fixedPod();return board(p.devices.map(d=>d.id==='fsw003'?{...d,optics:{...d.optics,Fo2:'FR4-200'}}:d),p.cables,p.racks);}
const UPLINKS=['Fo5','Fo6','Fo7','Fo8'];
export const exercise:Exercise={
 id:'dc-fboss-dark-optic',title:'FBOSS operations: find the dark optic',level:'Data center',track:'Data center',minutes:15,
 summary:'rsw002 alarms on reduced fabric capacity. Use fboss2 to inspect ports, transceivers and routes, label the dark uplink, and fix the optic.',
 concept:'FBOSS operations follow a loop: inspect ports and transceivers, find the dark link, fix the optic, confirm routes are back.',
 objectives:['Read fboss2 show port / show transceiver (link state, media type, Rx power / LOS)','Correlate a dark port with its fabric plane','Fix an optic mismatch and confirm ECMP is restored'],
 setup,
 tasks:[
  {id:'label',title:'Find the dark fabric uplink on rsw002 and add DARK to its description',why:'Tagging the port (with the ticket or state) is how DC ops hand off to the field tech who swaps the module.',
   check:({board:b})=>{const ifs=net(b,'rsw002').ifaces??{};const dark=UPLINKS.filter(p=>linkProblem(b,'rsw002',p));const tagged=UPLINKS.filter(p=>/dark/i.test(ifs[p]?.description??''));
    if(dark.length&&!tagged.length)return fail('No rsw002 uplink is labelled DARK yet.');if(tagged.some(p=>!dark.includes(p)&&p!=='Fo7'))return fail('A healthy uplink is labelled DARK — check fboss2 show port again.');return tagged.includes('Fo7')?pass():fail('The DARK label is not on the uplink that is down.');},
   hint:'fboss2 show port → which uplink is Down? fboss2 config interface <port> description DARK …',
   solution:[{device:'rsw002',mode:'cli',lines:['fboss2 show port','fboss2 show transceiver eth1/31/1','fboss2 config interface eth1/31/1 description DARK to fsw003 optic mismatch','fboss2 config session commit']}],focus:{device:'rsw002',port:'Fo7'}},
  {id:'optic',title:'Swap fsw003 eth1/2/1 to a 100G-CWDM4 module to match rsw002',why:'A 200G-FR4 (QSFP56) and a 100G-CWDM4 (QSFP28) do not interoperate: both ends need the same optic and line rate.',
   check:({board:b})=>{const p=linkProblem(b,'rsw002','Fo7');return p?fail(p):pass();},hint:'fboss2 show transceiver on fsw003 shows the far end module type.',
   solution:[{device:'fsw003',mode:'cli',lines:['fboss2 show transceiver eth1/2/1']},{device:'fsw003',mode:'ui',lines:['Select fsw003 → eth1/2/1','Swap the transceiver to 100G-CWDM4']}],focus:{device:'fsw003',port:'Fo2'}},
  {id:'ecmp',title:'Verify rsw002 is back to 4 ECMP paths to rack 001 (10.1.1.0/24)',
   check:({board:b})=>{const n=hasRoute(b,'rsw002','10.1.1.0').length;return n===4?pass():fail(`rsw002 has ${n} path${n===1?'':'s'} to 10.1.1.0/24.`);},
   hint:'fboss2 show route on rsw002.',solution:[{device:'rsw002',mode:'cli',lines:['fboss2 show route','fboss2 show bgp summary']}],focus:{device:'rsw002',port:'Fo7'}},
 ],
 debrief:'show port → show transceiver → fix → show route: the standard FBOSS loop for a dark link.',
};
export const ui:Record<string,UiSolver>={optic:b=>seat(b,'fsw003','Fo2','CWDM4')};
export default {exercise,ui} satisfies ExerciseModule;
