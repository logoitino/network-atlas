/* Scenario: enterprise BGP traffic engineering (v45).

   AS 65010 is dual-homed to two providers. Outbound, everything prefers ISP-A (local-preference 200 on what EDGE-A
   learns) and fails over to ISP-B. Inbound, EDGE-B prepends the AS twice and sends a higher MED towards ISP-B, so the
   rest of the internet (INET, a third AS that peers with both providers) comes in through ISP-A. Inside, two route
   reflectors carry every eBGP route to the edges and the core: nobody peers with anybody else directly.

     INET (AS 64999, 8.8.8.8) ── ISP-A (64501) ── EDGE-A ── RR-1
                             └─ ISP-B (64502) ── EDGE-B ── RR-2
                                ISP-A ⇄ ISP-B      EDGE-A / EDGE-B ── CORE-1 ── HOST-1 (203.0.113.10)

   The enterprise LAN is the public block itself (203.0.113.0/24), so inbound traffic engineering is visible without NAT.
   Every router is configured by typing IOS-XE through the lab's CLI (typeConfig), so the design is exactly what the CLI
   stores and the guide's replay rebuilds it line for line.

   Stable names: ISP-A, ISP-B, INET, EDGE-A, EDGE-B, RR-1, RR-2, CORE-1, HOST-1. */
import type {PlanRequest} from '../types.ts';
import type {Board} from '../../board.ts';
import type {Check} from '../verify.ts';
import {Kit} from '../kit.ts';
import {draft,mk,typeConfig,ifName,resetP2p,type Draft,type M} from './common.ts';
import {configure,ROUTED_MODEL,type Vendor,type BgpNbr} from './dialect.ts';
import {createNetRuntime} from '../../net/engine.ts';

const RTR:M={kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300-2N2S-4T2X'};
const CORE:M={kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300-2N2S-4T2X'};
const PC:M={kind:'workstation',modelKey:'optiplex-7010t',label:'Dell OptiPlex 7010 Tower'};
export const OUR_AS=65010,AS_A=64501,AS_B=64502,AS_INET=64999,LAN='203.0.113.0';
const LO:Record<string,string>={'EDGE-A':'10.255.0.1','EDGE-B':'10.255.0.2','RR-1':'10.255.0.11','RR-2':'10.255.0.12','CORE-1':'10.255.0.21'};

export function planBgpTe(req:PlanRequest):Draft&{extra:(b:Board)=>Check[]}{
 resetP2p();
 const k=new Kit(),dr=draft(k);
 const edgeRack=k.rack('Edge',{units:42}),coreRack=k.rack('Core',{units:42});
 const isp=(name:string,x:number)=>k.add('router',name,x,60,{...mk(RTR)});
 const ispA=isp('ISP-A',500),ispB=isp('ISP-B',1300),inet=k.add('router','INET',900,-120,{...mk(RTR)});
 // the enterprise routers follow the vendor (Cisco by default); the providers and the internet are always C8300s
 const V:Vendor=req.vendor==='arista'||req.vendor==='juniper'?req.vendor:'cisco',EM=ROUTED_MODEL[V];
 const ent=(name:string,x:number,y:number,rack:string)=>k.add(EM.kind,name,x,y,{modelKey:EM.modelKey,rack} as never);
 const edgeA=ent('EDGE-A',500,260,edgeRack),edgeB=ent('EDGE-B',1300,260,edgeRack);
 const core=ent('CORE-1',900,460,coreRack);
 const rr1=ent('RR-1',600,640,coreRack),rr2=ent('RR-2',1200,640,coreRack);
 const host=k.add('workstation','HOST-1',900,820,{...mk(PC),net:{host:{mode:'static',ip:'203.0.113.10',mask:'255.255.255.0',gateway:'203.0.113.1',dns:'8.8.8.8'}}});

 // every link is copper: the C8300's four RJ-45 ports and the C9300's access ports carry it all
 const L=(a:string,z:string)=>k.link(a,z,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});
 const lAI=L(ispA,inet),lBI=L(ispB,inet),lAB=L(ispA,ispB);
 const lEA=L(ispA,edgeA),lEB=L(ispB,edgeB);
 // the reflectors hang off the edges (one each), out of the forwarding path; the core is a router with the LAN on a port
 const lCA=L(core,edgeA),lCB=L(core,edgeB),lC1=L(edgeA,rr1),lC2=L(edgeB,rr2),lH=L(host,core);
 k.run('ISP-A / ISP-B','INET','cat6-ethernet','The two providers peer with each other and with a third AS standing in for the rest of the internet: inbound path choice is then something you can watch from outside.');
 k.run('EDGE-A / EDGE-B','CORE-1','cat6-ethernet','Each edge has one provider circuit and one link into the core; a route reflector hangs off each edge and carries no traffic.');

 const ifs=(id:string,rows:[port:string,ip:string,mask:string,desc:string][])=>rows.flatMap(([p,ip,m,desc])=>[`interface ${ifName(k,id,p)}`,`description ${desc}`,`ip address ${ip} ${m}`,'no shutdown','exit']);
 const M30='255.255.255.252',M32='255.255.255.255';
 const lo=(ip:string)=>['interface Loopback0',`ip address ${ip} ${M32}`,'exit'];

 // ── the providers and the internet
 typeConfig(k,inet,[...ifs(inet,[[lAI.pz,'100.64.1.2',M30,'to ISP-A'],[lBI.pz,'100.64.2.2',M30,'to ISP-B']]),'interface Loopback0','ip address 8.8.8.8 255.255.255.255','exit',
  `router bgp ${AS_INET}`,'bgp router-id 8.8.8.8',`neighbor 100.64.1.1 remote-as ${AS_A}`,`neighbor 100.64.2.1 remote-as ${AS_B}`,'network 8.8.8.8 mask 255.255.255.255',
  // its own link addresses too: a ping from INET is sourced from them, and the enterprise has to be able to answer
  'network 100.64.1.0 mask 255.255.255.252','network 100.64.2.0 mask 255.255.255.252','exit']);
 typeConfig(k,ispA,[...ifs(ispA,[[lAI.pa,'100.64.1.1',M30,'to INET'],[lAB.pa,'100.64.3.1',M30,'peering to ISP-B'],[lEA.pa,'192.0.2.1',M30,'customer AS 65010 (EDGE-A)']]),
  `router bgp ${AS_A}`,'bgp router-id 100.64.1.1',`neighbor 100.64.1.2 remote-as ${AS_INET}`,`neighbor 100.64.3.2 remote-as ${AS_B}`,`neighbor 192.0.2.2 remote-as ${OUR_AS}`,'exit']);
 typeConfig(k,ispB,[...ifs(ispB,[[lBI.pa,'100.64.2.1',M30,'to INET'],[lAB.pz,'100.64.3.2',M30,'peering to ISP-A'],[lEB.pa,'198.51.100.1',M30,'customer AS 65010 (EDGE-B)']]),
  `router bgp ${AS_B}`,'bgp router-id 100.64.2.1',`neighbor 100.64.2.2 remote-as ${AS_INET}`,`neighbor 100.64.3.1 remote-as ${AS_A}`,`neighbor 198.51.100.2 remote-as ${OUR_AS}`,'exit']);

 // ── inside: OSPF for loopbacks and links, iBGP to the route reflectors on loopbacks — one design, each vendor's CLI
 const RRS=[LO['RR-1'],LO['RR-2']];
 const toRR=(nhs:boolean):BgpNbr[]=>RRS.map(ip=>({ip,remoteAs:OUR_AS,updateSource:true,...(nhs?{nextHopSelf:true}:{})}));
 const net=(prefix:string,len:number)=>({prefix,len});
 // outbound TE: whatever ISP-A offers wins everywhere in the AS
 configure(k,edgeA,V,{loopback:LO['EDGE-A'],policies:[{name:'ISP-A-IN',localPref:200}],
  ifaces:[{port:lEA.pz,ip:'192.0.2.2',len:30,desc:'ISP-A circuit (AS 64501)'},{port:lCA.pz,ip:'10.0.1.2',len:30,desc:'to CORE-1'},{port:lC1.pa,ip:'10.0.3.1',len:30,desc:'to RR-1'}],
  ospf:{routerId:LO['EDGE-A'],networks:[net(LO['EDGE-A'],32),net('10.0.1.0',30),net('10.0.3.0',30)]},
  bgp:{asn:OUR_AS,routerId:LO['EDGE-A'],neighbors:[...toRR(true),{ip:'192.0.2.1',remoteAs:AS_A,policyIn:'ISP-A-IN'}],networks:[net(LAN,24)]}});
 // inbound TE: make the path through ISP-B look longer (and worse by MED) to the rest of the internet
 configure(k,edgeB,V,{loopback:LO['EDGE-B'],policies:[{name:'ISP-B-OUT',prepend:[OUR_AS,OUR_AS],med:200}],
  ifaces:[{port:lEB.pz,ip:'198.51.100.2',len:30,desc:'ISP-B circuit (AS 64502)'},{port:lCB.pz,ip:'10.0.2.2',len:30,desc:'to CORE-1'},{port:lC2.pa,ip:'10.0.4.1',len:30,desc:'to RR-2'}],
  ospf:{routerId:LO['EDGE-B'],networks:[net(LO['EDGE-B'],32),net('10.0.2.0',30),net('10.0.4.0',30)]},
  bgp:{asn:OUR_AS,routerId:LO['EDGE-B'],neighbors:[...toRR(true),{ip:'198.51.100.1',remoteAs:AS_B,policyOut:'ISP-B-OUT'}],networks:[net(LAN,24)]}});
 for(const [rr,name,link,lnet] of [[rr1,'RR-1',lC1,'10.0.3.0'],[rr2,'RR-2',lC2,'10.0.4.0']] as const){
  const me=LO[name],other=name==='RR-1'?LO['RR-2']:LO['RR-1'];
  configure(k,rr,V,{loopback:me,ifaces:[{port:link.pz,ip:lnet.replace(/0$/,'2'),len:30,desc:name==='RR-1'?'to EDGE-A':'to EDGE-B'}],
   ospf:{routerId:me,networks:[net(me,32),net(lnet,30)]},
   bgp:{asn:OUR_AS,routerId:me,clusterId:me,networks:[],
    neighbors:[...[LO['EDGE-A'],LO['EDGE-B'],LO['CORE-1']].map(ip=>({ip,remoteAs:OUR_AS,updateSource:true,rrClient:true})),{ip:other,remoteAs:OUR_AS,updateSource:true}]}});
 }
 // the core is an iBGP client too: it follows the AS's best path (next hop = an edge loopback, reached over OSPF), so
 // when ISP-A goes away it moves to EDGE-B with everyone else instead of sending traffic to an edge that lost its exit
 configure(k,core,V,{loopback:LO['CORE-1'],
  ifaces:[{port:lCA.pa,ip:'10.0.1.1',len:30,desc:'to EDGE-A'},{port:lCB.pa,ip:'10.0.2.1',len:30,desc:'to EDGE-B'},{port:lH.pz,ip:'203.0.113.1',len:24,desc:'enterprise LAN (public block)'}],
  ospf:{routerId:LO['CORE-1'],networks:[net(LO['CORE-1'],32),net('10.0.0.0',16),net('203.0.113.0',24)]},
  bgp:{asn:OUR_AS,routerId:LO['CORE-1'],neighbors:toRR(false),networks:[]}});

 for(const rk of k.b.racks)k.powerRack(rk.id);
 k.finishPower();k.opticItems();
 k.item('Provider / internet router','router',mk(RTR),3,'ISP-A, ISP-B and INET: two providers and a third AS that peers with both, so inbound path choice is visible from outside.');
 k.item('Edge router','router',mk(RTR),2,'One eBGP session to its provider, iBGP to both route reflectors with next-hop-self, and the TE policy (local-preference in, prepend + MED out).');
 k.item('Route reflector','router',mk(RTR),2,'Reflects every client\'s routes to the others, so the AS needs no full iBGP mesh; out of the forwarding path.');
 k.item('Core router','router',mk(CORE),1,'OSPF for the loopbacks, an iBGP client of both reflectors, and the gateway of the enterprise LAN on a routed port.');
 k.item('Test host','workstation',mk(PC),1,'203.0.113.10 on the enterprise LAN.');

 dr.title='Enterprise BGP traffic engineering';
 dr.summary=`AS ${OUR_AS} is dual-homed to two providers. Local-preference 200 on everything learned from ISP-A makes the whole AS leave by ISP-A; an AS-path prepend and a higher MED towards ISP-B make the rest of the internet come back by ISP-A too. Two route reflectors give every router the full table without an iBGP full mesh, and if ISP-A fails both directions move to ISP-B on their own.`;
 dr.topology='INET ⇄ ISP-A / ISP-B ⇄ EDGE-A / EDGE-B ⇄ CORE-1 ⇄ HOST-1; RR-1 off EDGE-A, RR-2 off EDGE-B';
 dr.vlans=[];
 dr.rationale.push(
  'Outbound traffic engineering is local: local-preference is shared across the AS by iBGP, so setting 200 on what EDGE-A hears from ISP-A is enough for every router — including EDGE-B — to prefer ISP-A.',
  'Inbound traffic engineering is a request to other people\'s routers: a longer AS path through ISP-B (prepend 65010 65010) is what INET compares first, and MED 200 is a tie-breaker ISP-B can use. Neither can be forced.',
  'Each reflector is its own cluster, identified by its own loopback (cluster-id 10.255.0.11 on RR-1, 10.255.0.12 on RR-2), so a client can tell which reflector a route came through and a reflected route still cannot loop. The edges use next-hop-self so the core can reach the next hop through OSPF instead of needing the provider link addresses.',
  'iBGP sessions run between loopbacks over OSPF: a single failed link inside the AS does not drop a BGP session.');
 dr.config.push(
  'EDGE-A: `route-map ISP-A-IN permit 10` / `set local-preference 200`, `neighbor 192.0.2.1 route-map ISP-A-IN in`, `network 203.0.113.0 mask 255.255.255.0`, `neighbor <RR> next-hop-self`.',
  'EDGE-B: `route-map ISP-B-OUT permit 10` / `set as-path prepend 65010 65010` / `set metric 200`, `neighbor 198.51.100.1 route-map ISP-B-OUT out`.',
  'RR-1 / RR-2: `bgp cluster-id <own loopback>` (10.255.0.11 / 10.255.0.12), `neighbor <client> route-reflector-client` for EDGE-A, EDGE-B and CORE-1, `update-source Loopback0` everywhere.',
  'CORE-1: OSPF area 0 for every loopback and link, the LAN gateway 203.0.113.1, and iBGP to both reflectors — so it follows the AS-wide best path, including after a failover.');
 dr.warnings.push('Inbound traffic engineering only works as far as other networks honour it: a provider that sets its own local-preference on customer routes will ignore the prepend. In this lab every AS uses default best-path rules.');
 dr.scale={maxUsers:0,uplinkGbps:1,oversubscription:'1 Gb/s provider circuits'};
 dr.probes.push(
  {label:'HOST-1 reaches the internet (8.8.8.8)',from:host,to:'8.8.8.8',expect:'reach'},
  {label:'INET reaches HOST-1 (the announced block)',from:inet,to:'203.0.113.10',expect:'reach'});
 const best=(b:Board,dev:string,prefix:string)=>{const t=createNetRuntime().bgpTable?.(b,dev)??[];return t.find(r=>r.prefix===prefix)?.paths.find(p=>p.best);};
 const id=(b:Board,n:string)=>b.devices.find(d=>d.name===n)?.id??'';
 const chk=(label:string,ok:boolean,detail:string):Check=>({label:ok?label:`${label} — ${detail}`,ok});
 const extra=(b:Board):Check[]=>{
  const eb=best(b,id(b,'EDGE-B'),'8.8.8.8'),inb=best(b,id(b,'INET'),LAN),rr=best(b,id(b,'CORE-1'),'8.8.8.8');
  return [
   chk('Outbound: EDGE-B prefers the path through EDGE-A (local-preference 200) over its own ISP-B session',Boolean(eb&&eb.ibgp&&eb.localPref===200),eb?`best via ${eb.nextHop}, LP ${eb.localPref}, ${eb.ibgp?'iBGP':'eBGP'}`:'no route to 8.8.8.8'),
   chk('Inbound: INET reaches 203.0.113.0/24 through ISP-A (the ISP-B path is prepended)',Boolean(inb&&inb.asPath[0]===AS_A),inb?`AS path ${inb.asPath.join(' ')}`:'no route to the enterprise block'),
   chk('Route reflection: CORE-1 learns 8.8.8.8 from a reflector (originator and cluster list set)',Boolean(rr&&rr.ibgp&&(rr.originator||rr.clusterList?.length)),rr?`originator ${rr.originator??'none'}, cluster ${rr.clusterList?.join(',')||'none'}`:'no route to 8.8.8.8')];};
 return Object.assign(dr,{extra});
}
export const BGP_TE_DEVICES=['ISP-A','ISP-B','INET','EDGE-A','EDGE-B','RR-1','RR-2','CORE-1','HOST-1'] as const;
