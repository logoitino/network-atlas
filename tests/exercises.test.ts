import {budget} from './timing.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {EXERCISES,PENDING_EXERCISES,UI_SOLVERS} from '../src/exercises/index.ts';
import {parseBoard,ports,type Board} from '../src/board.ts';
import {runLiveCli,initialCli,consoleStartCli,needsSetup,runHostSession,type HostSession} from '../src/manage.ts';
import {runHostCommand} from '../src/hostShell.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import type {Exercise,ExerciseTask} from '../src/exercises/types.ts';

/** Pure verification tasks that legitimately pass on the starting board. */
const INITIALLY_PASSING=new Set(['dc-ecmp-plane-failure/ecmp']);
/** Tasks whose model answer is correct but the simulator cannot satisfy yet (reported upstream). Run as todo. */
const KNOWN_GAPS:Record<string,string>={};
/** Exercises whose solved board loses state on save/load because of a board.ts bug (reported upstream). */
const ROUNDTRIP_GAPS:Record<string,string>={
};
const CLI_ERROR=/^%\s*(Invalid|Incomplete|Ambiguous|Unrecognized)|command not found|subcommand not found|Invalid port name|Invalid (prefix|address)/m;

const key=(e:Exercise,t:ExerciseTask)=>`${e.id}/${t.id}`;
type Rt=ReturnType<typeof createNetRuntime>;
function runCheck(e:Exercise,t:ExerciseTask,b:Board,rt:Rt=createNetRuntime()){return t.check({board:b,rt});}
/** Apply a task's model answer in order. A 'ui' step uses UI_SOLVERS only if the task is not already passing
    (so a CLI/host answer listed first is what gets tested). Returns the board and any CLI/host errors. */
function applyTask(e:Exercise,t:ExerciseTask,b:Board,rt:Rt):{board:Board;errors:string[]}{
 let usedUi=false;const errors:string[]=[];
 for(const step of t.solution??[]){
  if(step.mode==='cli'){const dv=b.devices.find(x=>x.id===step.device);let s=dv&&needsSetup(dv)?consoleStartCli(dv):initialCli;for(const line of step.lines){const r=runLiveCli(b,step.device,s,line,rt);if(CLI_ERROR.test(r.output))errors.push(`${key(e,t)} on ${step.device}: "${line}" → ${r.output.trim().split('\n').slice(-1)[0]}`);b=r.board;s=r.session;}}
  else if(step.mode==='host'){let hs:HostSession={};for(const line of step.lines){const r=runHostSession(b,rt,step.device,hs,line);if(/not recognized|command not found|Error:/.test(r.output))errors.push(`${key(e,t)} host ${step.device}: "${line}" → ${r.output.trim()}`);b=r.board;hs=r.session;}}
  else if(!usedUi){const solve=UI_SOLVERS[e.id]?.[t.id];if(solve&&!runCheck(e,t,b,rt).ok){b=solve(b);usedUi=true;}}
 }
 return {board:b,errors};
}
/** Solve the whole exercise; returns every problem found (empty = all good). */
function solveAll(e:Exercise):string[]{
 let b=e.setup();const rt=createNetRuntime(),out:string[]=[];
 for(const task of e.tasks){
  const r=applyTask(e,task,b,rt);b=r.board;out.push(...r.errors);
  const c=runCheck(e,task,b,rt);
  if(!c.ok&&!KNOWN_GAPS[key(e,task)])out.push(`${key(e,task)} still failing after its solution: ${c.detail}`);
  const g=task.ghost;if(g&&!b.cables.some(x=>x.type===g.type&&[[x.a,x.b],[x.b,x.a]].some(([p,q])=>p.device===g.a.device&&p.port===g.a.port&&q.device===g.b.device&&q.port===g.b.port)))out.push(`${key(e,task)} ghost cable does not match the solved board`);
 }
 for(const task of e.tasks){if(KNOWN_GAPS[key(e,task)]||INITIALLY_PASSING.has(key(e,task)))continue;const c=runCheck(e,task,b,rt);if(!c.ok&&!out.some(x=>x.startsWith(key(e,task))))out.push(`${key(e,task)} regressed by later tasks: ${c.detail}`);
  /* best of up to 3: a busy machine (parallel agents running npm test) stalls one run, a real regression is slow every run */let ms=Infinity;for(let k=0;k<3&&ms>=budget(20);k++){const t0=performance.now();runCheck(e,task,b,rt);ms=Math.min(ms,performance.now()-t0);}if(ms>=budget(20))out.push(`${key(e,task)} slow on solved board (${ms.toFixed(1)} ms)`);}
 try{const back=parseBoard(JSON.stringify(b));const norm=(x:Board)=>{const j=JSON.parse(JSON.stringify(x));for(const d of j.devices)if(d.net)delete d.net.startup;return j;};try{assert.deepEqual(norm(back),norm(b));}catch{if(!ROUNDTRIP_GAPS[e.id])out.push(`${e.id}: solved board does not survive save/load (a field the solution sets is dropped by parseBoard)`);}}catch(err){out.push(`solved board is not a valid save: ${(err as Error).message}`);}
 return out;
}

test('model answers and task text never teach weak passwords',()=>{
 const weak=/\b(secret|password)\s+(class|cisco|admin|password|Admin123|123456)\b/i;
 for(const e of [...EXERCISES,...PENDING_EXERCISES])for(const t of e.tasks){
  for(const txt of [t.title,t.hint??'',...(t.solution??[]).flatMap(s=>s.lines)])assert.doesNotMatch(txt,weak,`${e.id}/${t.id}: ${txt}`);}
});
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
   assert.ok(t.focus,`${key(e,t)} needs a focus`);const fd=b.devices.find(d=>d.id===t.focus!.device);assert.ok(fd,`${key(e,t)} focus device`);
   if(t.focus!.port)assert.ok(ports(fd!).includes(t.focus!.port),`${key(e,t)} focus port ${t.focus!.port}`);
   if(t.ghost)for(const end of [t.ghost.a,t.ghost.b]){const gd=b.devices.find(d=>d.id===end.device);assert.ok(gd&&ports(gd).includes(end.port),`${key(e,t)} ghost end ${end.device}:${end.port}`);}
   if(t.solution!.some(s=>s.mode==='ui'&&!t.solution!.some(x=>x.mode!=='ui'))&&!INITIALLY_PASSING.has(key(e,t))&&!t.id.startsWith('verify'))assert.ok(UI_SOLVERS[e.id]?.[t.id],`${key(e,t)} ui-only solution needs a UI_SOLVERS entry`);
  }
 });
 test(`${e.id}: tasks start incomplete and checks are fast`,()=>{
  const b=e.setup();
  for(const t of e.tasks){
   const r=runCheck(e,t,b);
   if(INITIALLY_PASSING.has(key(e,t)))assert.ok(r.ok,`${key(e,t)} should pass initially`);
   else{assert.equal(r.ok,false,`${key(e,t)} passes before any work`);assert.ok(r.detail&&r.detail.length>5,`${key(e,t)} needs a failure detail`);}
   const t0=performance.now();for(let i=0;i<3;i++)runCheck(e,t,b);const ms=(performance.now()-t0)/3;
   assert.ok(ms<budget(20),`${key(e,t)} check took ${ms.toFixed(1)} ms`);
  }
 });
 test(`${e.id}: model solutions make every task pass`,()=>{const p=solveAll(e);assert.deepEqual(p,[],p.join('\n'));});
}

for(const [id,why] of Object.entries(ROUNDTRIP_GAPS))test(`save/load gap ${id}`,t=>{const e=EXERCISES.find(x=>x.id===id)!;let b=e.setup();const rt=createNetRuntime();for(const task of e.tasks)b=applyTask(e,task,b,rt).board;
 const back=parseBoard(JSON.stringify(b));const norm=(x:Board)=>{const j=JSON.parse(JSON.stringify(x));for(const d of j.devices)if(d.net)delete d.net.startup;return j;};
 try{assert.deepEqual(norm(back),norm(b));t.diagnostic(`${id} now survives save/load — remove it from ROUNDTRIP_GAPS`);}catch{t.todo(why);}});
for(const [k,why] of Object.entries(KNOWN_GAPS))test(`known gap ${k}`,t=>{const e=EXERCISES.find(x=>x.id===k.split('/')[0])??PENDING_EXERCISES.find(x=>x.id===k.split('/')[0]);assert.ok(e,`unknown exercise in KNOWN_GAPS: ${k}`);
 let b=e.setup();const rt=createNetRuntime();for(const task of e.tasks){b=applyTask(e,task,b,rt).board;if(key(e,task)===k){if(task.check({board:b,rt}).ok)t.diagnostic(`${k} now passes — remove it from KNOWN_GAPS`);else t.todo(why);return;}}});

test('pending exercises are valid boards and not in the catalog',()=>{
 for(const e of PENDING_EXERCISES){assert.ok(!EXERCISES.some(x=>x.id===e.id));assert.deepEqual(parseBoard(JSON.stringify(e.setup())),e.setup());}
});
for(const e of PENDING_EXERCISES){
 test(`pending ${e.id}: model solution`,t=>{let p:string[];try{p=solveAll(e);}catch(x){p=[`simulator threw: ${(x as Error).message}`];}if(p.length)t.todo(`waiting on simulator: ${p[0]}`);else t.diagnostic(`${e.id} now passes — move it into EXERCISES`);});
}
