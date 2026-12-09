import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank,make,parseBoard,serializeBoard} from '../src/board.ts';
import {addDcSite,adoptBoardRacks,allSlots,calc,dcSite,readDc,withDc} from '../src/dc/model.ts';
import {addAiRow,flowLpm,liquidIssues,liquidPlan} from '../src/dc/liquid.ts';
import {dcimTelemetry} from '../src/dc/dcim.ts';
import {applyTier,facilityIssues,facilitySummary,setFacility} from '../src/dc/facility.ts';
import {cableSchedule,compareLayouts,oobPlan,polarityMap,polarityWorks,spaces,spinePlacement,tia606,panelPositions} from '../src/dc/structured.ts';
import {allIssues} from '../src/dc/review.ts';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
function ai(){let {board,siteId}=addDcSite(blank(),'AI',{rowsPerHall:2,racksPerRow:6,kWPerRack:10,maxBoardRacks:12});board=addAiRow(board,siteId,'hall-1',{count:4});return {board,siteId};}
test('AI rows: NVL72-class liquid racks with N+1 in-row CDUs, flow and heat split',()=>{
 const {board,siteId}=ai(),m=readDc(dcSite(board,siteId))!,h=m.halls[0],airows=h.rows.filter(r=>r.role==='ai');
 assert.equal(airows.length,2);assert.ok(airows.every(r=>r.racks.every(s=>s.cooling==='dlc'&&s.kWDesign===135&&s.liquid?.cdu)));
 assert.ok((h.cdus??[]).length>=4);
 const lp=liquidPlan(board,siteId)!;assert.equal(lp.racks.length,8);const r=lp.racks[0];
 assert.ok(Math.abs(r.liquidKW/r.kW-.85)<.01);assert.ok(r.flowLpm>150&&r.flowLpm<220,`${r.flowLpm}`);assert.equal(flowLpm(100,10),150.1);
 assert.ok(lp.cdus.every(c=>c.loadPct<=100));assert.ok(lp.spareCdus>=2,'one spare CDU per row');
 const li=liquidIssues(board,siteId).map(i=>i.title).join('\n');assert.match(li,/residual air heat/);assert.match(li,/no leak detection/);
 // RDHx option removes the residual-air warning; leak detection clears its warning
 const fixed=setFacility(withDc(board,siteId,mm=>{for(const s of allSlots(mm))if(s.slot.cooling==='dlc')s.slot.liquid={...s.slot.liquid,rdhx:true};}),siteId,f=>{f.leakDetection=true;});
 assert.ok(!liquidIssues(fixed,siteId).some(i=>/residual air|leak/.test(i.title)));
 // floor PDUs sized so failover stays ≤ 80 %
 const c=calc(board,siteId)!;assert.ok(c.feeds.every(f=>f.failoverPct<=80),JSON.stringify(c.feeds.map(f=>f.failoverPct)));
 assert.deepEqual(readDc(dcSite(parseBoard(serializeBoard(board)),siteId)),m);
});
test('liquid DCIM: pump N+1, CDU loss → throttle → shutdown, leak isolation, high facility water',()=>{
 const {board,siteId}=ai(),T=36000,m=readDc(dcSite(board,siteId))!,cdu=m.halls[0].cdus![0].id;
 const base=dcimTelemetry(board,siteId,{t:T,load:.8}),r0=base.racks.find(r=>r.liquid?.cdu===cdu)!;
 assert.ok(r0.liquid!.returnC>r0.liquid!.supplyC&&r0.liquid!.returnC<r0.liquid!.supplyC+15&&!r0.liquid!.throttled);
 const one=dcimTelemetry(board,siteId,{t:T+60,load:.8,faults:[{kind:'cdu-pump-fail',id:cdu,pumps:1,at:T}]}),r1=one.racks.find(r=>r.slotId===r0.slotId)!;
 assert.equal(r1.liquid!.flowLpm,r0.liquid!.flowLpm);assert.ok(one.alarms.some(a=>a.severity==='warn'&&/pump failed/.test(a.message)));
 // every CDU down: no spare left → racks throttle then shut down
 const allDown=m.halls[0].cdus!.map(c=>({kind:'cdu-pump-fail' as const,id:c.id,pumps:2 as const,at:T}));
 const at=(s:number)=>dcimTelemetry(board,siteId,{t:T+s,load:.8,faults:allDown}).racks.find(r=>r.slotId===r0.slotId)!;
 const a10=at(10),a60=at(60),a300=at(300);
 assert.equal(a10.liquid!.flowLpm,0);assert.ok(a60.liquid!.returnC>a10.liquid!.returnC);assert.ok(a60.liquid!.throttled||a60.liquid!.shutdown);assert.ok(a300.liquid!.shutdown&&a300.kW<r0.kW*.2);
 assert.ok(dcimTelemetry(board,siteId,{t:T+300,load:.8,faults:allDown}).alarms.some(a=>a.severity==='critical'&&/down \(no pumps\)/.test(a.message)));
 const lk=dcimTelemetry(board,siteId,{t:T+120,load:.8,faults:[{kind:'leak',rackId:r0.rackId,at:T}]}),rl=lk.racks.find(r=>r.slotId===r0.slotId)!;
 assert.ok(rl.liquid!.leak&&rl.liquid!.flowLpm===0);assert.ok(lk.alarms.some(a=>/Leak detected/.test(a.message)));
 const other=lk.racks.find(r=>r.liquid&&r.slotId!==r0.slotId)!;assert.ok(other.liquid!.flowLpm>0,'leak isolates only its rack');
 const hot=dcimTelemetry(board,siteId,{t:T,load:.8,faults:[{kind:'fws-high',deltaC:8}]}).racks.find(r=>r.slotId===r0.slotId)!;assert.equal(hot.liquid!.supplyC,r0.liquid!.supplyC+8);
});
test('Tier selector drives redundancy and validation',()=>{
 const s0=addDcSite(blank(),'T',{rowsPerHall:2,racksPerRow:6,kWPerRack:6,redundancy:'N'}),siteId=s0.siteId,board=setFacility(s0.board,siteId,f=>{f.tier='III';});
 assert.ok(facilityIssues(board,siteId).some(i=>/Tier III needs N\+1 power|two distribution paths/.test(i.title)));
 const t4=applyTier(board,siteId,'IV'),m=readDc(dcSite(t4,siteId))!;
 assert.equal(m.electrical.topology,'2N');assert.equal(m.facility?.tier,'IV');assert.ok(m.facility!.entrances.length>=2);
 assert.ok(!facilityIssues(t4,siteId).some(i=>i.severity==='error'&&/power|paths|entrances|cooling/.test(i.title)),facilityIssues(t4,siteId).map(i=>i.title).join('; '));
 const t1=applyTier(board,siteId,'I');assert.equal(readDc(dcSite(t1,siteId))!.electrical.topology,'N');
 const bad=setFacility(t4,siteId,f=>{f.grounding.rackBonding=false;f.seismic={zone:'4',bracing:false};f.entrances=[f.entrances[0]];f.fire.vesda=false;});
 const bt=facilityIssues(bad,siteId).map(i=>i.title).join('\n');for(const re of [/not bonded/,/Seismic zone 4/,/2 diverse fibre entrances/,/VESDA/])assert.match(bt,re);
 const sum=facilitySummary(t4,siteId)!;assert.ok(sum.entrances.every(e=>e.toMmrM>0)&&sum.entranceSeparationM>=20);
 // NVL72 on a raised floor exceeds the 1220 kg/m² rating
 const rf=addDcSite(blank(),'RF',{rowsPerHall:2,racksPerRow:4,coolingType:'crah-raised-floor',maxBoardRacks:8}),rb=addAiRow(rf.board,rf.siteId,'hall-1',{count:2});
 assert.ok(facilityIssues(rb,rf.siteId).some(i=>/exceed the floor rating/.test(i.title)));
});
test('structured cabling: spaces, polarity, labels, schedule, TOR/EOR/MOR, OOB, spine placement',()=>{
 const pb=planNetwork(defaultRequest('data-center')).board,r=addDcSite(pb,'Pod',{rowsPerHall:1,racksPerRow:1,maxBoardRacks:0}),b=adoptBoardRacks(r.board,r.siteId),id=r.siteId;
 const sp=spaces(b,id);assert.ok(sp.some(x=>x.kind==='MDA')&&sp.some(x=>x.kind==='ER')&&sp.filter(x=>x.kind==='EDA').length>=4);
 assert.deepEqual(polarityMap('A').map.slice(0,3),[1,2,3]);assert.deepEqual(polarityMap('B').map.slice(0,3),[12,11,10]);assert.deepEqual(polarityMap('C').map.slice(0,4),[2,1,4,3]);
 assert.ok(polarityWorks('A',1)&&polarityWorks('B',2)&&polarityWorks('C',2)&&!polarityWorks('B',1)&&!polarityWorks('A',2));
 assert.equal(tia606('DH1','A03',42,'Fo5'),'DH1.A03.U42.P05');
 const sc=cableSchedule(b,id);assert.ok(sc.rows.some(x=>x.kind==='trunk')&&sc.rows.some(x=>x.kind==='patch')&&sc.rows.some(x=>x.kind==='oob'));
 for(const x of sc.rows){assert.ok(x.lengthM>0,x.id);assert.match(x.labelA,/^(DH\d+\.|MDA\.)/);}
 assert.equal(sc.csv.split('\n')[0],'id,kind,labelA,labelB,from,to,type,connector,fibres,polarity,lengthM,slackM,route,notes');assert.equal(sc.csv.split('\n').length,sc.rows.length+1);
 const trunks=sc.rows.filter(x=>x.kind==='trunk');assert.ok(trunks.every(t=>t.slackM>=6&&/Method B/.test(t.polarity)));
 const cc=cableSchedule(withDc(b,id,m=>{m.structuredCabling.crossConnect=true;}),id);assert.ok(cc.rows.some(x=>x.kind==='jumper'));
 const big=addDcSite(blank(),'L',{rowsPerHall:2,racksPerRow:12}),lay=compareLayouts(big.board,big.siteId);
 const [tor,eor,mor]=lay;assert.ok(eor.longestServerM>tor.longestServerM&&mor.longestServerM<eor.longestServerM&&tor.switches>eor.switches);
 assert.ok(oobPlan(b,id)!.rows.every(x=>x.oobSwitches>=1&&x.consoleServers>=1));
 const rank=spinePlacement(big.board,big.siteId);assert.ok(rank[0].maxM<=rank.at(-1)!.maxM);
 {const pp=panelPositions(b,readDc(dcSite(b,id))!);assert.ok(pp.every(p=>!p.conflict&&p.fibreU.length>0));
  for(const p of pp){const used=new Set(b.devices.filter(d=>d.rack===p.rackId&&d.kind!=='patch').flatMap(d=>Array.from({length:Math.max(1,d.kind==='server'?2:1)},(_,i)=>d.unit+i)));assert.ok(p.fibreU.every(u=>!used.has(u))||b.devices.some(d=>d.rack===p.rackId&&d.kind==='patch'),p.label);}}
 // review aggregates every rule set and groups duplicates
 const all=allIssues(b,id);assert.equal(new Set(all.map(i=>i.id)).size,all.length);
});
void make;
test('800G twin-port 850 nm optics: 2xSR4 = 60/100/100 m, 2xVR4 = 30/50/50 m; each maps to its own engine optic',async()=>{
 const {OPTICS,opticReach,opticForSim}=await import('../src/dc/catalog.ts');const {OPTIC_TYPES}=await import('../src/opticsCatalog.ts');
 const sr=OPTICS['osfp-800g-2xsr4'],vr=OPTICS['osfp-800g-2xvr4'];
 assert.deepEqual(['OM3','OM4','OM5'].map(f=>opticReach(sr,f as never)),[60,100,100]);assert.deepEqual(['OM3','OM4','OM5'].map(f=>opticReach(vr,f as never)),[30,50,50]);
 for(const [k,o] of [['800G-2xSR4',sr],['800G-2xVR4',vr]] as const){const t=OPTIC_TYPES[k].reach as Record<string,number>;for(const f of ['OM3','OM4','OM5'])assert.equal(opticReach(o,f as never),t[f],`${k} ${f} matches the optics catalogue`);}
 assert.equal(opticForSim('2xSR4-800')?.key,'osfp-800g-2xsr4','engine 2xSR4-800 (60/100/100) → SR4 row');assert.equal(opticForSim('2xVR4-800')?.key,'osfp-800g-2xvr4','engine 2xVR4-800 (30/50/50) → VR4 row');
});
