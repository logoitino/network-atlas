import {useEffect,useState} from 'react';
import type {QuizQuestion} from '../learn/quiz';

/** Three-question level quiz: answer, see why, get a score the career path records. */
export function CareerQuiz({title,questions,onDone,onClose}:{title:string;questions:QuizQuestion[];onDone:(score:number)=>void;onClose:()=>void}){
 const [ans,setAns]=useState<(number|undefined)[]>(()=>questions.map(()=>undefined));
 useEffect(()=>{const k=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();onClose();}};window.addEventListener('keydown',k,true);return()=>window.removeEventListener('keydown',k,true);},[onClose]);
 const all=ans.every(a=>a!==undefined),score=ans.filter((a,i)=>a===questions[i].answer).length;
 return <div className="palette-backdrop" onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}}>
  <div className="cmd-palette cq-dialog" role="dialog" aria-modal="true" aria-label="Level quiz" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();onClose();}}}>
   <header style={{display:'flex',alignItems:'center',gap:10,padding:'12px 16px',borderBottom:'1px solid #e3eaed'}}><strong>{title} — quiz</strong><span className="lg-spacer"/><button onClick={onClose} aria-label="Close quiz">×</button></header>
   <ol className="cq-list">{questions.map((q,i)=><li key={i}><p><b>{q.q}</b></p>
    <div className="cq-choices">{q.choices.map((c,k)=>{const picked=ans[i]===k,shown=ans[i]!==undefined;return <button key={k} className={`cq-choice${picked?' picked':''}${shown&&k===q.answer?' right':''}${shown&&picked&&k!==q.answer?' wrong':''}`} disabled={shown} onClick={()=>setAns(a=>a.map((x,j)=>j===i?k:x))}>{c}</button>;})}</div>
    {ans[i]!==undefined&&<p className="fine">{ans[i]===q.answer?'✓ ':'✕ '}{q.explain}</p>}
   </li>)}</ol>
   <div className="lg-actions" style={{padding:'0 16px 14px'}}><span>{all?`Score ${score}/${questions.length}`:'Answer every question'}</span><span className="lg-spacer"/><button className="primary" disabled={!all} onClick={()=>onDone(score)}>Save score</button></div>
  </div>
 </div>;
}
