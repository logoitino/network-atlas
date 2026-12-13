/* Task 7: AOS-CX spanning tree runs one mode rule, the engine's (topology.ts stpIsMst), everywhere: no stored mode is MSTP, the
   AOS-CX default, as `show spanning-tree` always printed it. The running-config, the parser, the stp-root / stp-mode intents, the
   Doctor's root fix and the Aruba dual-ISP preset follow it, and every line the app teaches is one AOS-CX accepts (priority 0-15,
   a multiplier of 4096). Tests 1-5, 7 and the explainer / moments / checker-round tests failed before the fix; the stp-mode and
   dual-ISP tests guard the rest (they fail if one part lands without the other). */
import test from 'node:test';import assert from 'node:assert/strict';
import {make,blank,type Board,type Device} from '../src/board.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {commandsFor} from '../src/cli/intents.ts';
import {stpIsMst,stpPriority} from '../src/net/topology.ts';
import {stpModeOf} from '../src/net/stpMode.ts';
import {stpRootFix} from '../src/net/doctor.ts';
import {planScenario} from '../src/planner/index.ts';
import {buildHowTo} from '../src/learn/howtos.ts';
import {explainCommand} from '../src/cli/coach.ts';
import {lineWhy} from '../src/learn/lineWhy.ts';
import {runRemainingSteps} from '../src/ui/guideRunner.ts';
import {createNetRuntime} from '../src/net/engine.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const CX='cx-6300m-48lg4c';
const dev=(net:Any={setupDone:true},id='d',name='SW1'):Device=>({...make('switch',0),id,name,modelKey:CX,net} as Any);
const BAD=/Invalid input|% /;
function cli(d:Device,lines:string[],b0?:Board){let b:Board=b0??{...blank(),devices:[d]};let s:Any=consoleStartCli(b.devices.find(x=>x.id===d.id)!);const out:string[]=[];
 for(const l of lines){const r=runLiveCli(b,d.id,s,l);b=r.board;s=r.session;out.push(r.output);}return {b,out,d:b.devices.find(x=>x.id===d.id)!};}
const cfg=(d:Device,lines:string[])=>cli(d,['configure terminal',...lines,'end','show running-config']);

test('engine: AOS-CX with no mode is MSTP (its default); `spanning-tree mode rpvst` makes it per-VLAN',()=>{
 assert.ok(stpIsMst(dev()),'no mode → MST');assert.equal(stpModeOf(dev()),'mst');
 const r=cfg(dev(),['spanning-tree','spanning-tree mode rpvst']);assert.ok(!stpIsMst(r.d));assert.equal(stpModeOf(r.d),'rapid-pvst');
 const m=cfg(r.d,['spanning-tree mode mstp']);assert.ok(stpIsMst(m.d),'mode mstp → MST again');
});

test('parser: a bare `spanning-tree` enables STP without resetting an RPVST switch to MSTP',()=>{
 const r=cfg(dev(),['spanning-tree mode rpvst','spanning-tree']);assert.ok(!stpIsMst(r.d),'still RPVST');
 assert.match(r.out.at(-1)!,/^spanning-tree mode rpvst$/m);
 const off=cfg(dev(),['no spanning-tree','spanning-tree']);assert.notEqual(off.d.net?.stp?.mode,'none','re-enabled');assert.ok(stpIsMst(off.d));
});

test('running-config: a stored per-VLAN priority on an MSTP switch does not print `spanning-tree mode rpvst` (show, engine and config agree)',()=>{
 const r=cfg(dev(),['spanning-tree','spanning-tree vlan 10 priority 1']);
 assert.doesNotMatch(r.out.at(-1)!,/spanning-tree mode rpvst/);assert.ok(stpIsMst(r.d));
 const sh=cli(r.d,['show spanning-tree'],r.b).out[0];assert.match(sh,/Protocol: MSTP/);
 const pv=cfg(dev(),['spanning-tree mode rpvst']);assert.match(cli(pv.d,['show spanning-tree'],pv.b).out[0],/Protocol: RPVST/);
});

test('parser: `spanning-tree instance N priority P` (MSTI, 0-15 × 4096) is accepted, stored and printed; out of range is refused',()=>{
 const r=cfg(dev(),['spanning-tree instance 2 priority 3']);for(const o of r.out.slice(1,2))assert.doesNotMatch(o,BAD,o);
 assert.equal(r.d.net?.mst?.priority?.['2'],12288);assert.match(r.out.at(-1)!,/^spanning-tree instance 2 priority 3$/m);
 assert.match(cfg(dev(),['spanning-tree instance 2 priority 16']).out[1],BAD);assert.match(cfg(dev(),['spanning-tree instance 65 priority 1']).out[1],BAD);
});

test('stp-root intent follows the mode: MSTP → `spanning-tree priority 6` (CIST, 6 × 4096 = 24576) or the VLAN\'s instance; RPVST → per VLAN; it really moves the root',()=>{
 const lines=(d:Device)=>(commandsFor(d,'stp-root',{vlan:10},{wrap:false}) as Any).body.filter((l:string)=>/priority/.test(l));
 assert.deepEqual(lines(dev()),['spanning-tree priority 6']);
 assert.deepEqual(lines(dev({setupDone:true,stp:{mode:'rapid-pvst'}})),['spanning-tree vlan 10 priority 6']);
 assert.deepEqual(lines(dev({setupDone:true,mst:{instances:{'2':[10,20]}}})),['spanning-tree instance 2 priority 6']);
 for(const net of [{setupDone:true},{setupDone:true,stp:{mode:'rapid-pvst'}}]){const d=dev(net);
  const body=(commandsFor(d,'stp-root',{vlan:10},{wrap:false}) as Any).body as string[];const r=cfg(d,body);
  for(const o of r.out.slice(1,1+body.length))assert.doesNotMatch(o,BAD,`${body.join(' | ')} → ${o}`);
  assert.equal(stpPriority(r.d,10).prio,24576,`${JSON.stringify(net)}: VLAN 10 priority after the intent`);}
});

test('stp-mode intent types the mode it names (mstp switches an RPVST switch back)',()=>{
 const pv=dev({setupDone:true,stp:{mode:'rapid-pvst'}});const body=(commandsFor(pv,'stp-mode',{stpMode:'mst'} as Any,{wrap:false}) as Any).body as string[];
 assert.ok(stpIsMst(cfg(pv,body).d),body.join(' | '));
});

test('Doctor root fix on AOS-CX: lines AOS-CX accepts, and Apply stores what the lines store',()=>{
 for(const net of [{setupDone:true},{setupDone:true,stp:{mode:'rapid-pvst'}},{setupDone:true,mst:{instances:{'2':[20]}}}]){
  const d=dev(net);const b:Board={...blank(),devices:[d]};const fx=stpRootFix(d,[10,20]);
  const lines=fx.cli[0].lines;assert.doesNotMatch(lines.join('\n'),/24576/,'AOS-CX takes 0-15, not 24576');
  const typed=cli(d,lines,b);for(const o of typed.out)assert.doesNotMatch(o,BAD,`${lines.join(' | ')} → ${o}`);
  const applied=fx.apply(b).devices[0];
  for(const v of [10,20]){assert.equal(stpPriority(applied,v).prio,24576,`${JSON.stringify(net)} Apply VLAN ${v}`);assert.equal(stpPriority(typed.d,v).prio,24576,`${JSON.stringify(net)} typed VLAN ${v}`);}
 }
});

test('Aruba dual-ISP: the distribution pair runs RPVST (stored, printed), so its per-VLAN roots are real and the how-to fix is per VLAN',()=>{
 const b=planScenario('dual-isp-campus',{vendor:'aruba' as never}).board;const d1=b.devices.find(d=>d.name==='D-SW1')!;
 assert.ok(!stpIsMst(d1),'RPVST');assert.equal(stpPriority(d1,10).prio,24576);
 const h=buildHowTo('dual-isp-campus','expert',{vendor:'aruba'});const f=h.meta.faults.find((x:Any)=>x.title==='Spanning-tree root on an access switch')!.fix;
 assert.match(f,/, then spanning-tree vlan 10,20,30,40 priority 6 on D-SW1, spanning-tree vlan 10,20,30,40 priority 7 on D-SW2/); /* B3: after taking the access switch's priority back */
});

test('Aruba dual-ISP guide: D-SW1 types `spanning-tree mode rpvst` before its per-VLAN priorities, and the board it rebuilds elects D-SW1 for every VLAN',()=>{
 const start=planScenario('dual-isp-campus',{vendor:'aruba' as never},{unconfigured:true});
 const cl=start.buildGuide.filter(s=>/^D-SW1:/.test(s.title)).flatMap(s=>s.cli??[]);const mi=cl.indexOf('spanning-tree mode rpvst'),pi=cl.findIndex(l=>/^spanning-tree vlan [\d,]+ priority/.test(l));
 assert.ok(mi>=0&&mi<pi,`guide: mode at ${mi}, first vlan priority at ${pi}`);
 const r=runRemainingSteps(start.board,start.buildGuide,new Set(),createNetRuntime(),new Map());assert.deepEqual(r.problems.map(p=>p.reason),[]);
 const b=r.board as Board,d1=b.devices.find(d=>d.name==='D-SW1')!,roots=createNetRuntime().stp(b).rootBridge;
 assert.ok(!stpIsMst(d1),'rebuilt D-SW1 runs RPVST');for(const v of [10,20,30,40,99])assert.equal(roots[v],d1.id,`rebuilt: D-SW1 roots VLAN ${v}`);
});

test('explainers: every AOS-CX root line the app teaches is explained (no "not a command"), with the 0-15 × 4096 multiplier and the right default',()=>{
 for(const [l,want] of [['spanning-tree priority 6',/instance 0.*6 × 4096 = 24576/],['spanning-tree instance 2 priority 1',/MST instance 2 to 1 × 4096 = 4096/],['spanning-tree vlan 10 priority 1',/1 × 4096 = 4096.*rpvst/],['spanning-tree mode mstp',/AOS-CX/]] as const){
  const e=explainCommand(dev(),l);assert.doesNotMatch(e,/not a command/,`${l}: ${e}`);assert.match(e,want,`${l}: ${e}`);
  if(/priority/.test(l))assert.match(lineWhy(l)??'',/root/,`${l}: lineWhy`);}
});

test('moment cards on AOS-CX MSTP: a per-VLAN priority has no effect and the card names the AOS-CX command; `spanning-tree priority` moves the root and gets a card',async()=>{
 const {explainChange}=await import('../src/learn/moments.ts');
 const a=dev(),z=dev({setupDone:true},'z','SW2');const b0:Board={...blank(),devices:[a,z]};
 const r=cli(a,['configure terminal','spanning-tree vlan 10 priority 1','end'],b0);const c1=explainChange(b0,r.b)!;assert.ok(c1,'a card');
 const t1=`${c1.what} ${c1.why}`;assert.match(t1,/no effect/i);assert.match(t1,/spanning-tree priority <0-15>/);assert.doesNotMatch(t1,/spanning-tree mst /,'not EOS / IOS syntax');assert.match(t1,/mode rpvst/);
 const r2=cli(a,['configure terminal','spanning-tree priority 1','end'],b0);const c2=explainChange(b0,r2.b)!;assert.ok(c2,'a card for the CIST priority');
 assert.doesNotMatch(`${c2.what} ${c2.why}`,/no effect|applies only after/,`${c2.what} ${c2.why}`);assert.equal(stpPriority(r2.d,10).prio,4096);
});

test('checker round 1: AOS-CX campus plans pin the root with the CIST priority only (no dead per-VLAN lines); IOS / EOS do not explain AOS-CX-only lines; instances round-trip; dual-ISP access runs rpvst',async()=>{
 const {planNetwork}=await import('../src/planner/index.ts');const {defaultRequest}=await import('../src/planner/types.ts');const {flavorOf}=await import('../src/cli/common.ts');const {runningConfig}=await import('../src/cli/ios.ts');
 for(const t of ['small-business','commercial','enterprise'] as const){const p=planNetwork({...defaultRequest(t),vendor:'aruba'} as never);
  for(const d of p.board.devices.filter(x=>flavorOf(x)==='aruba'&&x.kind==='switch')){const pv=Object.values(d.net?.stpVlan??{}).filter(x=>x!==32768);
   if(stpIsMst(d))assert.equal(pv.length,0,`${t} ${d.name}: per-VLAN priority on an MSTP switch is a dead line`);
   if(stpIsMst(d))assert.doesNotMatch(runningConfig(d),/^spanning-tree vlan .* priority/m,`${t} ${d.name}`);}}
 for(const m of ['c9300-48p','arista-720xp-48zc2','nexus-93180yc-fx']){const d={...make('switch',0),modelKey:m,net:{setupDone:true}} as Any;
  for(const l of ['spanning-tree priority 4096','spanning-tree instance 2 priority 1','spanning-tree instance 2 vlan 10'])assert.match(explainCommand(d,l),/not a command/,`${m}: ${l}`);}
 const r=cfg(dev(),['spanning-tree instance 2 vlan 10,20','spanning-tree instance 3 vlan 20','spanning-tree instance 2 priority 1']);for(const o of r.out.slice(1,4))assert.doesNotMatch(o,BAD,o);
 assert.deepEqual(r.d.net?.mst?.instances,{'2':[10],'3':[20]},'VLAN 20 moved to instance 3');assert.equal(stpPriority(r.d,10).prio,4096);assert.equal(stpPriority(r.d,20).prio,32768);
 assert.match(r.out.at(-1)!,/^spanning-tree instance 2 vlan 10$/m);assert.match(r.out.at(-1)!,/^spanning-tree instance 3 vlan 20$/m);
 const b=planScenario('dual-isp-campus',{vendor:'aruba' as never}).board;for(const d of b.devices.filter(x=>/^[AD]-SW/.test(x.name)))assert.ok(!stpIsMst(d),`${d.name} runs rpvst`);
});
