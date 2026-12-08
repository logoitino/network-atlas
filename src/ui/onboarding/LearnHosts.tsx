/* v40 homes for learn's Day-one lessons and Protocol Lab: a learning side panel like the career path / How-to library. */
import {useState,type ComponentType} from 'react';
import type {Board} from '../../board';
import type {DayOneLesson,ProtocolLabProps} from '../../learn/slots';
import './onboarding.css';

export function DayOnePanel({lessons,done,onRun,onDone,onClose,initial}:{lessons:DayOneLesson[];done:string[];onRun:(guide:unknown,lesson:DayOneLesson)=>void;onDone:(id:string)=>void;onClose:()=>void;initial?:string}){
 const [open,setOpen]=useState<string|undefined>(initial),[card,setCard]=useState(0);
 const l=lessons.find(x=>x.id===open);
 return <section className="learn-host dayone" aria-label="Day-one lessons">
  <header className="career-head"><strong>Day-one lessons</strong><small>{done.filter(d=>lessons.some(l=>l.id===d)).length} of {lessons.length} done</small><span className="lg-spacer"/><button onClick={onClose} aria-label="Close day-one lessons">×</button></header>
  {!l?<ol className="d1-list">{lessons.map((x,i)=><li key={x.id} className={done.includes(x.id)?'done':''}>
    <button type="button" onClick={()=>{if(x.guide&&!x.cards?.length){onRun(x.guide,x);return;}setOpen(x.id);setCard(0);}}>
     <span className="d1-n" aria-hidden="true">{done.includes(x.id)?'✓':i+1}</span><span className="d1-t"><b>{x.title}</b><small>{x.summary}{x.minutes?` · ${x.minutes} min`:''}</small></span></button></li>)}</ol>
  :<div className="d1-lesson">
    <button type="button" className="d1-back" onClick={()=>setOpen(undefined)}>‹ All lessons</button>
    <h3>{l.title}</h3>
    {l.cards?.length?<article className="d1-card" aria-live="polite">{l.cards[card].art&&<div className="d1-art" dangerouslySetInnerHTML={{__html:l.cards[card].art!}}/>}<h4>{l.cards[card].title}</h4><p>{l.cards[card].body}</p></article>:<p>{l.summary}</p>}
    <div className="d1-nav">
     {l.cards&&card>0&&<button type="button" onClick={()=>setCard(c=>c-1)}>Back</button>}
     {l.cards&&card<l.cards.length-1?<button type="button" className="primary" onClick={()=>setCard(c=>c+1)}>Next</button>
      :<>{l.guide&&<button type="button" className="primary" onClick={()=>onRun(l.guide,l)}>Try it on the map</button>}<button type="button" className={l.guide?'':'primary'} onClick={()=>{onDone(l.id);const nx=lessons[lessons.indexOf(l)+1];setOpen(nx?.id);setCard(0);}}>Done</button></>}
    </div>
   </div>}
 </section>;
}

export function ProtocolLabHost({Lab,board,onClose,onGuide}:{Lab:ComponentType<ProtocolLabProps>;board:Board;onClose:()=>void;onGuide:(g:unknown)=>void}){
 return <section className="learn-host protolab" aria-label="Protocol Lab">
  <header className="career-head"><strong>Protocol Lab</strong><small>Which protocol, and why?</small><span className="lg-spacer"/><button onClick={onClose} aria-label="Close Protocol Lab">×</button></header>
  <div className="learn-host-body"><Lab board={board} onClose={onClose} onGuide={onGuide}/></div>
 </section>;
}
