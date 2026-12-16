/* v40: 3D cable card — hover a cable in the bench / 3D racks / DC hall cabinet: it glows and this card shows its type,
   length, both ends by real port name, label, link status and the patched path. Click pins it (selected: both ends
   highlighted, a trace pulse runs along it) with actions: trace, unplug either end, swap type, re-plug an end onto
   another port (compatibility-checked), edit the label. Placement reuses the port card's (never over the cable point). */
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {Board} from '../../board';
import {cableView,type CableAction} from '../../cableView';
import {CABLE_TYPES} from '../../cabling';
import {placeCard} from './PortCard';
import './portcard.css';

export type CableCardProps={board:Board;cableId:string;mode:'tip'|'pinned';
 /** where the pointer met the cable (container px) — the card stays clear of it */point?:{x:number;y:number};bounds?:{w:number;h:number};
 onAction?:(id:string,a:CableAction|{kind:'replug-start';end:'a'|'b'}|{kind:'remove'})=>void;onClose?:()=>void;
 /** re-plug in progress: which end is waiting for a port click */replugEnd?:'a'|'b'|null;message?:string};

export function CableCard({board,cableId,mode,point,bounds,onAction,onClose,replugEnd,message}:CableCardProps){
 const v=cableView(board,cableId);const ref=useRef<HTMLDivElement>(null);const [pos,setPos]=useState<{left:number;top:number}|null>(null);
 const [label,setLabel]=useState(v?.labelSet?v.label:'');useEffect(()=>{setLabel(v?.labelSet?v.label:'');},[cableId,v?.labelSet,v?.label]);
 useLayoutEffect(()=>{const el=ref.current;if(!el||!point||!bounds){setPos(null);return;}const sz={w:el.offsetWidth,h:el.offsetHeight};
  const p=placeCard({x:point.x-16,y:point.y-16,w:32,h:32},sz,bounds,12);setPos({left:p.left,top:p.top});},[point?.x,point?.y,bounds?.w,bounds?.h,cableId,mode]);
 useEffect(()=>{if(mode!=='pinned')return;const k=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!(e.target as HTMLElement)?.closest?.('input,select'))onClose?.();};window.addEventListener('keydown',k,true);return()=>window.removeEventListener('keydown',k,true);},[mode,onClose]); // capture: the workspace's own Escape handling must not swallow it
 if(!v)return null;
 const act=(a:CableAction|{kind:'replug-start';end:'a'|'b'}|{kind:'remove'})=>onAction?onAction(v.id,a):window.dispatchEvent(new CustomEvent('atlas:cable-action',{detail:{id:v.id,...a}}));
 const [A,B]=v.ends,status=v.statusLabel??(v.up?'Link up':'No link');
 const body=<>
  <header className="pc-head"><div className="cc-title"><b>{v.typeLabel}</b><span className={`pc-chip ${v.up?"up":"down"}`}>{status}</span></div>
   <small className="cc-sub">{v.lengthM} m{v.estimated?' (estimated)':''} · {v.media}</small></header>
  <dl className="pc-tipgrid cc-grid">
   <dt>End A</dt><dd title={`${A.deviceName} ${A.name}`}><b>{A.deviceName}</b> {A.name}</dd>
   <dt>End B</dt><dd title={`${B.deviceName} ${B.name}`}><b>{B.deviceName}</b> {B.name}</dd>
   {v.mpo&&<><dt>Build</dt><dd title={v.mpo}>{v.mpo}</dd></>}
   {v.breakout&&<><dt>Breakout</dt><dd title={v.breakout}>{v.breakout}</dd></>}
   <dt>Label</dt><dd title={v.label}>{v.label}</dd>
   {!v.up&&v.reason&&<><dt>Why</dt><dd className="warn" title={v.reason}>{v.reason}</dd></>}
   {v.path.length>2&&<><dt>Path</dt><dd className="cc-path" title={v.path.join(' → ')}>{v.path.join(' → ')}</dd></>}
  </dl>
  {mode==='pinned'&&<>
   <div className="pc-actions" role="group" aria-label="Cable actions">
    <button type="button" onClick={()=>act({kind:'trace'})}>Trace path</button>
    <button type="button" onClick={()=>act({kind:'unplug',end:'a'})} title={`Unplug at ${A.deviceName} ${A.short}`}>Unplug A</button>
    <button type="button" onClick={()=>act({kind:'unplug',end:'b'})} title={`Unplug at ${B.deviceName} ${B.short}`}>Unplug B</button>
    <button type="button" aria-pressed={replugEnd==='a'} onClick={()=>act({kind:'replug-start',end:'a'})}>Re-plug A…</button>
    <button type="button" aria-pressed={replugEnd==='b'} onClick={()=>act({kind:'replug-start',end:'b'})}>Re-plug B…</button>
    <button type="button" className="pc-danger" onClick={()=>act({kind:'remove'})} title="Remove this cable completely (Delete / Backspace)">Remove cable</button>
   </div>
   <label className="cc-field">Cable type<select aria-label="Cable type" value={v.type??''} onChange={e=>e.target.value&&act({kind:'type',type:e.target.value as keyof typeof CABLE_TYPES})}>
    {!v.type&&<option value="">Choose…</option>}{v.types.map(t=><option key={t} value={t}>{CABLE_TYPES[t].label}</option>)}</select></label>
   <div className="cc-field" role="group" aria-label="Cable label"><label>Label<input aria-label="Cable label" value={label} placeholder={v.printed[0]} maxLength={80} onChange={e=>setLabel(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();act({kind:'label',label});}}}/></label><button type="button" onClick={()=>act({kind:'label',label})}>Save</button></div>
   {replugEnd&&<p className="cc-note" role="status">Click the new port for end {replugEnd.toUpperCase()} (Esc cancels).</p>}
   {message&&<p className="cc-note" role="status">{message}</p>}
   <button type="button" className="pc-close" aria-label="Close cable card" onClick={onClose}>×</button>
  </>}
 </>;
 const card=<div className={`port-card cable-card pc-${mode}`} role={mode==='pinned'?'dialog':'tooltip'} aria-label={`Cable ${A.deviceName} ${A.short} to ${B.deviceName} ${B.short}`} tabIndex={mode==='pinned'?0:-1}>{body}</div>;
 if(!point||!bounds)return card;
 return <div ref={ref} className={`port-card-wrap${pos?'':' measuring'}${mode==='pinned'?' cc-pinned-wrap':''}`} style={pos?{left:pos.left,top:pos.top}:{left:-9999,top:0}}>{card}</div>;
}
