/** Port LEDs blink at their counter-driven activity rate (userData.blinkHz); status LEDs at 2 Hz; unlit LEDs stay hidden. */
const ledVisible=(o:T.Object3D,ts:number,reduced:boolean):boolean=>{const u=o.userData;if(u.portLed){if(u.ledColor==='off')return false;const hz=u.blinkHz as number|undefined;return reduced||!hz||Math.floor(ts*hz*2/1000)%2===0;}const sh=(u.blinkHz as number|undefined)||(u.ledDev&&u.statusLed?(u.blinkHz=ledTableHz(u.ledDev,String(u.statusLed),String(u.ledLook??''))):0)||2;return reduced||Math.floor(ts*sh*2/1000)%2===0;}; /* v43: status LEDs at their table rate (ledMeaning) */
import {registerTourHost,type TourResult} from './world/tour';
import {SceneHint} from './ui/SceneHint';
import {applyStudio,shadowCasting} from './studioLight';
import {partDragGate} from './poses';
import {rackDropAt,type RackDrop} from './rackManipulation.ts';
import {serviceCables,cordRetention} from './service';
import {applySwapPose,resetSwapPoses,swapPartAt,swapTargets,worldPerMetre,type SwapPart,type SwapPose} from './chassis';
import {minBendM} from './cableSpec';
import {curveMinRadius,BEND_WARNINGS} from './sceneCableAnchors';
const BEND_GEO=new T.SphereGeometry(.012,10,8),BEND_MAT=new T.MeshBasicMaterial({color:0xef4444});
import {cableEndLabels} from './cabling';
import {CABLE_STYLE,BREAKOUT,breakoutHead} from './cabling';
import {applyPortLive,disposeGroup} from './chassis';
import {ORV3_UNIT_3D} from './chassis';
import {useEffect,useRef,useState} from 'react';
import {silhouetteGlow,renderGlows} from './motion/glow';
import {cableMech} from './motion/cable';
import {cable3dMode,cable3dScale,useCable3dMode,setCable3dMode,CABLE3D_MODES,type Cable3dMode} from './cable3d';
import {cableFx,type CableFx} from './motion/cablePick';
import {attachBoxSelect,type BoxResult} from './motion/boxSelect';
import {ledTableHz} from './ledMeaning';
import {syncHalos,pbrFinish,perforationMap,tracePulse} from './graphics/pbr';
import {hlTokens} from './graphics/hlTokens';
import {attach3dContext,emit3dSelect} from './motion/scene3dEvents';
import {tactileTick,onTactileWake,tactileState} from './graphics/tactile';
import {soundLog} from './graphics/sounds';
import {pinPort,pinnedPorts,onPinsChange} from './ui/portview/PortCard';
import * as T from 'three';
import {SPRING,springAt,springDuration} from './motion/index.ts';
const GLIDE_S=springDuration(SPRING.gentle);
/** Exposed for perf harnesses: how many bench cables the last sync rebuilt vs kept. */
export const perfCounters={cablesRebuilt:0,cablesKept:0};
if(typeof window!=='undefined')(window as unknown as {__atlasCablePerf?:typeof perfCounters}).__atlasCablePerf=perfCounters;
/** Shader warm-up: compile every program the scene can need — including hidden LOD tiers, far faces, blink batches and
    batched originals — so nothing compiles mid-orbit. Hidden objects are made visible only for the compile call. */
/** Production builds skip the per-program info-log readback (a GPU sync on first use of every program). */
export function quietShaders(r:T.WebGLRenderer){if(!(import.meta as unknown as {env?:{DEV?:boolean}}).env?.DEV)r.debug.checkShaderErrors=false;}
function warmUp(r:T.WebGLRenderer,s:T.Scene,c:T.Camera){
 // hidden LOD tiers / far faces / batched originals: show one representative per material (and its hidden ancestors) for
 // the warm-up only — programs depend on the material and object kind, not on how many objects use them
 const hidden:T.Object3D[]=[],seen=new Set<string>();
 s.traverse(o=>{const m=(o as T.Mesh).material as T.Material|T.Material[]|undefined;if(!m)return;let off=false;for(let c0:T.Object3D|null=o;c0;c0=c0.parent)if(!c0.visible){off=true;break;}if(!off)return;
  const pk=(x:T.Material)=>{const q=x as T.MeshStandardMaterial;return `${x.type}|${!!q.map}|${!!q.alphaMap}|${!!q.emissiveMap}|${x.transparent}|${x.side}|${(x as T.MeshBasicMaterial).wireframe}|${x.vertexColors}`;};
  const k=(Array.isArray(m)?m.map(pk).join(','):pk(m))+o.type+((o as T.InstancedMesh).isInstancedMesh?'i':'');if(seen.has(k))return;seen.add(k);for(let c0:T.Object3D|null=o;c0;c0=c0.parent)if(!c0.visible){hidden.push(c0);c0.visible=true;}});
 try{r.compile(s,c);
}
 catch{/* the first render compiles */}finally{for(const o of hidden)o.visible=false;}}
import {unbatchRack,rebatchRack,rackLod,deviceLod,pickIndexed,worldBox,batchStaticCables} from './batch.ts';
import {floorPath,type Footprint} from './floorRoute.ts';
import {adaptivePixelRatio} from './motion/camera';
import {RigControls} from './rigControls';
import {at,deviceUnits,floorRows,rackLabel,rackRow,rackStandard,usesOrv3Adapter,CABLE_TYPES,W,H,type Board,type Cable,type Device} from './board';
import {rackLayout,overheadRoute} from './dc/placement';
import {deviceRole} from './roles';
import {powerProfile} from './power';
import {cableColor,type CableColorMode} from './cableColors';
import {createGuide,newCableIds,type ExerciseFocus,type GhostCable,type HeldCable,type Guide} from './sceneGuide';
import {linkDetail,useBoardForRender} from './hardware';
import {portVlanRing} from './sceneCableAnchors';
import {type SceneAnchor,mergeStatic,addPortHitTargets,CABLE_COLORS,portFromHits,portHighlight,sceneAppliance,sceneCableAppearance,sceneCableCurve,worldSocket,routeVia,roundedPath,serviceLoop,velcroStraps,type CableManager,type PortRef,type SceneAppliance} from './sceneCableAnchors';
import {stackChain} from './stacking';
import type {HoverAnchor} from './LiveManage';

type CableCurves=Map<string,T.Curve<T.Vector3>>;

const BACKGROUND=0xe6ecef,PORT_HOVER=0xf59e0b,PORT_SELECTED=0x12b76a,/* same green as the 2D selection (.fp-selected #0e8f6a) */DEVICE_SELECTED=0x0e8f6a,DEVICE_HOVER=0x5aa9e6,PULSE=0xff9f1a,STACK_CABLE=0x26324a;

/** Light studio: pale backdrop and floor with a subtle grid, soft sky light, one shadow-casting key light. */
function lightStage(scene:T.Scene,renderer:T.WebGLRenderer,span:number){
 scene.background=new T.Color(BACKGROUND);
 scene.fog=new T.Fog(BACKGROUND,span*3.2,span*9);
 // Studio light (key/fill/rim + room environment, ACES). Soft shadow maps only on hardware GL; software GL keeps the
 // cheap blob contact shadows.
 const st=applyStudio(scene,renderer,{span:Math.max(3,span),exposure:1.3,env:1.05});SHADOWS.on=st.shadows;
 const floor=new T.Mesh(new T.PlaneGeometry(span*14,span*14),new T.MeshStandardMaterial({color:0xf3f5f6,roughness:.95,metalness:0}));
 floor.rotation.x=-Math.PI/2;floor.position.y=-.002;floor.receiveShadow=true;floor.raycast=()=>{};floor.name='light floor';
 const grid=new T.GridHelper(span*4,Math.round(span*2),0xc4ced3,0xdfe5e8);
 (grid.material as T.Material).transparent=true;(grid.material as T.Material).opacity=.35;(grid.material as T.Material).depthWrite=false;grid.position.y=.001;grid.raycast=()=>{};
 scene.add(floor,grid);
}

/** Shadows: real geometry casts; invisible pick boxes and overlays never do. */
/** Frame-rate + renderer.info probe for QA: window.__atlas3dInfo() → {scene,fps,calls,triangles,geometries,textures,programs}. */
function perfProbe(kind:'rack'|'network',renderer:T.WebGLRenderer,scene?:T.Scene){
 let frames=0,t0=performance.now(),fps=0;
 const w=window as unknown as {__atlas3dInfo?:()=>unknown};
 const info=()=>({scene:kind,fps,calls:renderer.info.render.calls,triangles:renderer.info.render.triangles,geometries:renderer.info.memory.geometries,textures:renderer.info.memory.textures,programs:renderer.info.programs?.length??0});
 w.__atlas3dInfo=info;(window as unknown as {__atlas3dPrograms?:()=>string[]}).__atlas3dPrograms=()=>(renderer.info.programs??[]).map(p=>`${p.id}:${p.usedTimes}:${String(p.cacheKey).slice(0,60)}`);(window as unknown as {__atlas3dMeshes?:()=>unknown}).__atlas3dMeshes=()=>{const m=new Map<string,number>();scene?.traverseVisible(o=>{if((o as T.Mesh).isMesh||(o as T.Sprite).isSprite)m.set(o.name||'(unnamed)',(m.get(o.name||'(unnamed)')??0)+1);});return [...m].sort((a,b)=>b[1]-a[1]).slice(0,25);};
 return {tick(ts:number){frames++;if(ts-t0>=1000){fps=Math.round(frames*1000/(ts-t0));frames=0;t0=ts;}},dispose(){if(w.__atlas3dInfo===info)delete w.__atlas3dInfo;}};
}
/** Software rasterisers (SwiftShader/llvmpipe) pay ~2× for MSAA: skip it there, keep it on real GPUs. */
let softGL:boolean|undefined;
export function softwareGL():boolean{
 if(softGL!==undefined)return softGL;
 try{const gl=document.createElement('canvas').getContext('webgl2')??document.createElement('canvas').getContext('webgl');const ext=gl?.getExtension('WEBGL_debug_renderer_info');const name=ext&&gl?String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)):'';softGL=/swiftshader|llvmpipe|software|softpipe/i.test(name);gl?.getExtension('WEBGL_lose_context')?.loseContext();}catch{softGL=false;}
 return softGL;
}
const SHADOWS={on:false};
function castShadows(root:T.Object3D){if(SHADOWS.on)shadowCasting(root);}
const BLOB_GEO=new T.PlaneGeometry(1,1).rotateX(-Math.PI/2);let BLOB_MAT:T.MeshBasicMaterial|undefined;
/** Soft radial contact shadow on the floor under a device or rack (one shared texture/material). */
/** v46 camera choreography: double-click a port flies in to it (one spring curve) and pins its port card; closing that card
    (Esc) eases back to where you were. Double-click a device body: hero framing (3/4 front, roomy). Never a cut. */
/** v46 QA P1-5: the 3D views answer the shared tour (Mission Guide "Walk me through this design", Show me): frame one device,
    a set, a path or a building's gear with the rig's own spring glide; the selection glow marks them. */
/** device → site for the 3D tour hosts' focusBuilding (kept current by the scenes) */
const siteOfRef={current:new Map<string,string>()};
function tourHost3d(name:string,controls:RigControls,appliances:Map<string,SceneAppliance>,el:HTMLElement,wake:()=>void,idsOfSite:(site:string)=>string[],claimCamera?:()=>void){
 const frameIds=async(ids:readonly string[],view?:'iso'):Promise<TourResult>=>{const b=new T.Box3();let n=0;for(const id of ids){const a=appliances.get(id);if(!a)continue;const bb=new T.Box3().setFromObject(a.mesh);if(!bb.isEmpty()){b.union(bb);n++;}}
  if(!n)return {ok:false,reason:'not in this 3D view'};claimCamera?.();controls.rig.frame(b,{padding:ids.length>1?1.25:1.6,...(view?{view}:{})});wake();await new Promise(r=>setTimeout(r,620));return {ok:true};};
 return registerTourHost({name,visible:()=>el.isConnected&&el.offsetParent!==null&&!document.hidden,
  focusDevice:id=>frameIds([id],'iso'),focusPath:ids=>frameIds(ids),focusBuilding:site=>frameIds(idsOfSite(site)),clear:()=>{}});
}
function flyToPort(controls:RigControls,appliances:Map<string,SceneAppliance>,wake:()=>void){
 let back:ReturnType<RigControls['rig']['getPose']>|null=null,flown:PortRef|null=null;
 const off=onPinsChange(()=>{if(!flown||!back)return;const still=pinnedPorts().some(p=>p.device===flown!.device&&p.port===flown!.port);if(still)return;controls.rig.setPose(back,{animate:true,duration:560});back=null;flown=null;wake();});
 return {
  port(pp:PortRef):boolean{const s=appliances.get(pp.device)?.sockets.get(pp.port);if(!s)return false;const a=worldSocket(s);back??=controls.rig.getPose();flown=pp;controls.focusPart(new T.Sphere(a.point.clone().addScaledVector(a.normal,.02),.075));pinPort(pp.device,pp.port);wake();return true;},
  hero(mesh?:T.Object3D){if(!mesh)return;const b=new T.Box3().setFromObject(mesh);if(b.isEmpty())return;controls.rig.frame(b,{view:'iso',padding:1.5});wake();},
  dispose:off};
}
/** v45 QA hook: client-px rect of every device on screen (for luminance checks of chassis regions). */
/** The device's BODY box: visible meshes only, without plugged connectors / cords, port hit targets, LED halos or labels (those hang
    outside the chassis and made a stacked unit's screen rect spill over its neighbour). */
function bodyBox(root:T.Object3D):T.Box3{const b=new T.Box3(),t=new T.Box3();root.updateMatrixWorld(true);
 root.traverse(o=>{if(!(o instanceof T.Mesh)||!o.visible)return;for(let p:T.Object3D|null=o;p&&p!==root.parent;p=p.parent){const u=p.userData;if(!p.visible||u?.plugRig||u?.portHit||u?.plugBoot||u?.cableId||u?.portHighlight)return;}
  if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();t.copy(o.geometry.boundingBox!).applyMatrix4(o.matrixWorld);b.union(t);});
 return b.isEmpty()?new T.Box3().setFromObject(root):b;}
/** v51 (QA P2-3): `pick` = a point inside the rect where the NEAREST geometry under the cursor is this device (stacked gear occludes
    the rect centre of the unit below it), found by raycasting a grid over the rect; undefined when the device is fully hidden. */
function deviceRects(appliances:Map<string,SceneAppliance>,cam:T.Camera,el:HTMLElement,hitAt?:(x:number,y:number)=>string){const cr=el.getBoundingClientRect(),out:{id:string;x:number;y:number;w:number;h:number;pick?:{x:number;y:number}}[]=[];
 for(const [id,a] of appliances){const b=bodyBox(a.mesh);if(b.isEmpty())continue;let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity,ok=true;
  for(let k=0;k<8;k++){const v=new T.Vector3(k&1?b.max.x:b.min.x,k&2?b.max.y:b.min.y,k&4?b.max.z:b.min.z).project(cam);if(v.z>1){ok=false;break;}const sx=cr.left+(v.x+1)/2*cr.width,sy=cr.top+(1-v.y)/2*cr.height;x0=Math.min(x0,sx);y0=Math.min(y0,sy);x1=Math.max(x1,sx);y1=Math.max(y1,sy);}
  if(ok&&x1>cr.left&&x0<cr.right&&y1>cr.top&&y0<cr.bottom){const o:{id:string;x:number;y:number;w:number;h:number;pick?:{x:number;y:number}}={id,x:Math.round(x0),y:Math.round(y0),w:Math.round(x1-x0),h:Math.round(y1-y0)};
   if(hitAt){const cx=(x0+x1)/2,cy=(y0+y1)/2,cand:{x:number;y:number;d:number}[]=[];for(let i=1;i<10;i++)for(let j=1;j<8;j++){const x=x0+(x1-x0)*i/10,y=y0+(y1-y0)*j/8;cand.push({x,y,d:Math.hypot(x-cx,y-cy)});}
    cand.sort((a,b)=>a.d-b.d);const hit=cand.find(c=>hitAt(c.x,c.y)===id);if(hit)o.pick={x:Math.round(hit.x),y:Math.round(hit.y)};}
   out.push(o);}}
 return out;}
if(typeof window!=='undefined')(window as unknown as {__atlasTactile?:object}).__atlasTactile={state:()=>tactileState(),sounds:()=>[...soundLog]};
/** v45: printed U numbers for a rail (white on the black rail, every U; cached per height). */
const U_TEX=new Map<number,T.Texture>();
function uRailTexture(units:number):T.Texture|undefined{if(typeof document==='undefined')return;let t=U_TEX.get(units);if(t)return t;
 const ppu=28,c=document.createElement('canvas');c.width=32;c.height=units*ppu;const g=c.getContext('2d');if(!g)return;g.fillStyle='rgba(235,240,243,.92)';g.font='700 15px Arial, Helvetica, sans-serif';g.textAlign='center';g.textBaseline='middle';
 for(let u=1;u<=units;u++){const y=c.height-(u-.5)*ppu;g.fillText(String(u),16,y);g.fillRect(4,c.height-u*ppu,24,1);}
 t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;U_TEX.set(units,t);return t;}
const NUT_GEO=new T.BoxGeometry(.011,.011,.003),NUT_MAT=new T.MeshStandardMaterial({color:0xc9d0d5,metalness:.9,roughness:.32});
const SIDE_MATS=new Map<number,T.MeshStandardMaterial>();
/** Perforated powder-coated steel side panel (alpha-tested holes, double-sided). */
function sidePanelMat(perf:T.Texture,ht:number):T.MeshStandardMaterial{const k=Math.round(ht*100);let m=SIDE_MATS.get(k);if(m)return m;
 const a=perf.clone();a.needsUpdate=true;a.repeat.set(1.24/.075,ht/.075);m=new T.MeshStandardMaterial({color:0x1d2226,metalness:.3,roughness:.55,alphaMap:a,alphaTest:.5,side:T.DoubleSide});SIDE_MATS.set(k,m);return m;}
function blobShadow(w:number,d:number,x:number,z:number,y=.003):T.Mesh{
 if(!BLOB_MAT){let map:T.Texture|undefined;if(typeof document!=='undefined'){const c=document.createElement('canvas');c.width=c.height=64;const g=c.getContext('2d')!;const gr=g.createRadialGradient(32,32,2,32,32,32);/* v45: soft contact shadow — dark occlusion core under the footprint, long feathered penumbra */gr.addColorStop(0,'rgba(0,0,0,.4)');gr.addColorStop(.35,'rgba(0,0,0,.24)');gr.addColorStop(.7,'rgba(0,0,0,.07)');gr.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=gr;g.fillRect(0,0,64,64);map=new T.CanvasTexture(c);}BLOB_MAT=new T.MeshBasicMaterial({color:0xffffff,map,transparent:true,depthWrite:false,opacity:map?1:.15,polygonOffset:true,polygonOffsetFactor:-1});}
 const m=new T.Mesh(BLOB_GEO,BLOB_MAT);m.scale.set(w,1,d);m.position.set(x,y,z);m.raycast=()=>{};m.renderOrder=-1;m.name='contact shadow';m.userData.sharedBlob=true;return m;
}

const portKey=(r:PortRef|null|undefined)=>r?`${r.device}\u0000${r.port}`:'';

/** Hover ring and persistent selected-port highlight, drawn on the same socket meshes the cables anchor to. */
function portOverlay(appliances:Map<string,SceneAppliance>,reduced:boolean){
 let hoverKey='',hoverObj:T.Group|null=null,selKey='',selObj:T.Group|null=null;
 const drop=(o:T.Group|null)=>{if(o){o.parent?.remove(o);disposeGroup(o);}};
 const socket=(r:PortRef)=>appliances.get(r.device)?.sockets.get(r.port);
 return {
  hover(r:PortRef|null){
   const k=portKey(r);if(k===hoverKey)return;
   drop(hoverObj);hoverObj=null;hoverKey=k;
   const s=r&&k!==selKey?socket(r):undefined;if(s)hoverObj=portHighlight(s,PORT_HOVER,false);
  },
  select(r:PortRef|null|undefined){
   drop(selObj);selObj=null;selKey=portKey(r);
   if(hoverKey===selKey){drop(hoverObj);hoverObj=null;hoverKey='';}
   const s=r?socket(r):undefined;if(s)selObj=portHighlight(s,PORT_SELECTED,true);
  },
  /** Call after the hardware meshes (and therefore the overlays parented to them) were disposed. */
  forget(){hoverObj=null;selObj=null;hoverKey='';selKey='';},
  /** true while the selected-port glow pulses (render-on-demand keeps drawing) */
  tick(ts:number):boolean{
   const fill=selObj?.getObjectByName('selected port fill') as T.Mesh<T.BufferGeometry,T.MeshBasicMaterial>|undefined;
   if(fill)fill.material.opacity=reduced?.45:.32+.2*(.5+.5*Math.sin(ts/260));
   return Boolean(fill)&&!reduced;
  },
 };
}

export type Atlas3dPort={scene:'network'|'rack';device:string;port:string;x:number;y:number;visible:boolean};
declare global{interface Window{__atlas3dPorts?:()=>Atlas3dPort[]}}

/** Test hook: viewport (client) coordinates of every simulated socket face, and whether a click there hits it. */
function registerPortProbe(kind:Atlas3dPort['scene'],appliances:Map<string,SceneAppliance>,cam:T.Camera,canvas:HTMLCanvasElement,roots:()=>T.Object3D[]){
 const ray=new T.Raycaster();
 const probe=():Atlas3dPort[]=>{
  const rect=canvas.getBoundingClientRect(),out:Atlas3dPort[]=[];
  cam.updateMatrixWorld();
  for(const r of roots())r.updateMatrixWorld(true);
  for(const [device,a] of appliances)for(const [port,s] of a.sockets){
   const ndc=worldSocket(s).point.project(cam);
   const x=rect.left+(ndc.x*.5+.5)*rect.width,y=rect.top+(1-(ndc.y*.5+.5))*rect.height;
   let visible=false;
   if(Math.abs(ndc.x)<=1&&Math.abs(ndc.y)<=1&&ndc.z<1){
    ray.setFromCamera(new T.Vector2(ndc.x,ndc.y),cam);
    const hit=portFromHits(ray.intersectObjects(roots(),true));
    visible=hit?.device===device&&hit.port===port;
   }
   out.push({scene:kind,device,port,x:Math.round(x),y:Math.round(y),visible});
  }
  return out;
 };
 window.__atlas3dPorts=probe;
 return()=>{if(window.__atlas3dPorts===probe)delete window.__atlas3dPorts;};
}

/** Where a racked device sits, for structured cable routing (rack centre x, half rack width, rack id). */
type RackSlot={rack:string;x:number;half:number;z:number};
type Routing={/** inter-rack overhead path (scene coords) from the shared DC layout: src/dc/placement.ts overheadRoute */overhead?:(rackA:string,rackB:string,lane:number)=>T.Vector3[]|undefined;racks:Map<string,RackSlot>;trayY:number;/** Cable managers per rack (world space): horizontal finger ducts and the side vertical channels. */managers?:Map<string,CableManager[]>};
/** Data-center routing: out of the port, sideways into the rack's vertical cable manager, then either along the
   manager to the far port (same rack and face) or up into the overhead ladder tray, across, and down the far
   rack's manager. Each cable gets its own small lane offset so bundles stay readable. */
function managedCurve(a:SceneAnchor,b:SceneAnchor,ra:RackSlot,rb:RackSlot,trayY:number,lane:number,overhead?:Routing['overhead']):T.CurvePath<T.Vector3>{
 const off=((lane%9)-4)*.009;
 // different racks: the same raceway / spine route the floor plan and elevation use (shared DC layout), via each rack's side channel
 const ov=ra.rack!==rb.rack?overhead?.(ra.rack,rb.rack,lane%9):undefined;
 if(ov&&ov.length>=2){const out=(s:SceneAnchor)=>s.point.clone().addScaledVector(s.normal,.05),p1=out(a),q1=out(b),xa=ra.x+(a.point.x>=ra.x?1:-1)*(ra.half+.045),xb=rb.x+(b.point.x>=rb.x?1:-1)*(rb.half+.045),ty=ov[1].y;
  const mid=ov.slice(1,-1).map(v=>v.clone());if(mid.length){mid[0].x=xa;mid[mid.length-1].x=xb;}
  const pts=[a.point.clone(),p1,new T.Vector3(xa,p1.y,p1.z),new T.Vector3(xa,ty,p1.z),...mid,new T.Vector3(xb,ty,q1.z),new T.Vector3(xb,q1.y,q1.z),q1,b.point.clone()];
  const path=new T.CurvePath<T.Vector3>();for(let i=0;i<pts.length-1;i++)if(pts[i].distanceTo(pts[i+1])>1e-6)path.add(new T.LineCurve3(pts[i],pts[i+1]));return path;}
 const out=(s:SceneAnchor)=>s.point.clone().addScaledVector(s.normal,.05);
 const side=(s:SceneAnchor,r:RackSlot)=>r.x+(s.point.x>=r.x?1:-1)*(r.half+.045+Math.abs(off)*.5);
 const p1=out(a),q1=out(b),xa=side(a,ra),xb=side(b,rb);
 const pts:T.Vector3[]=[a.point.clone(),p1,new T.Vector3(xa,p1.y,p1.z)];
 if(ra.rack===rb.rack&&Math.sign(a.normal.z)===Math.sign(b.normal.z)&&xa===xb)pts.push(new T.Vector3(xb,q1.y,q1.z));
 else{
  const ty=trayY+off*.5,za=ra.z+off*2,zb=rb.z+off*2,xs=off*3;
  pts.push(new T.Vector3(xa,ty,p1.z),new T.Vector3(xa,ty,za));
  // Same row: along the row tray. Different rows: to the spine tray at x≈0, across the aisles, then along the far row.
  if(Math.abs(ra.z-rb.z)<1e-6)pts.push(new T.Vector3(xb,ty,za));
  else pts.push(new T.Vector3(xs,ty,za),new T.Vector3(xs,ty,zb),new T.Vector3(xb,ty,zb));
  pts.push(new T.Vector3(xb,ty,q1.z),new T.Vector3(xb,q1.y,q1.z));
 }
 pts.push(q1,b.point.clone());
 const path=new T.CurvePath<T.Vector3>();
 for(let i=0;i<pts.length-1;i++)if(pts[i].distanceTo(pts[i+1])>1e-6)path.add(new T.LineCurve3(pts[i],pts[i+1]));
 return path;
}
/** Cable ID flags near both ends (shared geometry/material). */
const TRAY_MAT=new T.MeshStandardMaterial({color:0x8a939a,metalness:.6,roughness:.45}),LABEL_GEO=new T.BoxGeometry(.03,.018,.006),LABEL_MAT=new T.MeshStandardMaterial({color:0xf4f6f7,roughness:.6}),VELCRO_MAT=new T.MeshStandardMaterial({color:0x15171a,roughness:.95});
type CableLook={/** v41: 3D cable display — true-scale outside diameter × the mode's scale; ghost = translucent; indicators = runs hidden (kept for picking / dashed hover) */display?:{mode:Cable3dMode;unitsPerM:number};/** bench rack frames per racked device: footprint and top (m) — cords rise in the frame's side channel, frame-to-frame runs use an overhead tray */frames?:ReadonlyMap<string,{minX:number;maxX:number;minZ:number;maxZ:number;top:number}>;mode?:CableColorMode;onDown?:(m:T.Mesh)=>void;/** floor obstacles for bench routing (A*), with the device ids each one belongs to */obstacles?:{ids:ReadonlySet<string>;f:Footprint}[];/** fixed bundle lane index per cable (incremental rebuilds keep lanes stable) */lanes?:ReadonlyMap<string,number>;/** skip console/power cords (built separately) */noService?:boolean};
function addPhysicalCables(layer:T.Object3D,board:Board,appliances:Map<string,SceneAppliance>,highlight:readonly string[],curves:CableCurves,radius:number,routing?:Routing,look:CableLook={}){
 let lane=0;const routes:T.Vector3[][]=[],bundle=new Map<string,number>(),pairPath=new Map<string,[number,number][]>();
 for(const c of board.cables){
  const a=appliances.get(c.a.device)?.sockets.get(c.a.port),b=appliances.get(c.b.device)?.sockets.get(c.b.port);
  if(!a||!b)continue;
  const startN=layer.children.length;
  const verified=highlight.includes(c.id);
  const up=linkDetail(board,c).up,appearance=sceneCableAppearance(c,up,verified);
  // Optional colour modes (VLAN, speed, status); without a mode the real jacket colours stay as before.
  if(look.mode&&!verified)appearance.color=new T.Color(cableColor(board,c,look.mode).color);
  if(look.mode==='vlan'){const vc=cableColor(board,c,'vlan').color;for(const s of [a,b])layer.add(portVlanRing(s,vc));} // v49: VLAN overlay rings each cabled port's aperture
  const ra=routing?.racks.get(c.a.device),rb=routing?.racks.get(c.b.device);
  const mgrs=ra&&rb&&ra.rack===rb.rack?routing?.managers?.get(ra.rack):undefined,dressed=Boolean(mgrs?.some(m=>m.kind==='horizontal'));
  let route:T.Vector3[]|undefined;
  if(dressed){route=routeVia(worldSocket(a),worldSocket(b),mgrs!,lane++,c.type?minBendM(c.type):0);const pa=at(board,c.a.device)?.kind==='patch',pb=at(board,c.b.device)?.kind==='patch';const mb=c.type?minBendM(c.type):.03;
   // Structured cabling leaves a small service loop at the patch-panel end (re-termination slack), never tighter than the bend radius.
   if(pa||pb)route=serviceLoop(route,Math.max(mb,.012),pb?route.length-4:3);routes.push(route);}
  // Desk/room device to racked gear (QA31a B-6): the cord drops to a floor box / wall-plate keystone under the device,
  // the permanent link runs along the floor (raised-floor / cable path) to the rack and up its vertical manager.
  if(!route&&routing&&(Boolean(ra)!==Boolean(rb))){const desk=ra?worldSocket(b):worldSocket(a),rk=ra?worldSocket(a):worldSocket(b),slot=(ra??rb)!,fy=.012;
   const dOut=desk.point.clone().addScaledVector(desk.normal,.06),rOut=rk.point.clone().addScaledVector(rk.normal,.06),side=slot.x+(rk.point.x>=slot.x?1:-1)*(slot.half+.045);
   const pts=[desk.point.clone(),dOut,new T.Vector3(dOut.x,fy,dOut.z),new T.Vector3(side,fy,dOut.z),new T.Vector3(side,fy,rOut.z),new T.Vector3(side,rOut.y,rOut.z),rOut,rk.point.clone()];
   route=ra?pts.reverse():pts;
   const box=new T.Mesh(FLOOR_BOX_GEO,FLOOR_BOX_MAT);box.position.set(dOut.x,.006,dOut.z);box.raycast=()=>{};box.name=`floor box / wall-plate drop ${c.id}`;layer.add(box);}
  // Bench (no rack routing): cords leave each port straight for at least the bend radius, then
  //  · within one rack frame: run up/down the frame's side channel (a vertical lane beside the posts),
  //  · between devices: drop to the floor, run along it (orthogonal legs) and rise to the other port; desk PCs/phones get a
  //    floor box at the drop. Parallel links between the same two devices bundle on lanes 14 mm apart.
  if(!route&&!routing){const da=at(board,c.a.device),db=at(board,c.b.device),desk=(d?:Device)=>d?.kind==='workstation'||d?.kind==='phone';
   const A=worldSocket(a),Bz=worldSocket(b),mb=Math.max(c.type?minBendM(c.type):.02,.02),lead=Math.max(.06,mb*1.25);
   const pk=[c.a.device,c.b.device].sort().join('|'),k=look.lanes?.get(c.id)??bundle.get(pk)??0;bundle.set(pk,k+1);const off=k*.014;
   const ao=A.point.clone().addScaledVector(A.normal,lead),bo=Bz.point.clone().addScaledVector(Bz.normal,lead);
   let pts:T.Vector3[];
   const fa=look.frames?.get(c.a.device),fb=look.frames?.get(c.b.device);
   // vertical-manager channel beside the frame posts (TIA-569 pathway), on the side facing the run
   const chan=(f:{minX:number;maxX:number},o:T.Vector3,toward:number)=>toward>=o.x?f.maxX+.035:f.minX-.035;
   if(fa&&fb&&fa!==fb&&!(fa.minX===fb.minX&&fa.minZ===fb.minZ)){
    // frame to frame: up the side channel, along an overhead ladder tray above the frames, down the far frame's channel
    const ty=Math.max(fa.top,fb.top)+.14+off*.4,sa=chan(fa,ao,bo.x)+off,sb=chan(fb,bo,ao.x)+off,tz=Math.min(ao.z,bo.z)-.02+off;
    pts=[A.point.clone(),ao,new T.Vector3(sa,ao.y,ao.z),new T.Vector3(sa,ty,ao.z),new T.Vector3(sa,ty,tz),new T.Vector3(sb,ty,tz),new T.Vector3(sb,ty,bo.z),new T.Vector3(sb,bo.y,bo.z),bo,Bz.point.clone()];
    if(k===0){const span=Math.abs(sb-sa),tray=new T.Mesh(new T.BoxGeometry(span+.1,.012,.18),TRAY_MAT);tray.position.set((sa+sb)/2,ty-.012,tz);tray.raycast=()=>{};tray.name=`overhead ladder tray ${c.id}`;layer.add(tray);}}
   else if(da?.rack&&da.rack===db?.rack&&!desk(da)&&!desk(db)){const sx=(A.point.x+Bz.point.x)/2+.72+off,z=Math.max(ao.z,bo.z)+off*.5;
    pts=[A.point.clone(),ao,new T.Vector3(ao.x,ao.y,z),new T.Vector3(sx,ao.y,z),new T.Vector3(sx,bo.y,z),new T.Vector3(bo.x,bo.y,z),bo,Bz.point.clone()];}
   else{const fy=.012+off*.3;
    // floor run: grid A* around the gear standing on the floor (never under a device, frame or desk), lane-offset per bundle
    const obs=(look.obstacles??[]).filter(o=>!o.ids.has(c.a.device)&&!o.ids.has(c.b.device)).map(o=>o.f);
    // one A* per device pair; the bundle's other cables reuse its corners, re-snapped onto their own ports
    let corners=pairPath.get(pk);if(!corners){corners=floorPath([ao.x,ao.z],[bo.x,bo.z],obs).slice(1,-1).map(([x,z])=>[x,z] as [number,number]);pairPath.set(pk,corners);}
    const mid=corners.map(([x,z]):[number,number]=>[x+off,z+off]);if(mid.length){if(Math.abs(mid[0][0]-ao.x)<Math.abs(mid[0][1]-ao.z))mid[0][0]=ao.x;else mid[0][1]=ao.z;const l=mid[mid.length-1];if(Math.abs(l[0]-bo.x)<Math.abs(l[1]-bo.z))l[0]=bo.x;else l[1]=bo.z;}
    const run=[...mid.map(([x,z])=>new T.Vector3(x,fy,z)),...(mid.length?[]:[new T.Vector3(bo.x,fy,ao.z)])];
    // a racked end rises in its frame's vertical-manager channel (not up the face of the gear below it)
    const up=(f:typeof fa,o:T.Vector3,from:number):T.Vector3[]=>{if(!f)return [new T.Vector3(o.x,fy,o.z)];const s=chan(f,o,from);return [new T.Vector3(s,fy,o.z),new T.Vector3(s,o.y,o.z)];};
    pts=[A.point.clone(),ao,...up(fa,ao,bo.x).reverse(),...run,...up(fb,bo,ao.x),bo,Bz.point.clone()];
    for(const [d,o] of [[da,ao],[db,bo]] as const)if(desk(d)&&k===0){const box=new T.Mesh(FLOOR_BOX_GEO,FLOOR_BOX_MAT);box.position.set(o.x,.006,o.z);box.raycast=()=>{};box.name=`floor box ${c.id}`;layer.add(box);}}
   route=pts.filter((p,i)=>i===0||p.distanceTo(pts[i-1])>1e-4);}
  const curve0=route?roundedPath(route,Math.max(c.type?minBendM(c.type):.02,.02)):ra&&rb&&routing?managedCurve(worldSocket(a),worldSocket(b),ra,rb,routing.trayY,lane++,routing.overhead):sceneCableCurve(worldSocket(a),worldSocket(b),Boolean(c.type&&CABLE_TYPES[c.type].material==='copper'&&c.media==='fiber'),c.type?minBendM(c.type):0);
  // v42 breakout fan-out: every leg leaves the head port along one shared trunk to a moulded split boot, then fans out
  const boHead=c.type&&BREAKOUT[c.type]?breakoutHead(board,c):undefined,boHeadIsA=Boolean(boHead&&boHead.device===c.a.device&&boHead.port===c.a.port),fanLen=(look.display?.unitsPerM??2.6)*.35;
  const fan=boHead?fanOut(curve0,boHeadIsA,fanLen):undefined,curve=fan?.curve??curve0;
  curves.set(c.id,curve);
  // Minimum bend radius: flag a direct route that kinks tighter than the cable allows (tray routes use managed corners).
  if(!(ra&&rb)&&c.type){const mb=minBendM(c.type),mr=curveMinRadius(curve),span=worldSocket(a).point.distanceTo(worldSocket(b).point);if(span>=5*mb&&mr.radius<mb*.9){BEND_WARNINGS.set(c.id,`${CABLE_TYPES[c.type].label}: drawn bend ${Math.round(mr.radius*1000)} mm is tighter than the ${Math.round(mb*1000)} mm minimum — reroute with a larger loop.`);const mk=new T.Mesh(BEND_GEO,BEND_MAT);mk.position.copy(mr.at);mk.name=`bend warning ${c.id}`;mk.userData.bendWarning=BEND_WARNINGS.get(c.id);mk.raycast=()=>{};layer.add(mk);}else BEND_WARNINGS.delete(c.id);}
  const cable=new T.Mesh(
   new T.TubeGeometry(curve,ra&&rb?Math.min(72,Math.max(24,Math.round(curve.getLength()*14))):24,(look.display&&c.type?Math.max(.0009,cableMech(c.type).diameterMm/2000*look.display.unitsPerM*cable3dScale(look.display.mode)):radius*appearance.gauge)*(verified?1.36:1),6,false),
   /* v45: jacket sheen — a thin satin clearcoat over the PVC/LSZH colour reads as a real cable, not a matte tube */new T.MeshPhysicalMaterial({color:appearance.color,roughness:Math.max(.42,appearance.roughness),metalness:.02,clearcoat:.55,clearcoatRoughness:.38,sheen:.35,sheenRoughness:.5,sheenColor:new T.Color(0xffffff),emissive:verified?CABLE_COLORS.verified:0,emissiveIntensity:verified?.32:0,...(look.display?.mode==='ghost'?{transparent:true,opacity:GHOST_OPACITY,depthWrite:false}:{})})
  );
  if(look.display?.mode==='indicators'){cable.visible=false;cable.userData.indicatorRun=true;}
  if(fan&&look.display?.mode!=='indicators'){const r=(cable.geometry as T.TubeGeometry).parameters.radius,bo=BREAKOUT[c.type!]!,mat=cable.material as T.MeshStandardMaterial;
   // shared trunk (thicker, the head's own cable) + moulded split boot; every leg draws an identical copy (incremental rebuilds stay per cable)
   const trunk=new T.Mesh(new T.TubeGeometry(new T.LineCurve3(fan.head,fan.split),6,r*(bo.legs>=8?2.1:bo.legs>=4?1.7:1.4),8,false),mat);trunk.name=`breakout trunk ${c.id}`;trunk.raycast=()=>{};trunk.userData.breakoutTrunk=true;layer.add(trunk);
   const boot=new T.Mesh(SPLIT_BOOT_GEO,SPLIT_BOOT_MAT);boot.position.copy(fan.split).addScaledVector(fan.dir,-fanLen*.06);boot.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),fan.dir);boot.scale.set(r*(bo.legs>=8?4:3.4),fanLen*.2,r*(bo.legs>=8?4:3.4));boot.name=`breakout split boot ${c.id} ×${bo.legs}`;boot.raycast=()=>{};boot.userData.breakoutBoot=bo.legs;layer.add(boot);}
  cable.castShadow=true;cable.raycast=()=>{};cable.userData.cableId=c.id;cable.userData.curve=curve;cable.name=`cable ${c.id}`;
  if(look.mode==='status'&&!up){const m=cable.material as T.MeshStandardMaterial;m.transparent=true;m.opacity=.5;look.onDown?.(cable);}
  layer.add(cable);
  // TIA-606 label flags at both ends of every cable (text in cableEndLabels; userData carries it for tooltips).
  if(look.display?.mode!=='indicators'){const txt=cableEndLabels(board,c);[.015,.985].forEach((t,k)=>{const tag=new T.Mesh(LABEL_GEO,LABEL_MAT);tag.position.copy(curve.getPointAt(t));tag.name=`cable label ${c.id}`;tag.userData.label=txt[k];tag.raycast=()=>{};layer.add(tag);});}
  for(let i=startN;i<layer.children.length;i++)layer.children[i].userData.ownerCable=c.id;
 }
 // Hook-and-loop straps where dressed cables share a manager (black velcro rings around the bundle).
 if(routes.length&&routing?.managers&&look.display?.mode!=='indicators'){const all=[...routing.managers.values()].flat();for(const s of velcroStraps(routes,all,radius)){const ring=new T.Mesh(new T.TorusGeometry(s.r,radius*.45,5,14),VELCRO_MAT);ring.position.copy(s.at);if(s.axis==='x')ring.rotation.y=Math.PI/2;else ring.rotation.x=Math.PI/2;ring.name='velcro strap';ring.raycast=()=>{};layer.add(ring);}}
 // Service plane: console cables and power cords between service sockets (thin, jacket colour; never data links).
 for(const c of look.noService?[]:serviceCables(board)){
  const startN=layer.children.length;
  const a=appliances.get(c.a.device)?.service?.get(c.a.port),z=appliances.get(c.b.device)?.service?.get(c.b.port);if(!a||!z)continue;
  // Cords dressed like real ones: straight out of the inlet, across to the outlet's side, down/up the frame, into the outlet.
  const A=worldSocket(a),Z=worldSocket(z),ao=A.point.clone().addScaledVector(A.normal,.06),zo=Z.point.clone().addScaledVector(Z.normal,.06);
  const cpts=[A.point.clone(),ao,new T.Vector3(zo.x,ao.y,ao.z),new T.Vector3(zo.x,zo.y,ao.z),zo,Z.point.clone()].filter((p,i,arr)=>i===0||p.distanceTo(arr[i-1])>1e-4);
  const curve=cpts.length>2?roundedPath(cpts,.03):sceneCableCurve(A,Z,false,c.type?minBendM(c.type):0);
  const cord=new T.Mesh(new T.TubeGeometry(curve,24,radius*(c.media==='power'?1.3:.8),6,false),new T.MeshStandardMaterial({color:new T.Color(CABLE_STYLE[c.type!]?.color??'#64748b'),roughness:.6,metalness:.05}));
  cord.raycast=()=>{};cord.name=`${c.media} cord ${c.id}`;cord.userData.serviceCableId=c.id;layer.add(cord);
  // cord heads seated in both sockets (moulded C13/C15/C19 body along the socket normal), plus the vendor retention clip
  for(const [sk,end] of [[a,c.a],[z,c.b]] as const){const w=worldSocket(sk),dv=at(board,end.device);const head=new T.Mesh(CORD_HEAD_GEO,c.media==='power'?CORD_HEAD_MAT:CON_HEAD_MAT);head.position.copy(w.point).addScaledVector(w.normal,.012);head.lookAt(w.point.clone().add(w.normal));head.raycast=()=>{};head.name=`cord head ${c.id}`;layer.add(head);
   const ret=dv?cordRetention(dv,end.port):'none';if(ret!=='none'){const clip=new T.Mesh(CLIP_GEO,CLIP_MAT);clip.position.copy(head.position).addScaledVector(w.normal,-.004);clip.quaternion.copy(head.quaternion);clip.raycast=()=>{};clip.name=`cord retention ${ret}`;layer.add(clip);}}
  for(let i=startN;i<layer.children.length;i++)layer.children[i].userData.ownerCable=c.id;
 }
}

const DESK_H=1.0,DESK_TOP_GEO=new T.BoxGeometry(1.8,.04,1.0),DESK_LEG_GEO=new T.BoxGeometry(.05,1,.05),DESK_MAT=new T.MeshStandardMaterial({color:0xc8b79a,roughness:.75}),DESK_LEG_MAT=new T.MeshStandardMaterial({color:0x50575d,metalness:.5,roughness:.4});
const FLOOR_BOX_GEO=new T.BoxGeometry(.08,.012,.08),FLOOR_BOX_MAT=new T.MeshStandardMaterial({color:0x9aa3a9,metalness:.5,roughness:.4});
const CORD_HEAD_GEO=new T.BoxGeometry(.034,.026,.024),CORD_HEAD_MAT=new T.MeshStandardMaterial({color:0x16181b,roughness:.6}),CON_HEAD_MAT=new T.MeshStandardMaterial({color:0x3b82f6,roughness:.55}),CLIP_GEO=new T.TorusGeometry(.026,.0018,4,12),CLIP_MAT=new T.MeshStandardMaterial({color:0xc9d1d6,metalness:.6,roughness:.35});
const BLANK_GEO=new T.BoxGeometry(1.14,.086,.012),BLANK_MAT=new T.MeshStandardMaterial({color:0x2a2f34,roughness:.62,metalness:.15,envMapIntensity:1.4}); /* v45 QA: blanking panels read charcoal, not void */
const OUTLET_GEO=new T.BoxGeometry(.02,.016,.008),OUTLET_MAT=new T.MeshStandardMaterial({color:0x0a0b0c,roughness:.8});
const CORD_MAT=new T.LineBasicMaterial({color:0x121417});
/** Canvas-text sprite (browser only; returns undefined where no DOM canvas exists). */
function labelSprite(text:string):T.Sprite|undefined{
 if(typeof document==='undefined'||!text)return;
 const c=document.createElement('canvas');c.width=640;c.height=112;const g=c.getContext('2d');if(!g)return;
 g.fillStyle='rgba(20,24,28,.9)';g.beginPath();g.roundRect(0,0,640,112,14);g.fill();g.fillStyle='#f2f5f6';g.font='700 58px Arial, Helvetica, sans-serif';g.textAlign='center';g.textBaseline='middle';let t=text;while(g.measureText(t).width>600&&t.length>4)t=t.slice(0,-1);g.fillText(t,320,58);
 const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;const sp=new T.Sprite(new T.SpriteMaterial({map:tex,depthWrite:false,depthTest:false,toneMapped:false}));sp.renderOrder=28;sp.scale.set(1.12,.2,1);sp.name=`label ${text}`;sp.raycast=()=>{};return sp;
}
/** QA39: thin glowing device outline (selection / hover) — crisp box edges drawn over the scene plus a faint additive
    halo; no post-processing pass. Unit box; place it with placeOutline(). */
const UNIT_EDGES=new T.EdgesGeometry(new T.BoxGeometry(1,1,1)),UNIT_BOX=new T.BoxGeometry(1,1,1);
export function outlineBox(color:number,opacity=.95):T.Group{
 const g=new T.Group();g.name='device outline';
 const edges=new T.LineSegments(UNIT_EDGES,new T.LineBasicMaterial({color,transparent:true,opacity,depthTest:false,toneMapped:false}));edges.renderOrder=31;
 const halo=new T.Mesh(UNIT_BOX,new T.MeshBasicMaterial({color,transparent:true,opacity:opacity*.16,depthWrite:false,side:T.BackSide,toneMapped:false,blending:T.AdditiveBlending}));halo.scale.setScalar(1.035);halo.renderOrder=30;
 for(const o of [g,edges,halo])o.raycast=()=>{};g.add(edges,halo);g.visible=false;g.userData.outline=true;return g;
}
/** Fit an outline around a world box (slightly padded); hides it for no box. Returns true when it changed. */
export function placeOutline(g:T.Object3D,box?:T.Box3):boolean{
 if(!box||box.isEmpty()){const was=g.visible;g.visible=false;return was;}
 const c=box.getCenter(new T.Vector3()),s=box.getSize(new T.Vector3()).addScalar(.02);
 if(g.visible&&g.position.distanceToSquared(c)<1e-8&&g.scale.distanceToSquared(s)<1e-8)return false;
 g.position.copy(c);g.scale.copy(s);g.visible=true;g.updateMatrixWorld(true);return true;
}
/** Outline sized like the old wireframe selection box (NetworkScene per-device selection). */
/** v41 ghost cables: translucent everywhere except the focused cables */
export const GHOST_OPACITY=.25;
/** bench scene units per metre (a 19-inch, 482.6 mm face is drawn ≈ 1.33 units wide) */
const BENCH_UPM=2.75;
/** v43: the LED under the pointer in 3D → the canvas carries data-led / data-led-look / data-led-device (same contract as the
    2D faceplate attributes) and an `atlas-led` window event fires on change, so the Explain layer can say "This light means…". */
export function markLed(el:HTMLElement,hits:T.Intersection[],e:MouseEvent|PointerEvent){
 const h=hits[0]?.object;let id='',look='',dev='';
 if(h){const u=h.userData??{};if(u.statusLed){id=`led:${u.statusLed}`;look=String(u.ledLook??'');}else if(u.portLed){id=`port:${(u.portLed as {slot:string}).slot}`;look=String(u.ledLook??'');}
  if(id){let c:T.Object3D|null=h;while(c&&!c.userData?.deviceId)c=c.parent;dev=c?String(c.userData.deviceId):'';}}
 if((el.dataset.led??'')===id&&(el.dataset.ledDevice??'')===dev)return;
 if(id){el.dataset.led=id;el.dataset.ledDevice=dev;el.dataset.ledLook=look;}else{delete el.dataset.led;delete el.dataset.ledDevice;delete el.dataset.ledLook;}
 window.dispatchEvent(new CustomEvent('atlas-led',{detail:id?{led:id,device:dev,look,x:e.clientX,y:e.clientY}:null}));
}
/** v42: breakout fan-out — re-shape a leg's curve so it leaves the head socket along the shared trunk to the split point. */
const SPLIT_BOOT_GEO=new T.CylinderGeometry(1,1.15,1,14,1),SPLIT_BOOT_MAT=new T.MeshStandardMaterial({color:0x22272c,roughness:.55,metalness:.08});
function fanOut(c:T.Curve<T.Vector3>,headIsA:boolean,len:number):{curve:T.Curve<T.Vector3>;head:T.Vector3;split:T.Vector3;dir:T.Vector3}|undefined{
 let pts=c.getSpacedPoints(48);if(!headIsA)pts=pts.reverse();const head=pts[0].clone();
 const total=pts.reduce((a,p,i)=>i?a+p.distanceTo(pts[i-1]):0,0),L=Math.min(len,total*.4);
 // trunk follows the route's own first stretch (straight out of the cage, then wherever the run goes)
 const far=pts.find(p=>p.distanceTo(head)>=L)??pts[pts.length-1],dir=far.clone().sub(head);if(dir.lengthSq()<1e-10)return;dir.normalize();const split=head.clone().addScaledVector(dir,L);
 // legs rejoin their own route a little past the split so the fan opens gradually (no sharp V at the boot)
 const rest=pts.filter(p=>p.distanceTo(head)>L*1.9);if(rest.length<2)return;
 let out=[head,head.clone().addScaledVector(dir,L*.5),split,...rest];if(!headIsA)out=out.reverse();
 return {curve:new T.CatmullRomCurve3(out,false,'centripetal'),head,split,dir};
}
const outlineSized=(w:number,h:number,d:number)=>{const g=outlineBox(DEVICE_SELECTED);g.scale.set(w,h,d);return g;};
function verifiedCurves(highlight:readonly string[],curves:CableCurves){
 return highlight.map(id=>curves.get(id)).filter((curve):curve is T.Curve<T.Vector3>=>Boolean(curve));
}

/** The builder sends immutable x/y edits on every drag step; don't rebuild the hardware for them. */
/** Same devices and models; only cables or port settings (shutdown, optics, VLAN profiles) differ, so meshes can update in place. */
const PORT_FIELDS=new Set<keyof Device>(['x','y','disabled','optics','portProfiles','vlan']);
function samePhysicalLayout(previous:Board,next:Board){
 return previous.racks===next.racks&&previous.devices.length===next.devices.length&&next.devices.every((d,i)=>{
  const peer=previous.devices[i];if(d===peer)return true;if(d.id!==peer.id)return false;
  const keys=new Set([...Object.keys(d),...Object.keys(peer)] as (keyof Device)[]);
  return [...keys].every(k=>PORT_FIELDS.has(k)||d[k]===peer[k]);
 });
}
function sameNetworkHardware(previous:Board,next:Board){
 return previous.devices.length===next.devices.length&&previous.cables===next.cables&&next.devices.every((d,i)=>{
  const peer=previous.devices[i];
  if(d===peer)return true;
  const fields=Object.keys(d) as (keyof Device)[];
  return fields.length===Object.keys(peer).length&&fields.every(k=>k==='x'||k==='y'||d[k]===peer[k]);
 });
}

/** Desk/ceiling endpoints (no rack units) that are drawn at true scale instead of the rack-gear stretch. */
const isDeskEndpoint=(d:Device)=>d.kind==='ap'||d.kind==='phone';
function tierHeight3D(d:Device):number{
 if(d.kind==='workstation')return .44;
 if(isDeskEndpoint(d))return .17;
 return deviceUnits(d)>=2?.29:.165;
}
/** Bench (staging shelf) tier height: per-model rack units, so a 1U server is not stacked like a 2U one. */
function benchHeight3D(d:Device):number{
 if(d.kind==='workstation')return .42;
 if(isDeskEndpoint(d))return .13;
 return deviceUnits(d)>=2?.18:.09;
}

function projectAnchor(id:string,center:T.Vector3,halfH:number,cam:T.Camera,container:HTMLElement):HoverAnchor{
 const topV=center.clone().add(new T.Vector3(0,halfH,0)).project(cam);
 const botV=center.clone().add(new T.Vector3(0,-halfH,0)).project(cam);
 const midV=center.clone().project(cam);
 const w=container.clientWidth,h=container.clientHeight,offTop=container.offsetTop;
 const x=(midV.x*.5+.5)*w;
 const yTop=offTop+(1-(topV.y*.5+.5))*h;
 const yBot=offTop+(1-(botV.y*.5+.5))*h;
 return {id,x,y:(yTop+yBot)/2,topEdge:Math.min(yTop,yBot),bottomEdge:Math.max(yTop,yBot)};
}

/** WASD/arrows, Q/E, F and 1–6/0 now come from the shared CameraRig (focus the 3D view); kept as a no-op for callers. */
function attachCameraPanKeys(_cam:T.PerspectiveCamera,_controls:RigControls){return ()=>{};
}
function legacyPanKeys(cam:T.PerspectiveCamera,controls:RigControls){
 const onKey=(e:KeyboardEvent)=>{
  const tag=(document.activeElement?.tagName||'').toUpperCase();
  if(tag==='INPUT'||tag==='SELECT'||tag==='TEXTAREA')return;
  const key=e.key.toLowerCase();
  if(!['w','a','s','d'].includes(key))return;
  const forward=new T.Vector3();cam.getWorldDirection(forward);forward.y=0;
  if(forward.lengthSq()<1e-4)forward.set(0,0,-1);else forward.normalize();
  const right=new T.Vector3().crossVectors(forward,new T.Vector3(0,1,0)).normalize();
  const step=.75;
  const delta=key==='w'?forward.multiplyScalar(step):key==='s'?forward.multiplyScalar(-step):key==='d'?right.multiplyScalar(step):right.multiplyScalar(-step);
  cam.position.add(delta);controls.target.add(delta);controls.update();
 };
 window.addEventListener('keydown',onKey);
 return()=>window.removeEventListener('keydown',onKey);
}

/** Push overlay props into the live guide layer without rebuilding the scene. */
function useGuideProps(guideRef:{current:Guide|null},labels:boolean,focus:ExerciseFocus,ghost:GhostCable,xray:boolean){
 useEffect(()=>{guideRef.current?.setLabels(labels);},[labels]);
 useEffect(()=>{guideRef.current?.setFocus(focus??null);},[focus?.device,focus?.port,focus?.label,focus?.zoom]);
 useEffect(()=>{guideRef.current?.setGhost(ghost??null);},[ghost?.a.device,ghost?.a.port,ghost?.b.device,ghost?.b.port,ghost?.type]);
 useEffect(()=>{guideRef.current?.setXray(xray);},[xray]);
}
export function RackScene({
 board,
 highlight=[],
 selected='',
 onSelect,
 onHover,
 onDismissHover,
 onInspect360,
 onPort,
 selectedPort=null,
 onPlace,
 cableColorMode,labels=true,exerciseFocus=null,ghostCable=null,xray=false,onComponent,swapPose=null,onPartDrag,onPortHover,heldCable=null,onCableHover,onCableClick,selectedCable=null,cableTrace=0,checkPath=null,handTool,multiSelected=[],onBoxSelect,
}:{
 board:Board;
 /** One undoable edit after a valid rack/bench drop; preview never writes the board. */
 onPlace?:(id:string,drop:RackDrop)=>void;
 highlight?:string[];
 selected?:string;
 onSelect?:(id:string)=>void;
 onHover?:(a:HoverAnchor)=>void;
 onDismissHover?:()=>void;
 onInspect360?:(id:string)=>void;
 /** Click (no drag) on a simulated port socket. When omitted, ports are not clickable. */
 onPort?:(device:string,port:string)=>void;
 selectedPort?:{device:string;port:string}|null;
 /** Cable jacket colouring: 'type' = real jacket colours; 'vlan' | 'speed' | 'status' recolour (down links pulse in 'status'). Omit for the classic look. */
 cableColorMode?:CableColorMode;
 /** Floating role-coloured device labels and role accents (default true). */
 labels?:boolean;
 /** Guided-exercise focus: camera glides to the device/port, beacon + bouncing arrow + caption, room dims. */
 exerciseFocus?:ExerciseFocus;
 /** Translucent animated "plug here" cable between two ports in the right jacket colour. */
 ghostCable?:GhostCable;
 /** Semi-transparent chassis covers to show seated optics and internals. */
 xray?:boolean;
 /** Click on an anatomy part (LED, PSU, fan, console, button, module…) — deviceComponents() id. Port clicks still go to onPort. */
 onComponent?:(device:string,componentId:string)=>void;
 /** Pose one field-replaceable part of one racked device (poses.ts PartPose); null = all seated. */
 swapPose?:SwapPose|null;
 /** Fired while dragging a swappable part (PSU, fan, optic, line card) along its insertion axis: deltaM > 0 = pulled out. */
 onPartDrag?:(deviceId:string,part:SwapPart,slot:string,deltaM:number)=>void;
 /** Pointer enters a port socket (port name) or leaves it (null) — for fit-reason tooltips and drag targets. */
 onPortHover?:(deviceId:string,port:string|null,/** v40: the port's projected screen rect (viewport px) for the port card */rect?:{x:number;y:number;w:number;h:number})=>void;
 /** Cable being carried with its first end seated (3D plug + lead at that port). */
 heldCable?:HeldCable;
 /** v40: pointer over a cable (its id + client point) or off it (null) — the cable card */
 onCableHover?:(id:string|null,pt?:{x:number;y:number})=>void;
 /** v40: click (or Enter after C) on a cable */
 onCableClick?:(id:string,pt?:{x:number;y:number})=>void;
 /** v40: the pinned cable (glow, end markers, trace pulse) */
 selectedCable?:string|null;
 /** v40: bump to replay the trace pulse along the selected cable */
 cableTrace?:number;
 /** v41: Check my setup — the diagnosed path (cable ids) glows green and its failing cable red, in every 3D cable mode */
 checkPath?:{cables:string[];fail?:string}|null;
 /** v42: the Hand tool (or Space) is active — the left button pans the camera instead of orbiting */handTool?:boolean;
 /** v42: the shared multi-selection (Builder's selection set): every member glows; on the bench a drag moves them together */multiSelected?:string[];
 /** v42: 3D box select result (window left→right = fully inside, crossing right→left = touching; Shift adds, Alt/Ctrl subtracts) */onBoxSelect?:(r:BoxResult)=>void;
}){
 // render-on-demand: any prop change (selection, highlight, board, pose) asks the loop for a fresh frame
 const demandRef=useRef({at:-1});useEffect(()=>{demandRef.current.at=-1;},[board,(highlight??[]).join(','),selected,selectedPort,cableColorMode,labels,exerciseFocus,ghostCable,xray,swapPose,heldCable]); /* QA39 A-10: only visual props mark the scene dirty (callbacks change identity every parent render) */
 const cable3d=useCable3dMode(); // v41: 3D cable display (Real / Slim / Ghost / Indicators)
 const hovCb=useRef(onPortHover);hovCb.current=onPortHover;const cableCb=useRef<CableCbs>({});cableCb.current={onCableHover,onCableClick};const cfxRef=useRef<CableFx|null>(null),selCableRef=useRef(selectedCable);selCableRef.current=selectedCable;const checkRef=useRef(checkPath);checkRef.current=checkPath; const swapRef=useRef(swapPose);swapRef.current=swapPose;const dragCb=useRef(onPartDrag);dragCb.current=onPartDrag;const appRef=useRef<Map<string,SceneAppliance>|null>(null);
 const ref=useRef<HTMLDivElement>(null),presetRef=useRef<(p:'iso'|'front'|'left'|'right'|'rear'|'focus')=>void>(()=>{});
 const guideRef=useRef<Guide|null>(null),gp=useRef({cableColorMode,labels,exerciseFocus,ghostCable,xray,onComponent});gp.current={cableColorMode,labels,exerciseFocus,ghostCable,xray,onComponent};const prevBoard=useRef<Board|undefined>(undefined);
 const [fallback,setFallback]=useState(false),[spin,setSpin]=useState(false),[panMode,setPanMode]=useState(false);
 const [rackHint,setRackHint]=useState('');const placeCb=useRef(onPlace);placeCb.current=onPlace;
 const [boxMode,setBoxMode]=useState(false),boxModeRef=useRef(false);boxModeRef.current=boxMode;const multiRef=useRef<string[]>(multiSelected);multiRef.current=multiSelected;const boxCb=useRef(onBoxSelect);boxCb.current=onBoxSelect;
 useEffect(()=>{for(const d of board.devices)if(d.site)siteOfRef.current.set(d.id,d.site);},[board.devices]); // v46 tour: focusBuilding in 3D
 const handWas=useRef(false);useEffect(()=>{if(handTool){handWas.current=true;setPanMode(true);}else if(handWas.current){handWas.current=false;setPanMode(false);}},[handTool]); // v42: the Hand tool pans in 3D (the scene's own Pan mode button is left alone otherwise)
 // Swap pose changes without rebuilding the scene: pose the part on the live appliance mesh.
 useEffect(()=>{const apps=appRef.current;if(!apps)return;for(const [id,a] of apps){if(swapPose&&swapPose.deviceId===id)applySwapPose(a.mesh,swapPose);else resetSwapPoses(a.mesh);}},[swapPose]);
 const selFxRef=useRef<((id?:string)=>void)|null>(null);
 const cbRef=useRef({onSelect,onHover,onDismissHover,onInspect360,onPort,selected,spin,panMode});
 cbRef.current={onSelect,onHover,onDismissHover,onInspect360,onPort,selected,spin,panMode};
 const selPortRef=useRef<PortRef|null>(selectedPort);selPortRef.current=selectedPort;
 const overlayRef=useRef<ReturnType<typeof portOverlay>|null>(null);
 const rackView=useRef<{pos:T.Vector3;target:T.Vector3}|null>(null);

 useEffect(()=>{
  const host=ref.current;if(!host)return;
  let renderer:T.WebGLRenderer;
  try{renderer=new T.WebGLRenderer({antialias:!softwareGL(),powerPreference:'high-performance'});}catch{setFallback(true);return;}
  quietShaders(renderer);
  const scene=new T.Scene();scene.matrixAutoUpdate=false; // the root never moves: no forced world-matrix cascade through every part each frame
  // the ISP / provider cloud is not hardware in the hall: it never stands on the staging bench (QA37 DC-4)
  const offRack=board.devices.filter(d=>!d.rack&&!(deviceRole(d)==='internet'&&d.modelKey!=='nokia-g-010g-p'));
  lightStage(scene,renderer,Math.max(6,(board.racks.length+(offRack.length?1:0))*.87+3));
  const cam=new T.PerspectiveCamera(42,1,.1,200),defaultTarget=new T.Vector3(0,1.25,0);
  const zDist=Math.max(5.8,(board.racks.length+(offRack.length?1.2:0))*1.48)+(new Set(board.racks.map(rackRow)).size-1)*1.6;
  cam.position.set(5.2,3.8,zDist);
  // Board edits rebuild this scene; keep the user's orbit instead of snapping back to the default view.
  const savedView=rackView.current;if(savedView)cam.position.copy(savedView.pos);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));
  renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.3;
  host.appendChild(renderer.domElement);
  renderer.domElement.setAttribute('aria-label','Orbitable rack preview');

  const cb3={current:()=>cbRef.current.selected};let pickBox=(_x:number,_y:number):T.Box3|undefined=>undefined;
  const controls:RigControls=new RigControls(cam,renderer.domElement,{surfaces:()=>scene,/* QA39: racks between camera and target pull the camera in (never the rack the target sits in) */colliders:():T.Object3D[]=>lodRacks.filter(g=>{const bb=(g.userData.bb as T.Box3|undefined)??(g.userData.bb=new T.Box3().setFromObject(g));return !bb.containsPoint(controls.target);}),front:new T.Vector3(0,0,1),content:()=>{const b=new T.Box3();for(const g of lodRacks)b.union((g.userData.bb as T.Box3|undefined)??(g.userData.bb=new T.Box3().setFromObject(g)));for(const a of appliances.values())b.union(new T.Box3().setFromObject(a.mesh));return b.isEmpty()?undefined:b;},selection:()=>{const id=cb3.current();const a=id?appliances.get(id):undefined;return a?new T.Box3().setFromObject(a.mesh):undefined;},pick:(x,y)=>pickBox(x,y)});
  const offDpr=adaptivePixelRatio(renderer,controls.rig,()=>{demandRef.current.at=-1;}); void offDpr; // v36 (UX): lower DPR while the camera moves
  controls.target.copy(savedView?.target??defaultTarget);
  controls.maxDistance=160;controls.minDistance=.75;
  controls.minPolarAngle=0;controls.maxPolarAngle=Math.PI;
  controls.enablePan=true;controls.screenSpacePanning=true;controls.panSpeed=1.25;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  controls.enableDamping=!reduced.matches;controls.dampingFactor=.085;
  const detachKeys=attachCameraPanKeys(cam,controls);

  const centers=new Map<string,{pos:T.Vector3;halfH:number}>();
  let move:{t0:number;from:T.Vector3;to:T.Vector3;tFrom:T.Vector3;tTo:T.Vector3}|null=null;
  controls.addEventListener('start',()=>{move=null;setSpin(false);});

  let fitBox:T.Box3|null=null;
  presetRef.current=p=>{
   let destPos=new T.Vector3(5.2,3.8,zDist),destTarget=defaultTarget.clone();
   const dirs:Record<string,T.Vector3>={iso:new T.Vector3(.55,.42,1),front:new T.Vector3(0,.12,1),left:new T.Vector3(-1,.16,0),right:new T.Vector3(1,.16,0),rear:new T.Vector3(0,.12,-1)};
   if(fitBox&&dirs[p]){
    // Fit racks + overhead tray with 10 % padding; nudge the content left of the right-side tools panel.
    const c=fitBox.getCenter(new T.Vector3()),r=fitBox.getSize(new T.Vector3()).length()/2*1.1,dir=dirs[p].clone().normalize(),dist=r/Math.sin(T.MathUtils.degToRad(cam.fov)/2)*1.02;
    const right=new T.Vector3().crossVectors(dir.clone().negate(),new T.Vector3(0,1,0)).normalize(),shift=dist*Math.tan(T.MathUtils.degToRad(cam.fov)/2)*cam.aspect*.15;
    destTarget=c.clone().addScaledVector(right,shift);destPos=destTarget.clone().addScaledVector(dir,dist);
   }
   else if(p==='focus'&&cbRef.current.selected&&centers.has(cbRef.current.selected)){
    destTarget=centers.get(cbRef.current.selected)!.pos.clone();
    destPos=destTarget.clone().add(new T.Vector3(1.2,.45,2.9));
   }
   if(reduced.matches){cam.position.copy(destPos);controls.target.copy(destTarget);controls.update();}
   else move={t0:performance.now(),from:cam.position.clone(),to:destPos,tFrom:controls.target.clone(),tTo:destTarget};
  };

  const resize=()=>{if(!host.clientWidth||!host.clientHeight)return;cam.aspect=host.clientWidth/host.clientHeight;cam.updateProjectionMatrix();renderer.setSize(host.clientWidth,host.clientHeight);};
  const ro=new ResizeObserver(resize);ro.observe(host);resize();

  const box=(w:number,h:number,d:number,x:number,y:number,z:number,color:number,metal=.3,rough=.55,name='')=>{
   const mesh=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshStandardMaterial({color,metalness:metal,roughness:rough}));
   mesh.position.set(x,y,z);mesh.name=name;mesh.castShadow=true;mesh.receiveShadow=true;scene.add(mesh);return mesh;
  };

  const rackTargets:{id:string;group:T.Group;x:number;half:number;hU:number}[]=[];const illustrativePower=new Map<string,T.LineSegments>();
  const rackSlots=new Map<string,RackSlot>(),rackManagers=new Map<string,CableManager[]>();let rackTop=0;
  // one link/port cache for the whole build (every port's LED asks for its link state)
  useBoardForRender(board);
  const appliances=new Map<string,SceneAppliance>(),rearCenters=new Map<string,T.Vector3>(),pickables:T.Object3D[]=[],lodRacks:T.Object3D[]=[],h=.09,base=.07;
  const holeGeo=new T.BoxGeometry(.012,.012,.004),holeMat=new T.MeshBasicMaterial({color:0xa9b2b8});
  // Floor plan: rows of racks; odd rows turn 180° so fronts share a cold aisle (perforated tiles) and backs share a hot aisle.
  const rows=floorRows(board),rowZ=new Map<string,number>();
  {let z=0;rows.forEach((rw,i)=>{if(i)z+=1.12+(i%2?1.2:1.0);rowZ.set(rw.row,z);});const mid=z/2;for(const [k,v] of rowZ)rowZ.set(k,v-mid);}
  const rowFlip=new Map(rows.map(rw=>[rw.row,rw.flipped]));
  // v37: every rack stands where the shared DC layout puts it (src/dc/placement.ts — the floor plan when the board has a DC site,
  // else the same hot/cold-aisle pairing the floor plan builds), so the 3D racks, floor plan and elevation agree and never overlap.
  const LAY=rackLayout(board),S3=2.45; /* scene units per metre: a 600 mm bay = 1.47 units, room for the 1.25-unit EIA and 1.39-unit ORv3 cabinet models side by side */
  const placeOf=(id:string)=>{const p=LAY.racks.get(id);return p?{x:p.x*S3,z:p.z*S3,flip:p.yaw!==0,label:p.label,row:p.row}:{x:0,z:0,flip:false,label:'',row:''};};
  {// cold aisle in front of every rack (front = +z unless the row faces north): blue-tinted perforated tiles, two deep
   const tileGeo=new T.BoxGeometry(.58,.006,.58),tileMat=new T.MeshStandardMaterial({color:0x9cc9ee,roughness:.8,metalness:.1}),spots=new Map<string,[number,number]>();
   for(const r of board.racks){const P=placeOf(r.id),sg=P.flip?-1:1;for(const dz of [.89,1.49])for(const dx of [-.3,.3]){const x=P.x+dx,z=P.z+sg*dz;spots.set(`${Math.round(x*10)}|${Math.round(z*10)}`,[x,z]);}}
   if(spots.size){const im=new T.InstancedMesh(tileGeo,tileMat,spots.size),mm=new T.Matrix4();[...spots.values()].forEach(([x,z],k)=>im.setMatrixAt(k,mm.makeTranslation(x,.0065,z)));im.name='cold aisle perforated tiles';im.raycast=()=>{};scene.add(im);}}
  const rowIndex=new Map<string,number>();
  for(const r of board.racks){
   const row=rackRow(r),ri=rowIndex.get(row)??0;rowIndex.set(row,ri+1);
   const startIdx=scene.children.length;void ri;
   // ORv3: 21-inch bay (×537/450 wider rails) and 48 mm OpenU pitch; EIA racks keep the 19-inch/44.45 mm grid.
   const orv3=rackStandard(r)==='orv3',hU=orv3?ORV3_UNIT_3D:h,wS=orv3?1.11:1;
   const PL=placeOf(r.id),x=PL.x,top=base+r.units*hU,frame=orv3?0x1f2a33:0x15181b,rz=PL.z,flip=PL.flip;
   // Black 4-post cabinet: corner posts, top/bottom frames, plinth, roof, and front/rear U rails.
   for(const dx of [-.6*wS,.6*wS])for(const z of [-.64,.64])box(.05,top+.03,.05,x+dx,(top+.03)/2,z,frame,.35,.5,'cabinet post');
   box(1.25*wS,base-.01,1.33,x,(base-.01)/2,0,0x1b1e21,.25,.65,'cabinet plinth');scene.add(blobShadow(1.9*wS,1.8,x,0));
   box(1.25*wS,.02,1.33,x,top+.04,0,0x1b1e21,.25,.6,'cabinet roof');
   for(const z of [-.64,.64])box(1.2*wS,.04,.04,x,top+.01,z,frame,.35,.5,'cabinet top rail');
   for(const dx of [-.6*wS,.6*wS])box(.04,.04,1.28,x+dx,top+.01,0,frame,.35,.5,'cabinet side rail');
   for(const z of [.47,-.47])for(const dx of [-.565*wS,.565*wS])box(.03,r.units*hU,.02,x+dx,base+r.units*hU/2,z,orv3?0x3a4a55:0x202428,.35,.5,orv3?'ORv3 OpenU rail':'U rail');
   if(orv3){
    // Rear 48 V DC busbar (centre, behind the sleds) that power shelves feed and every sled blind-mates to.
    box(.08,r.units*hU,.025,x,base+r.units*hU/2,-.5,0xb87333,.85,.3,'ORv3 48 V busbar');
    for(const dx of [-.025,.025])box(.012,r.units*hU,.03,x+dx,base+r.units*hU/2,-.512,0x1d2226,.2,.6,'busbar insulator');
   }
   const holes=new T.InstancedMesh(holeGeo,holeMat,r.units*2),m=new T.Matrix4();
   for(let uIdx=0;uIdx<r.units;uIdx++)for(const [k,dx] of [-.565*wS,.565*wS].entries())holes.setMatrixAt(uIdx*2+k,m.makeTranslation(x+dx,base+(uIdx+.5)*hU,.481));
   holes.raycast=()=>{};scene.add(holes);
   // v45 rack detail: printed U numbers on the front-left rail, stainless cage nuts top/bottom of every U on both front rails,
   // and perforated (63 % open) steel side panels — alpha-tested, so the gear and cable managers stay visible through them
   {const tex=uRailTexture(r.units);if(tex){const pl=new T.Mesh(new T.PlaneGeometry(.026,r.units*hU),new T.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false,toneMapped:false}));pl.position.set(x-.565*wS-.022,base+r.units*hU/2,.4815);pl.name='U numbers';pl.raycast=()=>{};pl.renderOrder=2;scene.add(pl);}
    const nuts=new T.InstancedMesh(NUT_GEO,NUT_MAT,r.units*4),mn=new T.Matrix4();let k=0;
    for(let uIdx=0;uIdx<r.units;uIdx++)for(const dx of [-.565*wS,.565*wS])for(const f of [.17,.83])nuts.setMatrixAt(k++,mn.makeTranslation(x+dx,base+(uIdx+f)*hU,.482));
    nuts.name='cage nuts';nuts.raycast=()=>{};scene.add(nuts);
    const perf=perforationMap(),rowXs=board.racks.filter(o2=>rackRow(o2)===row).map(o2=>placeOf(o2.id).x);if(perf){const ht=top-base;for(const sd of [-1,1]){if(sd<0?x>Math.min(...rowXs)+.01:x<Math.max(...rowXs)-.01)continue; /* end-of-row side panels only (racks in a row bolt together) */const sp=new T.Mesh(new T.PlaneGeometry(1.24,ht),sidePanelMat(perf,ht));sp.rotation.y=Math.PI/2;sp.position.set(x+sd*(.6*wS+.082),base+ht/2,0);sp.name='rack side panel';sp.raycast=()=>{};sp.userData.noBatch=true;scene.add(sp);}}}
   // Vertical cable managers on both sides of the rack (the cable path runs just inside these channels).
   for(const sd of [-1,1]){box(.05,r.units*hU,.02,x+sd*(.6*wS+.05),base+r.units*hU/2,.47,0x23292e,.2,.7,'vertical cable manager');box(.05,r.units*hU,.02,x+sd*(.6*wS+.05),base+r.units*hU/2,-.47,0x23292e,.2,.7,'vertical cable manager');}
   rackTop=Math.max(rackTop,top);
   // Blanking panels in every empty U (front), unless the rack turns them off.
   if(r.blanking!==false){
    const used=new Set<number>();for(const d of board.devices)if(d.rack===r.id)for(let k=0;k<deviceUnits(d);k++)used.add(d.unit+k);
    const empty=Array.from({length:r.units},(_,k)=>k+1).filter(u=>!used.has(u));
    if(empty.length){const bl=new T.InstancedMesh(BLANK_GEO,BLANK_MAT,empty.length),mm=new T.Matrix4();empty.forEach((u,k)=>bl.setMatrixAt(k,mm.makeScale(wS,hU/.09,1).setPosition(x,base+(u-.5)*hU,.49)));bl.name='blanking panels';bl.raycast=()=>{};scene.add(bl);}
   }
   // 0U PDU strips (A left, B right) at the rear; ORv3 racks only carry them for 19-inch adapter gear.
   const acGear=board.devices.filter(d=>d.rack===r.id&&powerProfile(d).feed==='ac');
   if(!orv3||acGear.length){
    for(const [k,sd] of [-1,1].entries()){
     box(.045,r.units*hU*.92,.03,x+sd*(.6*wS-.09),base+r.units*hU/2,-.6,0x1d2023,.3,.6,k?'PDU B (0U)':'PDU A (0U)');
     box(.008,r.units*hU*.92,.032,x+sd*(.6*wS-.09)+sd*.024,base+r.units*hU/2,-.6,k?0x2f6fd6:0xd23b3b,.2,.5,k?'PDU B stripe':'PDU A stripe');
     const n=Math.max(4,Math.floor(r.units*hU/.06)),outlets=new T.InstancedMesh(OUTLET_GEO,OUTLET_MAT,n),mm=new T.Matrix4();
     for(let q=0;q<n;q++)outlets.setMatrixAt(q,mm.makeTranslation(x+sd*(.6*wS-.09),base+(q+.5)*(r.units*hU*.92/n)+r.units*hU*.04,-.618));
     outlets.name=k?'PDU B outlets':'PDU A outlets';outlets.raycast=()=>{};scene.add(outlets);
    }
    // Power cords: each AC PSU to its PDU (PSU 1 → A, PSU 2 → B; single-PSU gear → A only).
    for(const d of acGear){const pts:number[]=[],u=deviceUnits(d),y=base+(d.unit-1+u/2)*hU,n=Math.min(2,powerProfile(d).psuCount);for(let p=0;p<n;p++){const sd=p?1:-1;pts.push(x+sd*.38,y,-.52,x+sd*(.6*wS-.09),y+.02,-.6);}
     if(pts.length){const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pts,3));const cords=new T.LineSegments(g,CORD_MAT);cords.name='power cords';cords.raycast=()=>{};scene.add(cords);illustrativePower.set(d.id,cords);}}
   }
   // Row/rack label above the cabinet front.
   const lbl=labelSprite(String(PL.label||rackLabel(board,r.id)).replace(/\s*·\s*$/,'')); /* QA39 A-18: no stray trailing " ·" */if(lbl){lbl.position.set(x,top+.12,.5);lbl.userData.rackHeader=true;scene.add(lbl);}

   const localMgrs:{m:CableManager;dev?:string}[]=[-1,1].map(sd=>({m:{kind:'vertical' as const,rack:r.id,x:x+sd*(.6*wS+.05),y:base+r.units*hU/2,w:.05,h:r.units*hU,id:`${r.id}-v${sd}`}}));
   for(const d of board.devices.filter(v=>v.rack===r.id)){
    const u=deviceUnits(d),y=base+(d.unit-1+u/2)*hU;
    if(!u){
     // 0U gear: vertical cable managers stand in the side channel (front + rear fingers); 0U PDUs hang at the rear.
     const sd=d.zeroU?.side==='right'?1:-1,vcm=d.modelKey?.startsWith('vcm-');if(!vcm&&!d.zeroU)continue;
     const appliance=sceneAppliance(d,board),{mesh}=appliance;mesh.updateMatrixWorld(true);const bb=new T.Box3().setFromObject(mesh),sz=bb.getSize(new T.Vector3());
     const wMm=d.modelKey==='vcm-10in'?254:d.modelKey==='vcm-6in'?152:56,mm=hU/44.45,H=r.units*hU*(vcm?1:.92);
     mesh.scale.set(sz.x?wMm*mm/sz.x:1,sz.y?H/sz.y:1,vcm?(sz.z?1.0/sz.z:1):1);
     const vx=x+sd*(.6*wS+(vcm?wMm*mm/2+.01:-.09));mesh.position.set(vx,base+r.units*hU/2,vcm?0:-.6);if(!vcm)mesh.rotation.y=Math.PI;
     mesh.userData.deviceId=d.id;castShadows(mesh);scene.add(mesh);pickables.push(mesh);appliances.set(d.id,appliance);centers.set(d.id,{pos:new T.Vector3(vx,base+r.units*hU/2,0),halfH:H/2});
     if(vcm){const lm=localMgrs[sd>0?1:0];lm.m={...lm.m,x:vx,w:wMm*mm};lm.dev=d.id;}
     continue;
    }
    if(d.modelKey?.startsWith('hcm-'))localMgrs.push({m:{kind:'horizontal',rack:r.id,x,y,w:1.2*wS,h:u*hU,id:d.id},dev:d.id});
    if(usesOrv3Adapter(d,r))for(const sd of [-1,1])box(.07,u*hU-.006,.02,x+sd*.57,y,.49,0x59636b,.6,.35,'ORv3 19-inch adapter bracket');
    const appliance=sceneAppliance(d,board),{mesh}=appliance;
    if(d.reference)mesh.scale.set(.108,.082*u,.084);
    // Racked equipment is fixed to the cold aisle; board yaw is a bench-layout rotation.
    mesh.position.set(x,y,0);
    // Desktop unit on a cantilever shelf: it stands on the shelf tray (bottom of the shelf's U), towards the front.
    if(d.shelfU){const sh=board.devices.find(s0=>s0.rack===r.id&&/^shelf-/.test(s0.modelKey??'')&&s0.unit+deviceUnits(s0)===d.unit);if(sh){mesh.updateMatrixWorld(true);const bb=new T.Box3().setFromObject(mesh);const trayY=base+(sh.unit-1)*hU+hU*.07;mesh.position.y=trayY-(bb.min.y-mesh.position.y)+.001;mesh.position.z=.48-(bb.max.z-mesh.position.z);}}
    mesh.userData.deviceId=d.id;castShadows(mesh);addPortHitTargets(appliance,d.id);
    // Keep the physical U position fixed: a settling animation separates seated cable ends from their sockets.
    scene.add(mesh);pickables.push(mesh);appliances.set(d.id,appliance);
    centers.set(d.id,{pos:new T.Vector3(x,y,0),halfH:(u*hU)/2+.06});
    rackSlots.set(d.id,{rack:r.id,x,half:.6*wS,z:rz});
    rearCenters.set(d.id,new T.Vector3(x,y,-.52));
   }
   // Move this rack into its row: translate to the row line and turn odd rows to face the shared cold aisle.
   const grp=new T.Group();grp.name=`rack ${r.name}`;grp.position.set(0,0,rz);if(flip)grp.rotation.y=Math.PI;
   for(const o of scene.children.slice(startIdx))grp.add(o);
   scene.add(grp);grp.updateMatrixWorld(true);rackTargets.push({id:r.id,group:grp,x,half:.6*wS,hU});mergeStatic(grp);rebatchRack(grp);lodRacks.push(grp);
   // static rack: freeze local matrices so the per-frame matrix walk does no work over its thousands of parts
   // (swap poses recompute their device explicitly in chassis.ts)
   grp.traverse(o=>{o.updateMatrix();o.matrixAutoUpdate=false;});
   rackManagers.set(r.id,localMgrs.map(({m})=>{const p=new T.Vector3(m.x,m.y,0).applyMatrix4(grp.matrixWorld);return {...m,x:p.x,y:p.y};}));
   for(const d of board.devices.filter(v=>v.rack===r.id)){
    const c=centers.get(d.id);if(c)c.pos.applyMatrix4(grp.matrixWorld);
    rearCenters.get(d.id)?.applyMatrix4(grp.matrixWorld);
    const s=rackSlots.get(d.id);if(s)s.x=new T.Vector3(s.x,0,0).applyMatrix4(grp.matrixWorld).x;
   }
  }

  const offRoots=offRack.filter(d=>!d.stackOn||at(board,d.stackOn)?.rack);
  if(offRoots.length){
   const bx=(board.racks.length?Math.min(...board.racks.map(r=>placeOf(r.id).x)):0)-1.6;
   const spanZ=Math.max(1.5,offRoots.length*1.25);
   box(1.38,.04,spanZ,bx,.68,0,0xcfd5d9,.05,.8,'staging bench top');
   for(const dz of [-spanZ/2+.12,spanZ/2-.12])for(const dx of [-.58,.58])box(.05,.68,.05,bx+dx,.34,dz,0x3a4045,.4,.45,'staging bench leg');
   offRoots.forEach((root,rIdx)=>{
    const zPos=(rIdx-(offRoots.length-1)/2)*1.2;
    const fullChain=stackChain(board,root.id);
    const chain=fullChain.slice(fullChain.findIndex(d=>d.id===root.id));
    let yCursor=.705;
    for(const d of chain){
     if(d.rack)break;
     const th=benchHeight3D(d);
     const appliance=sceneAppliance(d,board),{mesh}=appliance;
     if(d.reference)mesh.scale.set(.105,.082,.082);
     const centerY=d.kind==='workstation'?yCursor:yCursor+th/2;
     mesh.position.set(bx,centerY,zPos);
     const yaw=T.MathUtils.degToRad(d.yaw??root.yaw??0);mesh.rotation.y=yaw;
     mesh.userData.deviceId=d.id;castShadows(mesh);addPortHitTargets(appliance,d.id);
     scene.add(mesh);pickables.push(mesh);appliances.set(d.id,appliance);
     centers.set(d.id,{pos:new T.Vector3(bx,centerY,zPos),halfH:th/2+.06});
     rearCenters.set(d.id,new T.Vector3(bx-Math.sin(yaw)*.46,centerY,zPos-Math.cos(yaw)*.46));
     yCursor+=th+.006;
    }
   });
  }

  const curves:CableCurves=new Map();
  // Stack backplanes are virtual links, separate from the board's physically plugged cables.
  for(const d of board.devices){
   if(!d.stackOn||!d.stackBackplane||d.kind!=='switch')continue;
   const a=rearCenters.get(d.stackOn),b=rearCenters.get(d.id);
   if(!a||!b)continue;
   const sid=`stack:${[d.id,d.stackOn].sort().join(':')}`;
   const isVer=highlight.includes(sid);
   const curve=new T.CatmullRomCurve3([a,new T.Vector3(a.x-.22,(a.y+b.y)/2,Math.min(a.z,b.z)-.18),b]);
   curves.set(sid,curve);
   const stack=new T.Mesh(new T.TubeGeometry(curve,16,isVer?.018:.013,6,false),new T.MeshStandardMaterial({color:isVer?CABLE_COLORS.verified:STACK_CABLE,roughness:.45,emissive:isVer?CABLE_COLORS.verified:0,emissiveIntensity:isVer?.32:0}));
   stack.castShadow=true;stack.raycast=()=>{};scene.add(stack);
  }

  // Overhead ladder tray spanning the row, above the cabinet roofs.
  const trayY=rackTop+.22;
  if(board.racks.length){
   const rungGeo=new T.BoxGeometry(.02,.012,.4),rungMat=new T.MeshStandardMaterial({color:0x8c969c,metalness:.6,roughness:.35});
   const tray=(len:number,cx:number,cz:number,alongZ:boolean,name:string)=>{
    for(const o of [-.2,.2])box(alongZ?.02:len,.03,alongZ?len:.02,cx+(alongZ?o:0),trayY-.02,cz+(alongZ?0:o),0x8c969c,.6,.35,`${name} rail`);
    const rungs=Math.max(2,Math.round(len/.18)),ladder=new T.InstancedMesh(rungGeo,rungMat,rungs),mm=new T.Matrix4();
    for(let k=0;k<rungs;k++){const t=-len/2+(k+.5)*len/rungs;mm.makeRotationY(alongZ?Math.PI/2:0).setPosition(alongZ?cx:cx+t,trayY-.035,alongZ?cz+t:cz);ladder.setMatrixAt(k,mm);}
    ladder.name=`${name} rungs`;ladder.raycast=()=>{};scene.add(ladder);
   };
   // one ladder tray per row over its racks (as placed), a spine tray across the rows at x≈0 (where inter-row cables cross)
   const byRow=new Map<string,{x0:number;x1:number;z:number}>();for(const r of board.racks){const P=placeOf(r.id),k=`${P.row}|${P.z.toFixed(2)}`,o=byRow.get(k);byRow.set(k,o?{x0:Math.min(o.x0,P.x),x1:Math.max(o.x1,P.x),z:P.z}:{x0:P.x,x1:P.x,z:P.z});}
   for(const [k,o] of byRow){const x0=Math.min(o.x0,0),x1=Math.max(o.x1,0);tray(x1-x0+1.6,(x0+x1)/2,o.z,false,`overhead ladder tray · row ${k.split('|')[0]}`);}
   const zs=[...byRow.values()].map(o=>o.z);if(zs.length>1)tray(Math.max(...zs)-Math.min(...zs)+.4,0,(Math.max(...zs)+Math.min(...zs))/2,true,'overhead spine tray');
   for(const r of board.racks){const P=placeOf(r.id);for(const z of [-.2,.2])box(.015,trayY-rackTop-.05,.015,P.x,rackTop+(trayY-rackTop)/2,P.z+z,0x6d777d,.5,.4,'tray hanger');}
  }
  const guide=createGuide({scene,cam,controls,appliances,centers,selected:()=>cbRef.current.selected||undefined,hovered:()=>hovId,reduced:()=>reduced.matches,racked:id=>rackSlots.has(id),viewportH:()=>renderer.domElement.clientHeight||host.clientHeight,viewportW:()=>renderer.domElement.clientWidth||host.clientWidth});guideRef.current=guide;
  {const bb=new T.Box3();for(const m of pickables)bb.expandByObject(m);if(!bb.isEmpty())controls.setBounds(bb.expandByScalar(1));}
  const cableLayer=new T.Group();cableLayer.name='rack cables';scene.add(cableLayer);
  const routing:Routing={racks:rackSlots,trayY,managers:rackManagers,overhead:(ra,rb,ln)=>{const r=overheadRoute(board,ra,rb,ln);return r?.points.map(([x,,z])=>new T.Vector3(x*S3,trayY,z*S3));}};
  addPhysicalCables(cableLayer,board,appliances,highlight,curves,.011,routing,{mode:gp.current.cableColorMode,onDown:m=>guide.registerPulse(m),display:{mode:cable3dMode(),unitsPerM:S3}});
  guide.refresh(board);guide.setLabels(gp.current.labels!==false);guide.setXray(Boolean(gp.current.xray));guide.setGhost(gp.current.ghostCable??null);guide.setFocus(gp.current.exerciseFocus??null);
  {const fresh=newCableIds(prevBoard.current,board);guide.animateNew(scene,fresh);batchStaticCables(cableLayer,new Set(fresh));}prevBoard.current=board;
  // v40: cable hover / click / keyboard + selected-cable glow, end markers and trace pulse
  const cfx=cableFx(scene,{reduced:()=>reduced.matches,mode:cable3dMode,ghostOpacity:GHOST_OPACITY,ends:id=>{const c=board.cables.find(x=>x.id===id);return c?[c.a.device,c.b.device]:undefined;},up:id=>{const c=board.cables.find(x=>x.id===id);return c?linkDetail(board,c).up:false;}});scene.add(cfx.obj);cfxRef.current=cfx;cfx.select(selCableRef.current||undefined);cfx.checkPath(checkRef.current??null);
  const cw=wireCableFx(cfx,renderer.domElement,cam,()=>cableCb.current,()=>{demandRef.current.at=-1;});
  // Fit everything on first open (racks, bench, tray); later rebuilds keep the user's camera.
  pbrFinish(scene); // v45: brushed / powder-coat / stainless finishes on rack steel and every chassis built above
  {const box=new T.Box3();scene.updateMatrixWorld(true);scene.traverse(o=>{if(o.name==='cabinet post'||o.name==='staging bench top'||/overhead (ladder|spine) tray.*rail/.test(o.name))box.expandByObject(o);});for(const a of appliances.values())box.expandByObject(a.mesh);fitBox=box.clone();
   if(!box.isEmpty()){const c=box.getCenter(new T.Vector3()),r=Math.max(1.2,box.getSize(new T.Vector3()).length()/2),dist=r/Math.sin(T.MathUtils.degToRad(cam.fov)/2)*.92;
    cam.near=Math.max(.03,dist/400);cam.far=Math.max(60,dist*8);cam.updateProjectionMatrix();controls.maxDistance=Math.max(40,dist*3);controls.minDistance=.3;
    if(!rackView.current){const dir=new T.Vector3(.55,.42,1).normalize(),right=new T.Vector3().crossVectors(dir.clone().negate(),new T.Vector3(0,1,0)).normalize(),tc=c.clone().addScaledVector(right,dist*Math.tan(T.MathUtils.degToRad(cam.fov)/2)*cam.aspect*.22);cam.position.copy(tc).addScaledVector(dir,dist*1.1);controls.target.copy(tc);controls.update();}}}
  const focusProbe=()=>guide.probe();(window as unknown as {__atlas3dFocus?:()=>unknown}).__atlas3dFocus=focusProbe;
  const blinkers:T.Object3D[]=[];scene.traverse(o=>{if(o.userData?.blinkLed||o.userData?.portLed)blinkers.push(o);});
  const ordered=verifiedCurves(highlight,curves);
  const pulse=tracePulse(.038,PULSE); // v45: comet pulse (core + halo + fading tail)
  pulse.visible=ordered.length>0&&!reduced.matches;
  scene.add(pulse);

  const overlay=portOverlay(appliances,reduced.matches);overlayRef.current=overlay;
  overlay.select(selPortRef.current);
  const unprobe=registerPortProbe('rack',appliances,cam,renderer.domElement,()=>pickables);

  appRef.current=appliances;{const sp=swapRef.current;const m=sp?appliances.get(sp.deviceId)?.mesh:undefined;if(sp&&m)applySwapPose(m,sp);}
  // shader warm-up: compile every program the scene needs now (parallel where the driver supports it), so the first
  // frame and the first orbit do not stall on compiles
  warmUp(renderer,scene,cam);
  const ray=new T.Raycaster();let down:[number,number]|null=null,portDown:PortRef|null=null;
  let drag:{device:string;part:SwapPart;slot:string;x:number;y:number;sx:number;sy:number;pxPerM:number}|null=null;
  let pend:({device:string;part:SwapPart;slot:string;x:number;y:number;sx:number;sy:number;pxPerM:number}&{t0:number;open:boolean})|null=null;
  const toPx=(v:T.Vector3)=>{const p=v.clone().project(cam),r=renderer.domElement.getBoundingClientRect();return new T.Vector2((p.x+1)/2*r.width,(1-p.y)/2*r.height);};
  const partUnderRay=()=>{const hits=pickIndexed(ray,pickables),near=hits[0]?.distance;return hits.find(h=>h.distance<=near+.012&&swapPartAt(h.object));};
  const startDrag=(e:PointerEvent):boolean=>{
   if(!dragCb.current||e.button!==0)return false;const rect=renderer.domElement.getBoundingClientRect();ray.setFromCamera(new T.Vector2(((e.clientX-rect.left)/rect.width)*2-1,1-((e.clientY-rect.top)/rect.height)*2),cam);
   for(const h of [partUnderRay()].filter((h):h is T.Intersection=>Boolean(h))){const sp=swapPartAt(h.object);if(!sp)continue;let dev='';for(let c:T.Object3D|null=h.object;c;c=c.parent)if(c.userData?.deviceId){dev=String(c.userData.deviceId);break;}
    const root=appliances.get(dev)?.mesh;if(!root)continue;const {axis}=swapTargets(root,sp.part,sp.slot),k=worldPerMetre(root),a=toPx(h.point),b=toPx(h.point.clone().addScaledVector(axis,k*.1)),d=b.clone().sub(a),len=d.length();if(len<1)return false;
    const sp0=swapRef.current,open=Boolean(sp0&&sp0.deviceId===dev&&sp0.part===sp.part&&String(sp0.slot)===String(sp.slot));
    pend={device:dev,...sp,x:e.clientX,y:e.clientY,sx:d.x/len,sy:d.y/len,pxPerM:len/.1,t0:performance.now(),open};
    if(open){drag=pend;pend=null;controls.enabled=false;return true;}return false;}
   return false;};
  const pick=(e:MouseEvent|PointerEvent):{device:string;port:PortRef|null;component?:string}=>{
   const rect=renderer.domElement.getBoundingClientRect();
   ray.setFromCamera(new T.Vector2(((e.clientX-rect.left)/rect.width)*2-1,1-((e.clientY-rect.top)/rect.height)*2),cam);
   const hits=pickIndexed(ray,pickables);
   const port=cbRef.current.onPort?portFromHits(hits):null,component=gp.current.onComponent?hits.find(h=>h.object.userData?.component)?.object.userData.component as string|undefined:undefined;
   markLed(renderer.domElement,hits,e);
   for(const hit of hits){
    let cur:T.Object3D|null=hit.object;
    while(cur){if(cur.userData?.deviceId)return {device:String(cur.userData.deviceId),port,component};cur=cur.parent;}
   }
   return {device:'',port,component};
  };
  pickBox=(x,y)=>{const r=pick({clientX:x,clientY:y} as MouseEvent);if(r.port){const sk=appliances.get(r.port.device)?.sockets.get(r.port.port);if(sk)return new T.Box3().setFromObject(sk.mesh).expandByScalar(.02);}const a=r.device?appliances.get(r.device):undefined;return a?new T.Box3().setFromObject(a.mesh):undefined;};
  const hitDevice=(e:MouseEvent|PointerEvent)=>pick(e).device;
  let lastHov='';const emitHover=(p:PortRef|null)=>{const k=p?`${p.device}|${p.port}`:'';if(k===lastHov)return;const prev=lastHov;lastHov=k;if(p)hovCb.current?.(p.device,p.port,portRect(p));else if(prev)hovCb.current?.(prev.split('|')[0],null);};
  /* v40: the hovered socket's projected rect (viewport px), so the port card is placed beside it, never over it */
  const portRect=(p:PortRef)=>{const sk=appliances.get(p.device)?.sockets.get(p.port);if(!sk)return undefined;const bx=new T.Box3().setFromObject(sk.mesh),cr=renderer.domElement.getBoundingClientRect();let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
   for(const cx of [bx.min.x,bx.max.x])for(const cy of [bx.min.y,bx.max.y])for(const cz of [bx.min.z,bx.max.z]){const q=toPx(new T.Vector3(cx,cy,cz));x0=Math.min(x0,q.x);y0=Math.min(y0,q.y);x1=Math.max(x1,q.x);y1=Math.max(y1,q.y);}
   if(!Number.isFinite(x0))return undefined;const pad=4;return {x:cr.left+x0-pad,y:cr.top+y0-pad,w:Math.max(8,x1-x0)+pad*2,h:Math.max(8,y1-y0)+pad*2};};
  type RackGrab={id:string;pid:number;x:number;y:number;mesh:T.Group;origin:T.Vector3;rotation:T.Quaternion;plane:T.Plane;offset:T.Vector3;active:boolean;drop:RackDrop|null;issue:string;hidden:{o:T.Object3D;visible:boolean}[];slot?:RackSlot};
  let grab:RackGrab|null=null,previewRaf=0;const preview=new T.Group();preview.name='moving device cables';scene.add(preview);
  const targetGlow=new T.Box3Helper(new T.Box3(),0x0e8f6a);targetGlow.visible=false;targetGlow.raycast=()=>{};scene.add(targetGlow);
  const clearPreview=()=>{for(const o of preview.children.slice()){o.removeFromParent();o.traverse(x=>{if(x instanceof T.Mesh&&x.geometry instanceof T.TubeGeometry){x.geometry.dispose();if(!Array.isArray(x.material))x.material.dispose();}else if(x instanceof T.Mesh&&(x.geometry instanceof T.TorusGeometry||x.userData.breakoutBoot))x.geometry.dispose();});}};
  const drawPreview=()=>{previewRaf=0;clearPreview();const g=grab;if(!g?.active)return;
   const connected=(c:Cable)=>c.a.device===g.id||c.b.device===g.id;
   addPhysicalCables(preview,{...board,cables:board.cables.filter(connected),serviceCables:serviceCables(board).filter(connected)},appliances,highlight,new Map(),.011,routing,{mode:gp.current.cableColorMode,display:{mode:cable3dMode(),unitsPerM:S3}});cfx.invalidate();demandRef.current.at=-1;};
  const finishGrab=(cancel:boolean)=>{const g=grab;if(!g)return;grab=null;const power=illustrativePower.get(g.id);if(power)power.visible=true;cancelAnimationFrame(previewRaf);previewRaf=0;clearPreview();targetGlow.visible=false;setRackHint(cancel?'':g.issue);
   g.mesh.position.copy(g.origin);g.mesh.quaternion.copy(g.rotation);g.mesh.updateMatrix();g.mesh.updateMatrixWorld(true);
   if(g.slot)rackSlots.set(g.id,g.slot);else rackSlots.delete(g.id);
   for(const h of g.hidden){cableLayer.add(h.o);h.o.visible=h.visible;}
   if(g.mesh.userData.batchRoot)rebatchRack(g.mesh.userData.batchRoot);batchStaticCables(cableLayer);cfx.invalidate();
   controls.enabled=true;down=null;portDown=null;renderer.domElement.style.cursor='grab';
   if(renderer.domElement.hasPointerCapture(g.pid))renderer.domElement.releasePointerCapture(g.pid);
   demandRef.current.at=-1;if(g.active&&!cancel&&!g.issue&&g.drop)placeCb.current?.(g.id,g.drop);};
  const moveGrab=(e:PointerEvent)=>{const g=grab;if(!g||g.pid!==e.pointerId)return false;
   if(!g.active&&Math.hypot(e.clientX-g.x,e.clientY-g.y)<6)return true;
   if(!g.active){g.active=true;const power=illustrativePower.get(g.id);if(power)power.visible=false;pend=null;cbRef.current.onDismissHover?.();overlay.hover(null);emitHover(null);cw.clear();
    if(g.mesh.userData.batchRoot)unbatchRack(g.mesh.userData.batchRoot);
    const ids=new Set([...board.cables,...serviceCables(board)].filter(c=>c.a.device===g.id||c.b.device===g.id).map(c=>c.id));
    // Release only batches containing a moving cable; all other jackets keep their draw-call savings.
    for(const o of cableLayer.children.slice())if(o.name==='cable batch'&&(o.userData.sources as T.Mesh[]).some(x=>ids.has(x.userData.ownerCable??x.userData.cableId))){for(const x of o.userData.sources as T.Mesh[]){x.visible=true;delete x.userData.cableBatched;}o.removeFromParent();(o as T.Mesh).geometry.dispose();}
    for(const o of cableLayer.children.slice())if(ids.has(o.userData.ownerCable)){g.hidden.push({o,visible:o.visible});o.removeFromParent();}
   }
   const cr=renderer.domElement.getBoundingClientRect();ray.setFromCamera(new T.Vector2((e.clientX-cr.left)/cr.width*2-1,1-(e.clientY-cr.top)/cr.height*2),cam);
   const dv=at(board,g.id)!;let chosen:{drop:RackDrop;issue:string;p:T.Vector3;rotation:T.Quaternion;distance:number;target:typeof rackTargets[number]}|null=null;
   for(const t of rackTargets){const inv=t.group.matrixWorld.clone().invert(),lr=ray.ray.clone().applyMatrix4(inv),local=new T.Vector3();const side=lr.origin.z>=0?1:-1;
    if(!lr.intersectPlane(new T.Plane(new T.Vector3(0,0,side),-.51),local))continue;
    const hit=rackDropAt(board,dv,{rack:t.id,x:local.x,y:local.y},{centerX:t.x,halfWidth:t.half,base,unitHeight:t.hU});if(!hit)continue;
    const p=new T.Vector3(t.x,base+(hit.unit-1+deviceUnits(dv)/2)*t.hU,0).applyMatrix4(t.group.matrixWorld),distance=local.clone().applyMatrix4(t.group.matrixWorld).distanceTo(ray.ray.origin);
    if(!chosen||distance<chosen.distance)chosen={drop:{rack:hit.rack,unit:hit.unit},issue:hit.issue,p,rotation:t.group.getWorldQuaternion(new T.Quaternion()),distance,target:t};
   }
   let p:T.Vector3;
   if(chosen){g.drop=chosen.drop;g.issue=chosen.issue;p=chosen.p;g.mesh.quaternion.copy(g.mesh.parent!.getWorldQuaternion(new T.Quaternion()).invert().multiply(chosen.rotation));
    rackSlots.set(g.id,{rack:chosen.drop.rack,x:p.x,half:chosen.target.half,z:p.z});
   }else{p=ray.ray.intersectPlane(g.plane,new T.Vector3())?.add(g.offset)??g.mesh.getWorldPosition(new T.Vector3());g.drop={rack:'',unit:1};g.issue='';rackSlots.delete(g.id);g.mesh.quaternion.copy(g.rotation);}
   g.mesh.position.copy(g.mesh.parent!.worldToLocal(p.clone()));g.mesh.updateMatrix();g.mesh.updateMatrixWorld(true);
   targetGlow.box.copy(bodyBox(g.mesh));(targetGlow.material as T.LineBasicMaterial).color.set(g.issue?0xef4444:0x0e8f6a);targetGlow.visible=true;
   setRackHint(g.issue|| (g.drop.rack?`Release to rack at U${g.drop.unit}`:'Release to move off-rack'));renderer.domElement.style.cursor=g.issue?'not-allowed':'grabbing';
   if(!previewRaf)previewRaf=requestAnimationFrame(drawPreview);demandRef.current.at=-1;return true;};
  const pDown=(e:PointerEvent)=>{if(grab||drag){e.stopImmediatePropagation();return;}down=null;portDown=null;if(e.button!==0||cbRef.current.panMode||boxModeRef.current||e.shiftKey||e.altKey||e.ctrlKey||e.metaKey)return;
   down=[e.clientX,e.clientY];const hit=pick(e);portDown=hit.port;if(hit.port)return;
   if(startDrag(e)){portDown=null;return;}
   if(placeCb.current&&hit.device&&deviceUnits(at(board,hit.device)!)>0&&!hit.port&&!pend&&!cfx.hovered){const mesh=appliances.get(hit.device)!.mesh,world=mesh.getWorldPosition(new T.Vector3()),normal=cam.getWorldDirection(new T.Vector3()),plane=new T.Plane().setFromNormalAndCoplanarPoint(normal,world),at=ray.ray.intersectPlane(plane,new T.Vector3());if(!at)return;
    grab={id:hit.device,pid:e.pointerId,x:e.clientX,y:e.clientY,mesh,origin:mesh.position.clone(),rotation:mesh.quaternion.clone(),plane,offset:world.clone().sub(at),active:false,drop:null,issue:'',hidden:[],slot:rackSlots.get(hit.device)};
    setSpin(false);move=null;controls.enabled=false;renderer.domElement.focus({preventScroll:true});renderer.domElement.setPointerCapture(e.pointerId);e.stopImmediatePropagation();
   }
  };
  const pMove=(e:PointerEvent)=>{
   if(moveGrab(e))return;
   if(pend){const g=partDragGate(pend,performance.now(),e.clientX,e.clientY);if(g==='orbit')pend=null;else if(g==='drag'){drag=pend;pend=null;portDown=null;controls.enabled=false;}else return;}
   if(drag){const dm=((e.clientX-drag.x)*drag.sx+(e.clientY-drag.y)*drag.sy)/drag.pxPerM;dragCb.current?.(drag.device,drag.part,drag.slot,Math.round(dm*1000)/1000);return;}
   if(controls.active)return; // camera moving: pause hover picking
   // hover picking at most once per frame, on the latest pointer position
   hoverEv=e;if(hoverRaf)return;hoverRaf=requestAnimationFrame(()=>{hoverRaf=0;const ev=hoverEv;if(!ev||controls.active)return;
   const {device:hid,port}=pick(ev);
   overlay.hover(port);emitHover(port);if(port)cw.clear();else cw.hoverAt(ev.clientX,ev.clientY,hid?appliances.get(hid)?.mesh:undefined);
   const onCable=Boolean(cfx.hovered); // a cable in front of the device owns the hover (its card, not the device summary)
   renderer.domElement.style.cursor=port||hid||onCable?'pointer':cbRef.current.panMode?'move':'grab';setHoverFx(onCable?undefined:hid||undefined);
   if(onCable)cbRef.current.onDismissHover?.();else if(hid&&centers.has(hid)){
    const c=centers.get(hid)!;
    cbRef.current.onHover?.(projectAnchor(hid,c.pos,c.halfH,cam,host));
   }});
  };
  let hoverEv:PointerEvent|null=null,hoverRaf=0;let hovId:string|undefined;let setHoverFx:(id?:string)=>void=()=>{};
  const pLeave=()=>{if(!grab){overlay.hover(null);emitHover(null);cw.clear();}};
  const pUp=(e:PointerEvent)=>{if(grab){if(grab.pid!==e.pointerId)return;if(grab.active)moveGrab(e);const id=grab.id,active=grab.active;finishGrab(false);if(!active){const hit=pick(e);if(hit.device===id&&hit.component)gp.current.onComponent?.(id,hit.component);cbRef.current.onSelect?.(id);}return;}pend=null;
   if(drag){drag=null;controls.enabled=true;down=null;return;}
   const pressed=portDown;portDown=null;
   if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>6)return;
   const {device:hid,port,component}=pick(e);
   if(pressed&&port&&portKey(port)===portKey(pressed)){cbRef.current.onPort?.(port.device,port.port);return;}
   if(!port&&cw.click(e.clientX,e.clientY))return;
   if(hid&&component)gp.current.onComponent?.(hid,component);
   if(hid)cbRef.current.onSelect?.(hid);
   else cbRef.current.onDismissHover?.();
  };
  // QA39 A-8: double-click = fly-to focus (the camera rig does it); a second double-click on the already-focused device, or
  // Enter with a device selected, opens the 360° viewer
  let focusedDev='';
  const fly=flyToPort(controls,appliances,()=>{demandRef.current.at=-1;});
  const unTour=tourHost3d('3d-racks',controls,appliances,renderer.domElement,()=>{demandRef.current.at=-1;},site=>[...appliances.keys()].filter(id=>siteOfRef.current.get(id)===site));
  const pDbl=(e:MouseEvent)=>{
   const pp=pick(e).port;if(pp){emit3dSelect({view:'3d-racks',kind:'port',id:pp.device,port:pp.port,x:e.clientX,y:e.clientY,via:'dblclick'});if(fly.port(pp))return;} // v46: double-click a port → fly in to it and pin its port card (Esc eases back)
   const hid=hitDevice(e);if(hid)emit3dSelect({view:'3d-racks',kind:'device',id:hid,x:e.clientX,y:e.clientY,via:'dblclick'});
   if(hid&&hid===focusedDev)cbRef.current.onInspect360?.(hid);else if(hid)fly.hero(appliances.get(hid)?.mesh);focusedDev=hid??'';
  };
  const pKey=(e:KeyboardEvent)=>{if(e.key==='Enter'&&cbRef.current.selected){e.preventDefault();cbRef.current.onInspect360?.(cbRef.current.selected);}};
  renderer.domElement.addEventListener('keydown',pKey);
  const unwake=onTactileWake(()=>{demandRef.current.at=-1;}); // v46: a seat click / link negotiation wakes an idle scene
  (window as unknown as {__atlas3dDeviceRects?:()=>unknown}).__atlas3dDeviceRects=()=>deviceRects(appliances,cam,renderer.domElement,(x,y)=>pick({clientX:x,clientY:y} as PointerEvent).device); // v45 QA: luminance checks
  // Read-only browser proof: screen positions of physical U centres and live cable/socket anchors during a grab.
  const rackProbe=()=>{const cr=renderer.domElement.getBoundingClientRect(),screen=(v:T.Vector3)=>{const p=v.clone().project(cam);return {x:cr.left+(p.x+1)*cr.width/2,y:cr.top+(1-p.y)*cr.height/2};};
   return {grab:grab?{id:grab.id,active:grab.active,drop:grab.drop,issue:grab.issue}:null,
    targets:rackTargets.flatMap(t=>Array.from({length:board.racks.find(r=>r.id===t.id)!.units},(_,i)=>({rack:t.id,unit:i+1,...screen(new T.Vector3(t.x,base+(i+.5)*t.hU,.51).applyMatrix4(t.group.matrixWorld))}))),
    devices:deviceRects(appliances,cam,renderer.domElement,(x,y)=>{const h=pick({clientX:x,clientY:y} as PointerEvent);return h.port||partUnderRay()?'':h.device;}),
    cables:[...preview.children,...cableLayer.children].filter(o=>o.visible&&o.userData.cableId).map(o=>{const c=board.cables.find(c=>c.id===o.userData.cableId)!,curve=o.userData.curve as T.Curve<T.Vector3>,a=appliances.get(c.a.device)?.sockets.get(c.a.port),b=appliances.get(c.b.device)?.sockets.get(c.b.port);return {id:c.id,start:curve.getPoint(0).toArray(),end:curve.getPoint(1).toArray(),a:a?worldSocket(a).point.toArray():null,b:b?worldSocket(b).point.toArray():null};})};};
  (window as unknown as {__atlasRackDrag?:()=>unknown}).__atlasRackDrag=rackProbe;

  const boxSel=attachBoxSelect({canvas:renderer.domElement,host,cam,objects:()=>[...appliances].map(([id,a])=>[id,a.mesh] as [string,T.Object3D]),blocked:e=>{const h=pick(e);return Boolean(h.device||h.port||cfx.hovered);},boxMode:()=>boxModeRef.current,disable:()=>{controls.enabled=false;},enable:()=>{controls.enabled=true;},onSelect:r=>boxCb.current?.(r)});
  const multiFx=silhouetteGlow(hlTokens().multi.getHex(),{strength:.75,radius:2+hlTokens().thicknessPx*2});scene.add(multiFx.obj);let multiKey='';
  const keyB=(e:KeyboardEvent)=>{if(e.code==='KeyB'&&e.altKey&&!e.ctrlKey&&!e.metaKey){ /* v49: Alt+B (bare letters never switch tools) */setBoxMode(v=>!v);e.preventDefault();}};renderer.domElement.addEventListener('keydown',keyB);
  const cancelGrab=()=>{finishGrab(true);pend=null;drag=null;down=null;portDown=null;controls.enabled=true;},escapeGrab=(e:KeyboardEvent)=>{if(e.key==='Escape'&&grab){e.preventDefault();e.stopImmediatePropagation();finishGrab(true);}};
  renderer.domElement.addEventListener('pointercancel',cancelGrab);renderer.domElement.addEventListener('lostpointercapture',cancelGrab);renderer.domElement.addEventListener('keydown',escapeGrab,true);window.addEventListener('blur',cancelGrab);
  renderer.domElement.addEventListener('pointerdown',pDown,true);
  renderer.domElement.addEventListener('pointermove',pMove);
  renderer.domElement.addEventListener('pointerup',pUp);
  renderer.domElement.addEventListener('pointerleave',pLeave);
  renderer.domElement.addEventListener('dblclick',pDbl);
  const unCtx=attach3dContext(renderer.domElement,'3d-racks',e=>{const h=pick(e);return {device:h.device||undefined,port:h.port};}); // v50: right-click → shared context menu

  const lastCam=new Float32Array(16);let lastRender=-1e9,lastBlink=-1e9;const demand=demandRef.current;demand.at=-1;const kick=()=>{demand.at=-1;};
  // QA39: selection + hover outlines live outside the rebuild (selecting a device no longer rebuilds the racks)
  // v40: silhouette glow (selected = strong green with a short gentle pulse, hover = soft blue) instead of box outlines
  const selFx=silhouetteGlow(hlTokens().selected.getHex(),{pulse:true,reduced:()=>reduced.matches,radius:2+hlTokens().thicknessPx*2}),hovFx=silhouetteGlow(DEVICE_HOVER,{strength:.5});scene.add(selFx.obj,hovFx.obj);
  const devMesh=(id?:string)=>id?appliances.get(id)?.mesh:undefined;
  selFxRef.current=(id?:string)=>{if(selFx.set(devMesh(id)))kick();if(id&&hovId===id&&hovFx.set(undefined))kick();};
  setHoverFx=(id?:string)=>{if(id===hovId)return;hovId=id;if(hovFx.set(id&&id!==cbRef.current.selected?devMesh(id):undefined))kick();};
  selFxRef.current(cbRef.current.selected);
  if(typeof window!=='undefined')(window as unknown as {__atlas3dOutline?:object}).__atlas3dOutline={selected:()=>selFx.active,hovered:()=>hovFx.active,kind:'silhouette'}; // QA hook
  for(const ev of ['pointermove','pointerdown','pointerup','wheel','keydown'])renderer.domElement.addEventListener(ev,kick,{passive:true});
  let raf=0;const perf=perfProbe('rack',renderer,scene);
  const draw=(ts:number)=>{
   if(previewRaf){cancelAnimationFrame(previewRaf);drawPreview();} // draw the moving sockets and their cords in the same frame
   controls.mouseButtons.LEFT=cbRef.current.panMode?T.MOUSE.PAN:T.MOUSE.ROTATE;
   controls.touches.ONE=cbRef.current.panMode?T.TOUCH.PAN:T.TOUCH.ROTATE;
   controls.autoRotate=cbRef.current.spin&&!reduced.matches;
   controls.autoRotateSpeed=1.3;
   if(move){
    // camera glides use the shared motion spring (src/motion SPRING.gentle, critically damped) like the 2D views
    const el=(ts-move.t0)/1000,t=el>=GLIDE_S?1:Math.min(1,el/GLIDE_S),f=t>=1?1:springAt(SPRING.gentle,el);
    cam.position.lerpVectors(move.from,move.to,f);
    controls.target.lerpVectors(move.tFrom,move.tTo,f);
    if(t===1)move=null;
   }
   if(ordered.length>0&&!reduced.matches){
    const total=(ts/700)%ordered.length,seg=Math.floor(total),u=total-seg;
    (pulse.userData.place as (c:T.Curve<T.Vector3>,u:number)=>void)(ordered[seg],u);
   }
   const fxOn=overlay.tick(ts);const guideOn=guideRef.current?.tick(ts);
   // LED blink states update at most 15 times a second (fastest real activity blink ≈ 8 Hz), so idle scenes stay idle
   let blinkChanged=false;if(ts-lastBlink>=(demand.at>=0&&ts-demand.at<350?66:250)){lastBlink=ts; /* v36 (UX): idle scenes re-render for LED blinks at ≤4 Hz (15 Hz only while the user interacts) */const hs=new Set<T.Points>();for(const o of blinkers)if(!o.userData.batched&&!o.userData.rackBatched){const v=ledVisible(o,ts,reduced.matches);if(v!==o.visible){o.visible=v;blinkChanged=true;if(o.userData.haloPts)hs.add(o.userData.haloPts);}}for(const h of hs)syncHalos(h);}
   controls.update();cam.updateMatrixWorld();
   // Render on demand: only when the camera moved, something blinked or animates, or within 350 ms of any input or
   // content change (damped motion, hover reactions); otherwise one refresh a second.
   let camMoved=false;const e=cam.matrixWorld.elements;for(let i=0;i<16;i++)if(Math.abs(e[i]-lastCam[i])>1e-5){camMoved=true;break;}if(camMoved)lastCam.set(e);
   if(camMoved)demand.at=ts;
   if(rackLod(lodRacks,cam))demand.at=ts;
   {const ids=[...new Set([hovId,cbRef.current.selected].filter(Boolean) as string[])];if(cfx.focus(ids,ids.map(i=>devMesh(i)).filter(Boolean) as T.Object3D[],cam,camMoved))demand.at=-1;} // v41: ghost emphasis / faceplate fades
   {const sm=devMesh(cbRef.current.selected);if(sm!==selFx.target&&selFx.set(sm))demand.at=-1;}if(selFx.tick(ts))demand.at=ts;if(cfx.tick(ts))demand.at=ts;
   {const ids=multiRef.current.filter(i=>i!==cbRef.current.selected),k=ids.join(',');if(k!==multiKey){multiKey=k;multiFx.set(ids.map(i=>devMesh(i)).filter(Boolean) as T.Object3D[],k);demand.at=-1;}} // glow follows rebuilt meshes; pulse frames
   const tact=tactileTick(ts),animating=tact||Boolean(move)||(ordered.length>0&&!reduced.matches)||controls.autoRotate||fxOn||Boolean(guideOn);
   if(blinkChanged||animating||demand.at<0||ts-demand.at<350)/* v36.2 (UX): no idle heartbeat — renders only on camera / scene / blink / input changes */{if(demand.at<0)demand.at=ts;selFx.sync();hovFx.sync();cfx.sync();renderer.render(scene,cam);multiFx.sync();renderGlows(renderer,cam,[hovFx,multiFx,selFx,...cfx.glows]);lastRender=ts;perf.tick(ts);}
   raf=requestAnimationFrame(draw);
  };
  raf=requestAnimationFrame(draw);
  return()=>{perf.dispose();const w=window as unknown as {__atlasRackDrag?:()=>unknown};if(w.__atlasRackDrag===rackProbe)delete w.__atlasRackDrag;cancelAnimationFrame(previewRaf);clearPreview();window.removeEventListener('blur',cancelGrab);renderer.domElement.removeEventListener('keydown',escapeGrab,true);
   rackView.current={pos:cam.position.clone(),target:controls.target.clone()};
   unCtx();fly.dispose();unTour();unwake();boxSel.detach();renderer.domElement.removeEventListener('keydown',keyB);cw.detach();cfxRef.current=null;overlayRef.current=null;unprobe();holeGeo.dispose();holeMat.dispose();guide.dispose();guideRef.current=null;{const w=window as unknown as {__atlas3dFocus?:()=>unknown};if(w.__atlas3dFocus===focusProbe)delete w.__atlas3dFocus;}
   detachKeys();cancelAnimationFrame(raf);ro.disconnect();controls.dispose();disposeGroup(scene);renderer.dispose();renderer.domElement.remove();
  };
 },[board,highlight,cableColorMode,cable3d]); /* selection is an outline (selFxRef), not a rebuild */
 useEffect(()=>{selFxRef.current?.(selected||undefined);},[selected]);
 useEffect(()=>{if(cfxRef.current?.select(selectedCable||undefined))demandRef.current.at=-1;},[selectedCable]);
 useEffect(()=>{if(cableTrace){cfxRef.current?.trace();demandRef.current.at=-1;}},[cableTrace]);
 useEffect(()=>{if(cfxRef.current?.checkPath(checkPath??null))demandRef.current.at=-1;},[JSON.stringify(checkPath??null)]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{overlayRef.current?.select(selPortRef.current);},[selectedPort?.device,selectedPort?.port]);
 useGuideProps(guideRef,labels,exerciseFocus,ghostCable,xray);useEffect(()=>{guideRef.current?.setHeld(heldCable??null);},[heldCable?.a.device,heldCable?.a.port,heldCable?.type]);

 return <div className="stage-fill">
  <div className="scene-subbar">
   <SceneHint title="Click a port to configure it · Keys: WASD walk, Q/E down/up, arrows orbit (Shift pans), +/− zoom, 1–6 views, F frames the selection, Home fits all · Double-click focuses; double-click again or Enter opens 360°" text={rackHint||"Drag device to rack / move off-rack · Drag background to orbit · Esc cancels"}/>
   <div className="scroll-menu" role="group" aria-label="3D rack camera">
    <button aria-pressed={boxMode} onClick={()=>setBoxMode(v=>!v)} disabled={fallback} title="Box select (Alt+B / ⌥B): drag a box on empty space — left→right selects what is fully inside, right→left what it touches; Shift adds, Alt/Ctrl subtracts (also works without Box mode while holding Shift / Alt / Ctrl)">{boxMode?'Box select (on)':'Box select'}</button>
    <button aria-pressed={panMode} onClick={()=>setPanMode(v=>!v)} disabled={fallback}>{panMode?'Pan mode (on)':'Pan mode'}</button>
    {/* generic views (iso / sides / top) live on the shared ViewCube; the aisle views stay because they are rack-specific */}
    <button onClick={()=>presetRef.current('front')} disabled={fallback}>Cold aisle (front)</button>
    <button onClick={()=>presetRef.current('rear')} disabled={fallback}>Hot aisle (rear)</button>
    {selected&&<button onClick={()=>presetRef.current('focus')} disabled={fallback}>Focus selected</button>}
    <button aria-pressed={spin} onClick={()=>setSpin(v=>!v)} disabled={fallback}>Orbit motion</button>
    <select aria-label="3D cables" title="How cables are drawn in 3D" value={cable3d} onChange={e=>setCable3dMode(e.target.value as Cable3dMode)} disabled={fallback}>{CABLE3D_MODES.map(o=><option key={o.mode} value={o.mode} title={o.hint}>Cables: {o.label}</option>)}</select>
   </div>
  </div>
  <div className="rack-webgl" ref={ref}>{fallback&&<p>WebGL is unavailable. Switch to rack elevations to keep building.</p>}</div>
 </div>;
}

/** v40: wire 3D cable hover / click / keyboard (C cycles cables, Shift+C back, Enter pins, Esc leaves) onto a canvas. */
type CableCbs={onCableHover?:(id:string|null,pt?:{x:number;y:number})=>void;onCableClick?:(id:string,pt?:{x:number;y:number})=>void};
function wireCableFx(cfx:CableFx,el:HTMLCanvasElement,cam:T.Camera,get:()=>CableCbs,kick:()=>void){
 let last:string|undefined,kb=false;const ray=new T.Raycaster(),hit=new T.Vector3();
 const emit=(id?:string,pt?:{x:number;y:number})=>{if(id===last)return;last=id;get().onCableHover?.(id??null,pt);};
 /** camera distance to an object's box under the pointer (a cable behind the device must not win) */
 const depthOf=(o:T.Object3D|undefined,x:number,y:number)=>{if(!o)return Infinity;const r=el.getBoundingClientRect();ray.setFromCamera(new T.Vector2((x-r.left)/r.width*2-1,1-(y-r.top)/r.height*2),cam);const b=new T.Box3().setFromObject(o);return ray.ray.intersectBox(b,hit)?hit.distanceTo(ray.ray.origin):Infinity;};
 const key=(e:KeyboardEvent)=>{if(e.altKey||e.ctrlKey||e.metaKey)return;
  if(e.key==='c'||e.key==='C'){const ids=cfx.ids();if(!ids.length)return;const i=ids.indexOf(cfx.hovered??''),n=ids[((i<0?(e.shiftKey?0:-1):i)+(e.shiftKey?-1:1)+ids.length)%ids.length];cfx.hover(n);kb=true;last=undefined;emit(n,cfx.pointOf(n,cam,el));kick();e.preventDefault();e.stopPropagation();}
  else if(e.key==='Enter'&&kb&&cfx.hovered){get().onCableClick?.(cfx.hovered,cfx.pointOf(cfx.hovered,cam,el));e.preventDefault();e.stopPropagation();}
  else if(e.key==='Escape'&&kb){kb=false;if(cfx.hover(undefined))kick();emit(undefined);}};
 el.addEventListener('keydown',key,true);
 if(typeof window!=='undefined')(window as unknown as {__atlas3dCables?:object}).__atlas3dCables={ids:()=>cfx.ids(),point:(id:string,t?:number)=>cfx.pointOf(id,cam,el,t),hovered:()=>cfx.hovered,selected:()=>cfx.selected,glowing:()=>cfx.glows.some(g=>g.active),state:()=>cfx.state(),glows:()=>cfx.glowState(),check:()=>cfx.check,setCheck:(c:{cables:string[];fail?:string}|null)=>{if(cfx.checkPath(c))kick();}}; // QA hook
 return {
  hoverAt(x:number,y:number,over?:T.Object3D){kb=false;const p=cfx.pick(cam,el,x,y,7,depthOf(over,x,y));if(cfx.hover(p?.id))kick();emit(p?.id,p?{x:p.x,y:p.y}:undefined);return p;},
  clear(){if(kb)return;if(cfx.hover(undefined))kick();emit(undefined);},
  click(x:number,y:number){const id=cfx.hovered;if(!id)return false;get().onCableClick?.(id,{x,y});return true;},
  detach(){el.removeEventListener('keydown',key,true);},
 };
}
export function NetworkScene({
 board,
 highlight,
 selected,
 onSelect,
 onMove,
 onHover,
 onDismissHover,
 onInspect360,
 onPort,
 selectedPort=null,
 cableColorMode,labels=true,exerciseFocus=null,ghostCable=null,xray=false,onComponent,swapPose=null,onPartDrag,onPortHover,heldCable=null,onCableHover,onCableClick,selectedCable=null,cableTrace=0,checkPath=null,handTool,multiSelected=[],onBoxSelect,
}:{
 board:Board;
 highlight:string[];
 selected:string;
 onSelect:(id:string)=>void;
 onMove:(id:string,x:number,y:number)=>void;
 onHover?:(a:HoverAnchor)=>void;
 onDismissHover?:()=>void;
 onInspect360?:(id:string)=>void;
 /** Click (no drag) on a simulated port socket. When omitted, ports are not clickable. */
 onPort?:(device:string,port:string)=>void;
 selectedPort?:{device:string;port:string}|null;
 /** Cable jacket colouring: 'type' = real jacket colours; 'vlan' | 'speed' | 'status' recolour (down links pulse in 'status'). Omit for the classic look. */
 cableColorMode?:CableColorMode;
 /** Floating role-coloured device labels and role accents (default true). */
 labels?:boolean;
 /** Guided-exercise focus: camera glides to the device/port, beacon + bouncing arrow + caption, room dims. */
 exerciseFocus?:ExerciseFocus;
 /** Translucent animated "plug here" cable between two ports in the right jacket colour. */
 ghostCable?:GhostCable;
 /** Semi-transparent chassis covers to show seated optics and internals. */
 xray?:boolean;
 /** Click on an anatomy part (LED, PSU, fan, console, button, module…) — deviceComponents() id. Port clicks still go to onPort. */
 onComponent?:(device:string,componentId:string)=>void;
 /** Pose one field-replaceable part of one bench device (poses.ts PartPose); null = all seated. */
 swapPose?:SwapPose|null;
 /** Fired while dragging a swappable part (PSU, fan, optic, line card) along its insertion axis: deltaM > 0 = pulled out. */
 onPartDrag?:(deviceId:string,part:SwapPart,slot:string,deltaM:number)=>void;
 /** Pointer enters a port socket (port name) or leaves it (null) — for fit-reason tooltips and drag targets. */
 onPortHover?:(deviceId:string,port:string|null,/** v40: the port's projected screen rect (viewport px) for the port card */rect?:{x:number;y:number;w:number;h:number})=>void;
 /** Cable being carried with its first end seated (3D plug + lead at that port). */
 heldCable?:HeldCable;
 /** v40: pointer over a cable (its id + client point) or off it (null) — the cable card */
 onCableHover?:(id:string|null,pt?:{x:number;y:number})=>void;
 /** v40: click (or Enter after C) on a cable */
 onCableClick?:(id:string,pt?:{x:number;y:number})=>void;
 /** v40: the pinned cable (glow, end markers, trace pulse) */
 selectedCable?:string|null;
 /** v40: bump to replay the trace pulse along the selected cable */
 cableTrace?:number;
 /** v41: Check my setup — the diagnosed path (cable ids) glows green and its failing cable red, in every 3D cable mode */
 checkPath?:{cables:string[];fail?:string}|null;
 /** v42: the Hand tool (or Space) is active — the left button pans the camera instead of orbiting */handTool?:boolean;
 /** v42: the shared multi-selection (Builder's selection set): every member glows; on the bench a drag moves them together */multiSelected?:string[];
 /** v42: 3D box select result (window left→right = fully inside, crossing right→left = touching; Shift adds, Alt/Ctrl subtracts) */onBoxSelect?:(r:BoxResult)=>void;
}){
 // render-on-demand: any prop change (selection, highlight, board, pose) asks the loop for a fresh frame
 const demandRef=useRef({at:-1});useEffect(()=>{demandRef.current.at=-1;},[board,(highlight??[]).join(','),selected,selectedPort,cableColorMode,labels,exerciseFocus,ghostCable,xray,swapPose,heldCable]); /* QA39 A-10: only visual props mark the scene dirty (callbacks change identity every parent render) */
 const cable3d=useCable3dMode(); // v41: 3D cable display (Real / Slim / Ghost / Indicators)
 const hovCb=useRef(onPortHover);hovCb.current=onPortHover;const cableCb=useRef<CableCbs>({});cableCb.current={onCableHover,onCableClick};const cfxRef=useRef<CableFx|null>(null),selCableRef=useRef(selectedCable);selCableRef.current=selectedCable;const checkRef=useRef(checkPath);checkRef.current=checkPath; const swapRef=useRef(swapPose);swapRef.current=swapPose;const dragCb=useRef(onPartDrag);dragCb.current=onPartDrag;const appRef=useRef<Map<string,SceneAppliance>|null>(null);
 useEffect(()=>{const apps=appRef.current;if(!apps)return;for(const [id,a] of apps){if(swapPose&&swapPose.deviceId===id)applySwapPose(a.mesh,swapPose);else resetSwapPoses(a.mesh);}},[swapPose]);
 const ref=useRef<HTMLDivElement>(null),presetRef=useRef<(p:'iso'|'top'|'front'|'left'|'right'|'rear'|'focus')=>void>(()=>{});
 const guideRef=useRef<Guide|null>(null),gp=useRef({cableColorMode,labels,exerciseFocus,ghostCable,xray,onComponent});gp.current={cableColorMode,labels,exerciseFocus,ghostCable,xray,onComponent};
 const [fallback,setFallback]=useState(false),[spin,setSpin]=useState(false),[panMode,setPanMode]=useState(false);
 const [boxMode,setBoxMode]=useState(false),boxModeRef=useRef(false);boxModeRef.current=boxMode;const multiRef=useRef<string[]>(multiSelected);multiRef.current=multiSelected;const boxCb=useRef(onBoxSelect);boxCb.current=onBoxSelect;
 useEffect(()=>{for(const d of board.devices)if(d.site)siteOfRef.current.set(d.id,d.site);},[board.devices]); // v46 tour: focusBuilding in 3D
 const handWas=useRef(false);useEffect(()=>{if(handTool){handWas.current=true;setPanMode(true);}else if(handWas.current){handWas.current=false;setPanMode(false);}},[handTool]); // v42: the Hand tool pans in 3D (the scene's own Pan mode button is left alone otherwise)
 const cb=useRef({onSelect,onMove,onHover,onDismissHover,onInspect360,onPort,selected,spin,panMode});
 cb.current={onSelect,onMove,onHover,onDismissHover,onInspect360,onPort,selected,spin,panMode};
 const selPortRef=useRef<PortRef|null>(selectedPort);selPortRef.current=selectedPort;
 const overlayRef=useRef<ReturnType<typeof portOverlay>|null>(null);
 const syncContent=useRef<((b:Board,lit:string[],pick:string)=>void)|null>(null);

 useEffect(()=>{
  const host=ref.current;if(!host)return;
  let renderer:T.WebGLRenderer;
  try{renderer=new T.WebGLRenderer({antialias:!softwareGL(),powerPreference:'high-performance'});}catch{setFallback(true);return;}
  quietShaders(renderer);
  const scene=new T.Scene();scene.matrixAutoUpdate=false; // the root never moves: no forced world-matrix cascade through every part each frame
  lightStage(scene,renderer,12);

  const cam=new T.PerspectiveCamera(40,1,.1,240),defaultTarget=new T.Vector3(0,.3,0);
  cam.position.set(0,6.8,10.2);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));
  renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.3;
  renderer.domElement.setAttribute('aria-label','Interactive 3D network topology');
  host.appendChild(renderer.domElement);

  const cb3={current:()=>cb.current.selected};let pickBox=(_x:number,_y:number):T.Box3|undefined=>undefined;
  const controls=new RigControls(cam,renderer.domElement,{surfaces:()=>scene,front:new T.Vector3(0,0,1),content:()=>{const b=new T.Box3();for(const a of appliances.values())b.union(new T.Box3().setFromObject(a.mesh));return b.isEmpty()?undefined:b;},selection:()=>{const id=cb3.current();const a=id?appliances.get(id):undefined;return a?new T.Box3().setFromObject(a.mesh):undefined;},pick:(x,y)=>pickBox(x,y)});
  const offDpr=adaptivePixelRatio(renderer,controls.rig,()=>{demandRef.current.at=-1;}); void offDpr; // v36 (UX): lower DPR while the camera moves
  controls.target.copy(defaultTarget);
  controls.maxDistance=160;controls.minDistance=.75;
  controls.minPolarAngle=0;controls.maxPolarAngle=Math.PI;
  controls.enablePan=true;controls.screenSpacePanning=true;controls.panSpeed=1.25;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const benchSel=silhouetteGlow(hlTokens().selected.getHex(),{pulse:true,reduced:()=>reduced.matches,radius:2+hlTokens().thicknessPx*2}); // v49: token colour + thickness
  controls.enableDamping=!reduced.matches;controls.dampingFactor=.085;
  const detachKeys=attachCameraPanKeys(cam,controls);

  const centers=new Map<string,{pos:T.Vector3;halfH:number}>();
  let move:{t0:number;from:T.Vector3;to:T.Vector3;tFrom:T.Vector3;tTo:T.Vector3}|null=null;
  controls.addEventListener('start',()=>{move=null;setSpin(false);});

  presetRef.current=p=>{
   const anchor=cb.current.selected&&centers.has(cb.current.selected)?centers.get(cb.current.selected)!.pos.clone():defaultTarget.clone();
   let destTarget=anchor.clone(),destPos=new T.Vector3(0,6.8,10.2);
   if(p==='iso'){destTarget=defaultTarget.clone();destPos=new T.Vector3(0,6.8,10.2);}
   else if(p==='top'){destTarget=defaultTarget.clone();destPos=new T.Vector3(0,14.5,.01);}
   else if(p==='front'||p==='rear'){
    // Fit the camera to the gear's bounding box (the selected device, else every device), looking straight at the
    // fronts (or rears), with a slight downward angle so faceplates and ports read.
    const sel=cb.current.selected,box=new T.Box3();for(const g of nodes){if(sel&&g.userData.deviceId!==sel)continue;box.expandByObject(g);}
    if(box.isEmpty())for(const g of nodes)box.expandByObject(g);
    if(!box.isEmpty()){const c=box.getCenter(new T.Vector3()),sz=box.getSize(new T.Vector3()),tn=Math.tan(T.MathUtils.degToRad(cam.fov)/2);
     const dist=Math.max(1.2,(sz.y/2)/tn,(sz.x/2)/(tn*cam.aspect))*1.18+sz.z/2,sd=p==='front'?1:-1;
     destTarget=c;destPos=c.clone().add(new T.Vector3(0,dist*.16,sd*dist));}
    else destPos=anchor.clone().add(new T.Vector3(0,.35,p==='front'?7.2:-7.2));
   }
   else if(p==='left')destPos=anchor.clone().add(new T.Vector3(-8.2,.6,0));
   else if(p==='right')destPos=anchor.clone().add(new T.Vector3(8.2,.6,0));
   else if(p==='focus')destPos=anchor.clone().add(new T.Vector3(1.4,1.3,3.1));
   if(reduced.matches){cam.position.copy(destPos);controls.target.copy(destTarget);controls.update();}
   else move={t0:performance.now(),from:cam.position.clone(),to:destPos,tFrom:controls.target.clone(),tTo:destTarget};
  };

  const resize=()=>{if(!host.clientWidth||!host.clientHeight)return;cam.aspect=host.clientWidth/host.clientHeight;cam.updateProjectionMatrix();renderer.setSize(host.clientWidth,host.clientHeight);};
  const ro=new ResizeObserver(resize);ro.observe(host);resize();

  // 2D map → bench floor. A board laid out far beyond the default map (DC rack columns, one stray device) is centred and
  // compressed so the bench stays compact (≤ 1.6 × the default 11.6 × 6 m), instead of sprawling along one long cable (QA37 HW-7).
  let ox=W/2,oy=H/2,sc=1;
  const benchFrame=(b:Board)=>{const ds=b.devices.filter(d=>!d.stackOn);if(!ds.length){ox=W/2;oy=H/2;sc=1;return;}
   const xs=ds.map(d=>d.x),ys=ds.map(d=>d.y),x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
   if(x0>=0&&x1<=W&&y0>=0&&y1<=H){ox=W/2;oy=H/2;sc=1;return;}
   ox=(x0+x1)/2;oy=(y0+y1)/2;sc=Math.min(1,1.6*W/Math.max(1,x1-x0+160),1.6*H/Math.max(1,y1-y0+160));};
  const toWorld=(x:number,y:number):[number,number]=>[((x-ox)*sc/W)*11.6,((y-oy)*sc/H)*6.0];
  const toBoard=(wx:number,wz:number):[number,number]=>[Math.round(wx/11.6*W/sc+ox),Math.round(wz/6.0*H/sc+oy)];
  let fittedIds='';

  const nodes:T.Group[]=[],appliances=new Map<string,SceneAppliance>();
  const poses:{id:string;rootId:string;grp:T.Group;centerY:number;selBox:T.Object3D}[]=[];
  const rackFrames:{grp:T.Group;rootId:string}[]=[];
  const equipment=new T.Group(),wires=new T.Group();scene.add(equipment,wires);
  const cfx=cableFx(wires,{reduced:()=>reduced.matches,mode:cable3dMode,ghostOpacity:GHOST_OPACITY,ends:id=>{const c=benchBoard.cables.find(x=>x.id===id);return c?[c.a.device,c.b.device]:undefined;},up:id=>{const c=benchBoard.cables.find(x=>x.id===id);return c?linkDetail(benchBoard,c).up:false;}});scene.add(cfx.obj);cfxRef.current=cfx;
  const pulse=tracePulse(.075,PULSE);
  pulse.visible=false;scene.add(pulse);
  let ordered:T.Curve<T.Vector3>[]=[],renderedBoard:Board|undefined,renderedHighlight:string[]|undefined;
  const wireCache=new Map<string,{key:string;objs:T.Object3D[];curve?:T.Curve<T.Vector3>;fp?:Footprint}>(),lastPos=new Map<string,string>(),lastFp=new Map<string,Footprint>();let hwRebuilt=true;
  const overlay=portOverlay(appliances,reduced.matches);overlayRef.current=overlay;
  const guide=createGuide({scene,cam,controls,appliances,centers,selected:()=>cb.current.selected||undefined,hovered:()=>netHovId,reduced:()=>reduced.matches,racked:()=>false,viewportH:()=>renderer.domElement.clientHeight||host.clientHeight,viewportW:()=>renderer.domElement.clientWidth||host.clientWidth});guideRef.current=guide;let renderedMode:CableColorMode|undefined,fitted=false;let renderedC3:Cable3dMode|undefined,benchBoard:Board=board;const blinkers:T.Object3D[]=[];
  const focusProbe=()=>guide.probe();(window as unknown as {__atlas3dFocus?:()=>unknown}).__atlas3dFocus=focusProbe;
  // Keep the canvas, pointer capture, camera and controls alive across selection and drag updates.
  let startupFitRevision=0; // a deliberate camera target supersedes the deferred whole-bench fit
  syncContent.current=(next,lit,pick)=>{
   useBoardForRender(next);
   if(renderedBoard&&!sameNetworkHardware(renderedBoard,next)&&samePhysicalLayout(renderedBoard,next)){
    // Cable plugged/unplugged, port shut, optic swapped: refresh LEDs and plugs on the existing meshes.
    for(const d of next.devices){const a=appliances.get(d.id);if(a)applyPortLive(a.mesh,next,d);}
   }else if(!renderedBoard||!sameNetworkHardware(renderedBoard,next)){
    disposeGroup(equipment);equipment.clear();nodes.length=0;poses.length=0;rackFrames.length=0;appliances.clear();centers.clear();overlay.forget();hwRebuilt=true;
    // new board (lab load / device set changed): re-centre the bench and frame everything again
    {const ids=next.devices.map(d=>d.id).sort().join(',');if(ids!==fittedIds){fittedIds=ids;benchFrame(next);fitted=false;}}
    // Racked gear renders racked: every device in a rack stacks by unit on that rack's anchor (its lowest-unit device),
    // inside a simple open frame, instead of being scattered across the bench.
    const rackedIn=new Map<string,Device[]>();
    for(const d of next.devices)if(d.rack&&!d.stackOn&&deviceUnits(d)>0&&next.racks.some(r=>r.id===d.rack))(rackedIn.get(d.rack)??rackedIn.set(d.rack,[]).get(d.rack)!).push(d);
    const hasZeroU=new Set(next.devices.filter(d=>d.rack&&d.zeroU).map(d=>d.rack!));
    for(const [,devs] of [...rackedIn])devs.sort((a,b)=>a.unit-b.unit); /* a rack with one device is still a rack (QA36 P1-5: Leaf-1 "racked" stood on the floor) */void hasZeroU;
    // 0U gear (vertical PDUs, vertical cable managers) hangs in the frame's rear side channel (left = feed A, right = feed B).
    const zeroIn=new Map<string,Device[]>();for(const d of next.devices)if(d.rack&&d.zeroU&&rackedIn.has(d.rack))(zeroIn.get(d.rack)??zeroIn.set(d.rack,[]).get(d.rack)!).push(d);
    const rackedIds=new Set([...rackedIn.values(),...zeroIn.values()].flat().map(d=>d.id));
    for(const [rid,devs] of rackedIn){
     const anchor=devs[0],rk=next.racks.find(r=>r.id===rid)!;
     const built=devs.map(d=>{const appliance=sceneAppliance(d,next),{mesh}=appliance;if(d.reference)mesh.scale.set(.125,.14,.11);else mesh.scale.set(1.08,1.55,.95);mesh.updateMatrixWorld(true);const hgt=new T.Box3().setFromObject(mesh).getSize(new T.Vector3()).y;return {d,appliance,mesh,hgt};});
     const U3=Math.max(.05,...built.map(b=>b.hgt/Math.max(1,deviceUnits(b.d))))*1.02,top=(rk.units??42)*U3;
     const frame=new T.Group();frame.userData.rackFrame=anchor.id;
     for(const [fx,fz] of [[-.62,-.5],[.62,-.5],[-.62,.5],[.62,.5]]){const post=new T.Mesh(new T.BoxGeometry(.04,top+.06,.04),new T.MeshStandardMaterial({color:0x2b3136,metalness:.5,roughness:.45}));post.name='bench rack post';post.position.set(fx,top/2,fz);post.raycast=()=>{};frame.add(post);}
     for(const y of [0,top+.03]){const bar=new T.Mesh(new T.BoxGeometry(1.28,.04,1.04),new T.MeshStandardMaterial({color:0x1e2327,metalness:.4,roughness:.5,transparent:true,opacity:y?0.35:1}));bar.position.y=y;bar.raycast=()=>{};frame.add(bar);}
     frame.add(blobShadow(1.7,1.4,0,0));pbrFinish(frame);equipment.add(frame);rackFrames.push({grp:frame,rootId:anchor.id});
     for(const z of zeroIn.get(rid)??[]){const appliance=sceneAppliance(z,next),{mesh}=appliance;mesh.updateMatrixWorld(true);const sz=new T.Box3().setFromObject(mesh).getSize(new T.Vector3()),sd=z.zeroU?.side==='right'?1:-1,vcm=z.modelKey?.startsWith('vcm-');
      const H=top*(vcm?1:.92),W=vcm?(z.modelKey==='vcm-10in'?.254:.152)*2:.056*2;mesh.scale.set(sz.x?W/sz.x:1,sz.y?H/sz.y:1,vcm?(sz.z?1/sz.z:1):1);mesh.position.set(sd*(.62+W/2+.01),top/2,vcm?0:-.42);if(!vcm)mesh.rotation.y=Math.PI;
      const grp=new T.Group();grp.add(mesh);castShadows(grp);addPortHitTargets(appliance,z.id);const selBox=outlineSized(W+.04,H+.02,.12);selBox.position.copy(mesh.position);selBox.raycast=()=>{};grp.add(selBox);
      grp.userData.deviceId=z.id;equipment.add(grp);nodes.push(grp);appliances.set(z.id,appliance);poses.push({id:z.id,rootId:anchor.id,grp,centerY:0,selBox});centers.set(z.id,{pos:mesh.position.clone(),halfH:H/2});}
     for(const {d,appliance,mesh} of built){
      const grp=new T.Group(),u=Math.max(1,deviceUnits(d)),centerY=(d.unit-1)*U3+u*U3/2,th=u*U3;
      mesh.position.y=centerY;grp.add(mesh);castShadows(grp);addPortHitTargets(appliance,d.id);
      const selBox=outlineSized(1.36,th+.01,1.12);selBox.position.y=centerY;selBox.raycast=()=>{};grp.add(selBox);
      grp.userData.deviceId=d.id;equipment.add(grp);nodes.push(grp);appliances.set(d.id,appliance);
      poses.push({id:d.id,rootId:anchor.id,grp,centerY,selBox});centers.set(d.id,{pos:new T.Vector3(0,centerY,0),halfH:th/2+.05});
     }
    }
    for(const root of next.devices.filter(d=>!d.stackOn&&!rackedIds.has(d.id))){
     // Desk gear (PCs, IP phones) sits on a desk (≈ 0.74 m, a desk top + legs), not on the floor.
     const onDesk=root.kind==='workstation'||root.kind==='phone';let yCursor=onDesk?DESK_H:0;
     stackChain(next,root.id).forEach((d,tierIdx)=>{
      const yawRad=T.MathUtils.degToRad(d.yaw??root.yaw??0);
      const grp=new T.Group(),appliance=sceneAppliance(d,next),{mesh}=appliance;
      if(d.reference)mesh.scale.set(.125,.14,.11);
      else if(isDeskEndpoint(d))mesh.scale.set(1.2,1.2,1.2);
      else if(d.kind!=='workstation')mesh.scale.set(1.08,1.55,.95);
      else mesh.scale.set(1.2,1.2,1.2);
      const th=tierHeight3D(d);
      const centerY=d.kind==='workstation'?yCursor:yCursor+th/2;
      mesh.position.y=centerY;grp.add(mesh);
      if(tierIdx===0)grp.add(blobShadow(1.7,1.4,0,0));
      if(tierIdx===0&&onDesk){const top=new T.Mesh(DESK_TOP_GEO,DESK_MAT);top.position.y=DESK_H-.02;top.name='desk top';top.raycast=()=>{};grp.add(top);for(const [lx,lz] of [[-.82,-.42],[.82,-.42],[-.82,.42],[.82,.42]]){const leg=new T.Mesh(DESK_LEG_GEO,DESK_LEG_MAT);leg.position.set(lx,(DESK_H-.04)/2,lz);leg.raycast=()=>{};grp.add(leg);}}
      if(tierIdx>0){
       for(const sx of [-.52,.52]){
        const pad=new T.Mesh(new T.BoxGeometry(.08,.018,.78),new T.MeshStandardMaterial({color:0x4a5056,metalness:.1,roughness:.8}));
        pad.position.set(sx,yCursor+.008,0);grp.add(pad);
       }
      }
      const midY=d.kind==='workstation'?yCursor+.22:centerY;
      castShadows(grp);addPortHitTargets(appliance,d.id);
      const selBox=outlineSized(1.36,th+.03,1.12);
      selBox.position.y=midY;selBox.raycast=()=>{};grp.add(selBox);
      grp.rotation.y=yawRad;grp.userData.deviceId=d.id;
      equipment.add(grp);nodes.push(grp);appliances.set(d.id,appliance);
      poses.push({id:d.id,rootId:root.id,grp,centerY,selBox});
      centers.set(d.id,{pos:new T.Vector3(0,midY,0),halfH:th/2+.1});
      yCursor+=th+.016;
     });
    }
    overlay.select(selPortRef.current);
    blinkers.length=0;equipment.traverse(o=>{if(o.userData?.blinkLed||o.userData?.portLed)blinkers.push(o);});
    warmUp(renderer,scene,cam);
    // freeze local matrices: bench gear only moves on board changes (positions below call updateMatrix explicitly)
    equipment.traverse(o=>{o.updateMatrix();o.matrixAutoUpdate=false;});
   }
   for(const {selBox} of poses)selBox.visible=false; // v40: the silhouette glow (benchSel) marks the selection
   if(renderedBoard===next&&renderedHighlight===lit&&renderedMode===gp.current.cableColorMode&&renderedC3===cable3dMode())return;
   const prevB=renderedBoard;renderedBoard=next;renderedHighlight=lit;renderedMode=gp.current.cableColorMode;renderedC3=cable3dMode();benchBoard=next;
   const coords=new Map(next.devices.map(d=>[d.id,toWorld(d.x,d.y)]));
   const rearCenters=new Map<string,T.Vector3>();
   for(const {grp,rootId} of rackFrames){const [wx,wz]=coords.get(rootId)!;grp.position.set(wx,0,wz);grp.updateMatrix();grp.updateMatrixWorld(true);}
   for(const {id,rootId,grp,centerY} of poses){
    const [wx,wz]=coords.get(rootId)!;
    grp.position.set(wx,0,wz);grp.updateMatrix();grp.updateMatrixWorld(true);
    centers.get(id)!.pos.setX(wx).setZ(wz);
    rearCenters.set(id,grp.localToWorld(new T.Vector3(0,centerY,-.48)));
   }

   guide.fadeRemoved(wires,new Set(next.cables.map(c=>c.id)));
   // Incremental cables: keep every cable whose ends, look and lane did not change and whose floor run does not cross a
   // device that moved; rebuild only the rest (plus stack links and cords, which are few).
   if(hwRebuilt){wireCache.clear();hwRebuilt=false;}
   const posKey=(id:string)=>{const d=next.devices.find(v=>v.id===id);return d?`${d.x},${d.y},${d.yaw??0},${d.rack??''},${d.unit},${d.stackOn??''}`:'';};
   const moved:Footprint[]=[];const nowPos=new Map<string,string>();
   const fpOf=(id:string):Footprint|undefined=>{const p=poses.find(x=>x.id===id);if(!p)return;const bx=worldBox(p.grp,new T.Box3());return {minX:bx.min.x,maxX:bx.max.x,minZ:bx.min.z,maxZ:bx.max.z};};
   for(const d of next.devices){const k=posKey(d.id);nowPos.set(d.id,k);const was=lastPos.get(d.id);if(was!==undefined&&was!==k){const o=lastFp.get(d.id);if(o)moved.push(o);const n=fpOf(d.id);if(n)moved.push(n);}}
   const obstacles:{ids:Set<string>;f:Footprint}[]=[];const fpNow=new Map<string,Footprint>();
   for(const {grp,rootId} of rackFrames){const bx=worldBox(grp,new T.Box3());const ids=new Set(next.devices.filter(v=>v.rack&&v.rack===next.devices.find(z=>z.id===rootId)?.rack).map(v=>v.id));obstacles.push({ids,f:{minX:bx.min.x,maxX:bx.max.x,minZ:bx.min.z,maxZ:bx.max.z}});}
   for(const p of poses)if(p.rootId===p.id&&!rackFrames.some(r=>r.rootId===p.id)){const f=fpOf(p.id);if(f){fpNow.set(p.id,f);obstacles.push({ids:new Set(next.devices.filter(v=>v.id===p.id||v.stackOn===p.id).map(v=>v.id)),f});}}
   const frames=new Map<string,{minX:number;maxX:number;minZ:number;maxZ:number;top:number}>();for(const {grp,rootId} of rackFrames){const bx=worldBox(grp,new T.Box3()),rk=next.devices.find(z=>z.id===rootId)?.rack,f={minX:bx.min.x,maxX:bx.max.x,minZ:bx.min.z,maxZ:bx.max.z,top:bx.max.y};for(const v of next.devices)if(v.rack&&v.rack===rk)frames.set(v.id,f);}
   const lanes=new Map<string,number>(),pairN=new Map<string,number>();for(const c of next.cables){const pk=[c.a.device,c.b.device].sort().join('|'),k=pairN.get(pk)??0;pairN.set(pk,k+1);lanes.set(c.id,k);}
   const keyOf=(c:Cable)=>`${JSON.stringify(c)}|${lit.includes(c.id)}|${gp.current.cableColorMode??''}|${linkDetail(next,c).up}|${lanes.get(c.id)}|${posKey(c.a.device)}|${posKey(c.b.device)}|${cable3dMode()}`;
   const hitsMoved=(f?:Footprint)=>Boolean(f)&&moved.some(m=>f!.minX<=m.maxX&&f!.maxX>=m.minX&&f!.minZ<=m.maxZ&&f!.maxZ>=m.minZ);
   const keep=new Set<string>(),dirty:Cable[]=[];
   for(const c of next.cables){const e=wireCache.get(c.id),k=keyOf(c);if(e&&e.key===k&&!hitsMoved(e.fp))keep.add(c.id);else dirty.push(c);}
   for(const [id,e] of [...wireCache])if(!keep.has(id)){for(const o of e.objs){o.removeFromParent();if(!(o as T.Mesh).geometry||o.userData.cableId){const g=new T.Group();g.add(o);disposeGroup(g);}}wireCache.delete(id);}
   for(const o of [...wires.children])if(!o.userData.ownerCable){wires.remove(o);const g=new T.Group();g.add(o);disposeGroup(g);}
   lastPos.clear();for(const [k,v] of nowPos)lastPos.set(k,v);lastFp.clear();for(const [k,v] of fpNow)lastFp.set(k,v);for(const p of poses)if(!lastFp.has(p.id)){const f=fpOf(p.id);if(f)lastFp.set(p.id,f);}
   const curves:CableCurves=new Map();for(const id of keep){const cv=wireCache.get(id)?.curve;if(cv)curves.set(id,cv);}
   for(const d of next.devices){
    if(!d.stackOn||!d.stackBackplane||d.kind!=='switch')continue;
    const a=rearCenters.get(d.stackOn),b=rearCenters.get(d.id);
    if(!a||!b)continue;
    const sid=`stack:${[d.id,d.stackOn].sort().join(':')}`;
    const isVer=lit.includes(sid);
    const curve=new T.CatmullRomCurve3([a,new T.Vector3(a.x-.25,(a.y+b.y)/2,a.z-.24),b]);
    curves.set(sid,curve);
    const stack=new T.Mesh(new T.TubeGeometry(curve,16,isVer?.032:.022,7,false),new T.MeshStandardMaterial({color:isVer?CABLE_COLORS.verified:STACK_CABLE,roughness:.45,emissive:isVer?CABLE_COLORS.verified:0,emissiveIntensity:isVer?.32:0}));
    stack.castShadow=true;stack.raycast=()=>{};wires.add(stack);
   }
   {appRef.current=appliances;const sp=swapRef.current,m=sp?appliances.get(sp.deviceId)?.mesh:undefined;if(sp&&m){m.updateMatrixWorld(true);applySwapPose(m,sp);}}
   {const bb=new T.Box3(),t=new T.Box3();for(const g of nodes)bb.union(worldBox(g,t));if(!bb.isEmpty())controls.setBounds(bb.expandByScalar(1.5));}
   {const tmp=new T.Group();addPhysicalCables(tmp,{...next,cables:dirty},appliances,lit,curves,.018,undefined,{mode:gp.current.cableColorMode,onDown:m=>guide.registerPulse(m),obstacles,lanes,frames,display:{mode:cable3dMode(),unitsPerM:BENCH_UPM}});
    for(const o of [...tmp.children]){const id=o.userData.ownerCable as string|undefined;wires.add(o);if(!id)continue;let e=wireCache.get(id);if(!e){e={key:'',objs:[]};wireCache.set(id,e);}e.objs.push(o);}
    for(const c of dirty){const e=wireCache.get(c.id);if(!e)continue;e.key=keyOf(c);e.curve=curves.get(c.id);const bx=new T.Box3();for(const p of e.curve?.getPoints(16)??[])bx.expandByPoint(p);e.fp=bx.isEmpty()?undefined:{minX:bx.min.x,maxX:bx.max.x,minZ:bx.min.z,maxZ:bx.max.z};}
    perfCounters.cablesRebuilt=dirty.length;perfCounters.cablesKept=keep.size;
    // TIA-606 end flags: one instanced draw for all of them (the flag meshes stay, hidden, carrying their label text)
    for(const o of [...wires.children])if(o.name==='cable tags (instanced)'){wires.remove(o);(o as T.InstancedMesh).dispose();}
    const tags=wires.children.filter(o=>o.name.startsWith('cable label '));
    if(tags.length){const im=new T.InstancedMesh(LABEL_GEO,LABEL_MAT,tags.length);tags.forEach((t,i)=>{t.updateMatrix();im.setMatrixAt(i,t.matrix);t.visible=false;});im.instanceMatrix.needsUpdate=true;im.computeBoundingSphere();im.name='cable tags (instanced)';im.raycast=()=>{};wires.add(im);}}
   ordered=verifiedCurves(lit,curves);
   guide.refresh(next);guide.animateNew(wires,newCableIds(prevB,next));
   // First content: fit the whole bench in view (later edits keep the user's camera).
   if(!fitted&&poses.length){fitted=true;const box=new T.Box3();for(const {grp} of poses)box.expandByObject(grp);const c=box.getCenter(new T.Vector3()),sz=box.getSize(new T.Vector3()),tn=Math.tan(T.MathUtils.degToRad(cam.fov)/2),dist=Math.max(3,Math.max(sz.x/2/(tn*Math.max(.5,cam.aspect)),(sz.z/2+sz.y)/tn)*1.12);
    cam.near=Math.max(.03,dist/400);cam.far=Math.max(80,dist*8);cam.updateProjectionMatrix();controls.maxDistance=Math.max(60,dist*3);cam.position.copy(c).add(new T.Vector3(0,.62,.78).normalize().multiplyScalar(dist*1.08));controls.target.copy(c);controls.update(); /* QA39 A-9: fit the gear into the canvas area no panel covers, centred there */controls.rig.frame(box,{padding:1.08,animate:false});controls.update();
    // re-fit once the overlays (guide card, rails) have laid out — their size decides the visible region
    const revision=++startupFitRevision;const refit=()=>{if(revision===startupFitRevision&&!controls.rig.active){controls.rig.frame(box,{padding:1.08,animate:false});demandRef.current.at=-1;}};requestAnimationFrame(()=>requestAnimationFrame(refit));setTimeout(refit,700);}
  };

  const ray=new T.Raycaster(),plane=new T.Plane(new T.Vector3(0,1,0),0),hitPt=new T.Vector3();
  let drag:{id:string;pid:number;dx:number;dz:number;last?:[number,number];x0:number;y0:number;group?:{id:string;x:number;y:number}[]}|null=null,downPt:[number,number]|null=null,portDown:PortRef|null=null;
  // Part drag (PSU / fan / optic / line card) along its insertion axis, reported in metres through onPartDrag.
  let partDrag:{device:string;part:SwapPart;slot:string;pid:number;x:number;y:number;sx:number;sy:number;pxPerM:number}|null=null;
  let netPend:({device:string;part:SwapPart;slot:string;pid:number;x:number;y:number;sx:number;sy:number;pxPerM:number}&{t0:number;open:boolean})|null=null;
  const toPx=(v:T.Vector3)=>{const p=v.clone().project(cam),r=renderer.domElement.getBoundingClientRect();return new T.Vector2((p.x+1)/2*r.width,(1-p.y)/2*r.height);};
  const unprobe=registerPortProbe('network',appliances,cam,renderer.domElement,()=>nodes);
  const setRay=(e:MouseEvent|PointerEvent)=>{
   const r=renderer.domElement.getBoundingClientRect();
   ray.setFromCamera(new T.Vector2(((e.clientX-r.left)/r.width)*2-1,1-((e.clientY-r.top)/r.height)*2),cam);
  };
  const pick=(e:MouseEvent|PointerEvent):{device:string;port:PortRef|null;component?:string}=>{
   setRay(e);
   const hits=pickIndexed(ray,nodes);
   const port=cb.current.onPort?portFromHits(hits):null,component=gp.current.onComponent?hits.find(h=>h.object.userData?.component)?.object.userData.component as string|undefined:undefined;
   markLed(renderer.domElement,hits,e);
   for(const h of hits){
    let cur:T.Object3D|null=h.object;
    while(cur){if(cur.userData?.deviceId)return {device:String(cur.userData.deviceId),port,component};cur=cur.parent;}
   }
   return {device:'',port,component};
  };
  pickBox=(x,y)=>{const r=pick({clientX:x,clientY:y} as MouseEvent);if(r.port){const sk=appliances.get(r.port.device)?.sockets.get(r.port.port);if(sk)return new T.Box3().setFromObject(sk.mesh).expandByScalar(.02);}const a=r.device?appliances.get(r.device):undefined;return a?new T.Box3().setFromObject(a.mesh):undefined;};
  const hitNode=(e:MouseEvent|PointerEvent)=>pick(e).device;
  let lastHov='';const emitHover=(p:PortRef|null)=>{const k=p?`${p.device}|${p.port}`:'';if(k===lastHov)return;const prev=lastHov;lastHov=k;if(p)hovCb.current?.(p.device,p.port,portRect(p));else if(prev)hovCb.current?.(prev.split('|')[0],null);};
  /* v40: the hovered socket's projected rect (viewport px), so the port card is placed beside it, never over it */
  const portRect=(p:PortRef)=>{const sk=appliances.get(p.device)?.sockets.get(p.port);if(!sk)return undefined;const bx=new T.Box3().setFromObject(sk.mesh),cr=renderer.domElement.getBoundingClientRect();let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
   for(const cx of [bx.min.x,bx.max.x])for(const cy of [bx.min.y,bx.max.y])for(const cz of [bx.min.z,bx.max.z]){const q=toPx(new T.Vector3(cx,cy,cz));x0=Math.min(x0,q.x);y0=Math.min(y0,q.y);x1=Math.max(x1,q.x);y1=Math.max(y1,q.y);}
   if(!Number.isFinite(x0))return undefined;const pad=4;return {x:cr.left+x0-pad,y:cr.top+y0-pad,w:Math.max(8,x1-x0)+pad*2,h:Math.max(8,y1-y0)+pad*2};};
  const onDown=(e:PointerEvent)=>{
   if(drag||partDrag)return;
   downPt=[e.clientX,e.clientY];portDown=null;
   if(e.button!==0||cb.current.panMode||e.shiftKey)return;
   if(dragCb.current){setRay(e);for(const h of ray.intersectObjects(nodes,true)){const sp=swapPartAt(h.object);if(!sp)continue;let dev='';for(let c:T.Object3D|null=h.object;c;c=c.parent)if(c.userData?.deviceId){dev=String(c.userData.deviceId);break;}
    const root=appliances.get(dev)?.mesh;if(!root)break;const {axis}=swapTargets(root,sp.part,sp.slot),k=worldPerMetre(root),a=toPx(h.point),b2=toPx(h.point.clone().addScaledVector(axis,k*.1)),dd=b2.clone().sub(a),len=dd.length();if(len<1)break;
    const sp0=swapRef.current,open=Boolean(sp0&&sp0.deviceId===dev&&sp0.part===sp.part&&String(sp0.slot)===String(sp.slot));
    netPend={device:dev,...sp,pid:e.pointerId,x:e.clientX,y:e.clientY,sx:dd.x/len,sy:dd.y/len,pxPerM:len/.1,t0:performance.now(),open};
    if(open){partDrag=netPend;netPend=null;controls.enabled=false;renderer.domElement.setPointerCapture(e.pointerId);return;}break;}}
   const {device:hid,port}=pick(e);
   // A press on a port is a port click candidate: never start a device drag from it.
   if(port){portDown=port;return;}
   if(cfx.hovered)return; // v40: a cable in front of the device owns the press — the click pins its card (no device drag)
   if(hid){
    const center=centers.get(hid)!.pos;
    if(ray.ray.intersectPlane(plane,hitPt)){
     const me=benchBoard.devices.find(v=>v.id===hid),grp=multiRef.current.includes(hid)?multiRef.current.filter(i=>i!==hid).map(i=>benchBoard.devices.find(v=>v.id===i)).filter((v):v is NonNullable<typeof v>=>Boolean(v)&&!v!.rack).map(v=>({id:v.id,x:v.x,y:v.y})):[];
     drag={id:hid,pid:e.pointerId,dx:center.x-hitPt.x,dz:center.z-hitPt.z,x0:me?.x??0,y0:me?.y??0,...(grp.length?{group:grp}:{})};
     controls.enabled=false;
     renderer.domElement.setPointerCapture(e.pointerId);
    }
    if(!multiRef.current.includes(hid))cb.current.onSelect(hid); // pressing a member of a multi-selection keeps the group
   }
  };
  const onMovePtr=(e:PointerEvent)=>{
   if(netPend){const g=partDragGate(netPend,performance.now(),e.clientX,e.clientY);if(g==='orbit')netPend=null;else if(g==='drag'){partDrag=netPend;netPend=null;drag=null;controls.enabled=false;renderer.domElement.setPointerCapture(e.pointerId);}else return;}
   if(partDrag){if(partDrag.pid!==e.pointerId)return;const dm=((e.clientX-partDrag.x)*partDrag.sx+(e.clientY-partDrag.y)*partDrag.sy)/partDrag.pxPerM;dragCb.current?.(partDrag.device,partDrag.part,partDrag.slot,Math.round(dm*1000)/1000);return;}
   if(drag){
    if(drag.pid!==e.pointerId)return;
    if(!drag.last&&downPt&&Math.hypot(e.clientX-downPt[0],e.clientY-downPt[1])<=5)return;
    setRay(e);
    if(ray.ray.intersectPlane(plane,hitPt)){
     const [bx,by]=toBoard(hitPt.x+drag.dx,hitPt.z+drag.dz);
     if(drag.last&&bx===drag.last[0]&&by===drag.last[1])return;
     if(!drag.last)cb.current.onDismissHover?.();
     drag.last=[bx,by];
     cb.current.onMove(drag.id,bx,by);
     // v42: the rest of a multi-selection moves by the same delta (positions at drag start)
     if(drag.group)for(const g of drag.group)cb.current.onMove(g.id,g.x+(bx-drag.x0),g.y+(by-drag.y0));
    }
    return;
   }
   if(controls.active)return; // camera moving: pause hover picking
   hoverEv=e;if(hoverRaf)return;hoverRaf=requestAnimationFrame(()=>{hoverRaf=0;const ev=hoverEv;if(!ev||controls.active)return;
   const {device:hid,port}=pick(ev);
   overlay.hover(port);emitHover(port);if(port)cw.clear();else cw.hoverAt(ev.clientX,ev.clientY,hid?appliances.get(hid)?.mesh:undefined);
   const onCable=Boolean(cfx.hovered); // a cable in front of the device owns the hover (its card, not the device summary)
   renderer.domElement.style.cursor=port||onCable?'pointer':hid?'grab':cb.current.panMode?'move':'default';setNetHover(onCable?undefined:hid||undefined);
   if(onCable)cb.current.onDismissHover?.();else if(hid&&centers.has(hid)){
    const c=centers.get(hid)!;
    cb.current.onHover?.(projectAnchor(hid,c.pos,c.halfH,cam,host));
   }});
  };
  let setNetHover:(id?:string)=>void=()=>{};let hoverEv:PointerEvent|null=null,hoverRaf=0;
  const endDrag=(e:PointerEvent)=>{
   netPend=null;
   if(partDrag){if(partDrag.pid!==e.pointerId)return;partDrag=null;controls.enabled=true;downPt=null;return;}
   if(drag&&drag.pid!==e.pointerId)return;
   const wasDrag=Boolean(drag);
   if(drag){drag=null;controls.enabled=true;}
   const pressed=portDown;portDown=null;
   if(!wasDrag&&e.type==='pointerup'&&downPt&&Math.hypot(e.clientX-downPt[0],e.clientY-downPt[1])<=6){
    const {device:hid,port,component}=pick(e);
    if(pressed&&port&&portKey(port)===portKey(pressed))cb.current.onPort?.(port.device,port.port);
    else if(!port&&cw.click(e.clientX,e.clientY)){/* cable card */}
    else if(hid&&component)gp.current.onComponent?.(hid,component);
    else if(!hid)cb.current.onDismissHover?.();
   }
   downPt=null;
  };
  const onLeave=()=>{if(!drag){overlay.hover(null);emitHover(null);cw.clear();}};
  let focusedNode='';
  const fly=flyToPort(controls,appliances,()=>{demandRef.current.at=-1;});
  const unTour=tourHost3d('3d-bench',controls,appliances,renderer.domElement,()=>{demandRef.current.at=-1;},site=>[...appliances.keys()].filter(id=>siteOfRef.current.get(id)===site),()=>{startupFitRevision++;});
  const onDbl=(e:MouseEvent)=>{
   const pp=pick(e).port;if(pp){emit3dSelect({view:'3d-bench',kind:'port',id:pp.device,port:pp.port,x:e.clientX,y:e.clientY,via:'dblclick'});if(fly.port(pp))return;} // v46: double-click a port → fly in to it and pin its port card (Esc eases back)
   const hid=hitNode(e);if(hid)emit3dSelect({view:'3d-bench',kind:'device',id:hid,x:e.clientX,y:e.clientY,via:'dblclick'});
   if(hid&&hid===focusedNode)cb.current.onInspect360?.(hid);else if(hid)fly.hero(appliances.get(hid)?.mesh);focusedNode=hid??'';
  };
  const onKey360=(e:KeyboardEvent)=>{if(e.key==='Enter'&&cb.current.selected){e.preventDefault();cb.current.onInspect360?.(cb.current.selected);}};
  renderer.domElement.addEventListener('keydown',onKey360);
  const unwake=onTactileWake(()=>{demandRef.current.at=-1;}); // v46: a seat click / link negotiation wakes an idle scene
  (window as unknown as {__atlas3dDeviceRects?:()=>unknown}).__atlas3dDeviceRects=()=>deviceRects(appliances,cam,renderer.domElement,(x,y)=>pick({clientX:x,clientY:y} as PointerEvent).device); // v45 QA: luminance checks
  const boxSel=attachBoxSelect({canvas:renderer.domElement,host,cam,objects:()=>[...appliances].map(([id,a])=>[id,a.mesh] as [string,T.Object3D]),blocked:e=>{const h=pick(e);return Boolean(h.device||h.port||cfx.hovered);},boxMode:()=>boxModeRef.current,disable:()=>{controls.enabled=false;},enable:()=>{controls.enabled=true;},onSelect:r=>boxCb.current?.(r)});
  const multiFx=silhouetteGlow(hlTokens().multi.getHex(),{strength:.75,radius:2+hlTokens().thicknessPx*2});scene.add(multiFx.obj);let multiKey='';
  const keyB=(e:KeyboardEvent)=>{if(e.code==='KeyB'&&e.altKey&&!e.ctrlKey&&!e.metaKey){ /* v49: Alt+B (bare letters never switch tools) */setBoxMode(v=>!v);e.preventDefault();}};renderer.domElement.addEventListener('keydown',keyB);
  renderer.domElement.addEventListener('pointerdown',onDown);
  renderer.domElement.addEventListener('pointermove',onMovePtr);
  renderer.domElement.addEventListener('pointerup',endDrag);
  renderer.domElement.addEventListener('pointercancel',endDrag);
  renderer.domElement.addEventListener('lostpointercapture',endDrag);
  renderer.domElement.addEventListener('pointerleave',onLeave);
  renderer.domElement.addEventListener('dblclick',onDbl);
  (window as unknown as {__atlas3dHitsAt?:(x:number,y:number)=>unknown}).__atlas3dHitsAt=(x:number,y:number)=>{setRay({clientX:x,clientY:y} as PointerEvent);return pickIndexed(ray,nodes).slice(0,8).map(h=>{let c:T.Object3D|null=h.object,dev='';while(c){if(c.userData?.deviceId){dev=String(c.userData.deviceId);break;}c=c.parent;}return {name:h.object.name,dev,d:+h.distance.toFixed(3),vis:h.object.visible,hit:Boolean(h.object.userData?.portHit)};});}; // QA hook
  const unCtx=attach3dContext(renderer.domElement,'3d-bench',e=>{const h=pick(e);return {device:h.device||undefined,port:h.port};}); // v50: right-click → shared context menu
  const cw=wireCableFx(cfx,renderer.domElement,cam,()=>cableCb.current,()=>{demandRef.current.at=-1;});

  const lastCam=new Float32Array(16);let lastRender=-1e9,lastBlink=-1e9;const demand=demandRef.current;demand.at=-1;const kick=()=>{demand.at=-1;};
  const netHov=silhouetteGlow(DEVICE_HOVER,{strength:.5});scene.add(netHov.obj,benchSel.obj);let netHovId:string|undefined;
  setNetHover=(id?:string)=>{if(id===netHovId)return;netHovId=id;const a=id&&id!==cb.current.selected?appliances.get(id):undefined;if(netHov.set(a?.mesh))kick();};
  // v43 QA: screen points of lit, front-facing LEDs (status + port) so tests can hover one
  if(typeof window!=='undefined')(window as unknown as {__atlas3dLeds?:()=>{x:number;y:number;led:string}[]}).__atlas3dLeds=()=>{const out:{x:number;y:number;led:string}[]=[],r=renderer.domElement.getBoundingClientRect(),v=new T.Vector3();
   scene.traverse(o=>{const u=o.userData;if(!(u?.statusLed||u?.portLed)||!o.visible)return;o.getWorldPosition(v);v.project(cam);if(v.z>1||Math.abs(v.x)>1||Math.abs(v.y)>1)return;out.push({x:r.left+(v.x+1)/2*r.width,y:r.top+(1-v.y)/2*r.height,led:u.statusLed?`led:${u.statusLed}`:`port:${u.portLed.slot}`});});return out;};
  if(typeof window!=='undefined')(window as unknown as {__atlas3dBenchGlow?:object}).__atlas3dBenchGlow={selected:()=>benchSel.active,hovered:()=>netHov.active,kind:'silhouette'}; // QA hook
  for(const ev of ['pointermove','pointerdown','pointerup','wheel','keydown'])renderer.domElement.addEventListener(ev,kick,{passive:true});
  let raf=0;const perf=perfProbe('network',renderer,scene);
  const draw=(ts:number)=>{
   controls.mouseButtons.LEFT=cb.current.panMode?T.MOUSE.PAN:T.MOUSE.ROTATE;
   controls.touches.ONE=cb.current.panMode?T.TOUCH.PAN:T.TOUCH.ROTATE;
   controls.autoRotate=cb.current.spin&&!reduced.matches;
   controls.autoRotateSpeed=1.2;
   if(move){
    // camera glides use the shared motion spring (src/motion SPRING.gentle, critically damped) like the 2D views
    const el=(ts-move.t0)/1000,t=el>=GLIDE_S?1:Math.min(1,el/GLIDE_S),f=t>=1?1:springAt(SPRING.gentle,el);
    cam.position.lerpVectors(move.from,move.to,f);
    controls.target.lerpVectors(move.tFrom,move.tTo,f);
    if(t===1)move=null;
   }
   pulse.visible=ordered.length>0&&!reduced.matches;
   if(pulse.visible){
    const total=(ts/680)%ordered.length,seg=Math.floor(total),u=total-seg;
    (pulse.userData.place as (c:T.Curve<T.Vector3>,u:number)=>void)(ordered[seg],u);
   }
   const fxOn=overlay.tick(ts);const guideOn=guideRef.current?.tick(ts);
   // LED blink states update at most 15 times a second (fastest real activity blink ≈ 8 Hz), so idle scenes stay idle
   let blinkChanged=false;if(ts-lastBlink>=(demand.at>=0&&ts-demand.at<350?66:250)){lastBlink=ts; /* v36 (UX): idle scenes re-render for LED blinks at ≤4 Hz (15 Hz only while the user interacts) */const hs=new Set<T.Points>();for(const o of blinkers)if(!o.userData.batched&&!o.userData.rackBatched){const v=ledVisible(o,ts,reduced.matches);if(v!==o.visible){o.visible=v;blinkChanged=true;if(o.userData.haloPts)hs.add(o.userData.haloPts);}}for(const h of hs)syncHalos(h);}
   controls.update();cam.updateMatrixWorld();
   // Render on demand: only when the camera moved, something blinked or animates, or within 350 ms of any input or
   // content change (damped motion, hover reactions); otherwise one refresh a second.
   let camMoved=false;const e=cam.matrixWorld.elements;for(let i=0;i<16;i++)if(Math.abs(e[i]-lastCam[i])>1e-5){camMoved=true;break;}if(camMoved)lastCam.set(e);
   if(camMoved)demand.at=ts;
   if(deviceLod(appliances.values(),cam))demand.at=ts;
   {const ids=[...new Set([netHovId,cb.current.selected].filter(Boolean) as string[])];if(cfx.focus(ids,ids.map(i=>appliances.get(i)?.mesh).filter(Boolean) as T.Object3D[],cam,camMoved))demand.at=-1;} // v41: ghost emphasis / faceplate fades
   {const sa=cb.current.selected?appliances.get(cb.current.selected)?.mesh:undefined;if(sa!==benchSel.target&&benchSel.set(sa))demand.at=-1;if(sa&&netHovId===cb.current.selected&&netHov.set(undefined))demand.at=-1;}if(benchSel.tick(ts))demand.at=ts;if(cfx.tick(ts))demand.at=ts;
   {const ids=multiRef.current.filter(i=>i!==cb.current.selected),k=ids.join(',');if(k!==multiKey){multiKey=k;multiFx.set(ids.map(i=>appliances.get(i)?.mesh).filter(Boolean) as T.Object3D[],k);demand.at=-1;}}
   const tact=tactileTick(ts),animating=tact||Boolean(move)||(ordered.length>0&&!reduced.matches)||controls.autoRotate||fxOn||Boolean(guideOn);
   if(blinkChanged||animating||demand.at<0||ts-demand.at<350)/* v36.2 (UX): no idle heartbeat — renders only on camera / scene / blink / input changes */{if(demand.at<0)demand.at=ts;benchSel.sync();netHov.sync();cfx.sync();renderer.render(scene,cam);multiFx.sync();renderGlows(renderer,cam,[netHov,multiFx,benchSel,...cfx.glows]);lastRender=ts;perf.tick(ts);}
   raf=requestAnimationFrame(draw);
  };
  raf=requestAnimationFrame(draw);
  return()=>{perf.dispose();startupFitRevision++;
   unCtx();fly.dispose();unTour();unwake();boxSel.detach();renderer.domElement.removeEventListener('keydown',keyB);cw.detach();cfxRef.current=null;syncContent.current=null;overlayRef.current=null;unprobe();guide.dispose();guideRef.current=null;{const w=window as unknown as {__atlas3dFocus?:()=>unknown};if(w.__atlas3dFocus===focusProbe)delete w.__atlas3dFocus;}
   detachKeys();cancelAnimationFrame(raf);ro.disconnect();controls.dispose();disposeGroup(scene);renderer.dispose();renderer.domElement.remove();
  };
 },[]);
 useEffect(()=>{syncContent.current?.(board,highlight,selected);if(cfxRef.current){cfxRef.current.invalidate();cfxRef.current.select(selectedCable||undefined);cfxRef.current.checkPath(checkRef.current??null);demandRef.current.at=-1;}},[board,highlight,selected,cableColorMode,cable3d]);
 useEffect(()=>{if(cfxRef.current?.select(selectedCable||undefined))demandRef.current.at=-1;},[selectedCable]);
 useEffect(()=>{if(cableTrace){cfxRef.current?.trace();demandRef.current.at=-1;}},[cableTrace]);
 useEffect(()=>{if(cfxRef.current?.checkPath(checkPath??null))demandRef.current.at=-1;},[JSON.stringify(checkPath??null)]); // eslint-disable-line react-hooks/exhaustive-deps
 useGuideProps(guideRef,labels,exerciseFocus,ghostCable,xray);useEffect(()=>{guideRef.current?.setHeld(heldCable??null);},[heldCable?.a.device,heldCable?.a.port,heldCable?.type]);
 useEffect(()=>{overlayRef.current?.select(selPortRef.current);},[selectedPort?.device,selectedPort?.port]);

 return <div className="stage-fill">
  <div className="scene-subbar">
   <SceneHint title="Drag a device to move it · WASD walk, Q/E down/up, arrows orbit (Shift pans), +/− zoom, 1–6 views, F frames the selection, Home fits all · Double-click focuses; double-click again or Enter opens 360°" text="Drag orbit · Right-drag pan · Wheel zoom · WASD walk · F frame · Home fit"/>
   <div className="scroll-menu" role="group" aria-label="3D network camera">
    <button aria-pressed={boxMode} onClick={()=>setBoxMode(v=>!v)} disabled={fallback} title="Box select (Alt+B / ⌥B): drag a box on empty space — left→right selects what is fully inside, right→left what it touches; Shift adds, Alt/Ctrl subtracts (also works without Box mode while holding Shift / Alt / Ctrl)">{boxMode?'Box select (on)':'Box select'}</button>
    <button aria-pressed={panMode} onClick={()=>setPanMode(v=>!v)} disabled={fallback}>{panMode?'Pan mode (on)':'Pan mode'}</button>
    {/* the ViewCube covers iso / sides / top; this keeps the bench-framing presets (fit to the gear) in one small menu */}
    <select aria-label="Bench view" value="" onChange={e=>{const v=e.target.value as 'iso'|'front'|'left'|'right'|'rear'|'top';if(v)presetRef.current(v);}} disabled={fallback}>
     <option value="">View…</option><option value="front">Bench front</option><option value="rear">Rear</option><option value="left">Left side</option><option value="right">Right side</option><option value="top">Top map</option><option value="iso">3D Isometric</option>
    </select>
    {selected&&<button onClick={()=>presetRef.current('focus')} disabled={fallback}>Focus selected</button>}
    <button aria-pressed={spin} onClick={()=>setSpin(v=>!v)} disabled={fallback}>Orbit motion</button>
    <select aria-label="3D cables" title="How cables are drawn in 3D" value={cable3d} onChange={e=>setCable3dMode(e.target.value as Cable3dMode)} disabled={fallback}>{CABLE3D_MODES.map(o=><option key={o.mode} value={o.mode} title={o.hint}>Cables: {o.label}</option>)}</select>
   </div>
  </div>
  <div className="rack-webgl network-webgl" ref={ref}>{fallback&&<p>WebGL is unavailable. Use the 2D diagram to place and cable devices.</p>}</div>
 </div>;
}
