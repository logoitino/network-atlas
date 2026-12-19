import {useEffect,useId,useRef,useState} from 'react';
import {copyText} from '../clipboard.ts';
import {
 addWorkEntry,
 formatReceivingQuantity,
 logisticsSummary,
 markAllOrderedAsPlanned,
 markOrderedAsReceived,
 parseReceivingQuantity,
 receivingRows,
 removeWorkEntry,
 setReceivingQuantity,
 updateWorkEntry,
 LOGISTICS_LIMITS,
 WORK_KIND,
 WORK_PRIORITY,
 WORK_STATUS,
 type LogisticsCategory,
 type LogisticsMaterial,
 type LogisticsPlan,
 type WorkEntry,
} from './logistics.ts';
import {
 CATEGORY_LABELS,
 addCustomItem,
 buildEstimatePdf,
 estimateCsv,
 estimateRows,
 estimateSummary,
 estimateTsv,
 formatMoney,
 normalizeProductUrl,
 parseMoneyInput,
 removeCustomItem,
 resolvedEstimateSettings,
 setMaterialSpec,
 updateCustomItem,
 updateEstimateSettings,
 type EstimateContext,
 type EstimateRow,
} from './estimating.ts';
import './logistics.css';

type ExportCallbacks={
 projectName?:string;
 scaleLabel?:string;
 vendorLabel?:string;
 estimateCtx?:EstimateContext;
 onDownloadText?:(filename:string,mime:string,text:string)=>void;
 onDownloadBytes?:(filename:string,mime:string,bytes:Uint8Array)=>void;
};

type Props={
 plan?:LogisticsPlan;
 onChange:(p:LogisticsPlan)=>void;
 materials:readonly LogisticsMaterial[];
 view:'materials'|'build';
 onGoBuild?:()=>void;
}&ExportCallbacks;

const qty=(value:number|null)=>value===null?'—':formatReceivingQuantity(value);
const slugify=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'project';

function hostOf(url:string):string{
 try{return new URL(url).hostname.replace(/^www\./,'');}catch{return 'Product link';}
}

export function ConstructionLogistics({plan,onChange,materials,view,onGoBuild,projectName,scaleLabel,vendorLabel,estimateCtx,onDownloadText,onDownloadBytes}:Props){
 const titleId=useId(),estId=useId();
 const [recvFilter,setRecvFilter]=useState<'all'|'short'|'unordered'|'linked'>('all');
 if(view==='build')return <WorkRegister titleId={titleId} plan={plan} onChange={onChange} materials={materials}/>;

 const rows=receivingRows(plan,materials,{includeCustom:true}),s=logisticsSummary(plan,materials);
 const specs=plan?.specs??{},customById=new Map((plan?.customItems??[]).map(c=>[c.id,c]));
 const filteredRows=rows.filter(r=>{
  if(recvFilter==='short')return r.status==='Short';
  if(recvFilter==='unordered')return r.status==='Not tracked';
  if(recvFilter==='linked'){
   const url=r.customId?customById.get(r.customId)?.productUrl:specs[r.key]?.productUrl;
   return Boolean(url);
  }
  return true;
 });

 return <>
  <ProjectEstimator
   titleId={estId}
   plan={plan}
   onChange={onChange}
   materials={materials}
   projectName={projectName}
   scaleLabel={scaleLabel}
   vendorLabel={vendorLabel}
   estimateCtx={estimateCtx}
   onDownloadText={onDownloadText}
   onDownloadBytes={onDownloadBytes}
  />
  <section className="st-card st-logistics" aria-labelledby={titleId}>
   <header className="st-logistics-head">
    <div>
     <h3 id={titleId}>Materials receiving</h3>
     <p>Record actual quantities in the unit shown. Leave unknown counts blank. Short compares recorded receipts with the current plan.</p>
    </div>
    <div className="st-logistics-head-actions">
     {rows.some(r=>r.planned!==null&&r.ordered===null)&&<button type="button" className="ghost" onClick={()=>onChange(markAllOrderedAsPlanned(plan,materials))}>Order all planned</button>}
     {rows.some(r=>(r.ordered??r.planned)!==null&&r.received===null)&&<button type="button" className="ghost" onClick={()=>onChange(markOrderedAsReceived(plan,materials))}>Receive all ordered</button>}
     {onGoBuild&&<button type="button" onClick={onGoBuild}>Go to Build register</button>}
    </div>
   </header>
   {rows.length===0?<p className="st-logistics-empty">No material lines to track yet.</p>:<>
    <p className="st-logistics-summary"><strong>{s.receivedLines}</strong> received · <strong>{s.orderedLines}</strong> ordered · <strong>{s.shortLines}</strong> short · {s.notTrackedLines} not tracked{s.outsidePlanLines?` · ${s.outsidePlanLines} outside plan`:''}{(plan?.customItems?.length)?` · ${plan.customItems.length} custom`:''}</p>
    {rows.length>3&&<div className="st-filter-pills" role="group" aria-label="Filter receiving lines">
     {([['all',`All (${rows.length})`],['short',`Short (${rows.filter(r=>r.status==='Short').length})`],['unordered',`Unordered (${rows.filter(r=>r.status==='Not tracked').length})`],['linked','With product link']] as const).map(([id,lbl])=>
      <button key={id} type="button" className="ghost st-pill-btn" aria-pressed={recvFilter===id} onClick={()=>setRecvFilter(id)}>{lbl}</button>)}
    </div>}
    <ul className="st-logistics-list" aria-label="Receiving lines">{filteredRows.map(row=>{
     const sp=row.customId?customById.get(row.customId):specs[row.key];
     return <li key={row.key} className="st-logistics-material">
      <div className="st-logistics-name">
       <strong>{row.item}</strong>
       <span className="st-logistics-meta">
        <span>{row.category} · Unit: {row.unit}</span>
        {sp?.vendor&&<span>· {sp.vendor}</span>}
        {sp?.poNumber&&<span>· PO {sp.poNumber}</span>}
        {sp?.trackingNumber&&<span>· Track {sp.trackingNumber}</span>}
        {sp?.stagingLocation&&<span>· Stage: {sp.stagingLocation}</span>}
        {sp?.productUrl&&<a className="st-logistics-link" href={sp.productUrl} target="_blank" rel="noopener noreferrer">{hostOf(sp.productUrl)} ↗</a>}
       </span>
       <span className="st-logistics-state" data-tone={row.status==='Short'?'warn':row.status==='Received'?'ok':undefined}>{row.status}</span>
      </div>
      <div className="st-logistics-quantities">
       <div className="st-logistics-quantity"><span>Planned</span><strong>{qty(row.planned)}</strong></div>
       <QuantityInput label="Ordered" context={`${row.item} (${row.unit}, ${row.category})`} value={row.ordered} onValue={n=>onChange(setReceivingQuantity(plan,row,'ordered',n))}/>
       <QuantityInput label="Received" context={`${row.item} (${row.unit}, ${row.category})`} value={row.received} onValue={n=>onChange(setReceivingQuantity(plan,row,'received',n))}/>
       <div className="st-logistics-quantity"><span>Short vs plan</span><strong>{qty(row.short)}</strong></div>
      </div>
     </li>;
    })}</ul>
   </>}
  </section>
 </>;
}

function ProjectEstimator({titleId,plan,onChange,materials,projectName='New project',scaleLabel,vendorLabel,estimateCtx,onDownloadText,onDownloadBytes}:{titleId:string;plan?:LogisticsPlan;onChange:(p:LogisticsPlan)=>void;materials:readonly LogisticsMaterial[]}&ExportCallbacks){
 const cfg=resolvedEstimateSettings(plan);
 const rows=estimateRows(plan,materials);
 const sum=estimateSummary(plan,materials,estimateCtx);
 const [adding,setAdding]=useState(false);
 const [openRowKey,setOpenRowKey]=useState<string|null>(null);
 const [tsvStatus,setTsvStatus]=useState<'idle'|'copied'|'manual'>('idle');
 const tsvAreaRef=useRef<HTMLTextAreaElement>(null);
 useEffect(()=>{if(tsvStatus==='manual'&&tsvAreaRef.current){tsvAreaRef.current.focus();tsvAreaRef.current.select();}},[tsvStatus]);

 // New custom item draft state
 const [cItem,setCItem]=useState('');
 const [cCat,setCCat]=useState<LogisticsCategory>('active');
 const [cQty,setCQty]=useState('1');
 const [cUnit,setCUnit]=useState('ea');
 const [cCost,setCCost]=useState('');
 const [cVendor,setCVendor]=useState('');
 const [cSku,setCSku]=useState('');
 const [cUrl,setCUrl]=useState('');
 const [cLead,setCLead]=useState('');
 const [cPo,setCPo]=useState('');
 const [cErr,setCErr]=useState('');

 const submitCustom=()=>{
  if(!cItem.trim()){setCErr('Enter a product or line item name.');return;}
  const parsedQty=parseReceivingQuantity(cQty);
  if(parsedQty===undefined||parsedQty===null){setCErr('Enter a valid non-negative quantity.');return;}
  const parsedCost=parseMoneyInput(cCost);
  if(parsedCost===undefined){setCErr('Enter a valid unit cost (for example 249.50).');return;}
  const normUrl=normalizeProductUrl(cUrl);
  if(normUrl===undefined){setCErr('Product link must start with https:// or http://.');return;}
  const lead=cLead.trim()?Number(cLead):null;
  if(lead!==null&&(!Number.isFinite(lead)||lead<0||lead>3650)){setCErr('Lead time must be between 0 and 3650 days.');return;}
  onChange(addCustomItem(plan,{
   item:cItem,category:cCat,qty:parsedQty,unit:cUnit||'ea',unitCost:parsedCost,
   vendor:cVendor,sku:cSku,productUrl:normUrl||undefined,leadTimeDays:lead,poNumber:cPo,
  }));
  setCItem('');setCQty('1');setCCost('');setCVendor('');setCSku('');setCUrl('');setCLead('');setCPo('');setCErr('');setAdding(false);
 };

 const baseSlug=slugify(projectName);
 const exportPdf=()=>{
  if(!onDownloadBytes)return;
  const bytes=buildEstimatePdf({projectName,scaleLabel,vendorLabel,plan,materials,...(estimateCtx??{})});
  onDownloadBytes(`${baseSlug}-estimate-logistics.pdf`,'application/pdf',bytes);
 };
 const exportCsv=()=>{
  if(!onDownloadText)return;
  onDownloadText(`${baseSlug}-estimate-logistics.csv`,'text/csv',estimateCsv(plan,materials,{projectName,...(estimateCtx??{})}));
 };
 const exportTsvFile=()=>{
  if(!onDownloadText)return;
  onDownloadText(`${baseSlug}-estimate-logistics.tsv`,'text/tab-separated-values',estimateTsv(plan,materials,{projectName,...(estimateCtx??{})}));
 };
 const copyTsv=async()=>{
  const text=estimateTsv(plan,materials,{projectName,...(estimateCtx??{})});
  const ok=await copyText(text);
  setTsvStatus(ok?'copied':'manual');
  if(ok)window.setTimeout(()=>setTsvStatus(s=>s==='copied'?'idle':s),2400);
 };

 return <section className="st-card st-logistics" aria-labelledby={titleId}>
  <header className="st-logistics-head">
   <div>
    <h3 id={titleId}>Cost estimating &amp; product sourcing</h3>
    <p>Enter exact vendor unit costs, attach clickable product links, add custom equipment or services, and export a client-ready PDF or spreadsheet.</p>
   </div>
   <div className="st-logistics-head-actions">
    <button type="button" className="primary" onClick={()=>{setAdding(v=>!v);setCErr('');}} aria-expanded={adding}>{adding?'Close custom form':'+ Add product / cost line'}</button>
    {onDownloadBytes&&<button type="button" onClick={exportPdf}>Export PDF (.pdf)</button>}
    {onDownloadText&&<button type="button" onClick={exportCsv}>Export Estimate CSV (.csv)</button>}
   </div>
  </header>

  <div className="st-est-kpis" role="group" aria-label="Estimate totals">
   <div className="st-est-kpi primary">
    <small>Estimated grand total</small>
    <strong data-testid="estimate-grand-total">{formatMoney(sum.grandTotal)}</strong>
    <span>{sum.exactLines} exact · {sum.referenceLines} ref est.{sum.unpricedLines?` · ${sum.unpricedLines} unpriced`:''}{sum.linkedLines?` · ${sum.linkedLines} linked`:''}</span>
   </div>
   <div className="st-est-kpi">
    <small>Materials &amp; waste</small>
    <strong>{formatMoney(sum.materialsSubtotal)}</strong>
    <span>{cfg.qtyBasis==='planned'?`Basis: planned · ${cfg.wastePct}% cable waste`:'Basis: ordered quantities'}</span>
   </div>
   <div className="st-est-kpi">
    <small>Labor, tax &amp; overhead</small>
    <strong>{formatMoney(sum.laborSubtotal+sum.shippingTotal+sum.taxTotal+sum.contingencyTotal+sum.markupTotal)}</strong>
    <span>{sum.laborHours}h @ {formatMoney(sum.laborRate)}/h{sum.workRegisterCost||sum.customLaborSubtotal?' + items':''} · {cfg.contingencyPct}% contingency</span>
   </div>
   <div className="st-est-kpi">
    <small>Unit economics &amp; lead</small>
    <strong>{sum.costPerUser!==null?`${formatMoney(sum.costPerUser)} / user`:'—'}</strong>
    <span>{sum.costPerDrop!==null?`${formatMoney(sum.costPerDrop)} / drop`:''}{sum.maxLeadTimeDays!==null?` · Max lead ${sum.maxLeadTimeDays}d`:' · No lead times set'}</span>
   </div>
  </div>

  {sum.leadTimeRisk&&estimateCtx?.deadline&&<div className="st-est-alert" role="status">
   <strong>Schedule risk:</strong> Longest item lead time ({sum.maxLeadTimeDays} days, est. arrival {sum.projectedReadyDate}) passes Go-live ({estimateCtx.deadline}). Order immediately or select an in-stock alternative.
  </div>}

  {sum.categories.length>0&&<div className="st-est-cats" aria-label="Category cost breakdown">
   {sum.categories.map(cat=><span key={cat.category} className="st-est-cat-pill">{cat.label}: <strong>{formatMoney(cat.subtotal)}</strong> ({cat.sharePct.toFixed(0)}%)</span>)}
  </div>}

  <details className="st-est-controls">
   <summary>Estimating rates, waste, labor, tax &amp; markup</summary>
   <div className="st-est-grid">
    <label>Quantity basis
     <select aria-label="Quantity basis" value={cfg.qtyBasis} onChange={e=>onChange(updateEstimateSettings(plan,{qtyBasis:e.currentTarget.value as 'planned'|'ordered'}))}>
      <option value="planned">Planned quantities (+ waste %)</option>
      <option value="ordered">Ordered quantities (fallback planned)</option>
     </select>
    </label>
    <label>Cabling slack / waste (%)
     <input aria-label="Cabling waste percent" type="number" min={0} max={100} step={1} value={cfg.wastePct} onChange={e=>onChange(updateEstimateSettings(plan,{wastePct:Math.max(0,Number(e.currentTarget.value)||0)}))}/>
    </label>
    <label>Optics spares (%)
     <input aria-label="Optics spares percent" type="number" min={0} max={100} step={1} value={cfg.opticsSparePct} onChange={e=>onChange(updateEstimateSettings(plan,{opticsSparePct:Math.max(0,Number(e.currentTarget.value)||0)}))}/>
    </label>
    <label>Labor hours {cfg.laborHours===null?`(auto: ${sum.laborHours}h)`:''}
     <input aria-label="Estimated labor hours" type="number" min={0} max={1000000} step={0.5} placeholder={`Auto (${sum.laborHours}h)`} value={cfg.laborHours??''} onChange={e=>onChange(updateEstimateSettings(plan,{laborHours:e.currentTarget.value===''?null:Math.max(0,Number(e.currentTarget.value)||0)}))}/>
    </label>
    <label>Labor rate ($/hr)
     <input aria-label="Labor hourly rate" type="number" min={0} step={5} value={cfg.laborRate} onChange={e=>onChange(updateEstimateSettings(plan,{laborRate:Math.max(0,Number(e.currentTarget.value)||0)}))}/>
    </label>
    <label>Shipping / freight ($)
     <input aria-label="Shipping flat fee" type="number" min={0} step={10} value={cfg.shippingFlat} onChange={e=>onChange(updateEstimateSettings(plan,{shippingFlat:Math.max(0,Number(e.currentTarget.value)||0)}))}/>
    </label>
    <label>Sales tax (%)
     <input aria-label="Sales tax percent" type="number" min={0} max={50} step={0.25} value={cfg.taxPct} onChange={e=>onChange(updateEstimateSettings(plan,{taxPct:Math.max(0,Number(e.currentTarget.value)||0)}))}/>
    </label>
    <label>Contingency (%)
     <input aria-label="Contingency percent" type="number" min={0} max={100} step={1} value={cfg.contingencyPct} onChange={e=>onChange(updateEstimateSettings(plan,{contingencyPct:Math.max(0,Number(e.currentTarget.value)||0)}))}/>
    </label>
    <label>Client markup (%)
     <input aria-label="Client markup percent" type="number" min={0} max={200} step={1} value={cfg.markupPct} onChange={e=>onChange(updateEstimateSettings(plan,{markupPct:Math.max(0,Number(e.currentTarget.value)||0)}))}/>
    </label>
    <label className="st-est-inline-check">
     <input type="checkbox" checked={cfg.useReferenceCosts} onChange={e=>onChange(updateEstimateSettings(plan,{useReferenceCosts:e.currentTarget.checked}))}/>
     <span>Use catalog reference unit estimates for items without an exact vendor quote</span>
    </label>
   </div>
  </details>

  {adding&&<section className="st-est-add-form" aria-label="Add custom product or cost line"><div onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setAdding(false);}else if(e.key==='Enter'&&!(e.target instanceof HTMLSelectElement)&&!(e.target instanceof HTMLTextAreaElement)&&!(e.target instanceof HTMLButtonElement)){e.preventDefault();e.stopPropagation();submitCustom();}}}>
   <h4>Add product, material, rental, or service</h4>
   <div className="st-logistics-fields">
    <label className="st-logistics-wide">Product / item name
     <input aria-label="Custom product name" placeholder="e.g. Ubiquiti USW-Pro-Max-24-PoE or Scissor lift 1-week rental" value={cItem} onChange={e=>setCItem(e.currentTarget.value)}/>
    </label>
    <label>Category
     <select aria-label="Custom product category" value={cCat} onChange={e=>setCCat(e.currentTarget.value as LogisticsCategory)}>
      {Object.entries(CATEGORY_LABELS).map(([k,lbl])=><option key={k} value={k}>{lbl}</option>)}
     </select>
    </label>
    <label>Quantity
     <input aria-label="Custom product quantity" inputMode="decimal" value={cQty} onChange={e=>setCQty(e.currentTarget.value)}/>
    </label>
    <label>Unit
     <input aria-label="Custom product unit" placeholder="ea, box, m, ft, hr, wk" value={cUnit} onChange={e=>setCUnit(e.currentTarget.value)}/>
    </label>
    <label>Exact unit cost (USD)
     <input aria-label="Custom product unit cost" inputMode="decimal" placeholder="e.g. 799.00" value={cCost} onChange={e=>setCCost(e.currentTarget.value)}/>
    </label>
    <label>Vendor / supplier
     <input aria-label="Custom product vendor" placeholder="e.g. CDW, FS.com, Graybar" value={cVendor} onChange={e=>setCVendor(e.currentTarget.value)}/>
    </label>
    <label>SKU / part #
     <input aria-label="Custom product SKU" placeholder="e.g. C9300-48P-A" value={cSku} onChange={e=>setCSku(e.currentTarget.value)}/>
    </label>
    <label className="st-logistics-wide">Product link (URL)
     <input aria-label="Custom product URL" type="url" placeholder="https://www.fs.com/products/..." value={cUrl} onChange={e=>setCUrl(e.currentTarget.value)}/>
    </label>
    <label>Lead time (days)
     <input aria-label="Custom product lead time" type="number" min={0} max={3650} placeholder="e.g. 7" value={cLead} onChange={e=>setCLead(e.currentTarget.value)}/>
    </label>
    <label>PO #
     <input aria-label="Custom product PO" placeholder="Optional PO #" value={cPo} onChange={e=>setCPo(e.currentTarget.value)}/>
    </label>
   </div>
   {cErr&&<p className="st-logistics-error" role="alert">{cErr}</p>}
   <div className="st-logistics-actions">
    <button type="button" className="ghost" onClick={()=>setAdding(false)}>Cancel</button>
    <button type="button" className="primary" onClick={submitCustom}>Save product line</button>
   </div>
  </div></section>}

  <ul className="st-logistics-list" aria-label="Estimate and product sourcing lines">
   {rows.map(row=><EstimateLineRow
    key={row.key}
    row={row}
    expanded={openRowKey===row.key}
    onToggle={()=>setOpenRowKey(k=>k===row.key?null:row.key)}
    plan={plan}
    onChange={onChange}
   />)}
  </ul>

  <div className="st-est-toolbar" role="group" aria-label="Export estimate formats">
   {onDownloadBytes&&<button type="button" className="primary" onClick={exportPdf}>Download PDF Quote / Report (.pdf)</button>}
   {onDownloadText&&<button type="button" onClick={exportCsv}>Download CSV (.csv)</button>}
   {onDownloadText&&<button type="button" onClick={exportTsvFile}>Download TSV (.tsv)</button>}
   <button type="button" className="ghost" onClick={()=>{void copyTsv();}}>{tsvStatus==='copied'?'Copied for Sheets / Excel ✓':'Copy table for Sheets / Excel'}</button>
  </div>
  {tsvStatus==='manual'&&<div className="st-field-copy">
   <p>Clipboard access is restricted in this viewer — press Ctrl/⌘+C to copy the selected tab-separated table straight into Google Sheets or Excel.</p>
   <textarea ref={tsvAreaRef} readOnly aria-label="Tab-separated estimate table" rows={5} onFocus={e=>e.currentTarget.select()} value={estimateTsv(plan,materials,{projectName,...(estimateCtx??{})})}/>
  </div>}
 </section>;
}

function EstimateLineRow({row,expanded,onToggle,plan,onChange}:{row:EstimateRow;expanded:boolean;onToggle:()=>void;plan?:LogisticsPlan;onChange:(p:LogisticsPlan)=>void}){
 const [urlErr,setUrlErr]=useState('');
 const [urlDraft,setUrlDraft]=useState(row.productUrl);
 useEffect(()=>{setUrlDraft(row.productUrl);},[row.productUrl]);

 const setCost=(val:number|null)=>{
  if(row.source==='custom'&&row.customId!==undefined)onChange(updateCustomItem(plan,row.customId,{unitCost:val}));
  else onChange(setMaterialSpec(plan,{item:row.item,category:row.category,unit:row.unit},{unitCost:val}));
 };
 const patchSpec=(patch:Parameters<typeof setMaterialSpec>[2]&{qty?:number})=>{
  if(row.source==='custom'&&row.customId!==undefined)onChange(updateCustomItem(plan,row.customId,patch));
  else onChange(setMaterialSpec(plan,{item:row.item,category:row.category,unit:row.unit},patch));
 };
 const commitUrl=(raw:string)=>{
  const norm=normalizeProductUrl(raw);
  if(norm===undefined){setUrlErr('Enter a full https:// or http:// link.');return;}
  setUrlErr('');
  if(norm!==row.productUrl)patchSpec({productUrl:norm});
 };

 return <li className="st-est-row">
  <div className="st-est-row-main">
   <div className="st-logistics-name">
    <strong>{row.item}</strong>
    <span className="st-logistics-meta">
     <span>{CATEGORY_LABELS[row.category]??row.category}</span>
     <span>· Est. qty: {row.billableQty} {row.unit}{row.billableQty!==row.plannedQty?` (plan ${row.plannedQty})`:''}</span>
     {row.vendor&&<span>· {row.vendor}</span>}
     {row.sku&&<span>· SKU: {row.sku}</span>}
     {row.leadTimeDays!==null&&<span>· Lead: {row.leadTimeDays}d</span>}
     {row.productUrl&&<a className="st-logistics-link" href={row.productUrl} target="_blank" rel="noopener noreferrer">{hostOf(row.productUrl)} ↗</a>}
    </span>
    <div style={{display:'flex',gap:'6px',flexWrap:'wrap',alignItems:'center'}}>
     <span className="st-logistics-state" data-tone={row.costSource==='exact'?'ok':row.costSource==='unpriced'?'warn':'info'}>
      {row.costSource==='exact'?'Exact cost':row.costSource==='reference'?`Ref est. (${formatMoney(row.referenceCost)})`:'Unpriced'}
     </span>
     {row.source==='custom'&&<span className="st-logistics-state">Custom line</span>}
    </div>
   </div>

   <div className="st-est-price-cols">
    <div className="st-logistics-quantity">
     <span>Est. qty</span>
     <strong>{row.billableQty} {row.unit}</strong>
    </div>
    <MoneyInput
     label="Exact unit cost ($)"
     context={row.item}
     placeholder={row.costSource==='reference'?row.referenceCost.toFixed(2):'0.00'}
     value={row.costSource==='exact'?row.unitCost:null}
     onValue={setCost}
    />
    <div className="st-est-ext-box">
     <span>Line total</span>
     <strong className="st-est-ext">{formatMoney(row.extendedCost)}</strong>
    </div>
    <div style={{display:'flex',alignItems:'flex-end',minHeight:'100%'}}>
     <button type="button" className="ghost" aria-expanded={expanded} aria-label={`Product link & details for ${row.item}`} onClick={onToggle}>
      {expanded?'Done':row.productUrl?'Link / SKU':'+ Link / SKU'}
     </button>
    </div>
   </div>
  </div>

  {expanded&&<div className="st-logistics-fields">
   <label className="st-logistics-wide">Product link (https://…)
    <input
     type="url"
     aria-label={`Product URL for ${row.item}`}
     placeholder="https://www.cisco.com/... or vendor quote page"
     value={urlDraft}
     onChange={e=>{setUrlDraft(e.currentTarget.value);setUrlErr('');}}
     onBlur={()=>commitUrl(urlDraft)}
     onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();commitUrl(urlDraft);}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setUrlDraft(row.productUrl);setUrlErr('');e.currentTarget.blur();}}}
    />
    {urlErr&&<small className="st-logistics-error" role="alert">{urlErr}</small>}
   </label>
   <label>Vendor / distributor
    <input aria-label={`Vendor for ${row.item}`} placeholder="CDW, FS.com, Graybar…" value={row.vendor} onChange={e=>patchSpec({vendor:e.currentTarget.value})}/>
   </label>
   <label>SKU / part #
    <input aria-label={`SKU for ${row.item}`} placeholder="Manufacturer or distributor SKU" value={row.sku} onChange={e=>patchSpec({sku:e.currentTarget.value})}/>
   </label>
   <label>Lead time (days)
    <input aria-label={`Lead time for ${row.item}`} type="number" min={0} max={3650} placeholder="Days" value={row.leadTimeDays??''} onChange={e=>patchSpec({leadTimeDays:e.currentTarget.value===''?null:Math.min(3650,Math.max(0,Number(e.currentTarget.value)||0))})}/>
   </label>
   <label>PO #
    <input aria-label={`PO number for ${row.item}`} placeholder="PO-..." value={row.poNumber} onChange={e=>patchSpec({poNumber:e.currentTarget.value})}/>
   </label>
   <label>Carrier / tracking #
    <input aria-label={`Tracking number for ${row.item}`} placeholder="1Z... / PRO #" value={row.trackingNumber} onChange={e=>patchSpec({trackingNumber:e.currentTarget.value})}/>
   </label>
   <label>Staging location
    <input aria-label={`Staging location for ${row.item}`} placeholder="MDF cage, Cage B, Dock 2…" value={row.stagingLocation} onChange={e=>patchSpec({stagingLocation:e.currentTarget.value})}/>
   </label>
   {row.source==='custom'&&row.customId!==undefined&&<label>Custom quantity ({row.unit})
    <input aria-label={`Quantity for ${row.item}`} type="number" min={0} step="any" value={row.plannedQty} onChange={e=>patchSpec({qty:Math.max(0,Number(e.currentTarget.value)||0)})}/>
   </label>}
   <label className="st-logistics-wide">Procurement notes
    <input aria-label={`Notes for ${row.item}`} placeholder="Quote expiration, RMA spare note, smartnet term…" value={row.notes} onChange={e=>patchSpec({notes:e.currentTarget.value})}/>
   </label>
   {row.source==='custom'&&row.customId!==undefined&&<div className="st-logistics-actions st-logistics-wide">
    <button type="button" className="danger" onClick={()=>onChange(removeCustomItem(plan,row.customId!))}>Remove custom line</button>
   </div>}
  </div>}
 </li>;
}

function MoneyInput({label,context,placeholder,value,onValue}:{label:string;context:string;placeholder?:string;value:number|null;onValue:(v:number|null)=>void}){
 const id=useId(),[draft,setDraft]=useState<string|null>(null),[rejected,setRejected]=useState(false),cancel=useRef(false);
 const invalid=draft!==null&&parseMoneyInput(draft)===undefined;
 return <div className="st-logistics-quantity">
  <label htmlFor={id}>{label}</label>
  <input
   id={id}
   type="text"
   inputMode="decimal"
   autoComplete="off"
   placeholder={placeholder}
   value={draft??(value===null?'':value.toFixed(2))}
   aria-label={`${label} for ${context}`}
   aria-invalid={invalid||undefined}
   aria-describedby={invalid||rejected?`${id}-error`:undefined}
   onChange={e=>{setDraft(e.currentTarget.value);setRejected(false);}}
   onKeyDown={e=>{if(e.key==='Escape'||e.key==='Enter'){e.preventDefault();e.stopPropagation();cancel.current=e.key==='Escape';e.currentTarget.blur();}}}
   onBlur={()=>{
    const discard=cancel.current;cancel.current=false;
    if(!discard&&draft!==null){
     const n=parseMoneyInput(draft);
     setRejected(n===undefined);
     if(n!==undefined&&n!==value)onValue(n);
    }else setRejected(false);
    setDraft(null);
   }}
  />
  {(invalid||rejected)&&<small className="st-logistics-error" id={`${id}-error`} role="status">{invalid?'Enter a valid price (e.g. 249.50).':'Invalid price discarded.'}</small>}
 </div>;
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

function WorkRegister({titleId,plan,onChange,materials}:{titleId:string}&Pick<Props,'plan'|'onChange'|'materials'>){
 const [editing,setEditing]=useState<number|null>(null),[removing,setRemoving]=useState<number|null>(null);
 const addButton=useRef<HTMLButtonElement>(null),titleInput=useRef<HTMLInputElement>(null),focusNew=useRef(false),focusAdd=useRef(false);
 const work=plan?.work??[],s=logisticsSummary(plan,materials),full=work.length>=LOGISTICS_LIMITS.workEntries;
 useEffect(()=>{if(focusNew.current&&titleInput.current){titleInput.current.focus();focusNew.current=false;}if(focusAdd.current&&!full){addButton.current?.focus();focusAdd.current=false;}},[editing,work.length,full]);
 const add=()=>{if(full)return;const next=addWorkEntry(plan,'work');focusNew.current=true;setRemoving(null);setEditing(next.work[next.work.length-1].id);onChange(next);};
 return <section className="st-card st-logistics" aria-labelledby={titleId}>
  <header className="st-logistics-head"><div><h3 id={titleId}>Construction work &amp; risks</h3><p>Coordinate site work, crew hours, direct costs, and delivery handoffs. Crew hours (unless labor hours are manually overridden) and direct costs roll into the Project Studio estimate.</p></div><button type="button" className="primary" ref={addButton} disabled={full} onClick={add}>Add entry</button></header>
  {full&&<p className="st-logistics-empty">The register is full ({LOGISTICS_LIMITS.workEntries} entries). Remove an entry to add another.</p>}
  {work.length===0?<p className="st-logistics-empty">No entries yet. Add a work item or risk to track an owner, location, date, crew hours, and blockers.</p>:<>
   <p className="st-logistics-summary"><strong>{s.openEntries}</strong> open · <strong>{s.blockedEntries}</strong> blocked · <strong>{s.openRisks}</strong> open risks · {s.workEntries} total</p>
   <ul className="st-logistics-list" aria-label="Work and risk entries">{work.map(entry=>{
    const {id,kind,title,owner,location,neededBy,status,blockers,hours,cost,priority}=entry,expanded=editing===id,editor=`${titleId}-entry-${id}`;
    const update=(patch:Parameters<typeof updateWorkEntry>[2])=>onChange(updateWorkEntry(plan,id,patch));
    return <li key={id} className="st-logistics-entry">
     <button type="button" className="st-logistics-entry-toggle" aria-expanded={expanded} aria-controls={editor} onClick={()=>{setEditing(expanded?null:id);setRemoving(null);}}>
      <span className="st-logistics-entry-copy"><strong>{title.trim()||'Untitled entry'}</strong><span className="st-logistics-meta">{[WORK_KIND[kind],priority&&priority!=='normal'?`${WORK_PRIORITY[priority]} priority`:'',owner,location,neededBy&&`Needed ${neededBy}`,hours?`${hours}h`:'',cost?formatMoney(cost):''].filter(Boolean).join(' · ')}</span></span>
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
       <div className="st-logistics-field"><label htmlFor={`${editor}-priority`}>Priority</label><select id={`${editor}-priority`} value={priority??'normal'} onChange={e=>update({priority:e.currentTarget.value as keyof typeof WORK_PRIORITY})}>{Object.entries(WORK_PRIORITY).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></div>
       <label>Est. crew hours<input type="number" min={0} step={0.5} placeholder="0" value={hours??''} onChange={e=>update({hours:e.currentTarget.value===''?null:Math.max(0,Number(e.currentTarget.value)||0)})}/></label>
       <label>Direct cost ($)<input type="number" min={0} step={10} placeholder="0.00" value={cost??''} onChange={e=>update({cost:e.currentTarget.value===''?null:Math.max(0,Number(e.currentTarget.value)||0)})}/></label>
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
