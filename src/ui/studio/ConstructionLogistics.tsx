import {useEffect,useId,useRef,useState} from 'react';
import {addWorkEntry,formatReceivingQuantity,logisticsSummary,parseReceivingQuantity,receivingRows,removeWorkEntry,setReceivingQuantity,updateWorkEntry,LOGISTICS_LIMITS,WORK_KIND,WORK_STATUS,type LogisticsMaterial,type LogisticsPlan,type WorkEntry} from './logistics.ts';
import './logistics.css';

type Props={plan?:LogisticsPlan;onChange:(p:LogisticsPlan)=>void;materials:readonly LogisticsMaterial[];view:'materials'|'build';onGoBuild?:()=>void};
const qty=(value:number|null)=>value===null?'—':formatReceivingQuantity(value);

export function ConstructionLogistics({plan,onChange,materials,view,onGoBuild}:Props){
 const titleId=useId();
 if(view==='build')return <WorkRegister titleId={titleId} plan={plan} onChange={onChange} materials={materials}/>;
 const rows=receivingRows(plan,materials),s=logisticsSummary(plan,materials);
 return <section className="st-card st-logistics" aria-labelledby={titleId}>
  <header className="st-logistics-head"><div><h3 id={titleId}>Materials receiving</h3><p>Record actual quantities in the unit shown. Leave unknown counts blank. Short compares recorded receipts with the current plan.</p></div>
   {onGoBuild&&<button type="button" onClick={onGoBuild}>Go to Build register</button>}
  </header>
  {rows.length===0?<p className="st-logistics-empty">No material lines to track yet.</p>:<>
   <p className="st-logistics-summary"><strong>{s.receivedLines}</strong> received · <strong>{s.orderedLines}</strong> ordered · <strong>{s.shortLines}</strong> short · {s.notTrackedLines} not tracked{s.outsidePlanLines?` · ${s.outsidePlanLines} outside plan`:''}</p>
   <ul className="st-logistics-list" aria-label="Receiving lines">{rows.map(row=><li key={row.key} className="st-logistics-material">
    <div className="st-logistics-name"><strong>{row.item}</strong><span className="st-logistics-meta">{row.category} · Unit: {row.unit}</span><span className="st-logistics-state" data-tone={row.status==='Short'?'warn':row.status==='Received'?'ok':undefined}>{row.status}</span></div>
    <div className="st-logistics-quantities">
     <div className="st-logistics-quantity"><span>Planned</span><strong>{qty(row.planned)}</strong></div>
     <QuantityInput label="Ordered" context={`${row.item} (${row.unit}, ${row.category})`} value={row.ordered} onValue={n=>onChange(setReceivingQuantity(plan,row,'ordered',n))}/>
     <QuantityInput label="Received" context={`${row.item} (${row.unit}, ${row.category})`} value={row.received} onValue={n=>onChange(setReceivingQuantity(plan,row,'received',n))}/>
     <div className="st-logistics-quantity"><span>Short vs plan</span><strong>{qty(row.short)}</strong></div>
    </div>
   </li>)}</ul>
  </>}
 </section>;
}

function QuantityInput({label,context,value,onValue}:{label:string;context:string;value:number|null;onValue:(v:number|null)=>void}){
 const id=useId(),[draft,setDraft]=useState<string|null>(null),[rejected,setRejected]=useState(false),cancel=useRef(false);
 const invalid=draft!==null&&parseReceivingQuantity(draft)===undefined;
 return <div className="st-logistics-quantity">
  <label htmlFor={id}>{label}</label>
  <input id={id} type="text" inputMode="decimal" autoComplete="off" value={draft??(value===null?'':formatReceivingQuantity(value))} aria-label={`${label} quantity for ${context}`} aria-invalid={invalid||undefined} aria-describedby={invalid||rejected?`${id}-error`:undefined}
   onChange={e=>{setDraft(e.currentTarget.value);setRejected(false);}}
   onKeyDown={e=>{if(e.key==='Escape'||e.key==='Enter'){e.preventDefault();e.stopPropagation();cancel.current=e.key==='Escape';e.currentTarget.blur();}}}
   onBlur={()=>{const discard=cancel.current;cancel.current=false;if(!discard&&draft!==null){const n=parseReceivingQuantity(draft);setRejected(n===undefined);if(n!==undefined&&n!==value)onValue(n);}else setRejected(false);setDraft(null);}}/>
  {(invalid||rejected)&&<small className="st-logistics-error" id={`${id}-error`} role="status">{invalid?'Enter a non-negative number.':'Invalid number discarded.'}</small>}
 </div>;
}

function WorkRegister({titleId,plan,onChange,materials}:{titleId:string}&Omit<Props,'view'|'onGoBuild'>){
 const [editing,setEditing]=useState<number|null>(null),[removing,setRemoving]=useState<number|null>(null);
 const addButton=useRef<HTMLButtonElement>(null),titleInput=useRef<HTMLInputElement>(null),focusNew=useRef(false),focusAdd=useRef(false);
 const work=plan?.work??[],s=logisticsSummary(plan,materials),full=work.length>=LOGISTICS_LIMITS.workEntries;
 useEffect(()=>{if(focusNew.current&&titleInput.current){titleInput.current.focus();focusNew.current=false;}if(focusAdd.current&&!full){addButton.current?.focus();focusAdd.current=false;}},[editing,work.length,full]);
 const add=()=>{if(full)return;const next=addWorkEntry(plan,'work');focusNew.current=true;setRemoving(null);setEditing(next.work[next.work.length-1].id);onChange(next);};
 return <section className="st-card st-logistics" aria-labelledby={titleId}>
  <header className="st-logistics-head"><div><h3 id={titleId}>Construction work &amp; risks</h3><p>Coordinate site work and delivery handoffs. This register is separate from the build checklist.</p></div><button type="button" className="primary" ref={addButton} disabled={full} onClick={add}>Add entry</button></header>
  {full&&<p className="st-logistics-empty">The register is full ({LOGISTICS_LIMITS.workEntries} entries). Remove an entry to add another.</p>}
  {work.length===0?<p className="st-logistics-empty">No entries yet. Add a work item or risk to track an owner, location, date, and blockers.</p>:<>
   <p className="st-logistics-summary"><strong>{s.openEntries}</strong> open · <strong>{s.blockedEntries}</strong> blocked · <strong>{s.openRisks}</strong> open risks · {s.workEntries} total</p>
   <ul className="st-logistics-list" aria-label="Work and risk entries">{work.map(entry=>{
    const {id,kind,title,owner,location,neededBy,status,blockers}=entry,expanded=editing===id,editor=`${titleId}-entry-${id}`;
    const update=(patch:Partial<Omit<WorkEntry,'id'>>)=>onChange(updateWorkEntry(plan,id,patch));
    return <li key={id} className="st-logistics-entry">
     <button type="button" className="st-logistics-entry-toggle" aria-expanded={expanded} aria-controls={editor} onClick={()=>{setEditing(expanded?null:id);setRemoving(null);}}>
      <span className="st-logistics-entry-copy"><strong>{title.trim()||'Untitled entry'}</strong><span className="st-logistics-meta">{[WORK_KIND[kind],owner,location,neededBy&&`Needed ${neededBy}`].filter(Boolean).join(' · ')}</span></span>
      <span className="st-logistics-state" data-tone={status==='blocked'?'warn':status==='done'?'ok':undefined}>{WORK_STATUS[status]}</span>
     </button>
     {!expanded&&blockers.trim()&&<p className="st-logistics-blocker"><strong>Blockers:</strong> {blockers}</p>}
     <div id={editor} hidden={!expanded}>{expanded&&<>
      <div className="st-logistics-fields">
       <label htmlFor={`${editor}-title`} className="st-logistics-wide">Title<input id={`${editor}-title`} maxLength={LOGISTICS_LIMITS.title} ref={titleInput} value={title} onChange={e=>update({title:e.currentTarget.value})}/></label>
       <div className="st-logistics-field"><label htmlFor={`${editor}-type`}>Type</label><select id={`${editor}-type`} value={kind} onChange={e=>update({kind:e.currentTarget.value as WorkEntry['kind']})}>{Object.entries(WORK_KIND).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></div>
       <div className="st-logistics-field"><label htmlFor={`${editor}-status`}>Status</label><select id={`${editor}-status`} value={status} onChange={e=>update({status:e.currentTarget.value as WorkEntry['status']})}>{Object.entries(WORK_STATUS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></div>
       <label>Owner / crew<input maxLength={LOGISTICS_LIMITS.owner} value={owner} onChange={e=>update({owner:e.currentTarget.value})}/></label>
       <label>Delivery / staging location<input maxLength={LOGISTICS_LIMITS.location} value={location} onChange={e=>update({location:e.currentTarget.value})}/></label>
       <label>Needed by<input type="date" max="9999-12-31" value={neededBy} onChange={e=>update({neededBy:e.currentTarget.value})}/></label>
       <div className="st-logistics-field st-logistics-wide"><label htmlFor={`${editor}-blockers`}>Blockers</label><textarea id={`${editor}-blockers`} rows={2} maxLength={LOGISTICS_LIMITS.blockers} value={blockers} onChange={e=>update({blockers:e.currentTarget.value})}/></div>
      </div>
      <div className="st-logistics-actions">
       <button type="button" className={removing===id?'danger':'ghost'} onClick={()=>{if(removing!==id){setRemoving(id);return;}setRemoving(null);setEditing(null);focusAdd.current=true;onChange(removeWorkEntry(plan,id));}}>{removing===id?'Confirm removal':'Remove entry'}</button>
       {removing===id&&<button type="button" onClick={e=>{const previous=e.currentTarget.previousElementSibling;setRemoving(null);if(previous instanceof HTMLElement)previous.focus();}}>Keep entry</button>}
      </div>
     </>}</div>
    </li>;
   })}</ul>
  </>}
 </section>;
}
