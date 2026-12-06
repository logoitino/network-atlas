/* Ordering details for one installed cable: stocked length (fixed SKUs for DAC/AOC/AEC, patch lengths for cords),
   LC duplex polarity (A-to-B crossed vs A-to-A straight) and MPO end gender. Every change is written to the board,
   so the engine — not this card — decides whether the link comes up; the card shows that verdict. */
import {lengthChoices,orderedLength} from '../../cableSpec';
import {cableLength,lengthLabel,setCableLength} from '../../path/lengths';
import {isLcFiber,CABLE_TYPES} from '../../cabling';
import {linkDetail} from '../../hardware';
import type {Board,Cable} from '../../board';

export function CableOrder({board,cable,onBoard}:{board:Board;cable:Cable;onBoard:(b:Board,msg:string)=>void}){
 const t=cable.type;if(!t)return null;
 const L=cableLength(board,cable),lbl=lengthLabel(L),ch=lengthChoices(t),auto=orderedLength(t,L.meters),picked=cable.lengthM!==undefined&&ch.lengths.includes(cable.lengthM)?cable.lengthM:undefined;
 const fit=picked!==undefined?orderedLength(t,L.meters,picked):auto,ld=linkDetail(board,cable),mpo=/^mpo/.test(t);
 const setField=(patch:Partial<Cable>,msg:string)=>onBoard({...board,cables:board.cables.map(c=>c.id===cable.id?{...c,...patch}:c)},msg);
 return <div className="dnd-cable-order" aria-label="Cable order details">
  <label>Length <select aria-label="Cable length" value={picked??''} onChange={e=>{const v=e.target.value;onBoard(setCableLength(board,cable.id,v===''?undefined:Number(v)),v===''?`${CABLE_TYPES[t].label}: length back to the estimate.`:`${CABLE_TYPES[t].label}: ordered ${v} m.`);}}>
   <option value="">{`Auto — ${auto.lengthM} m${auto.sku?' SKU':''} for ${lbl.text}`}</option>
   {ch.lengths.map(m=><option key={m} value={m}>{m} m{ch.cutToLength?'':' (stocked SKU)'}</option>)}
  </select></label>
  {!fit.fits&&<p className="warn">{`Too short: the run is ${lbl.text}; a ${fit.lengthM} m ${ch.cutToLength?'cord':'SKU'} will not reach without strain.${ch.cutToLength?' Cut a structured run to length instead.':' Pick the next stocked length.'}`}</p>}
  {ch.cutToLength&&L.meters>Math.max(...ch.lengths)&&<p className="fine">Longer than any stocked patch cord: terminate a structured run on site.</p>}
  {isLcFiber(t)&&<label>Duplex polarity <select aria-label="Duplex polarity" value={cable.duplex??'AB'} onChange={e=>setField({duplex:e.target.value as 'AB'|'AA'},e.target.value==='AA'?'A-to-A duplex: Tx lands on Tx at the far end.':'A-to-B duplex (crossed): Tx → Rx.')}>
   <option value="AB">A-to-B (crossed, standard patch cord)</option><option value="AA">A-to-A (straight — Tx meets Tx)</option></select></label>}
  {mpo&&<label>MPO ends <select aria-label="MPO gender" value={cable.mpoGender??'FF'} onChange={e=>setField({mpoGender:e.target.value as 'FF'|'MF'|'MM'},`MPO ends set to ${e.target.value}.`)}>
   <option value="FF">Female–female (unpinned; optic receptacles are pinned)</option><option value="MF">Male–female (pinned one end)</option><option value="MM">Male–male (pinned both ends)</option></select></label>}
  <p className={ld.up?'ok':'warn'}>{ld.up?'Engine: link up.':`Engine: no link — ${ld.reason}`}</p>
 </div>;
}
