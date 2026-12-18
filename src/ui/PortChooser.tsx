/* The Packet Tracer-style port chooser: a calm popover at the device you clicked with a cable in hand. One primary action
   (the best free port), then every port grouped like the faceplate, each saying why it can or cannot take this cable.
   Arrow keys move (unavailable ports too, so each one's reason is read out), Enter connects, typing filters, Esc closes the
   list (the cable stays in hand; Esc again puts it down). Pointing at a row lights that port on the
   map so the list and the drawing always agree. */
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {chooserPrompt,filterChoices,type PortChoices} from '../cablePortChoices.ts';
import './port-chooser.css';

const esc=(s:string)=>typeof CSS!=='undefined'&&CSS.escape?CSS.escape(s):s.replace(/"/g,'\\"');
const lightPort=(device:string,port:string|null)=>{
 for(const e of document.querySelectorAll('.chooser-hot'))e.classList.remove('chooser-hot');
 if(port)document.querySelector(`svg.builder-diagram [data-port="${esc(device)}:${esc(port)}"]`)?.classList.add('chooser-hot');
};

export function PortChooser({choices,cableLabel,fromLabel,at,onPick,onClose}:{choices:PortChoices;cableLabel:string;fromLabel?:string;at:{x:number;y:number};onPick:(port:string)=>void;onClose:()=>void}){
 const [q,setQ]=useState(''),box=useRef<HTMLElement>(null),[pos,setPos]=useState<{left:number;top:number}>({left:at.x+14,top:at.y-20});
 const groups=useMemo(()=>filterChoices(choices,q),[choices,q]);
 const rec=choices.recommended?choices.groups.flatMap(g=>g.items).find(i=>i.port===choices.recommended):undefined;
 // keep the popover on screen: beside the click, flipped left / up when it would run off the edge
 useLayoutEffect(()=>{const el=box.current;if(!el)return;const r=el.getBoundingClientRect(),vw=window.innerWidth,vh=window.innerHeight;
  const left=at.x+14+r.width>vw-8?Math.max(8,at.x-14-r.width):at.x+14,top=Math.min(Math.max(8,at.y-20),Math.max(8,vh-r.height-8));
  setPos(p=>p.left===left&&p.top===top?p:{left,top});},[at.x,at.y,groups.length]);
 /* focus after the click that opened us has finished: the browser's own mousedown focus would otherwise land on the device */

 useLayoutEffect(()=>{box.current?.querySelector<HTMLElement>('.pc-best,.pc-port:not([aria-disabled=true])')?.focus();},[choices.device]);
 useEffect(()=>{const t=window.setTimeout(()=>box.current?.querySelector<HTMLElement>('.pc-best,.pc-port:not([aria-disabled=true])')?.focus(),0);return()=>window.clearTimeout(t);},[choices.device]);
 useEffect(()=>()=>lightPort(choices.device,null),[choices.device]);
 /* give the keyboard back to where it was when the list closes */
 const [prev]=useState(()=>document.activeElement as HTMLElement|null); /* captured before the list takes focus */
 useEffect(()=>()=>{if(prev&&prev.isConnected&&prev!==document.body)try{prev.focus({preventScroll:true});}catch{/* gone */}},[prev]);
 const move=(dir:1|-1)=>{const all=[...(box.current?.querySelectorAll<HTMLElement>('.pc-best,.pc-port')??[])];if(!all.length)return;
  const i=all.indexOf(document.activeElement as HTMLElement);all[(i+dir+all.length)%all.length].focus();};
 return <section ref={box} className="port-chooser" role="dialog" aria-label={`Choose a port on ${choices.deviceName}`} style={{left:pos.left,top:pos.top}}
  onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>{
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose();return;}
   if(e.key==='ArrowDown'){e.preventDefault();move(1);}else if(e.key==='ArrowUp'){e.preventDefault();move(-1);}
   else if(e.key.length===1&&!(e.target instanceof HTMLInputElement)&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&/\S/.test(e.key)){box.current?.querySelector<HTMLInputElement>('.pc-search')?.focus();}}}>
  <header><strong>{choices.deviceName}</strong><span>{choices.free} of {choices.total} free</span><button type="button" className="pc-x" aria-label="Close port chooser" onClick={onClose}>×</button></header>
  <p className="pc-prompt">{chooserPrompt(cableLabel,choices.deviceName,fromLabel)}</p>
  {rec?<button type="button" className="pc-best" onClick={()=>onPick(rec.port)} onPointerEnter={()=>lightPort(choices.device,rec.port)} onFocus={()=>lightPort(choices.device,rec.port)}>
   <b>Use {rec.name}</b><small>first free port that fits · {rec.media}</small></button>
   :<p className="pc-none" role="status">No free port on {choices.deviceName} takes this cable — each port below says why.</p>}
  {choices.total>8&&<input className="pc-search" type="search" aria-label="Filter ports" placeholder="Filter ports (Gi1/0/2, SFP…)" value={q} onChange={e=>setQ(e.target.value)}/>}
  <div className="pc-list">{groups.map(g=><div key={g.label} className="pc-group" role="group" aria-label={g.label}><h4>{g.label}</h4>
   {g.items.map(it=>{const ok=it.state==='free';return <button type="button" key={it.port} className={`pc-port st-${it.state}`} aria-disabled={!ok||undefined} data-port-choice={it.port}
    onClick={()=>{if(ok)onPick(it.port);}} onPointerEnter={()=>lightPort(choices.device,it.port)} onFocus={()=>lightPort(choices.device,it.port)} onPointerLeave={()=>lightPort(choices.device,null)}>
    <span className="pc-dot" aria-hidden="true"/><span className="pc-name">{it.name}</span><span className="pc-media">{ok?it.media:it.why}</span></button>;})}</div>)}
   {!groups.length&&<p className="pc-none">No port matches “{q}”.</p>}</div>
  <footer>Enter connects · ↑↓ move · type to filter · Esc closes the list (Esc again puts the cable down)</footer>
 </section>;
}
