import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank,make} from '../src/board.ts';
import {addDcSite,allSlots,calc,dcSite,readDc,withDc} from '../src/dc/model.ts';
import {addAiRow} from '../src/dc/liquid.ts';
import {dcimTelemetry,powerPath} from '../src/dc/dcim.ts';
import {applyTier,setFacility,tierStatus} from '../src/dc/facility.ts';
import {cableSchedule,oobPlan} from '../src/dc/structured.ts';
import {allIssues} from '../src/dc/review.ts';
import {dcSummary,dcSummaryData} from '../src/dc/summary.ts';
const RAW=/hall-\d+-|tray-fibre|-crah-|-cdu-\d/;
test('one source of truth for Tier vs redundancy',()=>{
 const s=addDcSite(blank(),'T',{rowsPerHall:2,racksPerRow:6,redundancy:'2N'}),m=readDc(dcSite(s.board,s.siteId))!;
 assert.equal(tierStatus(dcSite(s.board,s.siteId),m).tier,'IV','default Tier follows the topology');
 assert.match(dcSummary(s.board,s.siteId),/Tier IV design · 2N power/);
 const t3=setFacility(s.board,s.siteId,f=>{f.tier='III';}),st=tierStatus(dcSite(t3,s.siteId),readDc(dcSite(t3,s.siteId))!);
 assert.ok(st.meets&&st.exceeds);assert.match(st.text,/Tier III design · 2N power \(above the N\+1 Tier III minimum\)/);
 assert.ok(!dcSummary(t3,s.siteId).includes('Tier IV'),'no contradictory Tier label');
 const t4n=withDc(applyTier(s.board,s.siteId,'IV'),s.siteId,mm=>{mm.electrical.topology='N+1';});assert.match(tierStatus(dcSite(t4n,s.siteId),readDc(dcSite(t4n,s.siteId))!).text,/below the 2N Tier IV needs/);
 assert.ok(allIssues(t4n,s.siteId).some(i=>/Tier IV needs 2N power/.test(i.title)));
});
test('AI racks get rack power for 135 kW; any rack with PDU capacity < load is flagged',()=>{
 const s=addDcSite(blank(),'AI',{rowsPerHall:2,racksPerRow:6,kWPerRack:10,maxBoardRacks:12}),b=addAiRow(s.board,s.siteId,'hall-1',{count:4});
 const m=readDc(dcSite(b,s.siteId))!,ai=allSlots(m).filter(p=>p.row.role==='ai');assert.equal(ai.length,8,'4 per row × 2 rows');
 for(const p of ai){assert.equal(p.slot.pdus,4);assert.equal(p.slot.rackPdu,'servertech-pro3x-60');}
 const c=calc(b,s.siteId)!;assert.ok(c.racks.filter(r=>r.designKW===135).every(r=>r.rackPduKW>=135));
 assert.ok(!allIssues(b,s.siteId).some(i=>/rack PDU capacity/.test(i.title)));
 const bad=withDc(b,s.siteId,mm=>{allSlots(mm).find(p=>p.row.role==='ai')!.slot.pdus=1;});
 const iss=allIssues(bad,s.siteId).find(i=>/rack PDU capacity/.test(i.title));assert.ok(iss&&iss.severity==='error',JSON.stringify(iss));
});
test('CDU N+1 failover: the spare picks up the load, the failed CDU reports 0 kW',()=>{
 const s=addDcSite(blank(),'AI',{rowsPerHall:2,racksPerRow:6,kWPerRack:10,maxBoardRacks:12}),b=addAiRow(s.board,s.siteId,'hall-1',{count:4}),T=40000;
 const m=readDc(dcSite(b,s.siteId))!,h=m.halls[0],row=h.rows.find(r=>r.role==='ai')!,prim=h.cdus!.find(c=>c.row===row.name&&allSlots(m).some(p=>p.slot.liquid?.cdu===c.id))!,spare=h.cdus!.find(c=>c.row===row.name&&c!==prim)!;
 const f=[{kind:'cdu-pump-fail' as const,id:prim.id,pumps:2 as const,at:T}];
 const x=dcimTelemetry(b,s.siteId,{t:T+60,load:.8,faults:f}),pc=x.cdus.find(c=>c.id===prim.id)!,sc=x.cdus.find(c=>c.id===spare.id)!;
 assert.equal(pc.loadKW,0);assert.equal(pc.flowLpm,0);assert.ok(sc.loadKW>300&&sc.loadPct<=100&&sc.flowLpm>500,JSON.stringify(sc));
 const racks=x.racks.filter(r=>r.liquid?.failoverFrom===prim.id);assert.equal(racks.length,4);assert.ok(racks.every(r=>r.liquid!.flowLpm>0&&!r.liquid!.throttled&&!r.liquid!.shutdown));
 const al=x.alarms.find(a=>/failed over/.test(a.message))!;assert.equal(al.severity,'warn');assert.ok(!RAW.test(al.message),al.message);
 const during=dcimTelemetry(b,s.siteId,{t:T+5,load:.8,faults:f}).racks.find(r=>r.liquid?.failoverFrom===prim.id)!;assert.equal(during.liquid!.flowLpm,0,'valve transfer takes a few seconds');
});
test('freshly built hall: planned cable schedule with trunks, patches, OOB and power whips; power path on planned racks',()=>{
 const s=addDcSite(blank(),'Fresh',{rowsPerHall:4,racksPerRow:6,kWPerRack:8}),sc=cableSchedule(s.board,s.siteId),slots=allSlots(readDc(dcSite(s.board,s.siteId))!);
 const k=(x:string)=>sc.rows.filter(r=>r.kind===x);
 assert.equal(k('trunk').length,slots.length-1);assert.ok(k('trunk').every(r=>r.planned&&r.lengthM>5&&!RAW.test(r.route)));
 assert.equal(k('patch').length,2*(slots.length-1));assert.equal(k('power').length,slots.length*2);assert.ok(k('power').every(r=>/whip/.test(r.type)&&r.lengthM>3));
 assert.ok(k('oob').length>=slots.length);assert.ok(oobPlan(s.board,s.siteId)!.rows.every(r=>r.longestM>0));
 assert.ok(dcSummary(s.board,s.siteId).includes('| T001 |'));
 const tel=dcimTelemetry(s.board,s.siteId,{t:50000}),p=powerPath(s.board,s.siteId,slots[3].slot.id,tel);
 assert.equal(p.length,2);assert.ok(p.every(x=>x.hops.at(-1)!.label.startsWith('Design load')&&x.hops.some(h=>h.kind==='rpdu')));
 assert.ok(p.flatMap(x=>x.hops).every(h=>!RAW.test(h.label)),JSON.stringify(p[0].hops.map(h=>h.label)));
});
test('no internal ids in issue titles, alarms or the summary; UPS in kVA',()=>{
 const s=addDcSite(blank(),'AI',{rowsPerHall:2,racksPerRow:6,kWPerRack:10,maxBoardRacks:12});let b=addAiRow(s.board,s.siteId,'hall-1',{count:4});
 b=withDc(b,s.siteId,m=>{m.halls[0].trays[0].fillPct=70;for(const p of m.halls[0].pdus)p.model='rpp-225';});
 for(const i of allIssues(b,s.siteId))assert.ok(!RAW.test(i.title),i.title);
 const m=readDc(dcSite(b,s.siteId))!,tel=dcimTelemetry(b,s.siteId,{t:40000,faults:[{kind:'crah-fail',id:m.halls[0].crah[0].id},{kind:'feed-loss',side:'A'}]});
 for(const a of tel.alarms)assert.ok(!RAW.test(a.message)&&!RAW.test(a.source),a.message+' / '+a.source);
 const d=dcSummaryData(b,s.siteId)!;assert.match(d.kpis.find(x=>x[0]==='UPS')![1],/kVA$/);
});
test('real GB300 NVL72 models (hardware agent) drive DCIM draw and the liquid split',()=>{
 const {board:b0,siteId}=addDcSite(blank(),'GB',{rowsPerHall:2,racksPerRow:4,kWPerRack:10,maxBoardRacks:8,rackModel:'ocp-orv3'});
 const board=withDc(b0,siteId,m=>{const s=allSlots(m)[0].slot;s.kWDesign=135;s.rackPdu='servertech-pro3x-60';const h=m.halls[0];(h.cdus??=[]).push({id:'cdu-x',model:'coolit-chx750',kind:'in-row',kW:750,x:h.x+.3,y:h.y+h.d-1.5});s.liquid={cdu:'cdu-x'};});
 const rk=board.racks[0].id;
 for(let i=0;i<18;i++)board.devices.push({...make('server',i),id:`gb${i}`,name:`gb-${i}`,modelKey:'gb300-compute-tray' as never,rack:rk,unit:1+i});
 for(let i=0;i<9;i++)board.devices.push({...make('switch',i),id:`nv${i}`,name:`nv-${i}`,modelKey:'gb300-nvswitch-tray' as never,rack:rk,unit:20+i});
 const r=dcimTelemetry(board,siteId,{t:50000,load:.8}).racks.find(x=>x.rackId===rk)!;
 assert.ok(r.kW>120&&r.kW<160,`${r.kW}`);assert.ok(r.liquid&&Math.abs(r.liquid.liquidKW/r.kW-.85)<.02);assert.ok(r.devices.every(d=>d.online));
 assert.equal(calc(board,siteId)!.racks.find(x=>x.rackId===rk)!.cooling,'dlc');
});
