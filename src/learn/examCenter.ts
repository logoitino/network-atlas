/* Dedicated Certification Exam Simulator engine & original question bank for:
   - CCNA 200-301 v1.1 (all 6 official blueprint domains)
   - CCNP Enterprise ENCOR 350-401 (65 items across all 6 blueprint domains)
   - CCNP Enterprise ENARSI 300-410 (55 troubleshooting-focused items across all 4 blueprint domains)
   - Arista ACE-A (40 EOS Foundations, MLAG, VARP, Routing, VXLAN & CloudVision items across 5 domains)
   - Arista ACE-P (40 DC Leaf-Spine, BGP EVPN-VXLAN, DCI, AI/RDMA QoS & AVD/Automation items across 5 domains)
   Every item includes a 3-step "Tips & Tricks" fast-dissection guide (lookFirst, eliminate, speedRule).
   100% original simulator practice — not real copyrighted Cisco or Arista exam dumps. */
import {CCNA_SITUATION_ITEMS,ENARSI_SITUATION_ITEMS,ENCOR_SITUATION_ITEMS} from './examSituationsCisco.ts';
import {ACE_A_SITUATION_ITEMS,ACE_P_SITUATION_ITEMS} from './examSituationsArista.ts';
import {CCNA_QUESTIONS,type CcnaLabItem,type CcnaQuestion} from './ccna.ts';
import {CCNA_EXPANDED_ITEMS,CCNP_ENCOR_EXPANDED_ITEMS,CCNP_ENARSI_EXPANDED_ITEMS} from './examBankExpanded.ts';
import {ARISTA_ACE_A_ITEMS,ARISTA_ACE_P_ITEMS} from './examBankArista.ts';

export type ExamTrackId='ccna-200-301'|'ccnp-encor-350-401'|'ccnp-enarsi-300-410'|'arista-ace-a'|'arista-ace-p';
export type ExamItemFormat='single'|'multi'|'match';

export interface ExamDissection{
 /** Exact keyword, number, or CLI column to spot in the first 3 seconds. */
 lookFirst:string;
 /** Classic exam distractor traps to cross out immediately. */
 eliminate:string;
 /** High-speed rule or mnemonic that locks in the answer. */
 speedRule:string;
}

export interface ExamDomainDef{
 id:string;
 number:number;
 title:string;
 weightPct:number;
}

export interface ExamTrack{
 id:ExamTrackId;
 code:string;
 level:'Associate'|'Professional';
 title:string;
 subtitle:string;
 minutesFull:number;
 passScaled:number;
 domains:ExamDomainDef[];
 /** Something the learner should know before choosing this track, e.g. a new exam version. */
 note?:string;
}

export interface ExamMatchPair{
 left:string;
 right:string;
}

export interface ExamItem{
 id:string;
 track:ExamTrackId;
 domain:string;
 topic:string;
 format:ExamItemFormat;
 q:string;
 /** Optional realistic Cisco IOS/NX-OS/EOS CLI output exhibit. */
 exhibit?:string;
 /** Choices for 'single' and 'multi' formats. */
 choices?:string[];
 /** Required number of picks for 'multi' (e.g. 2 for "Choose two"). */
 pickCount?:number;
 /** Correct option index (single) or sorted indices (multi). */
 answer?:number;
 answers?:number[];
 /** Pairs for 'match' (Drag-and-Drop / Matching) format: left[i] matches right[i]. */
 pairs?:ExamMatchPair[];
 explain:string;
 verifyCmd?:string;
 tips:ExamDissection;
 labLink?:CcnaLabItem;
 /** The network this question is about (situationBoards.ts): shown as a story and a picture, and can be opened in the builder. */
 situation?:string;
 /** Where the exhibit comes from: a real command on the situation's board, after optional changes and commands. Checked by tests/situations.test.ts. */
 shows?:{device:string;cmd:string;after?:Record<string,string>;run?:[string,string][]};
 /** For each choice, why it is wrong ('' for a right one). Same order as `choices`. */
 whyNot?:string[];
}

export type ExamResponse=
 | {format:'single';choice:number}
 | {format:'multi';choices:number[]}
 | {format:'match';mapping:Record<string,string>};

export interface ExamAttemptRecord{
 id:string;
 track:ExamTrackId;
 mode:'study'|'timed';
 at:number;
 correct:number;
 total:number;
 pct:number;
 scaled:number;
 passed:boolean;
}

export const EXAM_TRACKS:ExamTrack[]=[
 {
  id:'ccna-200-301',code:'200-301',level:'Associate',title:'CCNA 200-301 (v1.1)',
  subtitle:'Network Fundamentals, Access, IP Connectivity, IP Services, Security & Automation',
  minutesFull:120,passScaled:825,
  note:'Cisco starts testing CCNA v2.0 on February 3, 2027. These questions follow v1.1, the version before that date.',
  domains:[
   {id:'fundamentals',number:1,title:'Network Fundamentals',weightPct:20},
   {id:'access',number:2,title:'Network Access',weightPct:20},
   {id:'connectivity',number:3,title:'IP Connectivity',weightPct:25},
   {id:'services',number:4,title:'IP Services',weightPct:10},
   {id:'security',number:5,title:'Security Fundamentals',weightPct:15},
   {id:'automation',number:6,title:'Automation & Programmability',weightPct:10},
  ],
 },
 {
  id:'ccnp-encor-350-401',code:'350-401',level:'Professional',title:'CCNP Enterprise ENCOR',
  subtitle:'Core Enterprise Architecture, Virtualization, OSPF/BGP/Multicast, Assurance, Security & Automation',
  minutesFull:120,passScaled:825,
  domains:[
   {id:'arch',number:1,title:'Architecture',weightPct:15},
   {id:'virt',number:2,title:'Virtualization',weightPct:10},
   {id:'infra',number:3,title:'Infrastructure (L2/L3/Wireless)',weightPct:30},
   {id:'assure',number:4,title:'Network Assurance',weightPct:10},
   {id:'sec',number:5,title:'Security',weightPct:20},
   {id:'auto',number:6,title:'Automation',weightPct:15},
  ],
 },
 {
  id:'ccnp-enarsi-300-410',code:'300-410',level:'Professional',title:'CCNP Enterprise ENARSI',
  subtitle:'Advanced Routing & Services Troubleshooting: EIGRP, OSPF, BGP, MPLS L3VPN, DMVPN & Security',
  minutesFull:90,passScaled:825,
  domains:[
   {id:'l3',number:1,title:'Layer 3 Technologies',weightPct:35},
   {id:'vpn',number:2,title:'VPN Technologies (MPLS / DMVPN)',weightPct:20},
   {id:'infsec',number:3,title:'Infrastructure Security',weightPct:20},
   {id:'infsvc',number:4,title:'Infrastructure Services',weightPct:25},
  ],
 },
 {
  id:'arista-ace-a',code:'ACE-A',level:'Associate',title:'Arista Network Engineering (ACE-A)',
  subtitle:'Arista EOS Architecture, MLAG & VARP, EOS Routing (OSPF/BGP/VRF), VXLAN Foundations & CloudVision Telemetry',
  minutesFull:120,passScaled:800,
  note:'Arista now certifies by learning track: Associate, Specialist, Professional and Expert. Use this as practice for those exams.',
  domains:[
   {id:'eos-arch',number:1,title:'EOS Architecture & Operations',weightPct:20},
   {id:'l2-mlag',number:2,title:'Layer 2 Switching & MLAG',weightPct:25},
   {id:'l3-eos',number:3,title:'Layer 3 Routing on EOS',weightPct:25},
   {id:'vxlan-dc',number:4,title:'VXLAN & Data Center Foundations',weightPct:15},
   {id:'cvp-auto',number:5,title:'CloudVision, Telemetry & Automation',weightPct:15},
  ],
 },
 {
  id:'arista-ace-p',code:'ACE-P',level:'Professional',title:'Arista DC EVPN-VXLAN & Automation (ACE-P)',
  subtitle:'Clos eBGP Underlay (RFC 7938), BGP EVPN-VXLAN & Symmetric IRB, DCI, AI/RDMA QoS (ECN/PFC) & AVD/ANTA Automation',
  minutesFull:120,passScaled:800,
  note:'Arista now certifies by learning track: Associate, Specialist, Professional and Expert. Use this as practice for those exams.',
  domains:[
   {id:'underlay',number:1,title:'Clos Leaf-Spine Underlay',weightPct:20},
   {id:'evpn',number:2,title:'BGP EVPN-VXLAN Overlay',weightPct:30},
   {id:'dci',number:3,title:'DCI & Multi-Domain',weightPct:15},
   {id:'qos-vis',number:4,title:'Visibility, Telemetry & AI/RDMA QoS',weightPct:15},
   {id:'auto-avd',number:5,title:'EOS Automation, AVD & Ops',weightPct:20},
  ],
 },
];

export const EXAM_STRATEGY_CARDS:{title:string;points:string[]}[]=[
 {title:'1 · Read the LAST sentence first',points:['Cert exam prompts often stack 4 lines of background before the real ask. Read the final question sentence first so you know what to hunt for in the exhibit.','Spot qualifiers like MOST, FIRST, BEST, LEAST, or "Choose two" before touching an answer.']},
 {title:'2 · Respect Timed Pacing & No-Backtrack',points:['Real Cisco exams do NOT let you go back to a previous question once you click Next — Arista exams allow review within the timer.','Budget ~70–85 seconds per MCQ; eliminate 2 wrong answers immediately instead of stalling 5 minutes on one item.']},
 {title:'3 · Dissect CLI Exhibits in 10 seconds',points:['show ip route → Longest Prefix Match FIRST, then [AD/Metric] inside brackets.','show spanning-tree → Compare Root ID vs Bridge ID first; if equal, THIS switch is Root!','show mlag / show bgp evpn → Verify domain-id, peer-link, Loopback1 VTEP IP, and multi-agent routing.','show access-lists → Evaluate top-down FIRST match and remember invisible deny any at the bottom.']},
 {title:'4 · Memorize-Cold Speed Anchors (Cisco & Arista)',points:['Cisco IOS AD: C=0, S=1, eBGP=20, EIGRP=90, OSPF=110, IS-IS=115, iBGP=200 · Arista EOS AD: eBGP=200 & iBGP=200 by default!','BGP Best Path: W-L-L-A-O-M-e-I (Weight, Local-Pref, Local-Orig, AS-Path, Origin, MED, eBGP>iBGP, IGP cost).','EVPN Route Types: T1=EAD, T2=MAC/IP, T3=IMET (BUM flood), T4=ES/DF, T5=IP Prefix.','Arista Stack: Sysdb + MLAG + VARP + TerminAttr + eAPI + AVD + ANTA.']},
];

const TOPIC_TIPS:Record<string,ExamDissection>={
 subnetting:{lookFirst:'Find the prefix length (/26, /28, /30) and compute block size = 256 − interesting octet.',eliminate:'Eliminate ranges whose network address is not a multiple of the block size or that include broadcast as usable.',speedRule:'Block size = 2^(32−prefix); usable hosts = block − 2.'},
 arp:{lookFirst:'Compare source and destination IPs against the subnet mask — same subnet or different subnet?',eliminate:'Never pick the remote server’s MAC when crossing a router; L2 MAC changes at every L3 hop.',speedRule:'Same subnet = ARP target IP; remote subnet = ARP default gateway IP.'},
 optics:{lookFirst:'Check the required distance and speed (≤100 m copper, ≤400 m OM4 SR, >500 m OS2 LR).',eliminate:'Rule out Cat6A past 100 m and MMF SR (850 nm) past 400 m at 10G.',speedRule:'Cat6A 100 m · OM4 SR 850 nm ~400 m · OS2 LR 1310 nm 10 km.'},
 ipv6:{lookFirst:'Check the prefix (2000::/3 GUA, fe80::/10 Link-Local, fc00::/7 ULA, ff00::/8 Multicast) or :: count.',eliminate:'Immediately cross out any IPv6 address using "::" twice or dropping trailing zeros.',speedRule:'Lead zeros drop; :: used ONCE; Ethernet SLAAC always uses /64.'},
 cabling:{lookFirst:'Identify the OSI layer asked (L1 Bits, L2 Frame/MAC, L3 Packet/IP, L4 Segment/Port).',eliminate:'Cross out choices pairing Layer 2 switches with IP routing or Layer 3 packets with MAC tables.',speedRule:'L4 Segment · L3 Packet · L2 Frame · L1 Bits.'},
 hardware:{lookFirst:'Check whether the question asks for PSE switch reserved watts or PD delivered watts.',eliminate:'Do not confuse 802.3af (15.4 W PSE) with 802.3at PoE+ (30 W PSE).',speedRule:'af = 15.4 W PSE · at = 30 W PSE · bt = 60/90 W PSE.'},
 trunk:{lookFirst:'Look for "native VLAN", "untagged", "allowed vlan", or "VTP revision number".',eliminate:'802.1Q never tags native VLAN frames by default; higher VTP revision overwrites lower.',speedRule:'Native VLAN = untagged (must match both ends); VTP highest revision wins.'},
 vlan:{lookFirst:'Check whether traffic stays inside one VLAN (L2 switch) or crosses VLANs (needs L3 router/SVI + ip routing).',eliminate:'A Layer 2 switch never routes broadcasts or unicasts between different VLANs.',speedRule:'1 VLAN = 1 broadcast domain = 1 subnet; inter-VLAN needs ROAS or SVI + ip routing.'},
 stp:{lookFirst:'Look for lowest Bridge ID (Priority + MAC), Root Path Cost, or PortFast + BPDU Guard.',eliminate:'Highest priority NEVER wins STP; PortFast alone without BPDU Guard does not stop loops.',speedRule:'STP Root = lowest BID (24576/28672); Port tie-break = Cost → Sender BID → Sender Port.'},
 etherchannel:{lookFirst:'Check the exact LACP/PAgP mode pair on both ends AND verify speed/duplex/VLAN match.',eliminate:'passive+passive, auto+auto, and active+on NEVER form a negotiated EtherChannel.',speedRule:'LACP needs ≥1 active; PAgP needs ≥1 desirable; static is on+on only.'},
 wireless:{lookFirst:'Check 2.4 GHz vs 5 GHz channels, Split-MAC CAPWAP ports, or Personal (PSK/SAE) vs Enterprise (802.1X/RADIUS).',eliminate:'Any 2.4 GHz channel set other than 1/6/11 overlaps; SAE is WPA3-Personal, not Enterprise.',speedRule:'2.4 GHz = 1, 6, 11 · CAPWAP = UDP 5246/5247 · Enterprise = 802.1X + RADIUS + PMF.'},
 routing:{lookFirst:'Check prefix lengths (/28 vs /24 vs /16) BEFORE looking at Administrative Distance or metric.',eliminate:'Never let a lower AD (/24 Static AD 1) beat a longer prefix (/28 eBGP AD 20).',speedRule:'1) Longest Prefix Match → 2) Lowest AD (C0/S1/B20/E90/O110/R120/iB200) → 3) Metric.'},
 ospf:{lookFirst:'Check Router-ID priority (manual → loopback → physical), Area 0, Hello/Dead timers, or ref-bandwidth.',eliminate:'OSPF neighbors never form FULL across mismatched areas, masks, or Hello/Dead timers.',speedRule:'RID: Manual > Loopback > Physical · Multicast: .5 AllSPF / .6 AllDR · Default ref = 100M.'},
 hsrp:{lookFirst:'Check whether "preempt" is configured and whether the question asks about HSRP vs VRRP.',eliminate:'HSRP does NOT preempt by default — higher priority alone will not reclaim Active after reboot.',speedRule:'HSRP = preempt OFF (0000.0c07.acXX) · VRRP = preempt ON (0000.5e00.01XX).'},
 dhcp:{lookFirst:'Check if the DHCP server is in a DIFFERENT VLAN/subnet from the client.',eliminate:'ip helper-address NEVER goes on the DHCP server port — it goes on the CLIENT VLAN gateway/SVI.',speedRule:'DORA (Discover→Offer→Request→Ack); helper-address goes on the client gateway.'},
 nat:{lookFirst:'Trace Inside vs Outside and Local (private) vs Global (public), or look for "overload" (PAT).',eliminate:'Static 1:1 NAT cannot share one public IP among hundreds of hosts — that requires PAT overload.',speedRule:'Inside Local = host private IP · Inside Global = translated public IP · PAT = overload.'},
 qos:{lookFirst:'Look for real-time voice RTP marking (EF / DSCP 46) and priority queuing (LLQ).',eliminate:'Best Effort FIFO never protects VoIP from bursty file transfers.',speedRule:'Voice = EF (DSCP 46) + LLQ strict priority; trust boundary = access switch/phone.'},
 services:{lookFirst:'Match protocol ↔ port/layer (DNS 53, NTP 123, Syslog 514, SNMP 161/162) or Syslog severity direction.',eliminate:'Remember Syslog level 0 is MOST severe (level 4 logs 0–4, NOT 4–7).',speedRule:'Syslog 0–7: Every Awesome Cisco Engineer Will Need Icecream Daily.'},
 acl:{lookFirst:'Check Standard (src only, near dst) vs Extended (src+dst+port, near src), wildcard = 255−mask, and implicit deny.',eliminate:'An ACL with only deny lines blocks 100% of traffic because of implicit deny ip any any.',speedRule:'Extended → Source · Standard → Destination · First match wins · Implicit deny at end.'},
 security:{lookFirst:'Check trusted vs untrusted ports (DHCP Snooping/DAI), default Port Security mode (Shutdown), or TACACS+ vs RADIUS.',eliminate:'Untrusted ports NEVER trust DHCP Offers; RADIUS does NOT encrypt the full packet body.',speedRule:'Snooping trust = uplinks only · PortSec default = Shutdown · TACACS+ TCP 49 full-encrypt.'},
 automation:{lookFirst:'Spot HTTP CRUD verb (GET/POST/PUT/DELETE), agentless push (Ansible/YAML) vs agent pull (Puppet/Chef), or NETCONF 830.',eliminate:'Ansible never requires switch agents; JSON forbids comments and uses braces/brackets.',speedRule:'GET=Read · POST=Create · PUT=Update · DELETE=Remove · NETCONF=SSH 830 · RESTCONF=HTTPS 443.'},
};

const TOPIC_LAB:Record<string,CcnaLabItem>={
 subnetting:{label:'Drill IPv4 Subnetting & CIDR',kind:'drills',ref:'subnetting'},
 arp:{label:'Drill ARP, Frames & Default Gateway',kind:'drills',ref:'arp-l2'},
 optics:{label:'Fiber & optics 101',kind:'exercise',ref:'optics-101'},
 ipv6:{label:'IPv6 SLAAC & link-local',kind:'exercise',ref:'ipv6-slaac'},
 trunk:{label:'802.1Q trunk & native VLAN',kind:'exercise',ref:'trunk-native'},
 vlan:{label:'Access ports & VLANs',kind:'exercise',ref:'vlans-access'},
 stp:{label:'STP root bridge & PortFast',kind:'exercise',ref:'stp-root-portfast'},
 etherchannel:{label:'LACP EtherChannel bundle',kind:'exercise',ref:'etherchannel-lacp'},
 routing:{label:'Static routes',kind:'exercise',ref:'static-routes'},
 ospf:{label:'Single-area OSPFv2',kind:'exercise',ref:'ospf-single-area'},
 hsrp:{label:'HSRP virtual gateway & tracking',kind:'exercise',ref:'hsrp-tracking'},
 dhcp:{label:'DHCP server & relay',kind:'exercise',ref:'dhcp-relay'},
 nat:{label:'NAT & PAT overload',kind:'exercise',ref:'nat-pat'},
 qos:{label:'QoS for voice traffic',kind:'exercise',ref:'qos-voice'},
 services:{label:'NTP & Syslog',kind:'exercise',ref:'time-and-logs'},
 acl:{label:'Extended ACL filtering',kind:'exercise',ref:'acl-extended'},
 security:{label:'Switch Port Security',kind:'exercise',ref:'port-security'},
 automation:{label:'Protocol Lab: PBR vs SD-WAN',kind:'protolab',ref:'voice-better-link'},
};

const wrapCcna=(q:CcnaQuestion):ExamItem=>({
 id:q.id,track:'ccna-200-301',domain:q.domain,topic:q.topic,format:'single',
 q:q.q,choices:[...q.choices],answer:q.answer,explain:q.explain,verifyCmd:q.verifyCmd,
 tips:TOPIC_TIPS[q.topic]??TOPIC_TIPS.routing,
 labLink:TOPIC_LAB[q.topic],
});

/** 20 additional Cisco-format CCNA items: CLI Exhibits, Multi-Select ("Choose two"), and Drag-and-Drop Matching. */
const CCNA_EXTRA_ITEMS:ExamItem[]=[
 // CLI Exhibits (8)
 {id:'ccna-ex1',track:'ccna-200-301',domain:'connectivity',topic:'routing',format:'single',
  q:'Examine the Cisco IOS routing table exhibit. Which next-hop IP address will R1 use to forward a packet destined for 172.16.20.75?',
  exhibit:`R1# show ip route
Gateway of last resort is 203.0.113.1 to network 0.0.0.0

S*   0.0.0.0/0 [1/0] via 203.0.113.1
O    172.16.0.0/16 [110/20] via 10.0.0.2, GigabitEthernet0/0
S    172.16.20.0/24 [1/0] via 10.0.0.6
O    172.16.20.64/26 [110/15] via 10.0.0.10, GigabitEthernet0/1
D    172.16.20.128/26 [90/2816] via 10.0.0.14, GigabitEthernet0/2`,
  choices:['203.0.113.1 (default static route)','10.0.0.6 (static /24, lowest AD 1)','10.0.0.10 (OSPF /26 covering .64–.127)','10.0.0.14 (EIGRP /26, AD 90)'],answer:2,
  explain:'172.16.20.64/26 covers 172.16.20.64–172.16.20.127, which includes .75. Longest Prefix Match (/26) beats the static /24 (AD 1) and OSPF /16. 172.16.20.128/26 starts at .128 so it does not match .75.',
  verifyCmd:'show ip route 172.16.20.75',
  tips:{lookFirst:'Scan the prefix lengths (/26 vs /24) and check which /26 range actually contains .75.',eliminate:'Cross out .128/26 (too high) and /24 Static (shorter prefix despite AD 1).',speedRule:'LPM ALWAYS beats AD! /26 (.64–.127) wins.'},
  labLink:TOPIC_LAB.routing},
 {id:'ccna-ex2',track:'ccna-200-301',domain:'access',topic:'stp',format:'single',
  q:'Examine the "show spanning-tree vlan 10" output on SW2. What is SW2’s role in VLAN 10, and which port is its Root Port?',
  exhibit:`SW2# show spanning-tree vlan 10
VLAN0010
  Spanning tree enabled protocol rstp
  Root ID    Priority    24586
             Address     001a.a100.1111
             Cost        4
             Port        25 (GigabitEthernet1/0/25)
  Bridge ID  Priority    32778  (priority 32768 sys-id-ext 10)
             Address     001a.a100.2222

Interface        Role Sts Cost      Prio.Nbr Type
---------------- ---- --- --------- -------- ----
Gi1/0/1          Desg FWD 4         128.1    P2p Edge
Gi1/0/25         Root FWD 4         128.25   P2p
Gi1/0/26         Altn BLK 4         128.26   P2p`,
  choices:['SW2 is the Root Bridge; Gi1/0/1 is Root Port','SW2 is a non-root switch; Gi1/0/25 is its Root Port and Gi1/0/26 is an Alternate Blocking port','SW2 is the Root Bridge; Gi1/0/26 is blocking due to BPDU Guard','STP is disabled on VLAN 10'],answer:1,
  explain:'Root ID (24586 / 001a.a100.1111) differs from Bridge ID (32778 / 001a.a100.2222), so SW2 is non-root. The interface table explicitly shows Gi1/0/25 = Root FWD and Gi1/0/26 = Altn BLK.',
  verifyCmd:'show spanning-tree vlan 10',
  tips:{lookFirst:'Compare Root ID Address vs Bridge ID Address, then scan the "Role" column.',eliminate:'If Root ID ≠ Bridge ID, eliminate every option claiming this switch is the Root Bridge.',speedRule:'"This bridge is the root" appears ONLY on the Root Bridge; non-root switches have 1 Root Port.'},
  labLink:TOPIC_LAB.stp},
 {id:'ccna-ex3',track:'ccna-200-301',domain:'access',topic:'trunk',format:'single',
  q:'Examine the trunk exhibit on SW1. Users in VLAN 30 on SW2 cannot reach the VLAN 30 gateway on SW1. What is the exact cause?',
  exhibit:`SW1# show interfaces trunk
Port        Mode         Encapsulation  Status        Native vlan
Gi1/0/24    on           802.1q         trunking      99

Port        Vlans allowed on trunk
Gi1/0/24    10,20,99

Port        Vlans in spanning tree forwarding state and not pruned
Gi1/0/24    10,20,99`,
  choices:['802.1Q encapsulation is unsupported','VLAN 30 is missing from the trunk’s allowed VLAN list on Gi1/0/24','Native VLAN 99 blocks all tagged VLANs','Gi1/0/24 is in err-disabled state'],answer:1,
  explain:'Gi1/0/24 is up and trunking, but "Vlans allowed on trunk" permits only 10, 20, and 99. Fix with "switchport trunk allowed vlan add 30" (always include "add"!).',
  verifyCmd:'show interfaces trunk',
  tips:{lookFirst:'Check the "Vlans allowed on trunk" section for the target VLAN ID (30).',eliminate:'Status says "trunking", so eliminate down/err-disabled or encapsulation errors.',speedRule:'Allowed VLAN list is the #1 CCNA trunk exhibit trap — fix with "allowed vlan add <id>".'},
  labLink:TOPIC_LAB.trunk},
 {id:'ccna-ex4',track:'ccna-200-301',domain:'connectivity',topic:'ospf',format:'single',
  q:'Examine the OSPF neighbor table on R3 (on a shared Ethernet VLAN with 4 routers). Why is R3 showing "2WAY/DROTHER" with neighbor 10.255.0.4?',
  exhibit:`R3# show ip ospf neighbor
Neighbor ID     Pri   State           Dead Time   Address         Interface
10.255.0.1        1   FULL/DR         00:00:34    10.10.1.1       Gi0/0
10.255.0.2        1   FULL/BDR        00:00:38    10.10.1.2       Gi0/0
10.255.0.4        1   2WAY/DROTHER    00:00:31    10.10.1.4       Gi0/0`,
  choices:['MTU mismatch prevented R3 and 10.255.0.4 from converging','Normal behavior: DROther routers form FULL adjacencies only with the DR and BDR, and stay in 2-Way with other DROthers','Area ID mismatch on Gi0/0','OSPF authentication failed with 10.255.0.4'],answer:1,
  explain:'On multi-access broadcast networks, DROther routers form FULL adjacencies ONLY with the DR and BDR to cut LSA flooding overhead. 2WAY/DROTHER between two DROthers is completely healthy!',
  verifyCmd:'show ip ospf neighbor',
  tips:{lookFirst:'See FULL/DR, FULL/BDR, and 2WAY/DROTHER all together on the same interface?',eliminate:'MTU mismatch sticks in EXSTART/EXCHANGE (never 2WAY); area/auth mismatches show NO neighbor at all.',speedRule:'2WAY/DROTHER = NORMAL! EXSTART/EXCHANGE = MTU mismatch!'},
  labLink:TOPIC_LAB.ospf},
 {id:'ccna-ex5',track:'ccna-200-301',domain:'security',topic:'acl',format:'single',
  q:'Examine the extended ACL applied inbound on R1’s Gi0/1 (facing 192.168.10.0/24). What happens when host 192.168.10.5 sends HTTPS (TCP 443) to 10.50.0.10?',
  exhibit:`R1# show access-lists
Extended IP access list BRANCH-IN
    10 deny tcp 192.168.10.0 0.0.0.255 host 10.50.0.10 eq 443
    20 permit tcp host 192.168.10.5 host 10.50.0.10 eq 443
    30 permit ip any any`,
  choices:['Permitted by sequence 20 because host entries are more specific','Denied by sequence 10 because ACLs are evaluated strictly top-down and stop at the FIRST match','Permitted by sequence 30','Dropped by the implicit deny'],answer:1,
  explain:'Unlike routing tables (which use Longest Prefix Match), ACLs evaluate strictly in sequence order (10 → 20 → 30) and stop on the FIRST match. Sequence 10 matches 192.168.10.5 and drops it before line 20 is ever checked.',
  verifyCmd:'show access-lists BRANCH-IN',
  tips:{lookFirst:'Compare sequence 10 vs sequence 20 — does line 10 already include host 192.168.10.5?',eliminate:'Never apply "most specific wins" to ACLs! That is routing tables only.',speedRule:'ACLs = Top-Down FIRST Match! Put specific host rules ABOVE broad subnet rules.'},
  labLink:TOPIC_LAB.acl},
 {id:'ccna-ex6',track:'ccna-200-301',domain:'access',topic:'etherchannel',format:'single',
  q:'Examine the EtherChannel summary on SW1. What do the flags "SU" on Po1 and "(P)" on Gi1/0/1 and Gi1/0/2 indicate?',
  exhibit:`SW1# show etherchannel summary
Flags:  D - down        P - bundled in port-channel
        I - stand-alone s - suspended
        S - Layer2      R - Layer3      U - in use

Group  Port-channel  Protocol    Ports
------+-------------+-----------+--------------------------------
1      Po1(SU)         LACP      Gi1/0/1(P)  Gi1/0/2(P)`,
  choices:['Po1 is a Layer 3 routed bundle currently suspended','Po1 is a Layer 2 EtherChannel in use (up), and both member ports are actively bundled via LACP','Po1 is down because PAgP is required','Gi1/0/1 and Gi1/0/2 are operating as standalone ports'],answer:1,
  explain:'Always read the legend printed right inside the Cisco exhibit: S = Layer 2, U = in use (up), P = bundled in port-channel. (RU = Layer 3 up; SD = Layer 2 down; I = stand-alone.)',
  verifyCmd:'show etherchannel summary',
  tips:{lookFirst:'Read the Flags legend printed right at the top of the exhibit!',eliminate:'Eliminate Layer 3 (that would be RU) and down/standalone (SD / I).',speedRule:'SU = L2 Up · RU = L3 Up · (P) = Bundled · (I) = Stand-alone mismatch.'},
  labLink:TOPIC_LAB.etherchannel},
 {id:'ccna-ex7',track:'ccna-200-301',domain:'connectivity',topic:'hsrp',format:'single',
  q:'Examine the HSRP brief output on R2. Which router is currently forwarding traffic for Virtual IP 10.10.10.1, and is preemption enabled on R2?',
  exhibit:`R2# show standby brief
                     P indicates configured to preempt.
                     |
Interface   Grp  Pri P State   Active          Standby         Virtual IP
Gi0/1       10   110   Standby 10.10.10.2      local           10.10.10.1`,
  choices:['R2 is Active and preempt is enabled','10.10.10.2 (R1) is Active, and preemption is NOT enabled on R2 (the P column is blank, explaining why R2 with Pri 110 stayed Standby)','Virtual IP 10.10.10.1 is down','Both R1 and R2 are Active'],answer:1,
  explain:'Look at the "P" column right next to Pri 110: it is blank (no "P"), so R2 does not have "standby 10 preempt" configured — therefore R2 stays Standby even with higher priority 110 while 10.10.10.2 remains Active.',
  verifyCmd:'show standby brief',
  tips:{lookFirst:'Check the single-character "P" column beside Pri 110 AND the "State" column!',eliminate:'Any answer saying R2 is Active or has preempt enabled contradicts the blank P column.',speedRule:'Higher Pri + State Standby + Blank P column = missing "standby <grp> preempt"!'},
  labLink:TOPIC_LAB.hsrp},
 {id:'ccna-ex8',track:'ccna-200-301',domain:'services',topic:'nat',format:'single',
  q:'Examine the NAT translation table. Which type of NAT is active, and what is the Inside Global address?',
  exhibit:`EDGE# show ip nat translations
Pro Inside global      Inside local       Outside local      Outside global
tcp 198.51.100.2:1024  192.168.1.10:51234 93.184.216.34:443  93.184.216.34:443
tcp 198.51.100.2:1025  192.168.1.25:49811 1.1.1.1:443        1.1.1.1:443`,
  choices:['Static 1:1 NAT; Inside Global is 192.168.1.10','PAT (NAT Overload) sharing Inside Global IP 198.51.100.2 across unique TCP ports (:1024, :1025)','Dynamic pool NAT without ports; Inside Global is 93.184.216.34','IPv6 NAT64'],answer:1,
  explain:'Two different private hosts (192.168.1.10 and .25) share the exact same public Inside Global IP (198.51.100.2) distinguished by translated TCP ports :1024 and :1025 — classic PAT / NAT Overload.',
  verifyCmd:'show ip nat translations',
  tips:{lookFirst:'Spot the same public IP with different `:port` suffixes (:1024, :1025) in the Inside global column.',eliminate:'Static 1:1 NAT has no port translation and cannot map two Inside Locals to one Inside Global.',speedRule:'Same Inside Global IP + different `:ports` = PAT (NAT Overload).'},
  labLink:TOPIC_LAB.nat},

 // Multi-Select "Choose two" (7)
 {id:'ccna-m1',track:'ccna-200-301',domain:'fundamentals',topic:'subnetting',format:'multi',pickCount:2,
  q:'Which TWO statements accurately describe TCP compared to UDP? (Choose two.)',
  choices:['TCP establishes a connection using a 3-way handshake (SYN, SYN-ACK, ACK)','UDP uses sequence numbers and windowing for flow control','TCP detects lost segments and retransmits them in order','UDP is preferred for HTTPS web transfers requiring guaranteed delivery'],
  answers:[0,2],
  explain:'TCP is connection-oriented (3-way handshake) and provides reliable, ordered delivery with sequence numbers, ACKs, and retransmission. UDP is lightweight and best-effort.',
  tips:{lookFirst:'Separate reliable/connection-oriented features (TCP) from lightweight/best-effort features (UDP).',eliminate:'Cross out any claim that UDP does windowing/retransmission or carries HTTPS.',speedRule:'TCP = Handshake + Reliable + Ordered + Flow Control. UDP = Fast + 8-byte header.'}},
 {id:'ccna-m2',track:'ccna-200-301',domain:'access',topic:'etherchannel',format:'multi',pickCount:2,
  q:'Which TWO EtherChannel mode combinations will successfully form a negotiated bundle? (Choose two.)',
  choices:['LACP active ↔ LACP passive','LACP passive ↔ LACP passive','PAgP desirable ↔ PAgP auto','LACP active ↔ Static on'],
  answers:[0,2],
  explain:'LACP active+passive and PAgP desirable+auto both have one active initiator and one listener of the same protocol. passive+passive never initiates; active+on mismatches.',
  verifyCmd:'show etherchannel summary',
  tips:{lookFirst:'Verify BOTH sides use the same protocol AND at least one side initiates.',eliminate:'Eliminate passive+passive (neither starts) and mixed protocol/static (active+on).',speedRule:'LACP: active+(active|passive) · PAgP: desirable+(desirable|auto).'},
  labLink:TOPIC_LAB.etherchannel},
 {id:'ccna-m3',track:'ccna-200-301',domain:'connectivity',topic:'ospf',format:'multi',pickCount:2,
  q:'Which TWO parameters MUST match between two OSPFv2 routers on a shared Ethernet broadcast link to form a neighbor adjacency? (Choose two.)',
  choices:['OSPF Area ID','Router-ID','Hello and Dead interval timers','OSPF process ID number'],
  answers:[0,2],
  explain:'OSPF neighbors must match Area ID, subnet mask, Hello/Dead timers, authentication, and stub flags. Router-IDs MUST be unique, and Process ID is locally significant only.',
  verifyCmd:'show ip ospf interface brief',
  tips:{lookFirst:'Look for parameters that are locally significant or must be UNIQUE — those are traps!',eliminate:'Cross out Router-ID (must be UNIQUE) and Process ID (local only).',speedRule:'OSPF Must Match: Area, Mask, Hello/Dead, Auth, Stub. Must Differ: Router-ID.'},
  labLink:TOPIC_LAB.ospf},
 {id:'ccna-m4',track:'ccna-200-301',domain:'security',topic:'security',format:'multi',pickCount:2,
  q:'Which TWO Layer 2 security features work together so a switch validates incoming ARP packets against dynamically learned DHCP leases? (Choose two.)',
  choices:['DHCP Snooping (builds the IP-MAC-port-VLAN binding table)','Dynamic ARP Inspection (DAI)','OSPF MD5 authentication','CDP version 2'],
  answers:[0,1],
  explain:'DHCP Snooping tracks legitimate DHCP leases in its binding table, and Dynamic ARP Inspection (DAI) checks ARP packets on untrusted ports against that exact table.',
  verifyCmd:'show ip dhcp snooping binding',
  tips:{lookFirst:'Spot the pair "ARP validation" + "DHCP leases" — that always points to DHCP Snooping + DAI.',eliminate:'OSPF auth is Layer 3 routing and CDP is neighbor discovery.',speedRule:'DHCP Snooping builds the table → DAI enforces ARP against that table.'},
  labLink:TOPIC_LAB.security},
 {id:'ccna-m5',track:'ccna-200-301',domain:'services',topic:'services',format:'multi',pickCount:2,
  q:'Which TWO statements about Cisco Discovery Protocol (CDP) and LLDP are true? (Choose two.)',
  choices:['CDP is Cisco proprietary; LLDP (IEEE 802.1AB) is vendor-neutral','Both CDP and LLDP operate at Layer 3 using BGP','Both advertise neighbor hostname, local/remote interface, and capabilities to directly connected devices','LLDP is enabled by default on all Cisco IOS switches while CDP is disabled'],
  answers:[0,2],
  explain:'CDP (Cisco) and LLDP (IEEE 802.1AB) are both Layer 2 neighbor discovery protocols that share directly connected device info. On Cisco IOS, CDP is ON by default and LLDP is OFF by default.',
  verifyCmd:'show lldp neighbors',
  tips:{lookFirst:'Check Layer (always L2!), vendor scope (CDP Cisco / LLDP IEEE), and Cisco default (CDP ON, LLDP OFF).',eliminate:'Cross out Layer 3 / BGP and any claim that Cisco enables LLDP by default over CDP.',speedRule:'CDP = Cisco, L2, default ON · LLDP = IEEE 802.1AB, L2, default OFF on IOS.'}},
 {id:'ccna-m6',track:'ccna-200-301',domain:'automation',topic:'automation',format:'multi',pickCount:2,
  q:'Which TWO characteristics accurately describe Ansible in network automation? (Choose two.)',
  choices:['Agentless — connects to network devices over SSH or NETCONF without installing software on the switch','Requires a Ruby agent installed on every managed switch','Uses human-readable YAML playbooks and an inventory file','Uses a pull-only model where switches check in every 30 minutes'],
  answers:[0,2],
  explain:'Ansible is agentless, push-based (over SSH/NETCONF/REST), written in Python, and uses YAML playbooks + an inventory file.',
  tips:{lookFirst:'Look for the exact Ansible triad: Agentless + Push + YAML.',eliminate:'Ruby agent and pull-model describe Puppet/Chef, not Ansible.',speedRule:'Ansible = Agentless + Push + YAML. Puppet/Chef = Agent + Pull + Ruby.'}},
 {id:'ccna-m7',track:'ccna-200-301',domain:'fundamentals',topic:'ipv6',format:'multi',pickCount:2,
  q:'Which TWO IPv6 address types are routable across multiple subnets inside an organization (not restricted to a single local link)? (Choose two.)',
  choices:['Global Unicast Address (2000::/3)','Link-Local Address (fe80::/10)','Unique Local Address (fc00::/7)','Loopback Address (::1/128)'],
  answers:[0,2],
  explain:'Global Unicast (2000::/3, public internet) and Unique Local (fc00::/7, private internal) are routable between subnets. Link-Local (fe80::/10) is strictly single-link and ::1 is host loopback.',
  tips:{lookFirst:'Separate multi-subnet routable prefixes (GUA + ULA) from single-link/local-only prefixes.',eliminate:'Link-local (fe80::/10) and ::1 NEVER cross a router.',speedRule:'Routable = GUA (2000::/3) + ULA (fc00::/7). Never routed = fe80::/10 & ::1.'},
  labLink:TOPIC_LAB.ipv6},

 // Drag-and-Drop / Matching (5)
 {id:'ccna-dd1',track:'ccna-200-301',domain:'connectivity',topic:'routing',format:'match',
  q:'Drag and drop (or pair) each Cisco IOS route source with its default Administrative Distance.',
  pairs:[
   {left:'Directly Connected',right:'AD 0'},
   {left:'Static Route',right:'AD 1'},
   {left:'External BGP (eBGP)',right:'AD 20'},
   {left:'OSPF',right:'AD 110'},
  ],
  explain:'Cisco IOS default Administrative Distances: Connected = 0, Static = 1, eBGP = 20, EIGRP = 90, OSPF = 110, RIP = 120, iBGP = 200.',
  verifyCmd:'show ip protocols',
  tips:{lookFirst:'Anchor the two extremes first (Connected = 0, OSPF = 110), then place Static (1) and eBGP (20).',eliminate:'Do not confuse eBGP (20 on Cisco IOS) with iBGP (200).',speedRule:'C=0 · S=1 · eBGP=20 · EIGRP=90 · OSPF=110 · RIP=120 · iBGP=200.'}},
 {id:'ccna-dd2',track:'ccna-200-301',domain:'services',topic:'services',format:'match',
  q:'Match each network service to its well-known transport protocol and port number.',
  pairs:[
   {left:'SSH (encrypted CLI)',right:'TCP 22'},
   {left:'NTP (clock sync)',right:'UDP 123'},
   {left:'SNMP polling',right:'UDP 161'},
   {left:'Syslog logging',right:'UDP 514'},
  ],
  explain:'Core CCNA management ports: SSH = TCP 22, NTP = UDP 123, SNMP = UDP 161 (Traps 162), Syslog = UDP 514.',
  tips:{lookFirst:'Lock TCP 22 to SSH immediately; the other three telemetry/sync services all run over UDP.',eliminate:'NTP, SNMP, and Syslog are UDP — never pair them with TCP 22.',speedRule:'SSH TCP 22 · NTP UDP 123 · SNMP UDP 161 · Syslog UDP 514.'}},
 {id:'ccna-dd3',track:'ccna-200-301',domain:'fundamentals',topic:'ipv6',format:'match',
  q:'Match each IPv6 prefix to its address type.',
  pairs:[
   {left:'2000::/3',right:'Global Unicast (public internet)'},
   {left:'fe80::/10',right:'Link-Local (single segment)'},
   {left:'fc00::/7',right:'Unique Local (private internal)'},
   {left:'ff00::/8',right:'Multicast'},
  ],
  explain:'Standard IPv6 address space allocations: 2000::/3 Global Unicast, fe80::/10 Link-Local, fc00::/7 Unique Local (fd00::/8 locally assigned), ff00::/8 Multicast.',
  verifyCmd:'show ipv6 interface brief',
  tips:{lookFirst:'Spot the easy visual cues: "ff" = Multicast, "fe80" = Link-Local, "fc" = Private ULA, "2000" = Global.',eliminate:'Never swap fe80 (Link-Local) with fc00 (Unique Local).',speedRule:'2=Global · fc=Unique Local · fe80=Link-Local · ff=Multicast.'}},
 {id:'ccna-dd4',track:'ccna-200-301',domain:'automation',topic:'automation',format:'match',
  q:'Match each REST API HTTP verb to its CRUD database/controller action.',
  pairs:[
   {left:'GET',right:'Read / retrieve state'},
   {left:'POST',right:'Create a new resource'},
   {left:'PUT',right:'Update / replace a resource'},
   {left:'DELETE',right:'Remove a resource'},
  ],
  explain:'REST APIs map standard HTTP methods cleanly to CRUD: GET = Read, POST = Create, PUT/PATCH = Update, DELETE = Delete.',
  tips:{lookFirst:'GET and DELETE are self-evident; remember POST = Create new, PUT = Replace/Update existing.',eliminate:'Do not swap POST (Create) with PUT (Update/Replace).',speedRule:'C=POST · R=GET · U=PUT/PATCH · D=DELETE.'}},
 {id:'ccna-dd5',track:'ccna-200-301',domain:'security',topic:'security',format:'match',
  q:'Match each Switch Port Security violation mode to its exact switch behavior.',
  pairs:[
   {left:'Shutdown (default)',right:'Err-disables port, drops traffic, logs & counts'},
   {left:'Restrict',right:'Drops traffic, sends Syslog/SNMP & increments counter (port stays up)'},
   {left:'Protect',right:'Drops unauthorized frames silently (no log, no counter, port stays up)'},
  ],
  explain:'Shutdown (default) err-disables the port; Restrict keeps the port up while dropping + logging/counting; Protect drops silently.',
  verifyCmd:'show port-security interface Gi1/0/1',
  tips:{lookFirst:'Remember the escalation ladder: Protect (silent) < Restrict (logs) < Shutdown (err-disables).',eliminate:'Only Shutdown err-disables the interface; Protect NEVER logs.',speedRule:'Protect = Quiet · Restrict = Logs · Shutdown = Err-disable (default).'}},
];

/** 24 original CCNP Enterprise ENCOR 350-401 items across all 6 official domains. */
const CCNP_ENCOR_ITEMS:ExamItem[]=[
 // Architecture (15% -> 4 items)
 {id:'encor-1',track:'ccnp-encor-350-401',domain:'arch',topic:'routing',format:'single',
  q:'In a large enterprise campus moving from a traditional 3-tier access/distribution/core design to a collapsed core (2-tier), which two layers are merged?',
  choices:['Access and WAN Edge','Distribution and Core','Physical and Data Link','Access and Internet Edge'],answer:1,
  explain:'A 2-tier collapsed core merges the Distribution and Core functions into one high-speed redundant switch pair, ideal for small-to-medium campuses where full 3-tier hardware is unnecessary.',
  tips:{lookFirst:'"Collapsed core" always merges Core + Distribution while keeping Access separate.',eliminate:'Access switches still connect end users; WAN edge stays separate.',speedRule:'3-Tier = Access + Dist + Core · 2-Tier Collapsed = Access + (Dist/Core).'}},
 {id:'encor-2',track:'ccnp-encor-350-401',domain:'arch',topic:'wireless',format:'single',
  q:'A wireless client roams between two APs connected to DIFFERENT WLCs on DIFFERENT subnets (Layer 3 inter-controller roaming). How does the Cisco WLC preserve the client’s original IP address without breaking active TCP sessions?',
  choices:['The new WLC issues a new DHCP lease immediately','The original WLC acts as the Anchor controller and tunnels the client’s traffic from the Foreign WLC via EoIP/CAPWAP mobility tunnel','ARP broadcasts bridge the two subnets at Layer 2','The client drops its Wi-Fi association and reconnects via VPN'],answer:1,
  explain:'In Layer 3 roaming, the client’s original controller becomes the Anchor WLC and the new controller becomes the Foreign WLC, tunneling client traffic back to the Anchor so its IP and TCP sessions stay unbroken.',
  verifyCmd:'show mobility summary',
  tips:{lookFirst:'Spot "DIFFERENT subnets" + "preserve original IP" → Anchor + Foreign mobility tunnel!',eliminate:'L2 roaming stays on the same VLAN; issuing a new DHCP IP breaks active TCP flows.',speedRule:'L3 Roaming = Anchor WLC (home subnet) ↔ Foreign WLC (new AP) mobility tunnel.'}},
 {id:'encor-3',track:'ccnp-encor-350-401',domain:'arch',topic:'routing',format:'single',
  q:'On a Cisco router using Cisco Express Forwarding (CEF), which two hardware/memory tables enable fast Layer 3 packet switching without punting packets to the CPU?',
  choices:['STP table and CDP cache','FIB (Forwarding Information Base, derived from RIB) and Adjacency Table (derived from ARP/L2 next-hop rewrite)','BGP table and Syslog buffer','NAT pool and DHCP binding table'],answer:1,
  explain:'CEF builds the FIB (mirror of the routing table for fast prefix lookup) and the Adjacency Table (pre-built Layer 2 rewrite headers from ARP) so packets forward in hardware/data plane without CPU process switching.',
  verifyCmd:'show ip cef',
  tips:{lookFirst:'CEF always equals FIB (L3) + Adjacency Table (L2 rewrite).',eliminate:'RIB and ARP live in the control plane; CEF compiles them into FIB + Adjacency in the data plane.',speedRule:'CEF Data Plane = FIB (from RIB) + Adjacency Table (from ARP).'}},
 {id:'encor-4',track:'ccnp-encor-350-401',domain:'arch',topic:'automation',format:'multi',pickCount:2,
  q:'In Cisco SD-Access campus fabric architecture, which TWO protocols serve as the Control Plane and Data Plane of the Overlay? (Choose two.)',
  choices:['LISP (Control Plane — maps Endpoint IDs to Routing Locators)','VXLAN (Data Plane — encapsulates L2/L3 frames + SGT tags over the IP underlay)','RIPv2','CDP'],
  answers:[0,1],
  explain:'Cisco SD-Access uses LISP for the Overlay Control Plane (EID-to-RLOC mapping), VXLAN for the Overlay Data Plane (carrying SGT security group tags), and Cisco TrustSec for policy.',
  tips:{lookFirst:'Match SD-Access Overlay planes: Control = LISP, Data = VXLAN, Policy = TrustSec/SGT.',eliminate:'RIPv2 and CDP have zero role in SD-Access fabric overlay.',speedRule:'SD-Access: Underlay=IS-IS/OSPF · Control=LISP · Data=VXLAN · Policy=SGT.'}},

 // Virtualization (10% -> 3 items)
 {id:'encor-5',track:'ccnp-encor-350-401',domain:'virt',topic:'routing',format:'single',
  q:'An enterprise wants two departments with OVERLAPPING IPv4 space (10.10.0.0/16) to share one physical router without MPLS. Which feature creates completely separate routing tables on the router?',
  choices:['HSRP groups','VRF-Lite (Virtual Routing and Forwarding)','STP Per-VLAN root','Port Security'],answer:1,
  explain:'VRF-Lite virtualizes the Layer 3 routing table (RIB/FIB) into isolated instances per tenant/department so overlapping IP spaces never collide on the same router.',
  verifyCmd:'show ip route vrf <name>',
  tips:{lookFirst:'"Overlapping IP space" + "one physical router" + "no MPLS" = VRF-Lite.',eliminate:'VLANs separate L2 broadcast domains; HSRP is gateway redundancy, not routing-table isolation.',speedRule:'VLAN = L2 isolation · VRF-Lite = L3 routing-table isolation.'},
  labLink:{label:'Protocol Lab: VRF-Lite vs MPLS L3VPN',kind:'protolab',ref:'vrf-lite-vs-l3vpn'}},
 {id:'encor-6',track:'ccnp-encor-350-401',domain:'virt',topic:'routing',format:'single',
  q:'Why do engineers often run GRE inside IPSec (GRE over IPSec) instead of plain IPSec tunnel mode when running OSPF or EIGRP between two enterprise sites?',
  choices:['IPSec cannot run over IPv4','Standard IPSec tunnel mode does not natively carry multicast routing hellos (OSPF 224.0.0.5 / EIGRP 224.0.0.10); GRE encapsulates multicast into unicast packets, then IPSec encrypts the GRE tunnel','GRE encrypts data stronger than AES-256','GRE eliminates the need for IP addresses'],answer:1,
  explain:'GRE (IP proto 47) supports multicast and dynamic routing protocols but provides ZERO encryption; wrapping GRE inside IPSec gives both dynamic routing (OSPF/EIGRP) and strong encryption.',
  verifyCmd:'show interface Tunnel0',
  tips:{lookFirst:'Spot "OSPF/EIGRP multicast" + "encrypted WAN tunnel" → GRE over IPSec.',eliminate:'GRE alone has NO encryption; classic IPSec alone drops multicast hellos.',speedRule:'GRE = Multicast (no crypto) + IPSec = Crypto → GRE over IPSec = Both!'},
  labLink:{label:'Protocol Lab: Two offices WAN',kind:'protolab',ref:'two-offices'}},
 {id:'encor-7',track:'ccnp-encor-350-401',domain:'virt',topic:'automation',format:'match',
  q:'Match each enterprise virtualization / overlay technology to its core role.',
  pairs:[
   {left:'Type-1 Hypervisor (ESXi/KVM)',right:'Runs directly on bare-metal server hardware'},
   {left:'VRF-Lite',right:'Separates Layer 3 routing tables on one router without MPLS'},
   {left:'VXLAN',right:'Encapsulates Layer 2 Ethernet frames inside UDP over a Layer 3 IP underlay'},
   {left:'GRE',right:'Unencrypted IP-in-IP tunnel carrying unicast & multicast traffic'},
  ],
  explain:'Type-1 hypervisors run on bare metal; VRF-Lite isolates L3 RIBs; VXLAN extends L2 over L3 UDP (4789); GRE tunnels multicast/unicast without encryption.',
  tips:{lookFirst:'Match UDP L2-over-L3 to VXLAN and bare-metal to Type-1 Hypervisor.',eliminate:'Never pair GRE with encryption — GRE is plaintext.',speedRule:'VXLAN=UDP 4789 L2-over-L3 · VRF=L3 RIB isolation · GRE=plaintext multicast tunnel.'}},

 // Infrastructure (30% -> 7 items)
 {id:'encor-8',track:'ccnp-encor-350-401',domain:'infra',topic:'bgp',format:'single',
  q:'Examine the Cisco IOS BGP table exhibit for prefix 198.51.100.0/24. Assuming identical Weight (0) and locally-originated status, which path wins Cisco BGP Best Path Selection and WHY?',
  exhibit:`EDGE# show ip bgp 198.51.100.0/24
BGP routing table entry for 198.51.100.0/24
  65100 65200
    10.0.1.2 from 10.0.1.2 (1.1.1.1)
      Origin IGP, metric 50, localpref 100, valid, external
  65300 65400 65500
    10.0.2.2 from 10.0.2.2 (2.2.2.2)
      Origin IGP, metric 10, localpref 200, valid, external`,
  choices:['10.0.1.2 wins because its AS-Path (2 hops) is shorter','10.0.2.2 wins because Local Preference (200) is higher than 100 and is evaluated BEFORE AS-Path length','10.0.1.2 wins because its router-ID 1.1.1.1 is lower','Both paths are installed via ECMP by default'],answer:1,
  explain:'Cisco BGP Best Path order: 1) Highest Weight → 2) Highest Local Preference → 3) Locally originated → 4) Shortest AS-Path → 5) Origin → 6) Lowest MED. Local-Pref 200 beats Local-Pref 100 before AS-Path is ever checked!',
  verifyCmd:'show ip bgp 198.51.100.0/24',
  tips:{lookFirst:'Walk W-L-L-A-O-M-e-I in exact order: Weight ties (0), then check Local-Pref (200 vs 100) — STOP RIGHT THERE!',eliminate:'Do not jump straight to AS-Path length or lowest Router-ID before checking Local Preference!',speedRule:'BGP Best Path: Weight → Local-Pref (HIGH wins) → Local-Orig → AS-Path (SHORT) → Origin → MED (LOW).'},
  labLink:{label:'Protocol Lab: BGP Path Attributes',kind:'protolab',ref:'bgp-attributes'}},
 {id:'encor-9',track:'ccnp-encor-350-401',domain:'infra',topic:'bgp',format:'single',
  q:'Why do iBGP routers NOT re-advertise routes learned from one iBGP peer to another iBGP peer by default, and what are the two scalable solutions?',
  choices:['Because iBGP uses UDP; solve with TCP','iBGP split-horizon prevents intra-AS routing loops (AS-Path does not change inside one AS); solve at scale with Route Reflectors (RR) or BGP Confederations','Because iBGP ignores Local Preference; solve with RIP','iBGP only supports 2 routers per AS'],answer:1,
  explain:'Inside an AS, AS-Path stays unchanged, so iBGP enforces the split-horizon rule (never re-advertise an iBGP-learned route to another iBGP peer). Route Reflectors (using ORIGINATOR_ID & CLUSTER_LIST for loop prevention) or Confederations avoid an N(N-1)/2 full mesh.',
  verifyCmd:'show ip bgp neighbors',
  tips:{lookFirst:'"iBGP peer → another iBGP peer" = iBGP split-horizon rule.',eliminate:'Full mesh works for 3 routers, not at scale; RR & Confederations are the scalable answers.',speedRule:'iBGP Split-Horizon → Solve with Full Mesh (small), Route Reflectors, or Confederations.'},
  labLink:{label:'Protocol Lab: BGP Path Attributes',kind:'protolab',ref:'bgp-attributes'}},
 {id:'encor-10',track:'ccnp-encor-350-401',domain:'infra',topic:'ospf',format:'match',
  q:'Match each OSPFv2 LSA Type to the router that originates it and what it describes.',
  pairs:[
   {left:'LSA Type 1 (Router)',right:'Generated by every router describing its links inside one area'},
   {left:'LSA Type 2 (Network)',right:'Generated by the DR on a multi-access broadcast segment'},
   {left:'LSA Type 3 (Summary)',right:'Generated by an ABR advertising inter-area subnets'},
   {left:'LSA Type 5 (AS External)',right:'Generated by an ASBR advertising redistributed external routes'},
  ],
  explain:'Core OSPF LSAs: Type 1 = Router (intra-area), Type 2 = Network (DR), Type 3 = Summary (ABR inter-area), Type 4 = ASBR Summary (ABR), Type 5 = External (ASBR), Type 7 = NSSA External.',
  verifyCmd:'show ip ospf database',
  tips:{lookFirst:'Pair DR → Type 2, ABR → Type 3, ASBR → Type 5, Every Router → Type 1.',eliminate:'ABRs never originate Type 5 (that’s the ASBR’s job); Type 1 stays inside its area.',speedRule:'OSPF LSAs: 1=Router · 2=DR · 3=ABR · 4=ASBR-Sum · 5=ASBR-Ext · 7=NSSA.'}},
 {id:'encor-11',track:'ccnp-encor-350-401',domain:'infra',topic:'stp',format:'single',
  q:'Why do large campuses with 500 VLANs deploy Multiple Spanning Tree Protocol (MSTP / IEEE 802.1s) instead of Rapid PVST+?',
  choices:['MSTP removes the need for VLANs','MSTP maps groups of VLANs onto a small number of STP instances (e.g. 2 instances instead of 500), slashing switch CPU/BPDU overhead while keeping per-instance load balancing','Rapid PVST+ cannot run on 10G links','MSTP disables Root Bridge election'],answer:1,
  explain:'Rapid PVST+ runs one full STP instance per VLAN (500 VLANs = 500 BPDU streams & topology calculations). MSTP maps hundreds of VLANs onto just a handful of instances while still load-balancing across dual cores.',
  verifyCmd:'show spanning-tree mst configuration',
  tips:{lookFirst:'Spot "hundreds of VLANs" + "CPU/BPDU overhead" + "multiple instances" → MSTP (802.1s).',eliminate:'MSTP still elects root bridges and preserves VLAN separation.',speedRule:'PVST+ = 1 tree/VLAN · MSTP (802.1s) = many VLANs mapped to few STP instances.'}},
 {id:'encor-12',track:'ccnp-encor-350-401',domain:'infra',topic:'routing',format:'single',
  q:'In IPv4 Multicast using PIM Sparse Mode (PIM-SM), what is the role of the Rendezvous Point (RP)?',
  choices:['It assigns DHCP addresses to multicast receivers','It serves as the central meeting point where multicast sources register and receivers initially join the shared tree (*,G) before optionally switching to the Shortest Path Tree (S,G)','It blocks all IGMP joins on switches','It replaces BGP between ISPs'],answer:1,
  explain:'In PIM-SM, receivers join the (*,G) shared tree rooted at the RP, and first-hop routers register active sources with the RP so traffic flows only where requested.',
  verifyCmd:'show ip pim rp mapping',
  tips:{lookFirst:'PIM-SM + RP = shared (*,G) meeting point before SPT (S,G) switchover.',eliminate:'PIM-Dense Mode floods-and-prunes without an RP; IGMP Snooping runs on L2 switches.',speedRule:'PIM-SM: Receivers → (*,G) at RP → optional (S,G) Shortest Path Tree.'},
  labLink:{label:'Protocol Lab: IGMP Snooping & Multicast',kind:'protolab',ref:'igmp-snooping'}},
 {id:'encor-13',track:'ccnp-encor-350-401',domain:'infra',topic:'bgp',format:'single',
  q:'R1 (AS 65001) learns prefix 203.0.113.0/24 from eBGP peer ISP-1 (198.51.100.1) and advertises it to iBGP peer R2. On R2, the route appears in "show ip bgp" WITHOUT the ">" best-path marker. What is the classic cause?',
  choices:['R2’s BGP process is shut down','By default eBGP does NOT change the NEXT_HOP attribute when advertising to iBGP, so R2 cannot reach 198.51.100.1 — fix with "neighbor <R2> next-hop-self" on R1','R2 needs a shorter AS-Path','iBGP requires OSPF Area 1'],answer:1,
  explain:'When R1 advertises an eBGP-learned prefix into iBGP, it keeps ISP-1’s IP (198.51.100.1) as NEXT_HOP. If R2 has no IGP route to that external link, the prefix is invalid (no ">"). Configuring "next-hop-self" on R1 fixes it cleanly.',
  verifyCmd:'show ip bgp',
  tips:{lookFirst:'Route in iBGP table with NO ">" best-path symbol = UNREACHABLE NEXT_HOP!',eliminate:'If the prefix is already in R2’s BGP table, the BGP peering is UP — don’t pick peering-down answers.',speedRule:'eBGP → iBGP missing ">" = configure "next-hop-self" on the edge router!'},
  labLink:{label:'Protocol Lab: BGP Path Attributes',kind:'protolab',ref:'bgp-attributes'}},
 {id:'encor-14',track:'ccnp-encor-350-401',domain:'infra',topic:'stp',format:'multi',pickCount:2,
  q:'Which TWO STP protection features prevent an unintended switch from hijacking the Root Bridge role OR prevent a unidirectional fiber failure from turning a blocked port into Forwarding? (Choose two.)',
  choices:['Root Guard (blocks a port if a superior BPDU arrives)','Loop Guard (puts a non-designated port into loop-inconsistent state if BPDUs stop arriving)','PortFast','VTP Client mode'],
  answers:[0,1],
  explain:'Root Guard protects Root Bridge placement by blocking ports that receive superior BPDUs; Loop Guard prevents unidirectional link failures from causing a blocking port to transition to Forwarding when BPDUs vanish.',
  verifyCmd:'show spanning-tree inconsistentports',
  tips:{lookFirst:'Match exact threats: Superior BPDU hijack → Root Guard; Missing BPDUs on non-designated port → Loop Guard.',eliminate:'PortFast is for end-host access ports, never inter-switch trunks.',speedRule:'Superior BPDU = Root Guard · Missing BPDUs = Loop Guard · Rogue switch on host port = BPDU Guard.'}},

 // Network Assurance (10% -> 3 items)
 {id:'encor-15',track:'ccnp-encor-350-401',domain:'assure',topic:'services',format:'match',
  q:'Match each Cisco packet-capture / telemetry monitoring feature to its exact capability.',
  pairs:[
   {left:'SPAN (Local)',right:'Mirrors traffic to a destination analyzer port on the SAME switch'},
   {left:'RSPAN',right:'Mirrors traffic across switches via a dedicated Layer 2 RSPAN VLAN'},
   {left:'ERSPAN',right:'Encapsulates mirrored traffic in GRE over a Layer 3 routed network'},
   {left:'Flexible NetFlow',right:'Exports flow metadata (src/dst IP, ports, byte counts) rather than full packet payloads'},
  ],
  explain:'SPAN is local-switch; RSPAN spans L2 trunks via a special RSPAN VLAN; ERSPAN routes mirrored frames inside GRE across L3; NetFlow exports lightweight flow statistics.',
  verifyCmd:'show monitor session all',
  tips:{lookFirst:'Look at the letters: SPAN = local, R(emote)SPAN = L2 VLAN, E(ncapsulated)RSPAN = L3 GRE, NetFlow = metadata.',eliminate:'NetFlow never mirrors full packet payloads — that’s SPAN/ERSPAN.',speedRule:'SPAN=Same Switch · RSPAN=L2 VLAN · ERSPAN=L3 GRE · NetFlow=Flow stats.'}},
 {id:'encor-16',track:'ccnp-encor-350-401',domain:'assure',topic:'services',format:'single',
  q:'You want a router to actively send ICMP probes to 8.8.8.8 every 5 seconds and automatically withdraw a static default route if probes fail. Which pair of IOS features accomplishes this?',
  choices:['CDP + LLDP','IP SLA (probe) paired with Object Tracking ("track 1 ip sla 1 reachability") referenced on the static route','SNMP traps + Syslog','Port Security + BPDU Guard'],answer:1,
  explain:'IP SLA generates active reachability/latency probes, Object Tracking exposes the probe state as up/down, and attaching "track 1" to an "ip route" or HSRP priority triggers automatic failover.',
  verifyCmd:'show ip sla summary',
  tips:{lookFirst:'"Actively send probes" + "withdraw static route on failure" = IP SLA + Object Tracking.',eliminate:'SNMP/Syslog only alert humans; they do not dynamically alter the routing table.',speedRule:'Active Probe = IP SLA · Dynamic Failover Hook = Object Tracking ("track N").'}},
 {id:'encor-17',track:'ccnp-encor-350-401',domain:'assure',topic:'automation',format:'single',
  q:'Which Cisco IOS onboard automation feature watches for a Syslog pattern, CLI command, or interface counter threshold and automatically executes a local CLI action script on the device?',
  choices:['Embedded Event Manager (EEM)','NTP Stratum 1','VRRP','DHCP Relay'],answer:0,
  explain:'EEM applets run directly on Cisco IOS/IOS-XE/NX-OS, triggering local CLI actions or alerts automatically in response to Syslog events, timers, IP SLA changes, or specific typed commands.',
  verifyCmd:'show event manager policy registered',
  tips:{lookFirst:'"Onboard / local event trigger → run CLI actions" = Embedded Event Manager (EEM).',eliminate:'Ansible/RESTCONF run from an external controller; EEM runs locally on the router/switch.',speedRule:'Local On-Box Event → Action = EEM ("event manager applet").'}},

 // Security (20% -> 4 items)
 {id:'encor-18',track:'ccnp-encor-350-401',domain:'sec',topic:'security',format:'single',
  q:'Which feature protects a router’s own CPU (OSPF, BGP, SSH, ARP) from denial-of-service floods by classifying and rate-limiting traffic specifically destined TO the router itself?',
  choices:['PortFast','Control Plane Policing (CoPP)','Standard outbound ACL on WAN','VTP Transparent'],answer:1,
  explain:'CoPP applies an MQC QoS service-policy to the logical "control-plane" interface so legitimate routing/management packets are protected while floods aimed at the router CPU are policed.',
  verifyCmd:'show policy-map control-plane',
  tips:{lookFirst:'"Protect router CPU" + "rate-limit traffic destined TO the router" = Control Plane Policing (CoPP).',eliminate:'Transit data-plane ACLs do not selectively rate-limit CPU-bound control protocols cleanly.',speedRule:'Protect Router CPU = CoPP ("control-plane" + "service-policy input").'}},
 {id:'encor-19',track:'ccnp-encor-350-401',domain:'sec',topic:'security',format:'single',
  q:'In IEEE 802.1X Port-Based Network Access Control, what are the three exact roles of the user PC, the access switch, and Cisco ISE / RADIUS server?',
  choices:['Client / Router / Firewall','Supplicant (PC), Authenticator (Access Switch), and Authentication Server (RADIUS / ISE)','Master / Slave / Backup','Anchor / Foreign / Mobility'],answer:1,
  explain:'802.1X roles: Supplicant = endpoint requesting access (EAPoL), Authenticator = switch/WLC acting as gatekeeper (converts EAPoL ↔ RADIUS), Authentication Server = RADIUS/ISE verifying credentials.',
  verifyCmd:'show dot1x all',
  tips:{lookFirst:'Map PC → Supplicant, Switch → Authenticator, RADIUS/ISE → Authentication Server.',eliminate:'Anchor/Foreign are WLC roaming roles, not 802.1X roles.',speedRule:'802.1X: Supplicant (PC) → Authenticator (Switch) → Auth Server (RADIUS).'},
  labLink:{label:'Protocol Lab: 802.1X / MAB NAC Modes',kind:'protolab',ref:'nac-modes'}},
 {id:'encor-20',track:'ccnp-encor-350-401',domain:'sec',topic:'security',format:'single',
  q:'Why does Cisco TrustSec use Security Group Tags (SGTs) carried in the VXLAN/CMD header instead of maintaining massive IP-based Access Control Lists on every router?',
  choices:['SGTs disable encryption','SGTs decouple security policy from IP addresses — users/devices receive a role tag at authentication (ISE) so policy stays simple and follows them anywhere on the fabric','SGTs replace DNS','IP ACLs cannot filter TCP'],answer:1,
  explain:'IP-based ACLs explode in size as subnets grow and users roam. SGTs tag traffic by business role (e.g., Employee vs IoT vs Contractor) and enforce a concise SGACL matrix independent of IP addresses.',
  tips:{lookFirst:'"Role-based policy decoupled from IP addresses" = TrustSec SGTs.',eliminate:'SGTs work WITH encryption/VXLAN and never replace DNS.',speedRule:'TrustSec SGT = Role Tag assigned by ISE → IP-independent segmentation.'}},
 {id:'encor-21',track:'ccnp-encor-350-401',domain:'sec',topic:'security',format:'multi',pickCount:2,
  q:'Which TWO statements accurately describe Cisco IOS Role-Based CLI Access (Parser Views) and AAA command authorization? (Choose two.)',
  choices:['TACACS+ supports per-command authorization so junior operators can run "show" commands without entering "configure terminal"','RADIUS encrypts every CLI command sent during an SSH session','Parser Views can restrict which CLI commands a local user is allowed to see and run','Enabling "service password-encryption" activates TACACS+'],
  answers:[0,2],
  explain:'TACACS+ separates Authorization to check individual CLI commands against a central server, while local Parser Views restrict commands per role without an external server.',
  tips:{lookFirst:'Pair per-command central authz with TACACS+ and local command restriction with Parser Views.',eliminate:'RADIUS encrypts only the password (and has no per-command CLI authz); service password-encryption is weak Type-7 local obfuscation.',speedRule:'Central per-command authz = TACACS+ · Local command restriction = Parser Views.'}},

 // Automation (15% -> 3 items)
 {id:'encor-22',track:'ccnp-encor-350-401',domain:'auto',topic:'automation',format:'single',
  q:'A Python script using the `requests` library calls a Cisco IOS-XE RESTCONF endpoint to update ONE interface description without overwriting the entire interface resource. Which HTTP method & header should it send?',
  choices:['GET with Content-Type: text/plain','PATCH with Content-Type: application/yang-data+json over HTTPS (TCP 443)','DELETE over Telnet TCP 23','POST over SNMP UDP 161'],answer:1,
  explain:'RESTCONF uses HTTPS (TCP 443) with media type `application/yang-data+json` (or `+xml`). PATCH performs a partial update; PUT replaces the entire resource.',
  tips:{lookFirst:'"Update ONE field without overwriting the whole resource" = PATCH! Plus RESTCONF media type = `application/yang-data+json`.',eliminate:'GET only reads; DELETE removes; RESTCONF always runs over HTTPS 443.',speedRule:'RESTCONF: HTTPS 443 · `application/yang-data+json` · PATCH = partial update, PUT = full replace.'}},
 {id:'encor-23',track:'ccnp-encor-350-401',domain:'auto',topic:'automation',format:'single',
  q:'Compare NETCONF and RESTCONF for CCNP ENCOR: which statement is accurate?',
  choices:['NETCONF runs over SSH (TCP 830) using XML and supports candidate/running datastores with atomic commit/rollback; RESTCONF runs over HTTPS (TCP 443) using JSON or XML','RESTCONF uses SSH TCP 830 and binary Protobuf','NETCONF uses HTTP GET only','Neither uses YANG data models'],answer:0,
  explain:'Both NETCONF and RESTCONF are backed by YANG models. NETCONF (SSH 830, XML) offers rich datastore operations (lock, candidate, confirmed-commit); RESTCONF (HTTPS 443, JSON/XML) offers a simpler RESTful API.',
  verifyCmd:'show netconf-yang sessions',
  tips:{lookFirst:'Lock NETCONF = SSH 830 + XML + candidate datastore; RESTCONF = HTTPS 443 + JSON/XML.',eliminate:'Cross out any claim that either protocol skips YANG or swaps ports 830/443.',speedRule:'NETCONF = SSH 830 / XML / Datastores · RESTCONF = HTTPS 443 / JSON or XML.'}},
 {id:'encor-24',track:'ccnp-encor-350-401',domain:'auto',topic:'automation',format:'single',
  q:'In model-driven streaming telemetry (gNMI / dial-out telemetry) vs legacy SNMP polling, why do modern enterprise & DC networks prefer streaming telemetry?',
  choices:['SNMP cannot run over IPv4','Devices push real-time structured YANG data continuously (or on-change) at sub-second cadence without CPU-heavy periodic SNMP GET polling loops','Streaming telemetry replaces OSPF','SNMPv3 has no encryption'],answer:1,
  explain:'Instead of an NMS hammering hundreds of devices with repetitive SNMP polls every 5 minutes, model-driven telemetry pushes structured YANG state streams on-change or at high cadence with much lower overhead.',
  tips:{lookFirst:'"Push real-time structured data" vs "periodic pull polling" = Streaming Telemetry vs SNMP.',eliminate:'SNMPv3 DOES have encryption (authPriv); telemetry does not replace routing protocols.',speedRule:'SNMP = Periodic Pull · Streaming Telemetry = Real-Time YANG Push.'}},
];

/** 20 original CCNP Enterprise ENARSI 300-410 troubleshooting-focused items across all 4 official domains. */
const CCNP_ENARSI_ITEMS:ExamItem[]=[
 // Layer 3 Technologies (35% -> 7 items)
 {id:'enarsi-1',track:'ccnp-enarsi-300-410',domain:'l3',topic:'routing',format:'single',
  q:'Examine the EIGRP topology output on R1 for 10.50.0.0/24. Why does R1 install 10.0.2.2 as a Feasible Successor (instant backup path without SIA queries)?',
  exhibit:`R1# show ip eigrp topology 10.50.0.0/24
P 10.50.0.0/24, 1 successors, FD is 30720
        via 10.0.1.2 (30720/28160), GigabitEthernet0/0
        via 10.0.2.2 (35840/25600), GigabitEthernet0/1`,
  choices:['Because 10.0.2.2’s Feasible Distance (35840) is higher than 30720','Because 10.0.2.2’s Reported/Advertised Distance (25600) is STRICTLY LESS than the current Successor’s Feasible Distance (30720)','Because both paths have identical bandwidth','Because EIGRP installs every received path as a Feasible Successor'],answer:1,
  explain:'EIGRP Feasibility Condition: a backup path is loop-free (a Feasible Successor) ONLY if its Reported Distance (RD / second number = 25600) is strictly less than the Successor’s Feasible Distance (FD = 30720).',
  verifyCmd:'show ip eigrp topology',
  tips:{lookFirst:'Compare the SECOND number of the backup (25600) against the FIRST number of the successor (30720)!',eliminate:'Equal (`<=`) is NOT enough — the Feasibility Condition requires strictly less (`RD < FD`).',speedRule:'EIGRP Feasibility Condition: Backup RD < Successor FD → Loop-free Feasible Successor!'}},
 {id:'enarsi-2',track:'ccnp-enarsi-300-410',domain:'l3',topic:'routing',format:'single',
  q:'An engineer redistributes OSPF routes into EIGRP on R4, yet ZERO OSPF routes appear on downstream EIGRP routers. What is the #1 missing configuration?',
  choices:['EIGRP requires Area 0','EIGRP defaults redistributed routes to an INFINITE seed metric unless you configure "default-metric" or a "metric" clause on the redistribute statement','OSPF routes cannot be redistributed into EIGRP','R4 needs "no auto-summary"'],answer:1,
  explain:'When redistributing into EIGRP or RIP, Cisco IOS assigns an infinite seed metric by default so routes are dropped unless you supply a seed metric (`metric <bw> <delay> <rel> <load> <mtu>` or `default-metric`). (OSPF defaults to E2 cost 20, and remember `subnets`!)',
  verifyCmd:'show ip protocols',
  tips:{lookFirst:'Redistributing INTO EIGRP or RIP with zero routes appearing = missing SEED METRIC!',eliminate:'Into OSPF, the classic trap is missing the `subnets` keyword; into EIGRP/RIP, it is the infinite seed metric.',speedRule:'Into EIGRP/RIP = set Seed Metric! Into OSPF = include `subnets` keyword!'}},
 {id:'enarsi-3',track:'ccnp-enarsi-300-410',domain:'l3',topic:'ospf',format:'single',
  q:'An OSPF stub area ABR is configured with "area 10 stub no-summary". Which OSPF LSA types are BLOCKED from entering Area 10, and what replaces them?',
  choices:['Only Type 1 LSAs are blocked','Type 3 (inter-area summary), Type 4, and Type 5 (external) LSAs are ALL blocked and replaced by a single Type 3 default route (0.0.0.0/0)','Only Type 5 LSAs are blocked while all Type 3 summaries enter','No default route is injected'],answer:1,
  explain:'"area 10 stub no-summary" creates a Cisco Totally Stubby Area: it blocks Type 3, 4, and 5 LSAs and injects ONE Type 3 default route (0.0.0.0/0), keeping branch LSDBs tiny.',
  verifyCmd:'show ip ospf database',
  tips:{lookFirst:'Spot the keyword `"no-summary"` → Totally Stubby → blocks Type 3 + 4 + 5!',eliminate:'Plain "stub" blocks only Type 4 & 5 (allows Type 3); "no-summary" blocks Type 3 too.',speedRule:'Stub = blocks 4,5 · Totally Stubby (`no-summary`) = blocks 3,4,5 + injects 0/0.'}},
 {id:'enarsi-4',track:'ccnp-enarsi-300-410',domain:'l3',topic:'routing',format:'single',
  q:'Which prefix-list statement matches ALL subnets inside 10.10.0.0/16 whose prefix length is /24, /25, or /26 (and does NOT match 10.10.0.0/16 itself)?',
  choices:['ip prefix-list NETS permit 10.10.0.0/16 le 26','ip prefix-list NETS permit 10.10.0.0/16 ge 24 le 26','ip prefix-list NETS permit 10.10.0.0/24 ge 16','ip prefix-list NETS permit 10.10.0.0/16'],answer:1,
  explain:'`10.10.0.0/16 ge 24 le 26` checks the first 16 bits (`10.10.*`) and requires mask length between 24 and 26 inclusive. Omitting `ge 24` (`le 26` alone) would also match /16 through /23!',
  verifyCmd:'show ip prefix-list NETS',
  tips:{lookFirst:'Verify the golden prefix-list rule: `len < ge <= le`! Here `16 < 24 <= 26`.',eliminate:'`le 26` without `ge 24` matches /16–/23; `ge 16` after `/24` is invalid syntax (`ge` must exceed `/len`).',speedRule:'Prefix-List Order: `prefix/len ge <min> le <max>` where `len < ge <= le`.'}},
 {id:'enarsi-5',track:'ccnp-enarsi-300-410',domain:'l3',topic:'bgp',format:'single',
  q:'Your dual-homed enterprise (AS 65010) advertises 198.51.100.0/24 to ISP-A and ISP-B. You want ALL OUTBOUND traffic from your internal routers to prefer ISP-A, while keeping ISP-B as automatic failover. Which BGP attribute do you raise inbound from ISP-A?',
  choices:['MED (set higher on ISP-A)','Local Preference (e.g., set local-preference 200 inbound from ISP-A, leaving ISP-B at default 100)','AS-Path Prepend inbound from ISP-A','BGP community no-advertise'],answer:1,
  explain:'Local Preference is propagated across your entire AS via iBGP (higher wins) and is the cleanest tool to steer ALL internal routers’ OUTBOUND exit point. (AS-Path Prepend outbound is used to influence INBOUND return traffic.)',
  verifyCmd:'show ip bgp',
  tips:{lookFirst:'Check traffic direction: OUTBOUND exit across your AS = Local Preference (higher wins)!',eliminate:'AS-Path Prepend steers INBOUND traffic from the internet; higher MED is WORSE, not better.',speedRule:'Outbound (whole AS) = HIGH Local-Pref · Inbound = SHORT AS-Path (prepend backup) or LOW MED.'},
  labLink:{label:'Protocol Lab: BGP Path Attributes',kind:'protolab',ref:'bgp-attributes'}},
 {id:'enarsi-6',track:'ccnp-enarsi-300-410',domain:'l3',topic:'bgp',format:'single',
  q:'You advertise 198.51.100.0/24 to ISP-A with the well-known BGP community `no-export`. What will ISP-A do with that prefix?',
  choices:['Drop the prefix immediately','Install and advertise it inside ISP-A’s own AS (iBGP), but NOT advertise it to any external eBGP peers','Advertise it to the entire global internet','Strip the AS-Path'],answer:1,
  explain:'Well-known BGP communities: `no-export` = do not advertise to eBGP peers (stays inside neighbor’s AS); `no-advertise` = do not advertise to ANY BGP peer (neither iBGP nor eBGP).',
  verifyCmd:'show ip bgp community no-export',
  tips:{lookFirst:'Distinguish `no-export` (stays inside neighbor’s AS, no eBGP) vs `no-advertise` (stops at that single router).',eliminate:'`no-export` does NOT drop the route locally — the neighbor still uses it inside its own AS.',speedRule:'no-export = No eBGP · no-advertise = No BGP peers at all (iBGP or eBGP).'}},
 {id:'enarsi-7',track:'ccnp-enarsi-300-410',domain:'l3',topic:'routing',format:'single',
  q:'Policy-Based Routing (PBR) is applied via "ip policy route-map VOICE-PBR" on R1’s LAN interface. When does R1 evaluate PBR relative to the normal destination routing table?',
  choices:['Only after the normal routing table drops the packet','BEFORE the normal destination routing table lookup — matching packets follow the route-map’s `set ip next-hop`, while non-matching packets fall through to normal routing','Only for outbound traffic leaving the WAN','PBR only works with RIP'],answer:1,
  explain:'PBR intercepts incoming packets on the configured ingress interface BEFORE standard destination-based RIB/FIB lookup. Any packet not matched (or denied by the route-map) falls back to normal routing rather than being dropped.',
  verifyCmd:'show route-map VOICE-PBR',
  tips:{lookFirst:'PBR runs INBOUND before normal routing, and a `deny` in a PBR route-map means "use normal routing", NOT drop packet!',eliminate:'PBR does not drop unmatched packets — it hands them to the normal routing table.',speedRule:'PBR = Inbound BEFORE routing table · Route-map deny = fall back to normal RIB.'},
  labLink:{label:'Protocol Lab: PBR vs SD-WAN',kind:'protolab',ref:'voice-better-link'}},

 // VPN Technologies (20% -> 4 items)
 {id:'enarsi-8',track:'ccnp-enarsi-300-410',domain:'vpn',topic:'routing',format:'single',
  q:'In MPLS Layer 3 VPN (MP-BGP), what is the exact difference between a Route Distinguisher (RD) and a Route Target (RT)?',
  choices:['They are identical synonyms','RD (64-bit) makes overlapping customer IPv4 prefixes globally unique as 96-bit VPNv4 routes; RT (BGP extended community) controls WHICH VRFs export and import those routes','RT encrypts MPLS labels while RD runs OSPF','RD is used only for IPv6'],answer:1,
  explain:'Classic CCNP exam distinction: RD = uniqueness (turns 10.1.1.0/24 into 65000:100:10.1.1.0/24 VPNv4); RT = topology/import-export policy (which customer VRFs share routes).',
  verifyCmd:'show bgp vpnv4 unicast all',
  tips:{lookFirst:'Separate UNIQUENESS (RD = Distinguisher) from IMPORT/EXPORT POLICY (RT = Target)!',eliminate:'Never pick answers that swap RD and RT or claim they encrypt payloads.',speedRule:'RD = Makes overlapping IPs unique (VPNv4) · RT = Controls VRF import/export.'},
  labLink:{label:'Protocol Lab: VRF-Lite vs MPLS L3VPN',kind:'protolab',ref:'vrf-lite-vs-l3vpn'}},
 {id:'enarsi-9',track:'ccnp-enarsi-300-410',domain:'vpn',topic:'routing',format:'single',
  q:'In an MPLS L3VPN core, PE1 pushes TWO MPLS labels onto a customer packet before sending it to P1. What are the Outer (Transport) and Inner (VPN) labels used for?',
  choices:['Both labels identify the customer VLAN','Outer label (learned via LDP) switches the packet across P routers to egress PE2; Inner label (learned via MP-BGP) tells PE2 which customer VRF/interface to forward the packet to','Outer label is BGP and Inner label is OSPF','Inner label is stripped by every P router'],answer:1,
  explain:'P routers inspect ONLY the Outer LDP transport label (and penultimate P performs PHP — popping it before PE2), while PE2 reads the Inner MP-BGP VPN label to pick the exact customer VRF.',
  verifyCmd:'show mpls forwarding-table',
  tips:{lookFirst:'Outer = LDP Transport (core P routers) · Inner = MP-BGP VPN (egress PE VRF).',eliminate:'P routers are BGP-free and NEVER inspect the inner VPN label.',speedRule:'MPLS Stack: Top/Outer = LDP (core hop-by-hop) · Bottom/Inner = MP-BGP (VRF at egress PE).'}},
 {id:'enarsi-10',track:'ccnp-enarsi-300-410',domain:'vpn',topic:'routing',format:'single',
  q:'How does DMVPN Phase 3 improve scalability over DMVPN Phase 2 while still enabling direct spoke-to-spoke tunnels?',
  choices:['Phase 3 eliminates IPSec','Phase 3 allows the Hub to summarize routes to spokes and uses NHRP Redirect (on Hub) + NHRP Shortcut (on Spokes) to dynamically build direct spoke-to-spoke tunnels on demand','Phase 3 requires static point-to-point GRE tunnels between every spoke pair','Phase 3 sends all spoke-to-spoke traffic permanently through the Hub'],answer:1,
  explain:'Phase 1 routes all spoke-to-spoke via the Hub; Phase 2 allows direct spoke-to-spoke but forbids hub summarization (must preserve next-hop); Phase 3 adds `ip nhrp redirect` (Hub) + `ip nhrp shortcut` (Spoke) so hubs CAN summarize AND spokes still build direct tunnels.',
  verifyCmd:'show dmvpn',
  tips:{lookFirst:'Phase 1 = Hub-and-spoke only · Phase 2 = Direct spoke, NO summarization · Phase 3 = Summarization + Redirect/Shortcut!',eliminate:'Cross out any claim that Phase 3 removes IPSec or requires static spoke-to-spoke GRE.',speedRule:'DMVPN Phase 3 = `ip nhrp redirect` (Hub) + `ip nhrp shortcut` (Spoke) + Hub Summarization.'}},
 {id:'enarsi-11',track:'ccnp-enarsi-300-410',domain:'vpn',topic:'routing',format:'multi',pickCount:2,
  q:'Examine why a DMVPN spoke fails to register with the Hub (show dmvpn shows no peers). Which TWO misconfigurations commonly break NHRP registration over mGRE? (Choose two.)',
  choices:['Missing `ip nhrp network-id` on the tunnel or mismatched `ip nhrp authentication` between Hub and Spoke','Missing `ip nhrp nhs <hub-tunnel-ip>` or wrong `ip nhrp map <hub-tunnel-ip> <hub-nbma-ip>` on the Spoke','Different hostnames on Hub and Spoke','Different OSPF process IDs'],
  answers:[0,1],
  explain:'NHRP registration needs matching `ip nhrp authentication` (and valid `network-id` enabled on the tunnel) plus the spoke pointing to the Hub’s tunnel IP (`nhrp nhs`) mapped to its public NBMA IP (`nhrp map`).',
  verifyCmd:'show ip nhrp',
  tips:{lookFirst:'Check NHRP registration prerequisites: `nhrp nhs`, `nhrp map` (tunnel→NBMA), `nhrp network-id`, and matching `nhrp authentication`.',eliminate:'Hostnames and local OSPF process IDs never affect NHRP registration.',speedRule:'DMVPN Spoke Needs: `mode gre multipoint` + `nhrp network-id` + `nhrp nhs` + `nhrp map`.'}},

 // Infrastructure Security (20% -> 4 items)
 {id:'enarsi-12',track:'ccnp-enarsi-300-410',domain:'infsec',topic:'security',format:'single',
  q:'An ISP edge router enables Unicast Reverse Path Forwarding (uRPF) in STRICT mode (`ip verify unicast source reachable-via rx`) on a multi-homed customer link with asymmetric routing. What happens?',
  choices:['Nothing — Strict uRPF allows asymmetric paths','Legitimate customer packets arriving on a different interface than the router’s best return route are DROPPED; use Loose mode (`reachable-via any`) when asymmetric routing exists','Strict uRPF automatically fixes BGP asymmetry','uRPF only inspects destination IPs'],answer:1,
  explain:'uRPF checks the SOURCE IP in the FIB to stop IP spoofing. Strict mode (`rx`) requires the packet to arrive on the EXACT same interface as the best return route (breaking asymmetric routing); Loose mode (`any`) only requires any valid route in the FIB.',
  verifyCmd:'show ip interface Gi0/0 | include verify',
  tips:{lookFirst:'"Strict uRPF" + "asymmetric routing" = legitimate packets DROPPED! Switch to Loose mode (`any`).',eliminate:'uRPF inspects the SOURCE IP (reverse path), never destination IP.',speedRule:'uRPF Strict (`rx`) = exact interface match (breaks asymmetry) · Loose (`any`) = any FIB route.'}},
 {id:'enarsi-13',track:'ccnp-enarsi-300-410',domain:'infsec',topic:'ipv6',format:'single',
  q:'On a campus access switch running IPv6, a rogue user laptop broadcasts fake ICMPv6 Router Advertisements (RAs) claiming to be the default gateway. Which IPv6 First-Hop Security feature stops this on untrusted user ports?',
  choices:['IPv6 RA Guard (configured with host-role policy on access ports and router-role on legitimate router uplinks)','OSPFv3 passive-interface','Standard IPv4 ACL 10','VTP Server mode'],answer:0,
  explain:'IPv6 RA Guard inspects ICMPv6 Router Advertisements on Layer 2 switch ports and drops unauthorized RAs arriving on user-facing access ports (while permitting RAs on trusted router uplinks).',
  verifyCmd:'show ipv6 nd raguard policy',
  tips:{lookFirst:'"Rogue IPv6 Router Advertisements on switch port" = IPv6 RA Guard!',eliminate:'IPv4 ACLs do not filter IPv6 ICMPv6 NDP messages.',speedRule:'Rogue IPv6 RA = RA Guard · Rogue DHCPv6 Server = DHCPv6 Guard.'}},
 {id:'enarsi-14',track:'ccnp-enarsi-300-410',domain:'infsec',topic:'acl',format:'single',
  q:'An engineer applies an inbound ACL on R1’s VTY lines (`access-class ADMIN-VTY in`), yet SSH sessions from 10.99.0.50 (which is permitted in ADMIN-VTY) are STILL failing when arriving inside VRF `MGMT`. What keyword is missing?',
  choices:['`overload`','`vrf-also` (`access-class ADMIN-VTY in vrf-also`)','`preempt`','`subnets`'],answer:1,
  explain:'Classic ENARSI gotcha! By default on Cisco IOS, `access-class <acl> in` on line vty ONLY permits connections arriving in the global routing table and silently rejects VRF traffic unless `vrf-also` is appended.',
  verifyCmd:'show running-config | section line vty',
  tips:{lookFirst:'"VTY access-class" + "permitted IP still rejected inside a VRF" = missing `vrf-also`!',eliminate:'`overload` is NAT, `preempt` is HSRP, `subnets` is OSPF redistribution.',speedRule:'SSH inside a VRF + VTY `access-class` → MUST append `vrf-also`!'}},
 {id:'enarsi-15',track:'ccnp-enarsi-300-410',domain:'infsec',topic:'security',format:'single',
  q:'During a CoPP troubleshooting ticket, legitimate BGP sessions flap whenever a burst of ICMP pings hits the router. What is the cleanest CoPP design fix?',
  choices:['Disable CoPP completely','Place BGP (TCP 179) in a dedicated higher-priority/guaranteed class-map BEFORE the ICMP/catch-all class-map so ICMP floods never share a policer bucket with BGP','Block TCP 179 in CoPP','Move BGP to UDP'],answer:1,
  explain:'CoPP evaluates class-maps top-down. Putting critical control protocols (BGP, OSPF, SSH) in their own dedicated class-maps ahead of bulk/ICMP/class-default ensures a ping flood cannot starve BGP keepalives.',
  verifyCmd:'show policy-map control-plane',
  tips:{lookFirst:'BGP flapping during ICMP flood under CoPP = BGP and ICMP are sharing the same class/policer!',eliminate:'Never disable CoPP in production; separate critical protocols into dedicated classes above ICMP.',speedRule:'CoPP Order: 1) Critical (BGP/OSPF) → 2) Mgmt (SSH) → 3) Monitoring/ICMP → 4) class-default.'}},

 // Infrastructure Services (25% -> 5 items)
 {id:'enarsi-16',track:'ccnp-enarsi-300-410',domain:'infsvc',topic:'dhcp',format:'single',
  q:'A DHCPv6 client receives an ICMPv6 Router Advertisement with the M (Managed) flag = 0 and O (Other) flag = 1. How does the host obtain its IPv6 address and DNS server?',
  choices:['Stateful DHCPv6 assigns both IPv6 address and DNS','Stateless DHCPv6: the host auto-configures its IPv6 address via SLAAC from the RA prefix and queries DHCPv6 ONLY for "other" options like DNS servers','The host disables IPv6','The host waits for an IPv4 DHCP Offer'],answer:1,
  explain:'RA Flags: M=0, O=0 → SLAAC only (with RDNSS if present); M=0, O=1 → Stateless DHCPv6 (SLAAC for IP + DHCPv6 for DNS/domain); M=1 → Stateful DHCPv6 (DHCPv6 assigns both IP and DNS).',
  verifyCmd:'show ipv6 interface Gi0/1',
  tips:{lookFirst:'Read the two bits: M = Managed address (0 → SLAAC), O = Other options like DNS (1 → ask DHCPv6)!',eliminate:'M=0 rules out Stateful DHCPv6 address assignment.',speedRule:'M=0,O=0 SLAAC · M=0,O=1 Stateless DHCPv6 (SLAAC+DNS) · M=1 Stateful DHCPv6.'},
  labLink:TOPIC_LAB.ipv6},
 {id:'enarsi-17',track:'ccnp-enarsi-300-410',domain:'infsvc',topic:'services',format:'single',
  q:'An NMS cannot poll an IOS router via SNMPv3 even though the user, group, and AES/SHA keys match. "show snmp" shows packets arriving, yet "Bad security level" increments. What is wrong?',
  choices:['SNMPv3 uses TCP 161','The SNMPv3 group is configured with `priv` (authPriv) while the NMS is polling with `authNoPriv` (or vice versa) — security levels must match on both sides','Syslog is disabled','NTP is Stratum 3'],answer:1,
  explain:'SNMPv3 requires matching security level (`noauth`, `auth`, or `priv`) between the router’s `snmp-server group` and the NMS poller, plus matching auth/priv algorithms and passphrases.',
  verifyCmd:'show snmp group',
  tips:{lookFirst:'Spot "Bad security level" in SNMPv3 → mismatch among `noauth` / `auth` / `priv`!',eliminate:'SNMP always uses UDP 161/162; Syslog and NTP Stratum 3 do not cause Bad security level.',speedRule:'SNMPv3 Levels: noAuthNoPriv (`noauth`) · authNoPriv (`auth`) · authPriv (`priv`).'}},
 {id:'enarsi-18',track:'ccnp-enarsi-300-410',domain:'infsvc',topic:'services',format:'single',
  q:'After configuring `logging host 10.99.0.10` and `logging trap debugging` on R1, Syslog messages still arrive at the server with the WRONG source IP (WAN interface instead of Loopback0), causing the SIEM firewall to drop them. Which command fixes it?',
  choices:['logging buffered 64000','logging source-interface Loopback0','logging console warnings','service timestamps log uptime'],answer:1,
  explain:'By default, IOS sources Syslog packets from the egress interface IP toward the Syslog server. `logging source-interface Loopback0` pins the source IP to a stable Loopback allowed by the SIEM.',
  verifyCmd:'show logging',
  tips:{lookFirst:'"Wrong source IP" for Syslog / SNMP / NTP / TACACS+ → always look for `source-interface Loopback0`!',eliminate:'`logging buffered` is local RAM only; `service timestamps` only formats timestamps.',speedRule:'Pin Management Source IP: `logging source-interface Lo0` / `ntp source Lo0` / `ip tacacs source-interface Lo0`.'}},
 {id:'enarsi-19',track:'ccnp-enarsi-300-410',domain:'infsvc',topic:'services',format:'single',
  q:'During an incident, `debug ip ospf adj` was left running on a busy core router over SSH and the session is now flooded. Why didn’t the debug lines appear over SSH until `terminal monitor` was typed, and how do you stop all debugs safely?',
  choices:['SSH never supports debug; reboot the router','Debug output goes to the console by default (VTY needs `terminal monitor`); stop all active debugs immediately with `undebug all` (shortcut `u all`)','Use `no logging buffered`','Type `reload in 1`'],answer:1,
  explain:'Console shows debug output automatically; SSH/VTY sessions require `terminal monitor` (and `terminal no monitor` stops display). Always stop the underlying CPU work with `undebug all` (`u all`).',
  verifyCmd:'show debugging',
  tips:{lookFirst:'VTY/SSH debug display = `terminal monitor`; kill all debugs safely = `undebug all` (`u all`).',eliminate:'Never reboot a production core router just to stop a debug!',speedRule:'Show on SSH = `terminal monitor` · Kill all debugs = `undebug all` (`u all`).'}},
 {id:'enarsi-20',track:'ccnp-enarsi-300-410',domain:'infsvc',topic:'services',format:'match',
  q:'Match each ENARSI troubleshooting diagnostic command to the exact fault it reveals fastest.',
  pairs:[
   {left:'show ip route <prefix>',right:'Verifies Longest Prefix Match, AD, metric, and exact egress next-hop'},
   {left:'show ip bgp <prefix>',right:'Reveals why a BGP path was NOT chosen best (Next-Hop unreachable, Local-Pref, AS-Path)'},
   {left:'show ip eigrp topology',right:'Displays Successor FD and backup RD to verify the Feasibility Condition'},
   {left:'show dmvpn',right:'Checks NHRP peer registration state (UP/NHRP) and spoke NBMA-to-tunnel mappings'},
  ],
  explain:'Mastering the exact `show` command for each layer cuts ENARSI troubleshooting time in half.',
  tips:{lookFirst:'Match protocol keyword in command directly to its table (route→LPM, bgp→best path, eigrp topology→FD/RD, dmvpn→NHRP).',eliminate:'Each command is uniquely paired to one protocol family.',speedRule:'LPM=`show ip route` · BGP=`show ip bgp` · EIGRP=`show ip eigrp topology` · DMVPN=`show dmvpn`.'}},
];

export const ALL_EXAM_ITEMS:ExamItem[]=[
 ...CCNA_QUESTIONS.map(wrapCcna),
 ...CCNA_EXTRA_ITEMS,
 ...CCNA_EXPANDED_ITEMS,
 ...CCNP_ENCOR_ITEMS,
 ...CCNP_ENCOR_EXPANDED_ITEMS,
 ...CCNP_ENARSI_ITEMS,
 ...CCNP_ENARSI_EXPANDED_ITEMS,
 ...ARISTA_ACE_A_ITEMS,
 ...ARISTA_ACE_P_ITEMS,
 ...CCNA_SITUATION_ITEMS,
 ...ENCOR_SITUATION_ITEMS,
 ...ENARSI_SITUATION_ITEMS,
 ...ACE_A_SITUATION_ITEMS,
 ...ACE_P_SITUATION_ITEMS,
];

const ITEM_BY_ID=new Map<string,ExamItem>(ALL_EXAM_ITEMS.map(x=>[x.id,x]));

export function examItemById(id:string):ExamItem|undefined{
 return ITEM_BY_ID.get(id);
}

export function examTrackById(id:ExamTrackId):ExamTrack{
 return EXAM_TRACKS.find(t=>t.id===id)??EXAM_TRACKS[0];
}

export function examItemsForTrack(trackId:ExamTrackId):ExamItem[]{
 return ALL_EXAM_ITEMS.filter(x=>x.track===trackId);
}

/** Generate a fresh non-repeating 32-bit entropy seed using Web Crypto when available. */
export function randomExamSeed():number{
 try{
  if(typeof crypto!=='undefined'&&crypto.getRandomValues){
   const buf=new Uint32Array(1);
   crypto.getRandomValues(buf);
   return (buf[0]>>>0)||1;
  }
 }catch{/* fallback */}
 return ((Date.now()^Math.floor(Math.random()*0xffffffff))>>>0)||1;
}

function makeRng(seed?:number):()=>number{
 let s=((seed===undefined?randomExamSeed():seed)>>>0)||1;
 return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};
}

function fisherYates<T>(arr:readonly T[],rand:()=>number):T[]{
 const a=[...arr];
 for(let i=a.length-1;i>0;i--){
  const j=Math.floor(rand()*(i+1));
  [a[i],a[j]]=[a[j],a[i]];
 }
 return a;
}

/** Apply an explicit choice-index permutation (displayedIdx -> originalIdx) to a single/multi item and remap answer indices cleanly. */
export function applyChoiceOrder(item:ExamItem,order?:readonly number[]):ExamItem{
 if(!order||!item.choices||order.length!==item.choices.length)return item;
 const choices=order.map(origIdx=>item.choices![origIdx]);
 if(item.whyNot)item={...item,whyNot:order.map(origIdx=>item.whyNot![origIdx])};
 if(item.format==='single'&&typeof item.answer==='number'){
  const answer=order.indexOf(item.answer);
  return answer>=0?{...item,choices,answer}:item;
 }
 if(item.format==='multi'&&Array.isArray(item.answers)){
  const answers=item.answers.map(a=>order.indexOf(a)).filter(i=>i>=0).sort((a,b)=>a-b);
  return answers.length===item.answers.length?{...item,choices,answers}:item;
 }
 return item;
}

/** Create per-item randomized A/B/C/D choice permutations so learners never memorize fixed answer letters. */
export function buildChoiceOrders(items:readonly ExamItem[],seed?:number):Record<string,number[]>{
 const rand=makeRng(seed);
 const orders:Record<string,number[]>={};
 for(const it of items){
  if((it.format==='single'||it.format==='multi')&&it.choices&&it.choices.length>1){
   const base=it.choices.map((_,i)=>i);
   orders[it.id]=fisherYates(base,rand);
  }
 }
 return orders;
}

export interface BuildSessionOptions{
 seed?:number;
 /** Question IDs recently seen by this learner — deprioritized so fresh questions rotate in first. */
 seenIds?:readonly string[];
 /** Also randomize A/B/C/D choice ordering (default false for pure bank inspection; true in live ExamCenter). */
 shuffleChoices?:boolean;
}

/** Build a domain-balanced, randomized exam session for a track.
    Unseen questions are prioritized first in every domain before cycling back through seen items. */
export function buildExamSession(
 trackId:ExamTrackId,
 count:number,
 seedOrOpts?:number|BuildSessionOptions,
):ExamItem[]{
 const opts:BuildSessionOptions=typeof seedOrOpts==='number'?{seed:seedOrOpts}:(seedOrOpts??{});
 const rand=makeRng(opts.seed);
 const seen=new Set(opts.seenIds??[]);
 const track=examTrackById(trackId);
 const all=examItemsForTrack(trackId);
 const n=Math.max(1,Math.min(all.length,Math.floor(count)));
 const picked:ExamItem[]=[],used=new Set<string>();
 // Pass 1: round-robin across domains drawing strictly UNSEEN questions first;
 // Pass 2: only once unseen questions are exhausted, round-robin through previously seen items.
 const domains=fisherYates(track.domains,rand);
 const freshPools=domains.map(d=>fisherYates(all.filter(x=>x.domain===d.id&&!seen.has(x.id)),rand));
 const oldPools=domains.map(d=>fisherYates(all.filter(x=>x.domain===d.id&&seen.has(x.id)),rand));
 for(const pools of [freshPools,oldPools]){
  let round=0;
  while(picked.length<n){
   let added=false;
   for(const pool of pools){
    if(picked.length>=n)break;
    const item=pool[round];
    if(item&&!used.has(item.id)){picked.push(item);used.add(item.id);added=true;}
   }
   if(!added)break;
   round++;
  }
 }
 const ordered=fisherYates(picked,rand);
 if(!opts.shuffleChoices)return ordered;
 const orders=buildChoiceOrders(ordered,Math.floor(rand()*0xffffffff)||1);
 return ordered.map(it=>applyChoiceOrder(it,orders[it.id]));
}

/** Shuffle any filtered question pool (CLI Exhibits, Choose Two, Drag & Drop) with unseen-first rotation. */
export function buildFilteredExamSession(
 pool:readonly ExamItem[],
 count:number,
 opts:BuildSessionOptions={},
):ExamItem[]{
 if(!pool.length)return [];
 const rand=makeRng(opts.seed);
 const seen=new Set(opts.seenIds??[]);
 const fresh=fisherYates(pool.filter(x=>!seen.has(x.id)),rand);
 const old=fisherYates(pool.filter(x=>seen.has(x.id)),rand);
 const n=Math.max(1,Math.min(pool.length,Math.floor(count)));
 const picked=fisherYates([...fresh,...old].slice(0,n),rand);
 if(!opts.shuffleChoices)return picked;
 const orders=buildChoiceOrders(picked,Math.floor(rand()*0xffffffff)||1);
 return picked.map(it=>applyChoiceOrder(it,orders[it.id]));
}

/** Grade a single, multi-select ("Choose two"), or drag-and-drop matching item cleanly. */
export function gradeExamItem(item:ExamItem,resp:ExamResponse|undefined):boolean{
 if(!resp||resp.format!==item.format)return false;
 if(item.format==='single'&&resp.format==='single')return resp.choice===item.answer;
 if(item.format==='multi'&&resp.format==='multi'){
  const want=[...(item.answers??[])].sort((a,b)=>a-b);
  const got=[...new Set(resp.choices)].sort((a,b)=>a-b);
  return want.length>0&&want.length===got.length&&want.every((v,i)=>v===got[i]);
 }
 if(item.format==='match'&&resp.format==='match'){
  const pairs=item.pairs??[];
  return pairs.length>0&&pairs.every(p=>resp.mapping[p.left]===p.right);
 }
 return false;
}

/** Compute Cisco-style 300–1000 scaled score & per-domain breakdown for a completed exam session. */
export function scoreExam(
 trackId:ExamTrackId,
 items:readonly ExamItem[],
 responses:Record<string,ExamResponse>,
):{
 correct:number;
 total:number;
 pct:number;
 scaled:number;
 passScaled:number;
 passed:boolean;
 byDomain:{id:string;number:number;title:string;weightPct:number;correct:number;total:number;pct:number}[];
 missed:ExamItem[];
}{
 const track=examTrackById(trackId);
 let correct=0;
 const missed:ExamItem[]=[];
 for(const it of items){
  if(gradeExamItem(it,responses[it.id]))correct++;
  else missed.push(it);
 }
 const total=items.length;
 const pct=total?Math.round((correct/total)*100):0;
 const scaled=total?300+Math.round((correct/total)*700):300;
 const trackIds=[...new Set(items.map(i=>i.track))];
 const multiTrack=trackIds.length>1||(trackIds.length===1&&trackIds[0]!==trackId);
 const activeTracks=multiTrack?trackIds.map(id=>examTrackById(id)):[track];
 const byDomain=activeTracks.flatMap(tr=>tr.domains.map(d=>{
  const sub=items.filter(x=>x.track===tr.id&&x.domain===d.id);
  const ok=sub.filter(x=>gradeExamItem(x,responses[x.id])).length;
  return {
   id:`${tr.id}:${d.id}`,number:d.number,
   title:multiTrack?`${tr.code} · ${d.title}`:d.title,
   weightPct:d.weightPct,correct:ok,total:sub.length,
   pct:sub.length?Math.round((ok/sub.length)*100):0,
  };
 }));
 return {correct,total,pct,scaled,passScaled:track.passScaled,passed:scaled>=track.passScaled,byDomain,missed};
}

const HISTORY_KEY='atlas.exams.history.v1';

export function loadExamHistory():ExamAttemptRecord[]{
 try{
  const raw=JSON.parse(localStorage.getItem(HISTORY_KEY)??'[]') as unknown;
  if(!Array.isArray(raw))return [];
  return raw.filter((r):r is ExamAttemptRecord=>Boolean(r&&typeof r==='object'&&typeof (r as ExamAttemptRecord).id==='string'&&typeof (r as ExamAttemptRecord).scaled==='number')).slice(0,20);
 }catch{return [];}
}

export function saveExamAttempt(rec:ExamAttemptRecord):ExamAttemptRecord[]{
 const next=[rec,...loadExamHistory()].slice(0,20);
 try{localStorage.setItem(HISTORY_KEY,JSON.stringify(next));}catch{/* private mode */}
 return next;
}
