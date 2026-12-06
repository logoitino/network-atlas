/* QSFP-family pluggables used on Meta/OCP data-center switches and NICs. One table drives the
   transceiver picker, cable compatibility, seating rules, port speed and simulated DOM.
   DOM levels are teaching values in the range of the public MSA/OCP specs, not vendor thresholds. */
import type {CableType} from './cabling.ts';

/** OSFP (800G, NVIDIA/OSFP MSA) is its own family: it does not take QSFP-family modules (adapters not modelled). */
export type CageClass='QSFP28'|'QSFP56'|'QSFP-DD'|'OSFP'|'OSFP1600';
/** A cage accepts its own class and every narrower QSFP class (QSFP-DD ⊇ QSFP56 ⊇ QSFP28). */
export const CAGE_RANK:Record<CageClass,number>={QSFP28:1,QSFP56:2,'QSFP-DD':3,OSFP:10,OSFP1600:11};
/** Native line rate of the cage in Gb/s. */
export const CAGE_RATE:Record<CageClass,100|200|400|800|1600>={QSFP28:100,QSFP56:200,'QSFP-DD':400,OSFP:800,OSFP1600:1600};
export const isCageClass=(v:unknown):v is CageClass=>v==='QSFP28'||v==='QSFP56'||v==='QSFP-DD'||v==='OSFP'||v==='OSFP1600';
const osfpFamily=(c:CageClass)=>c==='OSFP'||c==='OSFP1600';

export type FibreKind='OM3'|'OM4'|'OM5'|'OS2';
/** Physical layer data per optic (public MSA/IEEE values; `approx` marks vendor-typical or uncertain numbers).
    tx = typical launch power used for simulated DOM; txMin/txMax = launch range; rxSens = receiver sensitivity (avg power). */
type Phys={txMin?:number;txMax?:number;rxSens?:number;powerW?:number;connector?:string;fibre?:FibreKind|'copper';reachByFibre?:Partial<Record<FibreKind,number>>;standard?:string;approx?:boolean};
type QsfpSpec={label:string;short:string;color:number;tab:number;cls:CageClass;rate:40|100|200|400|800|1600;cable:CableType;
 wavelength:number;tx:number;lowWarn:number;lowAlarm:number;highWarn:number;lossDbPerKm:number;reachM:number;dom:boolean;source:string}&Phys;
export const QSFP_OPTICS={
 'CWDM4':{standard:'100G-CWDM4-OCP',txMin:-6.5,txMax:2.5,rxSens:-11.5,powerW:3.5,connector:'LC duplex',fibre:'OS2',reachByFibre:{OS2:500},label:'100G-CWDM4 OCP · QSFP28 · duplex LC OS2',short:'100G CWDM4',color:0x63a6f5,tab:0x16a34a,cls:'QSFP28',rate:100,cable:'os2-lc-lc',wavelength:1311,tx:.5,lowWarn:-11.5,lowAlarm:-13.5,highWarn:3.5,lossDbPerKm:.5,reachM:500,dom:true,source:'https://www.opencompute.org/wiki/Networking/SpecsAndDesigns'},
 'SR4':{standard:'100GBASE-SR4',txMin:-8.4,txMax:2.4,rxSens:-10.3,powerW:2.5,connector:'MPO-12',fibre:'OM4',reachByFibre:{OM3:70,OM4:100,OM5:100},label:'100G-SR4 · QSFP28 · MPO-12 OM4',short:'100G SR4',color:0xd8c9a3,tab:0x8e44ad,cls:'QSFP28',rate:100,cable:'mpo12-om4',wavelength:850,tx:-1,lowWarn:-10.3,lowAlarm:-12.3,highWarn:2.4,lossDbPerKm:3,reachM:100,dom:true,source:'https://www.ieee802.org/3/bm/'},
 'PSM4':{standard:'100G-PSM4',txMin:-7,txMax:2,rxSens:-9.8,powerW:3.5,connector:'MPO-12 APC',fibre:'OS2',reachByFibre:{OS2:500},label:'100G-PSM4/DR4 · QSFP28 · MPO-12 OS2',short:'100G PSM4',color:0x5d8fd0,tab:0xc99a00,cls:'QSFP28',rate:100,cable:'mpo12-os2',wavelength:1310,tx:-1,lowWarn:-12.6,lowAlarm:-14.6,highWarn:2,lossDbPerKm:.5,reachM:500,dom:true,source:'http://www.psm4.org/'},
 'FR4-200':{standard:'200GBASE-FR4',txMin:-4.2,txMax:4.5,rxSens:-8.2,powerW:6,connector:'LC duplex',fibre:'OS2',reachByFibre:{OS2:2000},approx:true,label:'200G-FR4 OCP · QSFP56 · duplex LC OS2',short:'200G FR4',color:0x4c8ee8,tab:0x1f5fbf,cls:'QSFP56',rate:200,cable:'os2-lc-lc',wavelength:1311,tx:1.5,lowWarn:-9.1,lowAlarm:-11.1,highWarn:4.5,lossDbPerKm:.5,reachM:2000,dom:true,source:'https://www.opencompute.org/documents/meta-400g-fr4-optical-transceiver-specification-for-ocp-rev0-1-1-pdf/'},
 'FR4-400':{standard:'400GBASE-FR4',txMin:-3.2,txMax:3.5,rxSens:-7.1,powerW:12,connector:'LC duplex',fibre:'OS2',reachByFibre:{OS2:2000},label:'400G-FR4 · QSFP-DD · duplex LC OS2',short:'400G FR4',color:0x3a7be0,tab:0x163f8a,cls:'QSFP-DD',rate:400,cable:'os2-lc-lc',wavelength:1311,tx:2,lowWarn:-7.1,lowAlarm:-9.1,highWarn:5,lossDbPerKm:.5,reachM:2000,dom:true,source:'https://www.opencompute.org/documents/meta-400g-fr4-optical-transceiver-specification-for-ocp-rev0-1-1-pdf/'},
 'DR4-400':{standard:'400GBASE-DR4',txMin:-2.9,txMax:4,rxSens:-5.9,powerW:10,connector:'MPO-12 APC',fibre:'OS2',reachByFibre:{OS2:500},label:'400G-DR4 · QSFP-DD · MPO-12 OS2',short:'400G DR4',color:0x2e6ccc,tab:0xc99a00,cls:'QSFP-DD',rate:400,cable:'mpo12-os2',wavelength:1311,tx:1,lowWarn:-6.4,lowAlarm:-8.4,highWarn:4,lossDbPerKm:.5,reachM:500,dom:true,source:'https://www.ieee802.org/3/bs/'},
 'CWDM4-2K':{standard:'100G-CWDM4 MSA',txMin:-6.5,txMax:2.5,rxSens:-11.5,powerW:3.5,connector:'LC duplex',fibre:'OS2',reachByFibre:{OS2:2000},label:'100G-CWDM4 MSA (2 km) · QSFP28 · duplex LC OS2',short:'100G CWDM4 2 km',color:0x5f9ef0,tab:0x16a34a,cls:'QSFP28',rate:100,cable:'os2-lc-lc',wavelength:1311,tx:.5,lowWarn:-9.5,lowAlarm:-11.5,highWarn:3.5,lossDbPerKm:.5,reachM:2000,dom:true,source:'http://www.cwdm4-msa.org/'},
 'LR4':{standard:'100GBASE-LR4',txMin:-4.3,txMax:4.5,rxSens:-10.6,powerW:4.5,connector:'LC duplex',fibre:'OS2',reachByFibre:{OS2:10000},label:'100GBASE-LR4 · QSFP28 · duplex LC OS2 · 10 km',short:'100G LR4',color:0x3b6fd6,tab:0x2563eb,cls:'QSFP28',rate:100,cable:'os2-lc-lc',wavelength:1310,tx:1,lowWarn:-8.6,lowAlarm:-10.6,highWarn:4.5,lossDbPerKm:.4,reachM:10000,dom:true,source:'https://www.ieee802.org/3/ba/'},
 'ER4L':{standard:'100G-ER4-Lite',txMin:-2.9,txMax:2.9,rxSens:-20,powerW:4.5,connector:'LC duplex',fibre:'OS2',reachByFibre:{OS2:40000},approx:true,label:'100G-ER4 Lite · QSFP28 · duplex LC OS2 · 40 km (with FEC)',short:'100G ER4-Lite',color:0x2f5fc0,tab:0xdc2626,cls:'QSFP28',rate:100,cable:'os2-lc-lc',wavelength:1310,tx:1,lowWarn:-18,lowAlarm:-20,highWarn:4,lossDbPerKm:.35,reachM:40000,dom:true,source:'https://www.ieee802.org/3/ba/ (ER4); ER4-Lite is an industry variant'},
 'ZR4':{standard:'100G-ZR4',txMin:0,txMax:5,rxSens:-28,powerW:5.5,connector:'LC duplex',fibre:'OS2',reachByFibre:{OS2:80000},approx:true,label:'100G-ZR4 · QSFP28 · duplex LC OS2 · 80 km (SOA-amplified)',short:'100G ZR4',color:0x2a52a8,tab:0xf4f4f5,cls:'QSFP28',rate:100,cable:'os2-lc-lc',wavelength:1310,tx:2,lowWarn:-26,lowAlarm:-28,highWarn:5,lossDbPerKm:.35,reachM:80000,dom:true,source:'100G ZR4 MSA-style vendor optics (no IEEE PMD)'},
 'DR1':{standard:'100GBASE-DR',txMin:-2.9,txMax:4,rxSens:-6.4,powerW:3.5,connector:'LC duplex',fibre:'OS2',reachByFibre:{OS2:500},approx:true,label:'100GBASE-DR (single λ PAM4) · QSFP28 · duplex LC OS2 · 500 m',short:'100G DR',color:0x4d82dc,tab:0xeab308,cls:'QSFP28',rate:100,cable:'os2-lc-lc',wavelength:1311,tx:1,lowWarn:-4.4,lowAlarm:-6.4,highWarn:4,lossDbPerKm:.5,reachM:500,dom:true,source:'https://www.ieee802.org/3/cd/'},
 'FR1':{standard:'100GBASE-FR1',txMin:-2.4,txMax:4,rxSens:-7.4,powerW:3.5,connector:'LC duplex',fibre:'OS2',reachByFibre:{OS2:2000},approx:true,label:'100GBASE-FR1 (single λ PAM4) · QSFP28 · duplex LC OS2 · 2 km',short:'100G FR',color:0x4579d2,tab:0x16a34a,cls:'QSFP28',rate:100,cable:'os2-lc-lc',wavelength:1311,tx:1,lowWarn:-5.4,lowAlarm:-7.4,highWarn:4,lossDbPerKm:.5,reachM:2000,dom:true,source:'https://www.ieee802.org/3/cu/'},
 'BIDI40':{standard:'40G-SR-BD (BiDi)',txMin:-4,txMax:5,rxSens:-6,powerW:3.5,connector:'LC duplex',fibre:'OM4',reachByFibre:{OM3:100,OM4:150,OM5:150},approx:true,label:'40G-SR-BD BiDi · QSFP+ · duplex LC multimode · 150 m OM4',short:'40G BiDi',color:0xcdbf9a,tab:0xf97316,cls:'QSFP28',rate:40,cable:'om4-lc-lc',wavelength:850,tx:0,lowWarn:-4,lowAlarm:-6,highWarn:5,lossDbPerKm:3,reachM:150,dom:true,source:'QSFP+ 40G-SR-BD vendor optics (two λ, 832/918 nm, per fibre direction)'},
 'BIDI100':{standard:'100G-SR1.2 BiDi',txMin:-6.5,txMax:4,rxSens:-9,powerW:3.5,connector:'LC duplex',fibre:'OM4',reachByFibre:{OM3:70,OM4:100,OM5:150},approx:true,label:'100G-SR1.2 BiDi · QSFP28 · duplex LC multimode · 100 m OM4',short:'100G BiDi',color:0xc8b993,tab:0xf97316,cls:'QSFP28',rate:100,cable:'om4-lc-lc',wavelength:850,tx:-1,lowWarn:-7,lowAlarm:-9,highWarn:4,lossDbPerKm:3,reachM:100,dom:true,source:'IEEE 802.3cm 400GBASE-SR4.2 lane technology; 100G-SR1.2 MSA-style'},
 'SR8-400':{standard:'400GBASE-SR8',txMin:-6.5,txMax:4,rxSens:-9.4,powerW:10,connector:'MPO-16',fibre:'OM4',reachByFibre:{OM3:70,OM4:100,OM5:100},approx:true,label:'400GBASE-SR8 · QSFP-DD · MPO-16 OM4 · 100 m',short:'400G SR8',color:0xd6c69d,tab:0xd8c9a3,cls:'QSFP-DD',rate:400,cable:'mpo16-om4',wavelength:850,tx:0,lowWarn:-7.4,lowAlarm:-9.4,highWarn:4,lossDbPerKm:3,reachM:100,dom:true,source:'https://www.ieee802.org/3/cm/'},
 'LR4-400':{standard:'400GBASE-LR4-10',txMin:-2.7,txMax:4.7,rxSens:-8.2,powerW:12,connector:'LC duplex',fibre:'OS2',reachByFibre:{OS2:10000},approx:true,label:'400GBASE-LR4-10 · QSFP-DD · duplex LC OS2 · 10 km',short:'400G LR4',color:0x2f6fd6,tab:0x2563eb,cls:'QSFP-DD',rate:400,cable:'os2-lc-lc',wavelength:1311,tx:2,lowWarn:-6.2,lowAlarm:-8.2,highWarn:5,lossDbPerKm:.4,reachM:10000,dom:true,source:'https://www.ieee802.org/3/cu/'},
 'ZR-400':{standard:'OIF 400ZR',txMin:-10,txMax:-6,rxSens:-20,powerW:18,connector:'LC duplex',fibre:'OS2',reachByFibre:{OS2:120000},approx:true,label:'400ZR coherent DWDM · QSFP-DD · duplex LC OS2 · 80–120 km (amplified)',short:'400ZR',color:0x274ea0,tab:0xf4f4f5,cls:'QSFP-DD',rate:400,cable:'os2-lc-lc',wavelength:1550,tx:-8,lowWarn:-18,lowAlarm:-20,highWarn:0,lossDbPerKm:.25,reachM:120000,dom:true,source:'https://www.oiforum.com/technical-work/hot-topics/400zr-2/'},
 '2xSR4-800':{standard:'800G 2×400G-SR4 (twin-port OSFP)',txMin:-6.4,txMax:4,rxSens:-9.4,powerW:16,connector:'2 × MPO-12',fibre:'OM4',reachByFibre:{OM3:30,OM4:50,OM5:50},approx:true,label:'800G 2×SR4 twin-port · OSFP · 2 × MPO-12 OM4 · 50 m',short:'800G 2×SR4',color:0xd3c39a,tab:0xd8c9a3,cls:'OSFP',rate:800,cable:'mpo12-om4',wavelength:850,tx:0,lowWarn:-7.4,lowAlarm:-9.4,highWarn:4,lossDbPerKm:3,reachM:50,dom:true,source:'NVIDIA LinkX 800G twin-port OSFP 2×SR4 (MMA4Z00-NS) product brief'},
 '2xDR4-800':{standard:'800G 2×400G-DR4 (twin-port OSFP)',txMin:-2.9,txMax:4,rxSens:-5.9,powerW:17,connector:'2 × MPO-12 APC',fibre:'OS2',reachByFibre:{OS2:500},approx:true,label:'800G 2×DR4 twin-port · OSFP · 2 × MPO-12 APC OS2 · 500 m',short:'800G 2×DR4',color:0x2b66c8,tab:0xeab308,cls:'OSFP',rate:800,cable:'mpo12-os2',wavelength:1311,tx:1,lowWarn:-3.9,lowAlarm:-5.9,highWarn:4,lossDbPerKm:.5,reachM:500,dom:true,source:'NVIDIA LinkX 800G twin-port OSFP 2×DR4 (MMS4X00-NM) product brief'},
 'DR8-800':{standard:'800GBASE-DR8',txMin:-2.9,txMax:4,rxSens:-5.9,powerW:16,connector:'MPO-16 APC (lab cable: MPO-12 APC trunk)',fibre:'OS2',reachByFibre:{OS2:500},approx:true,label:'800G-DR8 · OSFP · MPO-16 APC OS2 · 500 m',short:'800G DR8',color:0x2860c0,tab:0xeab308,cls:'OSFP',rate:800,cable:'mpo12-os2',wavelength:1311,tx:1,lowWarn:-3.9,lowAlarm:-5.9,highWarn:4,lossDbPerKm:.5,reachM:500,dom:true,source:'IEEE 802.3df 800GBASE-DR8'},
 '2xFR4-800':{standard:'800G 2×400G-FR4 (twin-port OSFP)',txMin:-3.2,txMax:3.5,rxSens:-7.1,powerW:18,connector:'2 × LC duplex',fibre:'OS2',reachByFibre:{OS2:2000},approx:true,label:'800G 2×FR4 twin-port · OSFP · 2 × duplex LC OS2 · 2 km',short:'800G 2×FR4',color:0x2a64c4,tab:0x16a34a,cls:'OSFP',rate:800,cable:'os2-lc-lc',wavelength:1311,tx:1,lowWarn:-5.1,lowAlarm:-7.1,highWarn:4,lossDbPerKm:.5,reachM:2000,dom:true,source:'IEEE 802.3cu 400GBASE-FR4 lanes in a twin-port OSFP'},
 'DAC800':{label:'800G OSFP passive DAC · twinax',short:'800G DAC',color:0xc3cad0,tab:0x1f2a33,cls:'OSFP',rate:800,cable:'osfp-dac',wavelength:0,tx:0,lowWarn:0,lowAlarm:0,highWarn:0,lossDbPerKm:0,reachM:2,dom:false,approx:true,source:'NVIDIA LinkX 800G OSFP DAC (MCP4Y10) product brief'},
 'DR8-1600':{standard:'1.6T DR8 (placeholder)',txMin:-2.4,txMax:4.5,rxSens:-5.4,powerW:25,connector:'MPO-16 APC (lab cable: MPO-12 APC trunk)',fibre:'OS2',reachByFibre:{OS2:500},approx:true,label:'1.6T DR8 · OSFP · 500 m (placeholder, approximate)',short:'1.6T DR8 (approx)',color:0x245ab8,tab:0xeab308,cls:'OSFP1600',rate:1600,cable:'mpo12-os2',wavelength:1311,tx:1,lowWarn:-3.4,lowAlarm:-5.4,highWarn:4.5,lossDbPerKm:.5,reachM:500,dom:true,source:'IEEE 802.3dj (in progress) — placeholder values'},
 'DAC100':{label:'100G QSFP28 passive DAC · twinax',short:'100G DAC',color:0xc3cad0,tab:0x2b3036,cls:'QSFP28',rate:100,cable:'qsfp28-dac',wavelength:0,tx:0,lowWarn:0,lowAlarm:0,highWarn:0,lossDbPerKm:0,reachM:3,dom:false,source:'https://www.snia.org/technology-communities/sff/specifications'},
 'DAC200':{label:'200G QSFP56 passive DAC · twinax',short:'200G DAC',color:0xc3cad0,tab:0x3a3340,cls:'QSFP56',rate:200,cable:'qsfp56-dac',wavelength:0,tx:0,lowWarn:0,lowAlarm:0,highWarn:0,lossDbPerKm:0,reachM:3,dom:false,source:'https://www.snia.org/technology-communities/sff/specifications'},
 'DAC400':{label:'400G QSFP-DD passive DAC · twinax',short:'400G DAC',color:0xc3cad0,tab:0x1f2a33,cls:'QSFP-DD',rate:400,cable:'qsfpdd-dac',wavelength:0,tx:0,lowWarn:0,lowAlarm:0,highWarn:0,lossDbPerKm:0,reachM:2.5,dom:false,source:'http://www.qsfp-dd.com/specification/'},
 'AOC100':{label:'100G QSFP28 active optical cable',short:'100G AOC',color:0xc3cad0,tab:0xff7a1a,cls:'QSFP28',rate:100,cable:'qsfp28-aoc',wavelength:850,tx:-1,lowWarn:-10.3,lowAlarm:-12.3,highWarn:2.4,lossDbPerKm:0,reachM:30,dom:true,source:'https://www.snia.org/technology-communities/sff/specifications'},
} as const satisfies Record<string,QsfpSpec>;
export type QsfpOptic=keyof typeof QSFP_OPTICS;
export const QSFP_OPTIC_KEYS=Object.keys(QSFP_OPTICS) as QsfpOptic[];
export const isQsfpOptic=(v:unknown):v is QsfpOptic=>typeof v==='string'&&Object.hasOwn(QSFP_OPTICS,v);
export const opticFitsCage=(o:QsfpOptic,cls:CageClass)=>osfpFamily(QSFP_OPTICS[o].cls)===osfpFamily(cls)&&CAGE_RANK[QSFP_OPTICS[o].cls]<=CAGE_RANK[cls]&&QSFP_OPTICS[o].rate<=CAGE_RATE[cls];
/** What a technician seats by default in an empty cage of this class (Meta's OCP duplex-LC optics). */
export const DEFAULT_CAGE_OPTIC:Record<CageClass,QsfpOptic>={QSFP28:'CWDM4',QSFP56:'FR4-200','QSFP-DD':'FR4-400',OSFP:'2xDR4-800',OSFP1600:'2xDR4-800'};
/** Cable types that only plug into QSFP-family cages (MPO trunks, DAC, AOC). */
export const QSFP_ONLY_CABLES=new Set<CableType>(['osfp-dac','mpo16-om4','qsfp28-dac','qsfp56-dac','qsfpdd-dac','qsfp28-aoc','mpo12-om4','mpo12-os2']);
/** Optics for one cage and cable type, fastest first. */
export function qsfpChoices(cls:CageClass,type:CableType):QsfpOptic[]{
 return QSFP_OPTIC_KEYS.filter(o=>sameFibreFamily(QSFP_OPTICS[o].cable,type)&&opticFitsCage(o,cls)).sort((a,b)=>QSFP_OPTICS[b].rate-QSFP_OPTICS[a].rate);
}

/* ───────────── fibre families and SFP-class optics ───────────── */
/** Cable family an optic mates with: multimode duplex LC (OM3/OM4/OM5 all fit an SR/BiDi optic), single-mode LC, MPO … */
export function fibreFamily(t:CableType):string{
 if(t==='om3-lc-lc'||t==='om4-lc-lc'||t==='om5-lc-lc')return 'mmf-lc';
 if(t==='os2-lc-lc')return 'smf-lc';
 return t;
}
export const sameFibreFamily=(a:CableType,b:CableType)=>fibreFamily(a)===fibreFamily(b);
/** Fibre grade of a cable type (for reach). */
export const cableFibre=(t:CableType|undefined):FibreKind|undefined=>t==='os2-sc-apc'?'OS2':t==='om3-lc-lc'?'OM3':t==='om4-lc-lc'||t==='mpo12-om4'||t==='mpo16-om4'?'OM4':t==='om5-lc-lc'?'OM5':t==='os2-lc-lc'||t==='mpo12-os2'?'OS2':undefined;
/** Multimode / single-mode duplex LC cable types. */
export const MMF_LC:readonly CableType[]=['om3-lc-lc','om4-lc-lc','om5-lc-lc'];
type SfpSpec={label:string;short:string;color:number;tab:number;rates:readonly (1|10|25)[];mode:'mmf'|'smf'|'gpon';/** GPON: downstream / upstream line rate in Mb/s */downUp?:[number,number];txNm?:number;rxNm?:number;wavelength:number;tx:number;lowWarn:number;lowAlarm:number;highWarn:number;lossDbPerKm:number;reachM:number;source:string}&Phys;
/** SFP/SFP+/SFP28 optics. SR and LR are the lab's rate-agnostic short/long-reach optics (1/10/25G); the others are fixed-rate. */
export const SFP_OPTICS={
 SR:{standard:'1000BASE-SX / 10GBASE-SR / 25GBASE-SR',txMin:-7.3,txMax:-1,rxSens:-9.9,powerW:1,connector:'LC duplex',fibre:'OM4',reachByFibre:{OM3:300,OM4:400,OM5:400},label:'SR · 850 nm multimode',short:'SR · 850 nm',color:0x4fd9b8,tab:0xd8c9a3,rates:[1,10,25],mode:'mmf',wavelength:850,tx:-2.4,lowWarn:-9.9,lowAlarm:-11.9,highWarn:2.4,lossDbPerKm:3,reachM:400,source:'IEEE 802.3ae / 802.3by'},
 LR:{standard:'10GBASE-LR / 25GBASE-LR (1000BASE-LX at 1G)',txMin:-8.2,txMax:.5,rxSens:-14.4,powerW:1.2,connector:'LC duplex',fibre:'OS2',reachByFibre:{OS2:10000},label:'LR · 1310 nm single-mode',short:'LR · 1310 nm',color:0x63a6f5,tab:0x2563eb,rates:[1,10,25],mode:'smf',wavelength:1310,tx:-.9,lowWarn:-14.4,lowAlarm:-18.4,highWarn:2.5,lossDbPerKm:.4,reachM:10000,source:'IEEE 802.3ae / 802.3cc'},
 LX:{standard:'1000BASE-LX/LH',txMin:-11,txMax:-3,rxSens:-19,powerW:1,connector:'LC duplex',fibre:'OS2',reachByFibre:{OS2:10000,OM3:550,OM4:550},label:'1000BASE-LX/LH · SFP · 1310 nm · 10 km',short:'1G LX',color:0x6ba6ef,tab:0x2563eb,rates:[1],mode:'smf',wavelength:1310,tx:-6,lowWarn:-17,lowAlarm:-19,highWarn:-1,lossDbPerKm:.4,reachM:10000,source:'IEEE 802.3z (5 km); LX/LH industry 10 km'},
 ZX:{standard:'1000BASE-ZX',txMin:0,txMax:5,rxSens:-24,powerW:1.5,connector:'LC duplex',fibre:'OS2',reachByFibre:{OS2:70000},approx:true,label:'1000BASE-ZX · SFP · 1550 nm · 70 km',short:'1G ZX',color:0x5d8ad2,tab:0xf4f4f5,rates:[1],mode:'smf',wavelength:1550,tx:2,lowWarn:-22,lowAlarm:-24,highWarn:5,lossDbPerKm:.25,reachM:70000,source:'Industry 1000BASE-ZX (not an IEEE PMD)'},
 ER:{standard:'10GBASE-ER',txMin:-4.7,txMax:4,rxSens:-15.8,powerW:1.5,connector:'LC duplex',fibre:'OS2',reachByFibre:{OS2:40000},label:'10GBASE-ER · SFP+ · 1550 nm · 40 km',short:'10G ER',color:0x4f7fd0,tab:0xdc2626,rates:[10],mode:'smf',wavelength:1550,tx:0,lowWarn:-13.8,lowAlarm:-15.8,highWarn:4,lossDbPerKm:.25,reachM:40000,source:'IEEE 802.3ae'},
 'GPON-OLT':{standard:'ITU-T G.984.2 GPON OLT, class B+',txMin:1.5,txMax:5,rxSens:-28,powerW:1.2,connector:'SC/UPC (simplex)',fibre:'OS2',reachByFibre:{OS2:20000},label:'GPON OLT SFP · class B+ · Tx 1490 nm / Rx 1310 nm · 2.5G down / 1.25G up · 20 km',short:'GPON OLT B+',color:0x5b8ad0,tab:0x16a34a,rates:[1],mode:'gpon',downUp:[2488,1244],txNm:1490,rxNm:1310,wavelength:1490,tx:3,lowWarn:-26,lowAlarm:-28,highWarn:-8,lossDbPerKm:.35,reachM:20000,source:'ITU-T G.984.2 (class B+: 28 dB budget, 20 km)'},
 'GPON-ONT':{standard:'ITU-T G.984.2 GPON ONU/ONT, class B+',txMin:.5,txMax:5,rxSens:-27,powerW:1,connector:'SC/APC (simplex)',fibre:'OS2',reachByFibre:{OS2:20000},label:'GPON ONT optic · class B+ · Tx 1310 nm / Rx 1490 nm · 2.5G down / 1.25G up · 20 km',short:'GPON ONT B+',color:0x6b9ad8,tab:0x16a34a,rates:[1],mode:'gpon',downUp:[2488,1244],txNm:1310,rxNm:1490,wavelength:1310,tx:2,lowWarn:-25,lowAlarm:-27,highWarn:-8,lossDbPerKm:.35,reachM:20000,source:'ITU-T G.984.2 (class B+: 28 dB budget, 20 km)'},
 ZR:{standard:'10GBASE-ZR',txMin:0,txMax:4,rxSens:-24,powerW:1.5,connector:'LC duplex',fibre:'OS2',reachByFibre:{OS2:80000},approx:true,label:'10GBASE-ZR · SFP+ · 1550 nm · 80 km',short:'10G ZR',color:0x4572c4,tab:0xf4f4f5,rates:[10],mode:'smf',wavelength:1550,tx:2,lowWarn:-22,lowAlarm:-24,highWarn:4,lossDbPerKm:.25,reachM:80000,source:'Industry 10GBASE-ZR (not an IEEE PMD)'},
} as const satisfies Record<string,SfpSpec>;
export type SfpOptic=keyof typeof SFP_OPTICS;
export const SFP_OPTIC_KEYS=Object.keys(SFP_OPTICS) as SfpOptic[];
export const isSfpOptic=(v:unknown):v is SfpOptic=>typeof v==='string'&&Object.hasOwn(SFP_OPTICS,v);
/** SFP optics that run at one of these port rates on this cable family, preferred first. */
export function sfpChoices(rates:readonly number[],type:CableType):SfpOptic[]{
 const fam=fibreFamily(type),mode=fam==='mmf-lc'?'mmf':fam==='smf-lc'?'smf':type==='os2-sc-apc'?'gpon':undefined;if(!mode)return [];
 return SFP_OPTIC_KEYS.filter(o=>SFP_OPTICS[o].mode===mode&&SFP_OPTICS[o].rates.some(r=>rates.includes(r)));
}
/** Physical/DOM data for any modelled optic (undefined for empty cages and SFP28 DAC). */
export function opticSpec(o:string):(Phys&{label:string;short:string;tab:number;wavelength:number;tx:number;lowWarn:number;lowAlarm:number;highWarn:number;lossDbPerKm:number;reachM:number;source:string})|undefined{
 return isQsfpOptic(o)?QSFP_OPTICS[o]:isSfpOptic(o)?SFP_OPTICS[o]:undefined;
}
/** Maximum reach (m) of an optic on a fibre grade; DAC/AOC report their cable reach. */
export function opticReachOn(o:string,fibre?:FibreKind,rateG?:number):number|undefined{
 if(o==='DAC')return 5;
 const s=opticSpec(o);if(!s)return;
 if(o==='SR'){const r=rateG??10;return r<=1?(fibre==='OS2'?0:550):r<=10?(fibre==='OM3'?300:fibre==='OS2'?0:400):(fibre==='OM3'?70:fibre==='OS2'?0:100);}
 if(fibre&&s.reachByFibre){const v=s.reachByFibre[fibre];return v===undefined?0:v;}
 return s.reachM;
}
/** Pull-tab / bail colours (CSS) by optic, following common MSA/vendor conventions (they vary by vendor):
    SR beige/black · LR blue · ER red · ZR/ZX white · CWDM4/FR green · DR yellow · BiDi orange · DAC/AOC per cable. */
export const OPTIC_TAB_COLOR:Record<string,string>=Object.fromEntries([...Object.entries(SFP_OPTICS),...Object.entries(QSFP_OPTICS)].map(([k,v])=>[k,'#'+v.tab.toString(16).padStart(6,'0')]));
