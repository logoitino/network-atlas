import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as T from 'three';
import {blank,catalog,make,ports,type Device,type Kind} from '../src/board.ts';
import {disposeGroup,meshUsesPanel} from '../src/chassis.ts';
import {panelSpec} from '../src/panels.ts';
import {references,type Reference} from '../src/references.ts';
import {sceneAppliance,sceneCableAppearance,sceneCableCurve,worldSocket,type SceneAnchor} from '../src/sceneCableAnchors.ts';

function near(actual:T.Vector3,expected:T.Vector3,tolerance=1e-7){
 assert.ok(actual.distanceTo(expected)<tolerance,`${actual.toArray()} != ${expected.toArray()}`);
}

test('every simulated port has a distinct corresponding socket on the rendered map mesh',()=>{
 const devices:Device[]=[
  ...(Object.keys(catalog) as Kind[]).map(kind=>make(kind,0)),
  ...(Object.keys(references) as Reference[]).map(reference=>({...make('switch',0),reference})),
 ];
 for(const d of devices){
  const {mesh,sockets}=sceneAppliance(d,blank());
  try{
   assert.deepEqual([...sockets.keys()],ports(d),d.reference??d.kind);
   assert.equal(new Set([...sockets.values()].map(x=>x.mesh)).size,sockets.size);
   for(const [slot,socket] of sockets){
    const {point,normal}=worldSocket(socket);
    if(meshUsesPanel(d)){
     // Panel-driven AP/phone defaults: the bore carries its slot and face (the desk phone's jacks are on its back).
     assert.equal(socket.mesh.userData.socket,slot);assert.equal(socket.mesh.name,`${slot} socket`);
     near(normal,new T.Vector3(0,0,socket.side==='rear'?-1:1));
     assert.equal(socket.side,d.kind==='phone'||/^rear/i.test(panelSpec(d).view)||panelSpec(d).rearJacks?.some(j=>j.slot===slot)?'rear':'front');
     continue;
    }
    // the OOB management jack (Mgmt0) sits on the rear service strip of non-panel meshes too
    if(slot==='Mgmt0'){const r=Boolean(panelSpec(d).rearJacks?.some(j=>j.slot==='Mgmt0'));assert.equal(socket.side,r?'rear':'front');near(normal,new T.Vector3(0,0,r?-1:1));continue;}
    assert.equal(socket.side,d.kind==='workstation'?'rear':'front');
    near(normal,new T.Vector3(0,0,d.kind==='workstation'?-1:1));
    if(d.reference){
     assert.equal(socket.mesh.parent?.userData.slot,slot);
     assert.equal(socket.mesh.name,'cage bore');
    }else if(d.kind==='workstation'){
     assert.equal(socket.mesh.parent?.name,'Simulated USB-C Ethernet adapter');
     assert.ok(point.z<-.24,'the adapter is at the rear of the chassis');
    }else{
     const index=ports(d).indexOf(slot);
     near(point,new T.Vector3(-.36+index*.14,-.01,.537));
    }
   }
  }finally{disposeGroup(mesh);}
 }
});

test('reference cage anchors follow rack scale, bench yaw, stack height, and live moves',()=>{
 const d:Device={...make('switch',0),reference:'nexus-93180yc-fx3'};
 const appliance=sceneAppliance(d,blank()),{mesh}=appliance;
 const tier=new T.Group();tier.add(mesh);
 try{
  const cu1=appliance.sockets.get('Cu1')!,cu2=appliance.sockets.get('Cu2')!,fo1=appliance.sockets.get('Fo1')!;
  mesh.scale.set(.108,.082,.084);mesh.position.set(1.74,1.395,0);
  // Nexus Fo1 is the upper QSFP cage. The opening (not the panel or the bezel) is z=6.286.
  near(worldSocket(fo1).point,new T.Vector3(1.74+2.98*.108,1.395+.17*.082,6.286*.084));
  assert.ok(worldSocket(cu1).point.y>worldSocket(cu2).point.y);
  assert.ok(worldSocket(fo1).point.x>worldSocket(cu1).point.x);

  mesh.scale.set(.125,.14,.11);mesh.position.set(0,.42,0);
  tier.position.set(3,0,-2);tier.rotation.y=Math.PI/2;
  const anchor=worldSocket(fo1);
  near(anchor.point,new T.Vector3(3+6.286*.11,.42+.17*.14,-2-2.98*.125));
  near(anchor.normal,new T.Vector3(1,0,0));
  tier.position.add(new T.Vector3(-1.7,0,2.25));
  const moved=worldSocket(fo1);
  near(moved.point,anchor.point.clone().add(new T.Vector3(-1.7,0,2.25)));
  near(moved.normal,anchor.normal);
  const other={point:new T.Vector3(-1,.25,-1),normal:new T.Vector3(0,0,-1)};
  const route=sceneCableCurve(moved,other);
  near(route.getPointAt(0),moved.point);near(route.getPointAt(1),other.point);
 }finally{disposeGroup(tier);}
});

test('flexible runs leave both sockets facing out and maintain a modest floor-safe span',()=>{
 const a:SceneAnchor={point:new T.Vector3(-1,.04,0),normal:new T.Vector3(0,0,-1)};
 const b:SceneAnchor={point:new T.Vector3(2,.075,0),normal:new T.Vector3(0,0,1)};
 const route=sceneCableCurve(a,b);
 near(route.getPoint(0),a.point);near(route.getPoint(1),b.point);
 assert.ok(route.getTangent(0).dot(a.normal)>.99);
 assert.ok(route.getTangent(1).dot(b.normal)<-.99);
 assert.ok(route.getLength()<a.point.distanceTo(b.point)*1.12);
 assert.ok(route.getPoints(24).every(p=>p.y>=.036));
 const tube=new T.TubeGeometry(route,24,.015,7,false);
 try{assert.ok(tube.attributes.position.array.every(Number.isFinite));}finally{tube.dispose();}
});

test('typed DAC renders as copper twinax rather than legacy fiber, including when down or verified',()=>{
 const dac={type:'sfp28-dac',media:'fiber'} as const,om4={type:'om4-lc-lc',media:'fiber'} as const;
 const up=sceneCableAppearance(dac,true,false),fiber=sceneCableAppearance(om4,true,false);
 assert.equal(up.medium,'copper');assert.equal(fiber.medium,'fiber');
 assert.equal(sceneCableAppearance({media:'fiber'},true,false).medium,'fiber');
 assert.ok(up.gauge>fiber.gauge);
 assert.notEqual(up.color.getHex(),fiber.color.getHex());
 assert.notEqual(fiber.color.getHex(),sceneCableAppearance({type:'os2-lc-lc',media:'fiber'},true,false).color.getHex());
 assert.notEqual(up.color.getHex(),sceneCableAppearance(dac,false,false).color.getHex());
 assert.notEqual(sceneCableAppearance(dac,true,true).color.getHex(),sceneCableAppearance(om4,true,true).color.getHex());
});
