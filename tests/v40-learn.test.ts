import {budget} from './timing.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {WHY,whyFor,whyForStep,whyForPort,topicsIn} from '../src/learn/why.ts';
import {PROTOCOL_LAB,compare,verdict,comparisonTable,labQuiz,labBoard} from '../src/learn/protocolLab.ts';
import {DAY_ONE,dayOneHowTo,LADDER,nextOnLadder,markLearn,ladderDone} from '../src/learn/dayOne.ts';
import {initProgress,assistRest,stepWhy} from '../src/learn/howto.ts';
import {buildHowTo} from '../src/learn/howtos.ts';
import {EXERCISES} from '../src/exercises/index.ts';
import {CAREER_LEVELS} from '../src/learn/career.ts';
import {SCENARIO_IDS} from '../src/planner/index.ts';

test('why layer: every topic explained at three depths with a "what if you didn\'t"; depth changes the explanation',()=>{
 for(const w of WHY)for(const l of ['beginner','intermediate','expert'] as const){const x=whyFor(w.topic,l)!;assert.ok(x.why.length>20&&x.whatIf.length>10&&x.whatIf!=='—',`${w.topic}/${l}`);}
 assert.notEqual(whyFor('ospf','beginner')!.why,whyFor('ospf','expert')!.why);assert.match(whyFor('ospf','beginner')!.why,/maps/);assert.match(whyFor('ospf','expert')!.why,/LSA/);
 assert.deepEqual(topicsIn('standby 10 priority 110').slice(0,1),['hsrp']);assert.ok(topicsIn('channel-group 1 mode active').includes('etherchannel'));assert.ok(topicsIn('arp -a').includes('arp'));
 const phys=WHY.filter(w=>w.kind==='physical').map(w=>w.topic);for(const t of ['cable-category','fiber-type','patch-panel','labels','ab-power','cable-management','airflow','grounding','optic-reach'])assert.ok(phys.includes(t as never),t);
});

test('why layer: every how-to step (small office) gets a why chip; ports get chips for their role',()=>{
 const h=buildHowTo('small-office','expert');const none=h.steps.filter(s=>!s.realGear&&!stepWhy(s).length);
 assert.ok(none.length/h.steps.length<0.05,`${none.length} of ${h.steps.length} steps without a why: ${none.slice(0,5).map(s=>s.title).join(' | ')}`);
 const b=labBoard('lacp-vs-stp','lacp');const chips=whyForPort(b,'sw1','Cu1').map(x=>x.topic);assert.ok(chips.includes('etherchannel'),chips.join(','));
 assert.ok(whyForStep({title:'Cable SW1 to the patch panel',phase:'cable'}).length>0);
});

test('protocol lab: every option configures cleanly through the CLI, the recommended option meets the goal, and the measurements tell the options apart',()=>{
 assert.ok(PROTOCOL_LAB.length>=8);
 for(const s of PROTOCOL_LAB){const t=Date.now();const r=compare(s);assert.ok(Date.now()-t<budget(3000),`${s.id} ran in ${Date.now()-t} ms`);
  assert.deepEqual(r.flatMap(x=>x.errors),[],`${s.id}: refused lines`);assert.ok(s.devices>=3&&s.devices<=12,s.id);
  const rec=r.find(x=>x.option===s.recommended)!;assert.ok(rec.works,`${s.id}: recommended works`);if(rec.after)assert.ok(rec.after.works,`${s.id}: recommended survives ${s.failure!.label}`);
  const sig=(x:typeof rec)=>JSON.stringify([x.works,x.after?.works,x.after?.linkDown,x.extra?.value,x.path,x.lines,x.learned]);assert.ok(r.some(x=>x!==rec&&sig(x)!==sig(rec)),`${s.id}: options look identical`);
  const v=verdict(s,r,'intermediate');assert.ok(v.why&&v.whenOthers.every(o=>o.when),s.id);assert.equal(comparisonTable(s,r).rows.length,s.options.length);
  for(const q of s.quiz)assert.ok(q.answer>=0&&q.answer<q.choices.length&&q.explain);}
 const by=(id:string)=>compare(PROTOCOL_LAB.find(s=>s.id===id)!);
 const br=by('branch-failover');assert.equal(br.find(x=>x.option==='static')!.after!.works,false);assert.deepEqual(br.find(x=>x.option==='ospf')!.after!.path,['R1','R2','R3']);
 const c=by('campus-40');assert.ok(c[0].lines>c[1].lines*8,'static needs far more lines');assert.equal(c[0].after!.works,false);
 const l=by('lacp-vs-stp');assert.match(l[0].extra!.value,/^1 of 2/);assert.match(l[1].extra!.value,/^2 of 2/);
 const g=by('gateway');assert.equal(g[0].after!.works,false);assert.match(g[1].after!.linkDown,/10 s/);
 const v=by('voice-better-link');assert.match(v[0].extra!.value,/link A/);assert.match(v[1].extra!.value,/link B/);
 const d=by('dc-fabric');assert.ok(d.every(x=>/2 equal-cost/.test(x.extra!.value)));
 assert.ok(labQuiz().length>=16);
});

test('day one: twelve lessons from "what is a network" to ARP & gateway repair, each starts unfinished and assisted changes satisfy the checks; the ladder recommends what is next',()=>{
 assert.equal(DAY_ONE.length,12);assert.equal(DAY_ONE[0].title,'What is a network?');assert.ok(DAY_ONE.some(l=>/first ping/i.test(l.title)));
 for(const l of DAY_ONE){const h=dayOneHowTo(l.id),b=h.start!();assert.ok(l.win&&l.intro,l.id);
  assert.ok(h.steps.some(s=>!s.check!(b).ok)||h.steps.every(s=>s.onDemand),`${l.id}: something left to do`);
  const r=assistRest(h,initProgress(h,b),b);assert.deepEqual(h.steps.filter(s=>!s.check!(r.board).ok).map(s=>s.check!(r.board).detail),[],l.id);}
 assert.deepEqual(LADDER.map(s=>s.title),['Day one','Home','Small office','Campus','Routing','WAN','Data center','Expert']);
 const ids=new Set(EXERCISES.map(e=>e.id)),car=new Set(CAREER_LEVELS.map(c=>c.id as string)),sc=new Set<string>(SCENARIO_IDS),labs=new Set(PROTOCOL_LAB.map(s=>s.id));
 for(const i of LADDER.flatMap(s=>s.items))assert.ok(i.kind==='dayone'||(i.kind==='exercise'&&ids.has(i.ref))||(i.kind==='career'&&car.has(i.ref))||(i.kind==='howto'&&sc.has(i.ref))||(i.kind==='lab'&&labs.has(i.ref)),i.id);
 let p={exercises:{}} as Parameters<typeof nextOnLadder>[0];assert.equal(nextOnLadder(p)!.item.id,'dayone:network');
 for(const l of DAY_ONE)p=markLearn(p,'dayOne',l.id);const n=nextOnLadder(p)!;assert.equal(n.stage.id,'home');assert.match(n.reason,/Start Home/);assert.equal(ladderDone(p).size,DAY_ONE.length);
});

test('day one: every step shows Why? chips at beginner depth, from the very first lesson',()=>{
 for(const l of DAY_ONE)for(const s of dayOneHowTo(l.id).steps){const w=stepWhy(s,'beginner');assert.ok(w.length>0,`${l.id}: ${s.title}`);assert.ok(w[0].why.length>20);}
 assert.equal(stepWhy(dayOneHowTo('network').steps[0],'beginner')[0].topic,'network');
});

test('why chips differ at every depth: beginner, intermediate and expert text (why, what-if and the collapsed teaser) are distinct for every topic',()=>{
 for(const w of WHY){const [b,i,e]=(['beginner','intermediate','expert'] as const).map(l=>whyFor(w.topic,l)!);
  for(const k of ['why','whatIf','teaser'] as const){assert.equal(new Set([b[k],i[k],e[k]]).size,3,`${w.topic}.${k} repeats across levels`);}
  assert.deepEqual([b.level,i.level,e.level],['beginner','intermediate','expert']);}
});
