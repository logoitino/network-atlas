/* Compact, collapsible in-context Exam Coach embedded inside Network Builder / Data Center's Device Inspector.
   Surfaces live CCNA & CCNP exam questions matched to the exact protocols configured on the selected device,
   with toggleable 3-step Tips & Tricks dissection and 1-click deep-link into Exam Center (#exams). */
import {useEffect,useMemo,useState} from 'react';
import type {Board,Device} from '../board';
import {applyChoiceOrder,buildChoiceOrders,randomExamSeed} from '../learn/examCenter';
import {requestExamFocus,suggestExamItemsForDevice} from '../learn/examContext';
import {SituationCard} from './SituationFigure.tsx';
import './exam-center.css';

export function ExamQuickCard({
 board,
 device,
 onOpenExamCenter,
}:{
 board:Board;
 device:Device;
 onOpenExamCenter:()=>void;
}){
 const [seed]=useState(()=>randomExamSeed());
 const {matches,items}=useMemo(()=>{
  const res=suggestExamItemsForDevice(board,device,{max:8,singleOnly:true});
  const orders=buildChoiceOrders(res.items,seed);
  return {matches:res.matches,items:res.items.map(it=>applyChoiceOrder(it,orders[it.id]))};
 },[board,device,seed]);
 const [idx,setIdx]=useState(0);
 const [picked,setPicked]=useState<number|undefined>(undefined);
 const [revealed,setRevealed]=useState(false);
 const [showTips,setShowTips]=useState(false);

 useEffect(()=>{setIdx(0);setPicked(undefined);setRevealed(false);setShowTips(false);},[device.id]);

 if(!items.length)return null;
 const q=items[idx%items.length];
 const lead=matches[0];
 const done=picked!==undefined||revealed;
 const ok=picked===q.answer&&!revealed;

 const launchFocused=()=>{
  requestExamFocus({
   topics:matches.slice(0,3).map(m=>m.topic),
   label:matches.slice(0,2).map(m=>m.label).join(' · '),
   deviceName:device.name,
  });
  onOpenExamCenter();
 };

 return <details className="exam-quick" aria-label={`Exam Coach for ${device.name}`}>
  <summary>
   <span className="exam-quick-badge">Exam Coach</span>
   <span className="exam-quick-title">{lead.label}</span>
   <small>{items.length} Qs</small>
  </summary>
  <div className="exam-quick-body">
   <div className="exam-quick-meta">
    <small>{lead.reason} · Q{(idx%items.length)+1}/{items.length}</small>
    <button type="button" className={showTips?'is-on':undefined} onClick={()=>setShowTips(v=>!v)}>{showTips?'Hide tips':'Tips & tricks'}</button>
   </div>
   {q.situation&&<SituationCard id={q.situation} compact/>}
   <p className="exam-quick-q">{q.q}</p>
   {q.exhibit&&<pre className="exam-exhibit exam-quick-exhibit">{q.exhibit}</pre>}
   {showTips&&<div className="exam-quick-tips" role="note">
    <p><strong>Look first:</strong> {q.tips.lookFirst}</p>
    <p><strong>Eliminate:</strong> {q.tips.eliminate}</p>
    <p><strong>Speed rule:</strong> {q.tips.speedRule}</p>
   </div>}
   <div className="exam-quick-choices" role="group" aria-label="Inline exam choices">
    {(q.choices??[]).map((c,i)=>{
     const cls=!done?'':i===q.answer?' ok':i===picked?' bad':'';
     return <button key={c} type="button" className={`exam-quick-choice${cls}`} disabled={done} onClick={()=>setPicked(i)}>
      <b>{String.fromCharCode(65+i)}</b><span>{c}</span>
     </button>;
    })}
   </div>
   {done&&<div className={`exam-quick-fb ${ok||revealed?'ok':'bad'}`} role="status">
    <p><strong>{revealed?'Answer:':ok?'✓ Correct!':'✕ Not quite:'}</strong> {q.choices?.[q.answer??0]}</p>
    <p>{q.explain}</p>
    {picked!==undefined&&q.whyNot?.[picked]&&<p><strong>You chose {String.fromCharCode(65+picked)}:</strong> {q.whyNot[picked]}</p>}
    {q.verifyCmd&&<p><strong>CLI:</strong> <code>{q.verifyCmd}</code></p>}
   </div>}
   <div className="exam-quick-acts">
    {!done&&<button type="button" onClick={()=>setRevealed(true)}>Reveal answer</button>}
    {items.length>1&&<button type="button" onClick={()=>{setIdx(i=>(i+1)%items.length);setPicked(undefined);setRevealed(false);setShowTips(false);}}>Next question ↻</button>}
    <button type="button" className="primary" onClick={launchFocused}>Practice in Exam Center ▸</button>
   </div>
  </div>
 </details>;
}
