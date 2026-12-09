/* v46 "Pro tip" chip: a small, quiet hint from the Field Handbook for where you are (tray, port card, inspector, DC floor
   plan, guide steps, Studio). Click (or Enter) opens the tips; "More in the Handbook" opens the card. */
import {FidelityBadge} from '../FidelityBadge';
import {useMemo,useState} from 'react';
import {handbook,type TipContext} from './studioData';
import {openHandbook} from './bridge';
import './handbook.css';

export function ProTip({ctx,compact}:{ctx:TipContext;compact?:boolean}){
 const cards=useMemo(()=>{try{return handbook.tipsFor(ctx);}catch{return [];}},[ctx.where,ctx.kind,ctx.model,ctx.phase,ctx.scale,ctx.topic]);// eslint-disable-line react-hooks/exhaustive-deps
 const [open,setOpen]=useState(false);
 if(!cards.length)return null;
 const c=cards[0];
 return <span className={`pro-tip${compact?' compact':''}${open?' open':''}`} data-where={ctx.where}>
  <button type="button" className="pro-tip-chip" aria-expanded={open} onClick={e=>{e.stopPropagation();setOpen(v=>!v);}} title={`Pro tip: ${c.title}`}>💡 {compact?'Tip':'Pro tip'}</button>
  {open&&<span className="pro-tip-pop" role="note" aria-label="Pro tip" onClick={e=>e.stopPropagation()}>
   <b>{c.title}</b>{c.cite?.length?<FidelityBadge cites={c.cite} compact/>:null}<span>{c.tips[0]??c.body}</span>
   {cards.slice(1,3).map(x=><span key={x.id} className="pt-more">• {x.tips[0]??x.title}</span>)}
   <button type="button" className="ghost" onClick={()=>{setOpen(false);openHandbook(c.id);}}>More in the Handbook</button></span>}
 </span>;
}
