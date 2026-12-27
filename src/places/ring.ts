/* Devices in rings around their switch: how a department reads at a glance on the map. Shared by the places and by "Add many". */
import {type Device} from '../board.ts';
import {panelSpec} from '../panels.ts';
import {labelBox} from '../planner/layout.ts';

/** The space a device takes on the map, name plate included (the same box the planner's layout keeps clear). */
export const footprint=(d:Device):{w:number;h:number}=>{const s=panelSpec(d);return {w:Math.ceil(Math.max(s.w,2*labelBox(d).w-s.w-4)),h:Math.ceil(s.h+52)};};
/** Places for `n` boxes of w × h in concentric rings around a hub box, none overlapping. `radius` is the outer reach. */
export function ringPlaces(n:number,box:{w:number;h:number},hub:{w:number;h:number}={w:380,h:110},gap=26):{at:{x:number;y:number}[];radius:number}{
 const at:{x:number;y:number}[]=[],w=box.w+gap,h=box.h+gap;if(n<=0)return {at,radius:Math.max(hub.w,hub.h)/2};
 const clash=(a:{x:number;y:number},b:{x:number;y:number})=>Math.abs(a.x-b.x)<w&&Math.abs(a.y-b.y)<h;
 const spots=(r:number,k:number)=>Array.from({length:k},(_,i)=>{const t=-Math.PI/2+2*Math.PI*i/k;return {x:Math.round(r*Math.cos(t)),y:Math.round(r*Math.sin(t))};});
 const clearHub=(p:{x:number;y:number})=>Math.abs(p.x)>=(hub.w+w)/2||Math.abs(p.y)>=(hub.h+h)/2;
 let r=(hub.h+h)/2+20,left=n,last:{x:number;y:number}[]=[];
 while(left>0){
  // the most this ring takes: evenly spaced, clear of the hub, of each other and of the ring inside it
  let k=Math.min(left,Math.floor(2*Math.PI*r/Math.min(w,h))),ring:{x:number;y:number}[]=[];
  for(;k>0;k--){ring=spots(r,k);if(ring.every((p,i)=>clearHub(p)&&!last.some(q=>clash(p,q))&&ring.every((q,j)=>j<=i||!clash(p,q))))break;}
  if(k<Math.min(left,3)){r+=30;continue;} // too tight for a ring worth drawing: step out
  at.push(...ring);last=[...last,...ring];left-=k;r+=Math.max(60,Math.min(w,h)*.6);
 }
 return {at,radius:Math.max(...at.map(p=>Math.max(Math.abs(p.x)+w/2,Math.abs(p.y)+h/2)))};
}
