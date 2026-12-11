/* Builder-side half of the city ↔ builder hand-off: the cross-fade that finishes the glide into a building, the
   "World › Site › Room" breadcrumb with "Back to city" that reverses it (src/world/zoom.ts holds the poses), and the
   site frames drawn on the 2D network map (each building's devices inside a labelled boundary in the site's colour). */
import {useEffect,useState,useSyncExternalStore} from 'react';
import {reducedMotion} from '../motion/index.ts';
import {withViewTransition} from '../motion/viewTransition.ts';
import type {Board,Device} from '../board.ts';
import {SITE_STYLE} from './sites.ts';
import {plural} from './grouping.ts';
import {WORLD_MOTION,crumbTrail,worldReturn} from './zoom.ts';
import {computeSiteFrames,type SiteFrameGeom} from './siteFrames.ts';
export function WorldCrumb({onBack,fadeOnly}:{onBack:()=>void;/** UX's "You are here" trail shows the steps: render only the cross-fade */fadeOnly?:boolean}){
 const r=useSyncExternalStore(worldReturn.subscribe,worldReturn.get);
 /* v46: no veil on arrival — the 3D camera settles top-down over the site and the Builder opens on that same framing (one continuous shot) */
 const [fade,setFade]=useState(false);void reducedMotion;
 useEffect(()=>{if(!fade)return;let b=0;const a=requestAnimationFrame(()=>{b=requestAnimationFrame(()=>setFade(false));});return ()=>{cancelAnimationFrame(a);cancelAnimationFrame(b);};},[fade]);
 /* the veil is removed once its fade is over, so a stalled CSS transition (busy compositor) can never leave the Builder washed out */
 const [veil,setVeil]=useState(fade);useEffect(()=>{if(!veil)return;const t=window.setTimeout(()=>setVeil(false),WORLD_MOTION.fade+140);return ()=>clearTimeout(t);},[veil]);
 if(!r)return null;
 const trail=crumbTrail({name:r.siteName},r.zone,'building');
 return <>
  {veil&&<div className={`w3d-xfade fixed${fade?' on instant':''}`} aria-hidden/>}
  {!fadeOnly&&<nav className="world-crumb" aria-label="World breadcrumb">
   <button className="world-crumb-back" onClick={()=>withViewTransition(()=>{worldReturn.back();onBack();})} title="Glide back out of this building to the 3D city">← Back to city</button>
   {trail.map((t,i)=><span key={i} className="world-crumb-step">{i>0&&<span aria-hidden>›</span>}{i===0?<button className="world-crumb-link" onClick={()=>withViewTransition(()=>{worldReturn.back();onBack();})}>{t}</button>:<b aria-current={i===trail.length-1?'location':undefined} title={i===1?'Site opened from the 3D city':'Room / hall'}>{t}</b>}</span>)}
   <button className="world-crumb-x" aria-label="Dismiss breadcrumb" onClick={()=>worldReturn.set(undefined)}>×</button>
  </nav>}
 </>;
}
/** 2D network map: one labelled outline per building (populated buildings hug their devices; empty buildings show a clean
    dashed drop zone so any building created in World is immediately visible and assignable in Network Builder). Pointer-transparent. */
export function SiteFrames({board,box,scale=1,frames:provided,dropTargetSiteId}:{board:Board;box:(d:Device)=>[number,number,number,number];/** on-screen size factor of map labels (--map-s) */scale?:number;/** Optional precomputed frames shared with Builder drag/drop. */frames?:SiteFrameGeom[];/** Highlighted while dragging a device over this building outline. */dropTargetSiteId?:string}){
 const r=useSyncExternalStore(worldReturn.subscribe,worldReturn.get);
 const frames=provided??computeSiteFrames(board,box,scale,r?.siteId);
 if(!frames.length)return null;
 return <g className="site-frames" pointerEvents="none">{frames.map(f=>{const {site:s,devices:ds,empty,label,plate:pl,plateW:lw,hull}=f;
  const c=s.color??SITE_STYLE[s.kind].color,on=r?.siteId===s.id,drop=dropTargetSiteId===s.id;
  const d=hull.length?`M${hull.map(q=>`${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join('L')}Z`:'';
  const cx=(f.bounds.x0+f.bounds.x1)/2,cy=hull.length>=3?(hull[0].y+hull[2].y)/2:(f.bounds.y0+f.bounds.y1)/2;
  return <g key={s.id} className={`site-frame site-outline${on?' on':''}${empty?' empty':''}${drop?' drop-target':''}`} data-site={s.id} data-site-frame={s.id} data-site-name={s.name} data-site-empty={empty?'1':undefined}><title>{empty?`Empty building ${s.name} — drag or assign devices here`:`Outline of the ${plural(ds.length,'device')} in ${s.name}`}</title>
   <path className="site-hull" d={d} fill={c} fillOpacity={drop?.14:on?.06:empty?.04:.03} stroke={c} strokeWidth={2} strokeLinejoin="round" strokeDasharray={on||drop?undefined:empty?'8 6':'12 7'}
    style={drop||on?{stroke:`var(--atlas-hl-color-select,${c})`,strokeWidth:'calc(1.9px * var(--atlas-hl-width,2) * var(--map-s,1))',strokeOpacity:'var(--hl-stroke-opacity,1)'}:{strokeWidth:'calc(2px * var(--map-s,1))'}}/>
   {empty&&<text x={cx} y={cy} textAnchor="middle" dominantBaseline="middle" className="site-empty-hint" fill={c} opacity={drop?1:0.72} fontSize={14*scale} fontWeight={600}>{drop?`Drop to assign to ${s.name}`:'Drop or assign devices here'}</text>}
   {/* the name plate keeps the same on-screen size as device names at every zoom (--map-s), sitting inside the hull's top edge */}
   <g transform={`translate(${pl.x0} ${pl.y1})`}><g className="site-plate" style={{transform:'scale(var(--map-s,1))'}}><rect y={-30} width={lw} height={30} rx={15} fill="#fff" stroke={c} strokeWidth={on||drop?2.5:1.5}/><rect x={10} y={-21} width={10} height={10} rx={3} fill={c}/><text x={27} y={-10} fontSize={16} fontWeight={700} fill="#14232b">{label}</text></g></g>
  </g>;})}</g>;
}
