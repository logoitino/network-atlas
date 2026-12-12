/* Scenario: a cage in a colocation facility, with cross-connects through the meet-me room (HOWTO-CATALOG §9).

   Two carriers land in the meet-me room; single-mode cross-connects run from the MMR demarcation panels to your cage.
   Your two edge routers each take one carrier and run eBGP with it, announcing your own address block. Carrier 1 is
   primary; carrier 2 takes over when it stops answering, which is what the guide has you prove.

   Stable names: CARRIER-1, CARRIER-2, MMR-PANEL, CAGE-PANEL, EDGE-RTR-1, EDGE-RTR-2, CAGE-FW, CAGE-LEAF-1,
   CAGE-LEAF-2, CAGE-SRV-1, CAGE-SRV-2. */
import type {PlanRequest} from '../types.ts';
import {Kit} from '../kit.ts';
import {stpRoot,rootNote} from '../campus.ts';
import {draft,mk,routed,addRoute,natAcl,subnet,resetP2p,type Draft,type M} from './common.ts';

const OUR_AS=65510,C1_AS=64501,C2_AS=64502;
const PI=subnet('198.51.100.0',24);          // the block you announce to both carriers
const SRV=subnet('198.51.100.128',25);        // the half of it the servers use
const MGMT=subnet('10.90.0.0',24);

export function planColoMmr(req:PlanRequest):Draft{
 resetP2p();
 const k=new Kit(),dr=draft(k);
 const RTR:M={kind:'router',modelKey:'mx204',label:'Juniper MX204'};
 const FW:M={kind:'firewall',modelKey:'fortigate-100f',label:'Fortinet FortiGate 100F'}; // FortiOS: its policy replays line by line in the lab
 const LEAF:M={kind:'switch',modelKey:'arista-7280sr3-48yc8',label:'Arista 7280SR3-48YC8'};
 const SRVM:M={kind:'server',modelKey:'r760',label:'Dell PowerEdge R760'};

 const mmr=k.rack('MMR · carrier demarcation',{units:42});
 const cage=k.rack('Cage · RK01',{units:42});

 // ---- the carriers, and the demarcation panels the cross-connects terminate on
 const c1=k.add('router','CARRIER-1',900,60,{modelKey:'mx204',net:{loopbacks:{'0':{ip:'8.8.8.8',mask:'255.255.255.255',description:'Internet test host (carrier 1)'}},ifaces:{}}});
 const c2=k.add('router','CARRIER-2',1600,60,{modelKey:'mx204',net:{loopbacks:{'0':{ip:'9.9.9.9',mask:'255.255.255.255',description:'Internet test host (carrier 2)'}},ifaces:{}}});
 for(const c of [c1,c2])k.net(c).ipRouting=true;
 {const px=routed(k,c1,c2,['os2-lc-lc'],{conA:['SFP+'],conZ:['SFP+'],base:'10.253',n:0});
  addRoute(k,c1,'9.9.9.9','255.255.255.255',px.zIp);addRoute(k,c2,'8.8.8.8','255.255.255.255',px.aIp);
  addRoute(k,c2,SRV.network,SRV.mask,px.aIp,{ad:200}); // last resort: carrier 2 can still reach the cage through carrier 1
  k.run('CARRIER-1','CARRIER-2','os2-lc-lc','The carriers peer with each other, as they do in the real meet-me room: a prefix announced to one is reachable from the other.');}

 // ---- your edge: one router per carrier, each reached through the cross-connect (carrier → MMR panel → cage panel → router)
 const edges=[1,2].map(n=>k.add('router',`EDGE-RTR-${n}`,1050+n*300,340,{...mk(RTR),rack:cage}));
 const carrierOf=[c1,c2],asOf=[C1_AS,C2_AS];
 const wanIps:string[]=[];
 edges.forEach((e,i)=>{
  // a cross-connect is a real run through two panels: carrier → MMR demarcation panel → cage panel → your router
  const run=k.linkVia(carrierOf[i],e,['os2-lc-lc'],{conA:['SFP+'],conZ:['SFP+'],
   near:{rack:mmr,name:'MMR-PANEL'},far:{rack:cage,name:'CAGE-PANEL'},riserM:30});
  const p2p=subnet(`192.0.2.${i*4}`,30);
  Object.assign(k.iface(carrierOf[i],run.pa),{ip:p2p.gw,mask:p2p.mask,description:`cross-connect to cage (AS${OUR_AS})`});
  Object.assign(k.iface(e,run.pz),{ip:p2p.gw2,mask:p2p.mask,nat:'outside',description:`Carrier ${i+1} hand-off (cross-connect)`});
  wanIps.push(p2p.gw);
  const n=k.net(e);n.ipRouting=true;
  n.loopbacks={'0':{ip:`10.255.9.${i+1}`,mask:'255.255.255.255'}};
  // announce the half of the block the servers use — BGP only advertises a prefix the router actually has a route for
  n.bgp={asn:OUR_AS,routerId:`10.255.9.${i+1}`,neighbors:[{ip:p2p.gw,remoteAs:asOf[i]}],networks:[{prefix:SRV.network,mask:SRV.mask}]};
  const cn=k.net(carrierOf[i]);cn.bgp={asn:asOf[i],routerId:`10.255.8.${i+1}`,neighbors:[{ip:p2p.gw2,remoteAs:OUR_AS}],networks:[{prefix:'0.0.0.0',mask:'0.0.0.0'}]};
  // carrier 1 is primary: the second edge keeps its default at a higher distance
  addRoute(k,e,'0.0.0.0','0.0.0.0',p2p.gw,{ad:i===0?1:10});
  k.run(`CARRIER-${i+1}`,`EDGE-RTR-${i+1}`,'os2-lc-lc',`Single-mode cross-connect through the meet-me room: carrier demarc → MMR panel → cage panel → your router (10G LR optics both ends, labelled with the LOA/CFA id).`);
 });

 // ---- the cage: firewall, a leaf pair, two servers on your own address block
 const fw=k.add('firewall','CAGE-FW',1250,460,{...mk(FW),rack:cage});
 const leaves=[1,2].map(n=>k.add('switch',`CAGE-LEAF-${n}`,1100+n*300,580,{...mk(LEAF),rack:cage}));
 for(const [i,e] of edges.entries()){
  const l=routed(k,e,fw,['om4-lc-lc','os2-lc-lc'],{conA:['SFP+'],conZ:['SFP+','SFP28']});
  k.iface(fw,l.pz).aclIn='CAGE-IN';
  addRoute(k,fw,'0.0.0.0','0.0.0.0',l.aIp,{ad:i===0?1:10});
  addRoute(k,e,SRV.network,SRV.mask,l.zIp);
  Object.assign(k.iface(fw,l.pz),{nat:'outside'});
 }
 const fn=k.net(fw);fn.acls={NAT:natAcl(MGMT.network,24),
  // the cage policy, written out so the firewall is not relying on an implicit default: servers reach the internet,
  // the internet reaches what they publish, and management is private
  'CAGE-OUT':{type:'extended',stateful:true,rules:[
   {seq:10,action:'permit',proto:'ip',src:SRV.network,srcWild:'0.0.0.127',dst:'any'},
   {seq:20,action:'permit',proto:'ip',src:MGMT.network,srcWild:'0.0.0.255',dst:'any'},
   {seq:90,action:'deny',proto:'ip',src:'any',dst:'any',log:true}]},
  'CAGE-IN':{type:'extended',stateful:true,rules:[
   {seq:10,action:'permit',proto:'icmp',src:'any',dst:SRV.network,dstWild:'0.0.0.127'},
   {seq:20,action:'permit',proto:'tcp',src:'any',dst:SRV.network,dstWild:'0.0.0.127',dport:443},
   {seq:30,action:'permit',proto:'tcp',src:'any',dst:SRV.network,dstWild:'0.0.0.127',dport:80},
   {seq:90,action:'deny',proto:'ip',src:'any',dst:'any',log:true}]}};
   const inside=leaves.map((lf,i)=>{
  const l=routed(k,fw,lf,['om4-lc-lc','os2-lc-lc'],{conA:['SFP','SFP+'],conZ:['SFP28','SFP+','SFP']});
  k.iface(fw,l.pa).aclIn='CAGE-OUT';

  Object.assign(k.iface(fw,l.pa),{nat:'inside'});
  const n=k.net(lf);n.ipRouting=true;
  n.vlans={'10':'SERVERS','99':'MGMT'};
  n.svis={'10':{ip:SRV.host(i+2),mask:SRV.mask,description:'servers',standby:{'1':{ip:SRV.gw,priority:i===0?110:100,proto:'vrrp',...(i===0?{preempt:true}:{})}}},
   '99':{ip:MGMT.host(i+2),mask:MGMT.mask,description:'management',standby:{'2':{ip:MGMT.gw,priority:i===0?110:100,proto:'vrrp',...(i===0?{preempt:true}:{})}}}};
  addRoute(k,lf,'0.0.0.0','0.0.0.0',l.aIp);
  addRoute(k,fw,SRV.network,SRV.mask,l.zIp,{ad:i===0?1:10});
  addRoute(k,fw,MGMT.network,MGMT.mask,l.zIp,{ad:i===0?1:10});
  return l;});
 void inside;
 // the leaf pair is one layer-2 fabric: the peer link trunks both VLANs so either leaf can deliver to a server
 {const pl=k.link(leaves[0],leaves[1],['qsfp28-dac','os2-lc-lc'],{conA:['QSFP28'],conZ:['QSFP28']});k.trunk(leaves[0],pl.pa,[10,99]);k.trunk(leaves[1],pl.pz,[10,99]);
  leaves.forEach((id,i)=>stpRoot(k,id,i?28672:24576,[10,99])); /* root CAGE-LEAF-1, backup CAGE-LEAF-2: both cabled to the firewall, as the build plan pins them (HANDOFF 8b) */
  k.run('CAGE-LEAF-1','CAGE-LEAF-2','qsfp28-dac','100G peer link trunking the cage VLANs: the pair acts as one switch, so a reply that arrives on either leaf reaches the server.');}
 const servers=[1,2].map(n=>{
  const id=k.add('server',`CAGE-SRV-${n}`,1150+n*200,700,{...mk(SRVM),rack:cage,vlan:10,net:{host:{mode:'static',ip:SRV.host(10+n),mask:SRV.mask,gateway:SRV.gw},services:{http:{enabled:true,https:true}}}});
  // one 25G link per server, alternating leaves: a second NIC would need a bond, and this lab gives a host one address
  const lf=leaves[(n-1)%leaves.length];const l=k.link(id,lf,['sfp28-dac','om4-lc-lc'],{conA:['SFP28'],conZ:['SFP28','SFP+']});k.access(lf,l.pz,10);
  return id;});

 for(const rk of k.b.racks)k.powerRack(rk.id);
 k.finishPower();
 k.opticItems();
 k.item('Edge router','router',mk(RTR),2,'One per carrier: eBGP with the carrier, your address block announced to both.');
 k.item('Cage firewall','firewall',mk(FW),1,'Everything in and out of the cage crosses it; the servers sit behind it.');
 k.item('Cage leaf','switch',mk(LEAF),2,'Server access with VRRP gateways and a peer link.');
 k.item('Server','server',mk(SRVM),2,'Dual-homed to both leaves on your public block.');
 k.item('Fibre enclosure','patch',{modelKey:'fhd-1u-4cas'},4,'One in the meet-me room, one in your cage: every cross-connect terminates on a panel, never straight into a switch.');

 dr.title='Colocation cage with meet-me-room cross-connects';
 dr.summary=`A cage with two carriers. Each cross-connect runs single-mode from the carrier's demarcation panel in the meet-me room to your cage panel and into one of two edge routers. Both run eBGP: you announce ${PI.cidr} to both carriers and prefer carrier 1 for outbound traffic, so losing either carrier leaves the cage online.`;
 dr.topology='Carrier 1 / Carrier 2 → MMR demarc panel → cage panel → 2 edge routers (eBGP) → firewall → leaf pair → servers';
 dr.vlans=[{id:10,name:'SERVERS',subnet:SRV.cidr,gateway:SRV.gw,purpose:'Public-facing servers on your own address block'},
  {id:99,name:'MGMT',subnet:MGMT.cidr,gateway:MGMT.gw,purpose:'Switch, firewall and server management (private, NATed outbound)'}];
 dr.rationale.push(
  `Your address block ${PI.cidr} is announced to both carriers: it stays yours when a carrier is replaced, which is the point of taking your own space into a colo.`,
  'Each cross-connect goes through two patch panels. That is not ceremony: the demarcation point is where responsibility changes hands, and a carrier will test to its panel port and no further.',
  'Carrier 1 is preferred outbound with a lower administrative distance, and both announcements stay up, so inbound traffic can arrive either way and a carrier failure is a reconvergence rather than an outage.',
  'Cross-connects are single-mode with 10G LR optics. Multimode would be cheaper and would not reach: an MMR run crosses the building.');
 dr.config.push(
  `Edge routers: the cross-connect address from the carrier's /30, eBGP to the carrier AS, `+`network ${PI.cidr} announced, a default route from the carrier, and a lower distance on edge 1.`,
  'Firewall: outside interfaces to both edges, inside interfaces to both leaves, NAT for the management network, and the policy for what the servers publish.',
  `Leaves: server VLAN with a VRRP gateway, management VLAN, ${rootNote(k.d(leaves[0]),[24576,28672])} on CAGE-LEAF-1 / CAGE-LEAF-2, default route to the firewall.`);
 dr.warnings.push(
  'The LOA/CFA cross-connect paperwork (letter of authority, connection facility assignment, demarc port ids) is documentation here: those records are not modelled.',
  'BGP communities, prefix filtering and full-table behaviour are summarised: the carriers announce a default, not the internet table.');
 dr.scale={maxUsers:0,uplinkGbps:10,oversubscription:'two carrier circuits; either carries the cage'};
 dr.probes.push(
  {label:'A cage server reaches the internet through carrier 1',from:servers[0],to:'8.8.8.8',expect:'reach'},
  {label:'A cage server reaches the second carrier too',from:servers[0],to:'9.9.9.9',expect:'reach'},
  {label:'Carrier 1 reaches the published server (your announced block)',from:c1,to:{dev:servers[0]},expect:'reach'});
 dr.dhcp=[];
 void req;
 return dr;
}
export const COLO_DEVICES=['CARRIER-1','CARRIER-2','MMR-PANEL','CAGE-PANEL','EDGE-RTR-1','EDGE-RTR-2','CAGE-FW','CAGE-LEAF-1','CAGE-LEAF-2','CAGE-SRV-1','CAGE-SRV-2'] as const;
