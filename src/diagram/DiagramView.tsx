/* v39 Diagram view: the interactive host for the logical diagram — the map camera's maths (cursor-anchored wheel / pinch
   zoom, drag-to-pan, one commit per gesture), device drag (saved to board.diagramLayout), click → select + Configure,
   a layers / VLAN filter panel, the IP plan table and SVG / PNG / print export. */
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type PointerEvent as RPointerEvent} from 'react';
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
import './diagram.css';

const LAYERS_KEY='atlas.diagram.layers';
const loadLayers=():DiagramLayers=>{try{return {...DEFAULT_LAYERS,...JSON.parse(localStorage.getItem(LAYERS_KEY)??'{}')};}catch{return DEFAULT_LAYERS;}};

export function DiagramView({tool='select',multi=[],onMulti,selectedCables=[],onCable,fail,board,rt,selected,lit,packet,onSelect,onPort,onLayout,note,title}:{/** v42: Select (box-select, group move) or Hand (pan only) */tool?:'select'|'pan';/** selected device ids (shared with the map) */multi?:string[];onMulti?:(ids:string[])=>void;/** selected board cable ids */selectedCables?:string[];onCable?:(cableId:string,shift:boolean)=>void;/** v41: cables on a checked path that fail (drawn red) */fail?:string[];board:Board;rt?:NetRuntime;selected?:string;lit?:string[];packet?:{cable:string;from:string;n:number};
 onSelect:(id:string)=>void;onPort:(device:string,port:string)=>void;onLayout:(next:Record<string,Pt>|undefined,msg:string)=>void;note:(m:string)=>void;title?:string}){
 const m:RModel=useMemo(()=>{try{return buildModel(board,rt);}catch(e){note(`Diagram: ${(e as Error).message}`);return {devices:[],links:[],tiers:[],vlans:[]};}},[board]); // eslint-disable-line react-hooks/exhaustive-deps
 const [layers,setLayersRaw]=useState<DiagramLayers>(loadLayers),[vlan,setVlan]=useState<number|undefined>(undefined),[plan,setPlan]=useState(false),[panel,setPanel]=useState(()=>typeof window==='undefined'||window.innerWidth>600); /* phones: options start closed (a button opens them as a bottom sheet) */
 const setLayers=(f:(l:DiagramLayers)=>DiagramLayers)=>setLayersRaw(l=>{const n=f(l);try{localStorage.setItem(LAYERS_KEY,JSON.stringify(n));}catch{/* private mode */}return n;});
 /* v39 QA: large builds fold identical devices into grouped nodes ("9 × compute tray") — on by default above 40 devices */
 const [grouped,setGrouped]=useState<boolean|undefined>(undefined),big=m.devices.length>40,grp=grouped??big;
 const mv:RModel=useMemo(()=>grp?groupSimilar(m):m,[m,grp]);
 const auto=useMemo(()=>{const by=new Map(mv.devices.map(d=>[d.id,d])),nm=(id:string)=>by.get(id)?.name??id;return autoLayout({devices:mv.devices as never,links:mv.links as never,tiers:mv.tiers},id=>{const d=by.get(id);return d?footprint(d,layers,nm):0;});},[mv,layers]);
 const [drag,setDrag]=useState<{ids:string[];dx:number;dy:number}|null>(null),[mq,setMq]=useState<{x0:number;y0:number;x1:number;y1:number;op:'replace'|'add'|'sub'}|null>(null);
 const pos=useMemo(()=>{const p=placed(auto,board.diagramLayout);if(drag)for(const id of drag.ids){const q=p.get(id);if(q)p.set(id,{x:Math.round((q.x+drag.dx)/10)*10,y:Math.round((q.y+drag.dy)/10)*10});}return p;},[auto,board.diagramLayout,drag]);
 // level of detail: below ~0.5 screen px per diagram unit the port pills / trunk lists / host lines would be unreadable
 const [detail,setDetail]=useState(true);
 const g=useMemo(()=>geometry(mv,pos,layers,vlan,detail),[mv,pos,layers,vlan,detail]);
 // camera: base box = the diagram's bounds at fit; viewBox = x y baseW/zoom baseH/zoom
 const host=useRef<HTMLDivElement>(null),svgRef=useRef<SVGSVGElement|null>(null),[size,setSize]=useState({w:1000,h:700});
 const [base,setBase]=useState<{w:number;h:number}>({w:g.bounds.w,h:g.bounds.h}),[cam,setCam]=useState<Cam>({x:g.bounds.x,y:g.bounds.y,zoom:1});
 const live=useRef<Cam|null>(null),settle=useRef(0);
 const box=():Box=>({W:size.w,H:size.h,baseW:base.w,baseH:base.h});
 const vbOf=(c:Cam)=>`${c.x} ${c.y} ${base.w/c.zoom} ${base.h/c.zoom}`;
 const fit=()=>{setBase({w:g.bounds.w,h:g.bounds.h});setCam({x:g.bounds.x,y:g.bounds.y,zoom:1});};
 useEffect(()=>{const k=Math.min(size.w/(base.w/cam.zoom),size.h/(base.h/cam.zoom));setDetail(k>=.5);},[cam,base,size]);
 const devKey=useMemo(()=>mv.devices.map(d=>d.id).join('|'),[mv]);
 useEffect(()=>{fit();},[devKey]); // eslint-disable-line react-hooks/exhaustive-deps
 useLayoutEffect(()=>{const el=host.current?.querySelector<SVGSVGElement>('svg.diagram-svg');if(!el)return;const ro=new ResizeObserver(()=>setSize({w:el.clientWidth,h:el.clientHeight}));ro.observe(el);setSize({w:el.clientWidth,h:el.clientHeight});return()=>ro.disconnect();},[]);
 const paint=(c:Cam)=>{live.current=c;svgRef.current?.setAttribute('viewBox',vbOf(c));window.clearTimeout(settle.current);settle.current=window.setTimeout(()=>{if(live.current){setCam(live.current);live.current=null;}},220);};
 useEffect(()=>{const el=host.current;if(!el)return;const W=(e:WheelEvent)=>{e.preventDefault();const r=el.getBoundingClientRect(),it=wheelIntent(e,innerHeight),c=live.current??cam;
   paint(it.kind==='zoom'?zoomAt(c,box(),it.f,e.clientX-r.left,e.clientY-r.top,.2,8):panBy(c,box(),it.dx,it.dy));};
  el.addEventListener('wheel',W,{passive:false});return()=>el.removeEventListener('wheel',W);});
 // browser print (Ctrl+P): the stylesheet prints only the diagram; show all of it for the page, then restore the view
 useEffect(()=>{const before=()=>{svgRef.current?.setAttribute('viewBox',`${g.bounds.x} ${g.bounds.y} ${g.bounds.w} ${g.bounds.h}`);},after=()=>{svgRef.current?.setAttribute('viewBox',vbOf(live.current??cam));};
  window.addEventListener('beforeprint',before);window.addEventListener('afterprint',after);return()=>{window.removeEventListener('beforeprint',before);window.removeEventListener('afterprint',after);};});
 const toDiagram=(cx:number,cy:number):Pt=>{const s=svgRef.current;if(!s)return {x:0,y:0};const p=s.createSVGPoint();p.x=cx;p.y=cy;const q=p.matrixTransform(s.getScreenCTM()!.inverse());return {x:q.x,y:q.y};};
 /* v40: hovering (or keyboard-focusing) a port pill shows the port card beside it — never over it; P pins, Esc closes */
 const [tip,setTip]=useState<{device:string;port:string;rect:{x:number;y:number;w:number;h:number}}|null>(null);
 const tipFor=(el:Element|null)=>{const g=el?.closest('[data-pill]');const v=g?.getAttribute('data-pill');const h=host.current;if(!g||!v||!h)return null;const i=v.indexOf(':'),device=v.slice(0,i),port=v.slice(i+1);if(!port)return null;const r=g.getBoundingClientRect(),hr=h.getBoundingClientRect();return {device,port,rect:{x:r.left-hr.left,y:r.top-hr.top,w:r.width,h:r.height}};};
 useEffect(()=>{const h=host.current;if(!h)return;const over=(e:Event)=>{if(ptr.current?.moved)return;const t=tipFor(e.target as Element);setTip(o=>t?(o&&o.device===t.device&&o.port===t.port?o:t):o&&!(e.target as Element).closest?.('[data-pill]')?null:o);};
  const out=(e:PointerEvent)=>{if(!(e.relatedTarget as Element|null)?.closest?.('[data-pill]'))setTip(null);};const fin=(e:FocusEvent)=>{const t=tipFor(e.target as Element);if(t)setTip(t);};const fout=()=>setTip(null);
  const key=(e:KeyboardEvent)=>{const g=(e.target as Element).closest?.('[data-pill]');if(e.key==='Escape'){setTip(null);return;}if(!g||(e.key!=='Enter'&&e.key!==' '))return;e.preventDefault();const v=g.getAttribute('data-pill')!,i=v.indexOf(':');onPort(v.slice(0,i),v.slice(i+1));};
  h.addEventListener('pointerover',over);h.addEventListener('pointerout',out);h.addEventListener('focusin',fin);h.addEventListener('focusout',fout);h.addEventListener('keydown',key);
  return()=>{h.removeEventListener('pointerover',over);h.removeEventListener('pointerout',out);h.removeEventListener('focusin',fin);h.removeEventListener('focusout',fout);h.removeEventListener('keydown',key);};});
 /* v42: Select = click selects, drag on empty space box-selects (→ fully inside, ← touching; Shift adds, Alt/Ctrl
    removes), dragging a selected device moves the whole selection; Hand (or Space, or touch) = drag pans, nothing moves */
 const ptr=useRef<{kind:'pan'|'dev'|'box';id?:string;cid?:string;ids?:string[];sx:number;sy:number;c0:Cam;q0?:Pt;moved:boolean;op?:'replace'|'add'|'sub'}|null>(null);
 const expand=(ids:string[])=>ids.flatMap(id=>mv.devices.find(d=>d.id===id)?.members??[id]);
 const selSet=new Set(multi);const visSel=mv.devices.filter(d=>(d.members??[d.id]).some(m=>selSet.has(m))).map(d=>d.id);
 const down=(e:RPointerEvent<HTMLDivElement>)=>{if(e.button!==0||(e.target as Element).closest('.dg-panel,.dg-plan,.dg-panel-pill,.dg-selbar,.atlas-cscroll'))return;const t=e.target as Element,dv=t.closest('[data-dev]')?.getAttribute('data-dev')??undefined,cid=t.closest('[data-cable-id]')?.getAttribute('data-cable-id')??undefined;
  const c0=live.current??cam,panning=tool==='pan'||e.pointerType==='touch';
  if(panning)ptr.current={kind:'pan',id:dv,sx:e.clientX,sy:e.clientY,c0,moved:false};
  else if(dv){const q=toDiagram(e.clientX,e.clientY);const ids=visSel.includes(dv)?visSel:[dv];ptr.current={kind:'dev',id:dv,ids,sx:e.clientX,sy:e.clientY,c0,q0:q,moved:false};}
  else{const q=toDiagram(e.clientX,e.clientY);const op=e.shiftKey?'add' as const:(e.altKey||e.ctrlKey||e.metaKey)?'sub' as const:'replace' as const;ptr.current={kind:'box',cid,sx:e.clientX,sy:e.clientY,c0,q0:q,moved:false,op};}
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);};
 const move=(e:RPointerEvent<HTMLDivElement>)=>{const s=ptr.current;if(!s)return;if(!s.moved&&Math.hypot(e.clientX-s.sx,e.clientY-s.sy)<4)return;s.moved=true;
  if(s.kind==='pan'){paint(panBy(s.c0,box(),-(e.clientX-s.sx),-(e.clientY-s.sy)));return;}
  const q=toDiagram(e.clientX,e.clientY);
  if(s.kind==='box'){setMq({x0:s.q0!.x,y0:s.q0!.y,x1:q.x,y1:q.y,op:s.op!});return;}
  setDrag({ids:s.ids!,dx:q.x-s.q0!.x,dy:q.y-s.q0!.y});};
 const up=(e:RPointerEvent<HTMLDivElement>)=>{const s=ptr.current;ptr.current=null;if(!s)return;
  if(s.kind==='box'){setMq(null);if(!s.moved){if(s.cid&&onCable){onCable(s.cid,e.shiftKey);return;}if(s.op==='replace')onMulti?.([]);return;}const q=toDiagram(e.clientX,e.clientY),fully=q.x>=s.q0!.x,x0=Math.min(q.x,s.q0!.x),x1=Math.max(q.x,s.q0!.x),y0=Math.min(q.y,s.q0!.y),y1=Math.max(q.y,s.q0!.y);
   const hit=mv.devices.filter(d=>{const p=pos.get(d.id);if(!p)return false;const bx=SYMBOL_BOX[d.icon]??{w:22,h:22};return fully?p.x-bx.w>=x0&&p.x+bx.w<=x1&&p.y-bx.h>=y0&&p.y+bx.h<=y1:!(p.x+bx.w<x0||p.x-bx.w>x1||p.y+bx.h<y0||p.y-bx.h>y1);}).map(d=>d.id);
   const ids=expand(hit),next=s.op==='add'?[...new Set([...multi,...ids])]:s.op==='sub'?multi.filter(x=>!ids.includes(x)):ids;onMulti?.(next);return;}
  if(!s.moved){const t=e.target as Element,pill=t.closest('[data-pill]')?.getAttribute('data-pill');if(pill&&s.kind!=='pan'){const i=pill.indexOf(':'),dv0=pill.slice(0,i),pt=pill.slice(i+1);if(pt)onPort(dv0,pt);else{const gd=mv.devices.find(d=>d.id===dv0);onSelect(gd?.members?.[0]??dv0);}return;}
   if(s.kind==='pan')return; /* Hand never selects */
   if(e.shiftKey&&s.id){const ids=expand([s.id]);onMulti?.(ids.every(x=>multi.includes(x))?multi.filter(x=>!ids.includes(x)):[...new Set([...multi,...ids])]);return;}
   if(s.id?.startsWith('grp:')){const gd=mv.devices.find(d=>d.id===s.id);if(gd?.members?.[0])onSelect(gd.members[0]);return;}if(s.kind==='dev'&&s.id){onMulti?.([]);onSelect(s.id);return;}return;}
  if(s.kind==='dev'&&drag){const nx={...(board.diagramLayout??{})};for(const id of drag.ids){const q=pos.get(id);if(q&&!id.startsWith('grp:'))nx[id]={x:q.x,y:q.y};}setDrag(null);
   onLayout(nx,drag.ids.length>1?`Moved ${drag.ids.length} devices on the diagram.`:`Moved ${mv.devices.find(d=>d.id===drag.ids[0])?.name??'device'} on the diagram.`);}};
 // exports always draw the whole diagram at full detail (offscreen), whatever the current zoom / LOD shows
 const fullSvg=()=>renderDiagramSvg(board,{rt,layers,title,group:grp})??'';
 const slug=(title??'network-diagram').replace(/[^\w-]+/g,'-').toLowerCase();
 const exportSvg=()=>{const s=fullSvg();if(s){download(`${slug}.svg`,s,'image/svg+xml');note('Diagram exported as SVG.');}};
 const exportPng=async()=>{try{const b=await svgToPng(fullSvg(),2);download(`${slug}.png`,b);note('Diagram exported as PNG (2×).');}catch(e){note((e as Error).message);}};
 const print=()=>{const w=window.open('','_blank');if(!w){note('The browser blocked the print window — allow pop-ups, or export SVG / PNG.');return;}w.document.write(`<!doctype html><title>${title??'Network diagram'}</title><style>@page{size:landscape;margin:10mm}body{margin:0}svg{width:100%;height:auto}</style>${fullSvg().replace(/^<\?xml[^>]*>/,'')}`);w.document.close();w.focus();w.print();};
 const toggles:[keyof DiagramLayers,string][]=[['ports','Port names'],['subnets','Subnets'],['vlans','VLANs'],['svis','SVIs & VIPs'],['hosts','Host addresses'],['loopbacks','Loopbacks'],['roles','Roles (NAT, HSRP, OSPF…)'],['legend','VLAN legend']];
 const name=(id:string)=>m.devices.find(d=>d.id===id)?.name??id;
 return <div ref={host} className={`dg-host${panel?' panel-open':''}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={()=>{ptr.current=null;setDrag(null);}}>
  <DiagramSvg m={mv} g={g} layers={layers} vlan={vlan} selected={selected} selectedCables={selectedCables} cableIdOf={id=>diagramLinkCableId(id,board)} multi={visSel} lit={lit} fail={fail} packet={packet} viewBox={vbOf(cam)} width="100%" height="100%" title={title}/>
  <div className="dg-svgref" ref={el=>{svgRef.current=el?.parentElement?.querySelector('svg.diagram-svg') as SVGSVGElement|null;}} hidden/>
  <CanvasScrollbars label="Logical diagram" bounds={{minX:g.bounds.x,maxX:g.bounds.x+g.bounds.w,minY:g.bounds.y,maxY:g.bounds.y+g.bounds.h}} viewX={(live.current??cam).x} viewY={(live.current??cam).y} viewW={base.w/(live.current??cam).zoom} viewH={base.h/(live.current??cam).zoom} rightInset={panel?272:0} onScrollTo={(x,y)=>{window.clearTimeout(settle.current);const cur=live.current??cam;const next={...cur,x:Number(x.toFixed(1)),y:Number(y.toFixed(1))};live.current=null;svgRef.current?.setAttribute('viewBox',vbOf(next));setCam(next);}}/>
  {panel?<aside className="dg-panel" aria-label="Diagram layers">
   <header><strong>Diagram</strong><button type="button" aria-label="Hide diagram options" onClick={()=>setPanel(false)}>×</button></header>
   <fieldset><legend>Addresses</legend>
    <label><span>Interface IPs</span><select aria-label="Interface IPs" value={layers.ips} onChange={e=>setLayers(l=>({...l,ips:e.target.value as DiagramLayers['ips']}))}><option value="host">Host part (.1)</option><option value="full">Full (10.1.1.1/24)</option><option value="off">Hidden</option></select></label>
    {toggles.map(([k,l])=><label key={k} className="dg-check"><input type="checkbox" checked={Boolean(layers[k])} onChange={e=>setLayers(x=>({...x,[k]:e.target.checked}))}/> {l}</label>)}
   </fieldset>
   {(big||grouped!==undefined)&&<label className="dg-check"><input type="checkbox" checked={grp} onChange={e=>setGrouped(e.target.checked)}/> Group similar devices</label>}
   {!detail&&<p className="dg-hint">Zoom in for port names, trunk VLANs and host details.</p>}
   <label><span>Highlight VLAN</span><select aria-label="Highlight VLAN" value={vlan??''} onChange={e=>setVlan(e.target.value?Number(e.target.value):undefined)}><option value="">All VLANs</option>{m.vlans.map(v=><option key={v.vlan} value={v.vlan}>VLAN {v.vlan}{v.name?` ${v.name}`:''}</option>)}</select></label>
   <div className="dg-actions">
    <button type="button" onClick={()=>{onLayout(undefined,'Diagram auto-arranged (manual positions cleared).');setTimeout(fit,50);}}>Auto-arrange</button>
    <button type="button" onClick={fit}>Fit</button>
    <button type="button" aria-pressed={plan} onClick={()=>setPlan(p=>!p)}>IP plan</button>
    <button type="button" onClick={exportSvg}>Export SVG</button><button type="button" onClick={()=>void exportPng()}>Export PNG</button><button type="button" onClick={print}>Print</button>
   </div>
   <p className="dg-hint">Select (V): drag on empty space to box-select, drag a device (or the selection) to arrange · Hand (H) or Space: drag to pan · wheel / pinch to zoom · click a device or port to configure it.</p>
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
  {mq&&(()=>{const s=svgRef.current,hr=host.current?.getBoundingClientRect();if(!s||!hr)return null;const m=s.getScreenCTM();if(!m)return null;const P=(x:number,y:number)=>{const q=s.createSVGPoint();q.x=x;q.y=y;const r=q.matrixTransform(m);return {x:r.x-hr.left,y:r.y-hr.top};};const a=P(mq.x0,mq.y0),b=P(mq.x1,mq.y1);
   return <div className={`dg-marquee ${mq.x1>=mq.x0?'mq-window':'mq-crossing'} mq-${mq.op}`} style={{left:Math.min(a.x,b.x),top:Math.min(a.y,b.y),width:Math.abs(b.x-a.x),height:Math.abs(b.y-a.y)}}/>;})()}
  {tip&&!drag&&(()=>{const d=at(board,tip.device);if(!d||!ports(d).includes(tip.port))return null;const h=host.current;return <div className="dg-tip-layer"><PortCardTip board={board} device={d} port={tip.port} rt={rt} anchor={tip.rect} bounds={{w:h?.clientWidth??1000,h:h?.clientHeight??700}}/></div>;})()}
  {!m.devices.length&&<div className="dg-empty">Add devices and cables on the 2D map — the diagram draws itself from them.</div>}
 </div>;
}
