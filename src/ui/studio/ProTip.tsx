/* v46 "Pro tip" chip: a small, quiet hint from the Field Handbook for where you are (tray, port card, inspector, DC floor
   plan, guide steps, Studio). Click (or Enter) opens the tips; drag to move the chip out of your way (clamped on-screen);
   double-click to reset. */
import {FidelityBadge} from '../FidelityBadge';
import {useEffect,useMemo,useRef,useState,type PointerEvent as ReactPointerEvent} from 'react';
import {handbook,type TipContext} from './studioData';
import {openHandbook} from './bridge';
import './handbook.css';

type Offset={x:number;y:number};
const ZERO:Offset={x:0,y:0};
const posKey=(where:string)=>`atlas.protip.pos.${where}`;
function loadOffset(where:string):Offset{
 try{
  const j=JSON.parse(sessionStorage.getItem(posKey(where))??'null') as {x?:number;y?:number}|null;
  if(j&&typeof j.x==='number'&&typeof j.y==='number'&&Number.isFinite(j.x)&&Number.isFinite(j.y))return {x:j.x,y:j.y};
 }catch{/* private mode */}
 return ZERO;
}
function saveOffset(where:string,o:Offset){
 try{
  if(o.x===0&&o.y===0)sessionStorage.removeItem(posKey(where));
  else sessionStorage.setItem(posKey(where),JSON.stringify(o));
 }catch{/* private mode */}
}

export function ProTip({ctx,compact}:{ctx:TipContext;compact?:boolean}){
 const cards=useMemo(()=>{try{return handbook.tipsFor(ctx);}catch{return [];}},[ctx.where,ctx.kind,ctx.model,ctx.phase,ctx.scale,ctx.topic]);// eslint-disable-line react-hooks/exhaustive-deps
 const [open,setOpen]=useState(false);
 const [offset,setOffset]=useState<Offset>(()=>loadOffset(ctx.where));
 const [dragging,setDragging]=useState(false);
 const dragRef=useRef<{pid:number;sx:number;sy:number;ox:number;oy:number;minX:number;maxX:number;minY:number;maxY:number;moved:boolean}|null>(null);
 const suppressClick=useRef(false);

 useEffect(()=>{setOffset(loadOffset(ctx.where));},[ctx.where]);

 if(!cards.length)return null;
 const c=cards[0];
 const moved=offset.x!==0||offset.y!==0;
 const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v));

 const onDown=(e:ReactPointerEvent<HTMLButtonElement>)=>{
  if(e.button!==0)return;
  e.stopPropagation();
  suppressClick.current=false;
  const r=e.currentTarget.getBoundingClientRect();
  const bl=r.left-offset.x,bt=r.top-offset.y;
  dragRef.current={
   pid:e.pointerId,sx:e.clientX,sy:e.clientY,ox:offset.x,oy:offset.y,
   minX:Math.round(4-bl),maxX:Math.round(window.innerWidth-r.width-4-bl),
   minY:Math.round(4-bt),maxY:Math.round(window.innerHeight-r.height-4-bt),
   moved:false,
  };
  try{e.currentTarget.setPointerCapture(e.pointerId);}catch{/* synthetic event */}
 };
 const onMove=(e:ReactPointerEvent<HTMLButtonElement>)=>{
  const d=dragRef.current;if(!d||d.pid!==e.pointerId)return;
  const dx=e.clientX-d.sx,dy=e.clientY-d.sy;
  if(!d.moved&&Math.hypot(dx,dy)<5)return;
  d.moved=true;
  if(!dragging)setDragging(true);
  setOffset({x:clamp(Math.round(d.ox+dx),d.minX,d.maxX),y:clamp(Math.round(d.oy+dy),d.minY,d.maxY)});
 };
 const endDrag=(e:ReactPointerEvent<HTMLButtonElement>)=>{
  const d=dragRef.current;if(!d||d.pid!==e.pointerId)return;
  dragRef.current=null;
  try{e.currentTarget.releasePointerCapture(e.pointerId);}catch{/* ignore */}
  if(d.moved){
   setDragging(false);
   if(e.type!=='pointercancel'){
    suppressClick.current=true;
    window.setTimeout(()=>{suppressClick.current=false;},0);
    const next={x:clamp(Math.round(d.ox+(e.clientX-d.sx)),d.minX,d.maxX),y:clamp(Math.round(d.oy+(e.clientY-d.sy)),d.minY,d.maxY)};
    setOffset(next);
    saveOffset(ctx.where,next);
   }
  }
 };
 const resetPos=()=>{setOffset(ZERO);saveOffset(ctx.where,ZERO);};

 return <span
  className={`pro-tip${compact?' compact':''}${open?' open':''}${dragging?' dragging':''}${moved?' moved':''}`}
  data-where={ctx.where}
  style={moved?{transform:`translate(${offset.x}px, ${offset.y}px)`}:undefined}
 >
  <button
   type="button"
   className="pro-tip-chip"
   aria-expanded={open}
   onPointerDown={onDown}
   onPointerMove={onMove}
   onPointerUp={endDrag}
   onPointerCancel={endDrag}
   onDoubleClick={e=>{e.stopPropagation();if(moved){resetPos();setOpen(false);}}}
   onClick={e=>{
    e.stopPropagation();
    if(suppressClick.current){suppressClick.current=false;return;}
    setOpen(v=>!v);
   }}
   title={`Pro tip: ${c.title} · Drag to move${moved?' · Double-click to reset':''}`}
  >💡 {compact?'Tip':'Pro tip'}</button>
  {open&&<span className="pro-tip-pop" role="note" aria-label="Pro tip" onClick={e=>e.stopPropagation()}>
   <b>{c.title}</b>{c.cite?.length?<FidelityBadge cites={c.cite} compact/>:null}<span>{c.tips[0]??c.body}</span>
   {cards.slice(1,3).map(x=><span key={x.id} className="pt-more">• {x.tips[0]??x.title}</span>)}
   <span className="pt-actions">
    <button type="button" className="ghost" onClick={()=>{setOpen(false);openHandbook(c.id);}}>More in the Handbook</button>
    {moved&&<button type="button" className="ghost" onClick={resetPos}>Reset position</button>}
   </span>
  </span>}
 </span>;
}
