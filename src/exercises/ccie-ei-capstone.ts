import type {Exercise} from './types.ts';
import {pass,fail,problems,reach,runCfg,type ExerciseModule} from './kit.ts';
import {ccieEiPreset} from '../cciePreset.ts';
import {runLiveCli,initialCli} from '../manage.ts';
import type {Board} from '../board.ts';

function applyCli(b0:Board,id:string,lines:string[]):Board{
 let b=b0,s=initialCli;
 for(const l of lines){const r=runLiveCli(b,id,s,l);b=r.board;s=r.session;}
 return b;
}

export const exercise:Exercise={
 id:'ccie-ei-capstone',
 title:'CCIE Enterprise Infrastructure v1.2 — 23-Node Full-Stack Lab',
 level:'Advanced',
 track:'Troubleshooting',
 minutes:45,
 summary:'Commission and repair all five tiers of the 23-node CCIE Enterprise Infrastructure v1.2 topology: LACP/MST Access, HSRP/EIGRP/VXLAN Distribution, OSPF/MPLS/iBGP Core, FW GRE-over-IPsec VPN, and eBGP/NAT/QoS WAN Edge.',
 concept:'Enterprise networks stack L2 access (MST + LACP) under redundant gateways (HSRP), IGP/MPLS/EVPN cores, GRE-over-IPsec overlays, and QoS-policed NAT WAN edges.',
 objectives:[
  'Bundle ACCESS-SW1 inter-switch ports Gi1/0/47–48 into LACP Port-channel1 (`mode active`)',
  'Restore HSRP Group 10 (`10.10.10.1`, priority 110, preempt) on DISTR-R1 Vlan10',
  'Bring up OSPF Area 10 transit routing on CORE-R3 and CORE-R4 so right-site VLANs 40–60 join the core RIB redundantly',
  'Protect FW-1 GRE Tunnel0 (`10.255.255.1/30`) with IPsec profile `CCIE-PROF` to match FW-2',
  'Apply outbound LLQ `service-policy output WAN-QOS` and `ip nat outside` on WAN-R1 Gi0/0/0, then verify end-to-end reachability to Win-Server (10.60.60.10) and Internet (8.8.8.8) from both pods',
 ],
 setup:()=>{
  // Start from the verified 23-node reference topology and introduce 5 realistic multi-layer exam faults
  let b=ccieEiPreset();
  b=applyCli(b,'access-sw1',['configure terminal','interface range Gi1/0/47 - 48','no channel-group','end']);
  b=applyCli(b,'distr-r1',['configure terminal','interface Vlan10','no standby 10','end']);
  b=applyCli(b,'core-r3',['configure terminal','router ospf 1','no network 10.1.33.0 0.0.0.3 area 10','no network 10.1.34.0 0.0.0.3 area 10','end']);
  b=applyCli(b,'core-r4',['configure terminal','router ospf 1','no network 10.1.44.0 0.0.0.3 area 10','end']);
  b=applyCli(b,'fw-1',['configure terminal','interface Tunnel0','no tunnel protection','end']);
  b=applyCli(b,'wan-r1',['configure terminal','interface Gi0/0/0','no ip nat outside','no service-policy output WAN-QOS','end']);
  return b;
 },
 tasks:[
  {
   id:'access-lacp',
   title:'Access layer: bundle Gi1/0/47–48 into LACP `channel-group 1 mode active` on ACCESS-SW1',
   why:'ACCESS-SW2 already runs LACP on Gi1/0/47–48; unbundled links on ACCESS-SW1 break the Port-channel1 trunk carrying VLANs 10, 20, and 30.',
   check:({board:b})=>{
    const ifs=b.devices.find(d=>d.id==='access-sw1')?.net?.ifaces;
    return ifs?.Cu47?.channelGroup?.id===1&&ifs?.Cu47?.channelGroup?.mode==='active'&&ifs?.Cu48?.channelGroup?.id===1&&ifs?.Cu48?.channelGroup?.mode==='active'
     ?pass()
     :fail('Configure interface range Gi1/0/47 - 48 → channel-group 1 mode active on ACCESS-SW1.');
   },
   hint:'On ACCESS-SW1: interface range Gi1/0/47 - 48 → channel-group 1 mode active.',
   solution:[{device:'access-sw1',mode:'cli',lines:['configure terminal','interface range Gi1/0/47 - 48','channel-group 1 mode active','end']}],
   focus:{device:'access-sw1'},
  },
  {
   id:'distr-hsrp',
   title:'Distribution layer: configure HSRP Group 10 (`10.10.10.1`, priority `110`, `preempt`) on DISTR-R1 `interface Vlan10`',
   why:'PC1 (10.10.10.10) uses 10.10.10.1 as its default gateway; DISTR-R1 (priority 110) should be the preemptive HSRP Active router with DISTR-R2 (priority 95) as Standby.',
   check:({board:b})=>{
    const sb=b.devices.find(d=>d.id==='distr-r1')?.net?.svis?.['10']?.standby?.['10'];
    return sb?.ip==='10.10.10.1'&&(sb.priority??100)>=110&&sb.preempt
     ?pass()
     :fail('On DISTR-R1 interface Vlan10, configure standby 10 ip 10.10.10.1, standby 10 priority 110, and standby 10 preempt.');
   },
   hint:'On DISTR-R1: interface Vlan10 → standby 10 ip 10.10.10.1 → standby 10 priority 110 → standby 10 preempt.',
   solution:[{device:'distr-r1',mode:'cli',lines:['configure terminal','interface Vlan10','standby 10 ip 10.10.10.1','standby 10 priority 110','standby 10 preempt','end']}],
   focus:{device:'distr-r1'},
  },
  {
   id:'core-ospf-area10',
   title:'Core / ABR layer: advertise Area 10 distribution links under `router ospf 1` on CORE-R3 (`10.1.33.0/30`, `10.1.34.0/30`) and CORE-R4 (`10.1.44.0/30`)',
   why:'CORE-R3 and CORE-R4 are the redundant OSPF Area Border Routers between Backbone Area 0 and Area 10 (DISTR-R3 / DISTR-R4); without Area 10 networks on both ABRs, VLANs 40–60 lose reachability or redundancy.',
   check:({board:b})=>{
    const c4=runCfg(b,'core-r4');
    return problems([
     !reach(b,'pc1','10.60.60.10')&&'PC1 (10.10.10.10) still cannot reach Win-Server (10.60.60.10) across OSPF Area 0 ↔ Area 10.',
     !/network 10\.1\.44\.0 0\.0\.0\.3 area 10/.test(c4)&&'Also restore network 10.1.44.0 0.0.0.3 area 10 under router ospf 1 on CORE-R4.',
    ]);
   },
   hint:'On CORE-R3: router ospf 1 → network 10.1.33.0 0.0.0.3 area 10 → network 10.1.34.0 0.0.0.3 area 10; on CORE-R4: network 10.1.44.0 0.0.0.3 area 10.',
   solution:[
    {device:'core-r3',mode:'cli',lines:['configure terminal','router ospf 1','network 10.1.33.0 0.0.0.3 area 10','network 10.1.34.0 0.0.0.3 area 10','end']},
    {device:'core-r4',mode:'cli',lines:['configure terminal','router ospf 1','network 10.1.44.0 0.0.0.3 area 10','end']},
   ],
   focus:{device:'core-r3'},
  },
  {
   id:'fw-gre-ipsec',
   title:'Security / VPN layer: apply `tunnel protection ipsec profile CCIE-PROF` on FW-1 `interface Tunnel0`',
   why:'FW-2 requires IPsec protection on the 10.255.255.0/30 GRE tunnel; matching `tunnel protection ipsec profile CCIE-PROF` brings up the IKE/ESP Security Association and OSPF backup adjacency.',
   check:({board:b,rt})=>{
    const sa=(rt as unknown as {vpnSas?:(b:Board,id:string)=>{name:string;state:string}[]}).vpnSas?.(b,'fw-1')?.find(s=>s.name==='Tunnel0');
    return sa?.state==='up'?pass():fail('Apply tunnel protection ipsec profile CCIE-PROF under interface Tunnel0 on FW-1 so Tunnel0 reaches UP-ACTIVE.');
   },
   hint:'On FW-1: interface Tunnel0 → tunnel protection ipsec profile CCIE-PROF.',
   solution:[{device:'fw-1',mode:'cli',lines:['configure terminal','interface Tunnel0','tunnel protection ipsec profile CCIE-PROF','end']}],
   focus:{device:'fw-1'},
  },
  {
   id:'wan-nat-qos',
   title:'WAN Edge: restore `ip nat outside` and `service-policy output WAN-QOS` on WAN-R1 `Gi0/0/0`, then verify PC1 reaches `8.8.8.8`',
   why:'Without `ip nat outside` on WAN-R1\'s ISP interface, RFC 1918 source addresses are not translated to 100.64.12.2 and ISP-R1 cannot return replies; `WAN-QOS` guarantees strict-priority voice queuing.',
   check:({board:b})=>{
    const cfg=runCfg(b,'wan-r1');
    return problems([
     !/ip nat outside/.test(cfg)&&'Configure ip nat outside on Gi0/0/0 of WAN-R1.',
     !/service-policy output WAN-QOS/.test(cfg)&&'Apply service-policy output WAN-QOS on Gi0/0/0 of WAN-R1.',
     !reach(b,'pc1','8.8.8.8')&&'PC1 (10.10.10.10) cannot ping 8.8.8.8 on ISP-R1 yet.',
     !reach(b,'pc3','8.8.8.8')&&'PC3 (10.40.40.10) cannot ping 8.8.8.8 on ISP-R1.',
     !reach(b,'pc1','10.60.60.10')&&'PC1 (10.10.10.10) cannot ping Win-Server (10.60.60.10).',
    ]);
   },
   hint:'On WAN-R1: interface Gi0/0/0 → ip nat outside → service-policy output WAN-QOS.',
   solution:[{device:'wan-r1',mode:'cli',lines:['configure terminal','interface Gi0/0/0','ip nat outside','service-policy output WAN-QOS','end']}],
   focus:{device:'wan-r1'},
  },
 ],
 debrief:'All 23 nodes of the CCIE Enterprise Infrastructure v1.2 topology are operational: LACP + MST access, HSRP + EIGRP + VXLAN EVPN distribution, OSPF Area 0/10 + MPLS + iBGP core, GRE-over-IPsec firewall failover, and QoS-enabled eBGP NAT WAN edges.',
};
export default {exercise} satisfies ExerciseModule;
