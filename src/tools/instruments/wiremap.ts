/* Twisted-pair wiremap from the two terminations of a cable (dependency-free: the cabling engine imports it). */
import type {Cable,WireEnd} from '../../board.ts';

// ───────────────────────────────────────── wiremap
/** TIA-568 pair → pins (pair 1 = 4/5 blue, 2 = 1/2 orange in T568B, 3 = 3/6 green in T568B, 4 = 7/8 brown). */
export const PAIR_PINS:Record<1|2|3|4,[number,number]>={1:[4,5],2:[1,2],3:[3,6],4:[7,8]};
export const PAIR_COLOUR:Record<1|2|3|4,string>={1:'blue',2:'orange',3:'green',4:'brown'};
export type WiremapPin={pinA:number;pinB:number|null;short?:boolean};
export type WiremapFault={kind:'open'|'short'|'reversed'|'crossed'|'split'|'untwisted';pair?:number;pins?:number[];end?:'a'|'b';text:string};
export type Wiremap={pins:WiremapPin[];faults:WiremapFault[];crossover:boolean;ok:boolean;summary:string};
const FACTORY:WireEnd={scheme:'T568B'};
/** Termination of one cable end (factory-made patch cords are T568B both ends). */
export const wireEndOf=(c:Cable,end:'a'|'b'):WireEnd=>(c.wiring?.[end]??FACTORY);
/** Pin-to-pin continuity across one cable from its two terminations. A/B mixed = crossover (pairs 2 and 3 swap). */
export function wiremapOf(ends:WireEnd[]):Wiremap{
 const faults:WiremapFault[]=[];const map=new Map<number,number|null>();for(let p=1;p<=8;p++)map.set(p,p);
 const schemes=ends.map(e=>e.scheme),crossover=schemes.filter(s=>s==='T568A').length%2===1;
 if(crossover){map.set(1,3);map.set(2,6);map.set(3,1);map.set(6,2);faults.push({kind:'crossed',pair:2,pins:[1,2,3,6],text:'Crossed pairs 1,2 ↔ 3,6 (T568A at one end, T568B at the other): a crossover cord — auto-MDIX links it, but it fails a straight-through permanent-link wiremap.'});}
 const shorts=new Set<number>();
 ends.forEach((e,i)=>{if(!e.fault||!e.pair)return;const [p,q]=PAIR_PINS[e.pair],end=i===0?'a':'b',col=PAIR_COLOUR[e.pair];
  if(e.fault==='open'){for(const x of [p,q])if(i===0)map.set(x,null);else for(const [k,v] of map)if(v===x)map.set(k,null);faults.push({kind:'open',pair:e.pair,pins:[p,q],end,text:`Open on pair ${e.pair} (${col}, pins ${p}/${q}) at the ${end.toUpperCase()} end: a conductor did not seat in its IDC / plug contact.`});}
  if(e.fault==='short'){shorts.add(p);shorts.add(q);faults.push({kind:'short',pair:e.pair,pins:[p,q],end,text:`Short between pins ${p} and ${q} (pair ${e.pair}, ${col}) at the ${end.toUpperCase()} end.`});}
  if(e.fault==='reversed'){const sw=(x:number)=>x===p?q:x===q?p:x;if(i===0){const vp=map.get(p),vq=map.get(q);map.set(p,vq??null);map.set(q,vp??null);}else for(const [k,v] of map)if(v!==null)map.set(k,sw(v));faults.push({kind:'reversed',pair:e.pair,pins:[p,q],end,text:`Reversed pair ${e.pair} (${col}): pins ${p} and ${q} are swapped at the ${end.toUpperCase()} end (tip/ring reversal).`});}
  if(e.fault==='split')faults.push({kind:'split',pair:e.pair,pins:[3,6],end,text:`Split pair at the ${end.toUpperCase()} end: pin-to-pin continuity is correct, but pins 3/6 use conductors from two different twisted pairs — fails NEXT (crosstalk), invisible to a simple continuity tester.`});
  if((e.untwistMm??0)>13)faults.push({kind:'untwisted',end,text:`${e.untwistMm} mm of untwisted pair at the ${end.toUpperCase()} end (TIA-568.2-D allows ≤ 13 mm): NEXT and return loss margins drop.`});
 });
 const pins:WiremapPin[]=[...map].map(([pinA,pinB])=>({pinA,pinB,...(shorts.has(pinA)?{short:true}:{})}));
 const hard=faults.filter(f=>f.kind==='open'||f.kind==='short'||f.kind==='reversed');
 const ok=!faults.some(f=>f.kind!=='untwisted');
 return {pins,faults,crossover,ok,summary:hard.length?`FAIL — ${hard.map(f=>f.kind).join(', ')}`:faults.some(f=>f.kind==='split')?'Pin continuity OK (split pair — see NEXT)':crossover?'Crossover wiring (A/B)':'Wiremap PASS (straight-through)'};
}
/** Link-layer effect of a termination fault (engine hook): open/short/reversed pairs stop 1000BASE-T and faster. */
export function wiringProblem(c:Cable):string{
 if(!c.wiring)return '';const w=wiremapOf([wireEndOf(c,'a'),wireEndOf(c,'b')]);
 const f=w.faults.find(x=>x.kind==='open'||x.kind==='short'||x.kind==='reversed');
 return f?`Wiremap fault: ${f.text} The link does not come up (1000BASE-T and faster use all four pairs).`:'';
}

