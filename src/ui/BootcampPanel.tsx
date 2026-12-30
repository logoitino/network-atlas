import {useMemo,useState} from 'react';
import type {Board,Device} from '../board.ts';
import {bootcampTrack} from '../bootcamp/tracks.ts';
import {
 applyBootcampDevice,
 applyBootcampModule,
 bootcampAdvanceModule,
 bootcampCommandDevices,
 bootcampJumpTo,
 bootcampModuleTasks,
 isBootcampModuleDone,
 runBootcampVerifies,
} from '../bootcamp/engine.ts';
import type {BootcampTrackId,BootcampVerifyResult} from '../bootcamp/types.ts';
import {DeviceCommandsView} from './DeviceCommandsView.tsx';
import './bootcamp.css';

type Tab='build'|'commands'|'verify';

type Props={
 board:Board;
 folded:boolean;
 onFold:(f:boolean)=>void;
 onBoard:(b:Board,msg:string)=>void;
 onOpenLobby:()=>void;
 onClose:()=>void;
 onOpenCli?:(deviceId:string)=>void;
 onLoadIntoPaste?:(deviceId:string,sourceId?:string,script?:string,targetRef?:Device)=>void;
 onRunLines?:(deviceId:string,lines:string[])=>void;
};

/** Right-docked Live Bootcamp Instructor Panel (v80):
    Guides the learner module-by-module across one persistent rack with live CLI checks,
    Load & tweak onto twin switches/routers, brand-native explained Commands, and live Verify failover tests. */
export function BootcampPanel({board,folded,onFold,onBoard,onOpenLobby,onClose,onOpenCli,onLoadIntoPaste,onRunLines}:Props){
 const bc=board.bootcamp;
 const spec=bc?bootcampTrack(bc.trackId):undefined;
 const [tab,setTab]=useState<Tab>('build');
 const [cmdFocus,setCmdFocus]=useState<string|undefined>();
 const [verifyOut,setVerifyOut]=useState<{sig:string;results:BootcampVerifyResult[]}|null>(null);

 if(!bc||!spec)return null;
 const idx=Math.max(0,Math.min(spec.modules.length-1,bc.moduleIdx));
 const mod=spec.modules[idx];
 const trackId:BootcampTrackId=spec.id;

 // Memoize on device config signature (excluding x/y positions!) so dragging devices on the map never re-runs all modules' checks
 const cfgSig=useMemo(()=>board.devices.map(d=>`${d.id}:${d.name}:${d.power}:${d.disabled.join(',')}:${JSON.stringify(d.portProfiles)}:${JSON.stringify(d.net)}`).join('|'),[board.devices]);
 const tasks=useMemo(()=>bootcampModuleTasks(trackId,idx,board),[trackId,idx,cfgSig]); // eslint-disable-line react-hooks/exhaustive-deps
 const doneTasks=tasks.filter(t=>t.done).length;
 const modDoneFlags=useMemo(()=>spec.modules.map((_,i)=>isBootcampModuleDone(trackId,i,board)),[spec,trackId,cfgSig]); // eslint-disable-line react-hooks/exhaustive-deps
 const cmdDevices=useMemo(()=>tab==='commands'?bootcampCommandDevices(trackId,idx,board):[],[tab,trackId,idx,cfgSig]); // eslint-disable-line react-hooks/exhaustive-deps
 const sig=`${trackId}:${idx}:${cfgSig}`;
 const liveVerifies=useMemo(()=>tab==='verify'?runBootcampVerifies(trackId,idx,board):verifyOut?.sig===sig?verifyOut.results:[],[tab,trackId,idx,verifyOut,sig]); // eslint-disable-line react-hooks/exhaustive-deps

 if(folded){
  return <aside className="bc-panel is-folded" aria-label={spec.title}>
   <button type="button" className="bc-unfold" onClick={()=>onFold(false)}>
    {spec.brandLabel} {spec.certCode} · Module {idx+1}/{spec.modules.length} ({doneTasks}/{tasks.length})
   </button>
  </aside>;
 }

 const goModule=(nextIdx:number)=>{
  setTab('build');
  onBoard(bootcampAdvanceModule(board,trackId,nextIdx),`${spec.certCode}: moved to ${spec.modules[nextIdx].title}.`);
 };

 const jumpWithBaseline=(targetIdx:number)=>{
  setTab('build');
  onBoard(bootcampJumpTo(trackId,targetIdx),targetIdx===0?`${spec.title}: reset to blank rack (Module 1).`:`${spec.title}: loaded baseline Modules 1–${targetIdx} — ready for ${spec.modules[targetIdx].title}.`);
 };

 return <aside className="bc-panel" aria-label={spec.title}>
  <header className="bc-panel-head">
   <div>
    <span className="bc-kicker">{spec.brandLabel} · {spec.certCode} · {spec.osLabel}</span>
    <h3>{mod.title}</h3>
   </div>
   <div className="bc-head-acts">
    <button type="button" className="bc-icon" title="Switch brand or certification bootcamp" aria-label="Switch bootcamp brand" onClick={onOpenLobby}>⇄</button>
    <button type="button" className="bc-icon" title="Fold bootcamp panel" aria-label="Fold bootcamp panel" onClick={()=>onFold(true)}>—</button>
    <button type="button" className="bc-icon" title="Close bootcamp panel" aria-label="Close bootcamp panel" onClick={onClose}>×</button>
   </div>
  </header>

  <nav className="bc-stepper" aria-label="Bootcamp modules">
   {spec.modules.map((m,i)=><button key={m.id} type="button" className={`bc-step-pill${modDoneFlags[i]?' done':''}`} aria-current={i===idx?'step':undefined} title={m.title} onClick={()=>goModule(i)}>
    {modDoneFlags[i]?'✓ ':''}{i+1}
   </button>)}
  </nav>

  <div className="bc-tabs" role="tablist" aria-label="Bootcamp views">
   <button type="button" role="tab" aria-selected={tab==='build'} onClick={()=>setTab('build')}>Learn &amp; Build</button>
   <button type="button" role="tab" aria-selected={tab==='commands'} onClick={()=>setTab('commands')}>Commands</button>
   <button type="button" role="tab" aria-selected={tab==='verify'} onClick={()=>setTab('verify')}>Verify{mod.verifies.length?` (${mod.verifies.length})`:''}</button>
  </div>

  <div className="bc-body">
   {tab==='build'&&<>
    <section className="bc-concept">
     <h4>{mod.domain}</h4>
     <p>{mod.concept}</p>
     <p className="bc-why"><strong>Why:</strong> {mod.why}</p>
     <ul className="bc-facts">{mod.keyFacts.map(f=><li key={f}>{f}</li>)}</ul>
    </section>

    <div className="bc-tasks-head">
     <strong>Devices for Module {idx+1} ({doneTasks}/{tasks.length})</strong>
     <span className="bc-muted">Type #1 by hand, Load &amp; tweak onto #2</span>
    </div>

    <ul className="bc-task-list">
     {tasks.map(t=>{
      const canClone=Boolean(t.cloneFromId&&board.devices.some(d=>d.id===t.cloneFromId));
      return <li key={t.deviceId} className={`bc-task${t.done?' done':''}`}>
       <div className="bc-task-top">
        <strong>{t.done?'✓ ':''}{t.title}</strong>
        <span className={`bc-badge ${t.mode}`}>{t.mode==='clone'?'Load & tweak':'By hand'}</span>
       </div>
       <p className="bc-task-say">{t.say}</p>
       <ul className="bc-checks">{t.checks.map(c=><li key={c.label} className={c.ok?'ok':''}>{c.ok?'✓':'○'} {c.label}</li>)}</ul>
       <div className="bc-task-acts">
        {t.mode==='clone'&&canClone&&onLoadIntoPaste&&<button type="button" className="bc-btn primary" onClick={()=>onLoadIntoPaste(t.deviceId,t.cloneFromId,undefined,t.target)}>Load &amp; tweak from {t.cloneFromName}</button>}
        {onOpenCli&&<button type="button" className={`bc-btn${t.mode==='by-hand'||!canClone?' primary':''}`} onClick={()=>onOpenCli(t.deviceId)}>Open {t.deviceName} CLI</button>}
        <button type="button" className="bc-btn" onClick={()=>{setCmdFocus(t.deviceId);setTab('commands');}}>Commands</button>
        {!t.done&&<button type="button" className="bc-link" onClick={()=>onBoard(applyBootcampDevice(trackId,idx,board,t.deviceId),`${t.deviceName}: applied Module ${idx+1} config.`)}>Apply device</button>}
       </div>
      </li>;
     })}
    </ul>

    <div className="bc-foot">
     {idx+1<spec.modules.length
      ?<button type="button" className="bc-btn primary" onClick={()=>goModule(idx+1)}>Next: Module {idx+2}</button>
      :<button type="button" className="bc-btn primary" onClick={()=>setTab('verify')}>Final verification</button>}
     {doneTasks<tasks.length&&<button type="button" className="bc-btn" onClick={()=>onBoard(applyBootcampModule(trackId,idx,board),`${spec.certCode}: applied Module ${idx+1} config to all focus devices.`)}>Apply module</button>}
     {idx>0&&<button type="button" className="bc-link" title={`Pre-configure Modules 1–${idx} cleanly so you can practice Module ${idx+1} from scratch`} onClick={()=>jumpWithBaseline(idx)}>Load baseline 1–{idx}</button>}
    </div>
   </>}

   {tab==='commands'&&<DeviceCommandsView devices={cmdDevices} focusDeviceId={cmdFocus} onOpenCli={onOpenCli} onLoadIntoPaste={onLoadIntoPaste} onRunLines={onRunLines}/>}

   {tab==='verify'&&<>
    {mod.verifies.length===0
     ?<p className="bc-muted">This module is verified directly by the per-device checks under <strong>Learn &amp; Build</strong> ({doneTasks}/{tasks.length} complete). End-to-end ping &amp; failover tests start in Module 3 (Trunks).</p>
     :<>
      <div className="bc-tasks-head">
       <strong>Live end-to-end tests ({liveVerifies.filter(v=>v.ok).length}/{mod.verifies.length})</strong>
       <button type="button" className="bc-btn" onClick={()=>setVerifyOut({sig,results:runBootcampVerifies(trackId,idx,board)})}>Re-run tests</button>
      </div>
      <ul className="bc-verify-list">
       {liveVerifies.map(r=><li key={r.id} className={`bc-verify-card ${r.ok?'ok':'fail'}`}>
        <strong>{r.ok?'✓':'✕'} {r.label}</strong>
        <p>{r.detail}</p>
       </li>)}
      </ul>
     </>}
   </>}
  </div>
 </aside>;
}
