/* v45 VRF-Lite and MPLS L3VPN: per-VRF tables, LDP label switching (push / swap / PHP pop / VPN pop visible in SimEvents),
   MP-BGP VPNv4 with RD + route-target import/export, overlapping customer addresses kept apart. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {l3vpn} from './net-v45-labs.ts';
import {newLab,rtr,wire,lo,ospf,bgp,ifc,patchNet,setDev,type Lab} from './net-v45-kit.ts';


const ping=(L:Lab,from:string,to:string)=>{L.rt.ping(L.b,from,to,{count:1,source:'Loopback1'});return L.rt.ping(L.b,from,to,{count:2,source:'Loopback1'});};

test('L3VPN: CE1 reaches CE2 across the MPLS core — push [transport, VPN] at PE1, PHP pop at P, VPN pop into VRF A at PE2',()=>{
 const L=l3vpn();const r=ping(L,'ce1','10.2.2.1');assert.ok(r.ok,r.output.join('\n'));
 const devs=new Set(r.events.map(e=>e.device));assert.ok(devs.has('ce2')&&!devs.has('ce4'),'VRF A traffic lands on CE2, never on CE4 (same prefix in VRF B)');
 const s=r.events.map(e=>`${e.device}: ${e.summary}`);
 const push=s.find(x=>/^pe1: MPLS push \[\d+, 2\d{4}\]/.test(x));assert.ok(push,s.filter(x=>/MPLS/.test(x)).join('\n'));
 assert.ok(s.some(x=>/^p: MPLS pop \d+ \(penultimate hop for 2\.2\.2\.2\)/.test(x)),'P pops the transport label (PHP: PE2 advertised implicit-null)');
 assert.ok(s.some(x=>/^pe2: MPLS pop VPN label 2\d{4} → IP lookup in VRF A for 10\.2\.2\.1/.test(x)));
 const ev=r.events.find(e=>/^MPLS push/.test(e.summary))!;assert.match(ev.layers.out[0],/^MPLS label stack \[\d+, 2\d{4}\]/);});

test('overlapping customers: VRF B reuses 10.1.1.0/24 and 10.2.2.0/24 — CE3 reaches CE4, never CE2; the core carries no customer routes',()=>{
 const L=l3vpn();const r=ping(L,'ce3','10.2.2.1');assert.ok(r.ok);const devs=new Set(r.events.map(e=>e.device));assert.ok(devs.has('ce4')&&!devs.has('ce2'));
 assert.ok(r.events.some(e=>/VPN label 2\d{4} → IP lookup in VRF B/.test(e.summary)));
 assert.equal(L.rt.routes(L.b,'p').some(x=>x.prefix==='10.2.2.0'||x.prefix==='10.1.1.0'),false,'P has no customer prefixes');
 assert.equal(L.rt.routes(L.b,'pe1').some(x=>x.prefix==='10.2.2.0'),false,'nor does the PE global table');
 const a=L.rt.vrfRoutes!(L.b,'pe1','A').find(x=>x.prefix==='10.2.2.0')!;assert.equal(a.code,'B');assert.equal(a.nextHop,'2.2.2.2');assert.equal(a.ad,200);
 const b=L.rt.vrfRoutes!(L.b,'pe1','B').find(x=>x.prefix==='10.2.2.0')!;assert.equal(b.nextHop,'2.2.2.2');
 assert.ok(L.rt.vrfRoutes!(L.b,'pe1','A').some(x=>x.prefix==='172.16.1.0'&&x.code==='C'));});

test('LDP / LFIB / VPNv4 tables',()=>{
 const L=l3vpn();const n=L.rt.ldpNeighbors!(L.b,'p');assert.deepEqual(n.map(x=>[x.peerName,x.state]).sort(),[['PE1','Oper'],['PE2','Oper']]);
 const lf=L.rt.lfib!(L.b,'p');const toPe2=lf.find(e=>e.prefix==='2.2.2.2')!;assert.equal(toPe2.outLabel,'pop');assert.equal(toPe2.len,32);
 const lf1=L.rt.lfib!(L.b,'pe1');assert.ok(lf1.some(e=>e.vrf==='A'&&e.inLabel>=20000&&e.prefix==='10.1.1.0'&&e.outLabel==='untagged') /* per-prefix VPN labels by default (AUDIT A045) */);
 const v=L.rt.vpnv4Table!(L.b,'pe1');const loc=v.find(x=>x.local&&x.prefix==='10.1.1.0'&&x.rd==='100:11')!;assert.deepEqual(loc.rtExport,['100:1']);assert.ok(loc.label>=20000,'per-prefix VPN label (A045)');assert.deepEqual(loc.vrfsImported,['PE2:A']);
 const imp=v.find(x=>!x.local&&x.prefix==='10.2.2.0'&&x.vrfsImported[0]==='A')!;assert.equal(imp.nextHop,'2.2.2.2');assert.equal(imp.rd,'100:21');
 const t=L.rt.bgpTable!(L.b,'pe1','A').find(x=>x.prefix==='10.2.2.0')!;assert.equal(t.paths[0].best,true);assert.deepEqual(t.paths[0].asPath,[65002]);
 const ce1=L.rt.bgpTable!(L.b,'ce1').find(x=>x.prefix==='10.2.2.0')!;assert.deepEqual(ce1.paths[0].asPath,[100,65002],'CE1 sees the remote site behind the provider AS');});

test('route-target mismatch: PE2 imports 100:99 into VRF A — CE1 never learns 10.2.2.0/24 (and VRF B still works)',()=>{
 const L=l3vpn();patchNet(L,'pe2',n=>{(n.vrfs as Record<string,{rtImport:string[]}>).A.rtImport=['100:99'];});
 assert.equal(L.rt.vrfRoutes!(L.b,'pe2','A').some(x=>x.prefix==='10.1.1.0'),false);assert.ok(L.rt.vrfRoutes!(L.b,'pe1','A').some(x=>x.prefix==='10.2.2.0'),'PE1 still imports PE2\'s export');
 assert.equal(L.rt.bgpTable!(L.b,'ce2').some(x=>x.prefix==='10.1.1.0'),false);assert.equal(ping(L,'ce1','10.2.2.1').ok,false,'one-way: replies have no route back');assert.ok(ping(L,'ce3','10.2.2.1').ok);});

test('LDP missing on P→PE2: P has no downstream label — it forwards untagged, PE2 receives a bare customer packet and drops it in its global table',()=>{
 const L=l3vpn();ifc(L,'p','Cu2',{mpls:false});ifc(L,'pe2','Cu1',{mpls:false});
 assert.equal(L.rt.lfib!(L.b,'p').find(e=>e.prefix==='2.2.2.2')!.outLabel,'untagged');
 const r=ping(L,'ce1','10.2.2.1');assert.equal(r.ok,false);const s=r.events.map(e=>`${e.device}: ${e.summary}${e.reason?' — '+e.reason:''}`);
 assert.ok(s.some(x=>/^p: MPLS untagged/.test(x)),s.join('\n'));assert.ok(r.events.some(e=>e.device==='pe2'&&e.action==='drop'&&/no route to 10\.2\.2\.1/.test(e.reason??'')));});

test('traceroute across the LSP shows the P router (its time-exceeded is label-switched to the egress PE and routed back in the VRF)',()=>{
 const L=l3vpn();
 /* the CEs advertise their WAN link too, so the replies to probes sourced from it have a way back (as on real gear) */
 for(const [id,n] of [['ce1','172.16.1.0'],['ce2','172.16.2.0']] as const)patchNet(L,id,x=>{(x.bgp as unknown as {networks:{prefix:string;mask:string}[]}).networks.push({prefix:n,mask:'255.255.255.252'});});
 ping(L,'ce1','10.2.2.1');const tr=L.rt.traceroute(L.b,'ce1','10.2.2.1');const out=tr.output.join('\n');
 assert.match(out,/172\.16\.1\.1/,'PE1');assert.match(out,/10\.0\.1\.2/,`P answers from its core interface\n${out}`);assert.match(out,/172\.16\.2\.1/,'PE2 answers from its VRF interface');assert.match(out,/10\.2\.2\.1/);
 const B=l3vpn();const o2=(B.rt.ping(B.b,'ce1','10.2.2.1',{count:1}),B.rt.traceroute(B.b,'ce1','10.2.2.1').output.join('\n'));assert.doesNotMatch(o2,/10\.0\.1\.2/,'without the WAN link advertised the P hop times out (* * *) — its reply has no route back to 172.16.1.2');});

test('VRF-Lite with OSPF in the VRF between two routers (no MPLS): VRF RED routes stay out of the global table',()=>{
 const L=newLab();for(const n of ['A','B','CA','CB'])rtr(L,n);wire(L,'A','Cu1','B','Cu1','10.9.0.0',{vrf:'RED'});wire(L,'CA','Cu1','A','Cu2','192.168.1.0');wire(L,'CB','Cu1','B','Cu2','192.168.2.0');
 ifc(L,'a','Cu2',{vrf:'RED'});ifc(L,'b','Cu2',{vrf:'RED'});for(const x of ['a','b'])patchNet(L,x,n=>{n.vrfs={RED:{}};n.ospfVrfs={RED:{pid:10,networks:[{net:'0.0.0.0',wildcard:'255.255.255.255',area:0}]}};});
 setDev(L,'ca',d=>{d.net!.routes=[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'192.168.1.2'} as never];});setDev(L,'cb',d=>{d.net!.routes=[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'192.168.2.2'} as never];});
 const r=L.rt.vrfRoutes!(L.b,'a','RED').find(x=>x.prefix==='192.168.2.0')!;assert.equal(r.code,'O');assert.equal(r.nextHop,'10.9.0.2');
 assert.equal(L.rt.routes(L.b,'a').some(x=>x.prefix==='192.168.2.0'),false);
 L.rt.ping(L.b,'ca','192.168.2.1',{count:1});assert.ok(L.rt.ping(L.b,'ca','192.168.2.1',{count:2}).ok);
 assert.ok(L.rt.ping(L.b,'a','192.168.2.1',{count:2,vrf:'RED'}).ok,'ping vrf RED');assert.equal(L.rt.ping(L.b,'a','192.168.2.1',{count:2}).ok,false,'not in the global table');});
