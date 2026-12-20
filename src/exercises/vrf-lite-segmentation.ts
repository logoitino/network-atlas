import type {Exercise} from './types.ts';
import {board,dev,host,wire,problems,reach,type ExerciseModule} from './kit.ts';

const M24='255.255.255.0';
export const exercise:Exercise={
 id:'vrf-lite-segmentation',title:'Enterprise VRF-Lite multi-tenant routing table isolation',level:'Advanced',track:'Routing',minutes:20,
 summary:'Isolate Corporate (VRF CORP) and Contractor/Guest (VRF GUEST) subnets on a single router DISTR-R4 so CORP hosts reach CORP servers while Guest hosts are completely isolated without ACLs.',
 concept:'VRF-Lite partitions one router into separate RIB and ARP tables (`show ip route vrf CORP`), isolating tenants without ACLs.',
 objectives:['Create `vrf definition CORP` and `vrf definition GUEST` (with `address-family ipv4`) on DISTR-R4','Bind Gi0/0/0 (10.10.10.1/24) and Gi0/0/1 (10.30.30.1/24) to VRF CORP, and Gi0/0/2 (10.99.99.1/24) to VRF GUEST','Verify CORP-PC reaches CORP-SRV while GUEST-PC cannot reach CORP-SRV'],
 setup:()=>board([
  host('cpc','CORP-PC',110,180,'10.10.10.10',M24,'10.10.10.1'),
  host('csrv','CORP-SRV',860,180,'10.30.30.10',M24,'10.30.30.1'),
  host('gpc','GUEST-PC',500,440,'10.99.99.10',M24,'10.99.99.1'),
  dev('r4','router','DISTR-R4',500,220,{modelKey:'c8300-2n2s-4t2x',net:{ifaces:{Cu1:{ip:'10.10.10.1',mask:M24},Cu2:{ip:'10.30.30.1',mask:M24},Cu3:{ip:'10.99.99.1',mask:M24}}}}),
 ],[
  wire('w1','cpc','Cu1','r4','Cu1','cat6-ethernet'),
  wire('w2','csrv','Cu1','r4','Cu2','cat6-ethernet'),
  wire('w3','gpc','Cu1','r4','Cu3','cat6-ethernet'),
 ]),
 tasks:[
  {id:'vrfs',title:'Define VRFs `CORP` and `GUEST` on DISTR-R4, bind Gi0/0/0 & Gi0/0/1 to `CORP`, and bind Gi0/0/2 to `GUEST` (re-applying each IPv4 address)',
   why:'Right now all three interfaces sit in the global routing table, allowing GUEST-PC (10.99.99.10) to ping CORP-SRV (10.30.30.10)!',
   check:({board:b})=>{
    const n=b.devices.find(d=>d.id==='r4')?.net;
    return problems([
     n?.ifaces?.Cu1?.vrf!=='CORP'&&'Gi0/0/0 is not in VRF CORP.',
     n?.ifaces?.Cu2?.vrf!=='CORP'&&'Gi0/0/1 is not in VRF CORP.',
     n?.ifaces?.Cu3?.vrf!=='GUEST'&&'Gi0/0/2 is not in VRF GUEST.',
     !reach(b,'cpc','10.30.30.10')&&'CORP-PC (10.10.10.10) cannot reach CORP-SRV (10.30.30.10) inside VRF CORP.',
     reach(b,'gpc','10.30.30.10')&&'GUEST-PC can still reach CORP-SRV — isolate Gi0/0/2 in VRF GUEST.',
    ]);
   },
   hint:'vrf definition CORP → address-family ipv4 → exit-address-family → exit → vrf definition GUEST → address-family ipv4 → exit-address-family → exit → interface Gi0/0/0 → vrf forwarding CORP → ip address 10.10.10.1 255.255.255.0 → interface Gi0/0/1 → vrf forwarding CORP → ip address 10.30.30.1 255.255.255.0 → interface Gi0/0/2 → vrf forwarding GUEST → ip address 10.99.99.1 255.255.255.0.',
   solution:[{device:'r4',mode:'cli',lines:['configure terminal','vrf definition CORP','address-family ipv4','exit-address-family','exit','vrf definition GUEST','address-family ipv4','exit-address-family','exit','interface Gi0/0/0','vrf forwarding CORP','ip address 10.10.10.1 255.255.255.0','no shutdown','exit','interface Gi0/0/1','vrf forwarding CORP','ip address 10.30.30.1 255.255.255.0','no shutdown','exit','interface Gi0/0/2','vrf forwarding GUEST','ip address 10.99.99.1 255.255.255.0','no shutdown','end']}],
   focus:{device:'r4'}},
 ],
 debrief:'VRF CORP and VRF GUEST now maintain completely separate RIB and ARP tables on DISTR-R4 — CORP-PC reaches CORP-SRV while GUEST-PC has zero route to corporate subnets.',
};
export default {exercise} satisfies ExerciseModule;
