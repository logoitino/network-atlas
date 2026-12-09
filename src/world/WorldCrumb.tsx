/* Builder-side half of the city ↔ builder hand-off: the cross-fade that finishes the glide into a building, the
   "World › Site › Room" breadcrumb with "Back to city" that reverses it (src/world/zoom.ts holds the poses), and the
   site frames drawn on the 2D network map (each building's devices inside a labelled boundary in the site's colour). */
import {useEffect,useState,useSyncExternalStore} from 'react';
import {reducedMotion} from '../motion/index.ts';
import {withViewTransition} from '../motion/viewTransition.ts';
import type {Board,Device} from '../board.ts';
import {SITE_STYLE,devicesIn} from './sites.ts';
import {plural} from './grouping.ts';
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
 const frames=sites.map(s=>{const ds=devicesIn(board,s.id);if(!ds.length)return null;const bs=ds.map(box);
  /* v48: the outline clears every device NAME too (names scale with the zoom and can run past a narrow chassis), so its border
     never runs through a label: name row = 11 px × scale, width ≈ (name length + 8) × 6.4 px × scale */
  const fs=11*scale, /* the names' real on-screen size; neighbours are protected by the edge clamp below */lab=ds.map((d,i)=>{const b=bs[i];return [b[0]-6,b[1]-fs*1.5-18,Math.max(b[2],b[0]+(d.name.length+8)*fs*.58+20*scale)+6,b[3]+fs*1.5+18];}); /* a name may sit a line above or below its chassis */
  return {s,ds,bs,lab,x0:Math.min(...lab.map(b=>b[0]))-28,y0:Math.min(...lab.map(b=>b[1]))-40*Math.max(1,scale)-30, /* room above the names for the outline's own plate */x1:Math.max(...lab.map(b=>b[2]))+28,y1:Math.max(...lab.map(b=>b[3]))+22};}).filter((f):f is NonNullable<typeof f>=>Boolean(f));
 const hit=(q:R,o:R)=>q.x0<o.x1&&q.x1>o.x0&&q.y0<o.y1&&q.y1>o.y0;const placed:R[]=[];
 // v48: an outline's padding never reaches into a neighbouring building's devices or names — the edge stops short of them
 // (but never inside its own content), so no border line runs through another site's labels
 for(const f of frames){const cx0=Math.min(...f.lab.map(b=>b[0])),cy0=Math.min(...f.lab.map(b=>b[1])),cx1=Math.max(...f.lab.map(b=>b[2])),cy1=Math.max(...f.lab.map(b=>b[3]));
  for(const o of frames){if(o===f)continue;for(const b of o.lab){const q={x0:b[0]-8,y0:b[1]-8,x1:b[2]+8,y1:b[3]+8};if(!hit({x0:f.x0,y0:f.y0,x1:f.x1,y1:f.y1},q))continue;
   const opts:[number,()=>void][]=[];if(q.x0>=cx1)opts.push([f.x1-q.x0,()=>{f.x1=Math.max(cx1+6,q.x0);}]);if(q.x1<=cx0)opts.push([q.x1-f.x0,()=>{f.x0=Math.min(cx0-6,q.x1);}]);if(q.y0>=cy1)opts.push([f.y1-q.y0,()=>{f.y1=Math.max(cy1+6,q.y0);}]);if(q.y1<=cy0)opts.push([q.y1-f.y0,()=>{f.y0=Math.min(cy0-6,q.y1);}]);
   if(opts.length)opts.sort((p2,q2)=>p2[0]-q2[0])[0][1]();}}}
 // the opened site's plate is placed first; each plate takes the first spot along its top edge clear of other sites' devices and plates
 const order=[...frames].sort((p,q)=>Number(q.s.id===r?.siteId)-Number(p.s.id===r?.siteId));const at=new Map<string,number>();
 for(const f of order){const label=`${f.s.name} · ${plural(f.ds.length,'device')}`,lw=(label.length*9.4+38)*scale,lh=30*scale,others=board.devices.filter(d=>d.site!==f.s.id&&!d.stackOn).map(box).map(b=>({x0:b[0]-6,y0:b[1]-26,x1:b[2]+6,y1:b[3]+6})); /* every device of another building — or of none (street cabinets) */
  const areas=frames.filter(o=>o!==f).map(o=>({x0:o.x0,y0:o.y0,x1:o.x1,y1:o.y1})); /* prefer a spot outside other buildings' outlines too */
  let px=f.x0+14,found=false;for(const strict of [true,false]){for(let x=f.x0+14;x<=Math.max(f.x0+14,f.x1-lw-14);x+=Math.max(40,lw/4)){const q={x0:x,y0:f.y0+14-lh,x1:x+lw,y1:f.y0+14};if(!others.some(o=>hit(q,o))&&!placed.some(o=>hit(q,o))&&(!strict||!areas.some(o=>hit(q,o)))){px=x;found=true;break;}}if(found)break;}
  placed.push({x0:px,y0:f.y0+14-lh,x1:px+lw,y1:f.y0+14});at.set(f.s.id,px);}
 return <g className="site-frames" pointerEvents="none">{frames.map(({s,ds,x0,y0,x1,y1})=>{const c=s.color??SITE_STYLE[s.kind].color,on=r?.siteId===s.id;
  const label=`${s.name} · ${plural(ds.length,"device")}`,lw=label.length*9.4+38;
  return <g key={s.id} className={`site-frame site-outline${on?' on':''}`} data-site={s.id} data-site-frame={s.id} data-site-name={s.name}><title>{`Outline of the ${plural(ds.length,'device')} in ${s.name}`}</title>
   <rect x={x0} y={y0} width={x1-x0} height={y1-y0} rx={22} fill={c} fillOpacity={on?.07:.035} stroke={c} strokeWidth={on?3.5:2} strokeDasharray={on?undefined:'12 7'}/>
   {/* the name plate keeps the same on-screen size as device names at every zoom (--map-s), growing up from the outline's top edge */}
   <g transform={`translate(${at.get(s.id)??x0+14} ${y0+14})`}><g className="site-plate" style={{transform:'scale(var(--map-s,1))'}}><rect y={-30} width={lw} height={30} rx={15} fill="#fff" stroke={c} strokeWidth={on?2.5:1.5}/><rect x={10} y={-21} width={10} height={10} rx={3} fill={c}/><text x={27} y={-10} fontSize={16} fontWeight={700} fill="#14232b">{label}</text></g></g>
  </g>;})}</g>;
}
