/* Building grouping (src/world/grouping.ts): outline hugs a building's devices, name plates, devices outside every
   building, WAN link labels and end points on the outlines, moving a device between buildings, breadcrumb trail. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {devicesIn} from '../src/world/sites.ts';
import {furnishSite,crumbTrail,zoneAt,WORLD_MOTION,fadeStart} from '../src/world/zoom.ts';
import {edgePoint,groupSummary,moveDeviceToSite,outlineHull,outsideDevices,plateText,siteSummary3d,wanLinks} from '../src/world/grouping.ts';
import {worldSitesBoard} from './world-sites-board.ts';

const inside=(poly:{x:number;y:number}[],p:{x:number;y:number})=>{let c=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)c=!c;}return c;};
test('outline: rounded hull contains every device of the building and none of another building',()=>{
 const {board,home,dc}=worldSitesBoard();const H=board.sites!.find(s=>s.id===home)!,D=board.sites!.find(s=>s.id===dc)!;
 const hp=furnishSite(board,H).devices.map(d=>({x:d.x,y:d.z})),dp=furnishSite(board,D).devices.map(d=>({x:d.x,y:d.z}));
 const ho=outlineHull(hp,2.2),dO=outlineHull(dp,6);assert.ok(ho.length>8&&dO.length>8);
 for(const p of hp)assert.ok(inside(ho,p),'home device inside the home outline');for(const p of dp)assert.ok(inside(dO,p),'DC device inside the DC outline');
 for(const p of dp)assert.ok(!inside(ho,p),'no DC device inside the home outline');for(const p of hp)assert.ok(!inside(dO,p),'no home device inside the DC outline');
 assert.equal(outlineHull([],2).length,0);assert.ok(outlineHull([{x:0,y:0}],2).every(p=>Math.abs(Math.hypot(p.x,p.y)-2)<1e-9),'one device: a circle');
});
test('plates, hover summary and the outside group',()=>{
 const {board,home,dc,cabinet}=worldSitesBoard();const H=board.sites!.find(s=>s.id===home)!;
 assert.equal(plateText(board,H),`Smith House · ${devicesIn(board,home).length} devices`);
 assert.deepEqual(outsideDevices(board).map(d=>d.id),[cabinet]);
 const sm=siteSummary3d(board,board.sites!.find(s=>s.id===dc)!,8);assert.equal(sm.count,devicesIn(board,dc).length);assert.equal(sm.sample.length,8);assert.equal(sm.more,sm.count-8);
 assert.equal(sm.roles.reduce((s,r)=>s+r.n,0),sm.count,'role counts add up');
 const g=groupSummary(board,outsideDevices(board),{id:'x',name:'Outside any building',kind:'',color:'#000'});assert.equal(g.count,1);assert.equal(g.sample[0].name,'Street cabinet SW');
});
test('WAN links: one labelled link per building pair, ends on the outlines',()=>{
 const {board}=worldSitesBoard();const l=wanLinks(board);assert.ok(l.length>=2);for(const x of l)assert.match(x.label,/^(Fibre|Copper) WAN · \d+ links?$/);
 const p=edgePoint({x:0,y:0,w:10,h:4},100,2);assert.deepEqual(p,{x:10,y:2});const q=edgePoint({x:0,y:0,w:10,h:4},5,-50,1);assert.deepEqual(q,{x:5,y:-1});
});
test('move a device to another building: lands in a room of that building, leaves its old rack, counts update',()=>{
 const {board,home,dc,cabinet}=worldSitesBoard();const n0=devicesIn(board,home).length;
 const r=moveDeviceToSite(board,cabinet,home);const d=r.board.devices.find(x=>x.id===cabinet)!;
 assert.equal(d.site,home);assert.ok(d.zone&&r.board.sites!.find(s=>s.id===home)!.zones!.some(z=>z.id===d.zone),'placed in a room');assert.equal(devicesIn(r.board,home).length,n0+1);assert.equal(outsideDevices(r.board).length,0);
 assert.match(r.message,/Street cabinet SW: outside → Smith House/);
 const racked=board.devices.find(x=>x.site===dc&&x.rack)!;const m=moveDeviceToSite(board,racked.id,home).board.devices.find(x=>x.id===racked.id)!;assert.equal(m.rack,'','leaves a rack in another building');
 const out=moveDeviceToSite(board,racked.id,null).board.devices.find(x=>x.id===racked.id)!;assert.equal(out.site,undefined);
 assert.equal(moveDeviceToSite(board,'nope',home).board,board);assert.match(moveDeviceToSite(board,racked.id,dc).message,/already in DC-East/);
});
test('breadcrumb trail + motion tokens',()=>{
 assert.deepEqual(crumbTrail(),['World']);assert.deepEqual(crumbTrail({name:'DC-East'},'Hall A','site'),['World','DC-East']);assert.deepEqual(crumbTrail({name:'DC-East'},'Hall A','building'),['World','DC-East','Hall A']);
 const {board,dc}=worldSitesBoard();const D=board.sites!.find(s=>s.id===dc)!;const hall=D.zones!.find(z=>/ · /.test(z.name)&&z.kind!=='yard');
 if(hall)assert.equal(zoneAt(D,hall.x+hall.w/2,hall.y+hall.h/2,hall.floor??1),hall.name.split(' · ')[0]);assert.equal(zoneAt(D,-500,-500),undefined);
 assert.equal(fadeStart()+WORLD_MOTION.fade,WORLD_MOTION.glide,'the cross-fade ends exactly with the glide');
});
