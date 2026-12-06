import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank} from '../src/board.ts';
import {addDcSite,allSlots,cabinetDrop,crahRect,dcSite,hallBodies,overlaps,placeCabinet,placeUnit,readDc,rowRect,serviceZone,COLD_AISLE_M} from '../src/dc/model.ts';
import {dcimTelemetry} from '../src/dc/dcim.ts';
import {airflowStreams} from '../src/dc/airflow.ts';
import {buildSteps} from '../src/dc/buildseq.ts';
import {COACH} from '../src/dc/coach.ts';
const site=()=>addDcSite(blank(),'DC',{rowsPerHall:4,racksPerRow:4,kWPerRack:8,maxBoardRacks:16});
test('drag-drop cabinet placement: row-end snap, depth rule, aisle and egress refusals, paired new rows',()=>{
 const {board,siteId}=site(),m=readDc(dcSite(board,siteId))!,h=m.halls[0],A=h.rows[0],ra=rowRect(A);
 const e=cabinetDrop(m,h.id,'apc-ar3100',[ra.x+ra.w+.3,ra.y+.5]);assert.ok(e.ok&&e.mode==='extend-end'&&e.rect!.x===ra.x+ra.w,JSON.stringify(e));
 assert.match(e.hints[0],/baying kit/);
 assert.match(cabinetDrop(m,h.id,'apc-ar3300',[ra.x+ra.w+.3,ra.y+.5]).reason,/1070 mm deep; a 1200 mm cabinet/);
 assert.match(cabinetDrop(m,h.id,'apc-ar3100',[ra.x+1,ra.y+ra.d+COLD_AISLE_M/2]).reason,/overlaps|aisle/);
 assert.match(cabinetDrop(m,h.id,'apc-ar3100',[h.x+.4,h.y+.4]).reason,/egress/);
 const r=placeCabinet(board,siteId,h.id,'apc-ar3100',[ra.x+ra.w+.3,ra.y+.5]);assert.ok(r.ok,r.msg);
 const m2=readDc(dcSite(r.ok?r.board:board,siteId))!,A2=m2.halls[0].rows[0];assert.equal(A2.racks.length,A.racks.length+1);assert.equal(A2.racks.at(-1)!.label,'A05');
 assert.ok(r.ok&&r.board.racks.some(x=>x.name.endsWith('A05')));
 // all cabinets still collision-free
 const sl=allSlots(m2);for(let i=0;i<sl.length;i++)for(let j=i+1;j<sl.length;j++)assert.ok(!overlaps(sl[i].rect,sl[j].rect));
 // a big hall with free floor: new row pairs across a cold aisle with the last row
 const big=addDcSite(blank(),'B',{rowsPerHall:2,racksPerRow:6,kWPerRack:8,maxBoardRacks:12}),mb=readDc(dcSite(big.board,big.siteId))!,hb=mb.halls[0];for(const u of hb.crah)if(u.y>hb.y+hb.d/2)u.y+=8;hb.d+=8;
 const last=hb.rows[1],rl=rowRect(last),want=rl.y+rl.d+1.2+1.07/2+.1,drop=cabinetDrop(mb,hb.id,'apc-ar3100',[rl.x+.5,want]);
 assert.ok(drop.ok,drop.reason);assert.equal(drop.mode,'new-row');assert.equal(drop.facing,'south');assert.match(drop.hints[0],/hot aisle/);
});
test('CRAH / RPP service clearances: drawn zones, refusals give the reason',()=>{
 const {board,siteId}=site(),m=readDc(dcSite(board,siteId))!,h=m.halls[0];
 for(const u of h.crah){const z=serviceZone(h,'crah',crahRect(u));assert.ok(!hallBodies(h,{aisles:false,service:false}).some(o=>overlaps(o.rect,z)),'generated CRAHs keep their service zone');assert.ok(Math.abs(Math.max(z.w,z.d)-(Math.abs(z.w-crahRect(u).w)<.01?1.2:z.w))<5);}
 const ra=rowRect(h.rows[0]),r=placeUnit(board,siteId,h.id,'crah',[ra.x+1,ra.y+ra.d/2]);
 if(r.ok)assert.match(r.msg,/requested spot: it overlaps row A cabinets/);else assert.match(r.msg,/overlaps row A cabinets/);
 const tiny={...board,sites:board.sites!.map(s=>({...s,dc:{...s.dc!,halls:(s.dc as never as {halls:unknown[]}).halls.map((x:any)=>({...x,crah:[],pdus:[],w:3,d:2,rows:[]}))}}))};
 const no=placeUnit(tiny,siteId,h.id,'crah',[h.x+1.5,h.y+1]);assert.equal(no.ok,false);assert.match(no.msg,/service clearance|wall/);
});
test('airflow particles come from the model: supply streams, recirculation, no supply without cooling',()=>{
 const {board,siteId}=site(),m=readDc(dcSite(board,siteId))!,T=40000;
 const base=airflowStreams(m,dcimTelemetry(board,siteId,{t:T,load:.8}));assert.ok(base.length>=16);assert.ok(base.every(s=>s.len>0&&s.n>=1));
 const rk=board.racks[0].id,bl=airflowStreams(m,dcimTelemetry(board,siteId,{t:T,load:.8,faults:[{kind:'blanking-removed',rackId:rk}]}));assert.ok(bl.filter(s=>s.recirc).length>base.filter(s=>s.recirc).length);
 const off=airflowStreams(m,dcimTelemetry(board,siteId,{t:T+30,load:.8,faults:m.halls[0].crah.map(c=>({kind:'crah-fail' as const,id:c.id,at:T}))}));assert.equal(off.filter(s=>!s.recirc).length,0);
 // supply streams start cold and end at the return temperature
 const s=base.find(x=>!x.recirc)!;assert.ok(s.temps[0][1]<s.temps[s.temps.length-1][1]);
});
test('build sequence and coach content',()=>{
 const {board,siteId}=site(),h=readDc(dcSite(board,siteId))!.halls[0],st=buildSteps(h);
 assert.deepEqual(st.map(x=>x.id),['slab','floor','mep','cabinets','contain','whips','trays','trunks','devices']);assert.ok(st.every(x=>x.crew.length>40));
 for(const k of ['select','palette','crah','rpp','tray','hall','cage','containment','feeds','monitor','bringup','build'])assert.ok(COACH[k]?.body.length,k);
 assert.match(COACH.palette.body.join(' '),/800 mm/);
});
import {CABINETS,RACK_U_MAX} from '../src/dc/catalog.ts';
import {calc,deviceWeight,cablingAllowanceKg,pdusPerSide} from '../src/dc/model.ts';
import {SPECS} from '../src/specs/data.ts';
test('cabinet catalog: datasheet loads and dimensions; RACK_U_MAX clamps the 52U frame',()=>{
 const a=CABINETS['apc-ar3100'];assert.equal(a.staticKg,1701);assert.equal(a.dynamicKg,1021);assert.equal(a.weightKg,125);assert.equal(a.heightMm,1991);assert.ok(!a.approx&&a.source);
 const v=CABINETS['vertiv-vr3100'];assert.deepEqual([v.staticKg,v.dynamicKg,v.weightKg,v.perforationPct,v.heightMm],[1360,1022,127,77,2000]);
 assert.equal(CABINETS['cpi-f-series-45'].perforationPct,78);assert.equal(CABINETS['ocp-orv3'].dynamicKg,1600);
 for(const c of Object.values(CABINETS))assert.ok(c.dynamicKg<=c.staticKg&&c.heightMm>1000||c.family==='two-post'||c.family==='four-post-open',c.key);
 const {board,siteId}=addDcSite(blank(),'DC',{rowsPerHall:1,racksPerRow:2,rackModel:'cpi-f-series-52',maxBoardRacks:2});assert.ok(board.racks.every(r=>r.units===RACK_U_MAX));
});
test('floor loading uses specs weights + cabinet + cabling allowance',()=>{
 const key=Object.entries(SPECS as Record<string,{weightKg?:number}>).find(([,s])=>(s.weightKg??0)>5)![0];
 const {board:b0,siteId}=addDcSite(blank(),'DC',{rowsPerHall:1,racksPerRow:1,maxBoardRacks:1});const rk=b0.racks[0];
 const dev={id:'d1',name:'sw1',kind:'switch' as const,modelKey:key,rack:rk.id,unit:10,x:0,y:0,disabled:[],ports:[]} as never;
 const w=deviceWeight(dev);assert.equal(w.source,'datasheet');assert.equal(w.kg,(SPECS as any)[key].weightKgLoaded??(SPECS as any)[key].weightKg);
 const b={...b0,devices:[dev]},r=calc(b,siteId)!.racks[0],cab=CABINETS[readDc(dcSite(b,siteId))!.halls[0].rows[0].racks[0].cabinet];
 assert.equal(r.weightSource,'datasheet');assert.equal(r.weightKg,Math.round(cab.weightKg+w.kg+cablingAllowanceKg(b,rk.id,2*pdusPerSide(readDc(dcSite(b,siteId))!.halls[0].rows[0].racks[0]))));
 assert.equal(deviceWeight({...(dev as object),modelKey:'no-such-model'} as never).source,'estimate');
});
import {parseBoard} from '../src/board.ts';
import {adoptBoardRacks as adopt2,ensureDc} from '../src/dc/model.ts';
import {planNetwork as plan2} from '../src/planner/index.ts';
import {defaultRequest as req2} from '../src/planner/types.ts';
test('board racks carry cabinet depth + vendor rail span; parseBoard validates and round-trips them',()=>{
 const {board}=addDcSite(blank(),'DC',{rowsPerHall:1,racksPerRow:2,rackModel:'apc-ar3100',maxBoardRacks:2});
 assert.ok(board.racks.every(r=>r.depthMm===1070&&r.railSpanMm?.min===191&&r.railSpanMm?.max===915),JSON.stringify(board.racks[0]));
 const b2=addDcSite(blank(),'DC',{rowsPerHall:1,racksPerRow:1,rackModel:'apc-ar3300',maxBoardRacks:1}).board;assert.deepEqual([b2.racks[0].depthMm,b2.racks[0].railSpanMm],[1200,{min:191,max:1048}]);
 // adopted planner racks get their slot cabinet's depth
 const p=plan2(req2('data-center')).board;assert.ok(p.racks.every(r=>r.depthMm&&r.railSpanMm&&r.railSpanMm.max<=r.depthMm),JSON.stringify(p.racks.map(r=>[r.depthMm,r.railSpanMm])));
 const loose={...p,sites:[],racks:p.racks.map(({site:_s,zone:_z,depthMm:_d,railSpanMm:_r,...r})=>r)},ad=adopt2(ensureDc(loose,'dcx',{rowsPerHall:1,racksPerRow:1,maxBoardRacks:0}),'dcx');assert.ok(ad.racks.every(r=>r.depthMm!==undefined));
 // parseBoard
 const rt=parseBoard(JSON.stringify(board));assert.deepEqual(rt.racks.map(r=>[r.depthMm,r.railSpanMm]),board.racks.map(r=>[r.depthMm,r.railSpanMm]));
 const bad=(x:object)=>JSON.stringify({...board,racks:[{...board.racks[0],...x}]});
 assert.throws(()=>parseBoard(bad({depthMm:50})),/depthMm/);assert.throws(()=>parseBoard(bad({railSpanMm:{min:900,max:800}})),/railSpanMm/);assert.throws(()=>parseBoard(bad({depthMm:1000,railSpanMm:{min:200,max:1100}})),/railSpanMm/);
 assert.equal(parseBoard(bad({depthMm:undefined,railSpanMm:undefined})).racks[0].depthMm,undefined);
});
import {dcSummary} from '../src/dc/summary.ts';
test('undefined KPIs: no racks → uTotal 0; IT load 0 (Engineering shows — for PUE / Rack U)',()=>{
 const {board,siteId}=addDcSite(blank(),'DC',{rowsPerHall:2,racksPerRow:4,maxBoardRacks:0}),c=calc(board,siteId)!;
 assert.equal(board.racks.length,0);assert.equal(c.uTotal,0);assert.equal(c.itLoadKW,0);
 assert.match(dcSummary(board,siteId,{format:'markdown'}),/PUE/);
});
