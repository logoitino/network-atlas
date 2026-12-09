/* 3D city for the world view with continuous semantic zoom (src/world/zoom.ts):
   CITY  low-poly massing per site kind, glowing network boundaries, fibre/WAN arcs
   SITE  as the camera approaches a building its roof lifts away and the shell goes x-ray; rooms, racks and devices fade in
   BUILDING  cutaway: waist-height walls, every device in its room (APs on the ceiling, PCs/phones on desks, the TV on its
         stand, rack gear at its rack unit, cable trays over MDF/IDF/rows); hover a device for a summary.
   "Open in Network Builder" (button, double-click, Enter) glides into the building and cross-fades into the Builder
   focused on that site's devices; the Builder's "Back to city" breadcrumb reverses the glide.
   Camera: the shared CameraRig (orbit about the press point, dolly to the cursor, eased glides, reduced motion snaps).
   LOD: interiors are built lazily and drawn only for the 4 most-revealed sites, each as a handful of instanced meshes.
   1 three.js unit = 1 metre (site units / 10). */
import {useEffect,useRef,useState} from 'react';
import * as T from 'three';
import type {Device,Site} from '../board.ts';
import {roleStyle,ROLE_STYLE} from '../roles.ts';
import {hostAddressOf} from '../net/engine.ts';
import {deviceModelLabel} from '../references.ts';
/** a network device's management address: its first configured interface / SVI address */
const mgmtAddress=(d:{net?:{ifaces?:Record<string,unknown>;svis?:Record<string,unknown>}}):string|undefined=>[...Object.values(d.net?.svis??{}),...Object.values(d.net?.ifaces??{})].map(x=>(x as {ip?:string}).ip).find(v=>typeof v==='string'&&/^\d+\.\d+\.\d+\.\d+$/.test(v));
import {CameraRig,framingDistance,type CameraPose} from '../motion/camera.ts';
import {reducedMotion} from '../motion/index.ts';
import {LIGHTING,LIGHT_MODES,crossings,facadeTextures,hash01,pulsePhases,saveLight,savedLight,streetlights,surfaceTexture,type Facade,type LightMode} from './cityArt.ts';
import {withViewTransition} from '../motion/viewTransition.ts';
import {SITE_STYLE,ZONE_STYLE,cityPlan,devicesIn,interSiteCables,zoneGroup} from './sites.ts';
import {EmptyWorld,type WorldViewProps} from './WorldView.tsx';
import {outlineHull,edgePoint,groupSummary,moveDeviceToSite,outsideDevices,plural,siteSummary3d,wanLinks,type SiteGroupSummary} from './grouping.ts';
import {addSite,autoAssignSites,freeSpot} from './sites.ts';
import type {SiteKind} from '../board.ts';
import {WORLD_MOTION,fadeStart,zoneAt,crumbTrail,damp,defaultFloor,pinDevices,focusSite,furnishSite,interiorBudget,layerMix,levelFor,revealFor,worldReturn,type DevPlace,type ZoomLevel} from './zoom.ts';

const S=0.1; // site units → metres
const FLOOR_H=3.6;
type Pin={el:HTMLDivElement;p:T.Vector3;place:DevPlace};
type Interior={group:T.Group;floors:Map<number,T.Group>;floor:number;nf:number;mats:{m:T.Material;base:number}[];dev:{mesh:T.InstancedMesh;places:DevPlace[]}[];rooms:{el:HTMLDivElement;p:T.Vector3;floor:number}[];pins:Pin[];count:number};
type SiteMeta={ring:T.MeshBasicMaterial;glowMat:T.MeshBasicMaterial;hl:number;count:number;site:Site;shell:T.Material[];roof:{objs:T.Object3D[];mats:T.Material[];y0:number[]};center:T.Vector3;radius:number;top:number;box:T.Box3;interior?:Interior;reveal:number;goal:number};
export type World3DStats={fps:number;drawCalls:number;triangles:number};
export type WorldArtStats={light:LightMode;shadows:boolean;pulses:boolean;streetlights:number;renders:number;windows:number};
export type WorldZoomStats={zone?:string;level:ZoomLevel;site?:string;reveal:number;interiors:string[];devicesShown:number;hover?:string;entering?:string};
declare global{interface Window{__world3d?:World3DStats;__worldZoom?:WorldZoomStats;__worldArt?:WorldArtStats;/** tests: idle time before data pulses pause (ms) */__worldPulseIdleMs?:number}}

const softwareGL=()=>{try{const c=document.createElement('canvas'),g=c.getContext('webgl2')??c.getContext('webgl');const i=g?.getExtension('WEBGL_debug_renderer_info');const r=i&&g?String(g.getParameter(i.UNMASKED_RENDERER_WEBGL)):'';return /swiftshader|llvmpipe|software/i.test(r);}catch{return false;}};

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
const LEVEL_LABEL:Record<ZoomLevel,string>={city:'City',site:'Cutaway',building:'Inside'};

export default function World3D(p:WorldViewProps){
 const cardRef=useRef<HTMLDivElement>(null),ghostRef=useRef<HTMLDivElement>(null);
 const [zone,setZone]=useState<string>();
 const host=useRef<HTMLDivElement>(null),labelsRef=useRef<HTMLDivElement>(null),tipRef=useRef<HTMLDivElement>(null),fadeRef=useRef<HTMLDivElement>(null);
 const [fallback,setFallback]=useState(false);
 const [sel,setSel]=useState<string>();
 const [dev,setDev]=useState<string|undefined>(p.selectedDevice);
 const [zs,setZs]=useState<{level:ZoomLevel;site?:string}>({level:'city'});
 const [floorUi,setFloorUi]=useState<{site:string;nf:number;floor:number}>();
 const [lightUi,setLightUi]=useState<LightMode>(()=>savedLight()),[pulseUi,setPulseUi]=useState(()=>!reducedMotion());
 const api=useRef<{setLight:(m:LightMode)=>void;setPulses:(on:boolean)=>void;flyTo:(id:string,close?:boolean)=>void;setFloor:(id:string,f:number)=>void;setSel:(id?:string)=>void;open:(id:string,device?:string)=>void;zoomOut:()=>void;fitAll:()=>void}|undefined>(undefined);
 const boardRef=useRef(p.board);boardRef.current=p.board;
 const propsRef=useRef(p);propsRef.current=p;
 useEffect(()=>{if(p.selectedDevice)setDev(p.selectedDevice);},[p.selectedDevice]);

 useEffect(()=>{
  const el=host.current;if(!el)return;
  let renderer:T.WebGLRenderer;const sw=softwareGL();
  try{renderer=new T.WebGLRenderer({antialias:!sw,powerPreference:'high-performance'});}catch{setFallback(true);return;}
  renderer.setPixelRatio(sw?1:Math.min(window.devicePixelRatio,2));renderer.outputColorSpace=T.SRGBColorSpace;
  // crisp soft shadows, re-rendered only when the view settles or the scene/lighting changes (not every frame)
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false;
  renderer.domElement.className='w3d-canvas';renderer.domElement.setAttribute('aria-label','3D city: scroll toward a building to look inside; Enter opens the focused site in the Network Builder');el.prepend(renderer.domElement);
  const scene=new T.Scene();scene.background=new T.Color('#eef2f1');scene.fog=new T.Fog('#eef2f1',900,2600);
  const cam=new T.PerspectiveCamera(42,1,1,6000);cam.position.set(-60,140,220);
  const hemi=new T.HemisphereLight('#ffffff','#b9c4b0',1.6);scene.add(hemi);const sun=new T.DirectionalLight('#fff6e6',1.6);sun.position.set(-300,600,400);sun.castShadow=true;sun.shadow.mapSize.set(sw?1024:2048,sw?1024:2048);sun.shadow.bias=-.0006;sun.shadow.normalBias=.4;sun.shadow.radius=3;scene.add(sun);scene.add(sun.target);
  const fenceMat=new T.MeshBasicMaterial({color:'#7b8790',transparent:true,opacity:.22,side:T.DoubleSide,depthWrite:false});let streetCount=0;
  const pulses:{curve:T.QuadraticBezierCurve3;n:number;seed:number}[]=[];let pulseMesh:T.InstancedMesh|undefined;
  const pv=new T.Vector3(),pmx=new T.Matrix4(),pq=new T.Quaternion();
  const placePulses=(t:number)=>{if(!pulseMesh)return;let i=0;for(const x of pulses){const sz=Math.max(1.1,x.curve.v0.distanceTo(x.curve.v2)*.011);for(const ph of pulsePhases(x.n,t,.18,x.seed)){x.curve.getPoint(ph,pv);const fade=Math.sin(Math.PI*ph);pulseMesh.setMatrixAt(i++,pmx.compose(pv,pq,new T.Vector3(1,1,1).multiplyScalar(sz*(.55+.45*fade))));}}pulseMesh.instanceMatrix.needsUpdate=true;};
  let pulsesOn=!reducedMotion(),lastInput=performance.now(),lastPulse=0;const poke=()=>{lastInput=performance.now();};
  const room=new T.PointLight('#ffd9a8',0,60,1.6);scene.add(room); // soft warm interior light over the building you zoom into
  let light:LightMode=savedLight(),renders=0;const winMats:T.MeshLambertMaterial[]=[],glowMats:{m:T.MeshBasicMaterial;base:number;k:'arc'|'pool'|'head'}[]=[];
  const fitShadow=()=>{const t=rig.target,r=Math.min(900,Math.max(40,rig.getPose().radius*1.15)),L=LIGHTING[light],dir=new T.Vector3(...L.sunDir).normalize();
   sun.target.position.copy(t);sun.position.copy(t).addScaledVector(dir,r*2.2);const c=sun.shadow.camera;c.left=-r;c.right=r;c.top=r;c.bottom=-r;c.near=1;c.far=r*5;c.updateProjectionMatrix();renderer.shadowMap.needsUpdate=true;};
  const applyLight=(m:LightMode)=>{light=m;const L=LIGHTING[m];(scene.background as T.Color).set(L.sky);(scene.fog as T.Fog).color.set(L.fog);hemi.color.set(L.hemiSky);hemi.groundColor.set(L.hemiGround);hemi.intensity=L.hemi;sun.color.set(L.sun);sun.intensity=L.sunI;
   for(const w of winMats)w.emissiveIntensity=L.windows;for(const g of glowMats){g.m.opacity=g.k==='arc'?Math.min(1,g.base*L.arcs):g.k==='pool'?g.base*L.street:Math.min(1,.15+g.base*L.street);g.m.visible=g.k!=='pool'||L.street>0;}
   renderer.toneMappingExposure=L.exposure;fitShadow();needs=true;};
  let needs=true;
  const disposables:{dispose():void}[]=[];const track=<X extends {dispose():void}>(x:X)=>{disposables.push(x);return x;};
  const tex={band:track(windowTexture('band')),curtain:track(windowTexture('curtain')),house:track(windowTexture('house'))};void tex;
  const fCache=new Map<Facade,{map:T.CanvasTexture;glow:T.CanvasTexture}>(),sCache=new Map<string,T.CanvasTexture>();
  const facadeSet=(k:Facade)=>{let f=fCache.get(k);if(!f){f=facadeTextures(k);track(f.map);track(f.glow);fCache.set(k,f);}return f;};
  const surf=(k:Parameters<typeof surfaceTexture>[0])=>{let t=sCache.get(k);if(!t){t=track(surfaceTexture(k));sCache.set(k,t);}return t;};
  const unitBox=track(new T.BoxGeometry(1,1,1)),unitDisc=track(new T.CylinderGeometry(.5,.5,1,20));
  const root=new T.Group();scene.add(root);
  const metas=new Map<string,SiteMeta>();const pickables:T.Object3D[]=[];
  const labelEls=new Map<string,HTMLDivElement>();
  const wanEls:{el:HTMLDivElement;p:T.Vector3;alts:T.Vector3[]}[]=[];let homeDist=0;let outsideEl:HTMLDivElement|undefined;const outsidePos=new T.Vector3();let hoverLab:string|undefined,cardKey='',dragTarget:string|undefined;
  let selId:string|undefined,hoverSite:string|undefined,hoverDev:string|undefined,level:ZoomLevel='city',focus:string|undefined,entering:string|undefined;
  const timers:number[]=[];

  const rig=new CameraRig(cam,renderer.domElement,{onChange:()=>{needs=true;},minFactor:.2,maxFactor:3.2,maxPolar:Math.PI*.47,
   pick:(x,y)=>{const h=hitAt(x,y);if(!h)return undefined;if(h.kind==='device'){const q=h.place;return new T.Box3().setFromCenterAndSize(new T.Vector3(q.x,q.y,q.z),new T.Vector3(Math.max(.3,q.w),Math.max(.3,q.h),Math.max(.3,q.d)));}return metas.get(h.id)?.box;},
   content:()=>cityBox()});

  const box=(w:number,h:number,d:number,mat:T.Material,x:number,y:number,z:number)=>{const m=new T.Mesh(track(new T.BoxGeometry(w,h,d)),mat);m.position.set(x,y,z);return m;};
  const disposeTree=(o:T.Object3D)=>o.traverse(x=>{const m=x as T.Mesh;if(m.geometry&&m.geometry!==unitBox&&m.geometry!==unitDisc)m.geometry.dispose();const mt=m.material as T.Material|T.Material[]|undefined;if(mt)(Array.isArray(mt)?mt:[mt]).forEach(q=>q.dispose());});
  function cityBox(){const b=boardRef.current,ss=b.sites??[];if(!ss.length)return new T.Box3(new T.Vector3(-100,-1,-100),new T.Vector3(100,40,100));
   const tall=Math.max(...ss.map(s=>Math.max(1,s.floors??SITE_STYLE[s.kind].art.floors)))*FLOOR_H+4;
   return new T.Box3(new T.Vector3(Math.min(...ss.map(s=>s.x))*S-20,-1,Math.min(...ss.map(s=>s.y))*S-20),new T.Vector3(Math.max(...ss.map(s=>s.x+s.w))*S+20,tall,Math.max(...ss.map(s=>s.y+s.h))*S+20));}

  function build(){
   for(const m of metas.values()){m.interior?.rooms.forEach(r=>r.el.remove());m.interior?.pins.forEach(r=>r.el.remove());}
   disposeTree(root);root.clear();metas.clear();pickables.length=0;labelEls.forEach(e=>e.remove());labelEls.clear();
   winMats.length=0;glowMats.length=0;pulses.length=0;
   const b=boardRef.current,sites=b.sites??[],plan=cityPlan(b);
   const B=plan.bounds;
   const gw=Math.max(B.w*S+2400,3000),gh=Math.max(B.h*S+2400,3000),gt=groundTexture();gt.repeat.set(gw/60,gh/60);track(gt);
   const ground=new T.Mesh(new T.PlaneGeometry(gw,gh),new T.MeshLambertMaterial({map:gt}));ground.rotation.x=-Math.PI/2;ground.position.set((B.x+B.w/2)*S,-0.05,(B.y+B.h/2)*S);ground.receiveShadow=true;root.add(ground);
   // streets: asphalt with dashed centre lines, sidewalks both sides, crosswalks at junctions, streetlights
   const roadMat=new T.MeshLambertMaterial({color:'#ffffff',map:surf('asphalt')}),walkMat=new T.MeshLambertMaterial({color:'#ffffff',map:surf('sidewalk')});
   for(const r of plan.roads){const len=Math.hypot(r.x2-r.x1,r.y2-r.y1)*S,w=r.w*S,rot=-Math.atan2(r.y2-r.y1,r.x2-r.x1),cx=(r.x1+r.x2)/2*S,cz=(r.y1+r.y2)/2*S;
    const g=new T.PlaneGeometry(len+w,w);const uv=g.attributes.uv as T.BufferAttribute;for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*(len+w)/8,uv.getY(i)*w/8);
    const m=new T.Mesh(g,roadMat);m.rotation.x=-Math.PI/2;m.rotation.z=rot;m.position.set(cx,0.01,cz);m.receiveShadow=true;root.add(m);
    const lt=track(surf('lane').clone());lt.repeat.set(Math.max(1,len/6),1);lt.needsUpdate=true;
    const l=new T.Mesh(new T.PlaneGeometry(len,0.35),new T.MeshBasicMaterial({map:lt,transparent:true,depthWrite:false}));l.rotation.copy(m.rotation);l.position.set(cx,0.03,cz);root.add(l);
    const sw=2.4;for(const side of [-1,1]){const g2=new T.PlaneGeometry(len+w+2*sw,sw),uv2=g2.attributes.uv as T.BufferAttribute;for(let i=0;i<uv2.count;i++)uv2.setXY(i,uv2.getX(i)*(len+w+2*sw)/2.4,uv2.getY(i));
     const k=new T.Mesh(g2,walkMat);k.rotation.copy(m.rotation);const nx=Math.sin(rot),nz=Math.cos(rot);k.position.set(cx+nx*side*(w/2+sw/2),0.025,cz+nz*side*(w/2+sw/2));k.receiveShadow=true;root.add(k);}}
   {const cw=surf('crosswalk');for(const c of crossings(plan.roads)){const t2=track(cw.clone());t2.repeat.set(Math.max(1,c.w/2.6),1);t2.needsUpdate=true;
     const m=new T.Mesh(new T.PlaneGeometry(c.w,3),new T.MeshBasicMaterial({map:t2,transparent:true,depthWrite:false}));m.rotation.x=-Math.PI/2;if(c.along==='z')m.rotation.z=Math.PI/2;m.position.set(c.x,0.04,c.z);root.add(m);}}
   {const sl=streetlights(plan.roads);streetCount=sl.length;if(sl.length){const pole=new T.InstancedMesh(track(new T.CylinderGeometry(.09,.13,6,6)),new T.MeshLambertMaterial({color:'#4b5560'}),sl.length);
     const headM=new T.MeshBasicMaterial({color:'#fff1c9',transparent:true,opacity:.2});glowMats.push({m:headM,base:.85,k:'head'});const head=new T.InstancedMesh(track(new T.BoxGeometry(.9,.18,.4)),headM,sl.length);
     const poolM=new T.MeshBasicMaterial({color:'#ffd58a',transparent:true,opacity:0,depthWrite:false,blending:T.AdditiveBlending});glowMats.push({m:poolM,base:.28,k:'pool'});const pool=new T.InstancedMesh(track(new T.CircleGeometry(4.5,20)),poolM,sl.length);
     const mx=new T.Matrix4(),q=new T.Quaternion(),flat=new T.Quaternion().setFromEuler(new T.Euler(-Math.PI/2,0,0));
     sl.forEach((p,i)=>{pole.setMatrixAt(i,mx.compose(new T.Vector3(p.x,3,p.z),q,new T.Vector3(1,1,1)));const hx=p.x+Math.sin(p.yaw)*.7,hz=p.z+Math.cos(p.yaw)*.7;head.setMatrixAt(i,mx.compose(new T.Vector3(hx,6,hz),new T.Quaternion().setFromEuler(new T.Euler(0,p.yaw,0)),new T.Vector3(1,1,1)));pool.setMatrixAt(i,mx.compose(new T.Vector3(hx,.06,hz),flat,new T.Vector3(1,1,1)));});
     pole.castShadow=true;for(const im of [pole,head,pool]){im.instanceMatrix.needsUpdate=true;root.add(im);}}}
   // blocks: lawns/parks with scattered trees, plazas, water
   const parkTrees:T.Matrix4[]=[];const grass=surf('grass');
   for(const bl of plan.blocks){let map:T.Texture|null=null;if(bl.kind==='park'){map=track(grass.clone());map.repeat.set(bl.w*S/6,bl.h*S/6);map.needsUpdate=true;}
    const m=new T.Mesh(new T.PlaneGeometry(bl.w*S,bl.h*S),new T.MeshLambertMaterial({color:bl.kind==='park'?'#ffffff':bl.kind==='water'?'#a9cfe6':'#dedbd2',map}));m.rotation.x=-Math.PI/2;m.position.set((bl.x+bl.w/2)*S,0.02,(bl.y+bl.h/2)*S);m.receiveShadow=true;root.add(m);
    if(bl.kind==='park'){const n=Math.min(40,Math.round(bl.w*bl.h*S*S/300));for(let i=0;i<n;i++){const sc=1.8+hash01(i,bl.x)*1.6;parkTrees.push(new T.Matrix4().compose(new T.Vector3((bl.x+8)*S+hash01(i,1+bl.y)*(bl.w-16)*S,sc*1.2,(bl.y+8)*S+hash01(i,2+bl.x)*(bl.h-16)*S),new T.Quaternion(),new T.Vector3(sc,sc*1.2,sc)));}}}
   const trees:T.Matrix4[]=[...parkTrees],gens:T.Matrix4[]=[],cars:T.Matrix4[]=[],shrubs:T.Matrix4[]=[],fence:T.Matrix4[]=[];
   for(const s of sites){
    const st=SITE_STYLE[s.kind],color=new T.Color(s.color??st.color),floors=Math.max(1,s.floors??st.art.floors);
    const cx=(s.x+s.w/2)*S,cz=(s.y+s.h/2)*S;
    const pad=new T.Mesh(new T.PlaneGeometry(s.w*S,s.h*S),new T.MeshLambertMaterial({color:new T.Color(st.fill)}));pad.rotation.x=-Math.PI/2;pad.position.set(cx,0.04,cz);root.add(pad);
    const ringMat=new T.MeshBasicMaterial({color,transparent:true,opacity:.8,depthWrite:false,depthTest:false}),glowMat=new T.MeshBasicMaterial({color,transparent:true,opacity:.07,depthWrite:false,depthTest:false}); /* the outline reads through walls: you always see which devices belong together */
    const groups=new Map<string,{x:number;y:number;r:number;b:number}>();
    for(const z of s.zones??[]){if(z.kind==='yard'||/vault/i.test(z.name)||(z.floor!==undefined&&z.floor!==1))continue;const g=s.kind==='enterprise'||s.kind==='campus'?zoneGroup(z):'main';const o=groups.get(g)??{x:Infinity,y:Infinity,r:-Infinity,b:-Infinity};groups.set(g,{x:Math.min(o.x,z.x),y:Math.min(o.y,z.y),r:Math.max(o.r,z.x+z.w),b:Math.max(o.b,z.y+z.h)});}
    if(!groups.size)groups.set('main',{x:s.w*0.1,y:s.h*0.1,r:s.w*0.9,b:s.h*0.9});
    const shell:T.Material[]=[],roof={objs:[] as T.Object3D[],mats:[] as T.Material[],y0:[] as number[]};
    const mat=(list:T.Material[],t?:T.Texture,c='#eef0f2')=>{const mt=new T.MeshLambertMaterial({color:c,map:t??null,transparent:true,opacity:1});list.push(mt);return mt;};
    const addRoof=(o:T.Object3D)=>{o.userData.site=s.id;root.add(o);roof.objs.push(o);roof.y0.push(o.position.y);};
    /** Facade material: brick / siding / glass / concrete / DC panels; the glow mask lights windows warm at dusk and night. */
    const facade=(k:Facade,rx:number,ry:number)=>{const ft=facadeSet(k),map=track(ft.map.clone()),gm=track(ft.glow.clone());map.repeat.set(rx,ry);gm.repeat.set(rx,ry);map.needsUpdate=gm.needsUpdate=true;
     const mt=new T.MeshLambertMaterial({color:'#ffffff',map,emissive:'#ffcf8a',emissiveMap:gm,emissiveIntensity:LIGHTING[light].windows,transparent:true,opacity:1});shell.push(mt);winMats.push(mt);return mt;};
    const roofMat=(list:T.Material[],k:'shingle'|'solar'|'roofgravel'|undefined,rx:number,ry:number,c:string)=>{let map:T.Texture|null=null;if(k){map=track(surf(k).clone());map.repeat.set(Math.max(1,rx),Math.max(1,ry));map.needsUpdate=true;}const mt=new T.MeshLambertMaterial({color:c,map,transparent:true,opacity:1});list.push(mt);return mt;};
    const units:T.Matrix4[]=[];
    let top=0;const bb=new T.Box3();
    for(const g of groups.values()){
     const w=(g.r-g.x)*S,d=(g.b-g.y)*S,bx=(s.x+(g.x+g.r)/2)*S,bz=(s.y+(g.y+g.b)/2)*S;
     if(s.kind==='home'){const h=3.2;const body=box(w,h,d,facade(hash01(s.x,s.y)>.5?'brick':'siding',Math.max(1,w/6),1),bx,h/2,bz);body.userData.site=s.id;body.castShadow=body.receiveShadow=true;root.add(body);pickables.push(body);
      const roofM=new T.Mesh(track(new T.ConeGeometry(Math.hypot(w,d)/2*1.02,h*0.9,4,1)),roofMat(roof.mats,'shingle',3,2,'#c46a50'));roofM.castShadow=true;
      // chimney + a row of solar panels on the sunny slope
      {const ch=box(.9,2.2,.9,roofMat(roof.mats,undefined,1,1,'#8a4b3a'),bx+w*.22,h+h*.62,bz-d*.12);ch.castShadow=true;addRoof(ch);
       const sp=new T.Mesh(track(new T.BoxGeometry(Math.min(w*.5,6),.08,Math.min(d*.28,2.6))),roofMat(roof.mats,'solar',3,1,'#ffffff'));sp.rotation.x=.58;sp.position.set(bx-w*.08,h+h*.42,bz+d*.2);addRoof(sp);}roofM.rotation.y=Math.PI/4;roofM.scale.set(w/Math.hypot(w,d)*1.41,1,d/Math.hypot(w,d)*1.41);roofM.position.set(bx,h+h*0.45,bz);addRoof(roofM);pickables.push(roofM);
      top=Math.max(top,h*1.9);bb.expandByPoint(new T.Vector3(bx-w/2,0,bz-d/2)).expandByPoint(new T.Vector3(bx+w/2,h*1.9,bz+d/2));continue;}
     if(s.kind==='datacenter'){const h=9;const body=box(w,h,d,facade('dc',Math.max(1,w/10),1),bx,h/2,bz);body.userData.site=s.id;body.castShadow=body.receiveShadow=true;root.add(body);pickables.push(body);
      addRoof(box(w-.4,.2,d-.4,roofMat(roof.mats,'roofgravel',w/8,d/8,'#ffffff'),bx,h+.1,bz));
      // cooling towers along the long side
      for(let i=0;i<Math.max(2,Math.floor(w/26));i++){const ct=new T.Mesh(track(new T.CylinderGeometry(2.4,3,5,14)),roofMat(roof.mats,undefined,1,1,'#c3cad0'));ct.position.set(bx-w/2+8+i*26,h+2.6,bz+d/2-5);ct.castShadow=true;addRoof(ct);
       const fan=new T.Mesh(track(new T.CylinderGeometry(2.1,2.1,.2,14)),roofMat(roof.mats,undefined,1,1,'#3c464e'));fan.position.set(ct.position.x,h+5.2,ct.position.z);addRoof(fan);}
      const nx=Math.max(2,Math.floor(w/14)),nz=Math.max(2,Math.floor(d/18));for(let i=0;i<nx;i++)for(let j=0;j<nz;j++)units.push(new T.Matrix4().compose(new T.Vector3(bx-w/2+w*(i+0.5)/nx,h+1,bz-d/2+d*(j+0.5)/nz),new T.Quaternion(),new T.Vector3(6,2,4)));
      top=Math.max(top,h+2);bb.expandByPoint(new T.Vector3(bx-w/2,0,bz-d/2)).expandByPoint(new T.Vector3(bx+w/2,h,bz+d/2));continue;}
     const h=floors*FLOOR_H;const fk:Facade=s.kind==='commercial'||s.kind==='enterprise'?'glass':'concrete';
     const body=box(w,h,d,facade(fk,Math.max(1,w/8),floors),bx,h/2,bz);body.userData.site=s.id;body.castShadow=body.receiveShadow=true;root.add(body);pickables.push(body);
     addRoof(box(w+0.6,0.6,d+0.6,roofMat(roof.mats,'roofgravel',w/8,d/8,s.kind==='commercial'?'#cfd8e3':'#ffffff'),bx,h+0.3,bz));
     if(s.kind==='commercial'||s.kind==='enterprise'){const core=box(w*0.3,2.4,d*0.3,roofMat(roof.mats,undefined,1,1,'#b9c8d9'),bx,h+1.6,bz);core.castShadow=true;addRoof(core);
      const ant=new T.Mesh(track(new T.CylinderGeometry(.08,.14,7,6)),roofMat(roof.mats,undefined,1,1,'#55606a'));ant.position.set(bx+w*.1,h+6,bz);addRoof(ant);
      for(let i=0;i<Math.max(2,Math.floor(w/12));i++)units.push(new T.Matrix4().compose(new T.Vector3(bx-w/2+4+i*12,h+1.2,bz+d*.3),new T.Quaternion(),new T.Vector3(2.6,1.4,2)));}
     if(s.kind!=='commercial'&&s.kind!=='enterprise')for(let i=0;i<Math.max(1,Math.floor(w/10));i++)units.push(new T.Matrix4().compose(new T.Vector3(bx-w/2+4+i*10,h+1,bz-d/4),new T.Quaternion(),new T.Vector3(3,1.4,2.2)));
     if(s.kind==='isp'){const mast=new T.Mesh(track(new T.CylinderGeometry(0.25,0.9,36,4)),mat(shell,undefined,'#5b6670'));mast.position.set((s.x+s.w*0.8)*S,18,(s.y+s.h*0.82)*S);root.add(mast);}
     top=Math.max(top,h+2);bb.expandByPoint(new T.Vector3(bx-w/2,0,bz-d/2)).expandByPoint(new T.Vector3(bx+w/2,h,bz+d/2));
    }
    if(units.length){const im=new T.InstancedMesh(unitBox,mat(roof.mats,undefined,'#b7c0c7'),units.length);units.forEach((m,i)=>im.setMatrixAt(i,m));im.instanceMatrix.needsUpdate=true;im.castShadow=true;addRoof(im);}
    if(!bb.isEmpty()){for(let i=0,n=Math.min(18,Math.max(2,Math.round((bb.max.x-bb.min.x)/4)));i<n;i++){const sc=.6+hash01(i,s.x)*.5;shrubs.push(new T.Matrix4().compose(new T.Vector3(bb.min.x+.8+(bb.max.x-bb.min.x-1.6)*(i+.5)/n,sc*.6,bb.max.z+1.1),new T.Quaternion(),new T.Vector3(sc,sc*.8,sc)));}}
    if(st.art.fence){const x0=s.x*S+1,z0=s.y*S+1,x1=(s.x+s.w)*S-1,z1=(s.y+s.h)*S-1;for(const [ax,az,bx2,bz2] of [[x0,z0,x1,z0],[x1,z0,x1,z1],[x1,z1,x0,z1],[x0,z1,x0,z0]] as [number,number,number,number][]){const len=Math.hypot(bx2-ax,bz2-az),n=Math.max(1,Math.round(len/3));
      for(let i=0;i<=n;i++)fence.push(new T.Matrix4().makeTranslation(ax+(bx2-ax)*i/n,1.2,az+(bz2-az)*i/n));
      const fm=new T.Mesh(new T.PlaneGeometry(len,2.2),fenceMat);fm.position.set((ax+bx2)/2,1.15,(az+bz2)/2);fm.rotation.y=-Math.atan2(bz2-az,bx2-ax);root.add(fm);}}
    for(const z of s.zones??[]){if(z.kind!=='yard')continue;const zx=(s.x+z.x)*S,zz=(s.y+z.y)*S,zw=z.w*S,zd=z.h*S;
     if(/garden|quad/i.test(z.name)){const n=Math.max(2,Math.min(14,Math.round(zw*zd/60)));for(let i=0;i<n;i++){const a=(Math.sin(i*12.9+s.x)+1)/2,c=(Math.cos(i*7.7+s.y)+1)/2,sc=2+((i*37)%10)/5;trees.push(new T.Matrix4().compose(new T.Vector3(zx+1.5+a*(zw-3),sc*1.2,zz+1.5+c*(zd-3)),new T.Quaternion(),new T.Vector3(sc,sc*1.2,sc)));}}
     else if(/generator|fuel/i.test(z.name)){const n=Math.max(1,Math.floor(zw/7));for(let i=0;i<n;i++)gens.push(new T.Matrix4().compose(new T.Vector3(zx+3.5+i*7,1.4,zz+zd/2),new T.Quaternion(),new T.Vector3(5,2.8,Math.min(zd*0.6,3))));}
     else if(/parking/i.test(z.name)){const n=Math.max(1,Math.floor(zw/7));for(let i=0;i<n;i+=1+(i%3===0?1:0))cars.push(new T.Matrix4().compose(new T.Vector3(zx+3.5+i*7,0.75,zz+Math.min(zd*0.3,3)),new T.Quaternion(),new T.Vector3(1.9,1.5,4.3)));}
    }
    if(bb.isEmpty())bb.set(new T.Vector3(s.x*S,0,s.y*S),new T.Vector3((s.x+s.w)*S,top||4,(s.y+s.h)*S));
    // the reveal is measured from the building's own size (a house in a big garden still opens when you reach the house)
    const sz=bb.getSize(new T.Vector3()),radius=Math.max(8,Math.hypot(sz.x,sz.z)/2);
    const count=devicesIn(b,s.id).length;
    // outline: a rounded hull hugging the devices that belong to this building (its footprint when it has none yet)
    {const pts=count?furnishSite(b,s).devices.map(d=>({x:d.x,y:d.z})):[{x:bb.min.x,y:bb.min.z},{x:bb.max.x,y:bb.min.z},{x:bb.max.x,y:bb.max.z},{x:bb.min.x,y:bb.max.z}];
     const pad=Math.max(2.2,Math.min(9,radius*.12)),hull=outlineHull(pts,pad),th=Math.max(.22,radius*.012);
     if(hull.length>2){const curve=new T.CatmullRomCurve3(hull.map(q=>new T.Vector3(q.x,.32,q.y)),true,'centripetal');
      const line=new T.Mesh(new T.TubeGeometry(curve,Math.min(400,hull.length*4),th,6,true),ringMat);line.renderOrder=12;line.userData.outline=s.id;root.add(line);
      const halo=new T.Mesh(new T.TubeGeometry(curve,Math.min(400,hull.length*4),th*2.6,6,true),glowMat);halo.renderOrder=11;root.add(halo);
      const sh=new T.Shape(hull.map(q=>new T.Vector2(q.x,-q.y)));const fill=new T.Mesh(new T.ShapeGeometry(sh),new T.MeshBasicMaterial({color,transparent:true,opacity:.09,depthWrite:false}));fill.rotation.x=-Math.PI/2;fill.position.y=.07;root.add(fill);}}
    metas.set(s.id,{ring:ringMat,glowMat,hl:0,count,site:s,shell,roof,center:bb.getCenter(new T.Vector3()).setY(Math.min(top*.3,4)),radius,top,box:bb,reveal:0,goal:0});
    const lab=document.createElement('div');lab.className='w3d-label';lab.innerHTML=`<i style="background:${s.color??st.color}"></i><b></b><span class="k"></span><small><span class="n"></span><span class="u"></span></small><em></em>`;lab.dataset.site=s.id;lab.style.setProperty('--site',s.color??st.color);
    lab.querySelector('b')!.textContent=s.name;lab.querySelector('.k')!.textContent=st.label;lab.querySelector('.n')!.textContent=String(count);lab.querySelector('.u')!.textContent=count===1?' device':' devices';lab.setAttribute('aria-label',`${s.name} · ${plural(count,'device')}`);lab.dataset.outline=`Outline of the ${plural(count,'device')} in ${s.name}`;
    lab.onpointerenter=()=>{hoverLab=s.id;needs=true;};lab.onpointerleave=()=>{hoverLab=undefined;needs=true;};
    const hl=propsRef.current.health?.(s.id);(lab.querySelector('em') as HTMLElement).style.background=hl==='bad'?'#dc2626':hl==='warn'?'#d97706':hl==='ok'?'#17a35f':'#b6c2c8';
    lab.title=[`${s.name} · ${st.label}`,...(propsRef.current.healthDetail?.(s.id)??[]).slice(0,3).map(x=>'• '+x)].join('\n');lab.onclick=()=>{api.current?.setSel(s.id);api.current?.flyTo(s.id);};lab.ondblclick=()=>api.current?.open(s.id);labelsRef.current?.appendChild(lab);labelEls.set(s.id,lab);
   }
   const inst=(geo:T.BufferGeometry,mt:T.Material,list:T.Matrix4[])=>{if(!list.length)return;const im=new T.InstancedMesh(geo,mt,list.length);list.forEach((m,i)=>im.setMatrixAt(i,m));im.instanceMatrix.needsUpdate=true;root.add(im);return im;};
   {const fol=inst(track(new T.IcosahedronGeometry(1,1)),new T.MeshLambertMaterial({color:'#6f9e5a',flatShading:true}),trees);if(fol){fol.castShadow=true;trees.forEach((m,i)=>fol.setColorAt(i,new T.Color().setHSL(.27+hash01(i,4)*.06,.38,.36+hash01(i,6)*.1)));}
    const trunks=trees.map(m=>{const p=new T.Vector3().setFromMatrixPosition(m),sc=new T.Vector3().setFromMatrixScale(m);return new T.Matrix4().compose(new T.Vector3(p.x,p.y-sc.y*.9,p.z),new T.Quaternion(),new T.Vector3(.25,sc.y*.9,.25));});
    const tr=inst(track(new T.CylinderGeometry(.5,.6,2,5)),new T.MeshLambertMaterial({color:'#7a5a3e'}),trunks);if(tr)tr.castShadow=true;
    const sh=inst(track(new T.IcosahedronGeometry(1,0)),new T.MeshLambertMaterial({color:'#5f8f4a',flatShading:true}),shrubs);if(sh)sh.castShadow=true;
    // security fence around data centers / ISP POPs: posts + see-through mesh panels
    const posts=inst(track(new T.BoxGeometry(.12,2.4,.12)),new T.MeshLambertMaterial({color:'#6b7680'}),fence);void posts;}
   inst(new T.BoxGeometry(1,1,1),new T.MeshLambertMaterial({color:'#a8b0b6'}),gens);
   const carMesh=inst(new T.BoxGeometry(1,1,1),new T.MeshLambertMaterial({color:'#ffffff'}),cars);if(carMesh){const pal=['#6b8bbd','#d1d5db','#b45a5a','#3f4c58'].map(c=>new T.Color(c));cars.forEach((_,i)=>carMesh.setColorAt(i,pal[i%4]));}
   wanEls.forEach(w=>w.el.remove());wanEls.length=0;
   for(const e of wanLinks(b)){const A=metas.get(e.a),Bm=metas.get(e.b);if(!A||!Bm)continue;
    // arcs leave each building at its boundary (not its roof), so the separation between networks stays readable
    const ra={x:A.site.x*S,y:A.site.y*S,w:A.site.w*S,h:A.site.h*S},rb={x:Bm.site.x*S,y:Bm.site.y*S,w:Bm.site.w*S,h:Bm.site.h*S};
    const pa=edgePoint(ra,rb.x+rb.w/2,rb.y+rb.h/2,2),pb=edgePoint(rb,ra.x+ra.w/2,ra.y+ra.h/2,2);
    const a3=new T.Vector3(pa.x,.6,pa.y),c3=new T.Vector3(pb.x,.6,pb.y),dist=a3.distanceTo(c3),mid=a3.clone().add(c3).multiplyScalar(.5).setY(Math.max(6,dist*.18));
    const curve=new T.QuadraticBezierCurve3(a3,mid,c3);
    root.add(new T.Mesh(new T.TubeGeometry(curve,40,Math.max(.35,dist*.0022),6),new T.MeshBasicMaterial({color:e.fibre?'#eab308':'#0369a1'})));
    {const gm=new T.MeshBasicMaterial({color:e.fibre?'#fde047':'#38bdf8',transparent:true,opacity:.18,depthWrite:false,blending:T.AdditiveBlending});glowMats.push({m:gm,base:.18,k:'arc'});root.add(new T.Mesh(new T.TubeGeometry(curve,40,Math.max(.35,dist*.0022)*3.2,8),gm));}
    pulses.push({curve,n:e.n,seed:pulses.length});
    for(const q of [a3,c3]){const dot=new T.Mesh(new T.CylinderGeometry(Math.max(.9,dist*.004),Math.max(.9,dist*.004),.3,16),new T.MeshBasicMaterial({color:e.fibre?'#eab308':'#0369a1'}));dot.position.copy(q).setY(.2);root.add(dot);}
    const w=document.createElement('div');w.className='w3d-wan'+(e.fibre?' fibre':'');w.textContent=e.label;w.title=`${A.site.name} ↔ ${Bm.site.name}: ${e.label}`;labelsRef.current?.appendChild(w);wanEls.push({el:w,p:curve.getPoint(.5),alts:[curve.getPoint(.5).add(new T.Vector3(0,Math.max(4,dist*.07),0)),curve.getPoint(.36),curve.getPoint(.64),curve.getPoint(.25),curve.getPoint(.75)]});}
   // data pulses travelling along every WAN arc (one instanced mesh for the whole city)
   pulseMesh=undefined;{const total=pulses.reduce((a,x)=>a+Math.min(4,Math.max(1,x.n)),0);if(total){const pm=new T.MeshBasicMaterial({color:'#ffffff',transparent:true,opacity:.95,depthWrite:false,blending:T.AdditiveBlending});
    pulseMesh=new T.InstancedMesh(track(new T.SphereGeometry(1,10,8)),pm,total);pulseMesh.frustumCulled=false;root.add(pulseMesh);placePulses(0);}}
   // devices outside every building: street cabinets on a dashed pad at the edge of the city, labelled as such
   outsideEl?.remove();outsideEl=undefined;const out=outsideDevices(b);
   if(out.length){const cb=cityBox(),ox=cb.min.x+6,oz=cb.max.z+8,cols=Math.min(10,out.length),rows=Math.ceil(Math.min(out.length,60)/cols),pw=cols*2.4+4,pd=rows*2.4+4;
    const padO=new T.Mesh(new T.PlaneGeometry(pw,pd),new T.MeshBasicMaterial({color:'#94a3b8',transparent:true,opacity:.18,depthWrite:false}));padO.rotation.x=-Math.PI/2;padO.position.set(ox+pw/2,.05,oz+pd/2);root.add(padO);
    const edge=new T.LineSegments(new T.EdgesGeometry(new T.PlaneGeometry(pw,pd)),new T.LineDashedMaterial({color:'#64748b',dashSize:1.2,gapSize:.8}));edge.rotation.x=-Math.PI/2;edge.position.copy(padO.position).setY(.08);edge.computeLineDistances();root.add(edge);
    const im=new T.InstancedMesh(unitBox,new T.MeshLambertMaterial({color:'#ffffff'}),Math.min(60,out.length));const mx=new T.Matrix4(),qq=new T.Quaternion();
    out.slice(0,60).forEach((d,i)=>{im.setMatrixAt(i,mx.compose(new T.Vector3(ox+3.2+(i%cols)*2.4,.75,oz+3.2+Math.floor(i/cols)*2.4),qq,new T.Vector3(1.1,1.5,.7)));im.setColorAt(i,new T.Color(roleStyle(d,b).color));});im.instanceMatrix.needsUpdate=true;root.add(im);
    const e=document.createElement('div');e.className='w3d-label w3d-outside';e.innerHTML='<i></i><b>Outside any building</b><small><span class="n"></span><span class="u"></span></small>';e.querySelector('.n')!.textContent=String(out.length);e.querySelector('.u')!.textContent=out.length===1?' device':' devices';
    e.setAttribute('aria-label',`Outside any building · ${plural(out.length,'device')}`);e.title='Outline of the devices that are in no building: street cabinets, ISP gear, anything not yet placed. Open a device and pick a Site to move it into one.';
    e.onpointerenter=()=>{hoverLab='__outside';needs=true;};e.onpointerleave=()=>{hoverLab=undefined;needs=true;};labelsRef.current?.appendChild(e);outsideEl=e;outsidePos.set(ox+pw/2,3,oz+pd/2);}
   rig.setBounds(cityBox());
  }

  /** Interior floor finish: warm wood in homes, tile in kitchens/baths/closets, carpet in offices, raised floor in data halls. */
  const floorKind=(sk:string,zk:string,name:string):'wood'|'tile'|'carpet'|'raised'|undefined=>{if(sk==='datacenter'&&(zk==='row'||zk==='cage'||zk==='hall'||zk==='mmr'||zk==='noc'))return 'raised';if(/kitchen|bath|laundry/i.test(name)||zk==='closet'||zk==='mdf'||zk==='idf')return 'tile';if(sk==='home')return 'wood';if(zk==='office'||zk==='noc'||zk==='room')return 'carpet';if(zk==='lobby')return 'tile';return undefined;};
  /** Rooms, furniture, racks, trays and devices of one site: built the first time the site is approached. */
  function buildInterior(m:SiteMeta):Interior{
   const b=boardRef.current,s=m.site,group=new T.Group(),mats:Interior['mats']=[],floors=new Map<number,T.Group>();
   const mt=<M extends T.Material>(x:M,base=1)=>{x.transparent=true;x.opacity=0;mats.push({m:x,base});return x;};
   const nf=Math.max(1,s.floors??1);const fg=(f:number)=>{let g=floors.get(f);if(!g){g=new T.Group();g.userData.floor=f;floors.set(f,g);group.add(g);}return g;};
   for(const z of s.zones??[]){if(z.kind==='yard')continue;const f=z.floor??1,yb=(f-1)*FLOOR_H,zs=ZONE_STYLE[z.kind];
    const fk=floorKind(s.kind,z.kind,z.name),fmap=fk?track(surf(fk).clone()):null;if(fmap){const tile=fk==='wood'?2:fk==='raised'?1.2:fk==='tile'?1.2:3;fmap.repeat.set(Math.max(1,z.w*S/tile),Math.max(1,z.h*S/tile));fmap.needsUpdate=true;}
    const pl=new T.Mesh(new T.PlaneGeometry(Math.max(.2,z.w*S-0.2),Math.max(.2,z.h*S-0.2)),mt(new T.MeshLambertMaterial({color:fmap?'#ffffff':zs.fill,map:fmap,side:T.DoubleSide})));pl.receiveShadow=true;pl.rotation.x=-Math.PI/2;pl.position.set((s.x+z.x+z.w/2)*S,yb+0.1,(s.y+z.y+z.h/2)*S);fg(f).add(pl);
    if(zs.network){const edge=new T.LineSegments(new T.EdgesGeometry(new T.PlaneGeometry(z.w*S,z.h*S)),mt(new T.LineBasicMaterial({color:zs.stroke})));edge.rotation.x=-Math.PI/2;edge.position.set(pl.position.x,yb+0.13,pl.position.z);fg(f).add(edge);}}
   for(let f=2;f<=nf;f++){const slab=new T.Mesh(new T.BoxGeometry(m.box.max.x-m.box.min.x-.4,.12,m.box.max.z-m.box.min.z-.4),mt(new T.MeshLambertMaterial({color:'#e4e8ec'})));slab.position.set(m.center.x,(f-1)*FLOOR_H,m.center.z);fg(f).add(slab);}
   const {items,devices}=furnishSite(b,s);const mx=new T.Matrix4(),q=new T.Quaternion();
   for(let f=1;f<=nf;f++){const rk=items.filter(it=>(it.floor??1)===f&&it.kind==='rack');if(rk.length){const door=track(surf('rackdoor').clone());door.repeat.set(1,3);door.needsUpdate=true;
     const im=new T.InstancedMesh(unitBox,mt(new T.MeshLambertMaterial({color:'#ffffff',map:door})),rk.length);rk.forEach((it,i)=>im.setMatrixAt(i,mx.compose(new T.Vector3(it.x,it.y,it.z),q,new T.Vector3(it.w,it.h,it.d))));im.instanceMatrix.needsUpdate=true;im.castShadow=true;fg(f).add(im);}}
   for(let f=1;f<=nf;f++){const its=items.filter(it=>(it.floor??1)===f&&it.kind!=='rack');if(!its.length)continue;const im=new T.InstancedMesh(unitBox,mt(new T.MeshLambertMaterial({color:'#ffffff'})),its.length);im.castShadow=true;im.receiveShadow=true;
    its.forEach((it,i)=>{im.setMatrixAt(i,mx.compose(new T.Vector3(it.x,it.y,it.z),q,new T.Vector3(it.w,it.h,it.d)));im.setColorAt(i,new T.Color(it.color));});im.instanceMatrix.needsUpdate=true;fg(f).add(im);}
   const dev:Interior['dev']=[];
   for(let f=1;f<=nf;f++)for(const shape of ['box','disc'] as const){const ps=devices.filter(x=>x.shape===shape&&x.floor===f);if(!ps.length)continue;
    const im=new T.InstancedMesh(shape==='box'?unitBox:unitDisc,mt(new T.MeshLambertMaterial({color:'#ffffff',emissive:'#1b2a33',emissiveIntensity:.15})),ps.length);
    ps.forEach((x,i)=>{im.setMatrixAt(i,mx.compose(new T.Vector3(x.x,x.y,x.z),q,new T.Vector3(x.w,x.h,x.d)));const d=b.devices.find(v=>v.id===x.id);im.setColorAt(i,new T.Color(d?roleStyle(d,b).color:'#94a3b8'));});
    im.instanceMatrix.needsUpdate=true;im.computeBoundingSphere();im.userData.devices=true;fg(f).add(im);dev.push({mesh:im,places:ps});}
   // room name tags + device pins (screen space; capped so a campus or a data hall never floods the screen)
   const rooms:Interior['rooms']=[],pins:Pin[]=[];
   for(const z of (s.zones??[]).filter(z=>z.kind!=='yard')){const e=document.createElement('div');e.className='w3d-room'+(ZONE_STYLE[z.kind].network?' net':'');e.textContent=zoneGroup(z)?z.name.split(' · ')[1]:z.name;e.style.display='none';labelsRef.current?.appendChild(e);
    rooms.push({el:e,floor:z.floor??1,p:new T.Vector3((s.x+z.x+z.w/2)*S,((z.floor??1)-1)*FLOOR_H+1.5,(s.y+z.y+z.h/2)*S)});}
   for(let f=1;f<=nf;f++)for(const place of pinDevices(devices,f,40)){const d=b.devices.find(v=>v.id===place.id);if(!d)continue;const e=document.createElement('div');e.className='w3d-pin';e.innerHTML=`<i style="background:${roleStyle(d,b).color}"></i><span></span>`;e.querySelector('span')!.textContent=d.name;e.style.display='none';
    e.onpointerenter=ev=>{if(drag)return;hoverDev=d.id;tip({kind:'device',id:d.id,site:s.id,place},ev.clientX,ev.clientY);needs=true;};e.onpointerleave=()=>{hoverDev=undefined;tip();};e.onclick=()=>{if(dragDone){dragDone=false;return;}setDev(d.id);};e.ondblclick=()=>open(s.id,d.id);
    e.onpointerdown=ev=>{if(ev.button!==0)return;ev.stopPropagation();drag={id:d.id,name:d.name,from:s.id,x:ev.clientX,y:ev.clientY,on:false};};
    labelsRef.current?.appendChild(e);pins.push({el:e,place,p:new T.Vector3(place.x,place.y+Math.max(.35,place.h/2+.2),place.z)});}
   group.visible=false;root.add(group);
   const it:Interior={group,floors,floor:defaultFloor(devices),nf,mats,dev,rooms,pins,count:devices.length};applyFloor(it);return it;
  }
  function applyFloor(it:Interior){for(const [f,g] of it.floors)g.visible=f<=it.floor;}
  const setFloor=(id:string,f:number)=>{const m=metas.get(id),it=m?.interior;if(!m||!it)return;it.floor=Math.max(1,Math.min(it.nf,f));applyFloor(it);
   const o=rig.getPose();rig.setPose({...o,target:[o.target[0],(it.floor-1)*FLOOR_H+1.2,o.target[2]]},{animate:true,duration:WORLD_MOTION.step});setFloorUi({site:id,nf:it.nf,floor:it.floor});needs=true;};
  // ───────── picking ─────────
  const ray=new T.Raycaster(),ndc=new T.Vector2();
  type Hit={kind:'device';id:string;site:string;place:DevPlace}|{kind:'site';id:string};
  function hitAt(cx:number,cy:number):Hit|undefined{
   const r=renderer.domElement.getBoundingClientRect();ndc.set(((cx-r.left)/r.width)*2-1,-((cy-r.top)/r.height)*2+1);ray.setFromCamera(ndc,cam);
   let best:Hit|undefined,bd=Infinity;
   for(const [sid,m] of metas){const it=m.interior;if(!it||!it.group.visible||layerMix(m.reveal).interior<.3)continue;
    for(const g of it.dev){if(!g.mesh.parent?.visible)continue;const h=ray.intersectObject(g.mesh,false)[0];if(h&&h.instanceId!==undefined&&h.distance<bd){bd=h.distance;best={kind:'device',id:g.places[h.instanceId].id,site:sid,place:g.places[h.instanceId]};}}}
   if(best)return best;
   const h=ray.intersectObjects(pickables,false).find(x=>x.object.userData.site);return h?{kind:'site',id:h.object.userData.site as string}:undefined;
  }

  // ───────── camera moves ─────────
  const poseAt=(m:SiteMeta,dist:number):CameraPose=>{const o=rig.getPose();return {target:[m.center.x,m.center.y,m.center.z],radius:dist,yaw:o.yaw,pitch:Math.min(Math.max(o.pitch,.62),1.02)};};
  const fitAll=(animate=true)=>{const bx=cityBox(),c=bx.getCenter(new T.Vector3()).setY(0),sz=bx.getSize(new T.Vector3());const r=Math.max(Math.hypot(sz.x,sz.z)/2,sz.y*2.2,70);
   const d=framingDistance(r,cam.fov,cam.aspect||1,1.05);homeDist=d;const o=rig.getPose();rig.setPose({target:[c.x,c.y,c.z],radius:d,yaw:o.yaw,pitch:.88},{animate,duration:WORLD_MOTION.glide});needs=true;};
  const flyTo=(id:string,close=false)=>{const m=metas.get(id);if(m){rig.setPose(poseAt(m,m.radius*(close?1.5:2.05)),{animate:true,duration:WORLD_MOTION.glide});needs=true;}};
  const zoomOut=()=>{const m=focus?metas.get(focus):undefined;if(m&&level!=='city')rig.setPose(poseAt(m,m.radius*4.4),{animate:true,duration:WORLD_MOTION.glide});else fitAll();};
  /** Open in Network Builder: glide into the building, cross-fade, hand over to the Builder focused on the site. */
  const open=(id:string,device?:string)=>{const m=metas.get(id);if(!m||entering)return;entering=id;
   const city=rig.getPose(),inside=poseAt(m,Math.max(5,m.radius*.85));
   worldReturn.set({siteId:id,siteName:m.site.name,zone:curZone,city,inside,at:Date.now()});
   const lab=labelEls.get(id);
   const go=()=>{const pp=propsRef.current;if(lab)lab.style.viewTransitionName='atlas-site'; /* shared element: the city plate morphs into the Builder's site outline */
    const fin=withViewTransition(()=>{if(lab)lab.style.viewTransitionName='';if(device)pp.onOpenDevice(device);else pp.onOpenSite(id);}) as unknown;
    Promise.resolve(fin).finally(()=>{if(lab)lab.style.viewTransitionName='';});};
   if(reducedMotion()){go();return;}
   rig.setPose(inside,{animate:true,duration:WORLD_MOTION.glide});needs=true;
   if(fadeRef.current)fadeRef.current.style.visibility='';timers.push(window.setTimeout(()=>fadeRef.current?.classList.add('on'),fadeStart()),window.setTimeout(go,WORLD_MOTION.glide));};
  const setLight=(m:LightMode)=>{saveLight(m);applyLight(m);setLightUi(m);};const setPulses=(on:boolean)=>{pulsesOn=on;poke();setPulseUi(on);if(!on)placePulses(.25);needs=true;};
  api.current={setLight,setPulses,flyTo,setFloor,setSel:(id?:string)=>{selId=id;setSel(id);needs=true;},open,zoomOut,fitAll:()=>fitAll()};
  build();applyLight(light);
  // returning from the Builder ("Back to city"): start inside that building and pull back out to where the user was
  const back=worldReturn.get();
  if(back&&metas.has(back.siteId)){rig.setPose(back.inside);worldReturn.set(undefined);selId=back.siteId;setSel(back.siteId);
   if(!reducedMotion()){const fe=fadeRef.current;fe?.classList.add('on','instant');requestAnimationFrame(()=>requestAnimationFrame(()=>{fe?.classList.remove('instant','on');}));
    timers.push(window.setTimeout(()=>{if(fe){fe.style.visibility='hidden';}},WORLD_MOTION.fade+140)); /* never leave the city veiled if a transition stalls */}
   rig.setPose(back.city,{animate:true,duration:WORLD_MOTION.glide});}
  else{worldReturn.set(undefined);fitAll(false);}

  // ───────── pointer ─────────
  let down={x:0,y:0};
  const onDown=(e:PointerEvent)=>{down={x:e.clientX,y:e.clientY};};
  const onUp=(e:PointerEvent)=>{if(e.button!==0||Math.hypot(e.clientX-down.x,e.clientY-down.y)>5)return;const h=hitAt(e.clientX,e.clientY);
   if(h?.kind==='device'){setDev(h.id);return;}
   if(h){api.current!.setSel(h.id);if(level==='city'||focus!==h.id)flyTo(h.id);}else api.current!.setSel(undefined);};
  const tip=(h?:Hit,x=0,y=0)=>{const t=tipRef.current;if(!t)return;if(h?.kind!=='device'){t.style.display='none';return;}
   const b=boardRef.current,d=b.devices.find(v=>v.id===h.id);if(!d){t.style.display='none';return;}
   const rs=roleStyle(d,b),s=metas.get(h.site)?.site,z=s?.zones?.find(q=>q.id===d.zone),rack=d.rack?b.racks.find(r=>r.id===d.rack):undefined,ip=hostAddressOf(d).ip,links=b.cables.filter(c=>c.a.device===d.id||c.b.device===d.id).length;
   t.innerHTML='';const head=document.createElement('header');head.innerHTML=`<i style="background:${rs.color}"></i><b></b>`;head.querySelector('b')!.textContent=d.name;t.appendChild(head);
   const line=(k:string,v:string)=>{const p=document.createElement('p');p.innerHTML='<span></span><em></em>';p.querySelector('span')!.textContent=k;p.querySelector('em')!.textContent=v;t.appendChild(p);};
   line('Role',ROLE_STYLE[h.place.role]?.label??rs.label);if(d.modelKey||d.reference){let m=String(d.modelKey??d.reference);try{m=deviceModelLabel(d);}catch{/* keep the key */}line('Model',m);} /* v41: the real model name, not the internal key */
   line('Place',[z?.name,rack?`${rack.name} U${d.unit}`:''].filter(Boolean).join(' · ')||s?.name||'—');line('Address',ip??mgmtAddress(d)??'—');line('Links',`${links} cable${links===1?'':'s'} · power ${d.power?'on':'off'}`);
   const f=document.createElement('small');f.textContent='Click for details · double-click to open in the Network Builder';t.appendChild(f);
   const r=el.getBoundingClientRect();t.style.display='';t.style.transform=`translate(${Math.min(x-r.left+16,r.width-260).toFixed(0)}px,${Math.min(y-r.top+16,r.height-150).toFixed(0)}px)`;};
  let lastHover=0;const onMove=(e:PointerEvent)=>{if(e.buttons||rig.active){tip();return;}const now=performance.now();if(now-lastHover<50)return;lastHover=now;const h=hitAt(e.clientX,e.clientY);
   const sid=h?.kind==='site'?h.id:h?.site,did=h?.kind==='device'?h.id:undefined;
   if(sid!==hoverSite||did!==hoverDev){hoverSite=sid;hoverDev=did;needs=true;renderer.domElement.style.cursor=h?'pointer':'';}
   tip(h,e.clientX,e.clientY);};
  const onLeave=()=>{tip();if(hoverSite||hoverDev){hoverSite=hoverDev=undefined;needs=true;}};
  const onDbl=(e:MouseEvent)=>{const h=hitAt(e.clientX,e.clientY);if(h)open(h.kind==='device'?h.site:h.id,h.kind==='device'?h.id:undefined);else if(selId)open(selId);};
  const onKey=(e:KeyboardEvent)=>{if(e.key==='Enter'){const id=focus&&level!=='city'?focus:selId;if(id){e.preventDefault();open(id);}}else if(e.key==='Escape'){e.preventDefault();if(level!=='city')zoomOut();else api.current!.setSel(undefined);}};
  const cv=renderer.domElement;cv.addEventListener('pointerdown',onDown);cv.addEventListener('pointerup',onUp);cv.addEventListener('pointermove',onMove);cv.addEventListener('pointerleave',onLeave);cv.addEventListener('dblclick',onDbl);cv.addEventListener('keydown',onKey);for(const ev of ['pointerdown','wheel','keydown','pointermove'] as const)cv.addEventListener(ev,poke,{passive:true});
  const resize=()=>{const r=el.getBoundingClientRect();renderer.setSize(Math.max(1,r.width),Math.max(1,r.height),false);renderer.domElement.style.width='100%';renderer.domElement.style.height='100%';cam.aspect=Math.max(1,r.width)/Math.max(1,r.height);cam.updateProjectionMatrix();needs=true;};
  const ro=new ResizeObserver(resize);ro.observe(el);resize();

  // ───────── drag a device tag across a boundary to move it to another building ─────────
  let drag:{id:string;name:string;from:string;x:number;y:number;on:boolean}|undefined,dragDone=false;
  const onWinMove=(e:PointerEvent)=>{if(!drag)return;if(!drag.on&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6)return;drag.on=true;tip();
   const g=ghostRef.current,r=el.getBoundingClientRect();const h=hitAt(e.clientX,e.clientY),sid=h?.kind==='site'?h.id:h?.site;dragTarget=sid;
   if(g){const to=sid?metas.get(sid)?.site.name:undefined;g.style.display='';g.textContent=to&&sid!==drag.from?`Move ${drag.name} → ${to}`:sid===drag.from?`${drag.name} · already here`:`Drop on a building to move ${drag.name}`;g.classList.toggle('ok',Boolean(sid&&sid!==drag.from));g.style.transform=`translate(${(e.clientX-r.left+14).toFixed(0)}px,${(e.clientY-r.top+14).toFixed(0)}px)`;}
   needs=true;};
  const onWinUp=()=>{if(!drag)return;const dd=drag;drag=undefined;if(ghostRef.current)ghostRef.current.style.display='none';const to=dragTarget;dragTarget=undefined;needs=true;if(!dd.on)return;dragDone=true;
   if(to&&to!==dd.from){const r=moveDeviceToSite(boardRef.current,dd.id,to);if(r.message)propsRef.current.onChange(r.board,r.message);}};
  window.addEventListener('pointermove',onWinMove);window.addEventListener('pointerup',onWinUp);
  /** Hover card: what is in this building (role counts + the first devices). */
  const card=(key?:string,ax=0,ay=0)=>{const c=cardRef.current;if(!c)return;if(!key){c.style.display='none';cardKey='';return;}
   if(key!==cardKey){cardKey=key;const b=boardRef.current;let g:SiteGroupSummary|undefined;
    if(key==='__outside')g=groupSummary(b,outsideDevices(b),{id:key,name:'Outside any building',kind:'Street cabinets · ISP gear · not yet placed',color:'#64748b'});else{const st=b.sites?.find(x=>x.id===key);if(st)g=siteSummary3d(b,st);}
    if(!g){c.style.display='none';return;}c.innerHTML='';c.style.setProperty('--site',g.color);
    const h=document.createElement('header');h.innerHTML='<i></i><div><b></b><small></small></div>';h.querySelector('b')!.textContent=g.name;h.querySelector('small')!.textContent=`${g.kind} · ${plural(g.count,'device')}`;c.appendChild(h);
    const roles=document.createElement('div');roles.className='roles';for(const r of g.roles){const sp=document.createElement('span');sp.innerHTML='<i></i>';(sp.firstChild as HTMLElement).style.background=r.color;sp.append(`${r.n} ${r.label}`);roles.appendChild(sp);}c.appendChild(roles);
    const ul=document.createElement('ul');for(const x of g.sample){const li=document.createElement('li');li.innerHTML='<i></i>';(li.firstChild as HTMLElement).style.background=ROLE_STYLE[x.role].color;li.append(x.name);ul.appendChild(li);}if(g.more){const li=document.createElement('li');li.className='more';li.textContent=`+ ${g.more} more`;ul.appendChild(li);}c.appendChild(ul);
    const f=document.createElement('footer');f.textContent=key==='__outside'?'Open a device and choose a Site to move it into a building':'Click to fly in · double-click to open in the Network Builder';c.appendChild(f);}
   const r=el.getBoundingClientRect();c.style.display='';c.style.transform=`translate(${Math.max(8,Math.min(ax-120,r.width-268)).toFixed(0)}px,${Math.max(8,Math.min(ay+8,r.height-230)).toFixed(0)}px)`;};

  // ───────── frame loop: rig → reveal per site (damped) → layers → labels ─────────
  let raf=0,frames=0,fpsT=performance.now(),last=performance.now();const v=new T.Vector3(),tmp=new T.Vector3();
  const discs=()=>[...metas.values()].map(m=>({id:m.site.id,cx:m.center.x,cz:m.center.z,radius:m.radius}));
  let discCache=discs(),shown=0,curZone:string|undefined,shadowDirty=true,camMoved=0;
  const loop=(now:number)=>{raf=requestAnimationFrame(loop);const dt=Math.min(.1,(now-last)/1000);last=now;
   if(rig.update(dt)){needs=true;shadowDirty=true;camMoved=now;}else if(shadowDirty&&now-camMoved>140){shadowDirty=false;fitShadow();} /* shadows re-fit once the view settles */
   {const idle=window.__worldPulseIdleMs??30000;if(pulsesOn&&pulseMesh&&!reducedMotion()&&now-lastInput<idle&&!document.hidden){if(now-lastPulse>33){lastPulse=now;placePulses(now/1000);needs=true;}}}
   const red=reducedMotion();let moving=false;
   // goals: distance-driven reveal; a hovered/selected building peeks (x-ray) even from afar
   const reveals=new Map<string,number>();
   for(const [id,m] of metas){let g=revealFor(cam.position.distanceTo(m.center),m.radius);if(id===hoverSite)g=Math.max(g,.42);if(id===selId)g=Math.max(g,.3);if(id===entering)g=1;m.goal=g;
    const nr=damp(m.reveal,g,dt,.16,red);if(nr!==m.reveal){m.reveal=nr;moving=true;}reveals.set(id,Math.max(m.reveal,m.goal));}
   const keep=interiorBudget(reveals,4);
   shown=0;
   for(const [id,m] of metas){const mix=layerMix(m.reveal);
    {const on=id===hoverSite||id===hoverLab||id===selId||id===dragTarget?1:0,nh=damp(m.hl,on,dt,WORLD_MOTION.emphasis,red);if(nh!==m.hl){m.hl=nh;moving=true;}{const k=1-.82*mix.interior;m.ring.opacity=(.78+.22*m.hl)*k;m.glowMat.opacity=(.1+.22*m.hl)*k;}}
    for(const mt of m.shell){const o=mix.walls;if(Math.abs((mt.opacity??1)-o)>1e-3){mt.opacity=o;mt.depthWrite=o>.97;}}
    m.roof.objs.forEach((o,i)=>{o.visible=mix.roof>.01;o.position.y=m.roof.y0[i]+mix.roofLift*Math.max(2,m.top*.25);});
    for(const mt of m.roof.mats){mt.opacity=mix.roof;mt.depthWrite=mix.roof>.97;}
    const want=keep.has(id)&&mix.interior>.005;
    if(want&&!m.interior)m.interior=buildInterior(m);
    const it=m.interior;if(it){it.group.visible=want;if(want){for(const q of it.mats)q.m.opacity=q.base*mix.interior;it.group.position.y=-(1-mix.interior)*.5;shown+=it.count;}}}
   // focus + level (hysteresis)
   if(moving||needs)discCache=discCache.length===metas.size?discCache:discs();
   const t=rig.target;let f=focusSite({x:t.x,z:t.z},discCache);if(!f){let br=.06;for(const [id,m] of metas)if(m.reveal>br){br=m.reveal;f=id;}}
   const fr=f?metas.get(f)!.reveal:0,lv=f?levelFor(fr,f===focus?level:'city'):'city';
   if(lv!==level||f!==focus){level=lv;focus=f;setZs({level:lv,site:lv==='city'?undefined:f});const it=f?metas.get(f)?.interior:undefined;setFloorUi(lv!=='city'&&it&&it.nf>1?{site:f!,nf:it.nf,floor:it.floor}:undefined);}
   {let zn:string|undefined;const fm=focus?metas.get(focus):undefined;if(fm&&level==='building'){zn=zoneAt(fm.site,t.x/S-fm.site.x,t.z/S-fm.site.y,fm.interior?.floor??1);}if(zn!==curZone){curZone=zn;setZone(zn);}}
   window.__worldZoom={zone:curZone,level,site:focus,reveal:+fr.toFixed(3),interiors:[...metas].filter(([,m])=>m.interior?.group.visible).map(([id])=>id),devicesShown:shown,hover:hoverDev,entering};
   if(moving)needs=true;
   const cont=(window as unknown as {__world3dContinuous?:boolean}).__world3dContinuous;
   {const fm=focus?metas.get(focus):undefined,mi=fm?layerMix(fm.reveal).interior:0;const want=mi*(light==='day'?.7:1.6);if(fm&&Math.abs(room.intensity-want)>1e-3){room.position.set(fm.center.x,(fm.interior?.floor??1)*FLOOR_H-.6,fm.center.z);room.distance=Math.max(30,fm.radius*2.2);}room.intensity=want;}
   window.__worldArt={light,shadows:renderer.shadowMap.enabled,pulses:Boolean(pulsesOn&&pulseMesh&&!reducedMotion()&&now-lastInput<(window.__worldPulseIdleMs??30000)),streetlights:streetCount,renders,windows:winMats.length};
   if(!needs&&!cont)return;needs=false;renderer.render(scene,cam);frames++;renders++;
   const r=renderer.domElement.getBoundingClientRect();
   {const placed:{x:number;y:number;w:number;h:number}[]=[];
    const order=[...labelEls.keys()].sort((x,y)=>{const pr=(id:string)=>id===selId?1e9:id===hoverSite?1e8:metas.get(id)!.site.w*metas.get(id)!.site.h;return pr(y)-pr(x);});
    for(const id of order){const lab=labelEls.get(id)!,m=metas.get(id)!;v.copy(m.center).setY(m.top*(1-layerMix(m.reveal).roofLift*.4)+3).project(cam);
     const vis=v.z<1&&v.x>-1.05&&v.x<1.05&&v.y>-1.05&&v.y<1.05&&!(id===focus&&level==='building'); /* inside: the breadcrumb names the building */if(!vis){lab.style.display='none';continue;}
     const sx=(v.x+1)/2*r.width,sy=(1-v.y)/2*r.height,w=(lab.dataset.w?Number(lab.dataset.w):(lab.dataset.w=String(lab.offsetWidth||120),lab.offsetWidth||120)),h=24;
     const bx={x:sx-w/2,y:sy-h,w,h},clash=placed.some(o=>bx.x<o.x+o.w+4&&o.x<bx.x+bx.w+4&&bx.y<o.y+o.h+2&&o.y<bx.y+bx.h+2);
     const pin=id===selId||id===hoverSite;
     if(clash&&!pin){lab.style.display='none';continue;}
     placed.push(bx);lab.style.display='';lab.style.transform=`translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) translate(-50%,-100%)`;lab.classList.toggle('sel',id===selId);lab.classList.toggle('hl',m.hl>.5);
     // LOD: far = pin with name + count badge, mid/near = full plate (kind + "N devices")
     const far=cam.position.distanceTo(m.center)>Math.max(m.radius*9,homeDist*1.35); /* full plates at the default city zoom; compact only once you zoom further out */if(lab.classList.contains('far')!==far){lab.classList.toggle('far',far);delete lab.dataset.w;}}
    if(outsideEl){v.copy(outsidePos).project(cam);const ok=v.z<1&&Math.abs(v.x)<1.05&&Math.abs(v.y)<1.05;outsideEl.style.display=ok?'':'none';if(ok)outsideEl.style.transform=`translate(${((v.x+1)/2*r.width).toFixed(1)}px,${((1-v.y)/2*r.height).toFixed(1)}px) translate(-50%,-100%)`;}
    // WAN labels: the arc midpoint, else above its apex, else further along the arc — hidden only if every spot is covered by a plate (adjacent sites after Tidy city)
    for(const w of wanEls){let shown=false;if(level!=='building')for(const q of [w.p,...w.alts]){v.copy(q).project(cam);const sx=(v.x+1)/2*r.width,sy=(1-v.y)/2*r.height;if(!(v.z<1&&Math.abs(v.x)<1&&Math.abs(v.y)<1))continue;if(placed.some(o=>sx>o.x-14&&sx<o.x+o.w+14&&sy>o.y-6&&sy<o.y+o.h+14))continue;w.el.style.display='';w.el.style.transform=`translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) translate(-50%,-50%)`;placed.push({x:sx-50,y:sy-9,w:100,h:18});shown=true;break;}if(!shown)w.el.style.display='none';}
    {const key=drag?.on?undefined:hoverLab??(hoverSite&&!(hoverSite===focus&&level==='building')?hoverSite:undefined);const le=key==='__outside'?outsideEl:key?labelEls.get(key):undefined;if(key&&le&&le.style.display!=='none'){const lr=le.getBoundingClientRect(),hr=el.getBoundingClientRect();card(key,lr.left-hr.left+lr.width/2,lr.bottom-hr.top);}else card();}
    // room tags of the focused building
    for(const [id,m] of metas){const it=m.interior;if(!it)continue;const a=id===focus&&it.group.visible?layerMix(m.reveal).labels:0;
     for(const q of it.rooms){if(a<.02||q.floor!==it.floor){q.el.style.display='none';continue;}tmp.copy(q.p).project(cam);if(tmp.z>=1||Math.abs(tmp.x)>1.02||Math.abs(tmp.y)>1.02){q.el.style.display='none';continue;}
      q.el.style.display='';q.el.style.opacity=a.toFixed(2);q.el.style.transform=`translate(${((tmp.x+1)/2*r.width).toFixed(1)}px,${((1-tmp.y)/2*r.height).toFixed(1)}px) translate(-50%,-50%)`;}
     const taken:{x:number;y:number;w:number}[]=[];
     for(const q of it.pins){if(a<.02||q.place.floor!==it.floor){q.el.style.display='none';continue;}tmp.copy(q.p);tmp.y+=it.group.position.y;tmp.project(cam);if(tmp.z>=1||Math.abs(tmp.x)>1.02||Math.abs(tmp.y)>1.02){q.el.style.display='none';continue;}
      const sx=(tmp.x+1)/2*r.width,sy=(1-tmp.y)/2*r.height,w=q.el.dataset.w?Number(q.el.dataset.w):(q.el.style.display='',q.el.dataset.w=String(q.el.offsetWidth||90),q.el.offsetWidth||90);
      if(q.place.id!==hoverDev&&taken.some(o=>Math.abs(o.x-sx)<(o.w+w)/2+2&&Math.abs(o.y-sy)<18)){q.el.style.display='none';continue;}taken.push({x:sx,y:sy,w});
      q.el.style.display='';q.el.style.opacity=a.toFixed(2);q.el.classList.toggle('hov',q.place.id===hoverDev);q.el.style.transform=`translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) translate(-50%,-100%)`;}}}
   if(now-fpsT>1000){window.__world3d={fps:Math.round(frames*1000/(now-fpsT)),drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles};frames=0;fpsT=now;}};
  raf=requestAnimationFrame(loop);
  rebuild.current=()=>{build();applyLight(light);discCache=discs();needs=true;};fit.current=()=>{fitAll();needs=true;};
  return ()=>{cancelAnimationFrame(raf);ro.disconnect();rig.dispose();timers.forEach(x=>clearTimeout(x));window.removeEventListener('pointermove',onWinMove);window.removeEventListener('pointerup',onWinUp);wanEls.forEach(w=>w.el.remove());outsideEl?.remove();
   cv.removeEventListener('pointerdown',onDown);cv.removeEventListener('pointerup',onUp);cv.removeEventListener('pointermove',onMove);cv.removeEventListener('pointerleave',onLeave);cv.removeEventListener('dblclick',onDbl);cv.removeEventListener('keydown',onKey);
   for(const m of metas.values()){m.interior?.rooms.forEach(r=>r.el.remove());m.interior?.pins.forEach(r=>r.el.remove());}
   disposeTree(root);disposables.forEach(x=>x.dispose());labelEls.forEach(e=>e.remove());renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove();rebuild.current=undefined;fit.current=undefined;window.__worldZoom=undefined;};
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 const rebuild=useRef<(()=>void)|undefined>(undefined),fit=useRef<(()=>void)|undefined>(undefined);
 const firstBoard=useRef(true);
 useEffect(()=>{if(firstBoard.current){firstBoard.current=false;return;}rebuild.current?.();},[p.board]);

 const site=p.board.sites?.find(s=>s.id===sel),d=dev?p.board.devices.find(x=>x.id===dev):undefined;
 if(fallback)return <div className="w3d w3d-fallback"><p>3D needs WebGL, which is unavailable here. The 2D world map has the same information.</p></div>;
 const empty=!(p.board.sites??[]).length;
 const addFirst=(k:SiteKind)=>{const r=addSite(p.board,k,{});const tpl=r.site,spot=freeSpot(p.board,tpl.w,tpl.h);const b=addSite(p.board,k,{x:spot.x,y:spot.y}).board;p.onChange(b,`Added ${tpl.name}`);setTimeout(()=>fit.current?.(),60);};
 const focusSiteObj=zs.site?p.board.sites?.find(s=>s.id===zs.site):undefined,target=focusSiteObj??site;
 const short=(n:string)=>n.length>22?n.slice(0,21)+'…':n;
 const devSite=d?p.board.sites?.find(s=>s.id===d.site):undefined;
 return <div className="w3d" ref={host} data-zoom={zs.level} data-light={lightUi}>
  {empty&&<EmptyWorld deviceCount={p.board.devices.length} onAdd={addFirst} onAuto={()=>{const b=autoAssignSites(p.board);p.onChange(b,`Auto-assigned devices into ${b.sites?.length??0} sites`);setTimeout(()=>fit.current?.(),60);}}/>}
  <div className="w3d-labels" ref={labelsRef}/>
  <div className="w3d-tools">
   <nav className="w3d-crumbs" aria-label="Zoom level">
    <button className={zs.level==='city'?'on':''} aria-current={zs.level==='city'?'location':undefined} onClick={()=>{api.current?.setSel(undefined);fit.current?.();}} title="Fit the whole city">World</button>
    {target&&<><span aria-hidden>›</span><button className={zs.level!=='city'&&!(zone&&zs.level==='building')?'on':''} aria-current={zs.level!=='city'&&!(zone&&zs.level==='building')?'location':undefined} onClick={()=>api.current?.flyTo(target.id)} title={`Cutaway of ${target.name}`}><i className="w3d-crumb-dot" style={{background:target.color??SITE_STYLE[target.kind].color}}/>{short(target.name)}</button></>}
    {target&&crumbTrail(target,zone,zs.level).length>2&&<><span aria-hidden>›</span><button className="on" aria-current="location" title={`You are in ${zone}`}>{zone}</button></>}
    {focusSiteObj&&zs.level!=='city'&&<em className={`w3d-lvl lvl-${zs.level}`}>{LEVEL_LABEL[zs.level]}</em>}
   </nav>
   {target&&<button className="wv-primary w3d-open" onClick={()=>api.current?.open(target.id)} title="Glide into the building and open its devices in the Network Builder (double-click or Enter)">Open in Network Builder</button>}
   {zs.level!=='city'&&<button onClick={()=>api.current?.zoomOut()} title="Zoom back out (Esc)">Zoom out</button>}
   {floorUi&&floorUi.site===zs.site&&<div className="w3d-floors" role="radiogroup" aria-label="Cutaway floor">{Array.from({length:floorUi.nf},(_,i)=>i+1).map(f=><button key={f} role="radio" aria-checked={f===floorUi.floor} className={f===floorUi.floor?'on':''} onClick={()=>api.current?.setFloor(floorUi.site,f)} title={`Cut the building at ${f===1?'the ground floor':`floor ${f}`}`}>{f===1?'G':f}</button>)}<small>Floor</small></div>}
  </div>
  <div className="w3d-light" role="radiogroup" aria-label="Lighting">{LIGHT_MODES.map(m=><button key={m} role="radio" aria-checked={lightUi===m} className={lightUi===m?'on':''} onClick={()=>api.current?.setLight(m)} title={`${LIGHTING[m].label} lighting`}>{LIGHTING[m].label}</button>)}
   <button className={`w3d-pulse${pulseUi?' on':''}`} aria-pressed={pulseUi} onClick={()=>api.current?.setPulses(!pulseUi)} title="Animated data pulses along WAN links (pause automatically when you stop interacting; off with reduced motion)">Data pulses</button></div>
  <div className="w3d-devtip" ref={tipRef} role="tooltip" style={{display:'none'}}/>
  <div className="w3d-sitecard" ref={cardRef} role="tooltip" style={{display:'none'}}/>
  <div className="w3d-drag" ref={ghostRef} aria-live="polite" style={{display:'none'}}/>
  {d&&<aside className="wv-callout w3d-callout"><div className="wv-devcard"><header><span className="wv-role" style={{background:roleStyle(d,p.board).color}}/><div><b>{d.name}</b><small>{roleStyle(d,p.board).label} · {devSite?.name??'Outside any building'}</small></div></header>
   <label className="w3d-sitepick"><span>Site</span><select aria-label={`Site of ${d.name}`} value={d.site&&devSite?d.site:''} onChange={e=>{const r=moveDeviceToSite(p.board,d.id,e.target.value||null);if(r.message)p.onChange(r.board,r.message);}}>
    {(p.board.sites??[]).map(s=><option key={s.id} value={s.id}>{s.name} · {SITE_STYLE[s.kind].label}</option>)}<option value="">Outside any building</option></select></label>
   <p className="w3d-sitehint">Or drag its tag onto another building.</p></div><footer><button onClick={()=>setDev(undefined)}>Close</button><button className="wv-primary" onClick={()=>{if(devSite)api.current?.open(devSite.id,d.id);else p.onOpenDevice(d.id);}}>Open in Network Builder</button></footer></aside>}
  <div className="w3d-hint">{zs.level==='city'?'Scroll toward a building to look inside · drag to orbit · right-drag to pan · double-click opens it in the Network Builder':'Hover a device for a summary · Enter or double-click opens the Network Builder · Esc zooms out'}</div>
  <div className="w3d-xfade" ref={fadeRef} aria-hidden/>
 </div>;
}
export type {Device};
