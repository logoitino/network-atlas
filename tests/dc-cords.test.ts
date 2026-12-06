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
