/* Logical symbols are inline SVG, not images or CSS. The local viewBox is also the hit / layout footprint. */
import type {ReactNode} from 'react';
import type {DiagramIcon} from './facts.ts';

export const SYMBOL_BOX={cloud:{w:46,h:27},router:{w:33,h:25},firewall:{w:31,h:27},l3switch:{w:35,h:28},switch:{w:38,h:24},ap:{w:28,h:24},server:{w:25,h:29},pc:{w:28,h:26},laptop:{w:30,h:23},phone:{w:23,h:24},camera:{w:26,h:22},printer:{w:28,h:26},host:{w:25,h:24},patch:{w:36,h:20},power:{w:35,h:22},pdu:{w:24,h:29},battery:{w:35,h:22},manager:{w:33,h:20},blank:{w:33,h:18},shelf:{w:33,h:20},splitter:{w:31,h:22},optical:{w:35,h:22},ont:{w:28,h:21},console:{w:36,h:22},storage:{w:34,h:24}} satisfies Record<DiagramIcon,{w:number;h:number}>;
export const SYMBOL_NAMES:Record<DiagramIcon,string>={cloud:'Internet',router:'Router',firewall:'Firewall',l3switch:'Layer 3 switch',switch:'Layer 2 switch',ap:'Wireless access point',server:'Server',pc:'Desktop computer',laptop:'Laptop',phone:'IP phone',camera:'IP camera',printer:'Printer',host:'Host',patch:'Patch panel',power:'Power shelf',pdu:'Power distribution unit',battery:'Battery backup shelf',manager:'Cable manager',blank:'Blanking panel',shelf:'Rack shelf',splitter:'Passive optical splitter',optical:'Optical transport',ont:'Optical network terminal',console:'Console server',storage:'Storage server'};

const W='#fff',INK='#183149',DEEP='#183950',TEAL='#0b556c',TEAL_TOP='#13738a',SKY='#dbf3ff',MIST='#e5eef5',SLATE='#536981',GREY='#64758b',VIOLET='#4c4278',GOLD='#8a4a1f';
const shade=(rx:number,cy:number)=><ellipse cx="1" cy={cy} rx={rx} ry="3" fill="#23374a" opacity=".13"/>;
const outline={stroke:INK,strokeWidth:1.4,strokeLinejoin:'round' as const};
const marks=(d:string,stroke=W,width=2.4)=><path d={d} fill="none" stroke={stroke} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round"/>;
const ports=(xs:number[],y:number,w=4,h=3,fill=SKY)=>xs.map(x=><rect key={x} x={x} y={y} width={w} height={h} rx=".8" fill={fill}/>);
// The common projection keeps faces legible: top slants backwards along a fixed (8,-8) axis; glyphs stay front-facing.
function Chassis({w=28,y=-11,h=24,top=TEAL_TOP,face=TEAL,side=DEEP,children}:{w?:number;y?:number;h?:number;top?:string;face?:string;side?:string;children?:ReactNode}){
 const a=-w-4,b=w-4,z=y+h;
 return <g>{shade(w+2,z+4)}<g {...outline}>
  <path d={`M${a} ${y}l8 -8h${2*w}l-8 8Z`} fill={top}/>
  <path d={`M${b} ${y}l8 -8v${h}l-8 8Z`} fill={side}/>
  <rect x={a} y={y} width={w*2} height={h} rx="1" fill={face}/>
 </g>{children}</g>;
}
const screen=(a:number,b:number,w:number,h:number)=><><path d={`M${a} ${b}l5 -4h${w}v${h}l-5 4Z`} fill={SLATE} {...outline}/><rect x={a} y={b} width={w} height={h} rx="2" fill={INK}/><rect x={a+3} y={b+3} width={w-6} height={h-6} rx="1" fill={MIST}/>{marks(`M${a+7} ${b+7}h${w-14}`,'#89aebf',1.7)}</>;
const fiber=(path:string)=><g>{marks(path,SKY,2.5)}</g>;
const bolt='M2 -8l-9 11h7l-2 8L8 -1H1Z';

const art:Record<DiagramIcon,ReactNode>={
 cloud:<>{shade(32,21)}<path d="M-29 17c-13 0-15-17-3-21 0-11 14-16 22-10C-5-26 17-25 22-11c13-2 21 7 18 17-2 7-6 11-16 11Z" fill={MIST} {...outline}/>{marks('M-30 11c-6-1-7-8-4-11','#a4b8cc',2)}<ellipse cy="0" rx="12" ry="10" fill={TEAL}/>{marks('M-8 0h16M0 -8c-5 4-5 12 0 16m0-16c5 4 5 12 0 16',W,1.4)}</>,
 router:<>{shade(28,19)}<path d="M-29-7v14c0 6 13 11 29 11S29 13 29 7V-7Z" fill={TEAL} {...outline}/><ellipse cy="-7" rx="29" ry="11" fill="#176681" {...outline}/>{marks('M-16 -7h32m-32 0 4-3m-4 3 4 3m28-3-4-3m4 3-4 3M0-14V0m0-14-4 3m4-3 4 3M0 0l-4-3m4 3 4-3',W,2.1)}{ports([-11,-3,5],7,4,3)}</>,
 switch:<Chassis w={33} y={-11} h={25}>{marks('M-21-5H14l-5-4m5 4-5 4M13 3h-34l5-4m-5 4 5 4')}{ports([-21,-13,-5,3,11,19],8,4,3)}</Chassis>,
 l3switch:<Chassis w={29} y={-15} h={34} face="#30558d" top="#547bb2" side="#263f71">{marks('M-18 1h29m0 0-4-4m4 4-4 4M-18 1l4-4m-4 4 4 4M-4-10v22m0-22-4 4m4-4 4 4m-4 18-4-4m4 4 4-4',W,2.5)}<circle cx="-4" cy="1" r="4" fill="#30558d" stroke={W} strokeWidth="2"/>{ports([-16,-9,2,9],14,4,2)}</Chassis>,
 firewall:<Chassis w={25} y={-14} h={33} face="#963e2e" top="#c26047" side="#692f29">{marks('M-27-4h46m-46 11h46M-17-13v9M0-13v9m-10 0V7m17-11V7m-24 0v11M0 7v11m14-11v11','#ffefe8',2.1)}</Chassis>,
 ap:<>{shade(22,18)}<path d="M-23 6v5a23 8 0 0 0 46 0V6Z" fill={DEEP} {...outline}/><ellipse cy="6" rx="23" ry="8" fill={TEAL_TOP} {...outline}/><circle cy="4" r="2.4" fill={W}/>{marks('M-8-1a12 12 0 0 1 16 0M-14-6a20 20 0 0 1 28 0M-20-12a28 28 0 0 1 40 0',TEAL,2.5)}</>,
 server:<Chassis w={18} y={-17} h={39} top="#738fa7" face="#304a63">{marks('M-16-9H8m-24 7H8m-24 7H8',MIST,2.5)}<circle cx="-13" cy="15" r="2" fill="#a5e3ce"/>{ports([2,8],13,3,3)}</Chassis>,
 pc:<>{shade(22,21)}{screen(-23,-17,40,25)}<path d="M-7 8h7v7h9v3h-25v-3h9Z" fill={SLATE} {...outline}/></>,
 laptop:<>{shade(25,17)}{screen(-20,-14,37,22)}<path d="M-20 8h37l10 8h-54Z" fill="#92aabd" {...outline}/>{marks('M-13 11h24m-20 3H6',INK,1.3)}</>,
 phone:<>{shade(19,19)}<path d="M-13-6h25l8 22h-38Z" fill={SLATE} {...outline}/><rect x="-8" y="-2" width="15" height="6" rx="1" fill={SKY}/><path d="M-18-11c0-8 36-13 38-3l-2 7-9-1v-4c-4-2-12-1-16 1l1 4-9 2Z" fill={DEEP} {...outline}/>{ports([-8,-2,4],7,3,2)}{ports([-8,-2,4],11,3,2)}</>,
 camera:<>{shade(16,16)}<path d="M-4 2l5 8h10v5H-5l-4-9Z" fill={SLATE} {...outline}/><path d="M-20-9l25-6 14 5v13L-5 8-20 3Z" fill={MIST} {...outline}/><ellipse cx="-14" cy="-3" rx="8" ry="7" fill={INK}/><circle cx="-14" cy="-3" r="3" fill="#86d6f2"/>{marks('M1-7l10-2',SLATE,1.6)}</>,
 printer:<>{shade(24,20)}<path d="M-11-8v-13H12v13Z" fill={W} {...outline}/><Chassis w={21} y={-4} h={19} face="#405c75" top="#91a9bd"><path d="M-12 7H9l4 12h-29Z" fill={W} {...outline}/>{marks('M-9 11H6m-16 4H8',GREY,1.3)}</Chassis></>,
 host:<Chassis w={18} y={-12} h={27} face="#3e5670" top="#728aa3">{marks('M-13-4l5 5-5 5m9 2h9')}</Chassis>,
 patch:<Chassis w={31} y={-6} h={18} face="#354858" top="#677d91">{marks('M-26-1h44','#a9bfd1',1.5)}{ports([-26,-19,-12,-5,2,9,16],3,4,5,MIST)}</Chassis>,
 power:<Chassis w={29} y={-8} h={22} face={GOLD} top="#b7783b"><path d={bolt} transform="translate(-3 1) scale(.8)" fill={W}/>{marks('M-23-2v10m4-10v10m29-10v10m5-10v10','#ffddb1',1.6)}</Chassis>,
 pdu:<Chassis w={15} y={-18} h={39} face={GOLD} top="#b7783b"><rect x="-12" y="-13" width="16" height="6" rx="1.5" fill="#ffdc9c"/>{[-2,5,12].map(y=><g key={y}><rect x="-12" y={y} width="16" height="5" rx="2" fill={INK}/>{ports([-7,-1],y+1,2,3,W)}</g>)}</Chassis>,
 battery:<Chassis w={29} y={-9} h={23} face={GOLD} top="#b7783b"><rect x="-15" y="-3" width="23" height="12" rx="2" fill="none" stroke={W} strokeWidth="2"/><path d="M8 0h4v6H8ZM-12 0h4v6h-4Zm7 0h4v6h-4Zm7 0h3v6H2Z" fill={W}/></Chassis>,
 manager:<Chassis w={27} y={-5} h={16} face="#43556c" top="#70849b">{marks('M-22 1v5h5V1h5v5h5V1h5v5h5V1h5v5h5V1h5','#eaf3fa',2)}</Chassis>,
 blank:<Chassis w={27} y={-3} h={12} face="#43556c" top="#70849b">{ports([-28,16],1,4,4)}</Chassis>,
 shelf:<>{shade(24,12)}<path d="M-29 0l12-12h45L17 0v8h-46Z" fill={GREY} {...outline}/><path d="M-29 0h46l11-12" fill="none" stroke={INK} strokeWidth="1.4"/>{marks('M-16-4h23m-19-4h23',W,1.6)}</>,
 splitter:<Chassis w={25} y={-8} h={22} face={VIOLET} top="#75689c">{fiber('M-22 3h15l11-9h10M-7 3h21M-7 3l11 9h10')}</Chassis>,
 optical:<Chassis w={29} y={-9} h={24} face={VIOLET} top="#75689c">{fiber('M-23 2h8c3-17 8-17 11 0s8 17 11 0h15')}</Chassis>,
 ont:<Chassis w={22} y={-7} h={20} face={VIOLET} top="#75689c">{fiber('M-19 3h10m-5-4v8M-2 3h7m4 0h5')}</Chassis>,
 console:<Chassis w={30} y={-9} h={24} face="#384e65" top="#677f98">{marks('M-23-3l5 4-5 4m7 1h7',W,2)}{ports([-3,3,9,15],-1,4,4)}{ports([-3,3,9,15],6,4,4)}</Chassis>,
 storage:<Chassis w={28} y={-10} h={26} face="#304a63" top="#647f98">{[-24,-13,-2,9].map(x=><g key={x}><rect x={x} y="-4" width="8" height="14" rx="1" fill={INK} stroke={MIST} strokeWidth="1.3"/><circle cx={x+4} cy="6" r="1" fill="#a5e3ce"/></g>)}</Chassis>,
};

/** Local definitions are shared by all instances and travel with standalone SVG / PNG export. */
export function DiagramSymbolDefs(){return <defs>{(Object.keys(SYMBOL_BOX) as DiagramIcon[]).map(icon=>{
 const {w,h}=SYMBOL_BOX[icon];return <symbol key={icon} id={`dg-${icon}`} viewBox={`${-w} ${-h} ${2*w} ${2*h}`} overflow="visible">{art[icon]}</symbol>;
})}</defs>;}
