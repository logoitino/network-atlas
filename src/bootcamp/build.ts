/* Persistent Multi-Brand Live Bootcamp Rack Builder (v80):
   Builds ONE consistent 11-device enterprise topology per brand track (Cisco, Arista, Juniper, HPE Aruba)
   where ALL devices stay racked, cabled and visible in front of the learner from Module 1 through the end.
   Each module index `k` layers ONLY Fundamental `k` cleanly on top of Fundamentals `0..k-1`, with
   deterministic device/rack/cable IDs so reloads, Jump-to-module, and live CLI checks never drift. */
import type {Board,Device} from '../board.ts';
import {flavorOf} from '../cli/common.ts';
import type {NetConfig} from '../net/types.ts';
import {Kit} from '../planner/kit.ts';
import {mk,subnet,natAcl,M24,M30,type M} from '../planner/scenarios/common.ts';
import {bootcampTrack} from './tracks.ts';
import type {BootcampBrand,BootcampTrackId} from './types.ts';

const VLANS:{id:number;name:string;sn:ReturnType<typeof subnet>}[]=[
 {id:10,name:'STAFF',sn:subnet('10.60.10.0',24)},
 {id:20,name:'SERVERS',sn:subnet('10.60.20.0',24)},
 {id:30,name:'GUEST',sn:subnet('10.60.30.0',24)},
 {id:99,name:'MGMT',sn:subnet('10.60.99.0',24)},
];
const ALL_VLANS=[10,20,30,99];

type Models={edge:M;core:M;acc:M;isp:M;srv:M;pc:M};
function modelsFor(brand:BootcampBrand):Models{
 const SRV:M={kind:'server',modelKey:'r760',label:'Dell PowerEdge R760'};
 const PC:M={kind:'workstation',modelKey:'optiplex-7010t',label:'Dell OptiPlex 7010 Tower'};
 const ISP:M={kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Provider Router'};
 if(brand==='arista')return {
  edge:{kind:'switch',modelKey:'arista-7280sr3-48yc8',label:'Arista 7280SR3-48YC8 (EOS)'},
  core:{kind:'switch',modelKey:'arista-7280sr3-48yc8',label:'Arista 7280SR3-48YC8 (EOS)'},
  acc:{kind:'switch',modelKey:'arista-720xp-48zc2',label:'Arista 720XP-48ZC2 (EOS)'},
  isp:ISP,srv:SRV,pc:PC,
 };
 if(brand==='juniper')return {
  edge:{kind:'router',modelKey:'mx204',label:'Juniper MX204 (Junos)'},
  core:{kind:'switch',modelKey:'ex4400-48p',label:'Juniper EX4400-48P (Junos)'},
  acc:{kind:'switch',modelKey:'ex2300-48p',label:'Juniper EX2300-48P (Junos)'},
  isp:ISP,srv:SRV,pc:PC,
 };
 if(brand==='aruba')return {
  edge:{kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300 (Edge)'},
  core:{kind:'switch',reference:'cx-8325-jl625a',label:'HPE Aruba CX 8325 (AOS-CX)'},
  acc:{kind:'switch',modelKey:'cx6100-48g',label:'HPE Aruba CX 6100-48G (AOS-CX)'},
  isp:ISP,srv:SRV,pc:PC,
 };
 return {
  edge:{kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300-2N2S-4T2X'},
  core:{kind:'switch',modelKey:'c9300-48p',label:'Cisco Catalyst C9300-48P'},
  acc:{kind:'switch',modelKey:'c9200l-24p-4x',label:'Cisco Catalyst C9200L-24P-4X'},
  isp:ISP,srv:SRV,pc:PC,
 };
}

/** Stable deterministic ID for any device on a bootcamp rack (never changes across module steps or reloads). */
export const bootcampDevId=(trackId:BootcampTrackId,slug:string)=>`bc-${trackId}-${slug}`;

/** Learner-configurable network devices on the bootcamp rack (ISP & endpoints are pre-staged). */
export const isBootcampLearnerDevice=(d:Device)=>d.name!=='ISP'&&(d.kind==='router'||d.kind==='switch'||d.kind==='firewall');

/** Factory-blank copy of a learner device (preserving hardware, rack, position & optics; never sets portProfiles on non-switches). */
export function blankBootcampDevice(d:Device):Device{
 const {portProfiles:_pp,...rest}=structuredClone(d);
 const baseNet:NetConfig=d.kind==='router'||d.kind==='firewall'?{ipRouting:true}:{};
 return {...rest,...(d.kind==='switch'?{portProfiles:{}}:{}) ,net:baseNet};
}

/** Rewrite random Kit IDs into deterministic `bc-<trackId>-<slug>` IDs so stage comparisons, reloads and Jump-to-module always line up. */
function stabilizeIds(trackId:BootcampTrackId,b:Board,slugById:Map<string,string>,rackSlugById:Map<string,string>):Board{
 const idMap=new Map<string,string>();
 for(const [oldId,slug] of slugById)idMap.set(oldId,bootcampDevId(trackId,slug));
 const rMap=new Map<string,string>();
 for(const [oldId,slug] of rackSlugById)rMap.set(oldId,`bc-${trackId}-rack-${slug}`);
 return {
  ...b,
  devices:b.devices.map(d=>({...d,id:idMap.get(d.id)??d.id,rack:rMap.get(d.rack)??d.rack})),
  racks:b.racks.map(r=>({...r,id:rMap.get(r.id)??r.id})),
  cables:b.cables.map((c,i)=>({...c,id:`bc-${trackId}-c${i}`,a:{device:idMap.get(c.a.device)??c.a.device,port:c.a.port},b:{device:idMap.get(c.b.device)??c.b.device,port:c.b.port}})),
  serviceCables:(b.serviceCables??[]).map((c,i)=>({...c,id:`bc-${trackId}-sc${i}`,a:{device:idMap.get(c.a.device)??c.a.device,port:c.a.port},b:{device:idMap.get(c.b.device)??c.b.device,port:c.b.port}})),
 };
}

/** Build the target board for `trackId` with Fundamentals `0..upToModule` configured (`upToModule = -1` -> all learner gear factory-blank). */
export function bootcampStageBoard(trackId:BootcampTrackId,upToModule:number):Board{
 const spec=bootcampTrack(trackId);
 if(!spec)throw new Error(`Unknown bootcamp track: ${trackId}`);
 const brand=spec.brand,m=modelsFor(brand);
 const k=new Kit();
 const mdf=k.rack('MDF',{units:42}),idf=k.rack('IDF',{units:24});
 const rackSlug=new Map([[mdf,'mdf'],[idf,'idf']]);

 // ---- 1. Place all 11 devices cleanly in a 4-tier visual enterprise layout (ISP -> Edge -> Core -> Access -> Endpoints)
 const isp=k.add('router','ISP',780,70,{...mk(m.isp),net:{ipRouting:true,loopbacks:{'0':{ip:'8.8.8.8',mask:'255.255.255.255',description:'Internet test host'}},ifaces:{},routes:[]}});
 const r1=k.add(m.edge.kind,'R1',520,210,{...mk(m.edge),rack:mdf});
 const r2=k.add(m.edge.kind,'R2',1040,210,{...mk(m.edge),rack:mdf});
 const c1=k.add('switch','CORE-SW1',520,380,{...mk(m.core),rack:mdf});
 const c2=k.add('switch','CORE-SW2',1040,380,{...mk(m.core),rack:mdf});
 const a1=k.add('switch','ACC-SW1',520,560,{...mk(m.acc),rack:idf});
 const a2=k.add('switch','ACC-SW2',1040,560,{...mk(m.acc),rack:idf});

 const pc1=k.add('workstation','PC-1',340,730,{...mk(m.pc),vlan:10,net:{host:{mode:'static',ip:'10.60.10.10',mask:M24,gateway:'10.60.10.1',dns:'10.60.20.10'}}});
 const srv1=k.add('server','SRV-1',620,730,{...mk(m.srv),rack:mdf,vlan:20,net:{host:{mode:'static',ip:'10.60.20.10',mask:M24,gateway:'10.60.20.1'},services:{dns:{enabled:true,records:[{name:'app.bootcamp.lab',type:'A',value:'10.60.20.10'}]},http:{enabled:true},ntp:{master:true},syslog:{server:true}}}});
 const pc2=k.add('workstation','PC-2',920,730,{...mk(m.pc),vlan:10,net:{host:{mode:'static',ip:'10.60.10.11',mask:M24,gateway:'10.60.10.1',dns:'10.60.20.10'}}});
 const pc3=k.add('workstation','PC-3',1200,730,{...mk(m.pc),vlan:30,net:{host:{mode:'static',ip:'10.60.30.10',mask:M24,gateway:'10.60.30.1',dns:'8.8.8.8'}}});

 const slugById=new Map<string,string>([
  [isp,'isp'],[r1,'r1'],[r2,'r2'],[c1,'core-sw1'],[c2,'core-sw2'],[a1,'acc-sw1'],[a2,'acc-sw2'],
  [pc1,'pc-1'],[srv1,'srv-1'],[pc2,'pc-2'],[pc3,'pc-3'],
 ]);

 // ---- 2. Cable every link upfront so the entire physical rack sits right in front of the learner from Module 1!
 const lIsp1=k.link(isp,r1,['os2-lc-lc','cat6-ethernet'],{conA:['SFP+','RJ45'],conZ:['SFP+','SFP28','RJ45']});
 const lIsp2=k.link(isp,r2,['os2-lc-lc','cat6-ethernet'],{conA:['SFP+','RJ45'],conZ:['SFP+','SFP28','RJ45']});
 // ISP side is always pre-configured (provider-owned).
 // On Cisco CCNA, ISP deliberately has NO route to private 10.60.0.0/16 so NAT/PAT on R1/R2 is genuinely required!
 Object.assign(k.iface(isp,lIsp1.pa),{ip:'198.51.100.1',mask:M30,routed:true,description:'to R1'});
 Object.assign(k.iface(isp,lIsp2.pa),{ip:'198.51.100.5',mask:M30,routed:true,description:'to R2'});
 if(brand!=='cisco'){
  k.net(isp).routes=[
   {prefix:'10.60.0.0',mask:'255.255.0.0',nextHop:'198.51.100.2',ad:1},
   {prefix:'10.60.0.0',mask:'255.255.0.0',nextHop:'198.51.100.6',ad:10},
  ];
 }

 // Edge <-> Core routed uplinks (4 links: full redundant mesh)
 const lR1C1=k.link(r1,c1,['om4-lc-lc','cat6-ethernet'],{conA:['SFP+','SFP28','RJ45'],conZ:['SFP+','SFP28','RJ45']});
 const lR1C2=k.link(r1,c2,['om4-lc-lc','cat6-ethernet'],{conA:['SFP+','SFP28','RJ45'],conZ:['SFP+','SFP28','RJ45']});
 const lR2C1=k.link(r2,c1,['om4-lc-lc','cat6-ethernet'],{conA:['SFP+','SFP28','RJ45'],conZ:['SFP+','SFP28','RJ45']});
 const lR2C2=k.link(r2,c2,['om4-lc-lc','cat6-ethernet'],{conA:['SFP+','SFP28','RJ45'],conZ:['SFP+','SFP28','RJ45']});

 // Core <-> Core dual LACP peer links
 const lPeer1=k.link(c1,c2,['om4-lc-lc','cat6-ethernet'],{conA:['SFP+','SFP28','RJ45'],conZ:['SFP+','SFP28','RJ45']});
 const lPeer2=k.link(c1,c2,['om4-lc-lc','cat6-ethernet'],{conA:['SFP+','SFP28','RJ45'],conZ:['SFP+','SFP28','RJ45']});

 // Core <-> Access redundant trunks
 const lA1C1=k.link(a1,c1,['om4-lc-lc','cat6-ethernet'],{conA:['SFP+','SFP','RJ45'],conZ:['SFP+','SFP28','RJ45']});
 const lA1C2=k.link(a1,c2,['om4-lc-lc','cat6-ethernet'],{conA:['SFP+','SFP','RJ45'],conZ:['SFP+','SFP28','RJ45']});
 const lA2C1=k.link(a2,c1,['om4-lc-lc','cat6-ethernet'],{conA:['SFP+','SFP','RJ45'],conZ:['SFP+','SFP28','RJ45']});
 const lA2C2=k.link(a2,c2,['om4-lc-lc','cat6-ethernet'],{conA:['SFP+','SFP','RJ45'],conZ:['SFP+','SFP28','RJ45']});

 // Access <-> Endpoints
 const lPc1=k.link(pc1,a1,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});
 const lSrv1=k.link(srv1,a1,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});
 const lPc2=k.link(pc2,a2,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});
 const lPc3=k.link(pc3,a2,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});

 const learnerIds=[r1,r2,c1,c2,a1,a2];
 const swIds=[c1,c2,a1,a2];

 // Start all 6 learner devices completely clean (`upToModule === -1` -> blank rack ready for Module 0!)
 for(const id of learnerIds){
  const dv=k.d(id);
  dv.net=dv.kind==='router'||dv.kind==='firewall'?{ipRouting:true}:{};
  if(dv.kind==='switch')dv.portProfiles={};
  else delete dv.portProfiles;
 }

 // ---- Module 0: CLI Basics, Hostnames & SSH Hardening
 if(upToModule>=0){
  for(const id of learnerIds){
   const n=k.net(id);
   n.domain='bootcamp.lab';
   n.users=[{name:'admin',privilege:15,secret:'Admin-2026!'}];
   n.services={...n.services,ssh:{enabled:true,version:2}};
   if(flavorOf(k.d(id))==='ios'||flavorOf(k.d(id))==='eos'){n.rsaKeyBits=2048;n.vty={transport:['ssh'],login:'local'};}
  }
 }

 // ---- Module 1: VLANs & Access Ports
 if(upToModule>=1){
  for(const id of swIds){
   const n=k.net(id);
   n.vlans=Object.fromEntries(VLANS.map(v=>[String(v.id),v.name]));
  }
  k.access(a1,lPc1.pz,10);Object.assign(k.iface(a1,lPc1.pz),{description:'PC-1 (STAFF)'});
  k.access(a1,lSrv1.pz,20);Object.assign(k.iface(a1,lSrv1.pz),{description:'SRV-1 (SERVERS)'});
  k.access(a2,lPc2.pz,10);Object.assign(k.iface(a2,lPc2.pz),{description:'PC-2 (STAFF)'});
  k.access(a2,lPc3.pz,30);Object.assign(k.iface(a2,lPc3.pz),{description:'PC-3 (GUEST)'});
 }

 // ---- Module 2: 802.1Q Trunks Between Access & Core
 if(upToModule>=2){
  for(const [da,db,l,descA,descC] of [
   [a1,c1,lA1C1,'to CORE-SW1','to ACC-SW1'],
   [a1,c2,lA1C2,'to CORE-SW2','to ACC-SW1'],
   [a2,c1,lA2C1,'to CORE-SW1','to ACC-SW2'],
   [a2,c2,lA2C2,'to CORE-SW2','to ACC-SW2'],
  ] as const){
   k.trunk(da,l.pa,ALL_VLANS);Object.assign(k.iface(da,l.pa),{description:descA});
   k.trunk(db,l.pz,ALL_VLANS);Object.assign(k.iface(db,l.pz),{description:descC});
  }
 }

 // ---- Module 3: LACP Link Aggregation (Port-channel 1 / ae0 / LAG 1) between CORE-SW1 & CORE-SW2
 if(upToModule>=3){
  for(const l of [lPeer1,lPeer2]){
   k.trunk(c1,l.pa,ALL_VLANS);
   k.trunk(c2,l.pz,ALL_VLANS);
   Object.assign(k.iface(c1,l.pa),{description:'LACP peer link to CORE-SW2',channelGroup:{id:1,mode:'active'}});
   Object.assign(k.iface(c2,l.pz),{description:'LACP peer link to CORE-SW1',channelGroup:{id:1,mode:'active'}});
  }
 }

 // ---- Module 4: Spanning Tree Root/Secondary (+ PortFast & BPDU Guard on Cisco access ports)
 if(upToModule>=4){
  for(const [sw,prio] of [[c1,24576],[c2,28672]] as const){
   const n=k.net(sw);
   n.stp={...n.stp,mode:'rapid-pvst',...(brand==='juniper'?{priority:prio}:{})};
   if(brand!=='juniper')n.stpVlan=Object.fromEntries(ALL_VLANS.map(v=>[String(v),prio]));
  }
  if(brand==='cisco'){
   for(const [sw,p] of [[a1,lPc1.pz],[a1,lSrv1.pz],[a2,lPc2.pz],[a2,lPc3.pz]] as const){
    Object.assign(k.iface(sw,p),{portfast:true,bpduguard:true});
   }
  }
 }

 // ---- Module 5: Inter-VLAN Routing (SVIs / IRB Gateways + Access Switch Management)
 if(upToModule>=5){
  for(const [sw,hostOct] of [[c1,2],[c2,3]] as const){
   const n=k.net(sw);
   n.ipRouting=true;
   n.svis=Object.fromEntries(VLANS.map(v=>[String(v.id),{ip:v.sn.host(hostOct),mask:M24,description:`${v.name} gateway`}]));
  }
  const a1n=k.net(a1),a2n=k.net(a2);
  a1n.svis={'99':{ip:'10.60.99.11',mask:M24,description:'ACC-SW1 management'}};
  a2n.svis={'99':{ip:'10.60.99.12',mask:M24,description:'ACC-SW2 management'}};
  if(brand==='cisco'){
   a1n.defaultGateway='10.60.99.1';
   a2n.defaultGateway='10.60.99.1';
  }else if(brand==='arista'){
   a1n.routes=[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'10.60.99.1'}];
   a2n.routes=[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'10.60.99.1'}];
  }
 }

 // ---- Module 6: First-Hop Redundancy (HSRP on Cisco, VRRP on Arista/Juniper/Aruba)
 if(upToModule>=6){
  const proto=brand==='cisco'?'hsrp':'vrrp';
  for(const [sw,prio] of [[c1,110],[c2,100]] as const){
   const n=k.net(sw);
   if(brand==='aruba')(n as NetConfig&{vrrpOn?:boolean}).vrrpOn=true;
   for(const v of VLANS){
    const sv=n.svis![String(v.id)];
    sv.standby={[String(v.id)]:{ip:v.sn.gw,priority:prio,preempt:true,proto}};
   }
  }
 }

 // ---- Module 7: OSPF Area 0 Dynamic Routing & Loopback0 Router-IDs
 if(upToModule>=7){
  const links:[string,string,string,string,string,string][]=[
   [r1,lR1C1.pa,'10.60.250.1',c1,lR1C1.pz,'10.60.250.2'],
   [r1,lR1C2.pa,'10.60.250.5',c2,lR1C2.pz,'10.60.250.6'],
   [r2,lR2C1.pa,'10.60.250.9',c1,lR2C1.pz,'10.60.250.10'],
   [r2,lR2C2.pa,'10.60.250.13',c2,lR2C2.pz,'10.60.250.14'],
  ];
  for(const [a,pa,ipA,b,pb,ipB] of links){
   Object.assign(k.iface(a,pa),{ip:ipA,mask:M30,routed:true,description:`to ${k.d(b).name}`,...(brand==='cisco'?{nat:'inside'}:{})});
   Object.assign(k.iface(b,pb),{ip:ipB,mask:M30,routed:true,description:`to ${k.d(a).name}`});
  }
  const ospfDevs:[string,string,boolean][]=[[r1,'10.255.60.1',false],[r2,'10.255.60.2',false],[c1,'10.255.60.11',true],[c2,'10.255.60.12',true]];
  for(const [id,lo,isCore] of ospfDevs){
   const n=k.net(id);
   n.ipRouting=true;
   n.loopbacks={'0':{ip:lo,mask:'255.255.255.255',description:'OSPF router-id'}};
   n.ospf={
    pid:1,routerId:lo,
    networks:[
     {net:'10.60.250.0',wildcard:'0.0.0.255',area:0},
     {net:'10.255.60.0',wildcard:'0.0.0.255',area:0},
     ...(isCore?VLANS.map(v=>({net:v.sn.network,wildcard:'0.0.0.255',area:0})):[]),
    ],
    passive:isCore?VLANS.map(v=>`Vlan${v.id}`):[],
   };
  }
 }

 // ---- Module 8: Edge WAN Uplinks, Default Routes & Internet Breakout (+ NAT/PAT on Cisco)
 if(upToModule>=8){
  Object.assign(k.iface(r1,lIsp1.pz),{ip:'198.51.100.2',mask:M30,routed:true,description:'ISP circuit 1',...(brand==='cisco'?{nat:'outside'}:{})});
  Object.assign(k.iface(r2,lIsp2.pz),{ip:'198.51.100.6',mask:M30,routed:true,description:'ISP circuit 2',...(brand==='cisco'?{nat:'outside'}:{})});
  k.net(r1).routes=[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'198.51.100.1'}];
  k.net(r2).routes=[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'198.51.100.5'}];
  if(brand==='cisco'){
   for(const [rid,wanPort] of [[r1,lIsp1.pz],[r2,lIsp2.pz]] as const){
    const n=k.net(rid);
    n.acls={NAT:natAcl('10.60.0.0',16)};
    n.nat={overload:{acl:'NAT',iface:wanPort}};
    n.ospf!.defaultOriginate=true;
   }
  }else if(brand==='juniper'){
   // Junos static primary/backup default routes on CORE-SW1/2 (junosSet replays static qualified-next-hop natively!)
   k.net(c1).routes=[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'10.60.250.1',ad:5},{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'10.60.250.9',ad:10}];
   k.net(c2).routes=[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'10.60.250.5',ad:5},{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'10.60.250.13',ad:10}];
  }else{
   // Arista EOS & Aruba (Cisco edge): originate default route via OSPF Area 0
   k.net(r1).ospf!.defaultOriginate=true;
   k.net(r2).ospf!.defaultOriginate=true;
  }
 }

 // ---- Module 9 (Cisco CCNA): Extended ACL Guest Isolation + NTP & Syslog Services
 if(brand==='cisco'&&upToModule>=9){
  for(const sw of [c1,c2]){
   const n=k.net(sw);
   n.acls={
    ...n.acls,
    'GUEST-ONLY':{type:'extended',rules:[
     {seq:10,action:'deny',proto:'ip',src:'10.60.30.0',srcWild:'0.0.0.255',dst:'10.60.0.0',dstWild:'0.0.255.255'},
     {seq:20,action:'permit',proto:'ip',src:'any',dst:'any'},
    ]},
   };
   (n.svis!['30'] as {aclIn?:string}).aclIn='GUEST-ONLY';
   n.services={...n.services,ntp:{servers:['10.60.20.10']},syslog:{hosts:['10.60.20.10']}};
  }
 }

 for(const rk of k.b.racks)k.powerRack(rk.id);
 k.finishPower();

 const board=stabilizeIds(trackId,k.b,slugById,rackSlug);
 return {...board,bootcamp:{trackId,moduleIdx:Math.max(0,upToModule)}};
}

/** Start a Live Bootcamp track from Module 0 (all 11 devices visible & cabled, learner gear factory-blank). */
export function startBootcamp(trackId:BootcampTrackId):Board{
 const b=bootcampStageBoard(trackId,-1);
 return {...b,bootcamp:{trackId,moduleIdx:0}};
}
