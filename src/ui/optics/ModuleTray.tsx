/* Modules in the device tray: click one and then a cage, or drag it onto the map. Shows only modules that fit a cage on this
   board, so nothing in the list is a dead end. Direct-attach and active cables stay under Connections: their plugs are built in. */
import {useMemo,type HTMLAttributes} from 'react';
import {ports,type Board} from '../../board.ts';
import {opticsForPort} from '../../hardware.ts';
import {opticSpec} from '../../optics.ts';
import {typesForKind} from '../../opticsCatalog.ts';
import {cageOf,familyOf,FAMILY_WHY,isCableEnd,metres,moduleName} from '../../fitting.ts';
import {physicalPortForSlot} from '../../physicalPorts.ts';
import {trayMatch} from '../DeviceTray';
import {FitModeSwitch} from './FitModeSwitch.tsx';
import './optics.css';

export type ModuleTile={kind:string;name:string;sub:string;speed:number;why:string;color:string;/** PON, WDM, coherent, breakout: listed after the everyday modules */niche:boolean};
/** Modules that fit at least one cage on the board: everyday ones first, slowest to fastest. */
export function boardModules(b:Board):ModuleTile[]{
 const seen=new Map<string,ModuleTile>(),done=new Set<string>();
 for(const d of b.devices)for(const p of ports(d)){const cage=cageOf(d,p);if(!cage)continue;
  const key=`${d.modelKey??d.reference??d.kind}|${physicalPortForSlot(d,p)?.connector}|${(physicalPortForSlot(d,p)?.opticalRates??[]).join()}`;if(done.has(key))continue;done.add(key);
  for(const k of opticsForPort(d,p)){if(k==='empty'||isCableEnd(k)||seen.has(k))continue;const ts=typesForKind(k).sort((x,y)=>x.speedG-y.speedG),sp=opticSpec(k) as {color?:number;label?:string}|undefined;
   const speeds=[...new Set(ts.map(t=>t.speedG))],reach=Math.max(0,...ts.flatMap(t=>Object.values(t.reach))),fibre=ts[0]?Object.keys(ts[0].reach).at(-1):undefined;
   seen.set(k,{kind:k,name:speeds.length>1?`${k} (${fibre==='OS2'?'single-mode':'multimode'})`:moduleName(k),speed:speeds[0]??0,niche:['pon','wdm','coherent','breakout','adapter'].includes(familyOf(k)),why:FAMILY_WHY[familyOf(k)].pick,color:'#'+(sp?.color??0x9ca3af).toString(16).padStart(6,'0'),
    sub:[speeds.length?`${speeds.join('/')}G`:'',reach?(speeds.length>1?'up to ':'')+metres(reach):''].filter(Boolean).join(' · ')});}}
 return [...seen.values()].sort((a,b)=>Number(a.niche)-Number(b.niche)||a.speed-b.speed||a.name.localeCompare(b.name));
}
export function ModuleTray({board,query,armed,tileProps,onLearn}:{board:Board;query:string;armed?:string|null;tileProps:(kind:string)=>HTMLAttributes<HTMLButtonElement>;onLearn:()=>void}){
 const all=useMemo(()=>boardModules(board),[board.devices]),shown=query?all.filter(m=>trayMatch(query,`${m.name} ${m.kind} ${m.sub}`)):all; // eslint-disable-line react-hooks/exhaustive-deps
 return <>
  <div className="tray-modules-head"><FitModeSwitch compact label="Fitting"/><button type="button" className="tray-learn" onClick={onLearn}>Learn about modules</button></div>
  {shown.map(m=><button key={m.kind} type="button" className={`palette-tile dtray-tile dtray-module${armed===m.kind?' armed':''}`} aria-pressed={armed===m.kind} aria-label={`Module ${m.name}`} title={`${m.name}: ${m.why}\nClick it, then click a cage. Or drag it onto one.`} {...tileProps(m.kind)}>
   <svg className="mod-glyph" viewBox="0 0 44 18" aria-hidden="true"><rect x="1" y="3" width="32" height="12" rx="1.5" fill={m.color} stroke="#475569"/><rect x="1" y="3" width="5" height="12" fill="#cbd5e1"/><path d="M34 5h5a3 3 0 0 1 3 3v2a3 3 0 0 1-3 3h-5" fill="none" stroke="#334155" strokeWidth="1.6"/></svg>
   <span className="tile-text"><strong>{m.name}</strong><small>{m.sub}</small></span></button>)}
  {!shown.length&&<span className="tray-empty">{all.length?'No matches':'Add a device with module ports first.'}</span>}
 </>;
}
