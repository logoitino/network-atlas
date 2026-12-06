/* Datasheet limits the engine enforces live. The datasheet module (src/specs/*) plugs in with
   `useSpecs({limitsFor, checkLimits, featureSupport})`; everything here works (with conservative,
   non-limiting defaults) when it has not landed. Read defensively: a throwing or partial provider is ignored. */
import type {Board,Device} from '../board.ts';
import {ports} from '../board.ts';
import {psuBays} from '../hardware.ts';
import {poeCycle} from './phys.ts';
import {SPECS} from '../specs/data.ts';
import type {DeviceSpec} from '../specs/types.ts';

export type PoeStd='af'|'at'|'bt';
export type DeviceLimits={
 macTable?:number;          // MAC address table entries
 ipv4Routes?:number;        // IPv4 routes the FIB can hold
 mtu?:number;               // default interface MTU (bytes, L3 payload)
 jumboMtu?:number;          // largest configurable MTU
 lagMembersMax?:number;     // active members per LACP bundle (extra → hot-standby)
 stpInstances?:number;      // PVST+/Rapid-PVST instances
 maxSessions?:number;       // firewall concurrent connections
 poe?:{standard:PoeStd;budgetW:number;byPsus?:Record<number,number>}; // byPsus: datasheet budget by working PSU count          // PSE: port standard and total budget with all PSUs healthy
 poeNeed?:{standard:PoeStd;watts:number;cls?:number;reduced?:{standard:PoeStd;watts:number;note:string}}; // PD requirement
 portSpeedMax?:Record<string,number>;            // per-slot max Mb/s override (mGig etc.)
};
export type SpecApi={limitsFor?:(d:Device)=>Partial<DeviceLimits>|undefined;checkLimits?:(b:Board,d:Device,rt?:unknown)=>unknown;featureSupport?:(d:Device,feature:string)=>unknown};
let api:SpecApi={},version=0;
/** Plug in the datasheet module (call once at startup, or in tests). */
export function useSpecs(a:SpecApi){api=a??{};version++;}
export const specVersion=()=>version;
export function featureSupported(d:Device,feature:string):boolean|undefined{try{const r=api.featureSupport?.(d,feature) as unknown;if(typeof r==='boolean')return r;if(r&&typeof r==='object'&&'supported' in (r as object))return Boolean((r as {supported:unknown}).supported);}catch{/* ignore */}return undefined;}

const PSE:Record<string,{standard:PoeStd;budgetW:number}>={'c9300-48p':{standard:'at',budgetW:437},'c9200l-24p-4x':{standard:'at',budgetW:370},'ex4300-48p':{standard:'at',budgetW:900},'cx6300m-48p':{standard:'bt',budgetW:740},'c9300x-48hx':{standard:'bt',budgetW:1440}};
const PD:Record<string,NonNullable<DeviceLimits['poeNeed']>>={
 'cw9166i':{standard:'bt',watts:38,reduced:{standard:'at',watts:30,note:'802.3at: 6 GHz radio disabled, 2.4/5 GHz only'}},
 'ap-635':{standard:'at',watts:21.6},'cp-8841':{standard:'af',watts:6.5},
};
const isCamera=(d:Device)=>/cam/i.test(d.name);
function defaults(d:Device):DeviceLimits{
 const out:DeviceLimits={mtu:1500,jumboMtu:d.kind==='switch'||d.kind==='router'||d.kind==='firewall'?9216:9000};
 const m=String(d.modelKey??'');if(d.kind==='switch'&&PSE[m])out.poe=PSE[m];
 if(PD[m])out.poeNeed=PD[m];else if(isCamera(d)&&d.kind==='workstation')out.poeNeed={standard:'at',watts:25.5};
 return out;
}
/** Datasheet values (src/specs SPECS, keyed by reference or model) mapped onto the engine's limits. */
const STD=(x?:string):PoeStd|undefined=>!x?undefined:/af/.test(x)?'af':/at/.test(x)?'at':'bt';
function fromSpecs(d:Device):Partial<DeviceLimits>{let sp:DeviceSpec|undefined;try{sp=(SPECS as Record<string,DeviceSpec>|undefined)?.[String(d.reference??d.modelKey??'')];}catch{sp=undefined;}if(!sp)return {};
 const o:Partial<DeviceLimits>={};if(sp.macEntries)o.macTable=sp.macEntries;if(sp.ipv4Routes)o.ipv4Routes=sp.ipv4Routes;if(sp.stpInstances)o.stpInstances=sp.stpInstances;if(sp.lagMembersMax)o.lagMembersMax=sp.lagMembersMax;if(sp.jumboMtu)o.jumboMtu=sp.jumboMtu;
 if(d.kind==='firewall'&&sp.firewall?.maxSessions)o.maxSessions=sp.firewall.maxSessions;
 const stds=(sp.ports??[]).map(p=>STD(p.poe)).filter(Boolean) as PoeStd[];
 if(stds.length&&sp.poeBudgetW){const top=stds.sort((a,b)=>RANK[b]-RANK[a])[0],tbl=Object.fromEntries(Object.entries(sp.poeBudgetW).map(([k,v])=>[Number(k),v]));o.poe={standard:top,budgetW:Math.max(...Object.values(tbl)),byPsus:tbl};}
 if(sp.pd){const full=STD(sp.pd.fullFunction)!,min=STD(sp.pd.minimum)!;o.poeNeed={standard:full,watts:sp.pd.watts,cls:sp.pd.class,...(min&&RANK[min]<RANK[full]?{reduced:{standard:min,watts:Math.min(sp.pd.watts,POE_W[min]),note:sp.pd.reduced??'reduced function'}}:{})};}
 return o;}
export function limitsOf(d:Device):DeviceLimits{let s:Partial<DeviceLimits>|undefined;try{s=api.limitsFor?.(d);}catch{s=undefined;}const base={...defaults(d),...fromSpecs(d)};const ov=(d.net as {limits?:Partial<DeviceLimits>}|undefined)?.limits;const r=s&&typeof s==='object'?{...base,...s}:base;return ov?{...r,...ov}:r;}

export const POE_W:Record<PoeStd,number>={af:15.4,at:30,bt:60};
const RANK:Record<PoeStd,number>={af:1,at:2,bt:3};
/** PoE budget available now: scaled by working PSUs (one of two PSUs = half the budget). */
export function poeBudgetNow(d:Device):number|undefined{const p=limitsOf(d).poe;if(!p)return;const bays=psuBays(d);if(!bays.length)return p.budgetW;const real=bays.filter(x=>!(x as {blank?:boolean}).blank),ok=real.filter(x=>x.ok).length;if(p.byPsus){if(!ok)return 0;const ks=Object.keys(p.byPsus).map(Number).filter(k=>k<=ok);return ks.length?p.byPsus[Math.max(...ks)]:0;}return Math.round(p.budgetW*ok/Math.max(1,real.length)*10)/10;}
export type PoeGrant={switch:string;port:string;device:string;grant:'full'|'reduced'|'none';watts:number;reason:string;priority:number;/** PD power-cycles (brown-out / police) */cycling?:boolean};
/** Per powered device on a PoE switch: class vs port standard, then the budget (lowest-priority, highest port number lose first). */
/** Class a PD presents during IEEE classification (its datasheet class, else derived from its power need). */
const classOf=(need:NonNullable<DeviceLimits['poeNeed']>)=>need.cls??(need.standard==='bt'?(need.watts>51?8:6):need.standard==='at'?4:need.watts<=3.84?1:need.watts<=6.49?2:3);
const CLASS_PSE_W=[15.4,4,7,15.4,30,45,60,75,90];
export function poePlan(b:Board,peerOf:(sw:string,port:string)=>{dev:Device;port:string}|undefined,lenOf:(sw:string,port:string)=>number=()=>2):PoeGrant[]{
 const out:PoeGrant[]=[];
 for(const sw of b.devices){const pse=limitsOf(sw).poe;if(!pse||!sw.power)continue;const list:PoeGrant[]=[];
  for(const p of ports(sw)){if(!p.startsWith('Cu')||sw.disabled.includes(p))continue;const pe=peerOf(sw.id,p);if(!pe)continue;const need=limitsOf(pe.dev).poeNeed;if(!need)continue;
   const cfg0=(sw.net?.ifaces?.[p] as {poePriority?:'low'|'high'|'critical';poe?:'auto'|'never'|{mode?:string;max?:number};poeMaxW?:number;lldp?:boolean|{tx?:boolean;rx?:boolean}}|undefined);
   const cfg=cfg0&&{...cfg0,poe:typeof cfg0.poe==='object'?cfg0.poe.mode:cfg0.poe,poeMaxW:cfg0.poeMaxW??(typeof cfg0.poe==='object'?cfg0.poe.max:undefined),lldp:typeof cfg0.lldp==='object'?!(cfg0.lldp.tx===false||cfg0.lldp.rx===false):cfg0.lldp},pr=cfg?.poePriority==='critical'?3:cfg?.poePriority==='high'?2:1;
   if(cfg?.poe==='never'){list.push({switch:sw.id,port:p,device:pe.dev.id,grant:'none',watts:0,reason:'power inline never',priority:pr});continue;}
   // LLDP-MED power: the PD asks for what it actually draws; without LLDP the PSE must reserve the full class maximum
   const cls=classOf(need),lldp=cfg?.lldp!==false&&(sw.net as {lldp?:boolean;lldpRun?:boolean}|undefined)?.lldp!==false&&(sw.net as {lldpRun?:boolean}|undefined)?.lldpRun!==false,alloc=lldp?need.watts:CLASS_PSE_W[cls]??need.watts;
   const cyc=poeCycle(cls,need.watts,lenOf(sw.id,p),cfg?.poeMaxW);
   if(cyc.cycling){list.push({switch:sw.id,port:p,device:pe.dev.id,grant:'none',watts:0,reason:cyc.reason!,priority:pr,cycling:true});continue;}
   if(RANK[pse.standard]>=RANK[need.standard])list.push({switch:sw.id,port:p,device:pe.dev.id,grant:'full',watts:alloc,reason:`802.3${need.standard} class ${cls}: ${lldp?`${need.watts} W negotiated by LLDP-MED`:`${alloc} W reserved (class maximum, no LLDP power negotiation)`}`,priority:pr});
   else if(need.reduced&&RANK[pse.standard]>=RANK[need.reduced.standard])list.push({switch:sw.id,port:p,device:pe.dev.id,grant:'reduced',watts:need.reduced.watts,reason:`needs 802.3${need.standard}, port is 802.3${pse.standard}: reduced power mode (${need.reduced.note})`,priority:pr});
   else list.push({switch:sw.id,port:p,device:pe.dev.id,grant:'none',watts:0,reason:`needs 802.3${need.standard} (${need.watts} W) but the port only supplies 802.3${pse.standard} (${POE_W[pse.standard]} W)`,priority:pr});}
  let budget=poeBudgetNow(sw)??pse.budgetW;
  const order=[...list.filter(g=>g.grant!=='none')].sort((x,y)=>y.priority-x.priority||ports(sw).indexOf(x.port)-ports(sw).indexOf(y.port));
  for(const g of order){if(g.watts<=budget){budget-=g.watts;continue;}g.reason=`inline power denied: PoE budget exhausted (${Math.round(budget*10)/10} W left, needs ${g.watts} W)`;g.grant='none';g.watts=0;}
  out.push(...list);}
 return out;
}
/** Copper reach/speed by cable category (IEEE 802.3 / NBASE-T): returns max Mb/s or 0 for no link. */
export function copperCap(type:string|undefined,lengthM:number):{mbps:number;reason?:string}{
 if(lengthM>110)return {mbps:0,reason:`copper run of ${lengthM} m exceeds the 100 m Ethernet channel limit (no link)`};
 if(type==='cat5e-ethernet')return {mbps:5000,reason:'Cat5e: 10GBASE-T not supported, mGig down-shifts to 5/2.5 Gb/s'};
 if(type==='cat6-ethernet')return lengthM>55?{mbps:5000,reason:`Cat6 beyond 55 m (${lengthM} m): 10GBASE-T down-shifts to 5 Gb/s`}:{mbps:10000};
 return {mbps:10000};
}
