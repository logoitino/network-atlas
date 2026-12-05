import * as T from 'three';
import {ports,type Board,type Cable,type Device} from './board.ts';
import {applianceMesh} from './chassis.ts';

export type PortSocket={mesh:T.Mesh;side:'front'|'rear'};
export type SceneAppliance={mesh:T.Group;sockets:ReadonlyMap<string,PortSocket>};
export type SceneAnchor={point:T.Vector3;normal:T.Vector3};

/** Use the ports on the actual map mesh, not the differently scaled 360° teardown. */
export function sceneAppliance(d:Device,b:Board):SceneAppliance{
 const mesh=applianceMesh(d,b),sockets=new Map<string,PortSocket>();
 if(d.reference){
  for(const cage of mesh.children){
   const {mapped,slot,side}=cage.userData;
   if(!mapped||!ports(d).includes(slot)||(side!=='front'&&side!=='rear'))continue;
   const bore=cage.getObjectByName('cage bore');
   if(bore instanceof T.Mesh)sockets.set(slot,{mesh:bore,side});
  }
 }else if(d.kind==='workstation'){
  // The compact workstation has no native jack. Draw the pilot's simulated USB-C adapter at the rear edge.
  const adapter=new T.Group();adapter.name='Simulated USB-C Ethernet adapter';adapter.position.set(.22,.03,-.25);mesh.add(adapter);
  const housing=new T.Mesh(new T.BoxGeometry(.095,.061,.080),new T.MeshStandardMaterial({color:0x869aa3,metalness:.45,roughness:.48}));
  const jack=new T.Mesh(new T.BoxGeometry(.062,.037,.014),new T.MeshStandardMaterial({color:0x182326}));
  jack.name='Cu1 socket';jack.position.z=-.041;adapter.add(housing,jack);
  sockets.set('Cu1',{mesh:jack,side:'rear'});
 }else{
  // Legacy compact appliance sockets have no slot metadata. Select the bore boxes, not the LED or bezel,
  // then bind left-to-right using the same canonical slot order as applianceMesh.
  const bores=mesh.children.filter((o):o is T.Mesh<T.BoxGeometry>=>{
   if(!(o instanceof T.Mesh&&o.geometry instanceof T.BoxGeometry))return false;
   const {width,height,depth}=o.geometry.parameters;
   return width===.09&&height===.038&&depth===.024;
  }).sort((a,b)=>a.position.x-b.position.x);
  const slots=ports(d);
  if(bores.length===slots.length)slots.forEach((slot,i)=>sockets.set(slot,{mesh:bores[i],side:'front'}));
 }
 return {mesh,sockets};
}

/** Center of the socket's outward face, in world space after all parent transforms. */
export function worldSocket({mesh,side}:PortSocket):SceneAnchor{
 if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();
 const bounds=mesh.geometry.boundingBox!,front=side==='front';
 const point=bounds.getCenter(new T.Vector3());point.z=front?bounds.max.z:bounds.min.z;
 mesh.localToWorld(point);
 const normal=new T.Vector3(0,0,front?1:-1).applyNormalMatrix(new T.Matrix3().getNormalMatrix(mesh.matrixWorld));
 return {point,normal};
}

const sheath={
 'cat6-ethernet':{color:0x7ee0b1,medium:'copper',gauge:1,roughness:.54},
 'cat6a-ethernet':{color:0x61c9a1,medium:'copper',gauge:1.12,roughness:.54},
 'om4-lc-lc':{color:0x7ad9ff,medium:'fiber',gauge:.82,roughness:.42},
 'os2-lc-lc':{color:0xf1d266,medium:'fiber',gauge:.82,roughness:.42},
 'sfp28-dac':{color:0xa4aab7,medium:'copper',gauge:1.26,roughness:.76},
} as const;

export function sceneCableAppearance(c:Pick<Cable,'type'|'media'>,up:boolean,verified:boolean){
 // media is the legacy connection lane; a typed DAC uses that cage but has a copper twinax jacket.
 const profile=sheath[c.type??(c.media==='fiber'?'om4-lc-lc':'cat6-ethernet')];
 const color=new T.Color(profile.color);
 if(verified)color.lerp(new T.Color(0xffe083),.58);
 else if(!up)color.lerp(new T.Color(0xe8736b),.58);
 return {...profile,color};
}

/** A continuous, slightly slack run whose end tangents follow the two physical jack normals. */
export function sceneCableCurve(a:SceneAnchor,b:SceneAnchor,twinax=false):T.CurvePath<T.Vector3>{
 const span=a.point.distanceTo(b.point),lead=T.MathUtils.clamp(span*.21,.032,.31);
 const head=a.point.clone().addScaledVector(a.normal,lead),tail=b.point.clone().addScaledVector(b.normal,lead);
 const middle=head.clone().lerp(tail,.5);
 // Limit droop near the network floor, in particular for a workstation's low adapter.
 middle.y-=Math.min(twinax?.08:.17,span*(twinax?.029:.055),Math.max(0,middle.y-.036));
 const tangent=tail.clone().sub(head).multiplyScalar(.19);
 const floorClearance=Math.max(0,middle.y-.036);
 tangent.y=T.MathUtils.clamp(tangent.y,-floorClearance,floorClearance);
 const cable=new T.CurvePath<T.Vector3>();
 cable.add(new T.CubicBezierCurve3(a.point,head,middle.clone().sub(tangent),middle));
 cable.add(new T.CubicBezierCurve3(middle,middle.clone().add(tangent),tail,b.point));
 return cable;
}
