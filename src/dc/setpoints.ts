/* Facility-device setpoints: what an operator can adjust on non-network equipment (no CLI, no config). Values live in
   DcModel.setpoints keyed by unit id ('ups', 'generator', 'chiller' for plant-level units; CRAH / CDU / PDU ids for
   floor units). The DCIM model reads them through `sp()`; defaults reproduce the un-tuned design. */
import type {Board} from '../board.ts';
import {dcSite,readDc,withDc,type DcModel} from './model.ts';

export type UnitKind='ups'|'generator'|'chiller'|'switchgear'|'crah'|'cdu'|'pdu'|'rpp'|'busway';
export type SetpointDef={key:string;label:string;kind:'number'|'bool'|'select';unit?:string;min?:number;max?:number;step?:number;options?:{value:string;label:string}[];def:number|boolean|string;
 /** What changes in the physics when you move it (shown under the control). */effect:string;/** Real-world limit / guidance. */limit?:string;alarm?:boolean};
export const SETPOINTS:Record<UnitKind,SetpointDef[]>={
 crah:[
  {key:'supplyC',label:'Supply air setpoint (hall group)',kind:'number',unit:'°C',min:16,max:27,step:.5,def:22,effect:'Teamwork control: applies to every CRAH in the hall. Higher → warmer rack inlets, higher chilled-water / economiser efficiency (lower PUE). Lower → more chiller energy.',limit:'ASHRAE A1 recommended inlet 18–27 °C; supply ≈ inlet − 1…3 K with containment.'},
  {key:'fanPct',label:'Fan speed',kind:'number',unit:'%',min:30,max:100,step:5,def:100,effect:'Airflow ∝ speed, fan power ∝ speed³ (affinity laws). Too low → racks starve: inlet and ΔT rise.',limit:'EC fans: 30–100 %. Keep CFM ≥ IT demand.'},
  {key:'returnHighC',label:'Alarm: return air high',kind:'number',unit:'°C',min:28,max:50,step:1,def:40,effect:'Raises an alarm when return air exceeds this.',alarm:true},
  {key:'supplyHighC',label:'Alarm: supply air high',kind:'number',unit:'°C',min:20,max:32,step:.5,def:27,effect:'Raises an alarm when supply air exceeds this.',alarm:true}],
 cdu:[
  {key:'supplyC',label:'TCS supply water setpoint',kind:'number',unit:'°C',min:17,max:45,step:1,def:30,effect:'Higher → warmer cold plates (GPU temperature rises with it) but more free cooling. Lower risks condensation below the dew point.',limit:'ASHRAE liquid classes W17–W45; NVL72-class cold plates are specified to ~W40.'},
  {key:'flowPct',label:'Pump flow',kind:'number',unit:'% of design',min:50,max:120,step:5,def:100,effect:'Flow ↓ → coolant ΔT ↑ and return temperature ↑ (Q = ṁ·cp·ΔT); pump power ∝ flow³.',limit:'Design ≈ 1.5 L/min per kW for ΔT ≈ 10 K.'},
  {key:'returnHighC',label:'Alarm: TCS return high',kind:'number',unit:'°C',min:35,max:65,step:1,def:50,effect:'Alarm when any served rack returns hotter than this.',alarm:true}],
 ups:[
  {key:'outputV',label:'Output voltage',kind:'select',options:[{value:'400',label:'400 V 3Φ'},{value:'415',label:'415 V 3Φ'},{value:'480',label:'480 V 3Φ'}],def:'415',effect:'Sets downstream phase currents: I = P / (√3 · V · PF).',limit:'Match the floor PDU / RPP transformer input.'},
  {key:'eco',label:'Operating mode: ECO (static bypass) instead of online double conversion',kind:'bool',def:false,effect:'Load runs on the static bypass: efficiency ≈ 99 % instead of ≈ 96 %, but a utility disturbance needs a 2–4 ms transfer to the inverter and the load sees raw utility power quality.',limit:'Most Tier III/IV operators keep double conversion for critical IT.'},
  {key:'transferSens',label:'Bypass transfer sensitivity (ECO)',kind:'select',options:[{value:'high',label:'High — detect in ≈ 2 ms'},{value:'normal',label:'Normal — ≈ 4 ms'},{value:'low',label:'Low — ≈ 10 ms (fewer nuisance transfers)'}],def:'normal',effect:'How fast the UPS leaves the bypass for the inverter when the utility sags. Slower than ≈ 10 ms exceeds the ITIC / PSU hold-up and IT can reboot on a utility event.',limit:'ITIC (CBEMA): 0 % voltage tolerated for up to 20 ms; many PSUs hold 10–16 ms.'},
  {key:'batteryTest',label:'Battery test schedule',kind:'select',options:[{value:'monthly',label:'Monthly self-test'},{value:'quarterly',label:'Quarterly'},{value:'annual',label:'Annual load-bank discharge'},{value:'off',label:'Off'}],def:'quarterly',effect:'Self-tests prove the strings. Off → runtime is unverified: the estimate is derated 15 % and a readiness alarm is raised.',limit:'IEEE 1188 (VRLA): quarterly inspections, annual capacity test.'},
  {key:'chargePct',label:'Battery recharge current',kind:'number',unit:'% of rating',min:5,max:25,step:1,def:10,effect:'After an outage the UPS draws this share of its rating extra to recharge: higher → back to 90 % sooner, more input power while charging.'},
  {key:'runtimeTargetMin',label:'Runtime target',kind:'number',unit:'min',min:3,max:60,step:1,def:5,effect:'Alarm when the battery runtime at the present load falls below the target.',alarm:true},
  {key:'loadHighPct',label:'Alarm: load high',kind:'number',unit:'%',min:50,max:100,step:5,def:80,effect:'Alarm when a UPS module carries more than this (a 2N side must stay ≤ 50 % normally).',alarm:true}],
 generator:[
  {key:'autoStart',label:'Auto-start on utility loss',kind:'bool',def:true,effect:'Off → generators stay in manual: on utility loss the UPS carries the load until the batteries run out.',limit:'NFPA 110 Level 1: start and take load within 10 s.'},
  {key:'exercise',label:'Exercise schedule',kind:'select',options:[{value:'weekly',label:'Weekly, 30 min'},{value:'monthly',label:'Monthly, 30 min loaded'},{value:'off',label:'Off'}],def:'monthly',effect:'Exercising keeps batteries, fuel and governors healthy; "off" raises a readiness alarm.',limit:'NFPA 110: monthly at ≥ 30 % load for 30 min.'},
  {key:'fuelLowH',label:'Alarm: fuel low',kind:'number',unit:'h',min:4,max:96,step:4,def:24,effect:'Alarm when fuel at the present load lasts less than this.',alarm:true}],
 chiller:[
  {key:'leavingC',label:'Leaving water setpoint (CHWS)',kind:'number',unit:'°C',min:5,max:18,step:.5,def:7,effect:'Every +1 K ≈ +3 % chiller COP. CRAH supply air cannot go below CHWS + ≈ 8 K coil approach.',limit:'Classic 7 °C; modern data centres run 12–18 °C with warmer supply air.'},
  {key:'chwReset',label:'Chilled-water reset',kind:'bool',def:true,effect:'On → leaving water follows the warmest CRAH supply air minus ≈ 8 K coil approach (never below the setpoint): raising supply air raises CHWS and COP, lowering PUE.',limit:'Standard ASHRAE 90.4 / BMS sequence for data-centre plants.'},
  {key:'copLow',label:'Alarm: COP low',kind:'number',min:1,max:8,step:.1,def:2.5,effect:'Alarm when the chiller COP drops below this.',alarm:true}],
 pdu:[{key:'loadHighPct',label:'Alarm: load high',kind:'number',unit:'%',min:40,max:100,step:5,def:80,effect:'Alarm when the panel exceeds this share of its rating (80 % continuous rule).',alarm:true}],
 rpp:[{key:'loadHighPct',label:'Alarm: load high',kind:'number',unit:'%',min:40,max:100,step:5,def:80,effect:'Alarm when the panel exceeds this share of its rating (80 % continuous rule).',alarm:true}],
 busway:[{key:'loadHighPct',label:'Alarm: load high',kind:'number',unit:'%',min:40,max:100,step:5,def:80,effect:'Alarm when the busway exceeds this share of its rating.',alarm:true}],
 switchgear:[{key:'loadHighPct',label:'Alarm: load high',kind:'number',unit:'%',min:40,max:100,step:5,def:80,effect:'Alarm when the main bus exceeds this share of its rating.',alarm:true}],
};
export type SetpointMap=Record<string,Record<string,number|boolean|string>>;
const defOf=(kind:UnitKind,key:string)=>SETPOINTS[kind].find(d=>d.key===key);
/** Read a setpoint (falls back to its default). */
export function sp<T extends number|boolean|string>(m:Pick<DcModel,'setpoints'>|undefined,id:string,kind:UnitKind,key:string):T{
 const v=m?.setpoints?.[id]?.[key],d=defOf(kind,key);return (v!==undefined?v:d?.def) as T;
}
/** Clamp / validate a value against its definition; returns undefined when invalid. */
export function validSetpoint(kind:UnitKind,key:string,v:unknown):number|boolean|string|undefined{
 const d=defOf(kind,key);if(!d)return;
 if(d.kind==='bool')return typeof v==='boolean'?v:undefined;
 if(d.kind==='select')return d.options!.some(o=>o.value===String(v))?String(v):undefined;
 const n=Number(v);if(!Number.isFinite(n))return;const st=d.step??1;return Math.min(d.max??n,Math.max(d.min??n,Math.round(n/st)*st));
}
/** Setpoints that a hall's units share (BMS teamwork / group control): writing one writes every unit of that kind in the hall. */
export const GROUP_SETPOINTS:Partial<Record<UnitKind,string[]>>={crah:['supplyC']};
export function setSetpoint(board:Board,siteId:string,id:string,kind:UnitKind,key:string,v:unknown):Board{
 const val=validSetpoint(kind,key,v);if(val===undefined)return board;
 return withDc(board,siteId,m=>{const ids=GROUP_SETPOINTS[kind]?.includes(key)&&kind==='crah'?(m.halls.find(h=>h.crah.some(u=>u.id===id))?.crah.map(u=>u.id)??[id]):[id];
  m.setpoints={...(m.setpoints??{})};for(const x of ids)m.setpoints[x]={...(m.setpoints[x]??{}),[key]:val};});
}
export function resetSetpoints(board:Board,siteId:string,id:string):Board{return withDc(board,siteId,m=>{if(m.setpoints){const {[id]:_x,...rest}=m.setpoints;m.setpoints=rest;}});}
export const setpointsOf=(board:Board,siteId:string)=>readDc(dcSite(board,siteId))?.setpoints??{};
