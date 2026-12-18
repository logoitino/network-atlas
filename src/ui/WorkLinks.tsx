/* Draws the "working on" links: an accent ring and a tag above each device an open panel acts on, kept clipped to the
   map, plus the matching chip that sits in each panel's header. Hovering either side lights up the other. */
import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {LINK_INFO,linkSentence,linksByDevice,type WorkLink} from './workLinks.ts';
import './work-links.css';

let hot:string|null=null;const subs=new Set<()=>void>();
export function setHotLink(id:string|null){if(hot===id)return;hot=id;for(const f of subs)f();}
const useHot=()=>useSyncExternalStore(f=>{subs.add(f);return()=>{subs.delete(f);};},()=>hot,()=>hot);

const esc=(s:string)=>typeof CSS!=='undefined'&&CSS.escape?CSS.escape(s):s.replace(/"/g,'\\"');
/** The device's drawing on whichever map is showing (2D map, Diagram). */
export function deviceEl(id:string):Element|null{
 return document.querySelector(`svg.builder-diagram [data-device="${esc(id)}"] > [role=button]`)??document.querySelector(`svg.diagram-svg [data-dev="${esc(id)}"]`);
}
type Box={id:string;x:number;y:number;w:number;h:number;above:boolean};

export function WorkLinksOverlay({links,names}:{links:readonly WorkLink[];names:(id:string)=>string}){
 const by=linksByDevice(links),ids=[...by.keys()],[boxes,setBoxes]=useState<Box[]>([]),hotId=useHot(),raf=useRef(0),key=ids.join('|');
 useLayoutEffect(()=>{
  if(!ids.length){setBoxes([]);return;}
  let last='';
  const tick=()=>{
   const stage=document.querySelector('main.builder .map-stage')?.getBoundingClientRect();
   const next:Box[]=[];
   for(const id of ids){const el=deviceEl(id),r=el?.getBoundingClientRect();if(!r||!r.width||!stage)continue;
    const x=Math.max(r.left,stage.left),y=Math.max(r.top,stage.top),x2=Math.min(r.right,stage.right),y2=Math.min(r.bottom,stage.bottom);
    if(x2<=x||y2<=y)continue;next.push({id,x,y,w:x2-x,h:y2-y,above:y2>stage.bottom-44});}
   const sig=next.map(b=>`${b.id}:${b.x|0},${b.y|0},${b.w|0},${b.h|0},${b.above}`).join(';');
   if(sig!==last){last=sig;setBoxes(next);}
   raf.current=requestAnimationFrame(tick);};
  tick();return()=>cancelAnimationFrame(raf.current);
 },[key]); // eslint-disable-line react-hooks/exhaustive-deps
 /* boxes measured for an earlier set of links can outlive it by one frame: draw only devices that are still linked */
 const shown=boxes.filter(b=>by.has(b.id));if(!shown.length)return null;
 return <div className="work-links" aria-hidden="true">{shown.map(b=>{const ls=by.get(b.id)!,pad=6,role=ls[0].role;
  return <div key={b.id} className={`work-link role-${role}${hotId===b.id?' is-hot':''}`} data-link-device={b.id} title={linkSentence(names(b.id),ls)} style={{left:b.x-pad,top:b.y-pad,width:b.w+pad*2,height:b.h+pad*2}}>
   {/* the tag sits under the device: the device's own name label and the selection toolbar are above it */}
   <span className={`work-link-tag${b.above?' above':''}`}>{ls.map(l=><b key={l.panel} className={`role-${l.role}`}>{l.label}</b>)}</span></div>;})}</div>;
}

/** The chip a panel shows in its header: which device it is working on. Hover lights the device; click brings it into view. */
export function LinkChip({link,name,onShow}:{link:WorkLink;name:string;onShow?:(id:string)=>void}){
 const hotId=useHot(),i=LINK_INFO[link.panel];
 useEffect(()=>()=>{if(hot===link.device)setHotLink(null);},[link.device]);
 return <button type="button" className={`link-chip role-${link.role}${hotId===link.device?' is-hot':''}`} aria-label={`${i.label} is working on ${name} — show it on the map`} title={`${i.why} Click to show ${name} on the map.`}
  onPointerEnter={()=>setHotLink(link.device)} onPointerLeave={()=>setHotLink(null)} onFocus={()=>setHotLink(link.device)} onBlur={()=>setHotLink(null)}
  onClick={e=>{e.stopPropagation();onShow?.(link.device);}}><i aria-hidden="true"/>{name}</button>;
}
