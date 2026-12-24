/* The fitting work inside a guide step: each module, then the cable, ticked from the live board. The learner can do it by hand
   (the picker opens on the right cage with the guide's choice explained) or leave the modules to the app. */
import {useMemo} from 'react';
import {at,CABLE_TYPES,type Board,type CableType,type Endpoint} from '../../board.ts';
import {portTitle} from '../../portNames.ts';
import {cageOf,fitDone,fitPlan,type FitItem} from '../../fitting.ts';
import type {GuideStep} from '../../learn/howto.ts';
import {FitModeSwitch,useFitMode} from './FitModeSwitch.tsx';

export type FitHandlers={onModule:(e:Endpoint,type:CableType,peer:Endpoint)=>void;onCable:(type:CableType,from:Endpoint)=>void};
export function stepFitPlan(board:Board,step:GuideStep):FitItem[]{if(!step.apply||step.realGear)return [];try{return fitPlan(board,step.apply(board));}catch{return [];}}
export function FitPlan({board,step,done,always,onModule,onCable}:{board:Board;step:GuideStep;done:boolean;/** show copper-only steps too (the learner asked to connect them) */always?:boolean}&FitHandlers){
 const mode=useFitMode();
 /* the list is read once per step: as the learner works, the step's own result shrinks to what is left, and finished rows must stay ticked */
 const items=useMemo(()=>done?[]:stepFitPlan(board,step),[step.id,done]); // eslint-disable-line react-hooks/exhaustive-deps
 const first=items.findIndex(i=>!fitDone(board,i)),from=items.length>12?Math.max(0,Math.min(first-1,items.length-12)):0,shown=items.slice(from,from+12),cages=items.some(i=>i.kind==='module')||items.some(i=>i.kind==='cable'&&[i.a,i.b].some(e=>{const d=at(board,e.device);return d&&cageOf(d,e.port);}));
 if(!items.length||!cages&&!always)return null;
 const nm=(e:Endpoint)=>{const d=at(board,e.device);return d?portTitle(d,e.port):e.port;};
 const next=shown.findIndex(i=>!fitDone(board,i));
 return <section className="fit-plan" aria-label="Modules and cable for this step">
  <h4>{cages?'Modules and cable':'Cables'}</h4>{cages&&<FitModeSwitch/>}
  <ol>{shown.map((i,k)=>{const ok=fitDone(board,i),now=k===next;
   if(i.kind==='module')return <li key={k} className={ok?'ok':now?'now':''}><span className="fp-tick" aria-hidden="true">{ok?'✓':from+k+1}</span><div><b>{i.name}</b> in {nm(i.end)}{!ok&&<small>{i.why}</small>}</div>{!ok&&mode==='manual'&&<button type="button" onClick={()=>onModule(i.end,i.cable,i.peer)}>Fit it</button>}</li>;
   const waiting=mode==='manual'&&shown.slice(0,k).some(p=>p.kind==='module'&&!fitDone(board,p)&&(p.end.device===i.a.device&&p.end.port===i.a.port||p.end.device===i.b.device&&p.end.port===i.b.port));
   return <li key={k} className={ok?'ok':now?'now':''}><span className="fp-tick" aria-hidden="true">{ok?'✓':from+k+1}</span><div><b>{CABLE_TYPES[i.type].label}</b> from {nm(i.a)} to {nm(i.b)}{waiting&&<small>Fit the modules first.</small>}</div>{!ok&&<button type="button" disabled={waiting} onClick={()=>onCable(i.type,i.a)}>Take the cable</button>}</li>;})}</ol>
  {items.length>shown.length&&<p className="fine">{items.filter(i=>fitDone(board,i)).length} of {items.length} done in this step.</p>}
 </section>;
}
