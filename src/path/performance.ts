/* Performance factors along a traced path: TCP throughput (bottleneck, window/RTT, Mathis loss limit), jitter and
   bufferbloat under load, Wi-Fi airtime, firewall/NAT throughput and session limits, MTU and encapsulation overhead,
   a ranked "what limits performance here" list, and likely failure causes per hop.
   Formulas are textbook (Mathis et al. 1997; bandwidth-delay product; queue delay = buffer / drain rate); inputs that
   are not on the board are stated assumptions. Teaching estimates, not a measurement. */
import {at,type Board,type Device} from '../board.ts';
import {psuBays} from '../hardware.ts';
import {deviceRole} from '../roles.ts';
import {specFor} from '../specs/index.ts';
import {rateLabel} from '../portTelemetry.ts';
import {wifiAssociations} from '../net/topology.ts';
import * as phys from '../net/phys.ts';
import * as faults from '../net/faults.ts';
import {siteInfra,rssiAt,type AccessPoint} from '../world/infra.ts';
import type {PathHop,PathReport} from './endToEnd.ts';
import {fmtTime} from './format.ts';

export type Encap='none'|'vxlan'|'geneve'|'gre'|'ipsec'|'wireguard'|'mpls';
/** Per-packet overhead added inside the path MTU (bytes, IPv4 outer). IPsec ESP tunnel AES-GCM ≈ 54–73 B with padding. */
export const ENCAP_OVERHEAD:Record<Encap,{bytes:number;label:string}>={none:{bytes:0,label:'No overlay'},vxlan:{bytes:50,label:'VXLAN (outer Eth 14 + IP 20 + UDP 8 + VXLAN 8)'},geneve:{bytes:58,label:'Geneve (VXLAN + 8 B options, typical)'},
 gre:{bytes:24,label:'GRE (IP 20 + GRE 4)'},ipsec:{bytes:73,label:'IPsec ESP tunnel, AES-GCM (IP 20 + ESP 8 + IV 8 + ICV 16 + pad ≤ 17 + NAT-T UDP 8)'},wireguard:{bytes:60,label:'WireGuard (IP 20 + UDP 8 + WG 32)'},mpls:{bytes:8,label:'MPLS (2 labels × 4 B)'}};
export type PerfOptions={encap?:Encap;/** Receive window the hosts autotune to (bytes). Default 4 MiB (modern Linux/Windows autotuning). */rwndBytes?:number;
 /** Extra RTT beyond the ISP POP to a typical Internet server (ms). Default 20 ms. */internetRttMs?:number};

/** `contention`: a fair share when every user/port is busy (not a single-flow ceiling); excluded from the headline TCP figure. */
export type Limiter={factor:string;mbps:number;where?:string;deviceId?:string;fix:string;contention?:true};
export type WifiHop={apId:string;apName:string;clientId:string;rssiDbm:number;rssiSource:'engine'|'heat map'|'assumed';
 /** Client radio: from the engine association, the client's datasheet, or assumed (2×2 Wi-Fi 6). */client:{standard:string;streams:number;maxWidthMhz:number;source:'engine'|'spec'|'assumed'};band:string;widthMhz:number;mcs:number;phyMbps:number;
 coChannelAps:number;clients:number;airtimeShare:number;effectiveMbps:number;airtimeMs:number;lossPct:number;notes:string[]};
export type FwLimit={deviceId:string;name:string;plainGbps?:number;inspectedGbps?:number;inspectedLabel?:string;maxSessions?:number;newSessionsPerSec?:number;natEntries?:number;
 estSessions:number;sessionPct?:number;notes:string[]};
export type MtuInfo={pathMtu:number;minAt?:string;encap:Encap;overheadB:number;innerMtu:number;mssBytes:number;fragmentation:boolean;notes:string[]};
export type Bufferbloat={hop:string;deviceId:string;bufferMB?:number;queueMB:number;drainMbps:number;queueMs:number;basis:'spec'|'assumed'};
export type FailureCause={hop:number;deviceId?:string;cableId?:string;layer:'L1'|'L2'|'L3'|'power'|'thermal';severity:'high'|'medium'|'low';title:string;detail:string;source:'path'|'engine';
 /** Engine fault-catalog key (src/net/faults.ts) with its symptoms and fix, when the catalog has it. */cause?:string;symptoms?:string[];fix?:string;
 /** True when the engine has this fault injected right now (not just a risk). */active?:boolean};
export type PathPerformance={
 rttMs:number;rttBasis:string;mssBytes:number;rwndBytes:number;
 tcp:{mbps:number;limitedBy:string;bottleneckMbps:number;windowMbps:number;mathisMbps:number;lossPct:number;notes:string[]};
 jitter:{idleMs:number;loadedMs:number;worstQueue?:Bufferbloat;queues:Bufferbloat[];notes:string[]};
 wifi?:WifiHop;firewalls:FwLimit[];mtu:MtuInfo;limiters:Limiter[];failures:FailureCause[]};

const r1=(n:number)=>Math.round(n*10)/10,r2=(n:number)=>Math.round(n*100)/100,r3=(n:number)=>Math.round(n*1000)/1000;

// ─────────────────────────────── Wi-Fi: RSSI → MCS (802.11ax, 2 spatial streams, 80 MHz, 0.8 µs GI); teaching table
export const AX_MCS:{rssi:number;mcs:number;mbps:number}[]=[{rssi:-50,mcs:11,mbps:1201},{rssi:-53,mcs:10,mbps:1081},{rssi:-56,mcs:9,mbps:961},{rssi:-58,mcs:8,mbps:865},{rssi:-62,mcs:7,mbps:721},
 {rssi:-65,mcs:6,mbps:649},{rssi:-68,mcs:5,mbps:577},{rssi:-71,mcs:4,mbps:433},{rssi:-74,mcs:3,mbps:288},{rssi:-77,mcs:2,mbps:216},{rssi:-80,mcs:1,mbps:144},{rssi:-83,mcs:0,mbps:72}];
export function mcsFor(rssi:number,widthMhz=80,streams=2):{mcs:number;phyMbps:number}{
 const row=AX_MCS.find(x=>rssi>=x.rssi);if(!row)return {mcs:-1,phyMbps:0};
 return {mcs:row.mcs,phyMbps:Math.round(row.mbps*(widthMhz/80)*(Math.min(4,streams)/2))};
}
const wifiLossPct=(rssi:number)=>rssi>=-65?0.01:rssi>=-72?0.1:rssi>=-78?1:3;

/** Client radio capability from its datasheet text (e.g. "Wi-Fi 6E (Intel AX211)"), else undefined. */
function clientRadio(d:Device):{standard:string;streams:number;maxWidthMhz:number}|undefined{
 const w=specFor(d)?.endpoint?.wifi;if(!w)return;
 // The first standard named is the shipped radio ("Wi-Fi 6E (AX211) or Wi-Fi 7 option" → Wi-Fi 6E).
 const first=w.match(/wi-?fi\s*(7|6e|6|5)/i)?.[1]?.toUpperCase();
 const std=first==='7'?'Wi-Fi 7':first==='6E'?'Wi-Fi 6E':first==='5'?'Wi-Fi 5':'Wi-Fi 6';
 const ss=Number(w.match(/(\d)\s*[x×]\s*\d/)?.[1]??(/ax2\d\d|be2\d\d/i.test(w)?2:2));
 return {standard:std,streams:ss,maxWidthMhz:std==='Wi-Fi 7'?320:std==='Wi-Fi 6E'?160:80};
}
type EngineAssoc={rssi?:number;rssiDbm?:number;band?:string;channel?:number;widthMhz?:number;width?:number;mcs?:number;streams?:number;standard?:string};
function wifiHop(b:Board,client:Device,ap:Device):WifiHop{
 const notes:string[]=[];const spec=specFor(ap)?.wireless;
 const radio5=spec?.radios.find(r=>/^5/.test(r.band))??spec?.radios[0];
 const assoc=(()=>{try{return wifiAssociations(b).find(x=>x.client.id===client.id) as (ReturnType<typeof wifiAssociations>[number]&EngineAssoc)|undefined;}catch{return undefined;}})();
 // Client radio: engine association (when RF association lands) → client datasheet → assumed 2×2 Wi-Fi 6.
 const cr=clientRadio(client);
 const clientInfo:WifiHop['client']=typeof assoc?.streams==='number'?{standard:assoc.standard??'Wi-Fi 6',streams:assoc.streams,maxWidthMhz:assoc.widthMhz??assoc.width??80,source:'engine'}:cr?{...cr,source:'spec'}:{standard:'Wi-Fi 6',streams:2,maxWidthMhz:80,source:'assumed'};
 const streams=Math.min(clientInfo.streams,radio5?.streams??2);
 const apWidth=spec?.standard==='Wi-Fi 7'?320:spec?.standard==='Wi-Fi 6E'?160:80;
 // Enterprise channel plans run 5 GHz at 80 MHz; wider only when the engine reports it.
 const width=typeof (assoc?.widthMhz??assoc?.width)==='number'?(assoc!.widthMhz??assoc!.width)!:Math.min(80,clientInfo.maxWidthMhz,apWidth);
 let rssi=-62,src:WifiHop['rssiSource']='assumed',coCh=0;
 const engineRssi=assoc?.rssi??assoc?.rssiDbm;
 if(typeof engineRssi==='number'){rssi=engineRssi;src='engine';notes.push(`RSSI ${rssi} dBm from the engine's RF association${assoc?.channel?` (channel ${assoc.channel})`:''}.`);}
 const site=client.site?b.sites?.find(s=>s.id===client.site):undefined,zone=site?.zones?.find(z=>z.id===client.zone);
 if(site&&zone){
  try{const inf=siteInfra(b,site),me=inf.aps.find((a:AccessPoint)=>a.device===ap.id);const walls=inf.walls;
   if(me){const p={x:site.x+zone.x+zone.w/2,y:site.y+zone.y+zone.h/2,floor:zone.floor??1};
    if(src==='assumed'){rssi=r1(rssiAt(me,p,'5',walls));src='heat map';notes.push(`RSSI from the site heat map at ${zone.name} (5 GHz, channel ${me.ch['5']||'auto'}).`);}
    coCh=inf.aps.filter((a:AccessPoint)=>a.id!==me.id&&!a.planned&&a.ch['5']&&a.ch['5']===me.ch['5']&&rssiAt(a,p,'5',walls)>-82).length;}}
  catch{/* world model unavailable: keep the assumption */}
 }
 if(src==='assumed')notes.push('Signal strength assumed −62 dBm (no RF association or site heat map for this client) — place the client in a site zone to measure it.');
 if(clientInfo.source==='assumed')notes.push('Client radio assumed 2×2 Wi-Fi 6 (no Wi-Fi capability in its datasheet data).');
 else notes.push(`Client radio ${clientInfo.standard} ${clientInfo.streams}×${clientInfo.streams} (from ${clientInfo.source==='engine'?'the association':'its datasheet'}).`);
 const clients=Math.max(1,wifiAssociations(b).filter(x=>x.ap?.id===ap.id).length);
 let {mcs,phyMbps}=typeof assoc?.mcs==='number'?{mcs:assoc.mcs,phyMbps:(AX_MCS.find(x=>x.mcs===assoc.mcs)?.mbps??0)*(width/80)*(streams/2)}:mcsFor(rssi,width,streams);
 if(clientInfo.standard==='Wi-Fi 5'&&mcs>9){phyMbps=Math.round(phyMbps*(AX_MCS.find(x=>x.mcs===9)!.mbps/AX_MCS.find(x=>x.mcs===mcs)!.mbps)*0.9);mcs=9;notes.push('Wi-Fi 5 client: capped at VHT MCS 9.');}
 phyMbps=Math.round(phyMbps);
 // Airtime: MAC efficiency ≈ 65 % of PHY; co-channel APs share the channel; ~30 % of associated clients busy at once.
 const share=1/((1+coCh)*Math.max(1,Math.round(clients*0.3)));
 const eff=Math.round(phyMbps*0.65*share);
 const airtimeMs=r2(1.5*(1+coCh)+0.2*Math.max(0,clients-1)+(phyMbps?1500*8/(phyMbps*1000):10));
 if(rssi<-67)notes.push(`Weak signal ${rssi} dBm: MCS ${mcs} — move the AP closer or add one (target ≥ −67 dBm for voice/video).`);
 if(coCh)notes.push(`${coCh} co-channel AP${coCh>1?'s':''} audible (> −82 dBm) share the airtime: re-plan channels or lower power.`);
 if(clients>(spec?.recommendedClients??50))notes.push(`${clients} clients exceed the AP's recommended ${spec?.recommendedClients??50}.`);
 return {apId:ap.id,apName:ap.name,clientId:client.id,rssiDbm:rssi,rssiSource:src,client:clientInfo,band:assoc?.band??'5 GHz',widthMhz:width,mcs,phyMbps,coChannelAps:coCh,clients,airtimeShare:r3(share),effectiveMbps:eff,airtimeMs,lossPct:wifiLossPct(rssi),notes};
}

// ─────────────────────────────── firewalls / NAT
function fwLimit(b:Board,d:Device,endpoints:number):FwLimit|undefined{
 const s=specFor(d),fw=s?.firewall;const nat=Boolean(d.net?.nat);
 if(!fw&&!nat&&d.kind!=='firewall')return;
 const inspected=fw?.threatProtectionGbps??fw?.ngfwGbps??fw?.ipsGbps;
 const est=Math.max(1,endpoints)*120;// ≈ 100–150 concurrent flows per active user (browser, apps, telemetry): assumption
 const notes:string[]=[];
 if(inspected&&fw?.firewallThroughputGbps)notes.push(`${rateLabel(fw.firewallThroughputGbps*1000)} plain firewall, ${rateLabel(inspected*1000)} with ${fw.threatProtectionGbps?'threat protection':fw.ngfwGbps?'NGFW (App-ID) inspection':'IPS'} enabled.`);
 else if(inspected)notes.push(`${rateLabel(inspected*1000)} with IPS/IDS enabled (datasheet).`);
 else if(fw?.firewallThroughputGbps)notes.push(`${rateLabel(fw.firewallThroughputGbps*1000)} firewall throughput (datasheet; inspection features lower it).`);
 else notes.push('No throughput figure in the datasheet data for this model.');
 const max=fw?.maxSessions??s?.natEntries;
 return {deviceId:d.id,name:d.name,...(fw?.firewallThroughputGbps?{plainGbps:fw.firewallThroughputGbps}:{}),...(inspected?{inspectedGbps:inspected,inspectedLabel:fw?.threatProtectionGbps?'threat protection':fw?.ngfwGbps?'NGFW':'IPS'}:{}),
  ...(fw?.maxSessions?{maxSessions:fw.maxSessions}:{}),...(fw?.newSessionsPerSec?{newSessionsPerSec:fw.newSessionsPerSec}:{}),...(s?.natEntries?{natEntries:s.natEntries}:{}),
  estSessions:est,...(max?{sessionPct:Math.round(est/max*100)}:{}),notes:[...notes,`≈ ${est.toLocaleString('en-US')} concurrent sessions for ${endpoints} endpoints (≈ 120 each, assumption).`]};
}

// ─────────────────────────────── MTU / encapsulation
function detectEncap(b:Board,hops:PathHop[]):Encap{
 const txt=hops.map(h=>{const d=at(b,h.deviceId);return d?`${d.name} ${(d.net?.features??[]).join(' ')} ${JSON.stringify((d.net as Record<string,unknown>|undefined)?.['vxlan']??'')} ${JSON.stringify((d.net as Record<string,unknown>|undefined)?.['crypto']??'')}`:'';}).join(' ').toLowerCase();
 return /wireguard|\bwg\d/.test(txt)?'wireguard':/ipsec|crypto map|ikev2|site-to-site vpn/.test(txt)?'ipsec':/nv overlay|vxlan|\bnve\b|evpn/.test(txt)?'vxlan':/\bgre\b|tunnel/.test(txt)?'gre':'none';
}
function mtuInfo(b:Board,hops:PathHop[],encap:Encap):MtuInfo{
 let pathMtu=Infinity,minAt:string|undefined;
 for(const h of hops){const d=at(b,h.deviceId);if(!d)continue;for(const p of [h.inPort,h.outPort]){if(!p)continue;const m=d.net?.ifaces?.[p]?.mtu??1500;if(m<pathMtu){pathMtu=m;minAt=`${h.name} ${p===h.inPort?h.inPortName:h.outPortName}`;}}}
 if(!Number.isFinite(pathMtu))pathMtu=1500;
 const oh=ENCAP_OVERHEAD[encap].bytes,inner=pathMtu-oh,notes:string[]=[];
 const frag=encap!=='none'&&inner<1500;
 if(encap!=='none')notes.push(`${ENCAP_OVERHEAD[encap].label}: ${oh} B per packet (${r1(oh/(pathMtu)*100)} % of a full frame).`);
 if(frag)notes.push(`Overlay leaves ${inner} B for the inner packet: 1500 B host packets will be fragmented or dropped (DF set). Raise the underlay MTU to ≥ ${1500+oh} (jumbo 9216 in a fabric) or clamp TCP MSS to ${inner-40}.`);
 else if(encap!=='none')notes.push(`Underlay MTU ${pathMtu} carries 1500 B inner packets without fragmentation.`);
 if(pathMtu>1500&&encap==='none')notes.push(`Jumbo MTU ${pathMtu} end to end: hosts must also use it to benefit.`);
 return {pathMtu,...(minAt?{minAt}:{}),encap,overheadB:oh,innerMtu:inner,mssBytes:Math.min(1460,inner-40),fragmentation:frag,notes};
}

// ─────────────────────────────── failure causes
type CatalogEntry={cause:string;layer:number;title:string;symptoms?:string[];rootCause?:string;fix?:string};
type ActiveFault={cause:string;target:{device?:string;cable?:string;port?:string}};
const ns=faults as unknown as Record<string,unknown>;
/** Engine fault catalog (src/net/faults.ts FAULT_CATALOG), read defensively. */
const catalog=():CatalogEntry[]=>{const c=ns['FAULT_CATALOG'];return Array.isArray(c)?c as CatalogEntry[]:[];};
const LAYER:Record<number,FailureCause['layer']>={1:'L1',2:'L2',3:'L3',4:'L3',7:'L3',0:'power'};
function withCatalog(f:FailureCause,cause:string):FailureCause{const e=catalog().find(x=>x.cause===cause);return e?{...f,cause,...(e.symptoms?{symptoms:e.symptoms}:{}),...(e.fix?{fix:e.fix}:{})}:{...f,cause};}
/** Faults injected on the board right now (Device / cable targets on this path). */
function activeFaults(b:Board,ids:Set<string>,hopOf:(id:string)=>number):FailureCause[]{
 const f=ns['faultsOf'];if(typeof f!=='function')return [];
 try{const list=(f as (b:Board)=>unknown)(b);if(!Array.isArray(list))return [];
  return (list as ActiveFault[]).filter(x=>x?.target&&(ids.has(x.target.device??'')||ids.has(x.target.cable??''))).map(x=>{const e=catalog().find(c=>c.cause===x.cause);const id=x.target.device??x.target.cable??'';
   if((x as ActiveFault&{hidden?:boolean}).hidden){const sym=ns['symptomOf'];const t=typeof sym==='function'?String((sym as (b:Board,f:unknown)=>string)(b,x)):'Something is wrong on this path'; /* mystery fault: symptom only, never the cause or fix */
    return {hop:hopOf(id),...(x.target.device?{deviceId:x.target.device}:{}),...(x.target.cable?{cableId:x.target.cable}:{}),layer:LAYER[e?.layer??1]??'L1',severity:'high' as const,title:t,detail:'Mystery fault: investigate with counters, logs and traceroute.',source:'engine' as const,active:true};}
   return {hop:hopOf(id),...(x.target.device?{deviceId:x.target.device}:{}),...(x.target.cable?{cableId:x.target.cable}:{}),layer:LAYER[e?.layer??1]??'L1',severity:'high' as const,title:`Active fault: ${e?.title??x.cause}`,detail:e?.rootCause??'Injected by the fault simulator.',source:'engine' as const,cause:x.cause,active:true,...(e?.symptoms?{symptoms:e.symptoms}:{}),...(e?.fix?{fix:e.fix}:{})};});}
 catch{return [];}
}
function failureCauses(b:Board,hops:PathHop[],wifi:WifiHop|undefined,mtu:MtuInfo,fws:FwLimit[]):FailureCause[]{
 const raw:[FailureCause,string?][]=[];const out={push:(f:FailureCause,cause?:string)=>raw.push([f,cause])};
 const therm=(()=>{try{return phys.thermals(b);}catch{return undefined;}})();
 hops.forEach((h,i)=>{
  const d=at(b,h.deviceId);if(!d)return;
  try{const p=psuBays(d);if(i>0&&i<hops.length-1&&p.length>=1&&p.filter(x=>x.ok).length===1&&['switch','router','firewall'].includes(d.kind))out.push({hop:i,deviceId:d.id,layer:'power',severity:p.length===1?'medium':'high',title:`${d.name} runs on a single PSU`,detail:p.length===1?'Fixed single power supply: one PSU or feed failure takes the hop down.':'Only one of its PSUs is working: the redundant PSU is missing or failed.',source:'path'},'psu-loss');}catch{/* no PSU model */}
  const t=therm?.get(d.id);if(t&&t.state!=='ok')out.push({hop:i,deviceId:d.id,layer:'thermal',severity:t.state==='warn'?'medium':'high',title:`${d.name} thermal ${t.state} (inlet ${t.inletC} °C)`,detail:t.reason??'Cooling margin is low: fans at high speed, ASIC near throttle.',source:'path'},'thermal');
  const L=h.link,bud=L?.budget;if(!L)return;
  const o=bud?.gpon??bud?.optical;
  // Short-reach IEEE budgets already include penalties (required margin 0): flag below 1 dB; long-reach / access below their design margin.
  const tight=o?(o.requiredMarginDb===0?o.marginDb<1:o.marginDb<o.requiredMarginDb):false,critical=o?(o.requiredMarginDb===0?o.marginDb<0.5:o.marginDb<o.requiredMarginDb/2):false;
  if(o&&tight)out.push({hop:i,cableId:L.cableId,layer:'L1',severity:critical?'high':'medium',title:`Dirty-connector risk on ${h.name} → ${hops[i+1]?.name}`,detail:`Optical margin is only ${o.marginDb} dB: one contaminated LC/MPO end face adds 0.5–1 dB and can push the link into errors. Inspect and clean (IEC 61300-3-35) before every mate.`,source:'path'},'dirty-connector');
  if(bud?.medium==='om4'&&L.cableType?.startsWith('mpo'))out.push({hop:i,cableId:L.cableId,layer:'L1',severity:'low',title:`MPO polarity / end-face risk on ${h.name}`,detail:'Parallel optics need Type B polarity end to end and clean MPO ferrules; one bad fibre takes the whole lane group down.',source:'path'},'mpo-polarity');
  if(bud?.poe&&(bud.poe.lengthM>80||bud.poe.type>=3))out.push({hop:i,cableId:L.cableId,layer:'power',severity:bud.poe.verdict==='fail'?'high':bud.poe.type>=3&&bud.poe.lengthM>80?'medium':'low',title:`PoE heat on a ${bud.poe.lengthM} m run (class ${bud.poe.cls})`,detail:`${bud.poe.lossW} W dissipated in the cable; in warm ceilings or large bundles conductor resistance rises and the PD may brown out. Prefer 23 AWG Cat6A and smaller bundles.`,source:'path'},'poe-overload');
  if(bud&&/^cat/.test(bud.medium)&&bud.reach.pct>=90)out.push({hop:i,cableId:L.cableId,layer:'L1',severity:bud.reach.verdict==='fail'?'high':'medium',title:`Copper near its limit on ${h.name} → ${hops[i+1]?.name}`,detail:`${bud.reach.lengthM} m of ${bud.mediumLabel} for ${bud.reach.standard} (${bud.reach.pct}% of reach): CRC errors and speed down-shift under heat or alien crosstalk.`,source:'path'});
  // speed step-down into a shallow buffer: microburst drops
  const prev=hops[i-1]?.link;
  if(prev&&prev.speedMbps>0&&L.speedMbps>0&&prev.speedMbps>=L.speedMbps*4){const buf=specFor(d)?.bufferMB;
   if(buf===undefined||buf<16)out.push({hop:i,deviceId:d.id,layer:'L2',severity:buf!==undefined&&buf<4?'high':'medium',title:`Speed step-down at ${d.name} (${rateLabel(prev.speedMbps)} → ${rateLabel(L.speedMbps)})`,detail:`Bursts arriving at ${rateLabel(prev.speedMbps)} drain at ${rateLabel(L.speedMbps)} into ${buf!==undefined?`a ${buf} MB shared buffer`:'an unknown (likely shallow) buffer'}: microburst drops show as TCP retransmits. Use QoS / AQM or a deeper-buffer platform.`,source:'path'},'microburst');}
  if(!L.up)out.push({hop:i,cableId:L.cableId,layer:'L1',severity:'high',title:`Link down: ${h.name} → ${hops[i+1]?.name}`,detail:L.reason,source:'path'});
 });
 // L3: the first-hop gateway without a standby (HSRP/VRRP) is a single point of failure for every host behind it
 const gw=hops.find(h=>h.l3.routed&&h.index>0);const gd=gw?at(b,gw.deviceId):undefined;
 if(gd){const svis=Object.values(gd.net?.svis??{}),standby=svis.some(s=>s.standby&&Object.keys(s.standby).length)||Object.values(gd.net?.ifaces??{}).some(f=>(f as {standby?:object}).standby);
  if(!standby)out.push({hop:gw!.index,deviceId:gd.id,layer:'L3',severity:'medium',title:`No first-hop redundancy on ${gd.name}`,detail:'The default gateway has no HSRP/VRRP standby: a reload or failure of this device cuts every host on the subnet off until it returns.',source:'path'});}
 if(wifi&&(wifi.rssiDbm<-70||wifi.coChannelAps>1))out.push({hop:0,deviceId:wifi.clientId,layer:'L1',severity:wifi.rssiDbm<-75?'high':'medium',title:`Wi-Fi retries and roaming risk (${wifi.rssiDbm} dBm, ${wifi.coChannelAps} co-channel AP${wifi.coChannelAps===1?'':'s'})`,detail:'Low SNR and contention cause retransmissions, rate drops and sticky-client roaming: the first thing users notice as slow or choppy calls.',source:'path'},'wifi-interference');
 if(mtu.fragmentation)out.push({hop:0,layer:'L3',severity:'high',title:`MTU black-hole risk with ${mtu.encap.toUpperCase()} (${mtu.overheadB} B over a ${mtu.pathMtu} B underlay)`,detail:mtu.notes.at(-1)??'',source:'path'},'mtu-blackhole');
 for(const f of fws)if(f.sessionPct!==undefined&&f.sessionPct>=70)out.push({hop:hops.findIndex(h=>h.deviceId===f.deviceId),deviceId:f.deviceId,layer:'L3',severity:f.sessionPct>=100?'high':'medium',title:`${f.name} session / NAT table ${f.sessionPct}% full`,detail:'New flows are dropped once the table is full (pages half-load, calls fail to set up).',source:'path'},'nat-exhaustion');
 const ids=new Set<string>([...hops.map(h=>h.deviceId),...hops.map(h=>h.link?.cableId).filter((x):x is string=>Boolean(x))]);
 const hopOf=(id:string)=>hops.findIndex(h=>h.deviceId===id||h.link?.cableId===id);
 const engine=activeFaults(b,ids,hopOf);
 const mine=raw.map(([f,c])=>c?withCatalog(f,c):f);
 const rank={high:0,medium:1,low:2};
 return [...engine,...mine].sort((a,b)=>Number(Boolean(b.active))-Number(Boolean(a.active))||rank[a.severity]-rank[b.severity]||a.hop-b.hop);
}

// ─────────────────────────────── main
export function pathPerformance(b:Board,r:PathReport,o:PerfOptions={}):PathPerformance{
 const hops=r.hops,toInternet=r.target==='internet'&&hops.at(-1)?.role==='internet';
 const extra=toInternet?o.internetRttMs??20:0;
 const rttMs=r3(r.totals.rttMs+extra),rwnd=o.rwndBytes??4*1024*1024;
 const rttBasis=toInternet?`${fmtTime(r.totals.rttMs)} to the ISP POP + ${fmtTime(extra)} to a typical Internet server (assumption)`:'LAN path round trip (no queueing)';
 const encap=o.encap??detectEncap(b,hops),mtu=mtuInfo(b,hops,encap);
 // Wi-Fi hop
 const wl=hops.find(h=>h.link?.wireless);let wifi:WifiHop|undefined;
 if(wl){const c=at(b,wl.deviceId),ap=at(b,hops[wl.index+1]?.deviceId??'');if(c&&ap)wifi=wifiHop(b,c,ap.kind==='ap'?ap:c);}
 // firewalls / NAT
 const endpoints=r.totals.users||1;
 const firewalls=hops.slice(1,-1).map(h=>{const d=at(b,h.deviceId);return d?fwLimit(b,d,endpoints):undefined;}).filter((x):x is FwLimit=>Boolean(x));
 // loss
 const notes:string[]=[];let loss=1e-7*hops.length;
 for(const h of hops){const bud=h.link?.budget,ob=bud?.gpon??bud?.optical;if(ob&&ob.verdict==='warn')loss+=1e-5;if(ob&&ob.verdict==='fail')loss+=1e-3;if(bud?.reach.verdict==='fail')loss+=1e-3;if(h.link&&!h.link.up)loss+=0.5;}
 if(wifi)loss+=wifi.lossPct/100;
 if(toInternet)loss+=1e-5;// well-run Internet transit ≈ 0.001 % (assumption)
 const lossPct=r3(loss*100);
 // TCP: bottleneck, BDP window limit, Mathis
 const bottle=r.totals.bottleneck?.mbps??0;
 const mssBits=mtu.mssBytes*8,rttS=Math.max(rttMs,0.05)/1000;
 const windowMbps=Math.round(rwnd*8/rttS/1e6);
 const mathisMbps=Math.round(mssBits/rttS*1.22/Math.sqrt(Math.max(loss,1e-9))/1e6);
 const fwCap=Math.min(...firewalls.map(f=>(f.inspectedGbps??f.plainGbps??Infinity)*1000));
 const wifiCap=wifi?wifi.effectiveMbps:Infinity;
 const goodput=(m:number)=>Math.round(m*(mtu.mssBytes)/(mtu.pathMtu+38));// Ethernet framing + IP/TCP headers
 const cands:[string,number][]=[['link bottleneck',goodput(bottle||Infinity)],['receive window ÷ RTT',windowMbps],['packet loss (Mathis)',mathisMbps],['firewall / NAT throughput',fwCap],['Wi-Fi airtime',wifiCap]];
 const best=cands.reduce((a,c)=>c[1]<a[1]?c:a);
 if(toInternet)notes.push(`RTT ${fmtTime(rttMs)} includes ${fmtTime(extra)} of Internet transit (assumption): the window and loss limits scale with it.`);
 notes.push(`Window ${Math.round(rwnd/1024)} KiB (autotuned hosts); a legacy 64 KiB window would cap TCP at ${Math.round(65535*8/rttS/1e6)} Mb/s on this RTT.`);
 notes.push(`Loss estimate ${lossPct} % (clean wired ≈ 1e-5 %, marginal optics, Wi-Fi retries${toInternet?', Internet path ≈ 0.001 %':''}).`);
 if(lossPct>0)notes.push('Mathis models loss-based (Reno-style) TCP: CUBIC reaches roughly 2–3× more on long fat paths and BBR is not loss-limited, so treat it as a conservative floor.');
 const tcp={mbps:Number.isFinite(best[1])?best[1]:0,limitedBy:best[0],bottleneckMbps:goodput(bottle),windowMbps,mathisMbps,lossPct,notes};
 // jitter / bufferbloat: queue at hops whose access exceeds uplink, and at the bottleneck (incl. the WAN CPE)
 const queues:Bufferbloat[]=[];
 const qAt=(h:PathHop)=>{const d=at(b,h.deviceId);if(!d||!h.link)return;const spec=specFor(d)?.bufferMB;
  const isCpe=hops[h.index+1]?.role==='internet';
  const queueMB=spec!==undefined?spec*0.25:isCpe?1:0.5,drain=h.link.speedMbps||1;// dynamic thresholds give one hot port ≈ 25 % of a shared buffer; CPE/home routers ≈ 1 MB (assumption)
  queues.push({hop:`${h.name} → ${hops[h.index+1]?.name??''}`,deviceId:d.id,...(spec!==undefined?{bufferMB:spec}:{}),queueMB:r2(queueMB),drainMbps:drain,queueMs:r2(queueMB*8/drain*1000),basis:spec!==undefined?'spec':'assumed'});};
 for(const ov of r.totals.oversub)if(ov.ratio>1){const h=hops.find(x=>x.deviceId===ov.deviceId);if(h)qAt(h);}
 if(r.totals.bottleneck){const h=hops[r.totals.bottleneck.hop];if(h&&!queues.some(q=>q.deviceId===h.deviceId))qAt(h);}
 const wanHop=toInternet?hops.at(-2):undefined;if(wanHop&&!queues.some(q=>q.deviceId===wanHop.deviceId))qAt(wanHop);
 const worst=queues.reduce<Bufferbloat|undefined>((a,q)=>!a||q.queueMs>a.queueMs?q:a,undefined);
 const idle=r2((wifi?wifi.airtimeMs*0.5:0)+hops.length*0.005);
 const loaded=r2(idle+(worst?worst.queueMs*0.5:0));
 const jnotes:string[]=[];
 if(worst&&worst.queueMs>30)jnotes.push(`Bufferbloat: a full queue at ${worst.hop} adds up to ${fmtTime(worst.queueMs)}; enable smart queue management (fq_codel / CAKE) shaped ~5 % under the link rate${toInternet?' on the WAN':''}.`);
 jnotes.push('Loaded jitter ≈ half the worst full-queue delay plus Wi-Fi contention; idle jitter is serialization and airtime variance only.');
 // limiters, ranked
 const limiters:Limiter[]=[];
 const bn=r.totals.bottleneck;
 if(bn)limiters.push({factor:'Narrowest link',mbps:goodput(bn.mbps),where:bn.label,...(bn.cableId?{}:{}),fix:'Upgrade that link (faster optic/port, LAG a second member) or move the traffic to a faster path.'});
 if(toInternet&&wanHop?.link){const w=wanHop.link.speedMbps,per=r.totals.users?Math.round(w/r.totals.users):w;limiters.push({factor:`ISP hand-off shared by ${r.totals.users} ${r.totals.usersSource==='plan'?'users':'endpoints'} (per user when all are busy)`,mbps:per,contention:true,where:wanHop.name,deviceId:wanHop.deviceId,fix:'Order a faster circuit, add a second ISP (SD-WAN load-share), or apply per-user QoS.'});}
 for(const f of firewalls)if(f.inspectedGbps||f.plainGbps)limiters.push({factor:`${f.name} ${f.inspectedGbps?f.inspectedLabel+' throughput':'firewall throughput'}`,mbps:Math.round((f.inspectedGbps??f.plainGbps!)*1000),where:f.name,deviceId:f.deviceId,fix:f.inspectedGbps&&f.plainGbps?`Scope IPS/threat inspection to untrusted traffic (plain forwarding ${rateLabel(f.plainGbps*1000)}), or size up the appliance.`:'Size up the appliance or offload trusted flows.'});
 for(const f of firewalls)if(f.sessionPct!==undefined&&f.sessionPct>=50)limiters.push({factor:`${f.name} session table ${f.sessionPct}% full`,mbps:f.sessionPct>=100?0:Math.round((1-f.sessionPct/100)*tcp.bottleneckMbps),...(f.sessionPct>=100?{}:{contention:true as const}),where:f.name,deviceId:f.deviceId,fix:'Shorten idle timeouts, block chatty apps, or move to a model with a larger session table.'});
 limiters.push({factor:`TCP window ${Math.round(rwnd/1024)} KiB over ${fmtTime(rttMs)} RTT`,mbps:windowMbps,fix:'Enable window scaling / larger socket buffers on the hosts; use parallel streams for bulk copies.'});
 if(lossPct>0)limiters.push({factor:`Packet loss ${lossPct} % (Mathis)`, /* residual loss that rounds to 0 % is not a limit: hide the row */mbps:mathisMbps,fix:wifi?'Improve Wi-Fi SNR (closer AP, less co-channel), clean marginal optics.':'Clean or replace marginal optics; fix CRC/FEC errors; avoid lossy middleboxes.'});
 if(wifi)limiters.push({factor:`Wi-Fi airtime (${wifi.rssiDbm} dBm, MCS ${wifi.mcs}, ${wifi.coChannelAps} co-channel, ${wifi.clients} clients)`,mbps:wifi.effectiveMbps,where:wifi.apName,deviceId:wifi.apId,fix:'Add / move APs for ≥ −67 dBm, use 80/160 MHz on 5/6 GHz, split clients across APs, separate co-channel APs.'});
 for(const ov of r.totals.oversub)if(ov.ratio>1&&ov.tier!=='other')limiters.push({factor:`${ov.name} oversubscribed ${ov.ratio}:1 (per port when all are busy)`,mbps:Math.round(ov.uplinkMbps/ov.ratio),contention:true,where:ov.name,deviceId:ov.deviceId,fix:'Fair share per port when every port is busy: add uplinks or faster uplinks.'});
 if(mtu.fragmentation)limiters.push({factor:`${ENCAP_OVERHEAD[encap].label.split(' (')[0]} overhead with ${mtu.pathMtu} B underlay (fragmentation)`,mbps:Math.round(tcp.mbps*0.5),fix:`Raise underlay MTU to ${1500+mtu.overheadB}+ or clamp MSS to ${mtu.innerMtu-40}.`});
 limiters.sort((a,b)=>a.mbps-b.mbps);
 // Headline = the lowest single-flow ceiling in the ranked list (overlay / MTU effects included), named after it.
 const ceiling=limiters.find(l=>!l.contention);
 if(ceiling&&ceiling.mbps<tcp.mbps){tcp.mbps=ceiling.mbps;tcp.limitedBy=ceiling.factor;}
 else if(ceiling&&ceiling.mbps===tcp.mbps)tcp.limitedBy=ceiling.factor;
 return {rttMs,rttBasis,mssBytes:mtu.mssBytes,rwndBytes:rwnd,tcp,jitter:{idleMs:idle,loadedMs:loaded,...(worst?{worstQueue:worst}:{}),queues,notes:jnotes},...(wifi?{wifi}:{}),firewalls,mtu,limiters,failures:failureCauses(b,hops,wifi,mtu,firewalls)};
}
