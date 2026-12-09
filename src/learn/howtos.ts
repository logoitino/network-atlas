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
import {fhrpName} from '../planner/kit.ts';
import {verifyFor} from '../cli/intents.ts';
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
 {id:'dual-isp-campus',level:'intermediate',category:'WAN & sites',vendors:['Cisco','Arista','Juniper','HPE Aruba','Dell'],minutes:90,
  routing:'R1 and R2 each have a circuit to both providers and NAT the campus behind their primary circuit; four routed /24 links join them to D-SW1 and D-SW2, which default to their own router and fall back to the other; the user VLANs live on the distribution SVIs.',
  security:'Only the edge routers face the internet (per-egress NAT overload: one rule per provider circuit, no inbound translations); the access layer is pure layer 2 with spanning tree blocking the redundant uplinks; management by SSH.',
  faults:[{title:'HSRP without preempt',symptom:'After D-SW1 comes back, D-SW2 keeps answering for the .1 gateway.',fix:'standby <vlan> preempt on D-SW1 (priority 110).',layer:3},
   {title:'EtherChannel member mismatch',symptom:'show etherchannel summary shows one port (I) individual or (s) suspended.',fix:'Same speed, mode trunk and allowed VLANs on both members; channel-group 1 mode active on both ends.',layer:2},
   {title:'Spanning-tree root on an access switch',symptom:'Inter-VLAN traffic hairpins through an access switch; the EtherChannel sits idle.',fix:'spanning-tree vlan 10-40 root primary on D-SW1, secondary on D-SW2.',layer:2,drill:'stp-root-access'}],
  realGear:[{vendor:'cisco',title:'HSRP interface tracking (standby track)',why:'In this lab HSRP fails over with the switch, not with its uplink: tracking an uplink is configuration only.',how:['track 1 interface GigabitEthernet1/0/48 line-protocol','interface Vlan10','standby 10 track 1 decrement 20']},
   {vendor:'arista',title:'VRRP uplink tracking (tracked object)',why:'In this lab VRRP fails over with the switch, not with its uplink: tracking an uplink is configuration only.',how:['track UPLINK interface Ethernet48 line-protocol','interface Vlan10','vrrp 10 tracked-object UPLINK decrement 20']},
   {vendor:'juniper',title:'VRRP interface tracking (track interface … priority-cost)',why:'In this lab VRRP fails over with the switch, not with its uplink: tracking an uplink is configuration only.',how:['set interfaces irb unit 10 family inet address 192.168.1.254/24 vrrp-group 10 track interface ge-0/0/47 priority-cost 20','commit']},
   {vendor:'aruba',title:'VRRP tracking (track … interface)',why:'In this lab VRRP fails over with the switch, not with its uplink: tracking an uplink is configuration only.',how:['vrrp track 1','track interface 1/1/48','interface vlan 10','vrrp 10 address-family ipv4','track 1']}],
  verify:['PC1 reaches 8.8.8.8 through NAT','Pull R1’s ISP-1 circuit: PC1 still reaches 8.8.8.8, translated to 4.4.4.2','PCs in VLANs 10–40 reach each other through the HSRP gateway .1','The EtherChannel is up with both members bundled','Power off D-SW1: hosts keep their gateway','Power off R1: the campus stays online','Cut A-SW1’s D-SW1 uplink: PC1 stays online through D-SW2']},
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
export type HowToVendor='cisco'|'fortinet'|'meraki'|'arista'|'juniper'|'aruba';
/** Vendor variants a scenario offers (the library's vendor filter picks one). */
export const HOWTO_VARIANTS:Partial<Record<ScenarioId,{vendor:HowToVendor;label:string}[]>>={'dual-isp-campus':[{vendor:'cisco',label:'Cisco (Catalyst, HSRP)'},{vendor:'arista',label:'Arista (7280, VRRP)'},{vendor:'juniper',label:'Juniper (EX4400, VRRP)'},{vendor:'aruba',label:'HPE Aruba (CX, VRRP)'}],'sdwan-branch':[{vendor:'cisco',label:'Cisco C8300 (IP SLA + tracked routes, PBR)'},{vendor:'fortinet',label:'FortiGate SD-WAN (config system sdwan)'},{vendor:'meraki',label:'Meraki MX (SD-WAN & traffic shaping)'}]};
/** Library vendor name → variant. */
export const variantFor=(id:ScenarioId,vendor?:string):HowToVendor|undefined=>{const v=HOWTO_VARIANTS[id];if(!v||!vendor)return;const k=vendor.toLowerCase();return v.find(x=>k.includes(x.vendor)||(x.vendor==='fortinet'&&/forti/.test(k))||(x.vendor==='aruba'&&/hpe|aruba/.test(k)))?.vendor;};
export function buildHowTo(id:ScenarioId,mode:GuideMode='simple',o:{vendor?:HowToVendor}={}):HowTo&{facts:ReturnType<typeof howToFacts>;meta:HowToMeta;vendor?:HowToVendor}{
 const info=scenarioInfo(id),meta=howToMeta(id);if(!info||!meta)throw new Error(`Unknown how-to ${id}`);
 const ov=o.vendor?{vendor:o.vendor} as never:{};
 const target=planScenario(id,ov),start=planScenario(id,ov,{unconfigured:true});
 const bsteps=start.buildGuide??[],sessions=new Map<string,CliSession>();
 const steps:GuideStep[]=fromBuildSteps(bsteps,`${id}:`).map((s,i)=>typed({...enrich(s,target.board),source:'howto' as const,...(s.extra?{expertOnly:true}:{})},bsteps[i],i,sessions));

 // failover drills (dual-ISP campus): do it on the map, the check proves it on a copy of the board
 if(id==='dual-isp-campus'){const at=steps.map(x=>x.phase).lastIndexOf('l3');const nat=perEgressNatSteps(target.board,bsteps,sessions);steps.splice(at<0?steps.length:at+1,0,...nat.filter(x=>x.phase!=='failover'));steps.push(...dualIspDrills(target.board),...nat.filter(x=>x.phase==='failover'));}
 // SD-WAN on the branch edges the variant actually built: a real, checked step (FortiOS CLI / Meraki dashboard)
 const sd=id==='sdwan-branch'?sdwanSteps(target.board):[];
 const done=new Set(sd.map(x=>x.covers));
 if(sd.length){const at=steps.map(x=>x.phase).lastIndexOf('l3');steps.splice(at<0?steps.length:at+1,0,...sd.map(x=>x.step));}
 const variant=o.vendor??(HOWTO_VARIANTS[id]?'cisco':undefined);
 const real:GuideStep[]=meta.realGear.filter(r=>!done.has(r.title)&&(!r.vendor||r.vendor===variant)).map((r,i)=>({id:`${id}:real${i}`,phase:'real-gear',title:r.title,why:r.why,do:{cli:undefined,ui:r.how},realGear:true,expertOnly:mode==='simple'?false:undefined,source:'howto' as const}));
 const all=[...steps,...real];const phases:{id:string;title:string}[]=[];for(const s of all)if(!phases.some(p=>p.id===s.phase))phases.push({id:s.phase,title:phaseTitle(s.phase)});
 const out={...(o.vendor?{vendor:o.vendor}:{}),id:`howto-${id}${o.vendor?`-${o.vendor}`:''}`,title:o.vendor?`${info.title} — ${HOWTO_VARIANTS[id]?.find(v=>v.vendor===o.vendor)?.label??o.vendor}`:info.title,scenario:id,level:meta.level,mode,summary:info.goal,phases,steps:all,start:()=>structuredClone(start.board),facts:howToFacts(target),meta:{...meta,realGear:meta.realGear.filter(r=>!r.vendor||r.vendor===variant)}};
 return perVendorFhrp(out,target.board);
}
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
   [`Keep the ping from PC1 running`,`Select R1 → Physical → power off`,'Watch replies resume via R2 (show ip route 0.0.0.0 on D-SW1 shows the backup route)','Power R1 back on'],{kind:'device',deviceId:R1.id},off(R1.id),'R1 powered off'),
  mk2('asw1','Drill: cut A-SW1’s uplink to D-SW1 — spanning tree unblocks the other uplink','A-SW1 is dual-homed: spanning tree blocks one uplink to stop a loop and opens it when the forwarding uplink fails.',
   [`Keep the ping from PC1 running`,`Unplug the cable between A-SW1 and D-SW1 (select it → Delete, or pull it on the faceplate)`,'Watch: show spanning-tree on A-SW1 moves the other uplink to forwarding','Plug the cable back in'],{kind:'device',deviceId:A1.id},cut(A1.id,D1.id),'A-SW1’s D-SW1 uplink cut'),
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
   do:{cli:{device:d.id,lines:pseudo.cli!,shell:'console'}},target:{kind:'tab',deviceId:d.id,tab:'cli'},expect:'show ip nat translations: inside global 1.1.1.2 normally, 4.4.4.2 when ISP-1 is down (R1)',
   hints:[`${name} needs two "ip nat inside source route-map … interface … overload" rules.`,'route-map NAT-PRIMARY matches the NAT ACL and interface Gi0/0/0; NAT-BACKUP matches Gi0/0/1.'],
   check:(b:Board)=>{const r=natRule(b,d.id);return r.n>=2&&r.maps?{ok:true,detail:`${name}: ${r.n} per-circuit NAT rules`}:{ok:false,detail:r.n<2?`${name}: ${r.n} NAT rule(s) — one per provider circuit is needed`:`${name}: route-maps NAT-PRIMARY / NAT-BACKUP are missing`};}},pseudo,0,sessions));}
 // the provider drill: pull R1's ISP-1 circuit, PC1 keeps the internet and R1 now translates to its ISP-2 address
 const R1=named(target,'R1'),I1=named(target,'ISP-1'),PC1=named(target,'PC1');
 if(R1&&I1&&PC1)out.push({id:'drill:isp1',phase:'failover',source:'howto',onDemand:true,title:'Drill: pull R1’s ISP-1 cable — PC1 still reaches 8.8.8.8, translated to 4.4.4.2',
  why:'Per-egress NAT at work: R1’s default moves to ISP-2 and the NAT-BACKUP rule translates to 4.4.4.2, an address ISP-2 routes back.',
  do:{ui:['Keep ping -t 8.8.8.8 running on PC1',`Unplug the cable between R1 and ISP-1`,'On R1: show ip nat translations — inside global is now 4.4.4.2','Plug the cable back in']},target:{kind:'device',deviceId:R1.id},
  expect:'Replies continue; R1 translates 192.168.1.x → 4.4.4.2',
  check:(b:Board)=>{const t={...b,cables:b.cables.filter(c=>!((c.a.device===R1.id&&c.b.device===I1.id)||(c.a.device===I1.id&&c.b.device===R1.id)))};
   let r:{ok?:boolean;events?:{device:string;summary?:string}[]};try{r=createNetRuntime().ping(t,PC1.id,'8.8.8.8',{count:3}) as never;}catch(e){return {ok:false,detail:(e as Error).message};}
   const g=/inside global (\S+)/.exec((r.events??[]).find(e=>e.device===R1.id&&/NAT: inside local/.test(e.summary??''))?.summary??'')?.[1];
   return r.ok&&g?{ok:g==='4.4.4.2'||!g.startsWith('1.1.1.'),detail:g.startsWith('1.1.1.')?`R1 still translates to ${g} — ISP-2 cannot route that back: add the NAT-BACKUP rule`:`With ISP-1 down, PC1 reaches 8.8.8.8 translated to ${g}.`}:{ok:false,detail:'With ISP-1 down, PC1 cannot reach 8.8.8.8 — check R1’s backup default and the NAT-BACKUP rule'};}});
 return out;
}
