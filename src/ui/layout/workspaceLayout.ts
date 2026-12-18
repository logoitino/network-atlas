/* v38: workspace layout — the device tray, the tool rail and the configure window (inspector) are panels the learner
   can dock to an edge or float, resize and collapse. Pure state + persistence; the React chrome lives in PanelChrome.tsx.
   Desktop only: on a phone (≤ 600 px) every panel keeps its bottom-sheet / strip layout and this state is ignored. */

export type Edge='left'|'right'|'top'|'bottom';
export type PanelId='tray'|'rail'|'inspector';
export type Rect={x:number;y:number;w:number;h:number};
export type PanelState={
 /** docked to an edge, or a floating window */mode:'dock'|'float';
 edge:Edge;
 /** docked thickness in px (height for top/bottom, width for left/right) */size:number;
 /** floating window rect, relative to the workspace (below the header) */float:Rect;
 collapsed:boolean;
 /** inspector only: fills the workspace */maximized?:boolean;
};
export type WorkspaceLayout={v:1|2;
 /** the learner moved, floated or resized the tray; until then its place follows the window width */trayPlaced?:boolean;tray:PanelState;rail:PanelState;inspector:PanelState;
 /** inspector floating rect remembered per workspace view (network map vs data center) */inspectorFloat?:Partial<Record<'network'|'dc',Rect>>};

export const LAYOUT_KEY='atlas.layout.v1';
/** Allowed edges per panel: the inspector lives beside the map (left/right), the tray and rail on any edge. */
export const PANEL_EDGES:Record<PanelId,Edge[]>={tray:['left','right','top','bottom'],rail:['left','right','top','bottom'],inspector:['left','right']};
export const PANEL_TITLE:Record<PanelId,string>={tray:'Device tray',rail:'Tools',inspector:'Configure'};

/** Docked-size limits (px). Bottom/top = height, left/right = width. */
export function sizeLimits(id:PanelId,edge:Edge):[number,number]{
 const vertical=edge==='left'||edge==='right';
 if(id==='tray')return vertical?[170,560]:[64,380];
 if(id==='inspector')return [300,760];
 return [44,44];
}
/** Floating-window limits (px): [minW,minH,maxW,maxH] (max is further clamped to the workspace). */
export function floatLimits(id:PanelId):[number,number,number,number]{
 if(id==='tray')return [260,120,1200,700];
 if(id==='inspector')return [300,240,1400,1000];
 return [44,44,600,600];
}

/** Wide desktops keep the device library docked on the left (Ian, 2026-12-17): the gear you add sits beside the map,
    Configure on the right, the dock below — the map stays in the middle. Narrower windows keep the bottom strip so the map
    keeps its width. */
export const LEFT_TRAY_MIN_W=1180,LEFT_TRAY_SIZE=284;
/** Two tile columns at 1360 px and wider; one slimmer column below so the map keeps its room. */
export const leftTraySize=(w:number)=>w>=1360?LEFT_TRAY_SIZE:220;
const viewportW=()=>typeof window!=='undefined'&&window.innerWidth>0?window.innerWidth:1440;
export const trayHome=(w=viewportW()):Edge=>w>=LEFT_TRAY_MIN_W?'left':'bottom';
export function defaultLayout(w=viewportW()):WorkspaceLayout{
 const edge=trayHome(w);
 return {v:2,
  tray:{mode:'dock',edge,size:edge==='left'?leftTraySize(w):78,float:{x:80,y:120,w:560,h:300},collapsed:false},
  rail:{mode:'dock',edge:'left',size:44,float:{x:24,y:80,w:44,h:260},collapsed:false},
  inspector:{mode:'dock',edge:'right',size:360,float:{x:640,y:60,w:420,h:560},collapsed:false,maximized:false}};
}

const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v));
const num=(v:unknown,d:number)=>typeof v==='number'&&Number.isFinite(v)?v:d;
function sanePanel(id:PanelId,raw:unknown,d:PanelState):PanelState{
 if(!raw||typeof raw!=='object')return d;const r=raw as Partial<PanelState>;
 const edge=PANEL_EDGES[id].includes(r.edge as Edge)?r.edge as Edge:d.edge,[lo,hi]=sizeLimits(id,edge);
 const f=(r.float??{}) as Partial<Rect>,[mw,mh,xw,xh]=floatLimits(id);
 return {mode:r.mode==='float'?'float':'dock',edge,size:clamp(num(r.size,d.size),lo,hi),
  float:{x:num(f.x,d.float.x),y:num(f.y,d.float.y),w:clamp(num(f.w,d.float.w),mw,xw),h:clamp(num(f.h,d.float.h),mh,xh)},
  collapsed:Boolean(r.collapsed),...(id==='inspector'?{maximized:Boolean(r.maximized)}:{})};
}
/** Parse a stored layout; anything malformed falls back to the default for that panel. */
export function parseLayout(raw:string|null|undefined,w=viewportW()):WorkspaceLayout{
 const d=defaultLayout(w);if(!raw)return d;
 try{const j=JSON.parse(raw) as Partial<WorkspaceLayout>;if(!j||(j.v!==1&&j.v!==2))return d;
  /* A v1 save happened after any layout change (another panel included), so a tray still at the old default (docked
     bottom, 78 px) was never placed by the learner: it follows the new default. A tray placed elsewhere (another edge, size
     or floating) is kept. A v2 save keeps the tray only once the learner placed it. */
  const t=j.tray as Partial<PanelState>|undefined,placed=j.v===1?Boolean(t&&!(t.mode!=='float'&&t.edge==='bottom'&&t.size===78)):j.trayPlaced===true;
  return {v:2,...(placed?{trayPlaced:true}:{}),tray:placed?sanePanel('tray',j.tray,d.tray):d.tray,rail:sanePanel('rail',j.rail,d.rail),inspector:sanePanel('inspector',j.inspector,d.inspector),
   inspectorFloat:j.inspectorFloat&&typeof j.inspectorFloat==='object'?j.inspectorFloat:undefined};}catch{return d;}
}
export function loadLayout():WorkspaceLayout{try{return parseLayout(localStorage.getItem(LAYOUT_KEY));}catch{return defaultLayout();}}
export function saveLayout(l:WorkspaceLayout){try{localStorage.setItem(LAYOUT_KEY,JSON.stringify(l));}catch{/* private mode */}}

/** Keep a floating rect inside the workspace box (at least a 60 px grip visible, never above the top). */
export function clampFloat(id:PanelId,r:Rect,box:{w:number;h:number}):Rect{
 const [mw,mh,xw,xh]=floatLimits(id),w=clamp(r.w,mw,Math.max(mw,Math.min(xw,box.w))),h=clamp(r.h,mh,Math.max(mh,Math.min(xh,box.h)));
 return {w,h,x:clamp(r.x,60-w,Math.max(0,box.w-60)),y:clamp(r.y,0,Math.max(0,box.h-36))};
}
/** Where a drag ends: within `reach` px of an allowed workspace edge → dock there, else float. */
export function snapTarget(id:PanelId,px:number,py:number,box:{w:number;h:number},reach=72):Edge|null{
 const d:[Edge,number][]=[['left',px],['right',box.w-px],['top',py],['bottom',box.h-py]];
 const ok=d.filter(([e,v])=>PANEL_EDGES[id].includes(e)&&v<=reach).sort((a,b)=>a[1]-b[1]);
 return ok[0]?.[0]??null;
}
/** Default docked thickness when a panel moves to a new edge (keeps the remembered size when the axis is unchanged). */
export function sizeForEdge(id:PanelId,p:PanelState,edge:Edge):number{
 const sameAxis=(edge==='left'||edge==='right')===(p.edge==='left'||p.edge==='right');
 const [lo,hi]=sizeLimits(id,edge);
 if(sameAxis)return clamp(p.size,lo,hi);
 return id==='tray'?(edge==='left'||edge==='right'?300:78):clamp(p.size,lo,hi);
}
/** Moving or resizing the tray is the learner placing it: from then on it stays where they put it. */
const placedIf=(id:PanelId)=>id==='tray'?{trayPlaced:true}:{};
export function dockPanel(l:WorkspaceLayout,id:PanelId,edge:Edge):WorkspaceLayout{
 const p=l[id];if(!PANEL_EDGES[id].includes(edge))return l;
 return {...l,...placedIf(id),[id]:{...p,mode:'dock',edge,size:sizeForEdge(id,p,edge),maximized:false}};
}
export function floatPanel(l:WorkspaceLayout,id:PanelId,rect?:Rect):WorkspaceLayout{
 const p=l[id];return {...l,...placedIf(id),[id]:{...p,mode:'float',float:rect??p.float,maximized:false}};
}
export function resizeDocked(l:WorkspaceLayout,id:PanelId,size:number):WorkspaceLayout{
 const p=l[id],[lo,hi]=sizeLimits(id,p.edge);return {...l,...placedIf(id),[id]:{...p,size:Math.round(clamp(size,lo,hi))}};
}
/** Short signature of everything that changes the map's box (drives refit). */
export function layoutSig(l:WorkspaceLayout):string{
 const s=(p:PanelState)=>`${p.mode}:${p.edge}:${p.mode==='dock'?p.size:0}:${p.collapsed?1:0}:${p.maximized?1:0}`;
 return [s(l.tray),s(l.rail),s(l.inspector)].join('|');
}
