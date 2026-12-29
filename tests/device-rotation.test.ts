import assert from 'node:assert/strict';
import test from 'node:test';
import {SPECS,specByKey} from '../src/specs/index.ts';
import {applianceModels} from '../src/references.ts';
import {DEVICE_GROUPS,EXAM_SLOTS,LEARN_SLOTS,MODULE_SLOTS,ROTATION,ROTATION_START,denverDate,groupForDate} from '../src/deviceRotation.ts';
import {EXERCISES} from '../src/exercises/index.ts';
import {EXAM_TRACKS} from '../src/learn/examCenter.ts';
import {OPTIC_TYPES} from '../src/opticsCatalog.ts';
import {MODULE_BAYS} from '../src/panels.ts';
import {examGaps,moduleGaps} from '../scripts/rotation.ts';
import {ALL_UNITS,CHECKS,fingerprint,readLedger,reopen,sign,stateOf,unitKind,unitsOf,workFor,type Ledger} from '../scripts/perfected.ts';

test('every catalog device and selectable model is in exactly one quality group',()=>{
 const seen=new Map<string,string>();
 for(const g of ROTATION)for(const k of g.devices){assert.ok(!seen.has(k),`${k} is in ${seen.get(k)} and ${g.id}`);seen.set(k,g.id);}
 const missing=Object.keys(SPECS).filter(k=>!seen.has(k)),unknown=[...seen.keys()].filter(k=>!Object.hasOwn(SPECS,k));
 assert.deepEqual(missing,[],'assign new devices to a group');assert.deepEqual(unknown,[],'remove deleted devices from the rotation');
 const grouped=new Set([...seen.keys()].map(k=>SPECS[k]));
 for(const m of Object.values(applianceModels).flat())assert.ok(grouped.has(specByKey(m.key)!),`selectable model ${m.key} has no group`);
 assert.equal(new Set(ROTATION.map(g=>g.id)).size,ROTATION.length);
 for(const g of DEVICE_GROUPS)assert.ok(g.devices.length>0&&g.devices.length<=17,`${g.id} fits one daily run`);
});

test('the daily group comes from the Denver calendar date and cycles',()=>{
 const n=ROTATION.length;
 assert.equal(groupForDate(ROTATION_START).group.id,'cisco-campus-access');
 assert.equal(groupForDate('2026-12-19').day,2);
 assert.equal(groupForDate('2026-12-31').group.id,'cabling-rack-power','the first 14 days keep the dates they had');
 assert.deepEqual(['2027-01-01','2027-01-04'].map(d=>groupForDate(d).group.kind),['modules','modules']);
 assert.deepEqual(['2027-01-05','2027-01-10'].map(d=>groupForDate(d).group.id),['exam-ccna','exam-center']);
 assert.deepEqual(['2027-01-11','2027-01-16','2027-01-17'].map(d=>groupForDate(d).group.id),['learn-first-steps','learn-lessons','learn-ccna-v2']);
 const last=groupForDate('2027-01-17');assert.equal(last.index,n-1);assert.equal(last.cycle,1);
 const wrap=groupForDate('2027-01-18');assert.equal(wrap.index,0);assert.equal(wrap.cycle,2);
 assert.equal(groupForDate('2026-12-17').index,n-1,'dates before the start still map into the cycle');
 // 1 AM Mountain on Dec 18 is still Dec 18 in Denver while UTC is already Dec 18 08:00; 10 PM Dec 18 is Dec 19 UTC.
 assert.equal(denverDate(new Date('2026-12-18T08:00:00Z')),'2026-12-18');
 assert.equal(denverDate(new Date('2026-12-19T05:00:00Z')),'2026-12-18');
 assert.throws(()=>groupForDate('12/18/2026'));
});

test('module days cover every device that takes modules and every optic speed exactly once; the exam section covers every track',()=>{
 const hosts=MODULE_SLOTS.flatMap(s=>s.hosts),speeds=MODULE_SLOTS.flatMap(s=>s.speedsG),tracks=EXAM_SLOTS.map(s=>s.track);
 assert.equal(new Set(hosts).size,hosts.length);for(const h of hosts)assert.ok(SPECS[h],`${h} is a device in the app`);
 // fixed-uplink switches list no modules; anything with a bay, or a spec that lists modules, needs a module day
 const needs=new Set([...Object.keys(MODULE_BAYS),...Object.keys(SPECS).filter(k=>SPECS[k].uplinkModules?.length)]);
 assert.deepEqual([...needs].filter(k=>!hosts.includes(k)),[],'give this device a module day');
 assert.deepEqual([...speeds].sort((a,b)=>a-b),[...new Set(Object.values(OPTIC_TYPES).map(t=>t.speedG))].sort((a,b)=>a-b));
 assert.deepEqual([...tracks].sort(),[...EXAM_TRACKS.map(t=>t.id),'exam-center'].sort());
});
test('learning days cover every guided exercise exactly once, a few per day',()=>{
 const u=LEARN_SLOTS.flatMap(s=>s.units),e=u.filter(x=>x.startsWith('exercise:')).map(x=>x.slice(9));
 assert.deepEqual([...e].sort(),EXERCISES.map(x=>x.id).sort(),'give a new exercise a learning day');for(const s of LEARN_SLOTS)assert.ok(s.units.length<=14,s.id);
});
test('the run list is measured from the app: modules a spec lists but no bay takes, and questions short of the blueprint weight',()=>{
 const gaps=Object.fromEntries(moduleGaps(MODULE_SLOTS.flatMap(s=>s.hosts)).map(g=>[g.host,g]));
 for(const [host,bays] of Object.entries(MODULE_BAYS))for(const p of bays.flatMap(b=>b.options))assert.ok(gaps[host].seats.includes(p)&&!gaps[host].listedButNotSeatable.includes(p));
 assert.deepEqual(gaps['arista-7804r4'].listedButNotSeatable,[],'the same card under its spec name is not a gap');
 for(const t of EXAM_TRACKS){const g=examGaps(t.id);assert.equal(g.length,t.domains.length);assert.ok(g.every(d=>d.add>=0));}
});

const GO={date:'2027-01-01',commit:'1e6a4a3',checker:'GO round 1'},signed=(l:Ledger,u:string)=>sign(l,u,{...GO,checks:[...CHECKS[unitKind(u)]]});
test('a unit is perfected only with every check, the commit and an independent GO; what is open names a check and the evidence',()=>{
 const u='device:c9300-48p';assert.equal(stateOf(u,{}),'new');assert.equal(stateOf(u,signed({},u)),'perfected');
 assert.throws(()=>sign({},u,{...GO,checks:['truth']}),/faceplate/);assert.throws(()=>sign({},u,{...GO,checker:'NO-GO',checks:[...CHECKS.device]}));assert.throws(()=>sign({},u,{...GO,commit:'',checks:[...CHECKS.device]}));assert.throws(()=>signed({},'device:nope'));
 assert.equal(stateOf(u,reopen({},u,'2027-01-01',['truth: data sheet lists 3 fans, the app draws 2'])),'open');
 for(const p of [[],['could look nicer'],['truth: hm'],['polish: the colour could be a little warmer']])assert.throws(()=>reopen({},u,'2027-01-01',p));
});
test('a run works only on what is unfinished: finished units are left out, a finished day is skipped, and at the end nothing is left',()=>{
 let l:Ledger={};const [first,...rest]=unitsOf(ROTATION[0]);l=signed(l,first);
 const w=workFor(ROTATION_START,l)!;assert.equal(w.slot.id,ROTATION[0].id);assert.deepEqual(w.todo,rest);
 for(const u of rest)l=signed(l,u);const next=workFor(ROTATION_START,l)!;assert.equal(next.slot.id,ROTATION[1].id);assert.equal(next.skipped,1);
 for(const u of ALL_UNITS())if(!l[u])l=signed(l,u);assert.equal(workFor(ROTATION_START,l),undefined);
 const e=l[first];assert.ok(e.status==='perfected');assert.equal(stateOf(first,{...l,[first]:{...e,fingerprint:'0'}}),'changed','changed data is checked again');
});
test('the ledger is valid: known units, every check on a sign-off, and each unit has its own stable fingerprint',()=>{
 const all=ALL_UNITS(),l=readLedger();assert.equal(new Set(all).size,all.length);
 for(const [u,e] of Object.entries(l)){assert.ok(all.includes(u),u);if(e.status==='perfected')assert.deepEqual(e.checks,[...CHECKS[unitKind(u)]],u);else assert.ok(e.open.length,u);}
 for(const u of all)assert.equal(fingerprint(u),fingerprint(u),u);
 assert.notEqual(fingerprint('device:c9300-48p'),fingerprint('device:c9200-48p'));
});
