/* End-to-end path report: the ordered hops from an end device to the Internet (or between any two devices), with the
   physical layer of every link (cable, length, reach, optical budget, PoE), L2/L3 context, a per-hop latency estimate,
   and path totals (length, latency, bottleneck, oversubscription, single points of failure, suggestions).
   The hop order comes from the traffic engine's real forwarding decision (VLAN/STP/routing/ECMP, src/net/traffic.ts);
   when forwarding fails the report falls back to a topology BFS over cables and says so. */
import {at,type Board,type Cable,type Device} from '../board.ts';
import {CABLE_TYPES,CABLE_STYLE,inspectCableCompatibility,cableLegRate,cageClass,portOptic,type CableType} from '../cabling.ts';
import {transceivers,type OpticKind} from '../hardware.ts';
import {QSFP_OPTICS,QSFP_OPTIC_KEYS,opticFitsCage} from '../optics.ts';
import {linkDetail,deviceOnline} from '../hardware.ts';
import {deviceModelLabel} from '../references.ts';
import {portLabel} from './portNames.ts';
import {cableDescription} from './describe.ts';
import {deviceRole,ROLE_STYLE,type Role} from '../roles.ts';
import {specFor} from '../specs/index.ts';
import {portMaxRate,rateLabel} from '../portTelemetry.ts';
import {simulateTraffic} from '../net/traffic.ts';
import {buildCtx,hostAddressOf,isRouterDev} from '../net/topology.ts';
import {isIp} from '../net/ip.ts';
import type {NetRuntime} from '../net/types.ts';
import {isWanNode} from '../world/sites.ts';
import {cableLength,environmentOf,ENDPOINT_ROLES,type CableLength,type Environment} from './lengths.ts';
import {fmtTime} from './format.ts';
import {pathPerformance,type PathPerformance,type PerfOptions} from './performance.ts';
import {linkBudget,maxPoeClassAt,MEDIUM_AWG,type LinkBudget,type Verdict} from './budget.ts';
import {CAT8_REACH_M} from '../linkRate.ts';

export type Assumption={kind:'length'|'wan'|'wifi'|'wifi-client'|'rtt';text:string;cableId?:string;deviceId?:string;
 /** set-length: open the cable's length editor; place-sites: put devices in world sites/zones; none: informational. */action:'set-length'|'place-sites'|'none'};
export type PathL3={vlan?:number;ip?:string;subnet?:string;gateway?:string;routed:boolean;nat?:string;note?:string};
export type PathLatency={serializationUs:number;propagationUs:number;forwardingUs:number;wifiUs:number;totalUs:number};
export type PathLink={cableId?:string;wireless:boolean;label:string;cableType?:CableType;color:string;connector:string;
 length:CableLength;budget?:LinkBudget;speedMbps:number;speedLabel:string;duplex:string;up:boolean;reason:string;
 poe?:{cls:number;watts:number;dropV?:number;pdV?:number;verdict?:Verdict};latency:PathLatency};
export type PathHop={index:number;deviceId:string;name:string;role:Role;roleLabel:string;model:string;kind:Device['kind'];
 inPort?:string;inPortName?:string;outPort?:string;outPortName?:string;l3:PathL3;forwardUs:number;forwardBasis:'spec'|'typical';
 /** Link from this hop to the next one (absent on the last hop). */link?:PathLink};
export type Oversub={deviceId:string;name:string;accessMbps:number;uplinkMbps:number;ratio:number;/** access = campus access switch (warn > 20:1), leaf = DC leaf / rack switch (warn > 3:1), other = distribution / core (shown, not judged). */tier:'access'|'leaf'|'other';limit?:number};
export type Spof={kind:'device'|'link';id:string;name:string;note:string};
/** Safe automatic changes: re-type a cable (Cat6 → Cat6A), or swap the optics at both ends together with the cable
    (SR → LR/FR4/CWDM4 beyond reach, OM4 → OS2, passive DAC → AOC or optics beyond 5 m). Always re-validated on apply. */
export type FixAction={kind:'cable-type';cableId:string;to:CableType;label:string}|{kind:'optics';cableId:string;/** null = keep the legacy untyped fibre record */to:CableType|null;optic:OpticKind;label:string};
export type Suggestion={severity:'critical'|'warning'|'info'|'ok';text:string;deviceId?:string;cableId?:string;fix?:FixAction};
export type PathTotals={lengthM:number;premisesM:number;oneWayMs:number;rttMs:number;hops:number;
 bottleneck?:{mbps:number;label:string;hop:number;cableId?:string};oversub:Oversub[];spofs:Spof[];users:number;/** 'plan' = the planned user count on the board; 'endpoints' = counted PCs, laptops, phones, cameras and Wi-Fi clients. */usersSource:'plan'|'endpoints';
 health:{verdict:Verdict;reason:string}};
export type PathReport={ok:boolean;from:string;fromName:string;to:string;toName:string;target:'internet'|'device';
 source:'engine'|'topology';reason?:string;env:Environment;hops:PathHop[];totals:PathTotals;suggestions:Suggestion[];notes:string[];
 /** Inputs this result had to assume, with what the learner can do to replace each one. */assumptions:Assumption[];
 /** Performance factors (TCP throughput, jitter/bufferbloat, Wi-Fi airtime, firewall limits, MTU/overlay) and failure causes. */performance?:PathPerformance};

const r1=(n:number)=>Math.round(n*10)/10,r3=(n:number)=>Math.round(n*1000)/1000;
export const FRAME_BYTES=1500,PROP_NS_PER_M=5;
/** Typical forwarding latency (µs) when the datasheet has none (assumption, store-and-forward class). */
export const TYPICAL_FWD_US:Record<Device['kind'],number>={switch:5,router:30,firewall:60,server:0,workstation:0,ap:50,phone:0,patch:0,power:0};
/** Wi-Fi hop: airtime + contention + block-ack for a 1500 B frame on a lightly loaded Wi-Fi 6 cell (assumption). */
export const WIFI_HOP_US=1500,WIFI_PHY_MBPS=1200;
const POWER_KIND='power';

const cableById=(b:Board,id?:string)=>id?b.cables.find(c=>c.id===id):undefined;
const cablesOf=(b:Board,id:string)=>b.cables.filter(c=>c.a.device===id||c.b.device===id);
const otherEnd=(c:Cable,id:string)=>c.a.device===id?c.b:c.a;
const myEnd=(c:Cable,id:string)=>c.a.device===id?c.a:c.b;
const portName=(b:Board,d:Device,p?:string)=>p?portLabel(b,d,p):undefined;
const modelOf=(d:Device)=>{try{return deviceModelLabel(d);}catch{return d.modelKey??d.kind;}};

/** The Internet / ISP node on this board, if any. */
export function internetNode(b:Board):Device|undefined{
 return b.devices.find(d=>deviceRole(d,b)==='internet')??b.devices.find(d=>isWanNode(b,d))??b.devices.find(d=>Object.values(d.net?.loopbacks??{}).some(l=>l.ip==='8.8.8.8'));
}
const ROLE_RANK:Partial<Record<Role,number>>={internet:9,router:7,firewall:6,fabric:5,core:4,rsw:3,switch:2};

const TIER:Partial<Record<Role,number>>={internet:9,router:7,firewall:6,fabric:5,core:4,rsw:3,switch:2,ap:1};
const tierRank=(b:Board,d:Device)=>TIER[deviceRole(d,b)]??0;
type RawHop={device:string;inPort?:string;outPort?:string;cable?:string;vlan?:number};

/** Topology BFS over cables (carrier-up first, then any cable). Returns hops with ports and cables. */
function bfs(b:Board,from:string,goal:(id:string)=>boolean,upOnly:boolean):RawHop[]|undefined{
 const prev=new Map<string,{via:Cable;from:string}|null>([[from,null]]),q=[from];
 while(q.length){const id=q.shift()!;if(goal(id)&&id!==from){
   const chain:string[]=[];let cur:string|undefined=id;while(cur){chain.unshift(cur);cur=prev.get(cur)?.from;}
   return chain.map((dev,i)=>{const inC=i>0?prev.get(dev)!.via:undefined,outC=i<chain.length-1?prev.get(chain[i+1])!.via:undefined;
    return {device:dev,...(inC?{inPort:myEnd(inC,dev).port}:{}),...(outC?{outPort:myEnd(outC,dev).port,cable:outC.id}:{})};});}
  const d=at(b,id);if(id!==from&&d&&(ENDPOINT_ROLES.has(deviceRole(d,b))||d.kind===POWER_KIND))continue;
  for(const c of cablesOf(b,id)){if(upOnly&&!linkDetail(b,c).up)continue;const n=otherEnd(c,id).device;if(prev.has(n))continue;prev.set(n,{via:c,from:id});q.push(n);}
 }
}
function reachable(b:Board,from:string,to:string,skipDev?:string,skipCable?:string):boolean{
 const seen=new Set([from]),q=[from];
 while(q.length){const id=q.shift()!;if(id===to)return true;
  for(const c of cablesOf(b,id)){if(c.id===skipCable||!linkDetail(b,c).up)continue;const n=otherEnd(c,id).device;if(n===skipDev||seen.has(n))continue;seen.add(n);q.push(n);}}
 return false;
}

function resolveTarget(b:Board,to:string,rt?:NetRuntime):{dst?:string;device?:Device;label:string}{
 if(to==='internet'){const n=internetNode(b);return {dst:n?'8.8.8.8':undefined,device:n,label:n?.name??'Internet'};}
 const d=at(b,to);if(d)return {dst:d.id,device:d,label:d.name};
 let ip=isIp(to)?to:undefined;
 if(!ip&&rt){try{ip=rt.resolve(b,to);}catch{ip=undefined;}}
 if(ip){const ctx=buildCtx(b);for(const l of ctx.ifs.values())for(const i of l)if(i.ip===ip)return {dst:ip,device:i.dev,label:`${i.dev.name} (${ip})`};return {dst:ip,label:ip};}
 return {label:to};
}

function l3For(b:Board,d:Device,h:RawHop,ctx:ReturnType<typeof buildCtx>):PathL3{
 const ifs=ctx.ifs.get(d.id)??[];const routed=isRouterDev(d);
 const nat=d.net?.nat?.overload?`PAT overload on ${d.net.nat.overload.iface} (ACL ${d.net.nat.overload.acl}) — private → public boundary`:d.net?.nat?.static?.length?`${d.net.nat.static.length} static NAT mapping${d.net.nat.static.length>1?'s':''}`:undefined;
 const cidr=(m?:string)=>m?m.split('.').reduce((s,o)=>s+(Number(o)>>>0).toString(2).split('').filter(x=>x==='1').length,0):undefined;
 if(['workstation','server','phone','ap'].includes(d.kind)){const a=hostAddressOf(d);return {vlan:h.vlan??d.vlan,...(a.ip?{ip:a.ip}:{}),...(a.ip&&a.mask?{subnet:`${a.ip}/${cidr(a.mask)}`}:{}),...(a.gateway?{gateway:a.gateway}:{}),routed:false,note:a.mode==='dhcp'?'DHCP client':a.mode==='static'?'static address':'no address'};}
 const pick=(p?:string)=>p?ifs.find(i=>i.port===p&&i.ip)??(h.vlan?ifs.find(i=>i.kind==='svi'&&i.vlan===h.vlan&&i.ip):undefined):undefined;
 const iin=pick(h.inPort),iout=pick(h.outPort),i=iin??iout;
 return {...(h.vlan?{vlan:h.vlan}:{}),...(i?.ip?{ip:i.ip,subnet:`${i.ip}/${cidr(i.mask)}`}:{}),routed,...(nat?{nat}:{}),note:routed?(iin&&iout?`routes ${iin.name} → ${iout.name}`:'L3 hop'):d.kind==='switch'?'L2 bridging':d.kind==='patch'?'passive':undefined};
}

/** Engineering report for the path from `fromDeviceId` to the Internet, a device id, an IP, or a hostname. Never throws. */
export function pathReport(b:Board,fromDeviceId:string,toTarget:'internet'|string,rt?:NetRuntime,perf:PerfOptions={}):PathReport{
 const src=at(b,fromDeviceId),env=environmentOf(b,src);
 const empty=(reason:string):PathReport=>({ok:false,from:fromDeviceId,fromName:src?.name??fromDeviceId,to:toTarget,toName:toTarget,target:toTarget==='internet'?'internet':'device',source:'topology',reason,env,hops:[],totals:{lengthM:0,premisesM:0,oneWayMs:0,rttMs:0,hops:0,oversub:[],spofs:[],users:0,usersSource:'endpoints',health:{verdict:'unknown',reason}},suggestions:[{severity:'warning',text:reason}],notes:[],assumptions:[]});
 if(!src)return empty(`Unknown device ${fromDeviceId}.`);
 const tgt=resolveTarget(b,toTarget,rt),notes:string[]=[];
 let raw:RawHop[]|undefined,source:'engine'|'topology'='engine',reason:string|undefined;
 if(tgt.dst){
  try{const r=simulateTraffic(b,[{id:'path-inspector',src:src.id,dst:tgt.dst,proto:'icmp',rateMbps:0.001}]).flows[0];
   if(r?.ok&&r.path.length>1)raw=r.path.map(h=>({device:h.device,...(h.inPort?{inPort:h.inPort}:{}),...(h.outPort?{outPort:h.outPort}:{}),...(h.cable?{cable:h.cable}:{}),...(h.vlan!==undefined?{vlan:h.vlan}:{})}));
   else reason=r?.reason;
   if(!raw&&tgt.dst==='8.8.8.8'&&tgt.device){const r2=simulateTraffic(b,[{id:'path-inspector-2',src:src.id,dst:tgt.device.id,proto:'icmp',rateMbps:0.001}]).flows[0];if(r2?.ok&&r2.path.length>1){raw=r2.path.map(h=>({...h}));reason=undefined;}}
  }catch(e){reason=(e as Error).message;}
 }
 if(!raw){
  source='topology';
  const goalDev=tgt.device;
  let goal:(id:string)=>boolean;
  if(goalDev)goal=id=>id===goalDev.id;
  else if(toTarget==='internet'){
   // No ISP node: end at the highest-ranked device reachable (border router / firewall / fabric).
   const seen=new Set([src.id]),q=[src.id];let best:{id:string;rank:number;dist:number}|undefined;const dist=new Map([[src.id,0]]);
   while(q.length){const id=q.shift()!;const d=at(b,id)!;const rank=ROLE_RANK[deviceRole(d,b)]??0;if(id!==src.id&&rank&&(!best||rank>best.rank||rank===best.rank&&dist.get(id)!>best.dist))best={id,rank,dist:dist.get(id)!};
    if(id!==src.id&&ENDPOINT_ROLES.has(deviceRole(d,b)))continue;
    for(const c of cablesOf(b,id)){const n=otherEnd(c,id).device;if(seen.has(n))continue;seen.add(n);dist.set(n,dist.get(id)!+1);q.push(n);}}
   if(!best)return empty(`${src.name} has no cabled path.`);
   goal=id=>id===best!.id;notes.push(`No ISP / Internet node on this board: the path ends at the network edge (${at(b,best.id)!.name}). Add an ISP node or connect the site to the ISP POP to trace to the Internet.`);
  }else return empty(`Cannot resolve ${toTarget}.`);
  raw=bfs(b,src.id,goal,true)??bfs(b,src.id,goal,false);
  if(!raw)return empty(`No physical path from ${src.name} to ${tgt.label}${reason?` (${reason})`:''}.`);
  if(reason)notes.push(`Forwarding check failed (${reason}); showing the physical cable path instead.`);
 }
 // Fill missing cables (engine leaves wireless hops without a cable).
 const ctx=buildCtx(b);
 const hops:PathHop[]=[];
 let sumUs=0,lengthM=0,premisesM=0;
 const suggestions:Suggestion[]=[];
 for(let i=0;i<raw.length;i++){
  const h=raw[i],d=at(b,h.device);if(!d)continue;
  const role=deviceRole(d,b),spec=specFor(d),fwd=i===0||i===raw.length-1?0:(spec?.latencyUs??TYPICAL_FWD_US[d.kind]??5);
  const hop:PathHop={index:hops.length,deviceId:d.id,name:d.name,role,roleLabel:ROLE_STYLE[role].label,model:modelOf(d),kind:d.kind,
   ...(h.inPort?{inPort:h.inPort,inPortName:portName(b,d,h.inPort)}:{}),...(h.outPort?{outPort:h.outPort,outPortName:portName(b,d,h.outPort)}:{}),
   l3:l3For(b,d,h,ctx),forwardUs:fwd,forwardBasis:spec?.latencyUs!==undefined&&fwd?'spec':'typical'};
  sumUs+=fwd;
  const nxt=raw[i+1];
  if(nxt){
   let c=cableById(b,h.cable);
   if(!c&&h.outPort)c=b.cables.find(x=>(x.a.device===d.id&&x.a.port===h.outPort&&x.b.device===nxt.device)||(x.b.device===d.id&&x.b.port===h.outPort&&x.a.device===nxt.device));
   if(!c)c=b.cables.find(x=>(x.a.device===d.id&&x.b.device===nxt.device)||(x.b.device===d.id&&x.a.device===nxt.device));
   hop.link=c?wiredLink(b,c):wirelessLink(b,d,at(b,nxt.device));
   if(c){if(!hop.outPort){hop.outPort=myEnd(c,d.id).port;hop.outPortName=portName(b,d,hop.outPort);}if(!nxt.inPort)nxt.inPort=otherEnd(c,d.id).port;}
   sumUs+=hop.link.latency.totalUs-hop.link.latency.forwardingUs;
   lengthM+=hop.link.length.meters;premisesM+=hop.link.length.premisesM;
   suggestions.push(...linkSuggestions(b,hop,at(b,nxt.device)!));
  }
  hops.push(hop);
 }
 const last=hops[hops.length-1];
 // bottleneck
 let bottleneck:PathTotals['bottleneck'];
 for(const h of hops)if(h.link&&h.link.speedMbps>0&&(!bottleneck||h.link.speedMbps<bottleneck.mbps))bottleneck={mbps:h.link.speedMbps,label:`${h.name} ${h.outPortName??''} → ${hops[h.index+1]?.name??''}`.trim(),hop:h.index,...(h.link.cableId?{cableId:h.link.cableId}:{})};
 // oversubscription at each forwarding hop: access = links to lower tiers, uplink = links to higher tiers (all ECMP/LAG members),
 // judged like the engine's doctor rules: campus access uplink > 20:1 and DC leaf > 3:1 warn; other tiers are listed only.
 const oversub:Oversub[]=[];
 for(const h of hops.slice(1,-1)){const d=at(b,h.deviceId)!;if(!['switch','router','firewall'].includes(d.kind)||!h.outPort)continue;
  const me=tierRank(b,d);let up=0,acc=0,hasEndpoint=false,hasServer=false;
  for(const c of cablesOf(b,d.id)){if(!linkDetail(b,c).up)continue;const e=myEnd(c,d.id),f=otherEnd(c,d.id),fd=at(b,f.device);if(!fd||fd.kind==='patch'||fd.kind===POWER_KIND)continue;
   const s=Math.min(portMaxRate(d,e.port),portMaxRate(fd,f.port),(cableLegRate(b,c)??Infinity)*1000),r=tierRank(b,fd);
   if(r>me)up+=s;else if(r<me){acc+=s;if(ENDPOINT_ROLES.has(deviceRole(fd,b)))hasEndpoint=true;if(fd.kind==='server')hasServer=true;}}
  if(up>0&&acc>0){const role=deviceRole(d,b),tier:Oversub['tier']=role==='rsw'||(env==='datacenter'&&hasServer)?'leaf':hasEndpoint?'access':'other';
   oversub.push({deviceId:d.id,name:d.name,accessMbps:acc,uplinkMbps:up,ratio:r1(acc/up),tier,...(tier==='leaf'?{limit:3}:tier==='access'?{limit:20}:{})});}}
 // single points of failure (forwarding devices and links between the first and last hop)
 const spofs:Spof[]=[];
 if(hops.length>2){const s=hops[0].deviceId,t=last.deviceId;
  for(const h of hops.slice(1,-1)){if(!reachable(b,s,t,h.deviceId))spofs.push({kind:'device',id:h.deviceId,name:h.name,note:`Losing ${h.name} cuts ${hops[0].name} off from ${last.name}.`});}
  for(const h of hops.slice(1,-1)){const c=h.link?.cableId;if(c&&!reachable(b,s,t,undefined,c))spofs.push({kind:'link',id:c,name:`${h.name} ${h.outPortName??''} → ${hops[h.index+1].name}`,note:'No parallel cable or alternate path.'});}}
 const planned=(b.project as {users?:unknown}|undefined)?.users;
 const usersSource:PathTotals['usersSource']=typeof planned==='number'&&planned>0?'plan':'endpoints';
 const users=usersSource==='plan'?planned as number:b.devices.filter(d=>['pc','laptop','phone','camera'].includes(deviceRole(d,b))||(d.net?.wifi&&d.kind!=='ap')).length;
 const who=usersSource==='plan'?'planned users':'endpoints';
 // path-level suggestions
 const isInternet=toTarget==='internet'&&last&&deviceRole(at(b,last.deviceId)!,b)==='internet';
 if(isInternet&&bottleneck){const wan=hops[hops.length-2]?.link;if(wan&&users>0&&wan.speedMbps>0){const per=wan.speedMbps/users;
   if(wan.speedMbps<=bottleneck.mbps&&per<50)suggestions.push({severity:per<10?'critical':'warning',text:`ISP ${rateLabel(wan.speedMbps)} is the bottleneck for ${users} ${who} (≈ ${r1(per)} Mb/s each when all are busy): order more WAN bandwidth or add a second circuit.`,deviceId:hops[hops.length-2].deviceId});
   else suggestions.push({severity:'info',text:`WAN hand-off ${rateLabel(wan.speedMbps)} for ${users} ${who} ≈ ${r1(per)} Mb/s each at full contention.`});}}
 for(const o of oversub)if(o.limit&&o.ratio>o.limit)suggestions.push({severity:'warning',text:`${o.name}: ${r1(o.ratio)}:1 oversubscription (${rateLabel(o.accessMbps)} ${o.tier==='leaf'?'server':'access'} ports vs ${rateLabel(o.uplinkMbps)} uplinks) is above the ${o.limit}:1 ${o.tier==='leaf'?'data-center leaf':'campus access'} guideline — add or speed up uplinks.`,deviceId:o.deviceId});
 for(const s of spofs.slice(0,6))suggestions.push({severity:'info',text:`Single point of failure: ${s.name}. ${s.note}`,...(s.kind==='device'?{deviceId:s.id}:{cableId:s.id})});
 if(source==='topology'&&reason)suggestions.unshift({severity:'warning',text:`Traffic would not be forwarded: ${reason}.`});
 if(!suggestions.some(s=>s.severity==='critical'||s.severity==='warning'))suggestions.push({severity:'ok',text:'Every link on this path is within its medium, reach and power budget.'});
 const order={critical:0,warning:1,info:2,ok:3};suggestions.sort((a,b)=>order[a.severity]-order[b.severity]);
 const firstOf=(sev:Suggestion['severity'])=>suggestions.find(x=>x.severity===sev)?.text;
 const health:PathTotals['health']=firstOf('critical')?{verdict:'fail',reason:firstOf('critical')!}:firstOf('warning')?{verdict:'warn',reason:firstOf('warning')!}:{verdict:'pass',reason:'Every link is within its medium, reach and power budget.'};
 const totals:PathTotals={lengthM:r1(lengthM),premisesM:r1(premisesM),oneWayMs:r3(sumUs/1000),rttMs:r3(2*sumUs/1000),hops:hops.length,...(bottleneck?{bottleneck}:{}),oversub,spofs,users,usersSource,health};
 notes.push(`Latency = Σ serialization of a ${FRAME_BYTES} B frame at each link rate + ${PROP_NS_PER_M} ns/m propagation + device forwarding (datasheet latency where known, else typical) + Wi-Fi airtime; queueing and Internet transit beyond the ISP POP are not included.`);
 const report:PathReport={assumptions:[],ok:Boolean(last)&&(tgt.device?last.deviceId===tgt.device.id:true),from:src.id,fromName:src.name,to:last?.deviceId??toTarget,toName:last?.name??tgt.label,target:toTarget==='internet'?'internet':'device',source,...(reason?{reason}:{}),env,hops,totals,suggestions,notes};
 try{report.performance=pathPerformance(b,report,perf);}catch(e){report.notes.push(`Performance model unavailable: ${(e as Error).message}`);}
 report.assumptions=assumptionsOf(report);
 return report;
}

function lat(speedMbps:number,meters:number,wifi=0,fwd=0):PathLatency{
 const ser=speedMbps>0?FRAME_BYTES*8/speedMbps:0,prop=meters*PROP_NS_PER_M/1000;
 return {serializationUs:r3(ser),propagationUs:r3(prop),forwardingUs:fwd,wifiUs:wifi,totalUs:r3(ser+prop+wifi+fwd)};
}
function wiredLink(b:Board,c:Cable):PathLink{
 const len=cableLength(b,c),bud=linkBudget(b,c,len),ld=linkDetail(b,c),st=c.type?CABLE_STYLE[c.type]:undefined;
 const poe=bud.poe?{cls:bud.poe.cls,watts:bud.poe.pdW,dropV:bud.poe.dropV,pdV:bud.poe.pdV,verdict:bud.poe.verdict}:undefined;
 return {cableId:c.id,wireless:false,label:cableDescription(b,c,len),...(c.type?{cableType:c.type}:{}),color:st?.color??(c.media==='fiber'?'#12a5b8':'#2f6fd6'),connector:c.type?CABLE_TYPES[c.type].connector:c.media==='fiber'?'LC-LC':'RJ-45',
  length:len,budget:bud,speedMbps:ld.up?bud.speedMbps:0,speedLabel:ld.up&&bud.speedMbps?rateLabel(bud.speedMbps):'no link',duplex:bud.duplex,up:ld.up,reason:ld.reason,...(poe?{poe}:{}),latency:lat(ld.up?bud.speedMbps:0,len.meters)};
}
function wirelessLink(b:Board,a:Device,z?:Device):PathLink{
 const len:CableLength={meters:0,premisesM:0,basis:'map',breakdown:[],env:environmentOf(b,a),notes:['Radio hop: no cable.']};
 const up=deviceOnline(a)&&Boolean(z&&deviceOnline(z));
 return {wireless:true,label:`Wi-Fi (${a.net?.wifi?.ssid??z?.net?.ssids?.[0]?.name??'SSID'})`,color:'#db2777',connector:'802.11ax radio',length:len,speedMbps:WIFI_PHY_MBPS,speedLabel:`≈ ${rateLabel(WIFI_PHY_MBPS)} PHY`,duplex:'half (shared medium)',up,reason:up?'Associated':'Not associated',latency:lat(WIFI_PHY_MBPS*0.6,0,WIFI_HOP_US)};
}

const fmtM=(m:number)=>m>=1000?`${r1(m/1000)} km`:`${r1(m)} m`;
function linkSuggestions(b:Board,h:PathHop,next:Device):Suggestion[]{
 const L=h.link!;const out:Suggestion[]=[];if(!L.budget)return out;
 const bud=L.budget,r=bud.reach,cid=L.cableId,where=`${h.name} → ${next.name}`;
 if(!L.up)out.push({severity:'critical',text:`${where}: link down — ${L.reason}`,cableId:cid,deviceId:h.deviceId});
 if(r.verdict==='fail'){
  if(bud.medium==='cat5e'||bud.medium==='cat6'||bud.medium==='cat8'||bud.medium==='cat6a'){
   // Re-cable with the category that carries this speed at this length: Cat6A to 100 m at ≤ 10G, Cat8 to 30 m at 25/40G.
   const want:CableType|undefined=bud.speedMbps>10000?(r.lengthM<=CAT8_REACH_M?'cat8-ethernet':undefined):r.lengthM<=100&&bud.medium!=='cat6a'?'cat6a-ethernet':undefined; /* Cat8 past 30 m at ≤ 10G → Cat6A (100 m) */
   const fix:FixAction|undefined=want&&cid&&(CABLE_TYPES as Record<string,unknown>)[want]&&canRetype(b,cid,want)?{kind:'cable-type',cableId:cid,to:want,label:`Change to ${CABLE_TYPES[want].label}`}:undefined;
   out.push({severity:'critical',text:`${MEDIUM_SHORT[bud.medium]} run of ${fmtM(r.lengthM)} will not carry ${r.standard}${r.limitM?` (limit ${r.limitM} m)`:''} — ${r.lengthM>100?'use fibre or move the switch closer (100 m channel limit)':'use Cat6A or fibre'}. (${where})`,cableId:cid,...(fix?{fix}:{})});
  }else{const fix=cid?bestReachFix(b,cid):undefined,with_=fix?{fix}:{};
   if(bud.medium==='dac')out.push({severity:'critical',text:`${where}: ${fmtM(r.lengthM)} passive DAC exceeds ${r.limitM} m — use an AEC (~7 m) or an AOC / optics.`,cableId:cid,...with_});
   else if(bud.medium==='aoc')out.push({severity:'critical',text:`${where}: AOC ${fmtM(r.lengthM)} beyond its ${r.limitM} m reach — use structured fibre with optics.`,cableId:cid,...with_});
   else if(bud.optic){const alt=bud.medium==='om3'?'OM4 or a single-mode optic (FR4/LR on OS2)':bud.medium==='os2'?'a longer-reach optic (LR → ER → ZR)':`single-mode (${bud.speedMbps>=100000?'FR4/CWDM4':'LR'} on OS2)`;
    out.push({severity:'critical',text:`${r.standard} over ${bud.medium.toUpperCase()} at ${fmtM(r.lengthM)} exceeds ${fmtM(r.limitM)} — use ${alt}. (${where})`,cableId:cid,...with_});}}
 }else if(bud.downshift&&(bud.medium==='cat5e'||bud.medium==='cat6')){
  // NBASE-T down-shift: the link is up, slower than both ports — Cat6A restores 10GBASE-T to 100 m.
  const want:CableType='cat6a-ethernet',fix:FixAction|undefined=cid&&r.lengthM<=100&&canRetype(b,cid,want)?{kind:'cable-type',cableId:cid,to:want,label:`Change to ${CABLE_TYPES[want].label}`}:undefined;
  out.push({severity:'warning',text:`${MEDIUM_SHORT[bud.medium]} run of ${fmtM(r.lengthM)} will not carry 10GBASE-T: the link negotiated down to ${bud.downshift.toMbps/1000} Gb/s (ports can do ${bud.downshift.fromMbps/1000} Gb/s) — use Cat6A for 10G to 100 m. (${where})`,cableId:cid,...(fix?{fix}:{})});
 }else if(r.verdict==='warn'){const fix=cid&&bud.medium==='dac'?bestReachFix(b,cid):undefined;out.push({severity:'warning',text:`${where}: ${fmtM(r.lengthM)} ${r.standard} is beyond the ${r.limitM} m nominal reach — ${bud.medium==='dac'?'only some platforms run passive DAC to 7 m (RS-FEC); prefer AEC/AOC':'verify with the vendor'}.`,cableId:cid,...(fix?{fix}:{})});}
 else if(r.limitM&&r.pct>=90)out.push({severity:'warning',text:`${where}: ${fmtM(r.lengthM)} uses ${r.pct}% of the ${r.standard} reach — little room for re-routes.`,cableId:cid});
 if(bud.optical){const o=bud.optical;if(o.verdict==='fail')out.push({severity:'critical',text:`${where}: optical loss ${o.lossDb} dB exceeds the ${o.standard} budget ${o.budgetDb} dB (margin ${o.marginDb} dB).`,cableId:cid});
  else if(o.verdict==='warn')out.push({severity:'warning',text:`${where}: ${o.standard} optical margin only ${o.marginDb} dB (want ≥ ${o.requiredMarginDb} dB).`,cableId:cid});}
 if(bud.gpon){const g=bud.gpon;out.push({severity:g.verdict==='fail'?'critical':g.verdict==='warn'?'warning':'info',text:`GPON optical margin ${g.verdict==='pass'?'':'only '}${g.marginDb} dB (loss ${g.lossDb} dB of ${g.budgetDb} dB class ${g.cls}, 1:${g.split} split, ${fmtM(L.length.wan?.ospM??0)} outside plant).`,cableId:cid});}
 if(bud.poe){const p=bud.poe,dev=[h.name,next.name].join(' ↔ ');const label=p.type>=3?'PoE++':p.type===2?'PoE+':'PoE';
  let advice='';let fix:FixAction|undefined;
  if(p.verdict!=='pass'){const awg=MEDIUM_AWG[bud.medium]??24,max=maxPoeClassAt(p.lengthM,awg),max23=maxPoeClassAt(p.lengthM,23);
   advice=` At ${fmtM(p.lengthM)} on ${awg} AWG the highest class that works is ${max??'none'}${max23!==undefined&&max23!==max?` (class ${max23} on 23 AWG Cat6A)`:''}${p.lengthM>100?'; add a PoE extender or a closer switch':''}.`;
   if((bud.medium==='cat6'||bud.medium==='cat5e')&&p.lengthM<=100&&cid&&canRetype(b,cid,'cat6a-ethernet'))fix={kind:'cable-type',cableId:cid,to:'cat6a-ethernet',label:'Change to Cat6A (23 AWG)'};}
  out.push({severity:p.verdict==='fail'?'critical':p.verdict==='warn'?'warning':'info',text:`${label} class ${p.cls} (${p.pdW} W) at ${fmtM(p.lengthM)}: ${p.dropV} V drop, ${p.lossW} W lost in the cable — ${p.verdict==='pass'?'OK':p.verdict==='warn'?'marginal':'NOT OK'}.${advice} (${dev})`,cableId:cid,...(fix?{fix}:{})});}
 if(L.length.basis==='zone'&&L.length.premisesM-5>90)out.push({severity:'warning',text:`${where}: horizontal permanent link ${fmtM(L.length.premisesM-5)} exceeds the TIA-568 90 m limit.`,cableId:cid});
 return out;
}
const MEDIUM_SHORT:Record<string,string>={cat5e:'Cat5e',cat6:'Cat6',cat6a:'Cat6A',cat8:'Cat8'};

function canRetype(b:Board,cableId:string,to:CableType):boolean{
 const c=cableById(b,cableId);if(!c||CABLE_TYPES[to].media!==c.media)return false;
 return !inspectCableCompatibility(b,{...c,type:to}).problem;
}
/** Optic preference when several fit: least disruptive / cheapest first — copper DAC, AOC, multimode short reach,
    single-mode 500 m (DR/PSM4/CWDM4-OCP), 2 km (FR/CWDM4), 10 km (LR/LX/LR4), 40 km (ER/ER4), 70–80 km (ZX/ZR/ZR4), 120 km coherent.
    Keys not listed (new optics) rank after every listed one, never ahead. */
export const OPTIC_ORDER:readonly string[]=['DAC','DAC100','DAC200','DAC400','DAC800','ACC800','AOC100',
 'SR','BIDI40','BIDI100','SR4','SR4-200','VR4-400','SR4-400','SR42-400','SR8-400','VR8-800','SR8-800','2xSR4-800','2xVR4-800',
 'DR1','PSM4','CWDM4','DR4-200','DR4-400','DR4-400R','2xDR4-800','2xDR4-800R','DR8-800','DR8-800R','DR8-1600',
 'FR1','CWDM4-2K','FR4-200','FR4-400','2xFR4-400','DR4P-400','XDR4-400','FR8-800','2xFR4-800',
 'LR','LX','LR4','LR4-400','2xLR4-800',
 'ER','ER4L','4WDM40','ZX','ZR','ZR4','ZR-400','ZR-800',
 'GPON-OLT','GPON-ONT','XGSPON-OLT','XGSPON-ONU',
 'T1G','T10G','DAC40','AEC400','AEC800','AOC400','SR4-40','SR4-BO','LR4-40','LR1','DR4-BO','BX25-U','BX25-D','CWDM25','CWDM10','DWDM25T','DWDM10T','ZRP-400','QSA28-SR','QSA28-LR'];
const opticRank=(o:string)=>{const i=OPTIC_ORDER.indexOf(o);return i<0?OPTIC_ORDER.length:i;};
/** Fibre preference for the same optic: OM4 over OM3 (OM3 → OM4 upgrade), OM5 last among multimode. */
const FIBRE_RANK:Partial<Record<CableType,number>>={'om4-lc-lc':0,'om5-lc-lc':1,'om3-lc-lc':2};
function withOptics(b:Board,c:Cable,to:CableType|null,optic:OpticKind):{board:Board;cable:Cable}{
 const cable=to?{...c,type:to,media:CABLE_TYPES[to].media}:c;
 const board={...b,cables:b.cables.map(x=>x.id===c.id?cable:x),devices:b.devices.map(d=>{const e=d.id===c.a.device?c.a:d.id===c.b.device?c.b:undefined;/* a QSFP cage meeting an SFP port takes the SFP optic inside a QSA28 adapter */const qsa=(optic==='SR'||optic==='LR')&&cageClass(d,e?.port??'')?`QSA28-${optic}` as OpticKind:optic;return e&&d.kind!=='patch'?{...d,optics:{...d.optics,[e.port]:qsa}}:d;})};
 return {board,cable};
}
/** Best optic + cable swap that brings this cable inside reach at its current length without lowering its speed. */
export function bestReachFix(b:Board,cableId:string):FixAction|undefined{
 const c=cableById(b,cableId);if(!c)return;const x=at(b,c.a.device),y=at(b,c.b.device);if(!x||!y||x.kind==='patch'||y.kind==='patch')return;
 const before=linkBudget(b,c),cx=cageClass(x,c.a.port),cy=cageClass(y,c.b.port);
 const SFP:{to:CableType;optic:OpticKind}[]=[{to:'sfp28-dac',optic:'DAC'},{to:'om4-lc-lc',optic:'SR'},{to:'om5-lc-lc',optic:'SR'},{to:'os2-lc-lc',optic:'LR'},{to:'os2-lc-lc',optic:'LX'},{to:'os2-lc-lc',optic:'ER'},{to:'os2-lc-lc',optic:'ZX'},{to:'os2-lc-lc',optic:'ZR'}];
 let cands:{to:CableType|null;optic:OpticKind}[]=cx&&cy?QSFP_OPTIC_KEYS.filter(o=>opticFitsCage(o,cx)&&opticFitsCage(o,cy)).map(o=>({to:QSFP_OPTICS[o].cable,optic:o}))
  :cx||cy?SFP.filter(k=>k.optic==='SR'||k.optic==='LR'):SFP.filter(k=>(CABLE_TYPES as Record<string,unknown>)[k.to]!==undefined);
 cands.sort((p,q)=>opticRank(p.optic)-opticRank(q.optic)||(FIBRE_RANK[p.to as CableType]??9)-(FIBRE_RANK[q.to as CableType]??9));
 // Legacy untyped fibre records (older labs, mixed QSFP/SFP slots): keeping the record and swapping the lab optic is the
 // least disruptive change, so those candidates go first.
 if(!c.type&&c.media==='fiber')cands=[{to:null,optic:'SR'},{to:null,optic:'LR'},...cands];
 const cur=portOptic(x,c.a.port);
 for(const k of cands){if(k.optic===cur&&(k.to??undefined)===c.type)continue;
  const {board,cable}=withOptics(b,c,k.to,k.optic);
  if(inspectCableCompatibility(board,cable).problem)continue;
  const after=linkBudget(board,cable);
  if(after.reach.verdict!=='pass'||after.optical?.verdict==='fail'||after.speedMbps<before.speedMbps)continue;
  return {kind:'optics',cableId,to:k.to,optic:k.optic,label:`Use ${transceivers[k.optic].short}${k.to?` on ${CABLE_TYPES[k.to].label}`:k.optic==='LR'?' on single-mode':' on multimode'}`};
 }
}
/** Apply a suggestion's safe automatic fix; returns the new board and a message, or an error string. */
export function applyFix(b:Board,fix:FixAction):{board:Board;msg:string}|{error:string}{
 if(fix.kind==='cable-type'){
  if(!canRetype(b,fix.cableId,fix.to))return {error:`Cannot change this cable to ${CABLE_TYPES[fix.to].label}: the ports do not accept it.`};
  const board={...b,cables:b.cables.map(c=>c.id===fix.cableId?{...c,type:fix.to,media:CABLE_TYPES[fix.to].media}:c)};
  return {board,msg:`Cable changed to ${CABLE_TYPES[fix.to].label}.`};
 }
 const c=cableById(b,fix.cableId);if(!c)return {error:'Cable not found.'};
 const {board,cable}=withOptics(b,c,fix.to,fix.optic),why=inspectCableCompatibility(board,cable).problem;
 if(why)return {error:`Cannot swap to ${transceivers[fix.optic].short}: ${why}`};
 return {board,msg:`Both ends now use ${transceivers[fix.optic].short}${fix.to?` on ${CABLE_TYPES[fix.to].label}`:''}.`};
}

const fmtLen=(m:number)=>m>=1000?`${(m/1000).toFixed(2)} km`:`${m.toFixed(m<10?1:0)} m`;
/** What this report assumed, most actionable first: typical-length cables, ISP distance, Wi-Fi signal, client radio, Internet RTT. */
export function assumptionsOf(r:PathReport):Assumption[]{
 const out:Assumption[]=[];
 for(const h of r.hops){const L=h.link?.length,nx=r.hops[h.index+1];if(!L||!h.link||h.link.wireless||!nx)continue;
  if(L.wan){if(!L.wan.geometric&&L.confidence!=='measured')out.push({kind:'wan',text:`ISP access distance assumed ${fmtLen(L.wan.ospM)} (no site geometry) for ${h.name} → ${nx.name}.`,...(h.link.cableId?{cableId:h.link.cableId}:{}),action:'place-sites'});continue;}
  if(L.confidence==='typical')out.push({kind:'length',text:`${h.name} → ${nx.name}: ≈ ${fmtLen(L.premisesM)} is a typical estimate — set the real length.`,...(h.link.cableId?{cableId:h.link.cableId}:{}),action:'set-length'});
  else if(L.confidence==='geometry')out.push({kind:'length',text:`${h.name} → ${nx.name}: ≈ ${fmtLen(L.premisesM)} estimated from ${L.basis==='rack'?'rack positions':L.basis==='map'?'map distance':'the floor plan'} — measure to confirm.`,...(h.link.cableId?{cableId:h.link.cableId}:{}),action:'set-length'});}
 const w=r.performance?.wifi;
 if(w&&w.rssiSource==='assumed')out.push({kind:'wifi',text:`Wi-Fi signal assumed ${w.rssiDbm} dBm for ${r.hops[0]?.name}: place it in a site zone (World view) to use the heat map.`,deviceId:w.clientId,action:'place-sites'});
 if(w&&w.client.source==='assumed')out.push({kind:'wifi-client',text:'Client radio assumed 2×2 Wi-Fi 6 on 80 MHz (no capability in its datasheet data).',deviceId:w.clientId,action:'none'});
 if(r.performance&&r.target==='internet'&&r.hops.at(-1)?.role==='internet')out.push({kind:'rtt',text:`Internet transit beyond the ISP POP assumed +${fmtTime(r.performance.rttMs-r.totals.rttMs)} RTT.`,action:'none'});
 const rank={length:0,wan:1,wifi:2,'wifi-client':3,rtt:4} as const;
 return out.sort((a,b)=>Number(/typical/.test(b.text))-Number(/typical/.test(a.text))||rank[a.kind]-rank[b.kind]);
}
