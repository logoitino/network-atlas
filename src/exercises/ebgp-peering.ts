import type {Exercise} from './types.ts';
import {board,dev,wire,pass,fail,problems,net,hasRoute,reach,type ExerciseModule} from './kit.ts';
import {bgpNeighbors} from '../net/engine.ts';

const M24='255.255.255.0',P30='255.255.255.252';
export const exercise:Exercise={
 id:'ebgp-peering',title:'eBGP peering and prefix advertisement',level:'Advanced',track:'Routing',minutes:20,
 summary:'Your enterprise edge router (AS 65001) links to an ISP (AS 65100) over a /30 WAN transit. Bring up an eBGP session, advertise your 10.10.0.0/24 LAN, and verify end-to-end reachability to the ISP test server.',
 concept:'BGP (RFC 4271) exchanges IP prefixes between independent Autonomous Systems over TCP port 179. Unlike IGPs (OSPF/EIGRP), BGP advertises only prefixes explicitly configured with a network statement (or redistributed) that already exist in the routing table.',
 objectives:['Configure router bgp 65001 with an explicit router-id and eBGP neighbor','Advertise the enterprise 10.10.0.0/24 prefix into BGP','Verify Established peering, learned ISP prefix 198.51.100.0/24, and host-to-host ping'],
 setup:()=>board([
  dev('pc1','workstation','PC1',150,300,{net:{host:{mode:'static',ip:'10.10.0.10',mask:M24,gateway:'10.10.0.1'}}}),
  dev('edge1','router','EDGE-1',420,300,{net:{ifaces:{Cu1:{ip:'10.10.0.1',mask:M24},Cu2:{ip:'203.0.113.1',mask:P30}}}}),
  dev('isp1','router','ISP-1',760,300,{net:{ifaces:{Cu1:{ip:'203.0.113.2',mask:P30},Cu2:{ip:'198.51.100.1',mask:M24}},bgp:{asn:65100,routerId:'203.0.113.2',neighbors:[{ip:'203.0.113.1',remoteAs:65001}],networks:[{prefix:'198.51.100.0',mask:M24}]}}}),
  dev('srv1','server','ISP-WEB',1030,300,{net:{host:{mode:'static',ip:'198.51.100.10',mask:M24,gateway:'198.51.100.1'}}}),
 ],[
  wire('w-lan','pc1','Cu1','edge1','Cu1','cat6-ethernet'),
  wire('w-wan','edge1','Cu2','isp1','Cu1','cat6-ethernet'),
  wire('w-isp','isp1','Cu2','srv1','Cu1','cat6-ethernet'),
 ]),
 tasks:[
  {id:'peer',title:'Configure eBGP AS 65001 on EDGE-1 and peer with ISP-1 (203.0.113.2, AS 65100)',
   why:'An eBGP session only forms when both sides agree on each other’s Autonomous System number and peering IP over TCP/179.',
   check:({board:b})=>{const bg=net(b,'edge1').bgp;if(!bg)return fail('EDGE-1 has no BGP process yet (router bgp 65001).');
    const nb=bg.neighbors.find(x=>x.ip==='203.0.113.2'&&x.remoteAs===65100);
    return problems([bg.asn!==65001&&`EDGE-1 local AS is ${bg.asn}, expected 65001.`,!nb&&'Add neighbor 203.0.113.2 remote-as 65100 on EDGE-1.']);},
   hint:'On EDGE-1: router bgp 65001 → bgp router-id 203.0.113.1 → neighbor 203.0.113.2 remote-as 65100.',
   solution:[{device:'edge1',mode:'cli',lines:['configure terminal','router bgp 65001','bgp router-id 203.0.113.1','neighbor 203.0.113.2 remote-as 65100','end']}],
   focus:{device:'edge1'}},
  {id:'advertise',title:'Advertise the enterprise 10.10.0.0/24 prefix into BGP on EDGE-1',
   why:'Without a matching network statement, ISP-1 never learns how to return traffic to 10.10.0.0/24 even though the BGP session is Established.',
   check:({board:b})=>{const bg=net(b,'edge1').bgp;const ok=bg?.networks?.some(n=>n.prefix==='10.10.0.0'&&n.mask===M24);
    return ok?pass():fail('EDGE-1 is not advertising 10.10.0.0/24 yet (network 10.10.0.0 mask 255.255.255.0).');},
   hint:'Under router bgp 65001: network 10.10.0.0 mask 255.255.255.0.',
   solution:[{device:'edge1',mode:'cli',lines:['configure terminal','router bgp 65001','network 10.10.0.0 mask 255.255.255.0','end']}],
   focus:{device:'edge1'}},
  {id:'established',title:'Verify the eBGP session is Established and EDGE-1 learns 198.51.100.0/24 via BGP',
   why:'show ip bgp summary confirms the TCP/179 session reached Established and received prefixes from AS 65100.',
   check:({board:b})=>{const st=bgpNeighbors(b,'edge1').find(x=>x.peer==='203.0.113.2');
    return problems([(!st||st.state!=='Established')&&`Neighbor 203.0.113.2 is ${st?.state??'missing'}, not Established.`,!hasRoute(b,'edge1','198.51.100.0','B').length&&'EDGE-1 has not installed 198.51.100.0/24 as a BGP (B) route.']);},
   hint:'Run show ip bgp summary and show ip route bgp on EDGE-1.',
   solution:[{device:'edge1',mode:'cli',lines:['show ip bgp summary','show ip route bgp']}],
   focus:{device:'edge1'}},
  {id:'reach',title:'Verify PC1 (10.10.0.10) can ping ISP-WEB (198.51.100.10)',
   why:'End-to-end ping proves bidirectional BGP prefix advertisement across both Autonomous Systems.',
   check:({board:b})=>reach(b,'pc1','198.51.100.10')?pass():fail('PC1 cannot reach 198.51.100.10 yet — check both BGP peering and the 10.10.0.0/24 advertisement.'),
   hint:'On PC1: ping 198.51.100.10.',
   solution:[{device:'pc1',mode:'host',lines:['ping 198.51.100.10']}],
   focus:{device:'pc1'}},
 ],
 debrief:'You brought up an eBGP session between AS 65001 and AS 65100, advertised your enterprise prefix, and confirmed bidirectional reachability. In production, always pair eBGP with prefix-lists or route-maps so you never accidentally transit routes.',
};
export default {exercise} satisfies ExerciseModule;
