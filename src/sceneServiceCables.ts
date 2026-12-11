import * as T from 'three';
import {at,type Board} from './board.ts';
import {CABLE_STYLE} from './cabling.ts';
import {minBendM} from './cableSpec.ts';
import {cordRetention,serviceCables} from './service.ts';
import {roundedPath,sceneCableCurve,worldSocket,type SceneAppliance} from './sceneCableAnchors.ts';

export type SceneServiceCableOptions={radius:number;mode?:'real'|'slim'|'ghost'|'indicators';curves?:Map<string,T.Curve<T.Vector3>>};
const HEAD_GEO=new T.BoxGeometry(.034,.026,.024),POWER_HEAD=new T.MeshStandardMaterial({color:0x16181b,roughness:.6}),CONSOLE_HEAD=new T.MeshStandardMaterial({color:0x3b82f6,roughness:.55}),CLIP_GEO=new T.TorusGeometry(.026,.0018,4,12),CLIP_MAT=new T.MeshStandardMaterial({color:0xc9d1d6,metalness:.6,roughness:.35});
/** Service cords use the same live sockets and cable-picking contract as data runs; heads and clips are shared assets. */
export function addSceneServiceCables(layer:T.Object3D,board:Board,appliances:ReadonlyMap<string,SceneAppliance>,options:SceneServiceCableOptions):void{
 const mode=options.mode??'slim';
 for(const c of serviceCables(board)){
  const a=appliances.get(c.a.device)?.service?.get(c.a.port),b=appliances.get(c.b.device)?.service?.get(c.b.port);if(!a||!b)continue;
  const A=worldSocket(a),B=worldSocket(b),ao=A.point.clone().addScaledVector(A.normal,.06),bo=B.point.clone().addScaledVector(B.normal,.06);
  const points=[A.point.clone(),ao,new T.Vector3(bo.x,ao.y,ao.z),new T.Vector3(bo.x,bo.y,ao.z),bo,B.point.clone()].filter((p,i,all)=>i===0||p.distanceTo(all[i-1])>1e-4);
  const curve=points.length>2?roundedPath(points,.03):sceneCableCurve(A,B,false,c.type?minBendM(c.type):0);options.curves?.set(c.id,curve);
  const run=new T.Mesh(new T.TubeGeometry(curve,24,options.radius*(c.media==='power'?1.3:.8),6,false),new T.MeshStandardMaterial({color:new T.Color(CABLE_STYLE[c.type!]?.color??'#64748b'),roughness:.6,metalness:.05,...(mode==='ghost'?{transparent:true,opacity:.25,depthWrite:false}:{})}));
  run.name=`${c.media} cord ${c.id}`;run.raycast=()=>{};run.userData={cableId:c.id,serviceCableId:c.id,curve,ownerCable:c.id,ownCableGeometry:true,ownCableMaterial:true};
  if(mode==='indicators'){run.visible=false;run.userData.indicatorRun=true;}layer.add(run);
  if(mode==='indicators')continue;
  for(const [socket,end] of [[a,c.a],[b,c.b]] as const){const w=worldSocket(socket),device=at(board,end.device),head=new T.Mesh(HEAD_GEO,c.media==='power'?POWER_HEAD:CONSOLE_HEAD);head.position.copy(w.point).addScaledVector(w.normal,.012);head.lookAt(w.point.clone().add(w.normal));head.raycast=()=>{};head.name=`cord head ${c.id}`;head.userData.ownerCable=c.id;layer.add(head);
   const retention=device?cordRetention(device,end.port):'none';if(retention!=='none'){const clip=new T.Mesh(CLIP_GEO,CLIP_MAT);clip.position.copy(head.position).addScaledVector(w.normal,-.004);clip.quaternion.copy(head.quaternion);clip.raycast=()=>{};clip.name=`cord retention ${retention}`;clip.userData.ownerCable=c.id;layer.add(clip);}
  }
 }
}
