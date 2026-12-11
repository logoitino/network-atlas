import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Site} from '../src/board.ts';
import {planWorkspaceArrival,inheritRackLocation,labelSlideLeftMax} from '../src/world/handoff.ts';
import {assignToSite} from '../src/world/sites.ts';
import {furnishSite} from '../src/world/zoom.ts';
import {registerTourHost,tour,type TourHost} from '../src/world/tour.ts';

const home:Site={id:'home',name:'House',kind:'home',x:0,y:0,w:170,h:130,zones:[{id:'room',name:'Office',kind:'office',x:20,y:20,w:100,h:85}]};
const dc:Site={...home,id:'dc-east',name:'East',kind:'datacenter',zones:[]};
const other:Site={...dc,id:'dc-west',name:'West'};
const rack={id:'rack-east',name:'Rack East',units:42,site:dc.id};
const pc={...make('workstation',0),id:'pc',site:home.id,zone:'room'};
const sw={...make('switch',0),id:'sw',site:dc.id,rack:rack.id};
const spare={...make('switch',1),id:'spare',site:other.id};
const board={...blank(),devices:[pc,spare,sw],sites:[home,other,dc],racks:[rack]};

test('open the same gear from World in the right workspace and retain the destination 3D mode',()=>{
 const modes={bench3D:true,racks3D:true,dcFloor:true};
 assert.deepEqual(planWorkspaceArrival(board,{deviceId:pc.id},modes),{page:'network',surface:'3d-bench',ids:[pc.id],siteId:home.id,zoneId:'room',openInspector:true});
 assert.deepEqual(planWorkspaceArrival(board,{deviceId:sw.id},modes),{page:'datacenter',surface:'3d-racks',ids:[sw.id],siteId:dc.id,openInspector:true});
 assert.deepEqual(planWorkspaceArrival(board,{siteId:dc.id},modes),{page:'datacenter',surface:'floor',ids:[sw.id],siteId:dc.id,openInspector:false});
 assert.equal(planWorkspaceArrival(board,{deviceId:sw.id},{...modes,racks3D:false})?.surface,'2d-map');
 assert.equal(planWorkspaceArrival(board,{siteId:home.id},{...modes,bench3D:false})?.surface,'2d-map');
 assert.equal(planWorkspaceArrival(board,{siteId:home.id},{...modes,bench3D:false})?.openInspector,false);
 assert.equal(planWorkspaceArrival(board,{deviceId:'missing'},modes),undefined);
});

test('a new rack occupant inherits its valid site, but unplaced gear is not assigned implicitly',()=>{
 const waiting={...make('switch',2),id:'waiting'};const mounted={...waiting,rack:rack.id};
 assert.equal(inheritRackLocation(board,waiting),waiting);
 const d=inheritRackLocation(board,mounted);assert.equal(d.id,waiting.id);assert.equal(d.site,dc.id);
 const housed=assignToSite({...board,devices:[...board.devices,waiting]},[waiting.id],home.id,'room');
 assert.ok(furnishSite(housed,home).devices.some(x=>x.id===waiting.id&&x.zone==='room'));
 const updated={...board,devices:[...board.devices,d]};
 assert.ok(furnishSite(updated,dc).devices.some(x=>x.id===waiting.id));
 assert.ok(!furnishSite(updated,home).devices.some(x=>x.id===waiting.id));
});

test('a queued handoff waits for the requested view instead of using the city that is leaving',async()=>{
 const log:string[]=[];const host=(name:string):TourHost=>({name,focusDevice:async id=>{log.push(`${name}:${id}`);return {ok:true};},focusBuilding:async()=>({ok:true}),focusPath:async()=>({ok:true}),clear:()=>{}});
 const offCity=registerTourHost(host('test-city'));
 try{const pending=tour.focusDevice('pc',{host:'test-bench',timeoutMs:500});assert.deepEqual(log,[]);const offBench=registerTourHost(host('test-bench'));
  try{assert.deepEqual(await pending,{ok:true,host:'test-bench'});assert.deepEqual(log,['test-bench:pc']);}finally{offBench();}
  const ac=new AbortController(),cancelled=tour.focusDevice('pc',{host:'test-bench',signal:ac.signal,timeoutMs:500});ac.abort();assert.equal((await cancelled).ok,false);assert.deepEqual(log,['test-bench:pc']);
 }finally{offCity();}
});

test('a right-shifted device label near a site outline can slide far enough left to clear the border',()=>{
 // Street cabinet SW geometry from ws-3-builder-outline: chassis 89 px wide, label shifted +20 px right past own.left (right overhang 29 px)
 const own={left:898,right:987},label={left:918,right:1016};
 const maxLeft=labelSlideLeftMax(own,label);
 assert.ok(maxLeft>=29,`must cover the actual right overhang (29 px) past own.right, got ${maxLeft}`);
});
