import {budget} from './timing.ts';
import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank,make,type Board,type Device,type Cable} from '../src/board.ts';
import {metaPodPreset,campusPreset} from '../src/presets.ts';
import {diagnose,type Finding} from '../src/net/doctor.ts';
import {createNetRuntime} from '../src/net/engine.ts';

let n=0;
const dev=(b:Board,kind:Device['kind'],name:string,extra:Partial<Device>={}):Device=>{const d={...make(kind,n++),id:`${kind}-${name}`,name,...extra};b.devices.push(d);return d;};
const wire=(b:Board,x:Device,p:string,y:Device,q:string)=>{const c:Cable={id:`c${b.cables.length+1}`,a:{device:x.id,port:p},b:{device:y.id,port:q},media:'copper',type:'cat6-ethernet'};b.cables.push(c);return c;};
const pc=(b:Board,name:string,ip:string,gw?:string,mask='255.255.255.0')=>dev(b,'workstation',name,{net:{host:{mode:'static',ip,mask,gateway:gw}}});
const M='255.255.255.0',acc=(v:number)=>({mode:'access' as const,vlan:v}),tr=(...v:number[])=>({mode:'trunk' as const,allowed:v});
/** Assert a finding with this id prefix exists, carries a fix, and that applying the fix removes it. */
function fixes(b:Board,prefix:string,o:{rt?:ReturnType<typeof createNetRuntime>}={}):Finding{
 const d=diagnose(b,o),f=d.findings.find(x=>x.id.startsWith(prefix));assert.ok(f,`no ${prefix} finding in: ${d.findings.map(x=>x.id).join(', ')}`);
 assert.ok(f.title&&f.detail&&f.devices,'finding text');assert.ok(f.fix,`${f.id} has no fix`);
 const before=JSON.stringify(b),b2=f.fix!.apply(b);assert.equal(JSON.stringify(b),before,'fix.apply must be pure');
 assert.ok(!diagnose(b2,o).findings.some(x=>x.id===f.id),`${f.id} still present after fix "${f.fix!.label}"`);return f;}
const has=(b:Board,prefix:string)=>diagnose(b).findings.find(x=>x.id.startsWith(prefix));

function lan(){const b=blank(),sw=dev(b,'switch','SW',{portProfiles:{Cu1:acc(10),Cu2:acc(10)}});const a=pc(b,'A','10.0.10.11'),z=pc(b,'Z','10.0.10.12');wire(b,a,'Cu1',sw,'Cu1');wire(b,z,'Cu1',sw,'Cu2');return {b,sw,a,z};}
function roas(){const b=blank(),sw=dev(b,'switch','SW',{portProfiles:{Cu1:acc(10),Cu2:acc(20),Cu4:tr(10,20)}});
 const r=dev(b,'router','R1',{net:{ifaces:{Cu1:{sub:{'10':{vlan:10,ip:'10.0.10.1',mask:M},'20':{vlan:20,ip:'10.0.20.1',mask:M}}}}}});
 const a=pc(b,'A','10.0.10.11','10.0.10.1'),z=pc(b,'Z','10.0.20.11','10.0.20.1');wire(b,a,'Cu1',sw,'Cu1');wire(b,z,'Cu1',sw,'Cu2');wire(b,r,'Cu1',sw,'Cu4');return {b,sw,r,a,z};}

test('healthy lab scores 100 with no errors; summary text',()=>{const {b}=roas(),d=diagnose(b);assert.equal(d.findings.filter(f=>f.severity!=='tip').length,0,d.findings.map(f=>f.id).join());assert.ok(d.score>=95);});
test('physical: admin-down port and powered-off device',()=>{let {b,sw}=lan();sw.disabled=['Cu2'];const f=fixes(b,'phys:down');assert.match(f.title,/administratively down/);assert.deepEqual(f.fix!.cli![0].lines.slice(1,3),['interface GigabitEthernet1/0/2',' no shutdown']);
 ({b}=lan());b.devices.find(d=>d.name==='Z')!.power=false;assert.match(fixes(b,'phys:down').title,/powered off/);});
test('physical: speed/duplex mismatch',()=>{const {b,sw}=lan();const z=b.devices.find(d=>d.name==='Z')!;sw.net={ifaces:{Cu2:{speed:'100',duplex:'full'}}};z.net!.ifaces={Cu1:{speed:'100',duplex:'half'}};fixes(b,'phys:speed-duplex');});
test('L3: duplicate IP, missing gateway, gateway off-subnet, host/gateway mask mismatch',()=>{
 let {b,a,z}=roas();b.devices.find(d=>d.name==='Z')!.net!.host!.ip='10.0.10.11';z.portProfiles;b.devices.find(d=>d.name==='SW')!.portProfiles!.Cu2=acc(10);b.devices.find(d=>d.name==='Z')!.net!.host!.gateway='10.0.10.1';fixes(b,'l3:dup-ip');void a;
 ({b}=roas());delete b.devices.find(d=>d.name==='A')!.net!.host!.gateway;fixes(b,'l3:no-gw');
 ({b}=roas());b.devices.find(d=>d.name==='A')!.net!.host!.gateway='10.0.20.1';fixes(b,'l3:gw-off-subnet');
 ({b}=roas());b.devices.find(d=>d.name==='A')!.net!.host!.mask='255.255.0.0';fixes(b,'l3:mask');});
test('L3: mask mismatch across a routed link; overlapping interfaces; unreachable static next hop',()=>{
 const b=blank(),r1=dev(b,'router','R1',{net:{ifaces:{Cu1:{ip:'10.0.0.1',mask:M}}}}),r2=dev(b,'router','R2',{net:{ifaces:{Cu1:{ip:'10.0.0.2',mask:'255.255.255.128'}}}});wire(b,r1,'Cu1',r2,'Cu1');fixes(b,'l3:link-mask');
 r1.net!.ifaces!.Cu2={ip:'10.0.0.130',mask:'255.255.255.128'};assert.ok(has(b,'l3:overlap'));
 r2.net!.routes=[{prefix:'172.16.0.0',mask:M,nextHop:'192.0.2.1'}];assert.ok(has(b,'l3:static-nh'));});
test('L2: VLAN missing from VLAN database; trunk allowed list on the path; native mismatch; trunk/access mismatch',()=>{
 let {b,sw}=lan();sw.net={vlans:{'20':'x'},vlansRemoved:[10]} as never;fixes(b,'l2:vlan-db'); /* access VLAN 10 deleted with `no vlan 10` (assignment alone auto-creates it) */
 const mk=()=>{const b=blank(),s1=dev(b,'switch','S1',{portProfiles:{Cu1:acc(10),Cu4:tr(10,20)}}),s2=dev(b,'switch','S2',{portProfiles:{Cu1:acc(10),Cu4:tr(10,20)}});wire(b,s1,'Cu4',s2,'Cu4');const a=pc(b,'A','10.0.10.11'),z=pc(b,'Z','10.0.10.12');wire(b,a,'Cu1',s1,'Cu1');wire(b,z,'Cu1',s2,'Cu1');return {b,s1,s2};};
 let m=mk();m.s2.portProfiles!.Cu4=tr(20);fixes(m.b,'l2:trunk-allowed');
 m=mk();m.s2.net={ifaces:{Cu4:{nativeVlan:99}}};fixes(m.b,'l2:native');
 m=mk();m.s2.portProfiles!.Cu4=acc(10);fixes(m.b,'l2:mode');void b;});
test('L3 switch: SVIs without ip routing; inter-VLAN hosts with no router',()=>{
 const {b,sw}=roas();b.devices=b.devices.filter(d=>d.kind!=='router');b.cables=b.cables.filter(c=>!c.a.device.startsWith('router')&&!c.b.device.startsWith('router'));assert.ok(has(b,'l3:no-router'));
 sw.net={svis:{'10':{ip:'10.0.10.1',mask:M},'20':{ip:'10.0.20.1',mask:M}}};fixes(b,'l3:svi-no-routing');});
function ospf3(){const b=blank(),o=(rid:string)=>({pid:1,routerId:rid,networks:[{net:'10.0.0.0',wildcard:'0.255.255.255',area:0}]});
 const r1=dev(b,'router','R1',{net:{ospf:o('1.1.1.1'),ifaces:{Cu1:{ip:'10.0.12.1',mask:M},Cu2:{ip:'10.1.1.1',mask:M}}}}),r2=dev(b,'router','R2',{net:{ospf:o('2.2.2.2'),ifaces:{Cu1:{ip:'10.0.12.2',mask:M},Cu2:{ip:'10.2.2.1',mask:M}}}});
 wire(b,r1,'Cu1',r2,'Cu1');const a=pc(b,'A','10.1.1.10','10.1.1.1'),z=pc(b,'Z','10.2.2.10','10.2.2.1');wire(b,a,'Cu1',r1,'Cu2');wire(b,z,'Cu1',r2,'Cu2');return {b,r1,r2};}
test('OSPF: area mismatch, passive interface towards a neighbour, network statement matching nothing',()=>{
 let {b,r2}=ospf3();assert.equal(diagnose(b).findings.filter(f=>f.severity==='error').length,0);
 r2.net!.ospf!.networks=[{net:'10.0.0.0',wildcard:'0.255.255.255',area:1}];fixes(b,'l3:ospf-area');
 ({b,r2}=ospf3());r2.net!.ospf!.passive=['Cu1'];fixes(b,'l3:ospf-passive');
 r2.net!.ospf!.networks.push({net:'192.168.9.0',wildcard:'0.0.0.255',area:0});assert.ok(has(b,'l3:ospf-net'));});
test('missing return route is found and the suggested static route fixes it',()=>{
 const b=blank(),a=pc(b,'A','192.168.1.10','192.168.1.1'),s=pc(b,'S','192.168.3.10','192.168.3.1');
 const r1=dev(b,'router','R1',{net:{ifaces:{Cu1:{ip:'192.168.1.1',mask:M},Cu2:{ip:'10.0.12.1',mask:'255.255.255.252'}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'10.0.12.2'}]}});
 const r2=dev(b,'router','R2',{net:{ifaces:{Cu1:{ip:'10.0.12.2',mask:'255.255.255.252'},Cu2:{ip:'192.168.3.1',mask:M}}}});
 wire(b,a,'Cu1',r1,'Cu1');wire(b,r1,'Cu2',r2,'Cu1');wire(b,r2,'Cu2',s,'Cu1');
 const f=fixes(b,'l3:return-route');assert.deepEqual(f.fix!.cli![0].lines[1],'ip route 192.168.1.0 255.255.255.0 10.0.12.1');});
test('DHCP: client with no pool gets an ip helper fix; pool gateway not an interface',()=>{
 const b=blank(),sw=dev(b,'switch','L3',{portProfiles:{Cu1:acc(10)},net:{ipRouting:true,svis:{'10':{ip:'10.0.10.1',mask:M}},ifaces:{Cu4:{routed:true,ip:'10.0.99.2',mask:M}}}});
 const srv=dev(b,'router','DHCP',{net:{ifaces:{Cu1:{ip:'10.0.99.1',mask:M}},routes:[{prefix:'10.0.10.0',mask:M,nextHop:'10.0.99.2'}],dhcpPools:[{name:'V10',network:'10.0.10.0',mask:M,gateway:'10.0.10.1'}]}});
 const h=dev(b,'workstation','PC',{net:{host:{mode:'dhcp'}}});wire(b,h,'Cu1',sw,'Cu1');wire(b,sw,'Cu4',srv,'Cu1');
 const f=fixes(b,'svc:dhcp-none');assert.deepEqual(f.fix!.cli![0].lines.slice(1,3),['interface Vlan10',' ip helper-address 10.0.99.1']);
 assert.equal(createNetRuntime().dhcpRenew(f.fix!.apply(b),h.id).result.ok,true,'fix really makes DHCP work');
 sw.net!.dhcpPools=[{name:'P',network:'10.0.10.0',mask:M,gateway:'10.0.10.254'}];fixes(b,'svc:pool-gw');});
test('security: ACL applied but undefined, deny-only ACL, NAT without inside/outside marks, BPDU guard err-disable',()=>{
 let {b,r}=roas();r.net!.ifaces!.Cu1.aclIn='BLOCK';fixes(b,'sec:acl-undefined');
 r.net!.acls={'BLOCK':{type:'extended',rules:[{seq:10,action:'deny',proto:'icmp',src:'any',dst:'any'}]}};fixes(b,'sec:acl-deny-all');
 const b2=blank(),e=dev(b2,'router','EDGE',{net:{ifaces:{Cu1:{ip:'203.0.113.1',mask:'255.255.255.252'},Cu2:{ip:'192.168.1.1',mask:M}},acls:{'1':{type:'standard',rules:[{seq:10,action:'permit',src:'192.168.1.0',srcWild:'0.0.0.255'}]}},nat:{overload:{acl:'1',iface:'Cu1'}}}});void e;fixes(b2,'sec:nat-marks');
 const l=lan();l.sw.net={ifaces:{Cu3:{bpduguard:true}}};const s2=dev(l.b,'switch','S2');wire(l.b,l.sw,'Cu3',s2,'Cu3');fixes(l.b,'sec:bpduguard');void b;});
test('STP: root on an access switch gets a priority fix; loop with STP disabled; EtherChannel suspended',()=>{
 const b=blank(),core=dev(b,'switch','CORE',{portProfiles:{Cu1:tr(10),Cu2:tr(10),Cu3:tr(10)}}),A1=dev(b,'switch','ACC1',{portProfiles:{Cu1:acc(10),Cu4:tr(10)}}),A2=dev(b,'switch','ACC2',{portProfiles:{Cu1:acc(10),Cu4:tr(10)}}),A3=dev(b,'switch','ACC3',{portProfiles:{Cu1:acc(10),Cu4:tr(10)}});
 [A1,A2,A3].forEach((a,i)=>{wire(b,core,'Cu'+(i+1),a,'Cu4');wire(b,pc(b,'H'+i,`10.0.10.${i+1}`),'Cu1',a,'Cu1');});
 const root=diagnose(b).findings.find(f=>f.id.startsWith('design:stp-root'));
 if(root){const f=fixes(b,'design:stp-root');assert.match(f.fix!.label,/CORE/);}else{const st=createNetRuntime().stp(b).rootBridge[10];assert.equal(st,core.id,'when no tip, CORE must already be root');}
 const t=tr(10),S=(nm:string)=>dev(b,'switch',nm,{portProfiles:{Cu2:t,Cu3:t},net:{stp:{disabledVlans:[10]}}});const x=S('X1'),y=S('X2'),z=S('X3');wire(b,x,'Cu2',y,'Cu2');wire(b,y,'Cu3',z,'Cu3');wire(b,z,'Cu2',x,'Cu3');fixes(b,'l2:stp-off-loop');
 const e=blank(),cg=(m:string)=>({channelGroup:{id:1,mode:m as 'on'}}),p1=dev(e,'switch','P1',{portProfiles:{Cu3:t,Cu4:t},net:{ifaces:{Cu3:cg('on'),Cu4:cg('on')}}}),p2=dev(e,'switch','P2',{portProfiles:{Cu3:t,Cu4:t},net:{ifaces:{Cu3:cg('active'),Cu4:cg('active')}}});wire(e,p1,'Cu3',p2,'Cu3');wire(e,p1,'Cu4',p2,'Cu4');fixes(e,'l2:ec-suspended');});
test('physical: wrong optics on a fiber link get a seat-matching-optic / cable fix',()=>{
 const b=blank(),s1=dev(b,'switch','F1',{optics:{Fo1:'SR'}}),s2=dev(b,'switch','F2',{optics:{Fo1:'LR'}});b.cables.push({id:'f1',a:{device:s1.id,port:'Fo1'},b:{device:s2.id,port:'Fo1'},media:'fiber',type:'om4-lc-lc'});
 assert.match(fixes(b,'phys:down:f1').fix!.label,/Seat SR optics/);});
test('performance: < 40 ms on a 60-device board; deterministic ids; single uplink tips',()=>{
 const b=blank(),core=dev(b,'switch','CORE60',{portProfiles:{Cu1:tr(10),Cu2:tr(10),Cu3:tr(10),Cu4:tr(10),Fo1:tr(10),Fo2:tr(10)},net:{ipRouting:true,svis:{'10':{ip:'10.0.10.1',mask:M}}}});
 for(let i=0;i<6;i++){const s=dev(b,'switch','E'+i,{portProfiles:{Cu1:acc(10),Cu2:acc(10),Cu3:acc(10),Fo1:tr(10)}});wire(b,core,i<4?'Cu'+(i+1):'Fo'+(i-3),s,'Fo1');for(let k=1;k<=3;k++)wire(b,pc(b,`H${i}${k}`,`10.0.10.${10+i*8+k}`,'10.0.10.1'),'Cu1',s,'Cu'+k);}
 while(b.devices.length<60)dev(b,'workstation','X'+b.devices.length,{net:{host:{mode:'static',ip:`10.9.0.${b.devices.length}`,mask:M,gateway:'10.9.0.1'}}});
 diagnose(b);const t0=performance.now();const d=diagnose(b);const ms=performance.now()-t0;assert.ok(ms<budget(40),`${ms.toFixed(1)} ms`);
 assert.deepEqual(diagnose(b).findings.map(f=>f.id),d.findings.map(f=>f.id));assert.ok(d.findings.some(f=>f.id.startsWith('design:single-uplink')));
 const pod=metaPodPreset(),t1=performance.now();diagnose(pod);assert.ok(performance.now()-t1<budget(80));
});
test('security hardening: VTY no login / telnet, enable password only, HTTP server, SNMP RW public, clear-text passwords, default hostname, SSH v1',()=>{
 const b=blank(),r=dev(b,'router','Router',{net:{lines:{vty:{login:false,transport:'telnet',password:'cisco'}},enablePassword:'cisco',services:{http:{enabled:true},snmp:{communities:[{name:'private',mode:'rw'}]},ssh:{enabled:true,version:1}}}});void r;
 const d=diagnose(b);assert.ok(d.score<80,String(d.score));
 for(const id of ['sec:vty-nologin','sec:vty-telnet','sec:enable-secret','sec:http-server','sec:snmp-community','sec:pw-encryption','design:hostname','sec:ssh-v1'])fixes(b,id);
 assert.equal(diagnose(b).findings.find(f=>f.id.startsWith('sec:enable-secret'))!.severity,'warning');
 assert.ok(diagnose(b).findings.find(f=>f.id.startsWith('sec:vty-telnet'))!.fix!.cli![0].lines.includes(' transport input ssh'));});
test('Campus: vlan 40 + access ports on access-1 not allowed on the uplink trunk → finding + fix on both ends',()=>{
 const b=campusPreset(),a1=b.devices.find(d=>d.name==='access-1')!;a1.net={...(a1.net??{}),vlans:{'40':'lab'}};a1.portProfiles!.Cu3={mode:'access',vlan:40};
 const f=fixes(b,'l2:trunk-vlan');assert.match(f.title,/VLAN 40 is not allowed on trunk access-1 .* → core-1/);
 const fixed=f.fix!.apply(b);for(const d of fixed.devices.filter(x=>x.name==='access-1'||x.name==='core-1'))assert.ok(Object.values(d.portProfiles!).some(p=>p.mode==='trunk'&&p.allowed.includes(40)),d.name);
 assert.ok(!has(campusPreset(),'l2:trunk-vlan'),'untouched campus is clean');});

test('doctor: an EVPN/VXLAN anycast gateway (same SVI address on leaves stretching the VLAN over the same VNI) is not a duplicate IP; a different VNI or no overlay still is',async()=>{
 const {LAB_PRESETS}=await import('../src/labs.ts');const {diagnose}=await import('../src/net/doctor.ts');const l=LAB_PRESETS.find(x=>x.id==='capstone');if(!l)return; /* capstone ships from v46 */
 const dup=(b:import('../src/board.ts').Board)=>diagnose(b).findings.filter(f=>/^l3:dup-ip:10\.60\.10\.1/.test(f.id)).length;
 const b=l.make();assert.equal(dup(b),0,'anycast gateway');
 const c=structuredClone(b);const l2=c.devices.find(d=>d.name==='DC-LEAF-2')!;((l2.net as {eos:{vxlan:{vlanVni:Record<string,number>}}}).eos.vxlan.vlanVni)['10']=20999;assert.equal(dup(c),1,'different VNI: really a duplicate');
 const e=structuredClone(b);for(const d of e.devices)if(/DC-LEAF/.test(d.name))delete (d.net as {eos?:unknown}).eos;assert.equal(dup(e),1,'no overlay: a duplicate');});
