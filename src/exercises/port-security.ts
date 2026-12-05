/* requires: (1) sticky MACs written into the config (net.ifaces[p].portSecurity.macs) so they show in
   running-config, and (2) `shutdown` / `no shutdown` (or errdisable recovery) clearing the runtime
   err-disabled state. Today the violation is detected but the port stays err-disabled forever.
   Listed in PENDING_EXERCISES until the model answer passes. */
import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,net,cableOn,reach,plug,unplug,type ExerciseModule,type UiSolver} from './kit.ts';

const cfg=(b:Parameters<typeof net>[0])=>net(b,'sw1').ifaces?.Cu1?.portSecurity;
const secRow=(rt:{portSecurity?:(b:never,d:string)=>{port:string;errDisabled:boolean;violations:number;current:number}[]},b:unknown)=>rt.portSecurity?.(b as never,'sw1').find(r=>/1\/0\/1$/.test(r.port));
export const exercise:Exercise={
 id:'port-security',title:'Port security: sticky MAC, violation and recovery',level:'Advanced',track:'Switching',minutes:20,
 summary:'Lock SW1 GigabitEthernet1/0/1 to PC1\'s MAC with sticky learning, watch a rogue laptop trigger a violation that err-disables the port, then recover it.',
 concept:'Port security limits which devices may use a switch port and shuts the port down when an unknown device appears.',
 objectives:['Enable port security with a maximum and a violation mode','Learn MAC addresses with sticky','Recognize err-disabled and recover the port'],
 setup:()=>board([dev('sw1','switch','SW1',580,180),host('pc1','PC1',360,440,'10.0.0.11'),host('pc2','PC2',800,440,'10.0.0.12'),host('lap','LAPTOP',580,540,'10.0.0.66')],
  [wire('h1','pc1','Cu1','sw1','Cu1','cat6-ethernet'),wire('h2','pc2','Cu1','sw1','Cu2','cat6-ethernet')]),
 tasks:[
  {id:'enable',title:'Enable port security on SW1 Gi1/0/1: maximum 1, sticky, violation shutdown',why:'Port security only works on static access ports; shutdown is the safest violation action.',
   check:({board:b})=>{const p=cfg(b);return problems([!p&&'Port security is not enabled on Gi1/0/1.',p&&p.max!==1&&'Maximum should be 1.',p&&!p.sticky&&'Sticky learning is off.',p&&p.violation!=='shutdown'&&'Violation mode should be shutdown.']);},
   hint:'switchport mode access → switchport port-security → maximum 1 → mac-address sticky → violation shutdown.',
   solution:[{device:'sw1',mode:'cli',lines:['configure terminal','interface GigabitEthernet1/0/1','switchport mode access','switchport port-security','switchport port-security maximum 1','switchport port-security mac-address sticky','switchport port-security violation shutdown','end']}],focus:{device:'sw1',port:'Cu1'}},
  {id:'learn',title:'Ping PC2 from PC1 so SW1 learns PC1\'s MAC as sticky',why:'Sticky MACs are written into running-config; save it to keep them after a reload.',
   check:({board:b})=>(cfg(b)?.macs?.length??0)>0?pass():fail('No sticky MAC is stored on Gi1/0/1 yet.'),hint:'Ping from PC1, then show port-security interface Gi1/0/1.',
   solution:[{device:'pc1',mode:'host',lines:['ping 10.0.0.12']},{device:'sw1',mode:'cli',lines:['show port-security interface GigabitEthernet1/0/1']}],focus:{device:'sw1',port:'Cu1'}},
  {id:'violate',title:'Plug LAPTOP into Gi1/0/1 in place of PC1 and ping PC2',why:'A second MAC exceeds maximum 1: the port goes err-disabled (amber LED, %PORT_SECURITY-2-PSECURE_VIOLATION).',
   check:({board:b,rt})=>{const r=secRow(rt as never,b);return r?.errDisabled||(r?.violations??0)>0?pass():fail('Gi1/0/1 is not err-disabled — has the laptop sent traffic on it?');},
   hint:'Unplug PC1, connect LAPTOP to Gi1/0/1, ping from LAPTOP.',
   solution:[{device:'lap',mode:'ui',lines:['Unplug PC1 from SW1 Gi1/0/1','Connect LAPTOP eth0 → SW1 GigabitEthernet1/0/1 (Cat6)']},{device:'lap',mode:'host',lines:['ping 10.0.0.12']}],focus:{device:'sw1',port:'Cu1'},ghost:{a:{device:'lap',port:'Cu1'},b:{device:'sw1',port:'Cu1'},type:'cat6-ethernet'}},
  {id:'recover',title:'Reconnect PC1 and recover Gi1/0/1 (shutdown, then no shutdown)',
   check:({board:b,rt})=>{const c=cableOn(b,'sw1','Cu1'),o=c&&(c.a.device==='sw1'?c.b:c.a);const r=secRow(rt as never,b);return problems([(r?.violations??0)===0&&'No violation has happened yet — do the previous step first.',o?.device!=='pc1'&&'PC1 is not back on Gi1/0/1.',r?.errDisabled&&'Gi1/0/1 is still err-disabled.',!r?.errDisabled&&!reach(b,'pc1','10.0.0.12')&&'PC1 cannot reach PC2.']);},
   hint:'show interfaces status err-disabled, fix the cause, then shutdown / no shutdown.',
   solution:[{device:'pc1',mode:'ui',lines:['Unplug LAPTOP and reconnect PC1 → SW1 GigabitEthernet1/0/1']},{device:'sw1',mode:'cli',lines:['configure terminal','interface GigabitEthernet1/0/1','shutdown','no shutdown','end']},{device:'pc1',mode:'host',lines:['ping 10.0.0.12']}],focus:{device:'sw1',port:'Cu1'},ghost:{a:{device:'pc1',port:'Cu1'},b:{device:'sw1',port:'Cu1'},type:'cat6-ethernet'}},
 ],
 debrief:'Port security ties a port to known MACs; err-disabled ports need the cause removed and a manual (or errdisable recovery) restart.',
};
export const ui:Record<string,UiSolver>={
 violate:b=>plug(unplug(b,'pc1','Cu1'),'lap','Cu1','sw1','Cu1','cat6-ethernet'),
 recover:b=>plug(unplug(b,'lap','Cu1'),'pc1','Cu1','sw1','Cu1','cat6-ethernet'),
};
export default {exercise,ui} satisfies ExerciseModule;
