/* Plans: construction drawings for the network build — a calm, Bluebeam-style sheet viewer with calibrate, measure,
   trace, telecom stamps, pathways and cable runs, a live markups list, quantity takeoff, design checks that explain
   the rule behind them, and Build in World. Everything edits board.plans through the board's undo history. */
import {paper} from '../ui/theme.ts';
/* words the label() calls colour: paper('#14232b','fg') paper('#1d4fa8','fg') paper('#b42318','fg') paper('#5b6b73','fg') */
import {useEffect,useMemo,useRef,useState,type PointerEvent as RPointerEvent,type ReactNode} from 'react';
import type {Board} from '../board.ts';
import type {Markup,NewMarkup,MarkupKind,MarkupStatus,PathwayKind,PlanBook,PlanLayer,PlanPt,PlanSheet,RoomKind,SymbolKind,WallMaterial} from './types.ts';
import {MIN_POINTS,PATHWAYS,ROOM_KINDS,SYMBOLS,WALL_MATERIALS,DEFAULT_CEILING_M} from './types.ts';
import {bbox,calibrate,centroid,dist,fmtArea,fmtLength,parseLength,polyLength,polygonArea,px2ToM2,pxToM,snapPoint} from './measure.ts';
import {PATHWAY_INFO,SYMBOL_INFO,TOOL_INFO,isRoomSymbol} from './catalog.ts';
import {checks as runChecks,rooms as trRooms,takeoff as runTakeoff,type Check} from './takeoff.ts';
import {activeSheet,addMarkup,bookOf,deleteMarkup,hitTest,mapSheet,moveMarkup,nextId,updateMarkup,vertices,withBook} from './edit.ts';
import {buildInWorld} from './build.ts';
import {sampleSheet} from './sample.ts';
import {backdropFrom,imageFileToSheet} from './image.ts';
import {pdfFileToSheets} from './pdf.ts';
import './plans.css';

type Tool='select'|'pan'|'calibrate'|MarkupKind;
type View={x:number;y:number;k:number};
type Ask=null|{kind:'calibrate';a:PlanPt;b:PlanPt}|{kind:'room';pts:PlanPt[]}|{kind:'text';at:PlanPt};
type Panel='markups'|'takeoff'|'checks'|'learn';
const LAYER_LABEL:Record<PlanLayer,string>={architecture:'Architecture',telecom:'Telecom',review:'Review & measure'};
const LAYER_OF:Record<MarkupKind,PlanLayer>={length:'review',polylength:'review',area:'review',room:'architecture',wall:'architecture',symbol:'telecom',pathway:'telecom',run:'telecom',cloud:'review',text:'review'};
const WALL_COLOR:Record<WallMaterial,string>={drywall:'#3b4a52',brick:'#9a4a2a',concrete:'#1f2a30',glass:'#2b8fbf',wood:'#8a6a3c'};
const KIND_LABEL:Record<MarkupKind,string>={length:'Length',polylength:'Polylength',area:'Area',room:'Room',wall:'Wall',symbol:'Stamp',pathway:'Pathway',run:'Cable run',cloud:'Cloud',text:'Text'};
const GROUPS:{label:string;tools:Tool[]}[]=[{label:'Navigate',tools:['select','pan']},{label:'Scale',tools:['calibrate']},{label:'Measure',tools:['length','polylength','area']},{label:'Draw',tools:['room','wall','cloud','text']},{label:'Telecom',tools:['symbol','pathway','run']}];
const POLY:MarkupKind[]=['polylength','area','room','pathway','run'];
const ringOf=(m:Markup):PlanPt[]=>m.kind==='cloud'?(()=>{const b=bbox(m.pts);return [{x:b.x,y:b.y},{x:b.x+b.w,y:b.y},{x:b.x+b.w,y:b.y+b.h},{x:b.x,y:b.y+b.h}];})():'pts' in m?m.pts:[];
const ptsAttr=(p:readonly PlanPt[])=>p.map(q=>`${q.x},${q.y}`).join(' ');

/** Scalloped revision-cloud outline around a rectangle. */
function cloudPath(p:PlanPt[],r:number):string{const ring=[...p,p[0]];let d=`M${p[0].x} ${p[0].y}`;
 for(let i=1;i<ring.length;i++){const a=ring[i-1],b=ring[i],len=dist(a,b),n=Math.max(1,Math.round(len/(r*2)));for(let j=1;j<=n;j++){const x=a.x+(b.x-a.x)*j/n,y=a.y+(b.y-a.y)*j/n;d+=` A${r} ${r} 0 0 1 ${x} ${y}`;}}return d+'Z';}

function measureText(m:Markup,s:PlanSheet,unit:'ft'|'m'):string{
 const sc=s.scale;if(m.kind==='symbol')return SYMBOL_INFO[m.symbol].label;if(m.kind==='text')return m.text;
 if(!sc)return 'not scaled';
 if(m.kind==='area'||m.kind==='room')return fmtArea(px2ToM2(polygonArea(m.pts),sc),unit);
 if(m.kind==='cloud')return m.note??'Review';
 return fmtLength(pxToM(polyLength(m.pts),sc),unit);
}

export function PlansView({board,onChange,onOpenWorld,onOpenStudio}:{board:Board;onChange:(b:Board,msg:string)=>void;onOpenWorld:()=>void;onOpenStudio?:()=>void}){
 const book=bookOf(board),sheet=activeSheet(book),unit=book.unit;
 const commit=(nb:PlanBook,msg:string)=>onChange(withBook(board,nb),msg);
 const setSheet=(fn:(s:PlanSheet)=>PlanSheet,msg:string)=>commit(mapSheet(book,sheet.id,fn),msg);
 const [tool,setToolRaw]=useState<Tool>('select'),[stamp,setStamp]=useState<SymbolKind>('data-drop'),[pathway,setPathway]=useState<PathwayKind>('tray'),[wallMat,setWallMat]=useState<WallMaterial>('drywall');
 const [draft,setDraft]=useState<PlanPt[]>([]),[hover,setHover]=useState<PlanPt|null>(null),[sel,setSel]=useState<string|null>(null);
 const [view,setView]=useState<View>({x:0,y:0,k:1}),[ortho,setOrtho]=useState(true),[snap,setSnap]=useState(true);
 const [layers,setLayers]=useState<Set<PlanLayer>>(()=>new Set(['architecture','telecom','review']));
 const [panel,setPanel]=useState<Panel>('markups'),[ask,setAsk]=useState<Ask>(null),[askText,setAskText]=useState(''),[askKind,setAskKind]=useState<RoomKind>('office');
 const [status,setStatus]=useState(''),[busy,setBusy]=useState(''),[built,setBuilt]=useState<string|null>(null),[filter,setFilter]=useState('');
 const [drag,setDrag]=useState<{id:string;from:PlanPt;dx:number;dy:number}|null>(null),[csv,setCsv]=useState<string|null>(null);
 const svgRef=useRef<SVGSVGElement>(null),rootRef=useRef<HTMLDivElement>(null),fileRef=useRef<HTMLInputElement>(null),panRef=useRef<{x:number;y:number;vx:number;vy:number}|null>(null);
 const pointers=useRef(new Map<number,{x:number;y:number}>()),pinch=useRef<{d:number;k:number;cx:number;cy:number;vx:number;vy:number}|null>(null),spaceRef=useRef(false);
 const setTool=(t:Tool)=>{setToolRaw(t);setDraft([]);setAsk(null);if(t!=='select')setSel(null);setStatus('');};
 const tk=useMemo(()=>runTakeoff(sheet),[sheet]),issues=useMemo(()=>runChecks(sheet,unit),[sheet,unit]);
 const selected=sheet.markups.find(m=>m.id===sel);

 // fit the sheet whenever another sheet opens
 const fit=()=>{const r=svgRef.current?.getBoundingClientRect();if(!r||!r.width)return;const k=Math.min(r.width/sheet.widthPx,r.height/sheet.heightPx)*0.94;setView({k,x:(r.width-sheet.widthPx*k)/2,y:(r.height-sheet.heightPx*k)/2});};
 const fitted=useRef(true);
 useEffect(()=>{fit();fitted.current=true;setSel(null);setDraft([]);setAsk(null);},[sheet.id]); // eslint-disable-line react-hooks/exhaustive-deps
 /* the view follows the panel size (window resize, phone rotation) until the learner zooms or pans it themselves */
 useEffect(()=>{const el=svgRef.current;if(!el)return;const ro=new ResizeObserver(()=>{if(fitted.current)fit();});ro.observe(el);return()=>ro.disconnect();},[sheet.id,sheet.widthPx,sheet.heightPx]); // eslint-disable-line react-hooks/exhaustive-deps

 const toSheet=(cx:number,cy:number):PlanPt=>{const r=svgRef.current!.getBoundingClientRect();return {x:(cx-r.left-view.x)/view.k,y:(cy-r.top-view.y)/view.k};};
 const tol=10/view.k;
 const snapped=(p:PlanPt):PlanPt=>{const prev=draft[draft.length-1];return snapPoint(p,{prev,ortho:ortho&&Boolean(prev)&&tool!=='symbol'&&tool!=='text',vertices:snap?vertices(sheet,layers):[],tolPx:tol}).pt;};
 const zoomAt=(cx:number,cy:number,f:number)=>{fitted.current=false;const r=svgRef.current!.getBoundingClientRect(),px=cx-r.left,py=cy-r.top;setView(v=>{const k=Math.max(0.05,Math.min(20,v.k*f));return {k,x:px-(px-v.x)*k/v.k,y:py-(py-v.y)*k/v.k};});};
 useEffect(()=>{const el=svgRef.current;if(!el)return;const w=(e:WheelEvent)=>{e.preventDefault();zoomAt(e.clientX,e.clientY,Math.exp(-e.deltaY*0.0015));};el.addEventListener('wheel',w,{passive:false});return()=>el.removeEventListener('wheel',w);});

 const near=(p:PlanPt,pred:(m:Extract<Markup,{kind:'symbol'}>)=>boolean)=>sheet.markups.filter((m):m is Extract<Markup,{kind:'symbol'}>=>m.kind==='symbol'&&pred(m)).sort((a,b)=>dist(a.at,p)-dist(b.at,p)).find(m=>dist(m.at,p)<=tol*2.4);
 function place(m:NewMarkup,msg:string){const r=addMarkup(sheet,m);setSheet(()=>r.sheet,msg);setSel(r.id);return r.id;}
 function finish(pts:PlanPt[]){
  const clean=pts.filter((p,i)=>!i||dist(p,pts[i-1])>0.5),need=MIN_POINTS[tool as MarkupKind]??2;
  if(clean.length<need){setStatus(`${TOOL_INFO[tool].label} needs at least ${need} points.`);return;}
  setDraft([]);
  if(tool==='room'){setAsk({kind:'room',pts:clean});setAskText(`Room ${sheet.markups.filter(m=>m.kind==='room').length+1}`);setAskKind('office');return;}
  if(tool==='polylength'||tool==='area')place({kind:tool,layer:'review',pts:clean},`${KIND_LABEL[tool]} measured`);
  else if(tool==='pathway')place({kind:'pathway',layer:'telecom',pathway,pts:clean},`${PATHWAY_INFO[pathway].label} drawn`);
  else if(tool==='run'){const from=near(clean[0],m=>!isRoomSymbol(m.symbol)),to=near(clean[clean.length-1],m=>isRoomSymbol(m.symbol));
   place({kind:'run',layer:'telecom',pts:clean,...(from?{from:from.id}:{}),...(to?{to:to.id}:{})},to&&from?'Cable run routed':'Cable run drawn — connect both ends to make it count');}
 }
 function click(p0:PlanPt){
  if(tool==='select'||tool==='pan')return;
  const p=snapped(p0);
  if(tool==='symbol'){place({kind:'symbol',layer:'telecom',symbol:stamp,at:p},`${SYMBOL_INFO[stamp].label} placed`);return;}
  if(tool==='text'){setAsk({kind:'text',at:p});setAskText('');return;}
  if(tool==='run'&&!draft.length){const from=near(p,m=>!isRoomSymbol(m.symbol));if(!from){setStatus('Start a cable run on an outlet stamp.');return;}setDraft([from.at]);return;}
  const next=[...draft,p];
  if(tool==='calibrate'&&next.length===2){setDraft([]);setAsk({kind:'calibrate',a:next[0],b:next[1]});setAskText('');return;}
  if(tool==='length'&&next.length===2){setDraft([]);place({kind:'length',layer:'review',pts:next},'Length measured');return;}
  if(tool==='cloud'&&next.length===2){setDraft([]);place({kind:'cloud',layer:'review',pts:next,status:'open'},'Revision cloud added — add a note on the right');return;}
  if(tool==='wall'&&next.length===2){const r=addMarkup(sheet,{kind:'wall',layer:'architecture',material:wallMat,pts:next});setSheet(()=>r.sheet,`${wallMat} wall drawn`);setDraft([next[1]]);return;}
  if(tool==='run'){const to=near(p,m=>isRoomSymbol(m.symbol));if(to){finish([...draft,to.at]);return;}}
  setDraft(next);
 }

 function onDown(e:RPointerEvent<SVGSVGElement>){
  (e.target as Element).setPointerCapture?.(e.pointerId);pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
  rootRef.current?.focus({preventScroll:true});
  if(pointers.current.size===2){const [a,b]=[...pointers.current.values()];pinch.current={d:Math.hypot(a.x-b.x,a.y-b.y),k:view.k,cx:(a.x+b.x)/2,cy:(a.y+b.y)/2,vx:view.x,vy:view.y};panRef.current=null;return;}
  if(tool==='pan'||e.button===1||spaceRef.current){panRef.current={x:e.clientX,y:e.clientY,vx:view.x,vy:view.y};return;}
  const p=toSheet(e.clientX,e.clientY);
  if(tool==='select'){const id=hitTest(sheet,p,tol,layers);setSel(id??null);if(id)setDrag({id,from:p,dx:0,dy:0});else panRef.current={x:e.clientX,y:e.clientY,vx:view.x,vy:view.y};return;}
  panRef.current={x:e.clientX,y:e.clientY,vx:view.x,vy:view.y,...{}} ;(panRef.current as {click?:boolean}).click=true;
 }
 function onMove(e:RPointerEvent<SVGSVGElement>){
  if(pointers.current.has(e.pointerId))pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
  const pc=pinch.current;if(pc&&pointers.current.size===2){const [a,b]=[...pointers.current.values()],f=Math.hypot(a.x-b.x,a.y-b.y)/Math.max(1,pc.d),r=svgRef.current!.getBoundingClientRect(),px=pc.cx-r.left,py=pc.cy-r.top,k=Math.max(0.05,Math.min(20,pc.k*f));setView({k,x:px-(px-pc.vx)*k/pc.k,y:py-(py-pc.vy)*k/pc.k});return;}
  const pr=panRef.current as ({x:number;y:number;vx:number;vy:number;click?:boolean;moved?:boolean})|null;
  if(pr){const dx=e.clientX-pr.x,dy=e.clientY-pr.y;if(Math.hypot(dx,dy)>4)pr.moved=true;if(!pr.click||pr.moved){fitted.current=false;setView(v=>({...v,x:pr.vx+dx,y:pr.vy+dy}));}}
  const p=toSheet(e.clientX,e.clientY);setHover(p);
  if(drag)setDrag({...drag,dx:p.x-drag.from.x,dy:p.y-drag.from.y});
 }
 function onUp(e:RPointerEvent<SVGSVGElement>){
  pointers.current.delete(e.pointerId);if(pointers.current.size<2)pinch.current=null;
  const pr=panRef.current as ({click?:boolean;moved?:boolean})|null;panRef.current=null;
  if(drag){if(Math.hypot(drag.dx,drag.dy)>2/view.k)setSheet(s=>moveMarkup(s,drag.id,drag.dx,drag.dy),'Markup moved');setDrag(null);return;}
  if(pr?.click&&!pr.moved)click(toSheet(e.clientX,e.clientY));
 }
 function onKey(e:React.KeyboardEvent){
  const typing=(e.target as HTMLElement).closest('input,textarea,select');
  if(e.code==='Space'&&!typing){spaceRef.current=e.type==='keydown';return;}
  if(e.type!=='keydown'||typing)return;
  if(e.key==='Escape'){if(draft.length||ask){setDraft([]);setAsk(null);}else if(sel)setSel(null);else setTool('select');e.stopPropagation();return;}
  if(e.key==='Enter'&&draft.length&&POLY.includes(tool as MarkupKind)){finish(draft);e.preventDefault();e.stopPropagation();return;}
  if((e.key==='Delete'||e.key==='Backspace')&&sel){setSheet(s=>deleteMarkup(s,sel),'Markup deleted');setSel(null);e.preventDefault();e.stopPropagation();return;}
  if(e.altKey&&!e.ctrlKey&&!e.metaKey){const letter=e.code.startsWith('Key')?e.code.slice(3):'';const t=(Object.keys(TOOL_INFO) as Tool[]).find(k=>TOOL_INFO[k].key===letter);
   e.stopPropagation();if(t){setTool(t);e.preventDefault();return;}if(letter==='F'){fitted.current=true;fit();e.preventDefault();}if(letter==='O'){setOrtho(o=>!o);e.preventDefault();}}
 }

 async function addFiles(files:FileList|null){
  if(!files?.length)return;const f=files[0];setBusy(`Reading ${f.name}…`);
  try{
   const pages=/pdf$/i.test(f.type)||/\.pdf$/i.test(f.name)?await pdfFileToSheets(f,p=>setBusy(`Rendering ${f.name} page ${p}…`)):[await imageFileToSheet(f)];
   let nb=book;const first=nb.sheets.length+1;const ids:string[]=[];
   pages.forEach((img,i)=>{const id=nextId('s',nb.sheets);ids.push(id);nb={...nb,sheets:[...nb.sheets,{id,name:`${f.name.replace(/\.[^.]+$/,'').slice(0,40)}${pages.length>1?` · p${i+1}`:''}`,floor:Math.min(200,first+i),widthPx:img.widthPx,heightPx:img.heightPx,image:{dataUrl:img.dataUrl,source:f.name.slice(0,120)},markups:[],ceilingM:DEFAULT_CEILING_M}]};});
   commit({...nb,active:ids[0]},`Added ${pages.length} sheet${pages.length===1?'':'s'} from ${f.name}`);
   setTool('calibrate');setStatus('New sheet: calibrate first — click both ends of a dimension you know.');setPanel('learn');
  }catch(err){setStatus((err as Error).message);}finally{setBusy('');if(fileRef.current)fileRef.current.value='';}
 }

 async function build(){
  setBusy('Building in World…');
  try{const backdrops:Record<string,{dataUrl:string;widthPx:number;heightPx:number}>={};
   for(const s of book.sheets)if(s.scale&&s.image){try{backdrops[s.id]=await backdropFrom(s.image.dataUrl);}catch{/* rooms and walls still build */}}
   const r=buildInWorld(board,book,{backdrops});
   const nb:PlanBook={...book,sheets:book.sheets.map(s=>s.scale?{...s,siteId:r.siteId}:s)};
   const site=r.board.sites?.find(x=>x.id===r.siteId);
   onChange(withBook(r.board,nb),`Built ${site?.name??'building'}: ${r.rooms} rooms, ${r.walls} walls, ${r.devices} new devices, ${r.cables} cables.`);
   setBuilt([`${site?.name??'Building'} is ready in World: ${r.rooms} rooms, ${r.walls} walls, ${r.devices} new devices and ${r.cables} labelled cables.`,...r.notes].join(' '));
  }catch(err){setStatus((err as Error).message);}finally{setBusy('');}
 }

 function submitAsk(){
  if(!ask)return;
  if(ask.kind==='calibrate'){const m=parseLength(askText,unit);if(m===undefined){setStatus(`Type a length such as 10' 6" or 3.2 m.`);return;}
   try{const sc=calibrate(ask.a,ask.b,m);setSheet(s=>({...s,scale:sc}),`Sheet calibrated: ${fmtLength(m,unit)}`);setAsk(null);setTool('select');setStatus(`Calibrated: ${fmtLength(m,unit)} between your two points. Every measurement now uses this scale.`);}catch(err){setStatus((err as Error).message);}return;}
  if(ask.kind==='room'){place({kind:'room',layer:'architecture',pts:ask.pts,name:askText.trim()||'Room',roomKind:askKind},`Room traced: ${askText.trim()||'Room'}`);setAsk(null);return;}
  if(ask.kind==='text'&&askText.trim()){place({kind:'text',layer:'review',at:ask.at,text:askText.trim().slice(0,240)},'Note added');setAsk(null);}
 }
 const tCsv=()=>['Item,Quantity,Unit',...tk.counts.map(c=>`${c.label},${c.count},ea`),`Horizontal cable (Cat 6A),${(tk.cable.withWasteM/0.3048).toFixed(0)},ft incl. 10% waste`,`Cable boxes (1000 ft),${tk.cable.boxes},box`,`Jacks,${tk.jacks},ea`,`Faceplates,${tk.faceplates},ea`,`Ceiling outlet boxes,${tk.ceilingBoxes},ea`,`48-port patch panels,${tk.panels48},ea`,`Patch cords,${tk.patchCords},ea`,...tk.pathways.map(p=>`${p.label},${(p.meters/0.3048).toFixed(0)},ft`),...tk.pathways.filter(p=>p.supports).map(p=>`J-hooks,${p.supports},ea`),'',
  'Cable label,Outlet,Length (ft),Length (m),Route',...tk.links.filter(l=>l.tr).map(l=>`${l.label},${SYMBOL_INFO[l.symbol].label},${(l.totalM/0.3048).toFixed(0)},${l.totalM.toFixed(1)},${l.routed?'drawn':'estimate'}`)].join('\n');

 // ---- rendering
 const k=view.k,sw=1.6/k,font=12/k;
 const show=(m:Markup)=>layers.has(m.layer);
 const off=(m:Markup)=>drag&&drag.id===m.id?`translate(${drag.dx} ${drag.dy})`:undefined;
 function draw(m:Markup):ReactNode{
  const on=m.id===sel,stroke=on?'#e8590c':undefined,label=(p:PlanPt,t:string,c='#14232b')=><text x={p.x} y={p.y} fontSize={font} className="pl-label" fill={paper(c,'fg')}>{t}</text>;
  const txt=measureText(m,sheet,unit);
  switch(m.kind){
   case 'room':{const b=bbox(m.pts),pad=6/k;/* room tag in the top-left corner, as on architectural plans, so stamps never cover it */
    return <g key={m.id} transform={off(m)}><polygon points={ptsAttr(m.pts)} className={`pl-room k-${m.roomKind}`} stroke={stroke} strokeWidth={on?sw*2:sw}/><text x={b.x+pad} y={b.y+pad+font} fontSize={font} className="pl-label pl-tag" fill="#14232b">{m.name}</text><text x={b.x+pad} y={b.y+pad+font*2.1} fontSize={font*0.85} className="pl-label pl-tag" fill="#51636b">{txt}</text></g>;}
   case 'area':{const c=centroid(m.pts);return <g key={m.id} transform={off(m)}><polygon points={ptsAttr(m.pts)} className="pl-area" stroke={stroke??'#1d4fa8'} strokeWidth={sw}/>{label(c,txt,'#1d4fa8')}</g>;}
   case 'wall':return <g key={m.id} transform={off(m)}><line x1={m.pts[0].x} y1={m.pts[0].y} x2={m.pts[1].x} y2={m.pts[1].y} stroke={stroke??WALL_COLOR[m.material]} strokeWidth={Math.max(sw*2.4,(m.material==='concrete'?0.3:0.15)*(sheet.scale?.pxPerM??20))} strokeLinecap="square" opacity={m.material==='glass'?0.7:1}/></g>;
   case 'length':case 'polylength':{const mid=m.pts[Math.floor((m.pts.length-1)/2)],nx=m.pts[Math.min(m.pts.length-1,Math.floor((m.pts.length-1)/2)+1)];
    return <g key={m.id} transform={off(m)}><polyline points={ptsAttr(m.pts)} fill="none" stroke={stroke??'#1d4fa8'} strokeWidth={sw} markerStart="url(#pl-tick)" markerEnd="url(#pl-tick)"/>{label({x:(mid.x+nx.x)/2,y:(mid.y+nx.y)/2-font*0.4},txt,'#1d4fa8')}</g>;}
   case 'pathway':{const info=PATHWAY_INFO[m.pathway],mid=m.pts[Math.floor(m.pts.length/2)];return <g key={m.id} transform={off(m)}><polyline points={ptsAttr(m.pts)} fill="none" stroke={stroke??info.color} strokeWidth={sw*(m.pathway==='tray'?4:2.2)} strokeDasharray={m.pathway==='jhook'?`${6/k} ${6/k}`:m.pathway==='conduit'?`${14/k} ${4/k}`:undefined} opacity={0.85}/>{label({x:mid.x,y:mid.y-font*0.6},`${info.label} · ${txt}`,info.color)}</g>;}
   case 'run':{const l=tk.links.find(x=>x.outlet===m.from),end=m.pts[m.pts.length-1];return <g key={m.id} transform={off(m)}><polyline points={ptsAttr(m.pts)} fill="none" stroke={stroke??(l&&l.totalM>90?'#b42318':'#7c3aed')} strokeWidth={sw*1.6}/>{label({x:end.x,y:end.y-font},l?`${l.label} · ${fmtLength(l.totalM,unit)}`:txt,'#7c3aed')}</g>;}
   case 'cloud':{const ring=ringOf(m);return <g key={m.id} transform={off(m)}><path d={cloudPath(ring,Math.max(6/k,Math.min(bbox(ring).w,bbox(ring).h)/10))} fill="rgba(180,35,24,.05)" stroke={stroke??'#b42318'} strokeWidth={sw*1.3}/>{m.note&&label({x:ring[0].x,y:ring[0].y-font*0.6},m.note,'#b42318')}</g>;}
   case 'text':return <g key={m.id} transform={off(m)}><text x={m.at.x} y={m.at.y} fontSize={font*1.1} className="pl-note" fill={on?'#e8590c':'#7a5c00'}>{m.text}</text></g>;
   case 'symbol':{const info=SYMBOL_INFO[m.symbol],r=11/k,room=isRoomSymbol(m.symbol),l=tk.links.find(x=>x.outlet===m.id),name=room?trRooms(sheet).find(t=>t.m.id===m.id)?.name:l?.label;
    return <g key={m.id} transform={off(m)} className="pl-stamp">{room?<rect x={m.at.x-r*1.3} y={m.at.y-r} width={r*2.6} height={r*2} rx={2/k} fill={info.color} stroke={on?'#e8590c':'#fff'} strokeWidth={on?sw*2:sw}/>:<circle cx={m.at.x} cy={m.at.y} r={r} fill={info.color} stroke={on?'#e8590c':'#fff'} strokeWidth={on?sw*2:sw}/>}
     <text x={m.at.x} y={m.at.y+r*0.38} fontSize={r*(info.short.length>2?0.8:1.05)} textAnchor="middle" fill="#fff" fontWeight={700}>{info.short}</text>
     {name&&<text x={m.at.x} y={m.at.y+r*2.2} fontSize={font*0.85} textAnchor="middle" className="pl-label" fill={l&&l.totalM>90?'#b42318':'#33454d'}>{name}</text>}</g>;}
  }
 }
 const hp=hover?snapped(hover):null;
 const draftPts=hp&&draft.length?[...draft,hp]:draft;
 const draftLen=sheet.scale&&draftPts.length>1?fmtLength(pxToM(polyLength(draftPts),sheet.scale),unit):'';
 const rows=sheet.markups.filter(m=>!filter||`${KIND_LABEL[m.kind]} ${measureText(m,sheet,unit)} ${'name' in m?m.name:''} ${m.label??''}`.toLowerCase().includes(filter.toLowerCase()));
 const errs=issues.filter(i=>i.level==='error').length,warns=issues.filter(i=>i.level==='warn').length;
 const focusMarkup=(id:string)=>{setSel(id);setTool('select');const m=sheet.markups.find(x=>x.id===id);const r=svgRef.current?.getBoundingClientRect();if(!m||!r)return;const c='at' in m?m.at:centroid(ringOf(m));setView(v=>({...v,x:r.width/2-c.x*v.k,y:r.height/2-c.y*v.k}));};
 const toolHint=tool==='symbol'?`${TOOL_INFO.symbol.how} ${SYMBOL_INFO[stamp].label}.`:tool==='pathway'?`${TOOL_INFO.pathway.how}`:TOOL_INFO[tool].how;

 return <div className="plans" ref={rootRef} tabIndex={-1} onKeyDown={onKey} onKeyUp={onKey} aria-label="Plans workspace">
  <header className="pl-bar" role="toolbar" aria-label="Plan tools">
   {GROUPS.map(g=><span key={g.label} className="pl-group" role="group" aria-label={g.label}><small>{g.label}</small>
    {g.tools.map(t=><button key={t} type="button" aria-pressed={tool===t} title={`${TOOL_INFO[t].label}${TOOL_INFO[t].key?` (Alt+${TOOL_INFO[t].key})`:''} — ${TOOL_INFO[t].why}`} onClick={()=>setTool(t)}>{TOOL_INFO[t].label}</button>)}</span>)}
   {tool==='symbol'&&<label className="pl-opt">Stamp<select aria-label="Stamp" value={stamp} onChange={e=>setStamp(e.target.value as SymbolKind)}>{SYMBOLS.map(s=><option key={s} value={s}>{SYMBOL_INFO[s].label}</option>)}</select></label>}
   {tool==='pathway'&&<label className="pl-opt">Type<select aria-label="Pathway type" value={pathway} onChange={e=>setPathway(e.target.value as PathwayKind)}>{PATHWAYS.map(p=><option key={p} value={p}>{PATHWAY_INFO[p].label}</option>)}</select></label>}
   {tool==='wall'&&<label className="pl-opt">Material<select aria-label="Wall material" value={wallMat} onChange={e=>setWallMat(e.target.value as WallMaterial)}>{WALL_MATERIALS.map(w=><option key={w} value={w}>{w}</option>)}</select></label>}
   <span className="pl-spacer"/>
   <span className="pl-group" role="group" aria-label="Drawing aids">
    <button type="button" aria-pressed={ortho} title="Ortho: lines stay horizontal or vertical (Alt+O)" onClick={()=>setOrtho(o=>!o)}>Ortho</button>
    <button type="button" aria-pressed={snap} title="Snap to existing corners and stamps" onClick={()=>setSnap(s=>!s)}>Snap</button>
    <button type="button" aria-label="Units" title="Feet and inches or metres" onClick={()=>commit({...book,unit:unit==='ft'?'m':'ft'},`Units: ${unit==='ft'?'metres':'feet'}`)}>{unit==='ft'?'ft-in':'m'}</button>
    <button type="button" aria-label="Zoom out" onClick={()=>{const r=svgRef.current!.getBoundingClientRect();zoomAt(r.left+r.width/2,r.top+r.height/2,1/1.25);}}>−</button>
    <button type="button" aria-label="Fit sheet" title="Fit the sheet (Alt+F)" onClick={()=>{fitted.current=true;fit();}}>Fit</button>
    <button type="button" aria-label="Zoom in" onClick={()=>{const r=svgRef.current!.getBoundingClientRect();zoomAt(r.left+r.width/2,r.top+r.height/2,1.25);}}>+</button>
   </span>
   <button type="button" className="primary pl-build" disabled={!book.sheets.some(s=>s.scale)||Boolean(busy)} title="Create or update the building in World from every calibrated sheet" onClick={()=>void build()}>Build in World</button>
  </header>

  <aside className="pl-sheets" aria-label="Sheets">
   {onOpenStudio&&<button type="button" className="pl-studio-back" onClick={onOpenStudio} title="Return to Project Studio (Plan, Design, Materials & Estimating)">← Project Studio</button>}
   <h2>Sheets</h2>
   <ol>{book.sheets.map(s=><li key={s.id}><button type="button" aria-current={s.id===sheet.id?'page':undefined} onClick={()=>commit({...book,active:s.id},`Opened ${s.name}`)}><b>{s.name}</b><small>Floor {s.floor} · {s.scale?'calibrated':'not calibrated'} · {s.markups.length} markups</small></button></li>)}</ol>
   <div className="pl-sheet-acts">
    <button type="button" className="primary" onClick={()=>fileRef.current?.click()}>Add sheet…</button>
    <input ref={fileRef} type="file" hidden accept="application/pdf,.pdf,image/png,image/jpeg,image/webp,image/svg+xml" aria-label="Upload a floor plan (PDF or image)" onChange={e=>void addFiles(e.target.files)}/>
    <button type="button" onClick={()=>{const id=nextId('s',book.sheets);commit({...book,sheets:[...book.sheets,{...sampleSheet(id,book.sheets.length+1),name:`Sample office floor ${book.sheets.length+1}`}],active:id},'Added a sample floor');}}>Add sample floor</button>
   </div>
   <fieldset className="pl-sheet-props"><legend>This sheet</legend>
    <label>Name<input aria-label="Sheet name" value={sheet.name} onChange={e=>setSheet(s=>({...s,name:e.target.value.slice(0,60)||'Sheet'}),'Sheet renamed')}/></label>
    <label>Floor<input aria-label="Floor number" type="number" min={1} max={200} value={sheet.floor} onChange={e=>setSheet(s=>({...s,floor:Math.max(1,Math.min(200,Math.round(+e.target.value||1)))}),'Floor number set')}/></label>
    <label>Ceiling<input aria-label="Ceiling height" defaultValue={fmtLength(sheet.ceilingM??DEFAULT_CEILING_M,unit)} key={`${sheet.id}-${unit}`} onBlur={e=>{const m=parseLength(e.target.value,unit);if(m&&m>=2&&m<=30)setSheet(s=>({...s,ceilingM:m}),`Ceiling height ${fmtLength(m,unit)}`);else e.target.value=fmtLength(sheet.ceilingM??DEFAULT_CEILING_M,unit);}}/></label>
    <p className="pl-fine">{sheet.scale?`Scale: ${fmtLength(sheet.scale.lengthM,unit)} = ${dist(sheet.scale.a,sheet.scale.b).toFixed(0)} px`:'Calibrate before measuring.'}</p>
    {book.sheets.length>1&&<button type="button" className="pl-danger" onClick={()=>{const rest=book.sheets.filter(s=>s.id!==sheet.id);commit({...book,sheets:rest,active:rest[0].id},`Deleted sheet ${sheet.name} (Ctrl+Z brings it back)`);}}>Delete sheet</button>}
   </fieldset>
   <fieldset className="pl-layers"><legend>Layers</legend>{(Object.keys(LAYER_LABEL) as PlanLayer[]).map(l=><label key={l}><input type="checkbox" checked={layers.has(l)} onChange={()=>setLayers(s=>{const n=new Set(s);if(n.has(l))n.delete(l);else n.add(l);return n;})}/>{LAYER_LABEL[l]} <small>({sheet.markups.filter(m=>m.layer===l).length})</small></label>)}</fieldset>
  </aside>

  <section className="pl-canvas" aria-label="Plan sheet">
   <svg ref={svgRef} role="application" aria-label={`${sheet.name} drawing`} className={`pl-svg tool-${tool}`} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={()=>setHover(null)} onDoubleClick={()=>{if(draft.length&&POLY.includes(tool as MarkupKind))finish(draft);}}>
    <defs><marker id="pl-tick" viewBox="-5 -5 10 10" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 -4V4" stroke="#1d4fa8" strokeWidth="1.5"/></marker>
     <pattern id="pl-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="#e7edf0" strokeWidth="1"/></pattern></defs>
    <g transform={`translate(${view.x} ${view.y}) scale(${k})`}>
     <rect width={sheet.widthPx} height={sheet.heightPx} className="pl-paper"/>
     {sheet.image?<image href={sheet.image.dataUrl} width={sheet.widthPx} height={sheet.heightPx} preserveAspectRatio="none"/>:<rect width={sheet.widthPx} height={sheet.heightPx} fill="url(#pl-grid)"/>}
     {sheet.markups.filter(m=>show(m)&&m.kind!=='symbol'&&m.kind!=='text').map(draw)}
     {sheet.markups.filter(m=>show(m)&&(m.kind==='symbol'||m.kind==='text')).map(draw)}
     {tool==='calibrate'&&sheet.scale&&<line x1={sheet.scale.a.x} y1={sheet.scale.a.y} x2={sheet.scale.b.x} y2={sheet.scale.b.y} className="pl-scale"/>}
     {draftPts.length>0&&<g className="pl-draft">{tool==='area'||tool==='room'?<polygon points={ptsAttr(draftPts)} strokeWidth={sw}/>:tool==='cloud'&&draftPts.length===2?<rect {...(b=>({x:b.x,y:b.y,width:b.w,height:b.h}))(bbox(draftPts))} strokeWidth={sw}/>:<polyline points={ptsAttr(draftPts)} strokeWidth={sw}/>}
      {draftPts.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r={3.5/k}/>)}</g>}
     {hp&&tool!=='select'&&tool!=='pan'&&<g className="pl-cursor"><line x1={hp.x-14/k} y1={hp.y} x2={hp.x+14/k} y2={hp.y} strokeWidth={sw*0.8}/><line x1={hp.x} y1={hp.y-14/k} x2={hp.x} y2={hp.y+14/k} strokeWidth={sw*0.8}/>
      {draftLen&&<text x={hp.x+12/k} y={hp.y-12/k} fontSize={font} className="pl-live">{draftLen}</text>}</g>}
    </g>
   </svg>
   {ask&&<div className="pl-ask" role="dialog" aria-label={ask.kind==='calibrate'?'Calibrate':ask.kind==='room'?'Name this room':'Add a note'} onKeyDown={e=>{if(e.key==='Enter'&&(e.target as HTMLElement).tagName==='INPUT'){e.preventDefault();e.stopPropagation();submitAsk();}}}>
    <strong>{ask.kind==='calibrate'?'How long is that in real life?':ask.kind==='room'?'Name this room':'Note'}</strong>
    {ask.kind==='calibrate'&&<small>Distance on the sheet: {dist(ask.a,ask.b).toFixed(0)} px. Type it as on the drawing, e.g. {unit==='ft'?`12' 6"`:'3.8 m'}.</small>}
    <input autoFocus aria-label={ask.kind==='calibrate'?'Real length':ask.kind==='room'?'Room name':'Note text'} value={askText} onChange={e=>setAskText(e.target.value)}/>
    {ask.kind==='room'&&<select aria-label="Room type" value={askKind} onChange={e=>setAskKind(e.target.value as RoomKind)}>{ROOM_KINDS.map(r=><option key={r} value={r}>{r==='idf'?'IDF / telecom room':r==='mdf'?'MDF / equipment room':r}</option>)}</select>}
    <span><button type="button" className="primary" onClick={submitAsk}>{ask.kind==='calibrate'?'Set scale':'Add'}</button><button type="button" onClick={()=>{setAsk(null);setDraft([]);}}>Cancel</button></span>
   </div>}
   <footer className="pl-status" aria-live="polite">
    <span className="pl-hint"><b>{TOOL_INFO[tool].label}:</b> {busy||status||toolHint}</span>
    {hover&&sheet.scale&&<span className="pl-coord">X {fmtLength(pxToM(hover.x,sheet.scale),unit)} · Y {fmtLength(pxToM(hover.y,sheet.scale),unit)}</span>}
    <span>{Math.round(k*100)}%</span>
   </footer>
   {built&&<div className="pl-built" role="status"><span>{built}</span><button type="button" className="primary" onClick={onOpenWorld}>Open in World</button><button type="button" aria-label="Dismiss" onClick={()=>setBuilt(null)}>×</button></div>}
  </section>

  <aside className="pl-side" aria-label="Plan details">
   <nav className="pl-tabs" role="tablist" aria-label="Plan panels">{(['markups','takeoff','checks','learn'] as Panel[]).map(p=><button key={p} role="tab" type="button" aria-selected={panel===p} onClick={()=>setPanel(p)}>{p==='markups'?`Markups ${sheet.markups.length}`:p==='takeoff'?'Takeoff':p==='checks'?`Checks${errs+warns?` ${errs+warns}`:''}`:'Learn'}</button>)}</nav>
   <div className="pl-tab-body" role="tabpanel" aria-label={panel}>
    {panel==='markups'&&<>
     {selected?<MarkupProps m={selected} sheet={sheet} unit={unit} onPatch={(p,msg)=>setSheet(s=>updateMarkup(s,selected.id,p),msg)} onDelete={()=>{setSheet(s=>deleteMarkup(s,selected.id),'Markup deleted');setSel(null);}} onClose={()=>setSel(null)}/>:<p className="pl-fine">Select a markup on the sheet or in the list to edit it.</p>}
     <input className="pl-filter" aria-label="Filter markups" placeholder="Filter markups…" value={filter} onChange={e=>setFilter(e.target.value)}/>
     <table className="pl-list"><thead><tr><th>Type</th><th>Subject</th><th>Measurement</th><th>Status</th></tr></thead>
      <tbody>{rows.map(m=><tr key={m.id} aria-selected={m.id===sel} onClick={()=>focusMarkup(m.id)}><td>{KIND_LABEL[m.kind]}</td><td>{m.kind==='room'?m.name:m.kind==='symbol'?(m.label??SYMBOL_INFO[m.symbol].short):m.kind==='pathway'?PATHWAY_INFO[m.pathway].label:m.label??'—'}</td><td className="pl-num">{measureText(m,sheet,unit)}</td><td>{m.status??'open'}</td></tr>)}</tbody></table>
    </>}
    {panel==='takeoff'&&<Takeoff tk={tk} unit={unit} scaled={Boolean(sheet.scale)} onPick={focusMarkup} onCsv={()=>setCsv(tCsv())}/>}
    {panel==='checks'&&<ChecksList list={issues} onPick={focusMarkup}/>}
    {panel==='learn'&&<Learn tool={tool} stamp={stamp} pathway={pathway} selected={selected}/>}
   </div>
  </aside>
  {csv!==null&&<div className="pl-csv" role="dialog" aria-label="Takeoff as CSV"><strong>Takeoff (CSV)</strong><small>Selected — press Ctrl+C or ⌘C, then paste into a spreadsheet.</small><textarea readOnly aria-label="Takeoff CSV" value={csv} ref={el=>{el?.focus();el?.select();}}/><button type="button" onClick={()=>setCsv(null)}>Done</button></div>}
 </div>;
}

function MarkupProps({m,sheet,unit,onPatch,onDelete,onClose}:{m:Markup;sheet:PlanSheet;unit:'ft'|'m';onPatch:(p:Partial<Markup>,msg:string)=>void;onDelete:()=>void;onClose:()=>void}){
 return <section className="pl-props" aria-label="Selected markup">
  <header><strong>{KIND_LABEL[m.kind]}{m.kind==='symbol'?` · ${SYMBOL_INFO[m.symbol].label}`:''}</strong><span>{measureText(m,sheet,unit)}</span><button type="button" aria-label="Close properties" onClick={onClose}>×</button></header>
  {m.kind==='room'&&<><label>Name<input aria-label="Room name" value={m.name} onChange={e=>onPatch({name:e.target.value.slice(0,60)} as Partial<Markup>,'Room renamed')}/></label>
   <label>Type<select aria-label="Room type" value={m.roomKind} onChange={e=>onPatch({roomKind:e.target.value as RoomKind} as Partial<Markup>,'Room type changed')}>{ROOM_KINDS.map(r=><option key={r} value={r}>{r}</option>)}</select></label></>}
  {m.kind==='symbol'&&<label>Stamp<select aria-label="Stamp type" value={m.symbol} onChange={e=>onPatch({symbol:e.target.value as SymbolKind} as Partial<Markup>,'Stamp changed')}>{SYMBOLS.map(s=><option key={s} value={s}>{SYMBOL_INFO[s].label}</option>)}</select></label>}
  {m.kind==='wall'&&<label>Material<select aria-label="Wall material" value={m.material} onChange={e=>onPatch({material:e.target.value as WallMaterial} as Partial<Markup>,'Wall material changed')}>{WALL_MATERIALS.map(w=><option key={w} value={w}>{w}</option>)}</select></label>}
  {m.kind==='pathway'&&<label>Type<select aria-label="Pathway type" value={m.pathway} onChange={e=>onPatch({pathway:e.target.value as PathwayKind} as Partial<Markup>,'Pathway changed')}>{PATHWAYS.map(p=><option key={p} value={p}>{PATHWAY_INFO[p].label}</option>)}</select></label>}
  {m.kind==='text'&&<label>Text<input aria-label="Note text" value={m.text} onChange={e=>onPatch({text:e.target.value.slice(0,240)||' '} as Partial<Markup>,'Note edited')}/></label>}
  {m.kind!=='room'&&m.kind!=='text'&&<label>Label<input aria-label="Markup label" value={m.label??''} placeholder={m.kind==='symbol'&&isRoomSymbol(m.symbol)?'e.g. TR2':'optional'} onChange={e=>onPatch({label:e.target.value.slice(0,60)||undefined},'Label changed')}/></label>}
  <label>Status<select aria-label="Review status" value={m.status??'open'} onChange={e=>onPatch({status:e.target.value as MarkupStatus},'Status changed')}>{(['open','accepted','rejected','done'] as MarkupStatus[]).map(s=><option key={s} value={s}>{s}</option>)}</select></label>
  <label>Note<textarea aria-label="Markup note" rows={2} value={m.note??''} onChange={e=>onPatch({note:e.target.value.slice(0,600)||undefined},'Note changed')}/></label>
  <button type="button" className="pl-danger" onClick={onDelete}>Delete markup</button>
 </section>;
}

function Takeoff({tk,unit,scaled,onPick,onCsv}:{tk:ReturnType<typeof runTakeoff>;unit:'ft'|'m';scaled:boolean;onPick:(id:string)=>void;onCsv:()=>void}){
 if(!scaled)return <p className="pl-fine">Calibrate the sheet to see lengths, areas and cable quantities.</p>;
 const L=(m:number)=>fmtLength(m,unit);
 return <div className="pl-takeoff">
  <h3>Counts</h3><table className="pl-kv"><tbody>{tk.counts.map(c=><tr key={c.symbol}><th>{c.label}</th><td>{c.count}</td></tr>)}{!tk.counts.length&&<tr><td>No stamps yet.</td></tr>}</tbody></table>
  <h3>Horizontal cable</h3><table className="pl-kv"><tbody>
   <tr><th>Cable runs (Cat 6A)</th><td>{tk.cable.runs}</td></tr><tr><th>Total length</th><td>{L(tk.cable.meters)}</td></tr><tr><th>With 10% waste</th><td>{L(tk.cable.withWasteM)}</td></tr><tr><th>Boxes (1000 ft)</th><td>{tk.cable.boxes}</td></tr><tr><th>Longest link</th><td className={tk.longestM>90?'pl-bad':''}>{L(tk.longestM)}</td></tr></tbody></table>
  <h3>Connectivity hardware</h3><table className="pl-kv"><tbody><tr><th>Jacks (both ends)</th><td>{tk.jacks}</td></tr><tr><th>Wall faceplates</th><td>{tk.faceplates}</td></tr><tr><th>Ceiling outlet boxes</th><td>{tk.ceilingBoxes}</td></tr><tr><th>48-port patch panels</th><td>{tk.panels48}</td></tr><tr><th>Patch cords (both ends)</th><td>{tk.patchCords}</td></tr></tbody></table>
  {tk.pathways.length>0&&<><h3>Pathways</h3><table className="pl-kv"><tbody>{tk.pathways.map(p=><tr key={p.kind}><th>{p.label}</th><td>{L(p.meters)}{p.supports?` · ${p.supports} hooks`:''}</td></tr>)}</tbody></table></>}
  {tk.rooms.length>0&&<><h3>Rooms</h3><table className="pl-kv"><tbody>{tk.rooms.map(r=><tr key={r.id} onClick={()=>onPick(r.id)}><th>{r.name}</th><td>{fmtArea(r.areaM2,unit)}</td></tr>)}<tr><th>Total</th><td>{fmtArea(tk.areaM2,unit)}</td></tr></tbody></table></>}
  <h3>Cable schedule</h3><table className="pl-list"><thead><tr><th>Label</th><th>Outlet</th><th>Length</th><th>Route</th></tr></thead><tbody>{tk.links.filter(l=>l.tr).map(l=><tr key={l.outlet} onClick={()=>onPick(l.outlet)} className={l.totalM>90?'pl-bad':''}><td>{l.label}</td><td>{SYMBOL_INFO[l.symbol].short}{l.cables>1?` ×${l.cables}`:''}</td><td>{L(l.totalM)}</td><td>{l.routed?'drawn':'estimate'}</td></tr>)}</tbody></table>
  <p className="pl-fine">Each length is the route plus the rise to the ceiling and the drop to the rack, plus 3 m (10 ft) of slack in the telecom room and 0.3 m (12 in) at the outlet. Estimates follow right angles; draw a cable run for the real route.</p>
  <button type="button" onClick={onCsv}>Copy takeoff as CSV</button>
 </div>;
}

function ChecksList({list,onPick}:{list:Check[];onPick:(id:string)=>void}){
 if(!list.length)return <p className="pl-ok">No problems found on this sheet.</p>;
 return <ul className="pl-checks">{list.map(c=><li key={c.id} className={`lv-${c.level}`}><button type="button" disabled={!c.markup} onClick={()=>c.markup&&onPick(c.markup)}><b>{c.level==='error'?'Fix':c.level==='warn'?'Review':'Note'} · {c.title}</b><span>{c.detail}</span>{c.standard&&<small>{c.standard}</small>}</button></li>)}</ul>;
}

function Learn({tool,stamp,pathway,selected}:{tool:Tool;stamp:SymbolKind;pathway:PathwayKind;selected?:Markup}){
 const t=TOOL_INFO[tool],s=selected?.kind==='symbol'?selected.symbol:tool==='symbol'?stamp:undefined,p=selected?.kind==='pathway'?selected.pathway:tool==='pathway'?pathway:undefined;
 return <div className="pl-learn">
  <section><h3>{t.label}</h3><p><b>How:</b> {t.how}</p><p><b>Why:</b> {t.why}</p></section>
  {s&&<section><h3>{SYMBOL_INFO[s].label}</h3><p>{SYMBOL_INFO[s].what}</p><p><b>Why:</b> {SYMBOL_INFO[s].why}</p>{SYMBOL_INFO[s].standard&&<small>{SYMBOL_INFO[s].standard}</small>}</section>}
  {p&&<section><h3>{PATHWAY_INFO[p].label}</h3><p>{PATHWAY_INFO[p].what}</p><p><b>Why:</b> {PATHWAY_INFO[p].why}</p>{PATHWAY_INFO[p].standard&&<small>{PATHWAY_INFO[p].standard}</small>}</section>}
  <section><h3>From drawing to network</h3><ol><li><b>Add</b> the floor plan and <b>calibrate</b> it on a dimension you know.</li><li><b>Trace</b> rooms and walls, and stamp the telecom room.</li><li><b>Place</b> outlets, APs and cameras; draw trays and the real cable routes where you know them.</li><li><b>Check</b> the 90 m links and the takeoff, then <b>Build in World</b>: rooms, walls, a switch in each telecom room, and labelled cables with real lengths.</li></ol></section>
 </div>;
}
