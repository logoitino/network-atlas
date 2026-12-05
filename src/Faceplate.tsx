import type {Board,Device} from './board';
import {carrier} from './board';
import {deviceOnline} from './hardware';
import {cableAt} from './builderGuide';
import {panelSpec,U_H,type Jack} from './panels';
export {panelSpec,jackFor,faceplatePort,RACK_FACE_W,U_H,type PanelSpec,type Jack} from './panels';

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
 const jacks=s.jacks.map(j=><JackShape key={j.label} j={j} lit={lit(j.slot)}/>);
 const sel=(pad=6)=>selected&&<rect x={x0-pad} y={y0-pad} width={s.w+pad*2} height={s.h+pad*2} rx="8" className="fp-selected"/>;
 if(s.shape==='laptop')return <g className="faceplate">
  <path d={`M${x0+12} ${y0+2} h${s.w-24} a4 4 0 0 1 4 4 v72 h-${s.w-16} v-72 a4 4 0 0 1 4-4z`} fill="#b9c0c5" stroke="#7f888f" strokeWidth="1"/>
  <rect x={x0+18} y={y0+8} width={s.w-36} height="66" rx="2" fill={on?'#1d4f5c':'#141a1e'}/>
  <path d={`M${x0} ${y0+80} h${s.w} l-8 12 h-${s.w-16}z`} fill={s.body} stroke="#8a939a" strokeWidth="1"/>
  <rect x={x0+60} y={y0+84} width="50" height="5" rx="2" fill="#aab2b8"/>
  <path d={`M${x0+s.w-2} ${y0+86} q14 0 14 -10 v-2`} fill="none" stroke="#3a4248" strokeWidth="2"/>
  <rect x={s.jacks[0].x-3} y={s.jacks[0].y-3} width={s.jacks[0].w+6} height={s.jacks[0].h+6} rx="2" fill="#4b5359"/>
  {jacks}
  <text x={x0+s.w/2} y={y0+44} textAnchor="middle" className="fp-screen">{on?s.model:'Off'}</text>
  {selected&&<rect x={x0-5} y={y0-5} width={s.w+28} height={s.h+10} rx="6" className="fp-selected"/>}
 </g>;
 if(s.shape==='tower')return <g className="faceplate">
  <rect x={x0} y={y0} width={s.w} height={s.h} rx="5" fill={s.body} stroke={s.bezel} strokeWidth="1.2"/>
  {Array.from({length:8},(_,k)=><rect key={k} x={x0+10} y={y0+12+k*4} width={s.w-20} height="1.6" fill="#000" opacity=".3"/>)}
  {s.extras.map((e,i)=><g key={i}><rect x={e.x} y={e.y} width={e.w} height={e.h} rx="2" fill={e.fill} stroke="#555c63" strokeWidth=".6"/>{e.kind==='module'&&Array.from({length:4},(_,k)=><rect key={k} x={e.x+6} y={e.y+8+k*15} width={e.w-12} height="9" rx="1" fill="#33393e"/>)}<text x={e.x+e.w/2} y={e.y+e.h-4} textAnchor="middle" className="fp-module">{e.text}</text></g>)}
  {jacks}
  <text x={0} y={y0+s.h-6} textAnchor="middle" className="fp-brand" style={{fill:s.ink}}>{s.brand} {s.model.split(' · ')[0]}</text>
  {sel()}
 </g>;
 if(s.shape==='ap'||s.shape==='disk')return <g className="faceplate">
  {s.shape==='ap'?<rect x={x0+6} y={y0+6} width={s.w-12} height={s.h-24} rx="26" fill={s.body} stroke={s.bezel} strokeWidth="1.4"/>:<circle cx="0" cy={-6} r={s.w/2-8} fill={s.body} stroke={s.bezel} strokeWidth="1.4"/>}
  <circle cx="0" cy={-6} r={s.w/2-30} fill="none" stroke="#e1e6e9" strokeWidth="1.2"/>
  <circle cx="0" cy={-6} r="5" fill={on?'#2aa36b':'#9aa3a8'}/>
  <text x="0" y={22} textAnchor="middle" className="fp-brand" style={{fill:'#7a868c'}}>{s.brand}</text>
  <rect x={-16} y={s.h/2-18} width="32" height="16" rx="3" fill="#d5dbde" stroke="#a9b3b8" strokeWidth=".8"/>
  {jacks}
  {sel(4)}
 </g>;
 if(s.shape==='phone')return <g className="faceplate">
  <path d={`M${x0+6} ${y0+8} h${s.w-46} l10 ${s.h-16} h-${s.w-36}z`} fill={s.body} stroke={s.bezel} strokeWidth="1.2"/>
  <rect x={x0+14} y={y0+14} width="70" height="40" rx="3" fill={on?'#2a5568':'#14191c'}/>
  <rect x={x0+12} y={y0+58} width="22" height="52" rx="10" fill="#1d2023" stroke="#454b50" strokeWidth=".8"/>
  {Array.from({length:12},(_,k)=><rect key={k} x={x0+42+(k%3)*13} y={y0+60+Math.floor(k/3)*12} width="10" height="8" rx="2" fill="#41474c"/>)}
  <rect x={s.w/2-34} y={y0+12} width="30" height={s.h-24} rx="4" fill="#3a3f44" stroke="#5a6166" strokeWidth=".8"/>
  <text x={s.w/2-19} y={y0+24} textAnchor="middle" className="fp-module">Rear</text>
  {jacks}
  {sel(4)}
 </g>;
 return <g className="faceplate">
  <rect x={x0-6} y={y0} width="6" height={s.h} fill="#7d868c"/><rect x={x0+s.w} y={y0} width="6" height={s.h} fill="#7d868c"/>
  {Array.from({length:Math.max(2,s.h/U_H*2)},(_,i)=><g key={i}><circle cx={x0-3} cy={y0+U_H/4+i*U_H/2} r="1.4" fill="#3b4247"/><circle cx={x0+s.w+3} cy={y0+U_H/4+i*U_H/2} r="1.4" fill="#3b4247"/></g>)}
  <rect x={x0} y={y0} width={s.w} height={s.h} rx="1.5" fill={s.body} stroke={s.bezel} strokeWidth="1"/>
  <rect x={x0+1.5} y={y0+1.5} width={s.w-3} height="2" fill="#ffffff" opacity=".07"/>
  {s.extras.map((e,i)=>e.kind==='vent'?<g key={i}>{Array.from({length:Math.max(2,Math.floor(e.w/10))},(_,k)=><rect key={k} x={e.x+k*10} y={e.y} width="6" height={e.h} rx="2" fill="#000" opacity=".35"/>)}</g>
   :e.kind==='led'?<circle key={i} cx={e.x+e.w/2} cy={e.y+e.h/2} r={e.w/2} fill={on?e.fill:'#2a2f33'}/>
   :e.kind==='screen'?null
   :e.kind==='text'?<text key={i} x={e.x} y={e.y+e.h/2+2} className="fp-brand" style={{fill:s.ink,opacity:.75}}>{e.text}</text>
   :<g key={i}><rect x={e.x} y={e.y} width={e.w} height={e.h} rx="1.2" fill={e.fill} stroke={e.kind==='psu'?'#5d666c':'#555c63'} strokeWidth=".6"/>
     {e.kind==='psu'&&<><rect x={e.x+4} y={e.y+e.h/2-Math.min(9,e.h/3)} width="5" height={Math.min(18,e.h*.6)} rx="2" fill="#5d666c"/>{Array.from({length:e.h>50?6:2},(_,k)=><circle key={k} cx={e.x+20+(k%2)*10} cy={e.y+(e.h>50?14+Math.floor(k/2)*16:e.h/2)} r="4" fill="#5b646a"/>)}<circle cx={e.x+e.w-6} cy={e.y+6} r="1.6" fill={on?'#3fd27c':'#3a3f43'}/></>}
     {e.text&&<text x={e.x+e.w/2} y={e.y+(e.kind==='psu'?e.h-4:e.h/2+2)} textAnchor="middle" className="fp-module">{e.text}</text>}</g>)}
  <text x={x0+(device.kind==='server'?50:8)} y={y0+s.h-4} className="fp-brand" style={{fill:s.ink}}>{s.brand} {s.model}</text>
  {jacks}
  {selected&&<rect x={x0-9} y={y0-4} width={s.w+18} height={s.h+8} rx="4" className="fp-selected"/>}
 </g>;
}
