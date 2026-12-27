/* Level-select start screen: pick your networking level, launch a quick-start template, resume/drop a .atlas.json project, or send feedback. */
import {useEffect,useMemo,useRef,useState} from 'react';
import {chooseExperience,useOnboarding,type Experience} from './onboarding.ts';
import {DOORS} from './doors.ts';
import {
 deleteRecentProject,downloadProjectFile,formatRelativeTime,isPersistentStorageAvailable,
 loadProjectBoard,parseProjectFile,saveRecentProject,useRecentProjects,type RecentProject,
} from '../projects.ts';
import type {Board} from '../../board.ts';
import {searchStartHub,type QuickSearchHit} from '../../search.ts';
import {PLACES} from '../../places/specs.ts';
import {SearchBar} from '../SearchBar.tsx';
import './onboarding.css';
import '../projects-feedback.css';

export type QuickTemplate={id:string;kind:'lab'|'blank';labId?:string;title:string;sub:string};
export const QUICK_TEMPLATES:QuickTemplate[]=[
 {id:'routing',kind:'lab',labId:'routing',title:'Inter-VLAN Routing',sub:'Router-on-a-stick · VLAN 10 & 20'},
 {id:'campus',kind:'lab',labId:'campus',title:'Campus Core & Access',sub:'C9500 core · C9300 access · AP · PCs'},
 {id:'meta-pod',kind:'lab',labId:'meta-pod',title:'Data Center Pod',sub:'ORv3 racks · Wedge RSWs · Minipack2'},
 {id:'blank',kind:'blank',title:'Blank Canvas',sub:'Start fresh on an empty map'},
];

import {LABS,type LabPage} from '../../motion/workspaceHistory.ts';
export function StartScreen({onDone,onOpenProject,onQuickStart,onLaunchHit,onOpenSearch,onDismiss,onFeedback,onResume,returnLabel,onNavigate}:{
 onResume?:()=>void;
 returnLabel?:string;
 onNavigate?:(page:LabPage)=>void;
 onDone:(e:Experience)=>void;
 onOpenProject?:(board:Board,name:string,id?:string,notes?:string)=>void;
 onQuickStart?:(tpl:QuickTemplate)=>void;
 onLaunchHit?:(hit:QuickSearchHit)=>void;
 onOpenSearch?:()=>void;
 onDismiss?:()=>void;
 onFeedback?:()=>void;
}){
 const first=useRef<HTMLButtonElement>(null);
 const fileRef=useRef<HTMLInputElement>(null);
 const ob=useOnboarding();
 const recent=useRecentProjects();
 const [dragOver,setDragOver]=useState(false);
 const [err,setErr]=useState('');
 const [findQ,setFindQ]=useState('');
 const searchHits=useMemo(()=>searchStartHub(findQ,10),[findQ]);
 const persistent=isPersistentStorageAvailable();
 useEffect(()=>{first.current?.focus();},[]);
 useEffect(()=>{
  if(!onDismiss)return;
  const k=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!document.querySelector('.dlg-backdrop,.palette-backdrop')){e.preventDefault();onDismiss();}};
  window.addEventListener('keydown',k);
  return()=>window.removeEventListener('keydown',k);
 },[onDismiss]);

 async function handleFile(f:File){
  setErr('');
  try{
   if(f.size>6_000_000)throw new Error('Project file is larger than 6 MB.');
   const parsed=parseProjectFile(await f.text(),f.name);
   const entry=saveRecentProject(parsed.name,parsed.board,{notes:parsed.notes,level:parsed.level});
   if(!ob.experience)chooseExperience('some');
   onOpenProject?.(parsed.board,entry.name,entry.id,entry.notes);
  }catch(e){
   setErr(e instanceof Error?e.message:'Could not read project file.');
  }
 }

 function openRecent(p:RecentProject){
  setErr('');
  try{
   const b=loadProjectBoard(p);
   if(!ob.experience)chooseExperience('some');
   onOpenProject?.(b,p.name,p.id,p.notes);
  }catch(e){
   setErr(e instanceof Error?e.message:'Could not open saved project.');
  }
 }

 return <div className="start-screen" role="dialog" aria-modal="true" aria-labelledby="ss-title">
  <div className="ss-card">
   {(onDismiss||onResume||onOpenSearch)&&<div className="ss-topbar">
    {onDismiss&&<button type="button" className="ss-back-btn" onClick={onDismiss}>{returnLabel==='Exam in progress'?'Resume Exam':`← Back to ${returnLabel??'workspace'}`}</button>}
    {onResume&&returnLabel!=='Exam in progress'&&<button type="button" className="ss-back-btn" onClick={onResume}>Resume Exam</button>}
    {onOpenSearch&&<button type="button" className="ss-back-btn" onClick={onOpenSearch} aria-label="Search all commands and lessons">Search all (⌘K)</button>}
   </div>}
   {onNavigate&&<nav className="ss-destinations" aria-label="Go to workspace">{LABS.map(([id,name])=><button type="button" key={id} onClick={()=>onNavigate(id)}>{name}</button>)}</nav>}
   <svg className="ss-art" viewBox="0 0 320 150" aria-hidden="true">
    <g className="ss-links" fill="none" stroke="#7fb4c6" strokeWidth="2.4" strokeLinecap="round"><path d="M160 30 V62"/><path d="M160 84 V100"/><path d="M160 112 L92 132"/><path d="M160 112 L228 132"/></g>
    <ellipse cx="160" cy="22" rx="30" ry="13" fill="#e8f3f7" stroke="#3a7d91" strokeWidth="2"/>
    <ellipse cx="160" cy="73" rx="18" ry="11" fill="#3a7d91"/><path d="M152 73h16M160 66v14" stroke="#fff" strokeWidth="2"/>
    <rect x="134" y="100" width="52" height="14" rx="3" fill="#2b5f73"/><path d="M144 107h32" stroke="#bfe3ee" strokeWidth="2" strokeDasharray="3 3"/>
    <rect x="74" y="126" width="36" height="20" rx="3" fill="#fff" stroke="#3a7d91" strokeWidth="2"/><rect x="210" y="126" width="36" height="20" rx="3" fill="#fff" stroke="#3a7d91" strokeWidth="2"/>
    <circle className="ss-packet" r="5" fill="#f59e0b"><animateMotion dur="3.2s" repeatCount="indefinite" path="M92 132 L160 112 L160 84 L160 62 L160 30" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines=".4 0 .2 1"/></circle>
   </svg>
   <h1 id="ss-title">Welcome to Network Atlas</h1>
   <p className="ss-lead">Build real networks in your browser — from a home Wi-Fi to a data center — and see every cable, setting and packet.</p>
   <p className="ss-ask">Select your networking level to begin</p>
   <div className="ss-doors">{DOORS.map((d,i)=><button key={d.id} ref={i===0?first:undefined} type="button" className={`ss-door ss-${d.id}`} onClick={()=>{chooseExperience(d.id);onDone(d.id);}}>
    {ob.experience===d.id&&<span className="ss-current">Current</span>}
    <strong>{d.title}</strong><small>{d.sub}</small><span>{d.what}</span></button>)}</div>

   {onLaunchHit&&<section className="ss-finder" aria-label="Quick search labs and lessons">
    <SearchBar value={findQ} onChange={setFindQ} ariaLabel="Search labs, guided lessons, and exercises" placeholder="Quick find any lab, Day-1 guided lesson, or exercise (OSPF, VLAN, CCIE, BGP, first boot)…" count={searchHits.length} onEnterFirst={()=>{if(searchHits[0]){if(!ob.experience)chooseExperience('some');onLaunchHit(searchHits[0]);}}}/>
    {findQ.trim()&&(searchHits.length>0?<ul className="ss-finder-results" aria-label="Matching labs and lessons">
     {searchHits.map(h=><li key={h.id}><button type="button" onClick={()=>{if(!ob.experience)chooseExperience('some');onLaunchHit(h);}}>
      <span className="ss-finder-cat">{h.category}</span>
      <span className="ss-finder-title">{h.title}</span>
      <span className="ss-finder-sub">{h.sub}</span>
     </button></li>)}
    </ul>:<div className="atlas-search-empty"><span>No labs or lessons match “{findQ}”.</span><button type="button" onClick={()=>setFindQ('')}>Clear</button></div>)}
   </section>}

   {onQuickStart&&<section className="ss-templates" aria-label="Quick-start templates">
    <span className="ss-tpl-label">Or jump into a starter topology:</span>
    <div className="ss-tpl-grid">{QUICK_TEMPLATES.map(t=><button key={t.id} type="button" className="ss-tpl-btn" onClick={()=>{if(!ob.experience)chooseExperience('some');onQuickStart(t);}}>
     <strong>{t.title}</strong><small>{t.sub}</small>
    </button>)}</div>
    <span className="ss-tpl-label">Or build the network of a real place:</span>
    <div className="ss-tpl-grid ss-places">{PLACES.map(p=><button key={p.id} type="button" className="ss-tpl-btn" onClick={()=>{if(!ob.experience)chooseExperience('some');onQuickStart({id:`place-${p.id}`,kind:'lab',labId:`place-${p.id}`,title:p.title,sub:p.blurb});}}>
     <strong>{p.site.name}</strong><small>{p.learn.slice(0,3).join(' · ')}</small>
    </button>)}</div>
   </section>}

   <section className={`ss-projects pf-dropzone${dragOver?' is-drag':''}`} aria-label="Recent projects and files"
    onDragOver={e=>{e.preventDefault();setDragOver(true);}}
    onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setDragOver(false);}}
    onDrop={e=>{e.preventDefault();setDragOver(false);const f=e.dataTransfer.files?.[0];if(f)void handleFile(f);}}>
    <input ref={fileRef} type="file" accept=".atlas.json,.json,application/json" hidden onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void handleFile(f);}}/>
    <div className="ss-proj-head">
     <h2>Recent projects {recent.length>0?`(${recent.length})`:''}</h2>
     <div className="ss-proj-actions">
      <button type="button" onClick={()=>fileRef.current?.click()}>Open project file (.atlas.json)…</button>
     </div>
    </div>
    {dragOver&&<p className="pf-drop-hint">Drop your .atlas.json or .json file here to open it</p>}
    {!persistent&&<p className="ss-sandbox-note">This preview runs in a sandboxed frame. Use <strong>Projects ▸ Save to File (.atlas.json)</strong> to keep your networks on your computer, and drop or click <strong>Open project file</strong> here to pick up right where you left off.</p>}
    {recent.length===0
     ?<p className="ss-proj-empty">No recent projects yet. Pick your level above to start building — save anytime via <strong>Projects</strong> or <strong>File ▸ Save &amp; recent projects…</strong>, or drag-and-drop a <code>.atlas.json</code> file here.</p>
     :<ul className="ss-proj-list">
      {recent.slice(0,4).map(p=><li key={p.id} className="ss-proj-item">
       <div className="ssp-top"><strong>{p.name}</strong><time>{formatRelativeTime(p.savedAt)}</time></div>
       {p.notes&&<span className="pf-note">{p.notes}</span>}
       <span className="ssp-meta">{p.devices} devices · {p.cables} links{p.sites?` · ${p.sites} sites`:''}</span>
       <div className="ssp-btns">
        <button type="button" className="primary" onClick={()=>openRecent(p)}>Open</button>
        <button type="button" onClick={()=>{try{void downloadProjectFile(p.name,loadProjectBoard(p),{level:p.level,notes:p.notes});}catch{/* */}}}>Save File</button>
        <button type="button" className="danger" onClick={()=>deleteRecentProject(p.id)}>Remove</button>
       </div>
      </li>)}
     </ul>}
    {err&&<p className="pf-error" role="alert">{err}</p>}
   </section>

   <div className="ss-footer">
    <p className="ss-fine">Switch levels anytime from the top bar (<strong>Level</strong>). Your projects stay private in your browser or saved files.</p>
    {onFeedback&&<button type="button" className="ss-fb-link" onClick={onFeedback}>Report a bug / Send feedback</button>}
   </div>
  </div>
 </div>;
}
