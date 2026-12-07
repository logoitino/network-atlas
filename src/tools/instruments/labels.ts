/* Label maker: TIA-606-C identifiers for both ends of every cable (same text on both labels, within 300 mm of the
   termination). Reuses the project's TIA-606 end codes ("<floor><space>.<cabinet>-<U>:<port>"). */
import type {Board} from '../../board.ts';
import {autoLabelCables} from '../../learn/procedures.ts';
import {SIMULATED} from './common.ts';

export type LabelPrint={cableId:string;text:string;a:string;b:string;existing:boolean};
/** Preview the labels the tool would print (existing labels kept). */
export function previewLabels(b:Board,ids?:readonly string[]):{labels:LabelPrint[];simulated:string}{
 const auto=autoLabelCables({...b,cables:b.cables.map(c=>({...c,label:undefined}))}).board;
 const labels=b.cables.filter(c=>!ids||ids.includes(c.id)).map(c=>{const t=c.label??auto.cables.find(x=>x.id===c.id)?.label??'';const [a,z]=t.split(' / ');return {cableId:c.id,text:t,a:a??t,b:z??t,existing:Boolean(c.label)};});
 return {labels,simulated:SIMULATED};
}
/** Print and apply: every unlabelled cable (or just `ids`) gets its TIA-606-C label on both ends. */
export function printLabels(b:Board,ids?:readonly string[]):{board:Board;printed:number}{
 if(!ids){const r=autoLabelCables(b);return {board:r.board,printed:r.labelled};}
 const p=previewLabels(b,ids).labels.filter(l=>!l.existing);
 return {board:{...b,cables:b.cables.map(c=>{const l=p.find(x=>x.cableId===c.id);return l?{...c,label:l.text}:c;})},printed:p.length};
}
