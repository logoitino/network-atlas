/* Pure view maths for the world map (shared by WorldView and tests). */
import type {Site} from '../board.ts';
export type Rect={x:number;y:number;w:number;h:number};
export type View={cx:number;cy:number;k:number};
export const MIN_K=0.02,MAX_K=8,PANEL=336,PAD=48,LABEL_ROOM=60;
const clamp=(v:number,a:number,b:number)=>Math.min(b,Math.max(a,v));
/** Union of site rectangles plus room for the constant-size labels above them (world units). */
export function sitesBounds(sites:readonly Pick<Site,'x'|'y'|'w'|'h'>[]):Rect|undefined{
 if(!sites.length)return;
 const x=Math.min(...sites.map(s=>s.x))-30,y=Math.min(...sites.map(s=>s.y))-30,r=Math.max(...sites.map(s=>s.x+s.w))+30,b=Math.max(...sites.map(s=>s.y+s.h))+30;
 return {x,y,w:r-x,h:b-y};
}
/** View that shows `r` inside a viewport of `size`, leaving `inset` px on the right for the docked panel,
    PAD px around and `LABEL_ROOM` px at the top for labels. */
export function fitView(r:Rect,size:{w:number;h:number},inset=0):View{
 const aw=Math.max(120,size.w-inset-2*PAD),ah=Math.max(120,size.h-2*PAD-LABEL_ROOM);
 const k=clamp(Math.min(aw/Math.max(1,r.w),ah/Math.max(1,r.h)),MIN_K,MAX_K);
 // centre of the free area (left of the panel, below the label band) shows the centre of r
 const fx=(size.w-inset)/2,fy=LABEL_ROOM+(size.h-LABEL_ROOM)/2;
 return {cx:r.x+r.w/2-(fx-size.w/2)/k,cy:r.y+r.h/2-(fy-size.h/2)/k,k};
}
export const toScreen=(v:View,size:{w:number;h:number},x:number,y:number)=>({x:(x-v.cx)*v.k+size.w/2,y:(y-v.cy)*v.k+size.h/2});
