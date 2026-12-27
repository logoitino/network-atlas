/* Network planner ("suggestive builder"): ask a few questions, get a realistic, explained design for a
   home, small business, commercial building, enterprise campus or data center — with a bill of
   materials, VLAN/IP plan, cabling plan, configuration steps and a fully cabled and configured board
   that is verified by DHCP and ping on a fresh simulation runtime. */
import {designWifi,attachUnifi} from './wifi.ts';
import {seatCabledOptics} from '../opticsSeat.ts';
import {unifiRole} from '../cli/unifi.ts';
import {addDcSite,adoptBoardRacks} from '../dc/model.ts';
import {planHome,planSmall,planCampus,type Draft} from './campus.ts';
import {planDataCenter} from './dc.ts';
import {verify,verifyChecks,leaseAll,type Check} from './verify.ts';
import {layoutBoard} from './layout.ts';
import {buildGuide,factoryReset} from './guide.ts';
import {addrOf} from './verify.ts';
export {buildGuide,factoryReset,factoryName,applyGuide,applyRemaining,stepFor,runChecks,configurableByCli,PHASE_ORDER,type BuildStep,type BuildPhase} from './guide.ts';
import {recommendEquipment,requestToRequirements} from './advisor.ts';
export {recommendEquipment,requestToRequirements,planRequirementsQuestions,modelSpec,type RecRequest,type RecItem,type Recommendation,type ModelSpec} from './advisor.ts';
export {layoutBoard,overlaps} from './layout.ts';
import {withBoardCache} from '../hardware.ts';
import {scenarioBuilder} from './scenarios/build.ts';
import {defaultRequest,PLAN_QUESTIONS,TIERS,type NetworkTier,type Plan,type PlanItem,type PlanQuestion,type PlanRequest} from './types.ts';
import type {Board} from '../board.ts';
import {flavorOf,mask2len} from '../cli/common.ts';
import {runningConfig} from '../cli/ios.ts';
import {junosSet} from '../cli/junos.ts';
import {ROLE_STYLE,deviceRole} from '../roles.ts';
import {powerProfile} from '../power.ts';
import {deviceModelLabel} from '../references.ts';
import {moduleOfPort,moduleSlots} from '../anatomy.ts';
import {psuBays} from '../hardware.ts';
import {restrictState,RESTRICT_OS,protectMgmtAcl,PROTECT_MGMT_ACL} from '../net/mgmtAccess.ts';

export {defaultRequest,PLAN_QUESTIONS,TIERS};
export {SCENARIOS,SCENARIO_INFO,SCENARIO_IDS,scenarioInfo,type ScenarioId,type ScenarioInfo} from './scenarios/index.ts';
export {planScenario,scenarioPlan} from './scenarios/build.ts';
import {registerPlanner} from './scenarios/build.ts';
export type {NetworkTier,Plan,PlanItem,PlanQuestion,PlanRequest};
export {suggestionsFor,guessTier,isUnconfiguredBuild,type PlannerSuggestion} from './suggest.ts';

const TIER_SET=new Set<NetworkTier>(['home','small-business','commercial','enterprise','data-center']);
/** Fill missing fields from the tier defaults and clamp numbers to sane ranges. */
export function normalizeRequest(req:Partial<PlanRequest>&{tier:NetworkTier}):PlanRequest{
 const tier=TIER_SET.has(req.tier)?req.tier:'small-business',base=defaultRequest(tier);
 const r:PlanRequest={...base,...Object.fromEntries(Object.entries(req).filter(([,v])=>v!==undefined)),tier} as PlanRequest;
 const n=(v:unknown,lo:number,hi:number,d:number)=>{const x=Number(v);return Number.isFinite(x)?Math.min(hi,Math.max(lo,Math.round(x))):d;};
 r.users=n(r.users,tier==='data-center'?0:1,20000,base.users);
 r.wiredDevices=n(r.wiredDevices??r.users,0,20000,r.users);
 r.cameras=n(r.cameras??0,0,2000,0);r.servers=n(r.servers,0,500,base.servers);r.sites=n(r.sites??1,1,20,1);
 r.racks=n(r.racks??4,1,40,4);r.serversPerRack=n(r.serversPerRack??8,1,40,8);r.east_west_gbps=n(r.east_west_gbps??0,0,1_000_000,0);
 if(!['none','basic','high'].includes(r.redundancy))r.redundancy=base.redundancy;
 return r;
}

/** `unconfigured`: devices placed and cabled with factory configs (hosts on DHCP), to build from scratch with `plan.buildGuide`. */
export function planNetwork(input:PlanRequest,opts:{unconfigured?:boolean}={}):Plan{
 const req=normalizeRequest(input);
 let dr:Draft,extra:(b:Board)=>Check[]=()=>[];
 const sc=req.scenario?scenarioBuilder(req.scenario):undefined;
 if(sc){const d=sc(req);dr=d;if('extra' in d)extra=(d as {extra:(b:Board)=>Check[]}).extra;}
 else switch(req.tier){
  case 'home':dr=planHome(req);break;
  case 'small-business':dr=planSmall(req);break;
  case 'commercial':dr=planCampus(req,false);break;
  case 'enterprise':dr=planCampus(req,true);break;
  case 'data-center':{const d=planDataCenter(req);dr=d;extra=d.extra;break;}
 }
 seatCabledOptics(dr.k.b); /* every cabled SFP-family cage gets its transceiver seated explicitly */
 enableDns(dr.k.b);{const {nets,dmz,byHost}=secureMgmt(dr.k.b,req.tier);if(nets.length&&guardMgmtVlan(dr.k.b))dr.config.push('Management VLAN: on each gateway, `PROTECT-MGMT` (inbound on the gateway interfaces that serve users; a policy on FortiGate / PAN-OS) keeps the user networks out of VLAN 99, so a user PC cannot even reach a switch\'s management address; server networks and VLAN 99 itself are not filtered. To practise from a PC, admit its address there: a refused ping shows the gateway\'s line.');if(nets.length)dr.config.push(`Management access: ${byHost?`no management network is drawn, so only the networks where the admins' servers live (${nets.join(', ')}: servers that offer a service, with no user in the network) may log in`:`only the management and server networks (${nets.join(', ')}) may log in`}. IOS: \`ip access-list standard MGMT-SSH\` + \`access-class MGMT-SSH in\` on the VTY lines; NX-OS: \`access-class MGMT-SSH in\` under \`line vty\`; EOS: \`ip access-group MGMT-SSH in\` under \`management ssh\`; AOS-CX: \`apply access-list ip MGMT-SSH control-plane vrf default\`; Junos: filter MGMT-SSH on lo0; FortiOS: trusted hosts on the admin account.${dr.k.b.devices.some(d=>flavorOf(d)==='panos'&&(d.net as {panosPermittedIps?:string[]}|undefined)?.panosPermittedIps?.length)?' PAN-OS: `set deviceconfig system permitted-ip` limits only the MGT (management) port, so it does not restrict the data interfaces where this lab reaches the firewall (only the permitted-ip list of an interface management profile on them would, and the plan sets none).':''} To practise from a PC, admit its address: a refused SSH shows the line on that device's OS (or use the console).${dmz.length?` The DMZ (${dmz.join(', ')}) is left out on purpose: its servers are published to the internet, so one that is broken into must not be able to log in to the network.`:''}`);}defaultLast(dr.k.b);designWifi(dr.k.b,req,dr.vlans);arubaRouting(dr.k.b);
 // UniFi: the gateway hosts the UniFi Network site; home / SMB designs are the compiled site, larger ones carry it as the controller view
 let v:ReturnType<typeof verify>|undefined;
 if(dr.k.b.devices.some(d=>unifiRole(d)==='gateway')){
  if(req.tier==='home'||req.tier==='small-business'||req.tier==='commercial'){const c=attachUnifi(dr.k.b,req,dr.vlans,true);const dh=dr.dhcp.filter(id=>c.board.devices.find(d=>d.id===id)?.net?.host?.mode!=='static');const t=verify(layoutBoard(c.board),dh,dr.probes,extra);
   if(t.checks.every(x=>x.ok)){v=t;dr.dhcp=dh;dr.config.push('UniFi Network: networks, Wi-Fi and port profiles compiled from the site on the gateway.');}else dr.warnings.push(`UniFi site compile did not pass every check (${t.checks.filter(x=>!x.ok).map(x=>x.label).join('; ')}); the design keeps the planner configuration and stores the site for the UniFi Network screen.`);}
  if(!v){const a=attachUnifi(dr.k.b,req,dr.vlans,false);dr.k.b=a.board;}
 }
 // install PSUs and mark the configs saved before verification, so the whole tail of the pipeline (checks, guide,
 // BOM) asks about ONE board and the engine builds its topology once instead of once per board version
 // PSUs go in before verification so the whole tail of the pipeline asks about one board (the engine then builds
 // its topology once); the startup snapshot still comes last, after the leases and checks have run
 // The pipeline settles the board once and then asks every question about that one board: PSUs in, leases taken,
 // configs saved — after which the checks and the build guide share a single topology instead of rebuilding per step.
 let leased:{ok:number;failed:string[]}|undefined;
 if(!v){const laid=layoutBoard(dr.k.b);const ready=req.redundancy==='none'?laid:withBoardCache(laid,()=>installPsus(laid));
  const l=leaseAll(ready,dr.dhcp);leased={ok:l.ok,failed:l.failed};
  const saved=markSaved(l.board);
  v={board:saved,checks:verifyChecks(saved,{dhcp:dr.dhcp,lease:l},dr.probes,extra)};}
 let board=leased?v.board:markSaved(v.board); // the UniFi path above still returns an unsaved board
 if(req.tier==='data-center')board=dcFloor(board);
 const probeIps=dr.probes.map(p=>({label:p.label,from:p.from,expect:p.expect,ip:typeof p.to==='string'?p.to:addrOf(board,p.to.dev),...(typeof p.to!=='string'&&board.devices.find(d=>d.id===(p.to as {dev:string}).dev)?.net?.host?.mode==='dhcp'?{target:board.devices.find(d=>d.id===(p.to as {dev:string}).dev)!.name}:{})}));
 const guide=buildGuide(board,probeIps);
 return {title:dr.title,summary:dr.summary,topology:dr.topology,rationale:dr.rationale,bom:completeBom([...dr.k.bom.values()],board),vlans:dr.vlans,cabling:[...dr.k.cabling.values()],config:dr.config,warnings:[...new Set(dr.warnings)],scale:dr.scale,board:opts.unconfigured?factoryReset(board):board,checks:v.checks,buildGuide:guide,...(opts.unconfigured?{unconfigured:true}:{}),equipment:recommendEquipment(requestToRequirements(req)),layoutHint:req.tier==='data-center'?'racks':'rows'};
}

/** Out-of-the-box name resolution: every DNS server handed out by DHCP answers (local records) and forwards
   unknown names to the internet resolver (8.8.8.8 on the ISP node), like a home router / Windows DNS forwarder. */
/** Data center: create the data-center Site with its floor plan and adopt the built racks into it (Data Center view). */
function dcFloor(b:Board):Board{
 try{const r=addDcSite(b,'Data center',{rowsPerHall:1,racksPerRow:1,maxBoardRacks:0,containment:'hot'});const x=adoptBoardRacks(r.board,r.siteId);
  return {...x,racks:x.racks.map(k=>k.site?k:{...k,site:r.siteId})};}catch{return b;}
}
function enableDns(b:Board){
 const owns=(ip:string)=>b.devices.find(d=>{const n=d.net;if(!n)return false;return Object.values(n.ifaces??{}).some(f=>f.ip===ip||Object.values(f.sub??{}).some(x=>x.ip===ip))||Object.values(n.svis??{}).some(x=>x.ip===ip)||Object.values(n.loopbacks??{}).some(x=>x.ip===ip)||n.host?.ip===ip;});
 const upstream=owns('8.8.8.8')?'8.8.8.8':undefined;
 const servers=new Set<string>();for(const d of b.devices)for(const p of d.net?.dhcpPools??[])if(p.dns)servers.add(p.dns);
 for(const ip of servers){const d=owns(ip);if(!d||ip===upstream)continue;const n=d.net!;n.services={...(n.services??{}),dns:{enabled:true,records:n.services?.dns?.records??[]}};if(upstream&&!(n.nameServers??[]).length)n.nameServers=[upstream];}
}

/** A fresh build is a finished install: running-config is saved to startup-config on every network device. */
export function markSaved(b:Board):Board{
 return {...b,devices:b.devices.map(d=>{if(d.kind!=='switch'&&d.kind!=='router'&&d.kind!=='firewall')return d;const f=flavorOf(d);if(f==='host')return d;
  let startup:string|undefined;try{startup=f==='junos'?junosSet(d).join('\n'):f==='sonic'||f==='iosxr'||f==='ciena'?undefined:runningConfig(d);}catch{startup=undefined;}
  return {...d,net:{...d.net,saved:true,...(startup!==undefined?{startup}:{})}};})};
}
/** Every device on the built map appears in the BOM (quantities never below what is drawn), and modules that the
    cabled ports need (e.g. C9300-NM-8X for SFP+ uplinks, Minipack PIMs) are added. */
function completeBom(bom:PlanItem[],b:Board):PlanItem[]{
 const out=bom.map(x=>({...x}));
 const key=(d:Board['devices'][number])=>String(d.reference??d.modelKey??d.kind);
 const notPurchased=(d:Board['devices'][number])=>deviceRole(d,b)==='internet'||/carrier/i.test(d.name);
 const onMap=new Map<string,Board['devices'][number][]>();for(const d of b.devices){if(notPurchased(d))continue;const k=key(d);(onMap.get(k)??onMap.set(k,[]).get(k)!).push(d);}
 for(const [k,list] of onMap){
  const lines=out.filter(x=>x.modelKey===k),have=lines.reduce((s,x)=>s+x.qty,0),d=list[0];
  if(!lines.length){
   const host=['workstation','phone','ap','server'].includes(d.kind),role=ROLE_STYLE[deviceRole(d,b)].label;
   let powerW:number|undefined;try{powerW=powerProfile(d).typicalW||undefined;}catch{powerW=undefined;}
   out.push({role:host&&d.kind==='workstation'?`${role} (on the map)`:d.kind==='patch'?'Fibre enclosure (riser)':role,kind:d.kind,modelKey:k,label:deviceModelLabel(d),qty:list.length,why:d.kind==='workstation'?'Representative user/camera device drawn on the map; usually already owned, listed so the bill of materials matches the map.':d.kind==='patch'?'Fibre enclosure: terminates the riser/backbone fibre in each IDF and MDF; LC patch cords connect it to the switches.':'Drawn on the map.',...(powerW?{powerW}:{})});
  }else if(have<list.length)lines[0].qty+=list.length-have;
 }
 const carrier=b.devices.filter(notPurchased);
 if(carrier.length&&!out.some(x=>/ISP|carrier/i.test(x.role)))out.push({role:'ISP / carrier equipment (not purchased)',kind:'router',modelKey:'provided-by-carrier',label:carrier.map(d=>d.name).join(', '),qty:carrier.length,why:'Owned by the ISP/carrier; drawn so the design can be tested end to end.'});
 // modules required by cabled ports
 const need=new Map<string,{part:string;text:string;perDevice:number;model:string;users:number}>();
 for(const d of b.devices){const used=new Set<string>();for(const c of b.cables)for(const e of [c.a,c.b])if(e.device===d.id){const m=moduleOfPort(d,e.port);if(m)used.add(m);}
  if(!used.size)continue;const slot=moduleSlots(d).find(x=>used.has(x.slot)||x.slot.replace(/\d+$/,'')===[...used][0].replace(/\d+$/,''));if(!slot||/\(empty\)/i.test(slot.model))continue;
  const mm=slot.model.match(/^(\S+)\s*\((.*)\)$/),k=key(d),prev=need.get(k);need.set(k,{part:mm?mm[1]:slot.model,text:mm?mm[2]:slot.model,perDevice:Math.max(prev?.perDevice??0,used.size),model:k,users:(prev?.users??0)+1});}
 for(const [k,n] of need){const host=out.filter(x=>x.modelKey===k).reduce((s,x)=>s+x.qty,0);if(!host||out.some(x=>x.modelKey===n.part))continue;
  const share=n.users/Math.max(1,b.devices.filter(d=>key(d)===k).length); // only the chassis whose cabled ports sit on the module
  out.push({role:'Uplink / port module',kind:'module',modelKey:n.part,label:`${n.part} (${n.text})`,qty:Math.max(n.users,Math.round(host*share))*n.perDevice,why:`Required: the cabled uplink/optic ports on the ${k} sit on this module (${n.perDevice} per chassis).`});}
 return out;
}

/** Basic/high redundancy ships every PSU bay populated (A and B feeds) on network gear. */
function installPsus(b:Board):Board{
 let changed=false;
 const devices=b.devices.map(d=>{if(d.kind!=='switch'&&d.kind!=='router'&&d.kind!=='firewall')return d;const bays=psuBays(d);if(bays.length<2||bays.every(x=>x.installed))return d;
  changed=true;return {...d,hw:{...d.hw,psus:bays.map(x=>({slot:x.slot,installed:true}))}};});
 // an untouched board keeps its identity, so the engine's topology cache is not thrown away for nothing
 return changed?{...b,devices}:b;
}

/** AOS-CX has no `ip routing` switch: a VLAN interface with an address, a routed port, a static route or a routing
    protocol is what makes it route. Mark such switches as routing in the design so the design and a switch configured
    from its own CLI agree (the CLI sets the same flag when it sees any of those). */
function arubaRouting(b:Board){
 for(const d of b.devices){if(d.kind!=='switch'||flavorOf(d)!=='aruba')continue;const n=d.net;if(!n||n.ipRouting)continue;
  const addressed=Object.values(n.svis??{}).some(x=>x.ip)||Object.values(n.ifaces??{}).some(x=>x.ip)||(n.routes??[]).length>0||Boolean(n.ospf)||Boolean(n.bgp);
  if(addressed)n.ipRouting=true;}
}
/** Management-plane hardening per platform: a local admin everywhere, a domain name (RSA keys need one) and SSH.
    IOS also takes an enable secret; NX-OS and EOS have no enable password at all (the admin role is the privilege),
    so one is never set on them. The DC fabric already sets its own netadmin account. */
/** VLAN 99 (Ian, 2026-12-13: block, and teach allow), as the build plan's PROTECT-MGMT: inbound on every gateway interface that serves users (an SVI on a
    switch that routes several VLANs, a router / firewall sub-interface or LAN port), denying the management networks and permitting the rest. Left out:
    VLAN 99 itself, networks that hold servers and no user host, uplinks (/30 and smaller), the outside interface, interfaces with their own list (checker) */
function guardMgmtVlan(b:Board):boolean{const mg=new Set<string>();const n24=(ip:string)=>ip.replace(/\.\d+$/,'.0');
 for(const d of b.devices){const n=d.net;if(!n)continue;const s99=n.svis?.['99'] as {ip?:string;mask?:string}|undefined;if(s99?.ip&&s99.mask==='255.255.255.0')mg.add(n24(s99.ip));
  for(const i of Object.values(n.ifaces??{}))for(const x of Object.values(i.sub??{}))if((x as {vlan?:number}).vlan===99&&(x as {ip?:string}).ip)mg.add(n24((x as {ip:string}).ip));}
 if(!mg.size)return false;const acl=protectMgmtAcl([...mg].sort());let any=false;
 const hostNet=(kinds:string[])=>new Set(b.devices.filter(d=>kinds.includes(d.kind)&&d.net?.host?.ip).map(d=>n24(d.net!.host!.ip!)));const srvNets=hostNet(['server']),userNets=hostNet(['workstation','phone']); /* DHCP users have no address yet: a network with a DHCP pool serves users too (checker) */
 for(const d of b.devices)for(const p of d.net?.dhcpPools??[])userNets.add(n24(p.network));
 const serves=(ip?:string,mask?:string)=>!!ip&&!!mask&&mask2len(mask)<=29&&!mg.has(n24(ip))&&!(srvNets.has(n24(ip))&&!userNets.has(n24(ip)));
 for(const d of b.devices){const n=d.net;if(!n||!['switch','router','firewall'].includes(d.kind)||/^(ISP|MPLS-PE)/.test(d.name)||['unifi','webui','none'].includes(flavorOf(d))||(n as {fos?:unknown}).fos)continue; /* a FortiOS tree shows and recompiles: a list only in state would be invisible there */
  type L3={ip?:string;mask?:string;aclIn?:string;nat?:string};const tgt:L3[]=[];
  /* a router port cabled to another router, firewall or Layer 3 switch is a transit link, not a user network, whatever its mask (checker) */
  const transit=(id:string,i:L3)=>{const p=Object.entries(n.ifaces??{}).find(([,x])=>x===i)?.[0];const c=b.cables.find(x=>(x.a.device===id&&x.a.port===p)||(x.b.device===id&&x.b.port===p));const peer=c&&b.devices.find(x=>x.id===(c.a.device===id?c.b.device:c.a.device));
   return !!peer&&(peer.kind==='router'||peer.kind==='firewall'||(peer.kind==='switch'&&(!!peer.net?.ipRouting||Object.values(peer.net?.svis??{}).filter(x=>(x as L3).ip).length>=2)));};
  if(Object.values(n.svis??{}).filter(x=>(x as L3).ip).length>=2)for(const x of Object.values(n.svis??{}) as L3[])if(serves(x.ip,x.mask)&&!x.aclIn)tgt.push(x);
  for(const i of Object.values(n.ifaces??{}) as (L3&{sub?:Record<string,L3>})[]){for(const x of Object.values(i.sub??{}))if(serves(x.ip,x.mask)&&!x.aclIn)tgt.push(x);
   if(d.kind!=='switch'&&i.nat!=='outside'&&serves(i.ip,i.mask)&&!i.aclIn&&!Object.keys(i.sub??{}).length&&!transit(d.id,i))tgt.push(i);}
  if(!tgt.length)continue;n.acls={...(n.acls??{}),[PROTECT_MGMT_ACL]:structuredClone(acl)};for(const t of tgt)t.aclIn=PROTECT_MGMT_ACL;any=true;}
 return any;}
function secureMgmt(b:Board,tier:string):{nets:string[];dmz:string[];byHost?:boolean}{
 const dom=tier==='home'?'home.lan':tier==='small-business'?'office.lan':tier==='data-center'?'dc.lab':'corp.lan';
 for(const d of b.devices){if(!['switch','router','firewall'].includes(d.kind)||/^(ISP|MPLS-PE)/.test(d.name))continue;const f=flavorOf(d);if(!['ios','nxos','eos'].includes(f))continue;
  const n=(d.net??={});if(f==='ios')n.enableSecret??='Enable-2026!';n.rsaKeyBits??=2048; /* SSH v2 needs a host key: without it nobody could log in, not even from an allowed network (checker). EOS / NX-OS make theirs themselves, which the lab stores as this key (as build.ts Apply does); app-hosting's bastion was refused by LEAF-1/2 (checker round 1) */n.users??=[{name:'admin',privilege:15,secret:'Admin-2026!'}];n.domain??=dom;
  n.services={...n.services,ssh:{enabled:true,version:2}};n.vty={transport:['ssh'],login:'local'};}
 /* who may log in (Ian, 2026-12-12): the networks of the management and server VLANs (by VLAN name: MGMT, OOB-MGMT, SERVERS), as
    the build plan's MGMT-SSH: every CLI OS that models a login list since 2026-12-13 (src/net/mgmtAccess.ts restrictState, shared with the build).
    PAN-OS (2026-12-14): its permitted-ip list covers only the MGT port, and the plan's note says so (the lab reaches a firewall on its data interfaces) */
 const nets=new Set<string>();for(const d of b.devices){const n=d.net;if(!n)continue;const names=n.vlans??{};const mg=(v:string)=>/^(MGMT|OOB-MGMT|SERVERS?)$/i.test(names[v]??'');
  for(const [v,x] of Object.entries(n.svis??{}))if(x.ip&&x.mask==='255.255.255.0'&&mg(v))nets.add(x.ip.replace(/\.\d+$/,'.0'));
  for(const i of Object.values(n.ifaces??{}))for(const [v,x] of Object.entries(i.sub??{}))if(x.ip&&x.mask==='255.255.255.0'&&/^(99|50|999)$/.test(v))nets.add(x.ip.replace(/\.\d+$/,'.0'));}
 /* B2 (2026-12-13; checker round 1): with no MGMT / SERVERS network named, fall back to the networks known by their hosts, as the build knows them
    (build.ts puts every server, and only servers, in VLAN 50): a /24 a gateway owns whose hosts are all servers, at least one of which serves something
    (DNS, web, SSH, syslog …: an admin's tools live on a server that serves; a stream source is not one, multicast-video SRC-1), with no user host and
    no DHCP pool (DHCP users have no address yet). Only a fallback: a lab that names its management network keeps the list to it (app-hosting teaches
    "the bastion is the only SSH source"; the capstone manages from VLAN 99). Before, sdwan-branch, multisite-vpn and dr-pair admitted nothing.
    A DMZ is never admitted: its servers are published to the internet, so one that is broken into must not be able to log in */
 const n24=(ip:string)=>ip.replace(/\.\d+$/,'.0');const dmz=new Set<string>(),owned=new Set<string>();
 for(const d of b.devices){const n=d.net;if(!n||!['switch','router','firewall'].includes(d.kind)||/^(ISP|MPLS-PE)/.test(d.name))continue;type L={ip?:string;mask?:string;aclIn?:string;description?:string};
  const see=(x:L,vname?:string)=>{if(!x.ip||x.mask!=='255.255.255.0')return;owned.add(n24(x.ip));if(/^ZONE-dmz$/i.test(x.aclIn??'')||/\bDMZ\b/i.test(x.description??'')||/\bDMZ\b/i.test(vname??''))dmz.add(n24(x.ip));};
  for(const [v,x] of Object.entries(n.svis??{}))see(x as L,n.vlans?.[v]);for(const i of Object.values(n.ifaces??{})){see(i as L);for(const x of Object.values(i.sub??{}))see(x as L);}}
 const users=new Set<string>(),servers=new Set<string>(),serving=new Set<string>();
 const serves=(d:Board['devices'][number])=>Object.values(d.net?.services??{}).some(v=>{const x=v as {enabled?:boolean;master?:boolean;server?:boolean;communities?:unknown[]}|undefined;return !!x&&(!!x.enabled||!!x.master||!!x.server||!!x.communities?.length);});
 for(const d of b.devices){const ip=d.net?.host?.ip;if(ip){(d.kind==='server'?servers:users).add(n24(ip));if(d.kind==='server'&&serves(d))serving.add(n24(ip));}for(const p of d.net?.dhcpPools??[])users.add(n24(p.network));}
 /* a FortiGate names its zones after ports (full-build Juniper: the DMZ leg is `wan2`): the server's access VLAN, named DMZ on the switch it is cabled to,
    says it too (only that switch: VLAN numbers are per site; checker round 1) */
 for(const d of b.devices){const ip=d.net?.host?.ip;if(!ip||d.kind!=='server')continue;
  for(const c of b.cables){const me=c.a.device===d.id?c.a:c.b.device===d.id?c.b:undefined;if(!me)continue;const far=me===c.a?c.b:c.a;const sw=b.devices.find(x=>x.id===far.device&&x.kind==='switch');if(!sw)continue;
   const pp=sw.portProfiles?.[far.port];const v=pp?.mode==='access'?pp.vlan:d.vlan;if(/\bDMZ\b/i.test(sw.net?.vlans?.[String(v)]??''))dmz.add(n24(ip));}}
 const byHost=!nets.size;if(byHost)for(const x of serving)if(owned.has(x)&&!users.has(x)&&!dmz.has(x))nets.add(x);
 const dmzSrv=[...servers].filter(x=>dmz.has(x)&&!nets.has(x)).sort();
 const list=[...nets].sort();if(!list.length)return {nets:[],dmz:[]};let any=false;
 for(const d of b.devices){const f=flavorOf(d);if(!['switch','router','firewall'].includes(d.kind)||/^(ISP|MPLS-PE)/.test(d.name)||!(RESTRICT_OS as readonly string[]).includes(f)||!d.net)continue;
  if(f==='ios'&&!d.net.vty)continue;if(f==='fortios'&&!(d.net.users??[]).length)d.net.users=[{name:'admin',privilege:15,secret:'Admin-2026!'}]; /* trusted hosts belong to an admin account (FortiGate / FortiSwitch) */
  /* a FortiGate held in state only (no FortiOS tree) listens on SSH as the tree it shows does (firewall.ts: `allowaccess ping https ssh` on every inside
     interface); without it a trusted host was refused with "port 22 closed" (dr-pair PRI-FW / DR-FW; checker round 1) */
  if(f==='fortios'&&!(d.net as {fos?:unknown}).fos&&!d.net.services?.ssh){d.net.services={...d.net.services,ssh:{enabled:true,version:2}};d.net.domain??=dom;d.net.rsaKeyBits??=2048; /* its host key, as firewall.ts's FortiOS compile stores it */
   d.net.vty??={transport:['ssh'],login:'local'};} /* admins log in with their own account (as build.ts Apply stores it): without it the engine fell back to an unset line password, "Password required, but none set" (checker round 2). The outside port shows `allowaccess ping` only, so the engine answers no SSH there (engine.ts fosNoAdmin) */
  restrictState(d.net,f,list);any=true;}
 return any?{nets:list,dmz:dmzSrv,byHost}:{nets:[],dmz:[]};
}

/** Static default routes go last: a more-specific static whose next hop sits on a link that is down must then fail to
    resolve (and be withdrawn) instead of resolving recursively through the default route and black-holing traffic. */
function defaultLast(b:Board){for(const d of b.devices){const r=d.net?.routes;if(!r?.length)continue;d.net!.routes=[...r.filter(x=>x.mask!=='0.0.0.0'),...r.filter(x=>x.mask==='0.0.0.0')];}}

registerPlanner({planNetwork}); // lets planScenario() run the whole pipeline without an import cycle
