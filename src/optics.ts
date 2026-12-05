/* QSFP-family pluggables used on Meta/OCP data-center switches and NICs. One table drives the
   transceiver picker, cable compatibility, seating rules, port speed and simulated DOM.
   DOM levels are teaching values in the range of the public MSA/OCP specs, not vendor thresholds. */
import type {CableType} from './cabling.ts';

export type CageClass='QSFP28'|'QSFP56'|'QSFP-DD';
/** A cage accepts its own class and every narrower QSFP class (QSFP-DD ⊇ QSFP56 ⊇ QSFP28). */
export const CAGE_RANK:Record<CageClass,number>={QSFP28:1,QSFP56:2,'QSFP-DD':3};
/** Native line rate of the cage in Gb/s. */
export const CAGE_RATE:Record<CageClass,100|200|400>={QSFP28:100,QSFP56:200,'QSFP-DD':400};
export const isCageClass=(v:unknown):v is CageClass=>v==='QSFP28'||v==='QSFP56'||v==='QSFP-DD';

type QsfpSpec={label:string;short:string;color:number;tab:number;cls:CageClass;rate:100|200|400;cable:CableType;
 wavelength:number;tx:number;lowWarn:number;lowAlarm:number;highWarn:number;lossDbPerKm:number;reachM:number;dom:boolean;source:string};
export const QSFP_OPTICS={
 'CWDM4':{label:'100G-CWDM4 OCP · QSFP28 · duplex LC OS2',short:'100G CWDM4',color:0x63a6f5,tab:0x2f6fd6,cls:'QSFP28',rate:100,cable:'os2-lc-lc',wavelength:1311,tx:.5,lowWarn:-11.5,lowAlarm:-13.5,highWarn:3.5,lossDbPerKm:.5,reachM:500,dom:true,source:'https://www.opencompute.org/wiki/Networking/SpecsAndDesigns'},
 'SR4':{label:'100G-SR4 · QSFP28 · MPO-12 OM4',short:'100G SR4',color:0xd8c9a3,tab:0x8e44ad,cls:'QSFP28',rate:100,cable:'mpo12-om4',wavelength:850,tx:-1,lowWarn:-10.3,lowAlarm:-12.3,highWarn:2.4,lossDbPerKm:3,reachM:100,dom:true,source:'https://www.ieee802.org/3/bm/'},
 'PSM4':{label:'100G-PSM4/DR4 · QSFP28 · MPO-12 OS2',short:'100G PSM4',color:0x5d8fd0,tab:0xc99a00,cls:'QSFP28',rate:100,cable:'mpo12-os2',wavelength:1310,tx:-1,lowWarn:-12.6,lowAlarm:-14.6,highWarn:2,lossDbPerKm:.5,reachM:500,dom:true,source:'http://www.psm4.org/'},
 'FR4-200':{label:'200G-FR4 OCP · QSFP56 · duplex LC OS2',short:'200G FR4',color:0x4c8ee8,tab:0x1f5fbf,cls:'QSFP56',rate:200,cable:'os2-lc-lc',wavelength:1311,tx:1.5,lowWarn:-9.1,lowAlarm:-11.1,highWarn:4.5,lossDbPerKm:.5,reachM:2000,dom:true,source:'https://www.opencompute.org/documents/meta-400g-fr4-optical-transceiver-specification-for-ocp-rev0-1-1-pdf/'},
 'FR4-400':{label:'400G-FR4 · QSFP-DD · duplex LC OS2',short:'400G FR4',color:0x3a7be0,tab:0x163f8a,cls:'QSFP-DD',rate:400,cable:'os2-lc-lc',wavelength:1311,tx:2,lowWarn:-7.1,lowAlarm:-9.1,highWarn:5,lossDbPerKm:.5,reachM:2000,dom:true,source:'https://www.opencompute.org/documents/meta-400g-fr4-optical-transceiver-specification-for-ocp-rev0-1-1-pdf/'},
 'DR4-400':{label:'400G-DR4 · QSFP-DD · MPO-12 OS2',short:'400G DR4',color:0x2e6ccc,tab:0xc99a00,cls:'QSFP-DD',rate:400,cable:'mpo12-os2',wavelength:1311,tx:1,lowWarn:-6.4,lowAlarm:-8.4,highWarn:4,lossDbPerKm:.5,reachM:500,dom:true,source:'https://www.ieee802.org/3/bs/'},
 'DAC100':{label:'100G QSFP28 passive DAC · twinax',short:'100G DAC',color:0xc3cad0,tab:0x2b3036,cls:'QSFP28',rate:100,cable:'qsfp28-dac',wavelength:0,tx:0,lowWarn:0,lowAlarm:0,highWarn:0,lossDbPerKm:0,reachM:3,dom:false,source:'https://www.snia.org/technology-communities/sff/specifications'},
 'DAC200':{label:'200G QSFP56 passive DAC · twinax',short:'200G DAC',color:0xc3cad0,tab:0x3a3340,cls:'QSFP56',rate:200,cable:'qsfp56-dac',wavelength:0,tx:0,lowWarn:0,lowAlarm:0,highWarn:0,lossDbPerKm:0,reachM:3,dom:false,source:'https://www.snia.org/technology-communities/sff/specifications'},
 'DAC400':{label:'400G QSFP-DD passive DAC · twinax',short:'400G DAC',color:0xc3cad0,tab:0x1f2a33,cls:'QSFP-DD',rate:400,cable:'qsfpdd-dac',wavelength:0,tx:0,lowWarn:0,lowAlarm:0,highWarn:0,lossDbPerKm:0,reachM:2.5,dom:false,source:'http://www.qsfp-dd.com/specification/'},
 'AOC100':{label:'100G QSFP28 active optical cable',short:'100G AOC',color:0xc3cad0,tab:0xff7a1a,cls:'QSFP28',rate:100,cable:'qsfp28-aoc',wavelength:850,tx:-1,lowWarn:-10.3,lowAlarm:-12.3,highWarn:2.4,lossDbPerKm:0,reachM:30,dom:true,source:'https://www.snia.org/technology-communities/sff/specifications'},
} as const satisfies Record<string,QsfpSpec>;
export type QsfpOptic=keyof typeof QSFP_OPTICS;
export const QSFP_OPTIC_KEYS=Object.keys(QSFP_OPTICS) as QsfpOptic[];
export const isQsfpOptic=(v:unknown):v is QsfpOptic=>typeof v==='string'&&Object.hasOwn(QSFP_OPTICS,v);
export const opticFitsCage=(o:QsfpOptic,cls:CageClass)=>CAGE_RANK[QSFP_OPTICS[o].cls]<=CAGE_RANK[cls];
/** What a technician seats by default in an empty cage of this class (Meta's OCP duplex-LC optics). */
export const DEFAULT_CAGE_OPTIC:Record<CageClass,QsfpOptic>={QSFP28:'CWDM4',QSFP56:'FR4-200','QSFP-DD':'FR4-400'};
/** Cable types that only plug into QSFP-family cages (MPO trunks, DAC, AOC). */
export const QSFP_ONLY_CABLES=new Set<CableType>(['qsfp28-dac','qsfp56-dac','qsfpdd-dac','qsfp28-aoc','mpo12-om4','mpo12-os2']);
/** Optics for one cage and cable type, fastest first. */
export function qsfpChoices(cls:CageClass,type:CableType):QsfpOptic[]{
 return QSFP_OPTIC_KEYS.filter(o=>QSFP_OPTICS[o].cable===type&&opticFitsCage(o,cls)).sort((a,b)=>QSFP_OPTICS[b].rate-QSFP_OPTICS[a].rate);
}
