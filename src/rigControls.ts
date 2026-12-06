/* OrbitControls-shaped adapter over the shared CameraRig (src/motion/camera.ts), so every scene keeps one camera model
   (orbit / pan / dolly-to-cursor / presets / F frame / damping) while existing code that reads `controls.target`,
   toggles `controls.enabled` or writes the camera directly (guide glides, presets) keeps working: direct writes are
   detected on update() and folded back into the rig. */
import * as T from 'three';
import {CameraRig,type CameraRigOptions,type ViewPreset} from './motion/camera';

type RigInternals={sph:T.Spherical;dirty:boolean;glide:unknown};
export class RigControls{
 readonly rig:CameraRig;autoRotate=false;autoRotateSpeed=2;
 private on=true;
 /** Disabling mid-gesture (a press that became a device/part drag) also stops the rig's current orbit/pan. */
 get enabled(){return this.on;}
 set enabled(v:boolean){this.on=v;if(!v)(this.rig as unknown as {drag:unknown}).drag=null;}
 /** OrbitControls-style button maps: LEFT/ONE = PAN turns the left button / one finger into pan (Pan mode). */
 mouseButtons:{LEFT:number;MIDDLE?:number;RIGHT?:number}={LEFT:T.MOUSE.ROTATE};touches:{ONE:number;TWO?:number}={ONE:T.TOUCH.ROTATE};panSpeed=1;
 // OrbitControls fields some scenes still assign; the rig owns these behaviours.
 enableDamping=true;dampingFactor=.08;screenSpacePanning=true;enablePan=true;enableZoom=true;enableRotate=true;minPolarAngle=0;maxPolarAngle=Math.PI;
 private minD=0;
 /** Closest the camera may get to its target (never inside a chassis). Kept across setBounds/frame. */
 get minDistance(){return this.minD;}
 set minDistance(v:number){this.minD=v;(this.rig as unknown as {minDist:number}).minDist=Math.max(v,1e-3);}
 get maxDistance(){return (this.rig as unknown as {maxDist:number}).maxDist;}
 set maxDistance(v:number){if(Number.isFinite(v))(this.rig as unknown as {maxDist:number}).maxDist=v;}
 private cam:T.PerspectiveCamera;private last=performance.now();private lastPos=new T.Vector3();private lastTarget=new T.Vector3();private start:(()=>void)[]=[];private off:(()=>void)[]=[];
 constructor(camera:T.PerspectiveCamera,dom:HTMLElement,opts:CameraRigOptions={}){
  this.cam=camera;
  this.rig=new CameraRig(camera,dom,{...opts,canDrag:e=>this.enabled&&(opts.canDrag?.(e)??true)});
  const fire=()=>{if(this.enabled)for(const f of this.start)f();};
  // registered after the rig's own pointerdown: in Pan mode the left button / one finger pans instead of orbiting
  const panMode=(e:PointerEvent)=>{const d=(this.rig as unknown as {drag:{mode:string}|null}).drag;if(d&&e.button===0&&(e.pointerType==='touch'?this.touches.ONE===T.TOUCH.PAN:this.mouseButtons.LEFT===T.MOUSE.PAN))d.mode='pan';};
  dom.addEventListener('pointerdown',panMode);this.off.push(()=>dom.removeEventListener('pointerdown',panMode));
  dom.addEventListener('pointerdown',fire);dom.addEventListener('wheel',fire,{passive:true});this.off.push(()=>{dom.removeEventListener('pointerdown',fire);dom.removeEventListener('wheel',fire);});
  this.sync();
 }
 get target(){return this.rig.target;}
 get active(){return this.rig.active;}
 addEventListener(type:string,f:()=>void){if(type==='start')this.start.push(f);}
 removeEventListener(type:string,f:()=>void){if(type==='start')this.start=this.start.filter(x=>x!==f);}
 /** Fold direct camera/target writes back into the rig's orbit state. */
 sync(){const r=this.rig as unknown as RigInternals;r.sph.setFromVector3(this.cam.position.clone().sub(this.rig.target));r.glide=null;r.dirty=true;this.lastPos.copy(this.cam.position);this.lastTarget.copy(this.rig.target);}
 /** Advance the rig (call every frame); returns true when the camera moved. */
 update():boolean{
  const now=performance.now(),dt=Math.min(.1,(now-this.last)/1000);this.last=now;
  if(!this.cam.position.equals(this.lastPos)||!this.rig.target.equals(this.lastTarget))this.sync();
  if(this.autoRotate&&!this.rig.active){const r=this.rig as unknown as RigInternals;r.sph.theta+=2*Math.PI/60*this.autoRotateSpeed*dt;r.dirty=true;}
  const moved=this.rig.update(dt);this.lastPos.copy(this.cam.position);this.lastTarget.copy(this.rig.target);return moved;
 }
 private keepMin(){const r=this.rig as unknown as {minDist:number};if(this.minD&&r.minDist<this.minD)r.minDist=this.minD;}
 frame(box:T.Box3|T.Sphere,view?:ViewPreset){this.rig.frame(box,{view});this.keepMin();}
 /** Part focus may come closer than the scene minimum (a port), but never inside the part. */
 focusPart(box:T.Box3|T.Sphere,view?:ViewPreset){this.rig.focusPart(box,view);}
 setBounds(box:T.Box3|T.Sphere){this.rig.setBounds(box);this.keepMin();}
 /** Stop the rig's current pointer gesture (a press that turned into a part drag). */
 cancelGesture(dom:HTMLElement,pointerId:number){(this.rig as unknown as {drag:unknown}).drag=null;void dom;void pointerId;}
 dispose(){for(const f of this.off)f();this.rig.dispose();}
}
