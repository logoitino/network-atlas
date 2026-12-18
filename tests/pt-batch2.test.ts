/* Packet Tracer parity batch 2: Inbound / Outbound PDU details with what each device changed, IPv6 / ICMPv6 / NDP headers,
   and "Challenge me" answers that always agree with the recorded event. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {LAB_PRESETS} from '../src/labs.ts';
import {pduSides,fieldChanges,inboundOf} from '../src/net/pduView.ts';
import {headers} from '../src/net/pdu.ts';
import {solicitedMac} from '../src/net/ipv6.ts';
import {challengesFor,decidingLayer,effectiveAction,ACTION_TEXT} from '../src/learn/pduChallenge.ts';
import type {NetConfig,Ip6If,SimEvent} from '../src/net/types.ts';

const routed=()=>{const b=LAB_PRESETS.find(l=>l.label==='Inter-VLAN routing')!.make();const id=(n:string)=>b.devices.find(d=>d.name===n)!.id;
 const dst=(b.devices.find(d=>d.name==='PC2')!.net as {host:{ip:string}}).host.ip;return {b,id,r:createNetRuntime().ping(b,id('PC1'),dst,{count:3})};};

test('inbound / outbound: a router hop shows TTL −1, a rebuilt Ethernet header and the new VLAN; a switch only adds or removes the tag',()=>{
 const {r,id}=routed();assert.ok(r.ok);const ev=r.events;
 const hop=ev.findIndex(e=>e.device===id('R1')&&e.kind==='ICMP'&&e.nextDevice);assert.ok(hop>0);
 const s=pduSides(ev,hop);assert.ok(s.inbound&&s.outbound);assert.equal(s.from,id('SW1'));
 assert.ok(s.changes.some(c=>/^TTL 128 → 127/.test(c)),s.changes.join('\n'));
 assert.ok(s.changes.some(c=>/^Source MAC/.test(c))&&s.changes.some(c=>/^Destination MAC/.test(c)));
 assert.ok(s.changes.some(c=>/^VLAN tag 10 → 20/.test(c)||/^VLAN tag 20 → 10/.test(c)));
 const sw=ev.findIndex((e,i)=>i>hop&&e.device===id('SW1')&&e.kind==='ICMP'&&e.nextDevice===id('PC2'));
 const s2=pduSides(ev,sw);assert.deepEqual(s2.changes.filter(c=>!/^802\.1Q tag removed/.test(c)),[],'a switch never touches TTL or MACs');assert.ok(s2.changes.some(c=>/tag removed \(was VLAN 20\)/.test(c)));
});

test('a PDU a device creates has no inbound frame; a receive or a drop has no outbound frame',()=>{
 const {r,id}=routed();const ev=r.events;
 const first=ev.findIndex(e=>e.device===id('PC1')&&e.action==='send');assert.equal(pduSides(ev,first).inbound,undefined);assert.ok(pduSides(ev,first).outbound);
 const arpReply=ev.findIndex(e=>e.kind==='ARP'&&e.device===id('R1')&&e.action==='send');if(arpReply>=0)assert.equal(inboundOf(ev,arpReply),undefined,'an ARP reply is a new frame, not the request rebuilt');
 const rx=ev.findIndex(e=>e.action==='receive');const sr=pduSides(ev,rx);assert.ok(sr.inbound);assert.equal(sr.outbound,undefined);assert.deepEqual(sr.changes,[]);
 const dr=ev.findIndex(e=>e.action==='drop');if(dr>=0){assert.ok(pduSides(ev,dr).inbound);assert.equal(pduSides(ev,dr).outbound,undefined);}
});

test('fieldChanges explains NAT and leaves an unchanged frame alone',()=>{
 const a=headers({ip:{src:'10.0.0.5',dst:'8.8.8.8',ttl:64,proto:1},icmp:{type:8,code:0,id:1,seq:1}},{src:'aa:aa:aa:aa:aa:aa',dst:'bb:bb:bb:bb:bb:bb',tag:null});
 const b=headers({ip:{src:'203.0.113.2',dst:'8.8.8.8',ttl:63,proto:1},icmp:{type:8,code:0,id:1,seq:1}},{src:'cc:cc:cc:cc:cc:cc',dst:'dd:dd:dd:dd:dd:dd',tag:null});
 const ch=fieldChanges(a,b);assert.ok(ch.some(c=>/^Source IP 10\.0\.0\.5 → 203\.0\.113\.2: NAT/.test(c)),ch.join('\n'));assert.ok(ch.some(c=>/^TTL 64 → 63/.test(c)));
 assert.deepEqual(fieldChanges(a,a),[]);
 assert.match(a[0].fields.find(([k])=>k==='FCS')![1],/^0x[0-9A-F]{8}$/,'the FCS is an unsigned 32-bit value');
 const pat=headers({ip:{src:'203.0.113.2',dst:'8.8.8.8',ttl:63,proto:1},icmp:{type:8,code:0,id:7,seq:1}},{src:'cc:cc:cc:cc:cc:cc',dst:'dd:dd:dd:dd:dd:dd',tag:null});
 assert.ok(fieldChanges(a,pat).some(c=>/^ICMP identifier 1 → 7: PAT/.test(c)));
});

test('IPv6: ICMPv6 frames carry EtherType 0x86DD, an IPv6 header with hop limit and an ICMPv6 header; NDP shows its target and the solicited-node MAC',()=>{
 const R=(id:string,n:number,net:Partial<NetConfig>):Device=>({...make('router',n),id,name:id.toUpperCase(),modelKey:'c8300-2n2s-4t2x',net} as Device);
 const v6=(addr:string):{ipv6:Ip6If}=>({ipv6:{addresses:[{addr,len:64}]}});
 const cab=(id:string,a:string,ap:string,z:string,zp:string)=>({id,a:{device:a,port:ap},b:{device:z,port:zp},media:'copper',type:'cat6-ethernet'} as never);
 const b:Board=blank();b.devices.push(R('r1',0,{ipv6Routing:true,ifaces:{Cu1:v6('2001:db8:12::1'),Cu2:v6('2001:db8:1::1')}}),R('r2',1,{ipv6Routing:true,ifaces:{Cu1:v6('2001:db8:12::2'),Cu2:v6('2001:db8:2::1')}}));
 b.cables.push(cab('c1','r1','Cu1','r2','Cu1'));
 const r=createNetRuntime().ping(b,'r1','2001:db8:12::2',{count:2});assert.ok(r.ok,r.output.join('\n'));
 const echo=r.events.find(e=>e.kind==='ICMPv6'&&e.headers?.length)!;assert.ok(echo,'ICMPv6 events carry headers');
 const eth=echo.headers![0];assert.match(eth.fields.find(([k])=>k==='EtherType')![1],/0x86DD/);
 const ip6=echo.headers!.find(h=>h.layer==='IPv6')!;assert.ok(ip6.fields.some(([k,v])=>k==='Next header'&&/58 \(ICMPv6\)/.test(v)));assert.ok(ip6.fields.some(([k])=>k==='Hop limit'));
 assert.ok(echo.headers!.find(h=>h.layer==='ICMPv6')!.fields.some(([k,v])=>k==='Type'&&/^12[89] \(Echo (Request|Reply)\)/.test(v)));
 const ns=r.events.find(e=>e.kind==='NDP'&&/NS/.test(e.summary));if(ns){assert.ok(ns.headers?.length,'NDP NS has headers');assert.ok(ns.headers!.find(h=>h.layer==='ICMPv6')!.fields.some(([k,v])=>k==='Target address'&&v==='2001:db8:12::2'));assert.match(ns.headers![0].fields.find(([k])=>k==='Destination MAC')![1],/^33:33:ff:/);}
 assert.equal(solicitedMac('2001:db8::1:2'),'33:33:ff:01:00:02');
});

test('Challenge me: answers match what the device really does — a router forwards a transit packet, never "creates" it',()=>{
 const {r,id,b}=routed();const role=(dv:string)=>{const d=b.devices.find(x=>x.id===dv)!;return d.kind==='switch'?'switch':d.kind==='router'?'router':'host';};
 for(let i=0;i<r.events.length;i++){const e=r.events[i];const s=pduSides(r.events,i);const cx={routed:s.changes.some(c=>/^TTL/.test(c)),transit:Boolean(s.from),continues:Boolean(s.continues),thenDrops:Boolean(s.thenDrops)};const qs=challengesFor(e,'X',role(e.device) as never,cx);
  assert.equal(qs[0].answer,effectiveAction(e,cx));assert.ok(qs[0].choices.some(c=>c.id===qs[0].answer)&&qs[0].choices.length>=3&&qs[0].choices.length<=4,e.action);
  assert.equal(new Set(qs[0].choices.map(c=>c.id)).size,qs[0].choices.length);assert.ok(qs[1].choices.some(c=>c.id===qs[1].answer));
  if(role(e.device)==='router'&&e.kind==='ICMP'&&(e.action==='send'||e.action==='receive'))assert.notEqual(qs[0].answer,'send','a router never creates the echo it routes');}
 const hop=r.events.findIndex(e=>e.device===id('R1')&&e.kind==='ICMP'&&e.action==='send'&&pduSides(r.events,r.events.indexOf(e)).from);assert.ok(hop>0);
 const hs=pduSides(r.events,hop),hq=challengesFor(r.events[hop],'R1','router',{routed:true,transit:true});assert.equal(hq[0].answer,'forward');assert.equal(hq[1].answer,'3');assert.ok(hs.from);
 const rx=r.events.findIndex(e=>e.device===id('R1')&&e.kind==='ICMP'&&e.action==='receive'&&pduSides(r.events,r.events.indexOf(e)).continues);assert.ok(rx>0,'the router receive before its send is linked to it');
 const first=r.events.findIndex(e=>e.device===id('R1')&&e.kind==='ICMP'&&e.action==='receive');assert.ok(pduSides(r.events,first).thenDrops,'the first echo is dropped while ARP resolves');
 assert.equal(effectiveAction(r.events[first],{thenDrops:true}),'drop');
 const fs=pduSides(r.events,first);assert.match(fs.dropReason??'',/ARP/);
 const fq=challengesFor(r.events[first],'R1','router',{thenDrops:true,dropReason:fs.dropReason});assert.equal(fq[0].answer,'drop');assert.equal(fq[1].answer,'3');assert.match(fq[0].explain,/ARP/);
 assert.equal(decidingLayer({action:'receive',reason:'',kind:'ICMP'} as SimEvent,'switch',{thenDrops:true,dropReason:'no route to 10.9.9.9'}).layer,3,'an L3 switch that drops for lack of a route decided at layer 3');
 assert.equal(decidingLayer({action:'send',reason:'',kind:'ICMP'} as SimEvent,'switch').layer,3,'a switch that creates its own IP packet (from a VLAN interface) is a layer 3 decision');
 assert.equal(decidingLayer({action:'reply',reason:'',kind:'ICMP'} as SimEvent,'switch').layer,3);
 assert.equal(decidingLayer({action:'send',reason:'',kind:'ARP'} as SimEvent,'switch').layer,3,'a switch asking ARP from its VLAN interface');assert.equal(decidingLayer({action:'flood',reason:'',kind:'ARP'} as SimEvent,'switch').layer,2,'flooding someone else\'s ARP');
 const swf=r.events.findIndex(e=>e.device===id('SW1')&&e.action==='forward');assert.equal(challengesFor(r.events[swf],'SW1','switch')[1].answer,'2');
 const L=(reason:string,role:'router'|'switch'|'host'='router',kind='ICMP',action:SimEvent['action']='drop')=>decidingLayer({action,reason,kind} as SimEvent,role).layer;
 assert.equal(L('denied by access-list 101 (tcp port 80)'),4);assert.equal(L('denied by ACL ZONE-wan2 line 20 on wan2 in'),3,'a line number is not a port');
 assert.equal(L('Port blocking by STP','switch'),2);assert.equal(L('Gi0/1 has no cable connected','switch'),1);
 assert.equal(L('giant: 1600-byte packet exceeds MTU 1500 on Gi1/0/1','switch'),2);assert.equal(L('ARP for 10.0.20.12 was unresolved: packet dropped while ARP completes (IOS behaviour)','switch'),3);
 assert.equal(L('no IP address on the receiving interface','host'),3);assert.match(decidingLayer({action:'drop',reason:'no IP address on the receiving interface',kind:'ICMP'} as SimEvent,'host').why,/no IP address/);
 assert.equal(L('blocked by IPS signature 2021','router','HTTP'),7);
 for(const v of Object.values(ACTION_TEXT))assert.ok(v.length>8);
});
