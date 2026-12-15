/* Built-in Feedback & Bug Reporter modal: category, severity, auto-diagnostics + recent actions, Copy/Download, and Export All digest. */
import {useRef,useState} from 'react';
import type {Board} from '../board.ts';
import {DialogShell} from './DialogShell.tsx';
import {
 buildFeedbackContext,clearFeedback,deleteFeedback,downloadFeedbackDigest,downloadFeedbackFile,
 FEEDBACK_CATEGORIES,FEEDBACK_SEVERITIES,formatFeedbackMarkdown,METAHUB_REPO_URL,saveFeedback,
 useFeedbackLog,type FeedbackCategory,type FeedbackContext,type FeedbackEntry,type FeedbackSeverity,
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
 const [attachBoard,setAttachBoard]=useState(Boolean(board&&board.devices.length>0));
 const [submitted,setSubmitted]=useState<FeedbackEntry|null>(null);
 const [status,setStatus]=useState('');
 const [error,setError]=useState('');
 const previewRef=useRef<HTMLTextAreaElement>(null);

 const diag=buildFeedbackContext({
  ...context,
  devices:board?.devices.length??context?.devices??0,
  cables:board?.cables.length??context?.cables??0,
  sites:board?.sites?.length??context?.sites??0,
 });
 const activeCat=FEEDBACK_CATEGORIES.find(c=>c.id===category)??FEEDBACK_CATEGORIES[0];

 function handleSubmit(e:React.FormEvent){
  e.preventDefault();
  setError('');
  try{
   const entry=saveFeedback({category,severity,title,details,steps,expected,context:diag});
   setSubmitted(entry);
   setTitle('');setDetails('');setSteps('');setExpected('');
   setStatus('Feedback saved! Copy the report below or download it to share with the Network Atlas team.');
  }catch(err){
   setError(err instanceof Error?err.message:'Could not save feedback.');
  }
 }

 async function copyMarkdown(entry:FeedbackEntry){
  const md=formatFeedbackMarkdown(entry);
  try{
   await navigator.clipboard.writeText(md);
   setStatus('Copied structured report to clipboard — paste it in Slack or a Meta Task.');
  }catch{
   if(!previewRef.current){setSubmitted(entry);setTab('new');}
   requestAnimationFrame(()=>{previewRef.current?.focus();previewRef.current?.select();});
   setStatus('Clipboard access is restricted in this frame — press Ctrl/⌘+C on the highlighted report below.');
  }
 }

 return <DialogShell label="Feedback & Bug Reports" className="pf-dlg" onClose={onClose}>
  <div className="fb-tabs" role="tablist" aria-label="Feedback views">
   <button type="button" role="tab" aria-selected={tab==='new'} onClick={()=>{setTab('new');setError('');}}>Report a bug / Idea</button>
   <button type="button" role="tab" aria-selected={tab==='history'} onClick={()=>{setTab('history');setError('');}}>Saved reports ({history.length})</button>
  </div>

  {tab==='new'&&!submitted&&<form className="pf-section" onSubmit={handleSubmit}>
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
   <div className="fb-diag">
    <strong>Auto-attached diagnostics (no personal data):</strong> workspace <code>{diag.workspace}</code> · level <code>{diag.level}</code> · {diag.devices} devices / {diag.cables} links{diag.selectedDevice?` · selected ${diag.selectedDevice}${diag.selectedModel?` (${diag.selectedModel})`:''}`:''}{diag.recentActions?.length?` · ${diag.recentActions.length} recent events`:''} · {diag.storage} storage
   </div>
   {board&&board.devices.length>0&&<label className="fb-check"><input type="checkbox" checked={attachBoard} onChange={e=>setAttachBoard(e.target.checked)}/>Include current network layout when downloading bundle (helps reproduce topology bugs)</label>}
   <div className="pf-actions">
    <button type="submit" className="primary">Save feedback report</button>
    <a href={METAHUB_REPO_URL} target="_blank" rel="noopener noreferrer">Open MetaHub repo ↗</a>
   </div>
  </form>}

  {tab==='new'&&submitted&&<section className="pf-section" aria-label="Submitted report">
   <h4>Report ready to share</h4>
   <textarea ref={previewRef} className="fb-preview" readOnly value={formatFeedbackMarkdown(submitted)} aria-label="Formatted feedback report"/>
   <div className="pf-actions">
    <button type="button" className="primary" onClick={()=>void copyMarkdown(submitted)}>Copy Report</button>
    <button type="button" onClick={()=>downloadFeedbackFile(submitted,{format:'md'})}>Download .md</button>
    <button type="button" onClick={()=>downloadFeedbackFile(submitted,{format:'json',includeBoard:attachBoard?board:undefined})}>{attachBoard&&board?'Download Bundle (.json + layout)':'Download .json'}</button>
    <a href={METAHUB_REPO_URL} target="_blank" rel="noopener noreferrer">MetaHub ↗</a>
    <button type="button" onClick={()=>{setSubmitted(null);setStatus('');}}>Log another</button>
   </div>
  </section>}

  {tab==='history'&&<section className="pf-section" aria-label="Saved feedback history">
   <div className="ss-proj-head">
    <h4>Saved feedback ({history.length})</h4>
    {history.length>0&&<div className="pf-item-btns">
     <button type="button" className="primary" onClick={()=>{downloadFeedbackDigest(history);setStatus(`Exported ${history.length} report(s) to Markdown digest.`);}}>Export all (.md)</button>
     <button type="button" onClick={()=>{clearFeedback();setStatus('Cleared feedback history.');}}>Clear all</button>
    </div>}
   </div>
   {history.length===0?<p className="ss-proj-empty">No feedback reports logged yet. Switch to <strong>Report a bug / Idea</strong> to log a glitch, CLI issue, or suggestion.</p>
   :<ul className="pf-list">
    {history.map(item=><li key={item.id} className="pf-item">
     <div className="pf-item-info">
      <strong><span className={`fb-badge sev-${item.severity}`}>{FEEDBACK_SEVERITIES.find(s=>s.id===item.severity)?.label??item.severity}</span> [{FEEDBACK_CATEGORIES.find(c=>c.id===item.category)?.label??item.category}] {item.title}</strong>
      <small>{formatRelativeTime(item.createdAt)} · {item.context.workspace} · {item.context.devices} devices</small>
     </div>
     <div className="pf-item-btns">
      <button type="button" className="primary" onClick={()=>void copyMarkdown(item)}>Copy</button>
      <button type="button" onClick={()=>downloadFeedbackFile(item,{format:'md'})}>.md</button>
      <button type="button" className="danger" onClick={()=>deleteFeedback(item.id)}>Remove</button>
     </div>
    </li>)}
   </ul>}
  </section>}

  {status&&<p className="pf-status" role="status">{status}</p>}
  {error&&<p className="pf-error" role="alert">{error}</p>}
 </DialogShell>;
}
