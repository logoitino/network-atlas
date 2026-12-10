import {budget} from './timing.ts';
import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank,make} from '../src/board.ts';
import {addDcSite,allSlots,calc,dcSite,fibreY,readDc,rowRect,slotRect,withDc} from '../src/dc/model.ts';
import {dcimTelemetry} from '../src/dc/dcim.ts';
import {springStep,SNAP} from '../src/dc/motion.ts';
const big=()=>{const r=addDcSite(blank(),'DC',{halls:2,rowsPerHall:10,racksPerRow:20,kWPerRack:8,maxBoardRacks:48});for(let i=0;i<48;i++)for(let k=0;k<12;k++)r.board.devices.push({...make('server',k),id:`d${i}-${k}`,name:`d${i}-${k}`,rack:r.board.racks[i].id,unit:1+k*2});return r;};
const med=(f:()=>unknown,n=11)=>{f();const xs:number[]=[];for(let i=0;i<n;i++){const t=performance.now();f();xs.push(performance.now()-t);}return xs.sort((a,b)=>a-b)[n>>1];};
test('telemetry at 400 positions: median sample well inside a frame budget (generous bound for shared CI boxes)',()=>{
 const {board,siteId}=big();assert.equal(allSlots(readDc(dcSite(board,siteId))!).length,400);let t=50000;
 const ms=med(()=>dcimTelemetry(board,siteId,{t:t+=60}));assert.ok(ms<budget(40),`${ms.toFixed(1)} ms per sample`);
});
test('caches stay correct: in-place device edits and model edits invalidate calc / telemetry',()=>{
 const {board,siteId}=big(),a=calc(board,siteId)!,kw0=a.racks[0].kW;assert.equal(calc(board,siteId),a,'same board → cached object');
 for(const d of board.devices.filter(x=>x.rack===board.racks[0].id))d.power=false;/* in-place edit, as engines do */
 const b=calc(board,siteId)!;assert.notEqual(b,a);assert.ok(b.racks[0].kW<kw0);
 const t0=dcimTelemetry(board,siteId,{t:50000}).racks[0].kW;assert.equal(t0,0,'device static cache saw the in-place power-off');
 const b2=withDc(board,siteId,m=>{m.halls[0].rows[0].racks[1].kWDesign=99;});assert.notEqual(calc(b2,siteId),b);
 const m=readDc(dcSite(board,siteId))!;m.halls[0].rows[0].racks[2].kWDesign=77;assert.equal(calc(board,siteId)!.racks.find(r=>r.slotId===m.halls[0].rows[0].racks[2].id)!.designKW,77,'in-place model edit seen');
});
test('allSlots (linear, cached) matches slotRect for every position',()=>{
 const {board,siteId}=big(),m=readDc(dcSite(board,siteId))!;for(const p of allSlots(m))assert.deepEqual(p.rect,slotRect(p.row,p.slot));
 assert.equal(allSlots(m),allSlots(m));
});
test('fibre raceway runs over the cabinet rears (cable entry) for both row facings',()=>{
 const {board,siteId}=big(),h=readDc(dcSite(board,siteId))!.halls[0];
 for(const row of h.rows){const rr=rowRect(row),y=fibreY(row),t=h.trays.find(x=>x.id===`tray-fibre-${row.id}`)!;assert.ok(Math.abs(t.path[0][1]-y)<.01);assert.ok(y>rr.y&&y<rr.y+rr.d,'over the cabinets');
  const rear=row.facing==='south'?rr.y:rr.y+rr.d;assert.ok(Math.abs(y-rear)<rr.d/2,`${row.name} raceway on the rear half`);}
});
test('cabinet snap spring: critically damped (no overshoot), settles, frame-rate independent',()=>{
 for(const dt of [1/30,1/60,1/144]){let s={x:0,v:0},max=0;for(let t=0;t<.6;t+=dt){s=springStep(s,100,dt);max=Math.max(max,s.x);}assert.ok(max<=100+1e-6,`overshoot ${max}`);assert.ok(Math.abs(s.x-100)<.5,`settled ${s.x}`);}
 const a=springStep({x:0,v:0},100,.1),b=[...Array(10)].reduce(s=>springStep(s,100,.01),{x:0,v:0});assert.ok(Math.abs(a.x-b.x)<.5);
 assert.ok(SNAP.damping>=2*Math.sqrt(SNAP.stiffness*SNAP.mass)-1e-9);
});
test('400-position generator builds all 400 board racks (board limit MAX_RACKS = 400)',async()=>{
 const {MAX_RACKS}=await import('../src/board.ts');const {board,siteId}=addDcSite(blank(),'DC',{halls:2,rowsPerHall:10,racksPerRow:20});
 assert.equal(MAX_RACKS,400);assert.equal(board.racks.length,400);assert.ok(allSlots(readDc(dcSite(board,siteId))!).every(p=>p.slot.rackId));
 const t=performance.now();dcimTelemetry(board,siteId,{t:50000});assert.ok(performance.now()-t<budget(200));
});
test('overhead pathways follow the rows: spine starts at the first row raceway, row raceways tee into it',async()=>{
 const {layoutTrays}=await import('../src/dc/model.ts');const {board,siteId}=addDcSite(blank(),'DC',{rowsPerHall:4,racksPerRow:8});const h=readDc(dcSite(board,siteId))!.halls[0];
 const sp=h.trays.find(t=>t.id.includes('spine'))!,ys=h.rows.map(r=>fibreY(r));
 assert.ok(Math.abs(sp.path[0][1]-Math.min(...ys))<.01&&Math.abs(sp.path[1][1]-Math.max(...ys))<.01,'spine spans only the rows');assert.equal(sp.path[0][0],sp.path[1][0],'spine is a straight end-of-row run');
 for(const r of h.rows){const t=h.trays.find(x=>x.id===`tray-fibre-${r.id}`)!;assert.equal(t.path[0][0],sp.path[0][0],'row raceway tees into the spine');assert.equal(t.path[0][1],t.path[1][1]);}
 const before=JSON.stringify(h.trays);layoutTrays(h);assert.equal(JSON.stringify(h.trays),before,'idempotent');
});
