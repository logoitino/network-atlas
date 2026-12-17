import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {pbrFinish,finishOf} from '../src/graphics/pbr.ts';
import {keepGearClear} from '../src/graphics/precision.ts';
import {studioStage} from '../src/graphics/studioStage.ts';

test('staged switches stay ahead of the ground haze on first fit and on a distant orbit',()=>{
 const f=new T.Fog(0xffffff,16,40),b=new T.Box3(new T.Vector3(-2,0,-15),new T.Vector3(0,2,15));
 const s=b.getBoundingSphere(new T.Sphere());
 for(const z of [43,53,110]){const eye=new T.Vector3(7,10,z);keepGearClear(f,eye,s,6);
  assert.ok(f.near>=eye.distanceTo(s.center)+s.radius&&f.far>f.near);}
});

test('reference lids and fan faceplates catch soft edge highlights only at inspection LOD',()=>{
 const g=new T.Group();g.userData.inspect=true;
 const make=(name:string)=>{const o=new T.Mesh(new T.BoxGeometry(10,.08,8),new T.MeshStandardMaterial());o.name=name;g.add(o);return o;};
 const shell=make('service lid'),fan=make('fan faceplate'),led=make('fan LED'),port=make('RJ45 frame');
 const a=new T.Box3().setFromObject(shell);pbrFinish(g);assert.equal(finishOf(shell.name),'aluminium');
 for(const o of [shell,fan]){assert.ok(o.geometry.attributes.position.count>24);assert.ok(o.geometry.attributes.position.count<=900);}
 const b=new T.Box3().setFromObject(shell);assert.ok(a.min.distanceTo(b.min)<1e-5&&a.max.distanceTo(b.max)<1e-5);
 assert.equal(led.geometry.attributes.position.count,24);assert.equal(port.geometry.attributes.position.count,24);
 const once=shell.geometry;pbrFinish(g);assert.equal(shell.geometry,once);
 const map=new T.Group(),far=make('service lid');map.add(far);pbrFinish(map);assert.equal(far.geometry.attributes.position.count,24);
});
test('turntable seats the contact shade, never blocks inspection below and detaches cleanly',()=>{
 const scene=new T.Scene(),stage=studioStage(scene);stage.fit(new T.Box3(new T.Vector3(-5,-1,-2),new T.Vector3(5,1,2)));
 const plate=stage.group.getObjectByName('turntable')!,shade=stage.group.getObjectByName('turntable contact shadow')!;
 assert.ok(shade.position.y>plate.position.y&&shade.position.y<-.98);
 stage.setEyeHeight(2);assert.ok(stage.group.visible);stage.setEyeHeight(-4);assert.ok(!stage.group.visible);
 stage.setEyeHeight(0);assert.ok(stage.group.visible);stage.dispose();assert.equal(scene.children.length,0);
});
