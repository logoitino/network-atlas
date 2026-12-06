/* Coach: per-mode / per-tool explanation of the real-world procedure behind each control. */
import {useEffect,useState} from 'react';

import {COACH,MODE_TOPICS} from './coach.ts';
export {COACH};
export function DcCoach({mode,tool}:{mode:'design'|'monitor'|'bringup'|'build'|'3d';tool?:string}){
 const key='dc-coach-open',stored=typeof localStorage!=='undefined'?localStorage.getItem(key):null;
 const [open,setOpen0]=useState(stored===null?mode!=='3d':stored==='1'),[pick,setPick]=useState<string|undefined>();
 useEffect(()=>{if(mode==='3d'&&(typeof localStorage==='undefined'||localStorage.getItem(key)===null))setOpen0(false);},[mode]);
 const setOpen=(v:boolean)=>{setOpen0(v);try{localStorage.setItem(key,v?'1':'0');}catch{/* private mode */}};
 const auto=mode==='design'?(tool&&COACH[tool]?tool:'select'):mode==='3d'?'cabinet3d':mode,id=pick&&MODE_TOPICS[mode].includes(pick)?pick:auto,t=COACH[id]??COACH.select;
 return <div className={`dc-coach${open?' open':''}`} onPointerDown={e=>e.stopPropagation()}>
  <div className="dc-coach-hrow" style={{display:'flex',alignItems:'center'}}><button className="dc-coach-h" onClick={()=>setOpen(!open)} aria-expanded={open} title={open?'Collapse the coach':'Open the coach'}>🧭 Coach{open?` · ${t.title}`:''}<span className="dc-caret">{open?'▾':'▴'}</span></button>{open&&<button className="dc-coach-x" onClick={()=>setOpen(false)} aria-label="Close the coach">×</button>}</div>
  {open&&<div className="dc-coach-b">{t.body.map((b,i)=><p key={i}>{b}</p>)}{t.tip&&<p className="dc-coach-tip">{t.tip}</p>}
   <div className="dc-coach-more">{MODE_TOPICS[mode].filter(x=>x!==id).map(x=><button key={x} onClick={()=>setPick(x)}>{COACH[x].title}</button>)}</div></div>}
 </div>;
}
