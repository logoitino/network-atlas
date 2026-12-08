/* v38: exportable design package — everything a reviewer or contractor needs, from the live design:
   design-package.html (one printable document: spaces, racks, power one-line, cooling, network & cabling, BOM, labels,
   cross-connects, commissioning L1–L5, Tier gaps, open issues) plus the machine-readable parts as CSV / Markdown.
   Pure: returns a { filename → text } map; the caller zips or downloads it. */
import type {Board} from '../board.ts';
import {CABINETS,COOLING_TYPES,TIERS,TOPOLOGIES,UPS_UNITS} from './catalog.ts';
import {allSlots,calc,dcSite,readDc} from './model.ts';
import {cableSchedule,crossConnects,siteSpaces,spaces,SPACE_ROLES,tia606} from './structured.ts';
import {facilityOf,tierStatus} from './facility.ts';
import {allIssues} from './review.ts';
import {commissioning} from './bringup.ts';
import {dcSummary} from './summary.ts';

export type DesignPackage={files:Record<string,string>;title:string};
const esc=(s:unknown)=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]!));
const csvCell=(v:unknown)=>{const s=String(v??'');return /[",\n]/.test(s)?`"${s.replace(/"/g,'""')}"`:s;};
const csv=(cols:string[],rows:unknown[][])=>[cols.map(csvCell).join(','),...rows.map(r=>r.map(csvCell).join(','))].join('\n')+'\n';
const r1=(v:number)=>Math.round(v*10)/10;

export function designPackage(board:Board,siteId:string):DesignPackage|undefined{
 const site=dcSite(board,siteId),m=readDc(site),c=site?calc(board,site):undefined;if(!site||!m||!c)return;
 const f=facilityOf(site,m),ts=tierStatus(site,m),T=TIERS[ts.tier],iss=allIssues(board,site,c),sched=cableSchedule(board,site),sp=siteSpaces(board,siteId),rackSpace=new Map(spaces(board,site).map(s=>[s.slotId,s]));
 const slots=allSlots(m),rackCalc=new Map(c.racks.map(r=>[r.slotId,r]));
 // spaces
 const spacesRows=[...sp.zones.map(z=>[z.role,z.title,z.name,SPACE_ROLES[z.role].enterprise,`${r1(z.rect.w)} × ${r1(z.rect.d)} m`,SPACE_ROLES[z.role].holds]),
  ...[...new Set(sp.racks.filter(s=>s.kind!=='ER').map(s=>`${s.kind}|${s.row}`))].map(k=>{const [kind,row]=k.split('|'),n=sp.racks.filter(s=>s.kind===kind&&s.row===row).length;return [kind,SPACE_ROLES[kind as 'MDA'].title,`Row ${row}`,SPACE_ROLES[kind as 'MDA'].enterprise,`${n} cabinet(s)`,SPACE_ROLES[kind as 'MDA'].holds];})];
 // racks
 const racksRows=slots.map(p=>{const rc=rackCalc.get(p.slot.id),s=rackSpace.get(p.slot.id),cab=CABINETS[p.slot.cabinet],rk=board.racks.find(r=>r.id===p.slot.rackId);
  return [p.hall.name,p.slot.label??`${p.row.name}${String(p.slot.position+1).padStart(2,'0')}`,rk?.name??'(planned)',s?.kind??'EDA',cab?`${cab.vendor} ${cab.model} ${cab.widthMm}×${cab.depthMm}`:p.slot.cabinet,rc?r1(rc.kW):'',rc?r1(rc.designKW):p.slot.kWDesign,rc?`${rc.uUsed}/${rc.uTotal}`:'',rc?Math.round(rc.weightKg):'',rc?Math.round(rc.floorKgM2):'',p.slot.powerFeedA,p.slot.powerFeedB??'',p.slot.rackPdu??''];});
 // power one-line
 const ups=UPS_UNITS.find(u=>u.key===m.electrical.ups.model),topo=TOPOLOGIES[m.electrical.topology];
 const oneLine=[`POWER ONE-LINE — ${site.name} (${m.electrical.topology}, ${ts.label})`,'',
  `Utility ${m.electrical.utility}${f.utilityFeeds?` × ${f.utilityFeeds} feed(s)`:''}`,
  ` └─ Transformers × ${m.electrical.transformers}`,
  `     └─ Main switchgear ${m.electrical.switchgear} ── ATS ── Generators ${m.electrical.generator.model} × ${m.electrical.generator.count} (${c.generator.fuelHours} h fuel, start ${f.generatorStartS??10} s)`,
  `         └─ UPS ${ups?`${ups.vendor} ${ups.model}`:m.electrical.ups.model} × ${m.electrical.ups.count}${m.electrical.ups.modules?` (${m.electrical.ups.modules} modules)`:''} — ${c.ups.installedKVA} kVA installed / ${c.ups.requiredKVA} kVA required, ${c.ups.runtimeMin} min runtime`,
  `             ├─ Path A: ${c.feeds.filter(x=>x.side==='A').map(x=>`${x.id} ${x.model} ${x.normalKW}/${x.capacityKW} kW (failover ${x.failoverPct} %)`).join('; ')||'—'}`,
  topo.feeds===2?`             └─ Path B: ${c.feeds.filter(x=>x.side==='B').map(x=>`${x.id} ${x.model} ${x.normalKW}/${x.capacityKW} kW (failover ${x.failoverPct} %)`).join('; ')||'—'}`:'             └─ (single path)',
  `                 └─ Rack PDUs A${topo.feeds===2?' + B':''} → PSU 1 → A, PSU 2 → B`,'',
  `IT load ${r1(c.itLoadKW)} kW (design ${r1(c.designKW)} kW) · facility ${r1(c.facilityKW)} kW · PUE ${c.pue}`].join('\n');
 // cooling
 const cool=[`COOLING — ${COOLING_TYPES[m.halls[0]?.coolingType??'crah-slab']?.label??''}`,'',
  ...m.halls.map(h=>`${h.name}: ${COOLING_TYPES[h.coolingType].label}, ${h.containment} containment, ${h.crah.length} CRAH/CRAC (${h.crah.reduce((s,u)=>s+u.kW,0)} kW), ${(h.cdus??[]).length} CDU, supply ${h.supplyC??m.setpoints?.crah?.supplyC??22} °C${h.raisedFloorMm?`, raised floor ${h.raisedFloorMm} mm`:', slab'}, ceiling ${h.ceilingM} m`),
  `Plant: chillers ${m.mechanical.chiller.model} × ${m.mechanical.chiller.count} (${c.chiller.installed}/${c.chiller.needed} needed) · cooling load ${r1(c.coolingKW)} kW (${r1(c.coolingTons)} t)`,
  `CRAH capacity ${c.crahCapacityKW} kW · ${c.crahInstalled} installed / ${c.crahNeeded} needed (Tier ${ts.tier}: ${T.cooling})`,
  `ASHRAE TC9.9 A1 recommended inlet 18–27 °C, dew point −9…15 °C, ≤ 60 % RH${f.humidity?` · room RH target ${f.humidity.rhPct} %`:''}`].join('\n');
 // BOM
 const count=new Map<string,{cat:string;item:string;qty:number;note:string}>(),add=(cat:string,item:string,qty:number,note='')=>{if(!qty)return;const k=`${cat}|${item}`,e=count.get(k);if(e)e.qty+=qty;else count.set(k,{cat,item,qty,note});};
 add('Power','Transformer',m.electrical.transformers);add('Power',`Switchgear ${m.electrical.switchgear}`,1);add('Power',`Generator ${m.electrical.generator.model}`,m.electrical.generator.count);
 add('Power',`UPS ${m.electrical.ups.model}`,m.electrical.ups.count,m.electrical.ups.modules?`${m.electrical.ups.modules} modules`:'');
 for(const h of m.halls){for(const p of h.pdus)add('Power',`${p.kind==='rpp'?'RPP':'Floor PDU'} ${p.model}`,1);for(const b of h.busways)add('Power',`Busway ${b.model}`,1,`${b.tapOffs} tap-offs`);
  for(const u of h.crah)add('Cooling',`CRAH ${u.model}`,1);for(const u of h.cdus??[])add('Cooling',`CDU ${u.model}`,1);}
 add('Cooling',`Chiller ${m.mechanical.chiller.model}`,m.mechanical.chiller.count);
 for(const p of slots){const cab=CABINETS[p.slot.cabinet];add('Cabinets',cab?`${cab.vendor} ${cab.model}`:p.slot.cabinet,1,p.slot.rackId?'':'planned position');}
 for(const d of board.devices.filter(x=>x.rack&&slots.some(p=>p.slot.rackId===x.rack)))add(d.kind==='power'?'Rack power':'IT / network',d.reference??d.modelKey??d.kind,1);
 for(const t of sched.totals)add('Cabling',t.kind,t.count,`${Math.round(t.metres)} m`);
 const bom=[...count.values()].sort((a,b)=>a.cat.localeCompare(b.cat)||a.item.localeCompare(b.item));
 // labels (TIA-606-C): spaces, racks, then every scheduled cable end
 const hallCode=(name:string)=>name.replace(/[^A-Z0-9]/gi,'').slice(-2).toUpperCase()||'H1';
 const labels=[...sp.zones.map(z=>['space',`B1-L1-${z.role}${sp.zones.filter(y=>y.role===z.role).indexOf(z)+1}`,z.name]),
  ...slots.filter(p=>p.slot.rackId).map(p=>['rack',tia606(hallCode(p.hall.name),p.slot.label??p.slot.id),board.racks.find(r=>r.id===p.slot.rackId)?.name??'']),
  ...sched.rows.flatMap(r=>[['cable',r.labelA,`${r.id} end A (${r.kind})`],['cable',r.labelB,`${r.id} end B (${r.kind})`]])];
 // cross-connects
 const xc=crossConnects(m).flatMap(x=>x.records.length?x.records.map(r=>[r.id,x.carrier,r.loa,r.demarc,r.port,r.status]):[['—',x.carrier,'',x.demarc,`${x.count} (count only)`,'']]);
 // commissioning + tier gaps + issues
 const cx=commissioning(board,siteId);
 const gaps=iss.filter(i=>i.severity==='error'||/Tier/.test(i.title));
 const cxMd=['# Commissioning L1–L5','',...cx.flatMap(l=>[`## ${l.done?'✓':'○'} ${l.title}`,l.what,'',...l.items.map(i=>`- [${i.ok?'x':' '}] ${i.label}`),''])].join('\n');
 const tierMd=[`# Tier gap table — target ${ts.label} (${ts.tia})`,'',`Power: design ${ts.power}, required ${ts.requiredPower} — ${ts.meets?'meets':'gap'}`,'',
  '| # | Severity | Area | Gap | Detail |','|---|---|---|---|---|',...gaps.map((g,i)=>`| ${i+1} | ${g.severity} | ${g.category} | ${g.title.replace(/\|/g,'/')} | ${g.detail.replace(/\|/g,'/').replace(/\n/g,' ')} |`),gaps.length?'':'_No gaps._'].join('\n');
 const files:Record<string,string>={
  'summary.md':dcSummary(board,site,{format:'markdown',pullListRows:1000}),
  'spaces.csv':csv(['TIA-942','Space','Name','Enterprise name','Size','Holds'],spacesRows),
  'racks.csv':csv(['Hall','Rack','Board name','Space','Cabinet','kW now','kW design','U used','Weight kg','Floor kg/m²','Feed A','Feed B','Rack PDU'],racksRows),
  'power-one-line.txt':oneLine,'cooling.txt':cool,
  'cable-schedule.csv':sched.csv,
  'bom.csv':csv(['Category','Item','Qty','Note'],bom.map(b=>[b.cat,b.item,b.qty,b.note])),
  'labels.csv':csv(['Type','Label (TIA-606-C)','Describes'],labels),
  'cross-connects.csv':csv(['ID','Carrier','LOA','Demarc','MMR port','Status'],xc),
  'commissioning.md':cxMd,'tier-gaps.md':tierMd,
  'issues.md':['# Open design issues','',...(iss.length?iss.map(i=>`- **${i.severity}** · ${i.category} · ${i.title} — ${i.detail}`):['_None._'])].join('\n'),
 };
 // one printable document
 const tbl=(cols:string[],rows:unknown[][],max=400)=>`<table><thead><tr>${cols.map(x=>`<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.slice(0,max).map(r=>`<tr>${r.map(x=>`<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>${rows.length>max?`<p class="note">${rows.length-max} more rows in the CSV.</p>`:''}`;
 const sec=(id:string,h:string,body:string)=>`<section id="${id}"><h2>${esc(h)}</h2>${body}</section>`;
 const title=`${site.name} — data-center design package`;
 files['design-package.html']=`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
body{font:12.5px/1.45 Inter,system-ui,-apple-system,"Segoe UI",sans-serif;color:#1f2933;max-width:1000px;margin:24px auto;padding:0 20px}
h1{font-size:22px;margin:0}h2{font-size:13px;text-transform:uppercase;letter-spacing:.05em;color:#52606d;border-bottom:1px solid #e3e8ee;padding-bottom:4px;margin:22px 0 8px}
nav a{margin-right:10px;color:#2563eb;text-decoration:none;font-size:12px}table{border-collapse:collapse;width:100%;font-size:11.5px}th,td{padding:3px 6px;border-bottom:1px solid #eef2f6;text-align:left;vertical-align:top}th{color:#52606d;font-weight:600}
pre{background:#f7f9fb;border:1px solid #e3e8ee;border-radius:8px;padding:10px;white-space:pre-wrap;font:11.5px/1.45 ui-monospace,Menlo,monospace}.note{color:#6b7785;font-size:11.5px}.ok{color:#15803d}.gap{color:#b91c1c}
@media print{nav{display:none}body{margin:0;max-width:none}section{break-inside:avoid-page}h2{break-after:avoid}}
</style></head><body><h1>${esc(title)}</h1><p class="note">${esc(ts.label)} (${esc(ts.tia)}) · ${m.electrical.topology} · IT ${r1(c.itLoadKW)} kW (design ${r1(c.designKW)} kW) · PUE ${c.pue} · ${slots.length} cabinet positions · generated by Network Atlas (teaching values, verify against vendor data)</p>
<nav>${[['spaces','Spaces'],['racks','Racks'],['power','Power'],['cooling','Cooling'],['network','Network & cabling'],['bom','BOM'],['labels','Labels'],['xc','Cross-connects'],['cx','Commissioning'],['tier','Tier gaps'],['issues','Issues']].map(([a,b])=>`<a href="#${a}">${b}</a>`).join('')}</nav>
${sec('spaces','Building spaces (TIA-942-B / BICSI 002)',tbl(['TIA-942','Space','Name','Enterprise','Size','Holds'],spacesRows))}
${sec('racks','Racks',tbl(['Hall','Rack','Board name','Space','Cabinet','kW now','kW design','U','kg','kg/m²','Feed A','Feed B','Rack PDU'],racksRows))}
${sec('power','Power chain',`<pre>${esc(oneLine)}</pre>`)}
${sec('cooling','Cooling',`<pre>${esc(cool)}</pre>`)}
${sec('network','Network & structured cabling',`<p>Layout ${esc(m.structuredCabling.layout??'TOR')} · polarity ${esc(m.structuredCabling.polarity)} · ${m.structuredCabling.crossConnect?'cross-connect':'inter-connect'} · ${sched.rows.length} scheduled cables</p>${tbl(['Kind','Count','Metres'],sched.totals.map(t=>[t.kind,t.count,Math.round(t.metres)]))}${tbl(['ID','A end','B end','Type','Length m'],sched.rows.map(r=>[r.id,r.labelA,r.labelB,r.type,r.lengthM]),150)}`)}
${sec('bom','Bill of materials',tbl(['Category','Item','Qty','Note'],bom.map(b=>[b.cat,b.item,b.qty,b.note])))}
${sec('labels','Labels (TIA-606-C)',tbl(['Type','Label','Describes'],labels,200))}
${sec('xc','MMR cross-connects',tbl(['ID','Carrier','LOA','Demarc','MMR port','Status'],xc))}
${sec('cx','Commissioning L1–L5',cx.map(l=>`<p><b class="${l.done?'ok':'gap'}">${l.done?'✓':'○'} ${esc(l.title)}</b> — ${esc(l.what)}<br>${l.items.map(i=>`<span class="${i.ok?'ok':'gap'}">${i.ok?'✓':'○'}</span> ${esc(i.label)}`).join(' · ')}</p>`).join(''))}
${sec('tier',`Tier gap table — ${ts.label}`,gaps.length?tbl(['Severity','Area','Gap','Detail'],gaps.map(g=>[g.severity,g.category,g.title,g.detail])):'<p class="ok">No gaps against the target Tier.</p>')}
${sec('issues','Open issues',iss.length?tbl(['Severity','Area','Issue','Detail'],iss.map(i=>[i.severity,i.category,i.title,i.detail])):'<p class="ok">None.</p>')}
</body></html>`;
 return {files,title};
}
