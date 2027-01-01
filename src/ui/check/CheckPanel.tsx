/* v41 Check my setup (free builds): learn's guided-fix walk (src/learn/guidedFix.ts) over the engine's diagnosis, placed
   as a docked panel (or inside the guide panel). Lists every expectation — the learner's own ("I expect…", board.goals)
   first, then the inferred ones — failing first, with the first cause highlighted; Show me rings it and draws the path
   (failing hop red); Type it / Do it for me / Re-check; "Blocked on purpose?" answers; and learn's success card. */
import {rankWalk,isOobCable,explainedBy} from './rank';
import {rootCauses} from '../../net/mission';
import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import type {Board} from '../../board';
import type {NetRuntime} from '../../net/types';
import {expectations,startFixWalk,recheckFixWalk,fixWalkSuccess,renderFix,faultWhy,layerNum,GOAL_KINDS,goalFromForm,goalLabel,intendedBlock,notIntended,type FixWalk,type Goal,type Fault,type Diagnosis} from '../../learn/guidedFix';
import './check.css';

type Level='beginner'|'intermediate'|'expert';
export type CheckHost={onShow:(d:Diagnosis,f?:Fault)=>void;onClearShow:()=>void;onTypeIt:(device:string,lines:string[])=>void;onDoIt:(b:Board,msg:string)=>void;onGoals:(g:{goal:Goal;label:string}[]|undefined)=>void};
type Own={goal:Goal;label:string};

export function CheckPanel({board,rt,level,host,compact,onClose,runToken,tab='setup',onTab,health,healthCount,unfold}:{/** bump: someone asked for the health again */unfold?:number;/** v85: the health check is this panel's second tab */tab?:'setup'|'health';onTab?:(t:'setup'|'health')=>void;health?:ReactNode;healthCount?:number;board:Board;rt?:NetRuntime;level:Level;host:CheckHost;compact?:boolean;onClose?:()=>void;/** bump to re-run (keyboard / toolbar) */runToken?:number}){
 const lv=level==='intermediate'?'expert':level; // learn's explanations come in two depths
 /* v41 QA: on a phone the panel is a bottom sheet that opens in "peek" — the score and the first cause — and expands on tap */
 const phone=typeof window!=='undefined'&&window.matchMedia?.('(max-width: 600px)').matches&&!compact;
 const [peek,setPeek]=useState(phone&&tab!=='health');
 useEffect(()=>{if(tab==='health')setPeek(false);},[tab,unfold]); /* asked for the health: show it, not the folded strip */
 const [walk,setWalk]=useState<FixWalk|null>(null),[open,setOpen]=useState<number|undefined>(undefined),[builder,setBuilder]=useState(false),[need,setNeed]=useState<false|'recheck'|'restart'>(false);
 /* v45 QA P1-3/P1-4: the first cause is the protocol fault that explains the rest, never an unused OOB cable (rank.ts) — and, once the
    engine's root causes are in (computed when the browser is idle), its order */
 const prefer=useRef<string[]>([]);
 const refine=(w:FixWalk)=>{const go=()=>{try{const rc=rootCauses(board,rt,{verify:3}).map(x=>x.id);prefer.current=rc;setWalk(cur=>cur===w?rankWalk(w,rc):cur);}catch{/* keep the heuristic */}};
  const ric=(window as unknown as {requestIdleCallback?:(f:()=>void,o?:{timeout:number})=>number}).requestIdleCallback;if(ric)ric(go,{timeout:1500});else window.setTimeout(go,60);};
 const take=(w0:FixWalk)=>{const w=rankWalk(w0,prefer.current);setWalk(w);setOpen(w.current?.goalIdx);refine(w);};
 const run=()=>{try{prefer.current=[];take(startFixWalk(board,expectations(board).map(x=>({goal:x.goal,label:x.label,mine:x.mine})),rt));}catch(e){console.error(e);}};
 useEffect(()=>{run();},[runToken]); // eslint-disable-line react-hooks/exhaustive-deps
 // after a fix (or a goal change) the board changes: re-check against the new board
 useEffect(()=>{if(!need||!walk)return;const how=need;setNeed(false);if(how==='restart'){run();return;}take(recheckFixWalk(walk,board,rt));},[board,need]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>()=>host.onClearShow(),[]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{const c=walk?.current;if(c)host.onShow(walk!.results[c.goalIdx],c.fault);else host.onClearShow();},[walk]); // eslint-disable-line react-hooks/exhaustive-deps -- draw the current failing path as results arrive
 const own=(board.goals??[]) as unknown as Own[];
 const res=walk?.results??[],failing=res.filter(r=>!r.ok&&!r.blockedOnPurpose),held=res.map((r,i)=>({r,i})).filter(x=>x.r.blockedOnPurpose),done=walk?fixWalkSuccess(walk):undefined;
 const setGoals=(g:Own[]|undefined)=>{host.onGoals(g);setNeed('restart');}; /* the learner's expectations changed: start the walk over with them */
 const cur=walk?.current?walk.results[walk.current.goalIdx]:undefined;
 return <section className={`check-panel${compact?' compact':''}${phone?' sheet':''}${phone&&peek?' peek':''}`} aria-label="Check my setup">
  {phone&&<button type="button" className="ck-handle" aria-label={peek?'Expand Check my setup':'Shrink Check my setup'} aria-expanded={!peek} onClick={()=>setPeek(v=>!v)}><i/></button>}
  <header className="ck-head"><strong>Check my setup</strong>
   {walk&&<span className={`ck-score ${failing.length?'bad':'ok'}`}>{failing.length?`${failing.length} of ${res.length} failing`:`${res.length-held.length} of ${res.length} working`}</span>}
   <span className="ck-spacer"/>
   {!(health&&tab==='health')&&<button type="button" onClick={()=>{if(walk){const w=recheckFixWalk(walk,board,rt);setWalk(w);setOpen(w.current?.goalIdx);}else run();}} aria-label="Re-check everything">Re-check</button>}
   {onClose&&<button type="button" className="ck-x" aria-label="Close Check" onClick={onClose}>×</button>}</header>
  {health&&onTab&&<div className="ck-tabs" role="tablist" aria-label="Check my setup"><button type="button" role="tab" aria-selected={tab==='setup'} onClick={()=>onTab('setup')}>What works</button><button type="button" role="tab" aria-selected={tab==='health'} onClick={()=>{setPeek(false);onTab('health');}}>Health{healthCount?` (${healthCount})`:''}</button></div>}
  {health&&tab==='health'?<div className="ck-health" role="tabpanel" aria-label="Health">{health}</div>:<>
  {phone&&peek&&<button type="button" className="ck-peek" onClick={()=>setPeek(false)}>{cur?<><span className="ck-first">First cause</span><b>{cur.faults[0]?.title??cur.label}</b><small>{cur.label} · tap for the fix</small></>:walk?<b>{failing.length?`${failing.length} failing`:'Everything you expect works'}</b>:<b>Checking…</b>}</button>}
  <p className="ck-sub">{own.length?`Checking your ${own.length} expectation${own.length===1?'':'s'}, then what this network is usually expected to do.`:'Checking what this network is usually expected to do.'} <button type="button" className="ck-link" aria-expanded={builder} onClick={()=>setBuilder(b=>!b)}>{builder?'Hide':'I expect…'}</button></p>
  {builder&&<GoalBuilder board={board} own={own} onAdd={g=>setGoals([...own,g])} onRemove={i=>{const gs=[...own];gs.splice(i,1);setGoals(gs.length?gs:undefined);}}/>}
  {!walk?<p className="ck-busy" role="status">Checking…</p>
   :!res.length?<p className="ck-empty">Nothing to check yet — add devices with addresses, or say what you expect (I expect…).</p>
   :<>
    {done&&<div className="ck-success" role="status"><span className="ck-tick" aria-hidden="true">✓</span><strong>{done.title}</strong><span>{done.body}</span>
     {done.fixed.length>0&&<details><summary>What was fixed</summary><ul>{done.fixed.map(x=><li key={x}>{x}</li>)}</ul></details>}</div>}
    <ol className="ck-list">{res.map((r,i)=>r.blockedOnPurpose?null:r.ok?<li key={i} className="ck-ok"><span className="ck-dot" aria-hidden="true">✓</span>{r.label}</li>:
     <li key={i} className={`ck-fail${open===i?' open':''}${walk.current?.goalIdx===i?' current':''}`}>
      <button type="button" className="ck-goal" aria-expanded={open===i} onClick={()=>{setOpen(open===i?undefined:i);host.onShow(r,r.faults[0]);}}><span className="ck-dot bad" aria-hidden="true">✕</span><span>{r.label}</span></button>
      {open===i&&<div className="ck-detail">
       <p className="ck-summary">{r.summary}</p>
       {explainedBy(walk,i)&&<p className="ck-explained">Probably a consequence of <b>{explainedBy(walk,i)}</b> — fix that first, then Re-check.</p>}
       {r.faults.map((f,k)=>{const first=walk.current?.goalIdx===i?f.id===walk.current.fault.id:k===0&&!isOobCable(f,r.label)&&!explainedBy(walk,i);return <article key={f.id} className={`ck-fault sev-${f.severity}${first?' first':''}`}>
        {first&&<span className="ck-first">First cause</span>}<span className="ck-layer">L{layerNum(f.layer)} · {f.layer}</span>
        <h4>{f.title}</h4><p>{faultWhy(f,lv)}</p>
        {f.evidence.length>0&&<details className="ck-ev"><summary>Evidence</summary><ul>{f.evidence.map((e,j)=><li key={j}><code>{e}</code></li>)}</ul></details>}
        <FixBox board={board} f={f} host={host} onShow={()=>host.onShow(r,f)} onAfter={()=>setNeed('recheck')}/>
       </article>;})}
       {!r.faults.length&&<p className="ck-none">No single cause was found — Show me follows the path; Re-check after your next change.</p>}
       <div className="ck-actions"><button type="button" onClick={()=>host.onShow(r,r.faults[0])}>Show me</button><button type="button" onClick={()=>{const w=recheckFixWalk(walk,board,rt);setWalk(w);}}>Re-check</button></div>
      </div>}
     </li>)}</ol>
    {held.length>0&&<div className="ck-held" role="group" aria-label="Blocked on purpose?"><strong>Blocked on purpose?</strong>
     <ul>{held.map(({r,i})=><li key={i}><span className="ck-dot info" aria-hidden="true">?</span><span><b>{r.label}</b><small>{r.summary}</small></span>
      <span className="ck-held-act"><button type="button" onClick={()=>host.onShow(r,r.faults[0])}>Show me</button>
       <button type="button" onClick={()=>{const k=intendedBlock(r.goal);if(k)setGoals([...own,{goal:k.goal,label:goalLabel(board,k.goal)}]);}}>Yes, intended</button>
       <button type="button" onClick={()=>{const w=notIntended(walk,i,board,rt);setWalk(w);setOpen(w.current?.goalIdx);}}>No, it should work</button></span></li>)}</ul></div>}
   </>}
  </>}
 </section>;
}

function FixBox({board,f,host,onAfter,onShow}:{board:Board;f:Fault;host:CheckHost;onAfter:()=>void;onShow:()=>void}){
 const fix=useMemo(()=>{try{return renderFix(board,f);}catch{return undefined;}},[board,f]);
 if(!fix)return <p className="ck-nofix">No automatic fix for this one — Show me points at it; change it on the device, then Re-check.</p>;
 const cli=fix.steps.filter(s=>s.kind==='cli'&&s.lines.length);
 return <div className="ck-fix">
  <p className="ck-fixlabel"><b>Fix:</b> {fix.label}</p>
  {fix.steps.map((s,i)=><div key={i} className="ck-cmds">{s.deviceName&&<span className="ck-dev">{s.deviceName}</span>}
   {s.kind==='cli'?<pre>{s.lines.join('\n')}</pre>:s.kind==='gui'?<ol>{s.lines.map((l,j)=><li key={j}>{l}</li>)}</ol>:<p className="fine">{s.note}</p>}
   {s.verify.length>0&&<span className="fine">Check with: <code>{s.verify[0]}</code></span>}</div>)}
  <div className="ck-actions">
   <button type="button" onClick={onShow}>Show me</button>
   {cli.length>0&&<button type="button" onClick={()=>{for(const s of cli)host.onTypeIt(s.device,s.lines);}}>Type it</button>}
   {(fix.canApply||cli.length>0)&&<button type="button" className="primary" onClick={()=>{
    if(fix.canApply&&f.fix?.apply){try{host.onDoIt(f.fix.apply(board),`Fixed: ${f.title}`);}catch(e){host.onDoIt(board,`Could not apply the fix: ${(e as Error).message}`);}}
    else for(const s of cli)host.onTypeIt(s.device,s.lines);
    onAfter();}}>Do it for me</button>}
  </div>
 </div>;
}

/** "I expect…": learn's goal kinds and form (GOAL_KINDS / goalFromForm); a reach goal can also say "should NOT work". */
function GoalBuilder({board,own,onAdd,onRemove}:{board:Board;own:Own[];onAdd:(g:Own)=>void;onRemove:(i:number)=>void}){
 const devs=board.devices.filter(d=>d.kind!=='patch'&&d.kind!=='power');
 const pick=(k:string)=>k==='host'?devs.filter(d=>['workstation','server','phone','laptop','printer','camera'].includes(d.kind)||!['router','switch','firewall','ap'].includes(d.kind)):k==='router'?devs.filter(d=>['router','switch','firewall'].includes(d.kind)):devs;
 const [kind,setKind]=useState<Goal['kind']>('reach'),[form,setForm]=useState<Record<string,string>>({}),[block,setBlock]=useState(false);
 const spec=GOAL_KINDS.find(k=>k.kind===kind)!;
 const add=()=>{let g=goalFromForm(kind,form);if(!g)return;if(g.kind==='reach'&&block)g={...g,expect:'block'};onAdd({goal:g,label:goalLabel(board,g)});setForm({});setBlock(false);};
 return <div className="ck-builder">
  <div className="ck-row"><span>I expect</span>
   <select aria-label="Expectation" value={kind} onChange={e=>{setKind(e.target.value as Goal['kind']);setForm({});}}>{GOAL_KINDS.map(k=><option key={k.kind} value={k.kind}>{k.label}</option>)}</select>
   {spec.fields.map(fl=>fl.pick==='text'||fl.pick==='number'?<input key={fl.key} aria-label={fl.label} placeholder={fl.label} type={fl.pick==='number'?'number':'text'} value={form[fl.key]??''} onChange={e=>setForm({...form,[fl.key]:e.target.value})}/>
    :<select key={fl.key} aria-label={fl.label} value={form[fl.key]??''} onChange={e=>setForm({...form,[fl.key]:e.target.value})}><option value="">{fl.label}…</option>{pick(fl.pick).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select>)}
   {kind==='reach'&&<label className="ck-not"><input type="checkbox" checked={block} onChange={e=>setBlock(e.target.checked)}/> should NOT work</label>}
   <button type="button" className="primary" onClick={add} disabled={!goalFromForm(kind,form)}>Add</button></div>
  {own.length>0&&<ul className="ck-own">{own.map((g,i)=><li key={i}>{g.label}<button type="button" aria-label={`Remove: ${g.label}`} onClick={()=>onRemove(i)}>×</button></li>)}</ul>}
 </div>;
}
