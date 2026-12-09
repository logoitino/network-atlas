/* v45: procedural studio environment — a softbox photo studio built from a handful of meshes and pre-filtered once with
   PMREM (no external HDR / image assets). Metals (anodized aluminium, stainless cages, gold contacts, heatsinks) pick up
   long soft highlights from two strip boxes and a large overhead box; the warm floor bounce and cool cyclorama keep dark
   powder-coated racks readable without washing them out. One texture per renderer, shared by every scene on it. */
import * as T from 'three';

const CACHE=new WeakMap<T.WebGLRenderer,T.Texture>();

/** The studio scene itself (exported for tests): dark-grey room, overhead softbox, two vertical strip boxes, rim kicker, floor bounce. */
export function studioScene():T.Scene{
 const s=new T.Scene();const geo=new T.BoxGeometry(1,1,1);
 const room=new T.Mesh(geo,new T.MeshBasicMaterial({color:0x8f979d,side:T.BackSide}));room.scale.set(24,12,24);room.position.y=5;s.add(room);
 // floor: slightly warm, darker than the walls (ground bounce)
 const floor=new T.Mesh(new T.PlaneGeometry(24,24),new T.MeshBasicMaterial({color:0x6d6762}));floor.rotation.x=-Math.PI/2;floor.position.y=-.99;s.add(floor);
 const box=(w:number,h:number,x:number,y:number,z:number,ry:number,rx:number,intensity:number,color=0xffffff)=>{const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({color:new T.Color(color).multiplyScalar(intensity),side:T.DoubleSide}));m.position.set(x,y,z);m.rotation.set(rx,ry,0);s.add(m);return m;};
 box(10,7,0,10.8,0,0,Math.PI/2,6.5);                       // large overhead softbox (soft top light, long reflections on lids)
 box(2.2,8,-8,4,4,Math.PI/3,0,8,0xfff3e2);              // warm strip box front-left (key reflection on faceplates)
 box(2.2,8,8,4,3,-Math.PI/3,0,6.5,0xe6efff);              // cool strip box front-right (fill reflection)
 box(10,1.4,0,6,-11.5,0,0,4.2);                           // rim kicker behind (edge highlight on silhouettes)
 box(10,5,0,2.5,11.5,Math.PI,0,3.2,0xf4f1ec);
 box(10,5,0,2.5,-11.5,0,0,2.2,0xeef2f6);                 // v45 QA: soft back card — rear faces get fill too (no crushed blacks)              // soft front card (keeps fronts from going black)
 return s;
}

/** Pre-filtered studio environment for this renderer (built once; cheap to reuse across scene rebuilds). */
export function studioEnvironment(renderer:T.WebGLRenderer):T.Texture{
 let t=CACHE.get(renderer);if(t)return t;
 const pm=new T.PMREMGenerator(renderer);const sc=studioScene();t=pm.fromScene(sc,.035,.1,100).texture;pm.dispose();
 sc.traverse(o=>{if(o instanceof T.Mesh){o.geometry.dispose();(o.material as T.Material).dispose();}});
 t.userData.studio=true;CACHE.set(renderer,t);return t;
}
