/* 3D data hall. Built from the DC model only:
   - cabinets with perforated front/rear doors (catalog perforation %), side panels, top cable-entry brushes, levelling feet;
   - hot/cold-aisle containment with roof panels and sliding end doors that open (click a door);
   - raised-floor airflow tiles (25 % perforated / 56 % grate) in the cold aisles; ladder rack with rungs, yellow fibre
     raceway with waterfalls and drops; busway with tap-off boxes and whips; CRAH/CDU/PDU with service-clearance decals;
   - overlays: inlet heat map, IR thermography (ironbow, from DCIM sensors) and tray-fill heat map;
   - Orbit or Walk mode (first-person: WASD/arrows + drag to look; reduced motion: one tile per key press);
   - "Watch it get built" in 3D: the same 9 steps as the 2D sequence, scrubbable, cabinets rolling in from the dock.
   Props: {board, siteId, hallId?, heatMap?, onPickRack?, onOpenRack?} (onOpenRack wins over onPickRack: open the elevation). */
import {useDark} from '../ui/theme.ts';
import {hlTokens} from '../graphics/hlTokens';
import {studioEnvironment} from '../graphics/studioEnv';
import {useEffect,useMemo,useRef,useState} from 'react';
import {silhouetteGlow,renderGlows} from '../motion/glow';
import * as T from 'three';
import {CameraRig,type CameraPose} from '../motion/camera.ts';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {deviceUnits,type Board} from '../board.ts';
import {addPortHitTargets,portFromHits,sceneAppliance,type SceneAppliance} from '../sceneCableAnchors.ts';
import {CABINETS,CDUS,COOLING_UNITS,TILE_AIRFLOW} from './catalog.ts';
import {allSlots,calc,crahRect,fibreY,labelOf,dcSite,perfTilesOf,readDc,rowRect,serviceZone,COLD_AISLE_M,HOT_AISLE_M,TRAY_HEIGHT_M,type Rect} from './model.ts';
import {dcimTelemetry} from './dcim.ts';
import {alongPath,buildSteps,rollInPath,rollProgress} from './buildseq.ts';
import {hallContact,hallFloor,hallPanel,hasHallDoor} from './hallFinish.ts';
import {ironbow,irTemps,trayFillColor,walkMove} from './hall3d.ts';

export type DcHall3DProps={board:Board;siteId:string;hallId?:string;heatMap?:boolean;onPickRack?:(rackId:string)=>void;onOpenRack?:(rackId:string)=>void;/** v40 port card: pointer over a port socket of the detailed (selected / nearest) rack, with its projected screen rect; port null = left it. */onPortHover?:(deviceId:string,port:string|null,rect?:{x:number;y:number;w:number;h:number})=>void;/** Fix the pixel ratio (disables adaptive resolution). */fixedPixelRatio?:number};
type Overlay='none'|'heat'|'ir'|'tray';
const heatColor=(c:number)=>{const t=Math.max(0,Math.min(1,(c-18)/17));return new T.Color().setHSL((1-t)*.62,.75,.55);};
const ease=(x:number)=>x<=0?0:x>=1?1:x*x*(3-2*x);
/** Perforated sheet as an alpha map: `openPct` % of the area is holes. */
function perfTexture(openPct:number,cols=8,rows=16):T.Texture|undefined{
 if(typeof document==='undefined')return;const cv=document.createElement('canvas');cv.width=128;cv.height=256;const x=cv.getContext('2d');if(!x)return;
 x.fillStyle='#fff';x.fillRect(0,0,128,256);x.fillStyle='#000';const cw=128/cols,ch=256/rows,r=Math.sqrt(Math.max(.05,openPct/100)*cw*ch/Math.PI);
 for(let i=0;i<cols;i++)for(let j=0;j<rows;j++){x.beginPath();x.arc((i+.5)*cw+(j%2?cw/2:0)-(j%2?cw/4:0),(j+.5)*ch,Math.min(r,cw*.48),0,Math.PI*2);x.fill();}
 const t=new T.CanvasTexture(cv);t.wrapS=t.wrapT=T.RepeatWrapping;return t;
}
/** Merge every static, visible mesh under `root` into one mesh per (material, 4 × 8 m chunk) so the hall draws in a
    few dozen calls and whole chunks frustum-cull in walk mode. Originals stay (hidden) so raycast picking still works. */
/** Software rasterisers (SwiftShader, llvmpipe) pay heavily for MSAA: detect once and skip antialiasing there. */
let softGL:boolean|undefined;
function isSoftwareGL():boolean{
 if(softGL!==undefined)return softGL;try{const c=document.createElement('canvas'),gl=c.getContext('webgl2')??c.getContext('webgl');const ext=gl?.getExtension('WEBGL_debug_renderer_info'),r=gl&&ext?String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)):'';softGL=/swiftshader|llvmpipe|software/i.test(r);gl?.getExtension('WEBGL_lose_context')?.loseContext();}catch{softGL=false;}return softGL;
}
const farTwin=new WeakMap<T.Material,T.Material>();
type Lod={near:T.Mesh;far:T.Mesh;c:T.Vector3};
function mergeStatic(scene:T.Scene,root:T.Object3D,exclude:Set<T.Object3D>,chunk:[number,number]=[4,8],lods:Lod[]=[]):number{
 root.updateMatrixWorld(true);const buckets=new Map<string,{mat:T.Material;geos:T.BufferGeometry[]}>(),v=new T.Vector3();let merged=0;
 root.traverse(o=>{const m=o as T.Mesh;if(!m.isMesh||(m as unknown as T.InstancedMesh).isInstancedMesh||!m.visible||exclude.has(m)||Array.isArray(m.material))return;
  for(let a:T.Object3D|null=m.parent;a;a=a.parent){if(!a.visible||exclude.has(a))return;}
  m.getWorldPosition(v);const key=`${(m.material as T.Material).uuid}|${Math.floor(v.z/chunk[0])}|${Math.floor(v.x/chunk[1])}`;let b=buckets.get(key);if(!b){b={mat:m.material as T.Material,geos:[]};buckets.set(key,b);}
  const gg=m.geometry.index?m.geometry.clone():m.geometry.clone();gg.applyMatrix4(m.matrixWorld);for(const k of Object.keys(gg.attributes))if(!['position','normal','uv','color'].includes(k))gg.deleteAttribute(k);b.geos.push(gg);m.visible=false;merged++;});
 for(const b of buckets.values()){const sig=(x:T.BufferGeometry)=>Object.keys(x.attributes).sort().join()+(x.index?'i':'n');const groups=new Map<string,T.BufferGeometry[]>();for(const x of b.geos){const k=sig(x);groups.set(k,[...(groups.get(k)??[]),x]);}
  for(const gs of groups.values()){const mg=mergeGeometries(gs,false);gs.forEach(x=>x.dispose());if(!mg)continue;const mesh=new T.Mesh(mg,b.mat);mesh.userData.merged=true;scene.add(mesh);
   // LOD: alpha-tested perforations (doors, floor grates) are costly to rasterise; beyond ~14 m a solid twin draws instead
   const am=b.mat as T.MeshLambertMaterial;if(am.alphaMap||am.map?.name==='hall-door'){let twin=farTwin.get(am);if(!twin){twin=new T.MeshLambertMaterial({color:am.color.clone().multiplyScalar(am.alphaMap?.92:.34),side:am.side});farTwin.set(am,twin);}const far=new T.Mesh(mg,twin);far.visible=false;scene.add(far);mg.computeBoundingSphere();lods.push({near:mesh,far,c:mg.boundingSphere!.center.clone()});}}}
 return merged;
}
export function DcHall3D({board,siteId,hallId,heatMap:heat0=false,onPickRack,onOpenRack,onPortHover,fixedPixelRatio}:DcHall3DProps){
 const dark=useDark();
 const host=useRef<HTMLDivElement>(null),[overlay,setOverlay]=useState<Overlay>(heat0?'heat':'none'),[fallback,setFallback]=useState(false);
 const [view,setView]=useState<'orbit'|'walk'>('orbit'),[buildT,setBuildT]=useState<number|null>(null),[play,setPlay]=useState(false),[hint,setHint]=useState('');
 const reduced=useMemo(()=>typeof matchMedia!=='undefined'&&matchMedia('(prefers-reduced-motion: reduce)').matches,[]);
 const [selRack,setSelRack]=useState<{rackId:string|null;label:string}|null>(null),selRef=useRef(selRack);selRef.current=selRack;
 const rigRef=useRef<{frameSel:()=>void;frameHall:()=>void}|undefined>(undefined);
 const bref=useRef<number|null>(null);bref.current=buildT;const vref=useRef(view);vref.current=view;
 const m=readDc(dcSite(board,siteId)),hall=m?.halls.find(h=>h.id===hallId)??m?.halls[0],steps=useMemo(()=>hall?buildSteps(hall):[],[hall]);
 // v39: the scene is built from a structural key, never from object identity — the parent re-renders every second
 // (realtime clock) and hands new `board` / callback objects; those must not tear the WebGL scene down.
 const cbRef=useRef({onPickRack,onOpenRack,onPortHover});cbRef.current={onPickRack,onOpenRack,onPortHover};
 const boardRef=useRef(board);boardRef.current=board;
 const buildKey=useMemo(()=>{if(!m||!hall)return '';const ids=new Set(hall.rows.flatMap(r=>r.racks.map(x=>x.rackId).filter(Boolean)));
  const devs=board.devices.filter(d=>d.rack&&ids.has(d.rack)).map(d=>`${d.id}:${d.rack}:${d.unit}:${d.modelKey??d.kind}:${d.power===false?0:1}`).sort().join('|');
  return `${siteId}#${JSON.stringify(hall)}#${JSON.stringify(m.facility??null)}#${JSON.stringify(m.setpoints??null)}#${m.electrical.topology}#${devs}`;},[board,siteId,m,hall]);
 // camera / walk pose survive a rebuild (overlay toggles, real edits); reset only when the hall changes
 const poseRef=useRef<{hall:string;walker?:{x:number;z:number;yaw:number;pitch:number};cam?:CameraPose}>({hall:''});
 // build playback clock
 useEffect(()=>{if(!play||buildT===null)return;let raf=0,last=performance.now();const f=(now:number)=>{const dt=(now-last)/1000;last=now;setBuildT(t=>{const n=Math.min(9,(t??0)+dt*.3);if(n>=9)setPlay(false);return reduced?Math.ceil(n):n;});raf=requestAnimationFrame(f);};raf=requestAnimationFrame(f);return()=>cancelAnimationFrame(raf);},[play,buildT===null,reduced]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{
  const el=host.current;if(!el||!m||!hall)return;const board=boardRef.current;
  if(poseRef.current.hall!==hall.id)poseRef.current={hall:hall.id};const pose=poseRef.current;
  const c=calc(board,siteId),rc=new Map(c?.racks.map(r=>[r.slotId,r])),tel=overlay==='ir'?dcimTelemetry(board,siteId,{t:14*3600}):undefined,ir=tel?irTemps(tel):undefined;
  let renderer:T.WebGLRenderer;try{renderer=new T.WebGLRenderer({antialias:view!=='walk'&&!isSoftwareGL(),powerPreference:'high-performance'});}catch{setFallback(true);return;}
  const maxPr=fixedPixelRatio??Math.min(view==='walk'?(isSoftwareGL()?.75:1.25):2,window.devicePixelRatio||1);let pr=maxPr;renderer.setPixelRatio(pr);el.appendChild(renderer.domElement);
  const IR=overlay==='ir',scene=new T.Scene();scene.background=new T.Color(IR?0x05060a:dark?0x202c33:0xe9eef2);
  if(!IR){scene.environment=studioEnvironment(renderer);(scene as T.Scene&{environmentIntensity?:number}).environmentIntensity=.32;} // v45: soft studio reflections on rack steel / doors (light touch; IR stays flat)
  scene.add(new T.HemisphereLight(IR?0xffffff:0xf3f8ff,IR?0xc5ced3:0xabbacf,IR?.4:1.55));const key=new T.DirectionalLight(IR?0xffffff:0xfff5e7,IR?.3:1.85);key.position.set(20,40,25);scene.add(key);
  if(!IR){const rim=new T.DirectionalLight(0xc9e4ff,.8);rim.position.set(-12,6,-9);scene.add(rim);}
  const cx=hall.x+hall.w/2,cz=hall.y+hall.d/2,g=new T.Group();g.position.set(-cx,0,-cz);scene.add(g);
  const mats=new Map<string,T.Material>(),mat=(color:number,o:Partial<T.MeshStandardMaterialParameters>={})=>{const k=`${color}|${JSON.stringify(o)}`;let mm=mats.get(k);if(!mm){mm=IR&&!o.vertexColors?new T.MeshBasicMaterial({color:o.transparent?color:0x101624,transparent:o.transparent,opacity:o.opacity,side:o.side}):new T.MeshLambertMaterial({color,...(({roughness:_r,metalness:_m,...rest})=>rest)(o) as T.MeshLambertMaterialParameters});mats.set(k,mm);}return mm;};
  const finishes=new Set<T.Texture>(),keep=<U extends T.Texture|undefined>(t:U)=>{if(t)finishes.add(t);return t;};
  const panelMap=IR?undefined:keep(hallPanel()),paint=new Map<number,T.Material>();
  // A small direct-light highlight on folded sheet metal; leave overlays and IR unmodified.
  const steel=(color:number)=>{if(IR)return mat(color);let m=paint.get(color);if(!m){m=new T.MeshPhongMaterial({color,map:panelMap,specular:0x323d4b,shininess:18});paint.set(color,m);}return m;};
  const irMats=new Map<number,T.Material>(),irMat=(c2:number)=>{const k=Math.round(c2*2)/2;let mm=irMats.get(k);if(!mm){mm=new T.MeshBasicMaterial({color:new T.Color(...ironbow(k))});irMats.set(k,mm);}return mm;},irVc=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide});
  const staged:{o:T.Object3D;at:number}[]=[],roll:{o:T.Object3D;path:[number,number][];i:number;n:number}[]=[];
  const stage=(o:T.Object3D,step:number,frac=0)=>{staged.push({o,at:step+Math.min(.95,frac)});return o;};
  const box=(w:number,h:number,d:number,x:number,y:number,z:number,mt:T.Material,parent:T.Object3D=g)=>{const b=new T.Mesh(new T.BoxGeometry(w,h,d),mt);b.position.set(x+w/2,y+h/2,z+d/2);parent.add(b);return b;};
  // ── 0 slab, grid, mesh bonding ──
  const floor=IR?mat(0xf4f6f8):new T.MeshLambertMaterial({map:keep(hallFloor(hall.w,hall.d)),...(dark?{color:0x5b6a72}:{})});
  stage(box(hall.w,.02,hall.d,hall.x,-.02,hall.y,floor),0);
  if(IR){const pts:number[]=[];for(let x=0;x<=hall.w+1e-6;x+=.6)pts.push(hall.x+x,.002,hall.y,hall.x+x,.002,hall.y+hall.d);for(let z=0;z<=hall.d+1e-6;z+=.6)pts.push(hall.x,.002,hall.y+z,hall.x+hall.w,.002,hall.y+z);
   const gg=new T.BufferGeometry();gg.setAttribute('position',new T.Float32BufferAttribute(pts,3));stage(g.add(new T.LineSegments(gg,new T.LineBasicMaterial({color:0x1e293b}))).children.at(-1)!,0);}
  // One shared contact decal, merged by the existing chunk pass. Keep it out of the rack's
  // selection bounds; during construction only, parent it to the moving cabinet instead.
  const shade=IR?null:new T.MeshBasicMaterial({map:keep(hallContact()),transparent:true,depthWrite:false});
  const ground=(x:number,z:number,w:number,d:number,group?:T.Group,frac=0)=>{
   if(!shade)return;const moving=group&&bref.current!==null,geo=new T.PlaneGeometry(w*1.7,d*1.7);
   // Service units can sit against a slab edge. Crop the decal there without stretching its falloff.
   if(!moving){const {position,uv}=geo.attributes;
    for(let i=0;i<4;i++){
     const u=T.MathUtils.clamp(position.getX(i),hall.x-x-w/2,hall.x+hall.w-x-w/2),v=T.MathUtils.clamp(position.getY(i),z+d/2-hall.y-hall.d,z+d/2-hall.y);
     position.setXY(i,u,v);uv.setXY(i,.5+u/(w*1.7),.5+v/(d*1.7));
    }}
   const p=new T.Mesh(geo,shade);p.rotation.x=-Math.PI/2;p.position.set((moving?0:x)+w/2,.003,(moving?0:z)+d/2);p.renderOrder=-1;
   (moving?group:g).add(p);if(!group)stage(p,2,frac);
  };
  const wall=IR?new T.MeshBasicMaterial({color:0x4b5563}):mat(0xdfe5ea,{transparent:true,opacity:.6});for(const w of [box(hall.w,.6,.1,hall.x,0,hall.y-.1,wall),box(.1,.6,hall.d,hall.x-.1,0,hall.y,wall),box(.1,.6,hall.d,hall.x+hall.w,0,hall.y,wall)])stage(w,0);
  // ── 1 raised-floor airflow tiles in each cold aisle (or sealed slab) ──
  const tiles=perfTilesOf(hall);
  if(tiles){const tex=perfTexture(tiles.openPct,6,6),tm=new T.MeshLambertMaterial({color:IR?0x1d4ed8:0x9aa5b1,alphaMap:tex,alphaTest:.5,transparent:false}),under=mat(0x334155);
   for(const row of hall.rows){const rr=rowRect(row),fz=row.facing==='south'?rr.y+rr.d:rr.y-COLD_AISLE_M;let x=row.x;row.racks.forEach((s,i)=>{const w=CABINETS[s.cabinet].widthMm/1000;for(let k=0;k<tiles.perRack;k++){const tx=x+(w-.58)/2,tz=row.facing==='south'?fz+.02+k*.6:fz+COLD_AISLE_M-.6-k*.6+.02;if(k>=2)return;
     stage(box(.58,.004,.58,tx,.002,tz,under),1,i/row.racks.length);const t2=box(.58,.012,.58,tx,.007,tz,tm);t2.userData.tile=true;stage(t2,1,i/row.racks.length);}x+=w;});}}
  // ── 2 cooling & electrical gear + service clearances ──
  // service clearance = floor marking, not floor tiles: diagonal yellow hatching + a solid border line (as painted on site)
  const hatch=(()=>{const c=document.createElement('canvas');c.width=c.height=64;const x=c.getContext('2d');if(x){x.strokeStyle='#eab308';x.lineWidth=10;for(let i=-64;i<128;i+=32){x.beginPath();x.moveTo(i,64);x.lineTo(i+64,0);x.stroke();}}const t=new T.CanvasTexture(c);t.wrapS=t.wrapT=T.RepeatWrapping;return t;})();
  const edgeMat=new T.LineBasicMaterial({color:0xca8a04}),zone=(r:Rect)=>{const tx=hatch.clone();tx.needsUpdate=true;tx.repeat.set(r.w/.35,r.d/.35);
   const p=new T.Mesh(new T.PlaneGeometry(r.w,r.d),new T.MeshBasicMaterial({map:tx,transparent:true,opacity:IR?.12:.45,depthWrite:false}));p.rotation.x=-Math.PI/2;p.position.set(r.x+r.w/2,.006,r.y+r.d/2);g.add(p);stage(p,2);
   const e=new T.LineSegments(new T.EdgesGeometry(new T.PlaneGeometry(r.w,r.d)),edgeMat);e.rotation.x=-Math.PI/2;e.position.set(r.x+r.w/2,.007,r.y+r.d/2);g.add(e);stage(e,2);};
  // controller screens + status LEDs on each unit's service face (where the operator stands)
  const scr=new T.MeshBasicMaterial({color:0x0b1f33}),scrTxt=new T.MeshBasicMaterial({color:0x38bdf8}),ledOk=new T.MeshBasicMaterial({color:0x22c55e}),ledBad=new T.MeshBasicMaterial({color:0xef4444});
  const panel=(b:Rect,z:Rect,y:number,bad:boolean,step:number)=>{const nx=z.x>=b.x+b.w-1e-6?1:z.x+z.w<=b.x+1e-6?-1:0,nz=z.y>=b.y+b.d-1e-6?1:z.y+z.d<=b.y+1e-6?-1:0,cx2=b.x+b.w/2+nx*(b.w/2+.006),cz2=b.y+b.d/2+nz*(b.d/2+.006),rot=nx?Math.PI/2*nx:nz<0?Math.PI:0;
   const grpP=new T.Group();grpP.position.set(cx2+(nz?-.2:0),y,cz2+(nx?.2:0));grpP.rotation.y=rot;g.add(grpP);stage(grpP,step);
   const sc=new T.Mesh(new T.PlaneGeometry(.26,.16),scr);grpP.add(sc);const line=new T.Mesh(new T.PlaneGeometry(.18,.025),scrTxt);line.position.set(-.02,.03,.001);grpP.add(line);const line2=line.clone();line2.position.set(-.04,-.02,.001);line2.scale.x=.6;grpP.add(line2);
   const led=new T.Mesh(new T.CircleGeometry(.018,10),bad?ledBad:ledOk);led.position.set(.17,0,.001);grpP.add(led);};
  const labelMats:T.Material[]=[];
  const label=(text:string,x:number,y:number,z:number,step:number)=>{if(typeof document==='undefined')return;const cv2=document.createElement('canvas');cv2.width=256;cv2.height=64;const c2=cv2.getContext('2d');if(!c2)return;
   c2.fillStyle='rgba(255,255,255,.92)';c2.strokeStyle='#94a3b8';c2.lineWidth=3;c2.beginPath();c2.roundRect?.(2,2,252,60,10);c2.fill();c2.stroke();c2.fillStyle='#0f172a';c2.font=IR?'600 28px system-ui':'700 36px system-ui';c2.textAlign='center';c2.textBaseline='middle';if(IR)c2.fillText(text.slice(0,16),128,33);else c2.fillText(text.slice(0,16),128,33,238);
   const mt=new T.SpriteMaterial({map:keep(new T.CanvasTexture(cv2)),depthTest:true,transparent:true});labelMats.push(mt);const sp2=new T.Sprite(mt);const width=IR||view==='walk'?1.1:text.length>8?2.05:1.32;sp2.scale.set(width,IR?.28:width/4,1);sp2.position.set(x,y,z);sp2.renderOrder=10;g.add(sp2);stage(sp2,step);};
  hall.crah.forEach((u,i)=>{const spec=COOLING_UNITS[u.model],cr=crahRect(u),tc=tel?.crah.find(x=>x.id===u.id);const b=box(cr.w,1.95,cr.d,cr.x,0,cr.y,IR?new T.MeshBasicMaterial({color:0x4b5563}):steel(0xe5edf3));stage(b,2,i*.1);ground(cr.x,cr.y,cr.w,cr.d,undefined,i*.1);
   if(!(u.rot===90||u.rot===270))stage(box((spec?.widthMm??2550)/1000-.1,1.4,.01,u.x+.05,.3,u.rot===180?u.y-.005:u.y+(spec?.depthMm??900)/1000,IR&&tc?irMat(tc.supplyC):mat(0x94a3b8)),2,i*.1);const zc=serviceZone(hall,'crah',cr);zone(zc);if(!IR)panel(cr,zc,1.45,false,2);label(`CRAH-${String(i+1).padStart(2,'0')} · ${u.kW} kW`,cr.x+cr.w/2,2.25,cr.y+cr.d/2,2);});
  for(const cd of hall.cdus??[]){const sp=CDUS[cd.model],w=(sp?.widthMm??600)/1000,d=(sp?.depthMm??1200)/1000;stage(box(w,2,d,cd.x,0,cd.y,steel(0x67e8f9)),2);ground(cd.x,cd.y,w,d);const zc=serviceZone(hall,'cdu',{x:cd.x,y:cd.y,w,d});zone(zc);if(!IR)panel({x:cd.x,y:cd.y,w,d},zc,1.5,false,2);label(`CDU ${cd.row??''}`.trim(),cd.x+w/2,2.3,cd.y+d/2,2);}
  for(const p of hall.pdus){stage(box(.8,1.9,1.2,p.x,0,p.y,steel(p.side==='A'?0x93b4f5:0xf8b98a)),2);ground(p.x,p.y,.8,1.2);{const zc=serviceZone(hall,p.kind==='rpp'?'rpp':'pdu',{x:p.x,y:p.y,w:.8,d:1.2});zone(zc);if(!IR)panel({x:p.x,y:p.y,w:.8,d:1.2},zc,1.5,false,2);label(labelOf(m,p.id).split(' · ')[0],p.x+.4,2.2,p.y+.6,2);}}
  // ── 3 cabinets roll in (groups: body, side panels, perforated doors, top brush, feet; 8 equipment + LEDs) ──
  const heatPlane=new Map<string,T.Mesh>(),doorMesh=new Map<string,T.Mesh>(),doorInst=new Map<string,{im:T.InstancedMesh;i:number;m:T.Matrix4}>();
  const pick:T.Object3D[]=[],slots=allSlots(m).filter(p=>p.hall.id===hall.id),body=steel(0x374353),side=steel(0x536475),planned=mat(0xcbd5e1,{transparent:true,opacity:.45}),brush=mat(0x0b0f14),feetM=mat(0x111827),equip=mat(0x1f2937),led=new T.MeshBasicMaterial({color:0x22c55e});
  const doorMats=new Map<number,T.Material>(),doorMat=(pct:number)=>{let d=doorMats.get(pct);if(!d){
   if(IR){const tx=perfTexture(pct||1);tx?.repeat.set(3,8);d=new T.MeshLambertMaterial({color:0x101624,alphaMap:tx,alphaTest:.5});}
   else d=new T.MeshLambertMaterial({color:0x8295a8,map:keep(hallPanel(pct)),alphaTest:.38});
   doorMats.set(pct,d);}return d;};
  const irFront=(t:[number,number,number],w:number,h:number)=>{const geo=new T.PlaneGeometry(w,h,1,2),cols:number[]=[];const pos=geo.attributes.position;for(let i=0;i<pos.count;i++){const yy=pos.getY(i)/h+.5,c2=yy<.25?t[0]:yy<.75?t[1]:t[2];cols.push(...ironbow(c2));}geo.setAttribute('color',new T.Float32BufferAttribute(cols,3));return new T.Mesh(geo,irVc);};
  slots.forEach((p,i)=>{const s=p.slot,row=p.row,cab=CABINETS[s.cabinet],w=cab.widthMm/1000,d=cab.depthMm/1000,h=Math.min(2.3,cab.heightMm/1000),r=rc.get(s.id),grp=new T.Group(),south=row.facing==='south';
   g.add(grp);grp.userData.slot={rackId:s.rackId,label:s.label??s.id};grp.position.set(p.rect.x,0,p.rect.y);stage(grp,3,i/Math.max(1,slots.length));roll.push({o:grp,path:rollInPath(hall,p),i,n:slots.length});
   const built=Boolean(s.rackId),bm=!built?planned:overlay==='heat'&&r?mat(heatColor(r.inletC).getHex()):body;
   for(const [fx,fz] of [[.04,.04],[w-.1,.04],[.04,d-.08],[w-.1,d-.08]])box(.05,.04,.05,fx,0,fz,feetM,grp);
   const b=box(w-.02,h-.04,d-.04,.01,.04,.02,bm,grp);b.userData.rackId=s.rackId;pick.push(b);
   if(built){ground(p.rect.x,p.rect.y,w,d,grp);box(.012,h-.06,d-.06,0,.05,.03,side,grp);box(.012,h-.06,d-.06,w-.012,.05,.03,side,grp);
    {const rz=fibreY(row)-row.y;box(w*.5,.012,.14,w*.25,h,Math.max(.03,Math.min(d-.17,rz-.07)),brush,grp);}/* top cable-entry brush, under the fibre raceway drop */
    const fzD=south?d-.005:.005,rzD=south?.005:d-.005;
    if(IR&&ir?.get(s.id)){const t=ir.get(s.id)!,f=irFront(t.front,w-.06,h-.1);f.position.set(w/2,.04+(h-.1)/2,fzD+(south?.004:-.004));grp.add(f);const rr2=irFront([t.rear,t.rear,t.rear+1],w-.06,h-.1);rr2.position.set(w/2,.04+(h-.1)/2,rzD+(south?-.004:.004));grp.add(rr2);}
    // Inlet heat: tint the front (cold-aisle) door by the rack's inlet temperature, so the colour shows from the aisle
    if(overlay==='heat'&&r){const hp=new T.Mesh(new T.PlaneGeometry(w-.06,h-.1),new T.MeshBasicMaterial({color:heatColor(r.inletC),transparent:true,opacity:.8}));hp.position.set(w/2,.04+(h-.1)/2,fzD+(south?.004:-.004));if(!south)hp.rotation.y=Math.PI;hp.name='inlet heat';if(s.rackId)heatPlane.set(s.rackId,hp);grp.add(hp);}
    if(hasHallDoor(cab))for(const [zz,pct,out] of [[fzD,cab.perforationPct,south?1:-1],[rzD,cab.perforationPct,south?-1:1]] as const){const dp=new T.Mesh(new T.PlaneGeometry(w-.06,h-.1),doorMat(pct));dp.position.set(w/2,.04+(h-.1)/2,zz);if(out<0)dp.rotation.y=Math.PI;dp.userData.rackId=s.rackId;if(zz===fzD&&s.rackId){dp.userData.frontDoor=s.rackId;doorMesh.set(s.rackId,dp);}grp.add(dp);pick.push(dp);}
    const eq=box(w-.12,(h-.3)*Math.min(1,Math.max(.2,(r?.uUsed??10)/Math.max(1,r?.uTotal??42))),d-.3,.06,.15,.15,equip,grp);stage(eq,8,i/Math.max(1,slots.length));
    for(let k=0;k<4;k++){const l=new T.Mesh(new T.BoxGeometry(.02,.02,.005),led);l.position.set(w-.12,.3+k*.25,south?d-.02:.02);grp.add(l);stage(l,8,i/Math.max(1,slots.length));}}
  });
  // ── 4 containment: roof + sliding end doors (click to open) ──
  const glass=new T.MeshLambertMaterial({color:hall.containment==='hot'?0xfca5a5:0x93c5fd,transparent:true,opacity:IR?.08:.22,side:T.DoubleSide,depthWrite:false}),leafMat=new T.MeshLambertMaterial({color:0x64748b,transparent:true,opacity:.55,side:T.DoubleSide,depthWrite:false});
  const leaves:{o:T.Object3D;aisle:string;closedZ:number;dir:number;travel:number}[]=[],openAisles=new Set<string>(),doorRects:{aisle:string;r:Rect}[]=[];
  for(let i=0;i<hall.rows.length;i++){const a=hall.rows[i],ra=rowRect(a),top=Math.min(2.3,CABINETS[a.racks[0]?.cabinet]?.heightMm/1000||2.1);let z0:number|undefined,dz=0;
   if(hall.containment==='cold'&&a.facing==='south'&&hall.rows[i+1]){z0=ra.y+ra.d;dz=rowRect(hall.rows[i+1]).y-z0;}
   if(hall.containment==='hot'&&a.facing==='south'){z0=ra.y-HOT_AISLE_M;dz=HOT_AISLE_M;}
   if(z0===undefined||dz<=0)continue;const aisle=`aisle-${a.id}`;
   const roof=new T.Mesh(new T.PlaneGeometry(ra.w,dz),glass);roof.rotation.x=-Math.PI/2;roof.position.set(ra.x+ra.w/2,top+.03,z0+dz/2);g.add(roof);stage(roof,4);
   for(const ex of [ra.x,ra.x+ra.w]){doorRects.push({aisle,r:{x:ex-.05,y:z0,w:.1,d:dz}});const frame=box(.05,top,.05,ex-.025,0,z0,mat(0x1f2937));stage(frame,4);stage(box(.05,top,.05,ex-.025,0,z0+dz-.05,mat(0x1f2937)),4);
    for(const dir of [-1,1]){const leaf=new T.Mesh(new T.PlaneGeometry(dz/2-.02,top-.1),leafMat);leaf.rotation.y=Math.PI/2;const cz2=z0+dz/2+dir*dz/4;leaf.position.set(ex,(top-.1)/2,cz2);leaf.userData.aisle=aisle;g.add(leaf);stage(leaf,4);pick.push(leaf);leaves.push({o:leaf,aisle,closedZ:cz2,dir,travel:dz/2-.05});}}}
  // ── 5 busway + tap-off boxes + whips ──
  for(const bw of hall.busways){const [a,b2]=[bw.path[0],bw.path.at(-1)!],len=Math.hypot(b2[0]-a[0],b2[1]-a[1]),by=TRAY_HEIGHT_M-.25;stage(box(len,.12,.15,Math.min(a[0],b2[0]),by,a[1]-.075,mat(0xd0473b,{metalness:.4})),5);
   const row=hall.rows.find(r=>bw.id.endsWith(`-${r.name}-${bw.side}`)||bw.id.includes(`-bus-${r.name}-`));if(!row)continue;let x=row.x;row.racks.forEach((s,i)=>{const w=CABINETS[s.cabinet].widthMm/1000,top=Math.min(2.3,CABINETS[s.cabinet].heightMm/1000);
    stage(box(.18,.16,.2,x+w/2-.09,by-.16,a[1]-.1,mat(0x9ca3af)),5,i/row.racks.length);if(s.rackId){const wl=by-.16-top;if(wl>.05){const cyl=new T.Mesh(new T.CylinderGeometry(.012,.012,wl,6),mat(0x111827));cyl.position.set(x+w/2,top+wl/2,a[1]);g.add(cyl);stage(cyl,5,i/row.racks.length);}}x+=w;});}
  // ── 6 ladder rack (rails + rungs) and fibre raceway (channel, waterfalls, drops); tray-fill heat map ──
  const fill=new Map(c?.trays.map(t=>[t.id,t.fillPct])??[]);
  const clipX=(x:number)=>Math.min(hall.x+hall.w-.05,Math.max(hall.x+.05,x)),clipZ=(z:number)=>Math.min(hall.y+hall.d-.05,Math.max(hall.y+.05,z));
  // ladder rack runs along the hall's axes (rows / cross-aisles), never diagonally: a diagonal leg becomes an L (along x, then z)
  const ortho=(p:[number,number][]):[number,number][]=>p.flatMap((q,i)=>{if(!i)return [q];const a=p[i-1];return Math.abs(q[0]-a[0])>.05&&Math.abs(q[1]-a[1])>.05?[[q[0],a[1]] as [number,number],q]:[q];});
  for(const t0 of hall.trays){const t={...t0,path:ortho(t0.path.map(([x,z])=>[clipX(x),clipZ(z)] as [number,number]))},y=t.heightM??TRAY_HEIGHT_M,w=t.widthMm/1000,col=overlay==='tray'?trayFillColor(fill.get(t.id)??t.fillPct):t.kind==='fibre-raceway'?0xf2c200:0x8a96a3,tm=mat(col,{roughness:.6});
   for(let i=1;i<t.path.length;i++){const [a,b2]=[t.path[i-1],t.path[i]],dx=b2[0]-a[0],dz2=b2[1]-a[1],len=Math.hypot(dx,dz2);if(len<.01)continue;const seg=new T.Group();seg.position.set((a[0]+b2[0])/2,y,(a[1]+b2[1])/2);seg.rotation.y=-Math.atan2(dz2,dx);g.add(seg);stage(seg,6,i/t.path.length);
    if(t.kind==='ladder'){for(const sz of [-w/2,w/2]){const rail=new T.Mesh(new T.BoxGeometry(len,.08,.02),tm);rail.position.z=sz;seg.add(rail);}const rungs=Math.max(1,Math.floor(len/.3)),rg=new T.InstancedMesh(new T.BoxGeometry(.025,.02,w),tm,rungs),mx=new T.Matrix4();for(let k=0;k<rungs;k++){mx.makeTranslation(-len/2+(k+.5)*len/rungs,-.03,0);rg.setMatrixAt(k,mx);}seg.add(rg);}
    else{const base=new T.Mesh(new T.BoxGeometry(len,.01,w),tm);seg.add(base);for(const sz of [-w/2,w/2]){const wl=new T.Mesh(new T.BoxGeometry(len,.1,.01),tm);wl.position.set(0,.05,sz);seg.add(wl);}}}}
  for(const row of hall.rows){const tr=hall.trays.find(t=>t.id===`tray-fibre-${row.id}`);if(!tr)continue;const ty=tr.heightM??TRAY_HEIGHT_M,z=tr.path[0][1],dm=mat(overlay==='tray'?trayFillColor(fill.get(tr.id)??tr.fillPct):0xf2c200);let x=row.x;
   row.racks.forEach((s2,i)=>{const c2=CABINETS[s2.cabinet],w2=c2.widthMm/1000,top=Math.min(2.3,c2.heightMm/1000);if(s2.rackId){
    const wf=new T.Mesh(new T.TorusGeometry(.08,.02,6,10,Math.PI/2),dm);wf.position.set(x+w2/2,ty-.09,z-.09);wf.rotation.y=Math.PI/2;g.add(wf);stage(wf,6,i/row.racks.length);/* waterfall over the raceway edge */
    const dl=Math.max(.05,ty-.09-.02-top-.012),dr=new T.Mesh(new T.CylinderGeometry(.04,.04,dl,8),dm);dr.position.set(x+w2/2,top+.012+dl/2,z);g.add(dr);stage(dr,6,i/row.racks.length);}x+=w2;});
   // ── 7 trunks laid in the raceway ──
   const rr=rowRect(row),trunk=box(rr.w,.025,.06,rr.x,ty+.012,z-.03,mat(0x8e44ad));trunk.userData.trunk=true;stage(trunk,7);}
  // ── merge static geometry (not while the build timeline animates objects individually) ──
  // orbit sees the whole hall: big chunks (few draw calls); walk sees a slice: small chunks (frustum culling works)
  // v40: front doors are instanced (one draw call per door type) instead of merged, so one door can swing open for the detailed rack
  if(bref.current===null&&doorMesh.size){g.updateMatrixWorld(true);const groups=new Map<string,T.Mesh[]>();for(const dm of doorMesh.values()){const pg=dm.geometry as T.PlaneGeometry,k=`${pg.parameters.width}|${pg.parameters.height}|${(dm.material as T.Material).uuid}`;const a=groups.get(k);if(a)a.push(dm);else groups.set(k,[dm]);}
   for(const list of groups.values()){const im=new T.InstancedMesh(list[0].geometry,list[0].material as T.Material,list.length);list.forEach((dm,i)=>{const mm=dm.matrixWorld.clone();im.setMatrixAt(i,mm);doorInst.set(String(dm.userData.frontDoor),{im,i,m:mm});dm.visible=false;});im.instanceMatrix.needsUpdate=true;im.computeBoundingSphere();im.raycast=()=>{};scene.add(im);}}
  const lods:Lod[]=[],merged=bref.current===null?mergeStatic(scene,g,new Set([...leaves.map(l=>l.o),...heatPlane.values()]),view==='walk'?[4,8]:[12,24],lods):0;
  // ── camera, controls, walk ──
  const span=Math.max(hall.w,hall.d),cam=new T.PerspectiveCamera(view==='walk'?70:42,1,.05,view==='walk'?Math.max(30,span*1.2):span*20);
  const blockers:Rect[]=[...slots.map(p=>p.rect),...hall.crah.map(crahRect),...hall.pdus.map(p=>({x:p.x,y:p.y,w:.8,d:1.2})),...(hall.cdus??[]).map(cd=>({x:cd.x,y:cd.y,w:.6,d:1.2}))],bounds={x:hall.x,y:hall.y,w:hall.w,d:hall.d};
  const blockNow=()=>[...blockers,...doorRects.filter(d=>!openAisles.has(d.aisle)).map(d=>d.r)];
  // walk starts at the end of the first cold aisle, looking down it (+x)
  const r0=hall.rows.find(r=>r.facing==='south')??hall.rows[0],rr0=r0?rowRect(r0):undefined,startZ=rr0?(r0.facing==='south'?rr0.y+rr0.d+COLD_AISLE_M/2:rr0.y-COLD_AISLE_M/2):hall.y+hall.d-.6;
  const walker=pose.walker??(pose.walker={x:rr0?Math.max(hall.x+.5,rr0.x-1.2):hall.x+hall.w/2,z:startZ,yaw:rr0?-Math.PI/2:0,pitch:-.12}),keys=new Set<string>(),wv={f:0,s:0,turn:0};
  let needRender=true;const resize=()=>{const w=el.clientWidth||800,h=el.clientHeight||500;renderer.setSize(w,h);cam.aspect=w/h;cam.updateProjectionMatrix();needRender=true;};
  const ro=new ResizeObserver(resize);ro.observe(el);resize();
  // orbit: the shared camera rig (left orbit, right/shift pan, wheel dolly-to-cursor, F / double-click frame, 1–6 presets, 0 iso)
  const slotGroupOf=(o:T.Object3D|null|undefined):T.Object3D|undefined=>{for(let x=o;x;x=x.parent)if(x.userData.slot)return x;return undefined;};
  const sel={box:undefined as T.Box3|undefined,helper:undefined as T.Box3Helper|undefined};
  // v40 (3D owner): the selected cabinet glows along its silhouette instead of a box helper
  const selGlow=silhouetteGlow(hlTokens().selected.getHex(),{radius:2+hlTokens().thicknessPx*2,pulse:true,reduced:()=>matchMedia('(prefers-reduced-motion: reduce)').matches});scene.add(selGlow.obj);
  const hallBox=new T.Box3(new T.Vector3(hall.x-cx,0,hall.y-cz),new T.Vector3(hall.x+hall.w-cx,3,hall.y+hall.d-cz));
  const rig=view==='orbit'?new CameraRig(cam,renderer.domElement,{onChange:()=>{needRender=true;},front:new T.Vector3(0,0,1),maxPolar:Math.PI*.49,keys:true,
   selection:()=>sel.box??hallBox,pick:(x,y)=>{const o=pickXY(x,y),gq=slotGroupOf(o);return gq?new T.Box3().setFromObject(gq):undefined;}}):undefined;
  if(rig){rig.setBounds(hallBox);cam.position.set(span*.62,span*.72,span*.95);rig.frame(hallBox,{view:'iso',animate:false,padding:.72});
   // restore the orbit the user had before this rebuild
   if(pose.cam)rig.setPose(pose.cam,{animate:false});}
  /** v40: glide square-on to a cabinet's front (faceplates readable): target at mid-height on the door plane, camera ~2.1 m out,
      a little above eye level; planned positions / unknown racks fall back to following the box. */
  const faceCabinet=(rackId:string|null,box:T.Box3)=>{if(!rig)return;const q=rackId?slots.find(x=>x.slot.rackId===rackId):undefined;if(!q){rig.follow(box);return;}
   const cab=CABINETS[q.slot.cabinet],h=Math.min(2.3,cab.heightMm/1000),south=q.row.facing==='south',fx=q.rect.x+q.rect.w/2-cx,fz=(south?q.rect.y+q.rect.d:q.rect.y)-cz;
   // stay inside the aisle in front: the nearest row whose fronts face this one (cold aisle) bounds the camera distance
   let gap=3;for(const r2 of hall.rows){if(r2===q.row)continue;const rr=rowRect(r2),ov=Math.min(rr.x+rr.w,q.rect.x+q.rect.w)-Math.max(rr.x,q.rect.x);if(ov<=0)continue;const dz=south?rr.y-(q.rect.y+q.rect.d):q.rect.y-(rr.y+rr.d);if(dz>0)gap=Math.min(gap,dz);}
   // the devices' U span sets the height to look at
   const devs=board.devices.filter(dv=>dv.rack===rackId&&deviceUnits(dv)>0),U0=.04445,base=.04+Math.max(0,(h-.04-cab.units*U0)/2),lo=devs.length?Math.min(...devs.map(dv=>dv.unit-1)):cab.units*.4,hi=devs.length?Math.max(...devs.map(dv=>dv.unit-1+deviceUnits(dv))):cab.units*.6;
   const ty=base+((lo+hi)/2)*U0,radius=Math.max(1.2,Math.min(2.1,gap-.15,(hi-lo)*U0*2.4+.9));/* fit the occupied U span, never past the aisle */
   {const was=rig.getPose();rig.frame(new T.Sphere(new T.Vector3(fx,ty,fz),.5),{animate:false});rig.setPose(was,{animate:false});}/* frame() sets a cabinet-scale min distance; the pose is restored in the same tick, so nothing jumps */
   rig.setPose({target:[fx,ty,fz],radius,yaw:south?0:Math.PI,pitch:Math.PI/2-.12},{animate:!reduced,duration:650});};
  rigRef.current=rig?{frameSel:()=>{if(sel.box)faceCabinet(selRef.current?.rackId??null,sel.box);},frameHall:()=>rig.frame(hallBox,{view:'iso',padding:.72})}:undefined;
  const ray=new T.Raycaster(),ndc=new T.Vector2();let down:{x:number;y:number;yaw:number;pitch:number}|undefined,moved=false;
  const pickXY=(x:number,y:number)=>{const r=renderer.domElement.getBoundingClientRect();ndc.set((x-r.left)/r.width*2-1,-(y-r.top)/r.height*2+1);ray.setFromCamera(ndc,cam);return ray.intersectObjects(pick,false)[0]?.object;},pickAt=(e:MouseEvent)=>pickXY(e.clientX,e.clientY);
  const act=(o:T.Object3D|undefined)=>{if(!o)return;if(o.userData.aisle){const a=o.userData.aisle as string;openAisles.has(a)?openAisles.delete(a):openAisles.add(a);setHint(openAisles.has(a)?'Containment doors open: cold/hot air now mixes at the aisle end — close them after you pass.':'Doors closed: containment sealed.');return;}
   const id=o.userData.rackId as string|null|undefined,gq=slotGroupOf(o);
   if(vref.current==='walk'){if(id)(cbRef.current.onOpenRack??cbRef.current.onPickRack)?.(id);else if(o.userData.rackId===null)setHint('Planned position: no cabinet built yet.');return;}
   // orbit: single click selects (the camera follows); "Open elevation" on the card or Enter opens it
   if(gq){sel.box=new T.Box3().setFromObject(gq);selGlow.set(gq);faceCabinet((gq.userData.slot as {rackId:string|null}).rackId,sel.box);needRender=true;
    const sl=gq.userData.slot as {rackId:string|null;label:string};setSelRack(sl);cbRef.current.onPickRack?.(sl.rackId??'');}};
  // ── v40 detailed rack: the selected (orbit) or nearest-in-front (walk) cabinet opens its front door and shows its real
  //    devices with port sockets, so the shared port card works in the hall too. One rack at a time keeps the hall light.
  const U=.04445,detail:{rack:string;grp:T.Group|null;hits:T.Object3D[];apps:Map<string,SceneAppliance>}={rack:'',grp:null,hits:[],apps:new Map()};
  let lastHov='';const emitHover=(pr:{device:string;port:string}|null,rect?:{x:number;y:number;w:number;h:number})=>{const k=pr?`${pr.device}|${pr.port}`:'';if(k===lastHov)return;const prev=lastHov;lastHov=k;if(pr)cbRef.current.onPortHover?.(pr.device,pr.port,rect);else if(prev)cbRef.current.onPortHover?.(prev.split('|')[0],null);};
  const setDetail=(rackId:string|null)=>{const want=rackId??'';if(want===detail.rack)return;emitHover(null);
   if(detail.grp){scene.remove(detail.grp);detail.grp=null;}const prevI=doorInst.get(detail.rack);if(prevI){prevI.im.setMatrixAt(prevI.i,prevI.m);prevI.im.instanceMatrix.needsUpdate=true;}const prevD=doorMesh.get(detail.rack);if(prevD&&!doorInst.has(detail.rack))prevD.visible=true;const prevH=heatPlane.get(detail.rack);if(prevH)prevH.visible=true;
   detail.rack=want;detail.hits=[];detail.apps=new Map();needRender=true;if(!want)return;
   const p=slots.find(q=>q.slot.rackId===want);if(!p)return;const cab=CABINETS[p.slot.cabinet],w=cab.widthMm/1000,d=cab.depthMm/1000,h=Math.min(2.3,cab.heightMm/1000),south=p.row.facing==='south';
   const grpD=new T.Group();grpD.position.set(p.rect.x-cx,0,p.rect.y-cz);scene.add(grpD);detail.grp=grpD;
   // swing the front door open ~100° on its left hinge
   const hpW=heatPlane.get(want);if(hpW)hpW.visible=false;const di=doorInst.get(want),dm=doorMesh.get(want);if(di){di.im.setMatrixAt(di.i,new T.Matrix4().makeScale(0,0,0));di.im.instanceMatrix.needsUpdate=true;}else if(dm)dm.visible=false;
   if(dm){const fz=south?d-.005:.005,hinge=new T.Group();hinge.position.set(south?.03:w-.03,0,fz);const leaf=new T.Mesh(dm.geometry,dm.material);leaf.position.set(south?(w-.06)/2:-(w-.06)/2,.04+(h-.1)/2,0);if(!south)leaf.rotation.y=Math.PI;hinge.add(leaf);hinge.rotation.y=south?-1.75:1.75;grpD.add(hinge);}
   const base=.04+Math.max(0,(h-.04-cab.units*U)/2);
   for(const dv of board.devices){if(dv.rack!==want)continue;const u=deviceUnits(dv);if(!u)continue;let app:SceneAppliance;try{app=sceneAppliance(dv,board);}catch{continue;}
    const mesh=app.mesh;mesh.updateMatrixWorld(true);const sz=new T.Box3().setFromObject(mesh).getSize(new T.Vector3());if(!sz.x||!sz.y)continue;
    mesh.scale.multiplyScalar(Math.min(.482/sz.x,u*U*.98/sz.y));if(!south)mesh.rotation.y=Math.PI;mesh.updateMatrixWorld(true);
    const bb=new T.Box3().setFromObject(mesh),fz=south?d-.011:.011;/* just proud of the cabinet body face, behind the (open) door */mesh.position.add(new T.Vector3(w/2-(bb.min.x+bb.max.x)/2,base+(dv.unit-1)*U-bb.min.y,south?fz-bb.max.z:fz-bb.min.z));
    mesh.userData.deviceId=dv.id;grpD.add(mesh);grpD.updateMatrixWorld(true);addPortHitTargets(app,dv.id);detail.hits.push(mesh);detail.apps.set(dv.id,app);}
  };
  let nfT=0,nfId:string|null=null;
  /** Walk mode: the built cabinet whose front you face within 2.2 m (re-evaluated ~5×/s). */
  const nearestFront=():string|null=>{const now=performance.now();if(now-nfT<200)return nfId;nfT=now;let best:{id:string;d:number}|null=null;const fx=-Math.sin(walker.yaw),fz=-Math.cos(walker.yaw);
   for(const q of slots){if(!q.slot.rackId)continue;const south=q.row.facing==='south',px=q.rect.x+q.rect.w/2,pz=south?q.rect.y+q.rect.d:q.rect.y,dx=px-walker.x,dz=pz-walker.z,dd=Math.hypot(dx,dz);
    if(dd>2.2||(south?walker.z<pz:walker.z>pz))continue;if((dx*fx+dz*fz)/Math.max(1e-6,dd)<.5)continue;if(!best||dd<best.d)best={id:q.slot.rackId,d:dd};}
   nfId=best?.id??null;return nfId;};
  const portRect=(pr:{device:string;port:string})=>{const sk=detail.apps.get(pr.device)?.sockets.get(pr.port);if(!sk)return undefined;const bx=new T.Box3().setFromObject(sk.mesh),cr=renderer.domElement.getBoundingClientRect();let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
   for(const xx of [bx.min.x,bx.max.x])for(const yy of [bx.min.y,bx.max.y])for(const zz of [bx.min.z,bx.max.z]){const q=new T.Vector3(xx,yy,zz).project(cam);const px=(q.x+1)/2*cr.width,py=(1-q.y)/2*cr.height;x0=Math.min(x0,px);y0=Math.min(y0,py);x1=Math.max(x1,px);y1=Math.max(y1,py);}
   if(!Number.isFinite(x0))return undefined;const pad=4;return {x:cr.left+x0-pad,y:cr.top+y0-pad,w:Math.max(8,x1-x0)+pad*2,h:Math.max(8,y1-y0)+pad*2};};
  let hovRaf=0,hovPt:{x:number;y:number}|null=null;
  const hover=(e:PointerEvent)=>{if(down||e.buttons){emitHover(null);return;}if(!detail.hits.length||!cbRef.current.onPortHover)return;hovPt={x:e.clientX,y:e.clientY};if(hovRaf)return;
   hovRaf=requestAnimationFrame(()=>{hovRaf=0;const pt=hovPt;if(!pt||rig?.active){emitHover(null);return;}const r=renderer.domElement.getBoundingClientRect();ndc.set((pt.x-r.left)/r.width*2-1,-(pt.y-r.top)/r.height*2+1);ray.setFromCamera(ndc,cam);
    const pr=portFromHits(ray.intersectObjects(detail.hits,true));emitHover(pr,pr?portRect(pr):undefined);});};
  const leave=()=>emitHover(null);
  // v50: right-click a cabinet → the floor plan's cabinet menu (its devices + the shared device actions)
  const ctxMenu=(e:MouseEvent)=>{const o=pickAt(e),gq=slotGroupOf(o),sl=gq?.userData.slot as {rackId:string|null}|undefined;if(!sl?.rackId)return;e.preventDefault();e.stopPropagation();
   window.dispatchEvent(new CustomEvent('atlas:dc-cabinet-menu',{detail:{rackId:sl.rackId,x:e.clientX,y:e.clientY}}));};
  const pdown=(e:PointerEvent)=>{emitHover(null);down={x:e.clientX,y:e.clientY,yaw:walker.yaw,pitch:walker.pitch};moved=false;};
  const pmove=(e:PointerEvent)=>{if(!down)return;const dx=e.clientX-down.x,dy=e.clientY-down.y;if(Math.hypot(dx,dy)>4)moved=true;if(vref.current==='walk'&&moved){walker.yaw=down.yaw-dx*.005;walker.pitch=Math.max(-1.2,Math.min(1.2,down.pitch-dy*.005));}};
  const pup=(e:PointerEvent)=>{if(down&&!moved&&e.button===0)act(pickAt(e));down=undefined;};
  const kd=(e:KeyboardEvent)=>{if(vref.current!=='walk'){if(e.key==='Enter'&&selRef.current?.rackId&&document.activeElement===cv)(cbRef.current.onOpenRack??cbRef.current.onPickRack)?.(selRef.current.rackId);return;}const k=e.key.toLowerCase();if(k==='shift'){keys.add('shift');return;}if(!['w','a','s','d','q','e','arrowup','arrowdown','arrowleft','arrowright'].includes(k))return;e.preventDefault();
   if(reduced){const turn=k==='q'||k==='arrowleft'?1:k==='e'||k==='arrowright'?-1:0;if(turn){walker.yaw+=turn*Math.PI/12;return;}const f=k==='w'||k==='arrowup'?1:k==='s'||k==='arrowdown'?-1:0,s2=k==='d'?1:k==='a'?-1:0;const p=walkMove({x:walker.x,z:walker.z},walker.yaw,{f,s:s2},.6,blockNow(),bounds);walker.x=p.x;walker.z=p.z;return;}
   keys.add(k);};
  const ku=(e:KeyboardEvent)=>keys.delete(e.key.toLowerCase());
  const blurK=()=>keys.clear();window.addEventListener('blur',blurK);
  // wheel: never zooms the page over the hall (pinch = ctrl+wheel); in walk mode it glides forward/back (eased over frames)
  let dolly=0;const wh=(e:WheelEvent)=>{const onCanvas=e.target===renderer.domElement;if(e.ctrlKey||e.metaKey||onCanvas)e.preventDefault();
   if(vref.current!=='walk'||!onCanvas)return;const d=(e.deltaMode===1?e.deltaY*16:e.deltaMode===2?e.deltaY*400:e.deltaY)*(e.ctrlKey?.012:.004);dolly=Math.max(-3,Math.min(3,dolly-d));};
  el.addEventListener('wheel',wh,{passive:false});
  // pinch over the 3D toolbar / legends / cards (siblings of the canvas host) must not zoom the page either
  const shell=el.parentElement,whShell=(e:WheelEvent)=>{if((e.ctrlKey||e.metaKey)&&!el.contains(e.target as Node))e.preventDefault();};shell?.addEventListener('wheel',whShell,{passive:false});
  const cv=renderer.domElement;cv.tabIndex=0;cv.style.touchAction='none';cv.addEventListener('pointerdown',pdown);cv.addEventListener('contextmenu',ctxMenu);cv.addEventListener('pointermove',hover);cv.addEventListener('pointerleave',leave);window.addEventListener('pointermove',pmove);window.addEventListener('pointerup',pup);window.addEventListener('keydown',kd);window.addEventListener('keyup',ku);
  const ft:number[]=[],stats={calls:0,tris:0,pr,avgMs:0,merged};let prevT=performance.now();
  let raf=0,last=performance.now(),lastPose='';
  const draw=(now:number)=>{const dt=Math.min(.1,(now-last)/1000);last=now;const bt=bref.current;
   if(bt!==null)for(const s of staged)s.o.visible=bt>=s.at;
   if(bt!==null)for(const r of roll){const q=rollProgress(bt,r.i,r.n),p=alongPath(r.path,reduced?(q>=1?1:q>0?0:0):ease(q));r.o.visible=q>0;r.o.position.set(p[0],0,p[1]);}
   for(const l of leaves){const target=openAisles.has(l.aisle)?l.travel:0,cur=(l.o.userData.off as number|undefined)??0,nx=reduced?target:cur+(target-cur)*Math.min(1,dt*6);l.o.userData.off=nx;l.o.position.z=l.closedZ+l.dir*nx;}
   if(vref.current==='walk'&&Math.abs(dolly)>.002){const step=Math.sign(dolly)*Math.min(Math.abs(dolly),Math.max(.02,Math.abs(dolly)*Math.min(1,dt*10)));const p=walkMove({x:walker.x,z:walker.z},walker.yaw,{f:Math.sign(step),s:0},Math.abs(step),blockNow(),bounds);walker.x=p.x;walker.z=p.z;dolly-=step;}else if(vref.current!=='walk')dolly=0;
   if(vref.current==='walk'){if(!reduced){const f=(keys.has('w')||keys.has('arrowup')?1:0)-(keys.has('s')||keys.has('arrowdown')?1:0),s2=(keys.has('d')?1:0)-(keys.has('a')?1:0),turn=(keys.has('q')||keys.has('arrowleft')?1:0)-(keys.has('e')||keys.has('arrowright')?1:0);// eased velocity: ~0.25 s to walking pace (1.4 m/s, Shift 2.8), quicker stop; eased turn rate; blocked → velocity drops
     {const run=keys.has('shift')?2.8:1.4,n=Math.hypot(f,s2)||1,tf=f/n*run,ts=s2/n*run,ka=1-Math.exp(-dt*(f||s2?7:10)),kt=1-Math.exp(-dt*8);
      wv.f+=(tf-wv.f)*ka;wv.s+=(ts-wv.s)*ka;wv.turn+=(turn*1.6-wv.turn)*kt;walker.yaw+=wv.turn*dt;
      const sp=Math.hypot(wv.f,wv.s);if(sp>.01){const p=walkMove({x:walker.x,z:walker.z},walker.yaw,{f:wv.f,s:wv.s},sp*dt,blockNow(),bounds);if(p.x===walker.x&&p.z===walker.z){wv.f*=.3;wv.s*=.3;}walker.x=p.x;walker.z=p.z;}else{wv.f=0;wv.s=0;}}}
    cam.position.set(walker.x-cx,1.65,walker.z-cz);cam.rotation.set(walker.pitch,walker.yaw,0,'YXZ');}
   if(lods.length){const cp=cam.position;let ch=false;for(const l of lods){const near=cp.distanceTo(l.c)<14;if(l.near.visible!==near){l.near.visible=near;l.far.visible=!near;ch=true;}}if(ch)needRender=true;}
   const pose=`${walker.x.toFixed(3)},${walker.z.toFixed(3)},${walker.yaw.toFixed(4)},${walker.pitch.toFixed(4)}`,walkMoved=vref.current==='walk'&&pose!==lastPose;lastPose=pose;if(walkMoved||rig?.active)emitHover(null);
   {const want=vref.current==='walk'?nearestFront():(selRef.current?.rackId??null);if(bref.current===null&&(want??'')!==detail.rack)setDetail(want);}
   const movedCam=rig?rig.update(dt):false,leavesMoving=leaves.some(l=>Math.abs(((l.o.userData.off as number|undefined)??0)-(openAisles.has(l.aisle)?l.travel:0))>.002);
   if(selGlow.tick(now))needRender=true;
   if(!(needRender||movedCam||bt!==null||leavesMoving||walkMoved)){raf=requestAnimationFrame(draw);return;}needRender=false;
   selGlow.sync();renderer.render(scene,cam);renderGlows(renderer,cam,[selGlow]);stats.calls=renderer.info.render.calls;stats.tris=renderer.info.render.triangles;
   ft.push(now-prevT);prevT=now;if(ft.length>=30&&fixedPixelRatio===undefined){const avg=ft.reduce((a,b)=>a+b,0)/ft.length;ft.length=0;const np=avg>20?Math.max(.5,pr-.25):avg<12?Math.min(maxPr,pr+.25):pr;if(np!==pr){pr=np;renderer.setPixelRatio(pr);resize();}stats.pr=pr;stats.avgMs=Math.round(avg);}
   raf=requestAnimationFrame(draw);};
  raf=requestAnimationFrame(draw);
  /* test/QA hooks: select a rack like a click; list the detailed rack's sockets (client px) and whether a ray there hits them */
  const selectRack=(rackId:string)=>{let found:T.Object3D|undefined;g.traverse(o=>{if(!found&&(o.userData.slot as {rackId?:string}|undefined)?.rackId===rackId)found=o;});const body=found?.children.find(c=>c.userData.rackId===rackId);act(body??found);};
  const hallPorts=()=>{const r=renderer.domElement.getBoundingClientRect(),out:{scene:'hall';device:string;port:string;x:number;y:number;visible:boolean}[]=[];cam.updateMatrixWorld();detail.grp?.updateMatrixWorld(true);
   for(const [device,a] of detail.apps)for(const [port,sk] of a.sockets){const c=new T.Box3().setFromObject(sk.mesh).getCenter(new T.Vector3()).project(cam),x=r.left+(c.x*.5+.5)*r.width,y=r.top+(1-(c.y*.5+.5))*r.height;let visible=false;
    if(Math.abs(c.x)<=1&&Math.abs(c.y)<=1&&c.z<1){ray.setFromCamera(new T.Vector2(c.x,c.y),cam);const hp=portFromHits(ray.intersectObjects(detail.hits,true));visible=hp?.device===device&&hp.port===port;}
    out.push({scene:'hall',device,port,x:Math.round(x),y:Math.round(y),visible});}return out;};
  (window as unknown as {__atlasHallPorts?:()=>unknown}).__atlasHallPorts=hallPorts;
  (el as unknown as {__dc3d?:unknown}).__dc3d={walker,openAisles,staged:staged.length,stats,scene,kick:()=>{needRender=true;},selectRack,detailRack:()=>detail.rack,
   /** walk pose standing `dist` m in front of a cabinet, facing it */standBefore:(rackId:string,dist=1.1)=>{const q=slots.find(x=>x.slot.rackId===rackId);if(!q)return false;const south=q.row.facing==='south';walker.x=q.rect.x+q.rect.w/2;walker.z=south?q.rect.y+q.rect.d+dist:q.rect.y-dist;walker.yaw=south?0:Math.PI;walker.pitch=-.15;nfT=0;needRender=true;return true;}};
  return()=>{cv.removeEventListener('contextmenu',ctxMenu);if((window as unknown as {__atlasHallPorts?:unknown}).__atlasHallPorts===hallPorts)delete (window as unknown as {__atlasHallPorts?:unknown}).__atlasHallPorts;emitHover(null);cancelAnimationFrame(hovRaf);cv.removeEventListener('pointermove',hover);cv.removeEventListener('pointerleave',leave);window.removeEventListener('blur',blurK);if(rig)pose.cam=rig.getPose();el.removeEventListener('wheel',wh);shell?.removeEventListener('wheel',whShell);cancelAnimationFrame(raf);ro.disconnect();rig?.dispose();rigRef.current=undefined;window.removeEventListener('pointermove',pmove);window.removeEventListener('pointerup',pup);window.removeEventListener('keydown',kd);window.removeEventListener('keyup',ku);
   scene.traverse(o=>{const mm=o as T.Mesh;mm.geometry?.dispose();const ms=mm.material;if(Array.isArray(ms))ms.forEach(x=>x.dispose());else (ms as T.Material|undefined)?.dispose();});finishes.forEach(t=>t.dispose());renderer.dispose();cv.remove();};
 },[buildKey,overlay,view,reduced,buildT!==null,dark]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{if(!hint)return;const t=setTimeout(()=>setHint(''),6000);return()=>clearTimeout(t);},[hint]);
 const cur=buildT===null?0:Math.min(8,Math.floor(buildT)),tileTxt=hall&&perfTilesOf(hall)?`${perfTilesOf(hall)!.perRack} × ${TILE_AIRFLOW[perfTilesOf(hall)!.openPct].label} per cabinet`:'';
 return <div className="dc3-root">
  <div ref={host} className="dc3-host"/>
  {fallback&&<p style={{padding:20}}>3D needs WebGL; use the 2D floor plan.</p>}
  <div className="dc3-bar">
   <span className="dc3-seg"><button className={view==='orbit'?'on':''} onClick={()=>{setView('orbit');setHint('');}}>Orbit</button><button className={view==='walk'?'on':''} onClick={()=>{setView('walk');setHint(reduced?'Walk: W/S step one tile, A/D sidestep, Q/E turn 15°, drag to look, click a cabinet to open it.':'Walk: WASD or arrows to move, Q/E turn, drag to look, click a cabinet to open its elevation, click a containment door to open it.');}}>Walk</button></span>
   <span className="dc3-seg">{([['none','Plain'],['heat','Inlet heat'],['ir','IR thermography'],['tray','Tray fill']] as [Overlay,string][]).map(([k,l])=><button key={k} className={overlay===k?'on':''} onClick={()=>setOverlay(k)}>{l}</button>)}</span>
   <button className={buildT!==null?'on':''} onClick={()=>{if(buildT===null){setBuildT(0);setPlay(true);}else{setBuildT(null);setPlay(false);}}}>{buildT===null?'Watch it get built':'Exit build'}</button>
  </div>
  {overlay==='ir'&&<div className="dc3-legend ir"><b>IR thermography</b><span>18 °C</span><i/><span>45 °C</span><small>Front doors: inlet sensors bottom→top · rear: exhaust · CRAH: return/supply. Bright tops = recirculation.</small></div>}
  {overlay==='heat'&&<div className="dc3-legend ir"><b>Inlet heat</b><span>18 °C</span><i style={{background:'linear-gradient(90deg,hsl(223 75% 55%),hsl(110 75% 55%),hsl(0 75% 55%))'}}/><span>35 °C</span><small>Front doors tinted by each rack's inlet temperature (ASHRAE A1 recommended 18–27 °C).</small></div>}
  {overlay==='tray'&&<div className="dc3-legend"><b>Tray fill</b><span className="g">≤ 40 %</span><span className="a">40–50 %</span><span className="r">&gt; 50 %</span><small>TIA-569: design to 40 %, never above 50 %.</small></div>}
  {overlay==='none'&&<div className="dc3-legend">{tileTxt&&<><b>Raised floor</b><small>{tileTxt} in each cold aisle</small></>}<small>Yellow hatched floor markings: service clearance in front of CRAHs, PDUs and CDUs (keep clear) — not airflow tiles.</small></div>}
  {hint&&<div className="dc3-hint">{hint}</div>}
  {selRack&&view==='orbit'&&buildT===null&&<div className="dc3-card"><b>{selRack.label}</b><small>{selRack.rackId?'Built cabinet':'Planned position'}</small><div><button onClick={()=>rigRef.current?.frameSel()} title="F">Frame</button>{selRack.rackId&&(onOpenRack??onPickRack)&&<button className="on" onClick={()=>(onOpenRack??onPickRack)!(selRack.rackId!)} title="Enter">Open elevation</button>}<button onClick={()=>{setSelRack(null);rigRef.current?.frameHall();}} aria-label="Clear selection">×</button></div></div>}
  {buildT!==null&&steps.length>0&&<div className="dc3-build"><div className="dcs-step"><span className="dcs-n">{cur+1}/9</span><b>{steps[cur].title}</b></div><p className="dcs-crew"><b>Crew:</b> {steps[cur].crew}</p>
   <div className="dcs-ctl"><button onClick={()=>{if((buildT??0)>=9)setBuildT(0);setPlay(x=>!x);}} aria-label={play?'Pause':'Play'}>{play?'❚❚':'▶'}</button><input type="range" min={0} max={9} step={reduced?1:.01} value={buildT} onChange={e=>{setPlay(false);setBuildT(+e.target.value);}} aria-label="Build timeline"/></div></div>}
 </div>;
}
export default DcHall3D;
