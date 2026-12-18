/* Packet Tracer parity batch 2b: one round of control-plane hellos as simulated frames. Every field must agree with what the
   engine and the CLI already report: the spanning-tree root and roles, CDP/LLDP neighbours, the HSRP/VRRP election, the RIP
   database (split horizon, metric + 1), EIGRP AS and OSPF adjacencies. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {LAB_PRESETS} from '../src/labs.ts';
import {HELLO_CAP} from '../src/net/hellos.ts';
import {macFor} from '../src/portTelemetry.ts';
import {showCdp,showSpanningTree} from '../src/cli/show.ts';
import {challengesFor,decidingLayer} from '../src/learn/pduChallenge.ts';
import {pduSides} from '../src/net/pduView.ts';
import type {NetConfig,SimEvent} from '../src/net/types.ts';

const lab=(name:string)=>LAB_PRESETS.find(l=>l.label===name)!.make();
const F=(e:SimEvent,layer:string|RegExp,k:string)=>e.headers?.find(h=>typeof layer==='string'?h.layer===layer:layer.test(h.layer))?.fields.find(([n])=>n===k)?.[1];
const hellos=(b:Board,protocols?:string[])=>(createNetRuntime() as unknown as {protocolHellos:(b:Board,o?:{protocols?:string[]})=>{events:SimEvent[];output:string[]}}).protocolHellos(b,protocols?{protocols}:undefined);
const name=(b:Board,id?:string)=>b.devices.find(d=>d.id===id)?.name;

test('STP BPDUs agree with the spanning tree: root ID, cost 0 and message age 0 from the root, PVST+ framing (802.3 + SNAP 0x010B)',()=>{
 const b=lab('Campus core / access');const rt=createNetRuntime(),stp=rt.stp(b);const r=hellos(b,['STP']);
 const sends=r.events.filter(e=>e.kind==='STP'&&e.action==='send');assert.ok(sends.length>=4,r.output.join());
 for(const e of sends){const pv=F(e,/BPDU/,'PVST+ VLAN (originating VLAN TLV)');const v=pv?Number(pv):Number(Object.keys(stp.rootBridge)[0]);
  const root=stp.rootBridge[v];assert.ok(F(e,/BPDU/,'Root bridge ID')!.endsWith(macFor(root,'')),`${e.summary}: root ${name(b,root)}`);
  const row=stp.ports.find(p=>p.device===e.device&&p.port===e.fromPort&&p.vlan===v);assert.equal(row?.role,'designated','only designated ports send BPDUs');
  if(e.device===root){assert.equal(F(e,/BPDU/,'Root path cost'),'0');assert.equal(F(e,/BPDU/,'Message age'),'0');}
  else assert.ok(Number(F(e,/BPDU/,'Root path cost'))>0&&Number(F(e,/BPDU/,'Message age'))>=1);
  assert.ok(e.headers![0].fields.some(([k])=>k==='Length')&&!e.headers![0].fields.some(([k])=>k==='EtherType'),'802.3: Length, not EtherType');
  assert.match(F(e,/LLC/,'SNAP protocol ID')??F(e,/LLC/,'DSAP')!,/0x010B \(PVST\+\)|0x42/);}
 // the CLI's Root ID priority is the BPDU's root priority (one fact)
 const sw=sends[0],v=Number(F(sw,/BPDU/,'PVST+ VLAN (originating VLAN TLV)'));const cli=showSpanningTree(b,b.devices.find(d=>d.id===sw.device)!,rt,v);
 assert.ok(cli.includes(`Root ID    Priority    ${F(sw,/BPDU/,'Root bridge ID')!.split(' / ')[0]}`),cli.split('\n').slice(0,4).join('\n'));
 // a BPDU toward a PC is sent (designated port) and discarded there
 const host=r.events.find(e=>e.kind==='STP'&&e.action==='drop');assert.ok(host&&/does not run spanning tree/.test(host.reason!));
});

test('CDP goes only where `show cdp neighbors` on the far side lists the sender; LLDP is EtherType 0x88CC to 01:80:c2:00:00:0e',()=>{
 const b=lab('Campus core / access');const r=hellos(b,['CDP','LLDP']);
 const cdp=r.events.filter(e=>e.kind==='CDP'&&e.action==='send');assert.ok(cdp.length>0);
 for(const e of cdp){const peer=b.devices.find(d=>d.id===e.nextDevice)!;assert.ok(showCdp(b,peer).includes(F(e,'CDP','Device ID')!),`${peer.name} lists ${F(e,'CDP','Device ID')}`);
  assert.equal(e.headers![0].fields.find(([k])=>k==='Destination MAC')![1],'01:00:0c:cc:cc:cc');assert.match(F(e,'LLC + SNAP','SNAP protocol ID')!,/0x2000 \(CDP\)/);}
 const l=r.events.find(e=>e.kind==='LLDP'&&e.action==='send')!;assert.match(l.headers![0].fields.find(([k])=>k==='EtherType')![1],/0x88CC \(LLDP\)/);
 assert.equal(l.headers![0].fields.find(([k])=>k==='Destination MAC')![1],'01:80:c2:00:00:0e');assert.ok(F(l,'LLDP','Time to live'));
 assert.ok(r.events.filter(e=>e.action==='receive').length===r.events.filter(e=>e.action==='send').length,'each one-hop frame is consumed by the neighbour');
});

test('HSRP: only the active router and one standby send hellos; the active one sources the virtual MAC, TTL 1, UDP 1985, 224.0.0.2',()=>{
 const b=lab('Dual ISP · HSRP · EtherChannel campus');const rt=createNetRuntime();const r=hellos(b,['HSRP']);
 const sends=r.events.filter(e=>e.kind==='HSRP'&&e.action==='send');assert.ok(sends.length>=2);
 const byGroup=new Map<string,SimEvent[]>();for(const e of sends){const k=F(e,/HSRP/,'Group')+'|'+F(e,/HSRP/,'Virtual IP address');byGroup.set(k,[...(byGroup.get(k)??[]),e]);}
 for(const [,es] of byGroup){/* an SVI's hello floods out every port of its VLAN: one frame per egress port, one sender */
  const one=(xs:SimEvent[])=>[...new Map(xs.map(e=>[e.device,e])).values()];const act=one(es.filter(e=>/Active/.test(F(e,/HSRP/,'State')!))),stby=one(es.filter(e=>/Standby/.test(F(e,/HSRP/,'State')!)));assert.equal(act.length,1);assert.ok(stby.length<=1);
  const a=act[0];assert.ok(rt.fhrpActive!(b,a.device).some(x=>x.group===F(a,/HSRP/,'Group')),'the sender in Active state is the elected active router');
  assert.match(a.headers![0].fields.find(([k])=>k==='Source MAC')![1],/^00:00:0c:07:ac:|^00:00:0c:9f:f/);
  if(stby[0])assert.doesNotMatch(stby[0].headers![0].fields.find(([k])=>k==='Source MAC')![1],/^00:00:0c:07:ac:|^00:00:0c:9f:f/,'the standby router uses its own interface MAC');
  assert.equal(F(a,'IPv4','TTL'),'1');assert.match(F(a,'IPv4','Destination IP')!,/^224\.0\.0\.(2|102)$/);assert.equal(F(a,'UDP','Destination port'),'1985');}
 assert.ok(r.events.some(e=>e.kind==='HSRP'&&e.action==='drop'&&/has not joined 224\.0\.0\.2/.test(e.reason!)),'a host on the VLAN discards the hello');
 for(const e of r.events.filter(x=>x.kind==='HSRP'&&x.action==='drop'))assert.ok(/is not in HSRP group|has not joined 224\.0\.0\.(2|102) \(the HSRP group\)|STP|spanning|blocking/i.test(e.reason!),e.reason);
});

test('VRRP (Arista campus): only the master advertises, from 00:00:5e:00:01:VRID, protocol 112, TTL 255',()=>{
 const b=lab('Dual ISP campus · Arista');const r=hellos(b,['VRRP']);const s=r.events.filter(e=>e.kind==='VRRP'&&e.action==='send');assert.ok(s.length>=1);
 const g=new Map<string,Set<string>>();for(const e of s){const k=F(e,'VRRP v3','Virtual router ID')+'|'+F(e,'VRRP v3','IPv4 address');g.set(k,(g.get(k)??new Set()).add(e.device));}
 for(const [k,devs] of g)assert.equal(devs.size,1,`one advertiser for ${k}`);
 for(const e of s){assert.match(e.headers![0].fields.find(([k])=>k==='Source MAC')![1],/^00:00:5e:00:01:/);assert.equal(F(e,'IPv4','TTL'),'255');assert.match(F(e,'IPv4','Protocol')!,/^112 \(VRRP\)/);}
});

const M='255.255.255.0',P='255.255.255.252';
const R=(id:string,n:number,ifs:Record<string,[string,string]>,extra:Partial<NetConfig>={}):Device=>({...make('router',n),id,name:id.toUpperCase(),modelKey:'c8300-2n2s-4t2x',net:{ifaces:Object.fromEntries(Object.entries(ifs).map(([p,[ip,m]])=>[p,{ip,mask:m}])),...extra}} as Device);
const pc=(id:string,n:number,ip:string,gw:string):Device=>({...make('workstation',n),id,name:id.toUpperCase(),net:{host:{mode:'static',ip,mask:M,gateway:gw}}} as Device);
const cab=(id:string,a:string,ap:string,z:string,zp:string)=>({id,a:{device:a,port:ap},b:{device:z,port:zp},media:'copper',type:'cat6-ethernet'} as never);
function chain(n1:Partial<NetConfig>,n2:Partial<NetConfig>,n3:Partial<NetConfig>):Board{const b=blank();
 b.devices.push(R('r1',0,{Cu1:['10.0.12.1',P],Cu2:['192.168.1.1',M]},n1),R('r2',1,{Cu1:['10.0.12.2',P],Cu2:['10.0.23.1',P]},n2),R('r3',2,{Cu1:['10.0.23.2',P],Cu2:['192.168.3.1',M]},n3),pc('pc1',3,'192.168.1.10','192.168.1.1'),pc('pc3',4,'192.168.3.10','192.168.3.1'));
 b.cables.push(cab('c1','r1','Cu1','r2','Cu1'),cab('c2','r2','Cu2','r3','Cu1'),cab('c3','pc1','Cu1','r1','Cu2'),cab('c4','pc3','Cu1','r3','Cu2'));return b;}
const rip=(nets:string[]):Partial<NetConfig>=>({rip:{version:2,networks:nets,autoSummary:false}});
const eig=(nets:string[],asn=10):Partial<NetConfig>=>({eigrp:[{asn,family:'ipv4',networks:nets.map(n=>({net:n}))}]});

test('RIPv2 updates: 224.0.0.9, TTL 2, UDP 520, own metric + 1, split horizon; a PC on the LAN discards the update',()=>{
 const b=chain(rip(['10.0.0.0','192.168.1.0']),rip(['10.0.0.0']),rip(['10.0.0.0','192.168.3.0']));const r=hellos(b,['RIP']);
 const up=(dev:string,port:string)=>r.events.find(e=>e.kind==='RIP'&&e.action==='send'&&e.device===dev&&e.fromPort===port)!;
 const r1=up('r1','Cu1');assert.ok(r1,r.output.join());assert.equal(F(r1,'IPv4','Destination IP'),'224.0.0.9');assert.equal(F(r1,'IPv4','TTL'),'2');assert.equal(F(r1,'UDP','Destination port'),'520');
 const routes=r1.headers!.find(h=>h.layer==='RIP v2')!.fields.filter(([k])=>k.startsWith('Route')).map(([,v])=>v);
 assert.ok(routes.includes('192.168.1.0 mask 255.255.255.0 metric 1'),routes.join('\n')+' | '+r.output.join());assert.ok(!routes.some(x=>x.startsWith('10.0.12.0')),'split horizon: not the link\'s own network');
 assert.ok(!routes.some(x=>x.startsWith('192.168.3.0')),'split horizon: learned from R2 on this link, so not sent back to R2');
 const lanUp=up('r1','Cu2').headers!.find(h=>h.layer==='RIP v2')!.fields.map(([,v])=>v);assert.ok(lanUp.includes('192.168.3.0 mask 255.255.255.0 metric 3'),'learned at metric 2, advertised on the LAN as 3: '+lanUp.join());assert.ok(!lanUp.some(x=>x.startsWith('192.168.1.0')));
 const r2=up('r2','Cu2'),r2r=r2.headers!.find(h=>h.layer==='RIP v2')!.fields.map(([,v])=>v);assert.ok(r2r.includes('192.168.1.0 mask 255.255.255.0 metric 2'));assert.ok(!r2r.some(x=>x.startsWith('192.168.3.0')),'split horizon: not back toward R3');
 assert.ok(r.events.some(e=>e.kind==='RIP'&&e.action==='receive'&&e.device==='r2'));
 const lan=r.events.find(e=>e.kind==='RIP'&&e.device==='pc1')!;assert.equal(lan.action,'drop');assert.match(lan.reason!,/has not joined 224\.0\.0\.9/);
 assert.equal(decidingLayer(lan,'host').layer,2);assert.equal(challengesFor(r1,'R1','router')[1].answer,'3');
});

test('EIGRP hellos: 224.0.0.10, protocol 88, TTL 2, AS and K values; a router in another AS ignores them',()=>{
 const b=chain(eig(['10.0.0.0','192.168.1.0']),eig(['10.0.0.0']),eig(['10.0.0.0'],20));const r=hellos(b,['EIGRP']);
 const h=r.events.find(e=>e.kind==='EIGRP'&&e.action==='send'&&e.device==='r1'&&e.fromPort==='Cu1')!;assert.ok(h);
 assert.equal(F(h,'IPv4','Destination IP'),'224.0.0.10');assert.match(F(h,'IPv4','Protocol')!,/^88 \(EIGRP\)/);assert.equal(F(h,'IPv4','TTL'),'2');assert.equal(F(h,'EIGRP','Autonomous system'),'10');assert.equal(F(h,'EIGRP','K values'),'K1=1 K2=0 K3=1 K4=0 K5=0');
 assert.ok(r.events.some(e=>e.kind==='EIGRP'&&e.device==='r2'&&e.action==='receive'));
 const other=r.events.find(e=>e.kind==='EIGRP'&&e.device==='r3'&&e.lastDevice==='r2')!;assert.equal(other.action,'drop');assert.match(other.reason!,/not AS 10/);
});

test('OSPF: one hello per OSPF interface, every neighbour on the link receives it; output counts each protocol',()=>{
 const b=lab('Capstone: HQ + data centre + WAN');const r=hellos(b,['OSPF']);const s=r.events.filter(e=>e.kind==='OSPF'&&e.action==='send');assert.ok(s.length>0);
 assert.equal(new Set(s.map(e=>e.device+'|'+e.fromPort)).size,s.length,'one per interface');
 assert.ok(r.events.filter(e=>e.kind==='OSPF'&&e.action==='receive').length>=s.length);assert.match(r.output.join(),/OSPF: \d+ frames/);
});

test('a big data-center board stays bounded: each protocol keeps at most HELLO_CAP frames and says so',()=>{
 const r=hellos(lab('GB300 AI pod · 144 GPUs'));for(const k of ['STP','LLDP'])assert.ok(r.events.filter(e=>e.kind===k&&e.action==='send').length<=HELLO_CAP);
 assert.match(r.output.join('\n'),/stopped at \d+/);
});

test('Challenge me on hellos: a switch creating a BPDU is layer 2 and "creates and sends it"; a router\'s RIP update is layer 3',()=>{
 const b=lab('Campus core / access');const r=hellos(b,['STP']);const i=r.events.findIndex(e=>e.kind==='STP'&&e.action==='send');const e=r.events[i];
 const q=challengesFor(e,'SW','switch',{transit:Boolean(pduSides(r.events,i).from)});assert.equal(q[0].answer,'send');assert.equal(q[1].answer,'2');
 const rx=r.events.findIndex(x=>x.kind==='STP'&&x.action==='receive');assert.equal(challengesFor(r.events[rx],'SW','switch')[1].answer,'2');
});

// ---- checker round 1: every frame agrees with the CLI the far side (or the sender) prints
import {ports} from '../src/board.ts';
import {show} from './enterprise-kit.ts';
import {headers} from '../src/net/pdu.ts';
const sw=(id:string,n:number,extra:Partial<NetConfig>={}):Device=>({...make('switch',n),id,name:id.toUpperCase(),net:{...extra}} as Device);
function line4(extra:Record<string,Partial<NetConfig>>={}):Board{const b=blank();const ids=['s1','s2','s3','s4'];ids.forEach((id,n)=>b.devices.push(sw(id,n,id==='s1'?{stpVlan:{'1':4096},...extra[id]} as never:extra[id])));
 for(let k=0;k<3;k++){const a=b.devices[k],z=b.devices[k+1];b.cables.push(cab('l'+k,a.id,ports(a)[1],z.id,ports(z)[0]));}return b;}

test('Junos runs one IEEE RSTP instance: BPDUs to 01:80:c2:00:00:00, LLC 0x42, no sys-id-ext, port ID as `show spanning-tree interface`',()=>{
 const b=lab('Dual ISP campus · Juniper');const rt=createNetRuntime();const r=hellos(b,['STP']);
 const j=r.events.filter(e=>e.kind==='STP'&&e.action==='send'&&/junos|qfx|ex\d/i.test(JSON.stringify(b.devices.find(d=>d.id===e.device)?.modelKey??'')+b.devices.find(d=>d.id===e.device)?.reference));
 const e=j[0]??r.events.find(x=>x.kind==='STP'&&x.action==='send'&&/RSTP/.test(x.summary));assert.ok(e,'a Junos BPDU');
 assert.equal(e.headers![0].fields.find(([k])=>k==='Destination MAC')![1],'01:80:c2:00:00:00');assert.match(F(e,'LLC','DSAP')!,/^0x42/);assert.equal(F(e,/BPDU/,'PVST+ VLAN (originating VLAN TLV)'),undefined);
 const cli=show(b,e.device,'show spanning-tree bridge',rt);const rootCli=/Root ID\s+:\s+(\d+)\./.exec(cli)?.[1],bridgeCli=/Bridge ID\s+:\s+(\d+)\./.exec(cli)?.[1];
 assert.equal(F(e,/BPDU/,'Root bridge ID')!.split(' / ')[0],rootCli,cli);assert.equal(F(e,/BPDU/,'Bridge ID')!.split(' / ')[0],bridgeCli);
 assert.match(F(e,/BPDU/,'Port ID')!,/^128:\d+$/);assert.ok(show(b,e.device,'show spanning-tree interface',rt).includes(F(e,/BPDU/,'Port ID')!));
 assert.equal(new Set(r.events.filter(x=>x.kind==='STP'&&x.action==='send'&&x.device===e.device).map(x=>x.fromPort)).size,r.events.filter(x=>x.kind==='STP'&&x.action==='send'&&x.device===e.device).length,'one BPDU per port');
});

test('four switches in a line: BPDU root path cost and message age grow hop by hop and match `show spanning-tree` Cost; a VLAN with STP off sends nothing',()=>{
 const b=line4();const rt=createNetRuntime(),r=hellos(b,['STP']);const by=(id:string)=>r.events.find(e=>e.kind==='STP'&&e.action==='send'&&e.device===id&&!/VLAN (?!1\b)/.test(e.summary))!;
 const costs=['s1','s2','s3'].map(id=>Number(F(by(id),/BPDU/,'Root path cost'))),ages=['s1','s2','s3'].map(id=>Number(F(by(id),/BPDU/,'Message age')));
 assert.equal(costs[0],0);assert.ok(costs[1]>0&&costs[2]===2*costs[1],costs.join());assert.deepEqual(ages,[0,1,2]);
 const s4=show(b,'s4','show spanning-tree vlan 1',rt);assert.ok(s4.includes(`Cost        ${3*costs[1]}`),'S4 is three hops from the root: '+s4.split('\n').slice(0,5).join(' | '));
 const off=line4({s3:{stp:{disabledVlans:[1]}} as never});const ro=hellos(off,['STP']);assert.ok(!ro.events.some(e=>e.kind==='STP'&&e.action==='send'&&e.device==='s3'),'no spanning-tree vlan 1: S3 sends no BPDU');
});

test('HSRP header codes: v1 version 0 with states 16 / 8; v2 version 2 with states 6 / 5; configured hello and hold',()=>{
 const H=(version:1|2,state:'Active'|'Standby')=>headers({ip:{src:'10.0.0.2',dst:'224.0.0.2',ttl:1,proto:17},udp:{sport:1985,dport:1985,len:28},hsrp:{version,state,priority:110,group:1,auth:'cisco',vip:'10.0.0.1',hello:1,hold:4}}).find(h=>/HSRP/.test(h.layer))!.fields;
 const f=(fs:[string,string][],k:string)=>fs.find(([n])=>n===k)![1];
 assert.equal(f(H(1,'Active'),'Version'),'0');assert.equal(f(H(1,'Active'),'State'),'16 (Active)');assert.equal(f(H(1,'Standby'),'State'),'8 (Standby)');
 assert.equal(f(H(2,'Active'),'Version'),'2');assert.equal(f(H(2,'Active'),'State'),'6 (Active)');assert.equal(f(H(2,'Standby'),'State'),'5 (Standby)');
 assert.equal(f(H(1,'Active'),'Hello time'),'1 seconds');assert.equal(f(H(1,'Active'),'Hold time'),'4 seconds');
});

test('RIP receivers follow `ip rip receive version`; a passive interface still listens; Challenge on R2\'s own update is "send", layer 3',()=>{
 const mix=chain({rip:{version:1,networks:['10.0.0.0','192.168.1.0']}} as never,rip(['10.0.0.0']),rip(['10.0.0.0','192.168.3.0']));
 const r=hellos(mix,['RIP']);const v1at2=r.events.find(e=>e.kind==='RIP'&&e.device==='r2'&&e.lastDevice==='r1')!;assert.equal(v1at2.action,'drop');assert.match(v1at2.reason!,/accepts only version 2/);
 const pas=chain(rip(['10.0.0.0','192.168.1.0']),{rip:{version:2,networks:['10.0.0.0'],autoSummary:false,passive:['GigabitEthernet0/0/0']}} as never,rip(['10.0.0.0','192.168.3.0']));
 const rp=hellos(pas,['RIP']);assert.equal(rp.events.find(e=>e.kind==='RIP'&&e.device==='r2'&&e.lastDevice==='r1')?.action,'receive','passive: R2 sends nothing on Gi0/0/0 but still hears R1');
 assert.ok(!rp.events.some(e=>e.kind==='RIP'&&e.action==='send'&&e.device==='r2'&&e.fromPort==='Cu1'));
 const ok=hellos(chain(rip(['10.0.0.0','192.168.1.0']),rip(['10.0.0.0']),rip(['10.0.0.0','192.168.3.0'])),['RIP']);const i=ok.events.findIndex(e=>e.kind==='RIP'&&e.action==='send'&&e.device==='r2');
 const s=pduSides(ok.events,i);const q=challengesFor(ok.events[i],'R2','router',{transit:Boolean(s.from),continues:Boolean(s.continues)});assert.equal(q[0].answer,'send');assert.equal(q[1].answer,'3');assert.doesNotMatch(q[1].explain,/TTL went down/);
});

test('EIGRP other-AS and HSRP host drops get truthful Challenge layers; CDP and LLDP match the far side\'s CLI',()=>{
 const b=chain(eig(['10.0.0.0','192.168.1.0']),eig(['10.0.0.0']),eig(['10.0.0.0'],20));const r=hellos(b,['EIGRP']);const other=r.events.find(e=>e.kind==='EIGRP'&&e.device==='r3'&&e.action==='drop')!;
 const d=decidingLayer(other,'router');assert.equal(d.layer,3);assert.match(d.why,/not AS 10/);
 const hb=lab('Dual ISP · HSRP · EtherChannel campus');const hr=hellos(hb,['HSRP']);const hd=hr.events.find(e=>e.kind==='HSRP'&&e.action==='drop'&&/network card/.test(e.reason!))!;assert.equal(decidingLayer(hd,'host').layer,2);
 const cb=lab('Capstone: HQ + data centre + WAN');const rt=createNetRuntime();const cr=hellos(cb,['CDP','LLDP']);
 for(const e of cr.events.filter(x=>x.kind==='CDP'&&x.action==='send').slice(0,12)){const det=show(cb,e.nextDevice!,'show cdp neighbors detail',rt);const blk=det.split(/-{5,}/).find(x=>x.includes(`Device ID: ${F(e,'CDP','Device ID')}\n`))??'';
  assert.ok(blk,`${F(e,'CDP','Device ID')} in ${name(cb,e.nextDevice)}'s CDP detail`);if(F(e,'CDP','Addresses'))assert.ok(blk.includes(`IP address: ${F(e,'CDP','Addresses')}`),blk);}
 const l=cr.events.find(x=>x.kind==='LLDP'&&x.action==='send')!;assert.match(F(l,'LLDP','System capabilities')!,/^(Router|Bridge(, Router)?|Bridge, Telephone|WLAN Access Point|Station)$/);
});

test('checker round 2: the active HSRP router receives the standby\'s hello; a stack is one bridge; IOS MST prints MST0 like its BPDU',()=>{
 const hb=lab('Dual ISP · HSRP · EtherChannel campus');const hr=hellos(hb,['HSRP']);
 for(const e of hr.events.filter(x=>x.kind==='HSRP'&&x.action==='drop'))assert.ok(!/is not in HSRP group/.test(e.reason!)||!hr.events.some(s=>s.kind==='HSRP'&&s.action==='send'&&s.device===e.device),`${name(hb,e.device)} sends HSRP hellos itself, so it is in the group: ${e.reason}`);
 const asw=hb.devices.find(d=>d.name==='A-SW1');if(asw){const dr=hr.events.find(e=>e.kind==='HSRP'&&e.action==='drop'&&e.device===asw.id&&!/STP/.test(e.reason!));if(dr){assert.match(dr.reason!,/has not joined 224\.0\.0\.(2|102)/);assert.equal(decidingLayer(dr,'switch').layer,2,'no HSRP at all: discarded at layer 2');}}
 const stb=hr.events.find(x=>x.kind==='HSRP'&&x.action==='send'&&/Standby/.test(F(x,/HSRP/,'State')!))!;const act=hr.events.find(x=>x.kind==='HSRP'&&x.action==='send'&&/Active/.test(F(x,/HSRP/,'State')!)&&F(x,/HSRP/,'Group')===F(stb,/HSRP/,'Group'))!;
 const k=hr.events.indexOf(stb);let got=false;for(let j=k+1;j<hr.events.length;j++){const e=hr.events[j];if(e.action==='send'&&e!==stb)break;if(e.device===act.device&&e.action==='receive')got=true;}assert.ok(got,'the active router takes the standby\'s hello');
 // a stack (ST1+ST2) with its root port on ST2: ST1 is not the root, in the CLI and in its BPDUs
 const b=blank();let n=0;const S=(id:string,extra:Partial<Device>={})=>{const d={...make('switch',n++),id,name:id.toUpperCase(),...extra} as Device;b.devices.push(d);return d;};
 S('st1');S('st2',{stackOn:'st1',stackBackplane:true} as never);S('s3',{net:{stpVlan:{'1':4096}}} as never);S('s4');
 b.cables.push(cab('x1','st2',ports(b.devices[1])[0],'s3',ports(b.devices[2])[0]),cab('x2','st1',ports(b.devices[0])[1],'s4',ports(b.devices[3])[0]));
 const rt=createNetRuntime(),root=rt.stp(b).rootBridge[1];assert.equal(root,'s3');
 assert.equal((rt as unknown as {stpRootPath:(b:Board,id:string,v:number)=>{root:string}}).stpRootPath(b,'st1',1).root,'s3');
 assert.doesNotMatch(show(b,'st1','show spanning-tree vlan 1',rt),/This bridge is the root/);
 const bp=hellos(b,['STP']).events.find(e=>e.kind==='STP'&&e.action==='send'&&e.device==='st1');if(bp)assert.ok(F(bp,/BPDU/,'Root bridge ID')!.endsWith(macFor('s3','')),'ST1\'s BPDU names S3 as root');
 // IOS in MST mode: MST0, protocol mstp, instance-0 priority with sys-id-ext 0 — the BPDU's root priority
 const m=line4();for(const d of m.devices)d.net={...(d.net??{}),stp:{mode:'mst'}} as never;(m.devices[3].net as {mst?:unknown}).mst={priority:{'0':0}};
 const rm=createNetRuntime(),cli=show(m,'s1','show spanning-tree',rm);assert.match(cli,/^MST0/m);assert.match(cli,/protocol mstp/);
 const be=hellos(m,['STP']).events.find(e=>e.kind==='STP'&&e.action==='send')!;const rootP=F(be,/BPDU/,'Root bridge ID')!.split(' / ')[0];assert.ok(cli.includes(`Root ID    Priority    ${rootP}\n`),cli.split('\n').slice(0,4).join(' | ')+' vs BPDU '+rootP);
});
