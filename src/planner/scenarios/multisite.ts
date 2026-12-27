/* Scenario: several sites joined over the internet with IPsec (HOWTO-CATALOG §6).

   A head office and three sites, each on its own internet circuit, each with one IPsec VTI back to HQ. Site traffic
   reaches HQ directly and reaches another site through HQ (hub and spoke). Central services — DNS and a file server —
   live at HQ, which is the usual reason the tunnels exist.

   Stable names: ISP / Internet, HQ-FW, HQ-SW, HQ-SRV-1, SITE1-RTR / SITE1-SW / SITE1-PC-1 (…2, …3). */
import type {IpsecTunnel} from '../../net/types.ts';
import type {PlanRequest} from '../types.ts';
import {Kit} from '../kit.ts';
import {draft,mk,addRoute,natAcl,vtiPair,circuit,subnet,resetP2p,M30,type Draft,type M} from './common.ts';

const HQ_LAN=subnet('10.40.0.0',24),HQ_SRV=subnet('10.40.10.0',24);
const PSK='Str0ng!Lab-S2S';

export function planMultisiteVpn(req:PlanRequest):Draft{
 resetP2p();
 const k=new Kit(),dr=draft(k);
 const sites=Math.max(2,Math.min(6,req.sites??4))-1; // HQ plus N remote sites
 const FW:M={kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300-2N2S-4T2X'}; // HQ edge: IOS-XE, so the tunnels are typed into a console and verified
 const RTR:M={kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300-2N2S-4T2X'};
 const SW:M={kind:'switch',modelKey:'c9200l-24p-4x',label:'Cisco Catalyst C9200L-24P-4X'};
 const HQSW:M={kind:'switch',modelKey:'c9300-48p',label:'Cisco Catalyst C9300-48P'};
 const SRV:M={kind:'server',modelKey:'r660',label:'Dell PowerEdge R660'};
 const PC:M={kind:'workstation',modelKey:'optiplex-7010t',label:'Dell OptiPlex 7010 Tower'};

 const isp=k.add('router','ISP / Internet',1200,60,{modelKey:'mx204',net:{loopbacks:{'0':{ip:'8.8.8.8',mask:'255.255.255.255',description:'Internet test host'}},ifaces:{}}});
 k.net(isp).ipRouting=true;

 // ---- HQ: firewall, switch, one server holding DNS and files
 const hqRack=k.rack('HQ-TR',{units:42});
 const hqFw=k.add('router','HQ-FW',1200,200,{...mk(FW),rack:hqRack});
 const hqSw=k.add('switch','HQ-SW',1200,340,{...mk(HQSW),rack:hqRack});
 const hqWan=circuit(k,isp,hqFw,'198.51.100.0',req.internetMbps??1000,'HQ internet');
 const fn=k.net(hqFw);fn.acls={NAT:natAcl('10.40.0.0',16)};fn.nat={overload:{acl:'NAT',iface:hqWan.pz}};
 addRoute(k,hqFw,'0.0.0.0','0.0.0.0',hqWan.ispIp);
 const hqIn=k.link(hqFw,hqSw,['cat6-ethernet','om4-lc-lc'],{conA:['RJ45','SFP+'],conZ:['RJ45','SFP+','SFP28']});
 Object.assign(k.iface(hqFw,hqIn.pa),{ip:HQ_LAN.gw,mask:HQ_LAN.mask,nat:'inside',description:'HQ LAN'});
 const hqSwNet=k.net(hqSw);hqSwNet.vlans={'10':'HQ-USERS','20':'HQ-SERVERS'};
 hqSwNet.svis={'10':{ip:HQ_LAN.host(2),mask:HQ_LAN.mask,description:'management'}};
 (hqSwNet as {defaultGateway?:string}).defaultGateway=HQ_LAN.gw;
 k.access(hqSw,hqIn.pz,10);
 /* the server has its own network, HQ-SERVERS 10.40.10.0/24, on a second HQ-FW port (VLAN 20 on HQ-SW): staff and servers apart, so the login lists
    can admit the servers without the staff LAN (checker round 1, B2). 10.40.0.0/16 already covers it in every site route, NAT and tunnel */
 const hqSrvL=k.link(hqFw,hqSw,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});
 Object.assign(k.iface(hqFw,hqSrvL.pa),{ip:HQ_SRV.gw,mask:HQ_SRV.mask,nat:'inside',description:'HQ servers'});k.access(hqSw,hqSrvL.pz,20);
 const srv=k.add('server','HQ-SRV-1',1340,480,{...mk(SRV),rack:hqRack,vlan:20,net:{host:{mode:'static',ip:HQ_SRV.host(10),mask:HQ_SRV.mask,gateway:HQ_SRV.gw},services:{dns:{enabled:true,records:[{name:'files.hq.lab',type:'A',value:HQ_SRV.host(10)}]},http:{enabled:true}}}});
 const sl=k.link(srv,hqSw,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});k.access(hqSw,sl.pz,20);

 const hubTunnels:IpsecTunnel[]=[];
 const remotes:{pc:string;name:string}[]=[];
 for(let i=1;i<=sites;i++){
  const sn=subnet(`10.4${i}.0.0`,24),rack=k.rack(`SITE${i}-TR`,{units:24});
  const x=600+(i-1)*420;
  const rtr=k.add('router',`SITE${i}-RTR`,x,200,{...mk(RTR),rack});
  const sw=k.add('switch',`SITE${i}-SW`,x,340,{...mk(SW),rack});
  const wan=circuit(k,isp,rtr,`203.0.113.${(i-1)*4}`,Math.min(1000,req.internetMbps??1000),`SITE${i} internet`);
  const n=k.net(rtr);n.ipRouting=true;
  n.acls={NAT:natAcl(sn.network,24)};n.nat={overload:{acl:'NAT',iface:wan.pz}};
  addRoute(k,rtr,'0.0.0.0','0.0.0.0',wan.ispIp);
  const lan=k.link(rtr,sw,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});
  Object.assign(k.iface(rtr,lan.pa),{ip:sn.gw,mask:sn.mask,nat:'inside',description:`SITE${i} LAN`});
  k.access(sw,lan.pz,1);
  const swn=k.net(sw);swn.svis={'1':{ip:sn.host(2),mask:sn.mask,description:'management'}};(swn as {defaultGateway?:string}).defaultGateway=sn.gw;
  const pc=k.add('workstation',`SITE${i}-PC-1`,x,480,{...mk(PC),vlan:1,net:{host:{mode:'static',ip:sn.host(10),mask:sn.mask,gateway:sn.gw,dns:HQ_SRV.host(10)}}});
  const pl=k.link(pc,sw,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});k.access(sw,pl.pz,1);
  // one tunnel per site, addressed out of 169.254.i.0/30 so tunnel numbering reads like the site number
  const t=subnet(`169.254.${i}.0`,30);
  const [spoke,hub]=vtiPair({name:'Tunnel0',aPublic:wan.edgeIp,zPublic:hqWan.edgeIp,aTunnel:t.gw2,zTunnel:t.gw,psk:`${PSK}-${i}`,mask:M30});
  n.vpn={ipsec:[spoke]};
  hubTunnels.push({...hub,name:`Tunnel${i}`});
  addRoute(k,rtr,'10.40.0.0','255.255.0.0',t.gw,{iface:'Tunnel0'});
  for(let j=1;j<=sites;j++)if(j!==i)addRoute(k,rtr,`10.4${j}.0.0`,'255.255.0.0',t.gw,{iface:'Tunnel0'}); // site-to-site through the hub
  addRoute(k,hqFw,sn.network,'255.255.0.0',t.gw2,{iface:`Tunnel${i}`});
  remotes.push({pc,name:`SITE${i}-PC-1`});
  dr.probes.push({label:`SITE${i}-PC-1 reaches the HQ file server over the tunnel`,from:pc,to:{dev:srv},expect:'reach'});
  k.run(`SITE${i}-RTR`,'Internet',wan.type,'One circuit per site; the tunnel to HQ rides over it.');
 }
 k.net(hqFw).vpn={ipsec:hubTunnels};
 if(remotes.length>1)dr.probes.push({label:`${remotes[0].name} reaches ${remotes[1].name} through HQ (hub and spoke)`,from:remotes[0].pc,to:{dev:remotes[1].pc},expect:'reach'});
 dr.probes.push({label:'HQ server reaches the internet',from:srv,to:'8.8.8.8',expect:'reach'});

 for(const rk of k.b.racks)k.powerRack(rk.id);
 k.finishPower();
 k.opticItems();
 k.item('HQ edge router','router',mk(FW),1,`Terminates ${sites} site tunnels and NATs HQ to the internet.`);
 k.item('HQ switch','switch',mk(HQSW),1,'48 PoE ports for HQ staff and the server.');
 k.item('HQ server','server',mk(SRV),1,'Files and DNS for every site.');
 k.item('Site router','router',mk(RTR),sites,'One per site: internet, NAT for local breakout, and the tunnel to HQ.');
 k.item('Site switch','switch',mk(SW),sites,'24 PoE ports per site.');
 k.item('Site PC','workstation',mk(PC),sites,'A desk at each site to test from.');

 dr.title='Multi-site VPN';
 dr.summary=`A head office and ${sites} sites over the internet. Each site has one IPsec VTI to HQ; HQ holds DNS and files. Site-to-site traffic goes through HQ, so adding a site means one tunnel, not one per pair.`;
 dr.topology=`HQ firewall + switch + server; ${sites} sites, each a router, a switch and a tunnel to HQ`;
 dr.vlans=[{id:10,name:'HQ-USERS',subnet:HQ_LAN.cidr,gateway:HQ_LAN.gw,purpose:'HQ staff'},{id:20,name:'HQ-SERVERS',subnet:HQ_SRV.cidr,gateway:HQ_SRV.gw,purpose:'The file/DNS server'},
  ...Array.from({length:sites},(_,i)=>({id:1,name:`SITE${i+1}-LAN`,subnet:subnet(`10.4${i+1}.0.0`,24).cidr,gateway:subnet(`10.4${i+1}.0.0`,24).gw,purpose:`Site ${i+1} users`}))];
 dr.rationale.push(
  'Every tunnel is a routed VTI, so the routing table decides what crosses it. A policy-based VPN would need its selector list updated every time a subnet appears.',
  'Hub and spoke, not a full mesh: N sites need N tunnels instead of N×(N−1)/2, and site-to-site traffic takes one extra hop through HQ. That is the right trade until the sites talk to each other more than to HQ.',
  'Each site keeps its own internet breakout with NAT, so only traffic for 10.40/16 and the other sites goes down the tunnel.',
  'The sites use 10.41–10.4N.0.0/24, which never overlap: two sites with the same 192.168.1.0/24 would need NAT inside the tunnel, and that is the commonest reason a site-to-site VPN that "is up" carries nothing.');
 dr.config.push(
  'HQ firewall: WAN address and default route, one phase-1/phase-2 (VTI) per site, a route to each site subnet over its tunnel, NAT for HQ.',
  'Site router: WAN address and default route, one IPsec VTI to HQ, a route for 10.40.0.0/16 and for the other sites over the tunnel, NAT overload on the WAN for local breakout.',
  'Both ends use IKEv1 (crypto isakmp, which is what this lab types; prefer IKEv2 for a real deployment) with AES-256/SHA-256/DH 14 and clamp TCP MSS to 1360 so large transfers do not stall behind the tunnel MTU.');
 dr.warnings.push(
  'HQ and the sites are Catalyst 8300s so every tunnel is typed and verified here; a FortiGate or UniFi gateway carries the same design through its own UI.',
  'DMVPN (dynamic spoke-to-spoke) is not simulated: a site reaching another site always goes through HQ here.',
  'Remote-user VPN is a separate pattern; this scenario is site-to-site only.');
 dr.scale={maxUsers:req.users,uplinkGbps:(req.internetMbps??1000)/1000,oversubscription:'one circuit per site; HQ carries every site at once'};
 return dr;
}
export const MULTISITE_DEVICES=['ISP / Internet','HQ-FW','HQ-SW','HQ-SRV-1','SITE1-RTR','SITE1-SW','SITE1-PC-1'] as const;
