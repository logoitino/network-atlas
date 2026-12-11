/* Ask Network Atlas: offline interactive network advisor answering "what / how / when / why / alternatives / build / CCNA"
   questions with structured multi-angle cards, selectable device-benefit comparisons, and 1-click live actions. */
import type {DrillDeckId} from './drills.ts';

export type CoachAction=
 |{label:string;primary?:boolean;kind:'protolab';ref:string}
 |{label:string;primary?:boolean;kind:'drills';ref:DrillDeckId}
 |{label:string;primary?:boolean;kind:'dayone';ref:string}
 |{label:string;primary?:boolean;kind:'exercise';ref:string}
 |{label:string;primary?:boolean;kind:'build-home';tier:BuildTierId}
 |{label:string;primary?:boolean;kind:'build-home-guided';tier:BuildTierId}
 |{label:string;primary?:boolean;kind:'open-ccna'};

export type HomeTierId='essential-home'|'prosumer-home'|'homelab-home';
export type BusinessTierId='branch-office'|'campus-core'|'dc-fabric-build';
export type BuildTierId=HomeTierId|BusinessTierId;

export interface DeviceOptionTier{
 id:BuildTierId;
 title:string;
 subtitle:string;
 devices:string[];
 protocols:{name:string;why:string}[];
 benefits:string[];
 tradeoff:string;
 /** Planner requirements profile used when building this option live on the map. */
 planPreset:{tier:'home'|'small-business'|'commercial'|'enterprise'|'data-center';users:number;wired:number;wireless:boolean;voip?:boolean;cameras:number;servers:number;redundancy:'none'|'basic'|'high';vendor:'cisco'|'any'};
}

export interface CompareTable{
 cols:string[];
 rows:{option:string;cells:string[];recommended?:boolean}[];
}

export interface CoachAnswer{
 id:string;
 title:string;
 kicker:string;
 what:string;
 whyCompany:string;
 whenNeeded:string;
 setupSteps:{title:string;detail:string;cli?:string}[];
 compare?:CompareTable;
 deviceOptions?:DeviceOptionTier[];
 actions:CoachAction[];
}

export const HOME_TIERS:DeviceOptionTier[]=[
 {
  id:'essential-home',
  title:'Essential Home (Simple & Plug-and-Play)',
  subtitle:'Best for apartments or small homes (1–10 devices, 1 floor)',
  devices:['ISP Fiber ONT / Cable Modem','All-in-One Wi-Fi 6 Router (NAT + DHCP + 4-port switch)','Client PCs, phones, smart TV'],
  protocols:[
   {name:'DHCP (Server on Router)',why:'Hands out 192.168.1.x IPs, subnet mask, gateway & DNS automatically so family devices just connect.'},
   {name:'NAT / PAT (Overload)',why:'Shares your single public ISP IPv4 address across every laptop, phone, and TV at home.'},
   {name:'DNS Forwarding + WPA3 Wi-Fi',why:'Translates domain names (google.com) to IPs and encrypts wireless traffic.'},
  ],
  benefits:[
   'Fastest 5-minute setup with only 2 boxes to power and manage.',
   'Lowest upfront cost and lowest electricity draw.',
   'Zero VLAN or trunk complexity — every device can print/cast immediately.',
  ],
  tradeoff:'Single Wi-Fi point loses signal through concrete/multi-floor walls, and IoT smart plugs share the exact same flat subnet as your work laptop.',
  planPreset:{tier:'home',users:6,wired:2,wireless:true,cameras:0,servers:0,redundancy:'none',vendor:'any'},
 },
 {
  id:'prosumer-home',
  title:'Managed Home (Separate Router + PoE Switch + Ceiling APs)',
  subtitle:'Best for 2+ story homes, remote work, smart-home IoT & cameras (10–40 devices)',
  devices:['ISP ONT (Bridge Mode)','Dedicated Router / Firewall','Managed 8–24p PoE+ Switch','2× Ceiling Wi-Fi 6E Access Points (PoE powered)'],
  protocols:[
   {name:'802.1Q VLANs (Trusted / IoT / Guest)',why:'Keeps smart-home cameras & guests isolated from your work laptop and NAS.'},
   {name:'IEEE 802.3at PoE+ (30 W PSE/port)',why:'Powers ceiling APs and security cameras over one Cat6A cable — no wall outlets in the ceiling.'},
   {name:'DHCP per VLAN + Stateful Firewall ACLs',why:'Each VLAN gets its own subnet while firewall rules block IoT devices from initiating traffic into your Trusted LAN.'},
  ],
  benefits:[
   'Whole-home roaming coverage across every floor with wired backhaul to each ceiling AP (full gigabit speed, no mesh halving).',
   'Real network security: compromised IoT gadgets or guest phones cannot reach your personal PCs or NAS.',
   'Upgrade any single piece independently (swap Wi-Fi 6E → Wi-Fi 7 APs without replacing your router or switch).',
  ],
  tradeoff:'Costs more upfront and requires running Cat6A drops to AP/camera locations plus configuring VLAN trunks.',
  planPreset:{tier:'small-business',users:15,wired:8,wireless:true,cameras:2,servers:0,redundancy:'none',vendor:'cisco'},
 },
 {
  id:'homelab-home',
  title:'Engineer Homelab / Studio (Redundant Core + L3 Switching + Dual Uplinks)',
  subtitle:'Best for practicing enterprise/CCNA networking at home with servers & dual paths',
  devices:['ISP Demarc + Edge Router/Firewall','Managed L3 Core Switch + Access PoE Switch','Dedicated Server / NAS + Ceiling APs','Optional UPS Battery Backup'],
  protocols:[
   {name:'Inter-VLAN L3 SVIs + Static/OSPF Routing',why:'Routes between Lab, Server, Trusted, and IoT VLANs at wire speed on the switch.'},
   {name:'LACP EtherChannel + RSTP (Priority 24576)',why:'Bundles switch-to-switch uplinks for double capacity and instant failover without loops.'},
   {name:'SSH Management + DHCP Snooping / ACLs',why:'Mirrors production enterprise security so your home network doubles as a live CCNA study lab.'},
  ],
  benefits:[
   'Wire-speed local transfers between workstation and NAS/servers without bottlenecking the internet router.',
   'UPS + redundant links keep remote work calls and home servers alive during a cable fault or brief power blip.',
   'Hands-on daily repetition with real VLANs, SVIs, LACP, ACLs, and SSH right in your own network.',
  ],
  tradeoff:'Higher hardware cost, rack/closet space, fan noise, and more configuration to maintain.',
  planPreset:{tier:'small-business',users:25,wired:16,wireless:true,cameras:2,servers:1,redundancy:'basic',vendor:'cisco'},
 },
];

export const BUSINESS_TIERS:DeviceOptionTier[]=[
 {
  id:'branch-office',
  title:'Branch / Small Office (20–80 Users)',
  subtitle:'Single site with segmented VLANs, PoE+ APs, IP phones & resilient edge',
  devices:['ISP Edge Router / Firewall','Managed PoE+ Access Switches','Ceiling Wi-Fi 6E APs & IP Phones','Local File/Auth Server'],
  protocols:[
   {name:'802.1Q VLANs + SVI/ROAS + DHCP Relay',why:'Isolates Staff, Voice, Guest, Cameras, and Management while keeping central DHCP.'},
   {name:'RSTP (Root 24576) + PortFast/BPDU Guard',why:'Prevents accidental desk-port loops while letting PCs/phones come online immediately.'},
   {name:'Extended ACLs + NAT/PAT + SSH',why:'Protects servers from Guest VLAN, translates RFC 1918 to public WAN, and encrypts management.'},
  ],
  benefits:[
   'Clean separation of Staff, Voice (QoS EF), Guest, and IoT/Cameras.',
   'PoE+ switch powers APs, phones, and cameras cleanly from one UPS-backed closet.',
   'Easy to replicate identically across every new branch site.',
  ],
  tradeoff:'Single core/firewall is a single point of failure unless upgraded to redundant pairs.',
  planPreset:{tier:'commercial',users:40,wired:24,wireless:true,voip:true,cameras:4,servers:1,redundancy:'basic',vendor:'cisco'},
 },
 {
  id:'campus-core',
  title:'Multi-Building Campus (Redundant Core + Dual-ISP)',
  subtitle:'High-availability campus with L3 distribution, HSRP/OSPF & LACP trunks',
  devices:['Dual ISP Edge Routers','Redundant L3 Core/Distribution Switches','Multiple IDF PoE+ Access Switches over Fiber','Wi-Fi 6E APs & Campus Servers'],
  protocols:[
   {name:'OSPF Area 0 + HSRP Virtual Gateway',why:'Sub-second link rerouting inside the campus and seamless gateway failover for every VLAN.'},
   {name:'LACP EtherChannel over OS2/OM4 Fiber',why:'Uses both parallel uplinks between closets instead of leaving half blocked by STP.'},
   {name:'eBGP Dual-ISP Edge (when multi-homed)',why:'Survives an entire ISP fiber cut without dropping public services.'},
  ],
  benefits:[
   'Survives a failed switch, cut fiber uplink, or dead ISP without interrupting users.',
   'OS2 single-mode fiber spans buildings cleanly up to 10 km with 10GBASE-LR optics.',
   'Hierarchical Core/Access scales cleanly as new buildings or floors come online.',
  ],
  tradeoff:'Higher CapEx (redundant hardware, optics, UPS) and requires disciplined routing/STP design.',
  planPreset:{tier:'enterprise',users:120,wired:60,wireless:true,voip:true,cameras:8,servers:4,redundancy:'high',vendor:'cisco'},
 },
 {
  id:'dc-fabric-build',
  title:'Data Center Leaf-Spine Fabric (A+B Power & ECMP)',
  subtitle:'Predictable east-west server bandwidth with redundant racks, optics & dual feeds',
  devices:['Spine Switches','Top-of-Rack (ToR) Leaf Switches','Dual-Feed A+B Rack PDUs & UPS','Server Racks with 100G/25G DAC & SMF/MMF Optics'],
  protocols:[
   {name:'eBGP Leaf-Spine Underlay + ECMP',why:'Isolates blast radius per rack and spreads east-west flows across every spine link.'},
   {name:'A+B Dual-Feed Power Diversity',why:'Each server/switch PSU plugs into Feed A and Feed B so PDU maintenance causes zero downtime.'},
   {name:'Hot/Cold Aisle Airflow + Blanking Panels',why:'Stops hot exhaust from recirculating into cold server intakes.'},
  ],
  benefits:[
   'Every server is exactly 2 hops from every other server (predictable microsecond latency).',
   'Add capacity horizontally by adding another Spine or Leaf without redesigning STP.',
   'Full power, cooling, and path redundancy built in from day one.',
  ],
  tradeoff:'Requires strict optic/wavelength discipline, rack power budgeting, and automation/templates at scale.',
  planPreset:{tier:'data-center',users:0,wired:16,wireless:false,voip:false,cameras:0,servers:8,redundancy:'high',vendor:'cisco'},
 },
];

export const ALL_BUILD_TIERS:DeviceOptionTier[]=[...HOME_TIERS,...BUSINESS_TIERS];

export const STARTER_QUESTIONS:string[]=[
 'What is BGP, how do I set it up, when do I need it, why would a company need it, and how does it differ from alternatives?',
 "Let's build a home network — why those protocols, what device options exist, and what benefit do I get?",
 'I want to study for CCNA — prepare a practical plan with multiple-choice questions and pop quizzes',
 'Compare OSPF vs Static routes vs eBGP — when do I choose each?',
 'How do VLANs, 802.1Q trunks, and ARP / default gateway work together?',
];

const TOPICS:Record<string,CoachAnswer>={
 bgp:{
  id:'bgp',
  title:'BGP (Border Gateway Protocol) — Complete Guide & Alternatives',
  kicker:'Layer 3 · Inter-Domain & Data Center Routing (RFC 4271)',
  what:'BGP (Border Gateway Protocol) is the path-vector routing protocol that glues the entire internet together. Unlike OSPF (which finds the fastest shortest path inside ONE company), BGP exchanges IP prefixes between independent networks called Autonomous Systems (ASes) over TCP port 179 and lets engineers enforce business and traffic policies.',
  whyCompany:'A company needs BGP whenever it cannot afford to depend on a single ISP or needs full control over how traffic enters and leaves its public IP space. With BGP and two ISPs (dual-homing), if ISP-A cuts a fiber, BGP withdraws that path automatically and every customer/employee keeps reaching your public IPs via ISP-B — AND you can steer expensive traffic onto your cheaper/faster circuit using Local Preference and AS-Path Prepending.',
  whenNeeded:'Use eBGP when: (1) you connect to 2+ ISPs with your own Provider-Independent (PI) IP block & ASN, (2) you peer at an Internet Exchange (IXP) or cloud Direct Connect/ExpressRoute, or (3) you build a massive leaf-spine Data Center fabric (eBGP per leaf isolates blast radius). You do NOT need BGP for a single-ISP office or normal campus LAN — a default static route to one ISP and OSPF inside the campus are simpler and faster.',
  setupSteps:[
   {title:'1. Assign AS numbers & point-to-point peering IPs',detail:'Confirm your local ASN (e.g., private 65010 in lab or ARIN/RIPE public ASN) and verify you can ping the ISP peering interface IP first.'},
   {title:'2. Start the BGP process & declare the eBGP neighbor',detail:'BGP does NOT auto-discover neighbors like OSPF — every neighbor IP and remote-as is configured explicitly over TCP/179.',cli:'router bgp 65010\n bgp router-id 1.1.1.1\n neighbor 192.0.2.1 remote-as 65001'},
   {title:'3. Advertise your prefix (exact match in RIB)',detail:'BGP only advertises a network statement if that exact prefix & mask already exists in the routing table (add a Null0 summary route if needed).',cli:' address-family ipv4 unicast\n  neighbor 192.0.2.1 activate\n  network 203.0.113.0 mask 255.255.255.0'},
   {title:'4. Apply policy & verify',detail:'Use Local Preference (higher wins AS-wide) to steer OUTBOUND traffic; use AS-Path Prepend outbound to influence INBOUND traffic from ISPs. Always filter prefixes so you never become a transit AS!',cli:'show ip bgp summary   ! Cisco IOS / Arista EOS (Junos: show bgp summary; Aruba: show bgp all summary)'},
  ],
  compare:{
   cols:['Scope','How it chooses path','Failover & scale','When to choose it'],
   rows:[
    {option:'eBGP (RFC 4271)',recommended:true,cells:['Between organizations / ISPs & large DC fabrics','Policy attributes (Weight, Local-Pref, AS-Path, MED)','Scales to 1M+ internet routes; policy-driven failover','Dual-ISP edge, cloud peering, or massive leaf-spine DC fabrics']},
    {option:'OSPF (RFC 2328)',cells:['Inside ONE company (campus / enterprise IGP)','Lowest cumulative bandwidth cost (Dijkstra SPF)','Sub-second link-down convergence; tens of thousands of routes','Internal campus, branch-to-HQ, and core routing inside one AS']},
    {option:'Static + Floating Static',cells:['Small sites / single ISP stub networks','Manual next hop + higher AD backup route','Zero protocol overhead, but every new subnet is manual','Home, small office, or single-ISP stub with 1–3 subnets']},
    {option:'EIGRP',cells:['Inside ONE company (Cisco-centric IGP)','Composite metric (bandwidth + delay, DUAL backup)','Very fast feasible-successor failover; limited multi-vendor support','All-Cisco legacy enterprises (multi-vendor shops prefer OSPF/BGP)']},
   ],
  },
  actions:[
   {label:'Compare eBGP vs Floating Static live',primary:true,kind:'protolab',ref:'two-isps'},
   {label:'Compare Local-Pref vs Prepend vs MED',kind:'protolab',ref:'bgp-attributes'},
   {label:'Compare OSPF vs eBGP in DC fabric',kind:'protolab',ref:'dc-fabric'},
   {label:'Drill Routing & BGP reps ↻',kind:'drills',ref:'routing'},
  ],
 },

 'home-build':{
  id:'home-build',
  title:'Build Your Home Network — Protocols, Device Options & Benefits',
  kicker:'Interactive Home Design & Guided Build',
  what:'Every reliable home network solves four jobs: (1) getting internet from your ISP ONT/modem, (2) sharing that one public IP across every device (NAT/PAT + DHCP + DNS), (3) delivering clean Wi-Fi & wired Ethernet to every room, and (4) optionally separating untrusted IoT/guest devices from work laptops with VLANs.',
  whyCompany:'Choosing the right tier of devices determines your Wi-Fi speed across floors, whether smart-home gadgets can see your work PC, and how easy it is to expand later without throwing everything away.',
  whenNeeded:'Pick one of the three device tiers below to inspect the exact protocols, concrete benefits if you choose those devices, and build it directly on the live map (either finished for you, or unconfigured with step-by-step hand-holding!).',
  setupSteps:[
   {title:'1. ISP Demarc → Router WAN',detail:'Connect the ISP ONT/modem to the router WAN port (DHCP/PPPoE gets your public IP).'},
   {title:'2. Router LAN → Switch & Wi-Fi APs',detail:'Wire your managed switch and ceiling APs over Cat6/Cat6A (PoE+ powers APs with one cable).'},
   {title:'3. Configure DHCP, NAT/PAT & (optional) VLANs',detail:'Enable DHCP pool + default gateway + DNS, NAT overload on WAN, and separate Trusted vs IoT/Guest VLANs on managed gear.'},
   {title:'4. Verify end-to-end reachability',detail:'Confirm DHCP lease, gateway ping, DNS lookup, and 5/6 GHz Wi-Fi coverage across every room in World 2D/3D.'},
  ],
  deviceOptions:HOME_TIERS,
  actions:[
   {label:'Build it for me on the map ▸',primary:true,kind:'build-home',tier:'prosumer-home'},
   {label:'Build unconfigured & guide me step-by-step',kind:'build-home-guided',tier:'prosumer-home'},
   {label:'Drill Home Subnetting & DHCP ↻',kind:'drills',ref:'services'},
  ],
 },

 ccna:{
  id:'ccna',
  title:'CCNA 200-301 Practical + Multiple-Choice Study Plan',
  kicker:'All 6 Exam Domains · Hands-on Labs + Live Pop Quizzes',
  what:'Master CCNA 200-301 by combining hands-on builds with continuous multiple-choice recall. Every domain below pairs live Network Atlas labs with built-in CCNA questions — AND enables live Pop Quizzes right inside your Guide panel while you configure devices.',
  whyCompany:'Real network engineering (and the CCNA exam) tests both muscle memory on CLI/topologies AND rapid mental reasoning on subnetting, LPM, VLANs, STP, OSPF, ACLs, and security.',
  whenNeeded:'Work domain-by-domain in order (1 → 6), answer the CCNA multiple-choice checks (click "Show me the answer" anytime you are unsure — zero penalty!), and keep Pop Quizzes ON while running practical exercises.',
  setupSteps:[
   {title:'1. Follow the 6 domains below (100% of CCNA 200-301 blueprint)',detail:'Network Fundamentals (20%) → Network Access (20%) → IP Connectivity (25%) → IP Services (10%) → Security (15%) → Automation (10%).'},
   {title:'2. Keep Live Pop Quizzes turned ON during practical labs',detail:'While configuring real switches & routers in the Guide panel, a step-matched CCNA pop quiz appears right beside your step with a "Reveal answer" button.'},
   {title:'3. Repeat weak spots in Skill Drills (Mixed Review)',detail:'Use adaptive Mixed Review to build speed on subnetting, wildcards, AD, LPM, STP priorities, and vendor CLI commands.'},
  ],
  actions:[
   {label:'Open CCNA 6-Domain Study Plan ▸',primary:true,kind:'open-ccna'},
   {label:'Start Adaptive Skill Drills ↻',kind:'drills',ref:'subnetting'},
  ],
 },

 routing:{
  id:'routing',
  title:'Static Routes vs OSPF vs EIGRP vs BGP — How Routers Pick Paths',
  kicker:'Layer 3 · IP Connectivity',
  what:'Routers forward packets using Longest Prefix Match (most specific mask wins first), and choose which protocol installs a route into the RIB using Administrative Distance (Cisco IOS: Connected 0, Static 1, eBGP 20, EIGRP 90, OSPF 110, iBGP 200; Arista EOS defaults eBGP & iBGP to 200).',
  whyCompany:'Using OSPF inside your campus/branches removes manual static-route maintenance and reroutes around cut links in under a second, while eBGP handles multi-ISP internet edges and massive data-center fabrics.',
  whenNeeded:'Static for 1–3 stub subnets; OSPF inside multi-router campuses/enterprises; eBGP at multi-ISP edges and large DC fabrics.',
  setupSteps:[
   {title:'1. Configure router interfaces & verify connected routes',detail:'Bring up every link with "no shutdown" and confirm point-to-point pings.'},
   {title:'2. Enable OSPF Area 0 internally',detail:'Advertise LAN and transit links under router ospf 1 with explicit router-id.',cli:'router ospf 1\n router-id 1.1.1.1\n network 10.0.0.0 0.255.255.255 area 0'},
   {title:'3. Verify neighbors & route table',detail:'Confirm FULL adjacency and check longest-prefix route installation.',cli:'show ip ospf neighbor\nshow ip route'},
  ],
  compare:{
   cols:['Best for','Convergence','Multi-vendor','Config effort at scale'],
   rows:[
    {option:'OSPF',recommended:true,cells:['Campus & enterprise internal networks','Sub-second on link-down','Open standard (RFC 2328)','Low — add one subnet without touching other routers']},
    {option:'Static / Floating',cells:['Small stub sites / single ISP','Manual (or IP SLA floating)','Universal','High — grows linearly with every new subnet']},
    {option:'eBGP',cells:['Dual-ISP edge & large DC fabrics','Policy-driven (timers / BFD)','Open standard (RFC 4271)','Best policy control & blast-radius isolation']},
   ],
  },
  actions:[
   {label:'Compare Static vs OSPF vs EIGRP live',primary:true,kind:'protolab',ref:'branch-failover'},
   {label:'Practice Single-Area OSPF lab',kind:'exercise',ref:'ospf-single-area'},
   {label:'Drill Routing & LPM ↻',kind:'drills',ref:'routing'},
  ],
 },

 vlans:{
  id:'vlans',
  title:'VLANs, 802.1Q Trunks, ARP & Default Gateway',
  kicker:'Layer 2 / Layer 3 · Switching & Segmentation',
  what:'VLANs split one physical switch into separate Layer 2 broadcast domains (e.g., Staff VLAN 10, Guest VLAN 20, Servers VLAN 50). 802.1Q trunks carry multiple VLANs between switches using a 4-byte VLAN tag, while ARP resolves local MACs and a Layer 3 gateway (SVI or Router-on-a-Stick) routes between VLANs.',
  whyCompany:'Without VLANs, one flat broadcast domain exposes finance/servers to guest laptops and floods ARP/broadcasts everywhere.',
  whenNeeded:'Every business, school, or managed home separating Staff/Trusted, Guest, Voice, Cameras, and Servers.',
  setupSteps:[
   {title:'1. Create VLANs & assign access ports',detail:'Put end-host ports in access mode for their VLAN.',cli:'vlan 10\n name STAFF\ninterface Gi1/0/1\n switchport mode access\n switchport access vlan 10'},
   {title:'2. Configure 802.1Q trunks between switches',detail:'Match native VLAN on both sides and allow only needed VLANs.',cli:'interface Gi1/0/24\n switchport mode trunk\n switchport trunk allowed vlan 10,20,50'},
   {title:'3. Add L3 SVIs or Router-on-a-Stick gateways',detail:'Give each VLAN its default gateway IP so hosts can route between subnets.',cli:'ip routing\ninterface Vlan10\n ip address 10.10.10.1 255.255.255.0'},
  ],
  actions:[
   {label:'Practice Access Ports & VLANs live',primary:true,kind:'exercise',ref:'vlans-access'},
   {label:'Walk ARP & Default Gateway',kind:'dayone',ref:'arp-gateway'},
   {label:'Drill VLANs & Trunks ↻',kind:'drills',ref:'vlans'},
  ],
 },

 'stp-lacp':{
  id:'stp-lacp',
  title:'STP (Spanning Tree) & LACP EtherChannel — Loops vs Link Bundling',
  kicker:'Layer 2 · Switching Redundancy (IEEE 802.1w / 802.1AX)',
  what:'Spanning Tree (RSTP / Rapid PVST+) stops Layer 2 broadcast storms by blocking redundant loops, while LACP EtherChannel bundles 2–8 parallel links between two switches into one logical link so STP sees ONE fat pipe instead of blocking half your cables.',
  whyCompany:'Buying two 10G fiber uplinks between closets and letting STP block one wastes half your bandwidth. Bundling them with LACP doubles capacity AND gives sub-second failover when one fiber breaks, while STP stays on as a safety net against accidental loops.',
  whenNeeded:'Run RSTP everywhere with explicit Root/Backup priorities (24576 / 28672) plus PortFast + BPDU Guard on access ports; use LACP active+active (or active+passive) on every parallel switch-to-switch or switch-to-server link.',
  setupSteps:[
   {title:'1. Pin Primary & Backup Root Bridge explicitly',detail:'Never leave switches at default 32768 where the oldest switch with the lowest MAC wins.',cli:'spanning-tree mode rapid-pvst\nspanning-tree vlan 1-4094 priority 24576   ! backup: 28672'},
   {title:'2. Protect end-host access ports with PortFast + BPDU Guard',detail:'Hosts come up immediately; rogue switches are err-disabled on first BPDU.',cli:'interface range Gi1/0/1 - 24\n spanning-tree portfast\n spanning-tree bpduguard enable'},
   {title:'3. Bundle parallel uplinks with LACP (active)',detail:'Matching speed/duplex/VLANs on both ends; never pair passive+passive or active+on.',cli:'interface range Gi1/0/23 - 24\n channel-group 1 mode active\ninterface Port-channel1\n switchport mode trunk'},
  ],
  compare:{
   cols:['Active bandwidth','Failover speed','Loop safety','Best use'],
   rows:[
    {option:'LACP EtherChannel + RSTP',recommended:true,cells:['All member links forward (per-flow hash)','Sub-second on member loss','Full STP loop guard + LACP negotiation','Every parallel switch-to-switch or server uplink']},
    {option:'RSTP / Rapid PVST+ alone',cells:['Blocks redundant links (50% idle)','1–3 seconds','Prevents L2 broadcast storms','Mandatory safety net across all Layer 2 domains']},
    {option:'Static mode "on" channel',cells:['All member links forward','Risk of silent blackhole/loop on mismatch','No negotiation — miswiring causes loops','Avoid unless far end does not support LACP']},
   ],
  },
  actions:[
   {label:'Compare LACP vs STP live',primary:true,kind:'protolab',ref:'lacp-vs-stp'},
   {label:'Practice STP Root & PortFast lab',kind:'exercise',ref:'stp-root-portfast'},
   {label:'Practice LACP EtherChannel lab',kind:'exercise',ref:'etherchannel-lacp'},
   {label:'Drill STP, LACP & HSRP ↻',kind:'drills',ref:'redundancy'},
  ],
 },

 'hsrp-fhrp':{
  id:'hsrp-fhrp',
  title:'HSRP & VRRP — First-Hop Redundancy (Never Lose Your Gateway)',
  kicker:'Layer 3 · Gateway Redundancy (RFC 2281 / RFC 5798)',
  what:'Hosts only have ONE default gateway IP. First-Hop Redundancy Protocols (Cisco HSRP, open-standard VRRP) let two routers share a single Virtual IP (e.g., .1) and Virtual MAC — if the Active router dies, the Standby takes over .1 automatically.',
  whyCompany:'Without HSRP/VRRP, rebooting or losing a distribution router knocks an entire floor or VLAN offline until someone manually edits DHCP or every host.',
  whenNeeded:'Every redundant enterprise VLAN/SVI pair where two distribution switches or edge routers serve the same LAN subnet.',
  setupSteps:[
   {title:'1. Assign physical SVI IPs + shared Virtual IP (.1)',detail:'Give Primary .254 and Backup .253; both share standby Virtual IP .1.',cli:'interface Vlan10\n ip address 10.10.10.254 255.255.255.0\n standby 10 ip 10.10.10.1'},
   {title:'2. Set priority & enable preempt (off by default!)',detail:'Higher priority (110 vs default 100) wins Active; preempt lets Primary reclaim Active after recovery.',cli:' standby 10 priority 110\n standby 10 preempt'},
   {title:'3. Point DHCP default-router at the Virtual IP (.1)',detail:'Never point hosts at .254 or failover breaks.',cli:'show standby brief   ! VRRP: show vrrp brief'},
  ],
  compare:{
   cols:['Standard','Default priority','Preempt default','When to choose'],
   rows:[
    {option:'HSRP (v2)',recommended:true,cells:['Cisco proprietary','100 (higher wins)','OFF — must configure preempt','All-Cisco distribution/campus pairs']},
    {option:'VRRP',cells:['Open IETF standard (RFC 5798)','100 (higher wins)','ON by default','Multi-vendor pairs (Cisco + Arista + Juniper + Aruba)']},
    {option:'Single gateway',cells:['None','N/A','No failover','Home or non-critical lab with one router']},
   ],
  },
  actions:[
   {label:'Compare Single Gateway vs HSRP live',primary:true,kind:'protolab',ref:'gateway'},
   {label:'Practice HSRP & Tracking lab',kind:'exercise',ref:'hsrp-tracking'},
   {label:'Drill STP, LACP & HSRP ↻',kind:'drills',ref:'redundancy'},
  ],
 },

 'dhcp-dns-nat':{
  id:'dhcp-dns-nat',
  title:'DHCP Relay, DNS & NAT/PAT Overload — Essential IP Services',
  kicker:'Layer 3–7 · Core Network Services',
  what:'DHCP automatically leases IP/mask/gateway/DNS to clients (with ip helper-address relaying broadcasts across VLANs), DNS resolves human names to IPs, and PAT (NAT Overload) lets hundreds of private RFC 1918 hosts share one public IPv4 address via unique TCP/UDP ports.',
  whyCompany:'Zero manual IP spreadsheets, instant onboarding for laptops/phones/Wi-Fi, and conserving scarce public IPv4 space while hiding internal addresses behind the edge firewall.',
  whenNeeded:'Every home, branch, and enterprise IPv4 network.',
  setupSteps:[
   {title:'1. Exclude static gateway/server IPs & build DHCP pool',detail:'Reserve .1–.10 before leasing dynamic clients.',cli:'ip dhcp excluded-address 10.1.10.1 10.1.10.10\nip dhcp pool USERS\n network 10.1.10.0 255.255.255.0\n default-router 10.1.10.1\n dns-server 10.1.0.53'},
   {title:'2. Relay cross-VLAN DHCP on the CLIENT gateway',detail:'Always place ip helper-address on the client VLAN interface, not the server VLAN.',cli:'interface Vlan10\n ip helper-address 10.1.0.1'},
   {title:'3. Configure PAT Overload on the WAN edge',detail:'Mark LAN ip nat inside, WAN ip nat outside, and include the "overload" keyword.',cli:'ip nat inside source list 1 interface Gi0/0/0 overload\nshow ip nat translations'},
  ],
  compare:{
   cols:['Public IPs needed','Mapping','Supports outbound web for 100s of hosts?','Best use'],
   rows:[
    {option:'PAT (NAT Overload)',recommended:true,cells:['1 public IP','Many private IP:port → 1 public IP:unique port','Yes (thousands of concurrent flows)','Every home, branch & office internet edge']},
    {option:'Static 1:1 NAT',cells:['1 public IP per server','Fixed 1 private ↔ 1 public','Only for that single host','Inbound public web/mail/VPN servers']},
    {option:'Dynamic NAT Pool',cells:['1 public IP per active host','Pool of public IPs (first-come)','Runs out if hosts > pool size','Rarely used without overload']},
   ],
  },
  actions:[
   {label:'Practice DHCP Server & Relay lab',primary:true,kind:'exercise',ref:'dhcp-relay'},
   {label:'Practice NAT & PAT Overload lab',kind:'exercise',ref:'nat-pat'},
   {label:'Drill DHCP, DNS, NAT & IPv6 ↻',kind:'drills',ref:'services'},
  ],
 },

 ipv6:{
  id:'ipv6',
  title:'IPv6 Addressing, SLAAC & Link-Local (fe80::/10) vs IPv4',
  kicker:'Layer 3 · Next-Generation IP (RFC 8200 / RFC 4862)',
  what:'IPv6 uses 128-bit hexadecimal addresses (written in eight 16-bit groups, with :: compressing one run of zeros), eliminates IPv4 NAT exhaustion, replaces ARP with ICMPv6 Neighbor Discovery (NDP), and lets hosts auto-configure on /64 LANs via SLAAC Router Advertisements.',
  whyCompany:'Public IPv4 addresses are exhausted and expensive; mobile carriers, cloud providers, and hyperscale data centers run IPv6 natively to simplify routing and eliminate multi-layer NAT.',
  whenNeeded:'Dual-stack alongside IPv4 on modern enterprise WANs, ISPs, mobile/cloud edges, and CCNA 200-301.',
  setupSteps:[
   {title:'1. Enable IPv6 unicast routing on the router',detail:'Cisco IOS routers do not route IPv6 or send RAs until ipv6 unicast-routing is enabled.',cli:'ipv6 unicast-routing'},
   {title:'2. Assign a /64 global unicast prefix on LAN interfaces',detail:'Every IPv6 interface also automatically generates an fe80::/10 link-local address for NDP and gateway next-hops.',cli:'interface Gi0/0/0\n ipv6 address 2001:db8:10::1/64\n no shutdown'},
   {title:'3. Verify interfaces & NDP neighbors',detail:'Confirm global unicast, fe80:: link-local, and SLAAC host reachability.',cli:'show ipv6 interface brief\nshow ipv6 neighbors'},
  ],
  compare:{
   cols:['Address size','Host auto-config','L2 resolution','NAT required?'],
   rows:[
    {option:'IPv6',recommended:true,cells:['128-bit (hex, /64 LANs)','SLAAC (RAs) or DHCPv6','ICMPv6 NDP (multicast, no broadcast)','No — globally unique addresses']},
    {option:'IPv4',cells:['32-bit (dotted decimal)','DHCPv4','ARP (L2 broadcast)','Yes (PAT overload at edge)']},
   ],
  },
  actions:[
   {label:'Practice IPv6 SLAAC lab live',primary:true,kind:'exercise',ref:'ipv6-slaac'},
   {label:'Drill DHCP, DNS, NAT & IPv6 ↻',kind:'drills',ref:'services'},
  ],
 },

 'security-acl':{
  id:'security-acl',
  title:'ACLs, Wildcards, SSH Hardening, Port Security & DHCP Snooping',
  kicker:'Layer 2–4 · Network Security Fundamentals',
  what:'Defense-in-depth combines Layer 2 switch protections (Port Security, DHCP Snooping, Dynamic ARP Inspection) with Layer 3/4 Access Control Lists (filtering by source/dest IP & TCP/UDP port) and encrypted SSH management.',
  whyCompany:'One compromised guest laptop or rogue switch plugged into a conference room jack can hijack DHCP/ARP or laterally scan servers unless Layer 2 & Layer 3 controls stop it at the edge.',
  whenNeeded:'On every production network — especially Guest/IoT VLANs, management interfaces, and public-facing edges.',
  setupSteps:[
   {title:'1. Write Extended ACL with explicit permit at the end',detail:'Remember the invisible "deny ip any any" at the bottom of every ACL! Place Extended ACLs closest to the SOURCE.',cli:'ip access-list extended BLOCK-SSH\n deny tcp 192.168.1.0 0.0.0.255 host 10.0.0.10 eq 22\n permit ip any any\ninterface Gi0/0/0\n ip access-group BLOCK-SSH in'},
   {title:'2. Lock down remote logins to SSH only',detail:'Disable plaintext Telnet on VTY lines.',cli:'line vty 0 15\n transport input ssh\n login local'},
   {title:'3. Enable DHCP Snooping & mark ONLY uplinks trusted',detail:'Drops rogue DHCP Offers on user access ports.',cli:'ip dhcp snooping\nip dhcp snooping vlan 10\ninterface Gi1/0/24\n ip dhcp snooping trust'},
  ],
  compare:{
   cols:['Matches on','Where to apply','Best use'],
   rows:[
    {option:'Extended ACL (100–199 / named)',recommended:true,cells:['Source IP, Dest IP, Protocol & Port','Closest to SOURCE','Surgical filtering (e.g., block Guest → Server SSH, allow HTTPS)']},
    {option:'Standard ACL (1–99)',cells:['Source IP only','Closest to DESTINATION','Simple source-only matches (VTY SSH allow-list, NAT match)']},
    {option:'L2 Security (DHCP Snooping + DAI)',cells:['Rogue DHCP Offers & forged ARP frames','Access switches (trust uplinks only)','Stopping on-LAN man-in-the-middle attacks']},
   ],
  },
  actions:[
   {label:'Practice Extended ACL lab live',primary:true,kind:'exercise',ref:'acl-extended'},
   {label:'Practice DHCP Snooping lab',kind:'exercise',ref:'dhcp-snooping'},
   {label:'Practice Secure SSH lab',kind:'exercise',ref:'secure-ssh'},
   {label:'Drill Security & ACLs ↻',kind:'drills',ref:'security'},
  ],
 },

 'fiber-poe-dc':{
  id:'fiber-poe-dc',
  title:'Fiber Optics (SMF/MMF/XGS-PON), PoE PSE Budgets & Data Center Power',
  kicker:'Layer 1 · Physical Plant, Optics & Infrastructure',
  what:'Reliable networks start at Layer 1: matching transceiver wavelength & fiber type on both ends (850 nm MMF SR vs 1310 nm SMF LR vs 1577/1270 nm XGS-PON), respecting the 100 m Cat6A copper limit, budgeting PoE in PSE class watts (not PD draw), and plugging dual-PSU gear into independent A+B feeds.',
  whyCompany:'A single mismatched optic, over-budget PoE switch, or both PSUs plugged into Feed A causes hard outages that no routing protocol can route around.',
  whenNeeded:'Every building IDF/MDF build, fiber uplink, Wi-Fi/camera PoE deployment, and data center rack install.',
  setupSteps:[
   {title:'1. Match optic standard & fiber jacket on both ends',detail:'Yellow OS2 single-mode takes LR (1310 nm, up to 10 km); aqua OM3/OM4 multimode takes SR (850 nm, up to ~400 m); in-rack ≤3 m uses passive copper DAC.'},
   {title:'2. Respect PON coexistence wavelengths',detail:'ITU-T XGS-PON (1577/1270 nm) and GPON (1490/1310 nm) use distinct wavelengths — pair XGS-PON OLT optics with XGS-PON ONUs (or Combo OLTs).'},
   {title:'3. Budget PoE in PSE class watts & split A+B DC feeds',detail:'Sum PSE class reservation (802.3af Class 3 = 15.4 W, 802.3at Class 4 = 30 W, 802.3bt up to 90 W) with ≥20% headroom, and connect PSU-1 → Feed A, PSU-2 → Feed B.',cli:'show interfaces transceiver detail   ! Junos: show interfaces diagnostics optics\nshow power inline                    ! Arista: show poe'},
  ],
  compare:{
   cols:['Medium','Wavelength / Mode','Max Reach','Typical Use'],
   rows:[
    {option:'10GBASE-LR (OS2 SMF)',recommended:true,cells:['Yellow single-mode fiber','1310 nm','Up to 10 km','Building-to-building, MDF→IDF, campus & WAN']},
    {option:'10GBASE-SR (OM4 MMF)',cells:['Aqua multimode fiber','850 nm','Up to 400 m','Short in-room / same-floor switch uplinks']},
    {option:'Passive Copper DAC',cells:['Twinax copper','Electrical','1–5 m','Lowest cost & power inside the same rack']},
    {option:'Cat6A Twisted Pair',cells:['RJ-45 copper','Electrical + PoE','100 m (90 m permanent)','Workstations, Wi-Fi APs, IP phones & cameras']},
   ],
  },
  actions:[
   {label:'Practice Fiber & Optics 101',primary:true,kind:'exercise',ref:'optics-101'},
   {label:'Troubleshoot Dark Fiber lab',kind:'exercise',ref:'ts-fiber-down'},
   {label:'Practice DC Rack Power & Airflow',kind:'exercise',ref:'dc-rack-power'},
   {label:'Drill Fiber, PoE & DC Power ↻',kind:'drills',ref:'physical-dc'},
  ],
 },

 'business-build':{
  id:'business-build',
  title:'Build a Branch, Campus, or Data Center — Protocols, Devices & Benefits',
  kicker:'Interactive Enterprise Design & Guided Build',
  what:'Compare three real-world production architectures — Branch Office, Multi-Building Campus, and Leaf-Spine Data Center — inspect why each protocol and hardware tier is chosen, and build any of them live on the map (completed or unconfigured with step-by-step coaching).',
  whyCompany:'Matching the topology and hardware tier to user count, redundancy SLA, and growth headroom prevents both under-built outages and over-engineered complexity.',
  whenNeeded:'Select a tier below to see exact devices, protocol choices, concrete benefits, and launch the live build.',
  setupSteps:[
   {title:'1. Pick the scale & redundancy tier below',detail:'Branch Office (single site), Multi-Building Campus (redundant core + fiber), or Data Center Fabric (leaf-spine + A+B power).'},
   {title:'2. Review device benefits & protocol rationale',detail:'See what each upgrade buys you in uptime, security, and scalability.'},
   {title:'3. Build live on the map (ready-to-test or guided from scratch)',detail:'Test reachability, inspect World 2D/3D buildings, or step through every CLI line with inline Pop Quizzes.'},
  ],
  deviceOptions:BUSINESS_TIERS,
  actions:[
   {label:'Build Branch Office on map ▸',primary:true,kind:'build-home',tier:'branch-office'},
   {label:'Build unconfigured & guide me step-by-step',kind:'build-home-guided',tier:'branch-office'},
  ],
 },
};

/** Offline natural-language router matching learner questions across all 12 core topics. */
export function answerQuestion(rawQuery:string):CoachAnswer{
 const q=rawQuery.trim().toLowerCase();
 if(!q)return TOPICS.bgp;
 if(/\bccna\b|study plan|pop\s*quiz|exam|certification|multiple choice|mock/.test(q))return TOPICS.ccna;
 if(/\bhome\b|house|apartment|wifi at home|home network/.test(q))return TOPICS['home-build'];
 if(/build.*(branch|campus|office|enterprise|company|data\s*center|dc\b)|options of device|benefit.*device|which device/.test(q))return /home/.test(q)?TOPICS['home-build']:TOPICS['business-build'];
 if(/\bbgp\b|autonomous system|\basn\b|dual.?isp|two isp|peering|local.?pref|prepend/.test(q))return TOPICS.bgp;
 if(/\bstp\b|spanning.?tree|root bridge|portfast|bpdu|\blacp\b|etherchannel|port.?channel/.test(q))return TOPICS['stp-lacp'];
 if(/\bhsrp\b|\bvrrp\b|\bfhrp\b|virtual gateway|standby/.test(q))return TOPICS['hsrp-fhrp'];
 if(/\bacl\b|access.?list|wildcard|snooping|\bdai\b|port.?security|\bssh\b|security/.test(q))return TOPICS['security-acl'];
 if(/\bdhcp\b|helper.?address|\bdns\b|\bnat\b|\bpat\b|overload/.test(q))return TOPICS['dhcp-dns-nat'];
 if(/\bipv6\b|slaac|fe80|\bndp\b/.test(q))return TOPICS.ipv6;
 if(/fiber|fibre|optic|sfp|qsfp|xgs.?pon|\bgpon\b|\bpon\b|\bpoe\b|cat6|power|pdu|single.?mode|multi.?mode/.test(q))return TOPICS['fiber-poe-dc'];
 if(/\bvlan\b|trunk|802\.1q|\barp\b|default gateway|mac address/.test(q))return TOPICS.vlans;
 if(/\bospf\b|\beigrp\b|static route|routing|longest prefix|administrative distance|\bad\b/.test(q))return TOPICS.routing;
 if(/difference|alternative|compare|vs\b/.test(q))return TOPICS.bgp;
 return TOPICS.ccna;
}
