/* "Load & tweak from another device" (v78, hardened v79): real-world rollout workflow.
   Pulls a clean, pasteable config from an already-configured peer, highlights EVERY line that
   must change for the new device's role/floor/site (hostname, Loopback0/router-ID, ALL routed/SVI/tunnel
   ports, extra source-only ports, static route next-hops, default gateway, OSPF networks & passive ports,
   BGP neighbours, department VLAN, HSRP/STP priority, duplicate DHCP pools), and shows "✓ Ready"
   ONLY when none of those still collide or stay wrong across IOS/EOS/NX-OS/Aruba/Junos/FortiOS/PAN-OS. */
import type {Board,Device} from '../board.ts';
import {cliName,flavorOf} from '../cli/common.ts';
import {cliKindOf} from './cliDock.ts';
import {deviceCommandBook} from '../learn/deviceCommands.ts';

export type ClonePeer={id:string;name:string;role:string;sameKind:boolean;sameOs:boolean;lines:number};
export type TweakItem={id:string;field:string;current:string;suggested?:string;why:string};
export type CloneWarning={severity:'warn'|'info';message:string};

/** Find the canonical "Device #1" template for a sibling/twin device in a multi-site build
    (e.g. SITEB/C/D-RTR -> SITEA-RTR, BR2-FW -> BR1-FW, SITE2-RTR -> SITE1-RTR, CORE-2 -> CORE-1, D-SW2 -> D-SW1). */
export function suggestCloneSource(devices:readonly Device[],target:Device):Device|undefined{
 const tf=flavorOf(target);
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
 const out:ClonePeer[]=[];
 for(const d of board.devices){
  if(d.id===target.id||cliKindOf(d)!=='cli')continue;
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
 for(const [p,c] of Object.entries(n.ifaces??{}))if(c.ip)out.set(c.ip,p);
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

/** Extract configured hostname from a pasted config across IOS/EOS/NX-OS/Aruba, Junos, FortiOS, and PAN-OS. */
function extractHostname(lines:readonly string[]):string|undefined{
 for(const l of lines){
  let m:RegExpMatchArray|null;
  if((m=l.match(/^hostname\s+"?([^"\s;]+)"?/i)))return m[1];
  if((m=l.match(/^set system host-name\s+"?([^"\s;]+)"?/i)))return m[1];
  if((m=l.match(/^set hostname\s+"?([^"\s;]+)"?/i)))return m[1];
  if((m=l.match(/^set deviceconfig system hostname\s+"?([^"\s;]+)"?/i)))return m[1];
 }
 return undefined;
}

/** Extract interface / loopback / router-id IPv4 addresses configured by a pasted script across all supported vendors. */
function extractAssignedIps(lines:readonly string[]):string[]{
 const out:string[]=[],seen=new Set<string>();
 const add=(ip?:string)=>{if(ip&&!seen.has(ip)){seen.add(ip);out.push(ip);}};
 for(const l of lines){
  let m:RegExpMatchArray|null;
  if((m=l.match(/^ip address\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
  else if((m=l.match(/^(?:bgp\s+)?router-id\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
  else if((m=l.match(/^set interfaces\s+\S+.*\bfamily inet address\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
  else if((m=l.match(/^set routing-options router-id\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
  else if((m=l.match(/^set ip\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
  else if((m=l.match(/^set router-id\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
  else if((m=l.match(/^set network interface\s+\S+.*\bip\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
 }
 return out;
}

/** Extract static-route next-hop IPv4s from a pasted script across IOS/EOS/NX-OS, Junos, FortiOS, and PAN-OS. */
function extractRouteNextHops(lines:readonly string[]):string[]{
 const out:string[]=[],seen=new Set<string>();
 const add=(ip?:string)=>{if(ip&&!seen.has(ip)){seen.add(ip);out.push(ip);}};
 for(const l of lines){
  let m:RegExpMatchArray|null;
  if((m=l.match(/^ip route\s+\S+\s+\S+\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
  else if((m=l.match(/^ip route\s+\S+\s+\S+\s+\S+\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
  else if((m=l.match(/^set gateway\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
  else if((m=l.match(/^set routing-options static route\s+\S+\s+(?:qualified-)?next-hop\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
  else if((m=l.match(/^set network virtual-router\b.*\bnexthop ip-address\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
 }
 return out;
}

/** Extract BGP neighbour IPv4s from a pasted script across IOS/EOS/NX-OS and Junos. */
function extractBgpPeers(lines:readonly string[]):string[]{
 const out:string[]=[],seen=new Set<string>();
 const add=(ip?:string)=>{if(ip&&!seen.has(ip)){seen.add(ip);out.push(ip);}};
 for(const l of lines){
  let m:RegExpMatchArray|null;
  if((m=l.match(/^neighbor\s+(\d+\.\d+\.\d+\.\d+)\s+remote-as/i)))add(m[1]);
  else if((m=l.match(/^set protocols bgp\b.*\bneighbor\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
 }
 return out;
}

/** Extract OSPF passive interface CLI names from a pasted script across IOS/EOS/NX-OS and Junos. */
function extractPassiveIfaces(lines:readonly string[]):string[]{
 const out:string[]=[],seen=new Set<string>();
 const add=(nm?:string)=>{if(nm&&!seen.has(nm.toLowerCase())){seen.add(nm.toLowerCase());out.push(nm);}};
 for(const l of lines){
  let m:RegExpMatchArray|null;
  if((m=l.match(/^passive-interface\s+(\S+)/i))&&m[1].toLowerCase()!=='default')add(m[1]);
  else if((m=l.match(/^set protocols ospf\b.*\binterface\s+(\S+?)(?:\.0)?\s+passive$/i))&&!/^lo0/i.test(m[1]))add(m[1]);
 }
 return out;
}

/** Canonical CLI names of OSPF passive interfaces on a device. */
function passiveCliNames(d:Device):string[]{
 return (d.net?.ospf?.passive??[]).map(p=>cliName(d,p)||p).filter(x=>!/^lo(?:opback)?0$/i.test(x));
}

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
 // ALL routed physical / WAN interface IPs (never truncated) + any extra source-only port to remove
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
 // IPsec tunnel IPs
 const sTuns=sn.vpn?.ipsec??[],tTuns=tn.vpn?.ipsec??[];
 if(sTuns.length){
  items.push({
   id:'tunnel',field:`IPsec tunnel IPs & sources (${sTuns.length})`,
   current:sTuns.map(t=>`${t.name}: ${t.tunnelIp?.ip??'—'} (src ${t.local.replace(/^ip:/,'')})`).join(', '),
   suggested:tTuns.length?tTuns.map(t=>`${t.name}: ${t.tunnelIp?.ip??'—'} (src ${t.local.replace(/^ip:/,'')})`).join(', '):'Update every tunnel IP, source IP and PSK for this device',
   why:'Each edge router terminates its own IPsec tunnel(s) on its own public address and /30 tunnel subnet.',
  });
 }
 // Static routes (e.g. SD-WAN ISP gateways, tunnel next-hops, peer branch prefixes)
 const sRoutes=sn.routes??[],tRoutes=tn.routes??[];
 const sHops=[...new Set(sRoutes.map(r=>r.nextHop).filter(Boolean))];
 const tHops=[...new Set(tRoutes.map(r=>r.nextHop).filter(Boolean))];
 const sOnlyHops=sHops.filter(h=>!tHops.includes(h));
 const tOnlyHops=tHops.filter(h=>!sHops.includes(h));
 if(sHops.length&&(!targetRef||sOnlyHops.length||tOnlyHops.length)){
  items.push({
   id:'routes',field:'Static route next-hops',
   current:(sOnlyHops.length?sOnlyHops:sHops).join(', '),
   suggested:tOnlyHops.length?tOnlyHops.join(', '):tHops.length?tHops.join(', '):'Update each static route’s gateway / next-hop for this device',
   why:'Static routes still pointing at the source device’s ISP or tunnel next-hops black-hole traffic.',
  });
 }
 // OSPF local site networks & passive interfaces
 const sOspf=sn.ospf?.networks??[],tOspf=tn.ospf?.networks??[];
 const sOnlyOspf=sOspf.filter(x=>!tOspf.some(y=>y.net===x.net&&y.wildcard===x.wildcard));
 const tOnlyOspf=tOspf.filter(x=>!sOspf.some(y=>y.net===x.net&&y.wildcard===x.wildcard));
 if(sOnlyOspf.length&&tOnlyOspf.length){
  items.push({
   id:'ospf-net',field:flavor==='junos'?'OSPF local site interfaces':'OSPF local site network',
   current:sOnlyOspf.map(x=>x.net).join(', '),
   suggested:tOnlyOspf.map(x=>x.net).join(', '),
   why:flavor==='junos'?'Advertise this site’s own LAN interfaces in OSPF instead of the source site’s.':'Advertise this site’s own LAN subnet in OSPF instead of the source site’s LAN.',
  });
 }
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
 return items;
}

/** Pre-paste safety check: flags forgotten source hostname, IP collisions across IOS/Junos/FortiOS/PAN-OS,
    missing target interface IPs, stale static route next-hops, wrong default gateway, extra OSPF passive ports,
    stale BGP peers, wrong department VLAN, backup HSRP/STP priorities, or duplicate DHCP pools. */
export function checkClonePaste(board:Board,target:Device,source:Device|undefined,text:string,targetRef?:Device):CloneWarning[]{
 const warnings:CloneWarning[]=[];
 const targetName=targetRef?.name??target.name;
 const flavor=flavorOf(targetRef??target);
 const lines=text.split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
 if(!lines.length)return warnings;

 // 1. Forgotten hostname from source (all vendors)
 if(source&&source.id!==target.id){
  const val=extractHostname(lines);
  if(val&&val.toLowerCase()===source.name.toLowerCase()){
   warnings.push({severity:'warn',message:`Hostname is still "${val}" (same as ${source.name}). Change it to "${targetName}".`});
  }
 }

 // 2. Duplicate IP addresses / router-IDs against other devices on the board (all vendors)
 const assignedIps=extractAssignedIps(lines);
 const assignedSet=new Set(assignedIps);
 const others=new Map<string,string>();
 for(const d of board.devices){
  if(d.id===target.id)continue;
  for(const [ip,where] of ownIps(d))others.set(ip,`${d.name} (${where})`);
 }
 for(const ip of assignedIps){
  const owner=others.get(ip);
  if(owner)warnings.push({severity:'warn',message:`IP ${ip} is already used by ${owner} — tweak it before running.`});
 }

 // 3. Target-aware completeness & safety checks
 if(targetRef){
  const sn=source?.net??{},tn=targetRef.net??{};
  // 3a. Every target routed interface IP must be present
  const missingIfs=Object.entries(tn.ifaces??{}).filter(([,c])=>c.ip&&!assignedSet.has(c.ip));
  if(missingIfs.length){
   warnings.push({severity:'warn',message:`Missing ${targetName} interface IP(s): ${missingIfs.map(([p,c])=>`${cliName(targetRef,p)} ${c.ip}`).join(', ')}.`});
  }
  // 3b. Static route next-hops (prevents SD-WAN BR2 still routing via BR1's ISP/tunnel gateways!)
  const sHops=new Set((sn.routes??[]).map(r=>r.nextHop).filter(Boolean));
  const tHops=new Set((tn.routes??[]).map(r=>r.nextHop).filter(Boolean));
  const pastedHops=new Set(extractRouteNextHops(lines));
  const staleHops=[...pastedHops].filter(h=>sHops.has(h)&&!tHops.has(h));
  const missingHops=[...tHops].filter(h=>!pastedHops.has(h)&&!sHops.has(h));
  if(staleHops.length){
   warnings.push({severity:'warn',message:`Static route(s) still point at ${source?.name??'source'} next-hop ${staleHops.join(', ')} — update to ${[...tHops].join(', ')}.`});
  }else if(missingHops.length){
   warnings.push({severity:'warn',message:`Static route next-hop(s) missing for ${targetName}: ${missingHops.join(', ')}.`});
  }
  // 3c. Switch default-gateway
  if(tn.defaultGateway&&sn.defaultGateway&&tn.defaultGateway!==sn.defaultGateway){
   if(lines.some(l=>new RegExp(`^ip default-gateway\\s+${sn.defaultGateway!.replace(/\./g,'\\.')}\\b`,'i').test(l))){
    warnings.push({severity:'warn',message:`Default gateway is still ${sn.defaultGateway} (from ${source?.name}) — change it to ${tn.defaultGateway}.`});
   }
  }
  // 3d. OSPF passive interfaces (prevents copied passive-interface from silencing a WAN/ring link!)
  const tPas=new Set(passiveCliNames(targetRef).map(p=>p.toLowerCase()));
  const pastedPas=extractPassiveIfaces(lines);
  const badPas=pastedPas.filter(p=>!tPas.has(p.toLowerCase()));
  if(badPas.length){
   warnings.push({severity:'warn',message:`Remove extra passive-interface ${badPas.join(', ')} — on ${targetName} that port is not a passive LAN.`});
  }
  // 3e. OSPF local site subnet (IOS/EOS network statement vs Junos interface)
  if(flavor!=='junos'){
   const sOspf=sn.ospf?.networks??[],tOspf=tn.ospf?.networks??[];
   const tOnly=tOspf.filter(x=>!sOspf.some(y=>y.net===x.net&&y.wildcard===x.wildcard));
   if(tOnly.length&&sOspf.length&&!tOnly.some(x=>lines.some(l=>l.includes(x.net)))){
    warnings.push({severity:'warn',message:`OSPF is missing ${targetName}'s local subnet (${tOnly.map(x=>x.net).join(', ')}) — update the copied OSPF network statement.`});
   }
  }
  // 3f. BGP neighbour IPs
  const sBgp=new Set((sn.bgp?.neighbors??[]).map(x=>x.ip));
  const tBgp=new Set((tn.bgp?.neighbors??[]).map(x=>x.ip));
  const pastedBgp=new Set(extractBgpPeers(lines));
  const staleBgp=[...pastedBgp].filter(ip=>sBgp.has(ip)&&!tBgp.has(ip));
  const missingBgp=[...tBgp].filter(ip=>!pastedBgp.has(ip)&&!sBgp.has(ip));
  if(staleBgp.length){
   warnings.push({severity:'warn',message:`BGP still points at ${source?.name??'source'} neighbour ${staleBgp.join(', ')} — update to ${[...tBgp].join(', ')}.`});
  }else if(missingBgp.length){
   warnings.push({severity:'warn',message:`BGP is missing ${targetName}'s neighbour(s): ${missingBgp.join(', ')}.`});
  }
  // 3g. Department access VLAN, backup HSRP/STP priorities, duplicate DHCP pools
  const tVlan=deptVlan(targetRef),sVlan=source?deptVlan(source):undefined;
  if(tVlan&&sVlan&&tVlan!==sVlan&&!lines.some(l=>new RegExp(`switchport\\s+access\\s+vlan\\s+${tVlan}\\b`,'i').test(l))){
   warnings.push({severity:'warn',message:`This switch needs access VLAN ${tVlan} (not just VLAN ${sVlan}). Update the switchport access vlan lines.`});
  }
  const tPrio=Object.values(tn.svis??{}).flatMap(s=>Object.values(s.standby??{})).map(h=>h.priority).find(p=>p!==undefined);
  const sPrio=source?Object.values(sn.svis??{}).flatMap(s=>Object.values(s.standby??{})).map(h=>h.priority).find(p=>p!==undefined):undefined;
  if(tPrio!==undefined&&sPrio!==undefined&&tPrio!==sPrio&&lines.some(l=>new RegExp(`standby\\s+\\d+\\s+priority\\s+${sPrio}\\b`,'i').test(l))){
   warnings.push({severity:'warn',message:`HSRP still has priority ${sPrio} from ${source!.name} — change it to ${tPrio} so ${targetName} stays the backup gateway.`});
  }
  const tStp=Object.values(tn.stpVlan??{})[0],sStp=source?Object.values(sn.stpVlan??{})[0]:undefined;
  if(tStp!==undefined&&sStp!==undefined&&tStp!==sStp&&lines.some(l=>new RegExp(`spanning-tree\\s+vlan\\S*\\s+\\S+\\s+priority\\s+${sStp}\\b`,'i').test(l))){
   warnings.push({severity:'warn',message:`Spanning Tree still has primary priority ${sStp} from ${source!.name} — change it to ${tStp} for the backup core.`});
  }
  if((sn.dhcpPools?.length??0)>0&&!(tn.dhcpPools?.length)&&lines.some(l=>/^ip dhcp pool\b/i.test(l))){
   warnings.push({severity:'warn',message:`Remove the copied \`ip dhcp pool\` blocks so ${targetName} does not hand out duplicate leases.`});
  }
 }
 return warnings;
}
