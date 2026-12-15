/* Cable construction detail per cable type: jacket fire rating, conductor AWG, shielding, jacket colour,
   outside diameter, bend radius, connectors (gender/polish), fibre core, DAC gauge by length, PoE bundling.
   Public sources: TIA-568.2-D / 568.3-D, TIA-598-D (fibre colours), NEC 800/770 (CM/CMR/CMP, OFNR/OFNP),
   IEC 60332/61034 (LSZH), TIA TSB-184-A (PoE bundling), SFF-8402/8665 (DAC). Vendor-typical values are marked approx. */
import {CABLE_TYPES,CABLE_STYLE,type CableType} from './cabling.ts';
import {QSFP_OPTICS} from './optics.ts';
import {CAT8_REACH_M} from './linkRate.ts';
/* One table: DAC / AOC Max length is the link engine's reach (optics.ts QSFP_OPTICS.reachM), so the tooltip, the SKU list and the
   engine cannot drift (contradiction sweep optics-cabling-1/-4). Read lazily: the spec table is built on first use. */
const R=(k:keyof typeof QSFP_OPTICS)=>QSFP_OPTICS[k].reachM;
/** Ordinary fibre cords: ≥ 10 × OD and never under 25 mm for a 2-fibre cord under no load (TIA-568.3-D); 20 × OD while pulling
    (GR-20 / ICEA-640, citation A336). Only bend-insensitive fibre (G.657.A2/B3, BIMMF) tolerates 7.5 mm. */
export const FIBRE_CORD_MIN_BEND_MM=25,BEND_INSENSITIVE_MM=7.5;
/** Slim 28 AWG cords: higher DC resistance, so they are patching-only and derated; the lab stocks them only to this length (m). */
export const SLIM28_MAX_M=10;

export type JacketRating='CM'|'CMR'|'CMP'|'LSZH'|'OFNR'|'OFNP'|'OFN-LSZH'|'OSP-PE';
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
const JACKET_TXT:Record<JacketRating,string>={'OSP-PE':'Outside-plant UV-resistant PE — not listed for indoor use (NEC 770: transition to a listed OFNR/OFNP cable within 50 ft / 15 m of the building entry)',CM:'CM — general purpose (NEC 800), one floor',CMR:'CMR — riser (vertical shafts, UL 1666)',CMP:'CMP — plenum (air-handling spaces, NFPA 262)',LSZH:'LSZH — low smoke zero halogen (IEC 60332-3 / 61034, common in EU and data halls)',OFNR:'OFNR — optical fibre nonconductive riser',OFNP:'OFNP — optical fibre nonconductive plenum','OFN-LSZH':'LSZH fibre jacket (IEC)'};
const RJ45:ConnectorEnd={name:'RJ-45 8P8C plug',gender:'male'};
const LCU=(boot:string):ConnectorEnd=>({name:'LC duplex',gender:'male',polish:'UPC',boot});
const POE_BUNDLE='TSB-184-A: Type 3/4 PoE (60–90 W) heats bundles — keep bundles ≤ 24 cables or use 23/22 AWG Cat6A; temperature rise must stay ≤ 15 °C above ambient (IEEE 802.3bt assumes ≤ 100-cable bundles at 45 °C).';
const cu=(type:CableType,standard:string,awg:number[],sh:Shielding,od:number,maxM:number,extra:Partial<CableSpec>={}):CableSpec=>({type,label:CABLE_TYPES[type].label,family:'copper',standard,
 jacket:{default:'CMR',options:COPPER_JACKETS,colour:CABLE_STYLE[type].color,colourNote:'No standard colour for copper; sites colour-code by function (e.g. blue data, yellow uplink, green crossover/console).'},
 awg:{patch:awg,note:`Solid conductors in horizontal cable; stranded in patch cords. 28 AWG slim cords are derated (higher DC resistance): patching only, ≤ ${SLIM28_MAX_M} m.`},
 shielding:sh,odMm:od,bendRadius:{installedMm:Math.round(od*(sh==='U/UTP'?4:8)),patchMm:Math.round(od*1),rule:sh==='U/UTP'?'Installed: ≥ 4 × OD (TIA-568.2-D UTP); patch cords ≥ 1 × OD':'Installed: ≥ 8 × OD for screened/shielded cable; patch cords ≥ 1 × OD'},
 connectors:[RJ45,RJ45],maxLengthM:maxM,poe:POE_BUNDLE,notes:[],...extra});
const fib=(type:CableType,standard:string,core:string,colour:string,od:number,maxM:number,conn:[ConnectorEnd,ConnectorEnd],fibres:number,extra:Partial<CableSpec>={}):CableSpec=>({type,label:CABLE_TYPES[type].label,family:'fiber',standard,
 jacket:{default:'OFNR',options:FIBRE_JACKETS,colour,colourNote:'TIA-598-D jacket colours: yellow OS2, orange OM1/OM2, aqua OM3/OM4 (erika violet OM4 in parts of Europe), lime green OM5.'},
 shielding:'none',odMm:od,bendRadius:{installedMm:Math.max(od*10,30),patchMm:Math.max(Math.round(od*10),FIBRE_CORD_MIN_BEND_MM),rule:`≥ 10 × OD and ≥ ${FIBRE_CORD_MIN_BEND_MM} mm under no load (TIA-568.3-D), 20 × OD while pulling; only bend-insensitive fibre (G.657.A2/B3, BIMMF) tolerates ${BEND_INSENSITIVE_MM} mm`},
 connectors:conn,core,fibres,maxLengthM:maxM,notes:[],...extra});
const dac=(type:CableType,standard:string,ends:string,byLen:{maxM:number;awg:number}[],od:number,maxM:number):CableSpec=>({type,label:CABLE_TYPES[type].label,family:'twinax',standard,
 jacket:{default:'CM',options:['CM','LSZH'],colour:CABLE_STYLE[type].color,colourNote:'Black PVC/LSZH jacket is typical.'},
 awg:{patch:[...new Set(byLen.map(r=>r.awg))],byLengthM:byLen,note:'Thinner gauge (30 AWG) for short reaches, thicker (26/24 AWG) for longer passive DAC.'},
 shielding:'twinax',odMm:od,bendRadius:{installedMm:Math.round(od*10),patchMm:Math.round(od*5),rule:'Twinax: ≥ 5–10 × OD; never kink near the module head'},
 connectors:[{name:ends,gender:'male'},{name:ends,gender:'male'}],maxLengthM:maxM,notes:['Fixed length, factory terminated; no optics, no DOM.'],approx:true});

/* Built on first use: cabling.ts → … → cableSpec.ts can be reached while cabling.ts is still initialising, so the
   table must not read CABLE_TYPES / CABLE_STYLE at module load. */
let SPEC_TABLE:Record<CableType,CableSpec>|undefined;
const specTable=():Record<CableType,CableSpec>=>SPEC_TABLE??=({
 'cat5e-ethernet':cu('cat5e-ethernet','TIA-568.2-D Category 5e (100 MHz)',[24,26],'U/UTP',5.2,100,{notes:['1G / 2.5G / 5GBASE-T to 100 m; not rated for 10GBASE-T.']}),
 'cat6-ethernet':cu('cat6-ethernet','TIA-568.2-D Category 6 (250 MHz)',[23,24,28],'U/UTP',6.1,100,{notes:['10GBASE-T only to ~55 m.']}),
 'cat6a-ethernet':cu('cat6a-ethernet','TIA-568.2-D Category 6A (500 MHz)',[23,26,28],'U/UTP',7.5,100,{notes:['10GBASE-T to 100 m; F/UTP variants for alien-crosstalk/noisy spaces.','Preferred for PoE++ (Type 3/4) in large bundles.']}),
 'cat8-ethernet':cu('cat8-ethernet','TIA-568.2-D Category 8 (2000 MHz)',[22,24],'S/FTP',7.2,CAT8_REACH_M,{notes:[`25G/40GBASE-T, ${CAT8_REACH_M} m channel (two connectors).`]}),
 'om3-lc-lc':fib('om3-lc-lc','TIA-492AAAC OM3 (2000 MHz·km @850 nm)','50/125 µm multimode','#18c3d1',2,300,[LCU('beige/aqua'),LCU('beige/aqua')],2),
 'om4-lc-lc':fib('om4-lc-lc','TIA-492AAAD OM4 (4700 MHz·km @850 nm)','50/125 µm multimode','#12a5b8',2,400,[LCU('aqua'),LCU('aqua')],2),
 'om5-lc-lc':fib('om5-lc-lc','TIA-492AAAE OM5 (wideband 850–953 nm)','50/125 µm wideband multimode','#84cc16',2,400,[LCU('lime'),LCU('lime')],2),
 'os2-lc-lc':fib('os2-lc-lc','ITU-T G.652.D / G.657.A1 OS2','9/125 µm single-mode','#d9a400',2,10000,[LCU('blue (UPC)'),LCU('blue (UPC)')],2,{notes:['APC (green, 8° angled) LC is used on PON and some DCI links; never mate APC to UPC.']}),
 'mpo12-om4':fib('mpo12-om4','IEC 61754-7 MPO-12, OM4','50/125 µm multimode','#8e44ad',3,150,[{name:'MPO-12',gender:'female',polish:'UPC'},{name:'MPO-12',gender:'female',polish:'UPC'}],12,{notes:['Pinned (male) ports on transceivers and cassettes take unpinned (female) cords.','Polarity Type B (key-up to key-up) for SR4 direct links.']}),
 /* 800G twin-port multimode (OSFP-800G-2VSR4 class) and Arista 400G-VSR4 use angled MPO-12 on multimode, which does not mate the flat (UPC) MPO-12 of
    40G / 100G-SR4 (secondary summary citing the Arista 800G Optics FAQ) */
 'mpo12-om4-apc':fib('mpo12-om4-apc','IEC 61754-7 MPO-12 APC, OM4','50/125 µm multimode','#12a5b8',3,100,[{name:'MPO-12',gender:'female',polish:'APC',boot:'green'},{name:'MPO-12',gender:'female',polish:'APC',boot:'green'}],12,{notes:['Angled (APC, 8°, green) MPO-12 on multimode: 800G twin-port VR/SR optics and 400G-VSR4. Never mate it to a flat (UPC) MPO-12 of a 40G/100G-SR4 optic.','Polarity Type B (key-up to key-up) for direct links.','The lab stocks the angled trunk in OM4 only: the OM3 / OM5 reaches on these optics are their ratings on those fibres, not a cable you can pick here.']}),
 'mpo12-os2':fib('mpo12-os2','IEC 61754-7 MPO-12 APC, OS2','9/125 µm single-mode','#c99a00',3,2000,[{name:'MPO-12',gender:'female',polish:'APC',boot:'green'},{name:'MPO-12',gender:'female',polish:'APC',boot:'green'}],12,{notes:['Single-mode MPO is always APC (green boot).']}),
 'mpo16-om4':fib('mpo16-om4','IEC 61754-7-2 MPO-16 (offset key), OM4','50/125 µm multimode','#7c3aed',3.2,100,[{name:'MPO-16',gender:'female',polish:'APC'},{name:'MPO-16',gender:'female',polish:'APC'}],16,{notes:['MPO-16 has an offset key and does not mate MPO-12.','400GBASE-SR8 QSFP-DD/OSFP modules (e.g. Cisco QDD-400G-SR8-S) use an MPO-16 APC (8° angled, green) interface even on multimode.']}),
 'sfp28-dac':dac('sfp28-dac','SFF-8402 SFP28, 25GBASE-CR (IEEE 802.3by)','SFP28 plug',[{maxM:2,awg:30},{maxM:3,awg:28},{maxM:5,awg:26}],4.5,5),
 'qsfpp-dac':dac('qsfpp-dac','SFF-8436 QSFP+, 40GBASE-CR4 (IEEE 802.3ba)','QSFP+ plug',[{maxM:3,awg:30},{maxM:5,awg:26},{maxM:7,awg:24}],6,R('DAC40')),
 'qsfp28-dac':dac('qsfp28-dac','SFF-8665 QSFP28, 100GBASE-CR4 (IEEE 802.3bj)','QSFP28 plug',[{maxM:2,awg:30},{maxM:3,awg:28},{maxM:5,awg:26}],6,R('DAC100')),
 'qsfp56-dac':dac('qsfp56-dac','SFF-8665 QSFP56, 200GBASE-CR4 (IEEE 802.3cd)','QSFP56 plug',[{maxM:1.5,awg:30},{maxM:3,awg:26}],6.5,R('DAC200')),
 'qsfpdd-dac':dac('qsfpdd-dac','QSFP-DD MSA, 400GBASE-CR8','QSFP-DD plug',[{maxM:1,awg:30},{maxM:2.5,awg:26}],8,R('DAC400')),
 'cat6a-sftp':cu('cat6a-sftp','TIA-568.2-D Category 6A, S/FTP (ISO Class EA)',[26,23],'S/FTP',7.8,100,{notes:['Each pair foil-wrapped plus an overall braid: best alien-crosstalk and EMI immunity (industrial, dense PoE bundles).','Needs shielded jacks and bonding at both ends.']}),
 'cat6-slim28':cu('cat6-slim28','TIA-568.2-D Category 6 patch, 28 AWG (TSB-2046)',[28],'U/UTP',3.8,SLIM28_MAX_M,{notes:['Slim 28 AWG cords free airflow and space in dense racks.',`Higher DC resistance: a patch cord only (never a permanent link); it shortens the cord length a channel allows and derates PoE in bundles. Stocked to ${SLIM28_MAX_M} m.`]}),
 'mpo12-om5':fib('mpo12-om5','IEC 61754-7 MPO-12, OM5 wideband','50/125 µm wideband multimode','#65a30d',3,150,[{name:'MPO-12',gender:'female',polish:'UPC'},{name:'MPO-12',gender:'female',polish:'UPC'}],12,{notes:['Polarity Type B for SR4 direct links (Type A needs an A-to-A flip cord; Type C only for duplex pairs).']}),
 'mpo24-om4':fib('mpo24-om4','IEC 61754-7 MPO-24 (2 rows × 12), OM4','50/125 µm multimode','#6d28d9',3.8,100,[{name:'MPO-24',gender:'female',polish:'UPC'},{name:'MPO-24',gender:'female',polish:'UPC'}],24,{notes:['Used by 400G-SR8 modules with MPO-24 receptacles and as 2 × MPO-12 trunk consolidation.','Polarity Type B for parallel optics.']}),
 'mpo12-lc-harness-om4':fib('mpo12-lc-harness-om4','MPO-12 to 4 × LC duplex fan-out (8 fibres used), OM4','50/125 µm multimode','#a855f7',3,100,[{name:'MPO-12',gender:'female',polish:'UPC'},{name:'4 × LC duplex',gender:'male',polish:'UPC'}],8,{notes:['Breaks a 100G-SR4 (or 40G-SR4) port out to four 25G (10G) SR SFP ports.','Fibres 1–4 transmit, 9–12 receive; 5–8 unused.']}),
 'mpo12-lc-harness-os2':fib('mpo12-lc-harness-os2','MPO-12 APC to 4 × LC duplex fan-out (8 fibres), OS2','9/125 µm single-mode','#ca8a04',3,500,[{name:'MPO-12',gender:'female',polish:'APC',boot:'green'},{name:'4 × LC duplex',gender:'male',polish:'UPC'}],8,{notes:['Breaks a 400G-DR4 port out to four 100G-DR (single-λ) ports up to 500 m.']}),
 'qsfpdd-4x100g-dac':dac('qsfpdd-4x100g-dac','400GBASE-CR8 to 4 × 100GBASE-CR2 breakout','QSFP-DD head / QSFP56 legs',[{maxM:1,awg:30},{maxM:2.5,awg:26}],8,R('DAC400')),
 'qsfpdd-4x100g-aoc':{type:'qsfpdd-4x100g-aoc',label:CABLE_TYPES['qsfpdd-4x100g-aoc'].label,family:'aoc',standard:'400G QSFP-DD to 4 × 100G active optical breakout',jacket:{default:'OFNR',options:['OFNR','OFNP','OFN-LSZH'],colour:CABLE_STYLE['qsfpdd-4x100g-aoc'].color,colourNote:'Orange or aqua.'},shielding:'none',odMm:3,bendRadius:{installedMm:30,patchMm:30,rule:'≥ 30 mm'},connectors:[{name:'QSFP-DD head',gender:'male'},{name:'4 × QSFP56/QSFP28 legs',gender:'male'}],core:'50/125 µm OM3/OM4 (integrated)',fibres:16,maxLengthM:R('AOC400'),notes:['Lighter than DAC beyond ~3 m; no connectors to clean.'],approx:true},
 'osfp-2x400g-dac':dac('osfp-2x400g-dac','800G OSFP to 2 × 400G QSFP-DD breakout (8 × 100G PAM4 lanes)','OSFP head / QSFP-DD legs',[{maxM:1,awg:30},{maxM:2,awg:26}],8.5,R('DAC800')),
 'osfp-8x100g-dac':dac('osfp-8x100g-dac','800G OSFP to 8 × 100G breakout','OSFP head / QSFP28 legs',[{maxM:1,awg:30},{maxM:2,awg:26}],9,R('DAC800')),
 'qsfpdd-aec':{...dac('qsfpdd-aec','400G QSFP-DD active electrical cable (retimer in each end)','QSFP-DD plug',[{maxM:7,awg:32}],5,7),notes:['Retimers let thin 32 AWG copper reach 7 m: rack-to-adjacent-rack without optics.','Draws ~10–12 W per end (more than DAC, less than two optics).']},
 'osfp-aec':{...dac('osfp-aec','800G OSFP active electrical cable (retimed)','OSFP plug',[{maxM:7,awg:30}],6,7),notes:['AI back-end GPU-to-leaf links up to 7 m without optics.']},
 'os2-armored-osp':{...fib('os2-armored-osp','ITU-T G.652.D OS2 loose-tube, corrugated steel armour (OSP), LC terminated','9/125 µm single-mode','#b45309',10,40000,[{name:'LC duplex',gender:'male',polish:'UPC'},{name:'LC duplex',gender:'male',polish:'UPC'}],2,{notes:['Outside plant: gel-free loose tubes, steel armour against rodents and crush, black PE jacket (yellow shown).','Usually spliced to pigtails in a splice tray; ground the armour at the building entrance (NEC 770).']}),jacket:{default:'OSP-PE',options:['OSP-PE','OFNR','OFN-LSZH'],colour:'#1f2937',colourNote:'Outdoor cable is black UV-resistant PE; indoor-rated OFNR transition at the entrance.'}},
 'console-rollover':{type:'console-rollover',label:CABLE_TYPES['console-rollover'].label,family:'copper',standard:'Cisco-style RJ-45 rollover (pin 1↔8 …), RS-232 9600 8N1',jacket:{default:'CM',options:['CM'],colour:'#38bdf8',colourNote:'Light blue by Cisco convention.'},awg:{patch:[28]},shielding:'U/UTP',odMm:4.5,bendRadius:{installedMm:20,patchMm:10,rule:'Patch cord'},connectors:[{name:'RJ-45 (console)',gender:'male'},{name:'DB9 female / USB-A (serial adapter)',gender:'female'}],maxLengthM:15,notes:['Console only: no data plane. 9600 baud 8-N-1 default.'],approx:false},
 'console-usbc':{type:'console-usbc',label:CABLE_TYPES['console-usbc'].label,family:'copper',standard:'USB 2.0 Type-C (device CDC-ACM console)',jacket:{default:'CM',options:['CM'],colour:'#64748b',colourNote:'—'},awg:{patch:[28]},shielding:'F/UTP',odMm:3.5,bendRadius:{installedMm:20,patchMm:10,rule:'Patch cord'},connectors:[{name:'USB-C',gender:'male'},{name:'USB-A or USB-C',gender:'male'}],maxLengthM:3,notes:['Many current switches expose a USB-C (or micro-B) console that enumerates as a serial port.']},
 'pwr-c13-c14':{type:'pwr-c13-c14',label:CABLE_TYPES['pwr-c13-c14'].label,family:'copper',standard:'IEC 60320 C13/C14, 10 A (15 A in North America), 250 V',jacket:{default:'CM',options:['CM','LSZH'],colour:'#111827',colourNote:'Colour-code A/B feeds (e.g. red/blue) in data centres.'},awg:{patch:[18,16,14]},shielding:'none',odMm:7,bendRadius:{installedMm:50,patchMm:30,rule:'≥ 6 × OD'},connectors:[{name:'C13 (to device inlet C14)',gender:'female'},{name:'C14 (to PDU outlet C13)',gender:'male'}],maxLengthM:5,notes:['Typical server/switch PSU cord to a rack PDU C13 outlet.']},
 'pwr-c15-c14':{type:'pwr-c15-c14',label:CABLE_TYPES['pwr-c15-c14'].label,family:'copper',standard:'IEC 60320 C15 (hot-condition, 120 °C) to C14, 10 A IEC / 15 A UL, 250 V',jacket:{default:'CM',options:['CM','LSZH'],colour:'#1f2937',colourNote:'Colour-code A/B feeds.'},awg:{patch:[16,14]},shielding:'none',odMm:7.5,bendRadius:{installedMm:50,patchMm:30,rule:'≥ 6 × OD'},connectors:[{name:'C15 (notched; fits a C16 or C14 inlet)',gender:'female'},{name:'C14 (to PDU outlet C13)',gender:'male'}],maxLengthM:5,notes:['For PSUs with a C16 inlet (e.g. Cisco C9300 PWR-C1-xxxWAC): the C16 ridge rejects a plain C13, only the notched C15 fits.','The C15 also fits ordinary C14 inlets.']},
 'pwr-c13-c20':{type:'pwr-c13-c20',label:CABLE_TYPES['pwr-c13-c20'].label,family:'copper',standard:'IEC 60320 C13 to C20 jumper: feeds a C14-inlet PSU from a C19 PDU outlet; rated by its C13 end, 10 A IEC / 15 A UL, 250 V',jacket:{default:'CM',options:['CM','LSZH'],colour:'#1f2937',colourNote:'Colour-code A/B feeds.'},awg:{patch:[16,14]},shielding:'none',odMm:7.5,bendRadius:{installedMm:45,patchMm:30,rule:'≥ 6 × OD'},connectors:[{name:'C13 (to PSU inlet C14)',gender:'female'},{name:'C20 (to PDU outlet C19)',gender:'male'}],maxLengthM:5,notes:['Standard DC-rack jumper for C19-only PDUs; the cord is rated for the C13 end (10 A) — the C19 outlet breaker does not protect it to 16 A, so keep the PSU load within 10 A.']},
 'pwr-c15-c20':{type:'pwr-c15-c20',label:CABLE_TYPES['pwr-c15-c20'].label,family:'copper',standard:'IEC 60320 C15 (hot-condition, 120 °C) to C20, 15 A, 250 V',jacket:{default:'CM',options:['CM','LSZH'],colour:'#111827',colourNote:'Colour-code A/B feeds.'},awg:{patch:[14]},shielding:'none',odMm:8,bendRadius:{installedMm:55,patchMm:35,rule:'≥ 6 × OD'},connectors:[{name:'C15 (notched; fits a C16 or C14 inlet)',gender:'female'},{name:'C20 (to PDU outlet C19)',gender:'male'}],maxLengthM:5,notes:['Feeds a C16-inlet PSU from a C19 PDU outlet.']},
 'pwr-c19-c20':{type:'pwr-c19-c20',label:CABLE_TYPES['pwr-c19-c20'].label,family:'copper',standard:'IEC 60320 C19/C20, 16 A (20 A NA), 250 V',jacket:{default:'CM',options:['CM','LSZH'],colour:'#1f2937',colourNote:'A/B feed colours.'},awg:{patch:[14,12]},shielding:'none',odMm:9,bendRadius:{installedMm:60,patchMm:40,rule:'≥ 6 × OD'},connectors:[{name:'C19 (to device inlet C20)',gender:'female'},{name:'C20 (to PDU outlet C19)',gender:'male'}],maxLengthM:5,notes:['High-power PSUs (≥ 2 kW: chassis switches, GPU servers).']},
 'pwr-nema515-c13':{type:'pwr-nema515-c13',label:CABLE_TYPES['pwr-nema515-c13'].label,family:'copper',standard:'NEMA 5-15P to IEC C13, 15 A 125 V',jacket:{default:'CM',options:['CM'],colour:'#374151',colourNote:'—'},awg:{patch:[18,16]},shielding:'none',odMm:7,bendRadius:{installedMm:50,patchMm:30,rule:'≥ 6 × OD'},connectors:[{name:'NEMA 5-15P (wall)',gender:'male'},{name:'C13 (device)',gender:'female'}],maxLengthM:3,notes:['Office/home wall outlet to equipment; not for data-centre PDUs.']},
 'pwr-l630-c19':{type:'pwr-l630-c19',label:CABLE_TYPES['pwr-l630-c19'].label,family:'copper',standard:'NEMA L6-30P (208/240 V 30 A twist-lock) to C19',jacket:{default:'CM',options:['CM'],colour:'#4b5563',colourNote:'—'},awg:{patch:[10,12]},shielding:'none',odMm:11,bendRadius:{installedMm:70,patchMm:50,rule:'≥ 6 × OD'},connectors:[{name:'NEMA L6-30P (circuit receptacle)',gender:'male'},{name:'C19',gender:'female'}],maxLengthM:3,notes:['Feeds a single high-power device or a PDU from a 30 A 208 V circuit (24 A continuous at 80 %).']},
 'os2-sc-apc':{...fib('os2-sc-apc','ITU-T G.657.A2 bend-insensitive OS2 drop, SC/APC (IEC 61754-4)','9/125 µm single-mode','#e3b800',3,20000,[{name:'SC/APC simplex (plant / ONT end)',gender:'male',polish:'APC',boot:'green'},{name:'SC/UPC simplex (OLT end)',gender:'male',polish:'UPC',boot:'blue'}],1,{notes:['Simplex: one fibre carries 1490 nm down and 1310 nm up (WDM).','UPC at the OLT, APC in the plant: the OLT SFP is SC/UPC, so the OLT end of this run is a blue SC/UPC; every splitter and ONT end is a green SC/APC.','Green connector = APC (8° angled); never mate it to a blue UPC adapter.',`Outdoor/indoor drop: G.657.A2 tolerates ${BEND_INSENSITIVE_MM} mm bends around skirting and corners.`]}),
  bendRadius:{installedMm:30,patchMm:BEND_INSENSITIVE_MM,rule:`G.657.A2 bend-insensitive drop: ${BEND_INSENSITIVE_MM} mm (ordinary cords ≥ ${FIBRE_CORD_MIN_BEND_MM} mm)`}},
 'osfp-dac':dac('osfp-dac','OSFP MSA, 800G (8 × 100G PAM4) passive copper','OSFP plug',[{maxM:1,awg:30},{maxM:2,awg:26}],8.5,R('DAC800')),
 'qsfp28-4x25g-dac':dac('qsfp28-4x25g-dac','100GBASE-CR4 to 4 × 25GBASE-CR breakout','QSFP28 head / SFP28 legs',[{maxM:2,awg:30},{maxM:3,awg:28},{maxM:5,awg:26}],6,5),
 'qsfpdd-2x100g-dac':dac('qsfpdd-2x100g-dac','QSFP-DD to 2 × QSFP28 breakout','QSFP-DD head / QSFP28 legs',[{maxM:1,awg:30},{maxM:2.5,awg:26}],8,R('DAC400')),
 'qsfp28-aoc':{type:'qsfp28-aoc',label:CABLE_TYPES['qsfp28-aoc'].label,family:'aoc',standard:'100G AOC (SR4 optics integrated, SFF-8665 heads)',jacket:{default:'OFNR',options:['OFNR','OFNP','OFN-LSZH'],colour:CABLE_STYLE['qsfp28-aoc'].color,colourNote:'Usually aqua or orange.'},shielding:'none',odMm:3,bendRadius:{installedMm:30,patchMm:30,rule:'≥ 30 mm; the fibre is permanently attached'},connectors:[{name:'QSFP28 head',gender:'male'},{name:'QSFP28 head',gender:'male'}],core:'50/125 µm OM3/OM4 (integrated)',fibres:8,maxLengthM:R('AOC100'),notes:[`No field connectors to clean; lengths 1–${R('AOC100')} m.`,'Lighter and thinner than DAC beyond ~3 m.'],approx:true},
 'serial-v35':{type:'serial-v35',label:CABLE_TYPES['serial-v35'].label,family:'copper',standard:'ITU-T V.35 synchronous serial over Cisco Smart Serial (LFH-26): CAB-SS-V35MT (DTE, male M/34) mated to CAB-SS-V35FC (DCE, female M/34)',jacket:{default:'CM',options:['CM'],colour:CABLE_STYLE['serial-v35'].color,colourNote:'Cisco grey/blue serial cable.'},shielding:'U/FTP',odMm:6.5,bendRadius:{installedMm:65,patchMm:40,rule:'≥ 10 × OD'},connectors:[{name:'Smart Serial (DTE end)',gender:'male'},{name:'Smart Serial (DCE end)',gender:'male'}],maxLengthM:6,notes:['Each half is 3 m (10 ft); the DCE half supplies the clock (clock rate on the DCE router).','Sync up to 8 Mb/s on NIM-xT; HDLC (default) or PPP encapsulation.']},
 'serial-ss-2626x':{type:'serial-ss-2626x',label:CABLE_TYPES['serial-ss-2626x'].label,family:'copper',standard:'Cisco CAB-SS-2626X: Smart Serial to Smart Serial crossover, one end wired DTE and one DCE (back-to-back lab use)',jacket:{default:'CM',options:['CM'],colour:CABLE_STYLE['serial-ss-2626x'].color,colourNote:'Cisco grey.'},shielding:'U/FTP',odMm:5.5,bendRadius:{installedMm:55,patchMm:35,rule:'≥ 10 × OD'},connectors:[{name:'Smart Serial (DTE end)',gender:'male'},{name:'Smart Serial (DCE end)',gender:'male'}],maxLengthM:3,notes:['Ends are labelled DTE / DCE; the DCE end supplies the clock.']},
 'stack-cable':{type:'stack-cable',label:CABLE_TYPES['stack-cable'].label,family:'stack',standard:'Vendor stacking cable (Cisco StackWise-480/1T/160, Juniper VC QSFP+ DAC)',jacket:{default:'CM',options:['CM','LSZH'],colour:CABLE_STYLE['stack-cable'].color,colourNote:'Vendor black/grey.'},shielding:'twinax',odMm:7,bendRadius:{installedMm:70,patchMm:35,rule:'≥ 5 × OD'},connectors:[{name:'Stack connector',gender:'male'},{name:'Stack connector',gender:'male'}],maxLengthM:3,notes:['0.5 / 1 / 3 m lengths.'],approx:true},
});
export const CABLE_SPEC:Record<CableType,CableSpec>=new Proxy({} as Record<CableType,CableSpec>,{
 get:(_,k)=>specTable()[k as CableType],has:(_,k)=>k in specTable(),ownKeys:()=>Reflect.ownKeys(specTable()),
 getOwnPropertyDescriptor:(_,k)=>{const d=Object.getOwnPropertyDescriptor(specTable(),k);return d?{...d,configurable:true}:undefined;}});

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

/** One-line-per-fact tooltip for a cable type (tray buttons, pickers): label, then the cableSpecLines facts. */
export function cableTooltip(t:CableType):string{
 const s=CABLE_SPEC[t];if(!s)return CABLE_TYPES[t]?.label??t;
 return [s.label,...cableSpecLines(t).map(([k,v])=>`${k}: ${v}`)].join('\n');
}

/* ───────── connector bodies, jackets, fixed lengths, bend radius, breakout legs ───────── */
export type ConnectorKind='c15'|'c16'|'rj45'|'rj45-shielded'|'lc-duplex'|'lc-uniboot'|'lc-simplex'|'sc-apc'|'sc-upc'|'mpo12'|'mpo16'|'mpo24'|'sfp-head'|'qsfp-head'|'qsfpdd-head'|'osfp-head'|'c13'|'c14'|'c19'|'c20'|'nema515p'|'l630p'|'usb-a'|'usb-c'|'db9'|'stack';
/** Physical connector body for drawing (2D faceplate plug, 3D plug rig): colours, latch, keying, polish, size (mm). */
export type ConnectorSpec={kind:ConnectorKind;body:string;boot?:string;latch:'tab'|'clip'|'push-pull'|'pull-tab'|'friction'|'thumbscrew'|'none';
 polish?:'UPC'|'APC';/** MPO: key up/down and pins (male = pinned). */key?:'up';pins?:'male'|'female';/** Pull-tab colour on pluggable heads. */pullTab?:string;wMm:number;hMm:number;lMm:number;note:string};
const CN=(kind:ConnectorKind,body:string,latch:ConnectorSpec['latch'],wMm:number,hMm:number,lMm:number,note:string,o:Partial<ConnectorSpec>={}):ConnectorSpec=>({kind,body,latch,wMm,hMm,lMm,note,...o});
export const CONNECTORS:Record<ConnectorKind,ConnectorSpec>={
 rj45:CN('rj45','#e8eef2','tab',11.7,8.3,21,'8P8C plug, clear body, snagless boot in the jacket colour; latch tab on top.'),
 'rj45-shielded':CN('rj45-shielded','#c0c7cd','tab',11.7,8.3,23,'Shielded 8P8C: metal shell bonds the foil/braid to the jack.'),
 'lc-duplex':CN('lc-duplex','#1fa7b8','clip',12.7,9.3,40,'Two 1.25 mm LC ferrules joined by a duplex clip (A/B polarity).',{polish:'UPC'}),
 'lc-uniboot':CN('lc-uniboot','#1fa7b8','push-pull',12.7,9.3,36,'Uniboot duplex LC: one boot, polarity reversible by rotating the latch.',{polish:'UPC'}),
 'lc-simplex':CN('lc-simplex','#1e5bd8','clip',6.3,9.3,36,'Simplex LC (BiDi single fibre).',{polish:'UPC'}),
 'sc-apc':CN('sc-apc','#16a34a','push-pull',9,9,38,'SC/APC: green body, 8° angled polish (PON / RF video).',{polish:'APC'}),
 'sc-upc':CN('sc-upc','#2563eb','push-pull',9,9,38,'SC/UPC: blue body, flat polish.',{polish:'UPC'}),
 mpo12:CN('mpo12','#1fa7b8','push-pull',12.4,7.6,42,'MPO-12: key-up, 12 fibres in one row; trunks are pinned (male) one side, transceivers are male, cords female.',{key:'up',pins:'female',polish:'UPC'}),
 mpo16:CN('mpo16','#1fa7b8','push-pull',12.4,7.6,42,'MPO-16 APC (offset key, 8° angled): 400G-SR8; cannot mate MPO-12.',{key:'up',pins:'female',polish:'APC'}),
 mpo24:CN('mpo24','#6d28d9','push-pull',12.4,8.6,42,'MPO-24: two rows of 12 fibres.',{key:'up',pins:'female',polish:'UPC'}),
 'sfp-head':CN('sfp-head','#9aa3aa','pull-tab',13.7,8.5,45,'SFP/SFP28 DAC/AOC head with a pull tab.',{pullTab:'#2b3036'}),
 'qsfp-head':CN('qsfp-head','#9aa3aa','pull-tab',18.4,8.5,72,'QSFP+/QSFP28/QSFP56 head, pull-tab release.',{pullTab:'#2b3036'}),
 'qsfpdd-head':CN('qsfpdd-head','#9aa3aa','pull-tab',18.4,8.5,89,'QSFP-DD head (double-density edge connector), pull tab.',{pullTab:'#2b3036'}),
 'osfp-head':CN('osfp-head','#9aa3aa','pull-tab',22.6,13,107,'OSFP head with integrated heat sink fins, pull tab.',{pullTab:'#2b3036'}),
 c15:CN('c15','#111827','friction',24,15,36,'IEC C15 (hot-condition, notched; fits C16 and C14 inlets).'),
 c16:CN('c16','#111827','friction',24,15,20,'IEC C16 inlet (ridge: rejects C13, accepts C15).'),
 c13:CN('c13','#111827','friction',24,15,36,'IEC C13 (female, to a C14 inlet); add a retention clip (P-Lock) in racks.'),
 c14:CN('c14','#111827','friction',24,15,36,'IEC C14 plug into a PDU C13 outlet.'),
 c19:CN('c19','#111827','friction',31,17,40,'IEC C19 (16 A) into a C20 inlet.'),
 c20:CN('c20','#111827','friction',31,17,40,'IEC C20 plug into a PDU C19 outlet.'),
 nema515p:CN('nema515p','#1f2937','friction',28,36,30,'NEMA 5-15P: two flat blades + round ground pin (120 V 15 A).'),
 l630p:CN('l630p','#1f2937','friction',52,52,50,'NEMA L6-30P twist-lock (208/240 V 30 A).'),
 'usb-a':CN('usb-a','#9aa3aa','friction',12,4.5,30,'USB-A (USB-serial adapter end).'),
 'usb-c':CN('usb-c','#9aa3aa','friction',8.3,2.6,25,'USB-C console.'),
 db9:CN('db9','#9aa3aa','thumbscrew',31,12,20,'DB9 female (RS-232 DTE).'),
 stack:CN('stack','#2f3a44','pull-tab',20,10,60,'Stacking cable head (StackWise / VC), pull tab.',{pullTab:'#2563eb'}),
};
/** Connector at each end of a cable type (A end, B end). */
export function cableConnectors(t:CableType):[ConnectorSpec,ConnectorSpec]{
 const c=(k:ConnectorKind)=>CONNECTORS[k];
 if(t==='cat6a-sftp'||t==='cat8-ethernet')return [c('rj45-shielded'),c('rj45-shielded')];
 if(t.startsWith('cat'))return [c('rj45'),c('rj45')];
 if(t==='os2-sc-apc')return [c('sc-apc'),c('sc-upc')]; /* plant / ONT end APC, OLT end UPC (cableConnectorAt picks per port) */
 if(t==='mpo16-om4')return [c('mpo16'),c('mpo16')];
 if(t==='mpo24-om4')return [c('mpo24'),c('mpo24')];
 if(t.startsWith('mpo12-lc-harness'))return [{...c('mpo12'),...(t.endsWith('os2')?{polish:'APC' as const,body:'#16a34a'}:{})},c('lc-duplex')];
 if(t.startsWith('mpo12')){const apc=t==='mpo12-os2'||t==='mpo12-om4-apc';return [{...c('mpo12'),...(apc?{polish:'APC' as const,body:'#16a34a'}:{})},{...c('mpo12'),...(apc?{polish:'APC' as const,body:'#16a34a'}:{})}];}
 if(t.endsWith('lc-lc')||t==='os2-armored-osp')return [c(t==='os2-lc-lc'?'lc-uniboot':'lc-duplex'),c(t==='os2-lc-lc'?'lc-uniboot':'lc-duplex')];
 if(t==='sfp28-dac')return [c('sfp-head'),c('sfp-head')];
 if(t==='qsfp28-4x25g-dac')return [c('qsfp-head'),c('sfp-head')];
 if(t==='qsfpdd-2x100g-dac'||t==='qsfpdd-4x100g-dac'||t==='qsfpdd-4x100g-aoc')return [c('qsfpdd-head'),c('qsfp-head')];
 if(t==='osfp-2x400g-dac')return [c('osfp-head'),c('qsfpdd-head')];
 if(t==='osfp-8x100g-dac')return [c('osfp-head'),c('qsfp-head')];
 if(t==='osfp-dac'||t==='osfp-aec')return [c('osfp-head'),c('osfp-head')];
 if(t==='qsfpdd-dac'||t==='qsfpdd-aec')return [c('qsfpdd-head'),c('qsfpdd-head')];
 if(t==='stack-cable')return [c('stack'),c('stack')];
 if(t==='console-rollover')return [c('rj45'),c('db9')];
 if(t==='console-usbc')return [c('usb-c'),c('usb-a')];
 if(t==='pwr-c13-c14')return [c('c13'),c('c14')];
 if(t==='pwr-c15-c14')return [c('c15'),c('c14')];
 if(t==='pwr-c15-c20')return [c('c15'),c('c20')];
 if(t==='pwr-c13-c20')return [c('c13'),c('c20')];
 if(t==='pwr-c19-c20')return [c('c19'),c('c20')];
 if(t==='pwr-nema515-c13')return [c('nema515p'),c('c13')];
 if(t==='pwr-l630-c19')return [c('l630p'),c('c19')];
 return [c('qsfp-head'),c('qsfp-head')];
}
/** Connector drawn at one end of a cable: the GPON drop is SC/UPC where it lands in a GPON OLT optic (SC/UPC) and SC/APC
    everywhere else, so an APC plug is never shown mated into a UPC optic (contradiction sweep optics-cabling-5). */
export function cableConnectorAt(t:CableType,optic?:string):ConnectorSpec{const [a,b]=cableConnectors(t);return t==='os2-sc-apc'&&optic==='GPON-OLT'?b:a;}
/** Jacket colour options a technician can order (TIA-598 fibre colours; copper patch colours by role). */
export const JACKET_OPTIONS:Partial<Record<CableType,{name:string;hex:string}[]>>={
 'om3-lc-lc':[{name:'Aqua (TIA-598-D OM3)',hex:'#2bb5c7'}],
 'om4-lc-lc':[{name:'Aqua (OM4)',hex:'#12a5b8'},{name:'Heather / Erika violet (OM4, EU)',hex:'#a855f7'}],
 'om5-lc-lc':[{name:'Lime green (OM5)',hex:'#84cc16'}],
 'os2-lc-lc':[{name:'Yellow (OS2)',hex:'#facc15'}],
 'mpo12-om4':[{name:'Aqua (OM4)',hex:'#12a5b8'},{name:'Heather violet (OM4)',hex:'#a855f7'}],
 'mpo12-om4-apc':[{name:'Aqua (OM4)',hex:'#12a5b8'},{name:'Heather violet (OM4)',hex:'#a855f7'}],
 ...Object.fromEntries((['cat5e-ethernet','cat6-ethernet','cat6a-ethernet','cat6-slim28','cat6a-sftp'] as CableType[]).map(t=>[t,[{name:'Blue (data)',hex:'#2f6fd6'},{name:'Yellow (PoE / AP)',hex:'#eab308'},{name:'Red (crossover / critical)',hex:'#dc2626'},{name:'Green (uplink)',hex:'#16a34a'},{name:'Grey',hex:'#9ca3af'},{name:'White',hex:'#f3f4f6'},{name:'Black',hex:'#111827'},{name:'Orange (OOB / mgmt)',hex:'#f97316'},{name:'Purple',hex:'#7c3aed'}]])),
};
/** DAC/AOC/AEC and stacking cables come only in fixed lengths (m); none longer than the cable's Max length (= engine reach). */
export const FIXED_LENGTHS:Partial<Record<CableType,number[]>>={
 'sfp28-dac':[.5,1,1.5,2,2.5,3,5],'qsfpp-dac':[.5,1,2,3,5,7],'qsfp28-dac':[.5,1,1.5,2,2.5,3,5],'qsfp56-dac':[.5,1,1.5,2,2.5,3],'qsfpdd-dac':[.5,1,1.5,2,2.5],'osfp-dac':[.5,1,1.5,2],
 'qsfp28-4x25g-dac':[1,2,3,5],'qsfpdd-2x100g-dac':[1,1.5,2,2.5],'qsfpdd-4x100g-dac':[1,1.5,2,2.5],'osfp-2x400g-dac':[1,1.5,2],'osfp-8x100g-dac':[1,1.5,2],
 'qsfp28-aoc':[1,2,3,5,7,10,15,20,30,50,100],'qsfpdd-4x100g-aoc':[1,3,5,7,10,15,20,30],'qsfpdd-aec':[1,2,3,5,7],'osfp-aec':[1,2,3,5,7],'stack-cable':[.5,1,3],'serial-v35':[6],'serial-ss-2626x':[.9,3],
};
/** Smallest stocked length ≥ needed (undefined when the run exceeds the longest SKU or the type is cut-to-length). */
export function snapFixedLength(t:CableType,neededM:number):number|undefined{const l=FIXED_LENGTHS[t];return l?.find(x=>x>=neededM-1e-6);}
/** Minimum bend radius (m) a cable may be drawn with (patch value of the spec). */
export const minBendM=(t:CableType)=>((CABLE_SPEC[t]?.bendRadius.patchMm)??25)/1000;
/** Breakout leg label printed on each leg: 1–4 for 2/4-leg cables, A–H for 8-leg harnesses. */
export const breakoutLegLabel=(legs:number,lane:number)=>legs>4?String.fromCharCode(64+lane):String(lane);

/** Lengths a technician can order for a cable type (m): fixed SKUs for DAC/AOC/AEC/stack; stocked patch lengths
    for copper and fibre cords (longer structured runs are cut to length on site). */
/** MPO trunks and harnesses are made to order (factory-terminated to the exact length, typically 1–300 m). */
export const isMadeToOrder=(t:CableType)=>/^mpo/.test(t)||/harness/.test(t);
export const MADE_TO_ORDER={min:1,max:300,step:.5} as const;
export function lengthChoices(t:CableType):{lengths:number[];cutToLength:boolean;custom?:{min:number;max:number;step:number}}{
 const f=FIXED_LENGTHS[t];if(f)return {lengths:f,cutToLength:false};
 if(isMadeToOrder(t))return {lengths:[1,2,3,5,7,10,15,20,30,50,75,100,150,200,300],cutToLength:true,custom:{...MADE_TO_ORDER}};
 if(t.startsWith('pwr-'))return {lengths:[.6,1,1.5,2,3],cutToLength:false};
 if(t.startsWith('console-'))return {lengths:[1.8,3],cutToLength:false};
 // Stocked factory-terminated copper patch cords (Panduit / Belden / Leviton catalogues run 0.5 m to 30 m, some to 50 m);
 // slim 28 AWG cords stop at SLIM28_MAX_M (derated patch cord). Longer runs are permanent links cut to length (≤ 90 m permanent link, 100 m channel).
 if(t==='cat6-slim28')return {lengths:[.5,1,1.5,2,3,5,7,10].filter(l=>l<=SLIM28_MAX_M),cutToLength:true};
 if(t.startsWith('cat'))return {lengths:[.5,1,1.5,2,3,5,7,10,15,20,25,30,50],cutToLength:true};
 if(t==='os2-sc-apc'||t==='os2-armored-osp')return {lengths:[5,10,20,50,100],cutToLength:true};
 return {lengths:[.5,1,2,3,5,7,10,15,20,30],cutToLength:true};
}
/** Length to order for a cable: the learner's pick, else the shortest stocked SKU spanning the measured run. */
export function orderedLength(t:CableType,measuredM:number,picked?:number):{lengthM:number;sku:boolean;fits:boolean}{
 if(isMadeToOrder(t)){const want=picked??Math.ceil(measuredM*2)/2,l=Math.min(MADE_TO_ORDER.max,Math.max(MADE_TO_ORDER.min,Math.round(want/MADE_TO_ORDER.step)*MADE_TO_ORDER.step));return {lengthM:l,sku:false,fits:l+.05>=measuredM};}
 if(picked!==undefined)return {lengthM:picked,sku:Boolean(FIXED_LENGTHS[t]?.includes(picked)),fits:picked+.05>=measuredM};
 const s=snapFixedLength(t,measuredM);return s?{lengthM:s,sku:true,fits:true}:{lengthM:Math.ceil(measuredM*2)/2,sku:false,fits:!FIXED_LENGTHS[t]};
}
