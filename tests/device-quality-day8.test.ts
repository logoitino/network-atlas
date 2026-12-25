/* Day-8 device-quality run (2026-12-25, America/Denver): OCP and NVIDIA AI network
   switches. One test per fixed fact; every corrected value below is from a vendor source
   opened during the run (NVIDIA Q32xx/Q34xx user manual via chassis.ts, MellanoxNetwork
   Q3400-RA specs, GPU Smith Q3400-RA + SN5600 engineering datasheets, Dell SN5600
   datasheet, Edgecore Minipack-AS8000 install guide, OCP Minipack2 generic spec rev 1.0,
   Avendor Wedge100BF-32X specs, ServeTheHome Minipack3 OCP 2024 floor report). */
import assert from 'node:assert/strict';
import test from 'node:test';
import {make,type Device} from '../src/board.ts';
import {panelSpec} from '../src/panels.ts';
import {powerProfile} from '../src/power.ts';
import {groupForDate} from '../src/deviceRotation.ts';
import {dataJacks,faceplateCounts,SPECS} from '../src/specs/index.ts';

const sw=(modelKey:string)=>({...make('switch',0),id:'dut',name:'DUT',modelKey}) as Device;
const spec=(k:string)=>SPECS[k];

test('2026-12-25 (Denver) is day 8: the OCP/NVIDIA AI network group',()=>{
 assert.equal(groupForDate('2026-12-25').group.id,'meta-ai-network');
 for(const d of ['wedge100s-32x','wedge400','wedge400c','minipack','minipack2','minipack3','backpack','sn5600','q3400','gb300-nvswitch-tray'])
  assert.ok(groupForDate('2026-12-25').group.devices.includes(d),d);
});

// ── Q3400: 10 fan trays, 8 × 2000 W PSUs, 2900/7000 W (Q32xx/Q34xx user manual, reseller specs) ──
test('Q3400 spec carries 10 fan trays and 8 × 2000 W Platinum PSUs (was 6 trays, 3000 W)',()=>{
 assert.equal(spec('q3400').fans?.trays,10);
 assert.equal(spec('q3400').psu?.slots,8);
 assert.deepEqual(spec('q3400').psu?.options,[{watts:2000,type:'AC',efficiency:'Platinum'}]);
 assert.deepEqual(spec('q3400').powerW,{typical:2900,max:7000});
});

test('Q3400 faceplate draws 10 fans and the power profile matches the spec',()=>{
 assert.equal(panelSpec(sw('q3400')).fans,10);
 const p=powerProfile(sw('q3400'));
 assert.equal(p.typicalW,2900);assert.equal(p.maxW,7000);
 assert.equal(p.psuCount,8);assert.equal(p.psuW,2000);
});

test('Q3400 keeps 144 XDR data ports plus front management (2 × MGT, FNM, console, USB)',()=>{
 assert.equal(dataJacks(sw('q3400')).length,144);
 const labels=panelSpec(sw('q3400')).jacks.map(j=>j.label);
 assert.ok(labels.some(l=>/MGT 1/.test(l)),'MGT1');assert.ok(labels.some(l=>/MGT 2/.test(l)),'MGT2');
 assert.ok(labels.some(l=>/FNM/.test(l)),'FNM');assert.ok(labels.some(l=>/Console/.test(l)),'console');
});

// ── Minipack: 8 fan trays, 3000 W max (Edgecore AS8000 install guide) ──
test('Minipack spec carries 8 fan trays (was 4) and the faceplate draws 8',()=>{
 assert.equal(spec('minipack').fans?.trays,8);
 assert.equal(panelSpec(sw('minipack')).fans,8);
 assert.equal(spec('minipack').psu?.slots,4,'4 PSUs stand');
});

test('Minipack power max is 3000 W (install guide) while Minipack2 keeps its own figures',()=>{
 assert.equal(powerProfile(sw('minipack')).maxW,3000);
 assert.equal(panelSpec(sw('minipack2')).fans,4,'Minipack2 fan count is unverified: left at 4, still approx');
 assert.equal(spec('minipack2').fans?.trays,4);
});

// ── Wedge notes: capacity wording and the two 100G builds ──
test('Wedge100S note names both builds and the full-duplex capacity',()=>{
 assert.match(spec('wedge100s-32x').notes?.join(' ')??'',/AS7712-32X.*Tomahawk/);
 assert.match(spec('wedge100s-32x').notes?.join(' ')??'',/Tofino/);
 assert.match(spec('wedge100s-32x').notes?.join(' ')??'',/6\.4 Tb\/s full duplex/);
 assert.equal(spec('wedge100s-32x').switchingCapacityGbps,6400);
});

test('Wedge400 note states 12.8 Tb/s simplex (25.6 Tb/s full duplex)',()=>{
 assert.match(spec('wedge400').notes?.join(' ')??'',/12\.8 Tb\/s \(25\.6 Tb\/s full duplex\)/);
 assert.equal(spec('wedge400').switchingCapacityGbps,25600);
});

// ── SN5600: 160 MB buffer is now datasheet-confirmed (Dell SN5600 datasheet) ──
test('SN5600 keeps the 160 MB shared buffer and it is no longer listed as approximate',()=>{
 assert.equal(spec('sn5600').bufferMB,160);
 assert.ok(!(spec('sn5600').approx??[]).includes('bufferMB'));
 assert.equal(spec('sn5600').confidence,'approx','wattage-level figures are still approximate');
});

// ── Minipack3: QSFP28 port 65 (spec management port, STH OCP 2024 report) ──
test('Minipack3 faceplate shows QSFP28 port 65 as a service jack; 64 OSFP data slots stand',()=>{
 const j=panelSpec(sw('minipack3')).jacks;
 const p65=j.find(x=>/Port 65/.test(x.label));
 assert.ok(p65,'port 65 drawn');assert.equal(p65?.conn,'QSFP28');assert.equal(p65?.slot,undefined,'service jack, not a data slot');assert.equal(p65?.simulated,true);
 assert.equal(dataJacks(sw('minipack3')).length,64);
});

// ── Guard: spec port groups still match the modelled faceplate for all 10 day-8 devices ──
test('day-8 spec port groups match the modelled faceplate (connector and count)',()=>{
 const bad:string[]=[];
 for(const k of ['wedge100s-32x','wedge400','wedge400c','minipack','minipack2','minipack3','backpack','sn5600','q3400','gb300-nvswitch-tray']){
  const {spec: s,panel: p}=faceplateCounts(sw(k));
  for(const c of new Set([...Object.keys(s),...Object.keys(p)]))if((s[c]??0)!==(p[c]??0))bad.push(`${k}: ${c} spec ${s[c]??0} vs faceplate ${p[c]??0}`);
 }
 assert.deepEqual(bad,[]);
});
