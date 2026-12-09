/* v46: tactile springs, link-negotiation timing and UI sounds (off by default). */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {clickSpring,settleSpring,negotiationMs,tactileTick,tactileActive,seatPlug,tactileClear} from '../src/graphics/tactile.ts';
import {uiSoundsOn,uiSound,soundLog} from '../src/graphics/sounds.ts';
import * as T from 'three';

test('v46 springs: the seat "click" overshoots slightly and settles; the rack settle is soft; both start at 0 and end at 1',()=>{
 let peak=0;for(let t=0;t<.5;t+=1/240)peak=Math.max(peak,clickSpring(t));
 assert.ok(peak>1.01&&peak<1.12,`click overshoot ${peak}`);assert.ok(Math.abs(clickSpring(.32)-1)<.03,'click settles within its 320 ms tween');
 assert.equal(clickSpring(0),0);assert.equal(settleSpring(0),0);assert.ok(Math.abs(settleSpring(.5)-1)<.03,'settle within 500 ms');
});
test('v46 link negotiation timing per medium: copper auto-negotiation ≈ 2.6 s (10GBASE-T 3 s), optics ≈ 1.1 s, DAC ≈ 0.8 s',()=>{
 assert.equal(negotiationMs('cat6-ethernet',1000),2600);assert.equal(negotiationMs('cat6a-ethernet',10000),3000);
 assert.equal(negotiationMs('om4-lc-lc'),1100);assert.equal(negotiationMs('qsfp28-dac-1m'),800);
});
test('v46 tweens: a seated plug animates then rests exactly at its cage; sounds are logged but silent by default',()=>{
 const g=new T.Group(),plug=new T.Group();g.add(plug);plug.position.set(1,2,3);
 seatPlug(plug,new T.Vector3(0,0,1),.05,'optic');assert.ok(tactileActive());
 const t0=performance.now();tactileTick(t0+40);assert.ok(plug.position.z>3,'still sliding in');tactileTick(t0+400);
 assert.deepEqual(plug.position.toArray(),[1,2,3]);tactileClear();
 assert.equal(uiSoundsOn(),false,'UI sounds are off by default');uiSound('error');assert.equal(soundLog.at(-1),'error');
});
