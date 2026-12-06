/* From-scratch build guide: an ordered checklist (rack → power → cable → console → base → L2 → L3 →
   services → endpoints → verify → save) with the exact CLI for every device, generated from the
   finished design so that typing it into factory-fresh gear rebuilds the same working network.
   Also: a factory-reset ("unconfigured") copy of a planned board, and a driver that applies a guide
   through the real consoles (runLiveCli / host shells) — used by tests and by a "do it for me" button. */
import {at,ports,rackLabel,type Board,type Device} from '../board.ts';
import {runLiveCli,consoleStartCli} from '../manage.ts';
import {runHostCommand} from '../hostShell.ts';
import {runningConfig} from '../cli/ios.ts';
import {junosSet} from '../cli/junos.ts';
import {cliName,flavorOf,mask2len,serverIfName} from '../cli/common.ts';
import {needsSetup} from '../cli/boot.ts';
import {ifName} from '../net/topology.ts';
import {hostAddressOf} from '../net/topology.ts';
import {createNetRuntime} from '../net/engine.ts';
import type {NetRuntime} from '../net/types.ts';
import {cablingSchedule} from '../export/data.ts';
import {deviceModelLabel} from '../references.ts';
import {deviceUnits} from '../board.ts';
import {powerProfile} from '../power.ts';

export type BuildPhase='rack'|'power'|'cable'|'console'|'base'|'l2'|'l3'|'services'|'endpoints'|'verify'|'save';
export type BuildStep={phase:BuildPhase;device?:string;title:string;why:string;
 /** Lines to type, in order, at this device's console (network gear) or shell (hosts). */
 cli?:string[];
 /** Where `cli` is typed: the device console (default for network gear) or the host's command shell. */
 shell?:'console'|'host';
 /** Command to confirm the step worked. */
 verify?:string;
 /** Web-UI / controller-managed devices: what to click; `apply` performs it in the lab. */
 ui?:string[];apply?:(b:Board)=>Board};

const NET=new Set(['switch','router','firewall']);
const HOST=new Set(['workstation','server','ap','phone']);
const isNet=(d:Device)=>NET.has(d.kind);
type Flav=ReturnType<typeof flavorOf>;
const CLI_FLAVORS=new Set<Flav>(['ios','nxos','eos','junos','fortios','panos','ftd','aruba']);
export const configurableByCli=(d:Device)=>isNet(d)&&CLI_FLAVORS.has(flavorOf(d));

/* ======================================================================== factory reset */
/** Same racks, devices, optics and cables, but every device as it ships: no configuration, hosts on DHCP. */
export function factoryReset(b:Board):Board{
 return {...b,devices:b.devices.map(d=>{
  if(isNet(d)){const {portProfiles:_p,net:_n,...rest}=d;void _p;void _n;return {...rest,disabled:[]} as Device;}
  if(HOST.has(d.kind))return {...d,net:{host:{mode:'dhcp' as const}}};
  return d;})};
}

/* ======================================================================== config text → phase blocks */
type Block={head:string;lines:string[]};
function blocks(text:string):Block[]{
 const out:Block[]=[];
 for(const raw of text.split('\n')){const l=raw.replace(/\s+$/,'');if(!l.trim())continue;
  if(/^\s/.test(l)&&out.length){if(!/^\s*!/.test(l))out[out.length-1].lines.push(l);continue;}
  if(/^[!:#]/.test(l))continue;out.push({head:l,lines:[]});}
 return out;
}
const DROP=/^(Building configuration|Current configuration|version |end$|no aaa new-model|spanning-tree extend system-id|ip forward-protocol nd|ip http|boot-|service timestamps|transceiver |hardware |platform |license udi|diagnostic |memory |redundancy|control-plane|ip ssh rsa|crypto pki|certificate|switch \d+ provision|system mtu routing|login on-|Cisco|interface Management|interface GigabitEthernet0\/0$|vrf definition Mgmt|\s*address-family|exit-address-family|^ *quit$)/;
function phaseOf(b:Block):'base'|'l2'|'l3'|'services'{
 const h=b.head.trim();
 if(/^(hostname|enable |username|service password|ip domain|no ip domain|banner|line |crypto key|ip ssh|license boot|aaa|feature )/.test(h))return 'base';
 if(/^(vlan |spanning-tree|vtp |port-channel load)/.test(h))return 'l2';
 if(/^interface /.test(h)){const body=b.lines.join('\n');if(/ip address|no switchport|encapsulation dot1Q|ip helper|^interface (Loopback|Vlan|vlan|loopback)/m.test(body+'\n'+h))return 'l3';return 'l2';}
 if(/^(ip dhcp|ntp |logging |snmp-server|ip dns|ip name-server|ip host )/.test(h))return 'services';
 return 'l3';
}
/** Lines that only describe hardware state or defaults and are not accepted (or needed) in config mode. */
const keepLine=(l:string)=>!DROP.test(l.trim())&&!/^\s*(transceiver|stopbits|no shutdown$)/.test(l)||/^\s*no shutdown$/.test(l);

/* ======================================================================== per-flavor configuration */
function iosLike(d:Device):Record<'base'|'l2'|'l3'|'services',string[]>{
 const f=flavorOf(d),bl=blocks(runningConfig(d)).filter(x=>!DROP.test(x.head.trim()));
 const out={base:[] as string[],l2:[] as string[],l3:[] as string[],services:[] as string[]};
 for(const x of bl){const ph=phaseOf(x),lines=[x.head,...x.lines].filter(keepLine);if(!lines.length)continue;
  // sub-mode blocks are closed with exit so the next block starts in global config
  out[ph].push(...lines,...(x.lines.length&&f!=='eos'?['exit']:x.lines.length?['exit']:[]));}
 if(f==='ios'&&(d.net?.ospf||d.net?.bgp)&&d.kind==='switch')out.base.unshift('license boot level network-advantage');
 return out;
}
/** FTD diagnostic CLI runs the IOS engine: IOS-style configuration built from the device state. */
function ftdLines(d:Device):Record<'base'|'l2'|'l3'|'services',string[]>{
 const n=d.net??{},base=[`hostname ${d.name.replace(/\s+/g,'-')}`],l3:string[]=[],svc:string[]=[];
 for(const p of ports(d)){const c=n.ifaces?.[p];if(!c)continue;const nm=cliName(d,p);
  l3.push(`interface ${nm}`,...(c.description?[` description ${c.description}`]:[]),...(c.ip?[` ip address ${c.ip} ${c.mask}`]:[' no ip address']),...(c.nat?[` ip nat ${c.nat}`]:[]),...(c.aclIn?[` ip access-group ${c.aclIn} in`]:[]),' no shutdown','exit');
  for(const [k,s] of Object.entries(c.sub??{}))l3.push(`interface ${nm}.${k}`,` encapsulation dot1Q ${s.vlan}`,` ip address ${s.ip} ${s.mask}`,...((s as {nat?:string}).nat?[` ip nat ${(s as {nat?:string}).nat}`]:[]),...((s as {aclIn?:string}).aclIn?[` ip access-group ${(s as {aclIn?:string}).aclIn} in`]:[]),'exit');}
 for(const r of n.routes??[])l3.push(`ip route ${r.prefix} ${r.mask} ${r.nextHop}`);
 for(const [name,acl] of Object.entries(n.acls??{})){l3.push(`ip access-list ${acl.type} ${name}`);for(const r of [...acl.rules].sort((a,z)=>a.seq-z.seq)){const a=(x?:string,w?:string)=>!x||x==='any'?'any':x.startsWith('host ')?x:`${x} ${w??'0.0.0.0'}`;
  l3.push(acl.type==='standard'?` ${r.seq} ${r.action} ${a(r.src,r.srcWild)}`:` ${r.seq} ${r.action} ${r.proto??'ip'} ${a(r.src,r.srcWild)} ${a(r.dst,r.dstWild)}`);}l3.push('exit');}
 if(n.nat?.overload)l3.push(`ip nat inside source list ${n.nat.overload.acl} interface ${cliName(d,n.nat.overload.iface)} overload`);
 if(n.ospf){l3.push(`router ospf ${n.ospf.pid}`,...(n.ospf.routerId?[` router-id ${n.ospf.routerId}`]:[]),...n.ospf.networks.map(x=>` network ${x.net} ${x.wildcard} area ${x.area}`),'exit');}
 for(const p of n.dhcpPools??[]){for(const e of p.excluded??[])svc.push(`ip dhcp excluded-address ${e.replace('-',' ')}`);svc.push(`ip dhcp pool ${p.name}`,` network ${p.network} ${p.mask}`,...(p.gateway?[` default-router ${p.gateway}`]:[]),...(p.dns?[` dns-server ${p.dns}`]:[]),'exit');}
 if(n.services?.dns?.enabled)svc.push('ip dns server');if(n.nameServers?.length)svc.push(`ip name-server ${n.nameServers.join(' ')}`);
 return {base,l2:[],l3,services:svc};
}
type Phased={pre:string[];phases:Record<'base'|'l2'|'l3'|'services',string[]>;enter:string[];leave:string[];save:string[];verify:Record<string,string>};
function deviceConfig(d:Device):Phased|undefined{
 const f=flavorOf(d);
 if(f==='ios'||f==='eos'||f==='nxos'||f==='aruba'){
  return {pre:[...(needsSetup(factoryDevice(d))?['no']:[]),...(f==='nxos'||f==='aruba'?[]:['enable'])],phases:iosLike(d),enter:['configure terminal'],leave:['end'],save:f==='nxos'?['copy running-config startup-config']:['write memory'],
   verify:{base:'show running-config | include hostname',l2:f==='nxos'?'show vlan brief':'show vlan brief',l3:f==='nxos'?'show ip interface brief':'show ip interface brief',services:'show running-config | section dhcp',save:'show startup-config'}};
 }
 if(f==='ftd')return {pre:['system support diagnostic-cli','enable'],phases:ftdLines(d),enter:['configure terminal'],leave:['end'],save:['write memory'],verify:{base:'show running-config',l3:'show route',services:'show running-config',save:'show running-config'}};
 if(f==='junos'){const all=junosSet(d).filter(l=>!/host-name/.test(l)||true);
  return {pre:[],phases:{base:all.filter(l=>/^set system/.test(l)),l2:all.filter(l=>/^set (vlans|interfaces \S+ unit 0 family ethernet-switching|protocols (rstp|lldp))/.test(l)),l3:all.filter(l=>/^set (interfaces|routing-options|protocols (ospf|bgp)|firewall|security)/.test(l)&&!/family ethernet-switching/.test(l)),services:all.filter(l=>/^set (system services|access|forwarding-options)/.test(l))},enter:['configure'],leave:['commit','exit'],save:[],verify:{l3:'show interfaces terse',save:'show system commit'}};}
 if(f==='fortios'){const bl=fosBlocks(runningConfig(d));return {pre:[],phases:{base:bl.filter(x=>/^config system (global|admin)/.test(x[0])).flat(),l2:[],l3:bl.filter(x=>/^config (system interface|router)/.test(x[0])).flat(),services:bl.filter(x=>!/^config (system (global|admin|interface)|router)/.test(x[0])).flat()},enter:[],leave:[],save:[],verify:{l3:'get router info routing-table all',services:'show firewall policy',save:'get system status'}};}
 if(f==='panos'){const all=runningConfig(d).split('\n').map(l=>l.trim()).filter(l=>/^set /.test(l));
  return {pre:[],phases:{base:all.filter(l=>/^set deviceconfig/.test(l)),l2:[],l3:all.filter(l=>/^set (network|zone)/.test(l)),services:all.filter(l=>!/^set (deviceconfig|network|zone)/.test(l))},enter:['configure'],leave:['commit','exit'],save:[],verify:{l3:'show routing route',services:'show running security-policy',save:'show jobs all'}};}
 return;
}
function fosBlocks(text:string):string[][]{const out:string[][]=[];let cur:string[]|undefined;
 for(const raw of text.split('\n')){const l=raw.trim();if(!l||l.startsWith('#'))continue;if(!cur&&/^config /.test(l)){cur=[l];continue;}if(cur){cur.push(l);if(l==='end'&&!/^\s/.test(raw)){out.push(cur);cur=undefined;}}}
 return out;}
const factoryDevice=(d:Device):Device=>{const {portProfiles:_p,net:_n,...rest}=d;void _p;void _n;return {...rest,disabled:[]} as Device;};

/* ======================================================================== hosts */
function hostLines(b:Board,d:Device):{cli:string[];verify:string}{
 const h=d.net?.host,os=d.kind==='workstation'?'windows':d.kind==='server'?'linux':'appliance',nicPort=(ports(d).find(p=>b.cables.some(c=>(c.a.device===d.id&&c.a.port===p)||(c.b.device===d.id&&c.b.port===p)))??ports(d)[0]),nic=d.kind==='server'?serverIfName(d,nicPort):ifName(d,nicPort);
 if(h?.mode==='static'&&h.ip&&h.mask){const len=mask2len(h.mask);
  if(os==='windows')return {cli:[`netsh interface ip set address "Ethernet" static ${h.ip} ${h.mask}${h.gateway?` ${h.gateway}`:''}`,...(h.dns?[`netsh interface ip set dns "Ethernet" static ${h.dns}`]:[])],verify:'ipconfig /all'};
  if(os==='linux')return {cli:[`ip addr add ${h.ip}/${len} dev ${nic}`,...(h.gateway?[`ip route add default via ${h.gateway}`]:[])],verify:'ip addr'};
  return {cli:[`ip address ${h.ip} ${h.mask}${h.gateway?` ${h.gateway}`:''}`,...(h.dns?[`ip dns ${h.dns}`]:[])],verify:'show ip'};
 }
 if(os==='windows')return {cli:['ipconfig /renew'],verify:'ipconfig /all'};
 if(os==='linux')return {cli:[`dhclient ${nic}`],verify:'ip addr'};
 return {cli:['ip address dhcp'],verify:'show ip'};
}

/* ======================================================================== the guide */
/** Ordered from-scratch build for a finished (configured) design. `probes` become the verify steps. */
export function buildGuide(target:Board,probes:{label:string;from:string;ip?:string;expect:'reach'|'block'}[]=[]):BuildStep[]{
 const S:BuildStep[]=[],byName=(x:Device,y:Device)=>x.name.localeCompare(y.name,'en',{numeric:true});
 const devs=[...target.devices].sort(byName),net=devs.filter(isNet);
 // rack & mount
 for(const r of target.racks){const list=target.devices.filter(d=>d.rack===r.id&&deviceUnits(d)>0).sort((a,z)=>z.unit-a.unit);if(!list.length)continue;
  S.push({phase:'rack',title:`Mount ${list.length} device${list.length===1?'':'s'} in ${rackLabel(target,r.id)||r.name}`,why:'Heavy and network gear goes in first, top-of-rack switches near the top, so cable runs are short and airflow is front-to-back.',ui:list.map(d=>`U${d.unit}${deviceUnits(d)>1?`–${d.unit+deviceUnits(d)-1}`:''}: ${d.name} (${deviceModelLabel(d)})`)});}
 const loose=devs.filter(d=>!d.rack&&(isNet(d)||d.kind==='server'));
 if(loose.length)S.push({phase:'rack',title:'Place desktop / shelf devices',why:'Devices without a rack position sit on a shelf or desk.',ui:loose.map(d=>`${d.name} (${deviceModelLabel(d)})`)});
 // power
 const pw=devs.filter(d=>d.kind!=='patch'&&(isNet(d)||d.kind==='server'||d.kind==='power'));
 if(pw.length)S.push({phase:'power',title:'Connect power',why:'Dual-PSU devices get one supply on the A feed and one on the B feed, so a feed or PDU failure does not take them down; PoE endpoints are powered by their switch.',
  ui:pw.map(d=>{const p=powerProfile(d);return `${d.name}: ${p.feed==='busbar'?'48 V busbar (slides into the rack)':p.feed==='ac'?(p.psuCount>=2?'PSU1 → PDU A, PSU2 → PDU B':'PSU → PDU A'):p.feed==='adapter'?'power adapter':'—'}`;})});
 // cabling, grouped by the first end's device
 const cab=cablingSchedule(target),groups=new Map<string,typeof cab>();for(const c of cab)(groups.get(c.from.device)??groups.set(c.from.device,[]).get(c.from.device)!).push(c);
 for(const [dev,list] of groups)S.push({phase:'cable',device:target.devices.find(d=>d.name===dev)?.id,title:`Cable ${dev} (${list.length})`,why:'Exact ports and cable types so every link comes up; label both ends with the cable ID.',ui:list.map(c=>`${c.id}: ${c.from.device} ${c.from.port} → ${c.to.device} ${c.to.port} · ${c.type} · ${c.length_m} m`),verify:'Link LEDs green on both ends (show interfaces status / show lldp neighbors)'});
 // console + config per device (network gear), phased
 const cfg=new Map<string,Phased>();
 for(const d of net){const c=configurableByCli(d)?deviceConfig(d):undefined;if(c)cfg.set(d.id,c);}
 for(const d of net){const c=cfg.get(d.id);
  if(c){if(c.pre.length)S.push({phase:'console',device:d.id,title:`Console into ${d.name}`,why:'Plug the console cable (RJ-45/USB) into the console port, 9600 8N1; on first boot skip the setup dialog and enter privileged mode.',cli:c.pre,verify:flavorOf(d)==='ftd'?'show version':'show version'});}
  else S.push({phase:'console',device:d.id,title:`Adopt ${d.name} in its management app`,why:`${deviceModelLabel(d)} is configured from a web UI or controller (no full CLI), so its settings are entered there.`,ui:uiSteps(d),apply:(b)=>copyConfig(b,target,d.id)});
 }
 const order:('base'|'l2'|'l3'|'services')[]=['base','l2','l3','services'];
 const TITLES={base:'Base settings (hostname, users, management access)',l2:'Layer 2 (VLANs, trunks, access ports, port-channels, spanning tree)',l3:'Layer 3 (interfaces, routing, NAT, ACLs)',services:'Services (DHCP, DNS, NTP, logging, SNMP)'};
 const WHY={base:'Name the device and secure access before anything else so it is identifiable and manageable.',l2:'VLANs must exist and links must be trunked before gateways (SVIs) can come up.',l3:'Gateways and routes connect the VLANs to each other and to the internet.',services:'With routing in place, DHCP pools and name/time services can hand addresses and settings to clients.'};
 for(const ph of order)for(const d of net){const c=cfg.get(d.id);if(!c)continue;const lines=c.phases[ph];if(!lines.length)continue;
  S.push({phase:ph,device:d.id,title:`${d.name}: ${TITLES[ph]}`,why:WHY[ph],cli:[...c.enter,...lines,...c.leave],...(c.verify[ph]?{verify:c.verify[ph]}:{})});}
 // endpoints after services (DHCP must answer)
 for(const d of devs.filter(x=>HOST.has(x.kind)&&x.net?.host)){const h=hostLines(target,d);
  S.push({phase:'endpoints',device:d.id,title:`${d.name}: ${d.net?.host?.mode==='static'?'static address':'get an address by DHCP'}`,why:d.net?.host?.mode==='static'?'Servers and infrastructure keep fixed addresses so clients and DNS always find them.':'Clients lease an address, gateway and DNS server from the DHCP pool of their VLAN.',cli:h.cli,shell:'host',verify:h.verify});}
 // verify
 for(const p of probes){const d=at(target,p.from);if(!d||!p.ip)continue;const host=HOST.has(d.kind);
  S.push({phase:'verify',device:p.from,title:`${p.expect==='reach'?'Verify':'Verify blocked'}: ${p.label}`,why:p.expect==='reach'?'An end-to-end ping proves addressing, switching, routing and NAT all work.':'Security policy must stop this traffic.',cli:[host&&d.kind==='workstation'?`ping ${p.ip}`:`ping ${p.ip}`],shell:host?'host':'console',verify:p.expect==='reach'?'Replies (!!!!! / Reply from)':'Request timed out / U.U.U'});}
 // save
 for(const d of net){const c=cfg.get(d.id);if(c?.save.length)S.push({phase:'save',device:d.id,title:`Save ${d.name}`,why:'Running configuration lives in RAM; saving it to startup-config keeps it after a reload.',cli:c.save,...(c.verify.save?{verify:c.verify.save}:{})});}
 return S;
}
function uiSteps(d:Device):string[]{
 const n=d.net??{},out:string[]=[];
 for(const [p,c] of Object.entries(n.ifaces??{})){if(c.ip)out.push(`Interface ${cliName(d,p)}: ${c.ip}/${mask2len(c.mask??'255.255.255.0')}${c.nat==='outside'?' (WAN)':''}`);for(const [k,s] of Object.entries(c.sub??{}))out.push(`Network VLAN ${k}: gateway ${s.ip}/${mask2len(s.mask)}`);}
 for(const p of n.dhcpPools??[])out.push(`DHCP for ${p.network}/${mask2len(p.mask)}: gateway ${p.gateway}, DNS ${p.dns}`);
 for(const [v,nm] of Object.entries(n.vlans??{}))out.push(`VLAN ${v} ${nm}`);
 for(const [p,pr] of Object.entries(d.portProfiles??{}))out.push(`Port ${cliName(d,p)}: ${pr.mode==='access'?`access VLAN ${pr.vlan}`:`trunk ${pr.allowed.join(',')}`}`);
 if(n.nat?.overload)out.push('NAT (masquerade) on the WAN port');
 for(const r of n.routes??[])out.push(`Static route ${r.prefix}/${mask2len(r.mask)} via ${r.nextHop}`);
 return out.length?out:['Adopt the device; defaults are fine for this design.'];
}
function copyConfig(b:Board,target:Board,id:string):Board{const t=at(target,id);if(!t)return b;
 return {...b,devices:b.devices.map(d=>d.id===id?{...d,...(t.net?{net:structuredClone(t.net)}:{}),...(t.portProfiles?{portProfiles:structuredClone(t.portProfiles)}:{}),disabled:[...t.disabled]}:d)};}

/* ======================================================================== driver */
export type ApplyLog={step:number;device?:string;line:string;output:string;error:boolean}[];
const ERR=/^%|Invalid input|Unknown command|command parse error|Syntax error|Incomplete command|Ambiguous command|not supported|Validation Error|Commit failed/im;
/** Type every step's CLI into the right console/shell of `board` (one session per device), run `apply` for UI steps. */
export function applyGuide(board:Board,steps:BuildStep[],rt:NetRuntime=createNetRuntime(),o:{phases?:BuildPhase[]}={}):{board:Board;log:ApplyLog}{
 let b=board;const log:ApplyLog=[],sess=new Map<string,ReturnType<typeof consoleStartCli>>();
 steps.forEach((s,i)=>{
  if(o.phases&&!o.phases.includes(s.phase))return;
  if(s.apply){b=s.apply(b);return;}
  if(!s.cli||!s.device||s.phase==='verify')return;
  const d=at(b,s.device);if(!d)return;
  for(const line of s.cli){
   if(s.shell==='host'){const r=runHostCommand(b,rt,d.id,line);b=r.board;log.push({step:i,device:d.name,line,output:r.output,error:/failed|Error|invalid|not/i.test(r.output.split('\n')[0]??'')&&!/^$/.test(r.output)});continue;}
   let ss=sess.get(d.id)??consoleStartCli(at(b,d.id)!);
   const r=runLiveCli(b,d.id,ss,line,rt);b=r.board;ss=r.session;sess.set(d.id,ss);
   log.push({step:i,device:d.name,line,output:r.output,error:ERR.test(r.output)&&!/LICENSE-4|% use 'write'|%LINK|%LINEPROTO|%SYS-5|%OSPF-5|%EC-5/.test(r.output)});
  }
 });
 return {board:b,log};
}
export {hostAddressOf};
