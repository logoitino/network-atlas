/* Memory Arcade — pure TypeScript data & game engines for fun, high-retention networking mastery:
   1. MNEMONIC_CARDS (16 visual memory hooks across 6 domains, each linked to a real hands-on Guided Exercise)
   2. MATCH_PAIRS & dealMatchBoard (deterministic PRNG 6-pair memory/speed-match game across 5 decks)
   3. SEQUENCE_PUZZLES & scrambleSequence (step-ordering puzzles for OSI, OSPF states, BGP best-path, AD, DHCP DORA, STP)
   4. ROSETTA_ROUNDS (multi-vendor CLI translation reflex across Cisco IOS, Arista EOS, Juniper Junos, SONiC, IOS-XR, PAN-OS, FortiOS, RouterOS, F5 TMOS) */

export type MnemonicCategory='Layers & Addressing'|'Routing & AD'|'Switching & FHRP'|'Ports & Numbers'|'Optics, PoE & Wi-Fi'|'VPN, Security & Overlay';

export type MnemonicCard={
 id:string;
 category:MnemonicCategory;
 title:string;
 hook:string;
 hookSub:string;
 rows:readonly [string,string][];
 trap:string;
 check:{q:string;choices:readonly string[];answer:number;why:string};
 exerciseId:string;
 exerciseLabel:string;
};

const RAW_MNEMONIC_CARDS:readonly MnemonicCard[]=[
 {
  id:'osi-7-layers',
  category:'Layers & Addressing',
  title:'OSI 7 Layers & PDU Names',
  hook:'Please Do Not Throw Sausage Pizza Away',
  hookSub:'L1 Physical → L2 Data Link → L3 Network → L4 Transport → L5 Session → L6 Presentation → L7 Application',
  rows:[
   ['L7–L5 Upper','Data (HTTP, DNS, TLS, SSH)'],
   ['L4 Transport','Segment (TCP) / Datagram (UDP) — Ports'],
   ['L3 Network','Packet — Logical IP & Routers'],
   ['L2 Data Link','Frame — MAC, 802.1Q VLAN & Switches'],
   ['L1 Physical','Bits / Symbols — Cables, Optics & RF'],
  ],
  trap:'Routers strip and rewrite Layer-2 Ethernet MAC headers at every hop while keeping Layer-3 source/destination IPs intact (unless NAT is configured).',
  check:{
   q:'At which OSI layer do 802.1Q VLAN tags and MAC address tables operate, and what is the PDU called?',
   choices:['Layer 2 (Data Link) — Frame','Layer 3 (Network) — Packet','Layer 4 (Transport) — Segment','Layer 1 (Physical) — Bits'],
   answer:0,
   why:'Switches inspect Ethernet frames at Layer 2 using 48-bit MAC addresses and 4-byte 802.1Q VLAN tags.',
  },
  exerciseId:'seven-layers',
  exerciseLabel:'Follow a packet through all 7 layers',
 },
 {
  id:'subnet-finger-math',
  category:'Layers & Addressing',
  title:'Subnetting Powers-of-2 Cheat Bar',
  hook:'Halve the block for every +1 prefix bit (/24 → /32)',
  hookSub:'256 → 128 → 64 → 32 → 16 → 8 → 4 → 2 → 1  |  Mask octet: 128 · 192 · 224 · 240 · 248 · 252 · 254 · 255',
  rows:[
   ['/24 (.0)','256 total · 254 usable hosts'],
   ['/26 (.192)','64 total · 62 usable hosts (4 blocks)'],
   ['/28 (.240)','16 total · 14 usable hosts'],
   ['/30 (.252)','4 total · 2 usable P2P router hosts'],
   ['/31 & /32','/31 = 2 P2P (RFC 3021) · /32 = 1 Loopback'],
  ],
  trap:'Subtract 2 for network + broadcast on /24–/30, never on /31 point-to-point links (RFC 3021) or /32 host routes.',
  check:{
   q:'How many usable host IPv4 addresses are in a /28 subnet (255.255.255.240)?',
   choices:['14 usable hosts','16 usable hosts','30 usable hosts','6 usable hosts'],
   answer:0,
   why:'2^(32-28) = 16 total addresses; minus network and broadcast = 14 usable host addresses.',
  },
  exerciseId:'router-on-a-stick',
  exerciseLabel:'Router-on-a-stick inter-VLAN routing',
 },
 {
  id:'ipv6-prefixes',
  category:'Layers & Addressing',
  title:'IPv6 Address Types by First Hex Digits',
  hook:'2000=Global · FC/FD=Unique Local · FE80=Link-Local · FF00=Multicast',
  hookSub:'IPv6 has NO broadcast — multicast FF02:: replaces ARP with Neighbor Discovery (NS/NA)',
  rows:[
   ['2000::/3','Global Unicast (routable internet)'],
   ['fc00::/7 (fd..)','Unique Local (IPv6 private space)'],
   ['fe80::/10','Link-Local (every IPv6 interface, non-routable)'],
   ['ff02::1 / ::2','All-Nodes (::1) · All-Routers (::2)'],
   ['ff02::5 / ::a','OSPFv3 routers (::5) · EIGRPv6 (::a)'],
  ],
  trap:'OSPFv3 and EIGRP for IPv6 form neighbor adjacencies using the interface fe80:: link-local address as next-hop, even when global unicast addresses are present.',
  check:{
   q:'Which IPv6 prefix is automatically required on every active IPv6 interface and used as the next-hop by OSPFv3?',
   choices:['fe80::/10 (Link-Local)','2000::/3 (Global Unicast)','fd00::/8 (Unique Local)','ff02::5 (OSPFv3 Multicast)'],
   answer:0,
   why:'Link-local fe80::/10 addresses stay on the local link and serve as next-hop addresses for IPv6 IGPs and Router Advertisements.',
  },
  exerciseId:'ipv6-ospfv3-dualstack',
  exerciseLabel:'Dual-stack IPv6 & multi-area OSPFv3',
 },
 {
  id:'admin-distance-ladder',
  category:'Routing & AD',
  title:'Administrative Distance Ladder (Lower = More Trusted)',
  hook:'0 Connected · 1 Static · 20 eBGP · 90 EIGRP · 110 OSPF · 115 IS-IS · 120 RIP · 200 iBGP',
  hookSub:'Longest Prefix Match (/28 beats /24) ALWAYS runs BEFORE Administrative Distance!',
  rows:[
   ['0 / 1 / 5','Connected (0) · Static (1) · EIGRP Summary (5)'],
   ['20 vs 200','External BGP (20) beats IGPs · Internal BGP (200)'],
   ['90 vs 170','Internal EIGRP (90) · External EIGRP (170)'],
   ['110 / 115 / 120','OSPF (110) · IS-IS (115) · RIP (120)'],
   ['Junos note','Junos Preference: Direct 0, Static 5, OSPF 10, IS-IS L1 15 / L2 18, BGP 170'],
  ],
  trap:'AD only breaks ties between IDENTICAL prefix lengths (e.g., two 10.1.0.0/16 routes). A /25 learned via RIP (AD 120) always beats a /24 static route (AD 1) during packet forwarding!',
  check:{
   q:'A Cisco router learns 10.20.0.0/16 via EIGRP (internal), OSPF, and IS-IS. Which route enters the RIB?',
   choices:['Internal EIGRP (AD 90)','OSPF (AD 110)','IS-IS (AD 115)','All three via ECMP'],
   answer:0,
   why:'For identical prefix lengths (/16), Cisco IOS compares Administrative Distance first: EIGRP internal (90) < OSPF (110) < IS-IS (115).',
  },
  exerciseId:'dual-isp-campus',
  exerciseLabel:'Dual-ISP campus & backup default',
 },
 {
  id:'ospf-7-states',
  category:'Routing & AD',
  title:'OSPF 7 Neighbor States & Stuck Clues',
  hook:'Down → Init → 2-Way → ExStart → Exchange → Loading → Full',
  hookSub:'“Dogs In 2-Way Elevators Exchange Large Files”',
  rows:[
   ['Down / Init','No Hello seen / 1-way Hello (check ACL or multicast)'],
   ['2-Way','Bi-directional! DR/BDR elected (DROther pairs stay 2-Way — normal!)'],
   ['ExStart','Master/Slave & DBD seq negotiation (Stuck here = MTU mismatch!)'],
   ['Exchange / Loading','DBD summaries swapped → LSR / LSU / LSAck'],
   ['Full','Identical LSDBs — SPF runs Dijkstra'],
  ],
  trap:'Two DROther routers on a broadcast Ethernet segment staying in 2-Way/DROTHER is 100% normal; stuck in ExStart/Exchange almost always means mismatched interface IP MTU.',
  check:{
   q:'An OSPF adjacency is stuck cycling in ExStart. What is the classic root cause?',
   choices:['Mismatched interface IP MTU between neighbors','Normal behavior between two DROthers','Mismatched OSPF Process ID','Different Router-ID octets'],
   answer:0,
   why:'OSPF checks interface MTU inside DBD packets during ExStart; OSPF Process ID is locally significant only.',
  },
  exerciseId:'ospf-single-area',
  exerciseLabel:'OSPF single area',
 },
 {
  id:'bgp-best-path',
  category:'Routing & AD',
  title:'BGP Best-Path Tie-Breaker Order',
  hook:'We Love Oranges AS Oranges Mean Pure Refreshment',
  hookSub:'Weight (high) → LOCAL_PREF (high) → Local Orig → AS_PATH (short) → Origin (i<e<?) → MED (low) → eBGP>iBGP → IGP metric',
  rows:[
   ['1. Weight','Cisco-local only, highest wins (default 32768 local, 0 learned)'],
   ['2. LOCAL_PREF','Shared across entire iBGP AS, highest wins (default 100) — outbound exit choice'],
   ['3. Locally Originated','Prefer routes originated locally (`network` / `aggregate`)'],
   ['4. AS_PATH','Shortest AS hop count wins — inbound traffic engineering via prepend'],
   ['5–7. Origin / MED / eBGP','IGP (i) < ? · Lowest MED · eBGP (AD 20) preferred over iBGP (AD 200)'],
  ],
  trap:'BGP skips ANY path whose NEXT_HOP is unreachable in the IGP/RIB! Always check `next-hop-self` on iBGP edge routers before debugging attributes.',
  check:{
   q:'Which standard BGP attribute is propagated across your entire AS to make all internal routers prefer ISP-A for outbound traffic?',
   choices:['Higher LOCAL_PREF (e.g., 200 vs default 100)','Lower MED','Shorter AS_PATH prepend outbound','Higher Cisco Weight on one access switch'],
   answer:0,
   why:'LOCAL_PREF is a well-known discretionary attribute carried in iBGP updates AS-wide; higher values win.',
  },
  exerciseId:'bgp-te-rr',
  exerciseLabel:'BGP traffic engineering & route reflector',
 },
 {
  id:'eigrp-feasibility',
  category:'Routing & AD',
  title:'EIGRP Successor, Feasible Distance & Variance',
  hook:'RD < FD  (Reported Distance strictly less than current Feasible Distance)',
  hookSub:'Guarantees a 100% loop-free backup path (Feasible Successor) in milliseconds without DUAL queries',
  rows:[
   ['Successor','Primary lowest-metric route installed in RIB/FIB'],
   ['Feasible Distance (FD)','Your total metric to the destination via the Successor'],
   ['Reported Distance (RD)','Neighbor’s own advertised metric to the destination'],
   ['Feasibility Condition','Neighbor RD < your FD → valid Feasible Successor!'],
   ['variance N','Installs Feasible Successors with metric ≤ N × FD (unequal-cost load sharing)'],
  ],
  trap:'`variance` NEVER installs a path that fails `RD < FD` — a route must qualify as a Feasible Successor first before unequal-cost load balancing can use it.',
  check:{
   q:'Your router’s Feasible Distance (FD) to 10.9.9.0/24 is 3000. Neighbor B reports RD = 2500 (total metric 4500). Can Neighbor B be used with `variance 2`?',
   choices:['Yes — RD (2500) < FD (3000) and 4500 ≤ 2 × 3000','No — total metric 4500 exceeds FD 3000','No — variance only works for equal metrics','Only if auto-summary is enabled'],
   answer:0,
   why:'Because RD (2500) is strictly less than FD (3000), B is a loop-free Feasible Successor, and 4500 ≤ 6000 (`2 × FD`).',
  },
  exerciseId:'eigrp-summary-variance',
  exerciseLabel:'EIGRP summarization & passive interfaces',
 },
 {
  id:'stp-lowest-wins',
  category:'Switching & FHRP',
  title:'Spanning Tree (STP / RSTP / MST) — “Lowest Always Wins!”',
  hook:'1. Root Bridge · 2. Root Port · 3. Designated Port · 4. Alternate (Blocked)',
  hookSub:'Bridge Priority = multiples of 4096 (default 32768; primary root = 24576 or 4096)',
  rows:[
   ['Root Bridge','Lowest Bridge ID (Priority + VLAN ID + MAC) — all its ports are Designated (Forwarding)'],
   ['Root Port (RP)','One per non-root switch: lowest cumulative Root Path Cost toward Root'],
   ['Tie-breakers','1) Lowest Path Cost → 2) Lowest Upstream Bridge ID → 3) Lowest Upstream Port ID'],
   ['802.1w RSTP','Discarding → Learning → Forwarding (PortFast edge jumps straight to Forwarding)'],
   ['802.1s MST','Maps multiple VLANs to compact MST instances (e.g., MSTI 1 = VLAN 10,20; MSTI 2 = 30,40)'],
  ],
  trap:'In STP/RSTP/MST, LOWER priority and LOWER cost win (opposite of HSRP/VRRP/OSPF DR priority where HIGHER wins!).',
  check:{
   q:'In Spanning Tree vs HSRP/VRRP, which priority direction wins the active/root role?',
   choices:['STP: lowest priority wins · HSRP/VRRP: highest priority wins','Both: highest priority wins','Both: lowest priority wins','STP: highest priority wins · HSRP/VRRP: lowest wins'],
   answer:0,
   why:'STP elects the lowest Bridge ID (e.g., 4096 beats 32768), whereas HSRP/VRRP/GLBP elect the highest priority (e.g., 110 beats 100).',
  },
  exerciseId:'mst-vlan-loadbalance',
  exerciseLabel:'802.1s MSTP per-instance VLAN load balancing',
 },
 {
  id:'fhrp-macs',
  category:'Switching & FHRP',
  title:'FHRP Virtual MACs & Protocols (HSRP · VRRP · GLBP)',
  hook:'0c07.ac = HSRPv1 · 0c9f.f = HSRPv2 · 5e00.01 = VRRP · b400 = GLBP',
  hookSub:'Higher priority wins (default 100); VRRP preempts by default, HSRP & GLBP require `preempt`!',
  rows:[
   ['HSRPv1 (Cisco)','0000.0c07.acXX · UDP 1985 · 224.0.0.2'],
   ['HSRPv2 (Cisco)','0000.0c9f.fXXX · UDP 1985 · 224.0.0.102'],
   ['VRRP (RFC 5798)','0000.5e00.01XX · IP Proto 112 · 224.0.0.18 (Preempt ON by default)'],
   ['GLBP (Cisco)','0007.b400.XXYY · UDP 3222 · Active AVG hands out up to 4 AVF MACs'],
  ],
  trap:'Configuring `standby 10 priority 120` on HSRP will NOT take back the Active role after a reload unless `standby 10 preempt` is also configured!',
  check:{
   q:'Which FHRP protocol is vendor-neutral (IETF standard), uses IP protocol 112 to 224.0.0.18, and enables preemption by default?',
   choices:['VRRP (0000.5e00.01XX)','HSRPv1 (0000.0c07.acXX)','HSRPv2 (0000.0c9f.fXXX)','GLBP (0007.b400.XXYY)'],
   answer:0,
   why:'VRRP is the open IETF first-hop redundancy protocol using virtual MAC 0000.5e00.01XX and IP protocol 112.',
  },
  exerciseId:'hsrp-tracking',
  exerciseLabel:'HSRP with uplink tracking',
 },
 {
  id:'lacp-modes',
  category:'Switching & FHRP',
  title:'EtherChannel / LAG Modes (LACP 802.3ad vs PAgP vs Static)',
  hook:'Active + Active = UP · Active + Passive = UP · Passive + Passive = DOWN!',
  hookSub:'At least ONE side must initiate LACP (`active`) or PAgP (`desirable`); never mix `on` with LACP!',
  rows:[
   ['LACP (802.3ad/1AX)','`active` + `active` or `active` + `passive` (multi-vendor standard)'],
   ['PAgP (Cisco only)','`desirable` + `desirable` or `desirable` + `auto`'],
   ['Static (`mode on`)','`on` + `on` only (no negotiation packets — loop risk if miswired!)'],
   ['Bundle consistency','Speed, duplex, access/trunk mode, native VLAN & allowed VLANs MUST match'],
  ],
  trap:'Setting one switch to `mode on` and the neighbor to `mode active` causes a silent blackhole/loop because `mode on` ignores LACP PDUs while the `active` peer suspends its unacknowledged ports!',
  check:{
   q:'Switch A has `channel-group 1 mode passive` and Switch B has `channel-group 1 mode passive`. Does the LACP bundle form?',
   choices:['No — both sides wait passively; at least one side must be `active`','Yes — LACP passive negotiates with passive','Yes — it falls back to static `on`','Only on 10G fiber ports'],
   answer:0,
   why:'`passive` listens for LACPDU frames without initiating; at least one peer must be `active`.',
  },
  exerciseId:'etherchannel-lacp',
  exerciseLabel:'EtherChannel with LACP',
 },
 {
  id:'ports-and-ip-protos',
  category:'Ports & Numbers',
  title:'Essential TCP/UDP Ports & IP Protocol Numbers',
  hook:'47=GRE · 50=ESP · 88=EIGRP · 89=OSPF · 112=VRRP · UDP 500/4500=IKE · UDP 4789=VXLAN',
  hookSub:'Know whether an ACL needs `ip`, `tcp`, `udp`, `gre`, `esp`, or `ospf`!',
  rows:[
   ['Core Infra','SSH TCP 22 · DNS UDP/TCP 53 · DHCP UDP 67/68 · TFTP UDP 69 · NTP UDP 123'],
   ['Ops & AAA','SNMP UDP 161/162 · Syslog UDP 514 · RADIUS UDP 1812/1813 · TACACS+ TCP 49'],
   ['Routing','BGP TCP 179 · RIP UDP 520 · EIGRP IP 88 · OSPF IP 89 · VRRP IP 112'],
   ['Overlay & Fast Fail','GRE IP 47 · IPsec ESP IP 50 · IKE UDP 500/4500 · BFD UDP 3784 · VXLAN UDP 4789'],
  ],
  trap:'Blocking UDP 500/4500 or IP protocol 50 (ESP) on a perimeter ACL breaks IPsec tunnels even when `ping` works; blocking TCP 179 breaks BGP.',
  check:{
   q:'Which transport/protocol pair carries VXLAN encapsulated data frames vs BGP control-plane peering?',
   choices:['VXLAN = UDP 4789 · BGP = TCP 179','VXLAN = IP 47 · BGP = UDP 179','VXLAN = TCP 4789 · BGP = IP 89','VXLAN = UDP 500 · BGP = TCP 49'],
   answer:0,
   why:'VXLAN encapsulates L2 frames in outer UDP port 4789; BGP peers over reliable TCP port 179.',
  },
  exerciseId:'acl-extended',
  exerciseLabel:'Extended ACL: block SSH, allow web',
 },
 {
  id:'multicast-addresses',
  category:'Ports & Numbers',
  title:'Link-Local Control-Plane Multicast IPv4 Addresses',
  hook:'.5/.6 = OSPF · .9 = RIPv2 · .10 = EIGRP · .18 = VRRP · .102 = HSRPv2/GLBP',
  hookSub:'All live in link-local 224.0.0.0/24 (never forwarded by routers; OSPF/HSRP TTL=1, VRRP TTL=255)',
  rows:[
   ['224.0.0.5 & .6','OSPF AllSPFRouters (.5) & AllDRouters (.6)'],
   ['224.0.0.9','RIPv2 routers (UDP 520)'],
   ['224.0.0.10','EIGRP routers (IP protocol 88)'],
   ['224.0.0.18','VRRP routers (IP protocol 112)'],
   ['224.0.0.102','HSRPv2 & GLBP (UDP 1985 / 3222)'],
  ],
  trap:'Plain IPsec tunnels do not carry multicast (224.0.0.5/.10); wrapping a GRE tunnel (`IP 47`) inside IPsec lets OSPF/EIGRP multicast hellos cross an encrypted WAN!',
  check:{
   q:'Which multicast address do OSPF DROther routers send LSU updates to so the DR and BDR receive them?',
   choices:['224.0.0.6 (AllDRouters)','224.0.0.5 (AllSPFRouters)','224.0.0.10','224.0.0.18'],
   answer:0,
   why:'DROthers send updates to 224.0.0.6 (DR/BDR), and the DR floods to 224.0.0.5 (all OSPF routers on the link).',
  },
  exerciseId:'gre-over-ipsec-ospf',
  exerciseLabel:'GRE tunnel & GRE-over-IPsec with OSPF',
 },
 {
  id:'optics-wavelengths',
  category:'Optics, PoE & Wi-Fi',
  title:'Fiber Optics Wavelengths & Reach (850 · 1310 · 1550 nm)',
  hook:'850 nm = Short Multimode (SR) · 1310 nm = Long Single-Mode (LR/DR) · 1550 nm = Extended/DWDM (ER/ZR)',
  hookSub:'Aqua/Violet jacket = OM3/OM4 Multimode · Yellow jacket = OS2 Single-Mode!',
  rows:[
   ['850 nm (SR)','OM3/OM4 Multimode · 100–400 m · VCSEL laser'],
   ['1310 nm (LR / DR / FR)','OS2 Single-Mode · 500 m (DR) to 10 km (LR)'],
   ['1550 nm (ER / ZR)','OS2 Single-Mode · 40 km (ER) to 80+ km (ZR / DWDM C-band)'],
   ['DAC / AOC','Twinax passive DAC (≤2–7 m by rate, in-rack) · Active Optical Cable AOC (≤30–100 m inter-rack)'],
  ],
  trap:'Plugging a 10GBASE-SR (850 nm MMF) transceiver into one end and a 10GBASE-LR (1310 nm SMF) into the far end will NEVER link up — wavelengths and fiber core sizes mismatch!',
  check:{
   q:'You need a 2 km inter-building link over yellow OS2 single-mode fiber. Which transceiver wavelength/type fits?',
   choices:['1310 nm (LR / FR single-mode)','850 nm (SR multimode)','Twinax passive DAC','OM4 850 nm breakout'],
   answer:0,
   why:'1310 nm LR/FR optics run over 9/125 µm OS2 single-mode fiber up to 2–10 km.',
  },
  exerciseId:'optics-101',
  exerciseLabel:'Optics 101: SR, LR or DAC?',
 },
 {
  id:'ieee-802-poe',
  category:'Optics, PoE & Wi-Fi',
  title:'IEEE 802 Standards & PoE Power Classes',
  hook:'af = 15.4W · at = 30W (PoE+) · bt = 60W / 90W (UPoE / PoE++)',
  hookSub:'LLDP-MED negotiates exact wattage & voice VLAN with phones and Wi-Fi 6/7 APs',
  rows:[
   ['802.3af (PoE)','15.4 W at switch port (12.95 W at PD) — VoIP phones'],
   ['802.3at (PoE+)','30.0 W at switch port (25.5 W at PD) — dual-band APs, PTZ cams'],
   ['802.3bt (PoE++)','60 W (Type 3) / 90 W (Type 4) — Wi-Fi 6E/7 tri-band APs'],
   ['Wi-Fi 2.4 GHz','Only channels 1, 6, and 11 do NOT overlap!'],
  ],
  trap:'Total PoE budget on a 48-port switch (e.g., 740 W) can run out before port count does — high-draw Wi-Fi 7 APs shed low-priority ports if PSU PoE budget is exceeded.',
  check:{
   q:'Which three 2.4 GHz Wi-Fi channels are non-overlapping in North America, and how much port power does 802.3at (PoE+) supply?',
   choices:['Channels 1, 6, 11 · 30 W','Channels 1, 5, 9 · 15.4 W','Channels 36, 40, 44 · 60 W','Channels 1, 6, 11 · 90 W'],
   answer:0,
   why:'2.4 GHz channels 1, 6, and 11 have 25 MHz center spacing; IEEE 802.3at (PoE+) sources up to 30 W at the PSE.',
  },
  exerciseId:'wlc-wpa3-enterprise',
  exerciseLabel:'Wireless WLC & WPA3-Enterprise 802.1X',
 },
 {
  id:'dhcp-dora-relay',
  category:'VPN, Security & Overlay',
  title:'DHCP DORA & Relay (`ip helper-address`)',
  hook:'Discover (Broadcast) → Offer → Request (Broadcast) → Acknowledge',
  hookSub:'`ip helper-address <DHCP-IP>` goes on the CLIENT-FACING router/SVI gateway interface!',
  rows:[
   ['1. Discover','Client 0.0.0.0:68 → 255.255.255.255:67 (“Any DHCP server out there?”)'],
   ['2. Offer','Server proposes IP, mask, default-router & DNS'],
   ['3. Request','Client broadcasts which server’s Offer it is accepting'],
   ['4. Ack','Server locks lease into binding table'],
   ['Relay (GIADDR)','Gateway wraps client broadcast into unicast UDP 67 to central DHCP server, stamping its own interface IP in GIADDR'],
  ],
  trap:'Placing `ip helper-address` on the uplink facing the DHCP server instead of the client-facing VLAN SVI/subinterface means client broadcasts never get relayed!',
  check:{
   q:'Where must `ip helper-address 10.100.0.50` be configured so VLAN 20 PCs get leases from a central DHCP server?',
   choices:['On `interface Vlan20` (or the router subinterface facing VLAN 20)','On the switch trunk port to the core','On the router interface directly connected to 10.100.0.50','In global config mode'],
   answer:0,
   why:'The L3 gateway interface that hears the client’s broadcast (`Vlan20` or `Gi0/0.20`) intercepts UDP 67 and relays it unicast with GIADDR set to VLAN 20’s gateway IP.',
  },
  exerciseId:'dhcp-relay',
  exerciseLabel:'DHCP server and relay (ip helper-address)',
 },
 {
  id:'vxlan-evpn-vrf',
  category:'VPN, Security & Overlay',
  title:'VRF, RD vs RT & VXLAN BGP EVPN Overlay',
  hook:'RD makes prefixes UNIQUE · RT controls IMPORT/EXPORT · VNI stretches VLANs over L3',
  hookSub:'Underlay = IGP (OSPF/IS-IS) between Loopbacks · Overlay = MP-BGP EVPN + `nve1` (UDP 4789)',
  rows:[
   ['VRF-Lite','Separate routing tables on one router (`vrf definition` + `vrf forwarding`)'],
   ['Route Distinguisher (RD)','64-bit prefix tag (`65000:10`) making overlapping IPv4 prefixes unique in MP-BGP'],
   ['Route Target (RT)','Extended BGP community controlling which VRFs import/export which routes'],
   ['VXLAN VNI & VTEP','24-bit VNI (16M segments, e.g. VLAN 10 → VNI 10010) tunneled between Loopback VTEPs (`interface nve1`)'],
   ['EVPN Route Types','Type-2 = MAC/IP host route · Type-3 = Ingress-replication BUM · Type-5 = IP Prefix route'],
  ],
  trap:'`interface nve1` (`source-interface Loopback0`) MUST reference a /32 Loopback advertised in the underlay IGP — never a physical port that can flap!',
  check:{
   q:'In MPLS L3VPN and BGP EVPN, what is the difference between Route Distinguisher (RD) and Route Target (RT)?',
   choices:['RD makes overlapping prefixes unique; RT is an extended community controlling VRF import/export','RD encrypts packets; RT assigns VLAN IDs','RT makes prefixes unique; RD controls import/export','Both are identical 12-bit VLAN tags'],
   answer:0,
   why:'RD prepends 64 bits for uniqueness in BGP; RT extended communities decide which VRFs import/export routes.',
  },
  exerciseId:'iosxe-vxlan-evpn',
  exerciseLabel:'Cisco IOS-XE campus VXLAN BGP EVPN',
 },
];

function rotateQuiz<T extends {choices:readonly string[];answer:number}>(q:T,slot:number):T{
 const n=q.choices.length,want=((slot%n)+n)%n;
 if(want===q.answer)return q;
 const arr=[...q.choices];
 const [correct]=arr.splice(q.answer,1);
 arr.splice(want,0,correct);
 return {...q,choices:arr,answer:want};
}

export const MNEMONIC_CARDS:readonly MnemonicCard[]=RAW_MNEMONIC_CARDS.map((c,i)=>({...c,check:rotateQuiz(c.check,i*3+1)}));

// ================================================================ 2. Match Blitz (6-pair memory & speed-recall game)
export type MatchDeckId='mixed'|'ad-routing'|'ports-numbers'|'standards-optics'|'vendor-cli';
export type MatchPair={id:string;deck:Exclude<MatchDeckId,'mixed'>;left:string;right:string;fact:string};

export const MATCH_PAIRS:readonly MatchPair[]=[
 // Routing & AD
 {id:'mp-ebgp',deck:'ad-routing',left:'eBGP AD',right:'20 (Cisco IOS)',fact:'External BGP (AD 20) is trusted over all IGPs; iBGP is AD 200.'},
 {id:'mp-eigrp',deck:'ad-routing',left:'Internal EIGRP AD',right:'90 (IP Proto 88)',fact:'EIGRP uses DUAL (RD < FD) with internal AD 90 and external AD 170.'},
 {id:'mp-ospf',deck:'ad-routing',left:'OSPF AD',right:'110 (IP Proto 89)',fact:'OSPF runs Dijkstra SPF per area; Area 0 is the backbone.'},
 {id:'mp-isis',deck:'ad-routing',left:'IS-IS AD',right:'115 (L2 CLNS IIH)',fact:'IS-IS runs directly over Layer 2 (no IP header for hellos) with AD 115 on IOS.'},
 {id:'mp-rip',deck:'ad-routing',left:'RIPv2 AD',right:'120 (UDP 520 · max 15 hops)',fact:'RIPv2 multicasts to 224.0.0.9 every 30s; 16 hops = unreachable.'},
 {id:'mp-ibgp',deck:'ad-routing',left:'iBGP AD',right:'200 (TCP 179 · split-horizon)',fact:'iBGP peers do not re-advertise iBGP-learned routes to other iBGP peers without a Route Reflector.'},
 // Ports & Numbers
 {id:'mp-vxlan',deck:'ports-numbers',left:'UDP 4789',right:'VXLAN Data Plane',fact:'VXLAN encapsulates L2 Ethernet frames + 24-bit VNI inside UDP 4789.'},
 {id:'mp-bfd',deck:'ports-numbers',left:'UDP 3784',right:'BFD Control Packets',fact:'Bidirectional Forwarding Detection detects link/path failure in <150 ms.'},
 {id:'mp-gre',deck:'ports-numbers',left:'IP Protocol 47',right:'GRE Tunnel Encapsulation',fact:'GRE carries multicast OSPF/EIGRP packets across an IPsec WAN.'},
 {id:'mp-esp',deck:'ports-numbers',left:'IP Protocol 50',right:'IPsec ESP Encrypted Payload',fact:'ESP encrypts and authenticates IPsec packets; IKE negotiates keys on UDP 500/4500.'},
 {id:'mp-radius',deck:'ports-numbers',left:'UDP 1812 / 1813',right:'RADIUS Auth & Accounting',fact:'802.1X authenticators (switches/WLCs) talk RADIUS to Cisco ISE on UDP 1812/1813.'},
 {id:'mp-dhcp',deck:'ports-numbers',left:'UDP 67 / 68',right:'DHCP Server & Client',fact:'Clients broadcast from UDP 68 to UDP 67 (DORA).'},
 // IEEE Standards & Optics
 {id:'mp-dot1q',deck:'standards-optics',left:'IEEE 802.1Q',right:'VLAN Trunk Tagging (4-byte)',fact:'Inserts a 4-byte tag (TPID 0x8100 + 12-bit VLAN ID 1–4094).'},
 {id:'mp-lacp',deck:'standards-optics',left:'IEEE 802.3ad / 1AX',right:'LACP Port-Channel',fact:'Bundles physical links into one logical LAG (`active` + `active`/`passive`).'},
 {id:'mp-rstp',deck:'standards-optics',left:'IEEE 802.1w / 802.1s',right:'Rapid STP & Multiple STP',fact:'802.1w converges in sub-second; 802.1s maps VLAN groups to MST instances.'},
 {id:'mp-dot1x',deck:'standards-optics',left:'IEEE 802.1X',right:'Port-Based EAPOL NAC',fact:'Blocks switch/Wi-Fi port until RADIUS (ISE) authenticates the supplicant.'},
 {id:'mp-sr',deck:'standards-optics',left:'850 nm Transceiver',right:'10G/25G/100G-SR Multimode',fact:'Short-reach optics over aqua/violet OM3/OM4 multimode fiber.'},
 {id:'mp-lr',deck:'standards-optics',left:'1310 nm Transceiver',right:'10G/100G-LR Single-Mode',fact:'Long-reach optics over yellow OS2 single-mode fiber (up to 10 km).'},
 // Multi-Vendor CLI
 {id:'mp-cli-route',deck:'vendor-cli',left:'Junos: show route',right:'IOS / EOS: show ip route',fact:'Junos displays `inet.0` (IPv4) and `inet6.0` (IPv6) RIBs with `show route`.'},
 {id:'mp-cli-if',deck:'vendor-cli',left:'Junos: show interfaces terse',right:'IOS: show ip interface brief',fact:'Compact per-interface admin/link status and IP summary.'},
 {id:'mp-cli-xr',deck:'vendor-cli',left:'IOS-XR: commit',right:'Applies staged candidate config',fact:'IOS-XR and Junos stage edits in a candidate config until `commit`.'},
 {id:'mp-cli-sonic',deck:'vendor-cli',left:'SONiC: sudo config save -y',right:'IOS: copy running-config startup-config',fact:'Persists active SONiC configuration to `/etc/sonic/config_db.json`.'},
 {id:'mp-cli-ros',deck:'vendor-cli',left:'RouterOS: /ip route print',right:'NetCloud: route',fact:'Prints active IPv4 routing table on MikroTik RouterOS v7 vs Cradlepoint NetCloud.'},
 {id:'mp-cli-f5',deck:'vendor-cli',left:'F5 TMOS: show /ltm virtual',right:'Inspects VIP & pool health',fact:'Displays L4/L7 virtual server availability and pool member monitor state.'},
];

export type MatchTile={tileId:string;pairId:string;side:'left'|'right';text:string;fact:string};

function mulberry32(seed:number){
 let a=seed>>>0;
 return()=>{a=(a+0x6D2B79F5)>>>0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};
}

export function shuffleDet<T>(items:readonly T[],seed:number):T[]{
 const out=[...items],rnd=mulberry32(seed);
 for(let i=out.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[out[i],out[j]]=[out[j],out[i]];}
 return out;
}

export function dealMatchBoard(deck:MatchDeckId,seed:number,pairCount=6):MatchTile[]{
 const pool=deck==='mixed'?MATCH_PAIRS:MATCH_PAIRS.filter(p=>p.deck===deck);
 const picked=shuffleDet(pool,seed).slice(0,Math.min(pairCount,pool.length));
 const tiles:MatchTile[]=picked.flatMap(p=>[
  {tileId:`${p.id}:L`,pairId:p.id,side:'left' as const,text:p.left,fact:p.fact},
  {tileId:`${p.id}:R`,pairId:p.id,side:'right' as const,text:p.right,fact:p.fact},
 ]);
 return shuffleDet(tiles,seed^0x9e3779b9);
}

// ================================================================ 3. Sequence Builder (Order It! puzzles)
export type SequencePuzzle={
 id:string;
 title:string;
 prompt:string;
 steps:readonly string[];
 takeaway:string;
};

export const SEQUENCE_PUZZLES:readonly SequencePuzzle[]=[
 {
  id:'seq-osi-up',
  title:'OSI Model (Bottom-Up: Layer 1 → Layer 7)',
  prompt:'Tap the 7 OSI layers in order from the physical wire (Layer 1) up to the user application (Layer 7):',
  steps:['1 · Physical (Bits)','2 · Data Link (Frames / MAC)','3 · Network (Packets / IP)','4 · Transport (Segments / TCP·UDP)','5 · Session','6 · Presentation','7 · Application (HTTP / DNS)'],
  takeaway:'Troubleshooting bottom-up (Physical link light → L2 VLAN/MAC → L3 IP/Route → L4 ACL/Port → L7 App) isolates faults fastest.',
 },
 {
  id:'seq-ospf-states',
  title:'OSPF Neighbor Adjacency State Machine',
  prompt:'Order the 7 OSPF neighbor states from initial interface startup to synchronized LSDB:',
  steps:['Down','Init','2-Way (DR/BDR election)','ExStart (Master/Slave & MTU)','Exchange (DBD summaries)','Loading (LSR / LSU)','Full (SPF ready)'],
  takeaway:'2-Way means bidirectional Hellos; ExStart negotiates MTU & sequence numbers; Full means identical link-state databases.',
 },
 {
  id:'seq-bgp-bestpath',
  title:'BGP Best-Path Selection (Top 6 Tie-Breakers)',
  prompt:'Order the first 6 BGP path attributes evaluated on a Cisco router (assuming NEXT_HOP is reachable):',
  steps:['Highest Weight (Cisco local)','Highest LOCAL_PREF (AS-wide)','Locally Originated (network / aggregate)','Shortest AS_PATH','Lowest Origin code (IGP < EGP < ?)','Lowest MED (metric from neighbor AS)'],
  takeaway:'Remember “We Love Oranges AS Oranges Mean Pure Refreshment”: Weight → LOCAL_PREF → Local → AS_PATH → Origin → MED → eBGP > iBGP.',
 },
 {
  id:'seq-ad-trust',
  title:'Cisco Administrative Distance (Most Trusted → Least Trusted)',
  prompt:'Order these route sources from lowest AD (most preferred) to highest AD (least preferred):',
  steps:['Connected interface (AD 0)','Static route (AD 1)','External BGP — eBGP (AD 20)','Internal EIGRP (AD 90)','OSPF (AD 110)','IS-IS (AD 115)','RIPv2 (AD 120)','Internal BGP — iBGP (AD 200)'],
  takeaway:'Lower AD wins only when comparing identical prefix lengths; Longest Prefix Match always wins first.',
 },
 {
  id:'seq-dhcp-dora',
  title:'DHCPv4 Lease Acquisition (DORA)',
  prompt:'Order the 4 packets exchanged when a new PC obtains an IPv4 lease:',
  steps:['DHCP Discover (Client broadcast)','DHCP Offer (Server proposal)','DHCP Request (Client selection)','DHCP Ack (Server finalizes lease)'],
  takeaway:'D-O-R-A: Discover and Request are broadcast by the unconfigured client (`0.0.0.0:68` → `255.255.255.255:67`).',
 },
 {
  id:'seq-stp-election',
  title:'Spanning Tree Topology Convergence Order',
  prompt:'Order how IEEE 802.1D / 802.1w Spanning Tree builds a loop-free Layer-2 tree:',
  steps:['Elect one Root Bridge (lowest Bridge ID)','Select one Root Port on every non-root switch (lowest path cost)','Select one Designated Port on every LAN segment','Block remaining redundant ports (Alternate / Discarding)'],
  takeaway:'Every active segment gets exactly one Designated Port; non-designated, non-root ports block to prevent broadcast storms.',
 },
];

export function scrambleSequence(puzzle:SequencePuzzle,seed:number):string[]{
 let s=shuffleDet(puzzle.steps,seed);
 if(s.every((v,i)=>v===puzzle.steps[i])&&puzzle.steps.length>1){
  s=[...s.slice(1),s[0]];
 }
 return s;
}

// ================================================================ 4. CLI Rosetta Reflex (Multi-vendor CLI translator)
export type RosettaRound={
 id:string;
 goal:string;
 sourceVendor:string;
 sourceCmd:string;
 targetVendor:string;
 choices:readonly string[];
 answer:number;
 explain:string;
};

const RAW_ROSETTA_ROUNDS:readonly RosettaRound[]=[
 {
  id:'ros-junos-ospf',
  goal:'Enable OSPF Area 0 on interface 10.0.0.1/30',
  sourceVendor:'Cisco IOS-XE',
  sourceCmd:'interface Gi0/0/0\n ip ospf 1 area 0',
  targetVendor:'Juniper Junos',
  choices:[
   'set protocols ospf area 0.0.0.0 interface ge-0/0/0.0',
   'router ospf 1 area 0 interface ge-0/0/0',
   'nv set interface swp1 ospf area 0',
   '/routing ospf interface-template add interfaces=ether1 area=0',
  ],
  answer:0,
  explain:'Junos configures OSPF by binding logical unit `.0` under `set protocols ospf area 0.0.0.0 interface <if>.0`, applied on `commit`.',
 },
 {
  id:'ros-sonic-vlan',
  goal:'Create VLAN 100 and add Ethernet0 as an untagged access port',
  sourceVendor:'Cisco IOS-XE',
  sourceCmd:'vlan 100\ninterface Gi1/0/1\n switchport mode access\n switchport access vlan 100',
  targetVendor:'SONiC (OCP Switch)',
  choices:[
   'sudo config vlan add 100\nsudo config vlan member add -u 100 Ethernet0',
   'set vlans v100 vlan-id 100',
   'nv set bridge domain br_default vlan 100',
   'modify /net vlan VLAN100 tag 100',
  ],
  answer:0,
  explain:'SONiC uses `sudo config vlan add <VID>` and `sudo config vlan member add -u <VID> <EthernetN>` (`-u` = untagged).',
 },
 {
  id:'ros-xr-route',
  goal:'Configure a default IPv4 static route to 203.0.113.1 and apply it',
  sourceVendor:'Cisco IOS-XE',
  sourceCmd:'ip route 0.0.0.0 0.0.0.0 203.0.113.1',
  targetVendor:'Cisco IOS-XR (ASR 9902 / 8808)',
  choices:[
   'router static\n address-family ipv4 unicast\n  0.0.0.0/0 203.0.113.1\n commit',
   'ip route 0.0.0.0/0 203.0.113.1',
   'set routing-options static route 0.0.0.0/0 next-hop 203.0.113.1',
   '/ip route add dst-address=0.0.0.0/0 gateway=203.0.113.1',
  ],
  answer:0,
  explain:'Cisco IOS-XR places static routes under `router static` → `address-family ipv4 unicast` and requires `commit` to activate candidate changes.',
 },
 {
  id:'ros-eos-routed',
  goal:'Convert switch port 1 into a Layer-3 routed interface with 10.1.1.2/31',
  sourceVendor:'Cisco IOS-XE',
  sourceCmd:'interface Gi1/0/1\n no switchport\n ip address 10.1.1.2 255.255.255.254',
  targetVendor:'Arista EOS',
  choices:[
   'interface Ethernet1\n   no switchport\n   ip address 10.1.1.2/31',
   'interface 1/1/1\n   routing\n   ip address 10.1.1.2/31',
   'sudo config interface ip add Ethernet0 10.1.1.2/31',
   'set interfaces et-0/0/0 unit 0 family inet address 10.1.1.2/31',
  ],
  answer:0,
  explain:'Arista EOS uses `no switchport` and accepts CIDR notation (`ip address 10.1.1.2/31`) directly on `Ethernet<N>`. (HPE Aruba AOS-CX uses `routing`.)',
 },
 {
  id:'ros-panos-shut',
  goal:'Administratively disable physical port 1 and apply the change',
  sourceVendor:'Cisco IOS-XE',
  sourceCmd:'interface Gi0/0/0\n shutdown',
  targetVendor:'Palo Alto PAN-OS (PA-3220)',
  choices:[
   'set network interface ethernet ethernet1/1 link-state down\ncommit',
   'config system interface\n edit wan1\n  set status down\n end',
   'tmsh modify /net interface 1.1 disabled',
   'nv set interface swp1 link state down',
  ],
  answer:0,
  explain:'PAN-OS stages `set network interface ethernet ethernet1/1 link-state down` in candidate config and activates it on `commit`.',
 },
 {
  id:'ros-routeros-id',
  goal:'Set the router hostname and assign 192.168.88.1/24 to port 1',
  sourceVendor:'Cisco IOS-XE',
  sourceCmd:'hostname BRANCH-R1\ninterface Gi0/0/0\n ip address 192.168.88.1 255.255.255.0',
  targetVendor:'MikroTik RouterOS v7',
  choices:[
   '/system identity set name=BRANCH-R1\n/ip address add address=192.168.88.1/24 interface=ether1',
   'set config/system/system_id BRANCH-R1\nset config/lan/ip_address 192.168.88.1/24',
   'tmsh modify /sys global-settings hostname BRANCH-R1',
   'sudo config hostname BRANCH-R1',
  ],
  answer:0,
  explain:'MikroTik RouterOS v7 uses `/system identity set name=<N>` and `/ip address add address=<IP/LEN> interface=<etherN>`.',
 },
 {
  id:'ros-fortios-route',
  goal:'Check the live IPv4 routing table (connected, static, OSPF & BGP)',
  sourceVendor:'Cisco IOS-XE',
  sourceCmd:'show ip route',
  targetVendor:'Fortinet FortiOS (FortiGate)',
  choices:[
   'get router info routing-table all',
   'show routing route',
   'rib show',
   'nv show vrf default router rib ipv4 route',
  ],
  answer:0,
  explain:'FortiGate inspects the active RIB with `get router info routing-table all` (`show routing route` is PAN-OS; `rib show` is Ciena SAOS 10).',
 },
 {
  id:'ros-f5-vip',
  goal:'Verify load-balancer Virtual Server health and pool member availability',
  sourceVendor:'CLI Goal',
  sourceCmd:'Inspect L4/L7 VIP 10.10.20.100:443 & backend pool status',
  targetVendor:'F5 BIG-IP TMOS (tmsh)',
  choices:[
   'show /ltm virtual\nshow /ltm pool',
   'show standby brief',
   'show bgp l2vpn evpn summary',
   'show switch status',
  ],
  answer:0,
  explain:'On F5 BIG-IP rSeries (`tmsh`), `show /ltm virtual` and `show /ltm pool` display VIP availability and active health-monitor status.',
 },
];

export const ROSETTA_ROUNDS:readonly RosettaRound[]=RAW_ROSETTA_ROUNDS.map((r,i)=>rotateQuiz(r,i*3+2));

// ================================================================ Persistent Arcade Progress (sandbox-safe)
export type ArcadeProgress={
 masteredCards:Record<string,boolean>;
 bestMatchMoves:Record<string,number>;
 solvedSequences:Record<string,boolean>;
 rosettaStreak:number;
 bestRosettaStreak:number;
 xp:number;
};

const ARCADE_KEY='atlas.memoryArcade.v1';

export function emptyArcadeProgress():ArcadeProgress{
 return {masteredCards:{},bestMatchMoves:{},solvedSequences:{},rosettaStreak:0,bestRosettaStreak:0,xp:0};
}

export function loadArcadeProgress():ArcadeProgress{
 try{
  const raw=JSON.parse(localStorage.getItem(ARCADE_KEY)||'null');
  if(raw&&typeof raw==='object')return {...emptyArcadeProgress(),...raw};
 }catch{/* sandboxed iframe */}
 return emptyArcadeProgress();
}

export function saveArcadeProgress(p:ArcadeProgress):void{
 try{localStorage.setItem(ARCADE_KEY,JSON.stringify(p));}catch{/* sandboxed iframe */}
}
