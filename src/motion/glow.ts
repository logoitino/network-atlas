/* v40: silhouette glow for 3D selection / hover — replaces the rectangular box outlines.
   No post-processing pass: the device's own large meshes (chassis body, modules, PSUs, frame) are drawn again as
   slightly inflated back-face shells with an additive, view-dependent (fresnel) colour. The device's front faces hide
   the shell's interior, so only a soft halo that follows the device's real shape shows around its silhouette:
   a thin bright rim plus a wider faint bloom. Only the selected / hovered device is drawn into it; the shells share
   the device's geometry (no copies) and are rebuilt only when the target changes. Selection pulses gently for a
   couple of seconds after it lands, then holds steady, so render-on-demand scenes go idle again (no pulse at all
   under reduced motion). */
import * as T from 'three';

const VERT=`
uniform float thick;uniform float radialMix;uniform vec3 center;varying float vRim;
void main(){
 vec4 wp=modelMatrix*vec4(position,1.0);
 vec3 wn=normalize(mat3(modelMatrix)*normal);
 vec3 wc=(modelMatrix*vec4(center,1.0)).xyz;
 vec3 radial=wp.xyz-wc;float rl=length(radial);
 vec3 dir=normalize(mix(wn,rl>1e-5?radial/rl:wn,radialMix));
 wp.xyz+=dir*thick;
 vec3 v=normalize(cameraPosition-wp.xyz);
 vRim=pow(clamp(1.0-abs(dot(wn,v)),0.0,1.0),1.4);
 gl_Position=projectionMatrix*viewMatrix*wp;
}`;
const FRAG=`
uniform vec3 color;uniform float alpha;varying float vRim;
void main(){gl_FragColor=vec4(color,alpha*(0.55+0.45*vRim));}`;

export type GlowOpts={/** fixed halo widths [rim, bloom] in world units (cables: a few mm), else from the target's size */thick?:[number,number];/** 0 = inflate along normals only (tubes), default .55 (boxy devices) */radial?:number;/** 0..1 overall intensity (hover ≈ .45, selected 1) */strength?:number;/** pulse after set() */pulse?:boolean;/** reduced motion: never pulse */reduced?:()=>boolean};
export type SilhouetteGlow={
 /** scene node to add once; holds the shells */
 obj:T.Group;
 /** glow around this object (a device group / mesh); undefined hides. Returns true when something changed. */
 set(target?:T.Object3D|null,key?:string):boolean;
 /** advance the pulse; true while it still needs frames (call from the render loop, kick a frame when true) */
 tick(nowMs:number):boolean;
 /** re-sync shell transforms after the target moved */
 sync():void;
 readonly target:T.Object3D|undefined;
 dispose():void;
};

/** Meshes worth outlining: visible, filled, and big relative to the whole target (small parts — LEDs, jacks, screws —
    sit inside the chassis silhouette anyway). Biggest first, capped. */
function shellSources(target:T.Object3D):T.Mesh[]{
 target.updateMatrixWorld(true);
 const all=new T.Box3().setFromObject(target),size=all.getSize(new T.Vector3()),big=Math.max(size.x,size.y,size.z)||1;
 const out:{m:T.Mesh;s:number}[]=[];const b=new T.Box3(),v=new T.Vector3();
 target.traverse(o=>{
  if(!(o instanceof T.Mesh)||o instanceof T.InstancedMesh||(!o.visible&&!o.userData?.cableBatched)||o.userData?.outline||o.userData?.glow)return; // batched cables keep their hidden source tube
  for(let p:T.Object3D|null=o;p&&p!==target;p=p.parent)if(!p.visible)return;
  const mat=(Array.isArray(o.material)?o.material[0]:o.material) as T.Material|undefined;if(!mat||mat.visible===false||(mat.transparent&&mat.opacity<.2))return;
  if(!o.geometry?.attributes?.position||!o.geometry.attributes.normal)return;
  b.setFromObject(o);if(b.isEmpty())return;b.getSize(v);const s=Math.max(v.x,v.y,v.z);if(s<big*.14)return;
  out.push({m:o,s:v.x*v.y+v.y*v.z+v.x*v.z});
 });
 return out.sort((a,c)=>c.s-a.s).slice(0,48).map(x=>x.m);
}

export function silhouetteGlow(colorHex:number,opts:GlowOpts={}):SilhouetteGlow{
 const strength=opts.strength??1;
 const obj=new T.Group();obj.name='silhouette glow';obj.userData.glow=true;obj.visible=false;obj.raycast=()=>{};
 const color={value:new T.Color(colorHex)},radialMix={value:opts.radial??.55};
 // four nested shells from the rim outwards with falling opacity: a soft gradient halo rather than one hard band
 const FALL=[.78,.36,.18,.08],SPREAD=[0,.3,.62,1];
 const layers=FALL.map(a=>({thick:{value:.01},alpha:{value:a*strength},base:a*strength}));
 const setThick=(t0:number,t1:number)=>layers.forEach((L,i)=>{L.thick.value=t0+(t1-t0)*SPREAD[i];});
 let target:T.Object3D|undefined,key:string|undefined,shells:{src:T.Mesh;mesh:T.Mesh}[]=[],pulseFrom=-1,pulsing=false;
 const clear=()=>{for(const s of shells){obj.remove(s.mesh);(s.mesh.material as T.Material).dispose();}shells=[];};
 const build=(t:T.Object3D)=>{
  clear();const srcs=shellSources(t);
  const box=new T.Box3().setFromObject(t),sz=box.getSize(new T.Vector3()),big=Math.max(sz.x,sz.y,sz.z)||1;
  // halo width follows the device's size (a 1U switch ≈ 6 mm rim, 22 mm bloom; a rack frame proportionally more), clamped
  if(opts.thick)setThick(opts.thick[0],opts.thick[1]);else setThick(T.MathUtils.clamp(big*.005,.003,.016),T.MathUtils.clamp(big*.03,.016,.09));
  for(const src of srcs){
   src.geometry.computeBoundingSphere();const center={value:src.geometry.boundingSphere?src.geometry.boundingSphere.center.clone():new T.Vector3()};
   layers.forEach((L,li)=>{
    const mat=new T.ShaderMaterial({uniforms:{color,alpha:L.alpha,thick:L.thick,center,radialMix},vertexShader:VERT,fragmentShader:FRAG,transparent:true,depthWrite:false,depthTest:true,side:T.BackSide,blending:T.NormalBlending,toneMapped:false}); // normal blending: an additive halo vanishes on the light floor and backdrop
    const m=new T.Mesh(src.geometry,mat);m.matrixAutoUpdate=false;m.matrix.copy(src.matrixWorld);m.matrixWorld.copy(src.matrixWorld);
    m.renderOrder=29+li;m.raycast=()=>{};m.frustumCulled=false;m.userData.glow=true;obj.add(m);shells.push({src,mesh:m});
   });
  }
 };
 const api:SilhouetteGlow={obj,
  get target(){return target;},
  set(t,k){
   const nk=t?(k??t.uuid):undefined;
   if(!t){if(!target)return false;target=undefined;key=undefined;clear();obj.visible=false;pulsing=false;return true;}
   if(t===target&&nk===key)return false;
   target=t;key=nk;build(t);obj.visible=shells.length>0;
   pulsing=Boolean(opts.pulse)&&!(opts.reduced?.()??false);pulseFrom=-1;for(const L of layers)L.alpha.value=L.base;
   return true;
  },
  sync(){if(!target)return;target.updateMatrixWorld(true);for(const s of shells){s.mesh.matrix.copy(s.src.matrixWorld);s.mesh.matrixWorld.copy(s.src.matrixWorld);}},
  tick(now){
   if(!pulsing||!target)return false;
   if(pulseFrom<0)pulseFrom=now;const t=(now-pulseFrom)/1000;
   if(t>2.4||(opts.reduced?.()??false)){pulsing=false;for(const L of layers)L.alpha.value=L.base;return true;}
   const k=.78+.22*Math.cos(t*Math.PI*2/1.2); // two gentle 1.2 s breaths, then steady
   for(const L of layers)L.alpha.value=L.base*k;return true;
  },
  dispose(){clear();obj.parent?.remove(obj);},
 };
 return api;
}
