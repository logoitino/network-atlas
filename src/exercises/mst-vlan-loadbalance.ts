import type {Exercise} from './types.ts';
import {board,dev,wire,pass,fail,problems,type ExerciseModule} from './kit.ts';
import {runLiveCli,initialCli} from '../manage.ts';

export const exercise:Exercise={
 id:'mst-vlan-loadbalance',title:'IEEE 802.1s Multiple Spanning Tree (MST) region & VLAN load balancing',level:'Advanced',track:'Switching',minutes:20,
 summary:'Join ACCESS-SW1 into the CCIE-CAMPUS MST region (revision 1: Instance 1 = VLANs 10,20; Instance 2 = VLAN 30) and pin DISTR-R1 as root for MST1 and DISTR-R2 as root for MST2.',
 concept:'Unlike PVST+ (which runs a separate STP state machine per VLAN), IEEE 802.1s MST maps hundreds of VLANs into just 2–3 instances. Switches share a region only when MST name, revision, and VLAN-to-instance table match byte-for-byte.',
 objectives:['Enable `spanning-tree mode mst` and match MST region name `CCIE-CAMPUS`, revision `1`, instance 1 (`10,20`) and instance 2 (`30`) on ACCESS-SW1','Set DISTR-R1 priority 24576 for MST instance 1 and DISTR-R2 priority 24576 for MST instance 2'],
 setup:()=>{
  let b=board([
   dev('d1','switch','DISTR-R1',320,160,{modelKey:'c9300-48p',optics:{Fo1:'SR',Fo2:'SR'},portProfiles:{Fo1:{mode:'trunk',allowed:[10,20,30]},Fo2:{mode:'trunk',allowed:[10,20,30]}},net:{vlans:{'10':'USERS','20':'VOICE','30':'SERVERS'}}}),
   dev('d2','switch','DISTR-R2',680,160,{modelKey:'c9300-48p',optics:{Fo1:'SR',Fo2:'SR'},portProfiles:{Fo1:{mode:'trunk',allowed:[10,20,30]},Fo2:{mode:'trunk',allowed:[10,20,30]}},net:{vlans:{'10':'USERS','20':'VOICE','30':'SERVERS'}}}),
   dev('sw1','switch','ACCESS-SW1',500,360,{modelKey:'c9300-48p',optics:{Fo1:'SR',Fo2:'SR'},portProfiles:{Fo1:{mode:'trunk',allowed:[10,20,30]},Fo2:{mode:'trunk',allowed:[10,20,30]}},net:{vlans:{'10':'USERS','20':'VOICE','30':'SERVERS'}}}),
  ],[
   wire('w1','d1','Fo1','d2','Fo1','om4-lc-lc'),
   wire('w2','sw1','Fo1','d1','Fo2','om4-lc-lc'),
   wire('w3','sw1','Fo2','d2','Fo2','om4-lc-lc'),
  ]);
  for(const id of ['d1','d2']){
   let s=initialCli;
   for(const l of ['configure terminal','spanning-tree mode mst','spanning-tree mst configuration','name CCIE-CAMPUS','revision 1','instance 1 vlan 10,20','instance 2 vlan 30','end']){const r=runLiveCli(b,id,s,l);b=r.board;s=r.session;}
  }
  return b;
 },
 tasks:[
  {id:'mst-reg',title:'Switch ACCESS-SW1 to `spanning-tree mode mst` with region `CCIE-CAMPUS`, revision `1`, instance 1 (`10,20`), and instance 2 (`30`)',
   why:'If ACCESS-SW1 has a different MST name, revision, or VLAN map, it treats DISTR-R1/R2 as an external CST boundary and cannot load-balance per instance.',
   check:({board:b})=>{
    const d=b.devices.find(x=>x.id==='sw1')?.net as {stp?:{mode?:string};mst?:{name?:string;revision?:number;instances?:Record<string,number[]>}}|undefined;
    const i1=(d?.mst?.instances?.['1']??[]).slice().sort((a,z)=>a-z).join(',');
    const i2=(d?.mst?.instances?.['2']??[]).join(',');
    return d?.stp?.mode==='mst'&&d?.mst?.name==='CCIE-CAMPUS'&&d?.mst?.revision===1&&i1==='10,20'&&i2==='30'
     ?pass()
     :fail('Configure spanning-tree mode mst and spanning-tree mst configuration (name CCIE-CAMPUS, revision 1, instance 1 vlan 10,20, instance 2 vlan 30) on ACCESS-SW1.');
   },
   hint:'On ACCESS-SW1: spanning-tree mode mst → spanning-tree mst configuration → name CCIE-CAMPUS → revision 1 → instance 1 vlan 10,20 → instance 2 vlan 30.',
   solution:[{device:'sw1',mode:'cli',lines:['configure terminal','spanning-tree mode mst','spanning-tree mst configuration','name CCIE-CAMPUS','revision 1','instance 1 vlan 10,20','instance 2 vlan 30','end']}],
   focus:{device:'sw1'}},
  {id:'mst-roots',title:'Set `spanning-tree mst 1 priority 24576` on DISTR-R1 and `spanning-tree mst 2 priority 24576` on DISTR-R2',
   why:'Aligning MST1 root with HSRP Active on DISTR-R1 (VLANs 10/20) and MST2 root with HSRP Active on DISTR-R2 (VLAN 30) prevents suboptimal L2 tromboning.',
   check:({board:b})=>{
    const p1=(b.devices.find(x=>x.id==='d1')?.net as {mst?:{priority?:Record<string,number>}})?.mst?.priority?.['1'];
    const p2=(b.devices.find(x=>x.id==='d2')?.net as {mst?:{priority?:Record<string,number>}})?.mst?.priority?.['2'];
    return problems([
     p1!==24576&&'Set spanning-tree mst 1 priority 24576 on DISTR-R1.',
     p2!==24576&&'Set spanning-tree mst 2 priority 24576 on DISTR-R2.',
    ]);
   },
   hint:'On DISTR-R1: spanning-tree mst 1 priority 24576 → spanning-tree mst 2 priority 28672; on DISTR-R2: spanning-tree mst 2 priority 24576.',
   solution:[
    {device:'d1',mode:'cli',lines:['configure terminal','spanning-tree mst 1 priority 24576','end']},
    {device:'d2',mode:'cli',lines:['configure terminal','spanning-tree mst 2 priority 24576','end']},
   ],
   focus:{device:'d1'}},
 ],
 debrief:'All three switches share MST region CCIE-CAMPUS (revision 1), with MST1 rooted on DISTR-R1 and MST2 rooted on DISTR-R2.',
};
export default {exercise} satisfies ExerciseModule;
