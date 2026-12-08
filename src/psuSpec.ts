/* PSU and fan-tray detail per model: part numbers, wattage, 80 PLUS rating, input, hot-swap, airflow and
   handle-colour conventions. Public datasheets/hardware guides; anything vendor-typical or unverified is marked approx.
   Airflow vocabulary: "port-side intake" (cool air enters at the port side, exhausts at the PSU/fan side) and
   "port-side exhaust" (the reverse). In this lab, device.airflow 'front-to-back' = port-side intake when ports face the rack front. */
import type {Board,Device} from './board.ts';
import {KIND_MODEL,powerProfile,FIXED_PSU} from './power.ts';

export type ModuleAirflow='port-side-intake'|'port-side-exhaust';
export type PsuSpec={pid:string;watts:number;rating:string;efficiencyPct?:number;input:string;connector:string;hotSwap:boolean;
 airflow:{dir:ModuleAirflow;pid:string;handle:string}[];fanTray?:{pid:string;count:number;hotSwap:boolean;note?:string};fixed?:boolean;source?:string;approx?:boolean};
const AC='100–240 VAC 50/60 Hz';
/** Handle colour conventions (vendor documentation): Cisco Nexus burgundy = port-side intake, blue = port-side exhaust;
    Arista red = forward (port-side intake), blue = reverse; Juniper AFO = front(port)-to-back, AFI = back-to-front (labels, colours approx). */
const nx=(_w:number,pidI:string,pidE:string,fan:string):Pick<PsuSpec,'airflow'|'fanTray'>=>({airflow:[{dir:'port-side-intake',pid:pidI,handle:'burgundy'},{dir:'port-side-exhaust',pid:pidE,handle:'blue'}],fanTray:{pid:fan,count:4,hotSwap:true,note:'Fan trays come in matching port-side intake (burgundy) and exhaust (blue) versions.'}});void nx;
export const PSU_SPECS:Record<string,PsuSpec>={
 'c9300-48p':{pid:'PWR-C1-715WAC-P',watts:715,rating:'80 PLUS Platinum',efficiencyPct:90,input:AC,connector:'IEC C16 inlet (C15 cord)',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'PWR-C1-715WAC-P',handle:'none (front-to-back only)'}],fanTray:{pid:'FAN-T2',count:3,hotSwap:true},source:'Cisco Catalyst 9300 data sheet',approx:true},
 'c9300x-48hx':{pid:'PWR-C1-1900WAC-P',watts:1900,rating:'80 PLUS Platinum',efficiencyPct:90,input:AC,connector:'IEC C16 inlet (C15 cord)',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'PWR-C1-1900WAC-P',handle:'none'}],fanTray:{pid:'FAN-T4',count:3,hotSwap:true},source:'Cisco Catalyst 9300X data sheet',approx:true},
 'c9200l-24p-4x':{pid:'PWR-C5-600WAC',watts:600,rating:'80 PLUS Platinum',input:AC,connector:'IEC C16 inlet (C15 cord, 15 A)',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'PWR-C5-600WAC',handle:'none'}],fanTray:{pid:'fixed fans',count:1,hotSwap:false},source:'Cisco Catalyst 9200 data sheet',approx:true},
 'c9200-48p':{pid:'PWR-C6-1KWAC',watts:1000,rating:'80 PLUS Platinum',input:AC,connector:'IEC C16 inlet (C15 cord, 15 A)',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'PWR-C6-1KWAC',handle:'none'}],fanTray:{pid:'FAN-C5',count:2,hotSwap:true,note:'Field-replaceable fans on C9200 (non-L).'},approx:true},
 'c9500-48y4c':{pid:'C9K-PWR-650WAC-R',watts:650,rating:'80 PLUS Platinum',input:AC,connector:'IEC C14 inlet',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'C9K-PWR-650WAC-R',handle:'none'}],fanTray:{pid:'C9K-T1-FANTRAY',count:5,hotSwap:true},source:'Cisco Catalyst 9500 data sheet',approx:true},
 'c9407r':{pid:'C9400-PWR-3200AC',watts:3200,rating:'80 PLUS Platinum',input:'200–240 VAC (1570 W at 100–120 VAC)',connector:'IEC C20 inlet',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'C9400-PWR-3200AC',handle:'none (side-to-side chassis airflow)'}],fanTray:{pid:'C9407-FAN',count:1,hotSwap:true,note:'One hot-swap fan tray, right-to-left (side) airflow.'},source:'Cisco Catalyst 9400 data sheet',approx:true},
 'nexus-93180yc-fx3':{pid:'NXA-PAC-650W-PI',watts:650,rating:'80 PLUS Platinum',input:AC,connector:'IEC C14 inlet',hotSwap:true,...nx(650,'NXA-PAC-650W-PI','NXA-PAC-650W-PE','NXA-FAN-35CFM-PI (intake) / -PE (exhaust)'),source:'Cisco Nexus 93180YC-FX3 data sheet'},
 'nexus-9336c-fx2':{pid:'NXA-PAC-1100W-PI2',watts:1100,rating:'80 PLUS Platinum',input:AC,connector:'IEC C14 inlet',hotSwap:true,...nx(1100,'NXA-PAC-1100W-PI2','NXA-PAC-1100W-PE2','NXA-FAN-65CFM-PI / -PE'),source:'Cisco Nexus 9336C-FX2 data sheet'},
 'ex4300-48p':{pid:'JPSU-1100-AC-AFO',watts:1100,rating:'80 PLUS Silver (approx)',input:AC,connector:'IEC C16 inlet (C15 cord); 350 W / 715 W PSUs use C14 (C13 cord)',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'JPSU-1100-AC-AFO',handle:'gold (AFO)'},{dir:'port-side-exhaust',pid:'JPSU-1100-AC-AFI',handle:'azure blue (AFI)'}],fanTray:{pid:'EX4300-FAN (AFO) / EX4300-FAN-AFI',count:2,hotSwap:true},approx:true},
 'ex4400-48p':{pid:'JPSU-1600W-AC-AFO',watts:1600,rating:'80 PLUS Platinum',input:AC,connector:'IEC C16 inlet (C15 cord); 550 W PSU uses C14 (C13 cord)',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'JPSU-1600W-AC-AFO',handle:'gold (AFO)'},{dir:'port-side-exhaust',pid:'JPSU-1600W-AC-AFI',handle:'azure blue (AFI)'}],fanTray:{pid:'EX4400-FAN-AFO / -AFI',count:2,hotSwap:true},approx:true},
 'qfx5120-48y':{pid:'JPSU-650W-AC-AO',watts:650,rating:'80 PLUS Platinum',input:AC,connector:'IEC C14 inlet',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'JPSU-650W-AC-AO',handle:'gold (AFO)'},{dir:'port-side-exhaust',pid:'JPSU-650W-AC-AI',handle:'azure blue (AFI)'}],fanTray:{pid:'QFX5110-FANAFO / -FANAFI',count:5,hotSwap:true},approx:true},
 'cx6300m-48p':{pid:'JL087A',watts:1050,rating:'80 PLUS Platinum',input:AC,connector:'IEC C16 inlet (C15 cord); JL086A 680 W / JL670A 1600 W also C16, JL085A 250 W uses C14',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'JL087A',handle:'none (port-to-power)'}],fanTray:{pid:'JL669A',count:2,hotSwap:true},approx:true},
 'cx-8325-jl625a':{pid:'JL632A',watts:650,rating:'80 PLUS Platinum',input:AC,connector:'IEC C14 inlet',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'JL632A (front-to-back)',handle:'red latch'},{dir:'port-side-exhaust',pid:'JL633A (back-to-front)',handle:'blue latch'}],fanTray:{pid:'JL628A (F2B) / JL629A (B2F)',count:6,hotSwap:true},source:'HPE Aruba CX 8325 Installation and Getting Started Guide (SKU tables)'},
 'arista-7060x6-64pe':{pid:'PWR-3KT-AC-RED',watts:3000,rating:'80 PLUS Titanium (>96 %)',efficiencyPct:96,input:'200–240 VAC',connector:'IEC C20 inlet (approx)',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'PWR-3KT-AC-RED',handle:'red'},{dir:'port-side-exhaust',pid:'PWR-3KT-AC-BLUE',handle:'blue'}],fanTray:{pid:'FAN-7022H-RED / -BLUE',count:4,hotSwap:true,note:'N+1 hot-swap fans; red = forward, blue = reverse.'},source:'Arista 7060X6 datasheet (1+1 PSU, N+1 fans)',approx:true},
 'arista-7050dx4-32s':{pid:'PWR-1511-AC-RED',watts:1100,rating:'80 PLUS Platinum',input:'100–240 VAC',connector:'IEC C14 inlet',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'PWR-1511-AC-RED',handle:'red'},{dir:'port-side-exhaust',pid:'PWR-1511-AC-BLUE',handle:'blue'}],fanTray:{pid:'FAN-7011S-RED / -BLUE',count:5,hotSwap:true},approx:true},
 'arista-7050cx4-24d8':{pid:'PWR-1511-AC-RED',watts:1100,rating:'80 PLUS Platinum',input:'100–240 VAC',connector:'IEC C14 inlet',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'PWR-1511-AC-RED',handle:'red'},{dir:'port-side-exhaust',pid:'PWR-1511-AC-BLUE',handle:'blue'}],fanTray:{pid:'FAN-7011S-RED / -BLUE',count:5,hotSwap:true},approx:true},
 'arista-7280cr3a-32d4':{pid:'PWR-1011-AC-RED',watts:800,rating:'80 PLUS Platinum',input:'100–240 VAC',connector:'IEC C14 inlet',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'PWR-1011-AC-RED',handle:'red'},{dir:'port-side-exhaust',pid:'PWR-1011-AC-BLUE',handle:'blue'}],fanTray:{pid:'FAN-7011S-RED / -BLUE',count:3,hotSwap:true},approx:true},
 'arista-7804r4':{pid:'PWR-D2-3041-AC',watts:3000,rating:'80 PLUS Titanium',input:'200–240 VAC dual-input (grid redundant)',connector:'2 × IEC C20 (approx)',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'front-to-rear',handle:'—'}],fanTray:{pid:'7804R4 fan modules',count:3,hotSwap:true},source:'Arista 7800R4 datasheet (dual-input PSUs, up to N+N)',approx:true},
 'arista-720xp-48zc2':{pid:'PWR-1021-AC',watts:1050,rating:'80 PLUS Platinum',input:'100–240 VAC',connector:'IEC C14 inlet',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'PWR-1021-AC (front-to-rear)',handle:'—'}],fanTray:{pid:'FAN-7000-F',count:3,hotSwap:true,note:'3 field-replaceable fans, N+1.'},source:'Arista CCS-720XP datasheet (default 1 × 1050 W; 650/2000 W options; max 2 PSUs, bay 1 first)'},
 'arista-722xpm-48zy8':{pid:'PWR-1021-AC-RED',watts:1050,rating:'80 PLUS Platinum',input:'100–240 VAC',connector:'IEC C14 inlet',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'PWR-1021-AC-RED',handle:'red'},{dir:'port-side-exhaust',pid:'PWR-621-AC-BLUE',handle:'blue'}],fanTray:{pid:'FAN-7000-F / -R',count:3,hotSwap:true,note:'3 hot-swap fans, N+1.'},source:'Arista CCS-722XPM datasheet (PWR-621/1021/2021-AC-RED, PWR-621-AC-BLUE; max 2 PSUs)'},
 'nexus-9508':{pid:'N9K-PAC-3000W-B',watts:3000,rating:'80 PLUS Platinum',input:'200–240 VAC',connector:'IEC C20 inlet',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'N9K-PAC-3000W-B',handle:'—'}],fanTray:{pid:'N9K-C9508-FAN',count:3,hotSwap:true,note:'Three rear fan trays cool line cards front-to-back.'},source:'Cisco Nexus 9500 data sheet',approx:true},
 'udm-pro-max':{pid:'internal 100 W',watts:100,rating:'—',input:'100–240 VAC',connector:'IEC C14 inlet',hotSwap:false,airflow:[{dir:'port-side-intake',pid:'fixed',handle:'none'}],fixed:true,source:'Ubiquiti tech specs (internal PSU; USP-RPS DC backup input)'},
 'usw-pro-aggregation':{pid:'internal 100 W',watts:100,rating:'—',input:'100–240 VAC',connector:'IEC C14 inlet',hotSwap:false,airflow:[{dir:'port-side-intake',pid:'fixed',handle:'none'}],fixed:true,source:'Ubiquiti datasheet (internal PSU + RPS DC input)'},
 'arista-7050cx3-32s':{pid:'PWR-500AC-F',watts:500,rating:'80 PLUS Platinum',input:AC,connector:'IEC C14 inlet',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'PWR-500AC-F',handle:'red'},{dir:'port-side-exhaust',pid:'PWR-500AC-R',handle:'blue'}],fanTray:{pid:'FAN-7000-F / FAN-7000-R',count:4,hotSwap:true},approx:true},
 'arista-7280sr3-48yc8':{pid:'PWR-1511-AC-RED',watts:600,rating:'80 PLUS Platinum',input:AC,connector:'IEC C14 inlet',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'PWR-…-RED (forward)',handle:'red'},{dir:'port-side-exhaust',pid:'PWR-…-BLUE (reverse)',handle:'blue'}],fanTray:{pid:'FAN-7002H-RED / -BLUE',count:4,hotSwap:true},approx:true},
 'arista-7368x4':{pid:'PWR-2011-AC-RED',watts:1900,rating:'80 PLUS Titanium',input:'200–240 VAC',connector:'IEC C20 inlet (approx)',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'PWR-2011-AC-RED',handle:'red'},{dir:'port-side-exhaust',pid:'PWR-2011-AC-BLUE',handle:'blue'}],fanTray:{pid:'FAN-7012H-RED / -BLUE',count:6,hotSwap:true},approx:true},
 'mx204':{pid:'JPSU-650W-AC-AO',watts:650,rating:'80 PLUS Platinum (approx)',input:AC+' or −48 VDC (JPSU-650W-DC)',connector:'IEC C14 / DC lugs',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'JPSU-650W-AC-AO',handle:'gold (AFO)'}],fanTray:{pid:'JNP-FAN-1RU',count:3,hotSwap:true},approx:true},
 'c8300-2n2s-4t2x':{pid:'PWR-CH1-650WAC',watts:650,rating:'80 PLUS Platinum (approx)',input:AC,connector:'IEC C14 inlet',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'PWR-CH1-650WAC',handle:'none'}],fanTray:{pid:'C8300-FAN-2R',count:1,hotSwap:true},approx:true},
 'r660':{pid:'Dell 1100 W Titanium (mixed-mode)',watts:1100,rating:'80 PLUS Titanium',efficiencyPct:96,input:'100–240 VAC / 240 VDC (mixed mode)',connector:'IEC C14 inlet',hotSwap:true,airflow:[{dir:'port-side-exhaust',pid:'standard',handle:'none (front-to-back server; rear I/O exhausts)'}],fanTray:{pid:'hot-plug fans',count:8,hotSwap:true},source:'Dell PowerEdge R660 technical guide',approx:true},
 'r760':{pid:'Dell 1400 W Platinum',watts:1400,rating:'80 PLUS Platinum',efficiencyPct:94,input:'100–240 VAC / 240 VDC',connector:'IEC C14 inlet',hotSwap:true,airflow:[{dir:'port-side-exhaust',pid:'standard',handle:'none'}],fanTray:{pid:'hot-plug fans (HPR silver/gold)',count:6,hotSwap:true},source:'Dell PowerEdge R760 technical guide',approx:true},
 'dl380-g11':{pid:'HPE 1000 W Flex Slot Titanium (P44712-B21)',watts:1000,rating:'80 PLUS Titanium',efficiencyPct:96,input:AC+' / 240 VDC',connector:'IEC C14 inlet',hotSwap:true,airflow:[{dir:'port-side-exhaust',pid:'standard',handle:'none'}],fanTray:{pid:'P48906-B21 high-performance fan kit',count:6,hotSwap:true},approx:true},
 'pa-3220':{pid:'PAN-PA-650W-AC',watts:650,rating:'80 PLUS Platinum (approx)',input:AC,connector:'IEC C14 inlet',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'PAN-PA-650W-AC',handle:'none'}],fanTray:{pid:'fan tray',count:1,hotSwap:true},approx:true},
 'fortigate-100f':{pid:'internal dual (SP-FG100F-PS)',watts:150,rating:'—',input:AC,connector:'IEC C14 inlet ×2',hotSwap:false,airflow:[{dir:'port-side-intake',pid:'fixed',handle:'none'}],fixed:true,approx:true},
 'fpr-1140':{pid:'internal fixed',watts:250,rating:'—',input:AC,connector:'IEC C14 inlet',hotSwap:false,airflow:[{dir:'port-side-intake',pid:'fixed',handle:'none'}],fixed:true,source:'Cisco Firepower 1100 hardware guide'},
 'wedge100s-32x':{pid:'OCP 650 W AC PSU',watts:650,rating:'80 PLUS Platinum (approx)',input:AC,connector:'IEC C14 inlet',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'standard',handle:'none'}],fanTray:{pid:'fan module',count:5,hotSwap:true},approx:true},
 'wedge400':{pid:'OCP 1500 W AC PSU',watts:1500,rating:'80 PLUS Platinum (approx)',input:AC,connector:'IEC C14/C16 inlet (approx)',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'standard',handle:'none'}],fanTray:{pid:'fan module',count:4,hotSwap:true},approx:true},
 'minipack':{pid:'OCP 1500 W AC PSU',watts:1500,rating:'80 PLUS Titanium (approx)',input:'200–277 VAC',connector:'IEC C20 inlet (approx)',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'standard',handle:'none'}],fanTray:{pid:'fan tray',count:8,hotSwap:true},approx:true},
 'minipack2':{pid:'OCP 2000 W AC PSU',watts:2000,rating:'80 PLUS Titanium (approx)',input:'200–277 VAC',connector:'IEC C20 inlet (approx)',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'standard',handle:'none'}],fanTray:{pid:'fan tray',count:8,hotSwap:true},approx:true},
 'backpack':{pid:'OCP 2000 W AC PSU',watts:2000,rating:'80 PLUS Titanium (approx)',input:'200–277 VAC',connector:'IEC C20 inlet (approx)',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'standard',handle:'none'}],fanTray:{pid:'fan tray',count:8,hotSwap:true},approx:true},
 'orv3-power-shelf':{pid:'ORv3 HPR PSU module (approx)',watts:3000,rating:'97.5 % peak (Titanium-class)',input:'200–277 VAC (3-phase shelf input)',connector:'Shelf AC input cord',hotSwap:true,airflow:[{dir:'port-side-intake',pid:'standard',handle:'none'}],source:'OCP ORv3 power shelf spec',approx:true},
};
/** PSU detail for a device (falls back to the power profile, marked approx). */
export function psuSpec(d:Pick<Device,'kind'|'modelKey'|'reference'>):PsuSpec|undefined{
 // a generic device (no model) is modelled as its kind's reference model everywhere (power, panels): use that model's PSU too,
 // so its PSU row never contradicts the chassis airflow (QA37 HW-3)
 const k=d.reference??d.modelKey??(d.kind==='server'||d.kind==='switch'||d.kind==='router'||d.kind==='firewall'?KIND_MODEL[d.kind]:'');const s=PSU_SPECS[k];if(s)return s;
 const p=powerProfile(d as Device);if(p.feed!=='ac'||!p.psuCount)return undefined;
 return {pid:'generic',watts:p.psuW,rating:'unrated',input:AC,connector:p.psuW>=2000?'IEC C20 inlet':'IEC C14 inlet',hotSwap:p.psuCount>1&&!FIXED_PSU.has(k),airflow:[{dir:'port-side-intake',pid:'generic',handle:'none'}],approx:true};
}
/** Default installed PSU part number of this exact model (reference models win over a stale tray modelKey), or undefined. */
export function defaultPsuPid(d:Pick<Device,'kind'|'modelKey'|'reference'>):string|undefined{const s=psuSpec(d);return s&&s.pid!=='generic'?s.pid:undefined;}
/** Airflow the chassis needs given how it is mounted: front-to-back (ports at the cold-aisle front) = port-side intake. */
export const neededAirflow=(d:Pick<Device,'airflow'|'kind'>):ModuleAirflow=>d.kind==='server'?(d.airflow==='back-to-front'?'port-side-intake':'port-side-exhaust'):(d.airflow==='back-to-front'?'port-side-exhaust':'port-side-intake');
/** Installed PSU/fan airflow per module (hw.psus[n].airflow / hw.fans[n].airflow, defaulting to what the mounting needs). */
export function moduleAirflows(d:Device):{part:string;dir:ModuleAirflow}[]{
 const want=neededAirflow(d),out:{part:string;dir:ModuleAirflow}[]=[];
 for(const p of d.hw?.psus??[])if(p.installed)out.push({part:`PSU ${p.slot}`,dir:(p as {airflow?:ModuleAirflow}).airflow??want});
 for(const f of d.hw?.fans??[])if(f.installed)out.push({part:`Fan ${f.slot}`,dir:(f as {airflow?:ModuleAirflow}).airflow??want});
 return out;
}
/** Airflow problems: mixed module directions inside one chassis, or modules that fight the hot/cold aisle. */
export function airflowProblems(d:Device):string[]{
 const mods=moduleAirflows(d),want=neededAirflow(d),out:string[]=[];if(!mods.length)return out;
 const dirs=new Set(mods.map(m=>m.dir));
 if(dirs.size>1)out.push(`Mixed airflow in ${d.name}: ${mods.filter(m=>m.dir!==mods[0].dir).map(m=>m.part).join(', ')} ${mods.find(m=>m.dir!==mods[0].dir)!.dir.replace(/-/g,' ')} vs ${mods[0].part} ${mods[0].dir.replace(/-/g,' ')} — every PSU and fan must blow the same way.`);
 const wrong=mods.filter(m=>m.dir!==want);
 if(wrong.length&&dirs.size===1)out.push(`${d.name} has ${wrong[0].dir.replace(/-/g,' ')} modules but is mounted ${d.airflow??'front-to-back'}: it would exhaust into the cold aisle. Fit ${want.replace(/-/g,' ')} PSUs/fans or turn the device.`);
 return out;
}
export function boardAirflowProblems(b:Board):{device:string;problem:string}[]{return b.devices.flatMap(d=>airflowProblems(d).map(problem=>({device:d.id,problem})));}

/** Fan-module airflow options per model (part number + handle colour). Cisco Nexus (hardware installation guides):
    NXA-FAN-35CFM-PI = port-side intake (burgundy), NXA-FAN-35CFM-PE = port-side exhaust (blue) (93180YC-FX3 HIG); PSU -PI burgundy / -PE blue.
    Arista: -F/RED = forward (port-side intake), -R/BLUE = reverse. Juniper: AFO = port-side intake, AFI = port-side exhaust. */
export const FAN_AIRFLOW:Record<string,{dir:ModuleAirflow;pid:string;handle:string}[]>={
 'nexus-93180yc-fx3':[{dir:'port-side-intake',pid:'NXA-FAN-35CFM-PI',handle:'burgundy'},{dir:'port-side-exhaust',pid:'NXA-FAN-35CFM-PE',handle:'blue'}],
 'nexus-9336c-fx2':[{dir:'port-side-intake',pid:'NXA-FAN-65CFM-PI',handle:'burgundy'},{dir:'port-side-exhaust',pid:'NXA-FAN-65CFM-PE',handle:'blue'}],
 'arista-7050cx3-32s':[{dir:'port-side-intake',pid:'FAN-7000-F',handle:'red'},{dir:'port-side-exhaust',pid:'FAN-7000-R',handle:'blue'}],
 'arista-7280sr3-48yc8':[{dir:'port-side-intake',pid:'FAN-7002H-RED',handle:'red'},{dir:'port-side-exhaust',pid:'FAN-7002H-BLUE',handle:'blue'}],
 'arista-7368x4':[{dir:'port-side-intake',pid:'FAN-7012H-RED',handle:'red'},{dir:'port-side-exhaust',pid:'FAN-7012H-BLUE',handle:'blue'}],
 'qfx5120-48y':[{dir:'port-side-intake',pid:'QFX5110-FANAFO',handle:'gold (AFO)'},{dir:'port-side-exhaust',pid:'QFX5110-FANAFI',handle:'azure blue (AFI)'}],
 'ex4300-48p':[{dir:'port-side-intake',pid:'EX4300-FAN',handle:'gold (AFO)'},{dir:'port-side-exhaust',pid:'EX4300-FAN-AFI',handle:'azure blue (AFI)'}],
 'ex4400-48p':[{dir:'port-side-intake',pid:'EX4400-FAN-AFO',handle:'gold (AFO)'},{dir:'port-side-exhaust',pid:'EX4400-FAN-AFI',handle:'azure blue (AFI)'}],
 'cx-8325-jl625a':[{dir:'port-side-intake',pid:'JL628A (front-to-back)',handle:'red latch'},{dir:'port-side-exhaust',pid:'JL629A (back-to-front)',handle:'blue latch'}],
};
/** Airflow choices when inserting a PSU or fan: model-specific part numbers, else the generic pair. */
export function airflowOptions(d:Pick<Device,'kind'|'modelKey'|'reference'|'airflow'>,part:'psu'|'fan'):{dir:ModuleAirflow;pid:string;handle:string}[]{
 const k=d.reference??d.modelKey??'',src=part==='psu'?psuSpec(d)?.airflow:FAN_AIRFLOW[k];
 // Only real variant PIDs: a model with one PSU/fan type (or a side-to-side chassis) offers no airflow choice.
 const out=src&&src.length?[...src]:[];
 const want=neededAirflow(d as Device);return out.sort((a,b)=>(a.dir===want?0:1)-(b.dir===want?0:1));
}
/** Default module part number for a slot (matches the airflow the mounting needs). */
export const defaultModulePid=(d:Pick<Device,'kind'|'modelKey'|'reference'|'airflow'>,part:'psu'|'fan')=>airflowOptions(d,part)[0];
