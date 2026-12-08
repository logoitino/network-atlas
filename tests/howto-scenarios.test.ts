import test from 'node:test';
import assert from 'node:assert/strict';
import {buildHowTo} from '../src/learn/howtos.ts';
import {initProgress,tickProgress} from '../src/learn/howto.ts';
import {planScenario,type ScenarioId} from '../src/planner/index.ts';
import {runRemainingSteps} from '../src/ui/guideRunner.ts';
import {createNetRuntime} from '../src/net/engine.ts';

/* Every how-to scenario end to end: the unconfigured start board, every guide step typed into the device consoles /
   host shells (as a learner would), then every guide check must tick from the board. (home and small-office run in
   tests/howto.test.ts with more detail.) */
for(const id of ['sdwan-branch','app-hosting','campus','multisite-vpn','dc-evpn','ai-pod','colo-mmr','dr-pair','dual-isp-campus'] as ScenarioId[])
 test(`how-to ${id}: typing every guide step rebuilds it and every check ticks`,()=>{
  const h=buildHowTo(id,'expert'),b0=h.start!(),p=initProgress(h,b0);
  assert.ok(h.steps.some(s=>s.realGear),'names what real gear does that the lab does not');
  const r=runRemainingSteps(b0,planScenario(id,{},{unconfigured:true}).buildGuide??[],new Set(),createNetRuntime(),new Map());
  assert.deepEqual(r.problems.map(x=>x.reason.slice(0,120)),[]);
  const p2=tickProgress(h,p,r.board);
  assert.deepEqual(h.steps.filter(s=>s.check&&!s.realGear&&!p2.done.has(s.id)&&!(s.onDemand&&s.check(r.board).ok)).map(s=>`${s.title}: ${s.check!(r.board).detail}`),[]);
 });
