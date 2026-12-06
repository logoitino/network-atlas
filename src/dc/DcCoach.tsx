/* Coach: per-mode / per-tool explanation of the real-world procedure behind each control. */
import {useState} from 'react';

import {COACH,MODE_TOPICS} from './coach.ts';
export {COACH};
export function DcCoach({mode,tool}:{mode:'design'|'monitor'|'bringup'|'build'|'3d';tool?:string}){
 const [open,setOpen]=useState(true),[pick,setPick]=useState<string|undefined>();
 const auto=mode==='design'?(tool&&COACH[tool]?tool:'select'):mode==='3d'?'cabinet3d':mode,id=pick&&MODE_TOPICS[mode].includes(pick)?pick:auto,t=COACH[id]??COACH.select;
 return <div className={`dc-coach${open?' open':''}`} onPointerDown={e=>e.stopPropagation()}>
  <button className="dc-coach-h" onClick={()=>setOpen(!open)} aria-expanded={open}>🧭 Coach · {t.title}<span className="dc-caret">{open?'▾':'▴'}</span></button>
  {open&&<div className="dc-coach-b">{t.body.map((b,i)=><p key={i}>{b}</p>)}{t.tip&&<p className="dc-coach-tip">{t.tip}</p>}
   <div className="dc-coach-more">{MODE_TOPICS[mode].filter(x=>x!==id).map(x=><button key={x} onClick={()=>setPick(x)}>{COACH[x].title}</button>)}</div></div>}
 </div>;
}
