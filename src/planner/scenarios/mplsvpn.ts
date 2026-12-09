/* Scenario: service-provider MPLS L3VPN (v45).

   One provider core (PE-1 ─ P-1 ─ PE-2) carries two customers, RED and BLUE, two sites each. Both customers number their
   sites the same way — 10.1.0.0/24 at site 1, 10.2.0.0/24 at site 2 — and even their PE–CE links overlap. A VRF per
   customer on each PE keeps the tables apart; the route distinguisher keeps the two 10.2.0.0/24 routes distinct in MP-BGP,
   and the route target decides which VRF imports which routes. P-1 only swaps labels: it never learns a customer route.

     RED-PC-1 ─ RED-CE-1 ─┐                       ┌─ RED-CE-2 ─ RED-PC-2
                          PE-1 ── P-1 ── PE-2
     BLUE-PC-1 ─ BLUE-CE-1┘   (OSPF + LDP core)   └─ BLUE-CE-2 ─ BLUE-PC-2

   Everything is typed as IOS-XE through the lab's CLI (typeConfig), so the guide's replay rebuilds it line for line.
   Stable names: PE-1, P-1, PE-2, RED-CE-1, RED-CE-2, BLUE-CE-1, BLUE-CE-2, RED-PC-1, RED-PC-2, BLUE-PC-1, BLUE-PC-2. */
import type {PlanRequest} from '../types.ts';
import type {Board} from '../../board.ts';
import type {Check} from '../verify.ts';
import {Kit} from '../kit.ts';
import {draft,mk,typeConfig,ifName,resetP2p,type Draft,type M} from './common.ts';
import {createNetRuntime} from '../../net/engine.ts';

const RTR:M={kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300-2N2S-4T2X'};
const PC:M={kind:'workstation',modelKey:'optiplex-7010t',label:'Dell OptiPlex 7010 Tower'};
export const PROVIDER_AS=65000;
const CUST={RED:{rd:'65000:1',rt:'65000:1',as:[65101,65111]},BLUE:{rd:'65000:2',rt:'65000:2',as:[65102,65112]}} as const;
const M30='255.255.255.252',M24='255.255.255.0',M32='255.255.255.255';
/** PE–CE link addressing: 172.16.n.0/30 for RED, 172.17.n.0/30 for BLUE. Real providers often reuse the same link
    subnet in every VRF; this lab's BGP session lookup does not scope a neighbour address by VRF yet, so the two
    customers get distinct link subnets while their LANs still overlap exactly. */
const linkNet=(cust:'RED'|'BLUE',n:number)=>`172.${cust==='RED'?16:17}.${n}`;

export function planMplsL3vpn(req:PlanRequest):Draft&{extra:(b:Board)=>Check[]}{
 void req;resetP2p();
 const k=new Kit(),dr=draft(k);
 const pop=k.rack('Provider PoP',{units:42});
 // two P routers, not one: with a single core hop the label is pushed and popped and you never see a swap
 const pe1=k.add('router','PE-1',520,300,{...mk(RTR),rack:pop}),p1=k.add('router','P-1',840,300,{...mk(RTR),rack:pop});
 const p2=k.add('router','P-2',1160,300,{...mk(RTR),rack:pop}),pe2=k.add('router','PE-2',1480,300,{...mk(RTR),rack:pop});
 const L=(a:string,z:string)=>k.link(a,z,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});
 const c12=L(pe1,p1),cpp=L(p1,p2),c23=L(p2,pe2);
 k.run('PE-1 / PE-2','P-1 / P-2','cat6-ethernet','The core links run OSPF and LDP only: labels are what crosses the core, not customer routes. Two P routers mean a packet is pushed at the PE, swapped in the middle and popped at the last hop.');

 // ── core: loopbacks, OSPF, LDP
 const lo=(ip:string)=>['interface Loopback0',`ip address ${ip} ${M32}`,'exit'];
 const coreIf=(id:string,port:string,ip:string,desc:string)=>[`interface ${ifName(k,id,port)}`,`description ${desc}`,`ip address ${ip} ${M30}`,'mpls ip','no shutdown','exit'];
 const ldp=['mpls label protocol ldp','mpls ldp router-id Loopback0 force'];
 const ospf=(rid:string,nets:string[])=>['router ospf 1',`router-id ${rid}`,...nets.map(n=>`network ${n} area 0`),'exit'];
 typeConfig(k,p1,[...ldp,...lo('10.0.0.2'),...coreIf(p1,c12.pz,'10.0.12.2','core to PE-1'),...coreIf(p1,cpp.pa,'10.0.22.1','core to P-2'),
  ...ospf('10.0.0.2',['10.0.0.2 0.0.0.0','10.0.12.0 0.0.0.3','10.0.22.0 0.0.0.3'])]);
 typeConfig(k,p2,[...ldp,...lo('10.0.0.4'),...coreIf(p2,cpp.pz,'10.0.22.2','core to P-1'),...coreIf(p2,c23.pa,'10.0.23.1','core to PE-2'),
  ...ospf('10.0.0.4',['10.0.0.4 0.0.0.0','10.0.22.0 0.0.0.3','10.0.23.0 0.0.0.3'])]);

 // ── customers: a CE and a PC per site, the same addresses for both customers
 const sites:{cust:keyof typeof CUST;n:1|2;pe:string;ce:string;pc:string;ceLink:{pa:string;pz:string};peLan:string}[]=[];
 const rack=k.rack('Customer sites',{units:42});
 (['RED','BLUE'] as const).forEach((cust,ci)=>([1,2] as const).forEach(n=>{
  const pe=n===1?pe1:pe2,x=n===1?200:1800,y=ci===0?140:460;
  const ce=k.add('router',`${cust}-CE-${n}`,x,y,{...mk(RTR),rack});
  const pc=k.add('workstation',`${cust}-PC-${n}`,n===1?40:1960,y,{...mk(PC),net:{host:{mode:'static',ip:`10.${n}.0.10`,mask:M24,gateway:`10.${n}.0.1`}}});
  const ceLink=L(pe,ce),lan=L(pc,ce);
  sites.push({cust,n,pe,ce,pc,ceLink,peLan:lan.pz});
 }));
 k.run('PE-1 / PE-2','RED-CE-n / BLUE-CE-n','cat6-ethernet','Each customer site has its own CE router and its own port on the PE; that port is placed in the customer\'s VRF.');

 // ── PEs: VRFs, PE–CE eBGP inside the VRF, VPNv4 to the other PE
 const vrfDefs=(['RED','BLUE'] as const).flatMap(c=>[`vrf definition ${c}`,`rd ${CUST[c].rd}`,'address-family ipv4',`route-target export ${CUST[c].rt}`,`route-target import ${CUST[c].rt}`,'exit-address-family','exit']);
 for(const [pe,me,peer,coreLink,coreIp,coreNet,n] of [[pe1,'10.0.0.1','10.0.0.3',c12.pa,'10.0.12.1','10.0.12.0',1],[pe2,'10.0.0.3','10.0.0.1',c23.pz,'10.0.23.2','10.0.23.0',2]] as const){
  const mine=sites.filter(s=>s.pe===pe);
  typeConfig(k,pe,[...vrfDefs,...ldp,...lo(me),...coreIf(pe,coreLink,coreIp,'core to P-1'),
   // `vrf forwarding` before the address: putting an interface into a VRF removes its IP
   ...mine.flatMap(s=>[`interface ${ifName(k,pe,s.ceLink.pa)}`,`description ${s.cust} site ${s.n}`,`vrf forwarding ${s.cust}`,`ip address ${linkNet(s.cust,n)}.1 ${M30}`,'no shutdown','exit']),
   ...ospf(me,[`${me} 0.0.0.0`,`${coreNet} 0.0.0.3`]),
   `router bgp ${PROVIDER_AS}`,`bgp router-id ${me}`,`neighbor ${peer} remote-as ${PROVIDER_AS}`,`neighbor ${peer} update-source Loopback0`,
   'address-family vpnv4',`neighbor ${peer} activate`,`neighbor ${peer} send-community extended`,'exit-address-family',
   ...mine.flatMap(s=>[`address-family ipv4 vrf ${s.cust}`,'redistribute connected' /* PE-CE link into the VPN: `ping vrf` from the PE (sourced from that link) gets its replies */,`neighbor ${linkNet(s.cust,n)}.2 remote-as ${CUST[s.cust].as[s.n-1]}`,`neighbor ${linkNet(s.cust,n)}.2 activate`,'exit-address-family']),'exit']);
 }
 for(const s of sites){
  typeConfig(k,s.ce,[`interface ${ifName(k,s.ce,s.ceLink.pz)}`,`description to the provider (${s.n===1?'PE-1':'PE-2'})`,`ip address ${linkNet(s.cust,s.n)}.2 ${M30}`,'no shutdown','exit',
   `interface ${ifName(k,s.ce,s.peLan)}`,`description ${s.cust} site ${s.n} LAN`,`ip address 10.${s.n}.0.1 ${M24}`,'no shutdown','exit',
   `router bgp ${CUST[s.cust].as[s.n-1]}`,`bgp router-id 10.${s.n}.0.1`,`neighbor ${linkNet(s.cust,s.n)}.1 remote-as ${PROVIDER_AS}`,`network 10.${s.n}.0.0 mask ${M24}`,'exit']);
 }

 for(const rk of k.b.racks)k.powerRack(rk.id);
 k.finishPower();k.opticItems();
 k.item('Provider edge (PE)','router',mk(RTR),2,'A VRF per customer, eBGP to each CE inside its VRF, and MP-BGP VPNv4 to the other PE over LDP.');
 k.item('Provider core (P)','router',mk(RTR),2,'OSPF and LDP only: P-1 swaps the label it receives, P-2 is the penultimate hop and pops it. Neither holds a customer route.');
 k.item('Customer edge (CE)','router',mk(RTR),4,'One per customer site: its LAN and an eBGP session to the provider.');
 k.item('Site PC','workstation',mk(PC),4,'10.1.0.10 at site 1 and 10.2.0.10 at site 2 — the same addresses in both customers.');

 dr.title='Service provider MPLS L3VPN';
 dr.summary='Two customers, RED and BLUE, use exactly the same addresses at their two sites. One MPLS core carries both: each PE keeps a VRF per customer, the route distinguisher keeps their identical routes apart in MP-BGP, and the route target decides which VRF imports them. RED-PC-1 reaches RED-PC-2, BLUE-PC-1 reaches BLUE-PC-2, and neither can ever reach the other customer — even though they ask for the same address.';
 dr.topology='RED / BLUE CE-1 ⇄ PE-1 ⇄ P-1 ⇄ P-2 ⇄ PE-2 ⇄ RED / BLUE CE-2 (OSPF + LDP core, MP-BGP VPNv4 between the PEs)';
 dr.vlans=[];
 dr.rationale.push(
  'A VRF is a separate routing table on the PE: the same 10.2.0.0/24 can exist in RED and in BLUE because nothing ever compares them.',
  'The route distinguisher (65000:1 for RED, 65000:2 for BLUE) is prepended to each route in MP-BGP, so the two 10.2.0.0/24 routes are different VPNv4 prefixes and both survive best-path selection.',
  'The route target is the import/export policy: PE-2 imports into RED only the routes exported with 65000:1. Change BLUE\'s import target to 65000:1 and BLUE would see RED\'s routes — that is how extranets are built, on purpose.',
  'LDP gives every PE loopback a label; the VPN label from MP-BGP rides underneath. The PE pushes two labels, P-1 swaps the outer one, and P-2 — the penultimate hop — pops it so the egress PE sees only the VPN label. Neither P router ever needs a customer route.',
  'Each site uses its own AS number so the CEs accept each other\'s routes (a CE drops a route whose AS path already contains its own AS).');
 dr.config.push(
  'PE-1 / PE-2: `vrf definition RED` / `rd 65000:1` / `route-target export|import 65000:1` (BLUE: 65000:2), `vrf forwarding RED` on the CE-facing port before its address, `mpls ip` on core links, `mpls ldp router-id Loopback0 force`, `address-family vpnv4` with the other PE activated, `address-family ipv4 vrf RED|BLUE` with the CE neighbour.',
  'P-1 and P-2: a loopback, OSPF area 0 and `mpls ip` on both core links — no BGP, no VRFs. P-1 swaps the label, P-2 pops it one hop before the egress PE (penultimate-hop popping).',
  'CEs: LAN gateway 10.n.0.1, eBGP to the PE (172.16.n.1 for RED, 172.17.n.1 for BLUE), `network 10.n.0.0 mask 255.255.255.0`.');
 dr.warnings.push('The customers\' LANs overlap exactly (10.1.0.0/24 and 10.2.0.0/24 in both). Their PE–CE links use different subnets (172.16.n.0/30 RED, 172.17.n.0/30 BLUE); on real gear those could overlap too, since each lives in its own VRF.');
 dr.scale={maxUsers:0,uplinkGbps:1,oversubscription:'1 Gb/s core'};
 const byName=(b:Board,n:string)=>b.devices.find(d=>d.name===n)?.id??'';
 dr.probes.push(
  {label:'RED-PC-1 reaches its own site 2 (10.2.0.10) across the provider',from:sites[0].pc,to:'10.2.0.10',expect:'reach'},
  {label:'BLUE-PC-1 reaches its own site 2 (10.2.0.10) across the provider',from:sites[2].pc,to:'10.2.0.10',expect:'reach'});
 // the same address answers from the right customer
 const answeredBy=(b:Board,from:string,ip:string)=>{const r=createNetRuntime().ping(b,from,ip,{count:2}) as {events?:{device:string;summary?:string}[]};
  return (r.events??[]).find(e=>/echo reply/i.test(e.summary??'')&&/^10\.2\.0\.10/.test((e.summary??'').replace(/^.*echo reply\s*/i,'')))?.device;};
 const chk=(label:string,ok:boolean,detail:string):Check=>({label:ok?label:`${label} — ${detail}`,ok});
 const extra=(b:Board):Check[]=>{
  const rt=createNetRuntime();const red=answeredBy(b,byName(b,'RED-PC-1'),'10.2.0.10'),blue=answeredBy(b,byName(b,'BLUE-PC-1'),'10.2.0.10');
  const pRoutes=[...rt.routes(b,byName(b,'P-1')),...rt.routes(b,byName(b,'P-2'))].filter(r=>/^10\.[12]\.0\.0$/.test(r.prefix)||/^172\.1[67]\./.test(r.prefix));
  const lf=rt.lfib?.(b,byName(b,'P-1'))??[],lf2=rt.lfib?.(b,byName(b,'P-2'))??[];
  const swap=lf.some(x=>typeof x.outLabel==='number');
  const vpn=((rt as {vpnv4Table?:(b:Board,d:string)=>{rd:string;prefix:string}[]}).vpnv4Table?.(b,byName(b,'PE-1'))??[]).filter(r=>r.prefix==='10.2.0.0');
  return [
   chk('Isolation: 10.2.0.10 asked from RED-PC-1 is answered by RED-PC-2, not BLUE-PC-2',red===byName(b,'RED-PC-2'),`answered by ${b.devices.find(d=>d.id===red)?.name??'nobody'}`),
   chk('Isolation: 10.2.0.10 asked from BLUE-PC-1 is answered by BLUE-PC-2, not RED-PC-2',blue===byName(b,'BLUE-PC-2'),`answered by ${b.devices.find(d=>d.id===blue)?.name??'nobody'}`),
   chk('Neither P router holds a customer route (they only switch labels)',pRoutes.length===0,`a P router has ${pRoutes.map(r=>r.prefix).join(', ')}`),
   chk('The core shows a real label swap: P-1 swaps, P-2 pops (penultimate hop)',swap&&lf2.some(x=>x.outLabel==='pop'),`P-1 ${lf.length} entries (swap ${swap?'yes':'no'}), P-2 ${lf2.length} entries`),
   chk('PE-1 carries both customers\' 10.2.0.0/24 as separate VPNv4 routes (two route distinguishers)',new Set(vpn.map(r=>r.rd)).size===2,`${vpn.length} VPNv4 route(s) for 10.2.0.0/24`)];};
 return Object.assign(dr,{extra});
}
export const MPLS_L3VPN_DEVICES=['PE-1','P-1','PE-2','RED-CE-1','RED-CE-2','BLUE-CE-1','BLUE-CE-2','RED-PC-1','RED-PC-2','BLUE-PC-1','BLUE-PC-2'] as const;
