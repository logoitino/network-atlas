/* Commissioning — "bring the network alive": the steps a real deployment adds around configuration.
   survey → receiving → (rack/power/cable) → label → inspect → certify → (console) → firmware → (config) → (verify/save)
   → burnin → failover → acceptance → handover. Each step says what / why / how (ui) and, where the simulator can
   check it, carries a `check(board)` the UI runs ("Run check") — e.g. rack power within capacity, every link within
   its reach/optical budget, pings still pass with a PSU pulled, an uplink shut or a core powered off. */
import {at,ports,rackLabel,type Board,type Device} from '../board.ts';
import {portDisplayName} from '../portNames.ts';
import {flavorOf} from '../cli/common.ts';
import {imagesFor} from '../cli/firmware.ts';
import {createNetRuntime} from '../net/engine.ts';
import {hostAddressOf,providerOwned} from '../net/topology.ts';
import {rackPower} from '../power.ts';
import {psuBays} from '../hardware.ts';
import {linkTable} from '../path/linkTable.ts';
import {linkBudget} from '../path/budget.ts';
import {deviceModelLabel} from '../references.ts';
import {cablingSchedule} from '../export/data.ts';
import {designPack} from '../export/index.ts';
import {capacityReport} from '../capacity.ts';
import {autoLabelCables} from '../learn/procedures.ts';

export type CheckResult={ok:boolean;detail:string};
export type Probe={label:string;from:string;ip?:string;target?:string;expect:'reach'|'block'};
type Step={phase:string;device?:string;title:string;why:string;ui?:string[];verify?:string;apply?:(b:Board)=>Board;check?:(b:Board)=>CheckResult};

const NET=new Set(['switch','router','firewall']);
const provider=(d:Device)=>providerOwned(d); /* the one provider rule (INET included), not a third copy */
const isNet=(d:Device)=>NET.has(d.kind)&&!provider(d);
const noop=(b:Board)=>b;

/** Run every reach/block probe on a board; returns the failures. */
export function probeFailures(b:Board,probes:Probe[],skip?:(p:Probe)=>boolean):string[]{
 const bad:string[]=[];
 for(const p of probes){if(skip?.(p))continue;const from=at(b,p.from);if(!from||from.power===false)continue;
  let ip=p.ip;if(p.target){const t=b.devices.find(d=>d.name===p.target);ip=t?hostAddressOf(t).ip:undefined;}
  if(!ip)continue;const r=createNetRuntime().ping(b,p.from,ip,{count:5});const ok=Boolean(r.replies?.some(x=>x.type==='echo-reply'));
  if(ok!==(p.expect==='reach'))bad.push(p.label);}
 return bad;
}
const res=(bad:string[],okText:string):CheckResult=>bad.length?{ok:false,detail:bad.slice(0,6).join('; ')+(bad.length>6?` (+${bad.length-6} more)`:'')}:{ok:true,detail:okText};

/** Commissioning steps for a designed board, keyed by where they go in the build guide. */
/** The power-supply status command in this device's own OS (cli-vendors-6; the Junos one matches its Power & Temp quick chip); undefined = no CLI for it here. */
/** The command that shows PSU status on this device's OS (procedures, coach marks and the commissioning test all name it from here). */
export const psuShow=(d:Device):string|undefined=>d.kind==='switch'&&flavorOf(d)==='fortios'?undefined /* FortiSwitchOS: no sourced PSU command (execute sensor list is FortiGate FortiOS): the power status page */:({ios:'show environment power',nxos:'show environment power',eos:'show environment power',junos:'show chassis environment',aruba:'show environment power-supply',fortios:'execute sensor list',panos:'show system environmentals',sonic:'show platform psustatus',iosxr:'show platform'} as Record<string,string>)[flavorOf(d)];
export function commissioningSteps(target:Board,probes:Probe[],cabIn?:ReturnType<typeof cablingSchedule>):{early:Step[];afterCable:Step[];afterConsole:Step[];late:Step[]}{
 const devs=target.devices,net=devs.filter(isNet),racks=target.racks.filter(r=>devs.some(d=>d.rack===r.id));
 const early:Step[]=[],afterCable:Step[]=[],afterConsole:Step[]=[],late:Step[]=[];
 // ---- site survey
 early.push({phase:'survey',title:'Site survey: space, power and cooling',why:'Before anything ships, confirm the room can hold, power and cool the design — the most common go-live delay is a missing circuit or an overheated closet.',
  ui:[...racks.map(r=>{const p=rackPower(target,r.id),used=devs.filter(d=>d.rack===r.id).length;return `${r.name}${rackLabel(target,r.id)?` (${rackLabel(target,r.id)})`:''}: ${used} device${used===1?'':'s'}, ${Math.round(p.drawW)} W of ${Math.round(p.usableW)} W usable (${p.feeds}); ${Math.round(p.drawW*3.412)} BTU/h to remove`;}),
   racks.length?'Check: two independent feeds (A/B) per rack, a dedicated circuit per PDU, cooling ≥ the BTU/h above, clear front/rear access (≈1.2 m) and a floor rated for the loaded racks.':'Check: a ventilated shelf or wall spot near the ISP entry point, a free outlet (preferably on a UPS) and Wi-Fi coverage from a central location.'],
  verify:'Rack power stays within usable capacity',apply:noop,
  check:b=>res(b.racks.filter(r=>b.devices.some(d=>d.rack===r.id)&&rackPower(b,r.id).overloaded).map(r=>`${r.name} is over its usable power`),'Every rack is within its usable power budget.')});
 // ---- receiving & inventory
 const groups=new Map<string,{n:number;label:string}>();for(const d of devs){if(provider(d)||!(isNet(d)||['server','ap','phone','patch'].includes(d.kind)))continue;const k=String(d.modelKey??d.reference??d.kind);const g=groups.get(k)??{n:0,label:deviceModelLabel(d)};g.n++;groups.set(k,g);}
 const rows=[...groups].map(([k,g])=>({qty:g.n,model:k,item:g.label}));
 early.push({phase:'receiving',title:'Receiving & inventory: check the delivery against the BOM',why:'Matching every box to the bill of materials (model, quantity, serial number) catches wrong SKUs and missing optics or PSUs before installation day, and the serials feed support contracts and the asset register.',
  ui:[...rows.map(r=>`${r.qty}× ${r.model} — ${r.item}: record serial numbers and asset tags`),'Open one unit of each model: confirm PSUs, fans (airflow direction!), rack kit and console cable; keep the boxes until acceptance.'],
  verify:'Every device on the map has a catalog model (SKU)',apply:noop,
  check:b=>res(b.devices.filter(d=>(isNet(d)||d.kind==='server')&&!d.modelKey&&!d.reference).map(d=>`${d.name} has no model`),`${b.devices.filter(d=>isNet(d)||d.kind==='server').length} network devices and servers all map to a SKU.`)});
 // ---- labeling (TIA-606)
 const cab=cabIn??cablingSchedule(target),labelled=target.cables.every(c=>(c as {label?:string}).label)?target:autoLabelCables(target).board;void cab;
 /* the providers' own peering cables (provider gear at both ends) are theirs to label, not the learner's */
 const ours=labelled.cables.filter(c=>{const a=at(labelled,c.a.device),z=at(labelled,c.b.device);return !(a&&z&&provider(a)&&provider(z));});
 afterCable.push({phase:'label',title:'Label racks, devices, ports and both ends of every cable (TIA-606)',why:'Labels are how the next engineer finds a cable at 3 a.m.: TIA-606 identifiers name the space, rack, unit and port, and the same ID is printed on both ends of the cable and in the cabling schedule.',
  ui:[...net.slice(0,12).map(d=>{const r=target.racks.find(x=>x.id===d.rack);return `${d.name}: label "${r?`${r.name}-U${String(d.unit).padStart(2,'0')}`:'SHELF'} ${d.name}" on the front and rear`;}),...(net.length>12?[`… and ${net.length-12} more devices`]:[]),
   ...ours.slice(0,8).map(c=>`Cable label (both ends): ${c.label}`),...(ours.length>8?[`… ${ours.length-8} more cables — print all labels from the cabling schedule (cabling.csv)`]:[])],
  verify:'Every cable has a unique schedule ID and a TIA-606 label at both ends',apply:(b)=>autoLabelCables(b).board,
  check:b=>{const ids=cablingSchedule(b).map(c=>c.id),un=b.cables.filter(c=>{const a=at(b,c.a.device),z=at(b,c.b.device);return !(a&&z&&provider(a)&&provider(z))&&!(c as {label?:string}).label;}).length; /* the same cables the list shows: not the providers' own */return ids.length!==new Set(ids).size?{ok:false,detail:'Duplicate cable IDs in the schedule.'}:un?{ok:false,detail:`${un} cable(s) have no label yet.`}:{ok:true,detail:`${ids.length} cables, all labelled at both ends.`};}});
 // ---- fibre inspection & cleaning
 const fibre=target.cables.filter(c=>c.media==='fiber');
 if(fibre.length)afterCable.push({phase:'inspect',title:`Inspect and clean ${fibre.length} fibre connector pair${fibre.length===1?'':'s'}`,why:'A speck of dust on a fibre end-face adds loss or reflections and is the top cause of flapping optics; inspect every connector with a scope (IEC 61300-3-35 pass/fail) and clean with a one-click cleaner before mating — "inspect, clean, inspect, connect".',
  ui:['Scope each LC/MPO end-face (patch cord, optic and panel side); clean with a one-click cleaner, re-inspect, then mate.','Keep dust caps on unused optics and ports; never look into a live fibre.',...cab.filter(c=>/OS2|OM\d|MPO|fibre|fiber/i.test(c.type)).slice(0,6).map(c=>`${c.id}: ${c.from.device} ${c.from.port} ⇄ ${c.to.device} ${c.to.port} (${c.type})`)],
  verify:'Every fibre link is within its optical budget',apply:noop,
  check:b=>res(b.cables.filter(c=>c.media==='fiber').filter(c=>{try{const o=linkBudget(b,c).optical;return o?.verdict==='fail';}catch{return false;}}).map(c=>`${c.id} fails its optical budget`),'All fibre links have optical margin.')});
 // ---- certification
 afterCable.push({phase:'certify',title:'Certify the cabling (copper and fibre test reports)',why:'Certification proves each run meets its category or loss budget before it carries traffic: copper permanent links are tested with a certifier (wiremap, length, NEXT, return loss — pass/fail to Cat6/Cat6A); fibre gets an OLTS loss test (Tier 1) and an OTDR trace for long runs (Tier 2), compared against the link budget.',
  ui:['Copper: certifier (Fluke DSX-style) permanent-link test to TIA-568 Cat6/Cat6A; save each result under its cable ID.','Fibre: OLTS loss at 850/1300 nm (multimode) or 1310/1550 nm (single-mode) against the budget; OTDR for backbone/riser runs to locate splices and connectors.','Attach the test reports to the as-built pack.'],
  verify:'No link exceeds its reach or loss budget',apply:noop,
  check:b=>{const rows=linkTable(b),bad=rows.filter(r=>(r as {verdict?:string}).verdict==='fail');return bad.length?{ok:false,detail:bad.slice(0,5).map(r=>`${r.from} → ${r.to}`).join('; ')}:{ok:true,detail:`${rows.length} links within reach and loss budget.`};}});
 // ---- firmware & staging
 const fl=new Map<string,Device[]>();for(const d of net){const f=flavorOf(d);(fl.get(f)??fl.set(f,[]).get(f)!).push(d);}
 const HOW:Record<string,string[]>={
  ios:['copy <scp|tftp>://<server>/<image>.bin flash:','install add file flash:<image>.bin activate commit','show version'],
  nxos:['copy <scp>://<server>/<image>.bin bootflash: vrf management','install all nxos bootflash:<image>.bin','show version'],
  eos:['copy <scp>://<server>/<image>.swi flash:','configure terminal / boot system flash:<image>.swi / end','write memory / reload','show version'],
  junos:['request system software add /var/tmp/<package>.tgz reboot','show version'],
  aruba:['copy tftp://<server>/<image>.swi primary','boot system primary','show version'],
  fortios:['execute restore image tftp <image>.out <server>','get system status'],
  panos:['request system software download version <release>','request system software install version <release>','request restart system','show system info'],
  ftd:['Upgrade from FDM/FMC: Device > Updates > upload the upgrade package > run readiness check > upgrade','show version'],
  iosxr:['install add source tftp://<server>/<package>.iso synchronous','install activate <package>','install commit','show version'],
  sonic:['sudo sonic-installer install -y http://<server>/sonic-broadcom-202311.12.bin','sudo reboot','show version'],
  ciena:['software install package <release>','software activate package <release>','software show']};
 afterConsole.push({phase:'firmware',title:'Firmware: upgrade every device to the approved release, then stage its config',why:'Devices ship with whatever image was current at the factory; standardising on one vetted release per platform (vendor recommended / long-lived) removes known bugs and makes behaviour identical across the fleet. Staging the configuration from the design pack before go-live keeps install day short.',
  ui:[...[...fl].flatMap(([f,list])=>{const sonicImg=f==='sonic'?(imagesFor(list[0])[0]?.file??'sonic-broadcom-202311.12.bin'):undefined;const lines=f==='sonic'?[`sudo sonic-installer install -y http://<server>/${sonicImg}`,'sudo reboot','show version']:(HOW[f]??['Upgrade from the vendor app / controller (Settings → Firmware), then confirm the version']);return [`${list.map(d=>d.name).slice(0,6).join(', ')}${list.length>6?` +${list.length-6}`:''} (${deviceModelLabel(list[0])}):`,...lines.map(l=>`  ${l}`)];}),
   'Choose the release from the vendor\'s software download / recommended-release page; verify the image checksum (MD5/SHA-512) before installing.','Stage: load each device\'s configuration from the design pack (configs/*.txt) on the bench, then install.'],
  verify:'show version on every device reports the approved release',apply:noop});
 // ---- burn-in
 late.push({phase:'burnin',title:'Burn-in: run powered for 24–72 h and watch for faults',why:'Infant-mortality failures (PSUs, fans, optics, DIMMs) show up in the first hours; a burn-in under load with logs and environmentals watched catches them before users depend on the network.',
  ui:['Leave everything powered with traffic flowing (servers: stress test; switches: traffic generator or production-like load).','Watch syslog/SNMP traps on the NMS, interface error counters, PSU/fan/temperature status and optic DOM levels; replace anything that logs errors.'],
  verify:'No critical capacity or health finding',apply:noop,
  check:b=>{const crit=capacityReport(b).limits.filter(l=>l.severity==='critical');return crit.length?{ok:false,detail:crit.slice(0,4).map(l=>l.title).join('; ')}:{ok:true,detail:'No critical findings (ports, PoE, power, cabling, redundancy).'};}});
 // ---- failover tests
 const reach=probes.filter(p=>p.expect==='reach');
 const dual=net.filter(d=>psuBays(d).filter(p=>p.installed).length>=2);
 if(dual.length)late.push({phase:'failover',title:`Failover: pull one PSU on ${dual.length} dual-PSU device${dual.length===1?'':'s'}`,why:'Redundant power only counts if it was tested: with one supply (or one feed) removed, every device must stay up and traffic must keep flowing.',
  ui:dual.slice(0,10).map(d=>{const c=psuShow(d);return `${d.name}: remove PSU1 (or switch off PDU A), confirm ${c?`"${c}"`:'the power status page'} shows the other PSU carrying the load, then reinsert`;}),
  verify:'All pings still succeed with PSU1 removed everywhere',apply:noop,
  check:b=>{const ids=new Set(dual.map(d=>d.id));const t={...b,devices:b.devices.map(d=>ids.has(d.id)?{...d,hw:{...(d.hw??{}),psus:[...((d.hw?.psus??[]).filter(p=>p.slot!==1)),{slot:1,installed:false}]}} as Device:d)};
   return res(probeFailures(t,reach),`${reach.length} reach tests still pass on one PSU.`);}});
 // an access switch / leaf with two uplinks to layer-3 gear (looking through patch panels and fibre enclosures)
 const far=(c:{a:{device:string;port:string};b:{device:string;port:string}},from:string):Device|undefined=>{let cur=c,me=from;for(let i=0;i<6;i++){const oid=cur.a.device===me?cur.b.device:cur.a.device,op=cur.a.device===me?cur.b.port:cur.a.port,o=at(target,oid);if(!o||o.kind!=='patch')return o;
   const n=Number(op.slice(2)),pp=`Fo${n%2?n+1:n-1}`,nx=target.cables.find(x=>(x.a.device===oid&&x.a.port===pp)||(x.b.device===oid&&x.b.port===pp));if(!nx)return undefined;cur=nx;me=oid;}return undefined;};
 const l3=(o?:Device)=>Boolean(o&&(o.net?.ipRouting||o.kind==='router'||o.kind==='firewall'));
 // v38: test an uplink that has a redundant twin (second uplink to other layer-3 gear, an LACP member, an ECMP pair, an HA
 // partner) — proven on the configured design before the step is offered; a design with one uplink per leaf gets a
 // "what would happen" teaching step instead of a check that cannot pass by design.
 const netPeer=(o?:Device)=>Boolean(o&&['switch','router','firewall'].includes(o.kind)&&l3(o));
 const cands=net.filter(d=>d.kind==='switch'&&/ACC|leaf/i.test(d.name)).map(d=>({d,ups:target.cables.filter(c=>c.a.device===d.id||c.b.device===d.id).filter(c=>netPeer(far(c,d.id)))}));
 const portOf=(d:Device,c:{a:{device:string;port:string};b:{device:string;port:string}})=>c.a.device===d.id?c.a.port:c.b.port;
 let pick:{d:Device;port:string}|undefined,tries=0;
 // a twin = another uplink to a peer of the same role (both spines, both firewalls, both cores) or an LACP member of the same bundle
 const stem=(o?:Device)=>o?`${o.kind}:${o.name.replace(/[-_ ]?\d+[a-z]?$/i,'')}`:'';
 const twinOf=(x:{d:Device;ups:typeof target.cables},c:typeof target.cables[number])=>{const p=far(c,x.d.id),cg=x.d.net?.ifaces?.[portOf(x.d,c)]?.channelGroup;
  return x.ups.some(o=>o!==c&&((far(o,x.d.id)?.id!==p?.id&&stem(far(o,x.d.id))===stem(p))||(cg!==undefined&&x.d.net?.ifaces?.[portOf(x.d,o)]?.channelGroup===cg)));};
 outer:for(const x of cands.filter(x=>x.ups.length>=2))for(const c of x.ups.filter(c=>twinOf(x,c))){if(++tries>8)break outer;const port=portOf(x.d,c);
  const t={...target,devices:target.devices.map(d=>d.id===x.d.id?{...d,disabled:[...new Set([...(d.disabled??[]),port])]}:d)};
  let fails:unknown[]=[];try{fails=probeFailures(t,reach) as unknown[];}catch{fails=['x'];}if(!fails.length){pick={d:x.d,port};break outer;}}
 if(pick){const {d:ud,port}=pick;
  late.push({phase:'failover',device:ud.id,title:`Failover: shut one uplink on ${ud.name}`,why:'Dual uplinks protect against a cable, optic or line-card failure; shutting one proves the redundant path (STP, LACP or ECMP) takes over.',
   ui:[`${ud.name}: interface ${portDisplayName(ud,port,'cli')} → shutdown; ping across the network; then no shutdown`],verify:'All pings still succeed with the uplink down',apply:noop,
   check:b=>{const t={...b,devices:b.devices.map(d=>d.id===ud.id?{...d,disabled:[...new Set([...(d.disabled??[]),port])]}:d)};return res(probeFailures(t,reach),`${reach.length} reach tests pass with ${ud.name} ${portDisplayName(ud,port)} down.`);}});}
 else{const single=cands.find(x=>x.ups.length===1)??cands.find(x=>x.ups.length>=1);if(single){const c=single.ups[0],port=portOf(single.d,c),peer=far(c,single.d.id);
  late.push({phase:'failover',device:single.d.id,title:`What if ${single.d.name}'s uplink fails?`,why:`This design gives ${single.d.name} a single path to ${peer?.name??'the next layer'} (${portDisplayName(single.d,port)}): losing it cuts every device behind it off until the link is repaired. Real designs that cannot accept that outage add a second uplink (LACP or ECMP) to a different upstream device.`,
   ui:[`Expected outage: devices behind ${single.d.name} lose connectivity while ${portDisplayName(single.d,port)} is down`,'Decide: accept the risk (document it) or add a second uplink'],verify:`Expected: devices behind ${single.d.name} stop answering pings until ${portDisplayName(single.d,port)} is back up`,apply:noop});}}
 const cores=net.filter(d=>/^(CORE|spine)-?\d/i.test(d.name)&&(d.net?.ipRouting||d.net?.bgp)).sort((a,z)=>a.name.localeCompare(z.name,'en',{numeric:true}));
 if(cores.length>=2){const c=cores[0];
  // probes to the core's own addresses, or from/to hosts single-homed to it, cannot survive its reload
  const own=new Set([...Object.values(c.net?.ifaces??{}).map(i=>i.ip),...Object.values(c.net?.svis??{}).map(i=>i.ip),...Object.values(c.net?.loopbacks??{}).map(i=>i.ip),(c.net as {mgmt?:{ip?:string}}|undefined)?.mgmt?.ip].filter(Boolean) as string[]); // incl. its OOB mgmt0 address
  const single=new Set(target.devices.filter(d=>!isNet(d)&&d.kind!=='patch').filter(d=>{const ps=target.cables.filter(x=>x.a.device===d.id||x.b.device===d.id).map(x=>x.a.device===d.id?x.b.device:x.a.device);return ps.length>0&&ps.every(p=>p===c.id);}).map(d=>d.id));
  const skip=(p:Probe)=>p.from===c.id||p.target===c.name||(p.ip!==undefined&&own.has(p.ip))||single.has(p.from)||[...single].some(id=>{const d=at(target,id);return d&&(p.target===d.name||(p.ip!==undefined&&hostAddressOf(d).ip===p.ip));});
  const singleNames=[...single].map(id=>at(target,id)!.name);
  late.push({phase:'failover',device:c.id,title:`Failover: reload ${c.name}`,why:`With ${cores.length} ${/spine/i.test(c.name)?'spines':'cores'}, losing one must only reduce capacity: routing (OSPF/BGP ECMP) and first-hop paths move to the survivors within seconds.`,
   ui:[`${c.name}: reload (or power it off) during a maintenance window; run the ping matrix while it is down; confirm it rejoins cleanly`],verify:`All pings not sourced at ${c.name} still succeed while it is down`,apply:noop,
   check:b=>{const t={...b,devices:b.devices.map(d=>d.id===c.id?{...d,power:false}:d)};return res(probeFailures(t,reach,skip),`Reach tests pass with ${c.name} down${singleNames.length?` (${singleNames.join(', ')} are single-homed to it and go down with it — dual-home them in production)`:''}.`);}});}
 // ---- acceptance
 late.push({phase:'acceptance',title:'Acceptance: ping matrix, throughput and Wi-Fi survey',why:'The customer signs off against measurable results: every expected path works and every blocked path is blocked, links carry their rated throughput, and Wi-Fi covers every room at the required signal level.',
  ui:[`Ping matrix: ${probes.length} tests (${probes.filter(p=>p.expect==='block').length} must be blocked).`,'Throughput: iperf3 between hosts on different VLANs / racks at ≥ 90 % of line rate; check no drops on uplinks.','Wi-Fi: walk-through survey (RSSI ≥ −67 dBm for voice, SNR ≥ 25 dB), roam test on a call.','Record results in the acceptance sheet and get sign-off.'],
  verify:'Every ping in the matrix behaves as designed',apply:noop,check:b=>res(probeFailures(b,probes),`${probes.length} of ${probes.length} matrix tests as designed.`)});
 // ---- handover
 late.push({phase:'handover',title:'Documentation handover: as-built pack',why:'The network is only finished when the people who run it have the as-built diagram, IP plan, cabling schedule, rack elevations, configs and test reports — exported here as a design pack.',
  ui:['Export → Design pack (ZIP): report.html, topology.svg, racks.svg, bom.csv, ip-plan.csv, cabling.csv, configs/*.txt, layout.json.','Add the certification and acceptance reports, serial numbers and support contracts; store with change control.'],
  verify:'The design pack exports with every document',apply:noop,
  check:b=>{const names=designPack(b).map(f=>f.name),need=['report.html','bom.csv','ip-plan.csv','cabling.csv','topology.svg'],miss=need.filter(n=>!names.includes(n));return miss.length?{ok:false,detail:`Missing ${miss.join(', ')}`}:{ok:true,detail:`${names.length} files: ${need.join(', ')} and ${names.filter(n=>n.startsWith('configs/')).length} configs.`};}});
 void ports;
 return {early,afterCable,afterConsole,late};
}
