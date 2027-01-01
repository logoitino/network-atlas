import {withBoardCache} from './hardware.ts';
/* Capacity & limits: how close each device is to its real limits (ports, PoE, uplink bandwidth, PSUs),
   design risks (single points of failure, oversubscription, Wi-Fi density, WAN per user, rack power
   and cooling, cable distance limits, routing configured where the switch is not routing) and
   performance tips tailored to the board. Pure: reads the board only. */
import {at,ports,type Board,type Cable,type Device} from './board.ts';
import {linkDetail,psuBays} from './hardware.ts';
import {poeBudget,portMaxRate} from './portTelemetry.ts';
import {PD_W,PD_CLASS,pseWattsFor,HEADROOM} from './planner/poe.ts';
import {AP_RULE} from './planner/wifi.ts';
import {devicePower,powerProfile,rackPower,rackThermal} from './power.ts';
import {deviceRole} from './roles.ts';
import {isRouterDev} from './net/topology.ts';
import {cableLengthM} from './export/data.ts';
import {attachReach,copperReach,mediumOfType} from './path/budget.ts';
export {recommendEquipment,planRequirementsQuestions,modelSpec,type RecRequest,type Recommendation,type RecItem} from './planner/advisor.ts';

export type CapacityDevice={device:string;ports:{used:number;total:number;pct:number};poe?:{usedW:number;budgetW:number};uplinkGbps:number;accessGbps:number;oversub?:number;psuRedundant:boolean;notes:string[]};
export type Limit={severity:'critical'|'warning'|'info';title:string;detail:string;device?:string;fix:string;/** one-click next step with its CLI equivalent */action?:{label:string;cli:string[];apply:(b:Board)=>Board}};
export type CapacityReport={devices:CapacityDevice[];limits:Limit[];performance:{title:string;detail:string;device?:string}[];score:number};

const HOST=new Set(['workstation','server','ap','phone']);
const NET=new Set(['switch','router','firewall']);
/** PoE draw at the switch by powered-device model (class maximum; lab data). Cameras are workstation stand-ins named "camera". */
/** PD draw per data sheet; a switch's budget is spent in PSE class watts (src/planner/poe.ts, audit A306). */
const drawOf=(d:Device)=>PD_W[String(d.modelKey)]??(d.kind==='workstation'&&/camera/i.test(d.name)?12.95:0);
const reservedOf=(d:Device)=>pseWattsFor(drawOf(d),PD_CLASS[String(d.modelKey)]);
export const rate=(d:Device,p:string)=>{try{return portMaxRate(d,p)||1000;}catch{return 1000;}};
/** Tier rank: lower = closer to the core. Uplinks go to a lower rank. */
function rank(b:Board,d:Device):number{
 if(d.kind==='router'||d.kind==='firewall')return 0;
 if(d.kind!=='switch')return 4;
 const r=deviceRole(d,b);
 if(r==='fabric')return 1;
 if(r==='rsw')return 2;
 const hostLinks=b.cables.some(c=>{const o=c.a.device===d.id?c.b.device:c.b.device===d.id?c.a.device:'';const od=o&&at(b,o);return od&&(od.kind==='workstation'||od.kind==='ap'||od.kind==='phone');});
 if(hostLinks)return 3;
 return d.net?.ipRouting||r==='core'?1:2;
}
type Link={c:Cable;port:string;peer:Device;peerPort:string;up:boolean};

export function capacityReport(b:Board):CapacityReport{return withBoardCache(b,()=>capacityReportInner(b));}
function capacityReportInner(b:Board):CapacityReport{
 const L=new Map<string,Link[]>();
 for(const c of b.cables){const x=at(b,c.a.device),y=at(b,c.b.device);if(!x||!y)continue;const up=linkDetail(b,c).up;
  (L.get(x.id)??L.set(x.id,[]).get(x.id)!).push({c,port:c.a.port,peer:y,peerPort:c.b.port,up});(L.get(y.id)??L.set(y.id,[]).get(y.id)!).push({c,port:c.b.port,peer:x,peerPort:c.a.port,up});}
 const links=(id:string)=>L.get(id)??[];
 const devices:CapacityDevice[]=[],limits:Limit[]=[],perf:{title:string;detail:string;device?:string}[]=[];
 const lim=(l:Limit)=>{if(!limits.some(x=>x.title===l.title&&x.device===l.device))limits.push(l);};
 const tip=(t:{title:string;detail:string;device?:string})=>{if(!perf.some(x=>x.title===t.title))perf.push(t);};
 const net=b.devices.filter(d=>NET.has(d.kind));
 const ranks=new Map(b.devices.map(d=>[d.id,rank(b,d)]));
 const dc=b.racks.some(r=>r.standard==='orv3')||b.devices.some(d=>{const r=deviceRole(d,b);return r==='rsw'||r==='fabric';});
 for(const d of net){
  if(deviceRole(d,b)==='internet'||/carrier/i.test(d.name))continue; // ISP / carrier gear is not yours to size
  const my=ranks.get(d.id)!,ls=links(d.id),total=ports(d).filter(p=>p!=='Mgmt0').length,used=new Set(ls.map(l=>l.port)).size,pct=total?Math.round(used/total*100):0,notes:string[]=[];
  const upL=ls.filter(l=>NET.has(l.peer.kind)&&ranks.get(l.peer.id)!<my),accL=ls.filter(l=>HOST.has(l.peer.kind)||(NET.has(l.peer.kind)&&ranks.get(l.peer.id)!>my));
  const g=(list:Link[])=>Math.round(list.reduce((s,l)=>s+Math.min(rate(d,l.port),rate(l.peer,l.peerPort)),0)/100)/10;
  const uplinkGbps=g(upL),accessGbps=g(accL),hostG=g(ls.filter(l=>HOST.has(l.peer.kind)));
  const budget=poeBudget(d),usedW=ls.reduce((s,l)=>s+reservedOf(l.peer),0),drawW=ls.reduce((s,l)=>s+drawOf(l.peer),0);void drawW;
  const pw=devicePower(d),bays=psuBays(d),prof=powerProfile(d);
  const psuRedundant=prof.feed!=='ac'?true:pw.psus.redundant;
  const oversub=hostG&&uplinkGbps?Math.round(hostG/uplinkGbps*100)/100:undefined;
  devices.push({device:d.id,ports:{used,total,pct},...(budget?{poe:{usedW:Math.round(usedW*10)/10,budgetW:budget}}:{}),uplinkGbps,accessGbps,...(oversub!==undefined?{oversub}:{}),psuRedundant,notes});
  // ports
  if(total&&pct>=85)lim({severity:pct>=100?'critical':'warning',title:`${d.name} is ${pct} % full (${used}/${total} ports)`,detail:'No room for new desks, APs or a second uplink; moves and adds will need a new switch at short notice.',device:d.id,fix:'Add an access switch (or stack member) and spread the ports; plan at ~80 % fill.'});
  // PoE
  if(budget&&usedW>budget*HEADROOM)lim({severity:usedW>budget?'critical':'warning',title:`${d.name} PoE ${Math.round(usedW)} W reserved of ${budget} W (${Math.round(usedW/budget*100)} %; ${Math.round(drawW)} W of device draw)`,detail:usedW>budget?'Demand is above the budget: the lowest-priority powered devices will not come up.':'Above 80 % of the PoE budget: one more AP or a reboot surge can deny power to a port.',device:d.id,fix:'Move APs/cameras to another PoE switch, add a second PSU where the model supports it, or use a higher-budget switch.'});
  const unpowered=ls.filter(l=>drawOf(l.peer)>0&&!budget&&l.peer.kind!=='workstation');
  if(unpowered.length)lim({severity:'critical',title:`${unpowered.length} PoE device${unpowered.length===1?'':'s'} on ${d.name}, which has no PoE`,detail:`${unpowered.slice(0,3).map(l=>l.peer.name).join(', ')} need PoE but ${d.name} supplies none (no PoE budget in its model data).`,device:d.id,fix:'Plug them into a PoE+ access switch or add PoE injectors.'});
  // oversubscription
  if(oversub!==undefined){
   const toRouter=upL.every(l=>l.peer.kind==='router'||l.peer.kind==='firewall'),leaf=deviceRole(d,b)==='rsw'||(dc&&ls.some(l=>l.peer.kind==='server'));
   const limit=leaf?1:3;notes.push(`${oversub}:1 (${hostG} Gb/s host ports : ${uplinkGbps} Gb/s uplinks)`);
   if(oversub>limit)lim({severity:toRouter?'info':leaf?(oversub>3?'warning':'info'):'warning',title:`${d.name} oversubscribed ${oversub}:1`,detail:`${hostG} Gb/s of ${leaf?'server':'edge'} ports share ${uplinkGbps} Gb/s of uplink${toRouter?' to the router/firewall (internet and inter-VLAN traffic)':''}. Guidance: ≤ ${leaf?'1:1–3:1 leaf→spine in a data center':'3:1 at the access uplink for busy offices (20:1 is the classic campus limit)'}.`,device:d.id,fix:leaf?'Add spine/fabric uplinks or faster optics.':'Add a second uplink and bundle with LACP, or move to 10G/25G uplinks.'});
  }
  // SPOF: single uplink where a second path exists
  if(hostG&&upL.length===1&&!leaf2(d)){
   // a real alternative path: the upstream switch has a partner at its own tier (a core/distribution pair)
   const up0=upL[0].peer,peers=up0.kind==='switch'?[up0,...links(up0.id).map(l=>l.peer).filter(x=>x.kind==='switch'&&ranks.get(x.id)===ranks.get(up0.id)&&links(x.id).some(y=>ranks.get(y.peer.id)!>ranks.get(x.id)!))]:[up0];
   lim({severity:peers.length>=2?'warning':'info',title:`${d.name} has a single uplink`,detail:peers.length>=2?`${d.name} reaches only ${upL[0].peer.name}; if that switch or cable fails everyone on ${d.name} is offline even though ${peers.find(x=>x.id!==upL[0].peer.id)?.name} could carry them.`:'One uplink is fine for a small site, but it is a single point of failure.',device:d.id,fix:peers.length>=2?`Add an uplink to ${peers.find(x=>x.id!==upL[0].peer.id)?.name}.`:'Add a second uplink as an LACP bundle when uptime matters.'});
  }
  // PSUs
  if(prof.feed==='ac'&&hasPsu(d)){
   const installed=bays.filter(x=>x.ok).length;
   if(prof.psuCount>=2&&installed<2)lim({severity:'warning',title:`${d.name} is running on one PSU`,detail:`The model has ${prof.psuCount} PSU bays but only ${installed} working: losing that supply or its feed takes the device down.`,device:d.id,fix:'Install the second PSU on the other (B) feed.'});
   else if(prof.psuCount<2)notes.push('single fixed PSU (model)');
  }
  // routing configured where the switch does not route
  if(d.kind==='switch'&&!isRouterDev(d)&&(d.net?.ospf||d.net?.bgp||(d.net?.routes?.length??0)>0||Object.keys(d.net?.svis??{}).length>1))lim({severity:'warning',title:`${d.name} has L3 configuration but is not routing`,detail:'Routes, OSPF/BGP or several SVIs are configured, but ip routing is off on this switch, so it will not forward between them.',device:d.id,fix:'Enable ip routing (L3 switch) or move the gateways to a router/core switch.',action:{label:'Enable ip routing',cli:['configure terminal','ip routing','end'],apply:(bd:Board)=>({...bd,devices:bd.devices.map(x=>x.id===d.id?{...x,net:{...(x.net??{}),ipRouting:true} as Device['net']}:x)})}});
 }
 function leaf2(d:Device){return deviceRole(d,b)==='rsw';}
 function hasPsu(d:Device){return d.kind==='switch'||d.kind==='router'||d.kind==='firewall';}
 // single core / single gateway
 const gws=b.devices.filter(d=>d.kind==='switch'&&isRouterDev(d)&&Object.keys(d.net?.svis??{}).length>1);
 if(!dc&&gws.length===1&&b.devices.filter(d=>d.kind==='switch').length>=3)lim({severity:'warning',title:`${gws[0].name} is the only L3 core`,detail:'Every VLAN gateway lives on one switch: if it fails, the whole site loses routing.',device:gws[0].id,fix:'Add a second core and dual-home the access switches (HSRP/VRRP or StackWise Virtual for the gateway).'});
 // Wi-Fi density and WAN per user (the board counts client devices, not people: AP_RULE's per-AP figure applies directly)
 const users=b.devices.filter(d=>d.kind==='workstation'&&!/camera/i.test(d.name)).length,aps=b.devices.filter(d=>d.kind==='ap').length;
 if(aps&&users/aps>30)lim({severity:'warning',title:`${Math.round(users/aps)} clients per Wi-Fi AP`,detail:`${users} user devices share ${aps} AP${aps===1?'':'s'}; above ~25–30 clients per AP airtime runs out and calls/video stutter.`,fix:`Add APs (about ${Math.ceil(users/AP_RULE.perAp.normal)} for ${users} client devices).`});
 if(!aps&&users>=10)lim({severity:'info',title:`${users} users and no Wi-Fi`,detail:`Most offices need Wi-Fi coverage; plan about one AP per ${AP_RULE.perAp.normal} client devices (the planner's rule: ${AP_RULE.clientsPerUser} devices per person).`,fix:'Add PoE+ APs on trunk ports carrying the SSID VLANs.'});
 const wan=b.cables.map(c=>{const x=at(b,c.a.device),y=at(b,c.b.device);if(!x||!y)return 0;const i=[x,y].find(d=>deviceRole(d,b)==='internet');if(!i)return 0;const o=i===x?y:x,p=i===x?c.b.port:c.a.port;return rate(o,p);}).reduce((s,v)=>s+v,0);
 // planner boards carry the real circuit and user count on the WAN interface ("WAN to ISP (1 Gb/s circuit, 150 users)"):
 // icons on the map are representatives, so the planned numbers win
 const circ=b.devices.flatMap(d=>Object.values(d.net?.ifaces??{}).map(i=>i.description??'').map(t=>t.match(/\(([\d.]+) (Gb|Mb)\/s circuit(?:, (\d+) users)?\)/)).filter((m):m is RegExpMatchArray=>Boolean(m)));
 const planned=circ.length?{mbps:circ.reduce((a,m)=>a+Number(m[1])*(m[2]==='Gb'?1000:1),0),users:Math.max(0,...circ.map(m=>Number(m[3]??0)))}:undefined;
 const wanM=planned?.mbps??wan,wanUsers=planned?.users||users;
 if(wanM&&wanUsers){const wan=wanM,users=wanUsers;const per=wan/users;if(per<2)lim({severity:'warning',title:`About ${per.toFixed(1)} Mb/s of WAN per user`,detail:`${wan} Mb/s of internet/WAN for ${users} user devices: video calls need ~2–4 Mb/s each.`,fix:'Increase the WAN circuit or add a second ISP.'});}
 // rack power and cooling
 for(const r of b.racks){if(!b.devices.some(d=>d.rack===r.id))continue;const p=rackPower(b,r.id),t=rackThermal(b,r.id);
  if(p.overloaded)lim({severity:'critical',title:`${r.name} exceeds its power capacity`,detail:`${p.drawW} W against ${p.capacityW} W. ${p.warnings[0]??''}`,fix:'Move devices to another rack or add power shelves/PDUs.'});
  else if(p.drawW>p.usableW)lim({severity:'warning',title:`${r.name} has no power redundancy headroom`,detail:`${p.drawW} W drawn, ${p.usableW} W usable on one feed/N+1.`,fix:'Rebalance the rack so one feed (or N+1 shelf capacity) can carry it.'});
  for(const w of t.warnings)lim({severity:'warning',title:`${r.name}: cooling`,detail:w,fix:'Check airflow direction, blanking panels and inlet temperature.'});
 }
 // cable distance limits
 for(const c of b.cables){const m=cableLengthM(b,c),t=c.type??'';const x=at(b,c.a.device),y=at(b,c.b.device);if(!x||!y)continue;
  const g=Math.min(rate(x,c.a.port),rate(y,c.b.port))/1000;
  /* twisted pair, DAC, AEC and AOC reach come from the engine's one table (path/budget copperReach / attachReach → optics.ts
     QSFP_OPTICS.reachM), so Capacity never flags a cable the link engine brings up (checker F1); 0 = not a standard at that rate */
  const md=c.type?mediumOfType(c.type,c.media==='fiber'?'fiber':'copper'):undefined;
  const eng=md==='cat5e'||md==='cat6'||md==='cat6a'||md==='cat8'?copperReach(md,g*1000).reachM:md==='dac'||md==='aec'||md==='aoc'?attachReach(md,g*1000).reachM:undefined;
  const max=eng!==undefined?eng||Infinity:t==='om4-lc-lc'?(g>=25?100:g>=10?400:550):/mpo12-om4/.test(t)?100:/os2|mpo12-os2/.test(t)?(g>=100?2000:10000):Infinity;
  if(m>max)lim({severity:'critical',title:`${x.name} ↔ ${y.name}: ${m} m exceeds the ${t} limit`,detail:`${t} at ${g} Gb/s reaches about ${max} m; this run is estimated at ${m} m.`,fix:/^cat/.test(t)?'Use fibre (OM4/OS2) or add a switch closer to the device.':'Use single-mode optics (LR/CWDM4) for longer runs.'});
 }
 // ---------------- performance tips tailored to the board
 const sw=b.devices.filter(d=>d.kind==='switch');
 const poweredOn=sw.filter(s=>links(s.id).some(l=>drawOf(l.peer)>0));
 if(poweredOn.length)tip({title:'Keep PoE at the edge',detail:`${poweredOn.map(s=>s.name).slice(0,3).join(', ')} power${poweredOn.length===1?'s':''} the APs/phones/cameras; keep them on access switches with PoE+ and route at the core.`,device:poweredOn[0].id});
 const l3Edge=sw.filter(s=>ranks.get(s.id)===3&&isRouterDev(s)&&Object.keys(s.net?.svis??{}).length>2),core=sw.find(s=>ranks.get(s.id)===1);
 if(l3Edge.length&&core)tip({title:'Route at the core/distribution, switch at the edge',detail:`${l3Edge[0].name} routes several VLANs at the access layer; centralise SVIs on ${core.name} unless you are deliberately running routed access.`,device:l3Edge[0].id});
 const slowSrv=b.devices.filter(d=>d.kind==='server'&&links(d.id).some(l=>Math.min(rate(d,l.port),rate(l.peer,l.peerPort))<10000));
 if(slowSrv.length)tip({title:'Connect servers at 10/25G',detail:`${slowSrv.map(s=>s.name).slice(0,3).join(', ')} ${slowSrv.length===1?'is':'are'} on a 1G link; use the server's SFP28 port to a 10/25G switch port.`,device:slowSrv[0].id});
 const pairs=new Map<string,Cable[]>();for(const c of b.cables){const x=at(b,c.a.device),y=at(b,c.b.device);if(x?.kind!=='switch'||y?.kind!=='switch')continue;const k=[x.id,y.id].sort().join('|');pairs.set(k,[...(pairs.get(k)??[]),c]);}
 for(const [k,cs] of pairs)if(cs.length>=2&&cs.some(c=>!at(b,c.a.device)?.net?.ifaces?.[c.a.port]?.channelGroup&&!at(b,c.a.device)?.net?.ifaces?.[c.a.port]?.routed)){const a=at(b,k.split('|')[0])!;tip({title:'Bundle parallel uplinks with LACP',detail:`${a.name} has ${cs.length} parallel links to the same switch; without EtherChannel STP blocks all but one.`,device:a.id});break;}
 const leaves=sw.filter(s=>deviceRole(s,b)==='rsw'||(dc&&links(s.id).some(l=>l.peer.kind==='server')));
 if(leaves.length)tip({title:'Use ECMP across the fabric',detail:`${leaves.length} rack switch${leaves.length===1?'':'es'} with ${links(leaves[0].id).filter(l=>l.peer.kind==='switch').length} uplink(s) each: run BGP/OSPF with maximum-paths ≥ number of spines/planes so flows hash across every uplink, and keep east-west traffic inside the fabric.`,device:leaves[0].id});
 const noPf=sw.filter(s=>links(s.id).some(l=>HOST.has(l.peer.kind)&&!s.net?.ifaces?.[l.port]?.portfast));
 if(noPf.length)tip({title:'Enable PortFast + BPDU guard on edge ports',detail:`Host ports on ${noPf.map(s=>s.name).slice(0,3).join(', ')} wait ~30 s in STP listening/learning after link-up; PortFast makes them forward immediately and BPDU guard shuts them if a switch is plugged in.`,device:noPf[0].id});
 if(b.devices.some(d=>d.kind==='phone'))tip({title:'Prioritise voice',detail:'Keep phones in their own voice VLAN and trust/mark DSCP EF on phone ports so calls win over bulk traffic on uplinks.'});
 const storage=b.devices.filter(d=>deviceRole(d,b)==='storage'||/storage|nas/i.test(d.name));
 if(storage.length)tip({title:'Jumbo frames for storage',detail:`${storage[0].name}: an MTU of 9000 end-to-end on the storage VLAN cuts CPU and improves throughput (every hop must match).`,device:storage[0].id});
 const fw=b.devices.find(d=>d.kind==='firewall');
 if(fw&&sw.some(s=>ranks.get(s.id)===3)&&!sw.some(s=>isRouterDev(s)))tip({title:'Inter-VLAN traffic hairpins through the firewall',detail:`${fw.name} routes between VLANs on one trunk; when inter-VLAN traffic grows past ~1 Gb/s move routing to an L3 core switch.`,device:fw.id});
 const score=Math.max(0,100-limits.reduce((s,l)=>s+(l.severity==='critical'?15:l.severity==='warning'?6:1),0));
 return {devices,limits:limits.sort((x,y)=>['critical','warning','info'].indexOf(x.severity)-['critical','warning','info'].indexOf(y.severity)),performance:perf,score};
}
