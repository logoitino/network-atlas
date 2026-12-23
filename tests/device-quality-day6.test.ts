/* Day-6 device-quality run (2026-12-23, America/Denver): Arista modular chassis, modules and
   campus switches. One test per fixed fact; every value below is from the vendor datasheet named in
   each spec's `source` (opened during the run). */
import assert from 'node:assert/strict';
import test from 'node:test';
import {make,type Device} from '../src/board.ts';
import {panelSpec} from '../src/panels.ts';
import {SPECS} from '../src/specs/index.ts';
import {applianceModels} from '../src/references.ts';
import {POWER} from '../src/power.ts';
import {groupForDate} from '../src/deviceRotation.ts';

const dev=(kind:'switch',modelKey:string)=>({...make(kind,0),id:'dut',name:'DUT',modelKey}) as Device;
const spec=(k:string)=>SPECS[k];

test('2026-12-23 (Denver) is day 6: the Arista modular/campus group',()=>{
 assert.equal(groupForDate('2026-12-23').group.id,'arista-modular-campus');
 assert.ok(groupForDate('2026-12-23').group.devices.includes('arista-720xp-48txh'));
});

// ── CCS-720XP-48TXH-2C-S: 4 × 25G SFP28 uplinks were missing; fans 2 → 3; PoE 60W → 90W ──
test('720XP-48TXH spec carries 4 × SFP28 + 2 × QSFP28 uplinks (CCS-720XP datasheet)',()=>{
 const p=spec('arista-720xp-48txh').ports!;
 const sfp=p.find(g=>g.connector==='SFP28'),qsfp=p.find(g=>g.connector==='QSFP28');
 assert.equal(sfp?.count,4);assert.deepEqual(sfp?.speedsG,[1,10,25]);
 assert.equal(qsfp?.count,2);
 assert.equal(p.find(g=>g.connector==='RJ45')?.poe,'802.3bt-t4');
});
test('720XP-48TXH spec: 3 fan trays, 168/199 W system power, 1775 W PoE budget, expanded PSU options',()=>{
 const s=spec('arista-720xp-48txh');
 assert.equal(s.fans?.trays,3);
 assert.deepEqual(s.powerW,{typical:168,max:199,excludesPoe:true});
 assert.deepEqual(s.poeBudgetW,{2:1775});
 assert.ok(s.psu!.options.some(o=>o.watts===2000)&&s.psu!.options.some(o=>o.watts===650));
});
test('720XP-48TXH faceplate draws the 4 SFP28 uplinks as Ethernet49–52 plus QSFP28 Ethernet53–54',()=>{
 const j=panelSpec(dev('switch','arista-720xp-48txh')).jacks;
 const s=j.filter(x=>x.conn==='SFP28'),q=j.filter(x=>x.conn==='QSFP28');
 assert.equal(s.length,4);assert.deepEqual(s.map(x=>x.label),['Ethernet49','Ethernet50','Ethernet51','Ethernet52']);
 assert.deepEqual(q.map(x=>x.label),['Ethernet53/1','Ethernet54/1']);
 assert.equal(panelSpec(dev('switch','arista-720xp-48txh')).fans,3);
 assert.equal(j.filter(x=>x.conn==='RJ45'&&x.type==='rj45').length,48);
});

// ── CCS-722XPM-48ZY8: RJ45 tops at 2.5G (not 5G); 60W (t3, not t4); real datasheet source ──
test('722XPM-48ZY8 spec: 2.5G RJ45 ceiling, 60W PoE, datasheet confidence with the real source URL',()=>{
 const s=spec('arista-722xpm-48zy8'),rj=s.ports!.find(g=>g.connector==='RJ45')!;
 assert.deepEqual(rj.speedsG,[0.1,1,2.5]);assert.equal(rj.poe,'802.3bt-t3');
 assert.equal(s.confidence,'datasheet');
 assert.equal(s.source.url,'https://www.arista.com/assets/data/pdf/Datasheets/CCS-722XP-Datasheet.pdf');
 assert.equal(s.psu?.slots,2);assert.equal(s.fans?.trays,3);
 assert.equal(s.switchingCapacityGbps,640);assert.deepEqual(s.powerW,{typical:134,max:160,excludesPoe:true});
});

// ── CCS-720XP-48ZC2: PSU/fans/power were absent from the spec ──
test('720XP-48ZC2 spec: PSU options, 3 fans, 141/156 W system power, 909 W PoE budget',()=>{
 const s=spec('arista-720xp-48zc2');
 assert.equal(s.psu?.slots,2);assert.ok(s.psu!.options.some(o=>o.watts===2000));
 assert.equal(s.fans?.trays,3);
 assert.deepEqual(s.powerW,{typical:141,max:156,excludesPoe:true});
 assert.deepEqual(s.poeBudgetW,{1:909});
});

// ── 7800R4 supervisor module: management access was unrecorded ──
test('7800R4 supervisor records its RJ-45 + SFP mgmt, serial console and USB (7800R4 datasheet)',()=>{
 const s=spec('arista-7800r4-sup');
 assert.equal(s.mgmt,'1 × RJ-45 + 1 × SFP 1G');assert.equal(s.console,'RS-232 serial');assert.equal(s.usb,'2 × USB 2.0');
 assert.equal(s.ports?.find(g=>g.connector==='RJ45')?.count,1);
});

// ── 7368X4: five fan trays (N+1), not four ──
test('7368X4 has 5 fan trays in the spec and on the faceplate (7368X4 datasheet)',()=>{
 assert.equal(spec('arista-7368x4').fans?.trays,5);
 assert.equal(panelSpec(dev('switch','arista-7368x4')).fans,5);
});

// ── 7388X5: 4RU (not 8RU); 25.6 Tb/s capacity; 12.8T-class numbers corrected ──
test('7388X5 is a 4RU chassis with 25.6 Tb/s capacity (7388X5 datasheet)',()=>{
 const s=spec('arista-7388x5');
 assert.equal(s.rackUnits,4);assert.equal(s.switchingCapacityGbps,25600);
 assert.equal(s.model,'7388X5 Modular Chassis');assert.equal(s.family,'7388X5');
});
test('7388X5 faceplate is 4U with all 64 QSFP-DD cages in a 2 × 4 module grid',()=>{
 const f=panelSpec(dev('switch','arista-7388x5'));
 assert.equal(f.u,4);
 const q=f.jacks.filter(j=>j.conn==='QSFP-DD');
 assert.equal(q.length,64);
 assert.ok(q.some(j=>j.label==='Ethernet1/1/1 · 400G QSFP-DD')&&q.some(j=>j.label==='Ethernet8/8/1 · 400G QSFP-DD'));
});

// ── 7808R3: 16RU (not 13RU); 12 PSU slots; 19,698 W max ──
test('7808R3 is a 16RU chassis with 12 PSU slots and 19,698 W max (7800R3 datasheet)',()=>{
 const s=spec('arista-7808r3');
 assert.equal(s.rackUnits,16);assert.equal(s.psu?.slots,12);assert.equal(s.powerW?.max,19698);
});
test('7808R3 faceplate is 16U with 12 PSU bays and both 36-port line cards',()=>{
 const f=panelSpec(dev('switch','arista-7808r3'));
 assert.equal(f.u,16);
 assert.equal(f.extras.filter(e=>e.kind==='psu').length,12);
 const q=f.jacks.filter(j=>j.conn==='QSFP-DD');
 assert.equal(q.length,72);
 assert.ok(q.some(j=>j.label.startsWith('Ethernet3/'))&&q.some(j=>j.label.startsWith('Ethernet4/')));
});

test('tray RU matches the corrected chassis heights; power takes the datasheet typicals',()=>{
 const find=(k:string)=>Object.values(applianceModels).flat().find(m=>m.key===k)!;
 assert.equal(find('arista-7388x5').u,4);
 assert.equal(find('arista-7808r3').u,16);
 assert.equal(POWER['arista-720xp-48txh'].typicalW,168);
 assert.equal(POWER['arista-720xp-48zc2'].typicalW,141);
 assert.equal(POWER['arista-722xpm-48zy8'].typicalW,134);
 assert.equal(POWER['arista-7808r3'].psuCount,12);
 assert.equal(POWER['arista-7388x5'].maxW,3458);
});
