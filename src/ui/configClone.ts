/* "Load & tweak from another device" (v78, simulation-backed v79): real-world rollout workflow.
   Pulls a clean, pasteable config from an already-configured peer, lists EVERY setting that differs
   for the target device, and verifies the learner's edited paste by executing it on a fast 1-device
   scratch copy through the real vendor CLI engine — eliminating port-name (Gi0/0/0 vs GigabitEthernet0/0/0)
   and multi-vendor syntax blind spots across IOS, EOS, NX-OS, Aruba, Junos, FortiOS, and PAN-OS. */
import {blank,type Board,type Device} from '../board.ts';
import {cliName,flavorOf} from '../cli/common.ts';
import {consoleStartCli,initialCli,runLiveCli} from '../manage.ts';
import {cliKindOf} from './cliDock.ts';
import {deviceCommandBook} from '../learn/deviceCommands.ts';

export type ClonePeer={id:string;name:string;role:string;sameKind:boolean;sameOs:boolean;lines:number};
export type TweakItem={id:string;field:string;current:string;suggested?:string;why:string};
export type CloneWarning={severity:'warn'|'info';message:string};

const NO_CFG_CLI=new Set(['ftd','meraki','unifi','webui','ap','none','host']);

/** Find the canonical "Device #1" template for a sibling/twin device in a multi-site build
    (e.g. SITEB/C/D-RTR -> SITEA-RTR, BR2-FW -> BR1-FW, SITE2-RTR -> SITE1-RTR, CORE-2 -> CORE-1, D-SW2 -> D-SW1). */
export function suggestCloneSource(devices:readonly Device[],target:Device):Device|undefined{
 if(target.kind!=='router'&&target.kind!=='switch'&&target.kind!=='firewall')return undefined;
 const tf=flavorOf(target);
 if(NO_CFG_CLI.has(tf))return undefined;
 const ok=(d:Device)=>d.id!==target.id&&d.kind===target.kind&&flavorOf(d)===tf&&cliKindOf(d)==='cli'&&!deviceCommandBook(d).guiManaged;
 const findBy=(name:string)=>devices.find(d=>d.name.toLowerCase()===name.toLowerCase()&&ok(d));
 let m:RegExpMatchArray|null;
 if((m=target.name.match(/^(SITE)([B-Z])(-.+)$/i))){const hit=findBy(`${m[1]}A${m[3]}`);if(hit)return hit;}
 if((m=target.name.match(/^(BR|SITE)([2-9]\d*)(-.+)$/i))){const hit=findBy(`${m[1]}1${m[3]}`);if(hit)return hit;}
 if((m=target.name.match(/^(.+?)(0?)([2-9]\d*)$/))){const hit=findBy(`${m[1]}${m[2]}1`);if(hit)return hit;}
 return undefined;
}

/** Other configurable devices on the board worth cloning from, best matches first (same OS & kind). */
export function clonePeers(board:Board,target:Device):ClonePeer[]{
 const tf=flavorOf(target);
 if(NO_CFG_CLI.has(tf))return [];
 const out:ClonePeer[]=[];
 for(const d of board.devices){
  if(d.id===target.id||cliKindOf(d)!=='cli'||NO_CFG_CLI.has(flavorOf(d)))continue;
  const book=deviceCommandBook(d);
  if(book.guiManaged)continue;
  const lineCount=book.sections.reduce((n,s)=>n+s.lines.length,0);
  if(lineCount<2)continue;
  const sameOs=flavorOf(d)===tf,sameKind=d.kind===target.kind;
  out.push({id:d.id,name:d.name,role:d.kind,sameKind,sameOs,lines:lineCount});
 }
 return out.sort((a,b)=>Number(b.sameOs&&b.sameKind)-Number(a.sameOs&&a.sameKind)||Number(b.sameOs)-Number(a.sameOs)||Number(b.sameKind)-Number(a.sameKind)||b.lines-a.lines||a.name.localeCompare(b.name,undefined,{numeric:true}));
}

/** Clean pasteable script extracted from `source` for loading into another device's Paste config box. */
export function cloneConfigScript(source:Device):string{
 return deviceCommandBook(source).script.join('\n');
}

/** Collect every unicast IPv4 assigned to a device (interfaces, SVIs, loopbacks, tunnels, router-id). */
function ownIps(d:Device):Map<string,string>{
 const out=new Map<string,string>(),n=d.net;if(!n)return out;
 for(const [p,c] of Object.entries(n.ifaces??{}))if(c.ip)out.set(c.ip,cliName(d,p)||p);
 for(const [v,s] of Object.entries(n.svis??{}))if(s.ip)out.set(s.ip,`Vlan${v}`);
 for(const [k,l] of Object.entries(n.loopbacks??{}))if(l.ip)out.set(l.ip,`Loopback${k}`);
 for(const t of n.vpn?.ipsec??[])if(t.tunnelIp?.ip)out.set(t.tunnelIp.ip,t.name);
 if(n.ospf?.routerId)out.set(n.ospf.routerId,'OSPF router-id');
 if(n.bgp?.routerId)out.set(n.bgp.routerId,'BGP router-id');
 return out;
}

/** Dominant non-default access VLAN on a switch (the department VLAN), if any. */
function deptVlan(d:Device):number|undefined{
 const counts=new Map<number,number>();
 for(const pf of Object.values(d.portProfiles??{})){
  if(pf.mode==='access'&&pf.vlan&&pf.vlan!==1&&pf.vlan!==45&&pf.vlan!==99)counts.set(pf.vlan,(counts.get(pf.vlan)??0)+1);
 }
 return [...counts].sort((a,b)=>b[1]-a[1])[0]?.[0];
}

/** Canonical CLI names of OSPF passive interfaces on a device (excluding loopback). */
function passiveCliNames(d:Device):string[]{
 return (d.net?.ospf?.passive??[]).map(p=>cliName(d,p)||p).filter(x=>!/^lo(?:opback)?0$/i.test(x));
}

/** Build a clean 1-device scratch copy of `base` and run `lines` through its real vendor CLI engine. */
function simulatePaste(base:Device,lines:readonly string[],startBlank=false):{dev:Device;errs:string[]}{
 const {portProfiles:_pp,...rest}=structuredClone(base);
 const active=lines.map(l=>l.trim()).filter(l=>l&&!l.startsWith('!')&&!l.startsWith('#'));
 // Detect explicit `enable` + `<password>` + `configure terminal` paste vs standard `enable` + `configure terminal`
 const hasExplicitPass=active[0]?.toLowerCase()==='enable'&&active.length>=3&&!/^conf/i.test(active[1]);
 const keepSecret=hasExplicitPass&&base.net?.enableSecret?{enableSecret:base.net.enableSecret}:{};
 const d0:Device=startBlank
  ?{...rest,...(base.kind==='switch'?{portProfiles:{}}:{}) ,net:{...(base.kind==='router'||base.kind==='firewall'?{ipRouting:true}:{}),...keepSecret}}
  :structuredClone(base);
 let b:Board={...blank(),devices:[d0]};
 let s=hasExplicitPass?consoleStartCli(d0):initialCli;
 const errs:string[]=[];
 const ERR_RE=/% ?(Invalid|Incomplete|Unknown|Ambiguous)|syntax error|Unknown command|Command fail|^Error:|Validation Error|Commit failed|Translating /i;
 for(const raw of lines){
  const line=raw.trim();
  if(!line||line.startsWith('!')||line.startsWith('#'))continue;
  const tl=line.toLowerCase();
  if(tl==='enable'&&s.mode!=='user')continue;
  if(tl==='system support diagnostic-cli'&&s.ftd==='diag')continue;
  const wasPass=s.confirm==='password'||s.confirm==='conpass'||(s.pending as {stage?:string}|undefined)?.stage==='pass';
  const r=runLiveCli(b,d0.id,s,raw,undefined);
  b=r.board;s=r.session;
  if(!wasPass&&ERR_RE.test(r.output))errs.push(`"${line}" → ${r.output.split('\n').find(x=>x.trim())?.trim()??'rejected'}`);
 }
 return {dev:b.devices[0],errs};
}

/** Normalized canonical config lines of a device, ignoring pure descriptions/names/passwords so structural
    differences (VRF BGP peers, VXLAN flood VTEP, HA priority, per-port VLANs, etc.) never slip past Ready. */
const META_LINE=/^(?:description |set description |set interfaces \S+ description |hostname |set system host-name |set hostname |set deviceconfig system hostname |enable (?:secret|password) |username |set password |name |no shutdown$|exit$|end$|next$|exit-address-family$)/i;
function canonicalBookLines(d:Device):string[]{
 const bk=deviceCommandBook(d);
 const out:string[]=[];
 for(const sec of bk.sections){
  let ctx='';
  for(const l of sec.lines){
   const t=l.cmd.trim();
   if(!l.indent)ctx=t;
   if(!t||META_LINE.test(t))continue;
   // Tag indented lines with their parent header (e.g. `interface Gi1/0/3 :: switchport access vlan 20`) so per-port differences are caught accurately!
   out.push(l.indent&&ctx?`${ctx} :: ${t}`:t);
  }
 }
 return out;
}

/** Key identifying a static route by destination + next-hop. */
const routeKey=(r:{prefix:string;mask:string;nextHop:string})=>`${r.prefix}/${r.mask}->${r.nextHop}`;
/** Key identifying an ACL rule's source/action for NAT ACL comparison. */
const natRulesOf=(d:Device)=>d.net?.acls?.NAT?.rules?.map(r=>`${r.action} ${r.src}${r.srcWild?` ${r.srcWild}`:''}`)??[];

/** Every line the learner needs to tweak when copying `source`'s config onto `target` (with exact suggestions when `targetRef` is known). */
export function tweakChecklist(source:Device,target:Device,targetRef?:Device):TweakItem[]{
 const items:TweakItem[]=[];
 const targetName=targetRef?.name??target.name;
 const flavor=flavorOf(targetRef??target);
 const sn=source.net??{},tn=targetRef?.net??{};
 items.push({
  id:'hostname',field:'Hostname',current:source.name,suggested:targetName,
  why:'Every device needs its own hostname so prompts, syslog and LLDP/CDP identify it cleanly.',
 });
 // Loopback0 / OSPF or BGP router-id
 const sLo=sn.loopbacks?.['0']?.ip,tLo=tn.loopbacks?.['0']?.ip;
 const sRid=sn.ospf?.routerId??sn.bgp?.routerId,tRid=tn.ospf?.routerId??tn.bgp?.routerId;
 if(sLo||sRid){
  items.push({
   id:'rid',field:'Loopback0 & Router-ID',
   current:[sLo?`Loopback0 ${sLo}`:'',sRid&&sRid!==sLo?`router-id ${sRid}`:''].filter(Boolean).join(' · '),
   suggested:tLo||tRid?[tLo?`Loopback0 ${tLo}`:'',tRid&&tRid!==tLo?`router-id ${tRid}`:''].filter(Boolean).join(' · '):'Change to a unique loopback / router-ID',
   why:'Duplicate router-IDs or Loopback0 IPs break OSPF/BGP neighbourships.',
  });
 }
 // Management / SVI IPs
 const sSvis=Object.entries(sn.svis??{}).filter(([,v])=>v.ip);
 if(sSvis.length){
  const tSvis=tn.svis??{};
  const first=sSvis[0],tFirst=tSvis[first[0]];
  items.push({
   id:'svi',field:sSvis.length===1?`Management SVI (Vlan${first[0]})`:`SVI gateway IPs (${sSvis.length} VLANs)`,
   current:sSvis.length===1?`Vlan${first[0]}: ${first[1].ip}`:`e.g. Vlan${first[0]}: ${first[1].ip}`,
   suggested:tFirst?.ip?(sSvis.length===1?`Vlan${first[0]}: ${tFirst.ip}`:`e.g. Vlan${first[0]}: ${tFirst.ip} (update every SVI host IP)`):'Assign unique SVI host IP(s) for this switch',
   why:'Two switches sharing the same SVI IP collide on every VLAN—only the HSRP/VRRP virtual IP stays the same.',
  });
 }
 // Switch default-gateway
 if(sn.defaultGateway&&(!targetRef||(tn.defaultGateway&&tn.defaultGateway!==sn.defaultGateway))){
  items.push({
   id:'dgw',field:'Default gateway',
   current:sn.defaultGateway,
   suggested:tn.defaultGateway??'Set to this site/VLAN’s router gateway IP',
   why:'Management traffic leaves the switch through its local subnet’s default gateway.',
  });
 }
 // HSRP / VRRP & STP priorities (primary vs backup core)
 const sPrio=Object.values(sn.svis??{}).flatMap(s=>Object.values(s.standby??{})).map(h=>h.priority).find(p=>p!==undefined);
 const tPrio=Object.values(tn.svis??{}).flatMap(s=>Object.values(s.standby??{})).map(h=>h.priority).find(p=>p!==undefined);
 const sStp=Object.values(sn.stpVlan??{})[0],tStp=Object.values(tn.stpVlan??{})[0];
 if(sPrio!==undefined&&(tPrio===undefined||tPrio!==sPrio)||sStp!==undefined&&tStp!==undefined&&sStp!==tStp){
  items.push({
   id:'fhrp',field:'HSRP/VRRP & STP priority',
   current:[sPrio!==undefined?`HSRP ${sPrio}`:'',sStp!==undefined?`STP ${sStp}`:''].filter(Boolean).join(' · '),
   suggested:[tPrio!==undefined?`HSRP ${tPrio}`:'',tStp!==undefined?`STP ${tStp}`:''].filter(Boolean).join(' · ')||'Lower HSRP priority (100) and raise STP priority (28672) on the backup',
   why:'The primary core holds higher HSRP priority and lower STP priority so traffic flows predictably.',
  });
 }
 // ALL routed physical / WAN interface IPs + any extra source-only port to remove
 const sRouted=Object.entries(sn.ifaces??{}).filter(([,c])=>c.ip);
 const tRouted=Object.entries(tn.ifaces??{}).filter(([,c])=>c.ip);
 if(sRouted.length){
  const tPortSet=new Set(tRouted.map(([p])=>p));
  const extraSrc=targetRef?sRouted.filter(([p])=>!tPortSet.has(p)):[];
  items.push({
   id:'routed',field:`Routed / WAN interface IPs (${sRouted.length}${targetRef&&tRouted.length!==sRouted.length?` → ${tRouted.length}`:''})`,
   current:sRouted.map(([p,c])=>`${cliName(source,p)}: ${c.ip}`).join(', '),
   suggested:tRouted.length?tRouted.map(([p,c])=>`${cliName(targetRef!,p)}: ${c.ip}`).join(', '):'Update every routed interface to this device’s own subnets',
   why:'Every circuit, ring link and site LAN has its own address.',
  });
  if(extraSrc.length){
   items.push({
    id:'extra-ports',field:`Remove extra ${source.name} port(s)`,
    current:extraSrc.map(([p,c])=>`${cliName(source,p)} (${c.ip}${c.description?` · ${c.description}`:''})`).join(', '),
    suggested:`Delete those interface block(s) — ${targetName} does not have them`,
    why:`${source.name} carries extra port(s) that do not exist on ${targetName}; leaving them in puts wrong IPs or passive rules on ${targetName}.`,
   });
  }
 }
 // IPsec tunnel IPs, sources & pre-shared keys
 const sTuns=sn.vpn?.ipsec??[],tTuns=tn.vpn?.ipsec??[];
 if(sTuns.length&&flavor!=='fortios'){
  const pskDiff=targetRef&&tTuns.some((tt,i)=>sTuns[i]?.psk&&tt.psk&&sTuns[i].psk!==tt.psk);
  items.push({
   id:'tunnel',field:`IPsec tunnel IPs, sources${pskDiff?' & PSK':''} (${sTuns.length})`,
   current:sTuns.map(t=>`${t.name}: ${t.tunnelIp?.ip??'—'} (src ${t.local.replace(/^ip:/,'')}${pskDiff?`, key ${t.psk}`:''})`).join(', '),
   suggested:tTuns.length?tTuns.map(t=>`${t.name}: ${t.tunnelIp?.ip??'—'} (src ${t.local.replace(/^ip:/,'')}${pskDiff?`, key ${t.psk}`:''})`).join(', '):'Update every tunnel IP, source IP and PSK for this device',
   why:'Each edge router terminates its own IPsec tunnel(s) on its own public IP, /30 tunnel subnet and PSK.',
  });
 }
 // Static routes — BOTH destination prefixes (e.g. peer branch 10.42.0.0 -> 10.41.0.0) AND next-hops!
 const sRoutes=sn.routes??[],tRoutes=tn.routes??[];
 const sRKeys=new Set(sRoutes.map(routeKey)),tRKeys=new Set(tRoutes.map(routeKey));
 const sOnlyR=sRoutes.filter(r=>!tRKeys.has(routeKey(r)));
 const tOnlyR=tRoutes.filter(r=>!sRKeys.has(routeKey(r)));
 if(sRoutes.length&&(!targetRef||sOnlyR.length||tOnlyR.length)){
  const fmt=(rs:typeof sRoutes)=>[...new Set(rs.map(r=>`${r.prefix} → ${r.nextHop}`))].join(', ');
  items.push({
   id:'routes',field:'Static routes (destinations & next-hops)',
   current:fmt(sOnlyR.length?sOnlyR:sRoutes),
   suggested:tOnlyR.length?fmt(tOnlyR):tRoutes.length?fmt(tRoutes):'Update each static route’s destination prefix and next-hop for this device',
   why:'Routes still pointing at the source’s gateways—or routing this site’s own LAN back into a tunnel—break branch-to-HQ and branch-to-branch traffic.',
  });
 }
 // NAT ACL subnet (e.g. SD-WAN / Multi-site VPN: permit 10.41.0.0 -> permit 10.42.0.0)
 const sNat=natRulesOf(source),tNat=targetRef?natRulesOf(targetRef):[];
 if(sNat.length&&targetRef&&tNat.length&&sNat.join('|')!==tNat.join('|')){
  items.push({
   id:'nat-acl',field:'NAT access list (local LAN subnet)',
   current:sNat.join(', '),
   suggested:tNat.join(', '),
   why:`The NAT list still matches ${source.name}’s LAN—update it to ${targetName}’s LAN so local internet breakout works.`,
  });
 }
 // OSPF local site networks (IOS/EOS/NX-OS/Aruba only — Junos configures OSPF by interface, not network statements)
 if(flavor!=='junos'){
  const sOspf=sn.ospf?.networks??[],tOspf=tn.ospf?.networks??[];
  const sOnlyOspf=sOspf.filter(x=>!tOspf.some(y=>y.net===x.net&&y.wildcard===x.wildcard));
  const tOnlyOspf=tOspf.filter(x=>!sOspf.some(y=>y.net===x.net&&y.wildcard===x.wildcard));
  if(sOnlyOspf.length&&tOnlyOspf.length){
   items.push({
    id:'ospf-net',field:'OSPF local site network',
    current:sOnlyOspf.map(x=>x.net).join(', '),
    suggested:tOnlyOspf.map(x=>x.net).join(', '),
    why:'Advertise this site’s own LAN subnet in OSPF instead of the source site’s LAN.',
   });
  }
 }
 // OSPF passive interfaces
 if(targetRef){
  const sPas=passiveCliNames(source),tPas=passiveCliNames(targetRef);
  const extraPas=sPas.filter(p=>!tPas.some(x=>x.toLowerCase()===p.toLowerCase()));
  const needPas=tPas.filter(p=>!sPas.some(x=>x.toLowerCase()===p.toLowerCase()));
  if(extraPas.length||needPas.length){
   items.push({
    id:'ospf-passive',field:'OSPF passive interfaces',
    current:sPas.join(', ')||'none',
    suggested:tPas.join(', ')||'none',
    why:'Leaving an extra passive-interface line on a routed WAN/ring port prevents OSPF adjacencies from forming.',
   });
  }
 }
 // BGP neighbours
 const sBgp=(sn.bgp?.neighbors??[]).map(x=>x.ip),tBgp=(tn.bgp?.neighbors??[]).map(x=>x.ip);
 const sOnlyBgp=sBgp.filter(ip=>!tBgp.includes(ip)),tOnlyBgp=tBgp.filter(ip=>!sBgp.includes(ip));
 if(sBgp.length&&(!targetRef||sOnlyBgp.length||tOnlyBgp.length)){
  items.push({
   id:'bgp',field:'BGP neighbour IPs',
   current:(sOnlyBgp.length?sOnlyBgp:sBgp).join(', '),
   suggested:tOnlyBgp.length?tOnlyBgp.join(', '):tBgp.join(', ')||'Update BGP neighbour IPs for this router',
   why:'Each router peers with its own neighbours and must not peer with itself.',
  });
 }
 // Department access VLAN
 const sVlan=deptVlan(source),tVlan=targetRef?deptVlan(targetRef):undefined;
 if(sVlan!==undefined&&tVlan!==undefined&&sVlan!==tVlan){
  const name=tn.vlans?.[String(tVlan)]??`VLAN ${tVlan}`;
  items.push({
   id:'vlan',field:'Department access VLAN',
   current:`switchport access vlan ${sVlan}`,
   suggested:`switchport access vlan ${tVlan} (${name})`,
   why:`This switch serves ${name}—change the access port VLAN so its endpoints land in the right subnet.`,
  });
 }
 // DHCP pools on primary core shouldn't be duplicated blindly onto secondary core
 if((sn.dhcpPools?.length??0)>0&&targetRef&&(tn.dhcpPools?.length??0)===0){
  items.push({
   id:'dhcp',field:'DHCP pools',
   current:`${sn.dhcpPools!.length} DHCP pool(s) copied from ${source.name}`,
   suggested:'Remove the ip dhcp pool / excluded-address blocks on the backup switch',
   why:'Running identical unsplit DHCP pools on two switches hands out duplicate IP addresses.',
  });
 }
 // Universal fallback: catch any remaining structural line differences (VRF BGP peers, VXLAN flood VTEP, HA priority, per-port VLANs, etc.)
 if(targetRef&&!NO_CFG_CLI.has(flavor)){
  const sSet=new Set(canonicalBookLines(source)),tSet=new Set(canonicalBookLines(targetRef));
  const covered=/^(?:interface (?:Loopback|Vlan|Tunnel)|ip address |standby |vrrp |spanning-tree |ip route |ip default-gateway |router-id |bgp router-id |network |passive-interface |ip dhcp |crypto isakmp key |tunnel |set ip |set gateway |set router-id |set interfaces .* address |set routing-options (?:router-id|static) )/i;
  const leaf=(x:string)=>x.includes(' :: ')?x.split(' :: ')[1]:x;
  const extraDiff=[...tSet].filter(x=>!sSet.has(x)&&!covered.test(leaf(x)));
  const srcDiff=[...sSet].filter(x=>!tSet.has(x)&&!covered.test(leaf(x)));
  if(extraDiff.length||srcDiff.length){
   const fmt=(arr:string[])=>arr.slice(0,3).map(x=>x.replace(' :: ',' → ')).join('; ')+(arr.length>3?` (+${arr.length-3})`:'');
   items.push({
    id:'other-lines',field:'Additional device-specific lines',
    current:srcDiff.length?fmt(srcDiff):'(none on source)',
    suggested:extraDiff.length?fmt(extraDiff):'Remove source-only lines',
    why:`Update these remaining ${targetName}-specific settings (e.g. VRF peers, VXLAN VTEPs, HA priority or per-port VLANs) so nothing from ${source.name} leaks over.`,
   });
  }
 }
 return items;
}

/** Simulation-backed pre-paste check: executes `text` on a 1-device scratch copy through the real vendor CLI
    and compares the resulting device state against the board (for IP collisions) and against `refSim`
    (the exact state produced by running `targetRef`'s own command book). Guarantees:
    1) Pasting `targetRef`'s own command book ALWAYS yields 0 warnings across every vendor and guide.
    2) Any leftover hostname, IP collision, missing/extra port IP, wrong static route prefix/next-hop,
       stale NAT ACL subnet, stale IPsec tunnel/PSK, wrong OSPF network/passive port, stale BGP peer,
       wrong department VLAN, primary HSRP/STP priority, or duplicate DHCP pool produces a clear warning. */
export function checkClonePaste(board:Board,target:Device,source:Device|undefined,text:string,targetRef?:Device):CloneWarning[]{
 const warnings:CloneWarning[]=[];
 const flavor=flavorOf(targetRef??target);
 // Ordinary manual Paste config (no Load-from source and no targetRef) or cloud/dashboard-managed gear: show no clone warnings
 if((!source&&!targetRef)||NO_CFG_CLI.has(flavor))return warnings;
 const targetName=targetRef?.name??target.name;
 const lines=text.split(/\r?\n/).map(l=>l.trimEnd()).filter(l=>l.trim());
 if(!lines.length)return warnings;

 // Run the pasted lines on a blank scratch copy (so we inspect exactly what this paste configures)
 const sim=simulatePaste(target,lines,true);
 const simDev=sim.dev,ln=simDev.net??{};

 // 0. Any CLI syntax error in the pasted lines
 if(sim.errs.length){
  warnings.push({severity:'warn',message:`CLI error in pasted config: ${sim.errs[0]}${sim.errs.length>1?` (+${sim.errs.length-1} more)`:''}`});
 }

 // 1. Forgotten hostname from source (or wrong hostname vs targetRef)
 if(source&&source.id!==target.id&&simDev.name.toLowerCase()===source.name.toLowerCase()){
  warnings.push({severity:'warn',message:`Hostname is still "${simDev.name}" (same as ${source.name}). Change it to "${targetName}".`});
 }else if(targetRef&&simDev.name.toLowerCase()!==targetRef.name.toLowerCase()){
  warnings.push({severity:'warn',message:`Hostname is "${simDev.name}" — set it to "${targetRef.name}".`});
 }

 // 2. Duplicate IP addresses / router-IDs against other devices on the live board
 // (skip intentional VXLAN EVPN / VARP anycast gateway IPs that targetRef itself is supposed to own!)
 const refDev=targetRef?simulatePaste(target,deviceCommandBook(targetRef).script,true).dev:undefined;
 const refIps=refDev?ownIps(refDev):new Map<string,string>();
 const others=new Map<string,string>();
 for(const d of board.devices){
  if(d.id===target.id)continue;
  for(const [ip,where] of ownIps(d))others.set(ip,`${d.name} (${where})`);
 }
 for(const [ip] of ownIps(simDev)){
  if(refIps.has(ip))continue;
  const owner=others.get(ip);
  if(owner)warnings.push({severity:'warn',message:`IP ${ip} is already used by ${owner} — tweak it before running.`});
 }

 // 3. Target-aware state comparison against what targetRef's own command book produces
 if(targetRef&&refDev){
  const rn=refDev.net??{};

  // 3a. Routed interface IPs (missing/wrong AND extra leftover ports from source)
  const missingIfs:string[]=[],extraIfs:string[]=[];
  for(const [p,rc] of Object.entries(rn.ifaces??{})){
   if(!rc.ip)continue;
   const lc=ln.ifaces?.[p];
   if(!lc||lc.ip!==rc.ip||lc.mask!==rc.mask)missingIfs.push(`${cliName(targetRef,p)} ${rc.ip}`);
  }
  for(const [p,lc] of Object.entries(ln.ifaces??{})){
   if(!lc.ip)continue;
   if(!rn.ifaces?.[p]?.ip)extraIfs.push(`${cliName(targetRef,p)} (${lc.ip})`);
  }
  if(missingIfs.length)warnings.push({severity:'warn',message:`Update ${targetName} interface IP(s): ${missingIfs.join(', ')}.`});
  if(extraIfs.length)warnings.push({severity:'warn',message:`Remove extra interface IP(s) not used on ${targetName}: ${extraIfs.join(', ')}.`});

  // 3b. Loopback0
  if(rn.loopbacks?.['0']?.ip&&ln.loopbacks?.['0']?.ip!==rn.loopbacks['0'].ip){
   warnings.push({severity:'warn',message:`Loopback0 should be ${rn.loopbacks['0'].ip} on ${targetName} (currently ${ln.loopbacks?.['0']?.ip??'unset'}).`});
  }

  // 3c. SVIs & HSRP/VRRP priorities + STP priority
  const badSvis:string[]=[],badHsrp:string[]=[];
  for(const [v,rs] of Object.entries(rn.svis??{})){
   const ls=ln.svis?.[v];
   if(rs.ip&&ls?.ip!==rs.ip)badSvis.push(`Vlan${v} (${rs.ip})`);
   for(const [g,rh] of Object.entries(rs.standby??{})){
    const lh=ls?.standby?.[g];
    if(!lh||lh.ip!==rh.ip||(lh.priority??100)!==(rh.priority??100))badHsrp.push(`Vlan${v} priority ${rh.priority??100}`);
   }
  }
  if(badSvis.length)warnings.push({severity:'warn',message:`Update SVI IP(s) for ${targetName}: ${badSvis.slice(0,3).join(', ')}${badSvis.length>3?` (+${badSvis.length-3})`:''}.`});
  if(badHsrp.length)warnings.push({severity:'warn',message:`HSRP/VRRP mismatch for ${targetName}: set ${badHsrp[0]}${badHsrp.length>1?` (+${badHsrp.length-1} VLANs)`:''}.`});
  const rStp=Object.entries(rn.stpVlan??{});
  if(rStp.length&&rStp.some(([v,p])=>ln.stpVlan?.[v]!==p)){
   warnings.push({severity:'warn',message:`Spanning Tree priority should be ${rStp[0][1]} on ${targetName}.`});
  }

  // 3d. Switch default-gateway
  if(rn.defaultGateway&&ln.defaultGateway!==rn.defaultGateway){
   warnings.push({severity:'warn',message:`Default gateway should be ${rn.defaultGateway} on ${targetName} (currently ${ln.defaultGateway??'unset'}).`});
  }

  // 3e. Static routes — checks BOTH destination prefix/mask AND next-hop!
  const refRoutes=rn.routes??[],liveRoutes=ln.routes??[];
  const liveRSet=new Set(liveRoutes.map(routeKey)),refRSet=new Set(refRoutes.map(routeKey));
  const missingR=refRoutes.filter(r=>!liveRSet.has(routeKey(r)));
  const staleR=liveRoutes.filter(r=>!refRSet.has(routeKey(r)));
  if(missingR.length||staleR.length){
   const desc=missingR.length?`update to ${missingR.slice(0,3).map(r=>`${r.prefix} → ${r.nextHop}`).join(', ')}${missingR.length>3?` (+${missingR.length-3})`:''}`:`remove extra route ${staleR[0].prefix} → ${staleR[0].nextHop}`;
   warnings.push({severity:'warn',message:`Static routes do not match ${targetName} — ${desc}.`});
  }

  // 3f. NAT ACL subnet (catches BR2 / SITE2 still NATing BR1 / SITE1's LAN!)
  const rNat=natRulesOf(refDev),lNat=natRulesOf(simDev);
  if(rNat.length&&rNat.join('|')!==lNat.join('|')){
   warnings.push({severity:'warn',message:`NAT access list should match ${targetName}’s LAN (${rNat.join(', ')}).`});
  }

  // 3g. IPsec tunnels (tunnel IP, local source, remote peer, and pre-shared key!)
  const rTuns=rn.vpn?.ipsec??[],lTuns=ln.vpn?.ipsec??[];
  for(const rt of rTuns){
   const lt=lTuns.find(x=>x.name===rt.name);
   if(!lt||lt.tunnelIp?.ip!==rt.tunnelIp?.ip||lt.local.replace(/^ip:/,'')!==rt.local.replace(/^ip:/,'')||lt.peer!==rt.peer||lt.psk!==rt.psk){
    warnings.push({severity:'warn',message:`Update IPsec ${rt.name} for ${targetName}: IP ${rt.tunnelIp?.ip??'—'}, source ${rt.local.replace(/^ip:/,'')}, peer ${rt.peer}${lt?.psk!==rt.psk?`, PSK ${rt.psk}`:''}.`});
   }
  }

  // 3h. OSPF router-id, networks & passive interfaces (compared by canonical port key, never Gi0/0/0 vs GigabitEthernet0/0/0!)
  if(rn.ospf){
   if(rn.ospf.routerId&&ln.ospf?.routerId!==rn.ospf.routerId){
    warnings.push({severity:'warn',message:`OSPF router-id should be ${rn.ospf.routerId} on ${targetName}.`});
   }
   if(flavor!=='junos'){
    const missNet=rn.ospf.networks.filter(tw=>!(ln.ospf?.networks??[]).some(lw=>lw.net===tw.net&&lw.wildcard===tw.wildcard&&lw.area===tw.area));
    if(missNet.length){
     warnings.push({severity:'warn',message:`OSPF is missing ${targetName}’s network ${missNet.map(x=>x.net).join(', ')} — update the OSPF network statement.`});
    }
   }
   const rPas=new Set((rn.ospf.passive??[]).filter(p=>!/^lo(?:opback)?0$/i.test(p)));
   const lPas=new Set((ln.ospf?.passive??[]).filter(p=>!/^lo(?:opback)?0$/i.test(p)));
   const badPas=[...lPas].filter(p=>!rPas.has(p));
   const missPas=[...rPas].filter(p=>!lPas.has(p));
   if(badPas.length){
    warnings.push({severity:'warn',message:`Remove extra passive-interface ${badPas.map(p=>cliName(targetRef,p)||p).join(', ')} — on ${targetName} that port is not a passive LAN.`});
   }
   if(missPas.length){
    warnings.push({severity:'warn',message:`Mark ${missPas.map(p=>cliName(targetRef,p)||p).join(', ')} passive in OSPF on ${targetName}.`});
   }
  }

  // 3i. BGP router-id & neighbour IPs
  if(rn.bgp){
   if(rn.bgp.routerId&&ln.bgp?.routerId!==rn.bgp.routerId){
    warnings.push({severity:'warn',message:`BGP router-id should be ${rn.bgp.routerId} on ${targetName}.`});
   }
   const rPeers=new Set(rn.bgp.neighbors.map(x=>x.ip)),lPeers=new Set((ln.bgp?.neighbors??[]).map(x=>x.ip));
   const missPeers=[...rPeers].filter(ip=>!lPeers.has(ip)),stalePeers=[...lPeers].filter(ip=>!rPeers.has(ip));
   if(missPeers.length||stalePeers.length){
    warnings.push({severity:'warn',message:`BGP neighbours should be ${[...rPeers].join(', ')} on ${targetName}.`});
   }
  }

  // 3j. Department access VLAN & duplicate DHCP pools
  const rVlan=deptVlan(refDev),lVlan=deptVlan(simDev);
  if(rVlan!==undefined&&lVlan!==rVlan){
   warnings.push({severity:'warn',message:`This switch needs access VLAN ${rVlan}${lVlan?` (currently VLAN ${lVlan})`:''}. Update the switchport access vlan lines.`});
  }
  if(!(rn.dhcpPools?.length)&&(ln.dhcpPools?.length??0)>0){
   warnings.push({severity:'warn',message:`Remove the copied \`ip dhcp pool\` blocks so ${targetName} does not hand out duplicate leases.`});
  }

  // 3k. Universal canonical command-book diff fallback: catches EVERY remaining structural difference
  // (VRF BGP peers on MPLS PE-2, VXLAN flood VTEP on Capstone DC-LEAF-2, HA priority on EDGE-FW-2, per-port VLANs on A-SW4, etc.)
  const simCan=new Set(canonicalBookLines(simDev)),refCan=new Set(canonicalBookLines(refDev));
  const missingCan=[...refCan].filter(x=>!simCan.has(x));
  const extraCan=[...simCan].filter(x=>!refCan.has(x));
  if((missingCan.length||extraCan.length)&&warnings.length===0){
   const sample=missingCan.length?`needs \`${missingCan[0].replace(' :: ',' → ')}\``:`leftover \`${extraCan[0].replace(' :: ',' → ')}\``;
   const more=missingCan.length+extraCan.length-1;
   warnings.push({severity:'warn',message:`Still different from ${targetName}: ${sample}${more>0?` (+${more} more)`:''}.`});
  }
 }
 return warnings;
}
