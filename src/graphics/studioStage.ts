/* Seamless inspection studio. The platter and feathered occlusion follow the actual part bounds,
   never take pointer hits, and clear the sightline when the camera goes underneath the device. */
import * as T from 'three';
import {surfacePrint} from './precision.ts';

export function studioBackdrop(){
 if(typeof document==='undefined')return null;
 const c=document.createElement('canvas');c.width=768;c.height=512;const g=c.getContext('2d');if(!g)return null;
 const gr=g.createRadialGradient(376,225,16,376,225,442);gr.addColorStop(0,'#57717c');gr.addColorStop(.5,'#344b56');gr.addColorStop(1,'#0c1921');g.fillStyle=gr;g.fillRect(0,0,768,512);
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;return t;
}
export type StudioStage={group:T.Group;fit:(box:T.Box3)=>void;setEyeHeight:(y:number)=>void;dispose:()=>void};
export function studioStage(scene:T.Scene):StudioStage{
 const group=new T.Group();group.name='studio stage';group.userData.noExplode=true;
 const previous=scene.background,bg=studioBackdrop();if(bg)scene.background=bg;
 const disc=new T.Mesh(new T.CylinderGeometry(1,1.012,1,128,1),new T.MeshStandardMaterial({map:surfacePrint('platter'),color:0xa8b4bd,metalness:.16,roughness:.74,envMapIntensity:.16}));
 disc.name='turntable';disc.raycast=()=>{};group.add(disc);
 const rim=new T.Mesh(new T.TorusGeometry(1,.004,6,128),new T.MeshStandardMaterial({color:0x8298a1,metalness:.84,roughness:.34}));rim.rotation.x=Math.PI/2;rim.name='turntable rim';rim.raycast=()=>{};group.add(rim);
 const shadow=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({map:surfacePrint('contact'),transparent:true,depthWrite:false,toneMapped:false}));
 shadow.rotation.x=-Math.PI/2;shadow.name='turntable contact shadow';shadow.raycast=()=>{};shadow.renderOrder=-1;group.add(shadow);
 scene.add(group);let base=0;
 const fit=(box:T.Box3)=>{if(box.isEmpty())return;const sz=box.getSize(new T.Vector3()),c=box.getCenter(new T.Vector3());const r=Math.max(.6,Math.hypot(sz.x,sz.z)*.62),th=Math.max(.03,r*.035),y=box.min.y;base=y;
  disc.scale.set(r,th,r);disc.position.set(c.x,y-th/2-.004,c.z);rim.scale.setScalar(r*1.006);rim.position.set(c.x,y-th*.35,c.z);
  shadow.scale.set(sz.x*1.45,sz.z*1.45,1);shadow.position.set(c.x,y+.002,c.z);};
 return {group,fit,setEyeHeight:y=>{group.visible=y>=base;},dispose:()=>{group.traverse(o=>{if(o instanceof T.Mesh){o.geometry.dispose();o.material.dispose();}});if(bg&&scene.background===bg)scene.background=previous;bg?.dispose();group.removeFromParent();}};
}
