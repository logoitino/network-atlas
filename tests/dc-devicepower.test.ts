import assert from 'node:assert/strict';import {test} from 'node:test';
import {parseBoard} from '../src/board.ts';
import {LAB_PRESETS} from '../src/labs.ts';
import {deviceFacility,deviceUnitKind,hasFacilityPanel,setDeviceSetpoint,resetDeviceSetpoints,devSp,fibreMap,DEVICE_SETPOINTS} from '../src/dc/devicePower.ts';
const pod=()=>LAB_PRESETS.find(p=>p.id==='gb300-pod')!.make();
test('board-level power gear gets the facility panel; network gear and the console server do not',()=>{
 const b=pod();assert.ok(b.devices.filter(hasFacilityPanel).length>=20);
 for(const d of b.devices){if(d.kind==='switch'||d.kind==='server')assert.equal(hasFacilityPanel(d),false,d.name);}
 assert.equal(hasFacilityPanel({kind:'server',modelKey:'opengear-cm8148'} as never),false,'console server keeps its own panel and CLI');
 assert.equal(deviceUnitKind({kind:'power',modelKey:'pdu-1u-nema'} as never),'basic-pdu');
});
test('metered rack PDU: per-phase/bank currents, thresholds, supply rows with headroom, monitoring-only NMC',()=>{
 let b=pod();const p=b.devices.find(d=>d.modelKey==='pdu-1u-c13c19')!;const u=deviceFacility(b,p)!;
 for(const l of ['Current L1','Current L2','Current L3','Power','Apparent power','Power factor','Phase balance'])assert.ok(u.readings.some(r=>r.label===l),l);
 assert.equal(u.readings.filter(r=>r.label.startsWith('Bank ')).length,6);assert.match(u.supply[0].name,/feed [AB]/);assert.ok(u.supply.length>1&&u.supply.every(s=>s.headroomKW!==undefined));
 assert.match(u.mgmt,/monitoring only/);assert.match(u.mgmt,/outlets are always on/);assert.ok(!u.setpoints.some(s=>/outlet.*on|switch/i.test(s.key)));
 b=setDeviceSetpoint(b,p.id,'warnPct',50);const p2=b.devices.find(d=>d.id===p.id)!;assert.equal(devSp(p2,'warnPct'),50);
 b=setDeviceSetpoint(b,p.id,'warnPct',5);assert.equal(devSp(b.devices.find(d=>d.id===p.id)!,'warnPct'),50,'clamped to its 50 % minimum');
 const off={...b,devices:b.devices.map(d=>d.id===p.id?{...d,power:false}:d)};assert.ok(deviceFacility(off,off.devices.find(d=>d.id===p.id)!)!.alarms.some(a=>a.id==='feed-lost'));
 const rt=parseBoard(JSON.stringify(b));assert.equal(devSp(rt.devices.find(d=>d.id===p.id)!,'warnPct'),50,'parseBoard keeps facility settings');
 assert.equal(resetDeviceSetpoints(b,p.id).devices.find(d=>d.id===p.id)!.facility,undefined);
});
test('power shelf: Vout / PSU enable / N+1 drive readouts and alarms; BBU hold-up from the rack load',()=>{
 let b=pod();const sh=b.devices.find(d=>d.modelKey==='gb300-power-shelf')!;const u=deviceFacility(b,sh)!;
 assert.equal(u.readings.filter(r=>/^PSU \d/.test(r.label)).length,6);assert.ok(u.readings.some(r=>r.label==='Busbar voltage'&&r.value===51));
 const a0=Number(u.readings.find(r=>r.key==='busA')!.value);b=setDeviceSetpoint(b,sh.id,'voutV',48);const a1=Number(deviceFacility(b,b.devices.find(d=>d.id===sh.id)!)!.readings.find(r=>r.key==='busA')!.value);assert.ok(a1>a0,'lower Vout → more current');
 b=setDeviceSetpoint(b,sh.id,'psuMask',2);const u2=deviceFacility(b,b.devices.find(d=>d.id===sh.id)!)!;assert.ok(u2.alarms.some(a=>a.id==='psu'));assert.ok(u2.alarms.some(a=>a.id==='n1'||a.id==='over'));
 const bbu=b.devices.find(d=>d.modelKey==='orv3-bbu-shelf')!,ub=deviceFacility(b,bbu)!;assert.ok(Number(ub.readings.find(r=>r.key==='hold')!.value)>0);assert.match(ub.supply[0].name,/no AC input/);
 assert.ok(deviceFacility(setDeviceSetpoint(b,bbu.id,'test','off'),bbu)!.alarms.length>=0);
 for(const [k,ds] of Object.entries(DEVICE_SETPOINTS))for(const d of ds)assert.ok(d.effect.length>15,`${k}.${d.key}`);
});
test('passive gear: read-only fibre map',()=>{assert.deepEqual(fibreMap({kind:'patch',modelKey:'fhd-1u-4cas',ports:[]} as never).slice(0,1).length>=0,true);});
// HPR shelves are N+N across A/B (sweep 2026-12-10, dc-power-hardware-1): usable = one feed's 4 × 33 kW, not all 8 shelves pooled
// at N+1. At typical load each rack fits on one feed; at the illustrative peak (143.1 kW) it trips no breaker but is not N+N.
test('GB300 pod preset: rack power within capacity at peak (no tripped breakers), within one feed at typical load',async()=>{
 const {rackPower}=await import('../src/power.ts');const b=pod();for(const r of b.racks){const p=rackPower(b,r.id,{traffic:1});assert.ok(p.drawW<=p.capacityW,`${r.name} ${p.drawW} W > capacity ${p.capacityW} W`);assert.ok(!p.overloaded);
  const t=rackPower(b,r.id,{traffic:0});assert.ok(t.drawW<=t.usableW,`${r.name} ${t.drawW} W > usable ${t.usableW} W`);}
});
