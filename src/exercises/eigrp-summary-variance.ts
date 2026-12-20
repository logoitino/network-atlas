import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,hasRoute,reach,runCfg,type ExerciseModule} from './kit.ts';
import {runLiveCli,initialCli} from '../manage.ts';

const M24='255.255.255.0',P30='255.255.255.252';
export const exercise:Exercise={
 id:'eigrp-summary-variance',title:'EIGRP AS 100: manual summarization & passive access interfaces',level:'Advanced',track:'Routing',minutes:20,
 summary:'Optimize EIGRP AS 100 on DISTR-R1 by suppressing unnecessary Hellos toward host LANs (`passive-interface`) and summarizing contiguous branch subnets (`10.16.0.0/22`) toward DISTR-R2.',
 concept:'In EIGRP AS 100, `passive-interface` stops Hellos on end-user VLANs (preventing rogue EIGRP peering while still advertising the subnet), and `ip summary-address eigrp 100 10.16.0.0 255.255.252.0` bounds EIGRP SIA query scope to a single /22 summary.',
 objectives:['Enable EIGRP AS 100 on DISTR-R1 for 10.16.0.0/22 and 10.1.12.0/30 with `passive-interface Gi0/0/0`','Summarize 10.16.0.0/24..10.16.3.0/24 into `10.16.0.0 255.255.252.0` outbound on Gi0/0/1 toward DISTR-R2'],
 setup:()=>{
  let b=board([
   host('pc1','PC1',100,280,'10.16.0.10',M24,'10.16.0.1'),
   dev('d1','router','DISTR-R1',360,280,{modelKey:'c8300-2n2s-4t2x',net:{loopbacks:{'1':{ip:'10.16.1.1',mask:M24},'2':{ip:'10.16.2.1',mask:M24},'3':{ip:'10.16.3.1',mask:M24}},ifaces:{Cu1:{ip:'10.16.0.1',mask:M24},Cu2:{ip:'10.1.12.1',mask:P30}}}}),
   dev('d2','router','DISTR-R2',680,280,{modelKey:'c8300-2n2s-4t2x',net:{ifaces:{Cu1:{ip:'10.1.12.2',mask:P30},Cu2:{ip:'10.30.30.1',mask:M24}}}}),
   host('srv','Linux-Server',900,280,'10.30.30.10',M24,'10.30.30.1'),
  ],[
   wire('w1','pc1','Cu1','d1','Cu1','cat6-ethernet'),
   wire('w2','d1','Cu2','d2','Cu1','cat6-ethernet'),
   wire('w3','d2','Cu2','srv','Cu1','cat6-ethernet'),
  ]);
  let s=initialCli;
  for(const l of ['configure terminal','router eigrp 100','no auto-summary','passive-interface Gi0/0/1','network 10.1.12.0 0.0.0.3','network 10.30.30.0 0.0.0.255','end']){const r=runLiveCli(b,'d2',s,l);b=r.board;s=r.session;}
  return b;
 },
 tasks:[
  {id:'eigrp-as100',title:'Configure `router eigrp 100` on DISTR-R1 (`passive-interface Gi0/0/0`, advertise `10.16.0.0 0.0.3.255` and `10.1.12.0 0.0.0.3`)',
   why:'Marking Gi0/0/0 passive hardens the access LAN against spoofed EIGRP neighbors while advertising 10.16.0.0–10.16.3.0.',
   check:({board:b})=>{
    const cfg=runCfg(b,'d1');
    return problems([
     !/passive-interface (?:Gi|GigabitEthernet)0\/0\/0/.test(cfg)&&'Set passive-interface Gi0/0/0 under router eigrp 100 on DISTR-R1.',
     !reach(b,'pc1','10.30.30.10')&&'PC1 (10.16.0.10) cannot reach Linux-Server (10.30.30.10) via EIGRP 100 yet.',
    ]);
   },
   hint:'On DISTR-R1: router eigrp 100 → passive-interface Gi0/0/0 → network 10.16.0.0 0.0.3.255 → network 10.1.12.0 0.0.0.3.',
   solution:[{device:'d1',mode:'cli',lines:['configure terminal','router eigrp 100','passive-interface Gi0/0/0','network 10.16.0.0 0.0.3.255','network 10.1.12.0 0.0.0.3','end']}],
   focus:{device:'d1'}},
  {id:'eigrp-sum',title:'Summarize the four /24s into `ip summary-address eigrp 100 10.16.0.0 255.255.252.0` on DISTR-R1 Gi0/0/1',
   why:'Manual EIGRP interface summarization replaces four /24 entries in DISTR-R2\'s RIB with one /22 D route and installs a local Null0 discard route on DISTR-R1.',
   check:({board:b})=>hasRoute(b,'d2','10.16.0.0',['D']).some(r=>r.mask==='255.255.252.0')?pass():fail('DISTR-R2 does not have the /22 summary route 10.16.0.0/22 yet — apply ip summary-address eigrp 100 10.16.0.0 255.255.252.0 on Gi0/0/1.'),
   hint:'On DISTR-R1: interface Gi0/0/1 → ip summary-address eigrp 100 10.16.0.0 255.255.252.0.',
   solution:[{device:'d1',mode:'cli',lines:['configure terminal','interface Gi0/0/1','ip summary-address eigrp 100 10.16.0.0 255.255.252.0','end']}],
   focus:{device:'d1',port:'Cu2'}},
 ],
 debrief:'DISTR-R2 now learns one clean 10.16.0.0/22 EIGRP summary route (stopping EIGRP queries at DISTR-R1) while PC1 reaches Linux-Server end to end.',
};
export default {exercise} satisfies ExerciseModule;
