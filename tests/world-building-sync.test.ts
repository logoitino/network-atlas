/* Live sync between World buildings and Network Builder outlines, drop-to-assign, and opt-in unassigned devices in World. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {addSite} from '../src/world/sites.ts';
import {assignDeviceByDrop,computeSiteFrames,siteFrameAtPoint,visibleOutsideDevices} from '../src/world/siteFrames.ts';

const box=(d:Device):[number,number,number,number]=>[d.x-80,d.y-25,d.x+80,d.y+25];

test('every World building appears in Network Builder — including empty buildings with non-overlapping drop zones',()=>{
 let b:Board=blank();
 const s1=addSite(b,'home',{name:'Smith House',x:0,y:0});b=s1.board;
 const s2=addSite(b,'commercial',{name:'HQ Tower',x:400,y:0});b=s2.board;
 const sw=make('switch',0);sw.name='SW1';sw.x=300;sw.y=220;sw.site=s1.site.id;
 b={...b,devices:[sw]};

 const frames=computeSiteFrames(b,box,1);
 assert.equal(frames.length,2,'both populated and empty buildings get frames');
 const f1=frames.find(f=>f.site.id===s1.site.id)!;
 const f2=frames.find(f=>f.site.id===s2.site.id)!;
 assert.equal(f1.empty,false);
 assert.equal(f2.empty,true);
 assert.ok(f2.hull.length>=4,'empty building has a valid outline hull');
 // Empty building drop zone must not overlap populated building hull
 const overlaps=f1.bounds.x0<f2.bounds.x1&&f1.bounds.x1>f2.bounds.x0&&f1.bounds.y0<f2.bounds.y1&&f1.bounds.y1>f2.bounds.y0;
 assert.equal(overlaps,false,'empty building frame is placed clear of populated building');
 // Point inside the empty building resolves to HQ Tower
 const cx=(f2.bounds.x0+f2.bounds.x1)/2,cy=(f2.bounds.y0+f2.bounds.y1)/2;
 assert.equal(siteFrameAtPoint(frames,cx,cy)?.site.id,s2.site.id);
 // Point far outside all buildings resolves to undefined
 assert.equal(siteFrameAtPoint(frames,-5000,-5000),undefined);
});

test('dropping a device into an empty or populated building assigns it (and picks a room) for instant World sync',()=>{
 let b:Board=blank();
 const s1=addSite(b,'home',{name:'Smith House',x:0,y:0});b=s1.board;
 const sw=make('switch',0);sw.name='SW1';sw.x=300;sw.y=220;
 b={...b,devices:[sw]};

 // Initially unassigned: hidden in World by default, visible only when Show unassigned is checked
 assert.equal(visibleOutsideDevices(b,false).length,0,'unassigned devices hidden in World by default');
 assert.equal(visibleOutsideDevices(b,true).length,1,'unassigned devices shown when opted in');

 // Drop SW1 inside Smith House's empty building frame
 const frames=computeSiteFrames(b,box,1);
 const f1=frames[0];
 const hit=siteFrameAtPoint(frames,(f1.bounds.x0+f1.bounds.x1)/2,(f1.bounds.y0+f1.bounds.y1)/2);
 assert.equal(hit?.site.id,s1.site.id);

 const assigned=assignDeviceByDrop(b,sw.id,hit!.site.id);
 assert.equal(assigned.changed,true);
 const dev=assigned.board.devices.find(d=>d.id===sw.id)!;
 assert.equal(dev.site,s1.site.id,'device assigned to building');
 assert.ok(dev.zone,'device automatically placed in a room of that building');
 assert.equal(visibleOutsideDevices(assigned.board,true).length,0,'assigned device is no longer unassigned');

 // Removing from building unassigns it again (and hides it in World by default)
 const removed=assignDeviceByDrop(assigned.board,sw.id,null);
 assert.equal(removed.changed,true);
 assert.equal(removed.board.devices.find(d=>d.id===sw.id)!.site,undefined);
 assert.equal(visibleOutsideDevices(removed.board,false).length,0);
 assert.equal(visibleOutsideDevices(removed.board,true).length,1);
});
