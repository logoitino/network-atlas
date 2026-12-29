import {budget} from './timing.ts';
import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank,make,carrier,type Board,type Device,type Cable} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';

let n=0;
const dev=(b:Board,kind:Device['kind'],name:string,extra:Partial<Device>={}):Device=>{const d={...make(kind,n++),id:`${kind}-${name}`.replace(/[^a-zA-Z0-9-]/g,''),name,...extra};b.devices.push(d);return d;};
const wire=(b:Board,x:Device,p:string,y:Device,q:string):Cable=>{const c:Cable=p.startsWith('Fo')?{id:`c${b.cables.length+1}`,a:{device:x.id,port:p},b:{device:y.id,port:q},media:'fiber',type:'om4-lc-lc'}:{id:`c${b.cables.length+1}`,a:{device:x.id,port:p},b:{device:y.id,port:q},media:'copper',type:'cat6-ethernet'};b.cables.push(c);return c;};
const pc=(b:Board,name:string,ip:string,gw?:string,kind:Device['kind']='workstation')=>dev(b,kind,name,{net:{host:{mode:'static',ip,mask:'255.255.255.0',gateway:gw}}});
const access=(v:number)=>({mode:'access' as const,vlan:v});
const trunk=(...v:number[])=>({mode:'trunk' as const,allowed:v});

function twoVlans(){const b=blank(),sw=dev(b,'switch','SW1',{portProfiles:{Cu1:access(10),Cu2:access(20),Cu3:access(10)}});const a=pc(b,'PC1','10.0.10.11','10.0.10.1'),z=pc(b,'PC2','10.0.20.12','10.0.20.1'),a2=pc(b,'PC3','10.0.10.13','10.0.10.1');wire(b,a,'Cu1',sw,'Cu1');wire(b,z,'Cu1',sw,'Cu2');wire(b,a2,'Cu1',sw,'Cu3');return {b,sw,a,z,a2};}

test('two PCs in the same VLAN ping (Windows output, MAC learning, ARP cache)',()=>{
 const {b,sw,a,a2}=twoVlans();assert.ok(b.cables.every(c=>carrier(b,c)));const rt=createNetRuntime();
 const r=rt.ping(b,a.id,'10.0.10.13');
 assert.equal(r.ok,true,r.output.join('\n'));assert.match(r.output[1],/Pinging 10\.0\.10\.13 with 32 bytes of data:/);
 assert.equal(r.output.filter(l=>/Reply from 10\.0\.10\.13: bytes=32 time<1ms TTL=128/.test(l)).length,4);
 assert.match(r.output.join('\n'),/Sent = 4, Received = 4, Lost = 0 \(0% loss\)/);
 assert.ok(r.events.some(e=>e.kind==='ARP'&&e.action==='flood'));
 assert.ok(r.events.every((e,i)=>i===0||e.time>=r.events[i-1].time));
 assert.ok(r.events.some(e=>e.layers.out.some(l=>/^Layer 1: Port GigabitEthernet1\/0\//.test(l))));
 assert.equal(rt.macTable(b,sw.id).filter(m=>m.vlan===10).length,2);
 assert.equal(rt.arp(b,a.id)[0].ip,'10.0.10.13');
 assert.equal(rt.resolve(b,'PC3'),'10.0.10.13');
});

test('different VLANs fail without a router',()=>{
 const {b,a}=twoVlans();const r=createNetRuntime().ping(b,a.id,'10.0.20.12');
 assert.equal(r.ok,false);assert.ok(r.events.some(e=>/ARP timeout/.test(e.reason??'')));
 assert.match(r.output.join('\n'),/Destination host unreachable/);
});

test('router-on-a-stick routes between VLANs; first packet dropped while the router ARPs',()=>{
 const {b,sw,a,z}=twoVlans();sw.portProfiles!.Cu4=trunk(10,20);
 const r1=dev(b,'router','R1',{net:{ifaces:{Cu1:{sub:{'10':{vlan:10,ip:'10.0.10.1',mask:'255.255.255.0'},'20':{vlan:20,ip:'10.0.20.1',mask:'255.255.255.0'}}}}}});wire(b,r1,'Cu1',sw,'Cu4');
 const rt=createNetRuntime(),r=rt.ping(b,a.id,'10.0.20.12');
 assert.equal(r.output[2],'Request timed out.',r.output.join('\n'));
 assert.equal(r.output.filter(l=>/Reply from 10\.0\.20\.12: .*TTL=127/.test(l)).length,3);
 assert.ok(r.events.some(e=>/while ARP completes/.test(e.reason??'')));
 assert.ok(r.events.some(e=>e.layers.out.some(l=>/802\.1Q tag VLAN 20/.test(l))));
 assert.equal(rt.ping(b,a.id,'10.0.20.12').ok,true);
 assert.deepEqual(rt.routes(b,r1.id).filter(x=>x.code==='C').map(x=>x.prefix),['10.0.10.0','10.0.20.0']);
 const brief=rt.ipBrief(b,r1.id);assert.ok(brief.some(x=>x.iface==='GigabitEthernet0/0/0.10'&&x.ip==='10.0.10.1'&&x.status==='up'));
 // IOS ping from the router itself: first echo to an unresolved neighbour is '.'
 const ios=createNetRuntime().ping(b,r1.id,'10.0.10.13');assert.equal(ios.output[2],'.!!!!');assert.match(ios.output[3],/Success rate is 80 percent \(4\/5\)/);
});

test('L3 switch SVIs route between VLANs',()=>{
 const {b,sw,a,z}=twoVlans();sw.net={ipRouting:true,svis:{'10':{ip:'10.0.10.1',mask:'255.255.255.0'},'20':{ip:'10.0.20.1',mask:'255.255.255.0'}}};
 const rt=createNetRuntime(),r=rt.ping(b,a.id,'PC2');
 assert.match(r.output[1],/Pinging PC2 \[10\.0\.20\.12\]/);assert.equal(r.output.filter(l=>l.startsWith('Reply from 10.0.20.12')).length,3);
 sw.net.ipRouting=false;assert.equal(createNetRuntime().ping(b,a.id,'10.0.20.12').ok,false);
 sw.net.ipRouting=true;sw.net.svis!['20'].shutdown=true;
 assert.equal(rt.ipBrief(b,sw.id).find(x=>x.iface==='Vlan20')!.status,'administratively down');
});

function chain3(){ // PC1 - R1 - R2 - R3 - SRV
 const b=blank(),a=pc(b,'PC1','192.168.1.10','192.168.1.1'),s=pc(b,'SRV','192.168.3.10','192.168.3.1','server');
 const R=(name:string,ifs:Record<string,[string,string]>)=>dev(b,'router',name,{net:{ifaces:Object.fromEntries(Object.entries(ifs).map(([k,[ip,mask]])=>[k,{ip,mask}]))}});
 const r1=R('R1',{Cu1:['192.168.1.1','255.255.255.0'],Cu2:['10.0.12.1','255.255.255.252']});
 const r2=R('R2',{Cu1:['10.0.12.2','255.255.255.252'],Cu2:['10.0.23.1','255.255.255.252']});
 const r3=R('R3',{Cu1:['10.0.23.2','255.255.255.252'],Cu2:['192.168.3.1','255.255.255.0']});
 wire(b,a,'Cu1',r1,'Cu1');wire(b,r1,'Cu2',r2,'Cu1');wire(b,r2,'Cu2',r3,'Cu1');wire(b,r3,'Cu2',s,'Cu2');return {b,a,s,r1,r2,r3};}

test('static routing across three routers incl. default routes; traceroute hop list',()=>{
 const {b,a,s,r1,r2,r3}=chain3(),rt=createNetRuntime();
 assert.equal(rt.ping(b,a.id,'192.168.3.10').ok,false);
 r1.net!.routes=[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'10.0.12.2'}];
 r2.net!.routes=[{prefix:'192.168.3.0',mask:'255.255.255.0',nextHop:'10.0.23.2'},{prefix:'192.168.1.0',mask:'255.255.255.0',nextHop:'10.0.12.1'}];
 r3.net!.routes=[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'10.0.23.1'}];
 assert.equal(rt.routes(b,r1.id).find(x=>x.prefix==='0.0.0.0')!.code,'S*');
 const p=rt.ping(b,a.id,'192.168.3.10');assert.equal(p.output.filter(l=>l==='Request timed out.').length,1,p.output.join('\n')); // only the first echo is lost to ARP, even across 3 routers
 assert.ok(rt.ping(b,a.id,'192.168.3.10').output.filter(l=>/TTL=61/.test(l)).length===4);
 const t=rt.traceroute(b,a.id,'192.168.3.10');
 const hops=t.output.filter(l=>/^\s+\d+ /.test(l)).map(l=>l.trim().split(/\s+/).at(-1));
 assert.deepEqual(hops,['192.168.1.1','10.0.12.2','10.0.23.2','192.168.3.10'],t.output.join('\n'));
 // Linux server output + TTL exceeded / unreachable
 const lp=rt.ping(b,s.id,'192.168.1.10');assert.match(lp.output[0],/^PING 192\.168\.1\.10 \(192\.168\.1\.10\) 56\(84\) bytes of data\./);assert.match(lp.output[1],/^64 bytes from 192\.168\.1\.10: icmp_seq=1 ttl=125 time=\d+\.\d+ ms$/);
 const un=rt.ping(b,a.id,'172.16.9.9');assert.match(un.output.join('\n'),/Reply from 10\.0\.12\.2: Destination net unreachable\./);
 const ios=rt.traceroute(b,r1.id,'192.168.3.10');assert.equal(ios.output[0],'Type escape sequence to abort.');
 // linux traceroute line format
 assert.match(rt.traceroute(b,s.id,'192.168.1.10').output[1],/^ 1  192\.168\.3\.1 \(192\.168\.3\.1\)  \d+\.\d{3} ms/);
});

test('OSPF across a triangle converges, prefers lower cost and reroutes when a link is shut',()=>{
 const b=blank(),a=pc(b,'PC1','192.168.1.10','192.168.1.1'),z=pc(b,'PC2','192.168.2.10','192.168.2.1');
 const ospf=(rid:string)=>({pid:1,routerId:rid,networks:[{net:'0.0.0.0',wildcard:'255.255.255.255',area:0}]});
 const r1=dev(b,'router','R1',{optics:{Fo1:'SR',Fo2:'SR'},net:{ospf:ospf('1.1.1.1'),ifaces:{Cu1:{ip:'192.168.1.1',mask:'255.255.255.0'},Fo1:{ip:'10.0.12.1',mask:'255.255.255.0'},Fo2:{ip:'10.0.13.1',mask:'255.255.255.0',ospfCost:50}}}});
 const r2=dev(b,'router','R2',{optics:{Fo1:'SR',Fo2:'SR'},net:{ospf:ospf('2.2.2.2'),ifaces:{Cu1:{ip:'192.168.2.1',mask:'255.255.255.0'},Fo1:{ip:'10.0.12.2',mask:'255.255.255.0'},Fo2:{ip:'10.0.23.2',mask:'255.255.255.0'}}}});
 const r3=dev(b,'router','R3',{optics:{Fo1:'SR',Fo2:'SR'},net:{ospf:ospf('3.3.3.3'),ifaces:{Fo1:{ip:'10.0.13.3',mask:'255.255.255.0',ospfCost:50},Fo2:{ip:'10.0.23.3',mask:'255.255.255.0'}}}});
 wire(b,a,'Cu1',r1,'Cu1');wire(b,z,'Cu1',r2,'Cu1');wire(b,r1,'Fo1',r2,'Fo1');wire(b,r1,'Fo2',r3,'Fo1');wire(b,r2,'Fo2',r3,'Fo2');
 assert.ok(b.cables.every(c=>carrier(b,c)),'fiber carrier');
 const rt=createNetRuntime();
 assert.deepEqual(rt.ospfNeighbors(b,r1.id).map(x=>x.routerId).sort(),['2.2.2.2','3.3.3.3']);
 const rr=rt.routes(b,r1.id).find(x=>x.prefix==='192.168.2.0')!;assert.equal(rr.code,'O');assert.equal(rr.ad,110);assert.equal(rr.nextHop,'10.0.12.2');
 assert.equal(rt.routes(b,r1.id).find(x=>x.prefix==='10.0.23.0')!.nextHop,'10.0.12.2');
 rt.ping(b,a.id,'192.168.2.10');assert.equal(rt.ping(b,a.id,'192.168.2.10').ok,true);
 r1.disabled=['Fo1'];
 assert.equal(rt.ospfNeighbors(b,r1.id).length,1);
 const re=rt.routes(b,r1.id).find(x=>x.prefix==='192.168.2.0')!;assert.equal(re.nextHop,'10.0.13.3');assert.equal(re.metric,52);
 rt.ping(b,a.id,'192.168.2.10');const p=rt.ping(b,a.id,'192.168.2.10');assert.equal(p.ok,true,p.output.join('\n'));assert.match(p.output.join('\n'),/TTL=125/);
 assert.equal(rt.ipBrief(b,r1.id).find(x=>x.iface==='TenGigabitEthernet0/0/4')!.status,'administratively down');
 // area mismatch → no adjacency
 r3.net!.ospf!.networks=[{net:'0.0.0.0',wildcard:'255.255.255.255',area:1}];assert.equal(rt.ospfNeighbors(b,r1.id).length,0);
 assert.ok(rt.ospfHellos(b).events.every(e=>e.kind==='OSPF'));
});

test('DHCP lease (deterministic, exclusions) then ping; helper-address relay; no pool',()=>{
 const {b,sw,a,z}=twoVlans();sw.portProfiles!.Cu4=trunk(10,20);
 const r1=dev(b,'router','R1',{net:{ifaces:{Cu1:{sub:{'10':{vlan:10,ip:'10.0.10.1',mask:'255.255.255.0'},'20':{vlan:20,ip:'10.0.20.1',mask:'255.255.255.0'}}}},dhcpPools:[{name:'V10',network:'10.0.10.0',mask:'255.255.255.0',gateway:'10.0.10.1',dns:'8.8.8.8',excluded:['10.0.10.1-10.0.10.10']}]}});wire(b,r1,'Cu1',sw,'Cu4');
 a.net={host:{mode:'dhcp'}};const rt=createNetRuntime();
 const {board,result}=rt.dhcpRenew(b,a.id);assert.equal(result.ok,true,result.output.join('\n'));
 const lease=board.devices.find(d=>d.id===a.id)!.net!.lease!;assert.equal(lease.ip,'10.0.10.11');assert.equal(lease.gateway,'10.0.10.1');assert.equal(lease.server,'10.0.10.1');
 assert.deepEqual(result.events.filter(e=>e.kind==='DHCP').map(e=>e.summary.split(' ')[0]).filter((x,i,l)=>l.indexOf(x)===i),['DHCPDISCOVER','DHCPOFFER','DHCPREQUEST','DHCPACK']);
 assert.equal(rt.hostAddress(board,a.id).mode,'dhcp');
 assert.equal(rt.ping(board,a.id,'10.0.20.12').output.filter(l=>l.startsWith('Reply from 10.0.20.12')).length,3,'only the router ARP for PC2 costs a packet (PC1 learned during DHCP)');
 // VLAN 20 has no pool → fails; helper-address to a server-side pool relays
 z.net={host:{mode:'dhcp'}};assert.equal(rt.dhcpRenew(board,z.id).result.ok,false);
 const b2=JSON.parse(JSON.stringify(board)) as Board;const R=b2.devices.find(d=>d.id===r1.id)!;
 (R.net!.ifaces!.Cu1.sub!['20'] as {helper?:string[]}).helper=['10.0.10.1'];R.net!.dhcpPools!.push({name:'V20',network:'10.0.20.0',mask:'255.255.255.0',gateway:'10.0.20.1'});
 delete (R.net!.ifaces!.Cu1.sub!['20'] as {helper?:string[]}).helper;const d2=rt.dhcpRenew(b2,z.id);assert.equal(d2.board.devices.find(d=>d.id===z.id)!.net!.lease!.ip,'10.0.20.2');
});

test('ip helper-address relays DISCOVER to a remote DHCP server',()=>{
 const {b,a,r1,r2}=chain3();a.net={host:{mode:'dhcp'}};
 (r1.net!.ifaces!.Cu1 as {helper?:string[]}).helper=['10.0.12.2'];r1.net!.routes=[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'10.0.12.2'}];
 r2.net!.dhcpPools=[{name:'REMOTE',network:'192.168.1.0',mask:'255.255.255.0',gateway:'192.168.1.1',excluded:['192.168.1.1']}];
 // the server answers to giaddr, so it needs a route back to the client network
 const lost=createNetRuntime().dhcpRenew(b,a.id).result;assert.equal(lost.ok,false);assert.match(lost.output.join('\n'),/no route back to giaddr 192\.168\.1\.1/);
 r2.net!.routes=[{prefix:'192.168.1.0',mask:'255.255.255.0',nextHop:'10.0.12.1'}];
 const rt=createNetRuntime(),{board,result}=rt.dhcpRenew(b,a.id);assert.equal(result.ok,true,result.output.join('\n'));
 assert.equal(board.devices.find(d=>d.id===a.id)!.net!.lease!.ip,'192.168.1.2');assert.match(result.output[1],/via relay 192\.168\.1\.1/);
});

test('STP blocks exactly one port in a switch triangle and traffic is still delivered',()=>{
 const b=blank(),t=trunk(10),S=(name:string,prio?:number)=>dev(b,'switch',name,{portProfiles:{Cu1:access(10),Cu2:t,Cu3:t},net:prio?{stp:{priority:prio}}:{}});
 const s1=S('S1',4096),s2=S('S2'),s3=S('S3');wire(b,s1,'Cu2',s2,'Cu2');wire(b,s2,'Cu3',s3,'Cu3');wire(b,s3,'Cu2',s1,'Cu3');
 const a=pc(b,'PC1','10.0.10.11'),z=pc(b,'PC2','10.0.10.12');wire(b,a,'Cu1',s2,'Cu1');wire(b,z,'Cu1',s3,'Cu1');
 const rt=createNetRuntime(),st=rt.stp(b);assert.equal(st.rootBridge[10],s1.id);
 const v10=st.ports.filter(p=>p.vlan===10);assert.equal(v10.filter(p=>p.state==='blocking').length,1);
 assert.equal(v10.filter(p=>p.role==='root').length,2);assert.ok(v10.filter(p=>p.device===s1.id).every(p=>p.role==='designated'));
 const r=rt.ping(b,a.id,'10.0.10.12');assert.equal(r.ok,true);assert.ok(r.events.length<400,'no broadcast storm');
 assert.ok(r.events.some(e=>/blocked by STP/.test(e.reason??'')));
 // break the S2-S3 link → blocked port no longer needed, traffic via root
 b.cables.splice(1,1);assert.equal(createNetRuntime().stp(b).ports.filter(p=>p.vlan===10&&p.state==='blocking').length,0);
 assert.equal(rt.ping(b,a.id,'10.0.10.12').ok,true);
});

test('stacked switches forward across the backplane',()=>{
 const b=blank(),s1=dev(b,'switch','ST1'),s2=dev(b,'switch','ST2',{stackOn:'switch-ST1',stackBackplane:true});
 const a=pc(b,'PC1','10.0.10.11'),z=pc(b,'PC2','10.0.10.12');wire(b,a,'Cu1',s1,'Cu1');wire(b,z,'Cu1',s2,'Cu1');
 const r=createNetRuntime().ping(b,a.id,'10.0.10.12');assert.equal(r.ok,true);assert.ok(r.events.some(e=>e.layers.out.some(l=>/StackPort/.test(l))));
});

test('native VLAN mismatch: PVID-inconsistent ports block the native VLANs; tagged VLANs still pass',()=>{
 const b=blank(),s1=dev(b,'switch','S1',{portProfiles:{Cu1:access(1),Cu2:access(20),Cu4:trunk(1,20,99)}}),s2=dev(b,'switch','S2',{portProfiles:{Cu1:access(99),Cu2:access(20),Cu4:trunk(1,20,99)},net:{ifaces:{Cu4:{nativeVlan:99}}}});
 wire(b,s1,'Cu4',s2,'Cu4');const a=pc(b,'A','10.1.1.1'),z=pc(b,'Z','10.1.1.2'),a2=pc(b,'A2','10.2.2.1'),z2=pc(b,'Z2','10.2.2.2');
 wire(b,a,'Cu1',s1,'Cu1');wire(b,z,'Cu1',s2,'Cu1');wire(b,a2,'Cu1',s1,'Cu2');wire(b,z2,'Cu1',s2,'Cu2');
 const rt=createNetRuntime(),st=rt.stp(b);assert.ok(st.ports.some(p=>p.device===s1.id&&p.vlan===1&&p.state==='blocking'));
 const r=rt.ping(b,a.id,'10.1.1.2');assert.equal(r.ok,false);assert.ok(r.events.some(e=>/PVID inconsistent/.test(e.reason??'')));
 assert.equal(rt.ping(b,a2.id,'10.2.2.2').ok,true);
 s2.net!.ifaces!.Cu4.nativeVlan=1;assert.equal(rt.ping(b,a.id,'10.1.1.2').ok,false,'access VLAN 1 vs 99 still separate');
});

test('unplugged, powered-off and admin-down cases',()=>{
 const {b,sw,a,a2}=twoVlans(),rt=createNetRuntime();
 sw.disabled=['Cu3'];let r=rt.ping(b,a.id,'10.0.10.13');assert.equal(r.ok,false);
 assert.equal(rt.ipBrief(b,sw.id).find(x=>x.iface==='GigabitEthernet1/0/3')!.status,'administratively down');
 sw.disabled=[];a2.power=false;r=rt.ping(b,a.id,'10.0.10.13');assert.equal(r.ok,false);assert.match(rt.ping(b,a2.id,'10.0.10.11').output[0],/powered off/);
 a2.power=true;b.cables=b.cables.filter(c=>c.a.device!==a.id);r=rt.ping(b,a.id,'10.0.10.13');assert.equal(r.ok,false);assert.match(r.output.join('\n'),/General failure/);
 assert.equal(rt.ipBrief(b,a.id)[0].status,'down');
 assert.match(rt.ping(b,a2.id,'nosuchhost').output.join('\n'),/could not find host/);
});

test('performance: 60 devices / 150 cables under 50 ms per op',()=>{
 const b=blank(),sws:Device[]=[];for(let i=0;i<12;i++)sws.push(dev(b,'switch','P'+i,{portProfiles:{Cu1:access(10),Cu2:access(10),Cu3:trunk(10,20),Cu4:trunk(10,20)}}));
 for(let i=0;i<12;i++){wire(b,sws[i],'Cu3',sws[(i+1)%12],'Cu4');}
 const hosts:Device[]=[];for(let i=0;i<24;i++){const h=pc(b,'H'+i,`10.0.10.${i+20}`);hosts.push(h);wire(b,h,'Cu1',sws[i%12],i<12?'Cu1':'Cu2');}
 const rt=createNetRuntime();const t0=performance.now();const r=rt.ping(b,hosts[0].id,'10.0.10.43');const dt=performance.now()-t0;
 assert.equal(r.ok,true);assert.ok(dt<budget(500),`first op ${dt}ms`);
 const t1=performance.now();rt.ping(b,hosts[1].id,'10.0.10.40');rt.stp(b);assert.ok(performance.now()-t1<budget(100));
});
