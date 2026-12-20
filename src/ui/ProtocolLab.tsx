import {useSessionField} from '../motion/useSessionField.ts';
import {useMemo,useEffect,useState} from 'react';
import {PROTOCOL_LAB,compare,comparisonTable,verdict,labScenario,type LabResult} from '../learn/protocolLab.ts';
import type {LearnerLevel} from '../learn/levels.ts';
import {withViewTransition} from '../motion/viewTransition.ts';
import {searchProtocolLabs} from '../search.ts';
import {SearchBar} from './SearchBar.tsx';
import './learn-v40.css';

/** v40 Protocol Lab: pick a goal, run every option on the same board, compare the measured results, read the verdict,
    then take the quiz. `onTry(scenarioId, optionId)` loads that option's board on the map (the UX agent wires it). */
export function ProtocolLab({level='beginner',initialScenario,onTry,onDone,onClose}:{level?:LearnerLevel;initialScenario?:string;onTry?:(scenario:string,option:string)=>void;onDone?:(scenario:string)=>void;onClose?:()=>void}){
 const [id,setId]=useSessionField('protocol.id',()=>labScenario(initialScenario??'')?.id??PROTOCOL_LAB[0].id),[results,setResults]=useSessionField<Record<string,LabResult[]>>('protocol.results',{}),[picked,setPicked]=useSessionField<Record<number,number>>('protocol.picked',{});
 const [query,setQuery]=useState('');
 useEffect(()=>{ if(!initialScenario)return;const target=labScenario(initialScenario);if(target&&target.id!==id){setId(target.id);setPicked({});}},[initialScenario]);
 const shownGoals=useMemo(()=>searchProtocolLabs(query),[query]);
 const s=labScenario(id)!;const r=results[id];
 const table=useMemo(()=>r?comparisonTable(s,r):undefined,[r,s]);const v=r?verdict(s,r,level):undefined;
 const run=()=>{try{setResults({...results,[id]:compare(s)});}catch(e){console.error(e);}};
 const answered=s.quiz.every((_,i)=>picked[i]!==undefined),score=s.quiz.filter((q,i)=>picked[i]===q.answer).length;
 return <section className="plab" aria-label="Protocol lab">
  <header><h3>Which protocol and why?</h3>{onClose&&<button className="plab-close" onClick={onClose} aria-label="Close protocol lab">×</button>}</header>
  <SearchBar value={query} onChange={setQuery} ariaLabel="Search protocol comparisons" placeholder="Search 16 protocol comparisons: OSPF, IS-IS, BFD, STP, VXLAN, IPsec, NAT, LB…" count={shownGoals.length} total={PROTOCOL_LAB.length} compact onEnterFirst={()=>{if(shownGoals[0]){setId(shownGoals[0].id);setPicked({});}}}/>
  <nav className="plab-goals" aria-label="Goals">{shownGoals.map(x=>{const idx=PROTOCOL_LAB.indexOf(x);return <button key={x.id} className={x.id===id?'is-on':''} onClick={()=>withViewTransition(()=>{setId(x.id);setPicked({});},{kind:'screen'})}><b>{idx+1}</b> {x.title}</button>;})}</nav>
  {!shownGoals.length&&<div className="atlas-search-empty"><span>No protocol labs match “{query}”.</span><button type="button" onClick={()=>setQuery('')}>Clear search</button></div>}
  <article className="plab-card">
   <h4>{s.title}</h4><p className="plab-goal"><strong>Goal:</strong> {s.goal}</p><p>{s.story[level]}</p>
   <div className="plab-options">{s.options.map(o=><span key={o.id} className={o.id===s.recommended&&r?'is-rec':''}>{o.label}{onTry&&<button onClick={()=>onTry(s.id,o.id)}>Try on the map</button>}</span>)}</div>
   <button className="primary" onClick={run}>{r?'Run again':'Run every option'}</button>{s.failure&&<span className="fine"> then: {s.failure.label}</span>}
  </article>
  {table&&<div className="plab-table-wrap"><table className="plab-table"><thead><tr><th>Option</th>{table.cols.map(c=><th key={c}>{c}</th>)}</tr></thead>
   <tbody>{table.rows.map(row=><tr key={row.option} className={row.recommended?'is-rec':''}><th>{row.option}{row.recommended&&<em> recommended</em>}</th>{row.cells.map((c,i)=><td key={i}>{c}</td>)}</tr>)}</tbody></table></div>}
  {s.project&&r&&<p className="fine"><strong>{s.project.label}:</strong> {s.project.rows.map(x=>`${x.option} — ${x.value}`).join(' · ')}</p>}
  {v&&<article className="plab-verdict"><h4>Verdict: {v.recommended}</h4><p>{v.why}</p><p className="fine">Measured: {v.evidence}</p>
   <ul>{v.whenOthers.map(o=><li key={o.label}><strong>{o.label}</strong> — {o.when}</li>)}</ul></article>}
  {r&&<article className="plab-quiz"><h4>Check yourself</h4>{s.quiz.map((q,i)=><fieldset key={i}><legend>{q.q}</legend>{q.choices.map((c,j)=><label key={j}><input type="radio" name={`q${id}${i}`} checked={picked[i]===j} onChange={()=>setPicked({...picked,[i]:j})}/> {c}</label>)}
    {picked[i]!==undefined&&<p className={picked[i]===q.answer?'ok':'bad'}>{picked[i]===q.answer?'✓ ':'✕ '}{q.explain}</p>}</fieldset>)}
   {answered&&<p><strong>{score} of {s.quiz.length}</strong>{score===s.quiz.length&&onDone&&<button onClick={()=>onDone(s.id)}>Mark done ▸ next goal</button>}</p>}</article>}
 </section>;
}
