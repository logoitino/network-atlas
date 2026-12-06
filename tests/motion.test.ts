import {test} from 'node:test';
import assert from 'node:assert/strict';
import {springAt,springDuration,SPRING,FrameBudget,ease,springCss} from '../src/motion/index.ts';
import {catenary,cableMech,negotiationMs,heldCablePath} from '../src/motion/cable.ts';

test('springs start at 0, settle at 1, and never overshoot (critically damped snaps, v32)', ()=>{
 for(const c of Object.values(SPRING)){assert.equal(springAt(c,0),0);assert.ok(Math.abs(springAt(c,springDuration(c))-1)<.01);}
 for(const c of Object.values(SPRING)){const peak=Math.max(...Array.from({length:400},(_,i)=>springAt(c,i/400)));assert.ok(peak<=1.005,`overshoot ${peak}`);}
 assert.ok(springDuration(SPRING.settle)>=.18&&springDuration(SPRING.settle)<=.3,`settle ${springDuration(SPRING.settle)}`);
 assert.match(springCss(SPRING.snappy),/^linear\(0, /);
 assert.equal(ease.outCubic(1),1);
});

test('catenary passes through both ends, hangs below the chord, and keeps its arc length', ()=>{
 for(const [x1,y1,x2,y2] of [[0,0,200,0],[0,0,200,60],[300,40,0,-30]]){
  const L=Math.hypot(x2-x1,y2-y1)*1.2,p=catenary(x1,y1,x2,y2,L,200);
  assert.ok(Math.hypot(p[0][0]-x1,p[0][1]-y1)<.01);assert.ok(Math.hypot(p.at(-1)![0]-x2,p.at(-1)![1]-y2)<.6);
  let len=0;for(let i=1;i<p.length;i++)len+=Math.hypot(p[i][0]-p[i-1][0],p[i][1]-p[i-1][1]);
  assert.ok(Math.abs(len-L)/L<.02,`length ${len} vs ${L}`);
  const mid=p[100];assert.ok(mid[1]>(y1+y2)/2,'sags under gravity');
 }
});

test('cable mechanics: fibre is floppy and thin, DAC stiff and thick, connectors per family', ()=>{
 assert.equal(cableMech('om4-lc-lc').connector,'lc-duplex');assert.equal(cableMech('os2-sc-apc').connector,'sc-apc');
 assert.equal(cableMech('mpo12-om4').connector,'mpo');assert.equal(cableMech('qsfp28-dac').connector,'qsfp-dac');
 assert.equal(cableMech('pwr-c19-c20').connector,'c19');assert.equal(cableMech('console-rollover').connector,'console-rj45');
 assert.ok(cableMech('sfp28-dac').stiffness>cableMech('cat6-ethernet').stiffness&&cableMech('cat6-ethernet').stiffness>cableMech('om4-lc-lc').stiffness);
 assert.ok(cableMech('qsfp28-dac').diameterMm>cableMech('om4-lc-lc').diameterMm);
 const f=heldCablePath('om4-lc-lc',[0,0],[300,0]),d=heldCablePath('qsfp28-dac',[0,0],[300,0]);
 assert.ok(f.sag>d.sag,`fibre sag ${f.sag} > DAC sag ${d.sag}`);assert.ok(d.width>f.width);
 assert.ok(negotiationMs('cat6-ethernet')>=2000&&negotiationMs('cat6-ethernet')<=3000);
 assert.equal(negotiationMs('om4-lc-lc'),1000);assert.equal(negotiationMs('sfp28-dac'),500);assert.equal(negotiationMs('pwr-c13-c14'),0);
});

test('frame budget reports median and degrades quality when frames run long', ()=>{
 const b=new FrameBudget(10);for(let i=0;i<10;i++)b.push(8);assert.equal(b.quality(),1);
 for(let i=0;i<10;i++)b.push(40);assert.equal(b.median(),40);assert.equal(b.quality(),0);
});
