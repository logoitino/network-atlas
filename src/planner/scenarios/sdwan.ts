/* Scenario: a branch with two ISPs, in the SD-WAN pattern (HOWTO-CATALOG §3).

   HQ is the hub: a firewall facing two internet circuits with the campus core and servers behind it. Two branches dial
   in, each over both ISPs, so every branch has two IPsec overlays to the hub. The lab fails over with IP SLA probes and
   tracked routes — real SD-WAN picks a member per application from live SLA measurements, which the guide shows as a
   real-gear step. Local internet breakout is NAT on each branch's own circuit.

   Device names are stable (how-to guides quote them): HQ-FW, HQ-CORE, HQ-SRV-1/2, ISP-A, ISP-B,
   BR1-FW / BR1-SW / BR1-PC-1, BR2-RTR / BR2-SW / BR2-PC-1. */
import type {CableType} from '../../board.ts';
import type {IpsecTunnel} from '../../net/types.ts';
import type {PlanRequest} from '../types.ts';
import {Kit} from '../kit.ts';
import {draft,mk,routed,addRoute,natAcl,vtiPair,circuit,subnet,resetP2p,type Draft,type M} from './common.ts';

const HQ=subnet('10.40.0.0',24),HQ_SRV=subnet('10.40.10.0',24);
const BR=[subnet('10.41.0.0',24),subnet('10.42.0.0',24)];
// one /30 per overlay per branch: two tunnels sharing a subnet would make the hub send a branch's reply into the
// other branch's tunnel
const tunA=(i:number)=>subnet(`172.16.1.${i*4}`,30),tunB=(i:number)=>subnet(`172.16.2.${i*4}`,30);
const PSK='Str0ng!Lab-SDWAN';

export function planSdwanBranch(req:PlanRequest):Draft{
 resetP2p();
 const k=new Kit(),dr=draft(k);
// The hub edge is always a Catalyst 8300 (its CLI types every line of the pattern); the branch edge follows the
 // vendor the guide is teaching: 'fortinet' → FortiGate 100F, 'meraki' → MX68 (dashboard), anything else → C8300.
 const FW:M={kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300-2N2S-4T2X'};
 const EDGE:M=req.vendor==='fortinet'?{kind:'firewall',modelKey:'fortigate-100f',label:'Fortinet FortiGate 100F'}
  :req.vendor==='meraki'?{kind:'router',modelKey:'mx68',label:'Cisco Meraki MX68'}:FW;
 const CORE:M={kind:'switch',modelKey:'c9500-48y4c',label:'Cisco Catalyst C9500-48Y4C'};
 const SRV:M={kind:'server',modelKey:'r760',label:'Dell PowerEdge R760'};
 const ACC:M={kind:'switch',modelKey:'c9200l-24p-4x',label:'Cisco Catalyst C9200L-24P-4X'};
 const RTR:M={kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300-2N2S-4T2X'};
 const PC:M={kind:'workstation',modelKey:'optiplex-7010t',label:'Dell OptiPlex 7010 Tower'};

 // ---- two carriers, drawn as two ISP routers so a branch really has two independent paths
 // the carrier routers need a port each branch can terminate: a Meraki MX hands off on copper, the others on fibre
 const ispModel=req.vendor==='meraki'?'c8300-2n2s-4t2x':'mx204';
 const ispA=k.add('router','ISP-A',900,60,{modelKey:ispModel,net:{loopbacks:{'0':{ip:'8.8.8.8',mask:'255.255.255.255',description:'Internet test host'}},ifaces:{}}});
 const ispB=k.add('router','ISP-B',1500,60,{modelKey:ispModel,net:{loopbacks:{'0':{ip:'9.9.9.9',mask:'255.255.255.255',description:'Second carrier test host'}},ifaces:{}}});
 k.net(ispA).ipRouting=true;k.net(ispB).ipRouting=true;
 // the two carriers peer with each other: a branch on ISP-B has to be able to reach a hub circuit on ISP-A
 {const px=routed(k,ispA,ispB,['os2-lc-lc'],{conA:['SFP+'],conZ:['SFP+'],base:'10.253',n:0});
  addRoute(k,ispA,'198.51.100.0','255.255.255.0',px.zIp,{ad:20});addRoute(k,ispA,'203.0.113.0','255.255.255.0',px.zIp,{ad:20});
  addRoute(k,ispB,'198.51.100.0','255.255.255.0',px.aIp,{ad:20});addRoute(k,ispB,'203.0.113.0','255.255.255.0',px.aIp,{ad:20});
  k.run('ISP-A','ISP-B',px.type,'Carrier peering: the two providers exchange traffic, which is how a branch on one reaches a hub circuit on the other.');}

 // ---- HQ
 const rackHq=k.rack('HQ-MDF',{units:42});
 const hqFw=k.add('router','HQ-FW',1200,200,{...mk(FW),rack:rackHq});
 const core=k.add('switch','HQ-CORE',1200,340,{...mk(CORE),rack:rackHq});
 const wanA=circuit(k,ispA,hqFw,'198.51.100.0',req.internetMbps??1000,'ISP-A circuit');
 const wanB=circuit(k,ispB,hqFw,'198.51.100.4',req.internetMbps??1000,'ISP-B circuit');
 const fwNet=k.net(hqFw);
 fwNet.acls={NAT:natAcl('10.0.0.0',8)};fwNet.nat={overload:{acl:'NAT',iface:wanA.pz}};
 addRoute(k,hqFw,'0.0.0.0','0.0.0.0',wanA.ispIp);
 addRoute(k,hqFw,'0.0.0.0','0.0.0.0',wanB.ispIp,{ad:10}); // second carrier: the backup default
 // HQ inside: firewall → core, core holds the user and server subnets
 // both SFP+ cages carry a carrier circuit, so the inside link takes an SFP cage (1G fibre) or copper
 const inside=routed(k,hqFw,core,['om4-lc-lc','cat6-ethernet'],{conA:['SFP','SFP+','RJ45'],conZ:['SFP28','SFP+','RJ45']});
 Object.assign(k.iface(hqFw,inside.pa),{nat:'inside'});
 const coreNet=k.net(core);coreNet.ipRouting=true;
 coreNet.vlans={'10':'HQ-USERS','20':'HQ-SERVERS'};
 coreNet.svis={'10':{ip:HQ.gw,mask:HQ.mask,description:'HQ users'},'20':{ip:HQ_SRV.gw,mask:HQ_SRV.mask,description:'HQ servers'}};
 coreNet.loopbacks={'0':{ip:'10.255.0.1',mask:'255.255.255.255',description:'hub router-id / SLA target'}};
 addRoute(k,core,'0.0.0.0','0.0.0.0',inside.aIp);
 for(const net of [HQ,HQ_SRV])addRoute(k,hqFw,net.network,net.mask,inside.zIp);
 // the SLA target: every spoke probes the core loopback through its primary overlay, so the hub has to route it back
 addRoute(k,hqFw,'10.255.0.1','255.255.255.255',inside.zIp);
 const srv=[1,2].map(n=>{
  const id=k.add('server',`HQ-SRV-${n}`,1100+n*120,500,{...mk(SRV),rack:rackHq,vlan:20,net:{host:{mode:'static',ip:HQ_SRV.host(9+n),mask:HQ_SRV.mask,gateway:HQ_SRV.gw},services:{dns:{enabled:n===1,records:[{name:'app.hq.lab',type:'A',value:HQ_SRV.host(10)}]},http:{enabled:true}}}});
  const l=k.link(id,core,['cat6-ethernet','om4-lc-lc'],{conA:['RJ45','SFP28'],conZ:['RJ45','SFP28','SFP+']});k.access(core,l.pz,20);return id;});

 // ---- branches: one FortiGate spoke, one IOS-XE spoke, each with both overlays
 const tunnels:Record<string,IpsecTunnel[]>={[hqFw]:[]};
 const branchIds:string[]=[],pcs:string[]=[];
 const names=[{fw:'BR1-FW',sw:'BR1-SW',pc:'BR1-PC-1',model:EDGE,x:700},{fw:'BR2-FW',sw:'BR2-SW',pc:'BR2-PC-1',model:req.vendor?EDGE:RTR,x:1700}];
 names.forEach((b,i)=>{
  const sn=BR[i],rack=k.rack(`${b.fw.split('-')[0]}-TR`,{units:24});
  const edge=k.add(b.model.kind,b.fw,b.x,200,{...mk(b.model),rack});
  const sw=k.add('switch',b.sw,b.x,360,{...mk(ACC),rack});
  branchIds.push(edge);
  // both carriers reach this branch: wan1 on ISP-A, wan2 on ISP-B
  const a=circuit(k,ispA,edge,`203.0.113.${i*8}`,req.internetMbps??1000,'ISP-A (wan1)');
  const bC=circuit(k,ispB,edge,`203.0.113.${i*8+4}`,req.internetMbps??1000,'ISP-B (wan2)');
  const n=k.net(edge);
  n.ipRouting=true;
  n.acls={NAT:natAcl(sn.network,24)};n.nat={overload:{acl:'NAT',iface:a.pz}};
  addRoute(k,edge,'0.0.0.0','0.0.0.0',a.ispIp);
  addRoute(k,edge,'0.0.0.0','0.0.0.0',bC.ispIp,{ad:10});
  // the branch LAN, routed on the edge (one subnet per branch keeps the overlay routing simple)
  const lan=k.link(edge,sw,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});
  Object.assign(k.iface(edge,lan.pa),{ip:sn.gw,mask:sn.mask,nat:'inside',description:`${b.sw} LAN`});
  k.access(sw,lan.pz,1);
  const swNet=k.net(sw);(swNet as {defaultGateway?:string}).defaultGateway=sn.gw;
  swNet.ifaces={...swNet.ifaces};swNet.svis={'1':{ip:sn.host(2),mask:sn.mask,description:'management'}};
  const pc=k.add('workstation',b.pc,b.x,520,{...mk(PC),vlan:1,net:{host:{mode:'static',ip:sn.host(10),mask:sn.mask,gateway:sn.gw,dns:HQ_SRV.host(10)}}});
  const pl=k.link(pc,sw,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});k.access(sw,pl.pz,1);pcs.push(pc);
  // two overlays to the hub: Tunnel1 over ISP-A, Tunnel2 over ISP-B
  const ta=tunA(i),tb=tunB(i);
  const [spokeA,hubA]=vtiPair({name:'Tunnel1',aPublic:a.edgeIp,zPublic:wanA.edgeIp,aTunnel:ta.gw2,zTunnel:ta.gw,psk:PSK});
  const [spokeB,hubB]=vtiPair({name:'Tunnel2',aPublic:bC.edgeIp,zPublic:wanB.edgeIp,aTunnel:tb.gw2,zTunnel:tb.gw,psk:PSK});
  n.vpn={ipsec:[spokeA,spokeB]};
  tunnels[hqFw].push({...hubA,name:`Tunnel1${i+1}`},{...hubB,name:`Tunnel2${i+1}`});
  // HQ over the primary overlay, failing to the second: IP SLA watches the hub loopback through Tunnel1
  // the probe follows its own untracked route down Tunnel1 — tracking the route you are testing would latch it down
  addRoute(k,edge,'10.255.0.1','255.255.255.255',ta.gw,{iface:'Tunnel1'});
  n.ipSla={'1':{type:'icmp-echo',target:'10.255.0.1',frequencyS:5,scheduled:true}};
  n.track={'1':{type:'ip-sla',sla:1,what:'reachability'}};
  addRoute(k,edge,'10.40.0.0','255.255.0.0',ta.gw,{iface:'Tunnel1',track:1});
  addRoute(k,edge,'10.40.0.0','255.255.0.0',tb.gw,{iface:'Tunnel2',ad:10});
  // branch to branch goes through the hub: without these routes the default route wins and a packet for the other
  // branch leaves to the internet, where its private address goes nowhere
  BR.forEach((other,j)=>{if(j===i)return;
   addRoute(k,edge,other.network,other.mask,ta.gw,{iface:'Tunnel1',track:1});
   addRoute(k,edge,other.network,other.mask,tb.gw,{iface:'Tunnel2',ad:10});});
  // the hub routes the branch back over the same two overlays, tracking the primary tunnel so return traffic fails over too!
  const hubSla=i+1;
  (fwNet.ipSla??={})[String(hubSla)]={type:'icmp-echo',target:ta.gw2,frequencyS:5,scheduled:true};
  (fwNet.track??={})[String(hubSla)]={type:'ip-sla',sla:hubSla,what:'reachability'};
  addRoute(k,hqFw,sn.network,sn.mask,ta.gw2,{iface:`Tunnel1${i+1}`,track:hubSla});
  addRoute(k,hqFw,sn.network,sn.mask,tb.gw2,{iface:`Tunnel2${i+1}`,ad:10});
  dr.probes.push(
   {label:`${b.pc} reaches the HQ application server over the primary overlay`,from:pc,to:{dev:srv[0]},expect:'reach'},
   {label:`${b.pc} reaches the internet through its own circuit (local breakout)`,from:pc,to:'8.8.8.8',expect:'reach'});
  k.item('Branch router (SD-WAN spoke)',b.model.kind,mk(b.model),1,
   i===0?'Terminates both overlays and does local breakout with NAT on wan1.':'IOS-XE spoke: two IPsec VTIs, IP SLA and tracked routes — the same pattern a controller would push.');
  k.item('Branch access switch','switch',mk(ACC),1,'24 PoE ports for the branch; the edge routes its LAN.');
  k.item('Branch PC','workstation',mk(PC),1,'A desk to test from.');
  k.run(`${b.fw} wan1 / wan2`,'ISP-A / ISP-B',a.type,'One circuit per carrier: physically separate paths, so one outage cannot take both overlays.');
  k.run(b.fw,b.sw,lan.type,'Branch LAN on a routed port: no VLAN crosses the WAN, so the overlay carries one subnet per branch.');
 });
 k.net(hqFw).vpn={ipsec:tunnels[hqFw]};

 // ---- BOM / narrative
 k.item('Hub edge router','router',mk(FW),1,'Terminates every branch overlay on both circuits and NATs HQ to the internet.');
 k.item('HQ core switch','switch',mk(CORE),1,'Layer-3 core: user and server VLANs, default route to the firewall.');
 k.item('HQ server','server',mk(SRV),2,'The application and DNS the branches reach over the overlay.');
 k.run('HQ-FW','HQ-CORE',inside.type,'10G fibre inside link, routed: the core points its default at the firewall and the firewall routes the HQ subnets back.');
 k.run('HQ-FW wan1 / wan2','ISP-A / ISP-B',wanA.type,'Two carriers at the hub as well: a branch can lose either ISP and still reach HQ.');
 for(const rk of k.b.racks)k.powerRack(rk.id);
 k.finishPower();
 k.opticItems();

 dr.title='Branch with dual ISPs (SD-WAN pattern)';
 dr.summary=`A hub and two branches. Each branch has two internet circuits and two IPsec overlays to HQ (a /30 per overlay: 172.16.1.x over ISP-A, 172.16.2.x over ISP-B). IP SLA watches the hub through the primary overlay; when it stops answering, the tracked route is withdrawn and traffic moves to the second overlay with no one touching anything. Internet traffic breaks out locally at each branch.`;
 dr.topology='HQ firewall (2 circuits) + core + servers; two branches, each with 2 circuits and 2 IPsec VTIs to HQ';
 dr.vlans=[{id:10,name:'HQ-USERS',subnet:HQ.cidr,gateway:HQ.gw,purpose:'HQ staff'},{id:20,name:'HQ-SERVERS',subnet:HQ_SRV.cidr,gateway:HQ_SRV.gw,purpose:'Applications and DNS the branches use'}];
 dr.rationale.push(
  'Two carriers, not two cables to one carrier: a branch survives a provider outage, not just a cut patch lead.',
  'Each overlay is an IPsec VTI — a routed tunnel interface — so ordinary routing decides the path. No policy-based VPN selectors to keep in step as subnets change.',
  'IP SLA pings the hub loopback through Tunnel1 every 5 seconds; the static route to HQ is tracked to that probe. When the probe fails the route disappears and the one through Tunnel2 (higher distance) takes over.',
  'The MSS is clamped to 1360 on every tunnel. Without it, a full-size TCP segment plus ESP overhead exceeds the path MTU and large transfers hang while pings still work.',
  'Internet traffic leaves at the branch (NAT on wan1) instead of going to HQ first: that is the point of SD-WAN, and it keeps SaaS traffic off the overlay.',
  'Branch-to-branch traffic rides the same overlays through the hub: each spoke carries a route for the other branch prefixes down Tunnel1 (tracked) and Tunnel2 (backup). Without them the default route wins and a packet addressed to the other branch leaves to the internet, where a private address goes nowhere. Only NAT for the branch\'s own subnet is applied on the circuit, so overlay traffic is never translated.');
 dr.config.push(
  'Hub: two WAN interfaces with a default route each (the second at a higher distance), IPsec VTIs for every branch overlay, and routes to each branch subnet over the matching tunnel.',
  'Branch: wan1/wan2 addresses and defaults; crypto proposals (IKEv2, AES-256, SHA-256, DH 14); Tunnel1 and Tunnel2 with tunnel addresses; `ip sla 1` icmp-echo to the hub loopback sourced from Tunnel1; `track 1 ip sla 1 reachability`; `ip route 10.40.0.0 255.255.0.0 Tunnel1 track 1` and the same route via Tunnel2 at distance 10.',
  'Branch NAT overload on wan1 for local breakout; the overlay routes are matched before the default, so HQ traffic is never NATed.');
 dr.warnings.push(
  'The spokes and the hub are Catalyst 8300s: every line of this pattern (crypto, tunnels, IP SLA, tracked routes) is typed into a console and verified here. A FortiGate hub would carry the same design, but its SD-WAN rule engine is real-gear only.',
  'Real SD-WAN chooses a member per application from live latency/jitter/loss measurements (FortiOS `config system sdwan`): that selection is not simulated. This lab fails over on reachability, which is the behaviour you can verify here.',
  'Application steering (NBAR) is partial, and spoke-to-spoke tunnels (DMVPN/NHRP) are not simulated — branch-to-branch traffic goes through the hub.');
 dr.scale={maxUsers:req.users,uplinkGbps:(req.internetMbps??1000)/1000,oversubscription:'2 circuits per site; either carries the site on its own'};
 // branch to branch, the reachability a hub-and-spoke design is supposed to give you
 if(pcs.length>1)dr.probes.push({label:`${k.d(pcs[0]).name} reaches ${k.d(pcs[1]).name} at the other branch (spoke → hub → spoke)`,from:pcs[0],to:{dev:pcs[1]},expect:'reach'});
 dr.probes.push({label:'HQ server answers on the hub loopback (the SLA target)',from:srv[0],to:'10.255.0.1',expect:'reach'});
 return dr;
}
export const SDWAN_DEVICES=['ISP-A','ISP-B','HQ-FW','HQ-CORE','HQ-SRV-1','HQ-SRV-2','BR1-FW','BR1-SW','BR1-PC-1','BR2-FW','BR2-SW','BR2-PC-1'] as const;
void (null as unknown as CableType);
