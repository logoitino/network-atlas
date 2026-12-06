/* Power & cooling plan for a DC site: branch-circuit (whip) sizing with the NEC 80 % continuous rule, rack PDU choice
   from the catalog, UPS/generator/cooling sizing per topology, whip lengths from floor PDU/RPP to each rack along the
   overhead trays, and headroom: how many more racks fit before each limit (feed, phase, UPS, generator, cooling). */
import type {Board,Site} from '../board.ts';
import {CHILLERS,COOLING_UNITS,DISTRIBUTION,GENERATORS,KW_PER_TON,RACK_PDUS,TOPOLOGIES,UPS_UNITS,type RackPdu,type Topology} from './catalog.ts';
import {allSlots,calc,dcSite,labelOf,readDc,rowRect,unitsFor,TRAY_HEIGHT_M} from './model.ts';
import {batteryRuntimeMin,circuitKW} from './dcim.ts';

export type Circuit={label:string;volts:number;amps:number;phases:1|3;kW:number;conductor:string;receptacle:string};
/** Standard rack whips (NEC 80 % continuous). Conductor per NEC 310.16 75 °C copper (teaching values). */
export const CIRCUITS:Circuit[]=([
 {label:'208 V 1Φ 30 A',volts:208,amps:30,phases:1,kW:circuitKW(208,30,1),conductor:'10 AWG',receptacle:'NEMA L6-30'},
 {label:'208 V 3Φ 30 A',volts:208,amps:30,phases:3,kW:circuitKW(208,30,3),conductor:'10 AWG',receptacle:'NEMA L21-30'},
 {label:'208 V 3Φ 50 A',volts:208,amps:50,phases:3,kW:circuitKW(208,50,3),conductor:'6 AWG',receptacle:'CS8365C'},
 {label:'208 V 3Φ 60 A',volts:208,amps:60,phases:3,kW:circuitKW(208,60,3),conductor:'6 AWG',receptacle:'IEC 60309 460P9'},
 {label:'415 V 3Φ 30 A',volts:415,amps:30,phases:3,kW:circuitKW(415,30,3),conductor:'10 AWG',receptacle:'NEMA L22-30'},
 {label:'415 V 3Φ 32 A',volts:415,amps:32,phases:3,kW:circuitKW(415,32,3),conductor:'6 mm²',receptacle:'IEC 60309 532P6'},
 {label:'415 V 3Φ 60 A',volts:415,amps:60,phases:3,kW:circuitKW(415,60,3),conductor:'6 AWG',receptacle:'IEC 60309 560P9'},
 {label:'415 V 3Φ 63 A',volts:415,amps:63,phases:3,kW:circuitKW(415,63,3),conductor:'16 mm²',receptacle:'IEC 60309 563P6'},
] as Circuit[]).sort((a,b)=>a.kW-b.kW);
/** Smallest standard circuit whose continuous (80 %) capacity carries `kW`. */
export const circuitFor=(kW:number)=>CIRCUITS.find(c=>c.kW>=kW)??CIRCUITS.at(-1)!;
/** Smallest catalog rack PDU that carries `kW` continuously (undefined when none does). */
export const pduFor=(kW:number):RackPdu|undefined=>Object.values(RACK_PDUS).filter(p=>p.kW>=kW).sort((a,b)=>a.kW-b.kW)[0];
/** The branch circuit that feeds a given rack PDU (same volts / phases, breaker ≥ the PDU's input rating). */
export const circuitForPdu=(p:RackPdu):Circuit=>CIRCUITS.find(c=>c.volts===p.volts&&c.phases===p.phases&&c.amps>=p.amps)??CIRCUITS.find(c=>c.phases===p.phases&&Math.abs(c.volts-p.volts)<30&&c.amps>=p.amps)??circuitFor(p.kW);
export type RackPlan={slotId:string;label:string;rackId:string|null;kW:number;perFeedKW:number;circuit:Circuit;pdu:string;pdusPerRack:number;whipA:number;whipB:number|null;note?:string};
export type Limit={name:string;usedKW:number;capacityKW:number;headroomKW:number;racksMore:number};
export type PowerPlan={topology:Topology;racks:RackPlan[];ups:{model:string;kva:number;needed:number;install:number;runtimeMin:number};generator:{model:string;kW:number;install:number;fuelHours:number};
 cooling:{kW:number;tons:number;crahModel:string;crahCount:number;chillers:number};pdu:{perSide:number;model:string};limits:Limit[];binding:Limit|undefined;suggestions:string[]};

export function powerPlan(board:Board,site:Site|string):PowerPlan|undefined{
 const s=typeof site==='string'?dcSite(board,site):site,m=readDc(s),c=s?calc(board,s):undefined;if(!s||!m||!c)return;
 const tp=TOPOLOGIES[m.electrical.topology],racks:RackPlan[]=[],sug:string[]=[];
 for(const p of allSlots(m)){const rc=c.racks.find(r=>r.slotId===p.slot.id)!,kW=Math.max(rc.kW,rc.designKW),perFeed=tp.feeds===2?kW:kW;/* each cord must carry the whole rack on failover */
  const big=Object.values(RACK_PDUS).sort((x,y)=>y.kW-x.kW)[0],pdu=pduFor(perFeed)??big,n=perFeed>pdu.kW?Math.ceil(perFeed/pdu.kW):1,circ=circuitForPdu(pdu);
  const r=p.rect,cx=r.x+r.w/2,ty=rowRect(p.row).y+rowRect(p.row).d/2,drop=2*(TRAY_HEIGHT_M-.3);
  const whip=(id:string|null)=>{const f=p.hall.pdus.find(x=>x.id===id);if(!f)return null;return Math.ceil((Math.abs(f.x+.4-cx)+Math.abs(f.y+.6-ty)+drop+3)*1.1);};
  racks.push({slotId:p.slot.id,label:p.slot.label??p.slot.id,rackId:p.slot.rackId,kW,perFeedKW:perFeed,circuit:circ,pdu:`${pdu.vendor} ${pdu.model}`,pdusPerRack:n*(tp.feeds===2?2:1),whipA:whip(p.slot.powerFeedA)??0,whipB:whip(p.slot.powerFeedB),
   ...(n>1?{note:`${n} PDUs per side (${n} whips per feed): above one ${pdu.kW} kW PDU — or feed from busway tap-offs.`}:{})});
  const cur=RACK_PDUS[p.slot.rackPdu??'apc-ap8941'];if(cur&&cur.kW<perFeed)sug.push(`${p.slot.label}: ${cur.model} (${cur.kW} kW) is too small for ${perFeed} kW per cord — use ${n>1?`${n} × `:''}${pdu.vendor} ${pdu.model} on ${n>1?`${n} × `:'a '}${circ.label} whip${n>1?'s':''} per feed.`);
 }
 const it=c.sizingKW,ups=UPS_UNITS.find(u=>u.key===m.electrical.ups.model)??UPS_UNITS[0],needed=Math.max(1,Math.ceil(it/ups.kW)),install=unitsFor(needed,m.electrical.topology);
 const activeUps=tp.multiplier===2?install/2:install;
 const gen=GENERATORS.find(g=>g.key===m.electrical.generator.model)??GENERATORS[0],genN=Math.max(1,Math.ceil(c.facilityKW/gen.kW)),genI=unitsFor(genN,m.electrical.topology);
 const coolKW=c.coolingKW,crah=COOLING_UNITS[m.halls[0]?.crah[0]?.model??'liebert-pex4-100']??COOLING_UNITS['liebert-pex4-100'],airKW=c.airflowCFM[0]/125,crahN=Math.ceil(airKW/crah.kW)+1;
 const ch=CHILLERS.find(x=>x.key===m.mechanical.chiller.model)??CHILLERS[0];
 const sideFeeds=c.feeds.filter(f=>f.side==='A'),perSide=Math.max(1,Math.ceil(it/(sideFeeds[0]?.capacityKW??270)/.8));
 // headroom: how many more average racks before each limit
 const avg=Math.max(.5,c.perRackKW),lim=(name:string,usedKW:number,capKW:number):Limit=>({name,usedKW:Math.round(usedKW*10)/10,capacityKW:Math.round(capKW*10)/10,headroomKW:Math.round((capKW-usedKW)*10)/10,racksMore:Math.max(0,Math.floor((capKW-usedKW)/avg))});
 const limits:Limit[]=[
  ...c.feeds.map(f=>lim(`${labelOf(m,f.id)} (80 % of ${f.capacityKW} kW${tp.feeds===2?', failover':''})`,tp.feeds===2?f.failoverKW:f.normalKW,f.capacityKW*.8)),
  lim(`UPS ${activeUps} × ${ups.kW} kW (${m.electrical.topology})`,it,activeUps*ups.kW*(m.electrical.topology==='N+1'||m.electrical.topology==='2N+1'?(activeUps-1)/activeUps:1)),
  lim(`Generators ${genI} × ${gen.kW} kW`,c.facilityKW,(tp.multiplier===2?genI/2:genI-(m.electrical.topology==='N'?0:1))*gen.kW),
  lim(`CRAH ${c.crahInstalled} × ${crah.kW} kW (N+1)`,airKW,(c.crahInstalled-1)*crah.kW),
  lim(`Chillers ${c.chiller.installed} × ${ch.tons} t (N+1)`,coolKW,Math.max(0,c.chiller.installed-1)*ch.tons*KW_PER_TON),
 ];
 // per-phase: a 3-phase floor PDU panel carries one third per phase
 for(const f of c.feeds)limits.push(lim(`${labelOf(m,f.id)} per phase (⅓ of ${f.capacityKW} kW)`,(tp.feeds===2?f.failoverKW:f.normalKW)/3*1.1,f.capacityKW*.8/3));
 const binding=[...limits].sort((a,b)=>a.racksMore-b.racksMore)[0];
 if(binding)sug.push(`First limit as racks are added: ${binding.name} — ${binding.racksMore} more ${avg} kW rack(s) (${binding.headroomKW} kW headroom).`);
 if(m.electrical.ups.count<install)sug.push(`UPS: install ${install} × ${ups.kva} kVA for ${m.electrical.topology} (${m.electrical.ups.count} now).`);
 if(m.electrical.generator.count<genI)sug.push(`Generators: install ${genI} × ${gen.kW} kW (${m.electrical.generator.count} now).`);
 if(c.crahInstalled<crahN)sug.push(`Cooling: ${crahN} × ${crah.model} for ${Math.round(airKW)} kW air-side with N+1 (${c.crahInstalled} now).`);
 if(c.feeds.length/(tp.feeds)<perSide)sug.push(`Floor PDUs: ${perSide} per side keep each under 80 % on failover.`);
 return {topology:m.electrical.topology,racks,ups:{model:`${ups.vendor} ${ups.model}`,kva:ups.kva,needed,install,runtimeMin:batteryRuntimeMin(ups.runtimeMin,activeUps*ups.kW,tp.multiplier===2?it:it)},
  generator:{model:`${gen.vendor} ${gen.model}`,kW:gen.kW,install:genI,fuelHours:Math.round(gen.tankL/(gen.burnLph*(.25+.75*Math.min(1,c.facilityKW/((tp.multiplier===2?genI/2:genI)*gen.kW))))*10)/10},
  cooling:{kW:coolKW,tons:Math.round(coolKW/KW_PER_TON*10)/10,crahModel:`${crah.vendor} ${crah.model}`,crahCount:crahN,chillers:unitsFor(Math.max(1,Math.ceil(coolKW/KW_PER_TON/ch.tons)),'N+1')},
  pdu:{perSide,model:DISTRIBUTION[0].label},limits,binding,suggestions:sug};
}
