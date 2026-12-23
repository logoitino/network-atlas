import assert from 'node:assert/strict';
import test from 'node:test';
import {make,dataPorts,type Device} from '../src/board.ts';
import {MODULE_BAYS,MODULE_CARDS,bayCard} from '../src/panels.ts';
import {SPECS,specByKey} from '../src/specs/index.ts';

const dev=(id:string,modelKey:string,o:Partial<Device>={})=>({...make('switch',0),id,name:id.toUpperCase(),modelKey,...o}) as Device;

// Daily device-quality run 2026-12-19 (group: cisco-catalyst-9400, day 2).
// Vendor sources opened:
// - https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9400-series-switches/nb-06-cat9400-ser-sup-eng-data-sheet-cte-en.html (supervisor datasheet: Tables 1,3,8,9,10,11)
// - https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9400-series-switches/nb-06-cat9400-ser-data-sheet-cte-en.html (chassis datasheet: supervisor uplink summary)
// - https://www.cisco.com/c/en/us/products/switches/catalyst-9400-series-switches/ (cited overview)

test('c9400-quality: SUP-1XL supervisor card exists and seats in both supervisor bays',()=>{
 const card=MODULE_CARDS['C9400-SUP-1XL'];
 assert.ok(card,'C9400-SUP-1XL panel card exists');
 assert.equal(card.kind,'sup');
 assert.equal(card.ports.reduce((t,g)=>t+g.n,0),8);
 assert.equal(card.ports[0].conn,'SFP+');
 assert.equal(card.ports[0].name(3,1),'TenGigabitEthernet3/0/1');
 assert.equal(card.ports[0].name(4,8),'TenGigabitEthernet4/0/8');
 for(const bay of ['SUP3','SUP4']){
  const opts=MODULE_BAYS.c9407r.find(b=>b.bay===bay)!.options;
  assert.ok(opts.includes('C9400-SUP-1XL'),`${bay} offers SUP-1XL`);
 }
 const k=dev('k','c9407r',{hw:{modules:[{slot:'SUP3',installed:true,model:'C9400-SUP-1XL'}]}});
 assert.equal(bayCard(k,'SUP3')!.pid,'C9400-SUP-1XL');
 assert.ok(dataPorts(k).length>0);
 assert.ok(specByKey('C9400-SUP-1XL')?.weightKg!==undefined,'SUP-1XL weight');
});

test('c9400-quality: LC-24S line card exists and seats in every line-card bay',()=>{
 const card=MODULE_CARDS['C9400-LC-24S'];
 assert.ok(card,'C9400-LC-24S panel card exists');
 assert.equal(card.kind,'lc');
 assert.equal(card.ports.reduce((t,g)=>t+g.n,0),24);
 assert.equal(card.ports[0].conn,'SFP');
 assert.equal(card.ports[0].name(5,1),'GigabitEthernet5/0/1');
 assert.equal(card.ports[0].name(5,24),'GigabitEthernet5/0/24');
 for(const bay of ['LC1','LC2','LC5','LC6','LC7']){
  const opts=MODULE_BAYS.c9407r.find(b=>b.bay===bay)!.options;
  assert.ok(opts.includes('C9400-LC-24S'),`${bay} offers LC-24S`);
 }
 const k=dev('k','c9407r',{hw:{modules:[{slot:'LC5',installed:true,model:'C9400-LC-24S'}]}});
 assert.equal(bayCard(k,'LC5')!.pid,'C9400-LC-24S');
 assert.ok(specByKey('C9400-LC-24S')?.weightKg!==undefined,'LC-24S weight');
});

test('c9400-quality: supervisor per-slot bandwidth matches the supervisor datasheet Table 3 for C9407R',()=>{
 // SUP-1XL / SUP-1XL-Y do 120 Gb/s per slot on C9407R (240 only on C9404R); SUP-2 does 240 (480 is SUP-2XL).
 const xl=SPECS['c9400-sup-1xl'].notes?.join(' ')??'';
 assert.ok(/120/.test(xl)&&/C9407R/.test(xl),`SUP-1XL note states C9407R rate: ${xl}`);
 assert.ok(!/(^|\s)240 Gb\/s per slot\.$/.test(xl),'SUP-1XL no longer claims a flat 240');
 const y=SPECS['c9400-sup-1xl-y'].notes?.join(' ')??'';
 assert.ok(/120/.test(y)&&/C9407R/.test(y),`SUP-1XL-Y note states C9407R rate: ${y}`);
 const s2=SPECS['c9400x-sup-2'].notes?.join(' ')??'';
 assert.ok(/240/.test(s2),`SUP-2 note states 240: ${s2}`);
 assert.ok(!/480 Gb\/s per slot on/.test(s2)||/SUP-2XL/.test(s2),'SUP-2 does not claim 480 for itself');
});

test('c9400-quality: SUP-2 uplinks are 4x25G + 4x100G (chassis datasheet product highlights)',()=>{
 // Chassis datasheet: "Up to 4 non-blocking 100/40G and up to 4 non-blocking 25/10G uplinks on Supervisor-2/2XL."
 const spec=SPECS['c9400x-sup-2'];
 assert.deepEqual(spec.ports.map(p=>p.count),[4,4]);
 assert.deepEqual(spec.ports.map(p=>p.connector),['SFP28','QSFP28']);
 const card=MODULE_CARDS['C9400X-SUP-2'];
 assert.equal(card.ports.reduce((t,g)=>t+g.n,0),8,'8 uplink cages, not 10');
 assert.equal(card.ports[0].n,4);assert.equal(card.ports[1].n,4);
 assert.equal(card.ports[0].name(3,4),'TwentyFiveGigE3/0/4');
 // install note: 10/25G ports are numbered 1 to 4, 40/100G ports 5 to 8 (b-c9400-sup-note.html)
 assert.equal(card.ports[1].name(3,1),'HundredGigE3/0/5');assert.equal(card.ports[1].name(3,4),'HundredGigE3/0/8');
 assert.equal(card.approx,undefined,'SUP-2 faceplate verified against the datasheet');
});

test('c9400-quality: default C9407R population is unchanged (176 data ports)',()=>{
 assert.equal(dataPorts(dev('k','c9407r')).length,176);
});
