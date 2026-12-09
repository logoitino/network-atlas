/* Mission milestones (v46): the hard scenarios as an ordered list of milestones for the Mission Guide.

   A milestone is a contiguous slice of the scenario's build guide (so following milestones in order is following the
   guide in order — nothing a step depends on is ever in a later milestone), the devices it touches, and a checkpoint:
   engine check objects (src/net/mission.ts `Check`) that `milestoneStatus(board, checks)` evaluates. Step ids are the
   how-to's own (`<scenario>:<index into the unconfigured plan's buildGuide>`), so the learn agent can pass them straight
   through.

   Each scenario adds its own checkpoints at the milestone where they first become true (a BGP session after layer 3, an
   802.1X authorisation after the endpoints step …); the milestone titles and "why" lines are written for that scenario. */
import type {Board} from '../board.ts';
import type {BuildPhase,BuildStep} from './guide.ts';
import type {Check} from '../net/mission.ts';
import {planScenario} from './scenarios/build.ts';
import type {ScenarioId} from './scenarios/index.ts';

export type Milestone={id:string;title:string;why:string;devices:string[];steps:string[];checkpoint:Check[]};
type Stage='physical'|'staging'|'base'|'l2'|'l3'|'services'|'endpoints'|'prove';
const STAGE_OF:Record<BuildPhase,Stage>={survey:'physical',receiving:'physical',rack:'physical',power:'physical',cable:'physical',label:'physical',inspect:'physical',certify:'physical',
 console:'staging',firmware:'staging',base:'base',l2:'l2',l3:'l3',services:'services',endpoints:'endpoints',verify:'prove',save:'prove',burnin:'prove',failover:'prove',acceptance:'prove',handover:'prove'};
const STAGES:Stage[]=['physical','staging','base','l2','l3','services','endpoints','prove'];
const DEFAULT:Record<Stage,{title:string;why:string}>={
 physical:{title:'Rack, power and cable everything',why:'Nothing works until every device is mounted, fed from both power feeds and cabled to the plan — the first checkpoint is link lights.'},
 staging:{title:'Console in and stage the devices',why:'First contact with each device: console access, firmware and licences before any real configuration.'},
 base:{title:'Name and secure every device',why:'Hostnames, users and management access first, so every later step happens on a known, reachable device.'},
 l2:{title:'Build layer 2: VLANs, trunks and bundles',why:'Gateways and routing protocols need their VLANs and links up first.'},
 l3:{title:'Bring up routing',why:'Addresses, gateways and routing protocols: this is where the network starts to forward between subnets.'},
 services:{title:'Turn on the services',why:'DHCP, AAA and the other services the endpoints will rely on.'},
 endpoints:{title:'Connect the endpoints',why:'Servers, PCs and phones get their addresses — the users\' view of the network starts here.'},
 prove:{title:'Prove it, save it, break it',why:'Run the verification, save every configuration, then fail things on purpose and watch the design hold.'}};

/** Scenario-specific milestone text and the checkpoints that become true at each stage (device NAMES; resolved to ids). */
type Spec={title?:string;why?:string;checks?:(N:(n:string)=>string)=>Check[]};
type Mission=Partial<Record<Stage,Spec>>;
const link=(id:string,a:string,b:string)=>(N:(n:string)=>string):Check=>({id,kind:'linkUp',a:{device:N(a)},b:{device:N(b)}});
const MISSIONS:Partial<Record<ScenarioId|'capstone',Mission>>={
 'bgp-te':{
  physical:{checks:N=>[link('edge-a-isp','EDGE-A','ISP-A')(N),link('edge-b-isp','EDGE-B','ISP-B')(N),link('core-edge-a','CORE-1','EDGE-A')(N)]},
  l3:{title:'Bring up OSPF, iBGP to the reflectors and eBGP to the providers',why:'Loopbacks over OSPF carry the iBGP sessions; each edge peers with its provider; local-preference and the prepend are applied as the sessions come up.',
   checks:N=>[{id:'ospf-core',kind:'neighborUp',device:N('CORE-1'),proto:'ospf'},{id:'ebgp-a',kind:'neighborUp',device:N('EDGE-A'),proto:'bgp',peer:'192.0.2.1'},{id:'ebgp-b',kind:'neighborUp',device:N('EDGE-B'),proto:'bgp',peer:'198.51.100.1'},
    {id:'ibgp-rr',kind:'neighborUp',device:N('RR-1'),proto:'bgp',peer:'10.255.0.1'},{id:'lp-wins',kind:'bgpBest',device:N('EDGE-B'),prefix:'8.8.8.8/32',via:'10.255.0.1'}]},
  endpoints:{checks:N=>[{id:'host-internet',kind:'reach',from:N('HOST-1'),to:'8.8.8.8'},{id:'inbound-isp-a',kind:'bgpBest',device:N('INET'),prefix:'203.0.113.0/24',via:'100.64.1.1'}]}},
 'mpls-l3vpn':{
  physical:{checks:N=>[link('pe1-p1','PE-1','P-1')(N),link('p1-p2','P-1','P-2')(N),link('p2-pe2','P-2','PE-2')(N)]},
  l3:{title:'Build the provider core and the customer VPNs',why:'OSPF and LDP give every PE loopback a label; VRFs, route distinguishers and route targets keep RED and BLUE apart; MP-BGP carries their routes between the PEs.',
   checks:N=>[{id:'ldp-core',kind:'neighborUp',device:N('P-1'),proto:'ldp'},{id:'ldp-core2',kind:'neighborUp',device:N('P-2'),proto:'ldp'},{id:'vpnv4',kind:'neighborUp',device:N('PE-1'),proto:'bgp',peer:'10.0.0.3'},{id:'lsp',kind:'labelPath',from:N('PE-1'),to:'10.0.0.3'},
    {id:'red-route',kind:'routePresent',device:N('PE-1'),prefix:'10.2.0.0/24',vrf:'RED',protocol:'bgp'},{id:'blue-route',kind:'routePresent',device:N('PE-1'),prefix:'10.2.0.0/24',vrf:'BLUE',protocol:'bgp'}]},
  endpoints:{checks:N=>[{id:'red-crosses',kind:'reach',from:N('RED-PC-1'),to:N('RED-PC-2')},{id:'blue-crosses',kind:'reach',from:N('BLUE-PC-1'),to:N('BLUE-PC-2')}]}},
 'dot1x-nac':{
  physical:{checks:N=>[link('acc-core','ACC-1','CORE-1')(N),link('radius-core','RADIUS-1','CORE-1')(N)]},
  services:{title:'Turn on RADIUS and DHCP',why:'The RADIUS server learns the switch, the user accounts and the MAB devices; the core hands out addresses in every VLAN — including guest and critical.',
   checks:N=>[{id:'radius-route',kind:'routePresent',device:N('CORE-1'),prefix:'10.0.99.0/24',protocol:'connected'}]},
  endpoints:{title:'Authenticate every port',why:'Each endpoint goes through 802.1X or MAB: the PC with an account, the phone and the printer get their VLANs; the unknown laptop lands in guest.',
   checks:N=>[{id:'acc-reaches-radius',kind:'reach',from:N('RADIUS-1'),to:'10.0.99.2'},{id:'pc1-authorized',kind:'authorized',host:N('PC-1')},{id:'phone-authorized',kind:'authorized',host:N('PHONE-1')},{id:'printer-authorized',kind:'authorized',host:N('PRN-1')},{id:'pc1-server',kind:'reach',from:N('PC-1'),to:'10.0.50.10'}]}},
 'multicast-video':{
  physical:{checks:N=>[link('src-r1','SRC-1','R1')(N),link('r2-sw2','R2','SW-2')(N)]},
  l3:{title:'Build unicast routing, then PIM sparse mode',why:'PIM follows the unicast routes back to the source (RPF), so OSPF comes first; then every router joins PIM and agrees on the rendezvous point.',
   checks:N=>[{id:'ospf-r2',kind:'neighborUp',device:N('R2'),proto:'ospf'},{id:'pim-r1',kind:'neighborUp',device:N('R1'),proto:'pim'},{id:'rp-route',kind:'routePresent',device:N('R2'),prefix:'10.255.0.2/32',protocol:'ospf'}]},
  endpoints:{title:'Join the receivers and start the stream',why:'Each receiver sends an IGMP report; its router joins the tree towards the RP and the switch forwards the stream only to that port.',
   checks:N=>[{id:'rx1-receives',kind:'mcastReceives',host:N('RX-1'),group:'239.1.1.1'},{id:'rx2-receives',kind:'mcastReceives',host:N('RX-2'),group:'239.1.1.1'}]}},
 'dual-isp-campus':{
  physical:{checks:N=>[link('r1-isp1','R1','ISP-1')(N),link('dsw-pair','D-SW1','D-SW2')(N)]},
  l2:{title:'Bundle the distribution pair and trunk the access layer',why:'The EtherChannel and the trunks must be up before the shared gateways can work.',checks:N=>[{id:'lacp',kind:'neighborUp',device:N('D-SW1'),proto:'lacp'}]},
  l3:{title:'Shared gateways, routed links and per-circuit NAT',checks:N=>[{id:'fhrp',kind:'neighborUp',device:N('D-SW1'),proto:'hsrp'},{id:'r1-default',kind:'routePresent',device:N('R1'),prefix:'0.0.0.0/0',protocol:'static'}]},
  endpoints:{checks:N=>[{id:'pc1-internet',kind:'reach',from:N('PC1'),to:'8.8.8.8'},{id:'pc2-server',kind:'reach',from:N('PC2'),to:N('Server')}]}},
 'sdwan-branch':{
  l3:{title:'Build both overlays and the tracked routes',checks:N=>[{id:'br1-hq',kind:'routePresent',device:N('BR1-FW'),prefix:'10.40.0.0/16'}]},
  endpoints:{checks:N=>[{id:'br1-app',kind:'reach',from:N('BR1-PC-1'),to:'10.40.10.10'},{id:'br-to-br',kind:'reach',from:N('BR1-PC-1'),to:N('BR2-PC-1')}]}},
 'dc-evpn':{
  l3:{title:'Underlay BGP, then the EVPN overlay',checks:N=>[{id:'leaf-spine',kind:'neighborUp',device:N('leaf-01'),proto:'bgp'}]},
  endpoints:{checks:N=>[{id:'rack1-rack4',kind:'reach',from:N('srv-01-01'),to:N('srv-04-01')}]}},
 'full-build':{
  physical:{title:'Rack, power and cable the five boxes',why:'Edge router, firewall, two distribution switches and an access switch, plus the server\'s two NICs — one to each distribution switch. The first checkpoint is link lights.',
   checks:N=>[link('isp-edge','ISP','EDGE-RTR')(N),link('edge-fw','EDGE-RTR','FW-1')(N),link('fw-dist','FW-1','DIST-1')(N),link('srv-d1','SRV-1','DIST-1')(N),link('srv-d2','SRV-1','DIST-2')(N)]},
  l2:{title:'Switching: VLANs, the bundle between the distribution switches, and the access ports',why:'VLANs and trunks have to exist before a gateway can live on them; the EtherChannel makes the pair behave as one switch.',
   checks:N=>[{id:'lacp',kind:'neighborUp',device:N('DIST-1'),proto:'lacp'}]},
  l3:{title:'Routing and firewalling: gateways, the default route, three zones and NAT',why:'The distribution pair owns the user gateways and points at the firewall; the firewall owns the zones, NAT and the published service.',
   checks:N=>[{id:'fhrp',kind:'neighborUp',device:N('DIST-1'),proto:'hsrp'},{id:'dist-default',kind:'routePresent',device:N('DIST-1'),prefix:'0.0.0.0/0',protocol:'static'},{id:'edge-default',kind:'routePresent',device:N('EDGE-RTR'),prefix:'0.0.0.0/0',protocol:'static'}]},
  // the relay is configured here but cannot be proven until SRV-2 itself is addressed, which is the endpoints step
  services:{title:'The inside services server: DHCP and DNS for the users',why:'SRV-2 hands out the addresses and answers the names; the distribution SVIs relay DHCP to it, so a lease is one place to look.',checks:()=>[]},
  endpoints:{title:'The endpoints: a PC, a phone and the server\'s own network side',why:'The PC and phone lease addresses from the distribution pair; the server gets its bond, a static address in the DMZ and the firewall as its gateway.',
   checks:N=>[{id:'srv2-up',kind:'reach',from:N('DIST-1'),to:N('SRV-2')},{id:'pc-internet',kind:'reach',from:N('PC-1'),to:'8.8.8.8'},{id:'pc-server',kind:'reach',from:N('PC-1'),to:N('SRV-1')},{id:'srv-internet',kind:'reach',from:N('SRV-1'),to:'8.8.8.8'}]}},
 'capstone':{
  physical:{checks:N=>[link('hq-edge-isp','HQ-EDGE-1','ISP-A')(N),link('pe-core','PE-1','P-1')(N),link('dc-leaf','DC-LEAF-1','DC-SPINE-1')(N)]},
  l3:{title:'Routing everywhere: BGP to the providers, the MPLS WAN, the DC fabric and PIM',why:'Every domain comes up: the HQ edge peers with both providers, the provider core carries the branches in a VRF, the DC fabric forms, and PIM links the video source to HQ.',
   checks:N=>[{id:'ebgp-isp-a',kind:'neighborUp',device:N('HQ-EDGE-1'),proto:'bgp'},{id:'ldp',kind:'neighborUp',device:N('P-1'),proto:'ldp'},{id:'dc-bgp',kind:'neighborUp',device:N('DC-LEAF-1'),proto:'bgp'},{id:'pim',kind:'neighborUp',device:N('HQ-CORE-1'),proto:'pim'}]},
  endpoints:{title:'Users, branches, servers and the video stream',why:'802.1X lets the HQ PC in, both branches reach the data centre over the VPN, the dual-homed servers answer, and the HQ receiver joins the video.',
   checks:N=>[{id:'hq-pc-authorized',kind:'authorized',host:N('HQ-PC-1')},{id:'hq-internet',kind:'reach',from:N('HQ-PC-1'),to:'8.8.8.8'},{id:'br1-dc',kind:'reach',from:N('BR1-PC-1'),to:N('DC-SRV-1')},{id:'video',kind:'mcastReceives',host:N('HQ-RX-1'),group:'239.1.1.1'}]}}};
export const MISSION_SCENARIOS=Object.keys(MISSIONS) as (ScenarioId|'capstone')[];

/** The ordered milestones of a scenario's build, aligned with its guide steps. */
export function missionPlan(id:ScenarioId,o:{vendor?:string;board?:Board}={}):Milestone[]{
 const ov=o.vendor?{vendor:o.vendor} as never:{};
 const start=planScenario(id,ov,{unconfigured:true}),target=o.board??planScenario(id,ov).board;
 const steps:BuildStep[]=start.buildGuide??[];const mission=MISSIONS[id]??{};
 const byName=new Map(target.devices.map(d=>[d.name,d.id]));
 const N=(n:string)=>{const v=byName.get(n);if(!v)throw new Error(`missionPlan ${id}: no device named ${n}`);return v;};
 // contiguous slices by stage: the guide is ordered by phase, so a stage's steps are one run (a stray step that
 // appears out of order joins the stage already open, so nothing ever moves before what it depends on)
 const out:Milestone[]=[];let cur:Milestone|undefined,curStage=-1;
 steps.forEach((s,i)=>{const st=Math.max(curStage,STAGES.indexOf(STAGE_OF[s.phase]??'prove'));
  if(!cur||st!==curStage){const stage=STAGES[st],spec=mission[stage]??{};
   cur={id:`${id}:${stage}`,title:spec.title??DEFAULT[stage].title,why:spec.why??DEFAULT[stage].why,devices:[],steps:[],checkpoint:spec.checks?spec.checks(N):[]};out.push(cur);curStage=st;}
  cur.steps.push(`${id}:${i}`);if(s.device&&!cur.devices.includes(s.device))cur.devices.push(s.device);});
 return out;
}
