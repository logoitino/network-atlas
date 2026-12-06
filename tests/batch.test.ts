import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {deviceLod,rackLod,rebatch,unbatch} from '../src/batch.ts';
import {sceneAppliance} from '../src/sceneCableAnchors.ts';
import {make,blank} from '../src/board.ts';

test('deviceLod tolerates meshes that were never batched (swap bench / 3D bench crash)', ()=>{
 const cam=new T.PerspectiveCamera(45,1,.1,100);cam.position.set(0,0,5);cam.updateMatrixWorld();
 const g=new T.Group();g.add(new T.Mesh(new T.BoxGeometry(1,1,1),new T.MeshStandardMaterial()));
 assert.doesNotThrow(()=>deviceLod([{mesh:g}],cam));
 assert.doesNotThrow(()=>rackLod([g],cam));
});
test('batched device: parts stay pickable, drawn through merged meshes; unbatch restores them', ()=>{
 const d={...make('switch',0),modelKey:'c9300-48p'} as never,b={...blank(),devices:[d]};
 const {mesh}=sceneAppliance(d,b);
 const merged=mesh.children.filter(o=>o.name==='live batch');assert.ok(merged.length>0,'device has merged batches');
 let hidden=0;mesh.traverse(o=>{if(o.userData.batched){hidden++;assert.equal(o.visible,false);}});assert.ok(hidden>10);
 unbatch(mesh);let back=0;mesh.traverse(o=>{if(o.name==='live batch')back++;});assert.equal(back,0);
 assert.ok(rebatch(mesh)>10);
 const cam=new T.PerspectiveCamera(45,1,.1,500);cam.position.set(0,0,200);cam.updateMatrixWorld();
 assert.doesNotThrow(()=>deviceLod([{mesh}],cam));
});
