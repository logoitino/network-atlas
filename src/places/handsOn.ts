/* Hands-on "Build from scratch" mode for Real Places (v78):
   Each stage places the real gear unconfigured (physical racks, optics and cables staged so the learner
   builds CLI muscle memory), walks through Device #1 by hand, then teaches the real-life rollout habit
   of loading & tweaking that config onto Device #2, #3, #4… with live checks against the target stage. */
import {at,ports,type Board,type Cable,type Device} from '../board.ts';
import {acceptsCable} from '../liveGuide.ts';
import {physicalPortForSlot} from '../physicalPorts.ts';
import type {PlaceId,StageId} from './types.ts';
import {place} from './specs.ts';
import {STAGE_IDS,fullPlace,stageBoard} from './build.ts';
/** the order a place is set up in: its edge, its core, then its server room */
export const setupRank=(d:Device)=>d.name==='EDGE-1'?0:d.name==='EDGE-2'?1:d.name==='CORE-1'?2:d.name==='CORE-2'?3:d.name==='DC-EDGE'?4:d.name==='DC-FW'?5:d.name==='DC-SW'?6:10;

export type TaskCheck={label:string;ok:boolean};
export type PlaceTask={
 deviceId:string;deviceName:string;role:string;
 /** 'by-hand' for Device #1; 'clone' for twins & extra switches; 'gui' for GUI-managed gear like Cisco FTD (FDM/FMC) */
 mode:'by-hand'|'clone'|'gui';
 cloneFromId?:string;cloneFromName?:string;
 title:string;say:string;
 target:Device;
 checks:TaskCheck[];
 done:boolean;
};

/** Configurable infrastructure devices in a Place (ISP & endpoints/servers are pre-staged; learners configure the building & DC gear). */
const isLearnerInfra=(d:Device)=>d.name!=='ISP'&&(d.kind==='switch'||d.kind==='router'||d.kind==='firewall');

/** Strip a target infrastructure device's network config to factory-fresh while keeping physical hardware, rack, position and optics.
    Never puts `portProfiles` on routers or firewalls (`parseBoard` allows `portProfiles` on switches only). */
export function blankInfraDevice(target:Device):Device{
 const {portProfiles:_pp,...rest}=target;
 const baseNet=target.kind==='router'||target.kind==='firewall'?{ipRouting:true}:{};
 return {...rest,...(target.kind==='switch'?{portProfiles:{}}:{}) ,net:baseNet};
}

/** Merge newly-seated stage optics onto an existing learner device without overwriting any optic the learner explicitly changed. */
function mergeStageOptics(old:Device,td:Device):Device{
 const optics=td.optics||old.optics?{...(td.optics??{}),...(old.optics??{})}:undefined;
 const autoOptics=td.autoOptics||old.autoOptics?{...(td.autoOptics??{}),...(old.autoOptics??{})}:undefined;
 const opticPn=td.opticPn||old.opticPn?{...(td.opticPn??{}),...(old.opticPn??{})}:undefined;
 return {...old,...(optics&&Object.keys(optics).length?{optics}:{}),...(autoOptics&&Object.keys(autoOptics).length?{autoOptics}:{}),...(opticPn&&Object.keys(opticPn).length?{opticPn}:{})};
}

/** Canonical undirected key for a cable's two endpoints (survives page reloads that regenerate cable ids). */
const endKey=(e:{device:string;port:string})=>`${e.device}|${e.port}`;
const pairKey=(a:{device:string;port:string},b:{device:string;port:string})=>{const x=endKey(a),y=endKey(b);return x<y?`${x}<>${y}`:`${y}<>${x}`;};

/** Merge newly-introduced ISP circuits/routes/optics onto the live ISP device without clobbering position, name or power. */
function refreshIsp(old:Device,td:Device):Device{
 const base=mergeStageOptics(old,td);
 const on=old.net??{},tn=td.net??{};
 const ifaces={...(tn.ifaces??{}),...(on.ifaces??{})};
 const routes=[...(on.routes??[])];
 for(const r of tn.routes??[])if(!routes.some(x=>x.prefix===r.prefix&&x.mask===r.mask&&x.nextHop===r.nextHop))routes.push(r);
 return {...base,net:{...tn,...on,ifaces,routes}};
}

/** Advance a Place board to `nextStage` in Hands-on mode:
    - preserves learner edits on EVERY already-placed device (infra AND PCs/phones/APs/servers!),
    - refreshes only `ISP` with new stage circuits (e.g. DC Cu3) without clobbering its position/power,
    - seats newly cabled stage optics on kept infrastructure devices,
    - preserves any extra devices & cables the learner added on their own,
    - matches existing cables by endpoint pair (not random id) and never plugs a second cable into a busy port,
    - drops newly introduced switches/routers/firewalls unconfigured for CLI reps. */
export function stageUnconfigured(id:PlaceId,cur:Board,nextStage:StageId):Board{
 const target=stageBoard(id,nextStage);
 const have=new Map(cur.devices.map(d=>[d.id,d]));
 const targetIds=new Set(target.devices.map(d=>d.id));
 const devices=target.devices.map(td=>{
  const old=have.get(td.id);
  if(old){
   if(td.name==='ISP')return refreshIsp(old,td);
   if(isLearnerInfra(td))return mergeStageOptics(old,td);
   return old;
  }
  return isLearnerInfra(td)?blankInfraDevice(td):structuredClone(td);
 });
 const extra=cur.devices.filter(d=>!targetIds.has(d.id));
 const allDevices=[...devices,...extra];
 const devById=new Map(allDevices.map(d=>[d.id,d]));

 const existingPairs=new Set(cur.cables.map(c=>pairKey(c.a,c.b)));
 const busy=new Set(cur.cables.flatMap(c=>[endKey(c.a),endKey(c.b)]));
 const nextBoardForCheck:Board={...cur,devices:allDevices,cables:[...cur.cables]};
 const targetById=new Map(target.devices.map(d=>[d.id,d]));
 const addedCables:Cable[]=[];
 const pickFree=(e:{device:string;port:string},c:Cable):{device:string;port:string}|undefined=>{
  const k=endKey(e);
  if(!busy.has(k))return e;
  const liveDev=devById.get(e.device),tDev=targetById.get(e.device);
  if(!liveDev||!tDev||!c.type)return undefined;
  const wantConn=String(physicalPortForSlot(tDev,e.port)?.connector);
  const alt=ports(liveDev).find(q=>!busy.has(`${e.device}|${q}`)&&!liveDev.disabled.includes(q)&&String(physicalPortForSlot(liveDev,q)?.connector)===wantConn&&acceptsCable(nextBoardForCheck,{device:e.device,port:q},c.type!).ok);
  return alt?{device:e.device,port:alt}:undefined;
 };
 for(const c of target.cables){
  if(!devById.has(c.a.device)||!devById.has(c.b.device))continue;
  if(existingPairs.has(pairKey(c.a,c.b)))continue;
  const a=pickFree(c.a,c),b=pickFree(c.b,c);
  if(!a||!b)continue;
  busy.add(endKey(a));busy.add(endKey(b));
  existingPairs.add(pairKey(a,b));
  addedCables.push({...c,a,b});
 }
 const existingRacks=new Set(cur.racks.map(r=>r.id));
 const existingRackNames=new Set(cur.racks.map(r=>`${r.site??''}|${r.name}`));
 const racks=[...cur.racks,...target.racks.filter(r=>!existingRacks.has(r.id)&&!existingRackNames.has(`${r.site??''}|${r.name}`))];
 const existingSites=new Set((cur.sites??[]).map(s=>s.id));
 const sites=[...(cur.sites??[]),...(target.sites??[]).filter(s=>!existingSites.has(s.id))];
 return {...cur,devices:allDevices,cables:[...cur.cables,...addedCables],racks,sites,place:{id,stage:nextStage,handsOn:true}};
}

/** Apply the stage's finished target config (and stage optics) to one specific device (optional assist without leaving Hands-on mode). */
export function applyPlaceTask(id:PlaceId,stage:StageId,cur:Board,deviceId:string):Board{
 const target=stageBoard(id,stage),td=at(target,deviceId);
 if(!td)return cur;
 return {...cur,devices:cur.devices.map(d=>{
  if(d.id!==deviceId)return d;
  const {portProfiles:_pp,...base}=mergeStageOptics(d,td);
  return {...base,name:td.name,disabled:[...td.disabled],...(td.kind==='switch'&&td.portProfiles?{portProfiles:structuredClone(td.portProfiles)}:{}),net:structuredClone(td.net??{})};
 })};
}

/** Live checks comparing the learner's device `live` against its stage target `target`. */
export function checkDeviceAgainstTarget(live:Device|undefined,target:Device):TaskCheck[]{
 const checks:TaskCheck[]=[];
 const ln=live?.net??{},tn=target.net??{};
 const down=new Set(live?.disabled??[]);
 // 0. Hostname
 checks.push({label:`Hostname (${target.name})`,ok:live?.name===target.name});
 // 1. VLANs
 const tVlans=Object.keys(tn.vlans??{}).filter(v=>v!=='1');
 if(tVlans.length){
  const lVlans=new Set(Object.keys(ln.vlans??{}));
  const hit=tVlans.filter(v=>lVlans.has(v)).length;
  checks.push({label:`VLANs (${hit}/${tVlans.length})`,ok:hit===tVlans.length});
 }
 // 2. Trunks / EtherChannel (must also be administratively up)
 const tTrunks=Object.entries(target.portProfiles??{}).filter((e):e is [string,{mode:'trunk';allowed:number[]}]=>e[1].mode==='trunk');
 if(tTrunks.length){
  const hit=tTrunks.filter(([p,pf])=>{const l=live?.portProfiles?.[p];return !down.has(p)&&l?.mode==='trunk'&&pf.allowed.every(v=>l.allowed.includes(v));}).length;
  checks.push({label:`Trunk uplinks (${hit}/${tTrunks.length})`,ok:hit===tTrunks.length});
 }
 const tPc=Object.entries(tn.ifaces??{}).filter(([,c])=>c.channelGroup);
 if(tPc.length){
  const hit=tPc.filter(([p,c])=>!down.has(p)&&ln.ifaces?.[p]?.channelGroup?.id===c.channelGroup?.id).length;
  checks.push({label:`LACP Port-channel (${hit}/${tPc.length})`,ok:hit===tPc.length});
 }
 // 3. Access ports in department VLAN (and up)
 const tAcc=Object.entries(target.portProfiles??{}).filter((e):e is [string,{mode:'access';vlan:number}]=>e[1].mode==='access'&&e[1].vlan>1);
 if(tAcc.length){
  const hit=tAcc.filter(([p,pf])=>{const l=live?.portProfiles?.[p];return !down.has(p)&&l?.mode==='access'&&l.vlan===pf.vlan;}).length;
  checks.push({label:`Access ports (${hit}/${tAcc.length})`,ok:hit===tAcc.length});
 }
 // 4. Loopback0 & routed interface IPs (and up)
 const tLo=tn.loopbacks?.['0']?.ip;
 if(tLo)checks.push({label:`Loopback0 (${tLo})`,ok:ln.loopbacks?.['0']?.ip===tLo});
 const tIfIps=Object.entries(tn.ifaces??{}).filter(([,c])=>c.ip);
 if(tIfIps.length){
  const hit=tIfIps.filter(([p,c])=>!down.has(p)&&ln.ifaces?.[p]?.ip===c.ip&&ln.ifaces?.[p]?.mask===c.mask).length;
  checks.push({label:`Routed interface IPs (${hit}/${tIfIps.length})`,ok:hit===tIfIps.length});
 }
 // 5. SVIs & HSRP
 const tSvis=Object.entries(tn.svis??{}).filter(([,s])=>s.ip);
 if(tSvis.length){
  const hit=tSvis.filter(([v,s])=>!ln.svis?.[v]?.shutdown&&ln.svis?.[v]?.ip===s.ip).length;
  checks.push({label:`SVI gateways (${hit}/${tSvis.length})`,ok:hit===tSvis.length});
  const tHsrp=tSvis.filter(([,s])=>s.standby&&Object.keys(s.standby).length);
  if(tHsrp.length){
   const hh=tHsrp.filter(([v,s])=>Object.entries(s.standby??{}).every(([k,h])=>{
    const lh=ln.svis?.[v]?.standby?.[k];
    if(!lh||lh.ip!==h.ip)return false;
    return (lh.priority??100)===(h.priority??100);
   })).length;
   checks.push({label:`HSRP virtual IPs & priority (${hh}/${tHsrp.length})`,ok:hh===tHsrp.length});
  }
 }
 // 5b. Spanning Tree root/secondary priorities (backup core must not keep primary root priority)
 const tStp=Object.entries(tn.stpVlan??{});
 if(tStp.length){
  const ok=tStp.every(([v,p])=>ln.stpVlan?.[v]===p);
  checks.push({label:`Spanning Tree priority (${tStp[0][1]})`,ok});
 }
 // 6. Routing (OSPF networks + router-ID, default route, NAT inside/outside + overload)
 if(tn.ospf){
  const netsOk=tn.ospf.networks.every(tw=>(ln.ospf?.networks??[]).some(lw=>lw.net===tw.net&&lw.wildcard===tw.wildcard&&lw.area===tw.area));
  const ok=Boolean(ln.ospf&&ln.ospf.routerId===tn.ospf.routerId&&netsOk&&(!tn.ospf.defaultOriginate||ln.ospf.defaultOriginate));
  checks.push({label:`OSPF (router-id ${tn.ospf.routerId??'set'})`,ok});
 }
 if(tn.routes?.length){
  const hit=tn.routes.filter(r=>(ln.routes??[]).some(x=>x.prefix===r.prefix&&x.mask===r.mask&&x.nextHop===r.nextHop)).length;
  checks.push({label:`Default / static routes (${hit}/${tn.routes.length})`,ok:hit===tn.routes.length});
 }
 if(tn.nat?.overload){
  const natIfs=Object.entries(tn.ifaces??{}).filter(([,c])=>c.nat);
  const ifsOk=natIfs.every(([p,c])=>ln.ifaces?.[p]?.nat===c.nat);
  checks.push({label:'Internet NAT (inside/outside + overload)',ok:Boolean(ln.nat?.overload?.acl&&ln.nat?.overload?.iface&&ifsOk)});
 }
 if(tn.defaultGateway){
  checks.push({label:`Default gateway (${tn.defaultGateway})`,ok:ln.defaultGateway===tn.defaultGateway});
 }
 // 7. DHCP pools (and on backup cores with no pools, verify copied pools were removed)
 if(tn.dhcpPools?.length){
  const hit=tn.dhcpPools.filter(p=>(ln.dhcpPools??[]).some(x=>x.name===p.name&&x.network===p.network)).length;
  checks.push({label:`DHCP pools (${hit}/${tn.dhcpPools.length})`,ok:hit===tn.dhcpPools.length});
 }else if(target.name==='CORE-2'&&tSvis.length>1&&(ln.dhcpPools?.length??0)>0){
  checks.push({label:'No duplicate DHCP pools on backup core',ok:false});
 }
 // 8. IPsec tunnels
 if(tn.vpn?.ipsec?.length){
  const hit=tn.vpn.ipsec.filter(t=>(ln.vpn?.ipsec??[]).some(x=>x.name===t.name&&x.tunnelIp?.ip===t.tunnelIp?.ip&&x.peer===t.peer)).length;
  checks.push({label:`IPsec tunnel (${hit}/${tn.vpn.ipsec.length})`,ok:hit===tn.vpn.ipsec.length});
 }
 // 9. Security ACLs: defined with real ordered rules (never blanket permit/deny any any first) AND applied on target SVIs/interfaces
 const tAcls=Object.entries(tn.acls??{}).filter(([k])=>k!=='NAT');
 if(tAcls.length){
  const isBlanket=(r?:{proto?:string;src?:string;dst?:string;dport?:number})=>Boolean(r&&(!r.proto||r.proto==='ip')&&(!r.src||r.src==='any')&&(!r.dst||r.dst==='any')&&!r.dport);
  const tSviBound=Object.entries(tn.svis??{}).filter(([,s])=>(s as {aclIn?:string}).aclIn);
  const tIfBound=Object.entries(tn.ifaces??{}).filter(([,c])=>c.aclIn||c.aclOut);
  const defsOk=tAcls.every(([k,tAcl])=>{
   const lAcl=ln.acls?.[k];if(!lAcl?.rules?.length)return false;
   const tFirstBlanket=isBlanket(tAcl.rules[0]);
   if(!tFirstBlanket&&isBlanket(lAcl.rules[0]))return false;
   const tHasDeny=tAcl.rules.some(r=>r.action==='deny');
   const lHasDeny=lAcl.rules.some(r=>r.action==='deny');
   const tSpecific=tAcl.rules.filter(r=>!isBlanket(r));
   const tDataSpecific=tSpecific.filter(r=>r.proto!=='ospf');
   const lSpecific=lAcl.rules.filter(r=>!isBlanket(r));
   const minSpecific=Math.min(tDataSpecific.length||tSpecific.length,2);
   // When target explicitly permits a specific port/destination (e.g. DC-FW HTTPS 443 -> 10.21.50.0 0.0.0.255),
   // normalize both split ({dst, dstWild}) and ConfigTab combined ("10.21.50.0 0.0.0.255") forms and compare both IP and wildcard.
   const normDst=(d?:string,w?:string)=>{const t=(d??'').trim().split(/\s+/);return {ip:t[0]||'',wild:w?.trim()||t[1]||''};};
   const tPortRules=tDataSpecific.filter(r=>r.action==='permit'&&r.dport);
   const portDstOk=tPortRules.every(tr=>{const td=normDst(tr.dst,tr.dstWild);return lAcl.rules.some(lr=>{
    if(lr.action!=='permit'||lr.dport!==tr.dport)return false;
    if(!td.ip||td.ip==='any')return true;
    const ld=normDst(lr.dst,lr.dstWild);
    return ld.ip===td.ip&&(!td.wild||ld.wild===td.wild);
   });});
   return (!tHasDeny||lHasDeny)&&lSpecific.length>=minSpecific&&lAcl.rules.length>=Math.min(2,tAcl.rules.length)&&portDstOk;
  });
  const boundOk=tSviBound.every(([v,s])=>(ln.svis?.[v] as {aclIn?:string}|undefined)?.aclIn===(s as {aclIn?:string}).aclIn)
   &&tIfBound.every(([p,c])=>(!c.aclIn||ln.ifaces?.[p]?.aclIn===c.aclIn)&&(!c.aclOut||ln.ifaces?.[p]?.aclOut===c.aclOut));
  checks.push({label:`Security ACLs defined & applied (${tAcls.length})`,ok:defsOk&&boundOk});
 }
 return checks;
}

/** Ordered hands-on CLI tasks for `stage` of Place `id`, pairing "by hand" on Device #1 with "Load & tweak" on twins / extra switches. */
export function placeStageTasks(id:PlaceId,stage:StageId,board:Board):PlaceTask[]{
 const p=place(id);if(!p||stage==='building')return [];
 const target=stageBoard(id,stage),full=fullPlace(id);
 const prevIdx=STAGE_IDS.indexOf(stage)-1;
 const prev=prevIdx>=0?stageBoard(id,STAGE_IDS[prevIdx]):undefined;
 const byId=(b:Board,did:string)=>at(b,did);

 // Pick which devices are introduced or reconfigured in this stage
 const changed=(td:Device)=>{
  if(!isLearnerInfra(td))return false;
  if(!prev)return true;
  const pd=byId(prev,td.id);
  if(!pd)return true;
  return JSON.stringify(pd.net)!==JSON.stringify(td.net)||JSON.stringify(pd.portProfiles)!==JSON.stringify(td.portProfiles);
 };
 const devs=target.devices.filter(changed);
 devs.sort((a,b)=>setupRank(a)-setupRank(b)||a.name.localeCompare(b.name,undefined,{numeric:true}));

 const firstDeptSw=target.devices.find(d=>d.kind==='switch'&&d.name.startsWith('SW-')&&isLearnerInfra(d));
 const edge1=byId(target,full.edge[0]),core1=byId(target,full.cores[0]);

 return devs.map((td)=>{
  const live=at(board,td.id);
  const checks=checkDeviceAgainstTarget(live,td);
  const done=checks.length>0&&checks.every(c=>c.ok);
  let mode:'by-hand'|'clone'|'gui'='by-hand',cloneFrom:Device|undefined;
  let title=`Configure ${td.name}`,say=`Configure ${td.name} in the bottom CLI to match the ${p.a} design.`;

  if(stage==='core'){
   if(td.name==='EDGE-1'){title='Configure EDGE-1 by hand';say='Start with primary router EDGE-1: Loopback0, ISP & core IPs, default route, NAT overload and OSPF.';}
   else if(td.name==='EDGE-2'&&edge1){mode='clone';cloneFrom=edge1;title='Clone EDGE-1 → EDGE-2 and tweak';say='Real-world rollout: load EDGE-1\'s running config into EDGE-2, tweak hostname, Loopback0, circuit IPs and OSPF backup cost (100), then run it.';}
   else if(td.name==='CORE-1'){title='Configure CORE-1 by hand';say='Build primary core CORE-1: core transit SVI, LACP Port-channel 1, Loopback0 and OSPF.';}
   else if(td.name==='CORE-2'&&core1){mode='clone';cloneFrom=core1;title='Clone CORE-1 → CORE-2 and tweak';say='Load CORE-1\'s config into CORE-2, tweak hostname, Loopback0, transit IP and OSPF router-ID, then run it.';}
  }else if(stage==='departments'){
   if(td.name==='CORE-1'){title='Add department VLANs, SVIs & DHCP on CORE-1';say='Configure the department VLANs, HSRP active gateways (priority 110), DHCP pools and downlink trunks on CORE-1.';}
   else if(td.name==='CORE-2'&&core1){mode='clone';cloneFrom=core1;title='Clone CORE-1 → CORE-2 and tweak';say='Load CORE-1\'s config into CORE-2, tweak hostname, SVI .3 IPs, lower HSRP priority (100), raise STP priority (28672) and drop duplicate DHCP pools.';}
   else if(firstDeptSw&&td.id===firstDeptSw.id){title=`Configure ${td.name} by hand`;say=`Build the first department switch (${td.name}) from scratch: VLAN database, management SVI on VLAN 99, default gateway and dual trunk uplinks to both cores.`;}
   else if(firstDeptSw&&td.id!==firstDeptSw.id){mode='clone';cloneFrom=firstDeptSw;title=`Clone ${firstDeptSw.name} → ${td.name} and tweak`;say=`Load ${firstDeptSw.name}'s config into ${td.name}, change only the hostname and management IP, and push it.`;}
  }else if(stage.startsWith('rooms-')){
   const firstSw=devs.find(d=>d.name.startsWith('SW-'));
   const src=firstSw&&firstSw.id!==td.id?firstSw:firstDeptSw&&firstDeptSw.id!==td.id?firstDeptSw:undefined;
   if((firstSw&&td.id===firstSw.id)||!src){title=`Assign room ports on ${td.name}`;say=`Put the newly plugged-in room ports on ${td.name} into their department VLAN (and trunk AP ports).`;}
   else{mode='clone';cloneFrom=src;title=`Load & tweak ports on ${td.name}`;say=`Copy ${src.name}'s config, tweak the hostname, management IP and department access VLAN for ${td.name}, then paste.`;}
  }else if(stage==='datacenter'){
   if(td.name==='DC-EDGE'&&edge1){mode='clone';cloneFrom=edge1;title='Clone EDGE-1 → DC-EDGE and tweak';say='Reuse EDGE-1\'s router template on DC-EDGE: update hostname, Loopback0, data-center circuit IP and inside link to DC-FW.';}
   else if(td.name==='DC-FW'){mode='gui';title='Configure DC-FW in FDM (Configure tab)';say='Real Cisco Firepower (FTD) is managed in FDM/FMC — its CLI is read-only. Set inside/outside IPs, Loopback0, OSPF and the TO-SERVERS access rule in Configure (or click Apply device), then verify in CLISH.';}
   else if(td.name==='DC-SW'){title='Configure DC-SW by hand';say='Create VLAN 50 (SERVERS) on DC-SW and place the server ports in VLAN 50.';}
  }else if(stage==='tunnel'){
   if(td.name==='EDGE-1'){title='Build IPsec Tunnel0 on EDGE-1';say='Configure IKE/IPsec policy and Tunnel0 from EDGE-1 to DC-EDGE so OSPF learns the data-center server subnet.';}
   else if(td.name==='EDGE-2'&&edge1){mode='clone';cloneFrom=edge1;title='Clone Tunnel0 → EDGE-2 and tweak';say='Load EDGE-1\'s config, tweak Tunnel0\'s local public IP, tunnel IP and PSK for EDGE-2, and run it.';}
   else if(td.name==='DC-EDGE'){title='Terminate Tunnel1 & Tunnel2 on DC-EDGE';say='Configure both IPsec tunnels on DC-EDGE (one to EDGE-1, one to EDGE-2) so failover is automatic.';}
  }else if(stage==='rules'){
   if(td.name==='CORE-1'){title='Apply VLAN isolation ACLs on CORE-1';say='Write and apply the department access lists on CORE-1\'s SVIs so guests and sensitive VLANs reach only what they should.';}
   else if(td.name==='CORE-2'&&core1){mode='clone';cloneFrom=core1;title='Clone ACLs → CORE-2 and tweak';say='Load CORE-1\'s ACLs onto CORE-2 (keeping CORE-2\'s own hostname and IPs) so security holds even if CORE-1 fails.';}
  }
  return {deviceId:td.id,deviceName:td.name,role:td.kind,mode,cloneFromId:cloneFrom?.id,cloneFromName:cloneFrom?.name,title,say,target:td,checks,done};
 });
}
