import {useEffect,useMemo,useRef,useState} from 'react';
import type {Board} from '../board.ts';
import {
 SAMPLE_COLLECTOR_JSON,
 SAMPLE_OFFICE_CLI,
 matchHardwareModel,
 parseDiscoveryInput,
} from '../import/liveDiscovery.ts';
import {ATLAS_COLLECTOR_SCRIPT,COLLECTOR_FILENAME} from '../import/collectorScript.ts';
import {copyText} from './clipboard.ts';
import './live-import.css';

type Tab='cli'|'json'|'collector';

type Props={
 initialTab?:Tab;
 initialSiteName?:string;
 onApply:(board:Board,summary:string)=>void;
 onClose:()=>void;
};

/** v84: Live Ops — Auvik-style Network Discovery & Auto-Map dialog.
 *  Cleanly separated from the Learn menus: turns real CLI captures or read-only Collector JSON
 *  into an auto-mapped, simulatable Network Builder digital twin in Operations mode. */
export function LiveImportDialog({initialTab='cli',initialSiteName,onApply,onClose}:Props){
 const [tab,setTab]=useState<Tab>(initialTab);
 const [siteName,setSiteName]=useState<string>(initialSiteName||'Branch Office — Live Ops');
 const [cliText,setCliText]=useState<string>('');
 const [jsonText,setJsonText]=useState<string>('');
 const [copied,setCopied]=useState<boolean>(false);
 const [fileNotice,setFileNotice]=useState<string>('');
 const fileInputRef=useRef<HTMLInputElement>(null);
 const dialogRef=useRef<HTMLElement>(null);

 useEffect(()=>{
  dialogRef.current?.focus();
  const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();onClose();}};
  window.addEventListener('keydown',onKey);
  return ()=>window.removeEventListener('keydown',onKey);
 },[onClose]);

 const activeRaw=tab==='cli'?cliText:tab==='json'?jsonText:'';
 // Memoize parsing strictly on `activeRaw` (NOT `siteName`) so typing in Site name never re-parses large captures!
 const parsed=useMemo(()=>activeRaw.trim()?parseDiscoveryInput(activeRaw):null,[activeRaw]);
 const result=useMemo(()=>{
  if(!parsed||!parsed.ok)return parsed;
  const nextSite=(siteName.trim()||'Discovered Network').slice(0,120);
  if(parsed.board.liveOps?.siteName===nextSite)return parsed;
  return {...parsed,board:{...parsed.board,liveOps:{...parsed.board.liveOps!,siteName:nextSite}}};
 },[parsed,siteName]);

 const loadFiles=async(files:FileList|null)=>{
  if(!files||!files.length)return;
  const parts:string[]=[];
  for(const f of [...files]){
   const txt=await f.text();
   if(f.name.endsWith('.json')||txt.trim().startsWith('{')){
    setTab('json');
    setJsonText(txt);
    setFileNotice(`Loaded ${f.name}`);
    return;
   }
   parts.push(`# --- DEVICE: ${f.name.replace(/\.[^.]+$/,'')} ---\n${txt}`);
  }
  setTab('cli');
  setCliText(prev=>(prev.trim()?prev.trim()+'\n\n':'')+parts.join('\n\n'));
  setFileNotice(`Loaded ${files.length} capture file(s)`);
 };

 const downloadCollector=()=>{
  try{
   const blob=new Blob([ATLAS_COLLECTOR_SCRIPT],{type:'text/x-python'});
   const url=URL.createObjectURL(blob);
   const a=document.createElement('a');
   a.href=url;a.download=COLLECTOR_FILENAME;
   document.body.appendChild(a);a.click();a.remove();
   window.setTimeout(()=>URL.revokeObjectURL(url),1500);
  }catch{/* restricted viewer fallback: user can copy */}
 };

 const doCopyCollector=async()=>{
  const ok=await copyText(ATLAS_COLLECTOR_SCRIPT);
  if(ok){setCopied(true);window.setTimeout(()=>setCopied(false),1800);}
 };

 return <div className="lo-scrim" role="presentation" onClick={e=>{if(e.target===e.currentTarget)onClose();}}>
  <section ref={dialogRef} tabIndex={-1} className="lo-dialog" role="dialog" aria-modal="true" aria-label="Live Ops: Discover & Map Network">
   <header className="lo-head">
    <div>
     <span className="lo-kicker">Live Ops · Digital Twin</span>
     <h2>Discover &amp; Map a Real Network</h2>
     <p>Operations workspace separated from Learn mode. Import real Cisco, Arista, Juniper, or Aruba CLI outputs—or a snapshot from the read-only Atlas Collector—to auto-draw a live, simulatable Network Builder map.</p>
    </div>
    <button type="button" className="lo-x" aria-label="Close Live Ops discovery" onClick={onClose}>×</button>
   </header>

   <div className="lo-tabs" role="tablist" aria-label="Discovery source">
    <button type="button" role="tab" className="lo-tab" aria-selected={tab==='cli'} onClick={()=>setTab('cli')}>1. Paste / Drop CLI Outputs</button>
    <button type="button" role="tab" className="lo-tab" aria-selected={tab==='json'} onClick={()=>setTab('json')}>2. Collector JSON Snapshot</button>
    <button type="button" role="tab" className="lo-tab" aria-selected={tab==='collector'} onClick={()=>setTab('collector')}>3. Get Atlas Collector (Read-Only)</button>
   </div>

   <div className="lo-body">
    {tab!=='collector'&&<>
     <div className="lo-row">
      <label className="lo-site-field">
       <span>Site name:</span>
       <input type="text" value={siteName} maxLength={120} onChange={e=>setSiteName(e.target.value)} placeholder="e.g. HQ Office — Live Map"/>
      </label>
      <div className="lo-drop-acts">
       <input ref={fileInputRef} type="file" multiple accept=".txt,.log,.cfg,.conf,.json" style={{display:'none'}} onChange={e=>{void loadFiles(e.target.files);e.target.value='';}}/>
       <button type="button" className="lo-btn" onClick={()=>fileInputRef.current?.click()}>Upload capture file(s)…</button>
       {tab==='cli'
        ?<button type="button" className="lo-btn" onClick={()=>{setSiteName('Branch Office — Cisco + Arista');setCliText(SAMPLE_OFFICE_CLI);}}>Load sample office capture</button>
        :<button type="button" className="lo-btn" onClick={()=>{setSiteName('Multi-Vendor Campus — Collector');setJsonText(SAMPLE_COLLECTOR_JSON);}}>Load sample campus JSON</button>}
       {activeRaw&&<button type="button" className="lo-btn" onClick={()=>tab==='cli'?setCliText(''):setJsonText('')}>Clear</button>}
      </div>
     </div>
     {fileNotice&&<div className="lo-foot-note">{fileNotice}</div>}

     <div className="lo-grid">
      <div className="lo-pane">
       <textarea
        className="lo-textarea"
        aria-label={tab==='cli'?'Paste CLI discovery outputs':'Paste Collector JSON snapshot'}
        placeholder={tab==='cli'
         ?'Paste show cdp neighbors detail, show lldp neighbors detail, show vlan brief, show ip interface brief, or show running-config from one or more devices…\n\nTip: click "Load sample office capture" to preview Auvik-style auto-mapping instantly.'
         :'Paste or upload discovered-network.atlas-collector.json generated by atlas-collector.py…'}
        value={activeRaw}
        onChange={e=>tab==='cli'?setCliText(e.target.value):setJsonText(e.target.value)}
       />
      </div>

      <div className="lo-preview" aria-label="Discovery inventory preview">
       <h3>Discovery Preview</h3>
       {!result&&<p className="lo-foot-note">Paste CLI output, upload capture files, or load a sample capture to preview detected devices, deduplicated LLDP/CDP links, VLANs, and matched hardware models.</p>}
       {result&&!result.ok&&<div className="lo-err" role="alert">{result.error}</div>}
       {result&&result.ok&&<>
        <div className="lo-stats">
         <span className="lo-stat">{result.devices.length} devices</span>
         <span className="lo-stat">{result.links.length} links</span>
         <span className="lo-stat info">{result.vlans.length} VLANs</span>
         <span className="lo-stat info">{result.subnets.length} subnets</span>
        </div>
        {result.warnings.length>0&&<div className="lo-warn">{result.warnings.slice(0,6).join(' · ')}{result.warnings.length>6?` (+${result.warnings.length-6} more)`:''}</div>}
        <div className="lo-table-wrap">
         <table className="lo-table">
          <thead><tr><th>Device</th><th>Matched Hardware</th><th>Role</th><th>IP</th></tr></thead>
          <tbody>
           {result.devices.map(d=>{
            const hw=matchHardwareModel(d);
            return <tr key={d.name}>
             <td><strong>{d.name}</strong>{d.inferred&&<> <span className="lo-badge inferred" title="Discovered from neighbor CDP/LLDP table">neighbor</span></>}</td>
             <td>{hw.label}</td>
             <td><span className="lo-badge">{d.role}</span></td>
             <td>{d.mgmtIp??'—'}</td>
            </tr>;
           })}
          </tbody>
         </table>
        </div>
       </>}
      </div>
     </div>
    </>}

    {tab==='collector'&&<div className="lo-collector-box">
     <div className="lo-notice">
      <strong>How Auvik-style discovery works safely with Network Atlas:</strong> This browser page never scans or connects to any real device. Download <code>{COLLECTOR_FILENAME}</code> to a laptop or jumpbox inside a lab or authorized client network, run it with <code>--confirm-authorized</code> (strictly read-only SNMPv2c or SSH <code>show</code> commands—never writes config), and drop the resulting <code>.json</code> file into Tab 2.
     </div>
     <div className="lo-drop-acts">
      <button type="button" className="lo-btn primary" onClick={downloadCollector}>Download {COLLECTOR_FILENAME}</button>
      <button type="button" className="lo-btn" onClick={doCopyCollector}>{copied?'Copied script ✓':'Copy script'}</button>
     </div>
     <pre className="lo-code-pre">{ATLAS_COLLECTOR_SCRIPT}</pre>
    </div>}
   </div>

   <footer className="lo-foot">
    <span className="lo-foot-note">Opens in distraction-free Live Ops mode (hides learning banners; 100% Undoable with Ctrl+Z).</span>
    <div className="lo-drop-acts">
     <button type="button" className="lo-btn" onClick={onClose}>Cancel</button>
     {tab!=='collector'&&<button type="button" className="lo-btn primary" disabled={!result?.ok} onClick={()=>{
      if(!result?.ok)return;
      onApply(result.board,`Live Ops mapped "${result.board.liveOps?.siteName}": ${result.devices.length} devices, ${result.links.length} links (digital twin ready).`);
     }}>Map discovered network in Live Ops →</button>}
    </div>
   </footer>
  </section>
 </div>;
}
