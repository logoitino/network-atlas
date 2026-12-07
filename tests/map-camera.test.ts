/* v36: 2D map camera maths — cursor-anchored zoom, compositor transform, wheel intent, tier hysteresis. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {letterbox,liveTransform,panBy,tierOf,toMap,wheelIntent,zoomAt} from '../src/motion/mapCamera.ts';

const B={W:1200,H:600,baseW:1120,baseH:520};
const scr=(c:{x:number;y:number;zoom:number},mx:number,my:number)=>{const l=letterbox(c,B);return [l.ox+(mx-c.x)*l.k,l.oy+(my-c.y)*l.k];};

test('zoomAt keeps the map point under the pointer fixed (letterboxed viewBox)',()=>{
 const c={x:-40,y:30,zoom:.8};for(const [px,py] of [[100,80],[900,500],[600,300]] as const){
  const m=toMap(c,B,px,py);for(const f of [1.16,.86,2,.5]){const n=zoomAt(c,B,f,px,py,.06,6);const [sx,sy]=scr(n,m[0],m[1]);assert.ok(Math.hypot(sx-px,sy-py)<1e-6,`f=${f} drift ${sx-px},${sy-py}`);assert.ok(Math.abs(n.zoom-c.zoom*f)<1e-9);}}
 assert.equal(zoomAt({x:0,y:0,zoom:6},B,2,10,10,.16,6).zoom,6,'clamped at max');
});

test('liveTransform paints camera B from the pixels of camera A exactly',()=>{
 const a={x:-40,y:30,zoom:.8},b=zoomAt(panBy(a,B,120,-40),B,1.7,300,200,.06,6),t=liveTransform(a,b,B);
 for(const [mx,my] of [[0,0],[400,200],[-100,500]] as const){const [ax,ay]=scr(a,mx,my),[bx,by]=scr(b,mx,my);assert.ok(Math.abs(t.s*ax+t.tx-bx)<1e-6&&Math.abs(t.s*ay+t.ty-by)<1e-6);}
});

test('wheel intent: notches and pinch zoom proportionally, sideways / trackpad scroll pans',()=>{
 const z=(e:Parameters<typeof wheelIntent>[0])=>{const r=wheelIntent(e);return r.kind==='zoom'?r.f:NaN;};
 assert.ok(Math.abs(z({deltaX:0,deltaY:-100,deltaMode:0,ctrlKey:false})-Math.exp(.15))<1e-9,'mouse notch ×1.16');
 assert.ok(Math.abs(z({deltaX:0,deltaY:-2,deltaMode:0,ctrlKey:true})-Math.exp(.02))<1e-9,'pinch tracks the fingers');
 assert.ok(Math.abs(z({deltaX:0,deltaY:-3,deltaMode:1,ctrlKey:false})-Math.exp(48*.0015))<1e-9,'line mode ×16');
 assert.equal(z({deltaX:0,deltaY:-5000,deltaMode:0,ctrlKey:true}),2,'clamped per event');
 assert.equal(wheelIntent({deltaX:60,deltaY:0,deltaMode:0,ctrlKey:false}).kind,'pan','sideways swipe pans');
 assert.equal(wheelIntent({deltaX:0,deltaY:4.5,deltaMode:0,ctrlKey:false}).kind,'pan','two-finger scroll pans');
});

test('zoom tiers switch with hysteresis',()=>{
 const cuts=[1.15,2.4];let t=tierOf(1,undefined,cuts);assert.equal(t,0);
 t=tierOf(1.17,t,cuts);assert.equal(t,0,'just past the cut: stays');t=tierOf(1.25,t,cuts);assert.equal(t,1);
 t=tierOf(1.12,t,cuts);assert.equal(t,1,'just under: stays');t=tierOf(1.0,t,cuts);assert.equal(t,0);
});
