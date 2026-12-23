/* Daily device-quality run 2026-12-22 (Day 5 arista-fixed-dc): lock the fixed faceplate facts and the spec/panel port agreement for all 9 devices. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {SPECS} from '../src/specs/index.ts';
import {panelSpec} from '../src/panels.ts';
const IDS=['arista-7050cx3-32s','arista-7050sx3-48yc8','arista-7280sr3-48yc8','arista-7280cr3a-32d4','arista-7060x6-64pe','arista-7050dx4-32s','arista-7050cx4-24d8','arista-7060dx4-32','arista-7010tx-48'] as const;
const dataJacks=(id:string)=>panelSpec({kind:'switch',modelKey:id}).jacks.filter(j=>j.conn!=='management'&&j.conn!=='USB'&&j.type!=='blank'&&j.type!=='usb');
test('7280CR3-32D4 faceplate names QSFP28 and cites the 7280R3 datasheet, the sheet that lists it',()=>{
 const s=panelSpec({kind:'switch',modelKey:'arista-7280cr3a-32d4'});
 assert.match(s.model,/QSFP28/,'model names the 100G cage');assert.doesNotMatch(s.model,/QSFP \+/,'no bare-QSFP label remains');
 assert.match(s.note??'',/QSFP28/,'note names the 100G cage');assert.match(s.note??'',/7280R3 datasheet/,'the 7280R3A sheet never mentions the 32D4');
 assert.match((SPECS['arista-7280cr3a-32d4'].source as {url:string}).url,/7280R3-Data-Sheet\.pdf$/);
});
test('every arista-fixed-dc data-port count matches its spec ports',()=>{
 for(const id of IDS){
  const spec=SPECS[id],want=(spec.ports??[]).reduce((n,p)=>n+p.count,0),got=dataJacks(id).length;
  assert.equal(got,want,`${id}: panel data jacks (${got}) match spec ports (${want})`);
 }
});
test('every arista-fixed-dc connector family matches its spec',()=>{
 for(const id of IDS){
  const specConns=new Set((SPECS[id].ports??[]).map(p=>p.connector)),gotConns=new Set(dataJacks(id).map(j=>j.conn));
  for(const c of gotConns)assert.ok(specConns.has(c as never),`${id}: panel conn ${c} is in the spec (${[...specConns].join(',')})`);
 }
});
