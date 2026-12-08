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
import {fromBuildSteps,type GuideStep,type HowTo,type GuideMode,type GuideTarget} from './howto.ts';

export type HowToLevel='beginner'|'intermediate'|'expert';
export type HowToCategory='Home & office'|'WAN & sites'|'Applications'|'Data center';
export type HowToFault={title:string;symptom:string;fix:string;layer:1|2|3|4|7;/** Failure-lab cause to practise it, when one exists (src/net/faults.ts). */drill?:string};
export type HowToMeta={id:ScenarioId;level:HowToLevel;category:HowToCategory;vendors:string[];minutes:number;
 /** One-line routing story and security story (the derived tables carry the numbers). */routing:string;security:string;
 faults:HowToFault[];
 /** Real-world steps the lab cannot verify (features.ts not-simulated); shown as "On real gear", manual tick. */realGear:{title:string;why:string;how:string[]}[];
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
  realGear:[{title:'SD-WAN member rules and SLA steering (FortiOS)',why:'Real SD-WAN picks the best link per application from live latency/jitter/loss; the lab fails over with IP SLA and tracked routes.',how:['config system sdwan','set status enable','config members','edit 1 set interface "HUB-A" next','edit 2 set interface "HUB-B" next end','config health-check','edit "HQ" set server "10.255.0.1" set members 1 2 next end','config service','edit 1 set name "voice" set dst "HQ-LAN" set mode sla set priority-members 1 2 next end','end']},
   {title:'Meraki Auto VPN uplink selection',why:'Dashboard-only feature.',how:['Security & SD-WAN → SD-WAN & traffic shaping → Uplink selection: VoIP prefers WAN 1 with SLA']}],
  verify:['Both tunnels up at every branch','Branch reaches the HQ server','Shut ISP-A: traffic moves to the backup tunnel','Guest breaks out locally and cannot reach HQ']},
 {id:'app-hosting',level:'intermediate',category:'Applications',vendors:['Palo Alto Networks','Fortinet','Arista','Dell','Opengear'],minutes:90,
  routing:'The edge firewall publishes the site with destination NAT; the two web servers announce the same address with BGP so the leaves load-share (ECMP); app and database tiers route through the internal firewall.',
  security:'Internet → web on 443 only; web → app on 8443; app → database on 5432; everyone → DNS/NTP; SSH only from the bastion; everything else denied and logged; firewall HA.',
  faults:[{title:'DNAT without a security rule',symptom:'The VIP answers ping from inside but the internet times out.',fix:'Add the allow rule for the post-NAT destination zone.',layer:3},
   {title:'MLAG peer link down',symptom:'Half the servers lose their gateway.',fix:'Restore the peer link; check the MLAG domain on both leaves.',layer:2},
   {title:'DNS points at the private address',symptom:'Works inside, fails outside.',fix:'Publish the public VIP in the external zone.',layer:7,drill:'dns-misconfig'}],
  realGear:[{title:'Load-balancer health checks',why:'No load-balancer appliance in the catalog; ECMP removes a dead server only when its BGP session drops.',how:['On a real LB: pool with HTTP health check GET /health every 5 s, 3 failures to mark down']},
   {title:'TLS certificates',why:'HTTPS is a service flag in the lab; certificate chains and expiry are not checked.',how:['Install the certificate and full chain on both web servers','Check expiry and SANs with openssl s_client -connect www.example.lab:443']}],
  verify:['Internet client opens https://www.example.lab','Internet cannot reach the database','App reaches the database on 5432','One web server down: the site still answers']},
 {id:'campus',level:'intermediate',category:'Home & office',vendors:['Cisco','Fortinet','Juniper','HPE Aruba'],minutes:120,
  routing:'OSPF area 0 between core and distribution with /31 links; HSRP gateways on the distribution SVIs with uplink tracking; the firewall pair originates the default route.',
  security:'Voice and data separated; DHCP snooping and dynamic ARP inspection on access; guest in its own VRF to the internet only; AAA for device logins.',
  faults:[{title:'Spanning-tree root on an access switch',symptom:'Traffic between floors takes the long way; one uplink is idle.',fix:'Set the distribution switches as root primary/secondary.',layer:2,drill:'stp-root-access'},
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
  faults:[{title:'Underlay MTU too small for VXLAN',symptom:'Small pings pass, large transfers stall.',fix:'MTU 9214 on every fabric link (VXLAN adds 50 bytes).',layer:3,drill:'mtu-blackhole'},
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
export function buildHowTo(id:ScenarioId,mode:GuideMode='simple'):HowTo&{facts:ReturnType<typeof howToFacts>;meta:HowToMeta}{
 const info=scenarioInfo(id),meta=howToMeta(id);if(!info||!meta)throw new Error(`Unknown how-to ${id}`);
 const target=planScenario(id),start=planScenario(id,{},{unconfigured:true});
 const steps:GuideStep[]=fromBuildSteps(start.buildGuide??[],`${id}:`).map(s=>({...enrich(s,target.board),source:'howto' as const,...(s.extra?{expertOnly:true}:{})}));
 const real:GuideStep[]=meta.realGear.map((r,i)=>({id:`${id}:real${i}`,phase:'real-gear',title:r.title,why:r.why,do:{cli:undefined,ui:r.how},realGear:true,expertOnly:mode==='simple'?false:undefined,source:'howto' as const}));
 const all=[...steps,...real];const phases:{id:string;title:string}[]=[];for(const s of all)if(!phases.some(p=>p.id===s.phase))phases.push({id:s.phase,title:s.phase==='real-gear'?'On real gear (not simulated)':PH[s.phase]??s.phase});
 return {id:`howto-${id}`,title:info.title,scenario:id,level:meta.level,mode,summary:info.goal,phases,steps:all,start:()=>structuredClone(start.board),facts:howToFacts(target),meta};
}
const PH:Record<string,string>={survey:'Site survey',receiving:'Receiving',rack:'Rack & mount',power:'Power',cable:'Cabling',label:'Labeling',inspect:'Fiber inspection',certify:'Certification',console:'Connect & manage',firmware:'Firmware',base:'Base settings',l2:'Layer 2',l3:'Layer 3',services:'Services',endpoints:'Endpoints',verify:'Verify',save:'Save'};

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
