import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as T from 'three';
import {blank,catalog,make,ports,type Device,type Kind} from '../src/board.ts';
import {applianceMesh,disposeGroup,FINISH} from '../src/chassis.ts';
import {references,type Reference} from '../src/references.ts';
import {addPortHitTargets,CABLE_COLORS,portFromHits,portHighlight,sceneAppliance,sceneCableAppearance,worldSocket} from '../src/sceneCableAnchors.ts';

const devices=():Device[]=>[
 ...(Object.keys(catalog) as Kind[]).map(kind=>make(kind,0)),
 ...(Object.keys(references) as Reference[]).map(reference=>({...make('switch',0),reference})),
];

test('every socket gets one forgiving, invisible hit target that a frontal click reaches before the chassis',()=>{
 for(const d of devices()){
  if(!ports(d).length)continue; // rack power shelves have no simulated data ports
  const appliance=sceneAppliance(d,blank()),{mesh}=appliance;
  // Map-scale transforms as used by the bench and the racks.
  if(d.reference)mesh.scale.set(.125,.14,.11);else if(d.kind!=='workstation')mesh.scale.set(1.08,1.55,.95);
  if(d.kind==='workstation')mesh.rotation.y=Math.PI; // its adapter faces the rear
  const root=new T.Group();root.add(mesh);root.position.set(1,0,-2);
  try{
   const targets=addPortHitTargets(appliance,d.id);
   assert.equal(targets.length,ports(d).length,d.reference??d.kind);
   root.updateMatrixWorld(true);
   const ray=new T.Raycaster();
   for(const port of ports(d)){
    const s=appliance.sockets.get(port)!,target=targets.find(t=>t.userData.port===port)!;
    assert.equal(target.visible,false);assert.equal(target.parent,s.mesh);
    const {point,normal}=worldSocket(s);
    // From straight ahead of the face, and from slightly off the bore centre, the port wins.
    s.mesh.geometry.computeBoundingBox();
    const bb=s.mesh.geometry.boundingBox!,c=bb.getCenter(new T.Vector3()),sz=bb.getSize(new T.Vector3());
    // just outside the bore edge: at true-scale stacked jacks (1 mm wall between rows) the click must still pick this port
    const edge=s.mesh.localToWorld(new T.Vector3(c.x+sz.x*.6,c.y+sz.y*.52,s.side==='front'?bb.max.z:bb.min.z));
    for(const aim of [point,edge]){
     ray.set(aim.clone().addScaledVector(normal,3),normal.clone().negate());
     assert.deepEqual(portFromHits(ray.intersectObject(root,true)),{device:d.id,port},`${d.reference??d.kind} ${port}`);
    }
    // From behind the chassis the body is nearer: never this port (gear with ports on both faces may hit a port of the other face).
    ray.set(point.clone().addScaledVector(normal,-3),normal.clone());
    if(d.kind!=='workstation'){const r=portFromHits(ray.intersectObject(root,true));assert.ok(!r||(r.port!==port&&appliance.sockets.get(r.port)?.side!==s.side),`${d.reference??d.kind} ${port} reachable from behind`);}
   }
   // The hit box is larger than the bore in both face dimensions.
   const s=appliance.sockets.get(ports(d)[0])!,t=targets[0];
   s.mesh.geometry.computeBoundingBox();t.geometry.computeBoundingBox();
   const bore=s.mesh.geometry.boundingBox!.getSize(new T.Vector3()),hit=t.geometry.boundingBox!.getSize(new T.Vector3());
   assert.ok(hit.x>bore.x*1.3&&hit.y>bore.y*1.5);
  }finally{disposeGroup(root);}
 }
});

test('hover and selected highlights attach to the socket and never intercept rays',()=>{
 const d={...make('switch',0),reference:'qfx5120-48y' as const};
 const appliance=sceneAppliance(d,blank());
 try{
  const s=appliance.sockets.get('Fo1')!;
  const sel=portHighlight(s,0x12b76a,true),hov=portHighlight(appliance.sockets.get('Cu1')!,0xf59e0b,false);
  assert.equal(sel.parent,s.mesh);assert.ok(sel.getObjectByName('selected port fill'));
  assert.equal(hov.getObjectByName('selected port fill'),undefined);
  const hits:T.Intersection[]=[];sel.traverse(o=>o.raycast(new T.Raycaster(new T.Vector3(0,0,5),new T.Vector3(0,0,-1)),hits));
  assert.equal(hits.length,0);
 }finally{disposeGroup(appliance.mesh);}
});

test('light-environment cable palette and real-product chassis finishes',()=>{
 assert.equal(sceneCableAppearance({type:'cat6-ethernet'},true,false).color.getHex(),CABLE_COLORS['cat6-ethernet']);
 assert.equal(sceneCableAppearance({type:'os2-lc-lc',media:'fiber'},true,false).color.getHex(),0xd9a400);
 assert.equal(sceneCableAppearance({type:'om4-lc-lc',media:'fiber'},false,false).color.getHex(),CABLE_COLORS.down);
 const ver=sceneCableAppearance({type:'cat6a-ethernet'},true,true).color,orange=new T.Color(CABLE_COLORS.verified);
 assert.ok(Math.abs(ver.r-orange.r)+Math.abs(ver.g-orange.g)+Math.abs(ver.b-orange.b)<.45,'verified runs read as orange');
 const sw=applianceMesh(make('switch',0),blank());
 try{
  const chassis=sw.getObjectByName('chassis') as T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>;
  assert.equal(chassis.material.color.getHex(),new T.Color(FINISH['c9300-48p'].body).getHex());
  // Full port maps: the C9300 map mesh is drawn from its panel (48 RJ-45 + C9300-NM-8X module).
  assert.ok(sw.getObjectByName('Fo1 socket')&&sw.getObjectByName('Cu48 socket')&&sw.getObjectByName('module plate'));
 }finally{disposeGroup(sw);}
});
