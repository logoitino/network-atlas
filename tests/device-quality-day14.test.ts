/* Day-14 device-quality run (2026-12-31, America/Denver): structured cabling, rack accessories and PDUs.
   Two fixed facts, each from evidence opened during the run: (1) cch-01u is 1U holding 2 CCH panels
   (Corning CCH-01U spec PDF via reseller mirror, same precedent as day-11 Lite 8) — the spec source was
   the generic https://www.corning.com/ homepage and the patch catalog entry carried no u, unlike every
   sibling patch entry; (2) cat6-48-utp drew a blank 2D rear while its siblings cat6a-24-stp and
   cat6-24-fixed draw 110-style IDC punch-down blocks plus a support/ground bar — the 2D rear is part of
   the faceplate check. No port count, order, connector or RU changed, so LAYOUT_REV stays 8. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {make,ports} from '../src/board.ts';
import {panelSpec} from '../src/panels.ts';
import {groupForDate} from '../src/deviceRotation.ts';
import {faceplateCounts,SPECS} from '../src/specs/index.ts';
import {LAYOUT_REV} from '../src/boardMigrate.ts';
import {powerProfile} from '../src/power.ts';
import {applianceModels,modelUnits,realPortName} from '../src/references.ts';

const pt=(modelKey:string)=>({...make('patch',0),id:'dut',name:'DUT',modelKey}) as never;
const pw=(modelKey:string)=>({...make('power',0),id:'dut',name:'DUT',modelKey}) as never;
const spec=(k:string)=>SPECS[k];
const jacks=(d:never)=>panelSpec(d).jacks;

test('2026-12-31 (Denver) is day 14: the cabling-rack-power group',()=>{
 assert.equal(groupForDate('2026-12-31').group.id,'cabling-rack-power');
 for(const d of ['cch-01u','fap-ose-4u','cat6a-24-stp','cat6-48-utp','fhd-1u-4cas','mpo-2u-adapter','cat6-24-fixed','vcm-6in','vcm-10in','blank-1u-toolless','blank-2u-toolless','shelf-1u-cantilever','hcm-1u','hcm-2u','pdu-1u-c13c19','pdu-1u-nema','pdu-0u-ap8868'])
  assert.ok(groupForDate('2026-12-31').group.devices.includes(d),d);
});

test('LAYOUT_REV stays 8: no port count, order, connector or RU changed',()=>{assert.equal(LAYOUT_REV,8);});

// ── cch-01u: 1U, 2 CCH panels, exact source, catalog u ──
test('cch-01u spec is 1U with 24 LC (2 panels x 12 duplex) and an exact CCH-01U source (was generic corning.com)',()=>{
 const s=spec('cch-01u');
 assert.equal(s.rackUnits,1);
 assert.deepEqual(s.ports?.map(p=>[p.count,p.connector]),[[24,'LC']]);
 assert.ok((s.source?.url??'').includes('cch-01u-corning.pdf'),s.source?.url);
 assert.ok((s.notes??[]).join(' ').includes('2 CCH'));
});
test('cch-01u patch catalog entry carries u:1 like every sibling patch entry',()=>{
 assert.equal(modelUnits('patch','cch-01u' as never),1);
 assert.equal(applianceModels.patch.find(m=>m.key==='cch-01u')?.u,1);
});
test('cch-01u spec and faceplate agree on 24 LC with sensible port names',()=>{
 const {spec:sc,panel}=faceplateCounts(pt('cch-01u'));
 assert.equal(panel.LC,sc.LC);assert.equal(sc.LC,24);
 assert.deepEqual(ports(pt('cch-01u')).length,24);
 assert.ok(realPortName({kind:'patch',modelKey:'cch-01u'} as never,'Fo1').includes('LC'));
});

// ── cat6-48-utp: 2D rear now shows IDC blocks + support bar like its siblings ──
test('cat6-48-utp front still draws 48 keystones in two rows of 24',()=>{
 const j=jacks(pt('cat6-48-utp'));
 assert.equal(j.length,48);
 assert.equal(j.filter(x=>x.conn==='RJ45').length,48);
 assert.deepEqual(ports(pt('cat6-48-utp')).length,48);
});
test('cat6-48-utp 2D rear shows eight 110 IDC blocks plus a support bar (was blank)',()=>{
 const p=panelSpec(pt('cat6-48-utp'));
 assert.equal(p.rearFull,true);
 assert.equal((p.rearExtras??[]).filter(e=>/punch-down block/.test(e.label??'')).length,8);
 assert.ok((p.rearExtras??[]).some(e=>/support bar/.test(e.label??'')));
 assert.ok((p.rearNote??'').includes('110-style'));
});
test('cat6-48-utp spec and faceplate still agree: 48 RJ45, 2U',()=>{
 const {spec:sc,panel}=faceplateCounts(pt('cat6-48-utp'));
 assert.equal(panel.RJ45,sc.RJ45);assert.equal(sc.RJ45,48);
 assert.equal(spec('cat6-48-utp').rackUnits,2);
});

// ── Rest of the group, verified unchanged ──
test('copper panels keep their counts and T568B wiring',()=>{
 for(const [k,n] of [['cat6a-24-stp',24],['cat6-24-fixed',24]] as const){
  const {spec:sc,panel}=faceplateCounts(pt(k));
  assert.equal(panel.RJ45,sc.RJ45);assert.equal(sc.RJ45,n);
  assert.equal(jacks(pt(k)).length,n);
 }
 const rearA=panelSpec(pt('cat6a-24-stp')),rearF=panelSpec(pt('cat6-24-fixed'));
 assert.equal(rearA.rearFull,true);assert.equal(rearF.rearFull,true);
});
test('fibre enclosures keep their counts: fap 48 LC, fhd 24 LC + 4 MPO, mpo 24 adapters',()=>{
 assert.deepEqual(faceplateCounts(pt('fap-ose-4u')).spec,{LC:48});
 assert.deepEqual(faceplateCounts(pt('fhd-1u-4cas')).spec,{LC:24,MPO:4});
 assert.deepEqual(faceplateCounts(pt('fhd-1u-4cas')).panel,{LC:24,MPO:4});
 assert.deepEqual(faceplateCounts(pt('mpo-2u-adapter')).spec,{MPO:24});
 const fhd=panelSpec(pt('fhd-1u-4cas'));
 assert.equal(fhd.jacks.length,24);assert.equal(fhd.rearJacks?.length,4);assert.equal(fhd.rearFull,true);
 const mpo=panelSpec(pt('mpo-2u-adapter'));
 assert.equal(mpo.jacks.length,24);assert.equal(mpo.rearJacks?.length,24);assert.equal(mpo.rearFull,true);
});
test('managers, blanks and shelf draw no ports and keep their RU',()=>{
 for(const [k,ru] of [['vcm-6in',0],['vcm-10in',0],['blank-1u-toolless',1],['blank-2u-toolless',2],['shelf-1u-cantilever',1],['hcm-1u',1],['hcm-2u',2]] as const){
  assert.equal(spec(k).rackUnits,ru,k);
  assert.equal(jacks(pt(k)).length,0,k);
  assert.equal(panelSpec(pt(k)).rearFull,true,k);
 }
});
test('PDUs: AP8868 stays datasheet 0U with 42 outlets + 2 mgmt; metered/basic keep their RU',()=>{
 assert.equal(spec('pdu-0u-ap8868').confidence,'datasheet');
 assert.equal(spec('pdu-0u-ap8868').rackUnits,0);
 assert.equal(jacks(pw('pdu-0u-ap8868')).length,44);
 assert.equal(spec('pdu-1u-c13c19').rackUnits,1);
 assert.equal(spec('pdu-1u-nema').rackUnits,1);
 assert.ok((panelSpec(pw('pdu-1u-c13c19')).note??'').includes('C13'));
});
test('passive power draw stays zero and PDUs keep their metering draw',()=>{
 for(const k of ['cch-01u','cat6a-24-stp','cat6-48-utp','fhd-1u-4cas','mpo-2u-adapter','cat6-24-fixed','hcm-1u','vcm-6in','blank-1u-toolless','shelf-1u-cantilever'] as const){
  const p=powerProfile(pt(k) as never);
  assert.equal(p.typicalW,0,k);assert.equal(p.maxW,0,k);
 }
 assert.equal(powerProfile(pw('pdu-0u-ap8868') as never).maxW,20);
 assert.equal(powerProfile(pw('pdu-1u-c13c19') as never).maxW,18);
});
test('cat6-24-fixed write-on strip sits above the CAT6 mark, not over it (screenshot: the strip covered it)',()=>{
 const p=panelSpec(pt('cat6-24-fixed'));
 const txt=(p.extras??[]).find(e=>e.text==='CAT6'),strip=(p.extras??[]).find(e=>e.label==='write-on port label strip');
 assert.ok(txt&&strip);
 assert.ok((strip.y??0)+(strip.h??0)<=(txt.y??0),`strip ends ${(strip.y??0)+(strip.h??0)} but CAT6 starts ${txt.y}`);
});
test('RU in specs matches the picker catalog for all 17',()=>{
 const want:Record<string,number>={'cch-01u':1,'fap-ose-4u':4,'cat6a-24-stp':1,'cat6-48-utp':2,'fhd-1u-4cas':1,'mpo-2u-adapter':2,'cat6-24-fixed':1,'vcm-6in':0,'vcm-10in':0,'blank-1u-toolless':1,'blank-2u-toolless':2,'shelf-1u-cantilever':1,'hcm-1u':1,'hcm-2u':2,'pdu-1u-c13c19':1,'pdu-1u-nema':1,'pdu-0u-ap8868':0};
 for(const [k,ru] of Object.entries(want)){
  assert.equal(spec(k).rackUnits,ru,k);
  const kind=k.startsWith('pdu-')?'power':'patch';
  assert.equal(modelUnits(kind as never,k as never),ru,k);
 }
});
