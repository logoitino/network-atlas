import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank} from '../src/board.ts';
import {addDcSite,allSlots,dcSite,readDc,rowRect,overlaps,setPerfTiles,issues,tileCfmPerRack,perfTilesOf} from '../src/dc/model.ts';
import {dcimTelemetry} from '../src/dc/dcim.ts';
import {ironbow,irTemps,trayFillColor,walkMove} from '../src/dc/hall3d.ts';
import {alongPath,rollInPath,rollProgress} from '../src/dc/buildseq.ts';
import {COACH} from '../src/dc/coach.ts';
const raised=()=>addDcSite(blank(),'DC',{rowsPerHall:4,racksPerRow:6,kWPerRack:8,coolingType:'crah-raised-floor',maxBoardRacks:24});
test('raised-floor tiles: 56 % grate default feeds 8 kW; 25 % tiles starve the rack (inlet rises, issue raised)',()=>{
 const {board,siteId}=raised(),h=readDc(dcSite(board,siteId))!.halls[0];assert.deepEqual(perfTilesOf(h),{openPct:56,perRack:1});assert.equal(tileCfmPerRack(h),1500);
 const T=40000,base=dcimTelemetry(board,siteId,{t:T,load:1}),b25=setPerfTiles(board,siteId,h.id,{openPct:25,perRack:1}),low=dcimTelemetry(b25,siteId,{t:T,load:1});
 const avg=(x:typeof base)=>x.racks.reduce((a,r)=>a+r.inletC,0)/x.racks.length;assert.ok(avg(low)>avg(base)+1,`${avg(base)} → ${avg(low)}`);
 assert.ok(low.racks.every(r=>r.cfmAvailable<=500));
 assert.ok(issues(b25,siteId).some(i=>/tile airflow|tiles deliver less air/.test(i.title)));assert.ok(!issues(board,siteId).some(i=>/tile airflow|tiles deliver less air/.test(i.title)));
 const b2=setPerfTiles(board,siteId,h.id,{openPct:25,perRack:3});assert.equal(tileCfmPerRack(readDc(dcSite(b2,siteId))!.halls[0]),1500);
 // slab halls are unaffected
 const slab=addDcSite(blank(),'S',{rowsPerHall:2,racksPerRow:2}),hs=readDc(dcSite(slab.board,slab.siteId))!.halls[0];assert.equal(perfTilesOf(hs),undefined);
});
test('3D build: cabinets roll in along a lane and the end aisle, never through another row',()=>{
 const {board,siteId}=raised(),m=readDc(dcSite(board,siteId))!,h=m.halls[0],slots=allSlots(m);
 for(const p of slots){const path=rollInPath(h,p);assert.deepEqual(path.at(-1),[p.rect.x,p.rect.y]);
  for(let u=0;u<.96;u+=.02){const q=alongPath(path,u),r={x:q[0]+.02,y:q[1]+.02,w:p.rect.w-.04,d:p.rect.d-.04};for(const row of h.rows){if(row.id===p.row.id)continue;assert.ok(!overlaps(rowRect(row),r),`${p.slot.label} crosses row ${row.name} at u=${u.toFixed(2)}`);}}}
 assert.equal(rollProgress(3,0,10),0);assert.equal(rollProgress(4,9,10),1);assert.ok(rollProgress(3.5,0,10)>rollProgress(3.5,9,10));
});
test('walk mode moves, collides with cabinets and stays inside the hall',()=>{
 const blockers=[{x:2,y:0,w:1,d:1}],bounds={x:0,y:0,w:10,d:10};
 const a=walkMove({x:5,z:5},0,{f:1,s:0},.5,blockers,bounds);assert.equal(a.x,5);assert.ok(Math.abs(a.z-4.5)<1e-9,'yaw 0 looks toward −z');
 const b=walkMove({x:1.5,z:.5},-Math.PI/2,{f:1,s:0},.5,blockers,bounds);assert.ok(Math.abs(b.x-1.5)<1e-9&&Math.abs(b.z-.5)<1e-9,'blocked by the cabinet');
 const c=walkMove({x:.3,z:5},Math.PI/2,{f:1,s:0},1,[],bounds);assert.deepEqual(c,{x:.3,z:5},'wall');
});
test('IR thermography and tray-fill palettes come from model temperatures',()=>{
 const {board,siteId}=raised(),T=40000,tel=dcimTelemetry(board,siteId,{t:T,load:1}),ir=irTemps(tel);assert.equal(ir.size,tel.racks.length);
 const r=[...ir.values()][0];assert.ok(r.front[0]<=r.front[2]&&r.rear>r.front[1]);
 const cold=ironbow(18),hot=ironbow(45);assert.ok(cold[0]<.1&&hot[0]>.9&&hot[1]>.9);
 const rk=board.racks[0].id,hotTel=dcimTelemetry(board,siteId,{t:T,load:1,faults:[{kind:'blanking-removed',rackId:rk}]});assert.ok(irTemps(hotTel).get(allSlots(readDc(dcSite(board,siteId))!).find(p=>p.slot.rackId===rk)!.slot.id)!.hot);
 assert.equal(trayFillColor(30),0x22c55e);assert.equal(trayFillColor(45),0xf59e0b);assert.equal(trayFillColor(60),0xef4444);
 for(const k of ['tiles','cabinet3d','overhead','doors','walk','ir','trayfill','build3d'])assert.ok(COACH[k]?.body.length>=2,k);
});
import {setHallCooling} from '../src/dc/model.ts';
test('choosing CRAH + raised floor gives the hall a 600 mm floor with default tiles; leaving it removes them',()=>{
 const {board,siteId}=addDcSite(blank(),'S',{rowsPerHall:2,racksPerRow:4}),h0=readDc(dcSite(board,siteId))!.halls[0];assert.equal(h0.raisedFloorMm,undefined);
 const b1=setHallCooling(board,siteId,h0.id,'crah-raised-floor'),h1=readDc(dcSite(b1,siteId))!.halls[0];assert.equal(h1.coolingType,'crah-raised-floor');assert.equal(h1.raisedFloorMm,600);assert.deepEqual(perfTilesOf(h1),{openPct:56,perRack:1});
 const b2=setPerfTiles(b1,siteId,h0.id,{openPct:25,perRack:2}),b3=setHallCooling(b2,siteId,h0.id,'crah-slab'),h3=readDc(dcSite(b3,siteId))!.halls[0];assert.equal(h3.raisedFloorMm,undefined);assert.equal(h3.perfTiles,undefined);
 const r=raised(),hr=readDc(dcSite(r.board,r.siteId))!.halls[0];assert.equal(readDc(dcSite(setHallCooling(r.board,r.siteId,hr.id,'crah-raised-floor'),r.siteId))!.halls[0].raisedFloorMm,900,'keeps an existing floor height');
});
