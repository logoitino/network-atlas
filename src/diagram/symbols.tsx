/* v39 Diagram view: Cisco-style logical symbols as clean SVG (presentation attributes only, so an exported SVG is
   self-contained). Each symbol is drawn in a box centred on 0,0; SYMBOL_BOX gives its half-size for link clipping and
   label placement. */
import type {DiagramIcon} from './facts';

export const SYMBOL_BOX:Record<DiagramIcon,{w:number;h:number}>={cloud:{w:46,h:26},router:{w:30,h:20},firewall:{w:28,h:22},l3switch:{w:24,h:24},switch:{w:34,h:14},
 ap:{w:22,h:16},server:{w:16,h:26},pc:{w:22,h:22},laptop:{w:24,h:16},phone:{w:16,h:18},camera:{w:20,h:14},printer:{w:20,h:18},host:{w:22,h:22}};

const BLUE='#2b6f8a',DARK='#1d4f63',LIGHT='#e8f3f7',W='#ffffff';
const arrow=(x1:number,y1:number,x2:number,y2:number,k:string)=>{const a=Math.atan2(y2-y1,x2-x1),h=4.2;
 return <g key={k}><line x1={x1} y1={y1} x2={x2} y2={y2} stroke={W} strokeWidth="2" strokeLinecap="round"/><path d={`M${x2} ${y2} L${x2-h*Math.cos(a-.55)} ${y2-h*Math.sin(a-.55)} L${x2-h*Math.cos(a+.55)} ${y2-h*Math.sin(a+.55)}Z`} fill={W}/></g>;};

/** <defs> with one <symbol> per icon; use with <use href="#dg-router" …/>. */
export function DiagramSymbolDefs(){
 return <defs>
  <linearGradient id="dg-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3c86a3"/><stop offset="1" stopColor={DARK}/></linearGradient>
  {/* cloud (Internet / ISP) */}
  <symbol id="dg-cloud" viewBox="-48 -28 96 56" overflow="visible"><path d="M-30 18 C-46 18 -46 -2 -31 -2 C-33 -18 -12 -24 -4 -12 C2 -26 26 -24 26 -8 C42 -10 46 14 30 18 Z" fill="#f3f5f7" stroke="#9aa7b0" strokeWidth="1.6"/><path d="M-30 18 C-38 16 -40 8 -34 4" fill="none" stroke="#c9d2d8" strokeWidth="1.2"/></symbol>
  {/* router: a cylinder with four arrows (two in, two out) */}
  <symbol id="dg-router" viewBox="-32 -22 64 44" overflow="visible">
   <path d="M-28 -6 L-28 8 A28 9 0 0 0 28 8 L28 -6" fill="url(#dg-grad)" stroke={DARK} strokeWidth="1"/>
   <ellipse cx="0" cy="-6" rx="28" ry="9" fill="#5aa1bd" stroke={DARK} strokeWidth="1"/>
   {arrow(-16,-10,-5,-6.5,'a')}{arrow(16,-2,5,-5.5,'b')}{arrow(-4,-7.5,-15,-2,'c')}{arrow(4,-4.5,15,-9.5,'d')}
  </symbol>
  {/* multilayer (L3) switch: a cube face with radial arrows */}
  <symbol id="dg-l3switch" viewBox="-26 -26 52 52" overflow="visible">
   <path d="M-17 -17 L-11 -23 L23 -23 L17 -17 Z" fill="#5aa1bd" stroke={DARK} strokeWidth="1"/><path d="M17 -17 L23 -23 L23 11 L17 17 Z" fill={DARK} stroke={DARK} strokeWidth="1"/>
   <rect x="-17" y="-17" width="34" height="34" fill="url(#dg-grad)" stroke={DARK} strokeWidth="1"/>
   <circle cx="0" cy="0" r="6" fill="none" stroke={W} strokeWidth="1.8"/>
   {[0,45,90,135,180,225,270,315].map(a=>{const r=(a*Math.PI)/180;return arrow(Math.cos(r)*7.5,Math.sin(r)*7.5,Math.cos(r)*14,Math.sin(r)*14,'r'+a);})}
  </symbol>
  {/* L2 switch: a flat box with two pairs of opposing arrows */}
  <symbol id="dg-switch" viewBox="-36 -16 72 32" overflow="visible">
   <path d="M-34 -4 L-26 -12 L34 -12 L26 -4 Z" fill="#5aa1bd" stroke={DARK} strokeWidth="1"/><path d="M26 -4 L34 -12 L34 4 L26 12 Z" fill={DARK} stroke={DARK} strokeWidth="1"/>
   <rect x="-34" y="-4" width="60" height="16" fill="url(#dg-grad)" stroke={DARK} strokeWidth="1"/>
   {arrow(-16,-9.2,8,-9.2,'a')}{arrow(14,-6.8,-10,-6.8,'b')}
  </symbol>
  {/* firewall: a brick wall */}
  <symbol id="dg-firewall" viewBox="-30 -24 60 48" overflow="visible">
   <path d="M-24 -14 L-18 -20 L26 -20 L20 -14 Z" fill="#e07a5f" stroke="#7a2e1c" strokeWidth="1"/><path d="M20 -14 L26 -20 L26 14 L20 20 Z" fill="#9c3d26" stroke="#7a2e1c" strokeWidth="1"/>
   <rect x="-24" y="-14" width="44" height="34" fill="#c4553a" stroke="#7a2e1c" strokeWidth="1"/>
   {[-6,3,12].map((y,i)=><line key={'h'+i} x1="-24" y1={y} x2="20" y2={y} stroke="#f3d1c6" strokeWidth="1.2"/>)}
   {[[-10,-14,-6],[6,-14,-6],[-2,-6,3],[14,-6,3],[-14,3,12],[2,3,12],[-6,12,20],[10,12,20]].map(([x,a,b],i)=><line key={'v'+i} x1={x} y1={a} x2={x} y2={b} stroke="#f3d1c6" strokeWidth="1.2"/>)}
  </symbol>
  {/* wireless AP: a disc with radio waves */}
  <symbol id="dg-ap" viewBox="-24 -18 48 36" overflow="visible">
   <ellipse cx="0" cy="8" rx="18" ry="6" fill={DARK}/><ellipse cx="0" cy="5" rx="18" ry="6" fill="url(#dg-grad)" stroke={DARK} strokeWidth="1"/>
   {[6,11,16].map((r,i)=><path key={i} d={`M${-r*.7} ${-2-r*.55} A${r} ${r} 0 0 1 ${r*.7} ${-2-r*.55}`} fill="none" stroke={BLUE} strokeWidth="1.8" strokeLinecap="round"/>)}
  </symbol>
  {/* server: a tower */}
  <symbol id="dg-server" viewBox="-18 -28 36 56" overflow="visible">
   <path d="M-12 -22 L-6 -27 L16 -27 L10 -22 Z" fill="#b9c3ca" stroke="#5f6b73" strokeWidth="1"/><path d="M10 -22 L16 -27 L16 22 L10 27 Z" fill="#7d8a93" stroke="#5f6b73" strokeWidth="1"/>
   <rect x="-12" y="-22" width="22" height="49" fill="#dfe5e9" stroke="#5f6b73" strokeWidth="1"/>
   {[-16,-10,-4].map((y,i)=><rect key={i} x="-9" y={y} width="16" height="3" rx="1" fill="#5f6b73"/>)}<circle cx="-1" cy="18" r="2" fill="#2f9e6f"/>
  </symbol>
  {/* PC: a monitor on a stand with a keyboard */}
  <symbol id="dg-pc" viewBox="-24 -24 48 48" overflow="visible">
   <rect x="-18" y="-20" width="36" height="26" rx="2" fill="#dfe5e9" stroke="#4d5a62" strokeWidth="1.2"/><rect x="-15" y="-17" width="30" height="20" fill={LIGHT} stroke="#9fb3bf" strokeWidth=".8"/>
   <rect x="-4" y="6" width="8" height="6" fill="#9aa7b0"/><path d="M-20 16 L20 16 L16 22 L-16 22 Z" fill="#c6cfd5" stroke="#4d5a62" strokeWidth="1"/>
  </symbol>
  <symbol id="dg-host" viewBox="-24 -24 48 48" overflow="visible"><use href="#dg-pc"/></symbol>
  {/* laptop */}
  <symbol id="dg-laptop" viewBox="-26 -18 52 36" overflow="visible">
   <path d="M-16 -14 L16 -14 L16 8 L-16 8 Z" fill="#dfe5e9" stroke="#4d5a62" strokeWidth="1.2"/><rect x="-13" y="-11" width="26" height="16" fill={LIGHT}/>
   <path d="M-22 8 L22 8 L25 14 L-25 14 Z" fill="#c6cfd5" stroke="#4d5a62" strokeWidth="1"/>
  </symbol>
  {/* IP phone */}
  <symbol id="dg-phone" viewBox="-18 -20 36 40" overflow="visible">
   <path d="M-14 -4 L14 -4 L16 16 L-16 16 Z" fill="#dfe5e9" stroke="#4d5a62" strokeWidth="1.2"/><rect x="-7" y="-1" width="14" height="6" fill={LIGHT} stroke="#9fb3bf" strokeWidth=".6"/>
   <path d="M-15 -8 C-15 -18 15 -18 15 -8 L10 -6 C10 -12 -10 -12 -10 -6 Z" fill="#5f6b73"/>
   {[-6,0,6].map(x=>[8,12].map(y=><circle key={x+':'+y} cx={x} cy={y} r="1.3" fill="#5f6b73"/>))}
  </symbol>
  {/* IP camera */}
  <symbol id="dg-camera" viewBox="-22 -16 44 32" overflow="visible"><rect x="-16" y="-9" width="26" height="14" rx="3" fill="#dfe5e9" stroke="#4d5a62" strokeWidth="1.2"/><path d="M10 -5 L18 -9 L18 5 L10 1 Z" fill="#5f6b73"/><circle cx="-3" cy="-2" r="4" fill={BLUE}/><rect x="-6" y="5" width="4" height="8" fill="#9aa7b0"/></symbol>
  {/* printer */}
  <symbol id="dg-printer" viewBox="-22 -20 44 40" overflow="visible"><rect x="-10" y="-17" width="20" height="10" fill={W} stroke="#4d5a62" strokeWidth="1"/><rect x="-18" y="-8" width="36" height="16" rx="2" fill="#c6cfd5" stroke="#4d5a62" strokeWidth="1.2"/><rect x="-10" y="6" width="20" height="10" fill={W} stroke="#4d5a62" strokeWidth="1"/></symbol>
 </defs>;
}
