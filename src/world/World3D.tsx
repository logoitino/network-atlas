/* 3D city for the world view (lazy-loaded): low-poly building massing per site kind, glowing network
   boundaries, fibre/WAN arcs, devices and racks visible through translucent walls when a building is
   hovered or selected, orbit camera with smooth fly-to. Instanced meshes keep ~20 sites ≥30 fps in software GL.
   1 three.js unit = 1 metre (site units / 10). */
import {useEffect,useRef,useState} from 'react';
import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import type {Board,Device,Site} from '../board.ts';
import {roleStyle} from '../roles.ts';
import {SITE_STYLE,ZONE_STYLE,cityPlan,devicesIn,interSiteCables,zoneGroup} from './sites.ts';
import {EmptyWorld,placeDevices,type WorldViewProps} from './WorldView.tsx';
import {addSite,autoAssignSites,freeSpot} from './sites.ts';
import type {SiteKind} from '../board.ts';

const S=0.1; // site units → metres
const FLOOR_H=3.6;
type SiteMeta={site:Site;mats:T.Material[];center:T.Vector3;radius:number;top:number;interior:T.Group};
export type World3DStats={fps:number;drawCalls:number;triangles:number};
declare global{interface Window{__world3d?:World3DStats}}

const softwareGL=()=>{try{const c=document.createElement('canvas'),g=c.getContext('webgl2')??c.getContext('webgl');const i=g?.getExtension('WEBGL_debug_renderer_info');const r=i&&g?String(g.getParameter(i.UNMASKED_RENDERER_WEBGL)):'';return /swiftshader|llvmpipe|software/i.test(r);}catch{return false;}};
const reduced=()=>typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Terrain with a street + lot grid (60 m blocks, 15 m lots), tiled across the ground so the city can grow anywhere. */
function groundTexture():T.CanvasTexture{
 const c=document.createElement('canvas');c.width=c.height=256;const g=c.getContext('2d')!;
 g.fillStyle='#e9eadf';g.fillRect(0,0,256,256);g.strokeStyle='#dcdccf';g.lineWidth=2;
 for(let i=64;i<256;i+=64){g.beginPath();g.moveTo(i,0);g.lineTo(i,256);g.moveTo(0,i);g.lineTo(256,i);g.stroke();}
 g.fillStyle='#cfd0c8';g.fillRect(0,0,256,14);g.fillRect(0,0,14,256);g.fillStyle='#ffffff';for(let i=20;i<256;i+=28){g.fillRect(i,6,12,2);g.fillRect(6,i,2,12);}
 const t=new T.CanvasTexture(c);t.wrapS=t.wrapT=T.RepeatWrapping;t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;return t;
}
function windowTexture(kind:'band'|'curtain'|'house'):T.CanvasTexture{
 const c=document.createElement('canvas');c.width=64;c.height=64;const g=c.getContext('2d')!;
 if(kind==='curtain'){g.fillStyle='#9fb8d6';g.fillRect(0,0,64,64);g.fillStyle='#c9d9ec';for(let x=0;x<64;x+=16)g.fillRect(x+1,4,13,50);g.fillStyle='#6d86a6';g.fillRect(0,56,64,8);}
 else if(kind==='band'){g.fillStyle='#eef0f2';g.fillRect(0,0,64,64);g.fillStyle='#7d93ad';g.fillRect(0,20,64,22);g.fillStyle='#a9bdd3';for(let x=0;x<64;x+=16)g.fillRect(x+2,22,12,18);}
 else{g.fillStyle='#f4ede2';g.fillRect(0,0,64,64);g.fillStyle='#7f98b3';g.fillRect(12,18,16,18);g.fillRect(38,18,16,18);g.fillStyle='#fff';g.fillRect(19,18,2,18);g.fillRect(45,18,2,18);}
 const t=new T.CanvasTexture(c);t.wrapS=t.wrapT=T.RepeatWrapping;t.colorSpace=T.SRGBColorSpace;return t;
}

export default function World3D(p:WorldViewProps){
 const host=useRef<HTMLDivElement>(null),labelsRef=useRef<HTMLDivElement>(null);
 const [fallback,setFallback]=useState(false);
 const [sel,setSel]=useState<string>();
 const [dev,setDev]=useState<string|undefined>(p.selectedDevice);
 const api=useRef<{flyTo:(id:string)=>void;setSel:(id?:string)=>void}|undefined>(undefined);
 const boardRef=useRef(p.board);boardRef.current=p.board;
 useEffect(()=>{if(p.selectedDevice)setDev(p.selectedDevice);},[p.selectedDevice]);

 useEffect(()=>{
  const el=host.current;if(!el)return;
  let renderer:T.WebGLRenderer;const sw=softwareGL();
  try{renderer=new T.WebGLRenderer({antialias:!sw,powerPreference:'high-performance'});}catch{setFallback(true);return;}
  renderer.setPixelRatio(sw?1:Math.min(window.devicePixelRatio,2));renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.domElement.className='w3d-canvas';el.prepend(renderer.domElement);
  const scene=new T.Scene();scene.background=new T.Color('#eef2f1');scene.fog=new T.Fog('#eef2f1',900,2600);
  const cam=new T.PerspectiveCamera(42,1,1,6000);
  const controls=new OrbitControls(cam,renderer.domElement);controls.enableDamping=!reduced();controls.dampingFactor=0.09;controls.maxPolarAngle=Math.PI*0.47;controls.minDistance=12;controls.maxDistance=3200;controls.screenSpacePanning=false;
  scene.add(new T.HemisphereLight('#ffffff','#b9c4b0',1.6));const sun=new T.DirectionalLight('#fff6e6',1.6);sun.position.set(-300,600,400);scene.add(sun);
  let needs=true;
  const disposables:{dispose():void}[]=[];const track=<X extends {dispose():void}>(x:X)=>{disposables.push(x);return x;};
  const tex={band:track(windowTexture('band')),curtain:track(windowTexture('curtain')),house:track(windowTexture('house'))};
  const root=new T.Group();scene.add(root);
  const metas=new Map<string,SiteMeta>();const pickables:T.Object3D[]=[];let devMesh:T.InstancedMesh|undefined;let devIds:string[]=[];
  const labelEls=new Map<string,HTMLDivElement>();

  const box=(w:number,h:number,d:number,mat:T.Material,x:number,y:number,z:number)=>{const m=new T.Mesh(track(new T.BoxGeometry(w,h,d)),mat);m.position.set(x,y,z);return m;};
  function build(){
   // clear
   root.traverse(o=>{const m=o as T.Mesh;if(m.geometry)m.geometry.dispose();const mt=m.material as T.Material|T.Material[]|undefined;if(mt)(Array.isArray(mt)?mt:[mt]).forEach(x=>x.dispose());});
   root.clear();metas.clear();pickables.length=0;labelEls.forEach(e=>e.remove());labelEls.clear();
   const b=boardRef.current,sites=b.sites??[],plan=cityPlan(b);
   const B=plan.bounds;
   const gw=Math.max(B.w*S+2400,3000),gh=Math.max(B.h*S+2400,3000),gt=groundTexture();gt.repeat.set(gw/60,gh/60);track(gt);
   const ground=new T.Mesh(new T.PlaneGeometry(gw,gh),new T.MeshLambertMaterial({map:gt}));ground.rotation.x=-Math.PI/2;ground.position.set((B.x+B.w/2)*S,-0.05,(B.y+B.h/2)*S);root.add(ground);
   const roadMat=new T.MeshLambertMaterial({color:'#c9cbc6'}),lineMat=new T.MeshBasicMaterial({color:'#ffffff'});
   for(const r of plan.roads){const len=Math.hypot(r.x2-r.x1,r.y2-r.y1)*S,w=r.w*S;const m=new T.Mesh(new T.PlaneGeometry(len+w,w),roadMat);m.rotation.x=-Math.PI/2;m.rotation.z=-Math.atan2(r.y2-r.y1,r.x2-r.x1);m.position.set((r.x1+r.x2)/2*S,0.01,(r.y1+r.y2)/2*S);root.add(m);
    const l=new T.Mesh(new T.PlaneGeometry(len,0.3),lineMat);l.rotation.copy(m.rotation);l.position.set(m.position.x,0.03,m.position.z);root.add(l);}
   for(const bl of plan.blocks){const m=new T.Mesh(new T.PlaneGeometry(bl.w*S,bl.h*S),new T.MeshLambertMaterial({color:bl.kind==='park'?'#cfe0bf':bl.kind==='water'?'#a9cfe6':'#dedbd2'}));m.rotation.x=-Math.PI/2;m.position.set((bl.x+bl.w/2)*S,0.02,(bl.y+bl.h/2)*S);root.add(m);}
   // instanced trees + rooftop units + generators
   const trees:T.Matrix4[]=[],units:T.Matrix4[]=[],gens:T.Matrix4[]=[],cars:T.Matrix4[]=[];
   const devs:{d:Device;pos:T.Vector3}[]=[],racks:T.Matrix4[]=[];
   for(const s of sites){
    const st=SITE_STYLE[s.kind],color=new T.Color(s.color??st.color),floors=Math.max(1,s.floors??st.art.floors);
    const cx=(s.x+s.w/2)*S,cz=(s.y+s.h/2)*S;
    // pad + glowing boundary
    const pad=new T.Mesh(new T.PlaneGeometry(s.w*S,s.h*S),new T.MeshLambertMaterial({color:new T.Color(st.fill)}));pad.rotation.x=-Math.PI/2;pad.position.set(cx,0.04,cz);root.add(pad);
    const shape=new T.Shape();const m=1.2,x0=s.x*S-m,y0=s.y*S-m,x1=(s.x+s.w)*S+m,y1=(s.y+s.h)*S+m;shape.moveTo(x0-0.8,y0-0.8);shape.lineTo(x1+0.8,y0-0.8);shape.lineTo(x1+0.8,y1+0.8);shape.lineTo(x0-0.8,y1+0.8);
    const hole=new T.Path();hole.moveTo(x0,y0);hole.lineTo(x0,y1);hole.lineTo(x1,y1);hole.lineTo(x1,y0);shape.holes.push(hole);
    const ring=new T.Mesh(new T.ShapeGeometry(shape),new T.MeshBasicMaterial({color,transparent:true,opacity:.85}));ring.rotation.x=Math.PI/2;ring.position.y=0.08;root.add(ring);
    const glow=new T.Mesh(new T.PlaneGeometry((s.w+40)*S,(s.h+40)*S),new T.MeshBasicMaterial({color,transparent:true,opacity:.07,depthWrite:false}));glow.rotation.x=-Math.PI/2;glow.position.set(cx,0.06,cz);root.add(glow);
    // building footprints (groups of zones on floor 1, campus: per building)
    const groups=new Map<string,{x:number;y:number;r:number;b:number}>();
    for(const z of s.zones??[]){if(z.kind==='yard'||/vault/i.test(z.name)||(z.floor!==undefined&&z.floor!==1))continue;const g=s.kind==='enterprise'||s.kind==='campus'?zoneGroup(z):'main';const o=groups.get(g)??{x:Infinity,y:Infinity,r:-Infinity,b:-Infinity};groups.set(g,{x:Math.min(o.x,z.x),y:Math.min(o.y,z.y),r:Math.max(o.r,z.x+z.w),b:Math.max(o.b,z.y+z.h)});}
    if(!groups.size)groups.set('main',{x:s.w*0.1,y:s.h*0.1,r:s.w*0.9,b:s.h*0.9});
    const mats:T.Material[]=[];const interior=new T.Group();interior.visible=false;root.add(interior);
    const wallMat=(t?:T.Texture,c='#eef0f2')=>{const mt=new T.MeshLambertMaterial({color:c,map:t??null,transparent:true,opacity:1});mats.push(mt);return mt;};
    let top=0;
    for(const g of groups.values()){
     const w=(g.r-g.x)*S,d=(g.b-g.y)*S,bx=(s.x+(g.x+g.r)/2)*S,bz=(s.y+(g.y+g.b)/2)*S;
     if(s.kind==='home'){const h=3.2;const wm=wallMat(tex.house.clone(),'#ffffff');(wm as T.MeshLambertMaterial).map!.repeat.set(Math.max(1,w/6),1);(wm as T.MeshLambertMaterial).map!.needsUpdate=true;track((wm as T.MeshLambertMaterial).map!);
      const body=box(w,h,d,wm,bx,h/2,bz);body.userData.site=s.id;root.add(body);pickables.push(body);
      const roofMat=wallMat(undefined,'#b5543c');const roof=new T.Mesh(track(new T.ConeGeometry(Math.hypot(w,d)/2*1.02,h*0.9,4,1)),roofMat);roof.rotation.y=Math.PI/4;roof.scale.set(w/Math.hypot(w,d)*1.41,1,d/Math.hypot(w,d)*1.41);roof.position.set(bx,h+h*0.45,bz);roof.userData.site=s.id;root.add(roof);pickables.push(roof);
      top=Math.max(top,h*1.9);continue;}
     if(s.kind==='datacenter'){const h=9;const body=box(w,h,d,wallMat(undefined,'#e6e9ec'),bx,h/2,bz);body.userData.site=s.id;root.add(body);pickables.push(body);
      const nx=Math.max(2,Math.floor(w/14)),nz=Math.max(2,Math.floor(d/18));for(let i=0;i<nx;i++)for(let j=0;j<nz;j++)units.push(new T.Matrix4().compose(new T.Vector3(bx-w/2+w*(i+0.5)/nx,h+1,bz-d/2+d*(j+0.5)/nz),new T.Quaternion(),new T.Vector3(6,2,4)));
      top=Math.max(top,h+2);continue;}
     const h=floors*FLOOR_H;const t=(s.kind==='commercial'?tex.curtain:tex.band).clone();t.repeat.set(Math.max(1,w/8),floors);t.needsUpdate=true;track(t);
     const body=box(w,h,d,wallMat(t,'#ffffff'),bx,h/2,bz);body.userData.site=s.id;root.add(body);pickables.push(body);
     const cap=box(w+0.6,0.6,d+0.6,wallMat(undefined,s.kind==='commercial'?'#5b7fae':'#c6ccd1'),bx,h+0.3,bz);root.add(cap);
     if(s.kind==='commercial'){const core=box(w*0.3,2.4,d*0.3,wallMat(undefined,'#b9c8d9'),bx,h+1.6,bz);root.add(core);}
     else for(let i=0;i<Math.max(1,Math.floor(w/10));i++)units.push(new T.Matrix4().compose(new T.Vector3(bx-w/2+4+i*10,h+1,bz-d/4),new T.Quaternion(),new T.Vector3(3,1.4,2.2)));
     if(s.kind==='isp'){const mast=new T.Mesh(track(new T.CylinderGeometry(0.25,0.9,36,4)),wallMat(undefined,'#5b6670'));mast.position.set((s.x+s.w*0.8)*S,18,(s.y+s.h*0.82)*S);root.add(mast);}
     top=Math.max(top,h+2);
    }
    for(const z of s.zones??[]){if(z.kind!=='yard')continue;const zx=(s.x+z.x)*S,zz=(s.y+z.y)*S,zw=z.w*S,zd=z.h*S;
     if(/garden|quad/i.test(z.name)){const n=Math.max(2,Math.min(14,Math.round(zw*zd/60)));for(let i=0;i<n;i++){const a=(Math.sin(i*12.9+s.x)+1)/2,c=(Math.cos(i*7.7+s.y)+1)/2,sc=2+((i*37)%10)/5;trees.push(new T.Matrix4().compose(new T.Vector3(zx+1.5+a*(zw-3),sc*1.2,zz+1.5+c*(zd-3)),new T.Quaternion(),new T.Vector3(sc,sc*1.2,sc)));}}
     else if(/generator|fuel/i.test(z.name)){const n=Math.max(1,Math.floor(zw/7));for(let i=0;i<n;i++)gens.push(new T.Matrix4().compose(new T.Vector3(zx+3.5+i*7,1.4,zz+zd/2),new T.Quaternion(),new T.Vector3(5,2.8,Math.min(zd*0.6,3))));}
     else if(/parking/i.test(z.name)){const n=Math.max(1,Math.floor(zw/7));for(let i=0;i<n;i+=1+(i%3===0?1:0))cars.push(new T.Matrix4().compose(new T.Vector3(zx+3.5+i*7,0.75,zz+Math.min(zd*0.3,3)),new T.Quaternion(),new T.Vector3(1.9,1.5,4.3)));}
    }
    // interior: zone floor plates (floor 1) + devices + racks
    const nf=Math.max(1,s.floors??1);
    for(let f=1;f<=nf;f++){const yb=(f-1)*FLOOR_H;
     for(const z of (s.zones??[]).filter(z=>(z.floor??1)===f)){if(z.kind==='yard')continue;const zs=ZONE_STYLE[z.kind];
      const pl=new T.Mesh(new T.PlaneGeometry(z.w*S-0.2,z.h*S-0.2),new T.MeshBasicMaterial({color:zs.fill,transparent:f>1,opacity:f>1?0.55:1,side:T.DoubleSide}));pl.rotation.x=-Math.PI/2;pl.position.set((s.x+z.x+z.w/2)*S,yb+0.12,(s.y+z.y+z.h/2)*S);interior.add(pl);
      const edge=new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(z.w*S,1.2,z.h*S)),new T.LineBasicMaterial({color:zs.stroke}));edge.position.set(pl.position.x,yb+0.7,pl.position.z);interior.add(edge);}
     const placed=placeDevices(b,s,f);
     for(const d of devicesIn(b,s.id)){const q=placed.dev.get(d.id);if(!q||placed.hidden.has(d.id))continue;const fl=s.zones?.find(z=>z.id===d.zone)?.floor??1;if(fl!==f&&!(f===1&&!d.zone))continue;devs.push({d,pos:new T.Vector3(q.x*S,yb+0.9,q.y*S)});}
     if(f===1)for(const [,r] of placed.rack)racks.push(new T.Matrix4().compose(new T.Vector3((r.x+r.w/2)*S,1.05,(r.y+r.h/2)*S),new T.Quaternion(),new T.Vector3(Math.max(0.6,r.w*S),2.1,Math.max(1,r.h*S))));
    }
    metas.set(s.id,{site:s,mats,center:new T.Vector3(cx,0,cz),radius:Math.hypot(s.w,s.h)*S/2,top,interior});
    const lab=document.createElement('div');lab.className='w3d-label';lab.innerHTML=`<i style="background:${s.color??st.color}"></i><b></b><small></small><em></em>`;
    lab.querySelector('b')!.textContent=s.name;lab.querySelector('small')!.textContent=String(devicesIn(b,s.id).length);
    const hl=p.health?.(s.id);(lab.querySelector('em') as HTMLElement).style.background=hl==='bad'?'#dc2626':hl==='warn'?'#d97706':hl==='ok'?'#17a35f':'#b6c2c8';
    lab.title=[`${s.name} · ${st.label}`,...(p.healthDetail?.(s.id)??[]).slice(0,3).map(x=>'• '+x)].join('\n');lab.onclick=()=>{api.current?.setSel(s.id);api.current?.flyTo(s.id);};labelsRef.current?.appendChild(lab);labelEls.set(s.id,lab);
   }
   const inst=(geo:T.BufferGeometry,mat:T.Material,list:T.Matrix4[])=>{if(!list.length)return;const im=new T.InstancedMesh(geo,mat,list.length);list.forEach((m,i)=>im.setMatrixAt(i,m));im.instanceMatrix.needsUpdate=true;root.add(im);return im;};
   inst(new T.ConeGeometry(1,2.2,6),new T.MeshLambertMaterial({color:'#6f9e5a'}),trees);
   inst(new T.BoxGeometry(1,1,1),new T.MeshLambertMaterial({color:'#b7c0c7'}),units);
   inst(new T.BoxGeometry(1,1,1),new T.MeshLambertMaterial({color:'#a8b0b6'}),gens);
   const carMesh=inst(new T.BoxGeometry(1,1,1),new T.MeshLambertMaterial({color:'#ffffff'}),cars);if(carMesh){const pal=['#6b8bbd','#d1d5db','#b45a5a','#3f4c58'].map(c=>new T.Color(c));cars.forEach((_,i)=>carMesh.setColorAt(i,pal[i%4]));}
   inst(new T.BoxGeometry(1,1,1),new T.MeshLambertMaterial({color:'#1f2d36'}),racks);
   devIds=devs.map(x=>x.d.id);
   if(devs.length){devMesh=new T.InstancedMesh(new T.BoxGeometry(1.2,1.2,1.2),new T.MeshLambertMaterial({color:'#ffffff'}),devs.length);
    devs.forEach((x,i)=>{devMesh!.setMatrixAt(i,new T.Matrix4().makeTranslation(x.pos.x,x.pos.y,x.pos.z));devMesh!.setColorAt(i,new T.Color(roleStyle(x.d,b).color));});
    devMesh.instanceMatrix.needsUpdate=true;devMesh.userData.devices=true;root.add(devMesh);pickables.push(devMesh);}else devMesh=undefined;
   // WAN arcs between sites
   const pairs=new Map<string,{a:string;b:string;fibre:boolean}>();for(const x of interSiteCables(b)){const k=[x.from,x.to].sort().join('|');const e=pairs.get(k)??{a:x.from,b:x.to,fibre:false};e.fibre||=x.cable.media==='fiber';pairs.set(k,e);}
   for(const e of pairs.values()){const A=metas.get(e.a),Bm=metas.get(e.b);if(!A||!Bm)continue;const a=A.center.clone().setY(A.top*0.6+1),c=Bm.center.clone().setY(Bm.top*0.6+1),dist=a.distanceTo(c);
    const mid=a.clone().add(c).multiplyScalar(0.5).setY(Math.max(a.y,c.y)+dist*0.22);
    const tube=new T.Mesh(new T.TubeGeometry(new T.QuadraticBezierCurve3(a,mid,c),40,Math.max(0.35,dist*0.0025),6),new T.MeshBasicMaterial({color:e.fibre?'#eab308':'#0369a1'}));root.add(tube);}
   applySel(selRef.current);
  }
  const selRef={current:undefined as string|undefined},hoverRef={current:undefined as string|undefined};
  function applySel(id?:string){selRef.current=id;for(const [sid,m] of metas){const open=sid===id||sid===hoverRef.current;for(const mt of m.mats){mt.opacity=open?0.16:1;mt.depthWrite=!open;}m.interior.visible=open;}needs=true;}
  // camera fly-to
  let fly:{t0:number;from:{p:T.Vector3;t:T.Vector3};to:{p:T.Vector3;t:T.Vector3}}|undefined;
  const flyTo=(target:T.Vector3,dist:number)=>{const dir=cam.position.clone().sub(controls.target).normalize();if(dir.y<0.35)dir.setY(0.6).normalize();const to={t:target.clone(),p:target.clone().add(dir.multiplyScalar(dist))};
   if(reduced()){controls.target.copy(to.t);cam.position.copy(to.p);needs=true;return;}fly={t0:performance.now(),from:{p:cam.position.clone(),t:controls.target.clone()},to};};
  const fitAll=()=>{const b=boardRef.current,ss=b.sites??[];if(!ss.length){controls.target.set(0,0,0);cam.position.set(-60,140,220);return;}
   const x0=Math.min(...ss.map(s=>s.x))*S,x1=Math.max(...ss.map(s=>s.x+s.w))*S,z0=Math.min(...ss.map(s=>s.y))*S,z1=Math.max(...ss.map(s=>s.y+s.h))*S;
   const c=new T.Vector3((x0+x1)/2,0,(z0+z1)/2),tall=Math.max(...ss.map(s=>Math.max(1,s.floors??SITE_STYLE[s.kind].art.floors)))*FLOOR_H,r=Math.max(Math.hypot(x1-x0,z1-z0)/2,tall*2.2,70);controls.target.copy(c);cam.position.set(c.x-r*0.15,r*1.05,c.z+r*1.25);};
  api.current={flyTo:(id:string)=>{const m=metas.get(id);if(m)flyTo(m.center.clone().setY(m.top*0.3),Math.max(40,m.radius*2.6));},setSel:(id?:string)=>{setSel(id);applySel(id);}};
  build();fitAll();
  // picking
  const ray=new T.Raycaster(),ndc=new T.Vector2();let down={x:0,y:0};
  const pick=(e:PointerEvent)=>{const r=renderer.domElement.getBoundingClientRect();ndc.set(((e.clientX-r.left)/r.width)*2-1,-((e.clientY-r.top)/r.height)*2+1);ray.setFromCamera(ndc,cam);return ray.intersectObjects(pickables,false);};
  const onDown=(e:PointerEvent)=>{down={x:e.clientX,y:e.clientY};};
  const onUp=(e:PointerEvent)=>{if(Math.hypot(e.clientX-down.x,e.clientY-down.y)>5)return;const hits=pick(e);
   const dh=hits.find(h=>h.object===devMesh&&h.instanceId!==undefined&&metas.get(boardRef.current.devices.find(d=>d.id===devIds[h.instanceId!])?.site??'')?.interior.visible);
   if(dh){setDev(devIds[dh.instanceId!]);return;}
   const sh=hits.find(h=>h.object.userData.site);if(sh){const id=sh.object.userData.site as string;api.current!.setSel(id);api.current!.flyTo(id);}else{api.current!.setSel(undefined);}};
  let lastHover=0;const onMove=(e:PointerEvent)=>{if(e.buttons)return;const now=performance.now();if(now-lastHover<60)return;lastHover=now;const h=pick(e).find(x=>x.object.userData.site);const id=h?.object.userData.site as string|undefined;if(id!==hoverRef.current){hoverRef.current=id;applySel(selRef.current);renderer.domElement.style.cursor=id?'pointer':'';}};
  const onDbl=()=>{if(selRef.current)p.onOpenSite(selRef.current);};
  renderer.domElement.addEventListener('pointerdown',onDown);renderer.domElement.addEventListener('pointerup',onUp);renderer.domElement.addEventListener('pointermove',onMove);renderer.domElement.addEventListener('dblclick',onDbl);
  controls.addEventListener('change',()=>{needs=true;});
  const resize=()=>{const r=el.getBoundingClientRect();renderer.setSize(Math.max(1,r.width),Math.max(1,r.height),false);renderer.domElement.style.width='100%';renderer.domElement.style.height='100%';cam.aspect=Math.max(1,r.width)/Math.max(1,r.height);cam.updateProjectionMatrix();needs=true;};
  const ro=new ResizeObserver(resize);ro.observe(el);resize();
  // continuous rendering only while something moves (or ?fps / window.__world3dContinuous for benchmarks)
  let raf=0,frames=0,fpsT=performance.now();const v=new T.Vector3();
  const loop=(now:number)=>{raf=requestAnimationFrame(loop);
   if(fly){const u=Math.min(1,(now-fly.t0)/750),e=u<.5?4*u*u*u:1-Math.pow(-2*u+2,3)/2;cam.position.lerpVectors(fly.from.p,fly.to.p,e);controls.target.lerpVectors(fly.from.t,fly.to.t,e);if(u>=1)fly=undefined;needs=true;}
   controls.update();
   const cont=(window as unknown as {__world3dContinuous?:boolean}).__world3dContinuous;
   if(!needs&&!cont)return;needs=false;renderer.render(scene,cam);frames++;
   const r=renderer.domElement.getBoundingClientRect();
   {const placed:{x:number;y:number;w:number;h:number}[]=[];
    const order=[...labelEls.keys()].sort((x,y)=>{const pr=(id:string)=>id===selRef.current?1e9:id===hoverRef.current?1e8:metas.get(id)!.site.w*metas.get(id)!.site.h;return pr(y)-pr(x);});
    for(const id of order){const lab=labelEls.get(id)!,m=metas.get(id)!;v.copy(m.center).setY(m.top+3).project(cam);
     const vis=v.z<1&&v.x>-1.05&&v.x<1.05&&v.y>-1.05&&v.y<1.05;if(!vis){lab.style.display='none';continue;}
     const sx=(v.x+1)/2*r.width,sy=(1-v.y)/2*r.height,w=(lab.dataset.w?Number(lab.dataset.w):(lab.dataset.w=String(lab.offsetWidth||120),lab.offsetWidth||120)),h=24;
     const box={x:sx-w/2,y:sy-h,w,h},clash=placed.some(o=>box.x<o.x+o.w+4&&o.x<box.x+box.w+4&&box.y<o.y+o.h+2&&o.y<box.y+box.h+2);
     const pin=id===selRef.current||id===hoverRef.current;
     if(clash&&!pin){lab.style.display='none';continue;}
     placed.push(box);lab.style.display='';lab.style.transform=`translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) translate(-50%,-100%)`;lab.classList.toggle('sel',id===selRef.current);}}
   if(now-fpsT>1000){window.__world3d={fps:Math.round(frames*1000/(now-fpsT)),drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles};frames=0;fpsT=now;}};
  raf=requestAnimationFrame(loop);
  rebuild.current=()=>{build();needs=true;};fit.current=()=>{fitAll();needs=true;};
  return ()=>{cancelAnimationFrame(raf);ro.disconnect();controls.dispose();
   renderer.domElement.removeEventListener('pointerdown',onDown);renderer.domElement.removeEventListener('pointerup',onUp);renderer.domElement.removeEventListener('pointermove',onMove);renderer.domElement.removeEventListener('dblclick',onDbl);
   root.traverse(o=>{const m=o as T.Mesh;if(m.geometry)m.geometry.dispose();const mt=m.material as T.Material|T.Material[]|undefined;if(mt)(Array.isArray(mt)?mt:[mt]).forEach(x=>x.dispose());});
   disposables.forEach(x=>x.dispose());labelEls.forEach(e=>e.remove());renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove();rebuild.current=undefined;fit.current=undefined;};
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 const rebuild=useRef<(()=>void)|undefined>(undefined),fit=useRef<(()=>void)|undefined>(undefined);
 useEffect(()=>{rebuild.current?.();},[p.board]);

 const site=p.board.sites?.find(s=>s.id===sel),d=dev?p.board.devices.find(x=>x.id===dev):undefined;
 if(fallback)return <div className="w3d w3d-fallback"><p>3D needs WebGL, which is unavailable here. The 2D world map has the same information.</p></div>;
 const empty=!(p.board.sites??[]).length;
 const addFirst=(k:SiteKind)=>{const r=addSite(p.board,k,{});const tpl=r.site,spot=freeSpot(p.board,tpl.w,tpl.h);const b=addSite(p.board,k,{x:spot.x,y:spot.y}).board;p.onChange(b,`Added ${tpl.name}`);setTimeout(()=>fit.current?.(),60);};
 return <div className="w3d" ref={host}>
  {empty&&<EmptyWorld deviceCount={p.board.devices.length} onAdd={addFirst} onAuto={()=>{const b=autoAssignSites(p.board);p.onChange(b,`Auto-assigned devices into ${b.sites?.length??0} sites`);setTimeout(()=>fit.current?.(),60);}}/>}
  <div className="w3d-labels" ref={labelsRef}/>
  <div className="w3d-tools"><button onClick={()=>{api.current?.setSel(undefined);fit.current?.();}}>Fit all</button>{site&&<><button onClick={()=>api.current?.flyTo(site.id)} title={`Fly to ${site.name}`}>Fly to {site.name.length>18?site.name.slice(0,17)+'…':site.name}</button><button className="wv-primary" onClick={()=>p.onOpenSite(site.id)}>Open in network map</button></>}</div>
  {d&&<aside className="wv-callout w3d-callout"><div className="wv-devcard"><header><span className="wv-role" style={{background:roleStyle(d,p.board).color}}/><div><b>{d.name}</b><small>{roleStyle(d,p.board).label} · {p.board.sites?.find(s=>s.id===d.site)?.name??'Unassigned'}</small></div></header></div><footer><button onClick={()=>setDev(undefined)}>Close</button><button className="wv-primary" onClick={()=>p.onOpenDevice(d.id)}>Open in network map</button></footer></aside>}
  <div className="w3d-hint">Drag to orbit · right-drag to pan · scroll to zoom · click a building to see the network inside</div>
 </div>;
}
