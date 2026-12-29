/* Scenario builders for the how-to library (v38, /tmp/atlas/specs38/HOWTO-CATALOG.md).

   A scenario is a complete, working network for one situation — "a branch with two ISPs", "web/app/DB behind a DMZ" —
   built from catalog hardware only, racked, cabled with the right optics and power, configured per vendor, and verified
   by the planner's own checks. `planNetwork({tier, scenario})` returns the usual Plan, so every consumer (the build
   guide, the BOM, the board) keeps working unchanged.

   ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
   API for the learn agent (how-to guides). Nothing here writes guide prose: these give you the network and its facts.

     import {SCENARIOS, planScenario, scenarioPlan} from '../planner/index.ts';

     SCENARIOS                      // ScenarioInfo[] — id, title, goal, what it teaches, the request it plans
     planScenario('sdwan-branch')   // → Plan (board, bom, vlans, cabling, config, checks, buildGuide, warnings)
     scenarioPlan('sdwan-branch')   // → {info, plan} when you want both without a second lookup

   Each Plan carries what a guide needs step by step:
     plan.board        the finished network (devices, racks, cables, optics, power cords, configs)
     plan.buildGuide   ordered BuildStep[] (phase, device, title, why, cli/ui/apply, verify) — the same steps the
                       Build-guide panel runs, so a how-to can quote or run them
     plan.checks       the verification list, already green ({label, ok, detail})
     plan.cabling      every run: from, to, cable type, why
     plan.bom          every part with quantity and why (optics counted per link end, spares separate)
     plan.config       the configuration narrative in order
     plan.warnings     honest limits — what the lab does not simulate for this scenario
   `ScenarioInfo.engineGaps` lists what real gear does that Atlas does not (the guide shows those as "on real gear"). */
import type {Plan,PlanRequest,NetworkTier} from '../types.ts';
import type {Draft} from '../campus.ts';

export type ScenarioId='home'|'small-office'|'sdwan-branch'|'remote-ring'|'app-hosting'|'campus'|'multisite-vpn'|'dc-evpn'|'ai-pod'|'colo-mmr'|'dr-pair'|'dual-isp-campus'|'bgp-te'|'mpls-l3vpn'|'dot1x-nac'|'multicast-video'|'capstone'|'full-build';
export type ScenarioInfo={
 id:ScenarioId;
 title:string;
 /** One sentence: what the finished network does. */goal:string;
 /** What a learner practises here. */teaches:string[];
 /** The request `planScenario` plans (merge overrides on top). */request:PlanRequest;
 /** What real gear does that this lab does not simulate — a guide shows these as "on real gear" steps. */engineGaps:string[];
};
/** A scenario builder: the same shape every tier planner returns. */
export type ScenarioBuild=(req:PlanRequest)=>Draft|(Draft&{extra:(b:import('../../board.ts').Board)=>import('../verify.ts').Check[]});

const req=(tier:NetworkTier,o:Partial<PlanRequest>={}):PlanRequest=>({tier,users:25,wiredDevices:25,wifi:true,voip:true,cameras:0,servers:1,guestWifi:true,redundancy:'basic',sites:1,internetMbps:1000,budget:'medium',growthPct:20,...o} as PlanRequest);

export const SCENARIO_INFO:ScenarioInfo[]=[
 {id:'home',title:'Home network',goal:'Fibre internet, family Wi-Fi, an isolated guest network and two wired PCs.',
  teaches:['NAT and DHCP on a consumer router','Guest network isolation','Wi-Fi SSIDs and WPA2/WPA3','Where the ONT ends and your network starts'],
  request:req('home',{users:4,wiredDevices:2,servers:0,voip:false,redundancy:'none',internetMbps:1000,scenario:'home'}),
  engineGaps:['WPA-Enterprise and 802.1X are not simulated — the lab uses WPA2/WPA3-Personal.']},
 {id:'small-office',title:'Small office',goal:'25 staff with voice, guest Wi-Fi, cameras and a file server behind one firewall, in one rack.',
  teaches:['VLANs per purpose and an 802.1Q trunk','Router-on-a-stick on a firewall','Voice VLAN and PoE budgets','DHCP snooping and port security','Zone policy: guest to the internet only'],
  request:req('small-business',{users:25,wiredDevices:25,cameras:4,servers:1,scenario:'small-office'}),
  engineGaps:['802.1X / NAC and WPA-Enterprise are not simulated.','A call manager is not modelled: DHCP option 150 is configuration only.']},
 {id:'sdwan-branch',title:'Branch with dual ISPs (SD-WAN pattern)',goal:'A hub and two branches, each branch on two ISPs, with IPsec overlays that fail over on their own.',
  teaches:['IPsec VTI tunnels over two different ISPs','IP SLA probes and tracked routes','Failover without user action','Local internet breakout with NAT','QoS for voice on a tunnel'],
  request:req('commercial',{users:60,wiredDevices:60,sites:3,servers:2,internetMbps:1000,redundancy:'basic',scenario:'sdwan-branch'}),
  engineGaps:['FortiOS `config system sdwan` member selection is not simulated: the lab fails over with IP SLA and tracked routes instead.','Per-application steering (NBAR) is partial.','DMVPN / NHRP spoke-to-spoke is not simulated.']},
 {id:'remote-ring',title:'4-Site Remote WAN Ring (OSPF failover)',goal:'Four remote locations wired in a closed fiber ring so cutting any link automatically reroutes traffic the other way around.',
  teaches:['Closed 4-site WAN ring topology','OSPF Area 0 dynamic routing & ECMP','Passive LAN interfaces','Automatic ring-break failover','Load & tweak rollout across sites'],
  request:req('commercial',{users:80,wiredDevices:80,sites:4,servers:2,internetMbps:1000,redundancy:'high',scenario:'remote-ring'}),
  engineGaps:['Sub-second optical protection (SONET/SDH or BFD timers below 50 ms) is simplified to OSPF reconvergence on link cut.']},
 {id:'app-hosting',title:'App hosting: web, app and database tiers',goal:'Publish a web site through a firewall DMZ, with app and database tiers that only talk to their neighbour.',
  teaches:['DMZ, app and database segmentation','Destination NAT (a published VIP)','A tiered security policy matrix','Two web servers sharing one address with ECMP','Firewall HA'],
  request:req('commercial',{users:0,wiredDevices:0,wifi:false,voip:false,guestWifi:false,servers:6,redundancy:'high',internetMbps:1000,scenario:'app-hosting'}),
  engineGaps:['No load-balancer appliance in the catalog: the lab publishes the site with ECMP anycast (two web servers announcing one address).','TLS certificate validation is not simulated — HTTPS is a service flag.','A database is reachability on its port, not a database protocol.']},
 {id:'campus',title:'Campus: core, distribution, access',goal:'Three buildings and 600 users on a routed campus with Wi-Fi, voice, guest and a firewall pair.',
  teaches:['Three-tier design and where layer 3 starts','HSRP gateways with tracking','OSPF between core and distribution','Voice VLAN, DHCP snooping and dynamic ARP inspection','Per-SSID VLANs'],
  request:req('enterprise',{users:600,wiredDevices:600,cameras:12,servers:4,sites:1,redundancy:'high',internetMbps:1000,scenario:'campus'}),
  engineGaps:['802.1X / MAB with dynamic VLANs and a NAC appliance are not simulated — the guide shows them as real-gear steps.','No wireless LAN controller in the catalog: access points are standalone.','Multicast (paging, IPTV) is not simulated.']},
 {id:'multisite-vpn',title:'Multi-site VPN',goal:'A head office and three sites joined over the internet, with central services at HQ.',
  teaches:['IPsec VTI between sites','Routing over tunnels','Hub-and-spoke reachability','What overlapping subnets break'],
  request:req('commercial',{users:120,wiredDevices:120,sites:4,servers:2,redundancy:'basic',scenario:'multisite-vpn'}),
  engineGaps:['DMVPN is not simulated; each site has its own tunnel to the hub.','Meraki Auto VPN is simplified.']},
 {id:'dc-evpn',title:'Data center leaf–spine with EVPN/VXLAN',goal:'A two-spine, four-leaf fabric with an EVPN overlay, border leaves, out-of-band management and A/B power.',
  teaches:['eBGP underlay with ECMP','VXLAN tunnels and VNIs','Anycast gateways on the leaves','Border leaves to the internet edge','Out-of-band management on mgmt0'],
  request:req('data-center',{users:0,servers:32,racks:4,serversPerRack:8,vendor:'cisco',redundancy:'high',east_west_gbps:1600,scenario:'dc-evpn'}),
  engineGaps:['Junos EVPN is partial.','Multi-site EVPN (DCI) is not simulated.','Built on Nexus by default: the same design runs on Arista EOS (pass vendor:\'arista\'), where a few interface names still read back differently in this lab.']},
 {id:'ai-pod',title:'AI / GPU pod',goal:'GPU racks on a lossless back-end fabric, with the front-end network, out-of-band and busbar power.',
  teaches:['A back-end fabric separate from the front end','Lossless Ethernet: PFC and ECN','ECMP across spines for all-reduce traffic','Busbar power and liquid cooling'],
  request:req('data-center',{users:0,servers:16,racks:2,serversPerRack:8,vendor:'meta-ocp',redundancy:'high',budget:'high',east_west_gbps:6400,scenario:'ai-pod'}),
  engineGaps:['In-network reduction (SHARP) is not simulated.','The InfiniBand subnet manager is modelled lightly.']},
 {id:'dual-isp-campus',title:'Dual ISP · HSRP · EtherChannel campus',goal:'Two providers, two NAT routers, an HSRP distribution pair with an EtherChannel, and four dual-homed access switches.',
  teaches:['One gateway address shared by two switches (HSRP)','Bundling two links with LACP into one EtherChannel','Routed links between the edge and the distribution layer','Dual-homed access switches and what spanning tree does with them','NAT to two providers with a backup default route'],
  request:req('commercial',{users:50,wiredDevices:50,wifi:false,voip:false,guestWifi:false,servers:1,redundancy:'high',internetMbps:1000,scenario:'dual-isp-campus'}),
  engineGaps:['HSRP interface tracking is configuration only in this lab: failover follows the switch, not its uplink.','The distribution pair is two independent switches (no stack or MLAG), so one access uplink is blocked by spanning tree, as in the drawing.']},
 {id:'bgp-te',title:'Enterprise BGP traffic engineering',goal:'A dual-homed AS that chooses its exit with local-preference, steers inbound with AS-path prepend and MED, and uses route reflectors instead of a full mesh.',
  teaches:['Local-preference for outbound path selection','AS-path prepend and MED for inbound','Route reflectors and cluster IDs','iBGP on loopbacks with next-hop-self','Reading a BGP best-path decision'],
  request:req('enterprise',{users:10,wiredDevices:10,wifi:false,voip:false,guestWifi:false,servers:0,redundancy:'high',internetMbps:1000,scenario:'bgp-te'}),
  engineGaps:['Every AS uses default best-path rules; real providers often override customer prepends with their own local-preference.','Cisco and Arista only: on Junos this lab does not keep a BGP group\'s local-address, so loopback-sourced iBGP never comes up.']},
 {id:'mpls-l3vpn',title:'Service provider MPLS L3VPN',goal:'Two customers with the same private addresses, carried across one MPLS core and kept apart by VRFs, route distinguishers and route targets.',
  teaches:['VRFs and overlapping address space','Route distinguishers vs route targets','MP-BGP VPNv4 between PEs','LDP and label switching in the P core','PE–CE routing'],
  request:req('enterprise',{users:4,wiredDevices:4,wifi:false,voip:false,guestWifi:false,servers:0,redundancy:'none',internetMbps:1000,scenario:'mpls-l3vpn'}),
  engineGaps:['No inter-AS options, no Carrier Supporting Carrier, no traffic engineering tunnels.']},
 {id:'dot1x-nac',title:'Campus 802.1X network access control',goal:'Every access port authenticates: 802.1X for managed PCs, MAB for phones and printers, a guest / auth-fail VLAN (900) for failures and a critical VLAN (950) when RADIUS is down.',
  teaches:['802.1X, EAP and the RADIUS exchange','MAB for devices without a supplicant','Dynamic VLAN assignment','Guest / auth-fail and critical VLANs','Multi-domain ports (phone + PC)'],
  request:req('commercial',{users:20,wiredDevices:20,wifi:false,voip:true,guestWifi:false,servers:2,redundancy:'none',internetMbps:500,scenario:'dot1x-nac'}),
  engineGaps:['EAP methods are modelled as success/failure; certificates and posture assessment are not simulated.']},
 {id:'multicast-video',title:'Live multicast video',goal:'One source streams to a group; PIM sparse mode with a rendezvous point builds the tree and IGMP snooping keeps the stream off ports that did not join.',
  teaches:['IGMP joins and leaves','PIM-SM, the RP and the shortest-path tree','RPF checks','IGMP snooping and the querier','Why an unjoined host sees nothing'],
  request:req('commercial',{users:10,wiredDevices:10,wifi:false,voip:false,guestWifi:false,servers:1,redundancy:'none',internetMbps:500,scenario:'multicast-video'}),
  engineGaps:['No Auto-RP or BSR (the RP is static), no SSM ranges, no MSDP.']},
 {id:'capstone',title:'Enterprise HQ + data centre + WAN (capstone)',goal:'One company with every hard design at once: 802.1X at HQ, dual-ISP BGP traffic engineering, an MPLS L3VPN to two branches, an EVPN/VXLAN data centre with dual-homed servers, and multicast video from the data centre to HQ.',
  teaches:['How five designs fit together in one network','Where a VPN meets an enterprise (redistribution at the CE)','Why multicast needs a routed path, not a VPN','Reading one failure across several domains','Building in an order that lets you verify as you go'],
  request:req('enterprise',{users:60,wiredDevices:40,wifi:false,voip:true,guestWifi:false,servers:3,redundancy:'high',internetMbps:1000,scenario:'capstone'}),
  engineGaps:['Multicast VPN (mVPN) is not simulated: the stream crosses the dark fibre, not the L3VPN.','The HQ core is a single switch; a paired core with a shared gateway is the dual-ISP campus how-to.']},
 {id:'full-build',title:'Build a complete network',goal:'The smallest network with every role: an edge router on the provider circuit, a firewall with outside / inside / DMZ zones, a distribution pair with shared gateways, an access switch with a voice VLAN, and a server in the DMZ with bonded NICs.',
  teaches:['What each box is responsible for, and what it is not','Three firewall zones, NAT and a published service','VLANs, trunks and a shared gateway on a distribution pair','Access ports with a voice VLAN','A server\'s own network side: bonding, a static address and its gateway'],
  request:req('small-business',{users:20,wiredDevices:12,wifi:false,voip:true,guestWifi:false,servers:1,redundancy:'basic',internetMbps:500,scenario:'full-build'}),
  engineGaps:['One firewall and one access switch: the smallest complete build, not a resilient one.','The firewall is a FortiGate 100F, or a Palo Alto PA-3220 with budget:\'high\'; the edge router follows `vendor` (Cisco, Arista, Juniper) and the switches are Catalyst in every variant — the dual-ISP campus how-to is the multi-vendor switching path.','The published address answers its service but not an ICMP ping from the internet (the firewalls do not admit ICMP to a translated address yet).']},
 {id:'colo-mmr',title:'Colocation cage and meet-me room',goal:'Your cage in a colo with two carriers, BGP to both, cross-connects through the meet-me room.',
  teaches:['Cross-connects and the demarcation point','eBGP to two carriers','Making one carrier primary','Single-mode optics and light budgets'],
  request:req('commercial',{users:0,wiredDevices:0,wifi:false,voip:false,guestWifi:false,servers:4,redundancy:'high',internetMbps:10000,scenario:'colo-mmr'}),
  engineGaps:['The LOA/CFA cross-connect workflow is documentation: the record fields are not modelled.','BGP communities and full-table filtering are summarised.']},
 {id:'dr-pair',title:'Disaster-recovery pair',goal:'A primary site and a DR site with replication between them and a documented failover.',
  teaches:['Two sites joined by a dedicated circuit and an IPsec backup','Replication traffic on its own segment','Why DNS TTL decides your recovery time','Measuring a failover drill'],
  request:req('commercial',{users:0,wiredDevices:0,wifi:false,voip:false,guestWifi:false,servers:4,redundancy:'high',scenario:'dr-pair'}),
  engineGaps:['Health-checked DNS (GSLB) is not simulated: failover is a documented DNS change.','BGP conditional advertisement is not simulated.','Storage replication is modelled as a traffic flow, not a protocol.']},
];
export const SCENARIOS=SCENARIO_INFO;
export const scenarioInfo=(id:ScenarioId):ScenarioInfo|undefined=>SCENARIO_INFO.find(s=>s.id===id);
export const SCENARIO_IDS=SCENARIO_INFO.map(s=>s.id);
export type {Plan};
