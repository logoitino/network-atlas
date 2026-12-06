/* Small optics tray: pick a transceiver and drag it onto an empty cage on the 2D faceplate. The ghost is the
   module itself (body, bail, label colour by reach); the host validates the target cage and runs the swap bench. */
import {useRef} from 'react';

export const TRAY_OPTICS:{kind:string;label:string;color:string;bail:string}[]=[
 {kind:'SR',label:'SR · multimode 850 nm',color:'#e8dcc2',bail:'#1f2937'},
 {kind:'LR',label:'LR · single-mode 1310 nm',color:'#dbe7f5',bail:'#2563eb'},
 {kind:'LX',label:'LX · 1G single-mode',color:'#dbe7f5',bail:'#2563eb'},
 {kind:'T10G',label:'10GBASE-T copper SFP+',color:'#e5e7eb',bail:'#111827'},
 {kind:'T1G',label:'1000BASE-T copper SFP',color:'#e5e7eb',bail:'#111827'},
 {kind:'DAC',label:'DAC plug (twinax)',color:'#9ca3af',bail:'#111827'},
];
export function OpticGlyph({kind,scale=1}:{kind:string;scale?:number}){
 const o=TRAY_OPTICS.find(x=>x.kind===kind)??TRAY_OPTICS[0];
 return <svg width={64*scale} height={22*scale} viewBox="0 0 64 22" aria-hidden="true" className="dnd-optic-glyph">
  <rect x="2" y="4" width="44" height="14" rx="1.5" fill={o.color} stroke="#475569" strokeWidth=".8"/><rect x="2" y="4" width="6" height="14" fill="#cbd5e1"/>
  <text x="26" y="14" textAnchor="middle" fontSize="6" fontWeight="700" fill="#1f2937">{kind}</text>
  <path d="M46 6 h10 a3 3 0 0 1 3 3 v4 a3 3 0 0 1 -3 3 h-10" fill="none" stroke={o.bail} strokeWidth="2.2"/>
  {kind!=='DAC'&&kind!=='T10G'&&kind!=='T1G'&&<><rect x="46" y="7" width="4" height="3" fill="#f8fafc" stroke="#94a3b8" strokeWidth=".4"/><rect x="46" y="12" width="4" height="3" fill="#f8fafc" stroke="#94a3b8" strokeWidth=".4"/></>}
 </svg>;
}

export function OpticsTray({onStart,onMove,onDrop,onCancel,onClose}:{onStart:(kind:string,x:number,y:number)=>void;onMove:(x:number,y:number)=>void;onDrop:(x:number,y:number)=>void;onCancel:()=>void;onClose:()=>void}){
 const g=useRef<{pid:number;kind:string;moved:boolean;sx:number;sy:number}|null>(null);
 return <div className="dnd-optics-tray" role="toolbar" aria-label="Optics tray" onPointerDown={e=>e.stopPropagation()}>
  <b>Optics</b>
  {TRAY_OPTICS.map(o=><button key={o.kind} type="button" title={`${o.label} — drag onto an empty cage`} aria-label={`Optic ${o.kind}`}
   onPointerDown={e=>{if(e.button!==0)return;g.current={pid:e.pointerId,kind:o.kind,moved:false,sx:e.clientX,sy:e.clientY};e.currentTarget.setPointerCapture(e.pointerId);}}
   onPointerMove={e=>{const d=g.current;if(!d||d.pid!==e.pointerId)return;if(!d.moved&&Math.hypot(e.clientX-d.sx,e.clientY-d.sy)<6)return;if(!d.moved){d.moved=true;onStart(d.kind,e.clientX,e.clientY);}onMove(e.clientX,e.clientY);}}
   onPointerUp={e=>{const d=g.current;g.current=null;if(!d||d.pid!==e.pointerId)return;if(d.moved)onDrop(e.clientX,e.clientY);}}
   onPointerCancel={()=>{g.current=null;onCancel();}}><OpticGlyph kind={o.kind}/><span>{o.kind}</span></button>)}
  <button type="button" className="close" aria-label="Close optics tray" onClick={onClose}>×</button>
 </div>;
}
