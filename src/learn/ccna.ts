/* CCNA 200-301 structured study plan pairing official exam domains with live hands-on practical labs
   and built-in multiple-choice practice (with "Show me the answer" explanations). Independent simulator
   practice — not an official Cisco exam or certification sign-off. */

export type CcnaDomainId='fundamentals'|'access'|'connectivity'|'services'|'security'|'automation';

export interface CcnaLabItem{
 label:string;
 kind:'dayone'|'exercise'|'protolab'|'drills';
 ref:string;
}

export interface CcnaDomain{
 id:CcnaDomainId;
 number:number;
 title:string;
 weightPct:number;
 focus:string;
 labs:CcnaLabItem[];
}

export interface CcnaQuestion{
 id:string;
 domain:CcnaDomainId;
 topic:string;
 q:string;
 choices:[string,string,string,string];
 answer:number;
 explain:string;
 verifyCmd?:string;
}

export const CCNA_DOMAINS:CcnaDomain[]=[
 {
  id:'fundamentals',number:1,title:'Network Fundamentals',weightPct:20,
  focus:'OSI/TCP-IP, cabling & fiber optics, PoE, IPv4 subnetting, ARP, IPv6 addressing, switching concepts.',
  labs:[
   {label:'Day 1 · ARP & default gateway',kind:'dayone',ref:'arp-gateway'},
   {label:'Cable a small office',kind:'exercise',ref:'cable-small-office'},
   {label:'Fiber & optics 101',kind:'exercise',ref:'optics-101'},
   {label:'IPv6 SLAAC & link-local',kind:'exercise',ref:'ipv6-slaac'},
   {label:'Drill IPv4 Subnetting & CIDR',kind:'drills',ref:'subnetting'},
  ],
 },
 {
  id:'access',number:2,title:'Network Access',weightPct:20,
  focus:'VLANs, 802.1Q trunks, native VLAN, Rapid PVST+ / STP root & PortFast, LACP EtherChannel, wireless.',
  labs:[
   {label:'Access ports & VLANs',kind:'exercise',ref:'vlans-access'},
   {label:'802.1Q trunk & native VLAN',kind:'exercise',ref:'trunk-native'},
   {label:'STP root bridge & PortFast',kind:'exercise',ref:'stp-root-portfast'},
   {label:'LACP EtherChannel bundle',kind:'exercise',ref:'etherchannel-lacp'},
   {label:'Compare LACP vs STP live',kind:'protolab',ref:'lacp-vs-stp'},
  ],
 },
 {
  id:'connectivity',number:3,title:'IP Connectivity',weightPct:25,
  focus:'Routing table lookup (LPM & AD), inter-VLAN routing (ROAS/SVI), static routes, single-area OSPFv2, FHRP (HSRP), eBGP edge.',
  labs:[
   {label:'Router-on-a-Stick inter-VLAN',kind:'exercise',ref:'router-on-a-stick'},
   {label:'L3 switch SVIs',kind:'exercise',ref:'l3-switch-svi'},
   {label:'Static routes',kind:'exercise',ref:'static-routes'},
   {label:'Single-area OSPFv2',kind:'exercise',ref:'ospf-single-area'},
   {label:'HSRP virtual gateway & tracking',kind:'exercise',ref:'hsrp-tracking'},
   {label:'Protocol Lab: OSPF vs Static vs BGP',kind:'protolab',ref:'branch-failover'},
  ],
 },
 {
  id:'services',number:4,title:'IP Services',weightPct:10,
  focus:'NAT/PAT overload, DHCP server & ip helper-address relay, DNS, NTP, Syslog, SNMP, QoS, SSH.',
  labs:[
   {label:'DHCP server & relay',kind:'exercise',ref:'dhcp-relay'},
   {label:'NAT & PAT overload',kind:'exercise',ref:'nat-pat'},
   {label:'NTP & Syslog',kind:'exercise',ref:'time-and-logs'},
   {label:'QoS for voice traffic',kind:'exercise',ref:'qos-voice'},
   {label:'Drill DHCP, DNS, NAT & IPv6',kind:'drills',ref:'services'},
  ],
 },
 {
  id:'security',number:5,title:'Security Fundamentals',weightPct:15,
  focus:'Device hardening & SSH, standard & extended ACLs, Port Security, DHCP Snooping, Dynamic ARP Inspection (DAI).',
  labs:[
   {label:'Secure SSH management',kind:'exercise',ref:'secure-ssh'},
   {label:'Extended ACL filtering',kind:'exercise',ref:'acl-extended'},
   {label:'Switch Port Security',kind:'exercise',ref:'port-security'},
   {label:'DHCP Snooping & trust ports',kind:'exercise',ref:'dhcp-snooping'},
   {label:'Drill Security & ACLs',kind:'drills',ref:'security'},
  ],
 },
 {
  id:'automation',number:6,title:'Automation & Programmability',weightPct:10,
  focus:'Controller-based vs traditional CLI architectures, REST APIs (CRUD/HTTP verbs), JSON data encoding, Ansible/Terraform, Cisco DNA/SD-WAN concepts.',
  labs:[
   {label:'Protocol Lab: PBR vs SD-WAN',kind:'protolab',ref:'voice-better-link'},
   {label:'Protocol Lab: DC fabric scaling',kind:'protolab',ref:'dc-fabric'},
   {label:'Drill Routing & Architecture',kind:'drills',ref:'routing'},
  ],
 },
];

export const CCNA_QUESTIONS:CcnaQuestion[]=[
 // Domain 1 — Network Fundamentals
 {id:'ccna-f1',domain:'fundamentals',topic:'subnetting',
  q:'A host has IP 192.168.40.70/26. Which address is its subnet broadcast address?',
  choices:['192.168.40.63','192.168.40.127','192.168.40.128','192.168.40.255'],answer:1,
  explain:'/26 uses block size 64 (.0–.63, .64–.127, .128–.191, .192–.255). .70 falls inside 192.168.40.64/26, whose broadcast is .127.',
  verifyCmd:'show ip interface brief'},
 {id:'ccna-f2',domain:'fundamentals',topic:'arp',
  q:'PC1 sends an IP packet to a remote server across two routers. What happens to the Ethernet destination MAC and IP destination address at each router hop?',
  choices:['Both MAC and IP are rewritten at each router','Destination MAC is rewritten per hop; Destination IP stays the remote server','Destination IP is rewritten per hop; MAC stays end-to-end','Neither header changes across routers'],answer:1,
  explain:'Layer 2 frames are stripped and rebuilt with the next-hop router MAC at every L3 hop, while the Layer 3 destination IP remains end-to-end (absent NAT).',
  verifyCmd:'show ip arp'},
 {id:'ccna-f3',domain:'fundamentals',topic:'ipv6',
  q:'Which IPv6 address range is automatically assigned to every IPv6-enabled interface for local link communication and NDP?',
  choices:['2000::/3','fc00::/7','fe80::/10','ff00::/8'],answer:2,
  explain:'fe80::/10 is the mandatory Link-Local range used by Neighbor Discovery (NDP), SLAAC Router Advertisements, and routing next-hops.',
  verifyCmd:'show ipv6 interface brief'},
 {id:'ccna-f4',domain:'fundamentals',topic:'optics',
  q:'Two campus buildings sit 1.5 km apart and need a 10 Gbps fiber uplink. Which optic and fiber pairing meets the distance?',
  choices:['10GBASE-SR on OM4 multimode','10GBASE-LR on OS2 single-mode','Cat6A copper','Passive QSFP+ DAC'],answer:1,
  explain:'10GBASE-LR (1310 nm) over OS2 single-mode fiber supports up to 10 km; 10GBASE-SR multimode tops out around 300–400 m.',
  verifyCmd:'show interfaces transceiver detail'},

 // Domain 2 — Network Access
 {id:'ccna-a1',domain:'access',topic:'trunk',
  q:'Which command adds VLAN 30 to an existing Cisco IOS 802.1Q trunk without removing VLANs 10 and 20?',
  choices:['switchport trunk allowed vlan 30','switchport trunk allowed vlan add 30','switchport access vlan 30','vlan 30 trunk'],answer:1,
  explain:'Omitting the "add" keyword replaces the entire allowed VLAN list and immediately drops VLANs 10 and 20!',
  verifyCmd:'show interfaces trunk'},
 {id:'ccna-a2',domain:'access',topic:'stp',
  q:'Which switch wins Rapid PVST+ Root Bridge election among switches with priorities 24576, 28672, and 32768?',
  choices:['The switch with priority 32768 and the lowest MAC','The switch with priority 24576','The switch with the most active ports','The switch with priority 28672'],answer:1,
  explain:'Lowest Bridge Priority ALWAYS wins Root election first (24576 primary, 28672 backup); MAC address only breaks ties between equal priorities.',
  verifyCmd:'show spanning-tree root'},
 {id:'ccna-a3',domain:'access',topic:'etherchannel',
  q:'Which pair of LACP port modes will successfully negotiate an 802.3ad EtherChannel bundle?',
  choices:['passive + passive','active + passive','active + on','desirable + active'],answer:1,
  explain:'LACP requires at least one side set to "active" (active+active or active+passive). Mixing LACP with static "on" or pairing passive+passive fails to bundle.',
  verifyCmd:'show etherchannel summary'},
 {id:'ccna-a4',domain:'access',topic:'stp',
  q:'Why do engineers pair PortFast with BPDU Guard on end-user access ports?',
  choices:['To double port bandwidth to 2 Gbps','So hosts come online immediately while err-disabling the port if a rogue switch plugs in','To block DHCP requests on access ports','To force the port into trunk mode'],answer:1,
  explain:'PortFast bypasses STP Listening/Learning delays for hosts; BPDU Guard immediately shuts down the port if any BPDU arrives, preventing accidental L2 loops.',
  verifyCmd:'show spanning-tree interface Gi1/0/1 detail'},

 // Domain 3 — IP Connectivity
 {id:'ccna-c1',domain:'connectivity',topic:'routing',
  q:'A Cisco IOS router has routes to 10.5.0.0/16 (Static, AD 1), 10.5.2.0/24 (OSPF, AD 110), and 10.5.2.64/26 (eBGP, AD 20). Which route forwards traffic to 10.5.2.70?',
  choices:['Static 10.5.0.0/16 because AD 1 is lowest','OSPF 10.5.2.0/24','eBGP 10.5.2.64/26 because /26 is the longest prefix match','Traffic load-balances across all three'],answer:2,
  explain:'Forwarding ALWAYS selects the Longest Prefix Match (/26 > /24 > /16) first. Administrative Distance only breaks ties between identical prefix+mask routes.',
  verifyCmd:'show ip route 10.5.2.70'},
 {id:'ccna-c2',domain:'connectivity',topic:'ospf',
  q:'Two routers on a broadcast LAN share subnet 10.0.12.0/30, area 0, and timers, yet OSPF stays stuck in EXSTART. What is the classic cause?',
  choices:['Different OSPF Process IDs','Interface MTU mismatch between the two routers','Missing passive-interface default','Different BGP AS numbers'],answer:1,
  explain:'OSPF Database Description (DBD) packets check MTU during EXSTART/EXCHANGE; mismatched interface MTUs stall adjacencies right at EXSTART.',
  verifyCmd:'show ip ospf neighbor'},
 {id:'ccna-c3',domain:'connectivity',topic:'hsrp',
  q:'In an HSRP active/standby gateway pair (R1 .254, R2 .253, Virtual IP .1), what default gateway should client PCs use?',
  choices:['R1 physical IP (.254)','R2 physical IP (.253)','The HSRP Virtual IP (.1)','Both .254 and .253'],answer:2,
  explain:'Hosts point to the shared Virtual IP (.1) so when the Active router fails, the Standby assumes .1 and its virtual MAC transparently.',
  verifyCmd:'show standby brief'},
 {id:'ccna-c4',domain:'connectivity',topic:'bgp',
  q:'When a company dual-homes to two ISPs with eBGP, which attribute tells all internal routers which ISP to prefer for OUTBOUND traffic?',
  choices:['MED (metric)','AS-Path Prepend','Local Preference (higher wins inside the AS)','Origin code'],answer:2,
  explain:'Local Preference (default 100, higher preferred) propagates across iBGP inside your AS to choose the outbound exit; AS-Path Prepend influences inbound paths from external ASes.',
  verifyCmd:'show ip bgp'},

 // Domain 4 — IP Services
 {id:'ccna-s1',domain:'services',topic:'dhcp',
  q:'Where do you configure "ip helper-address <dhcp-server-ip>" when clients in VLAN 20 need leases from a DHCP server in VLAN 99?',
  choices:['On the DHCP server NIC','On the VLAN 20 L3 gateway interface (SVI or router subinterface)','On the VLAN 99 gateway interface','On every access switch port in VLAN 20'],answer:1,
  explain:'The router interface facing the clients intercepts the local DHCPDISCOVER broadcast and relays it as unicast to the DHCP server with giaddr set to VLAN 20\'s gateway.',
  verifyCmd:'show running-config interface Vlan20'},
 {id:'ccna-s2',domain:'services',topic:'nat',
  q:'Which NAT mode lets hundreds of RFC 1918 private hosts share a single public IPv4 address simultaneously?',
  choices:['Static 1:1 NAT','PAT (NAT Overload) translating IP + TCP/UDP port numbers','Proxy ARP','Dynamic NAT pool without overload'],answer:1,
  explain:'PAT tracks unique outside source port numbers per session so return traffic maps back cleanly to the exact internal host.',
  verifyCmd:'show ip nat translations'},
 {id:'ccna-s3',domain:'services',topic:'services',
  q:'Why is accurate NTP synchronization critical across routers, switches, and firewalls?',
  choices:['Switches cannot forward frames without NTP','Correlating Syslog incident timestamps and validating TLS/PKI certificates across devices','NTP assigns IP addresses to hosts','NTP replaces STP'],answer:1,
  explain:'During an outage or security incident, mismatched clocks make Syslog correlation impossible and break time-sensitive certificates and auth tokens.',
  verifyCmd:'show ntp status'},
 {id:'ccna-s4',domain:'services',topic:'qos',
  q:'Which DSCP marking is the standard QoS class for real-time VoIP voice media (Expedited Forwarding)?',
  choices:['CS0 (Best Effort)','EF (DSCP 46)','AF11 (DSCP 10)','CS1 (Scavenger)'],answer:1,
  explain:'EF (Expedited Forwarding, DSCP 46) maps voice packets to a strict low-latency priority queue to keep delay and jitter minimal.',
  verifyCmd:'show policy-map interface'},

 // Domain 5 — Security Fundamentals
 {id:'ccna-sec1',domain:'security',topic:'acl',
  q:'Where should an EXTENDED IPv4 ACL be applied compared to a STANDARD ACL?',
  choices:['Extended closest to source; Standard closest to destination','Extended closest to destination; Standard closest to source','Both always outbound on the WAN link','Placement has no effect'],answer:0,
  explain:'Extended ACLs match source + destination + protocol/port, so placing them near the source drops unwanted traffic immediately without harming other destinations.',
  verifyCmd:'show access-lists'},
 {id:'ccna-sec2',domain:'security',topic:'security',
  q:'What happens when a switch port running DHCP Snooping receives a DHCP OFFER on an UNTRUSTED access port?',
  choices:['It forwards the offer normally','It drops the rogue DHCP OFFER to prevent man-in-the-middle attacks','It converts the port to a trunk','It disables all VLANs on the switch'],answer:1,
  explain:'Only explicitly trusted ports (uplinks toward legitimate DHCP servers) may receive DHCP server messages (OFFER/ACK); untrusted user ports drop them.',
  verifyCmd:'show ip dhcp snooping'},
 {id:'ccna-sec3',domain:'security',topic:'security',
  q:'On Cisco IOS VTY lines, which command disables plaintext Telnet and allows ONLY encrypted SSH logins?',
  choices:['transport input all','transport input ssh','login local telnet','service password-encryption'],answer:1,
  explain:'"transport input ssh" restricts VTY remote management strictly to SSH (TCP 22), blocking unencrypted Telnet (TCP 23).',
  verifyCmd:'show ip ssh'},
 {id:'ccna-sec4',domain:'security',topic:'acl',
  q:'What invisible rule sits at the bottom of every Cisco/Arista IPv4 Access Control List?',
  choices:['permit ip any any','deny ip any any (implicit deny)','permit icmp any any','log all traffic without dropping'],answer:1,
  explain:'Every ACL ends with an implicit "deny ip any any" — an ACL containing only deny lines will silently drop ALL traffic unless you add an explicit permit.',
  verifyCmd:'show access-lists'},

 // Domain 6 — Automation & Programmability
 {id:'ccna-au1',domain:'automation',topic:'automation',
  q:'In a REST API used by modern network controllers, which HTTP verb retrieves device state without changing configuration?',
  choices:['POST','PUT','GET','DELETE'],answer:2,
  explain:'REST maps CRUD operations to HTTP verbs: GET = Read, POST = Create, PUT/PATCH = Update, DELETE = Remove.',
  verifyCmd:'curl -s https://controller/api/v1/devices'},
 {id:'ccna-au2',domain:'automation',topic:'automation',
  q:'Which data serialization format uses key-value pairs inside `{ }` and ordered lists inside `[ ]` and is the default payload of most REST network APIs?',
  choices:['SNMPv2c MIB','JSON','CDP TLV','Spanning Tree BPDU'],answer:1,
  explain:'JSON (JavaScript Object Notation) is lightweight, human-readable, and natively parsed by Python, JavaScript, and controller REST APIs.',
  verifyCmd:'show ip interface brief | json  (EOS/NX-OS)  |  show configuration | display json  (Junos)'},
 {id:'ccna-au3',domain:'automation',topic:'automation',
  q:'In controller-based networking (SDN / Cisco Catalyst Center / SD-WAN), what separates the Control Plane from individual device forwarding?',
  choices:['Northbound APIs talk to switches while Southbound APIs talk to users','A centralized controller pushes policy via Southbound APIs (NETCONF/RESTCONF/OpenFlow) while apps consume Northbound REST APIs','Routers stop using routing tables','VLANs are replaced by hubs'],answer:1,
  explain:'Southbound APIs (NETCONF, RESTCONF, gRPC, OpenFlow) program network devices; Northbound REST APIs let automation scripts and portals declare intent.',
  verifyCmd:'show netconf-yang sessions'},
 {id:'ccna-au4',domain:'automation',topic:'automation',
  q:'Why do network engineers favor agentless Ansible playbooks written in YAML over manual SSH copy-paste across 100 switches?',
  choices:['Ansible bypasses IP routing','Idempotent, repeatable, version-controlled changes over SSH/API with zero drift and fast auditability','YAML automatically replaces BGP','Switches only accept Ansible on port 80'],answer:1,
  explain:'Ansible connects over standard SSH/NETCONF without installing agents on switches, applying repeatable idempotent state from Git-tracked playbooks.',
  verifyCmd:'ansible-playbook -i inventory.yml site.yml --check'},
];

export function ccnaQuestionsForDomain(domain:CcnaDomainId):CcnaQuestion[]{
 return CCNA_QUESTIONS.filter(q=>q.domain===domain);
}

/** Persistent per-question CCNA study progress (`true` = answered correctly, `false` = missed/revealed). */
export type CcnaProgress=Record<string,boolean>;
const CCNA_STORAGE_KEY='atlas.ccna.v1';

export function emptyCcnaProgress():CcnaProgress{return {};}

export function loadCcnaProgress():CcnaProgress{
 try{
  const raw=JSON.parse(localStorage.getItem(CCNA_STORAGE_KEY)??'null') as Record<string,unknown>|null;
  if(!raw||typeof raw!=='object')return {};
  const valid=new Set(CCNA_QUESTIONS.map(q=>q.id)),out:CcnaProgress={};
  for(const [k,v] of Object.entries(raw))if(valid.has(k)&&typeof v==='boolean')out[k]=v;
  return out;
 }catch{return {};}
}

export function saveCcnaProgress(p:CcnaProgress):void{
 try{localStorage.setItem(CCNA_STORAGE_KEY,JSON.stringify(p));}catch{/* private mode */}
}

export function recordCcnaAnswer(p:CcnaProgress,questionId:string,ok:boolean):CcnaProgress{
 return {...p,[questionId]:ok};
}

export function ccnaDomainStats(p:CcnaProgress,domain:CcnaDomainId):{total:number;answered:number;correct:number;accuracy:number}{
 const qs=ccnaQuestionsForDomain(domain);
 let answered=0,correct=0;
 for(const q of qs)if(q.id in p){answered++;if(p[q.id])correct++;}
 return {total:qs.length,answered,correct,accuracy:answered?Math.round((correct/answered)*100):0};
}

export function ccnaReadiness(p:CcnaProgress):{total:number;answered:number;correct:number;accuracy:number;pctDone:number}{
 const total=CCNA_QUESTIONS.length;
 let answered=0,correct=0;
 for(const q of CCNA_QUESTIONS)if(q.id in p){answered++;if(p[q.id])correct++;}
 return {total,answered,correct,accuracy:answered?Math.round((correct/answered)*100):0,pctDone:total?Math.round((answered/total)*100):0};
}

/** Build a balanced cross-domain CCNA mock quiz (guarantees at least 1 question from every one of the 6 domains when count >= 6). */
export function buildCcnaMock(count=10,seed=1):CcnaQuestion[]{
 let s=(seed>>>0)||1;
 const rand=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};
 const shuffle=<T,>(arr:readonly T[]):T[]=>{const a=[...arr];for(let i=a.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
 const n=Math.max(1,Math.min(CCNA_QUESTIONS.length,Math.floor(count)));
 const picked:CcnaQuestion[]=[],used=new Set<string>();
 // First take 1 shuffled question per domain so all 6 exam domains are always tested
 for(const d of CCNA_DOMAINS){
  if(picked.length>=n)break;
  const q=shuffle(ccnaQuestionsForDomain(d.id))[0];
  if(q){picked.push(q);used.add(q.id);}
 }
 // Fill remaining slots from the full remaining pool
 for(const q of shuffle(CCNA_QUESTIONS.filter(x=>!used.has(x.id)))){
  if(picked.length>=n)break;
  picked.push(q);used.add(q.id);
 }
 return shuffle(picked);
}
