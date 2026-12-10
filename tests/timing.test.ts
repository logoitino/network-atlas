import {readFileSync} from 'node:fs';import test from 'node:test';import assert from 'node:assert/strict';
import {budget,budgetWith} from './timing.ts';
test('strict by default: budget is the plain bound',()=>{
 assert.equal(budgetWith(30,undefined),30);
 if(process.env.ATLAS_TIME_SCALE===undefined)assert.equal(budget(30),30);});
test('ATLAS_TIME_SCALE scales every bound; junk, zero and negatives are ignored',()=>{
 assert.equal(budgetWith(30,'3'),90);assert.equal(budgetWith(30,'0.5'),15);
 for(const j of ['abc','','0','-2',' '])assert.equal(budgetWith(30,j),30,JSON.stringify(j));});
/* why not os.loadavg(): on Ian's Mac it sits at 100–200 with the machine responsive (security agents' threads count as load), so a
   load-scaled budget sat at its cap on every run and quietly weakened every bound; a CPU-time probe can't see the contention either */
test('the budget does not read machine load',()=>{
 const src=readFileSync(new URL('./timing.ts',import.meta.url),'utf8').replace(/\/\*[\s\S]*?\*\//g,'');assert.doesNotMatch(src,/loadavg|cpus\(\)/);});
