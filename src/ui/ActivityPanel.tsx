import {useMemo,useState} from 'react';
import type {Board} from '../board';
import {checkActivity,assessmentTree,authorActivity,startActivity,exportActivity,importActivity,builtinActivities,type Activity,type TreeNode} from '../learn/activity';
import './activity-panel.css';

type Props={board:Board;activity?:Activity;
 /** Set / replace / clear the board's activity. */onActivity:(a:Activity|undefined)=>void;
 /** Replace the board (start / reset to the initial network). */onBoard:(b:Board,msg:string)=>void;
 /** Author tools (create from board, export) — hide for learners. */author?:boolean};

/** Activity panel: instruction pages, "Check results" (n of m checks pass, per item), and author mode (create from this board). */
export function ActivityPanel({board,activity:a,onActivity,onBoard,author}:Props){
 const [page,setPage]=useState(0),[shown,setShown]=useState(false),[err,setErr]=useState('');
 const res=useMemo(()=>a&&shown?checkActivity(board,a):undefined,[a,board,shown]);
 if(!a)return <section className="activity" aria-label="Activity">
  <h4>Activities</h4><p className="fine">Pick a built-in activity, or import your own file.</p>
  <ul className="activity-gallery" aria-label="Built-in activities">{builtinActivities().map(x=><li key={x.id}><button onClick={()=>{const n=x.make();onActivity(n);onBoard(startActivity(n),`Activity: ${n.title} (${x.items} checks).`);}}><strong>{x.title}</strong><small>{x.level} · {x.track} · {x.minutes} min · {x.items} checks</small></button></li>)}</ul>
  {author&&<button className="primary" onClick={()=>{const n=authorActivity(board,{title:'New activity'});onActivity(n);onBoard(startActivity(n),`Activity created: ${n.items.length} checks from this board. The board is reset to the initial network.`);}}>Create activity from this board</button>}
  <label className="activity-import">Import activity…<input type="file" accept=".json,application/json" onChange={async e=>{const f=e.target.files?.[0];if(!f)return;try{const n=importActivity(await f.text());onActivity(n);onBoard(startActivity(n),`Loaded activity: ${n.title}.`);setErr('');}catch(x){setErr((x as Error).message);}}}/></label>
  {err&&<p className="fine" role="alert">{err}</p>}
 </section>;
 const p=a.pages[Math.min(page,a.pages.length-1)];
 return <section className="activity" aria-label="Activity">
  <header><h4>{a.title}</h4>{a.timerMin?<small>{a.timerMin} min</small>:null}</header>
  <article className="activity-page"><h5>{p?.title}</h5><p>{p?.text}</p>
   {a.pages.length>1&&<nav><button disabled={page===0} onClick={()=>setPage(page-1)}>Back</button><small>{page+1} / {a.pages.length}</small><button disabled={page>=a.pages.length-1} onClick={()=>setPage(page+1)}>Next</button></nav>}</article>
  <div className="activity-actions"><button className="primary" onClick={()=>setShown(true)}>Check results</button>
   <button onClick={()=>{setShown(false);onBoard(startActivity(a),'Activity reset to the initial network.');}}>Reset</button>
   {author&&<><button onClick={()=>{const blob=new Blob([exportActivity(a)],{type:'application/json'});const u=URL.createObjectURL(blob);const l=document.createElement('a');l.href=u;l.download=`${a.title.replace(/\W+/g,'-')}.activity.json`;l.click();URL.revokeObjectURL(u);}}>Export</button>
    <button onClick={()=>onActivity(undefined)}>Remove activity</button></>}</div>
  {res&&<div className="activity-results" aria-live="polite">
   <p className={res.complete?'ok':''}><strong>{res.summary}</strong> · {res.score}/{res.maxScore} points ({res.pct}%)</p>
   <Tree node={assessmentTree(res.items)}/>
   {res.complete&&a.feedback?.complete&&<p>{a.feedback.complete}</p>}{!res.complete&&a.feedback?.incomplete&&<p>{a.feedback.incomplete}</p>}
  </div>}
 </section>;
}
function Tree({node}:{node:TreeNode}){
 return <ul className="activity-tree">{node.children.map(c=><li key={c.name}><details open={c.passed<c.total}><summary>{c.name} <small>{c.passed}/{c.total}</small></summary><Tree node={c}/></details></li>)}
  {node.items.map(i=><li key={i.id} className={i.ok?'ok':'todo'}><span aria-hidden="true">{i.ok?'✓':'✗'}</span> {i.label} <small>{i.points} pt</small>{!i.ok&&<small className="activity-why">{i.feedback??i.detail}</small>}</li>)}</ul>;
}
export default ActivityPanel;
