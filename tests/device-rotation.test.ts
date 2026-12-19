import assert from 'node:assert/strict';
import test from 'node:test';
import {SPECS,specByKey} from '../src/specs/index.ts';
import {applianceModels} from '../src/references.ts';
import {DEVICE_GROUPS,ROTATION_START,denverDate,groupForDate} from '../src/deviceRotation.ts';

test('every catalog device and selectable model is in exactly one quality group',()=>{
 const seen=new Map<string,string>();
 for(const g of DEVICE_GROUPS)for(const k of g.devices){assert.ok(!seen.has(k),`${k} is in ${seen.get(k)} and ${g.id}`);seen.set(k,g.id);}
 const missing=Object.keys(SPECS).filter(k=>!seen.has(k)),unknown=[...seen.keys()].filter(k=>!Object.hasOwn(SPECS,k));
 assert.deepEqual(missing,[],'assign new devices to a group');assert.deepEqual(unknown,[],'remove deleted devices from the rotation');
 const grouped=new Set([...seen.keys()].map(k=>SPECS[k]));
 for(const m of Object.values(applianceModels).flat())assert.ok(grouped.has(specByKey(m.key)!),`selectable model ${m.key} has no group`);
 assert.equal(new Set(DEVICE_GROUPS.map(g=>g.id)).size,DEVICE_GROUPS.length);
 for(const g of DEVICE_GROUPS)assert.ok(g.devices.length>0&&g.devices.length<=17,`${g.id} fits one daily run`);
});

test('the daily group comes from the Denver calendar date and cycles',()=>{
 const n=DEVICE_GROUPS.length;
 assert.equal(groupForDate(ROTATION_START).group.id,'cisco-campus-access');
 assert.equal(groupForDate('2026-12-19').day,2);
 const last=groupForDate('2026-12-31');assert.equal(last.index,n-1);assert.equal(last.cycle,1);
 const wrap=groupForDate('2027-01-01');assert.equal(wrap.index,0);assert.equal(wrap.cycle,2);
 assert.equal(groupForDate('2026-12-17').index,n-1,'dates before the start still map into the cycle');
 // 1 AM Mountain on Dec 18 is still Dec 18 in Denver while UTC is already Dec 18 08:00; 10 PM Dec 18 is Dec 19 UTC.
 assert.equal(denverDate(new Date('2026-12-18T08:00:00Z')),'2026-12-18');
 assert.equal(denverDate(new Date('2026-12-19T05:00:00Z')),'2026-12-18');
 assert.throws(()=>groupForDate('12/18/2026'));
});
