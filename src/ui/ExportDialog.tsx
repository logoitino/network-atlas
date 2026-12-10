import {renderDiagramSvg} from '../diagram/export';
import {dcSummary} from '../dc/summary';
import LinkTable from '../path/LinkTable.tsx';
import {useMemo,useState} from 'react';
import type {Board,Project} from '../board';
import {bom,ipPlan,cablingSchedule,designReport,designPack,zip,csv} from '../export/index';

function download(name:string,data:string|Uint8Array,type:string){
 const blob=new Blob([data as BlobPart],{type});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
}
const slug=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'network';

/** Project details + export pack for company mock-ups (BOM, IP plan, cabling, configs, diagrams, report). */
export function ExportDialog({board,onProject,onClose,date}:{board:Board;onProject:(p:Project)=>void;onClose:()=>void;date?:string}){
 const p=board.project??{};
 const [tab,setTab]=useState<'project'|'bom'|'ip'|'cabling'|'lengths'|'dc'|'export'>('project');
 const b=useMemo(()=>{try{return bom(board);}catch{return null;}},[board]);
 const ip=useMemo(()=>{try{return ipPlan(board);}catch{return null;}},[board]);
 const cab=useMemo(()=>{try{return cablingSchedule(board);}catch{return null;}},[board]);
 const dcSite=board.sites?.find(x=>x.kind==='datacenter')?.id;
 const dcHtml=useMemo(()=>{if(!dcSite||tab!=='dc')return '';try{return dcSummary(board,dcSite,{format:'html'});}catch(e){return `<p>Could not build the summary: ${(e as Error).message}</p>`;}},[board,dcSite,tab]);
 const name=slug(`${p.company??''} ${p.site??''}`.trim()||'network-atlas-design');
 const field=(k:keyof Project,label:string,multi=false)=><label className="cfg-field"><span>{label}</span>{multi?<textarea rows={3} defaultValue={String(p[k]??'')} onBlur={e=>onProject({...p,[k]:e.target.value})}/>:<input defaultValue={String(p[k]??'')} onBlur={e=>onProject({...p,[k]:e.target.value})}/>}</label>;
 const ipRows=(ip as unknown as {rows?:unknown[]})?.rows??(Array.isArray(ip)?ip:[]);
 return <div className="palette-backdrop" onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}}>
  <div className="cmd-palette export-dlg" role="dialog" aria-modal="true" aria-label="Project details & export" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();onClose();}}}>
   <header><strong>Project details &amp; export</strong><span className="lg-spacer"/><button onClick={onClose} aria-label="Close project export">×</button></header>
   <div className="pd-tabs ex-tabs" role="tablist">{([['project','Project'],['bom','Bill of materials'],['ip','IP plan'],['cabling','Cabling'],['lengths','Lengths & reach'],...(dcSite?[['dc','Data center summary'] as const]:[]),['export','Export']] as const).map(([k,l])=><button key={k} role="tab" aria-selected={tab===k} onClick={()=>setTab(k)}>{l}</button>)}</div>
   <div className="export-body">
    {tab==='dc'&&dcSite&&<div className="dc-sum"><div className="lg-actions"><button className="primary" onClick={()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([dcHtml],{type:'text/html'}));a.download=`${name}-datacenter-summary.html`;a.click();}}>Download HTML</button><button onClick={()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([dcSummary(board,dcSite,{format:'markdown'})],{type:'text/markdown'}));a.download=`${name}-datacenter-summary.md`;a.click();}}>Download Markdown</button></div><iframe title="Data center design summary" sandbox="" srcDoc={dcHtml} style={{width:'100%',height:'60vh',border:'1px solid #d6e0e4',borderRadius:8,background:'#fff'}}/></div>}
    {tab==='lengths'&&<LinkTable board={board} fileName={`${name}-lengths-and-reach.csv`}/>}
    {tab==='project'&&<div className="cfg-form">
     <p className="fine">These details appear on the design report, diagrams and file names. Prices are optional and only used if you enter them.</p>
     <div className="cfg-grid3">{field('company','Company')}{field('site','Site / building')}{field('author','Prepared by')}{field('revision','Revision')}{field('currency','Currency (e.g. USD)')}</div>
     {field('notes','Design notes / assumptions',true)}
    </div>}
    {tab==='bom'&&b&&<div>
     <div className="pl-scale"><span><b>{b.totals.devices}</b> devices</span><span><b>{b.totals.ru}</b> RU</span><span><b>{Math.round(b.totals.powerTypW)}</b> W typical / {Math.round(b.totals.powerMaxW)} W max</span><span><b>{Math.round(b.totals.heatBtu)}</b> BTU/hr</span>{b.totals.cost!==undefined&&<span><b>{b.totals.cost.toLocaleString()}</b> {p.currency??''}</span>}</div>
     <table className="cfg-table"><thead><tr><th>Category</th><th>Item</th><th>Part no.</th><th>Qty</th><th>RU</th><th>W each</th><th>W total</th>{b.totals.cost!==undefined&&<th>Price</th>}</tr></thead><tbody>{b.rows.map((r,i)=><tr key={i} title={r.notes}><td>{r.category}</td><td>{r.item}</td><td className="mono">{r.model}</td><td>{r.qty}</td><td>{r.ru??''}</td><td>{(r as {wEach?:number}).wEach?Math.round((r as {wEach?:number}).wEach!):''}</td><td>{(r as {wTotal?:number}).wTotal?Math.round((r as {wTotal?:number}).wTotal!):''}</td>{b.totals.cost!==undefined&&<td>{r.total!==undefined?r.total.toLocaleString():''}</td>}</tr>)}</tbody></table>
     <details><summary>Enter unit prices</summary><div className="price-grid">{[...new Set(b.rows.map(r=>r.model))].map(m=><label key={m}><span>{m}</span><input inputMode="decimal" defaultValue={p.prices?.[m]??''} onBlur={e=>{const v=Number(e.target.value);const prices={...(p.prices??{})};if(e.target.value===''||!Number.isFinite(v))delete prices[m];else prices[m]=v;onProject({...p,prices});}}/></label>)}</div></details>
    </div>}
    {tab==='ip'&&<table className="cfg-table"><thead><tr><th>VLAN</th><th>Subnet</th><th>Gateway</th><th>DHCP</th><th>Hosts</th><th>Free</th></tr></thead><tbody>{(ipRows as {vlan?:number;name?:string;subnet:string;gateway?:string;dhcp?:string;hosts:number;free:number}[]).map((r,i)=><tr key={i}><td>{r.vlan??''} {r.name??''}</td><td>{r.subnet}</td><td>{r.gateway??'—'}</td><td>{r.dhcp??'—'}</td><td>{r.hosts}</td><td>{r.free}</td></tr>)}{!ipRows.length&&<tr><td colSpan={6} className="fine">No IP addressing configured yet.</td></tr>}</tbody></table>}
    {tab==='cabling'&&cab&&<table className="cfg-table"><thead><tr><th>ID</th><th>From</th><th>To</th><th>Type</th><th>Length</th><th/></tr></thead><tbody>{(cab as {id:string;from:{device:string;port:string};to:{device:string;port:string};type:string;length_m:number;status:string}[]).map(r=><tr key={r.id}><td className="mono">{r.id}</td><td>{r.from.device} {r.from.port}</td><td>{r.to.device} {r.to.port}</td><td>{r.type}</td><td>{r.length_m} m</td><td className={r.status==='up'?'ok':'bad'}>{r.status}</td></tr>)}</tbody></table>}
    {tab==='export'&&<div className="export-grid">
     <button className="primary" onClick={()=>{const files=designPack(board,{date});/* v39: the logical diagram (Diagram view) rides along as diagram.svg */let dg:string|undefined;try{dg=renderDiagramSvg(board,{title:`${board.project?.company??''} ${board.project?.site??''}`.trim()||'Network diagram'});}catch{dg=undefined;}if(dg)files.splice(files.findIndex(f=>f.name==='topology.svg')+1,0,{name:'diagram.svg',data:dg});download(`${name}-design-pack.zip`,zip(files),'application/zip');}}><strong>Download design pack (.zip)</strong><small>Report, BOM, IP plan, cabling schedule, diagrams, every device config and the layout file.</small></button>
     <button onClick={()=>{const html=designReport(board,{date});const w=window.open('','_blank');if(w){w.document.write(html);w.document.close();}else download(`${name}-report.html`,html,'text/html');}}><strong>Open printable report</strong><small>A clean, print-ready summary to share or save as PDF.</small></button>
     <button onClick={()=>b&&download(`${name}-bom.csv`,csv(b.rows as unknown as Record<string,unknown>[],['category','item','model','qty','ru','wEach','wTotal','powerMaxW','unitPrice','total','notes']),'text/csv')}><strong>BOM (.csv)</strong><small>Open in a spreadsheet.</small></button>
     <button onClick={()=>cab&&download(`${name}-cabling.csv`,csv((cab as {id:string;from:{device:string;port:string};to:{device:string;port:string};type:string;length_m:number;label:string}[]).map(r=>({id:r.id,from:`${r.from.device} ${r.from.port}`,to:`${r.to.device} ${r.to.port}`,type:r.type,length_m:r.length_m,label:r.label})),['id','from','to','type','length_m','label']),'text/csv')}><strong>Cabling schedule (.csv)</strong><small>With printable cable labels.</small></button>
    </div>}
   </div>
  </div>
 </div>;
}
