/* v43 Troubleshooting Academy: incident drills ("tickets") on real lab boards with hidden faults.
   A ticket is a user-reported symptom ("Floor 3 can't print") on a working planner scenario that the ticket breaks:
   configuration faults (a shut port, a wrong VLAN, a missing return route, a typo'd HSRP address …) and hardware /
   intermittent faults from the engine's fault catalog (src/net/faults.ts). The learner investigates with the normal
   tools, names the root cause, repairs it, and the engine (src/net/diagnose.ts) decides when the user's expectation works
   again. A methodology coach asks Socratic questions before it gives answers; scoring weighs time to identify, time to
   fix, hints, commands and collateral changes; the post-incident review shows the chain of evidence, the commands that
   prove it and what a pro would have done faster; lessons go to a journal that brings past mistakes back as quick drills
   (spaced repetition); XP, levels, streaks and badges keep people coming back. Pure: the UI calls these functions. */
import type {Board,Device} from '../board.ts';
import {planScenario,type ScenarioId} from '../planner/index.ts';
import {injectFault,clearFault,faultsOf,liveFaults,catalogEntry,detectFor,FAULT_CATALOG,type Cause} from '../net/faults.ts';
import {diagnoseGoal,type Goal} from '../net/diagnose.ts';
import {createNetRuntime} from '../net/engine.ts';
import {commandsFor,verifyFor} from '../cli/intents.ts';
import {portDisplayName} from '../portNames.ts';
import type {LearnerLevel} from './levels.ts';
import {vendorize} from './vendorText.ts';
import {protocolFaults,areaLabel,type ProtoArea} from '../net/diagnose45.ts';
import {labEnableSecret} from '../cli/intents.ts';

export type Tier='beginner'|'intermediate'|'advanced'|'expert';
type Layer=1|2|3|4|7;
/** A configuration fault: how the ticket breaks the board, and what proves and fixes it. */
type ConfigFault={kind:'config';id:string;title:string;layer:Layer;device:string;port?:string;
 break:(b:Board)=>Board;rootCause:string;
 /** intents whose show/verify commands prove the cause on the device (rendered per vendor) */proveWith:string[];
 /** exact show commands that prove it (on `proveOn`, default the fault's device) — used before proveWith */proofLines?:string[];proveOn?:string;
 /** the fix as an intent on the device (rendered per vendor for the review) */fix:{intent:string;params?:Record<string,unknown>;label:string}};
/** A hardware / intermittent fault from the engine catalog, repaired by choosing the right physical action. */
type CatalogFault={kind:'catalog';id:string;cause:Cause;target:(b:Board)=>{device?:string;port?:string;cable?:string};intermittent?:boolean};
export type TicketFault=ConfigFault|CatalogFault;
export type Ticket={id:string;tier:Tier;title:string;/** the user's words */symptom:string;reporter:string;scenario:ScenarioId;
 /** a board other than the plain scenario (a variant of its design) */board?:()=>Board;
 /** an extra expectation the engine's goal kinds do not cover (e.g. a multicast stream reaches its receivers) */expect?:{label:string;check:(b:Board)=>{ok:boolean;why:string}};
 /** protocol areas whose engine faults (src/net/diagnose45.ts) must be gone too — faults already present in the design are ignored */protoAreas?:ProtoArea[];
 /** how wide the problem is — the first coach question */scope:'one'|'group'|'everyone';
 faults:TicketFault[];/** expectations that must work again (engine goals) */goals:Goal[];
 /** devices worth looking at first (for Show me / the coach) */start:string[];parMinutes:number;lesson:string;
 /** wrong root-cause choices shown next to the real ones */distractors:string[]};

// ------------------------------------------------------------------------------------------------ helpers
function protoIds(b:Board,t:Ticket):string[];function protoIds(b:Board,t:Ticket,full:true):{id:string;title:string;area:ProtoArea}[];
function protoIds(b:Board,t:Ticket,full?:true):unknown[]{const out:{id:string;title:string;area:ProtoArea}[]=[];for(const a of t.protoAreas??[]){try{for(const f of protocolFaults(b,a))out.push({id:f.id,title:f.title,area:a});}catch{/* none */}}return full?out:out.map(x=>x.id);}
const dev=(b:Board,id:string)=>b.devices.find(d=>d.id===id);
const patch=(b:Board,id:string,f:(d:Device)=>void):Board=>({...b,devices:b.devices.map(d=>{if(d.id!==id)return d;const c=structuredClone(d);f(c);return c;})});
const cableBetween=(b:Board,a:string,z:string)=>b.cables.find(c=>(c.a.device===a&&c.b.device===z)||(c.a.device===z&&c.b.device===a));
const portTo=(b:Board,a:string,z:string)=>{const c=cableBetween(b,a,z);return c?(c.a.device===a?c.a.port:c.b.port):undefined;};
const shut=(id:string,port:string)=>(b:Board)=>patch(b,id,d=>{d.disabled=[...new Set([...d.disabled,port])];});
const accessVlan=(id:string,port:string,vlan:number)=>(b:Board)=>patch(b,id,d=>{d.portProfiles={...(d.portProfiles??{}),[port]:{mode:'access',vlan}};});
const gw=(b:Board,host:string)=>{const h=dev(b,host)?.net;return h?.host?.mode==='dhcp'?h.lease?.gateway:h?.host?.gateway;};

// ------------------------------------------------------------------------------------------------ tickets
export const TICKETS:Ticket[]=[
 {id:'pc2-no-network',tier:'beginner',title:'"My PC says no network"',symptom:'PC-2 on the second switch shows "No network access" since this morning. The phone on the same desk works.',reporter:'Front desk',scenario:'small-office',scope:'one',start:['pc-2','acc-2'],parMinutes:4,
  faults:[{kind:'config',id:'acc2-port-shut',title:'The switch port for PC-2 is administratively down (shutdown)',layer:1,device:'acc-2',port:'Cu1',break:shut('acc-2','Cu1'),
   rootCause:'Someone shut ACC-2\'s port to PC-2 during a cleanup; an administratively down port sends nothing even with a perfect cable.',proveWith:['no-shutdown'],fix:{intent:'no-shutdown',params:{port:'Cu1'},label:'Enable the port (no shutdown)'}}],
  goals:[{kind:'reach',from:'pc-2',to:{ip:'10.10.10.1'}}],distractors:['The patch cable is faulty','The DHCP pool is full','The phone is taking PC-2\'s address'],
  lesson:'Start at layer 1: a port can be cabled and still be off. "administratively down" means someone typed shutdown.'},
 {id:'server-unreachable',tier:'beginner',title:'"The file server is gone"',symptom:'Nobody in the office can open the shared drive on SRV-1. The internet works fine.',reporter:'Office manager',scenario:'small-office',scope:'everyone',start:['srv-1','acc-1'],parMinutes:6,
  faults:[{kind:'config',id:'srv-wrong-vlan',title:'SRV-1\'s switch port is in the staff VLAN (10) instead of the server VLAN (50)',layer:2,device:'acc-1',port:'Cu6',break:accessVlan('acc-1','Cu6',10),
   rootCause:'The server port was moved to VLAN 10 while patching. The server still uses its 10.10.50.x address, which is not reachable in VLAN 10.',proveWith:['access-port'],fix:{intent:'access-port',params:{port:'Cu6',vlan:50},label:'Put the server port back in VLAN 50'}}],
  goals:[{kind:'reach',from:'pc-1',to:{ip:'10.10.50.10'}}],distractors:['The server crashed','The firewall blocks file sharing','DNS cannot resolve the server name'],
  lesson:'When one server disappears for everyone, check its own port first — VLAN and status — before suspecting the whole network.'},
 {id:'floor3-print',tier:'beginner',title:'"Floor 3 can\'t print"',symptom:'PC3 on floor 3 cannot reach the print server (Server, 192.168.4.10). Other floors print fine.',reporter:'Floor 3 team',scenario:'dual-isp-campus',scope:'one',start:['pc3','a-sw3'],parMinutes:6,
  faults:[{kind:'config',id:'pc3-wrong-vlan',title:'PC3\'s access port on A-SW3 is in VLAN 20, not VLAN 30',layer:2,device:'a-sw3',port:'Cu3',break:accessVlan('a-sw3','Cu3',20),
   rootCause:'PC3 keeps its 192.168.3.13 address but its port now sits in VLAN 20, so its gateway 192.168.3.1 is in another broadcast domain.',proveWith:['access-port'],fix:{intent:'access-port',params:{port:'Cu3',vlan:30},label:'Put PC3\'s port back in VLAN 30'}}],
  goals:[{kind:'reach',from:'pc3',to:{ip:'192.168.4.10'}}],distractors:['The print server is out of paper','PC3 has the wrong DNS server','The EtherChannel between the distribution switches is down'],
  lesson:'Address and VLAN must agree: the right IP in the wrong VLAN cannot reach its own gateway (ARP gets no answer).'},
 {id:'vlan20-internet',tier:'intermediate',title:'"Everyone in sales lost the internet"',symptom:'All of VLAN 20 (PC2, PC5) lost the internet and every other network after a change window. VLAN 10, 30 and 40 are fine.',reporter:'Sales lead',scenario:'dual-isp-campus',scope:'group',start:['pc2','d-sw1','d-sw2'],parMinutes:8,
  faults:[{kind:'config',id:'hsrp20-typo',title:'The HSRP virtual gateway for VLAN 20 was typed as 192.168.2.2 on both distribution switches',layer:3,device:'d-sw1',
   break:b=>[ 'd-sw1','d-sw2'].reduce((bb,id)=>patch(bb,id,d=>{const g=d.net?.svis?.['20']?.standby?.['20'];if(g)g.ip='192.168.2.2';}),b),
   rootCause:'Hosts in VLAN 20 use 192.168.2.1 as their gateway, but HSRP now owns 192.168.2.2 — nothing answers ARP for .1, so nothing leaves the VLAN.',proveWith:['hsrp'],fix:{intent:'hsrp',params:{group:20,vip:'192.168.2.1',vlan:20,ip:'192.168.2.254',mask:'255.255.255.0',priority:110,preempt:true},label:'Set the VLAN 20 virtual IP back to 192.168.2.1 on both switches (D-SW2: its own address .253, priority 100)'}}],
  goals:[{kind:'internet',host:'pc2'},{kind:'internet',host:'pc5'}],distractors:['ISP-1 is down','The access switches lost their uplinks','NAT ran out of ports'],
  lesson:'A whole VLAN failing together points at what that VLAN shares: its gateway. Compare the hosts\' gateway with what the routers actually own.'},
 {id:'floor3-no-internet',tier:'intermediate',title:'"Floor 3 can browse nothing outside"',symptom:'PC3 can reach its own gateway and the other floors, but no website loads. Other floors browse normally.',reporter:'Floor 3 team',scenario:'dual-isp-campus',scope:'group',start:['pc3','r1','r2'],parMinutes:10,
  faults:[{kind:'config',id:'return-route',title:'R1 and R2 lost their routes back to 192.168.3.0/24',layer:3,device:'r1',
   break:b=>['r1','r2'].reduce((bb,id)=>patch(bb,id,d=>{if(d.net?.routes)d.net.routes=d.net.routes.filter(r=>r.prefix!=='192.168.3.0');}),b),
   rootCause:'Traffic leaves fine, but the edge routers have no route back to VLAN 30, so replies from the internet are dropped at R1/R2 — a one-way path.',proveWith:['static-route'],fix:{intent:'static-route',params:{prefix:'192.168.3.0/24',nextHop:'10.1.1.2'},label:'Add the return routes for 192.168.3.0/24 on R1 and R2'}}],
  goals:[{kind:'internet',host:'pc3'}],distractors:['PC3\'s default gateway is wrong','DNS is down for floor 3','Spanning tree blocks floor 3'],
  lesson:'"Can reach the gateway but not beyond" — follow the path both ways. The return route is as important as the way out.'},
 {id:'new-pc-apipa',tier:'intermediate',title:'"The new PC gets 169.254"',symptom:'A freshly imaged PC-2 shows 169.254.x.x and can\'t reach anything. The old PCs still work (they kept their leases).',reporter:'IT intern',scenario:'small-office',scope:'one',start:['pc-2','fw-1'],parMinutes:8,
  faults:[{kind:'config',id:'dhcp-pool-gone',title:'The DHCP pool for the staff VLAN was deleted on FW-1',layer:7,device:'fw-1',
   break:b=>patch(patch(b,'fw-1',d=>{if(d.net?.dhcpPools)d.net.dhcpPools=d.net.dhcpPools.filter(p=>!/^10\.10\.10\./.test(p.network));}),'pc-2',d=>{if(d.net)delete d.net.lease;}),
   rootCause:'169.254 (APIPA) means the PC asked for an address and nobody answered: the staff pool is gone, so new clients get nothing while old leases keep working until they expire.',proveWith:['dhcp-pool'],fix:{intent:'dhcp-pool',params:{poolName:'STAFF',network:'10.10.10.0/24',gateway:'10.10.10.1'},label:'Recreate the staff DHCP pool'}}],
  goals:[{kind:'getDhcp',host:'pc-2'}],distractors:['PC-2\'s cable is bad','The switch port is in the wrong VLAN','DNS is down'],
  lesson:'169.254.x.x is a message: "I asked for DHCP and got no answer". Check the pool and the path to the DHCP server, not the PC.'},
 {id:'maintenance-half-down',tier:'advanced',title:'"Half the campus lost the internet after maintenance"',symptom:'Since last night\'s maintenance, PCs whose gateway is active on D-SW1 have no internet. Two things were changed.',reporter:'NOC',scenario:'dual-isp-campus',scope:'everyone',start:['d-sw1','r1'],parMinutes:14,
  faults:[{kind:'config',id:'r1-dsw1-shut',title:'R1\'s link to D-SW1 was left shut down',layer:1,device:'r1',port:'Cu3',break:shut('r1','Cu3'),
    rootCause:'D-SW1\'s primary default route points at R1 over this link; with the link down, the primary is gone.',proveWith:['no-shutdown'],fix:{intent:'no-shutdown',params:{port:'Cu3'},label:'Enable R1\'s link to D-SW1'}},
   {kind:'config',id:'dsw1-no-backup',title:'D-SW1\'s backup default route via R2 was deleted',layer:3,device:'d-sw1',break:b=>patch(b,'d-sw1',d=>{if(d.net?.routes)d.net.routes=d.net.routes.filter(r=>!(r.prefix==='0.0.0.0'&&r.nextHop==='10.1.4.1'));}),
    rootCause:'Without the floating default via R2, D-SW1 has no way out once the R1 link is down — the redundancy existed on paper only.',proveWith:['floating-route'],fix:{intent:'floating-route',params:{prefix:'0.0.0.0/0',nextHop:'10.1.4.1',distance:10},label:'Re-add the backup default via 10.1.4.1 (distance 10)'}}],
  goals:[{kind:'internet',host:'pc1'},{kind:'internet',host:'pc4'}],distractors:['ISP-2 is down','HSRP preempt is missing','The NAT pool is exhausted'],
  lesson:'Two changes, two faults: fixing the first one restores service but hides the second. Re-test the redundancy (fail the primary) before you close the ticket.'},
 {id:'voip-choppy',tier:'advanced',title:'"Calls are choppy and the phone keeps rebooting"',symptom:'Calls from the office break up all day, and PHONE-1 reboots every few minutes. Pings to the internet look fine.',reporter:'Reception',scenario:'small-office',scope:'group',start:['acc-1','fw-1','phone-1'],parMinutes:14,
  faults:[{kind:'catalog',id:'fw-duplex',cause:'duplex-mismatch',target:b=>({device:'acc-1',port:portTo(b,'acc-1','fw-1')}),intermittent:true},
   {kind:'catalog',id:'poe-budget',cause:'poe-overload',target:()=>({device:'acc-1'})}],
  goals:[{kind:'internet',host:'pc-1'}],distractors:['The ISP link is saturated','The voice VLAN is missing','DNS is slow'],
  lesson:'Pings that "look fine" can hide layer-1 problems: a duplex mismatch shows as late collisions and CRC errors under load; a PoE budget shows as devices that reboot. Read the counters and the logs.'},
 {id:'dc-leaf-flap',tier:'expert',title:'"leaf-01 keeps flapping"',symptom:'Monitoring shows leaf-01\'s uplink to a spine going up and down several times an hour, and large transfers from its servers stall. Small pings pass.',reporter:'DC monitoring',scenario:'dc-evpn',scope:'group',start:['leaf-01'],parMinutes:20,
  faults:[{kind:'catalog',id:'dirty-uplink',cause:'dirty-connector',target:b=>{const c=b.cables.find(x=>x.media==='fiber'&&[x.a.device,x.b.device].some(d=>/leaf-01/.test(dev(b,d)?.name??''))&&[x.a.device,x.b.device].some(d=>/spine/i.test(dev(b,d)?.name??'')));return {cable:c?.id};},intermittent:true},
   {kind:'catalog',id:'mtu-hole',cause:'mtu-blackhole',target:b=>({device:b.devices.find(d=>/leaf-01/.test(d.name))?.id})}],
  goals:[],distractors:['A spine reloaded','BGP hold timers are too short','The servers\' NICs are failing'],
  lesson:'Intermittent + "small works, large stalls" are two different symptoms: flaps with CRC errors are layer 1 (clean and measure the fiber); large-packet stalls with small pings working are an MTU problem.'},
 {id:'campus-double',tier:'expert',title:'"Floor 1 is slow and the print server drops out"',symptom:'Floor 1 users complain everything is slow; separately, the print server on floor 4 disappears every few minutes.',reporter:'Helpdesk',scenario:'dual-isp-campus',scope:'everyone',start:['a-sw1','a-sw4','server'],parMinutes:20,
  faults:[{kind:'catalog',id:'asw1-duplex',cause:'duplex-mismatch',target:b=>({device:'a-sw1',port:portTo(b,'a-sw1','d-sw1')}),intermittent:true},
   {kind:'catalog',id:'server-dupip',cause:'duplicate-ip',target:()=>({device:'server'}),intermittent:true}],
  goals:[{kind:'reach',from:'pc1',to:{ip:'192.168.4.10'}}],distractors:['STP root moved to an access switch','HSRP is flapping','ISP-1 is congested'],
  lesson:'Two tickets in one: separate the symptoms before you chase them. "Drops out every few minutes" for one host smells like a duplicate IP — check ARP for a second MAC.'},

 // ---------------------------------------------------------------- v45 deep protocols
 {id:'bgp-next-hop-self',tier:'expert',title:'"BGP is up, but nobody inside reaches the internet"',symptom:'After a cleanup of the edge routers\' iBGP config every BGP session shows Established, the route reflectors list 8.8.8.8 — yet HOST-1 cannot reach anything outside.',reporter:'NOC',scenario:'bgp-te',protoAreas:['bgp'],scope:'everyone',start:['core-1','rr-1','edge-a'],parMinutes:18,
  faults:[{kind:'config',id:'no-nhs',title:'The edges stopped setting next-hop-self toward the route reflectors',layer:3,device:'edge-a',
   break:b=>b.devices.filter(d=>/^EDGE-/.test(d.name)).reduce((bb,d)=>patch(bb,d.id,x=>{for(const n of ((x.net as {bgp?:{neighbors?:{nextHopSelf?:boolean}[]}}).bgp?.neighbors??[]))delete n.nextHopSelf;}),b),
   rootCause:'Without next-hop-self the internet routes reach the reflectors and CORE-1 with the providers\' addresses (192.0.2.1, 198.51.100.1) as next hop. Those links are not in OSPF, so the next hop is unreachable and the routes are never installed: sessions up, routes in BGP, nothing in the routing table.',
   proveWith:['bgp-neighbor'],proofLines:['show ip bgp 8.8.8.8','show ip route 8.8.8.8'],proveOn:'rr-1',fix:{intent:'bgp-neighbor',params:{neighbor:{ip:'10.255.0.11',nextHopSelf:true}},label:'neighbor <each RR> next-hop-self on EDGE-A and EDGE-B'}}],
  goals:[{kind:'internet',host:'host-1'}],distractors:['ISP-A is down','The route reflectors lost their cluster ID','HOST-1 has the wrong gateway'],
  lesson:'"Established" only means the session is up. Read the BGP table for the ">" best-path marker and check that the next hop resolves in the routing table.'},
 {id:'vpn-rt-mismatch',tier:'expert',title:'"Customer RED\'s second site disappeared"',symptom:'RED-PC-1 cannot reach RED-PC-2 since a change on PE-2. BLUE is fine; the VPNv4 session between the PEs is up.',reporter:'Customer RED',scenario:'mpls-l3vpn',protoAreas:['vpn'],scope:'group',start:['pe-2','pe-1'],parMinutes:15,
  faults:[{kind:'config',id:'rt-import',title:'PE-2 VRF RED imports route-target 65000:9 instead of 65000:1',layer:3,device:'pe-2',
   break:b=>patch(b,'pe-2',d=>{const v=(d.net as {vrfs?:Record<string,{rtImport?:string[]}>}).vrfs?.RED;if(v)v.rtImport=['65000:9'];}),
   rootCause:'PE-1 exports RED\'s routes with route-target 65000:1; PE-2 now imports only 65000:9, so the routes arrive in the VPNv4 table but are installed in no VRF. The session is up and nothing logs an error.',
   proveWith:['vrf'],proofLines:['show ip bgp vpnv4 all','show ip route vrf RED','show running-config | section vrf definition RED'],fix:{intent:'vrf',params:{name:'RED',rd:'65000:1',rtImport:['65000:1'],rtExport:['65000:1']},label:'route-target import 65000:1 in VRF RED on PE-2'}}],
  goals:[{kind:'reach',from:'red-pc-1',to:{ip:'10.2.0.10'}}],distractors:['LDP is down in the core','RED-CE-2 lost its BGP session','The RD on PE-2 is wrong'],
  lesson:'RD makes routes unique; RT decides who imports them. When the VPNv4 table has the route but the VRF does not, compare export and import route-targets on both PEs.'},
 {id:'vpn-ldp-missing',tier:'advanced',title:'"Both customers lost their far sites, but the core pings fine"',symptom:'Neither RED nor BLUE reaches its second site. From PE-1, a ping to PE-2\'s loopback works.',reporter:'Provider NOC',scenario:'mpls-l3vpn',protoAreas:['vpn'],scope:'everyone',start:['p-1','pe-1'],parMinutes:12,
  faults:[{kind:'config',id:'no-ldp',title:'A core link on P-1 (toward PE-2) has no MPLS/LDP',layer:3,device:'p-1',port:'Cu2',
   break:b=>patch(b,'p-1',d=>{const i=d.net?.ifaces?.Cu2 as {mpls?:boolean}|undefined;if(i)delete i.mpls;}),
   rootCause:'IP routing between the loopbacks is fine, so pings work. VPN packets need a label all the way to PE-2: without LDP on that core link there is no label path toward PE-2, the packet is forwarded unlabelled and PE-2 cannot tell which VRF it belongs to.',
   proveWith:['mpls-ldp'],proofLines:['show mpls ldp neighbor','show mpls interfaces','show mpls forwarding-table'],fix:{intent:'mpls-ldp',params:{port:'Cu2'},label:'mpls ip on P-1\'s core interface toward PE-2'}}],
  goals:[{kind:'reach',from:'red-pc-1',to:{ip:'10.2.0.10'}},{kind:'reach',from:'blue-pc-1',to:{ip:'10.2.0.10'}}],distractors:['A route-target mismatch','The VPNv4 session is down','OSPF lost a neighbor'],
  lesson:'In MPLS a working ping between routers proves IP, not labels. Check show mpls ldp neighbor and the forwarding table hop by hop.'},
 {id:'nac-radius-key',tier:'advanced',title:'"Nobody can log in to the network this morning"',symptom:'Every user on ACC-1 lands on a network that reaches nothing; phones and printers too. RADIUS-1 is up and pingable.',reporter:'Helpdesk',scenario:'dot1x-nac',protoAreas:['nac'],scope:'everyone',start:['acc-1','radius-1'],parMinutes:10,
  faults:[{kind:'config',id:'radius-key',title:'ACC-1\'s RADIUS shared key does not match RADIUS-1',layer:7,device:'acc-1',
   break:b=>patch(b,'acc-1',d=>{const r=(d.net as {aaa?:{radius?:{key?:string}[]}}).aaa?.radius;if(r?.[0])r[0].key='Old-Radius7';}),
   rootCause:'The server drops requests whose authenticator does not match the shared key, so the switch sees no answer, declares the server dead and puts every port in the critical VLAN — which has no access in this design.',
   proveWith:['radius-server'],proofLines:['show access-session','show aaa servers'],fix:{intent:'radius-server',params:{name:'RADIUS-1',ip:'10.0.99.20',key:'Lab-Radius1'},label:'Set the same RADIUS key on ACC-1 as on RADIUS-1'}}],
  goals:[{kind:'reach',from:'pc-1',to:{ip:'10.0.50.10'}}],distractors:['The RADIUS server is down','PC-1\'s password expired','The access ports lost their VLAN'],
  lesson:'If every port fails at once, look at what they share: the switch-to-RADIUS relationship (key, client entry, source address), not the users.'},

 {id:'mcast-no-pim',tier:'expert',title:'"Building 3\'s screens went black"',symptom:'RX-2 (behind R3) lost the live stream on 239.1.1.1 after a change on R3; RX-1 still plays it. Pings from RX-2 to the source work.',reporter:'AV team',scenario:'multicast-video',protoAreas:['mcast'],scope:'group',start:['r3','r1'],parMinutes:15,
  expect:{label:'RX-1 and RX-2 receive the stream',check:b=>{const src=b.devices.find(d=>d.name==='SRC-1');const r=src?createNetRuntime().mcastSend?.(b,src.id,'239.1.1.1',{count:1}):undefined;const miss=['rx-1','rx-2'].filter(x=>!r?.receivers.includes(x));return miss.length?{ok:false,why:`${miss.map(x=>x.toUpperCase()).join(', ')} get nothing${r?.missed.length?` — ${r.missed.map(m=>m.why).join('; ')}`:''}`}:{ok:true,why:''};}},
  faults:[{kind:'config',id:'no-pim-rpf',title:'R3\'s uplink to R1 — its RPF interface — no longer runs PIM',layer:3,device:'r3',port:'Cu1',
   break:b=>patch(b,'r3',d=>{const i=d.net?.ifaces?.Cu1 as {pim?:string}|undefined;if(i)delete i.pim;}),
   rootCause:'R3 reaches the source and the RP through Cu1 (its RPF interface). Without PIM there, R3 has no PIM neighbor to send its join to and fails the RPF check, so the tree never reaches building 3 — unicast is untouched, which is why pings still work.',
   proveWith:['pim-sparse'],proofLines:['show ip pim neighbor','show ip mroute 239.1.1.1','show ip rpf 10.10.10.10'],fix:{intent:'pim-sparse',params:{port:'Cu1'},label:'ip pim sparse-mode on R3\'s interface toward R1'}}],
  goals:[],distractors:['The RP is down','RX-2 never joined the group','IGMP snooping on SW-3 blocks the stream'],
  lesson:'Multicast follows the unicast path backwards (RPF). When pings work but the stream does not, send a test stream from the source (iperf2: iperf -c 239.1.1.1 -u -T 32 -t 30) and check PIM on the RPF interface hop by hop: show ip rpf <source>, show ip pim neighbor.'},
];
export const ticket=(id:string):Ticket|undefined=>TICKETS.find(t=>t.id===id)??GEN.get(id);
export const ticketsByTier=(tier:Tier)=>TICKETS.filter(t=>t.tier===tier);

// ------------------------------------------------------------------------------------------------ session
export type CoachQuestion={id:string;q:string;choices:string[];answer:number;why:string;method:Method};
export type Method='scope'|'bottom-up'|'follow-path'|'divide'|'one-change'|'verify';
export const METHODS:Record<Method,{title:string;tip:string}>={
 scope:{title:'Define the scope',tip:'Who is affected — one device, a group, everyone? The scope tells you what they share, and that is where the fault usually is.'},
 'bottom-up':{title:'Bottom-up (OSI)',tip:'Light and link first (layer 1), then VLANs and switching (2), then addressing and routing (3), then services (7). Each layer depends on the one below.'},
 'follow-path':{title:'Follow the path',tip:'Trace the packet hop by hop — and the reply back. Find the last place it was seen.'},
 divide:{title:'Divide and conquer',tip:'Test from the middle: if the gateway answers, the fault is beyond it; if not, it is between you and it.'},
 'one-change':{title:'Change one thing at a time',tip:'Make one change, re-test, keep notes. Several changes at once hide which one fixed (or broke) it.'},
 verify:{title:'Verify and close',tip:'Re-test what the user reported, then test the redundancy you rely on. Write down the root cause.'},
};
export type Session={ticket:string;startedAt:number;identifiedAt?:number;fixedAt?:number;hints:number;coach:Record<string,number>;commands:{device:string;line:string}[];
 wrongGuesses:number;repairs:{fault:string;choice:string;ok:boolean}[];identified:string[];fixed:string[];
 /** devices/cables the faults touched (changes elsewhere count as collateral) */scope:{devices:string[];cables:string[]};baseline:Record<string,string>;seed:number;
 /** protocol fault ids present in the healthy design (ignored when judging) */protoBase?:string[]};
type Built={board:Board;session:Session;faultIds:Record<string,string>};
const sig=(x:unknown)=>JSON.stringify(x);
/** Start a ticket: plan its scenario, break it, record the baseline. `seed` rotates distractor order. */
export function startTicket(id:string,now=Date.now(),seed=0):Built{
 const t=ticket(id);if(!t)throw new Error(`Unknown ticket ${id}`);
 let b=t.board?t.board():planScenario(t.scenario).board;const protoBase=protoIds(b,t);const touchedD=new Set<string>(),touchedC=new Set<string>(),ids:Record<string,string>={};
 for(const f of t.faults){if(f.kind==='config'){const before=new Map(b.devices.map(d=>[d.id,sig(d)]));b=f.break(b);for(const d of b.devices)if(before.get(d.id)!==sig(d))touchedD.add(d.id);}
  else{const tg=f.target(b);if(!tg.device&&!tg.cable)continue;const n=faultsOf(b).length;b=injectFault(b,f.cause,tg);const af=faultsOf(b)[n];ids[f.id]=af.id;if(tg.device)touchedD.add(tg.device);if(tg.cable){touchedC.add(tg.cable);const c=b.cables.find(x=>x.id===tg.cable);if(c){touchedD.add(c.a.device);touchedD.add(c.b.device);}}
   if(tg.port&&tg.device){const c=b.cables.find(x=>(x.a.device===tg.device&&x.a.port===tg.port)||(x.b.device===tg.device&&x.b.port===tg.port));if(c){touchedC.add(c.id);touchedD.add(c.a.device===tg.device?c.b.device:c.a.device);}}}}
 b={...b,netFaults:faultsOf(b).map(f=>({...f,hidden:true}))} as Board;
 const baseline=Object.fromEntries([...b.devices.map(d=>[`d:${d.id}`,sig(d)]),...b.cables.map(c=>[`c:${c.id}`,sig(c)])]);
 return {board:b,faultIds:ids,session:{ticket:id,startedAt:now,hints:0,coach:{},commands:[],wrongGuesses:0,repairs:[],identified:[],fixed:[],scope:{devices:[...touchedD],cables:[...touchedC]},baseline,seed,...(protoBase.length?{protoBase}:{})}};
}
export const recordCommand=(s:Session,device:string,line:string):Session=>({...s,commands:[...s.commands,{device,line}]});

// ------------------------------------------------------------------------------------------------ lab logins & secrets
/** "Lab login" for a ticket: the enable secret of the devices worth looking at (lab credentials, shown in the ticket). */
export function labLogins(t:Ticket,b:Board):{device:string;deviceId:string;enable:string}[]{
 const ids=[...new Set([...t.start,...t.faults.map(f=>f.kind==='config'?f.device:'').filter(Boolean)])];
 return ids.flatMap(id=>{const d=dev(b,id);const e=d?labEnableSecret(d):undefined;return d&&e?[{device:d.name,deviceId:d.id,enable:e}]:[];});
}
/** Every secret on the board (enable secrets / passwords, local users, PSKs) — masked wherever the review shows text. */
function secretsOf(b:Board):string[]{const out=new Set<string>();
 for(const d of b.devices){const n=(d.net??{}) as {enableSecret?:string;enablePassword?:string;users?:{password?:string;secret?:string}[]|Record<string,{password?:string;secret?:string}>;vty?:{password?:string};console?:{password?:string}};
  for(const v of [n.enableSecret,n.enablePassword,n.vty?.password,n.console?.password])if(v&&v.length>=4)out.add(v);
  for(const u of Object.values(n.users??{}))for(const v of [u?.password,u?.secret])if(v&&v.length>=4)out.add(v);
  try{const e=labEnableSecret(d);if(e&&e.length>=4)out.add(e);}catch{/* none */}}
 return [...out].sort((a,z)=>z.length-a.length);
}
const MASK='••••••';
/** Mask secrets in a line: known lab secrets anywhere, and the argument of password / secret / key commands. */
export function maskSecrets(line:string,b?:Board):string{let s=line;for(const x of b?secretsOf(b):[])s=s.split(x).join(MASK);
 return s.replace(/\b((?:enable )?(?:secret|password)(?: [05789])?|psksecret|pre-shared-key|key(?: [07])?|plaintext-password|passphrase) +(?!••)\S+/gi,(_m,k)=>`${k} ${MASK}`);}
/** The line a learner typed at a Password: prompt is the password itself: mask it in the recorded trail. */
export const recordSecretLine=(s:Session,device:string):Session=>({...s,commands:[...s.commands,{device,line:MASK}]});

// ------------------------------------------------------------------------------------------------ identify the root cause
const faultTitle=(f:TicketFault)=>f.kind==='config'?f.title:catalogEntry(f.cause).title;
/** Root-cause choices: the real causes plus distractors, in a seeded order. */
export function causeChoices(t:Ticket,seed=0):string[]{const all=[...t.faults.map(faultTitle),...t.distractors];return all.map((x,i)=>({x,k:(i*7919+seed*104729)%all.length})).sort((a,z)=>a.k-z.k).map(o=>o.x);}
/** The learner names a cause. Right → it counts as identified (time recorded when the last cause is named). */
export function identify(t:Ticket,s:Session,choice:string,now=Date.now()):{session:Session;ok:boolean;feedback:string}{
 const f=t.faults.find(x=>faultTitle(x)===choice);
 if(!f)return {session:{...s,wrongGuesses:s.wrongGuesses+1},ok:false,feedback:'Not this one — what evidence would rule it in or out? Go back to the last place the traffic was seen.'};
 const identified=[...new Set([...s.identified,f.id])],all=identified.length===t.faults.length;
 return {session:{...s,identified,...(all&&!s.identifiedAt?{identifiedAt:now}:{})},ok:true,feedback:all?'Root cause found. Now fix it — one change at a time — and re-test.':`That is one of them. ${t.faults.length-identified.length} more cause${t.faults.length-identified.length===1?'':'s'} to find.`};
}

// ------------------------------------------------------------------------------------------------ repair (hardware faults)
const REPAIRS:Partial<Record<Cause,string>>={'dirty-connector':'Inspect with a scope and clean both connectors','bend-radius':'Re-route the fiber with a wider bend','mpo-polarity':'Swap the polarity (A↔B) at one end','wavelength-mismatch':'Fit matching optics at both ends',
 'mtu-blackhole':'Set a consistent MTU along the path (and allow ICMP "fragmentation needed")','duplex-mismatch':'Set both ends to auto-negotiate (or the same speed/duplex)','speed-mismatch':'Set both ends to the same speed','fec-mismatch':'Set the same FEC mode on both ends',
 'stp-loop':'Re-enable spanning tree and remove the loop','unidirectional':'Replace the fiber pair (one strand is broken)','duplicate-ip':'Give the duplicate host a unique address','dhcp-exhaustion':'Enlarge the pool / shorten the lease','rogue-dhcp':'Find and remove the rogue DHCP server; enable DHCP snooping',
 'poe-overload':'Move PoE devices or raise the PoE budget','thermal':'Restore airflow / replace the failed fan','psu-loss':'Replace the failed PSU','ospf-mtu':'Match the interface MTU on both ends','bgp-flap':'Stabilise the session (fix the flapping link / timers)',
 'microburst':'Spread the bursty flows / use a deep-buffer switch','wifi-interference':'Re-plan channels and reduce power','dns-misconfig':'Point clients at the correct DNS server','ntp-drift':'Configure NTP','asymmetric-routing':'Make the return path symmetric through the firewall','nat-exhaustion':'Add NAT addresses / shorten timeouts'};
export const repairFor=(c:Cause)=>REPAIRS[c]??catalogEntry(c).fix.split('.')[0];
/** Physical repair choices for a ticket's hardware faults: each real repair plus plausible wrong ones. */
export function repairChoices(t:Ticket,seed=0):string[]{
 const real=t.faults.filter((f):f is CatalogFault=>f.kind==='catalog').map(f=>repairFor(f.cause));if(!real.length)return [];
 const others=FAULT_CATALOG.map(e=>repairFor(e.cause)).filter(x=>!real.includes(x));const pick=others.filter((_,i)=>(i+seed)%7===0).slice(0,3);
 return [...real,...pick].map((x,i)=>({x,k:(i*31+seed*17)%(real.length+pick.length)})).sort((a,z)=>a.k-z.k).map(o=>o.x);
}
/** Apply a physical repair: the right one clears that hardware fault; a wrong one changes nothing but counts against the score. */
export function applyRepair(t:Ticket,b:Board,s:Session,choice:string,faultIds:Record<string,string>):{board:Board;session:Session;ok:boolean;feedback:string}{
 const f=t.faults.find((x):x is CatalogFault=>x.kind==='catalog'&&repairFor(x.cause)===choice);
 if(!f)return {board:b,session:{...s,repairs:[...s.repairs,{fault:'',choice,ok:false}]},ok:false,feedback:'That did not change anything. Which symptom does this repair explain? Check the evidence first, then repair.'};
 const nb=clearFault(b,faultIds[f.id]);return {board:nb,session:{...s,repairs:[...s.repairs,{fault:f.id,choice,ok:true}]},ok:true,feedback:`Repaired: ${catalogEntry(f.cause).title}. Re-test before you close the ticket.`};
}

// ------------------------------------------------------------------------------------------------ solved?
export type SolveCheck={solved:boolean;remaining:{goal:string;why:string}[];hardware:string[]};
/** The ticket is solved when every expectation works again (engine) and no hardware fault remains. */
export function checkSolved(t:Ticket,b:Board,s:Session,faultIds:Record<string,string>,now=Date.now()):{session:Session;check:SolveCheck}{
 const rt=createNetRuntime();const remaining:SolveCheck['remaining']=[];
 for(const g of t.goals){try{const d=diagnoseGoal(b,rt,g);if(!d.ok)remaining.push({goal:d.label,why:d.faults[0]?.title??d.summary});}catch(e){remaining.push({goal:JSON.stringify(g),why:(e as Error).message});}}
 if(t.expect){try{const x=t.expect.check(b);if(!x.ok)remaining.push({goal:t.expect.label,why:x.why});}catch(e){remaining.push({goal:t.expect.label,why:(e as Error).message});}}
 for(const f of protoIds(b,t,true))if(!(s.protoBase??[]).includes(f.id))remaining.push({goal:areaLabel[f.area],why:f.title});
 const live=new Set(liveFaults(b).map(f=>f.id)); /* a config fault undone by hand counts as fixed (B3) */const hardware=t.faults.filter((f):f is CatalogFault=>f.kind==='catalog'&&live.has(faultIds[f.id]??'')).map(f=>catalogEntry(f.cause).title);
 const fixed=t.faults.filter(f=>f.kind==='catalog'?!live.has(faultIds[f.id]??''):remaining.length===0).map(f=>f.id);
 const solved=!remaining.length&&!hardware.length;
 return {session:{...s,fixed,...(solved&&!s.fixedAt?{fixedAt:now}:{})},check:{solved,remaining,hardware}};
}

// ------------------------------------------------------------------------------------------------ coach (Socratic)
/** The coach's questions for a ticket, in methodology order. Answers are worked out from the ticket and the live board. */
export function coachQuestions(t:Ticket,b:Board):CoachQuestion[]{
 const f=t.faults[0],first=dev(b,t.start[0]),start=t.start.map(id=>dev(b,id)?.name??id);
 const layer=f.kind==='config'?f.layer:(catalogEntry(f.cause).layer||1);
 const L=['Layer 1 — cables, light, power, port status','Layer 2 — VLANs, trunks, spanning tree','Layer 3 — addresses, gateways, routes','Layer 7 — DHCP, DNS, services'];const li=layer<=1?0:layer===2?1:layer<=4?2:3;
 const proveDev=f.kind==='config'?dev(b,f.device):undefined;
 const proofs=f.kind==='config'&&f.proofLines?.length?f.proofLines.slice(0,1):f.kind==='config'&&proveDev?f.proveWith.flatMap(i=>{try{return verifyFor(proveDev,i,f.port?{port:f.port}:{});}catch{return [];}}).slice(0,1):[];
 const detect=f.kind==='catalog'?(()=>{try{return detectFor(b,{cause:f.cause,target:f.target(b)}).commands.slice(0,1);}catch{return [];}})():[];
 const proof=(proofs[0]??detect[0]??'show ip interface brief').replace(/<if>/g,'the interface');
 const wrongProofs=['show clock','show version','show users'];
 const qs:CoachQuestion[]=[
  {id:'scope',method:'scope',q:`Read the ticket again: "${t.symptom}" Who is affected?`,choices:['One device','A group (a floor, a VLAN, a site)','Everyone'],answer:t.scope==='one'?0:t.scope==='group'?1:2,why:METHODS.scope.tip},
  {id:'first-look',method:'bottom-up',q:`Where do you look first — and at which layer?`,choices:[`${start[0]}: link light and port status (layer 1)`,'The internet provider','The DNS server'],answer:0,why:METHODS['bottom-up'].tip},
  {id:'layer',method:'divide',q:`${first?.name??'The device'}'s link is lit. Which layer would you check next?`,choices:L,answer:li,why:'The evidence points there: '+(f.kind==='config'?f.rootCause:catalogEntry(f.cause).symptoms[0])+'.'},
  {id:'proof',method:'follow-path',q:'Which command would prove it?',choices:[proof,...wrongProofs].map((x,i,a)=>a[(i+t.id.length)%a.length]),answer:[proof,...wrongProofs].map((x,i,a)=>a[(i+t.id.length)%a.length]).indexOf(proof),why:'Prove the cause before you change anything — the output is your evidence for the review.'},
  {id:'fix-way',method:'one-change',q:'You think you found it. How do you fix it?',choices:['Change one thing, then re-test what the user reported','Reload every switch','Change everything that looks odd at once'],answer:0,why:METHODS['one-change'].tip},
 ];
 if(t.faults.length>1)qs.push({id:'more',method:'verify',q:'Service is back after your first fix. Are you done?',choices:['Yes — close the ticket','No — re-test the redundancy and look for a second cause'],answer:1,why:t.lesson});
 return qs;
}
export function answerCoach(s:Session,q:CoachQuestion,choice:number):{session:Session;ok:boolean;feedback:string}{
 const ok=choice===q.answer;return {session:{...s,coach:{...s.coach,[q.id]:choice}},ok,feedback:ok?`Yes. ${q.why}`:`Think again: ${METHODS[q.method].tip}`};
}
/** Hint ladder: 1 = method nudge, 2 = where and which layer, 3 = the answer (root cause + fix). Each hint costs score. */
export function hint(t:Ticket,b:Board,s:Session,level:LearnerLevel='beginner'):{session:Session;level:1|2|3;text:string}{
 const n=Math.min(3,s.hints+1) as 1|2|3,f=t.faults.find(x=>!s.identified.includes(x.id))??t.faults[0];
 const where=f.kind==='config'?`${dev(b,f.device)?.name??f.device}${f.port?` ${portDisplayName(dev(b,f.device)!,f.port)}`:''}`:catalogEntry(f.cause).needs==='cable'?'the fiber uplink':(()=>{const tg=f.target(b);const d=tg.device?dev(b,tg.device):undefined;return d?.name??'the start device';})();
 const layer=f.kind==='config'?f.layer:(catalogEntry(f.cause).layer||1);
 const text=n===1?METHODS[t.scope==='one'?'bottom-up':'divide'].tip:n===2?`Look at ${where}, layer ${layer}.`:`${faultTitle(f)}. ${f.kind==='config'?vendorize(f.rootCause,dev(b,f.device)):catalogEntry(f.cause).rootCause}${level==='expert'&&f.kind==='catalog'?` Fix: ${catalogEntry(f.cause).fix}`:''}`;
 return {session:{...s,hints:n},level:n,text};
}

// ------------------------------------------------------------------------------------------------ score
export type Score={total:number;identifyS?:number;fixS?:number;hints:number;commands:number;collateral:string[];wrong:number;stars:0|1|2|3;
 parts:{label:string;points:number}[]};
/** Changes outside what the faults touched (devices/cables modified by the learner that did not need to change). */
export function collateralChanges(s:Session,b:Board):string[]{
 const out:string[]=[];const inScope=(k:string)=>s.scope.devices.some(d=>k===`d:${d}`)||s.scope.cables.some(c=>k===`c:${c}`);
 for(const d of b.devices){const k=`d:${d.id}`;if(s.baseline[k]!==undefined&&s.baseline[k]!==sig(d)&&!inScope(k))out.push(d.name);}
 for(const c of b.cables){const k=`c:${c.id}`;if(s.baseline[k]===undefined&&!s.scope.cables.includes(c.id))out.push(`new cable ${c.id}`);else if(s.baseline[k]!==sig(c)&&!inScope(k))out.push(`cable ${c.id}`);}
 return out;
}
export function scoreSession(t:Ticket,s:Session,b:Board):Score{
 const idS=s.identifiedAt?Math.round((s.identifiedAt-s.startedAt)/1000):undefined,fxS=s.fixedAt?Math.round((s.fixedAt-s.startedAt)/1000):undefined,par=t.parMinutes*60;
 const coll=collateralChanges(s,b);const parts:{label:string;points:number}[]=[];
 parts.push({label:'Ticket solved',points:s.fixedAt?400:0});
 if(idS!==undefined)parts.push({label:`Root cause in ${Math.round(idS/60*10)/10} min (par ${t.parMinutes})`,points:Math.round(200*Math.max(0,Math.min(1,1.5-idS/par)))});
 if(fxS!==undefined)parts.push({label:`Fixed in ${Math.round(fxS/60*10)/10} min`,points:Math.round(200*Math.max(0,Math.min(1,1.5-fxS/(par*1.3))))});
 const coachOk=Object.keys(s.coach).length;if(coachOk)parts.push({label:'Methodology questions answered',points:Math.min(100,coachOk*20)});
 if(s.hints)parts.push({label:`${s.hints} hint${s.hints===1?'':'s'}`,points:-[0,40,90,200][s.hints]});
 if(s.wrongGuesses)parts.push({label:`${s.wrongGuesses} wrong guess${s.wrongGuesses===1?'':'es'}`,points:-30*s.wrongGuesses});
 const badRep=s.repairs.filter(r=>!r.ok).length;if(badRep)parts.push({label:`${badRep} unnecessary repair${badRep===1?'':'s'}`,points:-40*badRep});
 if(coll.length)parts.push({label:`${coll.length} change${coll.length===1?'':'s'} outside the fault`,points:-50*coll.length});
 const lean=s.commands.length<=Math.max(6,t.faults.length*5);parts.push({label:`${s.commands.length} command${s.commands.length===1?'':'s'}${lean?' — efficient':''}`,points:lean?60:Math.max(-60,60-5*(s.commands.length-6))});
 const total=Math.max(0,parts.reduce((a,p)=>a+p.points,0));const stars=(!s.fixedAt?0:total>=800?3:total>=550?2:1) as Score['stars'];
 return {total,...(idS!==undefined?{identifyS:idS}:{}),...(fxS!==undefined?{fixS:fxS}:{}),hints:s.hints,commands:s.commands.length,collateral:coll,wrong:s.wrongGuesses,stars,parts};
}

// ------------------------------------------------------------------------------------------------ post-incident review
export type Review={ticket:string;title:string;rootCauses:{title:string;layer:number;explanation:string}[];
 evidence:string[];proofCommands:{device:string;lines:string[]}[];fixCommands:{device:string;label:string;lines:string[]}[];
 proPath:string[];yourPath:string[];fasterTips:string[];lesson:string;score:Score};
/** The review after a ticket: root cause(s), the chain of evidence, commands that prove and fix it (per vendor), what a
    pro would have done, and how the learner's run compares. `broken` is the board as the ticket started. */
export function review(t:Ticket,broken:Board,end:Board,s:Session,level:LearnerLevel='beginner',trail?:Evidence[]):Review{
 const rt=createNetRuntime();const evidence:string[]=[];
 for(const g of t.goals){try{const d=diagnoseGoal(broken,rt,g);evidence.push(`Expected: ${d.label} — ${d.ok?'worked':'failed'}`);for(const f of d.faults.slice(0,2))evidence.push(...f.evidence.slice(0,2).map(e=>`${f.title}: ${e}`));if(d.path?.length)evidence.push(`Path: ${dedupePath(d.path.map(p=>broken.devices.find(x=>x.id===p.device)?.name??p.device),{ok:d.ok,dest:destName(broken,g)})}`);}catch{/* skip */}}
 for(const e of incidentEvents(broken,4))evidence.push(`Log on ${e.device}: ${e.text}`);
 const seenEv=new Set<string>();for(let i=evidence.length-1;i>=0;i--){const k=evidence[i];if(seenEv.has(k))evidence.splice(i,1);else seenEv.add(k);}
 const rootCauses=t.faults.map(f=>f.kind==='config'?{title:f.title,layer:f.layer,explanation:vendorize(f.rootCause,dev(broken,f.device))}:{title:catalogEntry(f.cause).title,layer:catalogEntry(f.cause).layer||1,explanation:level==='beginner'?catalogEntry(f.cause).symptoms.join('; '):catalogEntry(f.cause).rootCause});
 const proofCommands=t.faults.flatMap(f=>{if(f.kind==='config'){const d=dev(broken,f.proveOn??f.device);if(!d)return [];if(f.proofLines?.length)return [{device:d.name,lines:f.proofLines}];const lines=f.proveWith.flatMap(i=>{try{return verifyFor(d,i,f.port?{port:f.port}:{});}catch{return [];}});return [{device:d.name,lines:lines.length?lines:[`Open ${d.name}'s configuration and look for: ${f.title.toLowerCase()}`]}];}
  try{const tg=f.target(broken);const r=detectFor(broken,{cause:f.cause,target:tg});const d=tg.device?dev(broken,tg.device):tg.cable?dev(broken,broken.cables.find(c=>c.id===tg.cable)?.a.device??''):undefined;const pn=tg.device&&tg.port&&d?portDisplayName(d,tg.port,'cli'):tg.cable&&d?portDisplayName(d,(()=>{const c=broken.cables.find(x=>x.id===tg.cable)!;return c.a.device===d.id?c.a.port:c.b.port;})(),'cli'):'';const sub=(x:string)=>pn?x.replace(/<(if|interface)>/g,pn):x;return [{device:d?.name??'the device',lines:[...r.commands.map(sub),...r.realGear.map(x=>`${sub(x)}   (on real gear)`)]}];}catch{return [];}});
 const fixCommands=t.faults.flatMap(f=>{if(f.kind==='catalog')return [{device:'',label:repairFor(f.cause),lines:[catalogEntry(f.cause).fix]}];const d=dev(broken,f.device);if(!d)return [];
  try{const r=commandsFor(d,f.fix.intent,(f.fix.params??{}) as never);return [{device:d.name,label:f.fix.label,lines:r.kind==='cli'?r.lines:r.kind==='gui'?r.steps:[f.fix.label]}];}catch{return [{device:d.name,label:f.fix.label,lines:[]}];}});
 const proPath=[`Scope it: ${t.scope==='one'?'one device':t.scope==='group'?'one group':'everyone'} — what do they share?`,...t.start.slice(0,2).map(id=>`Check ${dev(broken,id)?.name??id}: link, port status, VLAN, address`),
  ...proofCommands.map(p=>`Prove it on ${p.device}: ${p.lines[0]??''}`),...fixCommands.map(f=>`Fix${f.device?` on ${f.device}`:''}: ${f.label}`),'Re-test what the user reported'+(t.faults.length>1||/redundan|backup/i.test(t.lesson)?', then fail the primary to test the backup':'')];
 const yourPath=s.commands.slice(0,12).map(c=>`${dev(end,c.device)?.name??c.device}: ${maskSecrets(c.line,broken)}`);
 const sc=scoreSession(t,s,end);const tips:string[]=[];
 if(s.hints>=2)tips.push('Next time, try the coach\'s layer question before taking the answer hint.');
 if(sc.collateral.length)tips.push(`You changed ${sc.collateral.slice(0,3).join(', ')} — outside the fault. Change one thing at a time and undo what did not help.`);
 if(s.commands.length>Math.max(10,t.faults.length*6))tips.push('Fewer, targeted show commands: decide what would prove your theory, run that, then act.');
 if(s.wrongGuesses)tips.push('Name a cause only when a command output supports it — guesses cost time in a real outage.');
 if(!s.commands.some(c=>/^(show|display|get|diagnose|ping|traceroute|tracert)/i.test(c.line.trim())))tips.push('Collect evidence first: a show command or a ping before any change.');
 if(sc.identifyS!==undefined&&sc.identifyS>t.parMinutes*60)tips.push(`A pro finds this in ~${t.parMinutes} min by starting at ${dev(broken,t.start[0])?.name??t.start[0]} and working bottom-up.`);
 if(!tips.length)tips.push('That is how a pro does it: scope, evidence, one change, re-test.');
 const tti=trail&&INC.has(t.id)?identifyTimes(t.id,trail,s.startedAt):[];for(const x of tti)if(x.elapsedS!==undefined)tips.unshift(`You had evidence for "${x.fault.rootCause.split(/[;—]/)[0]}" after ${Math.round(x.elapsedS/6)/10} min${x.why?` — ${x.why}`:''}.`);
 const mask=(x:string)=>maskSecrets(x,broken);
 for(const c of proofCommands)c.lines=c.lines.map(mask);for(const c of fixCommands)c.lines=c.lines.map(mask);
 return {ticket:t.id,title:t.title,rootCauses,evidence:evidence.slice(0,10).map(mask),proofCommands,fixCommands,proPath,yourPath,fasterTips:tips,lesson:t.lesson,score:sc};
}

/** A path for the review: consecutive repeats collapsed. A device seen again is a loop only when the destination was not
    reached before it (and the expectation failed); after the destination it is the reply coming back ("(and back)"). */
export function dedupePath(names:string[],o:{ok?:boolean;dest?:string}={}):string{
 // several attempts (one per ping) repeat the same out-and-back trip: keep the first one
 const again=names.indexOf(names[0],1);if(again>0){const one=names.slice(0,again+1);let same=true;for(let i=again;i<names.length;i++)if(names[i]!==one[(i-again)%again])same=false;if(same)names=one;}
 const out:string[]=[];let reached=false;
 for(let j=0;j<names.length;j++){const n=names[j];if(out[out.length-1]===n)continue;if(o.dest&&n===o.dest)reached=true;
  if(out.includes(n)){if(reached||o.ok)return `${out.join(' → ')} (and back)`;
   // retracing toward the source is the error/reply coming back (e.g. an ICMP unreachable), not a loop
   const k=out.indexOf(n),rest=names.slice(j+1).filter((x,i,a)=>a[i-1]!==x),back=out.slice(0,k).reverse();
   if(rest.every((x,i)=>back[i]===x))return `${out.join(' → ')} (stops at ${out[out.length-1]}; the error goes back to ${out[0]})`;
   out.push(n);return `${out.join(' → ')} (loops back to ${n})`;}out.push(n);}
 return out.join(' → ');
}
/** The device a goal is trying to reach (for path rendering). */
function destName(b:Board,g:Goal):string|undefined{const x=g as {kind:string;to?:string|{ip:string}};
 if(x.kind==='internet')return b.devices.find(d=>/internet/i.test(d.name))?.name;
 if(x.kind!=='reach'||!x.to)return;if(typeof x.to==='string')return dev(b,x.to)?.name;const ip=x.to.ip;
 return b.devices.find(d=>{const n=d.net as {host?:{ip?:string};lease?:{ip?:string};ifaces?:Record<string,{ip?:string}>;svis?:Record<string,{ip?:string}>}|undefined;return n?.host?.ip===ip||n?.lease?.ip===ip||Object.values(n?.ifaces??{}).some(i=>i?.ip===ip)||Object.values(n?.svis??{}).some(i=>i?.ip===ip);})?.name;}

// ------------------------------------------------------------------------------------------------ journal, spaced repetition, XP
export type JournalEntry={id:string;ticket:string;at:number;lesson:string;mine?:string;causes:string[];mistakes:string[];box:number;due:number};
export type AcademyProgress={runs:{ticket:string;at:number;score:number;stars:number;hints:number;timeS?:number}[];journal:JournalEntry[];xp:number;badges:string[];streak:{days:number;last?:string}};
export const emptyAcademy=():AcademyProgress=>({runs:[],journal:[],xp:0,badges:[],streak:{days:0}});
const DAY=86400000,BOXES=[1,3,7,14,30];
/** XP for a ticket you gave up on: you still read the review. */
export const PARTICIPATION_XP=10;
const dayKey=(t:number)=>new Date(t).toISOString().slice(0,10);
export const LEVELS=[{xp:0,title:'Trainee'},{xp:500,title:'Technician'},{xp:1500,title:'Network engineer'},{xp:3500,title:'Senior engineer'},{xp:7000,title:'Expert troubleshooter'},{xp:12000,title:'Principal'}];
export const levelOf=(xp:number)=>{let i=0;for(let k=0;k<LEVELS.length;k++)if(xp>=LEVELS[k].xp)i=k;return {...LEVELS[i],n:i+1,next:LEVELS[i+1]};};
export const BADGES:Record<string,{title:string;how:string}>={
 'first-fix':{title:'First fix',how:'Solve your first ticket.'},'no-hints':{title:'Unassisted',how:'Solve a ticket without hints.'},'speedrun':{title:'Fast hands',how:'Solve a ticket in under half its par time.'},
 'clean':{title:'Surgical',how:'Solve a ticket with no collateral changes.'},'bottom-up':{title:'Bottom-up',how:'Answer every methodology question right.'},'multi':{title:'Two at once',how:'Solve a multi-fault ticket.'},
 'expert':{title:'Expert tier',how:'Solve an expert ticket.'},'streak-3':{title:'Three-day streak',how:'Train three days in a row.'},'streak-7':{title:'Week of practice',how:'Train seven days in a row.'},'journal-5':{title:'Learner',how:'Keep five lessons in your journal.'},
};
/** Record a finished ticket: XP, streak, badges, journal entry (with the learner's own lesson if given). */
export function completeTicket(p:AcademyProgress,t:Ticket,s:Session,sc:Score,o:{now?:number;mine?:string;questions?:CoachQuestion[]}={}):{progress:AcademyProgress;earned:string[];levelUp?:string}{
 const now=o.now??Date.now();const before=levelOf(p.xp);const day=dayKey(now),y=dayKey(now-DAY);
 /* giving up (not solved) records the lesson for spaced repetition and a tiny participation amount — no streak, no badges */
 const solved=Boolean(s.fixedAt);
 const streak=!solved?p.streak:p.streak.last===day?p.streak:{days:p.streak.last===y?p.streak.days+1:1,last:day};
 const mistakes=[...(s.hints>=3?['needed the answer']:[]),...(s.wrongGuesses?['guessed before proving']:[]),...(sc.collateral.length?['changed things outside the fault']:[])];
 const entry:JournalEntry={id:`${t.id}:${now}`,ticket:t.id,at:now,lesson:t.lesson,...(o.mine?{mine:o.mine.trim().slice(0,400)}:{}),causes:t.faults.map(faultTitle),mistakes,box:mistakes.length||!s.fixedAt?0:1,due:now+(mistakes.length||!s.fixedAt?BOXES[0]:BOXES[1])*DAY};
 const runs=[...p.runs,{ticket:t.id,at:now,score:sc.total,stars:sc.stars,hints:s.hints,...(sc.fixS!==undefined?{timeS:sc.fixS}:{})}];
 const earned:string[]=[];const add=(k:string,c:boolean)=>{if(solved&&c&&!p.badges.includes(k)&&!earned.includes(k))earned.push(k);};
 add('first-fix',Boolean(s.fixedAt));add('no-hints',Boolean(s.fixedAt)&&s.hints===0);add('speedrun',sc.fixS!==undefined&&sc.fixS<t.parMinutes*30);add('clean',Boolean(s.fixedAt)&&!sc.collateral.length);
 add('bottom-up',Boolean(o.questions?.length)&&o.questions!.every(q=>s.coach[q.id]===q.answer));add('multi',Boolean(s.fixedAt)&&t.faults.length>1);add('expert',Boolean(s.fixedAt)&&t.tier==='expert');
 add('streak-3',streak.days>=3);add('streak-7',streak.days>=7);add('journal-5',p.journal.length+1>=5);
 const xp=p.xp+(solved?sc.total+earned.length*100:PARTICIPATION_XP);const after=levelOf(xp);
 return {progress:{...p,runs,journal:[...p.journal,entry],xp,badges:[...p.badges,...earned],streak},earned,...(after.n>before.n?{levelUp:after.title}:{})};
}
/** Add the learner's own words to a saved journal entry (the run is recorded when the ticket ends). */
export function setJournalNote(p:AcademyProgress,entryId:string,mine:string):AcademyProgress{return {...p,journal:p.journal.map(e=>e.id===entryId?{...e,mine:mine.trim().slice(0,400)}:e)};}
export type QuickDrill={entry:string;ticket:string;q:string;choices:string[];answer:number;explain:string};
/** Past lessons that are due again (Leitner boxes 1/3/7/14/30 days), as one-question drills. */
export function dueDrills(p:AcademyProgress,now=Date.now(),max=3):QuickDrill[]{
 return p.journal.filter(e=>e.due<=now).sort((a,z)=>a.due-z.due).slice(0,max).flatMap(e=>{const t=ticket(e.ticket);if(!t)return [];const ch=causeChoices(t,e.box+1).slice(0,4);const real=e.causes.find(c=>ch.includes(c))??e.causes[0];
  const choices=ch.includes(real)?ch:[real,...ch.slice(0,3)];return [{entry:e.id,ticket:t.id,q:`Quick drill — "${t.symptom}" What is the most likely cause?`,choices,answer:choices.indexOf(real),explain:e.lesson}];});
}
/** Answer a quick drill: right moves the lesson to a longer interval, wrong brings it back tomorrow. */
export function answerDrill(p:AcademyProgress,d:QuickDrill,choice:number,now=Date.now()):AcademyProgress{
 const ok=choice===d.answer;return {...p,xp:p.xp+(ok?25:0),journal:p.journal.map(e=>{if(e.id!==d.entry)return e;const box=ok?Math.min(BOXES.length-1,e.box+1):0;return {...e,box,due:now+BOXES[box]*DAY};})};
}
/** Recommend the next ticket: the lowest tier not yet solved with 2+ stars, then due reviews. */
export function nextTicket(p:AcademyProgress):Ticket{
 const best=(id:string)=>Math.max(0,...p.runs.filter(r=>r.ticket===id).map(r=>r.stars));
 for(const tier of ['beginner','intermediate','advanced','expert'] as Tier[]){const t=ticketsByTier(tier).find(x=>best(x.id)<2);if(t)return t;}
 return TICKETS.reduce((a,t)=>best(t.id)<best(a.id)?t:a,TICKETS[0]);
}

// ================================================================================================ generated incidents (engine)
/* Beyond the curated tickets: src/net/incident.ts makeIncident plants faults on any working board (a planner scenario or
   the learner's own network) and writes the ticket. These helpers adapt it to the Academy: the same session, scoring,
   coach, review and journal; the event stream (rt.events) as evidence; time-to-identify from the learner's trail. */
import {makeIncident,scoreIncident,timeToIdentify,incidentAt,type Incident,type Evidence,type Difficulty} from '../net/incident.ts';
export type {Incident,Evidence};
const DIFF:Record<Tier,Difficulty>={beginner:'easy',intermediate:'medium',advanced:'hard',expert:'hard'};
const INC=new Map<string,Incident>(),GEN=new Map<string,Ticket>();
/** Make a ticket from an engine incident (on a scenario or on any board). The incident is kept so solving and the review
    can use its truth; `ticket(id)` finds it like a curated one. */
export function generateTicket(o:{tier?:Tier;scenario?:ScenarioId;board?:Board;domain?:import('../net/incident.ts').Domain;seed?:number}={}):{ticket:Ticket;incident:Incident}|undefined{
 const tier=o.tier??'intermediate',scen=o.scenario??(tier==='expert'||tier==='advanced'?'dual-isp-campus':'small-office');
 const base=o.board??planScenario(scen).board;const inc=makeIncident(base,{difficulty:DIFF[tier],...(o.domain?{domain:o.domain}:{}),seed:o.seed??1});if(!inc)return undefined;
 const faults:TicketFault[]=inc.truth.map(f=>({kind:'config',id:f.id,title:f.rootCause.split(/[;—]/)[0].trim(),layer:(f.layer||1) as Layer,device:f.device,...(f.port?{port:f.port}:{}),
  break:b=>b,rootCause:f.rootCause,proveWith:f.fix.intents.map(i=>i.intent).slice(0,1),fix:{intent:f.fix.intents[0]?.intent??'',params:(f.fix.intents[0]?.params??{}) as Record<string,unknown>,label:f.fix.label}}));
 const others=TICKETS.flatMap(t=>t.distractors);
 const t:Ticket={id:inc.id,tier,title:inc.ticket.title,symptom:inc.ticket.body,reporter:inc.ticket.reporter,scenario:scen,scope:inc.ticket.affected.length>2?'everyone':inc.ticket.affected.length>1?'group':'one',
  faults,goals:inc.goals.map(g=>g.goal),start:[...new Set(inc.truth.map(f=>f.device))].slice(0,2),parMinutes:tier==='beginner'?5:tier==='intermediate'?8:tier==='advanced'?12:18,
  lesson:inc.hints[0]??'Scope, evidence, one change, re-test.',distractors:[0,1,2].map(i=>others[(inc.seed*7+i*13)%others.length])};
 INC.set(t.id,inc);GEN.set(t.id,t);return {ticket:t,incident:inc};
}
export const incidentOf=(id:string)=>INC.get(id);
/** Start a generated ticket: the incident's board is already broken (no re-planning). */
export function startGenerated(g:{ticket:Ticket;incident:Incident},now=Date.now()):{board:Board;session:Session;faultIds:Record<string,string>}{
 const b={...g.incident.board,netFaults:faultsOf(g.incident.board).map(f=>({...f,hidden:true}))} as Board;
 const devs=[...new Set(g.incident.truth.map(f=>f.device))];const baseline=Object.fromEntries([...b.devices.map(d=>[`d:${d.id}`,sig(d)]),...b.cables.map(c=>[`c:${c.id}`,sig(c)])]);
 return {board:b,faultIds:{},session:{ticket:g.ticket.id,startedAt:now,hints:0,coach:{},commands:[],wrongGuesses:0,repairs:[],identified:[],fixed:[],scope:{devices:devs,cables:[]},baseline,seed:g.incident.seed}};
}
/** Solved check for a generated ticket (the engine's scoreIncident: every expectation passes, no planted fault remains). */
export function checkGenerated(id:string,b:Board,s:Session,now=Date.now()):{session:Session;check:SolveCheck}{
 const inc=INC.get(id);if(!inc)return {session:s,check:{solved:false,remaining:[{goal:'',why:'Unknown incident'}],hardware:[]}};
 const r=scoreIncident(inc,b);const remaining=r.solved?[]:inc.goals.filter(g=>{try{return !diagnoseGoal(b,createNetRuntime(),g.goal).ok;}catch{return true;}}).map(g=>({goal:g.label,why:'still failing'}));
 return {session:{...s,fixed:r.solved?inc.truth.map(f=>f.id):[],...(r.solved&&!s.fixedAt?{fixedAt:now}:{})},check:{solved:r.solved,remaining,hardware:r.remaining.map(f=>f.rootCause)}};
}
/** The board as it looks at a moment of an intermittent incident (faults outside their window are inactive). */
export const generatedAt=(id:string,tS:number,loadPct=0)=>{const inc=INC.get(id);return inc?incidentAt(inc,tS,loadPct):undefined;};
/** Evidence trail from the session (commands typed) plus the event stream (rt.events) — input for timeToIdentify. */
export function evidenceTrail(s:Session,b:Board,cmdOutputs:{device:string;line:string;output:string;t:number}[]=[]):Evidence[]{
 const events:(Evidence&{mnemonic?:string})[]=[];
 try{const rt=createNetRuntime() as {events?:(b:Board)=>{t:number;device:string;port?:string;text:string;mnemonic?:string}[]};for(const e of rt.events?.(b)??[])events.push({t:s.startedAt+e.t,source:'event',device:e.device,...(e.port?{port:e.port}:{}),text:e.text,...(e.mnemonic?{mnemonic:e.mnemonic}:{})});}catch{/* no events */}
 // console output: drop log lines the console echoed that duplicate an event (same device + mnemonic + port, within a few seconds)
 const cli:Evidence[]=cmdOutputs.map(c=>({t:c.t,source:'cli' as const,device:c.device,text:`${c.line}\n${dropEchoes(c.output,c.device,c.t,events)}`}));
 return [...cli,...events.map(({mnemonic:_m,...e})=>e)].sort((a,z)=>a.t-z.t);
}
/** Mnemonic (FACILITY-SEV-NAME) and port of a log line, for matching console echoes to events. */
export function logKey(line:string):{mnemonic?:string;port?:string}{
 const m=/%([A-Z0-9_]+-[0-7]-[A-Z0-9_]+)/.exec(line)?.[1];const p=/\b(?:Interface |on |port )?((?:Gi|Te|Twe|Fo|Hu|Et|Ethernet|GigabitEthernet|TenGigabitEthernet|FastEthernet|ge-|xe-|et-|swp|Vlan|Port-channel|Po)[\w/.:-]*\d)/i.exec(line)?.[1];
 return {...(m?{mnemonic:m}:{}),...(p?{port:p.replace(/[,.]$/,'')}:{})};
}
const normPort=(p?:string)=>(p??'').toLowerCase().replace(/^gigabitethernet/,'gi').replace(/^tengigabitethernet/,'te').replace(/^fastethernet/,'fa').replace(/^ethernet/,'eth').replace(/^port-channel/,'po');
/** Remove console log lines that an event already reports (same device, mnemonic and port within `windowMs`). */
export function dropEchoes(output:string,device:string,t:number,events:{device?:string;t:number;port?:string;text:string;mnemonic?:string}[],windowMs=5000):string{
 return output.split('\n').filter(line=>{const k=logKey(line);if(!k.mnemonic)return true;
  return !events.some(e=>e.device===device&&Math.abs(e.t-t)<=windowMs&&(e.mnemonic??logKey(e.text).mnemonic)===k.mnemonic&&normPort(e.port??logKey(e.text).port)===normPort(k.port));}).join('\n');
}
/** Events a learner can read as evidence on a broken board (each with its explanation key line). */
export function incidentEvents(b:Board,max=12):{device:string;port?:string;text:string;message:string}[]{
 try{const rt=createNetRuntime() as {events?:(b:Board)=>{device:string;deviceName:string;port?:string;text:string;message:string}[]};return (rt.events?.(b)??[]).slice(-max).map(e=>({device:e.deviceName,...(e.port?{port:e.port}:{}),text:e.text,message:e.message}));}catch{return [];}
}
/** Time-to-identify per root cause for the review (generated tickets), from the learner's evidence trail. */
export function identifyTimes(id:string,trail:Evidence[],startT:number){const inc=INC.get(id);return inc?timeToIdentify(inc,trail,startT):[];}
