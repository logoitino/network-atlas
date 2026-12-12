/* Pure multi-floor floor-plan & building-editor model (1 world unit = 0.1 m).
   Supports per-floor compressed inline raster backdrops (WebP/JPEG/PNG), 2-point scale calibration,
   multi-floor stacking onto one Site, interactive rooms, wall openings (doors/windows), custom walls,
   and aligned vertical cores (elevators, stairs, telecom risers). */
import {key,type Board,type Site,type SiteFloorPlan,type SiteOpening,type SiteWall,type SiteWallMaterial,type SiteZone,type SiteZoneKind} from '../board.ts';

/** Max serialized data-URL length per floor (~260 KB raw -> ~350 KB base64) so multi-story saves fit comfortably in localStorage & .json exports. */
export const MAX_FLOORPLAN_DATA_URL_LEN=350_000;
const SAFE_DATA_URL=/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;
const round1=(n:number)=>Math.round(n*10)/10;

export const isSafeFloorPlanDataUrl=(u:string):boolean=>typeof u==='string'&&u.length<=MAX_FLOORPLAN_DATA_URL_LEN&&SAFE_DATA_URL.test(u);
export const feetToMeters=(ft:number):number=>ft*0.3048;
/** Snap a site-local coordinate to an architectural grid (default 5 world units = 0.5 m) so traced rooms/walls align cleanly. */
export const snapUnit=(n:number,step=5):number=>step>0?round1(Math.round(n/step)*step):round1(n);
export const snapRect=(r:{x:number;y:number;w:number;h:number},step=5):{x:number;y:number;w:number;h:number}=>{
 const x=snapUnit(r.x,step),y=snapUnit(r.y,step);
 return {x,y,w:Math.max(step>0?step*2:8,snapUnit(r.w,step)),h:Math.max(step>0?step*2:8,snapUnit(r.h,step))};
};

/** Compute source pixels per world unit (1 unit = 0.1 m) from a two-point reference span. */
export function calibrateScale(p1:{x:number;y:number},p2:{x:number;y:number},realMeters:number):{pxPerUnit:number;metersPerPx:number;widthUnits:(px:number)=>number;heightUnits:(px:number)=>number}{
 const px=Math.hypot(p2.x-p1.x,p2.y-p1.y);
 if(px<1e-3)throw new Error('Pick two distinct points on the floor plan.');
 if(!Number.isFinite(realMeters)||realMeters<=0)throw new Error('Enter a positive real-world length.');
 const units=realMeters*10; // 1 world unit = 0.1 m
 const pxPerUnit=px/units;
 return {pxPerUnit,metersPerPx:realMeters/px,widthUnits:w=>round1(w/pxPerUnit),heightUnits:h=>round1(h/pxPerUnit)};
}

/** Site-relative rectangle occupied by a floor plan backdrop (world units). */
export function floorPlanBounds(fp:Pick<SiteFloorPlan,'widthPx'|'heightPx'|'pxPerUnit'|'offsetX'|'offsetY'>):{x:number;y:number;w:number;h:number}{
 const pxu=Math.max(0.05,fp.pxPerUnit);
 return {x:fp.offsetX??0,y:fp.offsetY??0,w:round1(fp.widthPx/pxu),h:round1(fp.heightPx/pxu)};
}

const mapSite=(board:Board,siteId:string,fn:(s:Site)=>Site):Board=>{
 const sites=board.sites??[];
 if(!sites.some(s=>s.id===siteId))return board;
 return {...board,sites:sites.map(s=>s.id===siteId?fn(s):s)};
};

/** Expand site.w / site.h if a floor plan or room extends beyond the current footprint (keeps existing origin stable). */
function growFor(s:Site,maxX:number,maxY:number):{w:number;h:number}{
 return {w:Math.max(s.w,Math.ceil(maxX+10)),h:Math.max(s.h,Math.ceil(maxY+10))};
}

/** Pin single-story template zones (floor: undefined) to floor 1 before adding upper floors so Ground Floor rooms never leak onto Floor 2+. */
const pinGroundZones=(zones:readonly SiteZone[]|undefined):SiteZone[]|undefined=>
 zones?.map(z=>z.kind!=='yard'&&z.floor===undefined?{...z,floor:1}:z);

/** Attach or replace a compressed floor plan on a specific floor of an existing building (combines separate floor uploads into one Site). */
export function attachFloorPlan(board:Board,siteId:string,floor:number,plan:Omit<SiteFloorPlan,'floor'>):Board{
 const f=Math.max(1,Math.min(200,Math.round(floor)));
 if(!isSafeFloorPlanDataUrl(plan.dataUrl))throw new Error('Floor plan must be a compressed WebP, JPEG, or PNG image within the size limit.');
 if(!(plan.widthPx>0&&plan.heightPx>0&&plan.pxPerUnit>0))throw new Error('Floor plan dimensions and scale must be positive.');
 const entry:SiteFloorPlan={floor:f,dataUrl:plan.dataUrl,widthPx:Math.round(plan.widthPx),heightPx:Math.round(plan.heightPx),pxPerUnit:plan.pxPerUnit,offsetX:plan.offsetX??0,offsetY:plan.offsetY??0,opacity:plan.opacity??0.65,visible:plan.visible??true,...(plan.label?{label:plan.label.slice(0,40)}:{}),...(plan.heightM?{heightM:plan.heightM}:{})};
 return mapSite(board,siteId,s=>{
  const plans=[...(s.floorPlans??[]).filter(p=>p.floor!==f),entry].sort((a,b)=>a.floor-b.floor);
  const b=floorPlanBounds(entry),size=growFor(s,b.x+b.w,b.y+b.h);
  const nextFloors=Math.max(s.floors??1,f);
  const zones=nextFloors>1?pinGroundZones(s.zones):s.zones;
  return {...s,...size,floors:nextFloors,floorPlans:plans,...(zones?{zones}:{})};
 });
}

/** Update alignment offset, scale, opacity, visibility, or label on an attached floor plan. */
export function updateFloorPlan(board:Board,siteId:string,floor:number,patch:Partial<Omit<SiteFloorPlan,'floor'|'dataUrl'>>):Board{
 return mapSite(board,siteId,s=>{
  const plans=(s.floorPlans??[]).map(p=>p.floor!==floor?p:{...p,...patch,...(patch.opacity!==undefined?{opacity:Math.max(0,Math.min(1,patch.opacity))}:{})});
  const target=plans.find(p=>p.floor===floor);
  const size=target?growFor(s,floorPlanBounds(target).x+floorPlanBounds(target).w,floorPlanBounds(target).y+floorPlanBounds(target).h):{w:s.w,h:s.h};
  return {...s,...size,floorPlans:plans};
 });
}

/** Remove an attached floor plan backdrop (keeps traced rooms and placed devices intact). */
export function removeFloorPlan(board:Board,siteId:string,floor:number):Board{
 return mapSite(board,siteId,s=>{
  const plans=(s.floorPlans??[]).filter(p=>p.floor!==floor);
  const {floorPlans:_fp,...rest}=s;void _fp;
  return plans.length?{...rest,floorPlans:plans}:rest;
 });
}

/** Add a new story to a building (pinning Ground Floor rooms to floor 1 and copying aligned vertical shafts). */
export function addFloorToSite(board:Board,siteId:string,_label?:string):Board{
 return mapSite(board,siteId,s=>{
  const cur=Math.max(1,s.floors??1);if(cur>=200)return s;
  const nextFloor=cur+1;
  const base=pinGroundZones(s.zones)??[];
  const existingIds=new Set(base.map(z=>z.id));
  const shafts=base.filter(z=>z.shaftId&&(z.floor??1)===1);
  const clones:SiteZone[]=shafts.map(z=>({...z,id:`${z.shaftId}-f${nextFloor}`,floor:nextFloor})).filter(z=>!existingIds.has(z.id));
  return {...s,floors:nextFloor,zones:[...base,...clones]};
 });
}

/** Copy non-yard, non-shaft rooms and their openings from one floor onto another (great for identical multi-story office plates).
    Skips vertical shaft zones (elevator/stairs/riser) that already exist on `toFloor` so cores are never duplicated. */
export function copyFloorRooms(board:Board,siteId:string,fromFloor:number,toFloor:number):{board:Board;copied:number}{
 const src=Math.max(1,Math.min(200,Math.round(fromFloor))),dst=Math.max(1,Math.min(200,Math.round(toFloor)));
 if(src===dst)return {board,copied:0};
 const site=board.sites?.find(s=>s.id===siteId);if(!site)return {board,copied:0};
 const baseZones=pinGroundZones(site.zones)??[];
 const existingShafts=new Set(baseZones.filter(z=>(z.floor??1)===dst&&z.shaftId).map(z=>z.shaftId!));
 const roomSig=(z:SiteZone)=>`${z.name}|${z.kind}|${z.x}|${z.y}|${z.w}|${z.h}`;
 const existingSigs=new Set(baseZones.filter(z=>(z.floor??1)===dst).map(roomSig));
 const srcRooms=baseZones.filter(z=>z.kind!=='yard'&&(z.floor??1)===src&&!(z.shaftId&&existingShafts.has(z.shaftId))&&!existingSigs.has(roomSig(z)));
 if(!srcRooms.length)return {board,copied:0};
 const idMap=new Map<string,string>();
 const clonedZones:SiteZone[]=srcRooms.map(z=>{
  const nid=z.shaftId?`${z.shaftId}-f${dst}`:`rm-${key().slice(0,8)}`;
  idMap.set(z.id,nid);
  return {...z,id:nid,floor:dst};
 });
 const clonedOpens:SiteOpening[]=(site.openings??[]).filter(o=>o.floor===src&&(!o.zoneId||idMap.has(o.zoneId))).map(o=>({
  ...o,id:`op-${key().slice(0,8)}`,floor:dst,...(o.zoneId&&idMap.has(o.zoneId)?{zoneId:idMap.get(o.zoneId)!}:{}),
 }));
 const next=mapSite(board,siteId,s=>({
  ...s,
  floors:Math.max(s.floors??1,dst),
  zones:[...baseZones,...clonedZones],
  openings:[...(s.openings??[]),...clonedOpens],
 }));
 return {board:next,copied:clonedZones.length};
}

/** Add a traced or stamped room to a specific floor of a building. */
export function addRoom(board:Board,siteId:string,room:{name:string;kind:SiteZoneKind;x:number;y:number;w:number;h:number;floor?:number;shaftId?:string}):{board:Board;zone:SiteZone}{
 const f=Math.max(1,Math.min(200,Math.round(room.floor??1)));
 const zone:SiteZone={id:`rm-${key().slice(0,8)}`,name:room.name.trim().slice(0,60)||'Room',kind:room.kind,x:round1(room.x),y:round1(room.y),w:Math.max(8,round1(room.w)),h:Math.max(8,round1(room.h)),floor:f,...(room.shaftId?{shaftId:room.shaftId}:{})};
 const next=mapSite(board,siteId,s=>{
  const size=growFor(s,zone.x+zone.w,zone.y+zone.h),nextFloors=Math.max(s.floors??1,f);
  const base=nextFloors>1?(pinGroundZones(s.zones)??[]):(s.zones??[]);
  return {...s,...size,floors:nextFloors,zones:[...base,zone]};
 });
 return {board:next,zone};
}

/** Update a room's name, kind, or rectangle. */
export function updateRoom(board:Board,siteId:string,zoneId:string,patch:Partial<Pick<SiteZone,'name'|'kind'|'x'|'y'|'w'|'h'>>):Board{
 return mapSite(board,siteId,s=>({...s,zones:(s.zones??[]).map(z=>z.id===zoneId?{...z,...patch,...(patch.name?{name:patch.name.trim().slice(0,60)||z.name}:{})}:z)}));
}

/** Delete a room and clear any device/rack zone pointers referencing it (gear stays in the building). */
export function deleteRoom(board:Board,siteId:string,zoneId:string):Board{
 const next=mapSite(board,siteId,s=>({...s,zones:(s.zones??[]).filter(z=>z.id!==zoneId),openings:(s.openings??[]).filter(o=>o.zoneId!==zoneId)}));
 return {
  ...next,
  devices:next.devices.map(d=>d.site===siteId&&d.zone===zoneId?(({zone:_z,...r})=>r)(d) as typeof d:d),
  racks:next.racks.map(r=>r.site===siteId&&r.zone===zoneId?(({zone:_z,...rest})=>rest)(r) as typeof r:r),
 };
}

/** Stamp a vertical core (elevator, stairwell, or telecom riser), optionally stacked at the exact same (x,y) across all floors. */
export function stampVerticalCore(board:Board,siteId:string,core:{kind:'elevator'|'stairs'|'riser';name:string;x:number;y:number;w:number;h:number;floor?:number},stackAllFloors=true):Board{
 const site=board.sites?.find(s=>s.id===siteId);if(!site)return board;
 const totalFloors=Math.min(200,Math.max(1,site.floors??1,Math.round(core.floor??1)));
 const shaftId=`shaft-${core.kind}-${key().slice(0,6)}`;
 const cw=Math.max(10,round1(core.w)),ch=Math.max(10,round1(core.h)),cx=round1(core.x),cy=round1(core.y);
 const floors=stackAllFloors?Array.from({length:totalFloors},(_,i)=>i+1):[Math.min(200,Math.max(1,Math.round(core.floor??1)))];
 return mapSite(board,siteId,s=>{
  const base=totalFloors>1?(pinGroundZones(s.zones)??[]):(s.zones??[]);
  const added:SiteZone[]=floors.map(f=>({id:`${shaftId}-f${f}`,name:core.name.trim().slice(0,60)||core.kind,kind:core.kind,x:cx,y:cy,w:cw,h:ch,floor:f,shaftId}));
  const size=growFor(s,cx+cw,cy+ch);
  return {...s,...size,floors:Math.max(s.floors??1,totalFloors),zones:[...base,...added]};
 });
}

/** Place a door, double-door, window, or arch on a floor (snapped to a wall edge). */
export function addOpening(board:Board,siteId:string,o:Omit<SiteOpening,'id'>):{board:Board;opening:SiteOpening}{
 const opening:SiteOpening={id:`op-${key().slice(0,8)}`,floor:Math.max(1,Math.round(o.floor)),kind:o.kind,x:round1(o.x),y:round1(o.y),edge:o.edge,widthM:Math.max(0.5,Math.min(8,o.widthM)),...(o.zoneId?{zoneId:o.zoneId}:{})};
 return {board:mapSite(board,siteId,s=>({...s,floors:Math.max(s.floors??1,opening.floor),openings:[...(s.openings??[]),opening]})),opening};
}

export function deleteOpening(board:Board,siteId:string,openingId:string):Board{
 return mapSite(board,siteId,s=>({...s,openings:(s.openings??[]).filter(o=>o.id!==openingId)}));
}

/** Add a persistent traced structural wall (drives both 3D cutaway partitions and Wi-Fi attenuation). */
export function addSiteWall(board:Board,siteId:string,w:{floor:number;x1:number;y1:number;x2:number;y2:number;material:SiteWallMaterial}):{board:Board;wall:SiteWall}{
 const wall:SiteWall={id:`wl-${key().slice(0,8)}`,floor:Math.max(1,Math.round(w.floor)),x1:round1(w.x1),y1:round1(w.y1),x2:round1(w.x2),y2:round1(w.y2),material:w.material};
 return {board:mapSite(board,siteId,s=>({...s,floors:Math.max(s.floors??1,wall.floor),walls:[...(s.walls??[]),wall]})),wall};
}

export function deleteSiteWall(board:Board,siteId:string,wallId:string):Board{
 return mapSite(board,siteId,s=>({...s,walls:(s.walls??[]).filter(w=>w.id!==wallId)}));
}

/** Browser-only helper: rasterize & compress an uploaded floor-plan image (PNG/JPG/WebP/SVG) into a compact inline WebP/JPEG data URL.
    Rasterizing through <canvas> keeps localStorage & .json exports small AND strips any scriptable SVG payload. */
export async function compressFloorImage(file:Blob,maxDim=1400):Promise<{dataUrl:string;widthPx:number;heightPx:number}>{
 const url=URL.createObjectURL(file);
 try{
  const img=await new Promise<HTMLImageElement>((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>rej(new Error('Could not decode floor plan image.'));i.src=url;});
  const natW=img.naturalWidth||img.width||800,natH=img.naturalHeight||img.height||600;
  const scale=Math.min(1,maxDim/Math.max(natW,natH));
  let w=Math.max(1,Math.round(natW*scale)),h=Math.max(1,Math.round(natH*scale));
  const canvas=document.createElement('canvas');
  const encode=(cw:number,ch:number,mime:string,q:number)=>{canvas.width=cw;canvas.height=ch;const g=canvas.getContext('2d')!;g.fillStyle='#ffffff';g.fillRect(0,0,cw,ch);g.drawImage(img,0,0,cw,ch);return canvas.toDataURL(mime,q);};
  for(const [dimScale,q] of [[1,0.78],[1,0.62],[0.75,0.6],[0.55,0.52]] as const){
   const cw=Math.max(1,Math.round(w*dimScale)),ch=Math.max(1,Math.round(h*dimScale));
   let out=encode(cw,ch,'image/webp',q);
   if(!out.startsWith('data:image/webp'))out=encode(cw,ch,'image/jpeg',q);
   if(out.length<=MAX_FLOORPLAN_DATA_URL_LEN)return {dataUrl:out,widthPx:cw,heightPx:ch};
  }
  const fallback=encode(Math.max(1,Math.round(w*0.4)),Math.max(1,Math.round(h*0.4)),'image/jpeg',0.45);
  if(fallback.length>MAX_FLOORPLAN_DATA_URL_LEN)throw new Error('Floor plan is still too large after compression.');
  return {dataUrl:fallback,widthPx:canvas.width,heightPx:canvas.height};
 }finally{URL.revokeObjectURL(url);}
}

/** Browser-only helper: rotate an existing inline floor plan image clockwise by 90°/180°/270° and keep it within the inline size cap. */
export async function rotateFloorPlanImage(dataUrl:string,cwDegrees:90|180|270=90):Promise<{dataUrl:string;widthPx:number;heightPx:number}>{
 const img=await new Promise<HTMLImageElement>((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>rej(new Error('Could not rotate floor plan image.'));i.src=dataUrl;});
 const sw=img.naturalWidth||img.width||800,sh=img.naturalHeight||img.height||600;
 const swap=cwDegrees===90||cwDegrees===270;
 const dw=swap?sh:sw,dh=swap?sw:sh;
 const canvas=document.createElement('canvas');
 const render=(s:number,mime:string,q:number)=>{
  const cw=Math.max(1,Math.round(dw*s)),ch=Math.max(1,Math.round(dh*s));
  canvas.width=cw;canvas.height=ch;
  const g=canvas.getContext('2d')!;
  g.fillStyle='#ffffff';g.fillRect(0,0,cw,ch);
  g.translate(cw/2,ch/2);g.rotate(cwDegrees*Math.PI/180);
  g.drawImage(img,-(swap?ch:cw)/2,-(swap?cw:ch)/2,swap?ch:cw,swap?cw:ch);
  return {out:canvas.toDataURL(mime,q),w:cw,h:ch};
 };
 for(const [s,q] of [[1,0.78],[1,0.62],[0.78,0.58],[0.55,0.5]] as const){
  let r=render(s,'image/webp',q);
  if(!r.out.startsWith('data:image/webp'))r=render(s,'image/jpeg',q);
  if(r.out.length<=MAX_FLOORPLAN_DATA_URL_LEN)return {dataUrl:r.out,widthPx:r.w,heightPx:r.h};
 }
 const fb=render(0.45,'image/jpeg',0.45);
 if(fb.out.length>MAX_FLOORPLAN_DATA_URL_LEN)throw new Error('Rotated floor plan exceeded size limit.');
 return {dataUrl:fb.out,widthPx:fb.w,heightPx:fb.h};
}
