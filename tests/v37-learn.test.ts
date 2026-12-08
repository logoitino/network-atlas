import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/learn/career.ts';
import {explainChange} from '../src/learn/moments.ts';
import {EXERCISES} from '../src/exercises/index.ts';
import {builtinActivities,checkActivity,startActivity} from '../src/learn/activity.ts';
import {planNetwork,defaultRequest} from '../src/planner/index.ts';

test('LRN-1/2: credit counts only learner steps; completion card names what you did and offers the next level',()=>{
 let p:C.CareerProgress={exercises:{}};p=C.startLevel(p,'home',1);
 const st={level:'home' as const,objectives:[],done:0,total:0,complete:true};
 // the build came with 6 steps done; 25 remained and "Do the rest" did all of them → 0 of 25 by you
 p=C.recordLevel(p,st,{now:2,assistedSteps:25,totalSteps:25,verified:true});
 assert.deepEqual(C.byYou(p,'home'),{done:0,total:25});
 const c=C.completionCard(p,'home');assert.equal(c.guided,true);assert.match(c.body,/The app built it for you \(25 steps\)/);
 assert.equal(c.next?.id,'small-business');assert.match(c.next!.label,/^Next: Small business ▸ Start level$/);assert.ok(c.rebuild);
 assert.match(C.completionNotice(p,'home'),/0 of 25 steps done by you.*Next: Small business/);
 p=C.startLevel(p,'home',3);p=C.recordLevel(p,st,{now:4,assistedSteps:2,totalSteps:25,verified:true});
 const h=C.completionCard(p,'home');assert.equal(h.guided,false);assert.ok(h.badge);assert.match(h.body,/You did 23 of 25 steps yourself/);assert.equal(h.rebuild,undefined);
 assert.equal(C.completionCard(p,'ai-pod').next,undefined,'last level has no next');
});

test('LRN-4: the tray offers level-appropriate gear; Show all lifts it',()=>{
 assert.equal(C.levelTrayAllows('home','c9300-48p'),false);assert.equal(C.levelTrayAllows('home','sn5600'),false);assert.equal(C.levelTrayAllows('home','gb300-compute-tray'),false);
 assert.ok(C.levelTrayAllows('home','archer-ax55')&&C.levelTrayAllows('home','usw-lite-8-poe')&&C.levelTrayAllows('home','optiplex-7010t'));
 assert.ok(C.levelTrayAllows('small-business','c9200-48p')&&!C.levelTrayAllows('small-business','c9500-48y4c'));
 assert.ok(C.levelTrayAllows('commercial','c9300-48p')&&!C.levelTrayAllows('commercial','wedge400'));
 assert.ok(C.levelTrayAllows('data-center','wedge400')&&!C.levelTrayAllows('data-center','gb300-compute-tray'));assert.ok(C.levelTrayAllows('ai-pod','gb300-compute-tray'));
 assert.equal(C.levelTray('enterprise'),undefined);assert.match(C.levelTray('home')!.label,/Home network gear/);
});

test('LRN-7: no "Run show …" for a web-UI router; points at its status page',()=>{
 const p=planNetwork(defaultRequest('home'),{unconfigured:true}),t=planNetwork(defaultRequest('home'));
 const r=p.board.devices.find(d=>d.name==='Wi-Fi router')!,tr=t.board.devices.find(d=>d.id===r.id)!;
 const before={...p.board,devices:p.board.devices.map(d=>d.id===r.id?{...d,disabled:['Cu1']}:d)};
 const c=explainChange(before,{...before,devices:before.devices.map(d=>d.id===r.id?{...d,disabled:[],net:structuredClone(tr.net)}:d)},r.id)!;
 assert.ok(c);assert.doesNotMatch(c.tryNext??'',/^Run show|console/i);
});

test('LRN-8: "Go to device" opens the console for CLI tasks and the Desktop for host tasks',()=>{
 const fb=EXERCISES.find(e=>e.id==='first-boot')!;assert.equal(fb.tasks[0].focus?.open,'cli');
 const host=EXERCISES.flatMap(e=>e.tasks).find(t=>t.solution?.[0]?.mode==='host'&&t.focus?.device===t.solution[0].device);assert.equal(host?.focus?.open,'desktop');
});

test('LRN-11: built-in activities (one per exercise) start incomplete and score with the exercise checks',()=>{
 const g=builtinActivities();assert.equal(g.length,EXERCISES.length);
 const a=g.find(x=>x.id==='ex-vlans-access')!.make();const r=checkActivity(startActivity(a),a);
 assert.equal(r.total,a.items.length);assert.ok(r.passed<r.total);assert.match(r.summary,/checks pass/);assert.match(a.pages[0].text,/What you'll learn/);
});
