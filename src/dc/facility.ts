/* Facility elements that contribute to the network environment: Uptime Tier / TIA-942 rating (driving redundancy
   defaults and validation), grounding & bonding (TIA-607), fire suppression + VESDA, physical security (mantrap,
   cage access), seismic, lighting, BMS/EPMS integration and diverse fibre entrances to the meet-me room. */
import type {Board,Site} from '../board.ts';
import {BMS_POINTS,FIRE_SYSTEMS,TIERS,TOPOLOGIES,type Tier} from './catalog.ts';
import {allSlots,calc,dcSite,defaultTier,readDc,resizePlant,setRedundancy,unitsFor,withDc,type DcFacility,type DcIssue,type DcModel} from './model.ts';

const r1=(n:number)=>Math.round(n*10)/10;
/** Facility defaults for a site: entrances A/B on opposite sides of the site, TMGB in the electrical room, one TGB per hall. */
export function defaultFacility(site:Site,m:DcModel):DcFacility{
 const el=site.zones?.find(z=>z.id==='electrical')??site.zones?.find(z=>z.kind==='power'),mmr=m.mmr.rect;
 return {tier:defaultTier(m.electrical.topology),grounding:{tmgb:el?{x:r1(el.x+1),y:r1(el.y+el.h-1)}:{x:1,y:1},tgbs:m.halls.map(h=>({hallId:h.id,x:r1(h.x+.5),y:r1(h.y+h.d-1)})),rackBonding:true},
  fire:{system:'pre-action',vesda:true,zones:m.halls.length+2},security:{mantrap:true,cageAccess:'badge+pin',zones:['Perimeter','Lobby / mantrap','Data halls','MMR','Cages'],cctv:true},
  seismic:{zone:'2A',bracing:true},lighting:{lux:500,occupancySensors:true},bms:true,epms:true,leakDetection:m.halls.some(h=>(h.cdus??[]).length>0),
  entrances:[{id:'ent-a',name:'Entrance A (west)',x:0,y:r1(mmr.y+mmr.d*.25),carriers:[m.mmr.carriers[0]?.name??'Carrier 1'],conduits:4},{id:'ent-b',name:'Entrance B (south-east)',x:r1(site.w-2),y:r1(site.h),carriers:[m.mmr.carriers[1]?.name??'Carrier 2'],conduits:4}]};
}
export const facilityOf=(site:Site|undefined,m:DcModel):DcFacility=>m.facility??defaultFacility(site!,m);
export function setFacility(board:Board,siteId:string,fn:(f:DcFacility)=>void):Board{
 const site=dcSite(board,siteId);return withDc(board,siteId,m=>{m.facility=m.facility??defaultFacility(site!,m);fn(m.facility);});
}
/** Apply a Tier: power topology (UPS/generators/feeds), cooling counts (N+1 / 2N CRAH), diverse entrances. */
export function applyTier(board:Board,siteId:string,tier:Tier):Board{
 const T=TIERS[tier];let b=setFacility(board,siteId,f=>{f.tier=tier;});b=setRedundancy(b,siteId,T.power);
 b=setFacility(b,siteId,f=>{f.tier=tier;if(T.entrances===2&&f.entrances.length<2){const s=dcSite(b,siteId)!;f.entrances.push({id:'ent-b',name:'Entrance B (south-east)',x:r1(s.w-2),y:r1(s.h),carriers:['Carrier 2'],conduits:4});}if(tier==='IV')f.fire.vesda=true;});
 return resizePlant(b,siteId);
}
const dist=(a:{x:number;y:number},b:{x:number;y:number})=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
export type FacilitySummary={tier:Tier;tierLabel:string;tia:string;availability:string;entrances:{id:string;name:string;toMmrM:number;carriers:string[]}[];entranceSeparationM:number;bmsPoints:readonly string[];fire:string;
 floor:{maxKgM2:number;ratingKgM2:number};lightingKW:number};
export function facilitySummary(board:Board,site:Site|string):FacilitySummary|undefined{
 const s=typeof site==='string'?dcSite(board,site):site,m=readDc(s);if(!s||!m)return;const f=facilityOf(s,m),tier=f.tier??'III',T=TIERS[tier],mmr={x:m.mmr.rect.x+m.mmr.rect.w/2,y:m.mmr.rect.y};
 const c=calc(board,s),area=m.halls.reduce((a,h)=>a+h.w*h.d,0);
 return {tier,tierLabel:T.label,tia:T.tia,availability:T.availability,entrances:f.entrances.map(e=>({id:e.id,name:e.name,toMmrM:Math.round(dist(e,mmr)*1.15),carriers:e.carriers})),entranceSeparationM:f.entrances.length>1?Math.round(dist(f.entrances[0],f.entrances[1])):0,
  bmsPoints:BMS_POINTS,fire:FIRE_SYSTEMS[f.fire.system].label,floor:{maxKgM2:c?.maxFloorKgM2??0,ratingKgM2:f.floorRatingKgM2??c?.floorLimitKgM2??2440},lightingKW:r1(area*f.lighting.lux/500*8/1000)};
}
/** Tier validation + facility checks. */
export function facilityIssues(board:Board,site:Site|string):DcIssue[]{
 const s=typeof site==='string'?dcSite(board,site):site,m=readDc(s),c=s?calc(board,s):undefined;if(!s||!m||!c)return [];
 const f=facilityOf(s,m),tier=f.tier??'III',T=TIERS[tier],out:DcIssue[]=[],add=(i:Omit<DcIssue,'id'>&{id?:string})=>out.push({id:i.id??`fac-${out.length}`,...i} as DcIssue);
 const order={'N':0,'N+1':1,'2N':2,'2N+1':3} as const;
 if(order[m.electrical.topology]<order[T.power])add({severity:'error',category:'power',title:`Tier ${tier} needs ${T.power} power (design is ${m.electrical.topology})`,detail:`${T.label} (${T.tia}): ${T.concurrentlyMaintainable?'every component and path must be maintainable without an outage':'redundant components required'}.`});
 if(T.paths===2&&TOPOLOGIES[m.electrical.topology].feeds<2)add({severity:'error',category:'power',title:`Tier ${tier} needs two distribution paths (A/B)`,detail:'Concurrent maintainability requires a second (at least passive) path to every rack.'});
 if(T.faultTolerant&&m.electrical.topology!=='2N'&&m.electrical.topology!=='2N+1')add({severity:'error',category:'power',title:'Tier IV is fault tolerant: 2N (or 2N+1) power',detail:'Any single failure, including a whole UPS system or path, must not affect IT.'});
 if(T.cooling!=='N'&&c.crahInstalled<c.crahNeeded+(T.cooling==='2N'?c.crahNeeded:1))add({severity:'error',category:'cooling',title:`Tier ${tier} cooling: ${T.cooling} units`,detail:`${c.crahInstalled} CRAH installed, ${c.crahNeeded} needed + ${T.cooling==='2N'?c.crahNeeded:1} redundant.`});
 if(c.generator.fuelHours<T.fuelHours)add({severity:'warn',category:'power',title:`On-site fuel ${c.generator.fuelHours} h < ${T.fuelHours} h`,detail:'Uptime requires ≥ 12 h of on-site fuel at design load for every Tier.'});
 if(f.entrances.length<T.entrances)add({severity:'error',category:'cabling',title:`Tier ${tier} needs ${T.entrances} diverse fibre entrances`,detail:'TIA-942 Rated-3/4: two entrance rooms/paths from different directions to the MMR, with separate carriers.'});
 if(f.entrances.length>=2){const sep=dist(f.entrances[0],f.entrances[1]);if(sep<20)add({severity:'warn',category:'cabling',title:`Fibre entrances only ${Math.round(sep)} m apart`,detail:'TIA-942 recommends ≥ 20 m physical separation so one excavation cannot cut both.'});
  if(new Set(f.entrances.flatMap(e=>e.carriers)).size<2)add({severity:'warn',category:'cabling',title:'Both entrances use the same carrier',detail:'Diverse entrances need diverse carriers (or diverse carrier paths) to remove the shared risk.'});}
 if(!f.grounding.tmgb)add({severity:'error',category:'structure',title:'No TMGB',detail:'ANSI/TIA-607: a telecommunications main grounding busbar bonded to the building electrical ground.'});
 for(const h of m.halls)if(!f.grounding.tgbs.some(g=>g.hallId===h.id))add({severity:'warn',category:'structure',title:`${h.name}: no TGB/SBB`,detail:'Each telecom space needs a grounding busbar bonded to the TMGB via the TBB.'});
 if(!f.grounding.rackBonding)add({severity:'error',category:'structure',title:'Racks are not bonded',detail:'Bond every rack to the mesh-BN / row ground bar (#6 AWG), with paint-piercing hardware: ESD and fault-current safety, and fewer ground-loop errors on copper.'});
 if(f.fire.system==='wet')add({severity:'warn',category:'structure',title:'Wet-pipe sprinklers over IT',detail:'Use double-interlock pre-action or a clean agent (NFPA 75/76).'});
 if(!f.fire.vesda&&(tier==='III'||tier==='IV'))add({severity:'warn',category:'structure',title:'No VESDA (aspirating smoke detection)',detail:'Very-early smoke detection is standard for Tier III/IV halls and triggers pre-action release.'});
 if(!f.security.mantrap)add({severity:'warn',category:'security',title:'No mantrap at the data-hall entrance',detail:'Anti-tailgating mantrap / portal between lobby and white space.'});
 if(m.halls.some(h=>(h.cages??[]).length)&&f.security.cageAccess==='badge')add({severity:'info',category:'security',title:'Cages on badge-only access',detail:'Colocation cages usually need badge + PIN or biometric per tenant.'});
 if((f.seismic.zone==='3'||f.seismic.zone==='4'||f.seismic.zone==='2B')&&!f.seismic.bracing)add({severity:'error',category:'structure',title:`Seismic zone ${f.seismic.zone} without bracing`,detail:'Anchor racks to the slab / seismic frames under raised floor, brace overhead tray and busway (IBC / ASCE 7; Telcordia GR-63 Zone 4 frames).'});
 const rating=f.floorRatingKgM2??c.floorLimitKgM2;const heavy=c.racks.filter(r=>r.floorKgM2>rating);
 if(heavy.length)add({severity:'error',category:'structure',title:`${heavy.length} rack(s) exceed the floor rating (${rating} kg/m²)`,detail:`Heaviest ${Math.max(...heavy.map(r=>r.floorKgM2))} kg/m² (${heavy.slice(0,6).map(r=>r.label).join(', ')}). Liquid AI racks weigh ~1.4–1.6 t: use slab-on-grade or load-spreading plinths.`,targets:heavy.map(r=>({slotId:r.slotId,label:`${r.label} · ${r.floorKgM2} kg/m²`}))});
 if(!f.bms||!f.epms)add({severity:'info',category:'power',title:`No ${!f.bms?'BMS':''}${!f.bms&&!f.epms?' / ':''}${!f.epms?'EPMS':''} integration`,detail:'Integrate CRAH/CDU/chiller (BMS, BACnet/Modbus) and UPS/PDU/RPP (EPMS) telemetry for alarms and capacity planning.'});
 if(f.lighting.lux<300)add({severity:'info',category:'space',title:`Aisle lighting ${f.lighting.lux} lx`,detail:'TIA-942 recommends ≈ 500 lx horizontal in aisles (1 m above floor).'});
 void allSlots;return out;
}

/** The single source of truth for the Tier: the facility's chosen Tier (defaults from the power topology). */
export function tierStatus(site:Site|undefined,m:DcModel):{tier:Tier;label:string;tia:string;power:string;requiredPower:string;meets:boolean;exceeds:boolean;text:string}{
 const f=facilityOf(site,m),tier=f.tier??'III',T=TIERS[tier],order={'N':0,'N+1':1,'2N':2,'2N+1':3} as const,p=m.electrical.topology;
 const meets=order[p]>=order[T.power],exceeds=order[p]>order[T.power];
 return {tier,label:T.label,tia:T.tia,power:p,requiredPower:T.power,meets,exceeds,text:`Tier ${tier} design · ${p} power${exceeds?` (above the ${T.power} Tier ${tier} minimum)`:meets?'':` — below the ${T.power} Tier ${tier} needs`}`};
}
