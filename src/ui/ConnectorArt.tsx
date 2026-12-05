/* Enlarged, labelled connector illustrations for the connection explainer (schematic, not to scale). */
export type ArtKind='rj45'|'lc-duplex'|'mpo12'|'sfp-optic'|'qsfp-optic'|'dac'|'aoc'|'usb-c'|'c13'|'busbar';

const Callout=({x,y,tx,ty,label}:{x:number;y:number;tx:number;ty:number;label:string})=><g className="art-callout"><circle cx={x} cy={y} r="2.6"/><path d={`M${x} ${y} L${tx} ${ty}`}/><text x={tx+(tx>=x?3:-3)} y={ty+3.5} textAnchor={tx>=x?'start':'end'}>{label}</text></g>;

export function ConnectorArt({kind,color='#2f6fd6',bail}:{kind:ArtKind;color?:string;bail?:string}){
 const body=(()=>{switch(kind){
  case 'rj45':return <g>
   <path d="M150 70 h70 v60 h-70 z" fill="#e9f0f4" stroke="#7d8a91" strokeWidth="1.5" opacity=".9"/>
   {Array.from({length:8},(_,i)=><rect key={i} x={156+i*7.6} y={74} width="4" height="16" fill="#c9a34a" stroke="#8a6d22" strokeWidth=".5"/>)}
   <path d="M172 130 l-8 22 h42 l-8 -22" fill="#dfe7ec" stroke="#7d8a91" strokeWidth="1.2"/>
   <path d="M220 100 h60 q18 0 22 8" fill="none" stroke={color} strokeWidth="13" strokeLinecap="round"/>
   <rect x="214" y="88" width="20" height="24" rx="3" fill={color}/>
   <Callout x={170} y={80} tx={120} ty={40} label="8 gold contacts (4 twisted pairs)"/>
   <Callout x={185} y={148} tx={120} ty={176} label="Latch tab — press to release"/>
   <Callout x={222} y={100} tx={265} ty={60} label="Strain-relief boot (jacket colour)"/>
  </g>;
  case 'lc-duplex':return <g>
   {[0,1].map(i=><g key={i} transform={`translate(0 ${i*36})`}><rect x="140" y="62" width="62" height="24" rx="3" fill={color} stroke="#0c2a30" strokeWidth="1"/><rect x="118" y="69" width="24" height="10" rx="2" fill="#f2f2ee" stroke="#9aa"/><circle cx="118" cy="74" r="2.4" fill="#d9e6ea" stroke="#7d8a91"/><path d="M150 62 l14 -10 h14" fill="none" stroke="#0c2a30" strokeWidth="2"/></g>)}
   <rect x="160" y="58" width="16" height="66" rx="2" fill="#d8dee2" stroke="#7d8a91" opacity=".9"/>
   <path d="M202 74 C 240 74, 250 92, 300 92 M202 110 C 240 110, 250 92, 300 94" fill="none" stroke={color} strokeWidth="7" strokeLinecap="round"/>
   <Callout x={118} y={74} tx={70} ty={40} label="1.25 mm ceramic ferrule (keep clean!)"/>
   <Callout x={168} y={124} tx={120} ty={170} label="Duplex clip: Tx + Rx pair"/>
   <Callout x={158} y={56} tx={210} ty={30} label="Push-latch"/>
   <Callout x={250} y={92} tx={270} ty={140} label="A→B polarity: Tx goes to far-end Rx"/>
  </g>;
  case 'mpo12':return <g>
   <rect x="130" y="66" width="80" height="50" rx="5" fill={color} stroke="#2a1840" strokeWidth="1.2"/>
   <rect x="108" y="74" width="26" height="34" rx="3" fill="#2b2f33"/>
   {Array.from({length:12},(_,i)=><circle key={i} cx="121" cy={77+i*2.5} r="0.9" fill="#bfe8ff"/>)}
   <rect x="128" y="60" width="10" height="6" fill="#f2d13c"/>
   <path d="M210 91 C 250 91, 260 100, 300 100" fill="none" stroke={color} strokeWidth="11" strokeLinecap="round"/>
   <Callout x={121} y={80} tx={60} ty={40} label="12 fibres in one ferrule (8 used by SR4/DR4)"/>
   <Callout x={133} y={63} tx={180} ty={34} label="Key up/down sets polarity (Type A/B)"/>
   <Callout x={170} y={110} tx={150} ty={168} label="Parallel optics: 4 lanes × 25/50/100G"/>
  </g>;
  case 'sfp-optic':case 'qsfp-optic':{const q=kind==='qsfp-optic',h=q?44:30;return <g>
   <rect x="110" y={90-h/2} width="140" height={h} rx="3" fill="#cfd6db" stroke="#7d8a91" strokeWidth="1.3"/>
   <rect x="250" y={90-h/2+4} width="22" height={h-8} rx="2" fill="#2b2f33"/>
   {q?<><rect x="255" y="76" width="12" height="10" rx="1.5" fill="#0b0e10"/><rect x="255" y="94" width="12" height="10" rx="1.5" fill="#0b0e10"/></>:<><rect x="255" y="80" width="5" height="8" fill="#0b0e10"/><rect x="263" y="80" width="5" height="8" fill="#0b0e10"/></>}
   <path d={`M272 ${90-h/2+2} q26 0 26 ${h/2-2} q0 ${h/2-2} -26 ${h/2-2}`} fill="none" stroke={bail??'#d8c9a3'} strokeWidth="4"/>
   {Array.from({length:q?10:6},(_,i)=><rect key={i} x={112} y={90-h/2+4+i*(h-8)/(q?10:6)} width="10" height={(h-8)/(q?10:6)-1.4} fill="#c9a34a"/>)}
   <text x="180" y="94" textAnchor="middle" className="art-mod">{q?'QSFP':'SFP'}</text>
   <Callout x={116} y={90-h/2+6} tx={70} ty={40} label="Edge connector + EEPROM (DOM)"/>
   <Callout x={290} y={90} tx={300} ty={150} label="Bail latch (colour = optic type)"/>
   <Callout x={260} y={84} tx={230} ty={36} label={q?'Duplex LC or MPO receptacle':'Duplex LC receptacle'}/>
   <Callout x={180} y={90+h/2} tx={170} ty={172} label="Laser + receiver inside"/>
  </g>;}
  case 'dac':case 'aoc':{const a=kind==='aoc';return <g>
   {[0,1].map(i=>{const x=i?230:70;return <g key={i}><rect x={x} y="72" width="80" height="36" rx="3" fill="#cfd6db" stroke="#7d8a91"/>{Array.from({length:6},(_,k)=><rect key={k} x={i?x+68:x+2} y={76+k*5} width="10" height="3.6" fill="#c9a34a"/>)}<rect x={i?x+6:x+60} y="108" width="14" height="14" fill={a?'#e07a1f':'#e04b4b'}/></g>;})}
   <path d="M150 90 C 180 90, 200 90, 230 90" stroke={a?'#e07a1f':'#3d434a'} strokeWidth="10" fill="none"/>
   <Callout x={190} y={90} tx={150} ty={40} label={a?'Fibre inside — optics built into both ends':'Twinax copper — no lasers, no optics'}/>
   <Callout x={77} y={115} tx={50} ty={160} label="Pull tab"/>
   <Callout x={300} y={84} tx={320} ty={50} label="Fixed length, same cage type both ends"/>
  </g>;}
  case 'usb-c':return <g><rect x="140" y="78" width="60" height="24" rx="12" fill="#cfd6db" stroke="#7d8a91"/><rect x="152" y="86" width="36" height="8" rx="4" fill="#2b2f33"/><path d="M200 90 h80" stroke="#3d434a" strokeWidth="8"/><Callout x={170} y={90} tx={120} ty={40} label="Reversible USB-C (console / adapter)"/></g>;
  case 'c13':return <g><path d="M140 70 h60 v34 l-10 10 h-40 l-10 -10 z" fill="#2b2f33"/>{[0,1,2].map(i=><rect key={i} x={152+i*14} y={i===1?78:84} width="6" height="14" fill="#c0c7cc"/>)}<path d="M200 90 h80" stroke="#2b2f33" strokeWidth="9"/><Callout x={170} y={90} tx={120} ty={40} label="IEC C13/C14 · C19/C20 for high-watt PSUs"/></g>;
  case 'busbar':return <g><rect x="120" y="40" width="20" height="110" fill="#c97a2b"/><rect x="150" y="40" width="20" height="110" fill="#8a8f94"/><rect x="180" y="78" width="80" height="26" rx="3" fill="#2b2f33"/><path d="M180 84 h-14 M180 98 h-34" stroke="#d9a400" strokeWidth="4"/><Callout x={130} y={60} tx={70} ty={30} label="48 V busbar (ORv3)"/><Callout x={220} y={91} tx={260} ty={140} label="Blind-mate clip — no power cord"/></g>;
 }})();
 return <svg className="connector-art" viewBox="-70 6 520 186" role="img" aria-label={`Illustration: ${kind}`}>{body}</svg>;
}
