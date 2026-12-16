/* Built-in Feedback & Bug Reporter modal: screenshot uploads/drag-drop/paste, #network-atlas-feedback Slack routing, and filterable All Feedback hub. */
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {Board} from '../board.ts';
import {DialogShell} from './DialogShell.tsx';
import {
 buildFeedbackContext,clearFeedback,deleteFeedback,downloadFeedbackDigest,downloadFeedbackFile,
 downloadFeedbackImage,FEEDBACK_CATEGORIES,FEEDBACK_FORM_URL,
 FEEDBACK_SEVERITIES,filterFeedback,formatBytes,formatFeedbackSlackText,MAX_FEEDBACK_IMAGES,
 METAHUB_REPO_URL,readImageAttachment,saveFeedback,SLACK_FEEDBACK_CHANNEL,SLACK_FEEDBACK_URL,
 useFeedbackLog,type FeedbackCategory,type FeedbackContext,type FeedbackEntry,type FeedbackImage,
 type FeedbackSeverity,
} from './feedback.ts';
import {formatRelativeTime} from './projects.ts';
import './projects-feedback.css';

export function FeedbackDialog({board,context,onClose}:{
 board?:Board;
 context?:Partial<FeedbackContext>;
 onClose:()=>void;
}){
 const history=useFeedbackLog();
 const [tab,setTab]=useState<'new'|'history'>('new');
 const [category,setCategory]=useState<FeedbackCategory>('bug');
 const [severity,setSeverity]=useState<FeedbackSeverity>('annoying');
 const [title,setTitle]=useState('');
 const [details,setDetails]=useState('');
 const [steps,setSteps]=useState('');
 const [expected,setExpected]=useState('');
 const [images,setImages]=useState<FeedbackImage[]>([]);
 const [imgDrag,setImgDrag]=useState(false);
 const [attachBoard,setAttachBoard]=useState(Boolean(board&&board.devices.length>0));
 const [submitted,setSubmitted]=useState<FeedbackEntry|null>(null);
 const [lightbox,setLightbox]=useState<FeedbackImage|null>(null);
 const [filterCat,setFilterCat]=useState<FeedbackCategory|'all'>('all');
 const [filterQuery,setFilterQuery]=useState('');
 const [status,setStatus]=useState('');
 const [error,setError]=useState('');
 const previewRef=useRef<HTMLTextAreaElement>(null);
 const imgInputRef=useRef<HTMLInputElement>(null);

 const diag=buildFeedbackContext({
  ...context,
  devices:board?.devices.length??context?.devices??0,
  cables:board?.cables.length??context?.cables??0,
  sites:board?.sites?.length??context?.sites??0,
 });
 const activeCat=FEEDBACK_CATEGORIES.find(c=>c.id===category)??FEEDBACK_CATEGORIES[0];
 const shownHistory=filterFeedback(history,{category:filterCat,query:filterQuery});

 async function addImageFiles(fileList:FileList|File[]){
  const incoming=[...fileList];
  if(!incoming.length)return;
  setError('');
  const room=MAX_FEEDBACK_IMAGES-images.length;
  if(room<=0){setError(`You can attach up to ${MAX_FEEDBACK_IMAGES} screenshots per report.`);return;}
  const added:FeedbackImage[]=[];
  const errs:string[]=[];
  for(const f of incoming.slice(0,room)){
   try{added.push(await readImageAttachment(f));}
   catch(e){errs.push(e instanceof Error?e.message:`Could not attach ${f.name}.`);}
  }
  if(added.length)setImages(prev=>[...prev,...added].slice(0,MAX_FEEDBACK_IMAGES));
  if(incoming.length>room)errs.push(`Only the first ${room} image(s) were added (max ${MAX_FEEDBACK_IMAGES}).`);
  if(errs.length)setError(errs[0]);
 }

 /* Support Ctrl/⌘+V screenshot paste anywhere while composing a report */
 useEffect(()=>{
  if(tab!=='new'||submitted||lightbox)return;
  const onPaste=(e:ClipboardEvent)=>{
   const items=e.clipboardData?.items;
   if(!items)return;
   const imgs:File[]=[];
   for(const it of items){if(it.kind==='file'&&it.type.startsWith('image/')){const f=it.getAsFile();if(f)imgs.push(f);}}
   if(imgs.length){e.preventDefault();void addImageFiles(imgs);}
  };
  window.addEventListener('paste',onPaste);
  return()=>window.removeEventListener('paste',onPaste);
 },[tab,submitted,lightbox,images.length]); // eslint-disable-line react-hooks/exhaustive-deps

 /* Esc closes the screenshot lightbox first without closing the entire FeedbackDialog */
 useEffect(()=>{
  if(!lightbox)return;
  const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setLightbox(null);}};
  window.addEventListener('keydown',onKey,true);
  return()=>window.removeEventListener('keydown',onKey,true);
 },[lightbox]);

 function handleSubmit(e:React.FormEvent){
  e.preventDefault();
  setError('');
  try{
   const entry=saveFeedback({category,severity,title,details,steps,expected,images,context:diag});
   setSubmitted(entry);
   setTitle('');setDetails('');setSteps('');setExpected('');setImages([]);
   setStatus(`Draft saved locally — click “Copy & Open ${SLACK_FEEDBACK_CHANNEL} ↗” or “Copy & Open Feedback Form ↗” below to send it to the team.`);
  }catch(err){
   setError(err instanceof Error?err.message:'Could not save feedback.');
  }
 }

 async function copyAndOpen(entry:FeedbackEntry,dest:'none'|'slack'|'form'='none'){
  const text=formatFeedbackSlackText(entry);
  const url=dest==='slack'?SLACK_FEEDBACK_URL:dest==='form'?FEEDBACK_FORM_URL:'';
  const label=dest==='slack'?SLACK_FEEDBACK_CHANNEL:'the Feedback Form';
  /* Start clipboard write while document is still focused, then open destination synchronously in the same click tick so both succeed */
  const copyP=typeof navigator!=='undefined'&&navigator.clipboard?.writeText?navigator.clipboard.writeText(text).then(()=>true,()=>false):Promise.resolve(false);
  if(url){try{window.open(url,'_blank','noopener,noreferrer');}catch{/* */}}
  const copied=await copyP;
  if(!copied){
   if(!previewRef.current){setSubmitted(entry);setTab('new');}
   requestAnimationFrame(()=>{previewRef.current?.focus();previewRef.current?.select();});
  }
  if(url){
   const hasImgs=(entry.images?.length??0)>0;
   setStatus(copied
    ?`Copied — opening ${label} (if blocked, click its direct link below), then press ⌘V / Ctrl+V${hasImgs&&dest==='slack'?' and drop your screenshots':''}.`
    :`Press ⌘C / Ctrl+C on the highlighted report below, then paste into ${label} (use its direct link if blocked).`);
  }else{
   setStatus(copied
    ?`Copied formatted report — paste it in ${SLACK_FEEDBACK_CHANNEL} or the Feedback Form.`
    :'Clipboard access is restricted in this frame — press Ctrl/⌘+C on the highlighted report below.');
  }
 }

 return <DialogShell label="Feedback & Bug Reports" className="pf-dlg" onClose={onClose}>
  <div className="fb-tabs" role="tablist" aria-label="Feedback views">
   <button type="button" role="tab" aria-selected={tab==='new'} onClick={()=>{setTab('new');setError('');}}>Report a bug / Idea</button>
   <button type="button" role="tab" aria-selected={tab==='history'} onClick={()=>{setTab('history');setError('');}}>All feedback ({history.length})</button>
  </div>

  {tab==='new'&&!submitted&&<form className="pf-section" onSubmit={handleSubmit}>
   <div className="fb-hub-banner">
    <div>
     <strong>Send feedback directly to the Network Atlas team</strong>
     <small>This page runs locally in your browser without a backend — submit via the official Google Form or post with screenshots in <strong>{SLACK_FEEDBACK_CHANNEL}</strong>.</small>
    </div>
    <div className="pf-actions">
     <a className="primary" href={FEEDBACK_FORM_URL} target="_blank" rel="noopener noreferrer">Open Official Feedback Form ↗</a>
     <a href={SLACK_FEEDBACK_URL} target="_blank" rel="noopener noreferrer">Open {SLACK_FEEDBACK_CHANNEL} (Slack) ↗</a>
    </div>
   </div>
   <div className="fb-cats" role="group" aria-label="Feedback category">
    {FEEDBACK_CATEGORIES.map(c=><button key={c.id} type="button" aria-pressed={category===c.id} onClick={()=>{setCategory(c.id);if(c.id==='feature')setSeverity('polish');}}>{c.label}</button>)}
   </div>
   <div className="fb-sev" role="group" aria-label="Impact severity">
    <span>Impact:</span>
    {FEEDBACK_SEVERITIES.map(s=><button key={s.id} type="button" className={`sev-${s.id}`} aria-pressed={severity===s.id} onClick={()=>setSeverity(s.id)}>{s.label}</button>)}
   </div>
   <div className="pf-field">
    <label htmlFor="fb-title">Short summary</label>
    <input id="fb-title" type="text" value={title} onChange={e=>setTitle(e.target.value)} placeholder={activeCat.placeholder} maxLength={140}/>
   </div>
   <div className="pf-field">
    <label htmlFor="fb-details">What happened or what should improve?</label>
    <textarea id="fb-details" value={details} onChange={e=>setDetails(e.target.value)} placeholder="Describe the glitch, wrong command output, or feature you want..." rows={3}/>
   </div>
   <div className="pf-field">
    <label htmlFor="fb-steps">Steps to reproduce (optional)</label>
    <textarea id="fb-steps" value={steps} onChange={e=>setSteps(e.target.value)} placeholder="1. Open Data Center 3D&#10;2. Click..." rows={2}/>
   </div>
   <div className="pf-field">
    <label htmlFor="fb-expected">Expected behavior (optional)</label>
    <input id="fb-expected" type="text" value={expected} onChange={e=>setExpected(e.target.value)} placeholder="What you expected Network Atlas to do"/>
   </div>

   <div className={`fb-upload pf-dropzone${imgDrag?' is-drag':''}`}
    onDragOver={e=>{e.preventDefault();setImgDrag(true);}}
    onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setImgDrag(false);}}
    onDrop={e=>{e.preventDefault();setImgDrag(false);if(e.dataTransfer.files?.length)void addImageFiles(e.dataTransfer.files);}}>
    <input ref={imgInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden onChange={e=>{if(e.target.files?.length)void addImageFiles(e.target.files);e.target.value='';}}/>
    <div className="fb-upload-head">
     <span><strong>Screenshots</strong> ({images.length}/{MAX_FEEDBACK_IMAGES}) — upload, drag &amp; drop, or paste (⌘V / Ctrl+V)</span>
     <button type="button" disabled={images.length>=MAX_FEEDBACK_IMAGES} onClick={()=>imgInputRef.current?.click()}>Add pictures…</button>
    </div>
    {imgDrag&&<p className="pf-drop-hint">Drop PNG, JPEG, WebP, or GIF screenshots here</p>}
    {images.length>0&&<ul className="fb-thumbs">
     {images.map(im=><li key={im.id} className="fb-thumb">
      <button type="button" className="fb-thumb-open" title={`Preview ${im.name}`} onClick={()=>setLightbox(im)}><img src={im.dataUrl} alt={im.name}/></button>
      <div className="fb-thumb-meta"><span title={im.name}>{im.name}</span><small>{formatBytes(im.size)}</small></div>
      <button type="button" className="fb-thumb-x" aria-label={`Remove ${im.name}`} onClick={()=>setImages(prev=>prev.filter(x=>x.id!==im.id))}>×</button>
     </li>)}
    </ul>}
   </div>

   <div className="fb-diag">
    <strong>Auto-attached diagnostics (no personal data):</strong> workspace <code>{diag.workspace}</code> · level <code>{diag.level}</code> · {diag.devices} devices / {diag.cables} links{diag.selectedDevice?` · selected ${diag.selectedDevice}${diag.selectedModel?` (${diag.selectedModel})`:''}`:''}{diag.recentActions?.length?` · ${diag.recentActions.length} recent events`:''} · {diag.storage} storage
   </div>
   {board&&board.devices.length>0&&<label className="fb-check"><input type="checkbox" checked={attachBoard} onChange={e=>setAttachBoard(e.target.checked)}/>Include current network layout when downloading bundle (helps reproduce topology bugs)</label>}
   <div className="pf-actions">
    <button type="submit">Draft &amp; Format Report (Step 1 of 2)</button>
    <a href={METAHUB_REPO_URL} target="_blank" rel="noopener noreferrer">MetaHub ↗</a>
   </div>
  </form>}

  {tab==='new'&&submitted&&<section className="pf-section" aria-label="Submitted report">
   <h4>Step 2 of 2 — Paste into {SLACK_FEEDBACK_CHANNEL} or the Feedback Form</h4>
   <textarea ref={previewRef} className="fb-preview" readOnly value={formatFeedbackSlackText(submitted)} aria-label="Slack-formatted feedback report"/>
   {submitted.images&&submitted.images.length>0&&<div className="fb-sub-imgs">
    <div className="fb-upload-head">
     <span><strong>Attached screenshots ({submitted.images.length})</strong> — click to preview or download to drop into Slack</span>
     {submitted.images.length>1&&<button type="button" onClick={()=>{submitted.images!.forEach(downloadFeedbackImage);setStatus(`Downloaded ${submitted.images!.length} screenshots — drag them into ${SLACK_FEEDBACK_CHANNEL}.`);}}>Download all pictures</button>}
    </div>
    <ul className="fb-thumbs">
     {submitted.images.map(im=><li key={im.id} className="fb-thumb">
      <button type="button" className="fb-thumb-open" title={`Preview ${im.name}`} onClick={()=>setLightbox(im)}><img src={im.dataUrl} alt={im.name}/></button>
      <div className="fb-thumb-meta"><span title={im.name}>{im.name}</span><small>{formatBytes(im.size)}</small></div>
      <button type="button" className="fb-thumb-dl" title={`Download ${im.name}`} onClick={()=>downloadFeedbackImage(im)}>Save</button>
     </li>)}
    </ul>
   </div>}
   <div className="pf-actions">
    <button type="button" className="primary" onClick={()=>void copyAndOpen(submitted,'slack')}>Copy &amp; Open {SLACK_FEEDBACK_CHANNEL} ↗</button>
    <button type="button" onClick={()=>void copyAndOpen(submitted,'form')}>Copy &amp; Open Feedback Form ↗</button>
    <a href={FEEDBACK_FORM_URL} target="_blank" rel="noopener noreferrer">Form link ↗</a>
    <a href={SLACK_FEEDBACK_URL} target="_blank" rel="noopener noreferrer">Slack link ↗</a>
    <button type="button" onClick={()=>void copyAndOpen(submitted,'none')}>Copy Text</button>
    <button type="button" onClick={()=>downloadFeedbackFile(submitted,{format:'md'})}>Download .md</button>
    <button type="button" onClick={()=>downloadFeedbackFile(submitted,{format:'json',includeBoard:attachBoard?board:undefined})}>{attachBoard&&board?'Bundle (.json + layout)':'Download .json'}</button>
    <button type="button" onClick={()=>{setSubmitted(null);setStatus('');}}>Log another</button>
   </div>
  </section>}

  {tab==='history'&&<section className="pf-section" aria-label="All feedback hub">
   <div className="fb-hub-banner">
    <div>
     <strong>Central Team Feedback — Slack &amp; Google Form</strong>
     <small>See teammate bug reports, uploaded screenshots, and fix updates in <strong>{SLACK_FEEDBACK_CHANNEL}</strong>, or submit structured feedback via the official Google Form.</small>
    </div>
    <div className="pf-actions">
     <a className="primary" href={SLACK_FEEDBACK_URL} target="_blank" rel="noopener noreferrer">Open {SLACK_FEEDBACK_CHANNEL} ↗</a>
     <a href={FEEDBACK_FORM_URL} target="_blank" rel="noopener noreferrer">Submit via Form ↗</a>
     <a href={METAHUB_REPO_URL} target="_blank" rel="noopener noreferrer">MetaHub ↗</a>
    </div>
   </div>

   <div className="ss-proj-head">
    <h4>Your logged reports ({history.length})</h4>
    {history.length>0&&<div className="pf-item-btns">
     <button type="button" className="primary" onClick={()=>{downloadFeedbackDigest(history);setStatus(`Exported ${history.length} report(s) to Markdown digest.`);}}>Export all (.md)</button>
     <button type="button" onClick={()=>{clearFeedback();setStatus('Cleared local feedback history.');}}>Clear all</button>
    </div>}
   </div>

   {history.length>=2&&<div className="fb-filter-bar">
    <div className="fb-cats" role="group" aria-label="Filter feedback by category">
     <button type="button" aria-pressed={filterCat==='all'} onClick={()=>setFilterCat('all')}>All</button>
     {FEEDBACK_CATEGORIES.map(c=><button key={c.id} type="button" aria-pressed={filterCat===c.id} onClick={()=>setFilterCat(c.id)}>{c.label}</button>)}
    </div>
    <input type="text" aria-label="Search logged feedback" value={filterQuery} onChange={e=>setFilterQuery(e.target.value)} placeholder="Filter reports by keyword or device model…"/>
   </div>}

   {shownHistory.length===0?<p className="ss-proj-empty">{history.length===0?`No local reports logged yet. Switch to Report a bug / Idea to log an issue with screenshots, or open ${SLACK_FEEDBACK_CHANNEL} above to see all team feedback.`:'No logged reports match that filter.'}</p>
   :<ul className="pf-list">
    {shownHistory.map(item=><li key={item.id} className="pf-item">
     <div className="pf-item-info">
      <strong><span className={`fb-badge sev-${item.severity}`}>{FEEDBACK_SEVERITIES.find(s=>s.id===item.severity)?.label??item.severity}</span> [{FEEDBACK_CATEGORIES.find(c=>c.id===item.category)?.label??item.category}] {item.title}</strong>
      <small>{formatRelativeTime(item.createdAt)} · {item.context.workspace} · {item.context.devices} devices{item.images?.length?` · ${item.images.length} picture${item.images.length===1?'':'s'}`:''}</small>
      {item.images&&item.images.length>0&&<div className="fb-hist-thumbs">
       {item.images.map(im=><button key={im.id} type="button" className="fb-hist-thumb" title={`Preview ${im.name}`} onClick={()=>setLightbox(im)}><img src={im.dataUrl} alt={im.name}/></button>)}
      </div>}
     </div>
     <div className="pf-item-btns">
      <button type="button" className="primary" onClick={()=>void copyAndOpen(item,'slack')}>Send to Slack ↗</button>
      <button type="button" onClick={()=>void copyAndOpen(item,'none')}>Copy</button>
      <button type="button" onClick={()=>downloadFeedbackFile(item,{format:'json'})}>.json</button>
      <button type="button" className="danger" onClick={()=>deleteFeedback(item.id)}>Remove</button>
     </div>
    </li>)}
   </ul>}
  </section>}

  {status&&<p className="pf-status" role="status">{status}</p>}
  {error&&<p className="pf-error" role="alert">{error}</p>}

  {lightbox&&typeof document!=='undefined'&&createPortal(<div className="fb-lightbox" role="dialog" aria-modal="true" aria-label={`Preview ${lightbox.name}`} onPointerDown={e=>{if(e.target===e.currentTarget)setLightbox(null);}}>
   <div className="fb-lightbox-card">
    <header><strong>{lightbox.name}</strong><small>{formatBytes(lightbox.size)}{lightbox.width&&lightbox.height?` · ${lightbox.width}×${lightbox.height}`:''}</small><span className="lg-spacer"/><button type="button" onClick={()=>downloadFeedbackImage(lightbox)}>Download</button><button type="button" aria-label="Close image preview" onClick={()=>setLightbox(null)}>×</button></header>
    <img src={lightbox.dataUrl} alt={lightbox.name}/>
   </div>
  </div>,document.body)}
 </DialogShell>;
}
