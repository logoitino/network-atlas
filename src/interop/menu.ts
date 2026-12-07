/* File ▸ Import / Export items for interoperability formats (Builder picks this module up automatically).
   Packet Tracer: plain, already-decoded PT XML only. Reading or writing .pkt / .pka needs a decoder whose use is an owner
   / counsel decision (Layer B) — those items are shown disabled and nothing here decodes them. */
import type {Board} from '../board.ts';
import type {MenuItem} from '../ui/Menus.tsx';
import {importPtXml,exportPtXml,type ImportReport} from './pt/index.ts';

type Ctx={board:Board;replace:(b:Board,m:string)=>void;note:(m:string)=>void};
const PKT_TITLE='Packet Tracer .pkt / .pka files are encrypted; opening them needs a separate decoder that is not included (pending an owner decision). Export the network from Packet Tracer as XML, or use a decoded .xml file.';

export function interopMenu(kind:'import'|'export',ctx:Ctx):MenuItem[]{
 if(kind==='import')return [
  {label:'Packet Tracer XML (.xml)…',title:'Open a decoded Cisco Packet Tracer® network (XML). Devices are mapped to the closest simulated models and every config line is replayed through the CLI; a report lists what changed.',run:()=>pickFile('.xml,application/xml,text/xml',text=>{
   let r:ReturnType<typeof importPtXml>;try{r=importPtXml(text);}catch(e){ctx.note(`Packet Tracer import failed: ${(e as Error).message}`);return;}
   if(!r.board.devices.length){ctx.note('No devices found in that file — is it Packet Tracer XML (root PACKETTRACER5)?');return;}
   ctx.replace(r.board,r.report.banner);ctx.note(summary(r.report));showReport(r.report);})},
  {label:'Packet Tracer file (.pkt / .pka)…',disabled:true,title:PKT_TITLE}];
 return [
  {label:'Packet Tracer XML (.xml)',title:'Save this network as Packet Tracer XML: devices, links, IOS configurations and positions. Features Packet Tracer cannot represent are listed.',run:()=>{
   const r=exportPtXml(ctx.board);download(`${(ctx.board.project?.site||ctx.board.project?.company||'network').replace(/[^\w.-]+/g,'-').toLowerCase()}.pt.xml`,r.xml,'application/xml');
   ctx.note(r.dropped.length?`Exported to Packet Tracer XML. Not carried over (${r.dropped.length}): ${r.dropped.slice(0,3).join('; ')}${r.dropped.length>3?' …':''}`:'Exported to Packet Tracer XML.');
   if(r.dropped.length)showList('Exported to Packet Tracer XML','Not carried over to Packet Tracer:',r.dropped);}},
  {label:'Packet Tracer file (.pkt)',disabled:true,title:PKT_TITLE}];
}

/** One-line summary for the status note. */
export function summary(r:ImportReport):string{
 const sub=r.devices.filter(d=>d.match!=='exact').length,ap=r.config.reduce((a,c)=>a+c.applied,0),bad=r.config.reduce((a,c)=>a+c.notSimulated.length,0),drop=r.cables.filter(c=>c.status==='dropped').length;
 return `${r.banner}: ${r.devices.length} devices (${sub} substituted), ${r.cables.length-drop} links${drop?` (${drop} dropped)`:''}, ${ap} config lines applied${bad?` · ${bad} not simulated`:''}.`;
}

function pickFile(accept:string,onText:(t:string)=>void){
 const i=document.createElement('input');i.type='file';i.accept=accept;i.style.display='none';
 i.onchange=()=>{const f=i.files?.[0];i.remove();if(!f)return;f.text().then(onText,()=>{/* unreadable file */});};document.body.appendChild(i);i.click();
}
function download(name:string,data:string,type:string){const u=URL.createObjectURL(new Blob([data],{type}));const a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),2000);}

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
