import * as T from 'three';
import {panelSpec,type PanelSpec} from './panels.ts';
import type {Device} from './board.ts';
/* Far LOD: a device seen from far away is its body plus one textured plane showing its faceplate (ports, LEDs, PSUs and
   modules painted from panelSpec), instead of thousands of tiny meshes. One texture + material per model and face,
   so a rack of identical servers merges into a single draw. */
const TEX=new Map<string,T.MeshStandardMaterial>();
const JACK_FILL:Record<string,string>={rj45:'#101316',sfp:'#2a2f34',qsfp:'#22272c',lc:'#1b6fa6',mpo:'#2b2f33',usb:'#14181b',blank:'#14181b'};
function paint(s:PanelSpec):HTMLCanvasElement{
 const W=512,H=Math.max(16,Math.round(W*s.h/s.w)),c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d')!;
 const kx=W/s.w,ky=H/s.h,X=(x:number)=>(x+s.w/2)*kx,Y=(y:number)=>(y+s.h/2)*ky;
 g.fillStyle=s.body;g.fillRect(0,0,W,H);
 for(const e of s.extras){if(e.w<=0)continue;if(e.kind==='led'){g.fillStyle=e.fill||'#3fd27c';g.beginPath();g.arc(X(e.x+e.w/2),Y(e.y+e.h/2),Math.max(1,e.w*kx/2),0,7);g.fill();continue;}
  if(e.kind==='text')continue;g.fillStyle=e.kind==='psu'?(e.fill||'#8d969c'):e.kind==='vent'?'rgba(0,0,0,.28)':(e.fill||'#33373b');g.fillRect(X(e.x),Y(e.y),e.w*kx,e.h*ky);}
 for(const j of s.jacks){g.fillStyle=JACK_FILL[j.type]??'#15191c';g.fillRect(X(j.x),Y(j.y),Math.max(1,j.w*kx),Math.max(1,j.h*ky));}
 if(s.u>0){g.fillStyle=s.bezel||'#444';g.fillRect(0,0,Math.max(2,6*kx),H);g.fillRect(W-Math.max(2,6*kx),0,Math.max(2,6*kx),H);}
 return c;
}
/** Shared far-face material for this device's face, or undefined without a DOM (tests, workers). */
export function farFaceMaterial(d:Device,side:'front'|'rear'='front'):T.MeshStandardMaterial|undefined{
 if(typeof document==='undefined')return;
 const s=panelSpec(d,{side}),k=`${d.kind}|${d.modelKey??''}|${d.reference??''}|${side}|${s.w}x${s.h}`;let m=TEX.get(k);
 if(!m){const t=new T.CanvasTexture(paint(s));t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;m=new T.MeshStandardMaterial({map:t,roughness:.62,metalness:.15});TEX.set(k,m);}
 return m;
}
const PLANE=new T.PlaneGeometry(1,1),BOX=new T.BoxGeometry(1,1,1),BODY=new Map<string,T.MeshStandardMaterial>();
/** Add the far-LOD faceplate planes (front and rear) to a freshly built device mesh; hidden until the LOD shows them. */
export function addFarFaces(mesh:T.Object3D,d:Device){
 const front=farFaceMaterial(d,'front');if(!front)return;
 mesh.updateMatrixWorld(true);const box=new T.Box3().setFromObject(mesh).applyMatrix4(mesh.matrixWorld.clone().invert());if(box.isEmpty())return;
 const sz=box.getSize(new T.Vector3()),c=box.getCenter(new T.Vector3());
 // body box in the chassis colour (the far stand-in for the chassis and every part on it)
 {const sp=panelSpec(d);const bm=BODY.get(sp.body)??BODY.set(sp.body,new T.MeshStandardMaterial({color:sp.body,roughness:.55,metalness:.3})).get(sp.body)!;const bx=new T.Mesh(BOX,bm);bx.scale.set(sz.x*.995,sz.y*.995,sz.z*.995);bx.position.copy(c);bx.name='far body';bx.userData.lodTier=3;bx.userData.noBatch=true;bx.visible=false;bx.raycast=()=>{};mesh.add(bx);}
 for(const side of ['front','rear'] as const){const mat=side==='front'?front:farFaceMaterial(d,'rear');if(!mat)continue;
  const p=new T.Mesh(PLANE,mat);p.scale.set(sz.x,sz.y,1);p.position.set(c.x,c.y,side==='front'?box.max.z+.0015:box.min.z-.0015);if(side==='rear')p.rotation.y=Math.PI;
  p.name=`far face ${side}`;p.userData.lodTier=3;p.userData.noBatch=true;p.visible=false;p.raycast=()=>{};mesh.add(p);}
}
