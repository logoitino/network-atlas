import {EXERCISES} from '../exercises/index';
import {SKILLS,mastery,recommend,learningPath,type Progress,type SkillId} from '../exercises/skills';

export const PROGRESS_KEY='network-atlas-progress-v1';
export const loadProgress=():Progress=>{try{const v=JSON.parse(localStorage.getItem(PROGRESS_KEY)||'null');return v&&typeof v==='object'&&v.exercises&&typeof v.exercises==='object'?v:{exercises:{}};}catch{return {exercises:{}};}};
export const saveProgress=(p:Progress)=>{try{localStorage.setItem(PROGRESS_KEY,JSON.stringify(p));}catch{/* full */}};
const LEVEL=['New','Learning','Practiced','Mastered'];

/** My skills: mastery per skill, recommended next activities and the learning path. */
export function SkillsTab({progress,onStart}:{progress:Progress;onStart:(id:string)=>void}){
 const m=mastery(progress),recs=recommend(progress),path=learningPath();
 const title=(id:string)=>EXERCISES.find(e=>e.id===id)?.title??id;
 const done=Object.values(progress.exercises).filter(x=>x.completedAt).length;
 return <div className="skills">
  <div className="sk-summary"><b>{done}</b> of {EXERCISES.length} activities complete · <b>{Object.values(m).filter(x=>x.level===3).length}</b> skills mastered</div>
  {recs.length>0&&<><h5>Recommended next</h5><ul className="sk-recs">{recs.map(r=><li key={r.exercise}><button onClick={()=>onStart(r.exercise)} aria-label={`Start ${title(r.exercise)}`}><strong>{title(r.exercise)}</strong><small>{r.reason}</small></button></li>)}</ul></>}
  <h5>Skills</h5>
  <ul className="sk-grid">{(Object.keys(SKILLS) as SkillId[]).map(id=>{const s=SKILLS[id],x=m[id];return <li key={id} className={`lvl-${x.level}`} title={s.description}>
   <svg viewBox="0 0 24 24" aria-hidden="true"><path d={s.icon}/></svg><div><strong>{s.label}</strong><small>{LEVEL[x.level]} · {x.done}/{x.total}</small><div className="sk-bar"><span style={{width:`${Math.round(x.score*100)}%`}}/></div></div></li>;})}</ul>
  <details><summary>Learning path</summary><ol className="sk-path">{path.map(st=><li key={st.stage}><strong>{st.stage}</strong><div>{st.exercises.map(id=>{const pe=progress.exercises[id];return <button key={id} className={pe?.completedAt?'done':''} onClick={()=>onStart(id)}>{pe?.completedAt?'✓ ':''}{title(id)}</button>;})}</div></li>)}</ol></details>
 </div>;
}
