import {useEffect,useMemo,useRef,useState} from 'react';

export type PaletteItem={id:string;group:string;label:string;hint?:string;run:()=>void};

/** Score: all query words must appear; earlier/word-start matches rank higher. */
function score(q:string,text:string,label=''){
 const t=text.toLowerCase(),l=label.toLowerCase().trim(),qq=q.toLowerCase().trim();let s=0;
 for(const w of qq.split(/\s+/).filter(Boolean)){const i=t.indexOf(w);if(i<0)return -1;s+=i===0?30:/[\s·/\-(]/.test(t[i-1])?20:10-Math.min(9,i/10);
  // whole-word matches beat substrings ("3" should prefer "Firewall 3" over "C9300")
  if(new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}($|[^a-z0-9])`).test(l))s+=25;}
 if(l===qq)s+=1000;else if(l.startsWith(qq))s+=200;else if(l.split(/\s·\s|\s+·/)[0]===qq)s+=600;
 return s;
}

export function CommandPalette({items,onClose}:{items:PaletteItem[];onClose:()=>void}){
 const [q,setQ]=useState(''),[sel,setSel]=useState(0),input=useRef<HTMLInputElement>(null),list=useRef<HTMLUListElement>(null);
 const shown=useMemo(()=>{
  if(!q.trim())return items.filter(i=>i.group!=='Ports'&&i.group!=='Add equipment').slice(0,40);
  return items.map(i=>({i,s:score(q,`${i.label} ${i.hint??''} ${i.group}`,i.label)})).filter(x=>x.s>=0).sort((a,b)=>b.s-a.s).slice(0,40).map(x=>x.i);
 },[q,items]);
 useEffect(()=>{input.current?.focus();},[]);
 useEffect(()=>{setSel(0);},[q]);
 useEffect(()=>{list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'});},[sel]);
 const run=(i?:PaletteItem)=>{if(!i)return;onClose();i.run();};
 let lastGroup='';
 return <div className="palette-backdrop" onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}}>
  <div className="cmd-palette" role="dialog" aria-label="Command palette">
   <input ref={input} value={q} onChange={e=>setQ(e.target.value)} placeholder="Search devices, ports, equipment, actions…" aria-label="Search commands"
    onKeyDown={e=>{if(e.key==='ArrowDown'){e.preventDefault();setSel(s=>Math.min(shown.length-1,s+1));}else if(e.key==='ArrowUp'){e.preventDefault();setSel(s=>Math.max(0,s-1));}else if(e.key==='Enter'){e.preventDefault();run(shown[sel]);}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose();}}}/>
   <ul ref={list} role="listbox" aria-label="Results">
    {shown.map((i,k)=>{const head=i.group!==lastGroup?(lastGroup=i.group):'';return [head&&<li key={'g'+head} className="cp-group" role="presentation">{head}</li>,<li key={i.id} role="option" aria-selected={k===sel} onPointerEnter={()=>setSel(k)} onClick={()=>run(i)}><span>{i.label}</span>{i.hint&&<small>{i.hint}</small>}</li>];})}
    {!shown.length&&<li className="cp-empty">No matches</li>}
   </ul>
   <footer><kbd>↑</kbd><kbd>↓</kbd> move · <kbd>Enter</kbd> run · <kbd>Esc</kbd> close</footer>
  </div>
 </div>;
}

export const SHORTCUTS:[string,string][]=[
 ['Ctrl/⌘ K','Command palette — find any device, port, model or action'],
 ['F','Zoom to the selected device'],['0','Fit the whole map'],
 ['Shift + click / Shift + drag','Select several devices'],['Arrow keys','Nudge the focused device'],
 ['Delete','Remove the selected device (Undo in the status bar)'],['Esc','Put back a held cable · close the inspector · clear selection'],
 ['Double-click','360° hardware view'],['Right-click','Actions for a device, port, cable or the map'],['Shift/Ctrl + click ports','Select several ports and configure them together'],['Ctrl/⌘ Z · Ctrl/⌘ Shift Z','Undo · redo any change (Edit → Change history to jump back)'],['G · T · L · K · O','Exercises · Traffic · Assistant · Health check · OSI layers'],['Ctrl/⌘ E','Project details & export'],['Tab · ↑↓ (CLI)','Accept a suggestion · choose suggestion / history'],['Ctrl/⌘ O · S','Open · download layout'],['?','Show this list'],
];
/* v39 (B-9): a context-aware sheet — the keys live where you are come first, each section says when it applies, and the
   3D camera keys (which win while a 3D view has focus) are listed, so "0" (fit the map) vs "0" (3D preset) is explained. */
export type ShortcutContext='map'|'3d'|'diagram'|'dc';
export const SHORTCUTS_3D:[string,string][]=[['W A S D','Walk forward · left · back · right (Shift: faster)'],['Q · E','Move down · up'],['← → ↑ ↓','Orbit around the target'],['Shift + arrows','Pan'],['+ · −','Zoom in · out'],['Wheel / pinch','Zoom at the pointer'],['F','Frame the selection'],['Home','Fit everything'],['1–6 · 0','Preset views (front, rear, sides, top, bottom; 0 = iso) — in 3D, 0 is the iso view, not “fit map”'],['Double-click','Focus a device']];
export const SHORTCUTS_DIAGRAM:[string,string][]=[['Wheel / pinch','Zoom at the pointer'],['Drag the background','Pan'],['Drag a device','Move it (saved with the board) · Auto-arrange resets'],['Click a device / port','Select it and open Configure']];
const CTX_LABEL:Record<ShortcutContext,string>={map:'2D map',['3d']:'3D view',diagram:'Diagram',dc:'Data Center'};
export function ShortcutsHelp({onClose,context='map'}:{onClose:()=>void;context?:ShortcutContext}){
 const sections:{id:ShortcutContext|'all';title:string;note:string;rows:[string,string][]}[]=[
  {id:'all',title:'Everywhere',note:'When the focus is not in a text field or a 3D view',rows:SHORTCUTS},
  {id:'3d',title:'3D views (bench, racks, hall)',note:'Click the 3D view first — while it has focus these keys drive the camera',rows:SHORTCUTS_3D},
  {id:'diagram',title:'Diagram view',note:'View ▸ Diagram',rows:SHORTCUTS_DIAGRAM}];
 const order=[...sections].sort((a,b)=>(b.id===context?1:0)-(a.id===context?1:0));
 return <div className="palette-backdrop" onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}}>
  <div className="cmd-palette shortcuts" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onKeyDown={e=>{if(e.key==='Escape'||e.key==='?'){e.preventDefault();e.stopPropagation();onClose();}}}>
   <header><strong>Keyboard shortcuts</strong><small className="sc-ctx">You are in: {CTX_LABEL[context]}</small><button autoFocus onClick={onClose} aria-label="Close shortcuts">×</button></header>
   {order.map(sec=><section key={sec.id} className={`sc-sec${sec.id===context?' sc-live':''}`} aria-label={sec.title}><h3>{sec.title}{sec.id===context&&<span className="sc-badge">Live here</span>}</h3><p className="fine">{sec.note}</p>
    <dl>{sec.rows.map(([k,v])=><div key={k}><dt><kbd>{k}</kbd></dt><dd>{v}</dd></div>)}</dl></section>)}
  </div>
 </div>;
}
