/* Multi-Brand Live Bootcamp Tracks (v80):
   - Cisco: CCNA 200-301 (IOS-XE, HSRP, 10 progressive modules)
   - Arista: ACE-A EOS Fundamentals (EOS, VRRP, 9 progressive modules)
   - Juniper: JNCIA-Junos Fundamentals (Junos set/commit, VRRP, 9 progressive modules)
   - HPE Aruba: ACSA AOS-CX Fundamentals (AOS-CX, VRRP, 9 progressive modules)
   Every track uses 100% brand-accurate terminology, models and CLI syntax. */
import type {BootcampBrand,BootcampModuleSpec,BootcampTrackId,BootcampTrackSpec} from './types.ts';

function coreModules(brand:BootcampBrand):BootcampModuleSpec[]{
 const isCisco=brand==='cisco',isJunos=brand==='juniper',isArista=brand==='arista',isAruba=brand==='aruba';
 const fhrp=isCisco?'HSRP':'VRRP';
 const lag=isCisco?'LACP EtherChannel (Port-channel 1)':isJunos?'LACP Aggregated Ethernet (ae1)':isAruba?'LACP Link Aggregation (LAG 1)':'LACP Port-Channel (Port-Channel1)';
 const svi=isJunos?'IRB Layer-3 Gateways (irb.10–99)':'Layer-3 SVIs (Vlan10–99)';
 const stp=isJunos?'RSTP Root Bridge Election':isCisco?'Rapid PVST+ Spanning Tree & PortFast':'Rapid PVST+ Spanning Tree';

 const base:BootcampModuleSpec[]=[
  {
   id:'cli-identity',index:0,
   title:isJunos?'1. Junos CLI, Hostnames & SSH Hardening':isArista?'1. Arista EOS CLI, Hostnames & SSH Hardening':isAruba?'1. Aruba AOS-CX CLI, Hostnames & SSH Hardening':'1. Cisco IOS CLI, Hostnames & SSH Hardening',
   domain:'Network Fundamentals',
   concept:isJunos
    ?'Every device on your rack starts factory-fresh. In Junos you stage changes in candidate configuration (configure → set …) and activate them atomically with commit.'
    :isArista
    ?'Every Arista switch and router on your rack starts factory-fresh. Set each device’s hostname, local admin credentials, and SSH management before wiring logical networks.'
    :isAruba
    ?'Every Aruba CX switch on your rack starts factory-fresh. Name each switch clearly and enable SSH management before building VLANs and routing.'
    :'Every Cisco router and switch on your rack starts factory-fresh. Build Day-0 CLI muscle memory first: set hostnames, local login credentials, domain name, and SSH v2.',
   why:'Clear hostnames prevent configuring the wrong switch during an outage, and SSH v2 replaces insecure plaintext Telnet.',
   keyFacts:isJunos
    ?['configure enters edit mode; show | compare previews changes; commit activates them.','set system host-name <name> names the box; set system services ssh enables SSH.','Configure CORE-SW1 by hand first, then Load & tweak onto CORE-SW2!']
    :['Use hostname <name> so prompts, logs and LLDP/CDP neighbours identify each box.','Local username + SSH v2 secures remote management from day one.','Configure Device #1 by hand, then use Load & tweak onto its twin.'],
   focusDevices:['CORE-SW1','CORE-SW2','ACC-SW1','ACC-SW2','R1','R2'],
   verifies:[],
  },
  {
   id:'vlans-access',index:1,
   title:'2. VLANs & Access Ports',
   domain:'Network Access',
   concept:'Segment the rack into four Layer-2 broadcast domains: VLAN 10 (STAFF), VLAN 20 (SERVERS), VLAN 30 (GUEST), and VLAN 99 (MGMT), then place each host port in its right VLAN.',
   why:'Without VLANs, guest laptops, staff PCs and production servers share one flat broadcast domain with zero isolation.',
   keyFacts:[
    'VLAN 10 = STAFF (PC-1, PC-2) · VLAN 20 = SERVERS (SRV-1) · VLAN 30 = GUEST (PC-3) · VLAN 99 = MGMT.',
    isJunos?'In Junos: set vlans STAFF vlan-id 10 and interface-mode access with vlan members STAFF.':isAruba?'In AOS-CX: vlan 10 + name STAFF, and vlan access 10 on each host port.':'Create the VLANs in the VLAN database first, then assign each desk/server port as an access port.',
    'Configure ACC-SW1 by hand, then Load & tweak onto ACC-SW2 changing only hostname and port assignments.',
   ],
   focusDevices:['ACC-SW1','ACC-SW2','CORE-SW1','CORE-SW2'],
   verifies:[],
  },
  {
   id:'trunks',index:2,
   title:'3. 802.1Q Trunks Between Access & Core',
   domain:'Network Access',
   concept:'Configure 802.1Q trunk uplinks between the access switches (ACC-SW1, ACC-SW2) and both core switches (CORE-SW1, CORE-SW2) carrying VLANs 10, 20, 30 and 99.',
   why:'A trunk carries tagged frames for multiple VLANs over a single fiber or copper uplink so staff on ACC-SW1 and ACC-SW2 share VLAN 10 seamlessly.',
   keyFacts:[
    'Allow only the VLANs that actually need to cross each uplink (10,20,30,99).',
    isJunos?'Junos uses interface-mode trunk with one vlan members line per VLAN (vlan members STAFF, vlan members SERVERS, etc.).':isAruba?'AOS-CX uses vlan trunk allowed 10,20,30,99 on each uplink port.':'Match trunk mode and allowed VLANs on both ends of every uplink.',
    'Verify right after: PC-1 (on ACC-SW1) can now ping PC-2 (on ACC-SW2) at Layer 2!',
   ],
   focusDevices:['ACC-SW1','ACC-SW2','CORE-SW1','CORE-SW2'],
   verifies:[
    {id:'v-l2-staff',label:'PC-1 (ACC-SW1) reaches PC-2 (ACC-SW2) on VLAN 10',from:'PC-1',to:'PC-2',expect:'reach',why:'Proves VLAN 10 access ports and 802.1Q trunks carry frames across both switches.'},
   ],
  },
  {
   id:'lacp',index:3,
   title:`4. ${lag}`,
   domain:'Network Access',
   concept:`Bundle the two fiber links between CORE-SW1 and CORE-SW2 into one logical ${lag} trunk carrying VLANs 10, 20, 30 and 99.`,
   why:'Without LACP bundling, Spanning Tree blocks one of the two core-to-core cables—leaving half your inter-core bandwidth idle.',
   keyFacts:[
    'LACP active + active negotiates a single logical link that load-shares traffic and survives a single cable cut.',
    isJunos?'Junos binds member ports with ether-options 802.3ad ae1 and configures trunking on ae1.':isAruba?'AOS-CX creates interface lag 1 (lacp mode active) and binds members with lag 1.':'Member ports must match speed and trunk allowed VLANs on both switches.',
   ],
   focusDevices:['CORE-SW1','CORE-SW2'],
   verifies:[
    {id:'v-lacp-l2',label:'Cross-links cut: PC-1 reaches PC-2 across the CORE-SW1 ↔ CORE-SW2 LACP bundle',from:'PC-1',to:'PC-2',expect:'reach',cutLinks:[['ACC-SW1','CORE-SW2'],['ACC-SW2','CORE-SW1']],why:'Cutting the diagonal access uplinks forces VLAN 10 traffic across the core LACP peer bundle (fails before LACP is configured).'},
   ],
  },
  {
   id:'stp',index:4,
   title:`5. ${stp}`,
   domain:'Network Access',
   concept:isAruba
    ?'Pin CORE-SW1 as the Spanning Tree Root Bridge (AOS-CX priority 6 = 24576) and CORE-SW2 as the deterministic secondary root (priority 7 = 28672).'
    :`Pin CORE-SW1 as the Spanning Tree Root Bridge (priority 24576) and CORE-SW2 as the deterministic secondary root (priority 28672)${isCisco?' with PortFast & BPDU Guard on access ports':''}.`,
   why:'Leaving default priority (32768) lets the oldest access switch with the lowest MAC become Root Bridge and pull traffic through a closet.',
   keyFacts:[
    isAruba?'AOS-CX enters priority in 4096 increments: priority 6 = 24576 (primary root), priority 7 = 28672 (backup root), default 8 = 32768.':'Lower bridge priority wins Root Bridge: primary core = 24576, backup core = 28672 (default = 32768).',
    isCisco?'Enable spanning-tree portfast and bpduguard enable on user access ports so PCs come online immediately without loop risk.':'Pinning primary and backup root keeps traffic flowing straight through the core pair.',
   ],
   focusDevices:['CORE-SW1','CORE-SW2',...(isCisco?['ACC-SW1','ACC-SW2']:[])],
   verifies:[
    {id:'v-stp-root',kind:'stp-root',label:'CORE-SW1 is elected Spanning Tree Root Bridge (priority 24576)',from:'CORE-SW1',to:'24576',expect:'reach',why:'Proves live Spanning Tree actually elected CORE-SW1 as Root Bridge instead of an access switch.'},
   ],
  },
  {
   id:'svis',index:5,
   title:`6. Inter-VLAN Routing (${svi})`,
   domain:'IP Connectivity',
   concept:`Turn on Layer-3 routing on CORE-SW1 and CORE-SW2 and create gateway interfaces for VLAN 10 (.2/.3), VLAN 20 (.2/.3), VLAN 30 (.2/.3) and VLAN 99 (.2/.3), plus management IPs on ACC-SW1 and ACC-SW2.`,
   why:'VLANs isolate broadcast domains at Layer 2; Layer-3 SVIs/IRBs let authorized VLANs route between subnets at wire speed.',
   keyFacts:[
    'CORE-SW1 uses .2 on every VLAN subnet; CORE-SW2 uses .3 (reserving .1 for the shared virtual gateway in Module 7).',
    isJunos?'Junos binds each VLAN to an irb.<vlan> interface (set vlans STAFF l3-interface irb.10).':'Remember ip routing on L3 switches so packets actually route between SVIs.',
   ],
   focusDevices:['CORE-SW1','CORE-SW2','ACC-SW1','ACC-SW2'],
   verifies:[],
  },
  {
   id:'fhrp',index:6,
   title:`7. ${fhrp} Gateway Redundancy & Live Failover`,
   domain:'IP Connectivity',
   concept:`Pair CORE-SW1 (priority 110, active) and CORE-SW2 (priority 100, backup) behind shared virtual .1 gateways on VLANs 10, 20, 30 and 99 using ${fhrp}.`,
   why:'Every PC points at .1 as its default gateway. If CORE-SW1 loses power, CORE-SW2 takes over .1 automatically so users never change settings.',
   keyFacts:[
    `CORE-SW1 runs ${fhrp} priority 110 (active); CORE-SW2 runs priority 100 (backup) sharing VIP .1.`,
    'Configure CORE-SW1 first, then Load & tweak onto CORE-SW2—changing hostname, .3 SVI IPs, and priority 100.',
    'Run Verify to prove PC-1 (VLAN 10) reaches SRV-1 (VLAN 20) BOTH normally AND with CORE-SW1 powered off!',
   ],
   focusDevices:['CORE-SW1','CORE-SW2'],
   verifies:[
    {id:'v-ivlan',label:'PC-1 (VLAN 10) reaches SRV-1 (VLAN 20) via .1 virtual gateway',from:'PC-1',to:'SRV-1',expect:'reach',why:`Proves inter-VLAN routing and ${fhrp} virtual gateway .1 work end to end.`},
    {id:'v-fhrp-fail',label:`CORE-SW1 powered off: PC-1 STILL reaches SRV-1 via CORE-SW2 (${fhrp} failover)`,from:'PC-1',to:'SRV-1',expect:'reach',powerOff:'CORE-SW1',why:`Proves CORE-SW2 takes over the .1 ${fhrp} gateway automatically when CORE-SW1 dies.`},
   ],
  },
  {
   id:'ospf',index:7,
   title:'8. OSPF Area 0 Dynamic Routing & Loopbacks',
   domain:'IP Connectivity',
   concept:'Configure Loopback0 router-IDs (10.255.60.1/.2/.11/.12), routed /30 core-to-edge uplinks (10.60.250.0/30–.12/30), and OSPF Area 0 across R1, R2, CORE-SW1 and CORE-SW2.',
   why:'Dynamic routing eliminates fragile static routes between core and edge—when a link or edge router fails, OSPF automatically computes the backup path.',
   keyFacts:[
    'Each router gets a stable /32 Loopback0 matching its OSPF router-id (R1=.1, R2=.2, CORE-SW1=.11, CORE-SW2=.12).',
    'Mark user/server VLAN SVIs as passive in OSPF so routing hellos never leak toward end users.',
    'Configure R1 by hand, then Load & tweak onto R2!',
   ],
   focusDevices:['CORE-SW1','CORE-SW2','R1','R2'],
   verifies:[
    {id:'v-ospf-nbrs',kind:'ospf-nbrs',label:'CORE-SW1 forms FULL OSPF Area 0 adjacencies with both R1 and R2',from:'CORE-SW1',to:'2',expect:'reach',why:'Proves real OSPF Area 0 hellos, subnets and router-IDs converged between the core and both edge routers.'},
   ],
  },
  {
   id:'wan-internet',index:8,
   title:isCisco?'9. Edge WAN Uplinks, Default Routes & NAT/PAT Breakout':'9. Edge WAN Uplinks & Default Route Failover',
   domain:'IP Connectivity & Services',
   concept:isCisco
    ?'Connect R1 and R2 to ISP (198.51.100.0/30 and .4/30), add default routes to ISP, originate the default route into OSPF (default-information originate), and configure NAT/PAT overload so private 10.60.x.x subnets reach the internet (ISP has no private return route—NAT is required!).'
    :isJunos
    ?'Connect R1 and R2 to ISP (198.51.100.0/30 and .4/30) with static default routes to ISP, and configure primary/backup static default routes on CORE-SW1 & CORE-SW2 (next-hop R1 preference 5, qualified-next-hop R2 preference 10). In this lab ISP routes 10.60.0.0/16 directly so you focus on Junos routing & failover.'
    :'Connect R1 and R2 to ISP (198.51.100.0/30 and .4/30), configure default routes to ISP, and advertise the default route into OSPF so internal subnets reach 8.8.8.8—and automatically fail over to R2 if R1 goes down. (In this lab ISP routes 10.60.0.0/16 directly so you focus on OSPF default failover.)',
   why:'Dual edge routers eliminate a single point of failure to the internet while redundant default routing steers traffic away from a dead edge automatically.',
   keyFacts:[
    'R1 uses 198.51.100.2/30 → ISP .1; R2 uses 198.51.100.6/30 → ISP .5.',
    isCisco?'Mark the ISP port ip nat outside, core uplinks ip nat inside, and enable ip nat inside source list NAT interface … overload.':isJunos?'CORE-SW1 & CORE-SW2 use static route 0.0.0.0/0 next-hop R1 with qualified-next-hop R2 preference 10.':'Both R1 and R2 originate a default route into OSPF Area 0.',
    'Run Verify to prove PC-1 reaches 8.8.8.8 AND stays online even with R1 powered off!',
   ],
   focusDevices:isJunos?['R1','R2','CORE-SW1','CORE-SW2']:['R1','R2'],
   verifies:[
    {id:'v-inet',label:'PC-1 reaches the internet (8.8.8.8) through R1 → ISP',from:'PC-1',to:'8.8.8.8',expect:'reach',why:'Proves OSPF default route, edge routing and internet breakout work end to end.'},
    {id:'v-wan-fail',label:'R1 powered off: PC-1 STILL reaches 8.8.8.8 via R2',from:'PC-1',to:'8.8.8.8',expect:'reach',powerOff:'R1',why:'Proves dual-edge OSPF default failover moves internet traffic to R2 automatically.'},
   ],
  },
 ];

 // Module 10 for Cisco CCNA: Extended ACL Guest Isolation + NTP/Syslog/Services
 if(isCisco){
  base.push({
   id:'acl-services',index:9,
   title:'10. Extended ACL Isolation & Device Services (NTP / Syslog)',
   domain:'Security & IP Services',
   concept:'Write extended ACL GUEST-ONLY on CORE-SW1 and CORE-SW2 (applied inbound on Vlan30) so Guest Wi-Fi/PCs (10.60.30.0/24) can reach the internet (8.8.8.8) while being blocked from Staff (10.60.10.0/24) and Servers (10.60.20.0/24), and point NTP + Syslog at SRV-1 (10.60.20.10).',
   why:'Guest networks must never reach internal servers, and synchronized NTP clocks + central Syslog are mandatory for incident troubleshooting.',
   keyFacts:[
    'ACLs evaluate top-down: deny ip 10.60.30.0 0.0.0.255 10.60.0.0 0.0.255.255 FIRST, then permit ip any any for internet.',
    'Apply ip access-group GUEST-ONLY in on interface Vlan30 on BOTH CORE-SW1 and CORE-SW2 so failover never bypasses security!',
    'Verify proves PC-3 reaches 8.8.8.8 (Yes) and is BLOCKED from SRV-1 (No, naming the exact deny rule).',
   ],
   focusDevices:['CORE-SW1','CORE-SW2'],
   verifies:[
    {id:'v-guest-inet',label:'Guest PC-3 STILL reaches the internet (8.8.8.8)',from:'PC-3',to:'8.8.8.8',expect:'reach',why:'Proves the permit rule lets guests browse the internet.'},
    {id:'v-guest-block',label:'Guest PC-3 is BLOCKED from production SRV-1',from:'PC-3',to:'SRV-1',expect:'block',why:'Proves GUEST-ONLY ACL stops guests from reaching internal servers.'},
    {id:'v-staff-ok',label:'Staff PC-1 STILL reaches SRV-1 normally',from:'PC-1',to:'SRV-1',expect:'reach',why:'Confirms the Guest ACL did not break authorized Staff access.'},
   ],
  });
 }

 return base;
}

export const BOOTCAMP_TRACKS:readonly BootcampTrackSpec[]=[
 {
  id:'cisco-ccna',brand:'cisco',brandLabel:'Cisco',certCode:'CCNA 200-301',
  title:'Cisco CCNA 200-301 Live Bootcamp',level:'associate',
  osLabel:'Cisco IOS-XE',fhrpLabel:'HSRP',minutes:120,
  summary:'All 11 devices live on one enterprise rack from step 1. Layer IOS CLI, VLANs, 802.1Q trunks, LACP, Rapid PVST+, SVIs, HSRP failover, OSPF Area 0, NAT/PAT, and Guest ACLs step by step.',
  hardwareNote:'2× Catalyst C8300 · 2× Catalyst C9300 · 2× Catalyst C9200L · Server & 3 PCs',
  modules:coreModules('cisco'),
 },
 {
  id:'arista-ace-a',brand:'arista',brandLabel:'Arista',certCode:'ACE-A',
  title:'Arista ACE-A (EOS Fundamentals) Live Bootcamp',level:'associate',
  osLabel:'Arista EOS',fhrpLabel:'VRRP',minutes:105,
  summary:'Build an entire Arista EOS enterprise rack from blank gear: EOS CLI, VLANs, trunks, LACP Port-Channel, Rapid PVST+, SVIs, VRRP failover, OSPF Area 0, and dual-edge WAN failover.',
  hardwareNote:'4× Arista 7280SR3 · 2× Arista 720XP · Server & 3 PCs',
  modules:coreModules('arista'),
 },
 {
  id:'juniper-jncia',brand:'juniper',brandLabel:'Juniper',certCode:'JNCIA-Junos',
  title:'Juniper JNCIA-Junos Live Bootcamp',level:'associate',
  osLabel:'Juniper Junos OS',fhrpLabel:'VRRP',minutes:105,
  summary:'Master Junos set and commit on one live rack from step 1: system & SSH, VLANs, trunks, ae1 LACP, RSTP, IRB gateways, VRRP failover, OSPF Area 0, and dual-edge WAN routing.',
  hardwareNote:'2× Juniper MX204 · 2× Juniper EX4400 · 2× Juniper EX2300 · Server & 3 PCs',
  modules:coreModules('juniper'),
 },
 {
  id:'aruba-acsa',brand:'aruba',brandLabel:'HPE Aruba',certCode:'ACSA (AOS-CX)',
  title:'HPE Aruba ACSA (AOS-CX) Live Bootcamp',level:'associate',
  osLabel:'HPE ArubaOS-CX',fhrpLabel:'VRRP',minutes:105,
  summary:'Configure one live Aruba AOS-CX campus rack from factory blank: AOS-CX CLI, VLANs, trunks, LAG 1, Spanning Tree, SVIs, VRRP failover, OSPF Area 0, and dual-edge internet routing.',
  hardwareNote:'2× Catalyst C8300 edge · 2× Aruba CX 8325 core · 2× Aruba CX 6100 access · Server & 3 PCs',
  modules:coreModules('aruba'),
 },
];

export const BOOTCAMP_TRACK_IDS=BOOTCAMP_TRACKS.map(t=>t.id) as readonly BootcampTrackId[];
export const bootcampTrack=(id:string):BootcampTrackSpec|undefined=>BOOTCAMP_TRACKS.find(t=>t.id===id);
