import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank,make,type Board,type Device,type Cable} from '../src/board.ts';
import {metaPodPreset} from '../src/presets.ts';
import {createNetRuntime,etherChannels,ospfInterfaces,ospfDatabase,bgpNeighbors} from '../src/net/engine.ts';
import {simulateTraffic} from '../src/net/traffic.ts';

let n=0;
const dev=(b:Board,kind:Device['kind'],name:string,extra:Partial<Device>={}):Device=>{const d={...make(kind,n++),id:`${kind}-${name}`,name,...extra};b.devices.push(d);return d;};
const wire=(b:Board,x:Device,p:string,y:Device,q:string)=>{const c:Cable={id:`c${b.cables.length+1}`,a:{device:x.id,port:p},b:{device:y.id,port:q},media:'copper',type:'cat6-ethernet'};b.cables.push(c);return c;};
const pc=(b:Board,name:string,ip:string,gw?:string)=>dev(b,'workstation',name,{net:{host:{mode:'static',ip,mask:'255.255.255.0',gateway:gw}}});
const M24='255.255.255.0';

test('DHCP relay via CLI-style net.helpers keyed Vlan10 / slot',()=>{
 const b=blank(),sw=dev(b,'switch','L3',{portProfiles:{Cu1:{mode:'access',vlan:10}},net:{ipRouting:true,svis:{'10':{ip:'10.0.10.1',mask:M24}},ifaces:{Cu4:{routed:true,ip:'10.0.99.2',mask:M24}},helpers:{Vlan10:['10.0.99.1']}}});
 const r=dev(b,'router','DHCPSRV',{net:{ifaces:{Cu1:{ip:'10.0.99.1',mask:M24}},routes:[{prefix:'10.0.10.0',mask:M24,nextHop:'10.0.99.2'}],dhcpPools:[{name:'V10',network:'10.0.10.0',mask:M24,gateway:'10.0.10.1',excluded:['10.0.10.1']}]}});
 const h=dev(b,'workstation','PC',{net:{host:{mode:'dhcp'}}});wire(b,h,'Cu1',sw,'Cu1');wire(b,sw,'Cu4',r,'Cu1');
 const res=createNetRuntime().dhcpRenew(b,h.id);assert.equal(res.result.ok,true,res.result.output.join('\n'));assert.equal(res.board.devices.find(d=>d.id===h.id)!.net!.lease!.ip,'10.0.10.2');
 sw.net!.helpers={Cu1:['10.0.99.1']};assert.equal(createNetRuntime().dhcpRenew(b,h.id).result.ok,false,'helper on the wrong interface does nothing');
});

test('vendor flavors: FBOSS/Junos route without ip routing; Junos routed port learns no MACs; TTL 64; FBOSS ARP has no self entries',()=>{
 const b=blank(),jx=dev(b,'switch','JNP',{modelKey:'ex4300-48p',portProfiles:{Cu1:{mode:'access',vlan:10}},net:{svis:{'10':{ip:'10.0.10.1',mask:M24}},ifaces:{Cu2:{ip:'10.0.20.1',mask:M24}}}});
 const a=pc(b,'A','10.0.10.11','10.0.10.1'),z=pc(b,'Z','10.0.20.11','10.0.20.1');wire(b,a,'Cu1',jx,'Cu1');wire(b,z,'Cu1',jx,'Cu2');
 const rt=createNetRuntime();rt.ping(b,a.id,'10.0.20.11');const p=rt.ping(b,a.id,'10.0.20.11');assert.equal(p.ok,true,p.output.join('\n'));
 assert.ok(rt.macTable(b,jx.id).every(m=>m.port!=='Gi1/0/2'&&!/1\/0\/2$/.test(m.port)));
 assert.equal(rt.ping(b,a.id,'10.0.10.1').replies![0].ttl,64);
 const pod=metaPodPreset(),rsw=pod.devices.find(d=>d.name.startsWith('rsw001'))!,srv=pod.devices.find(d=>d.name.startsWith('twshared101'))!;
 delete rsw.net!.ipRouting;const r2=createNetRuntime();assert.ok(r2.ping(pod,srv.id,'10.2.1.13',{count:3}).replies!.some(x=>x.type==='echo-reply'));
 assert.ok(r2.arp(pod,rsw.id).every(e=>e.type!=='self'));
});

function pair(modeA:string,modeB:string){
 const b=blank(),t={mode:'trunk' as const,allowed:[10]};const cg=(m:string)=>({channelGroup:{id:1,mode:m as 'active'}});
 const s1=dev(b,'switch','S1',{portProfiles:{Cu1:{mode:'access',vlan:10},Cu3:t,Cu4:t},net:{ifaces:{Cu3:cg(modeA),Cu4:cg(modeA)}}}),s2=dev(b,'switch','S2',{portProfiles:{Cu1:{mode:'access',vlan:10},Cu3:t,Cu4:t},net:{ifaces:{Cu3:cg(modeB),Cu4:cg(modeB)}}});
 wire(b,s1,'Cu3',s2,'Cu3');wire(b,s1,'Cu4',s2,'Cu4');const a=pc(b,'A','10.0.10.1'),z=pc(b,'Z','10.0.10.2');wire(b,a,'Cu1',s1,'Cu1');wire(b,z,'Cu1',s2,'Cu1');return {b,s1,s2,a,z};}

test('EtherChannel: LACP active/active bundles (one STP port, 2G capacity); passive/passive stays individual; on vs active suspends',()=>{
 let {b,s1,a,z}=pair('active','active');const rt=createNetRuntime();
 const ec=etherChannels(b,s1.id);assert.equal(ec[0].protocol,'LACP');assert.equal(ec[0].up,true);assert.deepEqual(ec[0].members.map(m=>m.state),['P','P']);
 assert.equal(rt.stp(b).ports.filter(p=>p.vlan===10&&p.state==='blocking').length,0);assert.equal(rt.stp(b).ports.filter(p=>p.device===s1.id&&p.vlan===10&&p.role!=='designated').length+rt.stp(b).ports.filter(p=>p.device===s1.id&&p.vlan===10).length,3);
 assert.equal(rt.ping(b,a.id,'10.0.10.2').ok,true);
 s1.portProfiles!.Cu2={mode:'access',vlan:10};const s2b=b.devices.find(d=>d.name==='S2')!;s2b.portProfiles!.Cu2={mode:'access',vlan:10};
 const a2=pc(b,'A2','10.0.10.3'),z2=pc(b,'Z2','10.0.10.4');wire(b,a2,'Cu1',s1,'Cu2');wire(b,z2,'Cu1',s2b,'Cu2');
 // per-flow hashing: each flow rides one 1G member, so the 2G bundle is used by many flows (L3/L4 hash), not by one
 const many=Array.from({length:8},(_,i)=>({id:'u'+i,src:i%2?a2.id:a.id,dst:i%2?z2.id:z.id,proto:'udp' as const,dport:5000+i,rateMbps:200}));
 const tr=simulateTraffic(b,many);const tot=tr.flows.reduce((t,f)=>t+f.deliveredMbps,0);assert.ok(tr.flows.every(f=>f.ok)&&tot>1000,`${tot} Mb/s over the bundle: ${JSON.stringify(tr.flows.map(f=>[f.lossPct,f.reason]))}`);
 const one=simulateTraffic(b,[{id:'e',src:a.id,dst:z.id,proto:'udp',rateMbps:1800}]).flows[0];assert.ok(one.deliveredMbps<=1000.5,'a single flow is capped at one member');
 ({b,s1}=pair('passive','passive'));assert.deepEqual(etherChannels(b,s1.id)[0].members.map(m=>m.state),['I','I']);assert.equal(createNetRuntime().stp(b).ports.filter(p=>p.vlan===10&&p.state==='blocking').length,1);
 ({b,s1}=pair('on','active'));assert.deepEqual(etherChannels(b,s1.id)[0].members.map(m=>m.state),['s','s']);assert.equal(etherChannels(b,s1.id)[0].up,false);
 ({b,s1}=pair('on','on'));assert.equal(etherChannels(b,s1.id)[0].protocol,'none');assert.equal(etherChannels(b,s1.id)[0].up,true);
});

function ospf4(){const b=blank(),sw=dev(b,'switch','SW');const rs=[1,2,3,4].map(i=>{const r=dev(b,'router','R'+i,{net:{ospf:{pid:1,routerId:`${i}.${i}.${i}.${i}`,networks:[{net:'10.0.0.0',wildcard:'0.0.0.255',area:0}]},ifaces:{Cu1:{ip:`10.0.0.${i}`,mask:M24}}}});wire(b,r,'Cu1',sw,'Cu'+i);return r;});return {b,rs};}

test('OSPF interface table + LSDB; syslog on link down, adjacency loss, config change, native VLAN mismatch',()=>{
 const {b,rs}=ospf4(),rt=createNetRuntime();
 const oi=ospfInterfaces(b,rs[3].id)[0];assert.equal(oi.state,'DR');assert.deepEqual(oi.neighbors,{full:3,total:3});assert.equal(oi.ipCidr,'10.0.0.4/24');assert.equal(oi.helloS,10);
 assert.equal(ospfInterfaces(b,rs[0].id)[0].state,'DROTHER');assert.deepEqual(ospfInterfaces(b,rs[0].id)[0].neighbors,{full:2,total:3});
 const db=ospfDatabase(b,rs[0].id);assert.equal(db.filter(l=>l.type==='router').length,4);assert.deepEqual(db.filter(l=>l.type==='network').map(l=>[l.linkId,l.advRouter]),[['10.0.0.4','4.4.4.4']]);
 rt.logs(b,rs[0].id);rs[0].disabled=['Cu1'];const lg=rt.logs(b,rs[0].id);
 assert.ok(lg.some(l=>/^\*?[A-Z][a-z]{2} [ \d]\d \d\d:\d\d:\d\d\.\d{3}: %LINK-5-CHANGED: Interface GigabitEthernet0\/0\/0, changed state to administratively down$/.test(l)),lg.join('\n'));
 assert.ok(lg.some(l=>/%OSPF-5-ADJCHG: Process 1, Nbr 4\.4\.4\.4 on GigabitEthernet0\/0\/0 from FULL to DOWN, Neighbor Down: Interface down or detached/.test(l)));
 rs[1].net!.ospf!.networks=[];assert.ok(rt.logs(b,rs[1].id).some(l=>/%SYS-5-CONFIG_I/.test(l)));
 assert.ok(rt.logs(b,rs[3].id).some(l=>/Nbr 2\.2\.2\.2 .*FULL to DOWN, Neighbor Down: Dead timer expired/.test(l)));
 const b2=blank(),t=(nv:number)=>({Cu4:{nativeVlan:nv}}),s1=dev(b2,'switch','A',{portProfiles:{Cu4:{mode:'trunk',allowed:[1,99]}},net:{ifaces:t(1)}}),s2=dev(b2,'switch','B',{portProfiles:{Cu4:{mode:'trunk',allowed:[1,99]}},net:{ifaces:t(99)}});wire(b2,s1,'Cu4',s2,'Cu4');
 const l2=createNetRuntime().logs(b2,s1.id);assert.ok(l2.some(l=>/%CDP-4-NATIVE_VLAN_MISMATCH: Native VLAN mismatch discovered on Gi1\/0\/4 \(1\), with B Gi1\/0\/4 \(99\)\./.test(l)),l2.join('\n'));assert.ok(l2.some(l=>/%SPANTREE-2-BLOCK_PVID_LOCAL/.test(l)));
});

test('BGP neighbors on the pod expose peer router-id and consistent prefix counts; STP port ids; route ages tick',()=>{
 const b=metaPodPreset(),f=(p:string)=>b.devices.find(d=>d.name.startsWith(p))!,rsw=f('rsw001'),fsw=f('fsw001');
 const nb=bgpNeighbors(b,rsw.id);assert.equal(nb.length,4);assert.ok(nb.every(x=>x.state==='Established'));assert.deepEqual(nb.map(x=>x.peerRouterId).sort(),['10.255.0.1','10.255.0.2','10.255.0.3','10.255.0.4']);
 const mine=nb.find(x=>x.peerRouterId==='10.255.0.1')!,theirs=bgpNeighbors(b,fsw.id).find(x=>x.peerRouterId==='10.255.1.1')!;
 assert.equal(mine.pfxRcd,theirs.pfxSent);assert.equal(mine.pfxSent,theirs.pfxRcd);assert.ok(mine.pfxRcd>=1);
 const rt=createNetRuntime();const a0=rt.routes(b,rsw.id)[0].age!;rt.ping(b,f('twshared101').id,'10.2.1.13',{count:3});assert.ok(rt.routes(b,rsw.id)[0].age!>a0);
 const lan=blank(),s=dev(lan,'switch','S'),h=pc(lan,'H','10.0.0.1');wire(lan,h,'Cu1',s,'Cu3');assert.equal(rt.stp(lan).ports.find(p=>p.device===s.id)!.portId,'128.3');
});

function natLab(){const b=blank(),a=pc(b,'PC1','192.168.1.10','192.168.1.1');
 const r1=dev(b,'router','EDGE',{net:{ifaces:{Cu1:{ip:'203.0.113.1',mask:'255.255.255.252',nat:'outside'},Cu2:{ip:'192.168.1.1',mask:M24,nat:'inside'}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'203.0.113.2'}]}});
 const isp=dev(b,'router','ISP',{net:{ifaces:{Cu1:{ip:'203.0.113.2',mask:'255.255.255.252'},Cu2:{ip:'8.8.8.1',mask:M24}}}});const web=dev(b,'server','WEB',{net:{host:{mode:'static',ip:'8.8.8.8',mask:M24,gateway:'8.8.8.1'}}});
 wire(b,a,'Cu1',r1,'Cu2');wire(b,r1,'Cu1',isp,'Cu1');wire(b,isp,'Cu2',web,'Cu2');return {b,a,r1,isp,web};}

test('ACLs: extended deny with hit counters, admin-prohibited replies, traffic denial; implicit deny',()=>{
 const {b,a,r1,web}=natLab();r1.net!.ifaces!.Cu1.nat=undefined;r1.net!.ifaces!.Cu2.nat=undefined;(b.devices.find(d=>d.name==='ISP')!.net!.routes=[{prefix:'192.168.1.0',mask:M24,nextHop:'203.0.113.1'}]);
 const rt=createNetRuntime();rt.ping(b,a.id,'8.8.8.8');assert.equal(rt.ping(b,a.id,'8.8.8.8').ok,true);
 r1.net!.acls={'101':{type:'extended',rules:[{seq:10,action:'deny',proto:'icmp',src:'host 192.168.1.10',dst:'any'},{seq:20,action:'permit',proto:'ip',src:'any',dst:'any'}]}};r1.net!.ifaces!.Cu2.aclIn='101';
 const p=rt.ping(b,a.id,'8.8.8.8');assert.equal(p.ok,false);assert.match(p.output.join('\n'),/Reply from 192\.168\.1\.1: Communication administratively prohibited\./);assert.equal(p.replies![0].type,'admin-prohibited');
 assert.ok(p.events.some(e=>e.reason==='denied by ACL 101 line 10 on Gi0/0/1 in'),p.events.map(e=>e.reason).filter(Boolean).join('\n'));
 assert.equal(rt.aclHits(b,r1.id).find(h=>h.seq===10)!.hits,4);
 const tr=simulateTraffic(b,[{id:'w',src:a.id,dst:web.id,proto:'tcp',dport:443,rateMbps:10},{id:'i',src:a.id,dst:web.id,proto:'icmp',rateMbps:1}]);
 assert.equal(tr.flows[0].ok,true);assert.equal(tr.flows[1].ok,false);assert.match(tr.flows[1].reason!,/denied by ACL 101 line 10/);
 r1.net!.acls={'5':{type:'standard',rules:[{seq:10,action:'permit',src:'10.9.9.0',srcWild:'0.0.0.255'}]}};r1.net!.ifaces!.Cu2.aclIn='5';
 assert.ok(rt.ping(b,a.id,'8.8.8.8').events.some(e=>e.reason==='denied by ACL 5 implicit deny on Gi0/0/1 in'));
});

test('NAT overload (PAT) translates inside hosts to the outside interface; translations table; NAT headers',()=>{
 const {b,a,r1}=natLab(),rt=createNetRuntime();
 assert.equal(rt.ping(b,a.id,'8.8.8.8').ok,false,'ISP has no route back to 192.168.1.0/24 without NAT');
 r1.net!.acls={'1':{type:'standard',rules:[{seq:10,action:'permit',src:'192.168.1.0',srcWild:'0.0.0.255'}]}};r1.net!.nat={overload:{acl:'1',iface:'Cu1'}};
 rt.ping(b,a.id,'8.8.8.8');const p=rt.ping(b,a.id,'8.8.8.8');assert.equal(p.replies!.filter(r=>r.type==='echo-reply').length,4,p.output.join('\n'));
 const t=rt.natTranslations(b,r1.id);assert.equal(t.length,1);assert.match(t[0].insideGlobal,/^203\.0\.113\.1:\d+$/);assert.match(t[0].insideLocal,/^192\.168\.1\.10:/);assert.match(t[0].outsideGlobal,/^8\.8\.8\.8:/);
 const ev=p.events.find(e=>e.headers?.[0]?.layer==='NAT')!;assert.deepEqual(ev.headers![0].fields.slice(0,2),[['Inside local','192.168.1.10'],['Inside global','203.0.113.1']]);
 r1.net!.nat={static:[{inside:'192.168.1.10',outside:'203.0.113.5'}]};const s=createNetRuntime();s.ping(b,a.id,'8.8.8.8');
 assert.ok(s.ping(b,a.id,'8.8.8.8').events.some(e=>/inside global 203\.0\.113\.5/.test(e.summary)));
});

test('port-security: unknown MAC beyond max err-disables the port with a PSECURE log',()=>{
 const b=blank(),sw=dev(b,'switch','SW',{portProfiles:{Cu1:{mode:'access',vlan:10},Cu2:{mode:'access',vlan:10}},net:{ifaces:{Cu1:{portSecurity:{max:1,violation:'shutdown',macs:['02:00:00:00:00:01']}}}}});
 const a=pc(b,'A','10.0.0.1'),z=pc(b,'Z','10.0.0.2');wire(b,a,'Cu1',sw,'Cu1');wire(b,z,'Cu1',sw,'Cu2');
 const rt=createNetRuntime(),p=rt.ping(b,a.id,'10.0.0.2');assert.equal(p.ok,false);
 assert.ok(rt.logs(b,sw.id).some(l=>/%PORT_SECURITY-2-PSECURE_VIOLATION: Security violation occurred, caused by MAC address .* on port GigabitEthernet1\/0\/1\./.test(l)));
 assert.equal(rt.ipBrief(b,sw.id).find(r=>r.iface==='GigabitEthernet1/0/1')!.status,'down');assert.equal(rt.portSecurity(b,sw.id)[0].errDisabled,true);
 sw.net!.ifaces!.Cu1.portSecurity={max:2,violation:'restrict'};const r2=createNetRuntime();assert.equal(r2.ping(b,a.id,'10.0.0.2').ok,true);
});
