import {useEffect,useMemo,useRef,useState} from 'react';
import type {Board} from '../board.ts';
import {
 SAMPLE_COLLECTOR_JSON,
 SAMPLE_OFFICE_CLI,
 matchHardwareModel,
 parseDiscoveryInput,
} from '../import/liveDiscovery.ts';
import {ATLAS_COLLECTOR_SCRIPT,COLLECTOR_FILENAME} from '../import/collectorScript.ts';
import {changesLine,compareScans,portWords,type ScanMemory} from '../import/scanFacts.ts';
import {isMac} from './keys.ts';
import {copyText} from './clipboard.ts';
import './live-import.css';

type Tab='cli'|'json'|'collector';
const MAC=['Mac or Linux',`python3 ~/Downloads/${COLLECTOR_FILENAME}`],WIN=['Windows PowerShell',`py "$HOME\\Downloads\\${COLLECTOR_FILENAME}"`];
const whenText=(iso:string)=>{const d=new Date(iso);return Number.isNaN(d.getTime())?'the last scan':d.toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});};

type Props={
 initialTab?:Tab;
 initialSiteName?:string;
 /** v86: what the scan on the board saw, to compare a new one with */previous?:{scan:ScanMemory;at:string};
 onApply:(board:Board,summary:string)=>void;
 onClose:()=>void;
};

/** v84: Live Ops — Auvik-style Network Discovery & Auto-Map dialog.
 *  Cleanly separated from the Learn menus: turns real CLI captures or read-only Collector JSON
 *  into an auto-mapped, simulatable Network Builder digital twin in Operations mode. */
export function LiveImportDialog({initialTab='cli',initialSiteName,previous,onApply,onClose}:Props){
 const [tab,setTab]=useState<Tab>(initialTab);
 const [siteName,setSiteName]=useState<string>(initialSiteName||'Branch Office — Live Ops');
 const [cliText,setCliText]=useState<string>('');
 const [jsonText,setJsonText]=useState<string>('');
 const [copied,setCopied]=useState<boolean>(false);
 const [fileNotice,setFileNotice]=useState<string>('');
 const [earlier,setEarlier]=useState<{scan:ScanMemory;at:string}|null>(null),[earlierErr,setEarlierErr]=useState(''),earlierRef=useRef<HTMLInputElement>(null),[cmdCopied,setCmdCopied]=useState('');
 const fileInputRef=useRef<HTMLInputElement>(null),fileInputRef2=useRef<HTMLInputElement>(null);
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

 // v86: a range scan is compared with the one on the board, or with an earlier file
 const scan=result?.ok?result.board.liveOps?.scan:undefined,before=earlier??(previous&&previous.at!==result?.board.liveOps?.collectedAt?previous:undefined);
 const changes=useMemo(()=>scan&&before?compareScans(before.scan,scan):null,[scan,before]);
 const loadEarlier=async(f?:File)=>{if(!f)return;const r=parseDiscoveryInput(await f.text()),m=r.ok?r.board.liveOps:undefined;if(!m?.scan){setEarlierErr('That file is not a range scan.');return;}setEarlierErr('');setEarlier({scan:m.scan,at:m.collectedAt});};
 const copyCmd=async(c:string)=>{if(await copyText(c)){setCmdCopied(c);window.setTimeout(()=>setCmdCopied(''),1800);}};

 const loadFiles=async(files:FileList|null)=>{
  if(!files||!files.length)return;
  const parts:string[]=[];
  for(const f of [...files]){
   const txt=await f.text();
   if(f.name.endsWith('.json')||txt.trim().startsWith('{')){
    setTab('json');
    setJsonText(txt);
    setFileNotice(`Loaded ${f.name}`);
    if(/"range-scan"/.test(txt.slice(0,400)))setSiteName(n=>n==='Branch Office — Live Ops'?'My network':n);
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
     <p>Operations workspace separated from Learn mode. Scan a network you own, or bring CLI output from Cisco, Arista, Juniper or Aruba devices, and Atlas draws it as a map you can work with.</p>
    </div>
    <button type="button" className="lo-x" aria-label="Close Live Ops discovery" onClick={onClose}>×</button>
   </header>

   <div className="lo-tabs" role="tablist" aria-label="Discovery source">
    <button type="button" role="tab" className="lo-tab" aria-selected={tab==='cli'} onClick={()=>setTab('cli')}>1. Paste / Drop CLI Outputs</button>
    <button type="button" role="tab" className="lo-tab" aria-selected={tab==='json'} onClick={()=>setTab('json')}>2. Collector JSON Snapshot</button>
    <button type="button" role="tab" className="lo-tab" aria-selected={tab==='collector'} onClick={()=>setTab('collector')}>3. Scan a Network</button>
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
         :'Paste or upload the .atlas-collector.json file made by atlas-collector.py…'}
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
         <span className="lo-stat">{result.devices.filter(d=>!d.standIn).length} devices</span>
         <span className="lo-stat">{result.links.filter(l=>l.protocol!=='assumed').length} links{scan?' seen':''}</span>
         <span className="lo-stat info">{result.vlans.length} VLANs</span>
         <span className="lo-stat info">{result.subnets.length} subnets</span>
        </div>
        {scan&&<div className="lo-changes" role="status">
         {changes&&before?<><strong>Since {whenText(before.at)}: {changesLine(changes)}</strong>
          <ul>
           {changes.added.slice(0,12).map(d=><li key={'a'+d.name}><span className="lo-badge new">new</span> {d.name} <small>{d.what} · {d.ip}</small></li>)}
           {changes.missing.slice(0,12).map(d=><li key={'m'+d.name+d.ip}><span className="lo-badge gone">missing</span> {d.name} <small>{d.what} · was {d.ip}</small></li>)}
           {changes.moved.slice(0,12).map(d=><li key={'v'+d.now.name}><span className="lo-badge">moved</span> {d.now.name} <small>{d.was} → {d.now.ip}</small></li>)}
           {changes.opened.slice(0,12).map(d=><li key={'o'+d.now.name}><span className="lo-badge">now offers</span> {d.now.name} <small>{portWords(d.ports)}</small></li>)}
          </ul>
          {changes.partly&&!changes.apart&&<small>The two scans cover different ranges, so only addresses in both are compared.</small>}{changes.otherComputer&&<small>The earlier scan ran on another computer, so devices are matched by name and address.</small>}</>:<span>No earlier scan to compare with.</span>}
         <input ref={earlierRef} type="file" accept=".json" hidden onChange={e=>{void loadEarlier(e.target.files?.[0]);e.target.value='';}}/>
         <button type="button" className="lo-btn" onClick={()=>earlierRef.current?.click()}>Compare with an earlier scan file…</button>
         {earlierErr&&<span className="lo-err" role="alert">{earlierErr}</span>}
        </div>}
        {result.warnings.length>0&&<div className="lo-warn">{result.warnings.slice(0,6).join(' · ')}{result.warnings.length>6?` (+${result.warnings.length-6} more)`:''}</div>}
        <div className="lo-table-wrap">
         <table className="lo-table">
          <thead><tr><th>Device</th><th>{scan?'What it probably is':'Matched Hardware'}</th><th>{scan?'Offers':'Role'}</th><th>IP</th></tr></thead>
          <tbody>
           {result.devices.filter(d=>!d.standIn).map(d=>{
            const hw=matchHardwareModel(d);
            return <tr key={d.name}>
             <td><strong>{d.name}</strong>{d.inferred&&<> <span className="lo-badge inferred" title="Discovered from neighbor CDP/LLDP table">neighbor</span></>}</td>
             {d.what?<><td>{d.what}<small className="lo-why">{[d.maker,d.model].filter(Boolean).join(' · ')||d.why}</small></td><td>{d.seen?portWords(d.seen.ports)||'—':'—'}</td></>:<><td>{hw.label}</td><td><span className="lo-badge">{d.role}</span>{d.seen?' read over SNMP':''}</td></>}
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
      <strong>Scan only a network that is yours, or that its owner has allowed you to scan.</strong> A work network needs approval first: a scan can set off its security alerts. A web page cannot scan a network, so a small script does it from your computer. It only looks. It never logs in, and it changes nothing.
     </div>
     <ol className="lo-steps">
      <li><strong>Get the scanner</strong> on a computer that is on that network. Turn a VPN off first.
       <div className="lo-drop-acts"><button type="button" className="lo-btn primary" onClick={downloadCollector}>Download {COLLECTOR_FILENAME}</button><button type="button" className="lo-btn" onClick={doCopyCollector}>{copied?'Copied script ✓':'Copy script'}</button></div></li>
      <li><strong>Run it.</strong> It shows the network you are on and asks before it scans. It needs Python 3 and takes about a minute.
       {(isMac?[MAC,WIN]:[WIN,MAC]).map(([os,c])=><div key={os} className="lo-cmd"><span>{os}</span><code>{c}</code><button type="button" className="lo-btn" onClick={()=>void copyCmd(c)}>{cmdCopied===c?'Copied ✓':'Copy'}</button></div>)}</li>
      <li><strong>Open the result.</strong> It saves a file named network-scan next to the script.
       <div className="lo-drop-acts"><button type="button" className="lo-btn" onClick={()=>fileInputRef2.current?.click()}>Open the scan file…</button></div>
       <input ref={fileInputRef2} type="file" accept=".json" hidden onChange={e=>{void loadFiles(e.target.files);e.target.value='';}}/></li>
     </ol>
     <details className="lo-more"><summary>What is in the file, and reading switches</summary>
      <p>The file holds each device’s address, the name it announces, what it offers and who made it. Full hardware addresses and passwords are left out, and so is anything in a name that looks like a hardware address or is marked as a serial number. Add <code>--no-names</code> to leave names out too.</p>
      <p>Switches and routers that allow read-only SNMP can tell their model, addresses and real links: set <code>ATLAS_SNMP_COMMUNITY</code> and add <code>--community-env ATLAS_SNMP_COMMUNITY</code>. The script’s first lines show every option.</p>
     </details>
     <details className="lo-more"><summary>Read the script</summary>
     <pre className="lo-code-pre">{ATLAS_COLLECTOR_SCRIPT}</pre></details>
    </div>}
   </div>

   <footer className="lo-foot">
    <span className="lo-foot-note">Opens in distraction-free Live Ops mode (hides learning banners; 100% Undoable with Ctrl+Z).</span>
    <div className="lo-drop-acts">
     <button type="button" className="lo-btn" onClick={onClose}>Cancel</button>
     {tab!=='collector'&&<button type="button" className="lo-btn primary" disabled={!result?.ok} onClick={()=>{
      if(!result?.ok)return;
      onApply(result.board,`Live Ops mapped "${result.board.liveOps?.siteName}": ${result.board.liveOps?.deviceCount??0} devices, ${result.board.liveOps?.linkCount??0} links seen.${changes&&!changes.apart?` ${changesLine(changes)} since the last scan.`:''}`);
     }}>Map discovered network in Live Ops →</button>}
    </div>
   </footer>
  </section>
 </div>;
}
