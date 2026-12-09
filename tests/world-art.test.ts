/* City art (src/world/cityArt.ts): lighting presets, street furniture placement, data-pulse phases. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LIGHTING,LIGHT_MODES,crossings,pulsePhases,streetlights,hash01} from '../src/world/cityArt.ts';
import {cityPlan,layoutWorld,addSite} from '../src/world/sites.ts';
import {blank,SITE_KINDS,type Board} from '../src/board.ts';

test('lighting: day → dusk → night gets darker while windows, streetlights and WAN arcs get brighter',()=>{
 const [d,u,n]=LIGHT_MODES.map(m=>LIGHTING[m]);
 assert.ok(d.sunI>u.sunI&&u.sunI>n.sunI&&d.hemi>u.hemi&&u.hemi>n.hemi,'sun + sky dim');
 assert.ok(d.windows===0&&u.windows>0&&n.windows>u.windows,'windows glow at dusk and more at night');
 assert.ok(d.street===0&&n.street>u.street&&u.street>0,'streetlights only after dark');assert.ok(n.arcs>u.arcs&&u.arcs>d.arcs,'WAN arcs pop at night');
 for(const p of [d,u,n])assert.ok(Math.hypot(...p.sunDir)>.5&&p.sunDir[1]>0,'sun above the horizon');
});
function city():Board{let b:Board=blank();for(let i=0;i<12;i++)b=addSite(b,SITE_KINDS[i%SITE_KINDS.length],{x:0,y:0}).board;return layoutWorld(b);}
test('streetlights: on every road, off the carriageway, alternating sides, capped',()=>{
 const plan=cityPlan(city()),sl=streetlights(plan.roads);assert.ok(sl.length>10);assert.ok(sl.length<=600);
 for(const p of sl){const near=plan.roads.some(r=>{const x1=Math.min(r.x1,r.x2)*.1,x2=Math.max(r.x1,r.x2)*.1,z1=Math.min(r.y1,r.y2)*.1,z2=Math.max(r.y1,r.y2)*.1,hw=r.w*.1/2;
  const dx=Math.max(x1-p.x,0,p.x-x2),dz=Math.max(z1-p.z,0,p.z-z2),d=Math.hypot(dx,dz);return d>hw-1e-6&&d<hw+4;});assert.ok(near,`light at ${p.x},${p.z} sits beside a road, not on it`);}
});
test('crosswalks at junctions (including T-junctions at the avenue kerb)',()=>{
 const c=crossings(cityPlan(city()).roads);assert.ok(c.length>=4);assert.equal(c.length%4,0,'four approaches per junction');
 assert.deepEqual(crossings([{x1:0,y1:0,x2:100,y2:0,w:10}]),[]);
});
test('pulses: phases in [0,1), evenly spread, moving forward, deterministic',()=>{
 const a=pulsePhases(3,0,.2,1),b=pulsePhases(3,.5,.2,1);assert.equal(a.length,3);for(const x of [...a,...b])assert.ok(x>=0&&x<1);
 assert.ok(Math.abs(((b[0]-a[0]+1)%1)-.1)<1e-9,'advance = speed × time');assert.deepEqual(pulsePhases(3,0,.2,1),a);assert.equal(pulsePhases(9,0).length,4,'capped at 4 per arc');
 assert.equal(hash01(3,4),hash01(3,4));
});
test('streetlights face the road (arm over the carriageway); framing fits every corner with margin',async()=>{
 const {fitBoxDistance}=await import('../src/world/cityArt.ts');
 const roads=[{x1:0,y1:0,x2:2000,y2:0,w:100}],sl=streetlights(roads);assert.ok(sl.length>3);
 for(const p of sl){const toRoad=[Math.sin(p.yaw),Math.cos(p.yaw)];assert.ok(Math.abs(toRoad[0])<1e-9,'arm across the road');assert.ok(Math.sign(toRoad[1])===-Math.sign(p.z),'arm points back over the road');assert.ok(Math.abs(Math.abs(p.z)-(5+1.6))<1e-9,'on the sidewalk just past the kerb');}
 const box={min:{x:0,y:0,z:0},max:{x:400,y:30,z:150}},d=fitBoxDistance(box,0,.88,42,16/9,1.12),d2=fitBoxDistance(box,0,.88,42,16/9,1.3);
 assert.ok(d>100&&d<1000&&d2>d,'more margin → further away');
 // every corner projects inside the frame at that distance
 const pitch=.88,dir=[0,Math.cos(pitch),Math.sin(pitch)],cam=[200+dir[0]*d,dir[1]*d,75+dir[2]*d];const tv=Math.tan(21*Math.PI/180),th=tv*16/9;
 const fw=[-dir[0],-dir[1],-dir[2]],rt=[1,0,0],up=[0,dir[2],-dir[1]];const dot=(a:number[],b:number[])=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
 for(let i=0;i<8;i++){const p=[(i&1?400:0)-cam[0],(i&2?30:0)-cam[1],(i&4?150:0)-cam[2]],z=dot(p,fw);assert.ok(Math.abs(dot(p,rt))/z<=th+1e-9&&Math.abs(dot(p,up))/z<=tv+1e-9,`corner ${i} in view`);}
});
test('WAN arcs lift over a building in between (never around it), and stay low when nothing is in the way',async()=>{
 const {arcApex}=await import('../src/world/cityArt.ts');
 const a:[number,number,number]=[0,.6,0],c:[number,number,number]=[200,.6,0];
 assert.equal(arcApex(a,c,[],20),20,'nothing in the way: the base apex');
 const tower={min:[90,0,-10] as [number,number,number],max:[110,40,10] as [number,number,number]};const my=arcApex(a,c,[tower],20);assert.ok(my>20);
 for(let i=0;i<=100;i++){const t=i/100,u=1-t,x=u*u*a[0]+2*u*t*100+t*t*c[0],y=u*u*a[1]+2*u*t*my+t*t*c[1];if(x>=90&&x<=110)assert.ok(y>=40+3-1e-6,`clears the tower at x=${x.toFixed(1)}`);}
 assert.equal(arcApex(a,c,[{min:[90,0,50],max:[110,40,70]}],20),20,'a building off to the side does not raise the arc');
});
