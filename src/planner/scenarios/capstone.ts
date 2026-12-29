/* Capstone scenario (v46): one enterprise, every hard thing at once — "Enterprise HQ + DC + WAN".

   Five designs that each have their own how-to, wired together the way a real company runs them:

     ISP-A ⇄ ISP-B          two providers, BGP traffic engineering at the HQ edge (local-pref out, prepend in)
        │       │
     HQ-EDGE-1 HQ-EDGE-2    NAT per circuit, iBGP between them
        └───┬───┘
         HQ-CORE-1 ──────── dark fibre (OSPF + PIM) ──────── DC-BORDER-1
          │     │                                             │
     HQ-ACC-1  HQ-WAN-1                                 DC-SPINE-1
      │ │ │       │                                      │       │
   PC phone RX    │                                 DC-LEAF-1  DC-LEAF-2   (EVPN/VXLAN, anycast gateway)
                  │                                      └──┬──┘
                PE-1 ── P-1 ── PE-2 ─────────────────── DC-BORDER-1   DC-SRV-1 (bonded to both leaves)
                  │              (MPLS L3VPN, VRF CORP)              DC-VIDEO-1 (multicast source)
            BR1-RTR  BR2-RTR
               │        │
            BR1-SW   BR2-SW
               │        │
            BR1-PC-1 BR2-PC-1

   What it proves end to end: an 802.1X user at HQ reaches the internet through the preferred provider and the data
   centre over dark fibre; both branches reach the data centre across the provider's L3VPN; the data centre's servers
   are dual-homed to a leaf pair with an anycast gateway; and a video stream from the data centre reaches a receiver at
   HQ through PIM sparse mode.

   Stable names: ISP-A, ISP-B, HQ-EDGE-1, HQ-EDGE-2, HQ-CORE-1, HQ-ACC-1, HQ-PC-1, HQ-PHONE-1, HQ-RX-1, RADIUS-1,
   HQ-WAN-1, PE-1, P-1, PE-2, BR1-RTR, BR1-SW, BR1-PC-1, BR2-RTR, BR2-SW, BR2-PC-1, DC-BORDER-1, DC-SPINE-1,
   DC-LEAF-1, DC-LEAF-2, DC-SRV-1, DC-VIDEO-1. */
import type {PlanRequest} from '../types.ts';
import type {Board} from '../../board.ts';
import type {Check} from '../verify.ts';
import {Kit} from '../kit.ts';
import {draft,mk,typeConfig,ifName,resetP2p,type Draft,type M} from './common.ts';
import {fhrpEntry} from '../kit.ts';
import {createNetRuntime} from '../../net/engine.ts';

const RTR:M={kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300-2N2S-4T2X'};
const ISP:M={kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300 (provider)'};
const SW:M={kind:'switch',modelKey:'c9300-48p',label:'Cisco Catalyst C9300-48P'};
const BRSW:M={kind:'switch',modelKey:'c9200l-24p-4x',label:'Cisco Catalyst C9200L-24P-4X'};
const LEAF:M={kind:'switch',modelKey:'arista-7280sr3-48yc8',label:'Arista 7280SR3-48YC8 leaf'};
const SPINE:M={kind:'switch',modelKey:'arista-7280sr3-48yc8',label:'Arista 7280SR3-48YC8 (DC spine)'};
const SRV:M={kind:'server',modelKey:'r760',label:'Dell PowerEdge R760'};
const PC:M={kind:'workstation',modelKey:'optiplex-7010t',label:'Dell OptiPlex 7010 Tower'};
const PHONE:M={kind:'phone',modelKey:'cp-8841',label:'Cisco IP Phone 8841'};
export const CAP={ourAs:65010,asA:64501,asB:64502,provider:65000,brAs:[65101,65102],
 lan:'203.0.113.0',dcNet:'10.60.0.0',group:'239.1.1.1',rp:'10.255.0.21',radiusKey:'Lab-Radius1',vrf:'CORP',rd:'65000:10'} as const;
const M30='255.255.255.252',M24='255.255.255.0',M32='255.255.255.255';
const VL={DATA:10,VOICE:20,VIDEO:30,MGMT:99,GUEST:900} as const;
const VN:Record<number,string>={10:'DATA',20:'VOICE',30:'VIDEO',99:'MGMT',900:'GUEST'};
// VLAN 900 would make 10.50.900.x: the guest VLAN uses the third octet 190 instead
const hqNet=(v:number)=>`10.50.${v===900?190:v}`;

export function planCapstone(req:PlanRequest):Draft&{extra:(b:Board)=>Check[]}{
 resetP2p();
 const k=new Kit(),dr=draft(k);
 const hqMdf=k.rack('HQ MDF',{units:42}),hqIdf=k.rack('HQ IDF',{units:42}),pop=k.rack('Provider PoP',{units:42}),dcNet=k.rack('DC network',{units:42}),dcCompute=k.rack('DC compute',{units:42});
 const L=(a:string,z:string)=>k.link(a,z,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});
 const F=(a:string,z:string)=>k.link(a,z,['os2-lc-lc','om4-lc-lc'],{conA:['SFP+','SFP28'],conZ:['SFP+','SFP28']});

 // ── devices
 const ispA=k.add('router','ISP-A',500,-80,{...mk(ISP)}),ispB=k.add('router','ISP-B',1100,-80,{...mk(ISP)});
 const edge1=k.add('router','HQ-EDGE-1',500,80,{...mk(RTR),rack:hqMdf}),edge2=k.add('router','HQ-EDGE-2',1100,80,{...mk(RTR),rack:hqMdf});
 const core=k.add('switch','HQ-CORE-1',800,260,{...mk(SW),rack:hqMdf});
 const acc=k.add('switch','HQ-ACC-1',500,440,{...mk(SW),rack:hqIdf});
 const radius=k.add('server','RADIUS-1',1100,260,{...mk(SRV),rack:hqMdf,net:{host:{mode:'static',ip:`${hqNet(VL.MGMT)}.20`,mask:M24,gateway:`${hqNet(VL.MGMT)}.1`},
  services:{radius:{clients:[{ip:`${hqNet(VL.MGMT)}.2`,key:CAP.radiusKey}],users:[{user:'alice',password:'Lab-Pass1',vlan:VL.DATA}],mab:[]}}} as never});
 const pc=k.add('workstation','HQ-PC-1',340,620,{...mk(PC),net:{host:{mode:'dhcp',dot1x:{eap:'peap',user:'alice',password:'Lab-Pass1'}}} as never});
 const phone=k.add('phone','HQ-PHONE-1',500,620,{...mk(PHONE),net:{host:{mode:'dhcp'}} as never});
 const rx=k.add('workstation','HQ-RX-1',660,620,{...mk(PC),net:{host:{mode:'static',ip:`${hqNet(VL.VIDEO)}.10`,mask:M24,gateway:`${hqNet(VL.VIDEO)}.1`,igmpJoins:[CAP.group]}} as never});
 const hqWan=k.add('router','HQ-WAN-1',1400,440,{...mk(RTR),rack:hqMdf});
 const pe1=k.add('router','PE-1',1400,620,{...mk(RTR),rack:pop}),p1=k.add('router','P-1',1700,620,{...mk(RTR),rack:pop}),pe2=k.add('router','PE-2',2000,620,{...mk(RTR),rack:pop});
 const branches=[1,2].map(n=>{
  const rtr=k.add('router',`BR${n}-RTR`,1250+(n-1)*300,840,{...mk(RTR)}),sw=k.add('switch',`BR${n}-SW`,1250+(n-1)*300,980,{...mk(BRSW)});
  const bpc=k.add('workstation',`BR${n}-PC-1`,1250+(n-1)*300,1110,{...mk(PC),net:{host:{mode:'dhcp'}} as never});
  return {n,rtr,sw,pc:bpc};
 });
 const border=k.add('router','DC-BORDER-1',2000,380,{...mk(RTR),rack:dcNet});
 const spine=k.add('switch','DC-SPINE-1',2000,200,{...mk(SPINE),rack:dcNet});
 const leaf1=k.add('switch','DC-LEAF-1',1880,40,{...mk(LEAF),rack:dcNet,vlan:VL.DATA}),leaf2=k.add('switch','DC-LEAF-2',2120,40,{...mk(LEAF),rack:dcNet,vlan:VL.DATA});
 const srv=k.add('server','DC-SRV-1',1880,-120,{...mk(SRV),rack:dcCompute,vlan:VL.DATA,net:{host:{mode:'static',ip:'10.60.10.11',mask:M24,gateway:'10.60.10.1'}} as never});
 const video=k.add('server','DC-VIDEO-1',2120,-120,{...mk(SRV),rack:dcCompute,vlan:VL.DATA,net:{host:{mode:'static',ip:'10.60.10.10',mask:M24,gateway:'10.60.10.1'},services:{http:{enabled:true}}} as never});

 // ── cabling
 const wA=L(ispA,edge1),wB=L(ispB,edge2),peer=L(ispA,ispB);
 const e1c=L(edge1,core),e2c=L(edge2,core),e12=L(edge1,edge2);
 const ca=L(core,acc),cr=L(radius,core),cw=L(core,hqWan),dci=F(core,border);
 const hosts=[{d:pc,v:VL.DATA},{d:phone,v:VL.VOICE},{d:rx,v:VL.VIDEO}].map(h=>({...h,l:L(h.d,acc)}));
 const wanCe=L(hqWan,pe1),c12=L(pe1,p1),c23=L(p1,pe2),ceDc=L(pe2,border);
 const brLinks=branches.map(b=>({...b,ce:L(b.rtr,b.n===1?pe1:pe2),lan:L(b.rtr,b.sw),host:L(b.pc,b.sw)}));
 // the border router has SFP+ ports, the fabric SFP28/QSFP28: pin each link to optics both ends really have
 const bl1=k.link(border,spine,['om4-lc-lc','os2-lc-lc'],{conA:['SFP+'],conZ:['SFP28','SFP+']});
 const sl1=k.link(spine,leaf1,['qsfp28-dac','os2-lc-lc'],{conA:['QSFP28'],conZ:['QSFP28']}),sl2=k.link(spine,leaf2,['qsfp28-dac','os2-lc-lc'],{conA:['QSFP28'],conZ:['QSFP28']});

 const SRVL=(h:string,lf:string)=>k.link(h,lf,['sfp28-dac','om4-lc-lc'],{conA:['SFP28','SFP+'],conZ:['SFP28','SFP+']});
 const srvA=SRVL(srv,leaf1),srvB=SRVL(srv,leaf2),vidA=SRVL(video,leaf1),vidB=SRVL(video,leaf2);
 k.run('HQ-EDGE-1 / HQ-EDGE-2','ISP-A / ISP-B','cat6-ethernet','One circuit per provider, each on its own router: the traffic-engineering policy decides which one is used.');
 k.run('HQ-CORE-1','DC-BORDER-1','os2-lc-lc','Dark fibre between HQ and the data centre: OSPF and PIM run over it, so the campus and the DC are one routed network and multicast can cross.');
 k.run('HQ-WAN-1 / BR1-RTR / BR2-RTR','PE-1 / PE-2','cat6-ethernet','Every site takes an L3VPN hand-off from the provider: the sites are in VRF CORP and the provider core never sees their routes.');
 k.run('DC-LEAF-1 / DC-LEAF-2','DC-SPINE-1','qsfp28-dac','Leaf/spine with an EVPN overlay; each server has one link to each leaf (active-backup bond), and both leaves answer on the same anycast gateway address.');

 // ── HQ internet edge: BGP traffic engineering and NAT, like the bgp-te how-to
 const ifs=(id:string,rows:[port:string,ip:string,mask:string,desc:string,nat?:'inside'|'outside'][])=>rows.flatMap(([p,ip,m,desc,nat])=>
  [`interface ${ifName(k,id,p)}`,`description ${desc}`,`ip address ${ip} ${m}`,...(nat?[`ip nat ${nat}`]:[]),'no shutdown','exit']);
 typeConfig(k,ispA,[...ifs(ispA,[[wA.pa,'192.0.2.1',M30,'customer AS 65010 (HQ-EDGE-1)'],[peer.pa,'100.64.3.1',M30,'peering to ISP-B']]),
  'interface Loopback0','ip address 8.8.8.8 255.255.255.255','exit',
  `router bgp ${CAP.asA}`,'bgp router-id 192.0.2.1',`neighbor 192.0.2.2 remote-as ${CAP.ourAs}`,`neighbor 100.64.3.2 remote-as ${CAP.asB}`,
  'network 8.8.8.8 mask 255.255.255.255','network 192.0.2.0 mask 255.255.255.252','exit']);
 typeConfig(k,ispB,[...ifs(ispB,[[wB.pa,'198.51.100.1',M30,'customer AS 65010 (HQ-EDGE-2)'],[peer.pz,'100.64.3.2',M30,'peering to ISP-A']]),
  'interface Loopback0','ip address 8.8.4.4 255.255.255.255','exit',
  `router bgp ${CAP.asB}`,'bgp router-id 198.51.100.1',`neighbor 198.51.100.2 remote-as ${CAP.ourAs}`,`neighbor 100.64.3.1 remote-as ${CAP.asA}`,
  'network 8.8.4.4 mask 255.255.255.255','network 198.51.100.0 mask 255.255.255.252','exit']);
 const natAclLines=['ip access-list standard NAT','permit 10.50.0.0 0.0.255.255','permit 10.60.0.0 0.0.255.255','permit 10.70.0.0 0.0.255.255','exit'];
 const edgeCfg=(id:string,o:{lo:string;wan:{port:string;ip:string;peer:string;as:number};core:{port:string;ip:string};x:{port:string;ip:string};policy:string[];nbr:string[];other:string})=>typeConfig(k,id,[
  'interface Loopback0',`ip address ${o.lo} ${M32}`,'exit',...natAclLines,...o.policy,
  ...ifs(id,[[o.wan.port,o.wan.ip,M30,`${o.wan.as===CAP.asA?'ISP-A':'ISP-B'} circuit`,'outside'],[o.core.port,o.core.ip,M30,'to HQ-CORE-1','inside'],[o.x.port,o.x.ip,M30,'to the other edge router','inside']]),
  `ip nat inside source list NAT interface ${ifName(k,id,o.wan.port)} overload`,
  'router ospf 1',`router-id ${o.lo}`,`network ${o.lo} 0.0.0.0 area 0`,`network ${o.core.ip} 0.0.0.0 area 0`,`network ${o.x.ip} 0.0.0.0 area 0`,'default-information originate always','exit',
  `router bgp ${CAP.ourAs}`,`bgp router-id ${o.lo}`,`neighbor ${o.wan.peer} remote-as ${o.wan.as}`,...o.nbr,
  `neighbor ${o.other} remote-as ${CAP.ourAs}`,`neighbor ${o.other} update-source Loopback0`,`neighbor ${o.other} next-hop-self`,
  `network ${CAP.lan} mask ${M24}`,'exit']);
 // outbound: prefer ISP-A everywhere. inbound: prepend towards ISP-B so the internet comes back through ISP-A
 edgeCfg(edge1,{lo:'10.255.0.1',wan:{port:wA.pz,ip:'192.0.2.2',peer:'192.0.2.1',as:CAP.asA},core:{port:e1c.pa,ip:'10.0.1.1'},x:{port:e12.pa,ip:'10.0.9.1'},
  policy:['route-map ISP-A-IN permit 10','set local-preference 200','exit'],nbr:['neighbor 192.0.2.1 route-map ISP-A-IN in'],other:'10.255.0.2'});
 edgeCfg(edge2,{lo:'10.255.0.2',wan:{port:wB.pz,ip:'198.51.100.2',peer:'198.51.100.1',as:CAP.asB},core:{port:e2c.pa,ip:'10.0.2.1'},x:{port:e12.pz,ip:'10.0.9.2'},
  policy:['route-map ISP-B-OUT permit 10',`set as-path prepend ${CAP.ourAs} ${CAP.ourAs}`,'set metric 200','exit'],nbr:['neighbor 198.51.100.1 route-map ISP-B-OUT out'],other:'10.255.0.1'});

 // ── HQ core: VLAN gateways, DHCP, PIM rendezvous point, OSPF to the edges, the WAN router and the DC
 const hqVlans=[VL.DATA,VL.VOICE,VL.VIDEO,VL.MGMT,VL.GUEST];
 typeConfig(k,core,['ip routing','ip multicast-routing',`ip pim rp-address ${CAP.rp}`,
  'interface Loopback0',`ip address ${CAP.rp} ${M32}`,'ip pim sparse-mode','exit',
  ...hqVlans.flatMap(v=>[`vlan ${v}`,`name ${VN[v]}`,'exit']),
  ...hqVlans.flatMap(v=>[`ip dhcp excluded-address ${hqNet(v)}.1 ${hqNet(v)}.9`,`ip dhcp pool ${VN[v]}`,`network ${hqNet(v)}.0 ${M24}`,`default-router ${hqNet(v)}.1`,'dns-server 8.8.8.8','exit']),
  'ip access-list extended GUEST-IN',`permit ip any host ${hqNet(VL.GUEST)}.1`,'deny ip any 10.0.0.0 0.255.255.255','permit ip any any','exit',
  ...hqVlans.flatMap(v=>[`interface Vlan${v}`,`description ${VN[v]} gateway`,`ip address ${hqNet(v)}.1 ${M24}`,...(v===VL.VIDEO?['ip pim sparse-mode','ip igmp version 2']:[]),...(v===VL.GUEST?['ip access-group GUEST-IN in']:[]),'no shutdown','exit']),
  /* the core is the HQ gateway, so it is the spanning-tree root too (the build plan pins it; HANDOFF 8b) */
  `spanning-tree vlan 1,${hqVlans.join(',')} priority 24576`,
  `interface ${ifName(k,core,ca.pa)}`,'description trunk to HQ-ACC-1','switchport mode trunk',`switchport trunk allowed vlan ${hqVlans.join(',')}`,'no shutdown','exit',
  `interface ${ifName(k,core,cr.pz)}`,'description RADIUS-1','switchport mode access',`switchport access vlan ${VL.MGMT}`,'no shutdown','exit',
  ...[[e1c.pz,'10.0.1.2','to HQ-EDGE-1'],[e2c.pz,'10.0.2.2','to HQ-EDGE-2'],[cw.pa,'10.0.3.1','to HQ-WAN-1 (L3VPN)'],[dci.pa,'10.0.4.1','dark fibre to the data centre']].flatMap(([p,ip,desc])=>
   [`interface ${ifName(k,core,p)}`,`description ${desc}`,'no switchport',`ip address ${ip} ${M30}`,...(p===dci.pa?['ip pim sparse-mode']:[]),'no shutdown','exit']),
  // the data centre is reached over the dark fibre and the branches through the WAN router
  'ip route 10.60.0.0 255.255.0.0 10.0.4.2','ip route 10.70.0.0 255.255.0.0 10.0.3.2','ip route 10.255.1.0 255.255.255.0 10.0.4.2',
  'router ospf 1',`router-id ${CAP.rp}`,`network ${CAP.rp} 0.0.0.0 area 0`,'network 10.0.0.0 0.0.255.255 area 0','network 10.50.0.0 0.0.255.255 area 0','redistribute static subnets','exit'],{license:'network-advantage'});

 // ── HQ access: 802.1X for the PC, MAB for the phone, guest VLAN on failure (the dot1x-nac how-to)
 const authPort=(port:string,desc:string)=>[`interface ${ifName(k,acc,port)}`,`description ${desc}`,'switchport mode access',`switchport access vlan ${VL.DATA}`,
  'authentication order dot1x mab','authentication priority dot1x mab',`authentication event fail action authorize vlan ${VL.GUEST}`,`authentication event no-response action authorize vlan ${VL.GUEST}`,
  'authentication port-control auto','mab','dot1x pae authenticator','no shutdown','exit'];
 typeConfig(k,acc,['aaa new-model','radius server RADIUS-1',`address ipv4 ${hqNet(VL.MGMT)}.20 auth-port 1812 acct-port 1813`,`key ${CAP.radiusKey}`,'exit',
  'aaa group server radius NAC','server name RADIUS-1','exit','aaa authentication dot1x default group NAC','aaa authorization network default group NAC','dot1x system-auth-control',
  ...hqVlans.flatMap(v=>[`vlan ${v}`,`name ${VN[v]}`,'exit']),
  `interface Vlan${VL.MGMT}`,'description switch management','ip address 10.50.99.2 255.255.255.0','no shutdown','exit',`ip default-gateway ${hqNet(VL.MGMT)}.1`,
  `interface ${ifName(k,acc,ca.pz)}`,'description trunk to HQ-CORE-1','switchport mode trunk',`switchport trunk allowed vlan ${hqVlans.join(',')}`,'no shutdown','exit',
  ...authPort(hosts[0].l.pz,'HQ-PC-1 (802.1X)'),...authPort(hosts[1].l.pz,'HQ-PHONE-1 (MAB)'),
  // the video receiver sits in the video VLAN without authentication: it is a fixed appliance on a locked port
  `interface ${ifName(k,acc,hosts[2].l.pz)}`,'description HQ-RX-1 (video receiver)','switchport mode access',`switchport access vlan ${VL.VIDEO}`,'no shutdown','exit']);
 {const sess=createNetRuntime().authSessions?.(k.b,acc)??[];const mac=sess.find(s=>s.port===hosts[1].l.pz)?.mac;
  if(mac)(k.d(radius).net as {services:{radius:{mab:{mac:string;vlan?:number}[]}}}).services.radius.mab=[{mac,vlan:VL.VOICE}];}

 // ── the MPLS L3VPN: PE-1 ─ P-1 ─ PE-2, VRF CORP, every site an eBGP CE
 const ldp=['mpls label protocol ldp','mpls ldp router-id Loopback0 force'];
 const coreIf=(id:string,port:string,ip:string,desc:string)=>[`interface ${ifName(k,id,port)}`,`description ${desc}`,`ip address ${ip} ${M30}`,'mpls ip','no shutdown','exit'];
 typeConfig(k,p1,[...ldp,'interface Loopback0','ip address 10.0.0.2 255.255.255.255','exit',...coreIf(p1,c12.pz,'10.0.12.2','core to PE-1'),...coreIf(p1,c23.pa,'10.0.23.1','core to PE-2'),
  'router ospf 1','router-id 10.0.0.2','network 10.0.0.2 0.0.0.0 area 0','network 10.0.12.0 0.0.0.3 area 0','network 10.0.23.0 0.0.0.3 area 0','exit']);
 const vrfDef=[`vrf definition ${CAP.vrf}`,`rd ${CAP.rd}`,'address-family ipv4',`route-target export ${CAP.rd}`,`route-target import ${CAP.rd}`,'exit-address-family','exit'];
 const peCfg=(id:string,o:{lo:string;core:{port:string;ip:string};peer:string;ces:{port:string;ip:string;peerIp:string;as:number;desc:string}[]})=>typeConfig(k,id,[
  ...vrfDef,...ldp,'interface Loopback0',`ip address ${o.lo} ${M32}`,'exit',...coreIf(id,o.core.port,o.core.ip,'core to P-1'),
  ...o.ces.flatMap(c=>[`interface ${ifName(k,id,c.port)}`,`description ${c.desc}`,`vrf forwarding ${CAP.vrf}`,`ip address ${c.ip} ${M30}`,'no shutdown','exit']),
  'router ospf 1',`router-id ${o.lo}`,`network ${o.lo} 0.0.0.0 area 0`,`network ${o.core.ip} 0.0.0.0 area 0`,'exit',
  `router bgp ${CAP.provider}`,`bgp router-id ${o.lo}`,`neighbor ${o.peer} remote-as ${CAP.provider}`,`neighbor ${o.peer} update-source Loopback0`,
  'address-family vpnv4',`neighbor ${o.peer} activate`,`neighbor ${o.peer} send-community extended`,'exit-address-family',
  `address-family ipv4 vrf ${CAP.vrf}`,...o.ces.flatMap(c=>[`neighbor ${c.peerIp} remote-as ${c.as}`,`neighbor ${c.peerIp} activate`]),'exit-address-family','exit']);
 peCfg(pe1,{lo:'10.0.0.1',core:{port:c12.pa,ip:'10.0.12.1'},peer:'10.0.0.3',
  ces:[{port:wanCe.pz,ip:'172.16.1.1',peerIp:'172.16.1.2',as:CAP.ourAs,desc:'HQ (AS 65010)'},{port:brLinks[0].ce.pz,ip:'172.16.11.1',peerIp:'172.16.11.2',as:CAP.brAs[0],desc:'Branch 1'}]});
 peCfg(pe2,{lo:'10.0.0.3',core:{port:c23.pz,ip:'10.0.23.2'},peer:'10.0.0.1',
  ces:[{port:ceDc.pa,ip:'172.16.2.1',peerIp:'172.16.2.2',as:CAP.ourAs,desc:'Data centre (AS 65010)'},{port:brLinks[1].ce.pz,ip:'172.16.12.1',peerIp:'172.16.12.2',as:CAP.brAs[1],desc:'Branch 2'}]});
 // HQ's CE: it learns the branches and the DC over the VPN and redistributes them into the campus OSPF
 typeConfig(k,hqWan,['interface Loopback0','ip address 10.255.0.31 255.255.255.255','exit',
  ...ifs(hqWan,[[wanCe.pa,'172.16.1.2',M30,'L3VPN hand-off from PE-1'],[cw.pz,'10.0.3.2',M30,'to HQ-CORE-1']]),
  'router ospf 1','router-id 10.255.0.31','network 10.255.0.31 0.0.0.0 area 0','network 10.0.3.2 0.0.0.0 area 0','redistribute bgp 65010 subnets','exit',
  `router bgp ${CAP.ourAs}`,'bgp router-id 10.255.0.31',`neighbor 172.16.1.1 remote-as ${CAP.provider}`,'redistribute ospf 1','exit']);
 // the branches: a LAN, DHCP and eBGP to the provider
 for(const b of brLinks){const base=`10.70.${b.n}`,as=CAP.brAs[b.n-1],ce=b.n===1?'172.16.11':'172.16.12';
  typeConfig(k,b.rtr,[...ifs(b.rtr,[[b.ce.pa,`${ce}.2`,M30,`L3VPN hand-off from PE-${b.n}`],[b.lan.pa,`${base}.1`,M24,`Branch ${b.n} LAN`]]),
   `ip dhcp excluded-address ${base}.1 ${base}.9`,`ip dhcp pool BR${b.n}`,`network ${base}.0 ${M24}`,`default-router ${base}.1`,'dns-server 8.8.8.8','exit',
   `router bgp ${as}`,`bgp router-id ${base}.1`,`neighbor ${ce}.1 remote-as ${CAP.provider}`,`network ${base}.0 mask ${M24}`,'exit']);
  typeConfig(k,b.sw,[`interface ${ifName(k,b.sw,b.lan.pz)}`,`description to BR${b.n}-RTR`,'switchport mode access','switchport access vlan 1','no shutdown','exit',
   `interface ${ifName(k,b.sw,b.host.pz)}`,`description BR${b.n}-PC-1`,'switchport mode access','switchport access vlan 1','no shutdown','exit']);
  dr.dhcp.push(b.pc);}

 // ── the data centre: a leaf pair with an EVPN/VXLAN overlay, a spine, and a border router to the WAN and HQ
 const DC_LEAF_AS=65201,DC_SPINE_AS=65200,dcSn='10.60.10';
 typeConfig(k,spine,['ip routing','interface Loopback0','ip address 10.255.1.1/32','exit',
  ...[[sl1.pa,'10.201.1.0','to DC-LEAF-1'],[sl2.pa,'10.201.2.0','to DC-LEAF-2'],[bl1.pz,'10.201.3.0','to DC-BORDER-1']].flatMap(([p,ip,desc])=>
   [`interface ${ifName(k,spine,p)}`,`description ${desc}`,'no switchport',`ip address ${ip}/31`,'mtu 9214','no shutdown','exit']),
  'router multicast','ipv4','routing','exit','exit','router pim sparse-mode','ipv4',`rp address ${CAP.rp}`,'exit','exit',
  ...[sl1.pa,sl2.pa,bl1.pz].flatMap(p=>[`interface ${ifName(k,spine,p)}`,'pim ipv4 sparse-mode','exit']),
  'router bgp '+DC_SPINE_AS,'router-id 10.255.1.1',`neighbor 10.201.1.1 remote-as ${DC_LEAF_AS}`,`neighbor 10.201.2.1 remote-as ${DC_LEAF_AS+1}`,'neighbor 10.201.3.1 remote-as 65210',
  'network 10.255.1.1/32','exit'],{flavor:'eos'});
 const leafCfg=(id:string,side:0|1,up:{port:string;ip:string},srvPorts:string[])=>{
  const lo=`10.255.1.${10+side}`,vtep=`10.255.2.${10+side}`,as=DC_LEAF_AS+side;
  typeConfig(k,id,['ip routing',`vlan ${VL.DATA}`,`name ${VN[VL.DATA]}`,'exit',
   'interface Loopback0',`ip address ${lo}/32`,'exit','interface Loopback1','description VTEP',`ip address ${vtep}/32`,'exit',
   `interface ${ifName(k,id,up.port)}`,'description to DC-SPINE-1','no switchport',`ip address ${up.ip}/31`,'mtu 9214','pim ipv4 sparse-mode','no shutdown','exit',
   ...srvPorts.flatMap((p,i)=>[`interface ${ifName(k,id,p)}`,`description ${['DC-SRV-1','DC-VIDEO-1'][i]}`,'switchport mode access',`switchport access vlan ${VL.DATA}`,'no shutdown','exit']),
   // the anycast gateway: the same address on both leaves (what EVPN gives you), so a bonded server keeps its gateway
   // whichever link is active, and there is no layer-2 peer link to loop through
   `interface Vlan${VL.DATA}`,'description server subnet (anycast gateway)',`ip address ${dcSn}.1/24`,'ip pim sparse-mode','ip igmp version 2','no shutdown','exit',
   `router bgp ${as}`,`router-id ${lo}`,`neighbor ${up.ip.replace(/1$/,'0')} remote-as ${DC_SPINE_AS}`,`network ${lo}/32`,`network ${vtep}/32`,`network ${dcSn}.0/24`,'exit',
   'router multicast','ipv4','routing','exit','exit','router pim sparse-mode','ipv4',`rp address ${CAP.rp}`,'exit','exit'],{flavor:'eos'});
  return {lo,vtep,as};
 };
 const l1=leafCfg(leaf1,0,{port:sl1.pz,ip:'10.201.1.1'},[srvA.pz,vidA.pz]);
 const l2=leafCfg(leaf2,1,{port:sl2.pz,ip:'10.201.2.1'},[srvB.pz,vidB.pz]);
 // the EVPN overlay between the two VTEPs (the rendering the dc-evpn how-to teaches)
 for(const [id,me,other] of [[leaf1,l1,l2],[leaf2,l2,l1]] as const){const n=k.net(id);
  (n as unknown as {eos?:Record<string,unknown>}).eos={...(n as unknown as {eos?:Record<string,unknown>}).eos,
   vxlan:{src:'Loopback1',udp:4789,vlanVni:{[String(VL.DATA)]:10000+VL.DATA},vrfVni:{},flood:[other.vtep]},
   evpn:{peers:[other.vtep],macvrf:{[String(VL.DATA)]:{rd:`${me.vtep}:${10000+VL.DATA}`,rt:[`${10000+VL.DATA}:${10000+VL.DATA}`]}}}};}
 // the servers bond one link to each leaf: active-backup, so a leaf, cable or NIC can fail
 for(const [host,a,bb] of [[srv,srvA,srvB],[video,vidA,vidB]] as const)
  ((k.net(host) as {hostExtra?:{bond?:unknown}}).hostExtra??={}).bond={name:'bond0',mode:'active-backup',members:[a.pa,bb.pa]};
 // the border router: eBGP to the spine, the L3VPN hand-off, the dark fibre to HQ, and PIM everywhere
 typeConfig(k,border,['ip multicast-routing',`ip pim rp-address ${CAP.rp}`,
  'interface Loopback0','ip address 10.255.1.21 255.255.255.255','ip pim sparse-mode','exit',
  ...ifs(border,[[bl1.pa,'10.201.3.1',M30,'to DC-SPINE-1'],[ceDc.pz,'172.16.2.2',M30,'L3VPN hand-off from PE-2'],[dci.pz,'10.0.4.2',M30,'dark fibre to HQ']]),
  `interface ${ifName(k,border,bl1.pa)}`,'ip pim sparse-mode','exit',`interface ${ifName(k,border,dci.pz)}`,'ip pim sparse-mode','exit',
  'router ospf 1','router-id 10.255.1.21','network 10.255.1.21 0.0.0.0 area 0','network 10.0.4.2 0.0.0.0 area 0','redistribute bgp 65210 subnets','exit',
  'router bgp 65210','bgp router-id 10.255.1.21',`neighbor 10.201.3.0 remote-as ${DC_SPINE_AS}`,`neighbor 172.16.2.1 remote-as ${CAP.provider}`,
  'redistribute ospf 1','exit']);
 // the spine has to know the way back to HQ (the campus prefixes arrive from the border router)
 typeConfig(k,spine,[`router bgp ${DC_SPINE_AS}`,'neighbor 10.201.3.1 remote-as 65210','exit'],{flavor:'eos'});
 // HSRP is not needed at HQ (one core), but the DC leaves share their gateway: record it for the design story
 void fhrpEntry;

 for(const rk of k.b.racks)k.powerRack(rk.id);
 /* EOS uses one BGP path unless told otherwise: the spine shares traffic over both leaves */
 for(const d of k.b.devices)if(d.modelKey?.startsWith('arista-')){const bg=d.net?.bgp as {neighbors:unknown[];maxPaths?:number}|undefined;if(bg&&bg.neighbors.length>1)bg.maxPaths=bg.neighbors.length;}
 k.finishPower();k.opticItems();
 k.item('Provider router (ISP)','router',mk(ISP),2,'ISP-A and ISP-B: two independent providers that also peer with each other.');
 k.item('HQ edge router','router',mk(RTR),2,'One per provider: NAT, the traffic-engineering policy and iBGP to its partner.');
 k.item('HQ core switch','switch',mk(SW),1,'VLAN gateways, DHCP, OSPF to everything and the multicast rendezvous point.');
 k.item('HQ access switch','switch',mk(SW),1,'802.1X and MAB on every user port, with a guest VLAN for failures.');
 k.item('HQ WAN router (CE)','router',mk(RTR),1,'The L3VPN hand-off at HQ: eBGP to the provider, redistributed into the campus OSPF.');
 k.item('Provider edge / core router','router',mk(RTR),3,'PE-1 and PE-2 hold VRF CORP and MP-BGP VPNv4; P-1 only switches labels.');
 k.item('Branch router','router',mk(RTR),2,'One per branch: the L3VPN hand-off, the branch LAN and DHCP.');
 k.item('Branch switch','switch',mk(BRSW),2,'One per branch for the desks.');
 k.item('DC border router','router',mk(RTR),1,'eBGP to the fabric spine, the L3VPN hand-off and the dark fibre to HQ, with PIM on both.');
 k.item('DC spine','switch',mk(SPINE),1,'The fabric spine: eBGP to both leaves and the border router.');
 k.item('DC leaf','switch',mk(LEAF),2,'A pair: every server bonded to both, with an anycast gateway and an EVPN/VXLAN overlay between them.');
 k.item('Server','server',mk(SRV),3,'RADIUS at HQ; the application server and the video source in the data centre.');
 k.item('Desktop / receiver','workstation',mk(PC),4,'An 802.1X user and a video receiver at HQ, one PC per branch.');
 k.item('IP phone','phone',mk(PHONE),1,'Let in by MAB into the voice VLAN.');

 dr.title='Enterprise HQ + data centre + WAN (capstone)';
 dr.summary='One company, every hard design at once: an HQ campus whose user ports authenticate with 802.1X and MAB, two providers with BGP traffic engineering at the edge, an MPLS L3VPN carrying two branches in VRF CORP, a data centre with an EVPN/VXLAN leaf pair and dual-homed servers, dark fibre between HQ and the data centre, and a multicast video stream from the data centre to a receiver at HQ.';
 dr.topology='ISP-A / ISP-B ⇄ HQ-EDGE-1 / HQ-EDGE-2 ⇄ HQ-CORE-1 ⇄ HQ-ACC-1 (802.1X) · HQ-CORE-1 ⇄ dark fibre ⇄ DC-BORDER-1 ⇄ DC-SPINE-1 ⇄ DC-LEAF-1 / DC-LEAF-2 ⇄ servers · HQ-WAN-1 / BR1-RTR / BR2-RTR ⇄ PE-1 ⇄ P-1 ⇄ PE-2 (VRF CORP)';
 dr.vlans=hqVlans.map(v=>({id:v,name:VN[v],subnet:`${hqNet(v)}.0/24`,gateway:`${hqNet(v)}.1`,
  purpose:v===VL.DATA?'Authenticated users (assigned by RADIUS)':v===VL.VOICE?'IP phones (MAB)':v===VL.VIDEO?'Video receivers; PIM and IGMP run here':v===VL.MGMT?'Switch management and RADIUS':'Failed or unknown endpoints: no internal access'}));
 dr.vlans.push({id:VL.DATA,name:'DC-DATA',subnet:`${dcSn}.0/24`,gateway:`${dcSn}.1`,purpose:'Data-centre servers; the gateway is anycast on both leaves and the VLAN is stretched by VXLAN'});
 dr.rationale.push(
  'Each design keeps its own job: BGP policy decides which provider carries internet traffic, the L3VPN carries the branches, dark fibre carries the data centre, and 802.1X decides who gets on at HQ. Nothing is load-bearing twice.',
  'The campus and the data centre are one OSPF domain over the dark fibre, which is what lets PIM build a multicast tree from the data centre to an HQ receiver. The branches are a separate address family (VPNv4) and reach the DC through the provider.',
  'HQ-WAN-1 and DC-BORDER-1 are the two places where the VPN meets the enterprise: each redistributes between eBGP (to the provider) and OSPF (inside), so neither the provider core nor the campus has to know the other\'s topology.',
  'Both HQ edge routers NAT to their own circuit. Traffic prefers ISP-A because local-preference 200 is applied inbound on HQ-EDGE-1 and shared by iBGP; the prepend and MED on HQ-EDGE-2 ask the internet to come back the same way.',
  'In the data centre the two leaves share one anycast gateway and every server bonds a link to each: a leaf, a cable or a NIC can fail with no outage, and VXLAN with EVPN stretches the server VLAN across the pair.');
 dr.config.push(
  'HQ edge: NAT list, `route-map ISP-A-IN` with local-preference 200 inbound on HQ-EDGE-1, `route-map ISP-B-OUT` with `set as-path prepend` and `set metric 200` outbound on HQ-EDGE-2, iBGP between the two with next-hop-self, OSPF with `default-information originate always` into the campus.',
  'HQ core: SVIs and DHCP pools for VLANs 10/20/30/99/900, `spanning-tree vlan 1,10,20,30,99,900 priority 24576` (the gateway is the root), `ip pim rp-address 10.255.0.21` with the RP on its own loopback, PIM on the video VLAN and the dark fibre, and `ip access-group GUEST-IN in` on the guest VLAN.',
  'HQ access: `aaa new-model`, the RADIUS server and group, `dot1x system-auth-control`, and per-port `authentication order dot1x mab` with the guest VLAN on failure.',
  'Provider: `vrf definition CORP` with RD/RT 65000:10 on both PEs, `mpls ip` on the core links, `mpls ldp router-id Loopback0 force`, MP-BGP `address-family vpnv4`, and an `address-family ipv4 vrf CORP` neighbour per site.',
  'Data centre: eBGP leaf↔spine↔border, Loopback1 VTEPs with VXLAN VNI 10010 and EVPN between them, one anycast gateway address on both leaves, and `active-backup` bonds on the servers.');
 dr.warnings.push(
  'Multicast crosses the dark fibre, not the L3VPN: multicast VPN (mVPN) is not simulated, so a branch cannot join the stream.',
  'The HQ core is a single switch: a real campus of this size would run a pair with a shared gateway (the dual-ISP campus how-to shows that design).');
 dr.scale={maxUsers:200,uplinkGbps:10,oversubscription:'1 Gb/s campus access, 10 Gb/s dark fibre, 100 Gb/s DC fabric'};
 dr.dhcp.push(pc,phone);
 dr.probes.push(
  {label:'HQ user reaches the internet (through the preferred provider)',from:pc,to:'8.8.8.8',expect:'reach'},
  {label:'HQ user reaches the data centre over the dark fibre',from:pc,to:{dev:srv},expect:'reach'},
  {label:'Branch 1 reaches the data centre across the L3VPN',from:brLinks[0].pc,to:{dev:srv},expect:'reach'},
  {label:'Branch 2 reaches the data centre across the L3VPN',from:brLinks[1].pc,to:{dev:srv},expect:'reach'},
  {label:'Branch 1 reaches the HQ user across the L3VPN',from:brLinks[0].pc,to:{dev:pc},expect:'reach'}, /* was HQ's VLAN 99, which PROTECT-MGMT keeps users out of since 2026-12-13 */
  {label:'The data centre reaches the internet',from:srv,to:'8.8.8.8',expect:'reach'});
 const byName=(b:Board,n:string)=>b.devices.find(d=>d.name===n)?.id??'';
 const chk=(label:string,ok:boolean,detail:string):Check=>({label:ok?label:`${label} — ${detail}`,ok});
 const extra=(b:Board):Check[]=>{
  const rt=createNetRuntime();
  const sess=rt.authSessions?.(b,byName(b,'HQ-ACC-1'))??[];
  const at=(n:string)=>{const id=byName(b,n);const c=b.cables.find(x=>x.a.device===id||x.b.device===id);const p=c?(c.a.device===id?c.b.port:c.a.port):'';return sess.find(x=>x.port===p);};
  const user=at('HQ-PC-1'),ph=at('HQ-PHONE-1');
  const best=(rt.bgpTable?.(b,byName(b,'HQ-EDGE-2'))??[]).find(r=>r.prefix==='8.8.8.8')?.paths.find(p=>p.best);
  const vpn=(rt as {vpnv4Table?:(b:Board,d:string)=>{rd:string;prefix:string}[]}).vpnv4Table?.(b,byName(b,'PE-1'))??[];
  const lf=rt.lfib?.(b,byName(b,'P-1'))??[];
  const strm=rt.mcastSend?.(b,byName(b,'DC-VIDEO-1'),CAP.group,{count:1});
  const got=new Set((strm?.receivers??[]).map(r=>typeof r==='string'?r:(r as {device?:string}).device??''));
  const bond=(b.devices.find(d=>d.name==='DC-SRV-1')?.net?.hostExtra as {bond?:{members:string[]}}|undefined)?.bond;
  const pPrefix=rt.routes(b,byName(b,'P-1')).filter(r=>/^10\.(50|60|70)\./.test(r.prefix));
  return [
   chk('HQ-PC-1 is authorised by 802.1X into the data VLAN',Boolean(user&&user.method==='dot1x'&&user.status==='authorized'&&user.vlan===VL.DATA),user?`${user.method} ${user.status} VLAN ${user.vlan??'none'}`:'no session'),
   chk('HQ-PHONE-1 is authorised by MAB into the voice VLAN',Boolean(ph&&ph.method==='mab'&&ph.vlan===VL.VOICE),ph?`${ph.method} ${ph.status} VLAN ${ph.vlan??'none'}`:'no session'),
   chk('Outbound traffic engineering: HQ-EDGE-2 prefers the ISP-A path (local-preference 200)',Boolean(best&&best.ibgp&&best.localPref===200),best?`best via ${best.nextHop}, LP ${best.localPref}`:'no route to 8.8.8.8'),
   chk('The L3VPN carries all three sites in VRF CORP',new Set(vpn.map(r=>r.prefix)).size>=3,`${vpn.length} VPNv4 route(s) on PE-1`),
   chk('P-1 label-switches and holds no customer route',lf.length>0&&pPrefix.length===0,pPrefix.length?`P-1 has ${pPrefix.map(r=>r.prefix).join(', ')}`:'no labels on P-1'),
   chk('DC-SRV-1 is bonded to both leaves',bond?.members.length===2,`bond members: ${bond?.members.join(', ')??'none'}`),
   chk('The video stream reaches the HQ receiver',got.has(byName(b,'HQ-RX-1')),`receivers: ${[...got].map(x=>b.devices.find(d=>d.id===x)?.name??x).join(', ')||'none'}`)];};
 void req;
 return Object.assign(dr,{extra});
}
export const CAPSTONE_DEVICES=['ISP-A','ISP-B','HQ-EDGE-1','HQ-EDGE-2','HQ-CORE-1','HQ-ACC-1','HQ-PC-1','HQ-PHONE-1','HQ-RX-1','RADIUS-1','HQ-WAN-1','PE-1','P-1','PE-2',
 'BR1-RTR','BR1-SW','BR1-PC-1','BR2-RTR','BR2-SW','BR2-PC-1','DC-BORDER-1','DC-SPINE-1','DC-LEAF-1','DC-LEAF-2','DC-SRV-1','DC-VIDEO-1'] as const;
