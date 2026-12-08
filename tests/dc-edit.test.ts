import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank,make} from '../src/board.ts';
import {addDcSite,allSlots,dcSite,readDc,rowRect} from '../src/dc/model.ts';
import {canMoveRows,moveRows,removeSlots,rowsOfSlots,snapTiles,TILE_M} from '../src/dc/edit.ts';
const site=()=>addDcSite(blank(),'DC',{rowsPerHall:4,racksPerRow:6,kWPerRack:8,maxBoardRacks:24});
const M=(b:ReturnType<typeof blank>,id:string)=>readDc(dcSite(b,id))!;
test('group move: whole rows move by snapped tiles with their trays and busway',()=>{
 const {board,siteId}=site(),m=M(board,siteId),all=allSlots(m).map(p=>p.slot.id),r0=m.halls[0].rows.map(r=>({x:r.x,y:r.y})),t0=m.halls[0].trays.find(t=>t.id.includes(m.halls[0].rows[0].id))!.path[1][0];
 assert.equal(snapTiles(.7),TILE_M);const r=moveRows(board,siteId,all,.7,0);assert.ok(r.ok,r.msg);assert.match(r.msg,/1 tile/);
 const m2=M(r.board,siteId);m2.halls[0].rows.forEach((row,i)=>{assert.ok(Math.abs(row.x-(r0[i].x+.6))<1e-6);assert.equal(row.y,r0[i].y);});
 assert.ok(Math.abs(m2.halls[0].trays.find(t=>t.id.includes(m2.halls[0].rows[0].id))!.path[1][0]-(t0+.6))<1e-6,'row tray follows');
});
test('group move refuses collisions and leaving the hall, with a reason',()=>{
 const {board,siteId}=site(),m=M(board,siteId),rowA=m.halls[0].rows[0],ids=rowA.racks.map(s=>s.id);
 const into=canMoveRows(m,ids,0,rowRect(m.halls[0].rows[1]).y-rowA.y);assert.equal(into.ok,false);assert.match(into.why!,/row|aisle/);
 const out=moveRows(board,siteId,ids,-50,0);assert.equal(out.ok,false);assert.match(out.msg,/leave/);assert.equal(out.board,board);
 assert.equal(canMoveRows(m,ids,0,0).ok,false);
});
test('a partial row selection moves its whole row',()=>{
 const {board,siteId}=site(),m=M(board,siteId),rows=rowsOfSlots(m,[m.halls[0].rows[2].racks[1].id]);assert.equal(rows[0].rows.length,1);assert.equal(rows[0].rows[0].id,m.halls[0].rows[2].id);
});
test('delete positions: built racks leave the board, their devices go to the staging bench, empty rows go',()=>{
 let {board,siteId}=site();const m=M(board,siteId),row=m.halls[0].rows[0],first=row.racks[0];
 board={...board,devices:[...board.devices,{...make('switch',0),id:'sw',name:'sw',rack:first.rackId!,unit:10}]};
 const r1=removeSlots(board,siteId,[first.id]);assert.equal(r1.n,1);assert.ok(!r1.board.racks.some(x=>x.id===first.rackId));
 const sw=r1.board.devices.find(d=>d.id==='sw')!;assert.equal(sw.rack,'');assert.match(r1.msg,/staging bench/);
 const m1=M(r1.board,siteId);assert.deepEqual(m1.halls[0].rows[0].racks.map(s=>s.position),[0,1,2,3,4]);
 const r2=removeSlots(r1.board,siteId,m1.halls[0].rows[0].racks.map(s=>s.id));assert.equal(M(r2.board,siteId).halls[0].rows.length,3);assert.match(r2.msg,/empty row/);
 assert.ok(!M(r2.board,siteId).halls[0].trays.some(t=>t.id.endsWith(`-${row.id}`)),'its trays went too');
});
