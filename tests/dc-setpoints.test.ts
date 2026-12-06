import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank,make} from '../src/board.ts';
import {addDcSite,dcSite,readDc} from '../src/dc/model.ts';
import {addAiRow} from '../src/dc/liquid.ts';
import {dcimTelemetry} from '../src/dc/dcim.ts';
import {setSetpoint,sp,validSetpoint,SETPOINTS} from '../src/dc/setpoints.ts';
import {facilityUnits,UNIT_GROUPS} from '../src/dc/units.ts';
const T=50000;
const site=()=>{let {board,siteId}=addDcSite(blank(),'DC',{rowsPerHall:2,racksPerRow:4,kWPerRack:8,redundancy:'2N'});for(let i=0;i<8;i++)for(let u=1;u<=12;u+=2)board.devices.push({...make('server',u),id:`s${i}-${u}`,name:`s${i}-${u}`,rack:board.racks[i].id,unit:u});return {board,siteId,m:readDc(dcSite(board,siteId))!};};
const heavy=()=>{let {board,siteId}=addDcSite(blank(),'DC',{rowsPerHall:2,racksPerRow:4,kWPerRack:20,redundancy:'2N',coolingType:'crah-slab'});for(let i=0;i<8;i++)for(let u=1;u<=30;u+=2)board.devices.push({...make('server',u),id:`s${i}-${u}`,name:`s${i}-${u}`,rack:board.racks[i].id,unit:u});return {board,siteId,m:readDc(dcSite(board,siteId))!};};
const avgIn=(t:ReturnType<typeof dcimTelemetry>)=>t.racks.reduce((a,r)=>a+r.inletC,0)/t.racks.length;
const allCrah=(b:ReturnType<typeof site>,key:string,v:unknown)=>b.m.halls[0].crah.reduce((bb,u)=>setSetpoint(bb,b.siteId,u.id,'crah',key,v),b.board);
test('setpoints validate against realistic ranges',()=>{
 assert.equal(validSetpoint('crah','supplyC',40),27);assert.equal(validSetpoint('crah','supplyC',10),16);assert.equal(validSetpoint('crah','fanPct',12),30);
 assert.equal(validSetpoint('ups','outputV','230'),undefined);assert.equal(validSetpoint('ups','eco','yes'),undefined);assert.equal(validSetpoint('ups','eco',true),true);
 for(const [k,ds] of Object.entries(SETPOINTS))for(const d of ds){assert.ok(d.effect.length>20,`${k}.${d.key}`);if(d.kind==='number')assert.ok(d.min!<=(d.def as number)&&(d.def as number)<=d.max!,`${k}.${d.key} default in range`);}
});
test('CRAH supply setpoint ↑ → inlets ↑ and (with chilled-water reset) chiller COP ↑ / PUE ↓',()=>{
 const s=site(),base=dcimTelemetry(s.board,s.siteId,{t:T}),b2=allCrah(s,'supplyC',26),hot=dcimTelemetry(b2,s.siteId,{t:T});
 assert.ok(avgIn(hot)>avgIn(base)+3,`${avgIn(base)} → ${avgIn(hot)}`);assert.ok(hot.facility.chiller!.cop>base.facility.chiller!.cop);assert.ok(hot.facility.pue<base.facility.pue);
 assert.equal(hot.facility.chiller!.leavingC,18);
 const noReset=setSetpoint(b2,s.siteId,'chiller','chiller','chwReset',false);assert.equal(dcimTelemetry(noReset,s.siteId,{t:T}).facility.chiller!.leavingC,7);
 // CRAH can't go below CHWS + 8 K
 const cold=setSetpoint(allCrah(s,'supplyC',16),s.siteId,'chiller','chiller','leavingC',12),tc=dcimTelemetry(cold,s.siteId,{t:T});assert.ok(tc.halls[0].supplyC>=20);assert.ok(tc.alarms.some(a=>a.id.startsWith('chws-')));
});
test('CRAH fan speed ↓ → airflow starves racks (inlet, ΔT ↑), fan power ↓ (cube law)',()=>{
 const s=heavy(),base=dcimTelemetry(s.board,s.siteId,{t:T,load:1}),slow=dcimTelemetry(allCrah(s,'fanPct',30),s.siteId,{t:T,load:1});
 assert.ok(avgIn(slow)>avgIn(base)+1);assert.ok(slow.crah.every(c=>c.cfm<base.crah[0].cfm*.35));assert.ok(slow.alarms.some(a=>a.id.startsWith('fan-')));
 assert.ok(slow.facility.coolingKW<base.facility.coolingKW+5);
});
test('CDU flow ↓ → coolant ΔT/return ↑; supply ↑ → GPU ↑; below dew point → condensation alarm',()=>{
 let {board,siteId}=addDcSite(blank(),'AI',{rowsPerHall:2,racksPerRow:4,kWPerRack:10});board=addAiRow(board,siteId,'hall-1',{count:4});
 const cdu=readDc(dcSite(board,siteId))!.halls[0].cdus![0].id,base=dcimTelemetry(board,siteId,{t:T,load:.9});
 const liq=(t:ReturnType<typeof dcimTelemetry>)=>t.racks.filter(r=>r.liquid?.cdu===cdu);
 const low=dcimTelemetry(setSetpoint(board,siteId,cdu,'cdu','flowPct',60),siteId,{t:T,load:.9});
 assert.ok(liq(low)[0].liquid!.returnC>liq(base)[0].liquid!.returnC+3,`${liq(base)[0].liquid!.returnC} → ${liq(low)[0].liquid!.returnC}`);assert.ok(liq(low)[0].liquid!.flowLpm<liq(base)[0].liquid!.flowLpm);
 const warm=dcimTelemetry(setSetpoint(board,siteId,cdu,'cdu','supplyC',40),siteId,{t:T,load:.9});assert.ok(liq(warm)[0].liquid!.gpuC>liq(base)[0].liquid!.gpuC+8);
 const wet=dcimTelemetry(setSetpoint(board,siteId,cdu,'cdu','supplyC',17),siteId,{t:T,load:.9,faults:[{kind:'humidity-high',dewC:16}]});assert.ok(wet.alarms.some(a=>a.id===`dew-cdu-${cdu}`));
});
test('UPS ECO: efficiency 99 % (lower loss) with a transfer-risk notice; runtime target and load thresholds alarm',()=>{
 const s=site(),base=dcimTelemetry(s.board,s.siteId,{t:T}),eco=dcimTelemetry(setSetpoint(s.board,s.siteId,'ups','ups','eco',true),s.siteId,{t:T});
 assert.equal(eco.facility.ups.efficiency,.99);assert.ok(eco.facility.upsLossKW<base.facility.upsLossKW);assert.ok(eco.alarms.some(a=>a.id==='ups-eco'&&/2–4 ms/.test(a.message)));
 const tgt=dcimTelemetry(setSetpoint(s.board,s.siteId,'ups','ups','runtimeTargetMin',60),s.siteId,{t:T});assert.equal(tgt.alarms.some(a=>a.id==='thr-ups-rt'),base.facility.ups.runtimeMin<60);
 const ld=dcimTelemetry(setSetpoint(s.board,s.siteId,'ups','ups','loadHighPct',50),s.siteId,{t:T,load:1});assert.equal(ld.alarms.some(a=>a.id==='thr-ups-load'),ld.facility.ups.loadPct>50);
});
test('generator auto-start off: a utility outage is not picked up; exercise off → readiness alarm',()=>{
 const s=site(),b=setSetpoint(s.board,s.siteId,'generator','generator','autoStart',false),t=dcimTelemetry(b,s.siteId,{t:T+120,faults:[{kind:'utility-loss',at:T}]});
 assert.equal(t.facility.generator.running,false);assert.ok(t.facility.ups.onBattery);assert.ok(t.alarms.some(a=>a.id==='gen-manual'&&a.severity==='critical'));
 assert.equal(dcimTelemetry(s.board,s.siteId,{t:T+120,faults:[{kind:'utility-loss',at:T}]}).facility.generator.running,true);
 assert.ok(dcimTelemetry(setSetpoint(s.board,s.siteId,'generator','generator','exercise','off'),s.siteId,{t:T}).alarms.some(a=>a.id==='gen-exercise'));
});
test('alarm thresholds per unit',()=>{
 const s=heavy(),u=s.m.halls[0].crah[0].id,t=dcimTelemetry(setSetpoint(s.board,s.siteId,u,'crah','returnHighC',28),s.siteId,{t:T,load:1});assert.ok(t.alarms.some(a=>a.id===`thr-ret-${u}`));
 assert.equal(sp(s.m,u,'crah','returnHighC'),40);
});
test('facility units: every non-network unit with readings, supply, alarms, setpoints and a front panel',()=>{
 const s=site(),tel=dcimTelemetry(s.board,s.siteId,{t:T}),us=facilityUnits(s.board,s.siteId,tel);
 for(const k of ['ups','generator','chiller','switchgear','crah','pdu','busway'])assert.ok(us.some(u=>u.kind===k),k);assert.ok(UNIT_GROUPS.every(g=>SETPOINTS[g.kind]));
 const ups=us.find(u=>u.kind==='ups')!;assert.ok(ups.readings.some(r=>r.label==='Current L1'&&typeof r.value==='number'));assert.ok(ups.supply.length>0);assert.ok(ups.setpoints.some(x=>x.key==='eco'));assert.ok(ups.front.screen[0]==='ONLINE');
 const pdu=us.find(u=>u.kind==='pdu')!;assert.ok(pdu.supply.every(x=>x.headroomKW!==undefined));
 const crah=us.find(u=>u.kind==='crah')!;assert.ok(['Supply air','Return air','Return RH','Dew point','Airflow','Fan power'].every(l=>crah.readings.some(r=>r.label===l)));
 for(const u of us)assert.ok(u.mgmt.length>10&&u.front.screen.length>0,u.id);
});
test('QA v31: CRAH supply setpoint is a hall group setpoint: 22 → 27 °C moves supply, return and inlets ≈ +5 K',()=>{
 const s=heavy(),u=s.m.halls[0].crah[0].id,base=dcimTelemetry(s.board,s.siteId,{t:T,load:1}),b2=setSetpoint(s.board,s.siteId,u,'crah','supplyC',27),hot=dcimTelemetry(b2,s.siteId,{t:T,load:1});
 const m2=readDc(dcSite(b2,s.siteId))!;assert.ok(m2.halls[0].crah.every(c=>m2.setpoints?.[c.id]?.supplyC===27),'teamwork: every CRAH in the hall');
 const ret=(t:ReturnType<typeof dcimTelemetry>)=>t.crah.reduce((a,c)=>a+c.returnC,0)/t.crah.length;
 assert.ok(Math.abs(ret(hot)-ret(base)-5)<.6,`return ${ret(base)} → ${ret(hot)}`);assert.ok(Math.abs(avgIn(hot)-avgIn(base)-5)<.8,`inlet ${avgIn(base)} → ${avgIn(hot)}`);
 assert.ok(Math.abs((hot.crah[0].returnC-hot.crah[0].supplyC)-(base.crah[0].returnC-base.crah[0].supplyC))<.3,'ΔT unchanged at the same load and airflow');
});
test('QA v31: UPS real setpoints — transfer sensitivity, battery test schedule, recharge, on every module',()=>{
 const s=site(),tel=dcimTelemetry(s.board,s.siteId,{t:T}),ups=facilityUnits(s.board,s.siteId,tel).filter(u=>u.kind==='ups');
 assert.ok(ups.length>=2&&ups.every(u=>['outputV','eco','transferSens','batteryTest','chargePct'].every(k=>u.setpoints.some(d=>d.key===k&&!d.alarm))));
 const off=dcimTelemetry(setSetpoint(s.board,s.siteId,'ups','ups','batteryTest','off'),s.siteId,{t:T});assert.ok(off.alarms.some(a=>a.id==='ups-batt-test'));assert.ok(off.facility.ups.runtimeMin<tel.facility.ups.runtimeMin);
 let b=setSetpoint(setSetpoint(s.board,s.siteId,'ups','ups','eco',true),s.siteId,'ups','ups','transferSens','low');
 assert.ok(dcimTelemetry(b,s.siteId,{t:T}).alarms.some(a=>a.id==='ups-eco-sens'));
 const ev=dcimTelemetry(b,s.siteId,{t:T+30,faults:[{kind:'utility-loss',at:T}]});assert.ok(ev.alarms.some(a=>a.id==='ups-eco-xfer'&&a.severity==='critical'));
 b=setSetpoint(b,s.siteId,'ups','ups','transferSens','high');assert.ok(dcimTelemetry(b,s.siteId,{t:T+30,faults:[{kind:'utility-loss',at:T}]}).alarms.some(a=>a.id==='ups-eco-xfer'&&a.severity==='warn'));
});
test('QA v31: CDUs are facility units',()=>{
 let {board,siteId}=addDcSite(blank(),'AI',{rowsPerHall:2,racksPerRow:4,kWPerRack:10});board=addAiRow(board,siteId,'hall-1',{count:6});
 assert.ok(facilityUnits(board,siteId,dcimTelemetry(board,siteId,{t:T})).filter(u=>u.kind==='cdu').length>=2);
});
