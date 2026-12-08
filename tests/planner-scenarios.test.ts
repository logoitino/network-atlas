/* The how-to scenarios (src/planner/scenarios): every one builds a complete, verified network from catalog hardware,
   and the build guide types it back from factory. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {planScenario,SCENARIOS,type ScenarioId} from '../src/planner/index.ts';
import {applianceModels,references} from '../src/references.ts';
import {isPdu,servicePorts} from '../src/service.ts';
import {runRemainingSteps} from '../src/ui/guideRunner.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import type {Board} from '../src/board.ts';

// the catalogue is the appliance list plus the reference chassis (a leaf can be either)
const CATALOG=new Set([...Object.values(applianceModels).flat().map(m=>(m as {key:string}).key),...Object.keys(references)]);

test('every scenario builds a verified network from catalog hardware',()=>{
 assert.equal(SCENARIOS.length,10);
 for(const s of SCENARIOS){
  const plan=planScenario(s.id);
  const bad=plan.checks.filter(c=>!c.ok);
  assert.deepEqual(bad.map(c=>c.label),[],`${s.id}: ${bad.length} checks fail`);
  assert.ok(plan.checks.length>=5,`${s.id}: only ${plan.checks.length} checks`);
  // catalog only: no invented models
  for(const d of plan.board.devices){const key=String(d.reference??d.modelKey??'');
   if(key)assert.ok(CATALOG.has(key),`${s.id}: ${d.name} uses ${key}, which is not in the catalog`);}
  // every rack the plan builds has A/B PDUs, and every PSU a cord
  for(const r of plan.board.racks){
   if((r as {standard?:string}).standard==='orv3')continue;
   const pdus=plan.board.devices.filter(d=>d.rack===r.id&&isPdu(d));
   assert.ok(pdus.length>=2,`${s.id}: ${r.name} has ${pdus.length} PDU(s)`);
  }
  const unfed=plan.board.devices.filter(d=>(d.hw?.psus??[]).some(p=>p.unfed));
  assert.deepEqual(unfed.map(d=>d.name),[],`${s.id}: PSUs with no cord`);
  // the plan says what it is and what the lab cannot do
  assert.ok(plan.title.length>5&&plan.summary.length>80,`${s.id}: thin summary`);
  assert.ok(s.teaches.length>=3&&s.goal.length>20,`${s.id}: thin scenario info`);
  assert.ok(plan.buildGuide.length>20,`${s.id}: ${plan.buildGuide.length} build steps`);
 }
});

test('scenario device names are stable (the how-to guides quote them)',()=>{
 const want:Partial<Record<ScenarioId,string[]>>={
  'sdwan-branch':['ISP-A','ISP-B','HQ-FW','HQ-CORE','HQ-SRV-1','BR1-FW','BR1-SW','BR1-PC-1','BR2-FW','BR2-SW','BR2-PC-1'],
  'app-hosting':['ISP / Internet','EDGE-FW-1','EDGE-FW-2','LEAF-1','LEAF-2','WEB-1','WEB-2','APP-1','APP-2','DB-1','SVC-DNS','MON-1','BASTION-1','OOB-SW','CONSOLE-1'],
  'multisite-vpn':['ISP / Internet','HQ-FW','HQ-SW','HQ-SRV-1','SITE1-RTR','SITE1-SW','SITE1-PC-1'],
  'colo-mmr':['CARRIER-1','CARRIER-2','EDGE-RTR-1','EDGE-RTR-2','CAGE-FW','CAGE-LEAF-1','CAGE-LEAF-2','CAGE-SRV-1','CAGE-SRV-2'],
  'dr-pair':['ISP / Internet','PRI-RTR','PRI-FW','PRI-SW','PRI-APP-1','PRI-DB-1','PRI-DNS','DR-RTR','DR-FW','DR-SW','DR-APP-1','DR-DB-1'],
 };
 for(const [id,names] of Object.entries(want)){
  const have=new Set(planScenario(id as ScenarioId).board.devices.map(d=>d.name));
  for(const n of names)assert.ok(have.has(n),`${id}: no device named ${n}`);
 }
});

test('a scenario built from factory by its own guide ends up working',()=>{
 // one per pattern family, so the suite stays quick: a tunnel design, a published-service design, a two-site design
 for(const id of ['sdwan-branch','multisite-vpn','dr-pair'] as ScenarioId[]){
  const plan=planScenario(id,{},{unconfigured:true});
  const r=runRemainingSteps(plan.board,plan.buildGuide,new Set(),createNetRuntime(),new Map());
  assert.deepEqual(r.problems.map(p=>p.reason),[],`${id}: the guide did not apply cleanly`);
  // the verify steps of the guide re-run against the rebuilt board
  const verify=plan.buildGuide.filter(s=>s.phase==='verify'&&s.check);
  assert.ok(verify.length>0,`${id}: no verification steps`);
  for(const v of verify){const res=v.check!(r.board as Board);assert.ok(res.ok,`${id}: ${v.title} — ${res.detail}`);}
 }
});

test('SD-WAN branch: the vendor variants the how-to teaches all build and verify',()=>{
 const want:Record<string,string>={cisco:'c8300-2n2s-4t2x',fortinet:'fortigate-100f',meraki:'mx68'};
 for(const [vendor,model] of Object.entries(want)){
  const plan=planScenario('sdwan-branch',{vendor:vendor as never});
  assert.deepEqual(plan.checks.filter(c=>!c.ok).map(c=>c.label),[],`${vendor}: checks fail`);
  const edges=plan.board.devices.filter(d=>/^BR\d-FW$/.test(d.name));
  assert.equal(edges.length,2,`${vendor}: branch edges`);
  for(const e of edges)assert.equal(e.modelKey,model,`${vendor}: ${e.name}`);
  // both overlays exist on every branch edge, whatever the vendor
  for(const e of edges)assert.equal((e.net?.vpn?.ipsec??[]).length,2,`${vendor}: ${e.name} tunnels`);
 }
});
