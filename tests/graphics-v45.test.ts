/* v45: 3D graphics — procedural studio environment, PBR finishing by part name, LED halos and the trace comet. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as T from 'three';
import {studioScene} from '../src/graphics/studioEnv.ts';
import {finishOf,pbrFinish,syncHalos,tracePulse} from '../src/graphics/pbr.ts';

test('v45 studio environment: softboxes (overhead, two strips, rim, front card), a room and a floor — no external assets',()=>{
 const s=studioScene();const meshes:T.Mesh[]=[];s.traverse(o=>{if(o instanceof T.Mesh)meshes.push(o);});
 assert.ok(meshes.length>=7,`${meshes.length}`);
 const bright=meshes.filter(m=>{const c=(m.material as T.MeshBasicMaterial).color;return c.r>1||c.g>1||c.b>1;});
 assert.ok(bright.length>=5,'emissive softboxes brighter than 1.0 (HDR) drive the specular highlights');
 for(const m of meshes)assert.ok(!(m.material as T.MeshBasicMaterial).map,'procedural only');
});
test('v45 PBR finishing by part name: aluminium shells, stainless cages, gold contacts, heatsinks, powder-coated rack steel',()=>{
 assert.equal(finishOf('chassis'),'aluminium');assert.equal(finishOf('removable top service cover'),'aluminium');
 assert.equal(finishOf('QSFP-DD frame'),'stainless');assert.equal(finishOf('RJ45 frame'),'stainless');
 assert.equal(finishOf('RJ45 gold contact'),'gold');assert.equal(finishOf('riding heatsink'),'heatsink');
 assert.equal(finishOf('cabinet post'),'powder');assert.equal(finishOf('U rail'),'powder');assert.equal(finishOf('bench rack post'),'powder');
 assert.equal(finishOf('Cu1 link LED'),undefined,'LEDs keep their own emissive materials');
 const g=new T.Group(),mk=(name:string,color:number,metal=.3,rough=.55)=>{const m=new T.Mesh(new T.BoxGeometry(1,1,1),new T.MeshStandardMaterial({color,metalness:metal,roughness:rough}));m.name=name;g.add(m);return m.material as T.MeshStandardMaterial;};
 const silver=mk('chassis',0xc9d0d4),black=mk('front panel',0x1f2327),cage=mk('SFP+ frame',0xbcc4c9,.3,.55),pin=mk('RJ45 gold contact',0x888888),post=mk('cabinet post',0x15181b,.35,.5);
 pbrFinish(g);pbrFinish(g);
 assert.ok(silver.metalness>=.7&&silver.roughness<=.4,'light bodies read as anodised aluminium');
 assert.ok(black.metalness<=.45&&black.roughness>=.42&&black.envMapIntensity>=1.2,'dark bodies: satin powder coat that still catches the studio');
 assert.ok(cage.metalness>=.8&&cage.roughness<=.34,'stainless cages');
 assert.ok(pin.metalness===1&&pin.color.getHex()===0xd8b45a,'gold contacts');
 assert.ok(post.metalness<.3&&post.roughness>.55,'powder-coated rack steel');
});
test('v45 trace comet: core + halo + tail that follows the cable curve; halos stay black when the LED is dark',()=>{
 const p=tracePulse(.04,0x22d3ee),curve=new T.LineCurve3(new T.Vector3(0,0,0),new T.Vector3(1,0,0));
 (p.userData.place as (c:T.Curve<T.Vector3>,u:number)=>void)(curve,.5);
 const core=p.children[0];assert.ok(Math.abs(core.position.x-.5)<1e-6);
 const tail=p.children.slice(2).filter(c=>c.visible);assert.ok(tail.length>=4&&tail.every(t=>t.position.x<.5),'tail trails behind the head');
 assert.equal(syncHalos(undefined),false);
});
