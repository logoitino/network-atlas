/* Live port forwarding: an internet host reaches the forwarded server through each firewall, and NAT loopback (hairpin) from inside. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,link,cli,host,newRt} from './enterprise-kit.ts';
import {cliName} from '../src/cli/common.ts';
import {ports,type Board} from '../src/board.ts';
import {compileUnifi,defaultSite,newNetwork} from '../src/cli/unifi.ts';

type Rt=ReturnType<typeof newRt>;
/** Engine gap (reported): through a stateful zone firewall the hairpinned connection's later segments are re-sent from the translated address,
    so the server's data reply misses the session and is dropped. Flip to true when the engine fixes request() for hairpin. */
const ENGINE_STATEFUL_HAIRPIN=true;
const web=(b:Board,id:string):Board=>({...b,devices:b.devices.map(d=>d.id===id?{...d,net:{...d.net,services:{...(d.net?.services??{}),http:{enabled:true},ssh:{enabled:true,version:2}}}}:d)}) as Board;
const ispUp=(b:Board,rt:Rt)=>cli(b,'isp',['configure terminal','interface Gi0/0/0','ip address 203.0.113.1 255.255.255.0','no shutdown','end'],rt).b;
const reach=(b:Board,rt:Rt,from:string,app:'http'|'ssh',ip:string)=>{rt.request(b,from,{app,target:ip,user:'admin',password:'x'});return rt.request(b,from,{app,target:ip,user:'admin',password:'x'});};
const servers=(b:Board,rt:Rt,net:string)=>{b=host(b,'s',[`ip addr add ${net}.10/24 dev eno1`,`ip route add default via ${net}.1`],rt).b;b=host(b,'pc',[`netsh interface ip set address "Ethernet" static ${net}.20 255.255.255.0 ${net}.1`],rt).b;return web(b,'s');};
const lab=(fwKind:'router'|'firewall',model:string,wan:string,lan:string)=>{let b=board([dev('router','isp','ISP-X','c8300-2n2s-4t2x'),dev(fwKind,'fw','EDGE',model),dev('server','s','WEB','r760'),dev('switch','sw','SW','c9300-48p'),dev('workstation','pc','PC','optiplex-7010t')]);
 b=link(b,'isp','Gi0/0/0','fw',wan);b=link(b,'fw',lan,'sw','Gi1/0/1');b=link(b,'s','eno1','sw','Gi1/0/2');b=link(b,'pc','Ethernet','sw','Gi1/0/3');return b;};

test('IOS static PAT: internet → 203.0.113.2:80 reaches the inside web server; hairpin only with NAT Virtual Interface (ip nat enable), like real IOS',()=>{
 const rt=newRt();let b=ispUp(lab('router','c8300-2n2s-4t2x','Gi0/0/0','Gi0/0/1'),rt);
 b=cli(b,'fw',['configure terminal','interface Gi0/0/0','ip address 203.0.113.2 255.255.255.0','ip nat outside','no shutdown','interface Gi0/0/1','ip address 10.0.0.1 255.255.255.0','ip nat inside','no shutdown','exit','ip route 0.0.0.0 0.0.0.0 203.0.113.1','access-list 1 permit 10.0.0.0 0.0.0.255','ip nat inside source list 1 interface Gi0/0/0 overload','ip nat inside source static tcp 10.0.0.10 80 interface Gi0/0/0 80','end'],rt).b;b=servers(b,rt,'10.0.0');
 const x=reach(b,rt,'isp','http','203.0.113.2');assert.ok(x.app.ok,x.app.summary);assert.match(x.app.summary,/WEB/);
 assert.equal(reach(b,rt,'isp','ssh','203.0.113.2').app.session?.device,undefined,'only TCP/80 is forwarded');
 assert.equal(reach(b,rt,'pc','http','203.0.113.2').app.ok,false,'classic inside/outside NAT does not hairpin');
 b=cli(b,'fw',['configure terminal','interface Gi0/0/0','ip nat enable','interface Gi0/0/1','ip nat enable','end'],rt).b;assert.equal(b.devices[1].net?.nat?.hairpin,true);
 const h=reach(b,rt,'pc','http','203.0.113.2');assert.ok(h.app.ok,h.app.summary);
});

test('FortiOS VIP + inbound policy: internet reaches the server; hairpin needs a LAN→LAN policy to the VIP',()=>{
 const rt=newRt();let b=lab('firewall','fortigate-100f','Cu1','Cu2');const F=b.devices[1],P=[cliName(F,'Cu1'),cliName(F,'Cu2')];b=ispUp(b,rt);
 let r=cli(b,'fw',['config system interface',`edit "${P[0]}"`,'set ip 203.0.113.2 255.255.255.0','set allowaccess ping','next',`edit "${P[1]}"`,'set ip 10.1.1.1 255.255.255.0','set allowaccess ping','next','end','config router static','edit 1','set gateway 203.0.113.1',`set device "${P[0]}"`,'next','end',
  'config firewall vip','edit "web"','set extip 203.0.113.2',`set extintf "${P[0]}"`,'set portforward enable','set mappedip "10.1.1.10"','set extport 80','set mappedport 80','next','end',
  'config firewall policy','edit 1','set name inbound-web',`set srcintf "${P[0]}"`,`set dstintf "${P[1]}"`,'set srcaddr all','set dstaddr "web"','set action accept','set service HTTP','set schedule always','next',
  'edit 2','set name lan-out',`set srcintf "${P[1]}"`,`set dstintf "${P[0]}"`,'set srcaddr all','set dstaddr all','set action accept','set service ALL','set schedule always','set nat enable','next','end'],rt);assert.deepEqual(r.errors,[]);b=servers(r.b,rt,'10.1.1');
 const x=reach(b,rt,'isp','http','203.0.113.2');assert.ok(x.app.ok,x.app.summary);
 assert.equal(reach(b,rt,'pc','http','203.0.113.2').app.ok,false,'no hairpin without a LAN→LAN policy to the VIP');
 r=cli(b,'fw',['config firewall policy','edit 3','set name hairpin',`set srcintf "${P[1]}"`,`set dstintf "${P[1]}"`,'set srcaddr all','set dstaddr "web"','set action accept','set service HTTP','set schedule always','set nat enable','next','end'],rt);b=r.b;
 assert.equal(b.devices[1].net?.nat?.hairpin,true,'LAN→LAN policy to the VIP turns NAT loopback on');
 const h=reach(b,rt,'pc','http','203.0.113.2');assert.equal(h.app.ok,ENGINE_STATEFUL_HAIRPIN,h.app.summary);
});

test('PAN-OS destination NAT + security rule to the post-NAT zone: internet reaches the server; U-turn NAT (rule from trust) gives hairpin',()=>{
 const rt=newRt();let b=lab('firewall','pa-3220','Cu1','Cu2');const Pd=b.devices[1],Q=[cliName(Pd,'Cu1'),cliName(Pd,'Cu2')];b=ispUp(b,rt);
 const base=['configure',`set network interface ethernet ${Q[0]} layer3 ip 203.0.113.2/24`,`set network interface ethernet ${Q[1]} layer3 ip 10.2.2.1/24`,`set zone untrust network layer3 ${Q[0]}`,`set zone trust network layer3 ${Q[1]}`,
  'set network virtual-router default routing-table ip static-route DEF destination 0.0.0.0/0 nexthop ip-address 203.0.113.1',
  'set rulebase nat rules web-in from untrust to untrust source any destination 203.0.113.2 service service-http destination-translation translated-address 10.2.2.10',
  `set rulebase nat rules out from trust to untrust source any destination any service any source-translation dynamic-ip-and-port interface-address interface ${Q[0]}`,
  'set rulebase security rules web from untrust to trust source any destination 203.0.113.2 application any service service-http action allow',
  'set rulebase security rules lan-out from trust to untrust source any destination any application any service any action allow'];
 let r=cli(b,'fw',[...base,'commit'],rt);assert.deepEqual(r.errors,[]);b=servers(r.b,rt,'10.2.2');
 const x=reach(b,rt,'isp','http','203.0.113.2');assert.ok(x.app.ok,x.app.summary);
 assert.equal(reach(b,rt,'pc','http','203.0.113.2').app.ok,false,'no U-turn NAT yet');
 r=cli(b,'fw',['configure','set rulebase nat rules web-uturn from trust to untrust source any destination 203.0.113.2 service service-http destination-translation translated-address 10.2.2.10','set rulebase security rules uturn from trust to trust source any destination 203.0.113.2 application any service service-http action allow','commit'],rt);assert.deepEqual(r.errors,[]);b=r.b;
 assert.equal(b.devices[1].net?.nat?.hairpin,true,'U-turn NAT rule turns NAT loopback on');
 const h=reach(b,rt,'pc','http','203.0.113.2');assert.equal(h.app.ok,ENGINE_STATEFUL_HAIRPIN,h.app.summary);
});

test('UniFi port forward: internet reaches the server on the forwarded port only; NAT loopback (default on) works from the LAN and can be turned off',()=>{
 const rt=newRt();let b=board([dev('router','isp','ISP-X','c8300-2n2s-4t2x'),dev('router','fw','UDM','udm-pro'),dev('server','s','WEB','r760'),dev('switch','sw','SW','c9300-48p'),dev('workstation','pc','PC','optiplex-7010t')]);
 b=link(b,'isp','Gi0/0/0','fw','Cu9');b=link(b,'fw','Cu1','sw','Gi1/0/1');b=link(b,'s','eno1','sw','Gi1/0/2');b=link(b,'pc','Ethernet','sw','Gi1/0/3');b=ispUp(b,rt);
 const s=defaultSite(b,b.devices[1]);s.wan.wan1={port:'Cu9',mode:'static',ip:'203.0.113.2',mask:'255.255.255.0',gw:'203.0.113.1'};s.forwards=[{id:'f1',name:'web',wan:'wan1',proto:'tcp',port:80,dst:'192.168.1.10',enabled:true}];
 let c=compileUnifi(b,'fw',s);assert.deepEqual(c.problems,[]);b=servers(c.board,rt,'192.168.1');
 const x=reach(b,rt,'isp','http','203.0.113.2');assert.ok(x.app.ok,x.app.summary);assert.equal(reach(b,rt,'isp','ssh','203.0.113.2').app.session,undefined,'only TCP/80 forwarded');
 const h=reach(b,rt,'pc','http','203.0.113.2');assert.ok(h.app.ok,h.app.summary);
 s.natLoopback=false;c=compileUnifi(b,'fw',s);b={...b,devices:b.devices.map(d=>d.id==='fw'?c.board.devices.find(x2=>x2.id==='fw')!:d)};assert.equal(reach(b,rt,'pc','http','203.0.113.2').app.ok,false,'loopback off');
 void newNetwork;void ports;
});
