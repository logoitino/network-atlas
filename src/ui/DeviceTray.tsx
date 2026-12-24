import {ProTip} from './studio/ProTip';
import {altKey} from './keys';
import {useEffect,useMemo,useRef,useState,type HTMLAttributes,type ReactElement} from 'react';
import {make,type CableType,type Kind,type Device} from '../board';
import {roleStyle} from '../roles';
const itemRole=(it:LibraryItem)=>{const d={...make(it.kind,0),...(it.model.startsWith('reference:')?{reference:it.model.slice(10)}:{modelKey:it.model}),name:it.label} as Device;return roleStyle(d);};
export function RoleDot({it}:{it:LibraryItem}){const r=itemRole(it);return <svg className="tile-role" width="18" height="18" viewBox="-9 -9 18 18" aria-label={r.label}><title>{r.label}</title><circle r="9" fill={r.color}/><g transform="translate(-6.5 -6.5) scale(.54)"><path d={r.icon} fill="none" stroke={r.ink} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></g></svg>;}
import {PanelPreview,libraryItems,type LibraryItem} from '../MapCards';
import {CableGlyph,trayItems} from '../LiveGuideUI';

/* Packet-Tracer-style bottom device tray: category column → model strip, plus Connections.
   One compact row; collapses to a 30 px bar so it never dominates the workspace. */
export type TrayCategory={id:string;label:string;icon:ReactElement;match:(it:LibraryItem)=>boolean};
const I=(d:string)=><svg viewBox="0 0 24 24" aria-hidden="true" className="tray-ico"><path d={d} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg>;
const META=/^(wedge|minipack|backpack|yosemite|tioga|grand-teton|grand-canyon|bryce|orv3|arista-7368|arista-7388|power-shelf|bbu)/;
const isMeta=(it:LibraryItem)=>META.test(it.model.replace(/^reference:/,''))||/\b(meta|ocp|open compute|facebook)\b/i.test(`${it.brand} ${it.label}`);
export const TRAY_CATEGORIES:TrayCategory[]=[
 {id:'switch',label:'Switches',icon:I('M3 9h18v6H3zM6 12h.01M9 12h.01M12 12h.01M15 12h.01M18 12h.01'),match:it=>it.kind==='switch'&&!isMeta(it)},
 {id:'router',label:'Routers',icon:I('M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM8 12h8M12 8v8M9 9l3-2 3 2M9 15l3 2 3-2'),match:it=>it.kind==='router'&&!isMeta(it)},
 {id:'security',label:'Security',icon:I('M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z'),match:it=>it.kind==='firewall'},
 {id:'meta',label:'OCP / Open DC',icon:I('M4 17c2-8 4-10 6-10s3 5 4 7 2 3 3 3 3-2 3-6-2-6-4-6'),match:isMeta},
 {id:'server',label:'Servers',icon:I('M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01'),match:it=>it.kind==='server'&&!isMeta(it)},
 {id:'wireless',label:'Wireless',icon:I('M12 18h.01M8.5 14.5a5 5 0 0 1 7 0M5 11a10 10 0 0 1 14 0'),match:it=>it.kind==='ap'||it.kind==='phone'},
 {id:'end',label:'End devices',icon:I('M4 5h16v10H4zM2 19h20'),match:it=>it.kind==='workstation'},
 {id:'cabling',label:'Racks',icon:I('M5 3h14v18H5zM8 7h8M8 11h8M8 15h8'),match:it=>it.kind==='patch'||((it.kind as string)==='power'&&!isMeta(it))},
];

export function DeviceTray({allowCats,layout='strip',scope,autoArmed,onAuto,labs=[],open,onToggle,kinds,itemProps,cableProps,armedCable,view,onRack,onOpenRack,onAutoRack,racks,right,modules}:{/** v72: pluggable modules, drawn by the host for the search text */modules?:(query:string)=>ReactElement;/** v40 progressive disclosure: tray category ids shown (null/undefined = all) */allowCats?:string[]|null;
 /** v38: 'strip' = one scrolling row (docked top/bottom, short); 'grid' = tiles reflow into columns and rows (docked left/right, tall or floating) */layout?:'strip'|'grid';
 open:boolean;onToggle:()=>void;kinds:Kind[];
 itemProps:(it:LibraryItem)=>HTMLAttributes<HTMLButtonElement>;cableProps:(t:CableType)=>HTMLAttributes<HTMLButtonElement>;
 /** v37: limit the tray to gear that fits the current career level (learn/career.ts levelTray); the Show all toggle lifts it. */scope?:{label:string;allows:(model:string)=>boolean};
 autoArmed?:boolean;onAuto?:()=>void;labs?:{id:string;label:string;sub:string;run:()=>void}[];armedCable?:CableType;view:'network'|'dc';onRack:()=>void;onOpenRack?:()=>void;onAutoRack:()=>void;racks:number;right?:ReactElement;
}){
 const [cat,setCat]=useState<string>('switch'),[q,setQ]=useState(''),stripRef=useRef<HTMLDivElement>(null);
 const scrollStrip=(d:number)=>stripRef.current?.scrollBy({left:d*stripRef.current.clientWidth*.8,behavior:'smooth'});
 const [showAll,setShowAll]=useState(false);
 const every=useMemo(()=>kinds.flatMap(k=>libraryItems(k)),[kinds]);
 const all=useMemo(()=>scope&&!showAll?every.filter(it=>scope.allows(it.model)):every,[every,scope,showAll]);
 const cats0=[...TRAY_CATEGORIES.filter(c=>all.some(c.match)),{id:'cables',label:'Connections',icon:I('M4 17c4 0 4-10 8-10s4 10 8 10'),match:()=>false},...(modules?[{id:'modules',label:'Modules',icon:I('M3 8h13v8H3zM16 10h3a2 2 0 0 1 0 4h-3M6 11v2'),match:()=>false}]:[]),...(labs.length?[{id:'labs',label:'Labs',icon:I('M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3'),match:()=>false}]:[])];
 const cats=allowCats?cats0.filter(c=>allowCats.includes(c.id)):cats0;
 const query=q.trim().toLowerCase();
 const items=query?all.filter(it=>trayMatch(query,`${it.brand} ${it.label} ${it.sub} ${it.model.replace(/^reference:/,'')}`)):all.filter(it=>cats.find(c=>c.id===cat)?.match(it));
 const showCables=(!query&&cat==='cables')||Boolean(query)&&trayItems.some(t=>trayMatch(query,`${t.label} ${t.sub} ${t.type}`));
 const cables=query?trayItems.filter(t=>trayMatch(query,`${t.label} ${t.sub} ${t.type}`)):trayItems;
 const grid=layout==='grid';
 return <section className={`device-tray${open?'':' collapsed'}${grid?' tray-grid':''}`} aria-label="Device tray">
  <div className="tray-cats" role="tablist" aria-label="Device categories">
   {cats.map(c=><button key={c.id} role="tab" aria-selected={(!query||cat==='modules')&&cat===c.id} title={c.label} aria-label={c.label} onClick={()=>{setCat(c.id);setQ('');if(!open)onToggle();}}>{c.icon}<span>{c.label}</span></button>)}
   {/* v46: a Field Handbook tip for the category in view */}<ProTip compact ctx={{where:'tray',kind:cat,topic:cat==='cables'?'cabling optics':cat}}/>
  </div>
  {open&&!grid&&<button type="button" className="tray-arrow" aria-label="Scroll equipment left" onClick={()=>scrollStrip(-1)}>‹</button>}
  {open&&<div className="tray-strip" ref={stripRef} role="toolbar" aria-label="Equipment palette" onWheel={e=>{if(!grid&&Math.abs(e.deltaY)>Math.abs(e.deltaX))e.currentTarget.scrollLeft+=e.deltaY;}}>
   {view==='dc'&&!query&&cat!=='cables'&&cat!=='modules'&&<div className="tray-actions"><button className="tray-act" onClick={onRack}>+ Rack</button>{onOpenRack&&<button className="tray-act" onClick={onOpenRack} title="21-inch Open Rack V3, 48 mm OpenU">+ Open Rack</button>}{racks>0&&<button className="tray-act" onClick={onAutoRack}>Auto-rack</button>}</div>}
   {!query&&cat==='labs'&&labs.map(l=><button key={l.id} className="palette-tile dtray-tile dtray-lab" onClick={l.run} aria-label={`Load ${l.label}`} title={l.sub}><span className="tile-text"><strong>{l.label}</strong><small>{l.sub}</small></span></button>)}
   {cat==='modules'&&modules?.(query)}
   {(cat==='modules'||!query&&(cat==='cables'||cat==='labs')?[]:items).map(it=><button key={it.model} className="palette-tile dtray-tile" aria-label={`Add ${it.label}`} title={`${it.brand} ${it.label}${it.sub?' · '+it.sub:''}\nClick to add, or drag onto the ${view==='dc'?'rack':'map'}.`} {...itemProps(it)}>
    <PanelPreview kind={it.kind} model={it.model}/>{(()=>{const [fam,mdl]=splitModel(it.label);return <span className="tile-text"><strong><RoleDot it={it}/>{mdl}</strong><small>{[it.brand,fam].filter(Boolean).join(' ')}</small></span>;})()}
   </button>)}
   {!query&&cat==='cables'&&onAuto&&<button className={`palette-tile dtray-tile dtray-cable dtray-auto${autoArmed?' armed':''}`} aria-pressed={Boolean(autoArmed)} aria-label="Automatic connection" title="Automatically choose the connection type: click a port, then the far-end port" onClick={onAuto}><svg viewBox="0 0 44 18" className="cable-glyph" aria-hidden="true"><path d="M24 1 L14 10 H21 L18 17 L30 7 H23 Z" fill="#e0a400" stroke="#8a6400" strokeWidth=".8"/></svg><span className="tile-text"><strong>Automatic</strong><small>Picks the right cable</small></span></button>}
   {showCables&&cat!=='modules'&&cables.map(t=><button key={t.type} className={`palette-tile dtray-tile dtray-cable${armedCable===t.type?' armed':''}`} aria-pressed={armedCable===t.type} aria-label={`Cable ${t.label}`} title={`${t.label} (${t.sub}) — Drag onto a device or port, or click two ports.`} {...cableProps(t.type)}>
    <CableGlyph type={t.type}/><span className="tile-text"><strong>{t.label}</strong><small>{t.sub}</small></span>
   </button>)}
   {!items.length&&!showCables&&cat!=='modules'&&!(cat==='labs'&&!query)&&<span className="tray-empty">No matches</span>}
  </div>}
  {open&&!grid&&<button type="button" className="tray-arrow" aria-label="Scroll equipment right" onClick={()=>scrollStrip(1)}>›</button>}
  <div className="tray-side">
   {open&&scope&&<label className="tray-scope" title={showAll?'Showing every model in the catalog':`Showing only ${scope.label.toLowerCase()} — tick to see everything`}><input type="checkbox" checked={showAll} onChange={e=>setShowAll(e.target.checked)}/> Show all</label>}
   {open&&<input className="tray-search" type="search" aria-label="Search equipment" placeholder="Search models…" value={q} onChange={e=>setQ(e.target.value)}/>}
   {right}
   <button className="tray-toggle" onClick={onToggle} aria-expanded={open} aria-label={open?'Collapse device tray':'Expand device tray'}>{open?'▾':'▴'}</button>
  </div>
 </section>;
}

/* Slim vertical tool rail (Packet Tracer's common tools bar). */
export type ToolMode='select'|'pan'|'inspect'|'delete'|'note'|'pdu';
/** v31 (E-8): tiles show the model number on the bold line ("C9300-48P") and brand + family below ("Cisco Catalyst"),
 so long names are no longer cut to "Catalyst C9300-4…". Labels without a model-number token stay whole. */
/** Equipment search: every query word must appear in the item's brand/name/notes or its model key / SKU, ignoring
 case, spaces and hyphens — so "UDM", "udm pro max", "USW-Pro-Max-24-PoE" and "c9300 48p" all find their hardware. */
export function trayMatch(query:string,hay:string):boolean{
 const norm=(x:string)=>x.toLowerCase().replace(/[^a-z0-9]+/g,'');
 // prefix match on words and on their hyphen parts (never inside a word): "UDM" finds udm-pro-max but not
 // "cloud-managed"; "USW-Pro-Max-24-PoE" matches the whole key; "c9300 48p" matches C9300-48P
 const raw=hay.split(/\s+|·/).filter(Boolean),keys=[...raw.map(norm),...raw.flatMap(t=>t.split(/[-_/()]+/).map(norm))].filter(Boolean);
 const words=query.split(/\s+/).map(norm).filter(Boolean);
 if(!words.length)return true;
 const whole=norm(query);if(keys.some(k=>k.startsWith(whole)))return true;
 return words.every(w=>keys.some(k=>k.startsWith(w)));
}
export function splitModel(label:string):[string,string]{
 const w=label.split(/\s+/),i=w.findIndex(x=>/\d/.test(x)&&x.length>1);
 if(i<=0)return ['',label];
 return [w.slice(0,i).join(' '),w.slice(i).join(' ')];
}
/** v42: what each mode does, in its tooltip */
const TIPS:Partial<Record<ToolMode,string>>={select:'Select (V) — click to select · drag on empty space to box-select (→ fully inside, ← touching; Shift adds, Alt/Ctrl removes) · drag a selection to move it · Del deletes · Ctrl+A all',
 pan:'Hand (H) — drag anywhere to pan; devices never move · wheel zooms · hold Space for a quick pan from any tool'};
export function ToolRail({mode,setMode,actions,forceOpen}:{mode:ToolMode;setMode:(m:ToolMode)=>void;forceOpen?:boolean;actions:{id:string;label:string;key?:string;icon:string;run:()=>void;hidden?:boolean;badge?:number}[]}){
 const tools:[ToolMode,string,string,string][]=[
  ['select','Select / move','V','M5 3l13 8-6 1.5L9.5 19z'],['pan','Pan the view','H','M8 13V5.5a1.5 1.5 0 0 1 3 0V12M11 11V4.5a1.5 1.5 0 0 1 3 0V12M14 11.5V6a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-3l-2-4a1.5 1.5 0 0 1 2.5-1.5L8 14'],
  ['inspect','Inspect (tables)','I','M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4'],['delete','Delete','D','M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13'],
  ['note','Place note','N','M5 4h14v12l-4 4H5zM15 20v-4h4'],['pdu','Send test ping','P','M3 6h18v12H3zM3 7l9 6 9-6'],
 ];
 const [more,setMore]=useState(()=>{try{return localStorage.getItem('atlas.rail.more')==='1';}catch{return false;}});
 useEffect(()=>{try{localStorage.setItem('atlas.rail.more',more?'1':'0');}catch{/* private mode */}},[more]);
 const open=more||Boolean(forceOpen);
 return <nav className={`tool-rail${open?' rail-open':''}`} aria-label="Tools">
  {tools.map(([m,label,k,d])=><button key={m} aria-pressed={mode===m} title={`${TIPS[m]??label} (${altKey(k)})`} aria-label={label} aria-keyshortcuts={`Alt+${k}`} onClick={()=>setMode(m)}>{I(d)}<kbd className="rail-key" aria-hidden="true">{altKey(k)}</kbd></button>)}
  <span className="rail-sep"/>
  {/* v31: map actions fold away so the rail stays a 6-tool cluster over the canvas; every action is also in the top menus and Ctrl+K */}
  <button className={`rail-more${more?' open':''}`} aria-expanded={open} aria-label="More map tools" title="More map tools (zoom, fit, tidy, assistant…)" onClick={()=>setMore(m=>!m)}>{I(open?'M6 15l6-6 6 6':'M6 9l6 6 6-6')}</button>
  {open&&actions.filter(a=>!a.hidden).map(a=><button key={a.id} title={`${a.label}${a.key?` (${a.key})`:''}`} aria-label={a.label} onClick={a.run}>{I(a.icon)}{a.badge?<span className="rail-badge">{a.badge>9?'9+':a.badge}</span>:null}</button>)}
 </nav>;
}
