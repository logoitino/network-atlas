/* StackWise Virtual: two Catalyst 9500s in one SVL domain are one logical switch (one control plane, MEC across both chassis);
   SVL loss with fast-hello DAD puts the standby into recovery mode; without DAD both go active (dual-active). */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildCtx,svlState} from '../src/net/topology.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {newLab,place,cable,type Lab} from './scenario-net-kit.ts';

const dev=(L:Lab,id:string)=>L.b.devices.find(d=>d.id===id)!;
function svl(opts:{dad?:boolean;svlUp?:boolean}={}):Lab{const L=newLab();place(L,'switch','C1','c9500-48y4c');place(L,'switch','C2','c9500-48y4c');place(L,'server','SRV','r760');place(L,'server','PC','r760');
 cable(L,'c1','Fo1','c2','Fo1');cable(L,'c1','Fo2','c2','Fo2');if(opts.dad)cable(L,'c1','Fo3','c2','Fo3');
 cable(L,'srv','Fo1','c1','Fo5');cable(L,'srv','Fo2','c2','Fo5');cable(L,'pc','Fo1','c1','Fo6');
 for(const [id,pr,sn] of [['c1',15,1],['c2',1,2]] as const){const d=dev(L,id);d.portProfiles={Fo5:{mode:'access',vlan:10},Fo6:{mode:'access',vlan:10}};
  d.net={vlans:{'10':'DATA'},svl:{domain:1,links:['Fo1','Fo2'],...(opts.dad?{dad:['Fo3']}:{}),priority:pr,switchNumber:sn},ifaces:{Fo5:{channelGroup:{id:10,mode:'active'}}}} as never;if(opts.svlUp===false)d.disabled=['Fo1','Fo2'];}
 dev(L,'srv').net={host:{mode:'static',ip:'10.0.10.20',mask:'255.255.255.0'},hostExtra:{bond:{name:'bond0',mode:'802.3ad',members:['Fo1','Fo2']}}} as never;
 dev(L,'pc').net={host:{mode:'static',ip:'10.0.10.10',mask:'255.255.255.0'}} as never;return L;}
const mec=(L:Lab)=>buildCtx(L.b).channels.find(c=>c.dev==='srv')!;

test('SVL up: one logical switch (active/standby by priority), the server MEC bundles across both chassis',()=>{
 const L=svl();const a=svlState(L.b,dev(L,'c1')),s=svlState(L.b,dev(L,'c2'));assert.ok(a.formed&&a.role==='active'&&s.role==='standby',JSON.stringify([a,s]));
 const m=mec(L);assert.ok(m.up&&m.members.every(x=>x.state==='P'),JSON.stringify(m.members));assert.ok(buildCtx(L.b).links.some(l=>l.stack&&l.id.includes('c1')&&l.id.includes('c2')),'one control plane (virtual stack link)');
 assert.ok(createNetRuntime().ping(L.b,'pc','10.0.10.20',{count:3}).ok);});

test('SVL down with fast-hello DAD: the standby goes into recovery mode — its ports shut, the MEC keeps the active member',()=>{
 const L=svl({dad:true,svlUp:false});const s=svlState(L.b,dev(L,'c2'));assert.ok(s.recovery&&/recovery mode/.test(s.reason));
 const m=mec(L);assert.ok(m.members.some(x=>x.state==='P')&&m.members.some(x=>x.state==='D'),JSON.stringify(m.members));assert.ok(createNetRuntime().ping(L.b,'pc','10.0.10.20',{count:3}).ok,'traffic stays up via the active chassis');});

test('SVL down without DAD: dual-active — the server sees two partners and suspends one member',()=>{
 const L=svl({svlUp:false});assert.ok(svlState(L.b,dev(L,'c1')).dualActive&&svlState(L.b,dev(L,'c2')).dualActive);
 const m=mec(L);assert.ok(m.members.some(x=>x.state==='s'),JSON.stringify(m.members));});

test('doctor + runtime: dual-active is an error, recovery mode a warning; rt.svl reports the role',async()=>{
 const {diagnose}=await import('../src/net/doctor.ts');assert.ok(diagnose(svl({svlUp:false}).b).findings.some(f=>f.id.startsWith('l2:svl-dual-active')&&f.severity==='error'));
 assert.ok(diagnose(svl({dad:true,svlUp:false}).b).findings.some(f=>f.id==='l2:svl-recovery:c2'));assert.equal(createNetRuntime().svl(svl().b,'c2').role,'standby');});

test('enhanced PAgP dual-active detection: a trusted PAgP EtherChannel to a neighbour relays the active ID; recovery-reload-disable keeps the chassis in recovery until reloaded',()=>{
 const mk=(o:{svlUp:boolean;rrd?:boolean})=>{const L=svl({svlUp:o.svlUp});place(L,'switch','ACC','c9500-48y4c');cable(L,'acc','Fo7','c1','Fo7');cable(L,'acc','Fo8','c2','Fo7');
  for(const id of ['c1','c2']){const n=dev(L,id).net as {svl:{pagp?:object;recoveryReloadDisable?:boolean};ifaces:Record<string,object>};n.svl.pagp={trust:[20]};if(o.rrd)n.svl.recoveryReloadDisable=true;n.ifaces.Fo7={channelGroup:{id:20,mode:'desirable'}};}
  dev(L,'acc').net={ifaces:{Fo7:{channelGroup:{id:20,mode:'desirable'}},Fo8:{channelGroup:{id:20,mode:'desirable'}}}} as never;return L;};
 const L=mk({svlUp:false});const s=svlState(L.b,dev(L,'c2'));assert.ok(s.recovery&&/enhanced PAgP/.test(s.reason),s.reason);assert.ok(!svlState(L.b,dev(L,'c1')).dualActive);
 // recovery reload disabled: healing the SVL does not bring the chassis back; a reload (power cycle) does
 const R=mk({svlUp:false,rrd:true});assert.ok(svlState(R.b,dev(R,'c2')).recovery);
 for(const id of ['c1','c2'])dev(R,id).disabled=[];const st=svlState(R.b,dev(R,'c2'));assert.ok(st.recovery&&/until it is reloaded/.test(st.reason),st.reason);
 dev(R,'c2').power=false;svlState(R.b,dev(R,'c2'));dev(R,'c2').power=true;assert.ok(svlState(R.b,dev(R,'c2')).formed,'after reload it rejoins');});

test('QA #5/#6: SVL forms only after both chassis saved + reloaded, needs distinct switch numbers, and switch 2 ports are named Twe2/0/x',async()=>{
 const {ifName}=await import('../src/net/topology.ts');
 const P=svl();(dev(P,'c2').net as {svlPendingReload?:boolean}).svlPendingReload=true;const sp=svlState(P.b,dev(P,'c1'));assert.ok(!sp.formed&&/must save the configuration and reload/.test(sp.reason),sp.reason);
 assert.ok(!buildCtx(P.b).links.some(l=>l.stack),'no virtual stack link before the reload');
 const C=svl();(dev(C,'c2').net as {svl:{switchNumber:number}}).svl.switchNumber=1;const sc=svlState(C.b,dev(C,'c2'));assert.ok(!sc.formed&&/switch number conflict/.test(sc.reason),sc.reason);
 const ok=svl();buildCtx(ok.b);assert.match(ifName(dev(ok,'c2'),'Fo5'),/^TwentyFiveGigE2\/0\//);assert.match(ifName(dev(ok,'c1'),'Fo5'),/^TwentyFiveGigE1\/0\//,'renumbering C2 never renames C1');});

test('recovery-reload-disable latch also clears on a CLI reload (new bootedAt), not only a power cycle',()=>{
 const L=svl({dad:true,svlUp:false});(dev(L,'c2').net as {svl:{recoveryReloadDisable?:boolean};bootedAt?:number}).svl.recoveryReloadDisable=true;(dev(L,'c2').net as {bootedAt?:number}).bootedAt=1000;
 assert.ok(svlState(L.b,dev(L,'c2')).recovery);for(const id of ['c1','c2'])dev(L,id).disabled=[];assert.ok(svlState(L.b,dev(L,'c2')).recovery,'still latched after the SVL heals');
 (dev(L,'c2').net as {bootedAt?:number}).bootedAt=2000;assert.ok(svlState(L.b,dev(L,'c2')).formed,'reload clears it');});
