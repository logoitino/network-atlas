import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,reach,runCfg,type ExerciseModule} from './kit.ts';
import {runLiveCli,initialCli} from '../manage.ts';

const M24='255.255.255.0',P30='255.255.255.252';
export const exercise:Exercise={
 id:'gre-over-ipsec-ospf',title:'GRE tunnel & GRE-over-IPsec dynamic OSPF routing',level:'Advanced',track:'Services',minutes:25,
 summary:'Build a point-to-point GRE tunnel (10.255.255.0/30) between FW-1 and FW-2 across ISP-R1 so OSPF multicast Hellos form an Area 0 adjacency, then encrypt the GRE tunnel with an IPsec profile.',
 concept:'GRE (`tunnel mode gre ip`) encapsulates multicast OSPF/EIGRP Hellos in unicast IP (protocol 47), and `tunnel protection ipsec profile` encrypts the GRE tunnel with IKE/ESP.',
 objectives:['Configure interface Tunnel0 (10.255.255.1/30, GRE/IP, MTU 1400, MSS 1360) and OSPF Area 0 on FW-1','Protect the GRE tunnel with ISAKMP PSK + AES-256/SHA-256 IPsec profile GRE-PROF','Verify OSPF FULL adjacency over Tunnel0 and encrypted reachability from PC1 (10.10.10.10) to Win-Server (10.60.60.10)'],
 setup:()=>{
  let b=board([
   host('pc1','PC1',100,280,'10.10.10.10',M24,'10.10.10.1'),
   dev('fw1','router','FW-1',290,280,{modelKey:'c8300-2n2s-4t2x',net:{ifaces:{Cu1:{ip:'10.10.10.1',mask:M24},Cu2:{ip:'100.64.12.2',mask:P30}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'100.64.12.1'}],ospf:{pid:1,routerId:'1.1.1.1',networks:[{net:'10.10.10.0',wildcard:'0.0.0.255',area:0}]}}}),
   dev('isp','router','ISP-R1',500,180,{modelKey:'c8300-2n2s-4t2x',net:{ifaces:{Cu1:{ip:'100.64.12.1',mask:P30},Cu2:{ip:'100.64.23.1',mask:P30}}}}),
   dev('fw2','router','FW-2',710,280,{modelKey:'c8300-2n2s-4t2x',net:{ifaces:{Cu1:{ip:'100.64.23.2',mask:P30},Cu2:{ip:'10.60.60.1',mask:M24}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'100.64.23.1'}]}}),
   host('srv','Win-Server',900,280,'10.60.60.10',M24,'10.60.60.1'),
  ],[
   wire('w1','pc1','Cu1','fw1','Cu1','cat6-ethernet'),
   wire('w2','fw1','Cu2','isp','Cu1','cat6-ethernet'),
   wire('w3','isp','Cu2','fw2','Cu1','cat6-ethernet'),
   wire('w4','fw2','Cu2','srv','Cu1','cat6-ethernet'),
  ]);
  let s=initialCli;
  for(const l of ['configure terminal','crypto isakmp policy 10','encryption aes 256','hash sha256','authentication pre-share','group 14','exit','crypto isakmp key CcieGre!2026 address 100.64.12.2','crypto ipsec transform-set TS-GRE esp-aes 256 esp-sha256-hmac','exit','crypto ipsec profile GRE-PROF','set transform-set TS-GRE','set pfs group14','exit','interface Tunnel0','ip address 10.255.255.2 255.255.255.252','ip mtu 1400','ip tcp adjust-mss 1360','tunnel source Gi0/0/0','tunnel destination 100.64.12.2','tunnel mode gre ip','tunnel protection ipsec profile GRE-PROF','ip ospf 1 area 0','exit','router ospf 1','router-id 2.2.2.2','network 10.60.60.0 0.0.0.255 area 0','end','write memory']){const r=runLiveCli(b,'fw2',s,l);b=r.board;s=r.session;}
  return b;
 },
 tasks:[
  {id:'ike-prof',title:'Configure IKEv1 policy 10, PSK (CcieGre!2026 to 100.64.23.2), transform-set TS-GRE, and IPsec profile GRE-PROF on FW-1',
   why:'FW-2 already requires IPsec protection on its GRE tunnel; configuring matching Phase-1 and Phase-2 parameters prepares FW-1 to secure Tunnel0.',
   check:({board:b})=>{const c=(b.devices.find(d=>d.id==='fw1')?.net as {iosCrypto?:{profiles?:Record<string,{tset?:string}>}})?.iosCrypto;return c?.profiles?.['GRE-PROF']?.tset?pass():fail('Configure crypto isakmp policy 10, crypto isakmp key CcieGre!2026 address 100.64.23.2, transform-set TS-GRE, and crypto ipsec profile GRE-PROF on FW-1.');},
   hint:'crypto isakmp policy 10 → encryption aes 256 → hash sha256 → authentication pre-share → group 14 → exit → crypto isakmp key CcieGre!2026 address 100.64.23.2 → crypto ipsec transform-set TS-GRE esp-aes 256 esp-sha256-hmac → exit → crypto ipsec profile GRE-PROF → set transform-set TS-GRE → set pfs group14.',
   solution:[{device:'fw1',mode:'cli',lines:['configure terminal','crypto isakmp policy 10','encryption aes 256','hash sha256','authentication pre-share','group 14','exit','crypto isakmp key CcieGre!2026 address 100.64.23.2','crypto ipsec transform-set TS-GRE esp-aes 256 esp-sha256-hmac','exit','crypto ipsec profile GRE-PROF','set transform-set TS-GRE','set pfs group14','end']}],
   focus:{device:'fw1'}},
  {id:'gre-tun',title:'Configure GRE Tunnel0 (10.255.255.1/30, source Gi0/0/1, destination 100.64.23.2, tunnel mode gre ip, protection GRE-PROF, ip ospf 1 area 0) on FW-1',
   why:'GRE carries OSPF multicast Hellos across ISP-R1 while GRE-PROF encrypts every GRE packet with AES-256 ESP.',
   check:({board:b})=>problems([
    !/tunnel mode gre ip/.test(runCfg(b,'fw1'))&&'Configure tunnel mode gre ip under interface Tunnel0 on FW-1.',
    !reach(b,'pc1','10.60.60.10')&&'PC1 (10.10.10.10) cannot reach Win-Server (10.60.60.10) across the OSPF GRE-over-IPsec tunnel yet.',
   ]),
   hint:'On FW-1: interface Tunnel0 → ip address 10.255.255.1 255.255.255.252 → ip mtu 1400 → ip tcp adjust-mss 1360 → tunnel source Gi0/0/1 → tunnel destination 100.64.23.2 → tunnel mode gre ip → tunnel protection ipsec profile GRE-PROF → ip ospf 1 area 0.',
   solution:[{device:'fw1',mode:'cli',lines:['configure terminal','interface Tunnel0','ip address 10.255.255.1 255.255.255.252','ip mtu 1400','ip tcp adjust-mss 1360','tunnel source Gi0/0/1','tunnel destination 100.64.23.2','tunnel mode gre ip','tunnel protection ipsec profile GRE-PROF','ip ospf 1 area 0','end']}],
   focus:{device:'fw1'}},
 ],
 debrief:'FW-1 and FW-2 formed a FULL OSPF adjacency over an encrypted GRE-over-IPsec tunnel (10.255.255.0/30) and dynamically exchanged LAN routes without static tunnel routing.',
};
export default {exercise} satisfies ExerciseModule;
