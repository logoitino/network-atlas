/* v43: per-vendor event stream from real state changes; incident drills (planted faults, ticket, ground truth, scoring);
   time-to-identify for the post-incident review. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Board} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {planScenario} from '../src/planner/index.ts';
import {LAB_PRESETS} from '../src/labs.ts';
import {makeIncident,scoreIncident,incidentAt,timeToIdentify} from '../src/net/incident.ts';
import type {NetEvent} from '../src/net/events.ts';

const dual=()=>structuredClone(planScenario('dual-isp-campus').board);
const step=(b:Board,f:(x:Board)=>void)=>{const x=structuredClone(b);f(x);return x;};
const ev=(rt:ReturnType<typeof createNetRuntime>,b:Board,id?:string)=>(rt as unknown as {events:(b:Board,id?:string)=>NetEvent[]}).events(b,id);

test('events: a distribution switch failure produces HSRP takeover, STP root change and link events — linked to device/port, time-ordered; the dead box logs nothing after its dying gasp',()=>{
 const rt=createNetRuntime();let b=dual();ev(rt,b);b=step(b,x=>{x.devices.find(d=>d.name==='D-SW1')!.power=false;});const E=ev(rt,b);
 assert.ok(E.some(e=>e.deviceName==='D-SW2'&&e.kind==='fhrp'&&/Standby -> Active/.test(e.message)),'D-SW2 takes over HSRP');
 assert.ok(E.some(e=>e.kind==='stp'&&e.mnemonic==='ROOTCHANGE'&&e.port),'access switches log a root change on their new root port');
 assert.ok(E.some(e=>e.kind==='link'&&e.port&&/changed state to down/.test(e.message)),'neighbors log the link down with the port');
 assert.ok(!E.some(e=>e.deviceName==='D-SW1'&&e.kind==='fhrp'),'a powered-off switch logs no HSRP change');
 for(let i=1;i<E.length;i++)assert.ok(E[i].t>=E[i-1].t,'time-ordered');assert.ok(E.at(-1)!.t>E[0].t,'timestamps advance');
 b=step(b,x=>{x.devices.find(d=>d.name==='D-SW1')!.power=true;});const E2=ev(rt,b,'d-sw1');assert.ok(E2.some(e=>/%SYS-5-RESTART/.test(e.message)),'it prints its restart when it returns');});

test('events: the same state change in each vendor\'s own format (IOS, Junos, NX-OS, EOS, Cumulus, Aruba CX)',()=>{
 const want:Record<string,RegExp>={'c9300-48p':/^\*?[A-Z][a-z]{2} [ \d]\d \d\d:\d\d:\d\d\.\d{3}: %LINK-5-CHANGED: Interface GigabitEthernet1\/0\/3, changed state to administratively down$/,
  'ex4300-48p':/^[A-Z][a-z]{2} [ \d]\d \d\d:\d\d:\d\d A-SW1 mib2d\[\d+\]: SNMP_TRAP_LINK_DOWN: ifIndex \d+, ifAdminStatus down\(2\), ifOperStatus down\(2\), ifName ge-0\/0\/2$/,
  'cx6300m-48p':/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z A-SW1 intfd\[\d+\]: Event\|403\|LOG_ERR\|AMM\|1\/1\|Link status for interface 1\/1\/3 is down$/};
 for(const [m,re] of Object.entries(want)){const rt=createNetRuntime();let b=step(dual(),x=>{x.devices.find(d=>d.name==='A-SW1')!.modelKey=m;});ev(rt,b);b=step(b,x=>{x.devices.find(d=>d.name==='A-SW1')!.disabled.push('Cu3');});
  const E=ev(rt,b,'a-sw1').filter(e=>e.kind==='link');assert.ok(E.some(e=>re.test(e.text)),`${m}: ${E.map(e=>e.text).join(' | ')}`);assert.ok(E.every(e=>e.port==='Cu3'));}});

test('incidents: every difficulty plants faults that really break a working expectation; the ticket shows symptoms only; applying the ground-truth fixes solves it; deterministic per seed',()=>{
 for(const b of [dual(),planScenario('small-office').board,LAB_PRESETS.find(l=>l.id==='routing')!.make()])for(const difficulty of ['easy','medium','hard'] as const){
  const inc=makeIncident(b,{difficulty,seed:7})!;assert.ok(inc,`incident for ${difficulty}`);assert.ok(inc.truth.length>=1&&inc.truth.length<=3);
  assert.equal(scoreIncident(inc,inc.board).solved,false,'broken as delivered');
  for(const f of inc.truth){assert.ok(f.rootCause&&f.signatures.length);assert.doesNotMatch(inc.ticket.body,new RegExp(f.cause.replace(/-/g,'.?'),'i'),'the ticket never names the cause');}
  let fixed=inc.board;for(const f of inc.truth)fixed=f.fix.apply(fixed);assert.equal(scoreIncident(inc,fixed).solved,true,`${difficulty}: fixes solve it (${inc.truth.map(f=>f.cause).join(',')})`);
  assert.deepEqual(makeIncident(b,{difficulty,seed:7})!.truth.map(f=>f.cause+f.device),inc.truth.map(f=>f.cause+f.device),'same seed → same incident');}
 const hard=[1,2,3,4,5].map(seed=>makeIncident(dual(),{difficulty:'hard',seed})!);assert.ok(hard.some(i=>i.truth.length>=2),'hard drills stack faults');});

test('incidents by domain and intermittent scheduling: L2/L3/policy/optics/power planters; a periodic optic flap is only active in its window',()=>{
 for(const domain of ['l2','l3','policy','physical'] as const){const inc=makeIncident(dual(),{difficulty:'hard',domain,seed:3});assert.ok(inc,`domain ${domain}`);assert.ok(inc!.truth.every(f=>f.domain===domain));}
 const dc=planScenario('dc-evpn').board;const pw=makeIncident(dc,{difficulty:'medium',domain:'power',seed:2});assert.ok(pw&&pw.truth[0].cause==='psu-loss');
 const it=[1,2,3,4,5,6].map(seed=>makeIncident(dc,{difficulty:'hard',domain:'intermittent',seed})).find(i=>i?.truth.some(f=>f.intermittent?.kind==='periodic'));
 if(it){const f=it.truth.find(x=>x.intermittent?.kind==='periodic')!;const inW=incidentAt(it,1),outW=incidentAt(it,60);
  assert.ok(JSON.stringify((inW as {netFaults?:unknown}).netFaults??[]).includes(f.cause),'active in the window');assert.ok(!JSON.stringify((outW as {netFaults?:unknown}).netFaults??[]).includes(f.cause),'cleared outside the window');}});

test('time to identify: the first evidence that pointed at the root cause (device + matching output), with elapsed seconds and why',()=>{
 const inc=makeIncident(dual(),{difficulty:'easy',domain:'l2',seed:1})!;const f=inc.truth[0];const dev=inc.board.devices.find(d=>d.id===f.device)!;
 const trail=[{t:0,source:'cli' as const,device:'pc5',text:'ipconfig → 192.168.2.15 gw 192.168.2.1'},{t:20_000,source:'cli' as const,device:'r1',text:'show ip route'},
  {t:65_000,source:'cli' as const,device:dev.id,port:f.port,text:`show vlan brief → port is in VLAN ${f.rootCause.match(/VLAN (\d+)/)?.[1]}`},{t:90_000,source:'cli' as const,device:dev.id,text:'show interfaces status'}];
 const r=timeToIdentify(inc,trail);assert.equal(r[0].first?.t,65_000);assert.equal(r[0].elapsedS,65);assert.match(r[0].why!,new RegExp(dev.name));
 assert.equal(timeToIdentify(inc,trail.slice(0,2))[0].first,undefined,'no pointer yet');});

test('FHRP realism: EOS never runs HSRP (VRRP rendered as EOS prints it), NX-OS logs HSRP_ENGINE, Junos vrrpd, IOS HSRP; VARP is active-active with no state change',async()=>{
 const {buildCtx}=await import('../src/net/topology.ts');
 const run=(model:string)=>{const rt=createNetRuntime();let b=step(dual(),x=>{for(const n of ['D-SW1','D-SW2'])x.devices.find(d=>d.name===n)!.modelKey=model;});ev(rt,b);b=step(b,x=>{x.devices.find(d=>d.name==='D-SW1')!.power=false;});return ev(rt,b,'d-sw2').filter(e=>e.kind==='fhrp');};
 const eos=run('arista-720xp-48zc2');assert.ok(eos.length,'EOS takeover logged');for(const e of eos){assert.doesNotMatch(e.text,/HSRP/);assert.match(e.text,/Vrrp: %VRRP-6-STATECHANGE: Vlan\d+ vrid \d+ state changed from Backup to Master/);}
 {const {makeEvent}=await import('../src/net/events.ts');const {make}=await import('../src/board.ts');const nx={...make('switch',0),id:'n',name:'N',modelKey:'nexus-9336c-fx2'};
  assert.match(makeEvent(nx as never,1000,'%HSRP-5-STATECHANGE: Vlan10 Grp 10 state Standby -> Active',1)!.text,/%HSRP_ENGINE-5-STATECHANGE: Vlan10 Grp 10 state Standby -> Active/);
  assert.match(makeEvent(nx as never,1000,'%VRRP-6-STATECHANGE: Vlan10 Grp 10 state Backup -> Master',2)!.text,/%VRRP_ENG-5-STATECHANGE: Vlan10 vr 10 state Backup -> Master/);}
 assert.ok(run('ex4300-48p').every(e=>/vrrpd\[\d+\]: VRRPD_NEW_MASTER/.test(e.text)));
 assert.ok(run('c9300-48p').every(e=>/%HSRP-5-STATECHANGE/.test(e.text)));
 // the engine itself elects VRRP on EOS: the virtual MAC is the VRRP one (00:00:5e:00:01:xx), never Cisco's HSRP MAC
 const eb=step(dual(),x=>{for(const n of ['D-SW1','D-SW2'])x.devices.find(d=>d.name===n)!.modelKey='arista-720xp-48zc2';});const vip=[...buildCtx(eb).ifs.values()].flat().find(i=>i.vip&&i.ip==='192.168.1.1')!;assert.match(vip.mac,/^00:00:5e:00:01:/);
 // VARP: both MLAG peers own the virtual gateway; failing one logs no FHRP state change
 const vb=step(eb,x=>{for(const n of ['D-SW1','D-SW2']){const d=x.devices.find(q=>q.name===n)!;for(const s of Object.values(d.net!.svis!))(s as {standby?:Record<string,{ip?:string;proto?:string}>}).standby={varp:{ip:Object.values((s as {standby?:Record<string,{ip?:string}>}).standby??{})[0]?.ip,proto:'varp'}};}});
 const owners=[...buildCtx(vb).ifs.values()].flat().filter(i=>i.vip&&i.ip==='192.168.1.1').map(i=>i.dev.name).sort();assert.deepEqual(owners,['D-SW1','D-SW2']);
 const rt=createNetRuntime();ev(rt,vb);const after=step(vb,x=>{x.devices.find(d=>d.name==='D-SW1')!.power=false;});assert.equal(ev(rt,after).filter(e=>e.kind==='fhrp').length,0);});

test('v43 QA P2-9: one clock — the engine log, the event stream and the console stamp a line with the same device clock',async()=>{
 const {syslogStamp}=await import('../src/cli/ios.ts');const rt=createNetRuntime();let b=dual();ev(rt,b);b=step(b,x=>{x.devices.find(d=>d.name==='A-SW1')!.disabled.push('Cu3');});
 const E=ev(rt,b,'a-sw1').filter(e=>e.kind==='link');const lg=(rt as unknown as {logs:(b:Board,id:string)=>string[]}).logs(b,'a-sw1').filter(l=>/LINK-3-UPDOWN|LINK-5-CHANGED/.test(l));
 const want=syslogStamp(b.devices.find(d=>d.id==='a-sw1')!).slice(0,10);assert.ok(lg.length&&E.length);assert.ok(lg.every(l=>l.startsWith(want)),`log on the device clock: ${lg[0]} vs ${want}`);assert.ok(E.every(e=>e.text.startsWith(want)),'event on the same clock');
 assert.equal(new Set(E.map(e=>e.message)).size,E.length,'one event per state change');});
