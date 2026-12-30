/* Multi-Brand Live Bootcamp Engine (v80):
   - Generates per-device tasks for the active module (Device #1 by hand, twin #2 Load & tweak),
   - Evaluates live checks against bootcampStageBoard(trackId, moduleIdx),
   - Computes delta commands for the current module (with full-device fallback),
   - Supports "Start at any module" checkpointing (pre-configures 0..k-1, leaves k blank for hands-on reps),
   - Runs live end-to-end verification tests (pings, HSRP/VRRP failover with CORE-SW1 off, WAN failover with R1 off, ACL blocks). */
import {at,type Board,type Device} from '../board.ts';
import {flavorOf} from '../cli/common.ts';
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

 // Mod 0: Hostname, domain, local admin & SSH (Arista EOS enables SSH by default and configures `dns domain`)
 checks.push({label:`Hostname (${target.name})`,ok:live?.name===target.name});
 if(tn.users?.length)checks.push({label:'Local admin user configured',ok:Boolean(ln.users?.length)});
 if(flavorOf(target)==='eos'&&tn.domain)checks.push({label:`DNS domain (${tn.domain})`,ok:ln.domain===tn.domain});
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
   const hh=tHsrp.filter(([v,s])=>Object.entries(s.standby??{}).every(([k,h])=>{
    const lh=ln.svis?.[v]?.standby?.[k];
    return Boolean(lh&&lh.ip===h.ip&&(lh.priority??100)===(h.priority??100));
   })).length;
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
  const netOk=(ln.ospf?.networks?.length??0)>0;
  checks.push({label:`OSPF Area 0 (RID ${tn.ospf.routerId??'set'})`,ok:Boolean(ln.ospf&&ridOk&&defOk&&netOk)});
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

 // Mod 9 (Cisco): GUEST-ONLY ACL + NTP/Syslog
 if(tn.acls?.['GUEST-ONLY']){
  const lAcl=ln.acls?.['GUEST-ONLY'];
  const hasDeny=Boolean(lAcl?.rules?.some(r=>r.action==='deny'));
  const hasPermit=Boolean(lAcl?.rules?.some(r=>r.action==='permit'));
  const bound=(ln.svis?.['30'] as {aclIn?:string}|undefined)?.aclIn==='GUEST-ONLY';
  checks.push({label:'GUEST-ONLY ACL defined & bound to Vlan30',ok:Boolean(hasDeny&&hasPermit&&bound)});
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
  const title=mode==='clone'?`Load & tweak ${peer!.name} → ${td.name}`:`Configure ${td.name} by hand`;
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

/** Run the live end-to-end verification tests for `moduleIdx` on `liveBoard` (including power-off failover tests on a scratch copy). */
export function runBootcampVerifies(trackId:BootcampTrackId,moduleIdx:number,liveBoard:Board):BootcampVerifyResult[]{
 const spec=bootcampTrack(trackId),mod=spec?.modules[moduleIdx];
 if(!mod)return [];
 return mod.verifies.map(v=>{
  const testBoard=v.powerOff
   ?{...liveBoard,devices:liveBoard.devices.map(d=>d.name===v.powerOff?{...d,power:false}:d)}
   :liveBoard;
  const src=testBoard.devices.find(d=>d.name===v.from);
  const dstDev=testBoard.devices.find(d=>d.name===v.to);
  if(!src)return {id:v.id,label:v.label,ok:false,detail:`Device ${v.from} is missing from the board.`};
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
