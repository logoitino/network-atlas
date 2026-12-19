/* Company design export pack: a self-contained print-friendly HTML report, CSV tables, SVG drawings,
   per-device configs and the layout file, bundled as a STORE zip. Pure and deterministic. */
import {coverageRows} from '../features.ts';
import {serializeBoard,ports,type Board,type Device} from '../board.ts';
import {portDisplayName} from '../portNames.ts';
import {portMaxRate} from '../portTelemetry.ts';
import {rackPower,rackThermal} from '../power.ts';
import {ROLE_STYLE,deviceRole,type Role} from '../roles.ts';
import {diagnose,type Diagnosis} from '../net/doctor.ts';
import {bom,cablingSchedule,deviceConfigs,interfaceTable,ipPlan,vlanTable,type Bom} from './data.ts';
import {esc,rackElevationsSVG,titleOf,topologySVG,type ExportOpts} from './svg.ts';
import {csv,zip} from './files.ts';

export {bom,cablingSchedule,deviceConfigs,interfaceTable,ipPlan,vlanTable,cableLengthM} from './data.ts';
export type {Bom,BomRow,IpPlanRow,IfaceRow,CableRow,CableEnd,ConfigFile,VlanRow} from './data.ts';
export {rackElevationsSVG,topologySVG,type ExportOpts} from './svg.ts';
export {csv,zip,unzip,crc32,type CsvColumn} from './files.ts';

const HOSTS=new Set(['workstation','server','ap','phone']);
/** Edge oversubscription: for every switch with host-facing ports, host port capacity ÷ uplink capacity. */
export function oversubscription(b:Board):{device:string;downGbps:number;upGbps:number;ratio:number}[]{
 const rate=(d:Device,p:string)=>{try{return portMaxRate(d,p)||1000;}catch{return 1000;}};
 const out:{device:string;downGbps:number;upGbps:number;ratio:number}[]=[];
 for(const d of b.devices.filter(x=>x.kind==='switch')){
  let dn=0,up=0;
  for(const c of b.cables){const mine=c.a.device===d.id?c.a:c.b.device===d.id?c.b:undefined;if(!mine)continue;const other=b.devices.find(x=>x.id===(mine===c.a?c.b.device:c.a.device));if(!other)continue;
   if(HOSTS.has(other.kind))dn+=rate(d,mine.port);else if(other.kind!=='patch'&&other.kind!=='power')up+=rate(d,mine.port);}
  if(dn&&up)out.push({device:d.name,downGbps:dn/1000,upGbps:up/1000,ratio:Math.round(dn/up*100)/100});
 }
 return out.sort((x,y)=>y.ratio-x.ratio||x.device.localeCompare(y.device));
}

const money=(v:number|undefined,cur?:string)=>v===undefined?'':`${cur?cur+' ':''}${v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const table=(head:string[],rows:(string|number|undefined)[][],cls='')=>`<table${cls?` class="${cls}"`:''}><thead><tr>${head.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${esc(c??'')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

export type ReportOpts=ExportOpts&{/** Pass a diagnosis you already computed, or false to skip the health check (it pings the design and is the slow part on big boards). */diagnosis?:Diagnosis|false};
export function designReport(b:Board,opts:ReportOpts={}):string{
 const t=titleOf(b,opts),B:Bom=bom(b),plan=ipPlan(b),vl=vlanTable(b),cab=cablingSchedule(b),cfg=deviceConfigs(b),ifs=interfaceTable(b);
 let dx:{score:number;summary:string;findings:{severity:string;title:string;detail:string}[]}={score:100,summary:'',findings:[]};
 if(opts.diagnosis===false)dx={score:NaN,summary:'Health check skipped for this export.',findings:[]};
 else try{const d=opts.diagnosis??diagnose(b);dx={score:d.score,summary:d.summary,findings:d.findings};}catch(e){dx={score:0,summary:`Health check unavailable (${(e as Error).message}).`,findings:[]};}
 const sev={error:0,warning:1,tip:2} as Record<string,number>,top=[...dx.findings].sort((x,y)=>(sev[x.severity]??3)-(sev[y.severity]??3)||x.title.localeCompare(y.title)).slice(0,6);
 const roleCount=new Map<Role,number>();for(const d of b.devices){const r=deviceRole(d,b);roleCount.set(r,(roleCount.get(r)??0)+1);}
 const os=oversubscription(b),worst=os[0],median=os.length?os.map(x=>x.ratio).sort((x,y)=>x-y)[Math.floor(os.length/2)]:undefined;
 const upTotal=os.reduce((s,x)=>s+x.upGbps,0),rows=new Set(b.racks.map(r=>r.row??'A')).size;
 const down=cab.filter(c=>c.status==='down').length,cur=B.totals.currency;
 const power=b.racks.map(r=>{const p=rackPower(b,r.id),th=rackThermal(b,r.id);return [r.name,p.feeds,p.drawW,p.usableW,p.capacityW,p.headroomW,th.heatBtu,`${th.inletC} → ${th.exhaustC} °C`,[...p.warnings,...th.warnings].join(' ')||'OK'];});
 const css=`@page{size:A4;margin:14mm}@media print{.page{page-break-before:always;break-before:page}a{color:inherit}article.cfg{break-inside:avoid-page}pre{white-space:pre-wrap}details>summary~*{display:block}}
 :root{color-scheme:light}body{font:13px/1.45 Inter,'Segoe UI',Helvetica,Arial,sans-serif;color:#0f172a;background:#fff;margin:0}main{max-width:1060px;margin:0 auto;padding:24px}
 h1{font-size:26px;margin:0}h2{font-size:18px;border-bottom:2px solid #e2e8f0;padding-bottom:4px;margin:28px 0 10px}h3{font-size:14px;margin:16px 0 6px}
 .title{border:1px solid #cbd5e1;border-radius:10px;padding:16px 20px;background:#f8fafc;display:grid;grid-template-columns:1fr auto;gap:8px}.meta{color:#475569}.meta b{color:#0f172a}
 .kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:12px 0}.kpi{border:1px solid #e2e8f0;border-radius:8px;padding:10px}.kpi b{display:block;font-size:20px}
 table{border-collapse:collapse;width:100%;margin:6px 0 12px;font-size:12px}th,td{border:1px solid #e2e8f0;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f1f5f9}tbody tr:nth-child(even){background:#fafafa}
 .num td:nth-child(n+4):not(:last-child){text-align:right}.sev-error{color:#b91c1c}.sev-warning{color:#b45309}.sev-tip{color:#2563eb}figure{margin:8px 0}figure svg{max-width:100%;height:auto;border:1px solid #e2e8f0;border-radius:8px}
 details{border:1px solid #e2e8f0;border-radius:6px;margin:6px 0;padding:4px 8px}summary{cursor:pointer;font-weight:600}pre{font:11px/1.35 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;background:#f8fafc;padding:8px;border-radius:6px}
 .swatch{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;vertical-align:middle}.muted{color:#64748b}`;
 const H:string[]=[];
 H.push('<!doctype html>',`<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(t.company)}${t.site?` — ${esc(t.site)}`:''} · network design</title><style>${css}</style></head><body><main>`);
 H.push(`<section id="title" class="title"><div><h1>${esc(t.company)}</h1><div class="meta">Network design report</div><div class="meta">Site: <b>${esc(t.site||'—')}</b></div></div><div class="meta" style="text-align:right">Author: <b>${esc(t.author||'—')}</b><br>Revision: <b>${esc(t.revision)}</b><br>Date: <b>${esc(t.date||'—')}</b></div>${b.project?.notes?`<div style="grid-column:1/-1" class="meta">${esc(b.project.notes)}</div>`:''}</section>`);
 H.push(`<section id="summary"><h2>Executive summary</h2><div class="kpis">`,
  `<div class="kpi"><b>${b.devices.length}</b>devices</div><div class="kpi"><b>${b.cables.length}</b>cables${down?` (${down} down)`:''}</div><div class="kpi"><b>${b.racks.length}</b>racks${rows>1?` in ${rows} rows`:''}</div>`,
  `<div class="kpi"><b>${B.totals.ru} U</b>rack space</div><div class="kpi"><b>${(B.totals.powerTypW/1000).toFixed(1)} kW</b>typical power (${(B.totals.powerMaxW/1000).toFixed(1)} kW max)</div>`,
  `${Number.isFinite(dx.score)?`<div class="kpi"><b>${dx.score}/100</b>health score</div>`:''}${B.totals.cost!==undefined?`<div class="kpi"><b>${esc(money(B.totals.cost,cur))}</b>priced items${B.totals.unpriced?` (${B.totals.unpriced} unpriced)`:''}</div>`:''}</div>`,
  table(['Role','Count'],[...roleCount].sort((x,y)=>y[1]-x[1]).map(([r,n])=>[ROLE_STYLE[r].label,n])),
  os.length?`<p><b>Uplink capacity:</b> ${Math.round(upTotal)} Gb/s across ${os.length} edge switch${os.length===1?'':'es'}. <b>Oversubscription:</b> worst ${worst.ratio}:1 on ${esc(worst.device)} (${worst.downGbps} Gb/s down : ${worst.upGbps} Gb/s up), median ${median}:1.</p>`:'<p class="muted">Oversubscription not computable (no switch has both host ports and uplinks).</p>',
  `<h3>Health check</h3><p>${esc(dx.summary)}</p>`,top.length?`<ul>${top.map(f=>`<li class="sev-${esc(f.severity)}"><b>${esc(f.title)}</b> — ${esc(f.detail)}</li>`).join('')}</ul>`:'<p class="muted">No findings.</p>','</section>');
 H.push(`<section id="topology" class="page"><h2>Topology</h2><figure>${topologySVG(b,opts)}</figure></section>`);
 if(b.racks.length)H.push(`<section id="racks" class="page"><h2>Rack elevations</h2><figure>${rackElevationsSVG(b,opts)}</figure></section>`);
 H.push(`<section id="bom" class="page"><h2>Bill of materials</h2>`,table(['Category','Item','Model / part no.','Qty','RU','W each','W total','Unit price','Total','Notes'],B.rows.map(r=>[r.category,r.item,r.model,r.qty,r.ru,r.wEach,r.wTotal,money(r.unitPrice,cur),money(r.total,cur),r.notes]),'num'),
  `<p>Totals: ${B.totals.devices} devices · ${B.totals.ru} U · ${B.totals.powerTypW} W typical (sum of W total) / ${B.totals.powerMaxW} W max · ${B.totals.heatBtu.toLocaleString('en-US')} BTU/h${B.totals.cost!==undefined?` · ${esc(money(B.totals.cost,cur))} for ${B.totals.priced} priced line${B.totals.priced===1?'':'s'}`:''}.</p>`,
  `<p class="muted">Prices appear only where entered in the project price list${B.totals.unpriced?`; ${B.totals.unpriced} line${B.totals.unpriced===1?' has':'s have'} no price`:''}.</p></section>`);
 H.push(`<section id="ip-plan" class="page"><h2>IP plan</h2>`,table(['VLAN','Name','Subnet','Gateway','DHCP','Usable','Used','Free'],plan.map(r=>[r.vlan,r.name,r.subnet,r.gateway,r.dhcp,r.hosts,r.used.length,r.free])),
  '</section>',`<section id="interfaces" class="page"><h2>Interface addresses</h2>${table(['Device','Interface','Address','VLAN','Type','Description'],ifs.map(r=>[r.device,r.interface,r.cidr,r.vlan,r.kind+(r.method?` (${r.method})`:''),r.description]))}</section>`);
 H.push(`<section id="vlans"><h2>VLANs</h2>`,vl.length?table(['VLAN','Name','Subnets','Configured on'],vl.map(v=>[v.id,v.name,v.subnets.join(', '),v.devices.length>8?`${v.devices.slice(0,8).join(', ')} … (+${v.devices.length-8})`:v.devices.join(', ')])):'<p class="muted">No VLANs configured.</p>','</section>');
 H.push(`<section id="cabling" class="page"><h2>Cabling schedule</h2>`,table(['ID','From','Rack/U','To','Rack/U','Type','Length','Status'],cab.map(c=>[c.id,`${c.from.device} ${c.from.port}`,c.from.rack?`${c.from.rack} U${c.from.unit}`:'',`${c.to.device} ${c.to.port}`,c.to.rack?`${c.to.rack} U${c.to.unit}`:'',c.type,`${c.length_m} m`,c.status])),'</section>');
 if(power.length)H.push(`<section id="power"><h2>Power &amp; cooling</h2>`,table(['Rack','Feed','Draw W','Usable W','Capacity W','Headroom W','Heat BTU/h','Inlet → exhaust','Notes'],power),'</section>');
 H.push(`<section id="configs" class="page"><h2>Configuration appendix</h2><p class="muted">${cfg.length} device configuration${cfg.length===1?'':'s'} (also in configs/ in the design pack).</p>`,...cfg.map(c=>`<article class="cfg"><h3>${esc(c.device)} <span class="muted">(${esc(c.flavor)} · ${esc(c.filename)})</span></h3><pre>${esc(c.text)}</pre></article>`),'</section>');
 H.push(`<section id="assumptions"><h2>Assumptions &amp; limitations</h2><ul>`,
  '<li>This is a simulated mock-up built in Network Atlas: link state, routing, DHCP and reachability come from the lab simulator, not from real equipment.</li>',
  '<li>Cable lengths are estimates (in-rack patch 0.5–3 m by U distance; 3 m + 0.6 m per rack position and +3 m per row between racks; map distance otherwise). Survey the site before ordering.</li>',
  '<li>Power figures are typical/maximum class values from public datasheets or illustrative estimates; confirm with vendor power calculators.</li>',
  '<li>Prices are user-entered in the project price list; the tool never invents prices. Lines without a price are excluded from the total.</li>',
  '<li>Configurations are lab renderings of the simulated device state (IOS/IOS XR/NX-OS/EOS running-config, Junos set commands, SONiC config_db.json, Ciena SAOS config) — review before applying to production devices.</li>',
  '</ul>',`<h3>Simulation coverage</h3>`,table(['Area','Feature','In Network Atlas','Notes'],coverageRows().map(r=>[r.area,r.feature,r.status,r.detail])),'</section>');
 H.push('</main></body></html>');
 return H.join('\n');
}

const BOM_COLS=['category','item',{key:'model',label:'model / part no.'},'qty','ru',{key:'wEach',label:'W each'},{key:'wTotal',label:'W total'},{key:'powerMaxW',label:'W max total'},'unitPrice','total','notes'];
export function designPack(b:Board,opts:ReportOpts={}):{name:string;data:string|Uint8Array}[]{
 const t=titleOf(b,opts),B=bom(b),cab=cablingSchedule(b),cfg=deviceConfigs(b);
 const readme=[`${t.company}${t.site?` — ${t.site}`:''} · network design pack`,`Revision ${t.revision}${t.date?` · ${t.date}`:''}${t.author?` · ${t.author}`:''}`,'',
  'Contents','  report.html     Printable design report (open in a browser, print to PDF)','  bom.csv         Bill of materials (chassis, optics, cables, racks & power)','  ip-plan.csv     Subnets, gateways, DHCP ranges and used/free addresses',
  '  interfaces.csv  Every configured interface address','  cabling.csv     Cabling schedule with cable IDs and labels','  topology.svg    Topology diagram',...(b.racks.length?['  racks.svg       Rack elevations (front and rear)']:[]),
  `  configs/        ${cfg.length} device configuration files`,'  layout.json     The Network Atlas board (File → Open to load it again)','',
  `Summary: ${b.devices.length} devices, ${b.cables.length} cables, ${b.racks.length} racks, ${B.totals.ru} U, ${B.totals.powerTypW} W typical.`,
  'Generated by Network Atlas from a simulated design; see report.html "Assumptions & limitations".',''].join('\r\n');
 return [
  {name:'README.txt',data:readme},
  {name:'report.html',data:designReport(b,opts)},
  {name:'bom.csv',data:csv(B.rows,BOM_COLS)},
  {name:'ip-plan.csv',data:csv(ipPlan(b),['vlan','name','subnet','gateway','dhcp','hosts','free','used'])},
  {name:'interfaces.csv',data:csv(interfaceTable(b),['device','interface','cidr','vlan','kind','method','description'])},
  {name:'cabling.csv',data:csv(cab,[{key:'id',label:'id'},{key:'from.device',label:'from_device'},{key:'from.port',label:'from_port'},{key:'from.rack',label:'from_rack'},{key:'from.unit',label:'from_unit'},{key:'to.device',label:'to_device'},{key:'to.port',label:'to_port'},{key:'to.rack',label:'to_rack'},{key:'to.unit',label:'to_unit'},'type',{key:'typeKey',label:'type_key'},'length_m','status','label'])},
  {name:'topology.svg',data:topologySVG(b,opts)},
  ...(b.racks.length?[{name:'racks.svg',data:rackElevationsSVG(b,opts)}]:[]),
  ...cfg.map(c=>({name:`configs/${c.filename}`,data:c.text})),
  {name:'layout.json',data:serializeBoardForHumans(b,1)},
 ];
}
/** Board JSON for people: identical to serializeBoard (internal slot ids stay the keys, so it re-imports unchanged — parseBoard
    ignores the extra field) plus a per-device `portNames` map: slot id → the name printed on the device / its CLI name. */
export function serializeBoardForHumans(b:Board,space?:number):string{const j=JSON.parse(serializeBoard(b)) as {devices:Record<string,unknown>[]};
 j.devices=j.devices.map((dj,i)=>{const d=b.devices[i];const names:Record<string,string>={};for(const p of ports(d)){try{names[p]=portDisplayName(d,p,'cli');}catch{/* no name */}}return {...dj,portNames:names};});
 return JSON.stringify(j,null,space);}
/** designPack bundled as one zip. */
export const designPackZip=(b:Board,opts:ReportOpts={})=>zip(designPack(b,opts));
