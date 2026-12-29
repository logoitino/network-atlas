/* Scenario: 4-Site Remote WAN Ring (v79, Ian: "let's build a ring for our 4 remote locations").

   Four remote locations wired in a closed single-mode fiber ring (Site A ↔ Site B ↔ Site C ↔ Site D ↔ Site A),
   each with its own routed WAN edge, access switch, and local subnet. OSPF Area 0 runs across all four ring
   links with unique Loopback0 router-IDs and passive LAN ports. If any ring fiber is cut or a site router goes
   down, OSPF automatically reroutes traffic the other way around the ring. Designed specifically for real-world
   "configure Site A by hand, then load & tweak onto Sites B, C, and D" CLI muscle memory.

   Stable names: SITEA-RTR / SITEA-SW / SITEA-SRV / SITEA-PC, SITEB-RTR / SITEB-SW / SITEB-PC,
   SITEC-RTR / SITEC-SW / SITEC-SRV / SITEC-PC, SITED-RTR / SITED-SW / SITED-PC. */
import type {PlanRequest} from '../types.ts';
import {Kit} from '../kit.ts';
import {draft,mk,subnet,resetP2p,M24,type Draft,type M} from './common.ts';
import {configure,ROUTED_MODEL,type DeviceSpec,type IfSpec,type Vendor} from './dialect.ts';

const SITES=[
 {key:'A',label:'Site A (North)',lan:subnet('10.51.0.0',24),srvNet:subnet('10.51.10.0',24),lo:'10.255.5.1',rx:1000,ry:120,sx:1000,sy:260,px:1130,py:390,vx:870,vy:390},
 {key:'B',label:'Site B (East)',lan:subnet('10.52.0.0',24),lo:'10.255.5.2',rx:1660,ry:360,sx:1820,sy:360,px:1970,py:360},
 {key:'C',label:'Site C (South)',lan:subnet('10.53.0.0',24),srvNet:subnet('10.53.10.0',24),lo:'10.255.5.3',rx:1000,ry:620,sx:1000,sy:760,px:1130,py:890,vx:870,vy:890},
 {key:'D',label:'Site D (West)',lan:subnet('10.54.0.0',24),lo:'10.255.5.4',rx:340,ry:360,sx:180,sy:360,px:30,py:360},
] as const;

// Four /30 ring links around the loop: A↔B, B↔C, C↔D, D↔A
const RING_LINKS:[number,number,string,string,string][]=[
 [0,1,'10.250.0.0','10.250.0.1','10.250.0.2'],
 [1,2,'10.250.0.4','10.250.0.5','10.250.0.6'],
 [2,3,'10.250.0.8','10.250.0.9','10.250.0.10'],
 [3,0,'10.250.0.12','10.250.0.13','10.250.0.14'],
];

export function planRemoteRing(req:PlanRequest):Draft{
 resetP2p();
 const k=new Kit(),dr=draft(k);
 const v:Vendor=req.vendor==='arista'?'arista':req.vendor==='juniper'?'juniper':'cisco';
 const RTR:M=ROUTED_MODEL[v] as M;
 const SW:M=v==='arista'?{kind:'switch',modelKey:'arista-720xp-48zc2',label:'Arista 720XP-48ZC2'}
  :v==='juniper'?{kind:'switch',modelKey:'ex4300-48p',label:'Juniper EX4300-48P'}
  :{kind:'switch',modelKey:'c9200l-24p-4x',label:'Cisco Catalyst C9200L-24P-4X'};
 const SRV:M={kind:'server',modelKey:'r660',label:'Dell PowerEdge R660'};
 const PC:M={kind:'workstation',modelKey:'optiplex-7010t',label:'Dell OptiPlex 7010 Tower'};

 const rtrs:string[]=[],sws:string[]=[],pcs:string[]=[],srvs:Record<string,string>={};
 const specs:DeviceSpec[]=[];

 // ---- Step 1: Create the 4 remote site racks, routers, switches, user LANs and PCs (uniform port 1 = user LAN on every site!)
 for(let i=0;i<SITES.length;i++){
  const s=SITES[i],rk=k.rack(`SITE${s.key}-TR`,{units:24});
  const rtr=k.add(RTR.kind,`SITE${s.key}-RTR`,s.rx,s.ry,{...mk(RTR),rack:rk});
  const sw=k.add('switch',`SITE${s.key}-SW`,s.sx,s.sy,{...mk(SW),rack:rk});
  rtrs.push(rtr);sws.push(sw);

  // Router ↔ Switch user LAN link (port 1 on every site so Load & tweak port maps match across A/B/C/D!)
  const lan=k.link(rtr,sw,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});
  k.access(sw,lan.pz,10);
  const swNet=k.net(sw);
  swNet.vlans={'10':`SITE${s.key}-LAN`,...('srvNet' in s?{'20':'SERVERS'}:{})};
  swNet.svis={'10':{ip:s.lan.host(2),mask:M24,description:`Site ${s.key} switch management`}};
  (swNet as {defaultGateway?:string}).defaultGateway=s.lan.gw;

  const pc=k.add('workstation',`SITE${s.key}-PC`,s.px,s.py,{...mk(PC),vlan:10,net:{host:{mode:'static',ip:s.lan.host(20),mask:M24,gateway:s.lan.gw,dns:'10.51.10.10'}}});
  const pl=k.link(pc,sw,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});
  k.access(sw,pl.pz,10);
  pcs.push(pc);

  specs.push({
   ifaces:[{port:lan.pa,ip:s.lan.gw,len:24,desc:`Site ${s.key} user LAN`}],
   loopback:s.lo,
   ospf:{routerId:s.lo,networks:[{prefix:'10.250.0.0',len:24},{prefix:'10.255.5.0',len:24},{prefix:s.lan.network,len:24}],passiveIfaces:[lan.pa]},
  });
 }

 // ---- Step 2: Wire the 4 closed WAN ring links BEFORE optional SERVERS ports so ring ports are identical on Sites A, B, C & D!
 for(const [ia,ib,_net,ipA,ipB] of RING_LINKS){
  const sa=SITES[ia],sb=SITES[ib];
  const l=k.link(rtrs[ia],rtrs[ib],['os2-lc-lc','om4-lc-lc','cat6-ethernet'],{conA:['SFP+','SFP','RJ45'],conZ:['SFP+','SFP','RJ45']});
  specs[ia].ifaces.push({port:l.pa,ip:ipA,len:30,desc:`Ring WAN to SITE${sb.key}-RTR`});
  specs[ib].ifaces.push({port:l.pz,ip:ipB,len:30,desc:`Ring WAN to SITE${sa.key}-RTR`});
  k.run(`SITE${sa.key}-RTR`,`SITE${sb.key}-RTR`,l.type,`WAN ring segment ${sa.key}↔${sb.key} (${_net}/30): closed loop gives every site two physical paths.`);
 }

 // ---- Step 3: Wire dedicated SERVERS VLAN 20 legs on Site A (primary app/DNS) and Site C (opposite-side DR)
 for(let i=0;i<SITES.length;i++){
  const s=SITES[i];
  if(!('srvNet' in s&&s.srvNet))continue;
  const rk=k.d(rtrs[i]).rack,sw=sws[i];
  const sl=k.link(rtrs[i],sw,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});
  k.access(sw,sl.pz,20);
  specs[i].ifaces.push({port:sl.pa,ip:s.srvNet.gw,len:24,desc:`Site ${s.key} SERVERS VLAN 20`});
  specs[i].ospf!.passiveIfaces!.push(sl.pa);
  specs[i].ospf!.networks.push({prefix:s.srvNet.network,len:24});
  const srv=k.add('server',`SITE${s.key}-SRV`,s.vx,s.vy,{...mk(SRV),rack:rk,vlan:20,net:{
   host:{mode:'static',ip:s.srvNet.host(10),mask:M24,gateway:s.srvNet.gw},
   services:{dns:{enabled:s.key==='A',records:[{name:'ring.ops.lab',type:'A',value:'10.51.10.10'},{name:'dr.ops.lab',type:'A',value:'10.53.10.10'}]},http:{enabled:true}},
  }});
  const pSrv=k.link(srv,sw,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});
  k.access(sw,pSrv.pz,20);
  srvs[s.key]=srv;
 }

 // ---- Apply vendor-native CLI configuration on every site router
 for(let i=0;i<SITES.length;i++)configure(k,rtrs[i],v,specs[i]);

 for(const rk of k.b.racks)k.powerRack(rk.id);
 k.finishPower();
 k.opticItems();

 // ---- Probes & BOM
 dr.probes.push(
  {label:'SITEB-PC reaches Site A primary app server over the ring',from:pcs[1],to:{dev:srvs.A},expect:'reach'},
  {label:'SITEC-PC reaches Site A primary app server (opposite side of the ring, ECMP)',from:pcs[2],to:{dev:srvs.A},expect:'reach'},
  {label:'SITED-PC reaches Site C DR server over the ring',from:pcs[3],to:{dev:srvs.C},expect:'reach'},
  {label:'SITEA-PC reaches SITEB-PC across the ring',from:pcs[0],to:{dev:pcs[1]},expect:'reach'},
 );
 k.item('Remote site ring router',RTR.kind,mk(RTR),4,'One per site: two WAN ring uplinks + local LAN gateway running OSPF Area 0.');
 k.item('Site access switch','switch',mk(SW),4,'Local Layer-2 access switch for user and server ports at each site.');
 k.item('Site server','server',mk(SRV),2,'Primary app/DNS at Site A and DR replica across the ring at Site C.');
 k.item('Site workstation','workstation',mk(PC),4,'One test PC at each remote location.');

 dr.title='4-Site Remote WAN Ring (OSPF failover)';
 dr.summary='Four remote locations connected in a closed fiber ring (A ↔ B ↔ C ↔ D ↔ A) running OSPF Area 0. Every site has two independent paths to every other site, and cutting any fiber link automatically reroutes traffic the other way around the ring. Build Site A by hand, then load & tweak onto Sites B, C, and D.';
 dr.topology='4 remote sites in a closed OSPF Area 0 ring: 4 routers, 4 switches, 2 servers (Site A primary, Site C DR), 4 workstations';
 dr.vlans=[
  {id:10,name:'SITEA-LAN',subnet:'10.51.0.0/24',gateway:'10.51.0.1',purpose:'Site A (North) users'},
  {id:20,name:'SITEA-SERVERS',subnet:'10.51.10.0/24',gateway:'10.51.10.1',purpose:'Site A primary app & DNS'},
  {id:10,name:'SITEB-LAN',subnet:'10.52.0.0/24',gateway:'10.52.0.1',purpose:'Site B (East) users'},
  {id:10,name:'SITEC-LAN',subnet:'10.53.0.0/24',gateway:'10.53.0.1',purpose:'Site C (South) users'},
  {id:20,name:'SITEC-SERVERS',subnet:'10.53.10.0/24',gateway:'10.53.10.1',purpose:'Site C opposite-side DR server'},
  {id:10,name:'SITED-LAN',subnet:'10.54.0.0/24',gateway:'10.54.0.1',purpose:'Site D (West) users'},
 ];
 dr.rationale.push(
  'A ring gives four remote sites N = 4 fiber links (not N×(N−1)/2 = 6 for a full mesh) while surviving any single fiber cut or router failure.',
  'Placing the primary server at Site A (North) and DR server at Site C (South) puts them on opposite sides of the ring with two equal-cost paths (ECMP).',
  'OSPF Area 0 runs on the ring links and Loopback0 (10.255.5.1–.4), with every site LAN marked passive-interface so routing hellos never leak toward user desks.',
  'Sites B, C, and D mirror Site A’s exact template: build SITEA-RTR and SITEA-SW by hand for muscle memory, then Load & tweak onto Sites B, C, and D changing only hostname, Loopback0/router-id, the two /30 ring IPs, and the site LAN /24.',
 );
 dr.config.push(
  'Each site router: Loopback0 (10.255.5.1–.4/32), two /30 ring WAN links in 10.250.0.0/28, site LAN gateway (10.51–54.0.1/24), and OSPF process 1 Area 0 with passive LAN interfaces.',
  'Each site switch: VLAN 10 user access ports (and VLAN 20 SERVERS at Sites A and C), management SVI on .2, and default gateway pointing at the local site router.',
 );
 dr.warnings.push(
  'A ring survives one fiber cut cleanly; two simultaneous cuts split the ring into two islands unless you add a diagonal cross-link (A↔C or B↔D).',
 );
 return dr;
}
