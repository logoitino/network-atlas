import test from 'node:test';
import assert from 'node:assert/strict';
import {EXERCISES,PENDING_EXERCISES,catalogStages} from '../src/exercises/index.ts';
import {SKILLS,SKILL_IDS,EXERCISE_SKILLS,PENDING_IDS,mastery,recommend,learningPath,adaptiveHint,type Progress,type SkillId} from '../src/exercises/skills.ts';

const done=(ids:string[],extra:Partial<Progress['exercises'][string]>={}):Progress=>({exercises:Object.fromEntries(ids.map(id=>[id,{best:1,completedAt:1,hintsUsed:0,answersShown:0,timeS:60,...extra}]))});
let seed=7;const rnd=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648;

test('every exercise is mapped to 1–3 known skills, and every skill has an exercise',()=>{
 for(const e of [...EXERCISES,...PENDING_EXERCISES]){const s=EXERCISE_SKILLS[e.id];assert.ok(s&&s.length>=1&&s.length<=3,`${e.id} mapped`);for(const k of s)assert.ok(SKILL_IDS.includes(k),`${e.id}: ${k}`);}
 assert.deepEqual(Object.keys(EXERCISE_SKILLS).sort(),[...EXERCISES,...PENDING_EXERCISES].map(e=>e.id).sort());
 assert.deepEqual([...PENDING_IDS].sort(),PENDING_EXERCISES.map(e=>e.id).sort(),'skills PENDING_IDS must match index PENDING');
 for(const k of SKILL_IDS)assert.ok(Object.values(EXERCISE_SKILLS).some(v=>v.includes(k)),`skill ${k} has no exercise`);
});
test('every exercise has a short concept',()=>{for(const e of [...EXERCISES,...PENDING_EXERCISES])assert.ok(e.concept&&e.concept.length>20&&e.concept.length<260,`${e.id} concept`);});
test('skills have labels, descriptions, icons and an acyclic prerequisite graph',()=>{
 for(const k of SKILL_IDS){const s=SKILLS[k];assert.ok(s.label&&s.description&&/^M[\d.\s\-MLHVCSQTAZmlhvcsqtaz,]+$/.test(s.icon),k);for(const q of s.prereqs)assert.ok(SKILL_IDS.includes(q));}
 const state=new Map<SkillId,number>();const visit=(k:SkillId)=>{if(state.get(k)===1)assert.fail(`prereq cycle through ${k}`);if(state.get(k)===2)return;state.set(k,1);SKILLS[k].prereqs.forEach(visit);state.set(k,2);};SKILL_IDS.forEach(visit);
});
test('learning path covers every exercise exactly once, in catalog order',()=>{
 const path=learningPath(),ids=path.flatMap(s=>s.exercises);
 assert.deepEqual(path.map(s=>s.stage),['Zero to network','Foundations','Switching','Routing','Services & security','Troubleshooting','Data center']);
 assert.equal(new Set(ids).size,ids.length);assert.deepEqual([...ids].sort(),EXERCISES.map(e=>e.id).sort());
 assert.deepEqual(EXERCISES.map(e=>e.id),ids);
});
test('fresh learner: everything is new and recommendations start with Foundations',()=>{
 const m=mastery({exercises:{}});for(const k of SKILL_IDS)assert.equal(m[k].level,0);
 const r=recommend({exercises:{}});assert.equal(r.length,3);for(const x of r)assert.ok([...learningPath()[0].exercises,...learningPath()[1].exercises].includes(x.exercise),x.exercise);
});
test('following recommendations completes every exercise (no prerequisite deadlock) and never re-suggests completed work early',()=>{
 const p:Progress={exercises:{}};
 for(let i=0;i<EXERCISES.length;i++){const r=recommend(p);assert.ok(r.length>0);for(const x of r)assert.equal(p.exercises[x.exercise]?.completedAt,undefined,`completed ${x.exercise} recommended at step ${i}`);
  p.exercises[r[0].exercise]={best:1,completedAt:i+1,hintsUsed:0,answersShown:0,timeS:30};}
 assert.equal(Object.keys(p.exercises).length,EXERCISES.length);
 const review=recommend(p);assert.equal(review.length,3);assert.ok(review.every(x=>/^Review/.test(x.reason)));
});
test('recommend respects prerequisites: a locked skill is never offered as ready',()=>{
 const r=recommend(done(['cable-small-office']));
 for(const x of r)if(!/^Coming up/.test(x.reason))for(const s of EXERCISE_SKILLS[x.exercise])for(const q of SKILLS[s].prereqs)assert.ok(q==='cabling'||q==='racking'||SKILLS[q].prereqs.length===0&&false||['cabling'].includes(q),`${x.exercise} needs ${q}`);
});
test('mastery is monotonic: more progress never lowers a score; shown answers lower it',()=>{
 const ids=EXERCISES.map(e=>e.id);
 for(let trial=0;trial<200;trial++){
  const p:Progress={exercises:{}};for(const id of ids)if(rnd()<0.5)p.exercises[id]={best:Math.round(rnd()*10)/10,hintsUsed:Math.floor(rnd()*4),answersShown:Math.floor(rnd()*3),timeS:100,...(rnd()<0.5?{completedAt:1}:{})};
  const id=ids[Math.floor(rnd()*ids.length)],before=mastery(p),cur=p.exercises[id]??{best:0,hintsUsed:0,answersShown:0,timeS:0};
  const better:Progress={exercises:{...p.exercises,[id]:{...cur,best:Math.min(1,cur.best+0.3),completedAt:1}}};
  const worse:Progress={exercises:{...p.exercises,[id]:{...cur,answersShown:cur.answersShown+1}}};
  const a=mastery(better),w=mastery(worse);
  for(const s of SKILL_IDS){assert.ok(a[s].score>=before[s].score-1e-9,`${s} dropped after improving ${id}`);assert.ok(a[s].level>=before[s].level,`${s} level dropped`);assert.ok(a[s].done>=before[s].done);
   assert.ok(w[s].score<=before[s].score+1e-9,`${s} rose after showing an answer`);}
 }
 const VL=Object.entries(EXERCISE_SKILLS).filter(([,k])=>k.includes('vlans')).map(([id])=>id).filter(id=>EXERCISES.some(e=>e.id===id));
 const clean=mastery(done(VL)),cheat=mastery(done(VL,{answersShown:2}));
 assert.ok(cheat.vlans.score<clean.vlans.score);assert.equal(clean.vlans.level,3);assert.ok(cheat.vlans.level<3);
});
test('adaptive hints escalate with failed checks',()=>{
 const t=EXERCISES[0].tasks[0];
 assert.deepEqual([0,1,2,3,4,9].map(n=>adaptiveHint(t,n)),['none','nudge','hint','hint','answer','answer']);
 assert.equal(adaptiveHint({...t,hint:undefined,solution:undefined},5),'nudge');
});

test('inside a stage, the next exercise of that stage is recommended first',()=>{
 const path=learningPath();
 for(const st of path){if(st.exercises.length<2)continue;
  const p=done([st.exercises[0]]);const r=recommend(p);
  assert.equal(r[0].exercise,st.exercises[1],`${st.stage}: after ${st.exercises[0]}`);assert.equal(r[0].reason,`Next in ${st.stage}.`);
  assert.equal(new Set(r.map(x=>x.exercise)).size,r.length,'no duplicates');}
 const zero=path[0];assert.equal(zero.stage,'Zero to network');
 const r=recommend(done(['meet-your-switch','first-boot']));assert.equal(r[0].exercise,zero.exercises[zero.exercises.indexOf('first-boot')+1]);
});
test('catalogStages groups every live exercise by stage in learning-path order',()=>{
 const cs=catalogStages();assert.deepEqual(cs.map(s=>s.stage),learningPath().map(s=>s.stage));
 assert.deepEqual(cs.flatMap(s=>s.exercises.map(e=>e.id)),EXERCISES.map(e=>e.id));
});

test('v33 A13: within each learning-path stage, exercise levels never go down (Starter → Core → Advanced → Data center)',async()=>{
 const {catalogStages}=await import('../src/exercises/index.ts');
 const R:Record<string,number>={Starter:0,Core:1,Advanced:2,'Data center':3};
 for(const s of catalogStages())for(let i=1;i<s.exercises.length;i++)assert.ok(R[s.exercises[i].level]>=R[s.exercises[i-1].level],`${s.stage}: ${s.exercises[i-1].id} (${s.exercises[i-1].level}) → ${s.exercises[i].id} (${s.exercises[i].level})`);
});
