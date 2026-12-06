/* The connector a user is carrying while dragging a cable: drawn like the real plug (boot, latch, ferrules,
   keys, shells). Plug face points up (+y down is the cable). Used as the pointer ghost and on the held end. */
import type {ConnectorFamily} from '../../motion/cable';

export function ConnectorHead({family,color,scale=1,seated=false}:{family:ConnectorFamily;color:string;scale?:number;seated?:boolean}){
 const s=scale;
 const g=(body:React.ReactNode,w:number,h:number)=><svg className={`dnd-connector conn-${family}${seated?' seated':''}`} width={w*s} height={h*s} viewBox={`${-w/2} -6 ${w} ${h}`} aria-hidden="true">{body}</svg>;
 switch(family){
  case 'rj45':case 'rj45-shielded':case 'console-rj45':{const sh=family==='rj45-shielded';const boot=family==='console-rj45'?'#5aa9e6':color;
   return g(<>
    <rect x="-7" y="0" width="14" height="13" rx="1.2" fill={sh?'#c9d1d9':'rgba(235,245,255,.85)'} stroke="#64748b" strokeWidth=".6"/>
    {Array.from({length:8},(_,i)=><rect key={i} x={-5.6+i*1.5} y="1" width=".9" height="3.2" fill="#d4a017"/>)}
    <path className="latch" d="M-3 13 L-3 15 L3 20 L3 22" fill="none" stroke={sh?'#9aa5b1':'#cbd5e1'} strokeWidth="1.6" strokeLinecap="round"/>
    <path d="M-7.5 13 h15 l-1.5 16 h-12 z" fill={boot}/><path d="M-5 29 h10 l-1 9 h-8 z" fill={boot} opacity=".85"/>
    {family==='console-rj45'&&<text x="0" y="24" textAnchor="middle" fontSize="4" fill="#fff" fontWeight="700">CON</text>}
   </>,18,44);}
  case 'lc-duplex':return g(<>
    {[-4.2,4.2].map(x=><g key={x}><rect x={x-2.6} y="2" width="5.2" height="12" rx=".8" fill="#e9eef3" stroke="#64748b" strokeWidth=".5"/><rect x={x-.8} y="-2" width="1.6" height="4.5" fill="#f8fafc" stroke="#94a3b8" strokeWidth=".4"/></g>)}
    <path className="latch" d="M-6 10 h12 v3 h-12 z" fill="#cbd5e1"/><text x="0" y="12.4" textAnchor="middle" fontSize="2.6" fill="#334155">CLIP</text>
    <path d="M-7.5 14 h15 l-2 12 h-11 z" fill={color}/><rect x="-1.2" y="26" width="2.4" height="14" fill={color}/>
    <text x="-4.2" y="20" textAnchor="middle" fontSize="3" fill="#fff">A</text><text x="4.2" y="20" textAnchor="middle" fontSize="3" fill="#fff">B</text>
   </>,18,46);
  case 'sc-apc':return g(<>
    <rect x="-4.5" y="1" width="9" height="13" rx=".6" fill="#16a34a" stroke="#0f5132" strokeWidth=".5"/><rect x="-1" y="-3" width="2" height="5" fill="#f8fafc" stroke="#94a3b8" strokeWidth=".4"/>
    <path d="M-1 -3 L1 -2.4" stroke="#0f5132" strokeWidth=".5"/><text x="0" y="9" textAnchor="middle" fontSize="2.8" fill="#fff">APC</text>
    <path d="M-5 14 h10 l-1.5 12 h-7 z" fill="#15803d"/><rect x="-1" y="26" width="2" height="14" fill={color}/>
   </>,14,46);
  case 'mpo':return g(<>
    <rect x="-9" y="0" width="18" height="8" rx="1" fill="#e2e8f0" stroke="#475569" strokeWidth=".6"/>
    {Array.from({length:12},(_,i)=><circle key={i} cx={-6.6+i*1.2} cy="3.5" r=".42" fill="#1e293b"/>)}
    <rect className="key" x="-2.5" y="-2.5" width="5" height="2.5" fill="#475569"/><text x="0" y="-3.2" textAnchor="middle" fontSize="2.6" fill="#475569">KEY</text>
    <path d="M-10 8 h20 v10 h-20 z" fill={color}/><path className="latch" d="M-10 11 h-2 v5 h2 M10 11 h2 v5 h-2" fill="none" stroke="#475569" strokeWidth=".8"/>
    <path d="M-6 18 h12 l-2 10 h-8 z" fill="#334155"/><rect x="-2" y="28" width="4" height="12" fill={color}/>
   </>,26,46);
  case 'sfp-dac':case 'qsfp-dac':case 'osfp-dac':case 'qsfp-aoc':{const w=family==='sfp-dac'?10:family==='osfp-dac'?17:15,aoc=family==='qsfp-aoc';
   return g(<>
    <rect x={-w/2} y="0" width={w} height="20" rx="1" fill="#b8c2cc" stroke="#4b5563" strokeWidth=".6"/>
    <rect x={-w/2+1.2} y="0" width={w-2.4} height="2.2" fill="#1f2937"/><text x="0" y="11" textAnchor="middle" fontSize="3" fill="#1f2937" fontWeight="700">{family==='sfp-dac'?'SFP28':family==='osfp-dac'?'OSFP':'QSFP'}</text>
    <path className="latch" d={`M${-w/2-1} 21 h${w+2} v3 h-${w+2} z`} fill={aoc?'#f97316':'#111827'}/>
    <rect x={-w/2+1} y="24" width={w-2} height="6" rx="1" fill="#374151"/>
    <rect x={aoc?-1.5:-3} y="30" width={aoc?3:6} height="12" fill={color}/>
   </>,w+6,48);}
  case 'c13':case 'c19':{const w=family==='c19'?14:12;
   return g(<>
    <rect x={-w/2} y="0" width={w} height="14" rx={family==='c13'?3:1.5} fill="#111827"/>
    {family==='c13'?<><rect x="-3.6" y="3" width="1.4" height="5" fill="#94a3b8"/><rect x="2.2" y="3" width="1.4" height="5" fill="#94a3b8"/><rect x="-.7" y="9" width="1.4" height="3.2" fill="#94a3b8"/></>
     :<><rect x="-4.6" y="4" width="3" height="1.4" fill="#94a3b8"/><rect x="1.6" y="4" width="3" height="1.4" fill="#94a3b8"/><rect x="-.7" y="8.5" width="1.4" height="3" fill="#94a3b8"/></>}
    <path d={`M${-w/2+1} 14 h${w-2} l-2 14 h${-(w-6)} z`} fill="#1f2937"/><rect className="latch" x={w/2-1} y="4" width="2.2" height="8" fill="#e11d48"/>
    <rect x="-2.2" y="28" width="4.4" height="12" fill="#111827"/>
   </>,w+6,46);}
  case 'nema':return g(<><rect x="-8" y="0" width="16" height="16" rx="3" fill="#111827"/><rect x="-5" y="-4" width="1.5" height="5" fill="#cbd5e1"/><rect x="3.5" y="-4" width="1.5" height="5" fill="#cbd5e1"/><circle cx="0" cy="-2" r="1" fill="#cbd5e1"/><rect x="-2.2" y="16" width="4.4" height="22" fill="#111827"/></>,18,46);
  case 'usb-c':return g(<><rect x="-4.2" y="0" width="8.4" height="5" rx="2.2" fill="#cbd5e1" stroke="#64748b" strokeWidth=".5"/><rect x="-6" y="5" width="12" height="16" rx="2" fill="#334155"/><rect x="-1.5" y="21" width="3" height="18" fill="#334155"/></>,14,46);
  case 'stack':return g(<><rect x="-9" y="0" width="18" height="8" rx="1" fill="#9ca3af" stroke="#374151" strokeWidth=".6"/><rect className="latch" x="-10" y="8" width="20" height="4" fill="#111827"/><path d="M-8 12 h16 l-2 14 h-12 z" fill="#1f2937"/><rect x="-3" y="26" width="6" height="14" fill="#1f2937"/></>,24,46);
 }
}
