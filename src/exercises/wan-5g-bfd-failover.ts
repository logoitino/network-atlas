import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,reach,type ExerciseModule} from './kit.ts';
import {convergenceOf} from '../net/convergence.ts';

const M24='255.255.255.0',P30='255.255.255.252';
export const exercise:Exercise={
 id:'wan-5g-bfd-failover',title:'5G cellular WAN failover (Cradlepoint) & sub-second BFD',level:'Advanced',track:'Routing',minutes:25,
 summary:'Configure primary fiber + backup 5G cellular WAN failover on a Cradlepoint E3000 branch router (its 5G adapter is cabled to wan2) against a MikroTik RouterOS provider core, and arm 50 ms × 3 BFD between HQ core routers.',
 concept:'Floating backup routes (higher AD on 5G cellular) protect branches from fiber cuts, while Bidirectional Forwarding Detection (BFD, RFC 5880) cuts silent core failure detection from 40–180 s down to ~150 ms.',
 objectives:['Configure LAN, primary fiber WAN (AD 1) and 5G cellular backup WAN (AD 50) on Cradlepoint BR-5G','Configure provider links and return routes on MikroTik RouterOS router ISP-CORE','Enable 50 ms × 3 BFD on HQ-CORE1 and HQ-CORE2 so OSPF failover drops under 300 ms'],
 setup:()=>board([
  host('pos1','BRANCH-POS1',100,200,'192.168.88.10',M24,'192.168.88.1'),
  dev('cp1','router','BR-5G',287,200,{modelKey:'cradlepoint-e3000'}),
  dev('mk1','router','ISP-CORE',503,200,{modelKey:'mikrotik-ccr2004-16g-2s',net:{ifaces:{Cu3:{ip:'172.16.50.1',mask:P30}}}}),
  dev('c1','router','HQ-CORE1',705,200,{modelKey:'c8300-2n2s-4t2x',net:{ifaces:{Cu1:{ip:'172.16.50.2',mask:P30},Fo1:{ip:'172.16.99.1',mask:P30}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'172.16.50.1'}],ospf:{pid:1,routerId:'10.99.0.1',networks:[{net:'172.16.99.0',wildcard:'0.0.0.3',area:0}]}}}),
  dev('c2','router','HQ-CORE2',892,200,{modelKey:'c8300-2n2s-4t2x',net:{loopbacks:{'0':{ip:'10.99.0.2',mask:'255.255.255.255'}},ifaces:{Fo1:{ip:'172.16.99.2',mask:P30}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'172.16.99.1'}],ospf:{pid:1,routerId:'10.99.0.2',networks:[{net:'172.16.99.0',wildcard:'0.0.0.3',area:0},{net:'10.99.0.2',wildcard:'0.0.0.0',area:0}]}}}),
 ],[
  wire('w1','pos1','Cu1','cp1','Cu3','cat6-ethernet'),
  wire('w2','cp1','Cu1','mk1','Cu1','cat6-ethernet'),
  wire('w3','cp1','Cu2','mk1','Cu2','cat6-ethernet'),
  wire('w4','mk1','Cu3','c1','Cu1','cat6-ethernet'),
  wire('w5','c1','Fo1','c2','Fo1','om4-lc-lc'),
 ]),
 tasks:[
  {id:'cp-5g',title:'Configure LAN (192.168.88.1/24), primary fiber WAN (198.51.100.2/30 gw 198.51.100.1) and 5G cellular backup (100.64.10.2/30 gw 100.64.10.1 metric 50) on BR-5G',
   why:'NetCloud OS installs primary Ethernet WAN at AD 1 and 5G cellular at AD 50 so cellular data is only used when primary fiber fails.',
   check:({board:b})=>{const ifs=b.devices.find(d=>d.id==='cp1')?.net?.ifaces;return ifs?.Cu3?.ip==='192.168.88.1'&&ifs?.Cu1?.ip==='198.51.100.2'&&ifs?.Cu2?.ip==='100.64.10.2'?pass():fail('Set config/lan/ip_address, config/wan/primary, and config/wan/cellular on BR-5G.');},
   hint:'On BR-5G: set config/lan/ip_address 192.168.88.1/24; set config/wan/primary 198.51.100.2/30 gw 198.51.100.1; set config/wan/cellular apn broadband ip 100.64.10.2/30 gw 100.64.10.1 metric 50.',
   solution:[{device:'cp1',mode:'cli',lines:['set config/lan/ip_address 192.168.88.1/24','set config/wan/primary 198.51.100.2/30 gw 198.51.100.1','set config/wan/cellular apn broadband ip 100.64.10.2/30 gw 100.64.10.1 metric 50','save']}],
   focus:{device:'cp1'}},
  {id:'mikrotik-isp',title:'Configure ether1 (198.51.100.1/30), ether2 (100.64.10.1/30) and primary/backup routes on MikroTik ISP-CORE',
   why:'RouterOS v7 uses `/ip address add` and `/ip route add` with `distance=1` (fiber) and `distance=50` (5G backup) for symmetric return routing.',
   check:({board:b})=>reach(b,'pos1','172.16.50.2')?pass():fail('Configure ether1, ether2 and routes to 192.168.88.0/24 + 10.99.0.0/16 on ISP-CORE so BRANCH-POS1 reaches HQ-CORE1.'),
   hint:'On ISP-CORE: /ip address add address=198.51.100.1/30 interface=ether1; /ip address add address=100.64.10.1/30 interface=ether2; /ip route add dst-address=192.168.88.0/24 gateway=198.51.100.2 distance=1; /ip route add dst-address=192.168.88.0/24 gateway=100.64.10.2 distance=50; /ip route add dst-address=10.99.0.0/16 gateway=172.16.50.2.',
   solution:[{device:'mk1',mode:'cli',lines:['/ip address add address=198.51.100.1/30 interface=ether1','/ip address add address=100.64.10.1/30 interface=ether2','/ip route add dst-address=192.168.88.0/24 gateway=198.51.100.2 distance=1','/ip route add dst-address=192.168.88.0/24 gateway=100.64.10.2 distance=50','/ip route add dst-address=10.99.0.0/16 gateway=172.16.50.2']}],
   focus:{device:'mk1'}},
  {id:'hq-bfd',title:'Enable BFD (50 ms × 3) on Te0/0/4 + OSPF on HQ-CORE1 and HQ-CORE2 for sub-second convergence',
   why:'Without BFD, a silent fault between HQ-CORE1 and HQ-CORE2 waits 40 seconds for OSPF dead timer expiry; BFD detects it in 150 ms.',
   check:({board:b})=>{
    const c=convergenceOf(b).find(x=>x.kind==='ospf');
    return problems([
     (!c||c.failoverMs>300)&&`OSPF failover is ${c?.failoverMs??40000} ms — configure bfd interval 50 min_rx 50 multiplier 3 on Te0/0/4 and bfd all-interfaces under router ospf 1 on HQ-CORE1 and HQ-CORE2.`,
     !reach(b,'pos1','10.99.0.2')&&'BRANCH-POS1 cannot ping HQ-CORE2 Loopback0 (10.99.0.2) yet.',
    ]);
   },
   hint:'On HQ-CORE1 and HQ-CORE2: interface Te0/0/4 → bfd interval 50 min_rx 50 multiplier 3 → exit → router ospf 1 → bfd all-interfaces.',
   solution:[
    {device:'c1',mode:'cli',lines:['configure terminal','interface Te0/0/4','bfd interval 50 min_rx 50 multiplier 3','exit','router ospf 1','bfd all-interfaces','end']},
    {device:'c2',mode:'cli',lines:['configure terminal','interface Te0/0/4','bfd interval 50 min_rx 50 multiplier 3','exit','router ospf 1','bfd all-interfaces','end']},
   ],
   focus:{device:'c1'}},
 ],
 debrief:'BR-5G fails over seamlessly from fiber to 5G NR cellular on link loss, while HQ-CORE1 and HQ-CORE2 converge OSPF in 200 ms with BFD.',
};
export default {exercise} satisfies ExerciseModule;
