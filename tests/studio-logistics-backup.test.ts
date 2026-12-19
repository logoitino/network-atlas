import assert from 'node:assert/strict';
import {test} from 'node:test';
import {logisticsBackup,restoreLogisticsBackup} from '../src/ui/studio/constructionBackup.ts';
import {type LogisticsPlan} from '../src/ui/studio/logistics.ts';
const plan:LogisticsPlan={receiving:[{item:'Cable',category:'cabling',unit:'m',ordered:null,received:0}],work:[{id:1,kind:'risk',title:'Clear staging',owner:'A',location:'Dock',neededBy:'2027-02-28',status:'blocked',blockers:'=text, not formula'}]};
test('copy and restore exact receiving counts, date and work, including confirmed zero versus unknown',()=>assert.deepEqual(restoreLogisticsBackup(logisticsBackup(plan)),plan));
test('register at the documented limit with escaped text can be restored',()=>{
 const max={...plan,work:Array.from({length:400},(_,i)=>({...plan.work[0],id:i+1,title:'\\'.repeat(160),owner:'\\'.repeat(100),location:'\\'.repeat(160),blockers:'\u0001'.repeat(640)}))};
 assert.deepEqual(restoreLogisticsBackup(logisticsBackup(max)),max);
});
test('invalid quantities, impossible dates, alien status and duplicate IDs cannot replace a register',()=>{
 for(const patch of [{neededBy:'2027-02-29'},{status:'constructor'},{kind:'__proto__'}])assert.throws(()=>restoreLogisticsBackup(logisticsBackup({...plan,work:[{...plan.work[0],...patch} as LogisticsPlan['work'][number]]})),/Invalid work/);
 assert.throws(()=>restoreLogisticsBackup(logisticsBackup({...plan,work:[plan.work[0],plan.work[0]]})),/Invalid work/);
 assert.throws(()=>restoreLogisticsBackup(logisticsBackup({...plan,receiving:[{...plan.receiving[0],ordered:-1}]})),/Invalid receiving/);
});
