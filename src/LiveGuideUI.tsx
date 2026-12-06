import {hasFacilityPanel} from './dc/devicePower';
import {powerProfile} from './power';
import {useState} from 'react';
import {at,carrier,CABLE_TYPES,ports,type Board,type CableType,type Device} from './board';
import {deviceOnline,hasDualPsu,psuPair,psuBays} from './hardware';
import {deviceModelLabel} from './references';
import {portProfile} from './switching';
import {type GuideView,deviceChecklist,TRAY,type GuideAction,type GuideCommands,type Suggestion} from './liveGuide';

export function CableGlyph({type}:{type:CableType}){
 const col=({'cat6-ethernet':'#2f6fd6','cat6a-ethernet':'#5b4fd0','om4-lc-lc':'#12a5b8','os2-lc-lc':'#d9a400','sfp28-dac':'#3d434a','mpo12-om4':'#7c3aa8','mpo12-os2':'#c9a000','qsfp28-aoc':'#e07a1f'} as Record<string,string>)[type]??'#3d434a';
 const lc=/lc-lc|mpo|aoc/.test(type),dac=/dac/.test(type);
 return <svg viewBox="0 0 44 18" className="cable-glyph" aria-hidden="true">
  <path d="M8 9 C 16 2, 28 16, 36 9" fill="none" stroke={col} strokeWidth={dac?3.6:2.6} strokeLinecap="round"/>
  {lc?<><rect x="1" y="5" width="7" height="8" rx="1.5" fill={col}/><rect x="36" y="5" width="7" height="8" rx="1.5" fill={col}/><rect x="2.5" y="7" width="4" height="1.4" fill="#fff"/><rect x="37.5" y="7" width="4" height="1.4" fill="#fff"/></>
  :dac?<><rect x="0" y="5.5" width="9" height="7" rx="1" fill="#b8c0c6" stroke="#5b646a" strokeWidth=".8"/><rect x="35" y="5.5" width="9" height="7" rx="1" fill="#b8c0c6" stroke="#5b646a" strokeWidth=".8"/></>
  :<><rect x="1" y="5" width="7.5" height="8" rx="1" fill="#e9eef1" stroke={col} strokeWidth="1.2"/><rect x="35.5" y="5" width="7.5" height="8" rx="1" fill="#e9eef1" stroke={col} strokeWidth="1.2"/><rect x="2.6" y="10" width="4.2" height="1.6" fill={col}/><rect x="37.1" y="10" width="4.2" height="1.6" fill={col}/></>}
 </svg>;
}
const TRAY_SUB:Record<string,string>={'cat6-ethernet':'RJ-45 ↔ RJ-45','cat6a-ethernet':'RJ-45 ↔ RJ-45','sfp28-dac':'SFP28 ↔ SFP28 · copper twinax','om4-lc-lc':'LC duplex · SR multimode','os2-lc-lc':'LC duplex · LR/CWDM4/FR4 single-mode'};
export const trayItems=TRAY.map(t=>({type:t,label:CABLE_TYPES[t].label,sub:TRAY_SUB[t]??(CABLE_TYPES[t] as {short?:string;label:string}).short??CABLE_TYPES[t].label}));

export function CommandBlock({cmds,onRun}:{cmds:GuideCommands;onRun:(c:GuideCommands)=>void}){
 return <div className="guide-cmds">
  <pre aria-label="Suggested commands">{cmds.lines.join('\n')}</pre>
  <div className="guide-cmd-row"><button className="primary" onClick={()=>onRun(cmds)}>Run in CLI</button><button onClick={()=>{void navigator.clipboard?.writeText(cmds.lines.join('\n'));}}>Copy</button></div>
 </div>;
}

/** Floating, non-blocking live guide for 2D and 3D. Collapses to a pill. */
export function GuidePanel({s,armed,onAction,onRun,onCancelCable}:{s:Suggestion;armed?:string;onAction:(a:GuideAction)=>void;onRun:(c:GuideCommands)=>void;onCancelCable:()=>void}){
 const [open,setOpen]=useState(true),[cmds,setCmds]=useState(false);
 if(!open)return <button className={`guide-pill tone-${s.tone}`} onClick={()=>setOpen(true)} aria-label="Open live guide"><span className="guide-dot"/>Guide · {s.title}</button>;
 return <section className={`live-guide tone-${s.tone}`} aria-label="Live guide" aria-live="polite" onPointerDown={e=>e.stopPropagation()}>
  <header><span className="guide-dot"/><strong>{armed??s.title}</strong><button className="guide-min" aria-label="Minimize live guide" onClick={()=>setOpen(false)}>–</button></header>
  {armed?<><p>Click or drop on a highlighted port to finish. Ports that can't take this cable are dimmed; the right optic is seated for you.</p><div className="guide-actions"><button onClick={onCancelCable}>Cancel cable (Esc)</button></div></>:<>
   <p>{s.body}</p>
   {s.actions.length>0&&<div className="guide-actions">{s.actions.map((a,i)=><button key={i} className={i===0?'primary':''} onClick={()=>onAction(a)}>{a.label}</button>)}</div>}
   {s.commands&&<details className="guide-cmd-toggle" open={cmds} onToggle={e=>setCmds((e.target as HTMLDetailsElement).open)}><summary>Suggested commands ({s.commands.lines.length})</summary><CommandBlock cmds={s.commands} onRun={onRun}/></details>}
  </>}
 </section>;
}

/** Read-only hover card: status at a glance, never takes focus or pointer events. */
export function DeviceSummary({board,device,x,y,below,advice,view}:{board:Board;device:Device;x:number;y:number;below?:boolean;advice?:string;view?:GuideView}){
 const d=device,att=board.cables.filter(c=>c.a.device===d.id||c.b.device===d.id),up=att.filter(c=>carrier(board,c)).length;
 const issues=deviceChecklist(board,d,view).filter(i=>!i.done);
 const vlans=d.kind==='switch'?[...new Set(ports(d).filter(p=>att.some(c=>(c.a.device===d.id&&c.a.port===p)||(c.b.device===d.id&&c.b.port===p))).map(p=>{const pr=portProfile(d,p);return pr.mode==='access'?`v${pr.vlan}`:`trunk ${pr.allowed.join(',')}`;}))]:[`VLAN ${d.vlan}`];
 return <div className={`hover-summary${below?' below':''}`} style={{left:x,top:y}} role="tooltip">
  <div className="hs-head"><span className={`hs-dot ${d.kind==='patch'?'passive':deviceOnline(d)?'on':'off'}`}/><strong>{d.name}</strong></div>
  <div className="hs-model">{deviceModelLabel(d)}</div>
  <dl>
   <div><dt>Status</dt><dd>{d.kind==='patch'?'Passive':deviceOnline(d)?'Online':d.power?'No PSU':'Powered off'}{psuBays(d).length>=2?` · PSU ${psuBays(d).filter(b=>b.ok).length}/${psuBays(d).length}`:powerProfile(d).feed==='busbar'?' · busbar-fed':''}</dd></div>
   <div><dt>Links</dt><dd>{att.length?`${up}/${att.length} up`:'None'}</dd></div>
   {d.kind!=='patch'&&d.kind!=='power'&&!hasFacilityPanel(d)&&<div><dt>VLANs</dt><dd>{vlans.length?vlans.join(' · '):'—'}</dd></div>}
  </dl>
  <div className={`hs-issues ${issues.length||advice?'warn':'ok'}`}>{issues.length?`${issues.length} to set up: ${issues[0].label.toLowerCase()}`:advice?`Suggested: ${advice}`:'Ready'}</div>
  <div className="hs-hint">Click to configure · drag to move</div>
 </div>;
}

/** Setup checklist shown at the top of the inspector when a device is clicked. */
export function SetupChecklist({board,device,onAction,onRun,commands,view}:{board:Board;device:Device;onAction:(a:GuideAction)=>void;onRun:(c:GuideCommands)=>void;commands?:GuideCommands;view?:GuideView}){
 const items=deviceChecklist(board,device,view),done=items.filter(i=>i.done).length;
 return <section className="setup-list" aria-label="Setup checklist">
  <header><strong>Set up {device.name}</strong><span className="setup-progress"><span style={{width:`${Math.round(done/Math.max(1,items.length)*100)}%`}}/></span><small>{done}/{items.length}</small></header>
  <ol>{items.map((it,i)=><li key={i} className={it.done?'done':''}><span className="setup-tick" aria-hidden="true">{it.done?'✓':i+1}</span><div><strong>{it.label}</strong><small>{it.detail}</small>{!it.done&&it.action&&<button onClick={()=>onAction(it.action!)}>{it.action.label}</button>}</div></li>)}</ol>
  {commands&&<details className="guide-cmd-toggle"><summary>Suggested commands</summary><CommandBlock cmds={commands} onRun={onRun}/></details>}
 </section>;
}
export {at};
