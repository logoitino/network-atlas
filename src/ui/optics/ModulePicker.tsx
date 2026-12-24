/* Fit a module: which modules this cage takes, the best one for this run and why, what was ruled out, and the cable that goes
   in next. Opened from a port, from the tray, from a guide, or when a cable is offered to a cage that is not ready for it. */
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {at,CABLE_TYPES,type Board,type CableType,type Endpoint} from '../../board.ts';
import {cableAt} from '../../builderGuide.ts';
import {portTitle} from '../../portNames.ts';
import {cageOf,harnessFor,linkCable,DISTANCES,isCableEnd,metres,moduleName,moduleOptions,portSpeed,seatedModule,whyFirst,fitNeed,needText,pairProblem,type ModuleOption} from '../../fitting.ts';
import {FitModeSwitch} from './FitModeSwitch.tsx';
import './optics.css';

export type PickerRequest={end:Endpoint;/** cable the learner is holding */type?:CableType;/** the other end, once chosen */peer?:Endpoint|null;/** why it opened, when the port itself does not explain it */reason?:string;/** a fitted cable being moved here: plugging finishes that move */replug?:{id:string;end:'a'|'b'};at?:{x:number;y:number}};
const spec=(o:ModuleOption)=>[`${o.speedG}G`,o.reachM?`up to ${metres(o.reachM)}`:'',o.powerW?`${o.powerW} W`:'',o.connector].filter(Boolean).join(' · ');

export function ModulePicker({board,req,onSeat,onRemove,onCable,onUnplug,onClose,onLearn}:{onUnplug:(cableId:string)=>void;board:Board;req:PickerRequest;onSeat:(e:Endpoint,kind:string,pn:string)=>void;onRemove:(e:Endpoint)=>void;
 /** take this cable and start it at this port (or finish it, when a far end is waiting) */onCable:(type:CableType,e:Endpoint)=>void;onClose:()=>void;onLearn:()=>void}){
 const box=useRef<HTMLElement>(null),[dist,setDist]=useState<number|undefined>(undefined),[more,setMore]=useState(false);
 const d=at(board,req.end.device),cage=d&&cageOf(d,req.end.port),current=d?seatedModule(d,req.end.port):'empty';
 const choice=useMemo(()=>moduleOptions(board,req.end,{peer:req.peer,type:req.type,distanceM:dist}),[board,req,dist]);
 const x=req.at?.x??innerWidth/2-190,y=req.at?.y??120,[pos,setPos]=useState<{left:number;top:number}|null>(null);
 useLayoutEffect(()=>{const el=box.current;if(!el)return;const r=el.getBoundingClientRect(),left=x+18+r.width>innerWidth-8?Math.max(8,x-18-r.width):x+18,top=Math.max(8,Math.min(y-40,innerHeight-r.height-8));setPos(p=>p&&p.left===left&&p.top===top?p:{left,top});},[x,y,more,current,choice.fits.length]);
 useEffect(()=>{setDist(undefined);setMore(false);},[req.end.device,req.end.port,req.type]);
 /* the first focus waits for the measured position: it opens where it can be seen. Keyboard users get their port back on close. */
 const placed=Boolean(pos),keys=useRef(false);
 useEffect(()=>{if(!placed)return;const t=window.setTimeout(()=>{const b=box.current;(b?.querySelector<HTMLElement>('.mp-main:not([disabled])')??b?.querySelector<HTMLElement>('.mp-x'))?.focus({preventScroll:true});},40)/* after the press that opened it has moved the focus */;return()=>window.clearTimeout(t);},[placed,req.end.device,req.end.port,current]);
 useEffect(()=>{const k=()=>{keys.current=true;},m=()=>{keys.current=false;};window.addEventListener('keydown',k,true);window.addEventListener('pointerdown',m,true);
  return()=>{window.removeEventListener('keydown',k,true);window.removeEventListener('pointerdown',m,true);if(keys.current)window.setTimeout(()=>{if(document.activeElement===document.body)document.querySelector<SVGGElement>(`[data-port="${CSS.escape(`${req.end.device}:${req.end.port}`)}"]`)?.focus();},0);};},[req.end.device,req.end.port]);
 /* Escape closes the picker first, wherever the focus is; the cable in hand stays until the next press */
 useEffect(()=>{const k=(e:KeyboardEvent)=>{if(e.key!=='Escape')return;e.preventDefault();e.stopImmediatePropagation();onClose();};window.addEventListener('keydown',k,true);return()=>window.removeEventListener('keydown',k,true);},[onClose]);
 if(!d||!cage)return null;
 const seated=current!=='empty',sp=portSpeed(d,req.end.port),best=choice.fits[0],harness=!best&&!seated&&!req.type&&req.peer?harnessFor(board,req.end,req.peer):undefined,rest=choice.fits.slice(1),name=portTitle(d,req.end.port);
 /* judged against the live board, so fitting any module that suits the cable is accepted, not only the suggested one */
 const need=req.type?fitNeed(board,req.end,req.type,req.peer):undefined,mismatch=seated&&!need&&req.peer?pairProblem(board,req.end,req.peer,req.type??linkCable(board,current,req.peer)??'os2-lc-lc'):'',ready=seated&&!need&&!mismatch,inPort=cableAt(board,req.end),cable=ready&&req.type?req.type:linkCable(board,current,req.peer),reason=need&&req.type?needText(board,need,req.type):mismatch||req.reason;
 const row=(o:ModuleOption)=>isCableEnd(o.kind)
  ?<li key={o.kind}><div><b>{o.name}</b><small>{spec(o)}</small><small>{o.why}</small></div><button type="button" disabled={seated} onClick={()=>o.cable&&onCable(o.cable,req.end)}>Use this cable</button></li>
  :<li key={o.kind}><div><b>{o.name}</b><small>{spec(o)}</small><small>{o.why}</small></div><button type="button" disabled={seated} aria-label={`Fit ${o.name}`} onClick={()=>onSeat(req.end,o.kind,o.pn)}>Fit</button></li>;
 return createPortal(<section ref={box} className="module-picker" role="dialog" aria-label={`Fit a module in ${name}`} style={pos??{left:x,top:y,opacity:0}} onPointerDown={e=>e.stopPropagation()}>
  <header><div><strong>{name}</strong><span>{cage} cage · up to {sp}G · {seated?`holds ${moduleName(current,sp)}`:'empty'}</span></div><button type="button" className="mp-x" aria-label="Close module picker" onClick={onClose}>×</button></header>
  {reason&&!ready&&<p className="mp-reason" role="status">{reason}</p>}
  {inPort?<div className="mp-seated"><p>A {inPort.type?CABLE_TYPES[inPort.type].label:'cable'} is plugged in here. Unplug it before you change the module.</p><div className="mp-acts"><button type="button" className="primary mp-main" onClick={()=>onUnplug(inPort.id)}>Unplug the cable</button></div></div>
  :seated?<div className="mp-seated">
    {ready?<p className="mp-ok" role="status">{moduleName(current,sp)} is in. {cable?`Next, plug the ${CABLE_TYPES[cable].label}.`:''}</p>:null}
    <div className="mp-acts">{ready&&cable&&<button type="button" className="primary mp-main" onClick={()=>onCable(cable,req.end)}>Plug {CABLE_TYPES[cable].label}</button>}
     <button type="button" className={ready?'':'primary mp-main'} onClick={()=>onRemove(req.end)}>Take the module out</button></div>
   </div>:best&&<>
   <label className="mp-dist">How far is the other end?<select value={dist??''} onChange={e=>setDist(e.target.value?Number(e.target.value):undefined)}><option value="">{choice.lengthM!==undefined&&dist===undefined?`From the drawing: about ${metres(choice.lengthM)}`:'Not sure yet'}</option>{DISTANCES.map(z=><option key={z.id} value={z.m}>{z.label}</option>)}</select></label>
   <article className="mp-best"><span className="mp-tag">Suggested</span><h4>{best.name}</h4><p className="mp-spec">{spec(best)}{best.pn&&!isCableEnd(best.kind)?` · ${best.pn}`:''}</p><p>{whyFirst(choice)}</p>
    {isCableEnd(best.kind)?<button type="button" className="primary mp-main" onClick={()=>best.cable&&onCable(best.cable,req.end)}>Use this cable</button>
     :<button type="button" className="primary mp-main" onClick={()=>onSeat(req.end,best.kind,best.pn)}>Fit {best.name}</button>}</article>
   {rest.length>0&&<details className="mp-list" open={more} onToggle={e=>setMore((e.currentTarget as HTMLDetailsElement).open)}><summary>Also fits this cage ({rest.length})</summary><ul>{rest.map(row)}</ul></details>}
   {choice.ruledOut.length>0&&<details className="mp-list"><summary>Ruled out for this link ({choice.ruledOut.length})</summary><ul>{choice.ruledOut.map(o=><li key={o.kind} className="no"><div><b>{o.name}</b><small>{o.why}</small></div></li>)}</ul></details>}
  </>}
  {!inPort&&!seated&&!best&&<>{harness?<div className="mp-seated"><p className="mp-reason">No single module pair links these two ports, but a breakout harness does: {CABLE_TYPES[harness].label}.</p><div className="mp-acts"><button type="button" className="primary mp-main" onClick={()=>onCable(harness,req.end)}>Use this cable</button></div></div>:<p className="mp-reason">No module links these two ports. Try another port, or a cable the far end takes.</p>}<details className="mp-list"><summary>Why each one is ruled out ({choice.ruledOut.length})</summary><ul>{choice.ruledOut.map(o=><li key={o.kind} className="no"><div><b>{o.name}</b><small>{o.why}</small></div></li>)}</ul></details></>}
  <footer><FitModeSwitch compact/><button type="button" className="mp-learn" onClick={onLearn}>Learn about modules</button></footer>
 </section>,document.body);
}
