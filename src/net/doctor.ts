/* Network Doctor: deterministic diagnosis of a board with plain-English findings and pure one-click fixes.
   Reads the same topology model as the engine (buildCtx) so findings agree with ping/traffic results. */
import type {Board,Device,Endpoint,CableType} from '../board.ts';
import {voiceOf,vlanInDb,stpIsMst,mstInstance,stpPriority} from './topology.ts';
import {stpPrioritySet,stpCfgLines,junosVlanName} from './stpSet.ts';
import {broadcastFrom,topoKey,domainOf,ownerNear,providerOwned,staticOnDownIf,tunnelCfgMatch,lookupRoute,haRoles,fhrpSplits,fhrpVipMismatches,svlState} from './topology.ts';
import {ipsecOf,wgOf,wgMatch} from './vpn.ts';
import {liveFaults,catalogEntry,clearFault,detectFor,symptomOf,symptomChecks,hiddenGiveaway} from './faults.ts';
import {deviceRole,ROLE_STYLE} from '../roles.ts';
import {mgmtOf} from './mgmt.ts';
import {cliAccess} from '../cli/appliance.ts';
import {flavorOf} from '../cli/common.ts';
import {at,ports,cableTypesForPair} from '../board.ts';
import {deviceOnline,linkDetail} from '../hardware.ts';
import {portProfile} from '../switching.ts';
import {limitsOf,poeBudgetNow} from './limits.ts';
import {withBoardCache} from '../hardware.ts';
/** PoE draw vs budget from the engine's PoE plan (no per-port telemetry walk). */
const poeFromPlan=(c:Ctx,d:Device)=>{if(!limitsOf(d).poe)return;const gs=c.poe.filter(g=>g.switch===d.id);if(!gs.length)return;const used=Math.round(gs.reduce((t,g)=>t+g.watts,0)*10)/10;return {used,budget:poeBudgetNow(d)??0};};
import {rackPower,rackThermal} from '../power.ts';
import {plugCable} from '../liveGuide.ts';
import type {NetRuntime,NetConfig,IfaceCfg} from './types.ts';
import {buildCtx,deliver,ifName,isHostDev,isRouterDev,isL2Port,nativeOf,egressTag,stpOff,hostAddressOf,ospfArea,isPassive,ospfP2pCfg,BCAST,type Ctx,type L3If,type Link} from './topology.ts';
import {ifExtra} from './features.ts';
import {applyNac,hasAuthPorts,type AuthSession} from './nac.ts';
import {createNetRuntime} from './engine.ts';
import {wifiAssociations,revFps} from './topology.ts';
import {v6Of,v6Configured} from './ipv6.ts';
import {portMaxRate} from '../portTelemetry.ts';
import {physicalPortForSlot} from '../physicalPorts.ts';
import {simulateTraffic,type Flow} from './traffic.ts';
import {isIp,ip2n,n2ip,netOf,sameNet,maskLen,wildcardMatch,broadcastOf} from './ip.ts';

export type Finding={id:string;severity:'error'|'warning'|'tip';area:'physical'|'l2'|'l3'|'services'|'security'|'design'|'power';title:string;detail:string;devices:string[];port?:{device:string;port:string};cable?:string;learn?:string;
 fix?:{label:string;apply:(b:Board)=>Board;cli?:{device:string;lines:string[]}[];/** the device a GUI-only fix is done on (no CLI to name it) */device?:string}};
export type Diagnosis={findings:Finding[];score:number;summary:string};

const clone=(b:Board):Board=>JSON.parse(JSON.stringify(b));
/** Pure board edit helper: clone, mutate one device's config, return the clone. */
const edit=(id:string,fn:(d:Device,b:Board)=>void)=>(b:Board)=>{const c=clone(b),d=c.devices.find(x=>x.id===id);if(d)fn(d,c);return c;};
const netOf_=(d:Device):NetConfig=>(d.net??=({} as NetConfig));
const ifc=(d:Device,p:string):IfaceCfg=>{const n=netOf_(d);n.ifaces??={};return (n.ifaces[p]??={});};
const W={error:15,warning:6,tip:0} as const; /* tips are advice, not faults: they never lower the health score */

const shortName=(d:Device,p:string)=>ifName(d,p).replace(/^GigabitEthernet/,'Gi').replace(/^TenGigabitEthernet/,'Te');
/* One edit cycle: the UI's Health tab, the advisor and the build plan all diagnose the same board revision. The topology context
   is memoised by board content, so a diagnosis keyed by that context is shared by every caller (without a live runtime). */
const diagMemo=new WeakMap<object,Diagnosis>();
/** 802.1X / MAB: check the network the switches actually run — authorized ports in their RADIUS-assigned (or guest / fail /
    critical) VLAN, unauthorized ports closed — rather than the static access VLAN in the config. */
export function nacBoard(board:Board,rt?:NetRuntime):Board{if(!hasAuthPorts(board))return board;const r=rt??createNetRuntime();const m=new Map<string,AuthSession[]>();
 for(const d of board.devices){const s=r.authSessions?.(board,d.id)??[];if(s.length)m.set(d.id,s);}return applyNac(board,m);}
export function diagnose(board0:Board,opts:{rt?:NetRuntime}={}):Diagnosis{const board=nacBoard(board0,opts.rt);return withBoardCache(board,()=>{if(opts.rt)return diagnoseRaw(board,opts);const c=buildCtx(board);const hit=diagMemo.get(c);if(hit)return hit;const d=diagnoseRaw(board,opts);diagMemo.set(c,d);return d;});}
function diagnoseRaw(board:Board,opts:{rt?:NetRuntime}={}):Diagnosis{const g=diagnoseSteps(board,opts);for(;;){const r=g.next();if(r.done)return r.value;}}
/** Incremental diagnosis for idle-time scheduling: each next() runs one section (duplicate IPs, Layer 2, OSPF, …); partial() shows what
    was found so far. The finished result is shared with diagnose() (same board revision). */
export function diagnoseIncremental(board0:Board):{next():{done:boolean;section?:string;value?:Diagnosis};partial():Finding[]}{const board=nacBoard(board0);
 const c=buildCtx(board),hit=diagMemo.get(c);if(hit)return {next:()=>({done:true,value:hit}),partial:()=>hit.findings};
 const sink=new Map<string,Finding>(),g=diagnoseSteps(board,{},sink);let fin:Diagnosis|undefined;
 return {next(){if(fin)return {done:true,value:fin};const r=withBoardCache(board,()=>g.next());if(r.done){fin=r.value;diagMemo.set(c,fin);return {done:true,value:fin};}return {done:false,section:r.value};},partial:()=>fin?fin.findings:[...sink.values()]};}
function* diagnoseSteps(board:Board,opts:{rt?:NetRuntime}={},sink?:Map<string,Finding>):Generator<string,Diagnosis,void>{
 const c=buildCtx(board),F=sink??new Map<string,Finding>(),add=(f:Finding)=>{if(!F.has(f.id))F.set(f.id,f);};
 const dv=(id:string)=>at(board,id)!,nm=(id:string)=>at(board,id)?.name??id,IF=(d:Device,p:string)=>ifName(d,p);
 const allIfs=[...c.ifs.values()].flat();
 const owner=(ip:string,near?:L3If|Device)=>ownerNear(c,ip,near);
 const hosts=board.devices.filter(isHostDev);
 const LO=new Map<string,typeof c.links>();for(const l of c.links)for(const id of new Set([l.a.dev.id,l.b.dev.id])){const x=LO.get(id);if(x)x.push(l);else LO.set(id,[l]);}const linksOf=(id:string)=>LO.get(id)??[]; /* links per device: no O(devices × links) scans */
 const flood=(nic:L3If,kind:'ARP'|'DHCP')=>broadcastFrom(c,nic,kind); /* shared per topology revision (advisor uses it too) */
 physical(board,c,add,IF);
 yield 'duplicate IPs';
 // ---------- duplicate IPs
 // scoped per address domain: private space reused behind different NAT edges (other sites) is not a conflict
 const byIp=new Map<string,L3If[]>();for(const i of allIfs)if(i.ip&&!i.vip){const k=domainOf(c,i)+'#'+i.ip;byIp.set(k,[...(byIp.get(k)??[]),i]);}
 const byIpDomains=(ip:string)=>[...byIp].filter(([k,l])=>l.length>1&&k.endsWith('#'+ip)).length;
 for(const [key,list] of byIp){const ip=key.slice(key.lastIndexOf('#')+1);const devs=[...new Set(list.map(i=>i.dev.id))];if(list.length<2)continue;
  {const g=(id:string)=>(at(board,id)?.net?.ha as {group?:string}|undefined)?.group;if(devs.length>1&&g(devs[0])&&devs.every(id=>g(id)===g(devs[0])))continue;} // HA cluster members share their addresses by design
  /* EVPN/VXLAN distributed anycast gateway: the same SVI address on every leaf that stretches the VLAN over the same VNI is the design
     (each leaf answers for the gateway locally) — a duplicate only if the VLAN or the VNI mapping differs */
  {const vni=(i:L3If)=>i.kind==='svi'&&i.vlan!==undefined?(((i.dev.net as {eos?:{vxlan?:{vlanVni?:Record<string,number>}};vxlan?:{vlanVni?:Record<string,number>}}|undefined)?.eos?.vxlan??(i.dev.net as {vxlan?:{vlanVni?:Record<string,number>}}|undefined)?.vxlan)?.vlanVni?.[String(i.vlan)]) /* the VXLAN VLAN→VNI map (EOS-style `eos.vxlan`, as the overlay reads it) */:undefined;
   const v0=vni(list[0]);if(devs.length===list.length&&v0!==undefined&&list.every(i=>i.kind==='svi'&&i.vlan===list[0].vlan&&vni(i)===v0))continue;}
  const victim=list.slice(1).find(i=>i.kind==='nic'&&i.dev.net?.host?.mode==='static');
  let fix:Finding['fix'];if(victim&&victim.mask){const vd=domainOf(c,victim),used=new Set(allIfs.filter(i=>domainOf(c,i)===vd).map(i=>i.ip));let free:string|undefined;const base=ip2n(netOf(ip,victim.mask)),bc=ip2n(broadcastOf(ip,victim.mask));for(let n=base+2;n<bc&&!free;n++)if(!used.has(n2ip(n)))free=n2ip(n);
   if(free)fix={label:`Give ${victim.dev.name} ${free}`,apply:edit(victim.dev.id,d=>{d.net!.host!.ip=free;}),cli:[{device:victim.dev.id,lines:[`netsh interface ip set address "Ethernet" static ${free} ${victim.mask} ${hostAddressOf(victim.dev).gateway??''}`.trim()]}]};}
  add({id:`l3:dup-ip:${ip}${byIpDomains(ip)>1?':'+list[0].dev.id:''}`,severity:'error',area:'l3',title:`Duplicate IP address ${ip}`,detail:`${list.map(i=>`${i.dev.name} ${i.name}`).join(' and ')} all use ${ip}. ARP replies will race and traffic goes to whichever device answered last.`,devices:devs,learn:'Every interface in a subnet needs a unique IP address; duplicates cause intermittent, hard-to-trace loss.',fix});}
 yield 'host addressing / gateway';
 // ---------- host addressing / gateway
 const gwIfs=allIfs.filter(i=>!isHostDev(i.dev)&&i.ip&&i.up&&i.kind!=='loop'&&i.mask);
 const gwByNet=new Map<string,L3If[]>(),gwMasks=[...new Set(gwIfs.map(i=>i.mask!))];for(const i of gwIfs){const k=netOf(i.ip!,i.mask!)+'/'+i.mask;const l=gwByNet.get(k)??[];l.push(i);gwByNet.set(k,l);}
 const gwCandidates=(ip:string,mask:string,near?:L3If)=>{void mask;const all=gwMasks.flatMap(m=>gwByNet.get(netOf(ip,m)+'/'+m)??[]);if(!near||all.length<2)return all;const dom=domainOf(c,near);const mine=all.filter(i=>domainOf(c,i)===dom);return mine.length?mine:all.filter(i=>i.dev.site===near.dev.site).length?all.filter(i=>i.dev.site===near.dev.site):all;};
 const subnets=new Set<string>();
 for(const h of hosts){const a=hostAddressOf(h),nic=c.ifs.get(h.id)?.[0];if(!a.ip||!a.mask||!nic)continue;subnets.add(netOf(a.ip,a.mask)+'/'+a.mask);
  const cands=gwCandidates(a.ip,a.mask,nic),st=h.net?.host?.mode==='static';
  const setGw=(gw:string,mask?:string)=>st?{label:`Set ${h.name} gateway to ${gw}${mask?` and mask ${mask}`:''}`,apply:edit(h.id,d=>{d.net!.host!.gateway=gw;if(mask)d.net!.host!.mask=mask;}),cli:[{device:h.id,lines:[`ip ${a.ip}/${maskLen(mask??a.mask!)} ${gw}`]}]}:undefined;
  if(!a.gateway){if(cands.length||hosts.some(o=>{const x=hostAddressOf(o);return x.ip&&x.mask&&!sameNet(x.ip,a.ip!,a.mask!);}))add({id:`l3:no-gw:${h.id}`,severity:cands.length?'warning':'tip',area:'l3',title:`${h.name} has no default gateway`,detail:`${h.name} (${a.ip}) can only reach its own subnet. Anything off-subnet fails with "General failure".`,devices:[h.id],learn:'A host sends off-subnet traffic to its default gateway — the router or SVI address in its own subnet.',fix:cands[0]?setGw(cands[0].ip!):undefined});continue;}
  if(!sameNet(a.gateway,a.ip,a.mask)){add({id:`l3:gw-off-subnet:${h.id}`,severity:'error',area:'l3',title:`${h.name}'s gateway ${a.gateway} is outside its subnet`,detail:`${a.ip}/${maskLen(a.mask)} cannot ARP for ${a.gateway}; every off-subnet packet fails.`,devices:[h.id],learn:'The default gateway must be in the same subnet as the host so the host can ARP for it.',fix:cands[0]?setGw(cands[0].ip!):undefined});continue;}
  const g=owner(a.gateway,nic);
  if(!g){add({id:`l3:gw-missing:${h.id}`,severity:'error',area:'l3',title:`Nothing owns ${h.name}'s gateway ${a.gateway}`,detail:`No router interface or SVI is configured with ${a.gateway}, so ${h.name} gets "Destination host unreachable" for anything off-subnet.`,devices:[h.id],learn:'Configure the gateway address on a router interface, subinterface or SVI in the host VLAN.',fix:cands[0]&&cands[0].ip!==a.gateway?setGw(cands[0].ip!):undefined});continue;}
  if(g.mask&&g.mask!==a.mask&&sameNet(a.ip,g.ip!,g.mask))add({id:`l3:mask:${h.id}`,severity:'warning',area:'l3',title:`${h.name} mask /${maskLen(a.mask)} differs from its gateway's /${maskLen(g.mask)}`,detail:`${g.dev.name} ${g.name} uses ${g.mask}; mismatched masks make some neighbours look off-subnet.`,devices:[h.id,g.dev.id],learn:'All devices in one subnet must agree on the mask.',fix:st?setGw(a.gateway,g.mask):undefined});
  else if(g.mask&&!sameNet(a.ip,g.ip!,g.mask))add({id:`l3:host-not-in-gw-subnet:${h.id}`,severity:'error',area:'l3',title:`${h.name} (${a.ip}) is not in ${g.dev.name}'s subnet`,detail:`${g.name} is ${g.ip}/${maskLen(g.mask)}; the router will not answer ARP from ${a.ip}.`,devices:[h.id,g.dev.id],learn:'The host address must fall inside the gateway interface subnet.'});
  {const pe=nic.port?c.peer.get(nic.dev.id+'|'+nic.port):undefined;const nb=pe?(pe.peer.dev.net?.ifaces?.[pe.peer.port] as {nacBlocked?:string}|undefined)?.nacBlocked:undefined;
   if(nb){add({id:`l2:nac-blocked:${h.id}`,severity:'error',area:'l2',title:`${h.name} is not authorized on ${pe!.peer.dev.name} ${IF(pe!.peer.dev,pe!.peer.port)} (802.1X / MAB)`,detail:nb,devices:[h.id,pe!.peer.dev.id],learn:'An 802.1X port forwards nothing but EAPOL until the client authenticates (or MAB / a guest VLAN lets it in). Check the supplicant, the RADIUS server and the switch-to-server path.'});continue;}}
  if(nic.up&&g.up){const heard=flood(nic,'ARP');if(!heard.some(i=>i.key===g.key))add({id:`l2:gw-unreachable:${h.id}`,severity:'error',area:'l2',title:`${h.name} cannot reach its gateway ${a.gateway} at Layer 2`,detail:`An ARP broadcast from ${h.name} never reaches ${g.dev.name} ${g.name}. Check the VLAN on the access port, trunk allowed lists and blocked ports between them.`,devices:[h.id,g.dev.id],learn:'ARP is a broadcast: the host and its gateway must be in the same VLAN / broadcast domain.'});}
 }
 yield 'router interface sanity';
 // ---------- router interface sanity
 for(const d of board.devices){if(isHostDev(d))continue;const l=(c.ifs.get(d.id)??[]).filter(i=>i.ip&&i.mask&&i.kind!=='loop'&&!i.vip);
  for(let x=0;x<l.length;x++)for(let y=x+1;y<l.length;y++){const A=l[x],B=l[y],m=maskLen(A.mask!)<maskLen(B.mask!)?A.mask!:B.mask!;if(sameNet(A.ip!,B.ip!,m))add({id:`l3:overlap:${d.id}:${A.name}:${B.name}`,severity:'error',area:'l3',title:`${d.name}: ${A.name} and ${B.name} overlap`,detail:`${A.ip}/${maskLen(A.mask!)} and ${B.ip}/${maskLen(B.mask!)} are in the same subnet on one router — IOS rejects this ("% overlaps with").`,devices:[d.id],learn:'Each routed interface on a router must be in a different subnet.'});}}
 for(const l of c.links){if(l.stack||!l.up)continue;const A=(c.ifs.get(l.a.dev.id)??[]).find(i=>i.port===l.a.port&&i.kind==='phys'&&i.ip),B=(c.ifs.get(l.b.dev.id)??[]).find(i=>i.port===l.b.port&&i.kind==='phys'&&i.ip);
  if(A&&B&&A.mask&&B.mask&&A.mask!==B.mask)add({id:`l3:link-mask:${l.id}`,severity:'warning',area:'l3',title:`Mask mismatch on ${l.a.dev.name}–${l.b.dev.name}`,detail:`${A.name} is /${maskLen(A.mask)} but ${B.name} is /${maskLen(B.mask)}. OSPF will not form an adjacency and some addresses will be unreachable.`,devices:[A.dev.id,B.dev.id],cable:l.cables[0],learn:'Both ends of a routed link must use the same mask.',
   fix:{label:`Set ${B.dev.name} ${B.name} to ${A.mask}`,apply:edit(B.dev.id,d=>{ifc(d,B.port!).mask=A.mask;}),cli:[{device:B.dev.id,lines:['configure terminal',`interface ${B.name}`,` ip address ${B.ip} ${A.mask}`,'end']}]}});}
 yield 'Layer 2';
 // ---------- Layer 2
 l2checks(board,c,add,IF,hosts);
 yield 'VLAN with local access ports not allowed';
 // ---------- VLAN with local access ports not allowed on the trunk toward switches/routers that carry it (or that route)
 for(const l of c.links){if(l.stack||!l.up)continue;
  for(const [me,peer] of [[l.a,l.b],[l.b,l.a]] as const){const S=me.dev,P=peer.dev;if(S.kind!=='switch'||!isL2Port(S,me.port)||(P.kind!=='switch'&&P.kind!=='router'&&P.kind!=='firewall'))continue;
   const pm=portProfile(S,me.port);if(pm.mode!=='trunk')continue;const pp=P.kind==='switch'&&isL2Port(P,peer.port)?portProfile(P,peer.port):undefined;
   const localV=new Set<number>();for(const p of ports(S)){if(p===me.port||!isL2Port(S,p))continue;const pe=c.peer.get(S.id+'|'+p);if(!pe?.link.up)continue;const pr=portProfile(S,p);if(pr.mode==='access'&&pr.vlan!==1)localV.add(pr.vlan);}
   for(const v of localV){const sideOk=pm.allowed.includes(v),peerOk=!pp||pp.mode!=='trunk'||pp.allowed.includes(v);if(sideOk&&peerOk)continue;
    const carries=!!P.net?.svis?.[String(v)]||Object.values(P.net?.ifaces??{}).some(f=>Object.values(f.sub??{}).some(x=>x.vlan===v))||ports(P).some(p=>p!==peer.port&&P.kind==='switch'&&isL2Port(P,p)&&c.peer.get(P.id+'|'+p)?.link.up&&egressTag(P,p,v)!==undefined);
    if(!carries&&!(isRouterDev(P)&&(P.kind!=='switch'||Object.values(P.net?.svis??{}).some(x=>x.ip)||Object.values(P.net?.ifaces??{}).some(f=>f.ip))))continue; // a Layer 3-capable switch with no L3 interfaces is just an access switch
    const id=`l2:trunk-vlan:${l.id}:${v}`;if(F.has(`l2:trunk-allowed:${S.id}:${me.port}:${v}`)||F.has(`l2:trunk-allowed:${P.id}:${peer.port}:${v}`))continue;
    const bad=[...(!sideOk?[me]:[]),...(pp&&pp.mode==='trunk'&&!pp.allowed.includes(v)?[peer]:[])];
    add({id,severity:'error',area:'l2',title:`VLAN ${v} is not allowed on trunk ${S.name} ${shortName(S,me.port)} → ${P.name}`,detail:`${S.name} has access ports in VLAN ${v}, but the trunk toward ${P.name}${carries?` (which also carries VLAN ${v})`:' (the routed core)'} does not allow it, so VLAN ${v} hosts cannot reach ${carries?'the rest of the VLAN':'their gateway'}.`,devices:[S.id,P.id],port:{device:S.id,port:me.port},cable:l.cables[0],learn:'Every trunk between the access ports and the gateway must list the VLAN in `switchport trunk allowed vlan`.',
     fix:{label:`Allow VLAN ${v} on both ends of the trunk`,apply:(b:Board)=>{const x=clone(b);for(const e of [me,peer]){const d=x.devices.find(y=>y.id===e.dev.id)!;const pr=d.portProfiles?.[e.port];if(pr?.mode==='trunk'&&!pr.allowed.includes(v))d.portProfiles![e.port]={mode:'trunk',allowed:[...pr.allowed,v].sort((q,r)=>q-r)};}return x;},
      cli:bad.map(e=>({device:e.dev.id,lines:['configure terminal',`interface ${IF(e.dev,e.port)}`,` switchport trunk allowed vlan add ${v}`,'end']}))}});}}}
 yield 'inter-VLAN / routing presence';
 // ---------- inter-VLAN / routing presence
 if(subnets.size>1&&!board.devices.some(d=>isRouterDev(d)&&deviceOnline(d)))add({id:'l3:no-router',severity:'warning',area:'l3',title:'Hosts are in different subnets but nothing routes',detail:`${subnets.size} host subnets exist with no router, firewall or L3 switch with ip routing. Inter-VLAN traffic cannot flow.`,devices:[],learn:'Traffic between VLANs/subnets needs a Layer 3 device: router-on-a-stick, an L3 switch with SVIs, or a firewall.'});
 for(const d of board.devices)if(d.kind==='switch'&&!isRouterDev(d)){const sv=(c.ifs.get(d.id)??[]).filter(i=>i.kind==='svi'&&i.ip);if(sv.length>=2)add({id:`l3:svi-no-routing:${d.id}`,severity:'warning',area:'l3',title:`${d.name} has ${sv.length} SVIs but ip routing is off`,detail:'Hosts can reach the SVI in their own VLAN, but the switch will not route between VLANs.',devices:[d.id],learn:'`ip routing` turns an L3-capable switch into a router between its SVIs.',fix:{label:'Enable ip routing',apply:edit(d.id,x=>{netOf_(x).ipRouting=true;}),cli:[{device:d.id,lines:['configure terminal','ip routing','end']}]}});}
 yield 'OSPF';
 // ---------- OSPF
 for(const d of board.devices){const o=d.net?.ospf;if(!o)continue;const l=c.ifs.get(d.id)??[];
  for(const s of o.networks??[])if(isIp(s.net)&&isIp(s.wildcard)&&!l.some(i=>i.ip&&wildcardMatch(i.ip,s.net,s.wildcard)))add({id:`l3:ospf-net:${d.id}:${s.net}/${s.wildcard}`,severity:'warning',area:'l3',title:`${d.name}: OSPF network ${s.net} ${s.wildcard} matches no interface`,detail:'This statement enables OSPF on nothing; the intended interface is probably mistyped (check the wildcard — it is an inverse mask).',devices:[d.id],learn:'`network A W area N` enables OSPF on interfaces whose IP matches A under wildcard W (0 bits must match).'});}
 for(const l of c.links){if(l.stack||!l.up)continue;const A=(c.ifs.get(l.a.dev.id)??[]).find(i=>i.port===l.a.port&&i.ip),B=(c.ifs.get(l.b.dev.id)??[]).find(i=>i.port===l.b.port&&i.ip);if(!A||!B||!A.mask||!B.mask||!sameNet(A.ip!,B.ip!,A.mask))continue;
  const aa=ospfArea(A.dev,A),ab=ospfArea(B.dev,B);if(aa===undefined||ab===undefined)continue;
  if(aa!==ab)add({id:`l3:ospf-area:${l.id}`,severity:'error',area:'l3',title:`OSPF area mismatch ${l.a.dev.name} (area ${aa}) – ${l.b.dev.name} (area ${ab})`,detail:'Hellos carry the area ID; routers on a link in different areas never become neighbours.',devices:[A.dev.id,B.dev.id],cable:l.cables[0],learn:'Both ends of a link must put the interface in the same OSPF area.',
   fix:{label:`Put ${B.dev.name} ${B.name} in area ${aa}`,apply:edit(B.dev.id,d=>{d.net!.ospf!.networks=[{net:B.ip!,wildcard:'0.0.0.0',area:aa},...d.net!.ospf!.networks];}),cli:[{device:B.dev.id,lines:['configure terminal',`router ospf ${B.dev.net!.ospf!.pid}`,` network ${B.ip} 0.0.0.0 area ${aa}`,'end']}]}});
  for(const [x,y] of [[A,B],[B,A]] as const)if(isPassive(x.dev,x)&&!isPassive(y.dev,y)){const nameP=(x.dev.net!.ospf!.passive??[]).find(p=>p.toLowerCase()!=='default'&&[x.name,x.port].map(s=>String(s).toLowerCase()).includes(p.toLowerCase()));
   add({id:`l3:ospf-passive:${x.dev.id}:${x.name}`,severity:'warning',area:'l3',title:`${x.dev.name} ${x.name} is passive towards OSPF neighbour ${y.dev.name}`,detail:'A passive interface sends no hellos, so the adjacency to the router on the other side never forms.',devices:[x.dev.id,y.dev.id],learn:'Make only host-facing interfaces passive; links to other routers must send hellos.',
    fix:nameP?{label:`no passive-interface ${x.name}`,apply:edit(x.dev.id,d=>{d.net!.ospf!.passive=(d.net!.ospf!.passive??[]).filter(p=>p!==nameP);}),cli:[{device:x.dev.id,lines:['configure terminal',`router ospf ${x.dev.net!.ospf!.pid}`,` no passive-interface ${x.name}`,'end']}]}:undefined});}
  /* `ip ospf network point-to-point` on one end only: the hello / dead timers match (10 / 40), so the adjacency forms, but the broadcast
     end elects a DR the point-to-point end ignores and the two ends describe the link differently. Each end shows its own type
     (features.ts); the engine keeps routing over the link, so the detail says what real routers do instead of claiming the lab shows it (B5) */
  const pp=(x:L3If)=>ospfP2pCfg(x)&&x.mask!=='255.255.255.254'&&x.mask!=='255.255.255.255';
  if(aa===ab&&pp(A)!==pp(B)){const [p,q]=pp(A)?[A,B]:[B,A];const ok=(x:L3If)=>['ios','nxos','eos'].includes(flavorOf(x.dev) as string)&&!!x.port,cliOk=ok(q); /* only these CLIs take `ip ospf network` here */
   /* the broadcast end can't take the line (Junos / AOS-CX): take it off the point-to-point end instead, so both run broadcast (checker round 1) */
   const back=!cliOk&&ok(p)?{label:`no ip ospf network point-to-point on ${p.dev.name} ${p.name}`,apply:edit(p.dev.id,d=>{const f=d.net?.ifaces?.[p.port!] as {ospfNetwork?:string}|undefined;if(f)delete f.ospfNetwork;}),cli:[{device:p.dev.id,lines:['configure terminal',`interface ${p.name}`,' no ip ospf network point-to-point','end']}]}:undefined;
   add({id:`l3:ospf-nettype:${l.id}`,severity:'warning',area:'l3',title:`OSPF network type mismatch: ${p.dev.name} ${p.name} (POINT_TO_POINT) – ${q.dev.name} ${q.name} (BROADCAST)`,
    detail:`Only ${p.dev.name} has \`ip ospf network point-to-point\`. The hello and dead timers still match, so the two routers become neighbours, but ${q.dev.name} elects a DR that ${p.dev.name} ignores, and each describes the link differently in its router LSA. On real routers that usually stops routes across this link from being installed. This lab still routes over it, so fix it before you trust the routing table.`,
    devices:[p.dev.id,q.dev.id],cable:l.cables[0],learn:'Both ends of a link need the same OSPF network type: point-to-point on both (no DR election on a two-router link) or the default broadcast on both.',
    fix:cliOk?{label:`ip ospf network point-to-point on ${q.dev.name} ${q.name}`,apply:edit(q.dev.id,d=>{const f=((d.net!.ifaces??={})[q.port!]??={}) as {ospfNetwork?:string};f.ospfNetwork='point-to-point';}),cli:[{device:q.dev.id,lines:['configure terminal',`interface ${q.name}`,' ip ospf network point-to-point','end']}]}:back});}}
 yield 'static routes';
 // ---------- static routes
 for(const d of board.devices){if(!isRouterDev(d))continue;const rib=c.rib.get(d.id)??[];
  for(const s of d.net?.routes??[]){if(!isIp(s.nextHop)||!isIp(s.prefix)||!isIp(s.mask))continue;if(rib.some(r=>(r.code==='S'||r.code==='S*')&&r.nextHop===s.nextHop&&r.prefix===netOf(s.prefix,s.mask)))continue;
   {const dn=staticOnDownIf(c,d,s.nextHop!);if(dn){add({id:`l3:static-nh:${d.id}:${s.prefix}/${s.mask}`,severity:'warning',area:'l3',title:`${d.name}: static route ${s.prefix}/${maskLen(s.mask)} withdrawn — next hop ${s.nextHop} is on ${dn.name}, which is down`,detail:`The next hop lives on a directly connected subnet whose interface is down, so the route is removed (it is not recursed through the default route). Traffic for ${s.prefix}/${maskLen(s.mask)} now follows ${rib.some(r=>r.prefix==='0.0.0.0')?'the default route':'no route'}.`,devices:[d.id],learn:'Static routes track their exit interface: when it goes down the route is withdrawn, which is how floating/backup statics take over.'});continue;}}
   // a floating static (higher AD) loses to a better route but is still valid: only flag a next hop nothing else resolves
   if(rib.some(r=>r.code!=='L'&&sameNet(s.nextHop!,r.prefix,r.mask)&&!(r.prefix===netOf(s.prefix,s.mask)&&r.mask===s.mask)))continue;
   add({id:`l3:static-nh:${d.id}:${s.prefix}/${s.mask}`,severity:'error',area:'l3',title:`${d.name}: static route ${s.prefix}/${maskLen(s.mask)} has an unreachable next hop ${s.nextHop}`,detail:`${s.nextHop} is not in any connected (or routed) subnet that is up, so the route is not installed.`,devices:[d.id],learn:'A static route\'s next hop must be reachable — normally an address in a directly connected subnet.'});}}
 returnRoutes(board,c,add,hosts);
 yield 'DHCP';
 // ---------- DHCP
 for(const h of hosts){if(h.net?.host?.mode!=='dhcp'||h.net.lease)continue;const nic=c.ifs.get(h.id)?.[0];if(!nic?.up)continue;
  const heard=flood({...nic,ip:'0.0.0.0'},'DHCP').filter(i=>i.ip&&i.mask&&!isHostDev(i.dev));
  const served=heard.some(r=>(r.dev.net?.dhcpPools??[]).some(p=>isIp(p.network)&&p.mask===r.mask&&netOf(r.ip!,r.mask!)===netOf(p.network,p.mask))||(r.helper??[]).length);
  if(served)continue;const gw=heard[0];
  const server=gw&&board.devices.find(d=>(d.net?.dhcpPools??[]).some(p=>isIp(p.network)&&isIp(p.mask)&&sameNet(gw.ip!,p.network,p.mask)));
  const sip=server&&(c.ifs.get(server.id)??[]).find(i=>i.ip&&i.up)?.ip;const key=gw?(gw.kind==='svi'?gw.name:gw.kind==='sub'?`${gw.port}.${gw.vlan}`:gw.port!):'';
  add({id:`svc:dhcp-none:${h.id}`,severity:'error',area:'services',title:`${h.name} cannot get a DHCP lease`,detail:gw?`DHCP DISCOVER reaches ${gw.dev.name} ${gw.name}, which has no matching pool and no ip helper-address.`:`No router or L3 switch interface is in ${h.name}'s broadcast domain.`,devices:[h.id,...(gw?[gw.dev.id]:[])],learn:'DHCP DISCOVER is a broadcast; a remote server needs `ip helper-address` on the gateway interface to relay it.',
   fix:gw&&sip?{label:`Add ip helper-address ${sip} on ${gw.dev.name} ${gw.name}`,apply:edit(gw.dev.id,d=>{const n=netOf_(d);n.helpers={...(n.helpers??{}),[key]:[...new Set([...(n.helpers?.[key]??[]),sip])]};}),cli:[{device:gw.dev.id,lines:['configure terminal',`interface ${gw.name}`,` ip helper-address ${sip}`,'end']}]}:undefined});}
 for(const d of board.devices)for(const p of d.net?.dhcpPools??[]){if(!p.gateway)continue;{const o=owner(p.gateway,d);if(o&&(o.dev.id===d.id||(c.ifs.get(d.id)??[]).some(i=>domainOf(c,i)===domainOf(c,o))))continue;}const cand=(c.ifs.get(d.id)??[]).find(i=>i.ip&&i.mask&&isIp(p.network)&&sameNet(i.ip,p.network,p.mask));
  add({id:`svc:pool-gw:${d.id}:${p.name}`,severity:'warning',area:'services',title:`DHCP pool ${p.name} hands out gateway ${p.gateway}, which no interface owns`,detail:'Clients get an address but cannot leave their subnet.',devices:[d.id],learn:'`default-router` in a pool must be the router/SVI address in that subnet.',
   fix:cand?{label:`Set default-router ${cand.ip}`,apply:edit(d.id,x=>{const q=x.net!.dhcpPools!.find(y=>y.name===p.name)!;q.gateway=cand.ip;}),cli:[{device:d.id,lines:['configure terminal',`ip dhcp pool ${p.name}`,` default-router ${cand.ip}`,'end']}]}:undefined});}
 yield 'security';
 // ---------- security: ACL / NAT / port-security / BPDU guard
 for(const i of allIfs){const x=ifExtra(i);for(const dir of ['in','out'] as const){const name=dir==='in'?x.aclIn:x.aclOut;if(!name)continue;const acl=i.dev.net?.acls?.[name];const where:{svis?:string;port?:string}=i.kind==='svi'?{svis:String(i.vlan)}:{port:i.port!};
  const unapply=edit(i.dev.id,d=>{const o=(where.svis!==undefined?d.net!.svis?.[where.svis]:d.net!.ifaces?.[where.port!]) as IfaceCfg|undefined;if(o)delete (o as Record<string,unknown>)[dir==='in'?'aclIn':'aclOut'];});
  if(!acl)add({id:`sec:acl-undefined:${i.key}:${dir}`,severity:'warning',area:'security',title:`${i.dev.name} ${i.name}: ACL ${name} is applied ${dir} but not defined`,detail:'IOS treats a missing ACL as permit-all, so the filter you expect is not there.',devices:[i.dev.id],learn:'Create the access list before (or right after) applying it with `ip access-group`.',fix:{label:`Remove ip access-group ${name} ${dir}`,apply:unapply,cli:[{device:i.dev.id,lines:['configure terminal',`interface ${i.name}`,` no ip access-group ${name} ${dir}`,'end']}]}});
  else if(acl.rules.length&&acl.rules.every(r=>r.action==='deny')){const seq=Math.max(...acl.rules.map(r=>r.seq))+10;
   add({id:`sec:acl-deny-all:${i.key}:${dir}:${name}`,severity:'error',area:'security',title:`ACL ${name} on ${i.dev.name} ${i.name} blocks everything`,detail:'Every entry is a deny and every ACL ends with an implicit "deny any", so all traffic through this interface is dropped.',devices:[i.dev.id],learn:'Finish a filtering ACL with a permit (e.g. `permit ip any any`) or nothing gets through.',
    fix:{label:`Add ${seq} permit ip any any`,apply:edit(i.dev.id,d=>{d.net!.acls![name].rules.push(acl.type==='standard'?{seq,action:'permit',src:'any'}:{seq,action:'permit',proto:'ip',src:'any',dst:'any'});}),cli:[{device:i.dev.id,lines:['configure terminal',`ip access-list ${acl.type} ${name}`,` ${seq} permit ${acl.type==='standard'?'any':'ip any any'}`,'end']}]}});}}}
 for(const d of board.devices){const nat=d.net?.nat;if(!nat||(!nat.overload&&!nat.static?.length))continue;const l=(c.ifs.get(d.id)??[]).filter(i=>i.ip&&i.kind!=='loop'),ins=l.some(i=>ifExtra(i).nat==='inside'),out=l.some(i=>ifExtra(i).nat==='outside');if(ins&&out)continue;
  const outIf=nat.overload?l.find(i=>i.port===nat.overload!.iface||i.name===nat.overload!.iface):undefined;
  add({id:`sec:nat-marks:${d.id}`,severity:'error',area:'security',title:`${d.name}: NAT is configured but interfaces are not marked ${!ins&&!out?'inside/outside':!ins?'inside':'outside'}`,detail:'NAT only translates packets moving from an `ip nat inside` interface to an `ip nat outside` interface.',devices:[d.id],learn:'Mark the LAN-facing interface `ip nat inside` and the Internet-facing one `ip nat outside`.',
   fix:outIf?{label:`Mark ${outIf.name} outside, the rest inside`,apply:edit(d.id,x=>{for(const i of l)if(i.port&&i.kind==='phys')ifc(x,i.port).nat=i===outIf?'outside':'inside';}),cli:[{device:d.id,lines:['configure terminal',...l.filter(i=>i.kind==='phys').flatMap(i=>[`interface ${i.name}`,` ip nat ${i===outIf?'outside':'inside'}`]),'end']}]}:undefined});}
 for(const k of c.errDisabled){const [id,p]=k.split('|'),d=dv(id);add({id:`sec:bpduguard:${k}`,severity:'warning',area:'security',title:`${d.name} ${IF(d,p)} is err-disabled by BPDU guard`,detail:'A switch is connected to a port that expects only end hosts, so BPDU guard shut it down.',devices:[id],port:{device:id,port:p},learn:'BPDU guard protects PortFast edge ports; a switch on that port is a topology change risk.',fix:{label:`Remove BPDU guard on ${IF(d,p)}`,apply:edit(id,x=>{delete ifc(x,p).bpduguard;}),cli:[{device:id,lines:['configure terminal',`interface ${IF(d,p)}`,' spanning-tree bpduguard disable','shutdown','no shutdown','end']}]}});}
 const rt=opts.rt as (NetRuntime&{portSecurity?:(b:Board,d:string)=>{port:string;errDisabled:boolean}[]})|undefined;
 if(rt?.portSecurity)for(const d of board.devices)if(d.kind==='switch')for(const r of rt.portSecurity(board,d.id))if(r.errDisabled)add({id:`sec:psecure:${d.id}:${r.port}`,severity:'warning',area:'security',title:`${d.name} ${r.port} is err-disabled by port security`,detail:'An unknown MAC exceeded the allowed maximum; the port is shut until you recover it.',devices:[d.id],learn:'Remove the cause, then `shutdown` / `no shutdown` (or errdisable recovery) to bring the port back.',fix:{label:'shutdown / no shutdown',apply:b=>b,cli:[{device:d.id,lines:['configure terminal',`interface ${r.port}`,'shutdown','no shutdown','end']}]}});
 yield 'EtherChannel';
 // ---------- EtherChannel
 for(const ch of c.channels){const d=dv(ch.dev),bad=ch.members.filter(m=>m.state==='s');if(!bad.length)continue;const peer=ch.peer??c.channels.find(o=>o!==ch&&o.dev!==ch.dev&&board.cables.some(cb=>(cb.a.device===ch.dev&&cb.b.device===o.dev)||(cb.b.device===ch.dev&&cb.a.device===o.dev)))?.dev;
  add({id:`l2:ec-suspended:${ch.dev}:${ch.id}`,severity:'warning',area:'l2',title:`${d.name} Port-channel${ch.id}: ${bad.length} member(s) suspended`,detail:'Members suspend when the two ends use incompatible modes (on vs LACP/PAgP) or differ in speed/VLAN configuration.',devices:[ch.dev,...(peer?[peer]:[])],learn:'Use LACP active on at least one side (active/active or active/passive) and identical member settings.',
   fix:{label:'Set LACP mode active on both ends',apply:(b:Board)=>{const x=clone(b);for(const id of [ch.dev,peer].filter(Boolean) as string[]){const dd=x.devices.find(y=>y.id===id)!;for(const cfg of Object.values(dd.net?.ifaces??{}))if(cfg.channelGroup)cfg.channelGroup={...cfg.channelGroup,mode:'active'};}return x;},cli:[ch.dev,peer].filter(Boolean).map(id=>({device:id!,lines:['configure terminal',...ch.members.map(m=>`interface ${IF(dv(id!),m.port)}\n channel-group ${ch.id} mode active`),'end']}))}});}
 hardening(board,add);
 yield 'STP design';
 // ---------- STP design
 stpDesign(board,c,add);
 yield 'power / PoE / racks';
 // ---------- power / PoE / racks
for(const d of board.devices){const p=poeFromPlan(c,d);if(p&&p.used>p.budget)add({id:`power:poe:${d.id}`,severity:'warning',area:'power',title:`${d.name} PoE budget exceeded (${p.used} W of ${p.budget} W)`,detail:'Some powered devices will not get power or will be denied higher PoE classes.',devices:[d.id],learn:'Sum the class power of attached APs/phones against the switch PoE budget.'});}
 const rackDevs=new Map<string,Device[]>();for(const d of board.devices)if(d.rack){const x=rackDevs.get(d.rack);if(x)x.push(d);else rackDevs.set(d.rack,[d]);}
 const byDevC=new Map<string,Board['cables']>(),byDevS=new Map<string,Board['cables']>(),devById=new Map(board.devices.map(d=>[d.id,d] as [string,Device]));
 for(const [list,m] of [[board.cables,byDevC],[board.serviceCables??[],byDevS]] as const)for(const x of list)for(const id of [x.a.device,x.b.device]){const l=m.get(id);if(l)l.push(x);else m.set(id,[x]);}
 const rackView=(r:{id:string}):Board=>{const ds=rackDevs.get(r.id)??[];const sc=new Set<Board['cables'][number]>(),cb=new Set<Board['cables'][number]>(),ids=new Set(ds.map(d=>d.id));
  for(const d of ds){for(const x of byDevS.get(d.id)??[])sc.add(x);for(const x of byDevC.get(d.id)??[])cb.add(x);}for(const x of sc){ids.add(x.a.device);ids.add(x.b.device);}
  return {...board,devices:[...ids].map(id=>devById.get(id)!).filter(Boolean),cables:[...cb],serviceCables:[...sc]};};
 const fps=revFps(board);const siteKey=(()=>{const t=JSON.stringify([board.sites??null,(board as {ambientC?:number}).ambientC??null]);let h=2166136261;for(let i=0;i<t.length;i++){h^=t.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(36)+':'+t.length+'|';})(); /* short digest: the DC model is large */
 for(const r of board.racks){try{const rv=rackView(r),rk=siteKey+(fps.rack.get(r.id)??JSON.stringify(r))+'|'+rv.devices.map(d=>fps.dev.get(d.id)??JSON.stringify(d)).join('\n')+'|'+rv.cables.map(x=>fps.cab.get(x.id)??JSON.stringify(x)).join('\n')+'|'+JSON.stringify(rv.serviceCables);let hit=rackMemo.get(rk);if(!hit){hit={pw:rackPower(rv,r.id),th:rackThermal(rv,r.id)};if(rackMemo.size>4000)rackMemo.clear();rackMemo.set(rk,hit);}const pw=hit.pw,th=hit.th;if(pw.overloaded)add({id:`power:rack:${r.id}`,severity:'error',area:'power',title:`Rack ${r.name} power overloaded`,detail:`${Math.round(pw.drawW)} W drawn on ${Math.round(pw.usableW)} W usable.`,devices:[],learn:'Keep rack draw under the usable (N+1/A-B redundant) feed capacity.'});
  pw.warnings.forEach((w,k)=>add({id:`power:rackw:${r.id}:${k}`,severity:'warning',area:'power',title:`Rack ${r.name}: ${w}`,detail:w,devices:[]}));th.warnings.forEach((w,k)=>add({id:`power:thermal:${r.id}:${k}`,severity:'warning',area:'power',title:`Rack ${r.name}: ${w}`,detail:w,devices:[]}));}catch{/* power model optional */}}
 yield 'voice VLAN';
 // ---------- voice VLAN: an IP phone on an access port with no voice VLAN while a voice VLAN exists
 for(const sw of board.devices){if(sw.kind!=='switch')continue;const voiceV=Object.entries(sw.net?.vlans??{}).find(([,nm])=>/voice|voip/i.test(nm))?.[0];if(!voiceV)continue; /* nothing to suggest without a voice VLAN */
  for(const p of ports(sw)){const pe=c.peer.get(sw.id+'|'+p);if(!pe||pe.peer.dev.kind!=='phone'||!isL2Port(sw,p))continue;const pr=portProfile(sw,p);if(pr.mode!=='access'||voiceOf(sw,p))continue;
   const vv=voiceV?Number(voiceV):undefined;if(!vv||vv===pr.vlan)continue;
   add({id:`l2:voice-vlan:${sw.id}:${p}`,severity:'warning',area:'l2',title:`${sw.name} ${IF(sw,p)}: IP phone ${pe.peer.dev.name} has no voice VLAN`,detail:`The phone sends its traffic untagged in data VLAN ${pr.vlan} instead of voice VLAN ${vv}, so voice is not separated or prioritised from PC traffic.`,devices:[sw.id,pe.peer.dev.id],port:{device:sw.id,port:p},learn:'`switchport voice vlan N` lets the phone tag voice traffic in VLAN N while the PC behind it stays untagged in the access VLAN.',
    fix:{label:`switchport voice vlan ${vv} on ${shortName(sw,p)}`,apply:edit(sw.id,d=>{ifc(d,p).voiceVlan=vv;}),cli:[{device:sw.id,lines:['configure terminal',`interface ${IF(sw,p)}`,` switchport voice vlan ${vv}`,'end']}]}});}}
 yield 'Wi-Fi';
 // ---------- Wi-Fi: failed associations and AP client load
 const assoc=wifiAssociations(board);
 for(const w of assoc){if(w.ap)continue;const want=board.devices.find(a=>a.kind==='ap'&&(a.net?.ssids??[]).some(x=>x.name===w.ssid))?.net?.ssids?.find(x=>x.name===w.ssid);const wrongKey=/pre-shared key/.test(w.reason);
  add({id:`svc:wifi-assoc:${w.client.id}`,severity:'error',area:'services',title:`${w.client.name} cannot join Wi-Fi "${w.ssid}"`,detail:w.reason.replace(/^./,ch=>ch.toUpperCase())+'.',devices:[w.client.id],learn:'A wireless client must use an SSID an AP broadcasts and, for WPA2/WPA3-Personal, the same pre-shared key.',
   ...(wrongKey&&want?.psk?{fix:{label:`Join "${w.ssid}" with its passphrase`,apply:edit(w.client.id,d=>{d.net!.wifi={...d.net!.wifi!,psk:want.psk};}),cli:[{device:w.client.id,lines:[w.client.kind==='server'||/linux|ubuntu/i.test(String(w.client.modelKey))?`nmcli dev wifi connect ${w.ssid} password ${want.psk}`:`netsh wlan connect name=${w.ssid} key=${want.psk}`]}]}}:{})});}
 for(const ap of board.devices.filter(d=>d.kind==='ap')){const n=assoc.filter(w=>w.ap?.id===ap.id).length;if(n>30)add({id:`design:ap-load:${ap.id}`,severity:'warning',area:'design',title:`${ap.name} has ${n} Wi-Fi clients`,detail:`Plan for about 25–30 active clients per AP; ${n} clients share one radio's airtime, so throughput and voice quality drop.`,devices:[ap.id],learn:'Add APs (about one per 25 clients, as the planner sizes normal density) so clients spread across radios.'});}
 yield 'speed step-down on optical links';
 // ---------- speed step-down on optical links (1G SFP in a 10/25G cage)
 for(const l of c.links){if(l.stack||l.wifi||!l.up||l.members)continue;let ra=0,rb=0;try{ra=portMaxRate(l.a.dev,l.a.port);rb=portMaxRate(l.b.dev,l.b.port);}catch{continue;}const hi=Math.max(ra,rb);
  if(l.speed<hi&&hi>=10000&&l.speed<=1000&&(l.a.port.startsWith('Fo')||l.b.port.startsWith('Fo')||/SFP/.test(physicalPortForSlot(l.a.dev,l.a.port)?.connector??'')))add({id:`phys:speed-step:${l.id}`,severity:'tip',area:'physical',title:`${l.a.dev.name}–${l.b.dev.name} runs at ${l.speed>=1000?l.speed/1000+' Gb/s':l.speed+' Mb/s'} (one end supports ${hi/1000} Gb/s)`,detail:`The ${ra<rb?l.a.dev.name:l.b.dev.name} end is a ${Math.min(ra,rb)>=1000?Math.min(ra,rb)/1000+' Gb/s':Math.min(ra,rb)+' Mb/s'} port, so the dual-rate cage on the other side drops to that speed.`,devices:[l.a.dev.id,l.b.dev.id],cable:l.cables[0],learn:'SFP+/SFP28 cages accept 1G SFP optics, but the link then runs at 1 Gb/s.'});}
 yield 'datasheet limits';
 // ---------- datasheet limits (src/net/limits.ts / src/specs)
 for(const g of c.poe){const sw=dv(g.switch),pd=dv(g.device);if(g.grant==='full'||g.cycling)continue;
  add({id:`power:poe-${g.grant}:${g.switch}:${g.port}`,severity:g.grant==='none'?'error':'tip',area:'power',title:g.grant==='none'?`${pd.name} gets no PoE on ${sw.name} ${IF(sw,g.port)}`:`${pd.name} runs in PoE reduced-power mode`,detail:g.reason.replace(/^./,ch=>ch.toUpperCase())+'.',devices:[sw.id,pd.id],port:{device:sw.id,port:g.port},learn:'Each powered device has a PoE class (802.3af 15.4 W, at 30 W, bt 60–90 W); the switch port standard and the total PoE budget (which shrinks when a PSU fails) decide whether it gets full, reduced or no power.',
   ...(/budget/.test(g.reason)?{fix:{label:`power inline priority high on ${shortName(sw,g.port)}`,apply:edit(sw.id,d=>{(ifc(d,g.port) as {poePriority?:string}).poePriority='high';}),cli:[{device:sw.id,lines:['configure terminal',`interface ${IF(sw,g.port)}`,' power inline priority high','end']}]}}:{})});}
 yield 'injected / observed failure causes';
 // ---------- injected / observed failure causes: symptoms, root cause, fix (catalogue)
 for(const f of liveFaults(board)){if(f.hidden)continue;const e=catalogEntry(f.cause),tgt=f.target.device??f.target.cable??f.target.rack??'',cb=f.target.cable?board.cables.find(k=>k.id===f.target.cable):undefined;
  const devs=[...(f.target.device?[f.target.device]:[]),...(cb?[cb.a.device,cb.b.device]:[]),...(f.target.rack?board.devices.filter(d=>d.rack===f.target.rack).map(d=>d.id):[])].filter(id=>board.devices.some(d=>d.id===id));
  add({id:`fault:${f.cause}:${tgt}`,severity:e.layer<=1||['stp-loop','dhcp-exhaustion','rogue-dhcp','asymmetric-routing','nat-exhaustion','pfc-storm','bgp-flap','ospf-mtu','mtu-blackhole'].includes(f.cause)?'error':'warning',area:e.layer===0?'power':e.layer===1?'physical':e.layer===2?'l2':e.layer===3?'l3':'services',
   title:e.title,detail:`Symptoms: ${e.symptoms.join('; ')}. Detect with: ${detectFor(board,f).commands.join(' · ')}.`,devices:devs,...(cb?{cable:cb.id}:{}),...(f.target.device&&f.target.port?{port:{device:f.target.device,port:f.target.port}}:{}),learn:e.rootCause,
   fix:(()=>{const u=e.undo?.(board,f.target); /* a typed-config fault: name the line that takes it back (B3), not the whole catalogue advice */
    return {label:u?.label??e.fix.split(/[.;]/)[0],apply:(b:Board)=>clearFault(b,f.id),...(u?.cli.length?{cli:u.cli}:{})};})()});}
 for(const x of c.phys)add({id:`phys:${x.kind}:${x.device}:${x.port??''}:${x.cable??''}`,severity:x.severity,area:x.kind==='thermal'||x.kind==='airflow'?'power':'physical',title:x.title,detail:x.detail+(x.crcPerMin?` About ${x.crcPerMin} CRC errors/min.`:''),devices:[x.device,...(x.peer?[x.peer]:[])],...(x.port?{port:{device:x.device,port:x.port}}:{}),...(x.cable?{cable:x.cable}:{}),
  learn:({fec:'Both ends of a 25G+ link must use the same forward-error-correction mode (RS-FEC is the IEEE default for 25G/100G and mandatory for 200/400G PAM4).',speed:'Optics run at one fixed rate: set the same speed on both ends or leave both on auto.',duplex:'Never hard-set speed/duplex on one end only: the auto end falls back to half duplex. Use auto on both ends (or hard-set both).',optical:'Optical budget = Tx power − Rx sensitivity; fibre, connectors, splices and bends eat it. Clean connectors and keep bend radius ≥ 10× the cable diameter.',flap:'A link with negative optical margin bounces; `errdisable detect cause link-flap` shuts it after too many flaps — replace the fibre/optic, then `shutdown`/`no shutdown`.',copper:'Twisted pair is specified to 100 m (90 m permanent link + 10 m cords).',thermal:'Keep inlet temperature inside the datasheet range; failed fans, blocked airflow or a hot aisle push devices into throttling and protective shutdown.',airflow:'All devices in a rack must breathe the same way (front-to-back or back-to-front) or one of them inhales hot-aisle exhaust.','poe-cycle':'A PD that browns out or exceeds its police limit power-cycles; shorten the run, use 23 AWG Cat6A, or raise the limit.'} as Record<string,string>)[x.kind]});
 for(const g of c.poe)if(g.cycling){const sw=dv(g.switch),pd=dv(g.device);add({id:`power:poe-cycle:${g.switch}:${g.port}`,severity:'error',area:'power',title:`${pd.name} keeps power-cycling on ${sw.name} ${IF(sw,g.port)}`,detail:g.reason.replace(/^./,ch=>ch.toUpperCase())+'.',devices:[sw.id,pd.id],port:{device:sw.id,port:g.port}});}
 for(const [id,o] of c.ribOverflow)add({id:`l3:rib-limit:${id}`,severity:'error',area:'l3',title:`${dv(id).name}: routing table full (${o.limit} routes)`,detail:`${o.dropped.length} route(s) were not installed, e.g. ${o.dropped[0].prefix}/${maskLen(o.dropped[0].mask)}. Traffic to those prefixes follows a less specific route or is dropped.`,devices:[id],learn:'Every platform has a fixed FIB size; summarise routes or use a larger router.'});
 for(const [id,vs] of c.stpOverflow)add({id:`l2:stp-instances:${id}`,severity:'warning',area:'l2',title:`${dv(id).name}: spanning-tree instance limit reached`,detail:`VLAN ${vs.join(', ')} run without spanning tree on this switch, so a loop in those VLANs would cause a broadcast storm.`,devices:[id],learn:'PVST+ runs one STP instance per VLAN; platforms cap the count. Prune VLANs from trunks or move to MST.'});
 for(const ch of c.channels){const h=ch.members.filter(m=>m.state==='H');if(h.length)add({id:`l2:lacp-standby:${ch.dev}:${ch.id}`,severity:'tip',area:'l2',title:`${dv(ch.dev).name} Port-channel${ch.id}: ${h.length} member(s) in hot-standby`,detail:'The platform bundles only its maximum number of active LACP members; the rest wait as standby links.',devices:[ch.dev],learn:'Hot-standby members take over when an active member fails.'});}
 yield 'oversubscription vs design targets';
 // ---------- oversubscription vs design targets (same accounting as the Path tool: host-facing vs upstream link speed)
 for(const s of board.devices){if(s.kind!=='switch'||providerOwned(s,board))continue;let acc=0,up=0,servers=false,fabric=false;
  for(const l of linksOf(s.id)){if(!l.up||l.stack||l.wifi)continue;const me=l.a.dev.id===s.id?l.a:l.b.dev.id===s.id?l.b:undefined;if(!me)continue;const peer=me===l.a?l.b.dev:l.a.dev,sp=l.speed;
   if(isHostDev(peer)){acc+=sp;if(peer.kind==='server')servers=true;}else{up+=sp;if(peer.kind==='switch'&&isRouterDev(peer))fabric=true;}}
  if(!acc||!up)continue;const ratio=Math.round(acc/up*10)/10,dc=servers&&fabric,target=dc?3:20;
  if(ratio>target)add({id:`design:oversub:${s.id}`,severity:'warning',area:'design',title:`${s.name} oversubscribed ${ratio}:1 (target ≤ ${target}:1)`,detail:`${Math.round(acc/1000)} Gb/s of ${dc?'server':'access'} ports share ${Math.round(up/1000)} Gb/s of uplinks. ${dc?'Data-centre leaves are normally designed at 3:1 or better (1:1 for storage/AI).':'Campus access is normally designed at 20:1 or better.'}`,devices:[s.id],learn:'Oversubscription = host-facing bandwidth ÷ uplink bandwidth. Add uplinks (or faster ones) to lower it; the Path tool shows the same ratio per hop.'});}
 yield 'single points of failure on the internet';
 // ---------- single points of failure on the internet path, when the design claims redundancy
 spofInternet(board,c,add);
 yield 'design tips';
 // ---------- design tips: single points of failure
 const sws=board.devices.filter(d=>d.kind==='switch');
 if(sws.length>=2)for(const s of sws){const up=linksOf(s.id).filter(l=>!l.stack&&(l.a.dev.id===s.id||l.b.dev.id===s.id)).filter(l=>{const o=l.a.dev.id===s.id?l.b.dev:l.a.dev;return o.kind==='switch'||o.kind==='router'||o.kind==='firewall';});
  const hostsOn=linksOf(s.id).some(l=>(l.a.dev.id===s.id&&isHostDev(l.b.dev))||(l.b.dev.id===s.id&&isHostDev(l.a.dev)));if(hostsOn&&up.reduce((n,l)=>n+(l.members?.length??1),0)===1)add({id:`design:single-uplink:${s.id}`,severity:'tip',area:'design',title:`${s.name} has a single uplink`,detail:'If that link or the upstream port fails, every host on this switch is cut off.',devices:[s.id],learn:'Dual-home access switches (two uplinks, ideally to two distribution switches, or an EtherChannel).'});}
 const l3=board.devices.filter(d=>isRouterDev(d));if(l3.length===1&&sws.length>=3)add({id:`design:single-core`,severity:'tip',area:'design',title:`${l3[0].name} is the only Layer 3 device`,detail:'All inter-VLAN routing depends on one box.',devices:[l3[0].id],learn:'Add a second core/distribution switch with an FHRP (HSRP/VRRP) for gateway redundancy.'});
 const RANK={error:2,warning:1,tip:0} as const;
 yield 'control-plane CPU saturated by a storm';
 // ---------- control-plane CPU saturated by a storm
 for(const [id,x] of c.cpu??[])if(x.pct>=70)add({id:`l2:storm-cpu:${id}`,severity:x.pct>=90?'error':'warning',area:'l2',title:`${dv(id).name} CPU at ${x.pct} %`,detail:`${x.reason}.${x.pct>=90?' OSPF hellos and BGP keepalives are being missed — adjacencies drop.':''}`,devices:[id],learn:'Storm-control caps the looping rate but does not remove the loop; CoPP protects the CPU; fix the loop (STP/BPDU guard).'});
 yield 'StackWise Virtual';
 // ---------- StackWise Virtual: dual-active / recovery mode
 {const seen=new Set<string>();for(const d of board.devices){const sv=svlState(board,d);if(!sv.peer||seen.has(d.id))continue;seen.add(sv.peer.id);
  if(sv.dualActive)add({id:`l2:svl-dual-active:${d.id}`,severity:'error',area:'l2',title:`${d.name} and ${sv.peer.name}: StackWise Virtual dual-active`,detail:sv.reason+'. Both chassis use the same identity; MEC partners suspend links and traffic blackholes.',devices:[d.id,sv.peer.id],learn:'Restore the SVL links and configure a dual-active detection link (fast-hello) so the standby goes into recovery mode instead.'});
  else if(sv.recovery||svlState(board,sv.peer).recovery){const r=sv.recovery?d:sv.peer;add({id:`l2:svl-recovery:${r.id}`,severity:'warning',area:'l2',title:`${r.name} is in StackWise Virtual recovery mode`,detail:'The SVL links are down; fast-hello detected dual-active, so this chassis shut its ports. The pair runs on one chassis until the SVL is restored (then it reloads to rejoin).',devices:[d.id,sv.peer.id]});}}}
 yield 'FHRP partitions';
 // ---------- FHRP partitions: both routers active for one virtual IP
 for(const m of fhrpVipMismatches(board))add({id:`l3:fhrp-vip:${m.group}:${m.subnet}`,severity:'error',area:'l3',title:`${m.proto==='hsrp'?'HSRP':'VRRP'} group ${m.group}: virtual IP differs between peers (${m.members.map(x=>x.vip).join(' vs ')})`,detail:`${m.members.map(x=>`${nm(x.device)} ${x.vlan!==undefined?`VLAN ${x.vlan} gateway`:x.iface} ${x.vip}`).join(', ')}: only the active router's address is answered, so hosts using the other one lose their gateway on failover.`,devices:m.members.map(x=>x.device),learn:'Every router in an HSRP/VRRP group must be configured with the same virtual IP — the one the hosts use as their default gateway.'});
 for(const f of fhrpSplits(board))add({id:`l3:fhrp-split:${f.group}:${f.vip}`,severity:'error',area:'l3',title:`Group ${f.group} (${f.vip}): two active gateways`,detail:`${f.devices.map(nm).join(' and ')} do not hear each other's hellos: ${f.why}. Each elects itself active, so ARP for ${f.vip} flips between them.`,devices:f.devices,learn:'HSRP/VRRP peers must agree on version, authentication and (VRRP) advertisement interval; timers are learned from the active router in HSRP.'});
 yield 'HA clusters';
 // ---------- HA clusters: split brain, missing peer, standby not ready
 for(const [id,r] of haRoles(board,(d,p)=>!!c.peer.get(d.id+'|'+p)?.link.up)){const d=dv(id);
  if(r.split)add({id:`ha:split:${r.group}`,severity:'error',area:'services',title:`HA cluster ${r.group}: split brain — both units are active`,detail:`${r.reason}. Both answer for the same addresses, so ARP flips between them and sessions break.`,devices:[id,...(r.peer?[r.peer]:[])],learn:'HA peers exchange heartbeats on dedicated links (FortiGate HA heartbeat, PAN-OS HA1/HA2, UniFi Shadow Mode link); with matching group/password they elect one active unit.'});
  else if(r.role==='standalone')add({id:`ha:alone:${id}`,severity:'warning',area:'services',title:`${d.name}: HA configured but no peer`,detail:r.reason,devices:[id],learn:'Both units need the same group id, mode and password.'});}
 yield 'site-to-site VPN';
 // ---------- site-to-site VPN: tunnels that cannot come up (configuration and underlay route)
 for(const d of board.devices){
  for(const t of ipsecOf(d)){if(t.shutdown)continue;const m=tunnelCfgMatch(board,d,t);const why=m.reason??(lookupRoute(c,d,t.peer)?undefined:`no route to the peer ${t.peer}`);
   if(why)add({id:`vpn:down:${d.id}:${t.name}`,severity:'error',area:'l3',title:`${d.name}: ${t.encap==='gre'?'GRE':'IPsec'} tunnel ${t.name} to ${t.peer} is down`,detail:`${why}. Traffic for ${t.remoteNets.map(n=>`${n.prefix}/${maskLen(n.mask)}`).join(', ')||'the tunnel'} is dropped rather than sent in clear text.`,devices:[d.id,...(m.peerDev?[m.peerDev.id]:[])],learn:t.encap==='gre'?'A point-to-point GRE tunnel needs an active tunnel source interface and an underlay route to the peer tunnel destination.':'IKE phase 1 (IKE SA) needs the same version, proposal (encryption/hash/DH) and pre-shared key on both peers; phase 2 (ESP) needs matching transforms, PFS group and mirrored traffic selectors.'});}
  for(const w of wgOf(d))for(const pe of w.peers){const m=wgMatch(board,d,w,pe);if(m.reason)add({id:`vpn:wg:${d.id}:${w.iface}:${pe.publicKey.slice(0,12)}`,severity:'error',area:'l3',title:`${d.name}: WireGuard peer ${pe.name??pe.publicKey.slice(0,8)+'…'} on ${w.iface} has no handshake`,detail:m.reason,devices:[d.id,...(m.peerDev?[m.peerDev.id]:[])],learn:'Each WireGuard peer lists the other\'s public key; at least one side needs the other\'s endpoint (IP:port), and allowed-ips decide which inner sources are accepted and which destinations are routed into the tunnel.'});}}
 yield 'IPv6';
 // ---------- IPv6: duplicate addresses (DAD), OSPFv3 / EIGRPv6 without a router-id, routing configured without ipv6 unicast-routing
 if(v6Configured(board)){const p6=v6Of(c).problems;for(const [k,x] of p6.entries()){const dv=board.devices.find(d=>d.id===x.dev);if(!dv)continue;const dup=/DUPLICATE/.test(x.msg);
   add({id:`l3:ipv6:${x.dev}:${k}`,severity:dup||/not forward/.test(x.msg)?'error':'warning',area:'l3',title:`${dv.name}: ${dup?'duplicate IPv6 address (DAD failed)':/router-id/.test(x.msg)?'IPv6 routing process has no router-id':/unicast-routing/.test(x.msg)?'IPv6 routing configured but ipv6 unicast-routing is off':'IPv6 configuration problem'}`,detail:x.msg,devices:[dv.id],
    learn:dup?'Duplicate Address Detection: before using an address the interface sends a neighbor solicitation for it; an answer means another node owns it, so the address stays unused.':/router-id/.test(x.msg)?'OSPFv3 and EIGRPv6 identify routers by a 32-bit router ID taken from an IPv4 address; an IPv6-only router needs `router-id A.B.C.D` (or `eigrp router-id`).':'Without `ipv6 unicast-routing` a Cisco router neither forwards IPv6 packets nor sends router advertisements, so hosts get no SLAAC prefix or default gateway.'});}}
 yield 'mystery faults';
 // ---------- mystery faults (Failure lab): symptoms + detection only; findings that would name the cause are withheld
 for(const f of liveFaults(board).filter(x=>x.hidden)){const cb=f.target.cable?board.cables.find(k=>k.id===f.target.cable):undefined;
  const ids=new Set([...(f.target.device?[f.target.device]:[]),...(cb?[cb.a.device,cb.b.device]:[]),...(f.target.rack?board.devices.filter(d=>d.rack===f.target.rack).map(d=>d.id):[])]);
  for(const [k,x] of F)if(/^(phys:|l3:dup-ip|design:stp-root|power:|l2:stp-off-loop|l3:static-nh|l3:rib-limit|design:spof|design:oversub)/.test(k)&&(x.devices.some(d=>ids.has(d))||(cb&&x.cable===cb.id)))F.delete(k);
  const e=catalogEntry(f.cause),checks=symptomChecks(board,f);
  add({id:`symptom:${f.id}`,severity:'error', /* a real fault is hurting service — never only a warning */area:e.layer===0?'power':e.layer===1?'physical':e.layer===2?'l2':e.layer===3?'l3':'services',title:symptomOf(board,f),
   detail:`Start with: ${checks.join(' · ')}.`,devices:[...ids].filter(id=>board.devices.some(d=>d.id===id)),...(cb?{cable:cb.id}:{}),
   learn:'Mystery fault: gather evidence with the detection commands (counters, logs, neighbour and routing tables), form a hypothesis, then reveal the fault to check it.'});}
 {const gw=hiddenGiveaway(board);if(gw)for(const [k,x] of F)if(!k.startsWith('symptom:')&&(gw.test(x.title)||gw.test(x.detail??'')||gw.test(x.learn??'')))F.delete(k);} /* nothing that names a hidden cause */
 const findings=[...F.values()].sort((x,y)=>RANK[y.severity]-RANK[x.severity]||x.id.localeCompare(y.id));
 const hiddenN=liveFaults(board).filter(f=>f.hidden).length;
 // an active (hidden) fault is service impact: 10 points on top of its error, and the score never reads as healthy (< 85)
 const score0=Math.max(0,100-findings.reduce((s,f)=>s+W[f.severity],0)-10*hiddenN),score=hiddenN?Math.min(score0,80):score0;
 const n=(sev:Finding['severity'])=>findings.filter(f=>f.severity===sev).length;
 const summary=findings.length?`${n('error')} error${n('error')===1?'':'s'}, ${n('warning')} warning${n('warning')===1?'':'s'}, ${n('tip')} tip${n('tip')===1?'':'s'} — start with: ${findings[0].title}`:'No problems found — the network looks healthy.';
 return {findings,score,summary};
}

type Add=(f:Finding)=>void;
/** Device hardening checks (IOS-style): VTY login/transport, enable secret, HTTP server, SNMP communities, password encryption, default hostname, SSH v1. */
function hardening(board:Board,add:Add){
 board.devices.forEach((d,idx)=>{if(d.kind!=='switch'&&d.kind!=='router'&&d.kind!=='firewall')return;if(providerOwned(d,board))return; /* the provider configures its own gear */const n=d.net??({} as NetConfig);
  // every platform gets the credential step of its own management model; only IOS gets the IOS line/enable hardening below
  {const f=flavorOf(d) as string,mg=mgmtOf(d);if(f!=='ios'){
   const done=!!(n.enableSecret||(n.users??[]).length||(n as {adminPasswordSet?:boolean}).adminPasswordSet);
   if(mg&&!done)add({id:`sec:admin-password:${d.id}`,severity:'tip',area:'security',title:`${d.name}: ${mg.cred.title}`,detail:mg.cred.detail,devices:[d.id],learn:`Credentials for this platform are set in ${mg.tool}.`,
    fix:{label:mg.cred.label,apply:edit(d.id,x=>{netOf_(x).enableSecret='Ch@ngeMe-Lab1';}),...(mg.cred.lines?{cli:[{device:d.id,lines:mg.cred.lines}]}:{})}});
   if(mg?.hostname&&/^(switch|router)$/i.test(d.name.trim())){const nn=`${d.kind==='router'?'R':'SW'}${idx+1}`;add({id:`design:hostname:${d.id}`,severity:'tip',area:'design',title:`${d.name} still has the default hostname`,detail:'Default names make logs, LLDP neighbours and SSH prompts ambiguous.',devices:[d.id],learn:'Give every device a unique, meaningful hostname.',fix:{label:`Rename to ${nn}`,apply:edit(d.id,x=>{x.name=nn;}),cli:[{device:d.id,lines:mg.hostname(nn)}]}});}
   for(const cm of n.services?.snmp?.communities??[]){if(!['public','private'].includes(cm.name.toLowerCase()))continue;const lines=f==='nxos'||f==='eos'?['configure terminal',`no snmp-server community ${cm.name}`,'end']:f==='junos'?['configure',`delete snmp community ${cm.name}`,'commit']:undefined;
    add({id:`sec:snmp-community:${d.id}:${cm.name}`,severity:cm.mode==='rw'?'warning':'tip',area:'security',title:`${d.name}: SNMP community "${cm.name}" (${cm.mode.toUpperCase()}) is a well-known default`,detail:'Well-known community strings are tried first by scanners; use SNMPv3 or a long random community.',devices:[d.id],learn:'Prefer SNMPv3 (authPriv).',fix:{label:`Remove SNMP community ${cm.name}`,apply:edit(d.id,x=>{const sn=netOf_(x).services!.snmp!;sn.communities=(sn.communities??[]).filter(y=>y.name!==cm.name);}),...(lines?{cli:[{device:d.id,lines}]}:{})}});}
   return;}}
  const lv=n.lines?.vty,vtyT:string[]=n.vty?.transport??(lv?.transport?String(lv.transport).split(/\s+/):[]),login=n.vty?.login??(lv?(lv.login===false?'none':lv.login?'line':undefined):undefined);
  const sshPrep=['configure terminal',...(n.domain?[]:['ip domain-name lab.local']),...((n.rsaKeyBits??0)>=768?[]:['crypto key generate rsa modulus 2048']),...((n.users??[]).length?[]:['username admin privilege 15 secret <choose-a-secret>'])];
  const toSsh=edit(d.id,x=>{const m=netOf_(x);m.domain??='lab.local';if((m.rsaKeyBits??0)<768)m.rsaKeyBits=2048;if(!(m.users??[]).length)m.users=[{name:'admin',privilege:15,secret:'Ch@ngeMe-Lab1'}];m.vty={...(m.vty??{transport:['ssh'],login:'local'}),transport:['ssh'],login:'local'};if(m.lines?.vty)m.lines={...m.lines,vty:{...m.lines.vty,transport:'ssh',login:true}};});
  const sshCli=[{device:d.id,lines:[...sshPrep,'line vty 0 4',' transport input ssh',' login local','end']}];
  if(login==='none')add({id:`sec:vty-nologin:${d.id}`,severity:'error',area:'security',title:`${d.name}: VTY lines accept remote logins with no authentication`,detail:'`no login` on the VTY lines lets anyone who can reach the device open a CLI session.',devices:[d.id],learn:'Always authenticate remote access — `login local` with usernames, over SSH.',fix:{label:'Require local login over SSH',apply:toSsh,cli:sshCli}});
  if(vtyT.some(t=>t==='telnet'||t==='all'))add({id:`sec:vty-telnet:${d.id}`,severity:'warning',area:'security',title:`${d.name}: Telnet allowed on the VTY lines`,detail:'Telnet sends usernames and passwords in clear text — anyone capturing traffic on the path can read them.',devices:[d.id],learn:'Use `transport input ssh` so management sessions are encrypted.',fix:{label:'transport input ssh (with domain, RSA key and a local user)',apply:toSsh,cli:sshCli}});
  if(!n.enableSecret)add({id:`sec:enable-secret:${d.id}`,severity:n.enablePassword?'warning':'tip',area:'security',title:n.enablePassword?`${d.name}: enable password is stored weakly (no enable secret)`:`${d.name}: no enable secret configured`,detail:n.enablePassword?'`enable password` is stored in clear text or reversible type 7; use a hashed `enable secret`.':'Anyone with user-mode access can enter privileged mode without a password.',devices:[d.id],learn:'`enable secret` stores a strong hash and overrides `enable password`.',
   fix:{label:'Set enable secret (Ch@ngeMe-Lab1)',apply:edit(d.id,x=>{const m=netOf_(x);m.enableSecret='Ch@ngeMe-Lab1';delete m.enablePassword;}),cli:[{device:d.id,lines:['configure terminal','enable secret <choose-a-secret>',...(n.enablePassword?['no enable password']:[]),'end']}]}});
  if(n.services?.http?.enabled)add({id:`sec:http-server:${d.id}`,severity:'tip',area:'security',title:`${d.name}: HTTP server enabled on network gear`,detail:'The built-in web server adds attack surface; most networks manage devices over SSH only.',devices:[d.id],learn:'Disable `ip http server` (and `ip http secure-server` if unused).',fix:{label:'no ip http server',apply:edit(d.id,x=>{netOf_(x).services!.http!.enabled=false;}),cli:[{device:d.id,lines:['configure terminal','no ip http server','no ip http secure-server','end']}]}});
  for(const cm of n.services?.snmp?.communities??[]){const weak=['public','private'].includes(cm.name.toLowerCase());if(!weak&&cm.mode!=='rw')continue;if(!weak)continue;
   add({id:`sec:snmp-community:${d.id}:${cm.name}`,severity:cm.mode==='rw'?'warning':'tip',area:'security',title:`${d.name}: SNMP community "${cm.name}" (${cm.mode.toUpperCase()}) is a well-known default`,detail:cm.mode==='rw'?'A read-write community lets anyone who guesses it change the configuration; "public"/"private" are the first guesses.':'Default read-only communities leak the configuration and inventory to anyone on the network.',devices:[d.id],learn:'Use a long, unique community (or SNMPv3) and restrict it with an ACL; avoid RW.',
    fix:{label:`no snmp-server community ${cm.name}`,apply:edit(d.id,x=>{const s=netOf_(x).services!.snmp!;s.communities=(s.communities??[]).filter(y=>y.name!==cm.name);}),cli:[{device:d.id,lines:['configure terminal',`no snmp-server community ${cm.name}`,'end']}]}});}
  if(!n.servicePwEnc&&(n.enablePassword||lv?.password||n.lines?.con?.password))add({id:`sec:pw-encryption:${d.id}`,severity:'tip',area:'security',title:`${d.name}: passwords shown in clear text in the configuration`,detail:'Line and enable passwords appear in plain text in `show running-config`.',devices:[d.id],learn:'`service password-encryption` obscures them (type 7) — weak, but stops shoulder-surfing.',fix:{label:'service password-encryption',apply:edit(d.id,x=>{netOf_(x).servicePwEnc=true;}),cli:[{device:d.id,lines:['configure terminal','service password-encryption','end']}]}});
  if(/^(switch|router)$/i.test(d.name.trim())){const nn=`${d.kind==='router'?'R':'SW'}${idx+1}`;add({id:`design:hostname:${d.id}`,severity:'tip',area:'design',title:`${d.name} still has the default hostname`,detail:'Default names make logs, CDP/LLDP neighbours and SSH prompts ambiguous.',devices:[d.id],learn:'Give every device a unique, meaningful hostname.',fix:{label:`hostname ${nn}`,apply:edit(d.id,x=>{x.name=nn;}),cli:[{device:d.id,lines:['configure terminal',`hostname ${nn}`,'end']}]}});}
  if(n.services?.ssh?.version===1)add({id:`sec:ssh-v1:${d.id}`,severity:'warning',area:'security',title:`${d.name}: SSH version 1 enabled`,detail:'SSHv1 has known cryptographic weaknesses and is deprecated.',devices:[d.id],learn:'Use `ip ssh version 2`.',fix:{label:'ip ssh version 2',apply:edit(d.id,x=>{netOf_(x).services!.ssh!.version=2;}),cli:[{device:d.id,lines:['configure terminal','ip ssh version 2','end']}]}});
 });
}

function physical(board:Board,c:Ctx,add:Add,IF:(d:Device,p:string)=>string){
 // dirty fibre connectors (failed / skipped end-face inspection)
 for(const d of board.devices){const dirt=(d as {hw?:{dirty?:Record<string,boolean>}}).hw?.dirty;if(!dirt)continue;for(const p of Object.keys(dirt)){if(!dirt[p])continue;const cb=board.cables.find(x=>(x.a.device===d.id&&x.a.port===p)||(x.b.device===d.id&&x.b.port===p));if(!cb)continue;
  const ld=linkDetail(board,cb);const sev=!ld.up?'error':/margin|flap|CRC/i.test(ld.reason)?'warning':'tip';
  add({id:`phys:dirty:${d.id}:${p}`,severity:sev,area:'physical',title:`Dirty connector on ${d.name} ${IF(d,p)} — inspect & clean`,detail:`The connector end face fails IEC 61300-3-35 inspection (contamination adds about 0.75 dB per mated pair).${!ld.up?` The link is down: ${ld.reason}`:sev==='warning'?' The extra loss eats the optical margin: expect input CRC errors.':' The link still has margin, but contamination gets worse each time it is re-mated.'}`,devices:[d.id],
   learn:'Inspect every fibre end face with a scope before mating; clean with a one-click cleaner or lint-free wipe and re-inspect (IEC 61300-3-35 pass/fail zones).',
   fix:{label:`Inspect & clean ${d.name} ${IF(d,p)}`,apply:edit(d.id,x=>{const h=(x as {hw?:{dirty?:Record<string,boolean>}}).hw;if(h?.dirty){delete h.dirty[p];if(!Object.keys(h.dirty).length)delete h.dirty;}})}});}}
 for(const cb of board.cables){const det=linkDetail(board,cb);if(det.up)continue;const a=at(board,cb.a.device),z=at(board,cb.b.device);if(!a||!z)continue;
  const ends=[[a,cb.a.port],[z,cb.b.port]] as [Device,string][];const devs=[a.id,z.id];
  const adm=ends.find(([d,p])=>d.disabled.includes(p)),off=ends.find(([d])=>!d.power),psu=ends.find(([d])=>d.power&&!deviceOnline(d));
  let fix:Finding['fix'],title:string,learn:string;
  if(off){title=`${off[0].name} is powered off`;learn='A powered-off device has no carrier on any port.';fix={label:`Power on ${off[0].name}`,apply:edit(off[0].id,d=>{d.power=true;})};}
  else if(psu){title=`${psu[0].name} has no seated power supply`;learn='At least one PSU must be seated for the chassis to run.';fix={label:`Seat PSU 1 in ${psu[0].name}`,apply:edit(psu[0].id,d=>{d.psus=[true,d.psus?.[1]??false];})};}
  else if(adm){const [d,p]=adm;title=`${d.name} ${IF(d,p)} is administratively down`;learn='`shutdown` disables a port; `no shutdown` re-enables it.';fix={label:`no shutdown ${IF(d,p)}`,apply:edit(d.id,x=>{x.disabled=x.disabled.filter(q=>q!==p);}),cli:[{device:d.id,lines:['configure terminal',`interface ${IF(d,p)}`,' no shutdown','end']}]};}
  else{title=`Link ${a.name} ${IF(a,cb.a.port)} – ${z.name} ${IF(z,cb.b.port)} has no carrier`;learn='Both ends need matching media: the right cable family and compatible optics (SR↔OM4, LR↔OS2, DAC both ends).';
   const need=cb.type==='om4-lc-lc'?'SR':cb.type==='os2-lc-lc'?'LR':undefined;
   if(need&&/optic|Optical|empty SFP|No transceiver/i.test(det.reason)){const apply=(b:Board)=>{const x=clone(b);for(const e of [cb.a,cb.b]){const d=x.devices.find(y=>y.id===e.device);if(d&&d.kind!=='patch')d.optics={...d.optics,[e.port]:need as 'SR'};}return x;};
    const t=apply(board);if(linkDetail(t,t.cables.find(x=>x.id===cb.id)!).up)fix={label:`Seat ${need} optics at both ends (${cb.type==='om4-lc-lc'?'OM4 multimode':'OS2 single-mode'} cable)`,apply};}
   let types:CableType[]=[];try{types=cableTypesForPair({...board,cables:board.cables.filter(x=>x.id!==cb.id)},cb.a as Endpoint,cb.b as Endpoint);}catch{types=[];}
   if(!fix)for(const t of types){const base={...board,cables:board.cables.filter(x=>x.id!==cb.id)};let r;try{r=plugCable(base,cb.a,cb.b,t);}catch{continue;}if(!r.board)continue;const nc=r.board.cables.find(x=>!board.cables.some(y=>y.id===x.id));if(!nc)continue;const fixed={...r.board,cables:r.board.cables.map(x=>x===nc?{...nc,id:cb.id}:x)};
    if(linkDetail(fixed,fixed.cables.find(x=>x.id===cb.id)!).up){const seated=r.seated;fix={label:`Use ${t}${seated.length?` and seat ${seated.join(', ')}`:''}`,apply:(b:Board)=>{const bb={...clone(b),cables:b.cables.filter(x=>x.id!==cb.id)};const rr=plugCable(bb,cb.a,cb.b,t);if(!rr.board)return b;const n2=rr.board.cables.find(x=>!bb.cables.some(y=>y.id===x.id));return {...rr.board,cables:rr.board.cables.map(x=>x===n2?{...n2!,id:cb.id}:x)};}};break;}}}
  const own=adm??off??psu,ownPort=own?{device:own[0].id,port:own[0].id===a.id?cb.a.port:cb.b.port}:{device:a.id,port:cb.a.port};
  add({id:`phys:down:${cb.id}`,severity:'error',area:'physical',title,detail:det.reason,devices:own?[own[0].id,...devs.filter(x=>x!==own[0].id)]:devs,cable:cb.id,port:ownPort,learn,fix});}
 for(const l of c.links){if(l.stack||!l.up)continue;const ca=l.a.dev.net?.ifaces?.[l.a.port],cz=l.b.dev.net?.ifaces?.[l.b.port];
  const sp=(x?:IfaceCfg)=>x?.speed&&x.speed!=='auto'?x.speed:undefined,du=(x?:IfaceCfg)=>x?.duplex&&x.duplex!=='auto'?x.duplex:undefined;
  const mis=(sp(ca)&&sp(cz)&&sp(ca)!==sp(cz))||(du(ca)&&du(cz)&&du(ca)!==du(cz))||(!!du(ca)!==!!du(cz)&&(du(ca)==='half'||du(cz)==='half'));
  if(mis)add({id:`phys:speed-duplex:${l.id}`,severity:'warning',area:'physical',title:`Speed/duplex mismatch ${l.a.dev.name} – ${l.b.dev.name}`,detail:`${IF(l.a.dev,l.a.port)} is ${sp(ca)??'auto'}/${du(ca)??'auto'}, ${IF(l.b.dev,l.b.port)} is ${sp(cz)??'auto'}/${du(cz)??'auto'}. Expect late collisions, CRC errors and very slow throughput.`,devices:[l.a.dev.id,l.b.dev.id],cable:l.cables[0],learn:'Leave both ends on auto-negotiation, or hard-set both ends identically.',
   fix:{label:'Set both ends to auto',apply:(b:Board)=>{const x=clone(b);for(const e of [l.a,l.b]){const d=x.devices.find(y=>y.id===e.dev.id)!;const f=ifc(d,e.port);delete f.speed;delete f.duplex;}return x;},cli:[l.a,l.b].map(e=>({device:e.dev.id,lines:['configure terminal',`interface ${IF(e.dev,e.port)}`,' speed auto',' duplex auto','end']}))}});}
}

function l2checks(board:Board,c:Ctx,add:Add,IF:(d:Device,p:string)=>string,hosts:Device[]){
 // VLAN database
 for(const d of board.devices){if(d.kind!=='switch')continue;
  for(const p of ports(d)){if(!isL2Port(d,p)||!c.peer.has(d.id+'|'+p))continue;const pr=portProfile(d,p);if(pr.mode!=='access'||vlanInDb(d,pr.vlan))continue;
   const del=(d.net as {vlansRemoved?:number[]}|undefined)?.vlansRemoved?.includes(pr.vlan),client=d.net?.vtp?.mode==='client';
   add({id:`l2:vlan-db:${d.id}:${pr.vlan}`,severity:'error',area:'l2',title:`${d.name}: ${IF(d,p)} is inactive — VLAN ${pr.vlan} is not in the VLAN database`,detail:del?`VLAN ${pr.vlan} was deleted (no vlan ${pr.vlan}) while ports still use it; they stop forwarding until it is recreated.`:client?`${d.name} is a VTP client: it cannot create VLAN ${pr.vlan}, and the server's database does not have it.`:'The access VLAN does not exist on this switch.',devices:[d.id],port:{device:d.id,port:p},learn:'Create the VLAN (`vlan N` / `name …`) — or, on a VTP client, create it on the VTP server.',
    ...(client?{}:{fix:{label:`Create VLAN ${pr.vlan}`,apply:edit(d.id,x=>{x.net!.vlans={...x.net!.vlans,[String(pr.vlan)]:`VLAN${String(pr.vlan).padStart(4,'0')}`};const r=(x.net as {vlansRemoved?:number[]}).vlansRemoved;if(r)(x.net as {vlansRemoved?:number[]}).vlansRemoved=r.filter(v=>v!==pr.vlan);}),cli:[{device:d.id,lines:['configure terminal',`vlan ${pr.vlan}`,` name VLAN${String(pr.vlan).padStart(4,'0')}`,'end']}]}})});}}
 // switch-to-switch link mode / native mismatches
 for(const l of c.links){if(l.stack||!l.up)continue;const [x,y]=[l.a,l.b];if(x.dev.kind!=='switch'||y.dev.kind!=='switch'||!isL2Port(x.dev,x.port)||!isL2Port(y.dev,y.port))continue;
  const px=portProfile(x.dev,x.port),py=portProfile(y.dev,y.port);
  if(px.mode!==py.mode){const [acc,tr]=px.mode==='access'?[x,y]:[y,x];const trp=portProfile(tr.dev,tr.port) as {mode:'trunk';allowed:number[]};
   add({id:`l2:mode:${l.id}`,severity:'warning',area:'l2',title:`Trunk/access mismatch ${x.dev.name} – ${y.dev.name}`,detail:`${acc.dev.name} ${IF(acc.dev,acc.port)} is an access port but ${tr.dev.name} ${IF(tr.dev,tr.port)} is a trunk; only the native VLAN crosses and STP may block it.`,devices:[x.dev.id,y.dev.id],cable:l.cables[0],learn:'Switch-to-switch links that carry several VLANs must be trunks on both ends.',
    fix:{label:`Make ${acc.dev.name} ${IF(acc.dev,acc.port)} a trunk (${trp.allowed.join(',')})`,apply:edit(acc.dev.id,d=>{d.portProfiles={...d.portProfiles,[acc.port]:{mode:'trunk',allowed:[...trp.allowed]}};}),cli:[{device:acc.dev.id,lines:['configure terminal',`interface ${IF(acc.dev,acc.port)}`,' switchport mode trunk',` switchport trunk allowed vlan ${trp.allowed.join(',')}`,'end']}]}});}
  else if(px.mode==='trunk'&&nativeOf(x.dev,x.port)!==nativeOf(y.dev,y.port)){const nv=nativeOf(x.dev,x.port);
   add({id:`l2:native:${l.id}`,severity:'warning',area:'l2',title:`Native VLAN mismatch ${x.dev.name} (${nv}) – ${y.dev.name} (${nativeOf(y.dev,y.port)})`,detail:'Untagged frames land in different VLANs on each side; PVST+ blocks the port for those VLANs (PVID inconsistent) and CDP logs NATIVE_VLAN_MISMATCH.',devices:[x.dev.id,y.dev.id],cable:l.cables[0],learn:'Both ends of a trunk must use the same native (untagged) VLAN.',
    fix:{label:`Set ${y.dev.name} native VLAN ${nv}`,apply:edit(y.dev.id,d=>{if(nv===1)delete ifc(d,y.port).nativeVlan;else ifc(d,y.port).nativeVlan=nv;}),cli:[{device:y.dev.id,lines:['configure terminal',`interface ${IF(y.dev,y.port)}`,` switchport trunk native vlan ${nv}`,'end']}]}});}}
 // trunk allowed lists on the path between same-VLAN hosts
 const edge=(h:Device)=>{const nic=c.ifs.get(h.id)?.[0];const pe=nic?.port?c.peer.get(h.id+'|'+nic.port):undefined;if(!pe||pe.peer.dev.kind!=='switch'||!isL2Port(pe.peer.dev,pe.peer.port))return;const pr=portProfile(pe.peer.dev,pe.peer.port);return pr.mode==='access'&&nic?{sw:pe.peer.dev,vlan:pr.vlan,nic}:undefined;};
 const groups=new Map<string,{h:Device;e:NonNullable<ReturnType<typeof edge>>}[]>();
 for(const h of hosts){const a=hostAddressOf(h),e=edge(h);if(!a.ip||!a.mask||!e?.nic.up)continue;const k=netOf(a.ip,a.mask)+'/'+a.mask+'|'+e.vlan;groups.set(k,[...(groups.get(k)??[]),{h,e}]);}
 const swLinks=c.links.filter(l=>!l.stack&&l.up&&l.a.dev.kind==='switch'&&l.b.dev.kind==='switch'&&isL2Port(l.a.dev,l.a.port)&&isL2Port(l.b.dev,l.b.port));
 for(const g of groups.values()){if(g.length<2)continue;const first=g[0],v=first.e.vlan;
  const heard=new Set(deliver(c,null,null,first.e.nic,{src:first.e.nic.mac,dst:BCAST,kind:'ARP',summary:'',l3:[]}).map(i=>i.key));
  for(const o of g.slice(1)){if(heard.has(o.e.nic.key)||o.e.sw.id===first.e.sw.id)continue;
   // BFS over switch links ignoring VLANs, then report trunks on that path missing VLAN v
   const prev=new Map<string,Link>(),q=[first.e.sw.id],seen=new Set(q);while(q.length){const u=q.shift()!;for(const l of swLinks){const w=l.a.dev.id===u?l.b.dev.id:l.b.dev.id===u?l.a.dev.id:undefined;if(w&&!seen.has(w)){seen.add(w);prev.set(w,l);q.push(w);}}}
   let cur=o.e.sw.id;while(prev.has(cur)){const l=prev.get(cur)!;for(const e of [l.a,l.b]){const pr=portProfile(e.dev,e.port);if(pr.mode==='trunk'&&!pr.allowed.includes(v)){
     add({id:`l2:trunk-allowed:${e.dev.id}:${e.port}:${v}`,severity:'error',area:'l2',title:`${e.dev.name} ${IF(e.dev,e.port)} trunk does not allow VLAN ${v}`,detail:`${first.h.name} and ${o.h.name} are both in VLAN ${v}, but this trunk on the path between them drops VLAN ${v} frames.`,devices:[e.dev.id,first.h.id,o.h.id],port:{device:e.dev.id,port:e.port},cable:l.cables[0],learn:'A trunk only carries the VLANs in its allowed list; add the VLAN on both ends.',
      fix:{label:`Allow VLAN ${v} on ${e.dev.name} ${IF(e.dev,e.port)}`,apply:edit(e.dev.id,d=>{const p=d.portProfiles![e.port] as {mode:'trunk';allowed:number[]};d.portProfiles![e.port]={mode:'trunk',allowed:[...new Set([...p.allowed,v])].sort((a,b)=>a-b)};}),cli:[{device:e.dev.id,lines:['configure terminal',`interface ${IF(e.dev,e.port)}`,` switchport trunk allowed vlan add ${v}`,'end']}]}});}}
    cur=(l.a.dev.id===cur?l.b:l.a).dev.id;}}}
}

/* Return-route findings per site, cached by the site's own content: an edit elsewhere in a multi-site world does not re-trace this site. */
type RR={rtr:string;net:string;mask:string;nh:string;host:string};
const rrCache=new Map<string,RR[]>();
/** rack power/thermal per rack, keyed by that rack's own devices, cables and power cords (an edit elsewhere reuses it) */
const rackMemo=new Map<string,{pw:ReturnType<typeof rackPower>;th:ReturnType<typeof rackThermal>}>();
function returnRoutes(board:Board,c:Ctx,add:Add,hosts:Device[]){
 // group by address domain (replies never cross a NAT edge); the cache key covers every site the domain's hosts live in
 const dom=(h:Device)=>{const nic=c.ifs.get(h.id)?.[0];return nic?domainOf(c,nic):'';};
 const byDom=new Map<string,Device[]>();for(const h of hosts){const k=dom(h);byDom.set(k,[...(byDom.get(k)??[]),h]);}
 const keyMemo=new Map<string,string>();
 for(const [site,hs0] of byDom){
  // a domain needs hosts in at least two subnets for a return-route problem to exist: skip the rest before any hashing
  {const nets=new Set<string>();for(const h of hs0){const a=hostAddressOf(h);if(a.ip&&a.mask&&a.gateway)nets.add(netOf(a.ip,a.mask));if(nets.size>1)break;}if(nets.size<2)continue;}
  const sites=new Set(hs0.map(h=>h.site??''));const sk=[...sites].sort().join('|');let base=keyMemo.get(sk);
  if(base===undefined&&!c.l3sig){const ids=new Set(board.devices.filter(d=>sites.has(d.site??'')||!d.site).map(d=>d.id));base=topoKey({...board,devices:board.devices.filter(d=>ids.has(d.id)),cables:board.cables.filter(x=>ids.has(x.a.device)||ids.has(x.b.device))})+JSON.stringify((board as {netFaults?:unknown}).netFaults??null); /* map positions never change routing */keyMemo.set(sk,base);}
  // incremental: return routes are decided by routing (router configs / interfaces / L2 adjacency = c.l3sig) plus where the representative hosts sit
  let key=JSON.stringify([site,[...sites]])+base;
  if(c.l3sig){const rep=new Map<string,Device>();for(const h of hs0){const a=hostAddressOf(h);if(!a.ip||!a.mask||!a.gateway)continue;const nic=c.ifs.get(h.id)?.[0];const k=(nic?domainOf(c,nic):'')+'|'+netOf(a.ip,a.mask);if(!rep.has(k))rep.set(k,h);}
   key='L3|'+c.l3sig+'|'+[...rep.values()].slice(0,24).map(h=>{const a=hostAddressOf(h),nic=c.ifs.get(h.id)?.[0];return `${h.id}|${h.name}|${a.ip}|${a.mask}|${a.gateway}|${nic?broadcastFrom(c,nic).map(i=>i.key).sort().join(','):''}`;}).join(';')+JSON.stringify((board as {netFaults?:unknown}).netFaults??null);}
  let found=rrCache.get(key);if(!found){found=returnRoutesRaw(board,c,hs0);rrCache.set(key,found);if(rrCache.size>64)rrCache.delete(rrCache.keys().next().value!);}
  for(const f of found){const rtr=at(board,f.rtr);if(!rtr)continue;const ml=maskLen(f.mask);
   add({id:`l3:return-route:${rtr.id}:${f.net}`,severity:'error',area:'l3',title:`${rtr.name} has no route back to ${f.net}/${ml}`,detail:`Traffic from ${f.host} reaches its destination, but replies die at ${rtr.name}: it has no route to ${f.host}'s subnet. Pings time out even though the forward path works.`,devices:[rtr.id,...(board.devices.filter(d=>d.name===f.host).map(d=>d.id).slice(0,1))],learn:'Routing must work in both directions; every router on the return path needs a route (static, default or dynamic) back to the source subnet.',
    fix:{label:`ip route ${f.net} ${f.mask} ${f.nh} on ${rtr.name}`,apply:edit(rtr.id,d=>{const n=netOf_(d);n.routes=[...(n.routes??[]),{prefix:f.net,mask:f.mask,nextHop:f.nh}];}),cli:[{device:rtr.id,lines:['configure terminal',`ip route ${f.net} ${f.mask} ${f.nh}`,'end']}]}});}}}
function returnRoutesRaw(board:Board,c:Ctx,hosts:Device[]):RR[]{const out:RR[]=[];
 // one representative host per subnet (and address domain): a missing return route is a property of the subnet pair
 const rep=new Map<string,Device>();for(const h of hosts){const a=hostAddressOf(h);if(!a.ip||!a.mask||!a.gateway)continue;const nic=c.ifs.get(h.id)?.[0];const k=(nic?domainOf(c,nic):'')+'|'+netOf(a.ip,a.mask);if(!rep.has(k))rep.set(k,h);}
 const hs=[...rep.values()].slice(0,24);const flows:Flow[]=[];
 const dom=(h:Device)=>{const nic=c.ifs.get(h.id)?.[0];return nic?domainOf(c,nic):'';};
 for(let i=0;i<hs.length;i++)for(let j=i+1;j<hs.length;j++){const A=hostAddressOf(hs[i]),B=hostAddressOf(hs[j]);if(sameNet(A.ip!,B.ip!,A.mask!)||dom(hs[i])!==dom(hs[j]))continue;flows.push({id:`f${i}-${j}`,src:hs[i].id,dst:hs[j].id,proto:'icmp',rateMbps:0},{id:`r${i}-${j}`,src:hs[j].id,dst:hs[i].id,proto:'icmp',rateMbps:0});}
 if(!flows.length)return out;const res=simulateTraffic(board,flows.slice(0,80)).flows;const by=new Map(res.map(r=>[r.id,r]));
 for(const r of res){if(r.id[0]!=='f'||!r.ok)continue;const back=by.get('r'+r.id.slice(1));if(!back||back.ok)continue;const m=/^no route to ([\d.]+) on (.+)$/.exec(back.reason??'');if(!m)continue;
  const rtr=board.devices.find(d=>d.name===m[2]);if(!rtr)continue;const idx=r.path.findIndex(h=>h.device===rtr.id);if(idx<0)continue;
  let nh:string|undefined;for(let k=idx-1;k>=0&&!nh;k--){const d=at(board,r.path[k].device)!;if(!isRouterDev(d))continue;const mine=c.ifs.get(rtr.id)??[];nh=(c.ifs.get(d.id)??[]).find(i=>i.ip&&i.up&&mine.some(x=>x.ip&&x.mask&&sameNet(x.ip,i.ip!,x.mask)))?.ip;}
  const [i]=r.id.slice(1).split('-').map(Number),A=hostAddressOf(hs[i]),net=netOf(A.ip!,A.mask!);if(!nh)continue;
  out.push({rtr:rtr.id,net,mask:A.mask!,nh,host:hs[i].name});}
 return out;}

function spofInternet(board:Board,c:Ctx,add:Add){
 const inet=board.devices.filter(d=>providerOwned(d,board)&&/isp|internet/i.test(d.name));if(!inet.length)return;
 const adj=new Map<string,Set<string>>();for(const l of c.links){if(!l.up||l.wifi)continue;const a=l.a.dev.id,z=l.b.dev.id;(adj.get(a)??adj.set(a,new Set()).get(a)!).add(z);(adj.get(z)??adj.set(z,new Set()).get(z)!).add(a);}
 const reach=(from:string,skip:string)=>{const seen=new Set([from]),q=[from];while(q.length){const x=q.shift()!;for(const y of adj.get(x)??[])if(y!==skip&&!seen.has(y)){seen.add(y);q.push(y);}}return seen;};
 const bySite=new Map<string,Device[]>();for(const d of board.devices)if(!providerOwned(d,board)&&!isHostDev(d)&&d.kind!=='patch'&&d.kind!=='power')bySite.set(d.site??'',[...(bySite.get(d.site??'')??[]),d]);
 /* an access switch with only a management address (one SVI, no routed port, no routing protocol, no FHRP, at most a default route)
    is not a core, even where its OS turns routing on with that SVI (AOS-CX) or always routes (Junos): counting it made a small
    office with two access switches look "redundant" and drew false single-point warnings (HANDOFF, 2026-12-12) */
 const mgmtOnly=(d:Device)=>{const n=d.net;if(!n)return false;const sv=Object.values(n.svis??{}).filter(x=>x.ip);return sv.length===1&&!sv.some(x=>x.standby&&Object.keys(x.standby).length)&&!Object.values(n.ifaces??{}).some(i=>i.ip)&&!n.ospf&&!n.bgp&&!(n as {eigrp?:unknown}).eigrp&&!(n as {rip?:unknown}).rip&&(n.routes??[]).every(r=>r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0');};
 for(const [site,devs] of bySite){const role=(d:Device)=>d.kind==='firewall'?'firewall':d.kind==='router'?'router':d.kind==='switch'&&!mgmtOnly(d)&&(d.net?.ipRouting||isRouterDev(d)&&Object.values(d.net?.svis??{}).some(x=>x.ip))?'core':'';
  const cnt=new Map<string,number>();for(const d of devs){const r=role(d);if(r)cnt.set(r,(cnt.get(r)??0)+1);}
  // redundancy is claimed by the tiers on the internet path: two edges/firewalls/routers, or (campus) two cores;
  // a DC fabric's spines don't make its single border leaf / edge router a redundant design
  const dcSite=board.sites?.find(x=>x.id===site)?.kind==='datacenter'||devs.length>0&&board.devices.filter(h=>isHostDev(h)&&(h.site??'')===site&&h.kind!=='ap').every(h=>h.kind==='server');
  const claims=(cnt.get('firewall')??0)>=2||(cnt.get('router')??0)>=2||(!dcSite&&(cnt.get('core')??0)>=2);if(!claims)continue;
  const src=inet.find(i=>reach(i.id,'').has(devs[0].id));if(!src)continue;const base=reach(src.id,'');const P=new Set(inet.map(i=>i.id));
  const need=devs.filter(d=>base.has(d.id)&&d.kind==='switch');
  for(const x of devs){if(!role(x)||!base.has(x.id))continue;const r=reach(src.id,x.id);const cut=need.filter(d=>d.id!==x.id&&!r.has(d.id));
   // only where the design intended redundancy: something cut off is itself multi-homed (≥ 2 network uplinks)
   if(!cut.some(d=>[...(adj.get(d.id)??[])].filter(y=>{const yd=at(board,y);return yd&&!isHostDev(yd);}).length>=2))continue;
   add({id:`design:spof-internet:${x.id}`,severity:'warning',area:'design',title:`${x.name} is a single point of failure on the internet path`,detail:`The design is redundant elsewhere, but if ${x.name} fails ${cut.length} switch${cut.length>1?'es':''} (${cut.slice(0,3).map(d=>d.name).join(', ')}${cut.length>3?' …':''}) lose internet access.`,devices:[x.id,...cut.slice(0,3).map(d=>d.id)],learn:'Redundant designs pair every device on the path (two firewalls/edges, two cores, dual-homed distribution) so any single failure leaves a path; the Path tool lists the same single points of failure.'});}
  // a single internet circuit
  /* edges next to any provider, and every circuit to any provider: EDGE-A to ISP-A and EDGE-B to ISP-B are two circuits (bgp-te) */
  const edges=devs.filter(d=>[...(adj.get(d.id)??[])].some(y=>P.has(y)));if(edges.length===1&&c.links.filter(l=>l.up&&((l.a.dev.id===edges[0].id&&P.has(l.b.dev.id))||(l.b.dev.id===edges[0].id&&P.has(l.a.dev.id)))).length===1&&(cnt.get('core')??0)>=2)
   add({id:`design:spof-circuit:${edges[0].id}`,severity:'warning',area:'design',title:`${edges[0].name} has a single internet circuit`,detail:'The inside of the network is redundant but everything leaves on one ISP link: a fibre cut or provider outage takes the whole site offline.',devices:[edges[0].id],learn:'Add a second circuit (ideally a second provider) or a second edge device.'});}}
/** Pin the STP root on `core` for VLANs `vl`, in the mode the engine runs it: an MST bridge (EOS default MSTP included) takes the
    MST instance priority — `spanning-tree vlan(-id) N priority` is a no-op there (checker F3); PVST takes per-VLAN priority
    (EOS spells it `vlan-id`). */
export function stpRootFix(core:Device,vl:number[]){
 /* AOS-CX takes priority 0-15 (× 4096), so 24576 is typed as 6; its CIST priority is `spanning-tree priority`, an MSTI's is
    `spanning-tree instance N priority`. Apply stores what those lines store (stp.priority / mst.priority / stpVlan), as aruba.ts does (task 7). */
 if(flavorOf(core)==='aruba'){const P=24576,m=P/4096,cfg=(lines:string[],fn:(n:ReturnType<typeof netOf_>)=>void)=>({label:`${lines.join(', ')} on ${core.name}`,apply:edit(core.id,d=>fn(netOf_(d))),cli:[{device:core.id,lines:['configure terminal',...lines,'end']}]});
  if(stpIsMst(core)){const insts=[...new Set(vl.map(v=>mstInstance(core,v)))].sort((x,y)=>x-y);
   return cfg(insts.map(i=>i===0?`spanning-tree priority ${m}`:`spanning-tree instance ${i} priority ${m}`),n=>{for(const i of insts)if(i===0)n.stp={...(n.stp??{}),priority:P};else n.mst={instances:{},...(n.mst??{}),priority:{...(n.mst?.priority??{}),[String(i)]:P}};});}
  return cfg([`spanning-tree vlan ${vl.join(',')} priority ${m}`],n=>{n.stpVlan={...(n.stpVlan??{}),...Object.fromEntries(vl.map(v=>[String(v),P]))};});}
 /* FortiSwitchOS roots MST instance 0 (every VLAN); Junos RSTP takes one bridge priority. Both store the switch priority, as the
    build plan's root step does (HANDOFF 8b; before, both were offered the IOS per-VLAN line, which neither OS has) */
 /* UniFi: a Settings step in the UniFi Network app (no CLI to type), storing the switch priority like the build plan's root step */
 if(flavorOf(core)==='unifi')return {label:`Devices › ${core.name} › Settings › Spanning Tree › Priority 24576`,apply:edit(core.id,d=>{const n=netOf_(d);n.stp={...(n.stp??{}),priority:24576};}),device:core.id};
 /* Junos running VSTP (the dual-ISP Juniper pair): one `vstp vlan` line per VLAN; an RSTP bridge priority does not elect a VSTP VLAN
    (B3 checker round 1: the fix used to say rstp on a VSTP D-SW1) */
 if(flavorOf(core)==='junos'&&Object.keys(core.net?.stpVlan??{}).length){const ls=vl.map(v=>`set protocols vstp vlan ${junosVlanName(core,v)} bridge-priority 24k`);
  return {label:`${ls.join(' › ')} on ${core.name}`,apply:edit(core.id,d=>{const n=netOf_(d);n.stpVlan={...(n.stpVlan??{}),...Object.fromEntries(vl.map(v=>[String(v),24576]))};}),cli:[{device:core.id,lines:['configure',...ls,'commit and-quit']}]};}
 if(flavorOf(core)==='fortios'||flavorOf(core)==='junos'){const fos=flavorOf(core)==='fortios';
  const lines=fos?['config switch stp instance',' edit "0"','  set priority 24576',' next','end']:['configure','set protocols rstp bridge-priority 24k','commit and-quit'];
  return {label:`${fos?'config switch stp instance › edit "0" › set priority 24576':'set protocols rstp bridge-priority 24k'} on ${core.name}`,apply:edit(core.id,d=>{const n=netOf_(d);n.stp={...(n.stp??{}),priority:24576,...(fos?{}:{mode:'rapid-pvst' as const})};}),cli:[{device:core.id,lines}]};} /* junos.ts stores the mode with the priority */
 if(stpIsMst(core)){const insts=[...new Set(vl.map(v=>mstInstance(core,v)))].sort((x,y)=>x-y),cmd=`spanning-tree mst ${insts.join(',')} priority 24576`;
  return {label:`${cmd} on ${core.name}`,apply:edit(core.id,d=>{const n=netOf_(d);n.mst={instances:{},...(n.mst??{}),priority:{...(n.mst?.priority??{}),...Object.fromEntries(insts.map(i=>[String(i),24576]))}};}),cli:[{device:core.id,lines:['configure terminal',cmd,'end']}]};}
 const cmd=`spanning-tree ${flavorOf(core)==='eos'?'vlan-id':'vlan'} ${vl.join(',')} priority 24576`;
 return {label:`${cmd} on ${core.name}`,apply:edit(core.id,d=>{const n=netOf_(d);n.stpVlan={...(n.stpVlan??{}),...Object.fromEntries(vl.map(v=>[String(v),24576]))};}),cli:[{device:core.id,lines:['configure terminal',cmd,'end']}]};
}
function stpDesign(board:Board,c:Ctx,add:Add){
 const sws=board.devices.filter(d=>d.kind==='switch'&&deviceOnline(d));if(sws.length<2)return;
 const nb=new Map<string,number>(),hh=new Set<string>();
 for(const l of c.links){if(!l.up)continue;for(const [x,y] of [[l.a,l.b],[l.b,l.a]] as const){if(!l.stack&&y.dev.kind==='switch')nb.set(x.dev.id,(nb.get(x.dev.id)??0)+1);if(isHostDev(y.dev))hh.add(x.dev.id);}}
 const swNbrs=(d:Device)=>nb.get(d.id)??0,hasHosts=(d:Device)=>hh.has(d.id);
 /* B3 checker round 1: judge each VLAN's root against a switch in that VLAN's own tree (the switches the root reaches over links that
    run STP for the VLAN), preferring the VLAN's gateway (an SVI with an address), then the best connected. Before, one board-wide
    "core" was used: a DC leaf (VLAN 10's gateway) was "detouring" against MGMT-SW-1, which is not in VLAN 10's tree at all. */
 const rows=new Set(c.stpRes.ports.map(p=>`${p.device}|${p.port}|${p.vlan}`));
 const treeOf=(v:number,root:string)=>{const adj=new Map<string,string[]>();for(const l of c.links){if(!l.up||l.stack||!rows.has(`${l.a.dev.id}|${l.a.port}|${v}`)||!rows.has(`${l.b.dev.id}|${l.b.port}|${v}`))continue;
  for(const [x,y] of [[l.a.dev.id,l.b.dev.id],[l.b.dev.id,l.a.dev.id]])adj.set(x,[...(adj.get(x)??[]),y]);}
  const seen=new Set([root]),q=[root];while(q.length){const x=q.shift()!;for(const y of adj.get(x)??[])if(!seen.has(y)){seen.add(y);q.push(y);}}return [...seen];};
 /* the VLAN's gateway: a routing switch with an address on it and either an FHRP group or several routed VLANs; an access switch's
    one management SVI (VLAN 99, often with a static default and routing on) is not a gateway */
 const gw=(d:Device,v:number)=>{const n=d.net,x=n?.svis?.[String(v)];return !!(n?.ipRouting&&x?.ip&&(Object.keys(x.standby??{}).length||Object.values(n.svis??{}).filter(y=>y.ip).length>1));},pr=(d:Device,v:number)=>stpPriority(d,v,undefined,board).prio; /* with the board: the priority the election uses */
 /* Which roots to flag (the right teaching for each case):
    - a root below the root value the fix sets (24576), e.g. the drill's priority 0: someone pinned an access switch under every
      design, so the fix takes that line back first, then pins the gateway;
    - a root between 24576 and the gateway's priority (an access switch at 28672, the gateway at the default): 24576 on the gateway
      beats it, nothing to take back;
    - a root that ties the gateway at the default 32768: nobody chose it, the lower MAC did, so pin the gateway;
    - an access switch at exactly 24576 when the VLAN has an identifiable reference (its gateway, or on a router-on-a-stick the switch
      on the uplink to the router): it ties or beats that reference, and the fix's own 24576 would only tie, so the fix takes the access
      switch's line back first (checker round 2);
    - otherwise a root at exactly 24576, or tied with the reference on a priority someone set: a design choice (a leaf pair, the OOB
      switch); the Doctor does not undo one design to make way for another. */
 /* router-on-a-stick (small business): no switch is a gateway, so the switch cabled to the routing device is the reference, not the
    one with the most switch neighbours (checker round 2: a daisy-chained ACC-2 at priority 0 got no finding) */
 const upl=new Set<string>();for(const l of c.links){if(!l.up)continue;for(const [x,y] of [[l.a,l.b],[l.b,l.a]] as const)if(x.dev.kind==='switch'&&(y.dev.kind==='router'||y.dev.kind==='firewall'))upl.add(x.dev.id);}
 const bad:{v:number;r:Device;core:Device;low:boolean;under:boolean}[]=[];
 for(const [vs,rootId] of Object.entries(c.stpRes.rootBridge)){const v=Number(vs),r=at(board,rootId);if(!r||!hasHosts(r)||gw(r,v))continue;
  const tree=treeOf(v,r.id).map(id=>at(board,id)).filter((d):d is Device=>!!d&&d.kind==='switch'&&deviceOnline(d));
  const core=[...tree].sort((x,y)=>Number(gw(y,v))-Number(gw(x,v))||Number(upl.has(y.id))-Number(upl.has(x.id))||swNbrs(y)-swNbrs(x)||Number(hasHosts(x))-Number(hasHosts(y))||x.name.localeCompare(y.name))[0];
  if(!core||core.id===r.id)continue;const ref=gw(core,v)||(upl.has(core.id)&&!upl.has(r.id));if(!ref&&swNbrs(core)<=swNbrs(r))continue;
  const rp=pr(r,v),cp=pr(core,v);
  if(rp<24576||(rp===24576&&ref))bad.push({v,r,core,low:rp<cp,under:true});else if(rp>24576&&rp<cp)bad.push({v,r,core,low:true,under:false});else if(rp===cp&&rp===32768)bad.push({v,r,core,low:false,under:false});}
 for(const core of [...new Map(bad.map(x=>[x.core.id,x.core])).values()]){const mine=bad.filter(x=>x.core.id===core.id),vl=mine.map(x=>x.v),names=[...new Set(mine.map(x=>x.r.name))];
  /* taken back: a priority below the fix's 24576 (the drill's 0), or an access switch's 24576 under an identifiable reference */
  const cf=stpRootFix(core,vl),undos=[...new Map(mine.filter(x=>x.under).map(x=>[x.r.id,x.r])).values()].flatMap(d=>{const r=stpPrioritySet(d,undefined);return r?[{d,r}]:[];});
  const lows=mine.filter(x=>x.low),ties=mine.filter(x=>!x.low),why=gw(core,mine[0].v)?`${core.name} is the VLAN's gateway.`:upl.has(core.id)?`${core.name} is the uplink to the gateway.`:`${core.name} is better connected.`;
  add({id:`design:stp-root:${core.id}`,severity:'tip',area:'design',title:`STP root for VLAN ${vl.join(', ')} is ${[...new Set(mine.map(x=>ROLE_STYLE[deviceRole(x.r,board)]?.label.toLowerCase()??'switch'))].join('/')} ${names.join(', ')}`,
   detail:[...(lows.length?[`${[...new Set(lows.map(x=>`${x.r.name} has bridge priority ${pr(x.r,x.v)}`))].join(', ')}, below ${core.name}'s ${pr(core,lows[0].v)}: the lowest bridge ID wins.`]:[]),
    ...[...new Set(ties.map(x=>`${x.r.name} and ${core.name} tie at priority ${pr(x.r,x.v)}, so the lower MAC won.`))],
    `Traffic between access switches may detour through ${names.join(', ')}. ${why}`].join(' '),
   devices:[...new Set(mine.map(x=>x.r.id)),core.id],learn:`Pin the root bridge on the gateway / distribution switch with a lower priority (e.g. 24576)${undos.length?', after removing the lower priority from the access switch':''}.`,
   fix:undos.length?{label:`${undos.map(u=>`${u.r.lines.map(l=>l.trim()).join(' › ')} on ${u.d.name}`).join(', ')}, then ${cf.label}`,
    apply:(b:Board)=>cf.apply({...b,devices:b.devices.map(d=>{const u=undos.find(x=>x.d.id===d.id);return u?{...d,net:stpPrioritySet(d,undefined)!.net}:d;})}),
    cli:[...undos.filter(u=>!u.r.gui).map(u=>({device:u.d.id,lines:stpCfgLines(u.d,u.r.lines)})),...('cli' in cf?cf.cli:[])],...('device' in cf&&cf.device?{device:cf.device}:{})}:cf});}
 // loops in a VLAN with STP disabled somewhere on the loop
 const vlans=new Set<number>(c.vlans.filter(v=>sws.some(s=>stpOff(s,v)))); /* only VLANs in use: STP may be off for all 4094 */
 for(const v of vlans){const ls=c.links.filter(l=>!l.stack&&l.up&&l.a.dev.kind==='switch'&&l.b.dev.kind==='switch'&&egressTag(l.a.dev,l.a.port,v)!==undefined&&egressTag(l.b.dev,l.b.port,v)!==undefined);
  const parent=new Map<string,string>(),find=(x:string):string=>{while(parent.get(x)&&parent.get(x)!==x)x=parent.get(x)!;return x;};let loop=false;
  for(const l of ls){const a=find(l.a.dev.id),b=find(l.b.dev.id);if(a===b){loop=true;break;}parent.set(a,b);}
  const offOn=sws.filter(s=>stpOff(s,v));if(!loop)continue;
  add({id:`l2:stp-off-loop:${v}`,severity:'error',area:'l2',title:`Layer 2 loop in VLAN ${v} with spanning tree disabled`,detail:`${offOn.map(s=>s.name).join(', ')} run no STP for VLAN ${v} and the switches form a loop: one broadcast becomes a storm and MAC addresses flap.`,devices:offOn.map(s=>s.id),learn:'Spanning tree blocks redundant links so a looped topology stays loop-free; never disable it on a looped VLAN.',
   fix:{label:`Re-enable spanning tree for VLAN ${v}`,apply:(b:Board)=>{const x=clone(b);for(const d of x.devices)if(d.net?.stp?.disabledVlans)d.net.stp.disabledVlans=d.net.stp.disabledVlans.filter(y=>y!==v);return x;},cli:offOn.map(s=>({device:s.id,lines:['configure terminal',`spanning-tree vlan ${v}`,'end']}))}});}
}
