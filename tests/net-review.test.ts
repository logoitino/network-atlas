import {budget} from './timing.ts';
import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank,make,carrier,type Board,type Device,type Cable} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {macFor} from '../src/portTelemetry.ts';

let n=0;
const dev=(b:Board,kind:Device['kind'],name:string,extra:Partial<Device>={}):Device=>{const d={...make(kind,n++),id:`${kind}-${name}`,name,...extra};b.devices.push(d);return d;};
const wire=(b:Board,x:Device,p:string,y:Device,q:string)=>{const c:Cable={id:`c${b.cables.length+1}`,a:{device:x.id,port:p},b:{device:y.id,port:q},media:'copper',type:'cat6-ethernet'};b.cables.push(c);return c;};
const pc=(b:Board,name:string,ip:string,gw?:string)=>dev(b,'workstation',name,{net:{host:{mode:'static',ip,mask:'255.255.255.0',gateway:gw}}});
const access=(v:number)=>({mode:'access' as const,vlan:v});
const trunk=(...v:number[])=>({mode:'trunk' as const,allowed:v});

test('P0: access ports only learn in their own VLAN, also after a VLAN change + DHCP release/renew; short IOS names',()=>{
 const b=blank(),sw=dev(b,'switch','L3SW',{vlan:10,net:{ipRouting:true,svis:{'10':{ip:'10.0.10.1',mask:'255.255.255.0'},'20':{ip:'10.0.20.1',mask:'255.255.255.0'}},
  dhcpPools:[{name:'V10',network:'10.0.10.0',mask:'255.255.255.0',gateway:'10.0.10.1'},{name:'V20',network:'10.0.20.0',mask:'255.255.255.0',gateway:'10.0.20.1'}]}});
 const a=dev(b,'workstation','PC1',{net:{host:{mode:'dhcp'}}}),z=dev(b,'workstation','PC2',{net:{host:{mode:'dhcp'}}});wire(b,a,'Cu1',sw,'Cu1');wire(b,z,'Cu1',sw,'Cu2');
 const rt=createNetRuntime();
 let bb=rt.dhcpRenew(b,a.id).board;bb=rt.dhcpRenew(bb,z.id).board;           // both ports still in default VLAN 10
 assert.ok(rt.macTable(bb,sw.id).some(m=>m.vlan===10&&m.port==='Gi1/0/2'));
 const SW=bb.devices.find(d=>d.id===sw.id)!;SW.portProfiles={Cu1:access(10),Cu2:access(20)};      // move PC2 to VLAN 20
 const Z=bb.devices.find(d=>d.id===z.id)!;delete Z.net!.lease;                                    // ipconfig /release
 const r=rt.dhcpRenew(bb,z.id);bb=r.board;assert.equal(bb.devices.find(d=>d.id===z.id)!.net!.lease!.ip,'10.0.20.2');
 const zmac=macFor(z.id,'Cu1'),entries=rt.macTable(bb,sw.id).filter(m=>m.mac===zmac);
 assert.deepEqual(entries.map(e=>[e.vlan,e.port]),[[20,'Gi1/0/2']]);
 assert.ok(rt.arp(bb,sw.id).every(e=>!/^GigabitEthernet|^TenGigabit/.test(e.iface)));
 assert.ok(rt.arp(bb,sw.id).some(e=>e.iface==='Vlan20'));
});

function ospfPair(){
 const b=blank(),o=(rid?:string)=>({pid:1,...(rid?{routerId:rid}:{}),networks:[{net:'0.0.0.0',wildcard:'255.255.255.255',area:0}]});
 const r1=dev(b,'router','R1',{net:{ospf:o(),loopbacks:{'0':{ip:'1.1.1.1',mask:'255.255.255.255'}},ifaces:{Cu1:{ip:'10.0.12.1',mask:'255.255.255.254'},Cu2:{ip:'192.168.1.1',mask:'255.255.255.0'}}}});
 const r2=dev(b,'router','R2',{net:{ospf:o(),loopbacks:{'0':{ip:'2.2.2.2',mask:'255.255.255.0'},'1':{ip:'22.22.22.22',mask:'255.255.255.255'}},ifaces:{Cu1:{ip:'10.0.12.0',mask:'255.255.255.254'}}}});
 const a=pc(b,'PC1','192.168.1.10','192.168.1.1');wire(b,r1,'Cu1',r2,'Cu1');wire(b,a,'Cu1',r1,'Cu2');return {b,r1,r2,a};}

test('loopbacks: up/up, connected, router-id, OSPF-advertised as /32, pingable, usable as ping source',()=>{
 const {b,r1,r2,a}=ospfPair(),rt=createNetRuntime();
 assert.deepEqual(rt.ipBrief(b,r1.id).find(x=>x.iface==='Loopback0'),{iface:'Loopback0',ip:'1.1.1.1',ok:'YES',method:'manual',status:'up',protocol:'up'});
 assert.ok(rt.routes(b,r1.id).some(r=>r.code==='C'&&r.prefix==='1.1.1.1'&&r.mask==='255.255.255.255'&&r.iface==='Loopback0'));
 const nb=rt.ospfNeighbors(b,r1.id);assert.equal(nb[0].routerId,'22.22.22.22');assert.equal(nb[0].state,'FULL');assert.equal(nb[0].role,'-');
 assert.equal(rt.ospfNeighbors(b,r2.id)[0].routerId,'1.1.1.1');
 const lo=rt.routes(b,r1.id).find(r=>r.prefix==='2.2.2.2')!;assert.equal(lo.code,'O');assert.equal(lo.mask,'255.255.255.255');
 assert.equal(createNetRuntime().ping(b,a.id,'2.2.2.2').output.filter(l=>/Reply from 2\.2\.2\.2/.test(l)).length,4);
 const p=rt.ping(b,r2.id,'192.168.1.10',{source:'Loopback0'});assert.match(p.output.at(-1)!,/Success rate is [68]0 percent/);
 assert.ok(p.events.some(e=>e.headers?.some(h=>h.layer==='IPv4'&&h.fields.some(([k,v])=>k==='Source IP'&&v==='2.2.2.2'))));
 r2.net!.loopbacks!['0'].shutdown=true;assert.equal(rt.ipBrief(b,r2.id).find(x=>x.iface==='Loopback0')!.status,'administratively down');
});

test('OSPF DR/BDR election on a broadcast segment; DROTHER pairs stay 2WAY; priority 0 never elected',()=>{
 const b=blank(),sw=dev(b,'switch','SW');const rs=[1,2,3,4].map(i=>{const r=dev(b,'router','R'+i,{net:{ospf:{pid:1,routerId:`${i}.${i}.${i}.${i}`,networks:[{net:'10.0.0.0',wildcard:'0.0.0.255',area:0}]},ifaces:{Cu1:{ip:`10.0.0.${i}`,mask:'255.255.255.0'}}}});wire(b,r,'Cu1',sw,'Cu'+i);return r;});
 const rt=createNetRuntime(),v=(r:Device)=>Object.fromEntries(rt.ospfNeighbors(b,r.id).map(x=>[x.routerId,`${x.state}/${x.role}`]));
 assert.deepEqual(v(rs[0]),{'2.2.2.2':'2WAY/DROTHER','3.3.3.3':'FULL/BDR','4.4.4.4':'FULL/DR'});
 assert.deepEqual(v(rs[3]),{'1.1.1.1':'FULL/DROTHER','2.2.2.2':'FULL/DROTHER','3.3.3.3':'FULL/BDR'});
 rs[3].net!.ifaces!.Cu1.ospfPriority=0;assert.equal(v(rs[0])['3.3.3.3'],'FULL/DR');assert.equal(v(rs[0])['2.2.2.2'],'FULL/BDR');assert.equal(v(rs[0])['4.4.4.4'],'2WAY/DROTHER');
 assert.ok(rt.ospfHellos(b).events[0].headers!.some(h=>h.layer==='OSPF Hello'&&h.fields.some(([k])=>k==='Designated router')));
});

test('ICMP: IOS no route at source is "....."; remote unreachable is rate-limited U.U.U; structured replies carry sender/type/TTL',()=>{
 const {b,r1,r2,a}=ospfPair();r1.net!.ospf=undefined;r2.net!.ospf=undefined;
 const rt=createNetRuntime();
 const local=rt.ping(b,r1.id,'172.16.0.1');assert.equal(local.output[2],'.....');assert.ok(local.replies!.every(r=>r.type==='timeout'));
 r1.net!.routes=[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'10.0.12.0'}];
 rt.ping(b,r1.id,'10.0.12.0');                                                      // warm ARP
 const remote=rt.ping(b,r1.id,'172.16.0.1');assert.equal(remote.output[2],'U.U.U',remote.output.join('\n'));
 r2.net!.routes=[{prefix:'192.168.1.0',mask:'255.255.255.0',nextHop:'10.0.12.1'}];
 const win=rt.ping(b,a.id,'172.16.0.1');assert.match(win.output.join('\n'),/Reply from 10\.0\.12\.0: Destination net unreachable\./);
 assert.deepEqual(win.replies![0],{...win.replies![0],from:'10.0.12.0',type:'unreachable-net',ttl:254});
 const ok=rt.ping(b,a.id,'2.2.2.2');const last=ok.replies!.at(-1)!;assert.equal(last.type,'echo-reply');assert.equal(last.ttl,254);assert.equal(last.from,'2.2.2.2');
 const echo=ok.events.find(e=>e.action==='receive'&&e.headers?.some(h=>h.layer==='ICMP'))!;assert.ok(echo.headers!.some(h=>h.layer==='IPv4'&&h.fields.some(([k])=>k==='TTL')));
 const tr=rt.traceroute(b,a.id,'2.2.2.2');assert.deepEqual(tr.hops!.map(h=>h.from),['192.168.1.1','2.2.2.2']);assert.equal(tr.hops![0].rtts.length,3);
 // every frame that leaves on a cable names nextDevice, and arrivals name lastDevice
 assert.ok(ok.events.filter(e=>e.cable).every(e=>e.nextDevice));
 assert.ok(ok.events.filter(e=>e.action==='receive'&&e.fromPort).every(e=>e.lastDevice));
 assert.ok(ok.events.filter(e=>e.kind==='ARP'&&e.cable).every(e=>e.headers!.some(h=>h.layer==='ARP')&&e.headers![0].fields.some(([k,v])=>k==='EtherType'&&v.startsWith('0x0806'))));
});

test('STP disabled per VLAN: a loop causes a bounded broadcast storm with MAC flapping; bpduguard err-disables',()=>{
 const b=blank(),t=trunk(10),S=(name:string)=>dev(b,'switch',name,{portProfiles:{Cu1:access(10),Cu2:t,Cu3:t},net:{stp:{disabledVlans:[10]}}});
 const s1=S('S1'),s2=S('S2'),s3=S('S3');wire(b,s1,'Cu2',s2,'Cu2');wire(b,s2,'Cu3',s3,'Cu3');wire(b,s3,'Cu2',s1,'Cu3');
 const a=pc(b,'PC1','10.0.10.11'),z=pc(b,'PC2','10.0.10.12');wire(b,a,'Cu1',s2,'Cu1');wire(b,z,'Cu1',s3,'Cu1');
 const rt=createNetRuntime();assert.equal(rt.stp(b).ports.filter(p=>p.vlan===10&&p.state==='blocking').length,0);
 const t0=performance.now(),r=rt.ping(b,a.id,'10.0.10.12',{count:1});assert.ok(performance.now()-t0<budget(500));
 assert.equal(r.ok,false);assert.equal(r.reason,'broadcast storm: frames loop forever without STP');
 assert.ok(r.events.filter(e=>e.action==='flood').length>=100&&r.events.length<1500,String(r.events.length));
 assert.ok(r.events.some(e=>/MACFLAP/.test(e.summary)));
 for(const d of [s1,s2,s3])d.net!.stp!.disabledVlans=[];assert.equal(createNetRuntime().ping(b,a.id,'10.0.10.12').ok,true);
 // portfast on an edge port keeps forwarding; bpduguard facing a switch err-disables
 s2.net!.ifaces={Cu1:{portfast:true,bpduguard:true},Cu2:{bpduguard:true}};
 assert.equal(rt.ping(b,a.id,'10.0.10.12').ok,true);
 assert.equal(rt.ipBrief(b,s2.id).find(x=>x.iface==='GigabitEthernet1/0/2')!.status,'down');
 assert.ok(rt.stp(b).ports.some(p=>p.device===s2.id&&p.port==='Cu2'&&p.state==='disabled'));
});

test('engine-protocols-4: `ip ospf network point-to-point` (IOS / EOS) is accepted, saved, and a /30 link with it on both ends holds no DR/BDR election',async()=>{
 const K=await import('./net-v45-kit.ts'),S=await import('./scenario-net-kit.ts');
 const L=K.newLab();K.rtr(L,'R1');K.rtr(L,'R2');K.wire(L,'R1','Cu1','R2','Cu1','10.0.12.0');
 for(const [id,rid] of [['r1','1.1.1.1'],['r2','2.2.2.2']])K.ospf(L,id,rid,[['10.0.12.0','0.0.0.3']]);
 const roles=()=>L.rt.ospfNeighbors(L.b,'r1').map(x=>`${x.state}/${x.role}`);assert.deepEqual(roles(),['FULL/DR'],'broadcast /30: DR/BDR elected');
 const ifn=S.ifn(L,'r1','Cu1');S.cli(L,'r1',['configure terminal',`interface ${ifn}`,'ip ospf network point-to-point','end']);
 assert.deepEqual(roles(),['FULL/-'],'one end only: R1 is point-to-point, so it lists no DR role (B5)');assert.deepEqual(L.rt.ospfNeighbors(L.b,'r2').map(x=>`${x.state}/${x.role}`),['FULL/BDR'],'R2 stays broadcast and still elects (the mismatch: tests/backlog-b5.test.ts)');
 S.cli(L,'r2',['configure terminal',`interface ${S.ifn(L,'r2','Cu1')}`,'ip ospf network point-to-point','end']);
 assert.deepEqual(roles(),['FULL/-'],'both ends point-to-point: no DR/BDR');assert.deepEqual(L.rt.ospfNeighbors(L.b,'r2').map(x=>`${x.state}/${x.role}`),['FULL/-']);
 assert.match(S.cli(L,'r1',['show running-config']),/\ninterface GigabitEthernet0\/0\/0\n( [^\n]*\n)* ip ospf network point-to-point\n/);
 assert.match(S.cli(L,'r1',[`show ip ospf interface ${ifn}`]),/Network Type POINT_TO_POINT/);
 S.cli(L,'r1',['configure terminal',`interface ${ifn}`,'no ip ospf network','end']);assert.deepEqual(roles(),['FULL/DR'],'no ip ospf network: back to broadcast');
 /* EOS spells it the same way */
 const E=S.newLab();S.place(E,'switch','A1','arista-720xp-48zc2' as never);S.cli(E,'a1',['enable','configure terminal','interface Ethernet1','no switchport','ip address 10.9.9.1/30','ip ospf network point-to-point','end']);
 assert.match(S.cli(E,'a1',['enable','show running-config']),/ip ospf network point-to-point/);});
