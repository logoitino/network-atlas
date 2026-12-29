/* Hands-on "Build from scratch" mode for Real Places (v78):
   Each stage places the real gear unconfigured (physical racks, optics and cables staged so the learner
   builds CLI muscle memory), walks through Device #1 by hand, then teaches the real-life rollout habit
   of loading & tweaking that config onto Device #2, #3, #4… with live checks against the target stage. */
import {at,type Board,type Device} from '../board.ts';
import type {PlaceId,StageId} from './types.ts';
import {place} from './specs.ts';
import {STAGE_IDS,fullPlace,stageBoard} from './build.ts';

export type TaskCheck={label:string;ok:boolean};
export type PlaceTask={
 deviceId:string;deviceName:string;role:string;
 /** 'by-hand' for the first device of a kind; 'clone' for twins & additional floor/department switches */
 mode:'by-hand'|'clone';
 cloneFromId?:string;cloneFromName?:string;
 title:string;say:string;
 target:Device;
 checks:TaskCheck[];
 done:boolean;
};

/** Configurable infrastructure devices in a Place (ISP & endpoints/servers are pre-staged; learners configure the building & DC gear). */
const isLearnerInfra=(d:Device)=>d.name!=='ISP'&&(d.kind==='switch'||d.kind==='router'||d.kind==='firewall');

/** Strip a target infrastructure device's network config to factory-fresh while keeping physical hardware, rack, position and optics. */
export function blankInfraDevice(target:Device):Device{
 const baseNet=target.kind==='router'||target.kind==='firewall'?{ipRouting:true}:{};
 return {...target,portProfiles:{},net:baseNet};
}

/** Advance a Place board to `nextStage` in Hands-on mode: preserves everything the learner already configured,
    stages new endpoints/servers/ISP ready to test, and drops new switches/routers/firewalls unconfigured for CLI reps. */
export function stageUnconfigured(id:PlaceId,cur:Board,nextStage:StageId):Board{
 const target=stageBoard(id,nextStage);
 const have=new Map(cur.devices.map(d=>[d.id,d]));
 const devices=target.devices.map(td=>{
  const old=have.get(td.id);
  if(old)return old; // keep the learner's own live configuration on already-placed devices
  return isLearnerInfra(td)?blankInfraDevice(td):td;
 });
 const existingCables=new Set(cur.cables.map(c=>c.id));
 const cables=[...cur.cables,...target.cables.filter(c=>!existingCables.has(c.id))];
 const existingRacks=new Set(cur.racks.map(r=>r.id));
 const racks=[...cur.racks,...target.racks.filter(r=>!existingRacks.has(r.id))];
 return {...cur,devices,cables,racks,sites:target.sites,place:{id,stage:nextStage}};
}

/** Apply the stage's finished target config to one specific device (optional assist without leaving Hands-on mode). */
export function applyPlaceTask(id:PlaceId,stage:StageId,cur:Board,deviceId:string):Board{
 const target=stageBoard(id,stage),td=at(target,deviceId);
 if(!td)return cur;
 return {...cur,devices:cur.devices.map(d=>d.id===deviceId?{...d,name:td.name,portProfiles:structuredClone(td.portProfiles??{}),net:structuredClone(td.net??{})}:d)};
}

/** Live checks comparing the learner's device `live` against its stage target `target`. */
export function checkDeviceAgainstTarget(live:Device|undefined,target:Device):TaskCheck[]{
 const checks:TaskCheck[]=[];
 const ln=live?.net??{},tn=target.net??{};
 // 1. VLANs
 const tVlans=Object.keys(tn.vlans??{}).filter(v=>v!=='1');
 if(tVlans.length){
  const lVlans=new Set(Object.keys(ln.vlans??{}));
  const hit=tVlans.filter(v=>lVlans.has(v)).length;
  checks.push({label:`VLANs (${hit}/${tVlans.length})`,ok:hit===tVlans.length});
 }
 // 2. Trunks / EtherChannel
 const tTrunks=Object.entries(target.portProfiles??{}).filter((e):e is [string,{mode:'trunk';allowed:number[]}]=>e[1].mode==='trunk');
 if(tTrunks.length){
  const hit=tTrunks.filter(([p,pf])=>{const l=live?.portProfiles?.[p];return l?.mode==='trunk'&&pf.allowed.every(v=>l.allowed.includes(v));}).length;
  checks.push({label:`Trunk uplinks (${hit}/${tTrunks.length})`,ok:hit===tTrunks.length});
 }
 const tPc=Object.entries(tn.ifaces??{}).filter(([,c])=>c.channelGroup);
 if(tPc.length){
  const hit=tPc.filter(([p,c])=>ln.ifaces?.[p]?.channelGroup?.id===c.channelGroup?.id).length;
  checks.push({label:`LACP Port-channel (${hit}/${tPc.length})`,ok:hit===tPc.length});
 }
 // 3. Access ports in department VLAN
 const tAcc=Object.entries(target.portProfiles??{}).filter((e):e is [string,{mode:'access';vlan:number}]=>e[1].mode==='access'&&e[1].vlan>1);
 if(tAcc.length){
  const hit=tAcc.filter(([p,pf])=>{const l=live?.portProfiles?.[p];return l?.mode==='access'&&l.vlan===pf.vlan;}).length;
  checks.push({label:`Access ports (${hit}/${tAcc.length})`,ok:hit===tAcc.length});
 }
 // 4. Loopback0 & routed interface IPs
 const tLo=tn.loopbacks?.['0']?.ip;
 if(tLo)checks.push({label:`Loopback0 (${tLo})`,ok:ln.loopbacks?.['0']?.ip===tLo});
 const tIfIps=Object.entries(tn.ifaces??{}).filter(([,c])=>c.ip);
 if(tIfIps.length){
  const hit=tIfIps.filter(([p,c])=>ln.ifaces?.[p]?.ip===c.ip).length;
  checks.push({label:`Routed interface IPs (${hit}/${tIfIps.length})`,ok:hit===tIfIps.length});
 }
 // 5. SVIs & HSRP
 const tSvis=Object.entries(tn.svis??{}).filter(([,s])=>s.ip);
 if(tSvis.length){
  const hit=tSvis.filter(([v,s])=>ln.svis?.[v]?.ip===s.ip).length;
  checks.push({label:`SVI gateways (${hit}/${tSvis.length})`,ok:hit===tSvis.length});
  const tHsrp=tSvis.filter(([,s])=>s.standby&&Object.keys(s.standby).length);
  if(tHsrp.length){
   const hh=tHsrp.filter(([v,s])=>Object.entries(s.standby??{}).every(([k,h])=>ln.svis?.[v]?.standby?.[k]?.ip===h.ip)).length;
   checks.push({label:`HSRP virtual IPs (${hh}/${tHsrp.length})`,ok:hh===tHsrp.length});
  }
 }
 // 6. Routing (OSPF, default route, NAT)
 if(tn.ospf){
  const ok=Boolean(ln.ospf&&ln.ospf.routerId===tn.ospf.routerId&&ln.ospf.networks.length>0&&(!tn.ospf.defaultOriginate||ln.ospf.defaultOriginate));
  checks.push({label:`OSPF (router-id ${tn.ospf.routerId??'set'})`,ok});
 }
 if(tn.routes?.length){
  const hit=tn.routes.filter(r=>(ln.routes??[]).some(x=>x.prefix===r.prefix&&x.mask===r.mask&&x.nextHop===r.nextHop)).length;
  checks.push({label:`Default / static routes (${hit}/${tn.routes.length})`,ok:hit===tn.routes.length});
 }
 if(tn.nat?.overload){
  checks.push({label:'Internet NAT overload',ok:Boolean(ln.nat?.overload?.acl&&ln.nat?.overload?.iface)});
 }
 if(tn.defaultGateway){
  checks.push({label:`Default gateway (${tn.defaultGateway})`,ok:ln.defaultGateway===tn.defaultGateway});
 }
 // 7. DHCP pools
 if(tn.dhcpPools?.length){
  const hit=tn.dhcpPools.filter(p=>(ln.dhcpPools??[]).some(x=>x.name===p.name&&x.network===p.network)).length;
  checks.push({label:`DHCP pools (${hit}/${tn.dhcpPools.length})`,ok:hit===tn.dhcpPools.length});
 }
 // 8. IPsec tunnels
 if(tn.vpn?.ipsec?.length){
  const hit=tn.vpn.ipsec.filter(t=>(ln.vpn?.ipsec??[]).some(x=>x.name===t.name&&x.tunnelIp?.ip===t.tunnelIp?.ip&&x.peer===t.peer)).length;
  checks.push({label:`IPsec tunnel (${hit}/${tn.vpn.ipsec.length})`,ok:hit===tn.vpn.ipsec.length});
 }
 // 9. Security ACLs
 const tAcls=Object.keys(tn.acls??{}).filter(k=>k!=='NAT');
 if(tAcls.length){
  const hit=tAcls.filter(k=>Boolean(ln.acls?.[k]?.rules?.length)).length;
  checks.push({label:`Security ACLs (${hit}/${tAcls.length})`,ok:hit===tAcls.length});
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
 // Put EDGE-1 before EDGE-2, CORE-1 before CORE-2, first dept switch before the rest
 const rank=(d:Device)=>d.name==='EDGE-1'?0:d.name==='EDGE-2'?1:d.name==='CORE-1'?2:d.name==='CORE-2'?3:d.name==='DC-EDGE'?4:d.name==='DC-FW'?5:d.name==='DC-SW'?6:10;
 devs.sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name,undefined,{numeric:true}));

 const firstDeptSw=target.devices.find(d=>d.kind==='switch'&&d.name.startsWith('SW-')&&isLearnerInfra(d));
 const edge1=byId(target,full.edge[0]),core1=byId(target,full.cores[0]);

 return devs.map((td,idx)=>{
  const live=at(board,td.id);
  const checks=checkDeviceAgainstTarget(live,td);
  const done=checks.length>0&&checks.every(c=>c.ok);
  let mode:'by-hand'|'clone'='by-hand',cloneFrom:Device|undefined;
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
   else if(td.name==='DC-FW'){title='Configure DC-FW by hand';say='Set up the data-center firewall: inside/outside IPs, OSPF and the TO-SERVERS access list allowing HTTPS (443) from the building.';}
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
