/* Ordering details for one installed cable: stocked length (fixed SKUs for DAC/AOC/AEC, patch lengths for cords),
   LC duplex polarity (A-to-B crossed vs A-to-A straight) and MPO end gender. Every change is written to the board,
   so the engine — not this card — decides whether the link comes up; the card shows that verdict. */
import {setCableLength} from '../../path/lengths';
import {lengthChoices} from '../../cableSpec';
import {orderPlan} from '../../path/order';
import {isLcFiber,CABLE_TYPES} from '../../cabling';
import {linkDetail} from '../../hardware';
import type {Board,Cable} from '../../board';
import {useState} from 'react';
import {LOSS_GRADES,gradeOf,type FiberGrade} from '../../net/fiberPath';

export function CableOrder({board,cable,onBoard}:{board:Board;cable:Cable;onBoard:(b:Board,msg:string)=>void}){
 const t=cable.type;if(!t)return null;
 const P=orderPlan(board,cable);if(!P)return null;
 const custom=(lengthChoices(t) as {custom?:{min:number;max:number;step:number}}).custom;
 const picked=P.picked,ld=linkDetail(board,cable),mpo=/^mpo/.test(t);
 const setField=(patch:Partial<Cable>,msg:string)=>onBoard({...board,cables:board.cables.map(c=>c.id===cable.id?{...c,...patch}:c)},msg);
 return <div className="dnd-cable-order" aria-label="Cable order details">
  <label>Length <select aria-label="Cable length" value={picked??''} onChange={e=>{const v=e.target.value;onBoard(setCableLength(board,cable.id,v===''?undefined:Number(v)),v===''?`${CABLE_TYPES[t].label}: length back to the estimate.`:`${CABLE_TYPES[t].label}: ordered ${v} m.`);}}>
   <option value="">{P.autoLabel}</option>
   {P.choices.map(m=><option key={m} value={m}>{m} m{P.cutToLength?'':' (stocked SKU)'}</option>)}
  </select></label>
  <p className="fine">{`Run ${P.confidence==='measured'?`${P.runText} (measured)`:`≈ ${P.runText} — ${P.badge}`}`}{picked!==undefined?` · ordered ${picked} m`:''}</p>
  {(P.cutToLength||custom)&&<CustomLength key={cable.id} value={cable.lengthM} min={custom?.min} step={custom?.step} max={custom?.max??(t.startsWith('cat')?100:300)} onSet={m=>onBoard(setCableLength(board,cable.id,m),m===undefined?`${CABLE_TYPES[t].label}: length back to the estimate.`:`${CABLE_TYPES[t].label}: cut to ${m} m${mpo?' (made-to-order MPO trunk)':''}.`)}/>}
  {!P.fits&&picked!==undefined&&<p className="warn">{`Too short: the run is ${P.runText}; a ${picked} m ${P.cutToLength?'cord':'SKU'} will not reach without strain.${P.cutToLength?' Cut a structured run to length instead.':' Pick the next stocked length.'}`}</p>}
  {P.note&&<p className="fine">{P.note}</p>}
  {isLcFiber(t)&&<label>Duplex polarity <select aria-label="Duplex polarity" value={cable.cordPolarity??'A-B'} onChange={e=>setField({cordPolarity:e.target.value as 'A-B'|'A-A'},e.target.value==='A-A'?'A-to-A duplex: Tx lands on Tx at the far end.':'A-to-B duplex (crossed): Tx → Rx.')}>
   <option value="A-B">A-to-B (crossed, standard patch cord)</option><option value="A-A">A-to-A (straight — Tx meets Tx)</option></select></label>}
  {mpo&&<label>MPO ends <select aria-label="MPO gender" value={cable.mpoGender??'FF'} onChange={e=>setField({mpoGender:e.target.value as 'FF'|'MF'|'MM'},`MPO ends set to ${e.target.value}.`)}>
   <option value="FF">Female–female (unpinned; optic receptacles are pinned)</option><option value="MF">Male–female (pinned one end)</option><option value="MM">Male–male (pinned both ends)</option></select></label>}
  {CABLE_TYPES[t].media==='fiber'&&CABLE_TYPES[t].material==='fiber'&&<label>Fibre design grade (whole lab) <select aria-label="Fibre design grade" value={gradeOf(board)} onChange={e=>onBoard({...board,fiberGrade:e.target.value as FiberGrade} as Board,`Fibre loss budgets now use ${e.target.value==='tia-max'?'TIA-568.3 maximum':e.target.value==='standard'?'standard':'low-loss'} connector and fibre values.`)}>
   {(Object.keys(LOSS_GRADES) as FiberGrade[]).map(g=><option key={g} value={g}>{g==='tia-max'?`TIA-568.3 maximum (${LOSS_GRADES[g].lcPair} dB / mated pair)`:g==='standard'?`Standard (${LOSS_GRADES[g].lcPair} dB / LC pair)`:`Low-loss (${LOSS_GRADES[g].lcPair} dB / LC pair)`}</option>)}</select></label>}
  <p className={ld.up?'ok':'warn'}>{ld.up?'Engine: link up.':`Engine: no link — ${ld.reason}`}</p>
 </div>;
}

/** Measured / cut-to-length entry (structured runs and MPO trunks are made to order, up to the media's limit). */
function CustomLength({value,max,min=0.1,step=0.5,onSet}:{value?:number;max:number;min?:number;step?:number;onSet:(m:number|undefined)=>void}){
 const [v,setV]=useState(value!==undefined?String(value):'');
 const n=Number(v),bad=v!==''&&(!Number.isFinite(n)||n<min||n>max);
 return <label>Custom length (m) <span className="row"><input aria-label="Custom cable length" type="number" min={min} max={max} step={step} value={v} onChange={e=>setV(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!bad)onSet(v===''?undefined:Math.round(n*10)/10);}}/><button type="button" disabled={bad} onClick={()=>onSet(v===''?undefined:Math.round(n*10)/10)}>Set</button></span>{bad&&<small className="warn">{min}–{max} m</small>}</label>;
}
