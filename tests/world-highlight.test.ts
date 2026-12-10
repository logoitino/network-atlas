/* v49 highlights in the World (src/world/hlTokens.ts): token parsing/clamping, silhouette edges that follow a shape (box,
   hip-roofed house), screen-line bars, VLAN/VRF tags for WAN links; plus the 2D site outline hugs its content. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HL_DEFAULT,arcTag,boxEdges,cableTag,edgeBars,houseEdges,parseHl,vrfColor} from '../src/world/hlTokens.ts';
import {outlineHull} from '../src/world/grouping.ts';
import {interSiteCables} from '../src/world/sites.ts';
import {worldSitesBoard} from './world-sites-board.ts';
import type {Board} from '../src/board.ts';

test('tokens: CSS strings or JSON numbers, clamped; invalid values fall back to the defaults',()=>{
 assert.deepEqual(parseHl({}),HL_DEFAULT);
 const s=parseHl({color:'#ff00aa',selectColor:'rgb(1,2,3)',wan:'orange',width:'3.5',opacity:'.4',stroke:'.9'});
 assert.deepEqual(s,{color:'#ff00aa',select:'rgb(1,2,3)',wan:'orange',width:3.5,opacity:.4,stroke:.9});
 assert.equal(parseHl({opacity:.35}).stroke,1,'a faint FILL setting leaves outlines at full stroke opacity');assert.equal(parseHl({strokeOpacity:.1}).stroke,.2);
 assert.equal(parseHl({width:9}).width,4);assert.equal(parseHl({width:0}).width,1);assert.equal(parseHl({opacity:0}).opacity,.15);assert.equal(parseHl({opacity:5}).opacity,1);
 assert.equal(parseHl({color:'url(javascript:x)'}).color,HL_DEFAULT.color,'only colours');assert.equal(parseHl({width:'wide'}).width,HL_DEFAULT.width);
});
test('silhouettes follow the shape: 12 box edges on the corners; a house adds 4 hips to its apex',()=>{
 const e=boxEdges([0,0,0],[4,3,2]);assert.equal(e.length,12);
 const len=e.map(([a,b])=>Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2])).sort((x,y)=>x-y);assert.deepEqual(len,[2,2,2,2,3,3,3,3,4,4,4,4]);
 for(const [a,b] of e)for(const p of [a,b])for(let i=0;i<3;i++)assert.ok(p[i]===[0,0,0][i]||p[i]===[4,3,2][i],'every end is a corner (no padding)');
 const h=houseEdges([0,0,0],[4,3,2],5);assert.equal(h.length,16);for(const [,b] of h.slice(12))assert.deepEqual(b,[2,5,1]);
 const bars=edgeBars(e);assert.equal(bars.length,12);for(const x of bars)assert.ok(Math.abs(Math.hypot(...x.dir)-1)<1e-9);
});
test('VLAN / VRF tags: a VRF on a routed end wins, else the switch port VLAN, else routed; arcs report the common tag',()=>{
 const {board}=worldSitesBoard();const isc=interSiteCables(board);assert.ok(isc.length);
 for(const x of isc){const t=cableTag(board,x.cable);assert.ok(['vlan','vrf','trunk','routed'].includes(t.kind));assert.ok(t.label.length>2);}
 // put a VRF on one end of the first WAN cable
 const c=isc[0].cable,dev=board.devices.find(d=>d.id===c.a.device)!;const b2:Board={...board,devices:board.devices.map(d=>d.id===dev.id?{...d,net:{...(d.net??{}),ifaces:{...(d.net?.ifaces??{}),[c.a.port]:{...((d.net?.ifaces??{}) as Record<string,object>)[c.a.port],vrf:'RED'}}} as typeof d.net}:d)};
 const t=cableTag(b2,c);assert.equal(t.kind,'vrf');assert.equal(t.label,'VRF RED');assert.equal(t.color,vrfColor('RED'));assert.equal(vrfColor('RED'),vrfColor('RED'));assert.notEqual(vrfColor('RED'),vrfColor('BLUE'));
 const many=arcTag(b2,[c,isc[1]?.cable??c]);assert.ok(many.label.startsWith('VRF RED')||many.label.includes('+'));
});
test('2D site outline: a rounded hull hugging its devices and names — far less area than the padded rectangle',()=>{
 // an L-shaped group: a padded box would cover the empty corner, the hull does not
 const boxes=[[0,0,100,40],[0,200,100,240],[300,200,400,240]],pts=boxes.flatMap(b=>[{x:b[0],y:b[1]},{x:b[2],y:b[1]},{x:b[2],y:b[3]},{x:b[0],y:b[3]}]);
 const hull=outlineHull(pts,10,5);const area=(p:{x:number;y:number}[])=>Math.abs(p.reduce((s,q,i)=>{const r=p[(i+1)%p.length];return s+q.x*r.y-r.x*q.y;},0))/2;
 const rect=(400+68)*(240+122); /* v48: 28/34 px padding all round + 92 on top */assert.ok(area(hull)<rect*.75,`hull ${Math.round(area(hull))} vs rect ${rect}`);
});
