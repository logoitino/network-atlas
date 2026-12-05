/* Guided-exercise overlay for the 3D scenes: device labels with role colour/icon, role accents, exercise
   focus (camera glide, beacon, bouncing arrow, caption, scene dim), ghost "plug here" cable, plug-in
   animation for new cables and an x-ray toggle. Everything lives in one overlay group on top of the built
   scene, so focus/ghost/label changes never rebuild the hardware. Textures and geometries are shared. */
import * as T from 'three';
import type {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {at,CABLE_TYPES,type Board,type Cable,type CableType,type Endpoint} from './board.ts';
import {deviceRole,ROLE_STYLE,type Role} from './roles.ts';
import {cableColor} from './cableColors.ts';
import {sceneCableCurve,worldSocket,type SceneAnchor,type SceneAppliance} from './sceneCableAnchors.ts';

export type ExerciseFocus={device:string;port?:string;label?:string}|null;
export type GhostCable={a:Endpoint;b:Endpoint;type:CableType}|null;
export type GuideContext={scene:T.Scene;cam:T.PerspectiveCamera;controls:OrbitControls;appliances:Map<string,SceneAppliance>;centers:Map<string,{pos:T.Vector3;halfH:number}>;reduced:()=>boolean;racked:(id:string)=>boolean};

/** One shared label texture per (role, name). */
export const labelTextureKey=(role:Role,name:string)=>`${role}|${name}`;
/** World anchors (point + outward normal) of both ends of a ghost cable, or undefined when a socket is missing. */
export function ghostAnchors(appliances:ReadonlyMap<string,SceneAppliance>,g:NonNullable<GhostCable>):{a:SceneAnchor;b:SceneAnchor}|undefined{
 const sa=appliances.get(g.a.device)?.sockets.get(g.a.port),sb=appliances.get(g.b.device)?.sockets.get(g.b.port);
 return sa&&sb?{a:worldSocket(sa),b:worldSocket(sb)}:undefined;
}
/** Smoothstep ease used by the focus glide (0..1 → 0..1). */
export const ease=(t:number)=>{const x=Math.min(1,Math.max(0,t));return x*x*(3-2*x);};
/** Distance fade for labels: full within 3 world units, faint by 16, hidden beyond 24. */
export const labelOpacity=(dist:number)=>dist>24?0:dist<=3?1:Math.max(.15,1-(dist-3)/13*.85);

const hasDom=()=>typeof document!=='undefined';
const TEX=new Map<string,T.CanvasTexture>();
function labelTexture(role:Role,name:string):T.CanvasTexture|undefined{
 const k=labelTextureKey(role,name);let t=TEX.get(k);if(t)return t;if(!hasDom())return;
 const st=ROLE_STYLE[role],c=document.createElement('canvas');c.width=512;c.height=112;const g=c.getContext('2d');if(!g)return;
 const r=48;g.fillStyle='rgba(255,255,255,.94)';g.beginPath();g.roundRect(4,4,504,104,r);g.fill();g.lineWidth=5;g.strokeStyle=st.color;g.stroke();
 g.fillStyle=st.color;g.beginPath();g.arc(56,56,40,0,Math.PI*2);g.fill();
 try{g.save();g.translate(32,32);g.scale(2,2);g.strokeStyle=st.ink;g.lineWidth=2;g.lineCap='round';g.lineJoin='round';g.stroke(new Path2D(st.icon));g.restore();}catch{/* Path2D unsupported */}
 g.fillStyle='#14202a';g.font='600 46px Arial, Helvetica, sans-serif';g.textBaseline='middle';
 let text=name;while(g.measureText(text).width>390&&text.length>4)text=text.slice(0,-2);if(text!==name)text+='…';
 g.fillText(text,108,58);
 t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;TEX.set(k,t);return t;
}
function captionTexture(text:string):T.CanvasTexture|undefined{
 if(!hasDom())return;const c=document.createElement('canvas');c.width=768;c.height=120;const g=c.getContext('2d');if(!g)return;
 g.fillStyle='rgba(17,24,39,.9)';g.beginPath();g.roundRect(4,4,760,112,28);g.fill();g.fillStyle='#fef08a';g.font='700 44px Arial, Helvetica, sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(text.slice(0,40),384,62);
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;return t;
}
let dashTex:T.CanvasTexture|undefined;
function dashTexture(){
 if(dashTex||!hasDom())return dashTex;const c=document.createElement('canvas');c.width=64;c.height=8;const g=c.getContext('2d');if(!g)return;
 g.fillStyle='#fff';g.fillRect(0,0,40,8);dashTex=new T.CanvasTexture(c);dashTex.wrapS=dashTex.wrapT=T.RepeatWrapping;return dashTex;
}
const RING=new T.RingGeometry(.5,.58,40).rotateX(-Math.PI/2),TORUS=new T.TorusGeometry(.16,.014,8,40),CONE=new T.ConeGeometry(.06,.14,16),SHAFT=new T.CylinderGeometry(.018,.018,.22,10),STRIPE=new T.BoxGeometry(.022,1,.006),BOOT=new T.BoxGeometry(.05,.035,.08),FLASH=new T.SphereGeometry(.05,12,12);
const ROLE_MAT=new Map<string,T.MeshBasicMaterial>();
const roleMat=(color:string,opacity=.85)=>{const k=`${color}/${opacity}`;let m=ROLE_MAT.get(k);if(!m){m=new T.MeshBasicMaterial({color,transparent:true,opacity,depthWrite:false});ROLE_MAT.set(k,m);}return m;};
const XRAY_MAT=new T.MeshStandardMaterial({color:0x9fb3c8,transparent:true,opacity:.18,depthWrite:false,roughness:.4});
const XRAY_NAMES=new Set(['chassis','removable top service cover','front panel chassis wall','rear panel chassis wall','chassis side wall','chassis floor','Top Cover']);

type Grow={mesh:T.Mesh;count:number;t0:number;a:T.Vector3;b:T.Vector3;flashA?:T.Mesh;flashB?:T.Mesh};
export function createGuide(ctx:GuideContext){
 const root=new T.Group();root.name='guide overlay';ctx.scene.add(root);
 const labels=new T.Group(),accents=new T.Group(),focusG=new T.Group(),ghostG=new T.Group(),fx=new T.Group();root.add(labels,accents,focusG,ghostG,fx);
 let board:Board|undefined,showLabels=true,focus:ExerciseFocus=null,ghost:GhostCable=null,xray=false;
 let glide:{t0:number;from:T.Vector3;to:T.Vector3;tf:T.Vector3;tt:T.Vector3}|null=null,target:T.Vector3|null=null,normal=new T.Vector3(0,1,0);
 let dimmed:{light:T.Light;i:number}[]=[];let spot:T.PointLight|null=null;
 const grows:Grow[]=[];const pulses:T.Mesh[]=[];
 const disposeLocal=(g:T.Group)=>{g.traverse(o=>{if(o instanceof T.Sprite){(o.material as T.SpriteMaterial).dispose();}else if(o instanceof T.Mesh&&o.userData.ownGeo){o.geometry.dispose();(o.material as T.Material).dispose();}});g.clear();};

 function buildLabels(){
  disposeLocal(labels);disposeLocal(accents);if(!board)return;
  for(const d of board.devices){
   const c=ctx.centers.get(d.id),app=ctx.appliances.get(d.id);if(!c||!app)continue;
   const role=deviceRole(d,board),st=ROLE_STYLE[role];
   const tex=labelTexture(role,d.name);
   const sp=tex?new T.Sprite(new T.SpriteMaterial({map:tex,transparent:true,depthWrite:false,depthTest:true})):undefined;
   if(sp){sp.scale.set(.82,.18,1);sp.position.copy(c.pos).add(new T.Vector3(0,c.halfH+.16,0));sp.userData.label=d.id;sp.raycast=()=>{};sp.renderOrder=5;labels.add(sp);}
   if(ctx.racked(d.id)){
    // Role stripe on the rack ear (left front edge of the faceplate), in world space so rotated rows work.
    app.mesh.updateMatrixWorld(true);const box=new T.Box3().setFromObject(app.mesh),h=Math.max(.04,(box.max.y-box.min.y)*.8);
    const inv=app.mesh.matrixWorld.clone().invert(),lb=box.clone().applyMatrix4(inv);
    const p=app.mesh.localToWorld(new T.Vector3(lb.min.x,(lb.min.y+lb.max.y)/2,lb.max.z));
    const s=new T.Mesh(STRIPE,roleMat(st.color,1));s.scale.set(1,h,1);s.position.copy(p);s.raycast=()=>{};s.name=`role stripe ${d.id}`;accents.add(s);
    // Racked gear: a compact label beside the rack ear instead of a tall stack of labels above the rack.
    if(sp){sp.scale.set(.42,.092,1);sp.position.copy(app.mesh.localToWorld(new T.Vector3(lb.min.x,(lb.min.y+lb.max.y)/2,lb.max.z))).add(new T.Vector3(0,0,0)).addScaledVector(new T.Vector3(1,0,0).applyQuaternion(app.mesh.getWorldQuaternion(new T.Quaternion())),-.3);}
   }else{
    const ring=new T.Mesh(RING,roleMat(st.color,.7));ring.position.set(c.pos.x,.006,c.pos.z);ring.raycast=()=>{};ring.name=`role halo ${d.id}`;accents.add(ring);
   }
  }
  labels.visible=accents.visible=showLabels;
 }

 function focusPoint(f:NonNullable<ExerciseFocus>):{p:T.Vector3;n:T.Vector3;port:boolean}|undefined{
  const s=f.port?ctx.appliances.get(f.device)?.sockets.get(f.port):undefined;
  if(s){const a=worldSocket(s);return {p:a.point,n:a.normal,port:true};}
  const c=ctx.centers.get(f.device);return c?{p:c.pos.clone(),n:new T.Vector3(0,1,0),port:false}:undefined;
 }
 function clearFocus(){disposeLocal(focusG);target=null;for(const x of dimmed)x.light.intensity=x.i;dimmed=[];if(spot){ctx.scene.remove(spot);spot.dispose();spot=null;}}
 function applyFocus(animate:boolean,moveCamera=true){
  clearFocus();if(!focus)return;const fp=focusPoint(focus);if(!fp)return;
  target=fp.p;normal=fp.n;
  const beacon=new T.Mesh(TORUS,roleMat('#facc15',.95));beacon.position.copy(fp.p);beacon.lookAt(fp.p.clone().add(fp.n));beacon.userData.base=1;if(!fp.port){beacon.userData.base=3.2;beacon.scale.setScalar(3.2);beacon.rotation.set(-Math.PI/2,0,0);beacon.position.y=.01;}beacon.userData.beacon=true;beacon.raycast=()=>{};focusG.add(beacon);
  const arrow=new T.Group();arrow.name='focus arrow';
  const cone=new T.Mesh(CONE,roleMat('#f97316',1)),shaft=new T.Mesh(SHAFT,roleMat('#f97316',1));cone.position.y=-.07;shaft.position.y=.11;cone.rotation.x=Math.PI;arrow.add(cone,shaft);
  // Arrow points along -normal at the port (or straight down at a device).
  const dir=fp.port?fp.n.clone():new T.Vector3(0,1,0);arrow.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),dir);arrow.userData.base=fp.p.clone().addScaledVector(dir,fp.port?.18:(ctx.centers.get(focus.device)?.halfH??.2)+.45);arrow.userData.dir=dir;arrow.position.copy(arrow.userData.base);focusG.add(arrow);
  if(focus.label){const tex=captionTexture(focus.label);if(tex){const sp=new T.Sprite(new T.SpriteMaterial({map:tex,transparent:true,depthTest:false}));sp.scale.set(1.3,.2,1);sp.position.copy(fp.p).add(new T.Vector3(0,(fp.port?.42:(ctx.centers.get(focus.device)?.halfH??.2)+.85),0));sp.renderOrder=10;sp.raycast=()=>{};focusG.add(sp);}}
  // Dim the room, light the target.
  ctx.scene.traverse(o=>{if((o instanceof T.AmbientLight||o instanceof T.HemisphereLight||o instanceof T.DirectionalLight)&&!o.userData.guide){dimmed.push({light:o,i:o.intensity});o.intensity*=.55;}});
  spot=new T.PointLight(0xfff3c4,2.2,4,1.6);spot.userData.guide=true;spot.position.copy(fp.p).addScaledVector(fp.n,.6).add(new T.Vector3(0,.4,0));ctx.scene.add(spot);
  // Camera glide: port close-up along its normal, or keep the viewing direction and frame the device.
  if(!moveCamera)return;
  const view=ctx.cam.position.clone().sub(ctx.controls.target).normalize();
  const to=fp.port?fp.p.clone().addScaledVector(fp.n,1.05).add(new T.Vector3(0,.32,0)):fp.p.clone().addScaledVector(view,3.1);
  if(!animate||ctx.reduced()){ctx.cam.position.copy(to);ctx.controls.target.copy(fp.p);ctx.controls.update();glide=null;}
  else glide={t0:performance.now(),from:ctx.cam.position.clone(),to,tf:ctx.controls.target.clone(),tt:fp.p.clone()};
 }

 function applyGhost(){
  disposeLocal(ghostG);if(!ghost||!board)return;
  const an=ghostAnchors(ctx.appliances,ghost);if(!an)return;
  const curve=sceneCableCurve(an.a,an.b,CABLE_TYPES[ghost.type].material==='copper'&&CABLE_TYPES[ghost.type].media==='fiber');
  const tmp:Cable={id:'ghost',a:ghost.a,b:ghost.b,media:CABLE_TYPES[ghost.type].media,type:ghost.type};
  const col=cableColor(board,tmp,'type').color,dt=dashTexture();
  const mat=new T.MeshBasicMaterial({color:col,transparent:true,opacity:.55,depthWrite:false,...(dt?{alphaMap:dt}:{})});
  if(mat.alphaMap){mat.alphaMap=dt!.clone();mat.alphaMap.needsUpdate=true;mat.alphaMap.repeat.set(curve.getLength()*12,1);}
  const tube=new T.Mesh(new T.TubeGeometry(curve,48,.014,7,false),mat);tube.userData.ownGeo=true;tube.userData.ghostFlow=true;tube.raycast=()=>{};tube.name='ghost cable';ghostG.add(tube);
  for(const a of [an.a,an.b]){
   const ring=new T.Mesh(TORUS,roleMat(col,.9));ring.position.copy(a.point);ring.lookAt(a.point.clone().add(a.normal));ring.scale.setScalar(.45);ring.userData.beacon=true;ring.raycast=()=>{};ghostG.add(ring);
   const boot=new T.Mesh(BOOT,roleMat(col,.35));boot.position.copy(a.point).addScaledVector(a.normal,.045);boot.lookAt(a.point.clone().addScaledVector(a.normal,2));boot.raycast=()=>{};boot.name='ghost boot';ghostG.add(boot);
  }
 }

 function applyXray(){
  for(const app of ctx.appliances.values())app.mesh.traverse(o=>{
   if(!(o instanceof T.Mesh)||!XRAY_NAMES.has(o.name)&&!XRAY_NAMES.has(o.parent?.name??''))return;
   if(xray){if(!o.userData.xrayMat){o.userData.xrayMat=o.material;o.material=XRAY_MAT;}}
   else if(o.userData.xrayMat){o.material=o.userData.xrayMat;delete o.userData.xrayMat;}
  });
 }

 return {
  /** After the scene content was (re)built: labels, accents, and re-anchor focus/ghost. */
  refresh(next:Board){board=next;buildLabels();applyFocus(false,false);applyGhost();applyXray();},
  setLabels(on:boolean){showLabels=on;labels.visible=accents.visible=on;},
  setFocus(f:ExerciseFocus){const same=JSON.stringify(f)===JSON.stringify(focus);focus=f;if(!same)applyFocus(true);},
  setGhost(g:GhostCable){ghost=g;applyGhost();},
  setXray(on:boolean){xray=on;applyXray();},
  /** Animate cable meshes whose ids were not on the previous board growing from end A to end B (~500 ms). */
  animateNew(layer:T.Object3D,newIds:ReadonlySet<string>){
   if(ctx.reduced()||!newIds.size)return;
   layer.traverse(o=>{if(!(o instanceof T.Mesh)||!newIds.has(o.userData.cableId))return;const idx=o.geometry.index;if(!idx)return;const pos=o.userData.curve as T.Curve<T.Vector3>|undefined;
    const g:Grow={mesh:o,count:idx.count,t0:performance.now(),a:pos?pos.getPointAt(0):new T.Vector3(),b:pos?pos.getPointAt(1):new T.Vector3()};o.geometry.setDrawRange(0,0);grows.push(g);});
  },
  /** Down links in status colour mode pulse. */
  registerPulse(m:T.Mesh){pulses.push(m);},
  tick(ts:number){
   if(glide){const f=ease((ts-glide.t0)/600);ctx.cam.position.lerpVectors(glide.from,glide.to,f);ctx.controls.target.lerpVectors(glide.tf,glide.tt,f);if(f>=1)glide=null;}
   const still=ctx.reduced();
   for(const o of focusG.children){
    if(o.userData.beacon&&!still){o.scale.setScalar((o.userData.base??1)*(1+.25*Math.sin(ts/180)));}
    if(o.name==='focus arrow'&&!still){const b=o.userData.base as T.Vector3,d=o.userData.dir as T.Vector3;o.position.copy(b).addScaledVector(d,.05*(1+Math.sin(ts/160)));}
   }
   for(const o of ghostG.children){
    if(o.userData.ghostFlow&&!still){const m=(o as T.Mesh).material as T.MeshBasicMaterial;if(m.alphaMap)m.alphaMap.offset.x=-(ts/600)%1;}
    if(o.userData.beacon&&!still)o.scale.setScalar(.45*(1+.3*Math.sin(ts/170)));
   }
   for(let i=grows.length-1;i>=0;i--){
    const g=grows[i],t=Math.min(1,(ts-g.t0)/500),n=Math.floor(g.count*t/3)*3;g.mesh.geometry.setDrawRange(0,t>=1?Infinity:n);
    if(!g.flashA){g.flashA=new T.Mesh(FLASH,roleMat('#ffffff',.9));g.flashA.position.copy(g.a);fx.add(g.flashA);}
    if(t>=1&&!g.flashB){g.flashB=new T.Mesh(FLASH,roleMat('#ffffff',.9));g.flashB.position.copy(g.b);fx.add(g.flashB);}
    if(t>=1&&ts-g.t0>800){fx.remove(g.flashA);if(g.flashB)fx.remove(g.flashB);grows.splice(i,1);}
   }
   for(const m of pulses){const mat=m.material as T.MeshStandardMaterial;mat.opacity=still?.55:.35+.3*(1+Math.sin(ts/220))/2;}
   if(showLabels)for(const s of labels.children){const sp=s as T.Sprite;const o=labelOpacity(ctx.cam.position.distanceTo(sp.position));sp.visible=o>0;(sp.material as T.SpriteMaterial).opacity=o;}
  },
  /** For tests: what is focused and whether it is on screen. */
  probe():{device:string;port:string;visible:boolean}{
   if(!focus||!target)return {device:focus?.device??'',port:focus?.port??'',visible:false};
   const p=target.clone().project(ctx.cam);return {device:focus.device,port:focus.port??'',visible:p.z<1&&Math.abs(p.x)<=1&&Math.abs(p.y)<=1};
  },
  dispose(){clearFocus();disposeLocal(labels);disposeLocal(accents);disposeLocal(ghostG);fx.clear();ctx.scene.remove(root);pulses.length=0;grows.length=0;},
 };
}
export type Guide=ReturnType<typeof createGuide>;
/** Ids on `next` that were not on `prev` (plug-in animation trigger). */
export const newCableIds=(prev:Board|undefined,next:Board)=>prev?new Set(next.cables.filter(c=>!prev.cables.some(p=>p.id===c.id)).map(c=>c.id)):new Set<string>();
