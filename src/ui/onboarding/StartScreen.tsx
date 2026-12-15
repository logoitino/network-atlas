/* Level-select start screen: pick your networking level, resume a recent project or open a .atlas.json file, or send feedback. */
import {useEffect,useRef,useState} from 'react';
import {chooseExperience,useOnboarding,type Experience} from './onboarding';
import {DOORS} from './doors.ts';
import {
 deleteRecentProject,downloadProjectFile,formatRelativeTime,isPersistentStorageAvailable,
 loadProjectBoard,parseProjectFile,saveRecentProject,useRecentProjects,type RecentProject,
} from '../projects';
import type {Board} from '../../board';
import './onboarding.css';
import '../projects-feedback.css';

export function StartScreen({onDone,onOpenProject,onFeedback}:{
 onDone:(e:Experience)=>void;
 onOpenProject?:(board:Board,name:string,id?:string)=>void;
 onFeedback?:()=>void;
}){
 const first=useRef<HTMLButtonElement>(null);
 const fileRef=useRef<HTMLInputElement>(null);
 const ob=useOnboarding();
 const recent=useRecentProjects();
 const [err,setErr]=useState('');
 const persistent=isPersistentStorageAvailable();
 useEffect(()=>{first.current?.focus();},[]);

 async function handleFile(f:File){
  setErr('');
  try{
   if(f.size>6_000_000)throw new Error('Project file is larger than 6 MB.');
   const parsed=parseProjectFile(await f.text(),f.name);
   const entry=saveRecentProject(parsed.name,parsed.board,{level:parsed.level});
   if(!ob.experience)chooseExperience('some');
   onOpenProject?.(parsed.board,entry.name,entry.id);
  }catch(e){
   setErr(e instanceof Error?e.message:'Could not read project file.');
  }
 }

 function openRecent(p:RecentProject){
  setErr('');
  try{
   const b=loadProjectBoard(p);
   if(!ob.experience)chooseExperience('some');
   onOpenProject?.(b,p.name,p.id);
  }catch(e){
   setErr(e instanceof Error?e.message:'Could not open saved project.');
  }
 }

 return <div className="start-screen" role="dialog" aria-modal="true" aria-labelledby="ss-title">
  <div className="ss-card">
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

   <section className="ss-projects" aria-label="Recent projects and files">
    <input ref={fileRef} type="file" accept=".atlas.json,.json,application/json" hidden onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void handleFile(f);}}/>
    <div className="ss-proj-head">
     <h2>Recent projects {recent.length>0?`(${recent.length})`:''}</h2>
     <div className="ss-proj-actions">
      <button type="button" onClick={()=>fileRef.current?.click()}>Open project file (.atlas.json)…</button>
     </div>
    </div>
    {!persistent&&<p className="ss-sandbox-note">This preview runs in a sandboxed frame. Use <strong>Projects ▸ Save to File (.atlas.json)</strong> to keep your networks on your computer, and <strong>Open project file</strong> here to pick up right where you left off.</p>}
    {recent.length===0
     ?<p className="ss-proj-empty">No recent projects yet. Pick your level above to start building — save anytime via <strong>Projects</strong> or <strong>File ▸ Save &amp; recent projects…</strong>.</p>
     :<ul className="ss-proj-list">
      {recent.slice(0,4).map(p=><li key={p.id} className="ss-proj-item">
       <div className="ssp-top"><strong>{p.name}</strong><time>{formatRelativeTime(p.savedAt)}</time></div>
       <span className="ssp-meta">{p.devices} devices · {p.cables} links{p.sites?` · ${p.sites} sites`:''}</span>
       <div className="ssp-btns">
        <button type="button" className="primary" onClick={()=>openRecent(p)}>Open</button>
        <button type="button" onClick={()=>{try{void downloadProjectFile(p.name,loadProjectBoard(p),p.level);}catch{/* */}}}>Save File</button>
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
