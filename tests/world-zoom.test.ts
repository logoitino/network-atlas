/* Semantic zoom (src/world/zoom.ts): reveal curve, level hysteresis, layer ordering, damping, focus, LOD budget,
   furnishing (devices placed by role, inside their site) and the city ↔ builder hand-off store. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank,type Board} from '../src/board.ts';
import {planNetwork,defaultRequest} from '../src/planner/index.ts';
import {importAsSiteDetailed,devicesIn} from '../src/world/sites.ts';
import {deviceRole} from '../src/roles.ts';
import {REVEAL_FAR,REVEAL_NEAR,cityFitDistance,damp,defaultFloor,pinDevices,focusSite,furnishSite,interiorBudget,layerMix,levelFor,revealFor,worldReturn,type ZoomLevel} from '../src/world/zoom.ts';

test('reveal: 0 far away, 1 up close, continuous and monotonic',()=>{
 const r=20;assert.equal(revealFor(r*REVEAL_FAR*1.5,r),0);assert.equal(revealFor(r*REVEAL_NEAR*.8,r),1);
 let prev=2;for(let d=r*.5;d<r*5;d+=r*.05){const v=revealFor(d,r);assert.ok(v<=prev+1e-12,'monotonic');assert.ok(Math.abs(v-prev)<.12||prev===2,`no jump at ${d}`);prev=v;}
});

test('level: hysteresis keeps a resting camera stable, zoom in and out pass every level',()=>{
 const seq=[0,.1,.2,.5,.86,.9,.8,.74,.5,.1,.07,.05,0];let lv:ZoomLevel='city';const out:ZoomLevel[]=[];
 for(const r of seq){lv=levelFor(r,lv);out.push(lv);}
 assert.deepEqual(out,['city','city','site','site','building','building','building','building','site','site','site','city','city']);
 // jitter around the building threshold never flickers
 lv='city';const seen=new Set<ZoomLevel>();for(let i=0;i<50;i++){lv=levelFor(.85+(i%2?.02:-.03),lv);if(i>2)seen.add(lv);}assert.deepEqual([...seen],['building']);
});

test('layers: roof lifts first, walls go x-ray, interior then labels; never a fully invisible shell',()=>{
 const at=(r:number)=>layerMix(r);
 assert.deepEqual(at(0),{roof:1,roofLift:0,walls:1,interior:0,labels:0});
 const m=at(.3);assert.ok(m.roof<.5&&m.walls<1&&m.interior<.4,JSON.stringify(m));
 const f=at(1);assert.equal(f.roof,0);assert.equal(f.interior,1);assert.equal(f.labels,1);assert.ok(f.walls>=.1-1e-9,'outline keeps context');
});

test('damp: critically damped (no overshoot), frame-rate independent, reduced motion snaps',()=>{
 let a=0;for(let i=0;i<60;i++){a=damp(a,1,1/60);assert.ok(a<=1);}assert.ok(a>.99);
 let b=0;for(let i=0;i<30;i++)b=damp(b,1,1/30);assert.ok(Math.abs(a-b)<1e-3,'same curve at 30 and 60 fps');
 assert.equal(damp(0,1,1/60,.14,true),1);
});

test('focus: the site under the orbit target wins; nothing when the target is in open space',()=>{
 const ss=[{id:'a',cx:0,cz:0,radius:10},{id:'b',cx:50,cz:0,radius:40}];
 assert.equal(focusSite({x:2,z:1},ss),'a');assert.equal(focusSite({x:60,z:5},ss),'b');assert.equal(focusSite({x:0,z:300},ss),undefined);
});

test('LOD: at most N interiors, the most revealed first',()=>{
 const m=new Map(Array.from({length:40},(_,i)=>[`s${i}`,i/40] as [string,number]));
 assert.deepEqual([...interiorBudget(m,4)],['s39','s38','s37','s36']);assert.equal(interiorBudget(new Map([['x',0]])).size,0);
});

function world(){let b:Board=blank();const ids:string[]=[];for(const [tier,kind] of [['home','home'],['small-business','small-business'],['commercial','commercial']] as const){const r=importAsSiteDetailed(b,planNetwork(defaultRequest(tier)).board,kind);b=r.board;ids.push(r.site.id);}return {b,ids};}

test('furnish: every visible device is placed inside its building, by role',()=>{
 const {b,ids}=world();
 for(const id of ids){const s=b.sites!.find(x=>x.id===id)!,{items,devices}=furnishSite(b,s);
  const x0=s.x*.1-.5,x1=(s.x+s.w)*.1+.5,z0=s.y*.1-.5,z1=(s.y+s.h)*.1+8;
  assert.ok(devices.length>=Math.min(3,devicesIn(b,id).length),`${s.name}: devices placed`);
  for(const d of devices){assert.ok(d.x>=x0&&d.x<=x1&&d.z>=z0&&d.z<=z1,`${s.name}: ${d.id} inside (${d.x},${d.z})`);assert.ok(d.y>0&&d.y<(s.floors??1)*3.6+.1,`${d.id} between floor and ceiling`);
   const dev=b.devices.find(v=>v.id===d.id)!;assert.equal(d.role,deviceRole(dev,b));
   if(d.role==='ap')assert.ok(d.y-((d.floor-1)*3.6)>2.4,'APs on the ceiling');
   if(d.role==='pc')assert.ok(items.some(it=>it.kind==='desk'&&Math.abs(it.x-d.x)<.01&&Math.abs(it.z-d.z)<.01),'PC sits on a desk');}
  assert.equal(new Set(devices.map(d=>d.id)).size,devices.length,'each device once');
  assert.ok(items.some(it=>it.kind==='wall'),'cutaway walls');}
 const off=b.sites!.find(s=>s.kind==='commercial')!;const f=furnishSite(b,off);
 if(b.racks.some(r=>r.site===off.id))assert.ok(f.items.some(i=>i.kind==='rack')&&f.items.some(i=>i.kind==='tray'),'office: racks and a cable tray');
});

test('hand-off store: set → back marks returning → clear; subscribers hear every change',()=>{
 let n=0;const off=worldReturn.subscribe(()=>n++);const pose={target:[0,0,0] as [number,number,number],radius:10,yaw:0,pitch:1};
 worldReturn.set({siteId:'s',siteName:'Home',city:pose,inside:{...pose,radius:3},at:1});worldReturn.back();
 assert.equal(worldReturn.get()?.returning,true);assert.equal(worldReturn.get()?.inside.radius,3);worldReturn.set(undefined);assert.equal(worldReturn.get(),undefined);assert.equal(n,3);off();
});

test('floors + pins: cutaway floor defaults to the gear, pins put network gear first and cap big sites',()=>{
 const ds=[{floor:3,role:'pc'},{floor:2,role:'switch'},{floor:1,role:'phone'}] as const;
 assert.equal(defaultFloor(ds),2);assert.equal(defaultFloor([{floor:4,role:'pc'}]),4);assert.equal(defaultFloor([]),1);
 const many=Array.from({length:300},(_,i)=>({floor:1,role:(i%50===0?'router':'server') as 'router'|'server'}));
 const pins=pinDevices(many,1,20);assert.equal(pins.length,20);assert.equal(pins[0].role,'router');assert.equal(pins.filter(x=>x.role==='router').length,6);
});

test('cityFitDistance: fitting a single large site clears REVEAL_FAR so returning to World exits site hysteresis',()=>{
 const single=[{id:'bldg-1',cx:0,cz:0,radius:32.2}];
 // At 96.7 m, reveal is 0.099 — city on first open, but trapped in 'site' when zooming back out!
 assert.equal(levelFor(revealFor(96.7,32.2),'site'),'site');
 const d=cityFitDistance(96.7,{x:0,z:0},single);
 // Account for m.center.y (~4 m) so cam.position.distanceTo(m.center) clears REVEAL_FAR with headroom
 assert.equal(revealFor(d-4,32.2),0);assert.equal(levelFor(revealFor(d-4,32.2),'site'),'city');
 // Distant multi-site fits stay untouched
 assert.equal(cityFitDistance(180,{x:0,z:0},[{id:'a',cx:-60,cz:0,radius:20},{id:'b',cx:60,cz:0,radius:20}]),180);
});
