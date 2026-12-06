/* What to order for one installed cable: the run (measured, or estimated from geometry / typical) and the stock length
   that covers it, from the cable family's stocked lengths (src/cableSpec.ts lengthChoices). Shared by the cable card
   (ui/dnd/CableOrder.tsx) and the Path tool so both always say the same thing. */
import type {Board,Cable} from '../board.ts';
import type {CableType} from '../cabling.ts';
import {lengthChoices} from '../cableSpec.ts';
import {cableLength,lengthLabel,type CableLength} from './lengths.ts';

export type OrderPlan={runM:number;runText:string;confidence:'measured'|'geometry'|'typical';badge:string;length:CableLength;
 choices:number[];cutToLength:boolean;picked?:number;stock?:number;autoLabel:string;fits:boolean;note?:string};

export function orderPlan(b:Board,c:Cable):OrderPlan|undefined{
 const t=c.type as CableType|undefined;if(!t)return;
 const ch=lengthChoices(t);
 // A stocked length in Cable.lengthM is the ordered SKU; any other value is a measured run.
 const picked=c.lengthM!==undefined&&ch.lengths.includes(c.lengthM)?c.lengthM:undefined;
 const L=cableLength(b,picked!==undefined?{...c,lengthM:undefined}:c),lbl=lengthLabel(L),conf=L.confidence??'typical';
 const runM=L.wan?L.wan.handoffM:L.premisesM,runText=lbl.text.replace(/^≈ /,''),approx=conf==='measured'?'':'≈ ';
 const stock=ch.lengths.find(m=>m+.05>=runM);
 const autoLabel=stock!==undefined?`Auto: ${stock} m ${ch.cutToLength?'stock cord':'SKU'} for a ${approx}${runText} run`:ch.cutToLength?`Auto: cut to length — the ${approx}${runText} run is longer than any stock cord`:`Auto: no SKU spans the ${approx}${runText} run (longest ${Math.max(...ch.lengths)} m)`;
 const fits=picked!==undefined?picked+.05>=runM:stock!==undefined||ch.cutToLength;
 const note=stock===undefined?(ch.cutToLength?'Longer than any stocked patch cord: terminate a structured run on site.':'Longer than any stocked SKU of this cable: use an AOC or structured fibre with optics.'):undefined;
 return {runM,runText,confidence:conf,badge:lbl.badge,length:L,choices:ch.lengths,cutToLength:ch.cutToLength,...(picked!==undefined?{picked}:{}),...(stock!==undefined?{stock}:{}),autoLabel,fits,...(note?{note}:{})};
}
