import type {Board,Device} from './board';
import {carrier} from './board';
import {deviceOnline} from './hardware';
import {cableAt} from './builderGuide';
import {references} from './references';

/* Front-panel drawings used by the 2D builder map and the Data Center rack elevations.
   Port counts, grouping and numbering follow each model's published faceplate; proportions are
   compressed so ports stay clickable. Only jacks with a `slot` are simulated lab interfaces. */
export type Jack={x:number;y:number;w:number;h:number;type:'rj45'|'sfp'|'qsfp'|'lc'|'usb'|'blank';label:string;slot?:string};
export type PanelSpec={w:number;h:number;body:string;bezel:string;ink:string;brand:string;model:string;view:string;jacks:Jack[];extras:Extra[]};
type Extra={kind:'psu'|'module'|'vent'|'screen'|'led'|'text';x:number;y:number;w:number;h:number;fill?:string;text?:string};

export const RACK_FACE_W=340, U_H=44;

function grid(count:number,opts:{x0:number;y0:number;pitch:number;rowGap:number;block:number;blockGap:number;w:number;h:number;type:Jack['type'];name:(n:number)=>string;slot:(n:number)=>string|undefined;oddTop?:boolean}){
 const out:Jack[]=[];
 for(let n=1;n<=count;n++){
  const col=Math.floor((n-1)/2),row=opts.oddTop===false?Math.floor((n-1)/(count/2)):(n-1)%2;
  const c=opts.oddTop===false?(n-1)%(count/2):col;
  const x=opts.x0+c*opts.pitch+Math.floor(c/opts.block)*opts.blockGap,y=opts.y0+row*opts.rowGap;
  out.push({x,y,w:opts.w,h:opts.h,type:opts.type,label:opts.name(n),slot:opts.slot(n)});
 }
 return out;
}

export function panelSpec(d:Pick<Device,'kind'|'reference'|'modelKey'>):PanelSpec{
 const W=RACK_FACE_W;
 if(d.kind==='switch'&&d.reference){
  const r=references[d.reference],qsfp=r.qsfp;
  const light=d.reference==='cx-8325-jl625a';
  const body=d.reference==='nexus-93180yc-fx3'?'#2d3338':light?'#d7dbd8':'#2a2d30';
  const sfp=grid(48,{x0:-128,y0:-9,pitch:8.6,rowGap:10,block:6,blockGap:3.4,w:7.4,h:7,type:'sfp',name:n=>d.reference==='qfx5120-48y'?`xe-0/0/${n-1}`:d.reference==='cx-8325-jl625a'?`1/1/${n}`:`Ethernet1/${n}`,slot:n=>n<=4?`Cu${n}`:undefined});
  const q:Jack[]=[];
  for(let i=1;i<=qsfp;i++){const col=Math.floor((i-1)/2),row=(i-1)%2;q.push({x:96+col*13.5,y:-10+row*11,w:12,h:9,type:'qsfp',label:d.reference==='nexus-93180yc-fx3'?`Ethernet1/${48+i}`:d.reference==='qfx5120-48y'?`et-0/0/${47+i}`:`1/1/${48+i}`,slot:i<=2?`Fo${i}`:undefined});}
  return {w:W,h:U_H,body,bezel:light?'#aeb5b1':'#454c53',ink:light?'#1f2a2f':'#e9eef0',brand:r.brand,model:r.model.split(' · ')[0],view:'Front',jacks:[...sfp,...q],extras:[{kind:'led',x:-158,y:-8,w:3,h:3,fill:'#3fd27c'},{kind:'led',x:-158,y:-2,w:3,h:3,fill:'#3fd27c'}]};
 }
 if(d.kind==='switch'){
  // Catalyst C9300-48P: 48 × 1G RJ-45 in four blocks of 12 (odd top, even bottom) + C9300-NM-8X module.
  const rj=grid(48,{x0:-126,y0:-9,pitch:8.9,rowGap:10.5,block:6,blockGap:3.6,w:7.8,h:7.4,type:'rj45',name:n=>`Gi1/0/${n}`,slot:n=>n<=4?`Cu${n}`:undefined});
  const up:Jack[]=[];
  for(let i=1;i<=8;i++){const col=Math.floor((i-1)/2),row=(i-1)%2;up.push({x:119+col*10.5,y:-9+row*10.5,w:9,h:6.4,type:'sfp',label:`Te1/1/${i}`,slot:i<=2?`Fo${i}`:undefined});}
  return {w:W,h:U_H,body:'#1f2327',bezel:'#3a4047',ink:'#e9eef0',brand:'Cisco',model:'C9300-48P',view:'Front',jacks:[...rj,...up],extras:[{kind:'module',x:116,y:-13,w:46,h:27,fill:'#2b3035'},{kind:'led',x:-158,y:-8,w:3,h:3,fill:'#3fd27c'},{kind:'led',x:-158,y:-2,w:3,h:3,fill:'#3fd27c'},{kind:'led',x:-158,y:4,w:3,h:3,fill:'#e0b23a'}]};
 }
 if(d.kind==='router'){
  // Catalyst 8300-2N2S-4T2X: two NIM + two SM bays, 4 × 1G RJ-45, 2 × 10G SFP+.
  const jacks:Jack[]=[0,1,2,3].map(i=>({x:30+i*13,y:-4,w:10,h:8,type:'rj45' as const,label:`GigabitEthernet0/0/${i}`,slot:i<2?`Cu${i+1}`:undefined}));
  [4,5].forEach((n,i)=>jacks.push({x:90+i*14,y:-3.5,w:11,h:7,type:'sfp',label:`TenGigabitEthernet0/0/${n}`,slot:`Fo${i+1}`}));
  return {w:W,h:U_H,body:'#2b3036',bezel:'#474e55',ink:'#e9eef0',brand:'Cisco',model:'C8300-2N2S-4T2X',view:'Front',jacks,extras:[{kind:'module',x:-150,y:-15,w:42,h:13,fill:'#363c43',text:'NIM 1'},{kind:'module',x:-150,y:1,w:42,h:13,fill:'#363c43',text:'NIM 2'},{kind:'module',x:-102,y:-15,w:58,h:13,fill:'#3a4048',text:'SM 1'},{kind:'module',x:-102,y:1,w:58,h:13,fill:'#3a4048',text:'SM 2'},{kind:'led',x:142,y:-6,w:3,h:3,fill:'#3fd27c'}]};
 }
 if(d.kind==='firewall'){
  // Secure Firewall 1140: 8 × RJ-45 data (1–4 top), 4 × SFP (9–12), management + console.
  const jacks:Jack[]=[];
  for(let i=1;i<=8;i++)jacks.push({x:-40+((i-1)%4)*13,y:i<=4?-11:0,w:10,h:8,type:'rj45',label:`Ethernet1/${i}`,slot:i<=2?`Cu${i}`:undefined});
  for(let i=1;i<=4;i++)jacks.push({x:24+((i-1)%2)*14,y:i<=2?-10.5:0.5,w:11,h:7,type:'sfp',label:`Ethernet1/${i+8}`,slot:i===1?'Fo1':undefined});
  jacks.push({x:70,y:-11,w:10,h:8,type:'rj45',label:'Management1/1'},{x:70,y:0,w:10,h:8,type:'rj45',label:'Console'},{x:90,y:-4,w:8,h:5,type:'usb',label:'USB'});
  return {w:W,h:U_H,body:'#1d2024',bezel:'#3d4248',ink:'#e9eef0',brand:'Cisco',model:'Secure Firewall 1140',view:'Front',jacks,extras:[{kind:'vent',x:-150,y:-12,w:90,h:24},{kind:'led',x:120,y:-8,w:3,h:3,fill:'#3fd27c'},{kind:'led',x:120,y:-2,w:3,h:3,fill:'#3fd27c'}]};
 }
 if(d.kind==='server'){
  // PowerEdge R760 rear I/O (network ports live on the back): PSUs at both ends, iDRAC, LOM, OCP 3.0.
  const H=U_H*2;
  const jacks:Jack[]=[
   {x:-104,y:16,w:10,h:8,type:'rj45',label:'iDRAC dedicated',slot:'Cu1'},
   {x:-84,y:16,w:10,h:8,type:'rj45',label:'LOM port 1',slot:'Cu2'},
   {x:-71,y:16,w:10,h:8,type:'rj45',label:'LOM port 2'},
   {x:-38,y:17,w:12,h:7,type:'sfp',label:'OCP NIC port 1 (SFP28)',slot:'Fo1'},
   {x:-23,y:17,w:12,h:7,type:'sfp',label:'OCP NIC port 2 (SFP28)'},
   {x:4,y:17,w:8,h:5,type:'usb',label:'USB'},{x:16,y:17,w:8,h:5,type:'usb',label:'USB'},{x:30,y:16,w:14,h:7,type:'blank',label:'VGA'},
  ];
  const extras:Extra[]=[{kind:'psu',x:-166,y:-38,w:44,h:76,fill:'#8d969c',text:'PSU 1'},{kind:'psu',x:122,y:-38,w:44,h:76,fill:'#8d969c',text:'PSU 2'},{kind:'module',x:-48,y:10,w:48,h:20,fill:'#3d4349',text:'OCP 3.0'}];
  for(let i=0;i<6;i++)extras.push({kind:'module',x:-112+i*38,y:-34,w:33,h:38,fill:'#2b3034',text:`Slot ${i+1}`});
  return {w:W,h:H,body:'#33383d',bezel:'#50575d',ink:'#e9eef0',brand:'Dell',model:'PowerEdge R760 · rear',view:'Rear I/O',jacks,extras};
 }
 if(d.kind==='patch'){
  const jacks:Jack[]=[];
  for(let i=1;i<=24;i++)jacks.push({x:-132+(i-1)*11.2+Math.floor((i-1)/6)*4,y:-4,w:9,h:8,type:'lc',label:`LC duplex ${String(i).padStart(2,'0')}`,slot:i<=2?`Fo${i}`:undefined});
  return {w:W,h:U_H,body:'#1c1f22',bezel:'#3b4045',ink:'#e9eef0',brand:'Corning',model:'CCH-01U · 24 LC',view:'Front',jacks,extras:[]};
 }
 // Precision 5680 laptop (no RJ-45 on the chassis) with the simulated USB-C Ethernet adapter.
 return {w:170,h:104,body:'#c7cdd2',bezel:'#9aa3aa',ink:'#1f2a2f',brand:'Dell',model:'Precision 5680',view:'Laptop',jacks:[{x:78,y:36,w:11,h:9,type:'rj45',label:'USB-C Ethernet adapter (simulated)',slot:'Cu1'}],extras:[{kind:'screen',x:-62,y:-50,w:124,h:76}]};
}

export function jackFor(d:Pick<Device,'kind'|'reference'|'modelKey'>,slot:string){return panelSpec(d).jacks.find(j=>j.slot===slot);}
/** Center of a simulated port relative to the device center. */
export function faceplatePort(d:Pick<Device,'kind'|'reference'|'modelKey'>,slot:string):[number,number]{
 const j=jackFor(d,slot);return j?[j.x+j.w/2,j.y+j.h/2]:[0,0];
}

function JackShape({j,lit}:{j:Jack;lit?:'up'|'down'}){
 const led=lit?(lit==='up'?'#45d483':'#e5534b'):'#11161a';
 if(j.type==='rj45')return <g><rect x={j.x} y={j.y} width={j.w} height={j.h} rx="0.8" fill="#0b0d0f" stroke="#59616a" strokeWidth=".5"/><rect x={j.x+j.w*.25} y={j.y+j.h*.62} width={j.w*.5} height={j.h*.3} fill="#2a3036"/><rect x={j.x+.6} y={j.y-1.8} width="1.6" height="1.1" fill={led}/></g>;
 if(j.type==='sfp'||j.type==='qsfp')return <g><rect x={j.x} y={j.y} width={j.w} height={j.h} rx=".6" fill="#15191c" stroke="#a9b2b9" strokeWidth=".8"/><rect x={j.x+1.2} y={j.y+1.2} width={j.w-2.4} height={j.h-2.4} fill="#06080a"/><rect x={j.x+j.w-2.4} y={j.y-1.8} width="1.6" height="1.1" fill={led}/></g>;
 if(j.type==='lc')return <g><rect x={j.x} y={j.y} width={j.w} height={j.h} rx="1" fill="#2bb5c7" stroke="#0f5f6a" strokeWidth=".5"/><circle cx={j.x+j.w*.3} cy={j.y+j.h/2} r="1.4" fill="#063a42"/><circle cx={j.x+j.w*.7} cy={j.y+j.h/2} r="1.4" fill="#063a42"/></g>;
 if(j.type==='usb')return <rect x={j.x} y={j.y} width={j.w} height={j.h} rx=".8" fill="#0d1013" stroke="#7d868d" strokeWidth=".5"/>;
 return <rect x={j.x} y={j.y} width={j.w} height={j.h} rx="1" fill="#1b2024" stroke="#6b737a" strokeWidth=".5"/>;
}

/** Decorative chassis. Interactive port targets are layered on top by the caller. */
export function Faceplate({board,device,selected}:{board:Board;device:Device;selected?:boolean}){
 const s=panelSpec(device),x0=-s.w/2,y0=-s.h/2,on=deviceOnline(device);
 const lit=(slot?:string)=>{if(!slot)return undefined;const c=cableAt(board,{device:device.id,port:slot});return c?(carrier(board,c)?'up':'down'):undefined;};
 if(device.kind==='workstation')return <g className="faceplate">
  <path d={`M${x0+12} ${y0+2} h${s.w-24} a4 4 0 0 1 4 4 v72 h-${s.w-16} v-72 a4 4 0 0 1 4-4z`} fill="#b9c0c5" stroke="#7f888f" strokeWidth="1"/>
  <rect x={x0+18} y={y0+8} width={s.w-36} height="66" rx="2" fill={on?'#1d4f5c':'#141a1e'}/>
  <path d={`M${x0} ${y0+80} h${s.w} l-8 12 h-${s.w-16}z`} fill={s.body} stroke="#8a939a" strokeWidth="1"/>
  <rect x={x0+60} y={y0+84} width="50" height="5" rx="2" fill="#aab2b8"/>
  <path d={`M${x0+s.w-2} ${y0+86} q14 0 14 -10 v-${2}`} fill="none" stroke="#3a4248" strokeWidth="2"/>
  <rect x={s.jacks[0].x-3} y={s.jacks[0].y-3} width={s.jacks[0].w+6} height={s.jacks[0].h+6} rx="2" fill="#4b5359"/>
  {s.jacks.map(j=><JackShape key={j.label} j={j} lit={lit(j.slot)}/>)}
  <text x={x0+s.w/2} y={y0+44} textAnchor="middle" className="fp-screen">{on?'Precision 5680':'Off'}</text>
  {selected&&<rect x={x0-5} y={y0-5} width={s.w+28} height={s.h+10} rx="6" className="fp-selected"/>}
 </g>;
 return <g className="faceplate">
  <rect x={x0-6} y={y0} width="6" height={s.h} fill="#7d868c"/><rect x={x0+s.w} y={y0} width="6" height={s.h} fill="#7d868c"/>
  {Array.from({length:s.h/U_H*2},(_,i)=><g key={i}><circle cx={x0-3} cy={y0+U_H/4+i*U_H/2} r="1.4" fill="#3b4247"/><circle cx={x0+s.w+3} cy={y0+U_H/4+i*U_H/2} r="1.4" fill="#3b4247"/></g>)}
  <rect x={x0} y={y0} width={s.w} height={s.h} rx="1.5" fill={s.body} stroke={s.bezel} strokeWidth="1"/>
  <rect x={x0+1.5} y={y0+1.5} width={s.w-3} height="2" fill="#ffffff" opacity=".07"/>
  {s.extras.map((e,i)=>e.kind==='vent'?<g key={i}>{Array.from({length:9},(_,k)=><rect key={k} x={e.x+k*10} y={e.y} width="6" height={e.h} rx="2" fill="#000" opacity=".35"/>)}</g>
   :e.kind==='led'?<circle key={i} cx={e.x+e.w/2} cy={e.y+e.h/2} r={e.w/2} fill={on?e.fill:'#2a2f33'}/>
   :e.kind==='screen'?null
   :<g key={i}><rect x={e.x} y={e.y} width={e.w} height={e.h} rx="1.2" fill={e.fill} stroke={e.kind==='psu'?'#5d666c':'#555c63'} strokeWidth=".6"/>
     {e.kind==='psu'&&<><rect x={e.x+4} y={e.y+e.h/2-9} width="5" height="18" rx="2" fill="#5d666c"/>{Array.from({length:6},(_,k)=><circle key={k} cx={e.x+20+(k%2)*10} cy={e.y+14+Math.floor(k/2)*16} r="4" fill="#5b646a"/>)}<circle cx={e.x+e.w-6} cy={e.y+6} r="1.6" fill={on?'#3fd27c':'#3a3f43'}/></>}
     {e.text&&<text x={e.x+e.w/2} y={e.y+(e.kind==='psu'?e.h-4:e.h/2+2)} textAnchor="middle" className="fp-module">{e.text}</text>}</g>)}
  <text x={x0+(device.kind==='server'?50:8)} y={y0+s.h-4} className="fp-brand" style={{fill:s.ink}}>{s.brand} {s.model}</text>
  {s.jacks.map(j=><JackShape key={j.label} j={j} lit={lit(j.slot)}/>)}
  {selected&&<rect x={x0-9} y={y0-4} width={s.w+18} height={s.h+8} rx="4" className="fp-selected"/>}
 </g>;
}
