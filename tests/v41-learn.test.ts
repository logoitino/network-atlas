import test from 'node:test';
import assert from 'node:assert/strict';
import {guideCompletion,dayOneHowTo,DAY_ONE} from '../src/learn/dayOne.ts';
import {buildHowTo} from '../src/learn/howtos.ts';
import {goalForStep,goalFromForm,goalLabel,GOAL_KINDS,explainStepFailure,expectations,startFixWalk,recheckFixWalk,applyCurrentFix,fixWalkSuccess,renderFix,faultWhy,layerNum,intendedBlock,notIntended} from '../src/learn/guidedFix.ts';
import {diagnoseGoal} from '../src/net/diagnose.ts';
import {EXERCISES} from '../src/exercises/index.ts';
import {fromExercise} from '../src/learn/howto.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import type {Board} from '../src/board.ts';

test('completion card: each day-one lesson names its win and offers the next lesson; the last one points up the ladder',()=>{
 for(let i=0;i<DAY_ONE.length;i++){const c=guideCompletion(dayOneHowTo(DAY_ONE[i].id),{exercises:{},learn:{dayOne:DAY_ONE.slice(0,i).map(l=>l.id)}} as never);
  assert.match(c.title,new RegExp(`^Lesson ${i+1} complete`));assert.equal(c.win,DAY_ONE[i].win);assert.equal(c.back,'Back to path');assert.ok(c.achieved.length>0);
  if(i<DAY_ONE.length-1){assert.equal(c.next!.item.ref,DAY_ONE[i+1].id);assert.match(c.next!.label,/^Next lesson: .* ▸$/);}else assert.equal(c.next!.item.kind,'career');}
 const h=guideCompletion(buildHowTo('home'),{exercises:{}});assert.match(h.title,/done$/);assert.ok(h.next);
});

test('goal builder: every "I expect…" kind builds an engine goal and a readable label; a guide step implies its goal',()=>{
 const b=EXERCISES.find(e=>e.id==='ts-host-gateway')!.setup();const [a,z]=b.devices.filter(d=>d.kind==='workstation');const r=b.devices.find(d=>d.kind==='router')!;
 const forms:Record<string,Record<string,string>>={reach:{from:a.id,to:z.id},getDhcp:{host:a.id},internet:{host:a.id},vlanMember:{host:a.id,vlan:'10'},redundancy:{from:a.id,to:z.id,device:r.id},routeLearned:{device:r.id,prefix:'10.0.0.0/24'},neighborUp:{device:r.id,protocol:'ospf'},wifiJoin:{client:a.id}};
 for(const k of GOAL_KINDS){const g=goalFromForm(k.kind,forms[k.kind]);assert.ok(g,k.kind);assert.ok(goalLabel(b,g!).length>5);assert.equal(goalFromForm(k.kind,{}),undefined);}
 assert.deepEqual(goalFromForm('reach',{from:a.id,to:'8.8.8.8'}),{kind:'reach',from:a.id,to:{ip:'8.8.8.8'}});
 const h=buildHowTo('home','expert'),v=h.steps.find(s=>/blocked/i.test(s.title)&&s.do.cli)!;const g=goalForStep(h.start!(),v)!;assert.equal(g.kind,'reach');assert.equal((g as {expect?:string}).expect,'block');
});

test('why it failed: a failed step shows the engine\'s first fault, level-aware, with vendor-correct fix lines where the engine offers intents',()=>{
 const e=EXERCISES.find(x=>x.id==='ts-host-gateway')!,h=fromExercise(e),b=e.setup();
 const st=h.steps.find(s=>!s.check!(b).ok&&goalForStep(b,s))??h.steps[0];
 const g={kind:'reach' as const,from:b.devices.find(d=>d.name==='PC1')!.id,to:{ip:'192.168.20.12'}};const d=diagnoseGoal(b,createNetRuntime(),g);
 assert.equal(d.ok,false);const f=d.faults[0];assert.ok(f);assert.notEqual(faultWhy(f,'beginner'),faultWhy(f,'expert'));assert.ok(layerNum(f.layer)>=1&&layerNum(f.layer)<=7);
 const x=explainStepFailure(b,{...st,goal:g} as never,'not yet','beginner');assert.ok(x.fault&&x.why);assert.equal(x.why,f.why.beginner);assert.ok(x.diagnosis);
 const withIntent=d.faults.find(y=>y.fix?.intents?.length);if(withIntent){const rf=renderFix(b,withIntent)!;assert.ok(rf.steps.some(s=>s.lines.length>0),'intents render to commands');assert.deepEqual(renderFix(b,withIntent.fix),rf);}
});

test('check my setup: expectations are inferred, the walk focuses one fault at a time, "Fix it for me" + re-check end in the success card',()=>{
 const e=EXERCISES.find(x=>x.id==='ts-host-gateway')!;let b=e.setup();const ex=expectations(b);assert.ok(ex.length>=2);
 let w=startFixWalk(b,ex);assert.ok(w.current,'something to fix');
 for(let i=0;i<10&&w.current;i++){const f=w.current.fault;if(f.fix?.apply){const r=applyCurrentFix(w,b);w=r.walk;b=r.board;continue;}
  // no automatic fix: the learner fixes it (the exercise's own solver for the next unmet task), then presses Re-check
  const t=e.tasks.find(x=>!x.check({board:b,rt:createNetRuntime()}).ok);if(!t)break;b=UI[t.id](b);w=recheckFixWalk(w,b);}
 assert.ok(w.done,`walk finished: ${w.results.filter(r=>!r.ok).map(r=>r.summary).join(' | ')}`);assert.ok(w.fixed.length>=2);
 const s=fixWalkSuccess(w)!;assert.match(s.title,/Everything you expect works/);assert.match(s.body,/problems? fixed/);
});
const UI:Record<string,(b:Board)=>Board>={};
{const m=await import('../src/exercises/ts-host-gateway.ts');Object.assign(UI,(m.default as {ui?:Record<string,(b:Board)=>Board>}).ui??{});}

test('blocked on purpose: an inferred goal stopped only by policy asks instead of failing; "Yes, intended" saves an expect:block goal; "No" makes it a real fault',()=>{
 const s=intendedBlock({kind:'internet',host:'pc9'})!;assert.deepEqual(s.goal,{kind:'reach',from:'pc9',to:{ip:'8.8.8.8'},expect:'block'});
 const r=intendedBlock({kind:'reach',from:'a',to:'b'})!;assert.equal((r.goal as {expect?:string}).expect,'block');
 const h=buildHowTo('small-office');const b=planned('small-office');const ex=expectations(b);const w=startFixWalk(b,ex);
 const blocked=w.results.findIndex(x=>x.blockedOnPurpose);
 if(blocked>=0){assert.ok(w.results[blocked].faults.every(f=>f.severity==='info'));assert.match(w.results[blocked].summary,/^Blocked on purpose\?/);
  const n=notIntended(w,blocked,b);assert.equal(n.results[blocked].blockedOnPurpose,undefined);
  const saved={...b,goals:[{goal:intendedBlock(w.results[blocked].goal)!.goal as never,label:'x'}]} as Board;assert.ok(expectations(saved).length<=ex.length,'the answered inferred goal is replaced');}
 void h;
});
import {planScenario} from '../src/planner/index.ts';
const planned=(id:'small-office')=>planScenario(id).board;

test('re-check re-reads the expectations: an "I expect" goal added or removed between checks is picked up; skipped and promoted goals are kept',()=>{
 const e=EXERCISES.find(x=>x.id==='ts-host-gateway')!;const b=e.setup();const [a,z]=b.devices.filter(d=>d.kind==='workstation');
 const w=startFixWalk(b,expectations(b));const n0=w.goals.length;
 const mine={kind:'reach' as const,from:a.id,to:{ip:'203.0.113.99'}};
 const b2={...b,goals:[{goal:mine as never,label:'mine'}]} as Board;let w2=recheckFixWalk(w,b2);
 assert.ok(w2.goals.some(g=>g.mine&&JSON.stringify(g.goal)===JSON.stringify(mine)),'new saved goal picked up');assert.equal(w2.goals.length,n0+1);
 w2=recheckFixWalk(w2,b);assert.ok(!w2.goals.some(g=>JSON.stringify(g.goal)===JSON.stringify(mine)),'removed saved goal dropped');
 const skipped=JSON.stringify(expectations(b)[0].goal);const ws=startFixWalk(b,expectations(b).slice(1),undefined,[skipped]);assert.ok(!recheckFixWalk(ws,b).goals.some(g=>JSON.stringify(g.goal)===skipped),'unticked goal stays out');
 void z;
});

import {WHY,whyFor} from '../src/learn/why.ts';
import {vendorize,IOS_ONLY,IOS_ONLY_ARUBA} from '../src/learn/vendorText.ts';
import {actionPhrase} from '../src/cli/intents.ts';
import {dev} from '../src/exercises/kit.ts';
import {stepWhy} from '../src/learn/howto.ts';
test('QA v41: Why and fault text quote commands in the device\'s own syntax (Cisco, Arista, Juniper, Aruba) and read neutrally without a device',()=>{
 const D={cisco:dev('c','switch','C',0,0,{modelKey:'c9300-48p'}),arista:dev('a','switch','A',0,0,{modelKey:'arista-7050cx3-32s'}),juniper:dev('j','switch','J',0,0,{modelKey:'ex4300-48p'}),aruba:dev('h','switch','H',0,0,{modelKey:'cx6300m-48p'})};
 for(const w of WHY)for(const l of ['beginner','intermediate','expert'] as const){
  const plain=whyFor(w.topic,l)!;assert.doesNotMatch(plain.why+plain.whatIf,/\{\{|\}\}/,`${w.topic}/${l}: raw token`);assert.doesNotMatch(plain.why+plain.whatIf,IOS_ONLY,`${w.topic}/${l}: IOS syntax without a device`);
  for(const v of ['juniper','aruba'] as const){const x=whyFor(w.topic,l,D[v])!;assert.doesNotMatch(x.why+x.whatIf,v==='aruba'?IOS_ONLY_ARUBA:IOS_ONLY,`${w.topic}/${l} on ${v}: ${x.why}`);}}
 // the token renders the device's own command
 for(const [v,d] of Object.entries(D)){const x=whyFor('save-config','intermediate',d)!.why,ph=actionPhrase(d,'save');if(ph&&!/nothing/i.test(ph))assert.ok(x.includes(ph),`${v}: ${x}`);}
 assert.match(whyFor('dhcp-relay','intermediate',D.juniper)!.why,/forwarding-options dhcp-relay/);assert.match(whyFor('dhcp-relay','intermediate',D.cisco)!.why,/ip helper-address/);
 // engine fault prose quoting IOS commands is rewritten for the device the fault is on
 const t='Add ip helper-address 10.0.0.5 on the gateway, then switchport mode access / access vlan 10 and no channel-group.';
 assert.equal(vendorize(t,D.cisco),t);
 for(const v of ['juniper','aruba'] as const)assert.doesNotMatch(vendorize(t,D[v]),v==='aruba'?IOS_ONLY_ARUBA:IOS_ONLY,`${v}: ${vendorize(t,D[v])}`);
 assert.match(vendorize(t,D.juniper),/dhcp-relay/);assert.match(vendorize(t,D.aruba),/vlan access 10/);
 const b={version:1,devices:[D.juniper],racks:[],cables:[]} as unknown as Board;
 const f={id:'x',layer:'service',severity:'error',title:'t',why:{beginner:'b',expert:t},evidence:[],targets:[{kind:'device',deviceId:'j'}],verify:{goal:{kind:'getDhcp',host:'j'},label:''}} as never;
 assert.doesNotMatch(faultWhy(f,'expert',b),IOS_ONLY);assert.equal(faultWhy(f,'beginner',b),'b');
 // a guide step on a Junos device gets Junos syntax in its Why chips
 const st={id:'s',phase:'l3',title:'Relay DHCP to the server',why:'',do:{cli:{device:'j',lines:['set forwarding-options dhcp-relay server-group SRV 10.0.0.5']}}} as never;
 assert.ok(stepWhy(st,'intermediate',2,b).every(w=>!IOS_ONLY.test(w.why+w.whatIf)));
});

test('QA v41: "Why it failed" always explains — non-network steps (labeling, physical) return the step\'s own detail, why and what to do',()=>{
 const h=buildHowTo('small-office','expert'),b=h.start!();
 for(const ph of ['label','rack','power','cable']){const s=h.steps.find(x=>x.phase===ph&&x.check&&!x.check(b).ok);if(!s)continue;const det=s.check!(b).detail;
  const x=explainStepFailure(b,s,det,'beginner');assert.ok(x.why&&x.why.length>10,`${ph}: ${s.title}`);assert.ok(x.headline);assert.ok(x.source==='step'||x.fault,ph);
  if(x.source==='step'){assert.ok(x.why!.includes(det)||!det);assert.ok((x.advice?.length??0)>0||x.target,`${ph}: something to do`);}}
 const doc={id:'d',phase:'handover',title:'Hand over the as-built pack',why:'Operations needs the records.',do:{ui:['Export the design package','Send it to operations']}} as never;
 const y=explainStepFailure(b,doc,'Not done yet','expert');assert.equal(y.source,'step');assert.match(y.why!,/Operations needs the records/);assert.deepEqual(y.advice,['Export the design package','Send it to operations']);
});
