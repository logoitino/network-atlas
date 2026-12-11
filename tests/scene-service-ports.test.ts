import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as T from 'three';
import {blank,make,type Device} from '../src/board.ts';
import {sceneAppliance,sceneSocket,addPortHitTargets,portFromHits,worldSocket} from '../src/sceneCableAnchors.ts';
import {servicePorts} from '../src/service.ts';
import {removeSceneCableObjects} from '../src/sceneCableLifecycle.ts';
import {createGuide,ghostAnchors,newCableIds} from '../src/sceneGuide.ts';

test('3D power, console and PDU sockets can be picked on their physical face after parent transforms',()=>{
 const devices:Device[]=[{...make('switch',0),modelKey:'c9300-48p'},{...make('power',1),modelKey:'pdu-1u-c13c19'},{...make('power',3),modelKey:'pdu-0u-ap8868',zeroU:{side:'left'}},make('workstation',2)];
 for(const d of devices){const a=sceneAppliance(d,blank()),root=new T.Group();root.add(a.mesh);root.position.set(2,1,-3);root.rotation.y=.4;a.mesh.scale.set(.75,1.2,.8);const targets=addPortHitTargets(a,d.id,true);root.updateMatrixWorld(true);
  assert.equal(targets.length,a.sockets.size+(a.service?.size??0));
  for(const p of servicePorts(d)){const sk=sceneSocket(a,p.port)!;assert.equal(sk,a.service!.get(p.port));const target=targets.find(t=>t.userData.port===p.port)!;assert.equal(target.parent,sk.mesh);assert.equal(target.visible,false);
   const {point,normal}=worldSocket(sk),ray=new T.Raycaster(point.clone().addScaledVector(normal,1),normal.clone().negate());assert.deepEqual(portFromHits(ray.intersectObject(root,true)),{device:d.id,port:p.port},`${d.modelKey??d.kind} ${p.port}`);
  }
 }
});

test('carried console lead, ghost and focus anchor to the actual service socket and follow its move',()=>{
 const b=blank(),sw={...make('switch',0),id:'sw',modelKey:'c9300-48p' as const},pc={...make('workstation',1),id:'pc'};b.devices=[sw,pc];const scene=new T.Scene(),apps=new Map(b.devices.map(d=>[d.id,sceneAppliance(d,b)]));for(const a of apps.values())scene.add(a.mesh);apps.get('pc')!.mesh.position.x=2;scene.updateMatrixWorld(true);
 const cam=new T.PerspectiveCamera(),controls={target:new T.Vector3(),update(){}};const g=createGuide({scene,cam,controls,appliances:apps,centers:new Map(b.devices.map(d=>[d.id,{pos:apps.get(d.id)!.mesh.position.clone(),halfH:.2}])),reduced:()=>true,racked:()=>false});g.refresh(b);
 const held={a:{device:'sw',port:'Con1'},type:'console-rollover' as const};g.setHeld(held);const boot=scene.getObjectByName('held plug')!;assert.ok(boot);const before=boot.position.clone(),sk=sceneSocket(apps.get('sw'),'Con1')!,socket=worldSocket(sk);assert.ok(boot.position.distanceTo(socket.point.clone().addScaledVector(socket.normal,.024))<1e-8);assert.ok(scene.getObjectByName('held lead'));
 apps.get('sw')!.mesh.position.y+=.5;scene.updateMatrixWorld(true);g.refresh({...b});assert.ok(scene.getObjectByName('held plug')!.position.distanceTo(before.clone().add(new T.Vector3(0,.5,0)))<1e-8);
 const anchors=ghostAnchors(apps,{a:held.a,b:{device:'pc',port:'Usb1'},type:held.type})!;assert.ok(anchors);assert.ok(anchors.a.point.distanceTo(worldSocket(sk).point)<1e-8);g.setFocus({device:'sw',port:'Con1'});assert.equal(g.probe().port,'Con1');g.setHeld(null);assert.equal(scene.getObjectByName('held plug'),undefined);g.dispose();
});

test('service arrival animations include only new IDs and removal fades survive cache disposal',()=>{
 const b=blank(),c={id:'console',a:{device:'a',port:'Con1'},b:{device:'b',port:'Usb1'},media:'console' as const,type:'console-rollover' as const};const next={...b,serviceCables:[c]};assert.deepEqual([...newCableIds(b,next)],['console']);assert.equal(newCableIds(next,{...next}).size,0);assert.equal(newCableIds(undefined,next).size,0);
 const scene=new T.Scene(),g=createGuide({scene,cam:new T.PerspectiveCamera(),controls:{target:new T.Vector3(),update(){}},appliances:new Map(),centers:new Map(),reduced:()=>false,racked:()=>false}),layer=new T.Group();scene.add(layer);const curve=new T.LineCurve3(new T.Vector3(),new T.Vector3(1,0,0)),run=new T.Mesh(new T.TubeGeometry(curve,8,.01,4),new T.MeshStandardMaterial());run.userData.cableId=c.id;layer.add(run);
 g.fadeRemoved(layer,new Set());const fade=scene.getObjectByName('removed cable fade') as T.Mesh;assert.ok(fade);assert.notEqual(fade.geometry,run.geometry);assert.notEqual(fade.material,run.material);assert.equal(fade.userData.cableId,undefined,'removed cord cannot compete with live cable picking');removeSceneCableObjects([run]);assert.ok(fade.parent,'cache cleanup must preserve the removal animation');let disposals=0;fade.geometry.addEventListener('dispose',()=>disposals++);g.tick(performance.now()+300);assert.equal(fade.parent,null);assert.equal(disposals,1);g.dispose();
});
