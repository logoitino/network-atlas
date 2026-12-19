import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,reach,type ExerciseModule} from './kit.ts';

const M24='255.255.255.0',P30='255.255.255.252';
export const exercise:Exercise={
 id:'bgp-te-rr',title:'BGP route reflectors, next-hop-self & local-preference TE',level:'Advanced',track:'Routing',minutes:25,
 summary:'Eliminate the iBGP full-mesh requirement in AS 65010 with a Route Reflector (RR-1), rewrite eBGP next hops with next-hop-self, and steer outbound internet traffic through ISP-A using LOCAL_PREF 200.',
 concept:'iBGP split-horizon forbids re-advertising routes learned from one iBGP peer to another unless the router is a Route Reflector. Inside your AS, higher LOCAL_PREF (default 100) wins outbound path selection across all routers.',
 objectives:['Configure RR-1 with route-reflector-client toward EDGE-A and EDGE-B','Set next-hop-self on EDGE-A so internal routers can resolve external BGP next hops','Apply an inbound route-map setting local-preference 200 from ISP-A'],
 setup:()=>board([
  host('lanpc','CORP-PC1',114,300,'10.20.0.10',M24,'10.20.0.1'),
  dev('rr1','router','RR-1',302,300,{net:{ifaces:{Cu1:{ip:'10.20.0.1',mask:M24},Cu2:{ip:'10.20.1.1',mask:P30},Fo1:{ip:'10.20.2.1',mask:P30}},ospf:{pid:1,routerId:'10.0.0.1',networks:[{net:'10.20.0.0',wildcard:'0.0.255.255',area:0}]},bgp:{asn:65010,routerId:'10.0.0.1',neighbors:[{ip:'10.20.1.2',remoteAs:65010},{ip:'10.20.2.2',remoteAs:65010}],networks:[{prefix:'10.20.0.0',mask:M24}]}}}),
  dev('edgea','router','EDGE-A',518,160,{net:{ifaces:{Cu1:{ip:'10.20.1.2',mask:P30},Cu2:{ip:'198.51.100.2',mask:P30}},ospf:{pid:1,routerId:'10.0.0.2',networks:[{net:'10.20.1.0',wildcard:'0.0.0.3',area:0}]},bgp:{asn:65010,routerId:'10.0.0.2',neighbors:[{ip:'10.20.1.1',remoteAs:65010},{ip:'198.51.100.1',remoteAs:65100}],networks:[]}}}),
  dev('edgeb','router','EDGE-B',518,440,{net:{ifaces:{Fo1:{ip:'10.20.2.2',mask:P30},Cu1:{ip:'203.0.113.2',mask:P30}},ospf:{pid:1,routerId:'10.0.0.3',networks:[{net:'10.20.2.0',wildcard:'0.0.0.3',area:0}]},bgp:{asn:65010,routerId:'10.0.0.3',neighbors:[{ip:'10.20.2.1',remoteAs:65010},{ip:'203.0.113.1',remoteAs:65200}],networks:[]}}}),
  dev('ispa','router','ISP-A',734,160,{net:{ifaces:{Cu1:{ip:'198.51.100.1',mask:P30},Cu2:{ip:'198.18.0.1',mask:M24}},bgp:{asn:65100,routerId:'198.51.100.1',neighbors:[{ip:'198.51.100.2',remoteAs:65010}],networks:[{prefix:'198.18.0.0',mask:M24}]}}}),
  dev('ispb','router','ISP-B',734,440,{net:{ifaces:{Cu1:{ip:'203.0.113.1',mask:P30},Cu2:{ip:'198.18.0.2',mask:M24}},bgp:{asn:65200,routerId:'203.0.113.1',neighbors:[{ip:'203.0.113.2',remoteAs:65010}],networks:[{prefix:'198.18.0.0',mask:M24}]}}}),
  dev('swisp','switch','IXP-SW',878,300,{modelKey:'c9300-48p'}),
  host('pub','CLOUD-APP',1000,300,'198.18.0.50',M24,'198.18.0.1'),
 ],[
  wire('w1','lanpc','Cu1','rr1','Cu1','cat6-ethernet'),
  wire('w2','rr1','Cu2','edgea','Cu1','cat6-ethernet'),
  wire('w3','rr1','Fo1','edgeb','Fo1','om4-lc-lc'),
  wire('w4','edgea','Cu2','ispa','Cu1','cat6-ethernet'),
  wire('w5','edgeb','Cu1','ispb','Cu1','cat6-ethernet'),
  wire('w6','ispa','Cu2','swisp','Cu1','cat6-ethernet'),
  wire('w7','ispb','Cu2','swisp','Cu2','cat6-ethernet'),
  wire('w8','swisp','Cu3','pub','Cu1','cat6-ethernet'),
 ]),
 tasks:[
  {id:'rr-clients',title:'Configure RR-1 as an iBGP Route Reflector for EDGE-A (10.20.1.2) and EDGE-B (10.20.2.2)',
   why:'RR-1 reflects iBGP routes between EDGE-A and EDGE-B so they do not need a direct iBGP session to each other.',
   check:({board:b})=>{const nbs=(b.devices.find(d=>d.id==='rr1')?.net?.bgp?.neighbors??[]) as {ip:string;routeReflectorClient?:boolean}[];return nbs.filter(x=>x.routeReflectorClient).length>=2?pass():fail('Mark both 10.20.1.2 and 10.20.2.2 as route-reflector-client under router bgp 65010 on RR-1.');},
   hint:'On RR-1: router bgp 65010 → neighbor 10.20.1.2 route-reflector-client → neighbor 10.20.2.2 route-reflector-client.',
   solution:[{device:'rr1',mode:'cli',lines:['configure terminal','router bgp 65010','neighbor 10.20.1.2 route-reflector-client','neighbor 10.20.2.2 route-reflector-client','end']}],
   focus:{device:'rr1'}},
  {id:'nhs',title:'Configure next-hop-self toward RR-1 (10.20.1.1 / 10.20.2.1) on both EDGE-A and EDGE-B',
   why:'eBGP routes keep the external provider IP as next-hop by default; next-hop-self rewrites it to the border router IP known in OSPF.',
   check:({board:b})=>{const a=(b.devices.find(d=>d.id==='edgea')?.net?.bgp?.neighbors??[]) as {ip:string;nextHopSelf?:boolean}[];const z=(b.devices.find(d=>d.id==='edgeb')?.net?.bgp?.neighbors??[]) as {ip:string;nextHopSelf?:boolean}[];return a.some(x=>x.ip==='10.20.1.1'&&x.nextHopSelf)&&z.some(x=>x.ip==='10.20.2.1'&&x.nextHopSelf)?pass():fail('Set neighbor 10.20.1.1 next-hop-self on EDGE-A and neighbor 10.20.2.1 next-hop-self on EDGE-B.');},
   hint:'On EDGE-A: router bgp 65010 → neighbor 10.20.1.1 next-hop-self. On EDGE-B: router bgp 65010 → neighbor 10.20.2.1 next-hop-self.',
   solution:[
    {device:'edgea',mode:'cli',lines:['configure terminal','router bgp 65010','neighbor 10.20.1.1 next-hop-self','end']},
    {device:'edgeb',mode:'cli',lines:['configure terminal','router bgp 65010','neighbor 10.20.2.1 next-hop-self','end']},
   ],
   focus:{device:'edgea'}},
  {id:'locpref',title:'Set local-preference 200 inbound from ISP-A (198.51.100.1) on EDGE-A and verify CORP-PC1 reaches CLOUD-APP via EDGE-A',
   why:'Higher LOCAL_PREF (200 > default 100) makes every router in AS 65010 prefer EDGE-A for outbound traffic.',
   check:({board:b,rt})=>{
    const best=rt.bgpTable?.(b,'rr1').find(r=>r.prefix==='198.18.0.0')?.paths.find(p=>p.best);
    return problems([
     best?.localPref!==200&&`RR-1 best path to 198.18.0.0/24 has local-pref ${best?.localPref??100}, expected 200 via EDGE-A.`,
     !reach(b,'lanpc','198.18.0.50')&&'CORP-PC1 cannot reach CLOUD-APP (198.18.0.50) yet.',
    ]);
   },
   hint:'On EDGE-A: route-map PREFER-ISPA permit 10 → set local-preference 200 → exit → router bgp 65010 → neighbor 198.51.100.1 route-map PREFER-ISPA in.',
   solution:[{device:'edgea',mode:'cli',lines:['configure terminal','route-map PREFER-ISPA permit 10','set local-preference 200','exit','router bgp 65010','neighbor 198.51.100.1 route-map PREFER-ISPA in','end']}],
   focus:{device:'edgea'}},
 ],
 debrief:'With Route Reflection, next-hop-self, and LOCAL_PREF 200, AS 65010 steers outbound traffic deterministically over ISP-A while keeping ISP-B hot for automatic failover.',
};
export default {exercise} satisfies ExerciseModule;
