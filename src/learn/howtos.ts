/* v38 how-to library content (spec: /tmp/atlas/specs38/HOWTO-CATALOG.md).
   The planner's scenario builders (src/planner/scenarios/*, planner agent) produce each network — catalog hardware only,
   racked, cabled, configured per vendor and verified. This file adds the teaching layer on top: level, vendors, the
   routing/security story, the faults to practise, and the steps the lab cannot verify ("on real gear"). Every fact table
   (topology, addressing, cabling, configuration, checks) is DERIVED from the planned board so the guide can never disagree
   with the network it builds. */
import type {Board,Device} from '../board.ts';
import {planScenario,scenarioInfo,SCENARIO_IDS,type ScenarioId} from '../planner/index.ts';
import type {Plan} from '../planner/types.ts';
import {deviceModelLabel} from '../references.ts';
import {deviceRole} from '../roles.ts';
import {reach,runCfg as runCfg0} from '../exercises/kit.ts';
import {ports} from '../board.ts';
import {portDisplayName} from '../portNames.ts';
import {typeGuideStep,pingReached} from '../ui/guideRunner.ts';
import type {CliSession} from '../cli/ios.ts';
import type {BuildStep} from '../planner/guide.ts';
import {createNetRuntime} from '../net/engine.ts';
import {runHostCommand} from '../hostShell.ts';
import {fhrpName} from '../planner/kit.ts';
import {verifyFor,familyOf,commandsFor} from '../cli/intents.ts';
import {stpPriority} from '../net/topology.ts';
import {stpPrioritySet,junosVstp} from '../net/stpSet.ts';
import {pathOf as lpPath} from './protocolLab.ts';
import type {WhyTopic} from './why.ts';
import {fromBuildSteps,phaseTitle,type GuideStep,type HowTo,type GuideMode,type GuideTarget} from './howto.ts';

export type HowToLevel='beginner'|'intermediate'|'expert';
export type HowToCategory='Home & office'|'WAN & sites'|'Applications'|'Data center';
export type HowToFault={title:string;symptom:string;fix:string;layer:1|2|3|4|7;/** Failure-lab cause to practise it, when one exists (src/net/faults.ts). */drill?:string};
export type HowToMeta={id:ScenarioId;level:HowToLevel;category:HowToCategory;vendors:string[];minutes:number;
 /** One-line routing story and security story (the derived tables carry the numbers). */routing:string;security:string;
 faults:HowToFault[];
 /** Real-world steps the lab cannot verify (features.ts not-simulated); shown as "On real gear", manual tick. */realGear:{title:string;why:string;how:string[];/** only for this vendor variant */vendor?:HowToVendor}[];
 /** Verification the guide adds after the build (each must be checkable on the board via the planner probes). */verify:string[]};

export const HOWTO_META:HowToMeta[]=[
 {id:'home',level:'beginner',category:'Home & office',vendors:['TP-Link','Nokia','Ubiquiti','Dell'],minutes:25,
  routing:'One default route to the ISP; the router translates every home address to its one public address (NAT).',
  security:'Strong admin password, WPS and remote management off, WPA2/WPA3, guest network isolated from the home LAN.',
  faults:[{title:'Laptop joined the guest network',symptom:'It reaches the internet but not the printer or PC-1.',fix:'Forget HOME-GUEST and join HOME.',layer:2},
   {title:'Double NAT',symptom:'Port forwards and game consoles fail; the router WAN has a 192.168.x.x address.',fix:'Put the ISP box in bridge mode or use the ONT directly.',layer:3},
   {title:'Weak Wi-Fi in far rooms',symptom:'Low signal, slow speeds.',fix:'Move the mesh AP halfway; avoid walls and the kitchen.',layer:1,drill:'wifi-interference'}],
  realGear:[],verify:['PC reaches its gateway','PC reaches the internet through NAT','Laptop reaches PC-1','Guest reaches the internet','Guest cannot reach PC-1']},
 {id:'small-office',level:'beginner',category:'Home & office',vendors:['Cisco','Fortinet','Ubiquiti','Dell'],minutes:60,
  routing:'The firewall routes every VLAN (VLAN interfaces on an 802.1Q trunk) and has the default route to the ISP.',
  security:'Zones per VLAN: staff to everything, guest to the internet only, cameras to the NVR only, management from admin hosts; switch port security, BPDU guard, DHCP snooping, SSH only.',
  faults:[{title:'Trunk missing a VLAN',symptom:'Phones get no address; staff are fine.',fix:'Add VLAN 20 to the trunk allowed list on both ends.',layer:2},
   {title:'Rogue DHCP server',symptom:'PCs get 192.168.0.x from a home router someone plugged in.',fix:'DHCP snooping with only the uplink trusted.',layer:2,drill:'rogue-dhcp'},
   {title:'PoE budget exceeded',symptom:'The last camera or AP keeps rebooting.',fix:'Move it to another switch or lower PoE classes.',layer:1,drill:'poe-overload'}],
  realGear:[{title:'802.1X on desk ports (NAC)',why:'Real offices authenticate each wired device before it gets a VLAN; the lab authorises any port that links up.',how:['aaa new-model','dot1x system-auth-control','interface range Gi1/0/1-40','authentication port-control auto','dot1x pae authenticator']},
   {title:'Call manager option 150',why:'Phones download their configuration from a call manager; the lab hands out the option but has no call manager.',how:['On the DHCP server: option 150 ip <call manager address>']}],
  verify:['Staff PC reaches the file server','Phone gets a voice VLAN address','Guest reaches the internet only','Camera reaches the NVR, not the internet']},
 {id:'sdwan-branch',level:'intermediate',category:'WAN & sites',vendors:['Fortinet','Cisco','Meraki'],minutes:90,
  routing:'Each branch has two IPsec tunnels to the hub, one per ISP; an IP SLA probe watches the primary and a tracked route moves traffic to the backup on its own; internet traffic breaks out locally with NAT.',
  security:'IKEv2 with AES-256/SHA-256, a pre-shared key per tunnel (lab), firewall policies per zone, guest to the internet only, no NAT on tunnel traffic.',
  faults:[{title:'Tunnel MTU black hole',symptom:'Ping works, web pages hang.',fix:'Lower the tunnel MTU to 1400 and clamp TCP MSS to 1360.',layer:3,drill:'mtu-blackhole'},
   {title:'Asymmetric return path',symptom:'Sessions start then die after failover.',fix:'Prefer the same tunnel both ways (route costs / local preference).',layer:3,drill:'asymmetric-routing'},
   {title:'IKE proposal mismatch',symptom:'Tunnel stays down; logs show NO_PROPOSAL_CHOSEN.',fix:'Match encryption, hash and DH group on both ends.',layer:3}],
  realGear:[{title:'SD-WAN member rules and SLA steering (FortiOS)',why:'Real SD-WAN picks the best link per application from live latency/jitter/loss; the lab fails over with IP SLA and tracked routes.',vendor:'fortinet',how:['config system sdwan','set status enable','config members','edit 1 set interface "HUB-A" next','edit 2 set interface "HUB-B" next end','config health-check','edit "HQ" set server "10.255.0.1" set members 1 2 next end','config service','edit 1 set name "voice" set dst "HQ-LAN" set mode sla set priority-members 1 2 next end','end']},
   {title:'Meraki Auto VPN uplink selection',vendor:'meraki',why:'Dashboard-only feature.',how:['Security & SD-WAN → SD-WAN & traffic shaping → Uplink selection: VoIP prefers WAN 1 with SLA']},
   {title:'Application-aware routing with a Catalyst SD-WAN controller',vendor:'cisco',why:'Controller-mode SD-WAN (vManage/vSmart) is not in the catalog; the lab steers with IP SLA, tracked routes and PBR in autonomous IOS-XE.',how:['Onboard the C8300 to SD-WAN Manager (controller mode)','Policies → Application-aware routing: VoIP SLA class 150 ms / 30 ms / 2 %, preferred color biz-internet']}],
  verify:['Both tunnels up at every branch','Branch reaches the HQ server','Shut ISP-A: traffic moves to the backup tunnel','Guest breaks out locally and cannot reach HQ']},
 {id:'remote-ring',level:'intermediate',category:'WAN & sites',vendors:['Cisco','Arista','Juniper'],minutes:75,
  routing:'Four remote sites connected in a closed fiber ring (A ↔ B ↔ C ↔ D ↔ A) on /30 point-to-point links in 10.250.0.0/28. OSPF Area 0 runs on all four ring segments with Loopback0 router-IDs (10.255.5.1–.4) and passive LAN ports; Site A and Site C sit on opposite sides with equal-cost paths.',
  security:'SSH v2 management restricted to the dedicated SERVERS subnets (10.51.10.0/24 and 10.53.10.0/24); user LANs are passive in OSPF so end devices cannot inject rogue routes.',
  faults:[{title:'Duplicate OSPF router-ID after cloning Site A',symptom:'Adjacency flaps or routes disappear between two ring sites.',fix:'Change Loopback0 and OSPF router-id on each site (10.255.5.1–.4) before running the pasted config.',layer:3},
   {title:'Missing passive-interface on user LAN',symptom:'OSPF sends hellos into the user VLAN.',fix:'Mark each site LAN port passive in OSPF (IOS/EOS: passive-interface <port>; Junos: set protocols ospf area 0.0.0.0 interface <port>.0 passive).',layer:3},
   {title:'Ring fiber cut between Site A and Site B',symptom:'Direct link drops, but OSPF reconverges around C and D.',fix:'Verify OSPF neighbours and routes on SITEB-RTR (IOS/EOS: show ip ospf neighbor / show ip route; Junos: show ospf neighbor / show route); repair the A↔B fiber.',layer:1}],
  realGear:[{title:'BFD for sub-second ring failover',why:'OSPF dead timers default to 40 seconds; real WAN rings pair OSPF with BFD (50 ms × 3) so a dark-fiber cut fails over in ~150 ms.',how:['IOS/EOS: bfd interval 50 min_rx 50 multiplier 3 on ring ports + bfd all-interfaces under OSPF','Junos: set protocols ospf area 0.0.0.0 interface <ring>.0 bfd-liveness-detection minimum-interval 50 multiplier 3']}],
  verify:['Every site router has 2 FULL OSPF neighbours','SITEB-PC reaches SITEA-SRV (10.51.10.10)','SITEC-PC reaches SITEA-SRV with ECMP','Cut the SITEA↔SITEB fiber: SITEB-PC still reaches SITEA-SRV via C and D']},
 {id:'app-hosting',level:'intermediate',category:'Applications',vendors:['Palo Alto Networks','Fortinet','Arista','Dell','Opengear'],minutes:90,
  routing:'The edge firewall publishes the site with destination NAT; the two web servers announce the same address with BGP so the leaves load-share (ECMP); app and database tiers route through the internal firewall.',
  security:'Internet → web on 443 only; web → app on 8443; app → database on 5432; everyone → DNS/NTP; SSH only from the bastion; everything else denied and logged; firewall HA.',
  faults:[{title:'DNAT without a security rule',symptom:'The VIP answers ping from inside but the internet times out.',fix:'Add the allow rule for the post-NAT destination zone.',layer:3},
   {title:'Leaf peer link down',symptom:'Half the servers lose their gateway.',fix:'Restore the LEAF-1↔LEAF-2 trunk: the tier VLANs and the VRRP hellos cross it (the lab pair is two switches, not an MLAG domain).',layer:2},
   {title:'DNS points at the private address',symptom:'Works inside, fails outside.',fix:'Publish the public VIP in the external zone.',layer:7,drill:'dns-misconfig'}],
  realGear:[{title:'Load-balancer health checks',why:'No load-balancer appliance in the catalog; ECMP removes a dead server only when its BGP session drops.',how:['On a real LB: pool with HTTP health check GET /health every 5 s, 3 failures to mark down']},
   {title:'TLS certificates',why:'HTTPS is a service flag in the lab; certificate chains and expiry are not checked.',how:['Install the certificate and full chain on both web servers','Check expiry and SANs with openssl s_client -connect www.example.lab:443']}],
  verify:['Internet client opens https://www.example.lab','Internet cannot reach the database','App reaches the database on 5432','One web server down: the site still answers']},
 {id:'campus',level:'intermediate',category:'Home & office',vendors:['Cisco','Fortinet','Juniper','HPE Aruba'],minutes:120,
  routing:'OSPF area 0 between core and distribution with /31 links; HSRP gateways on the distribution SVIs with uplink tracking; the firewall pair originates the default route.',
  security:'Voice and data separated; DHCP snooping and dynamic ARP inspection on access; guest in its own VRF to the internet only; AAA for device logins.',
  faults:[{title:'Spanning-tree root on an access switch',symptom:'Traffic between floors takes the long way; one uplink is idle.',fix:'Remove the lower priority from the access switch that took the root, then set the distribution switches as root primary/secondary (nothing beats priority 0).',layer:2,drill:'stp-root-access'},
   {title:'HSRP without preempt',symptom:'After a repair the backup keeps the gateway.',fix:'standby <n> preempt on the primary.',layer:3},
   {title:'OSPF MTU mismatch',symptom:'Neighbours stuck in EXSTART.',fix:'Match the interface MTU on both ends.',layer:3,drill:'ospf-mtu'}],
  realGear:[{title:'802.1X / MAB with dynamic VLANs',why:'Identity-based access needs a NAC server (ISE/ClearPass), not in the catalog and not simulated.',how:['aaa authentication dot1x default group radius','authentication order dot1x mab','authentication event fail action authorize vlan 40']},
   {title:'WPA2/WPA3-Enterprise on the corporate SSID',why:'Not simulated; the lab uses WPA2/WPA3-Personal.',how:['SSID CORP: security WPA3-Enterprise, RADIUS server 10.30.1.10']}],
  verify:['User reaches the servers','Phone lands in the voice VLAN','Guest reaches the internet only','Distribution failover keeps the gateway']},
 {id:'multisite-vpn',level:'intermediate',category:'WAN & sites',vendors:['Fortinet','Cisco','Ubiquiti','Meraki'],minutes:75,
  routing:'Each site has an IPsec VTI to HQ; routes over the tunnels reach every other site through the hub.',
  security:'Per-site policies, central services at HQ only, remote-user VPN pool separate from site LANs.',
  faults:[{title:'Overlapping subnets',symptom:'Two sites both use 192.168.1.0/24; one cannot reach the other.',fix:'Renumber one site or NAT it into a unique range.',layer:3,drill:'duplicate-ip'},
   {title:'Missing return route',symptom:'Site → HQ works one way only.',fix:'Add the site prefix on the hub towards its tunnel.',layer:3}],
  realGear:[{title:'DMVPN spoke-to-spoke',why:'Not simulated; site-to-site traffic hairpins through HQ.',how:['interface Tunnel0','ip nhrp network-id 1','tunnel mode gre multipoint']}],
  verify:['Each site reaches the HQ server','Site to site works through the hub']},
 {id:'dc-evpn',level:'expert',category:'Data center',vendors:['Arista','Cisco','Palo Alto Networks','Juniper','Dell','Opengear'],minutes:150,
  routing:'eBGP underlay (one AS per leaf, spines shared) with ECMP; EVPN over the loopbacks; anycast gateways on the leaves; border leaves to the firewall and edge routers.',
  security:'Tenant VRFs separated; traffic between VRFs only through the firewall; management only out of band (mgmt0 in a management VRF).',
  faults:[{title:'Underlay MTU too small for VXLAN',symptom:'Small pings pass, large transfers stall.',fix:'Jumbo MTU on every fabric link — 9216 on NX-OS, 9214 on Arista EOS (VXLAN adds 50 bytes, so ≥ 1550 is the minimum).',layer:3,drill:'mtu-blackhole'},
   {title:'ECMP polarisation',symptom:'One spine link at 90 %, the other idle.',fix:'Use different hash seeds per tier.',layer:3,drill:'ecmp-polarization'},
   {title:'MPO polarity wrong',symptom:'Trunk lit but no link on any lane.',fix:'Method B trunk with A-to-B cords or flip the cassette.',layer:1,drill:'mpo-polarity'}],
  realGear:[{title:'Multi-site EVPN (DCI)',why:'Not simulated.',how:['Border gateways with EVPN multi-site, a separate DCI VNI range']}],
  verify:['Underlay BGP sessions established','Two equal paths leaf to leaf','Same subnet works across leaves (VXLAN)','A spine failure reconverges']},
 {id:'ai-pod',level:'expert',category:'Data center',vendors:['NVIDIA','Arista','Meta','Opengear'],minutes:150,
  routing:'eBGP with ECMP on a back-end fabric separate from the front-end network; every GPU NIC has its own routed link.',
  security:'Back end isolated (no internet path); front end through the firewall; management out of band.',
  faults:[{title:'PFC storm',symptom:'All-reduce stalls; pause frames everywhere.',fix:'Enable the PFC watchdog; find the stuck receiver.',layer:2,drill:'pfc-storm'},
   {title:'Microbursts drop RDMA',symptom:'Retransmits at low average load.',fix:'ECN marking thresholds; check buffer profile.',layer:2,drill:'microburst'}],
  realGear:[{title:'In-network reduction (SHARP)',why:'Not simulated.',how:['Enable SHARP on the IB fabric manager for the job partition']}],
  verify:['Every GPU NIC link up at 800G','Two spine paths for every leaf','The AI job reaches its bandwidth target']},
 {id:'dual-isp-campus',level:'intermediate',category:'WAN & sites',vendors:['Cisco','Arista','Juniper','HPE Aruba','Dell'],minutes:90,
  routing:'R1 and R2 each have a circuit to both providers and NAT the campus behind their primary circuit; four routed /24 links join them to D-SW1 and D-SW2, which default to their own router and fall back to the other; the user VLANs live on the distribution SVIs.',
  security:'Only the edge routers face the internet (per-egress NAT overload: one rule per provider circuit, no inbound translations); the access layer is pure layer 2 with spanning tree blocking the redundant uplinks; management by SSH.',
  faults:[{title:'HSRP without preempt',symptom:'After D-SW1 comes back, D-SW2 keeps answering for the .1 gateway.',fix:'standby <vlan> preempt on D-SW1 (priority 110).',layer:3},
   {title:'EtherChannel member mismatch',symptom:'show etherchannel summary shows one port (I) individual or (s) suspended.',fix:'Same speed, mode trunk and allowed VLANs on both members; channel-group 1 mode active on both ends.',layer:2},
   {title:'Spanning-tree root on an access switch',symptom:'Inter-VLAN traffic hairpins through an access switch; the EtherChannel sits idle.',fix:'no spanning-tree vlan 1-4094 priority on the access switch that took the root, then spanning-tree vlan 10-40 root primary on D-SW1, secondary on D-SW2.',layer:2,drill:'stp-root-access'}],
  realGear:[{vendor:'cisco',title:'HSRP interface tracking (standby track)',why:'In this lab HSRP fails over with the switch, not with its uplink: tracking an uplink is configuration only.',how:['track 1 interface GigabitEthernet1/0/48 line-protocol','interface Vlan10','standby 10 track 1 decrement 20']},
   {vendor:'arista',title:'VRRP uplink tracking (tracked object)',why:'In this lab VRRP fails over with the switch, not with its uplink: tracking an uplink is configuration only.',how:['track UPLINK interface Ethernet48 line-protocol','interface Vlan10','vrrp 10 tracked-object UPLINK decrement 20']},
   {vendor:'juniper',title:'VRRP interface tracking (track interface … priority-cost)',why:'In this lab VRRP fails over with the switch, not with its uplink: tracking an uplink is configuration only.',how:['set interfaces irb unit 10 family inet address 192.168.1.254/24 vrrp-group 10 track interface ge-0/0/47 priority-cost 20','commit']},
   {vendor:'aruba',title:'VRRP tracking (track … interface)',why:'In this lab VRRP fails over with the switch, not with its uplink: tracking an uplink is configuration only.',how:['vrrp track 1','track interface 1/1/48','interface vlan 10','vrrp 10 address-family ipv4','track 1']}],
  verify:['PC1 reaches 8.8.8.8 through NAT','Pull R1’s ISP-1 circuit: PC1 still reaches 8.8.8.8, translated to 198.51.100.6 (R1’s ISP-2 address)','PCs in VLANs 10–40 reach each other through the HSRP gateway .1','The EtherChannel is up with both members bundled','Power off D-SW1: hosts keep their gateway','Power off R1: the campus stays online','Cut A-SW1’s D-SW1 uplink: PC1 stays online through D-SW2']},

 {id:'bgp-te',level:'expert',category:'WAN & sites',vendors:['Cisco','Arista'],minutes:120,
  routing:'AS 65010 is dual-homed to ISP-A (AS 64501) and ISP-B (AS 64502) from EDGE-A and EDGE-B; OSPF carries the loopbacks inside; iBGP runs on loopbacks to two route reflectors (RR-1, RR-2, one cluster ID) with next-hop-self on the edges. Local-preference 200 on routes from ISP-A makes it the outbound exit; AS-path prepend ×2 and MED 200 toward ISP-B make the internet come back through ISP-A.',
  security:'Only 203.0.113.0/24 is announced (network statement, no redistribution); providers see only the edge links; management by SSH; in production add prefix-lists on every eBGP session, maximum-prefix and TTL security.',
  faults:[{title:'Missing next-hop-self on an edge',symptom:'CORE-1 has the internet routes in BGP but not in its routing table; show ip bgp shows no ">" best path (next hop 192.0.2.1 unreachable).',fix:'neighbor <RR> next-hop-self on EDGE-A and EDGE-B (or carry the eBGP link in the IGP).',layer:3},
   {title:'iBGP split horizon without a route reflector',symptom:'Some routers never learn the internet routes although every session is up.',fix:'Make RR-1/RR-2 route reflectors (neighbor <client> route-reflector-client) or build a full mesh.',layer:3},
   {title:'Prepend on the wrong neighbor',symptom:'Inbound traffic still arrives on ISP-B after prepending.',fix:'Apply the prepend route-map outbound to the provider you want to de-prefer (ISP-B), not inbound.',layer:3}],
  realGear:[{title:'Provider communities and RPKI',why:'Providers act on BGP communities (e.g. set their local-pref) and drop RPKI-invalid routes; not simulated.',how:['Ask each provider for its community list (e.g. 64502:80 = lower local-pref)','Create ROAs for 203.0.113.0/24 with your RIR','route-map ISP-B-OUT permit 10 / set community 64502:80']}],
  verify:['HOST-1 reaches 8.8.8.8 leaving through EDGE-A and ISP-A (local-pref 200)','Traffic from the internet to 203.0.113.10 comes back through ISP-A (prepend + MED on ISP-B)','Every router learns 8.8.8.8 from the route reflectors (no full mesh)','Cut EDGE-A’s ISP-A link: outbound and inbound move to ISP-B','Power off RR-1: RR-2 keeps the routes flowing']},
 {id:'mpls-l3vpn',level:'expert',category:'WAN & sites',vendors:['Cisco'],minutes:120,
  routing:'An MPLS core (PE-1, P-1, PE-2) runs OSPF for loopbacks and LDP on every core link; PE-1 and PE-2 run iBGP VPNv4 between loopbacks. Customers RED and BLUE both use 10.1.0.0/24 and 10.2.0.0/24; each has a VRF on both PEs (RED RD/RT 65000:1, BLUE 65000:2) and eBGP to its CE routers.',
  security:'Customer separation is by VRF and route-target, not ACLs: the P router holds no customer routes; management by SSH; in production add MD5/TCP-AO on the PE–CE sessions and maximum-prefix per VRF.',
  faults:[{title:'Route-target import mismatch',symptom:'VPNv4 session up and routes in the VPNv4 table, but the far VRF stays empty: RED-PC-1 cannot reach RED-PC-2.',fix:'Match route-target import on PE-2 VRF RED with PE-1’s export (65000:1).',layer:3},
   {title:'LDP missing on a core link',symptom:'PE loopbacks ping each other, but VPN traffic dies in the core (no label on P-1’s link).',fix:'mpls ip on the core interface (P-1 and the PE side), check show mpls ldp neighbor.',layer:3},
   {title:'VPNv4 not activated',symptom:'The iBGP session between PEs is up, but no customer routes arrive.',fix:'address-family vpnv4 / neighbor <PE> activate / neighbor <PE> send-community extended.',layer:3}],
  realGear:[{title:'Inter-AS and Carrier Supporting Carrier',why:'Not simulated (single provider AS).',how:['Option A/B/C between providers','CsC: label distribution to a customer carrier']}],
  verify:['RED-PC-1 reaches RED-PC-2 and BLUE-PC-1 reaches BLUE-PC-2 — with the same addresses','RED cannot reach BLUE','P-1 has no customer routes (only labels)','Remove LDP on a core link: VPN traffic stops while loopback pings still work']},
 {id:'dot1x-nac',level:'expert',category:'Home & office',vendors:['Cisco','Juniper','Dell'],minutes:90,
  routing:'A routed core (CORE-1) with the RADIUS and application servers; ACC-1 access ports authenticate: 802.1X for managed PCs (VLAN 10 from RADIUS), MAB for the phone and printer (VLANs 20/40), auth-fail and guest VLAN 900, critical VLAN 950 when RADIUS is unreachable.',
  security:'Closed-mode access: a port forwards nothing but EAPoL until it authorizes; RADIUS-1 knows ACC-1 as a client with a shared key; wrong passwords land in VLAN 900 (internet-only in production).',
  faults:[{title:'RADIUS shared key mismatch',symptom:'Every port goes critical (VLAN 950) or fails; RADIUS logs "invalid authenticator" / no reply.',fix:'Set the same key on ACC-1 (radius server … key) and on RADIUS-1 for client 10.0.99.2.',layer:7},
   {title:'Printer without MAB',symptom:'PRN-1 ends up in the guest VLAN after the 802.1X timeout.',fix:'mab on the port (and its MAC in the RADIUS MAB list).',layer:2},
   {title:'Wrong user password',symptom:'PC-2 lands in the auth-fail VLAN 900.',fix:'Correct the supplicant credentials (or the user on RADIUS).',layer:7}],
  realGear:[{title:'Certificates (EAP-TLS) and posture',why:'EAP methods are modelled as success/failure; certificates and posture checks are not simulated.',how:['Issue machine certificates from your CA','Configure EAP-TLS on the RADIUS policy','Add posture (ISE/ClearPass) for compliance VLANs']}],
  verify:['PC-1 (alice) authorizes by 802.1X into VLAN 10','PHONE-1 and PRN-1 authorize by MAB into VLANs 20 and 40','PC-2 with a wrong password lands in VLAN 900','Power off RADIUS-1: ports move to the critical VLAN 950']},
 {id:'multicast-video',level:'intermediate',category:'Applications',vendors:['Cisco','Arista','Juniper'],minutes:90,
  routing:'One video source streams to 239.1.1.1; PIM sparse mode on every routed interface with a static RP builds the tree; receivers join with IGMP; switches snoop so the stream reaches only joined ports.',
  security:'Multicast scope limited to the campus (no MSDP); in production set ip pim accept-register / rp-announce filters and an IGMP access-group for allowed groups.',
  faults:[{title:'PIM missing on the RPF interface',symptom:'Unicast pings to the source work, but the receivers get no video; show ip mroute shows a null incoming interface.',fix:'ip pim sparse-mode on the interface toward the source/RP.',layer:3},
   {title:'No RP configured on a router',symptom:'Receivers on one router never get the stream.',fix:'ip pim rp-address <RP> on every PIM router.',layer:3},
   {title:'IGMP snooping without a querier',symptom:'Receivers drop after a few minutes.',fix:'Keep a PIM router (or ip igmp snooping querier) in the VLAN.',layer:2}],
  realGear:[{title:'Anycast RP / MSDP and SSM',why:'The RP is static in this lab; Auto-RP, BSR, MSDP and SSM ranges are not simulated.',how:['ip pim rp-address with anycast loopbacks on two RPs','ip msdp peer between the RPs','ip pim ssm default + IGMPv3 on receiver VLANs']}],
  verify:['From SRC-1 with iperf2: iperf -c 239.1.1.1 -u -T 32 -t 30 — joined receivers get the stream','A host that did not join sees nothing','The stream is not flooded to unjoined ports (IGMP snooping)']},
 {id:'full-build',level:'intermediate',category:'Home & office',vendors:['Cisco','Fortinet','Palo Alto Networks','Arista','Juniper'],minutes:180,
  routing:'The edge router holds the ISP circuit and a default route, and routes the inside link to the firewall; the firewall routes between outside, inside and the DMZ; the distribution pair owns the user gateways (a shared virtual gateway per VLAN) with a default route to the firewall; the DMZ VLAN is carried but not routed on the switches — its gateway is the firewall.',
  security:'Three firewall zones: inside may go out (NAT) and reach the published DMZ service, outside may reach only the published service, the DMZ may not start connections inward; access ports with voice VLAN, portfast and BPDU guard; management by SSH only.',
  faults:[{title:'DMZ routed on the switches',symptom:'The server answers from inside but the firewall never sees the traffic (and outside cannot reach it).',fix:'Do not create an SVI for the DMZ VLAN — its gateway is the firewall.',layer:3},
   {title:'Policy order or zone wrong',symptom:'Users ping the firewall but nothing reaches the internet.',fix:'An inside→outside policy with NAT, on the right interfaces/zones, above any deny.',layer:4},
   {title:'Bond mode does not match the switch ports',symptom:'SRV-1 flaps or loses half its traffic.',fix:'active-backup needs plain access ports; LACP (802.3ad) needs a port-channel spanning both switches.',layer:2}],
  realGear:[],
  verify:['PC-1 gets an address and reaches the internet','PC-1 reaches the published service on SRV-1','SRV-1 reaches the internet through the firewall','Pull one distribution switch: PC-1 keeps its gateway and SRV-1 stays up on its other NIC']},
 {id:'capstone',level:'expert',category:'Data center',vendors:['Cisco','Arista','Juniper','Dell'],minutes:300,
  routing:'HQ is dual-homed to two ISPs with eBGP (local-pref out, prepend in); an MPLS L3VPN provider carries the enterprise VRF to two branches (eBGP at the CE, redistributed into the enterprise); the data centre is an EVPN/VXLAN leaf-spine fabric with dual-homed servers behind a border leaf; multicast video runs PIM-SM from the data centre to HQ over the routed enterprise path — not through the VPN.',
  security:'802.1X/MAB with RADIUS on HQ access ports (guest and critical VLANs); only the HQ edges face the internet; the provider core holds no enterprise routes (VRF separation); management by SSH from the management VLAN.',
  faults:[{title:'Redistribution at the CE forgotten',symptom:'Branches reach each other through the VPN but not HQ or the data centre.',fix:'Redistribute the VPN-learned branch routes into the enterprise IGP (and the enterprise routes into eBGP toward the PE) at the CE.',layer:3},
   {title:'Multicast sent toward the VPN',symptom:'HQ screens get nothing; the RPF interface points at the provider edge.',fix:'Keep the multicast path on the routed enterprise links with PIM on every hop (or use an mVPN, which this lab does not simulate).',layer:3},
   {title:'One failure, three domains',symptom:'A single edge outage shows up as BGP, VPN and multicast alarms at once.',fix:'Start from the root cause (the dead link or device) — fix the lowest layer first and re-check.',layer:1}],
  realGear:[{title:'Multicast VPN (mVPN)',why:'Multicast across an MPLS L3VPN needs mVPN (Rosen/NG-MVPN); not simulated.',how:['Configure mdt default/data groups or NG-MVPN on the PEs','Enable PIM inside the customer VRF']}],
  verify:['HQ PC authorizes by 802.1X and reaches the internet','Each branch reaches the data centre over the L3VPN','Data-centre servers reach each other across the fabric','HQ receives the data-centre video stream (iperf2 from the source: iperf -c 239.1.1.1 -u -T 32 -t 30)','Pull one ISP: HQ stays online']},
 {id:'colo-mmr',level:'expert',category:'Data center',vendors:['Juniper','Palo Alto Networks','Arista'],minutes:90,
  routing:'eBGP to two carriers through meet-me-room cross-connects; local preference makes Carrier 1 primary; your prefix is announced to both.',
  security:'Prefix filters in and out (no route leaks), firewall between the edge and the cage.',
  faults:[{title:'Strand polarity reversed at the demarc',symptom:'No light at one end; DOM shows Rx −40 dBm.',fix:'Swap the strands at the demarc panel (Tx→Rx).',layer:1,drill:'unidirectional'},
   {title:'Wrong optic type',symptom:'Link down on a 10 km cross-connect.',fix:'LR (1310 nm, single-mode), not SR.',layer:1,drill:'wavelength-mismatch'},
   {title:'BGP without filters',symptom:'You re-announce Carrier 1 routes to Carrier 2.',fix:'Export only your own prefix.',layer:3,drill:'bgp-flap'}],
  realGear:[{title:'Order the cross-connect (LOA/CFA)',why:'The colo connects your demarc port to the carrier after you send the carrier’s Letter of Authorization.',how:['Request the LOA from the carrier','Open a cross-connect order with the colo quoting the LOA and your demarc panel/port','Record the CFA (circuit ID) on both ends’ labels']}],
  verify:['BGP up to both carriers','Primary withdrawn: traffic uses Carrier 2','Optic light levels inside budget']},
 {id:'dr-pair',level:'expert',category:'Applications',vendors:['Juniper','Palo Alto Networks','Arista','Dell'],minutes:90,
  routing:'The sites peer with BGP over a dedicated circuit with an IPsec backup over the internet; the primary is preferred.',
  security:'Replication on its own segment; the DR site stays read-only until failover.',
  faults:[{title:'Split brain',symptom:'Both sites accept writes after a circuit cut.',fix:'Witness/quorum outside both sites; manual promotion.',layer:7},
   {title:'DNS TTL too high',symptom:'Users still reach the dead site an hour after failover.',fix:'Lower the TTL (60–300 s) well before you need it.',layer:7,drill:'dns-misconfig'}],
  realGear:[{title:'Health-checked DNS (GSLB) and BGP conditional advertisement',why:'Not simulated: failover is a documented DNS change.',how:['Lower the www TTL to 60 s','On failover: change the www A record to the DR VIP','Run the drill and record RTO']}],
  verify:['Replication flows over the circuit','Circuit down: replication moves to the IPsec backup','The DR VIP answers after the DNS change']},
];
export const howToMeta=(id:string)=>HOWTO_META.find(m=>m.id===id);

// ------------------------------------------------------------------------------------------------ derived facts
export type TopologyRow={device:string;id:string;model:string;role:string;location:string};
const loc=(b:Board,d:Device)=>{const r=b.racks.find(x=>x.id===d.rack);if(r)return `${r.name.split(' · ')[0]}${d.unit?` U${d.unit}`:''}`;const z=b.sites?.flatMap(s=>s.zones??[]).find(z=>d.x>=z.x&&d.x<=z.x+z.w&&d.y>=z.y&&d.y<=z.y+z.h);return z?.name??'Desk / wall';};
export function topologyOf(b:Board):TopologyRow[]{
 return b.devices.map(d=>{let model='',role='';try{model=deviceModelLabel(d as never);}catch{model=String(d.modelKey??d.reference??d.kind);}try{role=deviceRole(d,b);}catch{role=d.kind;}return {device:d.name,id:d.id,model,role,location:loc(b,d)};});
}
/** Every fact table of a scenario, from the configured plan. */
export function howToFacts(plan:Plan){return {topology:topologyOf(plan.board),vlans:plan.vlans,cabling:plan.cabling,config:plan.config,checks:plan.checks,warnings:plan.warnings,bom:plan.bom};}

// ------------------------------------------------------------------------------------------------ the guide
const escRe=(t:string)=>t.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&');
/** Richer "Show me" targets for planner steps: a rack step points at the rack U, a cable step at the first cable end. */
function enrich(s:GuideStep,target:Board):GuideStep{
 const devId=typeof s.target==='object'&&s.target.kind==='device'?s.target.deviceId:undefined;
 if(s.phase==='rack'){const txt=`${s.title} ${(s.do.ui??[]).join(' ')}`;const named=target.devices.filter(x=>new RegExp('(^|[\\s:(])'+escRe(x.name)+'([\\s(]|$)').test(txt));
  const d=target.devices.find(x=>x.id===devId)??named.find(x=>x.rack)??named[0];
  if(d?.rack)return {...s,target:{kind:'rack-u',rack:d.rack,...(d.unit?{u:d.unit}:{}),deviceId:d.id}};if(d)return {...s,target:{kind:'device',deviceId:d.id}};}
 if(s.phase==='cable'||s.phase==='power'){const id=/\bC-\d{4}\b/.exec((s.do.ui??[]).join(' '))?.[0];
  if(id)return {...s,target:(b:Board):GuideTarget|undefined=>b.cables.some(c=>c.id===id)?{kind:'cable',cableId:id}:devId?{kind:'device',deviceId:devId}:undefined};}
 if(s.do.cli&&devId)return {...s,target:{kind:'tab',deviceId:devId,tab:s.do.cli.shell==='host'?'desktop':'cli'}};
 return s;
}
/** Build a scenario how-to: the unconfigured start board, the planner's ordered steps (with Show-me targets), then the
    real-gear steps for what the lab cannot verify. `mode:'simple'` hides the pro-install extras and real-gear details. */
export type HowToVendor='cisco'|'fortinet'|'meraki'|'arista'|'juniper'|'aruba'|'paloalto'|'windows';
/** The planner request for a variant (the complete-network build picks its PAN-OS firewall through the high budget). */
export const requestFor=(v?:HowToVendor):Record<string,unknown>=>!v?{}:v==='paloalto'?{budget:'high'}:v==='windows'?{server:'windows'}:{vendor:v};
/** Vendor variants a scenario offers (the library's vendor filter picks one). */
export const HOWTO_VARIANTS:Partial<Record<ScenarioId,{vendor:HowToVendor;label:string}[]>>={'full-build':[{vendor:'cisco',label:'Cisco edge router + FortiGate'},{vendor:'arista',label:'Arista routed edge + FortiGate'},{vendor:'juniper',label:'Juniper routed edge + FortiGate'},{vendor:'paloalto',label:'Cisco edge router + Palo Alto PA-3220'},{vendor:'windows',label:'Cisco + FortiGate, Windows Server (DHCP/DNS roles, NIC team)'}],'bgp-te':[{vendor:'cisco',label:'Cisco (C8300 / Catalyst)'},{vendor:'arista',label:'Arista (720XP core and reflectors)'}],'multicast-video':[{vendor:'cisco',label:'Cisco (C8300)'},{vendor:'arista',label:'Arista (720XP)'},{vendor:'juniper',label:'Juniper (EX4300)'}],'dot1x-nac':[{vendor:'cisco',label:'Cisco (Catalyst 9300)'},{vendor:'juniper',label:'Juniper (EX4300 access)'}],'dual-isp-campus':[{vendor:'cisco',label:'Cisco (Catalyst, HSRP)'},{vendor:'arista',label:'Arista (7280, VRRP)'},{vendor:'juniper',label:'Juniper (EX4400, VRRP)'},{vendor:'aruba',label:'HPE Aruba (CX, VRRP)'}],'sdwan-branch':[{vendor:'cisco',label:'Cisco C8300 (IP SLA + tracked routes, PBR)'},{vendor:'fortinet',label:'FortiGate SD-WAN (config system sdwan)'},{vendor:'meraki',label:'Meraki MX (SD-WAN & traffic shaping)'}],'remote-ring':[{vendor:'cisco',label:'Cisco C8300 (OSPF Area 0 ring)'},{vendor:'arista',label:'Arista EOS (OSPF Area 0 ring)'},{vendor:'juniper',label:'Juniper Junos (OSPF Area 0 ring)'}]};
/** Library vendor name → variant. */
export const variantFor=(id:ScenarioId,vendor?:string):HowToVendor|undefined=>{const v=HOWTO_VARIANTS[id];if(!v||!vendor)return;const k=vendor.toLowerCase();return v.find(x=>k.includes(x.vendor)||(x.vendor==='fortinet'&&/forti/.test(k))||(x.vendor==='aruba'&&/hpe|aruba/.test(k)))?.vendor;};
export function buildHowTo(id:ScenarioId,mode:GuideMode='simple',o:{vendor?:HowToVendor}={}):HowTo&{facts:ReturnType<typeof howToFacts>;meta:HowToMeta;vendor?:HowToVendor}{
 const info=scenarioInfo(id),meta=howToMeta(id);if(!info||!meta)throw new Error(`Unknown how-to ${id}`);
 const ov=requestFor(o.vendor) as never;
 const target=planScenario(id,ov),start=planScenario(id,ov,{unconfigured:true});
 const bsteps=start.buildGuide??[],sessions=new Map<string,CliSession>();
 const steps:GuideStep[]=fromBuildSteps(bsteps,`${id}:`).map((s,i)=>typed({...enrich(s,target.board),source:'howto' as const,...(s.extra?{expertOnly:true}:{})},bsteps[i],i,sessions));

 // failover drills (dual-ISP campus): do it on the map, the check proves it on a copy of the board
 // v45 drills: prove the design's behaviour on a copy of the board (TE exit, VPN separation, NAC fallbacks, multicast)
 if(id==='bgp-te'||id==='mpls-l3vpn'||id==='dot1x-nac'||id==='multicast-video')steps.push(...deepDrills(id,target.board));
 if(id==='full-build'){const srv=serverSideSteps(target.board);for(const [after,list] of [[/^SRV-1: static/,srv.server],[/^PC-1: /,srv.client]] as const){const at=steps.findIndex(x=>after.test(x.title));steps.splice(at<0?steps.length:at+1,0,...list);}
  // P2-8: the address steps use `ip link`/`ip addr` (gone after a reboot) — follow each Linux server's with the persistent NetworkManager version
  for(const sv of target.board.devices.filter(d=>d.kind==='server'&&(d.net?.host as {os?:string}|undefined)?.os!=='windows')){const at=steps.findIndex(x=>x.do.cli?.device===sv.id&&/static address/.test(x.title));if(at<0)continue;const p=persistStep(target.board,sv,steps[at].do.cli!.lines);if(p)steps.splice(at+1,0,p);}}
 if(id==='dual-isp-campus'){const at=steps.map(x=>x.phase).lastIndexOf('l3');const nat=perEgressNatSteps(target.board,bsteps,sessions);steps.splice(at<0?steps.length:at+1,0,...nat.filter(x=>x.phase!=='failover'));steps.push(...dualIspDrills(target.board),...nat.filter(x=>x.phase==='failover'));}
 if(id==='remote-ring')steps.push(...remoteRingDrills(target.board));
 // SD-WAN on the branch edges the variant actually built: a real, checked step (FortiOS CLI / Meraki dashboard) + live ISP-failover drill
 const sd=id==='sdwan-branch'?sdwanSteps(target.board):[];
 const done=new Set(sd.map(x=>x.covers));
 if(sd.length){const at=steps.map(x=>x.phase).lastIndexOf('l3');steps.splice(at<0?steps.length:at+1,0,...sd.map(x=>x.step));}
 if(id==='sdwan-branch')steps.push(...sdwanDrills(target.board));
 const variant=o.vendor??(HOWTO_VARIANTS[id]?'cisco':undefined);
 const real:GuideStep[]=meta.realGear.filter(r=>!done.has(r.title)&&(!r.vendor||r.vendor===variant)).map((r,i)=>({id:`${id}:real${i}`,phase:'real-gear',title:r.title,why:r.why,do:{cli:undefined,ui:r.how},realGear:true,expertOnly:mode==='simple'?false:undefined,source:'howto' as const}));
 const all=[...steps,...real];const phases:{id:string;title:string}[]=[];for(const s of all)if(!phases.some(p=>p.id===s.phase))phases.push({id:s.phase,title:phaseTitle(s.phase)});
 const out={...(o.vendor?{vendor:o.vendor}:{}),id:`howto-${id}${o.vendor?`-${o.vendor}`:''}`,title:o.vendor?`${info.title} — ${HOWTO_VARIANTS[id]?.find(v=>v.vendor===o.vendor)?.label??o.vendor}`:info.title,scenario:id,level:meta.level,mode,summary:info.goal,phases,steps:all,start:()=>structuredClone(start.board),targetBoard:target.board,facts:howToFacts(target),meta:{...meta,faults:id==='dual-isp-campus'?meta.faults.map(f=>f.drill==='stp-root-access'?{...f,fix:stpRootFix(target.board,f.fix)}:f):meta.faults,realGear:meta.realGear.filter(r=>!r.vendor||r.vendor===variant)}};
 return perVendorFhrp(out,target.board);
}
/** The dual-ISP "root on an access switch" fix in the variant's own commands, from the stp-root intent for D-SW1's OS: IOS keeps
    `root primary`; EOS follows the switch's mode (its MST instance on MSTP, the EOS default); AOS-CX counts in steps of 4096. Junos's
    intent sets the RSTP bridge priority, which this per-VLAN (VSTP) design does not elect on, so it gets plain words (checker N7). */
/* B3: the drill's fault is a priority 0 line on the access switch, which no root priority on D-SW1 can beat, so the fix first takes that
   line back in the access switch's own syntax (net/stpSet.ts, the line the Doctor's fault card types), then pins the root */
function stpRootFix(b:Board,fix:string):string{const d1=named(b,'D-SW1'),a1=named(b,'A-SW1'),plain='make D-SW1 the root bridge for VLANs 10–40 (and D-SW2 the backup root).';if(!d1)return fix;const fam=familyOf(d1);
 const u=a1&&stpPrioritySet(a1,undefined,{vstp:junosVstp(b)||undefined}),first=`${u&&!u.gui?u.lines.map(l=>l.trim()).join(' › '):'Remove the lower priority'} on the access switch that took the root, then `;
 if(fam==='ios-sw')return first+'spanning-tree vlan 10-40 root primary on D-SW1, secondary on D-SW2.';if(fam!=='eos'&&fam!=='aoscx')return first+plain;
 const r=commandsFor(d1,'stp-root',{vlan:10},{wrap:false}),line=r.kind==='cli'?r.body.find(l=>/ priority \d+$/.test(l)):undefined;if(!line)return first+plain;
 const p1=line.replace(/ (vlan(?:-id)?) 10 /,' $1 10,20,30,40 '),p2=p1.replace(/ priority (\d+)$/,(_m,p:string)=>` priority ${+p+(+p>15?4096:1)}`); /* backup root = one step (4096) above the root: 24576 → 28672, AOS-CX 6 → 7 */
 return `${first}${p1} on D-SW1, ${p2} on D-SW2${stpPriority(d1,10).mst?' (MSTP, the default on EOS and AOS-CX, elects on the instance priority: a per-VLAN priority does nothing)':''}.`;}
/** First-hop redundancy wording follows the vendor the variant built (HSRP on Cisco; VRRP on Arista/Juniper/Aruba, VARP
    on Arista MLAG pairs): titles, summaries, step text, drill and check messages, fault cards and facts. Typed CLI lines
    already come from the planner per vendor and are left alone. */
export function perVendorFhrp<T extends {title:string;steps:GuideStep[]}>(h:T,b:Board):T{
 const sw=b.devices.find(d=>d.kind==='switch'&&(d.net?.svis&&Object.values(d.net.svis).some(s=>s.standby&&Object.keys(s.standby).length)));if(!sw)return h;
 const name=fhrpName(sw);if(name==='HSRP')return h;
 const show=(()=>{try{return verifyFor(sw,name==='VARP'?'varp':'vrrp',{vlan:10,group:10})[0];}catch{return undefined;}})()??`show ${name.toLowerCase()}`;
 const role=name==='VARP'?'shared VARP gateway':`${name} master`;
 const fam=String(sw.modelKey??sw.reference??'');const vipCmd=(ip:string)=>name==='VARP'?`ip virtual-router address ${ip}`:/^ex|^qfx/.test(fam)?`vrrp-group <vlan> virtual-address ${ip}`:/cx|aruba/i.test(fam)?`vrrp <vlan> address-family ipv4 / address ${ip} primary`:`vrrp <vlan> ipv4 ${ip}`;
 const fx=(t:string)=>t.replace(/standby <vlan> ip ([^`\s]+)/g,(_m,ip:string)=>vipCmd(ip)).replace(/HSRP interface tracking \(standby track\)/g,`${name} uplink tracking`).replace(/show standby( brief)?/g,show)
  .replace(/standby <\w+> preempt on (\S+) \(priority (\d+)\)/g,name==='VARP'?'both switches answer for the VARP address — check the virtual-router address on both':`preempt on $1's ${name} group (priority $2 — VRRP preempts by default, so look for a "no preempt")`)
  .replace(/standby (\d+|<\w+>) preempt/g,`${name} preempt`).replace(/\bstandby track\b/g,`${name} tracking`)
  .replace(/the HSRP active router/g,`the ${role}`).replace(/HSRP active router/g,role).replace(/HSRP active/g,role).replace(/HSRP standby/g,name==='VARP'?'the other VARP switch':`${name} backup`).replace(/\bHSRP\b/g,name);
 const deep=(x:unknown,k=''):unknown=>{if(typeof x==='string')return fx(x);if(Array.isArray(x))return x.map(v=>deep(v,k));
  if(x&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype){const o:Record<string,unknown>={};for(const [kk,v] of Object.entries(x)){o[kk]=kk==='cli'||kk==='target'||kk==='lines'?v:typeof v==='function'?v:deep(v,kk);}return o;}return x;};
 const steps=h.steps.map(s=>{const n={...(deep(s) as GuideStep),fhrp:name as 'VRRP'|'VARP'};if(s.check){const c=s.check;n.check=(bb:Board)=>{const r=c(bb);return r.detail?{...r,detail:fx(r.detail)}:r;};}return n;});
 return {...(deep({...h,steps:[]}) as T),steps,start:(h as {start?:unknown}).start} as T;
}

/** Library cards (cheap: no planning). */
export type HowToCard={id:ScenarioId;title:string;goal:string;teaches:string[];level:HowToLevel;category:HowToCategory;vendors:string[];minutes:number;realGear:number};
export function howToCards():HowToCard[]{
 return SCENARIO_IDS.map(id=>{const i=scenarioInfo(id)!,m=howToMeta(id);return m?{id,title:i.title,goal:i.goal,teaches:i.teaches,level:m.level,category:m.category,vendors:m.vendors,minutes:m.minutes,realGear:m.realGear.length}:undefined;}).filter((x):x is HowToCard=>!!x);
}
export const HOWTO_VENDORS=[...new Set(HOWTO_META.flatMap(m=>m.vendors))].sort();
export function filterCards(cards:HowToCard[],f:{level?:HowToLevel|'';vendor?:string;category?:HowToCategory|'';q?:string}):HowToCard[]{
 const q=(f.q??'').trim().toLowerCase();
 return cards.filter(c=>(!f.level||c.level===f.level)&&(!f.vendor||c.vendors.includes(f.vendor))&&(!f.category||c.category===f.category)&&(!q||`${c.title} ${c.goal} ${c.teaches.join(' ')} ${c.vendors.join(' ')}`.toLowerCase().includes(q)));
}

// ------------------------------------------------------------------------------------------------ SD-WAN variant steps
const FORTI_REAL='SD-WAN member rules and SLA steering (FortiOS)',MERAKI_REAL='Meraki Auto VPN uplink selection';
const tunnelsOf=(d:Device)=>((d.net as {vpn?:{ipsec?:{name:string}[]}}|undefined)?.vpn?.ipsec??[]).map(t=>t.name);
const sdwanOk=(id:string)=>(b:Board)=>{const d=b.devices.find(x=>x.id===id);const sw=d?.net?.sdwan;
 if(!sw?.enabled)return {ok:false,detail:`${d?.name??id}: SD-WAN is not enabled yet`};
 if(sw.members.length<2)return {ok:false,detail:`${d!.name}: ${sw.members.length} SD-WAN member — add both paths`};
 if(!sw.healthChecks.length)return {ok:false,detail:`${d!.name}: no performance SLA / health check`};
 if(!sw.rules.length)return {ok:false,detail:`${d!.name}: no rule steers voice yet`};
 return {ok:true,detail:`${d!.name}: ${sw.members.length} members, health check "${sw.healthChecks[0].name}", ${sw.rules.length} rule(s)`};};
/** The two WAN ports of a Meraki MX (printed Internet 1/2), else its first two ports — as the dashboard page picks them. */
function mxWans(d:Device):[string,string]{const ps=ports(d),named=ps.filter(p=>/internet|wan/i.test(portDisplayName(d,p,'long')));const two=(named.length>=2?named:ps).slice(0,2);return [two[0]??'Cu1',two[1]??two[0]??'Cu2'];}
/** Real SD-WAN steps for FortiGate and Meraki MX branch edges (Cisco branches already steer with IP SLA + tracked routes). */
export function sdwanSteps(b:Board):{covers:string;step:GuideStep}[]{
 const out:{covers:string;step:GuideStep}[]=[],HQ='10.255.0.1';
 for(const d of b.devices){const mk=String(d.modelKey??'');if(!/^BR\d/i.test(d.name))continue;
  if(/^fortigate/.test(mk)){const tun=tunnelsOf(d);if(tun.length<2)continue;
   const lines=['config system sdwan','set status enable','config members',...tun.flatMap((t,i)=>[`edit ${i+1}`,`set interface "${t}"`,...(i?['set cost 10']:[]),'next']),'end',
    'config health-check','edit "HQ"',`set server "${HQ}"`,'set protocol ping',`set members ${tun.map((_,i)=>i+1).join(' ')}`,'config sla','edit 1','set latency-threshold 150','set jitter-threshold 30','set packetloss-threshold 2','next','end','next','end',
    'config service','edit 1','set name "voice"','set mode sla','set dst "all"','set protocol 17','set start-port 5060','set end-port 5061','config sla','edit "HQ"','set id 1','next','end',`set priority-members ${tun.map((_,i)=>i+1).join(' ')}`,'next','end','end'];
   out.push({covers:FORTI_REAL,step:{id:`sdwan:${d.id}`,phase:'l3',title:`${d.name}: SD-WAN — both overlays as members, an SLA to HQ, voice on the path that meets it`,source:'howto',
    why:'SD-WAN measures latency, jitter and loss on every path to HQ and moves each traffic class to a path that meets its SLA — no routing change, no user action.',
    do:{cli:{device:d.id,lines,shell:'console'}},target:{kind:'tab',deviceId:d.id,tab:'cli'},check:sdwanOk(d.id),expect:'diagnose sys sdwan health-check shows both members alive',
    hints:[`Open ${d.name}'s CLI: config system sdwan.`,'Members are the two IPsec phase1-interfaces; the health check pings the HQ loopback; the voice service uses mode sla.']}});}
  else if(/^mx\d/.test(mk)){const [w1,w2]=mxWans(d);const n1=portDisplayName(d,w1),n2=portDisplayName(d,w2);
   out.push({covers:MERAKI_REAL,step:{id:`sdwan:${d.id}`,phase:'l3',title:`${d.name}: SD-WAN & traffic shaping — VoIP prefers WAN 1 while it meets the SLA`,source:'howto',
    why:'The MX probes both uplinks and moves a flow class to the other uplink when its performance class (latency/jitter/loss) is missed.',
    do:{ui:[`Select ${d.name} → Config → Security & SD-WAN → SD-WAN & traffic shaping`,'SD-WAN: Enabled · Primary uplink: WAN 1 · Load balancing: off',`Health-check target: ${HQ} (the HQ loopback over the VPN)`,'Flow preferences: VoIP → WAN 1, fail over if poor performance (class VoIP: 150 ms / 30 ms / 5 %)','Save']},
    target:{kind:'tab',deviceId:d.id,tab:'config'},check:sdwanOk(d.id),
    apply:(bb:Board)=>({...bb,devices:bb.devices.map(x=>x.id!==d.id?x:{...x,net:{...(x.net??{}),sdwan:{enabled:true,vendor:'meraki',implicit:'route',
     members:[{id:1,iface:w1,cost:0},{id:2,iface:w2,cost:10}],healthChecks:[{name:'meraki-uplink',server:[HQ],protocol:'ping',members:[1,2],sla:[{id:1,latencyMs:150,jitterMs:30,lossPct:5}],intervalMs:1000,failtime:5,recoverytime:5}],
     rules:[{id:1,name:'VoIP',app:['voice'],mode:'sla',members:[1,2],healthCheck:'meraki-uplink',slaIds:[1]}]} as never}})}),
    hints:[`${d.name} has no CLI: Config tab → Security & SD-WAN.`,`Uplinks: WAN 1 = ${n1}, WAN 2 = ${n2}; add a VoIP flow preference with failover on poor performance.`]}});}}
 return out;
}

// ------------------------------------------------------------------------------------------------ typed steps
const VERIFY_FAIL=/timed out|unreachable|prohibited|filtered|General failure|transmit failed|% ?Invalid|not found|0 received|100% (packet )?loss|Lost = 4|could not|failed/i;
/** Make a planner step self-sufficient in the guide: device-setup steps type their lines into the device's own console /
    shell for "Do it for me" (one session per device, as a person would); verify / acceptance steps run their command on
    demand and pass on the expected outcome (a "… blocked" step passes when the probe fails). */
export function typed(g:GuideStep,s:BuildStep|undefined,i:number,sessions:Map<string,CliSession>):GuideStep{
 if(!s||!s.cli?.length||!s.device||g.apply)return g;
 if(s.phase==='verify'||s.phase==='acceptance'){if(g.check)return g;
  return {...g,onDemand:true,check:(b:Board)=>{let all='';try{all=typeGuideStep(b,s,i,createNetRuntime(),new Map()).log.map(l=>`${l.line}\n${l.output}`).join('\n');}catch(e){return {ok:false,detail:(e as Error).message};}
   const failed=/ping/i.test(s.cli![0])?!pingReached(all):VERIFY_FAIL.test(all),blocked=/timed out|U\.U|unreachable|blocked/i.test(s.verify??'')||/blocked/i.test(s.title),ok=blocked?failed:!failed;
   return {ok,detail:ok?`Verified${s.verify?` — expected ${s.verify}`:''}.`:`Not working yet: ${all.trim().split('\n').filter(Boolean).slice(-2).join(' · ')||'no output'}`};}};}
 return {...g,apply:(b:Board)=>{try{return typeGuideStep(b,s,i,createNetRuntime(),sessions).board;}catch{return b;}}};
}

// ------------------------------------------------------------------------------------------------ failover drills
const named=(b:Board,n:string)=>b.devices.find(d=>d.name===n);
const pingOk=(b:Board,from:string,ip:string)=>{try{return reach(b,from,ip);}catch{return false;}};
/** The reference campus's three drills: power off D-SW1, power off R1, cut A-SW1's uplink to D-SW1. Each check applies the
    failure to a copy of the current board and pings from the hosts that must survive it. */
/** v45 drills on the deep-protocol scenarios: each check measures the behaviour on a copy of the board. */
/** A drill's show command in the named device's own syntax (cli-vendors-1): the IOS text stands on IOS / NX-OS / EOS; Junos and AOS-CX get theirs. */
const onOs=(d:Device|undefined,ios:string,o:{junos?:string;aoscx?:string}):string=>{const f=d?familyOf(d):undefined;return (f?.startsWith('junos')?o.junos:f==='aoscx'?o.aoscx:undefined)??ios;};
export function deepDrills(id:ScenarioId,target:Board):GuideStep[]{
 const off=(n:string)=>(b:Board):Board=>({...b,devices:b.devices.map(d=>d.name===n?{...d,power:false}:d)});
 const cut=(a:string,z:string)=>(b:Board):Board=>{const A=named(b,a)?.id,Z=named(b,z)?.id;return {...b,cables:b.cables.filter(c=>!((c.a.device===A&&c.b.device===Z)||(c.a.device===Z&&c.b.device===A)))};};
 const mk=(key:string,title:string,why:string,ui:string[],dev:string,check:(b:Board)=>{ok:boolean;detail:string},expect:string,topics:WhyTopic[]):GuideStep|undefined=>{const d=named(target,dev);return d?{id:`drill:${key}`,phase:'failover',title,why,source:'howto',onDemand:true,do:{ui},target:{kind:'device',deviceId:d.id},check,expect,topics}:undefined;};
 const path=(b:Board,from:string,ip:string)=>{const f=named(b,from);return f?pathOfNames(b,f.id,ip):[];};
 const out:(GuideStep|undefined)[]=[];
 if(id==='bgp-te')out.push(
  mk('bgp-out','Drill: which exit does HOST-1 use?','Local-preference 200 on ISP-A routes makes EDGE-A the exit for the whole AS — every router prefers the higher local-pref.',['From HOST-1: tracert 8.8.8.8','On CORE-1: show ip bgp 8.8.8.8 — the best path (">") has local-pref 200 via EDGE-A'],'HOST-1',
   b=>{const p=path(b,'HOST-1','8.8.8.8');return p.includes('EDGE-A')?{ok:true,detail:`Outbound: ${p.join(' → ')} (local-pref 200 wins).`}:{ok:false,detail:`Outbound goes ${p.join(' → ')||'nowhere'} — check the ISP-A-IN route-map (set local-preference 200) on EDGE-A.`};},'The trace leaves through EDGE-A and ISP-A',['bgp-attributes']),
  mk('bgp-in','Drill: which way does the internet come back?','AS-path prepend (and MED) toward ISP-B make the path through ISP-B look worse to the internet, so replies come back through ISP-A.',['On INET: show ip bgp 203.0.113.0 — the path via ISP-B shows 65010 65010 65010','From INET: traceroute 203.0.113.10'],'INET',
   b=>{const p=path(b,'INET','203.0.113.10');return p.includes('ISP-A')?{ok:true,detail:`Inbound: ${p.join(' → ')} (the prepended path via ISP-B loses).`}:{ok:false,detail:`Inbound arrives ${p.join(' → ')||'nowhere'} — apply the prepend route-map outbound to ISP-B on EDGE-B.`};},'INET reaches 203.0.113.10 through ISP-A',['bgp-attributes']),
  mk('bgp-fail','Drill: cut EDGE-A’s ISP-A link — both directions move to ISP-B','When the preferred path disappears BGP withdraws it; the next-best (ISP-B) takes over in both directions.',['From HOST-1: ping -t 8.8.8.8 (leave it running)','Delete the cable between EDGE-A and ISP-A','Watch replies resume via EDGE-B (show ip bgp on CORE-1)','Put the cable back: traffic returns to ISP-A'],'EDGE-A',
   b=>{const t=cut('EDGE-A','ISP-A')(b);const o=path(t,'HOST-1','8.8.8.8'),i=path(t,'INET','203.0.113.10');const ok=pingOk(t,named(t,'HOST-1')!.id,'8.8.8.8')&&o.includes('EDGE-B')&&i.includes('ISP-B');return ok?{ok,detail:`With ISP-A cut: out ${o.join(' → ')}, in ${i.join(' → ')}.`}:{ok,detail:'With ISP-A cut HOST-1 does not fail over to ISP-B — check EDGE-B’s eBGP session and next-hop-self.'};},'Replies resume through ISP-B',['bgp','bgp-attributes']),
  mk('bgp-rr','Drill: power off RR-1 — RR-2 keeps the routes flowing','Two route reflectors in one cluster: every client peers with both, so losing one costs nothing.',['Select RR-1 → Physical → power off','On CORE-1: show ip bgp summary — the RR-2 session still carries the routes'],'RR-1',
   b=>{const t=off('RR-1')(b);return pingOk(t,named(t,'HOST-1')!.id,'8.8.8.8')?{ok:true,detail:'With RR-1 off HOST-1 still reaches the internet through RR-2.'}:{ok:false,detail:'With RR-1 off the internet is gone — every client must peer with both reflectors.'};},'HOST-1 still reaches 8.8.8.8',['route-reflector']));
 if(id==='mpls-l3vpn')out.push(
  mk('vpn-same','Drill: the same addresses, two customers, no mixing','RED and BLUE both use 10.1.0.0/24 and 10.2.0.0/24; VRFs and route-targets keep them apart.',['From RED-PC-1: ping 10.2.0.10 (RED-PC-2 answers)','From BLUE-PC-1: ping 10.2.0.10 (BLUE-PC-2 answers — same address, other customer)','On PE-1: show ip route vrf RED, then show ip route vrf BLUE'],'PE-1',
   b=>{const r=pingOk(b,named(b,'RED-PC-1')!.id,'10.2.0.10'),u=pingOk(b,named(b,'BLUE-PC-1')!.id,'10.2.0.10');return r&&u?{ok:true,detail:'RED reaches RED and BLUE reaches BLUE with identical addresses.'}:{ok:false,detail:`${r?'':'RED '}${u?'':'BLUE '}cannot reach its other site — check route-targets and the VPNv4 session.`};},'Both customers reach their own far site',['vrf','rd-rt']),
  mk('vpn-p','Drill: what do the P routers know?','The P routers switch labels only: they have no customer routes at all — that is what lets one core carry thousands of VRFs.',[`On ${pNames(target).join(' and ')}: show ip route — only core links and loopbacks`,`On ${pNames(target)[0]??'P-1'}: show mpls forwarding-table — labels for the PE loopbacks`],pNames(target)[0]??'P-1',
   b=>{const bad=b.devices.filter(d=>/^P-\d+$/.test(d.name)).filter(d=>{const n=d.net as {vrfs?:object;bgp?:unknown}|undefined;return !!n?.vrfs||!!n?.bgp;});return bad.length?{ok:false,detail:`${bad.map(d=>d.name).join(', ')} carr${bad.length>1?'y':'ies'} VRF or BGP config — the core should be customer-free.`}:{ok:true,detail:'The P routers run no VRFs and no BGP — labels only.'};},'The P routers have no customer state',['mpls-ldp']),
  (()=>{const pen=penultimate(target);if(!pen)return undefined;const [pn,port]=pen;const pd=named(target,pn)!;const ifn=portDisplayName(pd,port,'cli');
   return mk('vpn-ldp',`Drill: remove LDP on ${pn}’s link to PE-2 — VPN traffic stops, loopback pings do not`,'VPN packets need a label path end to end; plain IP still works, so this fault hides from pings between routers.',[`On ${pn}: interface ${ifn} → no mpls ip`,'From RED-PC-1: ping 10.2.0.10 — it fails','On PE-1: ping 10.0.0.3 source Loopback0 — it still works','Put mpls ip back'],pn,
    b=>{const t=structuredClone(b);const p=named(t,pn);const f=p?.net?.ifaces?.[port] as {mpls?:boolean}|undefined;if(f)delete f.mpls;const broke=!pingOk(t,named(t,'RED-PC-1')!.id,'10.2.0.10');return broke?{ok:true,detail:`Without LDP on ${pn}’s link to PE-2, RED-PC-1 loses RED-PC-2 — exactly as expected.`}:{ok:false,detail:'VPN traffic still flows without LDP — the label path is not where you think.'};},'RED-PC-1 → RED-PC-2 fails until mpls ip is back',['mpls-ldp']);})());
 if(id==='dot1x-nac')out.push(
  mk('nac-who','Drill: who got in, and how?','Each port ends in a state you can explain: 802.1X user, MAB device, auth-fail VLAN.',[`On ACC-1: ${onOs(named(target,'ACC-1'),'show access-session',{junos:verifyFor(named(target,'ACC-1')!,'dot1x-port')[0]})}`,'Compare each port: method (dot1x / mab), status and VLAN'],'ACC-1',
   b=>{const s=sessions(b,'ACC-1');const ok=s.some(x=>x.method==='dot1x'&&x.status==='authorized')&&s.some(x=>x.method==='mab'&&x.status==='authorized');return ok?{ok,detail:s.map(x=>`${x.port}: ${x.method} ${x.status}${x.vlan?` (VLAN ${x.vlan})`:''}`).join(' · ')}:{ok,detail:'No port authorized by both 802.1X and MAB yet — check RADIUS and the port settings.'};},'PC-1 by 802.1X, the phone and printer by MAB',['dot1x','mab']),
  mk('nac-dead','Drill: power off RADIUS-1 — ports fall back to the critical VLAN','With no server the switch authorizes ports into the critical VLAN instead of locking everyone out.',['Select RADIUS-1 → Physical → power off',`On ACC-1: ${onOs(named(target,'ACC-1'),'show access-session',{junos:verifyFor(named(target,'ACC-1')!,'dot1x-port')[0]})} — status critical, VLAN 950`,'Power RADIUS-1 back on: ports re-authenticate'],'RADIUS-1',
   b=>{const s=sessions(off('RADIUS-1')(b),'ACC-1');return s.length&&s.every(x=>x.status==='critical')?{ok:true,detail:`With RADIUS down every port is critical (VLAN ${s[0].vlan}).`}:{ok:false,detail:'Ports do not move to the critical VLAN — configure authentication event server dead action authorize vlan 950.'};},'Every port shows critical',['nac-vlans','radius']));
 if(id==='multicast-video'){const src=target.devices.find(d=>/cam|src|source|video/i.test(d.name)&&['server','workstation'].includes(d.kind));
  out.push(mk('mc-join','Drill: send the stream — who receives it?','Only hosts that joined the group get it; IGMP snooping keeps it off the other ports.',[`From ${src?.name??'the source'} (iperf2 — iperf3 has no multicast): iperf -c 239.1.1.1 -u -T 32 -t 30`,'On the switch: show ip igmp snooping groups',`On the last-hop router: ${onOs(named(target,'R3'),'show ip mroute 239.1.1.1',{junos:'show multicast route'})}`],src?.name??'',
   b=>{try{const r=createNetRuntime().mcastSend?.(b,src!.id,'239.1.1.1',{count:1});return r&&r.receivers.length?{ok:true,detail:`Receivers: ${r.receivers.map(x=>named(b,x)?.name??b.devices.find(d=>d.id===x)?.name??x).join(', ')}${r.missed.length?` · missed: ${r.missed.map(m=>m.why).join('; ')}`:''}`}:{ok:false,detail:'Nobody receives the stream — check IGMP joins, PIM on every routed link and the RP.'};}catch{return {ok:false,detail:'The engine could not send the stream.'};}},'Joined receivers get the stream',['igmp','pim-sm','igmp-snooping']));}
 return out.filter((x):x is GuideStep=>!!x);
}
/** P routers, and the P router (with its port) next to PE-2 — the hop that pops the label. */
const pNames=(b:Board)=>b.devices.filter(d=>/^P-\d+$/.test(d.name)).map(d=>d.name).sort();
function penultimate(b:Board):[string,string]|undefined{const pe2=named(b,'PE-2');if(!pe2)return;for(const c of b.cables){const o=c.a.device===pe2.id?c.b:c.b.device===pe2.id?c.a:undefined;const d=o?b.devices.find(x=>x.id===o.device):undefined;if(o&&d&&/^P-\d+$/.test(d.name))return [d.name,o.port];}return;}
const pathOfNames=(b:Board,from:string,ip:string)=>{try{return lpPath(b,from,ip);}catch{return [];}};
const sessions=(b:Board,sw:string)=>{const d=named(b,sw);if(!d)return [];try{return createNetRuntime().authSessions?.(b,d.id)??[];}catch{return [];}};
export function dualIspDrills(target:Board):GuideStep[]{
 const D1=named(target,'D-SW1'),R1=named(target,'R1'),A1=named(target,'A-SW1'),PC1=named(target,'PC1'),PC4=named(target,'PC4');if(!D1||!R1||!A1||!PC1)return [];
 const off=(id:string)=>(b:Board):Board=>({...b,devices:b.devices.map(d=>d.id===id?{...d,power:false}:d)});
 const cut=(a:string,z:string)=>(b:Board):Board=>({...b,cables:b.cables.filter(c=>!((c.a.device===a&&c.b.device===z)||(c.a.device===z&&c.b.device===a)))});
 const probe=(fail:(b:Board)=>Board,label:string)=>(b:Board)=>{const t=fail(b);const pcs=[PC1,PC4].filter((x):x is Device=>!!x);const bad=pcs.filter(p=>!pingOk(t,p.id,'8.8.8.8'));
  return bad.length?{ok:false,detail:`With ${label}: ${bad.map(p=>p.name).join(', ')} cannot reach 8.8.8.8 — check HSRP, the second default route and the EtherChannel`}:{ok:true,detail:`With ${label}, ${pcs.map(p=>p.name).join(' and ')} still reach the internet.`};};
 const mk2=(id:string,title:string,why:string,ui:string[],t:GuideTarget,fail:(b:Board)=>Board,label:string):GuideStep=>({id:`drill:${id}`,phase:'failover',title,why,source:'howto',onDemand:true,do:{ui},target:t,check:probe(fail,label),expect:'Replies from 8.8.8.8 continue (one or two lost while HSRP / STP converge)'});
 return [
  mk2('dsw1','Drill: power off D-SW1 — hosts keep their gateway','D-SW1 is the HSRP active router (priority 110); when it dies D-SW2 takes over the .1 virtual gateway and the EtherChannel and access uplinks to D-SW2 carry the traffic.',
   [`Start a continuous ping from PC1: ping -t 8.8.8.8`,`Select D-SW1 → Physical → power off`,'Watch: one or two timeouts, then replies resume (D-SW2 is now HSRP active: show standby brief)','Power D-SW1 back on: with preempt it takes the gateway back'],{kind:'device',deviceId:D1.id},off(D1.id),'D-SW1 powered off'),
  mk2('r1','Drill: power off R1 — the campus stays online through R2','The distribution switches have a second default route through R2, and R2 NATs the campus behind its own circuit.',
   [`Keep the ping from PC1 running`,`Select R1 → Physical → power off`,`Watch replies resume via R2 (${onOs(D1,'show ip route 0.0.0.0',{junos:verifyFor(D1,'default-route')[0],aoscx:verifyFor(D1,'default-route')[0]})} on D-SW1 shows the backup route)`,'Power R1 back on'],{kind:'device',deviceId:R1.id},off(R1.id),'R1 powered off'),
  mk2('asw1','Drill: cut A-SW1’s uplink to D-SW1 — spanning tree unblocks the other uplink','A-SW1 is dual-homed: spanning tree blocks one uplink to stop a loop and opens it when the forwarding uplink fails.',
   [`Keep the ping from PC1 running`,`Unplug the cable between A-SW1 and D-SW1 (select it → Delete, or pull it on the faceplate)`,`Watch: ${onOs(A1,'show spanning-tree',{junos:'show spanning-tree interface'})} on A-SW1 moves the other uplink to forwarding`,'Plug the cable back in'],{kind:'device',deviceId:A1.id},cut(A1.id,D1.id),'A-SW1’s D-SW1 uplink cut'),
 ];
}

/** v79: Live link-break & router-outage failover drills for the 4-Site Remote WAN Ring. */
export function remoteRingDrills(target:Board):GuideStep[]{
 const rA=named(target,'SITEA-RTR'),rB=named(target,'SITEB-RTR'),rC=named(target,'SITEC-RTR'),pcB=named(target,'SITEB-PC'),pcD=named(target,'SITED-PC'),srvA=named(target,'SITEA-SRV');
 if(!rA||!rB||!rC||!pcB||!srvA)return [];
 const srvIp=srvA.net?.host?.ip??'10.51.10.10';
 const cut=(a:string,z:string)=>(b:Board):Board=>({...b,cables:b.cables.filter(c=>!((c.a.device===a&&c.b.device===z)||(c.a.device===z&&c.b.device===a)))});
 const off=(id:string)=>(b:Board):Board=>({...b,devices:b.devices.map(d=>d.id===id?{...d,power:false}:d)});
 const showNbr=onOs(rB,'show ip ospf neighbor',{junos:'show ospf neighbor'});
 const showRt=onOs(rB,'show ip route 10.51.10.0',{junos:'show route 10.51.10.0/24'});
 return [
  {id:'drill:ring-cut-ab',phase:'failover',title:'Drill: cut the Site A ↔ Site B ring fiber — traffic reroutes around C and D',
   why:'In a closed OSPF ring every site has two physical paths. Cutting the direct A↔B fiber makes OSPF reroute Site B through Site C and Site D automatically.',
   source:'howto',onDemand:true,target:{kind:'device',deviceId:rB.id},
   do:{ui:[`Ping ${srvIp} from SITEB-PC (1 hop clockwise via SITEA-RTR)`,`Cut or shut the fiber link between SITEA-RTR and SITEB-RTR`,`Run ${showNbr} and ${showRt} on SITEB-RTR — next hop flips to SITEC-RTR`,`Ping ${srvIp} from SITEB-PC again: replies continue the other way around the ring`]},
   check:(b:Board)=>pingOk(cut(rA.id,rB.id)(b),pcB.id,srvIp)
    ?{ok:true,detail:`With SITEA↔SITEB cut, SITEB-PC still reaches ${srvIp} around the ring (B → C → D → A).`}
    :{ok:false,detail:`With SITEA↔SITEB cut, SITEB-PC cannot reach ${srvIp} — check OSPF Area 0 on all 4 ring links (A↔B↔C↔D↔A).`},
   expect:`Replies from ${srvIp} continue via SITEC-RTR → SITED-RTR → SITEA-RTR`},
  ...(pcD?[{id:'drill:ring-off-c',phase:'failover',title:'Drill: power off SITEC-RTR — Sites A, B and D stay connected',
   why:'Even losing an entire remote location’s router leaves the remaining three sites reachable through the surviving arc of the ring.',
   source:'howto' as const,onDemand:true,target:{kind:'device' as const,deviceId:rC.id},
   do:{ui:['Select SITEC-RTR → Physical → power off',`Ping ${srvIp} from SITEB-PC and SITED-PC — both still reach Site A directly`,'Power SITEC-RTR back on to close the ring']},
   check:(b:Board)=>{const t=off(rC.id)(b);const ok=pingOk(t,pcB.id,srvIp)&&pingOk(t,pcD.id,srvIp);
    return ok?{ok:true,detail:`With SITEC-RTR off, both SITEB-PC and SITED-PC still reach ${srvIp}.`}:{ok:false,detail:`With SITEC-RTR off, SITEB-PC or SITED-PC lost ${srvIp} — check OSPF on A↔B and A↔D.`};},
   expect:`SITEB-PC and SITED-PC both still reach ${srvIp}`}]:[]),
 ];
}

/** v79: Live ISP-A outage failover drill for SD-WAN Dual-ISP Branch (vendor-accurate wording for Cisco / Fortinet / Meraki). */
export function sdwanDrills(target:Board):GuideStep[]{
 const ispA=named(target,'ISP-A'),br1=named(target,'BR1-FW'),pc1=named(target,'BR1-PC-1'),srv1=named(target,'HQ-SRV-1');
 if(!ispA||!br1||!pc1||!srv1)return [];
 const srvIp=srv1.net?.host?.ip??'10.40.10.10';
 const mk=String(br1.modelKey??'');
 const isForti=/^fortigate/i.test(mk),isMeraki=/^mx\d/i.test(mk);
 const mech=isForti?'FortiGate SD-WAN health-check & backup route':isMeraki?'Meraki Auto VPN uplink selection':'IP SLA & tracked routes';
 const rtCheck=isForti?'get router info routing-table all':isMeraki?'Security & SD-WAN ▸ Appliance status ▸ Uplink':'show ip route 10.40.0.0';
 const cut=(a:string,z:string)=>(b:Board):Board=>({...b,cables:b.cables.filter(c=>!((c.a.device===a&&c.b.device===z)||(c.a.device===z&&c.b.device===a)))});
 return [
  {id:'drill:sdwan-ispa-cut',phase:'failover',title:'Drill: cut BR1-FW’s ISP-A uplink — traffic fails over to Tunnel2 (ISP-B)',
   why:`${mech} detects that the primary path over ISP-A is down and moves HQ traffic onto Tunnel2 (ISP-B) automatically.`,
   source:'howto',onDemand:true,target:{kind:'device',deviceId:br1.id},
   do:{ui:[`Ping ${srvIp} from BR1-PC-1 (rides Tunnel1 over ISP-A)`,`Unplug or shut the ISP-A circuit on BR1-FW`,`Check ${rtCheck} on BR1-FW — 10.40.0.0/16 now points out Tunnel2`,`Ping ${srvIp} from BR1-PC-1 again: HQ stays reachable over ISP-B`]},
   check:(b:Board)=>pingOk(cut(br1.id,ispA.id)(b),pc1.id,srvIp)
    ?{ok:true,detail:`With BR1-FW’s ISP-A link down, BR1-PC-1 still reaches ${srvIp} automatically via Tunnel2 (ISP-B).`}
    :{ok:false,detail:`With ISP-A cut, BR1-PC-1 lost ${srvIp} — check Tunnel2, the backup static route (AD 10), and HQ-FW’s return route.`},
   expect:`Replies from ${srvIp} continue over Tunnel2 (ISP-B)`},
 ];
}

// ------------------------------------------------------------------------------------------------ per-egress NAT (dual-ISP campus)
/** The NAT lines of a router's planned configuration: the per-circuit translation rules, the NAT ACL and the route-maps. */
function natLines(cli:string[]):string[]{
 const out:string[]=[];let keep=false;
 for(const l of cli){const top=!/^\s/.test(l);if(top)keep=/^ip nat inside source route-map|^ip access-list standard NAT\b|^route-map NAT-/.test(l);if(keep)out.push(l);}
 return out;
}
const natRule=(b:Board,id:string)=>{const t=runCfg0(b,id);const n=(t.match(/^ip nat inside source route-map \S+ interface \S+ overload/gm)??[]).length;return {n,maps:/^route-map NAT-PRIMARY/m.test(t)&&/^route-map NAT-BACKUP/m.test(t)};};
/** One focused step per edge router: NAT on BOTH provider circuits (a route-map per outside interface), typed into its CLI. */
export function perEgressNatSteps(target:Board,bsteps:BuildStep[],sessions:Map<string,CliSession>):GuideStep[]{
 const out:GuideStep[]=[];
 for(const name of ['R1','R2']){const d=named(target,name);if(!d)continue;const src=bsteps.find(s=>s.device===d.id&&(s.cli??[]).some(l=>/^ip nat inside source route-map/.test(l)));if(!src)continue;
  const lines=natLines(src.cli!);if(!lines.length)continue;const pseudo:BuildStep={...src,title:`${name}: per-egress NAT`,cli:['configure terminal',...lines,'end']};
  out.push(typed({id:`nat:${d.id}`,phase:'l3',source:'howto',title:`${name}: NAT on both provider circuits (one route-map per outside interface)`,
   why:'A single overload rule translates to one circuit’s address; if that provider fails, replies to that address cannot come back. A route-map per outside interface picks the address of whichever circuit the packet actually leaves by.',
   do:{cli:{device:d.id,lines:pseudo.cli!,shell:'console'}},target:{kind:'tab',deviceId:d.id,tab:'cli'},expect:'show ip nat translations: inside global 198.51.100.2 normally, 198.51.100.6 when ISP-1 is down (R1)',
   hints:[`${name} needs two "ip nat inside source route-map … interface … overload" rules.`,'route-map NAT-PRIMARY matches the NAT ACL and interface Gi0/0/0; NAT-BACKUP matches Gi0/0/1.'],
   check:(b:Board)=>{const r=natRule(b,d.id);return r.n>=2&&r.maps?{ok:true,detail:`${name}: ${r.n} per-circuit NAT rules`}:{ok:false,detail:r.n<2?`${name}: ${r.n} NAT rule(s) — one per provider circuit is needed`:`${name}: route-maps NAT-PRIMARY / NAT-BACKUP are missing`};}},pseudo,0,sessions));}
 // the provider drill: pull R1's ISP-1 circuit, PC1 keeps the internet and R1 now translates to its ISP-2 address
 const R1=named(target,'R1'),I1=named(target,'ISP-1'),PC1=named(target,'PC1');
 // R1's two outside addresses, read from the plan (RFC 5737 space): the one facing ISP-1 and the backup facing ISP-2
 const outIp=(isp:string)=>{const I=named(target,isp);if(!R1||!I)return undefined;const c=target.cables.find(x=>(x.a.device===R1.id&&x.b.device===I.id)||(x.b.device===R1.id&&x.a.device===I.id));const p=c?(c.a.device===R1.id?c.a.port:c.b.port):undefined;return p?(R1.net?.ifaces?.[p] as {ip?:string}|undefined)?.ip:undefined;};
 const ip1=outIp('ISP-1')??'198.51.100.2',ip2=outIp('ISP-2')??'198.51.100.6';
 if(R1&&I1&&PC1)out.push({id:'drill:isp1',phase:'failover',source:'howto',onDemand:true,title:`Drill: pull R1’s ISP-1 cable — PC1 still reaches 8.8.8.8, translated to ${ip2}`,
  why:`Per-egress NAT at work: R1’s default moves to ISP-2 and the NAT-BACKUP rule translates to ${ip2}, an address ISP-2 routes back.`,
  do:{ui:['Keep ping -t 8.8.8.8 running on PC1',`Unplug the cable between R1 and ISP-1`,`On R1: show ip nat translations — inside global is now ${ip2}`,'Plug the cable back in']},target:{kind:'device',deviceId:R1.id},
  expect:`Replies continue; R1 translates 192.168.1.x → ${ip2}`,
  check:(b:Board)=>{const t={...b,cables:b.cables.filter(c=>!((c.a.device===R1.id&&c.b.device===I1.id)||(c.a.device===I1.id&&c.b.device===R1.id)))};
   let r:{ok?:boolean;events?:{device:string;summary?:string}[]};try{r=createNetRuntime().ping(t,PC1.id,'8.8.8.8',{count:3}) as never;}catch(e){return {ok:false,detail:(e as Error).message};}
   const g=/inside global (\S+)/.exec((r.events??[]).find(e=>e.device===R1.id&&/NAT: inside local/.test(e.summary??''))?.summary??'')?.[1];
   return r.ok&&g?{ok:g!==ip1,detail:g===ip1?`R1 still translates to ${g} — ISP-2 cannot route that back: add the NAT-BACKUP rule`:`With ISP-1 down, PC1 reaches 8.8.8.8 translated to ${g}.`}:{ok:false,detail:'With ISP-1 down, PC1 cannot reach 8.8.8.8 — check R1’s backup default and the NAT-BACKUP rule'};}});
 return out;
}


/** v49 complete network: the server's network side beyond its address — DNS resolver, the published service, a host
    firewall, the bond checked — and the client proving the service, typed in the server's own shell (real NIC names:
    bond0 over eno1/eno2). Each step is typed by "Type it"/"Do it for me" through the host shell and ticks from board state. */
export function serverSideSteps(target:Board):{server:GuideStep[];client:GuideStep[]}{
 const srv=named(target,'SRV-1'),pc=named(target,'PC-1');if(!srv)return {server:[],client:[]};
 const host=(srv.net?.host??{}) as {ip?:string;dns?:string};const dns=host.dns??'8.8.8.8';const svc=Object.keys((srv.net as {services?:Record<string,unknown>}).services??{http:1})[0]??'http';const port=svc==='https'?'443':'80';
 const win=(host as {os?:string}).os==='windows';const ps=(l:string[])=>['powershell',...l,'exit'];
 const run=(dev:string,lines:string[])=>(b:Board)=>{const rt=createNetRuntime();let x=b;for(const l of lines)x=runHostCommand(x,rt,dev,l).board;return x;};
 const me=(b:Board)=>b.devices.find(d=>d.id===srv.id);
 const step=(key:string,title:string,why:string,lines:string[],check:(b:Board)=>{ok:boolean;detail:string},expect:string,dev=srv.id,topics:WhyTopic[]=[]):GuideStep=>({id:`srv:${key}`,phase:'endpoints',title,why,source:'howto',do:{cli:{device:dev,lines,shell:'host'}},target:{kind:'tab',deviceId:dev,tab:'cli'},check,apply:run(dev,lines),expect,topics});
 const server=(win?[
  step('web','SRV-1: start the published web service (IIS)','The firewall publishes this server to the internet — something has to answer on the port it forwards. On Windows that is IIS; installing the role starts the W3SVC service and adds its firewall rule.',ps(['Install-WindowsFeature Web-Server -IncludeManagementTools','Get-Service W3SVC']),
   b=>{const on=!!((me(b)?.net as {services?:Record<string,{enabled?:boolean}>}|undefined)?.services?.[svc]?.enabled);return {ok:on,detail:on?'IIS (W3SVC) running':'IIS not installed'};},'Get-Service W3SVC: Status Running'),
  step('fw','SRV-1: Windows firewall — allow the published service','Defence in depth: the perimeter firewall decides what reaches the DMZ; Windows Defender Firewall makes sure the server only answers what it is meant to. The profile default blocks inbound (ping too, unlike ufw) — add a rule for the service and one for ICMP echo so monitoring and your own ping checks work.',ps([`New-NetFirewallRule -DisplayName "HTTP in" -Direction Inbound -Protocol TCP -LocalPort ${port} -Action Allow`,'New-NetFirewallRule -DisplayName "Allow ICMPv4-In" -Protocol ICMPv4 -IcmpType 8 -Direction Inbound -Action Allow','Get-NetFirewallProfile | Format-Table Name,Enabled,DefaultInboundAction']),
   b=>{const f=(me(b)?.net as {hostFirewall?:{enabled:boolean;default:string;rules:{action:string;dir:string;port?:string}[]}}|undefined)?.hostFirewall;const ok=!!f&&f.enabled&&f.rules.some(r=>r.action==='allow'&&r.dir==='in'&&r.port===port);return {ok,detail:ok?`inbound ${port}/tcp allowed, everything else blocked`:`no inbound rule for ${port}/tcp`};},`Get-NetFirewallRule shows “HTTP in” — Inbound, Allow, TCP ${port}`),
  step('bond','SRV-1: check the NIC team','Two NICs, one to each distribution switch, in a switch-independent team: if a switch or cable fails the server keeps its address. Prove both members are in the team.',ps(['Get-NetLbfoTeam','Get-NetIPAddress -InterfaceAlias Team0']),
   b=>{const n=(me(b)?.net as {hostExtra?:{bond?:{members?:string[]}}}|undefined)?.hostExtra?.bond?.members?.length??0;return {ok:n>=2,detail:n>=2?`Team0: ${n} members`:`Team0 has ${n} member${n===1?'':'s'}`};},'Get-NetLbfoTeam: Team0, Members {Ethernet 2, Ethernet 3}, Status Up'),
 ]:[
  step('dns','SRV-1: point the resolver at DNS','The server needs DNS to install updates, reach APIs and send mail by name; with a static address nothing hands it a resolver, so set it per interface.',[`resolvectl dns bond0 ${dns}`,'resolvectl status'],
   b=>{const d=(me(b)?.net?.host as {dns?:string}|undefined)?.dns;return {ok:d===dns,detail:d?`DNS ${d}`:'no DNS server set'};},`resolvectl status shows DNS Servers: ${dns} on bond0`),
  step('web',`SRV-1: start the published ${svc.toUpperCase()} service`,'The firewall publishes this server to the internet — something has to answer on the port it forwards, now and after every reboot.',['systemctl enable --now nginx','ss -tlnp'],
   b=>{const on=!!((me(b)?.net as {services?:Record<string,{enabled?:boolean}>}|undefined)?.services?.[svc]?.enabled);return {ok:on,detail:on?`${svc} listening`:`${svc} not running`};},`ss -tlnp shows nginx listening on :${port}`),
  step('fw','SRV-1: host firewall — allow only SSH and the service','Defence in depth: the perimeter firewall decides what reaches the DMZ; the host firewall makes sure the server only answers what it is meant to, even from inside.',['ufw default deny incoming','ufw allow 22/tcp',`ufw allow ${port}/tcp`,'ufw enable','ufw status verbose'],
   b=>{const f=(me(b)?.net as {hostFirewall?:{enabled:boolean;default:string;rules:{action:string;dir:string;port?:string}[]}}|undefined)?.hostFirewall;const has=(p:string)=>!!f?.rules.some(r=>r.action==='allow'&&r.dir==='in'&&r.port===p);
    const ok=!!f&&f.enabled&&f.default==='deny'&&has('22')&&has(port);return {ok,detail:!f?'host firewall not configured':!f.enabled?'host firewall not enabled':f.default!=='deny'?'incoming default is not deny':!has(port)?`port ${port} not allowed`:!has('22')?'SSH not allowed':'active: deny by default, SSH + service allowed'};},`ufw status verbose: active, default deny (incoming), 22/tcp and ${port}/tcp ALLOW IN`),
  step('bond','SRV-1: check the bond','Two NICs, one to each distribution switch, active-backup: if a switch or cable fails the server keeps its address. Prove both members are in the bond before you rely on it.',['cat /proc/net/bonding/bond0','ip -br addr'],
   b=>{const bd=(me(b)?.net as {hostExtra?:{bond?:{members?:string[]}}}|undefined)?.hostExtra?.bond;const n=bd?.members?.length??0;return {ok:n>=2,detail:n>=2?`bond0: ${n} members (active-backup)`:`bond0 has ${n} member${n===1?'':'s'}`};},'Bonding Mode: fault-tolerance (active-backup), two Slave Interface lines (eno1, eno2)'),
 ]);
 const client=pc?[step('pc-web','PC-1: open the service on SRV-1','The end-to-end proof from a user’s seat: switch VLANs, the gateway, the firewall’s inside→DMZ policy and the host firewall all have to agree.',[`curl -I http://${host.ip??'10.0.60.10'}`],
   b=>{const o=runHostCommand(b,createNetRuntime(),pc.id,`curl -I http://${host.ip??'10.0.60.10'}`).output;const ok=!!o.trim()&&!/curl: \(\d+\)|Failed to connect|Connection refused|timed out|Could not resolve|not recognized/i.test(o);return {ok,detail:ok?'SRV-1 answers PC-1':o.split('\n')[0].slice(0,120)};},'The server’s page (HTTP 200)',pc.id)]:[];
 return {server,client};
}

/** Linux: the same bond, address, gateway and DNS saved with NetworkManager (nmcli), so they survive a reboot — the guide's
    `ip` lines only change the running state. NIC names are the ones the address step used (eno1/eno2 …). */
export function persistStep(target:Board,sv:Device,addrLines:string[]):GuideStep|undefined{
 const h=(sv.net?.host??{}) as {ip?:string;mask?:string;gateway?:string;dns?:string};if(!h.ip)return;
 const nics=addrLines.flatMap(l=>{const m=l.match(/^ip link set (\S+) master bond0/);return m?[m[1]]:[];});if(nics.length<2)return;
 const len=(h.mask??'255.255.255.0').split('.').reduce((n,o)=>n+(Number(o).toString(2).match(/1/g)?.length??0),0);
 const lines=['nmcli connection add type bond ifname bond0 con-name bond0 bond.options "mode=active-backup,miimon=100"',...nics.map(n=>`nmcli connection add type ethernet ifname ${n} master bond0`),
  `nmcli connection modify bond0 ipv4.method manual ipv4.addresses ${h.ip}/${len}${h.gateway?` ipv4.gateway ${h.gateway}`:''}${h.dns?` ipv4.dns ${h.dns}`:''}`,'nmcli connection show'];
 const run=(b:Board)=>{const rt=createNetRuntime();let x=b;for(const l of lines)x=runHostCommand(x,rt,sv.id,l).board;return x;};
 return {id:`persist:${sv.id}`,phase:'endpoints',title:`${sv.name}: save the network settings (NetworkManager)`,why:'`ip link` and `ip addr` change only the running state — a reboot forgets them. NetworkManager saves the bond, its two NICs and the address as connections that come back on every boot (netplan on Ubuntu does the same from a YAML file).',source:'howto',
  do:{cli:{device:sv.id,lines,shell:'host'}},target:{kind:'tab',deviceId:sv.id,tab:'cli'},apply:run,expect:'nmcli connection show: bond0 and one ethernet connection per NIC, all active',
  check:(b:Board)=>{const nm=((b.devices.find(d=>d.id===sv.id)?.net as {hostExtra?:{nm?:Record<string,{type:string;ifname?:string;props?:Record<string,string>;active?:boolean}>}}|undefined)?.hostExtra?.nm)??{};
   const bond=Object.values(nm).find(c=>c.type==='bond'&&c.ifname==='bond0');const ports=Object.values(nm).filter(c=>c.props?.['connection.master']==='bond0').length;const addr=bond?.props?.['ipv4.addresses']===`${h.ip}/${len}`;
   const ok=!!bond&&ports>=2&&addr;return {ok,detail:!bond?'no saved bond0 connection':ports<2?`bond0 has ${ports} saved member connection${ports===1?'':'s'}`:!addr?'bond0 has no saved address':!bond.active?'bond0 not activated':'bond0 saved with both NICs and the address'};},topics:[]};
}
