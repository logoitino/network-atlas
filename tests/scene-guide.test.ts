import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {blank,make,type Device} from '../src/board.ts';
import {sceneAppliance} from '../src/sceneCableAnchors.ts';
import {createGuide,ease,ghostAnchors,labelOpacity,labelTextureKey,newCableIds} from '../src/sceneGuide.ts';
import {starter} from '../src/board.ts';

test('label texture key is per (role, name); fade and ease helpers are bounded', ()=>{
 assert.equal(labelTextureKey('rsw','rsw001'),'rsw|rsw001');assert.notEqual(labelTextureKey('rsw','a'),labelTextureKey('server','a'));
 assert.equal(labelOpacity(1),1);assert.equal(labelOpacity(30),0);assert.ok(labelOpacity(10)<1&&labelOpacity(10)>0);
 assert.equal(ease(0),0);assert.equal(ease(1),1);assert.equal(ease(2),1);assert.ok(ease(.5)>.4&&ease(.5)<.6);
});

test('ghost anchors come from the real port sockets and face outward', ()=>{
 const b=blank(),a:Device={...make('switch',0),id:'a'},z:Device={...make('server',1),id:'z'};b.devices=[a,z];
 const apps=new Map([[a.id,sceneAppliance(a,b)],[z.id,sceneAppliance(z,b)]]);apps.get('z')!.mesh.position.set(2,0,0);
 for(const ap of apps.values())ap.mesh.updateMatrixWorld(true);
 const an=ghostAnchors(apps,{a:{device:'a',port:'Fo1'},b:{device:'z',port:'Fo1'},type:'om4-lc-lc'})!;
 assert.ok(an&&an.b.point.x>an.a.point.x);assert.ok(Math.abs(an.a.normal.length()-1)<1e-6);
 assert.equal(ghostAnchors(apps,{a:{device:'a',port:'Nope'},b:{device:'z',port:'Fo1'},type:'om4-lc-lc'}),undefined);
});

test('newCableIds diffs boards by cable id', ()=>{
 const b=starter(),n={...b,cables:[...b.cables,{...b.cables[0],id:'new1'}]};
 assert.deepEqual([...newCableIds(b,n)],['new1']);assert.equal(newCableIds(undefined,n).size,0);
});

test('guide overlay builds focus, ghost and x-ray without a DOM and reports focus visibility', ()=>{
 const b=starter(),scene=new T.Scene(),cam=new T.PerspectiveCamera(40,1,.1,100);cam.position.set(0,2,6);
 const controls={target:new T.Vector3(),update(){}} as unknown as OrbitControls;
 const apps=new Map(),centers=new Map<string,{pos:T.Vector3;halfH:number}>();
 b.devices.forEach((d,i)=>{const a=sceneAppliance(d,b);a.mesh.position.set(i*1.5-1.5,.3,0);scene.add(a.mesh);apps.set(d.id,a);centers.set(d.id,{pos:a.mesh.position.clone(),halfH:.2});});
 scene.updateMatrixWorld(true);
 const g=createGuide({scene,cam,controls,appliances:apps,centers,reduced:()=>true,racked:()=>false});
 g.refresh(b);const sw=b.devices.find(d=>d.kind==='switch')!;
 g.setFocus({device:sw.id,port:'Cu1',label:'Plug the PC here'});
 const p=g.probe();assert.equal(p.device,sw.id);assert.equal(p.port,'Cu1');
 cam.updateMatrixWorld(true);cam.lookAt(controls.target);cam.updateMatrixWorld(true);assert.equal(g.probe().visible,true,'reduced motion jumps the camera onto the port');
 assert.ok(scene.getObjectByName('focus arrow'));
 g.setGhost({a:{device:sw.id,port:'Cu2'},b:{device:b.devices.find(d=>d.kind==='workstation')!.id,port:'Cu1'},type:'cat6-ethernet'});
 assert.ok(scene.getObjectByName('ghost cable'));assert.equal(scene.getObjectsByProperty('name','ghost boot').length,2);
 g.setXray(true);let x=0;scene.traverse(o=>{if(o.userData.xrayMat)x++;});assert.ok(x>0);g.setXray(false);x=0;scene.traverse(o=>{if(o.userData.xrayMat)x++;});assert.equal(x,0);
 g.tick(1000);g.setFocus(null);assert.equal(scene.getObjectByName('focus arrow'),undefined);g.dispose();assert.equal(scene.getObjectByName('guide overlay'),undefined);
});
