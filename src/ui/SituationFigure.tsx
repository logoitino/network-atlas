/* The situation of an exam question: what is going on, a picture of the network, and the facts to know. The picture is drawn from the same
   board the question's output comes from. On a phone a wide drawing is turned, so that names stay readable. */
import {paper} from './theme.ts';
import {useMemo,useSyncExternalStore,type JSX} from 'react';
import type {Board,Device} from '../board.ts';
import {shortPortLabel,situationById,situationBoard} from '../learn/situationBoards.ts';

const NARROW='(max-width: 640px)';
const useNarrow=()=>useSyncExternalStore(cb=>{const m=window.matchMedia(NARROW);m.addEventListener('change',cb);return()=>m.removeEventListener('change',cb);},()=>window.matchMedia(NARROW).matches,()=>false);
const KIND:Partial<Record<Device['kind'],string>>={router:'Router',switch:'Switch',server:'Server',workstation:'PC'};
const FILL:Partial<Record<Device['kind'],[string,string]>>={router:[paper('#e8f1fd'),paper('#2f6fb8','ln')],switch:[paper('#e6f4ef'),paper('#0e7a5b','ln')],server:[paper('#f3eefb'),paper('#6b46b8','ln')],workstation:[paper('#fff'),paper('#5b6b73','ln')]};
const H=46;

export function layoutOf(b:Board,narrow:boolean){
 const c=[...new Set(b.devices.map(d=>d.x))].sort((x,y)=>x-y),r=[...new Set(b.devices.map(d=>d.y))].sort((x,y)=>x-y);
 // three side by side on a phone: smaller boxes, closer together, so that names stay readable
 const turned=narrow&&(c.length>r.length||(c.length===r.length&&c.length<3)),across=turned?r.length:c.length,tight=narrow&&across>2,W=tight?98:118,m=tight?W/2+4:86;
 const pos=new Map(b.devices.map(d=>{const i=c.indexOf(d.x),j=r.indexOf(d.y);return [d.id,turned?{x:m+j*(tight?112:176),y:34+i*104}:{x:m+i*(tight?112:narrow?176:244),y:34+j*(narrow?104:122)}] as const;}));
 return {pos,W,w:Math.max(...[...pos.values()].map(p=>p.x))+m,h:Math.max(...[...pos.values()].map(p=>p.y))+34};
}

export function SituationFigure({board,title}:{board:Board;title:string}){
 const narrow=useNarrow(),{pos,W,w,h}=useMemo(()=>layoutOf(board,narrow),[board,narrow]);
 const name=(id:string)=>board.devices.find(d=>d.id===id)?.name??id;
 // parallel cables between the same two devices are drawn side by side
 const twin=new Map<string,number>(),labels:JSX.Element[]=[],placed=[...pos.values()].map(p=>({l:p.x-W/2,r:p.x+W/2,t:p.y-H/2,b:p.y+H/2}));
 return <svg className="exam-sit-fig" viewBox={`0 0 ${w} ${h}`} style={{maxWidth:w}} role="img" aria-label={`${title}. ${board.cables.map(c=>`${name(c.a.device)} connects to ${name(c.b.device)}`).join('. ')}.`}>
  {board.cables.map(c=>{
   const a=pos.get(c.a.device)!,z=pos.get(c.b.device)!,key=[c.a.device,c.b.device].sort().join('|'),total=board.cables.filter(x=>[x.a.device,x.b.device].sort().join('|')===key).length,n=twin.get(key)??0;twin.set(key,n+1);
   const len=Math.hypot(z.x-a.x,z.y-a.y),ux=(z.x-a.x)/len,uy=(z.y-a.y)/len,off=total>1?(n-(total-1)/2)*24:0,ox=-uy*off,oy=ux*off;
   // leave the box: the distance from the centre to its edge along the cable
   const edge=Math.min(Math.abs(ux)>.01?W/2/Math.abs(ux):1e9,Math.abs(uy)>.01?H/2/Math.abs(uy):1e9);
   // each port name takes the first free place near its end of the cable: beside or above it, then the other side, then further along
   const end=(p:{x:number;y:number},s:1|-1,port:string,dev:string)=>{
    const text=shortPortLabel(board,dev,port),tw=text.length*6.3,slant=Math.abs(uy)>.2,first=slant&&(total>1?ox<0:Math.abs(ux)>.05&&ux*uy>0);
    const at=(more:number,flip:boolean)=>{const run=(slant?(H/2+15)/Math.abs(uy):edge+6)+more,left=first!==flip,x=p.x+ox+ux*s*run+(slant?(left?-7:7):0),y=p.y+oy+uy*s*run+(slant?4:flip?14:-5),anchor=slant?(left?'end':'start'):(ux*s>0?'start':'end');
     return {x,y,anchor,l:anchor==='end'?x-tw:x,r:anchor==='end'?x:x+tw} as const;};
    const free=(q:{l:number;r:number;y:number})=>q.l>=0&&q.r<=w&&!placed.some(o=>q.l<o.r+3&&o.l<q.r+3&&q.y-11<o.b&&o.t<q.y+3);
    const spot=[at(0,false),at(0,true),at(15,false),at(15,true),at(30,false),at(30,true)].find(free)??at(0,false);
    placed.push({l:spot.l,r:spot.r,t:spot.y-11,b:spot.y+3});
    labels.push(<text key={c.id+dev+port} x={spot.x} y={spot.y} textAnchor={spot.anchor} className="p">{text}</text>);};
   end(a,1,c.a.port,c.a.device);end(z,-1,c.b.port,c.b.device);
   return <line key={c.id} x1={a.x+ox} y1={a.y+oy} x2={z.x+ox} y2={z.y+oy} className={c.media==='fiber'?'fiber':''}/>;})}
  {board.devices.map(d=>{const p=pos.get(d.id)!,[bg,line]=FILL[d.kind]??[paper('#fff'),paper('#5b6b73','ln')],ip=d.net?.host?.ip;
   return <g key={d.id} transform={`translate(${p.x-W/2} ${p.y-H/2})`}><rect width={W} height={H} rx="9" fill={bg} stroke={line}/><text x={W/2} y="20" textAnchor="middle" className="n">{d.name}</text><text x={W/2} y="36" textAnchor="middle" className="s">{ip??KIND[d.kind]??d.kind}</text></g>;})}
  {labels}
 </svg>;
}

export function SituationCard({id,compact}:{id:string;compact?:boolean}){
 const s=situationById(id);if(!s)return null;
 return <section className={`exam-sit${compact?' is-compact':''}`} aria-label="Situation">
  <span className="exam-kicker">THE SITUATION</span>
  <h3>{s.title}</h3>
  <p>{s.story}</p>
  {!compact&&<SituationFigure board={situationBoard(s)} title={s.title}/>}
  <ul>{s.facts.map(f=><li key={f}>{f}</li>)}</ul>
 </section>;
}
