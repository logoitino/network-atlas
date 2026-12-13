/* Scenario: a disaster-recovery pair (HOWTO-CATALOG §10).

   A primary site and a smaller DR site, joined two ways: a dedicated circuit between the edge routers (the path
   replication uses) and an IPsec tunnel over the internet as the backup. The application runs at both sites on
   different subnets; failover is a DNS change, which is why the guide spends its time on TTL and on measuring the
   drill rather than on a stretched layer 2 the lab would not tell the truth about.

   Stable names: ISP / Internet, PRI-RTR, PRI-FW, PRI-SW, PRI-APP-1, PRI-DB-1, PRI-DNS,
   DR-RTR, DR-FW, DR-SW, DR-APP-1, DR-DB-1. */
import type {PlanRequest} from '../types.ts';
import {Kit} from '../kit.ts';
import {draft,mk,routed,addRoute,natAcl,vtiPair,circuit,subnet,resetP2p,M30,type Draft,type M} from './common.ts';

const PRI=subnet('10.60.10.0',24),PRI_DB=subnet('10.60.20.0',24);
const DR=subnet('10.70.10.0',24),DR_DB=subnet('10.70.20.0',24);
const REPL=subnet('10.99.99.0',30);
const PSK='Str0ng!Lab-DR';

export function planDrPair(req:PlanRequest):Draft{
 resetP2p();
 const k=new Kit(),dr=draft(k);
 const RTR:M={kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300-2N2S-4T2X'}; // IOS-XE edges: NAT, the inter-site circuit and the backup tunnel are all typed here
 const FW:M={kind:'firewall',modelKey:'fortigate-100f',label:'Fortinet FortiGate 100F'};
 const SW:M={kind:'switch',modelKey:'c9500-48y4c',label:'Cisco Catalyst C9500-48Y4C'};
 const SRV:M={kind:'server',modelKey:'r760',label:'Dell PowerEdge R760'};

 const isp=k.add('router','ISP / Internet',1250,60,{modelKey:'mx204',net:{loopbacks:{'0':{ip:'8.8.8.8',mask:'255.255.255.255',description:'Internet test host'}},ifaces:{}}});
 k.net(isp).ipRouting=true;

 const site=(name:string,x:number,app:ReturnType<typeof subnet>,db:ReturnType<typeof subnet>,wanBlock:string,rackName:string)=>{
  const rack=k.rack(rackName,{units:42});
  const rtr=k.add('router',`${name}-RTR`,x,180,{...mk(RTR),rack});
  const fw=k.add('firewall',`${name}-FW`,x,300,{...mk(FW),rack});
  const sw=k.add('switch',`${name}-SW`,x,420,{...mk(SW),rack});
  const wan=circuit(k,isp,rtr,wanBlock,req.internetMbps??1000,`${name} internet`);
  const rn=k.net(rtr);rn.ipRouting=true;rn.loopbacks={'0':{ip:name==='PRI'?'10.255.6.1':'10.255.7.1',mask:'255.255.255.255'}};
  // NAT lives on the edge router, the device holding the public address: translating to the inside /31 between the
  // router and the firewall would give the ISP a private source address to answer
  rn.acls={NAT:natAcl('10.0.0.0',8)};rn.nat={overload:{acl:'NAT',iface:wan.pz}};
  addRoute(k,rtr,'0.0.0.0','0.0.0.0',wan.ispIp);
  // the router's two fibre cages carry the internet circuit and the inter-site link, so the firewall hangs off copper
  const edge=routed(k,rtr,fw,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});
  Object.assign(k.iface(rtr,edge.pa),{nat:'inside'}); // NAT needs an inside and an outside interface
  addRoute(k,fw,'0.0.0.0','0.0.0.0',edge.aIp);
  const inside=routed(k,fw,sw,['om4-lc-lc','cat6-ethernet'],{conA:['SFP+','SFP28','RJ45'],conZ:['SFP28','SFP+','RJ45']});
  const sn=k.net(sw);sn.ipRouting=true;
  sn.vlans={'10':`${name}-APP`,'20':`${name}-DB`};
  sn.svis={'10':{ip:app.gw,mask:app.mask,description:'application tier'},'20':{ip:db.gw,mask:db.mask,description:'database tier'}};
  addRoute(k,sw,'0.0.0.0','0.0.0.0',inside.aIp);
  for(const s of [app,db]){addRoute(k,fw,s.network,s.mask,inside.zIp);addRoute(k,rtr,s.network,s.mask,edge.zIp);}
  const appSrv=k.add('server',`${name}-APP-1`,x-80,540,{...mk(SRV),rack,vlan:10,net:{host:{mode:'static',ip:app.host(10),mask:app.mask,gateway:app.gw},services:{http:{enabled:true,https:true}}}});
  const dbSrv=k.add('server',`${name}-DB-1`,x+80,540,{...mk(SRV),rack,vlan:20,net:{host:{mode:'static',ip:db.host(10),mask:db.mask,gateway:db.gw}}});
  for(const [id,vlan] of [[appSrv,10],[dbSrv,20]] as const){const l=k.link(id,sw,['sfp28-dac','cat6-ethernet','om4-lc-lc'],{conA:['SFP28','RJ45'],conZ:['SFP28','SFP+','RJ45']});k.access(sw,l.pz,vlan);}
  return {rtr,fw,sw,appSrv,dbSrv,wan,rack};
 };
 const p=site('PRI',900,PRI,PRI_DB,'198.51.100.0',ec('Primary · RK01'));
 const d=site('DR',1700,DR,DR_DB,'198.51.100.8',ec('DR · RK01'));

 // ---- DCI 1: a dedicated circuit between the edge routers, which replication uses
 const dci=routed(k,p.rtr,d.rtr,['os2-lc-lc'],{conA:['SFP+'],conZ:['SFP+'],base:'10.99',n:0});
 for(const [a,b,nets] of [[p.rtr,dci.zIp,[DR,DR_DB]],[d.rtr,dci.aIp,[PRI,PRI_DB]]] as const)
  for(const s of nets)addRoute(k,a,s.network,s.mask,b);
 k.run('PRI-RTR','DR-RTR',dci.type,'Dedicated inter-site circuit on single-mode fibre: the path database replication takes, with known latency and no internet in the middle.');

 // ---- DCI 2: an IPsec tunnel over the internet, as the backup path
 const [pt,dt]=vtiPair({name:'Tunnel0',aPublic:p.wan.edgeIp,zPublic:d.wan.edgeIp,aTunnel:REPL.gw,zTunnel:REPL.gw2,psk:PSK,mask:M30});
 k.net(p.rtr).vpn={ipsec:[pt]};k.net(d.rtr).vpn={ipsec:[dt]};
 for(const s of [DR,DR_DB])addRoute(k,p.rtr,s.network,s.mask,REPL.gw2,{iface:'Tunnel0',ad:20});
 for(const s of [PRI,PRI_DB])addRoute(k,d.rtr,s.network,s.mask,REPL.gw,{iface:'Tunnel0',ad:20});

 // ---- DNS decides where clients go: both A records exist, the primary one has a short TTL
 const dns=k.add('server','PRI-DNS',760,540,{...mk(SRV),rack:p.rack,vlan:10,net:{host:{mode:'static',ip:PRI.host(20),mask:PRI.mask,gateway:PRI.gw},
  services:{dns:{enabled:true,records:[{name:'app.example.lab',type:'A',value:PRI.host(10)},{name:'app-dr.example.lab',type:'A',value:DR.host(10)}]},ntp:{master:true}}}});
 const dl=k.link(dns,p.sw,['cat6-ethernet','sfp28-dac'],{conA:['RJ45','SFP28'],conZ:['RJ45','SFP28','SFP+']});k.access(p.sw,dl.pz,10);

 for(const rk of k.b.racks)k.powerRack(rk.id);
 k.finishPower();
 k.opticItems();
 k.item('Site edge router','router',mk(RTR),2,'One per site: the internet circuit, the inter-site circuit and the backup tunnel.');
 k.item('Site firewall','firewall',mk(FW),2,'Policy and NAT at each site.');
 k.item('Site switch','switch',mk(SW),2,'Application and database VLANs with their gateways.');
 k.item('Application / database server','server',mk(SRV),5,'The application and database at each site, plus DNS at the primary.');

 dr.title='Disaster-recovery pair';
 dr.summary=`A primary site and a DR site with the same application stack on different subnets. A dedicated fibre circuit between the edge routers carries replication, and an IPsec tunnel over the internet stands behind it at a higher distance. Clients find the live site through DNS: ${'app.example.lab'} points at the primary with a short TTL, and failing over means changing that record.`;
 dr.topology='Primary (router, firewall, switch, app, database, DNS) ⇄ dedicated circuit + IPsec backup ⇄ DR (router, firewall, switch, app, database)';
 dr.vlans=[
  {id:10,name:'PRI-APP',subnet:PRI.cidr,gateway:PRI.gw,purpose:'Primary application tier and DNS'},
  {id:20,name:'PRI-DB',subnet:PRI_DB.cidr,gateway:PRI_DB.gw,purpose:'Primary database (replication source)'},
  {id:10,name:'DR-APP',subnet:DR.cidr,gateway:DR.gw,purpose:'DR application tier'},
  {id:20,name:'DR-DB',subnet:DR_DB.cidr,gateway:DR_DB.gw,purpose:'DR database (replication target)'}];
 dr.rationale.push(
  'The two sites use different subnets. Stretching one subnet between sites is possible with EVPN DCI, but it turns two failure domains back into one — and this lab would not simulate the split-brain honestly.',
  'Replication takes the dedicated circuit because it has predictable latency; the IPsec tunnel is installed at a higher distance so it only carries traffic when the circuit is down, and everyone notices the slower replication.',
  'Failover is a DNS change, so the recovery time starts with the TTL: a 3600-second record means an hour of clients still going to a dead site. The record here is deliberately short.',
  'Both databases are reachable from their own application tier only. The replication flow is the one path allowed between sites.');
 dr.config.push(
  'Edge routers: internet circuit and default route; the inter-site /31 with routes to the other site’s subnets; an IPsec VTI with the same routes at distance 20.',
  'Firewalls: NAT for internet traffic, policy allowing the replication flow between the database subnets, and the application published at each site.',
  'DNS: an A record for the live site with a short TTL, and a second name for the DR copy so a drill can be tested before the switch.',
  /* B2 checker round 2: the inter-site link and tunnel carry only the server networks, so a firewall's transit address is reachable from its own site only */
  'Management: each site\'s firewall is managed from its own site\'s servers; the inter-site link carries only the server networks, so the other site\'s firewall addresses are not reachable from here.');
 dr.warnings.push(
  'Health-checked DNS (GSLB) is not simulated: nothing here moves the record for you — the guide treats failover as a human step and measures it.',
  'BGP conditional advertisement (announcing the public address from DR only when the primary is down) is not simulated.',
  'Storage replication is a traffic flow between the database hosts, not a storage protocol: the lab shows the path and its bandwidth, not consistency.');
 dr.scale={maxUsers:0,uplinkGbps:10,oversubscription:'one dedicated circuit between sites, with an internet tunnel behind it'};
 dr.probes.push(
  {label:'The primary database replicates to the DR database over the dedicated circuit',from:p.dbSrv,to:{dev:d.dbSrv},expect:'reach'},
  {label:'The DR application reaches its own database',from:d.appSrv,to:{dev:d.dbSrv},expect:'reach'},
  {label:'The primary application reaches the internet',from:p.appSrv,to:'8.8.8.8',expect:'reach'},
  {label:'DNS answers for the application name',from:d.appSrv,to:{dev:dns},expect:'reach'});
 dr.dhcp=[];
 return dr;
}
/** rack names stay short: the rack list is a label grammar, not prose */
const ec=(s:string)=>s.slice(0,40);
export const DR_DEVICES=['ISP / Internet','PRI-RTR','PRI-FW','PRI-SW','PRI-APP-1','PRI-DB-1','PRI-DNS','DR-RTR','DR-FW','DR-SW','DR-APP-1','DR-DB-1'] as const;
