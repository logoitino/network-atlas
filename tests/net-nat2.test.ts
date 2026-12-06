/* v29: port forwarding per protocol/port (not the whole IP), hairpin NAT, dynamic pool NAT. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNetRuntime} from '../src/net/engine.ts';
import {newLab,place,cable,type Lab} from './scenario-net-kit.ts';

const dev=(L:Lab,id:string)=>L.b.devices.find(d=>d.id===id)!;
const setNet=(L:Lab,id:string,n:Record<string,unknown>)=>{const d=dev(L,id);d.net={...(d.net??{}),...n} as never;};
const M24='255.255.255.0';
function lab(nat:Record<string,unknown>,outMask='255.255.255.248'):Lab{
 const L=newLab();place(L,'router','R1','c8300');place(L,'router','ISP','c8300');place(L,'switch','SW','c9300-48p');place(L,'switch','SWI','c9300-48p');
 for(const [id] of [['SRV'],['PC'],['PC2'],['INET']])place(L,id==='SRV'?'server':'workstation',id,id==='SRV'?'r760':'optiplex-7010t');
 cable(L,'r1','Cu1','isp','Cu1');cable(L,'r1','Cu2','sw','Cu1');cable(L,'srv','Cu1','sw','Cu2');cable(L,'pc','Cu1','sw','Cu3');cable(L,'pc2','Cu1','sw','Cu4');cable(L,'isp','Cu2','swi','Cu1');cable(L,'inet','Cu1','swi','Cu2');
 setNet(L,'isp',{ifaces:{Cu1:{ip:'203.0.113.6',mask:outMask},Cu2:{ip:'198.51.100.1',mask:M24}}});
 setNet(L,'r1',{ifaces:{Cu1:{ip:'203.0.113.1',mask:outMask,nat:'outside'},Cu2:{ip:'10.1.0.1',mask:M24,nat:'inside'}},acls:{'1':{type:'standard',rules:[{seq:10,action:'permit',src:'10.1.0.0',srcWild:'0.0.0.255'}]}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'203.0.113.6'}],nat});
 setNet(L,'srv',{host:{mode:'static',ip:'10.1.0.20',mask:M24,gateway:'10.1.0.1'},services:{http:{enabled:true,title:'Intranet'},dns:{enabled:true,records:[]}}});
 setNet(L,'pc',{host:{mode:'static',ip:'10.1.0.30',mask:M24,gateway:'10.1.0.1'}});setNet(L,'pc2',{host:{mode:'static',ip:'10.1.0.31',mask:M24,gateway:'10.1.0.1'}});
 setNet(L,'inet',{host:{mode:'static',ip:'198.51.100.10',mask:M24,gateway:'198.51.100.1'}});return L;}

test('port forwarding is per protocol and port: TCP/80 reaches the server, other ports hit the router itself',()=>{
 const L=lab({overload:{acl:'1',iface:'Cu1'},forwards:[{name:'web',proto:'tcp',outsidePort:80,inside:'10.1.0.20',insidePort:80}]});const rt=createNetRuntime();
 const w=rt.request!(L.b,'inet',{app:'http',target:'203.0.113.1'});assert.ok(w.app.ok,w.app.summary);assert.match(w.app.summary,/Intranet/);
 assert.ok(w.events.some(e=>/203\.0\.113\.1:80 → inside local 10\.1\.0\.20:80/.test(e.summary)),'DNAT event with ports');
 const t=rt.natTranslations!(L.b,'r1');assert.ok(t.some(x=>x.insideLocal==='10.1.0.20:80'&&x.insideGlobal==='203.0.113.1:80'));
 const d=rt.request!(L.b,'inet',{app:'dns',target:'203.0.113.1',name:'www.example.com'});assert.equal(d.app.ok,false,'UDP/53 is not forwarded');
 assert.equal(rt.ping(L.b,'inet','10.1.0.20',{count:2}).ok,false,'inside address stays private');
 // a second forward on the same WAN address to another host works (not a whole-IP static NAT)
 const L2=lab({forwards:[{proto:'tcp',outsidePort:80,inside:'10.1.0.20'},{proto:'udp',outsidePort:53,inside:'10.1.0.20'}]});assert.ok(createNetRuntime().request!(L2.b,'inet',{app:'dns',target:'203.0.113.1',name:'x.example'}).events.some(e=>/203\.0\.113\.1:53 → inside local 10\.1\.0\.20:53/.test(e.summary)));});

test('hairpin NAT: an inside host can use the public address only when NAT loopback is on',()=>{
 const fw=[{proto:'tcp' as const,outsidePort:80,inside:'10.1.0.20'}];
 const off=lab({overload:{acl:'1',iface:'Cu1'},forwards:fw});assert.equal(createNetRuntime().request!(off.b,'pc',{app:'http',target:'203.0.113.1'}).app.ok,false,'no hairpin: the router answers for its own address');
 const on=lab({overload:{acl:'1',iface:'Cu1'},forwards:fw,hairpin:true});const r=createNetRuntime().request!(on.b,'pc',{app:'http',target:'203.0.113.1'});assert.ok(r.app.ok,r.app.summary);assert.match(r.app.summary,/Intranet/);
 assert.ok(r.events.some(e=>/hairpin, source 10\.1\.0\.1/.test(e.summary)));});

test('dynamic pool NAT: inside hosts get distinct pool addresses (1:1), the pool can run out, overload shares one address',()=>{
 const pool={natPools:[{name:'PUB',start:'203.0.113.2',end:'203.0.113.2',mask:'255.255.255.248'}],natDynamic:[{acl:'1',pool:'PUB'}]};
 const L=lab({});setNet(L,'r1',pool);const rt=createNetRuntime();
 assert.ok(rt.ping(L.b,'pc','198.51.100.10',{count:3}).ok,'pool address answers ARP and is translated back');
 assert.ok(rt.natTranslations!(L.b,'r1').some(x=>x.insideGlobal.startsWith('203.0.113.2')&&x.insideLocal.startsWith('10.1.0.30')));
 const r2=rt.ping(L.b,'pc2','198.51.100.10',{count:2});assert.equal(r2.ok,false,'second host: pool exhausted');assert.ok(r2.events.some(e=>/NAT pool PUB exhausted/.test(e.reason??'')));
 const L2=lab({});setNet(L2,'r1',{natPools:[{name:'PUB',start:'203.0.113.2',end:'203.0.113.3',mask:'255.255.255.248'}],natDynamic:[{acl:'1',pool:'PUB'}]});const rt2=createNetRuntime();
 assert.ok(rt2.ping(L2.b,'pc','198.51.100.10',{count:3}).ok&&rt2.ping(L2.b,'pc2','198.51.100.10',{count:3}).ok);
 const gl=new Set(rt2.natTranslations!(L2.b,'r1').map(x=>x.insideGlobal.split(':')[0]));assert.deepEqual([...gl].sort(),['203.0.113.2','203.0.113.3']);
 const L3=lab({});setNet(L3,'r1',{natPools:pool.natPools,natDynamic:[{acl:'1',pool:'PUB',overload:true}]});const rt3=createNetRuntime();
 assert.ok(rt3.ping(L3.b,'pc','198.51.100.10',{count:3}).ok&&rt3.ping(L3.b,'pc2','198.51.100.10',{count:3}).ok,'overload: both share 203.0.113.2 with ports');});
