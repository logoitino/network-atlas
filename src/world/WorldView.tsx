/* World view: every network on the board drawn as a physical place — homes along a residential street,
   offices downtown, the ISP POP in the middle, data-center campuses at the edge — with semantic zoom:
   CITY (buildings + network enclosures + WAN fibre) → SITE (walls, rooms, racks, devices, conduit) → DEVICE (callout).
   SVG only, React state only. Labels are drawn in screen space so they stay readable at every zoom. */
import {Component,Suspense,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type PointerEvent as RPointerEvent,type ReactNode} from 'react';
import {boardGeneration,readWorldState,writeWorldState} from '../ui/surfaceState.ts';
import {SITE_KINDS,deviceUnits,type Board,type Device,type Site,type SiteKind,type SiteOpening,type SiteWallMaterial,type SiteZone,type SiteZoneKind} from '../board.ts';
import {deviceRole,roleStyle,ROLE_STYLE} from '../roles.ts';
import {hostAddressOf} from '../net/engine.ts';
import {deviceModelLabel} from '../references.ts';
import {MIN_K,MAX_K,PANEL,fitView,sitesBounds} from './viewMath.ts';
import {BANDS,WALL_DB,heatmap,rssiColor,rssiLabel,signalAt,siteInfra,siteWarnings,type Band,type Material,type SiteInfra,type WhatIf,type Wall} from './infra.ts';
import {PLACES} from '../places/specs.ts';
import {SITE_STYLE,ZONE_STYLE,addSite,connectSiteToIsp,freeSpot,siteCode,assignToSite,autoAssignSites,cityPlan,deleteSite,devicesIn,interSiteCables,layoutWorld,siteSummary,updateSite,zoneGroup,zonesOnFloor} from './sites.ts';
import {paper} from '../ui/theme.ts';
import {addFloorToSite,addOpening,addRoom,addSiteWall,attachFloorPlan,calibrateScale,compressFloorImage,copyFloorRooms,deleteOpening,deleteRoom,deleteSiteWall,feetToMeters,floorPlanBounds,removeFloorPlan,rotateFloorPlanImage,snapRect,snapUnit,stampVerticalCore,updateFloorPlan,updateRoom} from './floorplan.ts';
import {visibleOutsideDevices} from './siteFrames.ts';

export type Health='ok'|'warn'|'bad';
export type WorldViewProps={board:Board;onChange:(b:Board,msg:string)=>void;onOpenDevice:(id:string)=>void;onOpenSite:(siteId:string)=>void;selectedDevice?:string;health?:(siteId:string)=>Health;/** Top reasons behind the health colour (first 3 are shown in the dot tooltip and the site card). */healthDetail?:(siteId:string)=>string[];/** Start in the 3D city (lazy-loaded). */initial3D?:boolean;onModeChange?:(in3D:boolean)=>void;/** Pop out a field instrument (e.g., Cable certifier / OTDR) directly from World. */onOpenTool?:(toolId:string,cableId?:string)=>void;/** Open Connection Explainer for a WAN cable selected in 3D City. */onExplainCable?:(cableId:string)=>void;/** Switch to Network Builder inspecting a specific WAN cable. */onInspectCable?:(cableId:string)=>void};
type View={cx:number;cy:number;k:number};
type Rect={x:number;y:number;w:number;h:number};
type Drag={kind:'ap';id:string;sx:number;sy:number;moved:boolean}|{kind:'wall';x:number;y:number;x2:number;y2:number}|{kind:'fp-room';x:number;y:number;x2:number;y2:number}|{kind:'fp-wall';x:number;y:number;x2:number;y2:number}|{kind:'pan';sx:number;sy:number;v:View}|{kind:'site';id:string;sx:number;sy:number;orig:Rect;edge:string}|{kind:'device';id:string;sx:number;sy:number;x:number;y:number;moved:boolean};
type FpTool='select'|'room'|'door'|'elevator'|'stairs'|'riser'|'wall'|'scale'|'erase';

import World3DImpl from './World3D.tsx';
import {worldReturn} from './zoom.ts';
import {moveDeviceToSite} from './grouping.ts';
import {withViewTransition} from '../motion/viewTransition.ts';
// Imported statically: the offline single-file build cannot load split chunks.
const World3D=World3DImpl;
/** Keeps the world view alive if the 3D city fails (no WebGL, driver error). */
class Guard3D extends Component<{children:ReactNode;onFail:()=>void},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 componentDidCatch(){this.props.onFail();}
 render(){return this.state.failed?<div className="wv-loading">The 3D city could not start here; showing the 2D map.</div>:this.props.children;}
}
const HEALTH_COLOR:Record<Health,string>={ok:'#17a35f',warn:'#d97706',bad:'#dc2626'};
const reduced=()=>typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp=(v:number,a:number,b:number)=>Math.min(b,Math.max(a,v));

export {placeDevices} from './place.ts';
import {placeDevices} from './place.ts';
/** Remember the "Show unassigned devices" checkbox across World ↔ Builder hops within the session (off by default on load). */
let savedShowUnassigned=false;

export default function WorldView(p:WorldViewProps){
 const {board}=p,sites=board.sites??[];
 const wrap=useRef<HTMLDivElement>(null),stage=useRef<HTMLDivElement>(null),svg=useRef<SVGSVGElement>(null);
 const savedWorld=useRef(readWorldState());
 const [size,setSize]=useState({w:900,h:560,measured:false});
 const [view,setView]=useState<View>(()=>savedWorld.current?.touched?savedWorld.current.view:{cx:0,cy:0,k:0.1});
 const viewRef=useRef(view);viewRef.current=view;
 const anim=useRef(0);
 const [selSite,setSelSite]=useState<string|undefined>(()=>{const id=savedWorld.current?.selSite;return id&&sites.some(s=>s.id===id)?id:undefined;});
 const [focus,setFocus]=useState<string|undefined>(()=>{const id=savedWorld.current?.focus;return id&&sites.some(s=>s.id===id)?id:undefined;}); // site entered (floor selector + interior always on)
 const [floor,setFloor]=useState(()=>savedWorld.current?.floor??1);
 const [selDev,setSelDev]=useState<string|undefined>(p.selectedDevice);
 const [hoverZone,setHoverZone]=useState<string>();
 const [drag,setDrag]=useState<Drag>();
 const [preview,setPreview]=useState<{id:string;rect:Rect}|{dev:string;x:number;y:number}>();
 const [renaming,setRenaming]=useState<string>();
 const [query,setQuery]=useState(()=>savedWorld.current?.query??'');
 const [addKind,setAddKind]=useState<SiteKind>('home');
 const [mode3d,setMode3d]=useState(()=>Boolean(p.initial3D)||Boolean(worldReturn.get())); // back from the Builder: reopen the 3D city inside that building
 const [showUnassigned,setShowUnassignedState]=useState(()=>savedShowUnassigned);
 const setShowUnassigned=(v:boolean)=>{savedShowUnassigned=v;setShowUnassignedState(v);};
 const [toast,setToast]=useState('');
 const [hintDone,setHintDone]=useState(false);
 const [ov,setOv]=useState(()=>savedWorld.current?.ov??{wifi:false,cabling:false,power:false,whatif:false});
 const [band,setBand]=useState<Band>(()=>savedWorld.current?.band??'5');
 const [whatIf,setWhatIf]=useState<WhatIf>({});
 const [wallMat,setWallMat]=useState<Material|''>('');
 // Floor-Plan Studio state (per-floor compressed upload, 2-point scale, onion-skin, room/door/elevator/wall builder)
 const [fpOpen,setFpOpen]=useState(false);
 const [fpTool,setFpTool]=useState<FpTool>('select');
 const [fpSnap,setFpSnap]=useState(true);
 const [fpRoomKind,setFpRoomKind]=useState<SiteZoneKind>('office');
 const [fpRoomName,setFpRoomName]=useState('');
 const [fpOpenKind,setFpOpenKind]=useState<SiteOpening['kind']>('door');
 const [fpWallMat,setFpWallMat]=useState<SiteWallMaterial>('concrete');
 const [fpStackAll,setFpStackAll]=useState(true);
 const [fpOnion,setFpOnion]=useState(true);
 const [fpCalA,setFpCalA]=useState<{x:number;y:number}|null>(null);
 const [fpCalB,setFpCalB]=useState<{x:number;y:number}|null>(null);
 const [fpCalLen,setFpCalLen]=useState('10');
 const [fpCalUnit,setFpCalUnit]=useState<'m'|'ft'>('m');
 const fpFileRef=useRef<HTMLInputElement>(null);
 useEffect(()=>{p.onModeChange?.(mode3d);},[mode3d,p.onModeChange]);
 useEffect(()=>{if(p.selectedDevice)setSelDev(p.selectedDevice);},[p.selectedDevice]);

 useEffect(()=>{const el=stage.current;if(!el)return;const ro=new ResizeObserver(()=>{const r=el.getBoundingClientRect();if(r.width>0&&r.height>0)setSize({w:Math.max(320,r.width),h:Math.max(200,r.height),measured:true});});ro.observe(el);return ()=>ro.disconnect();},[mode3d]);
 const plan=useMemo(()=>cityPlan(board),[board]);
 const fitRect=useCallback((r:Rect,_margin=1,inset=0):View=>{void _margin;return fitView(r,size,inset);},[size]);
 const sitesRect=useMemo<Rect>(()=>sitesBounds(sites)??(plan.bounds.w>0?plan.bounds:{x:-500,y:-300,w:1000,h:600}),[sites,plan]);
 const outsideDevs=useMemo(()=>visibleOutsideDevices(board,showUnassigned),[board,showUnassigned]);
 const outsidePad=useMemo(()=>{if(!outsideDevs.length)return undefined;const cols=Math.min(8,Math.max(1,outsideDevs.length)),rows=Math.ceil(outsideDevs.length/cols),cell=44,padX=20,padY=34;
  return {x:sitesRect.x,y:sitesRect.y+sitesRect.h+46,w:Math.max(220,cols*cell+padX*2),h:rows*cell+padY+18,cols,cell,padX,padY};},[outsideDevs.length,sitesRect]);
 const allRect=useMemo<Rect>(()=>{if(!outsidePad)return sitesRect;const x0=Math.min(sitesRect.x,outsidePad.x),y0=Math.min(sitesRect.y,outsidePad.y),x1=Math.max(sitesRect.x+sitesRect.w,outsidePad.x+outsidePad.w),y1=Math.max(sitesRect.y+sitesRect.h,outsidePad.y+outsidePad.h);return {x:x0,y:y0,w:x1-x0,h:y1-y0};},[sitesRect,outsidePad]);
 const animateTo=useCallback((t:View)=>{cancelAnimationFrame(anim.current);const s=viewRef.current;
  if(reduced()){setView(t);return;}
  const t0=performance.now(),dur=520,lk0=Math.log(s.k),lk1=Math.log(t.k);
  const step=(now:number)=>{const u=Math.min(1,(now-t0)/dur),e=u<.5?4*u*u*u:1-Math.pow(-2*u+2,3)/2;
   setView({cx:s.cx+(t.cx-s.cx)*e,cy:s.cy+(t.cy-s.cy)*e,k:Math.exp(lk0+(lk1-lk0)*e)});if(u<1)anim.current=requestAnimationFrame(step);};
  anim.current=requestAnimationFrame(step);},[]);
 const fitted=useRef(Boolean(savedWorld.current?.touched));
 const touched=useRef(Boolean(savedWorld.current?.touched)),fitMode=useRef(!savedWorld.current?.touched);
 const gen=useRef(boardGeneration()).current;
 useLayoutEffect(()=>{writeWorldState({view:viewRef.current,touched:touched.current,selSite,focus,floor,query,ov,band},gen);},[view,selSite,focus,floor,query,ov,band,gen]);
 useEffect(()=>{if(size.measured&&(!fitted.current||fitMode.current)){fitted.current=true;cancelAnimationFrame(anim.current);setView(fitRect(allRect,1,(selSite||selDev)&&size.w>900&&!focus?PANEL:0));}},[size,allRect,fitRect]);// eslint-disable-line react-hooks/exhaustive-deps
 const prevCount=useRef(sites.length);useEffect(()=>{if(sites.length>prevCount.current&&!selSite&&fitted.current)animateTo(fitRect(allRect));prevCount.current=sites.length;},[sites.length]);// eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>()=>cancelAnimationFrame(anim.current),[]);

 const toScreen=(x:number,y:number)=>({x:(x-view.cx)*view.k+size.w/2,y:(y-view.cy)*view.k+size.h/2});
 const toWorld=useCallback((sx:number,sy:number)=>{const v=viewRef.current;return {x:(sx-size.w/2)/v.k+v.cx,y:(sy-size.h/2)/v.k+v.cy};},[size]);
 const local=(e:{clientX:number;clientY:number})=>{const r=svg.current!.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};};
 const zoomAt=useCallback((f:number,sx=size.w/2,sy=size.h/2)=>{touched.current=true;fitMode.current=false;cancelAnimationFrame(anim.current);setView(v=>{const k=clamp(v.k*f,MIN_K,MAX_K),wx=(sx-size.w/2)/v.k+v.cx,wy=(sy-size.h/2)/v.k+v.cy;return {k,cx:wx-(sx-size.w/2)/k,cy:wy-(sy-size.h/2)/k};});},[size]);
 useEffect(()=>{const el=svg.current;if(!el)return;const h=(e:WheelEvent)=>{e.preventDefault();const r=el.getBoundingClientRect();zoomAt(Math.exp(-e.deltaY*(e.ctrlKey?0.01:0.0015)),e.clientX-r.left,e.clientY-r.top);};el.addEventListener('wheel',h,{passive:false});return ()=>el.removeEventListener('wheel',h);},[zoomAt,mode3d]);

 const siteById=(id?:string)=>sites.find(s=>s.id===id);
 /** Select a site and keep it clear of the docked side panel. */
 const selectSite=(s:Site)=>{setSelDev(undefined);setSelSite(s.id);if(size.w<=900)return;const r=(s.x+s.w-view.cx)*view.k+size.w/2,l=(s.x-view.cx)*view.k+size.w/2,lim=size.w-PANEL-24;
  if(r>lim){const shift=Math.min(r-lim,Math.max(0,l-24));if(shift>4)animateTo({...view,cx:view.cx+shift/view.k});}};
 const screenW=(s:Site)=>s.w*view.k;
 const interior=(s:Site)=>focus===s.id||screenW(s)>520;
 const level:'City'|'Site'|'Device'=selDev&&view.k>1.6?'Device':sites.some(s=>interior(s)&&s.x+s.w>view.cx-size.w/2/view.k&&s.x<view.cx+size.w/2/view.k)?'Site':'City';
 const enter=(s:Site)=>{fitMode.current=false;if(focus!==s.id)setWhatIf({});setSelDev(undefined);setSelSite(s.id);setFocus(s.id);setFloor(1);animateTo(fitRect({x:s.x-20,y:s.y-40,w:s.w+40,h:s.h+(devicesIn(board,s.id).some(d=>!d.zone)?110:60)},1,size.w>900?PANEL:0));};
 const fitAll=()=>{fitMode.current=true;setFocus(undefined);animateTo(fitRect(allRect,1,(selSite||selDev)&&size.w>900?PANEL:0));};
 useEffect(()=>{if(sites.length)fitAll();},[sites.length]); // new site added → show the whole city
 const flash=(m:string)=>{setToast(m);setTimeout(()=>setToast(t=>t===m?'':t),2600);};
 const change=(b:Board,m:string)=>{p.onChange(b,m);flash(m);};

 // keyboard: +/−/0, arrows, Enter enters selected site, Escape goes up a level
 const onKey=(e:React.KeyboardEvent)=>{if((e.target as HTMLElement).tagName==='INPUT'||(e.target as HTMLElement).tagName==='SELECT')return;
  const pan=80/view.k;let used=true;
  switch(e.key){case '+':case '=':zoomAt(1.25);break;case '-':case '_':zoomAt(0.8);break;case '0':fitAll();break;
   case 'ArrowLeft':setView(v=>({...v,cx:v.cx-pan}));break;case 'ArrowRight':setView(v=>({...v,cx:v.cx+pan}));break;case 'ArrowUp':setView(v=>({...v,cy:v.cy-pan}));break;case 'ArrowDown':setView(v=>({...v,cy:v.cy+pan}));break;
   case 'Enter':{const s=siteById(selSite);if(s)enter(s);else used=false;break;}
   case 'Escape':if(selDev)setSelDev(undefined);else if(focus)fitAll();else setSelSite(undefined);break;
   case 'Delete':{const s=siteById(selSite);if(s&&!renaming){change(deleteSite(board,s.id),`Deleted site ${s.name} (its devices stay on the board, unassigned)`);setSelSite(undefined);}else used=false;break;}
   default:used=false;}
  if(used)e.preventDefault();};

 // Floor-Plan Studio helpers (snap doors to nearest room wall edge, handle compressed per-floor upload & 2-click scale)
 const openFloorStudio=(s:Site,fl=1)=>{enter(s);setFloor(Math.max(1,Math.min(s.floors??1,fl)));setFpOpen(true);setFpTool('select');setFpCalA(null);setFpCalB(null);};
 const handleFloorUpload=async(file:File)=>{const s=focused??selected;if(!s)return;
  try{const img=await compressFloorImage(file);
   const existing=s.floorPlans?.find(x=>x.floor===1);
   const pxPerUnit=existing?.pxPerUnit??Math.max(0.5,img.widthPx/Math.max(80,s.w-20));
   const nb=attachFloorPlan(board,s.id,floor,{dataUrl:img.dataUrl,widthPx:img.widthPx,heightPx:img.heightPx,pxPerUnit,offsetX:existing?.offsetX??10,offsetY:existing?.offsetY??10,label:floor===1?'Ground':`Floor ${floor}`});
   change(nb,`Uploaded Floor ${floor} plan (${Math.round(img.dataUrl.length/1024)} KB compressed) onto ${s.name}`);
  }catch(e){flash((e as Error).message||'Could not upload floor plan.');}};
 const placeDoorAt=(s:Site,wx:number,wy:number)=>{
  const rx=wx-s.x,ry=wy-s.y,zs=zonesOnFloor(s,floor).filter(z=>z.kind!=='yard');
  let best:{z:SiteZone;edge:'n'|'s'|'e'|'w';x:number;y:number;d:number}|undefined;
  for(const z of zs){
   const cands:[('n'|'s'|'e'|'w'),number,number,number][]=[
    ['n',clamp(rx,z.x+4,z.x+z.w-4),z.y,Math.abs(ry-z.y)+(rx<z.x-6||rx>z.x+z.w+6?999:0)],
    ['s',clamp(rx,z.x+4,z.x+z.w-4),z.y+z.h,Math.abs(ry-(z.y+z.h))+(rx<z.x-6||rx>z.x+z.w+6?999:0)],
    ['w',z.x,clamp(ry,z.y+4,z.y+z.h-4),Math.abs(rx-z.x)+(ry<z.y-6||ry>z.y+z.h+6?999:0)],
    ['e',z.x+z.w,clamp(ry,z.y+4,z.y+z.h-4),Math.abs(rx-(z.x+z.w))+(ry<z.y-6||ry>z.y+z.h+6?999:0)],
   ];
   for(const [edge,x,y,d] of cands)if(!best||d<best.d)best={z,edge,x,y,d};
  }
  if(!best||best.d>30){flash('Click near a room wall edge to place a door or window.');return;}
  const widthM=fpOpenKind==='double-door'?1.8:fpOpenKind==='window'?1.4:1.0;
  const r=addOpening(board,s.id,{floor,kind:fpOpenKind,edge:best.edge,x:best.x,y:best.y,widthM,zoneId:best.z.id});
  change(r.board,`Placed ${fpOpenKind} on ${best.z.name} (${best.edge.toUpperCase()} wall)`);
 };
 const eraseAt=(s:Site,wx:number,wy:number)=>{
  const rx=wx-s.x,ry=wy-s.y;
  const op=(s.openings??[]).find(o=>o.floor===floor&&Math.hypot(o.x-rx,o.y-ry)<12);
  if(op){change(deleteOpening(board,s.id,op.id),`Removed ${op.kind}`);return;}
  const wl=(s.walls??[]).find(w=>{if(w.floor!==floor)return false;const dx=w.x2-w.x1,dy=w.y2-w.y1,l2=dx*dx+dy*dy||1,t=clamp(((rx-w.x1)*dx+(ry-w.y1)*dy)/l2,0,1);return Math.hypot(rx-(w.x1+t*dx),ry-(w.y1+t*dy))<8;});
  if(wl){change(deleteSiteWall(board,s.id,wl.id),'Removed wall');return;}
  const z=[...zonesOnFloor(s,floor)].reverse().find(z=>rx>=z.x&&rx<=z.x+z.w&&ry>=z.y&&ry<=z.y+z.h);
  if(z){change(deleteRoom(board,s.id,z.id),`Removed ${z.name}`);return;}
  flash('Click a room, door, or wall on this floor to delete it.');
 };

 // pointer interaction
 const onBgDown=(e:RPointerEvent)=>{if(e.button!==0)return;touched.current=true;fitMode.current=false;
  if(fpOpen&&focused&&fpTool!=='select'){
   const w=toWorld(local(e).x,local(e).y);
   if(fpTool==='door'){placeDoorAt(focused,w.x,w.y);return;}
   if(fpTool==='erase'){eraseAt(focused,w.x,w.y);return;}
   if(fpTool==='scale'){if(!fpCalA||fpCalB){setFpCalA(w);setFpCalB(null);flash('Now click the second point of your reference measurement.');}else{setFpCalB(w);flash('Enter the real distance in the Floor plan panel and click Apply scale.');}return;}
   if(fpTool==='elevator'||fpTool==='stairs'||fpTool==='riser'){
    const def=fpTool==='elevator'?{w:28,h:28,name:'Elevator'}:fpTool==='stairs'?{w:28,h:44,name:'Stairs'}:{w:18,h:18,name:'IDF Riser'};
    const sx=fpSnap?snapUnit(w.x-focused.x-def.w/2):w.x-focused.x-def.w/2,sy=fpSnap?snapUnit(w.y-focused.y-def.h/2):w.y-focused.y-def.h/2;
    const nb=stampVerticalCore(board,focused.id,{kind:fpTool,name:fpRoomName.trim()||def.name,x:sx,y:sy,w:def.w,h:def.h,floor},fpStackAll);
    change(nb,`Stamped ${def.name}${fpStackAll&&(focused.floors??1)>1?` across all ${focused.floors} floors`:` on Floor ${floor}`}`);return;
   }
   (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
   setDrag({kind:fpTool==='wall'?'fp-wall':'fp-room',x:w.x,y:w.y,x2:w.x,y2:w.y});return;
  }
  if(ov.whatif&&wallMat&&focused){const w=toWorld(local(e).x,local(e).y);(e.currentTarget as Element).setPointerCapture?.(e.pointerId);setDrag({kind:'wall',x:w.x,y:w.y,x2:w.x,y2:w.y});return;}
  (e.currentTarget as Element).setPointerCapture?.(e.pointerId);setDrag({kind:'pan',sx:e.clientX,sy:e.clientY,v:view});};
 const onMove=(e:RPointerEvent)=>{if(!drag)return;
  if(drag.kind==='wall'||drag.kind==='fp-wall'){const w=toWorld(local(e).x,local(e).y);const horiz=Math.abs(w.x-drag.x)>=Math.abs(w.y-drag.y);setDrag({...drag,x2:horiz?w.x:drag.x,y2:horiz?drag.y:w.y});return;}
  if(drag.kind==='fp-room'){const w=toWorld(local(e).x,local(e).y);setDrag({...drag,x2:w.x,y2:w.y});return;}
  if(drag.kind==='ap'){const w=toWorld(local(e).x,local(e).y);setWhatIf(o=>({...o,moveAp:{...o.moveAp,[drag.id]:{x:w.x,y:w.y}}}));if(!drag.moved)setDrag({...drag,moved:true});return;}
  const dx=e.clientX-drag.sx,dy=e.clientY-drag.sy;
  if(drag.kind==='pan'){if(Math.abs(dx)+Math.abs(dy)>3)fitMode.current=false;cancelAnimationFrame(anim.current);setView({...drag.v,cx:drag.v.cx-dx/drag.v.k,cy:drag.v.cy-dy/drag.v.k});}
  else if(drag.kind==='site'){const o=drag.orig,wx=dx/view.k,wy=dy/view.k,r={...o};
   if(drag.edge==='move'){r.x=o.x+wx;r.y=o.y+wy;}else{if(drag.edge.includes('e'))r.w=Math.max(80,o.w+wx);if(drag.edge.includes('s'))r.h=Math.max(60,o.h+wy);if(drag.edge.includes('w')){r.x=o.x+Math.min(wx,o.w-80);r.w=o.w-Math.min(wx,o.w-80);}if(drag.edge.includes('n')){r.y=o.y+Math.min(wy,o.h-60);r.h=o.h-Math.min(wy,o.h-60);}}
   setPreview({id:drag.id,rect:r});}
  else if(drag.kind==='device'){if(Math.hypot(dx,dy)>4){const w=toWorld(local(e).x,local(e).y);setPreview({dev:drag.id,x:w.x,y:w.y});setDrag({...drag,moved:true});const hit=hitZone(w.x,w.y);setHoverZone(hit?.zone?.id);}}};
 const hitZone=(x:number,y:number):{site:Site;zone?:SiteZone}|undefined=>{for(const s of [...sites].reverse()){if(x<s.x||y<s.y||x>s.x+s.w||y>s.y+s.h)continue;const fl=focus===s.id?floor:1;const z=zonesOnFloor(s,fl).find(z=>x>=s.x+z.x&&x<=s.x+z.x+z.w&&y>=s.y+z.y&&y<=s.y+z.y+z.h);return {site:s,zone:z};}};
 const onUp=()=>{if(drag?.kind==='wall'){if(Math.hypot(drag.x2-drag.x,drag.y2-drag.y)>8&&wallMat){const wall:Wall={x1:drag.x,y1:drag.y,x2:drag.x2,y2:drag.y2,floor,material:wallMat,added:true};setWhatIf(o=>({...o,walls:[...(o.walls??[]),wall]}));flash(`What if: added a ${wallMat} wall (−${WALL_DB[wallMat]} dB)`);}setDrag(undefined);return;}
  if(drag?.kind==='fp-wall'&&focused){if(Math.hypot(drag.x2-drag.x,drag.y2-drag.y)>6){const x1=fpSnap?snapUnit(drag.x-focused.x):drag.x-focused.x,y1=fpSnap?snapUnit(drag.y-focused.y):drag.y-focused.y,x2=fpSnap?snapUnit(drag.x2-focused.x):drag.x2-focused.x,y2=fpSnap?snapUnit(drag.y2-focused.y):drag.y2-focused.y;if(Math.hypot(x2-x1,y2-y1)>3){const r=addSiteWall(board,focused.id,{floor,x1,y1,x2,y2,material:fpWallMat});change(r.board,`Added ${fpWallMat} wall on Floor ${floor}`);}}setDrag(undefined);return;}
  if(drag?.kind==='fp-room'&&focused){const rw=Math.abs(drag.x2-drag.x),rh=Math.abs(drag.y2-drag.y);if(rw>=8&&rh>=8){const nm=fpRoomName.trim()||`${ZONE_STYLE[fpRoomKind].label} ${zonesOnFloor(focused,floor).filter(z=>z.kind===fpRoomKind).length+1}`;const raw={x:Math.min(drag.x,drag.x2)-focused.x,y:Math.min(drag.y,drag.y2)-focused.y,w:rw,h:rh};const box=fpSnap?snapRect(raw):raw;const r=addRoom(board,focused.id,{name:nm,kind:fpRoomKind,...box,floor});change(r.board,`Added ${r.zone.name} on Floor ${floor}`);}setDrag(undefined);return;}
  if(drag?.kind==='ap'){setDrag(undefined);return;}
  if(drag?.kind==='site'&&preview&&'rect' in preview){const s=siteById(drag.id)!,r=preview.rect;
   if(Math.abs(r.x-s.x)>0.5||Math.abs(r.y-s.y)>0.5||Math.abs(r.w-s.w)>0.5||Math.abs(r.h-s.h)>0.5){
    const sx=r.w/s.w,sy=r.h/s.h,zones=drag.edge==='move'?s.zones:s.zones?.map(z=>({...z,x:Math.round(z.x*sx*10)/10,y:Math.round(z.y*sy*10)/10,w:Math.round(z.w*sx*10)/10,h:Math.round(z.h*sy*10)/10}));
    const openings=drag.edge==='move'?s.openings:s.openings?.map(o=>({...o,x:Math.round(o.x*sx*10)/10,y:Math.round(o.y*sy*10)/10}));
    const walls=drag.edge==='move'?s.walls:s.walls?.map(w=>({...w,x1:Math.round(w.x1*sx*10)/10,y1:Math.round(w.y1*sy*10)/10,x2:Math.round(w.x2*sx*10)/10,y2:Math.round(w.y2*sy*10)/10}));
    change(updateSite(board,s.id,{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.w),h:Math.round(r.h),...(zones?{zones}:{}),...(openings?{openings}:{}),...(walls?{walls}:{})}),drag.edge==='move'?`Moved ${s.name}`:`Resized ${s.name} to ${(r.w/10).toFixed(0)} × ${(r.h/10).toFixed(0)} m`);}}
  if(drag?.kind==='device'&&drag.moved&&preview&&'dev' in preview){const hit=hitZone(preview.x,preview.y),d=board.devices.find(x=>x.id===drag.id);
   if(hit&&d){if(hit.zone){change(assignToSite(board,[d.id],hit.site.id,hit.zone.id),`${d.name} → ${hit.site.name} · ${hit.zone.name}`);}
    else{const r=moveDeviceToSite(board,d.id,hit.site.id);change(r.board,r.message||`${d.name} → ${hit.site.name}`);}}}
  setDrag(undefined);setPreview(undefined);setHoverZone(undefined);};

 const addNew=(kind:SiteKind=addKind)=>{fitMode.current=false;const c=toWorld((size.w-(selSite?PANEL:0))/2,size.h/2);const st=SITE_STYLE[kind];const n=sites.filter(x=>x.kind===kind).length+1;
  const tpl=SITE_STYLE[kind].size,spot=freeSpot(board,tpl.w,tpl.h,{x:Math.round(c.x-tpl.w/2),y:Math.round(c.y-tpl.h/2)});
  const r=addSite(board,kind,{x:spot.x,y:spot.y,name:`${st.label} ${n}`});const s=r.site;
  change(r.board,`Added ${st.label} “${s.name}”`);setSelSite(s.id);animateTo(fitRect({x:s.x-s.w,y:s.y-s.h,w:s.w*3,h:s.h*3},1,size.w>900?PANEL:0));};
 const matches=query.trim()?sites.filter(s=>(s.name+' '+SITE_STYLE[s.kind].label+' '+(s.address??'')).toLowerCase().includes(query.trim().toLowerCase())):[];

 const selected=siteById(selSite),focused=siteById(focus);
 const infra=useMemo<SiteInfra|undefined>(()=>{if(!focused)return;const fl=Math.max(1,focused.floors??1),pos=new Map<string,{x:number;y:number}>();
  for(let f=1;f<=fl;f++){const pl=placeDevices(board,focused,f);for(const [id,q] of pl.dev)if(!pl.hidden.has(id)&&!pos.has(id))pos.set(id,q);}
  return siteInfra(board,focused,whatIf,id=>pos.get(id));},[board,focused,whatIf]);
 const heat=useMemo(()=>infra&&focused&&ov.wifi?heatmap(focused,infra.aps,band,floor,infra.walls):undefined,[infra,focused,ov.wifi,band,floor]);
 const wan=useMemo(()=>{const m=new Map<string,{a:string;b:string;n:number;fibre:boolean}>();for(const x of interSiteCables(board)){const k=[x.from,x.to].sort().join('|');const e=m.get(k)??{a:x.from,b:x.to,n:0,fibre:false};e.n++;e.fibre||=x.cable.media==='fiber';m.set(k,e);}return [...m.values()];},[board]);
 const infraWarn=useMemo(()=>{const m=new Map<string,string[]>();for(const x of sites)m.set(x.id,siteWarnings(board,x.id));return m;},[board,sites]);
 /** Health shown to the user: the caller's colour, but never 'ok' while infrastructure findings exist. */
 const healthOf=(id:string):Health|undefined=>{const h=p.health?.(id),w=infraWarn.get(id)?.length??0;return h==='bad'?'bad':w&&(h==='ok'||!h)?'warn':h;};
 const reasonsOf=(id:string)=>[...(p.healthDetail?.(id)??[]),...(infraWarn.get(id)??[])];
 const counts=useMemo(()=>{const m=new Map<string,number>();for(const d of board.devices)if(d.site)m.set(d.site,(m.get(d.site)??0)+1);return m;},[board]);
 const unassigned=board.devices.filter(d=>!d.site||!sites.some(s=>s.id===d.site)).length;

 const vis=(r:Rect)=>{const x0=view.cx-size.w/2/view.k,y0=view.cy-size.h/2/view.k;return r.x+r.w>x0&&r.x<x0+size.w/view.k&&r.y+r.h>y0&&r.y<y0+size.h/view.k;};
 const px=1/view.k; // one screen pixel in world units

 const labels:ReactNode[]=[],taken:Rect[]=[];
 const order=[...sites].sort((a,b)=>(b.id===selSite?1e12:b.w*b.h)-(a.id===selSite?1e12:a.w*a.h));
 const siteLayers=order.map(s0=>{
  const s=preview&&'rect' in preview&&preview.id===s0.id?{...s0,...preview.rect}:s0;
  if(!vis({x:s.x-60,y:s.y-60,w:s.w+120,h:s.h+160}))return null;
  const st=SITE_STYLE[s.kind],color=s.color??st.color,inside=interior(s),isSel=selSite===s.id;
  const hl=healthOf(s.id),fl=focus===s.id?floor:1;
  const tl=toScreen(s.x,s.y);
  const fullW=Math.min(260,Math.max(90,s.name.length*7+58)),sw=s.w*view.k,code=siteCode(s),shortW=code.length*8+48;
  const hit=(r:Rect)=>taken.some(t=>r.x<t.x+t.w+4&&t.x<r.x+r.w+4&&r.y<t.y+t.h+2&&t.y<r.y+r.h+2);
  // constant-size label: full name above the enclosure (or one lane up with a leader); in crowded blocks a short code
  const tryAt=(w:number,lanes:number[])=>{for(const dy of lanes)for(const dx of [0,-(w+16)/2+sw/2,-(w+16)+sw]){const c={x:tl.x+dx,y:Math.max(tl.y-8-dy,24)};if(!hit({x:c.x,y:c.y-18,w:w+16,h:22}))return c;}};
  let lw=fullW,short=false,pos=tryAt(fullW,isSel?[0,26,52,78]:[0,26]);
  if(isSel&&!pos)pos={x:tl.x,y:Math.max(tl.y-8,24)};
  if(!pos){short=true;lw=shortW;pos=tryAt(shortW,[0,22,44]);}
  if(!pos){// dense block: the short code sits on the building itself (still constant size, never hidden)
   let c=toScreen(s.x+s.w/2,s.y+s.h/2);{const cw=code.length*8+16,box=(q:{x:number;y:number})=>({x:q.x-cw/2,y:q.y-9,w:cw,h:16});for(const dy of [0,-14,14,-28,28])if(!hit(box({x:c.x,y:c.y+dy}))){c={x:c.x,y:c.y+dy};break;}taken.push(box(c));}
   labels.push(<g key={'l'+s.id} className="wv-site-label on-site" transform={`translate(${c.x},${c.y})`} onPointerDown={e=>{e.stopPropagation();selectSite(s0);}} onDoubleClick={e=>{e.stopPropagation();enter(s0);}}><title>{`${s.name} · ${st.label} · ${counts.get(s.id)??0} devices`}</title><text textAnchor="middle" y={4} className="wv-label-code">{code}</text><circle cx={code.length*3.6+7} cy={-4} r={3.5} fill={hl?HEALTH_COLOR[hl]:'#b6c2c8'} stroke="#fff"/></g>);
  }
  if(pos){
  const ly=pos.y,lx=pos.x,lifted=ly<tl.y-12||lx!==tl.x;taken.push({x:lx,y:ly-18,w:lw+16,h:22});
  {const mode='full' as const;
  const W=lw;const wanless=s.kind!=='isp'&&!wan.some(l=>l.a===s.id||l.b===s.id);
  if(lifted)labels.push(<line key={'k'+s.id} x1={lx+14} y1={ly+3} x2={tl.x+Math.min(14,sw/2)} y2={tl.y-2} stroke={color} strokeWidth={1.2} strokeDasharray="3 2" pointerEvents="none"/>);
  labels.push(<g key={'l'+s.id} className={`wv-site-label${wanless?' wanless':''}`} transform={`translate(${lx},${ly})`} onPointerDown={e=>{e.stopPropagation();selectSite(s0);if(e.button===0)setDrag({kind:'site',id:s.id,sx:e.clientX,sy:e.clientY,orig:{x:s0.x,y:s0.y,w:s0.w,h:s0.h},edge:'move'});}} onDoubleClick={e=>{e.stopPropagation();enter(s0);}}>
   <title>{`${s.name} · ${st.label} · ${counts.get(s.id)??0} devices${wanless?' · no WAN uplink':''}`}</title>
   <rect x={0} y={-17} rx={9} width={W} height={20} fill="#fff" stroke={color} strokeWidth={isSel?2:1}/>
   <path d={st.icon} transform="translate(5,-15) scale(0.66)" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"/>
   {mode==='full'&&<><text x={24} y={-3} className="wv-label-name">{short?code:s.name.length>24?s.name.slice(0,23)+'…':s.name}</text>
   <text x={lw-8} y={-3} textAnchor="end" className="wv-label-count">{counts.get(s.id)??0}</text></>}
   <circle cx={W+8} cy={-7} r={5} fill={hl?HEALTH_COLOR[hl]:'#b6c2c8'} stroke="#fff" strokeWidth={1.5}><title>{(hl?`Health: ${hl==='ok'?'healthy':hl==='warn'?'warnings':'problems'}`:'Health unknown')+(reasonsOf(s.id).length?'\n• '+reasonsOf(s.id).slice(0,3).join('\n• '):'')}</title></circle>
  </g>);}}
  if(inside)labels.push(...interiorLabels(board,s,fl,view.k,selDev,toScreen));
  return <g key={s.id} className={`wv-site${isSel?' sel':''}`} onPointerDown={e=>{if(e.button!==0)return;e.stopPropagation();if((fpOpen&&fpTool!=='select'&&focus===s.id)||(ov.whatif&&wallMat&&focus===s.id)){onBgDown(e);return;}selectSite(s0);setDrag({kind:'pan',sx:e.clientX,sy:e.clientY,v:view});}} onDoubleClick={e=>{e.stopPropagation();enter(s0);}}>
   {inside?<SiteInterior board={board} site={s} floor={fl} px={px} sel={selDev} hoverZone={hoverZone} onionSkin={fpOpen&&fpOnion&&focus===s.id&&fl>1} drag={preview&&'dev' in preview?preview:undefined}
     onDevDown={(id,e)=>{e.stopPropagation();if(e.button!==0)return;if(fpOpen&&fpTool!=='select'&&focus===s.id){onBgDown(e);return;}if(ov.whatif&&infra?.aps.some(a=>a.id===id)){(svg.current as Element|null)?.setPointerCapture?.(e.pointerId);setDrag({kind:'ap',id,sx:e.clientX,sy:e.clientY,moved:false});return;}setSelDev(id);setSelSite(s.id);const w=toWorld(local(e).x,local(e).y);setDrag({kind:'device',id,sx:e.clientX,sy:e.clientY,x:w.x,y:w.y,moved:false});}}
/>
    :<BuildingArt site={s} px={px}/>}
   {inside&&focus===s.id&&infra&&<InfraLayer infra={infra} site={s} floor={fl} px={px} k={view.k} ov={ov} band={band} heat={heat} whatIfMoves={whatIf.moveAp} onApDown={(id,e)=>{e.stopPropagation();if(!ov.whatif)return;setDrag({kind:'ap',id,sx:e.clientX,sy:e.clientY,moved:false});}}/>}
   {(drag?.kind==='wall'||drag?.kind==='fp-wall')&&focus===s.id&&<line x1={drag.x} y1={drag.y} x2={drag.x2} y2={drag.y2} stroke="#7c3aed" strokeWidth={4*px} strokeLinecap="round" strokeDasharray={`${8*px} ${4*px}`}/>}
   {drag?.kind==='fp-room'&&focus===s.id&&<rect x={Math.min(drag.x,drag.x2)} y={Math.min(drag.y,drag.y2)} width={Math.abs(drag.x2-drag.x)} height={Math.abs(drag.y2-drag.y)} fill="rgba(23,163,95,.16)" stroke="#17a35f" strokeWidth={2*px} strokeDasharray={`${6*px} ${4*px}`}/>}
   {fpOpen&&fpTool==='scale'&&focus===s.id&&fpCalA&&<g pointerEvents="none">
    <circle cx={fpCalA.x} cy={fpCalA.y} r={5*px} fill="#2563eb" stroke="#fff" strokeWidth={1.5*px}/>
    {fpCalB&&<><line x1={fpCalA.x} y1={fpCalA.y} x2={fpCalB.x} y2={fpCalB.y} stroke="#2563eb" strokeWidth={2.5*px} strokeDasharray={`${6*px} ${3*px}`}/><circle cx={fpCalB.x} cy={fpCalB.y} r={5*px} fill="#2563eb" stroke="#fff" strokeWidth={1.5*px}/></>}
   </g>}
   <rect className="wv-enclosure" x={s.x-12} y={s.y-12} width={s.w+24} height={s.h+24} rx={10} fill="none" stroke={color} strokeWidth={(isSel?3:2)*px} strokeDasharray={`${10*px} ${6*px}`}/>
   {isSel&&['nw','n','ne','e','se','s','sw','w'].map(h=>{const hx=s.x-12+(h.includes('e')?s.w+24:h.includes('w')?0:(s.w+24)/2),hy=s.y-12+(h.includes('s')?s.h+24:h.includes('n')?0:(s.h+24)/2);
    return <rect key={h} className={`wv-handle wv-h-${h}`} x={hx-5*px} y={hy-5*px} width={10*px} height={10*px} rx={2*px} onPointerDown={e=>{e.stopPropagation();(e.currentTarget as Element).setPointerCapture?.(e.pointerId);setDrag({kind:'site',id:s.id,sx:e.clientX,sy:e.clientY,orig:{x:s0.x,y:s0.y,w:s0.w,h:s0.h},edge:h});}}/>;})}
  </g>;
 });

 const dev=selDev?board.devices.find(d=>d.id===selDev):undefined;
 const devSite=dev?siteById(dev.site):undefined;
 const devPos=dev&&devSite?placeDevices(board,devSite,focus===devSite.id?floor:1).dev.get(dev.id):undefined;
 const devScreen=devPos?toScreen(devPos.x,devPos.y):undefined;
 const sum=selected?siteSummary(board,selected):undefined;
 const selWarn=useMemo(()=>selected?siteWarnings(board,selected.id).filter(w=>!/^No WAN uplink/.test(w)):[],[board,selected]);
 const floors=focused?.floors??1;

 if(mode3d)return <div className="world-view wv-3d" ref={wrap}>
  <div className="wv-toolbar"><div className="wv-seg"><button onClick={()=>withViewTransition(()=>setMode3d(false))}>2D map</button><button className="on" aria-pressed>3D city</button></div><span className="wv-level">{sites.length} site{sites.length===1?'':'s'} · scroll toward a building to see inside</span>
   <label className="wv-unassigned-toggle" title="Show devices that are not assigned to any building yet"><input type="checkbox" checked={showUnassigned} onChange={e=>setShowUnassigned(e.target.checked)}/><span>Show unassigned{unassigned?` (${unassigned})`:''}</span></label></div>
  <Guard3D onFail={()=>setTimeout(()=>setMode3d(false),1500)}><Suspense fallback={<div className="wv-loading">Loading 3D city…</div>}><World3D board={board} onChange={p.onChange} onOpenDevice={p.onOpenDevice} onOpenSite={p.onOpenSite} selectedDevice={selDev} health={p.health} healthDetail={p.healthDetail} showUnassigned={showUnassigned} onOpenTool={p.onOpenTool} onExplainCable={p.onExplainCable} onInspectCable={p.onInspectCable} onEditFloorPlan={(sid,fl)=>{const s=siteById(sid);setMode3d(false);if(s)setTimeout(()=>openFloorStudio(s,fl??1),40);}}/></Suspense></Guard3D>
 </div>;

 return <div className="world-view" ref={wrap} tabIndex={0} onKeyDown={onKey} aria-label="World view: networks as places">
  <div className="wv-toolbar" role="toolbar">
   <div className="wv-seg"><button className="on" aria-pressed>2D map</button><button onClick={()=>withViewTransition(()=>setMode3d(true))} title="3D city (orbit camera)">3D city</button></div>
   <span className={`wv-level lvl-${level.toLowerCase()}`} title="Level of detail follows the zoom">{level}</span>
   <div className="wv-group">
    <select aria-label="Add a site" className="wv-add" value="" onChange={e=>{const k=e.target.value as SiteKind;if(k){setAddKind(k);addNew(k);}}}><option value="">+ Add site…</option>{SITE_KINDS.map(k=><option key={k} value={k}>{SITE_STYLE[k].label}</option>)}</select>
   </div>
   {selected&&<div className="wv-group">
    {renaming===selected.id?<input autoFocus defaultValue={selected.name} aria-label="Site name" maxLength={60} onKeyDown={e=>{if(e.key==='Enter'){const v=(e.target as HTMLInputElement).value.trim();if(v&&v!==selected.name)change(updateSite(board,selected.id,{name:v}),`Renamed site to ${v}`);setRenaming(undefined);}if(e.key==='Escape')setRenaming(undefined);}} onBlur={e=>{const v=e.target.value.trim();if(v&&v!==selected.name)change(updateSite(board,selected.id,{name:v}),`Renamed site to ${v}`);setRenaming(undefined);}}/>
     :<button onClick={()=>setRenaming(selected.id)} title="Rename site">Rename</button>}
    <button onClick={()=>enter(selected)} title="Zoom into the building (double-click)">Enter</button>
    <button className={fpOpen&&focused?.id===selected.id?'on':''} aria-pressed={fpOpen&&focused?.id===selected.id} onClick={()=>{if(fpOpen&&focused?.id===selected.id){setFpOpen(false);setFpTool('select');}else openFloorStudio(selected,floor);}} title="Upload floor plans and build rooms, doors, elevators & multi-story floors">Floor plan</button>
    <button onClick={()=>p.onOpenSite(selected.id)} title="Open this site's workspace">{selected.kind==='datacenter'?'Data Center':'Network map'}</button>
    <button className="wv-danger" onClick={()=>{change(deleteSite(board,selected.id),`Deleted site ${selected.name} (its devices stay on the board, unassigned)`);setSelSite(undefined);setFocus(undefined);}} title="Delete site (devices are kept, unassigned)">Delete</button>
   </div>}
   <div className="wv-group wv-right">
    <label className="wv-unassigned-toggle" title="Show devices that are not assigned to any building yet"><input type="checkbox" checked={showUnassigned} onChange={e=>setShowUnassigned(e.target.checked)}/><span>Show unassigned{unassigned?` (${unassigned})`:''}</span></label>
    <div className="wv-search"><input type="search" placeholder="Search sites" aria-label="Search sites" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&matches[0]){enter(matches[0]);setQuery('');}}}/>
     {matches.length>0&&<ul className="wv-results">{matches.slice(0,8).map(s=><li key={s.id}><button onClick={()=>{enter(s);setQuery('');}}><i style={{background:s.color??SITE_STYLE[s.kind].color}}/>{s.name}<small>{SITE_STYLE[s.kind].label}</small></button></li>)}</ul>}</div>
    <button onClick={()=>{const b=autoAssignSites(board);change(b,`Auto-assigned devices into ${b.sites?.length??0} sites`);}} title="Infer sites from the topology (groups split at ISP/WAN nodes)" disabled={!unassigned} hidden={!sites.length}>Auto-assign{unassigned?` (${unassigned})`:''}</button>
    <button onClick={()=>{change(layoutWorld(board),'Laid out the city: homes on the residential street, offices downtown, ISP POP in the middle, data centers at the edge');setTimeout(fitAll,30);}} disabled={!sites.length}>Tidy city</button>
    <button className="wv-icon" onClick={()=>zoomAt(1/1.3)} aria-label="Zoom out" title="Zoom out (−)"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden><path d="M3 8h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg></button><button className="wv-icon" onClick={()=>zoomAt(1.3)} aria-label="Zoom in" title="Zoom in (+)"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden><path d="M3 8h10M8 3v10" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg></button><button onClick={fitAll} title="Fit all (0)">Fit all</button>
   </div>
  </div>
  <div className={`wv-stage${(selected||dev)?' with-panel':''}`} ref={stage}>
  <svg ref={svg} className={`wv-svg${drag?.kind==='pan'?' panning':''}${fpOpen&&fpTool==='erase'?' fp-erase':fpOpen&&fpTool!=='select'?' fp-draw':''}`} width={size.w} height={size.h} onPointerDown={onBgDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={onUp} onDoubleClick={e=>{const l=local(e),w=toWorld(l.x,l.y),h=hitZone(w.x,w.y);if(h)enter(h.site);else zoomAt(1.6,l.x,l.y);}}>
   <defs>
    <pattern id="wv-grass" width="24" height="24" patternUnits="userSpaceOnUse"><rect width="24" height="24" fill="#e4eedb"/><circle cx="6" cy="7" r="1" fill="#cfdfc2"/><circle cx="17" cy="16" r="1" fill="#cfdfc2"/></pattern>
    <pattern id="wv-water" width="40" height="16" patternUnits="userSpaceOnUse"><rect width="40" height="16" fill="#cfe5f2"/><path d="M0 8q10-5 20 0t20 0" fill="none" stroke="#b5d6ea" strokeWidth="1.5"/></pattern>
    <pattern id="wv-grid" width="600" height="600" patternUnits="userSpaceOnUse"><rect width="600" height="600" fill="#eeece4"/><path d="M150 0V600M300 0V600M450 0V600M0 150H600M0 300H600M0 450H600" stroke="#e4e1d7" strokeWidth="2" fill="none"/><path d="M0 0H600M0 0V600" stroke="#dcdad2" strokeWidth="28" fill="none"/><path d="M0 0H600M0 0V600" stroke="#fff" strokeWidth="2" strokeDasharray="20 20" fill="none" opacity=".7"/></pattern>
    <filter id="wv-shadow" x="-10%" y="-10%" width="130%" height="130%"><feDropShadow dx="0" dy="2" stdDeviation="2" floodColor="#14232b" floodOpacity=".18"/></filter>
   </defs>
   <rect className="wv-ground" width={size.w} height={size.h}/>
   <g transform={`translate(${size.w/2},${size.h/2}) scale(${view.k}) translate(${-view.cx},${-view.cy})`}>
    {/* terrain + street grid everywhere (it grows with the sites); the planned city sits on top */}
    <rect x={plan.bounds.x-20000} y={plan.bounds.y-20000} width={plan.bounds.w+40000} height={plan.bounds.h+40000} fill="url(#wv-grid)"/>
    {plan.roads.length>0&&<rect x={plan.bounds.x} y={plan.bounds.y} width={plan.bounds.w} height={plan.bounds.h} fill="#f3f1ea" rx={40} opacity={0.92}/>}
    {plan.blocks.map((b,i)=><rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} rx={30} fill={b.kind==='park'?'url(#wv-grass)':b.kind==='water'?'url(#wv-water)':'#ece9e0'}/>)}
    {plan.roads.map((r,i)=><g key={i}><line x1={r.x1} y1={r.y1} x2={r.x2} y2={r.y2} stroke={r.kind==='highway'?'#c9ccc9':'#d9dbd6'} strokeWidth={r.w} strokeLinecap="round"/>
     {view.k>0.06&&<line x1={r.x1} y1={r.y1} x2={r.x2} y2={r.y2} stroke="#fff" strokeWidth={Math.max(1.2*px,r.w*0.04)} strokeDasharray={`${r.w*0.4} ${r.w*0.4}`} opacity={.9}/>}</g>)}
    {wan.map(l=>{const a=siteById(l.a),b=siteById(l.b);if(!a||!b)return null;const ax=a.x+a.w/2,ay=a.y+a.h/2,bx=b.x+b.w/2,by=b.y+b.h/2,mx=(ax+bx)/2,my=(ay+by)/2-Math.hypot(bx-ax,by-ay)*0.12;
     return <g key={l.a+l.b} className="wv-wan"><path d={`M${ax} ${ay}Q${mx} ${my} ${bx} ${by}`} fill="none" stroke="#fff" strokeWidth={9*px} strokeLinecap="round"/><path d={`M${ax} ${ay}Q${mx} ${my} ${bx} ${by}`} fill="none" stroke={l.fibre?'#eab308':'#0369a1'} strokeWidth={4.5*px} strokeLinecap="round" strokeDasharray={l.fibre?undefined:`${10*px} ${6*px}`}><title>{`${a.name} ↔ ${b.name}: ${l.n} ${l.fibre?'fibre':'copper'} WAN link${l.n>1?'s':''}`}</title></path></g>;})}
    {siteLayers}
    {outsidePad&&<g className="wv-outside-pad" aria-label={`Unassigned devices (${outsideDevs.length})`}>
     <rect x={outsidePad.x} y={outsidePad.y} width={outsidePad.w} height={outsidePad.h} rx={10} fill="rgba(148,163,184,.14)" stroke="#64748b" strokeWidth={2*px} strokeDasharray={`${8*px} ${5*px}`}/>
     <text x={outsidePad.x+12} y={outsidePad.y+20} fontSize={Math.max(12,13*px)} fontWeight={700} fill="#475569">{`Outside any building · ${outsideDevs.length} device${outsideDevs.length===1?'':'s'} (drag onto a building)`}</text>
     {outsideDevs.map((od,idx)=>{const col=idx%outsidePad.cols,row=Math.floor(idx/outsidePad.cols);
      const q=preview&&'dev' in preview&&preview.dev===od.id?preview:{x:outsidePad.x+outsidePad.padX+(col+0.5)*outsidePad.cell,y:outsidePad.y+outsidePad.padY+(row+0.5)*outsidePad.cell};
      const rs=roleStyle(od,board),r=Math.min(12*px,14),isSel=od.id===selDev;
      return <g key={od.id} className={`wv-dev wv-outside-dev${isSel?' sel':''}`} transform={`translate(${q.x},${q.y})`} onPointerDown={e=>{e.stopPropagation();if(e.button!==0)return;setSelDev(od.id);const w=toWorld(local(e).x,local(e).y);setDrag({kind:'device',id:od.id,sx:e.clientX,sy:e.clientY,x:w.x,y:w.y,moved:false});}}>
       {isSel&&<circle r={r*1.6} fill="none" stroke="#17a35f" strokeWidth={2*px}/>}
       <rect x={-r} y={-r} width={2*r} height={2*r} rx={r*0.35} fill={rs.color} stroke="#fff" strokeWidth={1.5*px}/>
       <path d={rs.icon} transform={`translate(${-r*0.72},${-r*0.72}) scale(${r*1.44/24})`} fill="none" stroke={rs.ink} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"/>
       <title>{`${od.name} · ${rs.label} (unassigned — drag onto a building)`}</title>
      </g>;})}
    </g>}
    {preview&&'dev' in preview&&<circle cx={preview.x} cy={preview.y} r={12*px} fill="#17a35f" opacity={.5}/>}
   </g>
   <g className="wv-labels" pointerEvents="none">{labels.filter(l=>!(l as {key?:string}).key?.startsWith('l'))}</g>
   <g className="wv-labels-sites">{labels.filter(l=>(l as {key?:string}).key?.startsWith('l'))}</g>
   {wan.length>0&&view.k<0.5&&wan.map(l=>{const a=siteById(l.a),b=siteById(l.b);if(!a||!b)return null;const m=toScreen((a.x+a.w/2+b.x+b.w/2)/2,(a.y+a.h/2+b.y+b.h/2)/2-Math.hypot(b.x-a.x,b.y-a.y)*0.06);return l.n>1?<g key={'w'+l.a+l.b} transform={`translate(${m.x},${m.y})`} pointerEvents="none"><rect x={-11} y={-9} width={22} height={16} rx={8} fill="#fff" stroke="#eab308"/><text y={3} textAnchor="middle" className="wv-label-count">{l.n}</text></g>:null;})}
  </svg>
 {focused&&level!=='City'&&<div className="wv-overlays" role="group" aria-label="Overlays">
   {(['wifi','cabling','power','whatif'] as const).map(k=><button key={k} className={ov[k]?'on':''} aria-pressed={ov[k]} onClick={()=>setOv(o=>({...o,[k]:!o[k],...(k==='whatif'&&!o.whatif?{wifi:true}:{})}))}>{k==='wifi'?'Wi-Fi':k==='cabling'?'Cabling':k==='power'?'Power & PoE':'What if'}</button>)}
   {ov.wifi&&<span className="wv-band">{BANDS.map(b=><button key={b} className={band===b?'on':''} onClick={()=>setBand(b)}>{b} GHz</button>)}{heat&&<em title={`Share of the floor at ≥ ${heat.threshold} dBm (voice/video design target)`}>{heat.coveragePct}% ≥ {heat.threshold} dBm</em>}</span>}
   {ov.whatif&&<span className="wv-band"><select aria-label="Add a wall" value={wallMat} onChange={e=>setWallMat(e.target.value as Material|'')}><option value="">Drag APs to move them…</option>{(Object.keys(WALL_DB) as Material[]).map(m=><option key={m} value={m}>Draw a {m} wall (−{WALL_DB[m]} dB)</option>)}</select>{(whatIf.walls?.length||Object.keys(whatIf.moveAp??{}).length)?<button onClick={()=>setWhatIf({})}>Reset</button>:null}</span>}
   {infra&&infra.warnings.length>0&&(ov.cabling||ov.power||ov.wifi)&&<details className="wv-warn"><summary>{infra.warnings.length} finding{infra.warnings.length>1?'s':''}</summary><ul>{infra.warnings.slice(0,8).map((w,i)=><li key={i}>{w}</li>)}</ul></details>}
  </div>}
 {ov.power&&infra&&focused&&level!=='City'&&<div className="wv-power-dock" aria-label="Telecom room power">
   <b>{focused.kind==='home'?'Power':'Telecom rooms'}{floors>1?` · floor ${floor}`:''}</b>
   {focused.kind==='home'?infra.fixtures.filter(f=>f.kind==='ups').map(f=><p key={f.id}>{f.name}: {f.detail}</p>):
   infra.idfs.filter(i=>i.floor===floor).map((i,n)=>{const pct=i.budgetW?Math.min(1,i.poeW/i.budgetW):0;return <div key={i.zone} className={`wv-pcard${i.ok?'':' bad'}`}>
    <header><i>{n+1}</i>{i.name.replace(/^.* · /,'')}<small>{i.switches.length?i.switches.map(x=>x.name).join(', '):'patch only'}</small></header>
    <div className="wv-bar"><span style={{width:`${pct*100}%`,background:pct>0.9?'#dc2626':pct>0.7?'#d97706':'#17a35f'}}/></div>
    <dl><div><dt>PoE</dt><dd>{i.poeW} / {i.budgetW} W</dd></div><div><dt>UPS</dt><dd>{i.upsVA} VA · {i.runtimeMin} min</dd></div><div><dt>Heat</dt><dd className={i.heatBtuH>i.coolingBtuH?'bad':''}>{i.heatBtuH.toLocaleString()} / {i.coolingBtuH.toLocaleString()} BTU/h</dd></div></dl>
    {i.notes.filter(n=>!n.startsWith('No switch here')).map((n,j)=><p key={j} className="bad">{n}</p>)}
   </div>;})}
  </div>}
  {focused&&floors>1&&<div className="wv-floors" role="radiogroup" aria-label={`Floors of ${focused.name}`}>{Array.from({length:floors},(_,i)=>floors-i).map(f=><button key={f} role="radio" aria-checked={f===floor} className={f===floor?'on':''} onClick={()=>setFloor(f)}>{f===1?'G':f}</button>)}<small>Floor</small></div>}
  {selected&&sum&&!dev&&!fpOpen&&<aside className="wv-card" aria-label={`${selected.name} summary`}>
   <header><i style={{background:selected.color??SITE_STYLE[selected.kind].color}}/><div><b>{selected.name}</b><small>{SITE_STYLE[selected.kind].label}{selected.floors&&selected.floors>1?` · ${selected.floors} floors`:''} · {(selected.w/10).toFixed(0)} × {(selected.h/10).toFixed(0)} m</small></div></header>
   <dl><div><dt>Devices</dt><dd>{sum.devices}</dd></div><div><dt>Racks</dt><dd>{sum.racks}</dd></div><div><dt>Cables</dt><dd>{sum.cables}</dd></div><div><dt>WAN links</dt><dd>{sum.wanLinks}</dd></div></dl>
   {sum.subnets.length>0&&<p><b>Subnets</b> {sum.subnets.slice(0,4).join(', ')}{sum.subnets.length>4?` +${sum.subnets.length-4}`:''}</p>}
   {sum.vlans.length>0&&<p><b>VLANs</b> {sum.vlans.slice(0,10).join(', ')}{sum.vlans.length>10?' …':''}</p>}
   <div className="wv-roles">{Object.entries(sum.byRole).map(([r,n])=><span key={r} title={ROLE_STYLE[r as keyof typeof ROLE_STYLE].label}><i style={{background:ROLE_STYLE[r as keyof typeof ROLE_STYLE].color}}/>{n}</span>)}</div>
   {(()=>{const hl=healthOf(selected.id),why=p.healthDetail?.(selected.id)??[];return hl||why.length?<div className={`wv-health h-${hl??'none'}`}><b><i style={{background:hl?HEALTH_COLOR[hl]:'#b6c2c8'}}/>{hl==='bad'?'Problems':hl==='warn'?'Warnings':hl==='ok'?'Healthy':'Health'}</b>{why.length>0?<ul>{why.slice(0,3).map((w,i)=><li key={i}>{w}</li>)}</ul>:hl&&hl!=='ok'?<p className="wv-hint">{selWarn.length?'See the infrastructure findings below.':'No details reported for this site.'}</p>:null}</div>:null;})()}
   {selWarn.length>0&&<details className="wv-findings" open={selWarn.length<=3}><summary>{selWarn.length} infrastructure finding{selWarn.length>1?'s':''}</summary><ul>{selWarn.slice(0,6).map((w,i)=><li key={i}>{w}</li>)}</ul></details>}
   {selected.kind!=='isp'&&sum.wanLinks===0&&sum.devices>0&&<div className="wv-nowan"><span>No WAN uplink — this site cannot reach the internet or other sites.</span><button className="wv-primary" onClick={()=>{const r=connectSiteToIsp(board,selected.id);change(r.board,r.warnings[0]??`Connected ${selected.name} to the ISP`);}}>Connect to ISP</button></div>}
   {!sum.devices&&<p className="wv-hint">Empty site. Select devices in the network map and assign them here, drag a device icon onto a room, or use Auto-assign.</p>}
   <footer><button onClick={()=>enter(selected)}>Enter building</button><button onClick={()=>openFloorStudio(selected,floor)}>Floor plan</button><button className="wv-primary" onClick={()=>p.onOpenSite(selected.id)}>{selected.kind==='datacenter'?'Open in Data Center':'Open in Network Builder'}</button></footer>
  </aside>}
  {fpOpen&&focused&&!dev&&(()=>{const curFp=focused.floorPlans?.find(x=>x.floor===floor);const totalF=Math.max(1,focused.floors??1);const floorRooms=zonesOnFloor(focused,floor).filter(z=>z.kind!=='yard');const fpDim=curFp?floorPlanBounds(curFp):undefined;
   return <aside className="wv-card wv-fp-panel" aria-label={`Floor plan studio: ${focused.name}`}>
    <header><i style={{background:focused.color??SITE_STYLE[focused.kind].color}}/><div><b>Floor plan · {focused.name}</b><small>Floor {floor} of {totalF} · 2D &amp; 3D synced</small></div>
     <button type="button" className="wv-fp-x" aria-label="Close floor plan studio" onClick={()=>{setFpOpen(false);setFpTool('select');}}>×</button></header>
    <div className="wv-fp-sec">
     <div className="wv-fp-row"><b>Stories</b><div className="wv-fp-row-btns">{floor>1&&<button type="button" onClick={()=>{const r=copyFloorRooms(board,focused.id,1,floor);if(r.copied)change(r.board,`Copied ${r.copied} room${r.copied===1?'':'s'} from Floor 1 to Floor ${floor}`);else flash('No new Floor 1 rooms to copy.');}} title="Copy Floor 1 rooms and doors onto this floor (skips already-stacked shafts)">Copy F1 rooms</button>}<button type="button" onClick={()=>{const nb=addFloorToSite(board,focused.id);const nf=totalF+1;change(nb,`Added Floor ${nf} to ${focused.name}`);setFloor(nf);}}>+ Add floor</button></div></div>
     <div className="wv-fp-floors" role="radiogroup" aria-label="Building stories">{Array.from({length:totalF},(_,i)=>i+1).map(f=>{const hasImg=Boolean(focused.floorPlans?.some(q=>q.floor===f));
      return <button key={f} type="button" role="radio" aria-checked={f===floor} className={f===floor?'on':''} onClick={()=>{setFloor(f);setFpCalA(null);setFpCalB(null);}}>{f===1?'G':`F${f}`}{hasImg?' · ▣':''}</button>;})}</div>
     {floor>1&&<label className="wv-fp-check"><input type="checkbox" checked={fpOnion} onChange={e=>setFpOnion(e.target.checked)}/><span>Show Floor 1 outline &amp; shafts underneath (align floors)</span></label>}
    </div>
    <div className="wv-fp-sec">
     <div className="wv-fp-row"><b>Floor {floor} blueprint</b>
      <input ref={fpFileRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden aria-label="Upload floor plan image" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void handleFloorUpload(f);}}/>
      <button type="button" className="wv-primary" onClick={()=>fpFileRef.current?.click()}>{curFp?'Replace image':'Upload floor image'}</button></div>
     {curFp?<div className="wv-fp-imgopts">
      {fpDim&&<small className="wv-fp-dim">Calibrated size: {(fpDim.w/10).toFixed(1)} × {(fpDim.h/10).toFixed(1)} m ({Math.round(fpDim.w/3.048)} × {Math.round(fpDim.h/3.048)} ft)</small>}
      <label><span>Opacity {Math.round((curFp.opacity??0.65)*100)}%</span><input type="range" min={0.1} max={1} step={0.05} value={curFp.opacity??0.65} onChange={e=>change(updateFloorPlan(board,focused.id,floor,{opacity:Number(e.target.value)}),'Updated floor plan opacity')}/></label>
      <div className="wv-fp-nudge"><span>Align X / Y</span>
       <button type="button" onClick={()=>change(updateFloorPlan(board,focused.id,floor,{offsetX:(curFp.offsetX??0)-5}),'Shifted floor plan left')}>←</button>
       <button type="button" onClick={()=>change(updateFloorPlan(board,focused.id,floor,{offsetX:(curFp.offsetX??0)+5}),'Shifted floor plan right')}>→</button>
       <button type="button" onClick={()=>change(updateFloorPlan(board,focused.id,floor,{offsetY:(curFp.offsetY??0)-5}),'Shifted floor plan up')}>↑</button>
       <button type="button" onClick={()=>change(updateFloorPlan(board,focused.id,floor,{offsetY:(curFp.offsetY??0)+5}),'Shifted floor plan down')}>↓</button>
       <button type="button" onClick={()=>change(updateFloorPlan(board,focused.id,floor,{offsetX:Math.max(0,Math.round((focused.w-(fpDim?.w??0))/2)),offsetY:Math.max(0,Math.round((focused.h-(fpDim?.h??0))/2))}),'Centered floor plan')}>Center</button>
       <button type="button" onClick={async()=>{try{const rot=await rotateFloorPlanImage(curFp.dataUrl,90);const scaledPx=curFp.pxPerUnit*(rot.widthPx/Math.max(1,curFp.heightPx));change(attachFloorPlan(board,focused.id,floor,{dataUrl:rot.dataUrl,widthPx:rot.widthPx,heightPx:rot.heightPx,pxPerUnit:scaledPx,offsetX:curFp.offsetX??0,offsetY:curFp.offsetY??0,opacity:curFp.opacity??0.65,visible:curFp.visible!==false,label:curFp.label}),`Rotated Floor ${floor} blueprint 90°`);}catch(err){flash((err as Error).message||'Could not rotate blueprint.');}}} title="Rotate uploaded floor plan 90° clockwise">Rotate 90° ↻</button>
       <button type="button" onClick={()=>change(updateFloorPlan(board,focused.id,floor,{visible:curFp.visible===false}),curFp.visible===false?'Shown floor plan':'Hidden floor plan')}>{curFp.visible===false?'Show':'Hide'}</button>
       <button type="button" className="wv-danger" onClick={()=>change(removeFloorPlan(board,focused.id,floor),`Removed Floor ${floor} blueprint`)}>Remove</button></div>
      <div className="wv-fp-scale">
       <button type="button" className={fpTool==='scale'?'on':''} onClick={()=>{setFpTool(t=>t==='scale'?'select':'scale');setFpCalA(null);setFpCalB(null);}}>{fpTool==='scale'?'Picking 2 points…':'2-click calibrate scale'}</button>
       {fpCalA&&fpCalB&&<div className="wv-fp-calrow">
        <input type="number" min="0.1" step="0.1" aria-label="Reference distance" value={fpCalLen} onChange={e=>setFpCalLen(e.target.value)}/>
        <select aria-label="Scale unit" value={fpCalUnit} onChange={e=>setFpCalUnit(e.target.value as 'm'|'ft')}><option value="m">m</option><option value="ft">ft</option></select>
        <button type="button" className="wv-primary" onClick={()=>{const v=Number(fpCalLen);const m=fpCalUnit==='ft'?feetToMeters(v):v;const worldSpan=Math.hypot(fpCalB.x-fpCalA.x,fpCalB.y-fpCalA.y);
         if(!(m>0&&worldSpan>0.5)){flash('Pick two points and enter a positive length.');return;}
         const pxSpan=worldSpan*Math.max(0.05,curFp.pxPerUnit);const cal=calibrateScale({x:0,y:0},{x:pxSpan,y:0},m);
         change(updateFloorPlan(board,focused.id,floor,{pxPerUnit:cal.pxPerUnit}),`Calibrated Floor ${floor}: ${v} ${fpCalUnit}`);setFpCalA(null);setFpCalB(null);setFpTool('select');}}>Apply</button>
       </div>}
      </div>
     </div>:<p className="wv-hint">Upload PNG, JPG, WebP, or SVG for each floor separately — compressed inline so your `.json` save stays portable.</p>}
    </div>
    <div className="wv-fp-sec">
     <div className="wv-fp-row"><b>Build tools</b><label className="wv-fp-check"><input type="checkbox" checked={fpSnap} onChange={e=>setFpSnap(e.target.checked)}/><span>Snap 0.5 m grid</span></label></div>
     <div className="wv-fp-tools" role="radiogroup" aria-label="Floor plan build tools">
      {([['select','Pan'],['room','Room'],['door','Door'],['elevator','Elevator'],['stairs','Stairs'],['riser','Riser'],['wall','Wall'],['erase','Delete']] as [FpTool,string][]).map(([k,lbl])=>
       <button key={k} type="button" role="radio" aria-checked={fpTool===k} className={fpTool===k?'on':''} onClick={()=>setFpTool(k)}>{lbl}</button>)}
     </div>
     {fpTool==='room'&&<div className="wv-fp-sub">
      <select aria-label="Room kind" value={fpRoomKind} onChange={e=>setFpRoomKind(e.target.value as SiteZoneKind)}>{(['office','room','lobby','hall','mdf','idf','closet','restroom','row','power','cooling','noc'] as SiteZoneKind[]).map(k=><option key={k} value={k}>{ZONE_STYLE[k].label}</option>)}</select>
      <input type="text" placeholder="Room name (optional)" aria-label="Room name" value={fpRoomName} onChange={e=>setFpRoomName(e.target.value)} maxLength={50}/>
      <small>Drag a rectangle on the floor to draw a room.</small></div>}
     {fpTool==='door'&&<div className="wv-fp-sub">
      <select aria-label="Opening kind" value={fpOpenKind} onChange={e=>setFpOpenKind(e.target.value as SiteOpening['kind'])}><option value="door">Single door</option><option value="double-door">Double door</option><option value="window">Window</option><option value="arch">Open arch</option></select>
      <small>Click any room wall edge to place an opening (punches 2D &amp; 3D walls).</small></div>}
     {(fpTool==='elevator'||fpTool==='stairs'||fpTool==='riser')&&<div className="wv-fp-sub">
      <input type="text" placeholder="Core name (optional)" aria-label="Core name" value={fpRoomName} onChange={e=>setFpRoomName(e.target.value)} maxLength={50}/>
      <label className="wv-fp-check"><input type="checkbox" checked={fpStackAll} onChange={e=>setFpStackAll(e.target.checked)}/><span>Stack on all {totalF} floor{totalF>1?'s':''}</span></label>
      <small>Click on the floor to place an aligned vertical shaft.</small></div>}
     {fpTool==='wall'&&<div className="wv-fp-sub">
      <select aria-label="Wall material" value={fpWallMat} onChange={e=>setFpWallMat(e.target.value as SiteWallMaterial)}>{(['concrete','drywall','brick','glass','wood'] as SiteWallMaterial[]).map(m=><option key={m} value={m}>{m} (−{WALL_DB[m]} dB Wi-Fi)</option>)}</select>
      <small>Drag across the floor to trace a structural wall (syncs to 3D &amp; Wi-Fi heatmap).</small></div>}
     {fpTool==='erase'&&<p className="wv-hint">Click any room, door, or wall on Floor {floor} to delete it.</p>}
    </div>
    {floorRooms.length>0&&<details className="wv-fp-sec wv-fp-rooms"><summary><b>Rooms on Floor {floor}</b> ({floorRooms.length})</summary>
     <ul className="wv-fp-roomlist">{floorRooms.map(z=><li key={z.id}>
      <input key={`${z.id}:${z.name}`} type="text" aria-label={`Name of ${z.name}`} defaultValue={z.name} maxLength={60} onBlur={e=>{const v=e.target.value.trim();if(!v){e.target.value=z.name;return;}if(v!==z.name)change(updateRoom(board,focused.id,z.id,{name:v}),`Renamed room to ${v}`);}} onKeyDown={e=>{if(e.key==='Enter')(e.target as HTMLInputElement).blur();}}/>
      <select aria-label={`Kind of ${z.name}`} value={z.kind} onChange={e=>change(updateRoom(board,focused.id,z.id,{kind:e.target.value as SiteZoneKind}),`Updated ${z.name} type`)}>{(['office','room','lobby','hall','mdf','idf','closet','restroom','row','power','cooling','noc','elevator','stairs','riser'] as SiteZoneKind[]).map(k=><option key={k} value={k}>{ZONE_STYLE[k].label}</option>)}</select>
      <button type="button" className="wv-danger" aria-label={`Delete ${z.name}`} onClick={()=>change(deleteRoom(board,focused.id,z.id),`Removed ${z.name}`)}>×</button>
     </li>)}</ul></details>}
    <footer><button type="button" onClick={()=>{setFpOpen(false);setFpTool('select');}}>Done</button><button type="button" className="wv-primary" onClick={()=>{setFpOpen(false);setFpTool('select');withViewTransition(()=>setMode3d(true));}}>View in 3D city</button></footer>
   </aside>;})()}
  {dev&&<aside className="wv-callout" aria-label={`${dev.name} details`}>
   <DeviceCard board={board} d={dev} site={devSite}/>
   <label className="w3d-sitepick"><span>Site</span><select aria-label={`Site of ${dev.name}`} value={dev.site&&devSite?dev.site:''} onChange={e=>{const r=moveDeviceToSite(board,dev.id,e.target.value||null);if(r.message)change(r.board,r.message);}}>{sites.map(s=><option key={s.id} value={s.id}>{s.name} · {SITE_STYLE[s.kind].label}</option>)}<option value="">Outside any building</option></select></label>
   <footer><button onClick={()=>setSelDev(undefined)}>Close</button>{devSite&&devPos&&<button onClick={()=>animateTo({cx:devPos.x,cy:devPos.y,k:Math.max(view.k,2.4)})}>Zoom to</button>}<button className="wv-primary" onClick={()=>p.onOpenDevice(dev.id)}>{devSite?.kind==='datacenter'?'Open in Data Center':'Open in Network Builder'}</button></footer>
  </aside>}
  {sites.length>0&&<Minimap sites={sites} bounds={plan.bounds} view={view} size={size} sel={selSite} onJump={(x,y)=>animateTo({...viewRef.current,cx:x,cy:y})}/>}
  {!sites.length&&<EmptyWorld deviceCount={board.devices.length} onAdd={k=>addNew(k)} onAuto={()=>{const b=autoAssignSites(board);change(b,`Auto-assigned devices into ${b.sites?.length??0} sites`);setTimeout(fitAll,40);}}/>}
  {sites.length===1&&!hintDone&&<div className="wv-firsthint" role="status"><span>Double-click <b>{sites[0].name}</b> to go inside. Add another site and the two connect through the ISP POP.</span><button onClick={()=>setHintDone(true)} aria-label="Dismiss">×</button></div>}
  {toast&&<div className="wv-toast" role="status">{toast}</div>}
  <div className="wv-legend" aria-hidden><span><i className="fibre"/>Fibre WAN</span><span><i className="copper"/>Copper WAN</span><span><i className="enc"/>Network boundary</span></div>
  </div>
 </div>;
}

/* ---------------------------------------------------------------- building art (CITY level) */
function BuildingArt({site:s,px}:{site:Site;px:number}){
 const st=SITE_STYLE[s.kind],c=s.color??st.color,z=s.zones??[];
 const yard=z.filter(x=>x.kind==='yard'&&(x.floor===undefined||x.floor===1));
 const groups=new Map<string,Rect>();
 for(const x of z){if(x.kind==='yard'||/vault/i.test(x.name)||(x.floor!==undefined&&x.floor!==1))continue;const g=s.kind==='enterprise'||s.kind==='campus'?zoneGroup(x):'main';const r=groups.get(g);const nx=Math.min(r?.x??Infinity,x.x),ny=Math.min(r?.y??Infinity,x.y);groups.set(g,{x:nx,y:ny,w:Math.max((r?r.x+r.w:0),x.x+x.w)-nx,h:Math.max((r?r.y+r.h:0),x.y+x.h)-ny});}
 const blds=[...groups.values()].map(r=>({x:s.x+r.x,y:s.y+r.y,w:r.w,h:r.h}));
 const depth=Math.min(40,6+(s.floors??st.art.floors)*5);
 const trees=(r:Rect,n:number,seed:number)=>Array.from({length:n},(_,i)=>{const a=(Math.sin(seed*13+i*7.3)+1)/2,b=(Math.cos(seed*7+i*3.1)+1)/2;return <g key={i}><circle cx={r.x+8+a*(r.w-16)} cy={r.y+8+b*(r.h-16)} r={Math.min(10,r.w*0.08)} fill="#7fb069"/><circle cx={r.x+6+a*(r.w-16)} cy={r.y+6+b*(r.h-16)} r={Math.min(6,r.w*0.05)} fill="#9cc987"/></g>;});
 return <g className="wv-art">
  <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={6} fill={paper(st.fill)} opacity={.75}/>
  {yard.map(y=>{const r={x:s.x+y.x,y:s.y+y.y,w:y.w,h:y.h};
   if(/garden|quad/i.test(y.name))return <g key={y.id}><rect {...r} rx={6} fill="url(#wv-grass)"/>{trees(r,s.kind==='home'?3:8,r.x)}</g>;
   if(/parking/i.test(y.name))return <g key={y.id}><rect {...r} rx={4} fill="#dcdcd6"/>{Array.from({length:Math.floor(r.w/26)},(_,i)=><line key={i} x1={r.x+8+i*26} y1={r.y+3} x2={r.x+8+i*26} y2={r.y+r.h*0.45} stroke="#fff" strokeWidth={1.5}/>)}{Array.from({length:Math.floor(r.w/70)},(_,i)=><rect key={'c'+i} x={r.x+11+i*70} y={r.y+5} width={18} height={Math.min(r.h*0.38,30)} rx={4} fill={['#6b8bbd','#d1d5db','#b45a5a','#3f4c58'][i%4]}/>)}</g>;
   if(/generator|fuel/i.test(y.name))return <g key={y.id}><rect {...r} rx={4} fill="#e2e3dc"/>{Array.from({length:Math.max(1,Math.floor(r.w/70))},(_,i)=><g key={i}><rect x={r.x+12+i*70} y={r.y+r.h*0.2} width={50} height={r.h*0.55} rx={4} fill="#a8b0b6" stroke="#7a848b"/><rect x={r.x+16+i*70} y={r.y+r.h*0.24} width={42} height={r.h*0.1} fill="#e8b84a"/></g>)}</g>;
   if(/antenna/i.test(y.name))return <g key={y.id}><rect {...r} rx={4} fill="#e2e3dc"/><path d={`M${r.x+r.w*0.7} ${r.y+r.h*0.9}L${r.x+r.w*0.75} ${r.y+r.h*0.1}L${r.x+r.w*0.8} ${r.y+r.h*0.9}M${r.x+r.w*0.72} ${r.y+r.h*0.6}H${r.x+r.w*0.78}M${r.x+r.w*0.735} ${r.y+r.h*0.35}H${r.x+r.w*0.765}`} stroke="#5b6670" strokeWidth={2} fill="none"/><circle cx={r.x+r.w*0.3} cy={r.y+r.h*0.5} r={Math.min(r.h*0.3,24)} fill="#f3f4f1" stroke="#9aa3a9"/></g>;
   return <rect key={y.id} {...r} rx={4} fill="#e6e7e0"/>;})}
  {s.kind==='home'&&yard.length>0&&<rect x={s.x+s.w*0.62} y={s.y+s.h-30} width={s.w*0.36} height={22} rx={3} fill="#d6d3cb"/>}
  {blds.map((b,i)=><g key={i} filter="url(#wv-shadow)">
   {/* extrusion (south/east faces) for an isometric-ish read */}
   <path d={`M${b.x+b.w} ${b.y}l${depth*0.5} ${depth*0.5}v${b.h}h${-b.w}l${-depth*0.5} ${-depth*0.5}`} fill={shade(c,-0.25)} opacity={.55}/>
   {st.art.roof==='pitched'?<>
    <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="#f6efe4" stroke="#8c6f55" strokeWidth={1.5}/>
    <path d={`M${b.x} ${b.y}L${b.x+b.w*0.5} ${b.y+b.h*0.5}L${b.x+b.w} ${b.y}Z`} fill="#b5543c"/><path d={`M${b.x} ${b.y+b.h}L${b.x+b.w*0.5} ${b.y+b.h*0.5}L${b.x+b.w} ${b.y+b.h}Z`} fill="#9a4532"/>
    <path d={`M${b.x} ${b.y}L${b.x+b.w*0.5} ${b.y+b.h*0.5}L${b.x} ${b.y+b.h}Z`} fill="#c4634a"/><path d={`M${b.x+b.w} ${b.y}L${b.x+b.w*0.5} ${b.y+b.h*0.5}L${b.x+b.w} ${b.y+b.h}Z`} fill="#a84d37"/>
    <line x1={b.x+b.w*0.25} y1={b.y+b.h*0.5} x2={b.x+b.w*0.75} y2={b.y+b.h*0.5} stroke="#7d3626" strokeWidth={2}/>
    <rect x={b.x+b.w*0.72} y={b.y+b.h*0.12} width={b.w*0.07} height={b.h*0.14} fill="#7b6a5c"/>
   </>:st.art.roof==='tower'?<>
    <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="#dbe7f6" stroke="#5b7fae" strokeWidth={1.5}/>
    {Array.from({length:Math.min(14,s.floors??6)},(_,f)=><line key={f} x1={b.x} y1={b.y+b.h*(f+1)/(Math.min(14,s.floors??6)+1)} x2={b.x+b.w} y2={b.y+b.h*(f+1)/(Math.min(14,s.floors??6)+1)} stroke="#a9c1e0" strokeWidth={1.2}/>)}
    {Array.from({length:6},(_,j)=><line key={'m'+j} x1={b.x+b.w*(j+1)/7} y1={b.y} x2={b.x+b.w*(j+1)/7} y2={b.y+b.h} stroke="#c3d5ec" strokeWidth={1}/>)}
    <rect x={b.x+b.w*0.35} y={b.y+b.h*0.35} width={b.w*0.3} height={b.h*0.3} fill="#b9c8d9" stroke="#7d93ad"/>
    <circle cx={b.x+b.w*0.5} cy={b.y+b.h*0.5} r={Math.min(b.w,b.h)*0.07} fill="none" stroke="#fff" strokeWidth={2}/>
   </>:<>
    <rect x={b.x} y={b.y} width={b.w} height={b.h} fill={s.kind==='datacenter'?'#e9ecef':s.kind==='isp'?'#e4edf3':'#eef0f2'} stroke={shade(c,-0.1)} strokeWidth={1.5}/>
    <rect x={b.x+5} y={b.y+5} width={b.w-10} height={b.h-10} fill="none" stroke="#c6ccd1" strokeWidth={1.5}/>
    {s.kind==='datacenter'?Array.from({length:Math.max(2,Math.floor(b.w/120))},(_,i)=>Array.from({length:3},(_,j)=><g key={i+'-'+j}><rect x={b.x+40+i*((b.w-80)/Math.max(2,Math.floor(b.w/120)))} y={b.y+b.h*(0.18+j*0.28)} width={64} height={38} rx={3} fill="#cfd5da" stroke="#9aa4ac"/><circle cx={b.x+56+i*((b.w-80)/Math.max(2,Math.floor(b.w/120)))} cy={b.y+b.h*(0.18+j*0.28)+19} r={11} fill="#b7c0c7" stroke="#7d8890"/><circle cx={b.x+88+i*((b.w-80)/Math.max(2,Math.floor(b.w/120)))} cy={b.y+b.h*(0.18+j*0.28)+19} r={11} fill="#b7c0c7" stroke="#7d8890"/></g>))
     :<>{Array.from({length:Math.max(1,Math.floor(b.w/90))},(_,i)=><rect key={i} x={b.x+20+i*90} y={b.y+16} width={34} height={22} rx={2} fill="#d3d8dc" stroke="#a7afb5"/>)}
      {(s.kind==='small-business'||s.kind==='branch')&&<rect x={b.x} y={b.y+b.h-10} width={b.w} height={10} fill={c} opacity={.85}/>}
      {(s.kind==='small-business'||s.kind==='branch')&&Array.from({length:Math.floor(b.w/16)},(_,i)=><rect key={'a'+i} x={b.x+i*16} y={b.y+b.h-10} width={8} height={10} fill="#fff" opacity={.6}/>)}</>}
   </>}
  </g>)}
  {st.art.fence&&<rect x={s.x+3} y={s.y+3} width={s.w-6} height={s.h-6} rx={6} fill="none" stroke="#6b7680" strokeWidth={Math.max(1.2,1.6*px)} strokeDasharray={`${3*Math.max(1,px)} ${3*Math.max(1,px)}`}/>}
  {(s.floors??0)>1&&<g transform={`translate(${s.x+s.w-8},${s.y+8})`}><rect x={-Math.max(30,34*px)} y={0} width={Math.max(30,34*px)} height={Math.max(16,18*px)} rx={4} fill="#14232b"/><text x={-Math.max(15,17*px)} y={Math.max(12,13*px)} textAnchor="middle" fontSize={Math.max(10,11*px)} fill="#fff" fontWeight={700}>{s.floors}F</text></g>}
 </g>;
}
const shade=(hex:string,f:number)=>{const n=parseInt(hex.slice(1,7),16);const ch=(s:number)=>Math.round(clamp(((n>>s)&255)*(1+f),0,255));return `rgb(${ch(16)},${ch(8)},${ch(0)})`;};

/* ---------------------------------------------------------------- interior (SITE level) */
function SiteInterior({board,site:s,floor,px,sel,hoverZone,onionSkin,drag,onDevDown}:{board:Board;site:Site;floor:number;px:number;sel?:string;hoverZone?:string;onionSkin?:boolean;drag?:{dev:string;x:number;y:number};onDevDown:(id:string,e:RPointerEvent)=>void}){
 const zones=zonesOnFloor(s,floor),pl=useMemo(()=>placeDevices(board,s,floor),[board,s,floor]);
 const fp=s.floorPlans?.find(q=>q.floor===floor&&q.visible!==false),fpBox=fp?floorPlanBounds(fp):undefined;
 const floor1Zones=onionSkin?zonesOnFloor(s,1).filter(z=>z.kind!=='yard'):[];
 const opens=(s.openings??[]).filter(o=>o.floor===floor);
 const customWalls=(s.walls??[]).filter(w=>w.floor===floor);
 const ds=devicesIn(board,s.id).filter(d=>!pl.hidden.has(d.id)&&pl.dev.has(d.id));
 const ids=new Set(ds.map(d=>d.id));
 const groups=new Map<string,Rect>();for(const z of zones){const g=zoneGroup(z);if(!g)continue;const r=groups.get(g);const nx=Math.min(r?.x??Infinity,z.x),ny=Math.min(r?.y??Infinity,z.y);groups.set(g,{x:nx,y:ny,w:Math.max(r?r.x+r.w:0,z.x+z.w)-nx,h:Math.max(r?r.y+r.h:0,z.y+z.h)-ny});}
 const unz=devicesIn(board,s.id).some(d=>!d.zone);
 const icon=Math.min(22*px,26);
 const WCOL:Record<SiteWallMaterial,string>={drywall:'#64748b',concrete:'#334155',brick:'#b45309',glass:'#0284c7',wood:'#92400e'};
 return <g className="wv-interior">
  <rect x={s.x} y={s.y} width={s.w} height={s.h} fill="#fdfcf9" stroke="#14232b" strokeWidth={Math.max(2,3*px)} rx={2}/>
  {fp&&fpBox&&<image className="wv-fp-img" href={fp.dataUrl} x={s.x+fpBox.x} y={s.y+fpBox.y} width={fpBox.w} height={fpBox.h} opacity={fp.opacity??0.65} preserveAspectRatio="none" pointerEvents="none"/>}
  {floor1Zones.length>0&&<g className="wv-onion" opacity={0.34} pointerEvents="none">{floor1Zones.map(z=><rect key={'on'+z.id} x={s.x+z.x} y={s.y+z.y} width={z.w} height={z.h} fill={z.shaftId?'rgba(71,85,105,.22)':'none'} stroke={z.shaftId?'#334155':'#64748b'} strokeWidth={1.4*px} strokeDasharray={`${5*px} ${3*px}`}/>)}</g>}
  {[...groups.values()].map((r,i)=><rect key={i} x={s.x+r.x-3} y={s.y+r.y-3} width={r.w+6} height={r.h+6} fill="none" stroke="#14232b" strokeWidth={Math.max(1.5,2.5*px)}/>)}
  {zones.map(z=>{const zs=ZONE_STYLE[z.kind],hov=hoverZone===z.id,hasOpen=opens.some(o=>o.zoneId===z.id);return <g key={z.id}>
   <rect className={`wv-zone k-${z.kind}${hov?' drop':''}`} x={s.x+z.x} y={s.y+z.y} width={z.w} height={z.h} fill={hov?paper('#d5f2e2'):paper(zs.fill)} fillOpacity={fp?0.62:1} stroke={hov?'#17a35f':paper(zs.stroke,'ln')} strokeWidth={(hov?2.5:1.2)*px}><title>{`${z.name} (${zs.label})`}</title></rect>
   {z.kind==='row'&&<g opacity={.5}>{Array.from({length:Math.max(1,Math.floor(z.w/16))},(_,i)=><rect key={i} x={s.x+z.x+4+i*16} y={s.y+z.y+z.h*0.15} width={12} height={z.h*0.7} fill="#cdd5dd" stroke="#8a98a6" strokeWidth={0.6*px}/>)}</g>}
   {z.kind==='elevator'&&<g pointerEvents="none" stroke="#475569" strokeWidth={1.1*px} fill="none"><rect x={s.x+z.x+2} y={s.y+z.y+2} width={Math.max(2,z.w-4)} height={Math.max(2,z.h-4)}/><line x1={s.x+z.x+2} y1={s.y+z.y+2} x2={s.x+z.x+z.w-2} y2={s.y+z.y+z.h-2}/><line x1={s.x+z.x+z.w-2} y1={s.y+z.y+2} x2={s.x+z.x+2} y2={s.y+z.y+z.h-2}/></g>}
   {z.kind==='stairs'&&<g pointerEvents="none" stroke="#6d28d9" strokeWidth={0.9*px}>{Array.from({length:6},(_,i)=>z.h>=z.w?<line key={i} x1={s.x+z.x+2} y1={s.y+z.y+(i+1)*z.h/7} x2={s.x+z.x+z.w-2} y2={s.y+z.y+(i+1)*z.h/7}/>:<line key={i} x1={s.x+z.x+(i+1)*z.w/7} y1={s.y+z.y+2} x2={s.x+z.x+(i+1)*z.w/7} y2={s.y+z.y+z.h-2}/>)}</g>}
   {z.kind==='riser'&&<g pointerEvents="none"><circle cx={s.x+z.x+z.w*.35} cy={s.y+z.y+z.h*.5} r={Math.min(z.w,z.h)*.15} fill="#ea580c"/><circle cx={s.x+z.x+z.w*.65} cy={s.y+z.y+z.h*.5} r={Math.min(z.w,z.h)*.15} fill="#64748b"/></g>}
   {/* default door gap only when the room has no explicit openings and is not a vertical shaft */}
   {!hasOpen&&z.kind!=='yard'&&z.kind!=='elevator'&&z.kind!=='stairs'&&z.kind!=='riser'&&z.w>30&&<line x1={s.x+z.x+z.w*0.42} y1={s.y+z.y+z.h} x2={s.x+z.x+z.w*0.42+Math.min(18,z.w*0.2)} y2={s.y+z.y+z.h} stroke="#fdfcf9" strokeWidth={3*px}/>}
  </g>;})}
  {customWalls.map(w=><line key={w.id} className="wv-custom-wall" x1={s.x+w.x1} y1={s.y+w.y1} x2={s.x+w.x2} y2={s.y+w.y2} stroke={WCOL[w.material]} strokeWidth={(w.material==='concrete'?3.6:2.4)*px} strokeLinecap="round"><title>{`${w.material} wall (−${WALL_DB[w.material]} dB)`}</title></line>)}
  {opens.map(o=>{const ox=s.x+o.x,oy=s.y+o.y,span=o.widthM*10,h=span/2,horiz=o.edge==='n'||o.edge==='s';
   if(o.kind==='window')return <line key={o.id} className="wv-opening wv-win" x1={horiz?ox-h:ox} y1={horiz?oy:oy-h} x2={horiz?ox+h:ox} y2={horiz?oy:oy+h} stroke="#0284c7" strokeWidth={3.4*px}><title>Window</title></line>;
   const swing=o.edge==='n'?1:o.edge==='s'?-1:o.edge==='w'?1:-1;
   return <g key={o.id} className="wv-opening wv-door">
    <line x1={horiz?ox-h:ox} y1={horiz?oy:oy-h} x2={horiz?ox+h:ox} y2={horiz?oy:oy+h} stroke="#fdfcf9" strokeWidth={3.6*px}/>
    {o.kind!=='arch'&&<path d={horiz?`M${ox-h} ${oy} L${ox-h} ${oy+swing*span*.75} A${span*.75} ${span*.75} 0 0 ${swing>0?0:1} ${ox-h+span*.75} ${oy}`:`M${ox} ${oy-h} L${ox+swing*span*.75} ${oy-h} A${span*.75} ${span*.75} 0 0 ${swing>0?1:0} ${ox} ${oy-h+span*.75}`} fill="none" stroke="#8b6b4a" strokeWidth={1.2*px}/>}
    <title>{o.kind}</title></g>;})}
  {unz&&<g><rect x={s.x+8} y={s.y+s.h+14} width={s.w-16} height={60} rx={6} fill="#fff8e6" stroke="#d97706" strokeDasharray={`${6*px} ${4*px}`} strokeWidth={1.2*px}/></g>}
  {[...pl.rack].map(([id,r])=><g key={id}><rect x={r.x} y={r.y} width={r.w} height={r.h} rx={1} fill="#1f2d36" stroke="#0b151b" strokeWidth={px}><title>{board.racks.find(x=>x.id===id)?.name}</title></rect></g>)}
  {board.cables.filter(c=>ids.has(c.a.device)&&ids.has(c.b.device)).map(c=>{const a=pl.dev.get(c.a.device)!,b=pl.dev.get(c.b.device)!;const mx=(a.x+b.x)/2;
   return <path key={c.id} className={`wv-conduit ${c.media}`} d={`M${a.x} ${a.y}C${mx} ${a.y} ${mx} ${b.y} ${b.x} ${b.y}`} fill="none" strokeWidth={(c.media==='fiber'?2.2:1.5)*px}/>;})}
  {ds.map(d=>{const q=drag?.dev===d.id?drag:pl.dev.get(d.id)!,rs=roleStyle(d,board),isSel=d.id===sel,r=icon/2;
   const rk=d.rack&&drag?.dev!==d.id?pl.rack.get(d.rack):undefined;
   if(rk){const units=board.racks.find(x=>x.id===d.rack)?.units??42,bh=Math.max(1.2*px*2,(rk.h-2)*Math.max(1,deviceUnits(d))/units);
    return <g key={d.id} className={`wv-dev in-rack${isSel?' sel':''}`} onPointerDown={e=>onDevDown(d.id,e)}><rect x={rk.x+0.8} y={q.y-bh/2} width={rk.w-1.6} height={bh} rx={0.4} fill={rs.color} stroke={isSel?'#17a35f':'#0b151b'} strokeWidth={(isSel?2:0.5)*px}/><title>{`${d.name} · ${rs.label} · U${d.unit}`}</title></g>;}
   return <g key={d.id} className={`wv-dev${isSel?' sel':''}`} transform={`translate(${q.x},${q.y})`} onPointerDown={e=>onDevDown(d.id,e)}>
    {isSel&&<circle r={r*1.7} fill="none" stroke="#17a35f" strokeWidth={2.5*px}/>}
    <rect x={-r} y={-r} width={2*r} height={2*r} rx={r*0.35} fill={rs.color} stroke="#fff" strokeWidth={1.5*px} opacity={d.power?1:.45}/>
    <path d={rs.icon} transform={`translate(${-r*0.72},${-r*0.72}) scale(${r*1.44/24})`} fill="none" stroke={rs.ink} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"/>
    <title>{`${d.name} · ${rs.label}`}</title>
   </g>;})}
 </g>;
}
/** Screen-space labels for a site interior (rooms, building/hall groups, device names). */
function interiorLabels(board:Board,s:Site,floor:number,k:number,sel:string|undefined,toScreen:(x:number,y:number)=>{x:number;y:number}):ReactNode[]{
 const labels:ReactNode[]=[],px=1/k,zones=zonesOnFloor(s,floor),pl=placeDevices(board,s,floor);
 const ds=devicesIn(board,s.id).filter(d=>!pl.hidden.has(d.id)&&pl.dev.has(d.id));
 const groups=new Map<string,Rect>();for(const z of zones){const g=zoneGroup(z);if(!g)continue;const r=groups.get(g);const nx=Math.min(r?.x??Infinity,z.x),ny=Math.min(r?.y??Infinity,z.y);groups.set(g,{x:nx,y:ny,w:Math.max(r?r.x+r.w:0,z.x+z.w)-nx,h:Math.max(r?r.y+r.h:0,z.y+z.h)-ny});}
  const icon=Math.min(22*px,26);
 for(const z of zones){const sw=z.w*k,sh=z.h*k;if(sw<46||sh<22)continue;const c=toScreen(s.x+z.x+4*px,s.y+z.y+4*px);
  labels.push(<text key={`z${s.id}${z.id}`} x={c.x} y={c.y+11} className={`wv-room-label${ZONE_STYLE[z.kind].network?' net':''}`}>{fit(zoneGroup(z)?z.name.split(' · ')[1]:z.name,sw/6.4)}</text>);}
 for(const [g,r] of groups){const c=toScreen(s.x+r.x,s.y+r.y);if(r.w*k>80)labels.push(<text key={`g${s.id}${g}`} x={c.x} y={c.y-4} className="wv-group-label">{g}</text>);}
 const loose=ds.filter(d=>!(d.rack&&pl.rack.has(d.rack))).length,showAll=k>(loose>60?1.8:0.85);if(k>0.6)for(const d of ds){if(d.rack&&pl.rack.has(d.rack)&&d.id!==sel)continue;const q=pl.dev.get(d.id)!,c=toScreen(q.x,q.y);if(d.id===sel||showAll)labels.push(<text key={`d${d.id}`} x={c.x} y={c.y+icon*k/2+12} textAnchor="middle" className="wv-dev-label">{fit(d.name,18)}</text>);}
 return labels;
}
/* ---------------------------------------------------------------- infrastructure overlays (focused site) */
/** 24×24 stroke icons for physical fixtures (drawn for this app). */
export const FIXTURE_ICON:Record<string,{c:string;d:string;label:string}>={
 demarc:{c:'#ea580c',label:'ONT / NID',d:'M5 4h14v16H5zM8 8h8M8 12h5M12 20v3M15 15h.01'},
 'drop-entry':{c:'#ea580c',label:'Drop entry',d:'M12 3v14M7 12l5 5 5-5M5 21h14'},
 splitter:{c:'#92400e',label:'Coax splitter',d:'M3 12h7M10 12l7-6M10 12l7 6M17 6h4M17 18h4'},
 'phone-jack':{c:'#64748b',label:'Phone jack',d:'M6 4h12v16H6zM9 10h6v4H9z'},
 sme:{c:'#0f766e',label:'Media enclosure',d:'M4 3h16v18H4zM7 7h10M7 11h10M7 15h4M15 15h2'},
 'wall-plate':{c:'#0e7490',label:'Wall plate',d:'M6 3h12v18H6zM9 7h6v4H9zM9 13h6v4H9z'},
 outlet:{c:'#a16207',label:'Outlet',d:'M6 3h12v18H6zM10 8v3M14 8v3M12 15v2'},
 ups:{c:'#a16207',label:'UPS',d:'M5 6h14v13H5zM9 3h6v3M12 9l-2 4h4l-2 4'},
 'badge-reader':{c:'#7c3aed',label:'Badge reader',d:'M7 3h10v18H7zM10 7h4M12 13a2 2 0 1 0 0 .01'},
 camera:{c:'#4b5563',label:'Camera',d:'M4 8a8 8 0 0 1 16 0zM12 8v4M9 14a3 3 0 1 0 6 0 3 3 0 0 0-6 0'},
 printer:{c:'#475569',label:'Printer',d:'M7 9V3h10v6M5 9h14v8H5zM8 14h8v7H8z'},
 phone:{c:'#ca8a04',label:'Phone',d:'M8 2h8v20H8zM11 18h2'},
 riser:{c:'#9333ea',label:'Riser',d:'M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4'},
 entrance:{c:'#ea580c',label:'Entrance facility',d:'M3 21V9l9-6 9 6v12M3 15h7M7 12l3 3-3 3'},
 'patch-panel':{c:'#0e7490',label:'Patch panel',d:'M3 8h18v8H3zM6 12h.01M9 12h.01M12 12h.01M15 12h.01M18 12h.01'},
 cooling:{c:'#0891b2',label:'Cooling',d:'M12 2v20M4.9 7l14.2 10M4.9 17L19.1 7M9 4l3 2 3-2M9 20l3-2 3 2'},
 tv:{c:'#334155',label:'TV',d:'M3 5h18v11H3zM8 21h8M12 16v5'},
 console:{c:'#334155',label:'Console',d:'M6 9h12a3 3 0 0 1 3 3v2a3 3 0 0 1-5 2l-1-1H9l-1 1a3 3 0 0 1-5-2v-2a3 3 0 0 1 3-3zM8 11v4M6 13h4M16 12h.01M18 14h.01'},
 iot:{c:'#334155',label:'IoT',d:'M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM12 14a2 2 0 1 0 0 .01M12 7h.01'},
 doorbell:{c:'#4b5563',label:'Doorbell cam',d:'M8 2h8v20H8zM12 8a2 2 0 1 0 0 .01M10 15h4'},
 client:{c:'#334155',label:'Client',d:'M5 5h14v10H5zM2 19h20l-2-4H4z'},
};
const iconOf=(f:{kind:string;sub?:string})=>FIXTURE_ICON[f.kind==='client'||f.kind==='camera'?f.sub&&FIXTURE_ICON[f.sub]?f.sub:f.kind:f.kind]??FIXTURE_ICON.client;
const RUN_STYLE:Record<string,{c:string;w:number;dash?:string}>={horizontal:{c:'#2563eb',w:1.3},riser:{c:'#9333ea',w:3},drop:{c:'#ea580c',w:2.5,dash:'6 4'},entrance:{c:'#ea580c',w:3,dash:'8 4'},coax:{c:'#92400e',w:2},patch:{c:'#0f766e',w:2}};
function InfraLayer({infra,site:s,floor,px,k,ov,band,heat,whatIfMoves,onApDown}:{infra:SiteInfra;site:Site;floor:number;px:number;k:number;ov:{wifi:boolean;cabling:boolean;power:boolean;whatif:boolean};band:Band;heat?:ReturnType<typeof heatmap>;whatIfMoves?:Record<string,{x:number;y:number}>;onApDown:(id:string,e:RPointerEvent)=>void}){
 const fx=infra.fixtures.filter(f=>f.floor===floor),sz=Math.max(2.2,6*px),plateSz=Math.max(1.4,3.2*px);
 const showSmall=k>0.9;void s;
 return <g className="wv-infra">
  {heat&&<g className="wv-heat" opacity={0.5}>{heat.cells.map((c,i)=><rect key={i} x={c.x-heat.cell/2} y={c.y-heat.cell/2} width={heat.cell+0.4} height={heat.cell+0.4} fill={rssiColor(c.rssi)}><title>{`${c.rssi} dBm · ${rssiLabel(c.rssi)} (${band} GHz)`}</title></rect>)}</g>}
  {infra.walls.filter(w=>w.added&&w.floor===floor).map((w,i)=><line key={'aw'+i} x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke="#7c3aed" strokeWidth={4*px} strokeLinecap="round"><title>{`Added ${w.material} wall (−${WALL_DB[w.material]} dB)`}</title></line>)}
  {ov.cabling&&infra.runs.filter(r=>r.floor===floor||r.kind==='riser'||r.kind==='drop'||r.kind==='entrance').map(r=>{const st=RUN_STYLE[r.kind]??RUN_STYLE.horizontal;return <polyline key={r.id} className={`wv-run k-${r.kind}${r.ok?'':' bad'}`} points={r.points.map(p=>`${p.x},${p.y}`).join(' ')} fill="none" stroke={r.ok?st.c:'#dc2626'} strokeWidth={st.w*px*(r.ok?1:1.6)} strokeDasharray={st.dash?st.dash.split(' ').map(x=>Number(x)*px).join(' '):undefined} opacity={r.kind==='horizontal'?0.55:0.9}><title>{`${r.kind==='horizontal'?'Horizontal run':r.kind==='riser'?'Riser / backbone':r.kind==='drop'?'Provider drop':r.kind==='entrance'?'Carrier entrance':'Run'} · ${r.m} m${r.ok?'':' — over 90 m'}${r.note?`\n${r.note}`:''}`}</title></polyline>;})}
  {fx.filter(f=>showSmall||!['wall-plate','outlet','client','camera','printer'].includes(f.kind)).map(f=>{const ic=iconOf(f),small=f.kind==='wall-plate'||f.kind==='outlet';
   const r=(small?(k>1.6?7:4.2):10.5)*px,sig=f.kind==='client'||f.kind==='printer'||f.kind==='camera'?signalAt(infra,{x:f.x,y:f.y,floor},f.sub==='iot'||f.sub==='doorbell'||f.sub==='printer'?'2.4':band):undefined;
   return <g key={f.id} className={`wv-fix k-${f.kind}`} transform={`translate(${f.x},${f.y})`}>
    <circle r={r} fill="#fff" stroke={ic.c} strokeWidth={1.3*px}/>
    {(!small||k>1.6)&&<path d={ic.d} transform={`translate(${-r*0.68},${-r*0.68}) scale(${r*1.36/24})`} fill="none" stroke={ic.c} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"/>}
    {small&&k<=1.6&&<circle r={r*0.35} fill={ic.c}/>}
    {k>2.2&&!small&&<text y={r+10*px} textAnchor="middle" fontSize={9*px} className="wv-fix-label" stroke="#fff" strokeWidth={3*px} paintOrder="stroke">{ic.label}</text>}
    <title>{`${f.name}${f.detail?`\n${f.detail}`:''}${f.watts?`\nPoE ${f.watts} W`:''}${sig?`\nWi-Fi: ${sig.rssi} dBm (${rssiLabel(sig.rssi)}) from ${sig.ap?.name??'—'}`:''}`}</title></g>;})}
  {(ov.wifi||ov.whatif)&&infra.aps.filter(a=>a.floor===floor).map(a=>{const p=whatIfMoves?.[a.id]??a;return <g key={a.id} className={`wv-ap${a.planned?' planned':''}${ov.whatif?' movable':''}`} transform={`translate(${p.x},${p.y})`} onPointerDown={e=>onApDown(a.id,e)}>
   <circle r={14*px} fill={a.planned?'rgba(219,39,119,.12)':ov.whatif?'rgba(219,39,119,.06)':'none'} stroke="#db2777" strokeWidth={1.6*px} strokeDasharray={a.planned?`${3*px} ${2*px}`:undefined}/>
   {a.planned&&<text y={4*px} textAnchor="middle" fontSize={11*px} fill="#db2777" fontWeight={800}>+</text>}
   <g transform={`translate(${13*px},${-10*px})`}><rect width={band==='2.4'?44*px:52*px} height={14*px} rx={4*px} fill="#fff" stroke="#db2777" strokeWidth={0.8*px}/><text x={5*px} y={10*px} fontSize={9.5*px} fill="#9d174d" fontWeight={700}>{`ch ${a.ch[band]}${a.mesh?` · ${a.mesh.quality}`:''}`}</text></g>
   <title>{`${a.name}${a.planned?' (planned — ceiling mount, PoE)':''}\n2.4 GHz ch ${a.ch['2.4']} · 5 GHz ch ${a.ch['5']} · 6 GHz ch ${a.ch['6']}${a.mesh?`\nMesh backhaul: ${a.mesh.rssi} dBm (${a.mesh.quality})`:''}${ov.whatif?'\nDrag to try another position':''}`}</title></g>;})}
  {ov.power&&infra.idfs.filter(i=>i.floor===floor).map((i,n)=>{const z=s.zones?.find(z=>z.id===i.zone);if(!z)return null;const x=s.x+z.x+z.w-12*px,y=s.y+z.y+z.h-12*px;
   return <g key={i.zone} transform={`translate(${x},${y})`}><circle r={9*px} fill={i.ok?'#17a35f':'#dc2626'} stroke="#fff" strokeWidth={1.5*px}/><text y={3.5*px} textAnchor="middle" fontSize={10*px} fill="#fff" fontWeight={800}>{n+1}</text><title>{`${i.name}: PoE ${i.poeW}/${i.budgetW} W · UPS ${i.runtimeMin} min · ${i.heatBtuH} BTU/h`}</title></g>;})}
  {infra.demarc&&floor===1&&<g className="wv-demarc"><title>{infra.demarc.label}</title>{infra.demarc.entries.map((e,i)=><circle key={i} cx={e.x} cy={e.y} r={4*px} fill="#ea580c" stroke="#fff" strokeWidth={px}/>)}</g>}
 </g>;
}
/** Guided empty state shared by the 2D map and the 3D city: what a site is, three illustrated starters, next steps. */
export function EmptyWorld({deviceCount,onAdd,onAuto}:{deviceCount:number;onAdd:(k:SiteKind)=>void;onAuto:()=>void}){
 return <div className="wv-empty" role="dialog" aria-label="Start your world">
  <b>Add your first building</b>
  <p>A <em>site</em> is a real place — a home, an office building or a data center. Everything inside it forms one network, drawn with a dashed boundary; zoom in to see its rooms, closets, racks and devices.</p>
  <div className="wv-starters">{([['home','A house with a fibre ONT, Wi-Fi router and a few rooms of devices.'],['commercial','An office building: MDF, an IDF on every floor, ceiling APs and badge readers.'],['datacenter','A campus with a meet-me room, data halls, power and cooling plants.']] as [SiteKind,string][]).map(([k,why])=>
   <button key={k} className="wv-starter" onClick={()=>onAdd(k)}><StarterArt kind={k}/><span><b>{SITE_STYLE[k].label}</b><small>{why}</small></span></button>)}</div>
  <div className="wv-places"><b>Or build a real place, step by step</b><span>{PLACES.map(p=><button key={p.id} type="button" onClick={()=>window.dispatchEvent(new CustomEvent('atlas:place',{detail:p.id}))}>{p.site.name}</button>)}</span></div>
  <ol className="wv-steps"><li><b>Add a building</b> (above), or build one with the Planner and choose <em>Add to world</em>.</li><li><b>Double-click it</b> to go inside: drag devices into rooms, turn on Wi-Fi and cabling overlays.</li><li><b>Add a second site.</b> Each site's internet edge plugs into the shared <em>ISP POP</em>, which gives it a public address — that is how separate networks reach the internet and each other.</li></ol>
  {deviceCount>0&&<p className="wv-hint">You already have {deviceCount} devices on the network map. <button className="wv-link" onClick={onAuto}>Turn them into sites automatically</button> (groups are split at ISP/WAN nodes).</p>}
 </div>;
}
/** Small illustrations for the empty-state starter cards. */
function StarterArt({kind}:{kind:SiteKind}){
 const c=SITE_STYLE[kind].color;
 return <svg viewBox="0 0 96 64" width="96" height="64" aria-hidden className="wv-starter-art">
  <rect x="0" y="54" width="96" height="10" fill="#e4eedb"/>
  {kind==='home'?<><rect x="22" y="30" width="44" height="26" fill="#f6efe4" stroke="#8c6f55"/><path d="M16 32L44 12L72 32Z" fill="#b5543c"/><rect x="40" y="42" width="9" height="14" fill="#8c6f55"/><rect x="27" y="36" width="9" height="8" fill="#7f98b3"/><rect x="53" y="36" width="9" height="8" fill="#7f98b3"/><circle cx="80" cy="46" r="8" fill="#7fb069"/><rect x="18" y="44" width="6" height="8" fill="#ea580c"/></>
  :kind==='commercial'?<><rect x="30" y="6" width="36" height="50" fill="#dbe7f6" stroke="#5b7fae"/>{[14,22,30,38,46].map(y=><line key={y} x1="30" y1={y} x2="66" y2={y} stroke="#a9c1e0"/>)}{[39,48,57].map(x=><line key={x} x1={x} y1="6" x2={x} y2="56" stroke="#c3d5ec"/>)}<rect x="44" y="48" width="8" height="8" fill="#5b7fae"/><rect x="8" y="40" width="18" height="16" fill="#eef0f2" stroke="#9aa4ac"/><rect x="70" y="36" width="20" height="20" fill="#eef0f2" stroke="#9aa4ac"/></>
  :<><rect x="8" y="26" width="64" height="30" fill="#e9ecef" stroke="#7d8890"/>{[16,30,44,58].map(x=><g key={x}><rect x={x} y="30" width="10" height="7" fill="#cfd5da" stroke="#9aa4ac"/><circle cx={x+5} cy="33.5" r="2.5" fill="#b7c0c7"/></g>)}<rect x="76" y="40" width="14" height="10" fill="#a8b0b6" stroke="#7a848b"/><rect x="77" y="41" width="12" height="2" fill="#e8b84a"/><rect x="4" y="22" width="88" height="36" fill="none" stroke="#6b7680" strokeDasharray="3 2"/></>}
  <rect x="2" y="2" width="92" height="60" rx="8" fill="none" stroke={c} strokeWidth="2" strokeDasharray="6 4"/>
 </svg>;
}
const fit=(t:string,n:number)=>t.length>n?t.slice(0,Math.max(1,Math.floor(n)-1))+'…':t;

function DeviceCard({board,d,site}:{board:Board;d:Device;site?:Site}){
 const rs=roleStyle(d,board),a=hostAddressOf(d),z=site?.zones?.find(x=>x.id===d.zone),rack=board.racks.find(r=>r.id===d.rack);
 const links=board.cables.filter(c=>c.a.device===d.id||c.b.device===d.id);
 const ifIps=Object.entries(d.net?.ifaces??{}).filter(([,f])=>f.ip).slice(0,3).map(([k,f])=>`${k} ${f.ip}`);
 return <div className="wv-devcard">
  <header><span className="wv-role" style={{background:rs.color}}><svg viewBox="0 0 24 24" width="18" height="18"><path d={rs.icon} fill="none" stroke={rs.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"/></svg></span><div><b>{d.name}</b><small>{rs.label}{d.modelKey||d.reference?` · ${(()=>{try{return deviceModelLabel(d);}catch{return d.reference??d.modelKey;}})()}`:''}</small></div></header>
  <dl>
   <div><dt>Place</dt><dd>{site?site.name:'Unassigned'}{z?` · ${z.name}${(site?.floors??1)>1?` · ${z.floor===1||z.floor===undefined?'Ground floor':`Floor ${z.floor}`}`:''}`:''}</dd></div>
   {rack&&<div><dt>Rack</dt><dd>{rack.name} U{d.unit}</dd></div>}
   <div><dt>Address</dt><dd>{a.ip?`${a.ip}${a.gateway?` → gw ${a.gateway}`:''}`:ifIps.length?ifIps.join(', '):'—'}</dd></div>
   <div><dt>Links</dt><dd>{links.length} cable{links.length===1?'':'s'}</dd></div>
   <div><dt>Power</dt><dd>{d.power?'On':'Off'}</dd></div>
  </dl>
 </div>;
}

function Minimap({sites,bounds,view,size,sel,onJump}:{sites:Site[];bounds:Rect;view:View;size:{w:number;h:number};sel?:string;onJump:(x:number,y:number)=>void}){
 const W=170,H=Math.max(70,Math.min(130,W*bounds.h/Math.max(1,bounds.w))),sc=Math.min(W/bounds.w,H/bounds.h);
 const vx=(view.cx-size.w/2/view.k-bounds.x)*sc,vy=(view.cy-size.h/2/view.k-bounds.y)*sc,vw=size.w/view.k*sc,vh=size.h/view.k*sc;
 const jump=(e:React.PointerEvent<SVGSVGElement>)=>{const r=e.currentTarget.getBoundingClientRect();onJump((e.clientX-r.left)/sc+bounds.x,(e.clientY-r.top)/sc+bounds.y);};
 return <svg className="wv-minimap" width={W} height={H} onPointerDown={e=>{e.stopPropagation();jump(e);}} onPointerMove={e=>{if(e.buttons===1)jump(e);}} aria-label="Minimap">
  <rect width={W} height={H} fill="#f3f1ea"/>
  {sites.map(s=><rect key={s.id} x={(s.x-bounds.x)*sc} y={(s.y-bounds.y)*sc} width={Math.max(2,s.w*sc)} height={Math.max(2,s.h*sc)} fill={s.color??SITE_STYLE[s.kind].color} opacity={s.id===sel?1:.7}/>)}
  <rect x={vx} y={vy} width={vw} height={vh} fill="rgba(23,163,95,.08)" stroke="#17a35f" strokeWidth={1.5}/>
 </svg>;
}
export {deviceRole};
