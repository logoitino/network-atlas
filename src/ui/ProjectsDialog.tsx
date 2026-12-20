/* Save, Save as Copy, Drag-and-Drop Open File (.atlas.json), Search & Recent Projects Manager modal. */
import {useMemo,useRef,useState} from 'react';
import type {Board} from '../board.ts';
import {DialogShell} from './DialogShell.tsx';
import {copyText} from './clipboard.ts';
import {LAB_PRESETS} from '../labs.ts';
import {searchLabs} from '../search.ts';
import {SearchBar} from './SearchBar.tsx';
import {
 deleteRecentProject,downloadProjectFile,filterRecentProjects,formatRelativeTime,
 isPersistentStorageAvailable,loadProjectBoard,parseProjectFile,renameRecentProject,
 requestOpenProject,saveRecentProject,serializeProjectFile,useRecentProjects,type RecentProject,
} from './projects.ts';
import './projects-feedback.css';

export function ProjectsDialog({board,projectId,projectName,projectNotes,level,onOpenBoard,onLoadLab,onSaved,onRenamed,onClose}:{
 board?:Board;
 projectId?:string;
 projectName:string;
 projectNotes?:string;
 level?:string;
 onOpenBoard:(b:Board,name:string,id?:string,notes?:string)=>void;
 onLoadLab?:(labId:string,label:string)=>void;
 onSaved:(entry:RecentProject,msg:string)=>void;
 onRenamed?:(name:string)=>void;
 onClose:()=>void;
}){
 const list=useRecentProjects();
 const [name,setName]=useState(projectName||'My Network');
 const [notes,setNotes]=useState(projectNotes||'');
 const [query,setQuery]=useState('');
 const [labQuery,setLabQuery]=useState('');
 const matchedLabs=useMemo(()=>searchLabs(labQuery),[labQuery]);
 const [dragOver,setDragOver]=useState(false);
 const [renamingId,setRenamingId]=useState<string|null>(null);
 const [renameVal,setRenameVal]=useState('');
 const [status,setStatus]=useState('');
 const [error,setError]=useState('');
 const [backupOpen,setBackupOpen]=useState(()=>!isPersistentStorageAvailable());
 const [backupOut,setBackupOut]=useState('');
 const [restoreIn,setRestoreIn]=useState('');
 const backupRef=useRef<HTMLTextAreaElement>(null);
 const fileInput=useRef<HTMLInputElement>(null);
 const persistent=isPersistentStorageAvailable();
 const shown=filterRecentProjects(list,query);

 async function doCopyBackup(){
  if(!board)return;
  setError('');
  const entry=saveRecentProject(name,board,{id:projectId,notes,level});
  setName(entry.name);setNotes(entry.notes??'');
  const text=serializeProjectFile(entry.name,board,{level,notes:entry.notes});
  setBackupOut(text);
  setBackupOpen(true);
  const copied=await copyText(text);
  if(!copied)requestAnimationFrame(()=>{backupRef.current?.focus();backupRef.current?.select();});
  const msg=copied
   ?`Copied backup code for “${entry.name}” — paste into any note or file to keep it safe across reloads.`
   :`Backup code ready below — press ⌘C / Ctrl+C to copy “${entry.name}” and save it in a note or file.`;
  setStatus(msg);
  onSaved(entry,msg);
 }

 function doRestoreBackup(){
  setError('');
  if(!restoreIn.trim()){setError('Paste a saved Network Atlas JSON / .atlas.json backup first.');return;}
  try{
   const parsed=parseProjectFile(restoreIn,'Restored project');
   const entry=saveRecentProject(parsed.name,parsed.board,{notes:parsed.notes,level:parsed.level??level});
   onOpenBoard(parsed.board,entry.name,entry.id,entry.notes);
   onClose();
  }catch(err){
   setError(err instanceof Error?err.message:'Could not parse that project backup.');
  }
 }

 function doSaveRecent(forceNew=false){
  if(!board)return;
  setError('');
  const targetName=forceNew&&name.trim()===projectName.trim()?`${name.trim()||'My Network'} Copy`:name;
  const entry=saveRecentProject(targetName,board,{id:forceNew?undefined:projectId,notes,level,forceNew});
  setName(entry.name);setNotes(entry.notes??'');
  const msg=forceNew
   ?`Saved copy “${entry.name}” to Recent Projects (${entry.devices} devices, ${entry.cables} links).`
   :`Saved “${entry.name}” to Recent Projects (${entry.devices} devices, ${entry.cables} links).`;
  setStatus(msg);
  onSaved(entry,msg);
 }

 async function doSaveFile(){
  if(!board)return;
  setError('');
  const entry=saveRecentProject(name,board,{id:projectId,notes,level});
  setName(entry.name);setNotes(entry.notes??'');
  const res=await downloadProjectFile(entry.name,board,{level,notes:entry.notes});
  if(res==='cancelled'){setStatus('Save cancelled.');return;}
  const msg=`Saved “${entry.name}” as .atlas.json file and updated Recent Projects.`;
  setStatus(msg);
  onSaved(entry,msg);
 }

 async function handleOpenFile(f:File){
  setError('');
  try{
   if(f.size>6_000_000)throw new Error('Project file is larger than 6 MB.');
   const parsed=parseProjectFile(await f.text(),f.name);
   const entry=saveRecentProject(parsed.name,parsed.board,{notes:parsed.notes,level:parsed.level??level});
   onOpenBoard(parsed.board,entry.name,entry.id,entry.notes);
   onClose();
  }catch(err){
   setError(err instanceof Error?err.message:'Could not read project file.');
  }
 }

 function openRecent(p:RecentProject){
  setError('');
  try{
   const b=loadProjectBoard(p);
   onOpenBoard(b,p.name,p.id,p.notes);
   onClose();
  }catch(err){
   setError(err instanceof Error?err.message:'Could not load saved project.');
  }
 }

 async function exportRecent(p:RecentProject){
  try{
   const b=loadProjectBoard(p);
   const res=await downloadProjectFile(p.name,b,{level:p.level,notes:p.notes});
   if(res!=='cancelled')setStatus(`Exported “${p.name}” as .atlas.json.`);
  }catch(err){
   setError(err instanceof Error?err.message:'Could not export project.');
  }
 }

 return <DialogShell label="Projects & Save Files" className="pf-dlg" onClose={onClose}>
  <input ref={fileInput} type="file" accept=".atlas.json,.json,application/json" hidden onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void handleOpenFile(f);}}/>
  {!persistent&&<p className="ss-sandbox-note"><strong>Meta Artifacts sandbox notice:</strong> Browser storage is cleared on reload and file downloads may be blocked by the Artifacts viewer. Use <strong>Copy Backup Code</strong> below to save your network to a note/file, and <strong>Restore from Pasted Code</strong> to resume anytime.</p>}
  {board&&<section className="pf-section" aria-label="Save current workspace">
   <h4>Save current workspace ({board.devices.length} devices · {board.cables.length} links)</h4>
   <div className="pf-row">
    <input type="text" aria-label="Project name" value={name} onChange={e=>setName(e.target.value)} placeholder="Project name (e.g. Branch Office OSPF)" onKeyDown={e=>{if(e.key==='Enter')doSaveRecent(false);}}/>
   </div>
   <div className="pf-row">
    <input type="text" aria-label="Project note (optional)" value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Short note (optional — e.g. Dual-ISP BGP test before change)" maxLength={160}/>
   </div>
   <div className="pf-row">
    <button type="button" className="primary" onClick={()=>void (persistent?doSaveRecent(false):doCopyBackup())}>{persistent?'Save':'Copy Backup Code'}</button>
    {!persistent&&<button type="button" onClick={()=>doSaveRecent(false)}>Save for this session</button>}
    {projectId&&<button type="button" onClick={()=>doSaveRecent(true)}>Save as Copy</button>}
    <button type="button" onClick={()=>void doSaveFile()}>Save to File (.atlas.json)</button>
   </div>
  </section>}
  <section className="pf-section fb-helper-wrap" aria-label="Copy or restore project backup code">
   <button type="button" className="fb-helper-toggle" aria-expanded={backupOpen} onClick={()=>setBackupOpen(o=>!o)}>
    <span><strong>Copy / Paste Backup Code</strong> (use this when file downloads are blocked)</span>
    <span className="fb-caret">{backupOpen?'▾ Hide':'▸ Open'}</span>
   </button>
   {backupOpen&&<div className="fb-helper-form">
    {board&&<div className="pf-row"><button type="button" className="primary" onClick={()=>void doCopyBackup()}>Generate &amp; Copy Backup Code</button></div>}
    {backupOut&&<div className="pf-field"><label htmlFor="pf-backup-out">Project backup JSON (select all &amp; press ⌘C / Ctrl+C):</label><textarea ref={backupRef} id="pf-backup-out" className="fb-preview" readOnly value={backupOut} onFocus={e=>e.currentTarget.select()}/></div>}
    <div className="pf-field"><label htmlFor="pf-restore-in">Restore a saved project (paste backup JSON here):</label><textarea id="pf-restore-in" className="fb-preview" value={restoreIn} onChange={e=>setRestoreIn(e.target.value)} placeholder='Paste saved {"format":"network-atlas-project",...} JSON here…' rows={3}/></div>
    <div className="pf-row"><button type="button" className="primary" disabled={!restoreIn.trim()} onClick={doRestoreBackup}>Restore Project</button></div>
   </div>}
  </section>
  <section className={`pf-section pf-dropzone${dragOver?' is-drag':''}`} aria-label="Recent projects"
   onDragOver={e=>{e.preventDefault();setDragOver(true);}}
   onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setDragOver(false);}}
   onDrop={e=>{e.preventDefault();setDragOver(false);const f=e.dataTransfer.files?.[0];if(f)void handleOpenFile(f);}}>
   <div className="ss-proj-head">
    <h4>Recent projects ({list.length})</h4>
    <div className="pf-row">
     <button type="button" onClick={()=>fileInput.current?.click()}>Open File (.atlas.json / .json)…</button>
    </div>
   </div>
   {list.length>=1&&<div className="pf-row"><SearchBar value={query} onChange={setQuery} ariaLabel="Search recent projects" placeholder="Search recent projects by name, note, or level…" count={shown.length} total={list.length} compact/></div>}
   {dragOver&&<p className="pf-drop-hint">Drop your .atlas.json or .json file here to open it</p>}
   {shown.length===0?<p className="ss-proj-empty">{list.length===0?'No saved projects yet. Name your workspace above and click Save or Save to File, or drop a .atlas.json file here.':'No projects match that search.'}</p>
   :<ul className="pf-list">
    {shown.map(p=><li key={p.id} className={`pf-item${p.id===projectId?' active':''}`}>
     <div className="pf-item-info">
      {renamingId===p.id
       ?<div className="pf-row"><input type="text" aria-label="Rename project" value={renameVal} onChange={e=>setRenameVal(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){const u=renameRecentProject(p.id,renameVal);if(u&&p.id===projectId){setName(u.name);onRenamed?.(u.name);}setRenamingId(null);}if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setRenamingId(null);}}}/><button type="button" className="primary" onClick={()=>{const u=renameRecentProject(p.id,renameVal);if(u&&p.id===projectId){setName(u.name);onRenamed?.(u.name);}setRenamingId(null);}}>Done</button></div>
       :<><strong>{p.name}</strong>{p.notes&&<span className="pf-note">{p.notes}</span>}<small>{p.devices} devices · {p.cables} links{p.sites?` · ${p.sites} sites`:''} · saved {formatRelativeTime(p.savedAt)}{p.level?` · ${p.level}`:''}</small></>}
     </div>
     {renamingId!==p.id&&<div className="pf-item-btns">
      <button type="button" className="primary" onClick={()=>openRecent(p)}>Open</button>
      <button type="button" onClick={()=>void exportRecent(p)}>Save File</button>
      <button type="button" onClick={()=>{setRenamingId(p.id);setRenameVal(p.name);}}>Rename</button>
      <button type="button" className="danger" onClick={()=>deleteRecentProject(p.id)}>Remove</button>
     </div>}
    </li>)}
   </ul>}
  </section>
  <section className="pf-section" aria-label="Built-in lab topologies">
   <h4>Built-in lab topologies ({LAB_PRESETS.length})</h4>
   <SearchBar value={labQuery} onChange={setLabQuery} ariaLabel="Search built-in labs" placeholder="Search built-in labs (CCIE, Dual ISP, MPLS L3VPN, BGP, Multicast, Clos pod)…" count={matchedLabs.length} total={LAB_PRESETS.length} compact onEnterFirst={()=>{const l=matchedLabs[0];if(!l)return;if(onLoadLab){onLoadLab(l.id,l.label);}else{requestOpenProject({kind:'lab',labId:l.id,name:l.label});onClose();}}}/>
   <ul className="pf-list" style={{maxHeight:210}}>
    {(labQuery.trim()?matchedLabs:matchedLabs.slice(0,8)).map(l=><li key={l.id} className="pf-item">
     <div className="pf-item-info"><strong>{l.label}</strong>{l.sub&&<small>{l.sub}</small>}</div>
     <div className="pf-item-btns"><button type="button" className="primary" onClick={()=>{if(onLoadLab){onLoadLab(l.id,l.label);}else{onOpenBoard(l.make(),l.label);onClose();}}}>Load lab</button></div>
    </li>)}
   </ul>
   {!matchedLabs.length&&<p className="ss-proj-empty">No built-in labs match “{labQuery}”.</p>}
  </section>
  {status&&<p className="pf-status" role="status">{status}</p>}
  {error&&<p className="pf-error" role="alert">{error}</p>}
 </DialogShell>;
}
