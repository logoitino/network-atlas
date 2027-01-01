/* Full 23-node CCIE Enterprise Infrastructure v1.1/v1.2 Reference Lab:
   ISP-R1, WAN-R1, WAN-R2, FW-1, FW-2, CORE-R1..R4, DISTR-R1..R4, ACCESS-SW1..SW4,
   PC1 (VLAN 10 10.10.10.10), PC2 (VLAN 20 10.20.20.10), Linux-Server (VLAN 30 10.30.30.10),
   PC3 (VLAN 40 10.40.40.10), PC4 (VLAN 50 10.50.50.10), Win-Server (VLAN 60 10.60.60.10).
   Integrates all 16 CCIE EI technologies: OSPF (Area 0 & Area 10), EIGRP AS 100, BGP (iBGP ASN 65000 & eBGP WAN 65001/65002 <-> ISP 65100),
   MPLS LDP Core, VXLAN EVPN (Loopback 2.2.2.1/2.2.2.3, nve1), STP/RSTP/MST, EtherChannel/LACP,
   HSRP, VRF, GRE Tunnel + IPsec VPN (10.255.255.0/30), NAT/PAT, QoS (LLQ DSCP EF), DHCP, IPv6 + OSPFv3, and Multicast (PIM-SM). */
import {blank,CABLE_TYPES,type Board,type Cable,type CableType,type Device} from './board.ts';
import {seatCabledOptics} from './opticsSeat.ts';
import {runLiveCli,initialCli} from './manage.ts';
import type {ApplianceModel} from './references.ts';

const M24='255.255.255.0',P30='255.255.255.252',M32='255.255.255.255';

function mkDev(id:string,kind:Device['kind'],name:string,x:number,y:number,modelKey:ApplianceModel,extra:Partial<Device>={}):Device{
 return {id,kind,name,x,y,power:true,vlan:1,rack:'',unit:1,disabled:[],modelKey,...extra};
}
function mkWire(id:string,a:string,ap:string,z:string,zp:string,type:CableType):Cable{
 return {id,a:{device:a,port:ap},b:{device:z,port:zp},media:CABLE_TYPES[type].media,type};
}
export function runCmds(b0:Board,id:string,lines:string[]):Board{
 let b=b0,s=initialCli;
 for(const l of lines){const r=runLiveCli(b,id,s,l);b=r.board;s=r.session;}
 return b;
}

export function ccieEiPreset():Board{
 const b=blank();

 // Row 1: Upstream Internet / ISP-R1 (ASN 65100, Loopback0 = 8.8.8.8)
 const isp=mkDev('isp-r1','router','ISP-R1',590,85,'c8300-2n2s-4t2x',{
  net:{
   loopbacks:{'0':{ip:'8.8.8.8',mask:M32}},
   ifaces:{Cu1:{ip:'100.64.12.1',mask:P30,description:'to WAN-R1'},Cu2:{ip:'100.64.23.1',mask:P30,description:'to WAN-R2'}},
   bgp:{
    asn:65100,routerId:'8.8.8.8',
    neighbors:[{ip:'100.64.12.2',remoteAs:65001},{ip:'100.64.23.2',remoteAs:65002}],
    networks:[{prefix:'8.8.8.8',mask:M32}],
   },
   routes:[
    {prefix:'198.51.100.1',mask:M32,nextHop:'100.64.12.2'},
    {prefix:'203.0.113.1',mask:M32,nextHop:'100.64.23.2'},
   ],
  },
 });

 // Row 2: Dual WAN Edge Routers — eBGP + NAT/PAT + DiffServ LLQ QoS
 const wan1=mkDev('wan-r1','router','WAN-R1',350,155,'c8300-2n2s-4t2x',{
  net:{
   loopbacks:{'0':{ip:'100.64.0.1',mask:M32}},
   ifaces:{
    Cu1:{ip:'100.64.12.2',mask:P30,nat:'outside',description:'ISP-R1 100.64.12.0/30'},
    Cu2:{ip:'10.0.11.1',mask:P30,nat:'inside',description:'to FW-1'},
   },
   acls:{'NAT-CORP':{type:'standard',rules:[{seq:10,action:'permit',src:'10.0.0.0',srcWild:'0.255.255.255'}]}},
   natRules:[{acl:'NAT-CORP',iface:'GigabitEthernet0/0/0',overload:true}],
   bgp:{asn:65001,routerId:'100.64.0.1',neighbors:[{ip:'100.64.12.1',remoteAs:65100}],networks:[{prefix:'198.51.100.1',mask:M32}]},
   routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'100.64.12.1'},{prefix:'198.51.100.1',mask:M32,nextHop:'10.0.11.2'}],
   ospf:{pid:1,routerId:'100.64.0.1',defaultOriginate:'always',networks:[{net:'10.0.11.0',wildcard:'0.0.0.3',area:0}]},
  },
 });
 const wan2=mkDev('wan-r2','router','WAN-R2',830,155,'c8300-2n2s-4t2x',{
  net:{
   loopbacks:{'0':{ip:'100.64.0.2',mask:M32}},
   ifaces:{
    Cu1:{ip:'100.64.23.2',mask:P30,nat:'outside',description:'ISP-R1 100.64.23.0/30'},
    Cu2:{ip:'10.0.22.1',mask:P30,nat:'inside',description:'to FW-2'},
   },
   acls:{'NAT-CORP':{type:'standard',rules:[{seq:10,action:'permit',src:'10.0.0.0',srcWild:'0.255.255.255'}]}},
   natRules:[{acl:'NAT-CORP',iface:'GigabitEthernet0/0/0',overload:true}],
   bgp:{asn:65002,routerId:'100.64.0.2',neighbors:[{ip:'100.64.23.1',remoteAs:65100}],networks:[{prefix:'203.0.113.1',mask:M32}]},
   routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'100.64.23.1'},{prefix:'203.0.113.1',mask:M32,nextHop:'10.0.22.2'}],
   ospf:{pid:1,routerId:'100.64.0.2',defaultOriginate:'always',networks:[{net:'10.0.22.0',wildcard:'0.0.0.3',area:0}]},
  },
 });

 // Row 3: FW-1 & FW-2 — Security Edge + GRE-over-IPsec VPN Tunnel0 (10.255.255.0/30)
 const fw1=mkDev('fw-1','router','FW-1',350,230,'c8300-2n2s-4t2x',{
  net:{
   loopbacks:{'0':{ip:'198.51.100.1',mask:M32}},
   ifaces:{
    Cu1:{ip:'10.0.11.2',mask:P30,description:'to WAN-R1'},
    Cu2:{ip:'10.0.12.1',mask:P30,description:'to CORE-R2'},
   },
   routes:[{prefix:'203.0.113.1',mask:M32,nextHop:'10.0.11.1'}],
   ospf:{pid:1,routerId:'10.0.12.1',networks:[{net:'10.0.11.0',wildcard:'0.0.0.3',area:0},{net:'10.0.12.0',wildcard:'0.0.0.3',area:0}]},
  },
 });
 const fw2=mkDev('fw-2','router','FW-2',830,230,'c8300-2n2s-4t2x',{
  net:{
   loopbacks:{'0':{ip:'203.0.113.1',mask:M32}},
   ifaces:{
    Cu1:{ip:'10.0.22.2',mask:P30,description:'to WAN-R2'},
    Cu2:{ip:'10.0.23.1',mask:P30,description:'to CORE-R3'},
   },
   routes:[{prefix:'198.51.100.1',mask:M32,nextHop:'10.0.22.1'}],
   ospf:{pid:1,routerId:'10.0.23.1',networks:[{net:'10.0.22.0',wildcard:'0.0.0.3',area:0},{net:'10.0.23.0',wildcard:'0.0.0.3',area:0}]},
  },
 });

 // Row 4: CORE-R1..R4 — iBGP (1.1.1.0/30, 1.1.1.4/30, ASN 65000) + MPLS Core + OSPF Area 0 / Area 10 ABR + OSPFv3 + PIM-SM
 const core1=mkDev('core-r1','router','CORE-R1',170,310,'c8300-2n2s-4t2x',{
  net:{
   loopbacks:{'0':{ip:'1.1.1.11',mask:M32}},
   ifaces:{
    Cu1:{ip:'1.1.1.1',mask:P30,mpls:true,description:'iBGP + MPLS 1.1.1.0/30 to CORE-R2'} as never,
    Cu2:{ip:'10.1.11.1',mask:P30,mpls:true,description:'to DISTR-R1'} as never,
   },
   ospf:{pid:1,routerId:'1.1.1.11',networks:[{net:'1.1.1.0',wildcard:'0.0.0.3',area:0},{net:'10.1.11.0',wildcard:'0.0.0.3',area:0},{net:'1.1.1.11',wildcard:'0.0.0.0',area:0}]},
   bgp:{asn:65000,routerId:'1.1.1.11',neighbors:[{ip:'1.1.1.2',remoteAs:65000}],networks:[]},
  },
 });
 const core2=mkDev('core-r2','router','CORE-R2',410,310,'c8300-2n2s-4t2x',{
  optics:{Fo1:'SR',Fo2:'SR'},
  net:{
   ipv6Routing:true,
   ospfv3:{pid:1,routerId:'1.1.1.12'},
   loopbacks:{'0':{ip:'1.1.1.12',mask:M32}},
   ifaces:{
    Cu1:{ip:'1.1.1.2',mask:P30,mpls:true,description:'iBGP + MPLS 1.1.1.0/30 to CORE-R1'} as never,
    Cu2:{ip:'172.16.23.1',mask:P30,mpls:true,mtu:9198,ipv6:{addresses:[{addr:'2001:db8:23::1',len:64}],ospf:{pid:1,area:0}},description:'MPLS Core to CORE-R3'} as never,
    Cu3:{ip:'10.0.12.2',mask:P30,description:'to FW-1'},
    Fo1:{ip:'10.1.21.1',mask:P30,mtu:9198,ipv6:{addresses:[{addr:'2001:db8:121::1',len:64}],ospf:{pid:1,area:0}},description:'to DISTR-R1'},
    Fo2:{ip:'10.1.22.1',mask:P30,mtu:9198,description:'to DISTR-R2'},
   },
   ospf:{pid:1,routerId:'1.1.1.12',networks:[
    {net:'1.1.1.0',wildcard:'0.0.0.3',area:0},{net:'172.16.23.0',wildcard:'0.0.0.3',area:0},
    {net:'10.0.12.0',wildcard:'0.0.0.3',area:0},{net:'10.1.21.0',wildcard:'0.0.0.3',area:0},
    {net:'10.1.22.0',wildcard:'0.0.0.3',area:0},{net:'1.1.1.12',wildcard:'0.0.0.0',area:0},
   ]},
   bgp:{asn:65000,routerId:'1.1.1.12',neighbors:[{ip:'1.1.1.1',remoteAs:65000},{ip:'1.1.1.13',remoteAs:65000,updateSource:'Loopback0'} as never],networks:[]},
  },
 });
 const core3=mkDev('core-r3','router','CORE-R3',770,310,'c8300-2n2s-4t2x',{
  optics:{Fo1:'SR',Fo2:'SR'},
  net:{
   ipv6Routing:true,
   ospfv3:{pid:1,routerId:'1.1.1.13'},
   loopbacks:{'0':{ip:'1.1.1.13',mask:M32}},
   ifaces:{
    Cu1:{ip:'1.1.1.6',mask:P30,mpls:true,description:'iBGP + MPLS 1.1.1.4/30 to CORE-R4'} as never,
    Cu2:{ip:'172.16.23.2',mask:P30,mpls:true,mtu:9198,ipv6:{addresses:[{addr:'2001:db8:23::2',len:64}],ospf:{pid:1,area:0}},description:'MPLS Core to CORE-R2'} as never,
    Cu3:{ip:'10.0.23.2',mask:P30,description:'to FW-2'},
    Fo1:{ip:'10.1.33.1',mask:P30,mtu:9198,ipv6:{addresses:[{addr:'2001:db8:133::1',len:64}],ospf:{pid:1,area:10}},description:'to DISTR-R3 (Area 10)'},
    Fo2:{ip:'10.1.34.1',mask:P30,mtu:9198,description:'to DISTR-R4 (Area 10)'},
   },
   ospf:{pid:1,routerId:'1.1.1.13',networks:[
    {net:'1.1.1.4',wildcard:'0.0.0.3',area:0},{net:'172.16.23.0',wildcard:'0.0.0.3',area:0},
    {net:'10.0.23.0',wildcard:'0.0.0.3',area:0},{net:'1.1.1.13',wildcard:'0.0.0.0',area:0},
    {net:'10.1.33.0',wildcard:'0.0.0.3',area:10},{net:'10.1.34.0',wildcard:'0.0.0.3',area:10},
   ]},
   bgp:{asn:65000,routerId:'1.1.1.13',neighbors:[{ip:'1.1.1.5',remoteAs:65000},{ip:'1.1.1.12',remoteAs:65000,updateSource:'Loopback0'} as never],networks:[]},
  },
 });
 const core4=mkDev('core-r4','router','CORE-R4',1010,310,'c8300-2n2s-4t2x',{
  net:{
   loopbacks:{'0':{ip:'1.1.1.14',mask:M32}},
   ifaces:{
    Cu1:{ip:'1.1.1.5',mask:P30,mpls:true,description:'iBGP + MPLS 1.1.1.4/30 to CORE-R3'} as never,
    Cu2:{ip:'10.1.44.1',mask:P30,mpls:true,description:'to DISTR-R4 (Area 10)'} as never,
   },
   ospf:{pid:1,routerId:'1.1.1.14',networks:[{net:'1.1.1.4',wildcard:'0.0.0.3',area:0},{net:'1.1.1.14',wildcard:'0.0.0.0',area:0},{net:'10.1.44.0',wildcard:'0.0.0.3',area:10}]},
   bgp:{asn:65000,routerId:'1.1.1.14',neighbors:[{ip:'1.1.1.6',remoteAs:65000}],networks:[]},
  },
 });

 // Row 5: DISTR-R1..R4 — OSPF Area 0 & Area 10, VXLAN EVPN (Loopback 2.2.2.1..4, ASN 65000), EIGRP AS 100, HSRP, DHCP, IPv6, PIM-SM, VRF
 const distr1=mkDev('distr-r1','switch','DISTR-R1',250,390,'c9300-48p',{
  optics:{Fo1:'SR',Fo2:'SR'},
  portProfiles:{Cu3:{mode:'trunk',allowed:[10,20,30,100]},Fo2:{mode:'trunk',allowed:[10,20,30]}},
  net:{
   license:'network-advantage',ipRouting:true,ipv6Routing:true,
   ospfv3:{pid:1,routerId:'2.2.2.1'},
   vlans:{'10':'CORP_PC1','20':'CORP_PC2','30':'LINUX_SRV','100':'EVPN_STRETCH'},
   loopbacks:{'0':{ip:'2.2.2.1',mask:M32}},
   ifaces:{
    Cu1:{ip:'10.1.11.2',mask:P30,routed:true,description:'to CORE-R1'},
    Fo1:{ip:'10.1.21.2',mask:P30,routed:true,mtu:9198,ipv6:{addresses:[{addr:'2001:db8:121::2',len:64}],ospf:{pid:1,area:0}},description:'to CORE-R2'},
   },
   svis:{
    '10':{ip:'10.10.10.2',mask:M24,standby:{'10':{ip:'10.10.10.1',priority:110,preempt:true}},ipv6:{addresses:[{addr:'2001:db8:10::1',len:64}],ospf:{pid:1,area:0}}},
    '20':{ip:'10.20.20.2',mask:M24,standby:{'20':{ip:'10.20.20.1',priority:110,preempt:true}},ipv6:{addresses:[{addr:'2001:db8:20::1',len:64}],ospf:{pid:1,area:0}}},
    '30':{ip:'10.30.30.2',mask:M24,standby:{'30':{ip:'10.30.30.1',priority:95,preempt:true}}},
    '100':{ip:'10.100.0.1',mask:M24},
   },
   dhcpExcluded:['10.10.10.1-10.10.10.9','10.20.20.1-10.20.20.9'],
   dhcpPools:[
    {name:'VLAN10_POOL',network:'10.10.10.0',mask:M24,gateway:'10.10.10.1',dns:'8.8.8.8'},
    {name:'VLAN20_POOL',network:'10.20.20.0',mask:M24,gateway:'10.20.20.1',dns:'8.8.8.8'},
   ],
   ospf:{pid:1,routerId:'2.2.2.1',redistribute:[{from:'eigrp',id:100,subnets:true}],networks:[
    {net:'10.1.11.0',wildcard:'0.0.0.3',area:0},{net:'10.1.21.0',wildcard:'0.0.0.3',area:0},
    {net:'2.2.2.1',wildcard:'0.0.0.0',area:0},{net:'10.10.10.0',wildcard:'0.0.0.255',area:0},
    {net:'10.20.20.0',wildcard:'0.0.0.255',area:0},{net:'10.30.30.0',wildcard:'0.0.0.255',area:0},
   ]},
   eigrp:[{asn:100,family:'ipv4',routerId:'2.2.2.1',passive:['Vlan10','Vlan20','Vlan30'],networks:[{net:'10.10.10.0',wildcard:'0.0.0.255'},{net:'10.20.20.0',wildcard:'0.0.0.255'},{net:'10.30.30.0',wildcard:'0.0.0.255'},{net:'10.100.0.0',wildcard:'0.0.0.255'}]}],
   bgp:{asn:65000,routerId:'2.2.2.1',neighbors:[{ip:'2.2.2.3',remoteAs:65000,updateSource:'Loopback0'} as never],networks:[]},
  },
 });

 const distr2=mkDev('distr-r2','switch','DISTR-R2',460,390,'c9300-48p',{
  optics:{Fo1:'SR',Fo2:'SR'},
  portProfiles:{Cu3:{mode:'trunk',allowed:[10,20,30,100]},Fo2:{mode:'trunk',allowed:[10,20,30]}},
  net:{
   license:'network-advantage',ipRouting:true,
   vlans:{'10':'CORP_PC1','20':'CORP_PC2','30':'LINUX_SRV','100':'EVPN_STRETCH'},
   loopbacks:{'0':{ip:'2.2.2.2',mask:M32}},
   ifaces:{Fo1:{ip:'10.1.22.2',mask:P30,routed:true,mtu:9198,description:'to CORE-R2'}},
   svis:{
    '10':{ip:'10.10.10.3',mask:M24,standby:{'10':{ip:'10.10.10.1',priority:95,preempt:true}},helper:['10.10.10.2']},
    '20':{ip:'10.20.20.3',mask:M24,standby:{'20':{ip:'10.20.20.1',priority:95,preempt:true}},helper:['10.10.10.2']},
    '30':{ip:'10.30.30.3',mask:M24,standby:{'30':{ip:'10.30.30.1',priority:110,preempt:true}}},
    '100':{ip:'10.100.0.2',mask:M24},
   },
   ospf:{pid:1,routerId:'2.2.2.2',networks:[
    {net:'10.1.22.0',wildcard:'0.0.0.3',area:0},{net:'2.2.2.2',wildcard:'0.0.0.0',area:0},
    {net:'10.10.10.0',wildcard:'0.0.0.255',area:0},{net:'10.20.20.0',wildcard:'0.0.0.255',area:0},{net:'10.30.30.0',wildcard:'0.0.0.255',area:0},
   ]},
   eigrp:[{asn:100,family:'ipv4',routerId:'2.2.2.2',passive:['Vlan10','Vlan20','Vlan30'],networks:[{net:'10.10.10.0',wildcard:'0.0.0.255'},{net:'10.20.20.0',wildcard:'0.0.0.255'},{net:'10.30.30.0',wildcard:'0.0.0.255'},{net:'10.100.0.0',wildcard:'0.0.0.255'}]}],
  },
 });

 const distr3=mkDev('distr-r3','switch','DISTR-R3',720,390,'c9300-48p',{
  optics:{Fo1:'SR',Fo2:'SR'},
  portProfiles:{Cu3:{mode:'trunk',allowed:[40,50,60,100]},Fo2:{mode:'trunk',allowed:[40,50,60]}},
  net:{
   license:'network-advantage',ipRouting:true,ipv6Routing:true,
   ospfv3:{pid:1,routerId:'2.2.2.3'},
   vlans:{'40':'BRANCH_PC3','50':'BRANCH_PC4','60':'WIN_SRV','100':'EVPN_STRETCH'},
   loopbacks:{'0':{ip:'2.2.2.3',mask:M32}},
   ifaces:{Fo1:{ip:'10.1.33.2',mask:P30,routed:true,mtu:9198,ipv6:{addresses:[{addr:'2001:db8:133::2',len:64}],ospf:{pid:1,area:10}},description:'to CORE-R3 (Area 10)'}},
   svis:{
    '40':{ip:'10.40.40.2',mask:M24,standby:{'40':{ip:'10.40.40.1',priority:110,preempt:true}},ipv6:{addresses:[{addr:'2001:db8:40::1',len:64}],ospf:{pid:1,area:10}}},
    '50':{ip:'10.50.50.2',mask:M24,standby:{'50':{ip:'10.50.50.1',priority:110,preempt:true}}},
    '60':{ip:'10.60.60.2',mask:M24,standby:{'60':{ip:'10.60.60.1',priority:95,preempt:true}}},
    '100':{ip:'10.100.0.3',mask:M24},
   },
   dhcpExcluded:['10.40.40.1-10.40.40.9'],
   dhcpPools:[{name:'VLAN40_POOL',network:'10.40.40.0',mask:M24,gateway:'10.40.40.1',dns:'8.8.8.8'}],
   ospf:{pid:1,routerId:'2.2.2.3',networks:[
    {net:'10.1.33.0',wildcard:'0.0.0.3',area:10},{net:'2.2.2.3',wildcard:'0.0.0.0',area:10},
    {net:'10.40.40.0',wildcard:'0.0.0.255',area:10},{net:'10.50.50.0',wildcard:'0.0.0.255',area:10},{net:'10.60.60.0',wildcard:'0.0.0.255',area:10},
   ]},
   eigrp:[{asn:100,family:'ipv4',routerId:'2.2.2.3',passive:['Vlan40','Vlan50','Vlan60'],networks:[{net:'10.40.40.0',wildcard:'0.0.0.255'},{net:'10.50.50.0',wildcard:'0.0.0.255'},{net:'10.60.60.0',wildcard:'0.0.0.255'},{net:'10.100.0.0',wildcard:'0.0.0.255'}]}],
   bgp:{asn:65000,routerId:'2.2.2.3',neighbors:[{ip:'2.2.2.1',remoteAs:65000,updateSource:'Loopback0'} as never],networks:[]},
  },
 });

 const distr4=mkDev('distr-r4','switch','DISTR-R4',930,390,'c9300-48p',{
  optics:{Fo1:'SR',Fo2:'SR'},
  portProfiles:{Cu3:{mode:'trunk',allowed:[40,50,60,100]},Fo2:{mode:'trunk',allowed:[40,50,60]}},
  net:{
   license:'network-advantage',ipRouting:true,
   vlans:{'40':'BRANCH_PC3','50':'BRANCH_PC4','60':'WIN_SRV','100':'EVPN_STRETCH'},
   vrfs:{AUDIT:{rd:'65000:99',rtImport:['65000:99'],rtExport:['65000:99']}} as never,
   loopbacks:{'0':{ip:'2.2.2.4',mask:M32},'99':{ip:'10.99.99.1',mask:M32,vrf:'AUDIT'} as never},
   ifaces:{
    Cu1:{ip:'10.1.44.2',mask:P30,routed:true,description:'to CORE-R4 (Area 10)'},
    Fo1:{ip:'10.1.34.2',mask:P30,routed:true,mtu:9198,description:'to CORE-R3 (Area 10)'},
   },
   svis:{
    '40':{ip:'10.40.40.3',mask:M24,standby:{'40':{ip:'10.40.40.1',priority:95,preempt:true}},helper:['10.40.40.2']},
    '50':{ip:'10.50.50.3',mask:M24,standby:{'50':{ip:'10.50.50.1',priority:95,preempt:true}}},
    '60':{ip:'10.60.60.3',mask:M24,standby:{'60':{ip:'10.60.60.1',priority:110,preempt:true}}},
    '100':{ip:'10.100.0.4',mask:M24},
   },
   ospf:{pid:1,routerId:'2.2.2.4',networks:[
    {net:'10.1.34.0',wildcard:'0.0.0.3',area:10},{net:'10.1.44.0',wildcard:'0.0.0.3',area:10},{net:'2.2.2.4',wildcard:'0.0.0.0',area:10},
    {net:'10.40.40.0',wildcard:'0.0.0.255',area:10},{net:'10.50.50.0',wildcard:'0.0.0.255',area:10},{net:'10.60.60.0',wildcard:'0.0.0.255',area:10},
   ]},
   eigrp:[{asn:100,family:'ipv4',routerId:'2.2.2.4',passive:['Vlan40','Vlan50','Vlan60'],networks:[{net:'10.40.40.0',wildcard:'0.0.0.255'},{net:'10.50.50.0',wildcard:'0.0.0.255'},{net:'10.60.60.0',wildcard:'0.0.0.255'},{net:'10.100.0.0',wildcard:'0.0.0.255'}]}],
  },
 });

 // Row 6: ACCESS-SW1..SW4 — LACP EtherChannel (Po1) + RSTP/MST + Access VLANs 10..60
 const sw1=mkDev('access-sw1','switch','ACCESS-SW1',220,470,'c9300-48p',{
  optics:{Fo1:'SR'},
  portProfiles:{
   Cu1:{mode:'access',vlan:10},Cu2:{mode:'access',vlan:20},
   Cu47:{mode:'trunk',allowed:[10,20,30]},Cu48:{mode:'trunk',allowed:[10,20,30]},
   Fo1:{mode:'trunk',allowed:[10,20,30]},
  },
  net:{
   vlans:{'10':'CORP_PC1','20':'CORP_PC2','30':'LINUX_SRV'},
   portChannels:{'1':{}},
   ifaces:{
    Cu1:{portfast:true,bpduguard:true},Cu2:{portfast:true,bpduguard:true},
    Cu47:{channelGroup:{id:1,mode:'active'}},Cu48:{channelGroup:{id:1,mode:'active'}},
   },
  },
 });
 const sw2=mkDev('access-sw2','switch','ACCESS-SW2',460,470,'c9300-48p',{
  optics:{Fo1:'SR'},
  portProfiles:{
   Cu1:{mode:'access',vlan:30},
   Cu47:{mode:'trunk',allowed:[10,20,30]},Cu48:{mode:'trunk',allowed:[10,20,30]},
   Fo1:{mode:'trunk',allowed:[10,20,30]},
  },
  net:{
   vlans:{'10':'CORP_PC1','20':'CORP_PC2','30':'LINUX_SRV'},
   portChannels:{'1':{}},
   ifaces:{
    Cu1:{portfast:true,bpduguard:true},
    Cu47:{channelGroup:{id:1,mode:'active'}},Cu48:{channelGroup:{id:1,mode:'active'}},
   },
  },
 });
 const sw3=mkDev('access-sw3','switch','ACCESS-SW3',720,470,'c9300-48p',{
  optics:{Fo1:'SR'},
  portProfiles:{
   Cu1:{mode:'access',vlan:40},Cu2:{mode:'access',vlan:50},
   Cu47:{mode:'trunk',allowed:[40,50,60]},Cu48:{mode:'trunk',allowed:[40,50,60]},
   Fo1:{mode:'trunk',allowed:[40,50,60]},
  },
  net:{
   vlans:{'40':'BRANCH_PC3','50':'BRANCH_PC4','60':'WIN_SRV'},
   portChannels:{'1':{}},
   ifaces:{
    Cu1:{portfast:true,bpduguard:true},Cu2:{portfast:true,bpduguard:true},
    Cu47:{channelGroup:{id:1,mode:'active'}},Cu48:{channelGroup:{id:1,mode:'active'}},
   },
  },
 });
 const sw4=mkDev('access-sw4','switch','ACCESS-SW4',950,470,'c9300-48p',{
  optics:{Fo1:'SR'},
  portProfiles:{
   Cu1:{mode:'access',vlan:60},
   Cu47:{mode:'trunk',allowed:[40,50,60]},Cu48:{mode:'trunk',allowed:[40,50,60]},
   Fo1:{mode:'trunk',allowed:[40,50,60]},
  },
  net:{
   vlans:{'40':'BRANCH_PC3','50':'BRANCH_PC4','60':'WIN_SRV'},
   portChannels:{'1':{}},
   ifaces:{
    Cu1:{portfast:true,bpduguard:true},
    Cu47:{channelGroup:{id:1,mode:'active'}},Cu48:{channelGroup:{id:1,mode:'active'}},
   },
  },
 });

 // Row 7: 6 Endpoints & Servers matching Photo 1.jpg (VLANs 10, 20, 30, 40, 50, 60)
 const pc1=mkDev('pc1','workstation','PC1',120,550,'optiplex-7010t',{vlan:10,net:{host:{mode:'static',ip:'10.10.10.10',mask:M24,gateway:'10.10.10.1',dns:'8.8.8.8'},host6:{mode:'auto'}}});
 const pc2=mkDev('pc2','workstation','PC2',290,550,'optiplex-7010t',{vlan:20,net:{host:{mode:'static',ip:'10.20.20.10',mask:M24,gateway:'10.20.20.1',dns:'8.8.8.8'},host6:{mode:'auto'}}});
 const linSrv=mkDev('linux-server','server','Linux-Server',465,550,'r660',{vlan:30,net:{host:{mode:'static',ip:'10.30.30.10',mask:M24,gateway:'10.30.30.1',dns:'8.8.8.8',os:'linux'}}});
 const pc3=mkDev('pc3','workstation','PC3',690,550,'optiplex-7010t',{vlan:40,net:{host:{mode:'static',ip:'10.40.40.10',mask:M24,gateway:'10.40.40.1',dns:'8.8.8.8'},host6:{mode:'auto'}}});
 const pc4=mkDev('pc4','workstation','PC4',855,550,'optiplex-7010t',{vlan:50,net:{host:{mode:'static',ip:'10.50.50.10',mask:M24,gateway:'10.50.50.1',dns:'8.8.8.8'}}});
 const winSrv=mkDev('win-server','server','Win-Server',1025,550,'r660',{vlan:60,net:{host:{mode:'static',ip:'10.60.60.10',mask:M24,gateway:'10.60.60.1',dns:'8.8.8.8',os:'windows'}}});

 b.devices=[
  isp,wan1,wan2,fw1,fw2,
  core1,core2,core3,core4,
  distr1,distr2,distr3,distr4,
  sw1,sw2,sw3,sw4,
  pc1,pc2,linSrv,pc3,pc4,winSrv,
 ];

 b.cables=[
  // ISP <-> WAN Edge
  mkWire('c-isp-w1','isp-r1','Cu1','wan-r1','Cu1','cat6-ethernet'),
  mkWire('c-isp-w2','isp-r1','Cu2','wan-r2','Cu1','cat6-ethernet'),
  // WAN Edge <-> Firewalls
  mkWire('c-w1-fw1','wan-r1','Cu2','fw-1','Cu1','cat6-ethernet'),
  mkWire('c-w2-fw2','wan-r2','Cu2','fw-2','Cu1','cat6-ethernet'),
  // Firewalls <-> Core
  mkWire('c-fw1-c2','fw-1','Cu2','core-r2','Cu3','cat6-ethernet'),
  mkWire('c-fw2-c3','fw-2','Cu2','core-r3','Cu3','cat6-ethernet'),
  // iBGP & MPLS Core
  mkWire('c-c1-c2','core-r1','Cu1','core-r2','Cu1','cat6-ethernet'),
  mkWire('c-c2-c3','core-r2','Cu2','core-r3','Cu2','cat6a-ethernet'),
  mkWire('c-c3-c4','core-r3','Cu1','core-r4','Cu1','cat6-ethernet'),
  // Core <-> Distribution
  mkWire('c-c1-d1','core-r1','Cu2','distr-r1','Cu1','cat6-ethernet'),
  mkWire('c-c2-d1','core-r2','Fo1','distr-r1','Fo1','om4-lc-lc'),
  mkWire('c-c2-d2','core-r2','Fo2','distr-r2','Fo1','om4-lc-lc'),
  mkWire('c-c3-d3','core-r3','Fo1','distr-r3','Fo1','om4-lc-lc'),
  mkWire('c-c3-d4','core-r3','Fo2','distr-r4','Fo1','om4-lc-lc'),
  mkWire('c-c4-d4','core-r4','Cu2','distr-r4','Cu1','cat6-ethernet'),
  // Distribution interlinks
  mkWire('c-d1-d2','distr-r1','Cu3','distr-r2','Cu3','cat6a-ethernet'),
  mkWire('c-d3-d4','distr-r3','Cu3','distr-r4','Cu3','cat6a-ethernet'),
  // Distribution <-> Access
  mkWire('c-d1-sw1','distr-r1','Fo2','access-sw1','Fo1','om4-lc-lc'),
  mkWire('c-d2-sw2','distr-r2','Fo2','access-sw2','Fo1','om4-lc-lc'),
  mkWire('c-d3-sw3','distr-r3','Fo2','access-sw3','Fo1','om4-lc-lc'),
  mkWire('c-d4-sw4','distr-r4','Fo2','access-sw4','Fo1','om4-lc-lc'),
  // Access LACP Port-Channels (2 member links per pair)
  mkWire('c-sw1-sw2-a','access-sw1','Cu47','access-sw2','Cu47','cat6a-ethernet'),
  mkWire('c-sw1-sw2-b','access-sw1','Cu48','access-sw2','Cu48','cat6a-ethernet'),
  mkWire('c-sw3-sw4-a','access-sw3','Cu47','access-sw4','Cu47','cat6a-ethernet'),
  mkWire('c-sw3-sw4-b','access-sw3','Cu48','access-sw4','Cu48','cat6a-ethernet'),
  // Access <-> Endpoints & Servers (r660 uses Cu2 = eno1)
  mkWire('c-sw1-pc1','access-sw1','Cu1','pc1','Cu1','cat6-ethernet'),
  mkWire('c-sw1-pc2','access-sw1','Cu2','pc2','Cu1','cat6-ethernet'),
  mkWire('c-sw2-lin','access-sw2','Cu1','linux-server','Cu2','cat6-ethernet'),
  mkWire('c-sw3-pc3','access-sw3','Cu1','pc3','Cu1','cat6-ethernet'),
  mkWire('c-sw3-pc4','access-sw3','Cu2','pc4','Cu1','cat6-ethernet'),
  mkWire('c-sw4-win','access-sw4','Cu1','win-server','Cu2','cat6-ethernet'),
 ];

 let out=seatCabledOptics(b);

 // Apply vendor-true CLI configurations for GRE-over-IPsec (FW-1 <-> FW-2), QoS (WAN-R1/R2), VXLAN EVPN (DISTR-R1/R3), MST & PIM-SM
 const fwTun=(peerPub:string,tunIp:string)=>[
  'configure terminal',
  'crypto isakmp policy 10','encryption aes 256','hash sha256','authentication pre-share','group 14','exit',
  `crypto isakmp key CcieEiVpn!2026 address ${peerPub}`,
  'crypto ipsec transform-set TS-CCIE esp-aes 256 esp-sha256-hmac','exit',
  'crypto ipsec profile CCIE-PROF','set transform-set TS-CCIE','set pfs group14','exit',
  'interface Tunnel0',
  `ip address ${tunIp} 255.255.255.252`,
  'ip mtu 1400','ip tcp adjust-mss 1360',
  'tunnel source Loopback0',`tunnel destination ${peerPub}`,
  'tunnel mode gre ip','tunnel protection ipsec profile CCIE-PROF',
  'ip ospf 1 area 0',
  'end',
 ];
 out=runCmds(out,'fw-1',fwTun('203.0.113.1','10.255.255.1'));
 out=runCmds(out,'fw-2',fwTun('198.51.100.1','10.255.255.2'));

 const wanQos=['configure terminal','class-map match-any VOICE','match dscp ef','exit','policy-map WAN-QOS','class VOICE','priority percent 20','exit','class class-default','fair-queue','exit','exit','interface Gi0/0/0','service-policy output WAN-QOS','end'];
 out=runCmds(out,'wan-r1',wanQos);
 out=runCmds(out,'wan-r2',wanQos);

 const evpnNve=(peerLo:string)=>['configure terminal','l2vpn evpn','replication-type ingress','exit','vlan configuration 100','member vni 10100','exit','interface nve1','no shutdown','source-interface Loopback0','host-reachability protocol bgp','member vni 10100 ingress-replication','exit','router bgp 65000','address-family l2vpn evpn',`neighbor ${peerLo} activate`,`neighbor ${peerLo} send-community both`,'end'];
 out=runCmds(out,'distr-r1',evpnNve('2.2.2.3'));
 out=runCmds(out,'distr-r3',evpnNve('2.2.2.1'));

 // Enable PIM-SM across DISTR-R1 <-> CORE-R2 <-> CORE-R3 <-> DISTR-R3 and MST regions + Distribution root priorities on both campus pods
 out=runCmds(out,'distr-r1',['configure terminal','ip multicast-routing','ip pim rp-address 2.2.2.1','interface Loopback0','ip pim sparse-mode','exit','interface Te1/1/1','ip pim sparse-mode','exit','interface Vlan10','ip pim sparse-mode','exit','interface Vlan20','ip pim sparse-mode','end']);
 out=runCmds(out,'core-r2',['configure terminal','ip multicast-routing','ip pim rp-address 2.2.2.1','interface Te0/0/4','ip pim sparse-mode','exit','interface Gi0/0/1','ip pim sparse-mode','end']);
 out=runCmds(out,'core-r3',['configure terminal','ip multicast-routing','ip pim rp-address 2.2.2.1','interface Gi0/0/1','ip pim sparse-mode','exit','interface Te0/0/4','ip pim sparse-mode','end']);
 out=runCmds(out,'distr-r3',['configure terminal','ip multicast-routing','ip pim rp-address 2.2.2.1','interface Te1/1/1','ip pim sparse-mode','exit','interface Vlan40','ip pim sparse-mode','end']);
 for(const id of ['distr-r1','distr-r2','access-sw1','access-sw2'])out=runCmds(out,id,['configure terminal','spanning-tree mode mst','spanning-tree mst configuration','name CCIE-WEST','revision 1','instance 1 vlan 10,20,100','instance 2 vlan 30','end']);
 out=runCmds(out,'distr-r1',['configure terminal','spanning-tree mst 0 priority 24576','spanning-tree mst 1 priority 24576','spanning-tree mst 2 priority 28672','end']);
 out=runCmds(out,'distr-r2',['configure terminal','spanning-tree mst 0 priority 28672','spanning-tree mst 1 priority 28672','spanning-tree mst 2 priority 24576','end']);
 for(const id of ['distr-r3','distr-r4','access-sw3','access-sw4'])out=runCmds(out,id,['configure terminal','spanning-tree mode mst','spanning-tree mst configuration','name CCIE-EAST','revision 1','instance 1 vlan 40,50,100','instance 2 vlan 60','end']);
 out=runCmds(out,'distr-r3',['configure terminal','spanning-tree mst 0 priority 24576','spanning-tree mst 1 priority 24576','spanning-tree mst 2 priority 28672','end']);
 out=runCmds(out,'distr-r4',['configure terminal','spanning-tree mst 0 priority 28672','spanning-tree mst 1 priority 28672','spanning-tree mst 2 priority 24576','end']);

 return out;
}
