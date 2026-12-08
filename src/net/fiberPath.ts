/* Structured fibre paths through MPO cassettes (TIA-568.3-D): LC duplex patch cord → cassette (LC front, MPO rear) → MPO trunk →
   cassette → LC cord. Light reaches the far receiver only when the polarity method is consistent (Method A: Type-A trunk + one A-A
   cord; Method B: Type-B trunk + Type-B cassettes; Method C: Type-C pair-flipped trunk), and only if the end-to-end loss
   (fibre attenuation + every mated pair) fits the optic's channel budget. */
import type {Board,Cable,Device} from '../board.ts';
import {portTitle} from '../portNames.ts';
import {PATCH_SPEC} from '../panels.ts';

export type CassetteInfo={cassettes:number;lcPerCassette:number;type:'A'|'B'|'C';mpo:'MPO-12'|'MPO-24';/** breakout cassette (MPO-8/16 → 4/8 LC duplex, fibres paired 1-12, 2-11 …) for parallel optics; 0 = pair-wise 12-fibre cassette */breakoutLanes:number};
/** Cassette geometry of a fibre enclosure (patch model), with per-device overrides `hw.cassetteType`. */
export function cassetteInfo(d:Device):CassetteInfo|undefined{if(d.kind!=='patch')return;const sp=PATCH_SPEC[d.modelKey??''];const cs=sp?.cassettes;if(!cs?.length)return;
 const hw=(d as {hw?:{cassetteType?:'A'|'B'|'C';cassetteKind?:'pairwise'|'breakout-4xLC'|'breakout-8xLC'}}).hw;const kind=hw?.cassetteKind??'pairwise';
 return {cassettes:cs.length,lcPerCassette:cs[0].lcDuplex,type:hw?.cassetteType??cs[0].polarity,mpo:cs[0].mpo,breakoutLanes:kind==='breakout-4xLC'?4:kind==='breakout-8xLC'?8:0};}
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

/** Loss planning values per component grade (dB per mated pair; dB/km). Sources:
    - TIA-568.3-D: ≤ 0.75 dB per mated connector pair (component conformance, any connector), multimode ≤ 3.0 dB/km at 850 nm,
      single-mode inside plant ≤ 1.0 dB/km.
    - Vendor standard grade (datasheet max): LC duplex 0.3 dB; MPO/MTP multimode 0.5 dB, single-mode APC 0.75 dB.
    - Vendor low-loss / "Elite" grade: MPO/MTP ≤ 0.35 dB (US Conec MTP Elite benchmark, matched by Corning/Panduit low-loss MPO),
      ultra-low-loss LC ≈ 0.15 dB; cabled OS2 ≈ 0.4 dB/km at 1310 nm. */
export type FiberGrade='tia-max'|'standard'|'low-loss';
export const LOSS_GRADES:Record<FiberGrade,{lcPair:number;mpoPairMm:number;mpoPairSm:number;mmPerKm:number;smPerKm:number;source:string}>={
 'tia-max':{lcPair:0.75,mpoPairMm:0.75,mpoPairSm:0.75,mmPerKm:3.0,smPerKm:1.0,source:'TIA-568.3-D component maxima (0.75 dB per mated pair; 3.0 dB/km MM @850 nm; 1.0 dB/km SM inside plant)'},
 'standard':{lcPair:0.3,mpoPairMm:0.5,mpoPairSm:0.75,mmPerKm:3.0,smPerKm:0.4,source:'vendor standard grade maxima (LC 0.3 dB, MPO MM 0.5 dB, MPO SM APC 0.75 dB)'},
 'low-loss':{lcPair:0.15,mpoPairMm:0.35,mpoPairSm:0.35,mmPerKm:3.0,smPerKm:0.4,source:'vendor low-loss grade (ultra-low-loss LC ≈ 0.15 dB, MPO/MTP Elite ≤ 0.35 dB)'}};
/** kept for callers: the low-loss figures */
export const LOSS={lcPair:0.15,mpoPair:0.35,mmPerKm:3.0,smPerKm:0.4};
/** Board-wide design grade ("design to TIA max / vendor low-loss"), default low-loss. */
export const gradeOf=(b:Board):FiberGrade=>((b as {fiberGrade?:FiberGrade}).fiberGrade)??'low-loss';
/** IEEE 802.3 maximum channel insertion loss per PHY and fibre grade (allowance between the two module interfaces), with the
    supported reach. `src` names where each row was checked; `verified:false` rows are from memory of the clause and unconfirmed.
    Sources: TIA-TSB-6000 application table as excerpted by TREND Networks ("Fibre Optic Cabling Loss Limits Explained");
    DTECH ("Fibre Optic Loss Budget"); DYSFiber ("How to Build a Loss Budget for 400G Links", from the TIA FOTC tables). */
export type PhyRow={phy:string;clause:string;om3?:{m:number;db:number};om4?:{m:number;db:number};os2?:{m:number;db:number};verified:boolean;src:string;note?:string};
export const PHY_BUDGETS:PhyRow[]=[
 {phy:'1000BASE-SX',clause:'802.3 cl. 38',om3:{m:550,db:3.56},om4:{m:550,db:3.56},verified:false,src:'from memory (50 µm 500 MHz·km row)'},
 {phy:'10GBASE-SR',clause:'802.3ae cl. 52',om3:{m:300,db:2.6},om4:{m:400,db:2.9},verified:true,src:'DTECH'},
 {phy:'25GBASE-SR',clause:'802.3by cl. 112',om3:{m:70,db:1.8},om4:{m:100,db:1.9},verified:true,src:'TSB-6000 via TREND'},
 {phy:'40GBASE-SR4',clause:'802.3ba cl. 86',om3:{m:100,db:1.9},om4:{m:150,db:1.5},verified:true,src:'TSB-6000 via TREND; DTECH'},
 {phy:'100GBASE-SR4',clause:'802.3bm cl. 95',om3:{m:70,db:1.8},om4:{m:100,db:1.9},verified:true,src:'TSB-6000 via TREND',note:'DTECH lists 1.9 dB for OM3; TSB-6000 says 1.8 dB'},
 {phy:'100GBASE-SR10',clause:'802.3ba cl. 86',om3:{m:100,db:1.9},om4:{m:150,db:1.5},verified:true,src:'TSB-6000 via TREND'},
 {phy:'200GBASE-SR4',clause:'802.3cd cl. 138',om3:{m:70,db:1.8},om4:{m:100,db:1.9},verified:true,src:'TSB-6000 via TREND'},
 {phy:'400GBASE-SR8',clause:'802.3cm cl. 138',om3:{m:70,db:1.8},om4:{m:100,db:1.9},verified:true,src:'DYSFiber (TIA FOTC)'},
 {phy:'400GBASE-SR4.2',clause:'802.3cm cl. 150',om3:{m:70,db:1.7},om4:{m:100,db:1.8},verified:true,src:'DYSFiber (TIA FOTC); OM5 150 m 2.0 dB'},
 {phy:'400GBASE-SR4',clause:'802.3db cl. 167',om3:{m:60,db:1.7},om4:{m:100,db:1.8},verified:true,src:'TSB-6000 via TREND'},
 {phy:'10GBASE-LR',clause:'802.3ae cl. 52',os2:{m:10000,db:6.2},verified:true,src:'DTECH'},
 {phy:'25GBASE-LR',clause:'802.3cc cl. 114',os2:{m:10000,db:6.3},verified:false,src:'from memory'},
 {phy:'100GBASE-LR4',clause:'802.3ba cl. 88',os2:{m:10000,db:6.3},verified:true,src:'DTECH'},
 {phy:'100GBASE-DR',clause:'802.3cd cl. 140',os2:{m:500,db:3.0},verified:false,src:'from memory'},
 {phy:'400GBASE-DR4',clause:'802.3bs cl. 124',os2:{m:500,db:3.0},verified:true,src:'DYSFiber (TIA FOTC)'},
 {phy:'400GBASE-FR4',clause:'802.3cu cl. 151',os2:{m:2000,db:4.0},verified:true,src:'DYSFiber (TIA FOTC)'}];
export type FibreGradeName='om3'|'om4'|'os2';
/** The PHY a link of this speed most likely runs over this fibre (parallel optics when the path carries MPO trunks). */
export function phyFor(speedMbps:number,sm:boolean,parallel:boolean,hint=''):PhyRow{const f=(n:string)=>PHY_BUDGETS.find(x=>x.phy===n)!;
 if(sm){if(/lr/i.test(hint))return speedMbps<=10000?f('10GBASE-LR'):speedMbps<=25000?f('25GBASE-LR'):f('100GBASE-LR4');if(/fr/i.test(hint))return f('400GBASE-FR4');
  return speedMbps<=10000?f('10GBASE-LR'):speedMbps<=25000?f('25GBASE-LR'):speedMbps<=100000?(parallel?f('100GBASE-DR'):f('100GBASE-LR4')):parallel?f('400GBASE-DR4'):f('400GBASE-FR4');}
 return speedMbps<=1000?f('1000BASE-SX'):speedMbps<=10000?f('10GBASE-SR'):speedMbps<=25000?f('25GBASE-SR'):speedMbps<=40000?f('40GBASE-SR4'):speedMbps<=100000?f('100GBASE-SR4'):speedMbps<=200000?f('200GBASE-SR4'):f('400GBASE-SR8');}
/** Budget row for the fibre grade actually installed (OM3 if any segment is OM3, else OM4; OS2 for single-mode). */
export const gradeRow=(r:PhyRow,g:FibreGradeName)=>g==='os2'?r.os2:g==='om3'?(r.om3??r.om4):(r.om4??r.om3);
/** Channel insertion-loss budget (dB) of the optic class used at this speed over MM (OM4) / SM. */
export function opticBudget(speedMbps:number,sm:boolean,parallel=true):number{const r=phyFor(speedMbps,sm,parallel);return gradeRow(r,sm?'os2':'om4')?.db??1.9;}
export type FiberPathReport={dirty?:string[];grade:FiberGrade;phy:string;fibre:FibreGradeName;notes:string[];cassettes:number;trunks:number;lcPairs:number;mpoPairs:number;fibreM:number;lossDb:number;budgetDb:number;marginDb:number;polarityOk:boolean;reason?:string;remapped?:boolean};
/** Evaluate a cassette path: segments (cables, in order) and the patch devices crossed. */
export function evaluatePath(b:Board,segs:Cable[],crossed:{d:Device;kind:'cassette'|'lc'|'mpo'}[],speedMbps:number,remapped:boolean,breakout?:{lanes:number;lane:number}):FiberPathReport{
 const dirtyEnds=segs.flatMap(c=>[c.a,c.b]).filter(e=>{const d=b.devices.find(x=>x.id===e.device);return !!d&&!!(d as {hw?:{dirty?:Record<string,boolean>}}).hw?.dirty?.[e.port];});
 let cords=0,flips=0,trunks=0,fibreM=0,sm=false;
 for(const c of segs){const mpo=isMpoPort(c.a.port)||isMpoPort(c.b.port)||/^mpo/i.test(String(c.type??''));const ty=String(c.type??'');if(/os2|sm|lr|dr|fr/i.test(ty))sm=true;
  if(mpo){trunks++;if(trunkType(c)!=='A')flips++;fibreM+=c.lengthM??30;}else{cords++;if(cordType(c)==='A-B')flips++;fibreM+=c.lengthM??3;}}
 const cas=crossed.filter(x=>x.kind==='cassette').length,lcPairs=crossed.filter(x=>x.kind!=='mpo').length,mpoPairs=cas+crossed.filter(x=>x.kind==='mpo').length;
 const grade=gradeOf(b),G=LOSS_GRADES[grade],phy=phyFor(speedMbps,sm,trunks>0,segs.map(c=>String(c.type??'')).join(' '));
 const fg:FibreGradeName=sm?'os2':segs.some(c=>/om3/i.test(String(c.type??''))||(c as {fibre?:string}).fibre==='om3')?'om3':'om4',row=gradeRow(phy,fg)??{m:Infinity,db:1.9};
 const lossDb=Math.round((dirtyEnds.length*0.75+lcPairs*G.lcPair+mpoPairs*(sm?G.mpoPairSm:G.mpoPairMm)+fibreM/1000*(sm?G.smPerKm:G.mmPerKm))*100)/100,budgetDb=row.db,marginDb=Math.round((budgetDb-lossDb)*100)/100;
 const notes=[...(dirtyEnds.length?[`Dirty connector on ${dirtyEnds.map(e=>{const dv=b.devices.find(x=>x.id===e.device);return dv?portTitle(dv,e.port):e.port;}).join(', ')}: fails IEC 61300-3-35 end-face inspection, +0.75 dB per contaminated mated pair — inspect & clean.`]:[]),`Design grade: ${grade} — ${G.source}.`,`Channel budget ${row.db} dB: IEEE ${phy.clause} ${phy.phy} on ${fg.toUpperCase()} up to ${row.m} m (${phy.verified?'checked: '+phy.src:'UNVERIFIED — '+phy.src}${phy.note?'; '+phy.note:''}).`];
 // a breakout cassette pairs fibres 1-12, 2-11 … so a Type-B trunk from the parallel optic plus an A-B cord (or A trunk + A-A cord) is the working combination
 const polarityOk=breakout?(breakout.lanes>0&&flips%2===0):flips%2===1;void cords;const overReach=fibreM>row.m;
 const reason=breakout&&!breakout.lanes?'a pair-wise 12-fibre cassette cannot break out a parallel optic: its LC pairs join two transmit (or two receive) lanes — use an MPO-8 → 4 × LC breakout cassette'
  :breakout&&breakout.lane>breakout.lanes?`LC ${breakout.lane} is dark: the breakout cassette carries only ${breakout.lanes} lanes`
  :!polarityOk&&breakout?`fibre polarity: a breakout cassette needs a Type-B trunk with A-B cords (or Type-A with A-A) — transmit lands on transmit`
  :!polarityOk?`fibre polarity: transmit lands on transmit across the cassette path (${trunks} MPO trunk${trunks===1?'':'s'}, ${segs.length-trunks} LC cord${segs.length-trunks===1?'':'s'}: ${flips} pair flips — need an odd number; Method A uses one A-A cord, Methods B/C use A-B cords both ends)`
  :overReach?`${Math.round(fibreM)} m exceeds the ${row.m} m ${phy.phy} reach on ${fg.toUpperCase()} (modal bandwidth) — no link`
  :marginDb<0?`optical loss ${lossDb} dB${dirtyEnds.length?' (incl. dirty connectors)':''} exceeds the ${budgetDb} dB ${phy.phy} channel budget (${lcPairs} LC + ${mpoPairs} MPO mated pairs, ${Math.round(fibreM)} m fibre) — no link`:undefined;
 return {...(dirtyEnds.length?{dirty:dirtyEnds.map(e=>e.device+'|'+e.port)}:{}),grade,phy:phy.phy,fibre:fg,notes,cassettes:cas,trunks,lcPairs,mpoPairs,fibreM:Math.round(fibreM),lossDb,budgetDb,marginDb,polarityOk,...(reason?{reason}:{}),...(remapped?{remapped}:{})};}
