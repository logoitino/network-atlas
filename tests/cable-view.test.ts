/* v40: 3D cable card view model + actions (src/cableView.ts). */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import './../src/cli/common.ts';
import {dev,board} from './enterprise-kit.ts';
import {plugCable} from '../src/liveGuide.ts';
import {cableView,applyCableAction} from '../src/cableView.ts';
import type {Board} from '../src/board.ts';

test('cable card: real port names, label, path, compatible types; label / type / re-plug / unplug actions',()=>{
 let b:Board=board([dev('switch','s','SW1','c9300-48p'),dev('switch','t','SW2','c9300-48p')]);
 const r=plugCable(b,{device:'s',port:'Cu1'},{device:'t',port:'Cu1'},'cat6-ethernet');assert.ok(r.board,r.reason);b=r.board!;const id=b.cables[0].id;
 const v=cableView(b,id)!;assert.match(v.ends[0].name,/^(Gi|GigabitEthernet)1\/0\/1$/);assert.equal(v.ends[1].deviceName,'SW2');assert.ok(v.types[0]==='cat6-ethernet'&&v.types.length>1);
 assert.ok(!/\b(Cu|Fo)\d+\b/.test(JSON.stringify([v.ends.map(e=>[e.name,e.short]),v.label,v.path,v.reason])),'no internal slot ids in visible text');assert.ok(v.lengthM>0);
 const L=applyCableAction(b,id,{kind:'label',label:'MDF-01:01 / IDF-02:01'});assert.equal(L.board!.cables[0].label,'MDF-01:01 / IDF-02:01');
 const bad=applyCableAction(b,id,{kind:'type',type:'om4-lc-lc'});assert.ok(!bad.board&&/does not fit/.test(bad.reason),bad.reason);
 const occ=plugCable(b,{device:'s',port:'Cu2'},{device:'t',port:'Cu3'},'cat6-ethernet').board!;
 assert.match(applyCableAction(occ,id,{kind:'replug',end:'b',to:{device:'t',port:'Cu3'}}).reason,/already has a cable/);
 const mv=applyCableAction(occ,id,{kind:'replug',end:'b',to:{device:'t',port:'Cu4'}});assert.ok(mv.board,mv.reason);const moved=mv.board!.cables.find(c=>c.id===id)!;
 assert.deepEqual(moved.b,{device:'t',port:'Cu4'});assert.deepEqual(moved.a,{device:'s',port:'Cu1'});
 const un=applyCableAction(b,id,{kind:'unplug',end:'a'});assert.equal(un.board!.cables.length,0);assert.deepEqual(un.held,{device:'t',port:'Cu1'});
});
