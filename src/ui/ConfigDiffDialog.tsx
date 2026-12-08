import type {Device} from '../board';
import {configDiff,currentConfig} from '../manage';
import type {StartupSnap} from '../cli/startup';

/** Lines that would change if saved (same comparison the dialog shows). */
/** The saved (startup) configuration as text: the stored startup text, else the startup snapshot the CLI keeps (src/cli/startup.ts), else factory. */
export function startupConfigOf(device:Device):{text:string;saved:boolean}{const n=(device.net??{}) as {startup?:string;startupSnap?:StartupSnap};
 if(n.startup)return {text:String(n.startup),saved:true};
 const snap=n.startupSnap;
 if(snap&&snap!=='factory')return {text:currentConfig({...device,name:snap.name??device.name,net:snap.net,portProfiles:snap.portProfiles??{},disabled:snap.disabled??[]} as Device),saved:true};
 return {text:currentConfig({...device,net:{},...(snap==='factory'?{portProfiles:{},disabled:[]}:{})} as Device),saved:false};}
export function unsavedCount(device:Device):number{try{return configDiff(startupConfigOf(device).text,currentConfig(device)).filter(r=>r.op!==' ').length;}catch{return 0;}}

/** Running vs saved (startup) configuration, side by side as a unified diff. */
export function ConfigDiffDialog({device,onSave,onClose}:{device:Device;onSave:()=>void;onClose:()=>void}){
 const sc=(()=>{try{return startupConfigOf(device);}catch{return {text:'',saved:false};}})(),startup=sc.saved?sc.text:'';
 // Never saved: compare with the factory configuration, so only what you changed shows up.
 let rows:{op:string;line:string}[]=[];try{const base=sc.text||currentConfig({...device,net:{}} as Device);rows=configDiff(base,currentConfig(device));}catch{rows=[];}
 const adds=rows.filter(r=>r.op==='+').length,dels=rows.filter(r=>r.op==='-').length;
 return <div className="palette-backdrop" onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}}>
  <div className="cmd-palette diff-dlg" role="dialog" aria-modal="true" aria-label="Unsaved configuration changes" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();onClose();}}}>
   <header><strong>{device.name}: running vs saved configuration</strong><span className="lg-spacer"/><button onClick={onClose} aria-label="Close configuration diff">×</button></header>
   <p className="fine diff-sum">{startup?'':'Nothing has been saved yet — compared with the factory configuration, a reload would lose the changes below. '}<b className="d-add">+{adds}</b> to save · <b className="d-del">−{dels}</b> no longer in running config. Saving runs <code>copy running-config startup-config</code>.</p>
   <pre className="diff-body">{rows.length?rows.map((r,i)=><span key={i} className={r.op==='+'?'d-add':r.op==='-'?'d-del':'d-ctx'}>{r.op} {r.line}{'\n'}</span>):'No differences — the saved configuration matches the running one.'}</pre>
   <div className="lg-actions diff-act"><button className="primary" onClick={onSave}>Save to startup-config</button><button onClick={onClose}>Close</button></div>
  </div>
 </div>;
}
