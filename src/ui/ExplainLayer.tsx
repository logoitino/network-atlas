/* v43 "Explain this" everywhere: one layer, mounted once in the builder, that gives every console line, Events / log line,
   toast, status chip and error an Explain affordance — a small "?" that appears on hover / focus (or Alt+E on the hovered
   or selected text) and opens a card: title, RFC 5424 severity chip, what it means at the learner's level, likely causes,
   the next commands (Type it runs them on the device), a Fix button when there is one, and the Why topic. The meaning
   comes from the CLI agent's explainLine(device, line) (vendor-aware), else learn's explainAny(text). */
import {FidelityBadge} from './FidelityBadge.tsx';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {Board,Device} from '../board.ts';
import {explainLine,type Explained} from '../cli/messages.ts';
import {explainAny} from '../learn/explain.ts';
import {ledMeaning,type LedMeaning} from '../ledMeaning.ts';
import type {NetRuntime} from '../net/types.ts';
import type {LearnerLevel} from '../learn/levels.ts';
import './explain.css';

/** What can be explained (closest match wins). Consoles split into lines; tables into rows. */
const TARGETS=['.cli-log-wrap .hl-line','pre[role=log]','.ev-list tbody tr','.srv-syslog tbody tr','.hud-status','.notice','.teach-toast','.toast','.pc-chip','.pc-reason',
 '[data-led]','.map-card-status','.g2-result','.ck-fault h4','.ck-summary','.port-chip','.status-chip','.live-status','[data-explain]'].join(',');
const SEV_NAME=['emergency','alert','critical','error','warning','notice','informational','debug'];
type Card={text:string;device?:Device;x:number;y:number;w:number;h:number;ex?:Explained;any?:ReturnType<typeof explainAny>;led?:LedMeaning};
type LedHot={led:string;device:string;look?:string;r:DOMRect;m?:LedMeaning};

/** The text of the line under the pointer inside a plain <pre> (host shells print one block). */
function lineAt(pre:Element,x:number,y:number):string|undefined{
 const d=document as Document&{caretRangeFromPoint?:(x:number,y:number)=>Range|null;caretPositionFromPoint?:(x:number,y:number)=>{offsetNode:Node;offset:number}|null};
 let node:Node|undefined,off=0;const r=d.caretRangeFromPoint?.(x,y);if(r){node=r.startContainer;off=r.startOffset;}else{const p=d.caretPositionFromPoint?.(x,y);if(p){node=p.offsetNode;off=p.offset;}}
 if(!node||!pre.contains(node))return undefined;const t=node.textContent??'';const a=t.lastIndexOf('\n',off-1)+1,b=t.indexOf('\n',off);return t.slice(a,b<0?undefined:b).trim()||undefined;
}
function textOf(el:Element,x:number,y:number):string{
 if(el.matches('pre[role=log]')&&!el.querySelector('.hl-line'))return lineAt(el,x,y)??'';
 const own=el.getAttribute('data-explain');if(own)return own;
 /* port chips speak in short words ("Gi1/0/1 shut · v30"): explain the state they show */
 if(el.matches('.port-chip')){const t=`${el.textContent??''} ${el.getAttribute('title')??''} ${el.className}`;return /err-?dis|\berr\b/i.test(t)?'err-disabled':/\bshut\b|admin/i.test(t)?'administratively down':/\bsusp/i.test(t)?'suspended':/\bblk\b|block/i.test(t)?'blocking':/inactive/i.test(t)?'inactive':(el.textContent??'').trim();}
 return (el.textContent??'').replace(/\s+/g,' ').trim().slice(0,400);
}
function explain(text:string,d:Device|undefined,level:LearnerLevel){let ex:Explained|undefined;try{ex=d?explainLine(d,text):undefined;}catch{ex=undefined;}let any;if(!ex){try{any=explainAny(text,level,d);}catch{any=undefined;}}return {ex,any};}

/** Open the Explain card from anywhere (an Explain button, a menu): the text, its device and the element to anchor on. */
export function requestExplain(text:string,device?:string,anchor?:Element){if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('atlas:explain',{detail:{text,device,anchor}}));}
export function ExplainLayer({board,rt,level,deviceOf,onType,onFix,onWhy}:{board:Board;rt?:NetRuntime;level:LearnerLevel;
 /** which device a line belongs to: data-explain-device on an ancestor, else the selected device */deviceOf:(el:Element)=>string|undefined;
 onType:(device:string,lines:string[])=>void;onFix?:(device:string,lines:string[])=>void;onWhy?:(topic:string)=>void}){
 const [hot,setHot]=useState<{el:Element;r:DOMRect;x:number;y:number}|null>(null),[card,setCard]=useState<Card|null>(null),btn=useRef<HTMLButtonElement>(null),cardRef=useRef<HTMLDivElement>(null);
 const exCache=useRef(new Map<string,boolean>());
 const explainable=(text:string,d?:Device)=>{const k=`${d?.id??''}|${level}|${text}`;let v=exCache.current.get(k);if(v===undefined){const x=explain(text,d,level);v=Boolean(x.ex)||Boolean(x.any);if(exCache.current.size>400)exCache.current.clear();exCache.current.set(k,v);}return v;};
 const devFor=(el:Element)=>{const id=el.closest('[data-explain-device]')?.getAttribute('data-explain-device')??deviceOf(el);return id?board.devices.find(d=>d.id===id):undefined;};
 const open=(el:Element,x:number,y:number,textOverride?:string)=>{
  const led=el.closest('[data-led]');if(led&&!textOverride){const h=ledFrom(led);if(h){openLed(h);return;}}
  const text=textOverride??textOf(el,x,y);if(!text)return;const d=devFor(el);const r=el.getBoundingClientRect();setCard({text,device:d,x:r.left,y:r.top,w:r.width,h:r.height,...explain(text,d,level)});};
 useEffect(()=>{
  const over=(e:PointerEvent)=>{const t=e.target as Element|null;if(!t||t.closest('.explain-card,.explain-hot,.led-tip,[data-no-explain]'))return;
   const le=t.closest('[data-led]');if(le&&le.tagName!=='CANVAS'){const h=ledFrom(le);if(h){window.clearTimeout(ledOff.current);setLedHot(h);setHot(null);return;}}else if(!(t.tagName==='CANVAS')){window.clearTimeout(ledOff.current);ledOff.current=window.setTimeout(()=>setLedHot(h=>h&&h.r.width!==2&&!document.querySelector('.led-tip:hover')?null:h),260);}
   const el=t.closest(TARGETS);if(!el){setHot(h=>h&&!btn.current?.matches(':hover')?null:h);return;}
   const r=el.matches('pre[role=log]')?(()=>{const ln=lineAt(el,e.clientX,e.clientY);if(!ln)return undefined;const pr=el.getBoundingClientRect();return new DOMRect(pr.left,e.clientY-9,pr.width,18);})():el.getBoundingClientRect();
   if(!r)return;const tx=textOf(el,e.clientX,e.clientY);if(!tx||!explainable(tx,devFor(el))){setHot(null);return;}setHot({el,r,x:e.clientX,y:e.clientY});};
  /* LED hit pad (v43 QA P2-12): port and beacon LEDs are 1–2 px at the default zoom — the nearest LED within 7 px of the
     pointer counts; leaving them clears the tip (pointermove, not pointerover, so moving inside one faceplate updates) */
  let raf=0;const move=(e:PointerEvent)=>{if(raf)return;const x=e.clientX,y=e.clientY,t=e.target as Element|null;raf=requestAnimationFrame(()=>{raf=0;
   if(!t||t.closest('.led-tip,.explain-card')||t.tagName==='CANVAS')return;const host=t.closest('[data-device],.faceplate,.port-card,.rack-elev');
   if(!host){return;}let best:Element|null=null,bd=20;for(const l of host.querySelectorAll('[data-led]')){const r=l.getBoundingClientRect();if(!r.width)continue;const dx=Math.max(r.left-x,0,x-r.right),dy=Math.max(r.top-y,0,y-r.bottom),d=dx*dx+dy*dy;if(d<bd){bd=d;best=l;}}
   if(best){const h=ledFrom(best);if(h){window.clearTimeout(ledOff.current);setLedHot(cur=>cur&&cur.led===h.led&&cur.device===h.device?cur:h);setHot(null);}}
   else setLedHot(cur=>cur&&cur.r.width!==2&&!document.querySelector('.led-tip:hover')?null:cur);});};
  window.addEventListener('pointermove',move,{passive:true});
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&card){e.stopPropagation();setCard(null);return;}
   if(e.altKey&&(e.key==='e'||e.key==='E')&&ledHot){e.preventDefault();openLed(ledHot);return;}
   if(e.altKey&&(e.key==='e'||e.key==='E')){const sel=window.getSelection()?.toString().trim();const el=(sel&&window.getSelection()?.anchorNode?.parentElement)||hot?.el||(document.activeElement as Element|null)?.closest?.(TARGETS);
    if(el){e.preventDefault();open(el as Element,hot?.x??0,hot?.y??0,sel||undefined);}}};
  const focus=(e:FocusEvent)=>{const el=(e.target as Element|null)?.closest?.(TARGETS);if(el){const r=el.getBoundingClientRect();setHot({el,r,x:r.left+4,y:r.top+4});}};
  const req=(e:Event)=>{const d=(e as CustomEvent<{text:string;device?:string;anchor?:Element}>).detail;if(!d?.text)return;const dev=d.device?board.devices.find(x=>x.id===d.device):undefined;const r=d.anchor?.getBoundingClientRect()??new DOMRect(innerWidth/2-200,innerHeight/3,400,0);setCard({text:d.text,device:dev,x:r.left,y:r.top,w:r.width,h:r.height,...explain(d.text,dev,level)});};
  window.addEventListener('atlas:explain',req);
  const click=(e:MouseEvent)=>{const le=(e.target as Element|null)?.closest?.('[data-led]');if(!le||!e.altKey)return;const h=le.tagName==='CANVAS'?ledHot:ledFrom(le);if(h){e.preventDefault();e.stopPropagation();openLed(h);}};
  window.addEventListener('click',click,true);
  const down=(e:PointerEvent)=>{if(!(e.target as Element|null)?.closest?.('.led-tip'))setLedHot(null);if(card&&!cardRef.current?.contains(e.target as Node)&&!btn.current?.contains(e.target as Node))setCard(null);};
  window.addEventListener('pointerover',over,true);window.addEventListener('keydown',key,true);window.addEventListener('focusin',focus,true);window.addEventListener('pointerdown',down,true);
  return()=>{window.removeEventListener('pointerover',over,true);window.removeEventListener('keydown',key,true);window.removeEventListener('focusin',focus,true);window.removeEventListener('pointerdown',down,true);window.removeEventListener('atlas:explain',req);window.removeEventListener('click',click,true);window.removeEventListener('pointermove',move);cancelAnimationFrame(raf);};});
 const [pos,setPos]=useState<{left:number;top:number}|null>(null);
 /* "This light means…": hovering an LED (2D faceplate, rack, port card, 360 — data-led attributes — or 3D via the atlas-led
    event) shows hardware's ledMeaning at once; click / Alt+E opens the full card (causes, what to check, live reason) */
 const [ledHot,setLedHot]=useState<LedHot|null>(null);const ledOff=useRef(0);
 const meaningOf=(led:string,device:string,look?:string)=>{try{return ledMeaning(board,device,led,level,look||undefined,rt as never);}catch{return undefined;}};
 const ledFrom=(el:Element):LedHot|undefined=>{const led=el.getAttribute('data-led'),dev=el.getAttribute('data-led-device')??el.closest('[data-explain-device]')?.getAttribute('data-explain-device')??el.closest('[data-device]')?.getAttribute('data-device')??deviceOf(el);
  if(!led||!dev)return;const look=el.getAttribute('data-led-look')??undefined;return {led,device:dev,look,r:el.getBoundingClientRect(),m:meaningOf(led,dev,look)};};
 const openLed=(h:LedHot)=>{const m=h.m??meaningOf(h.led,h.device,h.look);const d=board.devices.find(x=>x.id===h.device);setLedHot(null);
  setCard({text:m?`${m.title} · ${m.look}`:`${h.led.replace(/^(led|port):/,'')} LED · ${h.look||'see the faceplate'}`,device:d,x:h.r.left,y:h.r.top,w:h.r.width,h:h.r.height,...(m?{led:m}:{})});};
 useEffect(()=>{const f=(e:Event)=>{const d=(e as CustomEvent<{led:string;device:string;look?:string;x:number;y:number}|null>).detail;
   if(!d){setLedHot(h=>h&&h.r.width===2?null:h);return;}setLedHot({led:d.led,device:d.device,look:d.look,r:new DOMRect(d.x-1,d.y-1,2,2),m:meaningOf(d.led,d.device,d.look)});};
  window.addEventListener('atlas-led',f);return()=>window.removeEventListener('atlas-led',f);});
 useLayoutEffect(()=>{if(!card||!cardRef.current){setPos(null);return;}const cw=cardRef.current.offsetWidth,ch=cardRef.current.offsetHeight,W=innerWidth,H=innerHeight;
  let top=card.y+card.h+8;if(top+ch>H-8)top=Math.max(8,card.y-ch-8);const left=Math.max(8,Math.min(W-cw-8,card.x+card.w-cw));setPos({left,top});},[card]);
 const sev=card?.ex?card.ex.severity:undefined;
 /* on the page itself: inside the workspace a transformed / contained panel becomes the origin of position:fixed, and the "?" landed off screen by the tray's width */
 const ui=<>
  {hot&&!card&&<button ref={btn} type="button" className="explain-hot" aria-label="Explain this" title="Explain this (Alt+E)" style={{left:Math.min(innerWidth-30,hot.r.right-24),top:hot.r.top+Math.max(0,hot.r.height/2-11)}}
   onClick={()=>open(hot.el,hot.x,hot.y)}>?</button>}
  {ledHot&&!card&&<div className="led-tip" role="tooltip" style={{left:Math.max(8,Math.min(innerWidth-300,ledHot.r.left+ledHot.r.width/2-140)),top:ledHot.r.top>140?ledHot.r.top-8:ledHot.r.bottom+8,transform:ledHot.r.top>140?'translateY(-100%)':'none'}}>
   <b>This light means…</b>{ledHot.m?<><span className="lt-title"><i className="lt-dot" style={{background:ledHot.m.colour==='off'?'#9aa7ad':ledHot.m.colour}}/>{ledHot.m.title}{ledHot.m.title.toLowerCase().includes(ledHot.m.look.toLowerCase())?'':` — ${ledHot.m.look}`}</span><span>{ledHot.m.meaning}</span>{ledHot.m.live&&<span className="lt-live">Now: {ledHot.m.live}</span>}</>:<span>{ledHot.look||'—'}</span>}
   <button type="button" onClick={()=>openLed(ledHot)}>More (Alt+E)</button></div>}
  {card&&<div ref={cardRef} className="explain-card" role="dialog" aria-label="Explain this" style={pos?{left:pos.left,top:pos.top}:{left:-9999,top:0}}>
   <header><strong>{card.ex?.title??card.any?.title??'What this means'}</strong>{(()=>{const cs=(card.ex as {cite?:import('../learn/citations.ts').Cite[]}|undefined)?.cite??card.any?.cite;return cs?.length?<FidelityBadge cites={cs} compact/>:null;})()}{sev!==undefined&&<span className={`ex-sev s${sev}`} title={`RFC 5424 severity ${sev}`}>{sev} · {card.ex?.severityName??SEV_NAME[sev]}</span>}<button type="button" aria-label="Close" onClick={()=>setCard(null)}>×</button></header>
   <code className="ex-line">{card.text}</code>
   {card.led?<>
     <p className="ex-led"><i className="lt-dot" style={{background:card.led.colour==='off'?'#9aa7ad':card.led.colour}}/>{card.led.look}{card.led.hz>0?` · ${card.led.hz} Hz`:''}</p>
     <p className="ex-meaning">{card.led.meaning}</p>
     {card.led.live&&<p className="ex-live"><b>Right now:</b> {card.led.live}</p>}
     {card.led.causes.length>0&&<><h4>Likely causes</h4><ul>{card.led.causes.map((c,i)=><li key={i}>{c}</li>)}</ul></>}
     {card.led.check.length>0&&<><h4>What to check</h4><ul className="ex-next">{card.led.check.map((c,i)=><li key={i}><code>{c}</code>{card.device&&/^(show|display|get|ip |ping|traceroute|net |nv |cli )/i.test(c)&&<button type="button" onClick={()=>onType(card.device!.id,[c])}>Type it</button>}</li>)}</ul></>}
    </>:card.ex?<>
     <p className="ex-meaning">{level==='expert'?card.ex.expert:card.ex.beginner}</p>
     {level!=='expert'&&card.ex.expert!==card.ex.beginner&&<details className="ex-more"><summary>In engineer terms</summary><p>{card.ex.expert}</p></details>}
     {card.ex.causes.length>0&&<><h4>Likely causes</h4><ul>{card.ex.causes.map((c,i)=><li key={i}>{c}</li>)}</ul></>}
     {card.ex.next.length>0&&<><h4>Next commands{card.device?` on ${card.device.name}`:''}</h4><ul className="ex-next">{card.ex.next.map((c,i)=><li key={i}><code>{c}</code>{card.device&&<button type="button" onClick={()=>onType(card.device!.id,[c])}>Type it</button>}</li>)}</ul></>}
     <div className="ex-actions">
      {card.ex.fix&&card.ex.fix.kind==='cli'&&card.device&&<button type="button" className="primary" onClick={()=>{(onFix??onType)(card.device!.id,card.ex!.fix!.lines);setCard(null);}}>Fix it: {card.ex.fix.intent}</button>}
      {card.ex.why&&onWhy&&<button type="button" onClick={()=>onWhy(card.ex!.why!)}>Why? {card.ex.why}</button>}
     </div>
    </>:card.any?<><p className="ex-meaning">{card.any.meaning}</p>{card.any.todo.length>0&&<><h4>What to do</h4><ul>{card.any.todo.map((t,i)=><li key={i}>{t}</li>)}</ul></>}</>
    :<p className="ex-meaning">No explanation for this one yet — select a shorter part of it and press Alt+E, or ask the Assistant.</p>}
  </div>}
 </>;
 return typeof document!=='undefined'?createPortal(ui,document.body):ui;
}
