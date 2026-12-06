/* Cable construction detail per cable type: jacket fire rating, conductor AWG, shielding, jacket colour,
   outside diameter, bend radius, connectors (gender/polish), fibre core, DAC gauge by length, PoE bundling.
   Public sources: TIA-568.2-D / 568.3-D, TIA-598-D (fibre colours), NEC 800/770 (CM/CMR/CMP, OFNR/OFNP),
   IEC 60332/61034 (LSZH), TIA TSB-184-A (PoE bundling), SFF-8402/8665 (DAC). Vendor-typical values are marked approx. */
import {CABLE_TYPES,CABLE_STYLE,type CableType} from './cabling.ts';

export type JacketRating='CM'|'CMR'|'CMP'|'LSZH'|'OFNR'|'OFNP'|'OFN-LSZH';
export type Shielding='U/UTP'|'F/UTP'|'U/FTP'|'S/FTP'|'twinax'|'none';
export type ConnectorEnd={name:string;gender:'male'|'female';polish?:'UPC'|'APC';boot?:string};
export type CableSpec={
 type:CableType;label:string;family:'copper'|'fiber'|'twinax'|'aoc'|'stack';standard:string;
 jacket:{default:JacketRating;options:JacketRating[];colour:string;colourNote:string};
 awg?:{patch:number[];note?:string;byLengthM?:{maxM:number;awg:number}[]};
 shielding:Shielding;odMm:number;bendRadius:{installedMm:number;patchMm:number;rule:string};
 connectors:[ConnectorEnd,ConnectorEnd];core?:string;fibres?:number;maxLengthM:number;
 poe?:string;notes:string[];approx?:boolean;
};
const COPPER_JACKETS:JacketRating[]=['CM','CMR','CMP','LSZH'],FIBRE_JACKETS:JacketRating[]=['OFNR','OFNP','OFN-LSZH'];
const JACKET_TXT:Record<JacketRating,string>={CM:'CM — general purpose (NEC 800), one floor',CMR:'CMR — riser (vertical shafts, UL 1666)',CMP:'CMP — plenum (air-handling spaces, NFPA 262)',LSZH:'LSZH — low smoke zero halogen (IEC 60332-3 / 61034, common in EU and data halls)',OFNR:'OFNR — optical fibre nonconductive riser',OFNP:'OFNP — optical fibre nonconductive plenum','OFN-LSZH':'LSZH fibre jacket (IEC)'};
const RJ45:ConnectorEnd={name:'RJ-45 8P8C plug',gender:'male'};
const LCU=(boot:string):ConnectorEnd=>({name:'LC duplex',gender:'male',polish:'UPC',boot});
const POE_BUNDLE='TSB-184-A: Type 3/4 PoE (60–90 W) heats bundles — keep bundles ≤ 24 cables or use 23/22 AWG Cat6A; temperature rise must stay ≤ 15 °C above ambient (IEEE 802.3bt assumes ≤ 100-cable bundles at 45 °C).';
const cu=(type:CableType,standard:string,awg:number[],sh:Shielding,od:number,maxM:number,extra:Partial<CableSpec>={}):CableSpec=>({type,label:CABLE_TYPES[type].label,family:'copper',standard,
 jacket:{default:'CMR',options:COPPER_JACKETS,colour:CABLE_STYLE[type].color,colourNote:'No standard colour for copper; sites colour-code by function (e.g. blue data, yellow uplink, green crossover/console).'},
 awg:{patch:awg,note:'Solid conductors in horizontal cable; stranded in patch cords. 28 AWG slim cords: shorter channel (≈ 15 m cord limit per TSB-184-A derating).'},
 shielding:sh,odMm:od,bendRadius:{installedMm:Math.round(od*(sh==='U/UTP'?4:8)),patchMm:Math.round(od*1),rule:sh==='U/UTP'?'Installed: ≥ 4 × OD (TIA-568.2-D UTP); patch cords ≥ 1 × OD':'Installed: ≥ 8 × OD for screened/shielded cable; patch cords ≥ 1 × OD'},
 connectors:[RJ45,RJ45],maxLengthM:maxM,poe:POE_BUNDLE,notes:[],...extra});
const fib=(type:CableType,standard:string,core:string,colour:string,od:number,maxM:number,conn:[ConnectorEnd,ConnectorEnd],fibres:number,extra:Partial<CableSpec>={}):CableSpec=>({type,label:CABLE_TYPES[type].label,family:'fiber',standard,
 jacket:{default:'OFNR',options:FIBRE_JACKETS,colour,colourNote:'TIA-598-D jacket colours: yellow OS2, orange OM1/OM2, aqua OM3/OM4 (erika violet OM4 in parts of Europe), lime green OM5.'},
 shielding:'none',odMm:od,bendRadius:{installedMm:Math.max(od*10,30),patchMm:od<=2.1?7.5:Math.round(od*10),rule:'≥ 10 × OD under no load (≈ 30 mm for a 2 mm cord); bend-insensitive (G.657.A / BIMMF) fibre tolerates 7.5 mm'},
 connectors:conn,core,fibres,maxLengthM:maxM,notes:[],...extra});
const dac=(type:CableType,standard:string,ends:string,byLen:{maxM:number;awg:number}[],od:number,maxM:number):CableSpec=>({type,label:CABLE_TYPES[type].label,family:'twinax',standard,
 jacket:{default:'CM',options:['CM','LSZH'],colour:CABLE_STYLE[type].color,colourNote:'Black PVC/LSZH jacket is typical.'},
 awg:{patch:[...new Set(byLen.map(r=>r.awg))],byLengthM:byLen,note:'Thinner gauge (30 AWG) for short reaches, thicker (26/24 AWG) for longer passive DAC.'},
 shielding:'twinax',odMm:od,bendRadius:{installedMm:Math.round(od*10),patchMm:Math.round(od*5),rule:'Twinax: ≥ 5–10 × OD; never kink near the module head'},
 connectors:[{name:ends,gender:'male'},{name:ends,gender:'male'}],maxLengthM:maxM,notes:['Fixed length, factory terminated; no optics, no DOM.'],approx:true});

export const CABLE_SPEC:Record<CableType,CableSpec>={
 'cat5e-ethernet':cu('cat5e-ethernet','TIA-568.2-D Category 5e (100 MHz)',[24,26],'U/UTP',5.2,100,{notes:['1G / 2.5G / 5GBASE-T to 100 m; not rated for 10GBASE-T.']}),
 'cat6-ethernet':cu('cat6-ethernet','TIA-568.2-D Category 6 (250 MHz)',[23,24,28],'U/UTP',6.1,100,{notes:['10GBASE-T only to ~55 m.']}),
 'cat6a-ethernet':cu('cat6a-ethernet','TIA-568.2-D Category 6A (500 MHz)',[23,26,28],'U/UTP',7.5,100,{notes:['10GBASE-T to 100 m; F/UTP variants for alien-crosstalk/noisy spaces.','Preferred for PoE++ (Type 3/4) in large bundles.']}),
 'cat8-ethernet':cu('cat8-ethernet','TIA-568.2-D Category 8 (2000 MHz)',[22,24],'S/FTP',7.2,30,{notes:['25G/40GBASE-T, 30 m channel (two connectors).']}),
 'om3-lc-lc':fib('om3-lc-lc','TIA-492AAAC OM3 (2000 MHz·km @850 nm)','50/125 µm multimode','#18c3d1',2,300,[LCU('beige/aqua'),LCU('beige/aqua')],2),
 'om4-lc-lc':fib('om4-lc-lc','TIA-492AAAD OM4 (4700 MHz·km @850 nm)','50/125 µm multimode','#12a5b8',2,400,[LCU('aqua'),LCU('aqua')],2),
 'om5-lc-lc':fib('om5-lc-lc','TIA-492AAAE OM5 (wideband 850–953 nm)','50/125 µm wideband multimode','#84cc16',2,400,[LCU('lime'),LCU('lime')],2),
 'os2-lc-lc':fib('os2-lc-lc','ITU-T G.652.D / G.657.A1 OS2','9/125 µm single-mode','#d9a400',2,10000,[LCU('blue (UPC)'),LCU('blue (UPC)')],2,{notes:['APC (green, 8° angled) LC is used on PON and some DCI links; never mate APC to UPC.']}),
 'mpo12-om4':fib('mpo12-om4','IEC 61754-7 MPO-12, OM4','50/125 µm multimode','#8e44ad',3,150,[{name:'MPO-12',gender:'female',polish:'UPC'},{name:'MPO-12',gender:'female',polish:'UPC'}],12,{notes:['Pinned (male) ports on transceivers and cassettes take unpinned (female) cords.','Polarity Type B (key-up to key-up) for SR4 direct links.']}),
 'mpo12-os2':fib('mpo12-os2','IEC 61754-7 MPO-12 APC, OS2','9/125 µm single-mode','#c99a00',3,2000,[{name:'MPO-12',gender:'female',polish:'APC',boot:'green'},{name:'MPO-12',gender:'female',polish:'APC',boot:'green'}],12,{notes:['Single-mode MPO is always APC (green boot).']}),
 'mpo16-om4':fib('mpo16-om4','IEC 61754-7-2 MPO-16 (offset key), OM4','50/125 µm multimode','#7c3aed',3.2,100,[{name:'MPO-16',gender:'female',polish:'UPC'},{name:'MPO-16',gender:'female',polish:'UPC'}],16,{notes:['MPO-16 has an offset key and does not mate MPO-12.']}),
 'sfp28-dac':dac('sfp28-dac','SFF-8402 SFP28, 25GBASE-CR (IEEE 802.3by)','SFP28 plug',[{maxM:2,awg:30},{maxM:3,awg:28},{maxM:5,awg:26}],4.5,5),
 'qsfp28-dac':dac('qsfp28-dac','SFF-8665 QSFP28, 100GBASE-CR4 (IEEE 802.3bj)','QSFP28 plug',[{maxM:2,awg:30},{maxM:3,awg:28},{maxM:5,awg:26}],6,5),
 'qsfp56-dac':dac('qsfp56-dac','SFF-8665 QSFP56, 200GBASE-CR4 (IEEE 802.3cd)','QSFP56 plug',[{maxM:1.5,awg:30},{maxM:3,awg:26}],6.5,3),
 'qsfpdd-dac':dac('qsfpdd-dac','QSFP-DD MSA, 400GBASE-CR8','QSFP-DD plug',[{maxM:1,awg:30},{maxM:2.5,awg:26}],8,2.5),
 'os2-sc-apc':fib('os2-sc-apc','ITU-T G.657.A2 bend-insensitive OS2 drop, SC/APC (IEC 61754-4)','9/125 µm single-mode','#e3b800',3,20000,[{name:'SC/APC simplex',gender:'male',polish:'APC',boot:'green'},{name:'SC/APC simplex',gender:'male',polish:'APC',boot:'green'}],1,{notes:['Simplex: one fibre carries 1490 nm down and 1310 nm up (WDM).','Green connector = APC (8° angled); never mate to a blue UPC adapter.','Outdoor/indoor drop: G.657.A2 tolerates 7.5 mm bends around skirting and corners.']}),
 'osfp-dac':dac('osfp-dac','OSFP MSA, 800G (8 × 100G PAM4) passive copper','OSFP plug',[{maxM:1,awg:30},{maxM:2,awg:26}],8.5,2),
 'qsfp28-4x25g-dac':dac('qsfp28-4x25g-dac','100GBASE-CR4 to 4 × 25GBASE-CR breakout','QSFP28 head / SFP28 legs',[{maxM:2,awg:30},{maxM:3,awg:28},{maxM:5,awg:26}],6,5),
 'qsfpdd-2x100g-dac':dac('qsfpdd-2x100g-dac','QSFP-DD to 2 × QSFP28 breakout','QSFP-DD head / QSFP28 legs',[{maxM:1,awg:30},{maxM:2.5,awg:26}],8,2.5),
 'qsfp28-aoc':{type:'qsfp28-aoc',label:CABLE_TYPES['qsfp28-aoc'].label,family:'aoc',standard:'100G AOC (SR4 optics integrated, SFF-8665 heads)',jacket:{default:'OFNR',options:['OFNR','OFNP','OFN-LSZH'],colour:CABLE_STYLE['qsfp28-aoc'].color,colourNote:'Usually aqua or orange.'},shielding:'none',odMm:3,bendRadius:{installedMm:30,patchMm:30,rule:'≥ 30 mm; the fibre is permanently attached'},connectors:[{name:'QSFP28 head',gender:'male'},{name:'QSFP28 head',gender:'male'}],core:'50/125 µm OM3/OM4 (integrated)',fibres:8,maxLengthM:100,notes:['No field connectors to clean; lengths 1–100 m.','Lighter and thinner than DAC beyond ~3 m.'],approx:true},
 'stack-cable':{type:'stack-cable',label:CABLE_TYPES['stack-cable'].label,family:'stack',standard:'Vendor stacking cable (Cisco StackWise-480/1T/160, Juniper VC QSFP+ DAC)',jacket:{default:'CM',options:['CM','LSZH'],colour:CABLE_STYLE['stack-cable'].color,colourNote:'Vendor black/grey.'},shielding:'twinax',odMm:7,bendRadius:{installedMm:70,patchMm:35,rule:'≥ 5 × OD'},connectors:[{name:'Stack connector',gender:'male'},{name:'Stack connector',gender:'male'}],maxLengthM:3,notes:['0.5 / 1 / 3 m lengths.'],approx:true},
};
export const cableSpec=(t:CableType):CableSpec=>CABLE_SPEC[t];
/** Label/value rows for an inspector tooltip. */
export function cableSpecLines(t:CableType):[string,string][]{
 const s=CABLE_SPEC[t],out:[string,string][]=[['Standard',s.standard],['Jacket',`${JACKET_TXT[s.jacket.default]} (also ${s.jacket.options.filter(o=>o!==s.jacket.default).join(', ')})`],['Colour',`${s.jacket.colour} — ${s.jacket.colourNote}`]];
 if(s.awg)out.push(['Conductor',s.awg.byLengthM?s.awg.byLengthM.map(r=>`${r.awg} AWG ≤ ${r.maxM} m`).join(' · '):`${s.awg.patch.join(' / ')} AWG`]);
 out.push(['Shielding',s.shielding],['Outside diameter',`≈ ${s.odMm} mm`],['Bend radius',`${s.bendRadius.installedMm} mm installed · ${s.bendRadius.patchMm} mm patch (${s.bendRadius.rule})`]);
 out.push(['Connectors',s.connectors.map(c=>`${c.name} ${c.gender}${c.polish?` ${c.polish}`:''}${c.boot?` (${c.boot} boot)`:''}`).join(' ↔ ')]);
 if(s.core)out.push(['Fibre core',`${s.core}${s.fibres?` · ${s.fibres} fibres`:''}`]);
 out.push(['Max length',s.maxLengthM>=1000?`${s.maxLengthM/1000} km`:`${s.maxLengthM} m`]);
 if(s.poe)out.push(['PoE bundling',s.poe]);
 for(const n of s.notes)out.push(['Note',n]);
 if(s.approx)out.push(['Accuracy','Vendor-typical values (approximate)']);
 return out;
}
/** Gauge of a DAC of this length (SFF/vendor-typical). */
export function dacAwg(t:CableType,lengthM:number):number|undefined{const r=CABLE_SPEC[t].awg?.byLengthM;return r?.find(x=>lengthM<=x.maxM)?.awg;}
