import assert from 'node:assert/strict';import {test} from 'node:test';
import {planNetwork,defaultRequest} from '../src/planner/index.ts';
import {blank,type Board} from '../src/board.ts';
import {addDcSite,allSlots,dcSite,readDc} from '../src/dc/model.ts';
import {elevationRoute,overheadRoute,rackLayout} from '../src/dc/placement.ts';
const overlap=(a:{x:number;z:number;widthM:number;depthM:number;yaw:number},b:typeof a)=>Math.abs(a.x-b.x)<(a.widthM+b.widthM)/2-1e-6&&Math.abs(a.z-b.z)<(a.depthM+b.depthM)/2-1e-6;
test('planner DC board: one layout — floor-plan positions, row/position order, combined names, no overlaps',()=>{
 const b=planNetwork(defaultRequest('data-center')).board,L=rackLayout(b),ps=L.order.map(id=>L.racks.get(id)!);
 assert.equal(ps.length,b.racks.length);
 assert.deepEqual(ps.map(p=>p.code),[...ps.map(p=>p.code)].sort(),'elevation order = row then position');
 for(let i=0;i<ps.length;i++)for(let j=i+1;j<ps.length;j++)assert.ok(!overlap(ps[i],ps[j]),`${ps[i].code} overlaps ${ps[j].code}`);
 for(const p of ps){assert.match(p.label,new RegExp(`^${p.code}`));const r=b.racks.find(x=>x.id===p.rackId)!;if(r.name&&r.name!==p.code)assert.ok(p.label.includes(r.name));}
 // faces: paired rows face each other across the cold aisle (opposite yaw)
 const rows=[...new Set(ps.map(p=>p.row))];if(rows.length>1)assert.notEqual(ps.find(p=>p.row===rows[0])!.yaw,ps.find(p=>p.row===rows[1])!.yaw);
});
test('layout matches the floor plan slots exactly (relative positions)',()=>{
 const {board,siteId}=addDcSite(blank(),'DC',{rowsPerHall:4,racksPerRow:6});const m=readDc(dcSite(board,siteId))!,L=rackLayout(board);
 const sl=allSlots(m).filter(p=>p.slot.rackId),[a,b]=[sl[0],sl[sl.length-1]],pa=L.racks.get(a.slot.rackId!)!,pb=L.racks.get(b.slot.rackId!)!;
 assert.ok(Math.abs((pb.x-pa.x)-((b.rect.x+b.rect.w/2)-(a.rect.x+a.rect.w/2)))<1e-6);assert.ok(Math.abs((pb.z-pa.z)-((b.rect.y+b.rect.d/2)-(a.rect.y+a.rect.d/2)))<1e-6);
});
test('board without a DC site gets the same row pairing (virtual hall), still no overlaps',()=>{
 const b:Board={...blank(),racks:['A','A','B','B','C'].map((row,i)=>({id:`r${i}`,name:`Rack ${i}`,units:42,row}))};
 const L=rackLayout(b),ps=[...L.racks.values()];for(let i=0;i<ps.length;i++)for(let j=i+1;j<ps.length;j++)assert.ok(!overlap(ps[i],ps[j]));
 assert.deepEqual(L.order,['r0','r1','r2','r3','r4']);
});
test('inter-rack cables route overhead: vertical drop from rack top, tray height, along the spine, never a straight chord',()=>{
 const b=planNetwork(defaultRequest('data-center')).board,L=rackLayout(b),[a,,,c]=L.order,r=overheadRoute(b,a,c)!;
 const pa=L.racks.get(a)!,pc=L.racks.get(c)!;assert.ok(r.points.length>=5);
 assert.deepEqual(r.points[0],[pa.x,pa.heightM,pa.z]);assert.deepEqual(r.points.at(-1),[pc.x,pc.heightM,pc.z]);
 for(const p of r.points.slice(1,-1))assert.ok(Math.abs(p[1]-L.trayY)<.05,'overhead at tray height');
 assert.equal(r.points[1][0],pa.x);assert.equal(r.points.at(-2)![0],pc.x);
 for(let i=1;i<r.points.length-2;i++){const [p,q]=[r.points[i],r.points[i+1]];assert.ok(p[0]===q[0]||Math.abs(p[2]-q[2])<1e-9,'orthogonal tray legs');}
 assert.ok(r.trays.some(t=>t.includes('spine')));assert.equal(overheadRoute(b,a,a),undefined);
 const e=elevationRoute({x:0,y:300,side:1},{x:200,y:280,side:-1},40,1);assert.ok(e.every(([,y])=>y>=37||y===300||y===280));assert.equal(e[2][1],e[3][1]);
});
