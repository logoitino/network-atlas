import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chassis,disposeGroup} from '../src/chassis.ts';
import {references,type Reference} from '../src/references.ts';
import {starter,parseBoard} from '../src/board.ts';
test('actual mesh contains each documented port group and FRU count',()=>{for(const [id,s] of Object.entries(references)){const model=chassis(id as Reference);try{const count=(prefix:string)=>model.children.filter(x=>x.name.startsWith(prefix)).length;assert.equal(count('SFP28 cage'),s.sfp);assert.equal(count('QSFP28 cage'),s.qsfp);assert.equal(count('Fan tray'),s.fans);assert.equal(count('PSU bay'),s.psus);assert.ok(model.getObjectByName('rear panel'));assert.ok(model.getObjectByName('front panel'));}finally{disposeGroup(model);}}});
test('chassis references survive import without changing the training ports; reject invalid refs',()=>{const b=starter();b.devices[1].reference='qfx5120-48y';assert.deepEqual(parseBoard(JSON.stringify(b)),b);b.devices[0].reference='nexus-93180yc-fx3';assert.throws(()=>parseBoard(JSON.stringify(b)),/Unsupported chassis reference/);});
