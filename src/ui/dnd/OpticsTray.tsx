/* Small optics tray: transceivers that fit the cages actually on this board (SFP/SFP+/SFP28 and QSFP28/56/DD/OSFP),
   each with its part number. Drag one onto an empty cage on the 2D faceplate; the ghost is the module itself (body,
   label colour, bail or pull-tab); the host validates the target cage and runs the swap bench. */
import {useRef} from 'react';

export type TrayOptic={kind:string;label:string;part:string;color:string;latch:'bail'|'pull-tab';wide:boolean};

export function OpticGlyph({o,scale=1}:{o:TrayOptic;scale?:number}){
 const w=o.wide?58:44,lab=o.kind.length>6?o.kind.slice(0,7):o.kind;
 return <svg width={(w+22)*scale} height={22*scale} viewBox={`0 0 ${w+22} 22`} aria-hidden="true" className="dnd-optic-glyph">
  <rect x="2" y="4" width={w} height="14" rx="1.5" fill={o.color} stroke="#475569" strokeWidth=".8"/><rect x="2" y="4" width="6" height="14" fill="#cbd5e1"/>
  <text x={w/2+4} y="14" textAnchor="middle" fontSize="6" fontWeight="700" fill="#1f2937">{lab}</text>
  {o.latch==='bail'?<path d={`M${w+2} 6 h10 a3 3 0 0 1 3 3 v4 a3 3 0 0 1 -3 3 h-10`} fill="none" stroke="#1f2937" strokeWidth="2.2"/>
   :<rect x={w+2} y="8" width="16" height="6" rx="2" fill="#16a34a" stroke="#14532d" strokeWidth=".6"/>}
 </svg>;
}

export const TRAY_BRANDS=['host','Cisco','Arista','Juniper','NVIDIA','HPE Aruba','Coherent (Finisar)','Innolight','Generic MSA'] as const;
export function OpticsTray({items,onStart,onMove,onDrop,onCancel,onClose,brand='host',onBrand}:{brand?:string;onBrand?:(b:never)=>void;items:TrayOptic[];onStart:(kind:string,x:number,y:number)=>void;onMove:(x:number,y:number)=>void;onDrop:(x:number,y:number)=>void;onCancel:()=>void;onClose:()=>void}){
 const g=useRef<{pid:number;kind:string;moved:boolean;sx:number;sy:number}|null>(null),strip=useRef<HTMLDivElement>(null);
 const scroll=(d:number)=>strip.current?.scrollBy({left:d*(strip.current.clientWidth*.8),behavior:'smooth'});
 return <div className="dnd-optics-tray" role="toolbar" aria-label="Optics tray" onPointerDown={e=>e.stopPropagation()}>
  <b>Optics</b>
  {onBrand&&<label className="brand" title="Brand of the modules you seat. A module not coded for the switch's vendor is err-disabled on Cisco, Arista and Aruba CX (warning on Juniper).">Brand<select aria-label="Optic brand" value={brand} onChange={e=>onBrand(e.target.value as never)}>{TRAY_BRANDS.map(b=><option key={b} value={b}>{b==='host'?'Switch vendor (coded)':b}</option>)}</select></label>}
  {items.length===0?<span className="empty">No transceiver cages on this board.</span>:<>
   <button type="button" className="arrow" aria-label="Scroll optics left" onClick={()=>scroll(-1)}>‹</button>
   <div className="strip" ref={strip}>
    {items.map(o=><button key={o.kind} type="button" title={`${o.label}\n${o.part} — drag onto an empty cage`} aria-label={`Optic ${o.kind}`}
     onPointerDown={e=>{if(e.button!==0)return;e.preventDefault();g.current={pid:e.pointerId,kind:o.kind,moved:false,sx:e.clientX,sy:e.clientY};e.currentTarget.setPointerCapture(e.pointerId);}}
     onPointerMove={e=>{const d=g.current;if(!d||d.pid!==e.pointerId)return;if(!d.moved&&Math.hypot(e.clientX-d.sx,e.clientY-d.sy)<6)return;if(!d.moved){d.moved=true;onStart(d.kind,e.clientX,e.clientY);}onMove(e.clientX,e.clientY);}}
     onPointerUp={e=>{const d=g.current;g.current=null;if(!d||d.pid!==e.pointerId)return;if(d.moved)onDrop(e.clientX,e.clientY);}}
     onPointerCancel={()=>{g.current=null;onCancel();}}><OpticGlyph o={o}/><span>{o.kind}</span><small>{o.part}</small></button>)}
   </div>
   <button type="button" className="arrow" aria-label="Scroll optics right" onClick={()=>scroll(1)}>›</button></>}
  <button type="button" className="close" aria-label="Close optics tray" onClick={onClose}>×</button>
 </div>;
}
