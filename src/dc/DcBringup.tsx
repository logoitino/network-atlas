/* Bring-up mode side panel: ordered commissioning stages with live checks, blockers ("why it matters"), one-click
   fixes, simulated commissioning tests with pass/fail criteria and results, and the handover export. */
import {useMemo,useState} from 'react';
import type {Board} from '../board.ts';
import {applyBringupFix,bringup,runBringupTest,type BringupCheck,type BringupStage} from './bringup.ts';
import {dcSite} from './model.ts';
import {dcSummary} from './summary.ts';

type Change=(b:Board,msg:string)=>void;
const ICON={done:'✓',active:'●',locked:'🔒'} as const;
export function BringupPanel({board,siteId,onChange,onOpenGuide}:{board:Board;siteId:string;onChange:Change;onOpenGuide?:()=>void}){
 const br=useMemo(()=>bringup(board,siteId),[board,siteId]),[open,setOpen]=useState<string|undefined>();
 const cur=open??br.next?.id??br.stages.at(-1)?.id;
 const exportSummary=(fmt:'markdown'|'html')=>{const txt=dcSummary(board,siteId,{format:fmt}),blob=new Blob([txt],{type:fmt==='html'?'text/html':'text/markdown'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`${(dcSite(board,siteId)?.name??'dc').replace(/\s+/g,'-')}-handover.${fmt==='html'?'html':'md'}`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);};
 const act=(c:BringupCheck)=>{if(c.action?.id==='open-guide')onOpenGuide?.();if(c.action?.id==='export-summary')exportSummary('html');};
 return <aside className="dc-side dcb">
  <div className="dcb-head">
   <div className="dcb-ring" style={{background:`conic-gradient(${br.live?'#16a34a':'#1f5fbf'} ${br.pct*3.6}deg,#e8edf2 0)`}}><span>{br.pct}%</span></div>
   <div><b>{br.live?'Data center is live':`Stage ${br.next?.n??'—'} of ${br.stages.length}: ${br.next?.title??''}`}</b><small>{br.done} of {br.total} checks pass · checks re-run automatically; test results go stale when the design changes</small></div>
  </div>
  <div className="dc-dash dcb-list">
   {br.stages.map(s=><StageCard key={s.id} s={s} gate={br.next?.n??s.n-1} open={s.id===cur} toggle={()=>setOpen(s.id===cur?'__none':s.id)}
    run={id=>{const r=runBringupTest(board,siteId,id);onChange(r.board,`${r.pass?'PASS':'FAIL'} · ${r.details[0]??''}`);}}
    fix={id=>{const r=applyBringupFix(board,siteId,id);if(r.msg)onChange(r.board,r.msg);}} act={act}/>)}
   {br.live&&<div className="dcb-live"><b>✓ Commissioning complete</b><p>All stages passed with current test records. Export the handover package for operations.</p><div className="dcp-row"><button onClick={()=>exportSummary('html')}>Export HTML</button><button onClick={()=>exportSummary('markdown')}>Export Markdown</button></div></div>}
  </div>
 </aside>;
}
function StageCard({s,gate,open,toggle,run,fix,act}:{s:BringupStage;gate:number;open:boolean;toggle:()=>void;run:(id:string)=>void;fix:(id:string)=>void;act:(c:BringupCheck)=>void}){
 return <section className={`dcb-stage st-${s.status}${open?' open':''}`}>
  <button className="dcb-stage-h" onClick={toggle}><span className="dcb-n">{s.status==='done'?ICON.done:s.n}</span><span className="dcb-t">{s.title}</span>{s.status==='locked'?<span className="dcb-c dcb-c-locked" title={`Pre-checks: ${s.done} of ${s.total} already pass; the stage counts once stage ${gate} is done`}>Locked — finish stage {gate} first</span>:<span className="dcb-c">{s.done}/{s.total}</span>}{s.status==='locked'&&<span className="dcb-lock" title="Finish the previous stage first">{ICON.locked}</span>}</button>
  {open&&<div className="dcb-body"><p className="dcb-goal">{s.goal}</p>
   {s.status==='locked'&&<p className="dcb-note">Locked until stage {gate} passes. You can still review and pre-fix these checks: {s.done} of {s.total} already pass.</p>}
   <ul className="dcb-checks">{s.checks.map(c=><li key={c.id} className={c.ok?'ok':c.optional?'opt':'bad'}>
    <div className="dcb-row"><span className="dcb-i">{c.ok?'✓':c.optional?'○':'✖'}</span><span className="dcb-l">{c.label}{c.optional&&<em> (advisory)</em>}</span>
     {c.test&&<button className="dcb-run" disabled={s.status==='locked'} onClick={()=>run(c.test!.id)}>{c.test.ran?(c.test.stale?'Re-run':'Run again'):'Run test'}</button>}
     {!c.ok&&c.fix&&<button className="dcb-fix" onClick={()=>fix(c.fix!.id)}>{c.fix.label}</button>}
     {c.action&&(!c.ok||c.action.id==='export-summary')&&<button className="dcb-fix" onClick={()=>act(c)}>{c.action.label}</button>}</div>
    {!c.ok&&!c.optional&&<p className="dcb-why"><b>Why it matters:</b> {c.why}</p>}
    {c.detail&&<p className="dcb-detail">{c.detail}</p>}
    {c.test&&<div className="dcb-test"><small><b>Pass criteria:</b> {c.test.criteria}</small>{c.test.ran&&<ul className={`dcb-res${c.test.stale?' stale':''}`}>{c.test.details?.map((d,i)=><li key={i} className={d.startsWith('✖')?'bad':d.startsWith('✓')?'ok':''}>{d}</li>)}<li className="dcb-at">{c.test.pass?'PASS':'FAIL'} · {new Date(c.test.at!).toLocaleString()}{c.test.stale?' · stale':''}</li></ul>}</div>}
   </li>)}</ul></div>}
 </section>;
}
