/* Built-in Feedback & Bug Reporter modal:
   Front-and-center 2-card direct submit (Google Form + #network-atlas-feedback Slack, with Copy Link fallback for strict iframes),
   plus an optional collapsible 2-step Diagnostics & Screenshot Report Builder so nobody mistakes a local draft for a sent submission. */
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {Board} from '../board.ts';
import {DialogShell} from './DialogShell.tsx';
import {
 buildFeedbackContext,clearFeedback,deleteFeedback,downloadFeedbackDigest,downloadFeedbackFile,
 downloadFeedbackImage,FEEDBACK_CATEGORIES,FEEDBACK_FORM_URL,FEEDBACK_SEVERITIES,filterFeedback,
 formatBytes,formatFeedbackSlackText,MAX_FEEDBACK_IMAGES,METAHUB_REPO_URL,readImageAttachment,
 saveFeedback,SLACK_FEEDBACK_CHANNEL,SLACK_FEEDBACK_URL,useFeedbackLog,
 type FeedbackCategory,type FeedbackContext,type FeedbackEntry,type FeedbackImage,type FeedbackSeverity,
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
 const [builderOpen,setBuilderOpen]=useState(false);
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
 const [fallbackUrl,setFallbackUrl]=useState<{label:string;url:string}|null>(null);
 const [status,setStatus]=useState('');
 const [error,setError]=useState('');
 const previewRef=useRef<HTMLTextAreaElement>(null);
 const urlRef=useRef<HTMLInputElement>(null);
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

 /* Support Ctrl/⌘+V screenshot paste while the optional report builder is open */
 useEffect(()=>{
  if(tab!=='new'||!builderOpen||submitted||lightbox)return;
  const onPaste=(e:ClipboardEvent)=>{
   const items=e.clipboardData?.items;
   if(!items)return;
   const imgs:File[]=[];
   for(const it of items){if(it.kind==='file'&&it.type.startsWith('image/')){const f=it.getAsFile();if(f)imgs.push(f);}}
   if(imgs.length){e.preventDefault();void addImageFiles(imgs);}
  };
  window.addEventListener('paste',onPaste);
  return()=>window.removeEventListener('paste',onPaste);
 },[tab,builderOpen,submitted,lightbox,images.length]); // eslint-disable-line react-hooks/exhaustive-deps

 /* Esc closes the screenshot lightbox first without closing the entire FeedbackDialog */
 useEffect(()=>{
  if(!lightbox)return;
  const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setLightbox(null);}};
  window.addEventListener('keydown',onKey,true);
  return()=>window.removeEventListener('keydown',onKey,true);
 },[lightbox]);

 async function copyUrl(label:string,url:string){
  setError('');
  let ok=false;
  try{
   if(typeof navigator!=='undefined'&&navigator.clipboard?.writeText){
    ok=await navigator.clipboard.writeText(url).then(()=>true,()=>false);
   }
  }catch{ok=false;}
  if(ok){
   setFallbackUrl(null);
   setStatus(`Copied ${label} link — paste it into your browser address bar.`);
  }else{
   setFallbackUrl({label,url});
   requestAnimationFrame(()=>{urlRef.current?.focus();urlRef.current?.select();});
   setStatus(`Clipboard is restricted here — press ⌘C / Ctrl+C on the highlighted ${label} link below.`);
  }
 }

 function handleSubmit(){
  setError('');
  try{
   const entry=saveFeedback({category,severity,title,details,steps,expected,images,context:diag});
   setSubmitted(entry);
   setTitle('');setDetails('');setSteps('');setExpected('');setImages([]);
   setStatus(`Step 1 complete — NOT sent yet. Click one of the green/blue buttons below to send to ${SLACK_FEEDBACK_CHANNEL} or the Feedback Form.`);
  }catch(err){
   setError(err instanceof Error?err.message:'Could not save feedback.');
  }
 }

 async function copyAndOpen(entry:FeedbackEntry,dest:'none'|'slack'|'form'='none'){
  const text=formatFeedbackSlackText(entry);
  const url=dest==='slack'?SLACK_FEEDBACK_URL:dest==='form'?FEEDBACK_FORM_URL:'';
  const label=dest==='slack'?SLACK_FEEDBACK_CHANNEL:'the Feedback Form';
  /* Start clipboard write while document is still focused, then open destination synchronously in the same click tick */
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
    ?`Copied — opening ${label}. Press ⌘V / Ctrl+V to paste${hasImgs&&dest==='slack'?' and drop your screenshots':''} (if a new tab didn’t open, click the direct link below).`
    :`Press ⌘C / Ctrl+C on the highlighted report below, then paste into ${label}.`);
  }else{
   setStatus(copied
    ?`Copied formatted report — now paste it in ${SLACK_FEEDBACK_CHANNEL} or the Feedback Form.`
    :'Clipboard access is restricted in this frame — press Ctrl/⌘+C on the highlighted report below.');
  }
 }

 return <DialogShell label="Send Feedback & Report Bugs" className="pf-dlg" onClose={onClose}>
  <div className="fb-tabs" role="tablist" aria-label="Feedback views">
   <button type="button" role="tab" aria-selected={tab==='new'} onClick={()=>{setTab('new');setError('');}}>How to Submit</button>
   <button type="button" role="tab" aria-selected={tab==='history'} onClick={()=>{setTab('history');setError('');}}>All Feedback ({history.length})</button>
  </div>

  {tab==='new'&&!submitted&&<div className="fb-submit-stack">
   <section className="pf-section fb-choose-box" aria-label="Submit feedback directly">
    <h4>Choose how to send your feedback to the team:</h4>
    <div className="fb-dest-grid">
     <div className="fb-dest-card fb-dest-form">
      <span className="fb-dest-tag">FASTEST · DIRECT TO TEAM INBOX</span>
      <strong>1. Official Feedback Form</strong>
      <p>Opens the Meta Google Form in a new tab. Fill it out and click Submit — every response lands directly in our tracker.</p>
      <div className="fb-dest-btns">
       <a className="primary" href={FEEDBACK_FORM_URL} target="_blank" rel="noopener noreferrer">Open Feedback Form ↗</a>
       <button type="button" onClick={()=>void copyUrl('Feedback Form',FEEDBACK_FORM_URL)}>Copy link</button>
      </div>
     </div>
     <div className="fb-dest-card fb-dest-slack">
      <span className="fb-dest-tag">BEST FOR SCREENSHOTS &amp; CHAT</span>
      <strong>2. {SLACK_FEEDBACK_CHANNEL} (Slack)</strong>
      <p>Opens our public team Slack channel. Drop screenshots, paste CLI errors, and see fixes as we ship them.</p>
      <div className="fb-dest-btns">
       <a className="slack-cta" href={SLACK_FEEDBACK_URL} target="_blank" rel="noopener noreferrer">Open Slack Channel ↗</a>
       <button type="button" onClick={()=>void copyUrl(SLACK_FEEDBACK_CHANNEL,SLACK_FEEDBACK_URL)}>Copy link</button>
      </div>
     </div>
    </div>
    {fallbackUrl&&<div className="fb-url-fallback">
     <label htmlFor="fb-copy-url">{fallbackUrl.label} URL (press ⌘C / Ctrl+C):</label>
     <input ref={urlRef} id="fb-copy-url" type="text" readOnly value={fallbackUrl.url} onFocus={e=>e.currentTarget.select()}/>
    </div>}
   </section>

   <section className="pf-section fb-helper-wrap" aria-label="Optional diagnostics report builder">
    <button type="button" className="fb-helper-toggle" aria-expanded={builderOpen} onClick={()=>setBuilderOpen(o=>!o)}>
     <span><strong>Optional:</strong> Draft a report with auto-captured device diagnostics &amp; screenshots</span>
     <span className="fb-caret">{builderOpen?'▾ Hide':'▸ Open'}</span>
    </button>

    {builderOpen&&<div className="fb-helper-form" role="group" aria-label="Optional diagnostics report builder">
     <p className="fb-warn-banner"><strong>2-Step Helper:</strong> Step 1 builds your formatted report locally — it is <strong>not sent</strong> until you copy and paste it into <strong>{SLACK_FEEDBACK_CHANNEL}</strong> or the <strong>Feedback Form</strong> in Step 2.</p>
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
      <button type="button" onClick={handleSubmit}>Build Report (Step 1 of 2 — Not Sent Yet)</button>
      <a href={METAHUB_REPO_URL} target="_blank" rel="noopener noreferrer">MetaHub ↗</a>
     </div>
    </div>}
   </section>
  </div>}

  {tab==='new'&&submitted&&<section className="pf-section" aria-label="Step 2 send your report">
   <p className="fb-warn-banner"><strong>Almost done — NOT sent yet!</strong> Click a button below to copy this report and open Slack or the Feedback Form, then press <strong>⌘V / Ctrl+V</strong> to submit it.</p>
   <div className="fb-step2-ctas">
    <button type="button" className="primary" onClick={()=>void copyAndOpen(submitted,'form')}>Copy &amp; Open Feedback Form ↗</button>
    <button type="button" className="slack-cta" onClick={()=>void copyAndOpen(submitted,'slack')}>Copy &amp; Open {SLACK_FEEDBACK_CHANNEL} (Slack) ↗</button>
   </div>
   <textarea ref={previewRef} className="fb-preview" readOnly value={formatFeedbackSlackText(submitted)} aria-label="Formatted feedback report"/>
   {submitted.images&&submitted.images.length>0&&<div className="fb-sub-imgs">
    <div className="fb-upload-head">
     <span><strong>Attached screenshots ({submitted.images.length})</strong> — download to drop into {SLACK_FEEDBACK_CHANNEL}</span>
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
    <a href={SLACK_FEEDBACK_URL} target="_blank" rel="noopener noreferrer">Direct Slack link ↗</a>
    <a href={FEEDBACK_FORM_URL} target="_blank" rel="noopener noreferrer">Direct Form link ↗</a>
    <button type="button" onClick={()=>void copyAndOpen(submitted,'none')}>Copy Text Only</button>
    <button type="button" onClick={()=>downloadFeedbackFile(submitted,{format:'md'})}>Download .md</button>
    <button type="button" onClick={()=>downloadFeedbackFile(submitted,{format:'json',includeBoard:attachBoard?board:undefined})}>{attachBoard&&board?'Bundle (.json + layout)':'Download .json'}</button>
    <button type="button" onClick={()=>{setSubmitted(null);setStatus('');}}>Back</button>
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
     <a href={FEEDBACK_FORM_URL} target="_blank" rel="noopener noreferrer">Open Feedback Form ↗</a>
     <a href={METAHUB_REPO_URL} target="_blank" rel="noopener noreferrer">MetaHub ↗</a>
    </div>
   </div>

   <div className="ss-proj-head">
    <h4>Your local drafts ({history.length})</h4>
    {history.length>0&&<div className="pf-item-btns">
     <button type="button" className="primary" onClick={()=>{downloadFeedbackDigest(history);setStatus(`Exported ${history.length} report(s) to Markdown digest.`);}}>Export all (.md)</button>
     <button type="button" onClick={()=>{clearFeedback();setStatus('Cleared local feedback drafts.');}}>Clear all</button>
    </div>}
   </div>

   {history.length>=2&&<div className="fb-filter-bar">
    <div className="fb-cats" role="group" aria-label="Filter feedback by category">
     <button type="button" aria-pressed={filterCat==='all'} onClick={()=>setFilterCat('all')}>All</button>
     {FEEDBACK_CATEGORIES.map(c=><button key={c.id} type="button" aria-pressed={filterCat===c.id} onClick={()=>setFilterCat(c.id)}>{c.label}</button>)}
    </div>
    <input type="text" aria-label="Search logged feedback" value={filterQuery} onChange={e=>setFilterQuery(e.target.value)} placeholder="Filter reports by keyword or device model…"/>
   </div>}

   {shownHistory.length===0?<p className="ss-proj-empty">{history.length===0?`No local drafts yet. Use the Google Form or ${SLACK_FEEDBACK_CHANNEL} above to send feedback directly to the team.`:'No local drafts match that filter.'}</p>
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
      <button type="button" onClick={()=>void copyAndOpen(item,'form')}>Send to Form ↗</button>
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
