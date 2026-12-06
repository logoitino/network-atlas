/* Structured fibre paths through MPO cassettes (TIA-568.3-D): LC duplex patch cord → cassette (LC front, MPO rear) → MPO trunk →
   cassette → LC cord. Light reaches the far receiver only when the polarity method is consistent (Method A: Type-A trunk + one A-A
   cord; Method B: Type-B trunk + Type-B cassettes; Method C: Type-C pair-flipped trunk), and only if the end-to-end loss
   (fibre attenuation + every mated pair) fits the optic's channel budget. */
import type {Board,Cable,Device} from '../board.ts';
import {PATCH_SPEC} from '../panels.ts';

export type CassetteInfo={cassettes:number;lcPerCassette:number;type:'A'|'B'|'C';mpo:'MPO-12'|'MPO-24'};
/** Cassette geometry of a fibre enclosure (patch model), with per-device overrides `hw.cassetteType`. */
export function cassetteInfo(d:Device):CassetteInfo|undefined{if(d.kind!=='patch')return;const sp=PATCH_SPEC[d.modelKey??''];const cs=sp?.cassettes;if(!cs?.length)return;
 const ov=(d as {hw?:{cassetteType?:'A'|'B'|'C'}}).hw?.cassetteType;return {cassettes:cs.length,lcPerCassette:cs[0].lcDuplex,type:ov??cs[0].polarity,mpo:cs[0].mpo};}
/** MPO adapter panel: MpoN front ↔ MpoN+1 rear (through-run pairs, like LC adapters). */
export const isMpoAdapter=(d:Device)=>d.kind==='patch'&&d.modelKey==='mpo-2u-adapter';
export const mpoPartner=(p:string)=>{const m=/^Mpo(\d+)$/.exec(p);if(!m)return;const n=Number(m[1]);return `Mpo${n%2?n+1:n-1}`;};
export const isMpoPort=(p:string)=>/^Mpo\d+$/.test(p);

/** trunk polarity (Cable.polarity, default B); a duplex cord's polarity (Cable.cordPolarity, default A-B crossover) */
export const trunkType=(c:Cable)=>((c as {polarity?:'A'|'B'|'C'}).polarity)??'B';
export const cordType=(c:Cable)=>((c as {cordPolarity?:'A-B'|'A-A'}).cordPolarity)??'A-B';
/** Far-end LC position for near position `lane`: a Type-B trunk reverses fibre order (1→12) — Type-B cassettes compensate;
    mixing B trunks with A cassettes (or A/C trunks with B cassettes) lands the circuit on the mirrored port. */
export function remapLane(lane:number,lcPerCassette:number,trunk:'A'|'B'|'C',near:'A'|'B'|'C',far:'A'|'B'|'C'):number{const bCas=near==='B'&&far==='B';return (trunk==='B')!==bCas?lcPerCassette+1-lane:lane;}

/** Loss constants (typical, TIA-568.3-D maxima are higher): dB per mated pair / per km. */
export const LOSS={lcPair:0.15,mpoPair:0.35,mmPerKm:3.0,smPerKm:0.4}; /* low-loss LC / MPO mated pairs, OM4 @850 nm, OS2 @1310 nm */
/** Channel insertion-loss budget (dB) of the optic class used at this speed over MM / SM. */
export function opticBudget(speedMbps:number,sm:boolean):number{if(sm)return speedMbps>=100000?3.0:6.3;return speedMbps<=1000?3.56:speedMbps<=10000?2.9:1.9;}
export type FiberPathReport={cassettes:number;trunks:number;lcPairs:number;mpoPairs:number;fibreM:number;lossDb:number;budgetDb:number;marginDb:number;polarityOk:boolean;reason?:string;remapped?:boolean};
/** Evaluate a cassette path: segments (cables, in order) and the patch devices crossed. */
export function evaluatePath(b:Board,segs:Cable[],crossed:{d:Device;kind:'cassette'|'lc'|'mpo'}[],speedMbps:number,remapped:boolean):FiberPathReport{
 let cords=0,flips=0,trunks=0,fibreM=0,sm=false;
 for(const c of segs){const mpo=isMpoPort(c.a.port)||isMpoPort(c.b.port)||/^mpo/i.test(String(c.type??''));const ty=String(c.type??'');if(/os2|sm|lr|dr|fr/i.test(ty))sm=true;
  if(mpo){trunks++;if(trunkType(c)!=='A')flips++;fibreM+=c.lengthM??30;}else{cords++;if(cordType(c)==='A-B')flips++;fibreM+=c.lengthM??3;}}
 const cas=crossed.filter(x=>x.kind==='cassette').length,lcPairs=crossed.filter(x=>x.kind!=='mpo').length,mpoPairs=cas+crossed.filter(x=>x.kind==='mpo').length;
 const lossDb=Math.round((lcPairs*LOSS.lcPair+mpoPairs*LOSS.mpoPair+fibreM/1000*(sm?LOSS.smPerKm:LOSS.mmPerKm))*100)/100,budgetDb=opticBudget(speedMbps,sm),marginDb=Math.round((budgetDb-lossDb)*100)/100;
 const polarityOk=flips%2===1;void cords;
 const reason=!polarityOk?`fibre polarity: transmit lands on transmit across the cassette path (${trunks} MPO trunk${trunks===1?'':'s'}, ${segs.length-trunks} LC cord${segs.length-trunks===1?'':'s'}: ${flips} pair flips — need an odd number; Method A uses one A-A cord, Methods B/C use A-B cords both ends)`
  :marginDb<0?`optical loss ${lossDb} dB exceeds the ${budgetDb} dB channel budget (${lcPairs} LC + ${mpoPairs} MPO mated pairs, ${Math.round(fibreM)} m fibre) — no link`:undefined;
 return {cassettes:cas,trunks,lcPairs,mpoPairs,fibreM:Math.round(fibreM),lossDb,budgetDb,marginDb,polarityOk,...(reason?{reason}:{}),...(remapped?{remapped}:{})};}
