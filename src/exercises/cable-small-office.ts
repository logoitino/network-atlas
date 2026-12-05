import type {Exercise} from './types.ts';
import {board,dev,host,pass,fail,problems,cableOn,linkProblem,plug,patch,D,type ExerciseModule,type UiSolver} from './kit.ts';

const COPPER=new Set(['cat6-ethernet','cat6a-ethernet']);
function copperRun(b:Parameters<typeof cableOn>[0],pc:string,port:string,label:string){
 const c=cableOn(b,pc,'Cu1');
 if(!c)return fail(`${label} eth0 has no cable yet.`);
 const other=c.a.device===pc?c.b:c.a;
 if(other.device!=='sw1'||other.port!==port)return fail(`${label} is cabled, but not to SW1 ${port==='Cu1'?'GigabitEthernet1/0/1':'GigabitEthernet1/0/2'}.`);
 if(!c.type||!COPPER.has(c.type))return fail(`${label} needs a Cat6/Cat6A straight-through copper patch cable.`);
 return pass();
}

export const exercise:Exercise={
 id:'cable-small-office',title:'Cable a small office',level:'Starter',track:'Cabling',minutes:10,
 summary:'Patch two desktops into an access switch, run a multimode fiber uplink to the router and bring the switch up so every link light turns green.',
 concept:'Every link needs the right cable at both ends: copper for RJ-45 ports, fiber with matching optics for transceiver cages.',
 objectives:['Pick copper (Cat6) for RJ-45 host ports and multimode fiber with SR optics for a short 10G uplink','Read real port names (GigabitEthernet1/0/1, TenGigabitEthernet1/1/1)','Use power and link LEDs to confirm Layer 1'],
 setup:()=>board([
  dev('r1','router','R1',560,110),
  dev('sw1','switch','SW1',560,300,{power:false}),
  host('pc1','PC1',360,480,'192.168.1.11','255.255.255.0','192.168.1.1'),
  host('pc2','PC2',760,480,'192.168.1.12','255.255.255.0','192.168.1.1'),
 ]),
 tasks:[
  {id:'pc1',title:'Connect PC1 eth0 to SW1 GigabitEthernet1/0/1 with a Cat6 patch cable',why:'Desktop NICs and Catalyst access ports are RJ-45 copper; a straight-through Cat6 cable joins a host to a switch (Auto-MDIX handles the rest).',
   check:({board:b})=>copperRun(b,'pc1','Cu1','PC1'),hint:'Open the cable tray, pick Copper Straight-Through (Cat6), click PC1 eth0, then SW1 Gi1/0/1.',
   solution:[{device:'pc1',mode:'ui',lines:['Pick Cat6 Ethernet from the cable tray','Click PC1 → eth0, then SW1 → GigabitEthernet1/0/1']}],focus:{device:'sw1',port:'Cu1'},ghost:{a:{device:'pc1',port:'Cu1'},b:{device:'sw1',port:'Cu1'},type:'cat6-ethernet'}},
  {id:'pc2',title:'Connect PC2 eth0 to SW1 GigabitEthernet1/0/2 with a Cat6 patch cable',why:'Every host gets its own switch port — the switch, not a shared hub, separates their collision domains.',
   check:({board:b})=>copperRun(b,'pc2','Cu2','PC2'),hint:'Same as PC1, but use SW1 Gi1/0/2.',
   solution:[{device:'pc2',mode:'ui',lines:['Pick Cat6 Ethernet from the cable tray','Click PC2 → eth0, then SW1 → GigabitEthernet1/0/2']}],focus:{device:'sw1',port:'Cu2'},ghost:{a:{device:'pc2',port:'Cu1'},b:{device:'sw1',port:'Cu2'},type:'cat6-ethernet'}},
  {id:'uplink',title:'Run the uplink SW1 TenGigabitEthernet1/1/1 → R1 TenGigabitEthernet0/0/4 over OM4 fiber',why:'10G SFP+ cages take optics, not RJ-45. A short in-room run uses OM4 multimode with 10GBASE-SR at both ends.',
   check:({board:b})=>{const c=cableOn(b,'sw1','Fo1');if(!c)return fail('SW1 Te1/1/1 has no cable yet.');const o=c.a.device==='sw1'?c.b:c.a;
    if(o.device!=='r1'||o.port!=='Fo1')return fail('SW1 Te1/1/1 must go to R1 TenGigabitEthernet0/0/4.');if(c.type!=='om4-lc-lc')return fail(`Use OM4 multimode duplex LC (with SR optics); this is ${c.type??'an untyped cable'}.`);return pass();},
   hint:'Pick OM4 LC-LC; the tray seats 10G-SR optics in both cages for you.',
   solution:[{device:'sw1',mode:'ui',lines:['Pick OM4 LC–LC fiber from the cable tray (SR optics are seated automatically)','Click SW1 → TenGigabitEthernet1/1/1, then R1 → TenGigabitEthernet0/0/4']}],focus:{device:'sw1',port:'Fo1'},ghost:{a:{device:'sw1',port:'Fo1'},b:{device:'r1',port:'Fo1'},type:'om4-lc-lc'}},
  {id:'power',title:'Power on SW1',why:'A switch with no power has no link on any port — always check the SYST/power LED first.',
   check:({board:b})=>D(b,'sw1')?.power?pass():fail('SW1 is still powered off.'),hint:'Select SW1 and press its power button (or Toolbox → Devices → Power).',
   solution:[{device:'sw1',mode:'ui',lines:['Select SW1 and switch the power on']}],focus:{device:'sw1'}},
  {id:'lights',title:'Confirm link lights on all three links',why:'Green link LEDs at both ends mean Layer 1 is good: right cable, matching optics, both ends powered and not shut.',
   check:({board:b})=>problems([linkProblem(b,'sw1','Cu1'),linkProblem(b,'sw1','Cu2'),linkProblem(b,'sw1','Fo1')]),
   hint:'Any amber/dark port? Check power and that the fiber has SR optics at both ends.',
   solution:[{device:'sw1',mode:'cli',lines:['show interfaces status']}],focus:{device:'sw1',port:'Fo1'}},
 ],
 debrief:'Layer 1 done: copper for RJ-45 hosts, OM4 + SR for the short 10G uplink, power before link. Next: give SW1 an identity and secure it.',
};
export const ui:Record<string,UiSolver>={
 pc1:b=>plug(b,'pc1','Cu1','sw1','Cu1','cat6-ethernet'),
 pc2:b=>plug(b,'pc2','Cu1','sw1','Cu2','cat6-ethernet'),
 uplink:b=>plug(b,'sw1','Fo1','r1','Fo1','om4-lc-lc'),
 power:b=>patch(b,'sw1',d=>({...d,power:true})),
};
export default {exercise,ui} satisfies ExerciseModule;
