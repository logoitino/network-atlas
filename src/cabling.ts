import {serviceProblem} from './service.ts';
import {hasMgmtPort,PATCH_SPEC} from './panels.ts';
import {at,medium,portMedium,ports,type Board,type Cable,type Device,type Endpoint} from './board.ts';
import type {OpticKind} from './hardware.ts';
import {endpointConnectorText,physicalPortForSlot,portSupportsSfp28Dac,type PhysicalPort} from './physicalPorts.ts';
import {META_SLOTS,STACK_FAMILY,patchPartner,ocsPartner} from './panels.ts';
import {type SfpOptic,DEFAULT_CAGE_OPTIC,QSFP_ONLY_CABLES,QSFP_OPTICS,SFP_OPTICS,isCageClass,isQsfpOptic,isSfpOptic,opticFitsCage,qsfpChoices,sameFibreFamily,sfpChoices,qsaInner,type CageClass,type QsfpOptic} from './optics.ts';
import {wiringProblem} from './tools/instruments/wiremap.ts';
import {impliedOptic} from './opticsSeat.ts';
import {portDisplayName,portTitle} from './portNames.ts';
import {CAT8_REACH_M} from './linkRate.ts';

// `media` is the v1 slot lane. A DAC goes in a transceiver (Fo) slot but is copper.
export const CABLE_TYPES={
 'cat6-ethernet':{label:'Cat6 Ethernet',media:'copper',material:'copper',connector:'RJ-45 to RJ-45',category:'Copper'},
 'cat6a-ethernet':{label:'Cat6A Ethernet',media:'copper',material:'copper',connector:'RJ-45 to RJ-45',category:'Copper'},
 'om4-lc-lc':{label:'OM4 multimode duplex',media:'fiber',material:'fiber',connector:'LC-LC',category:'Fiber'},
 'os2-lc-lc':{label:'OS2 single-mode duplex',media:'fiber',material:'fiber',connector:'LC-LC',category:'Fiber'},
 'sfp28-dac':{label:'SFP28 passive DAC twinax',media:'fiber',material:'copper',connector:'SFP28 to SFP28',category:'Direct attach'},
 'qsfpp-dac':{label:'QSFP+ 40G passive DAC (40GBASE-CR4)',media:'fiber',material:'copper',connector:'QSFP+ to QSFP+',category:'Direct attach'},
 'qsfp28-dac':{label:'QSFP28 100G passive DAC',media:'fiber',material:'copper',connector:'QSFP28 to QSFP28',category:'Direct attach'},
 'qsfp56-dac':{label:'QSFP56 200G passive DAC',media:'fiber',material:'copper',connector:'QSFP56 to QSFP56',category:'Direct attach'},
 'qsfpdd-dac':{label:'QSFP-DD 400G passive DAC',media:'fiber',material:'copper',connector:'QSFP-DD to QSFP-DD',category:'Direct attach'},
 'qsfp28-aoc':{label:'QSFP28 100G active optical cable',media:'fiber',material:'fiber',connector:'QSFP28 to QSFP28 (integrated fiber)',category:'Active optical'},
 'mpo12-om4':{label:'MPO-12 OM4 multimode trunk',media:'fiber',material:'fiber',connector:'MPO-12 to MPO-12 (Type B)',category:'Fiber'},
 'mpo12-om4-apc':{label:'MPO-12 APC OM4 multimode trunk',media:'fiber',material:'fiber',connector:'MPO-12 APC to MPO-12 APC (Type B)',category:'Fiber'},
 'mpo12-os2':{label:'MPO-12 OS2 single-mode trunk',media:'fiber',material:'fiber',connector:'MPO-12 APC to MPO-12 APC (Type B)',category:'Fiber'},
 'stack-cable':{label:'Stacking cable (StackWise / Virtual Chassis)',media:'copper',material:'copper',connector:'Stack port to stack port',category:'Stacking'},
 'serial-v35':{label:'Serial V.35 DTE ↔ DCE (CAB-SS-V35MT + CAB-SS-V35FC)',media:'copper',material:'copper',connector:'Smart Serial to Smart Serial (V.35 male DTE ↔ female DCE)',category:'Serial WAN'},
 'serial-ss-2626x':{label:'Smart Serial back-to-back DTE/DCE (CAB-SS-2626X)',media:'copper',material:'copper',connector:'Smart Serial to Smart Serial (one DTE end, one DCE end)',category:'Serial WAN'},
 'qsfp28-4x25g-dac':{label:'QSFP28 → 4 × SFP28 breakout DAC',media:'fiber',material:'copper',connector:'QSFP28 to 4 × SFP28',category:'Breakout'},
 'qsfpdd-2x100g-dac':{label:'QSFP-DD → 2 × QSFP28 breakout DAC',media:'fiber',material:'copper',connector:'QSFP-DD to 2 × QSFP28',category:'Breakout'},
 'cat5e-ethernet':{label:'Cat5e Ethernet',media:'copper',material:'copper',connector:'RJ-45 to RJ-45',category:'Copper'},
 'cat8-ethernet':{label:`Cat8.1 Ethernet (S/FTP, RJ-45, ${CAT8_REACH_M} m)`,media:'copper',material:'copper',connector:'RJ-45 to RJ-45',category:'Copper'},
 'om3-lc-lc':{label:'OM3 multimode duplex',media:'fiber',material:'fiber',connector:'LC-LC',category:'Fiber'},
 'om5-lc-lc':{label:'OM5 wideband multimode duplex',media:'fiber',material:'fiber',connector:'LC-LC',category:'Fiber'},
 'mpo16-om4':{label:'MPO-16 OM4 multimode trunk (400G-SR8)',media:'fiber',material:'fiber',connector:'MPO-16 to MPO-16 (Type B)',category:'Fiber'},
 'os2-sc-apc':{label:'OS2 SC/APC simplex drop (GPON)',media:'fiber',material:'fiber',connector:'SC/APC (plant / ONT) to SC/UPC (OLT), simplex',category:'Fiber'},
 'osfp-dac':{label:'OSFP 800G passive DAC',media:'fiber',material:'copper',connector:'OSFP to OSFP',category:'Direct attach'},
 'cat6a-sftp':{label:'Cat6A S/FTP shielded Ethernet',media:'copper',material:'copper',connector:'RJ-45 (shielded) to RJ-45',category:'Copper'},
 'cat6-slim28':{label:'Cat6 slim patch (28 AWG)',media:'copper',material:'copper',connector:'RJ-45 to RJ-45',category:'Copper'},
 'mpo12-om5':{label:'MPO-12 OM5 wideband trunk',media:'fiber',material:'fiber',connector:'MPO-12 to MPO-12',category:'Fiber'},
 'mpo24-om4':{label:'MPO-24 OM4 multimode trunk',media:'fiber',material:'fiber',connector:'MPO-24 to MPO-24',category:'Fiber'},
 'mpo12-lc-harness-om4':{label:'MPO-12 → 4 × LC duplex harness (OM4, 8 fibres)',media:'fiber',material:'fiber',connector:'MPO-12 to 4 × LC duplex',category:'Breakout'},
 'mpo12-lc-harness-os2':{label:'MPO-12 APC → 4 × LC duplex harness (OS2, 8 fibres)',media:'fiber',material:'fiber',connector:'MPO-12 APC to 4 × LC duplex',category:'Breakout'},
 'qsfpdd-4x100g-dac':{label:'QSFP-DD 400G → 4 × QSFP56 100G breakout DAC',media:'fiber',material:'copper',connector:'QSFP-DD to 4 × QSFP56',category:'Breakout'},
 'qsfpdd-4x100g-aoc':{label:'QSFP-DD 400G → 4 × 100G breakout AOC',media:'fiber',material:'fiber',connector:'QSFP-DD to 4 × QSFP56/QSFP28',category:'Breakout'},
 'osfp-2x400g-dac':{label:'OSFP 800G → 2 × QSFP-DD 400G breakout DAC',media:'fiber',material:'copper',connector:'OSFP to 2 × QSFP-DD',category:'Breakout'},
 'osfp-8x100g-dac':{label:'OSFP 800G → 8 × QSFP28 100G breakout DAC',media:'fiber',material:'copper',connector:'OSFP to 8 × QSFP28',category:'Breakout'},
 'qsfpdd-aec':{label:'QSFP-DD 400G active electrical cable (AEC)',media:'fiber',material:'copper',connector:'QSFP-DD to QSFP-DD (retimed copper)',category:'Direct attach'},
 'osfp-aec':{label:'OSFP 800G active electrical cable (AEC)',media:'fiber',material:'copper',connector:'OSFP to OSFP (retimed copper)',category:'Direct attach'},
 'os2-armored-osp':{label:'OS2 armored outside-plant cable (LC terminated)',media:'fiber',material:'fiber',connector:'LC-LC (armored, OSP)',category:'Fiber'},
 'console-rollover':{media:'console',label:'RJ-45 rollover console cable (RS-232)',material:'copper',connector:'RJ-45 console to DB9 / USB-serial',category:'Service'},
 'console-usbc':{media:'console',label:'USB-C console cable',material:'copper',connector:'USB-C to USB-A/USB-C',category:'Service'},
 'pwr-c13-c14':{media:'power',label:'Power cord IEC C13 → C14 (10 A)',material:'copper',connector:'C13 to C14',category:'Power'},
 'pwr-c15-c14':{media:'power',label:'Power cord IEC C15 → C14 (15 A, 120 °C hot-condition)',material:'copper',connector:'C15 to C14',category:'Power'},
 'pwr-c15-c20':{media:'power',label:'Power cord IEC C15 → C20 (15 A, 120 °C hot-condition)',material:'copper',connector:'C15 to C20',category:'Power'},
 'pwr-c13-c20':{media:'power',label:'Power jumper IEC C13 → C20 (10 A; C14 inlet from a C19 outlet)',material:'copper',connector:'C13 to C20',category:'Power'},
 'pwr-c19-c20':{media:'power',label:'Power cord IEC C19 → C20 (16 A)',material:'copper',connector:'C19 to C20',category:'Power'},
 'pwr-nema515-c13':{media:'power',label:'Power cord NEMA 5-15P → C13 (wall outlet)',material:'copper',connector:'NEMA 5-15P to C13',category:'Power'},
 'pwr-l630-c19':{media:'power',label:'Power cord NEMA L6-30P → C19 (208 V 30 A)',material:'copper',connector:'NEMA L6-30P to C19',category:'Power'},
} as const satisfies Record<string,{label:string;media:Cable['media'];material:Cable['media'];connector:string;category:string}>;
export type CableType=keyof typeof CABLE_TYPES;
type FiberType='om3-lc-lc'|'om4-lc-lc'|'om5-lc-lc'|'os2-lc-lc'|'os2-armored-osp';
export const isLcFiber=(t:CableType|undefined):t is FiberType=>t==='om3-lc-lc'||t==='om4-lc-lc'||t==='om5-lc-lc'||t==='os2-lc-lc'||t==='os2-armored-osp';
/** Console and power cords: documented, but service jacks are not lab data ports (never part of the data plane). */
export const isServiceCable=(t:CableType|undefined):boolean=>Boolean(t&&(t.startsWith('console-')||t.startsWith('pwr-')));
/** MPO trunks whose polarity (TIA-568.3-D Type A/B/C) matters on a direct optic-to-optic link. */
export const isMpoTrunk=(t:CableType|undefined):boolean=>t==='mpo12-om4'||t==='mpo12-om4-apc'||t==='mpo12-os2'||t==='mpo12-om5'||t==='mpo16-om4'||t==='mpo24-om4';
/** RJ-45 copper patch cords (all mate RJ-45 data jacks; category limits speed/reach, checked by the reach engine). */
export const isRj45Cable=(t:CableType|undefined):boolean=>t==='cat5e-ethernet'||t==='cat6-ethernet'||t==='cat6a-ethernet'||t==='cat8-ethernet'||t==='cat6a-sftp'||t==='cat6-slim28';
const cableTypes=Object.keys(CABLE_TYPES) as CableType[];
export const cableTypeIsValid=(v:unknown):v is CableType=>typeof v==='string'&&Object.hasOwn(CABLE_TYPES,v);
export const cableLabel=(c:Pick<Cable,'type'|'media'>):string=>c.type?CABLE_TYPES[c.type].label:c.media==='fiber'?'Fiber cable':'Copper cable';
export const cableMaterial=(c:Pick<Cable,'type'|'media'>):Cable['media']=>c.type?CABLE_TYPES[c.type].material:c.media;
/** Tray icon styling: jacket colour (industry convention: aqua OM4, violet OM4 MPO, yellow OS2, black twinax, orange AOC). */
export const CABLE_STYLE:Record<CableType,{color:string;connector:string;label:string;short:string}>={
 'cat5e-ethernet':{color:'#9ca3af',connector:'RJ-45',label:CABLE_TYPES['cat5e-ethernet'].label,short:'Cat5e'},
 'cat6-ethernet':{color:'#2f6fd6',connector:'RJ-45',label:CABLE_TYPES['cat6-ethernet'].label,short:'Cat6'},
 'cat8-ethernet':{color:'#ea7a14',connector:'RJ-45 (shielded)',label:CABLE_TYPES['cat8-ethernet'].label,short:'Cat8'},
 'om3-lc-lc':{color:'#18c3d1',connector:'LC duplex',label:CABLE_TYPES['om3-lc-lc'].label,short:'OM3 LC'},
 'om5-lc-lc':{color:'#84cc16',connector:'LC duplex',label:CABLE_TYPES['om5-lc-lc'].label,short:'OM5 LC'},
 'os2-sc-apc':{color:'#e3b800',connector:'SC/APC (green)',label:CABLE_TYPES['os2-sc-apc'].label,short:'SC/APC drop'},
 'osfp-dac':{color:'#141a20',connector:'OSFP',label:CABLE_TYPES['osfp-dac'].label,short:'800G DAC'},
 'mpo16-om4':{color:'#7c3aed',connector:'MPO-16',label:CABLE_TYPES['mpo16-om4'].label,short:'MPO-16 OM4'},
 'cat6a-ethernet':{color:'#5b4fd0',connector:'RJ-45',label:CABLE_TYPES['cat6a-ethernet'].label,short:'Cat6A'},
 'om4-lc-lc':{color:'#12a5b8',connector:'LC duplex',label:CABLE_TYPES['om4-lc-lc'].label,short:'OM4 LC'},
 'os2-lc-lc':{color:'#d9a400',connector:'LC duplex',label:CABLE_TYPES['os2-lc-lc'].label,short:'OS2 LC'},
 'sfp28-dac':{color:'#3d434a',connector:'SFP28',label:CABLE_TYPES['sfp28-dac'].label,short:'25G DAC'},
 'qsfp28-dac':{color:'#2b3036',connector:'QSFP28',label:CABLE_TYPES['qsfp28-dac'].label,short:'100G DAC'},
 'qsfp56-dac':{color:'#3a3340',connector:'QSFP56',label:CABLE_TYPES['qsfp56-dac'].label,short:'200G DAC'},
 'qsfpdd-dac':{color:'#1f2a33',connector:'QSFP-DD',label:CABLE_TYPES['qsfpdd-dac'].label,short:'400G DAC'},
 'qsfp28-aoc':{color:'#22b8cf',connector:'QSFP28',label:CABLE_TYPES['qsfp28-aoc'].label,short:'100G AOC'},
 'mpo12-om4':{color:'#12a5b8',connector:'MPO-12',label:CABLE_TYPES['mpo12-om4'].label,short:'MPO OM4'},
 'mpo12-om4-apc':{color:'#12a5b8',connector:'MPO-12 APC',label:CABLE_TYPES['mpo12-om4-apc'].label,short:'MPO OM4 APC'},
 'mpo12-os2':{color:'#facc15',connector:'MPO-12 APC',label:CABLE_TYPES['mpo12-os2'].label,short:'MPO OS2'},
 'stack-cable':{color:'#4b5563',connector:'Stack',label:CABLE_TYPES['stack-cable'].label,short:'Stack'},
 'serial-v35':{color:'#1e3a8a',connector:'Smart Serial · V.35',label:CABLE_TYPES['serial-v35'].label,short:'V.35'},
 'serial-ss-2626x':{color:'#334155',connector:'Smart Serial',label:CABLE_TYPES['serial-ss-2626x'].label,short:'SS b2b'},
 'qsfp28-4x25g-dac':{color:'#1f2937',connector:'QSFP28 ⇉ 4×SFP28',label:CABLE_TYPES['qsfp28-4x25g-dac'].label,short:'4×25G BO'},
 'qsfpdd-2x100g-dac':{color:'#111827',connector:'QSFP-DD ⇉ 2×QSFP28',label:CABLE_TYPES['qsfpdd-2x100g-dac'].label,short:'2×100G BO'},
 'cat6a-sftp':{color:'#3f3a8f',connector:'RJ-45 shielded',label:CABLE_TYPES['cat6a-sftp'].label,short:'Cat6A S/FTP'},
 'cat6-slim28':{color:'#60a5fa',connector:'RJ-45',label:CABLE_TYPES['cat6-slim28'].label,short:'Cat6 slim'},
 'mpo12-om5':{color:'#65a30d',connector:'MPO-12',label:CABLE_TYPES['mpo12-om5'].label,short:'MPO OM5'},
 'mpo24-om4':{color:'#6d28d9',connector:'MPO-24',label:CABLE_TYPES['mpo24-om4'].label,short:'MPO-24 OM4'},
 'mpo12-lc-harness-om4':{color:'#a855f7',connector:'MPO⇉4×LC',label:CABLE_TYPES['mpo12-lc-harness-om4'].label,short:'MPO→4×LC OM4'},
 'mpo12-lc-harness-os2':{color:'#ca8a04',connector:'MPO APC⇉4×LC',label:CABLE_TYPES['mpo12-lc-harness-os2'].label,short:'MPO→4×LC OS2'},
 'qsfpdd-4x100g-dac':{color:'#0f172a',connector:'QSFP-DD⇉4×QSFP56',label:CABLE_TYPES['qsfpdd-4x100g-dac'].label,short:'400G→4×100G DAC'},
 'qsfpdd-4x100g-aoc':{color:'#f97316',connector:'QSFP-DD⇉4×100G',label:CABLE_TYPES['qsfpdd-4x100g-aoc'].label,short:'400G→4×100G AOC'},
 'osfp-2x400g-dac':{color:'#020617',connector:'OSFP⇉2×QSFP-DD',label:CABLE_TYPES['osfp-2x400g-dac'].label,short:'800G→2×400G DAC'},
 'osfp-8x100g-dac':{color:'#1e293b',connector:'OSFP⇉8×QSFP28',label:CABLE_TYPES['osfp-8x100g-dac'].label,short:'800G→8×100G DAC'},
 'qsfpdd-aec':{color:'#0f766e',connector:'QSFP-DD AEC',label:CABLE_TYPES['qsfpdd-aec'].label,short:'400G AEC'},
 'osfp-aec':{color:'#115e59',connector:'OSFP AEC',label:CABLE_TYPES['osfp-aec'].label,short:'800G AEC'},
 'os2-armored-osp':{color:'#b45309',connector:'LC duplex',label:CABLE_TYPES['os2-armored-osp'].label,short:'OS2 armored OSP'},
 'console-rollover':{color:'#38bdf8',connector:'RJ-45 rollover',label:CABLE_TYPES['console-rollover'].label,short:'Console RJ-45'},
 'console-usbc':{color:'#64748b',connector:'USB-C',label:CABLE_TYPES['console-usbc'].label,short:'Console USB-C'},
 'pwr-c13-c14':{color:'#111827',connector:'C13',label:CABLE_TYPES['pwr-c13-c14'].label,short:'C13/C14'},
 'pwr-c19-c20':{color:'#1f2937',connector:'C19',label:CABLE_TYPES['pwr-c19-c20'].label,short:'C19/C20'},
 'pwr-nema515-c13':{color:'#374151',connector:'NEMA 5-15P',label:CABLE_TYPES['pwr-nema515-c13'].label,short:'NEMA 5-15'},
 'pwr-l630-c19':{color:'#4b5563',connector:'L6-30P',label:CABLE_TYPES['pwr-l630-c19'].label,short:'L6-30/C19'},
 'qsfpp-dac':{color:'#4b5563',connector:'QSFP+',label:CABLE_TYPES['qsfpp-dac'].label,short:'40G DAC'},
 'pwr-c15-c14':{color:'#1f2937',connector:'C15',label:CABLE_TYPES['pwr-c15-c14'].label,short:'C15/C14'},
 'pwr-c15-c20':{color:'#111827',connector:'C15',label:CABLE_TYPES['pwr-c15-c20'].label,short:'C15/C20'},
 'pwr-c13-c20':{color:'#1f2937',connector:'C13',label:CABLE_TYPES['pwr-c13-c20'].label,short:'C13/C20'},
};
/** Breakout cable legs: one high-speed cage on the head end fans out to N lower-speed cages. */
/** headOptic / legOptic: the module each end needs (harnesses use real optics; DACs default to DAC plugs). */
export type BreakoutSpec={legs:number;head:CageClass[];leg:string[];legRate:number;headOptic?:Partial<Record<string,OpticKind>>;legOptic?:Partial<Record<string,OpticKind>>};
export const BREAKOUT:Partial<Record<CableType,BreakoutSpec>>={
 'qsfp28-4x25g-dac':{legs:4,head:['QSFP28','QSFP56','QSFP-DD'],leg:['SFP28'],legRate:25},
 'qsfpdd-2x100g-dac':{legs:2,head:['QSFP-DD'],leg:['QSFP28','QSFP56'],legRate:100},
 'qsfpdd-4x100g-dac':{legs:4,head:['QSFP-DD'],leg:['QSFP56'],legRate:100,headOptic:{'QSFP-DD':'DAC400'},legOptic:{QSFP56:'DAC100'}},
 'qsfpdd-4x100g-aoc':{legs:4,head:['QSFP-DD'],leg:['QSFP56','QSFP28'],legRate:100,headOptic:{'QSFP-DD':'AOC400'},legOptic:{QSFP56:'AOC100',QSFP28:'AOC100'}},
 'osfp-2x400g-dac':{legs:2,head:['OSFP','OSFP1600'],leg:['QSFP-DD'],legRate:400,headOptic:{OSFP:'DAC800',OSFP1600:'DAC800'},legOptic:{'QSFP-DD':'DAC400'}},
 'osfp-8x100g-dac':{legs:8,head:['OSFP','OSFP1600'],leg:['QSFP28','QSFP56'],legRate:100,headOptic:{OSFP:'DAC800',OSFP1600:'DAC800'},legOptic:{QSFP28:'DAC100',QSFP56:'DAC100'}},
 'mpo12-lc-harness-om4':{legs:4,head:['QSFP+','QSFP28','QSFP56','QSFP-DD'],leg:['SFP28','SFP+'],legRate:25,headOptic:{'QSFP+':'SR4-40',QSFP28:'SR4-BO',QSFP56:'SR4-BO','QSFP-DD':'SR4-BO'},legOptic:{SFP28:'SR','SFP+':'SR'}},
 'mpo12-lc-harness-os2':{legs:4,head:['QSFP-DD'],leg:['QSFP28','QSFP56'],legRate:100,headOptic:{'QSFP-DD':'DR4-BO'},legOptic:{QSFP28:'DR1',QSFP56:'DR1'}},
};
/** Gb/s each leg runs. The lanes belong to the module, not to the harness: a 40G SR4 has 10G lanes, a 100G SR4 has 25G lanes
    (Cisco whitepaper c11-744077: QSFP-40G-SR4 to 4 × SFP-10G-SR, QSFP-100G-SR4 to 4 × SFP-25G-SR). */
export function breakoutLegRate(type:CableType|undefined,headOptic:string|undefined):number|undefined{const bo=type?BREAKOUT[type]:undefined;return bo&&(type==='mpo12-lc-harness-om4'&&headOptic==='SR4-40'?10:bo.legRate);}
/** The same for a cable on the board. */
export function cableLegRate(b:Board,c:Pick<Cable,'a'|'b'|'type'>):number|undefined{const h=breakoutHead(b,c),d=h&&at(b,h.device);return d?breakoutLegRate(c.type,portOptic(d,h.port)):undefined;}
/** The split a breakout cable needs on its fast port: legs × Gb/s. */
export function breakoutWant(b:Board,c:Pick<Cable,'a'|'b'|'type'>):{head:Endpoint;legs:number;legG:number}|undefined{const bo=c.type?BREAKOUT[c.type]:undefined,head=bo&&breakoutHead(b,c),legG=head&&cableLegRate(b,c);return bo&&head&&legG?{head,legs:bo.legs,legG}:undefined;}
/** The OM4 harness also takes a 40G SR4 module in a 100G or faster cage: that is how such a port feeds 10G ports. */
const headTakes=(type:CableType,cls:string,seated:string):boolean=>type==='mpo12-lc-harness-om4'&&seated==='SR4-40'&&isCageClass(cls)&&opticFitsCage('SR4-40',cls);
/** A leg only links with a port that runs the speed of the lanes. '' or the reason. */
function legRateProblem(hd:Device,head:Endpoint,ld:Device,legE:Endpoint,type:CableType):string{
 const g=breakoutLegRate(type,portOptic(hd,head.port))!,own=physicalPortForSlot(ld,legE.port)?.opticalRates;
 if(!SFP_FAMILY_LEG.has(String(physicalPortForSlot(ld,legE.port)?.connector))||!own?.length||(own as readonly number[]).includes(g))return '';
 return `Each lane of the ${g===10?'40G':'100G'} module in ${title(hd,head)} runs at ${g}G; ${title(ld,legE)} runs at ${own.join('/')}G. ${g===25?'For 10G ports, use a 40G SR4 module, which has 10G lanes.':'For 25G ports, use a 100G SR4 module, which has 25G lanes.'}`;
}
const SFP_FAMILY_LEG=new Set(['SFP','SFP+','SFP28','SFP56']);
/** Module a breakout end needs (head or leg) in this cage; a head keeps the 40G SR4 it already holds. */
export function breakoutOptic(type:CableType,cls:string,head:boolean,seated=''):OpticKind|undefined{const bo=BREAKOUT[type];if(!bo)return;if(head&&headTakes(type,cls,seated))return 'SR4-40';const m=head?bo.headOptic:bo.legOptic;if(m)return m[cls];return head?(cls==='QSFP-DD'?'DAC400':'DAC100'):cls==='QSFP28'||cls==='QSFP56'?'DAC100':'DAC';}
export const isBreakout=(t:CableType|undefined):boolean=>Boolean(t&&BREAKOUT[t]);
/** Which end of a breakout cable is the head (the high-speed cage). */
export function breakoutHead(b:Board,c:Pick<Cable,'a'|'b'|'type'>):Endpoint|undefined{
 const bo=c.type?BREAKOUT[c.type]:undefined;if(!bo)return;
 for(const e of [c.a,c.b]){const d=at(b,e.device),cls=d?cageClass(d,e.port):undefined;if(cls&&bo.head.includes(cls)&&!(bo.leg.includes(cls)&&e===c.b))return e;}
}
/** Next free breakout lane on a head port (1-based), or undefined when all legs are used. */
export function nextBreakoutLane(b:Board,head:Endpoint,type:CableType):number|undefined{
 const bo=BREAKOUT[type];if(!bo)return;const used=new Set(b.cables.filter(c=>c.type===type&&(same(c.a,head)||same(c.b,head))).map(c=>c.lane??1));
 for(let l=1;l<=bo.legs;l++)if(!used.has(l))return l;
}
/** QSFP cage class of a slot (QSFP28 / QSFP56 / QSFP-DD), undefined for SFP/RJ-45/LC/legacy QSFP. */
export function cageClass(d:Pick<Device,'kind'|'reference'|'modelKey'>,port:string):CageClass|undefined{const c=physicalPortForSlot(d,port)?.connector;return isCageClass(c)?c:undefined;}
/** Seated optic; an unset QSFP cage on Meta/OCP gear holds its OCP duplex-LC default, older models keep the legacy 'SR' default so existing labs link as before. */
export const portOptic=(d:Device,port:string):OpticKind=>{const set=d.optics?.[port];if(set)return set;if(physicalPortForSlot(d,port)?.connector==='PON')return d.modelKey==='ciena-3803-mtl'?'XGSPON-ONU':'GPON-ONT';const cls=cageClass(d,port);if(cls)return d.modelKey&&Object.hasOwn(META_SLOTS,d.modelKey)?DEFAULT_CAGE_OPTIC[cls]:'empty'; /* an unseated QSFP-family cage holds nothing — no implicit SFP "SR" (a QSFP cage takes an SFP only in a QSA) */
 const ph=physicalPortForSlot(d,port)?.connector;return ph==='SFP'||ph==='SFP+'||ph==='SFP28'||ph==='SFP56'?'empty':'SR'; /* SFP-family cages too: empty unless seated (boards seat explicitly: src/opticsSeat.ts) */};
/** Optics a tech could seat in this cage for this cable, the currently seated one first if it fits. */
export function opticChoicesFor(d:Device,port:string,type:CableType):QsfpOptic[]{
 const cls=cageClass(d,port);if(!cls)return [];
 const list=qsfpChoices(cls,type),cur=portOptic(d,port);
 return isQsfpOptic(cur)&&list.includes(cur)?[cur,...list.filter(o=>o!==cur)]:list;
}

const same=(a:Endpoint,b:Endpoint)=>a.device===b.device&&a.port===b.port;
const installedAt=(b:Board,e:Endpoint)=>b.cables.find(c=>same(c.a,e)||same(c.b,e));
const title=(d:Device,e:Endpoint)=>portTitle(d,e.port); /* "SW1 Gi1/0/1" (src/portNames.ts) */

function endpointProblem(b:Board,a:Endpoint,z:Endpoint):string{
 const x=at(b,a.device),y=at(b,z.device);
 // the out-of-band management jack (Mgmt0, RJ-45 1G) exists on every managed switch/router/firewall faceplate
 // Mgmt0 is a service port on every switch/router/firewall that physically has an OOB jack (panels.withMgmt /
 // hasMgmtPort); cloud-managed and desktop gear (UniFi, Meraki, home routers) has none.
 const ok=(d:Device,p:string)=>ports(d).includes(p)||(p==='Mgmt0'&&hasMgmtPort(d))||(d.kind==='patch'&&/^Mpo\d+$/.test(p)&&Number(p.slice(3))<=(d.modelKey==='mpo-2u-adapter'?48:d.modelKey==='fhd-1u-4cas'?4:0)); /* cassette rear MPO / MPO adapter ports (until the faceplate models them as slots) */
 return !x||!y||x.id===y.id||!ok(x,a.port)||!ok(y,z.port)?'Choose valid ports on two different devices.':'';
}
function takenProblem(b:Board,a:Endpoint,z:Endpoint,type?:CableType):string{
 // A breakout head takes one cable per leg; every other port takes one cable.
 const busy=(e:Endpoint)=>{const on=b.cables.filter(c=>same(c.a,e)||same(c.b,e));if(!on.length)return false;
  if(type&&isBreakout(type)&&on.every(c=>c.type===type)){const d=at(b,e.device),cls=d?cageClass(d,e.port):undefined;if(cls&&BREAKOUT[type]!.head.includes(cls))return on.length>=BREAKOUT[type]!.legs;}
  return true;};
 return busy(a)||busy(z)?'One of these ports already has a cable.':'';
}
/** Typed cables follow the physical port (portMedium); untyped legacy cables keep the v1 slot-lane rule. */
function laneProblem(a:Endpoint,z:Endpoint,media:Cable['media'],b?:Board,typed=false,/** reading a save */loading=false):string{
 // Lenient on purpose: either the v1 slot lane or the physical port medium may match (old saves keep loading;
 // physical plug checks then decide carrier).
 const ok=(e:Endpoint)=>{if(medium(e.port)===media)return true;const d=typed&&b?at(b,e.device):undefined;return Boolean(d&&(portMedium(d,e.port)===media||(media==='copper'&&(SFP_OPTICS[portOptic(d,e.port) as SfpOptic]?.mode==='copper'||loading&&SFP_FAMILY_LEG.has(String(physicalPortForSlot(d,e.port)?.connector))))/* in a save, any SFP cage: its copper module may have been swapped under the cable */));};
 return ok(a)&&ok(z)?'':'Cable medium must match both simulator slot lanes.';
}
/** What makes a saved cable unreadable: ports that do not exist, or a port that is already taken. A cable that does not fit its module or
    cage loads as a down link with the reason (inspectCableCompatibility): the app lets a learner change a module under a plugged cable, and
    one such cable must never keep the whole workspace from opening. */
export function cableIssue(b:Board,a:Endpoint,z:Endpoint,media:Cable['media'],type?:CableType):string{
 return endpointProblem(b,a,z)||laneProblem(a,z,media,b,Boolean(type),true)||takenProblem(b,a,z,type);
}

function dacProblem(d:Device,e:Endpoint):string{
 if(!portSupportsSfp28Dac(d,e.port))return `An SFP28 DAC needs SFP28 or SFP+ cages (it links at 10G in an SFP+ cage); ${title(d,e)} is ${endpointConnectorText(d,e.port)}.`;
 const optic=portOptic(d,e.port);
 return optic==='DAC'?'':`${title(d,e)} has ${optic==='empty'?'an empty cage':`${optic} selected`}. Select DAC at both ends; the integrated twinax plugs take the place of optical modules.`;
}

/** PON point-to-point (GPON G.984.2 or XGS-PON G.9807.1; OLT ↔ passive splitter ↔ ONU/ONT) on an OS2 SC/APC drop. */
export const gponRole=(d:Device,p:string):'olt'|'ont'|undefined=>{
 if(d.modelKey==='pon-splitter-1x32')return p==='Fo1'?'ont':'olt';
 const ph=physicalPortForSlot(d,p);if(ph?.connector==='PON')return 'ont';
 const o=portOptic(d,p);return o==='GPON-OLT'||o==='XGSPON-OLT'?'olt':o==='GPON-ONT'||o==='XGSPON-ONU'?'ont':undefined;
};
const ponGen=(d:Device,p:string):'xgs'|'gpon'|'passive'|undefined=>{
 if(d.modelKey==='pon-splitter-1x32')return 'passive';
 const o=portOptic(d,p);if(o==='XGSPON-OLT'||o==='XGSPON-ONU')return 'xgs';if(o==='GPON-OLT'||o==='GPON-ONT')return 'gpon';
 return physicalPortForSlot(d,p)?.connector==='PON'?(d.modelKey==='ciena-3803-mtl'?'xgs':'gpon'):undefined;
};
function gponProblem(x:Device,a:Endpoint,y:Device,z:Endpoint,type?:CableType):string{
 if(type!=='os2-sc-apc')return `A PON port only takes an OS2 SC/APC simplex drop; ${CABLE_TYPES[type??'os2-lc-lc']?.label??'this cable'} does not fit SC/APC.`;
 const ra=gponRole(x,a.port),rz=gponRole(y,z.port);
 for(const [d,e,r] of [[x,a,ra],[y,z,rz]] as const)if(!r)return `${title(d,e)} is ${endpointConnectorText(d,e.port)}: an SC/APC PON drop needs a PON port or a GPON / XGS-PON SFP (OLT/ONU) in an SFP/SFP+ cage.`;
 if(ra===rz)return ra==='olt'?'Two PON OLT optics face each other: an OLT must meet a passive splitter trunk or an ONU/ONT.':'Two ONUs/ONTs face each other: connect one end to an OLT (or passive PON splitter branch).';
 const ga=ponGen(x,a.port),gz=ponGen(y,z.port);
 if(ga&&gz&&ga!=='passive'&&gz!=='passive'&&ga!==gz)return 'PON wavelength mismatch: GPON uses 1490/1310 nm while XGS-PON uses 1577/1270 nm — match GPON↔GPON or XGS-PON Micro-OLT (XGSPON-OLT)↔XGS-PON ONU.';
 return '';
}
function ponProblem(b:Board,c:Cable,x:Device,y:Device):string{
 const local=gponProblem(x,c.a,y,c.b,c.type);if(local)return local;
 // Passive 1×32 PON splitter: check wavelength/role across Fo1 (trunk) ↔ branch ports against connected active peers.
 for(const [spl,splPort,actDev,actEnd] of [[x,c.a.port,y,c.b],[y,c.b.port,x,c.a]] as const){
  if(spl.modelKey!=='pon-splitter-1x32'||actDev.modelKey==='pon-splitter-1x32')continue;
  for(const k of b.cables){
   if(k.id===c.id)continue;
   const onA=k.a.device===spl.id,onB=k.b.device===spl.id;if(!onA&&!onB)continue;
   const sp=onA?k.a.port:k.b.port,peerEnd=onA?k.b:k.a;
   if((splPort==='Fo1')===(sp==='Fo1'))continue; // opposite side of the splitter only
   const peer=at(b,peerEnd.device);if(!peer||peer.modelKey==='pon-splitter-1x32')continue;
   const pr=gponProblem(actDev,actEnd,peer,peerEnd,k.type??c.type);if(pr)return pr;
  }
 }
 return '';
}
/** Stacking family of a model (StackWise-480, StackWise-1T, Virtual Chassis …), from its rear stack ports. */
/** Serial WAN cables (Smart Serial). */
export const isSerialCable=(t?:CableType)=>t==='serial-v35'||t==='serial-ss-2626x';
/** Which end of a serial cable is DCE (supplies the clock; `clock rate` belongs there). Default: the B end (where the
    cable was finished — the female V.35 / DCE-marked end), overridable per cable with Cable.dce. */
export function serialDce(c:Pick<Cable,'type'|'dce'|'a'|'b'>):Endpoint|undefined{if(!isSerialCable(c.type))return;return c.dce==='a'?c.a:c.b;}
export const stackFamily=(d:Pick<Device,'kind'|'reference'|'modelKey'>)=>STACK_FAMILY[d.modelKey??(d.kind==='switch'&&!d.reference?'c9300-48p':'')]??'';
function stackProblem(d:Device,e:Endpoint):string{
 return physicalPortForSlot(d,e.port)?.connector==='STACK'?'':`A stacking cable only fits a dedicated stack port; ${title(d,e)} is ${endpointConnectorText(d,e.port)}.`;
}
function breakoutProblem(b:Board,c:Cable):string{
 const bo=BREAKOUT[c.type!]!,label=CABLE_TYPES[c.type!].label,head=breakoutHead(b,c);
 if(!head){const [x,y]=[at(b,c.a.device)!,at(b,c.b.device)!];return `${label} needs a ${bo.head.join('/')} cage on one end; ${title(x,c.a)} is ${endpointConnectorText(x,c.a.port)} and ${title(y,c.b)} is ${endpointConnectorText(y,c.b.port)}.`;}
 const legE=same(head,c.a)?c.b:c.a,ld=at(b,legE.device)!,cls=cageClass(ld,legE.port)??physicalPortForSlot(ld,legE.port)?.connector;
 if(!cls||!bo.leg.includes(cls))return `The leg of ${label} plugs into a ${bo.leg.join('/')} cage; ${title(ld,legE)} is ${endpointConnectorText(ld,legE.port)}.`;
 if(c.lane!==undefined&&(c.lane<1||c.lane>bo.legs))return `${label} has ${bo.legs} legs; lane ${c.lane} does not exist.`;
 if(bo.headOptic||bo.legOptic){const hd=at(b,head.device)!,hc=cageClass(hd,head.port)!;
  for(const [d,e,want] of [[hd,head,breakoutOptic(c.type!,hc,true,portOptic(hd,head.port))],[ld,legE,breakoutOptic(c.type!,cls,false)]] as const)if(want&&portOptic(d,e.port)!==want)return `${label}: ${title(d,e)} needs ${QSFP_OPTICS[want as QsfpOptic]?.short??want} (it has ${portOptic(d,e.port)}).`;
  const slow=legRateProblem(hd,head,ld,legE,c.type!);if(slow)return slow;}
 /* a DAC or AOC has its plugs built in, so there is no separate module in either port */
 if(!/harness/.test(c.type!))for(const e of [head,legE]){const d=at(b,e.device)!,o=portOptic(d,e.port);if(o!=='empty'&&!/^(DAC|AEC|AOC|ACC)/.test(o))return `${label} has its own plugs, but ${title(d,e)} holds a ${QSFP_OPTICS[o as QsfpOptic]?.short??SFP_OPTICS[o as SfpOptic]?.short??o} module. Take the module out, or use a cable that fits it.`;}
 return '';
}
/** Direct MPO trunk between two parallel optics needs Type B (key-up to key-up): Type A lands Tx on Tx, Type C swaps pairs. */
/** MPO keying and fibre count: MPO-12 adapters/cassettes take MPO-12; MPO-16 (offset key, 16 fibres) never mates an
    MPO-12 adapter; MPO-24 (2 × 12 rows) fits an MPO adapter but not an MPO-12 cassette. */
function mpoSlotProblem(d:Device,e:Endpoint,type:CableType):string{
 const cas=/pinned \(male\)/.test(physicalPortForSlot(d,e.port)?.label??''),label=CABLE_TYPES[type].label;
 if(type==='mpo16-om4')return `${label} cannot mate ${title(d,e)}: MPO-16 has an offset key and 16 fibres; this is an MPO-12 ${cas?'cassette':'adapter'}.`;
 if(type==='mpo24-om4'&&cas)return `${label} cannot mate ${title(d,e)}: an MPO-24 (2 rows × 12) does not fit an MPO-12 cassette.`;
 return '';
}
/** MPO gender (IEC 61754-7): every mated pair is one pinned (male) and one unpinned (female) connector. Optic receptacles
    and cassette rears are pinned, so trunk ends there must be unpinned; through an MPO adapter the two plugs must differ.
    `mpoGender` names the a-end then the b-end: FF (default), MF (a pinned), MM. */
export const mpoEndPinned=(c:Pick<Cable,'mpoGender'>,end:'a'|'b')=>c.mpoGender==='MM'||(c.mpoGender==='MF'&&end==='a');
function mpoGenderProblem(b:Board,c:Cable):string{
 if(!isMpoTrunk(c.type))return '';
 for(const end of ['a','b'] as const){
  const e=c[end],d=at(b,e.device);if(!d)continue;const pinned=mpoEndPinned(c,end),p=physicalPortForSlot(d,e.port);
  if(d.kind!=='patch'){if(pinned)return `MPO gender: the pinned (male) end of this trunk cannot mate ${title(d,e)} — transceiver receptacles are pinned; use an unpinned (female) end.`;continue;}
  if(p?.connector!=='MPO')continue;
  if(/pinned \(male\)/.test(p.label)){if(pinned)return `MPO gender: ${title(d,e)} is a pinned cassette; a pinned trunk end collides with its guide pins — use an unpinned (female) end.`;continue;}
  // adapter: compare with the plug on the other side of the same adapter
  const n=Number(/^Mpo(\d+)$/.exec(e.port)?.[1]??0),other=n?`Mpo${n%2?n+1:n-1}`:'';
  const oc=b.cables.find(x=>x.id!==c.id&&isMpoTrunk(x.type)&&((x.a.device===d.id&&x.a.port===other)||(x.b.device===d.id&&x.b.port===other)));
  if(!oc)continue;const op=mpoEndPinned(oc,oc.a.device===d.id&&oc.a.port===other?'a':'b');
  if(op===pinned)return pinned?`MPO gender: pinned meets pinned through ${title(d,e)} — the guide pins collide; one side of each adapter must be unpinned.`:`MPO gender: unpinned meets unpinned through ${title(d,e)} — no guide pins, so the fibres do not align; one side of each adapter must be pinned (e.g. a male-to-female trunk).`;
 }
 return '';
}
function mpoPolarityProblem(c:Cable):string{
 const p=(c as {polarity?:'A'|'B'|'C'}).polarity;if(!isMpoTrunk(c.type)||!p||p==='B')return '';
 return p==='A'?'MPO polarity: a Type A trunk (key-up to key-down) used directly between two parallel optics lands transmit on transmit — no light received. Use a Type B trunk, or Type A with a flipped (A-to-A) patch cord at one end.'
  :'MPO polarity: Type C (pair-flipped) does not work for parallel optics such as SR4/DR4 — use a Type B trunk.';
}
function qsfpEndProblem(d:Device,e:Endpoint,type:CableType):string{
 const label=CABLE_TYPES[type].label;
 if(d.kind==='patch'){
  // Structured MPO: cassette rears (fhd-1u-4cas Mpo1–4) and MPO adapter panels (mpo-2u-adapter Mpo1–48) take MPO trunks.
  if(physicalPortForSlot(d,e.port)?.connector==='MPO'&&isMpoTrunk(type))return mpoSlotProblem(d,e,type);
  return physicalPortForSlot(d,e.port)?.connector==='MPO'?`${label} cannot plug into ${title(d,e)}: it is an MPO adapter; use an MPO-12 trunk.`:`${label} cannot run through the LC patch panel: plug MPO trunks into a cassette rear (Mpo1–Mpo4) or an MPO adapter panel, or connect the two QSFP cages directly.`;
 }
 const cls=cageClass(d,e.port);
 if(!cls)return `${label} needs a QSFP28/QSFP56/QSFP-DD cage; ${title(d,e)} is ${endpointConnectorText(d,e.port)}.`;
 const optic=portOptic(d,e.port);
 if(optic==='empty')return `No transceiver in ${title(d,e)}: the ${cls} cage is empty. Seat a ${cls} module that takes ${label}${type==='om4-lc-lc'||type==='om3-lc-lc'||type==='os2-lc-lc'?', or a QSA28 adapter + SFP28 optic for a single SFP peer':''}.`;
 if(!isQsfpOptic(optic))return `${title(d,e)} is a ${cls} cage with ${`${/^[AEFHILMNORSX8]/.test(optic)?'an':'a'} ${optic} SFP setting`}. Seat a ${cls} module that takes ${label}.`;
 const o=QSFP_OPTICS[optic];
 if(!opticFitsCage(optic,cls))return `${title(d,e)} is a ${CAGE_TXT[cls]} cage; a ${o.cls} ${o.short} module does not fit.`;
 if(o.cable!==type&&!sameFibreFamily(o.cable,type)&&!(o as {alt?:readonly CableType[]}).alt?.includes(type))return `Optic/cable mismatch: ${title(d,e)} has ${o.short}, which takes ${CABLE_TYPES[o.cable].label}, not ${label}.`;
 return '';
}
const CAGE_TXT:Record<CageClass,string>={'QSFP+':'40G QSFP+',QSFP28:'100G QSFP28',QSFP56:'200G QSFP56',QSFP112:'400G QSFP112','QSFP-DD':'400G QSFP-DD','QSFP-DD800':'800G QSFP-DD800',OSFP:'800G OSFP','OSFP-RHS':'OSFP-RHS (flat-top, riding heat sink)',OSFP1600:'1.6T OSFP (twin-port 2 × 800G)'};
/** A QSFP cage with a QSA/QSA28 adapter talks to an SFP port carrying the same SFP optic type at the adapter's rate. */
function qsaPairOk(b:Board,ends:Endpoint[]):boolean{
 if(ends.length!==2)return false;const [p,q]=ends.map(e=>({d:at(b,e.device)!,e}));
 const qs=[p,q].find(x=>x.d&&cageClass(x.d,x.e.port)),sf=[p,q].find(x=>x!==qs);if(!qs||!sf?.d)return false;
 const inner=qsaInner(portOptic(qs.d,qs.e.port)),so=portOptic(sf.d,sf.e.port),rates=physicalPortForSlot(sf.d,sf.e.port)?.opticalRates??[];
 const rate=isQsfpOptic(portOptic(qs.d,qs.e.port))?QSFP_OPTICS[portOptic(qs.d,qs.e.port) as QsfpOptic].rate:0;
 return Boolean(inner&&so===inner&&!cageClass(sf.d,sf.e.port)&&((rates as number[]).includes(rate)||!rates.length));
}
/** PMDs that interoperate end to end (same lanes, wavelengths and modulation; the link reach is the shorter module's). */
const INTEROP:readonly (readonly string[])[]=[['CWDM4','CWDM4-2K'],['DR1','FR1','LR1'],['DR4-400','DR4P-400','XDR4-400','DR4-BO','DR4-400R'],['2xDR4-800','2xDR4-800R'],['DR8-800','DR8-800R'],['SR4','SR4-BO'],['ZR-400','ZRP-400']];
export const interoperable=(a:string,b:string)=>a===b||INTEROP.some(g=>g.includes(a)&&g.includes(b));
/** The module on a leg of each parallel module that splits. */
export const BO_LEG:Record<string,string>={'SR4-BO':'SR','SR4-40':'SR','DR4-BO':'DR1'};
/** Two modules that form a working link: the same type, an interoperable one, a BiDi pair, an SFP facing its QSA adapter, or a breakout leg. */
export function modulesPair(a:string,z:string):boolean{
 const bo=(x:string,y:string)=>BO_LEG[x]===y;if(bo(a,z)||bo(z,a))return true; /* a breakout module and the module on one of its legs */
 const pon=/^(X?GS?PON|GPON)-(OLT|ONT|ONU)$/,x=pon.exec(a),y=pon.exec(z);if(x||y)return Boolean(x&&y&&x[1]===y[1]&&(x[2]==='OLT')!==(y[2]==='OLT')); /* PON: the provider side only talks to a subscriber side */
 const pair=(SFP_OPTICS as Record<string,{pair?:string}>)[a]?.pair;return pair?pair===z:interoperable(a,z)||qsaInner(a)===z||qsaInner(z)===a;}
function qsfpPairProblem(x:Device,a:Endpoint,y:Device,z:Endpoint):string{
 if(x.kind==='patch'||y.kind==='patch')return ''; // structured MPO: optics are compared end to end by the engine (fiberPath)
 const ox=portOptic(x,a.port),oy=portOptic(y,z.port);
 if(ox===oy||interoperable(String(ox),String(oy)))return '';
 const r=(o:OpticKind)=>isQsfpOptic(o)?`${QSFP_OPTICS[o].short}, ${QSFP_OPTICS[o].rate} Gb/s`:o;
 const sx=isQsfpOptic(ox)?QSFP_OPTICS[ox]:undefined,sy=isQsfpOptic(oy)?QSFP_OPTICS[oy]:undefined;
 const why=sx&&sy?(sx.rate!==sy.rate?`line rates differ (${sx.rate}G vs ${sy.rate}G)`:`same ${sx.rate}G rate but different PMDs (${(sx as {standard?:string}).standard??sx.short}${sx.wavelength?` @ ${sx.wavelength} nm`:''} vs ${(sy as {standard?:string}).standard??sy.short}${sy.wavelength?` @ ${sy.wavelength} nm`:''}): wavelengths, lane count or modulation do not match, so neither receiver locks`):'the modules are different types';
 return `Optic/speed mismatch: ${title(x,a)} (${r(ox)}) ↔ ${title(y,z)} (${r(oy)}): ${why}. Both ends need the same (or an interoperable) PMD.`;
}

function fiberEndpointProblem(d:Device,e:Endpoint,type:FiberType):string{
 const p=physicalPortForSlot(d,e.port);
 if(p?.connector==='LC')return '';
 if(cageClass(d,e.port))return qsfpEndProblem(d,e,type);
 if(!p?.opticalRates?.length)return `${CABLE_TYPES[type].label} needs duplex LC at a patch panel or supported SR/LR module; ${title(d,e)} is ${endpointConnectorText(d,e.port)}.`;
 const mm=type!=='os2-lc-lc',ok=sfpChoices(p.opticalRates,type),required=ok[0]??(mm?'SR':'LR'),optic=portOptic(d,e.port);
 if(optic==='empty')return `${title(d,e)} has an empty ${p.connector} cage. Install ${required} for ${CABLE_TYPES[type].label}.`;
 if(optic==='DAC')return `${title(d,e)} is set to DAC (copper twinax); it cannot carry LC fiber. Install ${required} for ${CABLE_TYPES[type].label}.`;
 if(!isSfpOptic(optic)||!ok.includes(optic)){
  // 802.3z: 1000BASE-LX runs 550 m on 50/62.5 µm multimode only through a mode-conditioning patch cord at each end.
  if(optic==='LX'&&mm)return `${title(d,e)} has a 1000BASE-LX (1310 nm single-mode laser): on ${CABLE_TYPES[type].label} it needs a mode-conditioning patch cord at each end (802.3z, 550 m) — not modelled here. Use 1000BASE-SX (SR) on multimode, or OS2 for LX.`;
  const s=isSfpOptic(optic)?SFP_OPTICS[optic]:undefined;
  return s&&s.mode===(mm?'mmf':'smf')?`${title(d,e)} has ${s.short}, which runs at ${s.rates.join('/')} Gb/s; this ${p.connector} port runs ${p.opticalRates.join('/')} Gb/s. Install ${required}.`
   :`Optical mismatch: ${title(d,e)} is set to ${optic}; ${CABLE_TYPES[type].label} requires ${mm?'SR (multimode)':'LR or another single-mode optic (LX/ER/ZR/ZX)'}. Install matching optics and use multimode fibre with SR or OS2 with LR.`;
 }
 return '';
}

type FiberRun={segments:Cable[];active:Endpoint[];open:Endpoint[];loop:boolean;/** The run enters an MPO cassette: the engine (net/fiberPath) evaluates it end to end. */cassette?:boolean};
/** The lab's two LC slots are the two sides of one passive through-run, not a switch. */
function fiberRun(b:Board,c:Cable):FiberRun{
 const result:FiberRun={segments:[c],active:[],open:[],loop:false};
 const visited=new Set([c.id]);
 for(let end of [c.a,c.b]){
  for(;;){
   const d=at(b,end.device);
   if(d?.kind!=='patch'&&d?.modelKey!=='polatis-7000n'){result.active.push(end);break;}
   if(d.kind==='patch'&&PATCH_SPEC[d.modelKey??'']?.cassettes?.length){result.cassette=true;break;} // LC → cassette → MPO trunk: structured path
   const other=d.modelKey==='polatis-7000n'?(d.power!==false?ocsPartner(d as never,end.port):undefined):d.modelKey==='pon-splitter-1x32'?(end.port==='Fo1'?b.cables.map(k=>k.a.device===d.id?k.a.port:k.b.device===d.id?k.b.port:'').find(p=>p&&p!=='Fo1'):'Fo1'):patchPartner(end.port);
   if(!other){result.open.push(end);break;}
   const nextEnd={device:d.id,port:other},next=installedAt(b,nextEnd);
   if(!next){result.open.push(nextEnd);break;}
   if(visited.has(next.id)){result.loop=true;return result;}
   visited.add(next.id);
   result.segments.push(next);
   end=same(next.a,nextEnd)?next.b:next.a;
  }
 }
 return result;
}

type CableCheck={problem:string;ends:Endpoint[];material:Cable['media']};
/** Plug/fiber-family checks for placement and for installed cables; no occupancy or power checks here. */
export function inspectCableCompatibility(b:Board,c:Cable,allowOpen=false):CableCheck{
 const ends=[c.a,c.b],material=cableMaterial(c);
 const result=(problem:string,active=ends,actualMaterial=material):CableCheck=>({problem,ends:active,material:actualMaterial});
 const invalid=endpointProblem(b,c.a,c.b)||laneProblem(c.a,c.b,c.media,b,Boolean(c.type));
 if(invalid)return result(invalid);
 const [x,y]=ends.map(e=>at(b,e.device)!);
 if(c.type&&CABLE_TYPES[c.type].media!==c.media)return result('Cable slot lane does not match the named cable type.');
 if(isServiceCable(c.type))return result(`${CABLE_TYPES[c.type!].label} is a console/power cord: it belongs on board.serviceCables (service plane), not the data plane.`);
 // Duplex LC polarity: a straight (A-to-A) cord between two transceivers puts Tx on Tx — no light at either Rx.
 if(c.cordPolarity==='A-A'&&isLcFiber(c.type)&&x.kind!=='patch'&&y.kind!=='patch')return result('Duplex polarity A-to-A: transmit lands on transmit, so neither receiver sees light (Rx LOS). Use an A-to-B (crossed) duplex cord, or flip one uniboot connector.');
 if(c.type==='os2-sc-apc'||physicalPortForSlot(x,c.a.port)?.connector==='PON'||physicalPortForSlot(y,c.b.port)?.connector==='PON')return result(ponProblem(b,c,x,y),[c.a,c.b]);
 // Serial WAN: Smart Serial ports take only serial cables (and serial cables only Smart Serial ports); one end is DCE.
 {const sx=physicalPortForSlot(x,c.a.port)?.connector==='SmartSerial',sy=physicalPortForSlot(y,c.b.port)?.connector==='SmartSerial',st=isSerialCable(c.type);
  if(st||sx||sy){if(!st)return result(`${sx?title(x,c.a):title(y,c.b)} is a Smart Serial WAN port: use a serial cable (V.35 DTE↔DCE or a Smart Serial back-to-back cable).`);
   if(!sx||!sy)return result(`A ${CABLE_TYPES[c.type!].label} only fits Smart Serial WAN ports; ${!sx?title(x,c.a):title(y,c.b)} is ${endpointConnectorText(!sx?x:y,(!sx?c.a:c.b).port)}.`);
   return result('');}}
 if(c.type==='stack-cable')return result(stackProblem(x,c.a)||stackProblem(y,c.b)||(stackFamily(x)!==stackFamily(y)?`Stack families do not mix: ${title(x,c.a)} is ${stackFamily(x)}, ${title(y,c.b)} is ${stackFamily(y)}.`:''));
 if(c.type&&isBreakout(c.type))return result(breakoutProblem(b,c));
 if(c.media==='copper'){
  // Twisted pair needs an RJ-45 at both ends: a data jack, or a copper SFP (1000BASE-T / 10GBASE-T) seated in an SFP cage.
  // Untyped legacy copper keeps its loose rules for plain jacks, but an RJ-45 plug still cannot enter an empty or optical cage.
  const label=c.type?CABLE_TYPES[c.type].label:'Copper patch cord';
  {const w=wiringProblem(c);if(w)return result(w);} /* crimp / punch-down faults (open, short, reversed pair) */
  for(const [d,e] of [[x,c.a],[y,c.b]] as const){
   if(d.kind==='patch')continue;
   const cc=physicalPortForSlot(d,e.port)?.connector,sfpCage=cc==='SFP'||cc==='SFP+'||cc==='SFP28'||cc==='SFP56',o=portOptic(d,e.port),cu=sfpCage&&SFP_OPTICS[o as SfpOptic]?.mode==='copper';
   if((sfpCage||isCageClass(cc))&&!cu)return result(`No transceiver: an RJ-45 plug cannot enter ${title(d,e)} (${cc} cage${o&&o!=='empty'?` holding ${o}`:''}). Seat a copper SFP — 1000BASE-T (GLC-TE / SFP-1G-T) for a 1G peer or 10GBASE-T SFP+ (SFP-10G-T) for 10G — or use a native RJ-45 port.`);
   if(!c.type)continue;
   if(cc!=='RJ45'&&cc!=='management'&&!cu)return result(`Port types do not mate: ${label} needs an RJ-45 Ethernet jack (or a copper SFP); ${title(d,e)} is ${endpointConnectorText(d,e.port)}.`);
   // SFP-10G-T modules are specified for about 30 m on Cat6A; Cat5e is not a 10GBASE-T medium.
   if(cu&&o==='T10G'&&c.type==='cat5e-ethernet')return result(`${title(d,e)} has a 10GBASE-T SFP+ (rated ≈ 30 m on Cat6A): Cat5e is not specified for 10GBASE-T. Use Cat6A, or a 1000BASE-T SFP for a 1G link.`);
  }
  return result('');
 }
 if(c.type==='sfp28-dac')return result(dacProblem(x,c.a)||dacProblem(y,c.b));
 if(c.type&&QSFP_ONLY_CABLES.has(c.type))return result(qsfpEndProblem(x,c.a,c.type)||qsfpEndProblem(y,c.b,c.type)||qsfpPairProblem(x,c.a,y,c.b)||mpoGenderProblem(b,c)||(x.kind!=='patch'&&y.kind!=='patch'?mpoPolarityProblem(c):''));

 const run=fiberRun(b,c);
 const typed=run.segments.find(s=>s.type)?.type;
 if(typed){
  if(!isLcFiber(typed))return result('Passive LC patch panels carry only fiber; DAC is a direct copper twinax connection.');
  for(const segment of run.segments){
   if(segment.media!=='fiber'||(segment.type&&!(isLcFiber(segment.type)&&(segment.type==='os2-lc-lc')===(typed==='os2-lc-lc'))))return result(`Fiber family mismatch across passive LC run: ${cableLabel(segment)} cannot continue ${CABLE_TYPES[typed].label}. Use one fiber family from end to end.`);
  }
  if(run.loop)return result('Passive LC patch loop has no active optical endpoints.');
  if(run.cassette){for(const e of run.active){const d=at(b,e.device);const pr=d?fiberEndpointProblem(d,e,typed):'';if(pr)return result(pr);}return result('');}
  const profiles:NonNullable<PhysicalPort['opticalRates']>[]=[];
  for(const e of run.active){
   const d=at(b,e.device);
   if(!d)return result('Disconnected endpoint in the passive LC run.');
   const problem=fiberEndpointProblem(d,e,typed);
   if(problem)return result(problem);
   profiles.push(physicalPortForSlot(d,e.port)?.opticalRates??[]);
  }
  const qsfpEnds=run.active.filter(e=>cageClass(at(b,e.device)!,e.port));
  if(qsfpEnds.length){
   if(qsfpEnds.length!==run.active.length&&run.active.length===2&&!qsaPairOk(b,run.active)){const [p,q]=run.active.map(e=>at(b,e.device)!);return result(`Optic mismatch: ${title(p,run.active[0])} and ${title(q,run.active[1])} must both be QSFP optics of the same type (a QSFP CWDM4/FR4 does not talk to an SFP LR).`);}
   if(qsfpEnds.length===2){const problem=qsfpPairProblem(at(b,qsfpEnds[0].device)!,qsfpEnds[0],at(b,qsfpEnds[1].device)!,qsfpEnds[1]);if(problem)return result(problem);}
  }else if(run.active.length===2&&(()=>{const [p,q]=run.active.map(e=>portOptic(at(b,e.device)!,e.port));const pr=(SFP_OPTICS[p as SfpOptic] as {pair?:string}|undefined)?.pair;return isSfpOptic(p)&&isSfpOptic(q)&&(pr?pr!==q:p!==q);})()){const [p,q]=run.active;const op=portOptic(at(b,p.device)!,p.port),oq=portOptic(at(b,q.device)!,q.port);return result(`Optic mismatch: ${title(at(b,p.device)!,p)} has ${op} and ${title(at(b,q.device)!,q)} has ${oq}. Both ends need the same optic type (wavelength and rate).`);}
  else if(profiles.length===2&&!profiles[0].some(rate=>profiles[1].includes(rate)))return result(`Optical line-rate mismatch (${profiles[0].join('/')} vs ${profiles[1].join('/')} Gb/s): use matching rates at both ends.`);
  if(!allowOpen&&run.open.length){const e=run.open[0];return result(`Passive LC run is open at ${title(at(b,e.device)!,e)}; connect it through to a matching active optic.`);}
  return result('',run.active);
 }

 // Type-less saves and challenge scenarios retain their historical optical slots and per-segment
 // carrier. The path evaluator still checks wavelength across purely legacy passive runs.
 if(run.segments.length>1||x.kind==='patch'||y.kind==='patch'){
  if(run.active.some(e=>{const d=at(b,e.device);return d&&portOptic(d,e.port)==='DAC';}))return result('Passive LC patch panels do not carry copper DAC twinax. Use SR/OM4 or LR/OS2 fiber.');
 }
 const local=[[x,c.a],[y,c.b]] as const;
 for(const [d,e] of local){
  if(d.kind!=='patch'&&portOptic(d,e.port)==='empty'){const cc=cageClass(d,e.port)??physicalPortForSlot(d,e.port)?.connector??'SFP';return result(`No transceiver in ${title(d,e)}: it has no carrier (empty ${cc==='SFP'?'SFP':cc} cage — install an optic${cageClass(d,e.port)?', or a QSA28 + SFP28 optic for an SFP peer':''}).`);}
  // A QSFP cage holds a QSFP module, or an SFP optic only inside a QSA/QSA28 adapter (no "SFP setting" in a QSFP cage).
  // (only an explicitly seated SFP key: a legacy model's unseated QSFP cage still defaults to its historical SR lane)
  const cls=d.kind!=='patch'?cageClass(d,e.port):undefined,o=cls?d.optics?.[e.port]:undefined;
  if(cls&&o&&!isQsfpOptic(o))return result(`${title(d,e)} is a ${CAGE_TXT[cls]} cage: an ${o} SFP optic does not fit without a QSA adapter. Seat a ${cls} module, or a QSA28 adapter with an SFP28 optic (port speed 25000).`);
 }
 if(x.kind!=='patch'&&y.kind!=='patch'){
  const ox=portOptic(x,c.a.port),oy=portOptic(y,c.b.port);
  if(ox!==oy&&!qsaPairOk(b,[c.a,c.b]))return result(`Optical mismatch (no carrier): ${title(x,c.a)} (${ox}) cannot link with ${title(y,c.b)} (${oy}).`);
  if(ox==='DAC')return result(dacProblem(x,c.a)||dacProblem(y,c.b),ends,'copper');
 }
 return result('');
}

function namedPairProblem(b:Board,a:Endpoint,z:Endpoint,type:CableType):string{
 const media=CABLE_TYPES[type].media;
 if(laneProblem(a,z,media,b,true)){
  const x=at(b,a.device)!,y=at(b,z.device)!;
  return `Port types do not mate for ${CABLE_TYPES[type].label}: ${title(x,a)} (${endpointConnectorText(x,a.port)}) ↔ ${title(y,z)} (${endpointConnectorText(y,z.port)}).`;
 }
 // Empty id is reserved for this preview; every admitted board cable has a nonempty id.
 return inspectCableCompatibility(b,{id:'',a,b:z,media,type},true).problem;
}
export function cableTypesForPair(b:Board,a:Endpoint,z:Endpoint):CableType[]{
 if(endpointProblem(b,a,z))return [];
 // An empty SFP-family cage is offered the cable a technician would seat a transceiver for (SR for multimode, LR for OS2,
 // DAC plugs): judged on the board with that module seated, as plug mode does.
 return cableTypes.filter(type=>!takenProblem(b,a,z,type)&&!namedPairProblem(withImpliedOptics(b,a,z,type),a,z,type));
}
function withImpliedOptics(b:Board,a:Endpoint,z:Endpoint,type:CableType):Board{
 const o=impliedOptic({id:'',a,b:z,media:CABLE_TYPES[type].media,type});if(!o)return b;
 const need=[a,z].filter(e=>{const d=at(b,e.device);if(!d||d.kind==='patch'||d.optics?.[e.port])return false;const c=physicalPortForSlot(d,e.port)?.connector;return c==='SFP'||c==='SFP+'||c==='SFP28'||c==='SFP56';});
 if(!need.length)return b;
 return {...b,devices:b.devices.map(d=>{const e=need.find(x=>x.device===d.id);return e?{...d,optics:{...d.optics,[e.port]:o}}:d;})};
}
export function cableTypeProblem(b:Board,a:Endpoint,z:Endpoint,type:CableType):string{
 if(isServiceCable(type))return serviceProblem(b,a,z,type);
 return endpointProblem(b,a,z)||takenProblem(b,a,z,cableTypeIsValid(type)?type:undefined)||(!cableTypeIsValid(type)?'Choose a known cable type.':namedPairProblem(b,a,z,type));
}
/** A present-day compatibility error (including incomplete named LC runs), or an empty string. */
export function cableCompatibilityProblem(b:Board,c:Cable):string{
 return inspectCableCompatibility(b,c).problem;
}

/** MPO polarity choices for a trunk (TIA-568.3-D); empty for other cable types. B is the default for parallel optics. */
export const mpoPolarityChoices=(t:CableType|undefined):{value:'A'|'B'|'C';label:string;works:boolean}[]=>isMpoTrunk(t)?[
 {value:'B',label:'Type B · key-up to key-up (parallel optics: SR4/DR4/SR8) — default',works:true},
 {value:'A',label:'Type A · key-up to key-down (needs an A-to-A flip cord for parallel optics)',works:false},
 {value:'C',label:'Type C · pair-flipped (duplex channels only; breaks parallel optics)',works:false}]:[];
/** Set (or clear, with 'B') an MPO trunk's polarity; returns a new board. */
export function setCablePolarity(b:Board,id:string,p:'A'|'B'|'C'):Board{
 return {...b,cables:b.cables.map(c=>c.id!==id||!isMpoTrunk(c.type)?c:p==='B'?(({polarity:_p,...r})=>r)(c as Cable&{polarity?:string}) as Cable:{...c,polarity:p})};
}

/** Breakout leg label (same rule as cableSpec.breakoutLegLabel; kept here to avoid an import cycle at load time). */
const breakoutLegLabel=(legs:number,lane:number)=>legs>4?String.fromCharCode(64+lane):String(lane);
/** TIA-606 label text printed on the flag at each end: the near end reads "<this end> / <far end>"; breakout legs add their leg. */
export function cableEndLabels(b:Board,c:Cable):[string,string]{
 if(c.label)return [c.label,c.label.split(' / ').reverse().join(' / ')];
 const x=at(b,c.a.device),y=at(b,c.b.device);const n=(d:Device|undefined,p:string)=>d?`${d.name}:${portDisplayName(d,p,'label')}`:p; /* SW1:Gi1/0/1 — never the slot id */
 const bo=c.type?BREAKOUT[c.type]:undefined,leg=bo&&c.lane?` · leg ${breakoutLegLabel(bo.legs,c.lane)}`:'';
 const ea=n(x,c.a.port),eb=n(y,c.b.port);return [`${ea} / ${eb}${leg}`,`${eb} / ${ea}${leg}`];
}
