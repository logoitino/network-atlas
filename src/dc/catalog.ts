/* Data-center construction catalog: racks, power chain, cooling, structured cabling and optics.
   Figures follow public datasheets / standards (EIA-310, OCP Open Rack V3, TIA-942, IEEE 802.3, ASHRAE TC9.9,
   ANSI/TIA-568). Entries marked `approx:true` are representative class values rounded from public material,
   not a vendor quotation. No prices anywhere. All values are teaching values. */
import type {CableType} from '../board.ts';
import {QSFP_OPTICS,type QsfpOptic} from '../optics.ts';
import {CAT8_REACH_M} from '../linkRate.ts';

// ───────────────────────────── racks & cabinets
export type RackFamily='cabinet'|'orv3'|'two-post'|'four-post-open';
export type CabinetModel={/** Rail mounting depth range (front to rear rail), mm; device depth must be ≤ max. */railSpanMm?:{min:number;max:number;approx?:boolean};/** Datasheet the figures come from. */source?:string;/** Net weight not published — estimated. */weightApprox?:boolean;key:string;vendor:string;model:string;family:RackFamily;standard:'eia19'|'orv3';units:number;widthMm:number;depthMm:number;heightMm:number;
 staticKg:number;dynamicKg:number;/** Front/rear door perforation (open area %); 0 = no door. */perforationPct:number;weightKg:number;approx?:boolean;notes?:string};
const C=(key:string,vendor:string,model:string,family:RackFamily,units:number,widthMm:number,depthMm:number,staticKg:number,dynamicKg:number,perforationPct:number,weightKg:number,extra:Partial<CabinetModel>={}):CabinetModel=>({key,vendor,model,family,standard:family==='orv3'?'orv3':'eia19',units,widthMm,depthMm,heightMm:Math.round(units*44.45+(family==='cabinet'?130:90)),staticKg,dynamicKg,perforationPct,weightKg,...extra});
/** Largest rack the board model accepts (parseBoard). Taller cabinets are clamped to this for the board rack. */
export const RACK_U_MAX=48;
export const CABINETS:Record<string,CabinetModel>=Object.fromEntries([
 // Loads/dimensions from vendor datasheets: APC (se.com product data sheets), Vertiv VR3100 product page, CPI F-Series
 // TeraFrame Gen 3 spec sheet (6-slide frame per UL2416), Schneider SEOCP3000 ORv3. `weightApprox` = net weight not published.
 C('apc-ar3100','APC','NetShelter SX AR3100 42U 600×1070','cabinet',42,600,1070,1701,1021,69,125,{railSpanMm:{min:191,max:915},heightMm:1991,source:'APC AR3100 data sheet: 1701 kg static / 1021 kg dynamic, net 125.1 kg, 1991 mm'}),
 C('apc-ar3300','APC','NetShelter SX AR3300 42U 600×1200','cabinet',42,600,1200,1701,1021,69,131,{railSpanMm:{min:191,max:1048},heightMm:1991,weightApprox:true,source:'APC AR3300 data sheet: 1701 kg static / 1021 kg dynamic, 1048 mm max mounting depth'}),
 C('apc-ar3350','APC','NetShelter SX AR3350 42U 750×1200','cabinet',42,750,1200,1701,1021,69,145,{railSpanMm:{min:262,max:1048},heightMm:1991,weightApprox:true,notes:'750 mm wide for side cable management.',source:'APC AR3350 data sheet: 1701 kg static / 1021 kg dynamic, 750 × 1200 mm'}),
 C('apc-ar3340','APC','NetShelter SX AR3340 42U 750×1200 networking','cabinet',42,750,1200,1701,1021,69,148,{railSpanMm:{min:191,max:959},heightMm:1991,weightApprox:true,notes:'Networking enclosure: cable-management fingers and side cable channels.',source:'APC AR3340 product page: 1701 kg static / 1021 kg dynamic, 959 mm max mounting depth'}),
 C('apc-ar3307','APC','NetShelter SX AR3307 48U 600×1200','cabinet',48,600,1200,1701,1021,69,150,{railSpanMm:{min:191,max:1060},heightMm:2258,source:'APC AR3307 data sheet: 1701 kg static / 1021 kg dynamic, 600 × 1200 × 2258 mm, net 149.6 kg, mounting depth 190.5–1059.9 mm'}),
 C('vertiv-vr3100','Vertiv','VR Rack VR3100 42U 600×1100','cabinet',42,600,1100,1360,1022,77,127,{railSpanMm:{min:200,max:950,approx:true},heightMm:2000,source:'Vertiv VR3100: 1360 kg static / 1022 kg dynamic, 127 kg, 77 % perforated doors, 2000 mm'}),
 C('vertiv-vr3300','Vertiv','VR Rack VR3300 42U 800×1100','cabinet',42,800,1100,1360,1022,77,146,{railSpanMm:{min:200,max:950,approx:true},heightMm:2000,weightApprox:true,source:'Vertiv VR family: 1360 kg static / 1022 kg dynamic, 77 % perforation'}),
 C('vertiv-vr3157','Vertiv','VR Rack VR3157 48U 600×1200','cabinet',48,600,1200,1360,1022,77,150,{railSpanMm:{min:200,max:1050,approx:true},heightMm:2265,weightApprox:true,source:'Vertiv VR family: 1360 kg static / 1022 kg dynamic'}),
 C('cpi-f-series-45','Chatsworth','F-Series TeraFrame Gen 3 45U 800×1200','cabinet',45,800,1200,1360,1020,78,170,{railSpanMm:{min:200,max:1000,approx:true},heightMm:2149,weightApprox:true,notes:'Vertical exhaust duct option for hot-aisle chimney.',source:'CPI F-Series TeraFrame Gen 3: 6-slide frame 1360 kg static on feet / 1020 kg rolling (UL2416), 78 % open doors'}),
 C('cpi-f-series-48','Chatsworth','F-Series TeraFrame Gen 3 48U 800×1200','cabinet',48,800,1200,1360,1020,78,180,{railSpanMm:{min:200,max:1000,approx:true},heightMm:2282,weightApprox:true,source:'CPI F-Series TeraFrame Gen 3 spec sheet (6-slide)'}),
 C('cpi-f-series-52','Chatsworth','F-Series TeraFrame Gen 3 52U 800×1200','cabinet',52,800,1200,1360,1020,78,195,{railSpanMm:{min:200,max:1000,approx:true},heightMm:2460,weightApprox:true,notes:'52U: the board rack is clamped to the simulator rack limit (RACK_U_MAX).',source:'CPI F-Series TeraFrame Gen 3 spec sheet (6-slide)'}),
 C('eaton-rs-42','Eaton','RS Enclosure 42U 600×1000','cabinet',42,600,1000,1364,1136,64,110,{railSpanMm:{min:190,max:800,approx:true},approx:true}),
 C('eaton-rs-48','Eaton','RS Enclosure 48U 800×1200','cabinet',48,800,1200,1364,1136,64,150,{railSpanMm:{min:190,max:1000,approx:true},approx:true}),
 C('ocp-orv3','OCP / Schneider','Open Rack V3 (ORv3) SEOCP3000 44 OU 600×1068','orv3',44,600,1068,1800,1600,0,180,{railSpanMm:{min:660,max:960,approx:true},heightMm:2286,weightApprox:true,notes:'21-inch bay, 48 mm OpenU, rear 425 A 48 V busbar; power shelf + BBU shelf.',source:'Schneider SEOCP3000: 1600 kg dynamic (with centre support), 2286 mm, 425 A busbar; static approx'}),
 C('ocp-orv3-hpr','OCP / Schneider','Open Rack V3 HPR SEOCP3001 44 OU 600×1200','orv3',44,600,1200,1800,1600,0,200,{railSpanMm:{min:660,max:1090,approx:true},heightMm:2286,weightApprox:true,notes:'High-power rack for AI: 1400 A busbar, dual power shelves, liquid manifolds.',source:'Schneider SEOCP3001: 1400 A busbar, 600 × 1200 × 2286 mm; loads approx'}),
 C('cpi-2post-45','Chatsworth','Standard 2-post rack 45U (55053-503)','two-post',45,520,380,450,0,0,23,{approx:true,notes:'Telecom/MMR: centre-mount, no airflow management.'}),
 C('apc-ar203a','APC','NetShelter 2-post AR203A 45U','two-post',45,520,380,363,0,0,24,{approx:true}),
 C('apc-ar204a','APC','NetShelter 4-post open frame AR204A 44U','four-post-open',44,600,1000,1000,0,0,50,{railSpanMm:{min:190,max:900,approx:true},approx:true}),
].map(c=>[c.key,c]));
export const CABINET_KEYS=Object.keys(CABINETS);
export type RackAccessory={key:string;label:string;kind:'blanking'|'grommet'|'vcm'|'hcm'|'fibre-tray'|'rdhx'|'chimney'|'pdu-bracket';notes:string;approx?:boolean;coolingKW?:number};
export const RACK_ACCESSORIES:RackAccessory[]=[
 {key:'blank-1u',label:'1U tool-less blanking panel (APC AR8136BLK)',kind:'blanking',notes:'Close every empty U so hot exhaust cannot recirculate to the inlet.'},
 {key:'brush-grommet',label:'Brush grommet (raised-floor cut-out seal)',kind:'grommet',notes:'Seals cable cut-outs: unsealed holes leak ~ 10–40 % of plenum air.'},
 {key:'vcm-6in',label:'Vertical cable manager 6 in / 150 mm',kind:'vcm',notes:'Between two-post racks / beside cabinets.'},
 {key:'hcm-1u',label:'Horizontal cable manager 1U/2U finger duct',kind:'hcm',notes:'Above and below each patch panel / switch.'},
 {key:'tor-fibre-tray',label:'Top-of-rack fibre tray / spill-over',kind:'fibre-tray',notes:'Transition from yellow raceway into the cabinet with bend-radius control.'},
 {key:'rdhx-passive',label:'Passive rear-door heat exchanger (e.g. Vertiv/USystems ColdLogik)',kind:'rdhx',coolingKW:20,approx:true,notes:'Chilled-water coil in the rear door, rack fans push air through it.'},
 {key:'rdhx-active',label:'Active rear-door heat exchanger (fan-assisted)',kind:'rdhx',coolingKW:50,approx:true,notes:'Fan-assisted coil for 30–75 kW racks.'},
 {key:'chimney',label:'Vertical exhaust duct (chimney)',kind:'chimney',notes:'Ducts hot exhaust to a ceiling plenum — rack-level hot-aisle containment.'},
];

// ───────────────────────────── power chain
export type Topology='N'|'N+1'|'2N'|'2N+1';
export const TOPOLOGIES:Record<Topology,{label:string;uptimeTier:string;feeds:1|2;spare:number;multiplier:number;notes:string}>={
 'N':{label:'N — no redundancy',uptimeTier:'typical of Tier I',feeds:1,spare:0,multiplier:1,notes:'Exactly enough capacity; any failure or maintenance is an outage.'},
 'N+1':{label:'N+1 — one spare module',uptimeTier:'typical of Tier II/III',feeds:2,spare:1,multiplier:1,notes:'One spare UPS module/generator; one distribution path (or A/B from one source).'},
 '2N':{label:'2N — two independent systems',uptimeTier:'typical of Tier IV',feeds:2,spare:0,multiplier:2,notes:'Two complete A and B paths; either carries 100 % of the IT load. Each side is loaded ≤ 50 %.'},
 '2N+1':{label:'2N+1 — two systems, each with a spare',uptimeTier:'typical of Tier IV',feeds:2,spare:1,multiplier:2,notes:'2N with a spare module on each side; survives a failure during maintenance.'},
};
export type UtilityFeed={key:string;label:string;kV:number;mva:number;approx:true};
export const UTILITY_FEEDS:UtilityFeed[]=[
 {key:'mv-13.8',label:'Medium-voltage utility 13.8 kV (US)',kV:13.8,mva:10,approx:true},
 {key:'mv-11',label:'Medium-voltage utility 11 kV (EU/UK)',kV:11,mva:10,approx:true},
 {key:'mv-34.5',label:'Medium-voltage utility 34.5 kV (campus)',kV:34.5,mva:40,approx:true},
];
export type Transformer={key:string;label:string;kva:number;primaryKV:number;secondaryV:number;approx:true};
export const TRANSFORMERS:Transformer[]=[
 {key:'xfmr-2500',label:'Pad-mount transformer 2.5 MVA 13.8 kV → 480 V',kva:2500,primaryKV:13.8,secondaryV:480,approx:true},
 {key:'xfmr-3000',label:'Substation unit transformer 3 MVA 13.8 kV → 480 V',kva:3000,primaryKV:13.8,secondaryV:480,approx:true},
 {key:'xfmr-dry-300',label:'Dry-type PDU transformer 300 kVA 480 → 208/120 V',kva:300,primaryKV:.48,secondaryV:208,approx:true},
];
export type Switchgear={key:string;label:string;amps:number;volts:number;ats:boolean;approx:true};
export const SWITCHGEAR:Switchgear[]=[
 {key:'swgr-4000',label:'LV switchgear 4000 A 480 V (main-tie-main)',amps:4000,volts:480,ats:false,approx:true},
 {key:'ats-3000',label:'Automatic transfer switch 3000 A 480 V (open transition)',amps:3000,volts:480,ats:true,approx:true},
 {key:'sts-800',label:'Static transfer switch 800 A (sub-cycle A↔B)',amps:800,volts:480,ats:true,approx:true},
];
export type Generator={key:string;vendor:string;model:string;kW:number;fuel:'diesel'|'gas';tankL:number;/** Litres per hour at 100 % load. */burnLph:number;approx:true};
export const GENERATORS:Generator[]=[
 {key:'cat-3516c',vendor:'Caterpillar',model:'3516C 2.5 MW standby',kW:2500,fuel:'diesel',tankL:22700,burnLph:660,approx:true},
 {key:'cummins-qsk60',vendor:'Cummins',model:'QSK60 2.0 MW (C2000 D6)',kW:2000,fuel:'diesel',tankL:18000,burnLph:530,approx:true},
 {key:'mtu-20v4000',vendor:'Rolls-Royce mtu',model:'20V4000 DS3300 3.0 MW',kW:3000,fuel:'diesel',tankL:26000,burnLph:780,approx:true},
 {key:'kohler-kd1000',vendor:'Kohler',model:'KD1000 1.0 MW',kW:1000,fuel:'diesel',tankL:9500,burnLph:270,approx:true},
];
export type Ups={key:string;vendor:string;model:string;kind:'modular'|'static'|'rotary';kva:number;kW:number;moduleKva?:number;battery:'VRLA'|'Li-ion'|'flywheel';/** Runtime at full rated load, minutes. */runtimeMin:number;efficiency:number;approx:true};
export const UPS_UNITS:Ups[]=[
 {key:'apc-galaxy-vx-1500',vendor:'Schneider/APC',model:'Galaxy VX 1500 kVA',kind:'static',kva:1500,kW:1500,battery:'Li-ion',runtimeMin:7,efficiency:.97,approx:true},
 {key:'apc-galaxy-vm-500',vendor:'Schneider/APC',model:'Galaxy VM 500 kVA',kind:'static',kva:500,kW:500,battery:'VRLA',runtimeMin:10,efficiency:.96,approx:true},
 {key:'vertiv-liebert-exl-s1-1200',vendor:'Vertiv',model:'Liebert EXL S1 1200 kVA',kind:'static',kva:1200,kW:1200,battery:'VRLA',runtimeMin:5,efficiency:.97,approx:true},
 {key:'vertiv-trinergy-1600',vendor:'Vertiv',model:'Liebert Trinergy Cube 1600 kW (modular cores)',kind:'modular',kva:1600,kW:1600,moduleKva:400,battery:'Li-ion',runtimeMin:5,efficiency:.975,approx:true},
 {key:'eaton-93pm-500',vendor:'Eaton',model:'93PM 500 kW (50 kW modules)',kind:'modular',kva:500,kW:500,moduleKva:50,battery:'VRLA',runtimeMin:10,efficiency:.97,approx:true},
 {key:'eaton-9395xc-1100',vendor:'Eaton',model:'9395XC 1100 kVA',kind:'static',kva:1100,kW:1100,battery:'Li-ion',runtimeMin:6,efficiency:.97,approx:true},
 {key:'piller-uniblock-ub-v',vendor:'Piller',model:'UNIBLOCK UBT 2500 kVA rotary (flywheel)',kind:'rotary',kva:2500,kW:2250,battery:'flywheel',runtimeMin:.25,efficiency:.96,approx:true},
];
export type Distribution={key:string;label:string;kind:'pdu'|'rpp'|'busway';kva:number;volts:number;phases:3;circuits?:number;tapOffA?:number;approx:true};
export const DISTRIBUTION:Distribution[]=[
 {key:'pdu-300',label:'Floor PDU 300 kVA (480 → 208/120 V transformer + panels)',kind:'pdu',kva:300,volts:208,phases:3,circuits:168,approx:true},
 {key:'rpp-225',label:'Remote power panel 225 A (4 × 42 circuit)',kind:'rpp',kva:80,volts:208,phases:3,circuits:168,approx:true},
 {key:'busway-800',label:'Overhead busway 800 A 415/240 V (Starline / Vertiv PowerBar)',kind:'busway',kva:575,volts:415,phases:3,tapOffA:60,approx:true},
 {key:'busway-400',label:'Overhead busway 400 A 415/240 V',kind:'busway',kva:287,volts:415,phases:3,tapOffA:32,approx:true},
];
export type RackPdu={key:string;vendor:string;model:string;type:'basic'|'metered'|'switched'|'metered-outlet';phases:1|3;volts:number;amps:16|20|24|30|32|60;c13:number;c19:number;/** Continuous capacity, kW (80 % derated in NEC regions). */kW:number;approx?:boolean};
const pduKw=(phases:1|3,volts:number,amps:number,nec:boolean)=>Math.round((phases===3?Math.sqrt(3):1)*volts*amps*(nec?.8:1)/100)/10;
export const RACK_PDUS:Record<string,RackPdu>=Object.fromEntries(([
 {key:'apc-ap8941',vendor:'APC',model:'AP8941 Switched Rack PDU 2G, 0U, 208 V 3Φ 30 A',type:'switched',phases:3,volts:208,amps:30,c13:21,c19:3,kW:pduKw(3,208,30,true)},
 {key:'apc-ap8861',vendor:'APC',model:'AP8861 Metered-by-Outlet 0U 208 V 1Φ 30 A',type:'metered-outlet',phases:1,volts:208,amps:30,c13:21,c19:3,kW:pduKw(1,208,30,true)},
 {key:'apc-ap7541',vendor:'APC',model:'AP7541 Basic Rack PDU 0U 208 V 1Φ 30 A',type:'basic',phases:1,volts:208,amps:30,c13:20,c19:4,kW:pduKw(1,208,30,true)},
 {key:'raritan-px3-5902v',vendor:'Raritan',model:'PX3-5902V iPDU 415 V 3Φ 32 A',type:'switched',phases:3,volts:415,amps:32,c13:36,c19:6,kW:pduKw(3,415,32,false),approx:true},
 {key:'raritan-px3-16a',vendor:'Raritan',model:'PX3 metered 230 V 1Φ 16 A',type:'metered',phases:1,volts:230,amps:16,c13:20,c19:4,kW:pduKw(1,230,16,false),approx:true},
 {key:'servertech-pro3x-60',vendor:'Server Technology',model:'PRO3X 415 V 3Φ 60 A (HDOT Cx)',type:'switched',phases:3,volts:415,amps:60,c13:30,c19:12,kW:pduKw(3,415,60,true),approx:true},
 {key:'servertech-pro3x-32',vendor:'Server Technology',model:'PRO3X 415 V 3Φ 32 A',type:'switched',phases:3,volts:415,amps:32,c13:36,c19:6,kW:pduKw(3,415,32,false),approx:true},
] as RackPdu[]).map(p=>[p.key,p]));
export const RACK_PDU_KEYS=Object.keys(RACK_PDUS);

// ───────────────────────────── cooling
export type CoolingType='crah-raised-floor'|'crah-slab'|'in-row'|'rdhx'|'dlc'|'immersion';
export const COOLING_TYPES:Record<CoolingType,{label:string;maxRackKW:number;pue:[number,number];notes:string}>={
 'crah-raised-floor':{label:'CRAH + raised floor (perforated tiles)',maxRackKW:8,pue:[1.45,1.7],notes:'Classic underfloor supply; 25 % tiles ≈ 2–4 kW/tile, grates (56 %) up to ~8 kW.'},
 'crah-slab':{label:'Slab floor, overhead/wall supply + containment',maxRackKW:15,pue:[1.3,1.5],notes:'Fan walls flood the room; hot-aisle containment returns to the ceiling plenum.'},
 'in-row':{label:'In-row coolers',maxRackKW:25,pue:[1.25,1.45],notes:'Short air path; cooler between cabinets in a contained row.'},
 'rdhx':{label:'Rear-door heat exchangers',maxRackKW:50,pue:[1.15,1.35],notes:'Chilled-water coil on each rack door neutralises exhaust heat at the source.'},
 'dlc':{label:'Direct-to-chip liquid (CDU) + air for residual',maxRackKW:130,pue:[1.08,1.25],notes:'Cold plates on CPU/GPU take ~70–80 % of heat to water; residual on air.'},
 'immersion':{label:'Single-phase immersion tanks',maxRackKW:200,pue:[1.03,1.12],notes:'Servers submerged in dielectric fluid; no server fans.'},
};
/** Air-side cooling ladder, ascending maxRackKW. The DC guide and the 'beyond air cooling' issue build their density figures
    from COOLING_TYPES through this, so they can't drift from the thresholds the engine applies. */
export const AIR_COOLING_LADDER:[CoolingType,string][]=[['crah-raised-floor','raised-floor CRAH'],['crah-slab','containment on a slab floor'],['in-row','in-row coolers'],['rdhx','rear-door heat exchangers (RDHx)']];
/** Density ladder text: every air-side step above `aboveKW`, then direct-to-chip liquid beyond the top step. */
export function coolingLadder(aboveKW=0):string{const top=COOLING_TYPES[AIR_COOLING_LADDER[AIR_COOLING_LADDER.length-1][0]].maxRackKW;
 return [...AIR_COOLING_LADDER.filter(([k])=>COOLING_TYPES[k].maxRackKW>aboveKW).map(([k,n])=>`up to ~${COOLING_TYPES[k].maxRackKW} kW, ${n}`),`above ~${top} kW, direct-to-chip liquid (CDU)`].join('; ');}
export type CoolingUnit={key:string;vendor:string;model:string;kind:'crah'|'crac'|'in-row'|'rdhx'|'cdu'|'fan-wall'|'immersion';kW:number;cfm?:number;widthMm:number;depthMm:number;approx:true};
export const COOLING_UNITS:Record<string,CoolingUnit>=Object.fromEntries(([
 {key:'liebert-pex4-100',vendor:'Vertiv',model:'Liebert PEX4 CRAH 100 kW',kind:'crah',kW:100,cfm:15000,widthMm:2550,depthMm:900},
 {key:'liebert-dse-125',vendor:'Vertiv',model:'Liebert DSE 125 kW pumped-refrigerant CRAC',kind:'crac',kW:125,cfm:17000,widthMm:2550,depthMm:900},
 {key:'stulz-cybercool-200',vendor:'Stulz',model:'CyberAir 3PRO CW 200 kW CRAH',kind:'crah',kW:200,cfm:28000,widthMm:3400,depthMm:900},
 {key:'apc-inrow-acrd',vendor:'Schneider/APC',model:'InRow RD ACRD301 (300 mm)',kind:'in-row',kW:35,cfm:2900,widthMm:300,depthMm:1070},
 {key:'liebert-crv-40',vendor:'Vertiv',model:'Liebert CRV 600 mm in-row 40 kW',kind:'in-row',kW:40,cfm:4400,widthMm:600,depthMm:1100},
 {key:'coldlogik-cl23',vendor:'USystems',model:'ColdLogik CL23 rear door',kind:'rdhx',kW:50,widthMm:600,depthMm:200},
 {key:'motivair-chilleddoor',vendor:'Motivair',model:'ChilledDoor 75 kW',kind:'rdhx',kW:75,widthMm:600,depthMm:250},
 {key:'vertiv-xdu-1350',vendor:'Vertiv',model:'Liebert XDU1350 CDU 1.35 MW',kind:'cdu',kW:1350,widthMm:1200,depthMm:1200},
 {key:'coolit-chx750',vendor:'CoolIT',model:'CHx750 row CDU 750 kW',kind:'cdu',kW:750,widthMm:600,depthMm:1200},
 {key:'fanwall-400',vendor:'Generic',model:'Fan wall / air handler 400 kW',kind:'fan-wall',kW:400,cfm:60000,widthMm:6000,depthMm:1500},
 {key:'grc-iceraq',vendor:'GRC',model:'ICEraQ immersion tank 42U 200 kW',kind:'immersion',kW:200,widthMm:1100,depthMm:2400},
] as CoolingUnit[]).map(u=>[u.key,{...u,approx:true as const}]));
export const COOLING_UNIT_KEYS=Object.keys(COOLING_UNITS);
export type Chiller={key:string;label:string;tons:number;kW:number;kind:'air-cooled'|'water-cooled';cop:number;approx:true};
export const CHILLERS:Chiller[]=[
 {key:'trane-cvhf-1000',label:'Trane CenTraVac CVHF 1000 t water-cooled centrifugal',tons:1000,kW:3517,kind:'water-cooled',cop:6.5,approx:true},
 {key:'carrier-30xv-500',label:'Carrier AquaForce 30XV 500 t air-cooled screw',tons:500,kW:1758,kind:'air-cooled',cop:3.2,approx:true},
 {key:'york-yza-1000',label:'York YZ magnetic-bearing centrifugal 1000 t',tons:1000,kW:3517,kind:'water-cooled',cop:7,approx:true},
];
export const COOLING_TOWERS=[{key:'bac-s3000e',label:'BAC Series 3000 cooling tower cell ~1,000 t',tons:1000,approx:true as const},{key:'evapco-at',label:'Evapco AT induced-draft cell ~750 t',tons:750,approx:true as const}];
export const ECONOMISERS=[{key:'none',label:'None (mechanical cooling all year)',freeHoursPct:0},{key:'waterside',label:'Water-side economiser (plate HX)',freeHoursPct:45},{key:'airside',label:'Direct air-side economiser',freeHoursPct:70},{key:'indirect-evap',label:'Indirect evaporative (KyotoCooling / Munters)',freeHoursPct:80}] as const;
export type EconomiserKind=typeof ECONOMISERS[number]['key'];
/** ASHRAE TC9.9 (2021) thermal envelopes: recommended 18–27 °C for all classes; allowable varies. */
export const ASHRAE={recommended:{minC:18,maxC:27,dewMinC:-9,dewMaxC:15,rhMaxPct:70},
 classes:{A1:{minC:15,maxC:32},A2:{minC:10,maxC:35},A3:{minC:5,maxC:40},A4:{minC:5,maxC:45},H1:{minC:15,maxC:25}}} as const;
export const PERF_TILES=[{key:'tile-25',label:'Perforated tile 25 % open',openPct:25,kWPerTile:3},{key:'tile-56',label:'Grate tile 56 % open',openPct:56,kWPerTile:7},{key:'tile-dir',label:'Directional damper grate 68 %',openPct:68,kWPerTile:9}] as const;
/** Typical airflow need for IT equipment at ΔT ≈ 11–14 K (CFM per kW). */
export const CFM_PER_KW:[number,number]=[125,160];
export const TILE_MM=600;
export const KW_PER_TON=3.517;

// ───────────────────────────── structured cabling
export type FibreType='OS2'|'OM3'|'OM4'|'OM5';
export const FIBRES:Record<FibreType,{label:string;mode:'single'|'multi';core:string;jacket:string;dbPerKm:number;wavelengthNm:number[]}>={
 OS2:{label:'OS2 single-mode 9/125',mode:'single',core:'9 µm',jacket:'#e7c000',dbPerKm:.4,wavelengthNm:[1310,1550]},
 OM3:{label:'OM3 laser-optimised multimode 50/125',mode:'multi',core:'50 µm',jacket:'#22b8cf',dbPerKm:3,wavelengthNm:[850]},
 OM4:{label:'OM4 laser-optimised multimode 50/125',mode:'multi',core:'50 µm',jacket:'#22b8cf',dbPerKm:3,wavelengthNm:[850]},
 OM5:{label:'OM5 wideband multimode 50/125 (SWDM)',mode:'multi',core:'50 µm',jacket:'#84cc16',dbPerKm:3,wavelengthNm:[850,880,910,940]},
};
export type Connector='LC'|'SC'|'MPO-8'|'MPO-12'|'MPO-16'|'MPO-24'|'SN'|'CS'|'RJ45';
export const CONNECTORS:Record<Connector,{label:string;fibres:number;lossDb:[number,number];notes:string}>={
 LC:{label:'LC duplex',fibres:2,lossDb:[.1,.3],notes:'Small-form duplex; standard for SFP/QSFP duplex optics.'},
 SC:{label:'SC',fibres:2,lossDb:[.2,.3],notes:'Legacy push-pull; carrier demarcs and GPON.'},
 'MPO-8':{label:'MPO-8 (base-8)',fibres:8,lossDb:[.2,.75],notes:'Base-8 for 4-lane parallel optics (SR4/DR4); all fibres used.'},
 'MPO-12':{label:'MPO-12 (base-12)',fibres:12,lossDb:[.2,.75],notes:'12-fibre MTP/MPO; SR4/DR4 use 8 of 12.'},
 'MPO-16':{label:'MPO-16',fibres:16,lossDb:[.25,.75],notes:'Two rows of 8; 400G SR8 / 800G DR8.'},
 'MPO-24':{label:'MPO-24',fibres:24,lossDb:[.25,.75],notes:'2 × 12 rows; 100G SR10 legacy, dense trunks.'},
 SN:{label:'SN (Senko) very-small form factor',fibres:2,lossDb:[.15,.35],notes:'VSFF duplex; breakout of 400G/800G DR4/DR8 inside QSFP-DD/OSFP.'},
 CS:{label:'CS (Senko) duplex',fibres:2,lossDb:[.15,.35],notes:'VSFF duplex for 2 × FR4 in one QSFP-DD.'},
 RJ45:{label:'RJ-45 8P8C',fibres:0,lossDb:[0,0],notes:'Twisted-pair copper.'},
};
export const SPLICE_LOSS_DB=.1;
export const LOSS_DEFAULTS={connectorDb:.5,mpoConnectorDb:.75,spliceDb:SPLICE_LOSS_DB,cassetteDb:.35} as const;
export type PolarityMethod='A'|'B'|'C';
export const POLARITY:Record<PolarityMethod,{label:string;trunk:string;patch:string;notes:string}>={
 A:{label:'Method A (straight-through)',trunk:'Type A key-up/key-down, 1→1',patch:'A-to-B on one end, A-to-A on the other',notes:'Simple trunks; needs one crossover patch cord.'},
 B:{label:'Method B (inverted)',trunk:'Type B key-up/key-up, 1→12',patch:'A-to-B both ends',notes:'Most common for parallel optics (SR4/DR4) — direct MPO-MPO works.'},
 C:{label:'Method C (pair-flipped)',trunk:'Type C pairs flipped (1→2,2→1)',patch:'A-to-B both ends',notes:'Duplex-only; not suited to parallel optics.'},
};
export type Speed=1|10|25|40|50|100|200|400|800|1600;
export type ReachRow={standard:string;speed:Speed;fibre:FibreType;connector:Connector;reachM:number;fibresUsed:number};
/** IEEE 802.3 reach per fibre type (OM3/OM4/OM5 values are the standards' engineered link lengths). */
export const FIBRE_REACH:ReachRow[]=[
 {standard:'1000BASE-SX',speed:1,fibre:'OM3',connector:'LC',reachM:550,fibresUsed:2},{standard:'1000BASE-SX',speed:1,fibre:'OM4',connector:'LC',reachM:550,fibresUsed:2},
 {standard:'1000BASE-LX',speed:1,fibre:'OS2',connector:'LC',reachM:10000,fibresUsed:2},
 {standard:'10GBASE-SR',speed:10,fibre:'OM3',connector:'LC',reachM:300,fibresUsed:2},{standard:'10GBASE-SR',speed:10,fibre:'OM4',connector:'LC',reachM:400,fibresUsed:2},{standard:'10GBASE-SR',speed:10,fibre:'OM5',connector:'LC',reachM:400,fibresUsed:2},
 {standard:'10GBASE-LR',speed:10,fibre:'OS2',connector:'LC',reachM:10000,fibresUsed:2},{standard:'10GBASE-ER',speed:10,fibre:'OS2',connector:'LC',reachM:40000,fibresUsed:2},{standard:'10GBASE-ZR',speed:10,fibre:'OS2',connector:'LC',reachM:80000,fibresUsed:2},
 {standard:'25GBASE-SR',speed:25,fibre:'OM3',connector:'LC',reachM:70,fibresUsed:2},{standard:'25GBASE-SR',speed:25,fibre:'OM4',connector:'LC',reachM:100,fibresUsed:2},{standard:'25GBASE-SR',speed:25,fibre:'OM5',connector:'LC',reachM:100,fibresUsed:2},
 {standard:'25GBASE-LR',speed:25,fibre:'OS2',connector:'LC',reachM:10000,fibresUsed:2},
 {standard:'40GBASE-SR4',speed:40,fibre:'OM3',connector:'MPO-12',reachM:100,fibresUsed:8},{standard:'40GBASE-SR4',speed:40,fibre:'OM4',connector:'MPO-12',reachM:150,fibresUsed:8},
 {standard:'40GBASE-LR4',speed:40,fibre:'OS2',connector:'LC',reachM:10000,fibresUsed:2},
 {standard:'100GBASE-SR4',speed:100,fibre:'OM3',connector:'MPO-12',reachM:70,fibresUsed:8},{standard:'100GBASE-SR4',speed:100,fibre:'OM4',connector:'MPO-12',reachM:100,fibresUsed:8},{standard:'100GBASE-SR4',speed:100,fibre:'OM5',connector:'MPO-12',reachM:100,fibresUsed:8},
 {standard:'100G-SWDM4',speed:100,fibre:'OM5',connector:'LC',reachM:150,fibresUsed:2},{standard:'100G-BiDi (SR1.2)',speed:100,fibre:'OM4',connector:'LC',reachM:100,fibresUsed:2},
 {standard:'100G-CWDM4',speed:100,fibre:'OS2',connector:'LC',reachM:2000,fibresUsed:2},{standard:'100G-CWDM4-OCP',speed:100,fibre:'OS2',connector:'LC',reachM:500,fibresUsed:2},{standard:'100GBASE-DR',speed:100,fibre:'OS2',connector:'LC',reachM:500,fibresUsed:2},
 {standard:'100G-PSM4',speed:100,fibre:'OS2',connector:'MPO-12',reachM:500,fibresUsed:8},{standard:'100GBASE-LR4',speed:100,fibre:'OS2',connector:'LC',reachM:10000,fibresUsed:2},{standard:'100GBASE-ER4',speed:100,fibre:'OS2',connector:'LC',reachM:40000,fibresUsed:2},
 {standard:'200GBASE-SR4',speed:200,fibre:'OM4',connector:'MPO-12',reachM:100,fibresUsed:8},{standard:'200GBASE-FR4',speed:200,fibre:'OS2',connector:'LC',reachM:2000,fibresUsed:2},
 {standard:'400GBASE-SR8',speed:400,fibre:'OM3',connector:'MPO-16',reachM:70,fibresUsed:16},{standard:'400GBASE-SR8',speed:400,fibre:'OM4',connector:'MPO-16',reachM:100,fibresUsed:16},
 {standard:'400GBASE-SR4.2 (BiDi)',speed:400,fibre:'OM4',connector:'MPO-12',reachM:100,fibresUsed:8},{standard:'400GBASE-SR4.2 (BiDi)',speed:400,fibre:'OM5',connector:'MPO-12',reachM:150,fibresUsed:8},
 {standard:'400GBASE-DR4',speed:400,fibre:'OS2',connector:'MPO-12',reachM:500,fibresUsed:8},{standard:'400GBASE-FR4',speed:400,fibre:'OS2',connector:'LC',reachM:2000,fibresUsed:2},{standard:'400GBASE-LR4-10',speed:400,fibre:'OS2',connector:'LC',reachM:10000,fibresUsed:2},
 {standard:'400ZR',speed:400,fibre:'OS2',connector:'LC',reachM:120000,fibresUsed:2},
 {standard:'800G-DR8',speed:800,fibre:'OS2',connector:'MPO-16',reachM:500,fibresUsed:16},{standard:'800G-2xFR4',speed:800,fibre:'OS2',connector:'LC',reachM:2000,fibresUsed:4},{standard:'800G-2xSR4',speed:800,fibre:'OM3',connector:'MPO-12',reachM:60,fibresUsed:16},{standard:'800G-2xSR4',speed:800,fibre:'OM4',connector:'MPO-12',reachM:100,fibresUsed:16},{standard:'800G-2xSR4',speed:800,fibre:'OM5',connector:'MPO-12',reachM:100,fibresUsed:16},
 {standard:'800G-2xVR4',speed:800,fibre:'OM3',connector:'MPO-12',reachM:30,fibresUsed:16},{standard:'800G-2xVR4',speed:800,fibre:'OM4',connector:'MPO-12',reachM:50,fibresUsed:16},{standard:'800G-2xVR4',speed:800,fibre:'OM5',connector:'MPO-12',reachM:50,fibresUsed:16},
 {standard:'800G-SR8',speed:800,fibre:'OM4',connector:'MPO-16',reachM:100,fibresUsed:16},
 {standard:'800G-VR8',speed:800,fibre:'OM3',connector:'MPO-16',reachM:30,fibresUsed:16},{standard:'800G-VR8',speed:800,fibre:'OM4',connector:'MPO-16',reachM:50,fibresUsed:16},
];
export function reachFor(standard:string,fibre:FibreType):number|undefined{return FIBRE_REACH.find(r=>r.standard===standard&&r.fibre===fibre)?.reachM;}
export type CopperMedia={key:string;label:string;maxGbps:number;reachM:number;connector:'RJ45'|'twinax'|'aoc';notes:string};
export const COPPER:CopperMedia[]=[
 {key:'cat6',label:'Cat6 U/UTP',maxGbps:10,reachM:55,connector:'RJ45',notes:'10GBASE-T to 55 m; 1G to 100 m.'},
 {key:'cat6a',label:'Cat6A F/UTP',maxGbps:10,reachM:100,connector:'RJ45',notes:'10GBASE-T to 100 m (90 m permanent link + cords).'},
 {key:'cat8',label:'Cat8.1/8.2 S/FTP',maxGbps:40,reachM:CAT8_REACH_M,connector:'RJ45',notes:`25/40GBASE-T to ${CAT8_REACH_M} m (switch-to-server in row).`},
 {key:'dac-sfp28',label:'SFP28 passive DAC',maxGbps:25,reachM:5,connector:'twinax',notes:'25G-CR: 3 m CA-N (no FEC) / 5 m with RS-FEC.'},
 /* DAC / AOC reach is the link engine's (optics.ts QSFP_OPTICS.reachM): one table (contradiction sweep optics-cabling-1/-4) */
 {key:'dac-qsfp28',label:'QSFP28 passive DAC',maxGbps:100,reachM:QSFP_OPTICS.DAC100.reachM,connector:'twinax',notes:`100GBASE-CR4 to ${QSFP_OPTICS.DAC100.reachM} m; in-rack.`},
 {key:'dac-qsfp-dd',label:'QSFP-DD 400G passive DAC',maxGbps:400,reachM:QSFP_OPTICS.DAC400.reachM,connector:'twinax',notes:`400GBASE-CR8: ~2–${QSFP_OPTICS.DAC400.reachM} m at 50G PAM4 lanes.`},
 {key:'aec-400',label:'400G active electrical cable (AEC)',maxGbps:400,reachM:7,connector:'twinax',notes:'Retimed copper to ~7 m (adjacent racks).'},
 {key:'aoc-100',label:'QSFP28 100G AOC',maxGbps:100,reachM:QSFP_OPTICS.AOC100.reachM,connector:'aoc',notes:`Active optical, 1–${QSFP_OPTICS.AOC100.reachM} m (fixed-length SKUs).`},
 {key:'aoc-400',label:'QSFP-DD 400G AOC',maxGbps:400,reachM:QSFP_OPTICS.AOC400.reachM,connector:'aoc',notes:`Active optical breakout, 1–${QSFP_OPTICS.AOC400.reachM} m.`},
];
export type Trunk={key:string;label:string;connector:Connector;fibreCount:12|24|48|72|96|144|288;fibre:FibreType;approx?:boolean};
export const TRUNKS:Trunk[]=(['OS2','OM4'] as FibreType[]).flatMap(f=>([
 ['mpo12',12,'MPO-12'],['mpo24',24,'MPO-24'],['mpo12x4',48,'MPO-12'],['mpo12x12',144,'MPO-12'],['mpo12x24',288,'MPO-12'],
] as [string,Trunk['fibreCount'],Connector][]).map(([k,n,c])=>({key:`${k}-${f.toLowerCase()}`,label:`${f} ${n}-fibre ${n>24?`trunk (${n/12} × MPO-12 legs)`:`${c} trunk`}`,connector:c,fibreCount:n,fibre:f})));
export type Cassette={key:string;label:string;rear:Connector;front:Connector;ports:number;fibre:FibreType;lossDb:number};
export const CASSETTES:Cassette[]=(['OS2','OM4'] as FibreType[]).flatMap(f=>[
 {key:`mpo12-lc6-${f.toLowerCase()}`,label:`MPO-12 → 6 × LC duplex cassette (${f}, Method B)`,rear:'MPO-12' as Connector,front:'LC' as Connector,ports:6,fibre:f,lossDb:.35},
 {key:`mpo24-lc12-${f.toLowerCase()}`,label:`MPO-24 → 12 × LC duplex cassette (${f})`,rear:'MPO-24' as Connector,front:'LC' as Connector,ports:12,fibre:f,lossDb:.35},
 {key:`mpo16-sn8-${f.toLowerCase()}`,label:`MPO-16 → 8 × SN duplex cassette (${f}, VSFF)`,rear:'MPO-16' as Connector,front:'SN' as Connector,ports:8,fibre:f,lossDb:.4},
 {key:`mpo12-pass-${f.toLowerCase()}`,label:`MPO-12 pass-through adapter panel (${f}, parallel optics)`,rear:'MPO-12' as Connector,front:'MPO-12' as Connector,ports:6,fibre:f,lossDb:0},
]);
export type FibreEnclosure={key:string;label:string;u:1|2|4;cassetteSlots:number;maxLcPorts:number;notes:string};
export const FIBRE_ENCLOSURES:FibreEnclosure[]=[
 {key:'enc-1u',label:'1U sliding fibre enclosure (4 cassettes)',u:1,cassetteSlots:4,maxLcPorts:48,notes:'e.g. Corning EDGE / CommScope FACT 1U; 96 fibres.'},
 {key:'enc-1u-hd',label:'1U ultra-high-density VSFF (SN) enclosure',u:1,cassetteSlots:4,maxLcPorts:72,notes:'SN/MDC front: 144 fibres in 1U.'},
 {key:'enc-2u',label:'2U fibre enclosure (8 cassettes)',u:2,cassetteSlots:8,maxLcPorts:96,notes:'192 fibres.'},
 {key:'enc-4u',label:'4U fibre enclosure (12 cassettes) — MDA/MMR',u:4,cassetteSlots:12,maxLcPorts:144,notes:'288 fibres; main distribution / meet-me room.'},
];
export type TrayKind='ladder'|'fibre-raceway'|'basket'|'underfloor'|'busway';
export const TRAYS:Record<TrayKind,{label:string;color:string;widthsMm:number[];depthMm:number;notes:string}>={
 ladder:{label:'Overhead ladder rack (copper / power whips)',color:'#7a8794',widthsMm:[300,450,600],depthMm:100,notes:'Steel ladder above cabinets; copper and trunk bundles.'},
 'fibre-raceway':{label:'Fibre raceway (yellow, e.g. Panduit FiberRunner)',color:'#e8b400',widthsMm:[100,150,300,600],depthMm:100,notes:'Enclosed plastic duct with bend-radius fittings; fibre only.'},
 basket:{label:'Wire basket tray (e.g. Cablofil)',color:'#94a3b8',widthsMm:[150,300,450],depthMm:54,notes:'Light mesh tray for copper and patching.'},
 underfloor:{label:'Under-floor tray (raised-floor plenum)',color:'#64748b',widthsMm:[300,450,600],depthMm:100,notes:'Below tiles: keep it out of the main airflow path.'},
 busway:{label:'Overhead busway with tap-off boxes',color:'#d0473b',widthsMm:[150],depthMm:150,notes:'Power, not cable: listed so trays can be drawn on the power layer.'},
};
/** TIA-569 / NEC guidance: plan trays to ≤ 50 % fill (40 % for new pathways leaves growth). */
export const TRAY_FILL_MAX_PCT=50;
/** Raised-floor airflow tiles (600 × 600 mm) at a typical 0.05 in. w.c. (12.5 Pa) under-floor static pressure (approx,
    vendor airflow curves, e.g. Tate / ASM): a 25 % perforated tile passes ≈ 500 CFM, a 56 % open grate ≈ 1,500 CFM. */
export const TILE_AIRFLOW={25:{label:'25 % perforated tile',cfm:500,approx:true},56:{label:'56 % open grate',cfm:1500,approx:true}} as const;
export type PerfOpenPct=keyof typeof TILE_AIRFLOW;
/** Cable outside diameters (mm) for fill estimation. */
export const CABLE_OD_MM:Record<string,number>={'LC-duplex':2*1.6,'MPO-12':3.0,'MPO-24':3.8,'trunk-48':6.5,'trunk-144':10.5,'trunk-288':14.5,cat6:6.1,cat6a:7.5,dac:5.5};

// ───────────────────────────── optics (aligned with src/hardware.ts + src/optics.ts names)
export type FormFactor='SFP'|'SFP+'|'SFP28'|'QSFP+'|'QSFP28'|'QSFP56'|'QSFP-DD'|'OSFP'|'OSFP1600';
export type OpticSpec={key:string;/** fibre loss the rated reach is given for, when it is not the usual one */fibreDbPerKm?:number;/** Key in src/hardware.ts transceivers / src/optics.ts QSFP_OPTICS when the simulator already models it. */simKey?:string;
 formFactor:FormFactor;speed:Speed;standard:string;reach:string;fibre:FibreType|'copper';connector:Connector|'twinax';reachM:number;wavelengthNm:number;powerW:number;
 /** Optical power budget (dB): minimum Tx OMA/avg minus Rx sensitivity, per the standard's link budget. */budgetDb:number;notes?:string;approx?:boolean};
const O=(key:string,formFactor:FormFactor,speed:Speed,standard:string,fibre:OpticSpec['fibre'],connector:OpticSpec['connector'],reachM:number,wavelengthNm:number,powerW:number,budgetDb:number,extra:Partial<OpticSpec>={}):OpticSpec=>({key,formFactor,speed,standard,reach:standard.split(/[-\s]/).pop()!,fibre,connector,reachM,wavelengthNm,powerW,budgetDb,...extra});
export const OPTICS:Record<string,OpticSpec>=Object.fromEntries([
 O('sfp-1g-sx','SFP',1,'1000BASE-SX','OM4','LC',550,850,1,7.5),
 O('sfp-1g-lx','SFP',1,'1000BASE-LX','OS2','LC',10000,1310,1,10.5,{simKey:'LX'}),
 O('sfp-10g-sr','SFP+',10,'10GBASE-SR','OM4','LC',400,850,1,2.9,{notes:'300 m OM3 / 400 m OM4.'}),
 O('sfp-10g-lr','SFP+',10,'10GBASE-LR','OS2','LC',10000,1310,1,6.2),
 O('sfp-10g-er','SFP+',10,'10GBASE-ER','OS2','LC',40000,1550,1.5,15,{simKey:'ER'}),
 O('sfp-10g-zr','SFP+',10,'10GBASE-ZR','OS2','LC',80000,1550,1.5,24,{simKey:'ZR',approx:true}),
 O('sfp-10g-bidi','SFP+',10,'10GBASE-BX (BiDi)','OS2','LC',10000,1270,1,6.2,{approx:true,notes:'Single fibre, 1270/1330 nm pair.'}),
 O('sfp28-25g-sr','SFP28',25,'25GBASE-SR','OM4','LC',100,850,1,2.0,{simKey:'SR',notes:'70 m OM3 / 100 m OM4. Simulator "SR" on 25G-capable SFP28 slots.'}),
 O('sfp28-25g-lr','SFP28',25,'25GBASE-LR','OS2','LC',10000,1310,1.2,6.3,{simKey:'LR',notes:'Simulator "LR".'}),
 O('sfp28-25g-dac','SFP28',25,'25GBASE-CR','copper','twinax',5,0,.1,0,{simKey:'DAC'}),
 O('qsfp-40g-sr4','QSFP+',40,'40GBASE-SR4','OM4','MPO-12',150,850,1.5,1.9),
 O('qsfp-40g-lr4','QSFP+',40,'40GBASE-LR4','OS2','LC',10000,1310,3.5,6.7),
 O('qsfp28-100g-sr4','QSFP28',100,'100GBASE-SR4','OM4','MPO-12',100,850,2.5,1.9,{simKey:'SR4'}),
 O('qsfp28-100g-cwdm4-ocp','QSFP28',100,'100G-CWDM4-OCP','OS2','LC',500,1311,3.5,4.0,{simKey:'CWDM4',notes:'OCP 100G-CWDM4 (relaxed, 500 m) — the simulator "CWDM4" optic.'}),
 O('qsfp28-100g-cwdm4','QSFP28',100,'100G-CWDM4','OS2','LC',2000,1311,3.5,5.0,{simKey:'CWDM4-2K',notes:'CWDM4 MSA, 2 km.'}),
 O('qsfp28-100g-psm4','QSFP28',100,'100G-PSM4','OS2','MPO-12',500,1310,3.5,3.3,{simKey:'PSM4'}),
 O('qsfp28-100g-dr','QSFP28',100,'100GBASE-DR','OS2','LC',500,1311,3.5,3.0,{simKey:'DR1'}),
 O('qsfp28-100g-fr','QSFP28',100,'100GBASE-FR1','OS2','LC',2000,1311,3.5,4.0,{simKey:'FR1'}),
 O('qsfp28-100g-lr4','QSFP28',100,'100GBASE-LR4','OS2','LC',10000,1310,4.5,6.3,{simKey:'LR4'}),
 O('qsfp28-100g-er4','QSFP28',100,'100GBASE-ER4','OS2','LC',40000,1310,5.5,18,{approx:true}),
 O('qsfp28-100g-er4-lite','QSFP28',100,'100G-ER4-Lite','OS2','LC',40000,1310,4.5,17.1,{simKey:'ER4L',approx:true,notes:'30 km without FEC / 40 km with KR4 FEC.'}),
 O('qsfp28-100g-zr4','QSFP28',100,'100G-ZR4','OS2','LC',80000,1310,5.5,29,{simKey:'ZR4',fibreDbPerKm:.35,approx:true,notes:'80 km is an engineered link: 0.35 dB/km fiber and 1 dB of connectors (Cisco Q100-ZR4-S-EA). SOA-amplified receiver, no IEEE PMD.'}),
 O('qsfp-40g-bidi','QSFP+',40,'40G-SR-BD (BiDi)','OM4','LC',150,850,3.5,2.0,{simKey:'BIDI40',approx:true,notes:'100 m OM3 / 150 m OM4 over duplex LC.'}),
 O('sfp-1g-t','SFP',1,'1000BASE-T','copper','twinax' as never,100,0,1.1,0,{simKey:'T1G',notes:'Copper SFP, RJ-45, 100 m Cat5e/6.'}),
 O('sfpp-10g-t','SFP+',10,'10GBASE-T','copper','twinax' as never,30,0,2.5,0,{simKey:'T10G',approx:true,notes:'Copper SFP+, RJ-45, 30 m Cat6A; ~2.5 W, runs hot.'}),
 O('sfp28-25g-bx-u','SFP28',25,'25GBASE-BR10-U','OS2','LC',10000,1270,1.3,5.6,{simKey:'BX25-U',approx:true,notes:'Single-fibre BiDi; pairs with BX-D.'}),
 O('sfp28-25g-bx-d','SFP28',25,'25GBASE-BR10-D','OS2','LC',10000,1330,1.3,5.6,{simKey:'BX25-D',approx:true}),
 O('sfp-10g-cwdm','SFP+',10,'10G CWDM','OS2','LC',40000,1471,1.5,15,{simKey:'CWDM10',approx:true}),
 O('sfp28-25g-cwdm','SFP28',25,'25G CWDM','OS2','LC',10000,1311,1.8,10,{simKey:'CWDM25',approx:true}),
 O('sfp-10g-dwdm-t','SFP+',10,'10G tunable DWDM','OS2','LC',80000,1550,1.8,22,{simKey:'DWDM10T',approx:true}),
 O('sfp28-25g-dwdm-t','SFP28',25,'25G tunable DWDM','OS2','LC',40000,1550,2.5,12,{simKey:'DWDM25T',approx:true}),
 O('qsfp-40g-sr4-sim','QSFP+',40,'40GBASE-SR4','OM4','MPO-12',150,850,1.5,1.9,{simKey:'SR4-40'}),
 O('qsfp-40g-lr4-sim','QSFP+',40,'40GBASE-LR4','OS2','LC',10000,1310,3.5,6.7,{simKey:'LR4-40'}),
 O('qsfp-40g-dac','QSFP+',40,'40GBASE-CR4','copper','twinax',QSFP_OPTICS.DAC40.reachM,0,.1,0,{simKey:'DAC40'}),
 O('qsfp28-100g-lr1','QSFP28',100,'100GBASE-LR1','OS2','LC',10000,1311,4,6.3,{simKey:'LR1',approx:true}),
 O('qsfpdd-400g-zrp','QSFP-DD',400,'OpenZR+','OS2','LC',120000,1550,22,20,{simKey:'ZRP-400',approx:true,notes:'Coherent; multi-span amplified reach over 1000 km.'}),
 O('qsfp28-100g-sr4-bo','QSFP28',100,'100GBASE-SR4 (4 × 25G breakout)','OM4','MPO-12',100,850,2.5,1.9,{simKey:'SR4-BO'}),
 O('qsfpdd-400g-dr4-bo','QSFP-DD',400,'400GBASE-DR4 (4 × 100G breakout)','OS2','MPO-12',500,1311,10,3.0,{simKey:'DR4-BO'}),
 O('qsfpdd-400g-aec','QSFP-DD',400,'400G AEC','copper','twinax',7,0,10,0,{simKey:'AEC400',approx:true}),
 O('osfp-800g-aec','OSFP',800,'800G AEC','copper','twinax',7,0,12,0,{simKey:'AEC800',approx:true}),
 O('qsfpdd-400g-aoc','QSFP-DD',400,'400G AOC','OM4','twinax',QSFP_OPTICS.AOC400.reachM,850,8,0,{simKey:'AOC400',approx:true}),
 O('sfp-gpon-olt-bplus','SFP',1,'GPON OLT class B+','OS2','SC' as never,20000,1490,1.2,28,{simKey:'GPON-OLT',notes:'ITU-T G.984.2: 2.488G down / 1.244G up, 20 km, 28 dB budget.'}),
 O('sfp-gpon-ont-bplus','SFP',1,'GPON ONT class B+','OS2','SC' as never,20000,1310,1,28,{simKey:'GPON-ONT',notes:'ONT/ONU optic (built into the ONT or an SFP stick).'}),
 O('sfpp-xgspon-olt-n1','SFP+',10,'XGS-PON Micro-OLT class N1','OS2','SC' as never,20000,1577,2.4,29,{simKey:'XGSPON-OLT',notes:'ITU-T G.9807.1: 10G symmetrical XGS-PON Micro-OLT SFP+, Tx 1577 nm / Rx 1270 nm, 29 dB budget.'}),
 O('sfpp-xgspon-onu-n1','SFP+',10,'XGS-PON ONU class N1','OS2','SC' as never,20000,1270,1.5,29,{simKey:'XGSPON-ONU',notes:'ITU-T G.9807.1: 10G symmetrical XGS-PON ONU optic, Tx 1270 nm / Rx 1577 nm.'}),
 O('sfp-1g-zx','SFP',1,'1000BASE-ZX','OS2','LC',70000,1550,1.5,24,{simKey:'ZX',approx:true,notes:'Industry ZX; not an IEEE PMD.'}),
 O('qsfp28-100g-bidi','QSFP28',100,'100G-SR1.2 BiDi','OM4','LC',100,850,3.5,1.9,{simKey:'BIDI100',approx:true}),
 O('qsfp28-100g-swdm4','QSFP28',100,'100G-SWDM4','OM5','LC',150,850,3.5,1.9,{approx:true}),
 O('qsfp28-100g-dac','QSFP28',100,'100GBASE-CR4','copper','twinax',QSFP_OPTICS.DAC100.reachM,0,.1,0,{simKey:'DAC100'}),
 O('qsfp28-100g-aoc','QSFP28',100,'100G AOC','OM4','twinax',QSFP_OPTICS.AOC100.reachM,850,2.5,0,{simKey:'AOC100',notes:'Integrated fibre; no field connectors.'}),
 O('qsfp56-200g-fr4','QSFP56',200,'200GBASE-FR4','OS2','LC',2000,1311,6,4.0,{simKey:'FR4-200'}),
 O('qsfp56-200g-sr4','QSFP56',200,'200GBASE-SR4','OM4','MPO-12',100,850,5,1.9,{simKey:'SR4-200'}),
 O('qsfp56-200g-dac','QSFP56',200,'200GBASE-CR4','copper','twinax',QSFP_OPTICS.DAC200.reachM,0,.2,0,{simKey:'DAC200'}),
 O('qsfpdd-400g-sr8','QSFP-DD',400,'400GBASE-SR8','OM4','MPO-16',100,850,10,1.9,{simKey:'SR8-400'}),
 O('qsfpdd-400g-dr4','QSFP-DD',400,'400GBASE-DR4','OS2','MPO-12',500,1311,10,3.0,{simKey:'DR4-400'}),
 O('qsfpdd-400g-fr4','QSFP-DD',400,'400GBASE-FR4','OS2','LC',2000,1311,12,4.0,{simKey:'FR4-400'}),
 O('qsfpdd-400g-lr4','QSFP-DD',400,'400GBASE-LR4-10','OS2','LC',10000,1311,12,6.3,{simKey:'LR4-400'}),
 O('qsfpdd-400g-zr','QSFP-DD',400,'400ZR (coherent DWDM)','OS2','LC',120000,1550,20,11,{simKey:'ZR-400',approx:true,notes:'11 dB without amplifiers; 80 to 120 km is for an amplified DWDM line (OIF 400ZR).'}),
 O('qsfpdd-400g-dac','QSFP-DD',400,'400GBASE-CR8','copper','twinax',QSFP_OPTICS.DAC400.reachM,0,.2,0,{simKey:'DAC400'}),
 O('osfp-400g-dr4','OSFP',400,'400GBASE-DR4','OS2','MPO-12',500,1311,9,3.0),
 O('osfp-800g-2xdr4','OSFP',800,'800G-2xDR4','OS2','MPO-12',500,1311,15,3.0,{simKey:'2xDR4-800',approx:true,notes:'Twin-port OSFP: 2 × MPO-12 APC.'}),
 O('osfp-800g-2xfr4','OSFP',800,'800G-2xFR4','OS2','LC',2000,1311,16,4.0,{simKey:'2xFR4-800',approx:true,notes:'Twin-port OSFP: 2 × LC duplex (secondary summary citing the Arista 800G Optics FAQ: OSFP-800G-2FR4).'}),
 O('osfp-800g-2xsr4','OSFP',800,'800G-2xSR4','OM4','MPO-12',100,850,16,1.9,{simKey:'2xSR4-800',approx:true,notes:'Twin-port OSFP: 2 × 400GBASE-SR4 over 2 × MPO-12 APC (taken from the twin-port VR-class part; APC does not mate legacy UPC) — 60 m OM3 / 100 m OM4 / 100 m OM5 (optics catalogue 800G-2xSR4).'}),
 O('osfp-800g-2xvr4','OSFP',800,'800G-2xVR4','OM4','MPO-12',50,850,16,1.9,{simKey:'2xVR4-800',approx:true,notes:'Twin-port OSFP: 2 × 400G VR4-class over 2 × MPO-12 APC (Arista OSFP-800G-2VSR4, per a secondary summary citing the Arista 800G Optics FAQ / NVIDIA MMA4Z00-NS; APC does not mate legacy UPC) — 30 m OM3 / 50 m OM4 / 50 m OM5 (optics catalogue 800G-2xVR4).'}),
 O('osfp-800g-dr8','OSFP',800,'800GBASE-DR8','OS2','MPO-16',500,1311,16,3.0,{simKey:'DR8-800',approx:true,notes:'MPO-16 APC (secondary summary citing the Arista 800G Optics FAQ: LPO-800G-DR8).'}),
 O('osfp-800g-dac','OSFP',800,'800G OSFP DAC','copper','twinax',QSFP_OPTICS.DAC800.reachM,0,.1,0,{simKey:'DAC800',approx:true}),
 O('osfp-1600g-dr8','OSFP',1600,'1.6T DR8 (placeholder)','OS2','MPO-16',500,1311,25,3.0,{simKey:'DR8-1600',approx:true,notes:'IEEE 802.3dj in progress — placeholder.'}),
 O('osfp-800g-sr8','OSFP',800,'800G-SR8','OM4','MPO-16',100,850,15,1.9,{approx:true,notes:'MPO-16 APC, taken from 800GBASE-VR8 (secondary summary citing the Arista 800G Optics FAQ: OSFP-800G-VSR8; SR8 itself is not in it). APC does not mate a flat UPC MPO.'}),
 O('qsfpdd-800g-dr8','QSFP-DD',800,'800G-DR8','OS2','MPO-16',500,1311,16,3.0,{approx:true,notes:'MPO-16 APC (secondary summary citing the Arista 800G Optics FAQ: LPO-800G-DR8).'}),
].map(o=>[o.key,o]));
export const OPTIC_KEYS=Object.keys(OPTICS);
/** Catalogue optic for a simulator optic key (SR/LR/DAC + QSFP_OPTICS keys). */
export function opticForSim(simKey:string,rateG?:number):OpticSpec|undefined{
 if(simKey==='SR')return rateG===10?OPTICS['sfp-10g-sr']:OPTICS['sfp28-25g-sr'];
 if(simKey==='LR')return rateG===10?OPTICS['sfp-10g-lr']:OPTICS['sfp28-25g-lr'];
 return Object.values(OPTICS).find(o=>o.simKey===simKey)??bridgeSimOptic(simKey);
}
/** Derive a catalogue spec from the simulator's own optic table (src/optics.ts) for optics added there later
    (e.g. 800G OSFP twin-port, 1.6T) so DC planning never misses one. Budget = min Tx − Rx sensitivity when published. */
function bridgeSimOptic(simKey:string):OpticSpec|undefined{
 const q=(QSFP_OPTICS as Record<string,Record<string,unknown>>)[simKey];if(!q)return;
 const cable=String(q.cable??''),conn=String(q.connector??''),dac=/dac|aoc/.test(cable);
 const fibre=(q.fibre as FibreType|undefined)??(cable.includes('os2')?'OS2':cable.includes('om4')?'OM4':undefined);
 const connector:Connector|'twinax'=dac&&!cable.includes('aoc')?'twinax':/MPO-16/.test(conn)?'MPO-16':cable.startsWith('mpo')||/MPO/.test(conn)?'MPO-12':'LC';
 const txMin=typeof q.txMin==='number'?q.txMin:undefined,rx=typeof q.rxSens==='number'?q.rxSens:undefined;
 const reach=(q.reachByFibre as Record<string,number>|undefined)?.[fibre??'']??Number(q.reachM??0);
 return {key:`sim-${simKey}`,simKey,formFactor:(q.cls as FormFactor)??'QSFP28',speed:(q.rate as Speed)??100,standard:String(q.standard??q.short??simKey),reach:simKey,fibre:dac&&!cable.includes('aoc')?'copper':fibre??'OM4',connector,reachM:reach,wavelengthNm:Number(q.wavelength??0),
  powerW:Number(q.powerW??(Number(q.rate??100)>=800?16:4)),budgetDb:txMin!==undefined&&rx!==undefined?Math.round((txMin-rx)*10)/10:dac?0:3,approx:true,notes:`Bridged from src/optics.ts (${String(q.source??'')}).`};
}
/** Is this fibre type correct for the optic? (SR on OS2 or LR on OM4 is wrong.) */
export function opticFibreProblem(o:OpticSpec,fibre:FibreType):string{
 if(o.fibre==='copper')return `${o.standard} is a copper direct-attach cable, not a structured-fibre optic.`;
 const want=FIBRES[o.fibre].mode;
 if(FIBRES[fibre].mode!==want)return `${o.standard} needs ${want}-mode fibre (${o.fibre}); ${fibre} is ${FIBRES[fibre].mode}-mode.`;
 return '';
}
/** Reach of an optic on a given fibre (multimode reach differs between OM3/OM4/OM5). */
export function opticReach(o:OpticSpec,fibre:FibreType):number{
 if(opticFibreProblem(o,fibre))return 0;
 const row=FIBRE_REACH.find(r=>r.standard===o.standard&&r.fibre===fibre);if(row)return row.reachM;
 if(o.fibre==='OM4'&&fibre==='OM3')return Math.round(o.reachM*.7);
 return o.reachM;
}
export function connectorFitsOptic(o:OpticSpec,c:Connector):boolean{
 if(o.connector==='twinax')return false;if(o.connector===c)return true;
 return o.connector==='MPO-12'&&c==='MPO-8'||o.connector==='MPO-8'&&c==='MPO-12';
}
/** CableType in src/cabling.ts that carries a simulator optic, for cross-checks. */
export const simCableFibre=(t:CableType):FibreType|undefined=>t==='os2-lc-lc'||t==='mpo12-os2'?'OS2':t==='om4-lc-lc'||t==='mpo12-om4'||t==='mpo12-om4-apc'?'OM4':undefined;
/** Sanity bridge: every simulator QSFP optic has a catalogue entry. */
export const SIM_OPTICS_COVERED=(Object.keys(QSFP_OPTICS) as QsfpOptic[]).every(k=>Boolean(opticForSim(k)));

// ───────────────────────────── AI / liquid cooling (approx — public NVIDIA / Vertiv / CoolIT material, rounded)
CABINETS['nvidia-gb300-nvl72']={railSpanMm:{min:660,max:1090,approx:true},key:'nvidia-gb300-nvl72',vendor:'NVIDIA',model:'GB300 NVL72 rack (MGX, 72 GPU) ~135 kW',family:'cabinet',standard:'eia19',units:48,widthMm:600,depthMm:1200,heightMm:2280,staticKg:1800,dynamicKg:1500,perforationPct:70,weightKg:1550,approx:true,
 notes:'Rack-scale liquid-cooled AI system: ~85 % of heat to the TCS loop via cold plates, ~15 % to air; 6 × 33 kW power shelves on a 48/54 V busbar; ~1.5 t.'};
CABINETS['nvidia-gb200-nvl72']={railSpanMm:{min:660,max:1090,approx:true},key:'nvidia-gb200-nvl72',vendor:'NVIDIA',model:'GB200 NVL72 rack (MGX) ~120 kW',family:'cabinet',standard:'eia19',units:48,widthMm:600,depthMm:1200,heightMm:2280,staticKg:1800,dynamicKg:1500,perforationPct:70,weightKg:1360,approx:true,notes:'Liquid-cooled rack-scale AI system.'};
CABINET_KEYS.push('nvidia-gb300-nvl72','nvidia-gb200-nvl72');
export type Cdu={key:string;vendor:string;model:string;kind:'in-row'|'in-rack'|'facility';kW:number;/** Max secondary (TCS) flow, L/min. */flowLpm:number;pumps:number;widthMm:number;depthMm:number;approx:true};
export const CDUS:Record<string,Cdu>=Object.fromEntries(([
 {key:'vertiv-xdu-1350',vendor:'Vertiv',model:'Liebert XDU1350 facility CDU',kind:'facility',kW:1350,flowLpm:2000,pumps:2,widthMm:1200,depthMm:1200},
 {key:'vertiv-xdu-450',vendor:'Vertiv',model:'Liebert XDU450 in-row CDU',kind:'in-row',kW:450,flowLpm:700,pumps:2,widthMm:600,depthMm:1200},
 {key:'coolit-chx750',vendor:'CoolIT',model:'CHx750 row CDU',kind:'in-row',kW:750,flowLpm:1100,pumps:2,widthMm:600,depthMm:1200},
 {key:'motivair-mcdu-60',vendor:'Motivair',model:'MCDU-60 in-row CDU',kind:'in-row',kW:1250,flowLpm:1800,pumps:2,widthMm:800,depthMm:1200},
 {key:'coolit-chx80',vendor:'CoolIT',model:'CHx80 in-rack CDU (4U)',kind:'in-rack',kW:80,flowLpm:120,pumps:2,widthMm:600,depthMm:200},
] as Omit<Cdu,'approx'>[]).map(c=>[c.key,{...c,approx:true as const}]));
/** Liquid loops: TCS = technology cooling system (CDU ↔ cold plates, treated PG25/water); FWS = facility water system (CDU ↔ chillers/dry coolers). ASHRAE W-classes give the facility supply limit. */
export const LIQUID={tcsFluid:'PG25 (25 % propylene glycol)',tcsCp:3.9,tcsRho:1025,designDeltaT:10,tcsSupplyC:[25,45] as [number,number],fwsSupplyC:{W17:17,W27:27,W32:32,W40:40,W45:45},
 /** NVL72-class flow ≈ 1.2–1.5 L/min per kW at ΔT ≈ 10 K. */lpmPerKW:1.5,gpuThrottleC:85,coldPlateMaxReturnC:65} as const;
export const LEAK_DETECTION=[{key:'rope',label:'Leak detection rope (e.g. RLE SeaHawk / TraceTek) under CDUs, manifolds and pipe runs'},{key:'spot',label:'Spot leak sensors in rack drip trays'},{key:'cdu',label:'CDU internal leak / pressure-drop sensing with auto isolation valves'}] as const;
/** Air/liquid heat split by rack cooling type (fraction of heat to liquid). */
export const LIQUID_FRACTION={air:0,rdhx:.9,dlc:.85,immersion:.97} as const;

// ───────────────────────────── network-side hall equipment
export const CONSOLE_SERVERS=[{key:'opengear-cm8148',label:'Opengear CM8148 48-port console server (dual PSU, 4G OOB)',ports:48,u:1},{key:'opengear-om2248',label:'Opengear OM2248 48-port NetOps console server',ports:48,u:1},{key:'lantronix-slc8000',label:'Lantronix SLC 8000 (up to 48 ports)',ports:48,u:1},{key:'cisco-isr1100-oob',label:'Cisco ISR + NIM-16A async (16 ports)',ports:16,u:1}] as const;
export const OOB_SWITCHES=[{key:'c9200-48t',label:'Cisco Catalyst 9200 48×1G (OOB mgmt)',ports:48},{key:'ex2300-48t',label:'Juniper EX2300-48T (OOB mgmt)',ports:48},{key:'arista-720xp-48',label:'Arista 720XP-48 (OOB mgmt)',ports:48}] as const;

// ───────────────────────────── facility
export type Tier='I'|'II'|'III'|'IV';
export const TIERS:Record<Tier,{label:string;tia:string;power:Topology;generators:'N'|'N+1'|'2N';cooling:'N'|'N+1'|'2N';paths:1|2;concurrentlyMaintainable:boolean;faultTolerant:boolean;entrances:1|2;availability:string;downtimeH:number;fuelHours:number}>={
 I:{label:'Tier I — Basic capacity',tia:'TIA-942 Rated-1',power:'N',generators:'N',cooling:'N',paths:1,concurrentlyMaintainable:false,faultTolerant:false,entrances:1,availability:'99.671 %',downtimeH:28.8,fuelHours:12},
 II:{label:'Tier II — Redundant capacity components',tia:'TIA-942 Rated-2',power:'N+1',generators:'N+1',cooling:'N+1',paths:1,concurrentlyMaintainable:false,faultTolerant:false,entrances:1,availability:'99.741 %',downtimeH:22,fuelHours:12},
 III:{label:'Tier III — Concurrently maintainable',tia:'TIA-942 Rated-3',power:'N+1',generators:'N+1',cooling:'N+1',paths:2,concurrentlyMaintainable:true,faultTolerant:false,entrances:2,availability:'99.982 %',downtimeH:1.6,fuelHours:12},
 IV:{label:'Tier IV — Fault tolerant',tia:'TIA-942 Rated-4',power:'2N',generators:'2N',cooling:'2N',paths:2,concurrentlyMaintainable:true,faultTolerant:true,entrances:2,availability:'99.995 %',downtimeH:.4,fuelHours:12},
};
export const FIRE_SYSTEMS={'pre-action':{label:'Double-interlock pre-action sprinkler',notes:'Pipes dry until detection + sprinkler head both trigger; NFPA 13 / NFPA 75.'},'wet':{label:'Wet-pipe sprinkler',notes:'Not recommended over IT: accidental discharge risk.'},'clean-agent-novec':{label:'Clean agent (FK-5-1-12 / Novec 1230)',notes:'Total flooding, NFPA 2001; room integrity test required; being phased down.'},'clean-agent-fm200':{label:'Clean agent HFC-227ea (FM-200)',notes:'NFPA 2001; HFC phase-down applies.'},'inert-ig541':{label:'Inert gas IG-541 (Inergen)',notes:'Lowers O₂ to ~12 %; needs pressure relief venting.'}} as const;
export type FireSystem=keyof typeof FIRE_SYSTEMS;
export const SEISMIC_ZONES=['0','1','2A','2B','3','4'] as const;
export const GROUNDING={tmgb:'Telecommunications main grounding busbar (TMGB) at the building service entrance — ANSI/TIA-607-C',tgb:'Telecommunications grounding busbar (TGB, now SBB) per hall/room, bonded to the TMGB by the TBB (backbone, ≥ 6 AWG, sized by length)',rack:'Each rack bonded to a mesh-BN/MCBN or row ground bar with #6 AWG; paint-piercing hardware or bonding jumpers on rails'} as const;
export const BMS_POINTS=['CRAH supply/return temp & valve %','CDU flow, ΔP, supply/return temp, leak','Chiller status, CHW supply/return','Generator run/fuel level','ATS position','UPS load/battery/alarms (Modbus/SNMP)','Floor PDU / RPP branch current (EPMS)','Busway tap-off kW','Rack PDU per-outlet kW (SNMP/Redfish)','VESDA alarm levels (Alert/Action/Fire1/Fire2)','Leak detection zones','Door / mantrap / cage access events'] as const;

/** Device model keys that are rack-scale liquid-cooled AI systems (GB200/GB300 NVL72 trays, HGX liquid…): a rack holding one is
    treated as direct-to-chip even if its cabinet slot says air. Align with the hardware agent's keys. */
export const LIQUID_MODEL_RE=/gb[23]00|nvl\d+|hgx.*(liquid|dlc)|dlc|liquid/i;
