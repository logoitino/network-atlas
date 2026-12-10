/* Task 6b, STP text round: one spanning-tree mode rule (the engine's stpIsMst) everywhere the app names a mode, EOS never
   offered or accepting `pvst`, the coach naming MSTP, the Arista dual-ISP plan / guide / summary telling one story, and the
   Project Studio stub sizing APs with the planner's rule. Each test failed before its fix. */
import test from 'node:test';import assert from 'node:assert/strict';
import {make,blank,type Board,type Device} from '../src/board.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {commandsFor} from '../src/cli/intents.ts';
import {explainCommand} from '../src/cli/coach.ts';
import {runningConfig} from '../src/cli/ios.ts';
import {stpIsMst} from '../src/net/topology.ts';import {stpModeOf} from '../src/net/stpMode.ts';
import {portDetail} from '../src/net/portDetail.ts';
import {planScenario,planNetwork,defaultRequest} from '../src/planner/index.ts';
import {buildGuide,factoryReset} from '../src/planner/guide.ts';
import {buildPlan} from '../src/net/build.ts';
import {apCountFor} from '../src/planner/wifi.ts';
import type {Requirements} from '../src/ui/studio/studioData.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const dev=(m:string,net:Any={setupDone:true}):Device=>({...make('switch',0),id:'d',name:'SW1',modelKey:m,net} as Any);
function cli(d:Device,lines:string[],b0?:Board){let b:Board=b0??{...blank(),devices:[d]};let s:Any=consoleStartCli(d);const out:string[]=[];for(const l of lines){const r=runLiveCli(b,d.id,s,l);b=r.board;s=r.session;out.push(r.output);}return {b,out,d:b.devices.find(x=>x.id===d.id)!};}
const EOS='arista-720xp-48zc2';

test('item 1: EOS `show spanning-tree summary` names the mode the engine runs — mstp with no mode, rapid-pvst after the command',()=>{
 const d=dev(EOS);assert.ok(stpIsMst(d),'engine: EOS with no mode is MST');
 const o=cli(d,['enable','show spanning-tree summary']).out[1];assert.match(o,/^Switch is in mstp mode$/m,o);assert.doesNotMatch(o,/rapid-pvst|pvst mode/);
 const r=cli(d,['enable','configure','spanning-tree mode rapid-pvst','end','show spanning-tree summary']).out.at(-1)!;assert.match(r,/^Switch is in rapid-pvst mode$/m,r);
 // IOS keeps its own default
 assert.match(cli(dev('c9300-48p'),['enable','show spanning-tree summary']).out[1],/^Switch is in rapid-pvst mode$/m);
});

test('item 1: the port detail names the EOS default as MST too (one rule, not a per-file default)',()=>{
 const b=planNetwork({...defaultRequest('commercial'),vendor:'arista'} as Any).board;const sw=b.devices.find(x=>x.kind==='switch'&&/arista/.test(String(x.modelKey))&&!x.net?.stp?.mode)!;
 const p=Object.keys(sw.portProfiles??{})[0]!;const pd=portDetail(b,undefined,sw.id,p);assert.equal(pd?.stp?.mode,'mst');
});

test('item 2: EOS never produces or accepts `spanning-tree mode pvst` (EOS modes: mstp, rapid-pvst, backup, none)',()=>{
 const d=dev(EOS);
 const r=commandsFor(d,'stp-mode',{stpMode:'pvst'}) as Any;assert.equal(r.kind,'cli');assert.ok(!r.lines.includes('spanning-tree mode pvst'),r.lines.join('|'));assert.ok(r.lines.includes('spanning-tree mode rapid-pvst'),r.lines.join('|'));
 const c=cli(d,['enable','configure','spanning-tree mode pvst']);assert.match(c.out[2],/% Invalid input/,c.out[2]);assert.ok(stpIsMst(c.d),'mode unchanged: still MSTP');
 assert.doesNotMatch(cli(d,['enable','configure','spanning-tree mode ?']).out[2],/^\s*pvst\b/m,'`?` does not offer pvst on EOS');
 // an old save with mode 'pvst' on EOS renders (and the guide types) the per-VLAN mode EOS really has
 const old=dev(EOS,{setupDone:true,stp:{mode:'pvst'}});assert.doesNotMatch(runningConfig(old),/^spanning-tree mode pvst$/m);assert.match(runningConfig(old),/^spanning-tree mode rapid-pvst$/m);
 const g=buildGuide({...blank(),devices:[old]} as Board);assert.ok(!JSON.stringify(g).includes('spanning-tree mode pvst'),'guide types no pvst on EOS');
 // IOS still has PVST+
 assert.ok(!/Invalid/.test(cli(dev('c9300-48p'),['enable','configure terminal','spanning-tree mode pvst']).out[2]));
});

test('item 3: the coach calls `spanning-tree mode mstp` MSTP, not PVST+',()=>{
 const e=explainCommand(dev(EOS),'spanning-tree mode mstp');assert.match(e,/MSTP|802\.1s/,e);assert.doesNotMatch(e,/PVST/,e);
 assert.match(explainCommand(dev('c9300-48p'),'spanning-tree mode mst'),/MSTP|802\.1s/);
 assert.match(explainCommand(dev('c9300-48p'),'spanning-tree mode rapid-pvst'),/Rapid PVST\+/);assert.match(explainCommand(dev('c9300-48p'),'spanning-tree mode pvst'),/PVST\+ \(classic 802\.1D\)/);
});

test('item 4: Arista dual-ISP — the build plan, the planner guide and the preset run the same mode and the same root order',()=>{
 const p=planScenario('dual-isp-campus',{vendor:'arista' as never});const D=(n:string)=>p.board.devices.find(x=>x.name===n)!;
 assert.ok(!stpIsMst(D('D-SW1'))&&!stpIsMst(D('D-SW2')),'the preset runs rapid-pvst');
 const g=buildGuide(p.board) as Any[];const gl=(n:string)=>g.filter(s=>s.device===D(n).id||s.title?.startsWith(n+':')).flatMap(s=>JSON.stringify(s).match(/spanning-tree [^"\\]*/g)??[]);
 const plan=buildPlan(factoryReset(p.board));assert.ok(plan.active);
 const pl=(n:string)=>{const s=plan.steps.find(x=>x.id===`build:l2:${D(n).id}`)!;return s.cli.flatMap(c=>c.lines).filter(l=>/spanning-tree (mode|mst|vlan)/.test(l.trim())).map(l=>l.trim());};
 const prio=(ls:string[])=>Number(ls.map(l=>l.match(/priority (\d+)$/)?.[1]).find(Boolean));
 for(const [name,ls] of [['guide D-SW1',gl('D-SW1')],['guide D-SW2',gl('D-SW2')],['plan D-SW1',pl('D-SW1')],['plan D-SW2',pl('D-SW2')]] as const){
  assert.ok(ls.includes('spanning-tree mode rapid-pvst'),`${name}: ${ls.join(' | ')}`);assert.ok(ls.some(l=>/^spanning-tree vlan-id \S+ priority \d+$/.test(l)),`${name}: ${ls.join(' | ')}`);assert.ok(!ls.some(l=>/mst 0/.test(l)),`${name}: ${ls.join(' | ')}`);}
 assert.ok(prio(pl('D-SW1'))<prio(pl('D-SW2'))&&prio(gl('D-SW1'))<prio(gl('D-SW2')),'D-SW1 is root, D-SW2 the backup, in both');
 // the plan's Apply stores what it types: D-SW1 leaves MSTP for rapid-pvst
 const s=plan.steps.find(x=>x.id===`build:l2:${D('D-SW1').id}`)!;const after=s.apply(factoryReset(p.board));assert.ok(!stpIsMst(after.devices.find(x=>x.id===D('D-SW1').id)!),'Apply stores rapid-pvst');
 // an all-Arista block keeps the EOS default (MSTP, MST0 priority)
 const all=buildPlan(factoryReset(planNetwork({...defaultRequest('commercial'),vendor:'arista'} as Any).board));const l2=all.steps.filter(x=>x.phase==='l2').flatMap(x=>x.cli.flatMap(c=>c.lines));
 assert.ok(l2.some(l=>/^spanning-tree mst 0 priority \d+$/.test(l.trim()))&&!l2.some(l=>/spanning-tree mode rapid-pvst/.test(l)),'all-EOS: MSTP');
});

test('item 4: Arista dual-ISP summary names the access switches\' real default (Catalyst IOS: ip default-gateway)',()=>{
 const p=planScenario('dual-isp-campus',{vendor:'arista' as never});const acc=p.config.find(l=>/^Access:/.test(l))!;
 const a1=p.board.devices.find(x=>x.name==='A-SW1')!;const gw=runningConfig(a1).match(/^ip default-gateway (\S+)$/m)?.[1];assert.ok(gw,'A-SW1 runs ip default-gateway');
 assert.ok(acc.includes(`ip default-gateway ${gw}`),acc);assert.doesNotMatch(acc,/ip route 0\.0\.0\.0\/0/,acc);
});

test('item 5: the Project Studio stub sizes APs with the planner rule (apCountFor), not one per 25 users',async()=>{
 const {stubDesign,defaultRequirements}=await import('../src/ui/studio/studioData.ts');
 for(const users of [10,40,100,300]){const r:Requirements={...defaultRequirements(),users,wireless:true};const ap=stubDesign(r).devices.find(x=>/AP/.test(x.role))!;
  assert.equal(ap.qty,apCountFor(users,{floorAreaM2:r.constraints?.floorAreaM2}).aps,`${users} users`);assert.doesNotMatch(ap.why,/per AP for \d+ users$/);}
 const big:Requirements={...defaultRequirements(),users:20,wireless:true,constraints:{floorAreaM2:3000}};assert.equal(stubDesign(big).devices.find(x=>/AP/.test(x.role))!.qty,apCountFor(20,{floorAreaM2:3000}).aps,'floor area counts');
});

/* checker (6b round): NX-OS `?` offered pvst and then refused it; Junos and AOS-CX with no mode read as 'pvst', a mode neither OS has
   (the old portView default was rapid-pvst; AOS-CX's real mode question is HANDOFF task 7) */
test('NX-OS `spanning-tree mode ?` does not offer pvst; Junos and AOS-CX never read as pvst',()=>{
 assert.doesNotMatch(cli(dev('nexus-93180yc-fx3'),['enable','configure','spanning-tree mode ?']).out[2],/^\s*pvst\b/m,'`?` does not offer pvst on NX-OS');
 for(const m of ['ex4300-48p','cx6300m-48p'])assert.notEqual(stpModeOf(dev(m)),'pvst',m);
});
