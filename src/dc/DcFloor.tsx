/* 2D data-center floor-plan builder: halls on a 600 mm tile grid, cabinet rows with cold/hot aisles and containment,
   cages, CRAH units, PDUs/busway, overhead trays and fibre raceway, trunks, MMR carriers; layers for power, cooling,
   cabling, airflow heat map and weight. Labels are drawn in screen pixels so they stay a constant size at any zoom. */
import {paper} from '../ui/theme.ts';
import {useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type PointerEvent as RPE,type ReactNode} from 'react';
import {MAX_RACKS,deviceUnits,ports,type Board} from '../board.ts';
import {CABINETS,CABINET_KEYS,COOLING_TYPES,COOLING_UNITS,TOPOLOGIES,TRAYS,TRAY_FILL_MAX_PCT,type CoolingType,type Topology,type TrayKind} from './catalog.ts';
import {newDcSite,slotRect,perfTilesOf,setPerfTiles,setHallCooling,cabinetDrop,cabinetOf,placeCabinet,serviceZone,type CabinetDrop,labelOf,crahRect,addCage,addDcSite,addRow,adoptBoardRacks,allSlots,autoRouteTrunks,calc,dcSite,ensureDc,issues,placeUnit,readDc,rowRect,setRedundancy,withDc,COLD_AISLE_M,HOT_AISLE_M,
 type DcCalc,type DcHall,type DcIssue,type DcModel,type Pt,type RackCalc,type Rect} from './model.ts';
import {ClockBar,MonitorPanel,faultKey,faultLabel,useDcimSim} from './DcMonitor.tsx';
import {CablingTab,FacilityTab} from './DcPanels.tsx';
import {BringupPanel} from './DcBringup.tsx';
import {springStep} from './motion.ts';
import {canMoveRows,moveRows,removeSlots,rowsOfSlots,snapTiles} from './edit.ts';
import {expertIssues,spaceName} from '../learn/dcGuide.ts';
import {focusRects,type DcFocus,type FocusRect} from './placement.ts';
import {wheelIntent} from '../motion/mapCamera.ts';
import {boardGeneration,readDcFloorState,writeDcFloorState} from '../ui/surfaceState.ts';
import {DcAirflow} from './DcAirflow.tsx';
import {DcBuildSeq} from './DcBuildSeq.tsx';
import {CanvasScrollbars} from '../ui/CanvasScrollbars.tsx';
import {DcCoach} from './DcCoach.tsx';
import {allIssues} from './review.ts';
import {addAiRow} from './liquid.ts';
import {facilityOf,tierStatus} from './facility.ts';
import {spaces} from './structured.ts';
import {CDUS,TILE_AIRFLOW,type PerfOpenPct} from './catalog.ts';
import './dc.css';

export type DcFloorProps={board:Board;siteId:string;onChange:(b:Board,msg:string)=>void;onOpenRack:(rackId:string)=>void;onOpenDevice:(id:string)=>void;/** Optional: show the 3D hall toggle (lead passes DcHall3D). */render3D?:(hallId:string)=>ReactNode;/** Pixels reserved on the left (e.g. a docked guide panel): the setup form, hint, clock bar and fit avoid them. */insetLeft?:number;/** Bring-up stage 9: open the planner build guide for this board. */onOpenGuide?:()=>void;/** Transient status line (fault injected, mode changed): '' clears the host's toast. */onMessage?:(msg:string)=>void;
 /** v38 "Show me" (guide-driven): switch mode / 2D-3D, turn layers on and frame + highlight a target. Uncontrolled after: the user can still change mode. */
 mode?:'design'|'monitor'|'bringup';view?:'2d'|'3d';focus?:DcFocus;layers?:Layer[];
 /** Expert design review: also list the v38 expert checks (ceiling, point load, EPO, humidity / dew point, ride-through, anchors). Default: the user's toggle. */expert?:boolean;
 /** v42 navigation tool shared with the Builder: 'select' (V) = click / box select / group move; 'pan' (H, or Space held) = pure pan. */navTool?:'select'|'pan';
 /** Reports mode changes made by the user (so a guide can follow along). */onModeChange?:(mode:'design'|'monitor'|'bringup')=>void};
export type Layer='power'|'cooling'|'liquid'|'cabling'|'facility'|'airflow'|'heat'|'weight';
type Tool='select'|'hall'|'cage'|'crah'|'rpp'|'tray';
const LAYERS:{id:Layer;label:string;swatch:string}[]=[{id:'power',label:'Power',swatch:'#d0473b'},{id:'cooling',label:'Cooling',swatch:'#2b7de9'},{id:'liquid',label:'Liquid (CDU / TCS)',swatch:'linear-gradient(90deg,#0ea5e9,#ef4444)'},{id:'cabling',label:'Cabling',swatch:'#e8b400'},{id:'facility',label:'Facility (entrances, grounding, security)',swatch:'#16a34a'},{id:'airflow',label:'Airflow particles (Monitor)',swatch:'radial-gradient(circle,#3b82f6 30%,#ef4444 70%)'},{id:'heat',label:'Inlet heat map',swatch:'linear-gradient(90deg,#3b82f6,#22c55e,#f59e0b,#ef4444)'},{id:'weight',label:'Floor weight',swatch:'linear-gradient(90deg,#e2e8f0,#7c3aed)'}];
const TOOLS:{id:Tool;label:string;hint:string}[]=[{id:'select',label:'Select',hint:'Click a cabinet · drag empty floor to box-select (→ inside, ← touching; Shift adds, Alt removes) · drag a selected cabinet to move its rows · H or hold Space to pan.'},{id:'hall',label:'Draw hall',hint:'Drag a rectangle for a new data hall.'},{id:'cage',label:'Add cage',hint:'Drag a fence rectangle inside a hall.'},{id:'crah',label:'Place CRAH',hint:'Click inside a hall to place a cooling unit.'},{id:'rpp',label:'Place RPP',hint:'Click to place a remote power panel (alternates A/B).'},{id:'tray',label:'Draw tray',hint:'Click points; double-click to finish the tray.'}];
const heat=(c:number)=>{const t=Math.max(0,Math.min(1,(c-18)/(35-18)));const stops=[[59,130,246],[34,197,94],[245,158,11],[239,68,68]],i=Math.min(2,Math.floor(t*3)),f=t*3-i,a=stops[i],b=stops[i+1];return `rgb(${a.map((v,k)=>Math.round(v+(b[k]-v)*f)).join(',')})`;};
const weightCol=(kg:number,limit:number)=>{const t=Math.max(0,Math.min(1,kg/limit));return `rgb(${Math.round(226-102*t)},${Math.round(232-174*t)},${Math.round(240-3*t)})`;};
const pct=(n:number)=>`${n} %`;

export function DcFloor(p:DcFloorProps){
 const {board,siteId,onChange,onOpenRack,onOpenDevice,render3D}=p;
 const site=dcSite(board,siteId),model=readDc(site);
 if(!site||!model)return <DcSetup board={board} siteId={siteId} onChange={onChange} insetLeft={p.insetLeft??0}/>;
 return <DcEditor key={siteId} board={board} siteId={siteId} model={model} onChange={onChange} onOpenRack={onOpenRack} onOpenDevice={onOpenDevice} render3D={render3D} onMessage={p.onMessage} mode={p.mode} view={p.view} focus={p.focus} layers={p.layers} onModeChange={p.onModeChange} navTool={p.navTool} expert={p.expert} onOpenGuide={p.onOpenGuide} insetLeft={p.insetLeft}/>;
}

function DcSetup({board,siteId,onChange,insetLeft}:{board:Board;siteId:string;onChange:DcFloorProps['onChange'];insetLeft:number}){
 const site=dcSite(board,siteId),placed=new Set((board.sites??[]).flatMap(x=>{const mm=readDc(x);return mm?allSlots(mm).map(p=>p.slot.rackId).filter(Boolean) as string[]:[];})),loose=board.racks.filter(r=>!placed.has(r.id)),rowsOf=[...new Set(loose.map(r=>r.row??'A'))].sort();
 const adopt=()=>{const base=site?ensureDc(board,siteId,{rowsPerHall:1,racksPerRow:1,maxBoardRacks:0}):addDcSite(board,'Data center',{rowsPerHall:1,racksPerRow:1,maxBoardRacks:0,id:siteId}).board;const b=adoptBoardRacks(base,siteId);onChange(b,`Placed the board's ${loose.length} rack(s) on the floor in ${rowsOf.length} row(s) (${rowsOf.join(', ')}), with power, cooling and cabling sized to them.`);};
 const [o,setO]=useState({halls:1,rowsPerHall:4,racksPerRow:10,rackModel:'apc-ar3100',kWPerRack:8,containment:'hot' as const,redundancy:'2N' as Topology,coolingType:'crah-slab' as CoolingType});
 const set=(k:string,v:unknown)=>setO(x=>({...x,[k]:v}));
 const build=()=>{const b=site?ensureDc(board,siteId,o):addDcSite(board,'Data center',{...o,id:siteId}).board;onChange(b,`Built ${o.halls} hall(s), ${o.rowsPerHall*o.racksPerRow*o.halls} cabinet positions (${o.redundancy}).`);};
 // v51: the sheet can fold to a slim bar (remembered); the floor grid always fills the workspace
 const [folded,setFolded]=useState(()=>{try{return sessionStorage.getItem('dc-setup-folded')==='1';}catch{return false;}});
 const fold=(v:boolean)=>{setFolded(v);try{sessionStorage.setItem('dc-setup-folded',v?'1':'0');}catch{/* private mode */}};
 const title=<>Construct a data center{site&&!/^data ?cent(er|re)$/i.test(site.name.trim())?<small className="dc-setup-site"> · {site.name}</small>:null}</>;
 const adoptEl=loose.length>0&&<div className="dc-adopt"><div><b>This board already has {loose.length} rack{loose.length>1?'s':''}</b><span>Rows {rowsOf.join(', ')} · {board.devices.filter(d=>loose.some(r=>r.id===d.rack)).length} devices. Put them on a data-hall floor (paired rows, containment, A/B power, cooling and cabling sized to them).</span></div><button className="dc-primary" onClick={adopt}>Adopt the racks on this board</button></div>;
 return <div className="dc-setup-wrap dc-floorbg" style={{paddingLeft:insetLeft}}>
  {folded?<div className="dc-setup-bar" role="region" aria-label="Construct a data center"><b>{title}</b>
    {loose.length>0?<button className="dc-primary" onClick={adopt}>Adopt the {loose.length} rack{loose.length>1?'s':''} on this board</button>:<button className="dc-primary" onClick={build}>Build {o.halls} hall{o.halls>1?'s':''} · {o.rowsPerHall*o.racksPerRow*o.halls} cabinets</button>}
    <button className="dc-secondary" onClick={()=>fold(false)} aria-expanded="false">Options ▾</button></div>
  :<div className="dc-setup dc-setup-sheet" role="region" aria-label="Construct a data center">
   <div className="dc-setup-head"><h2>{title}</h2><button className="dc-fold" onClick={()=>fold(true)} aria-expanded="true" title="Fold to a slim bar">Fold ▴</button></div>
   {adoptEl}
   <div className="dc-setup-cols">
    <div className="dc-setup-left">
     <p>{loose.length?'Or generate':'Generate'} halls, cabinet rows, power chain, cooling and a fibre plant. Everything stays editable afterwards.</p>
     <div className="dc-form">
      <label>Halls<input type="number" min={1} max={4} value={o.halls} onChange={e=>set('halls',Math.max(1,Math.min(4,+e.target.value||1)))}/></label>
      <label>Rows per hall<input type="number" min={1} max={12} value={o.rowsPerHall} onChange={e=>set('rowsPerHall',Math.max(1,Math.min(12,+e.target.value||1)))}/></label>
      <label>Cabinets per row<input type="number" min={1} max={40} value={o.racksPerRow} onChange={e=>set('racksPerRow',Math.max(1,Math.min(40,+e.target.value||1)))}/></label>
      <label>kW per rack<input type="number" min={1} max={150} value={o.kWPerRack} onChange={e=>set('kWPerRack',Math.max(1,Math.min(150,+e.target.value||1)))}/></label>
      <label className="wide">Cabinet<select value={o.rackModel} onChange={e=>set('rackModel',e.target.value)}>{CABINET_KEYS.map(k=><option key={k} value={k}>{CABINETS[k].vendor} {CABINETS[k].model}</option>)}</select></label>
      <label>Containment<select value={o.containment} onChange={e=>set('containment',e.target.value)}><option value="hot">Hot aisle</option><option value="cold">Cold aisle</option><option value="none">None</option></select></label>
      <label>Redundancy<select value={o.redundancy} onChange={e=>set('redundancy',e.target.value)}>{Object.entries(TOPOLOGIES).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}</select></label>
      <label className="wide">Cooling<select value={o.coolingType} onChange={e=>set('coolingType',e.target.value)}>{Object.entries(COOLING_TYPES).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}</select></label>
     </div>
     <button className={loose.length?'dc-secondary':'dc-primary'} onClick={build}>{loose.length?'Build a new hall instead':'Build data center'}</button>
     {board.racks.length>=MAX_RACKS&&<p className="dc-note">The board already holds {MAX_RACKS} racks: new positions are planned (not built) until racks are freed.</p>}
    </div>
    <SetupPreview o={o}/>
   </div>
  </div>}
 </div>;
}
const pvShort=(n:string)=>n.replace(/\s*\(.*\)/,'').replace(/^Entrance room.*/,'ER').replace('Meet-me room','MMR').replace('Electrical room','Electrical').replace('Mechanical plant','Mechanical').replace('Battery room','Battery').replace('Loading dock & staging','Dock').replace('Generator yard','Generators');
/** Live schematic of what "Build" will create: the generator's own layout (no racks created), drawn small. */
function SetupPreview({o}:{o:{halls:number;rowsPerHall:number;racksPerRow:number;rackModel:string;kWPerRack:number;containment:'hot'|'cold'|'none';redundancy:Topology;coolingType:CoolingType}}){
 const pv=useMemo(()=>{const {site}=newDcSite('preview',{...o,maxBoardRacks:0,id:'preview'});return {site,m:readDc(site)!};},[o.halls,o.rowsPerHall,o.racksPerRow,o.rackModel,o.kWPerRack,o.containment,o.redundancy,o.coolingType]); // eslint-disable-line react-hooks/exhaustive-deps
 const {site,m}=pv,W=Math.max(1,site.w),H=Math.max(1,site.h),slots=allSlots(m),itKW=slots.reduce((a,p)=>a+p.slot.kWDesign,0);
 const ups=m.electrical.ups,gen=m.electrical.generator,crahs=m.halls.reduce((a,h)=>a+h.crah.length,0),cdus=m.halls.reduce((a,h)=>a+(h.cdus?.length??0),0);
 const zoneCol:Record<string,string>={mmr:paper('#dbeafe'),noc:paper('#ede9fe'),power:paper('#fee2e2'),cooling:paper('#cffafe'),yard:paper('#f1f5f9'),room:paper('#fef9c3')};
 return <figure className="dc-preview" aria-label="Preview of the hall this builds">
  <svg viewBox={`-1 -1 ${W+2} ${H+2}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={`${o.halls} hall(s), ${o.rowsPerHall} rows of ${o.racksPerRow} cabinets`}>
   <defs><pattern id="dcpv-grid" width={.6} height={.6} patternUnits="userSpaceOnUse"><path d="M .6 0 L 0 0 0 .6" fill="none" stroke="#e2e8f0" strokeWidth={.03}/></pattern></defs>
   <rect x={0} y={0} width={W} height={H} fill="#fbfcfd" stroke="#cbd5e1" strokeWidth={.12} rx={.4}/>
   {(site.zones??[]).filter(z=>z.kind!=='hall'&&z.kind!=='row').map(z=><g key={z.id}><rect x={z.x} y={z.y} width={z.w} height={z.h} fill={zoneCol[z.kind]??paper('#f8fafc')} stroke="#94a3b8" strokeWidth={.06} rx={.2}/>{(()=>{const t=pvShort(z.name),fs=Math.min(1.1,(z.w-.5)/(t.length*.58));return fs>=.5?<text x={z.x+z.w/2} y={z.y+z.h/2} className="pv-zl" style={{fontSize:fs}}>{t}</text>:null;})()}</g>)}
   {m.halls.map(h=><g key={h.id}><rect x={h.x} y={h.y} width={h.w} height={h.d} fill="url(#dcpv-grid)" stroke="#475569" strokeWidth={.14} rx={.2}/>
    {h.rows.map((r,i)=>{const rr=rowRect(r),cold=r.facing==='south'?{y:rr.y+rr.d,d:1.2}:{y:rr.y-1.2,d:1.2},hot=r.facing==='south'?{y:rr.y-1.2,d:1.2}:{y:rr.y+rr.d,d:1.2},cont=o.containment==='hot'?hot:o.containment==='cold'?cold:null;
     return <g key={r.id}>{cont&&i%2===(o.containment==='hot'?1:0)&&<rect x={rr.x-.3} y={cont.y} width={rr.w+.6} height={cont.d} fill={o.containment==='hot'?'rgba(239,68,68,.14)':'rgba(59,130,246,.14)'} stroke={o.containment==='hot'?'#ef4444':'#3b82f6'} strokeWidth={.06} strokeDasharray=".3 .2"/>}
      {r.racks.map(s=>{const sr=slotRect(r,s);return <rect key={s.id} x={sr.x+.03} y={sr.y+.03} width={sr.w-.06} height={sr.d-.06} fill="#334155" rx={.05}/>;})}</g>;})}
    {h.crah.map(u=>{const b=crahRect(u);return <rect key={u.id} x={b.x} y={b.y} width={b.w} height={b.d} fill="#38bdf8" rx={.1}/>;})}
    {h.pdus.map(p=><rect key={p.id} x={p.x} y={p.y} width={.8} height={1.2} fill={p.side==='A'?'#3b82f6':'#f97316'} rx={.08}/>)}
    {(h.cdus??[]).map(c=><rect key={c.id} x={c.x} y={c.y} width={.6} height={1.2} fill="#06b6d4" rx={.08}/>)}
   </g>)}
  </svg>
  <figcaption>
   <span><b>{slots.length}</b> cabinets · {o.halls} hall{o.halls>1?'s':''} × {o.rowsPerHall} rows × {o.racksPerRow}</span>
   <span><b>{Math.round(itKW).toLocaleString('en-US')} kW</b> IT · {o.containment==='none'?'no containment':`${o.containment}-aisle containment`}</span>
   <span>Power {o.redundancy}: UPS × {ups.count}{ups.modules?` (${ups.modules} modules)`:''} · generators × {gen.count}</span>
   <span>Cooling: {crahs} CRAH{cdus?` · ${cdus} CDU`:''} · {COOLING_TYPES[o.coolingType].label.split(',')[0]}</span>
   <span className="pv-key"><i style={{background:'#334155'}}/>cabinet <i style={{background:'#38bdf8'}}/>CRAH <i style={{background:'#3b82f6'}}/>PDU A <i style={{background:'#f97316'}}/>PDU B {o.containment!=='none'&&<><i style={{background:o.containment==='hot'?'rgba(239,68,68,.35)':'rgba(59,130,246,.35)'}}/>contained aisle</>}</span>
  </figcaption>
 </figure>;
}

function DcEditor({board,siteId,model,onChange,onOpenRack,onOpenDevice,render3D,onMessage,onOpenGuide,insetLeft=0,mode:modeProp,view:viewProp,focus,layers:layersProp,onModeChange,navTool:navProp,expert:expertProp}:DcFloorProps&{model:DcModel}){
 const [navLocal,setNavLocal]=useState<'select'|'pan'>('select'),[spaceDown,setSpaceDown]=useState(false),nav:'select'|'pan'=spaceDown?'pan':navProp??navLocal;
 const [msel,setMsel]=useState<Set<string>>(()=>new Set());
 // v50 cabinet menu (right-click a cabinet in the floor plan or the 3D hall): its devices, each with the shared device actions
 const [cabMenu,setCabMenu]=useState<{slotId:string;x:number;y:number}|null>(null);
 useEffect(()=>{const h=(e:Event)=>{const d=(e as CustomEvent<{rackId:string;x:number;y:number}>).detail;const q=allSlots(model).find(x=>x.slot.rackId===d?.rackId);if(q)setCabMenu({slotId:q.slot.id,x:d.x,y:d.y});};
  window.addEventListener('atlas:dc-cabinet-menu',h);return()=>window.removeEventListener('atlas:dc-cabinet-menu',h);},[model]);
 const [expertLocal,setExpertLocal]=useState(()=>{try{return localStorage.getItem('dc-expert')==='1';}catch{return false;}}),expert=expertProp??expertLocal;
 const setExpert=(v:boolean)=>{setExpertLocal(v);try{localStorage.setItem('dc-expert',v?'1':'0');}catch{/* private mode */}};
 const site=dcSite(board,siteId)!;
 const savedDc=useRef(readDcFloorState(siteId));
 const c=useMemo(()=>calc(board,siteId),[board,siteId])!,iss=useMemo(()=>{const a=allIssues(board,siteId,c);if(!expert)return a;const seen=new Set(a.map(i=>i.id));let x:DcIssue[]=[];try{x=expertIssues(board,siteId).filter(i=>!seen.has(i.id));}catch{/* guide checks unavailable */}return [...a,...x];},[board,siteId,c,expert]),spc=useMemo(()=>new Map(spaces(board,siteId).map(x=>[x.slotId,x.kind])),[board,siteId]);
 const [layers,setLayers]=useState<Set<Layer>>(()=>new Set<Layer>((savedDc.current?.layers as Layer[]|undefined)??['power','cooling','cabling']));
 const [tool,setTool]=useState<Tool>('select');
 const [sel,setSel]=useState<string|undefined>(()=>savedDc.current?.sel);
 const [hallId,setHallId]=useState(()=>{const h=savedDc.current?.hallId;return h&&model.halls.some(x=>x.id===h)?h:model.halls[0]?.id;});
 const [view,setView]=useState(()=>savedDc.current?.view??{s:24,x:20,y:20});
 const restoredView=useRef(Boolean(savedDc.current));
 // pan / zoom gestures: compositor-only CSS transform of the drawn layers while the gesture runs, one React render on commit
 const gest=useRef<{base:{s:number;x:number;y:number};cur:{s:number;x:number;y:number};timer?:number}|null>(null);
 const layersOf=()=>{const el=svgRef.current;return el?[el,...Array.from(el.parentElement?.querySelectorAll<HTMLElement>('.dc-airflow')??[])]:[];};
 const paintGesture=()=>{const g=gest.current;if(!g)return;const k=g.cur.s/g.base.s,tx=g.cur.x-g.base.x*k,ty=g.cur.y-g.base.y*k;for(const el of layersOf()){(el as HTMLElement|SVGSVGElement).style.transformOrigin='0 0';(el as HTMLElement|SVGSVGElement).style.transform=`translate(${tx}px,${ty}px) scale(${k})`;}};
 const commitGesture=()=>{const g=gest.current;if(!g)return;clearTimeout(g.timer);gest.current=null;if(g.cur.s===g.base.s&&g.cur.x===g.base.x&&g.cur.y===g.base.y){for(const el of layersOf())(el as HTMLElement).style.transform='';return;}setView(g.cur);};
 useLayoutEffect(()=>{if(!gest.current)for(const el of layersOf())(el as HTMLElement).style.transform='';},[view]); // eslint-disable-line react-hooks/exhaustive-deps
 const [drag,setDrag]=useState<{start:Pt;cur:Pt;pan?:{x:number;y:number;cx:number;cy:number};/** Select: box (window ⇢ / crossing ⇠) */box?:{mod:'replace'|'add'|'sub'};/** Select: group move of the rows holding these slots */move?:{ids:string[];moved:boolean;cx:number;cy:number}}|undefined>();
 const [trayPts,setTrayPts]=useState<Pt[]>([]);
 const [trayKind,setTrayKind]=useState<TrayKind>('fibre-raceway');
 const [rowForm,setRowForm]=useState({cabinet:'apc-ar3100',count:10,kW:8});
 const [tab,setTab]=useState<DTab>(()=>(savedDc.current?.tab as DTab|undefined)??'summary');
 const [show3D,setShow3D]=useState(()=>viewProp?viewProp==='3d':Boolean(savedDc.current?.show3D)),[unitSel,setUnitSel]=useState<string|undefined>();
 const [notice,setNotice]=useState('');
 const [mode,setModeRaw]=useState<'design'|'monitor'|'bringup'>(()=>modeProp??savedDc.current?.mode??'design');
 const setMode=(x:'design'|'monitor'|'bringup')=>{setModeRaw(x);onModeChange?.(x);};
 useEffect(()=>{if(modeProp)setModeRaw(modeProp);},[modeProp]);
 const [focusHL,setFocusHL]=useState<FocusRect[]>([]);
 const [panelBy,setPanelBy]=useState<Record<string,boolean>>(()=>savedDc.current?.panelBy??{design:false,monitor:false,bringup:true}),[toolsOpen,setToolsOpen]=useState(false);
 const sim0=useDcimSim(board,siteId,mode==='monitor',{units:panelBy.monitor??false}),sim={...sim0,addFault:(f:import('./dcim.ts').Fault)=>{const dup=sim0.faults.some(y=>faultKey(y)===faultKey(f));sim0.addFault(f);onMessage?.(dup?`Already active: ${faultLabel(f,board,sim0,id=>labelOf(model,id))}.`:`Fault injected: ${faultLabel(f,board,sim0,id=>labelOf(model,id))} — press ▶ to watch the response.`);},clearFaults:()=>{sim0.clearFaults();onMessage?.('All faults cleared.');}},live=mode==='monitor'?new Map(sim.tel.racks.map(r=>[r.slotId,r])):undefined;
 const [legendOpen,setLegendOpen]=useState(()=>Boolean(savedDc.current?.legendOpen));
 const gen=useRef(boardGeneration()).current;
 useLayoutEffect(()=>{writeDcFloorState(siteId,{hallId,view,layers:[...layers],show3D,mode,tab,sel,panelBy,legendOpen},gen);},[siteId,hallId,view,layers,show3D,mode,tab,sel,panelBy,legendOpen,gen]);
 const [buildSeq,setBuildSeq]=useState(false),[dragCab,setDragCab]=useState<{cab:string}|undefined>(),ghost=useRef(makeStore<GhostState>(undefined)).current,hover=useRef(makeStore<{id:string;press:boolean}|undefined>(undefined)).current;
 const reduced=useMemo(()=>typeof matchMedia!=='undefined'&&matchMedia('(prefers-reduced-motion: reduce)').matches,[]);
 // the floor plan gets the space by default: side panels open on demand (Bring-up keeps its checklist open)
 const panelOpen=panelBy[mode]??false,setPanelOpen=(v:boolean|((x:boolean)=>boolean))=>setPanelBy(o=>({...o,[mode]:typeof v==='function'?v(o[mode]??false):v}));
 const svgRef=useRef<SVGSVGElement>(null);
 const hall=model.halls.find(h=>h.id===hallId)??model.halls[0];
 const toggle=(l:Layer)=>setLayers(s=>{const n=new Set(s);if(n.has(l))n.delete(l);else n.add(l);return n;});
 const X=(m:number)=>view.x+m*view.s,Y=(m:number)=>view.y+m*view.s,S=(m:number)=>m*view.s;
 /** unsnapped floor metres under the pointer (box select, group move) */
 const rawM=(e:{clientX:number;clientY:number}):Pt=>{const r=svgRef.current!.getBoundingClientRect();return [(e.clientX-r.left-view.x)/view.s,(e.clientY-r.top-view.y)/view.s];};
 const toM=(e:{clientX:number;clientY:number}):Pt=>{const r=svgRef.current!.getBoundingClientRect();return [Math.round(((e.clientX-r.left-view.x)/view.s)/.6)*.6,Math.round(((e.clientY-r.top-view.y)/view.s)/.6)*.6];};
 const rackCalc=new Map(c.racks.map(r=>[r.slotId,r])),selRack=sel?rackCalc.get(sel):undefined;
 const issueSlots=new Set(iss.filter(i=>i.severity==='error').map(i=>i.target?.slotId).filter(Boolean));
 const change=(b:Board,msg:string)=>onChange(b,msg);
 const hallAt=(p:Pt)=>model.halls.find(h=>p[0]>=h.x&&p[0]<=h.x+h.w&&p[1]>=h.y&&p[1]<=h.y+h.d);

 const down=(e:RPE<SVGSVGElement>)=>{if(e.button===2)return;const p=toM(e);(e.target as Element).setPointerCapture?.(e.pointerId);
  if(tool==='select'){if(nav==='pan'||mode!=='design'){setDrag({start:p,cur:p,pan:{x:view.x,y:view.y,cx:e.clientX,cy:e.clientY}});return;}
   {const q=rawM(e);setDrag({start:q,cur:q,box:{mod:e.shiftKey?'add':e.altKey||e.ctrlKey||e.metaKey?'sub':'replace'}});}return;}
  if(tool==='hall'||tool==='cage')setDrag({start:p,cur:p});
  if(tool==='crah'||tool==='rpp'){const h=hallAt(p);if(!h){setNotice('Click inside a hall.');return;}const r=placeUnit(board,siteId,h.id,tool,p);if(r.ok){change(r.board,r.msg);setNotice(r.msg);}else setNotice(r.msg);}
  if(tool==='tray')setTrayPts(t=>[...t,p]);
 };
 const move=(e:RPE<SVGSVGElement>)=>{if(!drag&&!dragCab){const id=(e.target as Element).closest?.('.dc-cab')?.getAttribute('data-slot')??undefined,h=hover.get();if((h?.id)!==id)hover.set(id?{id,press:false}:undefined);}if(!drag)return;if(hover.get())hover.set(undefined);if(drag.pan){const dx=e.clientX-drag.pan.cx,dy=e.clientY-drag.pan.cy;if(!gest.current){if(Math.hypot(dx,dy)<3)return;gest.current={base:view,cur:view};}gest.current.cur={s:view.s,x:drag.pan.x+dx,y:drag.pan.y+dy};paintGesture();return;}if(drag.move){const mv=drag.move.moved||Math.hypot(e.clientX-drag.move.cx,e.clientY-drag.move.cy)>4;setDrag({...drag,cur:rawM(e),move:{...drag.move,moved:mv}});return;}if(drag.box){setDrag({...drag,cur:rawM(e)});return;}setDrag({...drag,cur:toM(e)});};
 const up=()=>{if(!drag)return;const d=drag;setDrag(undefined);if(d.pan){commitGesture();return;}
  if(d.move){if(!d.move.moved)return;const r=moveRows(board,siteId,d.move.ids,d.cur[0]-d.start[0],d.cur[1]-d.start[1]);if(r.ok)change(r.board,r.msg);setNotice(r.msg);return;}
  if(d.box){const crossing=d.cur[0]<d.start[0],bx={x:Math.min(d.start[0],d.cur[0]),y:Math.min(d.start[1],d.cur[1]),w:Math.abs(d.cur[0]-d.start[0]),d:Math.abs(d.cur[1]-d.start[1])};
   if(bx.w<.15&&bx.d<.15){if(d.box.mod==='replace'){setMsel(new Set());setSel(undefined);}return;}
   const hit=allSlots(model).filter(q=>{const r=q.rect;return crossing?r.x<bx.x+bx.w&&bx.x<r.x+r.w&&r.y<bx.y+bx.d&&bx.y<r.y+r.d:r.x>=bx.x&&r.y>=bx.y&&r.x+r.w<=bx.x+bx.w&&r.y+r.d<=bx.y+bx.d;}).map(q=>q.slot.id);
   const next=d.box.mod==='replace'?new Set(hit):new Set(msel);if(d.box.mod==='add')hit.forEach(i=>next.add(i));if(d.box.mod==='sub')hit.forEach(i=>next.delete(i));
   setMsel(next);setSel(next.size===1?[...next][0]:undefined);return;}
  const r:Rect={x:Math.min(d.start[0],d.cur[0]),y:Math.min(d.start[1],d.cur[1]),w:Math.abs(d.cur[0]-d.start[0]),d:Math.abs(d.cur[1]-d.start[1])};if(r.w<1.2||r.d<1.2)return;
  if(tool==='hall'){const id=`hall-${model.halls.length+1}-${Date.now().toString(36)}`;change(withDc(board,siteId,m=>{m.halls.push({id,name:`Data Hall ${m.halls.length+1}`,x:r.x,y:r.y,w:r.w,d:r.d,ceilingM:5.5,containment:'hot',coolingType:'crah-slab',rows:[],cages:[],crah:[],trays:[{id:`tray-fibre-spine-${id}`,kind:'fibre-raceway',path:[[r.x+2.4,r.y+.9],[r.x+2.4,r.y+r.d-.9]],widthMm:600,fillPct:5}],pdus:[{id:`${id}-pdu-a`,model:'pdu-300',side:'A',x:r.x+.4,y:r.y+r.d/2,kind:'pdu'},...(TOPOLOGIES[m.electrical.topology].feeds===2?[{id:`${id}-pdu-b`,model:'pdu-300',side:'B' as const,x:r.x+r.w-1.2,y:r.y+r.d/2,kind:'pdu' as const}]:[])],busways:[]});}),`Drew a ${r.w.toFixed(1)} × ${r.d.toFixed(1)} m hall.`);setHallId(id);setTool('select');}
  if(tool==='cage'){const h=hallAt([r.x+r.w/2,r.y+r.d/2]);if(!h)return;const n=(h.cages?.length??0)+1;change(addCage(board,siteId,h.id,{name:`Cage ${n}`,tenant:`Tenant ${String.fromCharCode(64+n)}`,rect:r,doorSide:'south'}),`Added cage ${n} in ${h.name}.`);setTool('select');}
 };
 const finishTray=()=>{if(trayPts.length<2){setTrayPts([]);return;}const h=hallAt(trayPts[0])??hall;const pts=trayPts.map((p,i)=>i?[p[0],trayPts[i-1][1]===p[1]||trayPts[i-1][0]===p[0]?p[1]:p[1]] as Pt:p);
  change(withDc(board,siteId,m=>{m.halls.find(x=>x.id===h.id)!.trays.push({id:`tray-${trayKind}-${Date.now().toString(36)}`,kind:trayKind,path:pts,widthMm:TRAYS[trayKind].widthsMm[1]??TRAYS[trayKind].widthsMm[0],fillPct:0});}),`Drew ${TRAYS[trayKind].label}.`);setTrayPts([]);};
 // Wheel / pinch, same intent rules as the network map (src/motion/mapCamera.ts wheelIntent): ctrl/⌘+wheel (trackpad pinch)
 // and mouse-wheel notches zoom in proportion to the delta about the cursor; two-finger scrolls and sideways swipes pan.
 // Transform-only while the gesture runs; one setView once it settles.
 const settle=()=>{const g=gest.current;if(!g)return;clearTimeout(g.timer);g.timer=window.setTimeout(commitGesture,140);};
 const zoomAbout=(px:number,py:number,f:number)=>{const g=gest.current??(gest.current={base:view,cur:view}),v=g.cur,s2=Math.max(4,Math.min(120,v.s*f)),k=s2/v.s;g.cur={s:s2,x:px-(px-v.x)*k,y:py-(py-v.y)*k};paintGesture();};
 const panPx=(dx:number,dy:number)=>{const g=gest.current??(gest.current={base:view,cur:view});g.cur={...g.cur,x:g.cur.x-dx,y:g.cur.y-dy};paintGesture();};
 const wheelRef=useRef<(e:WheelEvent)=>void>(()=>{});
 wheelRef.current=(e:WheelEvent)=>{const host=svgRef.current?.parentElement;if(!host)return;
  const onPlan=e.target instanceof Element&&Boolean(e.target.closest('svg.dc-svg,canvas,.dc-ghostlayer'));
  if(!onPlan&&!e.ctrlKey&&!e.metaKey)return;/* let side lists / legends scroll; pinch over them still never zooms the page */
  e.preventDefault();if(!onPlan)return;
  const o=host.getBoundingClientRect(),it=wheelIntent(e,o.height);
  if(it.kind==='zoom')zoomAbout(e.clientX-o.left,e.clientY-o.top,it.f);else panPx(it.dx,it.dy);settle();};
 // touch pinch (two pointers) on the plan: zoom about the midpoint and pan with it; one-finger drags stay the normal pan/select
 const touches=useRef(new Map<number,{x:number;y:number}>()),pinch=useRef<{d:number;mx:number;my:number}|null>(null);
 useEffect(()=>{const host=svgRef.current?.parentElement;if(!host)return;
  const w=(e:WheelEvent)=>wheelRef.current(e);
  const pd=(e:PointerEvent)=>{if(e.pointerType!=='touch')return;touches.current.set(e.pointerId,{x:e.clientX,y:e.clientY});if(touches.current.size===2){const [a,b]=[...touches.current.values()];pinch.current={d:Math.hypot(a.x-b.x,a.y-b.y)||1,mx:(a.x+b.x)/2,my:(a.y+b.y)/2};setDrag(undefined);}};
  const pm=(e:PointerEvent)=>{if(e.pointerType!=='touch'||!touches.current.has(e.pointerId))return;touches.current.set(e.pointerId,{x:e.clientX,y:e.clientY});const p=pinch.current;if(!p||touches.current.size<2)return;
   e.stopPropagation();const [a,b]=[...touches.current.values()],d=Math.hypot(a.x-b.x,a.y-b.y)||1,mx=(a.x+b.x)/2,my=(a.y+b.y)/2,o=host.getBoundingClientRect();
   panPx(p.mx-mx,p.my-my);zoomAbout(mx-o.left,my-o.top,d/p.d);pinch.current={d,mx,my};settle();};
  const pu=(e:PointerEvent)=>{touches.current.delete(e.pointerId);if(touches.current.size<2&&pinch.current){pinch.current=null;settle();}};
  host.addEventListener('wheel',w,{passive:false});host.addEventListener('pointerdown',pd,true);host.addEventListener('pointermove',pm,true);host.addEventListener('pointerup',pu,true);host.addEventListener('pointercancel',pu,true);
  return()=>{host.removeEventListener('wheel',w);host.removeEventListener('pointerdown',pd,true);host.removeEventListener('pointermove',pm,true);host.removeEventListener('pointerup',pu,true);host.removeEventListener('pointercancel',pu,true);};
 },[svgRef.current]); // eslint-disable-line react-hooks/exhaustive-deps
 const fitTo=(b:Rect)=>{const el=svgRef.current;if(!el)return;const r=el.getBoundingClientRect(),top=mode==='monitor'?64:44,pad=24,left=insetLeft+pad,w=r.width-left-pad,s=Math.min(w/b.w,(r.height-top-pad)/b.d);setView({s,x:left+(w-b.w*s)/2-b.x*s,y:top+Math.min(40,(r.height-top-pad-b.d*s)/2)-b.y*s});};
 const bounds=(hs:DcHall[]):Rect=>{const x0=Math.min(...hs.map(h=>h.x)),y0=Math.min(...hs.map(h=>h.y)),x1=Math.max(...hs.map(h=>h.x+h.w)),y1=Math.max(...hs.map(h=>h.y+h.d));return {x:x0-.8,y:y0-1.4,w:x1-x0+1.6,d:y1-y0+2.2};};
 const zoneRects=():Rect[]=>(site.zones??[]).filter(z=>z.kind!=='hall'&&z.kind!=='row').map(z=>({x:z.x,y:z.y,w:z.w,d:z.h}));
 const fit=()=>hall&&fitTo(bounds([hall])),fitAll=()=>model.halls.length&&fitTo(bounds(model.halls)),fitSite=()=>fitTo({x:-1,y:-1,w:site.w+2,d:site.h+2});
 useEffect(()=>{if(restoredView.current){restoredView.current=false;return;}fitAll();},[model.halls.length,panelOpen,mode,insetLeft]); // eslint-disable-line react-hooks/exhaustive-deps
 // v42 Select vs Hand — keys while the floor plan is on screen (inputs keep their keys):
 //  Delete / Backspace delete the selection · Ctrl/⌘+A select every position · Esc clear · V / H tools and Space-pan when no host passes navTool
 const deleteSel=()=>{if(!msel.size)return;const r=removeSlots(board,siteId,[...msel]);if(r.n){change(r.board,r.msg);setNotice(r.msg);}setMsel(new Set());setSel(undefined);};
 const keyRef=useRef<(e:KeyboardEvent)=>void>(()=>{});
 keyRef.current=(e:KeyboardEvent)=>{const t=e.target as HTMLElement|null;if(t&&(t.closest('input,textarea,select,[contenteditable="true"]')))return;if(mode!=='design'||show3D)return;
  const k=e.key;
  if((k==='Delete'||k==='Backspace')&&msel.size){e.preventDefault();e.stopImmediatePropagation();deleteSel();return;}
  if((k==='a'||k==='A')&&(e.ctrlKey||e.metaKey)){e.preventDefault();e.stopImmediatePropagation();setMsel(new Set(allSlots(model).map(q=>q.slot.id)));setSel(undefined);return;}
  if(k==='Escape'&&msel.size){e.stopImmediatePropagation();setMsel(new Set());setSel(undefined);return;}
  if(navProp===undefined&&!e.ctrlKey&&!e.metaKey){if(e.altKey&&e.code==='KeyV'){e.preventDefault();setNavLocal('select');}if(e.altKey&&e.code==='KeyH'){e.preventDefault();setNavLocal('pan');}if(!e.altKey&&k===' '&&!e.repeat){e.preventDefault();setSpaceDown(true);}}}; /* v49: Alt+V / Alt+H, never bare letters */
 useEffect(()=>{const kd=(e:KeyboardEvent)=>keyRef.current(e),ku=(e:KeyboardEvent)=>{if(e.key===' ')setSpaceDown(false);},bl=()=>setSpaceDown(false);
  window.addEventListener('keydown',kd,true);window.addEventListener('keyup',ku,true);window.addEventListener('blur',bl);return()=>{window.removeEventListener('keydown',kd,true);window.removeEventListener('keyup',ku,true);window.removeEventListener('blur',bl);};},[]);
 // the selection follows the model (deleted / undone positions drop out)
 const slotKey=allSlots(model).map(q=>q.slot.id).join(',');
 useEffect(()=>{setMsel(m0=>{const live=new Set(slotKey.split(','));const n=new Set([...m0].filter(i=>live.has(i)));return n.size===m0.size?m0:n;});},[slotKey]);
 // v38 "Show me": the guide drives view / layers / focus; the user stays free to change them afterwards
 useEffect(()=>{if(viewProp)setShow3D(viewProp==='3d');},[viewProp]); // eslint-disable-line react-hooks/exhaustive-deps
 const layersKey=(layersProp??[]).join(',');
 useEffect(()=>{if(layersProp?.length)setLayers(s0=>{const n=new Set(s0);for(const l of layersProp)n.add(l);return n;});},[layersKey]); // eslint-disable-line react-hooks/exhaustive-deps
 const focusKey=focus?JSON.stringify(focus):'';
 useEffect(()=>{if(!focus){setFocusHL([]);return;}const rs=focusRects(board,siteId,focus);setFocusHL(rs);if(!rs.length)return;
  const x0=Math.min(...rs.map(r=>r.x)),y0=Math.min(...rs.map(r=>r.y)),x1=Math.max(...rs.map(r=>r.x+r.w)),y1=Math.max(...rs.map(r=>r.y+r.d)),cx=(x0+x1)/2,cy=(y0+y1)/2,w=Math.max(16,(x1-x0)*2.2),d=Math.max(11,(y1-y0)*1.8);
  const h=model.halls.find(hh=>cx>=hh.x&&cx<=hh.x+hh.w&&cy>=hh.y&&cy<=hh.y+hh.d);if(h)setHallId(h.id);
  if(focus.kind!=='hall')setShow3D(false);
  const t=window.setTimeout(()=>fitTo({x:cx-w/2,y:cy-d/2,w,d}),30);return()=>window.clearTimeout(t);
 },[focusKey,siteId]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{const el=svgRef.current;if(!el)return;let w=el.clientWidth;const ro=new ResizeObserver(()=>{if(Math.abs(el.clientWidth-w)>40){w=el.clientWidth;fitAll();}});ro.observe(el);return()=>ro.disconnect();},[model.halls.length]); // eslint-disable-line react-hooks/exhaustive-deps
 const setHall=(fn:(h:DcHall)=>void,msg:string)=>change(withDc(board,siteId,m=>{const h=m.halls.find(x=>x.id===hall.id);if(h)fn(h);}),msg);
 const setSlot=(slotId:string,fn:(s:import('./model.ts').DcRackSlot)=>void,msg:string)=>change(withDc(board,siteId,m=>{const p=allSlots(m).find(x=>x.slot.id===slotId);if(p)fn(p.slot);}),msg);

 const showLabels=view.s*.6>=24;
   const underLayer=useMemo(()=><>{model.halls.map(h=><g key={`u-${h.id}`} className={h.id===hall.id?'dc-hall sel':'dc-hall'} onPointerDown={()=>setHallId(h.id)}>
      <rect x={X(h.x)} y={Y(h.y)} width={S(h.w)} height={S(h.d)} className="dc-hallbg"/>
      <rect x={X(h.x)} y={Y(h.y)} width={S(h.w)} height={S(h.d)} fill="url(#dc-tile)" pointerEvents="none"/>
      <rect x={X(h.x)} y={Y(h.y)} width={S(h.w)} height={S(h.d)} className="dc-hallwall"/>
      <text x={X(h.x)+2} y={Y(h.y)-6} className="dc-hlabel">{S(h.w)>420?`${h.name} · ${h.w.toFixed(1)} × ${h.d.toFixed(1)} m · ${h.raisedFloorMm?`raised floor ${h.raisedFloorMm} mm`:'slab'} · ${h.containment==='none'?'no containment':`${h.containment}-aisle containment`}`:S(h.w)>200?`${h.name} · ${h.w.toFixed(1)} × ${h.d.toFixed(1)} m`:h.name}</text>
      {/* aisles */}
      {h.rows.map(row=>{const rr=rowRect(row),front=row.facing==='south'?{y:rr.y+rr.d,d:COLD_AISLE_M/2}:{y:rr.y-COLD_AISLE_M/2,d:COLD_AISLE_M/2},back=row.facing==='south'?{y:rr.y-HOT_AISLE_M/2,d:HOT_AISLE_M/2}:{y:rr.y+rr.d,d:HOT_AISLE_M/2};
       return <g key={`a-${row.id}`} pointerEvents="none"><rect x={X(rr.x)} y={Y(front.y)} width={S(rr.w)} height={S(front.d)} className="dc-cold"/><rect x={X(rr.x)} y={Y(back.y)} width={S(rr.w)} height={S(back.d)} className="dc-hot"/>
        {perfTilesOf(h)&&row.racks.map((sl,i)=>{const t=perfTilesOf(h)!,w=rr.w/row.racks.length,fy=row.facing==='south'?rr.y+rr.d:rr.y-COLD_AISLE_M;return Array.from({length:Math.min(2,t.perRack)},(_,k)=><rect key={`t-${sl.id}-${k}`} x={X(rr.x+i*w+(w-.58)/2)} y={Y(row.facing==='south'?fy+.02+k*.6:fy+COLD_AISLE_M-.6-k*.6+.02)} width={S(.56)} height={S(.56)} className={`dc-tile p${t.openPct}`}><title>{TILE_AIRFLOW[t.openPct].label} (≈{TILE_AIRFLOW[t.openPct].cfm} CFM)</title></rect>);})}
        {S(.6)>=14&&row.racks.map((sl,i)=>{const cx=X(rr.x+(i+.5)*rr.w/row.racks.length),fy=Y(front.y+front.d/2),by=Y(back.y+back.d/2),up=row.facing==='south',a=6;return <g key={sl.id}>
         <path d={up?`M ${cx} ${fy-a} l ${a} ${a*1.4} l ${-2*a} 0 z`:`M ${cx} ${fy+a} l ${a} ${-a*1.4} l ${-2*a} 0 z`} className="dc-arrow cold"/>
         <path d={up?`M ${cx} ${by-a} l ${a} ${a*1.4} l ${-2*a} 0 z`:`M ${cx} ${by+a} l ${a} ${-a*1.4} l ${-2*a} 0 z`} className="dc-arrow hot"/></g>;})}</g>;})}
      <Containment h={h} X={X} Y={Y} S={S}/>
      {layers.has('cabling')&&h.trays.map(t=>{const tc=c.trays.find(x=>x.id===t.id),over=(tc?.fillPct??0)>TRAY_FILL_MAX_PCT;return <g key={t.id} pointerEvents="none"><polyline points={t.path.map(p=>`${X(p[0])},${Y(p[1])}`).join(' ')} className={`dc-tray k-${t.kind}${over?' over':''}`} strokeWidth={Math.max(2,S(t.widthMm/1000))}/>
        {S(.6)>=18&&t.kind==='fibre-raceway'&&!t.id.includes('spine')&&(()=>{const row=h.rows.find(r=>t.id.endsWith(r.id));return <>{row?.racks.map((sl,i)=>{const rr=rowRect(row),cx=rr.x+(i+.5)*rr.w/row.racks.length;return <circle key={sl.id} cx={X(cx)} cy={Y(t.path[0][1])} r={3} className="dc-drop"><title>Fibre drop into {sl.label}: {((t.heightM??2.75)-cabinetOf(sl).heightMm/1000).toFixed(2)} m from raceway to cabinet top</title></circle>;})}
         {showLabels&&<text x={Math.min(X(t.path[t.path.length-1][0])+4,X(h.x+h.w)-70)} y={Y(t.path[0][1])+3} textAnchor="start" className="dc-traylab" paintOrder="stroke"><title>{`Fibre raceway at ${(t.heightM??2.75).toFixed(2)} m, copper ladder at ${((t.heightM??2.75)+.35).toFixed(2)} m above the floor`}</title>↑ {(t.heightM??2.75).toFixed(2)} / {((t.heightM??2.75)+.35).toFixed(2)} m</text>}</>;})()}</g>;})}
     </g>)}</>,[model,view,layers,c.trays,hall.id]); // static under-layer: not re-rendered on monitor ticks
 // cabinet drag: the ghost lives in a tiny store (only <GhostSvg>/<GhostHint> re-render per move); one board write on drop
 useEffect(()=>{if(!dragCab)return;let raf=0,pending:PointerEvent|undefined;
  const compute=(e:PointerEvent)=>{const el=svgRef.current;if(!el)return;const r=el.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom){ghost.set(undefined);return;}
   const at:Pt=[(e.clientX-r.left-view.x)/view.s,(e.clientY-r.top-view.y)/view.s],h=model.halls.find(x=>at[0]>=x.x&&at[0]<=x.x+x.w&&at[1]>=x.y&&at[1]<=x.y+x.d)??hall;ghost.set({cab:dragCab.cab,at,ghost:cabinetDrop(model,h.id,dragCab.cab,at)});};
  const mv=(e:PointerEvent)=>{pending=e;if(!raf)raf=requestAnimationFrame(()=>{raf=0;if(pending)compute(pending);});};
  const upw=(e:PointerEvent)=>{cancelAnimationFrame(raf);raf=0;compute(e);const d=ghost.get();ghost.set(undefined);setDragCab(undefined);
   if(d?.ghost&&d.at){const h=model.halls.find(x=>d.at![0]>=x.x&&d.at![0]<=x.x+x.w&&d.at![1]>=x.y&&d.at![1]<=x.y+x.d)??hall;if(d.ghost.ok){const r=placeCabinet(board,siteId,h.id,d.cab,d.at,rowForm.kW);if(r.ok){change(r.board,r.msg);setNotice(r.msg);}else setNotice(r.msg);}else setNotice(d.ghost.reason);}else setNotice('');};
  window.addEventListener('pointermove',mv);window.addEventListener('pointerup',upw,{once:true});return()=>{cancelAnimationFrame(raf);window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',upw);};},[dragCab?.cab,view,model,board]); // eslint-disable-line react-hooks/exhaustive-deps
 // static cabinet layer: never depends on telemetry (Monitor paints heat + live readouts on the overlay canvas)
 const isLive=mode==='monitor',issueKey=[...issueSlots].join(',');
 const cabLayer=useMemo(()=>new Map(model.halls.map(h=>[h.id,<>
            {h.rows.map(row=>{const rr=rowRect(row);return <g key={row.id}>
       <text x={X(Math.min(rr.x,...(h.cdus??[]).filter(c=>c.row===row.name).map(c=>c.x)))-8} y={Y(rr.y+rr.d/2)+4} textAnchor="end" className="dc-rowlabel">{row.name}</text>
       {row.racks.map(s=>{const rc=rackCalc.get(s.id)!,r=rc.rect,cab=CABINETS[s.cabinet],fill=layers.has('heat')&&!isLive?heat(rc.inletC):layers.has('weight')?weightCol(rc.floorKgM2,c.floorLimitKgM2):s.rackId?(cab?.standard==='orv3'?paper('#eef2ff'):paper('#ffffff')):paper('#f1f5f9');
        const fy=row.facing==='south'?r.y+r.d:r.y,flip=s.orientation==='front-hot';
        return <g key={s.id} data-slot={s.id} onContextMenu={e=>{e.preventDefault();e.stopPropagation();setCabMenu({slotId:s.id,x:e.clientX,y:e.clientY});}} className={`dc-cab${sel===s.id?' sel':''}${msel.has(s.id)?' msel':''}${!isLive&&issueSlots.has(s.id)?' bad':''}${s.rackId?'':' planned'}`} onPointerDown={e=>{if(e.button!==0){e.stopPropagation();return;}/* right button: the cabinet menu (contextmenu), no select / move */if(tool!=='select'||nav==='pan'||mode!=='design')return;e.stopPropagation();hover.set({id:s.id,press:true});
          if(e.shiftKey){setMsel(m0=>{const n=new Set(m0);n.add(s.id);return n;});return;}if(e.altKey||e.ctrlKey||e.metaKey){setMsel(m0=>{const n=new Set(m0);n.delete(s.id);return n;});return;}
          const group=msel.has(s.id)&&msel.size>1?[...msel]:[s.id];if(!(msel.has(s.id)&&msel.size>1)){setMsel(new Set([s.id]));setSel(s.id);}
          svgRef.current?.setPointerCapture?.(e.pointerId);const p0=rawM(e);setDrag({start:p0,cur:p0,move:{ids:group,moved:false,cx:e.clientX,cy:e.clientY}});}} onPointerUp={()=>hover.set({id:s.id,press:false})} onDoubleClick={()=>s.rackId&&onOpenRack(s.rackId)}>
         <rect x={X(r.x)+.5} y={Y(r.y)+.5} width={Math.max(1,S(r.w)-1)} height={Math.max(1,S(r.d)-1)} fill={fill}/>
         <rect x={X(r.x)+.5} y={Y(flip?(row.facing==='south'?r.y:r.y+r.d-.08):(row.facing==='south'?fy-.08:fy))} width={Math.max(1,S(r.w)-1)} height={Math.max(1.5,S(.08))} className="dc-front"/>
         {s.cooling&&s.cooling!=='air'&&<circle cx={X(r.x+r.w/2)} cy={Y(r.y+r.d/2)} r={Math.max(2,S(.12))} className={`dc-liq ${s.cooling}`}/>}
         {showLabels&&<text x={X(r.x+r.w/2)} y={Y(r.y+r.d/2)+(s.cooling&&s.cooling!=='air'?-S(.18):3)} textAnchor="middle" className="dc-cablabel">{s.label}</text>}
         {showLabels&&S(r.w)>=44&&(isLive?null:layers.has('power')&&<text x={X(r.x+r.w/2)} y={Y(r.y+r.d/2)+13} textAnchor="middle" className="dc-cabsub">{Math.max(rc.kW,rc.designKW)} kW</text>)}
         <title>{`${s.label} · ${cab?.model}\n${Math.max(rc.kW,rc.designKW)} kW · inlet ${rc.inletC} °C · ${rc.uUsed}/${rc.uTotal} U`}</title>
        </g>;})}
      </g>;})}
</>])),[model,view,layers,sel,c,showLabels,tool,isLive,issueKey,msel,nav,mode]); // eslint-disable-line react-hooks/exhaustive-deps
 // unit readout badges straight from telemetry (no facility-unit build per tick)
 const badges=useMemo(()=>{if(!live||S(.6)<10)return [];const t=sim.tel,out:{x:number;y:number;w?:number;d?:number;below?:boolean;text:string;color:string}[]=[],col=(bad:boolean,warn:boolean)=>bad?'#ef4444':warn?'#f59e0b':'#22c55e';
  for(const h of model.halls){for(const u of h.crah){const r=t.crah.find(x=>x.id===u.id),cr=crahRect(u);if(r)out.push({x:cr.x,y:cr.y,w:cr.w,d:cr.d,below:cr.y<h.y+h.d/2,text:`${r.supplyC}°`,color:col(!r.ok,r.supplyC>27)});}
   for(const cd of h.cdus??[]){const r=t.cdus.find(x=>x.id===cd.id);if(r)out.push({x:cd.x,y:cd.y,text:`${r.supplyC}°`,color:col(r.pumpsOk===0||r.leak,r.pumpsOk<r.pumps)});}
   for(const p of h.pdus){const r=t.feeds.find(x=>x.id===p.id);if(r)out.push({x:p.x,y:p.y,text:`${r.pct}%`,color:col(r.lost||r.tripped,r.pct>80)});}}
  return out;},[live,sim.tel,model,view.s]); // eslint-disable-line react-hooks/exhaustive-deps
 const rubber=drag&&!drag.pan&&!drag.move&&!drag.box?{x:Math.min(drag.start[0],drag.cur[0]),y:Math.min(drag.start[1],drag.cur[1]),w:Math.abs(drag.cur[0]-drag.start[0]),d:Math.abs(drag.cur[1]-drag.start[1])}:undefined;
 return <div className="dc-root">
  <div className={`dc-toolbar${toolsOpen?' open':' compact'}`}>
   <button className="dc-more" onClick={()=>setToolsOpen(x=>!x)} aria-expanded={toolsOpen} title={toolsOpen?'Fold the toolbar into one row':'Show every tool on wrapped rows'}>{toolsOpen?'▴ Fewer':'▾ All tools'}</button>
   <div className="dc-group"><span className="dc-seg"><button className={mode==='design'?'on':''} onClick={()=>{setMode('design');setNotice('');onMessage?.('');}}>Design</button><button className={mode==='monitor'?'on':''} onClick={()=>{setMode('monitor');setBuildSeq(false);setNotice('');onMessage?.('');setTool('select');setLayers(l=>new Set([...l,'heat','airflow']));}}>Monitor</button><button className={mode==='bringup'?'on':''} onClick={()=>{setMode('bringup');setNotice('');onMessage?.('');setTool('select');}}>Bring-up</button></span></div>
   {mode==='design'&&show3D&&render3D&&!buildSeq&&<div className="dc-group"><span className="dc-lbl">Hall</span><select value={hall?.id} onChange={e=>setHallId(e.target.value)}>{model.halls.map(h=><option key={h.id} value={h.id}>{h.name}</option>)}</select><span className="dc-seg dc-dim" role="group" aria-label="View"><button className={!show3D||buildSeq?'on':''} aria-pressed={!show3D||buildSeq} onClick={()=>setShow3D(false)} title="2D floor plan with every tool">2D</button><button className={show3D&&!buildSeq?'on':''} aria-pressed={show3D&&!buildSeq} disabled={buildSeq} onClick={()=>setShow3D(true)} title={buildSeq?'The construction sequence is 2D: close it to use the 3D hall':'3D view of this hall'}>3D</button></span></div>}
   {mode==='design'&&!(show3D&&render3D&&!buildSeq)&&<>
   <div className="dc-group dc-palette"><span className="dc-lbl">Drag a cabinet</span>{([['apc-ar3100','600 × 1070'],['apc-ar3300','600 × 1200'],['vertiv-vr3300','800 × 1100'],['cpi-f-series-45','800 × 1200'],['ocp-orv3','ORv3 600 × 1068'],['nvidia-gb300-nvl72','NVL72 600 × 1200']] as [string,string][]).map(([k,l])=><button key={k} className={`dc-chip${dragCab?.cab===k?' on':''}`} title={`${CABINETS[k].vendor} ${CABINETS[k].model} — drag onto the floor`} onPointerDown={e=>{e.preventDefault();setDragCab({cab:k});setNotice('Drop it at a row end to extend the row, or in open floor to start a paired row.');}}><i style={{width:CABINETS[k].widthMm/80,height:CABINETS[k].depthMm/80}}/>{l}</button>)}
    <button className={buildSeq?'on':''} onClick={()=>{setShow3D(false);setBuildSeq(x=>!x);}} title="Animated construction sequence for this hall (full screen)">Watch it get built</button></div>
   <div className="dc-group">{TOOLS.map(t=><button key={t.id} className={tool===t.id?'on':''} title={t.hint} onClick={()=>{setTool(t.id);setTrayPts([]);setNotice('');}}>{t.label}</button>)}
    {tool==='tray'&&<select value={trayKind} onChange={e=>setTrayKind(e.target.value as TrayKind)}>{(Object.keys(TRAYS) as TrayKind[]).filter(k=>k!=='busway').map(k=><option key={k} value={k}>{TRAYS[k].label}</option>)}</select>}</div>
   <div className="dc-group dc-adv"><span className="dc-lbl">Hall</span><select value={hall?.id} onChange={e=>setHallId(e.target.value)}>{model.halls.map(h=><option key={h.id} value={h.id}>{h.name}</option>)}</select>
    <span className="dc-lbl">Containment</span><select value={hall?.containment} onChange={e=>setHall(h=>{h.containment=e.target.value as DcHall['containment'];},`${hall.name}: ${e.target.value} containment.`)}><option value="hot">Hot aisle</option><option value="cold">Cold aisle</option><option value="none">None</option></select>
    <span className="dc-lbl">Cooling</span><select value={hall?.coolingType} onChange={e=>change(setHallCooling(board,siteId,hall.id,e.target.value as CoolingType),`${hall.name}: ${COOLING_TYPES[e.target.value as CoolingType].label}${e.target.value==='crah-raised-floor'?` — ${readDc(dcSite(setHallCooling(board,siteId,hall.id,e.target.value as CoolingType),siteId))?.halls.find(x=>x.id===hall.id)?.raisedFloorMm??600} mm raised floor with 56 % grates in the cold aisles (change them under Floor tiles).`:'.'}`)}>{Object.entries(COOLING_TYPES).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}</select>
    <span className="dc-lbl">Redundancy</span><select value={model.electrical.topology} onChange={e=>change(setRedundancy(board,siteId,e.target.value as Topology),`Power topology ${e.target.value}: UPS, generators and feeds resized.`)}>{(Object.keys(TOPOLOGIES) as Topology[]).map(k=><option key={k} value={k}>{k}</option>)}</select></div>
   <div className="dc-group dc-adv-row"><span className="dc-lbl">Add row</span><select value={rowForm.cabinet} onChange={e=>setRowForm(f=>({...f,cabinet:e.target.value}))}>{CABINET_KEYS.map(k=><option key={k} value={k}>{CABINETS[k].model}</option>)}</select>
    <input type="number" min={1} max={40} value={rowForm.count} title="Cabinets" onChange={e=>setRowForm(f=>({...f,count:+e.target.value}))}/><input type="number" min={1} max={150} value={rowForm.kW} title="kW per rack" onChange={e=>setRowForm(f=>({...f,kW:+e.target.value}))}/><span className="dc-unit">kW</span>
    <button onClick={()=>{const nb=addRow(board,siteId,hall.id,rowForm),added=(readDc(dcSite(nb,siteId))?.halls.find(h=>h.id===hall.id)?.rows.length??0)-hall.rows.length;change(nb,added?`Added ${added===2?'a row pair':'a row'} of ${rowForm.count} ${CABINETS[rowForm.cabinet].model} to ${hall.name} — fronts face the shared cold aisle${hall.containment!=='none'?`, ${hall.containment}-aisle containment extended`:''}.`:'No free row letters (A–Z) left.');}}>+ Row pair</button>
    <button title="Add a pair of GB300 NVL72-class liquid-cooled rows (~135 kW/rack) with in-row CDUs (N+1)" onClick={()=>{const n=Math.min(8,rowForm.count),nb=addAiRow(board,siteId,hall.id,{count:n}),nh=readDc(dcSite(nb,siteId))?.halls.find(x=>x.id===hall.id),rows=(nh?.rows.length??0)-hall.rows.length,cdus=(nh?.cdus?.length??0)-(hall.cdus?.length??0);change(nb,rows?`Added ${rows} AI row${rows>1?'s':''} (${rows*n} GB300 NVL72-class racks, ~135 kW each, 4 × 415 V 3Φ 60 A PDUs per side) with ${cdus} in-row CDUs (N+1); UPS, generators, floor PDUs and cooling re-sized.`:'No free row letters left.');}}>+ AI row</button>
    <button onClick={()=>change(autoRouteTrunks(board,siteId),`Routed ${c.fibre.trunks.length} trunk(s) along the fibre raceway.`)}>Auto-route trunks</button>
    <button onClick={()=>change(adoptBoardRacks(board,siteId),'Placed unplaced board racks into rows by row letter.')} title="Put existing board racks (e.g. from the planner) onto the floor">Adopt racks</button>
    {render3D&&<span className="dc-seg dc-dim" role="group" aria-label="View"><button className={!show3D||buildSeq?'on':''} aria-pressed={!show3D||buildSeq} onClick={()=>setShow3D(false)} title="2D floor plan with every tool">2D</button><button className={show3D&&!buildSeq?'on':''} aria-pressed={show3D&&!buildSeq} disabled={buildSeq} onClick={()=>setShow3D(true)} title={buildSeq?'The construction sequence is 2D: close it to use the 3D hall':'3D view of this hall'}>3D</button></span>}<span className="dc-seg"><button onClick={fitAll} title="Fit every hall">Fit halls</button><button onClick={fit} title="Fit the selected hall">Hall</button><button onClick={fitSite} title="Whole site incl. MMR, plant and generator yard">Site</button></span><button className={panelOpen?'on':''} onClick={()=>setPanelOpen(x=>!x)} title="Show or hide the engineering panel">Panel</button></div>
   {hall.raisedFloorMm&&<div className="dc-group"><span className="dc-lbl">Floor tiles</span><select value={perfTilesOf(hall)!.openPct} title="Airflow tile in front of each cabinet" onChange={e=>change(setPerfTiles(board,siteId,hall.id,{openPct:+e.target.value as PerfOpenPct,perRack:perfTilesOf(hall)!.perRack}),`Cold-aisle tiles: ${TILE_AIRFLOW[+e.target.value as PerfOpenPct].label} (≈${TILE_AIRFLOW[+e.target.value as PerfOpenPct].cfm} CFM each).`)}><option value={25}>25 % perforated (≈500 CFM)</option><option value={56}>56 % grate (≈1500 CFM)</option></select><select value={perfTilesOf(hall)!.perRack} title="Tiles per cabinet" onChange={e=>change(setPerfTiles(board,siteId,hall.id,{openPct:perfTilesOf(hall)!.openPct,perRack:+e.target.value}),`${e.target.value} airflow tile(s) per cabinet.`)}>{[0,1,2].map(n=><option key={n} value={n}>{n} per cabinet</option>)}</select></div>}
   </>}
   {mode==='bringup'&&<div className="dc-group"><span className="dc-seg"><button onClick={fitAll}>Fit halls</button><button onClick={fitSite}>Site</button></span><button className={panelOpen?'on':''} onClick={()=>setPanelOpen(x=>!x)}>Panel</button></div>}
   {mode==='monitor'&&<div className="dc-group"><span className="dc-seg"><button onClick={fitAll}>Fit halls</button><button onClick={fit}>Hall</button><button onClick={fitSite}>Site</button></span>{render3D&&<span className="dc-seg dc-dim" role="group" aria-label="View"><button className={!show3D||buildSeq?'on':''} aria-pressed={!show3D||buildSeq} onClick={()=>setShow3D(false)} title="2D floor plan with every tool">2D</button><button className={show3D&&!buildSeq?'on':''} aria-pressed={show3D&&!buildSeq} disabled={buildSeq} onClick={()=>setShow3D(true)} title={buildSeq?'The construction sequence is 2D: close it to use the 3D hall':'3D view of this hall'}>3D</button></span>}<button className={panelOpen?'on':''} onClick={()=>setPanelOpen(x=>!x)}>Panel</button></div>}
  </div>
  <div className="dc-body">
   <div className="dc-canvas" style={{['--dc-inset' as string]:`${insetLeft}px`}}>
    {cabMenu&&<CabinetMenu board={board} model={model} slotId={cabMenu.slotId} x={cabMenu.x} y={cabMenu.y} close={()=>setCabMenu(null)} onOpenRack={onOpenRack} onSelect={id=>{setShow3D(false);setSel(id);setMsel(new Set([id]));}} onOpenDevice={onOpenDevice}/>}
    {buildSeq&&mode==='design'&&<DcBuildSeq board={board} model={model} hallId={hall.id} onClose={()=>setBuildSeq(false)}/>}{show3D&&render3D&&!buildSeq?<div className="dc-3d">{render3D(hall.id)}</div>:<>
    {(()=>{const zs=zoneRects(),H=svgRef.current?.clientHeight??0,W=svgRef.current?.clientWidth??0;const off=zs.filter(z=>Y(z.y)>H-24||X(z.x)>W-24||Y(z.y+z.d)<0||X(z.x+z.w)<0);return H&&off.length&&!show3D?<button className="dc-below" onClick={fitSite} title="Fit the whole site: halls and support spaces">{Y(off[0].y)>H-24?'↓':'↗'} {off.length} support space{off.length>1?'s':''} off screen (Meet-me room, NOC, plant) — show site</button>:null;})()}
    <svg ref={svgRef} data-nav={nav} className={`dc-svg tool-${tool}${nav==='pan'?' nav-pan':''}${mode==='monitor'?' live':''}${reduced?' reduced':''}${dragCab?' dragging':''}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={()=>hover.set(undefined)} onDoubleClick={()=>tool==='tray'&&finishTray()}>
     <defs>
      <pattern id="dc-tile" width={S(.6)} height={S(.6)} patternUnits="userSpaceOnUse" x={view.x} y={view.y}><path d={`M ${S(.6)} 0 L 0 0 0 ${S(.6)}`} fill="none" stroke="#dbe2e8" strokeWidth={1}/></pattern>
      <pattern id="dc-fence" width={8} height={8} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1={0} y1={0} x2={0} y2={8} stroke="#8b5cf6" strokeWidth={1} opacity={.35}/></pattern>
      <pattern id="dc-yard" width={10} height={10} patternUnits="userSpaceOnUse"><circle cx={2} cy={2} r={1} fill="#cbd5e1"/></pattern>
     </defs>
     <rect x={X(0)} y={Y(0)} width={S(site.w)} height={S(site.h)} className="dc-site"/>
     {(site.zones??[]).filter(z=>z.kind!=='hall'&&z.kind!=='row').map(z=><g key={z.id}><rect x={X(z.x)} y={Y(z.y)} width={S(z.w)} height={S(z.h)} className={`dc-zone z-${z.kind}`} fill={z.kind==='yard'?'url(#dc-yard)':undefined}/>{<text x={X(z.x)+8} y={Y(z.y)+16} className="dc-zlabel">{S(z.w)>z.name.length*6.8+16?z.name:z.name.replace(/ \(.*\)$/,'').slice(0,Math.max(3,Math.floor((S(z.w)-16)/6.8)))}</text>}</g>)}
     <Plant model={model} c={c} site={site} X={X} Y={Y} S={S}/>
     {underLayer}
     {model.halls.map(h=><g key={h.id} className="dc-hall-over">
      {cabLayer.get(h.id)}
      {(h.cages??[]).map(cg=><g key={cg.id} pointerEvents="none"><rect x={X(cg.rect.x)} y={Y(cg.rect.y)} width={S(cg.rect.w)} height={S(cg.rect.d)} className="dc-cage" fill="url(#dc-fence)"/><text x={X(cg.rect.x)+6} y={Y(cg.rect.y+cg.rect.d)-6} className="dc-cagelabel">{cg.name} · {cg.tenant}</text></g>)}
      {layers.has('cooling')&&h.crah.map(u=><g key={u.id} {...(mode==='monitor'?{onPointerDown:(e:RPE<SVGGElement>)=>{e.stopPropagation();setUnitSel(u.id);setPanelOpen(true);},style:{cursor:'pointer'}}:{})} className={`dc-crah${live&&sim.tel.crah.find(c=>c.id===u.id)?.ok===false?' failed':''}${unitSel===u.id&&mode==='monitor'?' sel':''}`}>{(()=>{const cr=crahRect(u),z=serviceZone(h,'crah',cr);return <>{mode==='design'&&<rect x={X(z.x)} y={Y(z.y)} width={S(z.w)} height={S(z.d)} className="dc-service"><title>1.2 m service clearance (filters, coil, fans)</title></rect>}<rect x={X(cr.x)} y={Y(cr.y)} width={S(cr.w)} height={S(cr.d)}/>{S(cr.w)>=64&&<text x={X(cr.x+cr.w/2)} y={Y(cr.y+cr.d/2)+4} textAnchor="middle">CRAH {u.kW} kW</text>}</>;})()}<title>{COOLING_UNITS[u.model]?.vendor} {COOLING_UNITS[u.model]?.model}</title></g>)}
      {layers.has('liquid')&&(h.cdus??[]).length>0&&<g className="dc-liquid">
       {h.rows.filter(r=>r.racks.some(x=>x.cooling==='dlc'||x.cooling==='immersion')).map(r=>{const rr=rowRect(r),fy=r.facing==='south'?rr.y+rr.d+.15:rr.y-.15,x0=rr.x-.2,x1=rr.x+rr.w+.2;
        const lr=live?r.racks.map(x=>live.get(x.id)?.liquid).filter(Boolean):[],fl=lr.length?lr.reduce((a,x)=>a+(x!.flowLpm/Math.max(1,x!.designFlowLpm)),0)/lr.length:undefined,anim=live&&fl!==undefined?(fl>0.02?{animationDuration:`${(1.6/Math.max(.2,fl)).toFixed(2)}s`}:undefined):undefined,stop=live&&fl!==undefined&&fl<=.02;
        return <g key={`tcs-${r.id}`} pointerEvents="none"><line x1={X(x0)} y1={Y(fy)} x2={X(x1)} y2={Y(fy)} className={`dc-tcs sup${anim?' flow':''}${stop?' stopped':''}`} style={anim}/><line x1={X(x1)} y1={Y(fy+(r.facing==='south'?.12:-.12))} x2={X(x0)} y2={Y(fy+(r.facing==='south'?.12:-.12))} className={`dc-tcs ret${anim?' flow':''}${stop?' stopped':''}`} style={anim}/>
         {facilityOf(site,model).leakDetection&&Array.from({length:Math.max(2,Math.round(rr.w/1.2))},(_,i)=><circle key={i} cx={X(x0+(i+.5)*(x1-x0)/Math.max(2,Math.round(rr.w/1.2)))} cy={Y(fy+(r.facing==='south'?.06:-.06))} r={2} className="dc-leak"/>)}</g>;})}
      </g>}
       {(layers.has('cooling')||layers.has('liquid'))&&(h.cdus??[]).map(cd=>{const sp=CDUS[cd.model],w=(sp?.widthMm??600)/1000,d=(sp?.depthMm??1200)/1000,lv=live?sim.tel.cdus.find(x=>x.id===cd.id):undefined,bad=lv&&(lv.pumpsOk===0||lv.leak);
        return <g key={cd.id} {...(mode==='monitor'?{onPointerDown:(e:RPE<SVGGElement>)=>{e.stopPropagation();setUnitSel(cd.id);setPanelOpen(true);},style:{cursor:'pointer'}}:{})} className={`dc-cdu${bad?' failed':lv&&lv.pumpsOk<lv.pumps?' warn':''}`}><rect x={X(cd.x)} y={Y(cd.y)} width={S(w)} height={S(d)}/>{S(w)>=22&&<text x={X(cd.x+w/2)} y={Y(cd.y+d/2)+4} textAnchor="middle">CDU</text>}<title>{`${sp?.vendor??''} ${sp?.model??cd.model} · ${cd.kW} kW${lv?` · ${lv.loadPct} % · ${lv.flowLpm} L/min · ${lv.supplyC}→${lv.returnC} °C`:''}`}</title></g>;})}
      {h.rows.filter(r=>r.role).map(r=>{const rr=rowRect(r),cx=Math.min(rr.x,...(h.cdus??[]).filter(c=>c.row===r.name).map(c=>c.x));return <text key={`role-${r.id}`} x={X(cx)-8} y={Y(rr.y+rr.d/2)+16} textAnchor="end" className={`dc-role r-${r.role}`}>{r.role==='network'?'NET':r.role==='ai'?'AI':(r.role??'').toUpperCase()}</text>;})}
      {layers.has('cabling')&&S(.6)>=18&&h.rows.flatMap(r=>r.racks.map(x=>{const k=spc.get(x.id);if(!k||k==='EDA')return null;const rc=rackCalc.get(x.id)!;return <text key={`sp-${x.id}`} x={X(rc.rect.x+rc.rect.w/2)} y={Y(r.facing==='south'?rc.rect.y:rc.rect.y+rc.rect.d)+(r.facing==='south'?-3:11)} textAnchor="middle" className={`dc-spacetag k-${k}`}>{k}</text>;}))}
      {layers.has('power')&&<>{h.busways.map(b=><g key={b.id} pointerEvents="none"><polyline points={b.path.map(p=>`${X(p[0])},${Y(p[1])}`).join(' ')} className="dc-busway"/>{b.path.length>1&&Array.from({length:b.tapOffs},(_,i)=>{const [a,z]=b.path,t=(i+.5)/b.tapOffs;return <rect key={i} x={X(a[0]+(z[0]-a[0])*t)-2.5} y={Y(a[1]+(z[1]-a[1])*t)-2.5} width={5} height={5} className="dc-tap"/>;})}</g>)}
       {h.pdus.map(p=><g key={p.id} {...(mode==='monitor'?{onPointerDown:(e:RPE<SVGGElement>)=>{e.stopPropagation();setUnitSel(p.id);setPanelOpen(true);},style:{cursor:'pointer'}}:{})} className={`dc-pdu side-${p.side}${unitSel===p.id&&mode==='monitor'?' sel':''}`}>{mode==='design'&&(()=>{const z=serviceZone(h,p.kind==='rpp'?'rpp':'pdu',{x:p.x,y:p.y,w:.8,d:1.2});return <rect x={X(z.x)} y={Y(z.y)} width={S(z.w)} height={S(z.d)} className="dc-service"><title>1.0 m electrical working space (NEC 110.26)</title></rect>;})()}<rect x={X(p.x)} y={Y(p.y)} width={S(.8)} height={S(1.2)}/><text x={X(p.x+.4)} y={Y(p.y+.6)+4} textAnchor="middle">{p.kind==='rpp'?'RPP':'PDU'}-{p.side}{h.pdus.filter(x=>x.side===p.side&&x.kind===p.kind).indexOf(p)+1}</text><title>{p.id}: {c.feeds.find(f=>f.id===p.id)?`${c.feeds.find(f=>f.id===p.id)!.normalPct} % normal / ${c.feeds.find(f=>f.id===p.id)!.failoverPct} % on failover`:''}</title></g>)}</>}
     </g>)}
     {layers.has('facility')&&(()=>{const f=facilityOf(site,model),mmr=model.mmr.rect,mx=mmr.x+mmr.w/2,my=mmr.y;return <g className="dc-facility" pointerEvents="none">
      {f.entrances.map((e,i)=>{const ty=mmr.y+mmr.d*(i?.75:.25),side=e.x<=mmr.x?mmr.x:mmr.x+mmr.w,horiz=Math.abs(e.y-ty)<mmr.d||e.x<=.5||e.x>=site.w-.5;const d=horiz?`M ${X(e.x)} ${Y(e.y)} L ${X(e.x)} ${Y(ty)} L ${X(side)} ${Y(ty)}`:`M ${X(e.x)} ${Y(e.y)} L ${X(e.x)} ${Y(ty)} L ${X(side)} ${Y(ty)}`;return <g key={e.id}><path d={d} className={`dc-conduit e${i}`}/><circle cx={X(e.x)} cy={Y(e.y)} r={7} className={`dc-entrance e${i}`}/><text x={X(e.x)} y={Y(e.y)+4} textAnchor="middle" className="dc-entrance-t">{String.fromCharCode(65+i)}</text><title>{`${e.name} · ${e.carriers.join(', ')} · ${e.conduits} conduits`}</title>{e.x>.5&&<text x={X(e.x)-10} y={Y(e.y)-10} textAnchor="end" className="dc-fac-l">{e.name} · {e.carriers.join(', ')}</text>}</g>;})}
      {f.grounding.tmgb&&<g><rect x={X(f.grounding.tmgb.x)-6} y={Y(f.grounding.tmgb.y)-4} width={12} height={8} className="dc-gnd"/><text x={X(f.grounding.tmgb.x)+9} y={Y(f.grounding.tmgb.y)+4} className="dc-fac-l g">TMGB</text></g>}
      {f.grounding.tgbs.map(g=><g key={g.hallId}><rect x={X(g.x)-5} y={Y(g.y)-3} width={10} height={6} className="dc-gnd"/><text x={X(g.x)+8} y={Y(g.y)+4} className="dc-fac-l g">TGB</text>{f.grounding.tmgb&&<line x1={X(g.x)} y1={Y(g.y)} x2={X(f.grounding.tmgb.x)} y2={Y(f.grounding.tmgb.y)} className="dc-tbb"/>}</g>)}
      {model.halls.map(h=><g key={`sec-${h.id}`}>{f.security.mantrap&&<g><rect x={X(h.x+h.w/2-.6)} y={Y(h.y+h.d)-4} width={S(1.2)} height={8} className="dc-mantrap"/><text x={X(h.x+h.w/2)} y={Y(h.y+h.d)+16} textAnchor="middle" className="dc-fac-l s">Mantrap</text></g>}
       {f.fire.vesda&&<line x1={X(h.x+.6)} y1={Y(h.y+.6)} x2={X(h.x+h.w-.6)} y2={Y(h.y+.6)} className="dc-vesda"/>}</g>)}
     </g>;})()}
     {layers.has('cabling')&&c.fibre.trunks.map(t=><polyline key={t.id} points={t.path.map(p=>`${X(p[0])},${Y(p[1])}`).join(' ')} className="dc-trunk"><title>{`${t.fromName} ↔ ${t.toName}: ${t.type}, ${t.lengthM} m`}</title></polyline>)}
     {rubber&&<rect x={X(rubber.x)} y={Y(rubber.y)} width={S(rubber.w)} height={S(rubber.d)} className="dc-rubber"/>}
     {drag?.box&&(()=>{const cr=drag.cur[0]<drag.start[0],x=Math.min(drag.start[0],drag.cur[0]),y=Math.min(drag.start[1],drag.cur[1]);return <rect className={`dc-marquee ${cr?'crossing':'window'}`} x={X(x)} y={Y(y)} width={S(Math.abs(drag.cur[0]-drag.start[0]))} height={S(Math.abs(drag.cur[1]-drag.start[1]))}/>;})()}
     {drag?.move?.moved&&(()=>{const dx=snapTiles(drag.cur[0]-drag.start[0]),dy=snapTiles(drag.cur[1]-drag.start[1]),chk=canMoveRows(model,drag.move.ids,dx,dy),rows=rowsOfSlots(model,drag.move.ids).flatMap(e=>e.rows);
      return <g className={`dc-moveghost${chk.ok||(!dx&&!dy)?'':' bad'}`}>{rows.map(r=>{const rr=rowRect(r);return <rect key={r.id} x={X(rr.x+dx)} y={Y(rr.y+dy)} width={S(rr.w)} height={S(rr.d)} rx={2}/>;})}{(dx||dy)?<text x={X(rowRect(rows[0]).x+dx)} y={Y(rowRect(rows[0]).y+dy)-6}>{chk.ok?`${Math.round(Math.hypot(dx,dy)/.6)} tile${Math.round(Math.hypot(dx,dy)/.6)===1?'':'s'}`:chk.why}</text>:null}</g>;})()}
     {trayPts.length>0&&<polyline points={trayPts.map(p=>`${X(p[0])},${Y(p[1])}`).join(' ')} className="dc-tray-draft"/>}
    </svg>
    {msel.size>1&&mode==='design'&&!show3D&&<div className="align-bar sel-bar dc-selbar" role="toolbar" aria-label="Arrange selection">
     <span className="sb-count"><b>{msel.size}</b> selected <small>· {rowsOfSlots(model,msel).reduce((n,e)=>n+e.rows.length,0)} row{rowsOfSlots(model,msel).reduce((n,e)=>n+e.rows.length,0)===1?'':'s'}</small></span>
     <span className="sb-hint">Drag one to move its row{rowsOfSlots(model,msel).reduce((n,e)=>n+e.rows.length,0)===1?'':'s'} (0.6 m tiles)</span>
     <button className="sb-del" onClick={deleteSel} title="Delete (Del / Backspace) — Undo with Ctrl+Z">Delete</button>
     <button onClick={()=>{setMsel(new Set());setSel(undefined);}} aria-label="Clear selection" title="Clear selection (Esc)">×</button>
    </div>}
    <svg className="dc-ghostlayer" aria-hidden="true">{focusHL.map((r,i)=><g key={i} className={`dc-focus${reduced?' still':''}`}><rect x={X(r.x)-4} y={Y(r.y)-4} width={S(r.w)+8} height={S(r.d)+8} rx={6}/>{i===0&&<text x={X(r.x)-2} y={Y(r.y)-9}>{r.label}</text>}</g>)}{dragCab&&<GhostSvg store={ghost} X={X} Y={Y} S={S} reduced={reduced}/>}<HoverBox store={hover} rect={(id:string)=>rackCalc.get(id)?.rect} X={X} Y={Y} S={S}/></svg>
    {mode==='monitor'&&<DcAirflow m={model} tel={sim.tel} view={view} on={layers.has('airflow')} reduced={reduced} heat={layers.has('heat')} labels={showLabels} badges={badges}/>}
    <Legend layers={layers} toggle={toggle} open={legendOpen} setOpen={setLegendOpen}/>
    {mode==='monitor'?<ClockBar sim={sim}/>:<div className="dc-hint">{dragCab?<GhostHint store={ghost} fallback={notice}/>:notice&&tool!=='select'?<span className="dc-notice">{notice}</span>:TOOLS.find(t=>t.id===tool)?.hint}{tool==='tray'&&trayPts.length>1&&<button onClick={finishTray}>Finish tray</button>}</div>}
    {selRack&&mode==='design'&&<Callout r={selRack} X={X} Y={Y} S={S} board={board} onOpenRack={onOpenRack} onOpenDevice={onOpenDevice} close={()=>setSel(undefined)}
      onSlot={(fn,msg)=>setSlot(selRack.slotId,fn,msg)} slot={allSlots(model).find(p=>p.slot.id===selRack.slotId)!.slot}/>}
    {(()=>{const svgW=svgRef.current?.clientWidth||900,svgH=svgRef.current?.clientHeight||600,s=Math.max(1,view.s);
     const hb=model.halls.length?bounds(model.halls):{x:0,y:0,w:site.w,d:site.h};
     const b={minX:Math.min(-1,hb.x),maxX:Math.max(site.w+1,hb.x+hb.w),minY:Math.min(-1,hb.y),maxY:Math.max(site.h+1,hb.y+hb.d)};
     return <CanvasScrollbars label="Data center floor plan" bounds={b} viewX={-view.x/s} viewY={-view.y/s} viewW={svgW/s} viewH={svgH/s} onScrollTo={(nx,ny)=>{if(gest.current){clearTimeout(gest.current.timer);gest.current=null;for(const el of layersOf())(el as HTMLElement).style.transform='';}setView(v=>({...v,x:-nx*v.s,y:-ny*v.s}));}}/>;})()}
    </>}
    {!(buildSeq&&mode==='design')&&<DcCoach mode={show3D&&render3D&&mode==='design'?'3d':mode} tool={dragCab?'palette':tool}/>}
   </div>
   {panelOpen&&mode==='bringup'&&<BringupPanel board={board} siteId={siteId} onChange={change} onOpenGuide={onOpenGuide}/>}
   {panelOpen&&mode==='monitor'&&<MonitorPanel board={board} siteId={siteId} sim={sim} selSlot={sel} setSel={setSel} onOpenRack={onOpenRack} onChange={change} unitSel={unitSel} setUnitSel={setUnitSel}/>}
   {panelOpen&&mode==='design'&&!(show3D&&render3D)&&<Dashboard board={board} siteId={siteId} onChange={change} c={c} iss={iss} model={model} tab={tab} setTab={setTab} pick={id=>{setSel(id);}} expert={expert} setExpert={expertProp===undefined?setExpert:undefined}/>}
  </div>
 </div>;
}

/** Contained aisles from geometry: cold = between a south-facing row and the north-facing row across its front;
    hot = behind rows (shared by the two rows that back onto it). Pairs added later extend the containment. */
function containedAisles(h:DcHall):{x:number;y:number;w:number;d:number;kind:'hot'|'cold'}[]{
 if(h.containment==='none')return [];const out:{x:number;y:number;w:number;d:number;kind:'hot'|'cold'}[]=[];
 for(const a of h.rows){const ra=rowRect(a);
  if(h.containment==='cold'&&a.facing==='south'){const y0=ra.y+ra.d,b=h.rows.find(r=>r.facing==='north'&&Math.abs(rowRect(r).y-(y0+COLD_AISLE_M))<.15);
   const x=b?Math.min(ra.x,rowRect(b).x):ra.x,x1=b?Math.max(ra.x+ra.w,rowRect(b).x+rowRect(b).w):ra.x+ra.w;out.push({x,y:y0,w:x1-x,d:COLD_AISLE_M,kind:'cold'});}
  if(h.containment==='hot'){const y=a.facing==='south'?ra.y-HOT_AISLE_M:ra.y+ra.d,dup=out.find(o=>Math.abs(o.y-y)<.15);
   if(dup){const x1=Math.max(dup.x+dup.w,ra.x+ra.w);dup.x=Math.min(dup.x,ra.x);dup.w=x1-dup.x;}else out.push({x:ra.x,y,w:ra.w,d:HOT_AISLE_M,kind:'hot'});}
 }
 return out;
}
function Containment({h,X,Y,S}:{h:DcHall;X:(m:number)=>number;Y:(m:number)=>number;S:(m:number)=>number}){
 return <g pointerEvents="none">{containedAisles(h).map((a,i)=><g key={i}><rect x={X(a.x)} y={Y(a.y)} width={S(a.w)} height={S(a.d)} className={`dc-contain ${a.kind}`}/><line x1={X(a.x)} y1={Y(a.y)} x2={X(a.x)} y2={Y(a.y+a.d)} className={`dc-door ${a.kind}`}/><line x1={X(a.x+a.w)} y1={Y(a.y)} x2={X(a.x+a.w)} y2={Y(a.y+a.d)} className={`dc-door ${a.kind}`}/></g>)}</g>;
}

function Plant({model,c,site,X,Y,S}:{model:DcModel;c:DcCalc;site:import('../board.ts').Site;X:(m:number)=>number;Y:(m:number)=>number;S:(m:number)=>number}){
 const fit=(t:string,zw:number)=>{const n=Math.max(4,Math.floor((S(zw)-14)/6.2));return t.length>n?t.slice(0,n-1)+'…':t;};
 const z=(k:string)=>site.zones?.find(x=>x.kind===k);const mmr=site.zones?.find(x=>x.id==='mmr')??z('mmr'),el=site.zones?.find(x=>x.id==='electrical')??z('power'),me=z('cooling'),yard=z('yard');
 return <g className="dc-plant" pointerEvents="none">
  {mmr&&model.mmr.carriers.map((cr,i)=><text key={cr.name} x={X(mmr.x)+8} y={Y(mmr.y)+34+i*15}>{fit(`◆ ${cr.name} · ${cr.demarc} · ${cr.crossConnects} XC`,mmr.w)}</text>)}
  {el&&<><text x={X(el.x)+8} y={Y(el.y)+34}>{fit(`UPS ${c.ups.installed} × ${c.ups.model} (${c.ups.battery})`,el.w)}</text><text x={X(el.x)+8} y={Y(el.y)+49}>{fit(`${model.electrical.transformers} transformers · ${c.topology} · ${c.feeds.length} floor PDUs`,el.w)}</text></>}
  {me&&<text x={X(me.x)+8} y={Y(me.y)+34}>{fit(`${c.chiller.installed} × ${c.chiller.tons} t chillers · ${model.mechanical.towers} towers`,me.w)}</text>}
  {yard&&<text x={X(yard.x)+8} y={Y(yard.y)+34}>{fit(`${c.generator.installed} × ${c.generator.model} · ${c.generator.fuelHours} h fuel`,yard.w)}</text>}
 </g>;
}

function Legend({layers,toggle,open,setOpen}:{layers:Set<Layer>;toggle:(l:Layer)=>void;open:boolean;setOpen:(v:boolean)=>void}){
 return <div className={`dc-legend${open?' open':''}`} onPointerDown={e=>e.stopPropagation()}>
  <button className="dc-legend-h" onClick={()=>setOpen(!open)} aria-expanded={open}>Layers <span className="dc-legend-dots">{LAYERS.filter(l=>layers.has(l.id)).map(l=><i key={l.id} style={{background:l.swatch}}/>)}</span><span className="dc-caret">{open?'▴':'▾'}</span></button>
  {open&&<div className="dc-legend-body">{LAYERS.map(l=><label key={l.id}><input type="checkbox" checked={layers.has(l.id)} onChange={()=>toggle(l.id)}/><i style={{background:l.swatch}}/>{l.label}</label>)}
  <div className="dc-legend-keys"><span><i className="k cold"/>Cold aisle</span><span><i className="k hot"/>Hot aisle</span><span><i className="k front"/>Cabinet front</span><span><i className="k fibre"/>Fibre raceway</span><span><i className="k ladder-rack"/>Ladder rack</span><span><i className="k trunk"/>Trunk</span><span><i className="k bus"/>Busway</span><span><i className="k pa"/>Feed A</span><span><i className="k pb"/>Feed B</span></div></div>}</div>;
}

function Callout({r,X,Y,S,board,slot,onOpenRack,onOpenDevice,onSlot,close}:{r:RackCalc;X:(m:number)=>number;Y:(m:number)=>number;S:(m:number)=>number;board:Board;slot:import('./model.ts').DcRackSlot;onOpenRack:(id:string)=>void;onOpenDevice:(id:string)=>void;onSlot:(fn:(s:import('./model.ts').DcRackSlot)=>void,msg:string)=>void;close:()=>void}){
 const devs=r.rackId?board.devices.filter(d=>d.rack===r.rackId).sort((a,b)=>b.unit-a.unit):[],cab=CABINETS[slot.cabinet];
 const sn=useMemo(()=>{if(!r.rackId)return undefined;try{return spaceName(board,r.rackId);}catch{return undefined;}},[board,r.rackId]);
 const bar=(p:number)=><span className="dc-bar"><i style={{width:`${Math.min(100,p)}%`,background:p>80?'#ef4444':p>60?'#f59e0b':'#22c55e'}}/></span>;
 return <div className="dc-callout" style={{left:X(r.rect.x+r.rect.w)+10,top:Math.max(8,Y(r.rect.y)-20)}} onPointerDown={e=>e.stopPropagation()}>
  <div className="dc-callout-h"><b>{sn&&sn.tia!=='EDA'?`${sn.local} · ${r.label}`:r.label}</b><span>{sn?`${sn.tia} · ${sn.title} — `:''}{cab?.vendor} {cab?.model}</span><button onClick={close} aria-label="Close">×</button></div>
  <div className="dc-kv"><span>U used</span><b>{r.uUsed} / {r.uTotal} U</b></div>
  <div className="dc-kv"><span>Load</span><b>{r.kW} kW live · {r.designKW} kW design</b></div>
  <div className="dc-kv"><span>Feed A</span><b>{bar(r.feedAPct)}{r.feedAPct} %</b></div>
  <div className="dc-kv"><span>Feed B</span><b>{r.feedB?<>{bar(r.feedBPct)}{r.feedBPct} %</>:'— none'}</b></div>
  <div className="dc-kv"><span>Inlet</span><b className={`risk-${r.risk}`}>{r.inletC} °C {r.risk!=='ok'?`(${r.risk})`:''}</b></div>
  <div className="dc-kv"><span>Weight</span><b title="Cabinet + device datasheet weights + cabling/PDU allowance">{r.weightKg} kg · {r.floorKgM2} kg/m² · {({datasheet:'datasheet weights',mixed:'partly estimated',estimate:'estimated',design:'design load'} as const)[r.weightSource]}</b></div>
  <div className="dc-kv"><span>Install</span><b className="dc-inst">{cab?.family==='two-post'?'Floor-anchored 2-post':'Casters → 4 levelling feet'} · {cab?.widthMm}×{cab?.depthMm} mm · baying kit · #6 AWG bond{(cab?.weightKg??0)>600?' · load-spreading plinth':''}</b></div>
  <div className="dc-edit"><label>kW design<input type="number" min={0} max={200} value={slot.kWDesign} onChange={e=>onSlot(s=>{s.kWDesign=+e.target.value;},`${r.label}: design ${e.target.value} kW.`)}/></label>
   <label>Cooling<select value={slot.cooling??'air'} onChange={e=>onSlot(s=>{s.cooling=e.target.value as typeof s.cooling;},`${r.label}: ${e.target.value} cooling.`)}><option value="air">Air</option><option value="rdhx">Rear-door HX</option><option value="dlc">Direct-to-chip</option><option value="immersion">Immersion</option></select></label>
   <button onClick={()=>onSlot(s=>{s.orientation=s.orientation==='front-cold'?'front-hot':'front-cold';},`${r.label}: cabinet turned.`)}>Turn cabinet</button></div>
  {devs.length>0&&<ul className="dc-devs">{devs.slice(0,8).map(d=><li key={d.id}><button onClick={()=>onOpenDevice(d.id)}>U{d.unit} · {d.name}</button></li>)}{devs.length>8&&<li className="dc-more">+{devs.length-8} more</li>}</ul>}
  {r.rackId?<button className="dc-primary" onClick={()=>onOpenRack(r.rackId!)}>Open rack</button>:<p className="dc-note">Planned position — no board rack yet.</p>}
 </div>;
}

type DTab='summary'|'fibre'|'cabling'|'facility'|'issues';
function Dashboard({c,iss,model,tab,setTab,pick,board,siteId,onChange,expert,setExpert}:{expert?:boolean;setExpert?:(v:boolean)=>void;c:DcCalc;iss:DcIssue[];model:DcModel;tab:DTab;setTab:(t:DTab)=>void;pick:(slotId:string)=>void;board:Board;siteId:string;onChange:DcFloorProps['onChange']}){
 const errs=iss.filter(i=>i.severity==='error').length,warns=iss.filter(i=>i.severity==='warn').length;
 const K=({l,v,s,tone}:{l:string;v:string;s?:string;tone?:'ok'|'warn'|'bad'})=><div className={`dc-kpi ${tone??''}`}><span>{l}</span><b>{v}</b>{s&&<small>{s}</small>}</div>;
 return <aside className="dc-side">
  <div className="dc-tabs dcm-tabs">{(['summary','fibre','cabling','facility','issues'] as const).map(t=><button key={t} className={tab===t?'on':''} onClick={()=>setTab(t)}>{t==='summary'?'Engineering':t==='fibre'?`Fibre (${c.fibre.trunks.length})`:t==='cabling'?'Cabling':t==='facility'?'Facility':<>Issues {errs>0&&<em className="bad">{errs}</em>}{warns>0&&<em className="warn">{warns}</em>}</>}</button>)}</div>
  {tab==='summary'&&<div className="dc-dash">
   <div className="dc-kpis"><K l="IT load (live)" v={`${c.itLoadKW} kW`} s={`design ${c.designKW} kW`}/><K l="Per rack" v={`${c.perRackKW} kW`} s={`${c.racks.length} positions`}/>{c.itLoadKW>0?<K l="PUE (est.)" v={c.pue.toFixed(2)} s={`facility ${c.facilityKW} kW`} tone={c.pue<1.4?'ok':c.pue<1.6?'warn':'bad'}/>:<K l="PUE (est.)" v="—" s={c.designKW>0?`no IT load yet · ${c.pue.toFixed(2)} at design load`:'no IT load yet: PUE is undefined'}/>}{c.uTotal>0?<K l="Rack U" v={`${c.uPct} %`} s={`${c.uUsed} / ${c.uTotal} U`}/>:<K l="Rack U" v="—" s="no racks built yet: adopt or build racks"/>}</div>
   <h4>Power chain · {c.topology} <small>{tierStatus(dcSite(board,siteId),model).text}</small></h4>
   <table className="dc-table"><tbody>
    <tr><td>UPS</td><td>{c.ups.installed} × {c.ups.model}</td><td className={c.ups.installed<({N:1,'N+1':1,'2N':2,'2N+1':2}[c.topology]*c.ups.needed)?'bad':''}>{c.ups.installedKVA} kVA · need {c.ups.requiredKVA} kVA</td></tr>
    <tr><td>Runtime</td><td>{c.ups.battery}</td><td className={c.ups.runtimeMin<5?'warn':''}>{c.ups.runtimeMin} min</td></tr>
    <tr><td>Generators</td><td>{c.generator.installed} × {c.generator.model}</td><td>{c.generator.loadKW} kW · {c.generator.fuelHours} h fuel</td></tr>
    {(['A','B'] as const).map(side=>{const fs=c.feeds.filter(f=>f.side===side);if(!fs.length)return null;const worst=fs.reduce((a,f)=>f.failoverPct>a.failoverPct?f:a,fs[0]);return <tr key={side}><td>Feed {side}</td><td>{fs.length} floor PDU{fs.length>1?'s':''} · {Math.round(fs.reduce((a,f)=>a+f.normalKW,0))} kW</td><td className={worst.normalPct>80||worst.failoverPct>=100?'bad':worst.failoverPct>=80?'warn':''}>worst {labelOf(model,worst.id)}: {pct(worst.normalPct)} · failover {pct(worst.failoverPct)}</td></tr>;})}
   </tbody></table>
   <h4>Cooling</h4>
   <table className="dc-table"><tbody>
    <tr><td>Heat load</td><td>{c.coolingKW} kW</td><td>{c.coolingTons} tons</td></tr>
    <tr><td>Airflow</td><td colSpan={2}>{c.airflowCFM[0].toLocaleString()}–{c.airflowCFM[1].toLocaleString()} CFM</td></tr>
    <tr><td>CRAH</td><td>{c.crahInstalled} units · {c.crahCapacityKW} kW</td><td className={c.crahInstalled<c.crahNeeded+1?'warn':''}>need {c.crahNeeded}+1</td></tr>
    <tr><td>Chillers</td><td>{c.chiller.installed} × {c.chiller.tons} t</td><td>need {c.chiller.needed}</td></tr>
    <tr><td>Hottest inlet</td><td colSpan={2}>{Math.max(...c.racks.map(r=>r.inletC))} °C (ASHRAE 18–27 °C)</td></tr>
   </tbody></table>
   <h4>Structure &amp; pathways</h4>
   <table className="dc-table"><tbody>
    <tr><td>Floor</td><td>max {c.maxFloorKgM2} kg/m²</td><td className={c.maxFloorKgM2>c.floorLimitKgM2?'bad':''}>limit {c.floorLimitKgM2}</td></tr>
    {c.trays.filter(t=>t.trunks||t.fillPct>TRAY_FILL_MAX_PCT).slice(0,6).map(t=><tr key={t.id}><td>Tray</td><td>{t.id.replace(/^tray-/,'')}</td><td className={t.fillPct>TRAY_FILL_MAX_PCT?'bad':''}>{t.fillPct} % fill</td></tr>)}
    <tr><td>Carriers</td><td colSpan={2}>{model.mmr.carriers.map(x=>x.name).join(', ')}</td></tr>
   </tbody></table>
  </div>}
  {tab==='fibre'&&<div className="dc-dash">
   {c.fibre.virtual&&<p className="dc-note">Racks are not on the floor yet — lengths use a virtual row layout. Use “Adopt racks”.</p>}
   {!c.fibre.trunks.length&&<p className="dc-note">No inter-rack optical links on the board yet.</p>}
   {c.fibre.trunks.length>0&&<div className="dc-scroll"><table className="dc-table dc-fibre"><thead><tr><th>Trunk</th><th>Trunk · cassette</th><th>Fibres</th><th>Length · loss</th></tr></thead><tbody>
    {c.fibre.trunks.map(t=><tr key={t.id}><td className="dc-trunkname">{t.fromName} ↔ {t.toName}<small>{t.links} link(s)</small></td><td>{t.fibreCount}f {t.type.includes('MPO-24')?'MPO-24':'MPO-12'}<small>{t.cassette.replace(/ \(.*\)$/,'').replace(' cassette','').replace(' adapter panel','')}</small></td><td>{t.fibresUsed}/{t.fibreCount} {t.fibre}</td><td>{t.lengthM} m<small>{t.lossDb} dB</small></td></tr>)}</tbody></table></div>}
   {c.fibre.links.length>0&&<><h4>Link budgets</h4><table className="dc-table"><thead><tr><th>Optic</th><th>Length / reach</th><th>Loss / budget</th></tr></thead><tbody>
    {c.fibre.links.slice(0,40).map(l=><tr key={l.cableId} className={l.problems.length?'bad':''}><td>{l.optic?.standard??l.cableType}</td><td>{l.lengthM} / {l.reachM} m</td><td>{l.fibres?`${l.lossDb} / ${l.budgetDb} dB`:'—'}</td></tr>)}</tbody></table></>}
  </div>}
  {tab==='cabling'&&<CablingTab board={board} siteId={siteId} model={model} c={c} onChange={onChange}/>}
  {tab==='facility'&&<FacilityTab board={board} siteId={siteId} model={model} onChange={onChange}/>}
  {tab==='issues'&&<div className="dc-dash">{setExpert&&<label className="dc-expert" title="Ceiling height, raised-floor point load, EPO, humidity / dew point, UPS ride-through vs generator start, cabinet anchors"><input type="checkbox" checked={Boolean(expert)} onChange={e=>setExpert(e.target.checked)}/> Expert checks</label>}{!iss.length&&<p className="dc-ok">No design issues. ✓</p>}
   <ul className="dc-issues">{iss.map(i=><li key={i.id} className={i.severity} onClick={()=>i.target?.slotId&&pick(i.target.slotId)}><span className="tag">{i.category}</span><b>{i.title}</b><p>{i.targets&&i.targets.length>1?i.detail.replace(/ (Racks|Feeds): .*$/,''):i.detail}</p>{i.targets&&i.targets.length>1&&<div className="dc-chips">{i.targets.slice(0,40).map((t,k)=><button key={k} onClick={e=>{e.stopPropagation();t.slotId&&pick(t.slotId);}}>{t.label}</button>)}{i.targets.length>40&&<span>+{i.targets.length-40}</span>}</div>}</li>)}</ul></div>}
 </aside>;
}
export default DcFloor;

// ── cabinet-drag ghost: external store + spring glide (critically damped: same stiffness as the app's "snappy", no overshoot)
type GhostState={cab:string;ghost?:CabinetDrop;at?:Pt}|undefined;
function makeStore<T>(v:T){let cur=v;const ls=new Set<()=>void>();return {get:()=>cur,set:(n:T)=>{if(n===cur)return;cur=n;ls.forEach(f=>f());},sub:(f:()=>void)=>{ls.add(f);return()=>{ls.delete(f);};}};}
type Store<T>=ReturnType<typeof makeStore<T>>;
function GhostSvg({store,X,Y,S,reduced}:{store:Store<GhostState>;X:(x:number)=>number;Y:(y:number)=>number;S:(m:number)=>number;reduced:boolean}){
 const st=useSyncExternalStore(store.sub,store.get),g=st?.ghost,ref=useRef<SVGGElement>(null),pos=useRef<{x:number;y:number;vx:number;vy:number}|null>(null);
 const tx=g?.rect?X(g.rect.x):0,ty=g?.rect?Y(g.rect.y):0;
 useEffect(()=>{const el=ref.current;if(!el||!g?.rect)return;const p=pos.current;
  if(!p||reduced){pos.current={x:tx,y:ty,vx:0,vy:0};el.setAttribute('transform',`translate(${tx},${ty})`);return;}
  let raf=0,last=performance.now();
  const step=(now:number)=>{const dt=Math.min(.05,(now-last)/1000);last=now;const q=pos.current!,sx=springStep({x:q.x,v:q.vx},tx,dt),sy=springStep({x:q.y,v:q.vy},ty,dt);q.x=sx.x;q.vx=sx.v;q.y=sy.x;q.vy=sy.v;
   if(Math.abs(q.x-tx)<.3&&Math.abs(q.y-ty)<.3&&Math.hypot(q.vx,q.vy)<5){q.x=tx;q.y=ty;q.vx=q.vy=0;}
   el.setAttribute('transform',`translate(${q.x},${q.y})`);if(q.x!==tx||q.y!==ty)raf=requestAnimationFrame(step);};
  raf=requestAnimationFrame(step);return()=>cancelAnimationFrame(raf);},[tx,ty,reduced,g?.rect]); // eslint-disable-line react-hooks/exhaustive-deps
 if(!g?.rect){pos.current=null;return null;}
 const r=g.rect,w=S(r.w),h=S(r.d),f=g.facing==='north'?0:h-Math.max(2,S(.08)),cold=g.facing==='south'?h:-S(COLD_AISLE_M),hot=g.facing==='south'?-S(HOT_AISLE_M):h;
 return <g ref={ref} className={`dc-ghost${g.ok?' ok':' bad'}`} pointerEvents="none" transform={pos.current?`translate(${pos.current.x},${pos.current.y})`:`translate(${tx},${ty})`}>
  <rect x={0} y={0} width={w} height={h}/><rect x={0} y={f} width={w} height={Math.max(2,S(.08))} className="front"/>
  {g.ok&&<><rect x={0} y={cold} width={w} height={S(COLD_AISLE_M)} className="aisle cold"/><rect x={0} y={hot} width={w} height={S(HOT_AISLE_M)} className="aisle hot"/></>}
  <text x={w/2} y={-6} textAnchor="middle">{g.ok?`${CABINETS[g.cabinet].widthMm}×${CABINETS[g.cabinet].depthMm} mm · ${g.mode==='new-row'?'new row':`row ${g.rowName}`}`:'✕ blocked'}</text></g>;
}
function GhostHint({store,fallback}:{store:Store<GhostState>;fallback:string}){
 const g=useSyncExternalStore(store.sub,store.get)?.ghost;
 return g?<span className={g.ok?'dc-ok-n':'dc-notice'}>{g.ok?g.hints[0]:g.reason}</span>:<span className="dc-notice">{fallback}</span>;
}

/** Hover / press outline for cabinets on the small overlay layer (the big floor SVG is never repainted for hover). */
function HoverBox({store,rect,X,Y,S}:{store:Store<{id:string;press:boolean}|undefined>;rect:(id:string)=>{x:number;y:number;w:number;d:number}|undefined;X:(x:number)=>number;Y:(y:number)=>number;S:(m:number)=>number}){
 const h=useSyncExternalStore(store.sub,store.get),r=h?rect(h.id):undefined;if(!h||!r)return null;
 return <rect className={`dc-hoverbox${h.press?' press':''}`} x={X(r.x)-1} y={Y(r.y)-1} width={S(r.w)+2} height={S(r.d)+2}/>;
}

/* v50: right-click a cabinet → its devices (top U first), each with the shared device actions; plus the cabinet's own actions.
   Device actions go through Builder's one device-action model (atlas:device-open / atlas:device-menu). */
type DevWhat='config'|'cli'|'port'|'physical'|'explain';
function CabinetMenu({board,model,slotId,x,y,close,onOpenRack,onSelect,onOpenDevice}:{board:Board;model:DcModel;slotId:string;x:number;y:number;close:()=>void;onOpenRack:(id:string)=>void;onSelect:(slotId:string)=>void;onOpenDevice:(id:string)=>void}){
 const p=allSlots(model).find(q=>q.slot.id===slotId),rackId=p?.slot.rackId??null,ref=useRef<HTMLDivElement>(null);
 const devs=rackId?board.devices.filter(d=>d.rack===rackId).sort((a,b)=>b.unit-a.unit):[];
 const [pos,setPos]=useState({x,y});
 useLayoutEffect(()=>{const el=ref.current;if(!el)return;const r=el.getBoundingClientRect(),W=window.innerWidth,H=window.innerHeight;setPos({x:Math.max(6,Math.min(x,W-r.width-6)),y:Math.max(6,Math.min(y,H-r.height-6))});el.querySelector<HTMLElement>('[role=menuitem]')?.focus();},[x,y]);
 useEffect(()=>{const down=(e:PointerEvent)=>{if(!ref.current?.contains(e.target as Node))close();},key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();close();}};
  window.addEventListener('pointerdown',down,true);window.addEventListener('keydown',key,true);window.addEventListener('wheel',close,{passive:true});
  return()=>{window.removeEventListener('pointerdown',down,true);window.removeEventListener('keydown',key,true);window.removeEventListener('wheel',close);};},[close]);
 if(!p)return null;
 const label=p.slot.label??`${p.row.name}${String(p.slot.position+1).padStart(2,'0')}`,rk=board.racks.find(r=>r.id===rackId);
 const open=(id:string,what:DevWhat)=>{close();const d=board.devices.find(v=>v.id===id);let port:string|undefined;
  if(what==='port'&&d){const ps=ports(d),cabled=new Set(board.cables.flatMap(c=>[c.a,c.b]).filter(e=>e.device===id).map(e=>e.port));port=ps.find(q=>cabled.has(q))??ps[0];if(!port)what='config';}
  onOpenDevice(id);/* leaves the floor plan and focuses the device, as the cabinet card does */
  window.setTimeout(()=>window.dispatchEvent(new CustomEvent('atlas:device-open',{detail:{id,what,...(port?{port}:{})}})),0);};
 const more=(id:string,e:{clientX:number;clientY:number})=>{close();window.dispatchEvent(new CustomEvent('atlas:device-menu',{detail:{id,x:e.clientX,y:e.clientY}}));};
 const nav=(e:React.KeyboardEvent)=>{if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;e.preventDefault();const items=[...(ref.current?.querySelectorAll<HTMLElement>('[role=menuitem]')??[])],i=items.indexOf(document.activeElement as HTMLElement);items[(i+(e.key==='ArrowDown'?1:items.length-1))%items.length]?.focus();};
 return <div ref={ref} className="dc-cabmenu" role="menu" aria-label={`Cabinet ${label}`} style={{left:pos.x,top:pos.y}} onKeyDown={nav} onContextMenu={e=>e.preventDefault()}>
  <div className="dcm-h"><b>{label}</b><small>{rk?rk.name:'Planned position — no cabinet built'}</small></div>
  {rackId&&<button role="menuitem" onClick={()=>{close();onOpenRack(rackId);}}>Open rack elevation</button>}
  <button role="menuitem" onClick={()=>{close();onSelect(slotId);}}>Select cabinet</button>
  {rackId&&<div className="dcm-sec" role="presentation">{devs.length?`Devices (${devs.length})`:'No devices racked'}</div>}
  {devs.length>0&&<div className="dcm-devs" role="group" aria-label="Devices in this cabinet">{devs.map(d=>{const u=deviceUnits(d),hasPorts=ports(d).length>0,net=!['patch','power'].includes(d.kind);
   return <div key={d.id} className="dcm-dev" data-device={d.id}><span className="dcm-u">{u?`U${String(d.unit).padStart(2,'0')}`:'0U'}</span><span className="dcm-n" title={d.modelKey??d.kind}>{d.name}</span>
    <span className="dcm-acts"><button role="menuitem" onClick={()=>open(d.id,'config')} title={`Configure ${d.name}`}>Configure</button>{net&&<button role="menuitem" onClick={()=>open(d.id,'cli')} title={`Open the CLI of ${d.name}`}>CLI</button>}{hasPorts&&<button role="menuitem" onClick={()=>open(d.id,'port')} title="Port card of the first cabled port">Port</button>}<button role="menuitem" aria-label={`More actions for ${d.name}`} title="All device actions" onClick={e=>more(d.id,e)}>⋯</button></span></div>;})}</div>}
 </div>;
}
