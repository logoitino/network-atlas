/* v46: one spring for every World camera move (zoom.ts) and the guided-tour hook registry (tour.ts). */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WORLD_MOTION,WORLD_SPRING,worldEase} from '../src/world/zoom.ts';
import {registerTourHost,tour,type TourHost} from '../src/world/tour.ts';

test('world spring: critically damped curve — starts at rest, monotonic, never overshoots, ends exactly at 1',()=>{
 assert.equal(WORLD_SPRING.damping,2*Math.sqrt(WORLD_SPRING.stiffness*WORLD_SPRING.mass),'critical damping');
 assert.equal(worldEase(0),0);assert.equal(worldEase(1),1);let prev=0;
 for(let i=1;i<=200;i++){const v=worldEase(i/200);assert.ok(v>=prev-1e-12&&v<=1,'monotonic, no overshoot');prev=v;}
 assert.ok(worldEase(.02)<.02,'soft start (zero initial velocity)');assert.ok(worldEase(.5)>.85,'most of the travel in the first half (long gentle settle)');
 assert.ok(WORLD_MOTION.glide>600&&WORLD_MOTION.glide<1200,`glide ${WORLD_MOTION.glide} ms from the spring's own settle time`);assert.ok(WORLD_MOTION.step<WORLD_MOTION.glide);
});

const host=(name:string,vis=true,log:string[]=[]):TourHost=>({name,visible:()=>vis,clear:()=>log.push(name+':clear'),
 focusDevice:async id=>{log.push(`${name}:device:${id}`);return {ok:true};},focusBuilding:async id=>{log.push(`${name}:building:${id}`);return {ok:true};},focusPath:async ids=>{log.push(`${name}:path:${ids.join('>')}`);return {ok:ids.length>1};}});
test('tour: the newest visible view serves the call; hidden views are skipped; clear reaches all',async()=>{
 const log:string[]=[];const a=registerTourHost(host('map2d',true,log)),b=registerTourHost(host('city3d',false,log));
 assert.deepEqual(await tour.focusDevice('sw1'),{ok:true,host:'map2d'},'3D is hidden → 2D serves');
 const c=registerTourHost(host('city3d-visible',true,log));assert.equal((await tour.focusBuilding('dc')).host,'city3d-visible');
 assert.equal((await tour.focusPath(['a','b','c'])).ok,true);tour.clear();assert.equal(log.filter(x=>x.endsWith(':clear')).length,3);
 a();b();c();assert.deepEqual(tour.hosts(),[]);
});
test('tour: a call made before any view is open waits for one to mount, or explains why it cannot run',async()=>{
 const p=tour.focusDevice('r1',{timeoutMs:500});setTimeout(()=>{off=registerTourHost(host('late'));},50);let off=()=>{};
 assert.deepEqual(await p,{ok:true,host:'late'});off();
 const r=await tour.focusBuilding('x',{timeoutMs:60});assert.equal(r.ok,false);assert.match(r.reason!,/No map or 3D view/);
});
