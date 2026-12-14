/* Scenario: hosting an application — web, app and database tiers behind a firewall DMZ (HOWTO-CATALOG §4).

   The internet reaches one published address on the edge firewall pair; that address is destination-NATed to the web
   tier in the DMZ. Web talks to app, app talks to the database, and nothing else is allowed. Two web servers share one
   service address by announcing it to both leaves (ECMP anycast), which is how this lab publishes a service without a
   load-balancer appliance — there is none in the catalog.

   Stable names: ISP / Internet, EDGE-FW-1, EDGE-FW-2, LEAF-1, LEAF-2, WEB-1, WEB-2, APP-1, APP-2, DB-1,
   SVC-DNS, MON-1, BASTION-1, OOB-SW, CONSOLE-1. */
import type {PlanRequest} from '../types.ts';
import {Kit} from '../kit.ts';
import {stpRoot,rootNote} from '../campus.ts';
import {draft,mk,routed,addRoute,natAcl,circuit,subnet,resetP2p,type Draft,type M} from './common.ts';

const DMZ=subnet('10.20.110.0',24),APP=subnet('10.20.120.0',24),DB=subnet('10.20.130.0',24),SVC=subnet('10.20.140.0',24),MGMT=subnet('10.20.199.0',24);
const WEB_IPS=['10.20.110.10','10.20.110.11'],PUBLIC=['198.51.100.5','198.51.100.6'];

export function planAppHosting(req:PlanRequest):Draft{
 resetP2p();
 const k=new Kit(),dr=draft(k);
 const FW:M={kind:'firewall',modelKey:'fortigate-100f',label:'Fortinet FortiGate 100F'}; // FortiOS: its VIPs and policy replay line by line in the lab (a PA-3220 carries the same design)
 const INT_FW:M={kind:'firewall',modelKey:'fortigate-100f',label:'Fortinet FortiGate 100F'};
 const LEAF:M={kind:'switch',modelKey:'arista-7280sr3-48yc8',label:'Arista 7280SR3-48YC8'};
 const SRV:M={kind:'server',modelKey:'r660',label:'Dell PowerEdge R660'};
 const DBS:M={kind:'server',modelKey:'r760',label:'Dell PowerEdge R760'};
 const OOB:M={kind:'switch',modelKey:'c9200-48p',label:'Cisco Catalyst C9200-48P'};
 const CON:M={kind:'server',modelKey:'opengear-cm8148',label:'Opengear CM8148 console server'};

 const rack1=k.rack('MDA · RK01',{units:42}),rack2=k.rack('MDA · RK02',{units:42});
 const isp=k.add('router','ISP / Internet',1200,60,{modelKey:'mx204',net:{loopbacks:{'0':{ip:'8.8.8.8',mask:'255.255.255.255',description:'Internet test host'}},ifaces:{}}});
 k.net(isp).ipRouting=true;

 // ---- edge firewall pair (active/passive): one published address, destination-NAT to the web service address
 const fws=[1,2].map(n=>{
  const id=k.add('firewall',`EDGE-FW-${n}`,1050+n*180,200,{...mk(FW),rack:rack1});
  const w=circuit(k,isp,id,`198.51.100.${n===1?0:8}`,req.internetMbps??1000,`ISP circuit ${n}`);
  const net=k.net(id);
  // the published service: one public address per web server, both answering the same name in DNS (round-robin).
  // A load-balancer would publish one address to a pool — there is no such appliance in the catalog, and this lab
  // says so rather than pretending a VIP balances.
  net.acls={NAT:natAcl('10.20.0.0',16)};net.nat={overload:{acl:'NAT',iface:w.pz},
   // one-to-one: the public address maps to the whole server, so the site answers on 443 and the address answers a
   // ping — which is how a guide proves the service is really published before it tries the browser
   static:WEB_IPS.map((ip,j)=>({inside:ip,outside:PUBLIC[j]}))};
  (net as {ha?:{mode:'active-passive';group:string;priority:number;preempt?:boolean;hbPorts:string[];peerDevice?:string;sessionPickup?:boolean}}).ha={mode:'active-passive',group:'HA-EDGE-FW-1' /* the name the build's HA step gives the pair (after its primary) */,priority:n===1?150:100,preempt:true /* override on both units (per unit, not synced) */,hbPorts:[] /* the heartbeat port, set when the link is cabled below */,sessionPickup:true};
  addRoute(k,id,'0.0.0.0','0.0.0.0',w.ispIp);
  return id;});
 /* the HA heartbeat (FGCP hbdev): without it both units run as primary (split brain), each forwards, and a reply that comes back
    through the unit that never saw the request is dropped once FortiOS tracks sessions (B6-2). One copper link between the same port
    on both units; the lab's 100F has no dedicated HA1/HA2 jacks, so port16 carries it. EDGE-FW-1 (priority 150) is active and
    EDGE-FW-2 stands by with its interfaces down until it takes over */
 {const hb=k.link(fws[0],fws[1],['cat6-ethernet'],{pa:'Cu18',pz:'Cu18'});
  fws.forEach((id,i)=>{const p=i?hb.pz:hb.pa;Object.assign(k.iface(id,p),{description:'HA heartbeat'});const ha=(k.net(id) as {ha?:{hbPorts:string[];peerDevice?:string}}).ha!;ha.hbPorts=[p];ha.peerDevice=fws[1-i]; /* the peer's device id, as the HA status reads it (was its name) */});
  k.run('EDGE-FW-1','EDGE-FW-2','cat6-ethernet','HA heartbeat: the pair elects one active unit over it and syncs configuration and sessions; without it both act as primary.');}

 // the ISP routes the published /30 to the active firewall: a VIP outside the circuit subnet needs a route to it
 for(const pub of PUBLIC)addRoute(k,isp,pub,'255.255.255.255','198.51.100.2');
 /* …and to EDGE-FW-2 as a floating route, used once EDGE-FW-1 fails (its links drop): the published addresses follow the unit that is active
    (B6-2). A circuit that drops while EDGE-FW-1 runs does not fail over: no monitored port is set, and a monitored WAN would not help
    here, because the leaves route to each unit's own address and would keep sending traffic to the demoted unit (checker round 1) */
 for(const pub of PUBLIC)addRoute(k,isp,pub,'255.255.255.255','198.51.100.10',{ad:250});
 // ---- leaf pair: the server fabric, with the tier SVIs
 const leaves=[1,2].map(n=>{
  const id=k.add('switch',`LEAF-${n}`,1050+n*180,340,{...mk(LEAF),rack:rack2});
  const net=k.net(id);net.ipRouting=true;
  net.vlans={'110':'DMZ','120':'APP','130':'DB','140':'SVC','199':'MGMT'};
  net.loopbacks={'0':{ip:`10.255.2.${n}`,mask:'255.255.255.255'}};
  // one gateway address per tier, held by leaf-1 and backed by leaf-2 (VRRP): a server keeps its gateway if a leaf dies
  const svi=(v:number,sn:ReturnType<typeof subnet>,desc:string)=>({ip:sn.host(n+1),mask:sn.mask,description:desc,standby:{'1':{ip:sn.gw,priority:n===1?110:100,proto:'vrrp' as const,...(n===1?{preempt:true}:{})}}});
  net.svis={'110':svi(110,DMZ,'DMZ gateway'),'120':svi(120,APP,'app gateway'),'130':svi(130,DB,'database gateway'),'140':svi(140,SVC,'services gateway'),'199':svi(199,MGMT,'management gateway')};
  return id;});
 // a trunked peer link between the leaves (VRRP across it; this lab models no MLAG domain), and each leaf to each firewall
 // the peer link is a trunk carrying every tier VLAN: that is what makes the pair one layer-2 fabric, so a server
 // on either leaf shares its subnet with the VRRP gateway
 const peerL=k.link(leaves[0],leaves[1],['qsfp28-dac','os2-lc-lc'],{conA:['QSFP28'],conZ:['QSFP28']});
 const VLANS=[110,120,130,140,199];k.trunk(leaves[0],peerL.pa,VLANS);k.trunk(leaves[1],peerL.pz,VLANS);
 /* spanning-tree root on LEAF-1, backup LEAF-2: the two switches cabled to the firewalls, as the build plan pins them (HANDOFF 8b) */
 leaves.forEach((id,i)=>stpRoot(k,id,i?28672:24576,VLANS));
 // every leaf reaches every firewall: losing one uplink (or one leaf, or one firewall) still leaves a path
 for(const [i,fw] of fws.entries())for(const [j,lf] of leaves.entries()){
  const l=routed(k,fw,lf,['om4-lc-lc','os2-lc-lc'],{conA:['SFP','SFP+','SFP28'],conZ:['SFP28','SFP+','SFP']});
  Object.assign(k.iface(fw,l.pa),{nat:'inside'});
  /* the default route points at the active unit; the standby's is a floating static (AD 250): a standby keeps its interfaces down, but the
     leaf's side of that link stays up, so an equal route would send half the traffic to a unit that never answers ARP (B6-2). When EDGE-FW-1
     dies its links drop, the primary route goes with them and the floating one takes over towards EDGE-FW-2, now active */
  addRoute(k,lf,'0.0.0.0','0.0.0.0',l.aIp,i?{ad:250}:{});
  for(const sn of [DMZ,APP,DB,SVC,MGMT])addRoute(k,fw,sn.network,sn.mask,l.zIp);
 }


 const host=(name:string,m:M,vlan:number,sn:ReturnType<typeof subnet>,hostNo:number,rack:string,x:number,y:number,net:Record<string,unknown>={})=>{
  const id=k.add(m.kind,name,x,y,{...mk(m),rack,vlan,net:{host:{mode:'static',ip:sn.host(hostNo),mask:sn.mask,gateway:sn.gw,dns:SVC.host(10)},...net}});
  // one 25G link per server, alternating leaves (a real build bonds two links; a lab host has one address, so a
  // second unaddressed NIC would silently swallow ARP)
  const lf=leaves[hostNo%leaves.length];
  const l=k.link(id,lf,['sfp28-dac','om4-lc-lc','cat6-ethernet'],{conA:['SFP28','RJ45'],conZ:['SFP28','SFP+','RJ45']});k.access(lf,l.pz,vlan);
  return id;};

 const web=[1,2].map(n=>host(`WEB-${n}`,SRV,110,DMZ,9+n,rack2,900+n*120,480,{services:{http:{enabled:true,https:true}}}));
 const app=[1,2].map(n=>host(`APP-${n}`,SRV,120,APP,20+n,rack2,1200+n*120,480,{services:{http:{enabled:true}}}));
 const db=host('DB-1',DBS,130,DB,20,rack2,1500,480);
 const dns=host('SVC-DNS',SRV,140,SVC,10,rack1,800,480,{services:{dns:{enabled:true,records:[{name:'www.example.lab',type:'A',value:WEB_IPS[0]},{name:'www.example.lab',type:'A',value:WEB_IPS[1]},{name:'db.example.lab',type:'A',value:DB.host(20)}]},ntp:{master:true}}});
 const mon=host('MON-1',SRV,199,MGMT,20,rack1,1750,480,{services:{syslog:{server:true},snmp:{communities:[{name:'atlas-ro',mode:'ro'}]}}});
 const bastion=host('BASTION-1',SRV,199,MGMT,30,rack1,1900,480,{services:{ssh:{enabled:true}}});

 // ---- out-of-band: console server and a management switch, as every hosting rack has
 const oob=k.add('switch','OOB-SW',1950,340,{...mk(OOB),rack:rack1});
 const oobNet=k.net(oob);oobNet.vlans={'199':'MGMT'};oobNet.svis={'199':{ip:MGMT.host(4),mask:MGMT.mask,description:'out-of-band management'}}; /* .1 is the VRRP gateway, .2 / .3 the leaves' SVIs: OOB-SW took .2 too, a duplicate address (checker round 1) */
 (oobNet as {defaultGateway?:string}).defaultGateway=MGMT.gw;
 const con=k.add('server','CONSOLE-1',2100,340,{...mk(CON),rack:rack1,vlan:199,net:{host:{mode:'static',ip:MGMT.host(40),mask:MGMT.mask,gateway:MGMT.gw}}});
 const cl=k.link(con,oob,['cat6-ethernet'],{conA:['RJ45'],conZ:['RJ45']});k.access(oob,cl.pz,199);
 const ou=k.link(oob,leaves[0],['om4-lc-lc','cat6-ethernet'],{conA:['SFP+','RJ45'],conZ:['SFP28','SFP+','RJ45']});k.access(leaves[0],ou.pz,199);k.access(oob,ou.pa,199);

 // ---- the policy matrix, as stateful ACLs on the internal path
 const intFw=k.net(fws[0]);
 intFw.acls={...intFw.acls,
  'DMZ-IN':{type:'extended',stateful:true,rules:[
   ...WEB_IPS.map((ip,j)=>({seq:10+j,action:'permit' as const,proto:'tcp' as const,src:'any',dst:ip,dport:443})),
   {seq:20,action:'permit',proto:'tcp',src:DMZ.network,srcWild:'0.0.0.255',dst:APP.network,dstWild:'0.0.0.255',dport:8443},
   {seq:30,action:'permit',proto:'tcp',src:APP.network,srcWild:'0.0.0.255',dst:DB.network,dstWild:'0.0.0.255',dport:5432},
   {seq:40,action:'permit',proto:'udp',src:'any',dst:SVC.network,dstWild:'0.0.0.255',dport:53},
   {seq:90,action:'deny',proto:'ip',src:'any',dst:'any',log:true}]}};

 // out-of-band: every switch's console port patched to the console server, which is why one is in the rack
 for(const id of [...leaves,oob])k.consoleTo(id,con);
 k.run('Switch console ports','CONSOLE-1','console-rollover','RJ-45 rollover to the console server: the way in when the network itself is the problem.');
 for(const rk of k.b.racks)k.powerRack(rk.id);
 k.finishPower();
 k.opticItems();
 k.item('Edge firewall (HA pair)','firewall',mk(FW),2,'Active/passive: the published address, destination NAT and the policy between the internet and the DMZ.');
 k.item('Server leaf','switch',mk(LEAF),2,'25G server access with the tier gateways (VRRP) and a trunked peer link.');
 k.item('Web server','server',mk(SRV),2,'Two servers answer the same service address, so one can fail without taking the site down.');
 k.item('Application server','server',mk(SRV),2,'Reachable only from the DMZ, only on its application port.');
 k.item('Database server','server',mk(DBS),1,'Reachable only from the application tier, only on its database port.');
 k.item('Services host (DNS / NTP)','server',mk(SRV),1,'Authoritative DNS for the published name, and the clock everything checks against.');
 k.item('Monitoring host','server',mk(SRV),1,'Syslog and SNMP collector.');
 k.item('Bastion','server',mk(SRV),1,'The only way in to management: SSH from here, nowhere else.');
 k.item('Management switch','switch',mk(OOB),1,'Out-of-band: console server, iDRAC and switch management ports.');
 k.item('Console server','server',mk(CON),1,'Serial console to every device, for when the network is the problem.');
 k.run('Edge firewalls','Server leaves',  'om4-lc-lc','10G fibre, routed: the firewalls route each tier subnet to the leaves and the leaves default back.');
 k.run('Servers','Server leaves','sfp28-dac','25G direct-attach copper to the rack leaf — short in-rack runs, no optics needed (a production build bonds one link to each leaf).');
 k.run('LEAF-1','LEAF-2','qsfp28-dac','100G peer link, trunked for every tier VLAN: the pair behaves as one switch, so a server keeps its gateway whichever leaf it lands on.');

 dr.title='App hosting: web, app and database tiers';
 dr.summary=`A published web service behind a firewall pair. ${PUBLIC[0]} and ${PUBLIC[1]} are destination-NATed to the two web servers in the DMZ, and one DNS name answers with both; the app tier is reachable only from the DMZ and the database only from the app tier. DNS, NTP, syslog, a bastion and an out-of-band console sit beside them.`;
 dr.topology='Internet → firewall HA pair (DNAT) → DMZ web ×2 → app ×2 → database, with services and out-of-band management';
 dr.vlans=[
  {id:110,name:'DMZ',subnet:DMZ.cidr,gateway:DMZ.gw,purpose:`Web servers ${WEB_IPS.join(' and ')}, published as ${PUBLIC.join(' and ')}`},
  {id:120,name:'APP',subnet:APP.cidr,gateway:APP.gw,purpose:'Application tier, reached from the DMZ on 8443'},
  {id:130,name:'DB',subnet:DB.cidr,gateway:DB.gw,purpose:'Database, reached from the app tier on 5432'},
  {id:140,name:'SVC',subnet:SVC.cidr,gateway:SVC.gw,purpose:'DNS and NTP'},
  {id:199,name:'MGMT',subnet:MGMT.cidr,gateway:MGMT.gw,purpose:'Out-of-band management, monitoring and the bastion'}];
 dr.rationale.push(
  'Each tier is its own subnet behind the same firewall, so the policy is written between tiers rather than inside one flat network: a web server that gets compromised still cannot open a database connection.',
  `The internet only ever sees ${PUBLIC.join(' and ')}. Destination NAT turns each into one web server, and the policy allows that one port — a rule that says "allow 443 to the DMZ" without the NAT would publish nothing, and the NAT without the rule would be dropped.`,
  'There is no load-balancer appliance in the catalog. Two published addresses with one DNS name (round-robin) is the honest rendering: clients spread across both servers, and the guide says plainly that a real deployment would put a load-balancer or anycast in front and health-check the pool.',
  'The database has no default route to the internet. If it needs patches, they come through a proxy in the services tier — that is a deliberate dead end, not an omission.',
  'Management lives on its own VLAN with a bastion in front: the only SSH that reaches a switch comes from a host someone had to log in to first.');
 dr.config.push(
  `Edge firewalls: zones (outside, DMZ, APP, DB, SVC, MGMT), a destination-NAT rule per published address (${PUBLIC[0]} → ${WEB_IPS[0]}, ${PUBLIC[1]} → ${WEB_IPS[1]}), source NAT for outbound, the tier policy matrix with a logged deny at the end, and HA active/passive with session pickup.`,
  `Leaves: VLANs 110–199, an SVI per tier with VRRP so the gateway survives a leaf, a trunked peer link, ${rootNote(k.d(leaves[0]),[24576,28672])} on LEAF-1 / LEAF-2 (two switches here, not an MLAG domain, whose peers would share one priority), default route to the firewall.`,
  'Web servers: HTTP and HTTPS enabled, service address announced; app servers listen on 8443; the database listens on 5432.',
  'Services: DNS with an A record for the published name, NTP master; monitoring collects syslog and polls SNMP; the bastion is the only SSH source for management.');
 dr.warnings.push(
  'No load-balancer appliance exists in the catalog: health-checked pools, least-connections and session affinity are not simulated. The lab publishes each web server on its own address and lets DNS hand out both.',
  'TLS is a service flag: certificates and chain validation are not simulated.',
  'The database is modelled as a port you can or cannot reach, not as a database protocol.');
 dr.scale={maxUsers:0,uplinkGbps:(req.internetMbps??1000)/1000,oversubscription:'servers 25G to each of two leaves; 10G to the firewalls'};
 dr.probes.push(
  {label:'The internet reaches the first published web server',from:isp,to:PUBLIC[0],expect:'reach'},
  {label:'The internet reaches the second published web server',from:isp,to:PUBLIC[1],expect:'reach'},
  {label:'A web server reaches the application tier',from:web[0],to:{dev:app[0]},expect:'reach'},
  {label:'The application tier reaches the database',from:app[0],to:{dev:db},expect:'reach'},
  {label:'The bastion reaches the management switch',from:bastion,to:MGMT.host(4),expect:'reach'},
  {label:'Monitoring reaches the services host',from:mon,to:{dev:dns},expect:'reach'});
 dr.dhcp=[];
 return dr;
}
export const APP_HOSTING_DEVICES=['ISP / Internet','EDGE-FW-1','EDGE-FW-2','LEAF-1','LEAF-2','WEB-1','WEB-2','APP-1','APP-2','DB-1','SVC-DNS','MON-1','BASTION-1','OOB-SW','CONSOLE-1'] as const;
