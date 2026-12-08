/* SD-WAN path steering (v38): FortiOS-style members / performance SLAs / service rules and IOS policy routing with IP SLA
   track, deciding the egress of forwarded traffic in both the packet engine and the traffic model. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {simulateTraffic,type Flow} from '../src/net/traffic.ts';
import type {NetConfig,Sdwan} from '../src/net/types.ts';

const M='255.255.255.0',P='255.255.255.252';
const R=(id:string,name:string,n:number,net:Partial<NetConfig>,model='c8300-2n2s-4t2x',kind:'router'|'firewall'='router'):Device=>({...make(kind,n),id,name,modelKey:model,net} as Device);
const host=(id:string,kind:'workstation'|'server',n:number,ip:string,gw:string):Device=>({...make(kind,n),id,name:id.toUpperCase(),net:{host:{mode:'static',ip,mask:M,gateway:gw}}} as Device);
const cab=(id:string,a:string,ap:string,z:string,zp:string)=>({id,a:{device:a,port:ap},b:{device:z,port:zp},media:'copper',type:'cat6-ethernet'} as never);
const SDWAN:Sdwan={enabled:true,vendor:'fortios',
 members:[{id:1,iface:'Cu2',gateway:'203.0.113.1',cost:0},{id:2,iface:'Cu3',gateway:'198.51.100.1',cost:10}],
 healthChecks:[{name:'HQ',server:['10.0.0.10'],protocol:'ping',members:[1,2],sla:[{id:1,latencyMs:100,jitterMs:30,lossPct:2}]}],
 rules:[{id:1,name:'VOICE',app:['voice'],mode:'sla',members:[1,2],healthCheck:'HQ',slaIds:[1]},
  {id:2,name:'PING',proto:'icmp',mode:'sla',members:[1,2],healthCheck:'HQ'},
  {id:3,name:'BULK',dst:['10.0.0.0/16'],mode:'load-balance',members:[1,2],healthCheck:'HQ'}]};
/** branch FortiGate with two ISPs to an HQ router; HQ returns via ISP-A, ISP-B as the floating backup */
function lab(sd:Sdwan|null=SDWAN,ispA:Partial<NetConfig['ifaces']>={}):Board{const b=blank();
 b.devices.push(R('fgt','BR-FGT',0,{ifaces:{Cu1:{ip:'10.11.1.1',mask:M},Cu2:{ip:'203.0.113.2',mask:P},Cu3:{ip:'198.51.100.2',mask:P}},routes:[{prefix:'10.0.0.0',mask:'255.255.0.0',nextHop:'203.0.113.1'},{prefix:'10.0.0.0',mask:'255.255.0.0',nextHop:'198.51.100.1',ad:10}],...(sd?{sdwan:sd}:{})},'fortigate-100f','firewall'),
  R('ia','ISP-A',1,{ifaces:{Cu1:{ip:'203.0.113.1',mask:P,...(ispA as Record<string,unknown>).Cu1 as object},Cu2:{ip:'192.0.2.1',mask:P}},routes:[{prefix:'10.0.0.0',mask:'255.255.0.0',nextHop:'192.0.2.2'},{prefix:'10.11.0.0',mask:'255.255.0.0',nextHop:'203.0.113.2'}]}),
  R('ib','ISP-B',2,{ifaces:{Cu1:{ip:'198.51.100.1',mask:P},Cu2:{ip:'192.0.2.5',mask:P}},routes:[{prefix:'10.0.0.0',mask:'255.255.0.0',nextHop:'192.0.2.6'},{prefix:'10.11.0.0',mask:'255.255.0.0',nextHop:'198.51.100.2'}]}),
  R('hq','HQ-RTR',3,{ifaces:{Cu1:{ip:'192.0.2.2',mask:P},Cu2:{ip:'192.0.2.6',mask:P},Cu3:{ip:'10.0.0.1',mask:M}},routes:[{prefix:'10.11.0.0',mask:'255.255.0.0',nextHop:'192.0.2.1'},{prefix:'10.11.0.0',mask:'255.255.0.0',nextHop:'192.0.2.5',ad:10}]}),
  host('pc','workstation',4,'10.11.1.10','10.11.1.1'),host('srv','server',5,'10.0.0.10','10.0.0.1'));
 b.cables.push(cab('l','pc','Cu1','fgt','Cu1'),cab('a','fgt','Cu2','ia','Cu1'),cab('b','fgt','Cu3','ib','Cu1'),cab('a2','ia','Cu2','hq','Cu1'),cab('b2','ib','Cu2','hq','Cu2'),cab('s','srv','Cu1','hq','Cu3'));return b;}
const voice:Flow={id:'v',src:'pc',dst:'srv',proto:'udp',dport:16384,rateMbps:0.1,app:'voice',dscp:46};
const via=(b:Board,f:Flow)=>simulateTraffic(b,[f]).flows[0].path.map(h=>h.device);

test('health checks measure each member (latency / jitter / loss over the real path); rules pick by SLA and follow WAN degradation',()=>{
 const rt=createNetRuntime();let st=rt.sdwanStatus!(lab(),'fgt');
 assert.deepEqual(st.members.map(m=>m.alive),[true,true]);assert.ok(st.members[0].latencyMs!>10&&st.members[0].latencyMs!<30,JSON.stringify(st.members[0]));
 assert.deepEqual(st.healthChecks[0].members.map(m=>m.sla[0].pass),[true,true]);assert.equal(st.rules.find(r=>r.name==='VOICE')!.selected,st.members[0].iface,'both meet the SLA: lowest cost (wan1)');
 assert.ok(via(lab(),voice).includes('ia'),'voice over ISP-A');
 // ISP-A turns slow and lossy (WAN emulation on its hand-off): voice leaves on ISP-B
 const bad=lab(SDWAN,{Cu1:{impair:{latencyMs:90,jitterMs:25,lossPct:4}}});st=rt.sdwanStatus!(bad,'fgt');
 const m1=st.healthChecks[0].members[0];assert.ok(m1.alive&&m1.latencyMs>100&&m1.lossPct>4&&!m1.sla[0].pass,JSON.stringify(m1));
 assert.equal(st.rules.find(r=>r.name==='VOICE')!.selected,st.members[1].iface);assert.match(st.rules.find(r=>r.name==='VOICE')!.why,/lowest-cost SLA: .* meets the SLA .* misses it/);
 assert.ok(via(bad,voice).includes('ib')&&!via(bad,voice).includes('ia'),'voice steered to ISP-B');
 // engine: the ping rule steers real packets the same way and the Simulation explains it
 const p=createNetRuntime().ping(bad,'pc','10.0.0.10',{count:3});assert.ok(p.ok,p.output.join('\n'));
 assert.ok(p.events.some(e=>e.device==='ib'),'echo forwarded via ISP-B');assert.ok(p.events.some(e=>/SD-WAN PING: lowest-cost SLA/.test(e.summary)));});

test('member failure: a dead WAN (cable out) or a dead overlay drops out of every rule; all members dead → the routing table decides',()=>{
 const b=lab();b.cables=b.cables.filter(c=>(c as {id:string}).id!=='a');const st=createNetRuntime().sdwanStatus!(b,'fgt');
 assert.equal(st.members[0].alive,false);assert.match(st.members[0].detail!,/down|no carrier|ARP/);
 assert.ok(st.rules.every(r=>r.selected===st.members[1].iface),JSON.stringify(st.rules));
 assert.ok(via(b,voice).includes('ib'));{const p=createNetRuntime().ping(b,'pc','10.0.0.10',{count:3});assert.ok(p.events.some(e=>e.device==='ib'&&/echo request/.test(e.summary))&&p.events.some(e=>e.device==='srv'&&/received/.test(e.summary)),'echo requests reach HQ over ISP-B (the return path is HQ\'s routing: its static still points at ISP-A)');}
 // load-balance spreads flows over the members meeting the SLA
 const flows=Array.from({length:12},(_,i)=>({id:'f'+i,src:'pc',dst:'srv',proto:'tcp' as const,dport:10000+i,rateMbps:1}));
 const paths=simulateTraffic(lab(),flows).flows.map(f=>f.path.some(h=>h.device==='ia')?'A':'B');assert.ok(paths.includes('A')&&paths.includes('B'),paths.join(''));
 // without SD-WAN the static routes decide (no steering)
 assert.ok(via(lab(null,{Cu1:{impair:{latencyMs:200}}}),voice).includes('ia'));});

test('IOS policy routing: route-map with set ip next-hop verify-availability + IP SLA track steers the class and fails over',()=>{
 const b=lab(null);const r=b.devices.find(d=>d.id==='fgt')!;r.kind='router';r.modelKey='c8300-2n2s-4t2x';
 r.net={...r.net,acls:{VOICE:{type:'extended',rules:[{seq:10,action:'permit',proto:'udp',src:'any',dst:'any',dport:16384}]}} as never,
  routeMaps:{STEER:[{seq:10,action:'permit',matchAcl:['VOICE'],setNextHop:[{ip:'198.51.100.1',track:1},{ip:'203.0.113.1',track:2}]}]},
  ipSla:{'1':{type:'icmp-echo',target:'198.51.100.1',scheduled:true},'2':{type:'icmp-echo',target:'203.0.113.1',scheduled:true}},track:{'1':{type:'sla',sla:1,what:'reachability'},'2':{type:'sla',sla:2,what:'reachability'}} as never};
 r.net.ifaces!.Cu1={...r.net.ifaces!.Cu1,policyRouteMap:'STEER'};
 assert.ok(via(b,voice).includes('ib'),'voice class policy-routed to ISP-B');assert.ok(via(b,{...voice,id:'w',proto:'tcp',dport:443,app:'web'}).includes('ia'),'other traffic follows the routing table');
 const dead={...b,cables:b.cables.filter(c=>(c as {id:string}).id!=='b')};assert.ok(via(dead,voice).includes('ia'),'track 1 down: next next-hop');
 (r.net.acls as Record<string,{rules:unknown[]}>).VOICE.rules.push({seq:20,action:'permit',proto:'icmp',src:'any',dst:'any'});const rt=createNetRuntime();const p=rt.ping(b,'pc','10.0.0.10',{count:3});
 assert.ok(p.events.some(e=>e.device==='ib'),'ping policy-routed via ISP-B');const cn=rt.pbrCounters!(b,'fgt');assert.equal(cn[0].map,'STEER');assert.ok(cn[0].packets>=3&&cn[0].bytes>=3*60,JSON.stringify(cn));});
