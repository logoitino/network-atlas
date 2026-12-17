import test from 'node:test';
import assert from 'node:assert/strict';
import {roomPlane,detailItems,avenueTrees,glassBay} from '../src/world/worldGraphics.ts';

test('Room occlusion stays at the walls, with metre-scaled UVs even in narrow rooms',()=>{
 for(const [w,d] of [[.2,.2],[4,12],[42,80]]){
  const g=roomPlane(w,d),{position:p,uv,color:c}=g.attributes;
  g.computeBoundingBox();assert.ok(Math.abs(g.boundingBox!.max.x-w/2)<1e-5);assert.ok(Math.abs(g.boundingBox!.min.y+d/2)<1e-5);
  assert.equal(p.count,16);assert.ok(c.getX(0)<c.getX(5));assert.equal(c.getX(5),1);
  for(let i=0;i<p.count;i++){assert.ok(Math.abs(uv.getX(i)-(.5+p.getX(i)/w))<1e-5);assert.ok(Math.abs(uv.getY(i)-(.5+p.getY(i)/d))<1e-5);}
  g.dispose();
 }
});

test('Office glazing varies vertically, preserves dark panes, and is stable across rebuilds',()=>{
 const bays=Array.from({length:16},(_,i)=>glassBay(i,0));assert.deepEqual(bays,bays.map((_,i)=>glassBay(i,0)));
 assert.notDeepEqual(bays,bays.map((_,i)=>glassBay(i,1)));assert.ok(bays.some(b=>!b)&&bays.some(b=>b>.5));assert.ok(bays.every(b=>b>=0&&b<=1));
});

test('Street planting respects lots and junctions, does not invent streets on manual boards and stays bounded',()=>{
 const road={x1:0,y1:0,x2:0,y2:2000,w:120,kind:'avenue'};
 const sites=[{x:60,y:0,w:300,h:2000}],roads=[road,{...road,x1:-1000,x2:1000,y1:800,y2:800}];
 const trees=avenueTrees(roads,sites);assert.ok(trees.length>3);assert.deepEqual(avenueTrees([],sites),[]);
 for(const t of trees){assert.ok(t.x<0||t.x>33);assert.ok(Math.abs(t.z-80)>7);assert.ok(Math.abs(t.x)>7);}
 assert.ok(avenueTrees([{...road,y2:1000000}],[]).length<=180);
});

test('Furniture detailing retains device support height and level without altering wall or desk placement data',()=>{
 const desk={kind:'desk' as const,x:1,y:3.97,z:2,w:1.4,h:.74,d:.7,color:'#aaa',floor:2},wall={...desk,kind:'wall' as const};
 const parts=detailItems([desk,wall]);assert.ok(parts.length>3);assert.ok(parts.includes(wall));assert.equal(desk.h,.74);
 for(const p of parts){assert.equal(p.floor,2);assert.ok(p.y-p.h/2>=3.6-1e-6);assert.ok(p.y+p.h/2<=4.34+1e-6);}
 assert.ok(parts.some(p=>p.kind==='desk'&&Math.abs(p.y+p.h/2-4.34)<1e-6));
});
