import {useEffect,useMemo,useRef,useState} from 'react';
import type {Board} from '../board';
import type {NetRuntime} from '../net/types';
import {type BuildStep,type BuildPhase,type ApplyLog,phaseLabel,stepsDoneOnBoard,configurableByCli} from '../planner/guide';
import {guideGlosses} from '../learn/glossary';
import type {CliSession} from '../cli/ios';
import {typeGuideStep,runRemainingSteps,pingReached} from './guideRunner';
import {runLiveCli,consoleStartCli} from '../manage';
import {runHostCommand} from '../hostShell';

const PHASE:Record<BuildPhase,string>={survey:'Site survey',receiving:'Receiving & inventory',rack:'Rack & mount',power:'Power',cable:'Cabling',label:'Labeling',inspect:'Fiber inspection & cleaning',certify:'Cable certification',console:'Console in',firmware:'Firmware / OS',base:'Base config',l2:'Switching (L2)',l3:'Routing (L3)',services:'Services',endpoints:'End devices',verify:'Verify',save:'Save',burnin:'Burn-in',failover:'Failover tests',acceptance:'Acceptance',handover:'Handover'};
export const GUIDE_KEY='network-atlas-build-guide';
const ERR=/^%|Invalid input|Unknown command|command parse error|Syntax error|Incomplete command|Ambiguous command|not supported|Validation Error|Commit failed/im;
const BENIGN=/LICENSE-4|% Note: |% use 'write|% The key modulus|% Generating|%LINK|%LINEPROTO|%SYS-5|%OSPF-5|%EC-5|%BGP-5|%HSRP-5|%DUAL-5|%PLATFORM/;
const VERIFY_FAIL=/timed out|unreachable|prohibited|filtered|General failure|transmit failed|% ?Invalid|not found|0 received|100% (packet )?loss|Lost = 4|could not|failed/i;

type Out={lines:{line:string;output:string;error:boolean}[];ok:boolean;kind:'run'|'verify'};

/** Step-by-step build guide: physical work first, then each device's config typed into its own console or shell, verified as you go. */
export function BuildGuidePanel({board,rt,steps,title,onBoard,onOpenCli,onFocus,onClose,onRest,onAssist}:{board:Board;rt:NetRuntime;steps:BuildStep[];title:string;onBoard:(b:Board,msg:string)=>void;onOpenCli:(device:string,shell:'console'|'host'|'app')=>void;onFocus:(device:string)=>void;onClose:()=>void;
 /** after "Do the rest for me": how many steps the app finished for the learner, of the steps the learner could do (all steps minus those the loaded build already had) */onRest?:(assisted:number,total:number,b:Board)=>void;
 /** every change to the set of steps the app did for the learner (per-step "Do it for me" / "Type it" and "Do the rest") */onAssist?:(assisted:number,total:number)=>void}){
 // v33: the guide opens on the first real task — steps the loaded build already satisfies (rack, power, cabling) start ticked
 // v37 (LRN-1): steps the loaded build already satisfied are the app's work, not the learner's — they leave the "done by you" count
 const [pre]=useState<Set<number>>(()=>{try{const k=sessionStorage.getItem(GUIDE_KEY+':pre:'+title);if(k)return new Set(JSON.parse(k));}catch{/* private mode */}let seed=new Set<number>();try{seed=stepsDoneOnBoard(board,steps);}catch{/* no checks */}try{sessionStorage.setItem(GUIDE_KEY+':pre:'+title,JSON.stringify([...seed]));}catch{/* private mode */}return seed;});
 const [done,setDone]=useState<Set<number>>(()=>{let saved:number[]=[];try{saved=JSON.parse(sessionStorage.getItem(GUIDE_KEY+':'+title)||'[]');}catch{/* private mode */}return new Set([...saved,...pre]);});
 /** Learner-scoreable steps: all steps minus those the build came with. */
 const scored=steps.length-pre.size,mine=(set:Set<number>)=>[...set].filter(i=>!pre.has(i)).length;
 const glosses=useMemo(()=>{try{return guideGlosses(steps);}catch{return steps.map(()=>[]);}},[steps]),[extrasOpen,setExtrasOpen]=useState(false);
 const [open,setOpen]=useState<number>(()=>steps.findIndex((_,i)=>!done.has(i)));
 const [out,setOut]=useState<Record<number,Out>>({});
 // v33: every step the app performs for the learner counts as assisted for the career badge, not only "Do the rest"
 const [assisted,setAssisted]=useState<Set<number>>(()=>{try{return new Set(JSON.parse(sessionStorage.getItem(GUIDE_KEY+':assist:'+title)||'[]'));}catch{return new Set();}});
 const assist=(ids:number[])=>setAssisted(a=>{const n=new Set([...a,...ids]);try{sessionStorage.setItem(GUIDE_KEY+':assist:'+title,JSON.stringify([...n]));}catch{/* private mode */}return n;});
 useEffect(()=>{onAssist?.(mine(assisted),scored);},[assisted,scored]);
 // v33: steps the learner completed by hand tick themselves — checked against the board when the browser is idle,
 // ~250 ms after a change (14–99 ms per pass on big builds; boards only change on drop, never per drag frame)
 useEffect(()=>{let idle=0;const tm=window.setTimeout(()=>{const run=()=>{let got:Set<number>;try{got=stepsDoneOnBoard(board,steps);}catch{return;}
   setDone(d=>{if([...got].every(i=>d.has(i)))return d;const n=new Set([...d,...got]);try{sessionStorage.setItem(GUIDE_KEY+':'+title,JSON.stringify([...n]));}catch{/* private mode */}return n;});};
  const ric=(window as unknown as {requestIdleCallback?:(f:()=>void,o?:{timeout:number})=>number}).requestIdleCallback;idle=ric?ric(run,{timeout:600}):window.setTimeout(run,0);},250);
  return()=>{window.clearTimeout(tm);const cic=(window as unknown as {cancelIdleCallback?:(h:number)=>void}).cancelIdleCallback;if(idle)(cic??window.clearTimeout)(idle);};},[board,steps,title]);
 const mark=(i:number,v:boolean)=>setDone(s=>{const n=new Set(s);if(v)n.add(i);else n.delete(i);try{sessionStorage.setItem(GUIDE_KEY+':'+title,JSON.stringify([...n]));}catch{/* private mode */}return n;});
 const phases=useMemo(()=>{const m=new Map<BuildPhase,number[]>();steps.forEach((s,i)=>{if(s.extra)return;const a=m.get(s.phase)??[];a.push(i);m.set(s.phase,a);});return [...m.entries()];},[steps]);
 const extras=useMemo(()=>steps.map((s,i)=>s.extra?i:-1).filter(i=>i>=0),[steps]);
 // step text names devices by hostname, never by raw id
 const named=(t:string)=>board.devices.reduce((a,d)=>d.id.length>6&&a.includes(d.id)?a.split(d.id).join(d.name):a,t);
 const name=(id?:string)=>board.devices.find(d=>d.id===id)?.name??id??'';
 const next=(i:number,d=done)=>steps.findIndex((_,k)=>k>i&&!d.has(k));
 const pct=Math.round(done.size/Math.max(1,steps.length)*100);

 const sessions=useRef(new Map<string,CliSession>());
 const typeStep=(b0:Board,st:BuildStep,i:number)=>typeGuideStep(b0,st,i,rt,sessions.current);
 function run(i:number){
  const s=steps[i];let log:ApplyLog=[];let b=board;
  try{const r=typeStep(board,s,i);b=r.board;log=r.log;}catch(e){log=[{step:i,line:'(step)',output:(e as Error).message,error:true}];}
  let ok=log.every(l=>!l.error);
  if(s.phase==='verify'||s.phase==='acceptance'){const all=log.map(l=>l.output).join('\n'),failed=/ping/i.test(s.cli?.[0]??'')?!pingReached(all):VERIFY_FAIL.test(all),expectBlocked=/timed out|U\.U|unreachable|blocked/i.test(s.verify??'')||/blocked/i.test(s.title);ok=expectBlocked?failed:!failed;
   setOut(o=>({...o,[i]:{kind:'verify',ok,lines:log.map(l=>({line:l.line,output:l.output,error:false}))}}));if(ok){mark(i,true);const n=next(i,new Set([...done,i]));if(n>=0)setOpen(n);}return;}
  setOut(o=>({...o,[i]:{kind:'run',ok,lines:log.map(l=>({line:l.line,output:l.output,error:l.error}))}}));
  if(b!==board)onBoard(b,`${ok?'Done':'Ran with errors'}: ${s.title}${s.device?` on ${name(s.device)}`:''}`);
  if(ok){assist([i]);mark(i,true);const n=next(i,new Set([...done,i]));if(n>=0)setOpen(n);}
 }
 function verify(i:number){
  const s=steps[i];if(!s.verify||!s.device)return;let output='';
  try{if(s.shell==='host')output=runHostCommand(board,rt,s.device,s.verify).output;else{const d=board.devices.find(x=>x.id===s.device);output=d?runLiveCli(board,s.device,consoleStartCli(d),s.verify,rt).output:'';}}catch(e){output=(e as Error).message;}
  const ok=!VERIFY_FAIL.test(output);
  setOut(o=>({...o,[i]:{kind:'verify',ok,lines:[{line:s.verify!,output,error:!ok}]}}));
 }
 function doRest(){
  if(steps.every((_,i)=>done.has(i)))return;
  const r=runRemainingSteps(board,steps,done,rt,sessions.current);
  const auto=[...r.done].filter(i=>!done.has(i));assist(auto);
  onRest?.(mine(new Set([...assisted,...auto])),scored,r.board);
  setDone(r.done);try{sessionStorage.setItem(GUIDE_KEY+':'+title,JSON.stringify([...r.done]));}catch{/* private mode */}
  setOut(o=>{const n={...o};for(const [k,log] of Object.entries(r.logs)){const i=Number(k),pr=r.problems.find(p=>p.i===i);n[i]={kind:steps[i].phase==='verify'||steps[i].phase==='acceptance'?'verify':'run',ok:!pr,lines:[...log.map(l=>({line:l.line,output:l.output,error:l.error})),...(pr?[{line:'(not done)',output:pr.reason,error:true}]:[])]};}return n;});
  onBoard(r.board,r.problems.length?`Built the rest: ${r.problems.length} step${r.problems.length===1?'':'s'} need${r.problems.length===1?'s':''} attention — ${r.problems.slice(0,2).map(p=>`${steps[p.i].title}: ${p.reason}`).join('; ')}`:`Built the rest of the network: all ${steps.length} steps done and checked.`);
  if(r.problems.length)setOpen(r.problems[0].i);
 }


 return <section className="build-guide" role="dialog" aria-label="Build guide">
  <header><div><strong>Build guide</strong><small>{title}</small></div><span className="lg-spacer"/><button onClick={onClose} aria-label="Close build guide">×</button></header>
  <style>{'.bg-progress button.bg-rest,.bg-progress button.bg-rest:focus,.bg-progress button.bg-rest:active{background:#f3f8ff;color:#1d4fa8;border-color:#9cc0e8}.bg-progress button.bg-rest:hover:not([disabled]){background:#e1edff;color:#123c86;border-color:#6f9fdb}.bg-progress button.bg-rest:disabled{background:#eef2f5;color:#5d6d75;border-color:#cfd8dd;opacity:1}'}</style>
  <div className="bg-progress"><div className="sk-bar"><span style={{width:`${pct}%`}}/></div><span>{done.size}/{steps.length} steps</span><button className="bg-rest" onClick={doRest} disabled={done.size>=steps.length} title="Type every remaining step into its device for you (you can still read each one)">Do the rest for me</button></div>
  <ol className="bg-phases">{[...phases.map(([ph,idx])=>[ph,idx,false] as const),...(extras.length?[['extras' as BuildPhase,extras,true] as const]:[])].map(([ph,idx,isExtra])=>{const pd=idx.filter(i=>done.has(i)).length;return <li key={ph} className={`${pd===idx.length?'done':''}${isExtra?' bg-extras':''}`}>
   {isExtra?<h5><button type="button" className="bg-extras-toggle" aria-expanded={extrasOpen} onClick={()=>setExtrasOpen(o=>!o)}>{extrasOpen?'▾':'▸'} Pro install extras (optional)</button> <small>{pd}/{idx.length}</small></h5>:<h5>{(()=>{try{return phaseLabel(ph,board);}catch{return PHASE[ph]??ph;}})()} <small>{pd}/{idx.length}</small></h5>}
   {(!isExtra||extrasOpen)&&<ul>{idx.map(i=>{const s=steps[i],o=open===i,res=out[i];const typed=Boolean(s.cli?.length&&s.device),isV=s.phase==='verify'||s.phase==='acceptance';return <li key={i} className={`bg-step${done.has(i)?' done':''}${o?' open':''}${res&&!res.ok?' err':''}`}>
    <div className="bg-head"><input type="checkbox" aria-label={`Done: ${s.title}`} checked={done.has(i)} onChange={e=>mark(i,e.target.checked)}/><button className="bg-title" onClick={()=>{setOpen(o?-1:i);if(s.device)onFocus(s.device);}}>{named(s.title)}</button>{s.device&&<span className="bg-dev">{name(s.device)}</span>}</div>
    {o&&<div className="bg-body"><p>{named(s.why)}</p>
     {glosses[i]?.length>0&&<div className="bg-gloss" aria-label="New terms in this step">{glosses[i].map(g=><span key={g.term} className="gloss-chip" title={g.short}>{g.term}</span>)}</div>}
     {s.ui&&<ol className="bg-ui">{s.ui.map((u,k)=><li key={k}>{u}</li>)}</ol>}
     {s.cli&&s.cli.length>0&&<pre className="f-cli">{s.cli.join('\n')}</pre>}
     <div className="lg-actions">
      {s.plugIn?<button className="primary" onClick={()=>{mark(i,true);const n=next(i,new Set([...done,i]));if(n>=0)setOpen(n);}}>Done — it's plugged in</button>:<>
      {typed&&<button className="primary" onClick={()=>run(i)}>{isV?'Run the check':`Type it in the ${s.shell==='host'?'shell':'CLI'}`}</button>}{isV&&s.verify&&<span className="fine">Expected: <code>{s.verify}</code></span>}
      {s.apply&&<button className={typed?'':'primary'} onClick={()=>run(i)}>{s.ui?'Do it for me':'Apply'}</button>}
      {s.cli?.length?<button onClick={()=>navigator.clipboard?.writeText(s.cli!.join('\n'))}>Copy</button>:null}
      {/* exactly one way in: the host's Desktop, the device CLI, or — for app-managed network gear — its router app */}
      {s.device&&(()=>{const d=board.devices.find(x=>x.id===s.device);if(!d)return null;const host=s.shell==='host'||['workstation','server','phone','ap'].includes(d.kind)&&!configurableByCli(d);
       const appOnly=!host&&!configurableByCli(d)&&['router','switch','firewall'].includes(d.kind);
       if(appOnly)return s.ui||typed||s.verify?<button onClick={()=>onOpenCli(s.device!,'app')}>Open router app</button>:null;
       return typed||s.verify?<button onClick={()=>onOpenCli(s.device!,host?'host':'console')}>Open {host?'Desktop':'CLI'}</button>:null;})()}
      {!isV&&s.verify&&s.device&&<button onClick={()=>verify(i)}>Verify: <code>{s.verify}</code></button>}
      {!typed&&!s.apply&&<button className="primary" onClick={()=>{mark(i,true);const n=next(i,new Set([...done,i]));if(n>=0)setOpen(n);}}>Mark done</button>}</>}
     </div>
     {res&&<div className={`bg-out ${res.ok?'ok':'bad'}`} role="status"><strong>{res.kind==='verify'?(res.ok?'✓ Verified':'✕ Not working yet'):(res.ok?'✓ Applied':'✕ Some lines failed — fix them, then try again')}</strong>
      <pre>{res.lines.map(l=>`${l.error?'✕ ':''}${l.line}${l.output?`\n${l.output.trim().split('\n').slice(0,12).join('\n')}`:''}`).join('\n')}</pre></div>}
    </div>}
   </li>;})}</ul>}</li>;})}</ol>
 </section>;
}
