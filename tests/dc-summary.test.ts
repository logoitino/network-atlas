import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank,make,type Board} from '../src/board.ts';
import {POWER} from '../src/power.ts';
import {crahRect,addDcSite,adoptBoardRacks,allSlots,calc,dcSite,fibrePlan,inside,overlaps,readDc,rowRect,withDc} from '../src/dc/model.ts';
import {addAiRow,liquidPlan} from '../src/dc/liquid.ts';
import {applyTier} from '../src/dc/facility.ts';
import {dcimTelemetry} from '../src/dc/dcim.ts';
import {powerPlan} from '../src/dc/powerPlan.ts';
import {allIssues} from '../src/dc/review.ts';
import {dcSummary,dcSummaryData} from '../src/dc/summary.ts';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
const plantErrors=(b:Board,id:string)=>allIssues(b,id).filter(i=>i.severity==='error'&&/UPS|Generator|Chiller|floor PDU|feed|Cooling units|Tier .* (power|cooling)/i.test(i.title)).map(i=>i.title);
test('+ AI row re-sizes plant for the chosen Tier and redundancy (no stale UPS/generator/feed errors)',()=>{
 for(const tier of ['II','III','IV'] as const){
  const s=addDcSite(blank(),'AI',{rowsPerHall:2,racksPerRow:6,kWPerRack:10,maxBoardRacks:12});let b=applyTier(s.board,s.siteId,tier);
  b=addAiRow(b,s.siteId,'hall-1',{count:6});
  assert.deepEqual(plantErrors(b,s.siteId),[],`Tier ${tier}`);
  const c=calc(b,s.siteId)!;assert.ok(c.ups.installed*c.ups.unitKW>=c.sizingKW);assert.ok(c.generator.installed*c.generator.unitKW>=c.facilityKW);
  assert.ok(c.feeds.every(f=>f.failoverPct<=80));assert.ok(c.ups.runtimeMin>=5,`runtime ${c.ups.runtimeMin}`);
  const lp=liquidPlan(b,s.siteId)!;assert.ok(lp.cdus.every(x=>x.loadPct<=100)&&lp.spareCdus>=2);
  if(tier==='IV'){const m=readDc(dcSite(b,s.siteId))!;assert.equal(m.electrical.topology,'2N');assert.ok(c.crahInstalled>=2*c.crahNeeded,`${c.crahInstalled} vs ${c.crahNeeded}`);}
  // CRAHs added by the resize never collide with rows or each other
  const h=readDc(dcSite(b,s.siteId))!.halls[0];for(const u of h.crah)for(const r of h.rows){const rr=rowRect(r);assert.ok(!overlaps(crahRect(u),{x:rr.x,y:rr.y-1.2,w:rr.w,d:rr.d+2.4}),`CRAH ${u.id} in row ${r.name}`);}
 }
});
test('adopting planner racks into a hall that already has AI rows',()=>{
 const pb=planNetwork(defaultRequest('data-center')).board,s=addDcSite(pb,'Mixed',{rowsPerHall:1,racksPerRow:1,maxBoardRacks:0});
 // the hall starts with only planned positions: add AI rows first, then adopt the planner racks
 let b=addAiRow(s.board,s.siteId,'hall-1',{count:4});const aiBefore=readDc(dcSite(b,s.siteId))!.halls[0].rows.filter(r=>r.role==='ai').map(r=>({id:r.id,name:r.name,y:r.y,n:r.racks.length}));
 assert.equal(aiBefore.length,2);assert.ok(aiBefore.every(r=>!['A','B','C'].includes(r.name)),'AI rows avoid the planner row letters');
 b=adoptBoardRacks(b,s.siteId);const m=readDc(dcSite(b,s.siteId))!,h=m.halls[0],slots=allSlots(m);
 for(const r of aiBefore){const x=h.rows.find(y=>y.id===r.id)!;assert.equal(x.name,r.name);assert.equal(x.y,r.y);assert.equal(x.racks.length,r.n);assert.equal(x.role,'ai');}
 assert.ok(pb.racks.every(r=>slots.some(p=>p.slot.rackId===r.id)));
 for(let i=0;i<slots.length;i++){assert.ok(inside(slots[i].rect,{x:h.x,y:h.y,w:h.w,d:h.d}));for(let j=i+1;j<slots.length;j++)assert.ok(!overlaps(slots[i].rect,slots[j].rect));}
 for(const c of h.cdus??[])for(const p of slots)assert.ok(!overlaps({x:c.x,y:c.y,w:.6,d:1.2},p.rect),`CDU ${c.id} on ${p.slot.label}`);
 assert.equal(fibrePlan(b,s.siteId).trunks.length,fibrePlan(pb).trunks.length);
 assert.deepEqual(plantErrors(b,s.siteId),[]);
});
test('real device draw from liquid AI models flows into DCIM and powerPlan',()=>{
 const key='gb300-nvl72-compute-tray-test';(POWER as Record<string,unknown>)[key]={typicalW:5800,maxW:6600,psuCount:0,psuW:0,feed:'busbar',illustrative:true};
 try{
  let {board,siteId}=addDcSite(blank(),'GB',{rowsPerHall:2,racksPerRow:4,kWPerRack:10,maxBoardRacks:8});
  board=withDc(board,siteId,m=>{const s=allSlots(m)[0].slot;s.kWDesign=130;s.rackPdu='servertech-pro3x-60';});
  const rk=board.racks[0].id;for(let i=0;i<18;i++)board.devices.push({...make('server',i),id:`gb${i}`,name:`gb300-tray-${i}`,modelKey:key as never,rack:rk,unit:1+i*2});
  assert.ok(allIssues(board,siteId).some(i=>/no CDU/.test(i.title)),'liquid model without a CDU is flagged');
  board=withDc(board,siteId,m=>{const h=m.halls[0];(h.cdus??=[]).push({id:'cdu-x',model:'coolit-chx750',kind:'in-row',kW:750,x:h.x+.3,y:h.y+h.d-1.5});allSlots(m)[0].slot.liquid={cdu:'cdu-x'};});
  const t=dcimTelemetry(board,siteId,{t:15*3600,load:.8}),r=t.racks.find(x=>x.rackId===rk)!;
  assert.ok(r.kW>95&&r.kW<130,`${r.kW} kW`);assert.ok(r.liquid&&Math.abs(r.liquid.liquidKW/r.kW-.85)<.02,'liquid split applies by model');
  const lp=liquidPlan(board,siteId)!,lr=lp.racks.find(x=>x.slotId===r.slotId)!;assert.ok(lr.kW>=118,'plan uses max draw');
  const c=calc(board,siteId)!,rc=c.racks.find(x=>x.rackId===rk)!;assert.equal(rc.cooling,'dlc');
  assert.ok(!allIssues(board,siteId).some(i=>/beyond air cooling/.test(i.title)&&i.targets?.some(x=>x.slotId===r.slotId)));
  const pp=powerPlan(board,siteId)!,pr=pp.racks.find(x=>x.slotId===r.slotId)!;assert.ok(pr.pdusPerRack>=6&&/PRO3X/.test(pr.pdu),`${pr.pdusPerRack} ${pr.pdu}`);
 }finally{delete (POWER as Record<string,unknown>)[key];}
});
test('dcSummary exports one page of markdown and HTML',()=>{
 const s=addDcSite(blank(),'Summit DC',{rowsPerHall:2,racksPerRow:6,kWPerRack:10,maxBoardRacks:12});let b=applyTier(s.board,s.siteId,'III');b=addAiRow(b,s.siteId,'hall-1',{count:4});
 const md=dcSummary(b,s.siteId);
 for(const h of ['# Summit DC — data center design summary','## Site & Tier','## Power chain','## Cooling','## Structured cabling','## Facility checklist','## Issues'])assert.ok(md.includes(h),h);
 assert.match(md,/Tier III/);assert.match(md,/kW to liquid/);assert.match(md,/\| ID \| From → To \| Type \| Length \|/);assert.ok(!/undefined|NaN/.test(md));
 const html=dcSummary(b,s.siteId,{format:'html'});assert.match(html,/^<!doctype html>/);assert.match(html,/<table class="kv">/);assert.ok(!/undefined|NaN/.test(html));
 assert.ok(dcSummaryData(b,s.siteId)!.kpis.length===6);
 assert.equal(dcSummary(blank(),'nope'),'');
});
