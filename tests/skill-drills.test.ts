/* Unit tests for the 8 procedural Skill Drill decks (infinite-variation repetition, multi-angle teaching, mastery stats). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
 DRILL_DECKS,
 DRILL_VENDORS,
 PROJECT_DRILL_DECKS,
 deckStats,
 emptyDrillProgress,
 generateDrill,
 pickMixedDeck,
 recordDrillAttempt,
 verifyForVendor,
} from '../src/learn/drills.ts';
import {DAY_ONE} from '../src/learn/dayOne.ts';
import {EXERCISES} from '../src/exercises/index.ts';
import {PROTOCOL_LAB} from '../src/learn/protocolLab.ts';

test('all 8 procedural drill decks generate valid, varied multi-angle questions with unique choices and real CLI commands',()=>{
 assert.equal(DRILL_DECKS.length,8);
 for(const deck of DRILL_DECKS){
  const prompts=new Set<string>();
  for(let rep=0;rep<12;rep++){
   const q=generateDrill(deck.id,rep);
   assert.equal(q.deck,deck.id);
   assert.ok(q.prompt.length>15,`${deck.id} rep ${rep} prompt`);
   assert.equal(q.choices.length,4,`${deck.id} rep ${rep} has 4 choices`);
   assert.equal(new Set(q.choices).size,4,`${deck.id} rep ${rep} choices are distinct`);
   assert.ok(q.answer>=0&&q.answer<4,`${deck.id} rep ${rep} valid answer index`);
   assert.ok(q.why.length>15,`${deck.id} rep ${rep} why`);
   assert.ok(q.verifyCmd.length>3,`${deck.id} rep ${rep} verifyCmd`);
   assert.ok(q.trap.length>10,`${deck.id} rep ${rep} trap`);
   prompts.add(q.prompt);
  }
  assert.ok(prompts.size>=4,`${deck.id} produces genuine procedural variation across reps (got ${prompts.size} distinct prompts)`);
 }
});

test('mastery tracking records accuracy, streaks, and promotes to Mastered at >=5 reps with >=85% accuracy',()=>{
 let p=emptyDrillProgress();
 assert.equal(deckStats(p,'subnetting').mastery,'new');
 for(let i=0;i<4;i++)p=recordDrillAttempt(p,'subnetting',true);
 assert.equal(deckStats(p,'subnetting').mastery,'solid');
 assert.equal(deckStats(p,'subnetting').streak,4);
 p=recordDrillAttempt(p,'subnetting',true);
 const st=deckStats(p,'subnetting');
 assert.equal(st.attempts,5);
 assert.equal(st.correct,5);
 assert.equal(st.accuracy,100);
 assert.equal(st.mastery,'mastered');
 // Wrong answer resets current streak while preserving bestStreak
 p=recordDrillAttempt(p,'subnetting',false);
 assert.equal(deckStats(p,'subnetting').streak,0);
 assert.equal(deckStats(p,'subnetting').bestStreak,5);
});

test('every Project Studio scale maps to valid drill decks for hands-on protocol study',()=>{
 const ids=new Set(DRILL_DECKS.map(d=>d.id));
 for(const scale of ['home','soho','branch','campus','datacenter','ai-pod'] as const){
  const list=PROJECT_DRILL_DECKS[scale];
  assert.ok(list.length>=2,`${scale} maps to at least 2 drill decks`);
  for(const id of list)assert.ok(ids.has(id),`${scale} references valid deck ${id}`);
 }
});

test('every DRILL_DECKS lab link resolves to a real Day One lesson, Exercise, or Protocol Lab and 200 subnet reps never emit invalid host IPs or .0 broadcasts',()=>{
 const dayIds=new Set(DAY_ONE.map(x=>x.id)),exIds=new Set(EXERCISES.map(x=>x.id)),plabIds=new Set(PROTOCOL_LAB.map(x=>x.id));
 for(const d of DRILL_DECKS){
  const ok=d.lab.kind==='dayone'?dayIds.has(d.lab.ref):d.lab.kind==='exercise'?exIds.has(d.lab.ref):d.lab.kind==='protolab'?plabIds.has(d.lab.ref):false;
  assert.equal(ok,true,`${d.id} lab ref ${d.lab.kind}:${d.lab.ref} must exist`);
 }
 for(let rep=0;rep<200;rep++){
  const q=generateDrill('subnetting',rep);
  assert.equal(new Set(q.choices).size,4,`subnetting rep ${rep} distinct choices`);
  if(rep%4===0){
   const m=q.prompt.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)\/(\d+)/);
   assert.ok(m,`subnetting rep ${rep} has IP/prefix`);
   const host=Number(m[4]),prefix=Number(m[5]),block=1<<(32-prefix),net=Math.floor(host/block)*block,bc=net+block-1;
   assert.ok(host>net&&host<bc,`host .${host} must not be network .${net} or broadcast .${bc}`);
   for(const ch of q.choices)assert.ok(!ch.includes('broadcast .0,'),`no bogus .0 broadcast in "${ch}"`);
  }
 }
});

test('adaptive Mixed Review prioritizes unmastered decks, lastRep advances cleanly, and all 4 vendor CLI verification tables return commands',()=>{
 let p=emptyDrillProgress();
 // Master the first 6 decks; Mixed Review should prioritize the remaining 2 unmastered decks
 for(const d of DRILL_DECKS.slice(0,6))for(let i=0;i<5;i++)p=recordDrillAttempt(p,d.id,true,i);
 assert.equal(p[DRILL_DECKS[0].id].lastRep,5);
 const picked=new Set([0,1,2,3].map(step=>pickMixedDeck(p,step)));
 assert.equal(picked.size,2);
 assert.ok(picked.has(DRILL_DECKS[6].id)&&picked.has(DRILL_DECKS[7].id),'mixed review focuses on remaining unmastered decks');
 // All 8 decks × 4 modes × 4 vendors return non-empty CLI verify strings
 for(const d of DRILL_DECKS)for(const v of DRILL_VENDORS)for(let m=0;m<4;m++){
  const cmd=verifyForVendor(d.id,m,v.id);
  assert.ok(cmd.length>4,`${d.id} mode ${m} ${v.id}`);
 }
});
