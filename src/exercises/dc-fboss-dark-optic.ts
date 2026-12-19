import type {Exercise} from './types.ts';
import {board,fixedPod,pass,fail,net,linkProblem,hasRoute,seat,type ExerciseModule,type UiSolver} from './kit.ts';
import type {Board} from '../board.ts';

/** Same 4-plane OCP pod as the RSW bring-up: rack 001's Wedge 400 (rsw001) uplinks Ethernet128–Ethernet152 run 200G-FR4 to planes 1–4.
    Fault: the field swap on fsw003 Ethernet0 (plane 3) used a 100G-CWDM4 — the module rack 002's older Wedge 100S uses. */
function setup():Board{const p=fixedPod();return board(p.devices.map(d=>d.id==='fsw003'?{...d,optics:{...d.optics,Fo1:'CWDM4'}}:d),p.cables,p.racks);}
const UPLINKS=['Fo5','Fo6','Fo7','Fo8'];
export const exercise:Exercise={
 id:'dc-fboss-dark-optic',title:'SONiC operations: find the dark optic',level:'Data center',track:'Data center',minutes:15,
 summary:'rsw001 (rack 001, Wedge 400 running SONiC) alarms on reduced fabric capacity after a field swap on plane 3. Use SONiC show and config commands to inspect ports, transceivers and routes, label the dark uplink, and fix the optic.',
 concept:'SONiC fabric operations follow a loop: inspect interface status and transceiver EEPROM/DOM, find the dark link, fix the optic, confirm ECMP routes are back.',
 objectives:['Read show interfaces status / show interfaces transceiver eeprom (link state, media type, Rx power / LOS)','Correlate a dark port with its fabric plane','Fix an optic mismatch and confirm ECMP is restored'],
 setup,
 tasks:[
  {id:'label',title:'Find the dark fabric uplink on rsw001 and add DARK to its description',why:'Tagging the port (with the ticket or state) is how DC ops hand off to the field tech who swaps the module.',
   check:({board:b})=>{const ifs=net(b,'rsw001').ifaces??{};const dark=UPLINKS.filter(p=>linkProblem(b,'rsw001',p));const tagged=UPLINKS.filter(p=>/dark/i.test(ifs[p]?.description??''));
    if(dark.length&&!tagged.length)return fail('No rsw001 uplink is labelled DARK yet.');if(tagged.some(p=>!dark.includes(p)&&p!=='Fo7'))return fail('A healthy uplink is labelled DARK — check show interfaces status again.');return tagged.includes('Fo7')?pass():fail('The DARK label is not on the uplink that is down.');},
   hint:'show interfaces status → which uplink is down? sudo config interface description <port> "DARK …"',
   solution:[{device:'rsw001',mode:'cli',lines:['show interfaces status','show interfaces transceiver eeprom Ethernet144','sudo config interface description Ethernet144 "DARK to fsw003 optic mismatch"','sudo config save -y']}],focus:{device:'rsw001',port:'Fo7'}},
  {id:'optic',title:'Replace the 100G-CWDM4 in fsw003 Ethernet0 with a 200G-FR4 to match rsw001',why:'A 100G-CWDM4 (QSFP28) fits the QSFP56 cage but cannot talk to rsw001\'s 200G-FR4: both ends need the same optic and line rate.',
   check:({board:b})=>{const p=linkProblem(b,'rsw001','Fo7');return p?fail(p):pass();},hint:'show interfaces transceiver eeprom Ethernet0 on fsw003 shows the far end module type.',
   solution:[{device:'fsw003',mode:'cli',lines:['show interfaces transceiver eeprom Ethernet0']},{device:'fsw003',mode:'ui',lines:['Pull the CWDM4 module from fsw003 Ethernet0','Optics tray → drag a 200G-FR4 onto fsw003 Ethernet0']}],focus:{device:'fsw003',port:'Fo1'}},
  {id:'ecmp',title:'Verify rsw001 is back to 4 ECMP paths to rack 002 (10.2.1.0/24)',
   check:({board:b})=>{const n=hasRoute(b,'rsw001','10.2.1.0').length;return n===4?pass():fail(`rsw001 has ${n} path${n===1?'':'s'} to 10.2.1.0/24.`);},
   hint:'show ip route on rsw001.',solution:[{device:'rsw001',mode:'cli',lines:['show ip route','show ip bgp summary']}],focus:{device:'rsw001',port:'Fo7'}},
 ],
 debrief:'show interfaces status → show interfaces transceiver eeprom → fix → show ip route: the standard SONiC loop for a dark link.',
};
export const ui:Record<string,UiSolver>={optic:b=>seat(b,'fsw003','Fo1','FR4-200')};
export default {exercise,ui} satisfies ExerciseModule;
