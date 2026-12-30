/* Multi-Brand Live Bootcamp Engine (v80):
   - Generates per-device tasks for the active module (Device #1 by hand, twin #2 Load & tweak),
   - Evaluates live checks against bootcampStageBoard(trackId, moduleIdx),
   - Computes delta commands for the current module (with full-device fallback),
   - Supports "Start at any module" checkpointing (pre-configures 0..k-1, leaves k blank for hands-on reps),
   - Runs live end-to-end verification tests (pings, HSRP/VRRP failover with CORE-SW1 off, WAN failover with R1 off, ACL blocks). */
import {at,type Board,type Device} from '../board.ts';
import {flavorOf} from '../cli/common.ts';
import {createNetRuntime} from '../net/engine.ts';
import {wildcardMatch} from '../net/ip.ts';
import {ask} from '../places/ask.ts';
import {deviceCommandBook} from '../learn/deviceCommands.ts';
import {suggestCloneSource} from '../ui/configClone.ts';
import {bootcampStageBoard,isBootcampLearnerDevice,startBootcamp} from './build.ts';
import {bootcampTrack} from './tracks.ts';
import type {BootcampTask,BootcampTaskCheck,BootcampTrackId,BootcampVerifyResult} from './types.ts';

/** Compare a live bootcamp device against its target config at `moduleIdx`, checking every fundamental active through `moduleIdx`. */
export function checkBootcampDevice(live:Device|undefined,target:Device,moduleIdx:number):BootcampTaskCheck[]{
 const checks:BootcampTaskCheck[]=[];
 const ln=live?.net??{},tn=target.net??{};
 const down=new Set(live?.disabled??[]);

 // Mod 0: Hostname, domain, local admin & SSH (Cisco IOS requires RSA host keys before SSH actually accepts logins; EOS enables SSH by default)
 const fl=flavorOf(target);
 checks.push({label:`Hostname (${target.name})`,ok:live?.name===target.name});
 if(tn.users?.length)checks.push({label:'Local admin user configured',ok:Boolean(ln.users?.length)});
 if(fl==='eos'&&tn.domain)checks.push({label:`DNS domain (${tn.domain})`,ok:ln.domain===tn.domain});
 else if(fl==='ios'&&tn.services?.ssh?.enabled)checks.push({label:'SSH v2 enabled (with RSA key)',ok:Boolean(ln.rsaKeyBits&&(ln.services?.ssh?.enabled||ln.services?.ssh?.version===2||ln.vty?.transport?.includes('ssh')))});
 else if(tn.services?.ssh?.enabled)checks.push({label:'SSH v2 enabled',ok:Boolean(ln.services?.ssh?.enabled||ln.services?.ssh?.version===2||ln.vty?.transport?.includes('ssh'))});

 // Mod 1: VLANs & access ports
 const tVlans=Object.keys(tn.vlans??{}).filter(v=>v!=='1');
 if(tVlans.length){
  const lVlans=new Set(Object.keys(ln.vlans??{}));
  const hit=tVlans.filter(v=>lVlans.has(v)).length;
  checks.push({label:`VLANs (${hit}/${tVlans.length})`,ok:hit===tVlans.length});
 }
 const tAcc=Object.entries(target.portProfiles??{}).filter((e):e is [string,{mode:'access';vlan:number}]=>e[1].mode==='access'&&e[1].vlan>1);
 if(tAcc.length){
  const hit=tAcc.filter(([p,pf])=>!down.has(p)&&live?.portProfiles?.[p]?.mode==='access'&&live.portProfiles[p].vlan===pf.vlan).length;
  checks.push({label:`Access ports (${hit}/${tAcc.length})`,ok:hit===tAcc.length});
 }

 // Mod 2: Trunks
 const tTrunks=Object.entries(target.portProfiles??{}).filter((e):e is [string,{mode:'trunk';allowed:number[]}]=>e[1].mode==='trunk');
 if(tTrunks.length){
  const hit=tTrunks.filter(([p,pf])=>{const l=live?.portProfiles?.[p];return !down.has(p)&&l?.mode==='trunk'&&pf.allowed.every(v=>l.allowed.includes(v));}).length;
  checks.push({label:`802.1Q Trunks (${hit}/${tTrunks.length})`,ok:hit===tTrunks.length});
 }

 // Mod 3: LACP
 const tPc=Object.entries(tn.ifaces??{}).filter(([,c])=>c.channelGroup);
 if(tPc.length){
  const hit=tPc.filter(([p,c])=>!down.has(p)&&ln.ifaces?.[p]?.channelGroup?.id===c.channelGroup?.id).length;
  checks.push({label:`LACP bundle (${hit}/${tPc.length})`,ok:hit===tPc.length});
 }

 // Mod 4: STP root / secondary priority (+ PortFast/BPDU Guard when target sets them)
 const tStpVlan=Object.entries(tn.stpVlan??{});
 if(tStpVlan.length){
  const ok=tStpVlan.every(([v,p])=>ln.stpVlan?.[v]===p);
  checks.push({label:`STP priority (${tStpVlan[0][1]})`,ok});
 }else if(tn.stp?.priority!==undefined){
  checks.push({label:`RSTP priority (${tn.stp.priority})`,ok:ln.stp?.priority===tn.stp.priority});
 }
 const tPf=Object.entries(tn.ifaces??{}).filter(([,c])=>c.portfast&&c.bpduguard);
 if(tPf.length){
  const hit=tPf.filter(([p])=>Boolean(ln.ifaces?.[p]?.portfast&&ln.ifaces?.[p]?.bpduguard)).length;
  checks.push({label:`PortFast + BPDU Guard (${hit}/${tPf.length})`,ok:hit===tPf.length});
 }

 // Mod 5 & 6: SVIs & HSRP/VRRP
 const tSvis=Object.entries(tn.svis??{}).filter(([,s])=>s.ip);
 if(tSvis.length){
  const hit=tSvis.filter(([v,s])=>!ln.svis?.[v]?.shutdown&&ln.svis?.[v]?.ip===s.ip).length;
  checks.push({label:`L3 SVI/IRB gateways (${hit}/${tSvis.length})`,ok:hit===tSvis.length});
  const tHsrp=tSvis.filter(([,s])=>s.standby&&Object.keys(s.standby).length);
  if(tHsrp.length){
   const hh=tHsrp.filter(([v,s])=>Object.values(s.standby??{}).every(h=>Object.values(ln.svis?.[v]?.standby??{}).some(lh=>lh.ip===h.ip&&(lh.priority??100)===(h.priority??100)))).length;
   checks.push({label:`HSRP/VRRP VIPs & priority (${hh}/${tHsrp.length})`,ok:hh===tHsrp.length});
  }
 }
 if(tn.defaultGateway){
  checks.push({label:`Default gateway (${tn.defaultGateway})`,ok:ln.defaultGateway===tn.defaultGateway});
 }

 // Mod 7 & 8: Loopback0, Routed IPs, OSPF, Default routes, NAT
 if(tn.loopbacks?.['0']?.ip){
  checks.push({label:`Loopback0 (${tn.loopbacks['0'].ip})`,ok:ln.loopbacks?.['0']?.ip===tn.loopbacks['0'].ip});
 }
 const tIfIps=Object.entries(tn.ifaces??{}).filter(([,c])=>c.ip);
 if(tIfIps.length){
  const hit=tIfIps.filter(([p,c])=>!down.has(p)&&ln.ifaces?.[p]?.ip===c.ip&&ln.ifaces?.[p]?.mask===c.mask).length;
  checks.push({label:`Routed interface IPs (${hit}/${tIfIps.length})`,ok:hit===tIfIps.length});
 }
 if(tn.ospf){
  const ridOk=!tn.ospf.routerId||ln.ospf?.routerId===tn.ospf.routerId;
  const defOk=!tn.ospf.defaultOriginate||Boolean(ln.ospf?.defaultOriginate);
  // Accept ANY valid Area 0 coverage: textbook per-link `network 10.60.250.0 0.0.0.3 area 0`, summary `network`,
  // interface-mode `ip ospf 1 area 0`, or Junos/Aruba per-interface OSPF — while rejecting bogus `network 1.1.1.1 area 9`!
  const oaNum=(v:unknown)=>typeof v==='number'?v:v&&typeof v==='object'&&'area' in v?Number((v as {area:number}).area):undefined;
  const lNets=ln.ospf?.networks??[];
  const inArea0=(ip:string,ifOa?:unknown)=>oaNum(ifOa)===0||lNets.some(lw=>lw.area===0&&wildcardMatch(ip,lw.net,lw.wildcard));
  const wantIfs=Object.entries(tn.ifaces??{}).filter(([,c])=>c.ip&&c.routed&&tn.ospf!.networks.some(tw=>wildcardMatch(c.ip!,tw.net,tw.wildcard)));
  const wantSvis=Object.entries(tn.svis??{}).filter(([,s])=>s.ip&&tn.ospf!.networks.some(tw=>wildcardMatch(s.ip!,tw.net,tw.wildcard)));
  const wantLo=tn.loopbacks?.['0']?.ip&&tn.ospf.networks.some(tw=>wildcardMatch(tn.loopbacks!['0'].ip!,tw.net,tw.wildcard))?tn.loopbacks['0'].ip:undefined;
  const ifsOk=wantIfs.every(([p,c])=>inArea0(c.ip!,(ln.ifaces?.[p] as {ospfArea?:unknown}|undefined)?.ospfArea));
  const svisOk=wantSvis.every(([v,s])=>inArea0(s.ip!,(ln.svis?.[v] as {ospfArea?:unknown}|undefined)?.ospfArea));
  const loOk=!wantLo||inArea0(wantLo,(ln.loopbacks?.['0'] as {ospfArea?:unknown}|undefined)?.ospfArea);
  checks.push({label:`OSPF Area 0 (RID ${tn.ospf.routerId??'set'})`,ok:Boolean(ln.ospf&&ridOk&&defOk&&ifsOk&&svisOk&&loOk)});
 }
 if(tn.routes?.length){
  const hit=tn.routes.filter(r=>(ln.routes??[]).some(x=>x.prefix===r.prefix&&x.mask===r.mask&&x.nextHop===r.nextHop)).length;
  checks.push({label:`Default / static routes (${hit}/${tn.routes.length})`,ok:hit===tn.routes.length});
 }
 if(tn.nat?.overload){
  const natIfs=Object.entries(tn.ifaces??{}).filter(([,c])=>c.nat);
  const ifsOk=natIfs.every(([p,c])=>ln.ifaces?.[p]?.nat===c.nat);
  checks.push({label:'NAT/PAT overload',ok:Boolean(ln.nat?.overload?.acl&&ln.nat?.overload?.iface&&ifsOk)});
 }

 // Mod 9 (Cisco): GUEST-ONLY ACL (must deny before permit — reject blanket `permit ip any any` first!) + NTP/Syslog
 if(tn.acls?.['GUEST-ONLY']){
  const rules=ln.acls?.['GUEST-ONLY']?.rules??[];
  const denyIdx=rules.findIndex(r=>r.action==='deny');
  const permitIdx=rules.findIndex(r=>r.action==='permit');
  const orderOk=denyIdx>=0&&permitIdx>denyIdx;
  const bound=(ln.svis?.['30'] as {aclIn?:string}|undefined)?.aclIn==='GUEST-ONLY';
  checks.push({label:'GUEST-ONLY ACL defined & bound to Vlan30',ok:Boolean(orderOk&&bound)});
 }
 if(tn.services?.ntp?.servers?.length){
  checks.push({label:`NTP server (${tn.services.ntp.servers[0]})`,ok:Boolean(ln.services?.ntp?.servers?.includes(tn.services.ntp.servers[0]))});
 }
 if(tn.services?.syslog?.hosts?.length){
  checks.push({label:`Syslog collector (${tn.services.syslog.hosts[0]})`,ok:Boolean(ln.services?.syslog?.hosts?.includes(tn.services.syslog.hosts[0]))});
 }

 void moduleIdx;
 return checks;
}

/** Ordered hands-on tasks for `moduleIdx` of `trackId`: Device #1 by hand, twin #2 via Load & tweak. */
export function bootcampModuleTasks(trackId:BootcampTrackId,moduleIdx:number,liveBoard:Board):BootcampTask[]{
 const spec=bootcampTrack(trackId);if(!spec)return [];
 const mod=spec.modules[moduleIdx];if(!mod)return [];
 const targetBoard=bootcampStageBoard(trackId,moduleIdx);

 return mod.focusDevices.flatMap<BootcampTask>(name=>{
  const td=targetBoard.devices.find(d=>d.name===name);
  if(!td)return [];
  const live=at(liveBoard,td.id);
  const checks=checkBootcampDevice(live,td,moduleIdx);
  const done=checks.length>0&&checks.every(c=>c.ok);
  const peer=suggestCloneSource(targetBoard.devices,td);
  const mode:'by-hand'|'clone'=peer?'clone':'by-hand';
  const edgeNote=spec.brand==='aruba'&&td.kind==='router'?' (Cisco C8300 edge router)':'';
  const title=mode==='clone'?`Load & tweak ${peer!.name} → ${td.name}${edgeNote}`:`Configure ${td.name}${edgeNote} by hand`;
  const say=mode==='clone'
   ?`Load ${peer!.name}’s running config into ${td.name}’s Paste config box, tweak hostname and ${td.name}-specific IPs/priorities, and run it.`
   :`Configure ${td.name} in the bottom CLI for ${mod.title.replace(/^\d+\.\s*/,'')}.`;
  return [{
   deviceId:td.id,deviceName:td.name,role:td.kind,mode,
   cloneFromId:peer?.id,cloneFromName:peer?.name,
   title,say,target:td,checks,done,
  }];
 });
}

/** Apply the target configuration of `moduleIdx` onto one specific device (preserving all other devices). */
export function applyBootcampDevice(trackId:BootcampTrackId,moduleIdx:number,cur:Board,deviceId:string):Board{
 const target=bootcampStageBoard(trackId,moduleIdx),td=at(target,deviceId);
 if(!td)return cur;
 return {
  ...cur,
  devices:cur.devices.map(d=>{
   if(d.id!==deviceId)return d;
   const {portProfiles:_pp,...base}=d;
   return {...base,name:td.name,disabled:[...td.disabled],...(td.kind==='switch'&&td.portProfiles?{portProfiles:structuredClone(td.portProfiles)}:{}),net:structuredClone(td.net??{})};
  }),
  bootcamp:{trackId,moduleIdx},
 };
}

/** Apply the target configuration of `moduleIdx` onto every focus device of that module. */
export function applyBootcampModule(trackId:BootcampTrackId,moduleIdx:number,cur:Board):Board{
 const spec=bootcampTrack(trackId),mod=spec?.modules[moduleIdx];
 if(!mod)return cur;
 const target=bootcampStageBoard(trackId,moduleIdx);
 let b=cur;
 for(const name of mod.focusDevices){
  const td=target.devices.find(d=>d.name===name);
  if(td)b=applyBootcampDevice(trackId,moduleIdx,b,td.id);
 }
 return {...b,bootcamp:{trackId,moduleIdx}};
}

/** Jump straight to any module `targetModuleIdx`:
    - `targetModuleIdx === 0` returns a clean blank rack,
    - `targetModuleIdx > 0` pre-configures Modules `0 .. targetModuleIdx - 1` cleanly as the baseline and opens `targetModuleIdx` ready for hands-on CLI practice! */
export function bootcampJumpTo(trackId:BootcampTrackId,targetModuleIdx:number):Board{
 if(targetModuleIdx<=0)return startBootcamp(trackId);
 const prev=bootcampStageBoard(trackId,targetModuleIdx-1);
 return {...prev,bootcamp:{trackId,moduleIdx:targetModuleIdx}};
}

/** Move the active bootcamp pointer to `nextModuleIdx` WITHOUT overwriting any of the learner's existing device configs! */
export function bootcampAdvanceModule(cur:Board,trackId:BootcampTrackId,nextModuleIdx:number):Board{
 const spec=bootcampTrack(trackId);
 const clamped=spec?Math.max(0,Math.min(spec.modules.length-1,nextModuleIdx)):nextModuleIdx;
 return {...cur,bootcamp:{trackId,moduleIdx:clamped}};
}

/** Run the live end-to-end verification tests for `moduleIdx` on `liveBoard` (including link-cut LACP, STP root, OSPF FULL neighbours, power-off failover & ACL blocks). */
export function runBootcampVerifies(trackId:BootcampTrackId,moduleIdx:number,liveBoard:Board):BootcampVerifyResult[]{
 const spec=bootcampTrack(trackId),mod=spec?.modules[moduleIdx];
 if(!mod)return [];
 const rt=createNetRuntime();
 return mod.verifies.map(v=>{
  let testBoard=liveBoard;
  if(v.powerOff){
   testBoard={...testBoard,devices:testBoard.devices.map(d=>d.name===v.powerOff?{...d,power:false}:d)};
  }
  if(v.cutLinks?.length){
   const cutPairs=v.cutLinks.map(([a,b])=>[testBoard.devices.find(d=>d.name===a)?.id,testBoard.devices.find(d=>d.name===b)?.id]);
   testBoard={...testBoard,cables:testBoard.cables.filter(c=>!cutPairs.some(([a,b])=>a&&b&&((c.a.device===a&&c.b.device===b)||(c.a.device===b&&c.b.device===a))))};
  }
  const src=testBoard.devices.find(d=>d.name===v.from);
  if(!src)return {id:v.id,label:v.label,ok:false,detail:`Device ${v.from} is missing from the board.`};
  if(v.kind==='stp-root'){
   const wantPrio=Number(v.to)||24576;
   const st=rt.stp(testBoard);
   const rootFor10=st.rootBridge[10]??st.rootBridge[1];
   const myPrio=src.net?.stpVlan?.['10']??src.net?.stp?.priority??32768;
   const isRoot=rootFor10===src.id&&myPrio===wantPrio;
   const curRootName=testBoard.devices.find(d=>d.id===rootFor10)?.name??rootFor10??'unknown';
   return {id:v.id,label:v.label,ok:isRoot,detail:isRoot?`Confirmed: ${src.name} is elected Root Bridge for VLAN 10–99 (priority ${myPrio}).`:`Root Bridge for VLAN 10 is ${curRootName} (${src.name} priority is ${myPrio}, target ${wantPrio}).`};
  }
  if(v.kind==='ospf-nbrs'){
   const minCount=Number(v.to)||2;
   const nbrs=rt.ospfNeighbors(testBoard,src.id).filter(n=>/FULL/i.test(n.state));
   const ok=nbrs.length>=minCount;
   return {id:v.id,label:v.label,ok,detail:ok?`${src.name} has ${nbrs.length} FULL OSPF Area 0 neighbour(s): ${nbrs.map(n=>n.routerId).join(', ')}.`:`${src.name} has only ${nbrs.length}/${minCount} FULL OSPF neighbour(s) — check Area 0 networks, /30 links and router-IDs.`};
  }
  const dstDev=testBoard.devices.find(d=>d.name===v.to);
  const a=ask(testBoard,src.id,dstDev?dstDev.id:v.to);
  const ok=v.expect==='reach'?a.yes:!a.yes;
  return {id:v.id,label:v.label,ok,detail:a.say};
 });
}

/** True when every device in the track's module `idx` passes its checks on `liveBoard`. */
export function isBootcampModuleDone(trackId:BootcampTrackId,moduleIdx:number,liveBoard:Board):boolean{
 const tasks=bootcampModuleTasks(trackId,moduleIdx,liveBoard);
 return tasks.length>0&&tasks.every(t=>t.done);
}

/** All learner devices on the target board at `moduleIdx` for the Commands tab (with cloneFrom peer links). */
export function bootcampCommandDevices(trackId:BootcampTrackId,moduleIdx:number,liveBoard:Board){
 const target=bootcampStageBoard(trackId,moduleIdx);
 const spec=bootcampTrack(trackId),mod=spec?.modules[moduleIdx];
 const focusOrder=new Map((mod?.focusDevices??[]).map((n,i)=>[n,i]));
 const liveSet=new Set(liveBoard.devices.map(d=>d.id));
 return target.devices
  .filter(isBootcampLearnerDevice)
  .sort((a,b)=>(focusOrder.get(a.name)??99)-(focusOrder.get(b.name)??99)||a.name.localeCompare(b.name))
  .map(td=>{
   const live=at(liveBoard,td.id);
   const checks=checkBootcampDevice(live,td,moduleIdx);
   const peer=suggestCloneSource(target.devices,td);
   const peerLive=peer?at(liveBoard,peer.id):undefined;
   const peerReady=Boolean(peerLive&&deviceCommandBook(peerLive).sections.reduce((n,s)=>n+s.lines.length,0)>=2);
   return {
    id:td.id,name:td.name,role:td.kind,device:td,
    placed:liveSet.has(td.id),
    done:checks.length>0&&checks.every(c=>c.ok),
    ...(peer&&peerReady?{cloneFrom:{id:peer.id,name:peer.name}}:undefined),
   };
  });
}
