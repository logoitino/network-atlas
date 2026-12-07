/* Unified 3D camera controller for every Network Atlas scene (ChassisViewer, RackScene, NetworkScene, DcHall3D).

   Input model (same in every view):
     left drag            orbit around the target            (touch: one finger)
     right / shift drag   pan the target in the view plane   (touch: two-finger drag)
     wheel                dolly toward the point under the cursor (touchpad pinch = ctrl+wheel, touch pinch)
     F / double-click     frame the selection / the clicked point, animated
     1 2 3 4 5 6 0        front · rear · left · right · top · bottom · isometric preset views
     arrows / WASD        orbit (Shift = pan); Q / E dolly out / in
   Motion: velocities decay with frame-rate-independent damping (inertia); presets and framing glide with an ease;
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
import {reducedMotion,ease} from './index.ts';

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
 private sph=new Spherical(10,Math.PI/3,Math.PI/4);private vTheta=0;private vPhi=0;private vPan=new Vector3();private zoomGoal:{t:Vector3;r:number}|null=null;
 private o:Required<Omit<CameraRigOptions,'onChange'|'front'|'selection'|'pick'|'canDrag'|'surfaces'|'floorY'>>&{floorY?:number;onChange?:()=>void;front:Vector3;selection?:CameraRigOptions['selection'];pick?:CameraRigOptions['pick'];canDrag?:CameraRigOptions['canDrag'];surfaces?:CameraRigOptions['surfaces']};
 private bounds=new Sphere(new Vector3(),5);private box:Box3|null=null;private minDist=0.05;private maxDist=200;
 private drag:{id:number;mode:'orbit'|'pan';x:number;y:number}|null=null;private touches=new Map<number,{x:number;y:number}>();private pinch=0;
 private glide:{t0:number;dur:number;fromT:Vector3;toT:Vector3;fromS:Spherical;toS:Spherical}|null=null;
 private off:(()=>void)[]=[];private dirty=true;
 constructor(camera:PerspectiveCamera,dom:HTMLElement,opts:CameraRigOptions={}){
  this.camera=camera;this.dom=dom;
  this.o={damping:.86,rotateSpeed:1,panSpeed:1,zoomSpeed:1,minFactor:1.25,maxFactor:6,minPolar:.02,maxPolar:Math.PI*.495,keys:true,...opts,front:opts.front??new Vector3(0,0,1)} as typeof this.o;
  this.sph.setFromVector3(camera.position.clone().sub(this.target));this.attach();
  live.push(this);for(const f of liveSubs)f();
 }
 // ───────── public API ─────────
 /** Scene bounds: drives auto near/far and the max distance. */
 setBounds(box:Box3|Sphere){const s=box instanceof Box3?box.getBoundingSphere(new Sphere()):box.clone();this.bounds=s;this.box=box instanceof Box3?box.clone():null;this.maxDist=Math.max(this.minDist*4,s.radius*this.o.maxFactor);this.dirty=true;}
 /** Frame a box/sphere from a preset (or the current direction), animated unless reduced motion. */
 frame(box:Box3|Sphere,opts:{view?:ViewPreset;padding?:number;animate?:boolean;duration?:number}={}){
  const s=box instanceof Box3?box.getBoundingSphere(new Sphere()):box;
  const r=Math.max(1e-3,s.radius),dist=framingDistance(r,this.camera.fov,this.camera.aspect||1,opts.padding??1.15);
  this.minDist=Math.max(1e-3,r*this.o.minFactor*.4);
  const to=new Spherical().setFromVector3(opts.view?this.presetDir(opts.view).multiplyScalar(dist):this.camera.position.clone().sub(this.target).setLength(dist));
  this.glideTo(s.center.clone(),to,opts.animate!==false?(opts.duration??520):0);
 }
 /** Orbit target follows a new selection (keeps the current viewing direction). */
 follow(box:Box3|Sphere){this.frame(box,{padding:1.6});}
 /** Zoom to a small part (port, PSU, latch): tighter padding, min distance from the part's own size. */
 focusPart(box:Box3|Sphere,view?:ViewPreset){const s=box instanceof Box3?box.getBoundingSphere(new Sphere()):box;this.frame(new Sphere(s.center,Math.max(s.radius,.02)),{padding:2.4,view});this.minDist=Math.max(.005,s.radius*.8);}
 setView(v:ViewPreset){this.frame(new Sphere(this.target.clone(),this.radiusInView()),{view:v});}
 /** Advance damping/inertia/glides; returns true when the camera moved (render this frame). */
 update(dt:number):boolean{
  dt=Math.min(.1,Math.max(0,dt));let moved=this.dirty;this.dirty=false;
  if(this.glide){const g=this.glide,p=g.dur<=0?1:Math.min(1,(performance.now()-g.t0)/g.dur),k=ease.inOutCubic(p);
   this.target.lerpVectors(g.fromT,g.toT,k);this.sph.radius=MathUtils.lerp(g.fromS.radius,g.toS.radius,k);this.sph.phi=MathUtils.lerp(g.fromS.phi,g.toS.phi,k);this.sph.theta=g.fromS.theta+shortestAngle(g.fromS.theta,g.toS.theta)*k;
   if(p>=1)this.glide=null;moved=true;}
  const f=reducedMotion()?0:dampFactor(this.o.damping,dt);
  if(Math.abs(this.vTheta)>1e-5||Math.abs(this.vPhi)>1e-5){this.sph.theta+=this.vTheta;this.sph.phi+=this.vPhi;this.vTheta*=f;this.vPhi*=f;moved=true;}
  if(this.vPan.lengthSq()>1e-12){this.target.add(this.vPan);this.vPan.multiplyScalar(f);moved=true;}
  if(this.zoomGoal){const g=this.zoomGoal,k=reducedMotion()?1:1-dampFactor(.72,dt);
   this.target.lerp(g.t,k);this.sph.radius=MathUtils.lerp(this.sph.radius,g.r,k);
   if(this.target.distanceToSquared(g.t)<1e-10&&Math.abs(this.sph.radius-g.r)<1e-5){this.target.copy(g.t);this.sph.radius=g.r;this.zoomGoal=null;}
   moved=true;}
  if(!moved)return false;
  this.sph.phi=MathUtils.clamp(this.sph.phi,this.o.minPolar,this.o.maxPolar);this.sph.radius=MathUtils.clamp(this.sph.radius,this.minDist,this.maxDist);
  this.camera.position.setFromSpherical(this.sph).add(this.target);this.camera.lookAt(this.target);
  const d=this.camera.position.distanceTo(this.bounds.center),{near,far}=clipPlanes(this.sph.radius,Math.max(this.bounds.radius,d-this.sph.radius+this.bounds.radius));
  if(Math.abs(this.camera.near-near)>near*.05||Math.abs(this.camera.far-far)>far*.05){this.camera.near=near;this.camera.far=far;this.camera.updateProjectionMatrix();}
  this.o.onChange?.();for(const f of this.subs)f();return true;
 }
 /** True while orbiting/panning/zooming/gliding (scenes can pause hover picking). */
 get active(){return Boolean(this.drag||this.glide||Math.abs(this.vTheta)+Math.abs(this.vPhi)>1e-4||this.zoomGoal||this.vPan.lengthSq()>1e-10);}
 dispose(){for(const f of this.off)f();this.off=[];const i=live.indexOf(this);if(i>=0){live.splice(i,1);for(const f of liveSubs)f();}}
 /** Current orbit angles (radians): theta around +Y from the front axis, phi from +Y. */
 get orientation(){return {theta:this.sph.theta,phi:this.sph.phi,radius:this.sph.radius};}
 subscribe(f:()=>void){this.subs.add(f);return()=>{this.subs.delete(f);};}
 /** F: frame the scene's selection (or the bounds when nothing is selected). */
 frameSelection(){const b=this.o.selection?.();this.follow(b??this.bounds);}
 private subs=new Set<()=>void>();
 // ───────── internals ─────────
 private radiusInView(){return Math.max(this.minDist,this.sph.radius*Math.sin(MathUtils.degToRad(this.camera.fov)/2)/1.15);}
 private presetDir(v:ViewPreset){const [x,y,z]=PRESET_DIR[v];const f=this.o.front.clone().setY(0).normalize(),r=new Vector3().crossVectors(new Vector3(0,1,0),f).normalize();return new Vector3().addScaledVector(r,x).addScaledVector(new Vector3(0,1,0),y).addScaledVector(f,z).normalize();}
 private glideTo(t:Vector3,s:Spherical,dur:number){this.vTheta=this.vPhi=0;this.zoomGoal=null;this.vPan.set(0,0,0);if(reducedMotion()||dur<=0){this.target.copy(t);this.sph.copy(s);this.glide=null;this.dirty=true;return;}this.glide={t0:performance.now(),dur,fromT:this.target.clone(),toT:t,fromS:this.sph.clone(),toS:s};}
 private cursorPoint(cx:number,cy:number):Vector3|null{
  const r=this.dom.getBoundingClientRect(),ndc=new Vector2(((cx-r.left)/r.width)*2-1,-((cy-r.top)/r.height)*2+1),ray=new Raycaster();ray.setFromCamera(ndc,this.camera);
  const n=this.camera.getWorldDirection(new Vector3()),plane=new Plane().setFromNormalAndCoplanarPoint(n,this.target),hit=new Vector3();return ray.ray.intersectPlane(plane,hit)?hit:null;
 }
 private panBy(dx:number,dy:number){const r=this.dom.getBoundingClientRect(),h=r.height||1,dist=this.sph.radius,world=2*dist*Math.tan(MathUtils.degToRad(this.camera.fov)/2)/h*this.o.panSpeed;
  const right=new Vector3().setFromMatrixColumn(this.camera.matrix,0),up=new Vector3().setFromMatrixColumn(this.camera.matrix,1);this.vPan.addScaledVector(right,-dx*world).addScaledVector(up,dy*world);}
 private orbitBy(dx:number,dy:number){const r=this.dom.getBoundingClientRect(),k=2*Math.PI/(r.height||1)*this.o.rotateSpeed;this.vTheta-=dx*k*.6;this.vPhi-=dy*k*.6;}
 /** Wheel / pinch / Q·E dolly. Each notch (deltaY 100) moves ~12 % of the way to the SURFACE under the cursor
  (the picked part/device, else the floor), never closer than a margin set by the hit object's size and never past
  the floor; zooming out backs off from the cursor point. Without a cursor it dollies toward the orbit target. */
 private zoomBy(delta:number,cx?:number,cy?:number){
  const notches=delta/100*this.o.zoomSpeed,base=this.zoomGoal??{t:this.target.clone(),r:this.sph.radius};
  const cam=new Vector3().setFromSpherical(new Spherical(base.r,this.sph.phi,this.sph.theta)).add(base.t);
  if(notches>0||cx===undefined||cy===undefined){const r=MathUtils.clamp(base.r*Math.pow(1.12,Math.max(notches,-6)),this.minDist,this.maxDist);this.zoomGoal={t:this.clampTarget(base.t.clone()),r};if(notches<0&&r===this.minDist)this.atLimit=true;return;}
  const hit=this.surfaceAt(cx,cy,cam);
  if(!hit){const r=MathUtils.clamp(base.r*Math.pow(.88,-notches),this.minDist,this.maxDist);this.zoomGoal={t:base.t.clone(),r};return;}
  const d=cam.distanceTo(hit.point),step=1-Math.pow(.88,-notches);        // fraction of the way to the surface
  const maxFrac=Math.max(0,1-hit.margin/d),frac=Math.min(step,maxFrac);
  this.atLimit=frac<step-1e-6;
  if(frac<=1e-6)return;
  // move the camera along the cursor ray toward the hit point: the orbit target slides toward it by the same fraction
  const t=base.t.clone().lerp(hit.point,frac),r=Math.max(base.r*(1-frac),this.minDist*.25);
  this.zoomGoal={t:this.clampTarget(t),r};
 }
 /** True when the last zoom-in was stopped by a surface margin / floor (tests and UI hints read it). */
 atLimit=false;
 /** Floor height for floor-standing scenes (orbit clamped above the horizon): explicit option, else y=0 when the
  padded scene bounds straddle it (scenes stand gear on y=0), else the bounds' bottom. Free-floating views have none. */
 private floorY():number|null{if(this.o.floorY!==undefined)return this.o.floorY;if(this.o.maxPolar>Math.PI/2+1e-3)return null;if(this.box)return this.box.min.y<0&&this.box.max.y>0?0:this.box.min.y;return this.bounds.center.y-this.bounds.radius;}
 private clampTarget(t:Vector3){const fy=this.floorY()??-Infinity;if(t.y<fy)t.y=fy;if(this.box){const b=this.box.clone().expandByScalar(this.bounds.radius*.1);b.clampPoint(t,t);}else{const c=this.bounds.center,R=this.bounds.radius*1.1;if(t.distanceTo(c)>R)t.sub(c).setLength(R).add(c);}return t;}
 private surfaceAt(cx:number,cy:number,cam:Vector3):{point:Vector3;margin:number}|null{
  const r=this.dom.getBoundingClientRect(),ndc=new Vector2(((cx-r.left)/(r.width||1))*2-1,-((cy-r.top)/(r.height||1))*2+1),rc=new Raycaster();
  const saved=this.camera.position.clone();this.camera.position.copy(cam);this.camera.lookAt(this.zoomGoal?.t??this.target);this.camera.updateMatrixWorld();rc.setFromCamera(ndc,this.camera);this.camera.position.copy(saved);this.camera.lookAt(this.target);this.camera.updateMatrixWorld();
  const ray=rc.ray;let best:{point:Vector3;margin:number;d:number}|null=null;
  const picked=this.o.pick?.(cx,cy);
  if(picked){const bx=picked instanceof Box3?picked:new Box3().setFromCenterAndSize(picked.center,new Vector3(1,1,1).multiplyScalar(picked.radius*2));const p=ray.intersectBox(bx,new Vector3());
   const size=bx.getSize(new Vector3()).length();if(p){const d=p.distanceTo(ray.origin);best={point:p,margin:Math.max(.02,Math.min(size*.2,this.bounds.radius*.2)),d};}}
  const roots=this.o.surfaces?.();
  if(roots){const hits=rc.intersectObjects(Array.isArray(roots)?roots:[roots],true).filter(h=>(h.object as {isMesh?:boolean}).isMesh&&h.object.visible);
   const h=hits[0];if(h&&(!best||h.distance<best.d)){const bb=new Box3().setFromObject(h.object),size=bb.isEmpty()?.2:bb.getSize(new Vector3()).length();best={point:h.point.clone(),margin:Math.max(.02,Math.min(size*.25,this.bounds.radius*.15)),d:h.distance};}}
  // the floor (bottom of the scene bounds) is a hard surface too
  const floorY=this.floorY();
  if(floorY!==null&&ray.direction.y<-1e-4){const tf=(floorY-ray.origin.y)/ray.direction.y;if(tf>0){const p=ray.at(tf,new Vector3()),m=Math.max(.5,this.bounds.radius*.5); /* empty floor: stop well above it so the view keeps context (never a blank close-up of the floor) */if(!best||tf<best.d)best={point:p,margin:m,d:tf};}}
  return best?{point:best.point,margin:best.margin}:null;
 }
 private attach(){
  const el=this.dom,on=<K extends keyof HTMLElementEventMap>(t:K,f:(e:HTMLElementEventMap[K])=>void,o?:AddEventListenerOptions)=>{el.addEventListener(t,f as EventListener,o);this.off.push(()=>el.removeEventListener(t,f as EventListener,o));};
  on('contextmenu',e=>{if(this.drag?.mode==='pan')e.preventDefault();});
  on('pointerdown',e=>{if(e.pointerType==='touch'){this.touches.set(e.pointerId,{x:e.clientX,y:e.clientY});if(this.touches.size===2){const [a,b]=[...this.touches.values()];this.pinch=Math.hypot(a.x-b.x,a.y-b.y);this.drag=null;return;}}
   if(this.o.canDrag&&!this.o.canDrag(e))return;
   const mode=e.button===2||e.shiftKey||e.button===1?'pan':'orbit';this.drag={id:e.pointerId,mode,x:e.clientX,y:e.clientY};this.glide=null;el.setPointerCapture?.(e.pointerId);});
  on('pointermove',e=>{if(this.touches.has(e.pointerId)){this.touches.set(e.pointerId,{x:e.clientX,y:e.clientY});if(this.touches.size===2){const [a,b]=[...this.touches.values()],d=Math.hypot(a.x-b.x,a.y-b.y);if(this.pinch){this.zoomBy((this.pinch-d)*3,(a.x+b.x)/2,(a.y+b.y)/2);}this.pinch=d;return;}}
   const g=this.drag;if(!g||g.id!==e.pointerId)return;const dx=e.clientX-g.x,dy=e.clientY-g.y;g.x=e.clientX;g.y=e.clientY;if(g.mode==='orbit')this.orbitBy(dx,dy);else this.panBy(dx,dy);});
  const end=(e:PointerEvent)=>{this.touches.delete(e.pointerId);if(this.touches.size<2)this.pinch=0;if(this.drag?.id===e.pointerId)this.drag=null;};
  on('pointerup',end);on('pointercancel',end);
  on('dblclick',e=>{const b=this.o.pick?.(e.clientX,e.clientY);if(b)this.follow(b);else{const pt=this.cursorPoint(e.clientX,e.clientY);if(pt)this.glideTo(pt,this.sph.clone(),420);}});
  on('wheel',e=>{e.preventDefault();const d=e.deltaMode===1?e.deltaY*16:e.deltaY;this.zoomBy(e.ctrlKey?d*4:d,e.clientX,e.clientY);},{passive:false});
  if(this.o.keys){if(!el.hasAttribute('tabindex'))el.tabIndex=0;on('keydown',e=>{const k=e.key.toLowerCase(),s=e.shiftKey,step=24;
   const map:Record<string,()=>void>={arrowleft:()=>s?this.panBy(-step,0):this.orbitBy(-step,0),a:()=>s?this.panBy(-step,0):this.orbitBy(-step,0),arrowright:()=>s?this.panBy(step,0):this.orbitBy(step,0),d:()=>s?this.panBy(step,0):this.orbitBy(step,0),
    arrowup:()=>s?this.panBy(0,-step):this.orbitBy(0,-step),w:()=>s?this.panBy(0,-step):this.orbitBy(0,-step),arrowdown:()=>s?this.panBy(0,step):this.orbitBy(0,step),s:()=>s?this.panBy(0,step):this.orbitBy(0,step),
    f:()=>this.frameSelection(),q:()=>this.zoomBy(160),e:()=>this.zoomBy(-160),'1':()=>this.setView('front'),'2':()=>this.setView('rear'),'3':()=>this.setView('left'),'4':()=>this.setView('right'),'5':()=>this.setView('top'),'6':()=>this.setView('bottom'),'0':()=>this.setView('iso')};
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
