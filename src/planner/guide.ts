/* From-scratch build guide: an ordered checklist (rack → power → cable → console → base → L2 → L3 →
   services → endpoints → verify → save) with the exact CLI for every device, generated from the
   finished design so that typing it into factory-fresh gear rebuilds the same working network.
   Also: a factory-reset ("unconfigured") copy of a planned board, and a driver that applies a guide
   through the real consoles (runLiveCli / host shells) — used by tests and by a "do it for me" button. */
import {showCommandsFor} from '../cli/intents.ts';
import {consoleSource,isTerminalServer,servicePorts} from '../service.ts';
import {at,ports,rackLabel,type Board,type Device} from '../board.ts';
import {withBoardCache} from '../hardware.ts';
import {runLiveCli,consoleStartCli} from '../manage.ts';
import {runHostCommand} from '../hostShell.ts';
import {runningConfig} from '../cli/ios.ts';
import {junosSet} from '../cli/junos.ts';
import {cliName,flavorOf,ip2n,longIf,mask2len,n2ip,serverIfName} from '../cli/common.ts';
import {portDisplayName} from '../portNames.ts';
import {needsSetup} from '../cli/boot.ts';
import {ifName,wifiAssociations} from '../net/topology.ts';
import {hostAddressOf} from '../net/topology.ts';
import {createNetRuntime} from '../net/engine.ts';
import type {NetRuntime} from '../net/types.ts';
import {cablingSchedule} from '../export/data.ts';
import {deviceModelLabel,realPortName} from '../references.ts';
import {deviceUnits} from '../board.ts';
import {powerProfile} from '../power.ts';
import {featureSupport} from '../specs/index.ts';
import {commissioningSteps} from './commission.ts';
import {compileUnifi,isUnifi,type USite} from '../cli/unifi.ts';
import {poolSpan} from '../net/dhcpPool.ts';

export type BuildPhase='survey'|'receiving'|'rack'|'power'|'cable'|'label'|'inspect'|'certify'|'console'|'firmware'|'base'|'l2'|'l3'|'services'|'endpoints'|'verify'|'save'|'burnin'|'failover'|'acceptance'|'handover';
/** Guide order (commissioning phases around the configuration phases). */
export const PHASE_ORDER:BuildPhase[]=['survey','receiving','rack','power','cable','label','inspect','certify','console','firmware','base','l2','l3','services','endpoints','verify','save','burnin','failover','acceptance','handover'];
export type BuildStep={phase:BuildPhase;device?:string;title:string;why:string;
 /** Lines to type, in order, at this device's console (network gear) or shell (hosts). */
 cli?:string[];
 /** Where `cli` is typed: the device console (default for network gear) or the host's command shell. */
 shell?:'console'|'host';
 /** Command to confirm the step worked. */
 verify?:string;
 /** Simulator check for commissioning steps (rack power, link budgets, failover pings …): run it on the current board. */
 check?:(b:Board)=>{ok:boolean;detail:string};
 /** Web-UI / controller-managed devices: what to click; `apply` performs it in the lab. */
 ui?:string[];apply?:(b:Board)=>Board;
 /** Optional pro-install commissioning step (survey, BOM, labels, certification, burn-in, handover): home and small-business
     guides show these in a collapsed "Pro install extras (optional)" group after the hands-on steps. */
 extra?:boolean;
 /** Plug-and-play gear (unmanaged switch): the only action is to confirm it is plugged in. */plugIn?:boolean;
 /** Not simulated in the lab (how-to guides): a manual tick, never counted as lab-verified or as the learner's score. */realGear?:boolean};

const NET=new Set(['switch','router','firewall']);
const HOST=new Set(['workstation','server','ap','phone']);
/** ISP / carrier gear is provisioned by the provider: kept as-is in the factory build and not part of the guide. */
/* INET: a lab's stand-in for the rest of the internet (bgp-te AS 64999), the provider's like ISP-A / ISP-B (HANDOFF 8b) */
export const providerOwned=(d:Device)=>/^(ISP|MPLS-PE|INET\b)/.test(d.name)||/carrier|internet/i.test(d.name);
const isNet=(d:Device)=>NET.has(d.kind)&&!providerOwned(d);
/** A device name without its descriptive suffix: "Home switch (unmanaged)" → "Home switch", "ISP ONT (carrier)" → "ISP ONT". */
export const shortName=(n:string)=>n.replace(/\s*\([^)]*\)\s*$/,'');
/** Guide-step check: the host really has its address (DHCP lease / static) on the current board. */
function addrCheck(b:Board,t:Device):{ok:boolean;detail:string}{
 const d=at(b,t.id);if(!d)return {ok:false,detail:`${t.name} is not on the board`};
 if(t.net?.host?.mode==='static'){const ip=t.net.host.ip;return d.net?.host?.ip===ip?{ok:true,detail:`${t.name} has ${ip}`}:{ok:false,detail:`${t.name} should have static ${ip}`};}
 const lease=d.net?.lease?.ip;return lease&&!lease.startsWith('169.254.')?{ok:true,detail:`${t.name} leased ${lease}`}:{ok:false,detail:`${t.name} has no DHCP lease yet — Desktop → IP Configuration → DHCP / Renew (or ipconfig /renew)`};
}
/** Guide-step check for a verify ping, on a fresh simulator (no warmed ARP): reach = replies; block = no replies to the target while
    the source still reaches its own gateway (so a broken network never passes as "blocked"). */
const LEASED=new WeakMap<Board,Board>();
function leasedAll(b0:Board,rt:NetRuntime):Board{const h=LEASED.get(b0);if(h)return h;let b=b0;for(const x of b0.devices)if(x.net?.host?.mode==='dhcp'&&!x.net.lease){try{b=rt.dhcpRenew(b,x.id).board;}catch{/* no server */}}LEASED.set(b0,b);return b;}
function probeCheck(b:Board,from:string,ip0:string,expect:'reach'|'block',targetId?:string):{ok:boolean;detail:string}{
 const d=at(b,from);if(!d)return {ok:false,detail:'Source device missing'};
 try{const rt=createNetRuntime();
  // DHCP clients that have not asked yet (phones, cameras, APs) lease on their own once DHCP works — as on a real network
  b=leasedAll(b,rt);
  // the target as it is now (a DHCP client may lease a different address than the design shows)
  const td=targetId?at(b,targetId):undefined,ip=(td&&hostAddressOf(td)?.ip)||ip0;
  const got=(dst:string)=>(rt.ping(b,from,dst,{count:5}).replies??[]).filter((r:{type:string})=>r.type==='echo-reply').length;
  const n=got(ip);if(expect==='reach')return n?{ok:true,detail:`${n}/5 replies from ${ip}`}:{ok:false,detail:`No replies from ${ip} yet`};
  const gw=hostAddressOf(d)?.gateway;if(!gw||!got(gw))return {ok:false,detail:`${d.name} must first reach its gateway${gw?` (${gw})`:''} — then this ping must fail`};
  return n?{ok:false,detail:`${ip} still answers — it should be blocked`}:{ok:true,detail:`Blocked: no replies from ${ip}, gateway ${gw} reachable`};}
 catch(e){return {ok:false,detail:(e as Error).message};}
}
/** All verify (ping) steps pass on the board — required, with the level objectives, for the career badge. */
export function guideVerified(b:Board,steps:BuildStep[]):{ok:boolean;passed:number;total:number;failing:string[]}{
 const v=steps.filter(s=>s.phase==='verify'&&s.check),r=v.map(s=>({s,c:s.check!(b)}));
 const failing=r.filter(x=>!x.c.ok).map(x=>x.s.title);return {ok:failing.length===0,passed:r.length-failing.length,total:r.length,failing};
}
type Flav=ReturnType<typeof flavorOf>;
const CLI_FLAVORS=new Set<Flav>(['ios','iosxr','nxos','eos','junos','fortios','panos','aruba','sonic','ciena']); // FTD is configured in FDM/FMC (its diagnostic CLI is read-only)
export const configurableByCli=(d:Device)=>isNet(d)&&CLI_FLAVORS.has(flavorOf(d))&&(flavorOf(d)!=='ciena'||d.modelKey==='ciena-8112');

/* ======================================================================== factory reset */
/** Same racks, devices, optics and cables, but every device as it ships: no configuration, hosts on DHCP. */
/** Hostname a device ships with (IOS `Switch`/`Router`, NX-OS `switch`, EOS `localhost`, FTD `firepower`, FortiGate/PA model). */
export function factoryName(d:Device):string{
 const f=flavorOf(d),m=String(d.modelKey??d.reference??'');
 if(f==='ios')return d.kind==='router'?'Router':'Switch';
 if(f==='nxos')return 'switch';if(f==='eos')return 'localhost';if(f==='ftd')return 'firepower';
 if(f==='fortios')return m.startsWith('fs-')?'FortiSwitch':'FortiGate-'+m.replace(/^fortigate-/,'').toUpperCase();
 if(f==='panos')return m.toUpperCase();
 return d.name; // other CLIs keep the inventory name (their hostname command does not rename the device in the lab)
}
export function factoryReset(b:Board):Board{
 return {...b,cables:b.cables.map(c=>{const {label:_l,...rest}=c as typeof c&{label?:string};void _l;return rest as typeof c;}),devices:b.devices.map(d=>{
  if(isNet(d)){const {portProfiles:_p,net:_n,...rest}=d;void _p;void _n;return {...rest,name:factoryName(d),disabled:[]} as Device;}
  // hosts out of the box: DHCP; a Wi-Fi client keeps the network it will join (its saved Wi-Fi profile). Learner-driven levels
  // call learnerWifi() (src/net/wifiClient.ts) so laptops join only when the learner connects them.
  // a factory reset clears configuration, not the machine: a Windows Server stays a Windows Server, so the guide
  // types PowerShell at it and its shell answers in PowerShell
  if(HOST.has(d.kind)){const os=(d.net?.host as {os?:string}|undefined)?.os;
   return {...d,net:{host:{mode:'dhcp' as const,...(os?{os:os as 'windows'|'linux'}:{})},...(d.net?.wifi?{wifi:structuredClone(d.net.wifi)}:{})}};}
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
const DROP=/^(Building configuration|Current configuration|version |end$|no aaa new-model|no service password-encryption|spanning-tree extend system-id|ip forward-protocol nd|ip http|boot-|service timestamps|transceiver |hardware |platform |license udi|diagnostic |memory |redundancy|control-plane|ip ssh rsa|crypto pki|certificate|switch \d+ provision|system mtu routing|login on-|Cisco|interface Management|interface GigabitEthernet0\/0$|vrf definition Mgmt|exit-address-family|^ *quit$)/;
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
/** Indented config → typed lines: a line followed by deeper-indented lines opens a sub-mode; leaving it types `exit`
    (NX-OS `router bgp` → `neighbor` → `address-family` nest three deep). Ends back in global configuration mode. */
/** Commands that enter a configuration sub-mode (others, like NX-OS `address-family`, stay in the current mode in this lab CLI). */
const OPENER=/^(interface|router|vlan|line|ip dhcp pool|ip access-list|neighbor|class-map|policy-map|vrf context|key chain|monitor session|track|ip sla|object network|spanning-tree mst configuration|redundancy|standby|hsrp|vrrp|archive)\b/;
function nest(lines:string[]):string[]{
 const ind=(l:string)=>l.length-l.trimStart().length,out:string[]=[],open:number[]=[];
 lines.forEach((l,i)=>{const me=ind(l);while(open.length&&me<=open[open.length-1]){out.push('exit');open.pop();}
  out.push(l);const nx=lines[i+1];if(nx!==undefined&&ind(nx)>me&&OPENER.test(l.trim()))open.push(me);});
 while(open.length){out.push('exit');open.pop();}
 return out;
}
function iosLike(d:Device):Record<'base'|'l2'|'l3'|'services',string[]>{
 const f=flavorOf(d),n=d.net??{};
 // what you type, not what the device prints: plain-text secrets (hashed in show run) and RSA keys before SSH v2
 let typed=cfgText(d).replace(/^username (\S+) privilege (\d+) secret \d+ \S+$/gm,(m,u:string,p:string)=>{const x=(n.users??[]).find(y=>y.name===u);return x?.secret?`username ${u} privilege ${p} secret ${x.secret}`:m;})
  .replace(/^enable secret \d+ \S+$/m,m=>n.enableSecret?`enable secret ${n.enableSecret}`:m)
  .replace(/^ip ssh version 2$/m,f==='nxos'?'ip ssh version 2':f==='eos'?'':`crypto key generate rsa modulus 2048\nip ssh version 2`);
 // AUDIT A198: EOS has SSH on by default and configures it under `management ssh` — there is no key to generate and no
 // `ip ssh version`, so nothing is typed for it. AUDIT A211: NX-OS names a syslog server with `logging server`.
 if(f==='nxos')typed=typed.replace(/^logging host (\S+)$/gm,'logging server $1');
 // NX-OS says the same things differently: a role instead of a privilege level, `feature ssh` instead of an SSH
 // version, a hyphen in `ip domain-name`, and no enable password at all (the network-admin role is the privilege).
 // A routed spine with no VLANs has no spanning tree to set either. Type each platform's own words.
 if(f==='nxos'){const routed=d.kind!=='switch'||!Object.keys(n.vlans??{}).length;
  const plain=(u:string)=>(n.users??[]).find(y=>y.name===u)?.secret;
  // the hashed password the config prints is not typeable: put the real one back, in either rendered form
  typed=typed.replace(/^username (\S+) privilege (\d+) secret (?:\d+ )?(\S+)$/gm,(_m,u:string,p:string,sec:string)=>`username ${u} password ${plain(u)??sec} role ${Number(p)>=15?'network-admin':'network-operator'}`)
   .replace(/^username (\S+) password (?:\d+ )?(\S+)\s+role (\S+)$/gm,(m,u:string,sec:string,role:string)=>plain(u)?`username ${u} password ${plain(u)} role ${role}`:m)
   .replace(/^enable secret .*$/gm,'').replace(/^ip ssh version 2$/m,'feature ssh').replace(/^ip domain name /m,'ip domain-name ')
   .replace(/^spanning-tree mode (?:rapid-)?pvst$/gm,routed?'':'spanning-tree mode rapid-pvst').replace(/\n{2,}/g,'\n');}
 const bl=blocks(typed).filter(x=>!DROP.test(x.head.trim()));
 const out={base:[] as string[],l2:[] as string[],l3:[] as string[],services:[] as string[]};
 for(const x of bl){if(f==='eos'&&/^spanning-tree mode mstp$/.test(x.head.trim()))continue; /* MSTP is the EOS default: nothing to type; any other mode is a real step (checker N1) */if(f==='aruba'&&/^https-server/.test(x.head))continue;const ph=phaseOf(x),lines=[x.head,...x.lines].filter(keepLine);if(!lines.length)continue;
  // factory interfaces (SVIs, routed ports) can start shut: bring every configured interface up explicitly
  if(f!=='aruba'&&/^interface /.test(x.head)&&!lines.some(l=>/^\s*(no )?shutdown$/.test(l)))lines.push(' no shutdown');
  out[ph].push(...nest(lines));}
 // the licence level is its own step (save + reload), never typed inline
 for(const k of Object.keys(out) as (keyof typeof out)[])out[k]=out[k].filter(l=>!/^license boot level /.test(l.trim()));
 // exclusions are copied into pools that already exist, so they follow the pools
 const ex=out.services.filter(l=>/^ip dhcp excluded-address/.test(l));out.services=[...out.services.filter(l=>!/^ip dhcp excluded-address/.test(l)),...ex];
 // IPsec VTIs: the running-config does not render crypto today, so type them from the tunnel definitions. Without
 // this a VPN design builds with no tunnels and every remote check fails.
 // Order matters on a real console, so the step types in the order a device accepts: interfaces, then the tunnels
 // (the SLA probe is sourced from one), then the SLA/track objects, then the routes that depend on them.
 if(f==='ios'){
  const isSla=(l:string)=>/^(ip sla|track )/.test(l.trim())||/^ (icmp-echo|frequency|timeout|threshold)/.test(l);
  const isRoute=(l:string)=>/^ip route /.test(l.trim());
  const bare=(ls:string[])=>ls.filter(l=>l.trim()!=='exit');            // re-nested below, so old exits would double up
  const src=bare(out.l3);
  const sla=src.filter(isSla),routes=src.filter(isRoute),rest=src.filter(l=>!isSla(l)&&!isRoute(l));
  out.l3=nest([...rest,...iosCryptoLines(d),...sla,...routes]);
 }
 return out;
}
/** `crypto` and `interface Tunnel` lines for every IPsec VTI on an IOS device, in the order the CLI accepts them. */
function iosCryptoLines(d:Device):string[]{
 const tun=(d.net?.vpn?.ipsec??[]).filter(t=>t.kind==='vti'&&t.tunnelIp);
 if(!tun.length)return [];
 const out:string[]=[];let n=10;
 const ike=tun[0].ike,esp=tun[0].esp;
 const encCli=(x:string)=>x.replace(/^aes-?(\d+)$/,'aes $1'); // the CLI word is `aes 256`; the stored value is aes256
 out.push(`crypto isakmp policy ${n}`,` encryption ${encCli(ike.enc)}`,` hash ${ike.hash}`,` authentication pre-share`,` group ${ike.dh}`);
 for(const t of tun)out.push(`crypto isakmp key ${t.psk} address ${t.peer}`);
 out.push(`crypto ipsec transform-set TS esp-${encCli(esp.enc)} esp-${esp.hash}-hmac`,' mode tunnel');
 out.push('crypto ipsec profile PROF',' set transform-set TS',...(esp.pfs?[` set pfs group${esp.pfs}`]:[]));
 for(const t of tun){
  const src=t.local.startsWith('ip:')?t.local.slice(3):t.local;
  const srcPort=Object.entries(d.net?.ifaces??{}).find(([,x])=>x.ip===src)?.[0];
  out.push(`interface ${t.name}`,` ip address ${t.tunnelIp!.ip} ${t.tunnelIp!.mask}`,
   ...(srcPort?[` tunnel source ${longIf(d,srcPort)}`]:[` tunnel source ${src}`]),
   ` tunnel destination ${t.peer}`,' tunnel mode ipsec ipv4',' tunnel protection ipsec profile PROF',
   ...(t.mss?[` ip tcp adjust-mss ${t.mss}`]:[]),' no shutdown');
  n++;
 }
 return out;
}
/** Cisco FTD (Firepower) from the console the way the product works: the `>` Threat Defense CLI sets the management
    address, then `system support diagnostic-cli` → `enable` gives the ASA-style CLI (nameif / security-level, `route`,
    object NAT, `dhcpd`, access-lists + access-group). No IOS-only syntax (`ip nat inside`, `ip dhcp pool`). */
function ftdLines(d:Device):Record<'base'|'l2'|'l3'|'services',string[]>{
 const n=d.net??{},base=[`hostname ${d.name.replace(/\s+/g,'-')}`],l3:string[]=[],svc:string[]=[];
 const keys:{key:string;ip:string;mask:string;name:string}[]=[];
 const nm=(key:string,c:{nat?:string;description?:string}|undefined,sub?:string)=>c?.nat==='outside'?'outside':!sub&&c?.nat==='inside'?'inside':sub?`vlan${sub}`:(c?.description?.split(/\s/)[0]??`if${key}`).toLowerCase().replace(/[^a-z0-9_-]/g,'');
 const lvl=(x:string)=>x==='outside'?0:x==='inside'?100:/^vlan30$|guest/.test(x)?10:50;
 for(const p of ports(d)){const c=n.ifaces?.[p];if(!c)continue;const ifn=cliName(d,p),nameif=nm(p,c);
  if(c.ip){l3.push(`interface ${ifn}`,` nameif ${nameif}`,` security-level ${lvl(nameif)}`,` ip address ${c.ip} ${c.mask}`,' no shutdown','exit');keys.push({key:p,ip:c.ip,mask:c.mask!,name:nameif});}
  else if(Object.keys(c.sub??{}).length)l3.push(`interface ${ifn}`,' no nameif',' no shutdown','exit');
  for(const [k,s2] of Object.entries(c.sub??{})){const x=nm(p,s2 as never,k);l3.push(`interface ${ifn}.${k}`,` vlan ${s2.vlan}`,` nameif ${x}`,` security-level ${lvl(x)}`,` ip address ${s2.ip} ${s2.mask}`,'exit');keys.push({key:`${p}.${k}`,ip:s2.ip,mask:s2.mask,name:x});}}
 const n2=(x:string)=>x.split('.').reduce((a,o)=>a*256+Number(o),0),inNet=(ip:string,k:{ip:string;mask:string})=>(n2(ip)&n2(k.mask))>>>0===(n2(k.ip)&n2(k.mask))>>>0;
 const ifOf=(ip:string)=>keys.find(k=>inNet(ip,k))?.name??'outside';
 for(const r of n.routes??[])l3.push(`route ${ifOf(r.nextHop)} ${r.prefix} ${r.mask} ${r.nextHop}`);
 if(n.nat?.overload){const out=keys.find(k=>k.key===n.nat!.overload!.iface||k.name==='outside')?.name??'outside';l3.push('object network obj-any',' subnet 0.0.0.0 0.0.0.0',` nat (any,${out}) dynamic interface`,'exit');}
 const wm=(w?:string)=>w?w.split('.').map(x=>String(255-Number(x))).join('.'):'255.255.255.255';
 const a=(x?:string,w?:string)=>!x||x==='any'?'any':x.startsWith('host ')?x:`${x} ${wm(w)}`;
 for(const [name,acl] of Object.entries(n.acls??{})){if(name==='NAT'||/^ZONE-|^NAT-ZONE$/.test(name))continue;
  for(const r of [...acl.rules].sort((x,y)=>x.seq-y.seq))l3.push(acl.type==='standard'?`access-list ${name} standard ${r.action} ${a(r.src,r.srcWild)}`:`access-list ${name} extended ${r.action} ${r.proto??'ip'} ${a(r.src,r.srcWild)} ${a(r.dst,r.dstWild)}`);}
 for(const p of ports(d)){const c=n.ifaces?.[p];if(c?.aclIn&&c.ip)l3.push(`access-group ${c.aclIn} in interface ${nm(p,c)}`);for(const [k,s2] of Object.entries(c?.sub??{}))if((s2 as {aclIn?:string}).aclIn)l3.push(`access-group ${(s2 as {aclIn?:string}).aclIn} in interface vlan${k}`);}
 for(const p of n.dhcpPools??[]){const k=keys.find(x=>x.ip===p.gateway),sp=poolSpan(p);if(!k||!sp)continue; /* exclusions as runs, IOS 'A B' or single addresses: src/net/dhcpPool.ts (B6-1) */
  svc.push(`dhcpd address ${sp.first}-${sp.last} ${k.name}`,...(p.dns?[`dhcpd dns ${p.dns} interface ${k.name}`]:[]),`dhcpd enable ${k.name}`);}
 if(n.services?.dns?.enabled&&n.nameServers?.length)svc.push(`dns server-group DefaultDNS`,` name-server ${n.nameServers[0]}`,'exit');
 return {base,l2:[],l3,services:svc};
}
type Phased={pre:string[];phases:Record<'base'|'l2'|'l3'|'services',string[]>;enter:string[];leave:string[];save:string[];verify:Record<string,string>};
function deviceConfig(d:Device):Phased|undefined{
 const f=flavorOf(d);
 if(f==='ios'||f==='eos'||f==='nxos'||f==='aruba'){
  return {pre:[...(needsSetup(factoryDevice(d))?['no']:[]),...(f==='nxos'||f==='aruba'?[]:['enable'])],phases:iosLike(d),enter:['configure terminal'],leave:['end'],save:f==='nxos'?['copy running-config startup-config']:['write memory'],
   verify:{base:'show running-config | include hostname',l2:f==='aruba'?'show vlan':'show vlan brief',l3:f==='nxos'?'show ip interface brief':'show ip interface brief',services:'show running-config | section dhcp',save:'show startup-config'}};
 }
 if(f==='ftd')return {pre:['show version','configure network ipv4 manual 192.168.45.45 255.255.255.0 192.168.45.1','system support diagnostic-cli','enable',''],phases:ftdLines(d),enter:['configure terminal'],leave:['end'],save:['write memory'],verify:{base:'show running-config',l3:'show route',services:'show running-config',save:'show running-config'}};
 if(f==='junos'){const all=junosSet(d);
  const isBase=(l:string)=>/^set system/.test(l)&&!/^set system services/.test(l);
  // link aggregation is layer 2 too, and it has to exist before the ae trunk that uses it: the chassis device count,
  // each member's `802.3ad aeN` and the bundle's LACP mode go ahead of `set interfaces aeN unit 0 family ethernet-switching`
  const isLag=(l:string)=>/^set (chassis aggregated-devices|interfaces \S+ ether-options 802\.3ad |interfaces ae\d+ aggregated-ether-options)/.test(l);
  const isL2=(l:string)=>isLag(l)||/^set (vlans|interfaces \S+ unit 0 family ethernet-switching|protocols (rstp|mstp|vstp|lldp))/.test(l);
  const isSvc=(l:string)=>/^set (system services|access|forwarding-options|snmp|event-options)/.test(l);
  // VLANs first: `set protocols vstp vlan <name> …` names a VLAN the switch has to know about already.
  // Everything that matches no bucket falls to layer 3 — an unlisted `set` line would otherwise be dropped silently.
  // Junos has no implicit VLAN 1: a VSTP line for a VLAN the switch does not define names nothing (the rendering calls
  // it "vlan1"), and this lab's commit check then refuses every later commit. Type VSTP only for VLANs the guide creates.
  const named=new Set(Object.values(d.net?.vlans??{}));
  const vstpOk=(l:string)=>{const m=/^set protocols vstp vlan (\S+) /.exec(l);return !m||named.has(m[1]);};
  const l2=all.filter(isL2).filter(vstpOk);
  const l2Ordered=[...l2.filter(l=>/^set vlans/.test(l)),...l2.filter(isLag),...l2.filter(l=>!/^set vlans/.test(l)&&!isLag(l))];
  // the management instance has its own step (out-of-band management, typed after `set system management-instance`)
  const isOob=(l:string)=>/^set routing-instances mgmt_junos /.test(l);
  return {pre:[],phases:{base:all.filter(isBase),l2:l2Ordered,l3:all.filter(l=>!isBase(l)&&!isL2(l)&&!isSvc(l)&&!isOob(l)),services:all.filter(isSvc)},enter:['configure'],leave:['commit','exit'],save:[],verify:{l3:'show interfaces terse',save:'show system commit'}};}
 if(f==='fortios'){const bl=[...fosBlocks(cfgText(d)),...fosPublishBlocks(d)];return {pre:[],phases:{base:bl.filter(x=>/^config system (global|admin)/.test(x[0])).flat(),l2:[],l3:bl.filter(x=>/^config (system interface|router)/.test(x[0])).flat(),services:bl.filter(x=>!/^config (system (global|admin|interface)|router)/.test(x[0])).flat()},enter:[],leave:[],save:[],verify:{l3:'get router info routing-table all',services:'show firewall policy',save:'get system status'}};}
 if(f==='panos'){const all=[...treeToSet(cfgText(d)),...panosPublishLines(d)];
  return {pre:[],phases:{base:all.filter(l=>/^set deviceconfig/.test(l)),l2:[],l3:all.filter(l=>/^set (network|zone)/.test(l)),services:all.filter(l=>!/^set (deviceconfig|network|zone)/.test(l))},enter:['configure'],leave:['commit','exit'],save:[],verify:{l3:'show routing route',services:'show running security-policy',save:'show jobs all'}};}
 if(f==='sonic'){
  const n=d.net??{},base:string[]=[`sudo config hostname ${d.name}`],l2:string[]=[],l3:string[]=[],services:string[]=[];
  for(const [v,vn] of Object.entries(n.vlans??{})){l2.push(`sudo config vlan add ${v}`);if(vn&&vn!==`Vlan${v}`)l2.push(`sudo config vlan description ${v} "${vn}"`);}
  for(const [p,pr] of Object.entries(d.portProfiles??{})){const nm=portDisplayName(d,p,'cli');if(pr.mode==='access'){if(!n.vlans?.[String(pr.vlan)]&&!l2.includes(`sudo config vlan add ${pr.vlan}`))l2.push(`sudo config vlan add ${pr.vlan}`);l2.push(`sudo config vlan member add -u ${pr.vlan} ${nm}`);}else for(const v of pr.allowed)l2.push(`sudo config vlan member add ${v} ${nm}`);}
  for(const [k,lb] of Object.entries(n.loopbacks??{}))if(lb.ip&&lb.mask)l3.push(`sudo config interface ip add Loopback${k} ${lb.ip}/${mask2len(lb.mask)}`);
  for(const [v,sv] of Object.entries(n.svis??{}))if(sv.ip&&sv.mask){if(!l2.includes(`sudo config vlan add ${v}`))l2.push(`sudo config vlan add ${v}`);l3.push(`sudo config interface ip add Vlan${v} ${sv.ip}/${mask2len(sv.mask)}`);}
  for(const [p,ic] of Object.entries(n.ifaces??{}))if(p!=='Mgmt0'){const nm=portDisplayName(d,p,'cli');if(ic.description)l3.push(`sudo config interface description ${nm} "${ic.description}"`);if(ic.ip&&ic.mask)l3.push(`sudo config interface ip add ${nm} ${ic.ip}/${mask2len(ic.mask)}`);}
  for(const r of n.routes??[])l3.push(`sudo config route add prefix ${r.prefix}/${mask2len(r.mask)} nexthop ${r.nextHop}`);
  if(n.ospf){const cmds=['configure terminal','router ospf',...(n.ospf.routerId?[`ospf router-id ${n.ospf.routerId}`]:[]),...n.ospf.networks.map(x=>`network ${x.net}/${mask2len(x.wildcard==='0.0.0.0'?'255.255.255.255':x.wildcard.split('.').map(o=>255-+o).join('.'))} area ${x.area}`),...(n.ospf.passive??[]).map(p=>`passive-interface ${/^Vlan/i.test(p)?p:portDisplayName(d,p,'cli')}`)];l3.push(`vtysh ${cmds.map(c=>`-c "${c}"`).join(' ')}`);}
  if(n.bgp){const cmds=['configure terminal',`router bgp ${n.bgp.asn}`,...(n.bgp.routerId?[`bgp router-id ${n.bgp.routerId}`]:[]),...n.bgp.neighbors.map(nb=>`neighbor ${nb.ip} remote-as ${nb.remoteAs}`),'address-family ipv4 unicast',...n.bgp.networks.map(nw=>`network ${nw.prefix}/${mask2len(nw.mask)}`)];l3.push(`vtysh ${cmds.map(c=>`-c "${c}"`).join(' ')}`);}
  for(const s of n.services?.ntp?.servers??[])services.push(`sudo config ntp add ${s}`);
  for(const h of n.services?.syslog?.hosts??[])services.push(`sudo config syslog add ${h}`);
  return {pre:[],phases:{base,l2,l3,services},enter:[],leave:[],save:['sudo config save -y'],verify:{base:'show version',l2:'show vlan brief',l3:'show ip route',save:'show runningconfiguration all'}};
 }
 if(f==='iosxr'){
  const n=d.net??{},base:string[]=[`hostname ${d.name}`,'ssh server v2'],l3:string[]=[],services:string[]=[];
  for(const [k,lb] of Object.entries(n.loopbacks??{}))if(lb.ip&&lb.mask)l3.push(`interface Loopback${k}`,` ipv4 address ${lb.ip} ${lb.mask}`,'exit');
  for(const [p,ic] of Object.entries(n.ifaces??{}))if(p!=='Mgmt0'){const nm=portDisplayName(d,p,'cli'),subs=Object.entries(ic.sub??{}).filter(([,sb])=>sb.ip&&sb.mask);if(ic.ip&&ic.mask)l3.push(`interface ${nm}`,` ipv4 address ${ic.ip} ${ic.mask}`,' no shutdown','exit');else if(subs.length)l3.push(`interface ${nm}`,' no shutdown','exit');for(const [sk,sb] of subs)l3.push(`interface ${nm}.${sk}`,` encapsulation dot1q ${sb.vlan??sk}`,` ipv4 address ${sb.ip} ${sb.mask}`,'exit');}
  if((n.routes??[]).length)l3.push('router static',' address-family ipv4 unicast',...(n.routes??[]).map(r=>`  ${r.prefix}/${mask2len(r.mask)} ${r.nextHop}`),' exit','exit');
  if(n.ospf){const inNet=(ip:string,net:string,wc:string)=>ip.split('.').every((o,i)=>((Number(o)&~Number(wc.split('.')[i]))&255)===((Number(net.split('.')[i])&~Number(wc.split('.')[i]))&255));
   const byArea=new Map<number,string[]>();const addIf=(ar:number,nm:string)=>{const l=byArea.get(ar)??[];if(!l.includes(nm))l.push(nm);byArea.set(ar,l);};
   for(const [k,lb] of Object.entries(n.loopbacks??{}))if(lb.ip){const nw=n.ospf.networks.find(w=>inNet(lb.ip!,w.net,w.wildcard));if(nw)addIf(nw.area,`Loopback${k}`);}
   for(const [p,ic] of Object.entries(n.ifaces??{}))if(p!=='Mgmt0'&&ic.ip){const nw=n.ospf.networks.find(w=>inNet(ic.ip!,w.net,w.wildcard));if(nw)addIf(nw.area,portDisplayName(d,p,'cli'));}
   l3.push(`router ospf ${n.ospf.pid??1}`,...(n.ospf.routerId?[` router-id ${n.ospf.routerId}`]:[]),...[...byArea].flatMap(([ar,ifs])=>[` area ${ar}`,...ifs.flatMap(nm=>[`  interface ${nm}`,...((n.ospf!.passive??[]).some(x=>portDisplayName(d,x,'cli')===nm||x===nm)?['   passive enable']:[]),'  exit']),' exit']),'exit');}
  if(n.bgp)l3.push(`router bgp ${n.bgp.asn}`,...(n.bgp.routerId?[` bgp router-id ${n.bgp.routerId}`]:[]),' address-family ipv4 unicast',...n.bgp.networks.map(nw=>`  network ${nw.prefix}/${mask2len(nw.mask)}`),' exit',...n.bgp.neighbors.flatMap(nb=>[` neighbor ${nb.ip}`,`  remote-as ${nb.remoteAs}`,'  address-family ipv4 unicast','  exit',' exit']),'exit');
  for(const s of n.services?.ntp?.servers??[])services.push(`ntp server ${s}`);
  for(const h of n.services?.syslog?.hosts??[])services.push(`logging ${h}`);
  return {pre:[],phases:{base,l2:[],l3,services},enter:['configure'],leave:['commit','end'],save:[],verify:{base:'show running-config',l3:'show route',save:'show running-config'}};
 }
 if(f==='ciena'&&d.modelKey==='ciena-8112'){
  const n=d.net??{},base:string[]=[`system config hostname ${d.name}`],l2:string[]=[],l3:string[]=[];
  for(const [v,nm] of Object.entries(n.vlans??{}))l2.push(`fds fd fd-vlan-${v} mode vlan vlan-id ${v} description "${nm}"`);
  for(const [p,ic] of Object.entries(n.ifaces??{}))if(ic.ip&&ic.mask){const nm=portDisplayName(d,p,'cli');l3.push(`oc-if:interfaces interface ${nm} ipv4 addresses address ${ic.ip} config ip ${ic.ip} prefix-length ${mask2len(ic.mask)}`,`oc-if:interfaces interface ${nm} config admin-status true`);}
  for(const r of n.routes??[])l3.push(`rib vrf default ipv4 ${r.prefix}/${mask2len(r.mask)} next-hop ${r.nextHop}`);
  if(n.bgp){l3.push(`bgp instance '${n.bgp.asn}' config router-id ${n.bgp.routerId??'0.0.0.0'}`);for(const nb of n.bgp.neighbors)l3.push(`bgp instance '${n.bgp.asn}' peer '${nb.ip}' config peer-as ${nb.remoteAs}`);}
  return {pre:[],phases:{base,l2,l3,services:[]},enter:['config'],leave:['exit'],save:['configuration save'],verify:{base:'software show',l2:'fds show',l3:'rib show',save:'configuration show'}};
 }
 return;
}
/** Destination NAT and the security rule that lets it through, for every address this firewall publishes.
    The rendered PAN-OS config carries the outbound rule only, so a published service would arrive and be dropped. */
function panosPublishLines(d:Device):string[]{
 const nat=d.net?.nat;const out:string[]=[];
 const fwd=(nat?.forwards??[]).filter(f=>f.outside&&f.inside);
 const seen=new Set<string>();
 for(const f of fwd){
  const name=(f.name??`pub-${f.inside}`).replace(/[^\w-]/g,'-'),svc=f.outsidePort===443?'service-https':f.outsidePort===80?'service-http':`service-tcp-${f.outsidePort}`;
  if(seen.has(name))continue;seen.add(name);
  if(svc.startsWith('service-tcp-'))out.push(`set service ${svc} protocol tcp port ${f.outsidePort}`);
  out.push(`set rulebase nat rules ${name} from untrust to untrust source any destination ${f.outside} service ${svc} destination-translation translated-address ${f.inside}`+(f.insidePort&&f.insidePort!==f.outsidePort?` translated-port ${f.insidePort}`:''));
  out.push(`set rulebase security rules ${name}-in from untrust to trust source any destination ${f.outside} application any service ${svc} action allow`);
 }
 // a one-to-one static NAT also answers ping, which is how a guide checks the address is really published
 for(const st of (nat?.static??[])){
  const name=`static-${st.outside.replace(/\./g,'-')}`;if(seen.has(name))continue;seen.add(name);
  out.push(`set rulebase security rules ${name}-ping from untrust to trust source any destination ${st.outside} application any service application-default action allow`);
 }
 return out;
}

/** PAN-OS hierarchical config → `set` commands (what you type in configure mode). */
export function treeToSet(text:string):string[]{
 const out:string[]=[],path:string[]=[];
 for(const raw of text.split('\n')){const l=raw.trim();if(!l)continue;
  if(l==='}'){path.pop();continue;}
  if(l.endsWith('{')){path.push(l.slice(0,-1).trim());continue;}
  const leaf=l.replace(/;$/,'');if(!leaf)continue;out.push(`set ${[...path,leaf].join(' ')}`);}
 return out;
}
/** FortiOS VIPs and the policy that admits them, for every address this firewall publishes. The rendered config
    carries the outbound policy only, so a published service would never be translated. */
function fosPublishBlocks(d:Device):string[][]{
 const nat=d.net?.nat,out:string[][]=[];
 const pub=new Map<string,{inside:string;port?:number;proto?:string}>();
 for(const st of nat?.static??[])pub.set(st.outside,{inside:st.inside});
 for(const f of nat?.forwards??[])if(f.outside)pub.set(f.outside,{inside:f.inside,port:f.outsidePort,proto:f.proto});
 if(!pub.size)return out;
 const ifn=(ip:string)=>Object.entries(d.net?.ifaces??{}).find(([,x])=>x.nat==='outside'&&x.ip&&sameWire(x.ip,x.mask??'255.255.255.0',ip))?.[0];
 const vip:string[]=['config firewall vip'];let n=0;
 for(const [outside,o] of pub){const name=`VIP${++n}`;const port=ifn(outside);
  vip.push(` edit "${name}"`,`  set extip ${outside}`,`  set mappedip ${o.inside}`,...(port?[`  set extintf "${cliName(d,port)}"`]:[]),
   ...(o.port?[`  set portforward enable`,`  set protocol ${o.proto??'tcp'}`,`  set extport ${o.port}`,`  set mappedport ${o.port}`]:[]),' next');}
 vip.push('end');out.push(vip);
 const names=Array.from({length:n},(_,i)=>`"VIP${i+1}"`).join(' ');
 out.push(['config firewall policy',' edit 100','  set name "published-in"','  set srcintf "any"','  set dstintf "any"','  set srcaddr "all"',`  set dstaddr ${names}`,'  set action accept','  set schedule "always"','  set service "ALL"',' next','end']);
 return out;
}
const sameWire=(a:string,mask:string,b:string)=>{const n=(x:string)=>x.split('.').reduce((v,o)=>v*256+Number(o),0);return (n(a)&n(mask))===(n(b)&n(mask));};

function fosBlocks(text:string):string[][]{const out:string[][]=[];let cur:string[]|undefined;
 for(const raw of text.split('\n')){const l=raw.trim();if(!l||l.startsWith('#'))continue;if(!cur&&/^config /.test(l)){cur=[l];continue;}if(cur){cur.push(l);if(l==='end'&&!/^\s/.test(raw)){out.push(cur);cur=undefined;}}}
 return out;}
/* Features whose IOS-XE licence the boot level must cover (OSPF is accepted on Network Essentials for routed access). */
const LIC_GATES:[RegExp,string][]=[[/^router bgp\b/,'bgp'],[/^router eigrp\b/,'eigrp'],[/^router isis\b/,'isis'],[/^\s*standby \d+ ip\b/,'hsrp'],[/^\s*vrrp \d+ ip/,'vrrp'],[/^\s*ip nat (inside|outside|pool)/,'nat'],[/^(ip vrf|vrf definition)\b/,'vrf'],[/^ipv6 unicast-routing/,'ipv6'],[/^ip dhcp snooping\b/,'dhcp-snooping']];
const rankLic=(x:string)=>/premier/i.test(x)?3:/advantage/i.test(x)?2:1;
/** Features in this device's design that its factory licence (Network Essentials) does not cover. */
function licenceFeatures(d:Device):string[]{if(flavorOf(d)!=='ios')return [];const lines=cfgText(d).split('\n'),out:string[]=[];
 for(const [re,f] of LIC_GATES)if(lines.some(l=>re.test(l))){const fs=featureSupport(d,f);if(fs.supported&&fs.licence&&rankLic(fs.licence)>1)out.push(f==='bgp'?'BGP':f.toUpperCase());}return out;}
/** The boot licence level an IOS-XE device needs for its design (undefined = the factory Network Essentials is enough). */
function licenceNeed(d:Device):string|undefined{if(flavorOf(d)!=='ios')return;
 const want=String((d.net as {license?:string}|undefined)?.license??'');const fs=licenceFeatures(d);
 const lv=Math.max(rankLic(want||'essentials'),...LIC_GATES.filter(([,f])=>fs.includes(f==='bgp'?'BGP':f.toUpperCase())).map(([,f])=>rankLic(featureSupport(d,f).licence??'')));
 return lv>=3?'network-premier':lv===2?'network-advantage':undefined;}
/** A saved planner device's running-config is its startup-config (markSaved rendered it): reuse it instead of re-rendering. */
// Rendering a config costs about a millisecond a device and the guide asks for the same one several times
// (phases, licence check, rebuild check). Devices are immutable while a guide is built, so memoise per object.
const cfgCache=new WeakMap<Device,string>();
const cfgText=(d:Device):string=>{const hit=cfgCache.get(d);if(hit!==undefined)return hit;
 const n=d.net as {saved?:boolean;startup?:string}|undefined;const t=withNxosFeatures(d,withRouteDistance(d,n?.saved&&n.startup?n.startup:runningConfig(d)));cfgCache.set(d,t);return t;};
/** EOS and NX-OS write a floating static route as `ip route P/L NEXT-HOP DISTANCE`. The running-config rendering for
    those platforms currently drops the distance, so a guide that types it back would turn a backup default into an
    equal-cost second path (and traffic for the primary router starts leaving by the backup). Restore it from the
    design until the renderer carries it. */
/** NX-OS refuses `hsrp N` / `vrrp N` under an interface until `feature hsrp` / `feature vrrp` is on, and the running-config
    rendering does not yet print those feature lines. Add them beside the other `feature` lines until it does. */
function withNxosFeatures(d:Device,text:string):string{
 if(flavorOf(d)!=='nxos')return text;const need:string[]=[];
 if(/^\s+hsrp \d+/m.test(text)&&!/^feature hsrp$/m.test(text))need.push('feature hsrp');
 if(/^\s+vrrp \d+/m.test(text)&&!/^feature vrrp$/m.test(text))need.push('feature vrrp');
 if(!need.length)return text;const L=text.split('\n'),i=L.findIndex(l=>/^feature /.test(l));
 L.splice(i>=0?i:0,0,...need);return L.join('\n');
}
function withRouteDistance(d:Device,text:string):string{
 const f=flavorOf(d);if(f!=='eos'&&f!=='nxos')return text;
 const lines=text.split('\n'),used=new Set<number>();
 for(const r of d.net?.routes??[]){const ad=(r as {ad?:number}).ad;if(!ad||ad===1||!r.nextHop)continue;
  const want=`ip route ${r.prefix}/${mask2len(r.mask)} ${r.nextHop}`;
  const i=lines.findIndex((l,j)=>!used.has(j)&&l.trimEnd()===want);if(i>=0){lines[i]=`${want} ${ad}`;used.add(i);}}
 return lines.join('\n');
}
const factoryDevice=(d:Device):Device=>{const {portProfiles:_p,net:_n,...rest}=d;void _p;void _n;return {...rest,name:factoryName(d),disabled:[]} as Device;};

/* ======================================================================== hosts */
/** A server's operating system: Windows Server when the design says so, Linux otherwise (audit-free design choice). */
const h0=(d:Device)=>(d.net?.host as {os?:string}|undefined)?.os;
function hostLines(b:Board,d:Device):{cli:string[];verify:string;svc?:{cli:string[];verify:string;what:string}}{
 const h=d.net?.host,os=d.kind==='workstation'?(/^(g\d-|camera)/i.test(String(d.modelKey??''))?'appliance':'windows'):d.kind==='server'?(h0(d)==='windows'?'winsrv':'linux'):'appliance',nicPort=(ports(d).find(p=>b.cables.some(c=>(c.a.device===d.id&&c.a.port===p)||(c.b.device===d.id&&c.b.port===p)))??ports(d)[0]),nic=d.kind==='server'?serverIfName(d,nicPort):ifName(d,nicPort);
 const svc:string[]=[];
 if(os==='linux'){for(const p of d.net?.dhcpPools??[]){const sp=poolSpan(p);if(!sp)continue;
   svc.push(`echo "dhcp-range=${p.name},${sp.first},${sp.last},${p.mask}" >> /etc/dnsmasq.conf`,...(p.gateway?[`echo "dhcp-option=${p.name},3,${p.gateway}" >> /etc/dnsmasq.conf`]:[]),...(p.dns?[`echo "dhcp-option=${p.name},6,${p.dns}" >> /etc/dnsmasq.conf`]:[]));}
  // dnsmasq stores a name→address pair as host-record, which is what the lab's shell reads back
  for(const rec of d.net?.services?.dns?.records??[])if(rec.type==='A')svc.push(`echo "host-record=${rec.name},${rec.value}" >> /etc/dnsmasq.conf`);
  if(svc.length||d.net?.services?.dns?.enabled)svc.unshift('apt-get install -y dnsmasq'),svc.push('systemctl enable --now dnsmasq');}
 if(os==='winsrv'){
  const bond=(d.net?.hostExtra as {bond?:{name:string;mode:string;members:string[]}}|undefined)?.bond;
  // Windows names its adapters Ethernet, Ethernet 2, … — not the Linux eno1/eno2 the rest of this file uses
  const winNics=ports(d).filter(p=>!/^(Mg|Con|Wl)/i.test(p)).map((p,i)=>[p,i===0?'Ethernet':`Ethernet ${i+1}`] as const);
  const winName=(port:string)=>winNics.find(([p])=>p===port)?.[1]??'Ethernet';
  const nics=(bond?.members??[nicPort]).map(winName);
  const alias=bond?bond.name:nics[0];
  const L:string[]=[];
  // a NIC team is Windows' bond: LACP where the switches bundle, switch-independent for an active-backup pair
  if(bond)L.push(`New-NetLbfoTeam -Name ${bond.name} -TeamMembers ${nics.map(x=>`"${x}"`).join(',')} -TeamingMode SwitchIndependent -LoadBalancingAlgorithm Dynamic -Confirm:$false`);
  if(h?.mode==='static'&&h.ip&&h.mask)L.push(`New-NetIPAddress -InterfaceAlias ${alias} -IPAddress ${h.ip} -PrefixLength ${mask2len(h.mask)}${h.gateway?` -DefaultGateway ${h.gateway}`:''}`,
   `Set-DnsClientServerAddress -InterfaceAlias ${alias} -ServerAddresses ${h.dns??'8.8.8.8'}`);
  else L.push(`Set-NetIPInterface -InterfaceAlias ${alias} -Dhcp Enabled`);
  const pools=d.net?.dhcpPools??[],dns=d.net?.services?.dns;
  if(pools.length)L.push('Install-WindowsFeature DHCP -IncludeManagementTools');
  for(const p of pools){const sp=poolSpan(p);if(!sp)continue;
   L.push(`Add-DhcpServerv4Scope -Name "${p.name}" -StartRange ${sp.first} -EndRange ${sp.last} -SubnetMask ${p.mask}`,
    ...(p.gateway||p.dns?[`Set-DhcpServerv4OptionValue -ScopeId ${p.network}${p.gateway?` -Router ${p.gateway}`:''}${p.dns?` -DnsServer ${p.dns}`:''}`]:[]));}
  if(dns?.enabled){L.push('Install-WindowsFeature DNS -IncludeManagementTools');
   const zones=[...new Set((dns.records??[]).map(x=>x.name.split('.').slice(1).join('.')).filter(Boolean))];
   for(const z of zones)L.push(`Add-DnsServerPrimaryZone -Name ${z} -ZoneFile "${z}.dns"`);
   for(const rec of dns.records??[]){const z=rec.name.split('.').slice(1).join('.'),hn=rec.name.split('.')[0];
    if(rec.type==='A'&&z)L.push(`Add-DnsServerResourceRecordA -ZoneName ${z} -Name ${hn} -IPv4Address ${rec.value}`);}
   L.push('Add-DnsServerForwarder -IPAddress 8.8.8.8');}
  if(pools.length||dns?.enabled)L.push('New-NetFirewallRule -DisplayName "Allow ICMPv4-In" -Protocol ICMPv4 -IcmpType 8 -Direction Inbound -Action Allow');
  // the address and the server roles are two jobs: split them so a step's title matches what it does
  const cut=L.findIndex(x=>/^Install-WindowsFeature/.test(x));
  if(cut>0)return {cli:['powershell',...L.slice(0,cut),'exit'],verify:'Get-NetIPConfiguration',
   svc:{cli:['powershell',...L.slice(cut),'exit'],verify:pools.length?'Get-DhcpServerv4Scope':'Get-DnsServerZone',what:pools.length&&dns?.enabled?'DHCP and DNS roles':pools.length?'DHCP role':'DNS role'}};
  return {cli:['powershell',...L,'exit'],verify:'Get-NetIPConfiguration'};
 }
 if(h?.mode==='static'&&h.ip&&h.mask){const len=mask2len(h.mask);
  if(os==='windows')return {cli:[`netsh interface ip set address "Ethernet" static ${h.ip} ${h.mask}${h.gateway?` ${h.gateway}`:''}`,...(h.dns?[`netsh interface ip set dns "Ethernet" static ${h.dns}`]:[])],verify:'ipconfig /all'};
  // a bonded server: build the bond from its member NICs first, then address the bond (not a single NIC)
  const bond=(d.net?.hostExtra as {bond?:{name:string;mode:string;members:string[]}}|undefined)?.bond;
  const bondCli=bond?[`ip link add ${bond.name} type bond mode ${bond.mode}`,...bond.members.map(p=>`ip link set ${serverIfName(d,p)} master ${bond.name}`)]:[];
  if(os==='linux')return {cli:[...bondCli,`ip addr add ${h.ip}/${len} dev ${bond?bond.name:nic}`,...(h.gateway?[`ip route add default via ${h.gateway}`]:[])],
   verify:bond?`cat /proc/net/bonding/${bond.name}`:'ip addr',
   // installing and configuring dnsmasq is its own step: addressing a server and running a service on it are
   // two different jobs, and a step's title should say which one it is
   ...(svc.length?{svc:{cli:svc,verify:'cat /etc/dnsmasq.conf',what:d.net?.dhcpPools?.length&&d.net?.services?.dns?.enabled?'DHCP and DNS (dnsmasq)':d.net?.dhcpPools?.length?'DHCP (dnsmasq)':'DNS (dnsmasq)'}}:{})};
  return {cli:[`ip address ${h.ip} ${h.mask}${h.gateway?` ${h.gateway}`:''}`,...(h.dns?[`ip dns ${h.dns}`]:[])],verify:'show ip'};
 }
 if(os==='windows')return {cli:['ipconfig /renew'],verify:'ipconfig /all'};
 if(os==='linux')return {cli:[`dhclient ${nic}`],verify:'ip addr'};
 return {cli:['ip address dhcp'],verify:'show ip'};
}

/* ======================================================================== the guide */
/** Ordered from-scratch build for a finished (configured) design. `probes` become the verify steps. */
/** Physical steps are already done on a planner board (devices placed, racked and cabled): their apply is a no-op. */
const onMap=(b:Board)=>b;
export function buildGuide(target:Board,probes:{label:string;from:string;ip?:string;target?:string;expect:'reach'|'block'}[]=[]):BuildStep[]{
 // one analysis scope for the whole build: anything that asks the engine about this board (link state, reachability,
 // commissioning checks) shares one topology instead of re-keying and rebuilding it per question
 return withBoardCache(target,()=>buildGuideIn(target,probes));
}
function buildGuideIn(target:Board,probes:{label:string;from:string;ip?:string;target?:string;expect:'reach'|'block'}[]=[]):BuildStep[]{
 const S:BuildStep[]=[],coll=new Intl.Collator('en',{numeric:true}),byName=(x:Device,y:Device)=>coll.compare(x.name,y.name);
 const devs=[...target.devices].sort(byName),net=devs.filter(isNet);
 // rack & mount
 for(const r of target.racks){const list=target.devices.filter(d=>d.rack===r.id&&deviceUnits(d)>0).sort((a,z)=>z.unit-a.unit);if(!list.length)continue;
  S.push({phase:'rack',apply:onMap,check:(b:Board)=>{const miss=list.filter(t=>{const d=at(b,t.id);return !d||d.rack!==r.id||d.unit!==t.unit;});return miss.length?{ok:false,detail:`${miss.length} not mounted yet: ${miss.slice(0,3).map(x=>`${x.name} → U${x.unit}`).join(', ')}`}:{ok:true,detail:`All ${list.length} mounted`};},title:`Mount ${list.length} device${list.length===1?'':'s'} in ${r.name}${rackLabel(target,r.id)?` (${rackLabel(target,r.id)})`:''}`,why:'Heavy and network gear goes in first, top-of-rack switches near the top, so cable runs are short and airflow is front-to-back.',ui:list.map(d=>`U${d.unit}${deviceUnits(d)>1?`–${d.unit+deviceUnits(d)-1}`:''}: ${d.name} (${deviceModelLabel(d)})`)});}
 const loose=devs.filter(d=>!d.rack&&(isNet(d)||d.kind==='server'));
 if(loose.length)S.push({phase:'rack',apply:onMap,check:(b:Board)=>{const miss=loose.filter(t=>!at(b,t.id));return miss.length?{ok:false,detail:`Not placed yet: ${miss.map(x=>x.name).join(', ')}`}:{ok:true,detail:'Placed'};},title:'Place desktop / shelf devices',why:'Devices without a rack position sit on a shelf or desk.',ui:loose.map(d=>`${d.name} (${deviceModelLabel(d)})`)});
 // power
 const pw=devs.filter(d=>d.kind!=='patch'&&(isNet(d)||d.kind==='server'||d.kind==='power'));
 if(pw.length)S.push({phase:'power',apply:onMap,check:(b:Board)=>{const off=pw.filter(t=>!at(b,t.id)?.power);return off.length?{ok:false,detail:`Still off: ${off.slice(0,4).map(x=>x.name).join(', ')}`}:{ok:true,detail:'Everything is powered'};},title:'Connect power',why:'Dual-PSU devices get one supply on the A feed and one on the B feed, so a feed or PDU failure does not take them down; PoE endpoints are powered by their switch.',
  ui:pw.map(d=>{const p=powerProfile(d);return `${d.name}: ${p.feed==='busbar'?'48 V busbar (slides into the rack)':p.feed==='ac'?(p.psuCount>=2?'PSU1 → PDU A, PSU2 → PDU B':'PSU → PDU A'):p.feed==='adapter'?'power adapter':'—'}`;})});
 // cabling, grouped by the first end's device
 const cab=cablingSchedule(target),groups=new Map<string,typeof cab>();for(const c of cab)(groups.get(c.from.device)??groups.set(c.from.device,[]).get(c.from.device)!).push(c);
 const devByName=new Map(target.devices.map(d=>[d.name,d] as [string,Device]));
 /** Port as the learner sees it: CLI name on CLI gear, the faceplate label (e.g. "PON · SC/APC") on appliances. */
 const pn=(devName:string,port:string)=>{const d=devByName.get(devName);if(!d||configurableByCli(d))return port;const id=ports(d).find(p=>cliName(d,p)===port);const real=id?realPortName(d,id).split(' (')[0]:port;return real;};
 const cableKey=(b:Board,c:typeof cab[number])=>{const A=devByName.get(c.from.device),Z=devByName.get(c.to.device);if(!A||!Z)return true;const pa=ports(A).find(p=>cliName(A,p)===c.from.port),pz=ports(Z).find(p=>cliName(Z,p)===c.to.port);return b.cables.some(x=>(x.a.device===A.id&&x.a.port===pa&&x.b.device===Z.id&&x.b.port===pz)||(x.b.device===A.id&&x.b.port===pa&&x.a.device===Z.id&&x.a.port===pz));};
 /** the OS of the first edge router / firewall behind a run of passive panels (colo: MMR-PANEL → CAGE-PANEL → EDGE-RTR), and its optics command */
 const osBehind=(start:string[])=>{const seen=new Set<string>(),q=[...start];while(q.length){const n=q.shift()!;if(seen.has(n))continue;seen.add(n);
  for(const c of cab)for(const [a,z] of [[c.from.device,c.to.device],[c.to.device,c.from.device]])if(a===n){const x=devByName.get(z);if(!x||providerOwned(x))continue;if(x.kind==='patch')q.push(z);else if(x.kind==='router'||x.kind==='firewall')return flavorOf(x);}}return undefined;};
 /** the first CLI switch reached through a run of passive panels (an IDF↔MDF backbone ends on switches) */
 const switchBehind=(start:string[])=>{const seen=new Set<string>(),q=[...start];while(q.length){const n=q.shift()!;if(seen.has(n))continue;seen.add(n);
  for(const c of cab)for(const [a,z] of [[c.from.device,c.to.device],[c.to.device,c.from.device]])if(a===n){const x=devByName.get(z);if(!x)continue;if(x.kind==='patch')q.push(z);else if(x.kind==='switch'&&configurableByCli(x))return x;}}return undefined;};
 const opticsCmd=(f?:string)=>f==='junos'?'show interfaces diagnostics optics':f==='fortios'?'get system interface transceiver':'show interfaces transceiver';
 for(const [dev,list] of groups){const d0=devByName.get(dev),sd=shortName(dev),ont=Boolean(d0&&/\bONT\b/i.test(d0.name)),prov=Boolean(d0&&providerOwned(d0)&&!ont);
  const ends=list.flatMap(c=>[devByName.get(c.from.device),devByName.get(c.to.device)]).filter((x):x is Device=>Boolean(x));
  const cliEnd=ends.find(x=>!providerOwned(x)&&configurableByCli(x)),mine=ends.find(x=>!providerOwned(x));
  const check=(b:Board)=>{const miss=list.filter(c=>!cableKey(b,c));return miss.length?{ok:false,detail:`${miss.length} of ${list.length} not cabled yet`}:{ok:true,detail:`All ${list.length} cabled`};};
  if(prov){
   /* only the provider's cables into the learner's side (or an ONT): its own peering (ISP-A↔ISP-B, INET↔ISPs) comes cabled and is
      not the learner's step; and "fiber drop / PON" only for fibre or an ONT; a copper handoff says so (checker, 2026-12-11) */
   const isOnt=(n:string)=>/\bONT\b/i.test(n),own=list.filter(c=>[c.from.device,c.to.device].some(n=>{const x=devByName.get(n);return !!x&&(!providerOwned(x)||isOnt(x.name));}));
   if(!own.length)continue;
   const chk=(b:Board)=>{const miss=own.filter(c=>!cableKey(b,c));return miss.length?{ok:false,detail:`${miss.length} of ${own.length} not cabled yet`}:{ok:true,detail:`All ${own.length} cabled`};};
   const to=[...new Set(own.map(c=>isOnt(c.to.device)?'ONT':shortName(c.to.device)))].join(', ');
   const pon=own.some(c=>isOnt(c.to.device)||isOnt(c.from.device)||/GPON|\bPON\b/i.test(String(c.type))),fibre=!pon&&own.some(c=>!/ethernet|\bcat ?\d|copper|dac|twinax/i.test(String(c.type)));
   /* PON (an ONT or a GPON drop): OLT / ONT wording; other fibre: a fibre handoff into your optic; copper: a handoff */
   /* a fibre that lands on a passive patch panel (a colo meet-me room) ends at the demarcation point, not at an optic of yours: the
      colo's cross-connect carries it on to your cage (HANDOFF 8b, colo-mmr MMR-PANEL) */
   const panel=fibre&&own.some(c=>[c.from.device,c.to.device].some(n=>devByName.get(n)?.kind==='patch'));
   /* the optics command of the edge router behind the panel (colo-mmr: Junos), found through the cross-connect */
   const optics=opticsCmd(panel?osBehind(own.map(c=>[c.from.device,c.to.device].find(x=>devByName.get(x)?.kind==='patch')!).filter(Boolean)):undefined);
   if(panel)S.push({phase:'cable',apply:onMap,check:chk,device:mine?.id,title:`${sd} fiber to the ${to} (the carrier installs it)`,why:'The carrier brings its fibre to its port on the demarcation panel; from there the cross-connect runs to your cage. You never cable or configure the carrier\'s side.',
    ui:own.map(c=>`${c.id}: carrier fiber → ${c.to.device} ${pn(c.to.device,c.to.port)} · ${c.type} · ${c.length_m} m`),verify:`Check the cross-connect at the panel: the right panel port for this carrier, then link up and the receive level in range on your edge router's optic (${optics}).`});
   else if(fibre)S.push({phase:'cable',apply:onMap,check:chk,device:mine?.id,title:`ISP fiber handoff to the ${to} (your ISP installs it)`,why:'The provider brings its fibre circuit to your edge\'s optic on the port below; you never cable or configure their side.',
    ui:own.map(c=>`${c.id}: ISP fiber → ${c.to.device} ${pn(c.to.device,c.to.port)} · ${c.type} · ${c.length_m} m`),verify:'Link up at both ends and the optic\'s receive level in range (show interfaces transceiver, or the port card).'});
   else if(pon)S.push({phase:'cable',apply:onMap,check:chk,device:mine?.id,title:`ISP fiber drop to the ${to} (your ISP installs it)`,why:'The provider runs the fiber from its OLT to the ONT\'s PON port; you never cable or configure their side.',
    ui:own.map(c=>`${c.id}: ISP fiber → ${c.to.device} ${pn(c.to.device,c.to.port)} · ${c.type} · ${c.length_m} m`),verify:'The ONT\'s PON light is solid green (signal from the ISP); its LAN light turns green once your router is plugged in.'});
   else S.push({phase:'cable',apply:onMap,check:chk,device:mine?.id,title:`ISP handoff to the ${to} (your ISP installs it)`,why:'The provider brings its circuit to your edge on the port below; you never cable or configure their side.',
    ui:own.map(c=>`${c.id}: ISP handoff → ${c.to.device} ${pn(c.to.device,c.to.port)} · ${c.type} · ${c.length_m} m`),verify:'Link lights green at both ends of each handoff; your edge sees the provider\'s address on that port.'});
   continue;}
  const peers=[...new Set(list.map(c=>shortName(c.to.device)))],sw=d0&&d0.kind==='switch';
  /* panel to panel (a colo cross-connect, MMR-PANEL → CAGE-PANEL): the facility runs it on your order; verify light at the edge,
     not a home router's status page (HANDOFF 8b, 2026-12-12) */
  const panelRun=d0?.kind==='patch'&&list.every(c=>devByName.get(c.from.device)?.kind==='patch'&&devByName.get(c.to.device)?.kind==='patch');
  /* only a run that reaches a carrier is a colo cross-connect (a panel cabled to a provider device: the meet-me room); an IDF↔MDF
     backbone between your own fibre panels is your cabling (checker, 2026-12-12) */
  const carrierPanel=panelRun&&list.some(c=>[c.from.device,c.to.device].some(p=>cab.some(x=>[x.from.device,x.to.device].includes(p)&&[x.from.device,x.to.device].some(o=>{const od=devByName.get(o);return !!od&&o!==p&&providerOwned(od);}))));
  if(panelRun&&!carrierPanel){S.push({phase:'cable',apply:onMap,check,device:mine?.id,title:list.length===1?`Connect ${sd} to ${peers[0]}`:`Cable ${sd}: ${list.length} links`,why:'Exact ports and cable types so every link comes up; label both ends with the cable ID.',ui:list.map(c=>`${c.id}: ${c.from.device} ${pn(c.from.device,c.from.port)} → ${c.to.device} ${pn(c.to.device,c.to.port)} · ${c.type} · ${c.length_m} m`),
   /* verify on a switch the panels join, in that switch's own commands (Junos / AOS-CX spell them differently; checker round 2) */
   verify:(sw0=>`Light end to end through the panels: the switches they join show those links up and see each other as neighbours${sw0?` (on ${sw0.name}: ${(sc=>[sc[0],sc.find(l=>/lldp|neighbor|cdp/.test(l))].filter(Boolean).join(' / '))(showCommandsFor(sw0))})`:''}.`)(switchBehind([dev]))});continue;}
  if(carrierPanel){
   S.push({phase:'cable',apply:onMap,check,device:mine?.id,title:`Cross-connect ${sd} ↔ ${peers.join(', ')}: ${list.length} link${list.length>1?'s':''} (the colo runs it on your order)`,why:'In a colocation site the facility runs the cross-connect from the carrier\'s port on the meet-me-room panel to your cage panel; you order it with a letter of authority (LOA) naming both panel ports. Place it here as the colo technician would.',
    ui:list.map(c=>`${c.id}: ${c.from.device} ${pn(c.from.device,c.from.port)} → ${c.to.device} ${pn(c.to.device,c.to.port)} · ${c.type} · ${c.length_m} m`),verify:`Light end to end: on each edge router these panels feed, link up and the receive level in range (${opticsCmd(osBehind([dev]))}). A dark port usually means the cross-connect landed on the wrong panel port.`});
   continue;}
  S.push({phase:'cable',apply:onMap,check,device:(cliEnd??mine)?.id,title:ont?`Connect the ONT to the router's WAN (Internet) port`:list.length===1?`Connect ${sd} to ${peers[0]}`:sw?`Patch ${list.length} devices into ${sd}`:`Cable ${sd}: ${list.length} links`,why:'Exact ports and cable types so every link comes up; label both ends with the cable ID.',ui:list.map(c=>`${c.id}: ${c.from.device} ${pn(c.from.device,c.from.port)} → ${c.to.device} ${pn(c.to.device,c.to.port)} · ${c.type} · ${c.length_m} m`),
   verify:cliEnd?`Link LEDs green on both ends (on ${cliEnd.name}: ${(sc=>[sc[0],sc.find(l=>/lldp|neighbor|cdp/.test(l))].filter(Boolean).join(' / '))(showCommandsFor(cliEnd))})`.replace(/ \(on [^:]+: \)/,''):'Link lights green at both ends; the router\'s status page shows the internet (WAN) connected — then on a PC run ipconfig and ping 8.8.8.8.'});}
 // console + config per device (network gear), phased
 const cfg=new Map<string,Phased>();
 for(const d of net){const c=configurableByCli(d)?deviceConfig(d):undefined;if(c)cfg.set(d.id,c);}
 for(const d of net){const c=cfg.get(d.id);
  if(c){if(c.pre.length)S.push({phase:'console',device:d.id,title:`Console into ${d.name}`,why:'Plug the console cable (RJ-45/USB) into the console port, 9600 8N1; on first boot skip the setup dialog and enter privileged mode.',cli:c.pre,verify:flavorOf(d)==='ftd'?'show version':'show version',check:(b:Board)=>{const dev=b.devices.find(x=>x.id===d.id),cs=dev?consoleSource(b,dev):undefined;if(cs)return {ok:true,detail:`Console cabled from ${cs.via}.`};const oob=b.devices.some(isTerminalServer);
   // a device whose only console is USB cannot be patched to an RJ-45 console server: you console into it from a laptop
   const rj=dev?servicePorts(dev).some(p=>p.kind==='console'&&p.conn==='RJ45-console'):false;
   return oob&&rj?{ok:false,detail:`${d.name} has no console cable: the site has a console server — patch ${d.name}'s console port to a free serial port (Anatomy → Console).`}:{ok:true,detail:`No console cable patched: the CLI tab opens a virtual console. For realism patch a rollover cable from ${d.name}'s console port to a laptop or a console server.`};}});}
  else{const site=unifiSiteOf(d),compiled=Boolean(site&&(d.net as {unifiNotes?:unknown}|undefined)?.unifiNotes);
   if(site)S.push({phase:'console',device:d.id,title:`In UniFi Network: set up ${d.name} (internet, networks, DHCP)`,why:'UniFi gateways host the UniFi Network application: the site defines the WAN, every network (VLAN, subnet, DHCP) and the firewall zones; adopted switches and APs take their settings from it.',
    ui:[`Open UniFi Network → Settings → Internet: WAN 1 on ${cliName(d,site.wan.wan1.port)} — ${site.wan.wan1.mode==='static'?`static ${site.wan.wan1.ip}/${mask2len(site.wan.wan1.mask??'255.255.255.252')} gateway ${site.wan.wan1.gw}`:'DHCP'}`,
     ...site.networks.map(x=>`Settings → Networks → ${x.vlan===1?'Default':'New Virtual Network'}: ${x.name}, VLAN ${x.vlan}, gateway ${x.subnet}, ${x.purpose==='guest'?'Guest (hotspot zone, isolated from internal)':x.zone??'internal'}, DHCP ${x.dhcp.enabled?`${x.dhcp.start}–${x.dhcp.end}`:'off'}`),
     ...site.profiles.map(x=>`Settings → Profiles → Ethernet Ports: ${x.name}`)],
    apply:(b)=>compiled?compileSite(b,d.id,{...site,wifi:[]}):setSite(copyBase(b,target,d.id),d.id,{...site,wifi:[]})});
   else if(!d.portProfiles&&!Object.keys(d.net??{}).some(k=>!['saved','startup'].includes(k)))S.push({phase:'console',device:d.id,plugIn:true,title:`${shortName(d.name)}: plug in — nothing to configure`,why:`${deviceModelLabel(d)} works out of the box here: every port is on the same home network with PoE on, so there is nothing to set up.`,ui:['Connect power and the uplink from the router; check the port LEDs light for each cabled device.'],apply:onMap});
   else S.push({phase:'console',device:d.id,title:flavorOf(d)==='ftd'?`Configure ${d.name} in Firepower Device Manager (FDM)`:(isUnifi(d)?`In UniFi Network: adopt ${d.name}`:/webui|consumer/.test(flavorOf(d))||d.kind==='router'?`Set up ${d.name} in its web page or app`:`Adopt ${d.name} in its management app`),why:`${deviceModelLabel(d)} is configured from a web UI or controller (no full CLI), so its settings are entered there.`,ui:uiSteps(d),apply:(b)=>copyBase(b,target,d.id)});
   // admin protection on web-UI / controller gateways
   if((d.kind==='router'||d.kind==='firewall')&&(d.net?.users??[]).length)S.push({phase:'base',device:d.id,title:`${d.name}: change the admin password`,why:'Default or blank admin passwords are the most common way home and small-office routers are taken over; set a long unique password (and keep remote management off).',
    ui:[`${site?'UniFi OS → Admins & Users':'Web UI → System / Administration'}: set the ${d.net!.users![0].name} password to a strong passphrase (lab: ${d.net!.users![0].secret})`,'Disable remote (WAN-side) management and WPS; enable automatic firmware updates.'],
    verify:'Log out and back in with the new password',apply:(b)=>({...b,devices:b.devices.map(x=>x.id===d.id?{...x,net:{...(x.net??{}),users:structuredClone(d.net!.users!)}}:x)})});}
 }
 // UniFi: set up the gateway's UniFi Network site first, then adopt the switches and APs into it
 {const site=S.findIndex(x=>x.phase==='console'&&/^In UniFi Network: set up /.test(x.title)),first=S.findIndex(x=>x.phase==='console'&&/^In UniFi Network: adopt /.test(x.title));
  if(site>first&&first>=0){const [st]=S.splice(site,1);S.splice(first,0,st);}}
 // IOS-XE Smart Licensing: an Advantage-only feature (BGP, …) needs the boot licence level first; it only takes effect after
 // write memory + reload (the reload plays the boot sequence and replays startup-config). OSPF runs on Network Essentials.
 for(const d of net){const need=licenceNeed(d);if(!need||!cfg.has(d.id))continue;
  S.push({phase:'base',device:d.id,title:`${d.name}: switch to ${need==='network-advantage'?'Network Advantage':'Network Premier'} and reload`,why:`${deviceModelLabel(d)} ships with Network Essentials; ${need==='network-advantage'?'Network Advantage':'Network Premier'} is needed for ${licenceFeatures(d).join(', ')}. The boot licence level is read at start-up, so save and reload before configuring those features.`,
   // Catalyst 9000 (16.x/17.x) documents the level with its DNA add-on; on other IOS-XE platforms the level alone is
   // the documented form (audit A193)
   cli:['configure terminal',/^c9[0-9]/.test(String(d.modelKey??''))?`license boot level ${need} addon dna-${need.replace('network-','')}`:`license boot level ${need}`,'end','write memory','reload','','enable'],verify:'show version | include License'});}
 const order:('base'|'l2'|'l3'|'services')[]=['base','l2','l3','services'];
 const TITLES={base:'Base settings (hostname, users, management access)',l2:'Layer 2 (VLANs, trunks, access ports, port-channels, spanning tree)',l3:'Layer 3 (interfaces, routing, NAT, ACLs)',services:'Services (DHCP, DNS, NTP, logging, SNMP)'};
 const WHY={base:'Name the device and secure access before anything else so it is identifiable and manageable.',l2:'VLANs must exist and links must be trunked before gateways (SVIs) can come up.',l3:'Gateways and routes connect the VLANs to each other and to the internet.',services:'With routing in place, DHCP pools and name/time services can hand addresses and settings to clients.'};
 for(const ph of order)for(const d of net){const c=cfg.get(d.id);if(!c)continue;const lines=c.phases[ph];if(!lines.length)continue;
  const f=flavorOf(d),dv=f==='fortios'?'show full-configuration':f==='panos'?'show config running':f==='junos'?'show configuration':'show running-config';
  S.push({phase:ph,device:d.id,title:`${d.name}: ${TITLES[ph]}`,why:ph==='base'&&factoryName(d)!==d.name?`${WHY[ph]} The prompt changes from ${factoryName(d)} to ${d.name.replace(/\s+/g,'-')} when the hostname is set.`:WHY[ph],cli:[...c.enter,...lines,...c.leave],verify:c.verify[ph]??dv});}
 // RADIUS servers: the clients (switches and their shared key), the 802.1X accounts and the MAB entries, each with the
 // VLAN it assigns. A server's own application settings — set in its admin UI here, the way FreeRADIUS or ISE is.
 for(const d of devs.filter(x=>HOST.has(x.kind))){const r=(d.net?.services as {radius?:{clients?:{ip:string;key:string}[];users?:{user:string;vlan?:number}[];mab?:{mac:string;vlan?:number}[]}}|undefined)?.radius;if(!r)continue;
  S.push({phase:'services',device:d.id,title:`${d.name}: set up RADIUS (clients, 802.1X users, MAB devices)`,
   why:'The switches ask this server who may connect and which VLAN each user or device gets. Without it every port falls back to the guest or critical VLAN.',
   ui:[...(r.clients??[]).map(c=>`Add RADIUS client ${c.ip} with its shared key`),...(r.users??[]).map(u=>`Add user ${u.user}${u.vlan?` → VLAN ${u.vlan} (Tunnel-Private-Group-ID)`:''}`),...(r.mab??[]).map(m=>`Add MAB entry ${m.mac}${m.vlan?` → VLAN ${m.vlan}`:''}`)],
   apply:(b:Board)=>({...b,devices:b.devices.map(x=>x.id===d.id?{...x,net:{...(x.net??{}),services:{...(x.net?.services??{}),radius:structuredClone(r)}} as Device['net']}:x)})});}
 // endpoints after services (DHCP must answer)
 for(const d of devs.filter(x=>HOST.has(x.kind)&&x.net?.host&&!x.net?.wifi).sort((x,y)=>Number(Boolean(y.net?.dhcpPools?.length))-Number(Boolean(x.net?.dhcpPools?.length))||Number(y.net?.host?.mode==='static')-Number(x.net?.host?.mode==='static'))){const h=hostLines(target,d);
  // an 802.1X supplicant goes on before the port can let the PC in (and therefore before DHCP)
  const sup=(d.net?.host as {dot1x?:{eap?:string;user:string;password:string}}|undefined)?.dot1x;
  if(sup)S.push({phase:'endpoints',device:d.id,title:`${d.name}: turn on 802.1X (${(sup.eap??'peap').toUpperCase()}, user ${sup.user})`,
   why:'Without a supplicant the switch hears no EAPOL, gives up after three tries and falls back to MAB — and a PC\'s MAC is not in the MAB list.',
   ui:[d.kind==='workstation'?'Network Connections → Ethernet → Properties → Authentication: enable IEEE 802.1X, method PEAP (EAP-MSCHAPv2)':`nmcli connection modify "Wired connection 1" 802-1x.eap ${sup.eap??'peap'} 802-1x.identity ${sup.user} 802-1x.phase2-auth mschapv2`,`Sign in as ${sup.user}`],
   apply:(b:Board)=>({...b,devices:b.devices.map(x=>x.id===d.id?{...x,net:{...(x.net??{}),host:{...(x.net?.host??{mode:'dhcp'}),dot1x:structuredClone(sup)}} as Device['net']}:x)})});
  S.push({phase:'endpoints',device:d.id,check:(b:Board)=>addrCheck(b,d),title:`${d.name}: ${d.net?.host?.mode==='static'?'static address':'get an address by DHCP'}`,why:d.net?.host?.mode==='static'?'Servers and infrastructure keep fixed addresses so clients and DNS always find them.':'Clients lease an address, gateway and DNS server from the DHCP pool of their VLAN.',cli:h.cli,shell:'host',verify:h.verify});
  // the address makes the machine reachable; the service step makes it a server. Two titles, two jobs.
  if(h.svc)S.push({phase:'endpoints',device:d.id,title:`${d.name}: set up ${h.svc.what}`,
   why:'Addressing a server and running a service on it are different jobs: this step installs the service and gives it its scopes and records.',
   cli:h.svc.cli,shell:'host',verify:h.svc.verify});
  // a multicast receiver joins its groups once it has an address (iperf in server mode sends the IGMP report)
  const joins=(d.net?.host as {igmpJoins?:string[]}|undefined)?.igmpJoins??[];
  if(joins.length)S.push({phase:'endpoints',device:d.id,title:`${d.name}: join ${joins.join(', ')} (start the video receiver)`,
   why:'Joining sends an IGMP membership report: the last-hop router adds this LAN to the group and the switch, snooping the report, forwards the stream to this port only.',
   cli:joins.map(g=>`${d.kind==='workstation'?'iperf.exe':'iperf'} -s -u -B ${g}`),shell:'host',verify:d.kind==='workstation'?'netsh interface ipv4 show joins':'ip maddr show'});}
 // out-of-band management: the dedicated Mgmt0 port in the management VRF (cabled to the OOB switch)
 for(const d of net){const m=(d.net as {mgmt?:{ip?:string;mask?:string;gateway?:string}}|undefined)?.mgmt;if(!m?.ip||!m.mask)continue;
  // when the device's own config renders the management port, its base/L3 CLI already types it
  if(S.some(x=>x.device===d.id&&(x.cli??[]).some(l=>l.includes(m.ip!))))continue;
  const f=flavorOf(d),L=mask2len(m.mask),gw=m.gateway??'';
  const lines:Record<string,string[]>={nxos:['interface mgmt0',' vrf member management',` ip address ${m.ip}/${L}`,'vrf context management',` ip route 0.0.0.0/0 ${gw}`],
   eos:['vrf instance MGMT','interface Management1',' vrf MGMT',` ip address ${m.ip}/${L}`,`ip route vrf MGMT 0.0.0.0/0 ${gw}`],
   junos:[`set system management-instance`,`set interfaces ${portDisplayName(d,'Mgmt0','cli')} unit 0 family inet address ${m.ip}/${L}`,`set routing-instances mgmt_junos routing-options static route 0.0.0.0/0 next-hop ${gw}`],
   aruba:['interface mgmt',' no shutdown',` ip static ${m.ip}/${L}`,` default-gateway ${gw}`],
   ios:[`interface ${d.kind==='switch'?'GigabitEthernet0/0':'GigabitEthernet0'}`,' vrf forwarding Mgmt-vrf',` ip address ${m.ip} ${m.mask}`,`ip route vrf Mgmt-vrf 0.0.0.0 0.0.0.0 ${gw}`]};
  const ping:Record<string,string>={nxos:`ping ${gw} vrf management`,eos:`ping vrf MGMT ${gw}`,junos:`ping routing-instance mgmt_junos ${gw}`,aruba:`ping ${gw} vrf mgmt`,ios:`ping vrf Mgmt-vrf ${gw}`};
  const typed=lines[f],enter=f==='junos'?['configure']:['configure terminal'],leave=f==='junos'?['commit','exit']:['end'];
  const at0=S.findIndex(x=>x.phase==='l2');S.splice(at0>=0?at0:S.length,0,{phase:'base',device:d.id,title:`${d.name}: out-of-band management (${portDisplayName(d,'Mgmt0','cli')}, management VRF)`,
   why:'The dedicated management port lives in its own VRF, so SSH, SNMP and syslog keep working when the data plane is broken — and production traffic can never route through it.',
   verify:ping[f]??`ping ${gw}`,
   ...(typed?{cli:[...enter,...typed,...leave]}:{ui:['Configure the management port (eth0) in the management VRF with the platform tooling'],apply:(b:Board)=>({...b,devices:b.devices.map(x=>x.id===d.id?{...x,net:{...(x.net??{}),mgmt:structuredClone(m)} as never}:x)})})});}
 // Wi-Fi: SSIDs mapped to VLANs with WPA2/WPA3 on every AP / radio gateway
 const radios=devs.filter(d=>(d.net?.ssids??[]).length);
 if(radios.length){const ss=[...new Map(radios.flatMap(r=>r.net!.ssids!).map(x=>[x.name,x])).values()],on=(n:string)=>radios.filter(r=>r.net!.ssids!.some(x=>x.name===n)).map(r=>r.name),ugw=devs.find(d=>unifiSiteOf(d)),site=ugw?unifiSiteOf(ugw):undefined,compiled=Boolean(ugw&&(ugw.net as {unifiNotes?:unknown}).unifiNotes);
  S.push({phase:'endpoints',device:radios[0].id,check:(b:Board)=>{const have=new Set(b.devices.flatMap(x=>(x.net?.ssids??[]).map(y=>y.name)));const miss=ss.filter(x=>!have.has(x.name));return miss.length?{ok:false,detail:`Not broadcast yet: ${miss.map(x=>x.name).join(', ')}`}:{ok:true,detail:'Every SSID is on the air'};},title:`${site?'In UniFi Network: ':''}Wi-Fi — ${ss.map(x=>x.name).join(', ')} with WPA2/WPA3`,why:'Each SSID is bridged to its VLAN, so wireless users land in the same subnet, policy and firewall zone as wired ones; WPA2/WPA3-Personal (or Enterprise with 802.1X) encrypts the air — open Wi-Fi exposes everything.',
   ui:[...ss.map(x=>`SSID ${x.name} → VLAN ${x.vlan}, ${x.security==='wpa3'?'WPA3-Personal (SAE)':'WPA2/WPA3-Personal'}, passphrase ${x.psk??'(set one)'} — on ${on(x.name).join(', ')}`),...(site?['UniFi Network → Settings → WiFi → Create New for each SSID; pick its network and the AP group "All APs".']:['Router / AP web UI → Wireless: create each SSID with its VLAN tag; guest SSID with client isolation.',...(radios.some(r=>isUnifi(r)&&r.kind==='ap')?['UniFi AP without a UniFi gateway: set it up standalone in the UniFi mobile app (no controller) with the HOME network only; the guest network stays on the router.']:[])])],
   verify:'A phone joins each SSID and gets an address in its VLAN',
   apply:(b)=>compiled&&ugw&&site?compileSite(b,ugw.id,site):({...b,devices:b.devices.map(x=>{const t=radios.find(y=>y.id===x.id);return t?{...x,net:{...(x.net??{}),ssids:structuredClone(t.net!.ssids!)}}:x;})})});}
 // Wi-Fi clients: join the SSID, then lease an address over the air
 for(const d of devs.filter(x=>x.net?.wifi&&x.net.host)){const w=d.net!.wifi!,ap=w.ap?at(target,w.ap):undefined,h=hostLines(target,d);
  S.push({phase:'endpoints',device:d.id,check:(b:Board)=>{const a=wifiAssociations(b).find(x=>x.client.id===d.id);return a?.ap&&a.ssid===w.ssid?{ok:true,detail:a.reason}:{ok:false,detail:a?a.reason:`${d.name} has not joined ${w.ssid} yet`};},title:`${d.name}: join Wi-Fi ${w.ssid}`,why:'Wireless clients associate to an AP broadcasting the SSID; the SSID decides the VLAN (and so the subnet, gateway and firewall zone) the client lands in.',
   ui:[`Select ${d.name} → Desktop → Wi-Fi → ${w.ssid} → Connect, passphrase ${w.psk??'(none)'}${ap?` (nearest AP: ${ap.name})`:''}`],verify:'The client shows "Connected" with an address in the SSID\'s VLAN',
   apply:(b)=>({...b,devices:b.devices.map(x=>x.id===d.id?{...x,net:{...(x.net??{}),wifi:structuredClone(w)}}:x)})});
  S.push({phase:'endpoints',device:d.id,check:(b:Board)=>addrCheck(b,d),title:`${d.name}: get an address by DHCP (over Wi-Fi)`,why:'DHCP (the service that hands out addresses) runs over the Wi-Fi connection exactly as over a cable; the Wi-Fi app renews it automatically when you connect.',cli:h.cli,shell:'host',verify:h.verify});}
 // verify
 const cm=commissioningSteps(target,probes,cab);
 for(const p of probes){const d=at(target,p.from);if(!d||!p.ip)continue;const host=HOST.has(d.kind);
  S.push({phase:'verify',device:p.from,check:(b:Board)=>probeCheck(b,p.from,p.ip!,p.expect,target.devices.find(x=>x.id!==p.from&&(hostAddressOf(x)?.ip===p.ip))?.id),title:`${p.expect==='reach'?'Verify':'Verify it\'s blocked'}: ${p.label}`,why:p.expect==='reach'?'An end-to-end ping proves addressing, switching, routing and NAT (address sharing to the internet) all work.':'This ping must FAIL: security policy (firewall rules / guest isolation) has to stop this traffic, while the device still reaches its own gateway.',cli:[`ping ${p.target&&/^[\w.-]+$/.test(p.target)?p.target:p.ip}`],shell:host?'host':'console',verify:p.expect==='reach'?'Replies (!!!!! / Reply from)':'Request timed out / U.U.U'});}
 // save
 for(const d of net){const c=cfg.get(d.id);if(c?.save.length)S.push({phase:'save',device:d.id,title:`Save ${d.name}`,why:'Running configuration lives in RAM; saving it to startup-config keeps it after a reload.',cli:c.save,...(c.verify.save?{verify:c.verify.save}:{})});}
 // FTD: keep only lines the lab's diagnostic CLI accepts as typed steps; the rest are shown and applied
 for(const d of net){if(flavorOf(d)!=='ftd'||!cfg.has(d.id))continue;
  const mine=S.filter(x=>x.device===d.id&&x.cli&&x.shell!=='host'&&x.phase!=='verify');
  // drop rejected lines (and the indented body + exit of a rejected sub-mode), then re-probe until every typed line is accepted
  const dropped:string[]=[];
  for(let pass=0;pass<4;pass++){const bad=probeRejects(target,d,mine);if(!bad.size)break;
   for(const [st,idx] of bad){const keep:string[]=[];let skip=false;
    st.cli!.forEach((l,i)=>{const top=!/^\s/.test(l)&&l.trim()!=='exit';if(top)skip=idx.has(i);
     const ctl=/^(configure terminal|end|write memory|enable|system support diagnostic-cli)$/.test(l.trim())||st.phase==='console';
     if(!ctl&&(idx.has(i)||(skip&&(/^\s/.test(l)||l.trim()==='exit')))){dropped.push(l.trim());if(skip&&l.trim()==='exit')skip=false;return;}keep.push(l);});
    st.cli=keep;}}
  // FTD saves with a deployment (FDM / FMC), not `write memory`, when the diagnostic CLI is read-only
  for(const [st] of probeRejects(target,d,mine))if(st.phase==='save'){st.cli=undefined;st.title=`Deploy ${d.name}`;st.why='FTD keeps its configuration as a deployment: changes take effect and persist only when deployed from Firepower Device Manager (or FMC).';
   st.ui=['FDM → Deploy (top right) → Deploy now; wait for "Deployment completed"'];st.verify='show running-config';st.apply=(b)=>({...b,devices:b.devices.map(x=>x.id===d.id?{...x,net:{...(x.net??{}),saved:true}}:x)});}
  // a config step left with only mode changes has nothing to type: its content is in the finish step
  for(const st of mine)if(st.phase!=='console'&&st.phase!=='save'&&!st.cli!.some(l=>!/^(configure terminal|end|exit)$/.test(l.trim()))){const i=S.indexOf(st);if(i>=0)S.splice(i,1);}
  if(dropped.length){const at0=S.findIndex(x=>x.phase==='endpoints');S.splice(at0>=0?at0:S.length,0,{phase:'services',device:d.id,title:`${d.name}: finish the firewall policy`,why:'Real FTD takes these ASA-style settings from FDM/FMC, or typed in the diagnostic CLI. The lab diagnostic CLI does not accept them yet, so this step shows each command and loads the result.',ui:[...new Set(dropped)],apply:(b)=>copyConfig(b,target,d.id)});}
 }
 // models whose lab CLI is not yet proven to rebuild every planner setting: type the CLI, then load the rest
 // a device carrying IPsec tunnels is checked too: typing a FortiOS/PAN-OS config block rebuilds the parsed
 // settings from scratch, so tunnels set up earlier would be lost and the overlay would never come up
 for(const d of net){if(!cfg.has(d.id)||(TRUSTED.has(flavorOf(d))&&!(d.net?.vpn?.ipsec??[]).length))continue;
  const mine=S.filter(x=>x.device===d.id&&x.cli&&x.shell!=='host'&&x.phase!=='verify');
  if(!rebuilds(target,d,mine))S.splice(S.findIndex(x=>x.phase==='endpoints')>=0?S.findIndex(x=>x.phase==='endpoints'):S.length,0,{phase:'services',device:d.id,title:`${d.name}: load the remaining settings`,why:`The lab's ${flavorOf(d)} CLI does not yet accept every setting this design uses on ${deviceModelLabel(d)}; load them from the design so the build continues (the CLI above is still what you would type on real gear).`,ui:['Click "Apply design settings" for this device.'],apply:(b)=>copyConfig(b,target,d.id)});}
 // commissioning around the configuration phases
 const idx=(ph:BuildPhase)=>{const i=S.findIndex(x=>PHASE_ORDER.indexOf(x.phase)>PHASE_ORDER.indexOf(ph));return i<0?S.length:i;};
 if(simpleBuild(target)){
  // home / small business: hands-on steps first; pro-install commissioning folded into one optional group at the end
  const ex=[...cm.early,...cm.afterCable,...cm.afterConsole,...cm.late].map(x=>({...(x as BuildStep),extra:true}));
  S.push(...ex);return S;}
 S.unshift(...cm.early as BuildStep[]);
 S.splice(idx('cable'),0,...cm.afterCable as BuildStep[]);
 S.splice(idx('console'),0,...cm.afterConsole as BuildStep[]);
 S.push(...cm.late as BuildStep[]);
 return S;
}
/** Home / small-business scale (no PDUs or busbar racks, at most 6 network devices): commissioning becomes optional extras. */
export function simpleBuild(b:Board):boolean{
 const net=b.devices.filter(isNet).filter(d=>!providerOwned(d));
 return net.length<=6&&!b.devices.some(d=>d.kind==='power')&&!b.racks.some(r=>r.standard==='orv3')&&b.racks.length<=1;
}
/** Phase heading for the guide panel; consumer builds (no CLI gear) say "Connect to manage it" instead of "Console in". */
export function phaseLabel(phase:BuildPhase,b?:Board):string{
 const L:Record<BuildPhase,string>={survey:'Site survey',receiving:'Receiving & inventory',rack:'Rack & mount',power:'Power',cable:'Cabling',label:'Labeling',inspect:'Fiber inspection',certify:'Cable certification',console:'Console in',firmware:'Firmware',base:'Base settings',l2:'Layer 2',l3:'Layer 3',services:'Services',endpoints:'Endpoints',verify:'Verify',save:'Save',burnin:'Burn-in',failover:'Failover tests',acceptance:'Acceptance',handover:'Handover'};
 if(phase==='console'&&b&&!b.devices.some(d=>isNet(d)&&!providerOwned(d)&&configurableByCli(d)))return 'Connect to manage it';
 // v38: how-to / DC guides reuse this panel with their own phases (learn/howto.ts toBuildSteps)
 return L[phase]??EXTRA_PHASES[phase as string]??String(phase);
}
const EXTRA_PHASES:Record<string,string>={size:'Requirements & site',spaces:'Building spaces',structure:'Structure',cooling:'Cooling',fire:'Fire & life safety',security:'Physical security',network:'Network & cabling',install:'Install sequence',bringup:'Bring-up',cx:'Commissioning L1–L5',handover:'Documentation & handover','real-gear':'On real gear (not simulated)'};
/** Steps the board already satisfies (every hands-on step with a board check: rack, power, cabling, Wi-Fi, DHCP leases, verify pings):
    seed the guide with these at level start and re-run on every board change so steps tick when the learner does them anywhere
    (Desktop → Renew, the Wi-Fi app, the CLI). */
export function stepsDoneOnBoard(b:Board,steps:BuildStep[]):Set<number>{
 const HANDS=new Set<BuildPhase>(['rack','power','cable','endpoints','verify']);
 const out=new Set<number>();steps.forEach((s,i)=>{if(s.check&&!s.extra&&HANDS.has(s.phase)){try{if(s.check(b).ok)out.add(i);}catch{/* not done */}}});return out;
}
/** One honest sentence for the level-start notice: what the loaded build already has, and the first real task. */
export function levelStartSummary(b:Board,steps:BuildStep[]):string{
 const done=stepsDoneOnBoard(b,steps),has=(ph:BuildPhase)=>steps.some((s,i)=>s.phase===ph&&s.check)&&steps.every((s,i)=>s.phase!==ph||!s.check||done.has(i));
 const parts=[has('rack')&&'placed',has('power')&&'powered',has('cable')&&`cabled (${b.cables.length} link${b.cables.length===1?'':'s'})`].filter(Boolean) as string[];
 const first=steps.findIndex((s,i)=>!done.has(i)&&!s.extra);
 return `${parts.length?`Already ${parts.join(', ')}, with factory settings.`:'Nothing is placed or cabled yet.'}${first>=0?` First task: ${steps[first].title}.`:''}`;
}
/** Run every commissioning check on a board (e.g. after the build): one result per step that has a check. */
export function runChecks(b:Board,steps:BuildStep[]):{step:number;title:string;ok:boolean;detail:string}[]{
 return steps.flatMap((s,i)=>s.check?[{step:i,title:s.title,...s.check(b)}]:[]);
}
function uiSteps(d:Device):string[]{
 const n=d.net??{},out:string[]=[];
 // consumer web-UI gear speaks its own menu language (Internet/WAN, LAN, Guest network), not IOS interface names
 const web=flavorOf(d)==='webui',pl=(p:string)=>web?realPortName(d,p).split(' (')[0]:`Interface ${cliName(d,p)}`;
 for(const [p,c] of Object.entries(n.ifaces??{})){if(c.ip)out.push(web?(c.nat==='outside'?`Internet (WAN): static ${c.ip}/${mask2len(c.mask??'255.255.255.0')}`:`${pl(p)}: router address ${c.ip}/${mask2len(c.mask??'255.255.255.0')}`):`${pl(p)}: ${c.ip}/${mask2len(c.mask??'255.255.255.0')}${c.nat==='outside'?' (WAN)':''}`);
  for(const [k,s] of Object.entries(c.sub??{}))out.push(web?`${Number(k)===30||/guest/i.test(n.vlans?.[k]??'')?'Guest network':`Network ${n.vlans?.[k]??k}`}: gateway ${s.ip}/${mask2len(s.mask)}`:`Network VLAN ${k}: gateway ${s.ip}/${mask2len(s.mask)}`);}
 for(const p of n.dhcpPools??[])out.push(web?`DHCP server on for ${p.network}/${mask2len(p.mask)} (gateway ${p.gateway}, DNS ${p.dns})`:`DHCP for ${p.network}/${mask2len(p.mask)}: gateway ${p.gateway}, DNS ${p.dns}`);
 for(const [v,nm] of Object.entries(n.vlans??{}))out.push(`VLAN ${v} ${nm}`);
 for(const [p,pr] of Object.entries(d.portProfiles??{}))out.push(`Port ${cliName(d,p)}: ${pr.mode==='access'?`access VLAN ${pr.vlan}`:`trunk ${pr.allowed.join(',')}`}`);
 if(n.nat?.overload&&!web)out.push('NAT (masquerade) on the WAN port');
 for(const r of n.routes??[])out.push(`Static route ${r.prefix}/${mask2len(r.mask)} via ${r.nextHop}`);
 return out.length?out:['Adopt the device; defaults are fine for this design.'];
}
/** Design config without the parts later steps set (SSIDs, admin users, the UniFi site). */
function copyBase(b:Board,target:Board,id:string):Board{const t=at(target,id);if(!t)return b;
 const {ssids:_s,users:_u,unifi:_f,unifiNotes:_n,...rest}=(t.net??{}) as Record<string,unknown>;void _s;void _u;void _f;void _n;
 return {...b,devices:b.devices.map(d=>d.id===id?{...d,net:{...(structuredClone(rest) as Record<string,unknown>),...(d.net?.users?{users:d.net.users}:{})} as Device['net'],...(t.portProfiles?{portProfiles:structuredClone(t.portProfiles)}:{}),disabled:[...t.disabled]}:d)};}
const unifiSiteOf=(d:Device):USite|undefined=>(d.net as {unifi?:USite}|undefined)?.unifi;
const setSite=(b:Board,id:string,s:USite):Board=>({...b,devices:b.devices.map(d=>d.id===id?{...d,net:{...(d.net??{}),unifi:structuredClone(s)} as never}:d)});
const compileSite=(b:Board,id:string,s:USite):Board=>{const r=compileUnifi(b,id,structuredClone(s));return r.problems.length?setSite(b,id,s):r.board;};
function copyConfig(b:Board,target:Board,id:string):Board{const t=at(target,id);if(!t)return b;
 return {...b,devices:b.devices.map(d=>d.id===id?{...d,...(t.net?{net:structuredClone(t.net)}:{}),...(t.portProfiles?{portProfiles:structuredClone(t.portProfiles)}:{}),disabled:[...t.disabled]}:d)};}

/** Lines (exact text) that the lab CLI rejects when this device's steps are typed into its factory copy. */
function probeRejects(target:Board,d:Device,steps:BuildStep[]):Map<BuildStep,Set<number>>{
 let b=factoryReset(target),ss=consoleStartCli(at(b,d.id)!);const bad=new Map<BuildStep,Set<number>>();
 for(const st of steps)(st.cli??[]).forEach((line,i)=>{const r=runLiveCli(b,d.id,ss,line);b=r.board;ss=r.session;if(ERR.test(r.output)){const m=bad.get(st)??new Set<number>();m.add(i);bad.set(st,m);}});
 return bad;
}
/** Flavors whose generated CLI is verified (tests) to rebuild planner designs exactly. */
const TRUSTED=new Set<Flav>(['ios','nxos','eos','ftd','panos','fortios','junos','aruba']);void 0;
/** Do this device's steps, typed into a factory copy, reproduce the routing-relevant parts of its design? */
/** OSPF compared by effect: which interface addresses run OSPF in which area (Junos/AOS-CX enable OSPF per interface, IOS by network statements). */
function ospfCover(x:Device|undefined):string[]{const n=x?.net;if(!n?.ospf)return [];const ips=[...Object.values(n.ifaces??{}).flatMap(c=>[c.ip,...Object.values(c.sub??{}).map(s=>s.ip)]),...Object.values(n.svis??{}).map(s=>s.ip),...Object.values(n.loopbacks??{}).map(l=>l.ip)].filter((i):i is string=>!!i);
 const inNet=(ip:string,net:string,wc:string)=>ip.split('.').every((o,i)=>((Number(o)&~Number(wc.split('.')[i]))&255)===((Number(net.split('.')[i])&~Number(wc.split('.')[i]))&255));
 return ips.flatMap(ip=>{const nw=n.ospf!.networks.find(w=>inNet(ip,w.net,w.wildcard));return nw?[`${ip}@${nw.area}`]:[];}).sort();}
function rebuilds(target:Board,d:Device,steps:BuildStep[]):boolean{
 const fb=factoryReset(target);let b=fb;let ss=consoleStartCli(at(b,d.id)!);
 for(const st of steps)for(const line of st.cli??[]){const r=runLiveCli(b,d.id,ss,line);b=r.board;ss=r.session;}
 const key=(x:Device|undefined)=>{const n=x?.net??{};const ifs=Object.entries(n.ifaces??{}).filter(([,c])=>c.ip).map(([p,c])=>`${p}=${c.ip}/${c.mask}`).sort();
  return JSON.stringify({ifs,svis:Object.entries(n.svis??{}).filter(([,v])=>v.ip).map(([k,v])=>`${k}=${v.ip}`).sort(),pp:Object.entries(x?.portProfiles??{}).map(([p,v])=>`${p}:${v.mode==='access'?v.vlan:v.allowed.join(',')}`).sort(),
   routes:(n.routes??[]).map(r=>`${r.prefix}/${r.mask}>${r.nextHop}`).sort(),acl:[...Object.entries(n.ifaces??{}).flatMap(([p,c])=>[c.aclIn?`${p}<${c.aclIn}`:'',c.nativeVlan&&c.nativeVlan!==1?`${p}#${c.nativeVlan}`:'',...Object.entries(c.sub??{}).map(([k,v])=>(v as {aclIn?:string}).aclIn?`${p}.${k}<${(v as {aclIn?:string}).aclIn}`:'')]),...Object.entries(n.svis??{}).map(([k,v])=>(v as {aclIn?:string}).aclIn?`v${k}<${(v as {aclIn?:string}).aclIn}`:'')].filter(Boolean).sort(),dhcp:(n.dhcpPools??[]).map(p=>p.network).sort(),nat:Boolean(n.nat?.overload),ospf:ospfCover(x),bgp:(n.bgp?.neighbors??[]).map(x=>`${x.ip}:${x.remoteAs}`).sort(),routing:Boolean(n.ipRouting),stp:n.stp?.priority??null,stpVlan:Object.entries(n.stpVlan??{}).filter(([,v])=>v!==32768).map(([k,v])=>`${k}=${v}`).sort()});};
 // every ACL binding the design needs must exist; zone firewalls may add their own (compiled zone policy)
 const got=JSON.parse(key(at(b,d.id))),want=JSON.parse(key(d));const gotAcl=new Set<string>(got.acl);
 // zone firewalls (FortiOS/PAN-OS) enforce an interface ACL as compiled zone policy (ZONE-<zone>) on the same interface
 const zoneFw=['fortios','panos'].includes(flavorOf(d));const aclOk=(want.acl as string[]).every(x=>gotAcl.has(x)||(zoneFw&&/</.test(x)&&[...gotAcl].some(g=>g.startsWith(x.split('<')[0]+'<ZONE-'))));delete got.acl;delete want.acl;
 return aclOk&&JSON.stringify(got)===JSON.stringify(want);
}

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
   // Wi-Fi clients: a fresh runtime, because the shared one can keep a stale (pre-SSID) association
   if(s.shell==='host'){const r=runHostCommand(b,at(b,d.id)?.net?.wifi?createNetRuntime():rt,d.id,line);b=r.board;log.push({step:i,device:d.name,line,output:r.output,error:/failed|Error|invalid|not/i.test(r.output.split('\n')[0]??'')&&!/^$/.test(r.output)});continue;}
   let ss=sess.get(d.id)??consoleStartCli(at(b,d.id)!);
   const r=runLiveCli(b,d.id,ss,line,rt);b=r.board;ss=r.session;sess.set(d.id,ss);
   log.push({step:i,device:d.name,line,output:r.output,error:ERR.test(r.output)&&!/LICENSE-4|% Note: |% use 'write|% The key modulus|% Generating|%LINK|%LINEPROTO|%SYS-5|%OSPF-5|%EC-5/.test(r.output)});
  }
 });
 return {board:b,log};
}
/** "Do the rest for me": type / apply every step from `fromIndex` on (verify steps only read). */
export function applyRemaining(board:Board,steps:BuildStep[],fromIndex=0,rt:NetRuntime=createNetRuntime()):{board:Board;log:ApplyLog}{
 const from=Math.max(0,fromIndex),rest=steps.slice(from);
 // a device whose console step was already done gets a fresh console session: log back in to privileged / diagnostic mode first
 const reenter:BuildStep[]=[];
 for(const st of steps.slice(0,from))if(st.phase==='console'&&st.cli&&st.device&&rest.some(x=>x.device===st.device&&x.cli&&x.shell!=='host')){
  const d=at(board,st.device);if(!d)continue;
  // the enable password typed in an earlier base step now guards privileged mode
  const sec=steps.slice(0,from).filter(x=>x.device===st.device).flatMap(x=>x.cli??[]).map(l=>l.match(/^enable secret (?:0 )?(\S+)$/)?.[1]).find(Boolean);
  const lines=st.cli.filter(l=>!/^(show version|configure network )/.test(l)&&(l!=='no'||needsSetup(d))).flatMap(l=>l==='enable'&&sec?['enable',sec]:[l]);
  reenter.push({...st,title:`Console back into ${d.name}`,cli:lines});}
 const r=applyGuide(board,[...reenter,...rest],rt);const n=reenter.length;
 return {board:r.board,log:r.log.map(x=>({...x,step:x.step<n?-1:x.step-n+from}))};
}
/** Index of the first step whose phase changes the device configuration, for a given phase (used to point suggestions at the guide). */
export function stepFor(steps:BuildStep[],phase:BuildPhase,device?:string):number{const i=steps.findIndex(s=>s.phase===phase&&(!device||s.device===device));return i;}
export {hostAddressOf};
