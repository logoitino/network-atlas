import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as T from 'three';
import {blank,deviceUnits,make,ports,type Board,type Device,type Kind} from '../src/board.ts';
import {applianceMesh,disposeGroup,inspectMesh,meshUsesPanel,panelFanCount,panelInspectAnchors,panelMesh} from '../src/chassis.ts';
import {applianceModels,type ApplianceKind} from '../src/references.ts';
import {panelSpec,RACK_FACE_W} from '../src/panels.ts';
import {ORV3_UNIT_3D} from '../src/chassis.ts';
import {addPortHitTargets,portFromHits,sceneAppliance,worldSocket} from '../src/sceneCableAnchors.ts';

const all=():Device[]=>(Object.keys(applianceModels) as ApplianceKind[]).flatMap(kind=>applianceModels[kind].map(m=>({...make(kind as Kind,0),modelKey:m.key})));
const tag=(d:Device)=>`${d.kind}/${d.modelKey}`;
function withBoard(d:Device):Board{const b=blank();b.devices=[d];return b;}

test('every catalog model of every kind builds map and 360° meshes with one socket per simulated slot',()=>{
 for(const d of all()){
  const b=withBoard(d),map=applianceMesh(d,b),inspect=inspectMesh(d,b);
  try{
   assert.ok(map.children.length>=4&&inspect.children.length>=4,tag(d));
   const appliance=sceneAppliance(d,b);
   try{assert.deepEqual([...appliance.sockets.keys()],[...ports(d)],tag(d));}finally{disposeGroup(appliance.mesh);}
   if(meshUsesPanel(d)){
    for(const slot of ports(d)){
     const count=(g:T.Object3D)=>{let n=0;g.traverse(o=>{if(o.userData?.socket===slot)n++;});return n;};
     assert.equal(count(map),1,`${tag(d)} map ${slot}`);assert.equal(count(inspect),1,`${tag(d)} inspect ${slot}`);
    }
    const anchors=panelInspectAnchors(d,b);
    for(const slot of ports(d))assert.ok(anchors.has(slot),`${tag(d)} anchor ${slot}`);
    // Every jack on the 2D panels (I/O face + the other face of rack gear) exists in 3D, simulated or not.
    const sp=panelSpec(d),jacks=sp.jacks.length+(sp.shape==='rack'?panelSpec(d,{side:/^rear/i.test(sp.view)?'front':'rear'}).jacks.length:0);let groups=0;inspect.traverse(o=>{if(o.userData?.physical)groups++;});
    assert.equal(groups,jacks,tag(d));
   }
  }finally{disposeGroup(map);disposeGroup(inspect);}
 }
});

test('panel sockets follow the 2D jack layout on the right face; rack height follows deviceUnits',()=>{
 for(const d of all().filter(meshUsesPanel)){
  const spec=panelSpec(d),b=withBoard(d),appliance=sceneAppliance(d,b);
  try{
   const rearIO=/^rear/i.test(spec.view);
   for(const [slot,s] of appliance.sockets){
    const jack=[...spec.jacks,...(spec.rearJacks??[])].find(j=>j.slot===slot)!;
    const onRear=Boolean(spec.rearJacks?.some(j=>j.slot===slot));
    if(spec.shape==='rack'||spec.shape==='tower')assert.equal(s.side,onRear?'rear':rearIO?'rear':'front',`${tag(d)} ${slot}`);
    if(spec.shape==='ap'||spec.shape==='disk')assert.equal(s.side,'front');
    if(spec.shape==='phone')assert.equal(s.side,'rear');
    // Horizontal order matches the panel; a rear face is seen mirrored from the front of the chassis.
    const others=(onRear?spec.rearJacks??[]:spec.jacks).filter(j=>j.slot&&j.slot!==slot&&Math.abs((j.x+j.w/2)-(jack.x+jack.w/2))>1);
    for(const o of others){
     const a=worldSocket(s).point.x,bx=worldSocket(appliance.sockets.get(o.slot!)!).point.x;
     const mirror=s.side==='rear'&&spec.shape!=='phone'?-1:1;
     assert.equal(Math.sign(bx-a),Math.sign(((o.x+o.w/2)-(jack.x+jack.w/2))*mirror),`${tag(d)} ${slot}→${o.slot}`);
    }
   }
   if(spec.shape==='rack'&&!/^shelf-/.test(d.modelKey??'')){ // cantilever shelves are a tray + lip, not a 1U box
    const chassis=appliance.mesh.getObjectByName('chassis') as T.Mesh;
    const size=new T.Box3().setFromObject(chassis).getSize(new T.Vector3());
    const orv3=spec.rackStandard==='orv3';
    assert.ok(Math.abs(size.y-((deviceUnits(d)||spec.h/44)*(orv3?ORV3_UNIT_3D:.09)-.008))<1e-6,`${tag(d)} height`);
    assert.ok(Math.abs(size.x-1.08*spec.w/RACK_FACE_W)<1e-6,`${tag(d)} width`);
    const front=new T.Box3().setFromObject(chassis).max.z;
    assert.ok(Math.abs(front-.505)<1e-6,'rack gear mounts flush at the front rails');
   }
  }finally{disposeGroup(appliance.mesh);}
 }
});

test('every panel socket gets a hit target that a straight-on click reaches first',()=>{
 for(const d of all().filter(meshUsesPanel)){
  const appliance=sceneAppliance(d,withBoard(d)),root=new T.Group();root.add(appliance.mesh);root.position.set(.5,0,-1);
  try{
   addPortHitTargets(appliance,d.id);root.updateMatrixWorld(true);const ray=new T.Raycaster();
   for(const [port,s] of appliance.sockets){
    const {point,normal}=worldSocket(s);
    ray.set(point.clone().addScaledVector(normal,3),normal.clone().negate());
    assert.deepEqual(portFromHits(ray.intersectObject(root,true)),{device:d.id,port},`${tag(d)} ${port}`);
   }
  }finally{disposeGroup(root);}
 }
});

test('panel inspector reflects live state: pulled PSU and fan trays move out, optics seat in Fo cages',()=>{
 const d:Device={...make('server',0),modelKey:'dl380-g11',psus:[true,false],pulledFan:2,optics:{Fo1:'SR'}}; /* a seated SR in OCP port 1 */
 const m=panelMesh(d,withBoard(d),'inspect');
 try{
  const bay=(n:number)=>m.getObjectByName(`PSU bay ${n}`)!;
  assert.equal(bay(1).position.length(),0);assert.ok(bay(2).position.z<0,'rear PSU 2 slides out of the rear');
  assert.equal(panelFanCount(d),4);assert.ok(m.getObjectByName('Fan tray 2')!.position.length()>0);
  assert.ok(m.getObjectByName('module-Fo1')?.getObjectByName('transceiver body'));
 }finally{disposeGroup(m);}
 const sw:Device={...make('switch',0),modelKey:'c9500-48y4c'},m2=panelMesh(sw,withBoard(sw),'inspect');
 try{assert.ok(m2.getObjectByName('PSU bay 1')&&m2.getObjectByName('Fan tray 3'));assert.ok(m2.getObjectByName('Top Cover')?.userData.explode);}finally{disposeGroup(m2);}
});
