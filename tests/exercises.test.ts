import test from 'node:test';
import assert from 'node:assert/strict';
import {EXERCISES,UI_SOLVERS} from '../src/exercises/index.ts';
import {parseBoard,type Board} from '../src/board.ts';
import {runLiveCli,initialCli} from '../src/manage.ts';
import {runHostCommand} from '../src/hostShell.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import type {Exercise,ExerciseTask} from '../src/exercises/types.ts';

/** Pure verification tasks that legitimately pass on the starting board. */
const INITIALLY_PASSING=new Set(['dc-ecmp-plane-failure/ecmp']);
/** Tasks whose model answer is correct but the simulator cannot satisfy yet (reported upstream). Run as todo. */
const KNOWN_GAPS:Record<string,string>={};
const CLI_ERROR=/^%\s*(Invalid|Incomplete|Ambiguous|Unrecognized)|command not found|subcommand not found|Invalid port name|Invalid (prefix|address)/m;

const key=(e:Exercise,t:ExerciseTask)=>`${e.id}/${t.id}`;
function runCheck(e:Exercise,t:ExerciseTask,b:Board){return t.check({board:b,rt:createNetRuntime()});}
function applyTask(e:Exercise,t:ExerciseTask,b:Board,rt=createNetRuntime()):Board{
 let usedUi=false;
 for(const step of t.solution??[]){
  if(step.mode==='cli'){let s=initialCli;for(const line of step.lines){const r=runLiveCli(b,step.device,s,line,rt);assert.doesNotMatch(r.output,CLI_ERROR,`${key(e,t)} on ${step.device}: "${line}" → ${r.output}`);b=r.board;s=r.session;}}
  else if(step.mode==='host'){for(const line of step.lines){const r=runHostCommand(b,rt,step.device,line);assert.doesNotMatch(r.output,/not recognized|command not found/,`${key(e,t)} host "${line}" → ${r.output}`);b=r.board;}}
  else if(!usedUi){const solve=UI_SOLVERS[e.id]?.[t.id];if(solve){b=solve(b);usedUi=true;}}
 }
 return b;
}

test('exercise ids are unique and task ids unique per exercise',()=>{
 assert.ok(EXERCISES.length>=16);
 assert.equal(new Set(EXERCISES.map(e=>e.id)).size,EXERCISES.length);
 for(const e of EXERCISES)assert.equal(new Set(e.tasks.map(t=>t.id)).size,e.tasks.length,e.id);
});

for(const e of EXERCISES){
 test(`${e.id}: setup is a valid, deterministic board with sensible layout`,()=>{
  const b=e.setup();
  assert.deepEqual(parseBoard(JSON.stringify(b)),b);
  assert.deepEqual(e.setup(),b,'setup must be deterministic');
  for(const d of b.devices){assert.ok(d.x>=80&&d.x<=1100&&d.y>=80&&d.y<=560,`${e.id}: ${d.name} at ${d.x},${d.y}`);}
  for(const t of e.tasks){
   assert.ok(t.title&&t.hint&&t.solution?.length,`${key(e,t)} needs title, hint and solution`);
   for(const s of t.solution!)assert.ok(b.devices.some(d=>d.id===s.device),`${key(e,t)} solution device ${s.device} not in board`);
   if(t.focus)assert.ok(b.devices.some(d=>d.id===t.focus!.device),`${key(e,t)} focus device`);
   if(t.solution!.some(s=>s.mode==='ui'&&!t.solution!.some(x=>x.mode!=='ui'))&&!INITIALLY_PASSING.has(key(e,t)))assert.ok(UI_SOLVERS[e.id]?.[t.id],`${key(e,t)} ui-only solution needs a UI_SOLVERS entry`);
  }
 });
 test(`${e.id}: tasks start incomplete and checks are fast`,()=>{
  const b=e.setup();
  for(const t of e.tasks){
   const r=runCheck(e,t,b);
   if(INITIALLY_PASSING.has(key(e,t)))assert.ok(r.ok,`${key(e,t)} should pass initially`);
   else{assert.equal(r.ok,false,`${key(e,t)} passes before any work`);assert.ok(r.detail&&r.detail.length>5,`${key(e,t)} needs a failure detail`);}
   const t0=performance.now();for(let i=0;i<3;i++)runCheck(e,t,b);const ms=(performance.now()-t0)/3;
   assert.ok(ms<20,`${key(e,t)} check took ${ms.toFixed(1)} ms`);
  }
 });
 test(`${e.id}: model solutions make every task pass`,t=>{
  let b=e.setup();const rt=createNetRuntime();
  for(const task of e.tasks){
   b=applyTask(e,task,b,rt);
   const r=runCheck(e,task,b);
   if(KNOWN_GAPS[key(e,task)]){if(!r.ok)t.todo(`${key(e,task)}: ${KNOWN_GAPS[key(e,task)]}`);continue;}
   assert.ok(r.ok,`${key(e,task)} still failing after its solution: ${r.detail}`);
  }
  for(const task of e.tasks){if(KNOWN_GAPS[key(e,task)]||INITIALLY_PASSING.has(key(e,task)))continue;const r=runCheck(e,task,b);assert.ok(r.ok,`${key(e,task)} regressed by later tasks: ${r.detail}`);
   const t0=performance.now();runCheck(e,task,b);assert.ok(performance.now()-t0<20,`${key(e,task)} slow on solved board`);}
  assert.doesNotThrow(()=>parseBoard(JSON.stringify(b)),'solved board must still be a valid save');
 });
}
