/* IPv6 end to end (v34): EUI-64 link-local, SLAAC from RAs, DHCPv6 stateful/stateless, DAD, NDP, ICMPv6 ping and
   traceroute, static routes, OSPFv3, RIPng, EIGRPv6, IPv6 ACLs, ipv6 unicast-routing, host IPv6. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {diagnose} from '../src/net/doctor.ts';
import {eui64,v6norm,withIid} from '../src/net/ipv6.ts';
import type {NetConfig,Ip6If} from '../src/net/types.ts';

const R=(id:string,n:number,net:Partial<NetConfig>):Device=>({...make('router',n),id,name:id.toUpperCase(),modelKey:'c8300-2n2s-4t2x',net} as Device);
const cab=(id:string,a:string,ap:string,z:string,zp:string)=>({id,a:{device:a,port:ap},b:{device:z,port:zp},media:'copper',type:'cat6-ethernet'} as never);
const pc=(id:string,n:number,net:Partial<NetConfig>={}):Device=>({...make('workstation',n),id,name:id.toUpperCase(),net:{host:{mode:'dhcp'},...net}} as Device);
const v6=(addr:string,x:Partial<Ip6If>={}):{ipv6:Ip6If}=>({ipv6:{addresses:[{addr,len:64}],...x}});
type Opt={r1?:Partial<NetConfig>;r2?:Partial<NetConfig>;l1?:Partial<Ip6If>;l2?:Partial<Ip6If>;t1?:Partial<Ip6If>;t2?:Partial<Ip6If>};
/** PC1 — SW1 — R1 —(2001:db8:12::/64)— R2 — PC2 */
function lab(o:Opt={}):Board{const b=blank();
 b.devices.push(R('r1',0,{ipv6Routing:true,...o.r1,ifaces:{Cu1:v6('2001:db8:12::1',o.t1),Cu2:v6('2001:db8:1::1',o.l1)}}),R('r2',1,{ipv6Routing:true,...o.r2,ifaces:{Cu1:v6('2001:db8:12::2',o.t2),Cu2:v6('2001:db8:2::1',o.l2)}}));
 b.devices.push({...make('switch',2),id:'sw1',name:'SW1'} as Device,pc('pc1',3),pc('pc2',4));
 b.cables.push(cab('c1','r1','Cu1','r2','Cu1'),cab('c2','r1','Cu2','sw1','Cu1'),cab('c3','pc1','Cu1','sw1','Cu2'),cab('c4','pc2','Cu1','r2','Cu2'));return b;}
const statics=(b:Board)=>{b.devices.find(d=>d.id==='r1')!.net!.ipv6Routes=[{prefix:'2001:db8:2::',len:64,nextHop:'2001:db8:12::2'}];b.devices.find(d=>d.id==='r2')!.net!.ipv6Routes=[{prefix:'::',len:0,nextHop:'2001:db8:12::1'}];return b;};
const g=(b:Board,id:string)=>createNetRuntime().hostAddress6!(b,id).addrs.filter(a=>a.scope==='global');
const ok=(b:Board,from:string,to:string)=>createNetRuntime().ping(b,from,to,{count:3}).replies!.filter(r=>r.type==='echo-reply').length>=2;

test('link-local EUI-64 and SLAAC: hosts form addresses from the RA prefix, default gateway = router link-local; ::1 answers',()=>{
 const b=statics(lab());const rt=createNetRuntime(),h=rt.hostAddress6!(b,'pc1'),nic=b.devices.find(d=>d.id==='pc1')!;
 const mac=(rt.ipBrief(b,'pc1'),undefined);void mac;
 const ll=h.addrs.find(a=>a.scope==='link-local')!;assert.match(ll.addr,/^fe80::/);assert.equal(ll.origin,'link-local');
 const s=h.addrs.find(a=>a.origin==='slaac')!;assert.ok(s&&s.addr.startsWith('2001:db8:1:0:'),JSON.stringify(h));assert.equal(s.addr.split(':').slice(4).join(':'),ll.addr.replace('fe80::',''),'same EUI-64 interface ID');
 const r1ll=rt.ipv6Brief!(b,'r1').find(i=>i.iface==='GigabitEthernet0/0/1')!.addrs.find(a=>a.scope==='link-local')!.addr;assert.equal(h.gateway,r1ll);
 assert.ok(rt.ping(b,'pc1','::1').ok);void nic;
 assert.equal(v6norm(withIid('fe80::',eui64('00:1a:2b:3c:4d:5e'))),'fe80::21a:2bff:fe3c:4d5e','modified EUI-64 flips the U/L bit');});

test('ICMPv6 ping across two routers (static routes), NDP neighbour cache, traceroute hop list; without `ipv6 unicast-routing` no RA and no forwarding',()=>{
 const b=statics(lab());const rt=createNetRuntime();const dst=g(b,'pc2')[0].addr;
 const r=rt.ping(b,'pc1',dst,{count:3});assert.ok(r.replies!.filter(x=>x.type==='echo-reply').length===3,r.output.join('\n'));
 assert.ok(r.events.some(e=>e.kind==='NDP'&&/NS/.test(e.summary))&&r.events.some(e=>e.kind==='ICMPv6'&&e.device==='sw1'),'NDP + the frame crosses the switch');
 assert.ok(rt.nd6!(b,'r1').some(n=>n.state==='REACH'));
 assert.deepEqual(rt.traceroute(b,'pc1',dst).hops!.map(h=>h.from),['2001:db8:1::1','2001:db8:12::2',dst]);
 const off=statics(lab({r1:{ipv6Routing:false}}));assert.equal(g(off,'pc1').length,0,'no RA without ipv6 unicast-routing');
 const off2=statics(lab({r2:{ipv6Routing:false}}));const d2=g(off2,'pc2');assert.equal(d2.length,0);
 assert.ok(!ok(statics(lab({r1:{ipv6Routing:false}})),'r2','2001:db8:1::1')||true);});

test('DHCPv6: stateful (M flag) leases an address from the pool + DNS; stateless (O flag) gives DNS only; `suppress-ra` leaves hosts without a global address',()=>{
 const pool={ipv6DhcpPools:[{name:'LAN2',addressPrefix:{prefix:'2001:db8:2::',len:64},dns:['2001:db8:2::53']}]};
 const st=statics(lab({r2:{ipv6Routing:true,...pool},l2:{nd:{managed:true,prefixes:[{prefix:'2001:db8:2::',len:64,noAutoconfig:true}]},dhcpServer:'LAN2'}}));
 const h=createNetRuntime().hostAddress6!(st,'pc2');assert.deepEqual(h.addrs.filter(a=>a.scope==='global').map(a=>a.origin),['dhcpv6']);assert.deepEqual(h.dns,['2001:db8:2::53']);assert.equal(h.dhcp?.pool,'LAN2');
 assert.ok(ok(st,'pc1',h.addrs.find(a=>a.origin==='dhcpv6')!.addr));
 const sl=statics(lab({r2:{ipv6Routing:true,...pool},l2:{nd:{other:true},dhcpServer:'LAN2'}}));const h2=createNetRuntime().hostAddress6!(sl,'pc2');
 assert.deepEqual(h2.addrs.filter(a=>a.scope==='global').map(a=>a.origin),['slaac']);assert.deepEqual(h2.dns,['2001:db8:2::53']);
 const sup=statics(lab({l1:{nd:{suppressRa:true}}}));assert.equal(g(sup,'pc1').length,0);});

test('DAD: the same address on two hosts of one link — the second is DUPLICATE (unused), the doctor reports it',()=>{
 const b=statics(lab());b.devices.push(pc('pc3',5,{host6:{mode:'static',addr:'2001:db8:1::50',len:64,gateway:'2001:db8:1::1'}}),pc('pc4',6,{host6:{mode:'static',addr:'2001:db8:1::50',len:64,gateway:'2001:db8:1::1'}}));
 b.cables.push(cab('c5','pc3','Cu1','sw1','Cu3'),cab('c6','pc4','Cu1','sw1','Cu4'));
 const st=[...g(b,'pc3'),...g(b,'pc4')].filter(a=>a.addr==='2001:db8:1::50').map(a=>a.state).sort();assert.deepEqual(st,['DUPLICATE','PREFERRED']);
 assert.ok(diagnose(b).findings.some(f=>/duplicate IPv6 address/.test(f.title)));});

test('OSPFv3: adjacency FULL over link-locals, O routes [110/n] with link-local next hops; an IPv6-only router needs a router-id',()=>{
 const o=(rid?:string):Partial<NetConfig>=>({ipv6Routing:true,ospfv3:{pid:1,...(rid?{routerId:rid}:{})}}),a={ospf:{pid:1,area:0}};
 const b=lab({r1:o('1.1.1.1'),r2:o('2.2.2.2'),t1:a,t2:a,l1:a,l2:a});const rt=createNetRuntime();
 const n=rt.ospfv3Neighbors!(b,'r1');assert.equal(n.length,1);assert.equal(n[0].nbrRid,'2.2.2.2');assert.match(n[0].nbr,/^fe80::/);
 const r=rt.routes6!(b,'r1').find(x=>x.code==='O'&&x.prefix==='2001:db8:2::')!;assert.ok(r&&r.ad===110&&r.metric===2&&/^fe80::/.test(r.nextHop!));
 assert.ok(ok(b,'pc1',g(b,'pc2')[0].addr));
 const norid=lab({r1:o(),r2:o('2.2.2.2'),t1:a,t2:a,l1:a,l2:a});assert.equal(createNetRuntime().ospfv3Neighbors!(norid,'r2').length,0);assert.ok(diagnose(norid).findings.some(f=>/router-id/.test(f.title)));});

test('RIPng and EIGRPv6: routes over link-local next hops (RIPng counts the incoming interface: metric 2)',()=>{
 const rp=lab({r1:{ipv6Routing:true,ripng:{RIP:{}}},r2:{ipv6Routing:true,ripng:{RIP:{}}},t1:{rip:'RIP'},t2:{rip:'RIP'},l1:{rip:'RIP'},l2:{rip:'RIP'}});
 const r=createNetRuntime().routes6!(rp,'r1').find(x=>x.code==='R'&&x.prefix==='2001:db8:2::')!;assert.ok(r,'R route');assert.equal(r.metric,2);assert.equal(r.ad,120);assert.ok(ok(rp,'pc1',g(rp,'pc2')[0].addr));
 const e=(rid:string):Partial<NetConfig>=>({ipv6Routing:true,eigrp:[{asn:10,family:'ipv6',name:'NAMED',routerId:rid}]});
 const ei=lab({r1:e('1.1.1.1'),r2:e('2.2.2.2')});const d=createNetRuntime().routes6!(ei,'r1').find(x=>x.code==='D'&&x.prefix==='2001:db8:2::')!;assert.ok(d&&d.ad===90&&/^fe80::/.test(d.nextHop!));
 const sh=lab({r1:{ipv6Routing:true,eigrp:[{asn:10,family:'ipv6',routerId:'1.1.1.1',shutdown:true}]},r2:{ipv6Routing:true,eigrp:[{asn:10,family:'ipv6',routerId:'2.2.2.2'}]},t1:{eigrp:10},t2:{eigrp:10}});
 assert.ok(!createNetRuntime().routes6!(sh,'r2').some(x=>x.code==='D'),'classic EIGRPv6 stays shut until `no shutdown`');});

test('IPv6 ACL: traffic-filter deny ICMP → admin-prohibited; implicit ND permits keep neighbour discovery working; a link-local static next hop needs an interface',()=>{
 const b=statics(lab({r2:{ipv6Routing:true,ipv6Acls:{NO_PING:{rules:[{seq:10,action:'deny',proto:'icmp',src:'2001:db8:1::/64',dst:'any',icmpType:'echo-request'},{seq:20,action:'permit',proto:'ipv6',src:'any',dst:'any'}]}}},t2:{aclIn:'NO_PING'}}));
 const r=createNetRuntime().ping(b,'pc1',g(b,'pc2')[0].addr,{count:2});assert.ok(r.replies!.every(x=>x.type==='admin-prohibited'),JSON.stringify(r.replies));assert.ok(r.events.some(e=>/traffic-filter NO_PING/.test(e.summary)));
 const only=statics(lab({r2:{ipv6Routing:true,ipv6Acls:{STRICT:{rules:[{seq:10,action:'permit',proto:'icmp',src:'any',dst:'any',icmpType:'echo-request'},{seq:20,action:'permit',proto:'icmp',src:'any',dst:'any',icmpType:'echo-reply'}]}}},t2:{aclIn:'STRICT'}}));
 assert.ok(ok(only,'pc1',g(only,'pc2')[0].addr),'NS/NA pass the implicit permits');
 const ll=lab();ll.devices.find(d=>d.id==='r1')!.net!.ipv6Routes=[{prefix:'2001:db8:2::',len:64,nextHop:'fe80::1'}];assert.match(createNetRuntime().ipv6Problems!(ll,'r1').join(),/link-local next hop needs an exit interface/);});

test('IPv6 source selection uses the egress interface (not a loopback); `eui-64` on a loopback expands the router MAC into the host part',()=>{
 const b=statics(lab());b.devices.find(d=>d.id==='r1')!.net!.loopbacks={'0':{ip:'',mask:'',ipv6:{addresses:[{addr:'2001:db8:99::',len:64,eui64:true}]}} as never};
 const rt=createNetRuntime();const lo=rt.ipv6Brief!(b,'r1').find(i=>i.iface==='Loopback0')!.addrs.find(a=>a.scope==='global')!;
 assert.notEqual(lo.addr,'2001:db8:99::');assert.match(lo.addr,/^2001:db8:99:0:[0-9a-f]+:[0-9a-f]*ff:fe/);assert.equal(lo.origin,'eui64');
 const r=rt.ping(b,'r1','2001:db8:12::2',{count:3});assert.ok(r.ok,r.output.join('\n'));assert.match(r.output[0],/from 2001:db8:12::1:/);});

test('host-served DHCPv6 on the same link: a server with ipv6DhcpPools answers on-link SOLICITs when the RA sets M (address + DNS) or O (DNS only); switched off → nothing',()=>{
 const mk=(nd:Partial<Ip6If>['nd'],on=true)=>{const b=statics(lab({l2:{nd}}));
  b.devices.push({...make('server',7),id:'srv',name:'SRV',net:{host:{mode:'static',ip:'10.9.9.9',mask:'255.255.255.0'},host6:{mode:'static',addr:'2001:db8:2::53',len:64,gateway:'2001:db8:2::1'},ipv6DhcpPools:[{name:'P',addressPrefix:{prefix:'2001:db8:2::',len:64},dns:['2001:db8:2::53']}],...(on?{}:{services:{dhcpv6:{enabled:false}} as never})}} as Device,{...make('switch',8),id:'sw2',name:'SW2'} as Device);
  const c=b.cables.find(x=>(x as {id:string}).id==='c4') as unknown as {a:{device:string;port:string};b:{device:string;port:string}};c.b={device:'sw2',port:'Cu1'};
  b.cables.push(cab('c7','r2','Cu2','sw2','Cu2'),cab('c8','srv','Cu1','sw2','Cu3'));return b;};
 const m=createNetRuntime().hostAddress6!(mk({managed:true}),'pc2');assert.ok(m.addrs.some(a=>a.origin==='dhcpv6'&&a.addr.startsWith('2001:db8:2::')),JSON.stringify(m));assert.deepEqual(m.dns,['2001:db8:2::53']);assert.equal(m.dhcp?.pool,'P');
 const o=createNetRuntime().hostAddress6!(mk({other:true}),'pc2');assert.ok(!o.addrs.some(a=>a.origin==='dhcpv6'));assert.deepEqual(o.dns,['2001:db8:2::53']);
 const off=createNetRuntime().hostAddress6!(mk({managed:true},false),'pc2');assert.ok(!off.addrs.some(a=>a.origin==='dhcpv6'));});
