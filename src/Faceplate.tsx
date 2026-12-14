import {psuSpec} from './psuSpec';
import {serviceCables,servicePort,servicePorts,cordRetention,type ServiceConn} from './service';
import {pullTabColour,opticVendor} from './optics';
import {opticLook,slotModule,type OpticLook} from './opticsCatalog';
import {frontPortNumber,jackRow} from './panels';
import {cableConnectors,cableConnectorAt,type ConnectorSpec} from './cableSpec';
import {CABLE_STYLE,breakoutHead,isBreakout} from './cabling';
import {ledMeaning} from './ledMeaning';
import {familyOfBrand,LED_HEX,portLinkLed,singlePortLed} from './ledBehavior';
import {deviceRole,ROLE_STYLE} from './roles';
import {memo} from 'react';
import type {Board,Device} from './board';
import type {DevicePortStates} from './net/worker/protocol';
import {portMedium} from './board';
import {carrier} from './board';
import {deviceOnline} from './hardware';
import {cableAt} from './builderGuide';
import {medium} from './board';
import {portOptic} from './hardware';
import {portStat,type PortStat} from './portTelemetry';
import {panelSpec,U_H,jackLegend,plugTagAnchor,poeStandardOf,type Jack,type PanelSpec} from './panels';
import {ledState} from './anatomy';
export {panelSpec,jackFor,faceplatePort,RACK_FACE_W,U_H,type PanelSpec,type Jack} from './panels';

type Plug={/** v42: the seated module's look (opticsCatalog: shell, pull tab, connector face, fins, WDM bands, PN) */look?:OpticLook;kind:'cable'|'optic'|'dac';color:string;bail?:string;lc?:boolean;tag?:string;/** Connector body seen in the cage/jack (cableSpec.cableConnectors). */conn?:ConnectorSpec};
const CABLE_COL:Record<string,string>={'cat6-ethernet':'#2f6fd6','cat6a-ethernet':'#5b4fd0','om4-lc-lc':'#12a5b8','os2-lc-lc':'#d9a400','sfp28-dac':'#3d434a','qsfp28-dac':'#3d434a','qsfp56-dac':'#3d434a','qsfpdd-dac':'#3d434a','mpo12-om4':'#12a5b8','mpo12-om4-apc':'#12a5b8','mpo12-os2':'#e8c21a','qsfp28-aoc':'#22b8cf',copper:'#2f6fd6',fiber:'#12a5b8'};
/* Which optics show a bail / pull tab (colour always from optics.pullTabColour via tab()). */
const hasBail=(o:string)=>Boolean(o)&&o!=='empty'&&!/^(DAC|AEC|AOC|T1G|T10G)/.test(o);
export const portNo=(label:string)=>{const n=frontPortNumber(label);return Number.isFinite(n)?String(n):'';};

/** Where the model label goes: the first free spot (bottom-left, top-left, bottom-right) that clears every jack, its
    port number and LEDs; a smaller label at bottom-left when nothing is free. */
function brandPlace(s:PanelSpec,x0:number,y0:number,server:boolean):{x:number;y:number;size?:number}{
 // silkscreen size: 4.4 on 1 RU faces (QA31a A-3), 5.6 on taller faces
 const fs=s.h<=U_H?4.4:5.6,text=`${s.brand} ${s.model.split(' · ')[0]}`,cw=fs*.58,bw=text.length*cw,bh=fs;
 // LED extras carry a legend to their right (~22 units); cable tags sit up to 8.6 below a bottom-row jack
 const hit=(x:number,yb:number,w:number)=>s.jacks.some(j=>x<j.x+j.w+1&&x+w>j.x-1&&yb-bh<j.y+j.h+8.6&&yb>j.y-9.8)||s.extras.some(e=>{const ew=e.kind==='led'?e.w+24:e.w;return e.kind!=='vent'&&x<e.x+ew&&x+w>e.x&&yb-bh<e.y+e.h+1&&yb>e.y-1;});
 const cands:[number,number][]=[[x0+(server?50:8),y0+s.h-4],[x0+14,y0+7.2],[x0+s.w-bw-34,y0+s.h-4],[x0+s.w-bw-14,y0+7.2]];
 for(const [x,y] of cands)if(x>x0+4&&x+bw<x0+s.w-4&&!hit(x,y,bw))return {x,y,...(fs!==5.6?{size:fs}:{})};
 // no free spot: rear faces (PSUs/fans edge to edge) carry no model badge; fronts get a small one at bottom-left
 if(/^rear/i.test(s.view))return {x:0,y:0,size:0};
 return {x:x0+(server?50:8),y:y0+s.h-2.2,size:Math.min(fs,4)};
}
/** LED legend text: right of the LED when it clears every jack, port number and other LED; else left of it; else below it;
    else a smaller font to the right. */
function ledLegendPlace(s:PanelSpec,e:{x:number;y:number;w:number;h:number},lab:string):{x:number;y:number;anchor:'start'|'end'|'middle';size?:number}{
 const tw=lab.length*1.9+.6,th=3.2,cy=e.y+e.h/2+1.2;
 const hit=(x:number,y:number,w:number)=>s.jacks.some(j=>x<j.x+j.w+.4&&x+w>j.x-.4&&y-th<j.y+j.h+5&&y>j.y-4.5)||s.extras.some(o=>o!==e&&o.kind!=='text'&&o.kind!=='vent'&&o.w>0&&x<o.x+o.w&&x+w>o.x&&y-th<o.y+o.h&&y>o.y)||x<-s.w/2+1||x+w>s.w/2-1;
 if(!hit(e.x+e.w+1.2,cy,tw))return {x:e.x+e.w+1.2,y:cy,anchor:'start'};
 if(!hit(e.x-1.2-tw,cy,tw))return {x:e.x-1.2,y:cy,anchor:'end'};
 if(!hit(e.x+e.w/2-tw/2,e.y+e.h+3.6,tw))return {x:e.x+e.w/2,y:e.y+e.h+3.6,anchor:'middle'};
 return {x:e.x+e.w+1,y:cy,anchor:'start',size:2.2};
}
const psuInletKind=(d:Device):'C14'|'C16'|'C20'=>{const c=psuSpec(d)?.connector??'';return /C20|C19/.test(c)?'C20':/C16/.test(c)&&!/C14\/C16/.test(c)?'C16':'C14';};
/** IEC 60320 appliance inlet seen head-on: C14 (rounded trapezoid, 3 vertical pins), C16 (C14 with the keying ridge),
    C20 (wide rectangle, 3 horizontal pins). w ≈ 9 units ≈ 13 mm. */
function IecInlet({cx,cy,kind,s=1}:{cx:number;cy:number;kind:'C14'|'C16'|'C20';s?:number}){
 const w=(kind==='C20'?10:8.4)*s,h=(kind==='C20'?6.6:7)*s,x=cx-w/2,y=cy-h/2,c=w*.18;
 const body=kind==='C20'?<rect x={x} y={y} width={w} height={h} rx={.8*s} fill="#0c0e10" stroke="#8a9298" strokeWidth={.4*s}/>
  :<path d={`M${x+c} ${y} h${w-2*c} l${c} ${c} v${h-c} h${-w} v${-(h-c)}z`} fill="#0c0e10" stroke="#8a9298" strokeWidth={.4*s}/>;
 const pins=kind==='C20'?[[-.28,-.1],[.28,-.1],[0,.22]].map(([px,py],k)=><rect key={k} x={cx+px*w-.35*s} y={cy+py*h-.9*s} width={.7*s} height={1.8*s} fill="#c9a34a" transform={k<2?`rotate(90 ${cx+px*w} ${cy+py*h})`:undefined}/>)
  :[[-.25,.12],[.25,.12],[0,-.18]].map(([px,py],k)=><rect key={k} x={cx+px*w-.35*s} y={cy+py*h-.9*s} width={.7*s} height={1.8*s} fill="#c9a34a"/>);
 return <g className="iec-inlet">{body}{kind==='C16'&&<rect x={cx-w*.12} y={y-.6*s} width={w*.24} height={1*s} fill="#8a9298"/>}{pins}</g>;
}
/** A fan module face: grille (rings + spokes) with its slot number. */
function FanGrille({x,y,w,h,n,on,handle}:{x:number;y:number;w:number;h:number;n:string;on:boolean;/** airflow-coded handle colour (panels.handleHex); neutral when the model has no colour code */handle?:string}){
 const r=Math.min(w,h)*.38,cx=x+w/2,cy=y+h/2-(h>w*1.1?h*.06:0);
 return <g className="fan-grille"><rect x={x} y={y} width={w} height={h} rx="1.2" fill="#1d2125" stroke="#555c63" strokeWidth=".6"/>
  {[1,.72,.44].map((k,i)=><circle key={i} cx={cx} cy={cy} r={r*k} fill="none" stroke="#4a5258" strokeWidth=".5"/>)}
  {[0,45,90,135].map(a=><line key={a} x1={cx-r*Math.cos(a*Math.PI/180)} y1={cy-r*Math.sin(a*Math.PI/180)} x2={cx+r*Math.cos(a*Math.PI/180)} y2={cy+r*Math.sin(a*Math.PI/180)} stroke="#4a5258" strokeWidth=".45"/>)}
  <circle cx={cx} cy={cy} r={r*.16} fill="#3a4147"/>
  <circle cx={x+2.4} cy={y+2.4} r="1" fill={on?'#3fd27c':'#3a3f43'}/>
  <rect x={x+w-3} y={y+h*.3} width="1.6" height={h*.4} rx=".6" fill={handle??"#6b7378"}/>
  {h>=14&&<text x={cx} y={y+h-1.6} textAnchor="middle" className="fp-legend" style={{fill:'#9aa3a9'}}>{n}</text>}</g>;
}
/** Seated console / power cords on this face: the moulded cord head inside the inlet (C13/C15/C19 bodies at true size)
    and the vendor's retention part (wire bail, tie clip, strap, P-lock latch). */
function cordHeads(board:Board,device:Device,face:'front'|'rear'){
 const cords=serviceCables(board).filter(c=>c.a.device===device.id||c.b.device===device.id);if(!cords.length)return null;
 return <g className="fp-cords">{cords.map(c=>{const end=c.a.device===device.id?c.a:c.b,sp=servicePort(device,end.port);if(!sp||sp.face!==face)return null;
  const big=sp.conn==='C20'||sp.conn==='C19',w=big?11:9.2,h=big?8.4:7,x=sp.x-w/2,y=sp.y-h/2,col=c.media==='power'?'#16181b':'#3b82f6',ret=cordRetention(device,end.port);
  // the cord head stands proud of the inlet (lit edge + shadow) and the cord drops away below it
  return <g key={c.id}><path d={`M${sp.x-1.6} ${y+h} L${sp.x-1.3} ${y+h+7} L${sp.x+1.3} ${y+h+7} L${sp.x+1.6} ${y+h}z`} fill={col} stroke="#4b5359" strokeWidth=".35"/><rect x={x-.4} y={y-.4} width={w+.8} height={h+.8} rx="1.5" fill="#000" opacity=".4"/><rect x={x} y={y} width={w} height={h} rx="1.2" fill={col} stroke="#6b747a" strokeWidth=".45"/><rect x={x+.8} y={y+.7} width={w-1.6} height=".7" rx=".3" fill="#fff" opacity=".14"/>
   {sp.conn==='C16'&&<rect x={x+w*.4} y={y-.2} width={w*.2} height="1.1" fill="#000"/>}
   {ret==='wire-bail'&&<path d={`M${x-1} ${y+h} v${-h-1.2} h${w+2} v${h+1.2}`} fill="none" stroke="#c9d1d6" strokeWidth=".45"/>}
   {ret==='tie-clip'&&<rect x={x-1.2} y={y+h*.35} width={w+2.4} height="1" fill="#e8e8e8"/>}
   {ret==='strap'&&<rect x={x+w*.2} y={y-1.4} width={w*.6} height={h+2.8} rx=".6" fill="none" stroke="#2b2b2b" strokeWidth=".9"/>}
   {ret==='p-lock'&&<rect x={x+w*.38} y={y+.6} width={w*.24} height="1.3" fill="#d23b3b"/>}
   <title>{`${sp.label} · cord seated${ret!=='none'?` · retained by ${ret.replace('-',' ')}`:''}`}</title></g>;})}</g>;
}
/** One jack, drawn like the real part: shield/cage, contacts or LC bores, latch, LEDs, and what's plugged in. */
function JackShape({j,stat,plug,lod,legendInk,spec,locate,dev}:{dev?:string;j:Jack;stat?:PortStat;plug?:Plug;lod:number;legendInk:string;spec:PanelSpec;/** v40 locator LED (port card Locate): both port LEDs blink blue at 2 Hz */locate?:boolean}){
 const row=jackRow(spec.jacks,j),st=stat?.state,top=row==='top'||(row==='single'&&j.y+j.h/2<=0);
 // Vendor LED tables: link colour by speed (UniFi), disabled = yellow on Arista; activity blinks at a rate set by the port counters.
 // v40: vendor LED tables (ledBehavior.portLinkLed) — cable-in-no-link is OFF, amber only for err-disabled/blocking/faults, Nexus amber when disabled
 const fam=familyOfBrand(spec.brand),pl=portLinkLed(fam,spec.model,st??'notconnect',{speed:stat?.speed,util:stat?.counters?.util,reason:stat?.reason}),hz=locate?2:pl.hz;
 const link=locate?LED_HEX.blue:LED_HEX[pl.colour];
 const act=locate?LED_HEX.blue:st==='up'?link:'#141a1e',blinkCls=hz>0?'led-blink':'',blinkSt=hz>0?{animationDuration:`${(1/hz).toFixed(3)}s`}:undefined;
 const poe=stat?.poe?.status==='delivering';
 // v43: data-led / data-led-look on every port LED so the Explain layer can say "This light means…" (ledMeaning)
 const ledLook=locate?'blinking blue':pl.colour==='off'?'off':pl.alt?`alternating ${pl.alt}/${pl.colour}`:`${hz>0?'blinking':'solid'} ${pl.colour}`,actLook=poe?'solid amber':st==='up'?ledLook:'off',ledA=!j.slot?{}:{'data-led':`port:${j.slot}`,'data-led-look':ledLook,'data-led-hz':String(hz),...(dev?{'data-led-device':dev}:{})},actA=!j.slot?{}:{'data-led':`port:${j.slot}`,'data-led-look':actLook,'data-led-hz':String(poe?0:st==='up'?hz:0),'data-led-role':poe?'poe':'activity',...(dev?{'data-led-device':dev}:{})};
 const ledY=top?j.y-2.2:j.y+j.h+0.8;
 const num=lod>=1&&jackLegend(j);
 const tagEl=plug?.tag&&lod>=1?(()=>{const a=plugTagAnchor(spec,j);return <text x={a.x} y={a.y} textAnchor="middle" className="fp-plugtag">{plug.tag}</text>;})():null;
 const numEl=num?<text x={j.x+j.w/2} y={top?j.y-3:j.y+j.h+4.6} textAnchor="middle" className="fp-portno" style={{fill:legendInk}}>{num}</text>:null;
 if(j.type==='rj45'){
  const latchY=top?j.y+.6:j.y+j.h-2.2;
  return <g className={`jack jack-rj45${st==='up'?' is-up':''}`}>
   <rect x={j.x-.5} y={j.y-.5} width={j.w+1} height={j.h+1} rx=".9" fill="#a4abb1" opacity=".55"/>
   <rect x={j.x} y={j.y} width={j.w} height={j.h} rx=".7" fill="#07090b" stroke="#5f6870" strokeWidth=".35"/>
   <rect x={j.x+j.w*.3} y={latchY} width={j.w*.4} height="1.6" fill="#1f262c"/>
   {lod>=2&&!plug&&Array.from({length:8},(_,k)=><rect key={k} x={j.x+.9+k*(j.w-1.8)/8} y={top?j.y+j.h-2:j.y+.6} width={(j.w-1.8)/8*.55} height="1.4" fill="#c9a34a"/>)}
   {plug&&/* Seated RJ-45 seen head-on: the moulded boot fills the aperture, the snagless latch cover shows on the latch side
      (up on the top row, down on the bottom row of a stacked pair) and the round jacket leaves the boot centre. */
    <g className="plug-rj45">{/* the boot stands proud of the face (slight overhang + shadow) and the jacket leaves it towards the row's outer edge */}
     <rect x={j.x-.25} y={j.y-.25} width={j.w+.5} height={j.h+.5} rx={Math.min(1.4,j.w*.16)} fill="#000" opacity=".35"/>
     <path d={top?`M${j.x+j.w*.32} ${j.y} L${j.x+j.w*.36} ${j.y-3.4} L${j.x+j.w*.64} ${j.y-3.4} L${j.x+j.w*.68} ${j.y}z`:`M${j.x+j.w*.32} ${j.y+j.h} L${j.x+j.w*.36} ${j.y+j.h+3.4} L${j.x+j.w*.64} ${j.y+j.h+3.4} L${j.x+j.w*.68} ${j.y+j.h}z`} fill={plug.color} stroke="#0b0e10" strokeWidth=".25"/>
     <rect x={j.x+.35} y={j.y+.35} width={j.w-.7} height={j.h-.7} rx={Math.min(1.2,j.w*.14)} fill={plug.color} stroke="#0b0e10" strokeWidth=".3"/>
     <rect x={j.x+.8} y={top?j.y+.7:j.y+j.h-.7-j.h*.2} width={j.w-1.6} height={j.h*.2} rx=".4" fill="#eef3f6" opacity=".55"/>
     <rect x={j.x+j.w*.28} y={top?j.y-.6:j.y+j.h-.5} width={j.w*.44} height="1.1" rx=".4" fill={plug.color} stroke="#0b0e10" strokeWidth=".2"/>
     <circle cx={j.x+j.w/2} cy={j.y+j.h*(top?.6:.4)} r={Math.min(j.w,j.h)*.27} fill={plug.color} stroke="#0b0e10" strokeWidth=".3"/>
     {lod>=2&&<circle cx={j.x+j.w/2-Math.min(j.w,j.h)*.09} cy={j.y+j.h*(top?.6:.4)-Math.min(j.w,j.h)*.09} r={Math.min(j.w,j.h)*.08} fill="#ffffff" opacity=".35"/>}</g>}
   {singlePortLed(spec.model)?/* Catalyst: one bi-colour port LED (STAT mode: link colour, blinking with activity) */<><rect {...ledA} data-led-pad="" className="led-hit" x={j.x+j.w/2-2} y={ledY-1.2} width="4" height="3.5" fill="transparent" pointerEvents="all"/><rect {...ledA} x={j.x+j.w/2-.9} y={ledY} width="1.8" height="1.1" rx=".3" fill={link} className={blinkCls} style={blinkSt}/></>:<>
   <rect {...ledA} data-led-pad="" className="led-hit" x={j.x-.6} y={ledY-1.2} width="3.7" height="3.5" fill="transparent" pointerEvents="all"/>
   <rect {...actA} data-led-pad="" className="led-hit" x={j.x+j.w-3.1} y={ledY-1.2} width="3.7" height="3.5" fill="transparent" pointerEvents="all"/>
   <rect {...ledA} x={j.x+.4} y={ledY} width="1.7" height="1.1" rx=".3" fill={link}/>
   <rect {...actA} x={j.x+j.w-2.1} y={ledY} width="1.7" height="1.1" rx=".3" fill={poe?'#f2c14a':act} className={!poe?blinkCls:''} style={!poe?blinkSt:undefined}/></>}
   {numEl}{tagEl}
  </g>;
 }
 if(j.type==='sfp'||j.type==='qsfp'){
  const q=j.type==='qsfp';
  return <g className="jack jack-cage">
   <rect x={j.x} y={j.y} width={j.w} height={j.h} rx=".5" fill="#c3cad0" stroke="#7d868d" strokeWidth=".4"/>
   {lod>=2&&Array.from({length:q?6:4},(_,k)=><rect key={k} x={j.x+1+k*(j.w-2)/(q?6:4)} y={j.y-.5} width=".6" height=".9" fill="#9aa3aa"/>)}
   <rect x={j.x+1} y={j.y+1} width={j.w-2} height={j.h-2} fill="#05070a"/>
   {plug&&/* what sticks out of the cage: DAC/AOC head with its pull tab, or the optic's LC/MPO boots, with the jacket leaving towards the outer edge */
    <path className="plug-tail" d={top?`M${j.x+j.w*.3} ${j.y} L${j.x+j.w*.36} ${j.y-3.2} L${j.x+j.w*.64} ${j.y-3.2} L${j.x+j.w*.7} ${j.y}z`:`M${j.x+j.w*.3} ${j.y+j.h} L${j.x+j.w*.36} ${j.y+j.h+3.2} L${j.x+j.w*.64} ${j.y+j.h+3.2} L${j.x+j.w*.7} ${j.y+j.h}z`} fill={plug.kind==='optic'?'#0b0e10':plug.color} stroke="#0b0e10" strokeWidth=".25"/>}
   {plug?.kind==='dac'&&<g><rect x={j.x+.8} y={j.y+.8} width={j.w-1.6} height={j.h-1.6} fill="#d5dbe0" stroke="#89939a" strokeWidth=".3"/><rect x={j.x+j.w*.2} y={j.y+j.h*.25} width={j.w*.6} height={j.h*.5} rx=".8" fill="#2a2f34"/><rect x={j.x+j.w*.35} y={top?j.y-1.6:j.y+j.h+.2} width={j.w*.3} height="1.4" fill={plug.look?.dac||plug.tag==='AOC'?(plug.tag==='AOC'?'#f97316':plug.look?.tab??'#e04b4b'):'#e04b4b'}/></g>}
   {(plug?.kind==='optic'||plug?.kind==='cable')&&plug.bail&&<g>
    <rect x={j.x+.9} y={j.y+.9} width={j.w-1.8} height={j.h-1.8} fill="#3a4147"/>
    {plug.kind==='cable'&&plug.conn&&/^mpo/.test(plug.conn.kind)?<g>
     <rect x={j.x+j.w*.16} y={j.y+j.h*.3} width={j.w*.68} height={j.h*.4} rx=".4" fill={plug.conn.body} stroke="#0c2a30" strokeWidth=".25"/>
     <rect x={j.x+j.w*.44} y={top?j.y+j.h*.24:j.y+j.h*.66} width={j.w*.12} height={j.h*.08} fill={plug.conn.body}/>
     {lod>=2&&Array.from({length:12},(_,k)=><rect key={k} x={j.x+j.w*.2+k*j.w*.6/12} y={j.y+j.h*.47} width={j.w*.025} height={j.h*.06} fill="#e8f3f4"/>)}</g>
    :plug.kind==='optic'&&plug.look?<OpticFace j={j} look={plug.look} lod={lod}/>
    :<><rect x={j.x+j.w*.18} y={j.y+j.h*.28} width={j.w*.27} height={j.h*.44} rx=".4" fill={plug.kind==='cable'?(plug.conn&&plug.conn.kind!=='lc-uniboot'?plug.conn.body:plug.color):'#0b0e10'}/>
    <rect x={j.x+j.w*.55} y={j.y+j.h*.28} width={j.w*.27} height={j.h*.44} rx=".4" fill={plug.kind==='cable'?(plug.conn&&plug.conn.kind!=='lc-uniboot'?plug.conn.body:plug.color):'#0b0e10'}/>
    {plug.kind==='cable'&&plug.conn?.kind==='lc-duplex'&&<rect x={j.x+j.w*.18} y={j.y+j.h*.46} width={j.w*.64} height={j.h*.08} fill="#d9dee2"/>}</>}
    {lod>=1&&plug.kind==='optic'&&!plug.look&&<><circle cx={j.x+j.w*.315} cy={j.y+j.h/2} r=".55" fill="#d9dee2"/><circle cx={j.x+j.w*.685} cy={j.y+j.h/2} r=".55" fill="#d9dee2"/></>}
    {plug.look&&<OpticDecor j={j} look={plug.look} lod={lod} top={top}/>}
    <path d={top?`M${j.x+.6} ${j.y+.8} h${j.w-1.2}`:`M${j.x+.6} ${j.y+j.h-.8} h${j.w-1.2}`} stroke={plug.bail} strokeWidth="1.2"/>
   </g>}
   <><rect {...ledA} data-led-pad="" className="led-hit" x={j.x+j.w/2-2} y={ledY-1.2} width="4" height="3.5" fill="transparent" pointerEvents="all"/><rect {...ledA} x={j.x+j.w/2-.9} y={ledY} width="1.8" height="1.1" rx=".3" fill={link} className={blinkCls} style={blinkSt}/></>
   {numEl}{tagEl}
  </g>;
 }
 if(j.type==='lc'){
  const col=plug?.color;
  return <g className="jack jack-lc">
   <rect x={j.x} y={j.y} width={j.w} height={j.h} rx="1" fill="#2bb5c7" stroke="#0f5f6a" strokeWidth=".5"/>
   {plug?.conn&&/^sc-/.test(plug.conn.kind)?<rect x={j.x+j.w*.25} y={j.y+j.h*.15} width={j.w*.5} height={j.h*.7} rx=".4" fill={plug.conn.body} stroke="#0b3b1c" strokeWidth=".3"/>:col?<><rect x={j.x+j.w*.12} y={j.y+j.h*.18} width={j.w*.34} height={j.h*.64} rx=".5" fill={col} stroke="#0c2a30" strokeWidth=".3"/><rect x={j.x+j.w*.54} y={j.y+j.h*.18} width={j.w*.34} height={j.h*.64} rx=".5" fill={col} stroke="#0c2a30" strokeWidth=".3"/></>
   :<><circle cx={j.x+j.w*.3} cy={j.y+j.h/2} r="1.4" fill="#063a42"/><circle cx={j.x+j.w*.7} cy={j.y+j.h/2} r="1.4" fill="#063a42"/>{lod>=2&&<><circle cx={j.x+j.w*.3} cy={j.y+j.h/2} r=".5" fill="#e8f3f4"/><circle cx={j.x+j.w*.7} cy={j.y+j.h/2} r=".5" fill="#e8f3f4"/></>}</>}
   {num&&<text x={j.x+j.w/2} y={j.y+j.h+4.4} textAnchor="middle" className="fp-portno" style={{fill:legendInk}}>{num}</text>}
  </g>;
 }
 if(j.type==='mpo'){
  // MPO adapter: black housing, key slot on top, aqua (UPC) insert; pinned (male) cassette sides show two guide pins.
  const col=plug?.color,pinned=/pinned \(male\)/.test(j.label);
  return <g className="jack jack-mpo"><rect x={j.x} y={j.y} width={j.w} height={j.h} rx=".8" fill="#121517" stroke="#4b5157" strokeWidth=".5"/>
   <rect x={j.x+j.w/2-1.4} y={j.y-.9} width="2.8" height="1.2" rx=".3" fill="#4b5157"/>
   {col?<rect x={j.x+j.w*.12} y={j.y+j.h*.2} width={j.w*.76} height={j.h*.6} rx=".5" fill={col} stroke="#0c2a30" strokeWidth=".3"/>:<rect x={j.x+j.w*.18} y={j.y+j.h*.32} width={j.w*.64} height={j.h*.36} rx=".3" fill="#2bb5c7"/>}
   {!col&&lod>=2&&pinned&&<><circle cx={j.x+j.w*.12} cy={j.y+j.h/2} r=".55" fill="#d6dde2"/><circle cx={j.x+j.w*.88} cy={j.y+j.h/2} r=".55" fill="#d6dde2"/></>}
   {num&&<text x={j.x+j.w/2} y={j.y+j.h+4.4} textAnchor="middle" className="fp-portno" style={{fill:legendInk}}>{num}</text>}
  </g>;
 }
 if(j.type==='usb')return <g><rect x={j.x} y={j.y} width={j.w} height={j.h} rx=".8" fill="#0d1013" stroke="#7d868d" strokeWidth=".5"/>{lod>=1&&<rect x={j.x+1} y={j.y+1.4} width={j.w-2} height={j.h*.35} fill="#2f6fd6"/>}</g>;
 if(j.type==='blank'&&/^VGA/i.test(j.label)){const t=j.w*.12;/* DE-15: trapezoid shell, 15 pins in 3 rows (5/5/5) */return <g><path d={`M${j.x} ${j.y} h${j.w} l${-t} ${j.h} h${-(j.w-2*t)}z`} fill="#14181b" stroke="#8a9298" strokeWidth=".4"/>{[0,1,2].flatMap(r=>[0,1,2,3,4].map(k=><circle key={`${r}${k}`} cx={j.x+j.w*(.2+k*.15)+(r===1?j.w*.04:0)-(r===2?0:0)} cy={j.y+j.h*(.25+r*.25)} r={j.h*.06} fill="#c9a34a"/>))}<circle cx={j.x-1.4} cy={j.y+j.h/2} r=".8" fill="#8a9298"/><circle cx={j.x+j.w+1.4} cy={j.y+j.h/2} r=".8" fill="#8a9298"/></g>;}
 if(j.type==='blank'&&/inlet|C1[46]|C20/i.test(j.label))return <IecInlet cx={j.x+j.w/2} cy={j.y+j.h/2} kind={/C20/.test(j.label)?'C20':/C16/.test(j.label)?'C16':'C14'} s={Math.min(1.1,j.h/7)}/>;
 return <g><rect x={j.x} y={j.y} width={j.w} height={j.h} rx="1" fill="#1b2024" stroke="#6b737a" strokeWidth=".5"/>{lod>=2&&Array.from({length:3},(_,k)=><circle key={k} cx={j.x+2.5+k*(j.w-5)/2} cy={j.y+j.h/2} r=".45" fill="#8a9298"/>)}</g>;
}

/** v42: the face of a seated module with no cable: the receptacle(s) its connector needs — duplex LC, MPO-12/16 (one or two
    for twin-port OSFP), 2 × duplex LC, CS / SN, SC, RJ-45 for copper SFPs — and its printed part number at close zoom. */
function OpticFace({j,look,lod}:{j:Jack;look:OpticLook;lod:number}){
 const c=look.connector,dark='#0b0e10',ring='#6b747b',ferr='#d9dee2',x=j.x,y=j.y,w=j.w,h=j.h;
 const lcPair=(cx:number,cw:number)=><g key={cx}><rect x={cx} y={y+h*.3} width={cw*.42} height={h*.4} rx=".3" fill={dark} stroke={ring} strokeWidth=".15"/><rect x={cx+cw*.58} y={y+h*.3} width={cw*.42} height={h*.4} rx=".3" fill={dark} stroke={ring} strokeWidth=".15"/>
  {lod>=1&&<><circle cx={cx+cw*.21} cy={y+h/2} r={Math.min(.5,cw*.09)} fill={ferr}/><circle cx={cx+cw*.79} cy={y+h/2} r={Math.min(.5,cw*.09)} fill={ferr}/></>}</g>;
 const mpo=(mx:number,mw:number,apc:boolean,n:number)=><g key={mx}><rect x={mx} y={y+h*.34} width={mw} height={h*.32} rx=".35" fill={dark} stroke={apc?'#16a34a':ring} strokeWidth=".2"/>
  {lod>=2&&Array.from({length:n},(_,k)=><rect key={k} x={mx+mw*.08+k*mw*.84/n} y={y+h*.47} width={mw*.84/n*.5} height={h*.06} fill={ferr}/>)}<rect x={mx+mw*.42} y={y+h*.28} width={mw*.16} height={h*.06} fill={dark}/></g>;
 let face:React.ReactNode;
 if(c==='RJ-45')face=<g><rect x={x+w*.2} y={y+h*.22} width={w*.6} height={h*.56} fill={dark} stroke={ring} strokeWidth=".2"/><rect x={x+w*.38} y={y+h*.7} width={w*.24} height={h*.1} fill={dark}/>{lod>=2&&Array.from({length:8},(_,k)=><rect key={k} x={x+w*.24+k*w*.065} y={y+h*.26} width={w*.03} height={h*.12} fill="#c9a34a"/>)}</g>;
 else if(c==='2×MPO-12'||c==='2×MPO-12 APC')face=<>{mpo(x+w*.08,w*.38,c.endsWith('APC'),12)}{mpo(x+w*.54,w*.38,c.endsWith('APC'),12)}</>;
 else if(/^MPO/.test(c))face=mpo(x+w*.14,w*.72,/APC/.test(c),/16/.test(c)?16:/24/.test(c)?12:12);
 else if(c==='2×LC duplex')face=<>{lcPair(x+w*.08,w*.38)}{lcPair(x+w*.54,w*.38)}</>;
 else if(c==='CS'||c==='SN')face=<>{lcPair(x+w*.16,w*.3)}{lcPair(x+w*.54,w*.3)}</>;
 else if(c==='SC'||c==='LC simplex')face=<rect x={x+w*.36} y={y+h*.26} width={w*.28} height={h*.48} rx=".3" fill={c==='SC'?'#16a34a':dark} stroke={ring} strokeWidth=".15"/>;
 else face=lcPair(x+w*.18,w*.64);
 return <g className="optic-face">{face}</g>;
}
/** Pull-tab colour band, WDM wavelength bands, OSFP heat-sink fins and the printed part number. */
function OpticDecor({j,look,lod,top}:{j:Jack;look:OpticLook;lod:number;top:boolean}){
 const edge=top?j.y+j.h-.45:j.y+.45;
 return <g className="optic-decor">
  {look.bands.length>0&&lod>=1&&look.bands.map((b,i)=><rect key={i} x={j.x+j.w*.08+i*j.w*.07} y={top?j.y+1.85:j.y+j.h-2.35} width={j.w*.05} height=".5" fill={b}/>)}
  {look.fins&&lod>=1&&/* OSFP finned top: the heat-sink fin ends run along the module's top edge (opposite its pull tab) */Array.from({length:Math.max(6,Math.round(j.w/1.2))},(_,k)=><rect key={k} x={j.x+1.1+k*(j.w-2.2)/Math.max(6,Math.round(j.w/1.2))} y={top?j.y+j.h-1.9:j.y+1.1} width=".32" height=".8" fill="#a9b2b8"/>)}
  {lod>=2&&<text x={j.x+j.w/2} y={edge+(top?-.25:.6)} textAnchor="middle" className="fp-optpn" style={{fontSize:`${Math.max(.6,Math.min(1.1,j.w/14))}px`}}>{look.label}</text>}
 </g>;
}
/** Bail / pull-tab colour by the switch vendor's optic convention (optics.PULL_TAB). */
const tab=(d:Device,o:string)=>pullTabColour(o,opticVendor(panelSpec(d).brand)).hex;
function plugFor(board:Board,device:Device,slot?:string):Plug|undefined{
 if(!slot)return;
 const c=cableAt(board,{device:device.id,port:slot}),opt=portMedium(device,slot)==='fiber'&&device.kind!=='patch'&&(c||device.optics?.[slot])?portOptic(device,slot):undefined;
 const jc=String(panelSpec(device).jacks.find(x=>x.slot===slot)?.conn??''),rate=/SFP28/.test(jc)?25:/SFP56/.test(jc)?50:/SFP\+/.test(jc)?10:/^SFP$/.test(jc)?1:undefined;
 const mod=opt&&opt!=='empty'?slotModule(device,slot,opt,panelSpec(device).brand,rate):undefined,look=mod?opticLook(mod.type,mod,opticVendor(panelSpec(device).brand),opt):undefined;
 if(c){const ct=c.type??'',col=c.jacket??CABLE_COL[c.type??c.media]??(c.type?CABLE_STYLE[c.type]?.color:undefined)??'#64748b';
  const ends=c.type?cableConnectors(c.type):undefined,conn=ends?(isBreakout(c.type)&&breakoutHead(board,c)?.device===device.id&&breakoutHead(board,c)?.port===slot?ends[0]:isBreakout(c.type)?ends[1]:cableConnectorAt(c.type!,opt)):undefined; /* GPON drop: SC/UPC plug in the OLT optic, SC/APC elsewhere */
  const r=((p:Plug|undefined)=>p?{...p,...(conn?{conn}:{}),...(look?{look}:{})}:p);if(/dac|aec/.test(ct)||/DAC|AEC/.test(opt??''))return r({kind:'dac',color:col,tag:/aec/.test(ct)?'AEC':'DAC'});if(opt&&hasBail(opt))return r({kind:'cable',color:col,bail:tab(device,opt),tag:opt.replace(/-\d+$/,'')});return r({kind:'cable',color:col,tag:/cat6a/.test(ct)?'6A':/cat6/.test(ct)?'C6':/mpo/.test(ct)?'MPO':/aoc/.test(ct)?'AOC':undefined});}
 if(opt&&hasBail(opt))return {kind:'optic',color:'#0b0e10',bail:look?.tab??tab(device,opt),tag:opt.replace(/-\d+$/,''),...(look?{look}:{})};
 if(opt&&/DAC|AEC/.test(opt))return {kind:'dac',color:'#3d434a',...(look?{look}:{})};
 if(opt&&/AOC/.test(opt))return {kind:'dac',color:'#3d434a',tag:'AOC',...(look?{look}:{})};
 if(opt&&/^T1G|^T10G/.test(opt))return {kind:'optic',color:'#0b0e10',bail:'#111827',...(look?{look}:{})}; // copper SFP: RJ-45 face, black bail
}

/** Decorative chassis. Interactive port targets are layered on top by the caller. */
/** Memoised: a faceplate only re-renders when its board, device, selection, detail level or face changes. */
/** What a faceplate shows depends on its own device (not where it sits on the map) and on the cables, cords and peers
    plugged into it. Moving any device, panning, hovering or editing unrelated gear must not re-render every faceplate. */
type FpProps={board:Board;device:Device;selected?:boolean;lod?:number;side?:'front'|'rear';/** v36: this device's port states from the engine worker (when present, no telemetry runs in render) */ports?:DevicePortStates};
const MOVE_KEYS=new Set(['x','y']);
const sameDeviceIgnoringPlace=(a:Device,b:Device)=>{if(a===b)return true;const ka=Object.keys(a),kb=Object.keys(b);if(ka.length!==kb.length)return false;for(const k of ka)if(!MOVE_KEYS.has(k)&&(a as never)[k]!==(b as never)[k])return false;return true;};
/** Topology revision: the board without positions (devices minus x/y, cables, cords, traffic state). Positions-only
    changes (drag, tidy, undo glide) keep it, so no faceplate re-renders; any config/cabling change re-renders them all. */
const TOPO=new WeakMap<Board,string>();
function topoSig(b:Board):string{let h=TOPO.get(b);if(h!==undefined)return h;
 h=JSON.stringify(b,(k,v)=>k==='x'||k==='y'?undefined:v);TOPO.set(b,h);return h;}
/* v36 perf: per-port telemetry and LED state are computed once per board revision (boards are immutable), not on every
   faceplate render — a zoom tier change re-renders jack geometry but never re-runs portStat / ledState / macsBehind / poeSummary */
const statMemo=new WeakMap<Board,Map<string,PortStat>>(),ledMemo=new WeakMap<Board,Map<string,{color:string;blink:boolean}|null>>();
const liteIdx=new WeakMap<DevicePortStates,Map<string,PortStat>>();
/** the worker's compact port state, shaped like the PortStat fields a jack reads (state, speed, util, PoE) */
function liteStat(ps:DevicePortStates,slot:string):PortStat|undefined{let m=liteIdx.get(ps);if(!m){m=new Map();for(const x of ps.ports)m.set(x.port,{state:x.state,speed:x.speed,counters:{util:x.util},...(x.poe?{poe:{status:x.poe.status}}:{})} as unknown as PortStat);liteIdx.set(ps,m);}return m.get(slot);}
function statOf(b:Board,d:Device,slot:string):PortStat{let m=statMemo.get(b);if(!m){m=new Map();statMemo.set(b,m);}const k=d.id+'\u0000'+slot;let v=m.get(k);if(!v){v=portStat(b,d,slot);m.set(k,v);}return v;}
/** v40 port card: a close-up of one jack/cage on its real faceplate — the neighbouring jacks for context, the LEDs in their
    live colours/blink rates and whatever is plugged in (boot, optic bail, DAC head), drawn by the same JackShape the chassis
    uses so card and faceplate always agree. The target jack gets a thin focus ring. */
export function JackZoom({board,device,port,width=220}:{board:Board;device:Device;port:string;width?:number}){
 const front=panelSpec(device),rear=panelSpec(device,{side:'rear'});
 const s=front.jacks.some(j=>j.slot===port)?front:rear.jacks.some(j=>j.slot===port)?rear:undefined;const j=s?.jacks.find(x=>x.slot===port);
 if(!s||!j)return null;
 const padX=Math.max(j.w*2.6,18),padY=Math.max(j.h*1.15,9),x0=j.x-padX,x1=j.x+j.w+padX,y0=j.y-padY,y1=j.y+j.h+padY;
 const near=s.jacks.filter(k=>k.x<x1&&k.x+k.w>x0&&k.y<y1&&k.y+k.h>y0);
 const ink=s.ink??'#e9eef0';
 return <svg className="jack-zoom" viewBox={`${x0} ${y0} ${x1-x0} ${y1-y0}`} width={width} height={width*(y1-y0)/(x1-x0)} role="img" aria-label={`${j.label} close-up`}>
  <rect x={x0} y={y0} width={x1-x0} height={y1-y0} fill={s.body} rx="1.5"/>
  {near.map(k=><g key={k.label} opacity={k===j?1:.55}><JackShape dev={device.id} j={k} spec={s} lod={3} legendInk={ink} locate={Boolean((device as {hw?:{locatePort?:string}}).hw?.locatePort)&&k.slot===(device as {hw?:{locatePort?:string}}).hw?.locatePort} stat={k.slot?statOf(board,device,k.slot):undefined} plug={plugFor(board,device,k.slot)}/></g>)}
  <rect className="port-ap-sel" data-port-hl={j.slot} x={j.x} y={j.y} width={j.w} height={j.h} rx=".5" vectorEffect="non-scaling-stroke"/> {/* v49: translucent fill over the aperture + inset outline, clipped to the jack */}
 </svg>;
}
/** v43: blink rate of a status LED — the vendor pattern from the live state when it carries one (boot sequence, UniFi), else the
    LED-meaning table row for that look, so what blinks on screen matches ledMeaning exactly. */
function sysHz(b:Board,d:Device,lab:string,ls:{blink:boolean;look?:string;hz?:number}|null):number{if(!ls?.blink)return 0;if(ls.hz)return ls.hz;
 const id=/^(BCN|LOC|ID|UID|BEACON)$/i.test(lab)?'led:BEACON':`led:${lab}`;return ledMeaning(b,d.id,id)?.hz||1;}
function ledOf(b:Board,d:Device,id:string):{color:string;blink:boolean}|null{let m=ledMemo.get(b);if(!m){m=new Map();ledMemo.set(b,m);}const k=d.id+'\u0000'+id;if(m.has(k))return m.get(k)!;let v:{color:string;blink:boolean}|null=null;try{v=ledState(b,d,id) as {color:string;blink:boolean};}catch{v=null;}m.set(k,v);return v;}
const sameFace=(p:FpProps,n:FpProps)=>p.ports===n.ports&&p.selected===n.selected&&p.lod===n.lod&&p.side===n.side&&sameDeviceIgnoringPlace(p.device,n.device)&&(p.board===n.board||topoSig(p.board)===topoSig(n.board));
export const Faceplate=memo(FaceplateImpl,sameFace);
/** Real connector body size (panel units ≈ 1.39 mm) per service connector, for hit targets and cord heads. */
export const SERVICE_JACK:Record<ServiceConn,[number,number]>={'C13':[9.2,7],'C14':[9.2,7],'C16':[9.2,7],'C19':[11,8.4],'C20':[11,8.4],'5-15R':[10,10],'L6-30R':[13,13],'RJ45-console':[8.2,9.5],'USB-console':[6,3.2],'USB':[8.5,3.2],'adapter':[7,7]};
/** Invisible hit target over every service jack on this face (PDU outlets, PSU inlets, console / USB): carries
    `data-service-port="<device>:<port>"`, `data-conn` and `data-kind`, so a pointerdown can start a power-cord or console
    carry (cords that fit: service.serviceTypesFor(device, port); legal far ends: service.serviceTargets). */
function serviceHits(d:Device,face:'front'|'rear'){const sps=servicePorts(d).filter(p=>p.face===face);if(!sps.length)return null;
 return <g className="svc-ports">{sps.map(p=>{const [w,h]=SERVICE_JACK[p.conn]??[8,8];return <rect key={p.port} className={`svc-port svc-${p.kind}`} data-service-port={`${d.id}:${p.port}`} data-conn={p.conn} data-kind={p.kind} role="button" aria-label={`${d.name} ${p.label}`} x={p.x-w/2-1} y={p.y-h/2-1} width={w+2} height={h+2} fill="transparent" style={{cursor:'pointer'}}><title>{p.label}</title></rect>;})}</g>;}
/** The service jack under a screen point (for drag-and-drop), or null. */
export function servicePortUnder(x:number,y:number):{device:string;port:string;conn:string;kind:string}|null{const el=document.elementFromPoint(x,y)?.closest('[data-service-port]');if(!el)return null;const id=el.getAttribute('data-service-port')!,i=id.lastIndexOf(':');return {device:id.slice(0,i),port:id.slice(i+1),conn:el.getAttribute('data-conn')??'',kind:el.getAttribute('data-kind')??''};}
/** The ISP / Internet node on a map is the provider's network, not owned gear: it renders as a cloud at every zoom. */
export const isProviderCloud=(d:Device)=>!d.rack&&deviceRole(d)==='internet'&&d.modelKey!=='nokia-g-010g-p';
/** Low-detail stand-in shape for the far map LOD: the cloud for provider nodes, a rounded case for desktop units. */
export function farShape(d:Device):{cloud:boolean;rx:number}{const s=panelSpec(d);return {cloud:isProviderCloud(d),rx:s.shape==='laptop'?6:s.u===0&&!d.rack&&s.shape==='rack'?Math.min(7,s.h*.22):2};}
export function FarCloud({device}:{device:Device}){const s=panelSpec(device),w=s.w,h=s.h,x0=-w/2,y0=-h/2,B:[number,number,number][]=[[.18,.62,.38],[.36,.38,.5],[.6,.32,.56],[.82,.58,.4]];
 return <g className="far-face fp-cloud" fill="#d9e7f6" stroke="#9bbbe0" strokeWidth="1.2">{B.map(([cx,cy,r],k)=><circle key={k} cx={x0+w*cx} cy={y0+h*cy} r={h*r}/>)}<rect x={x0+w*.14} y={y0+h*.45} width={w*.72} height={h*.55} rx={h*.25} stroke="none"/>
  <text x={0} y={y0+h*.55} textAnchor="middle" stroke="none" style={{fill:'#1e3a5f',fontWeight:700,fontSize:`${Math.min(22,h*.24)}px`}}>☁ Internet / ISP</text></g>;}
function FaceplateImpl({board,device,selected,lod=1,side,ports}:FpProps){
 const s=side?panelSpec(device,{side}):panelSpec(device),x0=-s.w/2,y0=-s.h/2,on=deviceOnline(device);
 const legendInk=s.ink===('#1f2a2f')?'#3a464c':'#aab4ba',role=ROLE_STYLE[deviceRole(device,board)];
 const roleDot=<circle className="fp-role" cx={x0+4} cy={y0+4} r="2.2" fill={role.color} stroke="#ffffff" strokeWidth=".5"><title>{role.label}</title></circle>;
 const locP=(device as {hw?:{locatePort?:string}}).hw?.locatePort;
 const jacks=s.jacks.map(j=><JackShape dev={device.id} key={j.label} j={j} spec={s} lod={lod} legendInk={legendInk} locate={Boolean(locP)&&j.slot===locP} stat={j.slot?(ports?liteStat(ports,j.slot)??statOf(board,device,j.slot):statOf(board,device,j.slot)):undefined} plug={plugFor(board,device,j.slot)}/>);
 let li=0;
 /* v49 highlights: the selection outline follows the device's own shape (no padding, no extra box) — styled by the shared
    highlight tokens (--hl-selected / --hl-thickness) in ui/highlight.css */
 const sel=(_pad=0,shape?:React.ReactNode)=>selected&&(shape??<rect x={x0} y={y0} width={s.w} height={s.h} rx="6" className="fp-selected"/>);
 if(s.shape==='laptop')return <g className="faceplate">{roleDot}
  <path d={`M${x0+12} ${y0+2} h${s.w-24} a4 4 0 0 1 4 4 v72 h-${s.w-16} v-72 a4 4 0 0 1 4-4z`} fill="#b9c0c5" stroke="#7f888f" strokeWidth="1"/>
  <rect x={x0+18} y={y0+8} width={s.w-36} height="66" rx="2" fill={on?'#1d4f5c':'#141a1e'}/>
  <path d={`M${x0} ${y0+80} h${s.w} l-8 12 h-${s.w-16}z`} fill={s.body} stroke="#8a939a" strokeWidth="1"/>
  <rect x={x0+60} y={y0+84} width="50" height="5" rx="2" fill="#aab2b8"/>
  <path d={`M${x0+s.w-2} ${y0+86} q14 0 14 -10 v-2`} fill="none" stroke="#3a4248" strokeWidth="2"/>
  <rect x={s.jacks[0].x-3} y={s.jacks[0].y-3} width={s.jacks[0].w+6} height={s.jacks[0].h+6} rx="2" fill="#4b5359"/>
  {jacks}
  <text x={x0+s.w/2} y={y0+44} textAnchor="middle" className="fp-screen">{on?s.model:'Off'}</text>
  {selected&&<rect x={x0} y={y0} width={s.w} height={s.h} rx="5" className="fp-selected"/>}
 </g>;
 if(s.shape==='tower')return <g className="faceplate">{roleDot}
  <rect x={x0} y={y0} width={s.w} height={s.h} rx="5" fill={s.body} stroke={s.bezel} strokeWidth="1.2"/>
  {Array.from({length:8},(_,k)=><rect key={k} x={x0+10} y={y0+12+k*4} width={s.w-20} height="1.6" fill="#000" opacity=".3"/>)}
  {s.extras.map((e,i)=><g key={i}><rect x={e.x} y={e.y} width={e.w} height={e.h} rx="2" fill={e.fill} stroke="#555c63" strokeWidth=".6"/>{e.kind==='module'&&Array.from({length:4},(_,k)=><rect key={k} x={e.x+6} y={e.y+8+k*15} width={e.w-12} height="9" rx="1" fill="#33393e"/>)}<text x={e.x+e.w/2} y={e.y+e.h-4} textAnchor="middle" className="fp-module">{e.text}</text></g>)}
  {jacks}
  <text x={0} y={y0+s.h-6} textAnchor="middle" className="fp-brand" style={{fill:s.ink}}>{s.brand} {s.model.split(' · ')[0]}</text>
  {sel(0,<g className="fp-selected"><path d={`M${x0+12} ${y0+2} h${s.w-24} a4 4 0 0 1 4 4 v72 h-${s.w-16} v-72 a4 4 0 0 1 4-4z`}/><path d={`M${x0} ${y0+80} h${s.w} l-8 12 h-${s.w-16}z`}/></g>)}
 </g>;
 if(s.shape==='ap'||s.shape==='disk')return <g className="faceplate">{roleDot}
  {s.shape==='ap'?<rect x={x0+6} y={y0+6} width={s.w-12} height={s.h-24} rx="26" fill={s.body} stroke={s.bezel} strokeWidth="1.4"/>:<circle cx="0" cy={-6} r={s.w/2-8} fill={s.body} stroke={s.bezel} strokeWidth="1.4"/>}
  <circle cx="0" cy={-6} r={s.w/2-30} fill="none" stroke="#e1e6e9" strokeWidth="1.2"/>
  <circle cx="0" cy={-6} r="5" fill={on?'#2aa36b':'#9aa3a8'}/>
  <text x="0" y={22} textAnchor="middle" className="fp-brand" style={{fill:'#7a868c'}}>{s.brand}</text>
  <rect x={-16} y={s.h/2-18} width="32" height="16" rx="3" fill="#d5dbde" stroke="#a9b3b8" strokeWidth=".8"/>
  {jacks}
  {sel(0,s.shape==='ap'?<rect x={x0+6} y={y0+6} width={s.w-12} height={s.h-24} rx="26" className="fp-selected"/>:<circle cx="0" cy={-6} r={s.w/2-8} className="fp-selected"/>)}
 </g>;
 if(s.shape==='phone')return <g className="faceplate">{roleDot}
  <path d={`M${x0+6} ${y0+8} h${s.w-46} l10 ${s.h-16} h-${s.w-36}z`} fill={s.body} stroke={s.bezel} strokeWidth="1.2"/>
  <rect x={x0+14} y={y0+14} width="70" height="40" rx="3" fill={on?'#2a5568':'#14191c'}/>
  <rect x={x0+12} y={y0+58} width="22" height="52" rx="10" fill="#1d2023" stroke="#454b50" strokeWidth=".8"/>
  {Array.from({length:12},(_,k)=><rect key={k} x={x0+42+(k%3)*13} y={y0+60+Math.floor(k/3)*12} width="10" height="8" rx="2" fill="#41474c"/>)}
  <rect x={s.w/2-34} y={y0+12} width="30" height={s.h-24} rx="4" fill="#3a3f44" stroke="#5a6166" strokeWidth=".8"/>
  <text x={s.w/2-19} y={y0+24} textAnchor="middle" className="fp-module">Rear</text>
  {jacks}
  {sel(0,<path d={`M${x0+6} ${y0+8} h${s.w-46} l10 ${s.h-16} h-${s.w-36}z`} className="fp-selected"/>)}
 </g>;
 // Provider / internet nodes are not gear you own: draw them as a cloud (ports stay where cables attach).
 if(!side&&isProviderCloud(device)){const w=s.w,h=s.h,B:[number,number,number][]=[[.18,.62,.38],[.36,.38,.5],[.6,.32,.56],[.82,.58,.4]];
  const cloud=(inset:number,fill:string)=><g fill={fill}>{B.map(([cx,cy,r],k)=><circle key={k} cx={x0+w*cx} cy={y0+h*cy} r={h*r-inset}/>)}<rect x={x0+w*.14+inset} y={y0+h*.45+inset} width={w*.72-inset*2} height={h*.55-inset*2} rx={h*.25}/></g>;
  return <g className="faceplate fp-cloud">{cloud(0,'#9bbbe0')}{cloud(1.6,'#eaf2fb')}
   <text x={0} y={y0+h*.42} textAnchor="middle" className="fp-cloud-title" style={{fill:'#1e3a5f',fontWeight:700,fontSize:`${Math.min(22,h*.24)}px`}}>☁ Internet / ISP</text>
   <text x={0} y={y0+h*.42+Math.min(16,h*.17)} textAnchor="middle" style={{fill:'#3b5b80',fontSize:`${Math.min(12,h*.13)}px`}}>provider network · not your equipment</text>
   {jacks}{sel(4)}</g>;}
 // Desktop units (u = 0, not racked — consumer routers, ONTs, small switches) stand on a desk: rounded case, rubber feet,
 // no rack ears or screws; the role accent sits on the case's left edge.
 const deskUnit=s.u===0&&!device.rack;
 return <g className={deskUnit?'faceplate fp-desktop':'faceplate'}>
  {deskUnit?<>{[x0+10,x0+s.w-22].map((fx,i)=><rect key={i} x={fx} y={y0+s.h-1} width="12" height="3.2" rx="1.2" fill="#2b3034"/>)}
   <rect className="fp-role" x={x0-1} y={y0+3} width="2" height={s.h-6} rx="1" fill={role.color}><title>{role.label}</title></rect></>:<>
  <rect x={x0-6} y={y0} width="6" height={s.h} fill="#7d868c"/><rect x={x0+s.w} y={y0} width="6" height={s.h} fill="#7d868c"/>
  {/* role accent: a slim role-colour edge on the left rack ear (the chassis keeps its real colour) */}
  <rect className="fp-role" x={x0-6} y={y0} width="1.6" height={s.h} fill={role.color}><title>{role.label}</title></rect>
  {Array.from({length:Math.max(2,s.h/U_H*2)},(_,i)=><g key={i}><circle cx={x0-3} cy={y0+U_H/4+i*U_H/2} r="1.4" fill="#3b4247"/><circle cx={x0+s.w+3} cy={y0+U_H/4+i*U_H/2} r="1.4" fill="#3b4247"/></g>)}</>}
  <rect x={x0} y={y0} width={s.w} height={s.h} rx={deskUnit?Math.min(7,s.h*.22):1.5} fill={s.body} stroke={s.bezel} strokeWidth="1"/>
  <rect x={x0+1.5} y={y0+1.5} width={s.w-3} height="2" fill="#ffffff" opacity=".07"/>
  {s.extras.map((e,i)=>e.kind==='vent'?<g key={i}>{Array.from({length:Math.max(2,Math.floor(e.w/10))},(_,k)=><rect key={k} x={e.x+k*10} y={e.y} width="6" height={e.h} rx="2" fill="#000" opacity=".35"/>)}</g>
   :e.kind==='led'?(()=>{const lab=s.legend?.[li++];let ls:{color:string;blink:boolean;look?:string}|null=null;if(lab){ls=ledOf(board,device,/^(BCN|LOC|ID|UID|BEACON)$/i.test(lab)?'led:BEACON':`led:${lab}`);}return <g key={i} {...(lab?{'data-led':`led:${lab}`,'data-led-look':(ls?.look??(on?'solid green':'off')).replace(/^solid off$/,'off'),'data-led-hz':String(sysHz(board,device,lab,ls)),'data-led-device':device.id}:{})}><circle cx={e.x+e.w/2} cy={e.y+e.h/2} r={e.w/2} fill={ls?ls.color:on?(lab==='PoE'?'#f2c14a':e.fill):'#2a2f33'} className={ls?(ls.blink?'led-blink':''):on&&lab==='STAT'?'led-blink':''} style={ls?.blink&&lab?{animationDuration:`${(1/sysHz(board,device,lab,ls)).toFixed(3)}s`}:undefined}/>{lab&&e.w<6&&<circle data-led-pad="" className="led-hit" cx={e.x+e.w/2} cy={e.y+e.h/2} r={3.2} fill="transparent" pointerEvents="all"/>}{lab&&lod>=1&&(()=>{const p=ledLegendPlace(s,e,lab);return <text x={p.x} y={p.y} textAnchor={p.anchor} className="fp-legend" style={{fill:legendInk,...(p.size?{fontSize:`${p.size}px`}:{})}}>{lab}</text>;})()}</g>;})()
   :e.kind==='screen'?/* LCD / status display: dark glass with a faint backlight and its text line */<g key={i}><rect x={e.x} y={e.y} width={e.w} height={e.h} rx=".8" fill={e.fill??'#0f1b24'} stroke="#596168" strokeWidth=".4"/>{e.w>8&&e.h>3&&<rect x={e.x+1} y={e.y+e.h/2-.5} width={e.w*.6} height=".9" rx=".3" fill="#7fe0b0" opacity=".55"/>}{e.label&&<title>{e.label}</title>}</g>
   :e.kind==='text'?<text key={i} x={e.x} y={e.y+e.h/2+2} className="fp-brand" style={{fill:s.ink,opacity:.75}}>{e.text}</text>
   :e.kind==='module'&&/^FAN\b|^Fan module/i.test(`${e.text??''} ${e.label??''}`.trim())?<FanGrille key={i} x={e.x} y={e.y} w={e.w} h={e.h} n={(e.text??e.label??'').match(/\d+/)?.[0]??''} on={on} handle={e.handle}/>
   :<g key={i}><rect x={e.x} y={e.y} width={e.w} height={e.h} rx="1.2" fill={e.fill} stroke={e.kind==='psu'?'#5d666c':'#555c63'} strokeWidth=".6"/>
     {e.kind==='psu'&&(()=>{const inl=psuInletKind(device),hasJack=s.jacks.some(j=>j.type==='blank'&&/inlet/i.test(j.label)&&j.x>=e.x-1&&j.x<=e.x+e.w),r=Math.min(e.h*.32,e.w*.16),gx=e.x+e.w*.38,gy=e.y+e.h/2;
      /* real PSU face: pull handle, fan grille, release latch, status LED, IEC inlet (with the vendor's cord retainer) */
      return <><rect x={e.x+2.5} y={e.y+e.h/2-Math.min(9,e.h/3)} width="3.2" height={Math.min(18,e.h*.6)} rx="1.4" fill={e.handle??"#5d666c"}/>{/* handle colour = airflow code (panels.handleHex) */}
       {[1,.62].map((k,i)=><circle key={i} cx={gx} cy={gy} r={r*k} fill="none" stroke="#6b747a" strokeWidth=".45"/>)}{[0,60,120].map(a=><line key={a} x1={gx-r*Math.cos(a*Math.PI/180)} y1={gy-r*Math.sin(a*Math.PI/180)} x2={gx+r*Math.cos(a*Math.PI/180)} y2={gy+r*Math.sin(a*Math.PI/180)} stroke="#6b747a" strokeWidth=".4"/>)}
       <rect x={e.x+7} y={e.y+1.6} width="5" height="1.6" rx=".5" fill="#e2733a"/>
       <circle cx={e.x+e.w-4} cy={e.y+3.4} r="1.3" fill={on?'#3fd27c':'#3a3f43'}/>
       {!hasJack&&<IecInlet cx={e.x+e.w*.85} cy={e.y+e.h*.5} kind={inl} s={Math.min(1,e.h/14)}/>}</>;})()}
     {e.text&&(e.kind==='psu'?<text x={e.x+e.w*.38} y={e.y+e.h-2} textAnchor="middle" className="fp-legend" style={{fill:'#20262a'}}>{e.text}</text>:s.jacks.some(j=>j.x<e.x+e.w/2+e.text!.length*1.6&&j.x+j.w>e.x+e.w/2-e.text!.length*1.6&&j.y<e.y+e.h/2+2&&j.y+j.h>e.y+e.h/2-3)?/* jacks sit on the card: its name goes on the card edge instead of behind the cages */<text x={e.x+1.6} y={e.y+3.4} className="fp-legend" style={{fill:'#9aa3a9'}}>{e.text}</text>:<text x={e.x+e.w/2} y={e.y+e.h/2+2} textAnchor="middle" className="fp-module">{e.text}</text>)}</g>)}
  {s.h>s.w*4?/* tall 0U strips (PDUs, vertical managers): the model runs along the strip at a readable size even at rack fit */
   <text transform={`translate(${x0+s.w-3.5} ${y0+s.h-6}) rotate(-90)`} className="fp-brand" style={{fill:s.ink,fontSize:`${Math.max(5.6,s.w*.16)}px`}}>{s.brand} {s.model.split(" · ")[0]}</text>
   :(()=>{const p=brandPlace(s,x0,y0,device.kind==='server');if(p.size===0)return null;return <text x={p.x} y={p.y} className="fp-brand" style={{fill:s.ink,...(p.size?{fontSize:`${p.size}px`}:{})}}>{s.brand} {s.model.split(" · ")[0]}</text>;})()}
  {lod>=2&&(()=>{const sn=`S/N LAB-${(device.id.replace(/[^a-z0-9]/gi,'').slice(-6)||'000000').toUpperCase()}`,w=sn.length*1.5,h=2.6;
   /* serial label on a free strip of the face (never under a PSU, fan or port) */
   const busy=(x:number,y:number)=>s.jacks.some(r=>x<r.x+r.w+1&&x+w>r.x-1&&y-h<r.y+r.h+5&&y>r.y-5)||s.extras.some(r=>r.w>0&&x<r.x+r.w&&x+w>r.x&&y-h<r.y+r.h&&y>r.y);
   const c=[[x0+s.w-3-w,y0+s.h-1.6],[x0+s.w-3-w,y0+4],[x0+12,y0+4],[x0+12,y0+s.h-1.6]].find(([x,y])=>!busy(x,y));
   return c?<text x={c[0]} y={c[1]} className="fp-serial" style={{fill:legendInk}}>{sn}</text>:null;})()}
  {lod>=1&&s.poe&&<text x={x0+s.w-3} y={y0+s.h-8} textAnchor="end" className="fp-legend" style={{fill:legendInk}}>{poeStandardOf(device)}</text>/* bottom-right, above the S/N line: clear of the model name */}
  {jacks}
  {cordHeads(board,device,side??(/^rear/i.test(s.view)?'rear':'front'))}
  {serviceHits(device,side??(/^rear/i.test(s.view)?'rear':'front'))}
  {selected&&<rect x={x0} y={y0} width={s.w} height={s.h} rx={deskUnit?Math.min(7,s.h*.22):1.5} className="fp-selected"/>}
 </g>;
}
