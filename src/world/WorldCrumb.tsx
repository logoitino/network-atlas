/* Builder-side half of the city ↔ builder hand-off: the cross-fade that finishes the glide into a building, the
   "World › Site › Room" breadcrumb with "Back to city" that reverses it (src/world/zoom.ts holds the poses), and the
   site frames drawn on the 2D network map (each building's devices inside a labelled boundary in the site's colour). */
import {useEffect,useState,useSyncExternalStore} from 'react';
import {reducedMotion} from '../motion/index.ts';
import {withViewTransition} from '../motion/viewTransition.ts';
import type {Board,Device} from '../board.ts';
import {SITE_STYLE,devicesIn} from './sites.ts';
import {outlineHull,plural} from './grouping.ts';
import {WORLD_MOTION,crumbTrail,worldReturn} from './zoom.ts';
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
/** 2D network map: one labelled outline per building around its devices ("DC-East · 214 devices"); the site opened from the
    city is emphasised. `box` gives a device's drawn extent in map coordinates. Pointer-transparent. */
export function SiteFrames({board,box,scale=1}:{board:Board;box:(d:Device)=>[number,number,number,number];/** on-screen size factor of map labels (--map-s) */scale?:number}){
 const r=useSyncExternalStore(worldReturn.subscribe,worldReturn.get);
 const sites=board.sites??[];if(!sites.length)return null;
 type R={x0:number;y0:number;x1:number;y1:number};
 const hit=(q:R,o:R)=>q.x0<o.x1&&q.x1>o.x0&&q.y0<o.y1&&q.y1>o.y0;
 // v49: the outline is a rounded hull hugging the site's devices AND their names (not a padded rectangle), with the site's
 // name plate tucked into its top edge; the opened site is drawn in the highlight colour / width / opacity (Settings ▸ Highlights)
 const fs=11*scale,pad=10*Math.max(1,scale*.7);
 const frames=sites.map(s=>{const ds=devicesIn(board,s.id);if(!ds.length)return null;const bs=ds.map(box);
  const lab=ds.map((d,i)=>{const b=bs[i];return [b[0]-4,b[1]-fs*1.5-14,Math.max(b[2],b[0]+(d.name.length+8)*fs*.58+20*scale)+4,b[3]+fs*1.5+12];}); /* a name may sit a line above or below its chassis */
  return {s,ds,lab,top:Math.min(...lab.map(b=>b[1])),x0:Math.min(...lab.map(b=>b[0])),x1:Math.max(...lab.map(b=>b[2]))};}).filter((f):f is NonNullable<typeof f>=>Boolean(f));
 // plates: the opened site first; each takes the first spot along the top of its content clear of other sites' devices and plates
 const order=[...frames].sort((p,q)=>Number(q.s.id===r?.siteId)-Number(p.s.id===r?.siteId));const placed:R[]=[];const at=new Map<string,R>();
 for(const f of order){const label=`${f.s.name} · ${plural(f.ds.length,'device')}`,lw=(label.length*9.4+38)*scale,lh=30*scale,others=board.devices.filter(d=>d.site!==f.s.id&&!d.stackOn).map(box).map(b=>({x0:b[0]-6,y0:b[1]-26,x1:b[2]+6,y1:b[3]+6}));
  const y1=f.top-fs*1.6-6,y0=y1-lh; /* one more name-line of room: a name the label nudge lifts a line still clears the plate */let q:R={x0:f.x0,y0,x1:f.x0+lw,y1};
  const areas=frames.filter(o=>o!==f).flatMap(o=>o.lab.map(b=>({x0:b[0]-pad,y0:b[1]-pad,x1:b[2]+pad,y1:b[3]+pad}))); /* prefer a spot clear of other sites' outlines too */
  let found=false;for(const strict of [true,false]){for(let x=f.x0;x<=Math.max(f.x0,f.x1-lw);x+=Math.max(40,lw/4)){const c={x0:x,y0,x1:x+lw,y1};if(!others.some(o=>hit(c,o))&&!placed.some(o=>hit(c,o))&&(!strict||!areas.some(o=>hit(c,o)))){q=c;found=true;break;}}if(found)break;}
  placed.push(q);at.set(f.s.id,q);}
 return <g className="site-frames" pointerEvents="none">{frames.map(({s,ds,lab})=>{const c=s.color??SITE_STYLE[s.kind].color,on=r?.siteId===s.id,pl=at.get(s.id)!;
  const pts=[...lab,[pl.x0,pl.y0,pl.x1,pl.y1]].flatMap(b=>[{x:b[0],y:b[1]},{x:b[2],y:b[1]},{x:b[2],y:b[3]},{x:b[0],y:b[3]}]),hull=outlineHull(pts,pad,5);
  const d=hull.length?`M${hull.map(q=>`${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join('L')}Z`:'';
  const label=`${s.name} · ${plural(ds.length,"device")}`,lw=label.length*9.4+38;
  return <g key={s.id} className={`site-frame site-outline${on?' on':''}`} data-site={s.id} data-site-frame={s.id} data-site-name={s.name}><title>{`Outline of the ${plural(ds.length,'device')} in ${s.name}`}</title>
   <path className="site-hull" d={d} fill={c} fillOpacity={on?.06:.03} stroke={c} strokeWidth={2} strokeLinejoin="round" strokeDasharray={on?undefined:'12 7'}
    style={on?{stroke:`var(--atlas-hl-color-select,${c})`,strokeWidth:'calc(1.6px * var(--atlas-hl-width,2) * var(--map-s,1))',strokeOpacity:'var(--atlas-hl-opacity,.9)'}:{strokeWidth:'calc(2px * var(--map-s,1))'}}/>
   {/* the name plate keeps the same on-screen size as device names at every zoom (--map-s), sitting inside the hull's top edge */}
   <g transform={`translate(${pl.x0} ${pl.y1})`}><g className="site-plate" style={{transform:'scale(var(--map-s,1))'}}><rect y={-30} width={lw} height={30} rx={15} fill="#fff" stroke={c} strokeWidth={on?2.5:1.5}/><rect x={10} y={-21} width={10} height={10} rx={3} fill={c}/><text x={27} y={-10} fontSize={16} fontWeight={700} fill="#14232b">{label}</text></g></g>
  </g>;})}</g>;
}
