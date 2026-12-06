/* One-page DC design summary for the export dialog: Tier, IT kW, PUE, power chain, cooling (air + liquid), structured
   cabling totals and pull list, facility checklist and issues — as Markdown or self-contained HTML. */
import type {Board,Site} from '../board.ts';
import {TIERS,TOPOLOGIES} from './catalog.ts';
import {allSlots,calc,dcSite,readDc} from './model.ts';
import {dcimTelemetry} from './dcim.ts';
import {liquidPlan} from './liquid.ts';
import {cableSchedule,compareLayouts,spaces} from './structured.ts';
import {facilityOf,facilitySummary,tierStatus} from './facility.ts';
import {powerPlan} from './powerPlan.ts';
import {allIssues} from './review.ts';

type Block={h:string;rows?:[string,string][];table?:{cols:string[];rows:string[][]};list?:string[];note?:string};
export type DcSummary={title:string;subtitle:string;kpis:[string,string][];blocks:Block[]};
const n0=(v:number)=>Math.round(v).toLocaleString('en-US'),n1=(v:number)=>(Math.round(v*10)/10).toLocaleString('en-US');

export function dcSummaryData(board:Board,site:Site|string,o:{pullListRows?:number;t?:number}={}):DcSummary|undefined{
 const s=typeof site==='string'?dcSite(board,site):site,m=readDc(s),c=s?calc(board,s):undefined;if(!s||!m||!c)return;
 const f=facilityOf(s,m),tier=f.tier??'III',T=TIERS[tier],fs=facilitySummary(board,s)!,lp=liquidPlan(board,s),pp=powerPlan(board,s),tel=dcimTelemetry(board,s,{t:o.t??15*3600});
 const iss=allIssues(board,s,c),sched=cableSchedule(board,s),lay=compareLayouts(board,s).find(x=>x.mode===(m.structuredCabling.layout??'TOR')),sp=spaces(board,s),slots=allSlots(m);
 const liveKW=tel.facility.itKW;
 const blocks:Block[]=[
  {h:'Site & Tier',rows:[['Rating',`${T.label} · ${T.tia}`],['Availability',`${T.availability} (≈ ${T.downtimeH} h/yr)`],['Halls',m.halls.map(h=>`${h.name} ${n1(h.w)} × ${n1(h.d)} m, ${h.raisedFloorMm?`raised floor ${h.raisedFloorMm} mm`:'slab'}, ${h.containment}-aisle containment`).join('; ')],
   ['Cabinets',`${slots.length} positions (${slots.filter(p=>p.slot.rackId).length} built) in ${m.halls.reduce((a,h)=>a+h.rows.length,0)} rows`],['Entrances',fs.entrances.map(e=>`${e.name} → MMR ${e.toMmrM} m (${e.carriers.join(', ')})`).join('; ')+(fs.entrances.length>1?` · ${fs.entranceSeparationM} m apart`:'')]]},
  {h:'Power chain',rows:[['Topology',`${TOPOLOGIES[c.topology].label} · ${tierStatus(s,m).text}`],['IT load',`${n1(c.sizingKW)} kW design · ${n1(liveKW)} kW live (15:00)`],['UPS',`${c.ups.installed} × ${c.ups.model} (${c.ups.battery}) · ${n0(c.ups.installedKVA)} kVA for ${n0(c.ups.requiredKVA)} kVA · ${c.ups.runtimeMin} min`],
   ['Generators',`${c.generator.installed} × ${c.generator.model} · ${n1(c.generator.loadKW)} kW · ${c.generator.fuelHours} h fuel`],['Floor PDUs',`${c.feeds.filter(x=>x.side==='A').length} per side · worst failover ${Math.max(0,...c.feeds.map(x=>x.failoverPct))} %`],
   ...(pp?[['First limit',pp.binding?`${pp.binding.name}: ${pp.binding.headroomKW} kW headroom (≈ +${pp.binding.racksMore} average racks)`:'—'] as [string,string]]:[])]},
  {h:'Cooling',rows:[['Heat',`${n1(c.coolingKW)} kW · ${n1(c.coolingTons)} t · ${n0(c.airflowCFM[0])}–${n0(c.airflowCFM[1])} CFM air`],['CRAH',`${c.crahInstalled} units · ${n0(c.crahCapacityKW)} kW (need ${c.crahNeeded} + ${T.cooling==='2N'?c.crahNeeded:T.cooling==='N+1'?1:0})`],
   ['Chillers',`${c.chiller.installed} × ${c.chiller.tons} t (${c.chiller.model})`],['PUE',`${c.pue.toFixed(2)} design · ${tel.facility.itKW>0?`${tel.facility.pue.toFixed(2)} live`:'— live (no IT load yet)'}`],
   ...(lp&&lp.racks.length?[['Liquid',`${n1(lp.totalLiquidKW)} kW to liquid · ${n1(lp.totalAirKW)} kW residual air · ${lp.racks.length} racks · ${lp.cdus.length} CDUs (${lp.spareCdus} spare) · FWS ${n0(lp.fwsFlowLpm)} L/min`] as [string,string],['TCS',`${lp.tcsSupplyC} → ${lp.tcsSupplyC+10} °C, ≈ ${lp.racks[0].flowLpm} L/min per rack; leak detection ${f.leakDetection?'yes':'NO'}`] as [string,string]]:[])]},
  {h:'Structured cabling',rows:[['Spaces',`MDA ${sp.filter(x=>x.kind==='MDA').map(x=>x.label).join(', ')||'—'} · HDA ${sp.filter(x=>x.kind==='HDA').length} · EDA ${sp.filter(x=>x.kind==='EDA').length} · ER/MMR`],['Access layer',lay?`${lay.mode}: ${lay.switches} switches, ${lay.serverCables} server cables (longest ${lay.longestServerM} m), ${lay.uplinks} uplinks`:'—'],
   ['Polarity',`MPO Method ${m.structuredCabling.polarity} · ${m.structuredCabling.crossConnect?'cross-connect':'inter-connect'} at MDA`],['Totals',sched.totals.map(x=>`${x.count} ${x.kind} (${n0(x.metres)} m)`).join(' · ')||'—']],
   table:{cols:['ID','From → To','Type','Length'],rows:sched.rows.slice(0,o.pullListRows??30).map(r=>[r.id,`${r.labelA} → ${r.labelB}`,r.type,`${r.lengthM} m`])},note:sched.rows.length>(o.pullListRows??30)?`… ${sched.rows.length-(o.pullListRows??30)} more in the CSV pull list.`:undefined},
  {h:'Facility checklist',list:[`${f.grounding.tmgb?'☑':'☐'} TMGB · ${f.grounding.tgbs.length}/${m.halls.length} TGB · ${f.grounding.rackBonding?'☑':'☐'} rack bonding (TIA-607)`,`☑ ${fs.fire} · ${f.fire.vesda?'☑':'☐'} VESDA`,`${f.security.mantrap?'☑':'☐'} mantrap · cage access ${f.security.cageAccess} · ${f.security.cctv?'☑':'☐'} CCTV`,
   `Seismic zone ${f.seismic.zone} · ${f.seismic.bracing?'☑':'☐'} bracing`,`Floor ${fs.floor.maxKgM2} / ${fs.floor.ratingKgM2} kg/m²`,`Lighting ${f.lighting.lux} lx ${f.lighting.occupancySensors?'(occupancy sensors)':''}`,`${f.bms?'☑':'☐'} BMS · ${f.epms?'☑':'☐'} EPMS (${fs.bmsPoints.length} integration points)`,`${fs.entrances.length>=T.entrances?'☑':'☐'} ${fs.entrances.length} fibre entrance(s) (Tier ${tier} needs ${T.entrances})`]},
  {h:`Issues (${iss.filter(i=>i.severity==='error').length} errors · ${iss.filter(i=>i.severity==='warn').length} warnings)`,list:iss.length?iss.slice(0,25).map(i=>`${i.severity==='error'?'✖':i.severity==='warn'?'⚠':'ℹ'} ${i.title}`):['✓ No design issues.']},
 ];
 return {title:`${s.name} — data center design summary`,subtitle:`${tierStatus(s,m).text} · ${m.halls.length} hall(s)`,
  kpis:[['IT load',`${n0(c.sizingKW)} kW`],['PUE',c.pue.toFixed(2)],['UPS',`${c.ups.installed} × ${n0(c.ups.installedKVA/Math.max(1,c.ups.installed))} kVA`],['Generators',`${c.generator.installed} × ${c.generator.unitKW} kW`],['Cooling',`${n0(c.coolingTons)} t`],['Cables',`${sched.rows.length}`]],blocks};
}
const esc=(x:string)=>x.replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]!));
const mdCell=(x:string)=>x.replace(/\|/g,'\\|');
export function dcSummary(board:Board,site:Site|string,o:{format?:'markdown'|'html';pullListRows?:number}={}):string{
 const d=dcSummaryData(board,site,o);if(!d)return '';
 if(o.format==='html'){
  const blk=(b:Block)=>`<section><h2>${esc(b.h)}</h2>${b.rows?`<table class="kv">${b.rows.map(([k,v])=>`<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>`:''}${b.table?`<table class="grid"><thead><tr>${b.table.cols.map(x=>`<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${b.table.rows.map(r=>`<tr>${r.map(x=>`<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`:''}${b.list?`<ul>${b.list.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}${b.note?`<p class="note">${esc(b.note)}</p>`:''}</section>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(d.title)}</title><style>
body{font:13px/1.45 Inter,system-ui,-apple-system,"Segoe UI",sans-serif;color:#1f2933;max-width:960px;margin:24px auto;padding:0 20px}
h1{font-size:22px;margin:0}h2{font-size:13px;text-transform:uppercase;letter-spacing:.05em;color:#52606d;border-bottom:1px solid #e3e8ee;padding-bottom:4px;margin:18px 0 6px}
.sub{color:#6b7785;margin:2px 0 12px}.kpis{display:grid;grid-template-columns:repeat(6,1fr);gap:8px}.kpi{border:1px solid #e3e8ee;border-radius:10px;padding:8px 10px}.kpi span{display:block;font-size:11px;color:#6b7785}.kpi b{font-size:18px}
table{border-collapse:collapse;width:100%}td,th{padding:3px 6px;border-bottom:1px solid #f0f3f6;text-align:left;vertical-align:top}.kv th{width:150px;color:#6b7785;font-weight:500}.grid{font-size:11.5px}.grid th{color:#6b7785;font-size:11px}
ul{margin:4px 0;padding-left:18px}.note{color:#6b7785;font-size:12px}@media print{body{margin:0}section{break-inside:avoid}}
</style></head><body><h1>${esc(d.title)}</h1><p class="sub">${esc(d.subtitle)} · generated by Network Atlas (teaching values)</p>
<div class="kpis">${d.kpis.map(([k,v])=>`<div class="kpi"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>${d.blocks.map(blk).join('')}</body></html>`;
 }
 const out=[`# ${d.title}`,'',`_${d.subtitle} · generated by Network Atlas (teaching values)_`,'',d.kpis.map(([k,v])=>`**${k}:** ${v}`).join(' · '),''];
 for(const b of d.blocks){out.push(`## ${b.h}`,'');if(b.rows){out.push('| | |','|---|---|',...b.rows.map(([k,v])=>`| ${mdCell(k)} | ${mdCell(v)} |`),'');}
  if(b.table){out.push(`| ${b.table.cols.join(' | ')} |`,`|${b.table.cols.map(()=>'---').join('|')}|`,...b.table.rows.map(r=>`| ${r.map(mdCell).join(' | ')} |`),'');}
  if(b.list){out.push(...b.list.map(x=>`- ${x}`),'');}if(b.note)out.push(`_${b.note}_`,'');}
 return out.join('\n');
}
