/* Whole-board "Lengths & reach" schedule: every cable with its length, speed, reach use and optical / PoE margin,
   plus CSV export. Pure data here; the React table is LinkTable.tsx. */
import {at,type Board} from '../board.ts';
import {CABLE_TYPES,cableLabel} from '../cabling.ts';
import {withBoardCache} from '../hardware.ts';
import {portLabel} from './portNames.ts';
import {cableDescription} from './describe.ts';
import {cableLength,type LengthBasis} from './lengths.ts';
import {linkBudget,type Verdict} from './budget.ts';

export type LinkRow={cableId:string;from:string;fromId:string;fromPort:string;to:string;toId:string;toPort:string;type:string;typeKey:string;
 /** Our cable's length (m). On an ISP link that is the hand-off cord only. */lengthM:number;premisesM:number;
 /** Provider access beyond the demarc (ISP links): its medium and length; copper reach never applies to it. */providerM?:number;access?:string;accessNote?:string;
 basis:LengthBasis;/** measured / geometry / typical — anything but measured is an estimate. */confidence:'measured'|'geometry'|'typical';speedMbps:number;standard:string;limitM:number;reachPct:number;marginDb?:number;poeDropV?:number;verdict:Verdict;note:string};


/** One row per cable, in board order. Never throws. */
export function linkTable(b:Board):LinkRow[]{
 return withBoardCache(b,()=>b.cables.map(c=>{
  const x=at(b,c.a.device),y=at(b,c.b.device),L=cableLength(b,c);
  let bud:ReturnType<typeof linkBudget>|undefined;try{bud=linkBudget(b,c,L);}catch{bud=undefined;}
  const r=bud?.reach,ob=bud?.gpon??bud?.optical,margin=ob?.marginDb;
  const why=():string=>{if(!bud)return '';
   if(r&&r.verdict==='fail')return r.note;
   if(ob?.verdict==='fail')return `Optical loss ${ob.lossDb} dB exceeds the ${ob.budgetDb} dB budget`;
   if(bud.poe?.verdict==='fail')return bud.poe.notes[0]??'PoE cannot be delivered';
   if(bud.access?.verdict==='fail')return `Provider access: ${bud.access.note}`;
   if(r&&r.verdict==='warn')return `Marginal: ${L.premisesM.toFixed(1)} m is past the ${r.limitM} m nominal ${r.standard} reach`;
   if(ob?.verdict==='warn')return `Marginal: optical margin ${ob.marginDb} dB, below the ${ob.requiredMarginDb} dB design margin (${ob.standard})`;
   if(bud.poe?.verdict==='warn')return `Marginal: PoE drop ${bud.poe.dropV} V (${Math.round(bud.poe.dropV/bud.poe.pseV*100)} % of ${bud.poe.pseV} V)`;
   if(bud.access?.verdict==='warn')return `Marginal: provider access — ${bud.access.note}`;
   return L.synthetic?'Estimated (synthesized floor plan)':'';};
  const wan=L.wan;
  return {cableId:c.id,from:x?.name??c.a.device,fromId:c.a.device,fromPort:x?portLabel(b,x,c.a.port):c.a.port,to:y?.name??c.b.device,toId:c.b.device,toPort:y?portLabel(b,y,c.b.port):c.b.port,
   type:cableDescription(b,c,L),typeKey:c.type??c.media,lengthM:wan?wan.handoffM:L.meters,premisesM:L.premisesM,
   ...(wan&&bud?.access?{providerM:bud.access.providerM,access:bud.access.label,accessNote:bud.access.note}:{}),
   basis:L.basis,confidence:L.confidence??'typical',speedMbps:bud?.speedMbps??0,standard:r?.standard?(wan&&r.lengthM>L.premisesM?`${r.standard} (end-to-end to the POP)`:r.standard):'',limitM:r?.limitM??0,reachPct:r?.limitM?r.pct:0,
   ...(margin!==undefined?{marginDb:margin}:{}),...(bud?.poe?{poeDropV:bud.poe.dropV}:{}),verdict:bud?.verdict??'unknown',note:why()};
 }));
}

export const LINK_COLUMNS:[keyof LinkRow,string][]=[['from','From'],['fromPort','From port'],['to','To'],['toPort','To port'],['type','Cable'],['lengthM','Our cable (m)'],['basis','Length basis'],['confidence','Length confidence'],['access','Provider access'],['providerM','Provider access (m)'],['speedMbps','Speed (Mb/s)'],['standard','Standard'],['limitM','Reach limit (m)'],['reachPct','Reach used (%)'],['marginDb','Optical margin (dB)'],['poeDropV','PoE drop (V)'],['verdict','Verdict'],['note','Note']];
const esc=(v:unknown)=>{const s=v===undefined?'':String(v);return /[",\n]/.test(s)?`"${s.replace(/"/g,'""')}"`:s;};
/** RFC 4180 CSV (header + one line per cable). */
export function linkTableCsv(rows:LinkRow[]):string{
 return [LINK_COLUMNS.map(c=>c[1]).join(','),...rows.map(r=>LINK_COLUMNS.map(([k])=>esc(r[k])).join(','))].join('\n')+'\n';
}
/** Summary counts for a header line. */
export function linkTableSummary(rows:LinkRow[]){
 const by=(v:Verdict)=>rows.filter(r=>r.verdict===v).length;
 const copper=rows.filter(r=>/^cat/.test(r.typeKey)||r.typeKey==='copper').reduce((s,r)=>s+r.lengthM,0);
 const fibre=rows.filter(r=>CABLE_TYPES[r.typeKey as keyof typeof CABLE_TYPES]?.material==='fiber'||r.typeKey==='fiber').reduce((s,r)=>s+r.lengthM,0);
 return {estimated:rows.filter(r=>r.confidence==='typical').length,links:rows.length,pass:by('pass'),warn:by('warn'),fail:by('fail'),copperM:Math.round(copper),fibreM:Math.round(fibre)};
}
