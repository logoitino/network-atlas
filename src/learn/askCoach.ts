/* Ask Network Atlas: offline interactive network advisor answering "what / how / when / why / alternatives / build / CCNA"
   questions with structured multi-angle cards, selectable device-benefit comparisons, and 1-click live actions. */
import type {DrillDeckId} from './drills.ts';

export type CoachAction=
 |{label:string;primary?:boolean;kind:'protolab';ref:string}
 |{label:string;primary?:boolean;kind:'drills';ref:DrillDeckId}
 |{label:string;primary?:boolean;kind:'dayone';ref:string}
 |{label:string;primary?:boolean;kind:'exercise';ref:string}
 |{label:string;primary?:boolean;kind:'build-home';tier:HomeTierId}
 |{label:string;primary?:boolean;kind:'build-home-guided';tier:HomeTierId}
 |{label:string;primary?:boolean;kind:'open-ccna'};

export type HomeTierId='essential-home'|'prosumer-home'|'homelab-home';

export interface DeviceOptionTier{
 id:HomeTierId;
 title:string;
 subtitle:string;
 devices:string[];
 protocols:{name:string;why:string}[];
 benefits:string[];
 tradeoff:string;
 /** Planner requirements profile used when building this option live on the map. */
 planPreset:{tier:'home'|'small-business';users:number;wired:number;wireless:boolean;cameras:number;servers:number;redundancy:'none'|'basic'|'high';vendor:'cisco'|'any'};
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
};

/** Offline natural-language router matching learner questions to structured multi-angle answers + live labs. */
export function answerQuestion(rawQuery:string):CoachAnswer{
 const q=rawQuery.trim().toLowerCase();
 if(!q||/\bccna\b|study plan|pop\s*quiz|exam|certification|multiple choice/.test(q))return TOPICS.ccna;
 if(/\bhome\b|house|apartment|wifi at home|home network|benefit.*device|options of device|which device/.test(q))return TOPICS['home-build'];
 if(/\bbgp\b|autonomous system|\basn\b|dual.?isp|two isp|peering|local.?pref|prepend/.test(q))return TOPICS.bgp;
 if(/\bvlan\b|trunk|802\.1q|\barp\b|default gateway|mac address/.test(q))return TOPICS.vlans;
 if(/\bospf\b|\beigrp\b|static route|routing|longest prefix|administrative distance|\bad\b/.test(q))return TOPICS.routing;
 // Default helpful guide: BGP vs alternatives when asking about "difference" or "alternatives", else CCNA study roadmap
 if(/difference|alternative|compare|vs\b/.test(q))return TOPICS.bgp;
 return TOPICS.ccna;
}
