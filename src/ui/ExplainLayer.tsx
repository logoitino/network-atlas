/* v43 "Explain this" everywhere: one layer, mounted once in the builder, that gives every console line, Events / log line,
   toast, status chip and error an Explain affordance — a small "?" that appears on hover / focus (or Alt+E on the hovered
   or selected text) and opens a card: title, RFC 5424 severity chip, what it means at the learner's level, likely causes,
   the next commands (Type it runs them on the device), a Fix button when there is one, and the Why topic. The meaning
   comes from the CLI agent's explainLine(device, line) (vendor-aware), else learn's explainAny(text). */
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {Board,Device} from '../board';
import {explainLine,type Explained} from '../cli/messages';
import {explainAny,explainLed} from '../learn/explain';
import type {LearnerLevel} from '../learn/levels';
import './explain.css';

/** What can be explained (closest match wins). Consoles split into lines; tables into rows. */
const TARGETS=['.cli-log-wrap .hl-line','pre[role=log]','.ev-list tbody tr','.srv-syslog tbody tr','.hud-status','.notice','.teach-toast','.toast','.pc-chip','.pc-reason',
 '[data-led]','.map-card-status','.g2-result','.ck-fault h4','.ck-summary','.port-chip','.status-chip','.live-status','[data-explain]'].join(',');
const SEV_NAME=['emergency','alert','critical','error','warning','notice','informational','debug'];
type Card={text:string;device?:Device;x:number;y:number;w:number;h:number;ex?:Explained;any?:ReturnType<typeof explainAny>};

/** The text of the line under the pointer inside a plain <pre> (host shells print one block). */
function lineAt(pre:Element,x:number,y:number):string|undefined{
 const d=document as Document&{caretRangeFromPoint?:(x:number,y:number)=>Range|null;caretPositionFromPoint?:(x:number,y:number)=>{offsetNode:Node;offset:number}|null};
 let node:Node|undefined,off=0;const r=d.caretRangeFromPoint?.(x,y);if(r){node=r.startContainer;off=r.startOffset;}else{const p=d.caretPositionFromPoint?.(x,y);if(p){node=p.offsetNode;off=p.offset;}}
 if(!node||!pre.contains(node))return undefined;const t=node.textContent??'';const a=t.lastIndexOf('\n',off-1)+1,b=t.indexOf('\n',off);return t.slice(a,b<0?undefined:b).trim()||undefined;
}
function textOf(el:Element,x:number,y:number):string{
 if(el.matches('pre[role=log]')&&!el.querySelector('.hl-line'))return lineAt(el,x,y)??'';
 const own=el.getAttribute('data-explain');if(own)return own;
 return (el.textContent??'').replace(/\s+/g,' ').trim().slice(0,400);
}
function explain(text:string,d:Device|undefined,level:LearnerLevel){let ex:Explained|undefined;try{ex=d?explainLine(d,text):undefined;}catch{ex=undefined;}let any;if(!ex){try{any=explainAny(text,level,d);}catch{any=undefined;}}return {ex,any};}

/** Open the Explain card from anywhere (an Explain button, a menu): the text, its device and the element to anchor on. */
export function requestExplain(text:string,device?:string,anchor?:Element){if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('atlas:explain',{detail:{text,device,anchor}}));}
export function ExplainLayer({board,level,deviceOf,onType,onFix,onWhy}:{board:Board;level:LearnerLevel;
 /** which device a line belongs to: data-explain-device on an ancestor, else the selected device */deviceOf:(el:Element)=>string|undefined;
 onType:(device:string,lines:string[])=>void;onFix?:(device:string,lines:string[])=>void;onWhy?:(topic:string)=>void}){
 const [hot,setHot]=useState<{el:Element;r:DOMRect;x:number;y:number}|null>(null),[card,setCard]=useState<Card|null>(null),btn=useRef<HTMLButtonElement>(null),cardRef=useRef<HTMLDivElement>(null);
 const devFor=(el:Element)=>{const id=el.closest('[data-explain-device]')?.getAttribute('data-explain-device')??deviceOf(el);return id?board.devices.find(d=>d.id===id):undefined;};
 const open=(el:Element,x:number,y:number,textOverride?:string)=>{
  /* LEDs (hardware marks them data-led=<id> data-led-look=<steady green|blinking amber|…>): "This light means…" */
  const led=el.closest('[data-led]');if(led&&!textOverride){const id=led.getAttribute('data-led')!,look=led.getAttribute('data-led-look')??'';let any;try{any=explainLed(id,look,level);}catch{any=undefined;}const r=led.getBoundingClientRect();setCard({text:`${id.replace(/^led:/,'')} LED · ${look||'see the faceplate'}`,device:devFor(led),x:r.left,y:r.top,w:r.width,h:r.height,...(any?{any}:{})});return;}
  const text=textOverride??textOf(el,x,y);if(!text)return;const d=devFor(el);const r=el.getBoundingClientRect();setCard({text,device:d,x:r.left,y:r.top,w:r.width,h:r.height,...explain(text,d,level)});};
 useEffect(()=>{
  const over=(e:PointerEvent)=>{const t=e.target as Element|null;if(!t||t.closest('.explain-card,.explain-hot'))return;const el=t.closest(TARGETS);if(!el){setHot(h=>h&&!btn.current?.matches(':hover')?null:h);return;}
   const r=el.matches('pre[role=log]')?(()=>{const ln=lineAt(el,e.clientX,e.clientY);if(!ln)return undefined;const pr=el.getBoundingClientRect();return new DOMRect(pr.left,e.clientY-9,pr.width,18);})():el.getBoundingClientRect();
   if(!r)return;setHot({el,r,x:e.clientX,y:e.clientY});};
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&card){e.stopPropagation();setCard(null);return;}
   if(e.altKey&&(e.key==='e'||e.key==='E')){const sel=window.getSelection()?.toString().trim();const el=(sel&&window.getSelection()?.anchorNode?.parentElement)||hot?.el||(document.activeElement as Element|null)?.closest?.(TARGETS);
    if(el){e.preventDefault();open(el as Element,hot?.x??0,hot?.y??0,sel||undefined);}}};
  const focus=(e:FocusEvent)=>{const el=(e.target as Element|null)?.closest?.(TARGETS);if(el){const r=el.getBoundingClientRect();setHot({el,r,x:r.left+4,y:r.top+4});}};
  const req=(e:Event)=>{const d=(e as CustomEvent<{text:string;device?:string;anchor?:Element}>).detail;if(!d?.text)return;const dev=d.device?board.devices.find(x=>x.id===d.device):undefined;const r=d.anchor?.getBoundingClientRect()??new DOMRect(innerWidth/2-200,innerHeight/3,400,0);setCard({text:d.text,device:dev,x:r.left,y:r.top,w:r.width,h:r.height,...explain(d.text,dev,level)});};
  window.addEventListener('atlas:explain',req);
  const down=(e:PointerEvent)=>{if(card&&!cardRef.current?.contains(e.target as Node)&&!btn.current?.contains(e.target as Node))setCard(null);};
  window.addEventListener('pointerover',over,true);window.addEventListener('keydown',key,true);window.addEventListener('focusin',focus,true);window.addEventListener('pointerdown',down,true);
  return()=>{window.removeEventListener('pointerover',over,true);window.removeEventListener('keydown',key,true);window.removeEventListener('focusin',focus,true);window.removeEventListener('pointerdown',down,true);window.removeEventListener('atlas:explain',req);};});
 const [pos,setPos]=useState<{left:number;top:number}|null>(null);
 useLayoutEffect(()=>{if(!card||!cardRef.current){setPos(null);return;}const cw=cardRef.current.offsetWidth,ch=cardRef.current.offsetHeight,W=innerWidth,H=innerHeight;
  let top=card.y+card.h+8;if(top+ch>H-8)top=Math.max(8,card.y-ch-8);const left=Math.max(8,Math.min(W-cw-8,card.x+card.w-cw));setPos({left,top});},[card]);
 const sev=card?.ex?card.ex.severity:undefined;
 return <>
  {hot&&!card&&<button ref={btn} type="button" className="explain-hot" aria-label="Explain this" title="Explain this (Alt+E)" style={{left:Math.min(innerWidth-30,hot.r.right-24),top:hot.r.top+Math.max(0,hot.r.height/2-11)}}
   onClick={()=>open(hot.el,hot.x,hot.y)}>?</button>}
  {card&&<div ref={cardRef} className="explain-card" role="dialog" aria-label="Explain this" style={pos?{left:pos.left,top:pos.top}:{left:-9999,top:0}}>
   <header><strong>{card.ex?.title??card.any?.title??'What this means'}</strong>{sev!==undefined&&<span className={`ex-sev s${sev}`} title={`RFC 5424 severity ${sev}`}>{sev} · {card.ex?.severityName??SEV_NAME[sev]}</span>}<button type="button" aria-label="Close" onClick={()=>setCard(null)}>×</button></header>
   <code className="ex-line">{card.text}</code>
   {card.ex?<>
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
}
