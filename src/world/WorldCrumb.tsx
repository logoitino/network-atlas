/* Builder-side half of the city ↔ builder hand-off: the cross-fade that finishes the glide into a building, and the
   "Back to city" breadcrumb that reverses it (src/world/zoom.ts holds the poses). */
import {useEffect,useState,useSyncExternalStore} from 'react';
import {reducedMotion} from '../motion/index.ts';
import {worldReturn} from './zoom.ts';
export function WorldCrumb({onBack}:{onBack:()=>void}){
 const r=useSyncExternalStore(worldReturn.subscribe,worldReturn.get);
 const [fade,setFade]=useState(()=>Boolean(r&&Date.now()-r.at<2500&&!reducedMotion()));
 useEffect(()=>{if(!fade)return;let b=0;const a=requestAnimationFrame(()=>{b=requestAnimationFrame(()=>setFade(false));});return ()=>{cancelAnimationFrame(a);cancelAnimationFrame(b);};},[fade]);
 if(!r)return null;
 return <>
  <div className={`w3d-xfade fixed${fade?' on instant':''}`} aria-hidden/>
  <nav className="world-crumb" aria-label="World breadcrumb">
   <button className="world-crumb-back" onClick={()=>{worldReturn.back();onBack();}} title="Glide back out of this building to the 3D city">← Back to city</button>
   <span aria-hidden>›</span><b title="Site opened from the 3D city">{r.siteName}</b>
   <button className="world-crumb-x" aria-label="Dismiss breadcrumb" onClick={()=>worldReturn.set(undefined)}>×</button>
  </nav>
 </>;
}
