/* Failover timing: HSRP hold, VRRP master-down, firewall HA heartbeat, MLAG reload-delay, OSPF dead / BFD — in rt.fail's
   timeline, the device logs and the performance report. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNetRuntime,type NetRuntimeX} from '../src/net/engine.ts';
import {convergenceOf} from '../src/net/convergence.ts';
import {performanceReport} from '../src/net/perf.ts';
import {newLab,place,cable,type Lab} from './scenario-net-kit.ts';

const dev=(L:Lab,id:string)=>L.b.devices.find(d=>d.id===id)!;
const M24='255.255.255.0';
function fhrp(a:Record<string,unknown>,b:Record<string,unknown>):Lab{
 const L=newLab();place(L,'router','R1','c8300');place(L,'router','R2','c8300');place(L,'switch','SW','c9300-48p');place(L,'workstation','PC','optiplex-7010t');
 cable(L,'r1','Cu1','sw','Cu1');cable(L,'r2','Cu1','sw','Cu2');cable(L,'pc','Cu1','sw','Cu3');
 dev(L,'r1').net={ifaces:{Cu1:{ip:'10.0.0.2',mask:M24,standby:{'10':{ip:'10.0.0.1',priority:110,...a}}}}} as never;
 dev(L,'r2').net={ifaces:{Cu1:{ip:'10.0.0.3',mask:M24,standby:{'10':{ip:'10.0.0.1',priority:100,...b}}}}} as never;
 dev(L,'pc').net={host:{mode:'static',ip:'10.0.0.10',mask:M24,gateway:'10.0.0.1'}} as never;return L;}

test('HSRP: default hold 10 s vs tuned 1/3 s; preempt brings the active back on return; VRRP master-down = 3 × advert + skew',()=>{
 const def=convergenceOf(fhrp({},{}).b).find(x=>x.kind==='hsrp')!;assert.equal(def.failoverMs,10000);assert.equal(def.active,'r1');assert.equal(def.recoverMs,undefined,'no preempt');
 const fast=convergenceOf(fhrp({hello:1,hold:3,preempt:true},{hello:1,hold:3}).b).find(x=>x.kind==='hsrp')!;assert.equal(fast.failoverMs,3000);assert.equal(fast.recoverMs,1000);
 const v=convergenceOf(fhrp({proto:'vrrp',adv:1},{proto:'vrrp',adv:1}).b).find(x=>x.kind==='vrrp')!;assert.equal(v.failoverMs,Math.round((3+(256-100)/256)*1000));
 const rt=createNetRuntime() as NetRuntimeX;const L=fhrp({hello:1,hold:3,preempt:true},{hello:1,hold:3});const r=rt.fail(L.b,'r1',{recoverAfterS:60});
 assert.equal(r.outageMs,3000);assert.equal(r.lostPings,3);assert.ok(r.timeline.some(t=>t.tMs===3000&&/takes over/.test(t.event)));assert.ok(r.timeline.some(t=>t.tMs===61000&&/preempts/.test(t.event)));
 assert.ok(rt.syslog('r2').some(l=>/%HSRP-5-STATECHANGE: .*Standby -> Active/.test(l)),'log on the new active');assert.ok(r.events.length>=3&&r.events.every(e=>typeof e.time==='number'));
 assert.ok(performanceReport(fhrp({},{}).b).notes.some(n=>/10 s to converge/.test(n)),'perf report warns about slow default timers');});

test('MLAG: the survivor keeps forwarding at once; a reloading peer holds its MLAG ports down for reload-delay',async()=>{
 const {newLab:nl}=await import('./scenario-net-kit.ts');void nl;
 const L=newLab();place(L,'switch','A','arista-7050sx3-48yc8');place(L,'switch','B','arista-7050sx3-48yc8');cable(L,'a','Fo49','b','Fo49','qsfp28-dac');
 for(const id of ['a','b'])dev(L,id).net={ifaces:{Fo49:{channelGroup:{id:1000,mode:'active'}}},eos:{mlag:{domain:'M1',peerLink:'Port-Channel1000',reloadDelay:240}}} as never;
 const m=convergenceOf(L.b).find(x=>x.kind==='mlag')!;assert.ok(m.failoverMs<1000);assert.equal(m.recoverMs,240000);
 const r=(createNetRuntime() as NetRuntimeX).fail(L.b,m.active,{recoverAfterS:10});assert.ok(r.timeline.some(t=>t.tMs===250000&&/reload-delay over/.test(t.event)));});

test('OSPF: dead interval 40 s by default when the link stays up; BFD cuts it to sub-second',()=>{
 const L=newLab();place(L,'router','R1','c8300');place(L,'router','R2','c8300');cable(L,'r1','Cu1','r2','Cu1');
 dev(L,'r1').net={ifaces:{Cu1:{ip:'10.1.0.1',mask:'255.255.255.252'}},ospf:{pid:1,networks:[{net:'10.1.0.0',wildcard:'0.0.0.3',area:0}]}} as never;
 dev(L,'r2').net={ifaces:{Cu1:{ip:'10.1.0.2',mask:'255.255.255.252'}},ospf:{pid:1,networks:[{net:'10.1.0.0',wildcard:'0.0.0.3',area:0}]}} as never;
 const o=convergenceOf(L.b).find(x=>x.kind==='ospf');assert.ok(o&&o.failoverMs===40050,JSON.stringify(o)); /* dead 40 s + default SPF start 50 ms */
 (dev(L,'r1').net!.ifaces!.Cu1 as {bfd?:boolean}).bfd=true;assert.ok(convergenceOf(L.b).find(x=>x.kind==='ospf')!.failoverMs<1000);});

test('CLI shapes: BFD timers {tx,rx,mult}, OSPF spf throttle start, BGP timers {keepalive,hold}',()=>{
 const L=newLab();place(L,'router','R1','c8300');place(L,'router','R2','c8300');cable(L,'r1','Cu1','r2','Cu1');
 const nb=(ip:string,asn:number)=>({ip,remoteAs:asn,timers:{keepalive:3,hold:9}});
 dev(L,'r1').net={ifaces:{Cu1:{ip:'10.1.0.1',mask:'255.255.255.252',bfd:true,bfdTimers:{tx:300,rx:300,mult:3}}},ospf:{pid:1,spf:{start:100},networks:[{net:'10.1.0.0',wildcard:'0.0.0.3',area:0}]},bgp:{asn:65001,neighbors:[nb('10.1.0.2',65002)],networks:[]}} as never;
 dev(L,'r2').net={ifaces:{Cu1:{ip:'10.1.0.2',mask:'255.255.255.252'}},ospf:{pid:1,networks:[{net:'10.1.0.0',wildcard:'0.0.0.3',area:0}]},bgp:{asn:65002,neighbors:[nb('10.1.0.1',65001)],networks:[]}} as never;
 const cv=convergenceOf(L.b);assert.equal(cv.find(x=>x.kind==='ospf')!.failoverMs,900+100);assert.equal(cv.find(x=>x.kind==='bgp')!.failoverMs,9000);});

test('rt.fail drives the sim clock: pings right after the failure are lost until the HSRP hold time expires, then flow via the standby',()=>{
 const L=fhrp({hello:1,hold:3},{hello:1,hold:3});const rt=createNetRuntime() as NetRuntimeX;assert.ok(rt.ping(L.b,'pc','10.0.0.1',{count:2}).ok);
 const f=rt.fail(L.b,'r1');const r=rt.ping(f.board,'pc','10.0.0.1',{count:6});const got=r.replies!.map(x=>x.type);
 assert.equal(got[0],'timeout','first echo lost: hold timer still running');assert.ok(got.slice(-2).every(t=>t==='echo-reply'),JSON.stringify(got));
 const lost=got.filter(t=>t==='timeout').length;assert.ok(lost>=2&&lost<=3,`${lost} lost of 6 at 1/s with a 3 s hold`);assert.ok(r.events.some(e=>e.action==='drop'&&/failover in progress|hold time/.test(e.reason??'')));
 // default 10 s hold: a 4-echo ping right after the failure loses everything
 const D=fhrp({},{});const rd=createNetRuntime() as NetRuntimeX;rd.ping(D.b,'pc','10.0.0.1',{count:1});const fd=rd.fail(D.b,'r1');assert.equal(rd.ping(fd.board,'pc','10.0.0.1',{count:4}).ok,false);});

test('SPF throttle: repeated failures back off — start, then hold, 2×hold … capped at max',async()=>{
 const {spfDelay}=await import('../src/net/convergence.ts');assert.deepEqual([0,1,2,3,10].map(n=>spfDelay({start:50,hold:200,max:5000},n)),[50,200,400,800,5000]);
 const L=newLab();place(L,'router','R1','c8300');place(L,'router','R2','c8300');cable(L,'r1','Cu1','r2','Cu1');
 for(const [id,ip] of [['r1','10.1.0.1'],['r2','10.1.0.2']] as const)dev(L,id).net={ifaces:{Cu1:{ip,mask:'255.255.255.252',bfd:true}},ospf:{pid:1,spf:{start:50,hold:200,max:5000},networks:[{net:'10.1.0.0',wildcard:'0.0.0.3',area:0}]}} as never;
 const rt=createNetRuntime() as NetRuntimeX;const t=[1,2,3].map(()=>rt.fail(L.b,'r2').items.find(x=>x.kind==='ospf')!.failoverMs);assert.deepEqual(t,[150+50,150+200,150+400]);});
