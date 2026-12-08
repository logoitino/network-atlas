/* v38: FortiOS SD-WAN (config system sdwan → net.sdwan; diagnose sys sdwan health-check/service/member, get system sdwan from
   rt.sdwanStatus) and IOS-XE PBR (route-map + ip policy route-map → net.routeMaps / iface.policyRouteMap). */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,link,cli,show,newRt} from './enterprise-kit.ts';
import {ports,type Board} from '../src/board.ts';
import {cliName} from '../src/cli/common.ts';

function lab(){const rt=newRt();let b=board([dev('firewall','f','FGT','fortigate-100f'),dev('router','r1','ISP1','c8300-2n2s-4t2x'),dev('router','r2','ISP2','c8300-2n2s-4t2x')]);
 const P=ports(b.devices[0]).map(p=>cliName(b.devices[0],p));b=link(b,'f',P[0],'r1','Gi0/0/0');b=link(b,'f',P[1],'r2','Gi0/0/0');b=link(b,'r1','Gi0/0/1','r2','Gi0/0/1');
 b=cli(b,'r1',['enable','configure terminal','interface Gi0/0/0','ip address 10.1.1.1 255.255.255.252','no shutdown','interface Gi0/0/1','ip address 10.3.3.1 255.255.255.252','no shutdown','exit','ip route 10.2.2.0 255.255.255.252 10.3.3.2','end'],rt).b;
 b=cli(b,'r2',['enable','configure terminal','interface Gi0/0/0','ip address 10.2.2.1 255.255.255.252','no shutdown','interface Gi0/0/1','ip address 10.3.3.2 255.255.255.252','no shutdown','end'],rt).b;
 const r=cli(b,'f',['config system interface',`edit "${P[0]}"`,'set ip 10.1.1.2 255.255.255.252','set allowaccess ping','next',`edit "${P[1]}"`,'set ip 10.2.2.2 255.255.255.252','set allowaccess ping','next','end',
  'config system sdwan','set status enable','config members','edit 1',`set interface "${P[0]}"`,'set gateway 10.1.1.1','next','edit 2',`set interface "${P[1]}"`,'set gateway 10.2.2.1','set cost 10','next','end',
  'config health-check','edit "HQ"','set server "10.3.3.1"','set protocol ping','set members 1 2','config sla','edit 1','set latency-threshold 100','set jitter-threshold 30','set packetloss-threshold 2','next','end','next','end',
  'config service','edit 1','set name "voice"','set mode sla','set dst "all"','set protocol 17','set start-port 5060','set end-port 5061','set tos 0xb8','set tos-mask 0xfc','config sla','edit "HQ"','set id 1','next','end','set priority-members 1 2','next','end','end',
  'config router static','edit 1','set sdwan-zone "virtual-wan-link"','next','end'],rt);
 assert.deepEqual(r.errors,[]);return {b:r.b,rt,P};}

test('FortiOS config system sdwan compiles to net.sdwan; health-check / service / member shows read the engine; SLA miss moves the rule',()=>{
 const {b,rt}=lab();const sw=(b.devices[0].net as {sdwan?:Record<string,unknown>}).sdwan as {enabled:boolean;members:unknown[];healthChecks:{sla:unknown[]}[];rules:{mode:string;dscp:number[];proto:string;dport:number[][];slaIds:number[];healthCheck:string}[]};
 assert.equal(sw.enabled,true);assert.equal(sw.members.length,2);assert.deepEqual(sw.healthChecks[0].sla,[{id:1,latencyMs:100,jitterMs:30,lossPct:2}]);
 assert.deepEqual([sw.rules[0].mode,sw.rules[0].dscp,sw.rules[0].proto,sw.rules[0].dport,sw.rules[0].slaIds,sw.rules[0].healthCheck],['sla',[46],'udp',[[5060,5061]],[1],'HQ']);
 assert.equal((b.devices[0].net!.routes??[]).filter(r=>r.mask==='0.0.0.0').length,2,'sdwan-zone default route → one per member');
 assert.match(show(b,'f','diagnose sys sdwan health-check',rt),/Health Check\(HQ\):\nSeq\(1 wan1\): state\(alive\), packet-loss\(0\.000%\) latency\([\d.]+\), jitter\([\d.]+\), mos\([\d.]+\), sla_map=0x1\nSeq\(2 wan2\): state\(alive\)/);
 assert.match(show(b,'f','diagnose sys sdwan service',rt),/Service\(1\)[\s\S]*TOS\(0xb8\/0xfc\), Protocol\(17: 5060->5061\), Mode\(sla\)[\s\S]*Seq_num\(1 wan1\), alive, sla\(0x1\)[^\n]*, selected\n/);
 assert.match(show(b,'f','show system sdwan',rt),/config system sdwan\n    set status enable\n    config members[\s\S]*config health-check\n        edit "HQ"[\s\S]*config sla\n                edit 1\n                    set latency-threshold 100/);
 assert.match(show(b,'f','get system sdwan',rt),/status\s+: enable[\s\S]*seq-num: 2\s+interface: wan2/);
 // wan1 degrades past the latency SLA → voice moves to wan2
 const imp:Board={...b,devices:b.devices.map(d=>d.id==='f'?{...d,net:{...d.net,ifaces:{...d.net!.ifaces,Cu1:{...d.net!.ifaces!.Cu1,impair:{latencyMs:250}}}}}:d)};const rt2=newRt();
 assert.match(show(imp,'f','diagnose sys sdwan health-check',rt2),/Seq\(1 wan1\): state\(alive\)[^\n]*sla_map=0x0/);
 assert.match(show(imp,'f','diagnose sys sdwan service',rt2),/Seq_num\(1 wan1\), alive, sla\(0x0\)[^\n]*selected\(no\)\n[^\n]*Seq_num\(2 wan2\)[^\n]*, selected\n/);
});

test('FortiOS sdwan validation: unknown member / health-check / mode refused like FortiOS',()=>{
 const {b,rt}=lab();const o=cli(b,'f',['config system sdwan','config service','edit 2','set mode fastest','set priority-members 7','set health-check "NOPE"','end','end'],rt).out;
 assert.match(o,/value parse error before 'fastest'/);assert.match(o,/entry not found in datasource\nvalue parse error before '7'/);assert.match(o,/value parse error before 'NOPE'/);
});

test('IOS-XE PBR: route-map with verify-availability + track, ip policy route-map, show route-map / show ip policy / running-config',()=>{
 const {b,rt}=lab();const r=cli(b,'r1',['enable','configure terminal','access-list 101 permit ip any host 10.2.2.2','track 1 interface GigabitEthernet0/0/1 line-protocol','route-map PBR permit 10','match ip address 101','set ip next-hop verify-availability 10.3.3.2 1 track 1','set ip next-hop 10.1.1.2','exit','interface Gi0/0/0','ip policy route-map PBR','end'],rt);
 assert.deepEqual(r.errors,[]);const n=r.b.devices[1].net as {routeMaps?:Record<string,{seq:number;action:string;matchAcl?:string[];setNextHop?:{ip:string;track?:number}[]}[]>;ifaces?:Record<string,{policyRouteMap?:string}>};
 assert.deepEqual(n.routeMaps!.PBR.map(e=>[e.seq,e.action,e.matchAcl,e.setNextHop!.map(x=>[x.ip,x.track])]),[[10,'permit',['101'],[['10.3.3.2',1],['10.1.1.2',undefined]]]]);assert.equal(n.ifaces!.Cu1.policyRouteMap,'PBR');
 assert.match(show(r.b,'r1','show route-map',rt),/route-map PBR, permit, sequence 10\n  Match clauses:\n    ip address \(access-lists\): 101 \n  Set clauses:\n    ip next-hop verify-availability 10\.3\.3\.2 1 track 1  \[up\]\n    ip next-hop 10\.1\.1\.2/);
 assert.match(show(r.b,'r1','show ip policy',rt),/Interface\s+Route map\nGi0\/0\/0\s+PBR/);
 const run=show(r.b,'r1','show running-config',rt);assert.match(run,/route-map PBR permit 10\n match ip address 101\n set ip next-hop verify-availability 10\.3\.3\.2 1 track 1\n set ip next-hop 10\.1\.1\.2\n!/);assert.match(run,/interface GigabitEthernet0\/0\/0\n[^!]* ip policy route-map PBR/);
 assert.match(cli(r.b,'r1',['debug ip policy'],rt).out,/Policy routing debugging is on/);
});

test('FortiOS server load balancing: config firewall vip (server-load-balance + realservers) and ldb-monitor → net.nat.loadBalancers; realserver list from rt.lbStatus',async()=>{
 const {host}=await import('./enterprise-kit.ts');const rt=newRt();let b=board([dev('firewall','f','FGT','fortigate-100f'),dev('switch','sw','SW','c9300-48p'),dev('server','s1','WEB1','r760'),dev('server','s2','WEB2','r760')]);
 const P=ports(b.devices[0]).map(p=>cliName(b.devices[0],p));b=link(b,'f',P[2],'sw','Gi1/0/1');b=link(b,'s1','eno1','sw','Gi1/0/2');b=link(b,'s2','eno1','sw','Gi1/0/3');
 b=host(b,'s1',['ip addr add 10.1.1.11/24 dev eno1','ip route add default via 10.1.1.1'],rt).b;b=host(b,'s2',['ip addr add 10.1.1.12/24 dev eno1','ip route add default via 10.1.1.1'],rt).b;
 const r=cli(b,'f',['config system interface',`edit "${P[0]}"`,'set ip 203.0.113.1 255.255.255.0','next',`edit "${P[2]}"`,'set ip 10.1.1.1 255.255.255.0','set allowaccess ping','next','end',
  'config firewall ldb-monitor','edit "HC"','set type http','set port 80','set http-get "/"','next','end',
  'config firewall vip','edit "WEB"','set type server-load-balance','set extip 203.0.113.100',`set extintf "${P[0]}"`,'set server-type http','set extport 80','set ldb-method round-robin','set monitor "HC"','config realservers','edit 1','set ip 10.1.1.11','set port 80','next','edit 2','set ip 10.1.1.12','set port 80','set status standby','next','end','next','end'],rt);
 assert.deepEqual(r.errors,[]);const lb=(r.b.devices[0].net as {nat?:{loadBalancers?:unknown[]}}).nat!.loadBalancers!;
 assert.deepEqual(lb,[{name:'WEB',vip:'203.0.113.100',extIface:'Cu1',proto:'tcp',port:80,method:'round-robin',servers:[{ip:'10.1.1.11',port:80},{ip:'10.1.1.12',port:80,status:'standby'}],monitor:{name:'HC',type:'http',port:80,path:'/'}}]);
 const rl=show(r.b,'f','diagnose firewall vip realserver list',rt);assert.match(rl,/name=WEB\/1 class=4 type=1 203\.0\.113\.100:\(80-80\), protocol=6/);assert.match(rl,/ip=10\.1\.1\.11-10\.1\.1\.11\/80[\s\S]*ip=10\.1\.1\.12-10\.1\.1\.12\/80/);
 assert.match(show(r.b,'f','get firewall vip',rt),/name: WEB\s+type: server-load-balance\s+extip: 203\.0\.113\.100\s+extintf: wan1[\s\S]*ldb-method: round-robin\s+monitor: "HC"/);
 assert.match(show(r.b,'f','show firewall vip',rt),/set type server-load-balance[\s\S]*set extintf "wan1"[\s\S]*set monitor "HC"\n        config realservers\n            edit 1\n                set ip 10\.1\.1\.11/);
 const bad=cli(r.b,'f',['config firewall vip','edit "X"','set ldb-method fastest','set monitor "NOPE"','config realservers','edit 1','set status maybe','end','end'],rt).out;
 assert.match(bad,/value parse error before 'fastest'/);assert.match(bad,/entry not found in datasource\nvalue parse error before 'NOPE'/);assert.match(bad,/value parse error before 'maybe'/);
});
