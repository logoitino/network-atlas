import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,D,patch,type ExerciseModule,type UiSolver} from './kit.ts';
import {psuPair} from '../hardware.ts';
import {ledState,hwStatus} from '../anatomy.ts';
import type {Board} from '../board.ts';

const hw=(b:Board)=>D(b,'sw1')?.hw??{};
export const exercise:Exercise={
 id:'meet-your-switch',title:'Meet your switch',level:'Starter',track:'Cabling',minutes:8,
 summary:'Get to know a Catalyst 9300 by touching it: power it up, add the redundant power supply, light the blue beacon so a colleague can find it, and clear the fault the SYST LED is reporting.',
 concept:'A switch is a box of ports, power supplies, fans and status lights; LEDs tell you its health before you ever type a command.',
 objectives:['Find the power, PSU bays, fan trays, console and data ports','Understand redundant (1+1) power','Read the SYST and port LEDs'],
 setup:()=>board([dev('sw1','switch','SW1',580,240,{power:false,psus:[true,false],hw:{fans:[{slot:2,installed:true,failed:true}]}}),host('pc1','PC1',360,440,'192.168.1.11')],[wire('c1','pc1','Cu1','sw1','Cu1','cat6-ethernet')]),
 tasks:[
  {id:'power',title:'Power on SW1',why:'The power switch (or plugging in a PSU cord) starts the boot; the SYST LED blinks green while it loads.',
   check:({board:b})=>D(b,'sw1')?.power?pass():fail('SW1 is off.'),hint:'Rear of the chassis → power.',solution:[{device:'sw1',mode:'ui',lines:['Select SW1 → press the power button']}],focus:{device:'sw1'}},
  {id:'psu2',title:'Insert the second power supply (PSU 2)',why:'With two PSUs on separate feeds, one can fail or be unplugged without the switch going down.',
   check:({board:b})=>{const d=D(b,'sw1');return d&&hwStatus(d).redundant?pass():fail(d&&psuPair(d)[1]?'PSU 2 is seated but power is not redundant yet.':'PSU 2 bay is empty.');},hint:'Rear view → PSU bay 2 → insert.',solution:[{device:'sw1',mode:'ui',lines:['Rear view → seat PSU 2']}],focus:{device:'sw1'}},
  {id:'beacon',title:'Turn on the blue beacon LED so the field tech can find SW1',why:'In a room of identical racks, the beacon (locator) LED marks the exact chassis to touch.',
   check:({board:b})=>hw(b).beacon?pass():fail('The beacon LED is off.'),hint:'Front view → press the BEACON button (or Hardware → Beacon).',solution:[{device:'sw1',mode:'ui',lines:['Front panel → press the blue BEACON button']}],focus:{device:'sw1'}},
  {id:'fan',title:'Replace failed fan tray 2 so the SYST LED turns solid green',why:'SYST amber means a hardware fault. Here fan tray 2 has failed: hot-swap it while the switch runs, then SYST goes green.',
   check:({board:b})=>{const d=D(b,'sw1');if(!d)return fail('SW1 is missing.');const st=hwStatus(d),l=ledState(b,d,'SYST'),bad=st.fans.filter(f=>!f.ok).map(f=>f.slot);
    return problems([!d.power&&'SW1 is powered off — the LEDs are dark.',bad.length>0&&`Fan tray ${bad.join(', ')} has failed — replace it.`,!st.redundant&&'PSU 2 is not installed, so power is not redundant.',l.look!=='solid green'&&`SYST is ${l.look} (${l.meaning}); it should be solid green.`]);},
   hint:'Rear view → fan tray 2 shows a red/amber LED → replace it, then check SYST on the front.',solution:[{device:'sw1',mode:'ui',lines:['Rear view → pull failed fan tray 2 and insert a new one','Front view → SYST is now solid green']},{device:'sw1',mode:'cli',lines:['show environment']}],focus:{device:'sw1'}},
 ],
 debrief:'You powered SW1, made its power redundant, flagged it with the beacon and read its health from the LEDs.',
};
export const ui:Record<string,UiSolver>={
 power:b=>patch(b,'sw1',d=>({...d,power:true})),
 psu2:b=>patch(b,'sw1',d=>({...d,psus:[true,true]})),
 beacon:b=>patch(b,'sw1',d=>({...d,hw:{...d.hw,beacon:true}})),
 fan:b=>patch(b,'sw1',d=>({...d,hw:{...d.hw,fans:(d.hw?.fans??[]).map(f=>f.slot===2?{slot:2,installed:true}:f)}})),
};
export default {exercise,ui} satisfies ExerciseModule;
