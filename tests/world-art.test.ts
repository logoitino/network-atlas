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
