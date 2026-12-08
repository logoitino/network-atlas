/* Group 4 (v34): serial HDLC/PPP (clock on the DCE, encapsulation, PAP/CHAP), PPPoE dialer, object tracking (HSRP track,
   IP SLA + tracked static), AAA with RADIUS/TACACS+ servers, e-mail (SMTP/POP3), QoS MQC (LLQ, policing, mls qos trust),
   Complex-PDU ping TTL. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {buildCtx} from '../src/net/topology.ts';
import {performanceReport} from '../src/net/perf.ts';
import type {Flow} from '../src/net/traffic.ts';
import type {NetConfig} from '../src/net/types.ts';

const M='255.255.255.0',P='255.255.255.252';
const R=(id:string,n:number,net:Partial<NetConfig>,hw?:unknown):Device=>({...make('router',n),id,name:id.toUpperCase(),modelKey:'c8300-2n2s-4t2x',net,...(hw?{hw}:{})} as Device);
const PC=(id:string,n:number,ip:string,gw:string,extra:Partial<NetConfig>={}):Device=>({...make('workstation',n),id,name:id.toUpperCase(),net:{host:{mode:'static',ip,mask:M,gateway:gw},...extra}} as Device);
const SRV=(id:string,n:number,ip:string,gw:string,extra:Partial<NetConfig>={}):Device=>({...make('server',n),id,name:id.toUpperCase(),net:{host:{mode:'static',ip,mask:M,gateway:gw},...extra}} as Device);
const cab=(id:string,a:string,ap:string,z:string,zp:string,type='cat6-ethernet',x:Record<string,unknown>={})=>({id,a:{device:a,port:ap},b:{device:z,port:zp},media:'copper',type,...x} as never);
const NIM={modules:[{slot:'NIM1',model:'NIM-2T',installed:true}]};

/** R1 Se1 —serial— R2 Se1 (R2 = DCE by default) */
function serial(s1:Record<string,unknown>,s2:Record<string,unknown>,n1:Partial<NetConfig>={},n2:Partial<NetConfig>={}):Board{const b=blank();
 b.devices.push(R('r1',0,{...n1,ifaces:{Se1:{ip:'10.0.12.1',mask:P,...s1}}},NIM),R('r2',1,{...n2,ifaces:{Se1:{ip:'10.0.12.2',mask:P,...s2}}},NIM));b.cables.push(cab('s','r1','Se1','r2','Se1','serial-v35'));return b;}
test('serial: no clock on the DCE → line protocol down; HDLC↔PPP mismatch → down; matching encapsulation + clock → up (show controllers: DCE/DTE)',()=>{
 const rt=createNetRuntime();
 const noclk=serial({},{});assert.ok(!rt.ping(noclk,'r1','10.0.12.2',{count:2}).ok);assert.match(rt.serialInfo!(noclk,'r2','Se1').reason??'',/no clock/);
 const row=rt.ipBrief(noclk,'r1').find(x=>/Serial/.test(x.iface))!;assert.equal(row.status,'down','DTE without clock: no carrier');
 const mis=serial({encapsulation:'ppp'},{clockRate:64000});assert.match(rt.serialInfo!(mis,'r1','Se1').reason??'',/encapsulation mismatch/);
 const r2row=rt.ipBrief(mis,'r2').find(x=>/Serial/.test(x.iface))!;assert.deepEqual([r2row.status,r2row.protocol],['up','down'],'carrier up, line protocol down');
 const ok=serial({},{clockRate:64000});assert.ok(rt.ping(ok,'r1','10.0.12.2',{count:3}).ok);const sc=rt.serialInfo!(ok,'r2','Se1');assert.equal(sc.dce,true);assert.equal(sc.clockRate,64000);assert.equal(rt.serialInfo!(ok,'r1','Se1').dce,false);});

test('PPP CHAP: matching usernames/secrets → up; wrong secret → authentication failed; PAP checks the sent username',()=>{
 const rt=createNetRuntime();const chap={encapsulation:'ppp',ppp:{auth:['chap']}};
 const ok=serial(chap,{...chap,clockRate:64000},{users:[{name:'R2',privilege:1,secret:'cisco'}]},{users:[{name:'R1',privilege:1,secret:'cisco'}]});assert.ok(rt.ping(ok,'r1','10.0.12.2',{count:2}).ok);
 const bad=serial(chap,{...chap,clockRate:64000},{users:[{name:'R2',privilege:1,secret:'cisco'}]},{users:[{name:'R1',privilege:1,secret:'WRONG'}]});assert.match(rt.serialInfo!(bad,'r1','Se1').reason??'',/CHAP authentication failed/);
 const pap=serial({encapsulation:'ppp',ppp:{papSent:{user:'R1',password:'pw'}}},{encapsulation:'ppp',ppp:{auth:['pap']},clockRate:64000},{},{users:[{name:'R1',privilege:1,secret:'pw'}]});assert.ok(rt.ping(pap,'r2','10.0.12.1',{count:2}).ok);
 const pap2=serial({encapsulation:'ppp'},{encapsulation:'ppp',ppp:{auth:['pap']},clockRate:64000},{},{users:[{name:'R1',privilege:1,secret:'pw'}]});assert.match(rt.serialInfo!(pap2,'r1','Se1').reason??'',/sends no PAP username/);});

test('PPPoE: the dialer negotiates an address from the BRAS pool and reaches the ISP; wrong CHAP credentials → AUTH-FAIL',()=>{
 const mk=(pw:string)=>{const b=blank();
  b.devices.push(R('cpe',0,{ifaces:{Cu1:{pppoe:{client:{dialPool:1}}}},dialers:{'1':{pool:1,ip:'negotiated',ppp:{chapHostname:'home1',chapPassword:pw}}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'',iface:'Dialer1'}]}),
   R('bras',1,{pppoeServer:{pool:{start:'100.64.0.10',end:'100.64.0.50'},gateway:'100.64.0.1',auth:'chap',users:[{name:'home1',password:'s3cret'}]},loopbacks:{'0':{ip:'8.8.8.8',mask:'255.255.255.255'}}}));
  b.cables.push(cab('w','cpe','Cu1','bras','Cu1'));return b;};
 const rt=createNetRuntime();const ok=mk('s3cret');const s=rt.pppoeSessions!(ok,'cpe')[0];assert.equal(s.state,'UP');assert.equal(s.ip,'100.64.0.10');assert.equal(s.peer,'100.64.0.1');
 assert.ok(rt.ping(ok,'cpe','8.8.8.8',{count:3}).ok,'traffic over Dialer1');
 assert.equal(createNetRuntime().pppoeSessions!(mk('nope'),'cpe')[0].state,'AUTH-FAIL');});

/** two gateways R1/R2 on a LAN (HSRP 10.0.0.1), each with an uplink to the core router C */
function hsrp(track:boolean,uplinkUp=true):Board{const b=blank();
 const sb=(prio:number)=>({standby:{'1':{ip:'10.0.0.1',priority:prio,preempt:true,...(track&&prio>100?{track:[{object:1,decrement:20}]}:{})}}});
 b.devices.push(R('r1',0,{ifaces:{Cu1:{ip:'10.0.0.2',mask:M,...sb(110)},Cu2:{ip:'10.1.1.1',mask:P}},track:{'1':{type:'interface',iface:'Cu2',what:'line-protocol'}}}),
  R('r2',1,{ifaces:{Cu1:{ip:'10.0.0.3',mask:M,...sb(100)},Cu2:{ip:'10.1.2.1',mask:P}}}),R('c',2,{ifaces:{Cu1:{ip:'10.1.1.2',mask:P},Cu2:{ip:'10.1.2.2',mask:P}}}),
  {...make('switch',3),id:'sw',name:'SW'} as Device);
 b.cables.push(cab('a','r1','Cu1','sw','Cu1'),cab('b','r2','Cu1','sw','Cu2'),cab('d','r2','Cu2','c','Cu2'));if(uplinkUp)b.cables.push(cab('u','r1','Cu2','c','Cu1'));return b;}
const vipOwner=(b:Board)=>[...buildCtx(b).ifs.values()].flat().find(i=>i.vip&&i.ip==='10.0.0.1')?.dev.id;
test('HSRP track: the uplink goes down → priority 110−20 = 90 → R2 takes over; without tracking R1 stays active; show track',()=>{
 assert.equal(vipOwner(hsrp(true)),'r1');assert.equal(vipOwner(hsrp(true,false)),'r2','tracked uplink down');assert.equal(vipOwner(hsrp(false,false)),'r1','no tracking: R1 keeps the role');
 const t=createNetRuntime().trackState!(hsrp(true,false),'r1')[0];assert.equal(t.up,false);assert.match(t.what,/line-protocol/);});

test('IP SLA + tracked static: the primary default route is withdrawn when the probe target stops answering; the floating static takes over',()=>{
 const mk=(ispUp:boolean)=>{const b=blank();
  b.devices.push(R('r',0,{ifaces:{Cu1:{ip:'203.0.113.2',mask:P},Cu2:{ip:'198.51.100.2',mask:P}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'203.0.113.1',track:1},{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'198.51.100.1',ad:10}],
   ipSla:{'1':{type:'icmp-echo',target:'203.0.113.1',scheduled:true}},track:{'1':{type:'ip-sla',sla:1,what:'reachability'}}}),
   R('isp1',1,{ifaces:{Cu1:{ip:'203.0.113.1',mask:P}}}),R('isp2',2,{ifaces:{Cu1:{ip:'198.51.100.1',mask:P}}}));
  b.cables.push(cab('b','r','Cu2','isp2','Cu1'));if(ispUp)b.cables.push(cab('a','r','Cu1','isp1','Cu1'));else b.devices[1].power=false;return b;};
 const dflt=(b:Board)=>createNetRuntime().routes(b,'r').filter(x=>x.prefix==='0.0.0.0').map(x=>x.nextHop);
 assert.deepEqual(dflt(mk(true)),['203.0.113.1']);
 const down=mk(false);down.cables.push(cab('a','r','Cu1','isp1','Cu1')); /* the link stays up (ISP router behind a media converter dies) */
 assert.deepEqual(dflt(down),['198.51.100.1'],'SLA timeout → tracked static withdrawn');assert.match(createNetRuntime().trackState!(down,'r')[0].detail,/Timeout/);});

/** R (NAS) — SW — AAA server (RADIUS/TACACS+) */
function aaa(n:Partial<NetConfig>,svc:Partial<NonNullable<NonNullable<NetConfig['services']>['aaa']>>={},srvUp=true):Board{const b=blank();
 b.devices.push(R('r',0,{ifaces:{Cu1:{ip:'10.0.0.1',mask:M}},users:[{name:'admin',privilege:15,secret:'local1'}],...n}),{...make('switch',1),id:'sw',name:'SW'} as Device,
  SRV('aaa',2,'10.0.0.10','10.0.0.1',{services:{aaa:{enabled:true,radius:true,tacacs:true,clients:[{name:'R',ip:'10.0.0.1',key:'K1'}],users:[{name:'alice',password:'pw'}],...svc}}}));
 b.cables.push(cab('a','r','Cu1','sw','Cu1'));if(srvUp)b.cables.push(cab('b','aaa','Cu1','sw','Cu2'));return b;}
test('AAA: RADIUS accept / reject, unreachable server falls back to local, key mismatch is silently discarded (ERROR → next method), TACACS+',()=>{
 const n=(key='K1',methods:NonNullable<NonNullable<NetConfig['aaa']>['login']>['default']=['group radius','local']):Partial<NetConfig>=>({aaa:{newModel:true,login:{default:methods},radius:[{name:'R1',ip:'10.0.0.10',key}],tacacs:[{name:'T1',ip:'10.0.0.10',key}]}});
 const rt=createNetRuntime();
 const a=rt.aaaLogin!(aaa(n()),'r','alice','pw');assert.ok(a.ok);assert.equal(a.method,'group radius');assert.ok(a.events.some(e=>e.kind==='RADIUS'&&/Access-Request/.test(e.summary)));
 const rj=rt.aaaLogin!(aaa(n()),'r','admin','local1');assert.equal(rj.ok,false,'RADIUS rejects: no fallback to local on REJECT');assert.match(rj.steps.join(),/Access-Reject/);
 const down=rt.aaaLogin!(aaa(n(),{},false),'r','admin','local1');assert.ok(down.ok);assert.equal(down.method,'local');assert.match(down.steps.join(),/no response/);
 const key=rt.aaaLogin!(aaa(n('WRONG')),'r','admin','local1');assert.ok(key.ok);assert.match(key.steps.join(),/shared key mismatch/);
 const tac=rt.aaaLogin!(aaa(n('K1',['group tacacs+'])),'r','alice','pw');assert.ok(tac.ok);assert.equal(tac.method,'group tacacs+');});

test('e-mail: SMTP delivers to a mailbox on the server (unknown user → 550), POP3 retrieves it with the right password',()=>{
 const b=blank();const em={smtp:true,pop3:true,domain:'lab.local',users:[{name:'bob',password:'b1'},{name:'ann',password:'a1'}]};
 b.devices.push({...make('switch',0),id:'sw',name:'SW'} as Device,SRV('mail',1,'10.0.0.25','10.0.0.1',{services:{email:em}}),
  PC('ann',2,'10.0.0.11','10.0.0.1',{mail:{address:'ann@lab.local',user:'ann',password:'a1',smtp:'10.0.0.25',pop3:'10.0.0.25'}}),PC('bob',3,'10.0.0.12','10.0.0.1',{mail:{address:'bob@lab.local',user:'bob',password:'b1',smtp:'10.0.0.25',pop3:'10.0.0.25'}}));
 b.cables.push(cab('a','mail','Cu1','sw','Cu1'),cab('b','ann','Cu1','sw','Cu2'),cab('c','bob','Cu1','sw','Cu3'));
 const rt=createNetRuntime();assert.ok(rt.mailSend!(b,'ann',{to:'bob@lab.local',subject:'hi',body:'lunch?'}).ok);
 assert.match(rt.mailSend!(b,'ann',{to:'carol@lab.local',subject:'x',body:''}).summary,/550/);
 const got=rt.mailReceive!(b,'bob');assert.ok(got.ok);assert.equal(got.messages[0].subject,'hi');assert.equal(rt.mailReceive!(b,'bob').messages.length,0,'POP3 removed it');
 b.devices.find(d=>d.id==='bob')!.net!.mail!.password='x';assert.match(createNetRuntime().mailReceive!(b,'bob').summary,/authentication failed/);});

/** voice + bulk from two PCs through R1 → (10 Mb/s WAN) → R2 → server */
function qos(policy:boolean,police=false):{b:Board;flows:Flow[]}{const b=blank();
 const q:Partial<NetConfig>=policy?{qosMqc:{classMaps:{VOICE:{match:[{dscp:['ef']}]},BULK:{match:[{dscp:['af11']}]}},policyMaps:{WAN:{classes:[{name:'VOICE',actions:{priorityKbps:2000}},...(police?[{name:'BULK',actions:{police:{cirBps:3_000_000,exceed:'drop' as const}}}]:[]),{name:'class-default',actions:{fairQueue:true}}]}}}}:{};
 b.devices.push(R('r1',0,{...q,ifaces:{Cu1:{ip:'10.0.12.1',mask:P,speed:'10',...(policy?{servicePolicy:{out:'WAN'}}:{})},Cu2:{ip:'10.0.1.1',mask:M}}}),R('r2',1,{ifaces:{Cu1:{ip:'10.0.12.2',mask:P,speed:'10'},Cu2:{ip:'10.0.2.1',mask:M}},routes:[{prefix:'10.0.1.0',mask:M,nextHop:'10.0.12.1'}]}),
  {...make('switch',2),id:'sw',name:'SW'} as Device,PC('phone',3,'10.0.1.10','10.0.1.1'),PC('pc',4,'10.0.1.11','10.0.1.1'),SRV('srv',5,'10.0.2.10','10.0.2.1'));
 b.devices[0].net!.routes=[{prefix:'10.0.2.0',mask:M,nextHop:'10.0.12.2'}];
 b.cables.push(cab('w','r1','Cu1','r2','Cu1'),cab('l','r1','Cu2','sw','Cu1'),cab('p1','phone','Cu1','sw','Cu2'),cab('p2','pc','Cu1','sw','Cu3'),cab('s','srv','Cu1','r2','Cu2'));
 return {b,flows:[{id:'voice',src:'phone',dst:'srv',proto:'udp',dport:20000,rateMbps:1,dscp:46,app:'voice'},{id:'bulk',src:'pc',dst:'srv',proto:'tcp',dport:445,rateMbps:20,dscp:10,app:'backup'}]};}
test('QoS MQC: on a congested 10 Mb/s WAN the LLQ keeps voice at full rate with low latency (FIFO queues it); policing drops the excess; counters',()=>{
 const f0=qos(false),fifo=performanceReport(f0.b,f0.flows).flows.find(x=>x.id==='voice')!;
 const f1=qos(true),rep=performanceReport(f1.b,f1.flows),v=rep.flows.find(x=>x.id==='voice')!,bk=rep.flows.find(x=>x.id==='bulk')!;
 assert.ok(fifo.latencyMs>v.latencyMs+20,`FIFO voice ${fifo.latencyMs} ms vs LLQ ${v.latencyMs} ms`);assert.equal(v.throughputMbps,1);assert.equal(v.lossPct,0);assert.ok(bk.throughputMbps<=9.1,`bulk ${bk.throughputMbps}`);
 const c=createNetRuntime().qosCounters!(f1.b,'r1',f1.flows);assert.ok(c.some(x=>x.cls==='VOICE:queue'&&x.drops===0)&&c.some(x=>x.cls==='class-default:queue'&&x.drops>0),JSON.stringify(c));
 const f2=qos(true,true),pb=performanceReport(f2.b,f2.flows).flows.find(x=>x.id==='bulk')!;assert.equal(pb.throughputMbps,3);assert.equal(pb.limit.factor,'QoS policing');assert.ok(pb.lossPct>50);});

test('Complex PDU: ping with TTL 1 expires at the first router (time exceeded), the default TTL reaches the far host',()=>{
 const {b}=qos(false);const rt=createNetRuntime();rt.ping(b,'phone','10.0.2.10',{count:2});
 const r=rt.ping(b,'phone','10.0.2.10',{count:1,ttl:1});assert.equal(r.replies![0].type,'ttl-exceeded');assert.equal(r.replies![0].from,'10.0.1.1');
 assert.ok(rt.ping(b,'phone','10.0.2.10',{count:2}).ok);});

test('static route out of an interface: serial (no next hop → the p2p peer), Ethernet without next hop (proxy-ARP), interface + next hop',()=>{
 const s=serial({},{clockRate:64000},{routes:[{prefix:'192.168.2.0',mask:M,nextHop:'',iface:'Serial0/1/0'}]},{loopbacks:{'0':{ip:'192.168.2.1',mask:M}}});
 const r=createNetRuntime().routes(s,'r1').find(x=>x.prefix==='192.168.2.0')!;assert.ok(r,'installed');assert.equal(r.nextHop,'10.0.12.2');assert.match(r.iface??'',/^Serial0\/1\/0/);
 assert.ok(createNetRuntime().ping(s,'r1','192.168.2.1',{count:3}).ok);
 const e=blank();e.devices.push(R('r1',0,{ifaces:{Cu1:{ip:'10.0.12.1',mask:P}},routes:[{prefix:'192.168.2.0',mask:M,nextHop:'',iface:'GigabitEthernet0/0/0'}]}),R('r2',1,{ifaces:{Cu1:{ip:'10.0.12.2',mask:P}},loopbacks:{'0':{ip:'192.168.2.1',mask:M}}}));e.cables.push(cab('x','r1','Cu1','r2','Cu1'));
 const p=createNetRuntime().ping(e,'r1','192.168.2.1',{count:4});assert.ok(p.ok,p.output.join('\n'));assert.ok(createNetRuntime().routes(e,'r1').some(x=>x.prefix==='192.168.2.0'&&!x.nextHop),'directly connected style');
 const v=blank();v.devices.push(R('r1',0,{ifaces:{Cu1:{ip:'10.0.12.1',mask:P}},routes:[{prefix:'192.168.2.0',mask:M,nextHop:'10.0.12.2',iface:'Gi0/0/0'}]}),R('r2',1,{ifaces:{Cu1:{ip:'10.0.12.2',mask:P}},loopbacks:{'0':{ip:'192.168.2.1',mask:M}}}));v.cables.push(cab('x','r1','Cu1','r2','Cu1'));
 assert.equal(createNetRuntime().routes(v,'r1').find(x=>x.prefix==='192.168.2.0')?.nextHop,'10.0.12.2');assert.ok(createNetRuntime().ping(v,'r1','192.168.2.1',{count:3}).ok);
 v.devices[0].disabled=['Cu1'];assert.ok(!createNetRuntime().routes(v,'r1').some(x=>x.prefix==='192.168.2.0'),'interface down → withdrawn');});

test('MTU: a host receives up to its NIC MTU (oversize frames are giants, no ICMP) — the same for Windows -f -l 1472 and IOS size 1500 df-bit; IOS size is the whole datagram; routers fragment non-DF',()=>{
 const b=blank();b.devices.push(R('r1',0,{ifaces:{Cu1:{ip:'10.0.12.1',mask:P},Cu2:{ip:'10.0.1.1',mask:M}}}),{...make('switch',2),id:'sw',name:'SW'} as Device,PC('pc',3,'10.0.1.10','10.0.1.1'),SRV('srv',4,'10.0.12.2','10.0.12.1',{mtu:1400} as never));
 b.devices[3].net!.host!.mask=P;b.cables.push(cab('w','r1','Cu1','srv','Cu1'),cab('l','r1','Cu2','sw','Cu1'),cab('p','pc','Cu1','sw','Cu2'));
 const rt=createNetRuntime();rt.ping(b,'pc','10.0.12.2',{count:2});
 const win=rt.ping(b,'pc','10.0.12.2',{count:2,size:1472,df:true});assert.ok(!win.ok,'1500-byte packet into a 1400-byte NIC');assert.ok(win.events.some(e=>/giant/.test(e.summary)));
 const ios=rt.ping(b,'r1','10.0.12.2',{count:2,size:1500,df:true});assert.ok(!ios.ok,'IOS size 1500 df-bit fails the same way');
 assert.ok(rt.ping(b,'r1','10.0.12.2',{count:2,size:1400,df:true}).ok,'IOS size 1400 = a 1400-byte datagram fits');assert.ok(rt.ping(b,'pc','10.0.12.2',{count:2,size:1372,df:true}).ok,'Windows 1372 + 28 = 1400 fits');
 b.devices[0].net!.ifaces!.Cu1.mtu=1400;const r2=createNetRuntime();r2.ping(b,'pc','10.0.12.2',{count:1});const fn=r2.ping(b,'pc','10.0.12.2',{count:2,size:1472,df:true});assert.ok(fn.replies!.some(r=>r.type==='frag-needed'),'egress MTU on the router → ICMP frag-needed');
 assert.ok(r2.ping(b,'pc','10.0.12.2',{count:2,size:1472}).ok,'without DF the router fragments to its 1400-byte egress MTU');});

test('server-hosted DHCP: a PC on the server\'s LAN leases from the server pool (exclusions, gateway, DNS); a relayed client across a router via ip helper-address; snooping needs the server port trusted; server DNS answers',()=>{
 const pools=[{name:'LAN1',network:'10.0.1.0',mask:M,gateway:'10.0.1.1',dns:'10.0.1.5',excluded:['10.0.1.1-10.0.1.20']},{name:'LAN2',network:'10.0.2.0',mask:M,gateway:'10.0.2.1',dns:'10.0.1.5'}];
 const mk=(sw:Partial<NetConfig>={})=>{const b=blank();
  b.devices.push(R('r1',0,{ifaces:{Cu1:{ip:'10.0.1.1',mask:M},Cu2:{ip:'10.0.2.1',mask:M,helper:['10.0.1.5']}}}),{...make('switch',1),id:'sw',name:'SW',net:sw} as Device,{...make('switch',2),id:'sw2',name:'SW2'} as Device,
   SRV('srv',3,'10.0.1.5','10.0.1.1',{dhcpPools:pools,services:{dns:{enabled:true,records:[{name:'www.lab',type:'A',value:'10.0.1.5'}]}}}),
   {...make('workstation',4),id:'pc1',name:'PC1',net:{host:{mode:'dhcp'}}} as Device,{...make('workstation',5),id:'pc2',name:'PC2',net:{host:{mode:'dhcp'}}} as Device);
  b.cables.push(cab('a','r1','Cu1','sw','Cu1'),cab('b','srv','Cu1','sw','Cu2'),cab('c','pc1','Cu1','sw','Cu3'),cab('d','r1','Cu2','sw2','Cu1'),cab('e','pc2','Cu1','sw2','Cu2'));return b;};
 const b=mk(),rt=createNetRuntime();const l1=rt.dhcpRenew(b,'pc1');assert.ok(l1.result.ok,l1.result.output.join(' '));
 const le=l1.board.devices.find(d=>d.id==='pc1')!.net!.lease!;assert.equal(le.ip,'10.0.1.21','first address after the exclusion');assert.equal(le.gateway,'10.0.1.1');assert.equal(le.dns,'10.0.1.5');assert.equal(le.server,'10.0.1.5');
 const l2=rt.dhcpRenew(l1.board,'pc2');assert.ok(l2.result.ok,l2.result.output.join(' '));const le2=l2.board.devices.find(d=>d.id==='pc2')!.net!.lease!;assert.match(le2.ip,/^10\.0\.2\./);assert.equal(le2.gateway,'10.0.2.1');assert.match(l2.result.output.join(' '),/via relay 10\.0\.2\.1/);
 const dns=rt.request(l2.board,'pc2',{app:'dns',target:'10.0.1.5',name:'www.lab'} as never);assert.ok(dns.ok,dns.output.join(' '));assert.match(dns.output.join(' '),/www\.lab → 10\.0\.1\.5/,'the server\'s DNS answers the relayed client');
 // DHCP snooping: the server's port must be trusted
 const sn=mk({dhcpSnooping:{enabled:true,vlans:[1]}});assert.equal(createNetRuntime().dhcpRenew(sn,'pc1').result.ok,false,'untrusted server port: OFFER dropped');
 sn.devices.find(d=>d.id==='sw')!.net!.ifaces={Cu2:{dhcpTrust:true}};const r3=createNetRuntime();const ok=r3.dhcpRenew(sn,'pc1');assert.ok(ok.result.ok);assert.equal(r3.snoopBindings!(ok.board,'sw')[0]?.ip,'10.0.1.21');
 // switching the service off stops it
 const off=mk();(off.devices.find(d=>d.id==='srv')!.net!.services as Record<string,unknown>).dhcp={enabled:false};assert.equal(createNetRuntime().dhcpRenew(off,'pc1').result.ok,false);});

test('QoS live counters: zero when idle; pings that cross the policy are counted in their class (not a synthetic model); police drops a burst over its CIR',()=>{
 const {b}=qos(true);const rt=createNetRuntime();
 const idle=rt.qosCounters!(b,'r1');assert.ok(idle.length>0&&idle.every(x=>x.pkts===0&&x.bytes===0&&x.rateBps===0),JSON.stringify(idle));
 rt.ping(b,'pc','10.0.2.10',{count:20});const c=rt.qosCounters!(b,'r1');const def=c.find(x=>x.cls==='class-default'&&x.dir==='out')!;
 assert.ok(def.pkts>=18&&def.pkts<=21,JSON.stringify(c));assert.equal(def.bytes,def.pkts*(32+28+14),'Windows 32-byte echo + IP/ICMP + Ethernet headers');assert.equal(c.find(x=>x.cls==='VOICE')!.pkts,0,'ICMP is not EF');
 const pb=qos(true,true).b;pb.devices[0].net!.qosMqc!.classMaps!.BULK={match:[{protocol:'icmp'}]};pb.devices[0].net!.qosMqc!.policyMaps!.WAN.classes.find(x=>x.name==='BULK')!.actions.police={cirBps:4000,exceed:'drop'};
 const r2=createNetRuntime();const big=r2.ping(pb,'pc','10.0.2.10',{count:20,size:1400});assert.ok(big.replies!.some(x=>x.type!=='echo-reply'),'some exceed the 4 kb/s CIR');assert.ok(r2.qosCounters!(pb,'r1').find(x=>x.cls==='BULK')!.drops>0);});

test('VTP: a factory-default switch (no VTP config: server mode, null domain) joins the domain and takes the server\'s VLANs over the trunk',()=>{
 const b=blank();const T={mode:'trunk',allowed:[1,30,40]};
 b.devices.push({...make('switch',0),id:'s1',name:'S1',net:{vtp:{mode:'server',domain:'LAB',revision:3},vlans:{'30':'VOICE','40':'VLAN0040'}},portProfiles:{Fo1:T},optics:{Fo1:'SR'}} as Device,{...make('switch',1),id:'s2',name:'S2',portProfiles:{Fo1:T},optics:{Fo1:'SR'}} as Device);
 b.cables.push({...cab('t','s1','Fo1','s2','Fo1','om4-lc-lc'),media:'fiber'} as never);const st=createNetRuntime().vtpStatus!(b,'s2');
 assert.deepEqual(st.vlans,{'30':'VOICE','40':'VLAN0040'});assert.equal(st.revision,3);assert.equal(st.domain,'LAB');});

test('e-mail: a server without a mail domain refuses with a hint (550 … mail domain not set)',()=>{
 const b=blank();b.devices.push({...make('switch',0),id:'sw',name:'SW'} as Device,SRV('mail',1,'10.0.0.25','10.0.0.1',{services:{email:{smtp:true,pop3:true,domain:'',users:[{name:'bob',password:'b'}]}}}),PC('ann',2,'10.0.0.11','10.0.0.1',{mail:{address:'ann@lab.local',user:'ann',password:'a',smtp:'10.0.0.25',pop3:'10.0.0.25'}}));
 b.cables.push(cab('a','mail','Cu1','sw','Cu1'),cab('b','ann','Cu1','sw','Cu2'));assert.match(createNetRuntime().mailSend!(b,'ann',{to:'bob@lab.local',subject:'x',body:''}).summary,/^550 .*mail domain not set on MAIL/);});

test('hashed secrets (type 9/8/5): local login and AAA local fallback accept the right password; PPP CHAP with a hashed secret fails as on IOS, type 7 works; track changes + snooping stats',async()=>{
 const {secret9,type7Encode}=await import('../src/cli/common.ts');
 const h={name:'admin',privilege:15,secret:secret9('S3cret!'),secretType:'9'} as never;
 const a=aaa({users:[h],aaa:{newModel:true,login:{default:['local']}}});const rt=createNetRuntime();
 assert.ok(rt.aaaLogin!(a,'r','admin','S3cret!').ok,'hashed local user logs in');assert.equal(rt.aaaLogin!(a,'r','admin',secret9('S3cret!')).ok,false,'the hash itself is not the password');
 const nm=aaa({users:[h]});assert.ok(rt.aaaLogin!(nm,'r','admin','S3cret!').ok,'without aaa new-model: login local');
 const chap={encapsulation:'ppp',ppp:{auth:['chap']}};
 const hashed=serial(chap,{...chap,clockRate:64000},{users:[{name:'R2',privilege:1,secret:secret9('cisco'),secretType:'9'} as never]},{users:[{name:'R1',privilege:1,secret:'cisco'}]});assert.match(rt.serialInfo!(hashed,'r1','Se1').reason??'',/hashed secret/);
 const t7=serial(chap,{...chap,clockRate:64000},{users:[{name:'R2',privilege:1,secret:type7Encode('cisco'),secretType:'7'} as never]},{users:[{name:'R1',privilege:1,secret:'cisco'}]});assert.ok(rt.ping(t7,'r1','10.0.12.2',{count:2}).ok,'type 7 is reversible: CHAP works');
 const tr=createNetRuntime();assert.equal(tr.trackState!(hsrp(true),'r1')[0].changes,0);assert.equal(tr.trackState!(hsrp(true,false),'r1')[0].changes,1);
 const sl=createNetRuntime();const b=blank();b.devices.push({...make('switch',0),id:'sw',name:'SW',net:{dhcpSnooping:{enabled:true,vlans:[1]}}} as Device,R('r',1,{ifaces:{Cu1:{ip:'10.0.0.1',mask:M}},dhcpPools:[{name:'P',network:'10.0.0.0',mask:M}]}),{...make('workstation',2),id:'pc',name:'PC',net:{host:{mode:'dhcp'}}} as Device);
 b.cables.push(cab('a','r','Cu1','sw','Cu2'),cab('b','pc','Cu1','sw','Cu1'));sl.dhcpRenew(b,'pc');const st=sl.snoopStats!(b,'sw');assert.ok(st.untrustedServer>=1&&st.forwarded>=1,JSON.stringify(st));});

test('per-egress NAT (IOS route-map NAT): traffic leaving ISP-1 is translated to ISP-1\'s address; with ISP-1 gone the floating default leaves via ISP-2 and its rule translates',()=>{
 const P30='255.255.255.252';const b=blank();
 b.devices.push(R('r1',0,{ifaces:{Cu1:{ip:'1.1.1.2',mask:P30,nat:'outside'},Cu2:{ip:'4.4.4.2',mask:P30,nat:'outside'},Cu3:{ip:'192.168.1.1',mask:M,nat:'inside'}} as never,
  routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'1.1.1.1'},{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'4.4.4.1',ad:5}],acls:{LAN:{type:'standard',rules:[{seq:10,action:'permit',src:'192.168.1.0',srcWild:'0.0.0.255'}]}} as never,
  routeMaps:{ISP1:[{seq:10,action:'permit',matchAcl:['LAN'],matchInterface:['GigabitEthernet0/0/0']}],ISP2:[{seq:10,action:'permit',matchAcl:['LAN'],matchInterface:['Gi0/0/1']}]},
  natRules:[{routeMap:'ISP1',iface:'Cu1',overload:true},{routeMap:'ISP2',iface:'Cu2',overload:true}]}),
  R('i1',1,{ifaces:{Cu1:{ip:'1.1.1.1',mask:P30},Cu2:{ip:'9.9.9.1',mask:M}},routes:[{prefix:'4.4.4.0',mask:P30,nextHop:'9.9.9.2'}]}),
  R('i2',2,{ifaces:{Cu1:{ip:'4.4.4.1',mask:P30},Cu2:{ip:'9.9.9.2',mask:M}},routes:[{prefix:'1.1.1.0',mask:P30,nextHop:'9.9.9.1'}]}),
  {...make('switch',3),id:'core',name:'NET'} as Device,SRV('srv',4,'9.9.9.9','9.9.9.1'),PC('pc',5,'192.168.1.10','192.168.1.1'));
 b.cables.push(cab('a','r1','Cu1','i1','Cu1'),cab('b','r1','Cu2','i2','Cu1'),cab('c','i1','Cu2','core','Cu1'),cab('d','i2','Cu2','core','Cu2'),cab('e','srv','Cu1','core','Cu3'),cab('f','pc','Cu1','r1','Cu3'));
 const rt=createNetRuntime();let p=rt.ping(b,'pc','9.9.9.9',{count:3});assert.ok(p.ok,p.output.join('\n'));assert.ok(p.events.some(e=>/192\.168\.1\.10.*→.*1\.1\.1\.2/.test(e.summary)&&/NAT/i.test(e.summary)),'translated to ISP-1');
 const down={...b,cables:b.cables.filter(x=>(x as {id:string}).id!=='a')};const r2=createNetRuntime();p=r2.ping(down,'pc','9.9.9.9',{count:3});assert.ok(p.ok,p.output.join('\n'));
 assert.ok(p.events.some(e=>/192\.168\.1\.10.*→.*4\.4\.4\.2/.test(e.summary)&&/NAT/i.test(e.summary)),'translated to ISP-2');assert.ok(!p.events.some(e=>/→ 1\.1\.1\.2/.test(e.summary)));});
