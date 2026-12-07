/* Cable seat / link-negotiation / unplug effects drawn over the 2D diagram. Owns its own clock so the big
   Builder tree never re-renders for an LED blink. Timing: the cable's engine-recorded `createdAt` plus the
   medium's negotiation time (motion/cable.ts); the final colour comes from the engine's carrier verdict. */
import {useEffect,useState} from 'react';
import {gestureActive} from '../../motion/mapCamera';
import {negotiationMs} from '../../motion/cable';
import type {CableType} from '../../cabling';

export interface LinkFxItem{id:string;type:CableType;createdAt:number;up:boolean;reason:string;ends:[number,number][]}
export interface UnplugItem{id:string;t:number;ends:[number,number][];color:string}
export const LINK_FX_WINDOW_MS=2600;

export function LinkFxLayer({items,gone,reduce,scale}:{items:LinkFxItem[];gone:UnplugItem[];reduce:boolean;scale:number}){
 const [now,setNow]=useState(()=>Date.now());
 const live=items.some(i=>now-i.createdAt<negotiationMs(i.type)+LINK_FX_WINDOW_MS)||gone.some(g=>now-g.t<700);
 useEffect(()=>{if(!live)return;let raf=0,last=0;const f=(t:number)=>{if(t-last>90&&!gestureActive()){last=t;setNow(Date.now());}raf=requestAnimationFrame(f);};raf=requestAnimationFrame(f);return ()=>cancelAnimationFrame(raf);},[live,items.length,gone.length]);
 // v36: keyed on the items' identity, not the arrays (the map re-renders with fresh arrays; a setState here was a second commit per camera settle)
 const sig=items.map(i=>i.id+':'+i.createdAt).join('|')+'/'+gone.map(g=>g.id+':'+g.t).join('|');
 useEffect(()=>{setNow(Date.now());},[sig]);
 const r=Math.max(2.2,3.2/Math.max(.4,scale));
 return <g className="dnd-linkfx" pointerEvents="none">
  {items.map(i=>{const el=now-i.createdAt,neg=negotiationMs(i.type);if(el<0||el>neg+LINK_FX_WINDOW_MS)return null;
   const phase=el<neg?'neg':i.up?'up':'down';
   return <g key={i.id} data-linkfx={i.id} data-phase={phase}>
    {i.ends.map(([x,y],k)=><g key={k} transform={`translate(${x} ${y})`}>
     {el<480&&!reduce&&<circle className="dnd-seat-ring" r={r*2.4} style={{animationDelay:`${k*60}ms`}}/>}
     <circle className={`dnd-led led-${phase}`} cx={0} cy={0} r={r}/>
     {/* v33 (B3): negotiation is a ring that fills around the port LED (no text over the device's name row) */}
     {phase==='neg'&&neg>0&&(()=>{const R=r*1.9,C=2*Math.PI*R,f=Math.min(1,el/neg);return <circle className="dnd-neg-ring" cx={0} cy={0} r={R} strokeDasharray={`${(C*f).toFixed(2)} ${C.toFixed(2)}`} transform="rotate(-90)"><title>{`Negotiating link — ${(Math.max(0,neg-el)/1000).toFixed(1)} s`}</title></circle>;})()}
    </g>)}
    {/* a failed link explains itself once, on the cable's midpoint, clear of the faceplates and their names */}
    {phase==='down'&&i.ends.length===2&&<text className="dnd-led-why" x={(i.ends[0][0]+i.ends[1][0])/2} y={(i.ends[0][1]+i.ends[1][1])/2} textAnchor="middle" style={{fontSize:`${(9/Math.max(.5,scale)).toFixed(1)}px`}}>{`No link: ${i.reason||'no carrier'}`}</text>}
   </g>;})}
  {gone.map(g=>{const el=now-g.t;if(el>700)return null;const p=Math.min(1,el/600),[a,b]=g.ends;
   const pull=(reduce?1:p)*18;// connector pulled straight out of the jack (+y = away from faceplate toward the user)
   return <g key={g.id} className="dnd-unplug" style={{opacity:1-p}}>
    <path d={`M${a[0]} ${a[1]+pull} C ${a[0]} ${a[1]+pull+60}, ${b[0]} ${b[1]+pull+60}, ${b[0]} ${b[1]+pull}`} stroke={g.color} strokeWidth={2} fill="none" strokeDasharray="5 4"/>
    {[a,b].map(([x,y],k)=><rect key={k} x={x-3} y={y+pull-2} width={6} height={9} rx={1.2} fill={g.color}/>)}
   </g>;})}
 </g>;
}
