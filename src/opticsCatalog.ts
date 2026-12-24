/* v42: optics and pluggable-cable catalogue — what is seated in a cage, as a technician would order it.
   One table of optic TYPES (IEEE / MSA / OIF: speed, lanes, wavelengths, reach per fibre grade, connector, FEC, power,
   DOM thresholds, breakout) and one of MODULES (brand + part number of that type). The lab engine's optic kinds
   (optics.ts QSFP_OPTICS / SFP_OPTICS) stay the behaviour key: each type names its `engineKind` (or `proposedKind`
   when the engine does not model it yet). Part numbers are the vendors' public ordering codes; `approx` marks a value
   or code taken from vendor-typical data rather than a datasheet. Visual look (shell, pull tab, connector face, fins)
   comes from the same entry, so 2D faceplates, 3D modules, the port card and the optics tray agree. */
import {QSFP_OPTICS,pullTabColour,type OpticVendor} from './optics.ts';
/* DAC / AOC reach is the engine's number (optics.ts QSFP_OPTICS.reachM): one table for the port card, the cable tooltip, the
   Link budget and the link engine (contradiction sweep optics-cabling-1/-4). */
const R=(k:keyof typeof QSFP_OPTICS)=>QSFP_OPTICS[k].reachM;

export type FormFactor='SFP'|'SFP+'|'SFP28'|'SFP56'|'QSFP+'|'QSFP28'|'QSFP56'|'QSFP112'|'QSFP-DD'|'QSFP-DD800'|'OSFP'|'OSFP-RHS'|'OSFP-1600';
export type Fibre='OM3'|'OM4'|'OM5'|'OS2';
export type OptConnector='LC duplex'|'LC simplex'|'SC'|'CS'|'SN'|'MPO-12'|'MPO-12 APC'|'MPO-16'|'MPO-16 APC'|'MPO-24'|'2×MPO-12'|'2×MPO-12 APC'|'2×LC duplex'|'RJ-45'|'twinax'|'AOC';
export type Family='MMF'|'SMF'|'BiDi'|'coherent'|'DAC'|'ACC'|'AEC'|'AOC'|'copper';
export type Fec='none'|'RS(248,216)'|'RS(528,514) KR4'|'RS(544,514) KP4'|'KP4 + inner FEC'|'cFEC'|'oFEC';
/** DOM alarm/warn thresholds [lowAlarm, lowWarn, highWarn, highAlarm] (SFF-8636 / CMIS pages; dBm, °C, V, mA). */
export type Dom={tempC:[number,number,number,number];vcc:[number,number,number,number];txDbm?:[number,number,number,number];rxDbm?:[number,number,number,number];biasMa?:[number,number,number,number]};
export type OpticType={id:string;speedG:number;ff:FormFactor[];standard:string;family:Family;
 lanes:{n:number;gbps:number;mod:'NRZ'|'PAM4'|'coherent 16QAM'|'—'};wavelengthsNm:number[];reach:Partial<Record<Fibre|'twinax'|'copper',number>>;
 connector:OptConnector;fec:Fec;powerW:number;dom?:Dom;
 /** e.g. '4 × 100GBASE-DR' (the module can feed lower-speed ports) */breakout?:string;
 /** lab engine optic kind that behaves like this type (optics.ts), or the name proposed for the engine to add */engineKind?:string;proposedKind?:string;
 /** label printed on the module face */printed:string;approx?:boolean;
 /** v49: vendor reach where it differs from the IEEE figure in `reach` (e.g. 1000BASE-SX 1 km on OM3+), and a source/caveat note */reachVendor?:Partial<Record<Fibre,number>>;reachNote?:string;
 /** v49: the fact-check audit row that last verified this entry (truth/AUDIT-1.md) */audit?:string};
export type Brand='Cisco'|'Arista'|'Juniper'|'NVIDIA'|'HPE Aruba'|'Coherent (Finisar)'|'Innolight'|'Eoptolink'|'Generic MSA';
export type OpticModule={pn:string;brand:Brand;type:string;note?:string;approx?:boolean;/** OSFP top: finned (switch cages, riding heat sink) or flat (OSFP-RHS for NIC cages such as ConnectX-7/8) */top?:'finned'|'flat'};

const D_MM:Dom={tempC:[-5,0,70,75],vcc:[2.97,3.13,3.47,3.63],txDbm:[-10.4,-8.4,2.4,4.4],rxDbm:[-14.4,-12.4,2.4,4.4],biasMa:[2,3,12,15]};
const D_SM:Dom={tempC:[-5,0,70,75],vcc:[2.97,3.13,3.47,3.63],txDbm:[-7.3,-5.3,4,6],rxDbm:[-13,-11,4,6],biasMa:[10,20,80,95]};
const D_400:Dom={tempC:[-5,0,70,75],vcc:[2.97,3.13,3.47,3.63],txDbm:[-6.5,-4.5,4,6],rxDbm:[-9.9,-7.9,4,6],biasMa:[10,20,90,110]};
const D_ZR:Dom={tempC:[-5,0,70,80],vcc:[2.97,3.13,3.47,3.63],txDbm:[-12,-10,1,3],rxDbm:[-26,-23,0,2]};
const D_CU:Dom={tempC:[-5,0,70,75],vcc:[2.97,3.13,3.47,3.63]};

const T=(t:OpticType)=>t;
/** Optic and pluggable-cable types, by speed. */
export const OPTIC_TYPES:Record<string,OpticType>=Object.fromEntries([
 // engine kinds kept from the lab (OCP / adapter / breakout variants)
 T({id:'100G-CWDM4-OCP',speedG:100,ff:['QSFP28'],standard:'100G-CWDM4-OCP (500 m, relaxed temp)',family:'SMF',lanes:{n:4,gbps:25.78,mod:'NRZ'},wavelengthsNm:[1271,1291,1311,1331],reach:{OS2:500},connector:'LC duplex',fec:'RS(528,514) KR4',powerW:3.5,dom:D_SM,engineKind:'CWDM4',printed:'100G CWDM4 OCP'}),
 T({id:'100G-SR4-breakout',speedG:100,ff:['QSFP28'],standard:'100GBASE-SR4 → 4 × 25GBASE-SR (MPO-to-LC harness)',family:'MMF',lanes:{n:4,gbps:25.78,mod:'NRZ'},wavelengthsNm:[850],reach:{OM3:70,OM4:100},connector:'MPO-12',fec:'RS(528,514) KR4',powerW:2.5,dom:D_MM,engineKind:'SR4-BO',breakout:'4 × 25GBASE-SR',printed:'100G SR4 (breakout)'}),
 T({id:'400G-DR4-breakout',speedG:400,ff:['QSFP-DD'],standard:'400GBASE-DR4 → 4 × 100GBASE-DR (MPO-to-LC harness)',family:'SMF',lanes:{n:4,gbps:106.25,mod:'PAM4'},wavelengthsNm:[1310],reach:{OS2:500},connector:'MPO-12 APC',fec:'RS(544,514) KP4',powerW:10,dom:D_400,engineKind:'DR4-BO',breakout:'4 × 100GBASE-DR',printed:'400G DR4 (breakout)'}),
 T({id:'QSA28-25G-SR',speedG:25,ff:['QSFP28'],standard:'QSA28 adapter + 25GBASE-SR SFP28',family:'MMF',lanes:{n:1,gbps:25.78,mod:'NRZ'},wavelengthsNm:[850],reach:{OM3:70,OM4:100},connector:'LC duplex',fec:'RS(528,514) KR4',powerW:1.2,dom:D_MM,engineKind:'QSA28-SR',printed:'QSA28 + 25G-SR'}),
 T({id:'QSA28-25G-LR',speedG:25,ff:['QSFP28'],standard:'QSA28 adapter + 25GBASE-LR SFP28',family:'SMF',lanes:{n:1,gbps:25.78,mod:'NRZ'},wavelengthsNm:[1310],reach:{OS2:10000},connector:'LC duplex',fec:'RS(528,514) KR4',powerW:1.2,dom:D_SM,engineKind:'QSA28-LR',printed:'QSA28 + 25G-LR'}),
 T({id:'40G-QSFP-DAC',speedG:40,ff:['QSFP+'],standard:'40GBASE-CR4 passive DAC',family:'DAC',lanes:{n:4,gbps:10.3125,mod:'NRZ'},wavelengthsNm:[],reach:{twinax:R('DAC40')},connector:'twinax',fec:'none',powerW:.1,dom:D_CU,engineKind:'DAC40',breakout:'4 × 10G SFP+',printed:'40G DAC'}),
 T({id:'1.6T-DR8',speedG:1600,ff:['OSFP-1600'],standard:'1.6T DR8 (200G/lane, 802.3dj draft)',family:'SMF',lanes:{n:8,gbps:212.5,mod:'PAM4'},wavelengthsNm:[1310],reach:{OS2:500},connector:'MPO-16 APC',fec:'RS(544,514) KP4',powerW:25,dom:D_400,engineKind:'DR8-1600',breakout:'8 × 200GBASE-DR1',printed:'1.6T DR8',approx:true}),
 T({id:'1000BASE-ZX',speedG:1,ff:['SFP'],standard:'1000BASE-ZX',family:'SMF',lanes:{n:1,gbps:1.25,mod:'NRZ'},wavelengthsNm:[1550],reach:{OS2:70000},connector:'LC duplex',fec:'none',powerW:1.5,dom:D_SM,engineKind:'ZX',printed:'1000BASE-ZX',approx:true}),
 T({id:'25G-BX10-D',speedG:25,ff:['SFP28'],standard:'25GBASE-BX10-D BiDi',family:'BiDi',lanes:{n:1,gbps:25.78,mod:'NRZ'},wavelengthsNm:[1330,1270],reach:{OS2:10000},connector:'LC simplex',fec:'none',powerW:1.3,dom:D_SM,engineKind:'BX25-D',printed:'25G BX10-D',approx:true}),
 T({id:'10G-CWDM',speedG:10,ff:['SFP+'],standard:'10G CWDM SFP+ (ITU-T G.694.2)',family:'SMF',lanes:{n:1,gbps:10.3125,mod:'NRZ'},wavelengthsNm:[1471],reach:{OS2:40000},connector:'LC duplex',fec:'none',powerW:1.5,dom:D_SM,engineKind:'CWDM10',printed:'10G CWDM',approx:true}),
 T({id:'25G-CWDM',speedG:25,ff:['SFP28'],standard:'25G CWDM SFP28',family:'SMF',lanes:{n:1,gbps:25.78,mod:'NRZ'},wavelengthsNm:[1291],reach:{OS2:10000},connector:'LC duplex',fec:'RS(528,514) KR4',powerW:1.8,dom:D_SM,engineKind:'CWDM25',printed:'25G CWDM',approx:true}),
 T({id:'10G-DWDM-T',speedG:10,ff:['SFP+'],standard:'10G tunable DWDM SFP+',family:'SMF',lanes:{n:1,gbps:10.3125,mod:'NRZ'},wavelengthsNm:[1550.12],reach:{OS2:80000},connector:'LC duplex',fec:'none',powerW:1.8,dom:D_SM,engineKind:'DWDM10T',printed:'10G DWDM tunable',approx:true}),
 T({id:'25G-DWDM-T',speedG:25,ff:['SFP28'],standard:'25G tunable DWDM SFP28',family:'SMF',lanes:{n:1,gbps:25.78,mod:'NRZ'},wavelengthsNm:[1550.12],reach:{OS2:40000},connector:'LC duplex',fec:'RS(528,514) KR4',powerW:2.5,dom:D_SM,engineKind:'DWDM25T',printed:'25G DWDM tunable',approx:true}),
 T({id:'GPON-OLT-B+',speedG:2.5,ff:['SFP'],standard:'ITU-T G.984.2 GPON OLT class B+',family:'SMF',lanes:{n:1,gbps:2.488,mod:'NRZ'},wavelengthsNm:[1490,1310],reach:{OS2:20000},connector:'SC',fec:'none',powerW:1.2,dom:D_SM,engineKind:'GPON-OLT',printed:'GPON OLT B+'}),
 T({id:'GPON-ONT-B+',speedG:2.5,ff:['SFP'],standard:'ITU-T G.984.2 GPON ONT class B+',family:'SMF',lanes:{n:1,gbps:1.244,mod:'NRZ'},wavelengthsNm:[1310,1490],reach:{OS2:20000},connector:'SC',fec:'none',powerW:1,dom:D_SM,engineKind:'GPON-ONT',printed:'GPON ONT B+'}),
 T({id:'XGSPON-OLT-N1',speedG:10,ff:['SFP+'],standard:'ITU-T G.9807.1 XGS-PON Micro-OLT class N1',family:'SMF',lanes:{n:1,gbps:9.953,mod:'NRZ'},wavelengthsNm:[1577,1270],reach:{OS2:20000},connector:'SC',fec:'RS(248,216)',powerW:2.4,dom:D_SM,engineKind:'XGSPON-OLT',printed:'XGS-PON OLT N1'}),
 T({id:'XGSPON-ONU-N1',speedG:10,ff:['SFP+'],standard:'ITU-T G.9807.1 XGS-PON ONU class N1',family:'SMF',lanes:{n:1,gbps:9.953,mod:'NRZ'},wavelengthsNm:[1270,1577],reach:{OS2:20000},connector:'SC',fec:'RS(248,216)',powerW:1.5,dom:D_SM,engineKind:'XGSPON-ONU',printed:'XGS-PON ONU N1'}),
 T({id:'100G-ER4-OCP',speedG:100,ff:['QSFP28'],standard:'100G 4WDM-40 (ER4)',family:'SMF',lanes:{n:4,gbps:25.78,mod:'NRZ'},wavelengthsNm:[1271,1291,1311,1331],reach:{OS2:40000},connector:'LC duplex',fec:'RS(528,514) KR4',powerW:4.5,dom:D_SM,engineKind:'4WDM40',printed:'100G 4WDM-40',approx:true}),
 // ── 1 / 10 / 25G (SFP family) ──
 T({id:'1000BASE-SX',speedG:1,ff:['SFP'],standard:'IEEE 802.3z 1000BASE-SX',family:'MMF',lanes:{n:1,gbps:1.25,mod:'NRZ'},wavelengthsNm:[850],reach:{OM3:550,OM4:550},reachVendor:{OM3:1000,OM4:1000},reachNote:'550 m is the IEEE figure (50 µm, 500 MHz·km); vendors (e.g. Cisco GLC-SX-MMD) quote up to 1 km on laser-optimised OM3/OM4',audit:'A148',connector:'LC duplex',fec:'none',powerW:1,dom:D_MM,engineKind:'SR',printed:'1000BASE-SX'}),
 T({id:'1000BASE-LX',speedG:1,ff:['SFP'],standard:'IEEE 802.3z 1000BASE-LX/LH',family:'SMF',lanes:{n:1,gbps:1.25,mod:'NRZ'},wavelengthsNm:[1310],reach:{OS2:10000},connector:'LC duplex',fec:'none',powerW:1,dom:D_SM,engineKind:'LX',printed:'1000BASE-LX/LH'}),
 T({id:'1000BASE-T',speedG:1,ff:['SFP'],standard:'1000BASE-T copper SFP',family:'copper',lanes:{n:1,gbps:1.25,mod:'NRZ'},wavelengthsNm:[],reach:{copper:100},connector:'RJ-45',fec:'none',powerW:1.1,engineKind:'T1G',printed:'1000BASE-T'}),
 T({id:'10GBASE-SR',speedG:10,ff:['SFP+'],standard:'IEEE 802.3ae 10GBASE-SR',family:'MMF',lanes:{n:1,gbps:10.3125,mod:'NRZ'},wavelengthsNm:[850],reach:{OM3:300,OM4:400},connector:'LC duplex',fec:'none',powerW:1,dom:D_MM,engineKind:'SR',printed:'10GBASE-SR'}),
 T({id:'10GBASE-LR',speedG:10,ff:['SFP+'],standard:'IEEE 802.3ae 10GBASE-LR',family:'SMF',lanes:{n:1,gbps:10.3125,mod:'NRZ'},wavelengthsNm:[1310],reach:{OS2:10000},connector:'LC duplex',fec:'none',powerW:1.2,dom:D_SM,engineKind:'LR',printed:'10GBASE-LR'}),
 T({id:'10GBASE-ER',speedG:10,ff:['SFP+'],standard:'IEEE 802.3ae 10GBASE-ER',family:'SMF',lanes:{n:1,gbps:10.3125,mod:'NRZ'},wavelengthsNm:[1550],reach:{OS2:40000},connector:'LC duplex',fec:'none',powerW:1.5,dom:D_SM,engineKind:'ER',printed:'10GBASE-ER'}),
 T({id:'10GBASE-ZR',speedG:10,ff:['SFP+'],standard:'10GBASE-ZR (MSA)',family:'SMF',lanes:{n:1,gbps:10.3125,mod:'NRZ'},wavelengthsNm:[1550],reach:{OS2:80000},connector:'LC duplex',fec:'none',powerW:1.5,dom:D_SM,engineKind:'ZR',printed:'10GBASE-ZR'}),
 T({id:'10GBASE-T',speedG:10,ff:['SFP+'],standard:'10GBASE-T copper SFP+',family:'copper',lanes:{n:1,gbps:10.3125,mod:'—'},wavelengthsNm:[],reach:{copper:30},connector:'RJ-45',fec:'none',powerW:2.5,engineKind:'T10G',printed:'10GBASE-T'}),
 T({id:'25GBASE-SR',speedG:25,ff:['SFP28'],standard:'IEEE 802.3by 25GBASE-SR',family:'MMF',lanes:{n:1,gbps:25.78,mod:'NRZ'},wavelengthsNm:[850],reach:{OM3:70,OM4:100},connector:'LC duplex',fec:'RS(528,514) KR4',powerW:1,dom:D_MM,engineKind:'SR',printed:'25GBASE-SR'}),
 T({id:'25GBASE-LR',speedG:25,ff:['SFP28'],standard:'IEEE 802.3cc 25GBASE-LR',family:'SMF',lanes:{n:1,gbps:25.78,mod:'NRZ'},wavelengthsNm:[1310],reach:{OS2:10000},connector:'LC duplex',fec:'RS(528,514) KR4',powerW:1.2,dom:D_SM,engineKind:'LR',printed:'25GBASE-LR'}),
 T({id:'25G-BX10',speedG:25,ff:['SFP28'],standard:'25GBASE-BX10-U/D BiDi',family:'BiDi',lanes:{n:1,gbps:25.78,mod:'NRZ'},wavelengthsNm:[1270,1330],reach:{OS2:10000},connector:'LC simplex',fec:'none',powerW:1.3,dom:D_SM,engineKind:'BX25-U',printed:'25G BX10',approx:true}),
 T({id:'25G-SFP28-DAC',speedG:25,ff:['SFP28'],standard:'25GBASE-CR SFP28 passive DAC',family:'DAC',lanes:{n:1,gbps:25.78,mod:'NRZ'},wavelengthsNm:[],reach:{twinax:5},connector:'twinax',fec:'RS(528,514) KR4',powerW:.1,dom:D_CU,engineKind:'DAC',printed:'25G DAC'}),
 T({id:'10G-SFP-DAC',speedG:10,ff:['SFP+'],standard:'10G SFP+ passive DAC (twinax)',family:'DAC',lanes:{n:1,gbps:10.3125,mod:'NRZ'},wavelengthsNm:[],reach:{twinax:5},reachNote:'passive twinax is sold in 1 to 5 m lengths (Cisco 10GBASE SFP+ Modules data sheet)',connector:'twinax',fec:'none',powerW:.1,dom:D_CU,engineKind:'DAC',printed:'10G DAC'}),
 // ── 40 / 100G (QSFP+ / QSFP28) ──
 T({id:'40GBASE-SR4',speedG:40,ff:['QSFP+'],standard:'IEEE 802.3ba 40GBASE-SR4',family:'MMF',lanes:{n:4,gbps:10.3125,mod:'NRZ'},wavelengthsNm:[850],reach:{OM3:100,OM4:150},connector:'MPO-12',fec:'none',powerW:1.5,dom:D_MM,engineKind:'SR4-40',breakout:'4 × 10GBASE-SR',printed:'40GBASE-SR4'}),
 T({id:'40GBASE-LR4',speedG:40,ff:['QSFP+'],standard:'IEEE 802.3ba 40GBASE-LR4',family:'SMF',lanes:{n:4,gbps:10.3125,mod:'NRZ'},wavelengthsNm:[1271,1291,1311,1331],reach:{OS2:10000},connector:'LC duplex',fec:'none',powerW:3.5,dom:D_SM,engineKind:'LR4-40',printed:'40GBASE-LR4'}),
 T({id:'40G-SR-BD',speedG:40,ff:['QSFP+'],standard:'40G-SR-BD BiDi (Cisco/MSA)',family:'BiDi',lanes:{n:2,gbps:20.6,mod:'NRZ'},wavelengthsNm:[832,918],reachNote:'two 20 Gb/s channels in the 832–918 nm range (Cisco QSFP-40G-SR-BD data sheet)',audit:'A150',reach:{OM3:100,OM4:150},connector:'LC duplex',fec:'none',powerW:3.5,dom:D_MM,engineKind:'BIDI40',printed:'40G SR-BD'}),
 T({id:'100GBASE-SR4',speedG:100,ff:['QSFP28'],standard:'IEEE 802.3bm 100GBASE-SR4',family:'MMF',lanes:{n:4,gbps:25.78,mod:'NRZ'},wavelengthsNm:[850],reach:{OM3:70,OM4:100,OM5:100},connector:'MPO-12',fec:'RS(528,514) KR4',powerW:2.5,dom:D_MM,engineKind:'SR4',breakout:'4 × 25GBASE-SR',printed:'100GBASE-SR4'}),
 T({id:'100G-SR1.2',speedG:100,ff:['QSFP28'],standard:'100G-SR1.2 BiDi (multi-vendor MSA, not an IEEE PMD)',family:'BiDi',lanes:{n:2,gbps:53.1,mod:'PAM4'},wavelengthsNm:[855,908],reachNote:'MSA part; IEEE 802.3cm standardised 400GBASE-SR4.2 / SR8, not this 100G BiDi',audit:'A152',reach:{OM3:70,OM4:100,OM5:150},connector:'LC duplex',fec:'RS(544,514) KP4',powerW:3.5,dom:D_MM,engineKind:'BIDI100',printed:'100G SR1.2 BiDi'}),
 T({id:'100G-PSM4',speedG:100,ff:['QSFP28'],standard:'100G-PSM4 MSA',family:'SMF',lanes:{n:4,gbps:25.78,mod:'NRZ'},wavelengthsNm:[1310],reach:{OS2:500},connector:'MPO-12 APC',fec:'RS(528,514) KR4',powerW:3.5,dom:D_SM,engineKind:'PSM4',breakout:'4 × 25G-LR (lab: 25GBASE-LR)',printed:'100G PSM4'}),
 T({id:'100G-CWDM4',speedG:100,ff:['QSFP28'],standard:'100G-CWDM4 MSA',family:'SMF',lanes:{n:4,gbps:25.78,mod:'NRZ'},wavelengthsNm:[1271,1291,1311,1331],reach:{OS2:2000},connector:'LC duplex',fec:'RS(528,514) KR4',powerW:3.5,dom:D_SM,engineKind:'CWDM4-2K',printed:'100G CWDM4'}),
 T({id:'100GBASE-LR4',speedG:100,ff:['QSFP28'],standard:'IEEE 802.3ba 100GBASE-LR4',family:'SMF',lanes:{n:4,gbps:25.78,mod:'NRZ'},wavelengthsNm:[1295.6,1300.1,1304.6,1309.1],reach:{OS2:10000},connector:'LC duplex',fec:'none',powerW:4.5,dom:D_SM,engineKind:'LR4',printed:'100GBASE-LR4'}),
 T({id:'100GBASE-ER4',speedG:100,ff:['QSFP28'],standard:'100GBASE-ER4 / ER4-Lite',family:'SMF',lanes:{n:4,gbps:25.78,mod:'NRZ'},wavelengthsNm:[1295.6,1300.1,1304.6,1309.1],reach:{OS2:40000},connector:'LC duplex',fec:'RS(528,514) KR4',powerW:4.5,dom:D_SM,engineKind:'ER4L',printed:'100G ER4L'}),
 T({id:'100GBASE-DR',speedG:100,ff:['QSFP28'],standard:'IEEE 802.3cd 100GBASE-DR',family:'SMF',lanes:{n:1,gbps:106.25,mod:'PAM4'},wavelengthsNm:[1310],reach:{OS2:500},connector:'LC duplex',fec:'RS(544,514) KP4',powerW:3.5,dom:D_SM,engineKind:'DR1',printed:'100GBASE-DR'}),
 T({id:'100GBASE-FR1',speedG:100,ff:['QSFP28'],standard:'100G Lambda MSA 100G-FR',family:'SMF',lanes:{n:1,gbps:106.25,mod:'PAM4'},wavelengthsNm:[1310],reach:{OS2:2000},connector:'LC duplex',fec:'RS(544,514) KP4',powerW:3.5,dom:D_SM,engineKind:'FR1',printed:'100G FR'}),
 T({id:'100GBASE-LR1',speedG:100,ff:['QSFP28'],standard:'100G Lambda MSA 100G-LR',family:'SMF',lanes:{n:1,gbps:106.25,mod:'PAM4'},wavelengthsNm:[1310],reach:{OS2:10000},connector:'LC duplex',fec:'RS(544,514) KP4',powerW:4,dom:D_SM,engineKind:'LR1',printed:'100G LR'}),
 T({id:'100G-ZR4',speedG:100,ff:['QSFP28'],standard:'100G-ZR4 (SOA)',family:'SMF',lanes:{n:4,gbps:25.78,mod:'NRZ'},wavelengthsNm:[1295.6,1300.1,1304.6,1309.1],reach:{OS2:80000},connector:'LC duplex',fec:'RS(528,514) KR4',powerW:5.5,dom:D_SM,engineKind:'ZR4',printed:'100G ZR4',approx:true}),
 T({id:'100G-QSFP28-DAC',speedG:100,ff:['QSFP28'],standard:'100GBASE-CR4 passive DAC',family:'DAC',lanes:{n:4,gbps:25.78,mod:'NRZ'},wavelengthsNm:[],reach:{twinax:R('DAC100')},connector:'twinax',fec:'RS(528,514) KR4',powerW:.1,dom:D_CU,engineKind:'DAC100',breakout:'4 × 25G SFP28 (breakout DAC)',printed:'100G DAC'}),
 T({id:'100G-QSFP28-AOC',speedG:100,ff:['QSFP28'],standard:'100G active optical cable',family:'AOC',lanes:{n:4,gbps:25.78,mod:'NRZ'},wavelengthsNm:[850],reach:{OM3:R('AOC100')},connector:'AOC',fec:'RS(528,514) KR4',powerW:2.2,dom:D_MM,engineKind:'AOC100',printed:'100G AOC'}),
 // ── 200G (QSFP56) ──
 T({id:'200GBASE-SR4',speedG:200,ff:['QSFP56'],standard:'IEEE 802.3cd 200GBASE-SR4',family:'MMF',lanes:{n:4,gbps:53.1,mod:'PAM4'},wavelengthsNm:[850],reach:{OM3:70,OM4:100},connector:'MPO-12',fec:'RS(544,514) KP4',powerW:5,dom:D_MM,engineKind:'SR4-200',breakout:'2 × 100GBASE-SR2',printed:'200GBASE-SR4'}),
 T({id:'200GBASE-FR4',speedG:200,ff:['QSFP56'],standard:'IEEE 802.3bs 200GBASE-FR4',family:'SMF',lanes:{n:4,gbps:53.1,mod:'PAM4'},wavelengthsNm:[1271,1291,1311,1331],reach:{OS2:2000},connector:'LC duplex',fec:'RS(544,514) KP4',powerW:6,dom:D_SM,engineKind:'FR4-200',printed:'200GBASE-FR4'}),
 T({id:'200GBASE-DR4',speedG:200,ff:['QSFP56'],standard:'IEEE 802.3bs 200GBASE-DR4',family:'SMF',lanes:{n:4,gbps:53.1,mod:'PAM4'},wavelengthsNm:[1310],reach:{OS2:500},connector:'MPO-12 APC',fec:'RS(544,514) KP4',powerW:6,dom:D_SM,engineKind:'DR4-200',breakout:'4 × 50GBASE-DR',printed:'200GBASE-DR4'}),
 T({id:'200G-QSFP56-DAC',speedG:200,ff:['QSFP56'],standard:'200GBASE-CR4 passive DAC',family:'DAC',lanes:{n:4,gbps:53.1,mod:'PAM4'},wavelengthsNm:[],reach:{twinax:R('DAC200')},connector:'twinax',fec:'RS(544,514) KP4',powerW:.1,dom:D_CU,engineKind:'DAC200',printed:'200G DAC'}),
 // ── 400G (QSFP-DD / QSFP112 / OSFP) ──
 T({id:'400GBASE-SR8',speedG:400,ff:['QSFP-DD','OSFP'],standard:'IEEE 802.3cm 400GBASE-SR8',family:'MMF',lanes:{n:8,gbps:53.1,mod:'PAM4'},wavelengthsNm:[850],reach:{OM3:70,OM4:100,OM5:100},connector:'MPO-16 APC',fec:'RS(544,514) KP4',powerW:10,dom:D_400,engineKind:'SR8-400',breakout:'8 × 50GBASE-SR / 2 × 200GBASE-SR4',printed:'400GBASE-SR8'}),
 T({id:'400GBASE-SR4.2',speedG:400,ff:['QSFP-DD','OSFP'],standard:'IEEE 802.3cm 400GBASE-SR4.2 BiDi',family:'BiDi',lanes:{n:8,gbps:53.1,mod:'PAM4'},wavelengthsNm:[850,910],reach:{OM3:70,OM4:100,OM5:150},connector:'MPO-12',fec:'RS(544,514) KP4',powerW:10,dom:D_400,engineKind:'SR42-400',breakout:'4 × 100G-SR1.2',printed:'400G SR4.2 BiDi'}),
 T({id:'400GBASE-SR4',speedG:400,ff:['QSFP112','OSFP-RHS'],standard:'IEEE 802.3db 400GBASE-SR4 (100G/lane)',family:'MMF',lanes:{n:4,gbps:106.25,mod:'PAM4'},wavelengthsNm:[850],reach:{OM3:60,OM4:100,OM5:100},connector:'MPO-12',fec:'RS(544,514) KP4',powerW:8,dom:D_400,engineKind:'SR4-400',breakout:'4 × 100GBASE-SR1',printed:'400GBASE-SR4',audit:'A155'}),
 T({id:'400GBASE-VR4',speedG:400,ff:['QSFP112','OSFP-RHS'],standard:'IEEE 802.3db 400GBASE-VR4 (very short reach, 100G/lane)',family:'MMF',lanes:{n:4,gbps:106.25,mod:'PAM4'},wavelengthsNm:[850],reach:{OM3:30,OM4:50,OM5:50},connector:'MPO-12 APC',fec:'RS(544,514) KP4',powerW:8,dom:D_400,engineKind:'VR4-400',breakout:'4 × 100GBASE-VR1',printed:'400G VR4',reachNote:'VR class: 30 m OM3 / 50 m OM4-OM5. Vendor "SR4" parts with this reach (NVIDIA MMA1Z00-NS400) belong here, not to IEEE 400GBASE-SR4 (100 m). Angled MPO-12 APC: secondary summary citing the Arista 800G Optics FAQ (400G-VSR4, the port an 800G-2VSR4 breaks out to)',audit:'A155'}),
 T({id:'400GBASE-DR4',speedG:400,ff:['QSFP-DD','QSFP112','OSFP'],standard:'IEEE 802.3bs 400GBASE-DR4',family:'SMF',lanes:{n:4,gbps:106.25,mod:'PAM4'},wavelengthsNm:[1310],reach:{OS2:500},connector:'MPO-12 APC',fec:'RS(544,514) KP4',powerW:12,dom:D_400,engineKind:'DR4-400',breakout:'4 × 100GBASE-DR',printed:'400GBASE-DR4'}),
 T({id:'400GBASE-DR4-RHS',speedG:400,ff:['OSFP-RHS'],standard:'400GBASE-DR4 (OSFP-RHS flat top, NIC side)',family:'SMF',lanes:{n:4,gbps:106.25,mod:'PAM4'},wavelengthsNm:[1310],reach:{OS2:500},connector:'MPO-12 APC',fec:'RS(544,514) KP4',powerW:10,dom:D_400,engineKind:'DR4-400R',breakout:'4 × 100GBASE-DR',printed:'400G DR4 RHS'}),
 T({id:'800G-2xDR4-RHS',speedG:800,ff:['OSFP-RHS'],standard:'800G 2 × 400GBASE-DR4 twin-port (OSFP-RHS flat top, NIC side)',family:'SMF',lanes:{n:8,gbps:106.25,mod:'PAM4'},wavelengthsNm:[1310],reach:{OS2:500},connector:'2×MPO-12 APC',fec:'RS(544,514) KP4',powerW:16,dom:D_400,engineKind:'2xDR4-800R',breakout:'2 × 400GBASE-DR4',printed:'800G 2xDR4 RHS'}),
 T({id:'800GBASE-DR8-RHS',speedG:800,ff:['OSFP-RHS'],standard:'800GBASE-DR8 (OSFP-RHS flat top, NIC side)',family:'SMF',lanes:{n:8,gbps:106.25,mod:'PAM4'},wavelengthsNm:[1310],reach:{OS2:500},connector:'MPO-16 APC',fec:'RS(544,514) KP4',powerW:16,dom:D_400,engineKind:'DR8-800R',breakout:'8 × 100GBASE-DR',printed:'800G DR8 RHS'}),
 T({id:'400G-DR4+',speedG:400,ff:['QSFP-DD','OSFP'],standard:'400G-DR4+ (2 km, 100G Lambda MSA)',family:'SMF',lanes:{n:4,gbps:106.25,mod:'PAM4'},wavelengthsNm:[1310],reach:{OS2:2000},connector:'MPO-12 APC',fec:'RS(544,514) KP4',powerW:10,dom:D_400,engineKind:'DR4P-400',breakout:'4 × 100G-FR',printed:'400G DR4+'}),
 T({id:'400G-XDR4',speedG:400,ff:['QSFP-DD','OSFP'],standard:'400G-XDR4 (Arista, 2 km; 4 × 100G-FR breakout)',family:'SMF',lanes:{n:4,gbps:106.25,mod:'PAM4'},wavelengthsNm:[1310],reach:{OS2:2000},connector:'MPO-12 APC',fec:'RS(544,514) KP4',powerW:10,dom:D_400,engineKind:'XDR4-400',breakout:'4 × 100G-FR',printed:'400G XDR4'}),
 T({id:'400GBASE-FR4',speedG:400,ff:['QSFP-DD','QSFP112','OSFP'],standard:'IEEE 802.3cu 400GBASE-FR4',family:'SMF',lanes:{n:4,gbps:106.25,mod:'PAM4'},wavelengthsNm:[1271,1291,1311,1331],reach:{OS2:2000},connector:'LC duplex',fec:'RS(544,514) KP4',powerW:12,dom:D_400,engineKind:'FR4-400',printed:'400GBASE-FR4'}),
 T({id:'400GBASE-LR4-10',speedG:400,ff:['QSFP-DD','OSFP'],standard:'IEEE 802.3cu 400GBASE-LR4-10',family:'SMF',lanes:{n:4,gbps:106.25,mod:'PAM4'},wavelengthsNm:[1271,1291,1311,1331],reach:{OS2:10000},connector:'LC duplex',fec:'RS(544,514) KP4',powerW:12,dom:D_400,engineKind:'LR4-400',printed:'400GBASE-LR4-10'}),
 T({id:'400G-2FR4',speedG:400,ff:['OSFP'],standard:'400G 2 × 200GBASE-FR4 (twin-port OSFP)',family:'SMF',lanes:{n:8,gbps:53.1,mod:'PAM4'},wavelengthsNm:[1271,1291,1311,1331],reach:{OS2:2000},connector:'2×LC duplex',fec:'RS(544,514) KP4',powerW:12,dom:D_400,engineKind:'2xFR4-400',breakout:'2 × 200GBASE-FR4',printed:'400G 2FR4'}),
 T({id:'400ZR',speedG:400,ff:['QSFP-DD','OSFP'],standard:'OIF 400ZR coherent DWDM',family:'coherent',lanes:{n:1,gbps:478,mod:'coherent 16QAM'},wavelengthsNm:[1547.72],reach:{OS2:120000},connector:'LC duplex',fec:'cFEC',powerW:18,dom:D_ZR,engineKind:'ZR-400',printed:'400ZR',approx:true}),
 T({id:'400ZR+',speedG:400,ff:['QSFP-DD','OSFP'],standard:'OpenZR+ MSA coherent',family:'coherent',lanes:{n:1,gbps:478,mod:'coherent 16QAM'},wavelengthsNm:[1547.72],reach:{OS2:120000},connector:'LC duplex',fec:'oFEC',powerW:22,dom:D_ZR,engineKind:'ZRP-400',printed:'400ZR+',approx:true}),
 T({id:'400G-QDD-DAC',speedG:400,ff:['QSFP-DD'],standard:'400GBASE-CR8 passive DAC',family:'DAC',lanes:{n:8,gbps:53.1,mod:'PAM4'},wavelengthsNm:[],reach:{twinax:R('DAC400')},connector:'twinax',fec:'RS(544,514) KP4',powerW:.2,dom:D_CU,engineKind:'DAC400',breakout:'4 × 100G QSFP56/QSFP28 or 8 × 50G SFP56 (breakout DAC)',printed:'400G DAC'}),
 T({id:'400G-QDD-AEC',speedG:400,ff:['QSFP-DD'],standard:'400G active electrical cable (retimed)',family:'AEC',lanes:{n:8,gbps:53.1,mod:'PAM4'},wavelengthsNm:[],reach:{twinax:7},connector:'twinax',fec:'RS(544,514) KP4',powerW:6,dom:D_CU,engineKind:'AEC400',printed:'400G AEC'}),
 T({id:'400G-QDD-AOC',speedG:400,ff:['QSFP-DD'],standard:'400G active optical cable',family:'AOC',lanes:{n:8,gbps:53.1,mod:'PAM4'},wavelengthsNm:[850],reach:{OM4:R('AOC400')},connector:'AOC',fec:'RS(544,514) KP4',powerW:9,dom:D_400,engineKind:'AOC400',printed:'400G AOC'}),
 // ── 800G (OSFP / QSFP-DD800) ──
 // Secondary summary citing the Arista 800G Optics FAQ (https://www.arista.com/assets/data/pdf/Datasheets/Arista-800G_Optics_FAQ.pdf): it covers
 // OSFP-800G-VSR8 (MPO-16 APC), OSFP/QDD-800G-2VSR4 (2 × MPO-12 APC) and 400G-VSR4 (APC), and says APC multimode does not mate the UPC MPO-12 of
 // 40G/100G-SR4. The 100 m 2xSR4 and SR8 parts are not in it: their APC polish is taken from the VR-class siblings.
 T({id:'800G-2xSR4',speedG:800,ff:['OSFP','OSFP-RHS'],standard:'800G 2 × 400GBASE-SR4 twin-port',family:'MMF',lanes:{n:8,gbps:106.25,mod:'PAM4'},wavelengthsNm:[850],reach:{OM3:60,OM4:100,OM5:100},connector:'2×MPO-12 APC',fec:'RS(544,514) KP4',powerW:16,dom:D_400,engineKind:'2xSR4-800',breakout:'2 × 400GBASE-SR4 (or 8 × 100G-SR1)',printed:'800G 2xSR4',reachNote:'IEEE 400GBASE-SR4 class per port (100 m OM4). Angled MPO-12 APC taken from the twin-port VR-class part (the cited summary covers OSFP-800G-2VSR4, not this one); APC does not mate the flat UPC MPO-12 of 40G/100G-SR4. Arista sells OSFP-800G-2SR4 (100 m) and OSFP-800G-2VSR4 (50 m).',audit:'A167'}),
 T({id:'800G-2xVR4',speedG:800,ff:['OSFP','OSFP-RHS'],standard:'800G 2 × 400G VR4-class twin-port (vendor "2xSR4" / Arista 2VSR4, 50 m)',family:'MMF',lanes:{n:8,gbps:106.25,mod:'PAM4'},wavelengthsNm:[850],reach:{OM3:30,OM4:50,OM5:50},connector:'2×MPO-12 APC',fec:'RS(544,514) KP4',powerW:16,dom:D_400,engineKind:'2xVR4-800',breakout:'2 × 400G VR4 (or 8 × 100G VR1)',printed:'800G 2xSR4 50m',reachNote:'VR-class reach: 30 m OM3 / 50 m OM4 (NVIDIA MMA4Z00-NS datasheet); dual MPO-12 APC (secondary summary citing the Arista 800G Optics FAQ: OSFP-800G-2VSR4); APC does not mate the flat UPC MPO-12 of 40G/100G-SR4.',audit:'A167'}),
 T({id:'800GBASE-SR8',speedG:800,ff:['OSFP','QSFP-DD800'],standard:'IEEE 802.3df 800GBASE-SR8',family:'MMF',lanes:{n:8,gbps:106.25,mod:'PAM4'},wavelengthsNm:[850],reach:{OM3:60,OM4:100,OM5:100},connector:'MPO-16 APC',fec:'RS(544,514) KP4',powerW:15,dom:D_400,engineKind:'SR8-800',breakout:'2 × 400GBASE-SR4 / 8 × 100GBASE-SR1',printed:'800GBASE-SR8',audit:'A156'}),
 T({id:'800GBASE-VR8',speedG:800,ff:['OSFP','QSFP-DD800'],standard:'IEEE 802.3df 800GBASE-VR8 (Arista OSFP-800G-VSR8, very short reach)',family:'MMF',lanes:{n:8,gbps:106.25,mod:'PAM4'},wavelengthsNm:[850],reach:{OM3:30,OM4:50,OM5:50},connector:'MPO-16 APC',fec:'RS(544,514) KP4',powerW:14,dom:D_400,engineKind:'VR8-800',breakout:'2 × 400GBASE-VR4 / 8 × 100GBASE-VR1',printed:'800G VR8',audit:'A156'}),
 T({id:'800G-2xDR4',speedG:800,ff:['OSFP','OSFP-RHS'],standard:'800G 2 × 400GBASE-DR4 twin-port',family:'SMF',lanes:{n:8,gbps:106.25,mod:'PAM4'},wavelengthsNm:[1310],reach:{OS2:500},connector:'2×MPO-12 APC',fec:'RS(544,514) KP4',powerW:17,dom:D_400,engineKind:'2xDR4-800',breakout:'2 × 400GBASE-DR4 / 8 × 100GBASE-DR',printed:'800G 2xDR4'}),
 T({id:'800GBASE-DR8',speedG:800,ff:['OSFP','QSFP-DD800'],standard:'IEEE 802.3df 800GBASE-DR8',family:'SMF',lanes:{n:8,gbps:106.25,mod:'PAM4'},wavelengthsNm:[1310],reach:{OS2:500},connector:'MPO-16 APC',fec:'RS(544,514) KP4',powerW:16,dom:D_400,engineKind:'DR8-800',breakout:'8 × 100GBASE-DR / 2 × 400GBASE-DR4',printed:'800GBASE-DR8'}),
 T({id:'800G-2xFR4',speedG:800,ff:['OSFP','QSFP-DD800'],standard:'800G 2 × 400GBASE-FR4 twin-port',family:'SMF',lanes:{n:8,gbps:106.25,mod:'PAM4'},wavelengthsNm:[1271,1291,1311,1331],reach:{OS2:2000},connector:'2×LC duplex',fec:'RS(544,514) KP4',powerW:18,dom:D_400,engineKind:'2xFR4-800',breakout:'2 × 400GBASE-FR4',printed:'800G 2xFR4'}),
 T({id:'800G-FR8',speedG:800,ff:['OSFP','QSFP-DD800'],standard:'800G-FR8 (8 λ LAN-WDM, 2 km)',family:'SMF',lanes:{n:8,gbps:106.25,mod:'PAM4'},wavelengthsNm:[1273.5,1277.9,1282.3,1286.7,1295.6,1300.1,1304.6,1309.1],reach:{OS2:2000},connector:'LC duplex',fec:'RS(544,514) KP4',powerW:18,dom:D_400,engineKind:'FR8-800',printed:'800G FR8',approx:true}),
 T({id:'800G-2xLR4',speedG:800,ff:['OSFP'],standard:'800G 2 × 400GBASE-LR4-10 twin-port',family:'SMF',lanes:{n:8,gbps:106.25,mod:'PAM4'},wavelengthsNm:[1271,1291,1311,1331],reach:{OS2:10000},connector:'2×LC duplex',fec:'RS(544,514) KP4',powerW:20,dom:D_400,engineKind:'2xLR4-800',breakout:'2 × 400GBASE-LR4-10',printed:'800G 2xLR4',approx:true}),
 T({id:'800ZR',speedG:800,ff:['OSFP','QSFP-DD800'],standard:'OIF 800ZR coherent',family:'coherent',lanes:{n:1,gbps:956,mod:'coherent 16QAM'},wavelengthsNm:[1547.72],reach:{OS2:120000},connector:'LC duplex',fec:'oFEC',powerW:28,dom:D_ZR,engineKind:'ZR-800',printed:'800ZR',approx:true}),
 T({id:'800G-OSFP-DAC',speedG:800,ff:['OSFP'],standard:'800GBASE-CR8 passive DAC',family:'DAC',lanes:{n:8,gbps:106.25,mod:'PAM4'},wavelengthsNm:[],reach:{twinax:R('DAC800')},connector:'twinax',fec:'RS(544,514) KP4',powerW:.2,dom:D_CU,engineKind:'DAC800',breakout:'2 × 400G (OSFP→2×QSFP112/OSFP) or 8 × 100G',printed:'800G DAC'}),
 T({id:'800G-OSFP-ACC',speedG:800,ff:['OSFP'],standard:'800G active copper cable (linear redriver)',family:'ACC',lanes:{n:8,gbps:106.25,mod:'PAM4'},wavelengthsNm:[],reach:{twinax:3},connector:'twinax',fec:'RS(544,514) KP4',powerW:2.5,dom:D_CU,engineKind:'ACC800',printed:'800G ACC',approx:true}),
 T({id:'800G-OSFP-AEC',speedG:800,ff:['OSFP'],standard:'800G active electrical cable (retimed)',family:'AEC',lanes:{n:8,gbps:106.25,mod:'PAM4'},wavelengthsNm:[],reach:{twinax:7},connector:'twinax',fec:'RS(544,514) KP4',powerW:12,dom:D_CU,engineKind:'AEC800',printed:'800G AEC'}),
].map(t=>[t.id,t]));

const M=(pn:string,brand:Brand,type:string,x:Partial<OpticModule>={}):OpticModule=>({pn,brand,type,...x});
/** Module part numbers per brand (vendor ordering codes). */
export const OPTIC_MODULES:OpticModule[]=[
 // Cisco
 M('GLC-SX-MMD','Cisco','1000BASE-SX'),M('GLC-LH-SMD','Cisco','1000BASE-LX'),M('GLC-TE','Cisco','1000BASE-T'),M('SFP-10G-SR','Cisco','10GBASE-SR'),M('SFP-10G-LR','Cisco','10GBASE-LR'),M('SFP-10G-ER','Cisco','10GBASE-ER'),M('SFP-10G-ZR','Cisco','10GBASE-ZR'),M('SFP-10G-T-X','Cisco','10GBASE-T'),
 M('SFP-25G-SR-S','Cisco','25GBASE-SR'),M('SFP-10/25G-LR-S','Cisco','25GBASE-LR'),M('SFP-H10GB-CU3M','Cisco','10G-SFP-DAC'),M('SFP-H25G-CU3M','Cisco','25G-SFP28-DAC'),
 M('QSFP-40G-SR4','Cisco','40GBASE-SR4'),M('QSFP-40G-LR4','Cisco','40GBASE-LR4'),M('QSFP-40G-SR-BD','Cisco','40G-SR-BD'),
 M('QSFP-100G-SR4-S','Cisco','100GBASE-SR4'),M('QSFP-40/100-SRBD','Cisco','100G-SR1.2'),M('QSFP-100G-PSM4-S','Cisco','100G-PSM4'),M('QSFP-100G-CWDM4-S','Cisco','100G-CWDM4'),M('QSFP-100G-LR4-S','Cisco','100GBASE-LR4'),M('QSFP-100G-ER4L-S','Cisco','100GBASE-ER4'),
 M('QSFP-100G-DR-S','Cisco','100GBASE-DR'),M('QSFP-100G-FR-S','Cisco','100GBASE-FR1'),M('QSFP-100G-LR-S','Cisco','100GBASE-LR1'),M('QSFP-100G-ZR4-S','Cisco','100G-ZR4',{approx:true}),M('QSFP-100G-CU3M','Cisco','100G-QSFP28-DAC'),M('QSFP-100G-AOC5M','Cisco','100G-QSFP28-AOC'),
 M('QSFP-200G-SR4-S','Cisco','200GBASE-SR4'),M('QSFP-200G-FR4-S','Cisco','200GBASE-FR4'),M('QSFP-200G-DR4-S','Cisco','200GBASE-DR4',{approx:true}),
 M('QDD-400G-SR8-S','Cisco','400GBASE-SR8'),M('QDD-400G-SR4.2-BD','Cisco','400GBASE-SR4.2'),M('QDD-400G-DR4-S','Cisco','400GBASE-DR4'),M('QDD-4X100G-FR-S','Cisco','400G-DR4+',{note:'Cisco sells the 2 km 4 × 100G-FR breakout optic as QDD-4X100G-FR-S'}),M('QDD-400G-FR4-S','Cisco','400GBASE-FR4'),M('QDD-400G-LR4-S','Cisco','400GBASE-LR4-10'),
 M('QDD-400G-ZR-S','Cisco','400ZR'),M('QDD-400G-ZRP-S','Cisco','400ZR+'),M('QDD-400-CU2M','Cisco','400G-QDD-DAC'),M('QDD-400-AOC5M','Cisco','400G-QDD-AOC',{approx:true}),M('QDD-2X100-SR4-S','Cisco','400GBASE-SR8',{note:'2 × 100G-SR4 in a QSFP-DD (dual MPO-12)',approx:true}),
 M('OSFP-800G-DR8','Cisco','800GBASE-DR8',{approx:true}),M('QDD-8X100G-FR','Cisco','800G-2xFR4',{approx:true}),
 // Arista
 M('SFP-10G-SR','Arista','10GBASE-SR'),M('SFP-10G-LR','Arista','10GBASE-LR'),M('SFP-25G-SR','Arista','25GBASE-SR'),M('SFP-25G-LR','Arista','25GBASE-LR'),M('CAB-S-S-25G-3M','Arista','25G-SFP28-DAC'),
 M('QSFP-40G-SR4','Arista','40GBASE-SR4'),M('QSFP-40G-LR4','Arista','40GBASE-LR4'),
 M('QSFP-100G-SR4','Arista','100GBASE-SR4'),M('QSFP-100G-SRBD','Arista','100G-SR1.2'),M('QSFP-100G-PSM4','Arista','100G-PSM4'),M('QSFP-100G-CWDM4','Arista','100G-CWDM4'),M('QSFP-100G-LR4','Arista','100GBASE-LR4'),M('QSFP-100G-ERL4','Arista','100GBASE-ER4'),
 M('QSFP-100G-DR','Arista','100GBASE-DR'),M('QSFP-100G-FR','Arista','100GBASE-FR1'),M('QSFP-100G-LR','Arista','100GBASE-LR1'),M('CAB-Q-Q-100G-3M','Arista','100G-QSFP28-DAC'),M('AOC-Q-Q-100G-5M','Arista','100G-QSFP28-AOC'),
 M('QSFP-200G-SR4','Arista','200GBASE-SR4'),M('QSFP-200G-FR4','Arista','200GBASE-FR4'),
 M('QDD-400G-SR8','Arista','400GBASE-SR8'),M('QDD-400G-SRBD','Arista','400GBASE-SR4.2'),M('QDD-400G-DR4','Arista','400GBASE-DR4'),M('QDD-400G-XDR4','Arista','400G-XDR4'),M('QDD-400G-FR4','Arista','400GBASE-FR4'),M('QDD-400G-LR4','Arista','400GBASE-LR4-10'),
 M('QDD-400G-ZR','Arista','400ZR'),M('QDD-400G-ZRP','Arista','400ZR+'),M('CAB-D-D-400G-2M','Arista','400G-QDD-DAC'),M('OSFP-400G-2FR4','Arista','400G-2FR4'),M('OSFP-400G-DR4','Arista','400GBASE-DR4'),
 M('OSFP-800G-2SR4','Arista','800G-2xSR4'),M('OSFP-800G-2DR4','Arista','800G-2xDR4'),M('OSFP-800G-DR8','Arista','800GBASE-DR8'),M('OSFP-800G-2FR4','Arista','800G-2xFR4'),M('OSFP-800G-2LR4','Arista','800G-2xLR4',{approx:true}),M('CAB-O-O-800G-2M','Arista','800G-OSFP-DAC'),M('CAB-O-2D-800G-2M','Arista','800G-OSFP-DAC',{note:'OSFP 800G → 2 × QSFP-DD 400G breakout DAC'}),
 // Juniper
 M('EX-SFP-1GE-SX','Juniper','1000BASE-SX'),M('EX-SFP-1GE-LX','Juniper','1000BASE-LX'),M('EX-SFP-1GE-T','Juniper','1000BASE-T'),M('EX-SFP-10GE-SR','Juniper','10GBASE-SR'),M('EX-SFP-10GE-LR','Juniper','10GBASE-LR'),M('EX-SFP-10GE-ER','Juniper','10GBASE-ER'),M('JNP-SFP-25G-SR','Juniper','25GBASE-SR'),M('JNP-SFP-25G-LR','Juniper','25GBASE-LR'),
 M('JNP-QSFP-40G-SR4','Juniper','40GBASE-SR4',{approx:true}),M('QFX-QSFP-40G-SR4','Juniper','40GBASE-SR4'),M('JNP-QSFP-40G-LR4','Juniper','40GBASE-LR4'),
 M('JNP-QSFP-100G-SR4','Juniper','100GBASE-SR4',{approx:true}),M('QSFP-100GBASE-SR4','Juniper','100GBASE-SR4'),M('JNP-QSFP-100G-BXSR','Juniper','100G-SR1.2',{approx:true}),M('QSFP-100G-PSM4','Juniper','100G-PSM4'),M('QSFP-100G-CWDM4','Juniper','100G-CWDM4'),M('QSFP-100GBASE-LR4','Juniper','100GBASE-LR4'),M('JNP-QSFP-100G-4WDM','Juniper','100GBASE-ER4',{approx:true}),
 M('QSFP-100G-DR','Juniper','100GBASE-DR'),M('QSFP-100G-FR','Juniper','100GBASE-FR1'),M('QSFP-100G-LR','Juniper','100GBASE-LR1'),M('JNP-QSFP-100G-ZR4','Juniper','100G-ZR4',{approx:true}),M('QFX-QSFP28-DAC-3M','Juniper','100G-QSFP28-DAC'),
 M('QDD-400G-SR8','Juniper','400GBASE-SR8'),M('QDD-400G-DR4','Juniper','400GBASE-DR4'),M('QDD-400G-FR4','Juniper','400GBASE-FR4'),M('QDD-400G-LR4','Juniper','400GBASE-LR4-10'),M('QDD-400G-ZR','Juniper','400ZR'),M('QDD-400G-ZR-M','Juniper','400ZR+'),M('JNP-QDD-400G-DAC-2M','Juniper','400G-QDD-DAC',{approx:true}),
 // NVIDIA (Mellanox / LinkX)
 M('MMA2P00-AS','NVIDIA','25GBASE-SR'),M('MCP2M00-A003E30N','NVIDIA','25G-SFP28-DAC'),M('MMA1B00-C100D','NVIDIA','100GBASE-SR4'),M('MMA1L30-CM','NVIDIA','100G-CWDM4'),M('MMA1L10-CR','NVIDIA','100GBASE-LR4'),M('MMS1C10-CM','NVIDIA','100GBASE-DR',{approx:true}),M('MCP1600-C003E30L','NVIDIA','100G-QSFP28-DAC'),M('MFA1A00-C005','NVIDIA','100G-QSFP28-AOC'),
 M('MMA1T00-HS','NVIDIA','200GBASE-SR4'),M('MCP1650-V003E26','NVIDIA','200G-QSFP56-DAC'),
 M('MMA1Z00-NS400','NVIDIA','400GBASE-VR4',{note:'QSFP112 400G "SR4" (ConnectX-7) — vendor-specific: 30 m OM3 / 50 m OM4 (VR-class reach)'}),M('MMS1V00-WM','NVIDIA','400GBASE-DR4',{note:'QSFP112 400G DR4'}),M('MMA4Z00-NS400','NVIDIA','400GBASE-VR4',{top:'flat',note:'OSFP-RHS (flat top) 400G SR4 for ConnectX-7 OSFP'}),M('MMS4X00-NS400','NVIDIA','400GBASE-DR4-RHS',{top:'flat',note:'OSFP-RHS (flat top) 400G DR4 for ConnectX-7/8 — pairs with a switch-side 2 × DR4 twin-port'}),
 M('MMA4Z00-NS','NVIDIA','800G-2xVR4',{top:'finned',note:'twin-port 2 × SR4, finned top (Quantum-2 / Spectrum-4 switches)'}),M('MMA4Z00-NS-FLT','NVIDIA','800G-2xVR4',{top:'flat',note:'flat top for liquid-cooled / riding-heat-sink cages'}),
 M('MMS4X00-NM','NVIDIA','800G-2xDR4',{top:'finned',note:'twin-port 2 × DR4, finned top'}),M('MMS4X00-NM-FLT','NVIDIA','800G-2xDR4',{top:'flat'}),M('MMS4X50-NM','NVIDIA','800G-2xFR4',{top:'finned'}),M('MMS4A00-NM-FLT','NVIDIA','800G-2xDR4-RHS',{top:'flat',approx:true,note:'twin-port 2 × DR4, flat top for ConnectX-8 OSFP cages'}),M('MMS4X00-NS800','NVIDIA','800GBASE-DR8-RHS',{top:'flat',approx:true,note:'800G DR8 flat top (ConnectX-8)'}),
 M('MCP4Y10-N002','NVIDIA','800G-OSFP-DAC',{note:'800G twin-port OSFP passive DAC, 2 m'}),M('MCA4J80-N003','NVIDIA','800G-OSFP-ACC',{approx:true}),
 // HPE Aruba
 M('J4858D','HPE Aruba','1000BASE-SX'),M('J4859D','HPE Aruba','1000BASE-LX'),M('J8177D','HPE Aruba','1000BASE-T'),M('J9150D','HPE Aruba','10GBASE-SR'),M('J9151E','HPE Aruba','10GBASE-LR'),M('JL484A','HPE Aruba','25GBASE-SR'),M('JL485A','HPE Aruba','25GBASE-LR'),M('JL487A','HPE Aruba','25G-SFP28-DAC'),
 M('JL309A','HPE Aruba','100GBASE-SR4'),M('JL310A','HPE Aruba','100GBASE-LR4'),M('R0Z30A','HPE Aruba','100G-CWDM4',{approx:true}),M('JL307A','HPE Aruba','100G-QSFP28-DAC'),
 // third-party / MSA
 M('FTLX8574D3BCL','Coherent (Finisar)','10GBASE-SR'),M('FTLX1475D3BCL','Coherent (Finisar)','10GBASE-LR'),M('FTLF8536P4BCL','Coherent (Finisar)','25GBASE-SR'),M('FTLC9551REPM','Coherent (Finisar)','100GBASE-SR4'),M('FTLC1157RGPL','Coherent (Finisar)','100GBASE-LR4'),M('FTCD4313E1PCL','Coherent (Finisar)','400GBASE-DR4',{approx:true}),M('FTCD4323E2PCL','Coherent (Finisar)','400GBASE-FR4',{approx:true}),
 M('T-DP4CNT-N00','Innolight','100GBASE-SR4',{approx:true}),M('T-FX4FNT-HFP','Innolight','100G-CWDM4',{approx:true}),M('T-DQ4CNT-N00','Innolight','400GBASE-DR4',{approx:true}),M('T-FQ4CNT-N00','Innolight','400GBASE-FR4',{approx:true}),M('T-DL8CNT-N00','Innolight','800G-2xDR4',{approx:true}),
 M('EOLQ-8540-01-D','Eoptolink','400GBASE-SR8',{approx:true}),M('EOLO-168HG-5H-D','Eoptolink','800G-2xDR4',{approx:true}),
];
// one Generic MSA module for every type (third-party coded "generic": works where the host does not enforce vendor coding)
for(const t of Object.values(OPTIC_TYPES))OPTIC_MODULES.push(M(`GEN-${t.id.replace(/[^A-Za-z0-9+.]+/g,'-').toUpperCase()}`,'Generic MSA',t.id,{note:'third-party MSA-coded module'}));

export const opticType=(id:string)=>OPTIC_TYPES[id];
export const moduleByPn=(pn:string,brand?:Brand)=>OPTIC_MODULES.find(m=>m.pn===pn&&(!brand||m.brand===brand))??OPTIC_MODULES.find(m=>m.pn===pn);
/** Catalogue types that behave like one engine optic kind (first = the canonical one for that kind). */
export const typesForKind=(kind:string)=>Object.values(OPTIC_TYPES).filter(t=>t.engineKind===kind||t.proposedKind===kind);
/** The host switch's own brand for vendor coding (switch panel brand → catalogue brand). */
export function hostBrand(panelBrand:string):Brand|undefined{const b=panelBrand.toLowerCase();return /cisco/.test(b)?'Cisco':/arista/.test(b)?'Arista':/juniper/.test(b)?'Juniper':/nvidia|mellanox/.test(b)?'NVIDIA':/aruba|hpe/.test(b)?'HPE Aruba':undefined;}
/** Default module for an engine optic kind on a host: the host's own coded part, else a generic MSA module. */
export function defaultModule(kind:string,panelBrand:string,rateHint?:number,nicCage=false):OpticModule|undefined{
 const types=typesForKind(kind).sort((a,b)=>Math.abs(a.speedG-(rateHint??a.speedG))-Math.abs(b.speedG-(rateHint??b.speedG)));if(!types.length)return;const hb=hostBrand(panelBrand);
 // NIC cages (ConnectX-7/8 OSFP on servers / GB300 trays) take the flat-top OSFP-RHS variant; switch cages the finned top
 for(const t of types){const all=OPTIC_MODULES.filter(m=>m.brand===hb&&m.type===t.id),own=all.find(m=>nicCage?m.top==='flat':m.top!=='flat')??all[0];if(own)return own;}
 if(nicCage)for(const t of types){const f=OPTIC_MODULES.find(m=>m.type===t.id&&m.top==='flat');if(f)return f;}
 return OPTIC_MODULES.find(m=>m.brand==='Generic MSA'&&m.type===types[0].id);
}
/** Modules that fit an engine kind, own brand first. */
export function modulesForKind(kind:string,panelBrand:string):OpticModule[]{const ids=new Set(typesForKind(kind).map(t=>t.id)),hb=hostBrand(panelBrand);
 return OPTIC_MODULES.filter(m=>ids.has(m.type)).sort((a,b)=>Number(b.brand===hb)-Number(a.brand===hb)||(a.brand==='Generic MSA'?1:0)-(b.brand==='Generic MSA'?1:0));}

/* ───────── vendor coding (EEPROM vendor name / PN checked by the NOS) ───────── */
export type VendorCheck={level:'ok'|'warn'|'errdisable';reason:string;override?:string};
/** What the host NOS does with a module coded for another vendor:
    Cisco IOS-XE: "%PLATFORM_PM-6-MODULE_ERRDISABLE" + %PM-4-ERR_DISABLE (Cisco doc 200296; classic IOS 15: %PHY-4-UNSUPPORTED_TRANSCEIVER), NX-OS: "SFP vendor not supported"; port err-disabled (gbic-invalid) unless `service unsupported-transceiver`
      (and `no errdisable detect cause gbic-invalid`);
    Arista EOS: 3rd-party optics are flagged unsupported and the port stays errdisabled (xcvr-unsupported) until an Arista-issued
      unlock is installed; HPE Aruba AOS-CX: port disabled "unsupported transceiver" unless `allow-unsupported-transceiver`;
    Juniper Junos: logs "unsupported optics" / a chassis alarm, the link still comes up; NVIDIA Cumulus/SONiC/FBOSS, Palo Alto,
      Fortinet: no vendor lock (Fortinet logs a warning). DAC/AOC follow the same rule as optics. */
export function vendorCheck(panelBrand:string,mod:OpticModule|undefined,overridden=false):VendorCheck{
 if(!mod)return {level:'ok',reason:''};const hb=hostBrand(panelBrand),b=panelBrand.toLowerCase();
 if(hb&&mod.brand===hb)return {level:'ok',reason:`${mod.brand}-coded ${mod.pn}: supported`};
 const third=`${mod.brand} ${mod.pn} is not ${hb??panelBrand}-coded`;
 if(/cisco/.test(b))return overridden?{level:'warn',reason:`${third}: allowed by service unsupported-transceiver (no TAC support)`}:{level:'errdisable',reason:`${third}: port err-disabled (gbic-invalid — IOS-XE logs %PLATFORM_PM-6-MODULE_ERRDISABLE)`,override:'service unsupported-transceiver\nno errdisable detect cause gbic-invalid'};
 if(/arista/.test(b))return overridden?{level:'warn',reason:`${third}: unlocked`}:{level:'errdisable',reason:`${third}: transceiver unsupported — port errdisabled (xcvr-unsupported)`,override:'(Arista-issued unsupported-transceiver key) service unsupported-transceiver <customer> <key>'};
 if(/aruba|hpe/.test(b))return overridden?{level:'warn',reason:`${third}: allowed (allow-unsupported-transceiver)`}:{level:'errdisable',reason:`${third}: port disabled — unsupported transceiver`,override:'allow-unsupported-transceiver'};
 if(/juniper/.test(b))return {level:'warn',reason:`${third}: Junos logs an unsupported-optics alarm; the link still comes up`};
 if(/fortinet/.test(b))return {level:'warn',reason:`${third}: FortiOS logs a third-party transceiver warning`};
 return {level:'ok',reason:`${third}: no vendor lock on this platform`};
}

/* ───────── look (2D faceplates, 3D modules, cards) ───────── */
export type OpticLook={shell:string;tab:string;tabName:string;bail:'pull-tab'|'bail';fins:boolean;flatTop:boolean;twinPort:boolean;
 connector:OptConnector;/** colour band(s) on the label for WDM optics */bands:string[];label:string;dac:boolean};
const WL_BAND=(nm:number)=>nm<1280?'#7c3aed':nm<1300?'#2563eb':nm<1320?'#16a34a':nm<1340?'#eab308':'#dc2626';
export function opticLook(typeId:string,mod?:OpticModule,hostVendor:OpticVendor='generic',engineKind?:string):OpticLook{
 const t=OPTIC_TYPES[typeId];const k=engineKind??t?.engineKind??t?.proposedKind??typeId;const tab=pullTabColour(k,hostVendor);
 const ff=t?.ff??[];const osfp=ff.some(f=>f.startsWith('OSFP'));const dac=t?.family==='DAC'||t?.family==='ACC'||t?.family==='AEC';
 const flat=mod?.top==='flat'||(!mod?.top&&ff[0]==='OSFP-RHS');
 const tabHex=t?.family==='AEC'?'#0f766e':t?.family==='ACC'?'#475569':undefined;
 return {shell:dac?'#c9cfd4':t?.family==='coherent'?'#b9c2c9':'#c3cad0',tab:tabHex??(mod?.brand==='NVIDIA'&&!dac?'#1f2937':tab.hex),tabName:mod?.brand==='NVIDIA'&&!dac?'black (NVIDIA pull tab)':tab.name,bail:ff.some(f=>f.startsWith('SFP'))?'bail':'pull-tab',
  fins:osfp&&!flat,flatTop:flat,twinPort:/^2×/.test(t?.connector??''),connector:t?.connector??'LC duplex',bands:t&&t.wavelengthsNm.length>1&&t.family!=='BiDi'?[...new Set(t.wavelengthsNm.map(WL_BAND))]:[],label:mod?.pn??t?.printed??typeId,dac};
}

/** One-line description for the port card: "Cisco QDD-400G-DR4-S · 400GBASE-DR4 · 1310 nm · 500 m SMF · MPO-12 APC · 12 W". */
export function opticLine(mod:OpticModule|undefined,typeId?:string):string{
 const t=OPTIC_TYPES[mod?.type??typeId??''];if(!t)return mod?`${mod.brand} ${mod.pn}`:'';
 const reach=Object.entries(t.reach).sort((a,b)=>b[1]-a[1])[0],km=(m:number)=>m>=1000?`${m/1000} km`:`${m} m`;const vr=reach&&t.reachVendor?.[reach[0] as Fibre];
 const rTxt=reach?`${km(reach[1])}${vr&&vr!==reach[1]?` IEEE / ${km(vr)} vendor`:''} ${reach[0]==='OS2'?'SMF':reach[0]==='twinax'?'twinax':reach[0]==='copper'?'Cat6A':reach[0]}`:'';
 const wl=t.wavelengthsNm.length?(t.wavelengthsNm.length>2?`${Math.round(t.wavelengthsNm[0])}–${Math.round(t.wavelengthsNm[t.wavelengthsNm.length-1])} nm`:t.wavelengthsNm.map(Math.round).join('/')+' nm'):'';
 return [mod?`${mod.brand==='Generic MSA'?'Generic':mod.brand} ${mod.pn}`:t.printed,t.standard.replace(/^IEEE 802\.3\w+ /,''),wl,rTxt,t.connector,`${t.powerW} W`].filter(Boolean).join(' · ');
}

/* ───────── per-port module (what is seated in one cage) ───────── */
type SlotHost={kind:string;optics?:Record<string,string>;opticPn?:Record<string,string>};
/** The module seated in a cage: the part number chosen for that slot, else the host's own coded part for the engine kind. */
export function slotModule(d:SlotHost,slot:string,kind:string|undefined,panelBrand:string,rateHint?:number):OpticModule|undefined{
 const pn=d.opticPn?.[slot];if(pn){const m=moduleByPn(pn,hostBrand(panelBrand));/* Cisco and Arista both sell an SFP-10G-SR: on an Arista switch it is Arista's */if(m&&(!kind||typesForKind(kind).some(t=>t.id===m.type)))return m;}
 return kind&&kind!=='empty'?defaultModule(kind,panelBrand,rateHint,d.kind!=='switch'&&d.kind!=='router'&&d.kind!=='firewall'):undefined;
}
