import {budget} from './timing.ts';
import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank,make,type Board} from '../src/board.ts';
import {addDcSite,allSlots,readDc,dcSite,withDc} from '../src/dc/model.ts';
import {batteryRuntimeMin,circuitKW,dcimTelemetry,dcimSeries,loadProfile,phaseImbalance,powerPath,psuEfficiency,relHumidity,pduOutlets} from '../src/dc/dcim.ts';
import {circuitFor,circuitForPdu,pduFor,powerPlan,CIRCUITS} from '../src/dc/powerPlan.ts';
import {RACK_PDUS} from '../src/dc/catalog.ts';
function site(perRack=6,kW=6){const {board,siteId}=addDcSite(blank(),'DC',{rowsPerHall:2,racksPerRow:6,kWPerRack:kW,redundancy:'2N'});
 for(let i=0;i<board.racks.length;i++)for(let k=0;k<perRack;k++)board.devices.push({...make('server',k),id:`s${i}-${k}`,name:`srv-${i}-${k}`,rack:board.racks[i].id,unit:1+k*2});return {board,siteId};}
test('phase balance and NEC 80 % circuit math',()=>{
 assert.equal(phaseImbalance([10,10,10]),0);assert.equal(phaseImbalance([12,9,9]),20);assert.equal(phaseImbalance([0,0,0]),0);
 assert.equal(circuitKW(208,30,1),4.99);assert.equal(circuitKW(208,30,3),8.65);assert.equal(circuitKW(415,32,3),18.4);
 assert.equal(circuitFor(4.9).label,'208 V 1Φ 30 A');assert.equal(circuitFor(5).label,'208 V 3Φ 30 A');assert.equal(circuitFor(17).label,'415 V 3Φ 30 A');assert.equal(circuitFor(18).label,'415 V 3Φ 32 A');
 for(const c of CIRCUITS)assert.ok(Math.abs(c.kW-c.volts*c.amps*(c.phases===3?Math.sqrt(3):1)*.8/1000)<.01);
 // alternating-phase outlets keep a filled rack balanced
 const {board,siteId}=site(),t=dcimTelemetry(board,siteId,{t:12*3600,load:.6});
 for(const r of t.racks)assert.ok(r.imbalancePct.A<=20,`${r.label} ${r.imbalancePct.A}`);
 assert.equal(circuitForPdu(pduFor(14)!).volts,pduFor(14)!.volts);assert.ok(circuitForPdu(pduFor(14)!).amps>=pduFor(14)!.amps);
 assert.deepEqual(pduOutlets(RACK_PDUS['apc-ap8941']).slice(0,4).map(o=>o.phase),['L1-L2','L2-L3','L3-L1','L1-L2']);
 assert.ok(psuEfficiency(.5)>psuEfficiency(.1)&&psuEfficiency(.5)>psuEfficiency(1));
 assert.ok(relHumidity(22,9.5)>40&&relHumidity(22,9.5)<50&&relHumidity(30,9.5)<relHumidity(22,9.5));
});
test('per-PSU, per-rack and facility telemetry are consistent',()=>{
 const {board,siteId}=site(),t=dcimTelemetry(board,siteId,{t:15*3600,load:.6}),r=t.racks[0],d=r.devices[0];
 assert.equal(d.psus.length,2);assert.deepEqual(d.psus.map(p=>p.feed),['A','B']);
 for(const p of d.psus){assert.ok(p.inW>p.outW&&p.eff>.85&&p.pf>.9);assert.ok(Math.abs(p.amps-p.inW/(p.volts*p.pf))<.05);}
 assert.ok(Math.abs(r.kW-(r.feedKW.A+r.feedKW.B))<.02);assert.ok(Math.abs(r.feedKW.A-r.phaseKW.A.reduce((a,b)=>a+b,0))<.02);
 assert.ok(r.sensors.top>=r.sensors.mid&&r.sensors.mid>=r.sensors.bottom);assert.ok(r.exhaustC>r.inletC);
 assert.ok(r.outlets.filter(o=>o.device===d.id).length===2);
 assert.ok(t.facility.pue>1.05&&t.facility.pue<2);assert.ok(Math.abs(t.facility.itKW-t.racks.reduce((a,x)=>a+x.kW,0))<.1);
 assert.ok(loadProfile(15*3600)>loadProfile(4*3600));
 const s=dcimSeries(board,siteId,{from:0,to:86400,step:3600});assert.equal(s.length,25);assert.ok(Math.max(...s.map(x=>x.itKW))>Math.min(...s.map(x=>x.itKW))*1.2,'diurnal swing');
 const path=powerPath(board,siteId,d.id,t);assert.equal(path.length,2);assert.deepEqual(path[0].hops.map(h=>h.kind).slice(0,5),['utility','transformer','switchgear','ups','pdu']);assert.equal(path[0].hops.at(-1)!.kind,'psu');
});
test('UPS runtime falls monotonically with load',()=>{
 let prev=Infinity;for(const kw of [50,100,200,400,500,700]){const r=batteryRuntimeMin(10,500,kw);assert.ok(r<prev);prev=r;}
 assert.equal(batteryRuntimeMin(10,500,500),10);
 const {board,siteId}=site(),lo=dcimTelemetry(board,siteId,{t:0,load:.2}),hi=dcimTelemetry(board,siteId,{t:0,load:.9});
 assert.ok(hi.facility.ups.loadPct>lo.facility.ups.loadPct&&hi.facility.ups.runtimeMin<lo.facility.ups.runtimeMin);
 const out=dcimTelemetry(board,siteId,{t:5,load:.5,faults:[{kind:'utility-loss',at:0}]});assert.ok(out.facility.ups.onBattery&&out.alarms.some(a=>/on battery/.test(a.message)));
 const gen=dcimTelemetry(board,siteId,{t:120,load:.5,faults:[{kind:'utility-loss',at:0}]});assert.ok(gen.facility.generator.running&&gen.facility.generator.loadKW>0);
});
test('CRAH failure raises inlet temperature over time and raises ASHRAE alarms',()=>{
 const {board,siteId}=site(),base=dcimTelemetry(board,siteId,{t:0,load:.7}),crahs=base.crah.map(c=>c.id);
 const maxIn=(x:typeof base)=>Math.max(...x.racks.map(r=>r.inletC));
 const fault=crahs.map(id=>({kind:'crah-fail' as const,id,at:0}));
 const at=(s:number)=>dcimTelemetry(board,siteId,{t:s,load:.7,faults:fault});
 const t1=at(60),t5=at(300),t15=at(900);
 assert.ok(maxIn(t1)>maxIn(base));assert.ok(maxIn(t5)>maxIn(t1));assert.ok(maxIn(t15)>=maxIn(t5));
 assert.ok(maxIn(t15)-maxIn(base)>3,`rise ${maxIn(t15)-maxIn(base)}`);
 assert.ok(t15.alarms.some(a=>/Cooling deficit/.test(a.message)));assert.ok(t15.alarms.some(a=>/ASHRAE/.test(a.message)));
 // one CRAH failing in an N+1 hall stays near baseline
 const n1=dcimTelemetry(board,siteId,{t:600,load:.7,faults:[{kind:'crah-fail',id:crahs[0],at:0}]});assert.ok(maxIn(n1)-maxIn(base)<3);
 // blanking removed / fan fail / PSU fail effects
 const rk=board.racks[0].id,bl=dcimTelemetry(board,siteId,{t:0,load:.7,faults:[{kind:'blanking-removed',rackId:rk}]});assert.ok(bl.racks[0].inletC>base.racks[0].inletC);
 const ff=dcimTelemetry(board,siteId,{t:0,load:.7,faults:[{kind:'fan-fail',device:'s0-0'}]}),dv=ff.racks[0].devices[0];assert.ok(dv.asicC>base.racks[0].devices[0].asicC&&dv.fans.some(f=>!f.ok)&&dv.fans.filter(f=>f.ok).every(f=>f.pct===100||f.pct>=70));
 const pf=dcimTelemetry(board,siteId,{t:0,load:.7,faults:[{kind:'psu-fail',device:'s0-0',slot:1}]}),pd=pf.racks[0].devices[0];assert.ok(pd.online&&!pd.psus[0].ok&&pd.psus[1].outW>base.racks[0].devices[0].psus[1].outW*1.8);
});
test('feed A loss moves load to B; B trips above 100 %',()=>{
 const {board,siteId}=site(),base=dcimTelemetry(board,siteId,{t:0,load:.6}),lost=dcimTelemetry(board,siteId,{t:0,load:.6,faults:[{kind:'feed-loss',side:'A'}]});
 const sum=(x:typeof base,side:'A'|'B')=>x.feeds.filter(f=>f.side===side).reduce((a,f)=>a+f.kW,0);
 assert.equal(sum(lost,'A'),0);assert.ok(Math.abs(sum(lost,'B')-(sum(base,'A')+sum(base,'B')))<sum(base,'B')*.1,'B carries everything');
 assert.ok(lost.racks.every(r=>r.feedKW.A===0&&r.devices.every(d=>d.online)));assert.ok(lost.alarms.some(a=>/moved to feed B/.test(a.message)));
 // overload: shrink B's floor PDU so failover exceeds 100 % → breaker trips and devices go dark
 const tight:Board=withDc(board,siteId,m=>{for(const h of m.halls)for(const p of h.pdus)if(p.side==='B')p.model='rpp-225';});
 const trip=dcimTelemetry(tight,siteId,{t:0,load:.6,faults:[{kind:'feed-loss',side:'A'}]});
 assert.ok(trip.feeds.some(f=>f.side==='B'&&f.tripped&&(f.tripPct??0)>100));assert.ok(trip.alarms.some(a=>a.severity==='critical'&&/Breaker tripped/.test(a.message)));
 assert.ok(trip.racks.some(r=>r.devices.some(d=>!d.online)));
 // 80 % warning on failover before trip
 const plan=powerPlan(board,siteId)!;assert.ok(plan.limits.length>4&&plan.binding);assert.ok(plan.racks.every(r=>r.circuit.kW*(r.pdusPerRack/2)>=r.perFeedKW-1e-6));assert.ok(plan.racks.every(r=>r.pdu.includes('208 V')===r.circuit.label.startsWith('208')||r.pdu.includes('415 V')===r.circuit.label.startsWith('415')));
 assert.ok(plan.racks.every(r=>r.whipA>3&&(r.whipB??4)>3));assert.equal(readDc(dcSite(board,siteId))!.halls[0].rows.length,2);void allSlots;
});
test('telemetry stays fast on 40 racks',()=>{
 const {board,siteId}=addDcSite(blank(),'DC',{rowsPerHall:4,racksPerRow:10,kWPerRack:8});
 for(let i=0;i<40;i++)for(let k=0;k<12;k++)board.devices.push({...make('server',k),id:`d${i}-${k}`,name:`d${i}-${k}`,rack:board.racks[i].id,unit:1+k*2});
 dcimTelemetry(board,siteId,{t:0});const t0=performance.now();for(let i=0;i<10;i++)dcimTelemetry(board,siteId,{t:i*60});const ms=(performance.now()-t0)/10;
 assert.ok(ms<budget(16),`${ms.toFixed(1)} ms per sample`);
});
