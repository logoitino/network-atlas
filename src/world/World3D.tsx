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
import {onTheme} from '../ui/theme.ts';
import {useEffect,useRef,useState} from 'react';
import * as T from 'three';
import {avenueTrees,bounce,detailItems,falloff,glazing,mechanicalUnit,roomPlane} from './worldGraphics.ts';
import type {Cable,Device,Site,SiteKind} from '../board.ts';
import {linkDetail} from '../hardware.ts';
import {portTitle} from '../portNames.ts';
import {deviceRole,roleStyle,ROLE_STYLE} from '../roles.ts';
import {hostAddressOf} from '../net/engine.ts';
import {deviceModelLabel} from '../references.ts';
/** a network device's management address: its first configured interface / SVI address */
const mgmtAddress=(d:{net?:{ifaces?:Record<string,unknown>;svis?:Record<string,unknown>}}):string|undefined=>[...Object.values(d.net?.svis??{}),...Object.values(d.net?.ifaces??{})].map(x=>(x as {ip?:string}).ip).find(v=>typeof v==='string'&&/^\d+\.\d+\.\d+\.\d+$/.test(v));
import {CameraRig,framingDistance,type CameraPose} from '../motion/camera.ts';
import {reducedMotion} from '../motion/index.ts';
import {arcApex,fitBoxDistance,LIGHTING,LIGHT_MODES,crossings,facadeTextures,hash01,pulsePhases,chosenLight,saveLight,savedLight,streetlights,surfaceTexture,type Facade,type LightMode} from './cityArt.ts';
import {withViewTransition} from '../motion/viewTransition.ts';
import {registerTourHost,type TourResult} from './tour.ts';
import {placeExterior} from '../places/exterior.ts';
import {roomVlans} from '../places/rooms.ts';
import {LineSegments2} from 'three/addons/lines/LineSegments2.js';
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js';
import {Line2} from 'three/addons/lines/Line2.js';
import {LineGeometry} from 'three/addons/lines/LineGeometry.js';
import {LineMaterial} from 'three/addons/lines/LineMaterial.js';
import {arcTag,boxEdges,houseEdges,onHlChange,readHl,type HlStyle,type V3,type WanTag} from './hlTokens.ts';
import {interSiteCables as interSite} from './sites.ts';
import {SITE_STYLE,ZONE_STYLE,cityPlan,devicesIn,interSiteCables,zoneGroup} from './sites.ts';
import {EmptyWorld,type WorldViewProps} from './WorldView.tsx';
import {outlineHull,edgePoint,groupSummary,moveDeviceToSite,outsideDevices,plural,siteSummary3d,wanLinks,type SiteGroupSummary} from './grouping.ts';
import {addSite,autoAssignSites,deleteSite,freeSpot} from './sites.ts';
import {attachFloorPlan,compressFloorImage,floorPlanBounds} from './floorplan.ts';
import {visibleOutsideDevices} from './siteFrames.ts';
import {WORLD_MOTION,worldEase,zoneAt,cityFitDistance,crumbTrail,damp,defaultFloor,pinDevices,focusSite,furnishSite,interiorBudget,layerMix,levelFor,revealFor,siteShellHeight,worldReturn,type DevPlace,type ZoomLevel} from './zoom.ts';

const S=0.1; // site units → metres
const FLOOR_H=3.6;
type Pin={el:HTMLDivElement;p:T.Vector3;place:DevPlace};
type Interior={group:T.Group;floors:Map<number,T.Group>;floor:number;nf:number;mats:{m:T.Material;base:number}[];dev:{mesh:T.InstancedMesh;places:DevPlace[]}[];rooms:{el:HTMLDivElement;p:T.Vector3;floor:number}[];pins:Pin[];count:number};
/** v50: what the hover card must never cover */
const CARD_AVOID='.viewcube,.ws-panel,.ws-float,.ws-inspector,.ws-tray,.ws-rail,.dock-inspector,.guide-panel,.w3d-light,.w3d-crumbs,.w3d-addbar,.w3d-tools-pop,.w3d-devtip,.w3d-nosites,.wv-tabs,.wv-callout,.wv-card,.wv-fp-panel';
type SiteMeta={/** v50: meshes of the building shell (cast shadows only while solid) */shellMeshes:T.Object3D[];castOn?:boolean;/** v49: silhouette edges (footprint + roof edge) and their screen-space outline */sil:[V3,V3][];silLine?:LineSegments2;silMat?:LineMaterial;ring:T.MeshBasicMaterial;glowMat:T.MeshBasicMaterial;hl:number;count:number;site:Site;shell:T.Material[];roof:{objs:T.Object3D[];mats:T.Material[];y0:number[]};center:T.Vector3;radius:number;top:number;box:T.Box3;interior?:Interior;reveal:number;goal:number};
export type World3DStats={fps:number;drawCalls:number;triangles:number};
export type WorldArtStats={light:LightMode;shadows:boolean;pulses:boolean;streetlights:number;renders:number;windows:number};
export type WorldZoomStats={tour?:{kind:string;ids:string[];arrived:boolean};zone?:string;level:ZoomLevel;site?:string;reveal:number;interiors:string[];devicesShown:number;hover?:string;entering?:string};
declare global{interface Window{/** v49 QA hook: what the highlight draws right now */__worldHl?:{style:HlStyle;building:{id:string;opacity:number;width:number}[];device?:{id?:string;width:number};wan:{selected?:string;hover?:string;width?:number};tags?:string[]};/** last label pass: every placed (visible) label box, for overlap checks */__worldLabels?:{placed:number;boxes:number[][]};__world3d?:World3DStats;__worldZoom?:WorldZoomStats;__worldArt?:WorldArtStats;/** tests: idle time before data pulses pause (ms) */__worldPulseIdleMs?:number}}

const softwareGL=()=>{try{const c=document.createElement('canvas'),g=c.getContext('webgl2')??c.getContext('webgl');const i=g?.getExtension('WEBGL_debug_renderer_info');const r=i&&g?String(g.getParameter(i.UNMASKED_RENDERER_WEBGL)):'';return /swiftshader|llvmpipe|software/i.test(r);}catch{return false;}};

/** Terrain with a street + lot grid (60 m blocks, 15 m lots), tiled across the ground so the city can grow anywhere. */
function groundTexture():T.CanvasTexture{
 // A quiet drafting grid behind the model, not a second set of competing dark streets.
 const c=document.createElement('canvas');c.width=c.height=256;const g=c.getContext('2d')!;
 g.fillStyle='#d7e2df';g.fillRect(0,0,256,256);g.fillStyle='#cbd9d6';g.fillRect(0,0,256,9);g.fillRect(0,0,9,256);
 g.fillStyle='#e6eeec';for(let i=0;i<256;i+=64){g.fillRect(0,i,256,1);g.fillRect(i,0,1,256);}
 const t=new T.CanvasTexture(c);t.wrapS=t.wrapT=T.RepeatWrapping;t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;return t;
}
const LEVEL_LABEL:Record<ZoomLevel,string>={city:'City',site:'Cutaway',building:'Inside'};

export default function World3D(p:WorldViewProps&{showUnassigned?:boolean;onEditFloorPlan?:(siteId:string,floor?:number)=>void}){
 const cardRef=useRef<HTMLDivElement>(null),ghostRef=useRef<HTMLDivElement>(null);
 const [zone,setZone]=useState<string>();
 const [addKind,setAddKind]=useState<SiteKind>('home');
 const [selWan,setSelWan]=useState<{key:string;siteA:string;siteB:string;colorA:string;colorB:string;label:string;fibre:boolean;tagLabel:string;cables:Cable[]}|null>(null);
 const [toolsPop,setToolsPop]=useState(false);
 const toolsPopRef=useRef<HTMLDivElement>(null);
 const mapFileRef=useRef<HTMLInputElement>(null);
 useEffect(()=>{if(!toolsPop)return;const off=(e:PointerEvent)=>{if(!toolsPopRef.current?.contains(e.target as Node))setToolsPop(false);};const esc=(e:KeyboardEvent)=>{if(e.key==='Escape')setToolsPop(false);};window.addEventListener('pointerdown',off);window.addEventListener('keydown',esc);return()=>{window.removeEventListener('pointerdown',off);window.removeEventListener('keydown',esc);};},[toolsPop]);
 const clearArcRef=useRef<()=>void>(()=>{});
 const showUnassignedRef=useRef(Boolean(p.showUnassigned));showUnassignedRef.current=Boolean(p.showUnassigned);
 const host=useRef<HTMLDivElement>(null),labelsRef=useRef<HTMLDivElement>(null),tipRef=useRef<HTMLDivElement>(null),fadeRef=useRef<HTMLDivElement>(null);
 const [fallback,setFallback]=useState(false);
 const [sel,setSel]=useState<string>();
 const [dev,setDev]=useState<string|undefined>(p.selectedDevice);
 const [zs,setZs]=useState<{level:ZoomLevel;site?:string}>({level:'city'});
 const [floorUi,setFloorUi]=useState<{site:string;nf:number;floor:number}>();
 const [tourOn,setTourOn]=useState(false);
 const [lightUi,setLightUi]=useState<LightMode>(()=>savedLight()),[pulseUi,setPulseUi]=useState(()=>!reducedMotion());
 const [tagsUi,setTagsUi]=useState(()=>{try{const v=localStorage.getItem('atlas.world.wanTags');return v?v==='1':localStorage.getItem('network-atlas-cable-mode')==='vlan';}catch{return false;}});
 const selDevRef=useRef<string|undefined>(undefined);
 const api=useRef<{setTags:(on:boolean)=>void;setLight:(m:LightMode)=>void;setPulses:(on:boolean)=>void;flyTo:(id:string,close?:boolean)=>void;focusDevice:(id:string)=>void;setFloor:(id:string,f:number)=>void;setSel:(id?:string)=>void;open:(id:string,device?:string)=>void;zoomOut:()=>void;fitAll:()=>void}|undefined>(undefined);
 const boardRef=useRef(p.board);boardRef.current=p.board;
 const propsRef=useRef(p);propsRef.current=p;
 useEffect(()=>{if(p.selectedDevice)setDev(p.selectedDevice);},[p.selectedDevice]);
 selDevRef.current=dev; /* the 3D loop draws its silhouette */

 useEffect(()=>{
  const el=host.current;if(!el)return;
  let renderer:T.WebGLRenderer;const sw=softwareGL();
  try{renderer=new T.WebGLRenderer({antialias:!sw,powerPreference:'high-performance'});}catch{setFallback(true);return;}
  renderer.setPixelRatio(sw?1:Math.min(window.devicePixelRatio,2));renderer.outputColorSpace=T.SRGBColorSpace;
  // crisp soft shadows, re-rendered only when the view settles or the scene/lighting changes (not every frame)
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false;
  renderer.domElement.className='w3d-canvas';renderer.domElement.setAttribute('aria-label','3D city: scroll toward a building to look inside; Enter opens the focused site in the Network Builder');el.prepend(renderer.domElement);
  const scene=new T.Scene();scene.background=new T.Color('#eef2f1');scene.fog=new T.Fog('#eef2f1',900,2600);
  (window as unknown as {__worldScene?:T.Scene}).__worldScene=scene; // QA hook: browser checks inspect what draws a line
  const cam=new T.PerspectiveCamera(42,1,1,6000);cam.position.set(-60,140,220);
  const hemi=new T.HemisphereLight('#ffffff','#b9c4b0',1.6);scene.add(hemi);const sun=new T.DirectionalLight('#fff6e6',1.6);sun.position.set(-300,600,400);sun.castShadow=true;sun.shadow.mapSize.set(sw?1024:2048,sw?1024:2048);sun.shadow.bias=-.0006;sun.shadow.normalBias=.4;sun.shadow.radius=3;scene.add(sun);scene.add(sun.target);
  const fenceMat=new T.MeshBasicMaterial({color:'#7b8790',transparent:true,opacity:.22,side:T.DoubleSide,depthWrite:false});let streetCount=0;
  const pulses:{curve:T.QuadraticBezierCurve3;n:number;seed:number}[]=[];let pulseMesh:T.InstancedMesh|undefined;
  const pv=new T.Vector3(),pmx=new T.Matrix4(),pq=new T.Quaternion();
  const placePulses=(t:number)=>{if(!pulseMesh)return;let i=0;for(const x of pulses){const sz=Math.max(1.1,x.curve.v0.distanceTo(x.curve.v2)*.011);for(const ph of pulsePhases(x.n,t,.18,x.seed)){x.curve.getPoint(ph,pv);const fade=Math.sin(Math.PI*ph);pulseMesh.setMatrixAt(i++,pmx.compose(pv,pq,new T.Vector3(1,1,1).multiplyScalar(sz*(.55+.45*fade))));}}pulseMesh.instanceMatrix.needsUpdate=true;};
  let pulsesOn=!reducedMotion(),lastInput=performance.now(),lastPulse=0;const poke=()=>{lastInput=performance.now();autoFit=false;};let autoFit=true,worldReturnActive=false,relayoutUntil=0; /* the opening shot re-fits on resize until the user moves the camera */
  const room=new T.PointLight('#ffd9a8',0,60,1.6);scene.add(room); // soft warm interior light over the building you zoom into
  let light:LightMode=savedLight(),renders=0;const finishes:T.MeshLambertMaterial[]=[],winMats:T.MeshLambertMaterial[]=[],glowMats:{m:T.MeshBasicMaterial;base:number;k:'arc'|'pool'|'head'}[]=[];
  /* v50: the shadow frustum is a pure function of the pose — radius in 25 % steps, centre snapped to a grid an eighth of that
     wide — re-fitted the moment that key changes, moving or not. A frame drawn mid-pan therefore has exactly the shadows of
     the same pose at rest (the old fit happened only after the camera settled, so shadows were stale and blotchy in motion). */
  let shadowKey='';
  const shadowFit=()=>{const pr=rig.getPose().radius,r=Math.min(900,40*Math.pow(1.25,Math.max(0,Math.ceil(Math.log(Math.max(40,pr*1.6)/40)/Math.log(1.25))))),g=r/8,t=rig.target;
   return {r,cx:Math.round(t.x/g)*g,cz:Math.round(t.z/g)*g,key:`${light}|${r.toFixed(1)}|${Math.round(t.x/g)}|${Math.round(t.z/g)}`};};
  const fitShadow=(force=true)=>{const f=shadowFit();if(!force&&f.key===shadowKey)return;shadowKey=f.key;const r=f.r,L=LIGHTING[light],dir=(light==='day'?new T.Vector3(-.78,.94,-.16):new T.Vector3(...L.sunDir)).normalize(),t=new T.Vector3(f.cx,0,f.cz);
   sun.target.position.copy(t);sun.position.copy(t).addScaledVector(dir,r*2.2);const c=sun.shadow.camera;c.left=-r;c.right=r;c.top=r;c.bottom=-r;c.near=1;c.far=r*5;c.updateProjectionMatrix();
   /* v50: the bias follows the shadow texel size, so a wide frustum never leaves acne stripes on flat, plain floors */const texel=2*r/sun.shadow.mapSize.x;sun.shadow.normalBias=Math.max(.4,texel*1.5);sun.shadow.bias=-.0004;renderer.shadowMap.needsUpdate=true;};
  const applyLight=(m:LightMode)=>{light=m;const L=LIGHTING[m],fill=bounce[m];(scene.background as T.Color).set(fill.haze);(scene.fog as T.Fog).color.set(fill.haze);hemi.color.set(fill.sky);hemi.groundColor.set(fill.ground);hemi.intensity=fill.power;sun.color.set(L.sun);sun.intensity=L.sunI;
   for(const finish of finishes)finish.lightMapIntensity=Math.PI*fill.inside;
   for(const w of winMats)w.emissiveIntensity=L.windows;for(const g of glowMats){g.m.opacity=g.k==='arc'?Math.min(1,g.base*L.arcs):g.k==='pool'?g.base*L.street:Math.min(1,.15+g.base*L.street);g.m.visible=g.k!=='pool'||L.street>0;}
   renderer.toneMappingExposure=L.exposure;fitShadow();needs=true;};
  let needs=true;
  // v49 highlight tokens (Settings ▸ Highlights): colour, width, opacity — screen-space lines so the width is the same in px at every zoom
  let hl:HlStyle=readHl();const curHl=()=>hl;const hlMats=new Set<LineMaterial>();
  const hlLineMat=(color:string,px:number)=>{const m=new LineMaterial({color,linewidth:px,transparent:true,opacity:0,depthTest:false,depthWrite:false,worldUnits:false});const r=el.getBoundingClientRect();m.resolution.set(Math.max(1,r.width),Math.max(1,r.height));hlMats.add(m);return m;};
  const disposables:{dispose():void}[]=[];const track=<X extends {dispose():void}>(x:X)=>{disposables.push(x);return x;};
  const hvac=mechanicalUnit();track(hvac.t);track(hvac.geo);
  // A constant irradiance sample: unlike a white emissive term it preserves every instance's role colour.
  const interiorFill=track(new T.DataTexture(new Uint8Array([255,249,241,255]),1,1));interiorFill.needsUpdate=true;
  const soft=track(falloff()),footprint=track(falloff(true)),terrain=track(groundTexture());
  const fCache=new Map<Facade,{map:T.CanvasTexture;glow:T.CanvasTexture}>(),sCache=new Map<string,T.CanvasTexture>();
  const facadeSet=(k:Facade)=>{let f=fCache.get(k);if(!f){f=k==='glass'?glazing():facadeTextures(k);track(f.map);track(f.glow);fCache.set(k,f);}return f;};
  const surf=(k:Parameters<typeof surfaceTexture>[0])=>{let t=sCache.get(k);if(!t){t=track(surfaceTexture(k));sCache.set(k,t);}return t;};
  const unitBox=track(new T.BoxGeometry(1,1,1)),unitDisc=track(new T.CylinderGeometry(.5,.5,1,20));
  const root=new T.Group();scene.add(root);
  const metas=new Map<string,SiteMeta>();const pickables:T.Object3D[]=[];
  const labelEls=new Map<string,HTMLDivElement>();
  const wanEls:{el:HTMLDivElement;p:T.Vector3;alts:T.Vector3[]}[]=[];let homeDist=0;const outsidePlaces=new Map<string,DevPlace>();let outsideEl:HTMLDivElement|undefined;const outsidePos=new T.Vector3();let hoverLab:string|undefined,cardKey='',dragTarget:string|undefined;
  let selId:string|undefined,hoverSite:string|undefined,hoverDev:string|undefined,level:ZoomLevel='city',focus:string|undefined,entering:string|undefined;
  const timers:number[]=[];

  const rig=new CameraRig(cam,renderer.domElement,{onChange:()=>{needs=true;},minFactor:.2,maxFactor:3.2,maxPolar:Math.PI*.47,
   pick:(x,y)=>{const h=hitAt(x,y);if(!h)return undefined;if(h.kind==='device'){const q=h.place;return new T.Box3().setFromCenterAndSize(new T.Vector3(q.x,q.y,q.z),new T.Vector3(Math.max(.3,q.w),Math.max(.3,q.h),Math.max(.3,q.d)));}return h.kind==='site'?metas.get(h.id)?.box:undefined;},
   content:()=>cityBox()});

  const box=(w:number,h:number,d:number,mat:T.Material,x:number,y:number,z:number)=>{const m=new T.Mesh(track(new T.BoxGeometry(w,h,d)),mat);m.position.set(x,y,z);return m;};
  /* v50: a fading material is transparent only while it is actually see-through; fully shown it is opaque (depth-written, no
     per-frame sort), so floors, row slabs and walls never flip order — and blotch — as the camera moves */
  const setFade=(mt:T.Material,o:number)=>{const solid=o>=.999;if(mt.transparent===solid){mt.transparent=!solid;mt.needsUpdate=true;}mt.depthWrite=solid||o>.97;mt.opacity=o;};
  const disposeTree=(o:T.Object3D)=>o.traverse(x=>{const m=x as T.Mesh;if(m.geometry&&m.geometry!==unitBox&&m.geometry!==unitDisc&&m.geometry!==hvac.geo)m.geometry.dispose();const mt=m.material as T.Material|T.Material[]|undefined;if(mt)(Array.isArray(mt)?mt:[mt]).forEach(q=>q.dispose());});
  /** Just the sites (buildings + their lots, roof height) — what the opening shot must show. */
  function sitesBox(){const ss=boardRef.current.sites??[];if(!ss.length)return new T.Box3(new T.Vector3(-60,0,-60),new T.Vector3(60,20,60));const tall=Math.max(...ss.map(s=>Math.max(1,s.floors??SITE_STYLE[s.kind].art.floors)))*FLOOR_H+4;
   return new T.Box3(new T.Vector3(Math.min(...ss.map(s=>s.x))*S,0,Math.min(...ss.map(s=>s.y))*S),new T.Vector3(Math.max(...ss.map(s=>s.x+s.w))*S,tall,Math.max(...ss.map(s=>s.y+s.h))*S));}
  function cityBox(){const b=boardRef.current,ss=b.sites??[];if(!ss.length)return new T.Box3(new T.Vector3(-100,-1,-100),new T.Vector3(100,40,100));
   const tall=Math.max(...ss.map(s=>Math.max(1,s.floors??SITE_STYLE[s.kind].art.floors)))*FLOOR_H+4;
   return new T.Box3(new T.Vector3(Math.min(...ss.map(s=>s.x))*S-20,-1,Math.min(...ss.map(s=>s.y))*S-20),new T.Vector3(Math.max(...ss.map(s=>s.x+s.w))*S+20,tall,Math.max(...ss.map(s=>s.y+s.h))*S+20));}

  // v49 WAN arc selection + VLAN/VRF overlay
  type Arc={key:string;label:string;siteA:string;siteB:string;colorA:string;colorB:string;fibre:boolean;cables:Cable[];tag:WanTag;el:HTMLDivElement;tube:T.MeshBasicMaterial;glow:T.MeshBasicMaterial;baseC:string;glowC:string;over:Line2;mat:LineMaterial;alpha:number};
  const arcs:Arc[]=[],wanPick:T.Object3D[]=[];let selArc=-1,hoverArc=-1,tagsOn=(()=>{try{const v=localStorage.getItem('atlas.world.wanTags');return v?v==='1':localStorage.getItem('network-atlas-cable-mode')==='vlan';}catch{return false;}})();
  const applyTags=()=>{for(const a of arcs){a.tube.color.set(tagsOn?a.tag.color:a.baseC);a.glow.color.set(tagsOn?a.tag.color:a.glowC);a.el.textContent=tagsOn?`${a.label} · ${a.tag.label}`:a.label;a.el.style.borderColor=tagsOn?a.tag.color:'';a.el.style.color=tagsOn?a.tag.color:'';a.el.classList.toggle('tagged',tagsOn);delete a.el.dataset.w;delete a.el.dataset.h;}needs=true;};
  const selectArc=(i:number)=>{selArc=selArc===i?-1:i;arcs.forEach((a,j)=>{a.el.setAttribute('aria-pressed',String(j===selArc));a.el.classList.toggle('sel',j===selArc);});
   if(selArc>=0&&arcs[selArc]){const a=arcs[selArc];setDev(undefined);setSelWan({key:a.key,siteA:a.siteA,siteB:a.siteB,colorA:a.colorA,colorB:a.colorB,label:a.label,fibre:a.fibre,tagLabel:a.tag.label,cables:a.cables});}else setSelWan(null);
   needs=true;};
  clearArcRef.current=()=>{if(selArc>=0)selectArc(selArc);else setSelWan(null);};
  // the selected device in the city: a silhouette (the 12 edges of its chassis), not a ring or a box around it
  const devSilMat=hlLineMat(hl.select,hl.width*1.6);const devSil=new LineSegments2(new LineSegmentsGeometry(),devSilMat);devSil.renderOrder=32;devSil.visible=false;scene.add(devSil);let devSilId:string|undefined;
  let buildGen=0,tourOutside=false;const buildDisposables:{dispose():void}[]=[];const trackBuild=<X extends {dispose():void}>(x:X)=>{buildDisposables.push(x);return x;};
  function build(){
   buildGen++;while(buildDisposables.length)buildDisposables.pop()!.dispose();
   for(const m of metas.values()){m.interior?.rooms.forEach(r=>r.el.remove());m.interior?.pins.forEach(r=>r.el.remove());}
   disposeTree(root);root.clear();metas.clear();pickables.length=0;labelEls.forEach(e=>e.remove());labelEls.clear();
   finishes.length=0;winMats.length=0;glowMats.length=0;pulses.length=0;for(const m of [...hlMats])if(m!==devSilMat)hlMats.delete(m); /* the old city's line materials go with it */
   const b=boardRef.current,sites=b.sites??[],plan=cityPlan(b);
   const B=plan.bounds;
   const gw=Math.max(B.w*S+2400,3000),gh=Math.max(B.h*S+2400,3000),gt=terrain;gt.repeat.set(gw/60,gh/60);
   const ground=new T.Mesh(new T.PlaneGeometry(gw,gh),new T.MeshLambertMaterial({map:gt}));ground.rotation.x=-Math.PI/2;ground.position.set((B.x+B.w/2)*S,-0.05,(B.y+B.h/2)*S);ground.receiveShadow=true;root.add(ground);
   // streets: asphalt with dashed centre lines, sidewalks both sides, crosswalks at junctions, streetlights
   const roadMat=new T.MeshLambertMaterial({map:surf('asphalt'),emissive:'#182739'}),walkMat=new T.MeshLambertMaterial({color:'#ffffff',map:surf('sidewalk')});
   for(const r of plan.roads){const len=Math.hypot(r.x2-r.x1,r.y2-r.y1)*S,w=r.w*S,rot=-Math.atan2(r.y2-r.y1,r.x2-r.x1),cx=(r.x1+r.x2)/2*S,cz=(r.y1+r.y2)/2*S;
    const g=new T.PlaneGeometry(len+w,w);const uv=g.attributes.uv as T.BufferAttribute;for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*(len+w)/8,uv.getY(i)*w/8);
    const m=new T.Mesh(g,roadMat);m.rotation.x=-Math.PI/2;m.rotation.z=rot;m.position.set(cx,0.01,cz);m.receiveShadow=true;root.add(m);
    const lt=surf('lane'),lane=new T.PlaneGeometry(len,1.35),u=lane.attributes.uv;for(let i=0;i<u.count;i++)u.setX(i,u.getX(i)*Math.max(1,len/6));
    const l=new T.Mesh(lane,new T.MeshLambertMaterial({map:lt,opacity:.88,transparent:true,depthWrite:false,emissiveMap:lt,emissive:'#637383'}));l.rotation.copy(m.rotation);l.position.set(cx,0.03,cz);root.add(l);
    // Keep pavement below the asphalt so adjacent streets interrupt it at crossings.
    const sw=2.4;for(const side of [-1,1]){const g2=new T.PlaneGeometry(len+w+2*sw,sw),uv2=g2.attributes.uv as T.BufferAttribute;for(let i=0;i<uv2.count;i++)uv2.setXY(i,uv2.getX(i)*(len+w+2*sw)/2.4,uv2.getY(i));
     const k=new T.Mesh(g2,walkMat);k.rotation.copy(m.rotation);const nx=Math.sin(rot),nz=Math.cos(rot);k.position.set(cx+nx*side*(w/2+sw/2),-.015,cz+nz*side*(w/2+sw/2));k.receiveShadow=true;root.add(k);}}
   {const cw=surf('crosswalk');for(const c of crossings(plan.roads)){const t2=trackBuild(cw.clone());t2.repeat.set(Math.max(1,Math.round(c.w/4)),1);t2.needsUpdate=true;
     const m=new T.Mesh(new T.PlaneGeometry(c.w,3),new T.MeshLambertMaterial({map:t2,transparent:true,depthWrite:false,opacity:.84,emissiveMap:t2,emissive:'#556272'}));m.rotation.x=-Math.PI/2;if(c.along==='z')m.rotation.z=Math.PI/2;m.position.set(c.x,0.04,c.z);root.add(m);}}
   {const sl=streetlights(plan.roads);streetCount=sl.length;if(sl.length){const metal=new T.MeshLambertMaterial({color:'#7f8a94'});
     const pole=new T.InstancedMesh(track(new T.CylinderGeometry(.08,.12,6,8)),metal,sl.length),arm=new T.InstancedMesh(track(new T.BoxGeometry(.08,.08,1.6)),metal,sl.length),
      housing=new T.InstancedMesh(track(new T.BoxGeometry(.5,.16,.9)),new T.MeshLambertMaterial({color:'#5b6670'}),sl.length);
     const headM=new T.MeshBasicMaterial({color:'#fff1c9',transparent:true,opacity:.2});glowMats.push({m:headM,base:.85,k:'head'});const head=new T.InstancedMesh(track(new T.BoxGeometry(.42,.05,.78)),headM,sl.length);
     const poolM=new T.MeshBasicMaterial({map:soft,color:'#ffd198',transparent:true,opacity:0,depthWrite:false,blending:T.AdditiveBlending});glowMats.push({m:poolM,base:.72,k:'pool'});const pool=new T.InstancedMesh(new T.PlaneGeometry(16,16),poolM,sl.length);
     const mx=new T.Matrix4(),one=new T.Vector3(1,1,1),flat=new T.Quaternion().setFromEuler(new T.Euler(-Math.PI/2,0,0));
     sl.forEach((p,i)=>{const dx=Math.sin(p.yaw),dz=Math.cos(p.yaw),q=new T.Quaternion().setFromEuler(new T.Euler(0,p.yaw,0)); /* yaw points from the pole toward the road */
      pole.setMatrixAt(i,mx.compose(new T.Vector3(p.x,3,p.z),new T.Quaternion(),one));arm.setMatrixAt(i,mx.compose(new T.Vector3(p.x+dx*.8,5.95,p.z+dz*.8),q,one));
      const hx=p.x+dx*1.55,hz=p.z+dz*1.55;housing.setMatrixAt(i,mx.compose(new T.Vector3(hx,5.9,hz),q,one));head.setMatrixAt(i,mx.compose(new T.Vector3(hx,5.8,hz),q,one));pool.setMatrixAt(i,mx.compose(new T.Vector3(hx,.06,hz),flat,new T.Vector3(1,1,1)));});
     for(const im of [pole,arm,housing,head,pool]){im.instanceMatrix.needsUpdate=true;root.add(im);}}}
   // blocks: lawns/parks with scattered trees, plazas, water
   const parkTrees=avenueTrees(plan.roads,sites).map(({x,z,size})=>new T.Matrix4().compose(new T.Vector3(x,size*1.6,z),new T.Quaternion(),new T.Vector3(size,size*1.12,size)));const grass=surf('grass');
   for(const bl of plan.blocks){let map:T.Texture|null=null;if(bl.kind==='park'){map=trackBuild(grass.clone());map.repeat.set(bl.w*S/6,bl.h*S/6);map.needsUpdate=true;}
    const m=new T.Mesh(new T.PlaneGeometry(bl.w*S,bl.h*S),new T.MeshLambertMaterial({color:bl.kind==='park'?'#ffffff':bl.kind==='water'?'#a9cfe6':'#dedbd2',map}));m.rotation.x=-Math.PI/2;m.position.set((bl.x+bl.w/2)*S,0.02,(bl.y+bl.h/2)*S);m.receiveShadow=true;root.add(m);
    if(bl.kind==='park'){const n=Math.min(40,Math.round(bl.w*bl.h*S*S/300));for(let i=0;i<n;i++){const sc=1.8+hash01(i,bl.x)*1.6;parkTrees.push(new T.Matrix4().compose(new T.Vector3((bl.x+8)*S+hash01(i,1+bl.y)*(bl.w-16)*S,sc*1.2,(bl.y+8)*S+hash01(i,2+bl.x)*(bl.h-16)*S),new T.Quaternion(),new T.Vector3(sc,sc*1.2,sc)));}}}
   const shade:T.Matrix4[]=[],trees:T.Matrix4[]=[...parkTrees],gens:T.Matrix4[]=[],cars:T.Matrix4[]=[],shrubs:T.Matrix4[]=[],fence:T.Matrix4[]=[];
   for(const s of sites){
    const st=SITE_STYLE[s.kind],color=new T.Color(s.color??st.color),floors=Math.max(1,s.floors??st.art.floors);
    const cx=(s.x+s.w/2)*S,cz=(s.y+s.h/2)*S;
    const pad=new T.Mesh(roomPlane(s.w*S,s.h*S,1.3),new T.MeshLambertMaterial({color:new T.Color(st.fill),vertexColors:true}));pad.rotation.x=-Math.PI/2;pad.position.set(cx,0.04,cz);pad.receiveShadow=true;root.add(pad);
    const ringMat=new T.MeshBasicMaterial({color,transparent:true,opacity:.8,depthWrite:false,depthTest:false}),glowMat=new T.MeshBasicMaterial({color,transparent:true,opacity:.07,depthWrite:false,depthTest:false}); /* the outline reads through walls: you always see which devices belong together */
    const groups=new Map<string,{x:number;y:number;r:number;b:number}>();
    // Union building footprint across ALL floors (and uploaded floor plans) so multi-story upper floors never clip the exterior shell.
    for(const z of s.zones??[]){if(z.kind==='yard'||(/vault/i.test(z.name)&&!z.use))continue;const g=s.kind==='enterprise'||s.kind==='campus'?zoneGroup(z):'main';const o=groups.get(g)??{x:Infinity,y:Infinity,r:-Infinity,b:-Infinity};groups.set(g,{x:Math.min(o.x,z.x),y:Math.min(o.y,z.y),r:Math.max(o.r,z.x+z.w),b:Math.max(o.b,z.y+z.h)});}
    if(!(s.kind==='enterprise'||s.kind==='campus')||groups.has('main'))for(const fp of s.floorPlans??[]){const fb=floorPlanBounds(fp),o=groups.get('main')??{x:Infinity,y:Infinity,r:-Infinity,b:-Infinity};groups.set('main',{x:Math.min(o.x,fb.x),y:Math.min(o.y,fb.y),r:Math.max(o.r,fb.x+fb.w),b:Math.max(o.b,fb.y+fb.h)});}
    if(!groups.size)groups.set('main',{x:s.w*0.1,y:s.h*0.1,r:s.w*0.9,b:s.h*0.9});
    const shell:T.Material[]=[],roof={objs:[] as T.Object3D[],mats:[] as T.Material[],y0:[] as number[]};
    const mat=(list:T.Material[],t?:T.Texture,c='#eef0f2')=>{const mt=new T.MeshLambertMaterial({color:c,map:t??null,transparent:true,opacity:1});list.push(mt);return mt;};
    const addRoof=(o:T.Object3D)=>{o.receiveShadow=true;o.userData.site=s.id;root.add(o);roof.objs.push(o);roof.y0.push(o.position.y);};
    /** Facade material: brick / siding / glass / concrete / DC panels; the glow mask lights windows warm at dusk and night. */
    const facade=(k:Facade,rx:number,ry:number)=>{const ft=facadeSet(k),map=trackBuild(ft.map.clone()),gm=trackBuild(ft.glow.clone()),span=k==='glass'?4:1;map.repeat.set(Math.round(rx)/span,ry/span);gm.repeat.copy(map.repeat);map.needsUpdate=gm.needsUpdate=true;
     const mt=new T.MeshLambertMaterial({color:'#ffffff',map,emissive:'#ffdda4',emissiveMap:gm,emissiveIntensity:LIGHTING[light].windows,transparent:true,opacity:1});shell.push(mt);winMats.push(mt);return mt;};
    const roofMat=(list:T.Material[],k:'shingle'|'solar'|'roofgravel'|undefined,rx:number,ry:number,c:string)=>{let map:T.Texture|null=null;if(k){map=trackBuild(surf(k).clone());map.repeat.set(Math.max(1,rx),Math.max(1,ry));map.needsUpdate=true;}const mt=new T.MeshLambertMaterial({color:c,map,transparent:true,opacity:1});list.push(mt);return mt;};
    // Wrap the facade at its actual bay width on the returns. No ghost windows across the open cutaway ceiling.
    const envelope=(w:number,h:number,d:number,mt:T.Material,x:number,y:number,z:number)=>{
     const body=box(w,h,d,mt,x,y,z),g=body.geometry,u=g.attributes.uv;
     for(let i=0;i<8;i++)u.setX(i,u.getX(i)*d/w);
     for(let i=8;i<16;i++)u.setXY(i,0,0); // keep top and bottom raycastable
     return body;
    };
    const units:T.Matrix4[]=[];
    let top=0;const bb=new T.Box3();const sil:[V3,V3][]=[];
    for(const g of groups.values()){
     const w=(g.r-g.x)*S,d=(g.b-g.y)*S,bx=(s.x+(g.x+g.r)/2)*S,bz=(s.y+(g.y+g.b)/2)*S;
     shade.push(new T.Matrix4().compose(new T.Vector3(bx,.065,bz),new T.Quaternion().setFromEuler(new T.Euler(-Math.PI/2,0,0)),new T.Vector3(w+Math.min(12,w*.34),d+Math.min(12,d*.34),1)));
     if(s.kind==='home'){const h=siteShellHeight(s),rh=2.9;sil.push(...houseEdges([bx-w/2,0,bz-d/2],[bx+w/2,h,bz+d/2],h+rh));const body=envelope(w,h,d,facade(hash01(s.x,s.y)>.5?'brick':'siding',Math.max(1,w/6),Math.max(1,floors)),bx,h/2,bz);body.userData.site=s.id;body.castShadow=body.receiveShadow=true;root.add(body);pickables.push(body);
      // Front entrance porch canopy + warm front door framing (fades cleanly with the exterior shell)
      const porch=box(Math.min(w*.28,2.8),.14,1.1,mat(shell,undefined,'#e2ddd5'),bx,2.35,bz+d/2+.5);porch.castShadow=true;root.add(porch);
      root.add(box(1.1,2.1,.12,mat(shell,undefined,'#7c4a32'),bx,1.05,bz+d/2+.05));
      const roofM=new T.Mesh(track(new T.ConeGeometry(Math.hypot(w,d)/2*1.02,rh,4,1)),roofMat(roof.mats,'shingle',5,3,'#ffe3d3'));roofM.castShadow=true;
      // chimney + a row of solar panels on the sunny slope
      {const ch=box(.9,2.2,.9,roofMat(roof.mats,undefined,1,1,'#8a4b3a'),bx+w*.22,h+rh*.68,bz-d*.12);ch.castShadow=true;addRoof(ch);
       const sp=new T.Mesh(track(new T.BoxGeometry(Math.min(w*.32,6),.08,Math.min(d*.21,2.6))),roofMat(roof.mats,'solar',3,1,'#ffffff'));sp.rotation.x=Math.atan2(rh,d*.51);sp.position.set(bx,h+rh*.45+.09,bz+d*.28);addRoof(sp);}roofM.rotation.y=Math.PI/4;roofM.scale.set(w/Math.hypot(w,d)*1.41,1,d/Math.hypot(w,d)*1.41);roofM.position.set(bx,h+rh*0.5,bz);addRoof(roofM);pickables.push(roofM);
      top=Math.max(top,h+rh);bb.expandByPoint(new T.Vector3(bx-w/2,0,bz-d/2)).expandByPoint(new T.Vector3(bx+w/2,h+rh,bz+d/2));continue;}
     if(s.kind==='datacenter'){const h=siteShellHeight(s);sil.push(...boxEdges([bx-w/2,0,bz-d/2],[bx+w/2,h+.2,bz+d/2]));const body=envelope(w,h,d,facade('dc',Math.max(1,w/10),Math.max(1,Math.round(h/9))),bx,h/2,bz);body.userData.site=s.id;body.castShadow=body.receiveShadow=true;root.add(body);pickables.push(body);
      addRoof(box(w-.4,.2,d-.4,roofMat(roof.mats,'roofgravel',w/8,d/8,'#ffffff'),bx,h+.1,bz));
      // Full 4-side steel roof parapet rim + exterior fiber demarc entry box
      addRoof(box(w+.3,.45,.32,roofMat(roof.mats,undefined,1,1,'#334155'),bx,h+.35,bz-d/2));
      addRoof(box(w+.3,.45,.32,roofMat(roof.mats,undefined,1,1,'#334155'),bx,h+.35,bz+d/2));
      addRoof(box(.32,.45,d+.3,roofMat(roof.mats,undefined,1,1,'#334155'),bx-w/2,h+.35,bz));
      addRoof(box(.32,.45,d+.3,roofMat(roof.mats,undefined,1,1,'#334155'),bx+w/2,h+.35,bz));
      root.add(box(1.4,1.2,.45,mat(shell,undefined,'#475569'),bx-w*.35,.6,bz+d/2+.22));
      // cooling towers along the long side
      for(let i=0;i<Math.max(2,Math.floor(w/26));i++){const ct=new T.Mesh(track(new T.CylinderGeometry(2.4,3,5,14)),roofMat(roof.mats,undefined,1,1,'#c3cad0'));ct.position.set(bx-w/2+8+i*26,h+2.6,bz+d/2-5);ct.castShadow=true;addRoof(ct);
       const fan=new T.Mesh(track(new T.CylinderGeometry(2.1,2.1,.2,14)),roofMat(roof.mats,undefined,1,1,'#3c464e'));fan.position.set(ct.position.x,h+5.2,ct.position.z);addRoof(fan);}
      const nx=Math.max(2,Math.floor(w/14)),nz=Math.max(2,Math.floor(d/18));for(let i=0;i<nx;i++)for(let j=0;j<nz;j++)units.push(new T.Matrix4().compose(new T.Vector3(bx-w/2+w*(i+0.5)/nx,h+1,bz-d/2+d*(j+0.5)/nz),new T.Quaternion(),new T.Vector3(6,2,4)));
      top=Math.max(top,h+2);bb.expandByPoint(new T.Vector3(bx-w/2,0,bz-d/2)).expandByPoint(new T.Vector3(bx+w/2,h,bz+d/2));continue;}
     const h=floors*FLOOR_H;const fk:Facade=s.theme==='bank'||s.theme==='hospital'?'concrete':s.kind==='commercial'||s.kind==='enterprise'?'glass':'concrete';
     if(s.theme)placeExterior(s,{bx,bz,w,d,h,shell:(c,t)=>mat(shell,t,c),roof:c=>roofMat(roof.mats,undefined,1,1,c),track:trackBuild,add:(m,part)=>{if(part==='roof'){addRoof(m);return;}m.userData.site=s.id;root.add(m);}});
     sil.push(...boxEdges([bx-w/2-.3,0,bz-d/2-.3],[bx+w/2+.3,h+.6,bz+d/2+.3]));const body=envelope(w,h,d,facade(fk,Math.max(1,w/8),floors),bx,h/2,bz);body.userData.site=s.id;body.castShadow=body.receiveShadow=true;root.add(body);pickables.push(body);
     addRoof(box(w+0.6,0.6,d+0.6,roofMat(roof.mats,'roofgravel',w/8,d/8,s.kind==='commercial'?'#cfd8e3':'#ffffff'),bx,h+0.3,bz));
     if((s.kind==='commercial'||s.kind==='enterprise')&&!s.theme){const core=box(w*0.3,2.4,d*0.3,roofMat(roof.mats,undefined,1,1,'#b9c8d9'),bx,h+1.6,bz);core.castShadow=true;addRoof(core);
      const canopy=box(Math.min(w*.38,6.5),.22,1.9,mat(shell,undefined,'#334155'),bx,3.1,bz+d/2+.9);canopy.castShadow=true;root.add(canopy);
      const ant=new T.Mesh(track(new T.CylinderGeometry(.08,.14,7,6)),roofMat(roof.mats,undefined,1,1,'#55606a'));ant.position.set(bx+w*.1,h+6,bz);addRoof(ant);
      const bcn=new T.Mesh(track(new T.SphereGeometry(.26,10,8)),roofMat(roof.mats,undefined,1,1,'#ef4444'));bcn.position.set(bx+w*.1,h+9.6,bz);addRoof(bcn);
      for(let i=0;i<Math.max(2,Math.floor(w/12));i++)units.push(new T.Matrix4().compose(new T.Vector3(bx-w/2+4+i*12,h+1.2,bz+d*.3),new T.Quaternion(),new T.Vector3(2.6,1.4,2)));}
     if(s.kind!=='commercial'&&s.kind!=='enterprise')for(let i=0;i<Math.max(1,Math.floor(w/10));i++)units.push(new T.Matrix4().compose(new T.Vector3(bx-w/2+4+i*10,h+1,bz-d/4),new T.Quaternion(),new T.Vector3(3,1.4,2.2)));
     if(s.kind==='isp'){const mx=(s.x+s.w*0.8)*S,mz=(s.y+s.h*0.82)*S;
      const mast=new T.Mesh(track(new T.CylinderGeometry(0.25,0.9,36,4)),mat(shell,undefined,'#5b6670'));mast.position.set(mx,18,mz);root.add(mast);
      // Twin directional microwave backhaul drums with mounting arms + top red aviation beacon on the ISP POP tower
      for(const [dy,dx] of [[27,1.0],[31,-1.0]] as const){
       root.add(box(Math.abs(dx),.16,.16,mat(shell,undefined,'#5b6670'),mx+dx/2,dy,mz));
       const dish=new T.Mesh(track(new T.CylinderGeometry(1.05,1.05,.45,12)),mat(shell,undefined,'#e2e8f0'));dish.rotation.z=Math.PI/2;dish.position.set(mx+dx,dy,mz);root.add(dish);}
      const tip=new T.Mesh(track(new T.SphereGeometry(.42,10,8)),mat(shell,undefined,'#ef4444'));tip.position.set(mx,36.4,mz);root.add(tip);}
     top=Math.max(top,h+2);bb.expandByPoint(new T.Vector3(bx-w/2,0,bz-d/2)).expandByPoint(new T.Vector3(bx+w/2,h,bz+d/2));
    }
    if(units.length){const im=new T.InstancedMesh(hvac.geo,mat(roof.mats,hvac.t,'#ffffff'),units.length);units.forEach((m,i)=>im.setMatrixAt(i,m));im.instanceMatrix.needsUpdate=true;im.castShadow=true;addRoof(im);}
    if(!bb.isEmpty()){for(let i=0,n=Math.min(18,Math.max(2,Math.round((bb.max.x-bb.min.x)/4)));i<n;i++){if(Math.abs((i+.5)/n-.5)*(bb.max.x-bb.min.x)<1.1)continue;const sc=.6+hash01(i,s.x)*.5;shrubs.push(new T.Matrix4().compose(new T.Vector3(bb.min.x+.8+(bb.max.x-bb.min.x-1.6)*(i+.5)/n,sc*.6,bb.max.z+1.1),new T.Quaternion(),new T.Vector3(sc,sc*.8,sc)));}}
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
    {const cx0=(v:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,v));
     /* gear that has no room yet sits on a staging strip outside the building in the plan; the outline still hugs the building itself —
        otherwise its hull curls round the corner to reach that strip (v46 QA: "grey WAN run around DC-East's corner") */
     /* + the building's own corners: devices filling only part of a hall made a partial hull that poked out of the walls at
        DC-East's corner (traced v46: the "grey WAN run" was this outline tube + halo) — the outline now rings the whole building */
     const corners=[{x:bb.min.x,y:bb.min.z},{x:bb.max.x,y:bb.min.z},{x:bb.max.x,y:bb.max.z},{x:bb.min.x,y:bb.max.z}];
     const pts=count?[...corners,...furnishSite(b,s).devices.map(d=>({x:cx0(d.x,bb.min.x,bb.max.x),y:cx0(d.z,bb.min.z,bb.max.z)}))]:[{x:bb.min.x,y:bb.min.z},{x:bb.max.x,y:bb.min.z},{x:bb.max.x,y:bb.max.z},{x:bb.min.x,y:bb.max.z}];
     const pad=Math.max(2.2,Math.min(9,radius*.12)),hull=outlineHull(pts,pad),th=Math.max(.22,radius*.012);
     if(hull.length>2){const curve=new T.CatmullRomCurve3(hull.map(q=>new T.Vector3(q.x,.32,q.y)),true,'centripetal');
      const line=new T.Mesh(new T.TubeGeometry(curve,Math.min(400,hull.length*4),th,6,true),ringMat);line.renderOrder=12;line.userData.outline=s.id;root.add(line);
      const halo=new T.Mesh(new T.TubeGeometry(curve,Math.min(400,hull.length*4),th*2.6,6,true),glowMat);halo.renderOrder=11;root.add(halo);
      const sh=new T.Shape(hull.map(q=>new T.Vector2(q.x,-q.y)));const fill=new T.Mesh(new T.ShapeGeometry(sh),new T.MeshBasicMaterial({color,transparent:true,opacity:.09,depthWrite:false}));fill.rotation.x=-Math.PI/2;fill.position.y=.07;root.add(fill);}}
    const silGeo=new LineSegmentsGeometry().setPositions(sil.flatMap(([a,c])=>[...a,...c]));const silMat=hlLineMat(curHl().color,curHl().width*2.2);const silLine=new LineSegments2(silGeo,silMat);silLine.renderOrder=30;silLine.visible=false;silLine.userData.silhouette=s.id;root.add(silLine);
    metas.set(s.id,{shellMeshes:[],sil,silLine,silMat,ring:ringMat,glowMat,hl:0,count,site:s,shell,roof,center:bb.getCenter(new T.Vector3()).setY(Math.min(top*.3,4)),radius,top,box:bb,reveal:0,goal:0});
    const lab=document.createElement('div');lab.className='w3d-label';lab.innerHTML=`<i style="background:${s.color??st.color}"></i><b></b><span class="k"></span><small><span class="n"></span><span class="u"></span></small><em></em>`;lab.dataset.site=s.id;lab.style.setProperty('--site',s.color??st.color);
    lab.querySelector('b')!.textContent=s.name;lab.querySelector('.k')!.textContent=st.label;lab.querySelector('.n')!.textContent=String(count);lab.querySelector('.u')!.textContent=count===1?'\u00a0device':'\u00a0devices';lab.setAttribute('aria-label',`${s.name} · ${plural(count,'device')}`);lab.dataset.outline=`Outline of the ${plural(count,'device')} in ${s.name}`;
    lab.onpointerenter=()=>{hoverLab=s.id;needs=true;};lab.onpointerleave=()=>{hoverLab=undefined;needs=true;};
    const hl=propsRef.current.health?.(s.id);(lab.querySelector('em') as HTMLElement).style.background=hl==='bad'?'#dc2626':hl==='warn'?'#d97706':hl==='ok'?'#17a35f':'#b6c2c8';
    lab.title=[`${s.name} · ${st.label}`,...(propsRef.current.healthDetail?.(s.id)??[]).slice(0,3).map(x=>'• '+x)].join('\n');lab.onclick=()=>{api.current?.setSel(s.id);api.current?.flyTo(s.id);};lab.ondblclick=()=>api.current?.open(s.id);labelsRef.current?.appendChild(lab);labelEls.set(s.id,lab);
   }
   const inst=(geo:T.BufferGeometry,mt:T.Material,list:T.Matrix4[])=>{if(!list.length)return;const im=new T.InstancedMesh(geo,mt,list.length);list.forEach((m,i)=>im.setMatrixAt(i,m));im.instanceMatrix.needsUpdate=true;root.add(im);return im;};
   // One batch per contact profile: soft grounding even when a model is smaller than a shadow texel.
   const contact=(map:T.Texture,opacity:number)=>new T.MeshBasicMaterial({map,color:'#152e3b',transparent:true,opacity,depthWrite:false});
   inst(new T.PlaneGeometry(),contact(footprint,.38),shade);
   const flat=new T.Quaternion().setFromEuler(new T.Euler(-Math.PI/2,0,0));
   inst(new T.PlaneGeometry(),contact(soft,.53),trees.map(m=>{const p=new T.Vector3().setFromMatrixPosition(m),r=new T.Vector3().setFromMatrixScale(m).x*3.8;return new T.Matrix4().compose(p.setY(.072),flat,new T.Vector3(r,r,1));}));
   {const fol=inst(new T.DodecahedronGeometry(1,0),new T.MeshLambertMaterial({flatShading:true}),trees);if(fol){fol.castShadow=true;trees.forEach((m,i)=>fol.setColorAt(i,new T.Color().setHSL(.32+hash01(i,4)*.087,.30,.16+hash01(i,6)*.14)));}
    const trunks=trees.map(m=>{const p=new T.Vector3().setFromMatrixPosition(m),sc=new T.Vector3().setFromMatrixScale(m);return new T.Matrix4().compose(new T.Vector3(p.x,p.y-sc.y*.9,p.z),new T.Quaternion(),new T.Vector3(.25,sc.y*.9,.25));});
    const tr=inst(track(new T.CylinderGeometry(.5,.6,2,5)),new T.MeshLambertMaterial({color:'#7a5a3e'}),trunks);if(tr)tr.castShadow=true;
    const sh=inst(track(new T.IcosahedronGeometry(1,0)),new T.MeshLambertMaterial({color:'#5f8f4a',flatShading:true}),shrubs);if(sh)sh.castShadow=true;
    // security fence around data centers / ISP POPs: posts + see-through mesh panels
    const posts=inst(track(new T.BoxGeometry(.12,2.4,.12)),new T.MeshLambertMaterial({color:'#6b7680'}),fence);void posts;}
   inst(new T.BoxGeometry(1,1,1),new T.MeshLambertMaterial({color:'#a8b0b6'}),gens);
   const carMesh=inst(new T.BoxGeometry(1,1,1),new T.MeshLambertMaterial({color:'#ffffff'}),cars);if(carMesh){const pal=['#6b8bbd','#d1d5db','#b45a5a','#3f4c58'].map(c=>new T.Color(c));cars.forEach((_,i)=>carMesh.setColorAt(i,pal[i%4]));}
   wanEls.forEach(w=>w.el.remove());wanEls.length=0;
   arcs.length=0;wanPick.length=0;const isc=interSite(b);
   for(const e of wanLinks(b)){const A=metas.get(e.a),Bm=metas.get(e.b);if(!A||!Bm)continue;
    // arcs leave each building at its boundary (not its roof), so the separation between networks stays readable
    // v46: arcs attach to each BUILDING's facade (its box, not the larger lot) at a third of its height — the old ground-level
    // ends on the lot edge left a dark run along DC-East's frontage ("grey WAN curling round the corner")
    const bR=(m:SiteMeta)=>({x:m.box.min.x,y:m.box.min.z,w:m.box.max.x-m.box.min.x,h:m.box.max.z-m.box.min.z}),ra=bR(A),rb=bR(Bm);
    const pa=edgePoint(ra,rb.x+rb.w/2,rb.y+rb.h/2,.2),pb=edgePoint(rb,ra.x+ra.w/2,ra.y+ra.h/2,.2),ha=Math.max(2,Math.min(A.box.max.y*.35,10)),hb=Math.max(2,Math.min(Bm.box.max.y*.35,10));
    const a3=new T.Vector3(pa.x,ha,pa.y),c3=new T.Vector3(pb.x,hb,pb.y),dist=a3.distanceTo(c3);
    const obst=[...metas.values()].filter(x=>x!==A&&x!==Bm).map(x=>({min:[x.box.min.x,x.box.min.y,x.box.min.z] as [number,number,number],max:[x.box.max.x,x.box.max.y+(x.top-x.box.max.y>0?x.top-x.box.max.y:0),x.box.max.z] as [number,number,number]}));
    const mid=a3.clone().add(c3).multiplyScalar(.5).setY(arcApex([a3.x,a3.y,a3.z],[c3.x,c3.y,c3.z],obst,Math.max(6,dist*.18)));
    const curve=new T.QuadraticBezierCurve3(a3,mid,c3);
    const baseC=e.fibre?'#eab308':'#0369a1',glowC=e.fibre?'#fde047':'#38bdf8',tubeMat=new T.MeshBasicMaterial({color:baseC});root.add(new T.Mesh(new T.TubeGeometry(curve,40,Math.max(.35,dist*.0022),6),tubeMat));
    const gm=new T.MeshBasicMaterial({color:glowC,transparent:true,opacity:.18,depthWrite:false,blending:T.AdditiveBlending});glowMats.push({m:gm,base:.18,k:'arc'});const glowMesh=new T.Mesh(new T.TubeGeometry(curve,40,Math.max(.35,dist*.0022)*3.2,8),gm);root.add(glowMesh);
    /* v49: picking (the glow tube is the generous hit area) + the selected-arc overlay: a thicker translucent line along the same curve */
    const key=[e.a,e.b].sort().join('|'),cs=isc.filter(x=>[x.from,x.to].sort().join('|')===key).map(x=>x.cable),tag:WanTag=arcTag(b,cs);glowMesh.userData.wan=arcs.length;wanPick.push(glowMesh);
    const lg=new LineGeometry().setPositions(curve.getPoints(64).flatMap(q=>[q.x,q.y,q.z])),lm=hlLineMat(hl.wan,hl.width*4),over=new Line2(lg,lm);over.renderOrder=31;over.visible=false;root.add(over);
    pulses.push({curve,n:e.n,seed:pulses.length});
    for(const q of [a3,c3]){const dot=new T.Mesh(new T.SphereGeometry(Math.max(.6,dist*.003),14,10),new T.MeshBasicMaterial({color:e.fibre?'#eab308':'#0369a1'}));dot.position.copy(q);root.add(dot);} /* a small termination on the facade */
    const w=document.createElement('div');w.className='w3d-wan'+(e.fibre?' fibre':'');w.textContent=e.label;w.title=`${A.site.name} ↔ ${Bm.site.name}: ${e.label}`;w.setAttribute('role','button');w.setAttribute('aria-pressed','false');w.dataset.wan=key;
    {const idx=arcs.length;w.onclick=()=>selectArc(idx);w.onpointerenter=()=>{hoverArc=idx;needs=true;};w.onpointerleave=()=>{if(hoverArc===idx)hoverArc=-1;needs=true;};}
    arcs.push({key,label:e.label,siteA:A.site.name,siteB:Bm.site.name,colorA:A.site.color??SITE_STYLE[A.site.kind].color,colorB:Bm.site.color??SITE_STYLE[Bm.site.kind].color,fibre:e.fibre,cables:cs,tag,el:w,tube:tubeMat,glow:gm,baseC,glowC,over,mat:lm,alpha:0});labelsRef.current?.appendChild(w);wanEls.push({el:w,p:curve.getPoint(.5),alts:[curve.getPoint(.5).add(new T.Vector3(0,Math.max(4,dist*.07),0)),curve.getPoint(.36),curve.getPoint(.64),curve.getPoint(.25),curve.getPoint(.75)]});}
   // v50: see-through walls / roofs always draw after the interior they cover (a fixed order, not a per-frame distance sort)
   {const shellMats=new Set<T.Material>();for(const m of metas.values()){for(const x of m.shell)shellMats.add(x);for(const x of m.roof.mats)shellMats.add(x);}
    const owner=new Map<T.Material,SiteMeta>();for(const m of metas.values())for(const x of m.shell)owner.set(x,m);
    root.traverse(o=>{const ms=(o as T.Mesh).material;if(!ms)return;const list=Array.isArray(ms)?ms:[ms];if(list.some(x=>shellMats.has(x)))o.renderOrder=6;const w=list.map(x=>owner.get(x)).find(Boolean);if(w&&o.castShadow)w.shellMeshes.push(o);});}
   // data pulses travelling along every WAN arc (one instanced mesh for the whole city)
   pulseMesh=undefined;{const total=pulses.reduce((a,x)=>a+Math.min(4,Math.max(1,x.n)),0);if(total){const pm=new T.MeshBasicMaterial({color:'#ffffff',transparent:true,opacity:.95,depthWrite:false,blending:T.AdditiveBlending});
    pulseMesh=new T.InstancedMesh(track(new T.SphereGeometry(1,10,8)),pm,total);pulseMesh.frustumCulled=false;root.add(pulseMesh);placePulses(0);}}
   // devices outside every building: hidden by default unless "Show unassigned" is ticked (or an active guided tour frames them)
   outsideEl?.remove();outsideEl=undefined;outsidePlaces.clear();const out=visibleOutsideDevices(b,showUnassignedRef.current||tourOutside),OUT_MAX=400;
   if(out.length){const cb=cityBox(),ox=cb.min.x+6,oz=cb.max.z+8,cols=Math.min(out.length>60?20:10,out.length),rows=Math.ceil(Math.min(out.length,OUT_MAX)/cols),pw=cols*2.4+4,pd=rows*2.4+4;
    const padO=new T.Mesh(new T.PlaneGeometry(pw,pd),new T.MeshBasicMaterial({color:'#94a3b8',transparent:true,opacity:.18,depthWrite:false}));padO.rotation.x=-Math.PI/2;padO.position.set(ox+pw/2,.05,oz+pd/2);root.add(padO);
    const edge=new T.LineSegments(new T.EdgesGeometry(new T.PlaneGeometry(pw,pd)),new T.LineDashedMaterial({color:'#64748b',dashSize:1.2,gapSize:.8}));edge.rotation.x=-Math.PI/2;edge.position.copy(padO.position).setY(.08);edge.computeLineDistances();root.add(edge);
    const im=new T.InstancedMesh(unitBox,new T.MeshLambertMaterial({color:'#ffffff'}),Math.min(OUT_MAX,out.length));const mx=new T.Matrix4(),qq=new T.Quaternion();
    out.slice(0,OUT_MAX).forEach((d,i)=>{outsidePlaces.set(d.id,{id:d.id,role:deviceRole(d,b),x:ox+3.2+(i%cols)*2.4,y:.75,z:oz+3.2+Math.floor(i/cols)*2.4,w:1.1,h:1.5,d:.7,shape:'box',floor:1});im.setMatrixAt(i,mx.compose(new T.Vector3(ox+3.2+(i%cols)*2.4,.75,oz+3.2+Math.floor(i/cols)*2.4),qq,new T.Vector3(1.1,1.5,.7)));im.setColorAt(i,new T.Color(roleStyle(d,b).color));});im.instanceMatrix.needsUpdate=true;root.add(im);
    const e=document.createElement('div');e.className='w3d-label w3d-outside';e.innerHTML='<i></i><b>Outside any building</b><small><span class="n"></span><span class="u"></span></small>';e.querySelector('.n')!.textContent=String(out.length);e.querySelector('.u')!.textContent=out.length===1?'\u00a0device':'\u00a0devices';
    e.setAttribute('aria-label',`Outside any building · ${plural(out.length,'device')}`);e.title='Outline of the devices that are in no building: street cabinets, ISP gear, anything not yet placed. Open a device and pick a Site to move it into one.';
    e.onpointerenter=()=>{hoverLab='__outside';needs=true;};e.onpointerleave=()=>{hoverLab=undefined;needs=true;};labelsRef.current?.appendChild(e);outsideEl=e;outsidePos.set(ox+pw/2,3,oz+pd/2);}
   rig.setBounds(cityBox());
  }

  /** Interior floor finish: warm wood in homes, tile in kitchens/baths/closets, carpet in offices, raised floor in data halls. */
  const floorKind=(sk:string,zk:string,name:string):'wood'|'tile'|'carpet'|'raised'|undefined=>{if(sk==='datacenter'&&(zk==='row'||zk==='cage'||zk==='hall'||zk==='mmr'||zk==='noc'))return 'raised';if(/kitchen|bath|laundry/i.test(name)||zk==='closet'||zk==='mdf'||zk==='idf')return 'tile';if(sk==='home')return 'wood';if(zk==='office'||zk==='noc'||zk==='room')return 'carpet';if(zk==='lobby')return 'tile';return undefined;};
  /** Rooms, furniture, racks, trays and devices of one site: built the first time the site is approached. */
  function buildInterior(m:SiteMeta):Interior{
   const b=boardRef.current,s=m.site,group=new T.Group(),mats:Interior['mats']=[],floors=new Map<number,T.Group>();
   // Baked fill follows the material's albedo (including wood grain) instead of a centre hotspot.
   const indoor=(mt:T.MeshLambertMaterial)=>{mt.lightMap=interiorFill;mt.lightMapIntensity=Math.PI*bounce[light].inside;finishes.push(mt);return mt;};
   const mt=<M extends T.Material>(x:M,base=1)=>{x.transparent=true;x.opacity=0;mats.push({m:x,base});return x;};
   const nf=Math.max(1,s.floors??1);const fg=(f:number)=>{let g=floors.get(f);if(!g){g=new T.Group();g.userData.floor=f;floors.set(f,g);group.add(g);}return g;};
   const rv=s.theme?roomVlans(b,s):new Map<string,{id:number;name:string;color:string}>(); /* v76: a place's rooms carry the colour of their VLAN */
   for(const z of s.zones??[]){if(z.kind==='yard')continue;const f=z.floor??1,yb=(f-1)*FLOOR_H,zs=ZONE_STYLE[z.kind];
    const hasFp=Boolean(s.floorPlans?.some(q=>q.floor===f&&q.visible!==false));
    const fk=floorKind(s.kind,z.kind,z.name),fmap=fk?trackBuild(surf(fk).clone()):null;if(fmap){const tile=fk==='wood'?2:fk==='raised'?1.2:fk==='tile'?1.2:3;fmap.repeat.set(Math.max(1,z.w*S/tile),Math.max(1,z.h*S/tile));fmap.needsUpdate=true;}
    const pl=new T.Mesh(roomPlane(Math.max(.2,z.w*S-0.2),Math.max(.2,z.h*S-0.2)),mt(indoor(new T.MeshLambertMaterial({color:fmap?'#ffffff':zs.fill,map:fmap,vertexColors:true,side:T.DoubleSide,depthWrite:!hasFp})),hasFp?.52:1));pl.receiveShadow=true;pl.rotation.x=-Math.PI/2;pl.position.set((s.x+z.x+z.w/2)*S,yb+0.1,(s.y+z.y+z.h/2)*S);fg(f).add(pl);
    {const v=rv.get(z.id);if(v){const bm=mt(new T.MeshBasicMaterial({color:v.color})),cx=pl.position.x,cz=pl.position.z,w=z.w*S-.5,d=z.h*S-.5;for(const [bw,bd,dx,dz] of [[w,.28,0,-d/2],[w,.28,0,d/2],[.28,d,-w/2,0],[.28,d,w/2,0]] as const){const q=new T.Mesh(unitBox,bm);q.scale.set(bw,.05,bd);q.position.set(cx+dx,yb+.15,cz+dz);fg(f).add(q);}}}
    if(zs.network){const edge=new T.LineSegments(new T.EdgesGeometry(new T.PlaneGeometry(z.w*S,z.h*S)),mt(new T.LineBasicMaterial({color:zs.stroke})));edge.rotation.x=-Math.PI/2;edge.position.set(pl.position.x,yb+0.13,pl.position.z);fg(f).add(edge);}}
   for(let f=2;f<=nf;f++){
    const fz=(s.zones??[]).filter(z=>z.kind!=='yard'&&(z.floor??1)===f),fp=(s.floorPlans??[]).find(q=>q.floor===f);
    let sx0=m.box.min.x+.2,sx1=m.box.max.x-.2,sz0=m.box.min.z+.2,sz1=m.box.max.z-.2;
    if(fz.length||fp){sx0=Infinity;sx1=-Infinity;sz0=Infinity;sz1=-Infinity;
     for(const z of fz){sx0=Math.min(sx0,(s.x+z.x)*S);sx1=Math.max(sx1,(s.x+z.x+z.w)*S);sz0=Math.min(sz0,(s.y+z.y)*S);sz1=Math.max(sz1,(s.y+z.y+z.h)*S);}
     if(fp){const fb=floorPlanBounds(fp);sx0=Math.min(sx0,(s.x+fb.x)*S);sx1=Math.max(sx1,(s.x+fb.x+fb.w)*S);sz0=Math.min(sz0,(s.y+fb.y)*S);sz1=Math.max(sz1,(s.y+fb.y+fb.h)*S);}}
    const slab=new T.Mesh(new T.BoxGeometry(Math.max(1,sx1-sx0),.12,Math.max(1,sz1-sz0)),mt(new T.MeshLambertMaterial({color:'#e4e8ec'})));slab.position.set((sx0+sx1)/2,(f-1)*FLOOR_H,(sz0+sz1)/2);fg(f).add(slab);}
   // Uploaded compressed floor-plan backdrops rendered crisply (anisotropic filtering + architectural framing border) on their 3D floor slabs
   const gen=buildGen;const maxAniso=Math.min(8,renderer.capabilities.getMaxAnisotropy?.()??4);
   for(const fp of s.floorPlans??[]){if(fp.visible===false)continue;const fb=floorPlanBounds(fp),yb=(fp.floor-1)*FLOOR_H;
    const img=new Image();const tex=trackBuild(new T.Texture(img));tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=maxAniso;tex.minFilter=T.LinearMipmapLinearFilter;
    img.onload=()=>{if(gen!==buildGen)return;tex.needsUpdate=true;needs=true;};img.src=fp.dataUrl;
    const bw=Math.max(.5,fb.w*S),bd=Math.max(.5,fb.h*S),bx=(s.x+fb.x+fb.w/2)*S,bz=(s.y+fb.y+fb.h/2)*S;
    const bp=new T.Mesh(trackBuild(new T.PlaneGeometry(bw,bd)),mt(new T.MeshBasicMaterial({map:tex,side:T.DoubleSide,depthWrite:false}),fp.opacity??.72));
    bp.rotation.x=-Math.PI/2;bp.position.set(bx,yb+0.085,bz);fg(fp.floor).add(bp);
    const frame=new T.LineSegments(trackBuild(new T.EdgesGeometry(trackBuild(new T.PlaneGeometry(bw,bd)))),mt(new T.LineBasicMaterial({color:'#0ea5e9'}),.7));
    frame.rotation.x=-Math.PI/2;frame.position.set(bx,yb+0.095,bz);fg(fp.floor).add(frame);}
   const {items,devices}=furnishSite(b,s);const mx=new T.Matrix4(),q=new T.Quaternion(),UP=new T.Vector3(0,1,0);
   for(let f=1;f<=nf;f++){const rk=items.filter(it=>(it.floor??1)===f&&it.kind==='rack');if(rk.length){const door=trackBuild(surf('rackdoor').clone());door.repeat.set(1,3);door.needsUpdate=true;
     const im=new T.InstancedMesh(unitBox,mt(indoor(new T.MeshLambertMaterial({color:'#ffffff',map:door}))),rk.length);rk.forEach((it,i)=>{q.setFromAxisAngle(UP,it.rotY??0);im.setMatrixAt(i,mx.compose(new T.Vector3(it.x,it.y,it.z),q,new T.Vector3(it.w,it.h,it.d)));});im.instanceMatrix.needsUpdate=true;im.castShadow=true;fg(f).add(im);}}
   for(let f=1;f<=nf;f++){const its=detailItems(items.filter(it=>(it.floor??1)===f&&it.kind!=='rack'));if(!its.length)continue;
    const im=new T.InstancedMesh(unitBox,mt(indoor(new T.MeshLambertMaterial({color:'#ffffff'}))),its.length);im.castShadow=true;im.receiveShadow=true;
    its.forEach((it,i)=>{q.setFromAxisAngle(UP,it.rotY??0);im.setMatrixAt(i,mx.compose(new T.Vector3(it.x,it.y,it.z),q,new T.Vector3(it.w,it.h,it.d)));im.setColorAt(i,new T.Color(it.color));});im.instanceMatrix.needsUpdate=true;fg(f).add(im);}
   q.identity();
   const dev:Interior['dev']=[];
   for(let f=1;f<=nf;f++)for(const shape of ['box','disc'] as const){const ps=devices.filter(x=>x.shape===shape&&x.floor===f);if(!ps.length)continue;
    const im=new T.InstancedMesh(shape==='box'?unitBox:unitDisc,mt(indoor(new T.MeshLambertMaterial({color:'#ffffff',emissive:'#1b2a33',emissiveIntensity:.15}))),ps.length);
    ps.forEach((x,i)=>{im.setMatrixAt(i,mx.compose(new T.Vector3(x.x,x.y,x.z),q,new T.Vector3(x.w,x.h,x.d)));const d=b.devices.find(v=>v.id===x.id);im.setColorAt(i,new T.Color(d?roleStyle(d,b).color:'#94a3b8'));});
    im.instanceMatrix.needsUpdate=true;im.computeBoundingSphere();im.userData.devices=true;fg(f).add(im);dev.push({mesh:im,places:ps});}
   // room name tags + device pins (screen space; capped so a campus or a data hall never floods the screen)
   const rooms:Interior['rooms']=[],pins:Pin[]=[];
   for(const z of (s.zones??[]).filter(z=>z.kind!=='yard')){const e=document.createElement('div');e.className='w3d-room'+(ZONE_STYLE[z.kind].network?' net':'');e.setAttribute('role','button');e.title=`Look into ${z.name}`;e.onclick=()=>{void focusRoom(s.id,z.id);};e.textContent=zoneGroup(z)?z.name.split(' · ')[1]:z.name;e.style.display='none';{const v=rv.get(z.id);if(v){const c=document.createElement('span');c.className='w3d-vlan';c.style.setProperty('--vlan',v.color);c.textContent=`VLAN ${v.id}`;e.append(c);e.title=`${z.name}: VLAN ${v.id} ${v.name}`;}}labelsRef.current?.appendChild(e);
    rooms.push({el:e,floor:z.floor??1,p:new T.Vector3((s.x+z.x+z.w/2)*S,((z.floor??1)-1)*FLOOR_H+1.5,(s.y+z.y+z.h/2)*S)});}
   for(let f=1;f<=nf;f++)for(const place of pinDevices(devices,f,40)){const d=b.devices.find(v=>v.id===place.id);if(!d)continue;const e=document.createElement('div');e.className='w3d-pin';e.dataset.deviceId=d.id;e.setAttribute('role','button');e.tabIndex=0;e.setAttribute('aria-label',d.name);e.onkeydown=ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();ev.stopPropagation();clearArcRef.current();setDev(d.id);}};e.innerHTML=`<i style="background:${roleStyle(d,b).color}"></i><span></span>`;e.querySelector('span')!.textContent=d.name;e.style.display='none';
    e.onpointerenter=ev=>{if(drag)return;hoverDev=d.id;tip({kind:'device',id:d.id,site:s.id,place},ev.clientX,ev.clientY);needs=true;};e.onpointerleave=()=>{hoverDev=undefined;tip();};e.onclick=()=>{if(dragDone){dragDone=false;return;}clearArcRef.current();setDev(d.id);};e.ondblclick=()=>open(s.id,d.id);
    e.onpointerdown=ev=>{if(ev.button===2){setHoverNow(d.id);return;}if(ev.button!==0)return;ev.stopPropagation();drag={id:d.id,name:d.name,from:s.id,x:ev.clientX,y:ev.clientY,on:false};};
    labelsRef.current?.appendChild(e);pins.push({el:e,place,p:new T.Vector3(place.x,place.y+Math.max(.35,place.h/2+.2),place.z)});}
   group.visible=false;root.add(group);
   const it:Interior={group,floors,floor:defaultFloor(devices),nf,mats,dev,rooms,pins,count:devices.length};applyFloor(it);return it;
  }
  function applyFloor(it:Interior){for(const [f,g] of it.floors)g.visible=f<=it.floor;}
  const setFloor=(id:string,f:number)=>{const m=metas.get(id),it=m?.interior;if(!m||!it)return;it.floor=Math.max(1,Math.min(it.nf,f));applyFloor(it);
   const o=rig.getPose();void glide({...o,target:[o.target[0],(it.floor-1)*FLOOR_H+1.2,o.target[2]]},WORLD_MOTION.step);setFloorUi({site:id,nf:it.nf,floor:it.floor});needs=true;};
  // ───────── picking ─────────
  const ray=new T.Raycaster(),ndc=new T.Vector2();
  type Hit={kind:'device';id:string;site:string;place:DevPlace}|{kind:'site';id:string}|{kind:'wan';idx:number};
  function hitAt(cx:number,cy:number):Hit|undefined{
   const r=renderer.domElement.getBoundingClientRect();ndc.set(((cx-r.left)/r.width)*2-1,-((cy-r.top)/r.height)*2+1);ray.setFromCamera(ndc,cam);
   let best:Hit|undefined,bd=Infinity;
   for(const [sid,m] of metas){const it=m.interior;if(!it||!it.group.visible||layerMix(m.reveal).interior<.3)continue;
    for(const g of it.dev){if(!g.mesh.parent?.visible)continue;const h=ray.intersectObject(g.mesh,false)[0];if(h&&h.instanceId!==undefined&&h.distance<bd){bd=h.distance;best={kind:'device',id:g.places[h.instanceId].id,site:sid,place:g.places[h.instanceId]};}}}
   if(best)return best;
   const h=ray.intersectObjects(pickables,false).find(x=>x.object.userData.site),wh=level==='building'?undefined:ray.intersectObjects(wanPick,false)[0];
   if(wh&&(!h||wh.distance<h.distance))return {kind:'wan',idx:wh.object.userData.wan as number};
   return h?{kind:'site',id:h.object.userData.site as string}:undefined;
  }

  // ───────── camera moves: ONE spring for every move (zoom.ts WORLD_SPRING); each glide resolves on arrival ─────────
  const arrivals:(()=>void)[]=[];let roomFor=()=>1;
  const glide=(pose:CameraPose,dur:number=WORLD_MOTION.glide):Promise<void>=>{rig.setPose(pose,{animate:true,duration:dur,ease:worldEase});needs=true;return new Promise(r=>arrivals.push(r));};
  const poseAt=(m:SiteMeta,dist:number):CameraPose=>{const o=rig.getPose();return {target:[m.center.x,m.center.y,m.center.z],radius:dist*roomFor(),yaw:o.yaw,pitch:Math.min(Math.max(o.pitch,.62),1.02)};};
  const fitAll=(animate=true)=>{const bx=sitesBox();if(outsideEl)bx.expandByPoint(outsidePos.clone().add(new T.Vector3(-14,0,-10))).expandByPoint(outsidePos.clone().add(new T.Vector3(14,0,10))); /* the "Outside any building" group is part of the city */const c=bx.getCenter(new T.Vector3()).setY(0);
   /* v45 QA P1-11: fit the 8 corners of the sites' box from the opening direction (yaw/pitch below) with a comfortable margin — the old
      bounding-sphere fit opened the city tiny in a mostly empty plane */
   const yaw0=rig.getPose().yaw,pitch0=boardRef.current.place?.stage==='building'?1.12:.88; /* v76: a new place opens from street height, so its front is what you see first */const d=cityFitDistance(Math.max(40,fitBoxDistance(bx,yaw0,pitch0,cam.fov,cam.aspect||1,1.12)),{x:c.x,z:c.z},[...metas.values()].map(m=>({id:m.site.id,cx:m.center.x,cz:m.center.z,radius:m.radius})));homeDist=d;const o=rig.getPose(),pose={target:[c.x,c.y,c.z] as [number,number,number],radius:d*roomFor(),yaw:o.yaw,pitch:pitch0};if(animate)void glide(pose);else rig.setPose(pose);needs=true;};
  const flyTo=(id:string,close=false)=>{const m=metas.get(id);if(m)return glide(poseAt(m,m.radius*(close?1.5:2.05)));return Promise.resolve();};
  const zoomOut=()=>{const m=focus?metas.get(focus):undefined;if(m&&level!=='city')void glide(poseAt(m,m.radius*4.4));else fitAll();};
  /** Room: frame one room/hall of the focused building from above. */
  const focusRoom=(siteId:string,zoneId:string)=>{const m=metas.get(siteId),z=m?.site.zones?.find(q=>q.id===zoneId);if(!m||!z)return Promise.resolve();const f=z.floor??1;if(m.interior&&m.interior.floor!==f)setFloor(siteId,f);
   const c=new T.Vector3((m.site.x+z.x+z.w/2)*S,(f-1)*FLOOR_H+.6,(m.site.y+z.y+z.h/2)*S),r=Math.max(4,Math.hypot(z.w,z.h)*S/2);const o=rig.getPose();
   return glide({target:[c.x,c.y,c.z],radius:roomFor()*framingDistance(r,cam.fov,cam.aspect||1,1.25),yaw:o.yaw,pitch:Math.min(Math.max(o.pitch,.55),.95)});};
  /** Top-down "plan" pose over a building, north up — the same framing the Builder's 2D map opens with, so the hand-off
      continues the camera move instead of cutting or fading. */
  const planPose=(m:SiteMeta):CameraPose=>{const pts=furnishSite(boardRef.current,m.site).devices;const bx=new T.Box3();for(const q of pts)bx.expandByPoint(new T.Vector3(q.x,0,q.z));if(bx.isEmpty())bx.copy(m.box);
   const c=bx.getCenter(new T.Vector3()),sz=bx.getSize(new T.Vector3()),r=Math.max(5,Math.hypot(sz.x,sz.z)/2+2);return {target:[c.x,0,c.z],radius:framingDistance(r,cam.fov,cam.aspect||1,1.2),yaw:0,pitch:.03};};
  /** Open in Network Builder: one continuous shot — glide into the building and settle top-down over its devices
      (destination framed first), then the view changes inside a view transition (the plate morphs into the site outline). */
  const open=(id:string,device?:string)=>{const m=metas.get(id);if(!m||entering)return;entering=id;
   const city=rig.getPose(),inside=planPose(m);
   const zone=device?m.site.zones?.find(z=>z.id===boardRef.current.devices.find(d=>d.id===device)?.zone)?.name:curZone;
   worldReturn.set({siteId:id,siteName:m.site.name,zone,city,inside,at:Date.now()});
   const lab=labelEls.get(id);
   const go=()=>{const pp=propsRef.current;if(lab)lab.style.viewTransitionName='atlas-site'; /* shared element: the city plate morphs into the Builder's site outline */
    const fin=withViewTransition(()=>{if(lab)lab.style.viewTransitionName='';if(device)pp.onOpenDevice(device);else pp.onOpenSite(id);}) as unknown;
    Promise.resolve(fin).finally(()=>{if(lab)lab.style.viewTransitionName='';});};
   if(reducedMotion()){go();return;}
   void glide(inside).then(go);};
  const setLight=(m:LightMode)=>{saveLight(m);applyLight(m);setLightUi(m);};const setPulses=(on:boolean)=>{pulsesOn=on;poke();setPulseUi(on);if(!on)placePulses(.25);needs=true;};
  const setTags=(on:boolean)=>{tagsOn=on;try{localStorage.setItem('atlas.world.wanTags',on?'1':'0');}catch{/* private */}applyTags();setTagsUi(on);};
  api.current={setTags,setLight,setPulses,flyTo,focusDevice:id=>{void tourHost.focusDevice(id);},setFloor,setSel:(id?:string)=>{selId=id;setSel(id);needs=true;},open,zoomOut,fitAll:()=>fitAll()};
  build();applyLight(light);applyTags();
  const unlook=onTheme(()=>{if(chosenLight())return;const m=savedLight();applyLight(m);setLightUi(m);needs=true;});
  // returning from the Builder ("Back to city"): start inside that building and pull back out to where the user was
  const back=worldReturn.get();worldReturnActive=Boolean(back&&metas.has(back.siteId));
  if(back&&metas.has(back.siteId)){rig.setPose(back.inside);worldReturn.set(undefined);selId=back.siteId;setSel(back.siteId);
   void glide(back.city);} /* the reverse shot: from the same top-down framing the Builder showed, back out to where you were */
  else{worldReturn.set(undefined);fitAll(false);}

  // ───────── pointer ─────────
  let down={x:0,y:0};
  /* v51: a right press names the device under the cursor NOW (the Builder's context menu reads __worldZoom.hover): right after a
     tour focus the camera glides a tag under a still cursor and no hover event ever fired, so the first right-click was ignored */
  const setHoverNow=(id:string|undefined)=>{hoverDev=id;if(window.__worldZoom)window.__worldZoom={...window.__worldZoom,hover:id};needs=true;};
  const onDown=(e:PointerEvent)=>{down={x:e.clientX,y:e.clientY};if(e.button===2){const h=hitAt(e.clientX,e.clientY);setHoverNow(h?.kind==='device'?h.id:undefined);}};
  const onUp=(e:PointerEvent)=>{if(e.button!==0||Math.hypot(e.clientX-down.x,e.clientY-down.y)>5)return;const h=hitAt(e.clientX,e.clientY);
   if(h?.kind==='device'){clearArcRef.current();setDev(h.id);return;}
   if(h?.kind==='wan'){selectArc(h.idx);return;}
   if(selArc>=0)selectArc(selArc);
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
   const sid=h?.kind==='site'?h.id:h?.kind==='device'?h.site:undefined,did=h?.kind==='device'?h.id:undefined;{const ha=h?.kind==='wan'?h.idx:-1;if(ha!==hoverArc){hoverArc=ha;needs=true;}}
   if(sid!==hoverSite||did!==hoverDev){hoverSite=sid;hoverDev=did;needs=true;renderer.domElement.style.cursor=h?'pointer':'';}if(h?.kind==='wan')renderer.domElement.style.cursor='pointer';
   tip(h,e.clientX,e.clientY);};
  const onLeave=()=>{tip();if(hoverSite||hoverDev){hoverSite=hoverDev=undefined;needs=true;}};
  const onDbl=(e:MouseEvent)=>{const h=hitAt(e.clientX,e.clientY);if(h?.kind==='wan')return;if(h)open(h.kind==='device'?h.site:h.id,h.kind==='device'?h.id:undefined);else if(selId)open(selId);};
  const onKey=(e:KeyboardEvent)=>{if(e.key==='Enter'){const id=focus&&level!=='city'?focus:selId;if(id){e.preventDefault();open(id);}}else if(e.key==='Escape'){e.preventDefault();if(tourInfo){clearTour();return;}if(selArc>=0){selectArc(selArc);return;}if(level!=='city')zoomOut();else api.current!.setSel(undefined);}};
  const cv=renderer.domElement;const fwdWheel=(e:WheelEvent)=>{e.preventDefault();cv.dispatchEvent(new WheelEvent('wheel',e));};labelsRef.current?.addEventListener('wheel',fwdWheel,{passive:false});cv.addEventListener('pointerdown',onDown);cv.addEventListener('pointerup',onUp);cv.addEventListener('pointermove',onMove);cv.addEventListener('pointerleave',onLeave);cv.addEventListener('dblclick',onDbl);cv.addEventListener('keydown',onKey);for(const ev of ['pointerdown','wheel','keydown','pointermove'] as const)cv.addEventListener(ev,poke,{passive:true});
  /* v76: the place guide covers part of the view: the picture is centred in the part you can see (labels and picking follow, they use the
     same projection), and framings step back by as much as the free part is smaller */
  let insX=0,insY=0,insAt=0;const inset=()=>{const g=document.querySelector('main.builder aside.place-host:not(.is-folded)');if(!g)return [0,0];const r=el.getBoundingClientRect(),q=g.getBoundingClientRect();return r.width<=600?[0,Math.max(0,Math.min(r.height*.6,r.bottom-q.top))]:[Math.max(0,Math.min(r.width*.5,r.right-q.left)),0];};
  roomFor=()=>{const r=el.getBoundingClientRect(),[ix,iy]=inset();return Math.max(1,Math.min(r.width,r.height)/Math.max(120,Math.min(r.width-ix,r.height-iy)));};
  const applyInset=(dt:number)=>{const now=performance.now();if(now-insAt>150){insAt=now;insGoal=inset();}const nx=damp(insX,insGoal[0],dt,.16,reducedMotion()),ny=damp(insY,insGoal[1],dt,.16,reducedMotion());if(Math.abs(nx-insX)<.05&&Math.abs(ny-insY)<.05&&nx===insGoal[0]&&ny===insGoal[1]&&insX===nx&&insY===ny)return;insX=nx;insY=ny;const r=el.getBoundingClientRect(),w=Math.max(1,r.width),h=Math.max(1,r.height);if(!insX&&!insY)cam.clearViewOffset();else cam.setViewOffset(w,h,insX/2,insY/2,w,h);needs=true;};let insGoal:number[]=[0,0];
  const resize=()=>{const r=el.getBoundingClientRect();renderer.setSize(Math.max(1,r.width),Math.max(1,r.height),false);renderer.domElement.style.width='100%';renderer.domElement.style.height='100%';cam.aspect=Math.max(1,r.width)/Math.max(1,r.height);cam.updateProjectionMatrix();for(const m of hlMats)m.resolution.set(Math.max(1,r.width),Math.max(1,r.height));needs=true;if(autoFit&&!worldReturnActive&&r.width>1)fitAll(false);}; /* fit with the real aspect (the first fit runs before the canvas has a size) */
  const ro=new ResizeObserver(resize);ro.observe(el);resize();

  // ───────── drag a device tag across a boundary to move it to another building ─────────
  let drag:{id:string;name:string;from:string;x:number;y:number;on:boolean}|undefined,dragDone=false;
  const onWinMove=(e:PointerEvent)=>{if(!drag)return;if(!drag.on&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6)return;drag.on=true;tip();
   const g=ghostRef.current,r=el.getBoundingClientRect();const h=hitAt(e.clientX,e.clientY),sid=h?.kind==='site'?h.id:h?.kind==='device'?h.site:undefined;dragTarget=sid;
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
   const r=el.getBoundingClientRect();c.style.display='';
   /* v50: the card keeps clear of the view cube, the workspace panels (Configure / inspector, tray, rail — docked or floating),
      the guide panel and the World's own toolbars: it takes the first spot around its anchor that touches none of them
      (below, above, right, left), else the one with the least overlap */
   const cw=c.offsetWidth||256,ch=c.offsetHeight||240,obst=[...document.querySelectorAll<HTMLElement>(CARD_AVOID)].filter(e=>e!==c&&!c.contains(e)&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden') /* offsetParent is null for fixed panels: test the box instead */.map(e=>e.getBoundingClientRect()).filter(q=>q.width>0&&q.height>0&&q.right>r.left&&q.left<r.right&&q.bottom>r.top&&q.top<r.bottom).map(q=>({x0:q.left-r.left-6,y0:q.top-r.top-6,x1:q.right-r.left+6,y1:q.bottom-r.top+6}));
   const fit=(x:number,y:number)=>[Math.max(8,Math.min(x,r.width-cw-8)),Math.max(8,Math.min(y,r.height-ch-8))],over=(x:number,y:number)=>obst.reduce((a2,o)=>a2+Math.max(0,Math.min(x+cw,o.x1)-Math.max(x,o.x0))*Math.max(0,Math.min(y+ch,o.y1)-Math.max(y,o.y0)),0);
   const cands=[[ax-cw/2,ay+14],[ax-cw/2,ay-ch-34],[ax+24,ay-ch/2],[ax-cw-24,ay-ch/2],[ax-cw/2,ay+60],[ax-cw/2,ay-ch-80]].map(([x,y])=>fit(x,y));
   for(let x=8;x<r.width-cw;x+=Math.max(40,cw/2))for(const y of [8,r.height-ch-8])cands.push(fit(x,y)); /* last resorts along the free edges */
   let best=cands[0],bo=Infinity;for(const [x,y] of cands){const o=over(x,y);if(o<bo-1){bo=o;best=[x,y];if(!o)break;}}
   c.dataset.overlap=String(Math.round(bo));c.style.transform=`translate(${best[0].toFixed(0)}px,${best[1].toFixed(0)}px)`;};

  // ───────── guided tour hooks (src/world/tour.ts): eased camera + a subtle highlight that appears once the camera has arrived ─────────
  const OUTSIDE_NOTE='These devices are in no building yet: they stand together under “Outside any building”. Use “Turn them into sites” to group them into buildings.';
  const tourSites=new Set<string>(),tourDevs=new Set<string>();const tourGroup=new T.Group();scene.add(tourGroup);let tourAlpha=0,tourGoal=0,tourInfo:{kind:string;ids:string[];arrived:boolean}|undefined;
  const tourMat=new T.MeshBasicMaterial({color:'#34d399',transparent:true,opacity:0,depthWrite:false,depthTest:false,blending:T.AdditiveBlending});
  let tourDot:T.Mesh|undefined,tourCurve:T.CatmullRomCurve3|undefined,tourDotAt=0;const tourDotMat=track(new T.MeshBasicMaterial({color:'#059669',depthTest:false,transparent:true}));
  const clearTour=(keepOutside=false)=>{setTourOn(false);tourDot=undefined;tourMat.color.set('#34d399');tourMat.blending=T.AdditiveBlending;for(const c of [...tourGroup.children]){tourGroup.remove(c);(c as T.Mesh).geometry?.dispose();}tourSites.clear();tourDevs.clear();tourGoal=0;tourAlpha=0;tourInfo=undefined;if(tourOutside!==keepOutside){tourOutside=keepOutside;build();applyLight(light);applyTags();}needs=true;};
  /** Where a device is in the 3D city (metres), from its building's furnishing; floor too. */
  const placeOf=(id:string):{m?:SiteMeta;place:DevPlace}|undefined=>{const d=boardRef.current.devices.find(v=>v.id===id),m=d?.site?metas.get(d.site):undefined;if(!m){const o=outsidePlaces.get(id);return o?{place:o}:undefined;} /* devices in no building: the "Outside any building" cluster */
   const p=m.interior?m.interior.dev.flatMap(g=>g.places).find(q=>q.id===id):furnishSite(boardRef.current,m.site).devices.find(q=>q.id===id);return p?{m,place:p}:undefined;};
  const ringAt=(q:DevPlace)=>{const r=new T.Mesh(new T.RingGeometry(Math.max(.45,q.w*.8),Math.max(.6,q.w*.8)+.18,40),tourMat);r.rotation.x=-Math.PI/2;r.position.set(q.x,(q.floor-1)*FLOOR_H+.16,q.z);r.renderOrder=20;tourGroup.add(r);};
  const arrive=(info:{kind:string;ids:string[]}):TourResult=>{tourGoal=1;setTourOn(true);tourInfo={...info,arrived:true};if(window.__worldZoom)window.__worldZoom.tour=tourInfo;needs=true;return {ok:true};};
  const showFloor=(m:SiteMeta,f:number)=>{if(m.interior&&m.interior.floor!==f){m.interior.floor=f;applyFloor(m.interior);setFloorUi(u=>u&&u.site===m.site.id?{...u,floor:f}:u);}};
  const tourHost={name:'3d-city',visible:()=>el.isConnected&&el.offsetParent!==null,clear:()=>clearTour(false),
   async focusBuilding(siteId:string):Promise<TourResult>{if(siteId==='__outside'){if(!outsideDevices(boardRef.current).length)return {ok:false,reason:'No unassigned devices in the city'};clearTour(!showUnassignedRef.current);if(!outsidePlaces.size)return {ok:false,reason:'No unassigned devices in the city'};tourInfo={kind:'building',ids:[siteId],arrived:false};const pts=[...outsidePlaces.values()].map(q=>new T.Vector3(q.x,q.y,q.z)),sph=new T.Box3().setFromPoints(pts).getBoundingSphere(new T.Sphere()),o=rig.getPose();
     await glide({target:[sph.center.x,0,sph.center.z],radius:Math.max(12,framingDistance(Math.max(4,sph.radius),cam.fov,cam.aspect||1,1.3)),yaw:o.yaw,pitch:Math.min(Math.max(o.pitch,.7),1.0)});return {...arrive({kind:'building',ids:[siteId]}),note:OUTSIDE_NOTE};}
    if(!metas.has(siteId))return {ok:false,reason:'No such building in the city'};clearTour(false);const m=metas.get(siteId);if(!m)return {ok:false,reason:'No such building in the city'};tourSites.add(siteId);tourInfo={kind:'building',ids:[siteId],arrived:false};selId=siteId;setSel(siteId);
    await glide(poseAt(m,m.radius*1.9));return arrive({kind:'building',ids:[siteId]});},
   async focusDevice(id:string):Promise<TourResult>{const d=boardRef.current.devices.find(v=>v.id===id);if(!d)return {ok:false,reason:'That device is not in the city'};const isOut=!d.site||!metas.has(d.site);clearTour(isOut&&!showUnassignedRef.current);const x=placeOf(id);if(!x)return {ok:false,reason:'That device is not in the city'};if(x.m)tourSites.add(x.m.site.id);tourDevs.add(id);tourInfo={kind:'device',ids:[id],arrived:false};
    if(x.m)showFloor(x.m,x.place.floor);const o=rig.getPose();await glide({target:[x.place.x,x.place.y,x.place.z],radius:Math.max(8,x.place.w*16),yaw:o.yaw,pitch:Math.min(Math.max(o.pitch,.7),1.0)});
    if(x.m)showFloor(x.m,x.place.floor);ringAt(x.place);const res=arrive({kind:'device',ids:[id]});return x.m?res:{...res,note:OUTSIDE_NOTE};},
   async focusRoom(siteId:string,zoneId:string):Promise<TourResult>{const m=metas.get(siteId),z=m?.site.zones?.find(q=>q.id===zoneId);if(!m||!z)return {ok:false,reason:'No such room in the city'};clearTour(false);tourSites.add(siteId);tourInfo={kind:'room',ids:[siteId,zoneId],arrived:false};selId=siteId;setSel(siteId);
    if(!m.interior)m.interior=buildInterior(m);showFloor(m,z.floor??1);await focusRoom(siteId,zoneId);return arrive({kind:'room',ids:[siteId,zoneId]});},
   async focusPath(ids:readonly string[],how:{blocked?:boolean}={}):Promise<TourResult>{const devs=ids.map(id=>boardRef.current.devices.find(v=>v.id===id)).filter((d):d is Device=>Boolean(d));if(devs.length<2)return {ok:false,reason:'A path needs at least two devices that are in the city'};
    const needOut=devs.some(d=>!d.site||!metas.has(d.site));clearTour(needOut&&!showUnassignedRef.current);const xs=ids.map(placeOf).filter((x):x is {m?:SiteMeta;place:DevPlace}=>Boolean(x));if(xs.length<2)return {ok:false,reason:'A path needs at least two devices that are in the city'};
    for(const x of xs){if(x.m)tourSites.add(x.m.site.id);tourDevs.add(x.place.id);}tourInfo={kind:'path',ids:[...ids],arrived:false};
    /* a path through several storeys: cut the building at the highest one it uses */
    for(const m of new Set(xs.flatMap(x=>x.m?[x.m]:[])))showFloor(m,Math.max(...xs.filter(x=>x.m===m).map(x=>x.place.floor)));
    const pts=xs.map(x=>new T.Vector3(x.place.x,x.place.y+.5,x.place.z)),sph=new T.Box3().setFromPoints(pts).getBoundingSphere(new T.Sphere());const o=rig.getPose();
    await glide({target:[sph.center.x,sph.center.y,sph.center.z],radius:Math.max(9,roomFor()*framingDistance(Math.max(3,sph.radius),cam.fov,cam.aspect||1,1.3)),yaw:o.yaw,pitch:Math.min(Math.max(o.pitch,.7),1.0)});
    // the path: a soft glowing line through every hop (lifted where it crosses between buildings), a ring under each device
    const way:T.Vector3[]=[];pts.forEach((q,i)=>{if(i){const a=pts[i-1],far=a.distanceTo(q)>30;if(far)way.push(a.clone().lerp(q,.5).setY(Math.max(a.y,q.y)+a.distanceTo(q)*.15));}way.push(q);});
    tourMat.color.set(how.blocked?'#dc2626':'#059669');tourMat.blending=T.NormalBlending;tourCurve=new T.CatmullRomCurve3(way,false,'centripetal');tourDotAt=performance.now();
    tourDot=new T.Mesh(new T.SphereGeometry(Math.max(.22,sph.radius*.022),16,12),tourDotMat);tourDotMat.color.copy(tourMat.color);tourDot.renderOrder=21;tourDot.visible=false;tourGroup.add(tourDot);
    const tube=new T.Mesh(new T.TubeGeometry(tourCurve,Math.min(400,way.length*24),Math.max(.06,sph.radius*.006),8),tourMat);tube.renderOrder=20;tourGroup.add(tube);for(const x of xs)ringAt(x.place);
    const res=arrive({kind:'path',ids:[...ids]});return xs.some(x=>!x.m)?{...res,note:OUTSIDE_NOTE}:res;},
  };
  const offTour=registerTourHost(tourHost);
  const offHl=onHlChange(()=>{hl=readHl();for(const m of metas.values())if(m.silMat)m.silMat.linewidth=hl.width*2.2;for(const a of arcs){a.mat.linewidth=hl.width*4;a.mat.color.set(hl.wan);}devSilMat.linewidth=hl.width*1.6;devSilId=undefined;needs=true;});
void 0;

  // ───────── frame loop: rig → reveal per site (damped) → layers → labels ─────────
  let raf=0,frames=0,fpsT=performance.now(),last=performance.now();const v=new T.Vector3(),tmp=new T.Vector3();
  const discs=()=>[...metas.values()].map(m=>({id:m.site.id,cx:m.center.x,cz:m.center.z,radius:m.radius}));
  let discCache=discs(),shown=0,curZone:string|undefined,shadowDirty=true,camMoved=0;
  const loop=(now:number)=>{raf=requestAnimationFrame(loop);const dt=Math.min(.1,(now-last)/1000);last=now;
   applyInset(dt);
   if(rig.update(dt)){needs=true;camMoved=now;fitShadow(false);}
   if(arrivals.length&&!rig.gliding){const a=arrivals.splice(0);for(const f of a)f();}else if(shadowDirty){shadowDirty=false;renderer.shadowMap.needsUpdate=true;} /* the scene's CONTENT changed (an interior appeared, a roof lifted): redraw the shadow map once it settles; the frustum itself follows the pose above */
   {const idle=window.__worldPulseIdleMs??30000;if(pulsesOn&&pulseMesh&&!reducedMotion()&&now-lastInput<idle&&!document.hidden){if(now-lastPulse>33){lastPulse=now;placePulses(now/1000);needs=true;}}}
   const red=reducedMotion();let moving=false;
   // goals: distance-driven reveal; a hovered/selected building peeks (x-ray) even from afar
   const reveals=new Map<string,number>();
   const orbitR=rig.getPose().radius,tgt=rig.target;
   // Keep the focused block crisp, feather the receding drafting grid even on very large boards.
   const fog=scene.fog as T.Fog;fog.near=Math.max(100,orbitR*1.08);fog.far=Math.max(440,orbitR*1.95);
   for(const [id,m] of metas){
    /* v50: while the orbit target is over this building, its reveal follows the ZOOM (orbit radius) only — panning across a big
       data center no longer changes the goal, so walls and floors don't fade in and out (see-through, blotchy) mid-pan */
    const over=tgt.x>=m.box.min.x&&tgt.x<=m.box.max.x&&tgt.z>=m.box.min.z&&tgt.z<=m.box.max.z;
    let g=revealFor(over?Math.min(orbitR,cam.position.distanceTo(m.center)):cam.position.distanceTo(m.center),m.radius);if(id===hoverSite)g=Math.max(g,.42);if(tourSites.has(id)&&tourInfo&&tourInfo.kind!=='building')g=Math.max(g,.95);if(id===selId)g=Math.max(g,.3);if(id===entering)g=1;m.goal=g;
    const nr=damp(m.reveal,g,dt,.16,red);if(nr!==m.reveal){m.reveal=nr;moving=true;}reveals.set(id,Math.max(m.reveal,m.goal));}
   const keep=interiorBudget(reveals,4);
   shown=0;
   for(const [id,m] of metas){const mix=layerMix(m.reveal);
    {const on=id===hoverSite||id===hoverLab||id===selId||id===dragTarget||tourSites.has(id)?1:0,nh=damp(m.hl,on,dt,WORLD_MOTION.emphasis,red);if(nh!==m.hl){m.hl=nh;moving=true;}{const k=(1-.82*mix.interior)*(id===focus&&level==='building'?0:1); /* the outline explains the city from outside; inside the building it would only get in the way */m.ring.opacity=.78*k;m.glowMat.opacity=.1*k;
      /* v49: hover / selection = the building's own silhouette (footprint + roof edge), in the highlight colour, width and opacity */
      if(m.silLine&&m.silMat){const a=m.hl*hl.stroke*(1-mix.interior)*(id===focus&&level==='building'?0:1); /* inside the building its own outline would only cross the view */m.silLine.visible=a>.01;m.silMat.opacity=a;const c=id===selId?hl.select:hl.color;if(m.silMat.color.getHexString()!==new T.Color(c).getHexString())m.silMat.color.set(c);}{const thru=m.hl>.5||mix.interior>.25;if(m.ring.depthTest===thru){m.ring.depthTest=!thru;m.glowMat.depthTest=!thru;}}}}
    {const cast=mix.walls>.5;if(m.castOn!==cast){m.castOn=cast;for(const o of m.shellMeshes)o.castShadow=cast;shadowDirty=true;}} /* a see-through shell no longer shades its own interior */
    for(const mt of m.shell){const o=mix.walls*((mt.userData.base as number|undefined)??1);if(Math.abs((mt.opacity??1)-o)>1e-3||mt.transparent===(o>=.999))setFade(mt,o);}
    m.roof.objs.forEach((o,i)=>{o.visible=mix.roof>.01;o.position.y=m.roof.y0[i]+mix.roofLift*Math.max(2,m.top*.25);});
    for(const mt of m.roof.mats)if(Math.abs(mt.opacity-mix.roof)>1e-3||mt.transparent===(mix.roof>=.999))setFade(mt,mix.roof);
    const want=keep.has(id)&&mix.interior>.005;
    if(want&&!m.interior){m.interior=buildInterior(m);if(id===focus&&level!=='city'&&m.interior.nf>1)setFloorUi({site:id,nf:m.interior.nf,floor:m.interior.floor});}
    const it=m.interior;if(it){if(it.group.visible!==want)shadowDirty=true;it.group.visible=want;if(want){for(const q of it.mats){const o=q.base*mix.interior;if(Math.abs(q.m.opacity-o)>1e-4||q.m.transparent===(o>=.999))setFade(q.m,o);}it.group.position.y=-(1-mix.interior)*.5;shown+=it.count;}}}
   // focus + level (hysteresis)
   if(moving||needs)discCache=discCache.length===metas.size?discCache:discs();
   const t=rig.target;let f=focusSite({x:t.x,z:t.z},discCache);if(!f){let br=.06;for(const [id,m] of metas)if(m.reveal>br){br=m.reveal;f=id;}}
   const fr=f?metas.get(f)!.reveal:0,lv=f?levelFor(fr,f===focus?level:'city'):'city';
   if(lv!==level||f!==focus){level=lv;focus=f;setZs({level:lv,site:lv==='city'?undefined:f});const it=f?metas.get(f)?.interior:undefined;setFloorUi(lv!=='city'&&it&&it.nf>1?{site:f!,nf:it.nf,floor:it.floor}:undefined);}
   {let zn:string|undefined;const fm=focus?metas.get(focus):undefined;if(fm&&level==='building'){zn=zoneAt(fm.site,t.x/S-fm.site.x,t.z/S-fm.site.y,fm.interior?.floor??1);}if(zn!==curZone){curZone=zn;setZone(zn);}}
   // v49: WAN arc highlight (selected = full, hovered = half) and the selected/hovered device silhouette
   arcs.forEach((a,j)=>{const goal=j===selArc?1:j===hoverArc?.5:0,na=damp(a.alpha,goal,dt,WORLD_MOTION.emphasis,red);if(na!==a.alpha){a.alpha=na;moving=true;}a.over.visible=a.alpha>.01&&level!=='building';a.mat.opacity=a.alpha*Math.max(.35,hl.opacity)*hl.stroke; /* a translucent band: fill-ish, but never fainter than 35 % */});
   {const want=selDevRef.current??hoverDev;if(want!==devSilId){devSilId=want;const x=want?placeOf(want):undefined;if(x){const q=x.place,e=.06+q.w*.04,yb=x.m?.interior?.group.position.y??0;
      devSil.geometry.dispose();devSil.geometry=new LineSegmentsGeometry().setPositions(boxEdges([q.x-q.w/2-e,q.y-q.h/2-e+yb,q.z-q.d/2-e],[q.x+q.w/2+e,q.y+q.h/2+e+yb,q.z+q.d/2+e]).flatMap(([p1,p2])=>[...p1,...p2]));devSil.visible=true;}else devSil.visible=false;needs=true;}
    if(devSil.visible){const sel=Boolean(selDevRef.current)&&devSilId===selDevRef.current;devSilMat.opacity=hl.stroke*(sel?1:.6);devSilMat.color.set(sel?hl.select:hl.color);}}
   window.__worldHl={style:hl,building:[...metas].filter(([,m])=>m.silLine?.visible).map(([id,m])=>({id,opacity:+(m.silMat?.opacity??0).toFixed(2),width:m.silMat?.linewidth??0})),device:devSil.visible?{id:devSilId,width:devSilMat.linewidth}:undefined,
    wan:{selected:selArc>=0?arcs[selArc]?.key:undefined,hover:hoverArc>=0?arcs[hoverArc]?.key:undefined,width:arcs[0]?.mat.linewidth},tags:tagsOn?arcs.map(a=>a.tag.label):undefined};
   {const na=damp(tourAlpha,tourGoal,dt,.18,red);if(na!==tourAlpha){tourAlpha=na;moving=true;}tourMat.opacity=(tourInfo?.kind==='path'?.72:.32)*tourAlpha;
    /* v76: the traffic itself, a bead travelling the way it went (and stopping where it was stopped); it rests after a few trips */
    if(tourDot){const on=tourAlpha>.5&&!red,trips=(now-tourDotAt)/2600;tourDot.visible=on&&trips<5;if(tourDot.visible&&tourCurve){tourCurve.getPointAt(Math.min(1,(trips%1)*1.15),tourDot.position);needs=true;}}}
   window.__worldZoom={tour:tourInfo,zone:curZone,level,site:focus,reveal:+fr.toFixed(3),interiors:[...metas].filter(([,m])=>m.interior?.group.visible).map(([id])=>id),devicesShown:shown,hover:hoverDev,entering};
   if(moving)needs=true;
   const cont=(window as unknown as {__world3dContinuous?:boolean}).__world3dContinuous;
   {const fm=focus?metas.get(focus):undefined,mi=fm?layerMix(fm.reveal).interior:0;const want=mi*(light==='day'?1.4:4.8);if(fm&&want>0){room.position.set(fm.center.x,(fm.interior?.floor??1)*FLOOR_H-.6,fm.center.z);room.distance=Math.max(30,fm.radius*2.2);}room.intensity=want;}
   window.__worldArt={light,shadows:renderer.shadowMap.enabled,pulses:Boolean(pulsesOn&&pulseMesh&&!reducedMotion()&&now-lastInput<(window.__worldPulseIdleMs??30000)),streetlights:streetCount,renders,windows:winMats.length};
   if(now<relayoutUntil)needs=true; /* plates are animating their width: keep the label pass running until they settle */
   /* v50: depth precision — the rig's near plane follows the whole city's bounds and can sit at a few cm, which at 150 m leaves
      ~5 cm of depth resolution: the site pad, room floors and row slabs (stacked a few cm apart) z-fought and shimmered as the
      camera moved. Near = 2 % of the orbit distance (a function of the zoom only, so a pan never changes it) */
   {const nn=Math.max(cam.near,Math.min(5,rig.getPose().radius*.02));if(Math.abs(nn-cam.near)>1e-6){cam.near=nn;cam.updateProjectionMatrix();}}
   if(!needs&&!cont)return;needs=false;renderer.render(scene,cam);frames++;renders++;
   {const cap=(window as unknown as {__worldCapture?:{max:number;frames:{pose:CameraPose;moving:boolean;state:string;url:string}[]}}).__worldCapture;if(cap&&cap.frames.length<cap.max)cap.frames.push({pose:rig.getPose(),moving:rig.active,state:[...metas.values()].map(m=>`${m.reveal.toFixed(3)}/${m.goal.toFixed(3)}/${m.interior?.group.visible?1:0}`).join(' ')+` lvl=${level} near=${cam.near.toFixed(3)} far=${cam.far.toFixed(0)} sh=${shadowKey}`,url:renderer.domElement.toDataURL('image/png')});} /* QA hook: exact frames + the pose they were drawn from */
   const r=renderer.domElement.getBoundingClientRect();
   {// ONE global label pass (v45 QA P1-11): building plates (priority) → device tags → room names → WAN pills. Each label tries a
    // few nearby spots and takes the first free one; if none is free it fades out — labels never sit on each other.
    type Box={x:number;y:number;w:number;h:number};const placed:Box[]=[];
    const free=(q:Box,pad=3,obst:Box[]=[])=>!placed.some(o=>q.x<o.x+o.w+pad&&o.x<q.x+q.w+pad&&q.y<o.y+o.h+pad&&o.y<q.y+q.h+pad)&&!obst.some(o=>q.x<o.x+o.w&&o.x<q.x+q.w&&q.y<o.y+o.h&&o.y<q.y+q.h);
    /* measured while shown (a hidden element measures 0 — the old fallback guessed 120 px and let wide plates overlap) */
    const size=(e:HTMLElement,fw:number,fh:number,live=false):[number,number]=>{let w=live?0:Number(e.dataset.w||0),h=live?0:Number(e.dataset.h||0);if(!w||!h){const was=e.style.display;e.style.display='';const bb=e.getBoundingClientRect();e.style.display=was;if(bb.width>0){w=Math.ceil(bb.width);h=Math.ceil(bb.height);e.dataset.w=String(w);e.dataset.h=String(h);}}return [w||fw,h||fh];};
    const place=(e:HTMLElement,cx:number,cy:number,anchor:'bottom'|'center',spots:[number,number][],force=false,obst:Box[]=[],live=false):boolean=>{const [w,h]=size(e,120,24,live);
     if(anchor==='bottom')cx=Math.min(Math.max(cx,w/2+4),r.width-w/2-4); /* plates/tags never run off the screen edge (390 px phones) */
     for(const [dx,dy] of spots){const q:Box={x:cx+dx-w/2,y:anchor==='bottom'?cy+dy-h:cy+dy-h/2,w,h};if(free(q,3,obst)){placed.push(q);e.style.display='';e.classList.remove('hid');e.style.transform=`translate(${(cx+dx).toFixed(1)}px,${(cy+dy).toFixed(1)}px) translate(-50%,${anchor==='bottom'?'-100%':'-50%'})`;return true;}}
     if(force){const q:Box={x:cx-w/2,y:anchor==='bottom'?cy-h:cy-h/2,w,h};placed.push(q);e.style.display='';e.classList.remove('hid');e.style.transform=`translate(${cx.toFixed(1)}px,${cy.toFixed(1)}px) translate(-50%,${anchor==='bottom'?'-100%':'-50%'})`;return true;}
     e.style.display='';e.classList.add('hid');return false;};
    const onScreen=()=>v.z<1&&v.x>-1.05&&v.x<1.05&&v.y>-1.05&&v.y<1.05;
    const PLATE:[number,number][]=[[0,0],[0,-30],[0,-60],[0,28]];
    const order=[...labelEls.keys()].sort((x,y)=>{const pr=(id:string)=>id===selId||tourSites.has(id)?1e9:id===hoverSite||id===hoverLab?1e8:metas.get(id)!.site.w*metas.get(id)!.site.h;return pr(y)-pr(x);});
    for(const id of order){const lab=labelEls.get(id)!,m=metas.get(id)!;v.copy(m.center).setY(m.top*(1-layerMix(m.reveal).roofLift*.4)+3).project(cam);
     if(!onScreen()||(id===focus&&level==='building')){lab.style.display='none';continue;} /* inside: the breadcrumb names the building */
     // LOD: far = pin with name + count badge, mid/near = full plate (kind + "N devices"); width re-measured when it changes
     const far=cam.position.distanceTo(m.center)>Math.max(m.radius*9,homeDist*1.35)||(r.width<600&&id!==selId&&id!==hoverSite); /* phones: compact plates except the one in focus */if(lab.classList.contains('far')!==far){lab.classList.toggle('far',far);relayoutUntil=now+320;}
     {const fid=hoverLab&&hoverLab!=='__outside'?hoverLab:hoverSite??selId??(tourSites.size?[...tourSites][0]:undefined)??(level!=='city'?focus:undefined);const calm=Boolean(fid)&&id!==fid&&!tourSites.has(id);if(lab.classList.contains('calm')!==calm){lab.classList.toggle('calm',calm);relayoutUntil=now+320;}lab.classList.toggle('focus',id===fid);}
     const pin=id===selId||id===hoverSite||tourSites.has(id);
     place(lab,(v.x+1)/2*r.width,(1-v.y)/2*r.height,'bottom',PLATE,pin,[],true);lab.classList.toggle('sel',id===selId);lab.classList.toggle('hl',m.hl>.5);}
    if(outsideEl){v.copy(outsidePos).project(cam);if(!onScreen())outsideEl.style.display='none';else place(outsideEl,(v.x+1)/2*r.width,(1-v.y)/2*r.height,'bottom',PLATE);}
    // device tags + room names of the focused building (tags first: they name the gear; rooms step aside or fade)
    for(const [id,m] of metas){const it=m.interior;if(!it)continue;const a=id===focus&&it.group.visible?Math.min(1,layerMix(m.reveal).labels*3):0; /* the camera can settle at a third of the reveal: the names must be fully readable there */
     for(const q of it.pins){if(a<.02||q.place.floor!==it.floor){q.el.style.display='none';continue;}tmp.copy(q.p);tmp.y+=it.group.position.y;tmp.project(cam);if(tmp.z>=1||Math.abs(tmp.x)>1.02||Math.abs(tmp.y)>1.02){q.el.style.display='none';continue;}
      const sx=(tmp.x+1)/2*r.width,sy=(1-tmp.y)/2*r.height,star=q.place.id===hoverDev||tourDevs.has(q.place.id);
      if(place(q.el,sx,sy,'bottom',[[0,0],[0,-20],[0,20]],star)){q.el.style.opacity=a.toFixed(2);q.el.classList.toggle('w3d-tour',tourDevs.has(q.place.id));q.el.classList.toggle('hov',q.place.id===hoverDev);}}
     for(const q of it.rooms){if(a<.02||q.floor!==it.floor){q.el.style.display='none';continue;}tmp.copy(q.p).project(cam);if(tmp.z>=1||Math.abs(tmp.x)>1.02||Math.abs(tmp.y)>1.02){q.el.style.display='none';continue;}
      if(place(q.el,(tmp.x+1)/2*r.width,(1-tmp.y)/2*r.height,'center',[[0,0],[0,-22],[0,22],[0,-44],[0,44]]))q.el.style.opacity=a.toFixed(2);}}
    // WAN pills: along the arc, away from plates and tags and — if possible — off the buildings themselves
    const blds:Box[]=[];if(wanEls.length&&level!=='building')for(const m of metas.values()){let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9,ok=false;for(let i=0;i<8;i++){tmp.set(i&1?m.box.max.x:m.box.min.x,i&2?m.box.max.y:m.box.min.y,i&4?m.box.max.z:m.box.min.z).project(cam);if(tmp.z>=1)continue;ok=true;const px=(tmp.x+1)/2*r.width,py=(1-tmp.y)/2*r.height;x0=Math.min(x0,px);y0=Math.min(y0,py);x1=Math.max(x1,px);y1=Math.max(y1,py);}if(ok)blds.push({x:x0,y:y0,w:x1-x0,h:y1-y0});}
    let wanPlaced=false;
    for(const w of wanEls){if(level==='building'){w.el.style.display='none';continue;}const spots:[number,number][]=[];const [pw]=size(w.el,110,18);for(const q of [w.p,...w.alts]){v.copy(q).project(cam);if(onScreen())spots.push([Math.min(Math.max((v.x+1)/2*r.width,pw/2+4),r.width-pw/2-4),(1-v.y)/2*r.height]);}
     let done=false;for(const obst of [blds,[] as Box[]]){for(const [sx,sy] of spots){const [ww,hh]=size(w.el,110,18),q={x:sx-ww/2,y:sy-hh/2,w:ww,h:hh};if(free(q,4,obst)){placed.push(q);w.el.style.display='';w.el.classList.remove('hid');w.el.style.transform=`translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) translate(-50%,-50%)`;done=true;break;}}if(done)break;}
     // At city scale several arcs can project entirely beneath the building plates. Keep the
     // first reachable link near its apex, with the same collision and viewport guarantees.
     if(!done&&level==='city'&&spots.length&&!wanPlaced){const [sx,sy]=spots[0],[ww,hh]=size(w.el,110,18);
      for(const dy of [-26,-50,-74,26,50]){const q={x:sx-ww/2,y:sy+dy-hh/2,w:ww,h:hh};
       if(q.x<3||q.x+ww>r.width-3||q.y<38||q.y+hh>r.height-50||!free(q,4,blds))continue;
       placed.push(q);w.el.style.display='';w.el.classList.remove('hid');w.el.style.transform=`translate(${sx.toFixed(1)}px,${(sy+dy).toFixed(1)}px) translate(-50%,-50%)`;done=true;break;}}
     if(done)wanPlaced=true;
     if(!done){if(spots.length){w.el.style.display='';w.el.classList.add('hid');}else w.el.style.display='none';}}
    {const key=drag?.on?undefined:hoverLab??(hoverSite&&!(hoverSite===focus&&level==='building')?hoverSite:undefined);const le=key==='__outside'?outsideEl:key?labelEls.get(key):undefined;if(key&&le&&le.style.display!=='none'&&!le.classList.contains('hid')){const lr=le.getBoundingClientRect(),hr=el.getBoundingClientRect();card(key,lr.left-hr.left+lr.width/2,lr.bottom-hr.top);}else card();}
    window.__worldLabels={placed:placed.length,boxes:placed.map(q=>[Math.round(q.x),Math.round(q.y),Math.round(q.w),Math.round(q.h)])};}
   if(now-fpsT>1000){window.__world3d={fps:Math.round(frames*1000/(now-fpsT)),drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles};frames=0;fpsT=now;}};
  raf=requestAnimationFrame(loop);
  rebuild.current=()=>{build();applyLight(light);applyTags();selArc=-1;setSelWan(null);discCache=discs();needs=true;};fit.current=()=>{fitAll();needs=true;};
  return ()=>{unlook();offHl();devSil.geometry.dispose();devSilMat.dispose();offTour();clearTour();cancelAnimationFrame(raf);ro.disconnect();rig.dispose();timers.forEach(x=>clearTimeout(x));window.removeEventListener('pointermove',onWinMove);window.removeEventListener('pointerup',onWinUp);wanEls.forEach(w=>w.el.remove());outsideEl?.remove();
   labelsRef.current?.removeEventListener('wheel',fwdWheel);cv.removeEventListener('pointerdown',onDown);cv.removeEventListener('pointerup',onUp);cv.removeEventListener('pointermove',onMove);cv.removeEventListener('pointerleave',onLeave);cv.removeEventListener('dblclick',onDbl);cv.removeEventListener('keydown',onKey);
   for(const m of metas.values()){m.interior?.rooms.forEach(r=>r.el.remove());m.interior?.pins.forEach(r=>r.el.remove());}
   buildGen++;while(buildDisposables.length)buildDisposables.pop()!.dispose();
   disposeTree(root);disposables.forEach(x=>x.dispose());labelEls.forEach(e=>e.remove());renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove();rebuild.current=undefined;fit.current=undefined;window.__worldZoom=undefined;};
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 const rebuild=useRef<(()=>void)|undefined>(undefined),fit=useRef<(()=>void)|undefined>(undefined);
 const firstBoard=useRef(true);
 useEffect(()=>{if(firstBoard.current){firstBoard.current=false;return;}rebuild.current?.();},[p.board,p.showUnassigned]);

 const site=p.board.sites?.find(s=>s.id===sel),d=dev?p.board.devices.find(x=>x.id===dev):undefined;
 if(fallback)return <div className="w3d w3d-fallback"><p>3D needs WebGL, which is unavailable here. The 2D world map has the same information.</p></div>;
 const empty=!(p.board.sites??[]).length;
 const unassigned=p.board.devices.filter(x=>!x.site||!(p.board.sites??[]).some(s=>s.id===x.site)).length;
 const addFirst=(k:SiteKind)=>{const r=addSite(p.board,k,{});const tpl=r.site,spot=freeSpot(p.board,tpl.w,tpl.h);const b=addSite(p.board,k,{x:spot.x,y:spot.y}).board;p.onChange(b,`Added ${tpl.name}`);setTimeout(()=>fit.current?.(),60);};
 const focusSiteObj=zs.site?p.board.sites?.find(s=>s.id===zs.site):undefined,target=focusSiteObj??site;
 const short=(n:string)=>n.length>22?n.slice(0,21)+'…':n;
 const devSite=d?p.board.sites?.find(s=>s.id===d.site):undefined;
 return <div className="w3d" ref={host} data-zoom={zs.level} data-light={lightUi}>
  {empty&&!tourOn&&<EmptyWorld deviceCount={p.board.devices.length} onAdd={addFirst} onAuto={()=>{const b=autoAssignSites(p.board);p.onChange(b,`Auto-assigned devices into ${b.sites?.length??0} sites`);setTimeout(()=>fit.current?.(),60);}}/>}
  {empty&&tourOn&&p.board.devices.length>0&&<div className="w3d-nosites" role="status"><span>These devices are in no building yet.</span><button className="wv-primary" onClick={()=>{const b=autoAssignSites(p.board);p.onChange(b,`Auto-assigned devices into ${b.sites?.length??0} sites`);setTimeout(()=>fit.current?.(),60);}}>Turn them into sites</button></div>}
  <div className="w3d-labels" ref={labelsRef}/>
  <div className="w3d-tools">
   <nav className="w3d-crumbs" aria-label="Zoom level">
    <button className={zs.level==='city'?'on':''} aria-current={zs.level==='city'?'location':undefined} onClick={()=>{api.current?.setSel(undefined);fit.current?.();}} title="Fit the whole city">World</button>
    {target&&<><span aria-hidden>›</span><button className={zs.level!=='city'&&!(zone&&zs.level==='building')?'on':''} aria-current={zs.level!=='city'&&!(zone&&zs.level==='building')?'location':undefined} onClick={()=>api.current?.flyTo(target.id)} title={`Cutaway of ${target.name}`}><i className="w3d-crumb-dot" style={{background:target.color??SITE_STYLE[target.kind].color}}/>{short(target.name)}</button></>}
    {target&&crumbTrail(target,zone,zs.level).length>2&&<><span aria-hidden>›</span><button className="on" aria-current="location" title={`You are in ${zone}`}>{zone}</button></>}
    {focusSiteObj&&zs.level!=='city'&&<em className={`w3d-lvl lvl-${zs.level}`}>{LEVEL_LABEL[zs.level]}</em>}
   </nav>
   {target&&<button className="wv-primary w3d-open" onClick={()=>api.current?.open(target.id)} title="Glide into the building and open its workspace (double-click or Enter)">{target.kind==='datacenter'?'Open in Data Center':'Open in Network Builder'}</button>}
   {target&&p.onEditFloorPlan&&<button onClick={()=>p.onEditFloorPlan!(target.id,floorUi?.site===target.id?floorUi.floor:1)} title="Open Floor-Plan Studio to trace rooms, doors, elevators and stories">Floor plan</button>}
   {target&&<><input ref={mapFileRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden aria-label="Upload floor map directly in 3D city" onChange={async e=>{const file=e.target.files?.[0];e.target.value='';if(!file||!target)return;try{const img=await compressFloorImage(file);const fl=floorUi?.site===target.id?floorUi.floor:1;const existing=target.floorPlans?.find(x=>x.floor===1);const pxPerUnit=existing?.pxPerUnit??Math.max(0.5,img.widthPx/Math.max(80,target.w-20));const nb=attachFloorPlan(p.board,target.id,fl,{dataUrl:img.dataUrl,widthPx:img.widthPx,heightPx:img.heightPx,pxPerUnit,offsetX:existing?.offsetX??10,offsetY:existing?.offsetY??10,label:fl===1?'Ground':`Floor ${fl}`});p.onChange(nb,`Uploaded Floor ${fl} map directly onto ${target.name}`);}catch{/** ignore bad image */}}}/><button type="button" onClick={()=>mapFileRef.current?.click()} title="Upload a floor plan image directly onto this building in 3D City">Upload map</button></>}
   {zs.level!=='city'&&<button onClick={()=>api.current?.zoomOut()} title="Zoom back out (Esc)">Zoom out</button>}
   {!empty&&zs.level==='city'&&<div className="w3d-addbar" role="group" aria-label="City actions">
    <select aria-label="New building kind" value={addKind} onChange={e=>setAddKind(e.target.value as SiteKind)}>{(Object.keys(SITE_STYLE) as SiteKind[]).map(k=><option key={k} value={k}>{SITE_STYLE[k].label}</option>)}</select>
    <button onClick={()=>addFirst(addKind)} title="Add a building to the 3D city">+ Site</button>
    {unassigned>0&&<button onClick={()=>{const b=autoAssignSites(p.board);p.onChange(b,`Auto-assigned devices into ${b.sites?.length??0} sites`);setTimeout(()=>fit.current?.(),60);}} title="Group unassigned devices into buildings">Auto-assign ({unassigned})</button>}
    {target&&<button className="wv-danger" onClick={()=>{p.onChange(deleteSite(p.board,target.id),`Deleted site ${target.name} (devices kept unassigned)`);api.current?.setSel(undefined);}} title="Delete selected building (devices stay on the board)">Delete</button>}
   </div>}
   {p.onOpenTool&&<div className="w3d-tools-pop" ref={toolsPopRef}>
    <button type="button" aria-haspopup="menu" aria-expanded={toolsPop} onClick={()=>setToolsPop(o=>!o)} title="Pop out field test instruments (Cable certifier, OTDR, Light meter…)">Tools ▾</button>
    {toolsPop&&<div className="w3d-tools-menu" role="menu" aria-label="3D city field tools">
     {([['certifier','Cable certifier (copper)'],['olts','Light source & power meter (fiber)'],['otdr','OTDR fiber trace'],['vfl','Visual fault locator (650 nm)'],['tone','Tone & probe'],['crimp','Crimp & punch-down'],['labels','Label maker (TIA-606)']] as const).map(([tid,lbl])=>
      <button key={tid} type="button" role="menuitem" onClick={()=>{setToolsPop(false);p.onOpenTool!(tid,selWan?.cables[0]?.id);}}>{lbl}</button>)}
    </div>}
   </div>}
   {floorUi&&floorUi.site===zs.site&&<div className="w3d-floors" role="radiogroup" aria-label="Cutaway floor">{Array.from({length:floorUi.nf},(_,i)=>i+1).map(f=><button key={f} role="radio" aria-checked={f===floorUi.floor} className={f===floorUi.floor?'on':''} onClick={()=>api.current?.setFloor(floorUi.site,f)} title={`Cut the building at ${f===1?'the ground floor':`floor ${f}`}`}>{f===1?'G':f}</button>)}<small>Floor</small></div>}
  </div>
  {!empty&&<div className="w3d-light" role="radiogroup" aria-label="Lighting">{LIGHT_MODES.map(m=><button key={m} role="radio" aria-checked={lightUi===m} className={lightUi===m?'on':''} onClick={()=>api.current?.setLight(m)} title={`${LIGHTING[m].label} lighting`}>{LIGHTING[m].label}</button>)}
   <button className={`w3d-tags${tagsUi?' on':''}`} aria-pressed={tagsUi} onClick={()=>api.current?.setTags(!tagsUi)} title="Colour the WAN links by the VLAN or VRF they carry">VLAN / VRF</button>
   <button className={`w3d-pulse${pulseUi?' on':''}`} aria-pressed={pulseUi} onClick={()=>api.current?.setPulses(!pulseUi)} title="Animated data pulses along WAN links (pause automatically when you stop interacting; off with reduced motion)">Data pulses</button></div>}
  <div className="w3d-devtip" ref={tipRef} role="tooltip" style={{display:'none'}}/>
  <div className="w3d-sitecard" ref={cardRef} role="tooltip" style={{display:'none'}}/>
  <div className="w3d-drag" ref={ghostRef} aria-live="polite" style={{display:'none'}}/>
  {selWan&&!d&&<aside className="wv-callout w3d-callout w3d-wancallout" aria-label={`WAN connection ${selWan.siteA} to ${selWan.siteB}`}>
   <div className="wv-devcard">
    <header><span className="wv-role" style={{background:selWan.fibre?'#eab308':'#0369a1'}}/><div><b>{selWan.siteA} ↔ {selWan.siteB}</b><small>{selWan.label}{selWan.tagLabel?` · ${selWan.tagLabel}`:''}</small></div></header>
    <ul className="w3d-wan-list">{selWan.cables.slice(0,6).map(c=>{
     const da=p.board.devices.find(x=>x.id===c.a.device),db=p.board.devices.find(x=>x.id===c.b.device);
     const pa=da?portTitle(da,c.a.port):c.a.port,pb=db?portTitle(db,c.b.port):c.b.port;
     let up=true;try{up=linkDetail(p.board,c).up;}catch{/* keep default */}
     const isFo=c.media==='fiber';
     return <li key={c.id}>
      <div className="w3d-wan-row"><span><b>{pa}</b> ↔ <b>{pb}</b></span><span className={`w3d-wan-st ${up?'up':'down'}`}>{up?'Up':'Down'}</span></div>
      <div className="w3d-wan-meta"><small>{isFo?'Fiber':'Copper'} · {c.type??c.media}{c.label?` · ${c.label}`:''}</small>
       <span className="w3d-wan-acts">
        {p.onOpenTool&&<button type="button" onClick={()=>p.onOpenTool!(isFo?'otdr':'certifier',c.id)}>{isFo?'Test (OTDR)':'Test (Certifier)'}</button>}
        {p.onExplainCable&&<button type="button" onClick={()=>p.onExplainCable!(c.id)}>Explain</button>}
        {p.onInspectCable&&<button type="button" onClick={()=>p.onInspectCable!(c.id)}>Inspect</button>}
       </span></div>
     </li>;})}</ul>
   </div>
   <footer><button type="button" onClick={()=>clearArcRef.current()}>Close</button>{p.onOpenTool&&selWan.cables[0]&&(()=>{const pc=(selWan.fibre?selWan.cables.find(c=>c.media==='fiber'):selWan.cables[0])??selWan.cables[0];return <button type="button" className="wv-primary" onClick={()=>p.onOpenTool!(selWan.fibre?'otdr':'certifier',pc.id)}>{selWan.fibre?'Test fiber (OTDR)':'Test copper (Certifier)'}</button>;})()}</footer>
  </aside>}
  {d&&<aside className="wv-callout w3d-callout"><div className="wv-devcard"><header><span className="wv-role" style={{background:roleStyle(d,p.board).color}}/><div><b>{d.name}</b><small>{roleStyle(d,p.board).label} · {devSite?.name??'Outside any building'}</small></div></header>
   <label className="w3d-sitepick"><span>Site</span><select aria-label={`Site of ${d.name}`} value={d.site&&devSite?d.site:''} onChange={e=>{const r=moveDeviceToSite(p.board,d.id,e.target.value||null);if(r.message)p.onChange(r.board,r.message);}}>
    {(p.board.sites??[]).map(s=><option key={s.id} value={s.id}>{s.name} · {SITE_STYLE[s.kind].label}</option>)}<option value="">Outside any building</option></select></label>
   <p className="w3d-sitehint">Or drag its tag onto another building.</p></div><footer><button onClick={()=>setDev(undefined)}>Close</button><button onClick={()=>api.current?.focusDevice(d.id)}>Zoom to</button><button className="wv-primary" onClick={()=>{if(devSite)api.current?.open(devSite.id,d.id);else p.onOpenDevice(d.id);}}>{devSite?.kind==='datacenter'?'Open in Data Center':'Open in Network Builder'}</button></footer></aside>}
  <div className="w3d-hint">{zs.level==='city'?'Scroll toward a building to look inside · drag to orbit · right-drag to pan · double-click to open its workspace':'Hover a device for a summary · Enter or double-click to open its workspace · Esc zooms out'}</div>
  <div className="w3d-xfade" ref={fadeRef} aria-hidden/>
 </div>;
}
export type {Device};
