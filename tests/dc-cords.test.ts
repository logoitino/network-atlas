import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {addDcSite,allSlots,calc,dcSite,readDc} from '../src/dc/model.ts';
import {dcimTelemetry} from '../src/dc/dcim.ts';
import {applyBringupFix,bringup,cordStatus} from '../src/dc/bringup.ts';
import {pduSummary,plugService,psuFeeds} from '../src/service.ts';
function rig(){
 const {board:b0,siteId}=addDcSite(blank(),'DC',{rowsPerHall:2,racksPerRow:2,kWPerRack:8,maxBoardRacks:4});const rk=b0.racks[0].id;
 const pa:Device={...make('power',0),id:'pdu-a',name:'PDU-A',modelKey:'pdu-1u-c13c19' as never,rack:rk,unit:42},pb:Device={...make('power',1),id:'pdu-b',name:'PDU-B',modelKey:'pdu-1u-c13c19' as never,rack:rk,unit:41};
 const srv=Array.from({length:6},(_,i)=>({...make('server',i),id:`s${i}`,name:`srv-${i}`,rack:rk,unit:1+i*2}) as Device);
 let board:Board={...b0,devices:[...b0.devices,pa,pb,...srv]};return {board,siteId,rk,srv};
}
test('real PDU devices drive DCIM outlets, feeds and phases',()=>{
 let {board,siteId,rk,srv}=rig();
 // cord every server: PSU1 → PDU-A, PSU2 → PDU-B
 let o=1;for(const s of srv){for(const [port,pdu] of [['Pwr1','pdu-a'],['Pwr2','pdu-b']] as const){const r=plugService(board,{device:s.id,port},{device:pdu,port:`Out${o}`},'pwr-c13-c14');assert.ok(r.board,r.reason);board=r.board!;}o++;}
 const t=dcimTelemetry(board,siteId,{t:50000,load:.6}),r=t.racks.find(x=>x.rackId===rk)!;
 assert.ok(r.outlets.every(x=>/^PDU-[AB]·Out\d+$/.test(x.id)),JSON.stringify(r.outlets.map(x=>x.id)));
 assert.equal(r.outlets.filter(x=>x.feed==='A').length,6);assert.equal(r.outlets.filter(x=>x.feed==='B').length,6);
 assert.ok(Math.abs(r.feedKW.A-r.feedKW.B)<.05&&r.feedKW.A>0);assert.ok(r.imbalancePct.A<=25);assert.match(r.pdu.model,/PDU-A/);assert.equal(r.pdu.kW,17.3);
 for(const d of r.devices)assert.deepEqual(d.psus.map(p=>p.feed),['A','B']);
 assert.equal(calc(board,siteId)!.racks.find(x=>x.rackId===rk)!.rackPduKW,17.3);
 assert.ok(pduSummary(board,board.devices.find(d=>d.id==='pdu-a')!)!.used===6);
 // unplug PDU-B cords → devices run on A only; feed A loss then drops them
 const onlyA={...board,serviceCables:(board.serviceCables??[]).filter(c=>c.b.device!=='pdu-b'&&c.a.device!=='pdu-b')};
 const t2=dcimTelemetry(onlyA,siteId,{t:50000,load:.6,faults:[{kind:'feed-loss',side:'A'}]});assert.ok(t2.racks.find(x=>x.rackId===rk)!.devices.every(d=>!d.online));
});
test('Bring-up stage 7 checks every PSU is corded to A and B PDUs, with a fix',()=>{
 let {board,siteId}=rig();const m=readDc(dcSite(board,siteId))!;
 const cs=cordStatus(board,m);assert.equal(cs.managed,6);assert.equal(cs.ok,0);
 const ck=()=>bringup(board,siteId).stages.find(s=>s.id==='devices')!.checks.find(c=>c.id==='cords')!;
 assert.equal(ck().ok,false);assert.match(ck().detail??'',/not corded/);assert.equal(ck().fix?.id,'cord-psus');
 // both PSUs on PDU-A → flagged as no A/B
 let o=1;for(const s of ['s0']){for(const port of ['Pwr1','Pwr2']){board=plugService(board,{device:s,port},{device:'pdu-a',port:`Out${o++}`},'pwr-c13-c14').board!;}}
 assert.ok(cordStatus(board,m).problems.some(p=>/both PSUs on feed A/.test(p.why)));
 board={...board,serviceCables:[]};
 const r=applyBringupFix(board,siteId,'cord-psus');assert.match(r.msg,/Plugged 12/);board=r.board;
 assert.equal(ck().ok,true);for(const d of board.devices.filter(x=>x.kind==='server'))assert.deepEqual([...new Set(psuFeeds(board,d)!.map(f=>f.feed))].sort(),['A','B']);
 void allSlots;
});
import {dcimTelemetry as tel2} from '../src/dc/dcim.ts';
import {faultKey} from '../src/dc/dcim.ts';
test('total outage: after the batteries run out IT goes to 0 and the room relaxes; single outage alarm',()=>{
 const {board:b0,siteId}=addDcSite(blank(),'DC',{rowsPerHall:2,racksPerRow:4,kWPerRack:8});const board={...b0,devices:[...b0.devices]};
 for(let i=0;i<8;i++)for(let u=1;u<=20;u+=2)board.devices.push({...make('server',u),id:`s${i}-${u}`,name:`srv-${i}-${u}`,rack:board.racks[i].id,unit:u});
 const T=50000,F=[{kind:'utility-loss' as const,at:T},{kind:'gen-start-fail' as const,units:9,at:T},{kind:'battery-aging' as const,years:5},{kind:'humidity-high' as const,dewC:21}];
 const at=(m:number)=>tel2(board,siteId,{t:T+m*60,load:.8,faults:F});
 const a=at(2),late=at(60),later=at(120);
 assert.ok(a.facility.itKW>0&&a.facility.ups.onBattery);
 assert.equal(late.facility.itKW,0);assert.ok(late.racks.every(r=>r.devices.every(d=>!d.online)));
 assert.ok(Math.max(...later.racks.map(r=>r.inletC))<Math.max(...late.racks.map(r=>r.inletC))||Math.max(...later.racks.map(r=>r.inletC))<=30,'room relaxes');
 assert.ok(later.factors!.condensation.minSurfaceC<60,'coldest surface is not rack exhaust');
 for(const x of [a,late,later]){assert.ok(x.alarms.filter(y=>/^Utility lost|^Total outage/.test(y.message)).length<=1);assert.ok(!x.alarms.some(y=>/generators carrying 0 kW/.test(y.message)));}
 // batteries exhausted case (small battery) → dark
 const fast=[...F,{kind:'battery-aging' as const,years:12}],d=tel2(board,siteId,{t:T+400*60,load:1,faults:fast});
 if(d.facility.ups.blackout){assert.equal(d.facility.itKW,0);assert.equal(d.util,0);assert.equal(d.alarms.filter(y=>y.id==='blackout').length,1);}
});
test('breaker coordination ratio and fault de-dup key',()=>{
 const {board,siteId}=addDcSite(blank(),'DC',{rowsPerHall:2,racksPerRow:2,kWPerRack:8});const f=tel2(board,siteId,{t:0}).factors!.coordination;
 assert.equal(f.pairs.length,4);assert.equal(f.ok,f.pairs.every(p=>p.ratio>=2));assert.ok(f.pairs.every(p=>p.ratio>0));
 assert.ok(!f.ok&&/Not selective/.test(f.note),'300 kVA floor PDU under a 500 kVA UPS is only 1.7:1');
 assert.equal(faultKey({kind:'crah-fail',id:'x',at:5}),faultKey({kind:'crah-fail',id:'x',at:9}));assert.notEqual(faultKey({kind:'crah-fail',id:'x'}),faultKey({kind:'crah-fail',id:'y'}));
});
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {cableSchedule,cablingIssues} from '../src/dc/structured.ts';
test('career level 5: the planner DC build adopted onto a floor has a clean pull list and PUE < 1.5 at 14:00',()=>{
 for(const vendor of ['meta-ocp','cisco','juniper','arista'] as const){
  const b=planNetwork({...defaultRequest('data-center'),vendor:vendor as never}).board,s=(b.sites??[]).find(x=>x.kind==='datacenter'&&x.dc);assert.ok(s,vendor);
  const iss=cablingIssues(b,s!.id).filter(i=>i.severity!=='info');assert.deepEqual(iss.map(i=>i.title),[],vendor);
  assert.ok(cableSchedule(b,s!.id).rows.length>0);
  const f=tel2(b,s!.id,{t:14*3600}).facility;assert.ok(f.itKW>0&&f.pue<1.5,`${vendor} PUE ${f.pue}`);
 }
});
