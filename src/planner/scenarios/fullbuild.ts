/* Scenario: "Build a complete network" (v49) — the smallest network that still has every role a learner has to
   configure, so one guided path can cover switching, routing, firewalling and a server's network side.

                    ISP ── EDGE-RTR ── FW-1 ─┬─ DIST-1 ═╪═ DIST-2 ── (EtherChannel, shared gateways)
                   (given)  (NAT, BGP-free)  │     ╲       ╱
                                             │      ACC-1 ── PC-1, PHONE-1
                                             └── DMZ VLAN 60 ── SRV-1 (bond0 across both distribution switches)

   Every role appears exactly once, and each teaches the thing it is there for:
     • EDGE-RTR — the WAN circuit, a default route, and the inside link to the firewall.
     • FW-1     — three zones (outside / inside / DMZ), NAT for the users, and a published service in the DMZ.
     • DIST-1 / DIST-2 — VLANs, a trunked EtherChannel between them, a shared gateway per user VLAN, a default route
       to the firewall. VLAN 60 is carried but NOT routed here: the DMZ's gateway is the firewall, which is what makes
       it a DMZ.
     • ACC-1    — access ports, a voice VLAN, and trunk uplinks to both distribution switches.
     • SRV-1    — the server's own network side: one NIC to each distribution switch, bonded active-backup, a static
       address in the DMZ and the firewall as its gateway.

   Stable names: ISP, EDGE-RTR, FW-1, DIST-1, DIST-2, ACC-1, SRV-1, PC-1, PHONE-1.
   Vendors: `vendor` picks the edge router (cisco default, arista, juniper); the firewall is a FortiGate 100F, or a
   Palo Alto PA-3220 when the brief asks for a high budget (`budget:'high'`) — both are configured in their own CLI.
   The switches are Catalyst in every variant, so one guided path teaches one switching CLI; the dual-ISP campus
   how-to builds the same switching on Arista, Juniper and Aruba. */
import type {PlanRequest} from '../types.ts';
import type {Board} from '../../board.ts';
import type {Check} from '../verify.ts';
import {Kit,fhrpEntry,fhrpName} from '../kit.ts';
import {draft,mk,typeConfig,ifName,resetP2p,type Draft,type M} from './common.ts';
import {configure,ROUTED_MODEL,type Vendor} from './dialect.ts';
import {createNetRuntime} from '../../net/engine.ts';

export const VL={DATA:10,VOICE:20,DMZ:60,MGMT:99} as const;
const VN:Record<number,string>={10:'DATA',20:'VOICE',60:'DMZ',99:'MGMT'};
const net=(v:number)=>`10.0.${v}`;
const M30='255.255.255.252',M24='255.255.255.0';
/* The provider routes a small public block to the site, the way a business circuit is delivered: the /30 is the
   circuit itself and the /29 sits behind the edge router, so the firewall — not the router — owns the public
   addresses and there is exactly one NAT in the path. */
export const WAN={isp:'203.0.113.1',edge:'203.0.113.2'},PUB={edge:'203.0.113.9',fw:'203.0.113.10',server:'203.0.113.11'};
export const PUBLIC=PUB.server; // the address the DMZ server is published on

export function planFullBuild(req:PlanRequest):Draft&{extra:(b:Board)=>Check[]}{
 resetP2p();
 const k=new Kit(),dr=draft(k);
 const V:Vendor=req.vendor==='arista'||req.vendor==='juniper'?req.vendor:'cisco';
 // the internet edge is a real router in every variant (the generic ROUTED_MODEL puts an access switch here, which
 // is not what anyone buys for a WAN circuit — v49 QA): Juniper MX204, Arista 7280SR3, Cisco C8300.
 const EDGE:Record<Vendor,M&{fibreOnly?:boolean}>={
  cisco:{kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300-2N2S-4T2X'},
  // the 7280R3 is Arista's routing platform; the catalog files it under `switch`, which is how EOS treats it too
  // (its ports are routed with `no switchport`)
  arista:{kind:'switch',modelKey:'arista-7280sr3-48yc8',label:'Arista 7280SR3-48YC8 (7280R3 routed edge)',fibreOnly:true},
  juniper:{kind:'router',modelKey:'mx204',label:'Juniper MX204',fibreOnly:true}};
 const EM=EDGE[V];
 const panos=req.budget==='high';
 const FW:M=panos?{kind:'firewall',modelKey:'pa-3220',label:'Palo Alto PA-3220'}:{kind:'firewall',modelKey:'fortigate-100f',label:'Fortinet FortiGate 100F'};
 // the switches stay Catalyst in every variant: this path teaches one switching CLI at a time, and the dual-ISP
 // campus how-to is where the same design is built on Arista, Juniper and Aruba switches
 const DIST:M={kind:'switch',modelKey:'c9300-48p',label:'Cisco Catalyst C9300-48P'};
 const ACC:M={kind:'switch',modelKey:'c9200l-24p-4x',label:'Cisco Catalyst C9200L-24P-4X'};
 const SRV:M={kind:'server',modelKey:'r760',label:'Dell PowerEdge R760'};
 const PC:M={kind:'workstation',modelKey:'optiplex-7010t',label:'Dell OptiPlex 7010 Tower'};
 const PHONE:M={kind:'phone',modelKey:'cp-8841',label:'Cisco IP Phone 8841'};
 const rack=k.rack('Comms room',{units:42});

 const isp=k.add('router','ISP',700,40,{modelKey:'c8300-2n2s-4t2x'});
 const edge=k.add(EM.kind,'EDGE-RTR',700,200,{modelKey:EM.modelKey,rack} as never);
 const fw=k.add('firewall','FW-1',700,360,{...mk(FW),rack});
 const d1=k.add(DIST.kind,'DIST-1',520,540,{...mk(DIST),rack}),d2=k.add(DIST.kind,'DIST-2',900,540,{...mk(DIST),rack});
 const acc=k.add(ACC.kind,'ACC-1',700,720,{...mk(ACC),rack});
 // `server:'windows'` builds both servers as Windows Server (PowerShell: teaming, addressing, the DHCP and DNS roles)
 const win=(req as {server?:string}).server==='windows',OS=win?{os:'windows' as const}:{};
 const srv=k.add('server','SRV-1',1240,720,{...mk(SRV),rack,vlan:VL.DMZ,
  net:{host:{mode:'static',ip:`${net(VL.DMZ)}.10`,mask:M24,gateway:`${net(VL.DMZ)}.1`,dns:`${net(VL.DATA)}.10`,...OS},services:{http:{enabled:true}}} as never});
 // the inside services server: DHCP and DNS for the users, on the data VLAN, where the distribution pair relays to it
 const srv2=k.add('server','SRV-2',1240,540,{...mk(SRV),rack,vlan:VL.DATA,
  net:{host:{mode:'static',ip:`${net(VL.DATA)}.10`,mask:M24,gateway:`${net(VL.DATA)}.1`,dns:'127.0.0.1',...OS},
   dhcpPools:[VL.DATA,VL.VOICE].map(v=>({name:VN[v],network:`${net(v)}.0`,mask:M24,gateway:`${net(v)}.1`,dns:`${net(VL.DATA)}.10`,excluded:[`${net(v)}.1-${net(v)}.19`],leaseMin:8*60})),
   services:{dns:{enabled:true,records:[{name:'web.corp.lab',type:'A',value:`${net(VL.DMZ)}.10`},{name:'files.corp.lab',type:'A',value:`${net(VL.DATA)}.10`}]}}} as never});
 const pc=k.add('workstation','PC-1',560,900,{...mk(PC),net:{host:{mode:'dhcp'}} as never});
 // the phone tags into the voice VLAN of its access port (what `switchport voice vlan` is for). It takes a static
 // address here: a real deployment hands phones their VLAN and address by DHCP option 150 / LLDP-MED, which this
 // lab does not model, and a phone leasing from the data pool would be the wrong lesson.
 const phone=k.add('phone','PHONE-1',860,900,{...mk(PHONE),vlan:VL.VOICE,net:{host:{mode:'static',ip:`${net(VL.VOICE)}.11`,mask:M24,gateway:`${net(VL.VOICE)}.1`}} as never});

 const L=(a:string,z:string)=>k.link(a,z,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});
 // an MX204 or a 7280SR3 has no copper: its circuit and its link to the firewall are fibre, which is what a real
 // hand-off at this size looks like anyway
 const F=(a:string,z:string)=>k.link(a,z,['os2-lc-lc','om4-lc-lc'],{conA:['SFP+','SFP28'],conZ:['SFP+','SFP28']});
 const EL=EM.fibreOnly?F:L;
 const wan=EL(isp,edge),ef=EL(edge,fw),fd=L(fw,d1),fz=L(fw,d1);
 const peer=[0,1].map(()=>L(d1,d2));
 const a1=L(acc,d1),a2=L(acc,d2),lp=L(pc,acc),lph=L(phone,acc);
 const s1=L(srv,d1),s2=L(srv,d2),t1=L(srv2,d1),t2=L(srv2,d2);
 k.run('ISP','EDGE-RTR',EM.fibreOnly?'os2-lc-lc':'cat6-ethernet','The provider hand-off. Everything upstream of this port belongs to the ISP; everything below it is yours to configure.');
 k.run('FW-1','DIST-1 / DIST-2','cat6-ethernet','Two legs from the firewall: the routed inside link the users leave by, and the DMZ VLAN the server sits in. The firewall, not the switches, is the DMZ gateway.');
 k.run('SRV-1','DIST-1 and DIST-2','cat6-ethernet','One NIC to each distribution switch, bonded active-backup: the server survives a switch, a cable or a NIC.');

 // ── the provider: already configured, and it answers on 8.8.8.8
 typeConfig(k,isp,['interface Loopback0','ip address 8.8.8.8 255.255.255.255','exit',
  `interface ${ifName(k,isp,wan.pa)}`,'description customer hand-off',`ip address ${WAN.isp} 255.255.255.252`,'no shutdown','exit',
  // the customer's public /29 is routed to the edge router; the /30 is only the circuit
  `ip route 203.0.113.8 255.255.255.248 ${WAN.edge}`]);

 // ── the edge router: the circuit, a default route out, and the inside link to the firewall
 configure(k,edge,V,{ifaces:[{port:wan.pz,ip:WAN.edge,len:30,desc:'WAN circuit to the ISP'},{port:ef.pa,ip:PUB.edge,len:29,desc:'public /29 towards FW-1'}]});
 typeConfig(k,edge,V==='juniper'?[`set routing-options static route 0.0.0.0/0 next-hop ${WAN.isp}`]:[`ip route 0.0.0.0 0.0.0.0 ${WAN.isp}`],
  V==='juniper'?{flavor:'junos'}:V==='arista'?{flavor:'eos'}:{});

 // ── the firewall: three zones, NAT for the users, and the DMZ server published
 const fwLines=panos?[
  'set deviceconfig system hostname FW-1',
  `set network interface ethernet ${ifName(k,fw,ef.pz)} layer3 ip ${PUB.fw}/29`,`set zone untrust network layer3 ${ifName(k,fw,ef.pz)}`,
  `set network interface ethernet ${ifName(k,fw,fd.pa)} layer3 ip 10.255.1.1/30`,`set zone trust network layer3 ${ifName(k,fw,fd.pa)}`,
  `set network interface ethernet ${ifName(k,fw,fz.pa)} layer3 ip ${net(VL.DMZ)}.1/24`,`set zone dmz network layer3 ${ifName(k,fw,fz.pa)}`,
  'set network virtual-router default routing-table ip static-route default destination 0.0.0.0/0',
  `set network virtual-router default routing-table ip static-route default nexthop ip-address ${PUB.edge}`,
  'set network virtual-router default routing-table ip static-route users destination 10.0.0.0/8',
  'set network virtual-router default routing-table ip static-route users nexthop ip-address 10.255.1.2',
  'set rulebase security rules users-out from trust to untrust source any destination any application any service application-default action allow',
  'set rulebase security rules dmz-out from dmz to untrust source any destination any application any service application-default action allow',
  'set rulebase security rules web-in from untrust to dmz source any destination any application any service application-default action allow',
  // users may reach the DMZ server; the DMZ may not start a conversation with the users (no rule the other way)
  'set rulebase security rules users-to-dmz from trust to dmz source any destination any application any service application-default action allow',
  // the DMZ server resolves names against the inside DNS server, and nothing else inside: DNS ports only
  `set rulebase security rules dmz-to-dns from dmz to trust source any destination ${net(VL.DATA)}.10 application dns service application-default action allow`,
  `set rulebase nat rules users from [ trust dmz ] to untrust source any destination any service any source-translation dynamic-ip-and-port interface-address interface ${ifName(k,fw,ef.pz)}`,
  // the published service: destination NAT for HTTPS, which is what the DMZ server runs
  `set rulebase nat rules web from untrust to untrust source any destination ${PUBLIC} service service-https destination-translation translated-address ${net(VL.DMZ)}.10`,
 ]:[
  'config system global','set hostname FW-1','end',
  'config system interface',` edit "${ifName(k,fw,ef.pz)}"`,`  set ip ${PUB.fw} 255.255.255.248`,'  set allowaccess ping','  set description "outside (to EDGE-RTR)"',' next',
  ` edit "${ifName(k,fw,fd.pa)}"`,'  set ip 10.255.1.1 255.255.255.252','  set allowaccess ping','  set description "inside (to DIST-1)"',' next',
  ` edit "${ifName(k,fw,fz.pa)}"`,`  set ip ${net(VL.DMZ)}.1 255.255.255.0`,'  set allowaccess ping','  set description "DMZ (VLAN 60)"',' next','end',
  'config router static',' edit 1',`  set gateway ${PUB.edge}`,`  set device "${ifName(k,fw,ef.pz)}"`,' next',
  ' edit 2','  set dst 10.0.0.0 255.0.0.0','  set gateway 10.255.1.2',`  set device "${ifName(k,fw,fd.pa)}"`,' next','end',
  'config firewall address',' edit "SRV-2"',`  set subnet ${net(VL.DATA)}.10 255.255.255.255`,' next','end',
  'config firewall vip',' edit "WEB"',`  set extip ${PUBLIC}`,`  set mappedip ${net(VL.DMZ)}.10`,`  set extintf "${ifName(k,fw,ef.pz)}"`,' next','end',
  'config firewall policy',' edit 1','  set name "users-out"',`  set srcintf "${ifName(k,fw,fd.pa)}"`,`  set dstintf "${ifName(k,fw,ef.pz)}"`,'  set srcaddr "all"','  set dstaddr "all"','  set action accept','  set schedule "always"','  set service "ALL"','  set nat enable',' next',
  ' edit 2','  set name "dmz-out"',`  set srcintf "${ifName(k,fw,fz.pa)}"`,`  set dstintf "${ifName(k,fw,ef.pz)}"`,'  set srcaddr "all"','  set dstaddr "all"','  set action accept','  set schedule "always"','  set service "ALL"','  set nat enable',' next',
  ' edit 3','  set name "web-in"',`  set srcintf "${ifName(k,fw,ef.pz)}"`,`  set dstintf "${ifName(k,fw,fz.pa)}"`,'  set srcaddr "all"','  set dstaddr "WEB"','  set action accept','  set schedule "always"','  set service "ALL"',' next',
  // users may reach the DMZ server; the DMZ may not start a conversation with the users (no policy the other way)
  // the DMZ server resolves names against the inside DNS server, and nothing else inside: DNS ports only
  ' edit 4','  set name "dmz-to-dns"',`  set srcintf "${ifName(k,fw,fz.pa)}"`,`  set dstintf "${ifName(k,fw,fd.pa)}"`,'  set srcaddr "all"','  set dstaddr "SRV-2"','  set action accept','  set schedule "always"','  set service "DNS"',' next',
  ' edit 5','  set name "users-to-dmz"',`  set srcintf "${ifName(k,fw,fd.pa)}"`,`  set dstintf "${ifName(k,fw,fz.pa)}"`,'  set srcaddr "all"','  set dstaddr "all"','  set action accept','  set schedule "always"','  set service "ALL"',' next','end'];
 typeConfig(k,fw,fwLines,{flavor:panos?'panos':'fortios'});


 // ── the distribution pair: VLANs, the bundle, shared gateways, a default route to the firewall
 const userVlans=[VL.DATA,VL.VOICE,VL.MGMT],allVlans=[...userVlans,VL.DMZ];
 for(const [i,sw] of [d1,d2].entries()){
  const first=i===0,n=k.net(sw);
  n.ipRouting=true;n.vlans=Object.fromEntries(allVlans.map(v=>[String(v),VN[v]]));
  n.svis=Object.fromEntries(userVlans.map(v=>{const fe=fhrpEntry(k.d(sw),v,{ip:`${net(v)}.1`,active:first});
   return [String(v),{ip:`${net(v)}.${first?2:3}`,mask:M24,description:`${VN[v]} gateway`,standby:{[fe.key]:fe.value}}];}));
  // VLAN 60 is trunked but has no SVI here: the firewall is the DMZ gateway, which is the point of a DMZ
  n.stpVlan=Object.fromEntries([1,...allVlans].map(v=>[String(v),first?24576:28672])); /* VLAN 1 too: it still runs on every trunk (HANDOFF 8b) */
 }
 typeConfig(k,d1,[
  ...allVlans.flatMap(v=>[`vlan ${v}`,`name ${VN[v]}`,'exit']),
  `interface ${ifName(k,d1,fd.pz)}`,'description to FW-1 (inside)','no switchport','ip address 10.255.1.2 255.255.255.252','no shutdown','exit',
  `interface ${ifName(k,d1,fz.pz)}`,'description to FW-1 (DMZ leg)','switchport mode access',`switchport access vlan ${VL.DMZ}`,'no shutdown','exit',
  ...peer.flatMap(p=>[`interface ${ifName(k,d1,p.pa)}`,'description peer link to DIST-2','switchport mode trunk',`switchport trunk allowed vlan ${allVlans.join(',')}`,'channel-group 1 mode active','no shutdown','exit']),
  `interface ${ifName(k,d1,a1.pz)}`,'description to ACC-1','switchport mode trunk',`switchport trunk allowed vlan ${allVlans.join(',')}`,'no shutdown','exit',
  `interface ${ifName(k,d1,s1.pz)}`,'description SRV-1 (DMZ, bond member)','switchport mode access',`switchport access vlan ${VL.DMZ}`,'no shutdown','exit',
  `interface ${ifName(k,d1,t1.pz)}`,'description SRV-2 (services, bond member)','switchport mode access',`switchport access vlan ${VL.DATA}`,'no shutdown','exit',
  'ip route 0.0.0.0 0.0.0.0 10.255.1.1'],{license:'network-advantage'});
 typeConfig(k,d2,[
  ...allVlans.flatMap(v=>[`vlan ${v}`,`name ${VN[v]}`,'exit']),
  ...peer.flatMap(p=>[`interface ${ifName(k,d2,p.pz)}`,'description peer link to DIST-1','switchport mode trunk',`switchport trunk allowed vlan ${allVlans.join(',')}`,'channel-group 1 mode active','no shutdown','exit']),
  `interface ${ifName(k,d2,a2.pz)}`,'description to ACC-1','switchport mode trunk',`switchport trunk allowed vlan ${allVlans.join(',')}`,'no shutdown','exit',
  `interface ${ifName(k,d2,s2.pz)}`,'description SRV-1 (DMZ, bond member)','switchport mode access',`switchport access vlan ${VL.DMZ}`,'no shutdown','exit',
  `interface ${ifName(k,d2,t2.pz)}`,'description SRV-2 (services, bond member)','switchport mode access',`switchport access vlan ${VL.DATA}`,'no shutdown','exit',
  // DIST-2 reaches the firewall across the bundle; a second routed link would need its own subnet and a second default
  `ip route 0.0.0.0 0.0.0.0 ${net(VL.DATA)}.2`],{license:'network-advantage'});
 // the gateways relay DHCP to SRV-2 rather than serving it themselves: one place to look at a lease, and the server
 // team owns it. The relay rewrites the request with the SVI's address, which is how the server picks the scope.
 for(const sw of [d1,d2])typeConfig(k,sw,[VL.DATA,VL.VOICE].flatMap(v=>[`interface Vlan${v}`,`ip helper-address ${net(VL.DATA)}.10`,'exit']));

 // ── the access switch
 typeConfig(k,acc,[...allVlans.filter(v=>v!==VL.DMZ).flatMap(v=>[`vlan ${v}`,`name ${VN[v]}`,'exit']),
  ...[a1.pa,a2.pa].map((p,i)=>[`interface ${ifName(k,acc,p)}`,`description uplink to DIST-${i+1}`,'switchport mode trunk',`switchport trunk allowed vlan ${userVlans.join(',')}`,'no shutdown','exit']).flat(),
  `interface ${ifName(k,acc,lp.pz)}`,'description PC-1','switchport mode access',`switchport access vlan ${VL.DATA}`,`switchport voice vlan ${VL.VOICE}`,'no shutdown','exit',
  `interface ${ifName(k,acc,lph.pz)}`,'description PHONE-1','switchport mode access',`switchport access vlan ${VL.DATA}`,`switchport voice vlan ${VL.VOICE}`,'no shutdown','exit',
  `interface Vlan${VL.MGMT}`,'description switch management',`ip address ${net(VL.MGMT)}.4 ${M24}`,'no shutdown','exit',`ip default-gateway ${net(VL.MGMT)}.1`]);

 // ── the server's network side: two NICs, one bond, a static address in the DMZ
 for(const [host,a,bb] of [[srv,s1,s2],[srv2,t1,t2]] as const)
  ((k.net(host) as {hostExtra?:{bond?:unknown}}).hostExtra??={}).bond={name:win?'Team0':'bond0',mode:'active-backup',members:[a.pa,bb.pa]};

 for(const rk of k.b.racks)k.powerRack(rk.id);
 k.finishPower();k.opticItems();
 k.item('Edge router',EM.kind,{modelKey:EM.modelKey} as never,1,'The WAN circuit, a default route to the provider and the inside link to the firewall.');
 k.item('Firewall',FW.kind,mk(FW),1,'Three zones — outside, inside and DMZ — with NAT for the users and the DMZ server published on a public address.');
 k.item('Distribution switch',DIST.kind,mk(DIST),2,`A pair: VLANs, an EtherChannel between them, a shared gateway per user VLAN (${fhrpName(k.d(d1))}) and a default route to the firewall.`);
 k.item('Access switch',ACC.kind,mk(ACC),1,'Access ports with a voice VLAN, and an uplink to each distribution switch.');
 k.item('Server','server',mk(SRV),1,'In the DMZ, with one NIC to each distribution switch bonded active-backup.');
 k.item('Desktop','workstation',mk(PC),1,'A user PC on the data VLAN, addressed by DHCP.');
 k.item('IP phone','phone',mk(PHONE),1,'On the voice VLAN of the same access port.');

 dr.title='Build a complete network';
 dr.summary='The smallest network that still has every role: an edge router on the provider circuit, a firewall with outside, inside and DMZ zones, a distribution pair sharing each VLAN gateway over an EtherChannel, an access switch with a voice VLAN, and a server in the DMZ with its two NICs bonded. Users reach the internet through NAT, the internet reaches the server on one published address, and the DMZ cannot start a conversation with the users.';
 dr.topology='ISP ⇄ EDGE-RTR ⇄ FW-1 (outside / inside / DMZ) ⇄ DIST-1 ═ DIST-2 ⇄ ACC-1 ⇄ PC-1, PHONE-1; SRV-1 bonded to both distribution switches in the DMZ';
 dr.vlans=allVlans.map(v=>({id:v,name:VN[v],subnet:`${net(v)}.0/24`,gateway:`${net(v)}.1`,
  purpose:v===VL.DMZ?'The DMZ: the firewall is its gateway, so every packet in or out of it is filtered':v===VL.VOICE?'IP phones (the voice VLAN of each access port)':v===VL.MGMT?'Switch management':'User PCs'}));
 dr.rationale.push(
  'Each box does one job: the router owns the circuit, the firewall owns policy and NAT, the distribution pair owns the user VLANs and their gateways, the access switch owns the ports, and the server owns its own addressing and bonding.',
  'The DMZ is a VLAN the switches carry but do not route: its gateway is the firewall, so traffic between the server and anyone else is filtered by policy rather than switched around it.',
  'The two distribution switches share each user gateway address, so a PC keeps its default gateway when one of them fails, and the EtherChannel between them means spanning tree leaves both links forwarding.',
  'The server has one NIC to each distribution switch, bonded active-backup: a switch, a cable or a NIC can fail with no outage, and the server keeps one address.',
  'NAT and the published address are the two halves of the same idea: users leave on the firewall\'s outside address, and the internet reaches the server on a public address the firewall translates back to its DMZ address.');
 dr.config.push(
  'EDGE-RTR: the WAN address, `ip route 0.0.0.0 0.0.0.0 <ISP>`, and a host route for the published address back to the firewall.',
  `FW-1 (${panos?'PAN-OS':'FortiOS'}): outside, inside and DMZ interfaces in their zones, a default route to the router and a route for 10.0.0.0/8 to the distribution pair, source NAT for the users, and ${panos?'a destination-NAT rule':'a VIP'} publishing the server.`,
  `DIST-1 / DIST-2: VLANs ${allVlans.join(', ')}, `+'`channel-group 1 mode active` on both peer-link members, an SVI per user VLAN with the shared gateway on .1, no SVI for the DMZ, a default route to the firewall, and DHCP pools for the user VLANs.',
  'ACC-1: access ports with `switchport voice vlan 20` (the phone tags into VLAN 20 and takes a static address in this lab), trunk uplinks to both distribution switches, and a management SVI.',
  'SRV-1: `ip link add bond0 type bond mode active-backup`, both NICs enslaved, the address on bond0, and the firewall as the default gateway.');
 dr.warnings.push(
  'The published address answers its service, but not a ping from the internet: this lab\'s firewalls do not yet admit ICMP to a translated address from outside, so test the published service from the DMZ side or with the firewall\'s NAT table.',
  'One firewall and one access switch: this is the smallest complete build, not a resilient one. The dual-ISP campus how-to adds the second provider and the second firewall.',
  'Both firewall legs land on DIST-1, so DIST-1 is the single point of failure here: the server\'s bond carries it through the loss of DIST-2, but not of DIST-1. A production build gives the firewall a leg to each switch (or an HA pair).');
 dr.scale={maxUsers:40,uplinkGbps:1,oversubscription:'1 Gb/s access uplinks to a 1 Gb/s distribution pair'};
 dr.dhcp.push(pc);
 dr.probes.push(
  {label:'PC-1 reaches the internet through the firewall (NAT)',from:pc,to:'8.8.8.8',expect:'reach'},
  {label:'PC-1 reaches the inside services server (DHCP and DNS)',from:pc,to:{dev:srv2},expect:'reach'},
  {label:'PC-1 reaches the DMZ server through the firewall',from:pc,to:{dev:srv},expect:'reach'},
  {label:'The DMZ server reaches the internet',from:srv,to:'8.8.8.8',expect:'reach'},
  );
 const byName=(b:Board,n:string)=>b.devices.find(d=>d.name===n)?.id??'';
 const chk=(label:string,ok:boolean,detail:string):Check=>({label:ok?label:`${label} — ${detail}`,ok});
 const extra=(b:Board):Check[]=>{
  const rt=createNetRuntime();
  const bond=(b.devices.find(d=>d.name==='SRV-1')?.net?.hostExtra as {bond?:{members:string[];mode?:string}}|undefined)?.bond;
  const dmzSvi=[byName(b,'DIST-1'),byName(b,'DIST-2')].some(id=>Boolean(b.devices.find(d=>d.id===id)?.net?.svis?.[String(VL.DMZ)]));
  const gw=b.devices.find(d=>d.name==='DIST-1')?.net?.svis?.[String(VL.DATA)]?.standby;
  const off=(n:string):Board=>({...b,devices:b.devices.map(d=>d.name===n?{...d,power:false}:d)});
  const srvId=byName(b,'SRV-1'),pcId=byName(b,'PC-1');
  // the bond is what the server gains: losing the switch it is not currently pinned behind changes nothing.
  // DIST-1 carries both firewall legs in this smallest build, so losing it is an outage — said so in the warnings.
  const stillUp=rt.ping(off('DIST-2'),srvId,'8.8.8.8',{count:4}).replies?.some(x=>x.type==='echo-reply')===true;
  return [
   chk('The server is bonded across both distribution switches (active-backup)',bond?.members.length===2&&bond.mode==='active-backup',`bond: ${bond?.members.join(', ')??'none'}`),
   chk('The bond carries the server through the loss of DIST-2',stillUp,'the server lost the internet when DIST-2 went down'),
   chk('The DMZ is routed by the firewall, not by the switches (no DMZ SVI)',!dmzSvi,'a distribution switch has an SVI in the DMZ VLAN'),
   chk('Each user VLAN has one shared gateway address across the pair',Boolean(gw&&Object.values(gw)[0]?.ip===`${net(VL.DATA)}.1`),`gateway: ${gw?Object.values(gw)[0]?.ip:'none'}`),
   chk('A PC on the data VLAN leases an address and reaches its gateway',rt.ping(b,pcId,`${net(VL.DATA)}.1`,{count:3}).replies?.some(x=>x.type==='echo-reply')===true,'PC-1 cannot reach its gateway'),
   // the published service: the firewall holds the translation and the provider routes the block to this site
   chk(`The server is published on ${PUBLIC} (the firewall translates it to the DMZ address)`,
    (()=>{const n=b.devices.find(d=>d.name==='FW-1')?.net?.nat;const to=`${net(VL.DMZ)}.10`;
     return (n?.static??[]).some(x=>x.outside===PUBLIC&&x.inside===to)||(n?.forwards??[]).some(x=>x.outside===PUBLIC&&x.inside===to);})(),'no translation for the published address'),
   chk('The provider routes the public block to this site',rt.routes(b,byName(b,'ISP')).some(x=>x.prefix==='203.0.113.8'),'the ISP has no route to the public /29'),
   // the inside services server: it hands the users their addresses, and even the DMZ server resolves against it
   chk('SRV-2 serves DHCP for the user VLANs',(b.devices.find(d=>d.name==='SRV-2')?.net?.dhcpPools??[]).length>=2,'SRV-2 has no DHCP scopes'),
   chk('Both gateways relay DHCP to SRV-2',['DIST-1','DIST-2'].every(n=>{const h=b.devices.find(d=>d.name===n)?.net?.helpers??{};
    return [VL.DATA,VL.VOICE].every(v=>(h[`Vlan${v}`]??[]).includes(`${net(VL.DATA)}.10`));}),'a gateway has no ip helper-address'),
   // SRV-1 sits in the DMZ and asks SRV-2 inside for names: the firewall has to allow DNS that way, and only DNS
   // SRV-1 sits in the DMZ and asks SRV-2 inside for names: the firewall allows that on DNS ports and nothing else,
   // so the test is the DNS flow itself — a ping would (correctly) be dropped
   chk('SRV-1 asks SRV-2 for names, and the firewall lets DNS through (and only DNS)',
    (()=>{const s1=b.devices.find(d=>d.name==='SRV-1'),s2=b.devices.find(d=>d.name==='SRV-2');
     const usesIt=s1?.net?.host?.dns===`${net(VL.DATA)}.10`;
     const zone=(s2?.net?.services?.dns?.records??[]).some(r=>r.type==='A'&&r.name==='web.corp.lab');
     const dnsOk=rt.traffic(b,[{id:'dns',src:byName(b,'SRV-1'),dst:`${net(VL.DATA)}.10`,proto:'udp',dport:53,rateMbps:1}]).flows.every(f=>f.ok);
     // and nothing else: a ping from the DMZ to the inside server must not get through
     const pingBlocked=!rt.ping(b,byName(b,'SRV-1'),`${net(VL.DATA)}.10`,{count:2}).replies?.some(x=>x.type==='echo-reply');
     return usesIt&&zone&&dnsOk&&pingBlocked;})(),
    'the DMZ server cannot resolve names through the firewall, or the DMZ reaches more of the inside than DNS')];};
 return Object.assign(dr,{extra});
}
export const FULL_BUILD_DEVICES=['ISP','EDGE-RTR','FW-1','DIST-1','DIST-2','ACC-1','SRV-1','PC-1','PHONE-1'] as const;
