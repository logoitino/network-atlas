import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank} from '../src/board.ts';
import {addDcSite,allSlots,dcSite,readDc,withDc} from '../src/dc/model.ts';
import {addAiRow} from '../src/dc/liquid.ts';
import {applyBringupFix,bringup,runBringupTest} from '../src/dc/bringup.ts';
import {dcimTelemetry} from '../src/dc/dcim.ts';
import {setFacility} from '../src/dc/facility.ts';
function drive(board:ReturnType<typeof blank>,siteId:string,max=60){const log:string[]=[];
 for(let i=0;i<max;i++){const br=bringup(board,siteId),s=br.next;if(!s)return {board,log,live:br.live};const c=s.checks.find(x=>!x.ok&&!x.optional)!;
  if(c.fix&&(!c.test||(c.test.ran&&!c.test.pass&&!c.test.stale))){const r=applyBringupFix(board,siteId,c.fix.id);assert.ok(r.msg,`fix ${c.fix.id} did nothing`);board=r.board;log.push(`fix ${c.fix.id}`);}
  else if(c.test){const r=runBringupTest(board,siteId,c.test.id);board=r.board;log.push(`test ${c.test.id} ${r.pass}`);}
  else throw new Error(`stuck at ${s.n} ${c.label}`);}
 throw new Error('did not converge');}
test('bring-up: 11 ordered stages, gating, fixes and tests take an empty design to live',()=>{
 const s=addDcSite(blank(),'DC',{rowsPerHall:2,racksPerRow:4,kWPerRack:8,maxBoardRacks:8}),br0=bringup(s.board,s.siteId);
 assert.equal(br0.stages.length,11);assert.deepEqual(br0.stages.map(x=>x.n),[1,2,3,4,5,6,7,8,9,10,11]);
 assert.equal(br0.stages[0].status,'active');assert.ok(br0.stages.slice(1).every(x=>x.status==='locked'));
 assert.ok(br0.stages[0].checks.find(c=>!c.ok)!.why.length>20);
 // OLTS requires inspection first; handover requires every stage
 assert.equal(runBringupTest(s.board,s.siteId,'olts').pass,false);assert.equal(runBringupTest(s.board,s.siteId,'handover').pass,false);
 const r=drive(s.board,s.siteId);assert.ok(r.live,r.log.join(', '));
 for(const t of ['loadbank','cooling-start','inspect','olts','ist-feed','ist-crah','ist-utility','ist-uplink','handover'])assert.ok(r.log.includes(`test ${t} true`),t);
 assert.ok(r.log.includes('fix planner-fabric'),'stage 7 adds the planner fabric');
 // tests go stale when the design changes
 const changed=withDc(r.board,s.siteId,m=>{allSlots(m)[0].slot.kWDesign+=1;}),br=bringup(changed,s.siteId);assert.ok(!br.live);assert.ok(br.stages.some(x=>x.checks.some(c=>c.test?.stale)));
});
test('bring-up with an AI hall: CDU, leak test and CDU IST',()=>{
 const s=addDcSite(blank(),'AI',{rowsPerHall:2,racksPerRow:4,kWPerRack:8,maxBoardRacks:8}),b=setFacility(addAiRow(s.board,s.siteId,'hall-1',{count:2}),s.siteId,f=>{f.leakDetection=false;});
 const st3=bringup(b,s.siteId).stages.find(x=>x.id==='cooling')!;assert.ok(st3.checks.some(c=>c.id==='leak')&&st3.checks.some(c=>c.test?.id==='leak-test'));
 assert.equal(runBringupTest(b,s.siteId,'leak-test').pass,false,'no leak detection → fails');
 const r=drive(b,s.siteId);assert.ok(r.live);assert.ok(r.log.includes('fix enable-leak')&&r.log.includes('test leak-test true')&&r.log.includes('test ist-cdu true'),r.log.join(', '));
});
test('failed IST offers the fix (feed A loss with undersized rack PDUs)',()=>{
 const s=addDcSite(blank(),'DC',{rowsPerHall:2,racksPerRow:4,kWPerRack:8,maxBoardRacks:8});const r=drive(s.board,s.siteId);
 const bad=withDc(r.board,s.siteId,m=>{for(const p of allSlots(m))if(p.slot.rackId&&r.board.devices.some(d=>d.rack===p.slot.rackId&&d.kind==='server')){p.slot.rackPdu='apc-ap7541';p.slot.pdus=1;}});
 const t=runBringupTest(bad,s.siteId,'ist-feed');assert.equal(t.pass,false);assert.match(t.details.join(' '),/lost power/);
 const ck=bringup(t.board,s.siteId).stages.flatMap(x=>x.checks).find(c=>c.test?.id==='ist-feed')!;assert.equal(ck.fix?.id,'size-rack-pdus');
});
test('DCIM failure causes & performance factors',()=>{
 const s=addDcSite(blank(),'AI',{rowsPerHall:2,racksPerRow:4,kWPerRack:8,maxBoardRacks:8}),b=addAiRow(s.board,s.siteId,'hall-1',{count:2}),T=40000;
 const base=dcimTelemetry(b,s.siteId,{t:T,load:.8}),f=base.factors!;
 assert.ok(f.recirculation.length&&f.bypass.length&&f.harmonics.pf>.9&&f.coordination.chain.length===5&&f.battery.healthPct===100&&f.generators.ok);
 assert.equal(f.condensation.risk,'ok');
 // humidity → condensation
 const hum=dcimTelemetry(b,s.siteId,{t:T,load:.8,faults:[{kind:'humidity-high',dewC:29}]});assert.notEqual(hum.factors!.condensation.risk,'ok');assert.ok(hum.alarms.some(a=>/condens/.test(a.message)));
 // battery aging → shorter runtime + EOL
 const old=dcimTelemetry(b,s.siteId,{t:T,load:.8,faults:[{kind:'battery-aging',years:5}]});assert.ok(old.facility.ups.runtimeMin<base.facility.ups.runtimeMin&&old.factors!.battery.eol);
 // generator start failure during an outage → blackout after battery runtime
 const gf=[{kind:'utility-loss' as const,at:T},{kind:'gen-start-fail' as const,units:99,at:T}];
 const early=dcimTelemetry(b,s.siteId,{t:T+60,load:.8,faults:gf});assert.ok(early.facility.ups.onBattery&&!early.facility.generator.running);
 const late=dcimTelemetry(b,s.siteId,{t:T+early.facility.ups.runtimeMin*60+120,load:.8,faults:gf});assert.ok(late.facility.ups.blackout&&late.facility.itKW===0);assert.ok(late.alarms.some(a=>a.id==='blackout'));
 // bypass / recirculation from missing blanking
 const rk=b.racks[0].id,bl=dcimTelemetry(b,s.siteId,{t:T,load:.8,faults:[{kind:'blanking-removed',rackId:rk}]});assert.ok(bl.racks.find(r=>r.rackId===rk)!.recircC>base.racks.find(r=>r.rackId===rk)!.recircC);assert.ok(bl.factors!.bypass.some(x=>x.openURacks>0));
 // liquid flow imbalance
 const cdu=readDc(dcSite(b,s.siteId))!.halls[0].cdus!.find(c=>allSlots(readDc(dcSite(b,s.siteId))!).some(p=>p.slot.liquid?.cdu===c.id))!.id;
 const im=dcimTelemetry(b,s.siteId,{t:T,load:.8,faults:[{kind:'flow-imbalance',cdu,pct:35}]});assert.ok(im.factors!.flow.find(x=>x.cdu===cdu)!.imbalancePct>=30);assert.ok(im.alarms.some(a=>/flow imbalance/.test(a.message)));
 const starved=im.racks.filter(r=>r.liquid?.cdu===cdu).sort((a,b2)=>(a.liquid!.flowRatio??1)-(b2.liquid!.flowRatio??1))[0];assert.ok(starved.liquid!.returnC>base.racks.find(r=>r.slotId===starved.slotId)!.liquid!.returnC);
});
test('cord fix uses the cord each PSU inlet takes (C16 inlet ← C15 cord; C20 ← C19)',async()=>{
 const {servicePorts,psuFeeds}=await import('../src/service.ts');
 const s=addDcSite(blank(),'DC',{rowsPerHall:2,racksPerRow:4,kWPerRack:8,maxBoardRacks:8}),{board}=drive(s.board,s.siteId);
 const c16=board.devices.filter(d=>d.rack&&servicePorts(d).some(p=>p.kind==='inlet'&&p.conn==='C16'));assert.ok(c16.length>0,'fabric has C16-inlet gear (e.g. C9300 1100 W PSUs)');
 for(const d of c16){assert.ok((psuFeeds(board,d)??[]).every(f=>f.fed),d.name);
  for(const c of (board.serviceCables??[]).filter(c=>(c.a.device===d.id||c.b.device===d.id)&&/^pwr-/.test(c.type??'')))assert.match(c.type!,/^pwr-c15-/,`${d.name} uses ${c.type}`);}
});
