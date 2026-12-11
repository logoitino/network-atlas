/* Guided-exercise overlay for the 3D scenes: device labels with role colour/icon, role accents, exercise
   focus (camera glide, beacon, bouncing arrow, caption, scene dim), ghost "plug here" cable, plug-in
   animation for new cables and an x-ray toggle. Everything lives in one overlay group on top of the built
   scene, so focus/ghost/label changes never rebuild the hardware. Textures and geometries are shared. */
import * as T from 'three';
/** learn's plannedNameOf (src/learn/mission.ts) — read directly: importing mission.ts would pull the engine / CLI registry into the scene (module-order cycle). */
const plannedNameOf=(d:{plannedName?:string}|object):string|undefined=>(d as {plannedName?:string}).plannedName;
import {SPRING,springAt,springDuration} from './motion/index.ts';
const GUIDE_GLIDE_MS=springDuration(SPRING.gentle)*1000;
/** The camera controller the guide nudges (RigControls / OrbitControls both fit). */
type GuideControls={target:T.Vector3;update:()=>unknown};
import {at,CABLE_TYPES,type Board,type Cable,type CableType,type Endpoint} from './board.ts';
import {deviceRole,ROLE_STYLE,type Role} from './roles.ts';
import {cableColor} from './cableColors.ts';
import {sceneCableCurve,sceneSocket,worldSocket,type SceneAnchor,type SceneAppliance} from './sceneCableAnchors.ts';

/** `zoom: true` = close-up on the port (second step); default frames the whole device with the port highlighted. */
export type ExerciseFocus={device:string;port?:string;label?:string;zoom?:boolean}|null;
export type GhostCable={a:Endpoint;b:Endpoint;type:CableType}|null;
/** A cable being carried: its first end is already seated in a port (drawn as a real plug + dangling lead in 3D). */
export type HeldCable={a:Endpoint;type:CableType}|null;
export type GuideContext={scene:T.Scene;cam:T.PerspectiveCamera;controls:GuideControls;appliances:Map<string,SceneAppliance>;centers:Map<string,{pos:T.Vector3;halfH:number}>;reduced:()=>boolean;racked:(id:string)=>boolean;/** Canvas height in CSS px (for constant screen-size labels). */viewportH?:()=>number;viewportW?:()=>number;/** Selected / hovered device ids: their labels always show (QA39f P1-7). */selected?:()=>string|undefined;hovered?:()=>string|undefined};

/** One shared label texture per (role, name). */
export const labelTextureKey=(role:Role,name:string,planned?:string)=>`${role}|${name}${planned?`|→${planned}`:''}`;
/** World anchors (point + outward normal) of both ends of a ghost cable, or undefined when a socket is missing. */
export function ghostAnchors(appliances:ReadonlyMap<string,SceneAppliance>,g:NonNullable<GhostCable>):{a:SceneAnchor;b:SceneAnchor}|undefined{
 const sa=sceneSocket(appliances.get(g.a.device),g.a.port),sb=sceneSocket(appliances.get(g.b.device),g.b.port);
 return sa&&sb?{a:worldSocket(sa),b:worldSocket(sb)}:undefined;
}
/** Smoothstep ease used by the focus glide (0..1 → 0..1). */
export const ease=(t:number)=>{const x=Math.min(1,Math.max(0,t));return x*x*(3-2*x);};
/** Distance fade for labels: full within 3 world units, faint by 16, hidden beyond 24. */
export const labelOpacity=(dist:number)=>dist>40?0:dist<=10?1:Math.max(.6,1-(dist-10)/30*.4);
/** Sprite scale (sizeAttenuation off) that renders `px` CSS pixels tall on a canvas `viewH` px tall. */
export const screenScale=(px:number,viewH:number,fovDeg:number)=>px/Math.max(1,viewH)*2*Math.tan(T.MathUtils.degToRad(fovDeg)/2);

const hasDom=()=>typeof document!=='undefined';
const TEX=new Map<string,T.CanvasTexture>();
/** First segment of a device name for its 3D tag: before " · ", " — " or the first dot ("PDU-A2 · Network rack" → "PDU-A2"). */
export const shortTag=(name:string)=>name.split(/ · | — | - |\./)[0].trim()||name;
/** v47: `planned` adds a quiet "→ EDGE-A" ghost after a factory name (learn's plannedNameOf — the name the mission plans for it). */
function labelTexture(role:Role,name:string,planned?:string):T.CanvasTexture|undefined{
 const k=labelTextureKey(role,name,planned);let t=TEX.get(k);if(t)return t;if(!hasDom())return;
 const st=ROLE_STYLE[role],c=document.createElement('canvas'),font='600 46px Arial, Helvetica, sans-serif';let g=c.getContext('2d');if(!g)return;
 g.font=font;let text=name;while(g.measureText(text).width>420&&text.length>4)text=text.slice(0,-2);if(text!==name)text+='…';
 // Pill sized to its text so short hostnames get compact pills.
 const ghost=planned?`  → ${planned}`:'',ghostFont='500 40px Arial, Helvetica, sans-serif';g.font=ghostFont;const gw=ghost?g.measureText(ghost).width:0;g.font=font;const tw=g.measureText(text).width;
 c.width=Math.ceil(124+tw+gw);c.height=112;g=c.getContext('2d')!;
 g.fillStyle='rgba(255,255,255,.95)';g.beginPath();g.roundRect(4,4,c.width-8,104,48);g.fill();g.lineWidth=5;g.strokeStyle=st.color;g.stroke();
 g.fillStyle=st.color;g.beginPath();g.arc(56,56,40,0,Math.PI*2);g.fill();
 try{g.save();g.translate(32,32);g.scale(2,2);g.strokeStyle=st.ink;g.lineWidth=2;g.lineCap='round';g.lineJoin='round';g.stroke(new Path2D(st.icon));g.restore();}catch{/* Path2D unsupported */}
 g.fillStyle='#14202a';g.font=font;g.textBaseline='middle';g.fillText(text,106,58);
 if(ghost){g.font=ghostFont;g.fillStyle='rgba(20,32,42,.48)';g.fillText(ghost,106+tw,59);}
 t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;TEX.set(k,t);return t;
}
function captionTexture(text:string):T.CanvasTexture|undefined{
 if(!hasDom())return;const c=document.createElement('canvas');let g=c.getContext('2d');if(!g)return;
 const font='700 40px Arial, Helvetica, sans-serif',t=text.length>52?text.slice(0,50)+'…':text;g.font=font;
 c.width=Math.min(1400,Math.ceil(g.measureText(t).width)+64);c.height=72;g=c.getContext('2d')!;
 g.fillStyle='rgba(17,24,39,.92)';g.beginPath();g.roundRect(2,2,c.width-4,68,20);g.fill();g.fillStyle='#fef08a';g.font=font;g.textAlign='center';g.textBaseline='middle';g.fillText(t,c.width/2,38);
 const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;return tex;
}
let dashTex:T.CanvasTexture|undefined;
function dashTexture(){
 if(dashTex||!hasDom())return dashTex;const c=document.createElement('canvas');c.width=64;c.height=8;const g=c.getContext('2d');if(!g)return;
 g.fillStyle='#fff';g.fillRect(0,0,40,8);dashTex=new T.CanvasTexture(c);dashTex.wrapS=dashTex.wrapT=T.RepeatWrapping;return dashTex;
}
const RING=new T.RingGeometry(.5,.58,40).rotateX(-Math.PI/2),TORUS=new T.TorusGeometry(.16,.014,8,40),CONE=new T.ConeGeometry(.06,.14,16),SHAFT=new T.CylinderGeometry(.018,.018,.22,10),STRIPE=new T.BoxGeometry(.022,1,.006),BOOT=new T.BoxGeometry(.05,.035,.08),FLASH=new T.SphereGeometry(.05,12,12);
const ROLE_MAT=new Map<string,T.MeshBasicMaterial>();
const roleMat=(color:string,opacity=.85)=>{const k=`${color}/${opacity}`;let m=ROLE_MAT.get(k);if(!m){m=new T.MeshBasicMaterial({color,transparent:true,opacity,depthWrite:false});ROLE_MAT.set(k,m);}return m;};
const LEADER_MAT=new T.LineBasicMaterial({color:0x5b6670,transparent:true,opacity:.8,depthTest:false});
const XRAY_MAT=new T.MeshStandardMaterial({color:0x9fb3c8,transparent:true,opacity:.18,depthWrite:false,roughness:.4});
const XRAY_NAMES=new Set(['chassis','removable top service cover','front panel chassis wall','rear panel chassis wall','chassis side wall','chassis floor','Top Cover']);

type Grow={mesh:T.Mesh;count:number;t0:number;a:T.Vector3;b:T.Vector3;flashA?:T.Mesh;flashB?:T.Mesh};
export function createGuide(ctx:GuideContext){
 const root=new T.Group();root.name='guide overlay';ctx.scene.add(root);
 // keeps the sprite shader program referenced while labels are rebuilt (a program is deleted when its last material goes)
 {const px=new T.DataTexture(new Uint8Array([0,0,0,0]),1,1);px.needsUpdate=true;px.colorSpace=T.SRGBColorSpace;const keep=new T.Sprite(new T.SpriteMaterial({map:px,transparent:true,depthWrite:false,depthTest:false,sizeAttenuation:false,toneMapped:false}));keep.name='sprite program keeper';keep.scale.setScalar(1e-4);keep.raycast=()=>{};keep.frustumCulled=false;root.add(keep);}
 const labels=new T.Group(),accents=new T.Group(),focusG=new T.Group(),ghostG=new T.Group(),heldG=new T.Group(),fx=new T.Group();root.add(labels,accents,focusG,ghostG,heldG,fx);
 let board:Board|undefined,showLabels=true,focus:ExerciseFocus=null,ghost:GhostCable=null,xray=false,held:HeldCable=null;
 let glide:{t0:number;from:T.Vector3;to:T.Vector3;tf:T.Vector3;tt:T.Vector3}|null=null,target:T.Vector3|null=null,normal=new T.Vector3(0,1,0);
 let dimmed:{light:T.Light;i:number}[]=[];let spot:T.PointLight|null=null,keyL:T.DirectionalLight|null=null;
 const grows:Grow[]=[];const pulses:T.Mesh[]=[];let frame=0,hFrame=0,placedOnce=false;
 const _c=new T.Vector3(),_r=new T.Vector3(),_u=new T.Vector3();
 /** Screen rect of a world-sized sprite (size attenuation on): project its centre and its half extents along the camera axes. */
 const worldSpriteRect=(sp:T.Sprite,vw:number,vh:number):[number,number,number,number]|undefined=>{sp.getWorldPosition(_c);const p=_c.clone().project(ctx.cam);if(p.z>1)return;
  _r.setFromMatrixColumn(ctx.cam.matrixWorld,0).multiplyScalar(sp.scale.x/2).add(_c).project(ctx.cam);_u.setFromMatrixColumn(ctx.cam.matrixWorld,1).multiplyScalar(sp.scale.y/2).add(_c).project(ctx.cam);
  const x=(p.x+1)/2*vw,y=(1-p.y)/2*vh,hw=Math.abs(_r.x-p.x)/2*vw,hh=Math.abs(_u.y-p.y)/2*vh;return [x-hw,y-hh,x+hw,y+hh];};
 const screenRect=(sp:T.Sprite,vw:number,vh:number):[number,number,number,number]|undefined=>{const p=sp.position.clone().project(ctx.cam);if(p.z>1||Math.abs(p.x)>1.2||Math.abs(p.y)>1.2)return;const px=sp.userData.px??26,img=(sp.material as T.SpriteMaterial).map?.image as {width:number;height:number}|undefined,w=px*(img?img.width/img.height:4.5),x=(p.x+1)/2*vw,y=(1-p.y)/2*vh,cx=sp.center.x,cy=sp.center.y;return [x-w*cx,y-px*(1-cy),x+w*(1-cx),y+px*cy];};
 const disposeLocal=(g:T.Group)=>{g.traverse(o=>{if(o instanceof T.Sprite){(o.material as T.SpriteMaterial).dispose();}else if(o instanceof T.Line&&o.userData.ownGeo){o.geometry.dispose();}else if(o instanceof T.Mesh&&o.userData.ownGeo){o.geometry.dispose();(o.material as T.Material).dispose();}});g.clear();};

 let headers:T.Sprite[]|null=null,labelSig='';
 /* v43 QA P2: dense racks (GB300 trays) — tags that cannot get a free slot fold into one "+N more · zoom in" chip per rack
    instead of piling up unreadably; they come back as soon as zooming in frees their slots. */
 let summaries:Map<string,T.Sprite>|null=null;
 // QA hook: how many device labels exist / show (browser suites check that declutter never hides readable labels)
 if(typeof window!=='undefined')(window as unknown as {__atlas3dLabels?:()=>object}).__atlas3dLabels=()=>({total:labels.children.length,visible:labels.children.filter(s=>s.visible).length,readable:labels.children.filter(s=>s.userData.want).length,grouped:labels.children.filter(s=>s.userData.want&&!s.visible&&s.userData.grouped).length,planned:labels.children.filter(s=>s.userData.planned).map(s=>String(s.userData.planned)),summaries:summaries?[...summaries.values()].filter(s=>s.visible).map(s=>s.userData.summaryText):[],shown:showLabels});
 function buildLabels(){
  // unchanged labels (same devices, names, roles, rack state and positions) are kept: rebuilding them on every board
  // refresh disposed their sprite materials, which released and re-linked the sprite shader mid-orbit
  if(board){const sig=board.devices.map(d=>{const c=ctx.centers.get(d.id);return `${d.id}|${d.name}|${plannedNameOf(d)??''}|${deviceRole(d,board!)}|${ctx.racked(d.id)}|${c?`${c.pos.x.toFixed(3)},${c.pos.y.toFixed(3)},${c.pos.z.toFixed(3)},${c.halfH.toFixed(3)}`:''}`;}).join(';');if(sig===labelSig&&labels.children.length)return;labelSig=sig;}
  headers=null;disposeLocal(labels);disposeLocal(accents);if(!board)return;
  const stripes=new Map<string,{p:T.Vector3;h:number}[]>();
  for(const d of board.devices){
   const c=ctx.centers.get(d.id),app=ctx.appliances.get(d.id);if(!c||!app)continue;
   const role=deviceRole(d,board),st=ROLE_STYLE[role];
   // short tag ("PDU-A2", "rsw001"): the first name segment; the full name shows in the hover card
   const pn=plannedNameOf(d),tex=labelTexture(role,shortTag(d.name),pn&&pn!==d.name?pn:undefined);
   const sp=tex?new T.Sprite(new T.SpriteMaterial({map:tex,transparent:true,depthWrite:false,depthTest:false,sizeAttenuation:false,toneMapped:false})):undefined;
   if(sp&&pn&&pn!==d.name)sp.userData.planned=pn;
   if(sp){sp.center.set(.5,0);sp.userData.px=26;sp.position.copy(c.pos).add(new T.Vector3(0,c.halfH+.05,0));sp.userData.label=d.id;sp.raycast=()=>{};sp.renderOrder=30;labels.add(sp);}
   if(ctx.racked(d.id)){
    // Role stripe on the rack ear (left front edge of the faceplate), in world space so rotated rows work.
    app.mesh.updateMatrixWorld(true);const box=new T.Box3().setFromObject(app.mesh),h=Math.max(.04,(box.max.y-box.min.y)*.8);
    const inv=app.mesh.matrixWorld.clone().invert(),lb=box.clone().applyMatrix4(inv);
    const p=app.mesh.localToWorld(new T.Vector3(lb.min.x,(lb.min.y+lb.max.y)/2,lb.max.z));
    (stripes.get(st.color)??stripes.set(st.color,[]).get(st.color)!).push({p,h});
    // Racked gear: a compact label beside the rack ear instead of a tall stack of labels above the rack.
    if(sp){sp.userData.px=20;sp.center.set(1,.5);const ear=app.mesh.localToWorld(new T.Vector3(lb.min.x,(lb.min.y+lb.max.y)/2,lb.max.z));sp.position.copy(ear).addScaledVector(new T.Vector3(1,0,0).applyQuaternion(app.mesh.getWorldQuaternion(new T.Quaternion())),-.3);
     // Leader line from the label to the device's rack ear so it never floats unattached.
     const lg=new T.BufferGeometry().setFromPoints([ear,sp.position.clone()]);const ln=new T.Line(lg,LEADER_MAT);ln.userData.ownGeo=true;ln.userData.leaderFor=d.id;ln.renderOrder=29;ln.raycast=()=>{};accents.add(ln);}
   }else{
    const ring=new T.Mesh(RING,roleMat(st.color,.4));ring.position.set(c.pos.x,.006,c.pos.z);ring.raycast=()=>{};ring.name=`role halo ${d.id}`;accents.add(ring);
   }
  }
  // role stripes: one instanced draw per role colour instead of one mesh per racked device
  {const m4=new T.Matrix4(),q=new T.Quaternion(),sc=new T.Vector3();for(const [color,list] of stripes){const im=new T.InstancedMesh(STRIPE,roleMat(String(color),1),list.length);list.forEach(({p,h},i)=>im.setMatrixAt(i,m4.compose(p,q,sc.set(1,h,1))));im.instanceMatrix.needsUpdate=true;im.computeBoundingSphere();im.raycast=()=>{};im.name='role stripes';accents.add(im);}}
  labels.visible=accents.visible=showLabels;
 }

 function focusPoint(f:NonNullable<ExerciseFocus>):{p:T.Vector3;n:T.Vector3;port:boolean}|undefined{
  const s=f.port?sceneSocket(ctx.appliances.get(f.device),f.port):undefined;
  if(s){const a=worldSocket(s);return {p:a.point,n:a.normal,port:true};}
  const c=ctx.centers.get(f.device);return c?{p:c.pos.clone(),n:new T.Vector3(0,1,0),port:false}:undefined;
 }
 function clearFocus(){disposeLocal(focusG);target=null;for(const x of dimmed)x.light.intensity=x.i;dimmed=[];if(spot){ctx.scene.remove(spot);spot.dispose();spot=null;}if(keyL){ctx.scene.remove(keyL,keyL.target);keyL.dispose();keyL=null;}}
 function applyFocus(animate:boolean,moveCamera=true){
  clearFocus();if(!focus)return;const fp=focusPoint(focus);if(!fp)return;
  target=fp.p;normal=fp.n;
  const app=ctx.appliances.get(focus.device);if(app)app.mesh.updateMatrixWorld(true);
  const dbox=app?new T.Box3().setFromObject(app.mesh):new T.Box3().setFromCenterAndSize(fp.p,new T.Vector3(.5,.3,.5)),dsize=dbox.getSize(new T.Vector3()),dcenter=dbox.getCenter(new T.Vector3());
  // Port size from its socket (world), so beacon/arrow stay 1.5–3× the cage.
  const sock=focus.port?sceneSocket(app,focus.port):undefined;const cage=sock?new T.Box3().setFromObject(sock.mesh).getSize(new T.Vector3()):new T.Vector3(.03,.02,.02);
  const cw=Math.max(.012,Math.min(.08,Math.max(cage.x,cage.z))),ch=Math.max(.008,Math.min(.06,cage.y));
  const beacon=new T.Mesh(TORUS,roleMat('#facc15',.95));beacon.position.copy(fp.p).addScaledVector(fp.n,.004);beacon.lookAt(fp.p.clone().add(fp.n));
  const bs=fp.port?(cw*1.6)/.16:Math.max(dsize.x,dsize.z)*.42/.16;beacon.userData.base=bs;beacon.scale.setScalar(bs);
  if(!fp.port){beacon.rotation.set(-Math.PI/2,0,0);beacon.position.set(dcenter.x,.01,dcenter.z);}
  beacon.userData.beacon=true;beacon.raycast=()=>{};focusG.add(beacon);
  const arrow=new T.Group();arrow.name='focus arrow';
  const cone=new T.Mesh(CONE,roleMat('#f97316',1)),shaft=new T.Mesh(SHAFT,roleMat('#f97316',1));cone.position.y=-.07;shaft.position.y=.11;cone.rotation.x=Math.PI;arrow.add(cone,shaft);
  // Arrow hangs above the port pointing down (never covering it); ~2.5× the cage height long.
  const as=fp.port?Math.max(.07,ch*5)/.36:Math.max(.25,dsize.y*.8)/.36;arrow.scale.setScalar(as);
  const lift=fp.port?ch*.9+.36*as*.55:dsize.y/2+.36*as*.6+.05;
  arrow.userData.base=(fp.port?fp.p.clone().addScaledVector(fp.n,cw*.5):dcenter.clone()).add(new T.Vector3(0,lift,0));arrow.userData.dir=new T.Vector3(0,1,0);arrow.userData.amp=.15*.36*as;arrow.position.copy(arrow.userData.base);focusG.add(arrow);
  if(focus.label){const tex=captionTexture(focus.label);if(tex){const sp=new T.Sprite(new T.SpriteMaterial({map:tex,transparent:true,depthTest:false,sizeAttenuation:false,toneMapped:false}));sp.center.set(.5,0);sp.userData.px=24;sp.userData.caption=true;sp.position.copy(arrow.userData.base).add(new T.Vector3(0,.36*as*.75+(fp.port?cw*1.6:0)+.03,0));sp.renderOrder=10;sp.raycast=()=>{};focusG.add(sp);}}
  // Dim the room, light the target.
  ctx.scene.traverse(o=>{if((o instanceof T.AmbientLight||o instanceof T.HemisphereLight||o instanceof T.DirectionalLight)&&!o.userData.guide){dimmed.push({light:o,i:o.intensity});o.intensity*=.4;}});
  spot=new T.PointLight(0xfff3c4,1,Math.max(1.2,dsize.length()),2);spot.userData.guide=true;spot.position.copy(fp.p).addScaledVector(fp.n,.6).add(new T.Vector3(0,.4,0));ctx.scene.add(spot);
  // Key light aimed at the target face so dark gear (patch panels) never renders as an unlit slab.
  keyL=new T.DirectionalLight(0xffffff,1.6);keyL.userData.guide=true;keyL.position.copy(fp.p).addScaledVector(fp.port?fp.n:new T.Vector3(0,.5,1).normalize(),3).add(new T.Vector3(.8,1.4,0));keyL.target.position.copy(fp.p);ctx.scene.add(keyL,keyL.target);
  // Camera glide: port close-up along its normal, or keep the viewing direction and frame the device.
  if(!moveCamera)return;
  // Frame the whole device (port off-centre and highlighted); `zoom` = close-up on the port.
  const fov=T.MathUtils.degToRad(ctx.cam.fov),r=Math.max(.25,dsize.length()/2),dist=r/Math.sin(fov/2)*(fp.port?1.05:1.9);
  const view=ctx.cam.position.clone().sub(ctx.controls.target).normalize();
  const dir=fp.port?fp.n.clone().multiplyScalar(.85).add(new T.Vector3(0,.42,0)).add(view.clone().multiplyScalar(.25)).normalize():view;
  const aim=fp.port&&!focus.zoom?dcenter.clone().lerp(fp.p,.8):fp.p.clone();
  let to=focus.zoom&&fp.port?fp.p.clone().addScaledVector(dir,Math.max(.35,cw*14)):aim.clone().addScaledVector(dir,dist);
  // Keep the target in the left part of the view: a ~400 px panel covers the right side of the canvas.
  {const vw=ctx.viewportW?.()??1200,vh=ctx.viewportH?.()??800,d=to.distanceTo(aim),halfW=d*Math.tan(fov/2)*(vw/Math.max(1,vh)),shift=halfW*Math.min(.28,(Math.min(400,vw*.35)/vw)*.9);
   const right=new T.Vector3().crossVectors(aim.clone().sub(to).normalize(),new T.Vector3(0,1,0)).normalize();aim.addScaledVector(right,shift);to.addScaledVector(right,shift);}
  fp.p=aim;
  if(!animate||ctx.reduced()){ctx.cam.position.copy(to);ctx.controls.target.copy(aim);ctx.controls.update();glide=null;}
  else glide={t0:performance.now(),from:ctx.cam.position.clone(),to,tf:ctx.controls.target.clone(),tt:aim};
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

 // The carried cable's first end: plug seated in the socket (along the socket normal, never on top of the chassis)
 // and a short lead drooping towards the floor, in the cable's jacket colour.
 function applyHeld(){
  disposeLocal(heldG);if(!held||!board)return;
  const s=sceneSocket(ctx.appliances.get(held.a.device),held.a.port);if(!s)return;const an=worldSocket(s);
  const tmp:Cable={id:'held',a:held.a,b:held.a,media:CABLE_TYPES[held.type].media,type:held.type},col=cableColor(board,tmp,'type').color;
  const boot=new T.Mesh(BOOT,roleMat(col,.95));boot.scale.setScalar(.6);boot.position.copy(an.point).addScaledVector(an.normal,.024);boot.lookAt(an.point.clone().addScaledVector(an.normal,2));boot.raycast=()=>{};boot.name='held plug';heldG.add(boot);
  const out=an.point.clone().addScaledVector(an.normal,.05),low=out.clone().addScaledVector(an.normal,.12);low.y=Math.max(.01,an.point.y-.22);
  const curve=new T.CubicBezierCurve3(out,out.clone().addScaledVector(an.normal,.1),low.clone().add(new T.Vector3(0,.08,0)),low);
  const tube=new T.Mesh(new T.TubeGeometry(curve,24,.007,6,false),roleMat(col,.95));tube.userData.ownGeo=true;tube.raycast=()=>{};tube.name='held lead';heldG.add(tube);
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
  refresh(next:Board){board=next;buildLabels();applyFocus(false,false);applyGhost();applyHeld();applyXray();},
  setLabels(on:boolean){showLabels=on;labels.visible=accents.visible=on;},
  setFocus(f:ExerciseFocus){const same=JSON.stringify(f)===JSON.stringify(focus);focus=f;if(!same)applyFocus(true);},
  setGhost(g:GhostCable){ghost=g;applyGhost();},
  setHeld(h:HeldCable){held=h;applyHeld();},
  setXray(on:boolean){xray=on;applyXray();},
  /** Animate cable meshes whose ids were not on the previous board growing from end A to end B (~500 ms). */
  animateNew(layer:T.Object3D,newIds:ReadonlySet<string>){
   if(ctx.reduced()||!newIds.size)return;
   layer.traverse(o=>{if(!(o instanceof T.Mesh)||!newIds.has(o.userData.cableId))return;const idx=o.geometry.index;if(!idx)return;const pos=o.userData.curve as T.Curve<T.Vector3>|undefined;
    const g:Grow={mesh:o,count:idx.count,t0:performance.now(),a:pos?pos.getPointAt(0):new T.Vector3(),b:pos?pos.getPointAt(1):new T.Vector3()};o.geometry.setDrawRange(0,0);grows.push(g);});
  },
  /** Fade out (≈250 ms) cable meshes that were unplugged; call before the cable layer is disposed. */
  fadeRemoved(layer:T.Object3D,keep:ReadonlySet<string>){
   const gone=layer.children.filter(o=>o instanceof T.Mesh&&typeof o.userData.cableId==='string'&&!keep.has(o.userData.cableId)) as T.Mesh[];
   if(ctx.reduced())return;
   for(const m of gone){const fade=m.clone();fade.geometry=m.geometry.clone();fade.material=(m.material as T.MeshStandardMaterial).clone();fade.material.transparent=true;fade.userData={ownGeo:true,fadeT0:performance.now()};fade.name='removed cable fade';fx.add(fade);}
  },
  /** Down links in status colour mode pulse. */
  registerPulse(m:T.Mesh){pulses.push(m);},
  /** Advance overlay animations; returns true while anything moves (glide, beacons, cable growth, fades, pulses). */
  tick(ts:number):boolean{
   if(glide){const f=glide.t0+GUIDE_GLIDE_MS<=ts?1:springAt(SPRING.gentle,(ts-glide.t0)/1000);ctx.cam.position.lerpVectors(glide.from,glide.to,f);ctx.controls.target.lerpVectors(glide.tf,glide.tt,f);if(f>=1)glide=null;}
   const still=ctx.reduced();
   for(const o of focusG.children){
    if(o.userData.beacon&&!still){o.scale.setScalar((o.userData.base??1)*(1+.25*Math.sin(ts/180)));}
    if(o.name==='focus arrow'&&!still){const b=o.userData.base as T.Vector3,d=o.userData.dir as T.Vector3;o.position.copy(b).addScaledVector(d,(o.userData.amp??.02)*(1+Math.sin(ts/160)));}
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
   for(const o of [...fx.children]){const t0=o.userData.fadeT0;if(t0===undefined)continue;const m=o as T.Mesh,f=(ts-t0)/250;(m.material as T.MeshStandardMaterial).opacity=Math.max(0,1-f);if(f>=1){fx.remove(m);m.geometry.dispose();(m.material as T.Material).dispose();}}
   for(const m of pulses){const mat=m.material as T.MeshStandardMaterial;mat.opacity=still?.55:.35+.3*(1+Math.sin(ts/220))/2;}
   const vh=ctx.viewportH?.()??800,k=screenScale(1,vh,ctx.cam.fov);
   const sizeSprite=(sp:T.Sprite)=>{const px=sp.userData.px??26,img=(sp.material as T.SpriteMaterial).map?.image as {width:number;height:number}|undefined,ar=img?img.width/img.height:4.5;sp.scale.set(px*k*ar,px*k,1);};
   for(const s of focusG.children)if((s as T.Sprite).isSprite)sizeSprite(s as T.Sprite);
   // QA39 label LOD: rack header plates fade out when too small to read (< 12 px tall, gone under 7 px) and declutter by
   // screen density — nearer headers win, a header overlapping a nearer one hides (re-evaluated every few frames)
   let hdrChanged=false;if(++hFrame%6===0){if(!headers){headers=[];const hs=headers;ctx.scene.traverse(o=>{if((o as T.Sprite).isSprite&&o.userData.rackHeader)hs.push(o as T.Sprite);});}
    const vw0=ctx.viewportW?.()??1200,placed:[number,number,number,number][]=[];
    const hl=headers.filter(h=>h.parent).map(h=>({h,d:ctx.cam.position.distanceTo(h.getWorldPosition(new T.Vector3()))})).sort((a,b)=>a.d-b.d);
    for(const {h} of hl){const r=worldSpriteRect(h,vw0,vh);const m=h.material as T.SpriteMaterial;if(!r){h.visible=true;continue;}const ht=r[3]-r[1],o=ht<7?0:ht<12?(ht-7)/5:1;
     if(m.opacity!==o){m.transparent=true;m.opacity=o;hdrChanged=true;}const hit=o===0||placed.some(t=>r[0]<t[2]&&t[0]<r[2]&&r[1]<t[3]&&t[1]<r[3]);if(h.visible===hit){h.visible=!hit;hdrChanged=true;}if(!hit)placed.push(r);}}
   if(showLabels){
    for(const s of labels.children){const sp=s as T.Sprite;const o=labelOpacity(ctx.cam.position.distanceTo(sp.position));sp.userData.want=o>0&&!(focus&&sp.userData.label===focus.device&&focus.label);(sp.material as T.SpriteMaterial).opacity=o;sizeSprite(sp);}
    // Screen-space declutter every few frames: nearer (and focused) labels win; overlapping ones hide; nothing over the caption.
    if(++frame%6===0||!placedOnce){placedOnce=true;const vw=ctx.viewportW?.()??1200,taken:[number,number,number,number][]=[];
     for(const s of focusG.children)if(s.userData.caption){const r=screenRect(s as T.Sprite,vw,vh);if(r)taken.push(r);}
     // rack header plates (world-sized sprites) win over device tags: a tag never sits under or over a header
     if(!headers){headers=[];const hs=headers;ctx.scene.traverse(o=>{if((o as T.Sprite).isSprite&&o.userData.rackHeader)hs.push(o as T.Sprite);});}
     for(const h of headers)if(h.visible&&h.parent){const r=worldSpriteRect(h,vw,vh);if(r)taken.push(r);}
     // QA39f P1-7: every device keeps its label — an overlapping tag slides up/down to the nearest free slot (racked tags keep
     // their leader line to the rack ear); only when no slot is free does it take the least-crowded one. Selected, hovered and
     // focused devices place first. Labels too far away to read (opacity 0) still hide.
     const sel=ctx.selected?.(),hov=ctx.hovered?.();
     const pri=(s:T.Sprite)=>s.userData.label===sel||s.userData.label===hov||focus?.device===s.userData.label?-1e4:0;
     const before=(labels.children as T.Sprite[]).map(s=>`${s.visible?1:0}${s.position.y.toFixed(3)}`).join();
     for(const s of labels.children){if(!s.userData.anchor)s.userData.anchor=s.position.clone();s.position.copy(s.userData.anchor as T.Vector3);}
     const list=(labels.children as T.Sprite[]).filter(s=>s.userData.want).map(s=>({s,d:ctx.cam.position.distanceTo(s.position)+pri(s)})).sort((a,b)=>a.d-b.d);
     for(const s of labels.children)s.visible=false;
     ctx.cam.updateMatrixWorld();const camUp=new T.Vector3().setFromMatrixColumn(ctx.cam.matrixWorld,1),tanF=Math.tan(T.MathUtils.degToRad(ctx.cam.fov)/2);
     const steps=list.length>120?[0,-1,1]:[0,-1,1,-2,2,-3,3,-4,4],grouped:T.Sprite[]=[];
     const ov=(r:[number,number,number,number])=>taken.reduce((a,t)=>a+Math.max(0,Math.min(r[2],t[2])-Math.max(r[0],t[0]))*Math.max(0,Math.min(r[3],t[3])-Math.max(r[1],t[1])),0);
     for(const {s} of list){const anchor=s.userData.anchor as T.Vector3,r0=screenRect(s,vw,vh);if(!r0)continue;const hpx=r0[3]-r0[1]+3,wpp=2*ctx.cam.position.distanceTo(anchor)*tanF/vh;
      let best:{k:number;r:[number,number,number,number];o:number}|null=null;
      for(const k of steps){s.position.copy(anchor).addScaledVector(camUp,-k*hpx*wpp);const q=k===0?r0:screenRect(s,vw,vh);if(!q)continue;const r:[number,number,number,number]=[q[0]-2,q[1]-2,q[2]+2,q[3]+2];const o=ov(r);if(!best||o<best.o)best={k,r,o};if(o===0)break;}
      if(!best){s.position.copy(anchor);continue;}
      if(best.o>0&&pri(s)===0&&list.length>24){s.position.copy(anchor);s.userData.grouped=true;grouped.push(s);continue;}
      s.userData.grouped=false;
      s.position.copy(anchor).addScaledVector(camUp,-best.k*hpx*wpp);taken.push(best.r);s.visible=true;s.userData.slid=best.k!==0;}
     // one chip per rack for the folded tags, placed at the highest folded tag's free slot
     {if(!summaries)summaries=new Map();const byRack=new Map<string,T.Sprite[]>();for(const g of grouped){const d=board?.devices.find(x=>x.id===g.userData.label),an0=g.userData.anchor as T.Vector3,rk=d?.rack||`bench ${Math.round(an0.x*1.5)},${Math.round(an0.z*1.5)}`;(byRack.get(rk)??byRack.set(rk,[]).get(rk)!).push(g);}
      for(const [rk,sp] of summaries)if(!byRack.has(rk))sp.visible=false;
      for(const [rk,gs] of byRack){const text=`+${gs.length} more`;let sm=summaries.get(rk);
       if(!sm||sm.userData.summaryText!==text){if(sm){accents.remove(sm);(sm.material as T.SpriteMaterial).dispose();}const tex=labelTexture('server' as Role,text);if(!tex)continue;sm=new T.Sprite(new T.SpriteMaterial({map:tex,transparent:true,depthWrite:false,depthTest:false,sizeAttenuation:false,toneMapped:false}));sm.center.set(1,.5);sm.userData.px=20;sm.userData.summaryText=text;sm.userData.summary=rk;sm.raycast=()=>{};sm.renderOrder=31;sm.name=`label summary ${rk}`;accents.add(sm);summaries.set(rk,sm);}
       const top=gs.reduce((a,b)=>(a.userData.anchor as T.Vector3).y>(b.userData.anchor as T.Vector3).y?a:b),an=top.userData.anchor as T.Vector3;sizeSprite(sm);
       let placedR:[number,number,number,number]|null=null,bestK=0,bestO=Infinity;for(const k of [0,-1,1,-2,2,-3,3,-4,4,-6,6,-8,8]){sm.position.copy(an).addScaledVector(camUp,-k*24*2*ctx.cam.position.distanceTo(an)*tanF/vh);const q=screenRect(sm,vw,vh);if(!q)continue;const r:[number,number,number,number]=[q[0]-2,q[1]-2,q[2]+2,q[3]+2];const o=ov(r);if(o<bestO){bestO=o;bestK=k;placedR=r;}if(o===0)break;}
       if(placedR&&bestO>0)sm.position.copy(an).addScaledVector(camUp,-bestK*24*2*ctx.cam.position.distanceTo(an)*tanF/vh); /* the chip always shows (least-crowded slot) so folded tags stay discoverable */
       sm.visible=Boolean(placedR);if(placedR)taken.push(placedR);}}
     // a slid tag on floor gear gets a thin leader back to where it belongs (racked tags already have their ear leader)
     for(const s of labels.children as T.Sprite[]){let ln=s.userData.slideLeader as T.Line|undefined;const need=s.visible&&s.userData.slid&&!ctx.racked(s.userData.label);
      if(need&&!ln){ln=new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(),new T.Vector3()]),LEADER_MAT);ln.userData.ownGeo=true;ln.renderOrder=29;ln.raycast=()=>{};accents.add(ln);s.userData.slideLeader=ln;}
      if(ln){ln.visible=Boolean(need);if(need){const pa=ln.geometry.getAttribute('position') as T.BufferAttribute,a=s.userData.anchor as T.Vector3;pa.setXYZ(0,a.x,a.y,a.z);pa.setXYZ(1,s.position.x,s.position.y,s.position.z);pa.needsUpdate=true;ln.geometry.computeBoundingSphere();}}}
     if((labels.children as T.Sprite[]).map(s=>`${s.visible?1:0}${s.position.y.toFixed(3)}`).join()!==before)hdrChanged=true;
     for(const a of accents.children)if(a.userData.leaderFor){const sp=(labels.children as T.Sprite[]).find(s=>s.userData.label===a.userData.leaderFor);a.visible=Boolean(sp?.visible);
      if(sp?.visible){const pos=((a as T.Line).geometry.getAttribute('position')) as T.BufferAttribute;if(pos&&pos.count>=2&&(Math.abs(pos.getX(1)-sp.position.x)+Math.abs(pos.getY(1)-sp.position.y)+Math.abs(pos.getZ(1)-sp.position.z))>1e-5){pos.setXYZ(1,sp.position.x,sp.position.y,sp.position.z);pos.needsUpdate=true;(a as T.Line).geometry.computeBoundingSphere();}}}
    }
   }
   return hdrChanged||Boolean(glide)||grows.length>0||pulses.length>0&&!still||[...fx.children].some(o=>o.userData.fadeT0!==undefined)||(!still&&(focusG.children.some(o=>o.userData.beacon||o.name==='focus arrow')||ghostG.children.length>0));
  },
  /** For tests: what is focused and whether it is on screen. */
  probe():{device:string;port:string;visible:boolean}{
   if(!focus||!target)return {device:focus?.device??'',port:focus?.port??'',visible:false};
   const p=target.clone().project(ctx.cam);return {device:focus.device,port:focus.port??'',visible:p.z<1&&Math.abs(p.x)<=1&&Math.abs(p.y)<=1};
  },
  dispose(){clearFocus();disposeLocal(labels);disposeLocal(accents);disposeLocal(ghostG);disposeLocal(heldG);disposeLocal(fx);ctx.scene.remove(root);pulses.length=0;grows.length=0;},
 };
}
export type Guide=ReturnType<typeof createGuide>;
/** Ids on `next` that were not on `prev` (plug-in animation trigger). */
export const newCableIds=(prev:Board|undefined,next:Board)=>prev?new Set([...next.cables,...next.serviceCables??[]].filter(c=>![...prev.cables,...prev.serviceCables??[]].some(p=>p.id===c.id)).map(c=>c.id)):new Set<string>();
