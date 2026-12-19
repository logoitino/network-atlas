import assert from 'node:assert/strict';
import test from 'node:test';
import {clearRecentWork,pruneWork,recentWork,rememberWork,subscribeWork,workLabel} from '../src/ui/recentWork.ts';

test('recent work keeps separate panels on the same device, deduplicates, bounds and prunes targets',()=>{
 clearRecentWork();
 const sw={generation:1,view:'network',device:'sw1',name:'SW1'} as const;
 let notifications=0;const off=subscribeWork(()=>notifications++);
 try{
  rememberWork({...sw,pane:'cli'});rememberWork({...sw,pane:'config'});rememberWork({...sw,pane:'cli'});
  assert.deepEqual(recentWork().map(workLabel),['CLI · SW1','Config · SW1']);
  rememberWork({...sw,pane:'cli'});assert.equal(notifications,3);
  rememberWork({...sw,pane:'physical',port:'Cu1'});
  for(let i=0;i<7;i++)rememberWork({...sw,device:`r${i}`,name:`Router ${i}`,pane:'cli'});
  assert.equal(recentWork().length,5);
  pruneWork(x=>x.device==='r6');assert.equal(recentWork().length,1);
  clearRecentWork();assert.deepEqual(recentWork(),[]);
 }finally{off();clearRecentWork();}
});
