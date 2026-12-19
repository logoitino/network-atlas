/* Shared glossary for every guide surface (build guide, live guide, tutor cards, coach, procedures, exercises).
   One canonical term + one plain-English line each. `glossTerms(text)` finds the terms a text uses; `firstUse(texts)`
   returns, per text, only the terms not explained earlier in the sequence — so each piece of jargon gets a one-line
   gloss (a concept chip / hover) the first time a learner meets it, and never again in the same guide. */

export type GlossEntry={term:string;short:string;/** Concept chip / exercise to open for more. */topic?:string};
type Def=GlossEntry&{re:RegExp};

const D=(term:string,short:string,re:RegExp,topic?:string):Def=>({term,short,re,...(topic?{topic}:{})});
/** Canonical vocabulary. Order matters for overlapping matches (longer / more specific first). */
export const GLOSSARY:Def[]=[
 D('WPA3-Enterprise','Enterprise Wi-Fi security using per-user 802.1X EAP credentials verified by a RADIUS / ISE server instead of a shared password.',/\bWPA[23]-Enterprise\b/i,'security'),
 D('IS-IS','Intermediate System to Intermediate System: a scalable link-state routing protocol running directly over Layer 2 (CLNS) used in service-provider and data-center cores.',/\bIS-IS\b/,'routing'),
 D('NET','Network Entity Title: the ISO address (e.g. 49.0001.0000.0000.0001.00) identifying an IS-IS router’s area and 6-byte System ID.',/\bISO NET\b|\bNET address\b/i,'routing'),
 D('BFD','Bidirectional Forwarding Detection (RFC 5880): ultra-fast (~150 ms) heartbeat protocol that alerts OSPF, IS-IS and BGP immediately when a path fails.',/\bBFD\b/,'routing'),
 D('GLBP','Gateway Load Balancing Protocol: Cisco FHRP where one AVG hands out up to four virtual MACs so multiple routers share outbound gateway traffic.',/\bGLBP\b/,'routing'),
 D('UDLD','UniDirectional Link Detection: Layer-2 fiber probe protocol that err-disables a port if one strand of a duplex fiber breaks.',/\bUDLD\b/,'switching'),
 D('NetFlow','Flow telemetry (IPFIX / Flexible NetFlow) recording 5-tuple source/destination/port/byte summaries to reveal top talkers.',/\bNetFlow\b|\bIPFIX\b/i,'traffic'),
 D('sFlow','Hardware packet-sampling telemetry (UDP 6343) used on high-speed switches to monitor traffic flows at line rate.',/\bsFlow\b/,'traffic'),
 D('VIP','Virtual IP: the single front-end IP address on a load balancer (or FHRP pair) that clients connect to while backend servers share the work.',/\bVIPs?\b/,'services'),
 D('SNAT','Source NAT (Automap): rewrites client source IPs to the load balancer’s internal Self-IP so backend server replies return symmetrically.',/\bSNAT\b/,'services'),
 D('ISE','Cisco Identity Services Engine: enterprise AAA server running RADIUS (802.1X/MAB) for network access and TACACS+ for device administration.',/\bISE\b/,'security'),
 D('RSRP','Reference Signal Received Power: cellular 4G/5G signal strength in dBm (-80 dBm = strong, below -110 dBm = weak).',/\bRSRP\b/,'routing'),
 D('VXLAN','Virtual Extensible LAN: encapsulates Layer-2 Ethernet frames inside UDP 4789 packets (24-bit VNI, up to 16M segments) across Layer-3 spines.',/\bVXLAN\b/,'datacenter'),
 D('VNI','VXLAN Network Identifier: the 24-bit overlay segment ID (1–16,777,215) that maps to a tenant VLAN or VRF on VTEP leaves.',/\bVNIs?\b/,'datacenter'),
 D('EVPN','Ethernet VPN (MP-BGP EVPN): control plane that advertises host MAC+IP reachability across VXLAN or MPLS fabrics without flood-and-learn.',/\bEVPN\b/,'datacenter'),
 D('Longest Prefix Match','Forwarding rule #1: routers always pick the route with the longest subnet mask (/28 beats /24 beats /16) before checking AD or metric.',/\blongest[- ]prefix match\b|\bLPM\b/i,'routing'),
 D('Administrative Distance','Trustworthiness rank (lower wins, e.g. Static 1 < eBGP 20 < EIGRP 90 < OSPF 110 < IS-IS 115 < RIP 120) when two protocols offer the exact same prefix.',/\badministrative distance\b/i,'routing'),
 D('ONT','Optical network terminal: the ISP box that turns the fiber drop into Ethernet for your router.',/\bONT\b/),
 D('OLT','Optical line terminal: the ISP equipment at the other end of your fiber — not your equipment.',/\bOLT\b/),
 D('PON port','The ONT socket where the ISP\'s fiber (SC/APC, green connector) plugs in.',/\bPON\b/),
 D('GPON','Gigabit passive optical network: the fiber service many ISPs deliver to homes.',/\bGPON\b/),
 D('WAN','Wide-area network: the internet side of a router (its "Internet" port).',/\bWAN\b/,'routing'),
 D('LAN','Local-area network: the devices inside your home or office.',/\bLAN\b/),
 D('SSID','The Wi-Fi network name a device joins.',/\bSSIDs?\b/),
 D('WPA2/WPA3','Wi-Fi encryption; use WPA2/WPA3 with a long passphrase — never open Wi-Fi.',/\bWPA[23]\b/,'security'),
 D('VLAN','Virtual LAN: one switch split into separate networks (staff, voice, guest).',/\bVLANs?\b/,'vlans'),
 D('DHCP','Hands out addresses, gateway and DNS automatically when a device connects.',/\bDHCP\b/,'services'),
 D('NAT','Network address translation: lets all your devices share the router\'s one internet address.',/\b(NAT|PAT)\b/,'services'),
 D('blocked check','A verify step that must FAIL: the ping proves the firewall or guest isolation stops that traffic.',/\bVerify (it.s )?blocked\b/i,'security'),
 D('DHCP over Wi-Fi','The same DHCP lease as on a cable, requested once the laptop has joined the Wi-Fi network.',/DHCP \(over Wi-Fi\)/,'services'),
 D('SLAAC','Stateless address autoconfiguration: an IPv6 host builds its own address from the router\'s advertised /64 prefix.',/\bSLAAC\b/,'routing'),
 D('NDP','Neighbor Discovery Protocol: IPv6\'s replacement for ARP, plus router advertisements that carry the prefix.',/\bNDP\b|\bneighbor discovery\b/i,'routing'),
 D('DUID','DHCP unique identifier: how a DHCPv6 server recognises a client (IPv6\'s equivalent of the MAC in DHCP).',/\bDUID\b/,'services'),
 D('DHCPv6','DHCP for IPv6: stateful (hands out addresses) or stateless (only extras such as DNS, alongside SLAAC).',/\bDHCPv6\b/,'services'),
 D('VTP','VLAN Trunking Protocol: copies the VLAN list from a server switch to clients over trunks (highest revision wins).',/\bVTP\b/,'vlans'),
 D('DHCP snooping','Switch feature that lets DHCP offers in only on trusted ports, blocking rogue DHCP servers.',/\bDHCP snooping\b/i,'security'),
 D('DAI','Dynamic ARP Inspection: drops ARP replies that do not match the DHCP snooping bindings (stops ARP spoofing).',/\bDAI\b|\bARP inspection\b/i,'security'),
 D('CHAP','PPP authentication where each side proves it knows a shared secret by hashing a challenge — the secret never crosses the link.',/\bCHAP\b/i,'security'),
 D('PPPoE','PPP over Ethernet: broadband dial-up where the router authenticates to the ISP and gets its address on a Dialer interface.',/\bPPPoE\b/,'services'),
 D('DSCP','Differentiated Services Code Point: the 6-bit priority mark in the IP header (EF = 46 for voice).',/\bDSCP\b/,'traffic'),
 D('policer','QoS tool that drops (or re-marks) traffic above a set rate instead of queueing it.',/\bpolic(er|ing|e)\b/i,'traffic'),
 D('HSRP','Hot Standby Router Protocol: two routers share one virtual gateway address; the standby takes over if the active fails (taking it back after a repair needs preempt, off by default).',/\bHSRP\b/,'routing'),
 D('DNS','Turns names (example.com) into IP addresses.',/\bDNS\b/,'services-l7'),
 D('gateway','The router address a device sends traffic to when the destination is on another network.',/\b(default )?gateway\b/i,'routing'),
 D('PoE','Power over Ethernet: one cable carries power and data to APs, phones and cameras.',/\bPoE\b/),
 D('PDU','Power distribution unit: the rack power strip (feed A or B). In the packet tools a test packet is called a "test ping", never a PDU.',/\bPDUs?\b/,'power'),
 D('PSU','Power supply unit inside a device; two PSUs on feeds A and B give redundant power.',/\bPSUs?\b/,'power'),
 D('busbar','A 48 V power rail at the back of an Open Rack: sleds clip onto it, no power cords.',/\bbusbar\b/i,'power'),
 D('BBU','Battery backup unit: keeps a rack\'s busbar up through short power cuts.',/\bBBU\b/,'power'),
 D('ORv3','Open Rack V3: the 21-inch OCP rack with a power shelf, BBU and 48 V busbar.',/\b(ORv3|Open Rack V3)\b/,'datacenter'),
 D('rack unit (U)','Rack height unit, 44.45 mm; U1 is at the bottom.',/\bU\d+\b|\brack units?\b/,'racking'),
 D('DAC','Direct-attach copper: a cable with the plugs built in, for runs inside a rack.',/\bDACs?\b/,'optics'),
 D('optic','A pluggable transceiver (SFP/QSFP) that turns electrical signals into light.',/\b(optics?|transceivers?)\b/i,'optics'),
 D('OM4','Aqua multimode fiber, used with SR optics up to ~400 m.',/\bOM4\b/,'optics'),
 D('OS2','Yellow single-mode fiber, used with LR/FR optics over kilometers.',/\bOS2\b/,'optics'),
 D('MPO','A multi-fiber connector (12/16/24 fibers) for trunks and 400G optics.',/\bMPO\b/,'cabling'),
 D('patch panel','Passive panel where permanent cable runs end; short patch cords connect it to the switch.',/\bpatch panels?\b/i,'cabling'),
 D('TIA-606','The labeling standard: the same ID on both ends of every cable.',/\bTIA-606\b/,'cabling'),
 D('BOM','Bill of materials: the list of every part ordered for the job.',/\bBOM\b/),
 D('console','A direct serial connection to a device\'s CLI (9600 8N1) that works with no network setup.',/\bconsole\b/i,'management'),
 D('OOB','Out-of-band: a separate management network that still works when the main one is down.',/\b(OOB|out-of-band)\b/i,'management'),
 D('adopt','UniFi Network takes over a new UniFi switch or AP and pushes its settings.',/\badopt(s|ed|ion)?\b/i),
 D('trunk','A link carrying several VLANs, each frame tagged with 802.1Q.',/\btrunks?\b/i,'vlans'),
 D('access port','A switch port in exactly one VLAN, for a PC, printer or AP.',/\baccess ports?\b/i,'vlans'),
 D('SVI','Switch virtual interface: a VLAN\'s gateway address on a Layer 3 switch.',/\bSVIs?\b/,'routing'),
 D('STP','Spanning tree: blocks redundant switch links so frames cannot loop.',/\b(STP|spanning tree)\b/i,'stp'),
 D('LACP','Bundles several links into one EtherChannel (Port-channel).',/\b(LACP|EtherChannel)\b/,'etherchannel'),
 D('OSPF','A routing protocol where routers share their links and pick the shortest path.',/\bOSPF\b/,'ospf'),
 D('BGP','The routing protocol between networks — and in data-center fabrics, between switches.',/\b(e?BGP)\b/,'routing'),
 D('ECMP','Equal-cost multipath: traffic spread over several equally good paths.',/\bECMP\b/,'datacenter'),
 D('ACL','Access control list: permit/deny rules for traffic.',/\bACLs?\b/,'security'),
 D('SSH','Encrypted remote login to a device\'s CLI (Telnet is unencrypted).',/\bSSH\b/,'security'),
 D('LLDP','Link Layer Discovery Protocol: devices tell their neighbours their name and port.',/\bLLDP\b/),
 D('RoCE','RDMA over Converged Ethernet: GPU traffic that needs a lossless network (PFC + ECN).',/\bRoCE\b/,'datacenter'),
 D('NVLink','NVIDIA\'s GPU-to-GPU link inside a GB300 rack.',/\bNVLink\b/,'datacenter'),
 D('SONiC','Software for Open Networking in the Cloud — Linux Foundation open switch OS with FRRouting BGP/OSPF.',/\bSONiC\b/,'datacenter'),
 // v38: data-center spaces and facility terms (DC build guide, how-to guides)
 D('entrance room (ER)','Where carrier cables enter the building and hand off at their demarcation point.',/\bentrance room\b|\bER\b(?![-\w])/),
 D('meet-me room (MMR)','The room where carriers and customers are patched together with cross-connects.',/\bmeet-me room\b|\bMMR\b/),
 D('cross-connect','A patch between your panel and a carrier\'s panel in the meet-me room, ordered with the carrier\'s LOA.',/\bcross-connects?\b/),
 D('MDA','Main distribution area (TIA-942): the core room with spines, edge routers and the main cross-connect — the MDF in enterprise terms.',/\bMDA\b/),
 D('HDA','Horizontal distribution area: the row or zone rack that serves nearby cabinets — an IDF in enterprise terms.',/\bHDA\b/),
 D('EDA','Equipment distribution area: the server cabinets themselves.',/\bEDA\b/),
 D('MDF / IDF','Main and intermediate distribution frames: the core room and the wiring closets on each floor.',/\bMDF\b|\bIDF\b/),
 D('Tier','Uptime Institute availability class I–IV: how much redundancy power and cooling have (N, N+1, 2N).',/\bTier (?:I{1,3}|IV)\b/),
 D('N+1 / 2N','N+1 = one spare unit beyond what the load needs; 2N = two complete independent systems.',/\bN\+1\b|\b2N\b/),
 D('UPS','Uninterruptible power supply: batteries or a flywheel that carry the load until the generators start.',/\bUPS\b/),
 D('ATS / STS','Automatic / static transfer switch: moves the load between utility and generator, or between two sources.',/\bATS\b|\bSTS\b/),
 D('RPP','Remote power panel: a breaker panel in the row that feeds rack PDUs.',/\bRPPs?\b/),
 D('CRAH','Computer-room air handler: a fan coil cooled by chilled water that cools the hall air.',/\bCRAHs?\b/),
 D('CDU','Coolant distribution unit: pumps and heat exchanger for liquid-cooled racks.',/\bCDUs?\b/),
 D('containment','Doors and a roof that keep hot exhaust and cold supply air from mixing.',/\bcontainment\b/),
 D('PUE','Power usage effectiveness: total facility power ÷ IT power (1.0 is perfect).',/\bPUE\b/),
 D('dew point','The temperature at which air condenses; ASHRAE recommends −9 to 15 °C in data halls.',/\bdew point\b/),
 D('VESDA','Very early smoke detection: pipes that sample the air and detect smoke before flames.',/\bVESDA\b/),
 D('EPO','Emergency power off: one button that de-energizes the room, guarded against accidental presses.',/\bEPO\b/),
 D('TMGB / SBB','Telecom main grounding busbar and the secondary busbars per room that every rack is bonded to (TIA-607-C).',/\bTMGB\b|\bTGB\b|\bSBB\b/),
 D('IPsec','Encrypted tunnels between sites over the internet (IKE sets them up, ESP carries the data).',/\bIPsec\b/),
 D('IP SLA','A probe that pings a target every few seconds; a tracked route moves when the probe fails.',/\bIP SLA\b/),
 D('SD-WAN','Software-defined WAN: several links (two ISPs, LTE) used together, with traffic steered by live link quality.',/\bSD-WAN\b/),
 D('DMZ','A separate network for servers the internet may reach, isolated from the inside.',/\bDMZ\b/),
 D('VXLAN / EVPN','VXLAN carries layer-2 segments over a routed fabric; EVPN (BGP) tells every switch where each MAC and IP lives.',/\bVXLAN\b|\bEVPN\b/),
 // v40: day-one vocabulary (plain words first)
 D('network','Two or more devices connected so they can share information.',/\bnetwork\b(?! address)/),
 D('device','Anything that sends or receives data: a computer, phone, printer, switch or router.',/\bdevices?\b/),
 D('port','A socket on a device where a cable plugs in.',/\bports?\b/),
 D('link','A working connection between two ports; a green light means it is up.',/\blink lights?\b|\blink up\b/),
 D('IP address','A device\'s address on the network, like a street address (e.g. 192.168.1.10).',/\bIP address(es)?\b/),
 D('subnet mask','Says which addresses are local: 255.255.255.0 means "same first three numbers".',/\bsubnet mask\b|\b255\.255\.255\.0\b/),
 D('ping','A small "are you there?" message; a reply proves the path works.',/\bping\b/),
 D('switch','Connects many devices in the same network and passes data only to the port it is for.',/\bswitch(es)?\b/),
 D('router','Connects different networks and forwards traffic between them.',/\brouters?\b/),
 D('default gateway','The router address a device sends everything outside its own network to.',/\bdefault gateway\b/),
 D('routing','Forwarding traffic from one network to another.',/\brouting\b/),
];

/** Terms a text uses, in the order they first appear. */
export function glossTerms(text:string):GlossEntry[]{
 const hits=GLOSSARY.map(d=>({d,i:text.search(d.re)})).filter(x=>x.i>=0).sort((a,b)=>a.i-b.i);
 return hits.map(({d})=>({term:d.term,short:d.short,...(d.topic?{topic:d.topic}:{})}));
}
/** Per text in a sequence (e.g. guide steps in order), the glosses for terms not explained earlier. */
export function firstUse(texts:string[]):GlossEntry[][]{
 const seen=new Set<string>();
 return texts.map(t=>glossTerms(t).filter(g=>{if(seen.has(g.term))return false;seen.add(g.term);return true;}));
}
export const glossFor=(term:string)=>GLOSSARY.find(d=>d.term.toLowerCase()===term.toLowerCase()||d.re.test(term));
/** Glosses for build-guide steps (title + why + click lines), first use only — feed them to the step's concept chips. */
export const guideGlosses=(steps:{title:string;why:string;ui?:string[]}[])=>firstUse(steps.map(s=>[s.title,s.why,...(s.ui??[])].join(' ')));
