/* Pure 2D Network Builder building-outline geometry, drop-to-assign hit testing, and World unassigned visibility.
   Shared between SiteFrames (WorldCrumb.tsx), Builder.tsx (addDevice + drag-and-drop), WorldView.tsx, and World3D.tsx. */
import type {Board,Device,Site} from '../board.ts';
import {devicesIn} from './sites.ts';
import {moveDeviceToSite,outlineHull,outsideDevices,plural} from './grouping.ts';

export type MapRect={x0:number;y0:number;x1:number;y1:number};
export type SiteFrameGeom={
 site:Site;
 devices:Device[];
 empty:boolean;
 label:string;
 plate:MapRect;
 plateW:number;
 hull:{x:number;y:number}[];
 bounds:MapRect;
};

const hits=(a:MapRect,b:MapRect)=>a.x0<b.x1&&a.x1>b.x0&&a.y0<b.y1&&a.y1>b.y0;
const rectBounds=(pts:readonly {x:number;y:number}[]):MapRect=>{
 let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
 for(const p of pts){if(p.x<x0)x0=p.x;if(p.y<y0)y0=p.y;if(p.x>x1)x1=p.x;if(p.y>y1)y1=p.y;}
 return {x0,y0,x1,y1};
};
function pointInPoly(x:number,y:number,poly:readonly {x:number;y:number}[]):boolean{
 let inside=false;
 for(let i=0,j=poly.length-1;i<poly.length;j=i++){
  const xi=poly[i].x,yi=poly[i].y,xj=poly[j].x,yj=poly[j].y;
  if(((yi>y)!==(yj>y))&&(x<((xj-xi)*(y-yi))/(yj-yi)+xi))inside=!inside;
 }
 return inside;
}

/** Compute a labelled 2D map outline for EVERY building in `board.sites` — both populated buildings (rounded hull around
    their devices and labels) and empty buildings (non-overlapping dashed drop zones placed clear of existing gear). */
export function computeSiteFrames(board:Board,box:(d:Device)=>[number,number,number,number],scale=1,activeSiteId?:string):SiteFrameGeom[]{
 const sites=board.sites??[];if(!sites.length)return [];
 const fs=11*scale,pad=10*Math.max(1,scale*.7);
 type Pop={s:Site;ds:Device[];lab:[number,number,number,number][];top:number;x0:number;x1:number};
 const pop:Pop[]=[],emptySites:Site[]=[];
 for(const s of sites){
  const ds=devicesIn(board,s.id);
  if(!ds.length){emptySites.push(s);continue;}
  const bs=ds.map(box);
  const lab=ds.map((d,i)=>{const b=bs[i];return [b[0]-4,b[1]-fs*1.5-14,Math.max(b[2],b[0]+(d.name.length+8)*fs*.58+20*scale)+4,b[3]+fs*1.5+12] as [number,number,number,number];});
  pop.push({s,ds,lab,top:Math.min(...lab.map(b=>b[1])),x0:Math.min(...lab.map(b=>b[0])),x1:Math.max(...lab.map(b=>b[2]))});
 }
 const order=[...pop].sort((p,q)=>Number(q.s.id===activeSiteId)-Number(p.s.id===activeSiteId));
 const placed:MapRect[]=[],at=new Map<string,MapRect>();
 for(const f of order){
  const label=`${f.s.name} · ${plural(f.ds.length,'device')}`,lw=(label.length*9.4+38)*scale,lh=30*scale;
  const others=board.devices.filter(d=>d.site!==f.s.id&&!d.stackOn).map(box).map(b=>({x0:b[0]-6,y0:b[1]-26,x1:b[2]+6,y1:b[3]+6}));
  const y1=f.top-fs*1.6-6,y0=y1-lh;
  let q:MapRect={x0:f.x0,y0,x1:f.x0+lw,y1};
  const areas=pop.filter(o=>o!==f).flatMap(o=>o.lab.map(b=>({x0:b[0]-pad,y0:b[1]-pad,x1:b[2]+pad,y1:b[3]+pad})));
  let found=false;
  for(const strict of [true,false]){
   for(let x=f.x0;x<=Math.max(f.x0,f.x1-lw);x+=Math.max(40,lw/4)){
    const c={x0:x,y0,x1:x+lw,y1};
    if(!others.some(o=>hits(c,o))&&!placed.some(o=>hits(c,o))&&(!strict||!areas.some(o=>hits(c,o)))){q=c;found=true;break;}
   }
   if(found)break;
  }
  placed.push(q);at.set(f.s.id,q);
 }
 const out:SiteFrameGeom[]=[];
 const occupied:MapRect[]=[];
 for(const f of pop){
  const pl=at.get(f.s.id)!,label=`${f.s.name} · ${plural(f.ds.length,'device')}`,plateW=label.length*9.4+38;
  const pts=[...f.lab,[pl.x0,pl.y0,pl.x1,pl.y1]].flatMap(b=>[{x:b[0],y:b[1]},{x:b[2],y:b[1]},{x:b[2],y:b[3]},{x:b[0],y:b[3]}]);
  const hull=outlineHull(pts,pad,5),bounds=hull.length?rectBounds(hull):pl;
  occupied.push({x0:bounds.x0-24,y0:bounds.y0-24,x1:bounds.x1+24,y1:bounds.y1+24});
  out.push({site:f.s,devices:f.ds,empty:false,label,plate:pl,plateW,hull,bounds});
 }
 for(const d of board.devices){if(!d.stackOn){const b=box(d);occupied.push({x0:b[0]-28,y0:b[1]-48,x1:b[2]+28,y1:b[3]+28});}}
 // Place each empty building as a clean dashed drop zone clear of every populated building and loose device
 const W=340,H=200,GAP=48;
 const baseX=occupied.length?Math.min(...occupied.map(r=>r.x0)):120;
 const baseY=occupied.length?Math.max(100,Math.min(...occupied.map(r=>r.y0))):110;
 for(const s of emptySites){
  const label=`${s.name} · 0 devices`,plateW=label.length*9.4+38,lw=plateW*scale,lh=30*scale;
  const boxW=Math.max(W,lw+32);
  let chosen:MapRect={x0:baseX,y0:baseY,x1:baseX+boxW,y1:baseY+H};
  outer:for(let row=0;row<30;row++){
   for(let col=0;col<8;col++){
    const x0=Math.round(baseX+col*(boxW+GAP)),y0=Math.round(baseY+row*(H+lh+GAP));
    const cand:MapRect={x0,y0:y0-lh-10,x1:x0+boxW,y1:y0+H};
    if(!occupied.some(o=>hits(cand,o))){chosen={x0,y0,x1:x0+boxW,y1:y0+H};break outer;}
   }
  }
  const pl:MapRect={x0:chosen.x0+12,y0:chosen.y0-lh-4,x1:chosen.x0+12+lw,y1:chosen.y0-4};
  const hull=[{x:chosen.x0,y:chosen.y0},{x:chosen.x1,y:chosen.y0},{x:chosen.x1,y:chosen.y1},{x:chosen.x0,y:chosen.y1}];
  const bounds:MapRect={x0:chosen.x0,y0:pl.y0,x1:chosen.x1,y1:chosen.y1};
  occupied.push({x0:bounds.x0-20,y0:bounds.y0-20,x1:bounds.x1+20,y1:bounds.y1+20});
  out.push({site:s,devices:[],empty:true,label,plate:pl,plateW,hull,bounds});
 }
 return out;
}

/** Find which building outline contains map point (x, y); prefers the smallest matching frame if two overlap. */
export function siteFrameAtPoint(frames:readonly SiteFrameGeom[],x:number,y:number):SiteFrameGeom|undefined{
 let best:SiteFrameGeom|undefined,bestArea=Infinity;
 for(const f of frames){
  if(x<f.bounds.x0||x>f.bounds.x1||y<f.bounds.y0||y>f.bounds.y1)continue;
  const inside=f.hull.length>=3?pointInPoly(x,y,f.hull):true;
  if(!inside)continue;
  const area=(f.bounds.x1-f.bounds.x0)*(f.bounds.y1-f.bounds.y0);
  if(area<bestArea){best=f;bestArea=area;}
 }
 return best;
}

/** Assign or unassign a device based on which building outline it was dropped into on the 2D Network Builder canvas. */
export function assignDeviceByDrop(board:Board,deviceId:string,targetSiteId:string|null):{board:Board;changed:boolean;message:string}{
 const dev=board.devices.find(d=>d.id===deviceId);
 if(!dev)return {board,changed:false,message:''};
 const cur=dev.site??null;
 if(cur===targetSiteId)return {board,changed:false,message:''};
 const r=moveDeviceToSite(board,deviceId,targetSiteId);
 return {board:r.board,changed:r.board!==board,message:r.message};
}

/** Devices without an assigned building are hidden in World (2D & 3D) unless the user opts in with the checkbox. */
export function visibleOutsideDevices(board:Board,showUnassigned:boolean):Device[]{
 return showUnassigned?outsideDevices(board):[];
}
