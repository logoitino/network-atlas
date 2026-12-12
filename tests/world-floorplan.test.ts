/* Multi-floor floor-plan upload (compressed inline), scale calibration, room/door/elevator/stairs/riser modeling,
   2D/3D cutaway openings & shafts, Wi-Fi wall attenuation, and round-trip board serialization. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,parseBoard,serializeBoard,type Board} from '../src/board.ts';
import {addSite,ZONE_STYLE} from '../src/world/sites.ts';
import {
 MAX_FLOORPLAN_DATA_URL_LEN,
 addFloorToSite,
 addOpening,
 addRoom,
 addSiteWall,
 snapRect,
 snapUnit,
 attachFloorPlan,
 calibrateScale,
 copyFloorRooms,
 deleteOpening,
 deleteRoom,
 feetToMeters,
 isSafeFloorPlanDataUrl,
 stampVerticalCore,
 updateFloorPlan,
} from '../src/world/floorplan.ts';
import {furnishSite,siteShellHeight} from '../src/world/zoom.ts';
import {rssiAt,wallsOf} from '../src/world/infra.ts';

const TINY_WEBP='data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
const TINY_PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('scale calibration converts 2-point pixel spans in metres or feet to world units (1 unit = 0.1 m)',()=>{
 const c=calibrateScale({x:0,y:0},{x:200,y:0},10);
 assert.equal(c.pxPerUnit,2);
 assert.equal(c.widthUnits(400),200);
 assert.ok(Math.abs(feetToMeters(10)-3.048)<1e-6);
 assert.throws(()=>calibrateScale({x:5,y:5},{x:5,y:5},3),/distinct/i);
 assert.throws(()=>calibrateScale({x:0,y:0},{x:100,y:0},0),/positive/i);
});

test('compressed floor-plan data URL validation accepts WebP/JPEG/PNG and rejects scripts or oversized payloads',()=>{
 assert.equal(isSafeFloorPlanDataUrl(TINY_WEBP),true);
 assert.equal(isSafeFloorPlanDataUrl(TINY_PNG),true);
 assert.equal(isSafeFloorPlanDataUrl('data:image/svg+xml;base64,PHN2Zz48c2NyaXB0Lz48L3N2Zz4='),false);
 assert.equal(isSafeFloorPlanDataUrl('https://example.com/plan.png'),false);
 assert.equal(isSafeFloorPlanDataUrl('data:image/webp;base64,'+'A'.repeat(MAX_FLOORPLAN_DATA_URL_LEN+10)),false);
});

test('separate per-floor uploads combine into one multi-story Site with aligned cores and round-trip serialization',()=>{
 const {board:b0,site}=addSite(blank(),'commercial',{name:'HQ Tower',x:0,y:0,floors:1});
 // Upload Floor 1 and Floor 2 separately onto the same building
 let b:Board=attachFloorPlan(b0,site.id,1,{dataUrl:TINY_WEBP,widthPx:1200,heightPx:800,pxPerUnit:3,label:'Ground'});
 b=attachFloorPlan(b,site.id,2,{dataUrl:TINY_PNG,widthPx:1200,heightPx:800,pxPerUnit:3,offsetX:10,offsetY:5,label:'Level 2'});
 b=addFloorToSite(b,site.id,'Level 3');
 const s1=b.sites!.find(x=>x.id===site.id)!;
 assert.equal(s1.floors,3);
 assert.equal(s1.floorPlans?.length,2);
 assert.equal(s1.floorPlans?.[1].offsetX,10);
 // Onion-skin offset update keeps Floor 1 untouched
 b=updateFloorPlan(b,site.id,2,{offsetX:14,opacity:0.45});
 assert.equal(b.sites!.find(x=>x.id===site.id)!.floorPlans?.find(p=>p.floor===2)?.offsetX,14);
 assert.equal(b.sites!.find(x=>x.id===site.id)!.floorPlans?.find(p=>p.floor===1)?.offsetX??0,0);
 // Stamp a 3-story stacked elevator + stairs + riser + Floor 2 room + north door + concrete wall
 b=stampVerticalCore(b,site.id,{kind:'elevator',name:'Main Elevator',x:20,y:20,w:30,h:30,floor:1},true);
 b=stampVerticalCore(b,site.id,{kind:'stairs',name:'West Stairs',x:60,y:20,w:28,h:40,floor:1},true);
 b=stampVerticalCore(b,site.id,{kind:'riser',name:'IDF Riser',x:95,y:20,w:20,h:20,floor:1},true);
 const roomRes=addRoom(b,site.id,{name:'Server Lab',kind:'mdf',x:140,y:30,w:100,h:80,floor:2});
 b=roomRes.board;
 const openRes=addOpening(b,site.id,{floor:2,kind:'door',edge:'n',x:190,y:30,widthM:1.1,zoneId:roomRes.zone.id});
 b=openRes.board;
 b=addSiteWall(b,site.id,{floor:2,x1:140,y1:70,x2:240,y2:70,material:'concrete'}).board;
 // Round-trip through serializeBoard / parseBoard
 const rt=parseBoard(serializeBoard(b));
 const s2=rt.sites!.find(x=>x.id===site.id)!;
 assert.equal(s2.floors,3);
 assert.equal(s2.floorPlans?.length,2);
 assert.equal(s2.openings?.length,1);
 assert.equal(s2.walls?.length,1);
 const elevs=s2.zones!.filter(z=>z.kind==='elevator');
 assert.equal(elevs.length,3,'elevator stacked cleanly on all 3 floors');
 assert.equal(new Set(elevs.map(z=>z.shaftId)).size,1,'stacked elevator shares one shaftId');
 assert.deepEqual(elevs.map(z=>z.floor).sort(),[1,2,3]);
 // New zone kinds are styled
 for(const k of ['elevator','stairs','riser','restroom'] as const)assert.ok(ZONE_STYLE[k].label,k);
 // Deleting an opening or room updates only that element
 const afterDelOpen=deleteOpening(rt,site.id,openRes.opening.id);
 assert.equal(afterDelOpen.sites!.find(x=>x.id===site.id)!.openings?.length??0,0);
 const afterDelRoom=deleteRoom(afterDelOpen,site.id,roomRes.zone.id);
 assert.ok(!afterDelRoom.sites!.find(x=>x.id===site.id)!.zones!.some(z=>z.id===roomRes.zone.id));
});

test('3D furnishSite renders explicit doors, elevator shafts, stairs, risers, custom walls, and multi-floor home height',()=>{
 const {board:b0,site}=addSite(blank(),'home',{name:'Two-Story House',x:0,y:0,floors:2});
 // Clear template zones to isolate our custom room + north door + elevator + stairs + riser + wall
 let b:Board={...b0,sites:b0.sites!.map(s=>s.id===site.id?{...s,floors:2,zones:[]}:s)};
 const room=addRoom(b,site.id,{name:'Studio',kind:'office',x:20,y:20,w:100,h:80,floor:1});
 b=room.board;
 b=addOpening(b,site.id,{floor:1,kind:'door',edge:'n',x:70,y:20,widthM:1.2,zoneId:room.zone.id}).board;
 b=stampVerticalCore(b,site.id,{kind:'elevator',name:'Lift',x:130,y:20,w:24,h:24,floor:1},true);
 b=stampVerticalCore(b,site.id,{kind:'stairs',name:'Stairs',x:160,y:20,w:24,h:40,floor:1},true);
 b=stampVerticalCore(b,site.id,{kind:'riser',name:'Riser',x:190,y:20,w:16,h:16,floor:1},true);
 b=addSiteWall(b,site.id,{floor:1,x1:20,y1:60,x2:120,y2:60,material:'concrete'}).board;
 const s=b.sites!.find(x=>x.id===site.id)!;
 const {items}=furnishSite(b,s);
 // Explicit north door splits the north wall (z = 2.0 m) into 2 segments and leaves the south wall (z = 10.0 m) as 1 solid segment
 const northWalls=items.filter(it=>it.kind==='wall'&&it.floor===1&&Math.abs(it.z-2.0)<.05&&it.x>=2&&it.x<=12);
 const southWalls=items.filter(it=>it.kind==='wall'&&it.floor===1&&Math.abs(it.z-10.0)<.05&&it.x>=2&&it.x<=12);
 assert.equal(northWalls.length,2,'north wall split around explicit north doorway');
 assert.equal(southWalls.length,1,'south wall stays solid when room has explicit opening on north wall');
 assert.ok(items.some(it=>it.kind==='elevator'&&it.floor===1)&&items.some(it=>it.kind==='elevator'&&it.floor===2),'3D elevator cab/shaft on both floors');
 assert.ok(items.some(it=>it.kind==='stairs'&&it.floor===1),'3D stair treads rendered');
 assert.ok(items.some(it=>it.kind==='riser'&&it.floor===1),'3D telecom riser rendered');
 // Multi-floor home shell scales with floor count instead of staying 1-story 3.2 m
 assert.ok(siteShellHeight(s)>=6.4,`2-story home shell height must cover 2 floors, got ${siteShellHeight(s)}`);
 // Custom concrete wall attenuates Wi-Fi by 12 dB in infra.ts
 const wallsWith=wallsOf(s);
 const wallsWithout=wallsOf({...s,walls:[]});
 const ap={x:70,y:35,floor:1},client={x:70,y:85,floor:1};
 assert.ok(rssiAt(ap,client,'5',wallsWith)<=rssiAt(ap,client,'5',wallsWithout)-10,'traced concrete wall reduces 5 GHz RSSI by ~12 dB');
});

test('adding Floor 2 to a 1-story home pins Ground rooms to Floor 1, deleteRoom clears rack.zone, and parseBoard strips invalid zone kinds/floors',()=>{
 const {board:b0,site}=addSite(blank(),'home',{name:'Family Home',x:0,y:0});
 // Template home zones start with floor: undefined; adding Floor 2 must pin them to Floor 1 so Floor 2 stays clean
 const b1=addFloorToSite(b0,site.id);
 const s1=b1.sites!.find(x=>x.id===site.id)!;
 assert.equal(s1.floors,2);
 assert.ok(s1.zones!.filter(z=>z.kind!=='yard').every(z=>z.floor===1),'all Ground Floor rooms pinned to floor 1');
 assert.equal(furnishSite(b1,s1).items.filter(it=>it.floor===2).length,0,'no Ground Floor furniture duplicated onto empty Floor 2');
 // deleteRoom clears both device.zone and rack.zone
 const rm=addRoom(b1,site.id,{name:'Closet 2',kind:'closet',x:20,y:20,w:30,h:30,floor:2});
 const withRack:Board={...rm.board,racks:[{id:'rk1',name:'R1',units:42,site:site.id,zone:rm.zone.id}]};
 const cleaned=deleteRoom(withRack,site.id,rm.zone.id);
 assert.equal(cleaned.racks[0].zone,undefined,'rack.zone cleared when its room is deleted');
 // parseBoard drops unknown zone kinds, empty IDs, and out-of-range/non-finite floors
 const raw=JSON.parse(serializeBoard(cleaned));
 raw.sites[0].zones.push({id:'bad1',name:'Bad',kind:'bogus-kind',x:0,y:0,w:10,h:10,floor:1},{id:'bad2',name:'Zero',kind:'room',x:0,y:0,w:0,h:10,floor:1});
 raw.sites[0].openings=[{id:'',floor:1,kind:'door',edge:'n',x:10,y:10,widthM:1},{id:'ok1',floor:999,kind:'door',edge:'n',x:10,y:10,widthM:1}];
 raw.sites[0].walls=[{id:'',floor:1,x1:0,y1:0,x2:10,y2:0,material:'concrete'},{id:'w1',floor:0,x1:0,y1:0,x2:10,y2:0,material:'concrete'}];
 const parsed=parseBoard(JSON.stringify(raw));
 const ps=parsed.sites![0];
 assert.ok(!ps.zones!.some(z=>z.id==='bad1'||z.id==='bad2'));
 assert.equal(ps.openings?.length??0,0);
 assert.equal(ps.walls?.length??0,0);
});

test('copyFloorRooms clones Floor 1 rooms and openings onto Floor 2 without duplicating stacked vertical shafts',()=>{
 const {board:b0,site}=addSite(blank(),'commercial',{name:'Office Tower',x:0,y:0,floors:1});
 let b:Board={...b0,sites:b0.sites!.map(s=>s.id===site.id?{...s,floors:1,zones:[]}:s)};
 const rm=addRoom(b,site.id,{name:'Suite 101',kind:'office',x:20,y:20,w:90,h:70,floor:1});
 b=rm.board;
 b=addOpening(b,site.id,{floor:1,kind:'door',edge:'s',x:65,y:90,widthM:1.0,zoneId:rm.zone.id}).board;
 b=stampVerticalCore(b,site.id,{kind:'elevator',name:'Main Lift',x:120,y:20,w:26,h:26,floor:1},true);
 b=addFloorToSite(b,site.id);
 // Copy Floor 1 rooms onto Floor 2: Suite 101 + its door copy cleanly; Main Lift shaft is NOT duplicated
 const cp=copyFloorRooms(b,site.id,1,2);
 assert.equal(cp.copied,1);
 const s=cp.board.sites!.find(x=>x.id===site.id)!;
 const f2Rooms=s.zones!.filter(z=>z.floor===2);
 assert.equal(f2Rooms.filter(z=>z.kind==='office').length,1,'Suite 101 copied to Floor 2');
 assert.equal(f2Rooms.filter(z=>z.kind==='elevator').length,1,'stacked elevator not duplicated on Floor 2');
 const f2Opens=(s.openings??[]).filter(o=>o.floor===2);
 assert.equal(f2Opens.length,1,'door copied with rebound Floor 2 zoneId');
 assert.equal(f2Opens[0].zoneId,f2Rooms.find(z=>z.kind==='office')!.id);
 // Copying again is idempotent (no duplicate rooms/doors on Floor 2)
 const cp2=copyFloorRooms(cp.board,site.id,1,2);
 assert.equal(cp2.copied,0,'second copyFloorRooms call skips already-copied rooms');
});

test('snapUnit/snapRect align to 0.5 m grid and furnishSite renders diagonal walls with exact length & rotY plus architectural cores',()=>{
 assert.equal(snapUnit(12.3,5),10);
 assert.equal(snapUnit(12.6,5),15);
 assert.deepEqual(snapRect({x:12.2,y:17.8,w:42.1,h:28.9},5),{x:10,y:20,w:40,h:30});

 const {board:b0,site}=addSite(blank(),'commercial',{name:'Angled Tower',x:0,y:0,floors:1});
 let b:Board={...b0,sites:b0.sites!.map(s=>s.id===site.id?{...s,floors:1,zones:[]}:s)};
 // 3-4-5 diagonal wall (30 x 40 world units = 3 m x 4 m -> true length 5.0 m in 3D!)
 b=addSiteWall(b,site.id,{floor:1,x1:10,y1:10,x2:40,y2:50,material:'glass'}).board;
 b=stampVerticalCore(b,site.id,{kind:'elevator',name:'Lift A',x:60,y:10,w:26,h:26,floor:1},false);
 b=stampVerticalCore(b,site.id,{kind:'stairs',name:'Stair A',x:95,y:10,w:24,h:44,floor:1},false);
 b=stampVerticalCore(b,site.id,{kind:'riser',name:'Riser A',x:130,y:10,w:20,h:20,floor:1},false);

 const items=furnishSite(b,b.sites![0]).items;
 const diag=items.find(it=>it.kind==='wall'&&it.rotY!==undefined&&Math.abs(it.w-5.0)<0.05);
 assert.ok(diag,'diagonal wall rendered with true 5.0 m length and non-zero rotY');
 assert.ok(Math.abs(diag!.rotY!+Math.atan2(4,3))<1e-3,'rotY matches -atan2(dz,dx)');
 assert.ok(items.filter(it=>it.kind==='elevator').length>=3,'elevator renders cab + brushed-steel split doors');
 assert.equal(items.filter(it=>it.kind==='stairs').length,8,'stairs render 8 crisp stepped treads');
 assert.ok(items.filter(it=>it.kind==='riser').length>=4,'riser renders collar plate + OS2/OM4/steel conduits');
});
