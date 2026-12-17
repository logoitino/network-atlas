/* v39 Diagram view: the interactive host for the logical diagram — the map camera's maths (cursor-anchored wheel / pinch
   zoom, drag-to-pan, one commit per gesture), device drag (saved to board.diagramLayout), click → select + Configure,
   a layers / VLAN filter panel, the IP plan table and SVG / PNG / print export. */
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type MouseEvent as RMouseEvent,type PointerEvent as RPointerEvent} from 'react';
import type {Board} from '../board';
import type {NetRuntime} from '../net/types';
import {buildModel,groupSimilar,vlanColor,type RModel} from './model';
import {autoLayout,placed,type Pt} from './layout';
import {DiagramSvg,geometry,footprint,DEFAULT_LAYERS,type DiagramLayers} from './DiagramSvg';
import {svgToPng,download,renderDiagramSvg} from './export';
import {wheelIntent,zoomAt,panBy,type Cam,type Box} from '../motion/mapCamera';
import {SYMBOL_BOX} from './symbols';
import {PortCardTip} from '../ui/portview/PortCard';
import {at,ports} from '../board';
import {diagramLinkCableId} from '../cableOps';
import {CanvasScrollbars} from '../ui/CanvasScrollbars';
import {boardGeneration,readDiagramState,writeDiagramState} from '../ui/surfaceState.ts';
import './diagram.css';
import {clientToDiagram,diagramHit,diagramMove,finishMove,gestureMoved,marqueeHits,marqueeSelection,pinchSample,sameDiagramHit,type DiagramHit,type MarqueeOp,type MoveMember} from './gestures';
export {clientToDiagram as diagramClientPoint} from './gestures';

const LAYERS_KEY='atlas.diagram.layers';
const loadLayers=():DiagramLayers=>{try{return {...DEFAULT_LAYERS,...JSON.parse(localStorage.getItem(LAYERS_KEY)??'{}')};}catch{return DEFAULT_LAYERS;}};

type Press={pid:number;start:Pt;hit:DiagramHit;moved:boolean;touch:boolean};
type Gesture=Press&(
 {kind:'pan';cam:Cam;rollback:Cam;tap:boolean}|
 {kind:'dev';q0:Pt;lead:Pt;members:MoveMember[];peers:Pt[];picked:string;scale:number}|
 {kind:'box';q0:Pt;op:MarqueeOp}|
 {kind:'tap'|'group'});
type Pinch={pids:[number,number];before:Cam;rollback:Cam;origin:Pt;sample:ReturnType<typeof pinchSample>};
type Marquee={start:Pt;end:Pt;op:MarqueeOp};
export type DiagramContextTarget={kind:'device'|'cable'|'port'|'canvas';id?:string;port?:string;pt:Pt};

export function DiagramView({tool='select',clickOnly=false,multi=[],onMulti,selectedCables=[],onCable,fail,board,rt,selected,lit,packet,onSelect,onPort,onLayout,onContext,onDoubleDevice,onBlank,fitRef,positionsRef,cameraRef,note,title}:{tool?:'select'|'pan'|'arrange';clickOnly?:boolean;multi?:string[];onMulti?:(ids:string[])=>void;selectedCables?:string[];onCable?:(cableId:string,shift:boolean)=>void;fail?:string[];board:Board;rt?:NetRuntime;selected?:string;lit?:string[];packet?:{cable:string;from:string;n:number};
 onSelect:(id:string)=>void;onPort:(device:string,port:string)=>void;onLayout:(next:Record<string,Pt>|undefined,msg:string)=>void;onContext?:(e:RMouseEvent<HTMLDivElement>,target:DiagramContextTarget)=>void;onDoubleDevice?:(id:string)=>void;onBlank?:(point:Pt)=>void;fitRef?:{current:(()=>void)|null};positionsRef?:{current:ReadonlyMap<string,Pt>|null};cameraRef?:{current:{zoom:(factor:number)=>void;focus:(id:string)=>void}|null};note:(m:string)=>void;title?:string}){
 const m:RModel=useMemo(()=>{try{return buildModel(board,rt);}catch(e){note(`Diagram: ${(e as Error).message}`);return {devices:[],links:[],tiers:[],vlans:[]};}},[board]); // eslint-disable-line react-hooks/exhaustive-deps
 const savedView=useRef(readDiagramState());
 const wide=typeof window==='undefined'||window.innerWidth>600;
 const [layers,setLayersRaw]=useState<DiagramLayers>(loadLayers),[vlan,setVlan]=useState<number|undefined>(()=>{const v=savedView.current?.vlan;return v!==undefined&&m.vlans.some(x=>x.vlan===v)?v:undefined;}),[plan,setPlan]=useState(()=>Boolean(savedView.current?.plan)),[panel,setPanel]=useState(()=>wide?(savedView.current?.panel??true):false); /* phones: options start closed (a button opens them as a bottom sheet) */
 const setLayers=(f:(l:DiagramLayers)=>DiagramLayers)=>setLayersRaw(l=>{const n=f(l);try{localStorage.setItem(LAYERS_KEY,JSON.stringify(n));}catch{/* private mode */}return n;});
 // Groupings are a read-only summary of synthetic nodes, never layout keys.
 const [grp,setGrouped]=useState(()=>Boolean(savedView.current?.grp));
 const mv:RModel=useMemo(()=>grp?groupSimilar(m):m,[m,grp]);
 const devices=useMemo(()=>new Map(mv.devices.map(d=>[d.id,d])),[mv]);
 const pillEnds=useMemo(()=>new Map(mv.links.flatMap(l=>[l.a,l.b]).map(e=>[`${e.device}:${e.port}`,{id:e.device,port:e.port}])),[mv]);
 const auto=useMemo(()=>autoLayout({devices:mv.devices as never,links:mv.links as never,tiers:mv.tiers},id=>{const d=devices.get(id);return d?footprint(d,layers,i=>devices.get(i)?.name??i):0;}),[mv,devices,layers]);
 const basePos=useMemo(()=>placed(auto,board.diagramLayout),[auto,board.diagramLayout]);
 useLayoutEffect(()=>{if(!positionsRef)return;const current=grp?null:basePos;positionsRef.current=current;return()=>{if(positionsRef.current===current)positionsRef.current=null;};},[positionsRef,grp,basePos]);
 const [drag,setDrag]=useState<Record<string,Pt>|null>(null),[mq,setMq]=useState<Marquee|null>(null);
 const pos=useMemo(()=>drag?new Map([...basePos,...Object.entries(drag)]):basePos,[basePos,drag]);
 const host=useRef<HTMLDivElement>(null),svgRef=useRef<SVGSVGElement|null>(null),[size,setSize]=useState({w:0,h:0});
 const [detail,setDetail]=useState(true);
 const stableG=useMemo(()=>geometry(mv,basePos,layers,vlan,detail),[mv,basePos,layers,vlan,detail]);
 const g=useMemo(()=>drag?{...geometry(mv,pos,layers,vlan,detail,true),bounds:stableG.bounds}:stableG,[drag,mv,pos,layers,vlan,detail,stableG]);
 // Camera follows the SVG viewport, not the containing host (the options panel reduces its width).
 const [base,setBase]=useState(()=>savedView.current?.base.w&&savedView.current?.base.h?savedView.current.base:{w:stableG.bounds.w,h:stableG.bounds.h}),[cam,setCam]=useState<Cam>(()=>savedView.current?.cam??{x:stableG.bounds.x,y:stableG.bounds.y,zoom:1});
 const live=useRef<Cam|null>(null),settle=useRef(0),initialFit=useRef(Boolean(m.devices.length)||Boolean(savedView.current));
 const ptr=useRef<Gesture|null>(null),pinch=useRef<Pinch|null>(null),touches=useRef(new Map<number,Pt>()),frame=useRef(0),pendingMove=useRef<{p:Pt;alt:boolean}|null>(null);
 const cameraNow=()=>live.current??cam;
 const gen=useRef(boardGeneration()).current;
 const snapRef=useRef({base,cam,vlan,plan,grp,panel});
 snapRef.current={base,cam:cameraNow(),vlan,plan,grp,panel};
 useLayoutEffect(()=>{writeDiagramState({base,cam:cameraNow(),vlan,plan,grp,panel},gen);},[base,cam,vlan,plan,grp,panel,gen]);
 useEffect(()=>()=>{writeDiagramState({...snapRef.current,cam:live.current??snapRef.current.cam},gen);},[gen]);
 const box=():Box=>({W:size.w,H:size.h,baseW:base.w,baseH:base.h});
 const vbOf=(c:Cam)=>`${c.x} ${c.y} ${base.w/c.zoom} ${base.h/c.zoom}`;
 const paint=(c:Cam)=>{live.current=c;svgRef.current?.setAttribute('viewBox',vbOf(c));};
 const commitCamera=(c=cameraNow())=>{window.clearTimeout(settle.current);live.current=null;svgRef.current?.setAttribute('viewBox',vbOf(c));setCam(c);};
 const fit=()=>{const b=stableG.bounds;if(ptr.current||pinch.current)cancel();window.clearTimeout(settle.current);live.current=null;setBase({w:b.w,h:b.h});setCam({x:b.x,y:b.y,zoom:1});};
 useLayoutEffect(()=>{if(!initialFit.current&&m.devices.length){initialFit.current=true;if(!Object.keys(board.diagramLayout??{}).length)fit();}},[m.devices.length]); // First auto-layout only. A manual drop must remain under the pointer.
 useLayoutEffect(()=>{if(!cameraRef)return;const api={zoom:(factor:number)=>{if(ptr.current||pinch.current)cancel();if(size.w&&size.h)commitCamera(zoomAt(cameraNow(),box(),factor,size.w/2,size.h/2,.2,8));},focus:(id:string)=>{const d=mv.devices.find(v=>v.id===id||v.members?.includes(id)),p=d&&basePos.get(d.id);if(!d||!p||!size.w||!size.h)return;
  if(ptr.current||pinch.current)cancel();const b=SYMBOL_BOX[d.icon];const zoom=Math.max(.2,Math.min(8,base.w/(b.w*5+90),base.h/(b.h*5+90)));commitCamera({x:p.x-base.w/(2*zoom),y:p.y-base.h/(2*zoom),zoom});}};cameraRef.current=api;return()=>{if(cameraRef.current===api)cameraRef.current=null;};});
 useLayoutEffect(()=>{if(!fitRef)return;fitRef.current=fit;return()=>{if(fitRef.current===fit)fitRef.current=null;};});
 useLayoutEffect(()=>{const el=svgRef.current;if(!el)return;const resize=()=>setSize({w:el.clientWidth,h:el.clientHeight});const ro=new ResizeObserver(resize);ro.observe(el);resize();return()=>ro.disconnect();},[]);
 useLayoutEffect(()=>{if(live.current)paint(live.current);}); // A drag/board React render must not overwrite a live camera.
 useEffect(()=>{if(!size.w||!size.h)return;const k=Math.min(size.w/(base.w/cam.zoom),size.h/(base.h/cam.zoom));setDetail(d=>d?k>=.44:k>=.48);},[cam,base,size]);
 useEffect(()=>{
  const h=host.current,s=svgRef.current;if(!h||!s)return;
  const wheel=(e:WheelEvent)=>{if(!s.contains(e.target as Node))return;e.preventDefault();if(ptr.current||pinch.current)return;
   const r=s.getBoundingClientRect(),it=wheelIntent(e,r.height),c=cameraNow();paint(it.kind==='zoom'?zoomAt(c,box(),it.f,e.clientX-r.left,e.clientY-r.top,.2,8):panBy(c,box(),it.dx,it.dy));
   window.clearTimeout(settle.current);settle.current=window.setTimeout(()=>commitCamera(),180);};
  h.addEventListener('wheel',wheel,{passive:false});return()=>h.removeEventListener('wheel',wheel);
 });
 // Browser print uses the entire diagram, then restores the current zoom/pan.
 useEffect(()=>{const before=()=>{const b=stableG.bounds;svgRef.current?.setAttribute('viewBox',`${b.x} ${b.y} ${b.w} ${b.h}`);},after=()=>{svgRef.current?.setAttribute('viewBox',vbOf(cameraNow()));};
  window.addEventListener('beforeprint',before);window.addEventListener('afterprint',after);return()=>{window.removeEventListener('beforeprint',before);window.removeEventListener('afterprint',after);};});
 const toDiagram=(p:Pt)=>clientToDiagram(svgRef.current,p.x,p.y);
 // Delegate SVG interactions; hit-test release in the document rather than trusting a captured event target.
 const hit=(el:Element|null)=>diagramHit(el,pillEnds);
 const [tip,setTip]=useState<{device:string;port:string;rect:{x:number;y:number;w:number;h:number}}|null>(null);
 const tipFor=(el:Element|null)=>{const pill=el?.closest('[data-pill]'),h=host.current,p=hit(el);if(!pill||!h||p.kind!=='port')return null;
  const r=pill.getBoundingClientRect(),hr=h.getBoundingClientRect();return {device:p.id,port:p.port,rect:{x:r.left-hr.left,y:r.top-hr.top,w:r.width,h:r.height}};};
 const selSet=new Set(multi),visSel=mv.devices.filter(d=>(d.members??[d.id]).some(id=>selSet.has(id))).map(d=>d.id);
 const highlightId=mv.devices.find(d=>d.id===selected||d.members?.includes(selected??''))?.id;
 const expand=(ids:readonly string[])=>ids.flatMap(id=>devices.get(id)?.members??[id]);
 const readOnly=(id:string)=>Boolean(devices.get(id)?.members?.length);
 const client=(e:{clientX:number;clientY:number}):Pt=>({x:e.clientX,y:e.clientY});
 const activate=(target:DiagramHit,p:Pt,shift:boolean,clearBlank=true)=>{
  switch(target.kind){
   case 'port':onPort(target.id,target.port);break;
   case 'cable':onCable?.(target.id,shift);break;
   case 'device':{
    const ids=expand([target.id]);
    if(shift&&!clickOnly){const current=multi.length?multi:selected?[selected]:[];onMulti?.(marqueeSelection(current,ids,ids.every(id=>current.includes(id))?'sub':'add'));}
    else if(readOnly(target.id)){setGrouped(false);note(`Expanded ${ids.length} devices. Drag an individual device to arrange it.`);}
    else {onMulti?.([]);onSelect(target.id);}break;
   }
   case 'canvas':if(clearBlank)onMulti?.([]);onBlank?.(p);break;
   case 'aggregate':break; // There is no unique physical cable to select.
  }
 };
 const capture=(pid:number)=>{try{host.current?.setPointerCapture(pid);}catch{/* synthetic event or pointer already released */}};
 const release=(pid:number)=>{const h=host.current;try{if(h?.hasPointerCapture(pid))h.releasePointerCapture(pid);}catch{/* pointer already released */}};
 const resetPreview=()=>{if(frame.current)cancelAnimationFrame(frame.current);frame.current=0;pendingMove.current=null;setDrag(null);setMq(null);host.current?.removeAttribute('data-gesture');};
 const cancel=()=>{
  const s=ptr.current,pc=pinch.current,ids=new Set([...touches.current.keys(),...(s?[s.pid]:[])]);
  ptr.current=null;pinch.current=null;touches.current.clear();resetPreview();setTip(null);
  const rollback=pc?.rollback??(s?.kind==='pan'?s.rollback:undefined);if(rollback)commitCamera(rollback);
  for(const id of ids)release(id);
 };
 const down=(e:RPointerEvent<HTMLDivElement>)=>{
  const svg=svgRef.current,t=e.target as Element;if(!svg?.contains(t)||(e.button!==0&&e.button!==1))return;
  const p=client(e),touch=e.pointerType==='touch',s=ptr.current;
  if(s||pinch.current){
   if(!touch||!s?.touch||pinch.current||touches.current.has(e.pointerId))return;
   touches.current.set(e.pointerId,p);const first=touches.current.get(s.pid)??s.start,r=svg.getBoundingClientRect();
   pinch.current={pids:[s.pid,e.pointerId],before:cameraNow(),rollback:s.kind==='pan'?s.rollback:cameraNow(),origin:{x:r.left,y:r.top},sample:pinchSample(first,p)};
   ptr.current=null;resetPreview();setTip(null);host.current?.setAttribute('data-gesture','pan');capture(s.pid);capture(e.pointerId);return;
  }
  if(e.button===1)e.preventDefault();
  const q0=toDiagram(p);if(!q0)return;
  const c0=cameraNow();window.clearTimeout(settle.current);if(live.current)commitCamera(c0);
  const target=hit(t),press:Press={pid:e.pointerId,start:p,hit:target,moved:false,touch};
  if(touch)touches.current.set(e.pointerId,p);
  if(tool==='pan'||e.button===1||(touch&&target.kind!=='device')){ptr.current={...press,kind:'pan',cam:c0,rollback:c0,tap:touch&&tool!=='pan'&&e.button===0};return;}
  if(clickOnly){ptr.current={...press,kind:'tap'};return;}
  if(target.kind==='device'){
   const ids=visSel.includes(target.id)?visSel:[target.id],lead=basePos.get(target.id);
   if(ids.some(readOnly)){ptr.current={...press,kind:'group'};return;}
   if(lead){const moving=new Set(ids),members:MoveMember[]=ids.flatMap(id=>{const q=basePos.get(id);return q?[{id,...q}]:[];});
    const peers=[...basePos].filter(([id])=>!moving.has(id)).map(([,q])=>q),ctm=svg.getScreenCTM();
    ptr.current={...press,kind:'dev',q0,lead,members,peers,picked:target.id,scale:ctm?Math.hypot(ctm.a,ctm.b):1};return;}
  }
  if(target.kind==='canvas')ptr.current={...press,kind:'box',q0,op:e.shiftKey?'add':e.altKey||e.ctrlKey||e.metaKey?'sub':'replace'};
  else ptr.current={...press,kind:'tap'};
 };
 const updatePinch=(pc:Pinch)=>{
  const a=touches.current.get(pc.pids[0]),b=touches.current.get(pc.pids[1]);if(!a||!b)return;
  const next=pinchSample(a,b),c=pc.sample.center,bx=box();
  paint(panBy(zoomAt(pc.before,bx,next.distance/pc.sample.distance,c.x-pc.origin.x,c.y-pc.origin.y,.2,8),bx,c.x-next.center.x,c.y-next.center.y));
 };
 const preview=(s:Gesture,p:Pt,alt:boolean)=>{
  if(s.kind==='pan'){paint(panBy(s.cam,box(),s.start.x-p.x,s.start.y-p.y));return;}
  if(s.kind!=='box'&&s.kind!=='dev')return;
  pendingMove.current={p,alt};if(frame.current)return;
  frame.current=requestAnimationFrame(()=>{
   frame.current=0;const v=pendingMove.current;pendingMove.current=null;if(!v||ptr.current!==s)return;
   const q=toDiagram(v.p);if(!q)return;
   if(s.kind==='box')setMq({start:s.q0,end:q,op:s.op});
   else {const moved=finishMove(undefined,s.members,diagramMove(s.q0,q,s.lead,s.peers,s.scale,v.alt));
    setDrag(prev=>prev&&moved&&s.members.every(({id})=>prev[id]?.x===moved[id].x&&prev[id]?.y===moved[id].y)?prev:moved);}
  });
 };
 const move=(e:PointerEvent)=>{
  const p=client(e),pc=pinch.current;if(pc){if(pc.pids.includes(e.pointerId)){touches.current.set(e.pointerId,p);updatePinch(pc);}return;}
  const s=ptr.current;if(!s||s.pid!==e.pointerId)return;if(s.touch)touches.current.set(s.pid,p);
  if(!gestureMoved(s.start,p,s.moved))return;
  if(!s.moved){s.moved=true;setTip(null);host.current?.setAttribute('data-gesture',s.kind);capture(s.pid);}
  preview(s,p,e.altKey);
 };
 const up=(e:PointerEvent)=>{
  const p=client(e),pc=pinch.current;
  if(pc){if(!pc.pids.includes(e.pointerId))return;touches.current.set(e.pointerId,p);updatePinch(pc);touches.current.delete(e.pointerId);pinch.current=null;
   const other=pc.pids.find(id=>id!==e.pointerId)!,start=touches.current.get(other);
   if(start)ptr.current={kind:'pan',pid:other,start,hit:{kind:'canvas'},cam:cameraNow(),rollback:pc.rollback,touch:true,moved:true,tap:false};
   else {resetPreview();commitCamera();}release(e.pointerId);return;}
  const s=ptr.current;if(!s||s.pid!==e.pointerId)return;
  ptr.current=null;touches.current.delete(s.pid);resetPreview();release(s.pid);
  const moving=gestureMoved(s.start,p,s.moved),q=toDiagram(p);
  if(s.kind==='pan'&&moving){commitCamera(panBy(s.cam,box(),s.start.x-p.x,s.start.y-p.y));return;}
  if(!q)return;
  if(!moving){
   if(s.kind==='pan'&&!s.tap)return;
   const el=host.current?.ownerDocument.elementFromPoint(p.x,p.y)??null;
   if(!el||!svgRef.current?.contains(el))return;
   const target=hit(el);if(sameDiagramHit(s.hit,target))activate(target,q,e.shiftKey,s.kind!=='box'||s.op==='replace');return;
  }
  if(s.kind==='box'){
   const nodes=mv.devices.flatMap(d=>{const center=basePos.get(d.id),b=SYMBOL_BOX[d.icon]??{w:22,h:22};return center?[{id:d.id,center,half:{x:b.w,y:b.h}}]:[];});
   onMulti?.(marqueeSelection(multi,expand(marqueeHits(s.q0,q,nodes)),s.op));return;
  }
  if(s.kind==='group'){note('Grouped devices are read-only. Click a group or turn off Group similar devices to arrange its members.');return;}
  if(s.kind==='dev'){
   if(s.members.some(member=>!devices.has(member.id)||readOnly(member.id)))return;
   const next=finishMove(board.diagramLayout,s.members,diagramMove(s.q0,q,s.lead,s.peers,s.scale,e.altKey));
   if(next)onLayout(next,s.members.length>1?`Moved ${s.members.length} devices on the diagram.`:`Moved ${devices.get(s.picked)?.name??'device'} on the diagram.`);
  }
 };
 const cancelPointer=(e:PointerEvent)=>{if(ptr.current?.pid===e.pointerId||pinch.current?.pids.includes(e.pointerId))cancel();};
 const handlers=useRef({move,up,cancel,cancelPointer});
 useLayoutEffect(()=>{handlers.current={move,up,cancel,cancelPointer};});
 useEffect(()=>{
  const mv=(e:PointerEvent)=>handlers.current.move(e),end=(e:PointerEvent)=>handlers.current.up(e),abort=(e:PointerEvent)=>handlers.current.cancelPointer(e);
  const blur=()=>handlers.current.cancel();
  const key=(e:KeyboardEvent)=>{if(e.key!=='Escape')return;if(ptr.current||pinch.current){e.preventDefault();e.stopPropagation();handlers.current.cancel();}else setTip(null);};
  window.addEventListener('pointermove',mv,true);window.addEventListener('pointerup',end,true);window.addEventListener('pointercancel',abort,true);window.addEventListener('keydown',key,true);window.addEventListener('blur',blur);
  return()=>{window.removeEventListener('pointermove',mv,true);window.removeEventListener('pointerup',end,true);window.removeEventListener('pointercancel',abort,true);window.removeEventListener('keydown',key,true);window.removeEventListener('blur',blur);window.clearTimeout(settle.current);if(frame.current)cancelAnimationFrame(frame.current);};
 },[]);
 const context=(e:RMouseEvent<HTMLDivElement>)=>{
  const el=e.target as Element;if(!onContext||!svgRef.current?.contains(el))return;
  const q=toDiagram(client(e));if(!q)return;e.preventDefault();e.stopPropagation();
  if(ptr.current||pinch.current)cancel();const t=hit(el);
  if(t.kind==='aggregate')return;
  if(t.kind==='device'&&readOnly(t.id)){note('Click the grouped symbol to expand its devices before opening device actions.');return;}
  onContext(e,{...t,pt:q});
 };
 const doubleDevice=(e:RMouseEvent<HTMLDivElement>)=>{
  const el=e.target as Element;if(tool==='pan'||clickOnly||!onDoubleDevice||!svgRef.current?.contains(el))return;
  const t=hit(el);if(t.kind==='device'&&!readOnly(t.id)){e.preventDefault();onDoubleDevice(t.id);}
 };
 // exports always draw the whole diagram at full detail (offscreen), whatever the current zoom / LOD shows
 const fullSvg=()=>renderDiagramSvg(board,{rt,layers,title,group:grp})??'';
 const slug=(title??'network-diagram').replace(/[^\w-]+/g,'-').toLowerCase();
 const exportSvg=()=>{const s=fullSvg();if(s){download(`${slug}.svg`,s,'image/svg+xml');note('Diagram exported as SVG.');}};
 const exportPng=async()=>{try{const b=await svgToPng(fullSvg(),2);download(`${slug}.png`,b);note('Diagram exported as PNG (2×).');}catch(e){note((e as Error).message);}};
 const print=()=>{const w=window.open('','_blank');if(!w){note('The browser blocked the print window — allow pop-ups, or export SVG / PNG.');return;}w.document.write(`<!doctype html><title>${title??'Network diagram'}</title><style>@page{size:landscape;margin:10mm}body{margin:0}svg{width:100%;height:auto}</style>${fullSvg().replace(/^<\?xml[^>]*>/,'')}`);w.document.close();w.focus();w.print();};
 const toggles:[keyof DiagramLayers,string][]=[['ports','Port names'],['subnets','Subnets'],['vlans','VLANs'],['svis','SVIs & VIPs'],['hosts','Host addresses'],['loopbacks','Loopbacks'],['roles','Roles (NAT, HSRP, OSPF…)'],['legend','VLAN legend']];
 const name=(id:string)=>m.devices.find(d=>d.id===id)?.name??id;
 const scrollCam=cameraNow();
 return <div ref={host} className={`dg-host${panel?' panel-open':''}`} data-tool={tool} data-grouped={grp} onPointerDown={down}
  onLostPointerCapture={e=>{if(e.target===e.currentTarget)cancelPointer(e.nativeEvent);}}
  onAuxClick={e=>{if(e.button===1&&svgRef.current?.contains(e.target as Node))e.preventDefault();}}
  onContextMenu={context} onDoubleClick={doubleDevice}
  onPointerOver={e=>{if(tool==='pan'||ptr.current||pinch.current||e.pointerType==='touch')return;const t=tipFor(e.target as Element);if(t)setTip(o=>o&&o.device===t.device&&o.port===t.port?o:t);}}
  onPointerOut={e=>{const t=e.target as Element,r=e.relatedTarget;if(t.closest('[data-pill]')!==(r instanceof Element?r.closest('[data-pill]'):null))setTip(null);}}
  onFocus={e=>{const t=tipFor(e.target as Element);if(t)setTip(t);}} onBlur={()=>setTip(null)}
  onKeyDown={e=>{const el=e.target as Element;if((e.key!=='Enter'&&e.key!==' ')||e.repeat||!svgRef.current?.contains(el))return;
   const t=hit(el);if(t.kind==='canvas'||t.kind==='aggregate')return;e.preventDefault();e.stopPropagation();activate(t,{x:0,y:0},e.shiftKey);}}>
  <DiagramSvg interactive m={mv} g={g} layers={layers} vlan={vlan} selected={highlightId} selectedCables={selectedCables} cableIdOf={id=>diagramLinkCableId(id,board)} multi={visSel} lit={lit} fail={fail} packet={packet} viewBox={vbOf(cam)} width="100%" height="100%" title={title}/>
  <div className="dg-svgref" ref={el=>{svgRef.current=el?.parentElement?.querySelector('svg.diagram-svg')??null;}} hidden/>
  <CanvasScrollbars label="Logical diagram" bounds={{minX:g.bounds.x,maxX:g.bounds.x+g.bounds.w,minY:g.bounds.y,maxY:g.bounds.y+g.bounds.h}} viewX={scrollCam.x} viewY={scrollCam.y} viewW={base.w/scrollCam.zoom} viewH={base.h/scrollCam.zoom} rightInset={panel?272:0} onScrollTo={(x,y)=>{if(ptr.current||pinch.current)cancel();commitCamera({...cameraNow(),x,y});}}/>
  {panel?<aside className="dg-panel" aria-label="Diagram layers">
   <header><strong>Diagram</strong><button type="button" aria-label="Hide diagram options" onClick={()=>setPanel(false)}>×</button></header>
   <fieldset><legend>Addresses</legend>
    <label><span>Interface IPs</span><select aria-label="Interface IPs" value={layers.ips} onChange={e=>setLayers(l=>({...l,ips:e.target.value as DiagramLayers['ips']}))}><option value="host">Host part (.1)</option><option value="full">Full (10.1.1.1/24)</option><option value="off">Hidden</option></select></label>
    {toggles.map(([k,l])=><label key={k} className="dg-check"><input type="checkbox" checked={Boolean(layers[k])} onChange={e=>setLayers(x=>({...x,[k]:e.target.checked}))}/> {l}</label>)}
   </fieldset>
   <label className="dg-check"><input type="checkbox" checked={grp} onChange={e=>setGrouped(e.target.checked)}/> Group similar devices</label>
   {grp&&<p className="dg-hint">Grouped symbols show device counts and are read-only. Click a group to expand it.</p>}
   {!detail&&<p className="dg-hint">Zoom in for port names, trunk VLANs and host details.</p>}
   <label><span>Highlight VLAN</span><select aria-label="Highlight VLAN" value={vlan??''} onChange={e=>setVlan(e.target.value?Number(e.target.value):undefined)}><option value="">All VLANs</option>{m.vlans.map(v=><option key={v.vlan} value={v.vlan}>VLAN {v.vlan}{v.name?` ${v.name}`:''}</option>)}</select></label>
   <div className="dg-actions">
    <button type="button" onClick={()=>{if(Object.keys(board.diagramLayout??{}).length)onLayout(undefined,'Diagram auto-arranged (manual positions cleared).');else note('The diagram is already auto-arranged.');}}>Auto-arrange</button>
    <button type="button" onClick={fit}>Fit</button>
    <button type="button" aria-pressed={plan} onClick={()=>setPlan(p=>!p)}>IP plan</button>
    <button type="button" onClick={exportSvg}>Export SVG</button><button type="button" onClick={()=>void exportPng()}>Export PNG</button><button type="button" onClick={print}>Print</button>
   </div>
   <p className="dg-hint">Drag a device to move it. With a mouse, drag empty space to box-select. On touch, drag empty space to pan or pinch to zoom. Hand, Space or middle-drag also pans.</p>
  </aside>:<button type="button" className="dg-panel-pill" onClick={()=>setPanel(true)}>Diagram options</button>}
  {plan&&<section className="dg-plan" aria-label="IP plan">
   <header><strong>IP plan</strong><button type="button" aria-label="Close IP plan" onClick={()=>setPlan(false)}>×</button></header>
   <h4>VLANs</h4><table><thead><tr><th>VLAN</th><th>Name</th><th>Subnet</th><th>Gateway / VIP</th><th>Members</th></tr></thead><tbody>
    {m.vlans.map(v=>{const mem=m.links.flatMap(l=>[l.a,l.b].filter(e=>e.accessVlan===v.vlan||((e.mode==='trunk'||l.type==='trunk')&&(e.allowed??l.vlans??[]).includes(v.vlan))).map(e=>`${name(e.device)} ${e.portName}`));
     return <tr key={v.vlan}><td><i style={{background:vlanColor(v.vlan)}}/>{v.vlan}</td><td>{v.name??''}</td><td>{v.subnet??''}</td><td>{v.gateways.map(gw=>`${name(gw.device)} ${gw.ip}${gw.vip?` (VIP ${gw.vip})`:''}`).join('; ')}</td><td>{[...new Set(mem)].join(', ')}</td></tr>;})}
   </tbody></table>
   <h4>Routed links</h4><table><thead><tr><th>Subnet</th><th>End A</th><th>End B</th></tr></thead><tbody>
    {m.links.filter(l=>l.subnet).map(l=><tr key={l.id}><td>{l.subnet}</td><td>{name(l.a.device)} {l.a.portName} {l.a.ip??''}</td><td>{name(l.b.device)} {l.b.portName} {l.b.ip??''}</td></tr>)}
   </tbody></table>
   <h4>Trunks</h4><table><thead><tr><th>End A</th><th>End B</th><th>Allowed VLANs</th><th>Native</th></tr></thead><tbody>
    {m.links.filter(l=>l.type==='trunk').map(l=><tr key={l.id}><td>{name(l.a.device)} {l.a.portName}</td><td>{name(l.b.device)} {l.b.portName}</td><td>{(l.vlans??l.a.allowed??[]).join(',')||'all'}</td><td>{l.native??l.a.native??l.b.native??'—'}</td></tr>)}
   </tbody></table>
   <h4>Hosts</h4><table><thead><tr><th>Host</th><th>Address</th><th>Gateway</th><th>VLAN</th></tr></thead><tbody>
    {m.devices.filter(d=>d.host).map(d=><tr key={d.id}><td>{d.name}</td><td>{d.host!.mode==='dhcp'?'DHCP ':''}{d.host!.ip?`${d.host!.ip}/${d.host!.prefix??''}`:'—'}</td><td>{d.host!.gateway??''}</td><td>{d.host!.vlan??''}</td></tr>)}
   </tbody></table>
  </section>}
  {mq&&(()=>{const s=svgRef.current,hr=host.current?.getBoundingClientRect(),ctm=s?.getScreenCTM();if(!s||!hr||!ctm)return null;
   const P=({x,y}:Pt)=>({x:ctm.a*x+ctm.c*y+ctm.e-hr.left,y:ctm.b*x+ctm.d*y+ctm.f-hr.top}),a=P(mq.start),b=P(mq.end);
   return <div className={`dg-marquee ${mq.end.x>=mq.start.x?'mq-window':'mq-crossing'} mq-${mq.op}`} style={{left:Math.min(a.x,b.x),top:Math.min(a.y,b.y),width:Math.abs(b.x-a.x),height:Math.abs(b.y-a.y)}}/>;})()}
  {tip&&!drag&&detail&&tool!=='pan'&&(()=>{const d=at(board,tip.device);if(!d||!ports(d).includes(tip.port))return null;const h=host.current;return <div className="dg-tip-layer"><PortCardTip board={board} device={d} port={tip.port} rt={rt} anchor={tip.rect} bounds={{w:h?.clientWidth??1000,h:h?.clientHeight??700}}/></div>;})()}
  {!m.devices.length&&<div className="dg-empty">Add devices from the tray to start the diagram.</div>}
 </div>;
}
