import {altKey as altK} from './ui/keys.ts';
import {useEffect,useMemo,useRef,useState} from 'react';
import {matchSearch} from './search.ts';
import './ui/search.css';

export type PaletteItem={id:string;group:string;label:string;hint?:string;run:()=>void};
type Scope='all'|'lessons'|'labs'|'guides'|'board';
const SCOPES:[Scope,string][]=[['all','All'],['lessons','Exercises & Lessons'],['labs','Labs'],['guides','Guides & Reference'],['board','Board & Actions']];
const inScope=(sc:Scope,g:string)=>sc==='all'?true:sc==='lessons'?['Guided exercises','Guided lessons','Skill Drills','Exams','Learn','Memory Arcade'].includes(g):sc==='labs'?['Labs','Protocol Lab','Troubleshooting Academy'].includes(g):sc==='guides'?['How-to guides','Missions','Field Handbook'].includes(g):['Recent','Actions','Go to','Devices','Configuration','Ports','Cables','Add equipment'].includes(g)||g.startsWith('CLI on ');

/** Score: all query words must appear; earlier/word-start matches rank higher. */
function score(q:string,text:string,label=''){
 const t=text.toLowerCase(),l=label.toLowerCase().trim(),qq=q.toLowerCase().trim();let s=0;
 for(const w of qq.split(/\s+/).filter(Boolean)){const i=t.indexOf(w);if(i<0)return -1;s+=i===0?30:/[\s·/\-(]/.test(t[i-1])?20:10-Math.min(9,i/10);
  // whole-word matches beat substrings ("3" should prefer "Firewall 3" over "C9300")
  if(new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}($|[^a-z0-9])`).test(l))s+=25;}
 if(l===qq)s+=1000;else if(l.startsWith(qq))s+=200;else if(l.split(/\s·\s|\s+·/)[0]===qq)s+=600;
 return s;
}
/** v46 fuzzy fallback: the query's letters in order ("chk" → Check, "dib" → Dual ISP · …); word starts count most. */
function fuzzy(q:string,text:string):number{const t=text.toLowerCase(),qq=q.toLowerCase().replace(/\s+/g,'');if(qq.length<2)return -1;let i=0,s=0,prev=-2;
 let first=-1;for(const ch of qq){const j=t.indexOf(ch,i);if(j<0)return -1;if(first<0)first=j;s+=(j===0||/[\s·/\-(]/.test(t[j-1]))?6:j===prev+1?3:1;prev=j;i=j+1;}return s+(first===0?8:0)-Math.min(10,t.length/20);}
const RECENT='atlas.palette.recent';
const recentIds=():string[]=>{try{return JSON.parse(localStorage.getItem(RECENT)??'[]');}catch{return [];}};
const remember=(id:string)=>{try{localStorage.setItem(RECENT,JSON.stringify([id,...recentIds().filter(x=>x!==id)].slice(0,8)));}catch{/* */}};

export function CommandPalette({items,onClose,initial}:{items:PaletteItem[];onClose:()=>void;/** start with this query (Learn ▸ Guide me… opens on "Mission: ") */initial?:string}){
 const [q,setQ]=useState(initial??''),[scope,setScope]=useState<Scope>('all'),[sel,setSel]=useState(0),input=useRef<HTMLInputElement>(null),list=useRef<HTMLUListElement>(null);
 const scopedItems=useMemo(()=>scope==='all'?items:items.filter(i=>inScope(scope,i.group)),[items,scope]);
 const shown=useMemo(()=>{
  if(!q.trim()){const rec=scope==='all'?recentIds().map(id=>scopedItems.find(i=>i.id===id)).filter((x):x is PaletteItem=>!!x).map(i=>({...i,group:'Recent'})):[];const ids=new Set(rec.map(r=>r.id));
   return [...rec,...scopedItems.filter(i=>!ids.has(i.id)&&!['Ports','Add equipment','Field Handbook','Configuration'].includes(i.group))].slice(0,55);}
  /* v46 QA P2-14 + v65 synonym ranking: exact/prefix label > word match > synonym match > fuzzy letters */
  const qq=q.trim().toLowerCase(),words=qq.split(/\s+/).filter(Boolean),rec=recentIds();
  const W:Record<string,number>={Recent:40,Actions:30,'Go to':25,'Guided exercises':22,'Guided lessons':22,Learn:15,'Memory Arcade':14,Missions:15,'How-to guides':12,Labs:16,'Protocol Lab':14,'Troubleshooting Academy':12,'Skill Drills':10,Exams:10,Devices:12,Configuration:0,'Field Handbook':-5,Ports:-10,Cables:-10,'Add equipment':-15};
  const rank=(i:PaletteItem)=>{const l=i.label.toLowerCase(),h=`${i.hint??''} ${i.group}`.toLowerCase();let s=-1;
   if(l===qq)s=1000;else if(l.startsWith(qq))s=600;else if(words.every(w=>new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}`).test(l)))s=400;
   else if(words.every(w=>l.includes(w)))s=250;else if(words.every(w=>l.includes(w)||h.includes(w)))s=80;
   else{const syn=matchSearch(qq,i.label,`${i.hint??''} ${i.group}`);if(syn>=0)s=Math.min(220,55+syn*0.4);else{const f=fuzzy(qq,i.label);if(f>0)s=40+f;}}
   if(s<0)return -1;const r=rec.indexOf(i.id);return s+(s>=250?(W[i.group]??0):Math.min(0,W[i.group]??0))+(r>=0?60-r*5:0)-Math.min(30,l.length/6);};
  const ranked=scopedItems.map(i=>[i,rank(i)] as const).filter(x=>x[1]>=0);
  /* when the query names things in their labels, hint-only and fuzzy matches are noise */
  const strong=ranked.filter(x=>x[1]>=200).length;
  return ranked.filter(x=>strong<3||x[1]>=200).sort((a,b)=>b[1]-a[1]).slice(0,55).map(x=>x[0]);
 },[q,scopedItems,scope]);
 useEffect(()=>{input.current?.focus();},[]);
 useEffect(()=>{setSel(0);},[q,scope]);
 useEffect(()=>{list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'});},[sel]);
 const run=(i?:PaletteItem)=>{if(!i)return;remember(i.id);onClose();i.run();};
 let lastGroup='';
 return <div className="palette-backdrop" onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}}>
  <div className="cmd-palette" role="dialog" aria-label="Command palette">
   <input ref={input} value={q} onChange={e=>setQ(e.target.value)} placeholder="Search labs, guided lessons, exercises, devices, ports, commands, or Handbook…" aria-label="Search commands"
    onKeyDown={e=>{if(e.key==='ArrowDown'){e.preventDefault();setSel(s=>Math.min(shown.length-1,s+1));}else if(e.key==='ArrowUp'){e.preventDefault();setSel(s=>Math.max(0,s-1));}else if(e.key==='Enter'){e.preventDefault();run(shown[sel]);}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose();}}}/>
   <div className="cp-scopes" role="group" aria-label="Search categories">
    {SCOPES.map(([id,lbl])=><button key={id} type="button" aria-pressed={scope===id} onClick={()=>{setScope(id);input.current?.focus();}}>{lbl}</button>)}
   </div>
   <ul ref={list} role="listbox" aria-label="Results">
    {shown.map((i,k)=>{const head=i.group!==lastGroup?(lastGroup=i.group):'';return [head&&<li key={'g'+head} className="cp-group" role="presentation">{head}</li>,<li key={i.id} role="option" aria-selected={k===sel} onPointerEnter={()=>setSel(k)} onClick={()=>run(i)}><span>{i.label}</span>{i.hint&&<small>{i.hint}</small>}</li>];})}
    {!shown.length&&<li className="cp-empty">Nothing matches “{q}”. Try a device name, a port (Gi1/0/1), “how to …”, or a word like VLAN or PoE.</li>}
   </ul>
   <footer><kbd>↑</kbd><kbd>↓</kbd> move · <kbd>Enter</kbd> run · <kbd>Esc</kbd> close</footer>
  </div>
 </div>;
}

export const SHORTCUTS:[string,string][]=[
 ['Ctrl/⌘ K','Command palette — find any lab, guided lesson, exercise, device, port or action'],
 [`${altK('V')} · ${altK('H')} · ${altK('I')} · ${altK('D')} · ${altK('N')} · ${altK('P')}`,'Tools: select · hand (pan) · inspect · delete · note · test ping (Space held = hand)'],[altK('F'),'Zoom to the selected device'],[altK('0'),'Fit the whole map'],
 ['Shift + click / Shift + drag','Select several devices'],['Arrow keys','Nudge the focused device'],
 ['Delete','Remove the selected device (Undo in the status bar)'],['Esc','Put back a held cable · close the inspector · clear selection'],
 ['Double-click','360° hardware view'],['Right-click','Actions for a device, port, cable or the map'],['Shift/Ctrl + click ports','Select several ports and configure them together'],['Ctrl/⌘ Z · Ctrl/⌘ Shift Z','Undo · redo any change (Edit → Change history to jump back)'],[`${altK('G')} · ${altK('T')} · ${altK('L')} · ${altK('K')} · ${altK('O')} · ${altK('C')}`,'Exercises · Traffic · Assistant · Health check · OSI layers · Check my setup'],[altK('R'),'Rotate the selected device 45°'],['Click a device','Its CLI opens at the bottom · Enter starts typing (View ▸ CLI changes this)'],['Ctrl/⌘ J','Open the bottom panel · back to its bar (Esc too)'],['Ctrl/⌘ E','Project details & export'],['Tab · ↑↓ (CLI)','Accept a suggestion · choose suggestion / history'],['Ctrl/⌘ O · S','Open · download layout'],['?','Show this list'],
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
