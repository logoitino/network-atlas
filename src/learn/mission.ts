/* v46 Mission Guide: the hardest builds the app can make, decomposed into 5–9 milestones. Each milestone has a one-sentence
   goal, why it matters, the smallest next step (a how-to step), a live engine-verified checkpoint, and Show me / Do this step /
   Explain hooks. Around it: adaptive mentoring (stuck detection with escalating help, one suggestion at a time),
   root-cause-first troubleshooting (the one fix that unblocks the most), a narrated design tour (physical → L2 → L3 →
   services → security, with camera focus hooks) and a one-line reflection per milestone saved to the journal.
   Steps, checks and "Do this step" come from the scenario how-tos (src/learn/howtos.ts) so the same verified content drives
   both. Checkpoints use the engine (reach, internet, 802.1X sessions, multicast receivers, BGP exits). Pure. */
import type {Board,Device} from '../board.ts';
import type {ScenarioId} from '../planner/index.ts';
import {buildHowTo,HOWTO_VARIANTS,requestFor,type HowToVendor} from './howtos.ts';
import {planScenario} from '../planner/index.ts';
import {missionPlan,MISSION_SCENARIOS,type Milestone as PlanMilestone} from '../planner/mission.ts';
import {initProgress,tickProgress,markStep,type GuideStep,type GuideProgress,type HowTo,type GuideTarget,targetOf} from './howto.ts';
import {reach} from '../exercises/kit.ts';
import {pathOf} from './protocolLab.ts';
import {linesWithWhy,lineWhy,blockWhy} from './lineWhy.ts';
import {guessIntent} from '../cli/failure.ts';
import {failureFor,matchStepLine,type CliFailure} from '../cli/failure.ts';
import {renderFix} from './guidedFix.ts';
import {commandsFor} from '../cli/intents.ts';
import type {CliSession} from '../cli/ios.ts';
import {portDisplayName} from '../portNames.ts';
import {createNetRuntime} from '../net/engine.ts';
import {checkSetup,type Diagnosis,type Fault} from '../net/diagnose.ts';
import {flavorOf} from '../cli/common.ts';
import {labEnableSecret} from '../cli/intents.ts';
import {milestoneStatus,rootCauses,explainPath,type Check as EngineCheck,type PathStep} from '../net/mission.ts';
import type {LearnerLevel} from './levels.ts';
import type {AcademyProgress} from './academy.ts';
import {stepWhy} from './howto.ts';

// ------------------------------------------------------------------------------------------------ shapes
export type Group='site'|'boot'|'l2'|'l3'|'svc'|'end'|'prove'|'fail'|'hand';
const GROUP_PHASES:Record<Group,string[]>={site:['survey','receiving','rack','power','cable','label','inspect','certify'],boot:['console','firmware','base'],l2:['l2'],l3:['l3'],svc:['services'],end:['endpoints'],prove:['verify','save','burnin'],fail:['failover'],hand:['acceptance','handover','real-gear']};
/** A checkpoint the engine verifies (device names, resolved on the board). Mirrors the engine's milestoneStatus check kinds. */
export type Check={id:string;label:string}&({kind:'reach';from:string;to:string}|{kind:'internet';from:string}|{kind:'authorized';host:string;switch:string}|{kind:'mcastReceives';source:string;group:string;hosts:string[]}|{kind:'bgpExit';from:string;to:string;via:string}|{kind:'bgpBest';device:string;prefix:string;via:string});
export type MilestoneDef={id:string;title:string;goal:string;why:string;learned:string;groups:Group[];checks?:Check[];/** physical prep and bring-up, grouped and collapsed in the guide */prep?:boolean;
 /** explicit how-to step ids (from the planner's missionPlan) instead of phase groups */stepIds?:string[];/** engine Check objects (device ids) from missionPlan */engine?:EngineCheck[];/** device names to frame when the milestone opens */focus?:string[];/** a different scenario (capstone) */scenario?:ScenarioId};
/** The name a device will have once configured (mission boards start with factory hostnames): show it as a ghost tag. */
export const plannedNameOf=(d:Device)=>(d as Device&{plannedName?:string}).plannedName;
export type Mission={id:string;title:string;level:'intermediate'|'expert';summary:string;scenario:ScenarioId;minutes:number;milestones:MilestoneDef[];
 /** chapters by device role (switches → router → firewall → servers), generated from the scenario's how-to */byRole?:boolean};
export type CheckResult={id:string;label:string;ok:boolean;detail:string};

// ------------------------------------------------------------------------------------------------ missions
const M=(id:string,title:string,goal:string,why:string,learned:string,groups:Group[],checks?:Check[],focus?:string[],scenario?:ScenarioId):MilestoneDef=>({id,title,goal,why,learned,groups,...(checks?{checks}:{}),...(focus?{focus}:{}),...(scenario?{scenario}:{})});
export const MISSIONS:Mission[]=[
 {id:'full-network',title:'Build a complete network',level:'intermediate',scenario:'full-build',minutes:180,byRole:true,summary:'Configure a whole network yourself, one device role at a time: plan and cabling, the switches, the router, the firewall, the servers’ network side, then prove it end to end and break it on purpose. Choose how much help you want — guided, hints or solo — and change it any time.',milestones:[]},
 {id:'evpn-fabric',title:'EVPN-VXLAN data-center fabric',level:'expert',scenario:'dc-evpn',minutes:150,summary:'A leaf-spine fabric with an eBGP underlay, VXLAN overlay and anycast gateways, dual-homed servers on leaf pairs and border leaves to the internet.',milestones:[
  M('site','Racks, power and fabric cabling','Every spine and leaf is racked on A/B power with every leaf cabled to every spine.','In a Clos fabric every leaf–spine link is a forwarding path; one missing cable is one lost ECMP path.','A leaf-spine fabric is cabled as a full bipartite mesh: every leaf to every spine.',['site'],undefined,['spine-1','leaf-01']),
  M('boot','Bring every switch up','Each switch has its name, management address, credentials and the standard release.','A consistent baseline makes 40 switches behave like one system.','Bring-up is the same on every switch: identity, management, users, firmware — then the fabric.',['boot']),
  M('underlay','eBGP underlay with ECMP','Every leaf learns every other leaf’s loopback over all spines.','The overlay rides on the underlay: tunnels only come up when loopbacks are reachable over equal-cost paths.','The underlay is plain IP routing between loopbacks; ECMP spreads it over every spine.',['l3'],undefined,['spine-1','spine-2']),
  M('overlay','VXLAN overlay and anycast gateways','Server VLANs are mapped to VNIs and every leaf answers the same gateway address.','Anycast gateways keep the first hop on the local leaf, so traffic never trombones across the fabric.','VXLAN carries layer 2 over the IP underlay; the gateway is the same on every leaf.',['l2','svc']),
  M('servers','Dual-homed servers','Every server is attached to its leaf pair and has its address.','Two leaves per rack means a leaf can fail or be upgraded without taking servers down.','Dual-homing moves the single point of failure from the leaf to nothing.',['end'],[{id:'srv',kind:'reach',from:'srv-01-01',to:'10.10.2.11',label:'srv-01-01 reaches srv-02-01 across the fabric'},{id:'srv2',kind:'reach',from:'srv-01-01',to:'10.10.3.11',label:'srv-01-01 reaches rack 3'}]),
  M('border','Border leaves to the internet','Servers reach the internet through the border leaves.','The border is where the fabric meets the outside world and its policy.','Border leaves are the only place the fabric touches the internet edge.',['prove'],[{id:'inet',kind:'internet',from:'srv-01-01',label:'srv-01-01 reaches 8.8.8.8'}]),
  M('fail','Survive a spine and a leaf failure','Traffic keeps flowing when a spine or a leaf of a pair fails.','Redundancy you have not failed is a guess.','ECMP and dual-homing turn failures into capacity loss, not outages.',['fail']),
  M('handover','Accept and hand over','Acceptance tests pass and the as-built is documented.','The people who run it were not there when you built it.','A build is done when someone else can operate it from the handover pack.',['hand'])]},
 {id:'dual-isp',title:'Dual-ISP campus with gateway redundancy and NAT failover',level:'intermediate',scenario:'dual-isp-campus',minutes:120,summary:'Two providers, two NAT routers, a distribution pair sharing every VLAN gateway over an EtherChannel, and dual-homed access switches.',milestones:[
  M('site','Rack, power and cabling','Every device is racked, powered and cabled per the drawing.','The redundancy in this design is only as good as the cables that implement it.','Dual-homing starts at layer 1: two cables to two different switches.',['site']),
  M('boot','Bring every device up','Each device has its name, management and credentials.','A clean baseline makes the rest predictable.','Every device starts from the same baseline.',['boot']),
  M('l2','VLANs, trunks and the EtherChannel','Access switches trunk to both distribution switches; the distribution pair is joined by an LACP bundle.','Layer 2 decides which paths spanning tree blocks and which carry traffic.','LACP bundles parallel links into one; spanning tree blocks the redundant uplink.',['l2'],undefined,['D-SW1','D-SW2']),
  M('l3','Gateways and routing','Every VLAN has a redundant virtual gateway and the distribution switches default to both routers.','Hosts keep one gateway address whichever switch is alive.','A virtual gateway gives hosts one address and two routers.',['l3']),
  M('nat','NAT on both circuits','Each router translates the campus behind its own provider.','Per-egress NAT keeps replies on the provider that owns the address.','Each exit needs its own translation rule, or replies come back the wrong way.',['svc','end'],[{id:'pc1-pc4',kind:'reach',from:'PC1',to:'192.168.4.10',label:'PC1 reaches the server'},{id:'inet',kind:'internet',from:'PC1',label:'PC1 reaches 8.8.8.8'}]),
  M('prove','Prove it and save','Every check passes and every device is saved.','Unsaved changes vanish at the next reload.','Verify, then save — in that order.',['prove']),
  M('fail','Fail everything once','Power off D-SW1, power off R1, pull ISP-1: users stay online.','This is the whole point of the design.','Failover drills turn a diagram into a guarantee.',['fail']),
  M('handover','Accept and hand over','Acceptance and documentation are complete.','Handover is part of the build.','A design is finished when it is documented and accepted.',['hand'])]},
 {id:'bgp-te',title:'Enterprise BGP traffic engineering with route reflectors',level:'expert',scenario:'bgp-te',minutes:120,summary:'A dual-homed AS that leaves through ISP-A (local-pref), steers the internet back the same way (prepend + MED) and replaces the iBGP full mesh with two route reflectors.',milestones:[
  M('site','Rack, power and cabling','Edges, core and reflectors are racked and cabled.','The physical diversity of the two edges is what BGP will steer between.','Two edges on two providers is the start of multihoming.',['site']),
  M('boot','Bring every router up','Every router has its identity and management.','Same baseline everywhere.','Baseline before protocols.',['boot']),
  M('igp','IGP and iBGP on loopbacks','OSPF carries the loopbacks; every router peers with both route reflectors.','iBGP on loopbacks survives any single link; reflectors replace n(n−1)/2 sessions.','Route reflectors break iBGP split horizon without a full mesh.',['l3'],undefined,['RR-1','RR-2']),
  M('policy','Outbound and inbound policy','HOST-1 leaves through ISP-A and the internet returns through ISP-A.','You decide where traffic leaves; you can only influence where it returns.','Local-pref steers outbound; prepend and MED influence inbound.',['end','prove'],[{id:'inet',kind:'internet',from:'HOST-1',label:'HOST-1 reaches 8.8.8.8'},{id:'best',kind:'bgpBest',device:'CORE-1',prefix:'8.8.8.8/32',via:'EDGE-A',label:'CORE-1’s best path to 8.8.8.8 is via EDGE-A (local-pref)'},{id:'out',kind:'bgpExit',from:'HOST-1',to:'8.8.8.8',via:'EDGE-A',label:'HOST-1 exits through EDGE-A'},{id:'in',kind:'bgpExit',from:'INET',to:'203.0.113.10',via:'ISP-A',label:'The internet returns through ISP-A'}]),
  M('fail','Fail the preferred path and a reflector','Cutting ISP-A moves both directions to ISP-B; losing RR-1 changes nothing.','Policy must fail over as gracefully as it steers.','BGP withdraws a dead path; two reflectors make the control plane redundant.',['fail']),
  M('handover','Accept and hand over','Policy and failover are documented.','The next engineer must understand why traffic goes where it goes.','Document intent, not just configuration.',['hand'])]},
 {id:'mpls-l3vpn',title:'Service-provider MPLS L3VPN for two customers',level:'expert',scenario:'mpls-l3vpn',minutes:120,summary:'Two customers with identical addresses across one MPLS core, separated by VRFs, RDs and route-targets.',milestones:[
  M('site','Rack, power and cabling','PEs, P and CE routers are racked and cabled.','The core links carry every customer — they are the critical path.','A provider core is a few links carrying many customers.',['site']),
  M('boot','Bring every router up','Every router has its identity and management.','Same baseline everywhere.','Baseline before protocols.',['boot']),
  M('core','IGP, LDP and VPNv4','Loopbacks are reachable, LDP is up on every core link and the PEs exchange VPNv4.','Labels are what let the P router forward without customer routes.','The P core knows labels, not customers.',['l3'],undefined,['P-1']),
  M('vrfs','VRFs and customer edges','RED and BLUE each reach their far site — with the same addresses.','Route-targets decide which VRF installs which routes.','RD makes routes unique; RT decides who imports them.',['end','prove'],[{id:'red',kind:'reach',from:'RED-PC-1',to:'10.2.0.10',label:'RED reaches RED site 2'},{id:'blue',kind:'reach',from:'BLUE-PC-1',to:'10.2.0.10',label:'BLUE reaches BLUE site 2'}],['PE-1','PE-2']),
  M('fail','Break the label path','Removing LDP on one core link stops VPN traffic while loopback pings still work.','This is the fault you will meet in production — learn its signature now.','A working ping between routers proves IP, not labels.',['fail']),
  M('handover','Accept and hand over','Separation and failover are documented.','Customers will ask you to prove separation.','Separation is proven with tests, not promised.',['hand'])]},
 {id:'campus-nac',title:'Campus 802.1X / MAB with RADIUS',level:'expert',scenario:'dot1x-nac',minutes:90,summary:'Every access port authenticates: 802.1X for PCs, MAB for phones and printers, guest/auth-fail VLAN for failures, critical VLAN when RADIUS is down.',milestones:[
  M('site','Rack, power and cabling','Core, access switch and servers are racked and cabled.','The RADIUS path is as critical as the uplinks.','Authentication depends on reaching the server.',['site']),
  M('boot','Bring the switches up','Identity, management and credentials on both switches.','Same baseline everywhere.','Baseline first.',['boot']),
  M('net','VLANs and routing','Staff, voice, printer, guest and critical VLANs exist and route.','RADIUS can only place a user in a VLAN that exists.','Dynamic VLAN assignment needs the VLANs built first.',['l2','l3']),
  M('aaa','RADIUS and port authentication','ACC-1 talks to RADIUS-1 and every access port authenticates.','A port that never asks is an open door.','802.1X asks who you are; MAB checks what you are.',['svc','end'],[{id:'pc1',kind:'authorized',host:'PC-1',switch:'ACC-1',label:'PC-1 authorized by 802.1X'},{id:'prn',kind:'authorized',host:'PRN-1',switch:'ACC-1',label:'PRN-1 authorized by MAB'},{id:'srv',kind:'reach',from:'PC-1',to:'10.0.50.10',label:'PC-1 reaches SRV-1'}],['ACC-1','RADIUS-1']),
  M('prove','Prove it and save','Checks pass and configs are saved.','Unsaved AAA config is the classic Monday-morning outage.','Verify, then save.',['prove']),
  M('fail','RADIUS down','With RADIUS off, ports move to the critical VLAN instead of locking everyone out.','The fallback is part of the design.','Plan for the server being down.',['fail']),
  M('handover','Accept and hand over','Policy, fallbacks and the RADIUS client list are documented.','The next change to RADIUS must not break the switches.','Document the shared secrets’ owners, not the secrets.',['hand'])]},
 {id:'multicast-video',title:'Multicast video across PIM-SM',level:'expert',scenario:'multicast-video',minutes:90,summary:'One source streams to a group; PIM sparse mode with an RP builds the tree, IGMP joins pull it to receivers and snooping keeps it off other ports.',milestones:[
  M('site','Rack, power and cabling','Routers, switches, source and receivers are cabled.','Every routed link on the path must run PIM later.','The multicast tree follows the cabling.',['site']),
  M('boot','Bring every device up','Identity and management everywhere.','Same baseline everywhere.','Baseline first.',['boot']),
  M('unicast','Unicast routing','Every router reaches the source and the RP.','PIM builds its tree along the unicast path (RPF).','Multicast needs working unicast first.',['l2','l3'],undefined,['RP-1']),
  M('pim','PIM, the RP and IGMP','Receivers join, PIM builds the tree and the stream from SRC-1 (iperf2: iperf -c 239.1.1.1 -u -T 32 -t 30) reaches them.','Joins pull traffic; nothing is sent where nobody asked.','Receivers pull; the RP is where sources and receivers meet.',['end','prove'],[{id:'rx',kind:'mcastReceives',source:'SRC-1',group:'239.1.1.1',hosts:['RX-1','RX-2'],label:'RX-1 and RX-2 receive 239.1.1.1'}]),
  M('fail','Watch who receives','A host that did not join sees nothing.','Snooping is what keeps video off everyone else’s port.','Unjoined ports stay quiet with snooping.',['fail']),
  M('handover','Accept and hand over','Groups, RP and receivers are documented.','The AV team needs to know how to add a screen.','Document how to add a receiver.',['hand'])]},
 {id:'ai-pod',title:'AI pod fabric',level:'expert',scenario:'ai-pod',minutes:120,summary:'A back-end fabric separate from the front end, lossless Ethernet (PFC + ECN), ECMP for all-reduce, busbar power and liquid cooling.',milestones:[
  M('site','Racks, busbar power and cooling','Racks are placed with busbar power and cooling for the GPU density.','A GPU rack draws more than a whole row of servers used to.','Power and cooling are the first constraint of an AI pod.',['site']),
  M('boot','Bring the fabric up','Every fabric switch has its identity and release.','Same baseline everywhere.','Baseline first.',['boot']),
  M('fabric','Back-end fabric','Every rack switch reaches the others over all fabric switches.','All-reduce runs at the speed of the slowest path.','Non-blocking fabrics keep every GPU equally fast.',['l2','l3','svc','end'],[{id:'gpu',kind:'reach',from:'node101.p001',to:'10.10.2.11',label:'Rack 1 GPU host reaches rack 2'}]),
  M('prove','Prove it','Every verify check passes.','A single bad link slows the whole job.','Verify every link, not a sample.',['prove']),
  M('fail','Lose a fabric switch','Traffic continues over the remaining fabric switches.','ECMP turns a failure into reduced bandwidth.','Design for graceful degradation.',['fail']),
  M('handover','Accept and hand over','Acceptance and documentation complete.','Operations will run it 24/7.','Hand over with monitoring in place.',['hand'])]},
 {id:'capstone',title:'Capstone: Enterprise HQ + data centre + WAN',level:'expert',scenario:'capstone',minutes:300,summary:'One company with every hard design at once: 802.1X at HQ, dual-ISP BGP traffic engineering, an MPLS L3VPN to two branches, an EVPN/VXLAN data centre with dual-homed servers, and multicast video from the data centre to HQ.',milestones:[
  M('site','Rack, power and cable the enterprise','HQ, the provider core, the branches and the data centre are racked, powered and cabled.','Five designs share one physical build — get it right once.','A big network is many small, correct physical builds.',['site']),
  M('boot','Stage and secure every device','Every device has its name, users, management and firmware.','A consistent baseline across 40+ devices makes every later step predictable.','Baseline everything before any design work.',['boot']),
  M('l2','Layer 2 everywhere','VLANs, trunks and bundles at HQ and in the data centre.','Gateways and fabrics need their layer 2 first.','Layer 2 is the foundation of every layer above.',['l2']),
  M('l3','Routing across all domains','BGP to both ISPs, the MPLS core, the fabric underlay and the enterprise IGP are up.','Each domain routes on its own before they are joined.','Build each routing domain, then join them at the edges.',['l3']),
  M('svc','Services','AAA, DHCP and multicast routing are on.','The endpoints rely on them next.','Services ride on working routing.',['svc']),
  M('end','Endpoints across the enterprise','HQ users authorize and reach the internet; branches reach the data centre; HQ gets the video.','This is the company’s view of the network.','Prove the user journeys end to end, domain by domain.',['end']),
  M('prove','Prove, save and break it','Verification passes, configs are saved and failures are survived.','One failure can echo through several domains.','Fix the root cause first — the lowest broken layer.',['prove'])]},
];
export const mission=(id:string)=>MISSIONS.find(m=>m.id===id);

// ------------------------------------------------------------------------------------------------ runtime
type Track={howto:HowTo;board:Board;progress:GuideProgress;/** final device names (the start board has factory hostnames) */names:Record<string,string>};
export type Guidance='guided'|'hints'|'solo';
export type MissionRun={mission:string;tracks:Partial<Record<ScenarioId,Track>>;current:number;startedAt:number;learned:string[];/** how much help the learner wants (switchable any time) */guidance?:Guidance;/** per step: how much a Hints learner has revealed (1 concept, 2 command) */revealed?:Record<string,1|2>;/** the milestones this run follows (planner missionPlan when available) */defs:MilestoneDef[];vendor?:string};
const scenOf=(m:Mission,md:MilestoneDef)=>md.scenario??m.scenario;
/** Start a mission: one how-to (and board) per scenario it uses, on its unconfigured start board. */
export function startMission(id:string,now=Date.now(),o:{vendor?:string;guidance?:Guidance}={}):MissionRun{
 const m=mission(id);if(!m)throw new Error(`Unknown mission ${id}`);const tracks:MissionRun['tracks']={};
 const v=o.vendor&&o.vendor!=='cisco'?o.vendor as HowToVendor:undefined;
 const defs=missionDefs(m,v);
 for(const md of defs){const sc=md.scenario??m.scenario;if(tracks[sc])continue;const h=buildHowTo(sc,'simple',v?{vendor:v}:{});const b=h.start!();let names:Record<string,string>={};try{names=Object.fromEntries(planScenario(sc,requestFor(v) as never).board.devices.map(d=>[d.id,d.name]));}catch{names={};}for(const d of b.devices){const pn=names[d.id];if(pn&&pn!==d.name)(d as Device&{plannedName?:string}).plannedName=pn;}tracks[sc]={howto:h,board:b,progress:initProgress(h,b),names};}
 return {mission:id,tracks,current:0,startedAt:now,learned:[],defs,...(v?{vendor:v}:{}),...(o.guidance?{guidance:o.guidance}:{})};
}
const DEFS=new Map<string,MilestoneDef[]>();
/** The milestones a mission follows — one source for the guide and the palette: the planner's plan (or the authored list),
    with physical prep and bring-up grouped into one opening milestone and no lesson repeated. */
export function missionDefs(m:Mission,v?:HowToVendor):MilestoneDef[]{
 const key=`${m.id}:${v??''}`;const hit=DEFS.get(key);if(hit)return hit;
 if(m.byRole){const out=roleDefs(m,v);DEFS.set(key,out);return out;}
 const raw=planDefs(m,v)??m.milestones;const isPrep=(d:MilestoneDef)=>d.groups.every(g=>g==='site'||g==='boot');
 const lead:MilestoneDef[]=[];let k=0;while(k<raw.length&&isPrep(raw[k])&&!raw[k].scenario?.startsWith('x')&&(!lead.length||(raw[k].scenario??m.scenario)===(lead[0].scenario??m.scenario))){lead.push(raw[k]);k++;}
 const prep:MilestoneDef[]=lead.length?[{id:`${m.id}:prep`,title:'Get the devices ready',goal:'Every device is racked, cabled, powered, labelled and has its name, users and management.',why:'The interesting part of this mission needs devices that are mounted, reachable and named — do this part quickly.',
  learned:'Preparation — racking, cabling, labels, a console baseline — comes before any design work.',groups:[...new Set(lead.flatMap(d=>d.groups))],prep:true,
  ...(lead.some(d=>d.stepIds)?{stepIds:lead.flatMap(d=>d.stepIds??[])}:{}),...(lead.some(d=>d.engine)?{engine:lead.flatMap(d=>d.engine??[])}:{}),...(lead.some(d=>d.checks)?{checks:lead.flatMap(d=>d.checks??[])}:{}),...(lead[0].scenario?{scenario:lead[0].scenario}:{}),focus:lead.flatMap(d=>d.focus??[]).slice(0,3)}]:[];
 const seen=new Set<string>();const out=[...prep,...raw.slice(k)].map(d=>{if(!seen.has(d.learned)){seen.add(d.learned);return d;}const alt=`${d.title}: ${d.why.split(/(?<=[.!?])\s/)[0]}`;seen.add(alt);return {...d,learned:alt};});
 DEFS.set(key,out);return out;
}
/** "Build a complete network": chapters by device role, each a slice of the scenario's how-to steps (in the how-to's own
    order inside a chapter), with live engine checkpoints derived from the board: links up, neighbours reachable, servers at
    their gateway, and one end-to-end path. */
const ROLE_CH:{id:string;title:string;goal:string;why:string;learned:string;kinds?:string[];phases:string[]}[]=[
 {id:'plan',title:'Plan & cabling',goal:'Every device is racked, powered from both feeds, cabled to the plan and labelled.',why:'Configuration cannot fix a cable in the wrong port — the plan and the physical build come first.',learned:'A network starts on paper and in the rack: addressing plan, cabling plan, labels, power.',phases:['survey','receiving','rack','power','cable','label','inspect','certify','firmware']},
 {id:'switches',title:'Switches',goal:'VLANs, access/voice and trunk ports, spanning-tree root and edge protection, the gateways (SVIs) with DHCP relay to the central server, management and SSH — saved.',why:'Every host plugs into a switch: if layer 2 is wrong nothing above it works. The gateways relay DHCP instead of serving it: one central DHCP server (with every scope in one place) beats a separate pool on every switch, and the relay tells the server which VLAN each request came from.',learned:'Switch first: VLANs and trunks, a chosen spanning-tree root, edge ports protected, gateways that relay DHCP to one central server, management secured, config saved.',kinds:['switch'],phases:['console','base','l2','l3','services','save']},
 {id:'router',title:'Router',goal:'Interfaces and addressing, routing toward the ISP and the other site, NAT, DHCP/relay, ACLs, time and logging — saved.',why:'The router joins your networks to each other and to the outside world.',learned:'The router owns the edge: addressing, a default route, routing to the other site, NAT and the services everyone relies on.',kinds:['router'],phases:['console','base','l2','l3','services','save']},
 {id:'firewall',title:'Firewall',goal:'Interfaces in zones, security policies inside→outside (and DMZ), NAT, objects and logging.',why:'The firewall decides which traffic may cross between zones — by default nothing does.',learned:'A firewall is zones plus policies: name the networks, allow only what is needed, log it.',kinds:['firewall'],phases:['console','base','l2','l3','services','save']},
 {id:'servers',title:'Servers & hosts (network side)',goal:'Every server has its address, gateway and DNS; the inside server answers DHCP and DNS for every VLAN; the published service is reachable and host firewalls allow only what is needed.',why:'The network exists for the servers and users. Servers get static addresses (they are what everyone else points at); clients get theirs from the central DHCP server through the switches’ relay.',learned:'A host needs four things right: address, mask, gateway, DNS. Servers are static; clients lease through the relay from one central DHCP/DNS server.',kinds:['server','workstation','phone','ap'],phases:['endpoints']},
 {id:'verify',title:'Verify end to end & failure drills',goal:'The end-to-end checks pass, configs are saved, and the design survives failures.',why:'Verification proves the design; drills prove the redundancy.',learned:'Prove it end to end, save everything, then fail things on purpose and watch the network recover.',phases:['verify','save','burnin','failover','acceptance','handover']},
];
function roleDefs(m:Mission,v?:HowToVendor):MilestoneDef[]{
 const h=buildHowTo(m.scenario,'simple',v?{vendor:v}:{});const target=planScenario(m.scenario,requestFor(v) as never).board;const b0=h.start!();
 const devOf=(s:GuideStep)=>{const t=targetOf(s,b0);const id=s.do.cli?.device??(t&&'deviceId' in t?(t as {deviceId?:string}).deviceId:undefined);return id?target.devices.find(d=>d.id===id):undefined;};
 // a routed switch with no VLANs (Arista/Juniper edge in the variants) plays the router's role
 const roleOf=(d?:Device)=>!d?'':d.kind==='switch'&&!Object.keys(d.net?.vlans??{}).length&&Object.values(d.net?.ifaces??{}).some(i=>i.routed)?'router':d.kind;
 const taken=new Set<string>();const ids:Record<string,string[]>={};
 for(const ch of ROLE_CH)if(ch.kinds){ids[ch.id]=h.steps.filter(s=>!s.realGear&&!s.extra&&ch.phases.includes(s.phase)&&ch.kinds!.includes(roleOf(devOf(s)))).map(s=>s.id);ids[ch.id].forEach(x=>taken.add(x));}
 ids.plan=h.steps.filter(s=>!taken.has(s.id)&&ROLE_CH[0].phases.includes(s.phase)).map(s=>s.id);ids.plan.forEach(x=>taken.add(x));
 ids.verify=h.steps.filter(s=>!taken.has(s.id)&&!s.realGear&&!s.extra).map(s=>s.id);
 // live checkpoints from the planned board (device ids; engine milestoneStatus)
 const net=(d:Device)=>['router','switch','firewall'].includes(d.kind);const prov=(d:Device)=>/^(ISP|INET|INTERNET)\b|internet/i.test(d.name);
 const links=(kinds:string[])=>target.cables.flatMap(c=>{const a=target.devices.find(d=>d.id===c.a.device),z=target.devices.find(d=>d.id===c.b.device);if(!a||!z||!net(a)&&!net(z))return [];if(![roleOf(a),roleOf(z)].some(k=>kinds.includes(k)))return [];if(['patch','power'].includes(a.kind)||['patch','power'].includes(z.kind))return [];return [{id:`link-${c.id}`,kind:'linkUp' as const,a:{device:a.id},b:{device:z.id}}];});
 const reachTo=(from:Device,kinds:string[])=>target.cables.flatMap(c=>{const o=c.a.device===from.id?c.b.device:c.b.device===from.id?c.a.device:undefined;const d=o?target.devices.find(x=>x.id===o):undefined;return d&&kinds.includes(d.kind)&&!prov(d)?[{id:`reach-${from.id}-${d.id}`,kind:'reach' as const,from:from.id,to:d.id}]:[];});
 const hosts=target.devices.filter(d=>d.kind==='server'&&(d.net?.host as {ip?:string;gateway?:string}|undefined)?.gateway);
 const eng:Record<string,EngineCheck[]>={
  switches:links(['switch']).filter(c=>{const a=target.devices.find(d=>d.id===c.a.device)!,z=target.devices.find(d=>d.id===c.b.device)!;return roleOf(a)==='switch'||roleOf(z)==='switch';}),
  router:links(['router']).filter(c=>!prov(target.devices.find(d=>d.id===c.a.device)!)||true),
  firewall:target.devices.filter(d=>d.kind==='firewall').flatMap(f=>reachTo(f,['router','switch'])),
  servers:hosts.map(hst=>({id:`gw-${hst.id}`,kind:'reach' as const,from:hst.id,to:String((hst.net!.host as {gateway:string}).gateway)})),
  verify:hosts.length>1?[{id:'e2e',kind:'reach' as const,from:hosts[0].id,to:hosts[hosts.length-1].id}]:[]};
 // the planner's own checkpoints for this scenario (missionPlan), each moved to the chapter of the device it is about
 let plan:PlanMilestone[]=[];try{if((MISSION_SCENARIOS as string[]).includes(m.scenario))plan=missionPlan(m.scenario,(v?{vendor:v}:{}) as never);}catch{plan=[];}
 if(plan.length){const add=(k:string,c:EngineCheck)=>{(eng[k]??=[]);if(!eng[k].some(x=>x.id===c.id))eng[k].push(c);};eng.servers=[];/* the planner knows which flows the design allows (a DMZ may not start connections inward): its end-to-end checks replace the generic host-to-host one */eng.verify=[];
  const devRole=(id?:string)=>roleOf(target.devices.find(d=>d.id===id));
  for(const p of plan){const stage=p.id.split(':').pop()!;for(const c of p.checkpoint as EngineCheck[]){const x=c as EngineCheck&{device?:string;from?:string;host?:string};
   if(stage==='physical'){add('plan',c);continue;}
   const who=devRole(x.device??x.from??x.host);
   if(c.kind==='reach'&&(who==='server'||devRole((x as {to?:string}).to)==='server'))add('servers',c);else if(c.kind==='reach'||c.kind==='authorized'||c.kind==='mcastReceives')add('verify',c);
   else add(who==='switch'?'switches':who==='router'?'router':who==='firewall'?'firewall':'verify',c);}}}
 const out:MilestoneDef[]=[];
 for(const ch of ROLE_CH){const st=ids[ch.id]??[];const e=eng[ch.id]??[];if(!st.length&&!e.length)continue;
  out.push({id:`${m.id}:${ch.id}`,title:ch.title,goal:ch.goal,why:ch.why,learned:ch.learned,groups:ch.id==='plan'?['site']:ch.id==='verify'?['prove','fail']:ch.id==='servers'?['end']:['l3'],stepIds:st,...(e.length?{engine:e}:{}),
   focus:[...new Set(st.map(id=>{const s=h.steps.find(x=>x.id===id);return s?devOf(s)?.id:undefined;}).filter((x):x is string=>!!x))].slice(0,4),scenario:m.scenario,...(ch.id==='plan'?{prep:true}:{})});}
 return out;
}
const STAGE_GROUP:Record<string,Group>={physical:'site',staging:'boot',base:'boot',l2:'l2',l3:'l3',services:'svc',endpoints:'end',prove:'prove'};
const STAGE_LEARNED:Record<string,string>={physical:'Everything starts with mounting, power from both feeds and cabling to the plan.',staging:'First contact is the console: firmware and staging before configuration.',base:'Every device gets a name, users and management before anything else.',
 l2:'Layer 2 (VLANs, trunks, bundles) has to be right before any gateway can work.',l3:'Routing is where the network starts to forward between subnets.',services:'Services (DHCP, AAA, multicast …) sit on top of working routing.',endpoints:'The users’ view starts when endpoints get addresses and reach what they need.',prove:'Verify, save, then break things on purpose — that is how a design is proven.'};
/** The planner's ordered milestones (missionPlan) with this mission's words where they fit, plus the how-to's failure drills. */
function planDefs(m:Mission,vendor?:HowToVendor):MilestoneDef[]|undefined{
 if(!(MISSION_SCENARIOS as string[]).includes(m.scenario))return;let plan:PlanMilestone[];try{plan=missionPlan(m.scenario,vendor?{vendor}:{});}catch{return;}if(!plan.length)return;
 const usedMine=new Set<string>();const defs=plan.map(p=>{const stage=p.id.split(':').pop()!;const g=STAGE_GROUP[stage]??'prove';const cand=m.milestones.find(x=>!x.scenario&&x.groups[0]===g&&!usedMine.has(x.id));const mine=cand;if(mine)usedMine.add(mine.id);
  return {id:p.id,title:p.title,goal:mine?.goal??`${p.title}.`,why:p.why,learned:mine?.learned??STAGE_LEARNED[stage]??p.why,groups:[g],stepIds:p.steps,engine:p.checkpoint,focus:p.devices.slice(0,3),scenario:m.scenario} as MilestoneDef;});
 const drills=m.milestones.find(x=>x.groups.includes('fail'));let hasDrills=false;try{hasDrills=buildHowTo(m.scenario,'simple',vendor?{vendor}:{}).steps.some(x=>x.id.startsWith('drill:'));}catch{hasDrills=false;}
 if(hasDrills)defs.push({id:`${m.scenario}:drills`,title:drills?.title??'Fail things on purpose',goal:drills?.goal??'Every failure drill passes.',why:drills?.why??'Redundancy you have not failed is a guess.',learned:drills?.learned??'Drills turn a diagram into a guarantee.',groups:['fail'],scenario:m.scenario,stepIds:[]});
 return defs;
}
const required=(s:GuideStep)=>!s.extra&&!s.expertOnly;
/** The how-to steps a milestone covers (in order). */
export function milestoneSteps(run:MissionRun,mi:number):GuideStep[]{const m=mission(run.mission)!,md=run.defs[mi];const t=run.tracks[scenOf(m,md)]!;
 if(md.stepIds&&md.stepIds.length){const ids=new Set(md.stepIds);return t.howto.steps.filter(s=>ids.has(s.id)&&required(s));}
 if(md.stepIds)/* the drills milestone of a planned mission: the how-to's own drill steps */return t.howto.steps.filter(s=>s.id.startsWith('drill:')&&required(s));
 const ph=new Set(md.groups.flatMap(g=>GROUP_PHASES[g]));return t.howto.steps.filter(s=>ph.has(s.phase)&&required(s));}
const named=(b:Board,n:string)=>b.devices.find(d=>d.name===n)??b.devices.find(d=>d.id===n);
/** Engine-verified checkpoint checks: the engine's milestoneStatus (src/net/mission.ts) for reach / authorized / multicast,
    a path check for BGP exits; the local evaluation below is the fallback if the engine call fails. */
export function runChecks(b:Board,checks:Check[]):CheckResult[]{
 return checks.map(c=>{const viaEngine=engineCheck(b,c);if(viaEngine)return viaEngine;return localCheck(b,c);});
}
function engineCheck(b:Board,c:Check):CheckResult|undefined{
 const id=(n:string)=>named(b,n)?.id;let ec:EngineCheck[]=[];
 switch(c.kind){case 'reach':{const f=id(c.from);if(f)ec=[{id:c.id,kind:'reach',from:f,to:c.to}];break;}case 'internet':{const f=id(c.from);if(f)ec=[{id:c.id,kind:'reach',from:f,to:'8.8.8.8'}];break;}
  case 'authorized':{const h=id(c.host);if(h)ec=[{id:c.id,kind:'authorized',host:h}];break;}case 'bgpBest':{const d=id(c.device),v=id(c.via);if(d&&v)ec=[{id:c.id,kind:'bgpBest',device:d,prefix:c.prefix,via:v}];break;}case 'mcastReceives':{const src=id(c.source);ec=c.hosts.map((h,i)=>({id:`${c.id}:${i}`,kind:'mcastReceives' as const,host:id(h)??h,group:c.group,...(src?{source:src}:{})}));break;}default:return;}
 if(!ec.length)return;try{const r=milestoneStatus(b,ec);const ok=r.every(x=>x.ok);return {id:c.id,label:c.label,ok,detail:r.map(x=>x.detail).filter(Boolean).join(' · ')||(ok?'OK':'not yet')};}catch{return;}
}
function localCheck(b:Board,c:Check):CheckResult{
 {try{switch(c.kind){
  case 'reach':{const f=named(b,c.from);const ok=!!f&&reach(b,f.id,c.to);return {id:c.id,label:c.label,ok,detail:ok?`${c.from} reaches ${c.to}`:`${c.from} cannot reach ${c.to}`};}
  case 'internet':{const f=named(b,c.from);const ok=!!f&&reach(b,f.id,'8.8.8.8');return {id:c.id,label:c.label,ok,detail:ok?`${c.from} reaches the internet`:`${c.from} cannot reach 8.8.8.8`};}
  case 'authorized':{const sw=named(b,c.switch),h=named(b,c.host);const s=sw?(createNetRuntime().authSessions?.(b,sw.id)??[]):[];const cab=b.cables.find(x=>(x.a.device===h?.id&&x.b.device===sw?.id)||(x.b.device===h?.id&&x.a.device===sw?.id));const port=cab?(cab.a.device===sw?.id?cab.a.port:cab.b.port):undefined;
   const ses=s.find(x=>x.port===port);const ok=ses?.status==='authorized';return {id:c.id,label:c.label,ok,detail:ses?`${c.host}: ${ses.method} ${ses.status}${ses.vlan?` (VLAN ${ses.vlan})`:''}`:`${c.host}: no session yet`};}
  case 'mcastReceives':{const src=named(b,c.source);const r=src?createNetRuntime().mcastSend?.(b,src.id,c.group,{count:1}):undefined;const ids=c.hosts.map(h=>named(b,h)?.id);const miss=c.hosts.filter((h,i)=>!r?.receivers.includes(ids[i]??''));return {id:c.id,label:c.label,ok:!miss.length,detail:miss.length?`${miss.join(', ')} receive nothing`:`${c.hosts.join(' and ')} receive ${c.group}`};}
  case 'bgpBest':return {id:c.id,label:c.label,ok:false,detail:'BGP table not available'};
  case 'bgpExit':{const f=named(b,c.from);const p=f?pathOf(b,f.id,c.to):[];const ok=p.includes(c.via);return {id:c.id,label:c.label,ok,detail:`${c.from} → ${c.to}: ${p.join(' → ')||'no path'}`};}
 }}catch(e){return {id:c.id,label:c.label,ok:false,detail:(e as Error).message};}}
}
export type MilestoneState={index:number;id:string;title:string;goal:string;why:string;done:boolean;steps:{done:number;total:number};next?:GuideStep;checks:CheckResult[];focus:string[]};
/** Where a milestone stands: steps done (live from the board), the smallest next step, and the checkpoint. On-demand checks
    (verify/drill steps) run here — the checkpoint is the place they are meant to be run. */
export function milestoneState(run:MissionRun,mi:number,o:{tick?:boolean}={}):MilestoneState{
 const m=mission(run.mission)!,md=run.defs[mi];const t=run.tracks[scenOf(m,md)]!;const steps=milestoneSteps(run,mi);
 if(o.tick!==false){t.progress=tickProgress(t.howto,t.progress,t.board);
  // live: a step without its own check counts as done when the board already holds what it would configure (typed by hand,
  // pasted, or done by "Type it") — re-applying it changes nothing. In order, so a later step never ticks before an earlier one.
  for(const s of steps){if(t.progress.done.has(s.id))continue;if(s.check||s.onDemand||!s.apply)break;if(!appliedAlready(s,t.board))break;t.progress={...t.progress,done:new Set([...t.progress.done,s.id])};}}
 const plainLeft=steps.some(s=>!s.onDemand&&!t.progress.done.has(s.id));
 const isDone=(s:GuideStep)=>t.progress.done.has(s.id)||(!plainLeft&&!!s.onDemand&&!!s.check&&(()=>{try{return s.check!(t.board).ok;}catch{return false;}})());
 const done=steps.filter(isDone);const next=steps.find(s=>!isDone(s));const checks=next?[]:[...runChecks(t.board,md.checks??[]),...runEngine(t.board,md.engine??[],t.names)];
 return {index:mi,id:md.id,title:md.title,goal:md.goal,why:md.why,done:!next&&checks.every(c=>c.ok),steps:{done:done.length,total:steps.length},...(next?{next}:{}),checks,focus:md.focus??[]};
}
const APPLIED=new WeakMap<Board,Map<string,boolean>>();
const devSig=(d:Device)=>{const {x:_x,y:_y,...r}=d as Device&{x?:number;y?:number};return JSON.stringify(r);};
/** True when applying the step to this board would not change any device (its configuration is already there). */
export function appliedAlready(s:GuideStep,b:Board):boolean{
 let m=APPLIED.get(b);if(!m){m=new Map();APPLIED.set(b,m);}const c=m.get(s.id);if(c!==undefined)return c;
 let ok=false;try{const nb=s.apply!(b);const before=new Map(b.devices.map(d=>[d.id,devSig(d)]));ok=nb.devices.length===b.devices.length&&nb.devices.every(d=>before.get(d.id)===devSig(d))&&nb.cables.length===b.cables.length;}catch{ok=false;}
 m.set(s.id,ok);return ok;
}
export const boardOf=(run:MissionRun,mi=run.current)=>{const m=mission(run.mission)!;return run.tracks[scenOf(m,run.defs[Math.min(mi,run.defs.length-1)])]!.board;};
/** Engine checkpoints (device ids) from the planner, with readable labels. */
function runEngine(b:Board,checks:EngineCheck[],names:Record<string,string>={}):CheckResult[]{if(!checks.length)return [];let r:{id:string;ok:boolean;detail:string}[];try{r=milestoneStatus(b,checks);}catch(e){return checks.map(c=>({id:c.id,label:c.id,ok:false,detail:(e as Error).message}));}
 const nm=(x:string)=>names[x]??b.devices.find(d=>d.id===x)?.name??x;const label=(c:EngineCheck)=>{switch(c.kind){case 'linkUp':return `${nm(c.a.device)} ↔ ${nm(c.b.device)} link up`;case 'neighborUp':return `${nm(c.device)} ${c.proto.toUpperCase()} neighbor${c.peer?` ${nm(c.peer)}`:''} up`;case 'reach':return `${nm(c.from)} reaches ${nm(c.to)}`;case 'routePresent':return `${nm(c.device)} has ${c.prefix}`;case 'labelPath':return `Label path ${nm(c.from)} → ${nm(c.to)}`;case 'authorized':return `${nm(c.host)} authorized`;case 'mcastReceives':return `${nm(c.host)} receives ${c.group}`;case 'bgpBest':return `${nm(c.device)} best path to ${c.prefix} via ${nm(c.via)}`;}};
 return checks.map(c=>{const x=r.find(y=>y.id===c.id);return {id:c.id,label:label(c),ok:!!x?.ok,detail:x?.detail??'not evaluated'};});}
/** "Do this step": the app does the smallest next step of the current milestone (assisted), or advances when it is complete. */
export function doThisStep(run:MissionRun):{run:MissionRun;did?:string;advanced?:boolean;learned?:string}{
 const m=mission(run.mission)!;const st=milestoneState(run,run.current,{tick:false});
 if(st.done){const md=run.defs[run.current];const nr={...run,learned:[...run.learned,md.learned],current:Math.min(run.current+1,run.defs.length)};return {run:nr,advanced:true,learned:md.learned};}
 const t=run.tracks[scenOf(m,run.defs[run.current])]!;const s=st.next;if(!s)return {run};
 // a step an earlier step already satisfied is the app's work too: tick it (cheap — one check) and move on
 if(!s.onDemand&&s.check&&(()=>{try{return s.check!(t.board).ok;}catch{return false;}})()){t.progress={...t.progress,done:new Set([...t.progress.done,s.id]),assisted:new Set([...t.progress.assisted,s.id])};return doThisStep({...run});}
 if(s.apply){t.board=s.apply(t.board);t.progress={...t.progress,done:new Set([...t.progress.done,s.id]),assisted:new Set([...t.progress.assisted,s.id])};}
 else if(s.onDemand&&s.check){/* a verify/drill step: the checkpoint runs it; nothing to apply */const ok=(()=>{try{return s.check!(t.board).ok;}catch{return false;}})();if(ok)t.progress=markStep(t.progress,s.id);else return {run:{...run}};}
 else t.progress=markStep(t.progress,s.id);
 return {run:{...run},did:s.title};
}
export const missionDone=(run:MissionRun)=>run.current>=run.defs.length;
/** The CLI lines of a step as a learner types them by hand from a fresh console ("Type it" hands the step's own lines to the
    console runner, which enters enable mode itself): `enable` (and the lab enable secret at the Password:
    prompt) first on platforms that start in user mode, then the step's own lines. `shown` masks nothing — it is the lab's
    secret — but marks the password line so the UI can render it as a prompt answer. */
export function cliFor(run:MissionRun,s:GuideStep):{device:string;deviceName:string;lines:string[];shown:{text:string;kind:'cmd'|'password'}[]}|undefined{
 if(!s.do.cli)return;const b=boardOf(run);const d=b.devices.find(x=>x.id===s.do.cli!.device);if(!d)return;const lines=s.do.cli.lines;
 let fl='';try{fl=flavorOf(d);}catch{fl='';}const userMode=['ios','nxos','eos','aruba'].includes(fl);const needsPriv=userMode&&lines.some(l=>/^(conf|configure|show run|write|copy|reload)/i.test(l.trim()))&&!/^(en|enable)$/i.test(lines[0]?.trim()??'');
 const sec=needsPriv?labEnableSecret(d):undefined;const pre=needsPriv?['enable',...(sec?[sec]:[])]:[];
 const t=run.tracks[mission(run.mission)!.scenario]??Object.values(run.tracks)[0];
 return {device:d.id,deviceName:t?.names[d.id]??d.name,lines:[...pre,...lines],shown:[...(needsPriv?[{text:'enable',kind:'cmd' as const},...(sec?[{text:sec,kind:'password' as const}]:[])]:[]),...lines.map(text=>({text,kind:'cmd' as const}))]};
}
/** Prepare everything in the opening prep milestone at once (the app's work), stopping at the first real milestone. */
export function prepareAll(run:MissionRun):MissionRun{let r=run;let n=0;while(!missionDone(r)&&r.defs[r.current]?.prep&&n<2000){const x=doThisStep(r);if(!x.did&&!x.advanced)break;r=x.run;n++;}return r;}
/** Show me: the step's target; Explain: the step's why at the learner's level. */
export function showMe(run:MissionRun,s:GuideStep):GuideTarget|undefined{return targetOf(s,boardOf(run));}
export function explain(run:MissionRun,s:GuideStep,level:LearnerLevel='beginner'):{why:string;chips:{title:string;why:string}[]}{return {why:s.why,chips:stepWhy(s,level,2,boardOf(run)).map(w=>({title:w.title,why:w.why}))};}

// ------------------------------------------------------------------------------------------------ adaptive mentoring
export type Stuck={lastProgressAt:number;cliErrors:number[];failing?:{key:string;count:number};help:0|1|2|3|4;lastStepsDone:number};
export const STUCK={noProgressMs:4*60_000,cliErrors:3,cliWindowMs:2*60_000,sameFail:2};
export const newStuck=(now=Date.now(),stepsDone=0):Stuck=>({lastProgressAt:now,cliErrors:[],help:0,lastStepsDone:stepsDone});
/** Record what happened; progress resets the help ladder. */
export function noteProgress(s:Stuck,stepsDone:number,now=Date.now()):Stuck{return stepsDone>s.lastStepsDone?{lastProgressAt:now,cliErrors:[],help:0,lastStepsDone:stepsDone}:s;}
export const noteCliError=(s:Stuck,now=Date.now()):Stuck=>({...s,cliErrors:[...s.cliErrors.filter(t=>now-t<=STUCK.cliWindowMs),now]});
export const noteCheckFail=(s:Stuck,key:string):Stuck=>({...s,failing:s.failing?.key===key?{key,count:s.failing.count+1}:{key,count:1}});
export type StuckReason='no-progress'|'cli-errors'|'same-check';
/** Hints learners get longer before help appears; Solo learners only on request. */
export const STUCK_BY:Record<Guidance,typeof STUCK>={guided:STUCK,hints:{noProgressMs:8*60_000,cliErrors:4,cliWindowMs:3*60_000,sameFail:3},solo:{noProgressMs:Infinity,cliErrors:Infinity,cliWindowMs:3*60_000,sameFail:Infinity}};
/** Is the learner stuck? (and why) */
export function stuckReason(s:Stuck,now=Date.now(),g:Guidance='guided'):StuckReason|undefined{const T=STUCK_BY[g];
 if(s.cliErrors.filter(t=>now-t<=T.cliWindowMs).length>=T.cliErrors)return 'cli-errors';
 if((s.failing?.count??0)>=T.sameFail)return 'same-check';
 if(now-s.lastProgressAt>=T.noProgressMs)return 'no-progress';
}
export type Help={level:'nudge'|'hint'|'show'|'do';text:string;step?:string;target?:GuideTarget};
/** One suggestion, escalating each time it is asked for while stuck: nudge → hint → show me → do it. */
export function nextHelp(run:MissionRun,s:Stuck,now=Date.now()):{help?:Help;stuck:Stuck}{
 const why=stuckReason(s,now);if(!why&&s.help===0)return {stuck:s};
 const st=milestoneState(run,run.current);const step=st.next;const lvl=Math.min(4,s.help+1) as 1|2|3|4;const ns={...s,help:lvl};
 if(!step)return {help:{level:'nudge',text:st.checks.find(c=>!c.ok)?`The steps are done, but the checkpoint says: ${st.checks.find(c=>!c.ok)!.detail}. What would cause that?`:'This milestone is complete — continue to the next one.'},stuck:ns};
 const reason=why==='cli-errors'?'A few commands were refused. ':why==='same-check'?'That check keeps failing. ':'';
 const firstDo=step.do.cli?.lines.find(l=>!/^(enable|configure terminal|end|exit)$/.test(l.trim()))??step.do.ui?.[0]??step.do.physical?.[0];
 const tgt=targetOf(step,boardOf(run));
 const help:Help=lvl===1?{level:'nudge',text:`${reason}The goal right now: ${st.goal} Next is “${step.title}”.`,step:step.id}
  :lvl===2?{level:'hint',text:`${reason}${step.title}: ${firstDo??step.why}`,step:step.id}
  :lvl===3?{level:'show',text:`Here is where: ${step.title}.`,step:step.id,...(tgt?{target:tgt}:{})}
  :{level:'do',text:`Let the app do “${step.title}” — then read what changed.`,step:step.id};
 return {help,stuck:ns};
}

// ------------------------------------------------------------------------------------------------ root cause first
export type RootCause={key:string;title:string;layer:string;blocks:string[];why:{beginner:string;expert:string};fault:Fault};
const LAYER_ORDER=['power','physical','datalink','network','transport','service','policy'];
/** When several things fail: the one fix that unblocks the most (layer-first, then most expectations unblocked). Uses the
    engine's rootCauses() when given, else groups checkSetup() faults by cause. */
export function rootCauseFirst(b:Board,engine?:(b:Board)=>{id:string;title:string;layer:string;blocks:string[];why:{beginner:string;expert:string}}[]):RootCause[]{
 const eng=engine??((x:Board)=>rootCauses(x));if(eng){try{return eng(b).map(r=>({key:r.id,title:r.title,layer:r.layer,blocks:r.blocks,why:r.why,fault:r as unknown as Fault}));}catch{/* fall back */}}
 let ds:Diagnosis[]=[];try{ds=checkSetup(b,createNetRuntime());}catch{ds=[];}
 const by=new Map<string,RootCause>();
 for(const d of ds){if(d.ok)continue;const f=d.faults[0];if(!f)continue;const key=f.id;const r=by.get(key)??{key,title:f.title,layer:f.layer,blocks:[],why:f.why,fault:f};r.blocks.push(d.label);by.set(key,r);}
 return [...by.values()].sort((a,z)=>LAYER_ORDER.indexOf(a.layer)-LAYER_ORDER.indexOf(z.layer)||z.blocks.length-a.blocks.length);
}
/** Layer 1 first: cabled ports that are administratively down, and powered-off network devices with live neighbours. These
    explain any routing symptom behind them, so they are named before anything the routing table says. */
export function physicalCauses(b:Board):{text:string;cause:RootCause}|undefined{
 const nd=(id:string)=>b.devices.find(d=>d.id===id);const net=new Set(['router','switch','firewall']);const shut:{dev:Device;port:string;peer?:Device}[]=[];
 for(const c of b.cables)for(const [me,other] of [[c.a,c.b],[c.b,c.a]] as const){const d=nd(me.device);if(d&&net.has(d.kind)&&d.disabled.includes(me.port)&&d.power!==false)shut.push({dev:d,port:me.port,...(nd(other.device)?{peer:nd(other.device)}:{})});}
 const off=b.devices.filter(d=>net.has(d.kind)&&d.power===false&&b.cables.some(c=>c.a.device===d.id||c.b.device===d.id));
 if(!shut.length&&!off.length)return;
 const ifn=(d:Device,p:string)=>{try{return portDisplayName(d,p,'cli');}catch{return p;}};
 const parts=[...shut.map(x=>`${x.dev.name} ${ifn(x.dev,x.port)}${x.peer?` (to ${x.peer.name})`:''} is shut down`),...off.map(d=>`${d.name} is powered off`)];
 const fix=[...shut.map(x=>`on ${x.dev.name}: interface ${ifn(x.dev,x.port)} → no shutdown`),...off.map(d=>`power ${d.name} on`)];
 const cause:RootCause={key:`phys:${parts.join('|')}`,title:parts.join('; '),layer:'physical',blocks:[],why:{beginner:'A port that is switched off (or a device without power) passes no traffic, so everything behind it looks broken too.',expert:'Admin-down links remove connected routes and BGP/OSPF sessions over them; the routing symptoms disappear once layer 1 is back.'},fault:{} as Fault};
 return {cause,text:`Fix this first: ${parts.join('; ')}. ${fix.length?`Bring ${shut.length+off.length>1?'them':'it'} back: ${fix.join('; ')}. `:''}Routing problems behind ${shut.length+off.length>1?'these':'this'} will clear on their own.`};
}
/** The one sentence to say: fix this first, it unblocks N things. */
export function unblockFirst(b:Board,level:LearnerLevel='beginner',engine?:Parameters<typeof rootCauseFirst>[1]):{text:string;cause?:RootCause}{
 const phys=physicalCauses(b);if(phys)return phys;
 const r=rootCauseFirst(b,engine);if(!r.length)return {text:'Everything the network is expected to do works.'};const c=r[0];
 const nm=(x:string)=>b.devices.find(d=>d.id===x)?.name??x;const human=(g:string)=>g.replace(/^reach:([^>]+)>(.+)$/,(_m,a:string,z:string)=>`${nm(a)} → ${nm(z)}`).replace(/^internet:(.+)$/,(_m,a:string)=>`${nm(a)} → internet`).replace(/^getDhcp:(.+)$/,(_m,a:string)=>`${nm(a)} gets DHCP`).replace(/^protocol:(.+)$/,(_m,a:string)=>`${a.toUpperCase()} health`);
 c.blocks=c.blocks.map(human);
 return {cause:c,text:`Fix this first: ${c.title}. It unblocks ${c.blocks.length} thing${c.blocks.length===1?'':'s'} (${c.blocks.slice(0,3).join('; ')}${c.blocks.length>3?' …':''}). ${level==='beginner'?c.why.beginner:c.why.expert}`};
}

// ------------------------------------------------------------------------------------------------ packet walk (engine explainPath)
export type WalkStep={n:number;layer:PathStep['layer'];badge:string;device:string;deviceName:string;text:string;ok:boolean;focus:{kind:'path';ids:string[]}};
export type Walk={ok:boolean;summary:string;steps:WalkStep[];failAt?:number;reason?:string};
const BADGE:Record<PathStep['layer'],{plain:string;tech:string}>={L1:{plain:'Cable',tech:'L1'},L2:{plain:'Switch',tech:'L2'},L3:{plain:'Route',tech:'L3'},L4:{plain:'Port',tech:'L4'},ARP:{plain:'Find the MAC',tech:'ARP'},NAT:{plain:'Translate',tech:'NAT'},MPLS:{plain:'Label',tech:'MPLS'},policy:{plain:'Security rule',tech:'Policy'},service:{plain:'Service',tech:'Service'}};
/** Beginners get the sentence without the table detail (AD, metric, MACs, TTL); experts get the engine's full line. */
const plainText=(t:string)=>t.replace(/\s*\((?:BGP|OSPF|static|EIGRP|RIP|directly connected|local)[^)]*\)/g,'').replace(/\s*\(cached afterwards[^)]*\)/g,'').replace(/;\s*TTL decremented/g,'').replace(/\bis at [0-9a-f.]{14}/g,'answers').replace(/\s{2,}/g,' ').trim();
const dropName=(t:string,name:string)=>t.startsWith(name)?t.slice(name.length).replace(/^[:\s]+/,'').replace(/^./,c=>c.toUpperCase()):t;
/** A calm, step-by-step packet walk from one device to another (or an IP): layer badges, the failing hop and its reason, and
    a focus target for every step. */
export function packetWalk(b:Board,from:string,to:string,level:LearnerLevel='beginner',o:{vrf?:string}={}):Walk{
 const f=named(b,from),t=named(b,to);let r:{ok:boolean;summary:string;steps:PathStep[]};
 try{r=explainPath(b,f?.id??from,t?.id??to,o.vrf?{vrf:o.vrf}:{});}catch(e){return {ok:false,summary:(e as Error).message,steps:[]};}
 const steps=r.steps.map(s=>({n:s.n,layer:s.layer,badge:level==='beginner'?BADGE[s.layer].plain:BADGE[s.layer].tech,device:s.device,deviceName:s.deviceName,text:dropName(level==='expert'?s.text:plainText(s.text),s.deviceName),ok:s.ok,focus:{kind:'path' as const,ids:[s.device,...(s.nextDevice?[s.nextDevice]:[])]}}));
 const bad=steps.find(s=>!s.ok);return {ok:r.ok,summary:r.summary,steps,...(bad?{failAt:bad.n,reason:bad.text}:{})};
}
/** "Why isn't it working?": the fix that unblocks the most, plus the packet walk for the first failing reachability check. */
export function whyNotWorking(run:MissionRun,level:LearnerLevel='beginner'):{text:string;walk?:Walk}{
 const md=run.defs[Math.min(run.current,run.defs.length-1)];const b=boardOf(run);const t=run.tracks[md.scenario??mission(run.mission)!.scenario];
 // the first failing reachability checkpoint: authored (device names) or the planner's (device ids)
 const cand:{label:string;from:string;to:string}[]=[...(md.checks??[]).flatMap(c=>c.kind==='reach'?[{label:c.label,from:c.from,to:c.to,id:c.id}]:c.kind==='internet'?[{label:c.label,from:c.from,to:'8.8.8.8',id:c.id}]:[]),
  ...(md.engine??[]).flatMap(c=>c.kind==='reach'?[{label:`${t?.names[c.from]??c.from} reaches ${t?.names[c.to]??c.to}`,from:c.from,to:c.to,id:c.id}]:[])];
 for(const c of md.checks??[])if(c.kind==='bgpExit')cand.push({label:c.label,from:c.from,to:c.to,id:c.id} as never);
 const failing=cand.find(c=>{const isExit=(md.checks??[]).some(x=>x.kind==='bgpExit'&&x.id===(c as {id?:string}).id);return isExit?!runChecks(b,(md.checks??[]).filter(x=>x.id===(c as {id?:string}).id))[0].ok:!runChecks(b,[{id:'x',kind:'reach',from:c.from,to:c.to,label:''}])[0].ok;});
 const u=unblockFirst(b,level);if(!failing)return {text:u.text};
 const walk=packetWalk(b,failing.from,failing.to,level);
 // a physical cause explains the routing symptom: lead with it and never suggest adding a route
 if(u.cause?.layer==='physical')return {text:`${u.text}\nThe checkpoint “${failing.label}” fails because of it — the packet walk shows traffic stopping at step ${walk.failAt??walk.steps.length}.`,walk};
 return {text:walk.failAt?`${failing.label}: the packet stops at step ${walk.failAt} — ${walk.reason} ${u.cause?`\n${u.text}`:''}`.trim():u.text,walk};
}

// ------------------------------------------------------------------------------------------------ design narration
export type TourLayer='physical'|'l2'|'l3'|'services'|'security'|'walk';
export type TourStop={layer:TourLayer;title:string;text:string;focus:{kind:'devices'|'path'|'building';ids:string[]};walk?:Walk};
const kindsOf=(b:Board)=>{const m=new Map<string,number>();for(const d of b.devices)if(!['patch','power'].includes(d.kind))m.set(d.kind,(m.get(d.kind)??0)+1);return m;};
/** "Walk me through this design": a calm tour, one stop per layer, each with the devices to frame. */
export function narrate(b:Board,level:LearnerLevel='beginner'):TourStop[]{
 const ks=kindsOf(b),net=(d:Device)=>(d.net??{}) as Record<string,unknown>;const ids=(f:(d:Device)=>boolean)=>b.devices.filter(f).map(d=>d.id);
 const fiber=b.cables.filter(c=>c.media==='fiber').length,copper=b.cables.length-fiber;const racks=b.racks.length;
 const stops:TourStop[]=[],stopsWalk:TourStop[]=[];const n=(k:string)=>ks.get(k)??0;
 stops.push({layer:'physical',title:'The physical build',focus:{kind:'devices',ids:ids(d=>!['patch','power'].includes(d.kind))},
  text:`${[n('router')&&`${n('router')} router${n('router')>1?'s':''}`,n('switch')&&`${n('switch')} switch${n('switch')>1?'es':''}`,n('firewall')&&`${n('firewall')} firewall${n('firewall')>1?'s':''}`,n('server')&&`${n('server')} server${n('server')>1?'s':''}`,(n('workstation')+n('phone')+n('ap'))&&`${n('workstation')+n('phone')+n('ap')} end devices`].filter(Boolean).join(', ')}${racks?` in ${racks} rack${racks>1?'s':''}`:''}, joined by ${copper} copper and ${fiber} fiber cable${fiber===1?'':'s'}.${level!=='beginner'?' Look for two uplinks per access switch and A/B power on the core — that is where redundancy starts.':''}`});
 const vlans=new Set<number>();let trunks=0,bundles=0;for(const d of b.devices){for(const p of Object.values(d.portProfiles??{})){if(p.mode==='trunk')trunks++;if(p.mode==='access'&&p.vlan)vlans.add(p.vlan);}for(const i of Object.values((net(d).ifaces??{}) as Record<string,{channelGroup?:unknown}>))if(i.channelGroup)bundles++;}
 if(vlans.size||trunks)stops.push({layer:'l2',title:'Switching',focus:{kind:'devices',ids:ids(d=>d.kind==='switch')},text:`${vlans.size} VLAN${vlans.size===1?'':'s'} keep groups of devices apart; ${trunks} trunk port${trunks===1?'':'s'} carry them between switches${bundles?`, and ${bundles} link${bundles===1?' is':'s are'} bundled with LACP`:''}.${level==='expert'?' Check that the spanning-tree root sits on the device that owns the gateway, so forwarding and first hop agree.':''}`});
 const ospf=ids(d=>!!net(d).ospf),bgp=ids(d=>!!net(d).bgp),stat=ids(d=>Array.isArray(net(d).routes)&&(net(d).routes as unknown[]).length>0),fhrp=ids(d=>Object.values((net(d).svis??{}) as Record<string,{standby?:object}>).some(s=>s.standby&&Object.keys(s.standby).length));
 stops.push({layer:'l3',title:'Routing',focus:{kind:'devices',ids:[...new Set([...ospf,...bgp,...fhrp])]},text:[ospf.length&&`${ospf.length} router${ospf.length>1?'s':''} share routes with OSPF`,bgp.length&&`${bgp.length} speak BGP`,stat.length&&`${stat.length} use static routes`,fhrp.length&&`${fhrp.length} share virtual gateways`].filter(Boolean).join('; ')+(level==='beginner'?'. Routers are how traffic finds its way between networks.':'.')});
 const dhcp=ids(d=>Array.isArray(net(d).dhcpPools)&&(net(d).dhcpPools as unknown[]).length>0),nat=ids(d=>Object.values((net(d).ifaces??{}) as Record<string,{nat?:unknown}>).some(i=>i.nat)),mc=ids(d=>!!net(d).pimRp),rad=ids(d=>!!((net(d).services as {radius?:unknown}|undefined)?.radius));
 const sv=[dhcp.length&&`DHCP on ${dhcp.length} device${dhcp.length>1?'s':''}`,nat.length&&`NAT at ${nat.length} edge${nat.length>1?'s':''}`,mc.length&&'multicast routing with a rendezvous point',rad.length&&'a RADIUS server'].filter(Boolean);
 if(sv.length)stops.push({layer:'services',title:'Services',focus:{kind:'devices',ids:[...new Set([...dhcp,...mc,...rad,...ids(d=>d.kind==='server'),...(dhcp.length||mc.length||rad.length?[]:nat)])]},text:`The network also provides ${sv.join(', ')}.`});
 const fw=ids(d=>d.kind==='firewall'),acl=ids(d=>!!net(d).acls&&Object.keys(net(d).acls as object).some(k=>k!==(net(d).vty as {acl?:string}|undefined)?.acl&&k!==(net(d) as {mgmtAcl?:string}).mgmtAcl&&k!=='PROTECT-MGMT')), /* management-plane lists (who may log in: MGMT-SSH on every switch; PROTECT-MGMT keeping users out of VLAN 99 on the gateways) are not the perimeter: they would frame the switches and gateways the other stops show */auth=ids(d=>Object.values((net(d).ifaces??{}) as Record<string,{auth?:unknown}>).some(i=>i.auth)),vrf=ids(d=>!!net(d).vrfs);
 const sc=[fw.length&&`${fw.length} firewall${fw.length>1?'s':''}`,acl.length&&`access lists on ${acl.length} device${acl.length>1?'s':''}`,auth.length&&'802.1X/MAB on access ports',vrf.length&&'VRFs separating tenants'].filter(Boolean);
 const hosts=b.devices.filter(d=>['workstation','server'].includes(d.kind));const src=hosts[0];
 if(src){const w=packetWalk(b,src.id,'8.8.8.8',level);const ww=w.ok||!hosts[1]?w:packetWalk(b,src.id,hosts[hosts.length-1].id,level);
  if(ww.steps.length)stopsWalk.push({layer:'walk',title:`Follow one packet from ${src.name}`,text:`${ww.summary}. ${level==='beginner'?'Each step is one decision a device makes: which cable, which switch port, which router.':'Each step is one lookup: ARP, MAC table, routing table, NAT, policy.'}`,focus:{kind:'path',ids:[...new Set(ww.steps.map(s=>s.device))]},walk:ww});}
 stops.push({layer:'security',title:'Security',focus:{kind:'devices',ids:[...new Set([...fw,...nat,...acl,...auth,...vrf,...ids(d=>!!net(d).aaa),...rad])]},text:sc.length?`Protection comes from ${sc.join(', ')}.`:'No firewalls, ACLs or port authentication yet — everything can reach everything.'});
 // structure-based fallbacks for a board that is not configured yet (mission boards start factory-fresh): each layer frames
 // the devices that will carry it, never the same set as another stop
 const netIds=ids(d=>['router','switch','firewall'].includes(d.kind));const isProvider=(d:Device)=>/^(ISP|INET|INTERNET)\b|internet/i.test(plannedNameOf(d)??d.name)||d.kind==='internet' as Device['kind'];
 const peerOf=(id:string)=>b.cables.flatMap(c=>c.a.device===id?[c.b.device]:c.b.device===id?[c.a.device]:[]).map(x=>b.devices.find(d=>d.id===x)).filter((x):x is Device=>!!x);
 const edge=ids(d=>['router','firewall'].includes(d.kind)&&!isProvider(d)&&peerOf(d.id).some(isProvider));
 const servers=ids(d=>d.kind==='server'||!!(net(d).services&&Object.keys(net(d).services as object).some(k=>['dhcp','dns','radius','http','ntp','syslog'].includes(k)&&(net(d).services as Record<string,{enabled?:boolean}|undefined>)[k]?.enabled!==false&&d.kind!=='switch'&&d.kind!=='router')));
 const access=ids(d=>d.kind==='switch'&&peerOf(d.id).some(p=>['workstation','phone','ap','server'].includes(p.kind)));
 const dist=ids(d=>d.kind==='switch'&&!access.includes(d.id)&&peerOf(d.id).some(p=>p.kind==='router'||(p.kind==='switch'&&access.includes(p.id))));
 const fallback:Record<TourLayer,string[]>={physical:netIds,l2:ids(d=>d.kind==='switch'),l3:[...ids(d=>(d.kind==='router'&&!isProvider(d))||(d.kind==='switch'&&!!net(d).ipRouting)),...dist],services:servers.length?servers:edge,
  security:ids(d=>d.kind==='firewall').length?ids(d=>d.kind==='firewall'):[...edge,...access.slice(0,0)].length?edge:access,walk:netIds};
 const own=(x:string[],layer:TourLayer)=>{const y=x.filter(id=>{const d=b.devices.find(v=>v.id===id);return !!d&&!isProvider(d);});return y.length?y:fallback[layer].length?fallback[layer]:x;};
 const all=[...stops,...stopsWalk].map(st=>{const f=st.focus.ids.length?st.focus.ids:fallback[st.layer].length?fallback[st.layer]:netIds;return {...st,focus:{kind:st.focus.ids.length?st.focus.kind:'devices' as const,ids:st.layer==='physical'||st.layer==='walk'?f:own(f,st.layer)}};});
 // never let a later stop repeat an earlier stop's exact framing (e.g. Security = every device): narrow it to its own role
 const key=(x:string[])=>[...x].sort().join(',');const seen=new Set<string>();
 return all.map(st=>{const k=key(st.focus.ids);if(!seen.has(k)||st.layer==='walk'){seen.add(k);return st;}
  const alt=(st.layer==='security'?edge.length?edge:access:st.layer==='services'?servers.length?servers:edge:st.layer==='l3'?ids(d=>d.kind==='router'):st.layer==='l2'?access:[]).filter(Boolean);
  const nk=key(alt);if(alt.length&&!seen.has(nk)){seen.add(nk);return {...st,focus:{kind:st.focus.kind,ids:alt}};}seen.add(k);return st;});
}

// ------------------------------------------------------------------------------------------------ reflection
/** Save a milestone's one-line lesson (and the learner's own words) to the journal; missions are not drilled. */
export function reflect(p:AcademyProgress,missionId:string,milestoneId:string,mine?:string,now=Date.now(),run?:MissionRun):AcademyProgress{
 const m=mission(missionId),md=(run?.defs??(m?missionDefs(m):[]))?.find(x=>x.id===milestoneId)??m?.milestones.find(x=>x.id===milestoneId);if(!md)return p;
 if(p.journal.some(e=>e.ticket===`mission:${missionId}`&&e.lesson===md.learned))return mine?.trim()?{...p,journal:p.journal.map(e=>e.ticket===`mission:${missionId}`&&e.lesson===md.learned?{...e,mine:mine.trim().slice(0,400)}:e)}:p;
 return {...p,journal:[...p.journal,{id:`mission:${missionId}:${milestoneId}:${now}`,ticket:`mission:${missionId}`,at:now,lesson:md.learned,...(mine?.trim()?{mine:mine.trim().slice(0,400)}:{}),causes:[],mistakes:[],box:4,due:now+365*86400000}]};
}

// ------------------------------------------------------------------------------------------------ catalog for UX (⌘K, start screen)
const SCALE_OF:Record<string,string>={'capstone':'enterprise','dc-evpn':'datacenter','dual-isp-campus':'campus','bgp-te':'branch','mpls-l3vpn':'branch','dot1x-nac':'campus','multicast-video':'campus','ai-pod':'ai-pod','campus':'campus'};
/** Missions for the palette ("Mission: …") and Learn ▸ "Guide me through a difficult setup…". */
/** Milestone count for one mission (and vendor): plans that mission's network on first use, then cached with its defs. */
export const missionCount=(id:string,vendor?:string)=>{const m=mission(id);if(!m)return 0;return missionDefs(m,vendor&&vendor!=='cisco'?vendor as HowToVendor:undefined).length;};
export type MissionCard={id:string;title:string;scale:string;difficulty:Mission['level'];summary:string;minutes:number;vendors:{id:string;label:string}[];planned:boolean;
 /** milestone count — lazy: reading it plans that mission's network once (cached); listing missions never does */readonly milestones:number};
let CARDS:MissionCard[]|undefined;
/** Missions for the palette ("Mission: …") and Learn ▸ "Guide me through a difficult setup…". Static: nothing is planned until
    a caller reads a card's `milestones`, which computes that one mission's count on demand and caches it. */
export const missions=():MissionCard[]=>CARDS??=MISSIONS.map(m=>{let n:number|undefined;
 return {id:m.id,title:m.title,scale:m.id==='capstone'?'enterprise':SCALE_OF[m.scenario]??'campus',difficulty:m.level,summary:m.summary,minutes:m.minutes,
  vendors:(HOWTO_VARIANTS[m.scenario]??[{vendor:'cisco' as HowToVendor,label:'Cisco'}]).map(v=>({id:v.vendor,label:v.label})),planned:(MISSION_SCENARIOS as string[]).includes(m.scenario),
  get milestones(){return n??=missionDefs(m).length;}};});
/** Replace the current track's board with the learner's (edits made in the workspace: CLI, drag, desktop). */
export function syncBoard(run:MissionRun,b:Board):MissionRun{const m=mission(run.mission)!;const md=run.defs[Math.min(run.current,run.defs.length-1)];const t=run.tracks[scenOf(m,md)];if(t&&t.board!==b)t.board=b;return {...run};}


// ================================================================================================ guidance levels + coaching
export const setGuidance=(run:MissionRun,g:Guidance):MissionRun=>({...run,guidance:g});
export type StepView={id:string;title:string;concept:string;device?:string;deviceName?:string;
 /** command lines with a reason each — Guided always; Hints only after the second hint; never in Solo */lines?:{text:string;why:string;kind:'cmd'|'password'}[];
 hintStage:0|1|2;canShow:boolean;canType:boolean;canDoIt:boolean};
/** What the step card shows at the learner's guidance level. */
export function stepView(run:MissionRun,s:GuideStep,level:LearnerLevel='beginner'):StepView|undefined{
 const g=run.guidance??'guided';if(g==='solo')return;const rv=run.revealed?.[s.id]??0;const cli=cliFor(run,s);
 const showLines=g==='guided'||rv>=2;const bw=cli?blockWhy(cli.shown.map(x=>x.kind==='password'?'':x.text),level):[];
 const lines=showLines?(cli?cli.shown.map((x,i)=>({text:x.text,kind:x.kind,why:x.kind==='password'?'The lab enable secret, typed at the Password: prompt.':!x.text.trim()?'Press Enter to confirm the prompt.':bw[i]||lineWhy(x.text,level)!})):[...(s.do.ui??[]),...(s.do.physical??[])].map(t=>({text:t,why:'',kind:'cmd' as const}))):undefined;
 return {id:s.id,title:s.title,concept:g==='guided'||rv>=1?s.why:'Think about what this step needs — ask for a hint if you are stuck.',...(cli?{device:cli.device,deviceName:cli.deviceName}:{}),...(lines?{lines}:{}),hintStage:(g==='guided'?2:rv) as 0|1|2,canShow:true,canType:g==='guided'&&!!cli,canDoIt:g==='guided'||rv>=2};
}
/** Hints level: the first press reveals the concept, the second the exact command lines. */
export function revealHint(run:MissionRun,stepId:string):MissionRun{const cur=run.revealed?.[stepId]??0;return {...run,revealed:{...run.revealed,[stepId]:Math.min(2,cur+1) as 1|2}};}

export type RefusedCoaching={device:string;deviceName:string;line:string;error:string;recovery?:CliFailure['recovery'];
 /** what the refused line was trying to do */intent:string;
 /** the one step line that matches what the learner meant (confident match only) */expected?:string;
 /** no confident single match: the step's whole block for this device, so the learner picks the line themselves */block?:string[];
 /** a short note when the error itself explains it (incomplete command) */note?:string;
 /** what "Type the right line" types: the CLI's equivalent / did-you-mean, else the matched step line; absent when there is no confident fix */typeLines?:string[];lesson:string};
const STRUCT_LINE=/^(enable|configure( terminal)?|conf t|end|exit|commit|next|write( memory)?|powershell|!|)$/i;
const toks=(l:string)=>l.toLowerCase().replace(/["']/g,' ').split(/[\s/,]+/).filter(Boolean);
const IPV4=/^\d{1,3}(\.\d{1,3}){3}$/;
/** How well a step line matches what the learner typed: shared addresses and numbers weigh most, then the same intent (CLI
    cue) or the same reason, then shared words and prefix-typos ("addres" ~ "address"). */
function matchScore(typed:string,cand:string,intent?:string):number{
 const a=toks(typed),b=toks(cand);if(!b.length)return 0;let sc=0;
 for(const t of a){if(IPV4.test(t)&&b.includes(t))sc+=5;else if(/^\d+$/.test(t)&&t.length>1&&b.includes(t))sc+=2;else if(t.length>=3&&b.some(x=>x===t))sc+=1;else if(t.length>=4&&b.some(x=>x.startsWith(t)||t.startsWith(x)&&x.length>=4))sc+=0.75;}
 // the same command, abbreviations and typos allowed ("ip addres" ~ "ip address"): every leading keyword of the typed line starts the step line's keyword
 const kw=a.filter(t=>!/^[\d.\/:]+$/.test(t)).slice(0,3),kb=b.slice(0,kw.length);if(kw.length&&kw.every((t,i)=>kb[i]&&(kb[i].startsWith(t)||(t.length>=4&&kb[i].startsWith(t.slice(0,-1))))))sc+=kw.length>=2?3:1.5;
 const gi=guessIntent(cand)?.intent;if(intent&&gi&&gi===intent)sc+=3;
 const wa=lineWhy(typed),wb=lineWhy(cand);if(wa&&wb&&wa===wb&&!/Part of this|Select the interface/.test(wa))sc+=2;
 return sc;
}
/** A typed line was refused (the CLI's failure context — `runLiveCli(...).failure` / `onCliFailure`): the device's own error,
    the CLI's recovery (did-you-mean / other-vendor equivalent), what the line was for, and the step's line that matches what
    the learner meant — never an unrelated line: without a confident match the step's whole block is shown instead. */
export function coachFailure(f:CliFailure,o:{run?:MissionRun;level?:LearnerLevel}={}):RefusedCoaching{
 let expected:string|undefined,block:string[]|undefined,matchedWhy:string|undefined;
 // a password typed at the wrong prompt must never be echoed into the coaching or the journal
 if(o.run&&!missionDone(o.run)){const st0=milestoneState(o.run,o.run.current,{tick:false}).next;const c0=st0?cliFor(o.run,st0):undefined;if(c0?.shown.some(x=>x.kind==='password'&&x.text.trim()===f.line.trim())||/^(Lab-)?Enable-\d{4}!$/.test(f.line.trim())){
  return {device:f.device,deviceName:f.deviceName,line:'••••••••',error:f.error.replace(f.line.trim(),'••••••••'),intent:'That looks like a password typed at the command prompt. Type `enable` first — the password goes at the Password: prompt.',typeLines:['enable'],lesson:'A password typed at the command prompt is sent as a command (and can end up in logs): type `enable` first, then the password at the Password: prompt.'};}}
 if(o.run&&!missionDone(o.run)){const step=milestoneState(o.run,o.run.current,{tick:false}).next;const cli=step?cliFor(o.run,step):undefined;
  if(cli&&cli.device===f.device){const cands=cli.lines.map(l=>l.trim()).filter(l=>!STRUCT_LINE.test(l)&&l!==f.line.trim());
   // each candidate with the interface it belongs to (an address line means nothing without its interface)
   let ctx='';const withCtx=cli.lines.map(l=>{const t=l.trim();if(/^interface\s/.test(t))ctx=t;else if(/^(exit|end)$/.test(t))ctx='';return {l:t,ctx};}).filter(x=>!STRUCT_LINE.test(x.l)&&x.l!==f.line.trim());
   const scored=withCtx.map(x=>({...x,sc:matchScore(f.line,x.l,f.intentGuess?.intent)})).sort((x,y)=>y.sc-x.sc);
   const best=scored[0],second=scored[1];
   // the CLI's own pick (failureFor with the step's lines / matchStepLine): used unless our scoring shows the match is ambiguous
   let cliPick:string|undefined=f.stepLine;if(!cliPick){try{cliPick=matchStepLine(f,withCtx.map(x=>x.l));}catch{cliPick=undefined;}}if(cliPick&&!withCtx.some(x=>x.l===cliPick!.trim()))cliPick=undefined;
   if(best&&best.sc>=3&&(!second||best.sc-second.sc>=1.5))expected=best.l;
   else if(cliPick&&!(best&&best.sc>=3&&scored.filter(x=>best.sc-x.sc<1.5).length>1))expected=cliPick.trim();
   else if(best&&best.sc>=3){const tied=scored.filter(x=>best.sc-x.sc<1.5);block=tied.map(x=>x.ctx&&x.ctx!==x.l?`${x.ctx} → ${x.l}`:x.l);matchedWhy=lineWhy(best.l,o.level);}
   else if(withCtx.length)block=withCtx.map(x=>x.l);}}
 const guessed=f.intentGuess?.why??lineWhy(f.line,o.level);const generic=!guessed||/Part of this/.test(guessed);
 const raw=generic&&expected?lineWhy(expected,o.level)!:generic&&matchedWhy?matchedWhy:generic&&!f.recovery?'Not a command this device recognises here — compare with the step’s lines.':guessed??'Part of this configuration.';const intent=raw.charAt(0).toUpperCase()+raw.slice(1).replace(/([^.])$/,'$1.');
 // a CLI equivalent with a placeholder (`<interface>`) cannot be typed as is: the step's own matching line wins then
 const eq=f.recovery?.equivalent?.length?f.recovery.equivalent:undefined;const eqOk=eq&&!eq.some(l=>/<[a-z-]+>/i.test(l));
 // a did-you-mean is typed only when it corrects keywords and adds no values the learner did not type (no invented mask/address)
 const vals=(l:string)=>l.split(/\s+/).filter(w=>/^[\d.\/:]+$/.test(w));const dym=f.recovery?.didYouMean;const dymSafe=!!dym&&vals(dym).every(v=>vals(f.line).includes(v));
 const typeLines=eqOk?eq:expected?[expected]:dymSafe?[dym!]:undefined;
 const incomplete=/Incomplete command/i.test(f.error);
 const fix=typeLines?.join(' / ');
 const dev=o.run?boardOf(o.run).devices.find(d=>d.id===f.device):undefined;const name=(dev&&(plannedNameOf(dev)??o.run!.tracks[o.run!.defs[0].scenario??'full-build']?.names?.[dev.id]))??f.deviceName;
 return {device:f.device,deviceName:name,line:f.line,error:f.error,...(f.recovery?{recovery:f.recovery}:{}),intent,...(expected?{expected}:{}),...(block?{block}:{}),...(typeLines?{typeLines}:{}),
  ...(incomplete?{note:'The command is incomplete — it is missing a value (compare with the step’s line).'}:{}),
  lesson:`On ${f.vendor}, “${f.line.trim()}” was refused${fix?` — the right form is “${fix}”`:incomplete?' — it was incomplete':f.recovery?.hint?` — ${f.recovery.hint}`:''}. What it was for: ${intent}`};
}
/** Same, from the raw console exchange (when no failure object is at hand). */
export function coachRefused(b:Board,device:string,session:CliSession,line:string,output:string,o:{run?:MissionRun;level?:LearnerLevel}={}):RefusedCoaching|undefined{
 const d=b.devices.find(x=>x.id===device);if(!d)return;
 const step=o.run&&!missionDone(o.run)?milestoneState(o.run,o.run.current,{tick:false}).next:undefined;const cli=step&&o.run?cliFor(o.run,step):undefined;
 const f=failureFor(b,d,session,line,output,cli&&cli.device===device?cli.lines:undefined);return f?coachFailure(f,o):undefined;
}
export type CheckCoaching={text:string;walk?:Walk;fix?:{device:string;deviceName:string;lines:string[]}[];lesson:string};
/** A checkpoint failed: the root cause first (physical, then the engine's rootCauses), the packet walk, and the exact fix lines
    for this device's brand. */
export function coachCheck(run:MissionRun,level:LearnerLevel='beginner'):CheckCoaching{
 const b=boardOf(run);const w=whyNotWorking(run,level);const fixes:{device:string;deviceName:string;lines:string[]}[]=[];
 const phys=physicalCauses(b);
 if(phys){for(const c of b.cables)for(const [me] of [[c.a],[c.b]] as const){const d=b.devices.find(x=>x.id===me.device);if(d&&['router','switch','firewall'].includes(d.kind)&&d.disabled.includes(me.port)){try{const r=commandsFor(d,'no-shutdown',{port:me.port} as never);if(r.kind==='cli'&&!fixes.some(f=>f.device===d.id&&f.lines.join()===r.lines.join()))fixes.push({device:d.id,deviceName:d.name,lines:r.lines});}catch{/* skip */}}}}
 else{const rc=rootCauseFirst(b)[0];const f=rc?.fault as unknown as {fix?:Parameters<typeof renderFix>[1]}|undefined;if(f?.fix){try{const rf=renderFix(b,f.fix);for(const st of rf?.steps??[])if(st.kind==='cli'&&st.lines.length)fixes.push({device:st.device,deviceName:st.deviceName,lines:st.lines});}catch{/* skip */}}}
 const md=run.defs[Math.min(run.current,run.defs.length-1)];
 return {text:w.text,...(w.walk?{walk:w.walk}:{}),...(fixes.length?{fix:fixes}:{}),lesson:`${md.title}: ${w.text.split('\n')[0].replace(/^Fix this first: /,'')}`};
}
/** Log a mistake to the Academy journal as a lesson that comes back tomorrow (once per distinct lesson). */
export function logMistake(p0:AcademyProgress|Partial<AcademyProgress>|undefined|null,missionId:string,lesson:string,now=Date.now()):AcademyProgress{
 // tolerate a host with no Academy progress yet (or an older saved shape without a journal)
 const p:AcademyProgress={runs:[],journal:[],xp:0,badges:[],streak:{days:0},...(p0??{})} as AcademyProgress;const journal=Array.isArray(p.journal)?p.journal:[];
 const key=`mistake:${missionId}`;if(journal.some(e=>e.ticket===key&&e.lesson===lesson))return {...p,journal};
 return {...p,journal:[...journal,{id:`${key}:${now}`,ticket:key,at:now,lesson,causes:[],mistakes:[lesson],box:0,due:now+86_400_000}]};
}
export {linesWithWhy};
