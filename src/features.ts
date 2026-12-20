/* The single feature registry: what Network Atlas simulates, partly simulates or does not simulate.
   The design report's coverage table, the PortSettings disclaimer, the CLI "Not simulated in Network Atlas" message and the
   Packet Tracer import report all read this list, so they never contradict each other or the engine. Keep it in step with
   src/net (topology, engine, traffic, limits, phys, vpn, ha) and the CLI grammars. */
export type SimStatus='simulated'|'partial'|'not-simulated';
export type Feature={id:string;area:string;feature:string;status:SimStatus;detail:string;
 /** Config lines (any vendor) that belong to this feature — used to explain refused lines ("Not simulated in Network Atlas: …"). */
 cli?:RegExp[];
 /** Packet Tracer can represent / simulate this feature (drives the export "dropped" list and the import report). */
 pt?:boolean};

export const FEATURES:Feature[]=[
 // ---- physical / facilities
 {id:'phys',area:'Physical',feature:'Link state, cable/optic compatibility, reach and loss budgets, speed per optic',status:'simulated',detail:'A link comes up only with a compatible cable and matching optics within reach; the port runs at the optic/cable speed.',pt:true},
 {id:'poe',area:'Physical',feature:'PoE budgets and powered-device classes',status:'simulated',detail:'Per-port class/watts from model data; switch budget, cable voltage drop and power-cycling.'},
 {id:'power',area:'Facilities',feature:'Rack power (A/B feeds, PSUs, PDUs), thermal headroom and DCIM',status:'simulated',detail:'Typical/maximum draw from datasheets or illustrative estimates.'},
 {id:'serial',area:'Physical',feature:'Serial WAN links (HDLC / PPP with PAP/CHAP, DCE clocking)',status:'simulated',detail:'C8300 with a NIM-2T module and a V.35 cable: the DCE end needs `clock rate`; encapsulation and PPP authentication must match.',pt:true},
 // ---- switching
 {id:'frame-relay',area:'Physical',feature:'Frame Relay',status:'not-simulated',detail:'Use point-to-point serial (HDLC/PPP) or Ethernet WAN hand-offs.',cli:[/^\s*encapsulation frame-relay/i,/^\s*frame-relay\b/i],pt:true},
 {id:'pppoe',area:'Routing',feature:'PPPoE client (dialer interfaces)',status:'simulated',detail:'',pt:true},
 {id:'l2',area:'Switching',feature:'VLANs, 802.1Q trunks, STP/RSTP (root, blocking), LACP EtherChannel',status:'simulated',detail:'Frames follow trunks/access ports; loops are blocked by STP; bundles need matching LACP.',pt:true},
 {id:'vtp',area:'Switching',feature:'VTP, MST and SPAN',status:'simulated',detail:'VTP server/client/transparent with revision numbers; MST instances; SPAN mirror sessions.',pt:true},
 {id:'dtp',area:'Switching',feature:'DTP trunk negotiation (dynamic auto/desirable)',status:'simulated',detail:'Dynamic modes negotiate a trunk or stay access like IOS.',pt:true},
 {id:'mlag',area:'Switching',feature:'MLAG / vPC / StackWise Virtual / Virtual Chassis',status:'simulated',detail:'Peer links, domain IDs and reload rules are modelled; forwarding follows the active members.'},
 {id:'vxlan',area:'Switching',feature:'VXLAN / EVPN overlays',status:'simulated',detail:'VNI-to-VLAN mapping and EVPN routes on IOS-XE / EOS / NX-OS fabrics.'},
 {id:'dot1x',area:'Security',feature:'802.1X / MAB port authentication with RADIUS',status:'simulated',detail:'v45: supplicant ↔ switch ↔ RADIUS (shared secret, users, MAB list); guest / fail / critical VLANs; show authentication sessions.',cli:[/^\s*dot1x\b/i,/^\s*authentication port-control/i],pt:true},
 {id:'dhcp-snooping',area:'Security',feature:'DHCP snooping / DAI / IP Source Guard',status:'simulated',detail:'Trusted ports, binding table, rogue-server drops and ARP/IP validation.',pt:true},
 // ---- routing
 {id:'l3',area:'Routing',feature:'Static routes, OSPFv2, eBGP/iBGP, ECMP, inter-VLAN routing (SVIs, router-on-a-stick)',status:'simulated',detail:'Routing tables are computed from the configuration; equal-cost paths are load-shared.',pt:true},
 {id:'fhrp',area:'Routing',feature:'First-hop redundancy (HSRP / VRRP / GLBP / VARP)',status:'simulated',detail:'The highest-priority live router owns the virtual gateway address (with GLBP AVG virtual MAC 0007.b400.XX01); failover follows interface/object tracking.',pt:true},
 {id:'isis',area:'Routing',feature:'Integrated IS-IS (Level-1 / Level-2, ISO NET, wide metrics)',status:'simulated',detail:'ISO 10589 CLNS IIH adjacencies, Level-1 intra-area and Level-2 backbone SPF, L1→L2 leaking and ATT default route across IOS, IOS-XR, NX-OS, EOS, Junos, SONiC and RouterOS.'},
 {id:'bfd',area:'Routing',feature:'Bidirectional Forwarding Detection (BFD)',status:'simulated',detail:'Sub-second liveliness timers bound to OSPF, IS-IS and BGP cut silent-fault convergence to ~150 ms.'},
 {id:'udld',area:'Switching',feature:'UniDirectional Link Detection (UDLD)',status:'simulated',detail:'Normal and aggressive modes detect one-way fiber faults and err-disable the port before a bridging loop forms.'},
 {id:'eigrp',area:'Routing',feature:'EIGRP (classic and named mode)',status:'simulated',detail:'DUAL steady state: composite metric, successors and feasible successors, variance.',pt:true},
 {id:'rip',area:'Routing',feature:'RIP v1/v2',status:'simulated',detail:'Hop count, timers, split horizon, auto-summary.',pt:true},
 {id:'ospfv3',area:'Routing',feature:'IPv6 (addressing, SLAAC, DHCPv6, OSPFv3, RIPng, EIGRPv6, IPv6 ACLs)',status:'simulated',detail:'',pt:true},
 {id:'redist',area:'Routing',feature:'Route redistribution between protocols',status:'simulated',detail:'Routes move between static, connected, RIP, EIGRP, OSPF and BGP with seed metrics.',pt:true},
 {id:'mcast',area:'Routing',feature:'Multicast routing (PIM-SM, RP, IGMPv2, IGMP snooping)',status:'simulated',detail:'v45: (*,G)/(S,G) trees toward a static RP, IGMP joins (iperf on hosts), snooping limits flooding; show ip mroute.',cli:[/^ip multicast-routing\b/i,/^\s*ip pim\b/i,/^\s*ip igmp\b/i]},
 // ---- security
 {id:'nat',area:'Security',feature:'NAT/PAT (static, dynamic pools, port forwards)',status:'simulated',detail:'',pt:true},
 {id:'acl',area:'Security',feature:'ACLs and zone firewall policy (stateful)',status:'simulated',detail:'Interface ACLs and compiled zone policies decide every packet; hit counters and implicit deny.',pt:true},
 {id:'fwha',area:'Security',feature:'Firewall high availability (active/passive, session pickup)',status:'simulated',detail:'FortiOS FGCP, PAN-OS HA and UniFi Shadow Mode: only the active member forwards; sessions survive failover with pickup.'},
 {id:'vpn',area:'Security',feature:'VPN (IPsec VTI / policy-based, WireGuard, GRE)',status:'simulated',detail:'IKE/ESP proposals, PSK, selectors and MTU/MSS decide whether the tunnel comes up.',pt:true},
 {id:'ips',area:'Security',feature:'IPS / IDS',status:'partial',detail:'Signature matching per flow on FortiOS, PAN-OS and UniFi; IOS `ip ips` is not modelled.',cli:[/^ip ips\b/i,/^\s*ip ips\b/i],pt:true},
 {id:'aaa',area:'Security',feature:'AAA with RADIUS / TACACS+',status:'simulated',detail:'Login through a RADIUS/TACACS+ server with local fallback.',pt:true},
 // ---- services
 {id:'svc',area:'Services',feature:'DHCP (pools, relay), DNS, NTP, syslog, SNMP, SSH/Telnet, HTTP(S)',status:'simulated',detail:'DHCP leases, DNS answers and HTTP sessions are simulated; SNMP/syslog are reachability and counters, not full protocol exchanges.',pt:true},
 {id:'email',area:'Services',feature:'E-mail (SMTP/POP3) servers and clients',status:'simulated',detail:'',pt:true},
 {id:'ftp',area:'Services',feature:'FTP / TFTP file transfer',status:'simulated',detail:'IOS `copy`, server accounts and host FTP/TFTP clients.',pt:true},
 // ---- wireless
 {id:'wifi',area:'Wireless',feature:'Wi-Fi association, SSID → VLAN, WPA2/WPA3-PSK',status:'simulated',detail:'Clients join an AP broadcasting the SSID with the right passphrase and land in its VLAN.',pt:true},
 {id:'rf',area:'Wireless',feature:'Wi-Fi RF (RSSI through walls, interference, DFS) and roaming (802.11r/k/v)',status:'simulated',detail:'Signal from distance and walls, co-channel airtime and roaming times; not a full RF survey — confirm coverage on site.'},
 {id:'wpa-ent',area:'Wireless',feature:'WPA2/WPA3-Enterprise (802.1X EAP via RADIUS / Cisco ISE)',status:'simulated',detail:'Wireless clients authenticate with EAP credentials against a reachable RADIUS / ISE server, with optional dynamic VLAN assignment.',pt:true},
 {id:'lb',area:'Services',feature:'L4/L7 Load Balancing / ADC (VIPs, pools, active health monitors, SNAT)',status:'simulated',detail:'Round-robin, least-session, weighted and source-IP persistence across health-monitored backend server pools (F5 BIG-IP tmsh & FortiOS VIP).'},
 {id:'netflow',area:'Services',feature:'Flexible NetFlow / IPFIX & sFlow telemetry',status:'simulated',detail:'Flow records, exporters, interface monitors and sFlow agent sampling configuration and inspection.'},
 // ---- performance
 {id:'nbar',area:'Performance',feature:'NBAR application recognition',status:'partial',detail:'Common protocols by port; deep application signatures are not modelled.',cli:[/^\s*match protocol\b/i,/^\s*ip nbar\b/i]},
 {id:'traffic',area:'Performance',feature:'Throughput and link utilisation',status:'partial',detail:'Flow-level estimates over the computed paths; no packet-level TCP dynamics.'},
 {id:'qos',area:'Performance',feature:'QoS (MQC class/policy maps, DSCP marking, queueing, policing)',status:'simulated',detail:'MQC classification by ACL/DSCP, marking, policing and queueing; NBAR application recognition is partial.',pt:true},
];

const byId=new Map(FEATURES.map(f=>[f.id,f]));
export const feature=(id:string)=>byId.get(id);
const word=(s:SimStatus)=>s==='simulated'?'simulated':s==='partial'?'partly simulated':'not simulated';
/** Plain-English limitation lines (partial + not simulated) for reports. */
export function limitationLines():string[]{return FEATURES.filter(f=>f.status!=='simulated').map(f=>`${f.feature}: ${word(f.status)}${f.detail?` — ${f.detail}`:''}`);}
/** Plain-English list of what the simulator models. */
export function simulatedLines():string[]{return FEATURES.filter(f=>f.status==='simulated').map(f=>f.feature);}
/** One-line status of a feature ("VLANs, …: simulated in Network Atlas."). */
export function statusLine(id:string):string{const f=byId.get(id);return f?`${f.feature}: ${word(f.status)} in Network Atlas.`:'';}
/** The registry feature a config line belongs to, when that feature is not (fully) simulated. */
export function unsimulatedFeatureFor(line:string):Feature|undefined{const t=line.replace(/\s+$/,'');return FEATURES.find(f=>f.status!=='simulated'&&f.cli?.some(re=>re.test(t)));}
/** The CLI's explanation for a refused or no-op line: "% Not simulated in Network Atlas: EIGRP — Use OSPF …" (undefined = not a known feature). */
export function notSimulatedMessage(line:string):string|undefined{const f=unsimulatedFeatureFor(line);return f?`% Not simulated in Network Atlas: ${f.feature}${f.detail?` — ${f.detail}`:''}`:undefined;}
/** Coverage rows for the export report table. */
export function coverageRows():{area:string;feature:string;status:string;detail:string}[]{return FEATURES.map(f=>({area:f.area,feature:f.feature,status:word(f.status),detail:f.detail}));}
