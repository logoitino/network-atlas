import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank} from '../src/board.ts';
import {addDcSite,addRow,adoptBoardRacks,allSlots,dcSite,ensureDc,issues,obstacles,overlaps,inside,placeUnit,readDc,rowRect,withDc,COLD_AISLE_M,HOT_AISLE_M} from '../src/dc/model.ts';
import {COOLING_UNITS} from '../src/dc/catalog.ts';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
const crahRect=(u:{model:string;x:number;y:number})=>({x:u.x,y:u.y,w:COOLING_UNITS[u.model].widthMm/1000,d:COLD_AISLE_M*0+COOLING_UNITS[u.model].depthMm/1000});
function sane(b:ReturnType<typeof blank>,siteId:string){
 const site=dcSite(b,siteId)!,m=readDc(site)!,slots=allSlots(m);
 for(let i=0;i<slots.length;i++)for(let j=i+1;j<slots.length;j++)assert.ok(!overlaps(slots[i].rect,slots[j].rect),`${slots[i].slot.label}/${slots[j].slot.label} overlap`);
 for(const h of m.halls){
  for(const r of h.rows){const rr=rowRect(r);assert.ok(inside(rr,{x:h.x,y:h.y,w:h.w,d:h.d}),`row ${r.name} outside ${h.name}`);
   for(const u of h.crah)assert.ok(!overlaps(crahRect(u),{x:rr.x,y:rr.y-HOT_AISLE_M,w:rr.w,d:rr.d+2*HOT_AISLE_M}),`CRAH ${u.id} in row ${r.name} or its aisles`);}
  for(const z of site.zones??[])if(z.kind!=='hall'&&z.kind!=='row')assert.ok(!overlaps({x:z.x,y:z.y,w:z.w,d:z.h},{x:h.x,y:h.y,w:h.w,d:h.d}),`zone ${z.name} overlaps ${h.name}`);
 }
 // every row pairs: fronts face a cold aisle shared with the facing row (or open floor)
 for(const h of m.halls)for(const r of h.rows){const rr=rowRect(r);const fy=r.facing==='south'?rr.y+rr.d:rr.y;
  for(const o of h.rows){if(o===r)continue;const or=rowRect(o),back=o.facing==='south'?or.y:or.y+or.d;assert.ok(Math.abs(back-fy)>=COLD_AISLE_M-.01||Math.abs(back-fy)<1e-6&&false||Math.abs(back-fy)>=COLD_AISLE_M-.01,`row ${r.name} front faces the back of ${o.name}`);}}
 return m;
}
test('adopting the Meta pod keeps built row letters and places a new contained pair without overlaps',()=>{
 const pod=planNetwork(defaultRequest('data-center')).board;
 const withDcSite=ensureDc({...pod,sites:[{id:'dc1',name:'Pod',kind:'datacenter',x:0,y:0,w:120,h:80}]},'dc1',{rowsPerHall:4,racksPerRow:10,kWPerRack:8});
 const before=readDc(dcSite(withDcSite,'dc1'))!.halls[0].rows.map(r=>[r.id,r.name,r.y]);
 const b=adoptBoardRacks(withDcSite,'dc1'),m=sane(b,'dc1'),h=m.halls[0];
 for(const [id,name,y] of before){const r=h.rows.find(x=>x.id===id)!;assert.equal(r.name,name);assert.equal(r.y,y);}
 assert.ok(pod.racks.every(r=>allSlots(m).some(p=>p.slot.rackId===r.id)));
 const adopted=h.rows.filter(r=>r.racks.some(s=>pod.racks.some(p=>p.id===s.rackId)));assert.ok(adopted.length>=2);
 assert.deepEqual(adopted.slice(0,2).map(r=>r.facing),['south','north'],'adopted rows start a new pair');
 assert.ok(Math.abs(rowRect(adopted[1]).y-(rowRect(adopted[0]).y+rowRect(adopted[0]).d+COLD_AISLE_M))<.02,'pair shares a 1.2 m cold aisle');
});
test('+ Row adds a hot/cold-aisle pair inside the hall and pushes the support zones south',()=>{
 const {board,siteId}=addDcSite(blank(),'DC',{rowsPerHall:2,racksPerRow:6,maxBoardRacks:12});
 const b=addRow(board,siteId,'hall-1',{count:6,kW:8}),m=sane(b,siteId),h=m.halls[0];
 assert.equal(h.rows.length,4);assert.deepEqual(h.rows.map(r=>r.facing),['south','north','south','north']);
 assert.equal(b.racks.length,24);assert.deepEqual([...new Set(b.racks.map(r=>r.row))],['A','B','C','D']);
 const one=addRow(b,siteId,'hall-1',{count:6,pair:false}),two=addRow(one,siteId,'hall-1',{count:6});
 assert.equal(readDc(dcSite(two,siteId))!.halls[0].rows.length,6,'an unpaired row gets only its partner');sane(two,siteId);
});
test('CRAH / RPP placement never lands in an aisle or on cabinets',()=>{
 const {board,siteId}=addDcSite(blank(),'DC',{rowsPerHall:4,racksPerRow:8});
 const h=readDc(dcSite(board,siteId))!.halls[0],a=h.rows[0],ar=rowRect(a),coldMid:[number,number]=[ar.x+ar.w/2,ar.y+ar.d+COLD_AISLE_M/2];
 for(const kind of ['crah','rpp'] as const){const r=placeUnit(board,siteId,h.id,kind,coldMid);
  if(r.ok){assert.match(r.msg,/moved/);const m2=readDc(dcSite(r.board,siteId))!.halls[0],obs=obstacles(h);
   const u=kind==='crah'?m2.crah.at(-1)!:m2.pdus.at(-1)!,rect=kind==='crah'?crahRect(u as never):{x:u.x,y:u.y,w:.8,d:1.2};assert.ok(!obs.some(o=>overlaps(o,rect)),`${kind} overlaps`);}
  else assert.match(r.msg,/No free/);}
 // a full hall refuses with a message
 const tiny=withDc(board,siteId,m=>{m.halls[0].w=2;m.halls[0].d=2;m.halls[0].rows=[];m.halls[0].crah=[];m.halls[0].pdus=[];});
 const no=placeUnit(tiny,siteId,'hall-1','crah',[h.x+1,h.y+1]);assert.equal(no.ok,false);
});
test('failover ≥ 80 % warns, ≥ 100 % is critical; per-rack issues are grouped',()=>{
 const {board,siteId}=addDcSite(blank(),'DC',{rowsPerHall:4,racksPerRow:10,kWPerRack:8,redundancy:'2N'});
 const warm=withDc(board,siteId,m=>{for(const s of allSlots(m))s.slot.kWDesign=8*0.9/0.63*0.98;});
 const f=issues(warm,siteId).filter(i=>i.group?.startsWith('feed-fail'));assert.ok(f.length&&f.every(i=>i.severity==='warn'&&/on failover/.test(i.title)),JSON.stringify(f.map(i=>i.title)));
 const crit=withDc(board,siteId,m=>{for(const s of allSlots(m))s.slot.kWDesign=8*0.9/0.63*1.3;});assert.ok(issues(crit,siteId).some(i=>i.severity==='error'&&/cannot carry the load/.test(i.title)));
 const hot=withDc(board,siteId,m=>{for(const s of allSlots(m)){s.slot.kWDesign=25;s.slot.rackPdu='servertech-pro3x-60';}});
 const iss=issues(hot,siteId),air=iss.filter(i=>/beyond air cooling/.test(i.title));
 assert.equal(air.length,1);assert.equal(air[0].targets?.length,40);assert.match(air[0].title,/^40 racks beyond air cooling/);
 assert.equal((air[0].detail.match(/Slab floor/g)??[]).length,1);
 assert.ok(iss.length<20,`${iss.length} issues`);
 assert.ok(issues(hot,siteId,undefined,{grouped:false}).length>=80);
});
