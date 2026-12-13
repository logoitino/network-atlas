/* Unified 3D camera controller for every Network Atlas scene (ChassisViewer, RackScene, NetworkScene, DcHall3D).

   Input model (same in every view):
     left drag            orbit around the surface point under the press (fallback: the target)   (touch: one finger)
     right / middle / shift drag   grab-pan: the grabbed point stays exactly under the cursor   (touch: two-finger drag)
     wheel                dolly toward the point under the cursor (trackpad: two-finger scroll pans, pinch = ctrl+wheel zooms)
     F                    frame the selection (nothing selected → fit all)        Home  fit all (keeps the direction)
     double-click         fly to the point / part under the cursor (focus only — scenes open the 360° view elsewhere)
     1 2 3 4 5 6 0        front · rear · left · right · top · bottom · isometric preset views
     W A S D              walk: move forward / left / back / right over the floor (Shift = faster)
     Q / E                move down / up            arrows  orbit (Shift = pan)      + / −  zoom in / out
   Motion: direct manipulation while the pointer is down (1:1, no accumulation); a gentle critically-damped coast
   (τ ≈ 120 ms) seeded from the last 60 ms of motion after release; presets and framing glide (log-radius, eased);
   prefers-reduced-motion snaps. Near/far follow the scene bounds; distance is clamped so the camera never enters the
   framed object (min distance = its radius × minFactor) nor loses it (max = bounds radius × maxFactor).

   Usage:
     const rig=new CameraRig(camera,renderer.domElement,{onChange:()=>render()});
     rig.setBounds(sceneBox);          // auto near/far + max distance
     rig.frame(box,{view:'iso'});      // initial framing
     animate: rig.update(dt) each frame (returns true while moving → render)
     on select: rig.follow(selectedBox) // orbit target follows selection (animated frame)
     part focus: rig.focusPart(box)    // zoom to a port / PSU / latch
     rig.dispose() on unmount            */
import {Box3,MathUtils,type Object3D,PerspectiveCamera,Plane,Raycaster,Sphere,Spherical,Vector2,Vector3} from 'three';
import {reducedMotion,SPRING,springAt,springDuration} from './index.ts';
/** v46: one camera curve everywhere — the `gentle` spring (critically damped), normalised over the glide's duration. */
const GENTLE_D=springDuration(SPRING.gentle),SPRING_EASE=(t:number)=>t>=1?1:springAt(SPRING.gentle,t*GENTLE_D);

/** Serializable camera pose (getPose / setPose). */
export type CameraPose={target:[number,number,number];radius:number;yaw:number;pitch:number};
export type ViewPreset='front'|'rear'|'left'|'right'|'top'|'bottom'|'iso';
export interface CameraRigOptions{
 /** Fraction of velocity kept after 1/60 s (0.8 ≈ smooth inertia; 0 = none). */damping?:number;
 rotateSpeed?:number;panSpeed?:number;zoomSpeed?:number;
 /** min distance = framed radius × minFactor (never clip into the chassis). */minFactor?:number;
 /** max distance = bounds radius × maxFactor. */maxFactor?:number;
 /** Polar limits (radians from +Y). Default max 0.495π keeps the camera above the floor (audit C-2); pass Math.PI-.02 for a free-floating chassis inspect view. */minPolar?:number;maxPolar?:number;
 /** World "front" direction of the content (the camera sits on this side for the 'front' preset). */front?:Vector3;
 keys?:boolean;onChange?:()=>void;
 /** Return false to let the scene keep a press (part drag, port click) instead of orbiting. */canDrag?:(e:PointerEvent)=>boolean;
 /** F frames this (the scene's current selection). */selection?:()=>Box3|Sphere|undefined;
 /** Floor height (y) the wheel never dollies through; default: see floorY(). */floorY?:number;
 /** Solid scene geometry for zoom-to-surface (racks, benches, floors): the wheel never dollies into these meshes. */surfaces?:()=>Object3D|Object3D[]|undefined;
 /** The part of the canvas not covered by docked panels / toolbars (client px). Default: sampled with elementsFromPoint. */visibleRect?:()=>{left:number;top:number;width:number;height:number}|undefined;
 /** Home / F-with-no-selection fit this (the gear), else the scene bounds. */content?:()=>Box3|undefined;
 /** Solid objects the camera must not orbit or dolly behind (racks): the camera pulls in smoothly when one sits between it and the target. */colliders?:()=>Object3D[]|undefined;
 /** Double-click: what is under the cursor (part, device or ground point) — framed with an animated glide. */pick?:(clientX:number,clientY:number)=>Box3|Sphere|undefined;
}
const PRESET_DIR:Record<ViewPreset,[number,number,number]>={front:[0,0,1],rear:[0,0,-1],left:[-1,0,0],right:[1,0,0],top:[0,1,0.0001],bottom:[0,-1,0.0001],iso:[.62,.48,.62]};

/** Distance at which a sphere of `radius` fills the view (vertical fov in degrees), with padding (1.15 = 15 % margin). */
export function framingDistance(radius:number,fovDeg:number,aspect:number,padding=1.15):number{
 const v=MathUtils.degToRad(fovDeg)/2,h=Math.atan(Math.tan(v)*aspect),half=Math.min(v,h);
 return radius*padding/Math.sin(Math.max(1e-3,half));
}
/** Near/far planes that keep depth precision for content of `boundsRadius` seen from `distance`. */
export function clipPlanes(distance:number,boundsRadius:number):{near:number;far:number}{
 const far=distance+boundsRadius*3+1,near=Math.max(far/20000,Math.min(distance-boundsRadius*1.2,distance*.1),0.002);
 return {near,far};
}
/** Frame-rate-independent damping: velocity factor after dt seconds for a per-1/60 s keep factor. */
export const dampFactor=(keep:number,dt:number)=>Math.pow(Math.max(0,Math.min(.999,keep)),dt*60);

/** Live rigs (newest last) so overlay UI — the view cube — can find the rig of whatever 3D view is on screen
 without every scene threading a ref through. */
const live:CameraRig[]=[];const liveSubs=new Set<()=>void>();
export function rigs(){return live.slice();}
// debug/QA hook: browser checks read rig state (camera above floor, zoom-to-cursor) without scene internals
if(typeof window!=='undefined')(window as unknown as {__atlasRigs?:CameraRig[]}).__atlasRigs=live;
export function onRigsChange(f:()=>void){liveSubs.add(f);return()=>{liveSubs.delete(f);};}
/** The newest visible rig whose canvas sits inside `host` (or anywhere when host is omitted). */
export function rigIn(host?:Element|null):CameraRig|undefined{for(let i=live.length-1;i>=0;i--){const r=live[i];if((r.dom as HTMLElement).isConnected===false)continue;if(host&&!host.contains(r.dom))continue;if((r.dom as HTMLElement).offsetParent===null&&typeof document!=='undefined')continue;return r;}return undefined;}
export class CameraRig{
 readonly camera:PerspectiveCamera;readonly dom:HTMLElement;readonly target=new Vector3();
 private sph=new Spherical(10,Math.PI/3,Math.PI/4);/** coast velocities after release, per second */private vTheta=0;private vPhi=0;private vPan=new Vector3();private trail:{t:number;dTheta:number;dPhi:number;pan:Vector3}[]=[];private ctxGuard=0;private zoomGoal:{t:Vector3;r:number}|null=null;
 private o:Required<Omit<CameraRigOptions,'onChange'|'front'|'selection'|'pick'|'canDrag'|'surfaces'|'floorY'|'visibleRect'|'colliders'|'content'>>&{floorY?:number;content?:CameraRigOptions['content'];visibleRect?:CameraRigOptions['visibleRect'];colliders?:CameraRigOptions['colliders'];onChange?:()=>void;front:Vector3;selection?:CameraRigOptions['selection'];pick?:CameraRigOptions['pick'];canDrag?:CameraRigOptions['canDrag'];surfaces?:CameraRigOptions['surfaces']};
 private bounds=new Sphere(new Vector3(),5);private box:Box3|null=null;private minDist=0.05;private maxDist=200;
 private drag:{id:number;mode:'orbit'|'pan';x:number;y:number;moved:number;x0?:number;y0?:number;pivoted?:boolean}|null=null;private touches=new Map<number,{x:number;y:number}>();private pinch=0;
 private glide:{t0:number;dur:number;fromT:Vector3;toT:Vector3;fromS:Spherical;toS:Spherical;ease?:(t:number)=>number}|null=null;
 private off:(()=>void)[]=[];private dirty=true;
 constructor(camera:PerspectiveCamera,dom:HTMLElement,opts:CameraRigOptions={}){
  this.camera=camera;this.dom=dom;
  this.o={damping:.86,rotateSpeed:1,panSpeed:1,zoomSpeed:1,minFactor:1.25,maxFactor:6,minPolar:.02,maxPolar:Math.PI*.46,keys:true,...opts,front:opts.front??new Vector3(0,0,1)} as typeof this.o;
  this.sph.setFromVector3(camera.position.clone().sub(this.target));this.attach();
  live.push(this);for(const f of liveSubs)f();
 }
 // ───────── public API ─────────
 /** Scene bounds: drives auto near/far and the max distance. */
 setBounds(box:Box3|Sphere){const s=box instanceof Box3?box.getBoundingSphere(new Sphere()):box.clone();this.bounds=s;this.box=box instanceof Box3?box.clone():null;this.maxDist=Math.max(this.minDist*4,s.radius*this.o.maxFactor);this.dirty=true;}
 /** Frame a box/sphere from a preset (or the current direction), animated unless reduced motion. */
 frame(box:Box3|Sphere,opts:{view?:ViewPreset;padding?:number;animate?:boolean;duration?:number;/** keep this camera distance (presets) */distance?:number}={}){
  const s=box instanceof Box3?box.getBoundingSphere(new Sphere()):box;
  // QA39: fit into the region left visible by docked panels / toolbars and centre the content there (not under them)
  const full=this.dom.getBoundingClientRect(),vis=this.visibleRegion(),W=full.width||1,H=full.height||1;
  const fy=vis?vis.height/H:1,fx=vis?vis.width/W:1,fovV=MathUtils.radToDeg(2*Math.atan(Math.tan(MathUtils.degToRad(this.camera.fov)/2)*fy));
  const r=Math.max(1e-3,s.radius);let dist=framingDistance(r,fovV,(this.camera.aspect||1)*fx/fy,opts.padding??1.15);
  if(opts.distance===undefined)this.minDist=Math.max(1e-3,r*this.o.minFactor*.4);else dist=opts.distance;
  const dir=opts.view?this.presetDir(opts.view):this.camera.position.clone().sub(this.target).normalize();
  // a box frames tighter than its bounding sphere: the distance at which all 8 corners fit the visible frustum (QA39 A-9)
  if(opts.distance===undefined&&box instanceof Box3&&!box.isEmpty()){const rt=new Vector3().crossVectors(new Vector3(0,1,0),dir);if(rt.lengthSq()>1e-6){rt.normalize();const up=new Vector3().crossVectors(dir,rt).normalize(),pad=opts.padding??1.15;
   const tv=Math.tan(MathUtils.degToRad(fovV)/2)/pad,th=tv*(this.camera.aspect||1)*fx/fy;let need=0;
   for(let i=0;i<8;i++){const p=new Vector3(i&1?box.max.x:box.min.x,i&2?box.max.y:box.min.y,i&4?box.max.z:box.min.z).sub(s.center);const z=p.dot(dir);need=Math.max(need,z+Math.abs(p.dot(rt))/th,z+Math.abs(p.dot(up))/tv);}
   if(need>0)dist=Math.max(this.minDist*1.05,Math.min(dist,need));}}
  const tFor=(d:number)=>{const t=s.center.clone();if(vis){const dx=vis.left+vis.width/2-(full.left+W/2),dy=vis.top+vis.height/2-(full.top+H/2),wpp=2*d*Math.tan(MathUtils.degToRad(this.camera.fov)/2)/H;
   const right=new Vector3().crossVectors(new Vector3(0,1,0),dir);if(right.lengthSq()>1e-6){right.normalize();const up=new Vector3().crossVectors(dir,right).normalize();t.addScaledVector(right,-dx*wpp).addScaledVector(up,dy*wpp);}}return t;};
  // off-axis check: with the content shifted into the visible region, nearer corners spread more — grow the distance until
  // every corner sits inside the region (with the padding margin)
  if(opts.distance===undefined&&box instanceof Box3&&!box.isEmpty()&&vis){const rt=new Vector3().crossVectors(new Vector3(0,1,0),dir);if(rt.lengthSq()>1e-6){rt.normalize();const up=new Vector3().crossVectors(dir,rt).normalize(),pad=opts.padding??1.15;
   const tvF=Math.tan(MathUtils.degToRad(this.camera.fov)/2),thF=tvF*(this.camera.aspect||1);
   const cx=((vis.left+vis.width/2-full.left)/W)*2-1,cy=1-((vis.top+vis.height/2-full.top)/H)*2,hx=vis.width/W/pad,hy=vis.height/H/pad;
   for(let k=0;k<10;k++){const C=tFor(dist).addScaledVector(dir,dist);let worst=0;
    for(let i=0;i<8;i++){const q=new Vector3(i&1?box.max.x:box.min.x,i&2?box.max.y:box.min.y,i&4?box.max.z:box.min.z).sub(C),depth=-q.dot(dir);if(depth<=1e-6){worst=2;break;}
     const nx=q.dot(rt)/(depth*thF),ny=q.dot(up)/(depth*tvF);worst=Math.max(worst,Math.abs(nx-cx)/hx,Math.abs(ny-cy)/hy);}
    if(worst<=1.001)break;dist*=Math.min(1.6,Math.max(1.02,worst));}}}
  const to=new Spherical().setFromVector3(dir.clone().multiplyScalar(dist));
  const tt=tFor(dist);this.frameOffset.copy(tt).sub(s.center);this.glideTo(tt,to,opts.animate!==false?(opts.duration??520):0);
 }
 /** Orbit target follows a new selection (keeps the current viewing direction). */
 follow(box:Box3|Sphere){this.frame(box,{padding:1.6});}
 /** Zoom to a small part (port, PSU, latch): tighter padding, min distance from the part's own size. */
 focusPart(box:Box3|Sphere,view?:ViewPreset){const s=box instanceof Box3?box.getBoundingSphere(new Sphere()):box;this.frame(new Sphere(s.center,Math.max(s.radius,.02)),{padding:2.4,view});this.minDist=Math.max(.005,s.radius*.8);}
 /** Offset between the orbit target and the framed content centre (overlay-aware framing); presets re-centre on the content. */
 private frameOffset=new Vector3();
 setView(v:ViewPreset){this.frame(new Sphere(this.target.clone().sub(this.frameOffset),this.radiusInView()),{view:v,distance:this.sph.radius});}
 /** Advance damping/inertia/glides; returns true when the camera moved (render this frame). */
 update(dt:number):boolean{
  dt=Math.min(.1,Math.max(0,dt));let moved=this.dirty;this.dirty=false;
  if(this.glide){const g=this.glide,p=g.dur<=0?1:Math.min(1,(performance.now()-g.t0)/g.dur),k=(g.ease??SPRING_EASE)(p);
   this.target.lerpVectors(g.fromT,g.toT,k);this.sph.radius=Math.exp(MathUtils.lerp(Math.log(Math.max(1e-6,g.fromS.radius)),Math.log(Math.max(1e-6,g.toS.radius)),k)); /* log-radius: long fly-tos feel even */this.sph.phi=MathUtils.lerp(g.fromS.phi,g.toS.phi,k);this.sph.theta=g.fromS.theta+shortestAngle(g.fromS.theta,g.toS.theta)*k;
   if(p>=1)this.glide=null;moved=true;}
  // release coast: exponential decay (τ = 120 ms) — no overshoot, settles in ~0.5 s; nothing accumulates while dragging
  const f=reducedMotion()?0:Math.exp(-dt/.12);
  if(!this.drag&&(Math.abs(this.vTheta)>1e-3||Math.abs(this.vPhi)>1e-3)){this.sph.theta+=this.vTheta*dt;this.sph.phi+=this.vPhi*dt;this.vTheta*=f;this.vPhi*=f;if(Math.abs(this.vTheta)+Math.abs(this.vPhi)<=2e-3)this.vTheta=this.vPhi=0;moved=true;}
  if(!this.drag&&this.vPan.lengthSq()>1e-8){this.target.addScaledVector(this.vPan,dt);this.clampTarget(this.target);this.vPan.multiplyScalar(f);if(this.vPan.lengthSq()<=1e-8)this.vPan.set(0,0,0);moved=true;}
  if(this.zoomGoal){const g=this.zoomGoal,k=reducedMotion()?1:1-dampFactor(.72,dt);
   this.target.lerp(g.t,k);this.sph.radius=MathUtils.lerp(this.sph.radius,g.r,k);
   if(this.target.distanceToSquared(g.t)<1e-8*Math.max(1,g.r*g.r)&&Math.abs(this.sph.radius-g.r)<1e-4*Math.max(1,g.r)){this.target.copy(g.t);this.sph.radius=g.r;this.zoomGoal=null;}
   moved=true;}
  if(this.o.colliders&&(moved||(this.effR>=0&&!this.collSettled))){const ch=this.collide(dt);this.collSettled=!ch&&!moved;if(ch)moved=true;}
  if(!moved)return false;
  this.sph.phi=MathUtils.clamp(this.sph.phi,this.o.minPolar,this.o.maxPolar);this.sph.radius=MathUtils.clamp(this.sph.radius,this.minDist,this.maxDist);
  const view=this.effR>=0?new Spherical(this.effR,this.sph.phi,this.sph.theta):this.sph;
  this.camera.position.setFromSpherical(view).add(this.target);this.camera.lookAt(this.target);
  const d=this.camera.position.distanceTo(this.bounds.center),{near,far}=clipPlanes(this.sph.radius,Math.max(this.bounds.radius,d-this.sph.radius+this.bounds.radius));
  if(Math.abs(this.camera.near-near)>near*.05||Math.abs(this.camera.far-far)>far*.05){this.camera.near=near;this.camera.far=far;this.camera.updateProjectionMatrix();}
  this.o.onChange?.();for(const f of this.subs)f();return true;
 }
 /** True while orbiting/panning/zooming/gliding (scenes can pause hover picking). */
 /** True while a glide (setPose / frame) is still travelling. */
 get gliding(){return Boolean(this.glide);}
 get active(){return Boolean((this.effR>=0&&this.collCap>=this.sph.radius)||this.drag||this.glide||Math.abs(this.vTheta)+Math.abs(this.vPhi)>2e-3||this.zoomGoal||this.vPan.lengthSq()>1e-8);}
 dispose(){for(const f of this.off)f();this.off=[];const i=live.indexOf(this);if(i>=0){live.splice(i,1);for(const f of liveSubs)f();}}
 /** Current orbit angles (radians): theta around +Y from the front axis, phi from +Y. */
 get orientation(){return {theta:this.sph.theta,phi:this.sph.phi,radius:this.sph.radius};}
 subscribe(f:()=>void){this.subs.add(f);return()=>{this.subs.delete(f);};}
 /** F: frame the scene's selection (or the bounds when nothing is selected). */
 frameSelection(){const b=this.o.selection?.();if(b)this.frame(b,{padding:1.35});else this.fitAll();}
 /** Double-click fly-to: frame the thing tightly and never back away from it (QA39f P1-4) — at most the current distance,
  at least the minimum distance; keeps the viewing direction. */
 flyTo(box:Box3|Sphere){const s=box instanceof Box3?box.getBoundingSphere(new Sphere()):box;const fit=framingDistance(Math.max(1e-3,s.radius),this.camera.fov,this.camera.aspect||1,1.3);
  const d=MathUtils.clamp(Math.min(fit,this.sph.radius*.85),Math.max(this.minDist,s.radius*1.05),this.maxDist);this.frame(s,{distance:d});}
 /** Home: fit everything, keeping the current viewing direction (never zooms out oddly: padding 1.1). */
 fitAll(){const c=this.o.content?.();this.frame(c&&!c.isEmpty()?c:this.box??this.bounds,{padding:1.1});}
 /** Camera pose: orbit target, distance, yaw (= theta, radians around +Y from the front axis) and pitch (= phi, radians from +Y). */
 getPose():CameraPose{return {target:[this.target.x,this.target.y,this.target.z],radius:this.sph.radius,yaw:this.sph.theta,pitch:this.sph.phi};}
 /** Restore a pose (e.g. after a scene rebuild): snaps by default, glides with {animate:true}; clamped to the rig's limits. */
 setPose(p:CameraPose,o:{animate?:boolean;duration?:number;/** easing for this glide (default inOutCubic); e.g. a spring curve */ease?:(t:number)=>number}={}){const s=new Spherical(MathUtils.clamp(p.radius,this.minDist,this.maxDist),MathUtils.clamp(p.pitch,this.o.minPolar,this.o.maxPolar),p.yaw);
  this.glideTo(new Vector3(...p.target),s,o.animate?(o.duration??420):0,o.ease);this.dirty=true;}
 private subs=new Set<()=>void>();
 // ───────── internals ─────────
 private radiusInView(){return Math.max(this.minDist,this.sph.radius*Math.sin(MathUtils.degToRad(this.camera.fov)/2)/1.15);}
 private presetDir(v:ViewPreset){const [x,y,z]=PRESET_DIR[v];const f=this.o.front.clone().setY(0).normalize(),r=new Vector3().crossVectors(new Vector3(0,1,0),f).normalize();return new Vector3().addScaledVector(r,x).addScaledVector(new Vector3(0,1,0),y).addScaledVector(f,z).normalize();}
 private glideTo(t:Vector3,s:Spherical,dur:number,ez?:(t:number)=>number){this.vTheta=this.vPhi=0;this.zoomGoal=null;this.vPan.set(0,0,0);if(reducedMotion()||dur<=0){this.target.copy(t);this.sph.copy(s);this.sph.phi=MathUtils.clamp(this.sph.phi,this.o.minPolar,this.o.maxPolar);this.glide=null;this.dirty=true;this.apply();return;}this.glide={t0:performance.now(),dur,fromT:this.target.clone(),toT:t,fromS:this.sph.clone(),toS:s,ease:ez};}
 /** Largest rectangle of the canvas that no overlay covers: a 12×8 grid of elementsFromPoint samples (only elements that
  take pointer events count — pass-through hint text does not hide content). Undefined when nothing covers the canvas. */
 visibleRegion():{left:number;top:number;width:number;height:number}|undefined{
  if(this.o.visibleRect)return this.o.visibleRect();
  if(typeof document==='undefined'||typeof document.elementFromPoint!=='function')return undefined;
  const r=this.dom.getBoundingClientRect();if(r.width<40||r.height<40)return undefined;
  // 24×16 samples; an overlay only counts when its positioned box covers ≥ 4 % of the canvas (a rail, a docked card), so
  // small floating controls (view cube, buttons) don't push the content around
  const C=24,R=16,free:boolean[][]=[];let any=false;const area=r.width*r.height,big=new Map<Element,boolean>();
  const rootOf=(el:Element)=>{let e:Element|null=el;while(e&&e!==document.body){const pos=getComputedStyle(e).position;if(pos==='absolute'||pos==='fixed'||pos==='sticky')return e;e=e.parentElement;}return el;};
  for(let j=0;j<R;j++){free.push([]);for(let i=0;i<C;i++){const x=r.left+(i+.5)*r.width/C,y=r.top+(j+.5)*r.height/R;const el=document.elementFromPoint(x,y);let ok=!el||el===this.dom||this.dom.contains(el);
    if(!ok&&el){const root=rootOf(el);let b=big.get(root);if(b===undefined){const q=root.getBoundingClientRect(),ix=Math.max(0,Math.min(q.right,r.right)-Math.max(q.left,r.left)),iy=Math.max(0,Math.min(q.bottom,r.bottom)-Math.max(q.top,r.top));b=ix*iy>=area*.04;big.set(root,b);}ok=!b;}
    free[j].push(ok);if(!ok)any=true;}}
  if(!any)return undefined;
  // maximal all-free rectangle (histogram method)
  const h=new Array(C).fill(0);let best={a:0,i0:0,i1:C,j0:0,j1:R};
  for(let j=0;j<R;j++){for(let i=0;i<C;i++)h[i]=free[j][i]?h[i]+1:0;
   for(let i=0;i<C;i++){let mn=Infinity;for(let k=i;k<C;k++){mn=Math.min(mn,h[k]);if(!mn)break;const a=mn*(k-i+1);if(a>best.a)best={a,i0:i,i1:k+1,j0:j-mn+1,j1:j+1};}}}
  if(best.a<C*R*.25)return undefined; // mostly covered: framing against the full canvas is the better guess
  return {left:r.left+best.i0*r.width/C,top:r.top+best.j0*r.height/R,width:(best.i1-best.i0)*r.width/C,height:(best.j1-best.j0)*r.height/R};
 }
 /** Camera distance actually used: the orbit radius, pulled in smoothly while a collider sits between camera and target. */
 private effR=-1;private collSettled=true;private collRay=new Raycaster();private lastColl=0;private collCap=Infinity;
 private collide(dt:number):boolean{
  const cs=this.o.colliders?.();if(!cs?.length||this.drag?.mode==='pan'){const was=this.effR>=0&&Math.abs(this.effR-this.sph.radius)>1e-4;this.effR=-1;return was;}
  const now=performance.now();
  if(now-this.lastColl>50){this.lastColl=now;const dir=new Vector3().setFromSpherical(this.sph).normalize();this.collRay.set(this.target,dir);this.collRay.far=this.sph.radius;
   // colliders that carry a bounding box (userData.bb: a rack enclosure) are tested as that box — cheap and solid; others by mesh
   let best=Infinity;const p=new Vector3();
   for(const o of cs){const bb=o.userData?.bb as Box3|undefined;if(bb){if(this.collRay.ray.intersectBox(bb,p)){const d=p.distanceTo(this.target);if(d>this.minDist*.5&&d<best)best=d;}continue;}
    const h=this.collRay.intersectObject(o,true).find(x=>x.object.visible&&(x.object as {isMesh?:boolean}).isMesh&&x.distance>this.minDist*.5);if(h&&h.distance<best)best=h.distance;}
   this.collCap=best<this.sph.radius?Math.max(this.minDist,best-Math.max(.08,this.bounds.radius*.01)):Infinity;}
  const want=Math.min(this.sph.radius,this.collCap),cur=this.effR<0?this.sph.radius:this.effR;
  const k=reducedMotion()?1:1-Math.exp(-dt/(want<cur?.06:.25)); /* pull in quickly, ease back out */
  const next=cur+(want-cur)*k;const changed=Math.abs(next-cur)>1e-4;this.effR=Math.abs(next-this.sph.radius)<1e-4?-1:next;return changed;
 }
 private cursorPoint(cx:number,cy:number):Vector3|null{
  const r=this.dom.getBoundingClientRect(),ndc=new Vector2(((cx-r.left)/r.width)*2-1,-((cy-r.top)/r.height)*2+1),ray=new Raycaster();ray.setFromCamera(ndc,this.camera);
  const n=this.camera.getWorldDirection(new Vector3()),plane=new Plane().setFromNormalAndCoplanarPoint(n,this.target),hit=new Vector3();return ray.ray.intersectPlane(plane,hit)?hit:null;
 }
 /** Grab-pan, applied immediately: the target (and with it the grabbed point at the target's depth) moves exactly with the
  cursor — 1 px of cursor = 1 px on screen. `coast` records it for the release inertia. */
 private panBy(dx:number,dy:number,coast=true){const r=this.dom.getBoundingClientRect(),h=r.height||1,dist=this.effR>=0?this.effR:this.sph.radius,world=2*dist*Math.tan(MathUtils.degToRad(this.camera.fov)/2)/h*this.o.panSpeed;
  this.camera.updateMatrixWorld();const right=new Vector3().setFromMatrixColumn(this.camera.matrixWorld,0),up=new Vector3().setFromMatrixColumn(this.camera.matrixWorld,1);
  const prev=this.target.clone(),d=new Vector3().addScaledVector(right,-dx*world).addScaledVector(up,dy*world);this.target.add(d);this.clampTarget(this.target);const actual=this.target.clone().sub(prev);this.frameOffset.set(0,0,0);this.zoomGoal=null;this.glide=null;this.dirty=true;
  if(coast)this.record(0,0,actual);else this.apply();}
 /** Orbit, applied immediately (≈ 0.45° per px at a 800 px canvas, scaled by the canvas height as before). */
 private orbitBy(dx:number,dy:number,coast=true){const r=this.dom.getBoundingClientRect(),k=2*Math.PI/(r.height||1)*this.o.rotateSpeed*.6,dT=-dx*k,dP=-dy*k;
  this.sph.theta+=dT;this.sph.phi=MathUtils.clamp(this.sph.phi+dP,this.o.minPolar,this.o.maxPolar);this.glide=null;this.dirty=true;if(coast)this.record(dT,dP,new Vector3());else this.apply();}
 /** Walk (WASD / QE): move the camera and its target together — forward/back along the view direction projected on the
  floor, sideways along the camera's right, up/down along +Y. One key press glides ~8 % of the viewing distance. */
 walk(forward:number,right:number,up:number,speed=1){const step=Math.max(this.minDist*.5,this.sph.radius*.08)*speed,per=1/.12;
  this.camera.updateMatrixWorld();const f=this.camera.getWorldDirection(new Vector3()).setY(0);if(f.lengthSq()<1e-6)f.set(0,0,-1).applyQuaternion(this.camera.quaternion).setY(0);f.normalize();
  const r=new Vector3().crossVectors(f,new Vector3(0,1,0)).normalize(),d=new Vector3().addScaledVector(f,forward*step).addScaledVector(r,right*step).addScaledVector(new Vector3(0,1,0),up*step);
  this.frameOffset.set(0,0,0);this.zoomGoal=null;this.glide=null;
  if(reducedMotion()){this.target.add(d);this.clampTarget(this.target);this.apply();}else this.vPan.addScaledVector(d,per);this.dirty=true;this.o.onChange?.();}
 /** Keyboard steps glide a little instead of jumping (smooth arrows). */
 private nudge(kind:'orbit'|'pan',dx:number,dy:number){const per=1/.12; /* coast integral = v·τ: velocity that travels exactly the step */
  if(kind==='orbit'){const r=this.dom.getBoundingClientRect(),k=2*Math.PI/(r.height||1)*this.o.rotateSpeed*.6;this.vTheta+=-dx*k*per;this.vPhi+=-dy*k*per;}
  else{const r=this.dom.getBoundingClientRect(),h=r.height||1,world=2*this.sph.radius*Math.tan(MathUtils.degToRad(this.camera.fov)/2)/h;this.camera.updateMatrixWorld();
   this.vPan.addScaledVector(new Vector3().setFromMatrixColumn(this.camera.matrixWorld,0),-dx*world*per).addScaledVector(new Vector3().setFromMatrixColumn(this.camera.matrixWorld,1),dy*world*per);}
  if(reducedMotion()){this.sph.theta+=this.vTheta*.12;this.sph.phi=MathUtils.clamp(this.sph.phi+this.vPhi*.12,this.o.minPolar,this.o.maxPolar);this.target.addScaledVector(this.vPan,.12);this.clampTarget(this.target);this.vTheta=this.vPhi=0;this.vPan.set(0,0,0);this.apply();}this.dirty=true;this.o.onChange?.();}
 private record(dT:number,dP:number,pan:Vector3){const t=performance.now();this.trail.push({t,dTheta:dT,dPhi:dP,pan});while(this.trail.length&&t-this.trail[0].t>60)this.trail.shift();this.apply();}
 /** Push the current pose to the camera now (direct manipulation must not wait a frame). */
 private apply(){this.sph.radius=MathUtils.clamp(this.sph.radius,this.minDist,this.maxDist);this.camera.position.setFromSpherical(this.effR>=0?new Spherical(this.effR,this.sph.phi,this.sph.theta):this.sph).add(this.target);this.collSettled=false;this.camera.lookAt(this.target);this.camera.updateMatrixWorld();this.o.onChange?.();for(const f of this.subs)f();}
 /** Release: seed the coast from the last 60 ms of motion (nothing if the pointer was still at release). */
 private release(){const t=performance.now(),tr=this.trail.filter(x=>t-x.t<=60);this.trail=[];if(reducedMotion()||tr.length<2){this.vTheta=this.vPhi=0;this.vPan.set(0,0,0);return;}
  // gentle: 60 % of the release speed over ≥ 50 ms, and the coast never travels more than half of the last 60 ms of motion
  const span=Math.max(50,t-tr[0].t)/1000,k=Math.min(.6/span,.5/.12);
  this.vTheta=tr.reduce((s,x)=>s+x.dTheta,0)*k;this.vPhi=tr.reduce((s,x)=>s+x.dPhi,0)*k;this.vPan=tr.reduce((s,x)=>s.add(x.pan),new Vector3()).multiplyScalar(k);this.dirty=true;}
 /** Orbit pivot on a picked object under the press: retarget to the object depth without moving the camera;
     dragging on blank space keeps the existing target and distance steady (never collapses into the floor or behind a rack). */
 private pivotAt(cx:number,cy:number){const picked=this.o.pick?.(cx,cy);if(!picked)return;
  const cam=this.camera.position.clone(),hit=this.surfaceAt(cx,cy,cam);if(!hit)return;
  // keep the view exactly as it is (no jump on press): the new pivot is on the view axis at the depth of the picked object
  const dir=this.camera.getWorldDirection(new Vector3()),depth=hit.point.clone().sub(cam).dot(dir);if(depth<=this.minDist*1.01)return;
  const p=cam.clone().addScaledVector(dir,depth);if(p.distanceTo(this.target)<1e-6)return;this.target.copy(p);this.frameOffset.set(0,0,0);this.sph.setFromVector3(cam.clone().sub(p));this.sph.makeSafe();}
 /** Wheel / pinch / Q·E dolly. Each notch (deltaY 100) moves ~12 % of the way to the SURFACE under the cursor
  (the picked part/device, else the floor), never closer than a margin set by the hit object's size and never past
  the floor; zooming out backs off from the cursor point. Without a cursor it dollies toward the orbit target. */
 private zoomBy(delta:number,cx?:number,cy?:number){
  this.glide=null;const notches=delta/100*this.o.zoomSpeed,base=this.zoomGoal??{t:this.target.clone(),r:this.sph.radius};
  const cam=new Vector3().setFromSpherical(new Spherical(base.r,this.sph.phi,this.sph.theta)).add(base.t);
  if(notches>0||cx===undefined||cy===undefined){const r=MathUtils.clamp(base.r*Math.pow(1.12,Math.max(notches,-6)),this.minDist,this.maxDist);this.zoomGoal={t:this.clampTarget(base.t.clone()),r};if(notches<0&&r===this.minDist)this.atLimit=true;return;}
  const hit=this.surfaceAt(cx,cy,cam);
  if(!hit||hit.kind==='floor'){
   // Cursor is over empty floor or open air: dolly smoothly toward the current orbit target (never leap out to a distant floor point 30–100 m behind the racks)
   let r=MathUtils.clamp(base.r*Math.pow(.88,-notches),this.minDist,this.maxDist);
   const fy=this.floorY();
   if(fy!==null){
    const cosPhi=Math.cos(this.sph.phi);
    const minY=fy+0.2;
    if(cosPhi>1e-4&&base.t.y+r*cosPhi<minY)r=Math.min(this.maxDist,Math.max(r,Math.min(base.r,(minY-base.t.y)/cosPhi)));
    // Keep vertical clearance above floor without ever jumping outward past the starting radius
    if(hit?.kind==='floor'&&base.t.y<=fy+0.05)r=Math.max(r,Math.min(base.r,this.maxDist,hit.margin));
   }
   this.atLimit=r>=base.r-1e-6;
   this.zoomGoal={t:this.clampTarget(base.t.clone()),r};
   return;
  }
  const d=cam.distanceTo(hit.point),step=1-Math.pow(.88,-notches);        // fraction of the way to the picked device/rack
  const maxFrac=Math.max(0,1-hit.margin/d),frac=Math.min(step,maxFrac);
  this.atLimit=frac<step-1e-6;
  if(frac<=1e-6)return;
  // move the camera along the cursor ray toward the picked object: the orbit target slides toward it by the same fraction
  const t=base.t.clone().lerp(hit.point,frac),r=MathUtils.clamp(base.r*(1-frac),this.minDist,this.maxDist); /* a reachable goal: it always settles (A-4) */
  this.zoomGoal={t:this.clampTarget(t),r};this.frameOffset.set(0,0,0);
 }
 /** True when the last zoom-in was stopped by a surface margin / floor (tests and UI hints read it). */
 atLimit=false;
 /** Floor height for floor-standing scenes (orbit clamped above the horizon): explicit option, else y=0 when the
  padded scene bounds straddle it (scenes stand gear on y=0), else the bounds' bottom. Free-floating views have none. */
 private floorY():number|null{if(this.o.floorY!==undefined)return this.o.floorY;if(this.o.maxPolar>Math.PI/2+1e-3)return null;if(this.box)return this.box.min.y<0&&this.box.max.y>0?0:this.box.min.y;return this.bounds.center.y-this.bounds.radius;}
 private clampTarget(t:Vector3){const fy=this.floorY()??-Infinity;if(t.y<fy)t.y=fy;
  const content=this.o.content?.();
  if(content&&!content.isEmpty()){const cs=content.getBoundingSphere(new Sphere());const b=content.clone().expandByScalar(Math.max(2.0,cs.radius*.45));b.clampPoint(t,t);if(t.y<fy)t.y=fy;return t;}
  if(this.box){const b=this.box.clone().expandByScalar(this.bounds.radius*.1);b.clampPoint(t,t);}else{const c=this.bounds.center,R=this.bounds.radius*1.1;if(t.distanceTo(c)>R)t.sub(c).setLength(R).add(c);}return t;}
 private surfaceAt(cx:number,cy:number,cam:Vector3):{point:Vector3;margin:number;kind:'object'|'floor'}|null{
  const r=this.dom.getBoundingClientRect(),ndc=new Vector2(((cx-r.left)/(r.width||1))*2-1,-((cy-r.top)/(r.height||1))*2+1),rc=new Raycaster();
  const saved=this.camera.position.clone();this.camera.position.copy(cam);this.camera.lookAt(this.zoomGoal?.t??this.target);this.camera.updateMatrixWorld();rc.setFromCamera(ndc,this.camera);this.camera.position.copy(saved);this.camera.lookAt(this.target);this.camera.updateMatrixWorld();
  const ray=rc.ray;let best:{point:Vector3;margin:number;d:number;kind:'object'|'floor'}|null=null;
  const picked=this.o.pick?.(cx,cy);
  if(picked){const bx=picked instanceof Box3?picked:new Box3().setFromCenterAndSize(picked.center,new Vector3(1,1,1).multiplyScalar(picked.radius*2));const p=ray.intersectBox(bx,new Vector3());
   const size=bx.getSize(new Vector3()).length();if(p){const d=p.distanceTo(ray.origin);best={point:p,margin:Math.max(.02,Math.min(size*.2,this.bounds.radius*.2)),d,kind:'object'};}}
  const roots=this.o.surfaces?.();
  if(roots){const hits=rc.intersectObjects(Array.isArray(roots)?roots:[roots],true).filter(h=>(h.object as {isMesh?:boolean}).isMesh&&h.object.visible);
   const h=hits[0];if(h&&(!best||h.distance<best.d)){let own:Object3D|null=null;for(let q:Object3D|null=h.object;q;q=q.parent){if(q.userData?.deviceId||q.userData?.rackFrame||q.userData?.slot||q.userData?.component||q.name==='inspectable-chassis'||/^rack /.test(q.name)){own=q;break;}}
    if(own){const bb=new Box3().setFromObject(own), /* margin from the owning device / rack, not the sub-mesh (A-5) */size=bb.isEmpty()?.2:bb.getSize(new Vector3()).length();best={point:h.point.clone(),margin:Math.max(.02,Math.min(size*.25,this.bounds.radius*.15)),d:h.distance,kind:'object'};}
    else{best={point:h.point.clone(),margin:Math.max(.5,this.bounds.radius*.5),d:h.distance,kind:'floor'};}}}
  // the floor (bottom of the scene bounds) is a hard surface too
  const floorY=this.floorY();
  if(floorY!==null&&ray.direction.y<-1e-4){const tf=(floorY-ray.origin.y)/ray.direction.y;if(tf>0){const p=ray.at(tf,new Vector3()),m=Math.max(.5,this.bounds.radius*.5); /* empty floor: stop well above it so the view keeps context (never a blank close-up of the floor) */if(!best||tf<best.d)best={point:p,margin:m,d:tf,kind:'floor'};}}
  return best?{point:best.point,margin:best.margin,kind:best.kind}:null;
 }
 private attach(){
  const el=this.dom,on=<K extends keyof HTMLElementEventMap>(t:K,f:(e:HTMLElementEventMap[K])=>void,o?:AddEventListenerOptions)=>{el.addEventListener(t,f as EventListener,o);this.off.push(()=>el.removeEventListener(t,f as EventListener,o));};
  // right-drag pan: Windows fires contextmenu after pointerup — keep the menu away for 300 ms after a right drag (A-13)
  on('contextmenu',e=>{if(this.drag?.mode==='pan'||performance.now()<this.ctxGuard)e.preventDefault();});
  const centroid=()=>{const v=[...this.touches.values()];return {x:v.reduce((s,p)=>s+p.x,0)/v.length,y:v.reduce((s,p)=>s+p.y,0)/v.length};};let twoC:{x:number;y:number}|null=null;
  on('pointerdown',e=>{if(e.pointerType==='touch'){this.touches.set(e.pointerId,{x:e.clientX,y:e.clientY});if(this.touches.size===2){const [a,b]=[...this.touches.values()];this.pinch=Math.hypot(a.x-b.x,a.y-b.y);twoC=centroid();this.drag=null;return;}}
   if(this.o.canDrag&&!this.o.canDrag(e))return;
   const mode=e.button===2||e.shiftKey||e.button===1?'pan':'orbit';this.drag={id:e.pointerId,mode,x:e.clientX,y:e.clientY,moved:0,x0:e.clientX,y0:e.clientY};this.vTheta=this.vPhi=0;this.vPan.set(0,0,0);this.trail=[];
   try{el.setPointerCapture?.(e.pointerId);}catch{/* no active pointer (synthetic) */}});
  on('pointermove',e=>{if(this.touches.has(e.pointerId)){this.touches.set(e.pointerId,{x:e.clientX,y:e.clientY});if(this.touches.size===2){const [a,b]=[...this.touches.values()],d=Math.hypot(a.x-b.x,a.y-b.y),c=centroid();
     if(twoC)this.panBy(c.x-twoC.x,c.y-twoC.y,false);twoC=c; /* two-finger drag pans (A-12) */if(this.pinch){this.zoomBy((this.pinch-d)*3,c.x,c.y);}this.pinch=d;return;}}
   const g=this.drag;if(!g||g.id!==e.pointerId)return;
   // a click is not a drag: nothing moves (no pivot re-pick, no glide cancel) until the pointer travels 3 px (QA39f P2-8)
   if(g.moved<3){const tot=Math.abs(e.clientX-(g.x0??g.x))+Math.abs(e.clientY-(g.y0??g.y));if(tot<3)return;g.moved=tot;this.glide=null;this.zoomGoal=null;
    if(g.mode==='orbit'&&!g.pivoted){g.pivoted=true;this.pivotAt(g.x0??g.x,g.y0??g.y);} /* orbit around what is under the press (A-6) */}
   const dx=e.clientX-g.x,dy=e.clientY-g.y;g.x=e.clientX;g.y=e.clientY;g.moved+=Math.abs(dx)+Math.abs(dy);if(g.mode==='orbit')this.orbitBy(dx,dy);else this.panBy(dx,dy);});
  const end=(e:PointerEvent)=>{this.touches.delete(e.pointerId);if(this.touches.size<2){this.pinch=0;twoC=null;}
   // 2 → 1 finger: the remaining finger resumes orbit from where it is (no jump)
   if(e.pointerType==='touch'&&this.touches.size===1){const [[id,p]]=[...this.touches.entries()];this.drag={id,mode:'orbit',x:p.x,y:p.y,moved:0};return;}
   if(this.drag?.id===e.pointerId){if(this.drag.mode==='pan'&&this.drag.moved>3)this.ctxGuard=performance.now()+300;this.drag=null;this.release();}};
  on('pointerup',end);on('pointercancel',end);on('lostpointercapture',end); /* alt-tab / OS gesture: never stick to the pointer (A-14) */
  // Double-click a picked device/port to fly in; double-click blank space to smoothly fit all (instant escape if zoomed in tight)
  on('dblclick',e=>{const b=this.o.pick?.(e.clientX,e.clientY);if(b)this.flyTo(b);else this.fitAll();});
  // wheel: zoom to cursor; a trackpad two-finger scroll (horizontal component or fractional pixel deltas without ctrl) pans
  // instead (Sketchfab / Figma convention); ctrl+wheel (= pinch on trackpads) zooms
  on('wheel',e=>{e.preventDefault();const px=e.deltaMode===1?16:1,d=e.deltaY*px,trackpad=!e.ctrlKey&&e.deltaMode===0&&(Math.abs(e.deltaX)>0||(d!==0&&Math.abs(d)<40&&!Number.isInteger(d)));
   if(trackpad){this.panBy(e.deltaX*px,e.deltaY*px,false);return;}this.zoomBy(e.ctrlKey?d*4:d,e.clientX,e.clientY);},{passive:false});
  if(this.o.keys){if(!el.hasAttribute('tabindex'))el.tabIndex=0;on('keydown',e=>{const k=e.key.toLowerCase(),s=e.shiftKey,step=24;
   const mv=(x:number,y:number)=>()=>this.nudge(s?'pan':'orbit',x,y);
   // QA39f P2-9: one binding set in every 3D view — WASD walk, Q/E down/up, arrows orbit (Shift pans), +/− zoom
   const walk=(fx:number,rx:number,uy:number)=>()=>this.walk(fx,rx,uy,s?2.5:1);
   const map:Record<string,()=>void>={arrowleft:mv(-step,0),arrowright:mv(step,0),arrowup:mv(0,-step),arrowdown:mv(0,step),
    w:walk(1,0,0),s:walk(-1,0,0),a:walk(0,-1,0),d:walk(0,1,0),q:walk(0,0,-1),e:walk(0,0,1),
    f:()=>this.frameSelection(),home:()=>this.fitAll(),'+':()=>this.zoomBy(-160),'=':()=>this.zoomBy(-160),'-':()=>this.zoomBy(160),'_':()=>this.zoomBy(160),'1':()=>this.setView('front'),'2':()=>this.setView('rear'),'3':()=>this.setView('left'),'4':()=>this.setView('right'),'5':()=>this.setView('top'),'6':()=>this.setView('bottom'),'0':()=>this.setView('iso')};
   const f=map[k];if(f&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();f();}});}
 }
}
const shortestAngle=(a:number,b:number)=>{let d=(b-a)%(Math.PI*2);if(d>Math.PI)d-=Math.PI*2;if(d<-Math.PI)d+=Math.PI*2;return d;};

/** v36: render at a lower device-pixel ratio while the camera moves and restore full resolution ~160 ms after it rests
    (fill cost drops ~4× on retina screens during orbit/zoom; the still image stays crisp). Returns an unsubscribe. */
export function adaptivePixelRatio(renderer:{setPixelRatio(n:number):void},rig:{subscribe(f:()=>void):()=>void},kick:()=>void,opts:{rest?:number;moving?:number;idleMs?:number}={}){
 const rest=opts.rest??Math.min(typeof devicePixelRatio==='number'?devicePixelRatio:1,2),moving=Math.min(rest,opts.moving??1),idle=opts.idleMs??160;
 if(rest<=moving)return ()=>{};
 let low=false,t:ReturnType<typeof setTimeout>|undefined;
 const off=rig.subscribe(()=>{if(!low){low=true;try{renderer.setPixelRatio(moving);}catch{/* disposed */}}
  if(t)clearTimeout(t);t=setTimeout(()=>{low=false;try{renderer.setPixelRatio(rest);kick();}catch{/* disposed */}},idle);});
 return ()=>{off();if(t)clearTimeout(t);};
}
