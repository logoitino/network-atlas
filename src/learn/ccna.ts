/* CCNA 200-301 v1.1 structured study plan pairing all 6 official exam domains with live hands-on practical labs
   and 60 exam-style multiple-choice practice questions (with "I don't know — show me the answer" explanations).
   Independent simulator practice — not an official Cisco exam or certification sign-off. */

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
  focus:'OSI/TCP-IP, Ethernet & ARP, cabling & fiber optics, PoE, IPv4 subnetting & VLSM, TCP vs UDP, IPv6 addressing & SLAAC.',
  labs:[
   {label:'Day 1 · ARP & default gateway',kind:'dayone',ref:'arp-gateway'},
   {label:'Seven OSI layers',kind:'exercise',ref:'seven-layers'},
   {label:'Cable a small office',kind:'exercise',ref:'cable-small-office'},
   {label:'Fiber & optics 101',kind:'exercise',ref:'optics-101'},
   {label:'IPv6 SLAAC & link-local',kind:'exercise',ref:'ipv6-slaac'},
   {label:'Drill IPv4 Subnetting & CIDR',kind:'drills',ref:'subnetting'},
  ],
 },
 {
  id:'access',number:2,title:'Network Access',weightPct:20,
  focus:'VLANs, 802.1Q trunks & native VLAN, VTP, Rapid PVST+ / STP root & PortFast, LACP EtherChannel, CDP/LLDP, 802.11 wireless & WLC/CAPWAP.',
  labs:[
   {label:'Access ports & VLANs',kind:'exercise',ref:'vlans-access'},
   {label:'802.1Q trunk & native VLAN',kind:'exercise',ref:'trunk-native'},
   {label:'VTP basics & revision safety',kind:'exercise',ref:'vtp-basics'},
   {label:'STP root bridge & PortFast',kind:'exercise',ref:'stp-root-portfast'},
   {label:'LACP EtherChannel bundle',kind:'exercise',ref:'etherchannel-lacp'},
   {label:'Compare LACP vs STP live',kind:'protolab',ref:'lacp-vs-stp'},
  ],
 },
 {
  id:'connectivity',number:3,title:'IP Connectivity',weightPct:25,
  focus:'Routing table lookup (Longest Prefix Match & AD), inter-VLAN routing (ROAS/SVI), static & floating static routes, single-area OSPFv2, FHRP (HSRP/VRRP), eBGP edge.',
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
  focus:'NAT/PAT overload & NAT terminology, DHCP DORA & ip helper-address relay, DNS, NTP, Syslog severities, SNMPv3, QoS PHB/LLQ, SSH/TFTP/FTP.',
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
  focus:'Device hardening & SSH, standard & extended ACLs & wildcards, Port Security, DHCP Snooping, Dynamic ARP Inspection (DAI), AAA (TACACS+/RADIUS), IPSec VPN, WPA3.',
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
  focus:'Controller-based SDN vs traditional CLI, Northbound/Southbound APIs, REST HTTP CRUD, JSON/YAML/XML, YANG + NETCONF/RESTCONF, Ansible/Puppet/Chef/Terraform, SD-WAN.',
  labs:[
   {label:'Protocol Lab: PBR vs SD-WAN',kind:'protolab',ref:'voice-better-link'},
   {label:'Protocol Lab: DC fabric scaling',kind:'protolab',ref:'dc-fabric'},
   {label:'Drill Routing & Policy',kind:'drills',ref:'routing'},
  ],
 },
];

export const CCNA_QUESTIONS:CcnaQuestion[]=[
 // ── Domain 1 — Network Fundamentals (10 Qs) ──
 {id:'ccna-f1',domain:'fundamentals',topic:'subnetting',
  q:'A host has IP 192.168.10.70/26. What is its subnet network address and usable host range?',
  choices:['192.168.10.0 (.1–.62)','192.168.10.64 (.65–.126)','192.168.10.64 (.65–.127)','192.168.10.128 (.129–.190)'],answer:1,
  explain:'/26 uses mask 255.255.255.192 (block size 64). Subnets are .0, .64, .128, .192. So .70 sits in 192.168.10.64/26, with usable hosts .65–.126 and broadcast .127.',
  verifyCmd:'show ip interface brief'},
 {id:'ccna-f2',domain:'fundamentals',topic:'arp',
  q:'PC1 (10.0.10.10/24) pings Server1 (10.0.20.50/24). Whose MAC address does PC1 place in the Ethernet destination header?',
  choices:['Server1’s MAC address','The broadcast MAC ff:ff:ff:ff:ff:ff','PC1’s default gateway (router/SVI) MAC address','The access switch’s base MAC address'],answer:2,
  explain:'Because 10.0.20.50 is outside 10.0.10.0/24, PC1 ARPs for its default gateway IP and encapsulates the frame to the gateway’s MAC. Layer 2 MAC headers change hop-by-hop; Layer 3 IP headers stay end-to-end.',
  verifyCmd:'show ip arp'},
 {id:'ccna-f3',domain:'fundamentals',topic:'optics',
  q:'You need a 10G fiber uplink spanning 2.5 km between two campus buildings. Which fiber & optic combination fits?',
  choices:['Cat6A copper (10GBASE-T)','OM4 multimode + 10GBASE-SR (850 nm)','OS2 single-mode + 10GBASE-LR (1310 nm)','QSFP+ passive copper DAC'],answer:2,
  explain:'Cat6A tops out at 100 m and OM4 + 10GBASE-SR reaches ~400 m. OS2 single-mode + 10GBASE-LR (1310 nm) supports up to 10 km.',
  verifyCmd:'show interfaces transceiver detail'},
 {id:'ccna-f4',domain:'fundamentals',topic:'ipv6',
  q:'Which IPv6 address prefix is automatically assigned to every IPv6-enabled interface for local-segment communication (NDP, routing next-hops) and is never routed off-link?',
  choices:['2000::/3 (Global Unicast)','fe80::/10 (Link-Local)','fc00::/7 (Unique Local)','ff00::/8 (Multicast)'],answer:1,
  explain:'fe80::/10 is Link-Local — required on every IPv6 interface for Neighbor Discovery (NDP) and default-gateway / routing next-hops on the local link.',
  verifyCmd:'show ipv6 interface brief'},
 {id:'ccna-f5',domain:'fundamentals',topic:'cabling',
  q:'What is the OSI Layer 2 Protocol Data Unit (PDU) name, and which address does a Layer 2 switch inspect to forward it?',
  choices:['Segment — TCP port number','Packet — IPv4 destination address','Frame — destination MAC address','Bit — VLAN ID only'],answer:2,
  explain:'OSI encapsulation: L4 Segment, L3 Packet, L2 Frame, L1 Bits. A switch learns source MACs and forwards based on the destination MAC address inside the Layer 2 Ethernet frame.',
  verifyCmd:'show mac address-table'},
 {id:'ccna-f6',domain:'fundamentals',topic:'subnetting',
  q:'You need a point-to-point router link with exactly 2 usable IPv4 host addresses and zero wasted IPs (traditional subnetting). Which prefix length do you assign?',
  choices:['/28','/29','/30','/32'],answer:2,
  explain:'A /30 (255.255.255.252) has 4 total addresses: 1 network, 2 usable hosts, and 1 broadcast. (/31 per RFC 3021 also works on modern point-to-point router links.)',
  verifyCmd:'show ip route connected'},
 {id:'ccna-f7',domain:'fundamentals',topic:'hardware',
  q:'How much PSE class power does IEEE 802.3at (PoE+) reserve per port on a PoE switch, and what is the maximum delivered at the Powered Device (PD)?',
  choices:['15.4 W PSE / 12.95 W PD','30 W PSE / 25.5 W PD','60 W PSE / 51 W PD','90 W PSE / 71.3 W PD'],answer:1,
  explain:'IEEE 802.3af (PoE) reserves 15.4 W PSE (12.95 W PD); 802.3at (PoE+) reserves 30 W PSE (25.5 W PD); 802.3bt Type 3/4 reserves 60 W / 90 W PSE.',
  verifyCmd:'show power inline'},
 {id:'ccna-f8',domain:'fundamentals',topic:'subnetting',
  q:'Which of the following IPv4 addresses is a valid RFC 1918 PRIVATE address?',
  choices:['172.32.1.10','172.16.45.20','192.169.1.1','11.0.0.1'],answer:1,
  explain:'RFC 1918 private blocks are 10.0.0.0/8, 172.16.0.0/12 (172.16.0.0–172.31.255.255), and 192.168.0.0/16. 172.32.x.x and 192.169.x.x are public.',
  verifyCmd:'show ip interface brief'},
 {id:'ccna-f9',domain:'fundamentals',topic:'services',
  q:'Why do real-time voice (VoIP) and DNS queries usually prefer UDP over TCP?',
  choices:['UDP encrypts payloads by default','UDP has lower header overhead (8 bytes) and no handshake or retransmission delay','TCP cannot run over Ethernet','UDP guarantees in-order delivery'],answer:1,
  explain:'UDP is connectionless with an 8-byte header and zero retransmission stall — critical for latency-sensitive voice/video and quick single-packet DNS lookups.',
  verifyCmd:'show ip sockets'},
 {id:'ccna-f10',domain:'fundamentals',topic:'ipv6',
  q:'What is the shortest valid compressed form of the IPv6 address 2001:0db8:0000:0000:0010:0000:0000:0001?',
  choices:['2001:db8::10::1','2001:db8::10:0:0:1','2001:db8:0:0:1:0:0:1','2001:db8::0010:0:0:1'],answer:1,
  explain:'Drop leading zeros in each hextet (0010 → 10, never drop trailing zeros) and use :: at most ONCE per address to compress a contiguous run of all-zero hextets.',
  verifyCmd:'show ipv6 interface brief'},

 // ── Domain 2 — Network Access (10 Qs) ──
 {id:'ccna-a1',domain:'access',topic:'trunk',
  q:'On an IEEE 802.1Q trunk carrying VLANs 10, 20, and 30 with native VLAN 99, how are frames belonging to VLAN 99 transmitted across the trunk?',
  choices:['With a 4-byte 802.1Q tag set to 99','Untagged (no 802.1Q header inserted)','Encrypted with ISL','Dropped unless VTP is enabled'],answer:1,
  explain:'802.1Q sends native VLAN frames untagged by default. Both ends of a trunk MUST agree on the native VLAN or traffic leaks between VLANs (VLAN hopping / native mismatch).',
  verifyCmd:'show interfaces trunk'},
 {id:'ccna-a2',domain:'access',topic:'stp',
  q:'In Rapid PVST+ (IEEE 802.1w), you want SW1 to be the deterministic Root Bridge for VLAN 10 instead of leaving election to random MAC addresses. What priority should you configure on SW1?',
  choices:['32768 (default)','24576 (primary root) and 28672 on the backup core','65535','0 on every access switch'],answer:1,
  explain:'Lowest Bridge ID wins STP Root election. Setting primary core to 24576 (spanning-tree vlan 10 root primary) and secondary to 28672 guarantees deterministic failover.',
  verifyCmd:'show spanning-tree vlan 10'},
 {id:'ccna-a3',domain:'access',topic:'etherchannel',
  q:'Switch A has Port-Channel 1 configured with "channel-group 1 mode passive". Which mode on Switch B will form an LACP (IEEE 802.3ad / 802.1AX) bundle?',
  choices:['passive','active','on (static)','desirable (PAgP)'],answer:1,
  explain:'LACP requires at least one end to be active (active+active or active+passive). passive+passive never initiates negotiation, active+on mismatches, and desirable is Cisco PAgP.',
  verifyCmd:'show etherchannel summary'},
 {id:'ccna-a4',domain:'access',topic:'stp',
  q:'Why should "spanning-tree portfast" AND "spanning-tree bpduguard enable" be paired on user access ports?',
  choices:['To double port speed to 2 Gbps','PortFast brings end-host ports straight to Forwarding without a 30 s wait, while BPDU Guard err-disables the port if someone plugs in a rogue switch','To turn the access port into a trunk','To disable MAC address learning'],answer:1,
  explain:'PortFast skips Listening/Learning so DHCP/PXE clients connect immediately; BPDU Guard protects against accidental loops by shutting down the port if a BPDU arrives.',
  verifyCmd:'show spanning-tree interface Gi1/0/1 detail'},
 {id:'ccna-a5',domain:'access',topic:'vlan',
  q:'What happens when an access switch receives a broadcast Ethernet frame on a port assigned to VLAN 20?',
  choices:['It floods the broadcast out every port on the switch regardless of VLAN','It floods the broadcast only out other ports in VLAN 20 and trunks carrying VLAN 20 (excluding the ingress port)','It drops all broadcasts on Layer 2 switches','It rewrites the destination MAC to the router MAC'],answer:1,
  explain:'Each VLAN is an isolated Layer 2 broadcast domain. Broadcasts stay confined within VLAN 20 and never cross into other VLANs without a Layer 3 router or SVI.',
  verifyCmd:'show vlan brief'},
 {id:'ccna-a6',domain:'access',topic:'stp',
  q:'On a non-root switch with two paths to the Root Bridge that have EQUAL Root Path Cost, what is the NEXT tie-breaker STP uses to pick its Root Port?',
  choices:['Highest port speed','Lowest Sender Bridge ID (neighbor switch priority + MAC)','Lowest local MAC address','Highest VLAN number'],answer:1,
  explain:'STP Root Port tie-breakers in exact order: 1) Lowest Root Path Cost, 2) Lowest Sender Bridge ID, 3) Lowest Sender Port ID, 4) Lowest Local Port ID.',
  verifyCmd:'show spanning-tree'},
 {id:'ccna-a7',domain:'access',topic:'trunk',
  q:'An engineer plugs an old lab switch in VTP Server mode with a HIGHER configuration revision number (rev 42) into a production VTP domain (rev 18). What is the risk?',
  choices:['No risk — higher revisions are ignored','The old switch overwrites every VTP Server/Client’s VLAN database, potentially wiping production VLANs','Only native VLAN 1 is affected','The trunk automatically converts to an access port'],answer:1,
  explain:'VTP v1/v2 synchronizes unconditionally to the highest revision number in the same domain. Set switches to VTP Transparent or Off (or reset revision via changing domain name) before connecting.',
  verifyCmd:'show vtp status'},
 {id:'ccna-a8',domain:'access',topic:'etherchannel',
  q:'Which parameters MUST match on every member interface in order to bundle cleanly into an EtherChannel?',
  choices:['IP address and MAC address','Speed, duplex, switchport mode (access/trunk), access VLAN or allowed/native VLANs','Hostname and VTY password','Cable length and serial number'],answer:1,
  explain:'Every physical port in a Port-Channel must match in speed, duplex, access/trunk mode, access VLAN (if access), and allowed + native VLANs (if trunk).',
  verifyCmd:'show etherchannel port-channel'},
 {id:'ccna-a9',domain:'access',topic:'wireless',
  q:'In the 2.4 GHz Wi-Fi band (North America), which three 20 MHz channels do NOT overlap each other?',
  choices:['Channels 1, 2, and 3','Channels 1, 6, and 11','Channels 3, 6, and 9','Channels 36, 40, and 44'],answer:1,
  explain:'2.4 GHz channels are 5 MHz apart while each Wi-Fi channel is ~22 MHz wide; only channels 1, 6, and 11 are non-overlapping. (36, 40, 44 are in the 5 GHz band.)',
  verifyCmd:'show ap dot11 24ghz summary'},
 {id:'ccna-a10',domain:'access',topic:'wireless',
  q:'In a Cisco Split-MAC Wireless LAN Controller (WLC) architecture, which protocol tunnels control and user data traffic between Lightweight APs and the WLC?',
  choices:['LACP (IEEE 802.1AX)','CAPWAP (UDP 5246 control / UDP 5247 data)','CDP (Layer 2 multicast)','HSRP (UDP 1985)'],answer:1,
  explain:'CAPWAP builds DTLS-encrypted control tunnels (UDP 5246) and data tunnels (UDP 5247) between Lightweight APs and the WLC for centralized roaming, RF, and security.',
  verifyCmd:'show capwap client rcb'},

 // ── Domain 3 — IP Connectivity (10 Qs) ──
 {id:'ccna-c1',domain:'connectivity',topic:'routing',
  q:'A router’s table holds 10.1.0.0/16 (OSPF), 10.1.4.0/24 (Static), and 10.1.4.32/28 (eBGP). Which route forwards a packet to 10.1.4.35?',
  choices:['10.1.0.0/16 (OSPF)','10.1.4.0/24 (Static, lowest AD 1)','10.1.4.32/28 (longest prefix match /28)','All three are load-balanced'],answer:2,
  explain:'Longest Prefix Match ALWAYS beats Administrative Distance and metric. /28 (10.1.4.32–.47) is the most specific match for 10.1.4.35; AD only breaks ties between identical prefixes.',
  verifyCmd:'show ip route 10.1.4.35'},
 {id:'ccna-c2',domain:'connectivity',topic:'ospf',
  q:'How does an OSPFv2 router automatically select its Router-ID if no manual "router-id" command is configured?',
  choices:['Lowest MAC address on Gi0/0','Highest IPv4 address among active Loopback interfaces; if none, highest IPv4 among active physical interfaces','Lowest IPv4 address on any interface','Always 0.0.0.0'],answer:1,
  explain:'OSPF Router-ID precedence: 1) Explicit "router-id A.B.C.D", 2) Highest IP on an up/up Loopback interface, 3) Highest IP on an up/up physical interface.',
  verifyCmd:'show ip ospf'},
 {id:'ccna-c3',domain:'connectivity',topic:'routing',
  q:'On Cisco IOS, what are the default Administrative Distances for Connected, Static, eBGP, OSPF, and iBGP?',
  choices:['0, 1, 20, 110, 200','0, 10, 110, 20, 200','1, 0, 90, 110, 120','0, 1, 200, 110, 20'],answer:0,
  explain:'Cisco IOS default ADs: Connected=0, Static=1, eBGP=20, EIGRP=90, OSPF=110, IS-IS=115, RIP=120, iBGP=200. (Note: Arista EOS defaults both eBGP & iBGP to AD 200.)',
  verifyCmd:'show ip protocols'},
 {id:'ccna-c4',domain:'connectivity',topic:'hsrp',
  q:'Two core routers run HSRP group 10 with Virtual IP 10.10.10.1. R1 has priority 110 (with preempt) and R2 has default priority 100. What happens if R1 fails and later recovers?',
  choices:['Hosts must renew DHCP to learn R2’s IP','R2 takes over 10.10.10.1 seamlessly; once R1 recovers, R1 reclaims Active because preempt is configured','Both routers become Active simultaneously','R1 stays Standby forever'],answer:1,
  explain:'HSRP shares one Virtual IP & MAC so hosts keep their default gateway untouched. With "standby 10 preempt", higher-priority R1 reclaims Active upon recovery.',
  verifyCmd:'show standby brief'},
 {id:'ccna-c5',domain:'connectivity',topic:'routing',
  q:'You want a backup static default route via ISP-2 (198.51.100.2) to enter the Cisco IOS routing table ONLY if the OSPF-learned default route (AD 110) disappears. Which command configures this floating static route?',
  choices:['ip route 0.0.0.0 0.0.0.0 198.51.100.2 1','ip route 0.0.0.0 0.0.0.0 198.51.100.2 120','ip route 0.0.0.0 0.0.0.0 198.51.100.2 90','ip route 0.0.0.0 0.0.0.0 198.51.100.2 10'],answer:1,
  explain:'A floating static route sets an Administrative Distance HIGHER than the primary protocol (AD 120 > OSPF AD 110), so it floats out of the table until OSPF fails.',
  verifyCmd:'show ip route static'},
 {id:'ccna-c6',domain:'connectivity',topic:'vlan',
  q:'On a Cisco Layer 3 switch configured with SVIs ("interface Vlan10" and "interface Vlan20") that are both up/up, hosts in VLAN 10 still cannot ping VLAN 20. Which global command is most likely missing?',
  choices:['spanning-tree mode rapid-pvst','ip routing','cdp run','ip dhcp snooping'],answer:1,
  explain:'Many Cisco Catalyst switches ship with Layer 3 IPv4 routing disabled by default; "ip routing" enables the routing table so packets can forward between SVIs.',
  verifyCmd:'show ip route'},
 {id:'ccna-c7',domain:'connectivity',topic:'ospf',
  q:'Two OSPF routers on the same Ethernet link are stuck and will NOT form a FULL adjacency. Which mismatch will prevent an OSPF neighbor relationship from coming up?',
  choices:['Different Router-IDs','Different OSPF Area IDs or mismatched Hello/Dead timers on that link','Different loopback IP addresses','Different hostnames'],answer:1,
  explain:'OSPF neighbors MUST agree on Area ID, subnet mask (on broadcast links), Hello/Dead timers (default 10s/40s on Ethernet), authentication, and stub flags (and unique Router-IDs!).',
  verifyCmd:'show ip ospf interface brief'},
 {id:'ccna-c8',domain:'connectivity',topic:'ospf',
  q:'By default on Cisco IOS, OSPF assigns BOTH a 100 Mbps FastEthernet link AND a 10 Gbps link a cost of 1. Why, and how do you fix it?',
  choices:['OSPF ignores bandwidth — use RIP instead','The default reference bandwidth is 100 Mbps (100/10000 rounds up to 1); raise it consistently on all routers with "auto-cost reference-bandwidth 100000"','10G links use metric 0','Raise the OSPF Hello timer to 100'],answer:1,
  explain:'OSPF Cost = Reference Bandwidth / Interface Bandwidth (minimum 1). With default 100 Mbps reference, 100M, 1G, 10G, and 100G all calculate to cost 1 unless you raise reference-bandwidth uniformly.',
  verifyCmd:'show ip ospf interface Gi0/0'},
 {id:'ccna-c9',domain:'connectivity',topic:'ospf',
  q:'On a multi-access Ethernet broadcast segment, which multicast IPv4 address do OSPF DROther routers send LSUs to so ONLY the DR and BDR process them?',
  choices:['224.0.0.2','224.0.0.5 (AllSPFRouters)','224.0.0.6 (AllDRouters)','224.0.0.9 (RIPv2)'],answer:2,
  explain:'DROthers send updates to 224.0.0.6 (AllDRouters); the DR then floods updates to all routers on the segment using 224.0.0.5 (AllSPFRouters).',
  verifyCmd:'show ip ospf neighbor'},
 {id:'ccna-c10',domain:'connectivity',topic:'hsrp',
  q:'How does VRRP (RFC 5798) differ from Cisco HSRP regarding default preemption and virtual MAC address?',
  choices:['VRRP disables preempt by default; HSRP enables it','VRRP is open-standard, enables preemption ON by default, and uses virtual MAC 0000.5e00.01XX (HSRP v1 uses 0000.0c07.acXX with preempt OFF by default)','VRRP only supports IPv6','VRRP cannot share a virtual IP'],answer:1,
  explain:'VRRP (RFC 5798) works across Cisco/Arista/Juniper/Linux, preempts by default, and uses 0000.5e00.01XX; HSRP defaults to preempt OFF and uses 0000.0c07.acXX (v1) / 0000.0c9f.fXXX (v2).',
  verifyCmd:'show vrrp brief'},

 // ── Domain 4 — IP Services (10 Qs) ──
 {id:'ccna-s1',domain:'services',topic:'dhcp',
  q:'Your DHCP server lives in VLAN 99 (10.0.99.10), while clients sit in VLAN 10. Why do VLAN 10 clients fail to get IPs, and where do you add "ip helper-address 10.0.99.10"?',
  choices:['Add it on the DHCP server port','Routers block L2 broadcasts (DHCP Discover); add "ip helper-address 10.0.99.10" on the VLAN 10 gateway interface/SVI','Add it on every client PC','Enable STP PortFast on VLAN 99'],answer:1,
  explain:'DHCP Discover is a Layer 2 broadcast (255.255.255.255) stopped by routers. "ip helper-address" on the client’s gateway relays it as a unicast packet to the central DHCP server.',
  verifyCmd:'show ip interface Vlan10'},
 {id:'ccna-s2',domain:'services',topic:'nat',
  q:'Which Cisco IOS NAT feature lets hundreds of RFC 1918 private LAN hosts share ONE public WAN IP address simultaneously?',
  choices:['Static 1:1 NAT','PAT / NAT Overload ("ip nat inside source list 1 interface Gi0/0/0 overload")','ARP Proxy','DHCP Snooping'],answer:1,
  explain:'PAT (Port Address Translation / NAT Overload) tracks unique source TCP/UDP port numbers per flow so thousands of private hosts share one public IP.',
  verifyCmd:'show ip nat translations'},
 {id:'ccna-s3',domain:'services',topic:'services',
  q:'Why are NTP and Syslog configured across every router and switch in an enterprise network?',
  choices:['NTP encrypts BGP sessions','Synchronized timestamps (NTP) allow engineers to correlate Syslog fault/security events across devices in exact chronological order','Syslog replaces SNMP polling','NTP allocates IPv4 leases'],answer:1,
  explain:'Without NTP clock sync, Syslog messages from different devices have skewed timestamps and make root-cause incident timelines nearly impossible to reconstruct.',
  verifyCmd:'show ntp associations'},
 {id:'ccna-s4',domain:'services',topic:'qos',
  q:'In enterprise QoS for VoIP calls, which DSCP marking and queuing mechanism protects real-time voice packets from queuing delay?',
  choices:['Best Effort (DSCP 0) with FIFO','Expedited Forwarding (EF / DSCP 46) placed in a Low Latency Queue (LLQ) priority queue','CS1 Scavenger queue','Disable TCP windowing'],answer:1,
  explain:'Voice RTP media is marked EF (DSCP 46) and serviced first via LLQ strict-priority queuing (bounded by a policer so it never starves control traffic).',
  verifyCmd:'show policy-map interface'},
 {id:'ccna-s5',domain:'services',topic:'dhcp',
  q:'In what exact order do the four DHCPv4 handshake messages flow when a brand-new host requests an IPv4 lease?',
  choices:['Offer → Discover → Ack → Request','Discover → Offer → Request → Acknowledge (DORA)','Request → Discover → Offer → Acknowledge','SYN → SYN-ACK → ACK → DHCP'],answer:1,
  explain:'DORA: Client broadcasts Discover → Server sends Offer → Client broadcasts Request (confirming chosen server) → Server sends Acknowledge (lease active).',
  verifyCmd:'show ip dhcp binding'},
 {id:'ccna-s6',domain:'services',topic:'nat',
  q:'In Cisco NAT terminology, PC1 (192.168.1.10) connects to web server 93.184.216.34 through edge router WAN IP 203.0.113.5. What are 192.168.1.10 and 203.0.113.5 called?',
  choices:['Outside Local and Outside Global','Inside Local (192.168.1.10) and Inside Global (203.0.113.5)','Inside Global and Outside Local','Private Static and Public Dynamic'],answer:1,
  explain:'Inside Local = private IP of internal host; Inside Global = translated public IP representing that internal host on the outside; Outside Global = real public IP of remote server.',
  verifyCmd:'show ip nat translations'},
 {id:'ccna-s7',domain:'services',topic:'services',
  q:'In Syslog (RFC 5424), if you configure "logging trap warnings" (level 4), which severity levels are sent to the Syslog server?',
  choices:['Only level 4 (Warnings)','Levels 0 through 4 (Emergencies, Alerts, Critical, Errors, Warnings)','Levels 4 through 7 (Warnings through Debugging)','Only levels 5 through 7'],answer:1,
  explain:'Lower Syslog numbers are MORE severe (0=Emergencies, 1=Alerts, 2=Critical, 3=Errors, 4=Warnings, 5=Notifications, 6=Informational, 7=Debugging). Setting level 4 logs 0–4.',
  verifyCmd:'show logging'},
 {id:'ccna-s8',domain:'services',topic:'services',
  q:'Which SNMP version provides BOTH message authentication AND payload encryption (authPriv) for secure network monitoring?',
  choices:['SNMPv1','SNMPv2c','SNMPv3','SNMPv2u'],answer:2,
  explain:'SNMPv1 and v2c transmit plaintext community strings. SNMPv3 adds user-based authentication (SHA) and encryption (AES) via the authPriv security level (UDP 161/162).',
  verifyCmd:'show snmp user'},
 {id:'ccna-s9',domain:'services',topic:'services',
  q:'An NTP client synchronizes its clock from an NTP server whose own clock is Stratum 2. What Stratum does the client become?',
  choices:['Stratum 1','Stratum 2','Stratum 3','Stratum 16'],answer:2,
  explain:'NTP Stratum increments by 1 at each hop away from a Stratum 0 atomic/GPS reference clock (Stratum 15 is max valid; Stratum 16 means unsynchronized).',
  verifyCmd:'show ntp status'},
 {id:'ccna-s10',domain:'services',topic:'services',
  q:'Which transport protocol and destination port numbers are used by DNS, NTP, Syslog, and SSH respectively?',
  choices:['TCP 80, TCP 443, UDP 69, TCP 23','UDP/TCP 53, UDP 123, UDP 514, TCP 22','UDP 67, TCP 25, UDP 161, TCP 21','TCP 53, TCP 123, TCP 514, UDP 22'],answer:1,
  explain:'Memorize cold for CCNA: DNS = UDP/TCP 53, NTP = UDP 123, Syslog = UDP 514, SSH = TCP 22 (Telnet = TCP 23, TFTP = UDP 69, DHCP = UDP 67/68, SNMP = UDP 161/162).',
  verifyCmd:'show control-plane host open-ports'},

 // ── Domain 5 — Security Fundamentals (10 Qs) ──
 {id:'ccna-sec1',domain:'security',topic:'acl',
  q:'Best practice says: place Extended ACLs closest to the ____, and Standard ACLs closest to the ____.',
  choices:['destination / source','source / destination','core / ISP','trunk / access port'],answer:1,
  explain:'Extended ACLs match source, destination, protocol, and port so dropping unwanted traffic closest to the source saves bandwidth. Standard ACLs match source IP only, so placing them near the destination avoids blocking legitimate flows elsewhere.',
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
 {id:'ccna-sec5',domain:'security',topic:'acl',
  q:'Which wildcard mask matches the subnet 10.20.30.64/26 (255.255.255.192) inside a Cisco IOS ACL?',
  choices:['0.0.0.192','0.0.0.63','0.0.0.31','0.0.0.255'],answer:1,
  explain:'Wildcard mask = 255.255.255.255 minus subnet mask: 255.255.255.255 − 255.255.255.192 = 0.0.0.63 (matches all 64 addresses .64–.127).',
  verifyCmd:'show access-lists'},
 {id:'ccna-sec6',domain:'security',topic:'security',
  q:'With Switch Port Security enabled using the DEFAULT violation mode, what happens when a 2nd unauthorized MAC address sends a frame on a port with maximum 1?',
  choices:['The switch forwards the frame and sends an email','The port enters err-disabled (shutdown) state, drops traffic, logs Syslog, and increments the violation counter','It silently drops traffic with zero logging (protect)','It reboots the switch'],answer:1,
  explain:'Default Port Security violation mode is Shutdown (err-disabled). Restrict drops + logs/counts without shutting the port; Protect drops silently without logging or counting.',
  verifyCmd:'show port-security interface Gi1/0/1'},
 {id:'ccna-sec7',domain:'security',topic:'security',
  q:'Dynamic ARP Inspection (DAI) defends against ARP poisoning/spoofing attacks. Which database does DAI check incoming ARP packets against by default?',
  choices:['The OSPF LSDB','The DHCP Snooping binding table (IP-to-MAC-to-port-to-VLAN)','The STP Root Bridge table','The DNS cache'],answer:1,
  explain:'DAI validates ARP replies/requests on untrusted ports against the DHCP Snooping binding table (or static ARP ACLs for static hosts), dropping forged ARP entries.',
  verifyCmd:'show ip arp inspection'},
 {id:'ccna-sec8',domain:'security',topic:'security',
  q:'How does TACACS+ differ from RADIUS for network device AAA administration?',
  choices:['RADIUS uses TCP 49 and encrypts the full packet','TACACS+ uses TCP 49, encrypts the ENTIRE packet body, and separates Authentication, Authorization, and Accounting (supporting per-command authorization); RADIUS uses UDP 1812/1813 and encrypts only the password','TACACS+ is only for Wi-Fi clients','RADIUS cannot perform authentication'],answer:1,
  explain:'TACACS+ (TCP 49) encrypts the entire payload and excels at device admin AAA (per-command authorization); RADIUS (UDP 1812/1813) combines auth+authz and is standard for 802.1X/Wi-Fi/VPN user access.',
  verifyCmd:'show aaa sessions'},
 {id:'ccna-sec9',domain:'security',topic:'security',
  q:'In an IPSec Site-to-Site VPN between two branch routers, which IPSec protocol provides BOTH confidentiality (encryption) and integrity/authentication for IP payloads?',
  choices:['AH (Authentication Header)','ESP (Encapsulating Security Payload)','GRE (unencrypted tunnel)','Telnet'],answer:1,
  explain:'ESP (IP protocol 50) provides encryption + integrity + authentication; AH (IP protocol 51) provides integrity/authentication only (no encryption).',
  verifyCmd:'show crypto ipsec sa'},
 {id:'ccna-sec10',domain:'security',topic:'wireless',
  q:'Which Wi-Fi security mode uses IEEE 802.1X with a RADIUS server for per-user credentials, mandatory Protected Management Frames (PMF), and optional 192-bit GCMP-256 encryption?',
  choices:['WEP','WPA2-Personal (PSK)','WPA3-Enterprise (802.1X + RADIUS)','Open SSID with MAC filtering'],answer:2,
  explain:'WPA3-Enterprise uses 802.1X + EAP + RADIUS so every user gets unique credentials (plus mandatory PMF and optional 192-bit GCMP-256). WPA3-Personal uses SAE (Dragonfly) instead of PSK.',
  verifyCmd:'show wlan summary'},

 // ── Domain 6 — Automation & Programmability (10 Qs) ──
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
 {id:'ccna-au5',domain:'automation',topic:'automation',
  q:'Comparing Ansible, Puppet, and Chef for CCNA 200-301: which combination accurately describes Ansible?',
  choices:['Agent-based, pull model, written in Ruby','Agentless, push model over SSH/NETCONF, playbooks written in YAML','Agent-based, push model over UDP 69','Proprietary binary protocol only'],answer:1,
  explain:'CCNA classic table: Ansible = Agentless / Push / YAML / Python. Puppet & Chef = Agent-based (typically) / Pull / Ruby-based DSL (manifests / cookbooks).',
  verifyCmd:'ansible --version'},
 {id:'ccna-au6',domain:'automation',topic:'automation',
  q:'Which transport protocol and default TCP port does NETCONF use to push structured XML configurations modeled with YANG?',
  choices:['HTTP over TCP 80','SSH over TCP 830','Telnet over TCP 23','SNMP over UDP 161'],answer:1,
  explain:'NETCONF uses SSH on TCP port 830 with XML encoding; RESTCONF uses HTTPS (TCP 443) with JSON or XML encoding — both backed by YANG data models.',
  verifyCmd:'show netconf-yang status'},
 {id:'ccna-au7',domain:'automation',topic:'automation',
  q:'In an SDN / campus fabric (such as Cisco SD-Access), what is the difference between the Underlay and the Overlay network?',
  choices:['Underlay is Wi-Fi and Overlay is fiber','The Underlay is the physical routed IP transport (switches/routers/OSPF/IS-IS), while the Overlay is the logical virtualized tunnel fabric (e.g. VXLAN/IPSec) built on top of it','Overlay replaces all physical cables','Underlay only runs Layer 1'],answer:1,
  explain:'The Underlay provides fast, resilient IP reachability between fabric nodes; the Overlay encapsulates segmented tenant/group traffic (VXLAN/LISP/IPSec) across that underlay.',
  verifyCmd:'show nve peers'},
 {id:'ccna-au8',domain:'automation',topic:'automation',
  q:'A Python script sends a REST API GET request to a network controller and receives HTTP status code 401. What happened?',
  choices:['200 OK — request succeeded','401 Unauthorized — authentication token or credentials are missing or invalid','404 Not Found — endpoint URL does not exist','500 Internal Server Error'],answer:1,
  explain:'HTTP status families: 2xx = Success (200 OK, 201 Created), 4xx = Client error (400 Bad Request, 401 Unauthorized, 403 Forbidden, 404 Not Found), 5xx = Server error.',
  verifyCmd:'curl -i https://controller/api/v1/auth/token'},
 {id:'ccna-au9',domain:'automation',topic:'automation',
  q:'What role does YANG (RFC 6020 / 7950) play in modern model-driven network programmability?',
  choices:['It replaces Ethernet framing','It defines the structured data model (schema of config & operational state) used by NETCONF and RESTCONF','It encrypts Wi-Fi frames','It is a dynamic routing protocol like OSPF'],answer:1,
  explain:'YANG is the data-modeling language defining exact config/state trees (interfaces, VLANs, BGP) so NETCONF/RESTCONF clients can validate and apply structured API calls.',
  verifyCmd:'show platform software yang-management process'},
 {id:'ccna-au10',domain:'automation',topic:'automation',
  q:'Which statement correctly compares YAML and JSON for network automation files?',
  choices:['YAML uses indentation and supports `#` comments (popular in Ansible playbooks); JSON uses `{ }`/`[ ]` with strict double quotes and no comments (popular in REST APIs)','JSON uses indentation and forbids braces','YAML cannot represent lists','Neither YAML nor JSON supports key-value pairs'],answer:0,
  explain:'YAML is human-friendly with indentation and `#` comments (ideal for Ansible playbooks & config files); JSON is strict and compact (standard for REST HTTP API payloads).',
  verifyCmd:'ansible-playbook --syntax-check site.yml'},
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

/** Build a balanced cross-domain CCNA mock exam (guarantees coverage of all 6 domains when count >= 6). */
export function buildCcnaMock(count=10,seed=1):CcnaQuestion[]{
 let s=(seed>>>0)||1;
 const rand=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};
 const shuffle=<T,>(arr:readonly T[]):T[]=>{const a=[...arr];for(let i=a.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
 const n=Math.max(1,Math.min(CCNA_QUESTIONS.length,Math.floor(count)));
 const picked:CcnaQuestion[]=[],used=new Set<string>();
 // First round-robin through all 6 domains so every exam domain is proportionally represented
 const pools=CCNA_DOMAINS.map(d=>shuffle(ccnaQuestionsForDomain(d.id)));
 let round=0;
 while(picked.length<n){
  let added=false;
  for(const pool of pools){
   if(picked.length>=n)break;
   const q=pool[round];
   if(q&&!used.has(q.id)){picked.push(q);used.add(q.id);added=true;}
  }
  if(!added)break;
  round++;
 }
 return shuffle(picked);
}
