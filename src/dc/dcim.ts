/* DCIM layer: deterministic simulated telemetry for a data-center site — per-PSU electrical values, rack PDU outlets
   and phases, rack inlet sensors, CRAH supply/return, UPS/generator and live PUE — with a diurnal load profile and
   fault injection (CRAH failure, feed loss, utility loss, PSU/fan failure, blanking panel removed).
   Physics are first-order teaching models (sensible heat Q = ρ·cp·V̇·ΔT, Peukert-style battery runtime,
   80 PLUS-style PSU efficiency, Magnus dew point); constants are noted where used. */
import {deviceUnits,rackStandard,type Board,type Device} from '../board.ts';
import {devicePower,powerProfile} from '../power.ts';
import {fanBays,psuBays,withBoardCache} from '../hardware.ts';
import {CDUS,LIQUID,CHILLERS,COOLING_TYPES,COOLING_UNITS,DISTRIBUTION,ECONOMISERS,GENERATORS,RACK_PDUS,TOPOLOGIES,UPS_UNITS,type RackPdu} from './catalog.ts';
import {sp} from './setpoints.ts';
import {allSlots,dcSite,tileCfmPerRack,labelOf,pdusPerSide,readDc,rowRect,slotCooling,upsUnitKW,type DcHall,type DcModel,type PlacedSlot} from './model.ts';
import type {Site} from '../board.ts';
import {flowLpm,liquidFraction} from './liquid.ts';
import {PDU_MODELS,isPdu,pduFeed,psuFeeds} from '../service.ts';

// ───────────────────────────── faults & options
export type Fault=
 |{kind:'crah-fail';id:string;at?:number}
 |{kind:'feed-loss';side:'A'|'B';hallId?:string;at?:number}
 |{kind:'utility-loss';at?:number;/** Generator start + transfer time, s (default 12). */startS?:number}
 |{kind:'psu-fail';device:string;slot:number;at?:number}
 |{kind:'fan-fail';device:string;slot?:number;at?:number}
 |{kind:'blanking-removed';rackId:string;at?:number}
 |{kind:'cdu-pump-fail';id:string;/** Pumps lost (default 1 of 2 — N+1 pumps keep flow). */pumps?:1|2;at?:number}
 |{kind:'fws-high';/** Facility water supply rise, K. */deltaC:number;at?:number}
 |{kind:'leak';rackId?:string;cdu?:string;at?:number}
 |{kind:'gen-start-fail';/** Generators that fail to start (default 1). */units?:number;at?:number}
 |{kind:'battery-aging';/** Battery age in years (VRLA ≈ −6 %/yr, Li-ion ≈ −2 %/yr of capacity). */years:number;at?:number}
 |{kind:'flow-imbalance';cdu?:string;rackId?:string;/** Flow shortfall on the starved rack, % (e.g. clogged strainer). */pct:number;at?:number}
 |{kind:'humidity-high';/** Room dew point, °C. */dewC:number;at?:number};
export type DcimOpts={/** internal: second pass after the batteries ran out (everything dark). */_dark?:{sinceS:number;runtimeMin:number};/** Simulated seconds since midnight day 0. */t:number;/** Fixed IT utilisation 0..1 (overrides the diurnal profile). */load?:number;faults?:Fault[];/** Per-device utilisation 0..1 from the traffic engine (device id → util); couples load to traffic. */traffic?:Record<string,number>};

// ───────────────────────────── constants
const RHO=1.2,CP=1.005;/* air kg/m³, kJ/kg·K */
const M3S_PER_CFM=0.000471947;
/** Airflow a kilowatt of IT load needs, CFM/kW (audit A317). Not a standard: it follows from the sensible-heat
    equation CFM = 3.16 × W ÷ ΔT(°F) at the ΔT the design assumes. 140 CFM/kW ⇒ ΔT ≈ 22.6 °F (12.5 °C), a typical
    server rise; a hall designed for a wider ΔT needs less air, a narrower one more. */
export const CFM_PER_KW_DESIGN=140;
export const CFM_PER_KW_DT_F=Math.round(3160/CFM_PER_KW_DESIGN*10)/10;
export const CFM_PER_KW_WHY=`${CFM_PER_KW_DESIGN} CFM/kW is the design figure, from CFM = 3.16 × W ÷ ΔT(°F) at a ${CFM_PER_KW_DT_F} °F (${Math.round(CFM_PER_KW_DT_F/1.8*10)/10} °C) server temperature rise — an assumption, not a standard`;
export const SUPPLY_SETPOINT_C=22,DEW_POINT_C=9.5,LIGHTING_W_M2=8;
/** Containment leakage: fraction of exhaust that recirculates into server inlets. */
export const LEAKAGE={none:.22,hot:.05,cold:.07} as const;
const BLANKING_LEAK=.12,STRAT_C={none:3,hot:1,cold:1.2} as const;
/** Device thermal limits (max operating inlet / throttle / shutdown component temp), class values from datasheets. */
export const DEVICE_LIMITS={switch:{maxInletC:40,throttleC:95,shutdownC:105},router:{maxInletC:40,throttleC:95,shutdownC:105},firewall:{maxInletC:40,throttleC:95,shutdownC:105},server:{maxInletC:35,throttleC:95,shutdownC:105},power:{maxInletC:45,throttleC:110,shutdownC:120},patch:{maxInletC:60,throttleC:200,shutdownC:200},workstation:{maxInletC:35,throttleC:95,shutdownC:105},ap:{maxInletC:40,throttleC:95,shutdownC:105},phone:{maxInletC:40,throttleC:95,shutdownC:105}} as const;
export const ASHRAE_ALARM={recommendedC:27,A1C:32,A2C:35} as const;

// ───────────────────────────── small math
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
const r1=(n:number)=>Math.round(n*10)/10,r2=(n:number)=>Math.round(n*100)/100,r0=Math.round;
const hash=(s:string)=>{let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0)/4294967295;};
/** Smooth deterministic noise in [-1,1] for a key over time (two blended hashes per minute). */
const noise=(k:string,t:number)=>{const m=Math.floor(t/60),f=t/60-m,a=hash(k+m)*2-1,b=hash(k+(m+1))*2-1;return a+(b-a)*(f*f*(3-2*f));};
/** Diurnal IT utilisation: ~35 % at 04:00, ~80 % at 15:00. */
export function loadProfile(t:number,key='site'):number{const h=(t/3600)%24;return clamp(.575+.225*Math.cos(2*Math.PI*(h-15)/24)+.03*noise(key,t),.05,1);}
/** Outdoor dry-bulb (°C) for economiser hours: 15 ± 8 °C, warmest at 15:00. */
export const outdoorC=(t:number)=>r1(15+8*Math.cos(2*Math.PI*(((t/3600)%24)-15)/24));
/** PSU efficiency vs load fraction (80 PLUS Titanium-like curve). */
export function psuEfficiency(x:number):number{
 const pts:[number,number][]=[[0,.5],[.02,.8],[.1,.9],[.2,.94],[.5,.96],[1,.91],[1.2,.88]];x=clamp(x,0,1.2);
 for(let i=1;i<pts.length;i++)if(x<=pts[i][0]){const [a,ea]=pts[i-1],[b,eb]=pts[i];return ea+(eb-ea)*(x-a)/(b-a);}return .88;
}
/** PSU power factor vs load fraction (active PFC). */
export const psuPowerFactor=(x:number)=>x<=0?0:x<.1?.8+x*1.5:x<.2?.95+(x-.1)*.3:x<.5?.98+(x-.2)*.033:.99;
/** Current THD of active-PFC server PSUs vs load fraction (rises sharply at light load). */
export const thdOf=(x:number)=>x<=0?0:x<.1?30:x<.2?20:x<.35?12:x<.6?8:6;
/** NEMA phase imbalance: max deviation from the average / average, %. */
export function phaseImbalance(p:readonly number[]):number{const avg=p.reduce((a,b)=>a+b,0)/p.length;return avg<=0?0:r1(Math.max(...p.map(x=>Math.abs(x-avg)))/avg*100);}
/** Relative humidity (%) from dry bulb and dew point (Magnus formula). */
export function relHumidity(tC:number,dewC:number):number{const g=(x:number)=>Math.exp(17.62*x/(243.12+x));return r1(clamp(100*g(dewC)/g(tC),0,100));}
/** UPS efficiency vs load fraction (double conversion). */
export const upsEfficiency=(x:number)=>x<=0?0:x<.1?.85+x:x<.25?.95+(x-.1)*.1:Math.min(.97,.965+(x-.25)*.01);
/** Battery runtime (min) at `loadKW` for a string sized `rated` minutes at `ratedKW`.
    An ESTIMATE, not a vendor figure (audit A318): Peukert-style scaling with exponent 1.15, which captures that a
    battery delivers proportionally less energy the harder it is discharged. Real runtime comes from the UPS vendor's
    runtime chart for that model, string and battery age — size a real install from the chart, not from this. */
export const RUNTIME_EXPONENT=1.15;
export const RUNTIME_WHY=`an estimate: Peukert-style scaling (exponent ${RUNTIME_EXPONENT}) from the rated point, not a vendor runtime chart`;
export function batteryRuntimeMin(ratedMin:number,ratedKW:number,loadKW:number):number{if(loadKW<=0)return Infinity;return r1(ratedMin*Math.pow(ratedKW/loadKW,RUNTIME_EXPONENT));}
/** Continuous capacity of a branch circuit: V × A × (√3 for three-phase) × 0.8 (NEC 80 % continuous rule). */
export const circuitKW=(volts:number,amps:number,phases:1|3,derate=.8)=>r2(volts*amps*(phases===3?Math.sqrt(3):1)*derate/1000);

// ───────────────────────────── result types
export type PsuReading={slot:number;feed:'A'|'B';phase:string;outlet:string;ok:boolean;outW:number;inW:number;amps:number;volts:number;pf:number;eff:number;loadPct:number;ratingW:number};
export type DeviceReading={id:string;name:string;rackId:string;unit:number;online:boolean;throttled:boolean;shutdown:boolean;util:number;drawW:number;psus:PsuReading[];
 inletC:number;exhaustC:number;cpuC:number;asicC:number;fans:{slot:number;ok:boolean;pct:number;rpm:number}[];alarms:string[]};
export type OutletReading={id:string;type:'C13'|'C19';phase:string;feed:'A'|'B';device?:string;watts:number;amps:number};
export type RackReading={rackId:string;slotId:string;label:string;hallId:string;row:string;kW:number;feedKW:{A:number;B:number};phaseKW:{A:number[];B:number[]};phaseAmps:{A:number[];B:number[]};imbalancePct:{A:number;B:number};
 pdu:{model:string;kW:number;breakerKW:number;loadPct:{A:number;B:number}};outlets:OutletReading[];sensors:{bottom:number;mid:number;top:number};inletC:number;exhaustC:number;deltaT:number;
 cfmNeeded:number;cfmAvailable:number;rh:number;dewC:number;devices:DeviceReading[];risk:'ok'|'warn'|'A1'|'A2';
 /** Inlet rise from recirculated exhaust (hot-aisle leakage, open U, wrong orientation), K. */recircC:number;blankingMissing:boolean;thdiPct:number;
 liquid?:{cdu?:string;flowRatio?:number;/** Racks moved off a failed CDU: the primary they came from. */failoverFrom?:string;cduOk:boolean;liquidKW:number;flowLpm:number;designFlowLpm:number;supplyC:number;returnC:number;gpuC:number;leak:boolean;throttled:boolean;shutdown:boolean}};
export type CrahReading={id:string;hallId:string;ok:boolean;kW:number;loadPct:number;supplyC:number;returnC:number;cfm:number;fanPct?:number;setpointC?:number};
export type HallReading={id:string;name:string;kW:number;coolingKW:number;capacityKW:number;usedPct:number;supplyC:number;returnC:number;leakage:number;rows:{name:string;kW:number;maxInletC:number}[];hotSpots:string[]};
export type FeedReading={id:string;hallId:string;side:'A'|'B';capacityKW:number;kW:number;pct:number;lost:boolean;tripped:boolean;/** Load that tripped the breaker, %. */tripPct?:number};
export type Alarm={id:string;severity:'info'|'warn'|'critical';source:string;message:string;action:string};
export type Facility={itKW:number;coolingKW:number;upsLossKW:number;distLossKW:number;lightingKW:number;facilityKW:number;pue:number;wueLPerKWh:number;outdoorC:number;economiserPct:number;
 ups:{model:string;units:number;loadPct:number;onBattery:boolean;runtimeMin:number;efficiency:number;healthPct:number;batteryAgeYears:number;blackout:boolean;eco?:boolean;outputV?:number;kW?:number};generator:{units:number;running:boolean;loadKW:number;loadPct:number;fuelHours:number;autoStart?:boolean};utility:boolean;
 chiller?:{model:string;count:number;cop:number;kW:number;loadKW:number;leavingC:number;enteringC:number}};
export type CduReading={id:string;hallId:string;model:string;pumpsOk:number;pumps:number;loadKW:number;loadPct:number;flowLpm:number;supplyC:number;returnC:number;leak:boolean};
export type Telemetry={factors?:Factors;t:number;util:number;racks:RackReading[];halls:HallReading[];crah:CrahReading[];cdus:CduReading[];feeds:FeedReading[];facility:Facility;alarms:Alarm[]};

// ───────────────────────────── helpers
const active=(f:Fault,t:number)=>t>=(f.at??0);
const since=(f:Fault,t:number)=>Math.max(0,t-(f.at??0));
const pduOf=(key?:string):RackPdu=>RACK_PDUS[key??'apc-ap8941']??RACK_PDUS['apc-ap8941'];
/** Outlet layout of a rack PDU: alternating-phase outlets (L1, L2, L3, L1 …) like APC/Raritan/ServerTech 3Φ PDUs,
    so consecutive PSUs land on different phases. */
export function pduOutlets(p:RackPdu):{id:string;type:'C13'|'C19';phase:string}[]{
 const phases=p.phases===1?['L1-L2']:p.volts<300?['L1-L2','L2-L3','L3-L1']:['L1','L2','L3'],out:{id:string;type:'C13'|'C19';phase:string}[]=[];
 const per=(n:number,type:'C13'|'C19')=>{for(let i=0;i<n;i++)out.push({id:`${type}-${i+1}`,type,phase:phases[i%phases.length]});};
 per(p.c13,'C13');per(p.c19,'C19');return out;
}
/** Phase of a real PDU outlet: outlets alternate L1/L2/L3 (or the three line pairs at 208 V). */
const realPhase=(outlet:string,volts:number)=>{const n=Number(/\d+/.exec(outlet)?.[0]??1)-1,ph=volts>300?['L1','L2','L3']:['L1-L2','L2-L3','L3-L1'];return ph[((n%3)+3)%3];};
/** Outlet volts (line-to-neutral for 415 V wye PDUs, line-to-line for 208 V). */
const outletVolts=(p:RackPdu)=>p.volts>300?Math.round(p.volts/Math.sqrt(3)):p.volts;
const deviceMaxCfm=(d:Device)=>Math.max(30,powerProfile(d).maxW*.16);

// ───────────────────────────── core
export function dcimTelemetry(board:Board,site:Site|string,o:DcimOpts):Telemetry{return withBoardCache(board,()=>telemetryCore(board,site,o));}
/** Outlet layout of n rack PDUs per side (pure; cached by PDU model and count — it is the same every tick). */
type Lay={key:string;all:{id:string;type:'C13'|'C19';phase:string}[];C13:{id:string;type:'C13'|'C19';phase:string}[];C19:{id:string;type:'C13'|'C19';phase:string}[];designPick:{id:string;type:'C13'|'C19';phase:string}[]};
const layCache=new Map<string,Lay>();
function outletLayout(pdu:RackPdu,n:number):Lay{
 const k=`${pdu.key}|${pdu.model}|${pdu.c13}|${pdu.c19}|${pdu.phases}|${n}`;let l=layCache.get(k);if(l)return l;
 const all=Array.from({length:n},(_,i)=>pduOutlets(pdu).map(o=>({...o,id:n>1?`${i+1}.${o.id}`:o.id}))).flat();
 const pick:Lay['designPick']=[],seen=new Set<string>();for(const o2 of all.filter(x=>x.type==='C19').concat(all.filter(x=>x.type==='C13'))){const kk=`${o2.id.split('.')[0]}|${o2.phase}`;if(!seen.has(kk)){seen.add(kk);pick.push(o2);}}
 l={key:k,all,C13:all.filter(x=>x.type==='C13'),C19:all.filter(x=>x.type==='C19'),designPick:pick};if(layCache.size>200)layCache.clear();layCache.set(k,l);return l;
}
/** Per-device static facts (power profile, PSU / fan bays, online state) cached across ticks: they only change when the
    device's own fields change (checked with a cheap signature), not with simulated time. Mirrors power.ts devicePower. */
type DevStatic={sig:string;prof:ReturnType<typeof powerProfile>;bays:ReturnType<typeof psuBays>;fan:ReturnType<typeof fanBays>;on:boolean;hashK:number};
const devCache=new WeakMap<Device,DevStatic>();
function devStatic(d:Device):DevStatic{
 const sig=`${d.power}|${d.kind}|${d.modelKey}|${d.reference}|${d.pulledFan}|${d.psus}|${d.hw?JSON.stringify(d.hw):''}`,c=devCache.get(d);if(c&&c.sig===sig)return c;
 const prof=powerProfile(d),bays=psuBays(d).filter(b=>!(b as {blank?:boolean}).blank),fan=fanBays(d),on=devicePower(d,{traffic:0}).actualW>0||(prof.typicalW===0&&prof.maxW===0?false:devicePower(d,{traffic:1}).actualW>0);
 const v={sig,prof,bays,fan,on,hashK:.8+.4*hash(d.id)};devCache.set(d,v);return v;
}
function telemetryCore(board:Board,site:Site|string,o:DcimOpts):Telemetry{
 const s=typeof site==='string'?dcSite(board,site):site,m=readDc(s);
 const empty:Telemetry={t:o.t,util:0,racks:[],halls:[],crah:[],cdus:[],feeds:[],facility:{itKW:0,coolingKW:0,upsLossKW:0,distLossKW:0,lightingKW:0,facilityKW:0,pue:1,wueLPerKWh:0,outdoorC:outdoorC(o.t),economiserPct:0,ups:{model:'',units:0,loadPct:0,onBattery:false,runtimeMin:0,efficiency:0,healthPct:100,batteryAgeYears:0,blackout:false},generator:{units:0,running:false,loadKW:0,loadPct:0,fuelHours:0},utility:true},alarms:[]};
 if(!s||!m)return empty;
 const t=o.t,faults=(o.faults??[]).filter(f=>active(f,t)),util=o.load??loadProfile(t,s.id),alarms:Alarm[]=[],alarm=(a:Alarm)=>alarms.push(a);
 const failedPsu=new Set(faults.filter(f=>f.kind==='psu-fail').map(f=>`${(f as {device:string}).device}#${(f as {slot:number}).slot}`));
 const failedFan=new Map<string,number>();for(const f of faults)if(f.kind==='fan-fail')failedFan.set(f.device,f.slot??1);
 const noBlank=new Set(faults.filter(f=>f.kind==='blanking-removed').map(f=>(f as {rackId:string}).rackId));
 const dark=o._dark,lostSide=(hallId:string,side:'A'|'B')=>Boolean(dark)||faults.some(f=>f.kind==='feed-loss'&&f.side===side&&(!f.hallId||f.hallId===hallId));
 const utilityFault=faults.find(f=>f.kind==='utility-loss') as Extract<Fault,{kind:'utility-loss'}>|undefined;
 const slots=allSlots(m),byRack=new Map<string,Device[]>(),devById=new Map(board.devices.map(d=>[d.id,d])),rackById=new Map(board.racks.map(r=>[r.id,r]));
 for(const d of board.devices)if(d.rack&&deviceUnits(d)>0){const l=byRack.get(d.rack)??[];l.push(d);byRack.set(d.rack,l);}
 // ── pass 1: electrical per device and rack (before thermal throttling)
 type Work={real?:Device[];p:PlacedSlot;n:number;cool:string;devs:Device[];pdu:RackPdu;volts:number;outlets:OutletReading[];dev:DeviceReading[];designW:number};
 const work:Work[]=slots.map(p=>{const all=(p.slot.rackId?byRack.get(p.slot.rackId):undefined)??[],real=all.filter(isPdu),devs=all.filter(d=>!isPdu(d));
  // real PDU devices in the rack (src/service.ts): capacity per side = their input rating; outlets come from the power cords
  const pdu=real.length?((()=>{const a=real.filter(x=>pduFeed(x)==='A'),side=a.length?a:real,pm=PDU_MODELS[side[0].modelKey??'']!;return {...pduOf(p.slot.rackPdu),key:'real',vendor:'',model:side.map(x=>x.name).join(' + '),phases:3 as const,volts:pm.volts,kW:r2(side.reduce((t,x)=>t+(PDU_MODELS[x.modelKey??'']?.inputW??0),0)/1000)};})()):pduOf(p.slot.rackPdu);
  return {...(real.length?{real}:{}),p,n:real.length?1:pdusPerSide(p.slot),cool:slotCooling(p.slot,devs),devs:[...devs].sort((a,b)=>a.unit-b.unit),pdu,volts:outletVolts(pdu),outlets:[],dev:[],designW:devs.length?0:p.slot.kWDesign*1000*(.55+.45*util)};});
 const designOut=new Map<string,OutletReading[]>();
 const electrical=(w:Work,lost:{A:boolean;B:boolean},throttle:Map<string,number>)=>{
  const dual=Boolean(w.p.slot.powerFeedB),lay=outletLayout(w.pdu,w.n),layout={A:lay.all,B:dual?lay.all:[]},used={A:0,B:0},outlets:OutletReading[]=[],devs:DeviceReading[]=[];
  const take=(side:'A'|'B',type:'C13'|'C19')=>{if(side==='B'&&!dual)return layout.B[0];const free=lay[type];const o2=free[used[side]%Math.max(1,free.length)]??lay.all[0];used[side]++;return o2;};
  const orv3=w.p.slot.rackId?rackStandard(rackById.get(w.p.slot.rackId))==='orv3':false;
  for(const d of w.devs){
   const st=devStatic(d),prof=st.prof,u=clamp(o.traffic?.[d.id]??util*st.hashK,0,1),base={actualW:st.on?Math.round((prof.typicalW+(prof.maxW-prof.typicalW)*u)*10)/10:0},th=throttle.get(d.id)??1;
   const bays=st.bays,fan=st.fan,fanFail=failedFan.get(d.id);
   const busbar=prof.feed==='busbar'||(orv3&&prof.feed==='none'&&d.kind==='power');
   let drawW=base.actualW*th;const psuR:PsuReading[]=[];let online=base.actualW>0;
   const cords=w.real?psuFeeds(board,d):undefined,cordOf=(slot:number)=>cords?.find(c=>c.psu===slot);
   const feedOf=(i:number,slot?:number):'A'|'B'=>cords?(cordOf(slot??i+1)?.feed??'A'):dual&&i%2===1?'B':'A';
   if(!busbar&&bays.length){
    const ok=bays.map((b,i)=>({b,i,feed:feedOf(i,b.slot)})).map(x=>({...x,alive:x.b.ok&&!failedPsu.has(`${d.id}#${x.b.slot}`)&&!lost[x.feed]&&(!cords||Boolean(cordOf(x.b.slot)?.fed))}));
    const alive=ok.filter(x=>x.alive),cap=alive.reduce((a,x)=>a+x.b.ratingW,0);
    if(!alive.length||cap<drawW){online=false;drawW=0;}
    for(const x of ok){const share=x.alive&&online?drawW/alive.length:0,lf=share/Math.max(1,x.b.ratingW),eff=share>0?psuEfficiency(lf):0,pf=psuPowerFactor(lf),inW=share>0?share/eff:0;
     const cd=cordOf(x.b.slot),type:'C13'|'C19'=x.b.ratingW>1500?'C19':'C13',out=cords?(cd?.outlet?{id:`${cd.pdu}·${cd.outlet}`,type,phase:realPhase(cd.outlet,w.volts)}:undefined):take(x.feed,type);
     psuR.push({slot:x.b.slot,feed:x.feed,phase:out?.phase??'L1',outlet:out?(cords?out.id:`${x.feed}:${out.id}`):'',ok:x.alive,outW:r1(share),inW:r1(inW),amps:r2(inW/(w.volts*Math.max(.5,pf||1))),volts:w.volts,pf:r2(pf),eff:r2(eff),loadPct:r0(lf*100),ratingW:x.b.ratingW});
     if(out)outlets.push({id:cords?out.id:`${x.feed}:${out.id}`,type,phase:out.phase,feed:x.feed,device:d.id,watts:r1(inW),amps:r2(inW/(w.volts*Math.max(.5,pf||1)))});}
   }else if(busbar){/* 48 V busbar gear: rides the shelf; the shelf's two AC inputs are modelled on A/B */
    const inputs:('A'|'B')[]=dual?['A','B']:['A'],alive=inputs.filter(f=>!lost[f]);if(!alive.length){online=false;drawW=0;}
    for(const f of inputs){const share=alive.includes(f)&&online?drawW/alive.length:0,eff=.97,inW=share/eff,out=take(f,'C19');
     psuR.push({slot:inputs.indexOf(f)+1,feed:f,phase:out?.phase??'L1',outlet:out?`${f}:${out.id}`:'',ok:alive.includes(f),outW:r1(share),inW:r1(inW),amps:r2(inW/w.volts),volts:w.volts,pf:.99,eff,loadPct:0,ratingW:0});
     if(out)outlets.push({id:`${f}:${out.id}`,type:'C19',phase:out.phase,feed:f,device:d.id,watts:r1(inW),amps:r2(inW/w.volts)});}
   }
   const bad=fan.filter(f=>!f.ok).length+(fanFail?1:0),du=deviceUnits(d),maxRpm=du<=1?18000:du<=2?13000:9000,fans=fan.map(f=>{const okf=f.ok&&f.slot!==fanFail,pct=okf&&online?clamp(30+u*30+(bad?40:0),30,100):0;return {slot:f.slot,ok:okf,pct:r0(pct),rpm:r0(pct/100*maxRpm)};});
   devs.push({id:d.id,name:d.name,rackId:d.rack,unit:d.unit,online,throttled:th<1,shutdown:false,util:r2(u),drawW:r1(drawW),psus:psuR,inletC:0,exhaustC:0,cpuC:0,asicC:0,fans,alarms:[]});
  }
  // design-only positions (no devices): one virtual 2-cord load
  // (identical positions share one immutable outlet list per sample: same layout, design load, feeds and losses)
  if(!w.devs.length&&w.designW>0){const dk=`${lay.key}|${dual}|${lost.A}|${lost.B}|${w.designW}|${w.volts}`,hit=designOut.get(dk);if(hit){w.outlets=hit;w.dev=devs;return;}
   const inputs:('A'|'B')[]=dual?['A','B']:['A'],alive=inputs.filter(f=>!lost[f]);
   for(const f of inputs){const pick=lay.designPick;
    const share=alive.includes(f)?w.designW/Math.max(1,alive.length)/Math.max(1,pick.length):0;
    for(const o2 of pick)outlets.push({id:`${f}:${o2.id}`,type:o2.type,phase:o2.phase,feed:f,watts:r1(share/.95),amps:r2(share/.95/w.volts)});}
   designOut.set(dk,outlets);}
  w.outlets=outlets;w.dev=devs;
 };
 const noThrottle=new Map<string,number>();
 const hallLost=(h:DcHall)=>({A:lostSide(h.id,'A'),B:lostSide(h.id,'B')});
 for(const w of work)electrical(w,hallLost(w.p.hall),noThrottle);
 // floor PDU loading, failover and breaker trips (a surviving side > 100 % trips its breaker)
 const feedLoad=()=>{const map=new Map<string,number>();for(const w of work){let a=0,b2=0;for(const ol of w.outlets){if(ol.feed==='A')a+=ol.watts;else b2+=ol.watts;}const ia=w.p.slot.powerFeedA,ib=w.p.slot.powerFeedB;if(ia&&a)map.set(ia,(map.get(ia)??0)+a/1000);if(ib&&b2)map.set(ib,(map.get(ib)??0)+b2/1000);}return map;};
 let fl=feedLoad();const tripped=new Set<string>(),tripPct=new Map<string,number>();
 for(const h of m.halls)for(const p of h.pdus){const cap=(DISTRIBUTION.find(x=>x.key===p.model)?.kva??300)*.9,kw=fl.get(p.id)??0;if(kw>cap){tripped.add(p.id);tripPct.set(p.id,r0(kw/cap*100));}}
 // rack PDU breaker (nameplate = derated kW / 0.8)
 const rackTrip=new Set<string>();
 for(const w of work){let a=0,b2=0;for(const x of w.outlets){if(x.feed==='A')a+=x.watts;else b2+=x.watts;}const lim=w.pdu.kW*w.n/.8+1e-6;if(a/1000>lim)rackTrip.add(`${w.p.slot.id}:A`);if(b2/1000>lim)rackTrip.add(`${w.p.slot.id}:B`);}
 if(tripped.size||rackTrip.size){for(const w of work){const base=hallLost(w.p.hall);
  const lost={A:base.A||tripped.has(w.p.slot.powerFeedA)||rackTrip.has(`${w.p.slot.id}:A`),B:base.B||Boolean(w.p.slot.powerFeedB&&tripped.has(w.p.slot.powerFeedB))||rackTrip.has(`${w.p.slot.id}:B`)};
  if(lost.A!==base.A||lost.B!==base.B)electrical(w,lost,noThrottle);}fl=feedLoad();}
 // ── thermal: hall heat vs working cooling capacity
 const failedCrah=new Map<string,number>();for(const f of faults)if(f.kind==='crah-fail')failedCrah.set(f.id,since(f,t));
 const dewC=faults.filter(f=>f.kind==='humidity-high').reduce((a,f)=>Math.max(a,(f as {dewC:number}).dewC),DEW_POINT_C);
 // generators: enough must start to carry the facility (≈ design IT × 1.4); otherwise the UPS rides on battery until it is exhausted
 const genSpec=GENERATORS.find(g=>g.key===m.electrical.generator.model)??GENERATORS[0],genFail=faults.filter(f=>f.kind==='gen-start-fail').reduce((a,f)=>a+((f as {units?:number}).units??1),0);
 const genAvail=Math.max(0,m.electrical.generator.count-genFail),genNeed=Math.max(1,Math.ceil(slots.reduce((a,p)=>a+p.slot.kWDesign,0)*1.4/genSpec.kW));
 const autoStart=sp<boolean>(m,'generator','generator','autoStart'),utilityDown=Boolean(utilityFault),genStart=utilityFault?.startS??12,genOn=utilityDown&&autoStart&&since(utilityFault!,t)>=genStart&&genAvail>=genNeed;
 const ageYears=faults.filter(f=>f.kind==='battery-aging').reduce((a,f)=>Math.max(a,(f as {years:number}).years),0);
 const chwsC=sp<number>(m,'chiller','chiller','leavingC'),supplyBase=new Map<string,number>(),fanOf=new Map(m.halls.flatMap(h=>h.crah.map(u=>[u.id,sp<number>(m,u.id,'crah','fanPct')] as [string,number])));
 const crahOut:CrahReading[]=[],hallOut:HallReading[]=[],rackOut:RackReading[]=[];
 const hallState=new Map<string,{supply:number;leak:number;cfmRatio:number;failNear:{x:number;y:number;since:number}[];tripped:boolean;trippedForS:number}>();
 for(const h of m.halls){
  const ws=work.filter(w=>w.p.hall===h),itKW=ws.reduce((a,w)=>a+w.outlets.reduce((b,x)=>b+x.watts,0),0)/1000;
  const liquid=(c?:string,rd?:boolean)=>liquidFraction(c,rd);
  const airKW=ws.reduce((a,w)=>a+w.outlets.reduce((b,x)=>b+x.watts,0)/1000*(1-liquid(w.cool,w.p.slot.liquid?.rdhx)),0)*1.02;
  // CRAHs stop during a utility outage until generators pick up (fans restart ~30 s after transfer)
  const crahDown=utilityDown&&!(genOn&&since(utilityFault!,t)>=genStart+30);
  const units=h.crah.map(u=>{const spec=COOLING_UNITS[u.model],ok=!failedCrah.has(u.id)&&!crahDown,fan=sp<number>(m,u.id,'crah','fanPct'),set=(m.setpoints?.[u.id]?.supplyC as number|undefined)??h.supplyC??SUPPLY_SETPOINT_C;return {u,spec,ok,fan,set};}),cap=units.filter(x=>x.ok).reduce((a,x)=>a+x.u.kW,0);
  // supply air: mean of the running units' setpoints, never below chilled water + ≈ 8 K coil approach
  const runSet=units.filter(x=>x.ok),baseSupply=Math.max(chwsC+8,runSet.length?runSet.reduce((a,x)=>a+x.set,0)/runSet.length:(h.supplyC??SUPPLY_SETPOINT_C));supplyBase.set(h.id,baseSupply);
  const cfmAvail=units.filter(x=>x.ok).reduce((a,x)=>a+(x.spec?.cfm??x.u.kW*150)*x.fan/100,0),cfmNeed=airKW*CFM_PER_KW_DESIGN;
  // room temperature drift when heat exceeds cooling: dT/dt = (Q − C)/(m·cp), effective thermal mass ≈ 8× the air volume
  const vol=h.w*h.d*h.ceilingM,massKJ=vol*RHO*CP*8,deficit=Math.max(0,airKW-cap);
  const outageS=Math.max(0,...[...failedCrah.values()],crahDown?since(utilityFault!,t):0);
  // Energy balance: the room warms at deficit/mass until IT trips on inlet temperature (≈ 40 °C for servers), then the
  // heat source is gone and the room relaxes toward ambient (τ ≈ 30 min). Devices stay off after a thermal trip.
  const rate=deficit/massKJ,tripRise=Math.max(4,40-baseSupply),tTrip=rate>0?tripRise/rate:Infinity,elapsed=Math.max(60,outageS);
  const trippedHall=deficit>0&&elapsed>tTrip;
  const rise=deficit<=0?0:trippedHall?Math.max(3,tripRise*Math.exp(-(elapsed-tTrip)/1800)):Math.min(25,rate*elapsed);
  const supply=dark?r1(baseSupply+3+6*Math.exp(-dark.sinceS/1800)):r1(baseSupply+rise),leak=LEAKAGE[h.containment];
  const cfmRatio=cfmNeed>0?cfmAvail/cfmNeed:2;
  const failNear=units.filter(x=>failedCrah.has(x.u.id)).map(x=>({x:x.u.x,y:x.u.y,since:failedCrah.get(x.u.id)!}));
  hallState.set(h.id,{supply,leak,cfmRatio,failNear,tripped:trippedHall,trippedForS:trippedHall?elapsed-tTrip:0});
  const dT=cfmAvail>0?airKW/(RHO*CP*cfmAvail*M3S_PER_CFM):0;
  for(const x of units){const share=x.ok&&cap>0?airKW*x.u.kW/cap:0;crahOut.push({id:x.u.id,hallId:h.id,ok:x.ok,kW:r1(share),loadPct:r0(share/x.u.kW*100),supplyC:x.ok?r1(Math.max(chwsC+8,x.set)+(supply-baseSupply)):r1(supply+dT),returnC:r1(supply+dT*(1+leak)+(h.containment==='none'?0:1.5)),cfm:x.ok?r0((x.spec?.cfm??x.u.kW*150)*x.fan/100):0,fanPct:x.ok?x.fan:0,setpointC:x.set});}
  hallOut.push({id:h.id,name:h.name,kW:r1(itKW),coolingKW:r1(airKW),capacityKW:cap,usedPct:cap?r0(airKW/cap*100):999,supplyC:supply,returnC:r1(supply+dT+leak*dT),leakage:leak,rows:[],hotSpots:[]});
  if(trippedHall)alarm({id:`cool-${h.id}`,severity:'critical',source:h.name,message:`${h.name}: no cooling — IT tripped on inlet temperature ${r0((elapsed-tTrip)/60)} min ago; room relaxing toward ambient (${supply} °C).`,action:'Restore cooling (CRAH power / generators) before restarting equipment.'});
  else if(deficit>0)alarm({id:`cool-${h.id}`,severity:'critical',source:h.name,message:`Cooling deficit ${r1(deficit)} kW: ${h.name} supply air rising ≈${r2(deficit*60/massKJ)} °C/min (now ${supply} °C).`,action:'Restore the failed CRAH / power, shed load, or open emergency ventilation.'});
 }
 // ── per rack thermal + device temps (+ throttling pass)
 const throttle=new Map<string,number>();
 const thermal=(w:Work)=>{
  const hs=hallState.get(w.p.hall.id)!,r=w.p.rect,kW=w.outlets.reduce((a,x)=>a+x.watts,0)/1000,cool=w.cool;
  const airFrac=1-liquidFraction(cool,w.p.slot.liquid?.rdhx),airKW=kW*airFrac;
  const tileCfm=tileCfmPerRack(w.p.hall),cfmNeeded=r0(kW*CFM_PER_KW_DESIGN*Math.max(.2,airFrac)),cfmRoom=cfmNeeded*Math.min(1.5,hs.cfmRatio)*(w.p.hall.containment==='none'?.85:1),cfmAvailable=r0(tileCfm!==undefined?Math.min(cfmRoom,tileCfm):cfmRoom);
  // raised floor: a rack drawing more than its tiles deliver pulls the shortfall from the room / hot aisle over the top
  const tileShort=tileCfm!==undefined&&cfmNeeded>0&&airKW>.05?clamp(1-tileCfm/cfmNeeded,0,1):0;
  const dT=airKW>0?airKW/(RHO*CP*Math.max(1,cfmNeeded)*M3S_PER_CFM):0;
  let leak=hs.leak+(noBlank.has(w.p.slot.rackId??'')?BLANKING_LEAK:0)+(w.p.slot.blanking===false||rackById.get(w.p.slot.rackId??'')?.blanking===false?BLANKING_LEAK*.6:0);
  if(w.p.slot.orientation==='front-hot')leak+=.6;
  const anyCool=hs.cfmRatio>0&&!hs.tripped,starve=(anyCool&&hs.cfmRatio<1?(1-hs.cfmRatio)*6:0)+(anyCool?tileShort*Math.min(8,dT*.6+2):0),maxAir=COOLING_TYPES[w.p.hall.coolingType].maxRackKW,over=cool==='air'&&kW>maxAir?(kW-maxAir)*.6:0;
  let near=0;if(anyCool){for(const f of hs.failNear){const dist=Math.hypot(r.x-f.x,r.y-f.y);near+=Math.max(0,1-dist/12)*Math.min(3,1+f.since/300);}near=Math.min(4,near);}
  const inlet=hs.tripped?r1(hs.supply):r1(hs.supply+clamp(leak,0,.8)*dT/(1-clamp(leak,0,.8))+starve+over+near),strat=STRAT_C[w.p.hall.containment];
  const sensors={bottom:r1(inlet-.4),mid:inlet,top:r1(inlet+strat+leak*dT*.5)},exhaust=r1(inlet+dT);
  const units=rackById.get(w.p.slot.rackId??'')?.units??42;
  for(const d of w.dev){const dv=devById.get(d.id)!,pos=clamp((d.unit-1)/Math.max(1,units-1),0,1),devIn=r1(sensors.bottom+(sensors.top-sensors.bottom)*pos);
   const badFans=d.fans.filter(f=>!f.ok).length,flow=deviceMaxCfm(dv)*Math.max(.3,(d.fans.length?d.fans.filter(f=>f.ok).reduce((a,f)=>a+f.pct,0)/d.fans.length/100:.6));
   const ddT=d.drawW>0?d.drawW/1000/(RHO*CP*flow*M3S_PER_CFM):0,lim=DEVICE_LIMITS[dv.kind];
   d.inletC=devIn;d.exhaustC=r1(devIn+Math.min(30,ddT));d.cpuC=d.online?r0(devIn+16+8*d.util+7*badFans):devIn;d.asicC=d.online?r0(devIn+24+14*d.util+11*badFans):devIn;
   const hot=Math.max(d.cpuC,d.asicC);
   if(d.online&&hs.tripped&&dv.kind!=='patch'){d.shutdown=true;d.online=false;d.alarms.push(`Thermal trip ${r0(hs.trippedForS/60)} min ago — stays off until cooling is restored and it is restarted`);}
   else if(d.online&&(hot>=lim.shutdownC||devIn>=lim.maxInletC+5)){d.shutdown=true;d.online=false;d.alarms.push(`Thermal shutdown (${hot>=lim.shutdownC?`${hot} °C ≥ ${lim.shutdownC} °C`:`inlet ${devIn} °C`})`);}
   else if(d.online&&(hot>=lim.throttleC||devIn>lim.maxInletC)){throttle.set(d.id,.8);d.alarms.push(`Throttling (${hot} °C ≥ ${lim.throttleC} °C)`);}
   if(d.asicC>=85&&d.online)d.alarms.push(`ASIC ${d.asicC} °C above warning (85 °C)`);
  }
  return {kW,inlet,sensors,exhaust,dT,cfmNeeded,cfmAvailable,recirc:r1(clamp(leak,0,.8)*dT/(1-clamp(leak,0,.8))),blankMissing:noBlank.has(w.p.slot.rackId??'')||w.p.slot.blanking===false||rackById.get(w.p.slot.rackId??'')?.blanking===false};
 };
 let th=work.map(thermal);
 // throttled/shut devices draw less: one re-pass of electrical then thermal for affected racks
 const shut=new Set(work.flatMap(w=>w.dev.filter(d=>d.shutdown).map(d=>d.id)));
 for(const id of shut)throttle.set(id,0);
 if(throttle.size){work.forEach((w,i)=>{if(!w.devs.some(d=>throttle.has(d.id)))return;const keepShut=new Set(w.dev.filter(d=>d.shutdown).map(d=>d.id)),keepAl=new Map(w.dev.map(d=>[d.id,d.alarms]));
  const base=hallLost(w.p.hall);electrical(w,{A:base.A||tripped.has(w.p.slot.powerFeedA),B:base.B||Boolean(w.p.slot.powerFeedB&&tripped.has(w.p.slot.powerFeedB))},throttle);
  th[i]=thermal(w);for(const d of w.dev){if(keepShut.has(d.id)){d.shutdown=true;d.online=false;d.drawW=0;}d.alarms=[...new Set([...(keepAl.get(d.id)??[]),...d.alarms])];}});fl=feedLoad();}
 work.forEach((w,i)=>{const x=th[i],names=w.pdu.phases===1?['L1-L2']:w.pdu.volts<300?['L1-L2','L2-L3','L3-L1']:['L1','L2','L3'],acc={A:names.map(()=>0),B:names.map(()=>0)};
  for(const o2 of w.outlets){const k=names.indexOf(o2.phase);if(k>=0)acc[o2.feed][k]+=o2.watts/1000;}
  const pA=acc.A,pB=acc.B,amps=(p:number[])=>p.map(k=>r1(k*1000/w.volts));
  const fA=pA.reduce((a,b)=>a+b,0),fB=pB.reduce((a,b)=>a+b,0),risk:RackReading['risk']=x.inlet>ASHRAE_ALARM.A2C?'A2':x.inlet>ASHRAE_ALARM.A1C?'A1':x.inlet>ASHRAE_ALARM.recommendedC?'warn':'ok';
  const psuL=w.dev.flatMap(d=>d.psus.filter(p=>p.ok&&p.ratingW>0)),thd=psuL.length?psuL.reduce((a,p)=>a+thdOf(p.loadPct/100)*p.inW,0)/Math.max(1,psuL.reduce((a,p)=>a+p.inW,0)):thdOf(.45);
  rackOut.push({recircC:x.recirc,blankingMissing:x.blankMissing,thdiPct:r1(thd),rackId:w.p.slot.rackId??'',slotId:w.p.slot.id,label:w.p.slot.label??w.p.slot.id,hallId:w.p.hall.id,row:w.p.row.name,kW:r2(fA+fB),feedKW:{A:r2(fA),B:r2(fB)},phaseKW:{A:pA.map(r2),B:pB.map(r2)},phaseAmps:{A:amps(pA),B:amps(pB)},
   imbalancePct:{A:w.pdu.phases===3?phaseImbalance(pA):0,B:w.pdu.phases===3&&w.p.slot.powerFeedB?phaseImbalance(pB):0},pdu:{model:`${w.n>1?`${w.n} × `:''}${w.pdu.vendor} ${w.pdu.model}`,kW:r2(w.pdu.kW*w.n),breakerKW:r2(w.pdu.kW*w.n/.8),loadPct:{A:r0(fA/(w.pdu.kW*w.n)*100),B:r0(fB/(w.pdu.kW*w.n)*100)}},
   outlets:w.outlets,sensors:x.sensors,inletC:x.inlet,exhaustC:x.exhaust,deltaT:r1(x.dT),cfmNeeded:x.cfmNeeded,cfmAvailable:x.cfmAvailable,rh:relHumidity(x.inlet,dewC),dewC,devices:w.dev,risk});
 });
 // ── liquid loops (TCS): CDU pumps, flow, supply/return, GPU cold-plate temperature, throttling and shutdown
 const cduOut:CduReading[]=[],fwsRise=faults.filter(f=>f.kind==='fws-high').reduce((a,f)=>a+(f as {deltaC:number}).deltaC,0);
 const leakRack=new Set(faults.filter(f=>f.kind==='leak'&&f.rackId).map(f=>(f as {rackId:string}).rackId)),leakCdu=new Set(faults.filter(f=>f.kind==='leak'&&f.cdu).map(f=>(f as {cdu:string}).cdu));
 const leakSince=(rk:string,cdu?:string)=>{const f=faults.find(x=>x.kind==='leak'&&((x.rackId&&x.rackId===rk)||(x.cdu&&x.cdu===cdu)));return f?since(f,t):0;};
 for(const h of m.halls)for(const c of h.cdus??[]){const spec=CDUS[c.model],pumps=spec?.pumps??2,pf=faults.filter(f=>f.kind==='cdu-pump-fail'&&f.id===c.id).reduce((a,f)=>a+((f as {pumps?:number}).pumps??1),0),ok=Math.max(0,pumps-pf);
  cduOut.push({id:c.id,hallId:h.id,model:spec?`${spec.vendor} ${spec.model}`:c.model,pumpsOk:ok,pumps,loadKW:0,loadPct:0,flowLpm:0,supplyC:30,returnC:30,leak:leakCdu.has(c.id)});}
 const slotById=new Map(slots.map(p=>[p.slot.id,p]));
 const coolBySlot=new Map(work.map(w=>[w.p.slot.id,w.cool]));
 // N+1 failover: racks on a failed CDU move to a working CDU (same row first, then same hall) with spare capacity.
 const cduKW=new Map(m.halls.flatMap(h=>(h.cdus??[]).map(c=>[c.id,c.kW] as [string,number]))),cduRow=new Map(m.halls.flatMap(h=>(h.cdus??[]).map(c=>[c.id,c.row] as [string,string|undefined])));
 const works=(c?:CduReading)=>Boolean(c&&c.pumpsOk>0&&!c.leak),serve=new Map<string,{cdu?:CduReading;failover?:string}>(),liq:{r:RackReading;kw:number;primary?:CduReading}[]=[];
 for(const r of rackOut){const p=slotById.get(r.slotId)!,cl=coolBySlot.get(r.slotId)??'air',frac=liquidFraction(cl,p.slot.liquid?.rdhx);if(!frac||cl==='rdhx'||cl==='air')continue;liq.push({r,kw:r.kW*frac,primary:cduOut.find(c=>c.id===p.slot.liquid?.cdu)});}
 for(const x of liq)if(works(x.primary)){x.primary!.loadKW+=x.kw;serve.set(x.r.slotId,{cdu:x.primary});}
 const failoverS=20;
 // flow imbalance (clogged strainer / mis-set balancing valve): the starved rack loses pct %, the others on the CDU share the surplus
 const imbF=faults.filter(f=>f.kind==='flow-imbalance') as Extract<Fault,{kind:'flow-imbalance'}>[];
 const imbOf=(slotId:string,rackId:string,cduId?:string)=>{let k=1;for(const f of imbF){if(f.rackId&&f.rackId===rackId)k*=1-f.pct/100;
   else if(f.cdu&&f.cdu===cduId){const mates=liq.filter(x=>(serve.get(x.r.slotId)?.cdu?.id??x.primary?.id)===cduId).map(x=>x.r.slotId).sort(),last=mates.at(-1);k*=slotId===last?1-f.pct/100:1+f.pct/100/Math.max(1,mates.length-1);}}return k;};
 for(const x of liq)if(!serve.has(x.r.slotId)){const p=slotById.get(x.r.slotId)!,row=p.row.name;
  const cands=cduOut.filter(c=>c.hallId===p.hall.id&&works(c)&&c!==x.primary).sort((a,b)=>(cduRow.get(a.id)===row?0:1)-(cduRow.get(b.id)===row?0:1)||(a.loadKW/(cduKW.get(a.id)??1))-(b.loadKW/(cduKW.get(b.id)??1)));
  const to=cands.find(c=>c.loadKW+x.kw<=(cduKW.get(c.id)??0)+1e-6);
  if(to){to.loadKW+=x.kw;serve.set(x.r.slotId,{cdu:to,failover:x.primary?.id});}else serve.set(x.r.slotId,{...(x.primary?{failover:x.primary.id}:{})});}
 for(const c of cduOut){const cap=cduKW.get(c.id)??1;c.loadKW=r1(c.loadKW);c.loadPct=r0(c.loadKW/cap*100);c.supplyC=r1(sp<number>(m,c.id,'cdu','supplyC')+fwsRise+Math.max(0,c.loadKW/cap-1)*8);c.returnC=c.supplyC;}
 for(const r of rackOut){const p=slotById.get(r.slotId)!,cl=coolBySlot.get(r.slotId)??'air',frac=liquidFraction(cl,p.slot.liquid?.rdhx);if(!frac||cl==='rdhx'||cl==='air')continue;
  const sv=serve.get(r.slotId)??{},cdu=sv.cdu,primary=cduOut.find(c=>c.id===p.slot.liquid?.cdu),liqKW=r.kW*frac,design=flowLpm(p.slot.kWDesign*frac);
  const pumpF=faults.find(f=>f.kind==='cdu-pump-fail'&&f.id===(sv.failover??cdu?.id)),leakF=leakRack.has(r.rackId);
  const sinceFail=leakF?leakSince(r.rackId,cdu?.id):pumpF?since(pumpF,t):sv.failover&&primary?.leak?leakSince(r.rackId,primary.id):Math.max(60,t);
  const transferring=Boolean(sv.failover&&cdu&&sinceFail<failoverS);
  const leak=leakF||Boolean(primary?.leak&&!cdu),ratio=!cdu||leakF||transferring?0:imbOf(r.slotId,r.rackId,cdu.id),flow=r1(design*ratio*(cdu?sp<number>(m,cdu.id,'cdu','flowPct')/100:1)),supply=cdu?.supplyC??30;
  const el=transferring||!cdu||leakF?sinceFail:Math.max(60,t);
  const ret=r1(ratio>0?supply+liqKW/(LIQUID.tcsRho/1000*LIQUID.tcsCp*Math.max(1,flow)/60):supply+Math.min(55,liqKW*el/120));
  const gpu=r0(ret+12),shutdown=gpu>=LIQUID.gpuThrottleC+12||ret>LIQUID.coldPlateMaxReturnC+5,throttled=!shutdown&&gpu>=LIQUID.gpuThrottleC;
  if(shutdown||throttled){const k=shutdown?(1-frac)*.3:.7;r.kW=r2(r.kW*k);r.feedKW={A:r2(r.feedKW.A*k),B:r2(r.feedKW.B*k)};r.phaseKW={A:r.phaseKW.A.map(x=>r2(x*k)),B:r.phaseKW.B.map(x=>r2(x*k))};
   for(const d of r.devices){if(shutdown){d.online=false;d.shutdown=true;d.drawW=0;d.alarms.push(`Liquid cooling lost: GPU ${gpu} °C — emergency shutdown`);}else{d.throttled=true;d.drawW=r1(d.drawW*.7);d.alarms.push(`GPU ${gpu} °C ≥ ${LIQUID.gpuThrottleC} °C: power capped`);}}}
  if(cdu){cdu.flowLpm=r0(cdu.flowLpm+flow);cdu.returnC=Math.max(cdu.returnC,ret);}
  r.liquid={flowRatio:r2(ratio),...(cdu?{cdu:cdu.id}:{}),...(sv.failover&&cdu?{failoverFrom:sv.failover}:{}),cduOk:Boolean(cdu&&cdu.pumpsOk>0&&!cdu.leak),liquidKW:r1(liqKW),flowLpm:flow,designFlowLpm:design,supplyC:supply,returnC:ret,gpuC:gpu,leak,throttled,shutdown};
 }
 const L=(id:string)=>labelOf(m,id);
 for(const c of cduOut){const moved=rackOut.filter(r=>r.liquid?.failoverFrom===c.id),stranded=liq.filter(x=>x.primary?.id===c.id&&!serve.get(x.r.slotId)?.cdu).map(x=>x.r.label),to=[...new Set(moved.map(r=>r.liquid!.cdu!))].map(L);
  if(!works(c)&&(c.pumpsOk===0||c.leak))alarm({id:`cdu-down-${c.id}`,severity:stranded.length?'critical':'warn',source:L(c.id),message:`${L(c.id)} ${c.leak?'isolated (leak)':'down (no pumps)'}: ${moved.length} rack(s) failed over to ${to.join(', ')||'—'}${stranded.length?`; ${stranded.length} rack(s) have no spare CDU capacity (${stranded.slice(0,6).join(', ')})`:''}.`,action:stranded.length?'Shed GPU load or bring another CDU online; stranded racks throttle within seconds.':'Repair the CDU; the spare is now carrying the load (no redundancy left).'});
  else if(c.pumpsOk<c.pumps)alarm({id:`cdu-pump-${c.id}`,severity:'warn',source:L(c.id),message:`${L(c.id)}: pump failed (${c.pumpsOk}/${c.pumps} running) — no pump redundancy.`,action:'Replace the pump; the remaining pump carries 100 % flow.'});
  if(c.leak)alarm({id:`cdu-leak-${c.id}`,severity:'critical',source:L(c.id),message:`Leak detected at ${L(c.id)}: isolation valves closed.`,action:'Dispatch with spill kit; switch racks to the spare CDU; inspect quick-disconnects.'});
  if(c.loadPct>100)alarm({id:`cdu-over-${c.id}`,severity:'warn',source:L(c.id),message:`${L(c.id)} at ${c.loadPct} % — TCS supply ${c.supplyC} °C.`,action:'Move racks to another CDU or add one.'});}
 for(const r of rackOut)if(r.liquid){const L=r.liquid;
  if(L.leak&&!cduOut.find(c=>c.id===L.cdu)?.leak)alarm({id:`leak-${r.slotId}`,severity:'critical',source:r.label,message:`Leak detected in rack ${r.label}: rack manifold isolated, GPU ${L.gpuC} °C.`,action:'Isolate power to the affected trays, clean up, replace the failed hose/QD.'});
  if(L.shutdown)alarm({id:`liq-shut-${r.slotId}`,severity:'critical',source:r.label,message:`${r.label}: liquid-cooled rack shut down (return ${L.returnC} °C).`,action:'Restore CDU flow before power-on.'});
  else if(L.throttled)alarm({id:`liq-thr-${r.slotId}`,severity:'warn',source:r.label,message:`${r.label}: GPUs throttling (${L.gpuC} °C, return ${L.returnC} °C).`,action:'Check CDU flow and facility-water temperature.'});
  else if(L.returnC>L.supplyC+LIQUID.designDeltaT+5||L.returnC>50)alarm({id:`liq-ret-${r.slotId}`,severity:'warn',source:r.label,message:`${r.label}: high TCS return ${L.returnC} °C (supply ${L.supplyC} °C).`,action:'Raise flow / lower FWS supply.'});}
 if(fwsRise>0)alarm({id:'fws-high',severity:fwsRise>=8?'critical':'warn',source:'Facility water',message:`Facility water supply +${fwsRise} K: TCS supply ${30+fwsRise} °C.`,action:'Check chillers / dry coolers and the FWS valves.'});
 for(const h of hallOut){const rs=rackOut.filter(r=>r.hallId===h.id);h.kW=r1(rs.reduce((a,r)=>a+r.kW,0));
  h.rows=[...new Set(rs.map(r=>r.row))].map(n=>({name:n,kW:r1(rs.filter(r=>r.row===n).reduce((a,r)=>a+r.kW,0)),maxInletC:Math.max(...rs.filter(r=>r.row===n).map(r=>r.inletC))}));
  const avg=rs.reduce((a,r)=>a+r.inletC,0)/Math.max(1,rs.length);h.hotSpots=rs.filter(r=>r.inletC>ASHRAE_ALARM.recommendedC||r.inletC>avg+3).map(r=>r.label);}
 // feeds
 const feeds:FeedReading[]=m.halls.flatMap(h=>h.pdus.map(p=>{const cap=r1((DISTRIBUTION.find(x=>x.key===p.model)?.kva??300)*.9),kw=fl.get(p.id)??0;return {id:p.id,hallId:h.id,side:p.side,capacityKW:cap,kW:r1(kw),pct:r0(kw/cap*100),lost:lostSide(h.id,p.side),tripped:tripped.has(p.id),...(tripPct.has(p.id)?{tripPct:tripPct.get(p.id)}:{})};}));
 // ── facility
 const itKW=r1(rackOut.reduce((a,r)=>a+r.kW,0)),tp=TOPOLOGIES[m.electrical.topology],ups=UPS_UNITS.find(u=>u.key===m.electrical.ups.model)??UPS_UNITS[0];
 const upsActive=Math.max(1,tp.multiplier===2?Math.floor(m.electrical.ups.count/2):m.electrical.ups.count),anyFeedLost=feeds.some(f=>f.lost);
 const perSide=tp.multiplier===2&&!anyFeedLost?itKW/2:itKW,upsFrac=perSide/(upsActive*upsUnitKW(m.electrical)),ecoMode=sp<boolean>(m,'ups','ups','eco')&&!utilityDown,upsEff=ecoMode&&upsFrac>0?.99:upsEfficiency(upsFrac),upsLoss=r1(itKW*(1/Math.max(.5,upsEff)-1));
 const health=ups.battery==='Li-ion'?Math.max(.6,1-.02*ageYears):ups.battery==='flywheel'?1:Math.max(.4,1-.06*ageYears);
 const untested=sp<string>(m,'ups','ups','batteryTest')==='off',runtime=r1(Math.min(999,batteryRuntimeMin(ups.runtimeMin,upsActive*upsUnitKW(m.electrical),Math.max(perSide,.01))*health*(untested?.85:1))),blackout=utilityDown&&!genOn&&since(utilityFault!,t)/60>runtime,onBattery=utilityDown&&!genOn&&!blackout;
 const ch=CHILLERS.find(c=>c.key===m.mechanical.chiller.model)??CHILLERS[0],eco=ECONOMISERS.find(e=>e.key===m.mechanical.economiser),out=outdoorC(t);
 const supAvg=supplyBase.size?[...supplyBase.values()].reduce((a,b)=>a+b,0)/supplyBase.size:SUPPLY_SETPOINT_C,chwsEff=sp<boolean>(m,'chiller','chiller','chwReset')?Math.min(18,Math.max(chwsC,supAvg-8)):chwsC,copAdj=r2(ch.cop*(1+.03*(chwsEff-7))),ecoPct=eco&&eco.key!=='none'?clamp((supAvg-4-out)/8,0,1)*(eco.freeHoursPct/100)*1.3:0;
 const heat=hallOut.reduce((a,h)=>a+h.coolingKW,0)+itKW*0+upsLoss,liquidHeat=rackOut.reduce((a,r)=>a,0)+Math.max(0,itKW-hallOut.reduce((a,h)=>a+h.coolingKW,0)/1.02);
 const crahFans=crahOut.filter(c=>c.ok).reduce((a,c)=>a+.015*Math.max(c.kW,COOLING_UNITS[m.halls.find(h=>h.id===c.hallId)!.crah.find(x=>x.id===c.id)!.model]?.kW*.3||0)*Math.pow((fanOf.get(c.id)??100)/100,3),0);
 const chillerKW=(heat+liquidHeat)*(1-Math.min(1,ecoPct))/copAdj,pumps=(heat+liquidHeat)*.03;
 const coolingKW=r1(crahFans+chillerKW+pumps),distLoss=r1(itKW*.015),area=m.halls.reduce((a,h)=>a+h.w*h.d,0),lighting=r1(area*LIGHTING_W_M2/1000*(m.facility?.lighting.occupancySensors===false?1:.35));
 const facilityKW=r1(itKW+coolingKW+upsLoss+distLoss+lighting),pue=itKW>0?r2(facilityKW/itKW):0;
 const wue=ch.kind==='water-cooled'?r2(1.8*(heat+liquidHeat)*(1-ecoPct*.5)/Math.max(1,itKW)):0;
 const gen=GENERATORS.find(g=>g.key===m.electrical.generator.model)??GENERATORS[0],genActive=Math.max(1,tp.multiplier===2?Math.floor(m.electrical.generator.count/2):m.electrical.generator.count);
 const genLoad=genOn?facilityKW:0,genFrac=genLoad/(genActive*gen.kW);
 const facility:Facility={itKW,coolingKW,upsLossKW:upsLoss,distLossKW:distLoss,lightingKW:lighting,facilityKW,pue,wueLPerKWh:wue,outdoorC:out,economiserPct:r0(Math.min(1,ecoPct)*100),
  ups:{healthPct:r0(health*100),batteryAgeYears:ageYears,blackout,model:`${ups.vendor} ${ups.model}`,units:m.electrical.ups.count,loadPct:r0(upsFrac*100),onBattery,runtimeMin:runtime,efficiency:r2(upsEff),eco:ecoMode,outputV:Number(sp<string>(m,'ups','ups','outputV')),kW:r1(itKW)},
  generator:{units:m.electrical.generator.count,running:genOn,loadKW:r1(genLoad),loadPct:r0(genFrac*100),fuelHours:r1(gen.tankL*genActive/(gen.burnLph*genActive*(.25+.75*Math.max(genFrac,.3)))),autoStart},utility:!utilityDown,
  chiller:{model:ch.label,count:m.mechanical.chiller.count,cop:copAdj,kW:r1(chillerKW),loadKW:r1((heat+liquidHeat)*(1-Math.min(1,ecoPct))),leavingC:r1(chwsEff),enteringC:r1(chwsEff+5.5*Math.min(1.2,(heat+liquidHeat)/Math.max(1,ch.tons*3.517*m.mechanical.chiller.count)))}};
 if(facility.ups.blackout&&!dark)return dcimTelemetry(board,site,{...o,_dark:{sinceS:since(utilityFault!,t)-facility.ups.runtimeMin*60,runtimeMin:facility.ups.runtimeMin}});
 // operator setpoints & alarm thresholds (setpoints.ts)
 for(const c of crahOut){if(!c.ok)continue;const rh=sp<number>(m,c.id,'crah','returnHighC'),sh=sp<number>(m,c.id,'crah','supplyHighC');
  if(c.returnC>rh)alarm({id:`thr-ret-${c.id}`,severity:'warn',source:L(c.id),message:`${L(c.id)} return air ${c.returnC} °C above its ${rh} °C threshold.`,action:'Check recirculation, containment and fan speed.'});
  if(c.supplyC>sh)alarm({id:`thr-sup-${c.id}`,severity:'warn',source:L(c.id),message:`${L(c.id)} supply air ${c.supplyC} °C above its ${sh} °C threshold.`,action:'Lower the supply setpoint or check chilled water.'});
  if((c.fanPct??100)<100&&hallState.get(c.hallId)!.cfmRatio<1)alarm({id:`fan-${c.id}`,severity:'warn',source:L(c.id),message:`${L(c.id)} fans at ${c.fanPct} %: hall airflow ${r0(hallState.get(c.hallId)!.cfmRatio*100)} % of IT demand — racks starve.`,action:'Raise the fan speed setpoint.'});}
 for(const h of m.halls){const set=supplyBase.get(h.id);const asked=h.crah.map(u=>(m.setpoints?.[u.id]?.supplyC as number|undefined)).filter((x):x is number=>x!==undefined);if(set!==undefined&&asked.some(x=>x<chwsC+8))alarm({id:`chws-${h.id}`,severity:'warn',source:h.name,message:`${h.name}: supply setpoint below chilled water ${chwsC} °C + 8 K coil approach — CRAHs can only reach ${r1(chwsC+8)} °C.`,action:'Lower the chiller leaving-water setpoint or raise the supply setpoint.'});}
 for(const c of cduOut){const thr=sp<number>(m,c.id,'cdu','returnHighC');if(c.returnC>thr)alarm({id:`thr-cdu-${c.id}`,severity:'warn',source:L(c.id),message:`${L(c.id)} TCS return ${c.returnC} °C above its ${thr} °C threshold.`,action:'Raise pump flow or lower the supply setpoint.'});
  if(c.supplyC<dewC+2&&c.pumpsOk>0)alarm({id:`dew-cdu-${c.id}`,severity:'critical',source:L(c.id),message:`${L(c.id)} supply ${c.supplyC} °C is within 2 K of the dew point ${dewC} °C — condensation on cold plates.`,action:'Raise the TCS supply setpoint above dew point + 2 K.'});}
 {const thr=sp<number>(m,'ups','ups','loadHighPct'),tgt=sp<number>(m,'ups','ups','runtimeTargetMin');if(facility.ups.loadPct>thr)alarm({id:'thr-ups-load',severity:'warn',source:'UPS',message:`UPS modules at ${facility.ups.loadPct} % — above the ${thr} % threshold.`,action:'Shed load, add modules or rebalance A/B.'});
  if(facility.ups.runtimeMin<tgt&&itKW>0)alarm({id:'thr-ups-rt',severity:'warn',source:'UPS',message:`UPS runtime ${facility.ups.runtimeMin} min below the ${tgt} min target.`,action:'Add battery strings or replace aged batteries.'});
  const sens=sp<string>(m,'ups','ups','transferSens'),xferMs=sens==='high'?2:sens==='low'?10:4,ecoSet=sp<boolean>(m,'ups','ups','eco');
  if(ecoSet&&utilityDown)alarm({id:'ups-eco-xfer',severity:xferMs>=10?'critical':'warn',source:'UPS',message:xferMs>=10?`ECO transfer took ${xferMs} ms on the utility loss — at the edge of PSU hold-up (10–16 ms): equipment with weak PSUs can reboot.`:`ECO: UPS transferred from bypass to inverter in ${xferMs} ms on the utility loss (within PSU hold-up).`,action:xferMs>=10?'Raise the transfer sensitivity or run critical loads in double conversion.':'None — verify no device logged a power event.'});
  else if(ecoSet&&xferMs>=10)alarm({id:'ups-eco-sens',severity:'warn',source:'UPS',message:'ECO with LOW transfer sensitivity: a utility sag would take ≈ 10 ms to transfer — the limit of many server PSUs.',action:'Use normal or high sensitivity in ECO.'});
  if(untested)alarm({id:'ups-batt-test',severity:'warn',source:'UPS',message:'UPS battery tests are off: runtime is unverified (estimate derated 15 %).',action:'Schedule quarterly self-tests and an annual capacity test (IEEE 1188).'});
  if(facility.ups.eco)alarm({id:'ups-eco',severity:'info',source:'UPS',message:'UPS in ECO mode: load on static bypass (≈ 99 % efficient); a utility disturbance needs a 2–4 ms transfer and the IT load sees raw utility power quality.',action:'Use double conversion for critical loads, or accept the transfer risk for the efficiency gain.'});}
 if(!autoStart)alarm({id:'gen-manual',severity:utilityDown?'critical':'warn',source:'Generators',message:utilityDown?'Utility lost and generator auto-start is OFF: the UPS batteries carry the load until they run out.':'Generator auto-start is OFF (manual): a utility outage will not be picked up.',action:'Set the generators to Auto.'});
 if(sp<string>(m,'generator','generator','exercise')==='off')alarm({id:'gen-exercise',severity:'warn',source:'Generators',message:'Generator exercise schedule is off: start batteries, fuel and governors are unproven (NFPA 110 asks monthly).',action:'Schedule a monthly loaded exercise.'});
 {const thr=sp<number>(m,'generator','generator','fuelLowH');if(genOn&&facility.generator.fuelHours<thr)alarm({id:'thr-fuel',severity:'warn',source:'Generators',message:`Fuel ${facility.generator.fuelHours} h at the present load — below ${thr} h.`,action:'Call the fuel contract; shed non-critical load.'});}
 {const thr=sp<number>(m,'chiller','chiller','copLow');if(facility.chiller&&facility.chiller.loadKW>1&&facility.chiller.cop<thr)alarm({id:'thr-cop',severity:'warn',source:'Chillers',message:`Chiller COP ${facility.chiller.cop} below ${thr}.`,action:'Raise the leaving-water setpoint or check condenser fouling.'});}
 for(const f of feeds){const pd=m.halls.flatMap(h=>h.pdus).find(x=>x.id===f.id),thr=sp<number>(m,f.id,pd?.kind==='rpp'?'rpp':'pdu','loadHighPct');if(!f.lost&&!f.tripped&&f.pct>thr&&m.setpoints?.[f.id])alarm({id:`thr-pdu-${f.id}`,severity:'warn',source:L(f.id),message:`${L(f.id)} at ${f.pct} % — above its ${thr} % threshold.`,action:'Move racks to another panel.'});}
 if(dark){facility.ups.blackout=true;facility.ups.onBattery=false;facility.ups.runtimeMin=0;facility.ups.loadPct=0;facility.generator.running=false;facility.generator.loadKW=0;facility.generator.loadPct=0;facility.pue=0;facility.coolingKW=0;facility.upsLossKW=0;facility.distLossKW=0;facility.facilityKW=0;facility.lightingKW=0;
  alarm({id:'blackout',severity:'critical',source:'Facility',message:`Total outage: utility lost, generators did not start, UPS batteries exhausted after ${dark.runtimeMin} min (dark for ${r0(dark.sinceS/60)} min). IT load 0 kW.`,action:'Recover generators (manual start / fuel / ATS), then restore power in priority order (network core → storage → compute); review generator maintenance and N+1.'});}
 // ── performance factors and failure causes
 const factors=dcFactors(m,rackOut,hallOut,crahOut,cduOut,facility,{dewC,genAvail,genNeed,genFail,utilityDown});
 for(const a of factors.alarms)alarm(a);
 // ── alarms
 for(const f of faults){
  if(f.kind==='crah-fail')alarm({id:`f-crah-${f.id}`,severity:'warn',source:labelOf(m,f.id),message:`${labelOf(m,f.id)} failed ${r0(since(f,t)/60)} min ago.`,action:'Dispatch HVAC; verify the standby unit started; check nearby rack inlets.'});
  if(f.kind==='feed-loss')alarm({id:`f-feed-${f.side}`,severity:'critical',source:`Feed ${f.side}`,message:`Feed ${f.side} lost${f.hallId?` in ${f.hallId}`:''}: dual-corded load moved to feed ${f.side==='A'?'B':'A'}.`,action:'Check the upstream breaker/UPS output; keep load on the surviving side under 80 %.'});
  if(f.kind==='utility-loss'&&!dark){const st=since(f,t)<genStart;alarm({id:'f-utility',severity:'critical',source:'Utility',message:onBattery?`Utility lost: UPS on battery (${runtime} min at ${r0(upsFrac*100)} %)${st?', generators starting':genAvail<genNeed?', generators failed to start — battery is the only source':''}.`:`Utility lost: generators carrying ${r1(genLoad)} kW (${r0(genFrac*100)} %).`,action:onBattery?(genAvail<genNeed&&!st?'Manual-start the generators now; shed non-critical load to stretch battery runtime.':'Confirm generator start and ATS transfer.'):'Monitor fuel; arrange refuel if outage > 12 h.'});}
  if(f.kind==='psu-fail')alarm({id:`f-psu-${f.device}-${f.slot}`,severity:'warn',source:board.devices.find(d=>d.id===f.device)?.name??f.device,message:`PSU ${f.slot} failed: power redundancy lost.`,action:'Replace the PSU (hot-swap); confirm the other PSU is on the opposite feed.'});
  if(f.kind==='fan-fail')alarm({id:`f-fan-${f.device}`,severity:'warn',source:board.devices.find(d=>d.id===f.device)?.name??f.device,message:`Fan tray ${f.slot??1} failed: remaining fans at 100 %.`,action:'Replace the fan tray within the vendor window (often 2–5 min for hot-swap).'});
  if(f.kind==='blanking-removed')alarm({id:`f-blank-${f.rackId}`,severity:'info',source:rackOut.find(r=>r.rackId===f.rackId)?.label??f.rackId,message:'Blanking panels removed: exhaust recirculating to the inlet.',action:'Refit blanking panels in every empty U.'});
 }
 for(const fd of feeds){if(fd.tripped)alarm({id:`trip-${fd.id}`,severity:'critical',source:labelOf(m,fd.id),message:`Breaker tripped: ${labelOf(m,fd.id)} reached ${tripPct.get(fd.id)??fd.pct} % after failover — racks on it lost both feeds.`,action:'Shed load and reclose; redesign so each side can carry 100 % (≤ 50 % normal load per side).'});
  else if(fd.pct>=80&&!fd.lost)alarm({id:`feed80-${fd.id}`,severity:fd.pct>=100?'critical':'warn',source:labelOf(m,fd.id),message:`${labelOf(m,fd.id)} at ${fd.pct} % (${fd.kW} kW of ${fd.capacityKW} kW).`,action:'Above 80 % continuous: move racks to another PDU.'});}
 const worst=(arr:RackReading[],pick:(r:RackReading)=>boolean)=>arr.filter(pick).map(r=>r.label);
 const a2=worst(rackOut,r=>r.risk==='A2'),a1=worst(rackOut,r=>r.risk==='A1'),rec=worst(rackOut,r=>r.risk==='warn');
 if(a2.length)alarm({id:'ashrae-a2',severity:'critical',source:a2.slice(0,6).join(', '),message:`${a2.length} rack(s) above ASHRAE A2 allowable (35 °C).`,action:'Equipment throttles/shuts down: restore cooling or shed load now.'});
 if(a1.length)alarm({id:'ashrae-a1',severity:'critical',source:a1.slice(0,6).join(', '),message:`${a1.length} rack(s) above ASHRAE A1 allowable (32 °C).`,action:'Check CRAH, containment doors and blanking; move load.'});
 if(rec.length)alarm({id:'ashrae-rec',severity:'warn',source:rec.slice(0,6).join(', '),message:`${rec.length} rack(s) above the ASHRAE recommended 27 °C inlet.`,action:'Lower supply setpoint or improve containment.'});
 const shutL=rackOut.flatMap(r=>r.devices.filter(d=>d.shutdown).map(d=>d.name)),thrL=rackOut.flatMap(r=>r.devices.filter(d=>d.throttled&&!d.shutdown).map(d=>d.name));
 if(shutL.length)alarm({id:'shutdown',severity:'critical',source:shutL.slice(0,4).join(', '),message:`${shutL.length} device(s) in thermal shutdown.`,action:'Restore cooling before power-on.'});
 if(thrL.length)alarm({id:'throttle',severity:'warn',source:thrL.slice(0,4).join(', '),message:`${thrL.length} device(s) throttling.`,action:'Inlet or component temperature at limit: reduce inlet temperature.'});
 const down=rackOut.flatMap(r=>r.devices.filter(d=>!d.online&&!d.shutdown&&devById.get(d.id)?.power).map(d=>d.name));
 if(down.length)alarm({id:'power-down',severity:'critical',source:down.slice(0,4).join(', '),message:`${down.length} device(s) lost power.`,action:'Single-corded or overloaded: dual-cord to A and B on separate PDUs.'});
 const imb=rackOut.filter(r=>Math.max(r.imbalancePct.A,r.imbalancePct.B)>20&&r.kW>1);
 if(imb.length)alarm({id:'imbalance',severity:'warn',source:imb.slice(0,6).map(r=>r.label).join(', '),message:`${imb.length} rack PDU(s) with phase imbalance > 20 %.`,action:'Move PSUs between outlet banks to balance L1/L2/L3.'});
 const over=rackOut.filter(r=>r.pdu.loadPct.A>=80||r.pdu.loadPct.B>=80);
 if(over.length)alarm({id:'rpdu80',severity:over.some(r=>r.pdu.loadPct.A>=100||r.pdu.loadPct.B>=100)?'critical':'warn',source:over.slice(0,6).map(r=>r.label).join(', '),message:`${over.length} rack PDU(s) at ≥ 80 % of continuous rating.`,action:'Use a higher-amp or 3-phase PDU.'});
 if(facility.ups.loadPct>=80)alarm({id:'ups80',severity:facility.ups.loadPct>=100?'critical':'warn',source:'UPS',message:`UPS at ${facility.ups.loadPct} % — runtime ${runtime} min.`,action:'Add UPS modules or shed load.'});
 const sev={critical:0,warn:1,info:2};alarms.sort((a,b)=>sev[a.severity]-sev[b.severity]);
 return {factors,t,util:dark?0:r2(util),racks:rackOut,halls:hallOut,crah:crahOut,cdus:cduOut,feeds,facility,alarms};
}

/** Sampled time series (deterministic): one Telemetry summary per step. */
export function dcimSeries(board:Board,site:Site|string,o:{from:number;to:number;step:number;load?:number;faults?:Fault[]}):{t:number;itKW:number;pue:number;maxInletC:number;racks:Record<string,{kW:number;inletC:number}>}[]{
 const out=[];for(let t=o.from;t<=o.to;t+=o.step){const x=dcimTelemetry(board,site,{t,load:o.load,faults:o.faults});out.push({t,itKW:x.facility.itKW,pue:x.facility.pue,maxInletC:Math.max(0,...x.racks.map(r=>r.inletC)),racks:Object.fromEntries(x.racks.map(r=>[r.slotId,{kW:r.kW,inletC:r.inletC}]))});}return out;
}

// ───────────────────────────── power path
export type PathHop={label:string;detail:string;loadPct:number;capacity:string;kind:'utility'|'transformer'|'switchgear'|'ups'|'pdu'|'busway'|'rpdu'|'psu'|'generator'};
/** Utility → transformer → switchgear → UPS → floor PDU/RPP → busway → rack PDU (phase, outlet) → PSU for one device, with each hop's loading. */
export function powerPath(board:Board,site:Site|string,deviceId:string,tel:Telemetry):{feed:'A'|'B';hops:PathHop[]}[]{
 const s=typeof site==='string'?dcSite(board,site):site,m=readDc(s);if(!m)return [];
 const byDev=tel.racks.find(r=>r.devices.some(d=>d.id===deviceId)),rack=byDev??tel.racks.find(r=>r.slotId===deviceId||(r.rackId&&r.rackId===deviceId));if(!rack)return [];
 // planned / empty racks: the path ends at the rack PDUs with the design load split over the outlets in use
 const dev=byDev?.devices.find(d=>d.id===deviceId)??{id:rack.slotId,psus:(['A','B'] as const).filter(sd=>rack.outlets.some(o=>o.feed===sd)).map((sd,i)=>{const os=rack.outlets.filter(o=>o.feed===sd),w=os.reduce((a,o)=>a+o.watts,0);return {slot:i+1,feed:sd,phase:[...new Set(os.map(o=>o.phase))].join('/'),outlet:`${os.length} outlets`,ok:w>0,outW:r1(w*.95),inW:r1(w),amps:r2(os.reduce((a,o)=>a+o.amps,0)),volts:os[0]?.amps?r0(w/os.reduce((a,o)=>a+o.amps,0)):0,pf:.99,eff:.95,loadPct:rack.pdu.loadPct[sd],ratingW:0};})};
 const slot=allSlots(m).find(p=>p.slot.id===rack.slotId)!,f=tel.facility,ups=UPS_UNITS.find(u=>u.key===m.electrical.ups.model)??UPS_UNITS[0];
 return (['A','B'] as const).filter(side=>dev.psus.some(p=>p.feed===side)).map(side=>{
  const feedId=side==='A'?slot.slot.powerFeedA:slot.slot.powerFeedB,fd=tel.feeds.find(x=>x.id===feedId),bus=slot.hall.busways.find(b=>b.id.includes(`-bus-${slot.row.name}-`)),psus=dev.psus.filter(p=>p.feed===side);
  const sideKW=tel.feeds.filter(x=>x.side===side).reduce((a,x)=>a+x.kW,0),xfmrKVA=2500;
  const hops:PathHop[]=[
   {kind:f.utility?'utility':'generator',label:f.utility?`Utility ${m.electrical.utility}`:`Generators (${f.generator.units})`,detail:f.utility?'Medium-voltage service':`${f.generator.loadKW} kW`,loadPct:f.utility?r0(f.facilityKW/10000*100):f.generator.loadPct,capacity:f.utility?'10 MVA':`${f.generator.units} units`},
   {kind:'transformer',label:`Transformer ${side}`,detail:'MV → 480 V',loadPct:r0(f.facilityKW/(TOPOLOGIES[m.electrical.topology].multiplier)/xfmrKVA/.9*100),capacity:`${xfmrKVA} kVA`},
   {kind:'switchgear',label:`Switchgear ${side}`,detail:m.electrical.switchgear,loadPct:r0(sideKW/(4000*480*Math.sqrt(3)*.8/1000)*100),capacity:'4000 A'},
   {kind:'ups',label:`UPS ${side}`,detail:`${ups.vendor} ${ups.model}${f.ups.onBattery?' · ON BATTERY':''}`,loadPct:f.ups.loadPct,capacity:`${ups.kW} kW × ${Math.max(1,Math.floor(m.electrical.ups.count/(TOPOLOGIES[m.electrical.topology].multiplier)))}`},
   {kind:'pdu',label:feedId?labelOf(m,feedId):'—',detail:fd?.tripped?'BREAKER TRIPPED':fd?.lost?'FEED LOST':'Floor PDU',loadPct:fd?.pct??0,capacity:`${fd?.capacityKW??0} kW`},
   ...(bus&&side==='A'?[{kind:'busway' as const,label:labelOf(m,bus.id),detail:`Tap-off ${slot.slot.position+1} of ${bus.tapOffs}`,loadPct:r0(rack.feedKW.A/(575*.8)*100),capacity:'800 A'}]:[]),
   {kind:'rpdu',label:`Rack PDU ${side} · ${rack.label}`,detail:`${rack.pdu.model} · ${psus.map(p=>`${p.outlet} (${p.phase})`).join(', ')}`,loadPct:rack.pdu.loadPct[side],capacity:`${rack.pdu.kW} kW cont. / ${rack.pdu.breakerKW} kW breaker`},
   ...psus.map(p=>({kind:'psu' as const,label:byDev?`PSU ${p.slot}`:`Design load (feed ${p.feed})`,detail:p.ok?`${p.outW} W out · ${p.inW} W in · ${p.amps} A @ ${p.volts} V · PF ${p.pf} · η ${Math.round(p.eff*100)} %`:'FAILED / no input',loadPct:p.loadPct,capacity:p.ratingW?`${p.ratingW} W`:'busbar'})),
  ];
  return {feed:side,hops};
 });
}
export type {DcModel};
export const rowOfRack=(m:DcModel,rackId:string)=>allSlots(m).find(p=>p.slot.rackId===rackId)?.row;
export {rowRect};

// ───────────────────────────── performance factors / failure causes
export type Factors={
 recirculation:{hallId:string;avgRiseC:number;worst?:{label:string;riseC:number};leakagePct:number}[];
 bypass:{hallId:string;bypassPct:number;openURacks:number;note:string}[];
 condensation:{source:string;roomDewC:number;minSurfaceC:number;marginC:number;risk:'ok'|'watch'|'condensing';roomRhPct:number};
 harmonics:{thdiPct:number;pf:number;worst?:{label:string;thdiPct:number};note:string};
 coordination:{chain:{level:string;amps:number;kva:number}[];pairs:{down:string;up:string;ratio:number}[];ok:boolean;note:string};
 battery:{healthPct:number;ageYears:number;runtimeMin:number;ratedMin:number;eol:boolean};
 generators:{available:number;needed:number;failedToStart:number;ok:boolean};
 flow:{cdu:string;imbalancePct:number;worst?:{label:string;pct:number}}[];
 alarms:Alarm[]};
function dcFactors(m:DcModel,racks:RackReading[],halls:HallReading[],crah:CrahReading[],cdus:CduReading[],f:Facility,o:{dewC:number;genAvail:number;genNeed:number;genFail:number;utilityDown:boolean}):Factors{
 const alarms:Alarm[]=[],L=(id:string)=>labelOf(m,id);
 const recirculation=halls.map(h=>{const rs=racks.filter(r=>r.hallId===h.id),w=rs.reduce((a,r)=>r.recircC>(a?.recircC??-1)?r:a,undefined as RackReading|undefined);return {hallId:h.id,avgRiseC:r1(rs.reduce((a,r)=>a+r.recircC,0)/Math.max(1,rs.length)),...(w?{worst:{label:w.label,riseC:w.recircC}}:{}),leakagePct:r0(h.leakage*100)};});
 for(const x of recirculation)if(x.worst&&x.worst.riseC>3)alarms.push({id:`recirc-${x.hallId}`,severity:x.worst.riseC>6?'warn':'info',source:L(x.hallId),message:`Hot-aisle recirculation: ${x.worst.label} inlet +${x.worst.riseC} K from its own exhaust (hall avg +${x.avgRiseC} K).`,action:'Close containment doors / gaps, fit blanking panels, seal cable cut-outs, check the cabinet faces the cold aisle.'});
 const bypass=halls.map(h=>{const cr=crah.filter(c=>c.hallId===h.id&&c.ok),sup=cr.reduce((a,c)=>a+c.cfm,0),need=racks.filter(r=>r.hallId===h.id).reduce((a,r)=>a+r.cfmNeeded,0),open=racks.filter(r=>r.hallId===h.id&&r.blankingMissing).length;
  const pct=sup>0?r0(Math.max(0,sup-need)/sup*100):0;return {hallId:h.id,bypassPct:pct,openURacks:open,note:pct>40?'Most supply air returns without passing through IT: raise supply temperature / slow CRAH fans (VFD) or add containment.':open?`${open} rack(s) with open U: cold air bypasses the servers.`:'Supply matches demand.'};});
 for(const b of bypass)if(b.bypassPct>50||b.openURacks)alarms.push({id:`bypass-${b.hallId}`,severity:'info',source:L(b.hallId),message:`Bypass airflow ${b.bypassPct} %${b.openURacks?` · ${b.openURacks} rack(s) missing blanking panels`:''}.`,action:b.note});
 const surfaces=[...cdus.filter(c=>c.pumpsOk>0&&!c.leak).map(c=>c.supplyC),...crah.filter(c=>c.ok).map(c=>Math.max(6,c.supplyC-10))],roomT0=halls.length?Math.min(...halls.map(h=>h.supplyC)):22,minS=surfaces.length?Math.min(...surfaces):roomT0,margin=r1(minS-o.dewC);
 const roomT=roomT0,cond={source:surfaces.length?'coil / coolant':'room air (no cooling running)',roomDewC:o.dewC,minSurfaceC:r1(minS),marginC:margin,risk:(margin<=0?'condensing':margin<2?'watch':'ok') as 'ok'|'watch'|'condensing',roomRhPct:relHumidity(roomT,o.dewC)};
 if(cond.risk!=='ok')alarms.push({id:'condensation',severity:cond.risk==='condensing'?'critical':'warn',source:'Environment',message:`Dew point ${o.dewC} °C vs coldest surface ${cond.minSurfaceC} °C (margin ${margin} K): ${cond.risk==='condensing'?'condensation on pipes / cold plates':'close to condensing'}.`,action:'Raise TCS / CRAH coil supply above dew point + 2 K, dehumidify (ASHRAE: dew point ≤ 15 °C, RH ≤ 70 %).'});
 if(cond.roomRhPct>70)alarms.push({id:'rh-high',severity:'warn',source:'Environment',message:`Room RH ${cond.roomRhPct} % above the ASHRAE 70 % limit.`,action:'Dehumidify; check economiser dampers / humidifier.'});
 const tot=racks.reduce((a,r)=>a+r.kW,0),thd=tot>0?r1(racks.reduce((a,r)=>a+r.thdiPct*r.kW,0)/tot):0,wr=racks.reduce((a,r)=>r.kW>.5&&r.thdiPct>(a?.thdiPct??-1)?r:a,undefined as RackReading|undefined);
 const pfs=racks.flatMap(r=>r.devices.flatMap(d=>d.psus.filter(p=>p.ok&&p.inW>0))),pf=pfs.length?r2(pfs.reduce((a,p)=>a+p.pf*p.inW,0)/pfs.reduce((a,p)=>a+p.inW,0)):.99;
 const harmonics={thdiPct:thd,pf,...(wr?{worst:{label:wr.label,thdiPct:wr.thdiPct}}:{}),note:'Active-PFC PSUs draw ~5–8 % THDi near half load, 20–30 % at light load; triplen harmonics add in the neutral of 208/415 V wye systems (size neutrals 1.73× or use 415 V delta-fed PDUs). IEEE 519 limits current TDD at the PCC to 5–20 %.'};
 if(thd>15)alarms.push({id:'thd',severity:'warn',source:'Power quality',message:`Current THD ${thd} % (PF ${pf}): light-loaded PSUs inject harmonics.`,action:'Consolidate load onto fewer PSUs (hot-spare mode), check neutral sizing and UPS input filters.'});
 const pduCount=new Map<string,number>();for(const p of allSlots(m)){const k=p.slot.rackPdu??'apc-ap8941';pduCount.set(k,(pduCount.get(k)??0)+1);}
 const common=RACK_PDUS[[...pduCount.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0]??'apc-ap8941']??RACK_PDUS['apc-ap8941'],ups=UPS_UNITS.find(u=>u.key===m.electrical.ups.model)??UPS_UNITS[0];
 const kva=(v:number,a:number,ph=3)=>Math.round(v*a*(ph===3?Math.sqrt(3):1)/100)/10,bankA=common.amps>=60?32:20;
 const chain=[{level:'Rack PDU outlet-bank breaker',amps:bankA,kva:kva(common.phases===1?common.volts:common.volts/(common.volts>300?Math.sqrt(3):1),bankA,1)},{level:`Branch breaker → rack PDU (${common.volts} V ${common.phases}Φ)`,amps:common.amps,kva:kva(common.volts,common.amps,common.phases)},
  {level:'Floor PDU main (300 kVA @ 208 V)',amps:Math.round(300000/(208*Math.sqrt(3))),kva:300},{level:`UPS output (${ups.kva} kVA @ 480 V)`,amps:Math.round(ups.kva*1000/(480*Math.sqrt(3))),kva:ups.kva},{level:'LV switchgear main (4000 A @ 480 V)',amps:4000,kva:kva(480,4000)}];
 const pairs=chain.slice(1).map((c,i)=>({down:chain[i].level,up:c.level,ratio:Math.round(c.kva/chain[i].kva*10)/10})),bad=pairs.filter(p=>p.ratio<2),okc=!bad.length;
 const coordination={chain,pairs,ok:okc,note:okc?'Every upstream device has ≥ 2:1 capacity over the one below (rule of thumb); confirm with time-current curves.':`Not selective: ${bad.map(p=>`${p.down.split(' (')[0]} → ${p.up.split(' (')[0]} only ${p.ratio}:1`).join('; ')}. A fault can trip the upstream device too — use electronic-trip breakers with zone-selective interlocking or re-rate.`};
 if(!okc)alarms.push({id:'coord',severity:'warn',source:'Power',message:`Breaker coordination: ${coordination.note.split(' A fault')[0]}`,action:'Review time-current curves; use electronic-trip breakers with zone-selective interlocking.'});
 const battery={healthPct:f.ups.healthPct,ageYears:f.ups.batteryAgeYears,runtimeMin:f.ups.runtimeMin,ratedMin:ups.runtimeMin,eol:f.ups.healthPct<80};
 if(battery.eol)alarms.push({id:'battery-eol',severity:'warn',source:'UPS batteries',message:`Batteries at ${battery.healthPct} % capacity (${battery.ageYears} yr): end of life below 80 %. Runtime now ${battery.runtimeMin} min.`,action:'Replace the strings (VRLA 4–5 yr design life; Li-ion 10–15 yr); run a discharge test.'});
 const generators={available:o.genAvail,needed:o.genNeed,failedToStart:o.genFail,ok:o.genAvail>=o.genNeed};
 if(o.genFail>0)alarms.push({id:'gen-fail',severity:generators.ok?'warn':'critical',source:'Generators',message:`${o.genFail} generator(s) failed to start: ${o.genAvail} of ${o.genNeed} needed available${!generators.ok&&o.utilityDown?' — UPS is on battery with no recovery':''}.`,action:generators.ok?'N+1 covered it; repair before the next outage.':'Shed non-critical load, manual-start the failed set, check fuel, starter batteries and the ATS.'});
 const flow=cdus.map(c=>{const rs=racks.filter(r=>r.liquid?.cdu===c.id&&r.liquid.flowRatio!==undefined);const w=rs.reduce((a,r)=>Math.abs(1-(r.liquid!.flowRatio??1))>Math.abs(1-(a?.liquid!.flowRatio??1))?r:a,undefined as RackReading|undefined);
  return {cdu:c.id,imbalancePct:r0(Math.max(0,...rs.map(r=>Math.abs(1-(r.liquid!.flowRatio??1))))*100),...(w?{worst:{label:w.label,pct:r0((w.liquid!.flowRatio??1)*100)}}:{})};});
 for(const x of flow)if(x.imbalancePct>=10&&x.worst)alarms.push({id:`flow-${x.cdu}`,severity:x.imbalancePct>=25?'critical':'warn',source:L(x.cdu),message:`TCS flow imbalance ${x.imbalancePct} %: ${x.worst.label} at ${x.worst.pct} % of design flow.`,action:'Check strainers / filters, balancing valves and quick-disconnects; re-balance the manifold.'});
 return {recirculation,bypass,condensation:cond,harmonics,coordination,battery,generators,flow,alarms};
}

/** Same kind + same target = the same fault (re-injecting it is a no-op). */
export const faultKey=(f:Fault)=>{const x=f as Record<string,unknown>;return [f.kind,x.id,x.side,x.hallId,x.device,x.slot,x.rackId,x.cdu].filter(v=>v!==undefined).join('|');};
