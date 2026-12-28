import {hasFacilityPanel} from './dc/devicePower';
import {CopyButton} from './ui/CopyButton';
import {powerProfile} from './power';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {at,carrier,CABLE_TYPES,ports,type Board,type CableType,type Device} from './board';
import {deviceOnline,hasDualPsu,psuPair,psuBays} from './hardware';
import {deviceModelLabel} from './references';
import {portProfile} from './switching';
import {type GuideView,deviceChecklist,TRAY,type GuideAction,type GuideCommands,type Suggestion} from './liveGuide';

export function CableGlyph({type}:{type:CableType}){
 const col=({'cat6-ethernet':'#2f6fd6','cat6a-ethernet':'#5b4fd0','om4-lc-lc':'#12a5b8','os2-lc-lc':'#d9a400','sfp28-dac':'#3d434a','mpo12-om4':'#7c3aa8','mpo12-om4-apc':'#7c3aa8','mpo12-os2':'#c9a000','qsfp28-aoc':'#e07a1f'} as Record<string,string>)[type]??'#3d434a';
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
  <div className="guide-cmd-row"><button className="primary" onClick={()=>onRun(cmds)}>Run in CLI</button><CopyButton text={cmds.lines.join('\n')} label="Commands to copy"/></div>
 </div>;
}

/** Floating, non-blocking live guide for 2D and 3D. Collapses to a pill. */
export function GuidePanel({s,armed,onAction,onRun,onCancelCable,tight=false,phoneBar=false,wanted,onMoved}:{/** a phone shows a device's toolbar: a card the learner opens stands above it */phoneBar?:boolean;/** the learner opened the card from its pill; kept by the builder, so it holds when the card comes and goes with the selection */wanted:{current:boolean};onMoved?:()=>void;/** the bottom panel is open, or a phone shows a device's toolbar, so there is little map: a card that cannot help covering a device waits as its pill */tight?:boolean;s:Suggestion;armed?:string;onAction:(a:GuideAction)=>void;onRun:(c:GuideCommands)=>void;onCancelCable:()=>void}){
 const [open,setOpen]=useState(true),[cmds,setCmds]=useState(false);
 // v37 DC-7: drag the card by its header to uncover what it sits on (racks, the 3D canvas); double-click the header to put it back
 const [off,setOff]=useState<{x:number;y:number}|null>(null),dragG=useRef<{sx:number;sy:number;ox:number;oy:number;id:number}|null>(null);
 const onHeadDown=(e:React.PointerEvent<HTMLElement>)=>{if((e.target as HTMLElement).closest('button'))return;dragG.current={sx:e.clientX,sy:e.clientY,ox:off?.x??0,oy:off?.y??0,id:e.pointerId};(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);};
 const onHeadMove=(e:React.PointerEvent<HTMLElement>)=>{const g=dragG.current;if(!g||g.id!==e.pointerId)return;const host=(e.currentTarget as HTMLElement).closest('.live-guide')?.parentElement?.getBoundingClientRect(),card=(e.currentTarget as HTMLElement).closest('.live-guide')?.getBoundingClientRect();
  let x=g.ox+e.clientX-g.sx,y=g.oy+e.clientY-g.sy;if(host&&card){const bx=card.left-(off?.x??0),by=card.top-(off?.y??0);x=Math.max(host.left-bx+4,Math.min(host.right-bx-card.width-4,x));y=Math.max(host.top-by+4,Math.min(host.bottom-by-card.height-4,y));}setOff({x,y});};
 const onHeadUp=(e:React.PointerEvent<HTMLElement>)=>{if(dragG.current?.id===e.pointerId)dragG.current=null;};
 // v37 N10: the card picks the corner that covers the fewest devices (bottom-right, bottom-left, top-right), unless dragged
 const card=useRef<HTMLElement>(null),[corner,setCorner]=useState<'br'|'bl'|'tr'>('br'),[inTheWay,setInTheWay]=useState(false),[pastRail,setPastRail]=useState(false);
 useEffect(()=>{if(!tight){setInTheWay(false);wanted.current=false;}},[tight]);
 const overBar=phoneBar&&wanted.current&&open&&!inTheWay;
 useEffect(()=>{onMoved?.();},[overBar]); // eslint-disable-line react-hooks/exhaustive-deps
 useLayoutEffect(()=>{const el=card.current;if(!el||off)return;const host=el.parentElement?.getBoundingClientRect(),r=el.getBoundingClientRect();if(!host)return;
  const cs=getComputedStyle(el),ml=parseFloat(cs.marginLeft)||0,mr=parseFloat(cs.marginRight)||0,room=host.width-ml-mr;
  /* bottom left on a low window: the tool rail reaches down beside the card, which then starts past it */
  const rail=document.querySelector('main.builder .tool-rail')?.getBoundingClientRect(),low=Boolean(rail&&rail.height>rail.width&&rail.left<host.left+ml+40&&rail.bottom>host.bottom-50-r.height),rw=low?Math.round(rail!.right-host.left-ml):0;if(low!==pastRail)setPastRail(low);
  /* a docked device tray pushes the card in by its width */
  /* a 3D stage: its gear is not in the page to measure. Bottom left, clear of the view cube and of the sockets that face the camera */
  if([...document.querySelectorAll('.scene canvas')].some(c=>c.getBoundingClientRect().width>=room*.9)){if(corner!=='bl')setCorner('bl');return;}
  const devs=[...document.querySelectorAll('svg.builder-diagram [data-device] > [role=button], canvas')].map(x=>x.getBoundingClientRect()).filter(b=>b.width>0&&b.width<room*.9);
    const at=(c:'br'|'bl'|'tr')=>{const x0=c==='bl'?host.left+12+ml+rw:host.right-12-mr-r.width,y0=c==='tr'?host.top+60:host.bottom-50-r.height;return devs.reduce((a,b)=>a+Math.max(0,Math.min(x0+r.width,b.right)-Math.max(x0,b.left))*Math.max(0,Math.min(y0+r.height,b.bottom)-Math.max(y0,b.top)),0);};
  /* a phone pins the card at the bottom whatever the corner: what counts is where it is */
  if(host.width<=600){if(tight&&!wanted.current&&devs.some(b=>Math.min(r.right,b.right)-Math.max(r.left,b.left)>1&&Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top)>1))setInTheWay(true);return;}
  const cur=at(corner);if(cur<1)return;const best=(['br','bl','tr'] as const).map(c=>[c,at(c)] as const).sort((a,b)=>a[1]-b[1])[0];if(best[1]<cur*.6)setCorner(best[0]);else if(tight&&!wanted.current)setInTheWay(true);});
 if(!open||inTheWay)return <button className={`guide-pill tone-${s.tone}`} onClick={()=>{setOpen(true);setInTheWay(false);wanted.current=true;}} aria-label="Open live guide"><span className="guide-dot"/>Guide<span className="guide-pill-t"> · {s.title}</span></button>;
 return <section ref={card} className={`live-guide tone-${s.tone} at-${corner}${pastRail?' past-rail':''}${overBar?' over-bar':''}`} aria-label="Live guide" aria-live="polite" style={off?{transform:`translate(${off.x}px,${off.y}px)`}:undefined} onPointerDown={e=>e.stopPropagation()}>
  <header className="guide-drag" title="Drag to move · double-click to dock" onPointerDown={onHeadDown} onPointerMove={onHeadMove} onPointerUp={onHeadUp} onPointerCancel={onHeadUp} onDoubleClick={()=>setOff(null)}><span className="guide-dot"/><strong>{armed??s.title}</strong><button className="guide-min" aria-label="Minimize live guide" onClick={()=>setOpen(false)}>–</button></header>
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
