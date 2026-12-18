/* Geometry and units for plan sheets: calibration, lengths, areas, architectural formatting, parsing typed lengths and
   snapping. Pure; sheet coordinates are image pixels. */
import type {PlanPt,PlanScale,PlanUnit} from './types.ts';

export const M_PER_FT=0.3048,FT2_PER_M2=1/(M_PER_FT*M_PER_FT);
export const dist=(a:PlanPt,b:PlanPt)=>Math.hypot(b.x-a.x,b.y-a.y);
export const polyLength=(p:readonly PlanPt[])=>p.reduce((s,q,i)=>i?s+dist(p[i-1],q):0,0);
/** Shoelace area of a closed polygon (px²). */
export const polygonArea=(p:readonly PlanPt[])=>Math.abs(p.reduce((s,q,i)=>{const r=p[(i+1)%p.length];return s+q.x*r.y-r.x*q.y;},0))/2;
export const centroid=(p:readonly PlanPt[]):PlanPt=>({x:p.reduce((s,q)=>s+q.x,0)/Math.max(1,p.length),y:p.reduce((s,q)=>s+q.y,0)/Math.max(1,p.length)});
export const bbox=(p:readonly PlanPt[])=>{const xs=p.map(q=>q.x),ys=p.map(q=>q.y),x=Math.min(...xs),y=Math.min(...ys);return {x,y,w:Math.max(...xs)-x,h:Math.max(...ys)-y};};
/** Ray-cast point-in-polygon. */
export function inside(p:PlanPt,poly:readonly PlanPt[]):boolean{let c=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)c=!c;}return c;}

/** Two points a known real distance apart set the drawing's scale (Bluebeam "Calibrate"). */
export function calibrate(a:PlanPt,b:PlanPt,lengthM:number):PlanScale{
 const px=dist(a,b);
 if(px<4)throw new Error('Pick two points at least a few pixels apart.');
 if(!Number.isFinite(lengthM)||lengthM<=0)throw new Error('Enter the real length between the two points.');
 return {a,b,lengthM,pxPerM:px/lengthM};
}
export const pxToM=(px:number,s:PlanScale)=>px/s.pxPerM;
export const px2ToM2=(px2:number,s:PlanScale)=>px2/(s.pxPerM*s.pxPerM);

/** 12' 6" (to the nearest inch) or 3.81 m. */
export function fmtLength(m:number,unit:PlanUnit):string{
 if(!Number.isFinite(m))return '—';
 if(unit==='m')return m>=100?`${m.toFixed(0)} m`:`${m.toFixed(2)} m`;
 const inches=Math.round(m/M_PER_FT*12),ft=Math.floor(inches/12),inch=inches-ft*12;
 return inch?`${ft}' ${inch}"`:`${ft}'`;
}
export const fmtArea=(m2:number,unit:PlanUnit)=>unit==='m'?`${m2.toFixed(1)} m²`:`${Math.round(m2*FT2_PER_M2).toLocaleString('en-US')} ft²`;

/** Typed lengths the way people write them on drawings: 12'6", 12' 6", 12 ft 6 in, 12.5', 150", 3.8 m, 380 cm, 3800 mm.
    A bare number uses the sheet's unit. Returns metres or undefined. */
export function parseLength(text:string,unit:PlanUnit):number|undefined{
 const t=text.trim().toLowerCase().replace(/[’′]/g,"'").replace(/[”″]/g,'"').replace(/\s+/g,' ');
 if(!t)return;
 let m=/^(\d+(?:\.\d+)?) ?(?:'|ft|feet|foot)(?: ?-? ?(\d+(?:\.\d+)?) ?(?:"|in|inch|inches)?)?$/.exec(t);
 if(m)return (+m[1]+(m[2]?+m[2]/12:0))*M_PER_FT;
 if((m=/^(\d+(?:\.\d+)?) ?(?:"|in|inch|inches)$/.exec(t)))return +m[1]/12*M_PER_FT;
 if((m=/^(\d+(?:\.\d+)?) ?(m|cm|mm)$/.exec(t)))return +m[1]/({m:1,cm:100,mm:1000}[m[2] as 'm'|'cm'|'mm']);
 if((m=/^(\d+(?:\.\d+)?)$/.exec(t)))return unit==='ft'?+m[1]*M_PER_FT:+m[1];
}

/** Ortho locks to horizontal / vertical from the previous point (like F8 in AutoCAD, Shift in Bluebeam); a nearby
    existing vertex wins over ortho so traced corners close exactly. */
export function snapPoint(p:PlanPt,o:{prev?:PlanPt;ortho?:boolean;vertices?:readonly PlanPt[];tolPx?:number}={}):{pt:PlanPt;snapped?:'vertex'|'ortho'}{
 const tol=o.tolPx??8;
 let best:PlanPt|undefined,bd=tol;
 for(const v of o.vertices??[]){const d=dist(p,v);if(d<=bd){bd=d;best=v;}}
 if(best)return {pt:{x:best.x,y:best.y},snapped:'vertex'};
 if(o.ortho&&o.prev){const dx=Math.abs(p.x-o.prev.x),dy=Math.abs(p.y-o.prev.y);return {pt:dx>=dy?{x:p.x,y:o.prev.y}:{x:o.prev.x,y:p.y},snapped:'ortho'};}
 return {pt:p};
}
/** Shortest distance from a point to a segment, for hit-testing lines. */
export function segDist(p:PlanPt,a:PlanPt,b:PlanPt):number{const l2=(b.x-a.x)**2+(b.y-a.y)**2;if(!l2)return dist(p,a);const t=Math.max(0,Math.min(1,((p.x-a.x)*(b.x-a.x)+(p.y-a.y)*(b.y-a.y))/l2));return dist(p,{x:a.x+t*(b.x-a.x),y:a.y+t*(b.y-a.y)});}
