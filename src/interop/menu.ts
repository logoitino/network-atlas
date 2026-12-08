/* File ▸ Import / Export items for interoperability formats (Builder picks this module up automatically).
   Packet Tracer: plain PT XML always; .pkt / .pka through the built-in codec, which is OFF until the person turns it
   on in Settings (one-time notice). A password-protected activity is refused — its password is never read. */
import type {Board} from '../board.ts';
import type {MenuItem} from '../ui/Menus.tsx';
import {importPtXml,exportPtXml,type ImportReport} from './pt/index.ts';
import {decodePkt,encodePkt,PktError} from './pt/pkt/codec.ts';

type Ctx={board:Board;replace:(b:Board,m:string)=>void;note:(m:string)=>void};
const PKT_KEY='network-atlas-pt-files',PKT_SEEN='network-atlas-pt-files-notice';
export const PT_NOTICE='For opening your own Packet Tracer files. Not affiliated with or endorsed by Cisco. Cisco\u00ae Packet Tracer is a trademark of Cisco Systems. Network Atlas never opens or bypasses an activity password.';
const PKT_OFF='Packet Tracer .pkt / .pka files are encrypted. Turn on Settings \u25b8 "Enable Packet Tracer file support (.pkt/.pka)" to open and save them, or use a network exported from Packet Tracer as XML.';
const ls=():Storage|undefined=>{try{return typeof localStorage==='undefined'?undefined:localStorage;}catch{return undefined;}};
/** Is the .pkt/.pka codec turned on? Off by default. */
export const ptFilesEnabled=():boolean=>ls()?.getItem(PKT_KEY)==='1';
/** The Settings switch. Turning it on shows the notice once; a person who declines leaves it off. */
export function setPtFilesEnabled(on:boolean,o:{confirm?:boolean}={}):boolean{
 const st=ls();if(!st)return false;
 // `confirm:false` for a caller that shows the notice itself (the Settings dialog); it is still recorded as seen.
 if(on&&!st.getItem(PKT_SEEN)){if(o.confirm!==false&&typeof confirm==='function'&&!confirm(`Enable Packet Tracer file support (.pkt/.pka)\n\n${PT_NOTICE}`))return false;st.setItem(PKT_SEEN,'1');}
 if(on)st.setItem(PKT_KEY,'1');else st.removeItem(PKT_KEY);return ptFilesEnabled();
}
/** What a Settings panel needs to render the switch. */
export const PT_FILES_SETTING={key:PKT_KEY,label:'Enable Packet Tracer file support (.pkt/.pka)',notice:PT_NOTICE,get:ptFilesEnabled,set:setPtFilesEnabled} as const;
const pktErr=(e:unknown):string=>e instanceof PktError?e.message:`Packet Tracer file could not be read: ${(e as Error).message}`;
/** The .pkt items stay clickable while the codec is off: clicking opens Settings and says why. */
function openSettings(ctx:Ctx){ctx.note('Packet Tracer .pkt / .pka files need the file-support switch in Settings.');
 if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('atlas:open-settings',{detail:{focus:'pt-files'}}));}
const fileBase=(b:Board)=>(b.project?.site||b.project?.company||'network').replace(/[^\w.-]+/g,'-').toLowerCase();

export function interopMenu(kind:'import'|'export',ctx:Ctx):MenuItem[]{
 if(kind==='import')return [
  {label:'Packet Tracer XML (.xml)\u2026',title:'Open a decoded Cisco Packet Tracer® network (XML). Devices are mapped to the closest simulated models and every config line is replayed through the CLI; a report lists what changed.',run:()=>pickFile('.xml,application/xml,text/xml',text=>{
   let r:ReturnType<typeof importPtXml>;try{r=importPtXml(text);}catch(e){ctx.note(`Packet Tracer import failed: ${(e as Error).message}`);return;}
   if(!r.board.devices.length){ctx.note('No devices found in that file — is it Packet Tracer XML (root PACKETTRACER5)?');return;}
   ctx.replace(r.board,r.report.banner);ctx.note(summary(r.report));showReport(r.report);})},
  {label:`Packet Tracer file (.pkt / .pka)…${ptFilesEnabled()?'':' (turn on in Settings)'}`,title:ptFilesEnabled()?'Open your own Packet Tracer file. A password-protected activity is refused.':PKT_OFF,
   ...(ptFilesEnabled()?{}:{run:()=>openSettings(ctx)}),
   run:()=>pickFile('.pkt,.pka',async(_t,bytes)=>{
    let xml:string;try{xml=(await decodePkt(bytes)).xml;}catch(e){ctx.note(pktErr(e));return;}
    let r:ReturnType<typeof importPtXml>;try{r=importPtXml(xml);}catch(e){ctx.note(`Packet Tracer import failed: ${(e as Error).message}`);return;}
    if(!r.board.devices.length){ctx.note('That Packet Tracer file holds no devices.');return;}
    ctx.replace(r.board,r.report.banner);ctx.note(summary(r.report));showReport(r.report);})}];
 return [
  {label:'Packet Tracer XML (.xml)',title:'Save this network as Packet Tracer XML: devices, links, IOS configurations and positions. Features Packet Tracer cannot represent are listed.',run:()=>{
   const r=exportPtXml(ctx.board);download(`${fileBase(ctx.board)}.pt.xml`,r.xml,'application/xml');
   ctx.note(exportNote('Exported to Packet Tracer XML',r.dropped));
   if(r.dropped.length)showList('Exported to Packet Tracer XML','Not carried over to Packet Tracer:',r.dropped);}},
  {label:`Packet Tracer file (.pkt)${ptFilesEnabled()?'':' (turn on in Settings)'}`,title:ptFilesEnabled()?'Save this network as a Packet Tracer file.':PKT_OFF,run:()=>{
   if(!ptFilesEnabled())return openSettings(ctx);
   const r=exportPtXml(ctx.board);
   encodePkt(r.xml).then(bytes=>{download(`${fileBase(ctx.board)}.pkt`,bytes,'application/octet-stream');
    ctx.note(exportNote('Exported a Packet Tracer file',r.dropped));
    if(r.dropped.length)showList('Exported to Packet Tracer','Not carried over to Packet Tracer:',r.dropped);},e=>ctx.note(pktErr(e)));}}];
}

/** The status line after an export: a count, never the whole list (the details dialog carries that). */
export function exportNote(what:string,dropped:string[]):string{
 if(!dropped.length)return `${what}. Everything in this lab carried over.`;
 const n=dropped.length;return `${what} — ${n} thing${n===1?'':'s'} this lab uses did not carry over; see the details just opened.`;
}

/** One-line summary for the status note. */
export function summary(r:ImportReport):string{
 const sub=r.devices.filter(d=>d.match!=='exact').length,ap=r.config.reduce((a,c)=>a+c.applied,0),bad=r.config.reduce((a,c)=>a+c.notSimulated.length,0),drop=r.cables.filter(c=>c.status==='dropped').length;
 return `${r.banner}: ${r.devices.length} devices (${sub} substituted), ${r.cables.length-drop} links${drop?` (${drop} dropped)`:''}, ${ap} config lines applied${bad?` · ${bad} not simulated`:''}.`;
}

function pickFile(accept:string,onText:(t:string,bytes:Uint8Array)=>void){
 const i=document.createElement('input');i.type='file';i.accept=accept;i.style.display='none';
 i.onchange=()=>{const f=i.files?.[0];i.remove();if(!f)return;f.arrayBuffer().then(ab=>{const u=new Uint8Array(ab);onText(new TextDecoder().decode(u),u);},()=>{/* unreadable file */});};document.body.appendChild(i);i.click();
}
function download(name:string,data:string|Uint8Array,type:string){const u=URL.createObjectURL(new Blob([data as BlobPart],{type}));const a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),2000);}

/* ---- report card: a plain <dialog> (text only, no HTML from the file is ever rendered) */
function card(title:string):{dlg:HTMLDialogElement;body:HTMLElement}{
 document.querySelector('dialog.interop-report')?.remove();
 const dlg=document.createElement('dialog');dlg.className='interop-report';dlg.setAttribute('aria-label',title);
 Object.assign(dlg.style,{maxWidth:'640px',width:'92vw',maxHeight:'80vh',overflow:'auto',border:'1px solid #cfd8dd',borderRadius:'10px',padding:'16px 18px',font:'13px system-ui,sans-serif',color:'#14232b',background:'#fff'});
 const h=document.createElement('h2');h.textContent=title;Object.assign(h.style,{font:'600 16px system-ui',margin:'0 0 8px'});
 const body=document.createElement('div');const close=document.createElement('button');close.textContent='Close';close.onclick=()=>dlg.close();Object.assign(close.style,{marginTop:'12px',padding:'6px 14px',borderRadius:'6px',border:'1px solid #9cc0e8',background:'#f3f8ff',color:'#1d4fa8',font:'600 12px system-ui',cursor:'pointer'});
 dlg.append(h,body,close);dlg.addEventListener('close',()=>dlg.remove());document.body.appendChild(dlg);return {dlg,body};
}
const section=(body:HTMLElement,head:string,items:string[])=>{if(!items.length)return;const h=document.createElement('h3');h.textContent=head;Object.assign(h.style,{font:'600 13px system-ui',margin:'12px 0 4px'});
 const ul=document.createElement('ul');Object.assign(ul.style,{margin:'0',paddingLeft:'18px'});for(const t of items.slice(0,200)){const li=document.createElement('li');li.textContent=t;ul.appendChild(li);}if(items.length>200){const li=document.createElement('li');li.textContent=`… ${items.length-200} more`;ul.appendChild(li);}body.append(h,ul);};
export function showReport(r:ImportReport){
 if(typeof document==='undefined')return;const {dlg,body}=card(r.banner);
 const p=document.createElement('p');p.textContent=summary(r).replace(`${r.banner}: `,'');p.style.margin='0 0 4px';body.appendChild(p);
 section(body,'Devices',r.devices.filter(d=>d.match!=='exact').map(d=>`${d.name}: ${d.ptModel||d.ptType} → ${d.model}${d.note?` — ${d.note}`:''}`));
 section(body,'Ports remapped',r.ports.map(x=>`${x.device}: ${x.from} → ${x.to}`));
 section(body,'Configuration lines not simulated',r.config.flatMap(c=>c.notSimulated.map(x=>`${c.device}: ${x.line.trim()} — ${x.reason}`)));
 section(body,'Cables',r.cables.filter(c=>c.status!=='exact').map(c=>`${c.from} ⇄ ${c.to}: ${c.status==='dropped'?'dropped':'replaced'}${c.note?` — ${c.note}`:''}`));
 section(body,'Other notes',r.notes.filter(n=>/drawings|Activity file|positions|Root element/.test(n)));
 const pos=document.createElement('p');pos.textContent=`Positions were spread ×${r.positions.scale} to fit Network Atlas device sizes${r.positions.clamped?`; ${r.positions.clamped} moved to the map edge`:''}.`;Object.assign(pos.style,{color:'#5a6c75',margin:'10px 0 0'});body.appendChild(pos);
 dlg.showModal?.();
}
function showList(title:string,head:string,items:string[]){if(typeof document==='undefined')return;const {dlg,body}=card(title);section(body,head,items);dlg.showModal?.();}
