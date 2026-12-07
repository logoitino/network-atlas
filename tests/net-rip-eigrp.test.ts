/* RIP (v1/v2) and EIGRP as real routing engines (v34): neighbours over layer 2, metrics, split horizon, classful
   auto-summary, passive interfaces, version compatibility, manual summaries with Null0, AS / K-value mismatch, variance,
   redistribution between RIP, EIGRP, OSPF (O E2) and BGP, and failure timers in the convergence report. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {convergenceOf} from '../src/net/convergence.ts';
import type {NetConfig} from '../src/net/types.ts';

const M='255.255.255.0',P='255.255.255.252';
const R=(id:string,n:number,ifs:Record<string,[string,string]>,extra:Partial<NetConfig>={}):Device=>({...make('router',n),id,name:id.toUpperCase(),modelKey:'c8300-2n2s-4t2x',net:{ifaces:Object.fromEntries(Object.entries(ifs).map(([p,[ip,m]])=>[p,{ip,mask:m}])),...extra}} as Device);
const pc=(id:string,n:number,ip:string,gw:string):Device=>({...make('workstation',n),id,name:id.toUpperCase(),net:{host:{mode:'static',ip,mask:M,gateway:gw}}} as Device);
const cab=(id:string,a:string,ap:string,z:string,zp:string)=>({id,a:{device:a,port:ap},b:{device:z,port:zp},media:'copper',type:'cat6-ethernet'} as never);
const routes=(b:Board,id:string)=>createNetRuntime().routes(b,id).filter(r=>!['C','L'].includes(r.code));
const has=(b:Board,id:string,code:string,prefix:string,mask:string)=>routes(b,id).filter(r=>r.code===code&&r.prefix===prefix&&r.mask===mask);
/** R1 —(10.0.12.0/30)— R2 —(10.0.23.0/30)— R3, a PC on R1 (lan1) and on R3 (lan3) */
function chain(n1:Partial<NetConfig>,n2:Partial<NetConfig>,n3:Partial<NetConfig>,lan1='192.168.1',lan3='192.168.3'):Board{const b=blank();
 b.devices.push(R('r1',0,{Cu1:['10.0.12.1',P],Cu2:[`${lan1}.1`,M]},n1),R('r2',1,{Cu1:['10.0.12.2',P],Cu2:['10.0.23.1',P]},n2),R('r3',2,{Cu1:['10.0.23.2',P],Cu2:[`${lan3}.1`,M]},n3),pc('pc1',3,`${lan1}.10`,`${lan1}.1`),pc('pc3',4,`${lan3}.10`,`${lan3}.1`));
 b.cables.push(cab('c1','r1','Cu1','r2','Cu1'),cab('c2','r2','Cu2','r3','Cu1'),cab('c3','pc1','Cu1','r1','Cu2'),cab('c4','pc3','Cu1','r3','Cu2'));return b;}
const rip=(nets:string[],x:Partial<NonNullable<NetConfig['rip']>>={}):Partial<NetConfig>=>({rip:{version:2,networks:nets,autoSummary:false,...x}});
const eig=(nets:string[],x:Partial<NonNullable<NetConfig['eigrp']>[number]>={}):Partial<NetConfig>=>({eigrp:[{asn:10,family:'ipv4',networks:nets.map(n=>({net:n})),...x}]});

test('RIPv2: hop-count routes [120/n], end-to-end reachability, RIP database and neighbours',()=>{
 const b=chain(rip(['10.0.0.0','192.168.1.0']),rip(['10.0.0.0']),rip(['10.0.0.0','192.168.3.0']));
 assert.equal(has(b,'r1','R','192.168.3.0',M)[0]?.metric,2);assert.equal(has(b,'r1','R','192.168.3.0',M)[0]?.ad,120);assert.equal(has(b,'r1','R','10.0.23.0',P)[0]?.metric,1);
 const rt=createNetRuntime();assert.ok(rt.ping(b,'pc1','192.168.3.10',{count:3}).replies!.some(r=>r.type==='echo-reply'));
 const db=rt.ripDatabase!(b,'r2');assert.deepEqual(db.neighbors.map(n=>n.addr).sort(),['10.0.12.1','10.0.23.2']);assert.ok(db.routes.some(r=>r.prefix==='192.168.1.0/255.255.255.0'&&r.metric===1));});

test('RIP: passive interface sends nothing (neighbour never learns the routes); a network statement that misses an interface leaves it out',()=>{
 const b=chain(rip(['10.0.0.0','192.168.1.0']),rip(['10.0.0.0'],{passive:['GigabitEthernet0/0/1']}),rip(['10.0.0.0','192.168.3.0']));
 assert.equal(has(b,'r3','R','192.168.1.0',M).length,0,'R2 is passive toward R3');assert.equal(has(b,'r1','R','192.168.3.0',M).length,1,'R2 still listens and advertises toward R1');
 const c=chain(rip(['10.0.0.0']),rip(['10.0.0.0']),rip(['10.0.0.0','192.168.3.0']));assert.equal(has(c,'r3','R','192.168.1.0',M).length,0,'192.168.1.0 not in R1\'s network statements');});

test('RIP: version 1 / auto-summary is classful — a discontiguous 172.16.0.0 is summarised by both ends (R2 load-shares to the wrong half); v2 + no auto-summary carries the /24s',()=>{
 const v1=chain(rip(['10.0.0.0','172.16.0.0'],{version:1}),rip(['10.0.0.0'],{version:1}),rip(['10.0.0.0','172.16.0.0'],{version:1}),'172.16.1','172.16.3');
 const sum=has(v1,'r2','R','172.16.0.0','255.255.0.0');assert.equal(sum.length,2,'equal-cost classful summary from both sides');assert.equal(has(v1,'r2','R','172.16.1.0',M).length,0);
 const v2=chain(rip(['10.0.0.0','172.16.0.0']),rip(['10.0.0.0']),rip(['10.0.0.0','172.16.0.0']),'172.16.1','172.16.3');
 assert.equal(has(v2,'r2','R','172.16.1.0',M).length,1);assert.equal(has(v2,'r2','R','172.16.3.0',M).length,1);});

test('RIP: version mismatch (R1 sends v1 only, R2 receives v2 only) → no routes; redistribute static metric 3 seeds the hop count',()=>{
 const b=chain(rip(['10.0.0.0','192.168.1.0'],{version:undefined}),rip(['10.0.0.0']),rip(['10.0.0.0','192.168.3.0']));
 b.devices.find(d=>d.id==='r1')!.net!.ifaces!.Cu1.ripVersion={send:[1]};b.devices.find(d=>d.id==='r2')!.net!.ifaces!.Cu1.ripVersion={receive:[2]};
 assert.equal(has(b,'r2','R','192.168.1.0',M).length,0);
 const s=chain(rip(['10.0.0.0','192.168.1.0']),rip(['10.0.0.0']),{...rip(['10.0.0.0','192.168.3.0'],{redistribute:[{from:'static',metric:3}]}),routes:[{prefix:'172.30.0.0',mask:'255.255.0.0',nextHop:'192.168.3.10'}]});
 assert.equal(has(s,'r2','R','172.30.0.0','255.255.0.0')[0]?.metric,3);assert.equal(has(s,'r1','R','172.30.0.0','255.255.0.0')[0]?.metric,4);});

test('EIGRP: composite metric (3 GigE hops = 3328), neighbours with hold time, topology FD/successor; ping across',()=>{
 const b=chain(eig(['10.0.0.0','192.168.1.0']),eig(['10.0.0.0']),eig(['10.0.0.0','192.168.3.0']));
 const r=has(b,'r1','D','192.168.3.0',M)[0];assert.equal(r?.metric,3328);assert.equal(r?.ad,90);
 const rt=createNetRuntime();assert.ok(rt.ping(b,'pc1','192.168.3.10',{count:3}).replies!.some(x=>x.type==='echo-reply'));
 const n=rt.eigrpNeighbors!(b,'r2');assert.equal(n.length,2);assert.equal(n[0].holdS,15);
 const t=rt.eigrpTopology!(b,'r1')[0].entries.find(e=>e.prefix==='192.168.3.0/255.255.255.0')!;assert.equal(t.fd,3328);assert.equal(t.successors[0].rd,3072);
 // `bandwidth` changes the metric (min bandwidth along the path)
 b.devices.find(d=>d.id==='r1')!.net!.ifaces!.Cu1.bandwidth=10000;assert.equal(has(b,'r1','D','192.168.3.0',M)[0]?.metric,256*(1000+3));});

test('EIGRP: manual summary advertises one route and installs Null0 (AD 5) on the summarising router; AS and K-value mismatches form no neighbour',()=>{
 const b=chain(eig(['10.0.0.0','192.168.1.0']),eig(['10.0.0.0']),eig(['10.0.0.0','192.168.3.0']));b.devices.find(d=>d.id==='r3')!.net!.ifaces!.Cu1.eigrpSummary=[{asn:10,prefix:'192.168.0.0',mask:'255.255.0.0'}];
 assert.equal(has(b,'r2','D','192.168.0.0','255.255.0.0').length,1);assert.equal(has(b,'r2','D','192.168.3.0',M).length,0,'component suppressed');
 const nul=has(b,'r3','D','192.168.0.0','255.255.0.0')[0];assert.equal(nul?.iface,'Null0');assert.equal(nul?.ad,5);
 const asm=chain(eig(['10.0.0.0','192.168.1.0']),eig(['10.0.0.0'],{asn:20}),eig(['10.0.0.0','192.168.3.0']));assert.equal(createNetRuntime().eigrpNeighbors!(asm,'r1').length,0);assert.equal(has(asm,'r1','D','192.168.3.0',M).length,0);
 const k=chain(eig(['10.0.0.0','192.168.1.0']),eig(['10.0.0.0'],{k:[1,1,1,0,0]}),eig(['10.0.0.0','192.168.3.0']));assert.match(JSON.stringify(createNetRuntime().eigrpTopology!(k,'r2')),/K-value mismatch/);});

test('EIGRP: unequal-cost paths — feasible successor kept in the topology; variance installs it in the RIB',()=>{
 const b=blank();const e=(x={})=>eig(['10.0.0.0','192.168.4.0'],x);
 b.devices.push(R('r1',0,{Cu1:['10.0.12.1',P],Cu2:['10.0.13.1',P]},e()),R('r2',1,{Cu1:['10.0.12.2',P],Cu2:['10.0.24.1',P]},e()),R('r3',2,{Cu1:['10.0.13.2',P],Cu2:['10.0.34.1',P]},e()),R('r4',3,{Cu1:['10.0.24.2',P],Cu2:['10.0.34.2',P],Cu3:['192.168.4.1',M]},e()),pc('pc4',4,'192.168.4.10','192.168.4.1'));
 b.cables.push(cab('a','r1','Cu1','r2','Cu1'),cab('b','r1','Cu2','r3','Cu1'),cab('c','r2','Cu2','r4','Cu1'),cab('d','r3','Cu2','r4','Cu2'),cab('e','pc4','Cu1','r4','Cu3'));
 b.devices.find(d=>d.id==='r1')!.net!.ifaces!.Cu2.delay=5; /* the R3 path is slower */
 assert.equal(has(b,'r1','D','192.168.4.0',M).length,1,'only the successor');
 const t=createNetRuntime().eigrpTopology!(b,'r1')[0].entries.find(x=>x.prefix==='192.168.4.0/255.255.255.0')!;assert.equal(t.feasible.length,1,'R3 is a feasible successor (RD < FD)');
 b.devices.find(d=>d.id==='r1')!.net!.eigrp![0].variance=2;assert.equal(has(b,'r1','D','192.168.4.0',M).length,2,'variance 2 load-shares over both');});

test('redistribution acts: RIP → OSPF (O E2 20) and OSPF → RIP (seed metric), end to end; BGP redistribute connected originates the LAN',()=>{
 const ospf=(nets:[string,string][]):Partial<NetConfig>=>({ospf:{pid:1,networks:nets.map(([net,wildcard])=>({net,wildcard,area:0}))}});
 const b=chain(ospf([['10.0.12.0','0.0.0.3'],['192.168.1.0','0.0.0.255']]),{...ospf([['10.0.12.0','0.0.0.3']]),ospf:{pid:1,networks:[{net:'10.0.12.0',wildcard:'0.0.0.3',area:0}],redistribute:[{from:'rip',subnets:true}]},rip:{version:2,networks:['10.0.0.0'],autoSummary:false,redistribute:[{from:'ospf',id:1,metric:2}]}},rip(['10.0.0.0','192.168.3.0']));
 const e2=has(b,'r1','O E2','192.168.3.0',M)[0];assert.ok(e2,`R1 has O E2: ${JSON.stringify(routes(b,'r1'))}`);assert.equal(e2.metric,20);assert.equal(e2.ad,110);
 assert.equal(has(b,'r3','R','192.168.1.0',M)[0]?.metric,2,'OSPF route redistributed into RIP with seed metric 2');
 assert.ok(createNetRuntime().ping(b,'pc1','192.168.3.10',{count:3}).replies!.some(x=>x.type==='echo-reply'));
 const g=chain({bgp:{asn:65001,neighbors:[{ip:'10.0.12.2',remoteAs:65002}],networks:[],redistribute:['connected']} as never},{bgp:{asn:65002,neighbors:[{ip:'10.0.12.1',remoteAs:65001}],networks:[]}},{});
 assert.equal(has(g,'r2','B','192.168.1.0',M).length,1,'BGP redistribute connected originates R1\'s LAN');});

test('convergence report: RIP (flush timer) and EIGRP (hold time, feasible successor) failure timings',()=>{
 const r=convergenceOf(chain(rip(['10.0.0.0','192.168.1.0']),rip(['10.0.0.0']),rip(['10.0.0.0','192.168.3.0'])));const ri=r.find(x=>x.kind==='rip')!;assert.equal(ri.failoverMs,240000);assert.match(ri.detail,/invalid 180 s/);
 const e=convergenceOf(chain(eig(['10.0.0.0','192.168.1.0']),eig(['10.0.0.0']),eig(['10.0.0.0','192.168.3.0']))).find(x=>x.kind==='eigrp')!;assert.ok(e.failoverMs>=15000);assert.match(e.detail,/hold time 15 s/);});
