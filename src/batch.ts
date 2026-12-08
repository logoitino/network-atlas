import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
/* Live draw-call batching for 3D devices.
   A built device keeps every part as its own mesh (picking, poses, swaps, LEDs need them), but draws them through a few
   merged meshes, one per material: the originals stay in the graph, hidden (raycasting ignores visibility), flagged
   `userData.batched`. Anything that animates on its own (blinking LEDs, cables, hit targets) stays separate. When a
   device's parts change (plugs seated, LED colours, swap poses), call rebatch(root) — or unbatch(root) while a part is
   being dragged, so it moves for real. */
const matKey=(m:T.Material)=>{const s=m as T.MeshStandardMaterial;return `${m.uuid}`+(s.map?.uuid??'');};
/** Same look = same key, across devices (each device builds its own material instances). */
const lookKey=(m:T.Material)=>{const s=m as T.MeshStandardMaterial;return `${m.type}|${s.color?.getHex()}|${s.emissive?.getHex()}|${s.emissiveIntensity}|${s.metalness}|${s.roughness}|${m.side}|${s.map?.uuid??''}|${s.envMapIntensity}|${(m as T.MeshBasicMaterial).toneMapped}`;};
const BATCH='live batch',CROSS='rack batch',DETAIL_R=.012,MEDIUM_R=.05;
function eligible(o:T.Object3D,root:T.Object3D,cross=false):o is T.Mesh{
 if(!(o instanceof T.Mesh)||o instanceof T.InstancedMesh||Array.isArray(o.material)||!o.geometry.index)return false;
 const m=o.material as T.Material;if(m.visible===false||(m.transparent&&!(cross&&o.userData.decal))||(m as T.MeshBasicMaterial).wireframe||o.name===CROSS||(!cross&&(o.name===BATCH||o.name==='merged static')))return false;
 const u=o.userData;if(u.cableId||u.portHit||u.blinkLed||u.statusLed||u.noBatch)return false;
 if(u.portLed&&((u.blinkHz as number)>0||u.ledColor==='off'))return false;
 for(let cur:T.Object3D|null=o;cur;cur=cur.parent){if(!cur.visible)return false;if(!cross&&cur!==root&&cur.userData?.deviceId)return false;if(cur===root)return true;}
 return false;
}
/** Small part (jack, LED, screw, latch, plug): its world-space bounding radius is under DETAIL_R. Merged meshes carry the flag. */
/** LOD tier of a part by its world-space bounding radius: 2 = small (jack, LED, screw, latch), 1 = medium (drive carrier,
    PSU face, module plate), 0 = body. Merged meshes carry their tier. */
export function lodTier(o:T.Mesh):0|1|2|3{if(o.userData.lodTier!==undefined)return o.userData.lodTier;const g=o.geometry;if(!g.boundingSphere)g.computeBoundingSphere();const r=g.boundingSphere!.radius*o.matrixWorld.getMaxScaleOnAxis();return r<DETAIL_R?2:r<MEDIUM_R?1:0;}
export const isDetail=(o:T.Mesh)=>lodTier(o)>0;
export function unbatch(root:T.Object3D){
 const old:T.Object3D[]=[];root.traverse(o=>{if(o.name===BATCH)old.push(o);else if(o.userData?.batched){o.visible=true;delete o.userData.batched;}});
 for(const o of old){o.removeFromParent();(o as T.Mesh).geometry.dispose();}
 delete root.userData.batchedAt;
}
/** Merge the device's static-for-now meshes per material. Returns the number of meshes now drawn through batches. */
export function rebatch(root:T.Object3D):number{
 unbatch(root);root.updateMatrixWorld(true);const inv=root.matrixWorld.clone().invert(),groups=new Map<string,T.Mesh[]>();
 root.traverse(o=>{if(eligible(o,root)){const k=matKey(o.material as T.Material)+'|'+lodTier(o);(groups.get(k)??groups.set(k,[]).get(k)!).push(o);}});
 let n=0;const m4=new T.Matrix4();
 for(const list of groups.values()){if(list.length<2)continue;
  const geos=list.map(m=>{const g=m.geometry.clone();g.applyMatrix4(m4.multiplyMatrices(inv,m.matrixWorld));for(const k of Object.keys(g.attributes))if(!['position','normal','uv'].includes(k))g.deleteAttribute(k);if(!g.attributes.uv)g.setAttribute('uv',new T.BufferAttribute(new Float32Array(g.attributes.position.count*2),2));g.clearGroups();return g;});
  const out=mergeGeometries(geos,false);geos.forEach(g=>g.dispose());if(!out)continue;
  const b=new T.Mesh(out,list[0].material);b.name=BATCH;b.userData.lodTier=lodTier(list[0]);b.raycast=()=>{};b.castShadow=list[0].castShadow;b.receiveShadow=list[0].receiveShadow;b.matrixAutoUpdate=false;root.add(b);
  for(const x of list){x.visible=false;x.userData.batched=true;}n+=list.length;}
 root.userData.batchedAt=performance.now();return n;
}

/** Rack-level batching across devices (static rack scenes): every still-visible mesh in the rack — device batches,
    merged statics, frame parts — merged per material. Device meshes point back here (userData.batchRoot) so a swap pose
    releases the rack batch first and restores it afterwards. */
export function unbatchRack(root:T.Object3D){
 const old:T.Object3D[]=[];root.traverse(o=>{if(o.name===CROSS)old.push(o);else if(o.userData?.rackBatched){o.visible=o.userData.lodTier!==3;delete o.userData.rackBatched;}});
 for(const o of old){o.removeFromParent();(o as T.Mesh).geometry.dispose();}
}
export function rebatchRack(root:T.Object3D):number{
 unbatchRack(root);root.updateMatrixWorld(true);const inv=root.matrixWorld.clone().invert(),groups=new Map<string,T.Mesh[]>();
 const loose1:T.Object3D[]=[],loose2:T.Object3D[]=[];
 root.traverse(o=>{if(o.userData?.deviceId&&o!==root)o.userData.batchRoot=root;
  if(o instanceof T.Mesh&&o.userData.lodTier===3){const k='far|'+(o.material as T.Material).uuid;(groups.get(k)??groups.set(k,[]).get(k)!).push(o);return;}
  if(eligible(o,root,true)){let inDev=false;for(let c:T.Object3D|null=o.parent;c&&c!==root;c=c.parent)if(c.userData?.deviceId){inDev=true;break;}const t=lodTier(o);const k=lookKey(o.material as T.Material)+'|'+t+(t===0&&inDev?'|dev':'');(groups.get(k)??groups.set(k,[]).get(k)!).push(o);if(t===0&&inDev)o.userData.devBody=true;return;}
  // status LEDs blink in one shared phase (ledVisible): they merge into one blinking batch per colour
  if(o instanceof T.Mesh&&(o.userData.blinkLed||o.userData.statusLed)&&!o.userData.portLed&&o.visible&&o.geometry.index&&!Array.isArray(o.material)){const k=`${o.userData.blinkLed?'blink':'status'}|${lookKey(o.material as T.Material)}`;(groups.get(k)??groups.set(k,[]).get(k)!).push(o);return;}
  // unique small parts (texture decals, role stripes) cannot merge but still drop out with distance
  if(o instanceof T.Mesh&&o.visible&&!o.userData.portLed&&!o.userData.portHit&&!o.userData.cableId&&o.name!==CROSS&&o.name!=='merged static'&&o.name!==BATCH){let inDev=false;for(let c:T.Object3D|null=o.parent;c&&c!==root;c=c.parent)if(c.userData?.deviceId){inDev=true;break;}if(inDev){const t=lodTier(o);if(t===2)loose2.push(o);else if(t===1)loose1.push(o);}}});
 let n=0;const m4=new T.Matrix4();
 for(const list of groups.values()){if(list.length<2&&lodTier(list[0])!==3)continue;
  const geos=list.map(m=>{const g=m.geometry.clone();g.applyMatrix4(m4.multiplyMatrices(inv,m.matrixWorld));for(const k of Object.keys(g.attributes))if(!['position','normal','uv'].includes(k))g.deleteAttribute(k);if(!g.attributes.uv)g.setAttribute('uv',new T.BufferAttribute(new Float32Array(g.attributes.position.count*2),2));g.clearGroups();return g;});
  // LOD: small parts (jacks, LEDs, screws, latches, plugs) form their own batch, hidden when the rack is far away.
  const tier=lodTier(list[0]),out=mergeGeometries(geos,false);
  if(out){const b=new T.Mesh(out,list[0].material);b.name=CROSS;b.userData.lodTier=tier;if(list[0].userData.devBody)b.userData.devBody=true;if(list[0].userData.blinkLed)b.userData.blinkLed=true;b.renderOrder=list[0].renderOrder;b.raycast=()=>{};b.castShadow=!tier&&list[0].castShadow;b.receiveShadow=list[0].receiveShadow;b.matrixAutoUpdate=false;root.add(b);}
  geos.forEach(g=>g.dispose());
  for(const x of list){x.visible=false;x.userData.rackBatched=true;}n+=list.length;}
 root.userData.lodCenter=new T.Box3().setFromObject(root).getCenter(new T.Vector3()); // world centre of the rack (the group origin sits at the row line)
 root.userData.lod3=root.children.filter(c=>c.name===CROSS&&c.userData.lodTier===3);root.userData.lod0=root.children.filter(c=>c.name===CROSS&&c.userData.devBody);for(const o of root.userData.lod3 as T.Object3D[])o.visible=false;
 root.userData.lod1=[...root.children.filter(c=>c.name===CROSS&&c.userData.lodTier===1&&!c.userData.blinkLed),...loose1];root.userData.lod2=[...root.children.filter(c=>c.name===CROSS&&c.userData.lodTier===2&&!c.userData.blinkLed),...loose2];
 return n;
}

/** Show or hide each rack LOD tier by camera distance: small parts (≈2.4 cm) go below ~1.5 px beyond 14 units, medium parts (≈10 cm) beyond 50 (45° FOV, 720 px). Returns true when anything changed. */
const LOD_P=new T.Vector3();
export function rackLod(racks:readonly T.Object3D[],cam:T.Camera,near=9,far=16):boolean{
 let changed=false;const p=LOD_P,c=cam.position;
 for(const r of racks){const lc=r.userData.lodCenter as T.Vector3|undefined;if(lc)p.copy(lc);else p.setFromMatrixPosition(r.matrixWorld);const d=p.distanceTo(c);
  for(const [list,max] of [[r.userData.lod2 as T.Object3D[]|undefined,near],[r.userData.lod1 as T.Object3D[]|undefined,far]] as const){if(!list?.length)continue;const show=d<max;if(list[0].visible!==show){for(const o of list)o.visible=show;changed=true;}}
  // far: device bodies give way to the far-face box (body + painted faceplates); rack frames and cabinets stay
  const l3=r.userData.lod3 as T.Object3D[]|undefined;if(l3?.length){const show=d>=far;if(l3[0].visible!==show){for(const o of l3)o.visible=show;for(const o of (r.userData.lod0 as T.Object3D[]|undefined)??[])o.visible=!show;changed=true;}}}
 return changed;
}
/** Per-device LOD for scenes where devices move (3D bench): hide each device's medium/small batches by distance. */
export function deviceLod(apps:Iterable<{mesh:T.Object3D}>,cam:T.Camera,near=14,far=50):boolean{
 let changed=false;const p=LOD_P,c=cam.position;
 for(const {mesh:r} of apps){
  // (re)build the tier lists when the device was (re)batched — or never set up yet (a mesh that was never batched)
  if(!r.userData.lod1||r.userData.lodAt!==r.userData.batchedAt){r.userData.lodAt=r.userData.batchedAt;const l1:T.Object3D[]=[],l2:T.Object3D[]=[];
   const l3:T.Object3D[]=[],l0:T.Object3D[]=[];for(const o of r.children){if(o.userData.lodTier===3){l3.push(o);continue;}if(o.name===BATCH||o.name==='merged static')(o.userData.lodTier===2?l2:o.userData.lodTier===1?l1:l0).push(o);}r.userData.lod1=l1;r.userData.lod2=l2;r.userData.lod3d=l3;r.userData.lod0d=l3.length?l0:[];r.userData.lodShow=undefined;}
  p.setFromMatrixPosition(r.matrixWorld);const d=p.distanceTo(c),s1=d<far,s2=d<near,key=(s1?1:0)+(s2?2:0);if(r.userData.lodShow===key)continue;r.userData.lodShow=key;
  for(const o of r.userData.lod1 as T.Object3D[])o.visible=s1;for(const o of r.userData.lod2 as T.Object3D[])o.visible=s2;for(const o of r.userData.lod3d as T.Object3D[])o.visible=!s1;for(const o of r.userData.lod0d as T.Object3D[])o.visible=s1;changed=true;}
 return changed;
}

/* ───────── picking: per-device bounding-box index ─────────
   A device root's local AABB is computed once; each query transforms it by the root's current world matrix (8 corners,
   so devices that move on the bench stay correct), tests the ray against it, and only descends into devices the ray
   actually enters, nearest first, stopping once a hit is closer than the next box. */
const PB=new T.Box3(),PV=new T.Vector3(),PI=new T.Matrix4();
function localBox(r:T.Object3D):T.Box3{let b=r.userData.pickBox as T.Box3|undefined;if(!b){r.updateMatrixWorld(true);b=new T.Box3().setFromObject(r);b.applyMatrix4(PI.copy(r.matrixWorld).invert());r.userData.pickBox=b;}return b;}
export function pickIndexed(ray:T.Raycaster,roots:readonly T.Object3D[]):T.Intersection[]{
 const cand:{r:T.Object3D;d:number}[]=[];
 for(const r of roots){if(!r.visible||!r.parent)continue;PB.copy(localBox(r)).applyMatrix4(r.matrixWorld);const p=ray.ray.intersectBox(PB,PV);if(p)cand.push({r,d:p.distanceTo(ray.ray.origin)});}
 cand.sort((a,b)=>a.d-b.d);const out:T.Intersection[]=[];let best=Infinity;
 for(const {r,d} of cand){if(d>best)break;const h=ray.intersectObject(r,true);if(h.length){out.push(...h);best=Math.min(best,h[0].distance);}}
 return out.sort((a,b)=>a.distance-b.distance);
}
/** Forget cached pick boxes (call after a device's geometry changes size, e.g. a part pulled out). */
export const resetPickBox=(r:T.Object3D)=>{delete r.userData.pickBox;};
/** World AABB of a root from its cached local box (cheap: 8 corners). */
export function worldBox(r:T.Object3D,out=new T.Box3()):T.Box3{return out.copy(localBox(r)).applyMatrix4(r.matrixWorld);}
/** Static rack scenes: merge cable jackets (per jacket look) and their TIA-606 end flags into a few draws. Originals
    stay (hidden) with their ids, curves and labels; cables just drawn in (growth animation), see-through (status mode)
    or in `skip` stay separate. */
export function batchStaticCables(parent:T.Object3D,skip:ReadonlySet<string>=new Set()):number{
 parent.updateMatrixWorld(true);const inv=parent.matrixWorld.clone().invert(),groups=new Map<string,T.Mesh[]>();
 for(const o of parent.children){if(!(o instanceof T.Mesh)||!o.visible||Array.isArray(o.material)||(o.material as T.Material).transparent)continue;
  const id=(o.userData.cableId as string|undefined)??(o.name.startsWith('cable label ')?o.name.slice(12):undefined);if(!id||skip.has(id))continue;
  const k=lookKey(o.material as T.Material)+(o.userData.cableId?'|tube':'|tag');(groups.get(k)??groups.set(k,[]).get(k)!).push(o);}
 let n=0;const m4=new T.Matrix4();
 for(const list of groups.values()){if(list.length<2)continue;
  const geos=list.map(m=>{const g=(m.geometry.index?m.geometry:m.geometry).clone();g.applyMatrix4(m4.multiplyMatrices(inv,m.matrixWorld));for(const k of Object.keys(g.attributes))if(!['position','normal','uv'].includes(k))g.deleteAttribute(k);if(!g.attributes.uv)g.setAttribute('uv',new T.BufferAttribute(new Float32Array(g.attributes.position.count*2),2));g.clearGroups();return g.index?g:g.toNonIndexed();});
  const allIdx=geos.every(g=>g.index),use=allIdx?geos:geos.map(g=>g.index?g.toNonIndexed():g);
  const out=mergeGeometries(use,false);geos.forEach(g=>g.dispose());if(!out)continue;
  const b=new T.Mesh(out,list[0].material);b.name='cable batch';b.userData.sources=list; /* v41: per-cable fades can undo one batch */b.raycast=()=>{};b.castShadow=list[0].castShadow;b.matrixAutoUpdate=false;parent.add(b);
  for(const x of list){x.visible=false;x.userData.cableBatched=true;}n+=list.length;}
 return n;
}
