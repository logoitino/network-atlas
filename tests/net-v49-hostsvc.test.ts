/* v49: host-provided DHCP / DNS (Linux Kea / isc-dhcpd / dnsmasq / bind, Windows Server roles) and host firewalls
   (ufw / firewalld / Windows Defender Firewall) — the engine side of the "Build a complete network" guide. */
import test from 'node:test';import assert from 'node:assert/strict';
import {createNetRuntime} from '../src/net/engine.ts';
import {diagnoseGoal,type Goal} from '../src/net/diagnose.ts';
import {newLab,rtr,host,ifc,setDev,type Lab} from './net-v45-kit.ts';
import {place,cable} from './scenario-net-kit.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any

/* R1: Cu1 users 10.0.10.1/24 (helper → the server), Cu2 servers 10.0.20.1/24. SRV 10.0.20.10 runs DHCP + DNS. PC1 on users (DHCP),
   PC2 on the servers LAN (DHCP, same subnet as the server: no relay). */
function lab(o:{os?:'windows'|'linux';fw?:Any;srvFw?:Any}={}):Lab{const L=newLab();rtr(L,'R1');place(L,'switch','SW1','c9300-48p' as never);place(L,'switch','SW2','c9300-48p' as never);
 host(L,'SRV','10.0.20.10','10.0.20.1');setDev(L,'srv',d=>{d.kind='server' as never;});
 place(L,'workstation','PC1','optiplex-7010t' as never);place(L,'workstation','PC2','optiplex-7010t' as never);
 cable(L,'r1','Cu1','sw1','Cu1');cable(L,'pc1','Cu1','sw1','Cu2');cable(L,'r1','Cu2','sw2','Cu1');cable(L,'srv','Cu1','sw2','Cu2');cable(L,'pc2','Cu1','sw2','Cu3');
 ifc(L,'r1','Cu1',{ip:'10.0.10.1',mask:'255.255.255.0'});ifc(L,'r1','Cu2',{ip:'10.0.20.1',mask:'255.255.255.0'});
 setDev(L,'r1',d=>{(d.net as Any).helpers={Cu1:['10.0.20.10']};});
 for(const pc of ['pc1','pc2'])setDev(L,pc,d=>{(d.net as Any)={...(d.net??{}),host:{mode:'dhcp'}};});
 setDev(L,'srv',d=>{const n=d.net as Any;n.host={...n.host,dns:'10.0.20.10',...(o.os?{os:o.os}:{})};
  n.services={dns:{enabled:true,records:[{name:'intranet.lab',type:'A',value:'10.0.20.10'},{name:'www.lab',type:'CNAME',value:'intranet.lab'}]},
   dhcp:{scopes:[{name:'USERS',network:'10.0.10.0',mask:'255.255.255.0',range:{start:'10.0.10.100',end:'10.0.10.199'},router:'10.0.10.1',dns:['10.0.20.10','1.1.1.1'],domain:'lab'},
    {name:'SERVERS',network:'10.0.20.0',mask:'255.255.255.0',range:{start:'10.0.20.50',end:'10.0.20.60'},router:'10.0.20.1',dns:['10.0.20.10']}]}};
  if(o.srvFw)n.hostFirewall=o.srvFw;});
 if(o.fw)setDev(L,'pc2',d=>{(d.net as Any).hostFirewall=o.fw;});
 return L;}
const lease=(L:Lab,id:string)=>{const r=L.rt.dhcpRenew(L.b,id);L.b=r.board;return {ok:r.result.ok,out:r.result.output.join('\n'),lease:L.b.devices.find(d=>d.id===id)!.net?.lease as Any};};

test('host DHCP server (services.dhcp.scopes): a client on the server\'s LAN and one behind a relay get leases from the scope range with router / DNS / domain options',()=>{
 const L=lab();const a=lease(L,'pc2');assert.ok(a.ok,a.out);assert.equal(a.lease.ip,'10.0.20.50');assert.equal(a.lease.gateway,'10.0.20.1');assert.equal(a.lease.dns,'10.0.20.10');assert.equal(a.lease.server,'10.0.20.10');
 const b=lease(L,'pc1');assert.ok(b.ok,b.out);assert.equal(b.lease.ip,'10.0.10.100','first address of the range');assert.equal(b.lease.gateway,'10.0.10.1');assert.deepEqual(b.lease.dnsServers,['10.0.20.10','1.1.1.1']);assert.equal(b.lease.domain,'lab');
 assert.match(b.out,/via relay 10\.0\.10\.1 \(pool USERS\)/);
 setDev(L,'srv',d=>{(d.net as Any).services.dhcp.enabled=false;});setDev(L,'pc1',d=>{delete (d.net as Any).lease;});const c=lease(L,'pc1');assert.equal(c.ok,false,'service stopped: no offer');});

test('host DNS server: the client resolves A and CNAME records over UDP 53 and reaches the name; forwarders answer the rest',()=>{
 const L=lab();lease(L,'pc1');const rt=L.rt as Any;
 const r=rt.request(L.b,'pc1',{app:'dns',target:'www.lab'});assert.ok(r.ok,r.output.join('\n'));assert.equal(r.app.details.address,'10.0.20.10');
 assert.ok(r.events.some((e:Any)=>e.device==='srv'&&/DNS response www\.lab A 10\.0\.20\.10/.test(e.summary)));
 assert.ok(L.rt.ping(L.b,'pc1','intranet.lab' as never,{count:2}).ok||rt.request(L.b,'pc1',{app:'http',target:'intranet.lab'}).ok,'the name is usable');
 const nx=rt.request(L.b,'pc1',{app:'dns',target:'nothere.lab'});assert.equal(nx.ok,false);assert.match(nx.app.summary,/NXDOMAIN/);
 // a forwarder: SRV forwards to a second DNS host
 host(L,'DNS2','10.0.20.20','10.0.20.1');setDev(L,'dns2',d=>{d.kind='server' as never;(d.net as Any).services={dns:{enabled:true,records:[{name:'ext.example',type:'A',value:'198.51.100.7'}]}};});cable(L,'dns2','Cu1','sw2','Cu4');
 setDev(L,'srv',d=>{(d.net as Any).services.dns.forwarders=['10.0.20.20'];});
 const f=rt.request(L.b,'pc1',{app:'dns',target:'ext.example'});assert.ok(f.ok,f.output.join('\n'));assert.equal(f.app.details.address,'198.51.100.7');});

test('host firewall: default-deny inbound drops ping with a named reason; a rule opens it; replies to the host\'s own traffic pass (stateful); diagnose finds it and its fix works',()=>{
 const L=lab({fw:{default:'deny',rules:[]}});lease(L,'pc1');lease(L,'pc2');const pc2ip=L.b.devices.find(d=>d.id==='pc2')!.net!.lease!.ip;
 const p=L.rt.ping(L.b,'pc1',pc2ip,{count:2});assert.equal(p.ok,false);const drop=p.events.find(e=>e.action==='drop'&&e.device==='pc2');
 assert.ok(drop,'dropped at PC2');assert.match(drop!.reason!,/denied by Windows Defender Firewall on PC2: default incoming policy deny — ICMP echo from 10\.0\.10\.\d+/);
 assert.ok(L.rt.ping(L.b,'pc2','10.0.20.10',{count:2}).ok,'PC2\'s own ping gets its replies back');
 const rt=L.rt as Any;assert.ok(rt.request(L.b,'pc2',{app:'dns',target:'intranet.lab'}).ok,'outbound DNS and its reply pass');
 const d=diagnoseGoal(L.b,undefined,{kind:'reach',from:'pc1',to:'pc2'} as Goal);const f=d.faults.find(x=>/firewall/i.test(x.title));assert.ok(f,d.faults.map(x=>x.title).join(' | '));
 assert.equal(f!.layer,'policy');assert.deepEqual(f!.fix!.intents[0],{device:'pc2',intent:'host-firewall-allow',params:{dir:'in',proto:'icmp',action:'allow',name:'Allow ping (ICMP echo)'}});
 L.b=f!.fix!.apply!(L.b);assert.ok(L.rt.ping(L.b,'pc1',pc2ip,{count:2}).ok,'the fix opens it');
 // ports and sources: allow TCP 443 from the users subnet only, deny the rest
 const M=lab({srvFw:{default:'deny',rules:[{dir:'in',proto:'udp',port:'53,67',action:'allow'},{dir:'in',proto:'tcp',port:443,src:'10.0.10.0/24',action:'allow'}]}});lease(M,'pc1');lease(M,'pc2');const mt=M.rt as Any;
 setDev(M,'srv',x=>{(x.net as Any).services.http={enabled:true,https:true};});
 assert.ok(mt.request(M.b,'pc1',{app:'https',target:'10.0.20.10'}).ok,'443 from 10.0.10.0/24 allowed');
 const h=mt.request(M.b,'pc2',{app:'https',target:'10.0.20.10'});assert.equal(h.ok,false,'443 from the servers LAN denied');assert.match(h.output.join('\n'),/denied by host firewall \(ufw\/firewalld\) on SRV: default incoming policy deny — TCP 443 from 10\.0\.20\.\d+/);
 assert.ok(mt.request(M.b,'pc1',{app:'dns',target:'intranet.lab'}).ok,'DNS allowed by rule');});

test('host firewall blocks a DHCP server unless UDP 67 is open (reported on the DISCOVER)',()=>{
 const L=lab({srvFw:{default:'deny',rules:[]}});const a=lease(L,'pc2');assert.equal(a.ok,false);assert.match(a.out,/drops DHCP \(UDP 67\)/);
 setDev(L,'srv',d=>{(d.net as Any).hostFirewall.rules=[{dir:'in',proto:'udp',port:67,action:'allow'}];});assert.ok(lease(L,'pc2').ok);});

test('Windows Server (server with net.host.os = windows) runs the DHCP and DNS roles the same way; no sshd by default',()=>{
 const L=lab({os:'windows'});const a=lease(L,'pc1');assert.ok(a.ok,a.out);assert.equal(a.lease.ip,'10.0.10.100');const rt=L.rt as Any;
 assert.ok(rt.request(L.b,'pc1',{app:'dns',target:'intranet.lab'}).ok);assert.equal(rt.request(L.b,'pc1',{app:'ssh',target:'10.0.20.10',user:'a',password:'b'}).ok,false,'Windows Server: no SSH server unless installed');});

test('diagnose: a DHCP client fails because the host DHCP server\'s firewall drops UDP 67 — policy fault on the server, and the fix gets the lease',()=>{
 const L=lab({srvFw:{default:'deny',rules:[]}});const d=diagnoseGoal(L.b,undefined,{kind:'getDhcp',host:'pc2'} as Goal);assert.equal(d.ok,false);
 const f=d.faults.find(x=>/blocks DHCP requests \(UDP 67\)/.test(x.title));assert.ok(f,d.faults.map(x=>x.title).join(' | '));assert.equal(f!.fix!.intents[0].intent,'host-firewall-allow');
 L.b=f!.fix!.apply!(L.b);assert.ok(diagnoseGoal(L.b,undefined,{kind:'getDhcp',host:'pc2'} as Goal).ok);});
