/* Day-by-Day CCNA 200-301 v1.1 Bootcamp (20 structured modules inspired by classic day-by-day video+lab+Anki study
   workflows) + 48 Spaced-Repetition Flashcards with persistent local mastery tracking. 100% original simulator content. */
import type {CcnaDomainId,CcnaLabItem} from './ccna.ts';

export interface CcnaBootcampModule{
 id:string;
 days:string;
 title:string;
 domain:CcnaDomainId;
 keyFacts:string[];
 labs:CcnaLabItem[];
 questionIds:string[];
}

export interface CcnaFlashcard{
 id:string;
 domain:CcnaDomainId;
 tag:string;
 front:string;
 back:string;
 cli?:string;
}

export type FlashcardRating='again'|'good'|'easy';
export type FlashcardProgress=Record<string,{rating:FlashcardRating;reps:number}>;

const CARDS_STORAGE_KEY='atlas.ccna.cards.v1';

export const CCNA_BOOTCAMP_MODULES:CcnaBootcampModule[]=[
 {id:'mod-01',days:'Days 1–3',title:'Network Devices, OSI/TCP-IP & Interfaces/Cables',domain:'fundamentals',
  keyFacts:['OSI encapsulation: L4 Segment → L3 Packet → L2 Frame → L1 Bits.','Cat6A max 100 m; OM4 MMF (850 nm SR) ~400 m; OS2 SMF (1310 nm LR) 10 km.','PoE PSE class watts: 802.3af = 15.4 W, 802.3at = 30 W, 802.3bt = 60/90 W.'],
  labs:[{label:'Seven OSI layers',kind:'exercise',ref:'seven-layers'},{label:'Cable a small office',kind:'exercise',ref:'cable-small-office'},{label:'Fiber & optics 101',kind:'exercise',ref:'optics-101'}],
  questionIds:['ccna-f3','ccna-f5','ccna-f7']},
 {id:'mod-02',days:'Days 4–6',title:'Cisco IOS CLI Basics, Ethernet Switching & ARP',domain:'fundamentals',
  keyFacts:['Switches learn source MACs into the MAC table and flood unknown unicast/broadcasts within the VLAN.','ARP resolves IPv4 → MAC on the local link; remote destinations use the default gateway’s MAC.','Always save running-config to startup-config (copy run start / write mem).'],
  labs:[{label:'Meet your switch',kind:'exercise',ref:'meet-your-switch'},{label:'Day 1 · ARP & default gateway',kind:'dayone',ref:'arp-gateway'}],
  questionIds:['ccna-f2']},
 {id:'mod-03',days:'Days 7–10',title:'IPv4 Addressing, CIDR Subnetting & VLSM',domain:'fundamentals',
  keyFacts:['RFC 1918 private blocks: 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16.','Subnet block size = 256 − interesting octet (/26 = 64, /27 = 32, /28 = 16, /30 = 4).','Usable hosts per subnet = 2^(32 − prefix) − 2 (network + broadcast).'],
  labs:[{label:'Drill IPv4 Subnetting & CIDR',kind:'drills',ref:'subnetting'},{label:'Day 1 · IP addresses',kind:'dayone',ref:'ip'}],
  questionIds:['ccna-f1','ccna-f6','ccna-f8']},
 {id:'mod-04',days:'Days 11–13',title:'VLANs, 802.1Q Trunks, Native VLAN & VTP',domain:'access',
  keyFacts:['Each VLAN is one Layer 2 broadcast domain; access ports carry 1 data VLAN (+ optional voice VLAN).','802.1Q inserts a 4-byte tag except for the Native VLAN (sent untagged — must match on both ends!).','VTP Server with a higher revision number can wipe production VLANs — prefer VTP Transparent/Off.'],
  labs:[{label:'Access ports & VLANs',kind:'exercise',ref:'vlans-access'},{label:'802.1Q trunk & native VLAN',kind:'exercise',ref:'trunk-native'},{label:'VTP basics',kind:'exercise',ref:'vtp-basics'}],
  questionIds:['ccna-a1','ccna-a5','ccna-a7']},
 {id:'mod-05',days:'Days 14–16',title:'Inter-VLAN Routing (ROAS & L3 Switch SVIs)',domain:'connectivity',
  keyFacts:['Router-on-a-Stick uses subinterfaces with "encapsulation dot1Q <vlan>" on a trunk link.','Layer 3 switches route at wire speed between SVIs ("interface VlanX") once "ip routing" is enabled.','Hosts always point their default gateway to their own VLAN’s router subinterface or SVI IP.'],
  labs:[{label:'Router-on-a-Stick inter-VLAN',kind:'exercise',ref:'router-on-a-stick'},{label:'L3 switch SVIs',kind:'exercise',ref:'l3-switch-svi'}],
  questionIds:['ccna-c6']},
 {id:'mod-06',days:'Days 17–19',title:'Spanning Tree (STP / Rapid PVST+), PortFast & BPDU Guard',domain:'access',
  keyFacts:['Lowest Bridge ID (priority + MAC) wins Root Bridge — pin cores to 24576 (primary) and 28672 (backup).','Root Port tie-breakers: 1) Lowest Root Path Cost → 2) Lowest Sender BID → 3) Lowest Sender Port ID.','Enable PortFast + BPDU Guard on user access ports for instant boot without loop risk.'],
  labs:[{label:'STP root bridge & PortFast',kind:'exercise',ref:'stp-root-portfast'}],
  questionIds:['ccna-a2','ccna-a4','ccna-a6']},
 {id:'mod-07',days:'Days 20–22',title:'EtherChannel (LACP / PAgP / Static)',domain:'access',
  keyFacts:['LACP (802.1AX): active+active or active+passive forms a bundle; passive+passive never negotiates.','Member ports must match speed, duplex, access/trunk mode, and allowed/native VLANs.','EtherChannel aggregates bandwidth AND keeps all links active without STP blocking half.'],
  labs:[{label:'LACP EtherChannel bundle',kind:'exercise',ref:'etherchannel-lacp'},{label:'Compare LACP vs STP live',kind:'protolab',ref:'lacp-vs-stp'}],
  questionIds:['ccna-a3','ccna-a8']},
 {id:'mod-08',days:'Days 23–25',title:'Routing Fundamentals, LPM, AD & Floating Static Routes',domain:'connectivity',
  keyFacts:['Longest Prefix Match ALWAYS wins before Administrative Distance or metric.','Cisco IOS default ADs: Connected 0, Static 1, eBGP 20, EIGRP 90, OSPF 110, RIP 120, iBGP 200.','Floating static backup route sets AD higher than the primary dynamic protocol (e.g., AD 120 > OSPF 110).'],
  labs:[{label:'Static routes',kind:'exercise',ref:'static-routes'},{label:'Drill Routing & Policy',kind:'drills',ref:'routing'}],
  questionIds:['ccna-c1','ccna-c3','ccna-c5']},
 {id:'mod-09',days:'Days 26–29',title:'Single-Area OSPFv2 (Neighbors, DR/BDR & Cost)',domain:'connectivity',
  keyFacts:['Router-ID order: manual router-id → highest active Loopback IP → highest active physical IP.','Neighbors must match Area ID, subnet mask, Hello/Dead timers (10s/40s Ethernet), and auth.','Raise "auto-cost reference-bandwidth" uniformly so 1G/10G/100G links have distinct costs.'],
  labs:[{label:'Single-area OSPFv2',kind:'exercise',ref:'ospf-single-area'},{label:'Protocol Lab: OSPF vs Static vs BGP',kind:'protolab',ref:'branch-failover'}],
  questionIds:['ccna-c2','ccna-c7','ccna-c8','ccna-c9']},
 {id:'mod-10',days:'Days 30–31',title:'First Hop Redundancy (HSRP & VRRP)',domain:'connectivity',
  keyFacts:['HSRP (Cisco): priority 100 default, preempt OFF by default, virtual MAC 0000.0c07.acXX (v1) / 0000.0c9f.fXXX (v2).','VRRP (RFC 5798): open standard, preempt ON by default, virtual MAC 0000.5e00.01XX.','Track WAN uplinks so an Active router lowers priority if its upstream link fails.'],
  labs:[{label:'HSRP virtual gateway & tracking',kind:'exercise',ref:'hsrp-tracking'},{label:'Drill FHRP & Redundancy',kind:'drills',ref:'redundancy'}],
  questionIds:['ccna-c4','ccna-c10']},
 {id:'mod-11',days:'Days 32–34',title:'TCP vs UDP & IPv6 Addressing / SLAAC',domain:'fundamentals',
  keyFacts:['TCP = reliable 3-way handshake (SYN/SYN-ACK/ACK); UDP = 8-byte low-latency connectionless (VoIP/DNS).','IPv6 compression: drop leading zeros per hextet and use :: at most ONCE.','Every IPv6 interface gets fe80::/10 link-local; Ethernet SLAAC subnets use /64.'],
  labs:[{label:'IPv6 SLAAC & link-local',kind:'exercise',ref:'ipv6-slaac'}],
  questionIds:['ccna-f4','ccna-f9','ccna-f10']},
 {id:'mod-12',days:'Days 35–37',title:'Standard & Extended ACLs & Wildcard Masks',domain:'security',
  keyFacts:['Wildcard mask = 255.255.255.255 − subnet mask (/26 → 0.0.0.63).','Extended ACLs (100–199) go closest to source; Standard ACLs (1–99) closest to destination.','Top-down first-match evaluation with an invisible "deny ip any any" at the bottom.'],
  labs:[{label:'Extended ACL filtering',kind:'exercise',ref:'acl-extended'},{label:'Drill Security & ACLs',kind:'drills',ref:'security'}],
  questionIds:['ccna-sec1','ccna-sec4','ccna-sec5']},
 {id:'mod-13',days:'Days 38–40',title:'DHCP (DORA & Relay), DNS & NAT / PAT Overload',domain:'services',
  keyFacts:['DHCP DORA: Discover → Offer → Request → Ack; use "ip helper-address" on the client VLAN SVI to cross routers.','Inside Local = host private IP; Inside Global = translated public IP; PAT overload shares 1 public IP via ports.','DNS uses UDP 53 for standard queries and TCP 53 for zone transfers / large payloads.'],
  labs:[{label:'DHCP server & relay',kind:'exercise',ref:'dhcp-relay'},{label:'NAT & PAT overload',kind:'exercise',ref:'nat-pat'}],
  questionIds:['ccna-s1','ccna-s2','ccna-s5','ccna-s6']},
 {id:'mod-14',days:'Days 41–43',title:'NTP, Syslog, SNMPv3, CDP/LLDP & Well-Known Ports',domain:'services',
  keyFacts:['NTP (UDP 123) Stratum increments +1 per hop from Stratum 0; synchronized clocks make Syslog useful.','Syslog (UDP 514) levels 0–7 (lower = more severe; logging trap 4 sends 0–4).','SNMPv3 authPriv encrypts & authenticates (UDP 161/162); CDP is Cisco-only while LLDP is IEEE 802.1AB.'],
  labs:[{label:'NTP & Syslog',kind:'exercise',ref:'time-and-logs'},{label:'Drill DHCP, DNS, NAT & IPv6',kind:'drills',ref:'services'}],
  questionIds:['ccna-s3','ccna-s7','ccna-s8','ccna-s9','ccna-s10']},
 {id:'mod-15',days:'Days 44–45',title:'QoS Fundamentals (DSCP EF, Trust Boundary & LLQ)',domain:'services',
  keyFacts:['Mark VoIP RTP media EF (DSCP 46) and serve it in an LLQ strict-priority queue.','Place the QoS trust boundary at the access switch port (or IP phone), never blindly trusting user PCs.','Policing drops/remarks excess traffic; Shaping buffers and smooths bursts.'],
  labs:[{label:'QoS for voice traffic',kind:'exercise',ref:'qos-voice'}],
  questionIds:['ccna-s4']},
 {id:'mod-16',days:'Days 46–48',title:'Device Hardening, SSH, AAA (TACACS+/RADIUS) & VPNs',domain:'security',
  keyFacts:['Use "transport input ssh" on line vty 0 15 to block plaintext Telnet (TCP 23).','TACACS+ (TCP 49) encrypts the whole packet & supports per-command authz; RADIUS (UDP 1812/1813) encrypts password only.','IPSec ESP (IP proto 50) provides encryption + integrity; AH (proto 51) has no encryption.'],
  labs:[{label:'Secure SSH management',kind:'exercise',ref:'secure-ssh'}],
  questionIds:['ccna-sec3','ccna-sec8','ccna-sec9']},
 {id:'mod-17',days:'Days 49–51',title:'Layer 2 Security: Port Security, DHCP Snooping & DAI',domain:'security',
  keyFacts:['Port Security default violation mode is Shutdown (err-disabled); Restrict drops + logs; Protect drops silently.','DHCP Snooping trusts ONLY uplinks toward real DHCP servers and drops rogue OFFER/ACK on user ports.','Dynamic ARP Inspection (DAI) validates ARP packets against the DHCP Snooping binding table.'],
  labs:[{label:'Switch Port Security',kind:'exercise',ref:'port-security'},{label:'DHCP Snooping & trust ports',kind:'exercise',ref:'dhcp-snooping'}],
  questionIds:['ccna-sec2','ccna-sec6','ccna-sec7']},
 {id:'mod-18',days:'Days 52–54',title:'Wireless LANs (802.11 Channels, WLC/CAPWAP & WPA3)',domain:'access',
  keyFacts:['2.4 GHz non-overlapping channels: 1, 6, and 11 (20 MHz each); 5 GHz & 6 GHz provide many clean channels.','Split-MAC Lightweight APs tunnel to a WLC via CAPWAP (UDP 5246 control / UDP 5247 data).','WPA3-Personal uses SAE (replacing PSK), while WPA3-Enterprise pairs 802.1X + RADIUS with mandatory PMF and optional 192-bit GCMP-256 encryption.'],
  labs:[{label:'Cable a small office',kind:'exercise',ref:'cable-small-office'},{label:'Polatis OCS & WPA3-Enterprise',kind:'exercise',ref:'wlc-wpa3-enterprise'}],
  questionIds:['ccna-a9','ccna-a10','ccna-sec10']},
 {id:'mod-19',days:'Days 55–57',title:'WAN Edge, Dual-ISP eBGP & SD-WAN / Underlay-Overlay',domain:'automation',
  keyFacts:['eBGP exchanges public prefixes across Autonomous Systems (TCP 179) for multi-homed ISP failover & policy.','Underlay = physical routed IP transport; Overlay = virtualized encrypted tunnel fabric (VXLAN/IPSec).','SD-WAN dynamically steers voice/SaaS traffic onto the cleanest WAN circuit by live loss/jitter.'],
  labs:[{label:'Dual-ISP campus',kind:'exercise',ref:'dual-isp-campus'},{label:'5G WAN failover & BFD',kind:'exercise',ref:'wan-5g-bfd-failover'},{label:'Protocol Lab: PBR vs SD-WAN',kind:'protolab',ref:'voice-better-link'}],
  questionIds:['ccna-au7']},
 {id:'mod-20',days:'Days 58–63',title:'Network Automation: REST APIs, JSON/YAML, YANG, NETCONF & Ansible',domain:'automation',
  keyFacts:['REST CRUD verbs: GET (Read), POST (Create), PUT/PATCH (Update), DELETE (Remove); 200 OK / 401 Unauthorized / 404 Not Found.','NETCONF = SSH TCP 830 (XML); RESTCONF = HTTPS TCP 443 (JSON/XML); both use YANG data models.','Ansible = Agentless / Push / YAML / SSH; Puppet & Chef = Agent-based / Pull / Ruby DSL.'],
  labs:[{label:'Protocol Lab: DC fabric scaling',kind:'protolab',ref:'dc-fabric'},{label:'VXLAN + BGP EVPN leaf-spine',kind:'exercise',ref:'vxlan-evpn-leaf-spine'}],
  questionIds:['ccna-au1','ccna-au2','ccna-au3','ccna-au4','ccna-au5','ccna-au6','ccna-au8','ccna-au9','ccna-au10']},
];

export const ADVANCED_BOOTCAMP_MODULES:CcnaBootcampModule[]=[
 {id:'mod-21',days:'Days 64–66',title:'Advanced IGP Architecture: Multi-Area OSPF, Integrated IS-IS & Sub-Second BFD',domain:'connectivity',
  keyFacts:['Multi-area OSPF requires all non-zero areas to attach to Area 0 via an ABR (Type-3 Summary LSAs = O IA); ASBRs inject external Type-5 LSAs (O E1/E2).','Integrated IS-IS runs directly over Layer 2 (CLNS, ISO NET 49.xxxx.ssss.ssss.ssss.00, AD 115 on IOS/EOS/SONiC, pref 15/18 on Junos) with `metric-style wide`.','BFD (RFC 5880, e.g. 50 ms × 3 = 150 ms) shares one fast heartbeat session across OSPF, IS-IS and BGP for sub-second silent-fault convergence.'],
  labs:[{label:'Multi-area OSPF & ABR',kind:'exercise',ref:'ospf-multi-area'},{label:'Multi-vendor IS-IS core',kind:'exercise',ref:'isis-sp-core'},{label:'Protocol Lab: OSPF vs IS-IS',kind:'protolab',ref:'ospf-vs-isis'},{label:'Protocol Lab: BFD timers',kind:'protolab',ref:'bfd-timers'}],
  questionIds:['enarsi-v62-01','enarsi-v62-02','enarsi-v62-03']},
 {id:'mod-22',days:'Days 67–69',title:'BGP Traffic Engineering, VRF Isolation & Service Provider MPLS L3VPN',domain:'connectivity',
  keyFacts:['BGP best-path order: Weight (Cisco-local) → Highest LOCAL_PREF (outbound) → Locally originated → Shortest AS_PATH → Origin → Lowest MED (inbound) → eBGP over iBGP → Lowest IGP cost to NEXT_HOP.','Route Reflectors relax iBGP split-horizon; `next-hop-self` rewrites external eBGP next hops so internal routers can reach them.','MPLS L3VPN keeps P core routers VRF-free using outer LDP transport labels + inner MP-BGP VPNv4 labels, RD (uniqueness) and Route Targets (import/export).'],
  labs:[{label:'BGP RR & LOCAL_PREF TE',kind:'exercise',ref:'bgp-te-rr'},{label:'VRF & MPLS L3VPN',kind:'exercise',ref:'vrf-mpls-l3vpn'},{label:'IP multicast PIM-SM & IGMP',kind:'exercise',ref:'multicast-pim-igmp'}],
  questionIds:['enarsi-v62-04','enarsi-v62-05']},
 {id:'mod-23',days:'Days 70–72',title:'Data Center Fabrics (VXLAN EVPN, SONiC, Optical Layer-0 OCS) & L4/L7 Load Balancing',domain:'services',
  keyFacts:['Clos leaf-spine fabrics route at Layer 3 (ECMP) and stretch Layer-2 VLANs over UDP 4789 VXLAN VNIs controlled by MP-BGP EVPN.','Layer-0 Optical Circuit Switches (Polatis) steer light beams across dark fiber (~1 dB loss); DWDM multiplexes 400G/800G wavelengths over OS2 single-mode fiber.','L4/L7 Load Balancers (F5 BIG-IP TMOS `tmsh`) expose Virtual Server VIPs, probe backend pools over HTTP/TCP, and apply SNAT Automap for symmetric return paths.'],
  labs:[{label:'VXLAN + BGP EVPN leaf-spine',kind:'exercise',ref:'vxlan-evpn-leaf-spine'},{label:'F5 BIG-IP VIP & health checks',kind:'exercise',ref:'load-balancer-vip'},{label:'Protocol Lab: Load Balancer VIP',kind:'protolab',ref:'lb-vs-single-server'}],
  questionIds:['encor-v62-01','encor-v62-02','encor-v62-03']},
 {id:'mod-24',days:'Days 73–75',title:'Zero-Trust Access (Cisco ISE 802.1X, WPA3-Enterprise, DAI/UDLD, IPsec VTI & 5G WAN)',domain:'security',
  keyFacts:['IEEE 802.1X (EAPOL → Switch NAD → RADIUS UDP 1812 → Cisco ISE) authenticates wired and WPA3-Enterprise wireless users before granting VLAN access; MAB handles headless IoT/phones.','Dynamic ARP Inspection (DAI) validates ARP packets against DHCP Snooping bindings; `udld aggressive` err-disables one-way fiber strands before STP loops form.','Route-based IPsec VTI (`tunnel mode ipsec ipv4`, AES-256, `ip tcp adjust-mss 1360`) + 5G NR cellular floating routes (Cradlepoint) deliver encrypted, trench-diverse branch WANs.'],
  labs:[{label:'Cisco ISE 802.1X NAC',kind:'exercise',ref:'ise-dot1x-nac'},{label:'DAI & aggressive UDLD',kind:'exercise',ref:'dai-arp-security'},{label:'Site-to-site IPsec VTI',kind:'exercise',ref:'ipsec-gre-vpn'},{label:'5G WAN failover & BFD',kind:'exercise',ref:'wan-5g-bfd-failover'},{label:'Polatis OCS & WPA3-Enterprise',kind:'exercise',ref:'wlc-wpa3-enterprise'}],
  questionIds:['encor-v62-04','encor-v62-05']},
];

export const CCNA_FLASHCARDS:CcnaFlashcard[]=[
 // Fundamentals (8)
 {id:'fc-01',domain:'fundamentals',tag:'OSI',front:'What are the 7 OSI layers from Layer 7 down to Layer 1, and the PDUs at L4/L3/L2/L1?',back:'7 Application, 6 Presentation, 5 Session, 4 Transport (Segment), 3 Network (Packet), 2 Data Link (Frame), 1 Physical (Bits).'},
 {id:'fc-02',domain:'fundamentals',tag:'Subnetting',front:'What are the block sizes and usable hosts for /24, /25, /26, /27, /28, /29, and /30?',back:'/24 = 256 (254) · /25 = 128 (126) · /26 = 64 (62) · /27 = 32 (30) · /28 = 16 (14) · /29 = 8 (6) · /30 = 4 (2).'},
 {id:'fc-03',domain:'fundamentals',tag:'RFC 1918',front:'List all three RFC 1918 private IPv4 address ranges.',back:'10.0.0.0/8 (10.0.0.0–10.255.255.255) · 172.16.0.0/12 (172.16.0.0–172.31.255.255) · 192.168.0.0/16 (192.168.0.0–192.168.255.255).'},
 {id:'fc-04',domain:'fundamentals',tag:'Fiber',front:'Compare OM4 Multimode (10GBASE-SR) vs OS2 Single-Mode (10GBASE-LR): wavelength, core size, and max reach.',back:'OM4 MMF = 50 µm core, 850 nm, up to ~400 m (10G-SR). OS2 SMF = 9 µm core, 1310 nm, up to 10 km (10G-LR).',cli:'show interfaces transceiver detail'},
 {id:'fc-05',domain:'fundamentals',tag:'PoE',front:'What are the IEEE PoE standards and PSE reserved class watts per port?',back:'802.3af (PoE) = 15.4 W PSE · 802.3at (PoE+) = 30 W PSE · 802.3bt Type 3 = 60 W PSE · 802.3bt Type 4 = 90 W PSE.',cli:'show power inline'},
 {id:'fc-06',domain:'fundamentals',tag:'IPv6',front:'What are the IPv6 prefixes for Global Unicast, Link-Local, Unique Local, Multicast, and Loopback?',back:'GUA = 2000::/3 · Link-Local = fe80::/10 · ULA = fc00::/7 · Multicast = ff00::/8 · Loopback = ::1/128.',cli:'show ipv6 interface brief'},
 {id:'fc-07',domain:'fundamentals',tag:'IPv6',front:'What do IPv6 multicast addresses ff02::1, ff02::2, ff02::5, and ff02::6 target?',back:'ff02::1 = All IPv6 nodes on link · ff02::2 = All IPv6 routers on link · ff02::5 = All OSPFv3 routers · ff02::6 = All OSPFv3 DRs.'},
 {id:'fc-08',domain:'fundamentals',tag:'ARP',front:'When a host pings an IP in a DIFFERENT subnet, what destination IP and destination MAC are in the frame?',back:'Destination IP = final remote server IP (unchanged). Destination MAC = local default gateway’s MAC (rewritten at every L3 hop).',cli:'show ip arp'},

 // Network Access (8)
 {id:'fc-09',domain:'access',tag:'802.1Q',front:'How big is an IEEE 802.1Q VLAN tag, what TPID identifies it, and how is the Native VLAN sent?',back:'4 bytes inserted into the Ethernet header (TPID 0x8100, 12-bit VID 1–4094). Native VLAN frames are sent UNTAGGED by default.',cli:'show interfaces trunk'},
 {id:'fc-10',domain:'access',tag:'STP',front:'What are the default STP Bridge Priority, valid priority increment, and primary/backup root values?',back:'Default = 32768 (plus VLAN ID with Extended System ID). Must be a multiple of 4096. Primary root = 24576, Backup root = 28672.',cli:'show spanning-tree'},
 {id:'fc-11',domain:'access',tag:'STP',front:'List the classic IEEE 802.1D short-path STP port costs for 10M, 100M, 1G, and 10G links.',back:'10 Mbps = 100 · 100 Mbps = 19 · 1 Gbps = 4 · 10 Gbps = 2.'},
 {id:'fc-12',domain:'access',tag:'RSTP',front:'What are the 3 Rapid STP (IEEE 802.1w) port states vs classic 802.1D’s 5 states?',back:'RSTP (802.1w): Discarding, Learning, Forwarding. (Merges 802.1D’s Disabled, Blocking, and Listening into Discarding.)'},
 {id:'fc-13',domain:'access',tag:'LACP',front:'Which LACP and PAgP mode pairs form an EtherChannel, and which fail?',back:'LACP: active+active or active+passive (passive+passive FAILS). PAgP: desirable+desirable or desirable+auto (auto+auto FAILS). Static: on+on only.',cli:'show etherchannel summary'},
 {id:'fc-14',domain:'access',tag:'Discovery',front:'Compare CDP vs LLDP (standard, default state on Cisco IOS, advertisement timer).',back:'CDP = Cisco proprietary, ON by default, 60 s timer (180 s holdtime). LLDP = IEEE 802.1AB vendor-neutral, OFF by default on IOS, 30 s timer (120 s holdtime).',cli:'show cdp neighbors / show lldp neighbors'},
 {id:'fc-15',domain:'access',tag:'Wireless',front:'Which 2.4 GHz channels do not overlap, and which UDP ports does CAPWAP use?',back:'2.4 GHz non-overlapping channels: 1, 6, and 11. CAPWAP uses UDP 5246 (control) and UDP 5247 (data).'},
 {id:'fc-16',domain:'access',tag:'VTP',front:'Compare VTP Server, Client, and Transparent modes.',back:'Server = create/edit VLANs & sync to domain. Client = cannot edit locally, syncs to highest revision. Transparent = local VLANs only, forwards VTPv2 advertisements without syncing.',cli:'show vtp status'},

 // IP Connectivity (8)
 {id:'fc-17',domain:'connectivity',tag:'AD Table',front:'Recite the Cisco IOS default Administrative Distances (Connected, Static, eBGP, EIGRP, OSPF, IS-IS, RIP, iBGP).',back:'Connected 0 · Static 1 · eBGP 20 · EIGRP 90 · OSPF 110 · IS-IS 115 · RIP 120 · iBGP 200. (Junos prefers IGPs over BGP: OSPF 10, IS-IS 15/18, BGP 170; factory EOS defaults BGP to 200 unless distance bgp 20 200 200 is set.)',cli:'show ip protocols'},
 {id:'fc-18',domain:'connectivity',tag:'Routing',front:'In what exact order does a router pick the winning route from its routing table?',back:'1) Longest Prefix Match (/32 beats /28 beats /24 beats /0). Only if prefixes are identical: 2) Lowest Administrative Distance → 3) Lowest Metric.',cli:'show ip route'},
 {id:'fc-19',domain:'connectivity',tag:'OSPF',front:'What are the default OSPFv2 Ethernet Hello/Dead timers and multicast addresses?',back:'Broadcast Ethernet: Hello = 10 s, Dead = 40 s (4× Hello). Multicast: 224.0.0.5 (AllSPFRouters), 224.0.0.6 (AllDRouters).',cli:'show ip ospf neighbor'},
 {id:'fc-20',domain:'connectivity',tag:'OSPF',front:'Name the 7 OSPF neighbor states in order from down to fully converged.',back:'Down → Init → 2-Way (DR/BDR elected here!) → ExStart → Exchange → Loading → Full.'},
 {id:'fc-21',domain:'connectivity',tag:'OSPF',front:'How does OSPF calculate interface cost, and why must you tune reference bandwidth?',back:'Cost = Reference Bandwidth / Interface Bandwidth (default ref = 100 Mbps, so 100M/1G/10G all tie at cost 1). Raise with "auto-cost reference-bandwidth 100000".',cli:'show ip ospf interface'},
 {id:'fc-22',domain:'connectivity',tag:'HSRP/VRRP',front:'Compare HSRP v1/v2 vs VRRP default priority, preemption, and virtual MAC.',back:'HSRP: priority 100, preempt OFF by default, MAC 0000.0c07.acXX (v1) / 0000.0c9f.fXXX (v2). VRRP (RFC 5798): priority 100, preempt ON by default, MAC 0000.5e00.01XX.',cli:'show standby brief / show vrrp brief'},
 {id:'fc-23',domain:'connectivity',tag:'ROAS / SVI',front:'What two commands are essential for Router-on-a-Stick subinterfaces vs L3 switch SVI routing?',back:'ROAS: "encapsulation dot1Q <vlan>" + "ip address …" on each subinterface (and "no shutdown" on parent). L3 switch: global "ip routing" + "interface Vlan<id>" with active port/trunk.',cli:'show ip interface brief'},
 {id:'fc-24',domain:'connectivity',tag:'BGP',front:'Which transport protocol & TCP port does BGP use, and what is the difference between eBGP and iBGP?',back:'BGP runs over TCP port 179. eBGP peers between DIFFERENT Autonomous Systems (Cisco AD 20); iBGP peers within the SAME AS (AD 200).',cli:'show ip bgp summary'},

 // IP Services (8)
 {id:'fc-25',domain:'services',tag:'Ports',front:'Match the TCP/UDP port numbers: FTP, SSH, Telnet, SMTP, DNS, DHCP, TFTP, HTTP, HTTPS.',back:'FTP TCP 20/21 · SSH TCP 22 · Telnet TCP 23 · SMTP TCP 25 · DNS UDP/TCP 53 · DHCP UDP 67/68 · TFTP UDP 69 · HTTP TCP 80 · HTTPS TCP 443.'},
 {id:'fc-26',domain:'services',tag:'Ports',front:'Match the management ports: NTP, SNMP, SNMP Trap, Syslog, TACACS+, RADIUS, NETCONF, RESTCONF.',back:'NTP UDP 123 · SNMP UDP 161 · Trap UDP 162 · Syslog UDP 514 · TACACS+ TCP 49 · RADIUS UDP 1812/1813 · NETCONF TCP 830 · RESTCONF TCP 443.'},
 {id:'fc-27',domain:'services',tag:'DHCP',front:'What are the 4 DHCPv4 DORA messages, and where does "ip helper-address" go?',back:'Discover (bcast) → Offer → Request (bcast) → Acknowledge. Configure "ip helper-address <dhcp-server-ip>" on the client VLAN’s gateway interface/SVI.',cli:'show ip dhcp binding'},
 {id:'fc-28',domain:'services',tag:'NAT',front:'Define Inside Local, Inside Global, Outside Local, and Outside Global.',back:'Inside Local = private IP of internal host. Inside Global = public IP representing internal host outside. Outside Global = real public IP of external server. Outside Local = external IP as seen inside.',cli:'show ip nat translations'},
 {id:'fc-29',domain:'services',tag:'Syslog',front:'List all 8 Syslog severity levels from 0 (worst) to 7 (most verbose).',back:'0 Emergencies · 1 Alerts · 2 Critical · 3 Errors · 4 Warnings · 5 Notifications · 6 Informational · 7 Debugging. ("Every Awesome Cisco Engineer Will Need Icecream Daily")',cli:'show logging'},
 {id:'fc-30',domain:'services',tag:'NTP',front:'What do NTP Stratum 0, Stratum 1, Stratum 2, and Stratum 16 mean?',back:'0 = atomic/GPS clock source · 1 = server directly attached to Stratum 0 · 2 = synced from Stratum 1 (+1 per hop up to 15) · 16 = unsynchronized.',cli:'show ntp status'},
 {id:'fc-31',domain:'services',tag:'SNMP',front:'Compare SNMPv2c vs SNMPv3 security levels (noAuthNoPriv, authNoPriv, authPriv).',back:'SNMPv2c sends plaintext community strings. SNMPv3 adds user auth+encryption: noAuthNoPriv (username), authNoPriv (hash auth), authPriv (auth + AES encryption).',cli:'show snmp user'},
 {id:'fc-32',domain:'services',tag:'QoS',front:'What DSCP value is Expedited Forwarding (VoIP media), and how does Policing differ from Shaping?',back:'EF = DSCP 46 (served by LLQ strict priority queue). Policing drops/remarks excess traffic immediately; Shaping buffers excess traffic in a queue to smooth bursts.',cli:'show policy-map interface'},

 // Security Fundamentals (8)
 {id:'fc-33',domain:'security',tag:'ACLs',front:'Compare Standard vs Extended IPv4 ACL number ranges, match criteria, and best-practice placement.',back:'Standard (1–99, 1300–1999): matches source IP only → place closest to DESTINATION. Extended (100–199, 2000–2699): matches src/dst IP, protocol, ports → place closest to SOURCE.',cli:'show access-lists'},
 {id:'fc-34',domain:'security',tag:'Wildcards',front:'What are the Cisco ACL wildcard masks for /24, /25, /26, /27, /28, /30, and a single host (/32)?',back:'/24 = 0.0.0.255 · /25 = 0.0.0.127 · /26 = 0.0.0.63 · /27 = 0.0.0.31 · /28 = 0.0.0.15 · /30 = 0.0.0.3 · host (/32) = 0.0.0.0 ("host X.X.X.X").'},
 {id:'fc-35',domain:'security',tag:'Port Security',front:'Compare Port Security violation modes: Shutdown (default), Restrict, and Protect.',back:'Shutdown = drops + err-disables port + logs + counts. Restrict = drops + logs + counts (port stays up). Protect = drops silently (no log, no count).',cli:'show port-security interface Gi1/0/1'},
 {id:'fc-36',domain:'security',tag:'DHCP Snooping',front:'On a switch running DHCP Snooping, which ports must be configured "ip dhcp snooping trust"?',back:'ONLY uplink ports leading toward legitimate DHCP servers. All user access ports stay UNTRUSTED by default (dropping rogue DHCP OFFER/ACK messages).',cli:'show ip dhcp snooping'},
 {id:'fc-37',domain:'security',tag:'DAI',front:'What attack does Dynamic ARP Inspection (DAI) block, and what prerequisite feature builds its binding table?',back:'Blocks ARP spoofing / man-in-the-middle poisoning by validating ARP packets against the DHCP Snooping binding table (or static ARP ACLs).',cli:'show ip arp inspection'},
 {id:'fc-38',domain:'security',tag:'SSH',front:'List the 4 required Cisco IOS steps to enable SSHv2 and disable Telnet on VTY lines.',back:'1) Set hostname + "ip domain-name …", 2) "crypto key generate rsa modulus 2048", 3) "username <u> secret <p>" + "ip ssh version 2", 4) Under line vty 0 15: "login local" + "transport input ssh".',cli:'show ip ssh'},
 {id:'fc-39',domain:'security',tag:'AAA',front:'State the two biggest CCNA exam differences between TACACS+ and RADIUS.',back:'TACACS+ (TCP 49): encrypts ENTIRE packet + separates Auth/Authz/Acct (per-command control). RADIUS (UDP 1812/1813): encrypts PASSWORD only + combines Auth+Authz.'},
 {id:'fc-40',domain:'security',tag:'VPN / Wi-Fi',front:'Compare IPSec AH vs ESP, and WPA2/WPA3-Personal vs Enterprise.',back:'ESP (proto 50) encrypts + authenticates; AH (proto 51) authenticates only. Personal uses a shared PSK/SAE; Enterprise uses 802.1X + RADIUS per-user credentials.'},

 // Automation & Programmability (8)
 {id:'fc-41',domain:'automation',tag:'REST API',front:'Map CRUD operations (Create, Read, Update, Delete) to REST HTTP verbs.',back:'Create = POST · Read = GET · Update = PUT (replace) / PATCH (partial) · Delete = DELETE.'},
 {id:'fc-42',domain:'automation',tag:'HTTP Codes',front:'What do HTTP status codes 200, 201, 400, 401, 403, 404, and 500 mean?',back:'200 OK · 201 Created · 400 Bad Request · 401 Unauthorized · 403 Forbidden · 404 Not Found · 500 Internal Server Error.'},
 {id:'fc-43',domain:'automation',tag:'SDN',front:'What is the difference between Northbound APIs and Southbound APIs in an SDN controller?',back:'Southbound APIs (NETCONF, RESTCONF, OpenFlow, OpFlex) program network devices; Northbound APIs (REST) let apps/scripts express intent to the controller.'},
 {id:'fc-44',domain:'automation',tag:'Config Mgmt',front:'Compare Ansible, Puppet, and Chef (agent, push/pull, language).',back:'Ansible: Agentless · Push (SSH/NETCONF) · YAML / Python. Puppet: Agent-based · Pull · Puppet DSL / Ruby. Chef: Agent-based · Pull · Ruby (cookbooks/recipes).'},
 {id:'fc-45',domain:'automation',tag:'Data Formats',front:'Compare JSON, YAML, and XML syntax for network APIs and playbooks.',back:'JSON: { "k": "v" }, [1, 2], strict double quotes, no comments. YAML: indentation, `k: v`, `- item`, `# comments`. XML: `<key>value</key>` tags.'},
 {id:'fc-46',domain:'automation',tag:'NETCONF/YANG',front:'How do YANG, NETCONF, and RESTCONF fit together?',back:'YANG defines the structured data model (schema). NETCONF (SSH TCP 830, XML) and RESTCONF (HTTPS TCP 443, JSON/XML) are the transport protocols that read/write YANG data.'},
 {id:'fc-47',domain:'automation',tag:'Fabric',front:'Define Underlay vs Overlay in Cisco SD-Access / SD-WAN / Data Center EVPN.',back:'Underlay = physical routed IP transport (OSPF/IS-IS/eBGP). Overlay = logical encapsulated virtual tunnels (VXLAN/LISP/IPSec) providing segmentation and mobility on top.'},
 {id:'fc-48',domain:'automation',tag:'Planes',front:'Distinguish the Data Plane, Control Plane, and Management Plane on a router/switch.',back:'Data Plane = forwards user packets/frames at line rate (CEF/TCAM). Control Plane = builds routing/MAC/STP tables (OSPF/BGP/ARP). Management Plane = admin access & telemetry (SSH/SNMP/Syslog/NETCONF).'},
];

export function loadFlashcardProgress():FlashcardProgress{
 try{
  const raw=JSON.parse(localStorage.getItem(CARDS_STORAGE_KEY)??'null') as Record<string,unknown>|null;
  if(!raw||typeof raw!=='object')return {};
  const valid=new Set(CCNA_FLASHCARDS.map(c=>c.id)),out:FlashcardProgress={};
  for(const [k,v] of Object.entries(raw)){
   if(!valid.has(k)||!v||typeof v!=='object')continue;
   const r=(v as {rating?:unknown;reps?:unknown});
   if((r.rating==='again'||r.rating==='good'||r.rating==='easy')&&typeof r.reps==='number'&&Number.isFinite(r.reps))
    out[k]={rating:r.rating,reps:Math.max(1,Math.floor(r.reps))};
  }
  return out;
 }catch{return {};}
}

export function saveFlashcardProgress(p:FlashcardProgress):void{
 try{localStorage.setItem(CARDS_STORAGE_KEY,JSON.stringify(p));}catch{/* private mode */}
}

export function rateFlashcard(p:FlashcardProgress,id:string,rating:FlashcardRating):FlashcardProgress{
 const prev=p[id];
 return {...p,[id]:{rating,reps:(prev?.reps??0)+1}};
}

export function flashcardStats(p:FlashcardProgress,domain?:CcnaDomainId):{total:number;reviewed:number;mastered:number;dueAgain:number}{
 const list=domain?CCNA_FLASHCARDS.filter(c=>c.domain===domain):CCNA_FLASHCARDS;
 let reviewed=0,mastered=0,dueAgain=0;
 for(const c of list){
  const st=p[c.id];if(!st)continue;
  reviewed++;
  if(st.rating==='easy'||st.rating==='good')mastered++;
  if(st.rating==='again')dueAgain++;
 }
 return {total:list.length,reviewed,mastered,dueAgain};
}

/** Order flashcards for spaced-repetition study: cards rated "again" first, then unseen cards, then "good", then "easy". */
export function pickNextFlashcards(p:FlashcardProgress,domain?:CcnaDomainId):CcnaFlashcard[]{
 const list=domain?CCNA_FLASHCARDS.filter(c=>c.domain===domain):CCNA_FLASHCARDS;
 const rank=(c:CcnaFlashcard)=>{
  const st=p[c.id];
  if(!st)return 1;
  return st.rating==='again'?0:st.rating==='good'?2:3;
 };
 return [...list].sort((a,b)=>rank(a)-rank(b));
}

/** Persistent Day-by-Day CCNA Bootcamp Journey progress (set of completed module IDs from mod-01 to mod-20). */
export type BootcampJourney=Record<string,boolean>;
const JOURNEY_STORAGE_KEY='atlas.ccna.journey.v1';

export function loadBootcampJourney():BootcampJourney{
 try{
  const raw=JSON.parse(localStorage.getItem(JOURNEY_STORAGE_KEY)??'null') as Record<string,unknown>|null;
  if(!raw||typeof raw!=='object')return {};
  const valid=new Set([...CCNA_BOOTCAMP_MODULES,...ADVANCED_BOOTCAMP_MODULES].map(m=>m.id)),out:BootcampJourney={};
  for(const [k,v] of Object.entries(raw))if(valid.has(k)&&v===true)out[k]=true;
  return out;
 }catch{return {};}
}

export function saveBootcampJourney(j:BootcampJourney):void{
 try{localStorage.setItem(JOURNEY_STORAGE_KEY,JSON.stringify(j));}catch{/* private mode */}
}

export function setBootcampDone(j:BootcampJourney,moduleId:string,done:boolean):BootcampJourney{
 const next={...j};
 if(done)next[moduleId]=true;else delete next[moduleId];
 return next;
}

export function bootcampSummary(j:BootcampJourney):{done:number;total:number;pct:number;nextId:string}{
 const total=CCNA_BOOTCAMP_MODULES.length;
 const done=CCNA_BOOTCAMP_MODULES.filter(m=>j[m.id]).length;
 const next=CCNA_BOOTCAMP_MODULES.find(m=>!j[m.id])??CCNA_BOOTCAMP_MODULES[total-1];
 return {done,total,pct:total?Math.round((done/total)*100):0,nextId:next.id};
}
