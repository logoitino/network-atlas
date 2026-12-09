/* v48 QA P1-2: importing a planned network as a World site keeps its power cords and console cables (board.serviceCables,
   ids remapped), so after syncPowerFeeds every PSU behind a rack PDU is still fed; every site's hosts still lease and reach
   their default gateway. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank,type Board} from '../src/board.ts';
import {planNetwork,defaultRequest} from '../src/planner/index.ts';
import {importAsSiteDetailed,devicesIn} from '../src/world/sites.ts';
import {psuFeeds,syncPowerFeeds} from '../src/service.ts';
import {leaseAll} from '../src/planner/verify.ts';
import {createNetRuntime,hostAddressOf} from '../src/net/engine.ts';
import {worldSitesBoard} from './world-sites-board.ts';

const unfed=(b:Board,ids:Set<string>)=>b.devices.filter(d=>ids.has(d.id)).flatMap(d=>(psuFeeds(b,d)??[]).filter(f=>!f.fed).map(f=>`${d.name} PSU${f.psu}`));

test('import keeps power cords: no imported PSU is unfed (small business, commercial, enterprise, data center)',()=>{
 let b:Board=blank();
 for(const [tier,kind] of [['small-business','small-business'],['commercial','commercial'],['enterprise','enterprise'],['data-center','datacenter']] as const){
  const plan=planNetwork(defaultRequest(tier)).board,before=unfed(syncPowerFeeds(plan),new Set(plan.devices.map(d=>d.id)));
  const r=importAsSiteDetailed(b,plan,kind);b=syncPowerFeeds(r.board);const ids=new Set(devicesIn(b,r.site.id).map(d=>d.id));
  assert.deepEqual(unfed(b,ids).filter(x=>!before.some(y=>x.endsWith(y))),[],`${kind}: every PSU fed as in the plan`);
  assert.equal(unfed(b,ids).length,before.length,`${kind}: same unfed count as the plan itself (${before.length})`);
  // cords re-pointed at the remapped ids, none dangling
  const all=new Set(b.devices.map(d=>d.id));for(const c of b.serviceCables??[])assert.ok(all.has(c.a.device)&&all.has(c.b.device),'no dangling cord');
  assert.ok((plan.serviceCables??[]).length===0||(b.serviceCables??[]).some(c=>ids.has(c.a.device)),`${kind}: its cords came along`);
 }
 const ids=[...(b.serviceCables??[]).map(c=>c.id),...b.cables.map(c=>c.id)];assert.equal(new Set(ids).size,ids.length,'cable ids unique across sites');
});

test('world-sites fixture: every device powered and every site host reaches its gateway',()=>{
 const {board}=worldSitesBoard({city:true});const b=syncPowerFeeds(board);
 const bad=b.devices.flatMap(d=>(psuFeeds(b,d)??[]).filter(f=>!f.fed).map(f=>`${d.name} PSU${f.psu}`));assert.deepEqual(bad,[],'no unfed PSU anywhere');
 const hosts=b.devices.filter(d=>d.net?.host?.mode==='dhcp').map(d=>d.id);const l=leaseAll(b,hosts);assert.deepEqual(l.failed,[],'all hosts lease');
 const rt=createNetRuntime();let checked=0;
 for(const s of l.board.sites??[]){const hs=devicesIn(l.board,s.id).filter(d=>d.kind==='workstation'&&hostAddressOf(d).ip&&hostAddressOf(d).gateway);
  for(const h of hs.slice(0,3)){const gw=hostAddressOf(h).gateway!;const r=rt.ping(l.board,h.id,gw,{count:2});assert.ok(r.replies?.some(x=>x.type==='echo-reply'),`${s.name}: ${h.name} → gateway ${gw}`);checked++;}}
 assert.ok(checked>=4,`checked ${checked} hosts`);
});
