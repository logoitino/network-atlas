/* "Load & tweak from another device" (v78): real-world rollout workflow.
   Pulls a clean, pasteable config from an already-configured peer, highlights the exact lines that
   must change for the new device's role/floor/department, and warns before pasting if a hostname,
   IP address, STP priority or DHCP pool still collides across IOS/EOS/NX-OS/Aruba/Junos/FortiOS/PAN-OS. */
import type {Board,Device} from '../board.ts';
import {flavorOf} from '../cli/common.ts';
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
 // SITEB-RTR / SITEC-SW / SITED-RTR -> SITEA-RTR / SITEA-SW
 if((m=target.name.match(/^(SITE)([B-Z])(-.+)$/i))){const hit=findBy(`${m[1]}A${m[3]}`);if(hit)return hit;}
 // BR2-FW / BR2-SW / SITE2-RTR -> BR1-FW / BR1-SW / SITE1-RTR
 if((m=target.name.match(/^(BR|SITE)([2-9]\d*)(-.+)$/i))){const hit=findBy(`${m[1]}1${m[3]}`);if(hit)return hit;}
 // Trailing number: CORE-2 -> CORE-1, D-SW2 -> D-SW1, leaf-02 -> leaf-01, R2 -> R1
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
  // IOS / EOS / NX-OS / Aruba / FTD
  if((m=l.match(/^ip address\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
  else if((m=l.match(/^(?:bgp\s+)?router-id\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
  // Junos (`set interfaces … family inet address 10.0.0.1/30`, `set routing-options router-id 10.0.0.1`)
  else if((m=l.match(/^set interfaces\s+\S+.*\bfamily inet address\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
  else if((m=l.match(/^set routing-options router-id\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
  // FortiOS (`set ip 10.41.0.1 255.255.255.0`, `set router-id 10.0.0.1`)
  else if((m=l.match(/^set ip\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
  else if((m=l.match(/^set router-id\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
  // PAN-OS (`set network interface ethernet ethernet1/1 layer3 ip 10.0.0.1/24`)
  else if((m=l.match(/^set network interface\s+\S+.*\bip\s+(\d+\.\d+\.\d+\.\d+)/i)))add(m[1]);
 }
 return out;
}

/** Lines the learner needs to tweak when copying `source`'s config onto `target` (with exact suggestions when `targetRef` is known). */
export function tweakChecklist(source:Device,target:Device,targetRef?:Device):TweakItem[]{
 const items:TweakItem[]=[];
 const targetName=targetRef?.name??target.name;
 const sn=source.net??{},tn=targetRef?.net??{};
 items.push({
  id:'hostname',field:'Hostname',current:source.name,suggested:targetName,
  why:'Every device needs its own hostname so prompts, syslog and LLDP/CDP identify it cleanly.',
 });
 // Loopback0 / OSPF router-id
 const sLo=sn.loopbacks?.['0']?.ip,tLo=tn.loopbacks?.['0']?.ip;
 const sRid=sn.ospf?.routerId,tRid=tn.ospf?.routerId;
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
   suggested:tFirst?.ip?(sSvis.length===1?`Vlan${first[0]}: ${tFirst.ip}`:`e.g. Vlan${first[0]}: ${tFirst.ip} (increment each SVI host IP)`):'Assign unique SVI host IP(s) for this switch',
   why:'Two switches sharing the same SVI IP collide on every VLAN—only the HSRP/VRRP virtual IP stays the same.',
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
 // Routed physical / WAN interface IPs
 const sRouted=Object.entries(sn.ifaces??{}).filter(([,c])=>c.ip);
 if(sRouted.length){
  const tRouted=Object.entries(tn.ifaces??{}).filter(([,c])=>c.ip);
  items.push({
   id:'routed',field:`Routed / WAN interface IPs (${sRouted.length})`,
   current:sRouted.slice(0,2).map(([p,c])=>`${p}: ${c.ip}`).join(', '),
   suggested:tRouted.length?tRouted.slice(0,2).map(([p,c])=>`${p}: ${c.ip}`).join(', '):'Update each routed interface to this device\'s own point-to-point subnet',
   why:'Each circuit and core uplink has its own point-to-point subnet (and backup edges raise OSPF cost).',
  });
 }
 // Tunnel IPs
 const sTun=sn.vpn?.ipsec?.[0],tTun=tn.vpn?.ipsec?.[0];
 if(sTun){
  const sl=sTun.local.replace(/^ip:/,''),tl=tTun?.local.replace(/^ip:/,'');
  items.push({
   id:'tunnel',field:'IPsec tunnel IP & source',
   current:`${sTun.name}: ${sTun.tunnelIp?.ip??'—'} (source ${sl})`,
   suggested:tTun?`${tTun.name}: ${tTun.tunnelIp?.ip??'—'} (source ${tl})`:'Update tunnel IP, source IP and PSK for this edge router',
   why:'Each edge router terminates its own IPsec tunnel on its own ISP public address.',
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
 // OSPF site-specific LAN network statement (e.g. Site A 10.51.0.0 -> Site B 10.52.0.0 in 4-Site Remote Ring)
 const sOspf=sn.ospf?.networks??[],tOspf=tn.ospf?.networks??[];
 const sOnly=sOspf.filter(x=>!tOspf.some(y=>y.net===x.net&&y.wildcard===x.wildcard));
 const tOnly=tOspf.filter(x=>!sOspf.some(y=>y.net===x.net&&y.wildcard===x.wildcard));
 if(sOnly.length&&tOnly.length){
  items.push({
   id:'ospf-net',field:'OSPF local site network',
   current:sOnly.map(x=>`${x.net}`).join(', '),
   suggested:tOnly.map(x=>`${x.net}`).join(', '),
   why:'Advertise this site’s own LAN subnet in OSPF instead of the source site’s LAN.',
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
    wrong department VLAN, backup HSRP/STP priorities, or duplicate DHCP pools. */
export function checkClonePaste(board:Board,target:Device,source:Device|undefined,text:string,targetRef?:Device):CloneWarning[]{
 const warnings:CloneWarning[]=[];
 const targetName=targetRef?.name??target.name;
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
 const others=new Map<string,string>();
 for(const d of board.devices){
  if(d.id===target.id)continue;
  for(const [ip,where] of ownIps(d))others.set(ip,`${d.name} (${where})`);
 }
 for(const ip of extractAssignedIps(lines)){
  const owner=others.get(ip);
  if(owner)warnings.push({severity:'warn',message:`IP ${ip} is already used by ${owner} — tweak it before running.`});
 }

 // 3. Expected department VLAN, backup HSRP/STP priorities, and duplicate DHCP pools when a target is known
 if(targetRef){
  const tVlan=deptVlan(targetRef),sVlan=source?deptVlan(source):undefined;
  if(tVlan&&sVlan&&tVlan!==sVlan&&!lines.some(l=>new RegExp(`switchport\\s+access\\s+vlan\\s+${tVlan}\\b`,'i').test(l))){
   warnings.push({severity:'warn',message:`This switch needs access VLAN ${tVlan} (not just VLAN ${sVlan}). Update the switchport access vlan lines.`});
  }
  const tPrio=Object.values(targetRef.net?.svis??{}).flatMap(s=>Object.values(s.standby??{})).map(h=>h.priority).find(p=>p!==undefined);
  const sPrio=source?Object.values(source.net?.svis??{}).flatMap(s=>Object.values(s.standby??{})).map(h=>h.priority).find(p=>p!==undefined):undefined;
  if(tPrio!==undefined&&sPrio!==undefined&&tPrio!==sPrio&&lines.some(l=>new RegExp(`standby\\s+\\d+\\s+priority\\s+${sPrio}\\b`,'i').test(l))){
   warnings.push({severity:'warn',message:`HSRP still has priority ${sPrio} from ${source!.name} — change it to ${tPrio} so ${targetName} stays the backup gateway.`});
  }
  const tStp=Object.values(targetRef.net?.stpVlan??{})[0],sStp=source?Object.values(source.net?.stpVlan??{})[0]:undefined;
  if(tStp!==undefined&&sStp!==undefined&&tStp!==sStp&&lines.some(l=>new RegExp(`spanning-tree\\s+vlan\\S*\\s+\\S+\\s+priority\\s+${sStp}\\b`,'i').test(l))){
   warnings.push({severity:'warn',message:`Spanning Tree still has primary priority ${sStp} from ${source!.name} — change it to ${tStp} for the backup core.`});
  }
  if((source?.net?.dhcpPools?.length??0)>0&&!(targetRef.net?.dhcpPools?.length)&&lines.some(l=>/^ip dhcp pool\b/i.test(l))){
   warnings.push({severity:'warn',message:`Remove the copied \`ip dhcp pool\` blocks so ${targetName} does not hand out duplicate leases.`});
  }
  const sOspf=source?.net?.ospf?.networks??[],tOspf=targetRef.net?.ospf?.networks??[];
  const tOnly=tOspf.filter(x=>!sOspf.some(y=>y.net===x.net&&y.wildcard===x.wildcard));
  if(tOnly.length&&sOspf.length&&!tOnly.some(x=>lines.some(l=>l.includes(x.net)))){
   warnings.push({severity:'warn',message:`OSPF is missing ${targetName}'s local subnet (${tOnly.map(x=>x.net).join(', ')}) — update the copied OSPF network statement.`});
  }
 }
 return warnings;
}
