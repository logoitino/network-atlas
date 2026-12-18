/* v38: panel chrome for the workspace layout — a grip header (drag to move, snap zones while dragging, double-click
   to re-dock), border / corner resize handles, a panel menu (dock left/right/top/bottom, float, collapse, keyboard
   move / resize, reset) and the snap overlay. Live drags write straight to the DOM; the layout commits once on drop. */
import {useEffect,useRef,useState,useSyncExternalStore,type ReactNode,type PointerEvent as RPointerEvent,type KeyboardEvent as RKeyboardEvent} from 'react';
import {PANEL_EDGES,PANEL_TITLE,clampFloat,dockPanel,floatLimits,floatPanel,resizeDocked,sizeLimits,snapTarget,type Edge,type PanelId,type Rect,type WorkspaceLayout} from './workspaceLayout';

/* ── drag state shared with the snap overlay (no Builder re-render while dragging) ── */
type DragView={id:PanelId;snap:Edge|null}|null;
let dragView:DragView=null;const subs=new Set<()=>void>();
const setDragView=(v:DragView)=>{dragView=v;subs.forEach(f=>f());};
const useDragView=()=>useSyncExternalStore(f=>{subs.add(f);return()=>{subs.delete(f);};},()=>dragView,()=>null);

export type LayoutApi={layout:WorkspaceLayout;set:(f:(l:WorkspaceLayout)=>WorkspaceLayout)=>void;reset:()=>void;
 /** the floating layer: the workspace below the header (positions are relative to it) */layer:()=>HTMLElement|null;
 /** default edge a double-click re-docks the panel to */home:Record<PanelId,Edge>};

const EDGE_LABEL:Record<Edge,string>={left:'left',right:'right',top:'top',bottom:'bottom'};
const boxOf=(api:LayoutApi)=>{const r=api.layer()?.getBoundingClientRect();return r?{l:r.left,t:r.top,w:r.width,h:r.height}:{l:0,t:0,w:innerWidth,h:innerHeight};};

/** Snap zones drawn over the workspace while a panel is dragged; the zone under the pointer lights up. */
export function SnapOverlay(){
 const v=useDragView();if(!v)return null;
 return <div className="ws-snap" aria-hidden="true">{PANEL_EDGES[v.id].map(e=><div key={e} className={`ws-snap-zone z-${e}${v.snap===e?' on':''}`}><span>Dock {EDGE_LABEL[e]}</span></div>)}
  {!v.snap&&<div className="ws-snap-float">Release to float</div>}</div>;
}

/** Drag a panel by its grip: a docked panel tears off into a floating window under the pointer; dropping near an
    allowed edge docks it there, anywhere else leaves it floating. */
export function useGripDrag(api:LayoutApi,id:PanelId,panel:()=>HTMLElement|null){
 return (e:RPointerEvent<HTMLElement>)=>{
  if(e.button!==0||(e.target as HTMLElement).closest('button,input,select,a,[role=menu]'))return;
  const el=panel();if(!el)return;e.preventDefault();
  const box=boxOf(api),r0=el.getBoundingClientRect(),p=api.layout[id];
  // the floating size: the remembered float rect, or the docked panel's current size when that is sensible
  const [mw,mh]=floatLimits(id),fw=p.mode==='float'?r0.width:Math.max(mw,Math.min(p.float.w,box.w*.7)),fh=p.mode==='float'?r0.height:Math.max(mh,Math.min(p.float.h,box.h*.8));
  const grabX=p.mode==='float'?e.clientX-r0.left:Math.min(fw-40,Math.max(40,(e.clientX-r0.left)*(fw/Math.max(1,r0.width)))),grabY=p.mode==='float'?e.clientY-r0.top:16;
  const sx=e.clientX,sy=e.clientY;let moved=false,last:Rect={x:r0.left-box.l,y:r0.top-box.t,w:fw,h:fh},snap:Edge|null=null;
  const ghost=document.createElement('div');ghost.className='ws-ghost';
  const move=(ev:PointerEvent)=>{if(!moved&&Math.hypot(ev.clientX-sx,ev.clientY-sy)<5)return;
   if(!moved){moved=true;api.layer()?.appendChild(ghost);document.body.classList.add('ws-dragging');}
   last=clampFloat(id,{x:ev.clientX-box.l-grabX,y:ev.clientY-box.t-grabY,w:fw,h:fh},box);
   snap=snapTarget(id,ev.clientX-box.l,ev.clientY-box.t,box);
   Object.assign(ghost.style,{left:last.x+'px',top:last.y+'px',width:last.w+'px',height:last.h+'px'});ghost.classList.toggle('snapping',Boolean(snap));
   if(!dragView||dragView.snap!==snap)setDragView({id,snap});};
  const up=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);
   ghost.remove();document.body.classList.remove('ws-dragging');setDragView(null);if(!moved)return;
   api.set(l=>snap?dockPanel(l,id,snap):floatPanel(l,id,last));};
  window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);
 };
}

type Handle='n'|'s'|'e'|'w'|'ne'|'nw'|'se'|'sw';
/** Resize handles: one on the inner border of a docked panel, all edges and corners of a floating window. */
export function ResizeHandles({api,id,panel}:{api:LayoutApi;id:PanelId;panel:()=>HTMLElement|null}){
 const p=api.layout[id];
 if(id==='rail'||p.collapsed||p.maximized)return null;
 const inner:Record<Edge,Handle>={left:'e',right:'w',top:'s',bottom:'n'};
 const hs:Handle[]=p.mode==='dock'?[inner[p.edge]]:['n','s','e','w','ne','nw','se','sw'];
 const down=(h:Handle)=>(e:RPointerEvent<HTMLElement>)=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();const el=panel();if(!el)return;
  const box=boxOf(api),r0=el.getBoundingClientRect(),sx=e.clientX,sy=e.clientY,cur=api.layout[id];let rect:Rect={x:r0.left-box.l,y:r0.top-box.t,w:r0.width,h:r0.height},size=cur.size;
  const host=el.closest<HTMLElement>('.lab-stage');document.body.classList.add('ws-resizing');
  const move=(ev:PointerEvent)=>{const dx=ev.clientX-sx,dy=ev.clientY-sy;
   if(cur.mode==='dock'){const [lo,hi]=sizeLimits(id,cur.edge),d=h==='e'?dx:h==='w'?-dx:h==='s'?dy:-dy;size=Math.max(lo,Math.min(hi,cur.size+d));host?.style.setProperty(id==='tray'?'--ws-tray':'--ws-insp',size+'px');return;}
   const [mw,mh]=floatLimits(id);let {x,y,w,h:hh}={x:r0.left-box.l,y:r0.top-box.t,w:r0.width,h:r0.height};
   if(h.includes('e'))w=Math.max(mw,w+dx);if(h.includes('s'))hh=Math.max(mh,hh+dy);
   if(h.includes('w')){const nw=Math.max(mw,w-dx);x+=w-nw;w=nw;}if(h.includes('n')){const nh=Math.max(mh,hh-dy);y+=hh-nh;hh=nh;}
   rect=clampFloat(id,{x,y,w,h:hh},box);Object.assign(el.style,{left:rect.x+'px',top:rect.y+'px',width:rect.w+'px',height:rect.h+'px'});};
  const up=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);document.body.classList.remove('ws-resizing');
   if(cur.mode==='dock')api.set(l=>resizeDocked(l,id,size));else api.set(l=>({...l,[id]:{...l[id],float:rect}}));};
  window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);};
 return <>{hs.map(h=><span key={h} className={`ws-resize h-${h}`} aria-hidden="true" onPointerDown={down(h)}/>)}</>;
}

/** The panel's own menu: dock to each allowed edge, float, collapse, keyboard move / resize, reset. */
function PanelMenu({api,id,onKeyMode,close}:{api:LayoutApi;id:PanelId;onKeyMode:(m:'move'|'resize')=>void;close:()=>void}){
 const p=api.layout[id],ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{ref.current?.querySelector<HTMLButtonElement>('button')?.focus();const off=(e:PointerEvent)=>{if(!ref.current?.contains(e.target as Node))close();};window.addEventListener('pointerdown',off,true);return()=>window.removeEventListener('pointerdown',off,true);},[close]);
 const item=(label:string,run:()=>void,checked?:boolean)=><button type="button" role="menuitemradio" aria-checked={checked??false} key={label} onClick={()=>{run();close();}}>{label}</button>;
 const keys=(e:RKeyboardEvent)=>{const bs=[...(ref.current?.querySelectorAll<HTMLButtonElement>('button')??[])],i=bs.indexOf(document.activeElement as HTMLButtonElement);
  if(e.key==='ArrowDown'){e.preventDefault();bs[(i+1)%bs.length]?.focus();}else if(e.key==='ArrowUp'){e.preventDefault();bs[(i-1+bs.length)%bs.length]?.focus();}else if(e.key==='Escape'){e.preventDefault();close();}};
 return <div ref={ref} className="ws-menu" role="menu" aria-label={`${PANEL_TITLE[id]} layout`} onKeyDown={keys}>
  {PANEL_EDGES[id].map(e=>item(`Dock ${EDGE_LABEL[e]}`,()=>api.set(l=>dockPanel(l,id,e)),p.mode==='dock'&&p.edge===e&&!p.maximized))}
  {item('Float',()=>api.set(l=>floatPanel(l,id)),p.mode==='float'&&!p.maximized)}
  {id==='inspector'&&item(p.maximized?'Restore size':'Maximize',()=>api.set(l=>({...l,inspector:{...l.inspector,maximized:!l.inspector.maximized,collapsed:false}})),Boolean(p.maximized))}
  <span className="ws-menu-sep" role="separator"/>
  {item('Move with arrow keys',()=>onKeyMode('move'))}
  {id!=='rail'&&item('Resize with arrow keys',()=>onKeyMode('resize'))}
  <span className="ws-menu-sep" role="separator"/>
  {item('Reset workspace layout',api.reset)}
 </div>;
}

/** Grip header for a dockable panel: drag to move (snap zones), double-click to re-dock home, ⋯ for the layout menu,
    and a keyboard mode (from the menu) where arrows move or resize the panel and Enter / Esc finish. */
export function PanelGrip({api,id,panel,title,children,compact,collapse}:{api:LayoutApi;id:PanelId;panel:()=>HTMLElement|null;title?:ReactNode;children?:ReactNode;compact?:boolean;
 /** collapse control (the tray maps it to its own open state); omitted = no collapse button */collapse?:{collapsed:boolean;toggle:()=>void}}){
 const [menu,setMenu]=useState(false),[keyMode,setKeyMode]=useState<'move'|'resize'|null>(null),grip=useRef<HTMLDivElement>(null);
 const drag=useGripDrag(api,id,panel),p=api.layout[id];
 useEffect(()=>{if(keyMode)grip.current?.focus();},[keyMode]);
 const onKey=(e:RKeyboardEvent<HTMLDivElement>)=>{
  if(e.target!==e.currentTarget&&(e.target as HTMLElement).closest('button'))return; /* a chip or button in the grip keeps Enter / Space */
  if(!keyMode){if(e.key==='Enter'||e.key===' '||(e.key==='F10'&&e.shiftKey)||e.key==='ContextMenu'){e.preventDefault();setMenu(true);}return;}
  const step=e.shiftKey?40:10,ax:Record<string,[number,number]>={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]};
  if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();setKeyMode(null);return;}
  const a=ax[e.key];if(!a)return;e.preventDefault();const box=boxOf(api);
  if(keyMode==='move'){api.set(l=>{const q=l[id];const el=panel()?.getBoundingClientRect();const base=q.mode==='float'?q.float:{x:(el?.left??0)-box.l,y:(el?.top??0)-box.t,w:q.float.w,h:q.float.h};return floatPanel(l,id,clampFloat(id,{...base,x:base.x+a[0],y:base.y+a[1]},box));});}
  else api.set(l=>{const q=l[id];if(q.mode==='dock'){const sign=q.edge==='right'||q.edge==='bottom'?-1:1,d=(q.edge==='left'||q.edge==='right'?a[0]:a[1])*sign;return resizeDocked(l,id,q.size+d);}
   return {...l,[id]:{...q,float:clampFloat(id,{...q.float,w:q.float.w+a[0],h:q.float.h+a[1]},box)}};});
 };
 return <div ref={grip} className={`ws-grip${keyMode?' key-'+keyMode:''}${compact?' compact':''}`} role="toolbar" tabIndex={0}
  aria-label={`${PANEL_TITLE[id]}: drag to move${keyMode?` — ${keyMode==='move'?'arrow keys move':'arrow keys resize'}, Enter to finish`:', Enter for layout options'}`}
  title={keyMode?'Arrow keys (Shift = larger steps) · Enter or Esc to finish':'Drag to move or dock · double-click to dock back'}
  onPointerDown={drag} onKeyDown={onKey} onDoubleClick={e=>{if((e.target as HTMLElement).closest('button,input,select'))return;api.set(l=>dockPanel({...l,[id]:{...l[id],collapsed:false}},id,api.home[id]));}}>
  <span className="ws-grip-dots" aria-hidden="true"/>
  {title&&!compact&&<span className="ws-grip-title">{title}</span>}
  {keyMode&&!compact&&<span className="ws-key-hint">{keyMode==='move'?'Move':'Resize'}: arrows · Enter to finish</span>}
  {children}
  <button type="button" className="ws-btn ws-menu-btn" aria-haspopup="menu" aria-expanded={menu} aria-label={`${PANEL_TITLE[id]} layout options`} title="Dock, float, collapse, move, resize" onClick={()=>setMenu(m=>!m)}>⋯</button>
  {/* pin = docked; unpin tears the panel off as a floating window */}
  <button type="button" className={`ws-btn ws-pin${p.mode==='dock'&&!p.maximized?' on':''}`} aria-pressed={p.mode==='dock'&&!p.maximized} aria-label={p.mode==='dock'&&!p.maximized?`Unpin ${PANEL_TITLE[id].toLowerCase()} (float)`:`Pin ${PANEL_TITLE[id].toLowerCase()} (dock ${api.home[id]})`} title={p.mode==='dock'&&!p.maximized?'Unpin: float as a window':`Pin: dock ${api.home[id]}`} onClick={()=>api.set(l=>l[id].mode==='dock'&&!l[id].maximized?floatPanel(l,id):dockPanel(l,id,l[id].mode==='dock'?l[id].edge:api.home[id]))}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 2h4l-.5 4 2.5 2.5H4L6.5 6zM8 8.5V14"/></svg></button>
  {collapse&&!compact&&<button type="button" className="ws-btn" aria-expanded={!collapse.collapsed} aria-label={collapse.collapsed?`Expand ${PANEL_TITLE[id].toLowerCase()}`:`Collapse ${PANEL_TITLE[id].toLowerCase()}`} title={collapse.collapsed?'Expand':'Collapse'} onClick={collapse.toggle}>{collapse.collapsed?'▸':'▾'}</button>}
  {menu&&<PanelMenu api={api} id={id} onKeyMode={m=>{setKeyMode(m);}} close={()=>{setMenu(false);}}/>}
 </div>;
}
