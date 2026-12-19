import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,reach,type ExerciseModule} from './kit.ts';
import {runLiveCli,initialCli} from '../manage.ts';

const M24='255.255.255.0',P30='255.255.255.252';
export const exercise:Exercise={
 id:'ipsec-gre-vpn',title:'Site-to-site IPsec VTI encrypted WAN tunnel & TCP MSS',level:'Advanced',track:'Services',minutes:25,
 summary:'Build a route-based IPsec Virtual Tunnel Interface (Tunnel0) between HQ-RTR and BR-RTR across an untrusted public ISP, clamp TCP MSS for ESP overhead, and route private LANs over the encrypted tunnel.',
 concept:'Route-based IPsec VTI (`tunnel mode ipsec ipv4`) encrypts traffic routed into `Tunnel0` with IKE + ESP without complex crypto-map ACL matrices. Because ESP adds encapsulation bytes, clamping `ip tcp adjust-mss 1360` prevents PMTUD black holes.',
 objectives:['Configure IKE policy, pre-shared key, ESP transform-set, and IPsec profile on HQ-RTR','Bring up interface Tunnel0 (10.255.255.1/30, MTU 1400, MSS 1360) with tunnel protection','Add a static route to 10.20.0.0/24 over Tunnel0 and verify encrypted HQ-to-branch reachability'],
 setup:()=>{
  let b=board([
   host('hqpc','HQ-PC1',114,280,'10.10.0.10',M24,'10.10.0.1'),
   dev('hq','router','HQ-RTR',302,280,{net:{ifaces:{Cu1:{ip:'10.10.0.1',mask:M24},Cu2:{ip:'198.51.100.2',mask:P30}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'198.51.100.1'}]}}),
   dev('isp','router','ISP-WAN',503,280,{net:{ifaces:{Cu1:{ip:'198.51.100.1',mask:P30},Cu2:{ip:'203.0.113.1',mask:P30}}}}),
   dev('br','router','BR-RTR',705,280,{net:{ifaces:{Cu1:{ip:'203.0.113.2',mask:P30},Cu2:{ip:'10.20.0.1',mask:M24}}}}),
   host('brpc','BR-PC1',878,280,'10.20.0.10',M24,'10.20.0.1'),
  ],[
   wire('w1','hqpc','Cu1','hq','Cu1','cat6-ethernet'),
   wire('w2','hq','Cu2','isp','Cu1','cat6-ethernet'),
   wire('w3','isp','Cu2','br','Cu1','cat6-ethernet'),
   wire('w4','br','Cu2','brpc','Cu1','cat6-ethernet'),
  ]);
  let s=initialCli;
  for(const l of ['configure terminal','ip route 0.0.0.0 0.0.0.0 203.0.113.1','crypto isakmp policy 10','encryption aes 256','hash sha256','authentication pre-share','group 14','exit','crypto isakmp key AtlasVpn!2026 address 198.51.100.2','crypto ipsec transform-set TS-256 esp-aes 256 esp-sha256-hmac','exit','crypto ipsec profile VTI-PROF','set transform-set TS-256','set pfs group14','exit','interface Tunnel0','ip address 10.255.255.2 255.255.255.252','ip mtu 1400','ip tcp adjust-mss 1360','tunnel source Gi0/0/0','tunnel destination 198.51.100.2','tunnel mode ipsec ipv4','tunnel protection ipsec profile VTI-PROF','exit','ip route 10.10.0.0 255.255.255.0 Tunnel0','end','write memory']){const r=runLiveCli(b,'br',s,l);b=r.board;s=r.session;}
  return b;
 },
 tasks:[
  {id:'ike-esp',title:'Configure ISAKMP policy, PSK (AtlasVpn!2026 to 203.0.113.2), ESP AES-256/SHA-256 transform-set and IPsec profile VTI-PROF on HQ-RTR',
   why:'Both IPsec peers must agree on Phase-1 IKE encryption/hash/DH group, pre-shared key, and Phase-2 ESP transform-set + PFS group.',
   check:({board:b})=>{const c=(b.devices.find(d=>d.id==='hq')?.net as {iosCrypto?:{profiles?:Record<string,{tset?:string}>}})?.iosCrypto;return c?.profiles?.['VTI-PROF']?.tset?pass():fail('Configure crypto isakmp policy 10, crypto isakmp key AtlasVpn!2026 address 203.0.113.2, transform-set TS-256, and crypto ipsec profile VTI-PROF on HQ-RTR.');},
   hint:'On HQ-RTR: crypto isakmp policy 10 → encryption aes 256 → hash sha256 → authentication pre-share → group 14 → exit → crypto isakmp key AtlasVpn!2026 address 203.0.113.2 → crypto ipsec transform-set TS-256 esp-aes 256 esp-sha256-hmac → exit → crypto ipsec profile VTI-PROF → set transform-set TS-256 → set pfs group14.',
   solution:[{device:'hq',mode:'cli',lines:['configure terminal','crypto isakmp policy 10','encryption aes 256','hash sha256','authentication pre-share','group 14','exit','crypto isakmp key AtlasVpn!2026 address 203.0.113.2','crypto ipsec transform-set TS-256 esp-aes 256 esp-sha256-hmac','exit','crypto ipsec profile VTI-PROF','set transform-set TS-256','set pfs group14','end']}],
   focus:{device:'hq'}},
  {id:'tunnel0',title:'Create interface Tunnel0 (10.255.255.1/30, source Gi0/0/1, destination 203.0.113.2, MTU 1400, MSS 1360, protection VTI-PROF) and route 10.20.0.0/24 over Tunnel0',
   why:'ISP-WAN has no route to RFC 1918 space (10.10.0.0/24 or 10.20.0.0/24); encapsulating inside ESP outer packets (198.51.100.2 ↔ 203.0.113.2) carries private traffic securely.',
   check:({board:b})=>problems([
    !reach(b,'hqpc','10.20.0.10')&&'HQ-PC1 (10.10.0.10) cannot reach BR-PC1 (10.20.0.10) over Tunnel0 yet.',
   ]),
   hint:'On HQ-RTR: interface Tunnel0 → ip address 10.255.255.1 255.255.255.252 → ip mtu 1400 → ip tcp adjust-mss 1360 → tunnel source Gi0/0/1 → tunnel destination 203.0.113.2 → tunnel mode ipsec ipv4 → tunnel protection ipsec profile VTI-PROF → exit → ip route 10.20.0.0 255.255.255.0 Tunnel0.',
   solution:[{device:'hq',mode:'cli',lines:['configure terminal','interface Tunnel0','ip address 10.255.255.1 255.255.255.252','ip mtu 1400','ip tcp adjust-mss 1360','tunnel source Gi0/0/1','tunnel destination 203.0.113.2','tunnel mode ipsec ipv4','tunnel protection ipsec profile VTI-PROF','exit','ip route 10.20.0.0 255.255.255.0 Tunnel0','end']}],
   focus:{device:'hq'}},
 ],
 debrief:'Tunnel0 formed an IKE/ESP Security Association across ISP-WAN, clamped TCP MSS to 1360 bytes, and delivered private RFC 1918 traffic encrypted end to end.',
};
export default {exercise} satisfies ExerciseModule;
