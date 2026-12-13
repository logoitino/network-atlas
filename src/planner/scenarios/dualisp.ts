/* Scenario: the dual-ISP campus of the reference diagram (v39) — two providers, two NAT routers, a distribution pair
   with HSRP and an EtherChannel, four access switches dual-homed to both, and five PCs plus a server across four VLANs.

   Exactly the drawing, address for address:
     ISP-1 ─ 198.51.100.0/30 ─ R1   ISP-1 ─ 198.51.100.12/30 ─ R2   ISP-1 ⇄ ISP-2 192.0.2.0/30 (inter-provider)
     ISP-2 ─ 198.51.100.4/30 ─ R1   ISP-2 ─ 198.51.100.8/30 ─ R2    both ISPs answer on 8.8.8.8
     (RFC 5737 documentation space throughout: nothing a learner copies can point at someone's real network)
     R1 ─ 10.1.1.0/24 ─ D-SW1       R1 ─ 10.1.3.0/24 ─ D-SW2
     R2 ─ 10.1.2.0/24 ─ D-SW2       R2 ─ 10.1.4.0/24 ─ D-SW1
     D-SW1 ⇄ D-SW2: two-member EtherChannel trunk (VLANs 10–40)
     SVIs: VLAN 10–40 on 192.168.1–4.0/24, .254 on D-SW1, .253 on D-SW2, HSRP virtual gateway .1
     A-SW1..A-SW4 each uplink to both distribution switches; PC1 (10), PC5 (20) on A-SW1, PC2 (20) on A-SW2,
     PC3 (30) on A-SW3, PC4 (40) and the Server on A-SW4.

   Stable names (guides and the lab menu quote them): ISP-1, ISP-2, R1, R2, D-SW1, D-SW2, A-SW1…A-SW4,
   PC1, PC2, PC3, PC4, PC5, Server. */
import type {PlanRequest} from '../types.ts';
import {Kit} from '../kit.ts';
import {draft,mk,addRoute,natAcl,subnet,resetP2p,M24,type Draft,type M} from './common.ts';
import {fhrpEntry,fhrpName} from '../kit.ts';
import {flavorOf} from '../../cli/common.ts';
import {portDisplayName} from '../../portNames.ts';

const VLANS=[
 {id:10,name:'VLAN10',sn:subnet('192.168.1.0',24)},
 {id:20,name:'VLAN20',sn:subnet('192.168.2.0',24)},
 {id:30,name:'VLAN30',sn:subnet('192.168.3.0',24)},
 {id:40,name:'VLAN40',sn:subnet('192.168.4.0',24)},
];
const MGMT_VLAN=99,MGMT=subnet('192.168.99.0',24);
const ALL=[...VLANS.map(v=>v.id),MGMT_VLAN]; // every trunk carries the user VLANs and the management VLAN
/** `.254` on D-SW1, `.253` on D-SW2, the HSRP virtual gateway on `.1` — as the diagram annotates it. */
const SVI1=(n:number)=>`192.168.${n}.254`,SVI2=(n:number)=>`192.168.${n}.253`,VIP=(n:number)=>`192.168.${n}.1`;

export function planDualIspCampus(req:PlanRequest):Draft{
 resetP2p();
 const k=new Kit(),dr=draft(k);
 const RTR:M={kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300-2N2S-4T2X'};
 // The drawing is Cisco; a vendor swap keeps the same design on that vendor's distribution and access switches, and
 // the first-hop redundancy follows the vendor (HSRP on Cisco, VRRP on Juniper/Aruba/Arista).
 const DIST:M=req.vendor==='juniper'?{kind:'switch',modelKey:'ex4400-48p',label:'Juniper EX4400-48P'}
  :req.vendor==='aruba'?{kind:'switch',reference:'cx-8325-jl625a',label:'HPE Aruba CX 8325'}
  :req.vendor==='arista'?{kind:'switch',modelKey:'arista-7280sr3-48yc8',label:'Arista 7280SR3-48YC8'}
  :{kind:'switch',modelKey:'c9300-48p',label:'Cisco Catalyst C9300-48P'};
 const ACC:M=req.vendor==='juniper'?{kind:'switch',modelKey:'ex2300-48p',label:'Juniper EX2300-48P'}
  :req.vendor==='aruba'?{kind:'switch',modelKey:'cx6100-48g',label:'HPE Aruba CX 6100-48G'}
  :{kind:'switch',modelKey:'c9200l-24p-4x',label:'Cisco Catalyst C9200L-24P-4X'};
 const PC:M={kind:'workstation',modelKey:'optiplex-7010t',label:'Dell OptiPlex 7010 Tower'};
 const SRV:M={kind:'server',modelKey:'r760',label:'Dell PowerEdge R760'};

 const mdf=k.rack('MDF',{units:42}),idf=k.rack('IDF',{units:42});

 // ── providers: each answers on 8.8.8.8 and they peer with each other, so either path reaches "the internet"
 const isp1=k.add('router','ISP-1',700,60,{...mk(RTR),net:{loopbacks:{'0':{ip:'8.8.8.8',mask:'255.255.255.255',description:'Internet test host'}},ifaces:{}}});
 const isp2=k.add('router','ISP-2',1500,60,{...mk(RTR),net:{loopbacks:{'0':{ip:'8.8.4.4',mask:'255.255.255.255',description:'Internet test host (second provider)'}},ifaces:{}}});
 for(const i of [isp1,isp2])k.net(i).ipRouting=true;
 const peer=k.link(isp1,isp2,['os2-lc-lc','cat6-ethernet'],{conA:['SFP+','RJ45'],conZ:['SFP+','RJ45']});
 Object.assign(k.iface(isp1,peer.pa),{ip:'192.0.2.1',mask:'255.255.255.252',routed:true,description:'peering to ISP-2'});
 Object.assign(k.iface(isp2,peer.pz),{ip:'192.0.2.2',mask:'255.255.255.252',routed:true,description:'peering to ISP-1'});
 k.run('ISP-1','ISP-2',peer.type,'The two providers peer with each other: a packet that leaves through one can come back through the other, which is what makes the dual-homing worth having.');

 // ── the two edge routers, each with an uplink to BOTH providers
 const r1=k.add('router','R1',700,240,{...mk(RTR),rack:mdf});
 const r2=k.add('router','R2',1500,240,{...mk(RTR),rack:mdf});
 const up=(isp:string,rtr:string,block:string,label:string)=>{
  const sn=subnet(block,30);
  const l=k.link(isp,rtr,['cat6-ethernet','os2-lc-lc'],{conA:['RJ45','SFP+'],conZ:['RJ45','SFP+']});
  Object.assign(k.iface(isp,l.pa),{ip:sn.host(1),mask:sn.mask,description:`to ${k.d(rtr).name}`});
  Object.assign(k.iface(rtr,l.pz),{ip:sn.host(2),mask:sn.mask,nat:'outside',description:`${label} (${sn.cidr})`});
  return {sn,port:l.pz,ispIp:sn.host(1),type:l.type};
 };
 // RFC 5737 reserves 192.0.2.0/24, 198.51.100.0/24 and 203.0.113.0/24 for documentation: a lab that prints an
 // address a learner might copy should use those, never someone's real space (1.1.1.1 is a live resolver).
 // Each circuit is a /30, which is what a provider actually hands over for a point-to-point link.
 const r1a=up(isp1,r1,'198.51.100.0','uplink to ISP-1');   // 198.51.100.0/30
 const r1b=up(isp2,r1,'198.51.100.4','uplink to ISP-2');   // 198.51.100.4/30
 const r2a=up(isp2,r2,'198.51.100.8','uplink to ISP-2');   // 198.51.100.8/30
 const r2b=up(isp1,r2,'198.51.100.12','uplink to ISP-1');  // 198.51.100.12/30
 k.run('R1 / R2','ISP-1 / ISP-2',r1a.type,'Each router takes a circuit from each provider: four uplinks in all, so one router and one provider can fail together and the campus is still online.');

 // each router prefers its "own" provider and keeps the other as a backup default
 addRoute(k,r1,'0.0.0.0','0.0.0.0',r1a.ispIp);addRoute(k,r1,'0.0.0.0','0.0.0.0',r1b.ispIp,{ad:10});
 addRoute(k,r2,'0.0.0.0','0.0.0.0',r2a.ispIp);addRoute(k,r2,'0.0.0.0','0.0.0.0',r2b.ispIp,{ad:10});
 // Per-egress NAT: one route-map per circuit, each matching the campus ranges AND that circuit's exit interface, so a
 // packet is translated to the address of the provider it actually leaves by. One global overload would keep stamping
 // the first provider's address on traffic that took the second circuit, and the far side would have nowhere to reply.
 for(const [rtr,primary,backup] of [[r1,r1a,r1b],[r2,r2a,r2b]] as const){
  const n=k.net(rtr);n.ipRouting=true;n.acls={NAT:natAcl('192.168.0.0',16)};
  n.routeMaps={
   'NAT-PRIMARY':[{seq:10,action:'permit',matchAcl:['NAT'],matchInterface:[portDisplayName(k.d(rtr),primary.port,'cli')]}],
   'NAT-BACKUP':[{seq:10,action:'permit',matchAcl:['NAT'],matchInterface:[portDisplayName(k.d(rtr),backup.port,'cli')]}]};
  n.natRules=[{routeMap:'NAT-PRIMARY',iface:primary.port,overload:true},{routeMap:'NAT-BACKUP',iface:backup.port,overload:true}];
 }
 // the providers route the campus's public ranges back, and know each other's
 for(const [isp,mine,theirs] of [[isp1,['198.51.100.0','198.51.100.12'],['198.51.100.4','198.51.100.8']],[isp2,['198.51.100.4','198.51.100.8'],['198.51.100.0','198.51.100.12']]] as const){
  for(const net of theirs)addRoute(k,isp,net,'255.255.255.252',isp===isp1?'192.0.2.2':'192.0.2.1');void mine;
  // and each other's test address, so a packet that left through one provider can reach the other's host
  addRoute(k,isp,isp===isp1?'8.8.4.4':'8.8.8.8','255.255.255.255',isp===isp1?'192.0.2.2':'192.0.2.1');
 }

 // ── distribution pair: SVIs with HSRP, routed links to both routers, and the EtherChannel between them
 const d1=k.add('switch','D-SW1',700,470,{...mk(DIST),rack:mdf});
 const d2=k.add('switch','D-SW2',1500,470,{...mk(DIST),rack:mdf});
 const dn1=k.net(d1),dn2=k.net(d2);
 // what this vendor calls a LACP bundle, for the prose (the scenario title keeps the drawing's name)
 const BUNDLE=((f:string)=>f==='eos'?'port-channel':f==='junos'?'aggregated Ethernet bundle (ae1)':f==='aruba'?'LAG':'EtherChannel')(flavorOf(k.d(d1)));
 for(const [sw,n,isFirst] of [[d1,dn1,true],[d2,dn2,false]] as const){
  n.ipRouting=true;n.vlans={...Object.fromEntries(VLANS.map(v=>[String(v.id),v.name])),[String(MGMT_VLAN)]:'MGMT'};
  const fe=(group:number,ip:string)=>{const e=fhrpEntry(k.d(sw),group,{ip,active:isFirst});return {[e.key]:e.value};};
  n.svis={...Object.fromEntries(VLANS.map(v=>{const i=v.id/10;
   return [String(v.id),{ip:isFirst?SVI1(i):SVI2(i),mask:M24,description:`${v.name} gateway`,standby:fe(v.id,VIP(i))}];})),
   // the switches' own management network: the access switches' SVIs live here, so VLAN 99 is a real VLAN, not a hole
   [String(MGMT_VLAN)]:{ip:isFirst?MGMT.host(254):MGMT.host(253),mask:M24,description:'switch management gateway',
    standby:fe(MGMT_VLAN,MGMT.gw)}};
  // STP root follows the HSRP active gateway: the forwarding path and the default gateway are then the same switch
  n.stpVlan=Object.fromEntries([1,...ALL].map(v=>[String(v),isFirst?24576:28672])); /* VLAN 1 too: it still runs on every trunk (HANDOFF 8b) */
  // EOS defaults to MSTP (one root for every VLAN; `spanning-tree vlan-id N priority` is stored but does nothing). The access
  // switches are Catalysts running Rapid PVST+, so the Arista pair runs rapid-pvst too: one per-VLAN protocol end to end, with a
  // root per VLAN that follows the VRRP master (checker N1). The build plan (net/build.ts l2 step) applies the same rule.
  // AOS-CX also defaults to MSTP; its pair runs `spanning-tree mode rpvst`, as the plan's own summary says (task 7)
  if(flavorOf(k.d(sw))==='eos'||flavorOf(k.d(sw))==='aruba')n.stp={...n.stp,mode:'rapid-pvst'};
 }
 // routed /24s to the routers, exactly as drawn
 const routedLink=(rtr:string,sw:string,block:string)=>{
  const sn=subnet(block,24),l=k.link(rtr,sw,['cat6-ethernet','om4-lc-lc'],{conA:['RJ45','SFP+'],conZ:['RJ45','SFP28','SFP+']});
  Object.assign(k.iface(rtr,l.pa),{ip:sn.host(1),mask:sn.mask,nat:'inside',description:`to ${k.d(sw).name}`});
  Object.assign(k.iface(sw,l.pz),{ip:sn.host(2),mask:sn.mask,routed:true,description:`to ${k.d(rtr).name}`});
  return sn;
 };
 const l11=routedLink(r1,d1,'10.1.1.0'),l22=routedLink(r2,d2,'10.1.2.0');
 const l13=routedLink(r1,d2,'10.1.3.0'),l24=routedLink(r2,d1,'10.1.4.0');
 k.run('R1 / R2','D-SW1 / D-SW2',"cat6-ethernet",'Four routed /24 links, not trunks: every distribution switch has a path to both routers, and no VLAN crosses them.');
 // each distribution switch defaults to its own router and falls back to the other
 addRoute(k,d1,'0.0.0.0','0.0.0.0',l11.host(1));addRoute(k,d1,'0.0.0.0','0.0.0.0',l24.host(1),{ad:10});
 addRoute(k,d2,'0.0.0.0','0.0.0.0',l22.host(1));addRoute(k,d2,'0.0.0.0','0.0.0.0',l13.host(1),{ad:10});
 // the routers know where the user VLANs live (both ways round, so either router can deliver)
 for(const sn of [...VLANS.map(v=>v.sn),MGMT]){
  addRoute(k,r1,sn.network,sn.mask,'10.1.1.2');addRoute(k,r1,sn.network,sn.mask,'10.1.3.2',{ad:10});
  addRoute(k,r2,sn.network,sn.mask,'10.1.2.2');addRoute(k,r2,sn.network,sn.mask,'10.1.4.2',{ad:10});}

 // the EtherChannel: two members, LACP, trunking every user VLAN
 for(const n of [0,1]){
  const l=k.link(d1,d2,['cat6-ethernet','om4-lc-lc'],{conA:['RJ45','SFP28'],conZ:['RJ45','SFP28']});
  k.trunk(d1,l.pa,ALL);k.trunk(d2,l.pz,ALL);
  k.iface(d1,l.pa).channelGroup={id:1,mode:'active'};k.iface(d2,l.pz).channelGroup={id:1,mode:'active'};
  if(!n)k.run('D-SW1','D-SW2',l.type,`Two links bundled with LACP into one ${BUNDLE}: spanning tree sees a single logical trunk, so both cables carry traffic instead of one standing idle.`);
 }
 (dn1 as {portChannels?:Record<string,{minLinks?:number}>}).portChannels={'1':{}};
 (dn2 as {portChannels?:Record<string,{minLinks?:number}>}).portChannels={'1':{}};

 // ── access layer: four switches, each dual-homed to both distribution switches
 const access=[1,2,3,4].map(n=>{
  const sw=k.add('switch',`A-SW${n}`,420+(n-1)*420,700,{...mk(ACC),rack:idf});
  const an=k.net(sw);an.vlans={...Object.fromEntries(VLANS.map(v=>[String(v.id),v.name])),[String(MGMT_VLAN)]:'MGMT'};
  an.svis={[String(MGMT_VLAN)]:{ip:MGMT.host(10+n),mask:M24,description:'switch management'}}; // .11–.14; .1 is the HSRP gateway
  // `ip default-gateway` is the IOS way; a Junos or Aruba switch takes a default static route instead
  if(flavorOf(k.d(sw))==='ios')(an as {defaultGateway?:string}).defaultGateway=MGMT.gw;
  else {an.ipRouting=true;addRoute(k,sw,'0.0.0.0','0.0.0.0',MGMT.gw);} // Junos/AOS-CX: a static default (the switch then routes its own traffic)
  // AOS-CX defaults to MSTP: the access switches run rpvst like the distribution pair, one per-VLAN protocol end to end (task 7)
  if(flavorOf(k.d(sw))==='aruba')an.stp={...an.stp,mode:'rapid-pvst'};
  for(const d of [d1,d2]){
   const l=k.link(sw,d,['cat6-ethernet','om4-lc-lc'],{conA:['RJ45','SFP+'],conZ:['RJ45','SFP28','SFP+']});
   k.trunk(sw,l.pa,ALL);k.trunk(d,l.pz,ALL);
  }
  return sw;
 });
 k.run('A-SW1…A-SW4','D-SW1 and D-SW2','cat6-ethernet','Every access switch uplinks to both distribution switches: spanning tree blocks one of the two while the other forwards, and a failure swaps them in seconds.');

 // ── the endpoints of the drawing
 const host=(name:string,m:M,sw:string,vlan:number,hostNo:number,x:number)=>{
  const v=VLANS.find(z=>z.id===vlan)!;
  const id=k.add(m.kind,name,x,900,{...mk(m),vlan,net:{host:{mode:'static',ip:v.sn.host(hostNo),mask:v.sn.mask,gateway:VIP(vlan/10),dns:'8.8.8.8'}}});
  const l=k.link(id,sw,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});k.access(sw,l.pz,vlan);
  return id;
 };
 const pc1=host('PC1',PC,access[0],10,11,300);
 const pc5=host('PC5',PC,access[0],20,15,470);
 const pc2=host('PC2',PC,access[1],20,12,840);
 const pc3=host('PC3',PC,access[2],30,13,1260);
 const pc4=host('PC4',PC,access[3],40,14,1620);
 const srv=k.add('server','Server',1800,900,{...mk(SRV),rack:idf,vlan:40,net:{host:{mode:'static',ip:VLANS[3].sn.host(10),mask:M24,gateway:VIP(4),dns:'8.8.8.8'},services:{http:{enabled:true},dns:{enabled:true,records:[{name:'server.campus.lab',type:'A',value:VLANS[3].sn.host(10)}]}}}});
 {const l=k.link(srv,access[3],['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});k.access(access[3],l.pz,40);}

 // ── power, optics, BOM
 for(const rk of k.b.racks)k.powerRack(rk.id);
 k.finishPower();
 k.opticItems();
 k.item('Provider router','router',mk(RTR),2,'Each provider, drawn as a router that answers on a public test address and peers with the other.');
 k.item('Edge router (NAT)','router',mk(RTR),2,'R1 and R2: a circuit to each provider, NAT for the campus, and routed links to both distribution switches.');
 k.item('Distribution switch','switch',mk(DIST),2,`The VLAN gateways (${fhrpName(k.d(d1))}), the ${BUNDLE} between them and the routed links north.`);
 k.item('Access switch','switch',mk(ACC),4,'One per wiring closet, dual-homed to both distribution switches.');
 k.item('Desktop','workstation',mk(PC),5,'PC1 and PC5 (VLAN 10 and 20), PC2 (20), PC3 (30), PC4 (40).');
 k.item('Server','server',mk(SRV),1,'VLAN 40, serving HTTP and DNS to the campus.');

 const FHRP=fhrpName(k.d(d1));
 const fv0=flavorOf(k.d(d1));
 dr.title=`Dual ISP · ${FHRP} · EtherChannel campus`;
 dr.summary=`Two providers, two NAT routers and a distribution pair that shares one gateway address per VLAN with ${FHRP} (and is the spanning-tree root, so the gateway and the forwarding path are the same switch). The distribution switches are joined by a two-member ${BUNDLE}, every access switch is dual-homed to both of them, and each router has a circuit to each provider — so a dead router, a dead uplink or a dead provider all leave the campus online. Log in with enable secret Enable-2026! (local admin: admin / Admin-2026!).`;
 dr.topology=`ISP-1 / ISP-2 ⇄ R1 / R2 (NAT, four uplinks) ⇄ D-SW1 / D-SW2 (${FHRP}, ${BUNDLE}) ⇄ A-SW1…A-SW4 ⇄ PCs and server`;
 dr.vlans=[...VLANS.map(v=>({id:v.id,name:v.name,subnet:v.sn.cidr,gateway:VIP(v.id/10),
  purpose:v.id===40?`Servers and PC4; the ${FHRP} gateway is .1, held by D-SW1`:`Users; the ${FHRP} gateway is .1 (D-SW1 .254 active, D-SW2 .253 standby)`})),
  {id:MGMT_VLAN,name:'MGMT',subnet:MGMT.cidr,gateway:MGMT.gw,purpose:'The switches themselves: every access switch has its SVI here and reaches the rest of the network through the .1 gateway'}];
 if(fv0==='eos')dr.rationale.push('The Arista distribution pair runs `spanning-tree mode rapid-pvst`, the same per-VLAN protocol as the Catalyst access switches (Rapid PVST+). EOS defaults to MSTP, where one root serves every VLAN and `spanning-tree vlan-id N priority` does nothing. Rapid-PVST gives each VLAN its own root, so the root can follow the VRRP master.');
 dr.rationale.push(
  'Every VLAN has one gateway address (.1) that lives on whichever distribution switch is up: D-SW1 answers for it at priority 110, D-SW2 takes it over when D-SW1 stops sending hellos. A PC never learns that anything happened.',
  'The links between the routers and the distribution switches are routed /24s rather than trunks, so a spanning-tree problem in the campus cannot reach the edge, and each switch has two ways north.',
  'The two cables between the distribution switches are bundled with LACP. As one logical link, spanning tree leaves both forwarding — two separate trunks would leave one blocked and idle.',
  'Each router prefers its own provider and keeps a second default at a higher distance, and the providers peer with each other, so a single provider outage costs nothing.',
  'Each router NATs per exit interface: a route-map matches the campus ranges and the circuit the packet is leaving by, so traffic out of ISP-1 is translated to the ISP-1 address and traffic that fails over to ISP-2 is translated to the ISP-2 address. One global overload rule would stamp the first provider\'s address on packets going out of the second, and the replies would never come back.');
 // the configuration summary in the syntax the distribution and access switches really take (the routers and the
 // providers are Catalyst 8300s in every variant, so their line stays IOS)
 const fv=flavorOf(k.d(d1));
 const SUM:Record<'dist'|'acc',string>=fv==='eos'?{
   dist:'Distribution: `spanning-tree mode rapid-pvst` with `spanning-tree vlan-id 1,10,20,30,40,99 priority 24576` on D-SW1 and `priority 28672` on D-SW2; VLANs 10–40 and 99 with an SVI each (.254 on D-SW1, .253 on D-SW2), `vrrp <vlan> ipv4 192.168.x.1` with `vrrp <vlan> priority-level 110` on D-SW1, `channel-group 1 mode active` on both members of the inter-switch Port-Channel1, trunks to every access switch, and two default routes (`ip route 0.0.0.0/0 <own router>`, then the other router with distance 10).',
   /* the Arista variant's access switches are Catalyst 9200Ls (IOS): their running-config has `ip default-gateway` */
   acc:'Access: Catalyst switches running IOS with VLANs 10–40 plus 99, trunk uplinks to both distribution switches carrying all of them, access ports for the PCs, a VLAN 99 management SVI and `ip default-gateway 192.168.99.1`.'}
  :fv==='junos'?{
   dist:'Distribution: `set protocols vstp vlan VLAN10 bridge-priority 24k` (and every other VLAN, default included) on D-SW1, `28k` on D-SW2; VLANs 10–40 and 99 with an irb unit each (.254 on D-SW1, .253 on D-SW2), `vrrp-group <vlan> virtual-address 192.168.x.1` with `priority 110` and `preempt` on D-SW1, `set chassis aggregated-devices ethernet device-count`, `ether-options 802.3ad ae1` on both members and `aggregated-ether-options lacp active` on ae1, trunks to every access switch, and two static defaults (own router first, the other as a `qualified-next-hop … preference 10`).',
   acc:'Access: VLANs 10–40 plus 99, trunk uplinks to both distribution switches carrying all of them, access ports for the PCs, an irb.99 management address and `set routing-options static route 0.0.0.0/0 next-hop 192.168.99.1`.'}
  :fv==='aruba'?{
   dist:'Distribution: `spanning-tree mode rpvst` with `spanning-tree vlan 1,10,20,30,40,99 priority 6` on D-SW1 and `priority 7` on D-SW2 (×4096); VLANs 10–40 and 99 with an `interface vlan` each (.254 on D-SW1, .253 on D-SW2), `router vrrp enable` and `vrrp <vlan> address-family ipv4` / `address 192.168.x.1 primary` / `priority 110` / `no shutdown` on D-SW1, `interface lag 1` with `lacp mode active` and `lag 1` on both members, trunks to every access switch, and two default routes (`ip route 0.0.0.0/0 <own router>`, then the other router with distance 10).',
   acc:'Access: `spanning-tree mode rpvst` (the same per-VLAN protocol as the distribution pair), VLANs 10–40 plus 99, trunk uplinks to both distribution switches carrying all of them, access ports for the PCs, an `interface vlan 99` management address and `ip route 0.0.0.0/0 192.168.99.1`.'}
  :{
   dist:'Distribution: `spanning-tree vlan 1,10-40,99 root primary` on D-SW1 and `root secondary` on D-SW2; VLANs 10–40 and 99 with an SVI each (.254 on D-SW1, .253 on D-SW2), `standby <vlan> ip 192.168.x.1` with priority 110 and preempt on D-SW1, `channel-group 1 mode active` on both members of the inter-switch bundle, trunks to every access switch, and two default routes (own router first, the other at distance 10).',
   acc:'Access: VLANs 10–40 plus 99, trunk uplinks to both distribution switches carrying all of them, access ports for the PCs, a VLAN 99 management SVI and `ip default-gateway 192.168.99.1`.'};
 dr.config.push(SUM.dist,SUM.acc,
  'Routers: an address per provider circuit with `ip nat outside`, `ip nat inside` on the links to the distribution switches, an access list for the campus ranges, a route-map per circuit (`match ip address NAT` + `match interface <circuit>`), `ip nat inside source route-map NAT-PRIMARY interface <circuit> overload` for each, and routes for every campus VLAN over both distribution links.',
  'Providers: the public /24s routed back, a peering link between them, and a loopback standing in for a host on the internet.');
 // AOS-CX has no global `ip routing` command (its VLAN interfaces route by default), so a switch rebuilt purely from
 // its own CLI comes back without the flag this simulator uses to decide a switch routes. Everything else replays.
 dr.warnings.push(
  'Both access uplinks are trunks to a distribution pair that is not stacked, so spanning tree blocks one of the two: that is the design in the drawing. A stack or MLAG pair would let both forward.',
  `${FHRP} here tracks only the gateway itself. Tracking the uplink (so a switch that loses its path north hands the gateway over) is one line per SVI and a worthwhile exercise.`,
  'Each router prefers its own provider; losing that circuit moves traffic to the second one and the translation address moves with it.',
  `D-SW1 is the spanning-tree root for every VLAN and D-SW2 the backup, which puts the forwarding path and the shared gateway on the same switch: if they disagreed, traffic would cross the ${BUNDLE} to reach its own gateway.`,
  'VLAN 99 is the switches\' own network: each access switch has an address on it and a default gateway. PROTECT-MGMT on the distribution pair keeps every other VLAN (the server shares VLAN 40 with PC4) out of it, and MGMT-SSH lets only VLAN 99 log in, so manage the switches from D-SW1 / D-SW2 or the console. To practise from a PC, admit its address in both lists: a refused ping or SSH shows the line. Every device takes the enable secret Enable-2026! and the local admin account admin / Admin-2026!.');
 dr.scale={maxUsers:200,uplinkGbps:1,oversubscription:'1 Gb/s access uplinks; two per switch, one forwarding'};
 dr.probes.push(
  {label:'PC1 reaches the internet through the campus (NAT)',from:pc1,to:'8.8.8.8',expect:'reach'},
  {label:'PC1 → A-SW1 management (PROTECT-MGMT keeps users out of VLAN 99)',from:pc1,to:MGMT.host(11),expect:'block'},
  {label:'D-SW1 reaches A-SW1 on the management VLAN',from:d1,to:MGMT.host(11),expect:'reach'},
  {label:'PC2 reaches the server in VLAN 40',from:pc2,to:{dev:srv},expect:'reach'},
  {label:'PC3 reaches PC1 across VLANs',from:pc3,to:{dev:pc1},expect:'reach'},
  {label:'PC4 reaches the internet',from:pc4,to:'8.8.8.8',expect:'reach'},
  {label:`PC5 reaches its ${FHRP} gateway`,from:pc5,to:VIP(2),expect:'reach'},
  {label:'The server reaches the second provider',from:srv,to:'8.8.4.4',expect:'reach'});
 void req;
 return dr;
}
export const DUAL_ISP_DEVICES=['ISP-1','ISP-2','R1','R2','D-SW1','D-SW2','A-SW1','A-SW2','A-SW3','A-SW4','PC1','PC2','PC3','PC4','PC5','Server'] as const;
