/* Link engineering for one cable: medium & standard reach by speed, optical power budget, GPON access budget,
   PoE voltage drop. Values: IEEE 802.3 / ITU-T G.984 / ANSI/TIA-568 / TIA TSB-184-A public figures, reach and optic
   budgets from src/dc/catalog.ts where it has them. Anything not in a standard or the catalogue is marked
   `assumption`. Teaching values — not a certification test. */
import {at,type Board,type Cable,type Device} from '../board.ts';
import {CABLE_TYPES,cableLegRate,portOptic,type CableType} from '../cabling.ts';
import {FIBRE_REACH,FIBRES,LOSS_DEFAULTS,OPTICS,opticForSim,opticReach,type FibreType,type OpticSpec} from '../dc/catalog.ts';
import {portMaxRate,portStat,poePort,boardCopperRate} from '../portTelemetry.ts';
import {linkDetail} from '../hardware.ts';
import {QSFP_OPTICS,isQsfpOptic,qsaInner,spanAmplified} from '../optics.ts';
import {cableLength,ACCESS_LABEL,type AccessKind,type CableLength} from './lengths.ts';
import {CAT8_REACH_M} from '../linkRate.ts';

export type Medium='cat5e'|'cat6'|'cat6a'|'cat8'|'dac'|'aec'|'aoc'|'om3'|'om4'|'om5'|'os2'|'stack'|'wifi';
export type Verdict='pass'|'warn'|'fail'|'unknown';
export const MEDIUM_LABEL:Record<Medium,string>={cat5e:'Cat5e U/UTP',cat6:'Cat6 U/UTP',cat6a:'Cat6A F/UTP',cat8:'Cat8 S/FTP',dac:'Passive DAC twinax',aec:'Active electrical cable',aoc:'Active optical cable',om3:'OM3 multimode',om4:'OM4 multimode',om5:'OM5 multimode',os2:'OS2 single-mode',stack:'Stacking cable',wifi:'Wi-Fi radio'};
/** Category bandwidth (MHz) for the copper insertion-loss note. */
export const COPPER_MHZ:Partial<Record<Medium,number>>={cat5e:100,cat6:250,cat6a:500,cat8:2000};
const r1=(n:number)=>Math.round(n*10)/10,r2=(n:number)=>Math.round(n*100)/100;

// ─────────────────────────────── reach by medium & speed
export type ReachCheck={standard:string;medium:Medium;speedMbps:number;limitM:number;lengthM:number;pct:number;verdict:Verdict;note:string;assumption?:string};
const COPPER_STD=(mbps:number)=>mbps<=100?'100BASE-TX':mbps<=1000?'1000BASE-T':mbps<=2500?'2.5GBASE-T':mbps<=5000?'5GBASE-T':mbps<=10000?'10GBASE-T':mbps<=25000?'25GBASE-T':'40GBASE-T';
/** Twisted-pair channel reach (m) per category and speed; 0 = not specified for that category. */
export function copperReach(m:Medium,mbps:number):{reachM:number;note:string}{
 const std=COPPER_STD(mbps);
 // TIA-568.2-D specifies Category 8 only as a 30 m two-connector channel (citation A113), whatever the rate: the engine enforces 30 m
 if(m==='cat8')return mbps<=40000?{reachM:CAT8_REACH_M,note:`${std} to ${CAT8_REACH_M} m: Cat8 is a ${CAT8_REACH_M} m two-connector channel at any speed (in-row only); use Cat6A for 100 m.`}:{reachM:0,note:`${std} is not a twisted-pair standard.`};
 if(mbps>10000)return {reachM:0,note:`${std} needs Cat8 (${CAT8_REACH_M} m); ${MEDIUM_LABEL[m]} cannot carry it.`};
 if(m==='cat6a')return {reachM:100,note:`${std} to 100 m (90 m permanent link + 10 m cords); 500 MHz.`};
 if(m==='cat6')return mbps<=5000?{reachM:100,note:`${std} to 100 m on Cat6 (250 MHz).`}:{reachM:55,note:'10GBASE-T on Cat6 only to 55 m (37–55 m depending on alien crosstalk, TIA TSB-155): use Cat6A for 100 m.'};
 if(m==='cat5e')return mbps===5000?{reachM:0,note:'5GBASE-T is qualified on Cat6 (Class E) to 100 m; on Cat5e only with alien-crosstalk mitigation — expect a down-shift to 2.5GBASE-T.'}:mbps<=5000?{reachM:100,note:`${std} to 100 m on Cat5e (${mbps>1000?'IEEE 802.3bz 2.5/5GBASE-T was designed for the installed Cat5e base':'100 MHz'}).`}:{reachM:0,note:'10GBASE-T is not specified on Cat5e: use Cat6A (100 m) or fibre.'};
 return {reachM:0,note:'Not a twisted-pair medium.'};
}
/** Direct-attach & active-cable reach, read from the engine's table (optics.ts QSFP_OPTICS.reachM) so the Link budget passes exactly
    what the link engine brings up: passive DAC per rate, AEC ~7 m, AOC per rate (100G 100 m, 400G breakout 30 m). */
export function attachReach(m:Medium,mbps:number):{reachM:number;warnM:number;note:string}{
 if(m==='dac'){const r=mbps>=800000?QSFP_OPTICS.DAC800.reachM:mbps>=400000?QSFP_OPTICS.DAC400.reachM:mbps>=200000?QSFP_OPTICS.DAC200.reachM:mbps>=100000?QSFP_OPTICS.DAC100.reachM:mbps>=40000?QSFP_OPTICS.DAC40.reachM:5;/* IEEE CR PMDs (802.3by/ba/bj/cd) specify passive cable per rate: past that, no SKU and no link — AEC or AOC */return {reachM:r,warnM:r,note:`Passive DAC ${mbps>=800000?`800G ≈ ${r} m`:mbps>=400000?`400GBASE-CR8 ≈ 2–${r} m`:mbps>=200000?`200GBASE-CR4 ≈ ${r} m`:mbps>=100000?`100GBASE-CR4 1–${r} m (RS-FEC)`:mbps>=40000?`40GBASE-CR4 1–${r} m`:`25GBASE-CR 1–${r} m (≥ 3 m needs RS-FEC)`}; longer runs need an AEC (~7 m) or AOC.`};}
 if(m==='aec')return {reachM:7,warnM:7,note:'Active electrical cable (retimed) ≈ 7 m.'};
 if(m==='aoc'){const r=mbps>=400000?QSFP_OPTICS.AOC400.reachM:QSFP_OPTICS.AOC100.reachM;return {reachM:r,warnM:r,note:`${mbps>=400000?'400G breakout':'100G'} AOC: 1–${r} m (fixed-length SKUs); past that, structured fibre with optics.`};}
 return {reachM:0,warnM:0,note:''};
}
/** Reach of a fibre standard on a fibre type (IEEE engineered link lengths from the catalogue). */
export function fibreReachM(standard:string,fibre:FibreType):number|undefined{return FIBRE_REACH.find(r=>r.standard===standard&&r.fibre===fibre)?.reachM;}

function verdictFor(len:number,limit:number,warnM?:number):Verdict{if(!limit)return 'fail';if(len<=limit)return 'pass';if(warnM&&len<=warnM)return 'warn';return 'fail';}
/** Reach check for a medium at a speed (optic given for fibre). */
export function reachCheck(m:Medium,speedMbps:number,lengthM:number,optic?:OpticSpec):ReachCheck{
 const base={medium:m,speedMbps,lengthM:r1(lengthM)};
 const pct=(lim:number)=>lim?Math.round(lengthM/lim*100):999;
 if(m==='cat5e'||m==='cat6'||m==='cat6a'||m==='cat8'){const {reachM,note}=copperReach(m,speedMbps);return {...base,standard:COPPER_STD(speedMbps),limitM:reachM,pct:pct(reachM),verdict:verdictFor(lengthM,reachM),note};}
 if(m==='dac'||m==='aec'||m==='aoc'){const {reachM,warnM,note}=attachReach(m,speedMbps);return {...base,standard:m==='dac'?(speedMbps>=800000?'800G passive DAC':speedMbps>=400000?'400GBASE-CR8':speedMbps>=200000?'200GBASE-CR4':speedMbps>=100000?'100GBASE-CR4':speedMbps>=40000?'40GBASE-CR4':'25GBASE-CR'):m==='aoc'?`${speedMbps/1000}G AOC`:'AEC',limitM:reachM,pct:pct(reachM),verdict:verdictFor(lengthM,reachM,warnM),note};}
 if(m==='om3'||m==='om4'||m==='om5'||m==='os2'){
  const fibre=m.toUpperCase() as FibreType;
  if(!optic)return {...base,standard:'unknown optic',limitM:0,pct:0,verdict:'unknown',note:'No optic identified on this fibre.'};
  const lim=opticReach(optic,fibre),exact=fibreReachM(optic.standard,fibre)!==undefined;
  const note=lim?`${optic.standard} on ${fibre}: ${lim>=1000?`${lim/1000} km`:`${lim} m`}${optic.notes?` (${optic.notes})`:''}.`:`${optic.standard} cannot run on ${fibre} (${FIBRES[fibre].mode}-mode).`;
  return {...base,standard:optic.standard,limitM:lim,pct:pct(lim),verdict:verdictFor(lengthM,lim),note,...(!exact&&lim?{assumption:`${optic.standard} reach on ${fibre} derived from the catalogue default (${optic.reachM} m on ${optic.fibre}).`}:{})};
 }
 if(m==='stack')return {...base,standard:'Stack cable',limitM:3,pct:pct(3),verdict:verdictFor(lengthM,3),note:'Vendor stacking cables ship 0.5–3 m.',assumption:'Stack cable length limit from typical StackWise/VC cable SKUs.'};
 return {...base,standard:'802.11',limitM:0,pct:0,verdict:'unknown',note:'Radio link.'};
}

// ─────────────────────────────── optical power budget
export const ATTENUATION_DB_PER_KM:Record<number,number>={850:3.0,1270:0.4,1310:0.4,1311:0.4,1490:0.3,1550:0.25};
export const dbPerKm=(fibre:FibreType,nm:number)=>FIBRES[fibre].mode==='multi'?3.0:nm>=1500?0.25:nm>=1450?0.3:0.4;
export const CONNECTOR_DB=LOSS_DEFAULTS.connectorDb,CONNECTOR_MAX_DB=0.75,MPO_DB=LOSS_DEFAULTS.mpoConnectorDb,MPO_LOW_DB=0.35,SPLICE_DB=LOSS_DEFAULTS.spliceDb;
export const SPLITTER_DB:Record<number,number>={2:3.7,4:7.3,8:10.5,16:13.8,32:17.5,64:21.0};
export const DESIGN_MARGIN_DB=3;
export type BudgetItem={label:string;db:number};
export type OpticalBudget={standard:string;wavelengthNm:number;fibre:FibreType;lengthM:number;txMinDbm?:number;rxSensDbm?:number;budgetDb:number;items:BudgetItem[];lossDb:number;marginDb:number;requiredMarginDb:number;verdict:Verdict;notes:string[];assumptions:string[]};
export type BudgetInput={standard:string;wavelengthNm:number;budgetDb:number;txMinDbm?:number;rxSensDbm?:number;fibre:FibreType;lengthM:number;connectors?:number;mpoConnectors?:number;splices?:number;splitter?:number;/** loss per MPO pair, when the standard assumes low-loss connectors */mpoDb?:number;/** fibre loss the module's reach is rated on */fibreDbPerKm?:number;/** optical amplifiers make up the fibre loss */amplified?:boolean;requiredMarginDb?:number;assumptions?:string[]};
/** Loss total vs power budget. Short-reach IEEE optics publish a channel insertion-loss allowance that already includes
    penalties (required margin 0); long-reach / outside-plant links keep a 3 dB design margin for repairs and ageing. */
export function opticalBudget(i:BudgetInput):OpticalBudget{
 const km=i.lengthM/1000,att=i.fibreDbPerKm??dbPerKm(i.fibre,i.wavelengthNm),items:BudgetItem[]=[{label:`Fibre ${km<1?`${r1(i.lengthM)} m`:`${r2(km)} km`} × ${att} dB/km @ ${i.wavelengthNm} nm`,db:km*att}];
 if(i.amplified)items.push({label:'Optical amplifiers in the line (they make up the fibre loss)',db:-km*att});
 if(i.connectors)items.push({label:`${i.connectors} × LC/SC connector pair @ ${CONNECTOR_DB} dB`,db:i.connectors*CONNECTOR_DB});
 if(i.mpoConnectors)items.push({label:`${i.mpoConnectors} × MPO pair @ ${i.mpoDb??MPO_DB} dB${i.mpoDb?' (low-loss type)':` (low-loss ${MPO_LOW_DB})`}`,db:i.mpoConnectors*(i.mpoDb??MPO_DB)});
 if(i.splices)items.push({label:`${i.splices} × fusion splice @ ${SPLICE_DB} dB`,db:i.splices*SPLICE_DB});
 if(i.splitter)items.push({label:`1:${i.splitter} splitter`,db:SPLITTER_DB[i.splitter]??10*Math.log10(i.splitter)+2.5});
 const loss=items.reduce((s,x)=>s+x.db,0),req=i.requiredMarginDb??(i.budgetDb>=6?DESIGN_MARGIN_DB:0),margin=i.budgetDb-loss;
 const verdict:Verdict=margin<0?'fail':margin<req?'warn':'pass';
 const notes:string[]=[];
 if(FIBRES[i.fibre].mode==='multi')notes.push('Multimode reach is modal-bandwidth (DMD) limited before it is loss limited: respect the standard reach even with budget left.');
 else if(km>10)notes.push('Long single-mode spans: chromatic dispersion limits NRZ at 1550 nm beyond ~40–80 km without compensation or coherent optics.');
 if(req===0)notes.push('IEEE short-reach budget = channel insertion-loss allowance (penalties already allocated).');
 return {standard:i.standard,wavelengthNm:i.wavelengthNm,fibre:i.fibre,lengthM:r1(i.lengthM),...(i.txMinDbm!==undefined?{txMinDbm:i.txMinDbm}:{}),...(i.rxSensDbm!==undefined?{rxSensDbm:i.rxSensDbm}:{}),budgetDb:r2(i.budgetDb),items:items.map(x=>({label:x.label,db:r2(x.db)})),lossDb:r2(loss),marginDb:r2(margin),requiredMarginDb:req,verdict,notes,assumptions:i.assumptions??[]};
}
/** Budget for a catalogue optic over a fibre run. */
export function opticBudget(o:OpticSpec,fibre:FibreType,lengthM:number,extra:{connectors?:number;mpoConnectors?:number;splices?:number}={}):OpticalBudget{
 const mpo=/^MPO/.test(String(o.connector));
 const sim=o.simKey&&isQsfpOptic(o.simKey)?QSFP_OPTICS[o.simKey]:undefined;
 const assumptions:string[]=[];if(o.approx)assumptions.push(`${o.standard} budget is a representative class value (catalogue approx).`);
 if(sim)assumptions.push('Tx / Rx levels: module typical Tx and DOM low-alarm threshold used as sensitivity proxy.');
 /* IEEE 802.3ba gives 40GBASE-SR4 150 m of OM4 with 1.0 dB of connector loss (1.5 dB channel); on OM3 it is 100 m with 1.5 dB (1.9 dB channel). Corning LAN-1379. */
 const low=o.standard==='40GBASE-SR4'&&fibre!=='OM3';if(low)assumptions.push('40GBASE-SR4 on OM4 assumes low-loss MPO connectors (1.0 dB in total) to reach 150 m.');
 const amplified=spanAmplified(o.simKey??'',lengthM);if(amplified)assumptions.push(`${o.standard} needs optical amplifiers over this distance. The lab assumes they are in the line.`);
 return opticalBudget({standard:o.standard,wavelengthNm:o.wavelengthNm||850,budgetDb:low?1.5:o.budgetDb,...(low?{mpoDb:.5}:{}),...(o.fibreDbPerKm?{fibreDbPerKm:o.fibreDbPerKm}:{}),...(amplified?{amplified}:{}),fibre,lengthM,connectors:extra.connectors??(mpo?0:2),mpoConnectors:extra.mpoConnectors??(mpo?2:0),splices:extra.splices??0,assumptions,...(sim?{txMinDbm:sim.tx,rxSensDbm:sim.lowAlarm}:{})});
}

// ─────────────────────────────── GPON access network (ITU-T G.984.2)
export const GPON_CLASS={'B+':{minDb:13,maxDb:28},'C+':{minDb:17,maxDb:32}} as const;
export type GponBudget=OpticalBudget&{cls:keyof typeof GPON_CLASS;split:number};
export function gponBudget(ospM:number,o:{split?:number;cls?:keyof typeof GPON_CLASS;connectors?:number;splices?:number}={}):GponBudget{
 const split=o.split??32,cls=o.cls??'B+',km=ospM/1000;
 const b=opticalBudget({standard:`GPON class ${cls} (ITU-T G.984.2)`,wavelengthNm:1310,budgetDb:GPON_CLASS[cls].maxDb,fibre:'OS2',lengthM:ospM,connectors:o.connectors??4,splices:o.splices??Math.ceil(km/2)+4,splitter:split,requiredMarginDb:DESIGN_MARGIN_DB,assumptions:['Upstream 1310 nm (worst direction); 4 connector pairs (OLT ODF, splitter in/out, ONT) and a splice every 2 km + 4 assumed.']});
 if(b.lossDb<GPON_CLASS[cls].minDb)b.notes.push(`Loss below the class ${cls} minimum ${GPON_CLASS[cls].minDb} dB: ONT receiver may overload; add an attenuator.`);
 b.notes.push('GPON: 2.488 Gb/s down / 1.244 Gb/s up shared by every ONT on the splitter; max logical reach 20 km.');
 return {...b,cls,split};
}

// ─────────────────────────────── DSL loop (ITU-T G.993.2 VDSL2 17a / G.992.5 ADSL2+), typical attainable downstream
/** Typical attainable downstream rate (Mb/s) on a 0.4–0.5 mm telephone pair; teaching values, line quality varies widely. */
export function dslRateMbps(loopM:number):{vdsl2:number;adsl2:number}{
 const pts:[number,number,number][]=[[0,150,24],[300,100,24],[500,80,23],[1000,50,20],[1500,25,15],[2000,12,10],[3000,4,6],[4000,1,3],[5500,0,1]];
 const at=(i:1|2)=>{for(let k=1;k<pts.length;k++)if(loopM<=pts[k][0]){const [a,b]=[pts[k-1],pts[k]],t=(loopM-a[0])/(b[0]-a[0]);return Math.round((a[i]+(b[i]-a[i])*t)*10)/10;}return 0;};
 return {vdsl2:at(1),adsl2:at(2)};
}
export type AccessBudget={kind:AccessKind;label:string;providerM:number;verdict:Verdict;marginDb?:number;rateMbps?:number;note:string};

// ─────────────────────────────── PoE (IEEE 802.3af/at/bt)
export type PoeClassRow={cls:number;type:1|2|3|4;pseW:number;pdW:number;pseMinV:number;pdMinV:number;pairs:2|4;std:string};
export const POE_CLASSES:PoeClassRow[]=[
 {cls:0,type:1,pseW:15.4,pdW:13,pseMinV:44,pdMinV:37,pairs:2,std:'802.3af (PoE)'},
 {cls:1,type:1,pseW:4,pdW:3.84,pseMinV:44,pdMinV:37,pairs:2,std:'802.3af (PoE)'},
 {cls:2,type:1,pseW:7,pdW:6.49,pseMinV:44,pdMinV:37,pairs:2,std:'802.3af (PoE)'},
 {cls:3,type:1,pseW:15.4,pdW:13,pseMinV:44,pdMinV:37,pairs:2,std:'802.3af (PoE)'},
 {cls:4,type:2,pseW:30,pdW:25.5,pseMinV:50,pdMinV:42.5,pairs:2,std:'802.3at (PoE+)'},
 {cls:5,type:3,pseW:45,pdW:40,pseMinV:50,pdMinV:42.5,pairs:4,std:'802.3bt Type 3 (PoE++)'},
 {cls:6,type:3,pseW:60,pdW:51,pseMinV:50,pdMinV:42.5,pairs:4,std:'802.3bt Type 3 (PoE++)'},
 {cls:7,type:4,pseW:75,pdW:62,pseMinV:52,pdMinV:41.1,pairs:4,std:'802.3bt Type 4 (PoE++)'},
 {cls:8,type:4,pseW:90,pdW:71.3,pseMinV:52,pdMinV:41.1,pairs:4,std:'802.3bt Type 4 (PoE++)'},
];
/** Conductor resistance at 20 °C (Ω/m): 24 AWG 84.2 Ω/km, 23 AWG 66.6 Ω/km (copper, solid). */
export const AWG_OHM_PER_M:Record<22|23|24,number>={22:0.053,23:0.0666,24:0.0842};
/** Typical conductor gauge per category (assumption, conservative: Cat6 is sold as 23 or 24 AWG — 24 assumed; Cat6A 23 AWG). */
export const MEDIUM_AWG:Partial<Record<Medium,23|24|22>>={cat5e:24,cat6:24,cat6a:23,cat8:22};
/** Temperature rise in a 100-cable bundle (°C), TIA TSB-184-A order-of-magnitude per PoE type (assumption). */
export const BUNDLE_RISE_C:Record<1|2|3|4,number>={1:2.5,2:5,3:7.5,4:10};
export type PoeCalc={cls:number;type:number;std:string;pdW:number;pseV:number;lengthM:number;awg:number;pairs:2|4;loopOhm:number;currentA:number;dropV:number;pdV:number;lossW:number;verdict:Verdict;notes:string[];assumptions:string[]};
/** Voltage drop and I²R loss over the channel: I solves P = V·I − I²R; loop R = R_cond·L (2-pair) or R_cond·L/2 (4-pair). */
export function poeDrop(o:{cls:number;lengthM:number;awg?:22|23|24;pdW?:number;bundle?:number;ambientC?:number}):PoeCalc{
 const row=POE_CLASSES.find(r=>r.cls===o.cls)??POE_CLASSES[0],awg=o.awg??24,pd=Math.min(o.pdW??row.pdW,row.pdW);
 const t=(o.ambientC??20)+(o.bundle&&o.bundle>=24?BUNDLE_RISE_C[row.type]*Math.min(1,o.bundle/100):0),k=1+0.00393*(t-20);
 const loop=AWG_OHM_PER_M[awg]*k*o.lengthM*(row.pairs===4?0.5:1),V=row.pseMinV,disc=V*V-4*loop*pd;
 const notes:string[]=[],assumptions=[`PSE at its minimum ${V} V (worst case), ${awg} AWG solid copper at ${r1(t)} °C.`];
 let I:number,verdict:Verdict;
 if(disc<0){I=V/(2*Math.max(loop,1e-6));verdict='fail';notes.push(`Cannot deliver ${pd} W over ${r1(o.lengthM)} m: loop resistance ${r2(loop)} Ω is too high.`);}
 else{I=loop>0?(V-Math.sqrt(disc))/(2*loop):pd/V;verdict='pass';}
 const drop=I*loop,pdV=V-drop;
 if(verdict!=='fail'&&pdV<row.pdMinV){verdict='fail';notes.push(`PD sees ${r1(pdV)} V, below the ${row.pdMinV} V minimum for Type ${row.type}.`);}
 if(o.lengthM>100){verdict='fail';notes.push('PoE is specified over a 100 m channel only: add a PoE extender or a closer switch.');}
 else if(verdict==='pass'&&drop/V>0.1){verdict='warn';notes.push(`Drop ${r1(drop)} V (${Math.round(drop/V*100)} %) — healthy but heavy; shorter run or 23 AWG Cat6A helps.`);}
 if(row.type>=3)notes.push('Type 3/4 in large bundles heats the cable (TIA TSB-184-A): derate length above 45 °C or bundles > 24 cables; prefer Cat6A 23 AWG, smaller bundles, open tray.');
 return {cls:row.cls,type:row.type,std:row.std,pdW:pd,pseV:V,lengthM:r1(o.lengthM),awg,pairs:row.pairs,loopOhm:r2(loop),currentA:r2(I),dropV:r2(drop),pdV:r1(pdV),lossW:r2(I*I*loop),verdict,notes,assumptions};
}

/** Highest PoE class that still passes over this length and gauge (undefined when none does). */
export function maxPoeClassAt(lengthM:number,awg:22|23|24=24):number|undefined{
 for(let cls=8;cls>=0;cls--)if(poeDrop({cls,lengthM,awg}).verdict!=='fail')return cls;
}

// ─────────────────────────────── per-cable link budget
export type LinkBudget={/** Provider access network beyond our hand-off (WAN links only). */access?:AccessBudget;/** Twisted pair trained below the ports' rate (NBASE-T down-shift). */downshift?:{fromMbps:number;toMbps:number;reason:string};cableId:string;medium:Medium;mediumLabel:string;cableType?:CableType;speedMbps:number;duplex:string;reach:ReachCheck;optical?:OpticalBudget;gpon?:GponBudget;poe?:PoeCalc;
 copperNote?:string;verdict:Verdict;notes:string[];assumptions:string[];length:CableLength;optic?:OpticSpec};

export function mediumOfType(t:CableType|undefined,media:'copper'|'fiber',simOptic?:string):Medium{
 switch(t){
  case 'cat5e-ethernet':return 'cat5e';case 'cat6-ethernet':case 'cat6-slim28':return 'cat6';case 'cat6a-sftp':return 'cat6a';case 'mpo12-om5':return 'om5';case 'mpo24-om4':case 'mpo12-lc-harness-om4':return 'om4';case 'os2-armored-osp':case 'mpo12-lc-harness-os2':return 'os2';case 'qsfpp-dac':case 'qsfpdd-4x100g-dac':case 'osfp-2x400g-dac':case 'osfp-8x100g-dac':return 'dac';case 'qsfpdd-aec':case 'osfp-aec':return 'aec';case 'qsfpdd-4x100g-aoc':return 'aoc';case 'cat6a-ethernet':return 'cat6a';case 'cat8-ethernet':return 'cat8';
  case 'om3-lc-lc':return 'om3';case 'om5-lc-lc':return 'om5';
  case 'om4-lc-lc':case 'mpo12-om4':case 'mpo12-om4-apc':case 'mpo16-om4':return 'om4';case 'os2-lc-lc':case 'mpo12-os2':case 'os2-sc-apc':return 'os2';
  case 'sfp28-dac':case 'qsfp28-dac':case 'qsfp56-dac':case 'qsfpdd-dac':case 'qsfp28-4x25g-dac':case 'qsfpdd-2x100g-dac':case 'osfp-dac':return 'dac';
  case 'qsfp28-aoc':return 'aoc';case 'stack-cable':return 'stack';
 }
 if(media==='copper')return 'cat6';
 return simOptic&&/^(LR|LX|ZX|ER|ZR|CWDM4|PSM4)$/.test(simOptic)?'os2':simOptic==='DAC'?'dac':'om4';
}
/** Catalogue optic seated at an active end of a fibre cable (SR/LR resolve by port rate). */
/** `linkMbps`: the speed the link runs at, when the far end is slower than this port (a 25G port with an SR facing a 10G port is 10GBASE-SR). */
export function opticOf(d:Device,port:string,linkMbps=Infinity):OpticSpec|undefined{
 const sim0=portOptic(d,port);if(sim0==='empty')return;
 const inner=qsaInner(sim0);if(inner)return opticForSim(inner,25); /* QSA28: the SFP28 inside sets the standard */
 const sim=sim0;
 const rate=Math.min(portMaxRate(d,port),linkMbps)/1000;
 if(sim==='SR'&&rate<=1)return OPTICS['sfp-1g-sx'];
 if(sim==='LR'&&rate<=1)return OPTICS['sfp-1g-lx'];
 if((sim==='LX'||sim==='ZX')||(sim==='ER'||sim==='ZR'))return opticForSim(sim,rate);
 return opticForSim(sim,rate<=10?10:rate);
}
const worst=(vs:Verdict[]):Verdict=>vs.includes('fail')?'fail':vs.includes('warn')?'warn':vs.every(v=>v==='unknown')?'unknown':'pass';

export function linkBudget(b:Board,c:Cable,len:CableLength=cableLength(b,c)):LinkBudget{
 const x=at(b,c.a.device),y=at(b,c.b.device);
 const active=[[x,c.a.port],[y,c.b.port]].filter(([d])=>d&&(d as Device).kind!=='patch') as [Device,string][];
 const simOptic=active.map(([d,p])=>{const o=portOptic(d,p);return qsaInner(o)??o;})[0];
 const m=mediumOfType(c.type,c.media==='fiber'?'fiber':'copper',simOptic);
 const leg=(cableLegRate(b,c)??Infinity)*1000;
 // Negotiated speed = slower end's line rate (same rule as portStat), without the per-port telemetry cost.
 const up=linkDetail(b,c).up,rates=active.map(([d,p])=>portMaxRate(d,p));
 const opt=active.map(([d,p])=>CABLE_TYPES[c.type??'cat6-ethernet']?.material==='fiber'||c.media==='fiber'?opticOf(d,p,Math.min(...rates,leg)):undefined).find(Boolean);
 // Twisted pair: mGig / NBASE-T negotiates down to the rate the category carries over this length (IEEE 802.3bz).
 const cr=active.length===2?boardCopperRate(b,c,active[0][0],active[0][1],active[1][0],active[1][1]):undefined;
 const speed=cr?cr.mbps:rates.length?Math.min(...rates,leg):1000;
 const duplex=up?'full':'—';
 const poeEnd=c.media==='copper'?active.find(([d,p])=>d.kind==='switch'&&poePort(d,p)):undefined;
 const stats=poeEnd?[(()=>{try{return portStat(b,poeEnd[0],poeEnd[1]);}catch{return undefined;}})()]:[];
 const notes:string[]=[...len.notes,...(cr?.downshifted&&cr.reason?[cr.reason]:[])],assumptions:string[]=[];
 // Optics do not auto-negotiate: a faster optical port facing a slower one needs `speed <slower>` on real gear (noted, not enforced).
 if(c.media==='fiber'&&active.length===2&&!/dac|aoc|aec/i.test(String(c.type??''))&&rates[0]!==rates[1]&&Math.max(...rates)<100000){const fast=rates[0]>rates[1]?active[0]:active[1],cfg=(fast[0].net?.ifaces?.[fast[1]] as {speed?:string}|undefined)?.speed;if(!cfg||cfg==='auto')notes.push(`Optics do not auto-negotiate: set \`speed ${Math.min(...rates)}\` on ${fast[0].name} ${fast[1]} (${Math.max(...rates)/1000}G port facing a ${Math.min(...rates)/1000}G peer) — real hardware keeps the link down until it is set.`);}
 const fibreMedium=m==='om3'||m==='om4'||m==='om5'||m==='os2';
 // A fibre cable to the ISP *is* the provider fibre; a copper hand-off only spans the premises cord.
 const L=len.wan&&fibreMedium?len.meters:len.premisesM;
 const fibre:FibreType|undefined=m==='om3'?'OM3':m==='om4'?'OM4':m==='om5'?'OM5':m==='os2'?'OS2':undefined;
 const reach=reachCheck(m,speed,L,opt);if(reach.assumption)assumptions.push(reach.assumption);
 let optical:OpticalBudget|undefined,poe:PoeCalc|undefined,gpon:GponBudget|undefined,copperNote:string|undefined;
 const ospSplices=len.wan?Math.ceil(len.wan.ospM/2000)+2:0;
 if(fibre&&opt&&opt.fibre!=='copper'&&!len.wan?.gpon){optical=len.wan?opticBudget(opt,fibre,L,{connectors:4,splices:ospSplices}):opticBudget(opt,fibre,L);assumptions.push(...optical.assumptions);if(len.wan)assumptions.push(`Outside plant: 4 connector pairs (ODFs at both ends), ${ospSplices} splices.`);}
 if(COPPER_MHZ[m]){copperNote=`${MEDIUM_LABEL[m]}: ${COPPER_MHZ[m]} MHz category; ${reach.standard} needs ${speed>=10000?'500':speed>=5000?'250 (5GBASE-T assessed)':speed>=2500?'100 (2.5GBASE-T assessed)':'100'} MHz. Insertion loss rises with length and temperature (≈ +0.4 %/°C).`;
  const poeStat=stats.find(s=>s?.poe&&s.poe.status==='delivering')?.poe;
  if(poeStat){const awg=MEDIUM_AWG[m]??24;poe=poeDrop({cls:poeStat.cls,lengthM:L,awg,pdW:poeStat.watts});assumptions.push(`${MEDIUM_LABEL[m]} assumed ${awg} AWG.`);}
 }
 if(len.wan){
  if(len.wan.gpon){gpon=gponBudget(len.wan.ospM+len.wan.dropM);}
  else if(!fibreMedium&&len.wan.access==='fibre'){const isp=speed>=10000?OPTICS['sfp-10g-lr']:OPTICS['sfp-1g-lx'];optical=opticBudget(isp,'OS2',len.wan.ospM+len.wan.dropM,{connectors:4,splices:Math.ceil(len.wan.ospM/2000)+2});
   optical.assumptions.push(`Provider access assumed point-to-point ${isp.standard} on OS2 (no ONT on the board); 4 connector pairs, a splice every 2 km + 2.`);assumptions.push(...optical.assumptions);}
 }
 let access:AccessBudget|undefined;
 if(len.wan){const w=len.wan,providerM=Math.max(0,(w.ospM??0)+(w.dropM??0))||Math.max(0,len.meters-w.handoffM); /* provider plant from the WAN geometry (a copper hand-off's own length is only the cord) */
  if(w.access==='dsl'){const r=dslRateMbps(w.ospM+w.dropM),rate=r.vdsl2||r.adsl2;access={kind:'dsl',label:ACCESS_LABEL.dsl,providerM,rateMbps:rate,verdict:rate>=25?'pass':rate>=10?'warn':'fail',note:`${(providerM/1000).toFixed(2)} km loop: VDSL2 ≈ ${r.vdsl2} Mb/s, ADSL2+ ≈ ${r.adsl2} Mb/s downstream (typical; noise and bridged taps lower it).`};}
  else if(w.access==='coax')access={kind:'coax',label:ACCESS_LABEL.coax,providerM,verdict:'pass',note:'Amplified HFC plant: distance is not the limit; the provider tier and node sharing set the rate (DOCSIS 3.1 up to ~1–10 Gb/s shared).'};
  else{const ob=gpon??optical;access={kind:w.access,label:ACCESS_LABEL[w.access],providerM,verdict:ob?.verdict??'unknown',...(ob?{marginDb:ob.marginDb}:{}),note:ob?`${ob.standard}: ${ob.lossDb} dB loss of ${ob.budgetDb} dB, margin ${ob.marginDb} dB.`:'No optical budget.'};}}
 const verdict=worst([reach.verdict,optical?.verdict??'pass',gpon?.verdict??'pass',poe?.verdict??'pass',access?.verdict==='unknown'?'pass':access?.verdict??'pass']);
 return {...(access?{access}:{}),...(cr?.downshifted?{downshift:{fromMbps:cr.nominalMbps,toMbps:cr.mbps,reason:cr.reason??''}}:{}),cableId:c.id,medium:m,mediumLabel:MEDIUM_LABEL[m],...(c.type?{cableType:c.type}:{}),speedMbps:speed,duplex,reach,...(optical?{optical}:{}),...(gpon?{gpon}:{}),...(poe?{poe}:{}),...(copperNote?{copperNote}:{}),verdict,notes,assumptions:[...new Set(assumptions)],length:len,...(opt?{optic:opt}:{})};
}
