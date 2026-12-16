/* Draggable vertical & horizontal scrollbars for 2D pan/zoom canvases.
   Lets mouse users smoothly scroll around any topology, rack elevation, logical diagram, or floor plan
   without needing keyboard shortcuts, Space-drag, or zoom in/out. */
import {useRef,type PointerEvent as RPointerEvent} from 'react';
import {computeAxisTrack,nudgeViewMin,viewMinFromThumbOffset,type AxisTrack,type ScrollBounds} from './canvasScroll.ts';
import './canvas-scrollbars.css';

const Arrow=({d}:{d:string})=><svg viewBox="0 0 8 8" width="7" height="7" aria-hidden="true"><path d={d} fill="currentColor"/></svg>;

export function CanvasScrollbars({
 bounds,
 viewX,
 viewY,
 viewW,
 viewH,
 onScrollTo,
 label='Canvas',
 bottomInset=0,
 rightInset=0,
 leftInset=0,
}:{
 bounds:ScrollBounds;
 viewX:number;
 viewY:number;
 viewW:number;
 viewH:number;
 onScrollTo:(nextX:number,nextY:number)=>void;
 label?:string;
 bottomInset?:number;
 rightInset?:number;
 leftInset?:number;
}){
 const hx=computeAxisTrack(bounds.minX,bounds.maxX,viewX,viewW);
 const vy=computeAxisTrack(bounds.minY,bounds.maxY,viewY,viewH);
 const hTrackRef=useRef<HTMLDivElement>(null);
 const vTrackRef=useRef<HTMLDivElement>(null);
 const dragRef=useRef<{axis:'x'|'y';startClient:number;startOffFrac:number;trackPx:number;track:AxisTrack}|null>(null);

 const startThumbDrag=(axis:'x'|'y',track:AxisTrack)=>(e:RPointerEvent<HTMLDivElement>)=>{
  if(e.button!==0)return;
  e.preventDefault();
  e.stopPropagation();
  const el=axis==='x'?hTrackRef.current:vTrackRef.current;
  if(!el)return;
  const r=el.getBoundingClientRect();
  const trackPx=Math.max(1,axis==='x'?r.width:r.height);
  dragRef.current={axis,startClient:axis==='x'?e.clientX:e.clientY,startOffFrac:track.offsetFrac,trackPx,track};
  e.currentTarget.setPointerCapture(e.pointerId);
 };

 const moveThumbDrag=(e:RPointerEvent<HTMLDivElement>)=>{
  const d=dragRef.current;
  if(!d)return;
  e.preventDefault();
  e.stopPropagation();
  const deltaPx=(d.axis==='x'?e.clientX:e.clientY)-d.startClient;
  const nextOff=d.startOffFrac+deltaPx/d.trackPx;
  const val=viewMinFromThumbOffset(d.track,nextOff);
  if(d.axis==='x')onScrollTo(val,viewY);
  else onScrollTo(viewX,val);
 };

 const endThumbDrag=(e:RPointerEvent<HTMLDivElement>)=>{
  if(!dragRef.current)return;
  e.stopPropagation();
  dragRef.current=null;
  try{e.currentTarget.releasePointerCapture(e.pointerId);}catch{/* already released */}
 };

 const clickTrack=(axis:'x'|'y',track:AxisTrack)=>(e:RPointerEvent<HTMLDivElement>)=>{
  if(e.button!==0||e.target!==e.currentTarget)return;
  e.preventDefault();
  e.stopPropagation();
  const r=e.currentTarget.getBoundingClientRect();
  const frac=axis==='x'?(e.clientX-r.left)/Math.max(1,r.width):(e.clientY-r.top)/Math.max(1,r.height);
  const val=viewMinFromThumbOffset(track,frac-track.thumbFrac/2);
  if(axis==='x')onScrollTo(val,viewY);
  else onScrollTo(viewX,val);
 };

 const stop=(e:RPointerEvent)=>{e.stopPropagation();};

 return <div className="atlas-cscroll-layer" aria-hidden={false} style={{
  ['--cs-bottom' as string]:`${bottomInset}px`,
  ['--cs-right' as string]:`${rightInset}px`,
  ['--cs-left' as string]:`${leftInset}px`,
 }}>
  <div className="atlas-cscroll atlas-cscroll-h" role="scrollbar" aria-label={`${label} horizontal scroll`} aria-orientation="horizontal" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((hx.offsetFrac/Math.max(1e-6,1-hx.thumbFrac))*100)} onPointerDown={stop}>
   <button type="button" className="atlas-cscroll-btn" aria-label="Scroll left" title="Scroll left" onPointerDown={stop} onClick={()=>onScrollTo(nudgeViewMin(hx,viewX,viewW,-1),viewY)}><Arrow d="M5.5 1.5L2 4l3.5 2.5z"/></button>
   <div ref={hTrackRef} className="atlas-cscroll-track" onPointerDown={clickTrack('x',hx)}>
    <div className="atlas-cscroll-thumb" style={{left:`${(hx.offsetFrac*100).toFixed(2)}%`,width:`${(hx.thumbFrac*100).toFixed(2)}%`}} onPointerDown={startThumbDrag('x',hx)} onPointerMove={moveThumbDrag} onPointerUp={endThumbDrag} onPointerCancel={endThumbDrag}/>
   </div>
   <button type="button" className="atlas-cscroll-btn" aria-label="Scroll right" title="Scroll right" onPointerDown={stop} onClick={()=>onScrollTo(nudgeViewMin(hx,viewX,viewW,1),viewY)}><Arrow d="M2.5 1.5L6 4L2.5 6.5z"/></button>
  </div>

  <div className="atlas-cscroll atlas-cscroll-v" role="scrollbar" aria-label={`${label} vertical scroll`} aria-orientation="vertical" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((vy.offsetFrac/Math.max(1e-6,1-vy.thumbFrac))*100)} onPointerDown={stop}>
   <button type="button" className="atlas-cscroll-btn" aria-label="Scroll up" title="Scroll up" onPointerDown={stop} onClick={()=>onScrollTo(viewX,nudgeViewMin(vy,viewY,viewH,-1))}><Arrow d="M1.5 5.5L4 2l2.5 3.5z"/></button>
   <div ref={vTrackRef} className="atlas-cscroll-track" onPointerDown={clickTrack('y',vy)}>
    <div className="atlas-cscroll-thumb" style={{top:`${(vy.offsetFrac*100).toFixed(2)}%`,height:`${(vy.thumbFrac*100).toFixed(2)}%`}} onPointerDown={startThumbDrag('y',vy)} onPointerMove={moveThumbDrag} onPointerUp={endThumbDrag} onPointerCancel={endThumbDrag}/>
   </div>
   <button type="button" className="atlas-cscroll-btn" aria-label="Scroll down" title="Scroll down" onPointerDown={stop} onClick={()=>onScrollTo(viewX,nudgeViewMin(vy,viewY,viewH,1))}><Arrow d="M1.5 2.5L4 6l2.5-3.5z"/></button>
  </div>
 </div>;
}
