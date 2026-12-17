import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hallFloor,hallContact,hasHallDoor} from '../src/dc/hallFinish.ts';
import {CABINETS} from '../src/dc/catalog.ts';

test('open equipment frames have no rendered or operable doors',()=>{
 for(const cab of Object.values(CABINETS))assert.equal(hasHallDoor(cab),cab.family==='cabinet',cab.model);
 assert.equal(hasHallDoor(CABINETS['ocp-orv3']),false);
});

test('hall surface: metric tile pitch including partial tiles, mipmapped deterministic finish',()=>{
 const a=hallFloor(12,7.5),b=hallFloor(24,18);
 assert.deepEqual(a.repeat.toArray(),[20,12.5]);assert.deepEqual(b.repeat.toArray(),[40,30]);
 assert.ok(a.generateMipmaps&&a.image.width<=256);assert.deepEqual(a.image.data,b.image.data);
 const {data,width:w}=a.image,red=(x:number,y:number)=>data[4*(y*w+x)];
 assert.ok(red(0,80)<red(80,80)-25&&red(80,0)<red(80,80)-25,'recessed seams');
 assert.ok(new Set(Array.from({length:90},(_,i)=>red(i+16,80))).size>=6,'subtle surface variation');
});
test('contact: soft rectangular footprint, strongest under equipment, no hard cut at the edge',()=>{
 const t=hallContact(),{data,width:w}=t.image,alpha=(x:number,y:number)=>data[4*(y*w+x)+3],m=w/2;
 assert.ok(w<=128&&t.generateMipmaps);assert.ok(alpha(m,m)>140&&alpha(m,m)>alpha(8,m)&&alpha(8,m)>0);
 for(let i=0;i<w;i++)assert.equal(alpha(i,0)+alpha(i,w-1)+alpha(0,i)+alpha(w-1,i),0);
 assert.ok(alpha(m/2,m/2)>.8*alpha(m,m),'cabinet footprint, not a circular halo');
});
