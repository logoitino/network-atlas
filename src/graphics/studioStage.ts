/* v45: 360° studio look — a seamless soft-gradient backdrop (screen-space, no horizon line), a satin turntable disc that
   catches the studio softboxes, a soft contact shadow under the device and a feathered floor that fades into the backdrop.
   fit(box) re-seats the turntable under whatever chassis is loaded. */
import * as T from 'three';

function gradientTexture(top:string,mid:string,bottom:string):T.Texture|null{
 if(typeof document==='undefined')return null;const c=document.createElement('canvas');c.width=16;c.height=512;const g=c.getContext('2d');if(!g)return null;
 const gr=g.createLinearGradient(0,0,0,512);gr.addColorStop(0,top);gr.addColorStop(.58,mid);gr.addColorStop(1,bottom);g.fillStyle=gr;g.fillRect(0,0,16,512);
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;return t;
}
function radialTexture(stops:[number,string][]):T.Texture|null{
 if(typeof document==='undefined')return null;const c=document.createElement('canvas');c.width=c.height=256;const g=c.getContext('2d');if(!g)return null;
 const gr=g.createRadialGradient(128,128,0,128,128,128);for(const [o,col] of stops)gr.addColorStop(o,col);g.fillStyle=gr;g.fillRect(0,0,256,256);
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;return t;
}

export type StudioStage={group:T.Group;fit:(box:T.Box3)=>void;dispose:()=>void};
export function studioStage(scene:T.Scene):StudioStage{
 const group=new T.Group();group.name='studio stage';group.userData.noExplode=true;
 const bg=gradientTexture('#3b4a54','#26333b','#151c21');if(bg)scene.background=bg;
 const floorTex=radialTexture([[0,'rgba(48,60,68,1)'],[.55,'rgba(36,47,54,.85)'],[1,'rgba(21,28,33,0)']]);
 const floor=new T.Mesh(new T.CircleGeometry(1,64),new T.MeshBasicMaterial({map:floorTex??undefined,color:floorTex?0xffffff:0x26333b,transparent:true,depthWrite:false}));
 floor.rotation.x=-Math.PI/2;floor.name='studio floor';floor.raycast=()=>{};floor.renderOrder=-3;group.add(floor);
 const disc=new T.Mesh(new T.CylinderGeometry(1,1.012,1,96,1),new T.MeshPhysicalMaterial({color:0x1a2125,metalness:.08,roughness:.55,clearcoat:.3,clearcoatRoughness:.35,envMapIntensity:.35}));
 disc.name='turntable';disc.raycast=()=>{};group.add(disc);
 const rim=new T.Mesh(new T.TorusGeometry(1,.006,8,128),new T.MeshStandardMaterial({color:0x7d8a91,metalness:.85,roughness:.35}));rim.rotation.x=Math.PI/2;rim.name='turntable rim';rim.raycast=()=>{};group.add(rim);
 const shTex=radialTexture([[0,'rgba(0,0,0,.55)'],[.4,'rgba(0,0,0,.32)'],[.75,'rgba(0,0,0,.08)'],[1,'rgba(0,0,0,0)']]);
 const shadow=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({map:shTex??undefined,color:shTex?0xffffff:0x000000,transparent:true,opacity:shTex?1:.25,depthWrite:false}));
 shadow.rotation.x=-Math.PI/2;shadow.name='turntable contact shadow';shadow.raycast=()=>{};shadow.renderOrder=-1;group.add(shadow);
 scene.add(group);
 const fit=(box:T.Box3)=>{if(box.isEmpty())return;const sz=box.getSize(new T.Vector3()),c=box.getCenter(new T.Vector3());const r=Math.max(.6,Math.hypot(sz.x,sz.z)*.62),th=Math.max(.03,r*.035),y=box.min.y;
  disc.scale.set(r,th,r);disc.position.set(c.x,y-th/2-.004,c.z);rim.scale.set(r*1.006,r*1.006,1);rim.position.set(c.x,y-th*.15,c.z);
  shadow.scale.set(sz.x*1.25+.2,sz.z*1.25+.2,1);shadow.position.set(c.x,y+.002,c.z);floor.scale.setScalar(r*4.2);floor.position.set(c.x,y-th-.006,c.z);};
 return {group,fit,dispose:()=>{group.traverse(o=>{if(o instanceof T.Mesh){o.geometry.dispose();const m=o.material as T.MeshBasicMaterial;m.map?.dispose();m.dispose();}});if(scene.background===bg){bg?.dispose();}group.removeFromParent();}};
}
