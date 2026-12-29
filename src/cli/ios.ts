import {seatedOptic} from './opticinfo.ts';
import {cableComp,wifiAssociations} from '../net/topology.ts';
import {stpModeName} from '../net/stpMode.ts';
import type {QosClassMap,QosAction} from '../net/types.ts';
/* Cisco IOS-XE / NX-OS / Arista EOS command line (Packet Tracer-style behaviour). */
import {reloadLog,needsSetup} from './boot.ts';
import {cageClass as cageClassOf,BREAKOUT,breakoutHead,cableLegRate} from '../cabling.ts';import {cageLanes,laneRates,eosLegSpeed,moveLaneConfig} from '../cageLanes.ts';import {isQsfpOptic as isQsfpOpt} from '../optics.ts';
import {notSimulatedMessage} from '../features.ts';
import {registerFw,fwConfirm,type FwApi} from './fwcli.ts';
import {runningImage,shortVer,imagesFor,flashFiles,fwState,imageByFile,compatible,serverFiles,bootSelect,fsName,type FwState} from './firmware.ts';
import {registerV34,v34Inject,xPrompt,isIp6,type V34Api} from './v34.ts';
import {registerL2,l2Inject,l2Prompt,type L2Api} from './v34b.ts';
import {registerPbr,pbrInject,pbrPrompt} from './pbr.ts';
import {registerDeepBgp,deepBgpInject,type DeepApi} from './deep45bgp.ts';
import {registerDeepVrf,deepVrfInject,deepVrfPrompt} from './deep45vrf.ts';
import {registerDeepNacMc,deepNacMcInject} from './deep45nac.ts';
import {registerIsisBfd,isisBfdInject,isisBfdPrompt} from './isisBfd.ts';
import {registerSaveCfg} from './savecfg.ts';
import {portShow} from './portshow.ts';
import {keepBaseline,saveStartup,eraseStartup,bootFromStartup,snapOf} from './startup.ts';
import {fortiosConfig,panosConfig} from './firewall.ts';
import {ftdRunning} from './ftd.ts';
import {nvueRunning} from './nvue.ts';
import {specFor,featureSupport,featureKey,FEATURES,showLicenseLines,showPlatformLines,showVersionLines,licenceOf,showInventoryLines} from '../specs/index.ts';
import {stackOf} from '../net/topology.ts';
import type {AclRule} from '../net/types.ts';
import {arubaRunning} from './aruba.ts';
import {medium,ports,type Board,type Device,type PortProfile} from '../board.ts';
import {dtpResolve} from '../net/dtp.ts';
import {portOptic,portTransceiverLabel,linkDetail,type OpticKind} from '../hardware.ts';
import {cableLabel,cableMaterial} from '../board.ts';
import {endpointConnectorText,portSupportsSfp28Dac} from '../physicalPorts.ts';
import {diagnosePath,portProfile,type Hop} from '../switching.ts';
import {stackChain} from '../stacking.ts';
import {portStat,poeSummary,fmtMac,hash,macFor} from '../portTelemetry.ts';
const linkUp=(b:Board,d:Device,p:string)=>portStat(b,d,p).state==='up';
import type {NetRuntime,SimEvent} from '../net/types.ts';
import {Grammar,ARGS,type Arg,type ParseResult} from './parser.ts';
import {type7Encode,type7Decode,secret9,secretOk,chassisNo,lanePorts,len2mask,classfulLen,type IfExt,orderedPorts,pidOf,uptimeOf,cliName,longIf,resolveIf,resolveRange,cloneNet,extOf,patchDevice,flavorOf,hostLabel,isMask,netOf,mask2len,inSubnet,ip2n,n2ip,isIp,hopsFrom,pingTally,cableOn,at,deviceModelLabel,type NetExt,type Flavor} from './common.ts';
import {portMedium} from '../board.ts';
import * as S from './show.ts';
import * as P from './phys-show.ts';
import {nxHwSpeeds} from './portviews.ts';
import * as PH from './physical.ts';
import * as V from './vpnshow.ts';
import type {IpsecTunnel} from '../net/types.ts';
const ago2=(ms:number)=>{const t=Math.floor(ms/1000);return `${String(Math.floor(t/3600)).padStart(2,'0')}:${String(Math.floor(t%3600/60)).padStart(2,'0')}:${String(t%60).padStart(2,'0')}`;};
import {configDiff} from './diff.ts';
import {portTraffic} from '../net/trafficStore.ts';
import {etherChannels,ospfInterfaces,ospfDatabase as ospfDb,bgpNeighbors} from '../net/features.ts';
import {typeCol} from './show.ts';
import {exclRuns} from '../net/dhcpPool.ts';

export type CliMode='user'|'exec'|'config'|'if'|'if-range'|'subif'|'svi'|'loop'|'po'|'acl'|'vlan'|'router'|'bgp'|'bgpnbr'|'dhcp'|'line'|'hsrp'|'mlag'|'vxlan'|'macvrf'|'isakmp'|'tset'|'ipsecprof'|'cmap'|'tunnel'|'mgmt'|'vrfctx'|'classmap'|'policymap'|'pmclass'|'copp'|'x';
export type CliSession={mode:CliMode;port:string;cobj?:string;af?:string;macvrf?:string;termLen?:number;termMon?:boolean;ftd?:'clish'|'diag';fos?:{sec:string;edit?:string}[];hsrp?:string;ports?:string[];sub?:string;vlan?:number;vlans?:number[];pool?:string;line?:'con'|'vty';history?:string[];confirm?:'reload'|'reloadsave'|'password'|'rsa'|'conuser'|'conpass'|'conret'|'fwgo'|'copytftp'|'jreboot'|'fosimage'|'panrestart'|'allowxcvr';/** firmware prompt state (install / copy) */fwPlan?:Record<string,unknown>;/** console AAA login: username typed so far */conUser?:string;tries?:number;nbr?:string;setup?:{step:number;wait?:boolean;vals:Record<string,string>};remote?:RemoteHop[];pending?:PendingLogin;acl?:string;aclKind?:'standard'|'extended';candidate?:string[]};
/** One hop of a nested ssh/telnet session: the device we are logged into and its console session. */
export type RemoteHop={deviceId:string;name:string;proto:'ssh'|'telnet';session:CliSession;dev:Device};
export type PendingLogin={proto:'ssh'|'telnet';target:string;targetId:string;user?:string;stage:'user'|'pass';tries:number};
export type CliResult={board:Board;session:CliSession;output:string;/** v49: set when the line was refused / errored — see src/cli/failure.ts */failure?:import('./failure.ts').CliFailure;/** console plays these lines over time (boot after reload); `output` already holds them all */stream?:{lines:string[];ms:number};trace?:{links:string[];hops:Hop[];message:string};events?:SimEvent[]};
type Ctx={b:Board;d:Device;s:CliSession;rt?:NetRuntime;raw:string;f:Flavor};
type R={board?:Board;session?:CliSession;output?:string;trace?:CliResult['trace'];events?:SimEvent[]};

const HELP:Record<string,string>={
 show:'Show running system information',enable:'Turn on privileged commands',disable:'Turn off privileged commands',configure:'Enter configuration mode',terminal:'Configure from the terminal',exit:'Exit from the EXEC',end:'Exit from configure mode',ping:'Send echo messages',traceroute:'Trace route to destination',copy:'Copy from one file to another',write:'Write running configuration to memory, network, or terminal',reload:'Halt and perform a cold restart',clear:'Reset functions',erase:'Erase a filesystem',
 'running-config':'Current operating configuration','startup-config':'Contents of startup configuration',ip:'IP information',interface:'Select an interface to configure',interfaces:'Interface status and configuration',brief:'Brief summary of IP status and configuration',route:'IP routing table',arp:'ARP table',mac:'MAC configuration','mac-address-table':'MAC forwarding table','address-table':'MAC forwarding table',vlan:'VTP VLAN status',status:'Show interface line status',trunk:'Show interface trunk information',transceiver:'Show interface transceiver',detail:'Show detailed information','spanning-tree':'Spanning tree topology',ospf:'OSPF information',neighbor:'Neighbor list',dhcp:'Show items in the DHCP database',binding:'DHCP address bindings',pool:'DHCP pools information',cdp:'CDP information',lldp:'LLDP information',neighbors:'neighbor entries',version:'System hardware and software status',inventory:'Show the physical inventory',environment:'Environmental monitoring',power:'Show power information',inline:'Inline power information',clock:'Display the system clock',history:'Display the session command history',stack:'Stack topology',protocols:'IP routing protocol process parameters and statistics',
 hostname:'Set system\'s network name',secret:'Assign the privileged level secret',password:'Assign the terminal connection password',banner:'Define a login banner',motd:'Set Message of the Day banner',name:'Ascii name of the VLAN',range:'interface range command',routing:'Enable IP routing',router:'Enable a routing process',network:'Enable routing on an IP network',area:'Set the OSPF area ID','router-id':'router-id for this OSPF process','passive-interface':'Suppress routing updates on an interface','default-router':'Default routers','dns-server':'DNS servers','excluded-address':'Prevent DHCP from assigning certain addresses',mode:'Set the interface mode',priority:'Set the bridge priority for the spanning tree',portfast:'Spanning tree portfast options',bpduguard:'Don\'t accept BPDUs on this interface',line:'Configure a terminal line',console:'Primary terminal line',vty:'Virtual terminal',login:'Enable password checking',transport:'Define transport protocols for line',input:'Define which protocols to use when connecting to the terminal server',description:'Interface specific description',shutdown:'Shutdown the selected interface',no:'Negate a command or set its defaults',speed:'Configure speed operation.',duplex:'Configure duplex operation.',switchport:'Set switching mode characteristics',access:'Set access mode characteristics of the interface',allowed:'Set allowed VLAN characteristics when interface is in trunking mode',native:'Set trunking native characteristics when interface is in trunking mode',add:'add VLANs to the current list',remove:'remove VLANs from the current list',all:'all VLANs',address:'Set the IP address of an interface','helper-address':'Specify a destination address for UDP broadcasts',encapsulation:'Set encapsulation type for an interface',dot1q:'IEEE 802.1Q Virtual LAN',do:'To run exec commands in config mode',memory:'Write to NV memory',repeat:'specify repeat count',feature:'Enable a feature',cost:'Interface cost',
 'cable-test':'Run a simulated TDR cable test','access-lists':'List access lists',nat:'IP NAT information',cef:'Cisco Express Forwarding',ssh:'Information on SSH',http:'HTTP information',redirects:'IP redirects',users:'Display information about terminal lines',logging:'Show the contents of logging buffers',ntp:'Network time protocol',snmp:'snmp statistics',hosts:'IP domain-name, lookup style, nameservers, and host table',etherchannel:'EtherChannel information','port-channel':'Port-channel information',lacp:'LACP information',summary:'Summary of entries',blockedports:'Show blocked ports',root:'Show root bridge information',default:'default',full:'Force full duplex operation',half:'Force half-duplex operation',auto:'Enable AUTO duplex configuration',rapid:'',pvst:'Per-Vlan spanning tree mode','rapid-pvst':'Per-Vlan rapid spanning tree mode',enablekw:'',
};

// interface args (device-aware: they read the device out of a module-level slot set per call)
let CUR:Device|undefined;
const ifArg:Arg={name:'WORD',help:'Interface name (e.g. GigabitEthernet1/0/1)',match:(t,i)=>{if(!CUR)return null;
 if(resolveIf(CUR,t[i]))return {tokens:1,value:resolveIf(CUR,t[i])!};
 if(i+1<t.length&&/^[a-z-]+$/i.test(t[i])&&resolveIf(CUR,t[i]+t[i+1]))return {tokens:2,value:resolveIf(CUR,t[i]+t[i+1])!};return null;}};
const ifxArg:Arg={name:'WORD',help:'Interface (physical, subinterface Gi0/0/0.10 or VlanN)',match:(t,i)=>{if(!CUR)return null;
 const v=t[i].match(/^vlan(\d+)$/i);if(v&&Number(v[1])>=1&&Number(v[1])<=4094)return {tokens:1,value:'Vlan'+v[1]};
 const lo=t[i].match(/^(?:lo|loopback)(\d+)$/i);if(lo)return {tokens:1,value:'Loopback'+lo[1]};
 const po=t[i].match(/^(?:po|port-channel)(\d+)$/i);if(po)return {tokens:1,value:'Port-channel'+po[1]};
 const tu=t[i].match(/^(?:tu|tun|tunn|tunne|tunnel)(\d+)$/i);if(tu)return {tokens:1,value:'Tunnel'+tu[1]};
 const di=t[i].match(/^(?:di|dialer)(\d+)$/i);if(di)return {tokens:1,value:'Dialer'+di[1]};
 if(/^(po|port|port-|port-c\w*)$/i.test(t[i])&&/^\d+$/.test(t[i+1]??''))return {tokens:2,value:'Port-channel'+t[i+1]};
 if(/^(lo|loo|loop|loopb|loopba|loopbac|loopback)$/i.test(t[i])&&/^\d+$/.test(t[i+1]??''))return {tokens:2,value:'Loopback'+t[i+1]};
 if(/^(vl|vla|vlan)$/i.test(t[i])&&/^\d+$/.test(t[i+1]??'')&&Number(t[i+1])>=1&&Number(t[i+1])<=4094)return {tokens:2,value:'Vlan'+t[i+1]};
 const sm=t[i].match(/^(.*)\.(\d+)$/);if(sm&&resolveIf(CUR,sm[1]))return {tokens:1,value:resolveIf(CUR,sm[1])+'.'+sm[2]};
 return ifArg.match(t,i,'',[]);}};
const rangeArg:Arg={name:'WORD',help:'Interface range (e.g. Gi1/0/1 - 4, Gi1/0/6)',match:(t,i,raw,starts)=>{if(!CUR||i>=t.length)return null;const rest=raw.slice(starts[i]);const r=resolveRange(CUR,rest);return r.ports?{tokens:t.length-i,value:r.ports.join(',')}:null;}};
const A={...ARGS,'<IF>':ifArg,'<IFX>':ifxArg,'<IFR>':rangeArg};

const caret=(prompt:string,pos:number,msg='% Invalid input detected at \'^\' marker.')=>`${' '.repeat(prompt.length+1+pos)}^\n${msg}`;

// ------------------------------------------------------------------ helpers
const ok=(output=''):R=>({output});
function edit(c:Ctx,fn:(n:NetExt)=>string|void,extra:Partial<Device>={}):R{const n=cloneNet(c.d);const msg=fn(n);n.saved=false;return {board:patchDevice(c.b,c.d.id,{net:n,...extra}),output:msg||''};}
const ifc=(n:NetExt,p:string)=>{n.ifaces??={};return n.ifaces[p]??={};};
const targets=(c:Ctx)=>c.s.mode==='if-range'?c.s.ports??[]:c.s.mode==='po'?members(c.d,Number(c.s.port)):(c.s.mode==='if'||c.s.mode==='subif')&&c.s.port?[c.s.port]:[];
const members=(d:Device,id:number)=>ports(d).filter(p=>(extOf(d).ifaces?.[p] as {channelGroup?:{id:number;mode:string}}|undefined)?.channelGroup?.id===id);
const isSw=(d:Device)=>d.kind==='switch';
const goto=(c:Ctx,mode:CliMode,extra:Partial<CliSession>={}):R=>({session:{mode,port:'',history:c.s.history,...extra}});
const needSwitchport=(c:Ctx,p:string)=>!isSw(c.d)||extOf(c.d).ifaces?.[p]?.routed;
function setProfiles(c:Ctx,fn:(cur:PortProfile,p:string)=>PortProfile|string):R{
 const pp={...(c.d.portProfiles??{})};
 for(const p of targets(c)){if(needSwitchport(c,p))return ok(isSw(c.d)?'% Command rejected: interface is not a switchport. Use "switchport" first.':caretFor(c,0));const r=fn(portProfile(c.d,p),p);if(typeof r==='string')return ok(r);pp[p]=r;}
 const n=cloneNet(c.d);n.saved=false;return {board:patchDevice(c.b,c.d.id,{portProfiles:pp,net:n})};
}
const caretFor=(c:Ctx,pos:number)=>caret(prompt(c.d,c.s),pos);
/** create VLAN v in the database (net.vlans) and clear a previous `no vlan v` (net.vlansRemoved); true when it did not exist */
const ensureVlan=(n:NetExt,v:number)=>{const x=n as NetExt&{vlansRemoved?:number[]};if(x.vlansRemoved){x.vlansRemoved=x.vlansRemoved.filter(y=>y!==v);if(!x.vlansRemoved.length)delete x.vlansRemoved;}if(v===1||(v>=1002&&v<=1005))return false;n.vlans??={};if(!n.vlans[String(v)]){n.vlans[String(v)]=`VLAN${String(v).padStart(4,'0')}`;return true;}return false;};
const needFeature=(c:Ctx,feat:string,pos=0)=>c.f==='nxos'&&!(extOf(c.d).features??[]).includes(feat)?caret(prompt(c.d,c.s),pos,'% Invalid command at \'^\' marker.'):'';
/* IOS holds `ip dhcp excluded-address` globally; Apply and the planners store a pool's own exclusions on the pool ('x.1-x.20'). The
   running-config prints those as global lines, and the first typed exclusion edit folds them into the global list, so the edit
   (which rebuilds every pool's list from the global one) keeps them (B6-1); so does every pool sub-mode edit (checker round 1). Folding is
   done before each edit, not inside syncExcluded: after a `no ip dhcp excluded-address` the pools still hold the run being removed */
function poolOwnExcl(n:NetExt):{lo:string;hi:string}[]{const g=exclRuns(n.dhcpExcluded);const out:[number,number][]=[];
 for(const [a0,z] of exclRuns((n.dhcpPools??[]).flatMap(p=>p.excluded??[]))){let a=a0;for(const [x,y] of g){if(y<a||x>z)continue;if(x>a)out.push([a,x-1]);a=Math.max(a,y+1);}if(a<=z)out.push([a,z]);}
 return out.map(([a,z])=>({lo:n2ip(a),hi:n2ip(z)}));}
function foldExcluded(n:NetExt){const own=poolOwnExcl(n);if(own.length)n.dhcpExcluded=[...(n.dhcpExcluded??[]),...own.map(r=>r.lo===r.hi?r.lo:`${r.lo}-${r.hi}`)];}
function syncExcluded(n:NetExt){
 for(const pool of n.dhcpPools??[]){const ex:string[]=[];for(const e of n.dhcpExcluded??[]){const [a,z]=e.split('-');for(let x=ip2n(a);x<=ip2n(z??a)&&ex.length<512;x++){const ip=n2ip(x);if(pool.network&&pool.mask&&inSubnet(ip,pool.network,pool.mask))ex.push(ip);}}pool.excluded=ex.length?ex:undefined;}
}

export function prompt(d:Device,s:CliSession):string{
 const h=flavorOf(d)==='nxos'&&!d.name?'switch':hostLabel(d);
 const sub:Record<CliMode,string>={user:'>',exec:'#',config:'(config)#',if:'(config-if)#','if-range':'(config-if-range)#',subif:'(config-subif)#',svi:'(config-if)#',loop:'(config-if)#',po:'(config-if)#',bgp:'(config-router)#',bgpnbr:'(config-router-neighbor)#',mlag:'(config-mlag)#',isakmp:'(config-isakmp)#',x:'(config)#',mgmt:'(config-if)#',vrfctx:'(config-vrf)#',classmap:'(config-cmap)#',policymap:'(config-pmap)#',pmclass:'(config-pmap-c)#',copp:'(config-cp)#',tset:'(cfg-crypto-trans)#',ipsecprof:'(ipsec-profile)#',cmap:'(config-crypto-map)#',tunnel:'(config-if)#',vxlan:'(config-if-Vx1)#',macvrf:'(config-macvrf)#',hsrp:'(config-if-hsrp)#',acl:s.aclKind==='extended'?'(config-ext-nacl)#':'(config-std-nacl)#',vlan:'(config-vlan)#',router:'(config-router)#',dhcp:'(dhcp-config)#',line:'(config-line)#'};
 if(flavorOf(d)==='eos'&&s.mode==='if')return `${h}(config-if-${cliName(d,s.port).replace('Ethernet','Et')})#`;
 if(s.mode==='x')return h+((String(s.cobj??'').startsWith('wlan:')?'(config-wlan)#':String(s.cobj??'').startsWith('vpc:')?'(config-vpc-domain)#':String(s.cobj??'').startsWith('radgrp:')?'(config-sg-radius)#':String(s.cobj??'').startsWith('eosmc:')?(String(s.cobj).endsWith('ipv4')?'(config-router-multicast-ipv4)#':'(config-router-multicast)#'):String(s.cobj??'').startsWith('eospim:')?(String(s.cobj).endsWith('ipv4')?'(config-router-pim-sparse-ipv4)#':'(config-router-pim-sparse)#'):undefined)??isisBfdPrompt(s.cobj)??deepVrfPrompt(s.cobj)??pbrPrompt(s.cobj)??l2Prompt(s.cobj)??xPrompt(s.cobj));
 if(s.mode==='mgmt')return `${h}(config-if${flavorOf(d)==='eos'?'-Ma1':''})#`;
 if(s.mode==='vrfctx'&&s.cobj==='svl')return `${h}(config-stackwise-virtual)#`;
 if(flavorOf(d)==='eos'&&s.mode==='bgp')return `${h}(config-router-bgp${s.af?'-af':''})#`;
 if(flavorOf(d)==='eos'&&s.mode==='macvrf')return `${h}(config-macvrf-${s.macvrf})#`;
 if(flavorOf(d)==='eos'&&s.mode==='po')return `${h}(config-if-Po${s.port})#`;
 return h+sub[s.mode];
}

// ------------------------------------------------------------------ running-config
export function runningConfig(d:Device):string{
 {const f=flavorOf(d);if(f==='nvue')return nvueRunning(d);if(f==='ftd')return ftdRunning(d);if(f==='fortios')return fortiosConfig(d);if(f==='panos')return panosConfig(d);if(f==='aruba')return arubaRunning(d);}
 const n=extOf(d),f=flavorOf(d),L:string[]=[];
 const intro=f==='nxos'?['!Command: show running-config',`!Running configuration last done at: ${new Date().toUTCString()}`,'',`version ${nxVer(d)} Bios:version ${nxBios(d)}`,`hostname ${hostLabel(d)}`,...(n.features??[]).map(x=>`feature ${x}`),'']:f==='eos'?['! Command: show running-config',`! device: ${hostLabel(d)} (${deviceModelLabel(d)}, EOS-4.31.2F)`,'!',`hostname ${hostLabel(d)}`,'!']:['Building configuration...','','Current configuration : ####','!','version 17.9','service timestamps debug datetime msec','service timestamps log datetime msec',n.servicePwEnc?'service password-encryption':'no service password-encryption','!',`hostname ${hostLabel(d)}`,'!'];
 L.push(...intro);
 if(n.enableSecret)L.push(`enable secret 9 ${(n as {enableSecretType?:string}).enableSecretType?n.enableSecret:secret9(n.enableSecret)}`);
 if(n.enablePassword)L.push(`enable password ${n.servicePwEnc?'7 '+type7Encode(n.enablePassword):n.enablePassword}`);
 if(f==='ios'&&!(extOf(d) as NetExt&{aaa?:{newModel?:boolean}}).aaa?.newModel)L.push('!','no aaa new-model');
 if(n.ipRouting&&isSw(d)&&f!=='nxos')L.push('ip routing');
 if(n.defaultGateway&&f==='ios')L.push(`ip default-gateway ${n.defaultGateway}`);
 const enc=(x:string)=>n.servicePwEnc?`7 ${type7Encode(x)}`:x;
 if(n.noDomainLookup)L.push('no ip domain lookup');if(n.domain)L.push(f==='eos'?`dns domain ${n.domain}`:`ip domain name ${n.domain}`); /* AUDIT-2 A199: EOS `dns domain` */
 {const sv=n.services??{};for(const r of sv.dns?.records??[])if(r.type==='A')L.push(`ip host ${r.name} ${r.value}`);if(n.nameServers?.length)L.push(`ip name-server ${n.nameServers.join(' ')}`);if(sv.dns?.enabled)L.push('ip dns server');}
 for(const u of n.users??[]){const pwType=(u as {type?:string}).type==='password';L.push(`username ${u.name} privilege ${u.privilege}${pwType?` password ${enc(u.secret??'')}`:` secret 9 ${(u as {secretType?:string}).secretType?u.secret:secret9(u.secret??'')}`}`);}
 for(const e of n.dhcpExcluded??[])L.push(`ip dhcp excluded-address ${e.replace('-',' ')}`);for(const r of poolOwnExcl(n))L.push(`ip dhcp excluded-address ${r.lo}${r.lo===r.hi?'':` ${r.hi}`}`);
 for(const p of n.dhcpPools??[]){L.push('!',`ip dhcp pool ${p.name}`);if(p.network)L.push(` network ${p.network} ${p.mask}`);if(p.gateway)L.push(` default-router ${p.gateway}`);if(p.dns)L.push(` dns-server ${p.dns}`);const lm=(p as {leaseMin?:number}).leaseMin;if(lm!==undefined&&lm!==1440)L.push(lm>=36500*1440?' lease infinite':` lease ${Math.floor(lm/1440)} ${Math.floor(lm%1440/60)} ${lm%60}`);}
 L.push('!');
 if(f==='nxos')for(const [p,bo] of Object.entries((n as NetExt&{breakout?:Record<string,{legs:number;speed:string}>}).breakout??{})){const nm=cliName(d,p).match(/^Ethernet(\d+)\/(\d+)/);if(nm)L.push(`interface breakout module ${nm[1]} port ${nm[2]} map ${bo.speed}-${bo.legs}x`);}
 if(isSw(d)){L.push(`spanning-tree mode ${stpModeName(d)}`, /* net/stpMode: the engine's rule; EOS prints mstp (its default) or rapid-pvst, never pvst */'spanning-tree extend system-id');const vk=f==='eos'?'vlan-id':'vlan'; /* AUDIT-2 A201: EOS spells it `spanning-tree vlan-id` */for(const v of ((n.stp??{}) as {disabledVlans?:number[]}).disabledVlans??[])L.push(`no spanning-tree ${vk} ${v}`);/* one line per priority with the VLANs compressed, as IOS / NX-OS / EOS print it (`spanning-tree vlan 1-3967 priority 24576`, not 3,967 lines) */
   {const by=new Map<number,number[]>();for(const [v,p] of Object.entries(n.stpVlan??{})){const k=Number(p);by.set(k,[...(by.get(k)??[]),Number(v)]);}
    for(const [p,vs] of [...by].sort((a,b)=>Math.min(...a[1])-Math.min(...b[1])))L.push(`spanning-tree ${vk} ${S.compressVlans(vs)} priority ${p}`);}L.push('!');
  for(const [v,nm] of Object.entries(S.vlanDb(d)).sort((a,b)=>Number(a[0])-Number(b[0]))){if(v==='1')continue;L.push(`vlan ${v}`,...(nm===`VLAN${v.padStart(4,'0')}`?[]:[` name ${nm}`]),'!');}}
 for(const p of lanePorts(d).filter(x=>!/^Sk\d/.test(x)&&x!=='Mgmt0')){ // Mgmt0 is rendered by mgmtInject (management VRF)
  const c=n.ifaces?.[p]??{},pf=d.portProfiles?.[p];
  L.push(`interface ${f==='ios'?longIf(d,p):cliName(d,p)}`);
  if(c.description)L.push(` description ${c.description}`);
  {const bo=(n as BoX).breakout?.[p.split('/')[0]];if(bo&&f==='eos'&&p.includes('/')&&Number(p.split('/').pop())<=bo.legs)L.push(` ${eosSpeedLine(d,p.split('/')[0],bo)}`);} /* each leg's EOS speed line (Meta fleet configs: `speed forced 25gfull` on Et16/1-4, `speed 100g-1` on an 8×100G OSFP): what was typed, so running-config types back to the same breakout */
  if(isSw(d)&&!c.routed){
   if(f==='nxos')L.push(' switchport');
   const dtp=(c as {dtp?:string}).dtp;if(dtp){const av=(c as {dtpAccessVlan?:number}).dtpAccessVlan;if(av&&av!==1)L.push(` switchport access vlan ${av}`);L.push(` switchport mode dynamic ${dtp}`);}
   else if(pf?.mode==='access'){if(pf.vlan!==1)L.push(` switchport access vlan ${pf.vlan}`);L.push(' switchport mode access');if(c.voiceVlan)L.push(` switchport voice vlan ${c.voiceVlan}`);}
   if(!dtp&&pf?.mode==='trunk'){if(c.nativeVlan&&c.nativeVlan!==1)L.push(` switchport trunk native vlan ${c.nativeVlan}`);L.push(` switchport trunk allowed vlan ${S.compressVlans(pf.allowed)}`,' switchport mode trunk');}
  }else if(isSw(d))L.push(' no switchport');
  if(c.ip)L.push(f==='nxos'||f==='eos'?` ip address ${c.ip}/${mask2len(c.mask!)}`:` ip address ${c.ip} ${c.mask}`);else if(!isSw(d)||c.routed)L.push(' no ip address');
  for(const h of n.helpers?.[p]??[])L.push(f==='nxos'?`  ip dhcp relay address ${h}`:` ip helper-address ${h}`);
  if(c.nat)L.push(` ip nat ${c.nat}`);if((c as {natNvi?:boolean}).natNvi)L.push(' ip nat enable');if(c.aclIn)L.push(` ip access-group ${c.aclIn} in`);if(c.aclOut)L.push(` ip access-group ${c.aclOut} out`);
  if(c.channelGroup)L.push(` channel-group ${c.channelGroup.id} mode ${c.channelGroup.mode}`);if((c as {lacpRate?:string}).lacpRate==='fast')L.push(' lacp rate fast');
  if(c.ospfCost)L.push(` ip ospf cost ${c.ospfCost}`);
  L.push(...fhrpLines(f,c.standby));
  {const x=c as IfExt;const rawOa=x.ospfArea as number|{pid?:number;area:number}|undefined;if(f==='nxos'&&rawOa!==undefined){const ar=typeof rawOa==='number'?rawOa:rawOa.area,pid=(typeof rawOa==='object'&&rawOa.pid)||x.ospfPid||n.ospf?.pid||1;L.push(` ip router ospf ${pid} area ${[24,16,8,0].map(sh=>Math.floor(ar/2**sh)%256).join('.')}`);}}
  if(c.speed&&c.speed!=='auto')L.push(` speed ${c.speed}`);{const fx=(c as {fec?:string}).fec;if(fx&&fx!=='auto')L.push(f==='eos'?(fx==='off'?'   no error-correction encoding':`   error-correction encoding ${fx==='fc'?'fire-code':'reed-solomon'}`):f==='nxos'?`  fec ${fx==='fc'?'fc-fec':fx==='rs544'?'kp-fec':fx==='rs'?'rs-fec':'off'}`:` fec ${fx==='fc'?'cl74':fx==='rs544'?'cl119':fx==='rs'?'cl91':'off'}`);}if(c.duplex&&c.duplex!=='auto')L.push(` duplex ${c.duplex}`);
  L.push(...physLines(f,c as IfExt&typeof c));
  {const x=c.portSecurity;if(x){L.push(' switchport port-security');if(x.max!==1)L.push(` switchport port-security maximum ${x.max}`);if(x.violation!=='shutdown')L.push(` switchport port-security violation ${x.violation}`);if(x.sticky)L.push(' switchport port-security mac-address sticky');for(const m of x.macs??[])L.push(x.sticky?` switchport port-security mac-address sticky ${fmtMac(m,'cisco')}`:` switchport port-security mac-address ${fmtMac(m,'cisco')}`);}}
  if(c.portfast)L.push(f==='nxos'?'  spanning-tree port type edge':' spanning-tree portfast');if(c.bpduguard)L.push(' spanning-tree bpduguard enable');
  if(portMedium(d,p)==='fiber'&&d.optics?.[p]&&!/^DAC/.test(String(portOptic(d,p))))/* a direct-attach cable is not a module setting: no line for it, and none the CLI would refuse */L.push(` transceiver ${String(portOptic(d,p)).toLowerCase()}`);
  if(d.disabled.includes(p))L.push(' shutdown');else if(f==='nxos')L.push(' no shutdown');
  L.push('!');
  for(const [k,s] of Object.entries(c.sub??{}))L.push(`interface ${f==='ios'?longIf(d,p):cliName(d,p)}.${k}`,` encapsulation dot1Q ${s.vlan}`,...(s.ip?[` ip address ${s.ip} ${s.mask}`]:[]),...((s as IfExt).nat?[` ip nat ${(s as IfExt).nat}`]:[]),...((s as IfExt).aclIn?[` ip access-group ${(s as IfExt).aclIn} in`]:[]),...((s as IfExt).aclOut?[` ip access-group ${(s as IfExt).aclOut} out`]:[]),'!');
 }
 const nxOaLine=(rawOa:unknown,pid0?:number)=>{if(rawOa===undefined||rawOa===null)return undefined;const ar=typeof rawOa==='number'?rawOa:(rawOa as {area:number}).area,pid=(typeof rawOa==='object'&&(rawOa as {pid?:number}).pid)||pid0||n.ospf?.pid||1;return ` ip router ospf ${pid} area ${[24,16,8,0].map(sh=>Math.floor(ar/2**sh)%256).join('.')}`;};
 for(const [k,l] of Object.entries(n.loopbacks??{}).sort((a,b)=>Number(a[0])-Number(b[0]))){L.push(`interface ${f==='nxos'?'loopback':'Loopback'}${k}`);if(l.description)L.push(` description ${l.description}`);L.push(l.ip?(f==='ios'?` ip address ${l.ip} ${l.mask}`:` ip address ${l.ip}/${mask2len(l.mask)}`):' no ip address');if(f==='nxos'){const ol=nxOaLine((l as {ospfArea?:unknown}).ospfArea);if(ol)L.push(ol);}if(l.shutdown)L.push(' shutdown');L.push('!');}
 if(isSw(d)){const svis={...(n.svis??{})};if(f==='ios'&&!svis['1'])svis['1']={shutdown:true};
  for(const [v,s] of Object.entries(svis).sort((a,b)=>Number(a[0])-Number(b[0]))){L.push(`interface ${f==='nxos'?'vlan':'Vlan'}${v}`);if(s.description)L.push(` description ${s.description}`);L.push(s.ip?(f==='ios'?` ip address ${s.ip} ${s.mask}`:` ip address ${s.ip}/${mask2len(s.mask!)}`):' no ip address');for(const h of n.helpers?.['Vlan'+v]??[])L.push(f==='nxos'?`  ip dhcp relay address ${h}`:` ip helper-address ${h}`);{const sx=s as {nat?:string;aclIn?:string;aclOut?:string};if(sx.nat)L.push(` ip nat ${sx.nat}`);if(sx.aclIn)L.push(` ip access-group ${sx.aclIn} in`);if(sx.aclOut)L.push(` ip access-group ${sx.aclOut} out`);}L.push(...fhrpLines(f,s.standby));if(f==='nxos'){const ol=nxOaLine((s as {ospfArea?:unknown}).ospfArea);if(ol)L.push(ol);}if(s.shutdown)L.push(' shutdown');else if(f==='nxos')L.push(' no shutdown');L.push('!');}}
 if(n.ospf){L.push(`router ospf ${n.ospf.pid}`);if(n.ospf.routerId)L.push(` router-id ${n.ospf.routerId}`);{const nm=(p:string)=>ports(d).includes(p.split('.')[0])?(f==='ios'?longIf(d,p.split('.')[0]):cliName(d,p.split('.')[0]))+(p.includes('.')?'.'+p.split('.')[1]:''):p;const P=n.ospf.passive??[];if(P.includes('default'))L.push(' passive-interface default');for(const p of P.filter(x=>x!=='default'))L.push(p.startsWith('!')?` no passive-interface ${nm(p.slice(1))}`:` passive-interface ${nm(p)}`);}const perIf=new Set(f==='nxos'?[...ports(d).map(p=>(n.ifaces?.[p] as IfExt|undefined)?.ospfArea!==undefined?n.ifaces?.[p]?.ip:undefined),...Object.values(n.loopbacks??{}).map(l=>(l as {ospfArea?:unknown}).ospfArea!==undefined?l.ip:undefined),...Object.values(n.svis??{}).map(s=>(s as {ospfArea?:unknown}).ospfArea!==undefined?s.ip:undefined)].filter(Boolean):[]);for(const x of n.ospf.networks)if(!(perIf.has(x.net)&&x.wildcard==='0.0.0.0'))L.push(` network ${x.net} ${x.wildcard} area ${x.area}`);if(n.ospf.defaultOriginate)L.push(` default-information originate${n.ospf.defaultOriginate==='always'?' always':''}`);L.push('!');}
 if(n.bgp){const bg=n.bgp;L.push(`router bgp ${bg.asn}`);if(bg.routerId)L.push(f==='nxos'?`  router-id ${bg.routerId}`:f==='eos'?`   router-id ${bg.routerId}`:` bgp router-id ${bg.routerId}`);if(f==='nxos'){for(const x of bg.neighbors)L.push(`  neighbor ${x.ip}`,`    remote-as ${x.remoteAs}`,'    address-family ipv4 unicast');if(bg.networks.length){L.push('  address-family ipv4 unicast');for(const x of bg.networks)L.push(`    network ${x.prefix}/${mask2len(x.mask)}`);}}else{for(const x of bg.neighbors)L.push(` neighbor ${x.ip} remote-as ${x.remoteAs}`);for(const x of bg.networks)L.push(f==='eos'?` network ${x.prefix}/${mask2len(x.mask)}`:` network ${x.prefix} mask ${x.mask}`);}L.push('!');}
 {const nx=n as NetExt&{lldpRun?:boolean;cdpRun?:boolean};if(nx.lldpRun&&f==='ios')L.push('lldp run');if(nx.lldpRun===false&&f!=='ios')L.push('no lldp run');if(nx.cdpRun===false&&f==='ios')L.push('no cdp run');if((nx as {systemMtu?:number}).systemMtu&&f==='ios')L.push(`system mtu ${(nx as {systemMtu?:number}).systemMtu}`);}
 if(f==='ios')L.push('ip forward-protocol nd');
 {const nx=n as NetExt&{natPools?:{name:string;start:string;end:string;mask:string}[];natDynamic?:{acl:string;pool:string;overload?:boolean}[]};
  for(const pl of nx.natPools??[])L.push(`ip nat pool ${pl.name} ${pl.start} ${pl.end} netmask ${pl.mask}`);
  for(const dy of nx.natDynamic??[])L.push(`ip nat inside source list ${dy.acl} pool ${dy.pool}${dy.overload?' overload':''}`);
  const ov=n.nat?.overload;if(ov){const oi=resolveIf(d,ov.iface);L.push(`ip nat inside source list ${ov.acl} interface ${oi?(f==='ios'?longIf(d,oi):cliName(d,oi)):ov.iface} overload`);}
  for(const r of (n as NetExt&{natRules?:NatRule[]}).natRules??[]){const ifn=r.iface?(ports(d).includes(r.iface)?(f==='ios'?longIf(d,r.iface):cliName(d,r.iface)):r.iface):'';L.push(`ip nat inside source ${r.routeMap?`route-map ${r.routeMap}`:`list ${r.acl}`} ${r.iface?`interface ${ifn}`:`pool ${r.pool}`}${r.overload?' overload':''}`);}
  for(const st of n.nat?.static??[])L.push(`ip nat inside source static ${st.inside} ${st.outside}`);
  for(const fw of n.nat?.forwards??[]){const oi=fw.outside&&!isIp(fw.outside)?fw.outside:undefined;for(const pr of fw.proto==='both'?['tcp','udp']:[fw.proto])L.push(`ip nat inside source static ${pr} ${fw.inside} ${fw.insidePort??fw.outsidePort} ${oi?`interface ${f==='ios'?longIf(d,oi):cliName(d,oi)}`:fw.outside??''} ${fw.outsidePort}`.replace('  ',' '));}}
 for(const r of (n.routes??[]).filter(x=>!(x as {vrf?:string}).vrf))L.push(f==='ios'?`ip route ${r.prefix} ${r.mask} ${(r as {viaIf?:string}).viaIf??(r.iface&&(!r.nextHop||r.nextHop==='0.0.0.0')?r.iface:'')}${(r as {viaIf?:string}).viaIf||(r.iface&&(!r.nextHop||r.nextHop==='0.0.0.0'))?(r.nextHop&&r.nextHop!=='0.0.0.0'?' '+r.nextHop:''):r.nextHop}${r.ad&&r.ad!==1?' '+r.ad:''}${(r as {track?:number}).track?' track '+(r as {track?:number}).track:''}`:`ip route ${r.prefix}/${mask2len(r.mask)} ${r.nextHop}${r.ad&&r.ad!==1?' '+r.ad:''}`); /* EOS / NX-OS: floating static keeps its distance */
 L.push(...aclLines(n,f));
 L.push('!');
 {const sv=n.services??{};if(sv.http?.enabled)L.push('ip http server');if(sv.http?.https)L.push('ip http secure-server');if(sv.ssh?.version&&f!=='eos')L.push(`ip ssh version ${sv.ssh.version}`); /* A198: never on EOS */
  if(f==='nxos'){const vr=(sv.syslog as {vrfs?:Record<string,string>}|undefined)?.vrfs??{};for(const h of sv.syslog?.hosts??[])L.push(`logging server ${h}${sv.syslog?.level!==undefined?` ${sv.syslog.level}`:''}${vr[h]?` use-vrf ${vr[h]}`:''}`);} /* A211: NX-OS prints `logging server` */
  else for(const h of sv.syslog?.hosts??[])L.push(`logging host ${h}`);if(f!=='nxos'&&sv.syslog?.level!==undefined)L.push(`logging trap ${['emergencies','alerts','critical','errors','warnings','notifications','informational','debugging'][sv.syslog.level]??sv.syslog.level}`);
  for(const c2 of sv.snmp?.communities??[])L.push(`snmp-server community ${c2.name} ${c2.mode.toUpperCase()}`);if(sv.snmp?.location)L.push(`snmp-server location ${sv.snmp.location}`);if(sv.snmp?.contact)L.push(`snmp-server contact ${sv.snmp.contact}`);
  if(sv.ntp?.master)L.push(`ntp master${(sv.ntp.stratum??8)!==8?' '+sv.ntp.stratum:''}`);for(const x of sv.ntp?.servers??[])L.push(`ntp server ${x}`);
  if(n.clock?.timezone){const hi=L.findIndex(l=>l.startsWith('hostname'));L.splice(hi+1,0,'!',`clock timezone ${n.clock.timezone} ${n.clock.offsetH??0} 0`);}}
 {const lb=(n as NetExt&{loginBlock?:string}).loginBlock;if(lb)L.push(`login block-for ${lb}`);}
 if(n.bannerExec)L.push(`banner exec ^C${n.bannerExec}^C`);if(n.bannerLogin)L.push(`banner login ^C${n.bannerLogin}^C`);
 if(n.banner)L.push(`banner motd ^C${n.banner}^C`,'!');
 if(f==='ios'){const con=n.lines?.con,vty=n.lines?.vty;const v2=n.vty;const tin=v2?(v2.transport.length===0?'none':v2.transport.length===2?'ssh telnet':v2.transport[0]):vty?.transport;const vtyBlock=()=>[...(v2?.acl?[` access-class ${v2.acl} in`]:[]),...(vty?.password?[` password ${enc(vty.password)}`]:[]),v2?.login==='local'?' login local':v2?.login==='none'||vty?.login===false?' no login':' login',...(tin?[` transport input ${tin}`]:[])];const lcx=(n.lines?.con??{}) as {sync?:boolean;timeout?:string};L.push('line con 0',...(lcx.timeout?[` exec-timeout ${lcx.timeout}`]:[]),...(con?.password?[` password ${enc(con.password)}`]:[]),...(lcx.sync?[' logging synchronous']:[]),...(con?.login?[' login']:[]),' stopbits 1','line vty 0 4',...vtyBlock(),'line vty 5 15',...vtyBlock(),'!');}
 if(n.mgmtAcl){if(f==='nxos')L.push('line vty',`  access-class ${n.mgmtAcl} in`,'!');else if(f==='eos')L.push('management ssh',`   ip access-group ${n.mgmtAcl} in`,'!');} /* the management-login ACL in each OS's own block and indent */
 L.push('end');
 if(f==='eos'||f==='ios'||f==='nxos'){eosInject(d,L);xInject(d,L);cryptoInject(d,L);mgmtInject(d,L);phys2Inject(d,L);coppInject(d,L);v34Inject(V34A,d,L);l2Inject(L2A,d,L);pbrInject(L2A,d,L);deepBgpInject(DA,d,L,f);deepVrfInject(DA,d,L,f);deepNacMcInject(DA,d,L,f);isisBfdInject(DA,d,L);
  if(f==='ios'&&/^c9800/i.test(String(d.modelKey??''))){const wls=Object.values((n as {wlcWlans?:Record<string,{id:number;profile:string;ssid:string;vlan:number;security:'open'|'wpa2'|'wpa3';psk?:string;enabled:boolean}>}).wlcWlans??{}).sort((a,b)=>a.id-b.id);if(wls.length){const endAt=L.lastIndexOf('end');const blk=wls.flatMap(w=>[`wlan ${w.profile} ${w.id} ${w.ssid}`,` client vlan ${w.vlan}`,...(w.security==='open'?[' no security wpa']:w.security==='wpa3'?[' security wpa wpa3',...(w.psk?[` security wpa psk set-key ascii 0 ${w.psk}`]:[])]:[' security wpa wpa2',...(w.psk?[` security wpa psk set-key ascii 0 ${w.psk}`]:[])]),w.enabled?' no shutdown':' shutdown','!']);L.splice(endAt<0?L.length:endAt,0,...blk);}}
  if(f==='nxos'){const vp=(n as {nxVpc?:{domain:number;keepaliveDst?:string;keepaliveSrc?:string;rolePrio?:number;sysPrio?:number;peerLink?:string;members?:Record<string,number>}}).nxVpc;if(vp){const ifAt=L.findIndex(l=>/^interface /.test(l));const vblk=[`vpc domain ${vp.domain}`,...(vp.rolePrio!==undefined?[`  role priority ${vp.rolePrio}`]:[]),...(vp.sysPrio!==undefined?[`  system-priority ${vp.sysPrio}`]:[]),...(vp.keepaliveDst&&vp.keepaliveSrc?[`  peer-keepalive destination ${vp.keepaliveDst} source ${vp.keepaliveSrc}`]:[]),'!'];L.splice(ifAt<0?L.length-1:ifAt,0,...vblk);const normPo=(k:string)=>k.replace(/^Po(\d+)$/i,'port-channel$1');if(vp.peerLink){const j=L.findIndex(x=>x.toLowerCase()===`interface ${normPo(vp.peerLink!).toLowerCase()}`);if(j>=0)L.splice(j+1,0,'  vpc peer-link');}for(const [ifk,vid] of Object.entries(vp.members??{})){const j=L.findIndex(x=>x.toLowerCase()===`interface ${normPo(ifk).toLowerCase()}`);if(j>=0)L.splice(j+1,0,`  vpc ${vid}`);}}nxosSyntax(L);nxFeatureLines(L);}
  {const v=svlCfgOf(d);if(v){const i=L.findIndex(l=>/^interface /.test(l));L.splice(i<0?L.length-1:i,0,'stackwise-virtual',` domain ${v.domain}`,...(v.pagp?[' dual-active detection pagp',...v.pagp.trust.map(g=>` dual-active detection pagp trust channel-group ${g}`)]:[]),...(v.recoveryReloadDisable?[' dual-active recovery-reload-disable']:[]),...(v.recoveryExclude??[]).map(p=>` dual-active exclude interface ${longIf(d,p)}`),'!');
  for(const p of v.links){const j=L.findIndex(x=>x===`interface ${longIf(d,p)}`);if(j>=0)L.splice(j+1,0,' stackwise-virtual link 1');}for(const p of v.dad??[]){const j=L.findIndex(x=>x===`interface ${longIf(d,p)}`);if(j>=0)L.splice(j+1,0,' stackwise-virtual dual-active-detection');}
  if(v.priority||v.switchNumber){/* switch number/priority live in rommon variables, not running-config (show switch) */}}}}
 const text=L.join('\n');return text.replace('####',`${text.length} bytes`);
}

// ------------------------------------------------------------------ grammars
type G=Grammar<Ctx>;
const g=()=>new Grammar<Ctx>(A,HELP);
function addShow(G:G,priv:boolean){
 const sh=(p:string,fn:(c:Ctx,a:string[])=>R|string)=>G.add('show '+p,(c,a)=>{const r=fn(c,a);return typeof r==='string'?ok(r):r;});
 if(priv){
  sh('running-config',c=>runningConfig(c.d));
  sh('running-config interface <IFX>',(c,a)=>{const all=runningConfig(c.d).split('\n');const [p,sub]=a[0].split('.');const nm=/^(Vlan|Loopback)/.test(a[0])?(c.f==='nxos'?a[0].toLowerCase():a[0]):(c.f==='ios'?longIf:cliName)(c.d,p)+(sub?'.'+sub:'');const i=all.indexOf(`interface ${nm}`);if(i<0)return c.f==='nxos'?'':'% Invalid input detected at \'^\' marker.';const j=all.indexOf('!',i);const body=all.slice(i,j);
   if(c.f==='nxos')return [`!Command: show running-config interface ${nm}`,`!Running configuration last done at: ${new Date().toUTCString()}`,'',`version ${nxVer(c.d)} Bios:version ${nxBios(c.d)}`,'',...body].join('\n');
   return ['Building configuration...','',`Current configuration : ${body.join('\n').length+1} bytes`,'!',...body,'end'].join('\n');});
  sh('startup-config',c=>{const t=extOf(c.d).startup;return t?`Using ${t.length} out of 33554432 bytes\n${t.replace(/^Building configuration\.\.\.\n\nCurrent configuration : \d+ bytes\n/,'')}`:'startup-config is not present';});
 }
 sh('ip interface brief',c=>S.showIpIntBrief(c.b,c.d,c.rt));
 sh('ip route',c=>S.showIpRoute(c.b,c.d,c.rt));
 sh('ip route vrf <WORD>',(c,a)=>{const mv=mgmtVrfOf(c);const m=mgmtOf(c.d);if(!mv||mv.toLowerCase()!==a[0].toLowerCase())return c.f==='nxos'?`% VRF ${a[0]} not found`:`% IP routing table ${a[0]} does not exist`;
  const L=[`Routing Table: ${mv}`,'Codes: L - local, C - connected, S - static','','Gateway of last resort is '+(m?.gateway?`${m.gateway} to network 0.0.0.0`:'not set'),''];if(m?.gateway)L.push(`S*    0.0.0.0/0 [1/0] via ${m.gateway}`);if(m?.ip&&m.mask){L.push(`C        ${netOf(m.ip,m.mask)}/${mask2len(m.mask)} is directly connected, ${cliName(c.d,'Mgmt0')}`,`L        ${m.ip}/32 is directly connected, ${cliName(c.d,'Mgmt0')}`);}return L.join('\n');});
 for(const [kw,codes] of [['static',['S','S*']],['connected',['C','L']],['ospf',['O']],['rip',['R','R*']],['eigrp',['D','D*','D EX']],['bgp',['B','B*']]] as const) /* `rip`/`eigrp`/`bgp`: full IOS/NX-OS/EOS routing table filters */sh(`ip route ${kw}`,c=>S.showIpRoute(c.b,c.d,c.rt,r=>(codes as readonly string[]).includes(r.code)));
 sh('ip route <A.B.C.D>',(c,a)=>S.routeDetail(c.b,c.d,c.rt,a[0]));
 sh('ip ospf interface brief',c=>{const rows=c.rt?safe(()=>ospfInterfaces(c.b,c.d.id)):undefined;if(!rows)return S.ospfIfBrief(c.b,c.d);const pid=extOf(c.d).ospf?.pid??1;return ['Interface    PID   Area            IP Address/Mask    Cost  State Nbrs F/C',...rows.map(r=>`${shortName(c,r.iface).padEnd(12)} ${String(pid).padEnd(5)} ${String(r.area).padEnd(15)} ${r.ipCidr.padEnd(18)} ${String(r.cost).padEnd(5)} ${r.state.padEnd(5)} ${r.neighbors.full}/${r.neighbors.total}`)].join('\n');});
 sh('ip ospf interface',c=>ospfIfDetail(c));sh('ip ospf interface <IFX>',(c,a)=>ospfIfDetail(c,a[0]));
 sh('ip ospf database',c=>{const o=extOf(c.d).ospf;if(!o)return '%OSPF: No router process is configured';const l=c.rt?safe(()=>ospfDb(c.b,c.d.id,Math.round(((c.rt as unknown as {clock?:()=>number}).clock?.()??0)/1000))):undefined;if(!l)return S.ospfDatabase(c.b,c.d,c.rt);const rid=l.find(x=>x.type==='router')?.advRouter??'0.0.0.0';const me=o.routerId??rid;const area=o.networks[0]?.area??0;
  const rl=l.filter(x=>x.type==='router'),nl=l.filter(x=>x.type==='network');
  return [`\n            OSPF Router with ID (${me}) (Process ID ${o.pid})`,'',`\t\tRouter Link States (Area ${area})`,'','Link ID         ADV Router      Age         Seq#       Checksum Link count',...rl.map(x=>`${x.linkId.padEnd(15)} ${x.advRouter.padEnd(15)} ${String(x.age).padEnd(11)} ${x.seq.padEnd(10)} 0x00${(hash(x.linkId)%0xffff).toString(16).toUpperCase().padStart(4,'0')} ${x.links??0}`),...(nl.length?['',`\t\tNet Link States (Area ${area})`,'','Link ID         ADV Router      Age         Seq#       Checksum',...nl.map(x=>`${x.linkId.padEnd(15)} ${x.advRouter.padEnd(15)} ${String(x.age).padEnd(11)} ${x.seq.padEnd(10)} 0x00${(hash(x.linkId+'n')%0xffff).toString(16).toUpperCase().padStart(4,'0')}`)]:[])].join('\n');});
 sh('spanning-tree root',c=>S.stpRoot(c.b,c.d,c.rt));sh('spanning-tree summary',c=>S.stpSummary(c.b,c.d));
 sh('etherchannel summary',()=>'Flags:  D - down        P - bundled in port-channel\n        I - stand-alone s - suspended\n        H - Hot-standby (LACP only)\n        R - Layer3      S - Layer2\n        U - in use      f - failed to allocate aggregator\n\n        M - not in use, minimum links not met\n        u - unsuitable for bundling\n        w - waiting to be aggregated\n        d - default port\n\n\nNumber of channel-groups in use: 0\nNumber of aggregators:           0\n\nGroup  Port-channel  Protocol    Ports\n------+-------------+-----------+-----------------------------------------------');
 sh('ip ospf neighbors',c=>ospfNb(c));
 sh('ip arp',c=>S.showArp(c.b,c.d,c.rt));sh('arp',c=>S.showArp(c.b,c.d,c.rt));
 sh('mac address-table',c=>S.showMac(c.b,c.d,c.rt));sh('mac address-table dynamic',c=>S.showMac(c.b,c.d,c.rt));sh('mac-address-table',c=>S.showMac(c.b,c.d,c.rt));
 sh('vlan',c=>S.showVlanBrief(c.b,c.d,c.rt));sh('vlan brief',c=>S.showVlanBrief(c.b,c.d,c.rt));
 sh('interfaces status',c=>isSw(c.d)?S.showIntStatus(c.b,c.d):caret(prompt(c.d,c.s),c.raw.toLowerCase().lastIndexOf(' st')+1));sh('interfaces trunk',c=>S.showTrunk(c.b,c.d,c.rt));if(priv)G.add('show interface trunk',c=>c.f!=='nxos'?ok(caretFor(c,c.raw.indexOf('trunk'))):ok(S.showTrunk(c.b,c.d,c.rt))); /* NX-OS keyword is singular */
 sh('interface <IF>',(c,a)=>showIf(c,a[0]));sh('interface <IF> transceiver details',(c,a)=>P.nxTransceiverDetails(c.b,c.d,nmOf(c),a[0]));sh('interface <IF> transceiver',(c,a)=>c.f==='nxos'?P.nxTransceiverDetails(c.b,c.d,nmOf(c),a[0]).split('\n').slice(0,11).join('\n'):P.iosTransceiver(c.b,c.d,nmOf(c),false,a[0]));sh('interface transceiver details',c=>P.nxTransceiverDetails(c.b,c.d,nmOf(c)));sh('interface transceiver',c=>P.nxTransceiverDetails(c.b,c.d,nmOf(c)));
 if(priv)sh('running-config ospf',c=>{const L=runningConfig(c.d).split('\n');const out:string[]=[`!Command: show running-config ospf`,'',`version ${nxVer(c.d)} Bios:version ${nxBios(c.d)}`,'feature ospf',''];let blk:string[]=[];let keep=false;for(const l of L){if(/^\S/.test(l)){if(keep&&blk.length)out.push(...blk);blk=[l];keep=/^router ospf/.test(l);if(/^interface /.test(l))keep=false;}else{blk.push(l);if(/ip router ospf/.test(l))keep=true;}}if(keep)out.push(...blk);return out.filter(l=>!/^ (switchport|no shutdown|description|ip address)/.test(l)||/ip router/.test(l)).join('\n');});
 sh('ip route ospf-1',c=>S.showIpRoute(c.b,c.d,c.rt,r=>r.code==='O'));sh('ip route ospf',c=>S.showIpRoute(c.b,c.d,c.rt,r=>r.code==='O'));
 sh('interface brief',c=>c.f==='nxos'?S.showIntBriefNx(c.b,c.d):S.showIntStatus(c.b,c.d));
 /* EOS `show interfaces [X] transceiver hardware`: what the EEPROM says and whether Arista qualifies the module (v42) */
 {const eosHw=(c:Ctx,only?:string)=>{if(c.f!=='eos')return caretFor(c,c.raw.indexOf('hardware'));const ps=orderedPorts(c.d).filter(p=>!only||p===only).map(p=>({p,so:seatedOptic(c.d,p)})).filter(x=>x.so);
  return ps.map(({p,so})=>[`Name: ${cliName(c.d,p).replace(/^Ethernet/,'Et')}`,`Media type: ${so!.module?.type??so!.descr.replace(/ \(.*\)$/,'')}`,`Vendor name: ${so!.vendor}`,`Vendor part number: ${so!.pn}`,`Vendor serial number: ${so!.serial}`,`Vendor revision: ${so!.rev}`,`Arista qualified: ${so!.thirdParty?'no (port held errdisabled: xcvr-unsupported)':'yes'}`].join('\n')).join('\n\n')||'% No transceivers present';};
  sh('interfaces transceiver hardware',c=>eosHw(c));sh('interfaces <IF> transceiver hardware',(c,a)=>{const p=resolveIf(c.d,a[0]);return p?eosHw(c,p):caretFor(c,c.raw.indexOf(a[0]));});}
 /* NX-OS `show interface breakout`: configured breakout maps */
 sh('interface breakout',c=>{if(c.f!=='nxos')return caretFor(c,c.raw.indexOf('breakout'));const bo=Object.entries((extOf(c.d) as NetExt&{breakout?:Record<string,{legs:number;speed:string}>}).breakout??{});
  return ['Module  Port  Breakout-map','------  ----  ------------',...bo.map(([p,x])=>{const m=cliName(c.d,p).match(/(\d+)\/(\d+)/);return `${(m?.[1]??'1').padEnd(7)} ${(m?.[2]??'?').padEnd(5)} ${x.speed}-${x.legs}x`;})].join('\n');});
 sh('interfaces transceiver',c=>c.f==='eos'?P.eosTransceiver(c.b,c.d,nmOf(c)):!orderedPorts(c.d).some(p=>{const r=P.domOf(c.b,c.d,p);return r?.present&&!r.dac;})?transceivers(c):P.iosTransceiver(c.b,c.d,nmOf(c),false));sh('interfaces transceiver detail',c=>c.f==='eos'?P.eosTransceiver(c.b,c.d,nmOf(c)):P.iosTransceiver(c.b,c.d,nmOf(c),true));sh('interfaces diagnostics optics',c=>P.iosTransceiver(c.b,c.d,nmOf(c),false));
 sh('interfaces counters errors',c=>P.iosCountersErrors(c.b,c.d,nmOf(c)));sh('controllers ethernet-controller',c=>P.iosController(c.b,c.d,nmOf(c)));sh('controllers ethernet-controller <IF>',(c,a)=>P.iosController(c.b,c.d,nmOf(c),a[0]));
 sh('cable-diagnostics tdr interface <IF>',(c,a)=>P.iosTdr(c.b,c.d,nmOf(c),a[0]));
 sh('interfaces <IF>',(c,a)=>showIf(c,a[0]));sh('interfaces <IF> status',(c,a)=>isSw(c.d)?S.showIntStatus(c.b,c.d).split('\n').filter((l,i)=>i<2||l.startsWith(cliName(c.d,a[0])+' ')).join('\n'):caretFor(c,c.raw.lastIndexOf('status')));
 const tunShow=(c:Ctx,k:string):string=>{
  const ic=((c.d.net as {iosCrypto?:{tunnels?:Record<string,{ip?:string;mask?:string;src?:string;dst?:string;mode?:string;profile?:string;desc?:string;mtu?:number;mss?:number;shutdown?:boolean}>}})?.iosCrypto?.tunnels?.[k]);
  const vp=(c.d.net?.vpn?.ipsec??[]).find(x=>x.name===`Tunnel${k}`);
  if(!vp&&!ic)return `% Tunnel${k} does not exist`;
  const sa=V.sas(c.b,c.d,c.rt).find(s=>s.name===`Tunnel${k}`);
  const adminDown=Boolean(vp?.shutdown||ic?.shutdown);
  const protoUp=!adminDown&&(sa?sa.state==='up':Boolean(vp));
  const ip=vp?.tunnelIp?.ip??ic?.ip,msk=vp?.tunnelIp?.mask??ic?.mask,mss=vp?.mss??ic?.mss;
  const isIpsecVti=(ic?.mode??(vp?.encap==='gre'||vp?.encap==='gre-ipsec'?'gre':'ipsec'))==='ipsec';
  const transMtu=sa?.mtu??(isIpsecVti?1438:vp?.encap==='gre-ipsec'?(vp.esp.mode==='transport'?1426:1406):1476);
  return [`Tunnel${k} is ${adminDown?'administratively down':'up'}, line protocol is ${protoUp?'up':'down'}`,'  Hardware is Tunnel',...(ic?.desc?[`  Description: ${ic.desc}`]:[]),...(ip&&msk?[`  Internet address is ${ip}/${mask2len(msk)}`]:[]),`  MTU ${ic?.mtu??vp?.mtu??9938} bytes, BW 100 Kbit/sec, DLY 50000 usec`,...(mss?[`  TCP MSS adjusted to ${mss} bytes`]:[]),...(ic?.src||ic?.dst?[`  Tunnel source ${ic?.src??'UNKNOWN'}, destination ${ic?.dst??'UNKNOWN'}`]:[]),`  Tunnel protocol/transport ${isIpsecVti?'IPSEC/IP':'GRE/IP'}`,`  Tunnel transport MTU ${transMtu} bytes`,...(ic?.profile?[`  Tunnel protection via IPSec (profile "${ic.profile}")`]:[]),...(!protoUp&&sa?.reason?[`  Line protocol down: ${sa.reason}`]:[]),`     ${sa?.pktsDec??0} packets input, ${sa?.bytesDec??0} bytes, 0 no buffer`,`     ${sa?.pktsEnc??0} packets output, ${sa?.bytesEnc??0} bytes, 0 underruns`].join('\n');
 };
 sh('interfaces loopback <N>',(c,a)=>loShow(c,a[0]));sh('interfaces tunnel <N>',(c,a)=>tunShow(c,a[0]));sh('interfaces <WORD>',(c,a)=>{const m=a[0].match(/^(?:lo|loopback)(\d+)$/i);if(m)return loShow(c,m[1]);const tm=a[0].match(/^tu(?:n(?:n(?:e(?:l)?)?)?)?(\d+)$/i);if(tm)return tunShow(c,tm[1]);return caretFor(c,c.raw.toLowerCase().indexOf(a[0].toLowerCase()));});sh('interfaces',c=>ports(c.d).map(p=>showIf(c,p)).join('\n'));sh('interface',c=>c.f==='nxos'?ports(c.d).map(p=>showIf(c,p)).join('\n'):caretFor(c,c.raw.length)); /* A376: bare NX-OS `show interface` lists every port */
 sh('interfaces <IF> transceiver',(c,a)=>c.f==='eos'?P.eosTransceiver(c.b,c.d,nmOf(c),a[0]):P.iosTransceiver(c.b,c.d,nmOf(c),false,a[0]));sh('interfaces <IF> transceiver detail',(c,a)=>c.f==='eos'?P.eosTransceiver(c.b,c.d,nmOf(c),a[0]):P.iosTransceiver(c.b,c.d,nmOf(c),true,a[0]));
 sh('interfaces <IF> switchport',(c,a)=>{const pr=portProfile(at(dtpResolve(c.b),c.d.id)??c.d,a[0]);return [`Name: ${cliName(c.d,a[0])}`,`Switchport: ${needSwitchport(c,a[0])?'Disabled':'Enabled'}`,`Administrative Mode: ${dtpOf(c.d,a[0])?'dynamic '+dtpOf(c.d,a[0]):pr.mode==='trunk'?'trunk':'static access'}`,`Operational Mode: ${pr.mode==='trunk'?'trunk':dtpOf(c.d,a[0])?'static access':'static access'}`,'Administrative Trunking Encapsulation: dot1q',...(pr.mode==='trunk'?['Operational Trunking Encapsulation: dot1q']:[]),`Negotiation of Trunking: ${(extOf(c.d).ifaces?.[a[0]] as {nonegotiate?:boolean}|undefined)?.nonegotiate||(!dtpOf(c.d,a[0])&&pr.mode==='access')?'Off':'On'}`,`Access Mode VLAN: ${pr.mode==='access'?`${pr.vlan} (${S.vlanDb(c.d,c.b,c.rt)[String(pr.vlan)]??(pr.vlan===1?'default':'Inactive')})`:'1 (default)'}`,`Trunking Native Mode VLAN: ${extOf(c.d).ifaces?.[a[0]]?.nativeVlan??1} (default)`,`Voice VLAN: ${extOf(c.d).ifaces?.[a[0]]?.voiceVlan?`${extOf(c.d).ifaces![a[0]].voiceVlan} (${S.vlanName(c.d,extOf(c.d).ifaces![a[0]].voiceVlan!)})`:'none'}`,`Trunking VLANs Enabled: ${pr.mode==='trunk'?S.compressVlans(pr.allowed):'ALL'}`].join('\n');});
 sh('spanning-tree',c=>S.showSpanningTree(c.b,c.d,c.rt));sh('spanning-tree vlan <VLAN>',(c,a)=>S.showSpanningTree(c.b,c.d,c.rt,Number(a[0])));
 sh('ip ospf neighbor',c=>ospfNb(c));
 sh('ip ospf',c=>{const o=extOf(c.d).ospf;return o?` Routing Process "ospf ${o.pid}" with ID ${o.routerId??highestIp(c.d)??'0.0.0.0'}\n Start time: 00:00:12.345, Time elapsed: 1d02h\n Supports only single TOS(TOS0) routes\n Number of areas in this router is ${new Set(o.networks.map(x=>x.area)).size}. ${new Set(o.networks.map(x=>x.area)).size} normal 0 stub 0 nssa`:'%OSPF: No router process is configured';});
 sh('ip protocols',c=>{const o=extOf(c.d).ospf;return o?[`*** IP Routing is NSF aware ***`,'',`Routing Protocol is "ospf ${o.pid}"`,'  Outgoing update filter list for all interfaces is not set','  Incoming update filter list for all interfaces is not set',`  Router ID ${o.routerId??highestIp(c.d)??'0.0.0.0'}`,'  Routing for Networks:',...o.networks.map(x=>`    ${x.net} ${x.wildcard} area ${x.area}`),...(o.passive?.length?['  Passive Interface(s):',...o.passive.map(p=>`    ${S.ifDisplay(c.d,p)}`)]:[]),'  Distance: (default is 110)'].join('\n'):'';});
 sh('ip dhcp binding',c=>dhcpBinding(c));sh('ip dhcp pool',c=>dhcpPool(c));
 sh('cdp neighbors',c=>S.showCdp(c.b,c.d));sh('cdp neighbors detail',c=>S.showCdp(c.b,c.d,true));
 sh('lldp neighbors',c=>S.showLldp(c.b,c.d));sh('lldp neighbors detail',c=>S.showLldp(c.b,c.d,true));
 sh('version',c=>specFor(c.d)?showVersionLines({...c.d}).join('\n'):c.f==='eos'?P.eosVersion(c.b,c.d):S.showVersion(c.b,c.d));sh('inventory',c=>c.f==='eos'?P.eosInventory(c.b,c.d,nmOf(c)):P.iosInventory(c.b,c.d,p=>c.f==='ios'?longIf(c.d,p):cliName(c.d,p)));sh('environment',c=>c.f==='nxos'?P.nxEnv(c.b,c.d):c.f==='eos'?P.eosEnv(c.b,c.d,'cooling')+'\n\n'+P.eosEnv(c.b,c.d,'power')+'\n\n'+P.eosEnv(c.b,c.d,'temperature'):P.iosEnv(c.b,c.d,'all'));sh('environment all',c=>c.f==='nxos'?P.nxEnv(c.b,c.d):c.f==='eos'?P.eosEnv(c.b,c.d,'cooling')+'\n\n'+P.eosEnv(c.b,c.d,'power')+'\n\n'+P.eosEnv(c.b,c.d,'temperature'):P.iosEnv(c.b,c.d,'all'));
 for(const w of ['power','temperature','fan','alarm'] as const)sh(`environment ${w}`,c=>c.f==='eos'&&w!=='alarm'?P.eosEnv(c.b,c.d,w==='fan'?'cooling':w):c.f==='nxos'?P.nxEnv(c.b,c.d):P.iosEnv(c.b,c.d,w));sh('environment cooling',c=>c.f==='eos'?P.eosEnv(c.b,c.d,'cooling'):P.iosEnv(c.b,c.d,'fan'));
 sh('facility-alarm status',c=>P.iosFacilityAlarm(c.b,c.d));sh('system power',c=>S.showEnvironment(c.b,c.d));
 sh('power inline',c=>P.iosPoe(c.b,c.d,nmOf(c),false));sh('power inline <IF>',(c,a)=>P.iosPoe(c.b,c.d,nmOf(c),false,a[0]));sh('power inline detail',c=>P.iosPoe(c.b,c.d,nmOf(c),true));sh('power inline <IF> detail',(c,a)=>P.iosPoe(c.b,c.d,nmOf(c),true,a[0]));
 sh('clock',()=>{const t=new Date();return `*${t.toLocaleTimeString('en-US',{hour12:false,timeZone:'UTC'})}.${String(t.getMilliseconds()).padStart(3,'0')} UTC ${t.toUTCString().slice(0,3)} ${t.toUTCString().slice(8,11)} ${t.getUTCDate()} ${t.getUTCFullYear()}`;});
 sh('history',c=>(c.s.history??[]).slice(-20).map(h=>`  ${h}`).join('\n'));
 sh('stack',c=>stackOut(c));sh('switch',c=>stackOut(c));sh('switch detail',c=>c.f==='ios'&&isSw(c.d)&&!/^c9800/i.test(String(c.d.modelKey??''))?stackOut(c)+'\n\nStack Ring Speed: 480G   Stack Ring Configuration: Full   Stack Ring Protocol: StackWise':caretFor(c,c.raw.toLowerCase().indexOf('detail')));sh('virtual-chassis',c=>stackOut(c));
 sh('ethernet-switching table',c=>S.showMac(c.b,c.d,c.rt));
 sh('mac address-table count',c=>{const ms=c.rt?c.rt.macTable(c.b,c.d.id):[];return [`Mac Entries for all vlans :`,`Dynamic Address Count  : ${ms.filter(x=>x.type!=='static').length}`,`Static  Address Count  : ${ms.filter(x=>x.type==='static').length}`,`Total Mac Addresses    : ${ms.length}`].join('\n');});
 sh('interfaces switchport',c=>!isSw(c.d)?caretFor(c,c.raw.toLowerCase().indexOf('switchport')):orderedPorts(c.d).slice(0,12).map(p=>{const pr=portProfile(at(dtpResolve(c.b),c.d.id)??c.d,p);return [`Name: ${cliName(c.d,p)}`,`Switchport: ${needSwitchport(c,p)?'Disabled':'Enabled'}`,`Administrative Mode: ${pr.mode==='trunk'?'trunk':'static access'}`,`Access Mode VLAN: ${pr.mode==='access'?pr.vlan:1}`,`Trunking VLANs Enabled: ${pr.mode==='trunk'?S.compressVlans(pr.allowed):'ALL'}`].join('\n');}).join('\n\n'));
 sh('processes cpu',c=>c.f!=='ios'?caretFor(c,c.raw.toLowerCase().indexOf('processes')):'CPU utilization for five seconds: 3%/1%; one minute: 4%; five minutes: 3%\n PID Runtime(ms)     Invoked      uSecs   5Sec   1Min   5Min TTY Process\n   1          24         180        133  0.00%  0.00%  0.00%   0 Chunk Manager\n  88        1420       48210         29  0.32%  0.28%  0.25%   0 ARP Input\n 142        2110       91204         23  0.48%  0.41%  0.39%   0 Spanning Tree');
 sh('processes cpu sorted',c=>c.f!=='ios'?caretFor(c,c.raw.toLowerCase().indexOf('processes')):'CPU utilization for five seconds: 3%/1%; one minute: 4%; five minutes: 3%\n PID Runtime(ms)     Invoked      uSecs   5Sec   1Min   5Min TTY Process\n 142        2110       91204         23  0.48%  0.41%  0.39%   0 Spanning Tree\n  88        1420       48210         29  0.32%  0.28%  0.25%   0 ARP Input');
 sh('processes memory',c=>{if(c.f!=='ios')return caretFor(c,c.raw.toLowerCase().indexOf('processes'));const tot=(specFor(c.d)?.dramGB??8)*1073741824,used=Math.round(tot*0.28);return `Processor Pool Total: ${String(tot).padStart(12)} Used: ${String(used).padStart(12)} Free: ${String(tot-used).padStart(12)}`;});
 sh('processes memory sorted',c=>{if(c.f!=='ios')return caretFor(c,c.raw.toLowerCase().indexOf('processes'));const tot=(specFor(c.d)?.dramGB??8)*1073741824,used=Math.round(tot*0.28);return `Processor Pool Total: ${String(tot).padStart(12)} Used: ${String(used).padStart(12)} Free: ${String(tot-used).padStart(12)}\n PID TTY  Allocated      Freed    Holding    Getbufs    Retbufs Process\n   1   0  268435456   12582912  255852544          0          0 *Init*`;});
 sh('line',c=>c.f!=='ios'?caretFor(c,c.raw.toLowerCase().indexOf('line')):'   Tty Line Typ     Tx/Rx    A Modem  Roty AccO AccI  Uses  Noise Overruns  Int\n*    0    0 CTY              -    -      -    -    -     1      0    0/0      -\n   130  130 VTY              -    -      -    -    -     0      0    0/0      -');
 for(const kw of ['',' broadcast',' multicast',' unicast'] as const)sh(`storm-control${kw}`,c=>['Interface  Filter State   Upper        Lower        Current','---------  -------------  -----------  -----------  ----------',...orderedPorts(c.d).slice(0,12).map(p=>{const sc=(extOf(c.d).ifaces?.[p] as IfExt|undefined)?.storm,lv=sc?.broadcast??sc?.multicast??sc?.unicast;return `${cliName(c.d,p).padEnd(11)}${(lv!==undefined?'Forwarding':'Inactive').padEnd(15)}${(lv!==undefined?`${lv.toFixed(2)}%`:'100.00%').padEnd(13)}${(lv!==undefined?`${lv.toFixed(2)}%`:'100.00%').padEnd(13)}0.00%`;})].join('\n'));
 sh('platform software status control-processor brief',c=>{if(c.f!=='ios')return caretFor(c,c.raw.toLowerCase().indexOf('platform'));const gb=specFor(c.d)?.dramGB??8;return `Load Average\n Slot  Status  1-Min  5-Min 15-Min\n  RP0 Healthy   0.18   0.15   0.12\n\nMemory (kB)\n Slot  Status    Total     Used (Pct)     Free (Pct)\n  RP0 Healthy ${gb*1048576}  ${Math.round(gb*1048576*0.34)} (34%)  ${Math.round(gb*1048576*0.66)} (66%)`;});
 sh('hostname',c=>c.f==='eos'?`Hostname: ${hostLabel(c.d)}\nFQDN:     ${hostLabel(c.d)}.${extOf(c.d).domain??'local'}`:hostLabel(c.d));
 sh('system resources',c=>{const gb=specFor(c.d)?.dramGB??32;return `Load average:   1 minute: 0.19   5 minutes: 0.16   15 minutes: 0.14\nProcesses   :   312 total, 2 running\nCPU states  :   2.4% user,   1.3% kernel,   96.3% idle\nMemory usage:   ${gb*1048576}K total,   ${Math.round(gb*1048576*0.26)}K used,   ${Math.round(gb*1048576*0.74)}K free`;});
 sh('extensions',c=>c.f!=='eos'?caretFor(c,c.raw.indexOf('extensions')):'No extensions are available');
}
const highestIp=(d:Device)=>{const ips=[...Object.values(extOf(d).ifaces??{}).map(x=>x.ip),...Object.values(extOf(d).svis??{}).map(x=>x.ip)].filter((x):x is string=>Boolean(x));return ips.sort((a,b)=>ip2n(b)-ip2n(a))[0];};
function addExecCommon(G:G){
 G.add('ping ipv6 <HOST>',(c,a)=>ping(c,a[0],5)).add('traceroute ipv6 <HOST>',(c,a)=>trace(c,a[0]));
 G.add('ping vrf <WORD> <HOST>',(c,a)=>ping(c,a[1],5,undefined,a[0])).add('ping <HOST> vrf <WORD>',(c,a)=>ping(c,a[0],5,undefined,a[1])).add('ping vrf <WORD> ip <HOST>',(c,a)=>ping(c,a[1],5,undefined,a[0]));
 G.add('ping <HOST>',(c,a)=>ping(c,a[0],5)).add('ping <HOST> repeat <N>',(c,a)=>ping(c,a[0],Math.min(100,Number(a[1])||5))).add('ping ip <HOST>',(c,a)=>ping(c,a[0],5)).add('ping <HOST> count <N>',(c,a)=>ping(c,a[0],Math.min(100,Number(a[1])||5))).add('ping <HOST> source <WORD>',(c,a)=>ping(c,a[0],5,a[1])).add('ping <HOST> repeat <N> source <WORD>',(c,a)=>ping(c,a[0],Math.min(100,Number(a[1])||5),a[2]));
 G.add('ping <HOST> <LINE>',(c,a)=>{const t=a[1].trim().split(/\s+/);let count=5,src:string|undefined,size:number|undefined,df=false,ttl:number|undefined;
  for(let i=0;i<t.length;i++){const k=t[i].toLowerCase();const v=t[i+1];const num=(lo:number,hi:number)=>{const n=Number(v);if(!/^\d+$/.test(v??'')||n<lo||n>hi)return undefined;i++;return n;};
   if(k==='repeat'||k==='count'){const n=num(1,2147483647);if(n===undefined)return ok(caretFor(c,c.raw.indexOf(t[i+1]??t[i])));count=Math.min(100,n);}
   else if(k==='size'||k==='packet-size'){const n=num(36,18024);if(n===undefined)return ok(caretFor(c,c.raw.lastIndexOf(v??k)));size=n;}
   else if(k==='df-bit')df=true;else if(k==='source'&&v){src=v;i++;}else if(k==='timeout'){if(num(0,3600)===undefined)return ok(caretFor(c,c.raw.lastIndexOf(v??k)));}
   else if(k==='ttl'&&c.f!=='ios'){const n=num(1,255);if(n===undefined)return ok(caretFor(c,c.raw.lastIndexOf(v??k)));ttl=n;}
   else return ok(caretFor(c,c.raw.lastIndexOf(t[i])));}
  return ping(c,a[0],count,src,undefined,{...(size?{size}:{}),...(df?{df}:{}),...(ttl?{ttl}:{})});});
 G.add('traceroute <HOST>',(c,a)=>trace(c,a[0])).add('traceroute vrf <WORD> <HOST>',(c,a)=>trace(c,`vrf ${a[0]} ${a[1]}`)).add('traceroute ip <HOST>',(c,a)=>trace(c,a[0]));
 /* with console AAA, exit/logout ends the console session: IOS prints "Press RETURN to get started" and asks for the username again */
 const conEnd=(c:Ctx):R=>consoleAuthList(c.d)&&!c.s.remote?.length?{session:{mode:'user',port:'',history:c.s.history,confirm:'conret'},output:`\n${hostLabel(c.d)} con0 is now available\n\n\n\n\nPress RETURN to get started.`}:{session:{mode:'user',port:'',history:c.s.history},output:''};
 G.add('exit',conEnd).add('logout',conEnd);
 G.add('terminal length <N>',(c,a)=>{const n2=Number(a[0]);if(!(n2>=0&&n2<=512))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return {session:{...c.s,termLen:n2},output:''};}).add('terminal monitor',c=>({session:{...c.s,termMon:true},output:''})).add('terminal no monitor',c=>({session:{...c.s,termMon:false},output:''}))
  .add('show terminal',c=>ok([`Line 0, Location: "", Type: "vt100"`,`Length: ${c.s.termLen??24} lines, Width: 80 columns`,`Status: PSI Enabled, Ready, Active${c.s.termMon?', Monitor':''}`,'Capabilities: none','Modem state: Ready','Editing is enabled.','History is enabled, history size is 20.'].join('\n')));
}
const userG=g();addShow(userG,false);addExecCommon(userG);userG.add('show privilege',()=>ok('Current privilege level is 1'));userG.add('enable',c=>{const n=extOf(c.d);if(n.enableSecret||n.enablePassword)return {session:{...c.s,confirm:'password',tries:0},output:'Password: '};return goto(c,'exec');});
const execG=g();addShow(execG,true);addExecCommon(execG);
execG.add('enable',()=>ok()).add('disable',c=>goto(c,'user')).add('configure terminal',c=>({...goto(c,'config'),output:'Enter configuration commands, one per line.  End with CNTL/Z.'})).add('configure',c=>({...goto(c,'config'),output:c.f==='eos'?'':c.f==='nxos'?'Enter configuration commands, one per line. End with CNTL/Z.':'Configuring from terminal, memory, or network [terminal]? \nEnter configuration commands, one per line.  End with CNTL/Z.'}));
const save=(c:Ctx):R=>{const n=saveStartup(c.d,{startup:runningConfig(c.d)}) as NetExt;return {board:patchDevice(c.b,c.d.id,{net:n}),output:c.f==='nxos'?'[########################################] 100%\nCopy complete, now saving to disk (please wait)...\nCopy complete.':'Destination filename [startup-config]? \nBuilding configuration...\n[OK]'};};
execG.add('copy running-config startup-config',save).add('write memory',c=>({...save(c),output:'Building configuration...\n[OK]'})).add('write',c=>({...save(c),output:'Building configuration...\n[OK]'}));
execG.add('erase startup-config',c=>{const n=eraseStartup(c.d) as NetExt;return {board:patchDevice(c.b,c.d.id,{net:n}),output:'Erasing the nvram filesystem will remove all configuration files! Continue? [confirm]\n[OK]\nErase of nvram: complete'};});
execG.add('write erase',c=>{const n=cloneNet(c.d);delete n.startup;return {board:patchDevice(c.b,c.d.id,{net:n}),output:'Erasing the nvram filesystem will remove all configuration files! Continue? [confirm]\n[OK]\nErase of nvram: complete'};});
execG.add('reload',c=>c.f==='nxos'?{session:{...c.s,confirm:'reload'},output:(extOf(c.d).saved===false?'!!!WARNING! there is unsaved configuration!!!\n':'')+'This command will reboot the system. (y/n)?  [n] '}:extOf(c.d).saved!==false?{session:{...c.s,confirm:'reload'},output:'Proceed with reload? [confirm]'}:{session:{...c.s,confirm:'reloadsave'},output:c.f==='eos'?'System configuration has been modified. Save? [yes/no/cancel/diff]:':'\nSystem configuration has been modified. Save? [yes/no]: '});
execG.add('clear arp-cache',c=>{c.rt?.clearArp(c.d.id);return ok();}).add('clear ip arp',c=>{c.rt?.clearArp(c.d.id);return ok();});

// ---- global config
const cfgI=(c:Ctx):R=>({...goto(c,'exec'),output:c.f==='ios'?`*${new Date().toISOString().slice(11,23)}: %SYS-5-CONFIG_I: Configured from console by console`:''});
const confG=g();
confG.add('end',c=>cfgI(c)).add('exit',c=>cfgI(c));
confG.add('hostname <WORD>',(c,a)=>{if(!/^[A-Za-z][A-Za-z0-9-]{0,62}$/.test(a[0])||a[0].endsWith('-'))return ok(c.f==='nxos'?'% Invalid hostname: letters, digits and hyphen, starting with a letter (max 63)':'% Hostname contains one or more illegal characters.');return {board:patchDevice(c.b,c.d.id,{name:a[0],net:{...cloneNet(c.d),hostname:a[0],saved:false} as never})};});
confG.add('no hostname',c=>({board:patchDevice(c.b,c.d.id,{name:c.f==='nxos'?'switch':c.d.kind==='router'?'Router':'Switch'})}));
confG.add('enable secret <LINE>',(c,a)=>{const m=a[0].match(/^([0589])\s+(\S+)$/);if(m&&m[1]!=='0'&&!/^\$\d\$/.test(m[2]))return ok('ERROR: The secret you entered is not a valid encrypted secret.\nTo enter an UNENCRYPTED secret, do not specify type 5/8/9');return edit(c,n=>{const x=n as NetExt&{enableSecretType?:string};if(m&&m[1]!=='0'){n.enableSecret=m[2];x.enableSecretType=m[1];}else{n.enableSecret=m?m[2]:a[0];delete x.enableSecretType;}});}).add('no enable secret',c=>edit(c,n=>{delete n.enableSecret;}));
confG.add('enable password <LINE>',(c,a)=>{const m=a[0].match(/^([07])\s+(\S+)$/);const pw=m?.[1]==='7'?type7Decode(m[2]):m?m[2]:a[0];if(pw===undefined)return ok('Invalid encrypted password');return edit(c,n=>{n.enablePassword=pw;});}).add('no enable password',c=>edit(c,n=>{delete n.enablePassword;}));
confG.add('banner motd <LINE>',(c,a)=>edit(c,n=>{const t=a[0],dl=t[0];n.banner=t.length>1&&t.endsWith(dl)?t.slice(1,-1):t.replace(/^\^C|\^C$/g,'');})).add('no banner motd',c=>edit(c,n=>{delete n.banner;}));
confG.add('service password-encryption',c=>edit(c,n=>{n.servicePwEnc=true;})).add('no service password-encryption',c=>edit(c,n=>{n.servicePwEnc=false;}));
confG.add('ip domain-name <WORD>',(c,a)=>edit(c,n=>{n.domain=a[0];})).add('dns domain <WORD>',(c,a)=>c.f!=='eos'?ok(caretFor(c,0)):edit(c,n=>{n.domain=a[0];})).add('ip domain name <WORD>',(c,a)=>edit(c,n=>{n.domain=a[0];})).add('no ip domain-lookup',c=>edit(c,n=>{n.noDomainLookup=true;})).add('no ip domain lookup',c=>edit(c,n=>{n.noDomainLookup=true;})).add('ip domain-lookup',c=>edit(c,n=>{delete n.noDomainLookup;}));
confG.add('vlan <VLIST>',(c,a)=>{if(!isSw(c.d))return ok(caretFor(c,0));const e=needFeature(c,'',0);void e;const vs=S.expandVlans(a[0]);
 if(vs.every(v=>v>=1002&&v<=1005))return {session:{mode:'vlan',port:'',vlan:vs[0],vlans:vs,history:c.s.history},output:''}; /* default media VLANs exist and cannot be changed (PT/IOS configs list them) */const r=edit(c,n=>{for(const v of vs)ensureVlan(n,v);});return {...r,session:{mode:'vlan',port:'',vlan:vs[0],vlans:vs,history:c.s.history}};});
confG.add('no vlan <VLIST>',(c,a)=>{const vs=S.expandVlans(a[0]);if(vs.some(v=>v===1||(v>=1002&&v<=1005)))return ok(`%Default VLAN ${vs.find(v=>v===1||(v>=1002&&v<=1005))} may not be deleted.`);
 return edit(c,n=>{const x=n as NetExt&{vlansRemoved?:number[]};for(const v of vs){if(n.vlans)delete n.vlans[String(v)];x.vlansRemoved=[...new Set([...(x.vlansRemoved??[]),v])].sort((p,q)=>p-q);}});}); /* ports still assigned to a deleted VLAN go inactive (engine: vlansRemoved) */
confG.add('interface <IFX>',(c,a)=>enterIf(c,a[0]));
confG.add('interface vlan <VLAN>',(c,a)=>enterIf(c,'Vlan'+a[0],1));
confG.add('interface <IFR>',(c,a)=>{const ps=a[0].split(',');if(ps.length===1)return enterIf(c,ps[0]);if(c.f==='ios')return ok(caretFor(c,c.raw.search(/\d/)));return {session:{mode:'if-range',port:'',ports:ps,history:c.s.history}};});
confG.add('interface range <IFR>',(c,a)=>({session:{mode:'if-range',port:'',ports:a[0].split(','),history:c.s.history}}));
confG.add('no interface vlan <VLAN>',(c,a)=>edit(c,n=>{const oldIp=n.svis?.[a[0]]?.ip;if(c.f==='nxos'&&oldIp&&n.ospf)n.ospf.networks=n.ospf.networks.filter(x=>!(x.net===oldIp&&x.wildcard==='0.0.0.0'));if(n.svis)delete n.svis[a[0]];}));
confG.add('no interface <IFX>',(c,a)=>{const [p,sub]=a[0].split('.');if(a[0].startsWith('Loopback'))return edit(c,n=>{const lk=a[0].slice(8),oldIp=n.loopbacks?.[lk]?.ip;if(c.f==='nxos'&&oldIp&&n.ospf)n.ospf.networks=n.ospf.networks.filter(x=>!(x.net===oldIp&&x.wildcard==='0.0.0.0'));if(n.loopbacks)delete n.loopbacks[lk];});if(a[0].startsWith('Vlan'))return edit(c,n=>{const vk=a[0].slice(4),oldIp=n.svis?.[vk]?.ip;if(c.f==='nxos'&&oldIp&&n.ospf)n.ospf.networks=n.ospf.networks.filter(x=>!(x.net===oldIp&&x.wildcard==='0.0.0.0'));if(n.svis)delete n.svis[vk];});if(!sub)return ok('% Physical interfaces cannot be deleted.');return edit(c,n=>{const s=n.ifaces?.[p]?.sub;if(s)delete s[sub];});});
confG.add('ip routing',c=>edit(c,n=>{n.ipRouting=true;})).add('no ip routing',c=>edit(c,n=>{n.ipRouting=false;}));
const addRoute=(c:Ctx,a:string[]):R=>{const [p,m,nh,ad]=a;if(!isMask(m))return ok('%Inconsistent address and mask');if(netOf(p,m)!==p)return ok('%Inconsistent address and mask');return edit(c,n=>{n.routes=(n.routes??[]).filter(r=>!(r.prefix===p&&r.mask===m&&r.nextHop===nh));n.routes.push({prefix:p,mask:m,nextHop:nh,...(ad?{ad:Number(ad)}:{})});});};
confG.add('ip route <A.B.C.D> <MASK> <A.B.C.D>',addRoute).add('ip route <A.B.C.D> <MASK> <A.B.C.D> <N>',addRoute);
confG.add('ip route <A.B.C.D> <MASK> <A.B.C.D> track <N>',(c,a)=>{if(!(extOf(c.d) as NetExt&{track?:Record<string,unknown>}).track?.[a[3]])return ok(`% Tracked object ${a[3]} does not exist`);const r=addRoute(c,[a[0],a[1],a[2]]);if(!r.board)return r;const n=cloneNet(at(r.board,c.d.id)!);const rt0=n.routes?.find(x=>x.prefix===a[0]&&x.mask===a[1]&&x.nextHop===a[2]);if(rt0)(rt0 as {track?:number}).track=Number(a[3]);return {...r,board:patchDevice(r.board,c.d.id,{net:n})};})
 .add('ip route <A.B.C.D> <MASK> <A.B.C.D> <N> track <N>',(c,a)=>{const r=addRoute(c,[a[0],a[1],a[2],a[3]]);if(!r.board)return r;const n=cloneNet(at(r.board,c.d.id)!);const rt0=n.routes?.find(x=>x.prefix===a[0]&&x.mask===a[1]&&x.nextHop===a[2]);if(rt0)(rt0 as {track?:number}).track=Number(a[4]);return {...r,board:patchDevice(r.board,c.d.id,{net:n})};});
confG.add('ip route <CIDR> <A.B.C.D>',(c,a)=>{const [p,l]=a[0].split('/');return addRoute(c,[p,len(Number(l)),a[1]]);});
/* NX-OS / EOS floating static: `ip route 0.0.0.0/0 NH <distance>` */
confG.add('ip route <CIDR> <A.B.C.D> <N>',(c,a)=>{if(c.f==='ios')return ok(caretFor(c,c.raw.lastIndexOf(a[2])));const v=Number(a[2]);if(!(v>=1&&v<=255))return ok(caretFor(c,c.raw.lastIndexOf(a[2])));const [p,l]=a[0].split('/');return addRoute(c,[p,len(Number(l)),a[1],a[2]]);});
confG.add('no ip route <A.B.C.D> <MASK> <A.B.C.D>',(c,a)=>edit(c,n=>{const before=(n.routes??[]).length;n.routes=(n.routes??[]).filter(r=>!(r.prefix===a[0]&&r.mask===a[1]&&r.nextHop===a[2]));if(n.routes.length===before)return '%No matching route to delete';}));
confG.add('no ip route <A.B.C.D> <MASK>',(c,a)=>edit(c,n=>{n.routes=(n.routes??[]).filter(r=>!(r.prefix===a[0]&&r.mask===a[1]));}));
confG.add('no ip route <CIDR> <A.B.C.D>',(c,a)=>{if(c.f==='ios')return ok(caretFor(c,c.raw.indexOf(a[0])));const [p,l]=a[0].split('/'),m=len(Number(l)),pfx=netOf(p,m);return edit(c,n=>{n.routes=(n.routes??[]).filter(r=>!(r.prefix===pfx&&r.mask===m&&r.nextHop===a[1]));});});
confG.add('no ip route <CIDR>',(c,a)=>{if(c.f==='ios')return ok(caretFor(c,c.raw.indexOf(a[0])));const [p,l]=a[0].split('/'),m=len(Number(l)),pfx=netOf(p,m);return edit(c,n=>{n.routes=(n.routes??[]).filter(r=>!(r.prefix===pfx&&r.mask===m));});});
confG.add('router ospf <PID>',(c,a)=>{const e=needFeature(c,'ospf');if(e)return ok(e);const pid=Number(a[0]);const r=extOf(c.d).ospf?.pid===pid?{}:edit(c,n=>{if(n.ospf&&n.ospf.pid!==pid)return;n.ospf??={pid,networks:[]};});if(extOf(c.d).ospf&&extOf(c.d).ospf!.pid!==pid)return ok(`% Lab supports one OSPF process (ospf ${extOf(c.d).ospf!.pid} exists)`);return {...r,session:{mode:'router',port:'',history:c.s.history}};});
confG.add('no router ospf <PID>',(c,a)=>edit(c,n=>{const pid=Number(a[0]);if(n.ospf?.pid===pid||!n.ospf){delete n.ospf;for(const ic of Object.values(n.ifaces??{})){delete ic.ospfArea;delete (ic as IfExt).ospfPid;}for(const lb of Object.values(n.loopbacks??{}))delete (lb as {ospfArea?:unknown}).ospfArea;for(const sv of Object.values(n.svis??{}))delete (sv as {ospfArea?:unknown}).ospfArea;for(const t of n.vpn?.ipsec??[])delete t.ospfArea;for(const t of Object.values((n as {iosCrypto?:{tunnels?:Record<string,{ospfArea?:number;ospfPid?:number}>}}).iosCrypto?.tunnels??{})){delete t.ospfArea;delete t.ospfPid;}}}));
/* NX-OS `show feature`: the features this lab models and whether each is enabled (v43: next step of "Invalid command" on NX-OS) */
execG.add('show feature',c=>{if(c.f!=='nxos')return ok(caretFor(c,c.raw.indexOf('feature')));const on=new Set(extOf(c.d).features??[]);const all=[...new Set(['bgp','dhcp','hsrp','interface-vlan','lacp','lldp','nv overlay','ospf','pim','ssh','telnet','udld','vpc','vrrp',...on])].sort();
 return ok(['Feature Name          Instance  State','--------------------  --------  --------',...all.map(f=>`${f.padEnd(21)} 1         ${on.has(f)||f==='ssh'||f==='lldp'&&on.has('lldp')?'enabled':'disabled'}`)].join('\n'));});
/* EOS `show ip name-server` */
execG.add('show ip name-server',c=>c.f!=='eos'?ok(caretFor(c,c.raw.indexOf('name-server'))):ok((extOf(c.d).nameServers??[]).length?(extOf(c.d).nameServers??[]).join('\n'):''));
confG.add('feature nv overlay',c=>c.f!=='nxos'?ok(caretFor(c,0)):edit(c,n=>{n.features=[...new Set([...(n.features??[]),'nv overlay'])];}))
 .add('no feature nv overlay',c=>c.f!=='nxos'?ok(caretFor(c,3)):edit(c,n=>{n.features=(n.features??[]).filter(x=>x!=='nv overlay');}))
 .add('feature mpls ldp',c=>c.f!=='nxos'?ok(caretFor(c,0)):edit(c,n=>{n.features=[...new Set([...(n.features??[]),'mpls ldp'])];}))
 .add('no feature mpls ldp',c=>c.f!=='nxos'?ok(caretFor(c,3)):edit(c,n=>{n.features=(n.features??[]).filter(x=>x!=='mpls ldp');}))
 .add('nv overlay evpn',c=>c.f!=='nxos'?ok(caretFor(c,0)):edit(c,n=>{n.features=[...new Set([...(n.features??[]),'nv overlay','evpn'])];}));
confG.add('feature <WORD>',(c,a)=>c.f!=='nxos'?ok(caretFor(c,0)):edit(c,n=>{n.features=[...new Set([...(n.features??[]),a[0].toLowerCase()])];})).add('no feature <WORD>',(c,a)=>c.f!=='nxos'?ok(caretFor(c,3)):edit(c,n=>{n.features=(n.features??[]).filter(x=>x!==a[0].toLowerCase());}));
confG.add('ip dhcp pool <WORD>',(c,a)=>{const r=edit(c,n=>{n.dhcpPools??=[];if(!n.dhcpPools.some(p=>p.name===a[0]))n.dhcpPools.push({name:a[0],network:'',mask:''});});return {...r,session:{mode:'dhcp',port:'',pool:a[0],history:c.s.history}};});
confG.add('no ip dhcp pool <WORD>',(c,a)=>edit(c,n=>{n.dhcpPools=(n.dhcpPools??[]).filter(p=>p.name!==a[0]);}));
confG.add('ip dhcp excluded-address <A.B.C.D>',(c,a)=>edit(c,n=>{foldExcluded(n);n.dhcpExcluded=[...new Set([...(n.dhcpExcluded??[]),a[0]])];syncExcluded(n);})).add('ip dhcp excluded-address <A.B.C.D> <A.B.C.D>',(c,a)=>ip2n(a[1])<ip2n(a[0])?ok('% Invalid address range'):edit(c,n=>{foldExcluded(n);n.dhcpExcluded=[...new Set([...(n.dhcpExcluded??[]),`${a[0]}-${a[1]}`])];syncExcluded(n);}));
confG.add('no ip dhcp excluded-address <A.B.C.D>',(c,a)=>edit(c,n=>{foldExcluded(n);n.dhcpExcluded=(n.dhcpExcluded??[]).filter(x=>x!==a[0]);syncExcluded(n);})).add('no ip dhcp excluded-address <A.B.C.D> <A.B.C.D>',(c,a)=>edit(c,n=>{foldExcluded(n);n.dhcpExcluded=(n.dhcpExcluded??[]).filter(x=>x!==`${a[0]}-${a[1]}`);syncExcluded(n);}));
/* EOS has no PVST+ (its modes are mstp, rapid-pvst, backup and none): real EOS refuses `spanning-tree mode pvst` at the token */
for(const m of ['pvst','rapid-pvst'] as const)confG.add(`spanning-tree mode ${m}`,c=>m==='pvst'&&c.f==='eos'?ok(caretFor(c,c.raw.lastIndexOf('pvst'))):edit(c,n=>{n.stp={...n.stp,mode:m};}));
/* Arista EOS spells MST `mstp` (its default mode) */
confG.add('spanning-tree mode mstp',c=>c.f!=='eos'?ok(caretFor(c,c.raw.lastIndexOf('mstp'))):edit(c,n=>{n.stp={...n.stp,mode:'mst'} as never;}));
/* NX-OS takes a VLAN range that crosses its reserved VLANs (3968-4095 on the 9000s; the datasheet's list when it has one) and keeps only the
   usable ones: `spanning-tree vlan 1-4094 priority 24576` shows as `spanning-tree vlan 1-3967 priority 24576` (2026-12-13) */
const stpUsable=(d:Device,vs:number[])=>{if(flavorOf(d)!=='nxos')return vs;const res=specFor(d)?.reservedVlans??[[3968,4095]];return vs.filter(v=>!res.some(([a,z])=>v>=a&&v<=z));};
confG.add('spanning-tree vlan <VLIST> priority <PRIO>',(c,a)=>Number(a[1])%4096?ok('% Bridge Priority must be in increments of 4096.\n% Allowed values are:\n  0     4096  8192  12288 16384 20480 24576 28672\n  32768 36864 40960 45056 49152 53248 57344 61440'):edit(c,n=>{n.stpVlan??={};for(const v of stpUsable(c.d,S.expandVlans(a[0])))n.stpVlan[String(v)]=Number(a[1]); /* PVST+: only the listed VLANs' bridge IDs change — never the switch-wide default (engine-protocols-1) */}));
/* AUDIT-2 A201/A276: EOS `spanning-tree vlan-id <list> priority <n>` (Arista STP chapter); the IOS `vlan` form stays accepted */
/* `vlan-id` is EOS's spelling only: IOS / NX-OS refuse it at the keyword, as they do (B3 checker round 1) */
const eosKw=(c:Ctx,pos:number)=>c.f!=='eos'?ok(caretFor(c,pos)):undefined;
confG.add('spanning-tree vlan-id <VLIST> priority <PRIO>',(c,a)=>eosKw(c,14)??(Number(a[1])%4096?ok('% Bridge Priority must be in increments of 4096.\n% Allowed values are:\n  0     4096  8192  12288 16384 20480 24576 28672\n  32768 36864 40960 45056 49152 53248 57344 61440'):edit(c,n=>{n.stpVlan??={};for(const v of stpUsable(c.d,S.expandVlans(a[0])))n.stpVlan[String(v)]=Number(a[1]); /* PVST+: only the listed VLANs' bridge IDs change — never the switch-wide default (engine-protocols-1) */})));
confG.add('no spanning-tree vlan-id <VLIST>',(c,a)=>eosKw(c,17)??stpDis(c,S.expandVlans(a[0]),true)).add('spanning-tree vlan-id <VLIST>',(c,a)=>eosKw(c,14)??stpDis(c,S.expandVlans(a[0]),false));
const stpDis=(c:Ctx,vs:number[],dis:boolean)=>edit(c,n=>{const st=(n.stp??={}) as NonNullable<NetExt['stp']>&{disabledVlans?:number[]};const cur=new Set(st.disabledVlans??[]);for(const v of vs)dis?cur.add(v):cur.delete(v);st.disabledVlans=[...cur].sort((x,y)=>x-y);if(!st.disabledVlans.length)delete st.disabledVlans;});
confG.add('no spanning-tree vlan <VLIST>',(c,a)=>stpDis(c,S.expandVlans(a[0]),true)).add('spanning-tree vlan <VLIST>',(c,a)=>stpDis(c,S.expandVlans(a[0]),false));
confG.add('no spanning-tree vlan-id <VLIST> priority',(c,a)=>eosKw(c,17)??edit(c,n=>{for(const v of S.expandVlans(a[0]))if(n.stpVlan)delete n.stpVlan[String(v)];})); /* B3: EOS's spelling of the undo below */
confG.add('no spanning-tree vlan <VLIST> priority',(c,a)=>edit(c,n=>{for(const v of S.expandVlans(a[0]))if(n.stpVlan)delete n.stpVlan[String(v)];}));
confG.add('line console <LINE0>',c=>goto(c,'line',{line:'con'})).add('line vty <LINE0> <LINE1>',c=>goto(c,'line',{line:'vty'}));
/* NX-OS has no line numbers: `line vty` alone enters the vty lines (where `access-class X in` limits SSH / telnet logins); IOS still needs `0 4` (EOS is refused earlier, see EOS_IOS_ONLY) */
confG.add('line vty',c=>c.f==='nxos'?goto(c,'line',{line:'vty'}):ok(FLAV_MSG.ios.inc));
confG.add('stack backplane on',c=>stackBp(c,true)).add('stack backplane off',c=>stackBp(c,false));
const len=(l:number)=>n2ip(l===0?0:0xffffffff-(2**(32-l)-1));

// ---- interface (physical / range / subif / svi)
const ifG=g();
const sviKey=(c:Ctx)=>String(c.s.vlan);
ifG.add('exit',c=>goto(c,'config')).add('end',c=>cfgI(c));
ifG.add('description <LINE>',(c,a)=>edit(c,n=>{if(c.s.mode==='loop'){const l=n.loopbacks?.[c.s.port];if(l)l.description=a[0];return;}if(c.s.mode==='svi'){n.svis??={};(n.svis[sviKey(c)]??={}).description=a[0];}else for(const p of targets(c))ifc(n,p).description=a[0];}));
ifG.add('no description',c=>edit(c,n=>{if(c.s.mode==='loop'){if(n.loopbacks?.[c.s.port])delete n.loopbacks[c.s.port].description;return;}if(c.s.mode==='svi'){if(n.svis?.[sviKey(c)])delete n.svis[sviKey(c)].description;}else for(const p of targets(c))delete ifc(n,p).description;}));
const shut=(c:Ctx,down:boolean):R=>{
 if(c.s.mode==='svi')return edit(c,n=>{n.svis??={};(n.svis[sviKey(c)]??={}).shutdown=down||undefined;});
 if(c.s.mode==='loop')return edit(c,n=>{const l=n.loopbacks?.[c.s.port];if(l)l.shutdown=down||undefined;});
 const ts=targets(c);const nn=cloneNet(c.d);for(const p of ts){const x=ifc(nn,p) as {noShut?:boolean};if(down)delete x.noShut;else x.noShut=true;}nn.saved=false;const disabled=down?[...new Set([...c.d.disabled,...ts])]:c.d.disabled.filter(x=>!ts.includes(x));
 const t=new Date().toISOString().slice(11,23);
 const msgs=ts.flatMap(p=>{const was=!c.d.disabled.includes(p),hasCable=Boolean(cableOn(c.b,c.d.id,p));
  if(down)return was?[`%LINK-5-CHANGED: Interface ${longIf(c.d,p)}, changed state to administratively down`,...(hasCable?[`%LINEPROTO-5-UPDOWN: Line protocol on Interface ${longIf(c.d,p)}, changed state to down`]:[])]:[];
  if(was&&!S.routerIdle(c.b,c.d,p))return [];const nb=patchDevice(c.b,c.d.id,{disabled:c.d.disabled.filter(x=>x!==p)});const up=portStat(nb,at(nb,c.d.id)!,p).state==='up';
  return [`%LINK-3-UPDOWN: Interface ${longIf(c.d,p)}, changed state to ${up?'up':'down'}`,...(up?[`%LINEPROTO-5-UPDOWN: Line protocol on Interface ${longIf(c.d,p)}, changed state to up`]:[])];});
 const nbShut=patchDevice(c.b,c.d.id,{disabled,net:nn});
 if(c.rt&&down){const r2=c.rt as unknown as {clearErrDisable?:(dev:string,port:string)=>void;portSecurity?:(b:Board,id:string)=>unknown};for(const p of ts)r2.clearErrDisable?.(c.d.id,p);try{r2.portSecurity?.(nbShut,c.d.id);c.rt.ipBrief(nbShut,c.d.id);}catch{/* engine optional */}}
 return {board:nbShut,output:c.f==='ios'?msgs.map(m=>`*${t}: ${m}`).join('\n'):''};
};
ifG.add('shutdown',c=>shut(c,true)).add('no shutdown',c=>shut(c,false));
for(const sp of ['10','100','1000','10000','25000','40000','100000','auto'] as const)ifG.add(`speed ${sp}`,c=>edit(c,n=>{for(const p of targets(c))ifc(n,p).speed=sp;}));
for(const k of ['no speed','no speed <WORD>','no speed forced <WORD>','default speed','default speed <WORD>','default speed forced <WORD>'])ifG.add(k,c=>c.f==='eos'?eosNoSpeed(c):edit(c,n=>{for(const p of targets(c))delete ifc(n,p).speed;const bx=n as NetExt&{breakout?:Record<string,unknown>};delete bx.breakout?.[c.s.port.split('/')[0]];})); /* `no speed forced 25gfull` / `default speed` undo like `no speed` (EOS: eosNoSpeed joins the lanes again) */
for(const dp of ['auto','full','half'] as const)ifG.add(`duplex ${dp}`,c=>edit(c,n=>{for(const p of targets(c))ifc(n,p).duplex=dp;}));
ifG.add('no duplex',c=>edit(c,n=>{for(const p of targets(c))delete ifc(n,p).duplex;}));
ifG.add('switchport',c=>edit(c,n=>{for(const p of targets(c)){const i=ifc(n,p) as IfExt&{ip?:string;mask?:string;routed?:boolean};if(i.ip&&n.ospf&&c.f==='nxos')n.ospf.networks=n.ospf.networks.filter(x=>!(x.net===i.ip&&x.wildcard==='0.0.0.0'));delete i.routed;delete i.ip;delete i.mask;delete i.ospfArea;delete i.ospfPid;}}));
ifG.add('no switchport',c=>!isSw(c.d)?ok(caretFor(c,3)):edit(c,n=>{for(const p of targets(c))ifc(n,p).routed=true;}));
ifG.add('switchport mode access',c=>{const r=setProfiles(c,cur=>({mode:'access',vlan:cur.mode==='access'?cur.vlan:1}));return dtpClear(c,r);});
// DTP (IOS-XE): dynamic auto/desirable negotiate trunking with the neighbour; the operational mode is resolved on every command (dtpResolve)
for(const m of ['auto','desirable'] as const)ifG.add(`switchport mode dynamic ${m}`,c=>{if(c.f!=='ios')return ok(caretFor(c,c.raw.indexOf('dynamic')));const r=edit(c,n=>{for(const p of targets(c)){const x=ifc(n,p) as IfExt&{dtp?:string;nonegotiate?:boolean};x.dtp=m;delete x.nonegotiate;}});return r;});
ifG.add('switchport mode trunk',c=>{const r=setProfiles(c,cur=>({mode:'trunk',allowed:cur.mode==='trunk'?cur.allowed:Array.from({length:4094},(_,i)=>i+1)}));return dtpClear(c,r);});
ifG.add('no switchport mode',c=>setProfiles(c,cur=>({mode:'access',vlan:cur.mode==='access'?cur.vlan:1})));
ifG.add('switchport voice vlan <VLAN>',(c,a)=>edit(c,n=>{const v=Number(a[0]);ensureVlan(n,v);for(const p of targets(c))ifx(n,p).voiceVlan=v;})).add('no switchport voice vlan',c=>edit(c,n=>{for(const p of targets(c))delete ifx(n,p).voiceVlan;}));
ifG.add('switchport access vlan <VLAN>',(c,a)=>{const v=Number(a[0]);let created=false;
 {const vt=(extOf(c.d) as {vtp?:{mode:string}}).vtp;if(vt?.mode==='client'){const eff=S.effVlans(c.d,c.b,c.rt)??extOf(c.d).vlans??{};const r=setProfiles(c,()=>({mode:'access',vlan:v}));return {...r,output:eff[String(v)]||v===1?'':'% Access VLAN does not exist. Please add VLAN to the VTP server or set VTP mode to transparent'};}}const r=setProfiles(c,()=>({mode:'access',vlan:v}));if(!r.board)return r;const d2=at(r.board,c.d.id)!;const n=cloneNet(d2);created=ensureVlan(n,v);for(const p of targets(c)){const x=n.ifaces?.[p] as {dtp?:string;dtpAccessVlan?:number}|undefined;if(x?.dtp)x.dtpAccessVlan=v;}return {board:patchDevice(r.board,c.d.id,{net:n}),output:created&&c.f==='ios'?`% Access VLAN does not exist. Creating vlan ${v}`:''};});
ifG.add('no switchport access vlan',c=>setProfiles(c,()=>({mode:'access',vlan:1})));
const trunkSet=(c:Ctx,fn:(cur:number[])=>number[])=>setProfiles(c,cur=>({mode:'trunk',allowed:fn(cur.mode==='trunk'?cur.allowed:Array.from({length:4094},(_,i)=>i+1))}));
ifG.add('switchport trunk allowed vlan <VLIST>',(c,a)=>trunkSet(c,()=>S.expandVlans(a[0])));
ifG.add('switchport trunk allowed vlan add <VLIST>',(c,a)=>trunkSet(c,cur=>[...new Set([...cur,...S.expandVlans(a[0])])].sort((x,y)=>x-y)));
ifG.add('switchport trunk allowed vlan remove <VLIST>',(c,a)=>trunkSet(c,cur=>cur.filter(v=>!S.expandVlans(a[0]).includes(v))));
ifG.add('switchport trunk allowed vlan all',c=>trunkSet(c,()=>Array.from({length:4094},(_,i)=>i+1)));
ifG.add('switchport trunk allowed vlan except <VLIST>',(c,a)=>trunkSet(c,()=>Array.from({length:4094},(_,i)=>i+1).filter(v=>!S.expandVlans(a[0]).includes(v))));
ifG.add('switchport trunk allowed vlan none',c=>trunkSet(c,()=>[]));
ifG.add('no switchport trunk allowed vlan',c=>trunkSet(c,()=>Array.from({length:4094},(_,i)=>i+1)));
ifG.add('switchport trunk native vlan <VLAN>',(c,a)=>edit(c,n=>{for(const p of targets(c))ifc(n,p).nativeVlan=Number(a[0]);}));
ifG.add('no switchport trunk native vlan',c=>edit(c,n=>{for(const p of targets(c))delete ifc(n,p).nativeVlan;}));
ifG.add('switchport trunk encapsulation dot1q',c=>({output:caretFor(c,c.raw.indexOf('encapsulation'))+'\n% Tip: Catalyst 9000 (IOS-XE), NX-OS and EOS trunk only with 802.1Q — no encapsulation command is needed or accepted.'}))
 .add('switchport nonegotiate',c=>{if(c.f!=='ios')return ok(caretFor(c,c.raw.indexOf('nonegotiate')));return edit(c,n=>{for(const p of targets(c)){if(c.d.portProfiles?.[p]?.mode!=='trunk'&&c.d.portProfiles?.[p]?.mode!=='access')return '% Interface is in dynamic mode: set switchport mode access or trunk first';(ifc(n,p) as IfExt&{nonegotiate?:boolean}).nonegotiate=true;}});})
 .add('no switchport nonegotiate',c=>edit(c,n=>{for(const p of targets(c))delete (ifc(n,p) as IfExt&{nonegotiate?:boolean}).nonegotiate;}));
const setIp=(c:Ctx,ip:string,mask:string):R=>{
 if(!isMask(mask))return ok('% Bad mask 0x'+ip2n(mask).toString(16).toUpperCase()+' for address '+ip);
 if(netOf(ip,mask)===ip&&mask2len(mask)<31&&c.s.mode!=='loop')return ok(`% ${ip} overlaps with network address`);
 if(c.s.mode==='if'&&isSw(c.d)&&!extOf(c.d).ifaces?.[c.s.port]?.routed)return ok(caretFor(c,0));
 if(c.s.mode==='if-range')return ok(caretFor(c,0));
 return edit(c,n=>{
  const updNx=(oldIp:string|undefined,oaRaw:unknown)=>{if(c.f!=='nxos'||!n.ospf)return;if(oldIp)n.ospf.networks=n.ospf.networks.filter(x=>!(x.net===oldIp&&x.wildcard==='0.0.0.0'));const area=typeof oaRaw==='number'?oaRaw:oaRaw&&typeof oaRaw==='object'&&'area' in oaRaw?Number((oaRaw as {area:number}).area):undefined;if(area!==undefined&&!n.ospf.networks.some(x=>x.net===ip&&x.wildcard==='0.0.0.0'))n.ospf.networks.push({net:ip,wildcard:'0.0.0.0',area});};
  if(c.s.mode==='svi'){n.svis??={};const s=(n.svis[sviKey(c)]??={}) as {ip?:string;mask?:string;ospfArea?:unknown};updNx(s.ip,s.ospfArea);s.ip=ip;s.mask=mask;return;}
  if(c.s.mode==='loop'){n.loopbacks??={};const cur=n.loopbacks[c.s.port] as {ip?:string;mask?:string;ospfArea?:unknown}|undefined;updNx(cur?.ip,cur?.ospfArea);n.loopbacks[c.s.port]={...(n.loopbacks[c.s.port]??{}),ip,mask};return;}
  if(c.s.mode==='subif'){const i=ifc(n,c.s.port);i.sub??={};const s=i.sub[c.s.sub!];if(!s||!s.vlan)return '% Configuring IP routing on a LAN subinterface is only allowed if that\nsubinterface is already configured as part of an IEEE 802.10, IEEE 802.1Q,\nor ISL vLAN.';s.ip=ip;s.mask=mask;return;}
  const i=ifc(n,c.s.port) as IfExt&{ip?:string;mask?:string};updNx(i.ip,i.ospfArea);i.ip=ip;i.mask=mask;});
};
ifG.add('ip address <A.B.C.D> <MASK>',(c,a)=>setIp(c,a[0],a[1]));
ifG.add('ip address <CIDR>',(c,a)=>{const [ip,l]=a[0].split('/');return setIp(c,ip,len(Number(l)));});
ifG.add('no ip address',c=>edit(c,n=>{const pruneNx=(oldIp?:string)=>{if(c.f==='nxos'&&oldIp&&n.ospf)n.ospf.networks=n.ospf.networks.filter(x=>!(x.net===oldIp&&x.wildcard==='0.0.0.0'));};if(c.s.mode==='loop'){const l=n.loopbacks?.[c.s.port];if(l){pruneNx(l.ip);l.ip='';l.mask='';}}else if(c.s.mode==='svi'){const s=n.svis?.[sviKey(c)];if(s){pruneNx(s.ip);delete s.ip;delete s.mask;}}else if(c.s.mode==='subif'){const s=n.ifaces?.[c.s.port]?.sub?.[c.s.sub!];if(s){s.ip='';s.mask='';}}else for(const p of targets(c)){const i=ifc(n,p);pruneNx(i.ip);delete i.ip;delete i.mask;}}));
const hk=(c:Ctx)=>c.s.mode==='svi'?'Vlan'+c.s.vlan:c.s.mode==='subif'?`${c.s.port}.${c.s.sub}`:c.s.port;
const helperSync=(n:NetExt,k:string)=>{const list=n.helpers?.[k]??[];const v=k.match(/^Vlan(\d+)$/);if(v){n.svis??={};const sv=n.svis[v[1]]??={};sv.helper=list.length?list:undefined;return;}const [p,sb]=k.split('.');if(sb){const x=n.ifaces?.[p]?.sub?.[sb];if(x)x.helper=list.length?list:undefined;return;}ifc(n,p).helper=list.length?list:undefined;};
ifG.add('ip helper-address <A.B.C.D>',(c,a)=>edit(c,n=>{n.helpers??={};n.helpers[hk(c)]=[...new Set([...(n.helpers[hk(c)]??[]),a[0]])];helperSync(n,hk(c));}));
/* NX-OS spelling of the DHCP relay (needs `feature dhcp`) */
ifG.add('ip dhcp relay address <A.B.C.D>',(c,a)=>c.f!=='nxos'?ok(caretFor(c,3)):edit(c,n=>{n.helpers??={};n.helpers[hk(c)]=[...new Set([...(n.helpers[hk(c)]??[]),a[0]])];helperSync(n,hk(c));})).add('no ip dhcp relay address <A.B.C.D>',(c,a)=>edit(c,n=>{if(n.helpers?.[hk(c)])n.helpers[hk(c)]=n.helpers[hk(c)].filter(x=>x!==a[0]);helperSync(n,hk(c));}));
ifG.add('no ip helper-address <A.B.C.D>',(c,a)=>edit(c,n=>{if(n.helpers?.[hk(c)])n.helpers[hk(c)]=n.helpers[hk(c)].filter(x=>x!==a[0]);helperSync(n,hk(c));}));
ifG.add('ip router ospf <PID> area <AREA>',(c,a)=>{if(c.f!=='nxos')return ok(caretFor(c,3));const e=needFeature(c,'ospf',0);if(e)return ok(e);return edit(c,n=>{const ip=c.s.mode==='svi'?n.svis?.[sviKey(c)]?.ip:c.s.mode==='loop'?n.loopbacks?.[c.s.port]?.ip:n.ifaces?.[c.s.port]?.ip;n.ospf??={pid:Number(a[0]),networks:[]};const area=isIp(a[1])?ip2n(a[1]):Number(a[1]);if(ip){n.ospf.networks=n.ospf.networks.filter(x=>x.net!==ip);n.ospf.networks.push({net:ip,wildcard:'0.0.0.0',area});}if(c.s.mode==='if'){const x=ifc(n,c.s.port) as IfExt;x.ospfArea=area;x.ospfPid=Number(a[0]);}else if(c.s.mode==='loop'){const lb=(n.loopbacks??={})[c.s.port]??={ip:'',mask:''};(lb as {ospfArea?:{pid:number;area:number}}).ospfArea={pid:Number(a[0]),area};}else if(c.s.mode==='svi'){const sv=(n.svis??={})[sviKey(c)]??={};(sv as {ospfArea?:{pid:number;area:number}}).ospfArea={pid:Number(a[0]),area};}});})
 .add('no ip router ospf <PID> area <AREA>',c=>c.f!=='nxos'?ok(caretFor(c,3)):edit(c,n=>{const ip=c.s.mode==='svi'?n.svis?.[sviKey(c)]?.ip:c.s.mode==='loop'?n.loopbacks?.[c.s.port]?.ip:n.ifaces?.[c.s.port]?.ip;if(ip&&n.ospf)n.ospf.networks=n.ospf.networks.filter(x=>!(x.net===ip&&x.wildcard==='0.0.0.0'));if(c.s.mode==='if'){const x=ifc(n,c.s.port) as IfExt;delete x.ospfArea;delete x.ospfPid;}else if(c.s.mode==='loop'&&n.loopbacks?.[c.s.port])delete (n.loopbacks[c.s.port] as {ospfArea?:unknown}).ospfArea;else if(c.s.mode==='svi'&&n.svis?.[sviKey(c)])delete (n.svis[sviKey(c)] as {ospfArea?:unknown}).ospfArea;}))
 .add('no ip router ospf',c=>c.f!=='nxos'?ok(caretFor(c,3)):edit(c,n=>{const ip=c.s.mode==='svi'?n.svis?.[sviKey(c)]?.ip:c.s.mode==='loop'?n.loopbacks?.[c.s.port]?.ip:n.ifaces?.[c.s.port]?.ip;if(ip&&n.ospf)n.ospf.networks=n.ospf.networks.filter(x=>!(x.net===ip&&x.wildcard==='0.0.0.0'));if(c.s.mode==='if'){const x=ifc(n,c.s.port) as IfExt;delete x.ospfArea;delete x.ospfPid;}else if(c.s.mode==='loop'&&n.loopbacks?.[c.s.port])delete (n.loopbacks[c.s.port] as {ospfArea?:unknown}).ospfArea;else if(c.s.mode==='svi'&&n.svis?.[sviKey(c)])delete (n.svis[sviKey(c)] as {ospfArea?:unknown}).ospfArea;}));
ifG.add('ip ospf cost <N>',(c,a)=>edit(c,n=>{for(const p of targets(c))ifc(n,p).ospfCost=Number(a[0]);})).add('no ip ospf cost',c=>edit(c,n=>{for(const p of targets(c))delete ifc(n,p).ospfCost;}));
ifG.add('spanning-tree portfast edge',c=>edit(c,n=>{for(const p of targets(c))ifc(n,p).portfast=true;return c.f==='ios'?'%Warning: portfast should only be enabled on ports connected to a single\n host. Connecting hubs, concentrators, switches, bridges, etc... to this\n interface  when portfast is enabled, can cause temporary bridging loops.\n Use with CAUTION':'';})).add('spanning-tree portfast trunk',c=>edit(c,n=>{for(const p of targets(c))ifc(n,p).portfast=true;return '%Warning: portfast should only be enabled on ports connected to a single\n host. Connecting hubs, concentrators, switches, bridges, etc... to this\n interface  when portfast is enabled, can cause temporary bridging loops.\n Use with CAUTION';})).add('spanning-tree portfast edge trunk',c=>edit(c,n=>{for(const p of targets(c))ifc(n,p).portfast=true;return '';}));
/* NX-OS: passive OSPF per interface */
ifG.add('ip ospf passive-interface',c=>c.f!=='nxos'?ok(caretFor(c,8)):edit(c,n=>{if(!n.ospf)return '% OSPF is not configured';for(const p of targets(c))n.ospf.passive=[...new Set([...(n.ospf.passive??[]).filter(x=>x!=='!'+p),p])];})).add('no ip ospf passive-interface',c=>c.f!=='nxos'?ok(caretFor(c,11)):edit(c,n=>{if(!n.ospf)return;for(const p of targets(c))n.ospf.passive=(n.ospf.passive??[]).filter(x=>x!==p);}));
/* v42 FEC per interface → ifaces[p].fec 'auto'|'off'|'fc'|'rs'|'rs544' (engine: net/optlink.ts fecEffective).
   IOS-XE `fec auto|cl74|cl91|cl108|cl119|off`; NX-OS `fec auto|fc-fec|rs-fec|rs-ieee|kp-fec|off`; EOS `error-correction encoding fire-code|reed-solomon` */
{const setFec=(c:Ctx,v:string)=>edit(c,n=>{for(const p of targets(c)){const x=ifc(n,p) as {fec?:string};if(v==='auto')delete x.fec;else x.fec=v;}});
 const IOSF:Record<string,string>={auto:'auto',cl74:'fc',cl91:'rs',cl108:'rs',cl119:'rs544',off:'off'},NXF:Record<string,string>={auto:'auto','fc-fec':'fc','rs-fec':'rs','rs-ieee':'rs','kp-fec':'rs544',off:'off'};
 for(const k of new Set([...Object.keys(IOSF),...Object.keys(NXF)]))ifG.add(`fec ${k}`,c=>{const m=c.f==='nxos'?NXF[k]:c.f==='ios'?IOSF[k]:undefined;if(!m)return ok(caretFor(c,c.raw.indexOf(k)));if(targets(c).some(p=>portMedium(c.d,p)!=='fiber'))return ok('% FEC is only supported on 25G and faster optical/DAC interfaces');return setFec(c,m);});
 ifG.add('no fec',c=>c.f==='eos'?ok(caretFor(c,3)):setFec(c,'auto'));
 for(const [k,m] of [['fire-code','fc'],['reed-solomon','rs']] as const)ifG.add(`error-correction encoding ${k}`,c=>c.f!=='eos'?ok(caretFor(c,0)):setFec(c,targets(c).some(p=>/400|800|OSFP|QSFP-DD/.test(String(portStat(c.b,c.d,p).connector??'')))&&m==='rs'?'rs544':m));
 ifG.add('no error-correction encoding',c=>c.f!=='eos'?ok(caretFor(c,0)):setFec(c,'off')).add('default error-correction encoding',c=>c.f!=='eos'?ok(caretFor(c,0)):setFec(c,'auto'));}
ifG.add('spanning-tree port type edge',c=>c.f!=='nxos'?ok(caretFor(c,14)):edit(c,n=>{for(const p of targets(c))ifc(n,p).portfast=true;})).add('no spanning-tree port type edge',c=>edit(c,n=>{for(const p of targets(c))delete ifc(n,p).portfast;})); /* NX-OS edge port */
ifG.add('spanning-tree portfast',c=>edit(c,n=>{for(const p of targets(c))ifc(n,p).portfast=true;return c.f==='ios'?'%Warning: portfast should only be enabled on ports connected to a single\n host. Connecting hubs, concentrators, switches, bridges, etc... to this\n interface  when portfast is enabled, can cause temporary bridging loops.\n Use with CAUTION':'';})).add('no spanning-tree portfast',c=>edit(c,n=>{for(const p of targets(c))delete ifc(n,p).portfast;}));
ifG.add('spanning-tree bpduguard enable',c=>edit(c,n=>{for(const p of targets(c))ifc(n,p).bpduguard=true;})).add('no spanning-tree bpduguard enable',c=>edit(c,n=>{for(const p of targets(c))delete ifc(n,p).bpduguard;})).add('no spanning-tree bpduguard',c=>edit(c,n=>{for(const p of targets(c))delete ifc(n,p).bpduguard;}));
ifG.add('encapsulation dot1q <VLAN>',(c,a)=>c.s.mode!=='subif'?ok(caretFor(c,0)):edit(c,n=>{const i=ifc(n,c.s.port);i.sub??={};const cur=i.sub[c.s.sub!];i.sub[c.s.sub!]={vlan:Number(a[0]),ip:cur?.ip??'',mask:cur?.mask??''};}));
for(const o of ['sr','lr','dac','empty','cwdm4','lr4','sr4','qsa28-sr','qsa28-lr'])for(const kw of ['transceiver','optic'])ifG.add(`${kw} ${o}`,c=>optic(c,o));
ifG.add('cable-test',c=>cableTest(c)).add('diag cable-diagnostic',c=>cableTest(c)).add('test cable-diagnostics tdr',c=>cableTest(c));

// ---- vlan / router / dhcp / line
const vlanG=g();vlanG.add('exit',c=>goto(c,'config')).add('end',c=>cfgI(c));
vlanG.add('name <WORD>',(c,a)=>edit(c,n=>{n.vlans??={};for(const v of c.s.vlans??[c.s.vlan!])n.vlans[String(v)]=a[0].slice(0,32);})).add('no name',c=>edit(c,n=>{for(const v of c.s.vlans??[c.s.vlan!])if(n.vlans)n.vlans[String(v)]=`VLAN${String(v).padStart(4,'0')}`;}));
const rtrG=g();rtrG.add('exit',c=>goto(c,'config')).add('end',c=>cfgI(c));
const osp=(c:Ctx,fn:(o:NonNullable<NetExt['ospf']>)=>string|void)=>edit(c,n=>{if(!n.ospf)return '% OSPF process not configured';return fn(n.ospf);});
/* EOS: `network 10.1.1.0/24 area 0` (prefix form) */
rtrG.add('network <CIDR> area <AREA>',(c,a)=>{if(c.f==='ios')return ok(caretFor(c,c.raw.indexOf(a[0])));const [p,l]=a[0].split('/');const w=len(Number(l)).split('.').map(x=>255-Number(x)).join('.');return osp(c,o=>{const area=isIp(a[1])?ip2n(a[1]):Number(a[1]);o.networks=o.networks.filter(x=>!(x.net===p&&x.wildcard===w));o.networks.push({net:p,wildcard:w,area});});});
rtrG.add('no network <CIDR> area <AREA>',(c,a)=>{if(c.f==='ios')return ok(caretFor(c,c.raw.indexOf(a[0])));const [p,l]=a[0].split('/');const w=len(Number(l)).split('.').map(x=>255-Number(x)).join('.');return osp(c,o=>{o.networks=o.networks.filter(x=>!(x.net===p&&x.wildcard===w));});});
rtrG.add('network <A.B.C.D> <WILD> area <AREA>',(c,a)=>osp(c,o=>{const area=isIp(a[2])?ip2n(a[2]):Number(a[2]);o.networks=o.networks.filter(x=>!(x.net===a[0]&&x.wildcard===a[1]));o.networks.push({net:a[0],wildcard:a[1],area});}));
rtrG.add('no network <A.B.C.D> <WILD> area <AREA>',(c,a)=>osp(c,o=>{o.networks=o.networks.filter(x=>!(x.net===a[0]&&x.wildcard===a[1]));}));
rtrG.add('router-id <A.B.C.D>',(c,a)=>{const had=(extOf(c.d).ospf?.networks.length??0)>0;const r=osp(c,o=>{o.routerId=a[0];});if(!had)return r;return {...r,output:r.output||'% OSPF: Reload or use "clear ip ospf process" command, for this to take effect'};}).add('no router-id',c=>osp(c,o=>{delete o.routerId;}));
rtrG.add('passive-interface <IFX>',(c,a)=>osp(c,o=>{const L=(o.passive??[]).filter(x=>x!=='!'+a[0]);o.passive=L.includes('default')?L:[...new Set([...L,a[0]])];})).add('no passive-interface <IFX>',(c,a)=>osp(c,o=>{const L=(o.passive??[]).filter(x=>x!==a[0]);o.passive=L.includes('default')?[...new Set([...L,'!'+a[0]])]:L;}));
rtrG.add('no passive-interface default',c=>osp(c,o=>{o.passive=[];}));
rtrG.add('passive-interface default',c=>osp(c,o=>{o.passive=['default'];}));
rtrG.add('default-information originate',c=>osp(c,o=>{o.defaultOriginate=true;})).add('default-information originate always',c=>osp(c,o=>{o.defaultOriginate='always';})).add('no default-information originate',c=>osp(c,o=>{delete o.defaultOriginate;})).add('auto-cost reference-bandwidth <N>',(c,a)=>{const v=Number(a[0]);if(!(v>=1&&v<=4294967))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));const r=osp(c,o=>{(o as {refBw?:number}).refBw=v;});return {...r,output:(r.output?r.output+'\n':'')+'% OSPF: Reference bandwidth is changed.\n        Please ensure reference bandwidth is consistent across all routers.'};})
 .add('no auto-cost reference-bandwidth',c=>osp(c,o=>{delete (o as {refBw?:number}).refBw;}))
 .add('log-adjacency-changes',c=>osp(c,o=>{(o as {logAdj?:string}).logAdj='on';})).add('log-adjacency-changes detail',c=>osp(c,o=>{(o as {logAdj?:string}).logAdj='detail';})).add('no log-adjacency-changes',c=>osp(c,o=>{(o as {logAdj?:string}).logAdj='off';}));
const dhcpG=g();dhcpG.add('exit',c=>goto(c,'config')).add('end',c=>cfgI(c));
const pool=(c:Ctx,fn:(p:NonNullable<NetExt['dhcpPools']>[number])=>string|void)=>edit(c,n=>{const p=n.dhcpPools?.find(x=>x.name===c.s.pool);if(!p)return '% Pool removed';foldExcluded(n);const r=fn(p);syncExcluded(n);return r;}); /* fold before the edit: syncExcluded rebuilds every pool's list from the global one (checker round 1) */
dhcpG.add('network <A.B.C.D> <MASK>',(c,a)=>isMask(a[1])?pool(c,p=>{p.network=netOf(a[0],a[1]);p.mask=a[1];}):ok('% Invalid mask'));
dhcpG.add('network <A.B.C.D> <SLASH>',(c,a)=>pool(c,p=>{p.mask=len(Number(a[1].slice(1)));p.network=netOf(a[0],p.mask);}));
dhcpG.add('network <CIDR>',(c,a)=>{const [ip,l]=a[0].split('/');return pool(c,p=>{p.mask=len(Number(l));p.network=netOf(ip,p.mask);});});
dhcpG.add('default-router <A.B.C.D>',(c,a)=>pool(c,p=>{p.gateway=a[0];})).add('no default-router',c=>pool(c,p=>{delete p.gateway;}));
dhcpG.add('dns-server <A.B.C.D>',(c,a)=>pool(c,p=>{p.dns=a[0];})).add('no dns-server',c=>pool(c,p=>{delete p.dns;}));
dhcpG.add('no network',c=>pool(c,p=>{p.network='';p.mask='';})).add('domain-name <WORD>',(c,a)=>pool(c,p=>{(p as {domain?:string}).domain=a[0];})).add('no domain-name',c=>pool(c,p=>{delete (p as {domain?:string}).domain;}));
const setLease=(c:Ctx,dd:number,h=0,m=0)=>pool(c,p=>{(p as {leaseMin?:number}).leaseMin=dd*1440+h*60+m;});
dhcpG.add('lease <N>',(c,a)=>setLease(c,Number(a[0]))).add('lease <N> <N>',(c,a)=>setLease(c,Number(a[0]),Number(a[1]))).add('lease <N> <N> <N>',(c,a)=>setLease(c,Number(a[0]),Number(a[1]),Number(a[2]))).add('lease infinite',c=>setLease(c,36500));
const lineG=g();lineG.add('exit',c=>goto(c,'config')).add('end',c=>cfgI(c));
const lin=(c:Ctx,fn:(l:NonNullable<NonNullable<NetExt['lines']>['con']>&{transport?:string})=>void)=>edit(c,n=>{n.lines??={};const k=c.s.line??'con';fn((n.lines[k]??={}) as never);});
lineG.add('login authentication <WORD>',(c,a)=>{const x=(extOf(c.d) as NetExt&{aaa?:{newModel?:boolean;login?:Record<string,unknown>}}).aaa;if(!x?.newModel)return ok('% AAA: `aaa new-model` is required for login authentication lists');if(a[0]!=='default'&&!x.login?.[a[0]])return ok(`AAA: Warning authentication list "${a[0]}" is not defined for LOGIN.`);return edit(c,n=>{const x=n as NetExt&{vtyAuthList?:string;conAuthList?:string};if(c.s.line==='con')x.conAuthList=a[0];else x.vtyAuthList=a[0];});})
 .add('no login authentication',c=>edit(c,n=>{const x=n as NetExt&{vtyAuthList?:string;conAuthList?:string};if(c.s.line==='con')delete x.conAuthList;else delete x.vtyAuthList;}));
lineG.add('stopbits <N>',(c,a)=>['1','2'].includes(a[0])?ok():ok(caretFor(c,c.raw.lastIndexOf(a[0])))).add('stopbits 1.5',()=>ok());
lineG.add('password <N> <WORD>',(c,a)=>{const pw=a[0]==='7'?type7Decode(a[1]):a[0]==='0'?a[1]:undefined;if(pw===undefined)return ok(caretFor(c,c.raw.indexOf(a[0])));return lin(c,l=>{l.password=pw;});});
lineG.add('password <WORD>',(c,a)=>lin(c,l=>{l.password=a[0];})).add('no password',c=>lin(c,l=>{delete l.password;}));
type Vty=NonNullable<NetExt['vty']>;
const vtyE=(c:Ctx,fn:(v:Vty)=>void,lineFn:(l:{password?:string;login?:boolean;transport?:string})=>void=()=>{})=>{const r=lin(c,lineFn);if(c.s.line!=='vty')return r;const d2=at(r.board!,c.d.id)!;const n2=cloneNet(d2);const cur:Vty=n2.vty??{transport:['ssh','telnet'],login:n2.lines?.vty?.login===false?'none':'line'};fn(cur);n2.vty=cur;return {...r,board:patchDevice(r.board!,c.d.id,{net:n2})};};
lineG.add('login',c=>vtyE(c,v=>{v.login='line';},l=>{l.login=true;})).add('no login',c=>vtyE(c,v=>{v.login='none';},l=>{l.login=false;})).add('login local',c=>vtyE(c,v=>{v.login='local';},l=>{l.login=true;}));
for(const tp of ['ssh','telnet','all','none'] as const)lineG.add(`transport input ${tp}`,c=>vtyE(c,v=>{v.transport=tp==='all'?['ssh','telnet']:tp==='none'?[]:[tp];},l=>{l.transport=tp;}));
lineG.add('transport input ssh telnet',c=>vtyE(c,v=>{v.transport=['ssh','telnet'];})).add('transport input telnet ssh',c=>vtyE(c,v=>{v.transport=['ssh','telnet'];}));
/* IOS stores the vty ACL in `vty.acl`; NX-OS (`line vty`) and EOS (`management ssh` › `ip access-group X in`) store `mgmtAcl`, the field every non-IOS OS shares (the engine reads `vty.acl ?? mgmtAcl`) */
lineG.add('access-class <WORD> in',(c,a)=>c.f==='nxos'?edit(c,n=>{n.mgmtAcl=a[0];}):vtyE(c,v=>{v.acl=a[0];})).add('no access-class <WORD> in',c=>c.f==='nxos'?edit(c,n=>{delete n.mgmtAcl;}):vtyE(c,v=>{delete v.acl;}));
lineG.add('ip access-group <WORD> in',(c,a)=>c.f!=='eos'?ok(caretFor(c,0)):edit(c,n=>{n.mgmtAcl=a[0];})).add('no ip access-group <WORD> in',c=>c.f!=='eos'?ok(caretFor(c,0)):edit(c,n=>{delete n.mgmtAcl;}));
lineG.add('exec-timeout <N> <N>',(c,a)=>lin(c,l=>{(l as {timeout?:string}).timeout=`${a[0]} ${a[1]}`;})).add('logging synchronous',c=>lin(c,l=>{(l as {sync?:boolean}).sync=true;}));

const aclG=g();const bgpG=g(),bgpNbrG=g(),hsrpG=g(),mlagG=g(),vxlanG=g(),macvrfG=g(),isakmpG=g(),tsetG=g(),iprofG=g(),cmapG=g(),tunG=g(),mgmtG=g(),xG=g(),vrfctxG=g(),classmapG=g(),policymapG=g(),pmclassG=g(),coppG=g();aclG.add('exit',c=>goto(c,'config')).add('end',c=>cfgI(c));
const grammarFor:Record<CliMode,G>={user:userG,exec:execG,config:confG,if:ifG,'if-range':ifG,subif:ifG,svi:ifG,loop:ifG,po:ifG,acl:aclG,vlan:vlanG,router:rtrG,bgp:bgpG,bgpnbr:bgpNbrG,hsrp:hsrpG,mlag:mlagG,isakmp:isakmpG,mgmt:mgmtG,x:xG,vrfctx:vrfctxG,classmap:classmapG,policymap:policymapG,pmclass:pmclassG,copp:coppG,tset:tsetG,ipsecprof:iprofG,cmap:cmapG,tunnel:tunG,vxlan:vxlanG,macvrf:macvrfG,dhcp:dhcpG,line:lineG};

// ------------------------------------------------------------------ handlers needing more code
function ospfNb(c:Ctx){const ns=(c.rt?.ospfNeighbors(c.b,c.d.id)??[]) as {routerId:string;neighbor:string;iface:string;state:string;role?:string;priority?:number;address?:string}[];
 const role=(x:typeof ns[number])=>x.state.includes('/')?x.state:`${x.state}/${x.role??(x.state==='FULL'?'DR':'-')}`;
 const ifn=(x:typeof ns[number])=>S.ifDisplay(c.d,resolveIf(c.d,x.iface)??x.iface,c.f!=='nxos');
 if(c.f==='nxos')return [` OSPF Process ID ${extOf(c.d).ospf?.pid??1} VRF default`,` Total number of neighbors: ${ns.length}`,' Neighbor ID     Pri State            Up Time  Address         Interface',...ns.map(x=>` ${x.routerId.padEnd(15)} ${String(x.priority??1).padStart(3)} ${role(x).padEnd(16)} 01:12:44 ${(x.address??x.neighbor).padEnd(15)} ${ifn(x)}`)].join('\n');
 return ['','Neighbor ID     Pri   State           Dead Time   Address         Interface',...ns.map(x=>`${x.routerId.padEnd(15)} ${String(x.priority??1).padStart(3)}   ${role(x).padEnd(15)} 00:00:3${hash(x.routerId)%10}    ${(x.address??x.neighbor).padEnd(15)} ${ifn(x)}`)].join('\n');}
function enterIf(c:Ctx,v:string,errPos=0):R{
 {const dm=v.match(/^Dialer(\d+)$/i);if(dm){if(c.f!=='ios')return ok(caretFor(c,errPos));return {...edit(c,n=>{const x=n as NetExt&{dialers?:Record<string,unknown>};x.dialers??={};x.dialers[dm[1]]??={pool:0,ip:'negotiated'};}),session:{...c.s,mode:'x',cobj:`dialer:${dm[1]}`}};}}
 if(v==='Mgmt0'||resolveIf(c.d,v)==='Mgmt0')return {...edit(c,n=>{(n as NetExt&{mgmt?:Mgmt}).mgmt??={};}),session:{mode:'mgmt',port:'Mgmt0',history:c.s.history}};
 {const tm=v.match(/^tu(?:n(?:n(?:e(?:l)?)?)?)?(\d+)$/i);if(tm)return tun(c,tm[1]);}
 const pc=v.match(/^Port-channel(\d+)$/);
 if(pc){const e=c.f==='nxos'?needFeature(c,'lacp',0):'';if(e&&false)return ok(e);const r=edit(c,n=>{n.portChannels??={};n.portChannels[pc[1]]??={};});return {...r,session:{mode:'po',port:pc[1],history:c.s.history}};}
 const lo=v.match(/^Loopback(\d+)$/);
 if(lo){const r=edit(c,n=>{const x=n as NetExt&{loopbacks?:Record<string,{ip:string;mask:string;description?:string;shutdown?:boolean}>};x.loopbacks??={};x.loopbacks[lo[1]]??={ip:'',mask:''};});return {...r,output:extOf(c.d).loopbacks?.[lo[1]]?'':(c.f==='ios'?`*${new Date().toISOString().slice(11,23)}: %LINEPROTO-5-UPDOWN: Line protocol on Interface Loopback${lo[1]}, changed state to up`:''),session:{mode:'loop',port:lo[1],history:c.s.history}};}
 const m=v.match(/^Vlan(\d+)$/);
 if(m){if(!isSw(c.d))return ok(caretFor(c,errPos||10));const e=needFeature(c,'interface-vlan',c.raw.toLowerCase().indexOf('v',3));if(e)return ok(e);const r=edit(c,n=>{n.svis??={};n.svis[m[1]]??={};});return {...r,session:{mode:'svi',port:'',vlan:Number(m[1]),history:c.s.history}};}
 const [p,sub]=v.split('.');
 if(sub){if(isSw(c.d)&&!extOf(c.d).ifaces?.[p]?.routed)return ok(caretFor(c,c.raw.indexOf('.')));return {session:{mode:'subif',port:p,sub,history:c.s.history}};}
 return {session:{mode:'if',port:p,history:c.s.history}};
}
function stackBp(c:Ctx,en:boolean):R{if(!isSw(c.d)||!c.d.stackOn)return ok('% Stack this switch onto another switch first.');return {board:patchDevice(c.b,c.d.id,{stackBackplane:en}),output:`Switch stack backplane ${en?'enabled':'disabled'}.`};}
function stackOut(c:Ctx){const chain=stackChain(c.b,c.d.id);if(chain.length<=1)return `${c.d.name}: standalone chassis (not stacked).`;return ['Switch/Stack Mac Address : '+fmtMac(portStat(c.b,chain[0],ports(chain[0])[0]).mac,'cisco'),'                                             H/W   Current','Switch#   Role    Mac Address     Priority Version  State ','-------------------------------------------------------------',...chain.map((m,i)=>`${i===0?'*':' '}${i+1}       ${(i===0?'Active':'Member').padEnd(7)} ${fmtMac(portStat(c.b,m,ports(m)[0]).mac,'cisco')}     ${15-i}      V02     ${i===0||m.stackBackplane?'Ready':'Removed'}`)].join('\n');}
function optic(c:Ctx,o:string):R{const p=c.s.port,d=c.d;
 if(!p||!ports(c.d).includes(p)||portMedium(d,p)!=='fiber')return ok(`% ${p?longIf(d,p):'This interface'} is not a transceiver cage.`);
 const nextOp=(o==='empty'?'empty':o.toUpperCase()) as OpticKind;
 // QSFP cages take QSFP modules (or an SFP optic only inside a QSA28 adapter)
 {const cls=cageClassOf(d,p);if(cls&&nextOp!=='empty'&&!isQsfpOpt(nextOp))return ok(`% ${cliName(d,p)} is a ${cls} cage: ${o.toUpperCase()} is an SFP optic. Use a ${cls} module (cwdm4 / lr4 / sr4) or a QSA28 adapter (qsa28-sr / qsa28-lr, then speed 25000).`);
  if(!cls&&isQsfpOpt(nextOp))return ok(`% ${cliName(d,p)} is not a QSFP cage: ${o.toUpperCase()} does not fit.`);}
 if(nextOp==='DAC'&&!portSupportsSfp28Dac(c.d,p))return ok(`Cannot select SFP28 DAC at ${cliName(d,p)}: ${endpointConnectorText(c.d,p)}. Use a 25 Gb/s SFP28-capable slot.`);
 return {board:patchDevice(c.b,c.d.id,{optics:{...c.d.optics,[p]:nextOp}}),output:`${cliName(d,p)} transceiver set to ${portTransceiverLabel(c.d,p,nextOp)}.`};}
function cableTest(c:Ctx):R{const p=c.s.port,d=c.d;const cb=cableOn(c.b,c.d.id,p);
 if(!cb)return ok(`Cable diagnostic (${cliName(d,p)}): No cable attached.`);
 const det=linkDetail(c.b,cb),cont=cb.type==='sfp28-dac'||(!cb.type&&portMedium(d,p)==='fiber'&&portOptic(c.d,p)==='DAC')?'Twinax electrical':cableMaterial(cb)==='fiber'?'Optical':'Copper pair';
 return ok(`Cable diagnostic (${cliName(d,p)} · ${cableLabel(cb)}): ${det.up?`${cont} continuity OK · Termination nominal`:det.reason}`);}
function transceivers(c:Ctx){const d=c.d,b=c.b;const f=orderedPorts(d).filter(p=>portMedium(d,p)==='fiber');if(!f.length)return '% No transceivers are present on this device.';
 const tbl=S.transceiverTable(b,d);const notes=f.filter(p=>!portStat(b,d,p).dom&&(d.optics?.[p]||cableOn(b,d.id,p)));if(tbl&&!notes.length)return tbl;
 if(tbl)return tbl+'\n\n'+legacyTx(c,notes);return legacyTx(c,f);}
function legacyTx(c:Ctx,f:string[]){const d=c.d,b=c.b;
 return 'Transceiver diagnostics:\n'+f.map(p=>{const op=portOptic(d,p),label=portTransceiverLabel(d,p);const cb=cableOn(b,d.id,p),up=cb?linkDetail(b,cb).up:false;if(op==='empty'||(!d.optics?.[p]&&!cb))return `${cliName(d,p).padEnd(10)} transceiver not present`;
  if(op==='DAC'||/DAC/.test(String(op)))return `${cliName(d,p).padEnd(10)} ${label} · Optical DOM: N/A · ${!cb?'unplugged':up?'twinax link OK':'no twinax carrier'}`;
  return `${cliName(d,p).padEnd(10)} ${label} · TX: ${d.disabled.includes(p)?'-40.0 dBm (off)':'-2.1 dBm'} · RX: ${!cb?'-40.0 dBm (unplugged)':up?'-2.9 dBm (ok)':'-40.0 dBm (LOS / mismatch)'}`;}).join('\n');}
function dom(c:Ctx,p:string){const d=c.d,st=portStat(c.b,d,p);if(!st.dom)return `${cliName(d,p)}: transceiver ${portMedium(d,p)==='fiber'?portTransceiverLabel(d,p):'not present (RJ-45 port)'} has no digital optical monitoring.`;
 const D=st.dom,f=(v:number,hi:number,hw:number,lw:number,la:number)=>v>=hi?'++':v>=hw?'+ ':v<=la?'--':v<=lw?'- ':'  ',n=cliName(d,p).padEnd(9),num=(v:number,w=17)=>v.toFixed(1).padStart(6).padEnd(w);
 const rx=D.rx<=-30?-40:D.rx,biasHi=D.wavelength===850?12:85;
 const sec=(title:string,unit:string,row:string,th:string)=>['',`                              High Alarm  High Warn  Low Warn   Low Alarm`,`           ${title.padEnd(19)}Threshold   Threshold  Threshold  Threshold`,`Port       ${('('+unit+')').padEnd(19)}(${unit})${' '.repeat(Math.max(1,11-unit.length-2))}(${unit})${' '.repeat(Math.max(1,10-unit.length-2))}(${unit})${' '.repeat(Math.max(1,10-unit.length-2))}(${unit})`,'---------  -----------------  ----------  ---------  ---------  ---------',`${n}  ${row}${th}`];
 return ['ITU Channel not available (Wavelength not available),','Transceiver is internally calibrated.','mA: milliamperes, dBm: decibels (milliwatts), NA or N/A: not applicable.','++ : high alarm, +  : high warning, -  : low warning, -- : low alarm.','A2D readouts (if they differ), are reported in parentheses.','The threshold values are calibrated.',
  ...sec('Temperature','Celsius',num(D.temp),'   75.0        70.0        0.0       -5.0'),
  ...sec('Voltage','Volts',D.volt.toFixed(2).padStart(6).padEnd(17),'   3.63        3.46       3.13       2.97'),
  ...sec('Current','mA',num(D.bias),`   ${biasHi.toFixed(1).padStart(4)}        ${(biasHi-1).toFixed(1).padStart(4)}        ${(D.wavelength===850?2:10).toFixed(1).padStart(4)}       ${(D.wavelength===850?1:5).toFixed(1).padStart(4)}`),
  ...sec('Optical Transmit Power','dBm',(D.tx.toFixed(1).padStart(6)+' '+f(D.tx,3.4,2.4,D.lowWarn,D.lowAlarm)).padEnd(17),`    3.4         2.4      ${D.lowWarn.toFixed(1).padStart(5)}      ${D.lowAlarm.toFixed(1).padStart(5)}`),
  ...sec('Optical Receive Power','dBm',(rx.toFixed(1).padStart(6)+' '+f(rx,3.4,2.4,D.lowWarn,D.lowAlarm)).padEnd(17),`    3.4         2.4      ${D.lowWarn.toFixed(1).padStart(5)}      ${D.lowAlarm.toFixed(1).padStart(5)}`)].join('\n');}
function loShow(c:Ctx,k:string){const l=extOf(c.d).loopbacks?.[k];if(!l)return caretFor(c,c.raw.trim().lastIndexOf(' ')+1);return [`Loopback${k} is ${l.shutdown?'administratively down':'up'}, line protocol is ${l.shutdown?'down':'up'} `,'  Hardware is Loopback',...(l.description?[`  Description: ${l.description}`]:[]),...(l.ip?[`  Internet address is ${l.ip}/${mask2len(l.mask)}`]:[]),'  MTU 1514 bytes, BW 8000000 Kbit/sec, DLY 5000 usec, ','     reliability 255/255, txload 1/255, rxload 1/255','  Encapsulation LOOPBACK, loopback not set','  Keepalive set (10 sec)','  Last input never, output never, output hang never','  Last clearing of "show interface" counters never','  Input queue: 0/75/0/0 (size/max/drops/flushes); Total output drops: 0','  5 minute input rate 0 bits/sec, 0 packets/sec','  5 minute output rate 0 bits/sec, 0 packets/sec','     0 packets input, 0 bytes, 0 no buffer','     0 packets output, 0 bytes, 0 underruns'].join('\n');}
/* AUDIT-2 A369: EOS `show interfaces` in the EOS layout even without the engine's port detail (no runtime / stateless view) —
   "is up, line protocol is up (connected)", "Hardware is Ethernet", "Ethernet MTU … bytes, BW … kbit", "Full-duplex, 1Gb/s, auto negotiation: on"; no DLY / ARPA / keepalive */
function eosShowIf(c:Ctx,p:string){const d=c.d,st=portStat(c.b,d,p),C=st.counters,cfg=extOf(d).ifaces?.[p] as (IfExt&{description?:string;ip?:string;mask?:string;mtu?:number;routed?:boolean})|undefined;const up=st.state==='up';
 const maxMb=st.speed||({RJ45:1000,'SFP+':10000,SFP28:25000,QSFP:100000} as Record<string,number>)[st.connector]||(portMedium(d,p)==='fiber'?10000:1000);const routed=!isSw(d)||!!cfg?.routed;
 const spd=(m:number)=>m>=1000?`${m/1000}Gb/s`:`${m}Mb/s`;const mac=fmtMac(st.mac,'cisco');const lk=st.state==='disabled'?'disabled':up?'connected':'notconnect';
 return [`${longIf(d,p)} is ${st.state==='disabled'?'administratively down':up?'up':'down'}, line protocol is ${up?'up':'down'} (${lk})`,`  Hardware is Ethernet, address is ${mac} (bia ${mac})`,...(cfg?.description?[`  Description: ${cfg.description}`]:[]),...(cfg?.ip&&cfg.mask?[`  Internet address is ${cfg.ip}/${mask2len(cfg.mask)}`,`  Broadcast address is 255.255.255.255`]:[]),
  `  ${routed?'IP MTU':'Ethernet MTU'} ${cfg?.mtu??(routed?1500:9214)} bytes, BW ${maxMb*1000} kbit`,`  ${up?'Full-duplex':'Unknown duplex'}, ${up?spd(st.speed||maxMb):'Unconfigured speed'}, auto negotiation: ${st.connector==='RJ45'?'on':'off'}, uni-link: n/a`,
  up?`  Up ${String(hash(d.id+p)%24).padStart(2,'0')} hours, ${hash(p+d.id)%60} minutes`:'  Down never','  Loopback Mode : None','  0 link status changes since last clear','  Last clearing of "show interface" counters never',
  `  5 minutes input rate ${C?.inRate??0} bps (0.0% with framing overhead), ${Math.round((C?.inRate??0)/8/512)} packets/sec`,`  5 minutes output rate ${C?.outRate??0} bps (0.0% with framing overhead), ${Math.round((C?.outRate??0)/8/512)} packets/sec`,
  `     ${C?.inPkts??0} packets input, ${C?.inBytes??0} bytes`,'     Received 0 broadcasts, 0 multicast','     0 runts, 0 giants',`     ${C?.inErr??0} input errors, ${C?.crc??0} CRC, 0 alignment, 0 symbol, ${C?.drops??0} input discards`,'     0 PAUSE input',
  `     ${C?.outPkts??0} packets output, ${C?.outBytes??0} bytes`,'     Sent 0 broadcasts, 0 multicast','     0 output errors, 0 collisions','     0 late collision, 0 deferred, 0 output discards','     0 PAUSE output'].join('\n');}
/* AUDIT-2 A376: NX-OS 9000 `show interface` layout on the stateless path too (no runtime): "EthernetX is up" (no line protocol),
   "admin state is up, Dedicated Interface", "Hardware: <speeds> Ethernet, address: …", "BW … Kbit , DLY 10 usec" — no "Hardware is", Kbit/sec or Keepalive
   (https://www.cisco.com/c/en/us/td/docs/dcn/nx-os/nexus9000/106x/configuration/troubleshooting/cisco-nexus-9000-series-nx-os-troubleshooting-guide-106x/m-troubleshooting-ports.html) */
function nxShowIf(c:Ctx,p:string){const d=c.d,st=portStat(c.b,d,p),C=st.counters,cfg=extOf(d).ifaces?.[p] as (IfExt&{description?:string;ip?:string;mask?:string;mtu?:number;routed?:boolean;shutdown?:boolean})|undefined;const up=st.state==='up';
 const maxMb=st.speed||({RJ45:1000,'SFP+':10000,SFP28:25000,QSFP:100000} as Record<string,number>)[st.connector]||(portMedium(d,p)==='fiber'?10000:1000);const routed=!isSw(d)||!!cfg?.routed;const mac=fmtMac(st.mac,'cisco');
 const hwSp=nxHwSpeeds(maxMb);const pr=routed?undefined:portProfile(d,p);
 const stt=st.state==='disabled'?'down (Administratively down)':up?'up':'down (Link not connected)';
 return [`${longIf(d,p)} is ${stt}`,`admin state is ${st.state==='disabled'?'down':'up'}, Dedicated Interface`,`  Hardware: ${hwSp} Ethernet, address: ${mac} (bia ${mac})`,...(cfg?.description?[`  Description: ${cfg.description}`]:[]),...(cfg?.ip&&cfg.mask?[`  Internet Address is ${cfg.ip}/${mask2len(cfg.mask)}`]:[]),
  `  MTU ${cfg?.mtu??1500} bytes, BW ${maxMb*1000} Kbit , DLY 10 usec`,'  reliability 255/255, txload 1/255, rxload 1/255','  Encapsulation ARPA, medium is broadcast',`  Port mode is ${routed?'routed':pr?.mode==='trunk'?'trunk':'access'}`,
  `  ${up?'full':'auto'}-duplex, ${up?`${(st.speed||maxMb)/1000} Gb/s`:'auto-speed'}, media type is ${maxMb>=1000?`${maxMb/1000}G`:'1G'}`,'  Beacon is turned off','  Auto-Negotiation is turned off  FEC mode is Auto','  Input flow-control is off, output flow-control is off','  Auto-mdix is turned off','  Rate mode is dedicated','  Switchport monitor is off','  EtherType is 0x8100',
  `  Last link flapped ${up?`${String(hash(d.id+p)%24).padStart(2,'0')}:${String(hash(p+d.id)%60).padStart(2,'0')}:00`:'never'}`,'  Last clearing of "show interface" counters never','  0 interface resets',
  `  30 seconds input rate ${C?.inRate??0} bits/sec, ${Math.round((C?.inRate??0)/8/512)} packets/sec`,`  30 seconds output rate ${C?.outRate??0} bits/sec, ${Math.round((C?.outRate??0)/8/512)} packets/sec`,
  '  RX',`    ${C?.inPkts??0} unicast packets  0 multicast packets  0 broadcast packets`,`    ${C?.inPkts??0} input packets  ${C?.inBytes??0} bytes`,`    0 runts  0 giants  ${C?.crc??0} CRC  0 no buffer`,`    ${C?.inErr??0} input error  0 short frame  0 overrun   0 underrun  0 ignored`,`    0 input with dribble  ${C?.drops??0} input discard`,
  '  TX',`    ${C?.outPkts??0} unicast packets  0 multicast packets  0 broadcast packets`,`    ${C?.outPkts??0} output packets  ${C?.outBytes??0} bytes`,'    0 output error  0 collision  0 deferred  0 late collision','    0 lost carrier  0 no carrier  0 babble  0 output discard'].join('\n');}
function showIf(c:Ctx,p:string){if(c.f==='eos'&&!/^Se/i.test(p))return eosShowIf(c,p);if(c.f==='nxos'&&!/^Se/i.test(p))return nxShowIf(c,p);const d=c.d,st=portStat(c.b,d,p),C=st.counters,cfg=extOf(d).ifaces?.[p];const line=st.state==='up'?'up':st.state==='disabled'?'administratively down':'down',proto=st.state==='up'?'up (connected)':'down (notconnect)';
 const LC=PH.liveCounters(c.b,d,p);const up=st.state==='up',inR=LC.inBps,outR=LC.outBps,isSwp=isSw(d)&&!cfg?.routed;
 const maxMb=st.speed||({RJ45:1000,'SFP+':10000,SFP28:25000,QSFP:100000} as Record<string,number>)[st.connector]||(portMedium(d,p)==='fiber'?10000:1000);const hw=maxMb>=100000?'Hundred Gigabit Ethernet':maxMb>=25000?'Twenty Five Gigabit Ethernet':maxMb>=10000?'Ten Gigabit Ethernet':'Gigabit Ethernet';const mtu=(cfg as IfExt|undefined)?.mtu??1500;const pps=(bps:number)=>Math.round(bps/8/(LC.measured?512:96));
 const last=!cableOn(c.b,d.id,p)?'never':`00:${String(hash(d.id+p)%60).padStart(2,'0')}:${String(hash(p+d.id)%60).padStart(2,'0')}`;
 const siLp=/^Se/i.test(p)?(c.rt as unknown as {serialInfo?:(b:Board,id:string,p:string)=>{lineProtocol:boolean}})?.serialInfo?.(c.b,d.id,p)?.lineProtocol:undefined;
 return [`${longIf(d,p)} is ${line}, line protocol is ${c.f==='ios'&&isSw(d)?proto:(siLp??up)?'up':'down'}`,/^Se/i.test(p)?'  Hardware is NIM-2T':`  Hardware is ${hw}, address is ${fmtMac(st.mac,'cisco')} (bia ${fmtMac(st.mac,'cisco')})`,
  ...(cfg?.description?[`  Description: ${cfg.description}`]:[]),...(cfg?.ip?[`  Internet address is ${cfg.ip}/${mask2len(cfg.mask!)}`]:[]),
  /^Se/i.test(p)?`  MTU 1500 bytes, BW ${(cfg as {bandwidth?:number}|undefined)?.bandwidth??1544} Kbit/sec, DLY ${(cfg as {delay?:number}|undefined)?.delay?((cfg as {delay:number}).delay*10):20000} usec,`:`  MTU ${mtu} bytes, BW ${(cfg as {bandwidth?:number}|undefined)?.bandwidth??maxMb*1000} Kbit/sec, DLY ${(cfg as {delay?:number}|undefined)?.delay?((cfg as {delay:number}).delay*10):10} usec,`,`     reliability 255/255, txload ${Math.max(1,Math.round(outR/((/^Se/i.test(p)?1.544:maxMb)*1e6)*255))}/255, rxload ${Math.max(1,Math.round(inR/((/^Se/i.test(p)?1.544:maxMb)*1e6)*255))}/255`,...(/^Se/i.test(p)?(()=>{const x=cfg as {encapsulation?:string}|undefined;const si=(c.rt as unknown as {serialInfo?:(b:Board,id:string,p:string)=>{encapsulation:string;lineProtocol:boolean;reason?:string}})?.serialInfo?.(c.b,d.id,p);const enc=si?.encapsulation??x?.encapsulation??'hdlc';const lp=si?si.lineProtocol:up;const ppp=enc==='ppp';return [ppp?`  Encapsulation PPP, LCP ${lp?'Open':up?'Closed':'Listen'}${lp?', multilink Closed\n  Open: IPCP, CDPCP, loopback not set':', loopback not set'}`:`  Encapsulation ${enc.toUpperCase()}, crc 16, loopback not set`,'  Keepalive set (10 sec)',...(si?.reason&&!lp?[`  ${si.reason}`]:[])];})():['  Encapsulation ARPA, loopback not set','  Keepalive set (10 sec)']),
  ...(/^Se/i.test(p)?[]:[(()=>{const x=cfg as {duplex?:string;speed?:string|number}|undefined;const fd=x?.duplex&&x.duplex!=='auto'?x.duplex:undefined,fs=x?.speed&&x.speed!=='auto'?Number(x.speed):undefined;/* the same forced/negotiated values as `show interfaces status` */
   const dup=fd?`${fd==='half'?'Half':'Full'}-duplex`:up?'Full-duplex':'Auto-duplex';const spd=fs?(fs>=1000?`${fs/1000}Gb/s`:`${fs}Mb/s`):up?st.speedLabel.replace(' Gb/s','Gb/s').replace(' Mb/s','Mb/s'):'Auto-speed';return `  ${dup}, ${spd}, media type is ${typeCol(d,p)}`;})(),'  input flow-control is off, output flow-control is unsupported ','  ARP type: ARPA, ARP Timeout 04:00:00']),`  Last input ${up&&LC.lastInS!==undefined?'00:00:'+String(LC.lastInS).padStart(2,'0'):'never'}, output ${up&&outR?'00:00:0'+Math.min(9,Math.round(8*96/Math.max(1,outR))):'never'}, output hang never`,`  Last clearing of "show interface" counters ${LC.cleared?ago2(Date.now()-LC.cleared):'never'}`,
  '  Input queue: 0/2000/0/0 (size/max/drops/flushes); Total output drops: 0','  Queueing strategy: fifo','  Output queue: 0/40 (size/max)',
  `  5 minute input rate ${inR} bits/sec, ${pps(inR)} packets/sec`,`  5 minute output rate ${outR} bits/sec, ${pps(outR)} packets/sec`,
  `     ${LC.inPkts} packets input, ${LC.inBytes} bytes, 0 no buffer`,`     Received ${LC.bcast} broadcasts (${LC.mcast} multicasts)`,'     0 runts, 0 giants, 0 throttles ',`     ${st.state==='down'?C.inErr:0} input errors, ${C.crc} CRC, 0 frame, 0 overrun, 0 ignored`,
  `     ${LC.outPkts} packets output, ${LC.outBytes} bytes, 0 underruns`,'     0 output errors, 0 collisions, 0 interface resets',
  ...(isSwp?[]:[]),...(st.poe&&st.poe.status==='delivering'?[`  PoE: delivering ${st.poe.watts} W, class ${st.poe.cls} to ${st.poe.device}`]:[]),...(c.f==='ios'?[]:[`  Last link flapped ${last}`])].join('\n');}
function powerInline(c:Ctx,only?:string){const ps=poeSummary(c.b,c.d);if(!ps)return `% ${c.d.name} does not supply PoE.`;const d=c.d;
 const poePorts=orderedPorts(d).filter(p=>portMedium(d,p)!=='fiber'&&!/^(Mg|Con|Sk)/.test(p)&&(!only||p===only));
 const row=(p:string)=>{const st=portStat(c.b,d,p);const x=st.poe;const on=x?.status==='delivering';return `${cliName(d,p).padEnd(10)} ${(d.disabled.includes(p)?'off':'auto').padEnd(6)} ${(on?'on':'off').padEnd(10)} ${(x?.watts??0).toFixed(1).padStart(7)} ${(on?(x?.device||'Ieee PD'):'n/a').slice(0,19).padEnd(19)} ${(on&&x?.cls?String(x.cls):'n/a').padEnd(5)} ${(x as {max?:number}|undefined)?.max?.toFixed(1)??'30.0'}`;};
 const head=['Interface  Admin  Oper       Power   Device              Class Max','                             (Watts)                            ','---------- ------ ---------- ------- ------------------- ----- ----'];
 if(only)return [...head,...poePorts.map(row)].join('\n');
 return ['Module   Available     Used     Remaining','          (Watts)     (Watts)    (Watts)','------   ---------   --------   ---------',`1          ${ps.budget.toFixed(1).padStart(6)}   ${ps.used.toFixed(1).padStart(8)}   ${(ps.budget-ps.used).toFixed(1).padStart(9)}`,'',...head,...poePorts.map(row)].join('\n');}
function dhcpPool(c:Ctx){const n=extOf(c.d);return (n.dhcpPools??[]).map(p=>{if(!p.network)return `\nPool ${p.name} :\n Utilization mark (high/low)    : 100 / 0\n Subnet size (first/next)       : 0 / 0 \n Total addresses                : 0\n Leased addresses               : 0`;
 const total=2**(32-mask2len(p.mask))-2,leased=bindings(c).filter(x=>inSubnet(x.ip,p.network,p.mask)).length,first=n2ip(ip2n(p.network)+1),last=n2ip(ip2n(p.network)+total);
 return [``,`Pool ${p.name} :`,' Utilization mark (high/low)    : 100 / 0',' Subnet size (first/next)       : 0 / 0 ',` Total addresses                : ${total}`,` Leased addresses               : ${leased}`,' Pending event                  : none',' 1 subnet is currently in the pool :',' Current index        IP address range                    Leased addresses',` ${n2ip(ip2n(first)+leased).padEnd(20)} ${first.padEnd(16)} - ${last.padEnd(16)}  ${leased}`].join('\n');}).join('\n');}
function bindings(c:Ctx){const pools=extOf(c.d).dhcpPools??[];return c.b.devices.filter(x=>x.id!==c.d.id&&x.net?.lease&&pools.some(p=>p.network&&inSubnet(x.net!.lease!.ip,p.network,p.mask))).map(x=>({ip:x.net!.lease!.ip,mac:portStat(c.b,x,ports(x)[0]).mac}));}
function dhcpBinding(c:Ctx){const lm=((extOf(c.d).dhcpPools??[])[0] as {leaseMin?:number}|undefined)?.leaseMin??1440;const exp=new Date(Date.now()+lm*60000);const ts=exp.toLocaleString('en-US',{month:'short',day:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true}).replace(',','');
 const n=extOf(c.d);const ifFor=(ip:string)=>{for(const [v,sv] of Object.entries(n.svis??{}))if(sv.ip&&sv.mask&&inSubnet(ip,sv.ip,sv.mask))return `Vlan${v}`;for(const p of ports(c.d)){const x=n.ifaces?.[p];if(x?.ip&&x.mask&&inSubnet(ip,x.ip,x.mask))return longIf(c.d,p);for(const [k,sb] of Object.entries(x?.sub??{}))if(sb.ip&&inSubnet(ip,sb.ip,sb.mask))return `${longIf(c.d,p)}.${k}`;}return 'Unknown';};
 const cid=(m:string)=>{const h=('01'+m.replace(/:/g,''));return h.replace(/^(.{4})(.{4})(.{4})(.{2})$/,'$1.$2.$3.$4');};
 return ['Bindings from all pools not associated with VRF:','IP address      Client-ID/              Lease expiration        Type       State      Interface','                Hardware address/','                User name',...bindings(c).map(x=>`${x.ip.padEnd(15)} ${cid(x.mac).padEnd(23)} ${ts.padEnd(23)} Automatic  Active     ${ifFor(x.ip)}`)].join('\n');}

function srcIp(c:Ctx,src?:string):string|undefined{
 if(!src)return;if(isIp(src))return src;const n=extOf(c.d);
 const lo=src.match(/^(?:lo|loopback)\s*(\d+)$/i);if(lo)return n.loopbacks?.[lo[1]]?.ip||undefined;
 const v=src.match(/^vlan\s*(\d+)$/i);if(v)return n.svis?.[v[1]]?.ip;const p=resolveIf(c.d,src);return p?n.ifaces?.[p]?.ip:undefined;
}
type Rep={from?:string;kind?:string;ttl?:number;type?:string};
function ping(c:Ctx,target:string,count:number,source?:string,vrf?:string,ex?:{size?:number;df?:boolean;ttl?:number}):R{
 {const vm=target.match(/^vrf (\S+) (?:ip )?(\S+)$/);if(vm){vrf=vm[1];target=vm[2];}}
 if(/\s/.test(target.trim())&&!c.b.devices.some(x=>x.name.toLowerCase()===target.trim().toLowerCase())){const w=target.trim().split(/\s+/)[1];return ok(caretFor(c,c.raw.lastIndexOf(w)));}
 const userVrf=vrf!==undefined&&Boolean((extOf(c.d) as NetExt&{vrfs?:Record<string,unknown>}).vrfs?.[vrf]); /* v45: VRF-Lite / L3VPN customer VRFs */
 if(vrf!==undefined&&!userVrf){const mv=mgmtVrfOf(c);if(!mv||mv.toLowerCase()!==vrf.toLowerCase())return ok(c.f==='nxos'?`% VRF ${vrf} does not exist or has no interfaces`:`% VRF ${vrf} does not have a usable source address`);}
 if(!c.rt){
  const q=target.toLowerCase(),t=c.b.devices.find(x=>x.id!==c.d.id&&(x.name.toLowerCase()===q||x.name.toLowerCase().includes(q)||x.id.toLowerCase()===q));
  if(!t)return ok(isIp(target)?`Type escape sequence to abort.\nSending ${count}, 100-byte ICMP Echos to ${target}, timeout is 2 seconds:\n${'.'.repeat(count)}\nSuccess rate is 0 percent (0/${count})`:unresolvedPing(c,target));
  const res=diagnosePath(c.b,c.d.id,t.id);const good=res.hops.length>0&&res.hops.every(h=>h.ok);
  return {output:`${good?'!!!!!':'.....'} Success rate is ${good?100:0} percent (${good?5:0}/5) to ${t.name}\n${res.message}`,trace:res};
 }
 let src=srcIp(c,source);if(source&&!src)return ok(`% Invalid source interface - ${source}`);
 if(!src&&userVrf){const n=extOf(c.d) as NetExt&{ifaces?:Record<string,{vrf?:string;ip?:string}>;svis?:Record<string,{vrf?:string;ip?:string}>;loopbacks?:Record<string,{vrf?:string;ip?:string}>};src=[...Object.values(n.ifaces??{}),...Object.values(n.svis??{}),...Object.values(n.loopbacks??{})].find(x=>x?.vrf===vrf&&x.ip)?.ip;} /* a VRF ping sources from an address in that VRF, so the reply routes back inside the VPN */
 const ip=isIp(target)||isIp6(target)?target:c.rt.resolve(c.b,target);
 if(!ip)return ok(unresolvedPing(c,target));
 const r=c.rt.ping(c.b,c.d.id,ip,{count,...(src?{source:src}:{}),...(vrf!==undefined?{vrf:userVrf?vrf:'management'}:{}),...(ex?.size?{size:ex.size}:{}),...(ex?.df?{df:true}:{}),...(ex?.ttl?{ttl:ex.ttl}:{})} as never);
 if(c.f==='ios'&&isIp6(ip)){const reps=(r as {replies?:Rep[]}).replies;const t=pingTally(r.events,c.d.id,count,r.ok);const good=reps?reps.filter(x=>x.kind==='reply'||x.type==='echo-reply'||x.type==='reply').length:t.replies;const marks=reps?Array.from({length:count},(_,i)=>{const x=reps[i];return !x?'.':x.type==='echo-reply'||x.kind==='reply'||x.type==='reply'?'!':x.type?.startsWith('unreachable')?(x.type==='unreachable-admin'?'A':'U'):'.';}).join(''):'!'.repeat(good)+'.'.repeat(count-good);
  return {events:r.events,output:['Type escape sequence to abort.',`Sending ${count}, ${ex?.size??100}-byte ICMP Echos to ${ip.toUpperCase()}, timeout is 2 seconds:`,...(src?[`Packet sent with a source address of ${src.toUpperCase()}`]:[]),marks,`Success rate is ${Math.round(good/count*100)} percent (${good}/${count})${good?', round-trip min/avg/max = 0/1/1 ms':''}`].join('\n')};}
 if(c.f==='ios'&&r.output.length)return {events:r.events,output:(src?r.output.map(l=>l.startsWith('Sending')?l+`\nPacket sent with a source address of ${src} `:l):r.output).join('\n')};
 const reps=(r as {replies?:Rep[]}).replies;const t=pingTally(r.events,c.d.id,count,r.ok);const good=reps?reps.filter(x=>!x.kind||x.kind==='reply'||x.type==='echo-reply').length:t.replies;
 if(c.f==='eos'){const rs=(reps??[]) as (Rep&{rtt?:number;ttl?:number})[];const okR=rs.filter(x=>x.type==='echo-reply');const rtts=okR.map(x=>x.rtt??0.1);const mn=Math.min(...rtts),mx=Math.max(...rtts),avg=rtts.reduce((a2,b2)=>a2+b2,0)/(rtts.length||1);
  /* EOS pings from Linux: the kernel resolves ARP before the first echo, so no IOS-style first-packet loss */
  const lines=Array.from({length:count},(_,i)=>{const x=rs[i];if(!x)return '';if(x.type==='echo-reply')return `80 bytes from ${ip}: icmp_seq=${i+1} ttl=${x.ttl??64} time=${(x.rtt??0.1).toFixed(3)} ms`;if(x.type&&x.type.startsWith('unreachable'))return `From ${x.from} icmp_seq=${i+1} Destination ${x.type==='unreachable-host'?'Host':'Net'} Unreachable`;return '';}).filter(Boolean);
  const got=okR.length;return {events:r.events,output:[`PING ${ip} (${ip}) 72(100) bytes of data.`,...lines,'',`--- ${ip} ping statistics ---`,`${count} packets transmitted, ${got} received, ${Math.round((count-got)/count*100)}% packet loss, time ${count-1}ms`,...(got?[`rtt min/avg/max/mdev = ${mn.toFixed(3)}/${avg.toFixed(3)}/${mx.toFixed(3)}/${((mx-mn)/2).toFixed(3)} ms, ipg/ewma ${(avg*1.2).toFixed(3)}/${avg.toFixed(3)} ms`]:[])].join('\n')};}
 if(c.f==='nxos'){const rs=(reps??[]) as (Rep&{rtt?:number;seq?:number})[];const lines=Array.from({length:count},(_,i)=>{const x=rs[i];if(!x)return `Request ${i} timed out`;if(x.type==='echo-reply')return `64 bytes from ${ip}: icmp_seq=${i} ttl=${x.ttl??254} time=${(x.rtt??1).toFixed(3)} ms`;if(x.type&&x.type.startsWith('unreachable'))return `From ${x.from}: icmp_seq=${i} Destination ${x.type==='unreachable-host'?'Host':'Net'} Unreachable`;return `Request ${i} timed out`;});
  const ok2=rs.filter(x=>x.type==='echo-reply'),rt2=ok2.map(x=>x.rtt??1),mn=Math.min(...rt2),mx=Math.max(...rt2),avg=rt2.reduce((a2,b2)=>a2+b2,0)/(rt2.length||1);
  return {events:r.events,output:[`PING ${ip} (${ip})${src?` from ${src}`:''}: 56 data bytes`,...lines,'',`--- ${ip} ping statistics ---`,`${count} packets transmitted, ${ok2.length} packets received, ${((count-ok2.length)/count*100).toFixed(2)}% packet loss`,...(ok2.length?[`round-trip min/avg/max = ${mn.toFixed(3)}/${avg.toFixed(3)}/${mx.toFixed(3)} ms`]:[])].join('\n')};}
 return {events:r.events,output:r.output.join('\n')||[`Type escape sequence to abort.`,`Sending ${count}, 100-byte ICMP Echos to ${ip}, timeout is 2 seconds:`,t.marks,`Success rate is ${Math.round(good/count*100)} percent (${good}/${count})`].join('\n')};
}
/* an unresolvable name, in each OS's words: IOS tries DNS, NX-OS refuses the host, EOS runs Linux ping/traceroute */
const unresolvedPing=(c:Ctx,t:string)=>c.f==='nxos'?`% Invalid host/interface ${t}`:c.f==='eos'?`ping: ${t}: Name or service not known`:`Translating "${t}"...domain server (255.255.255.255)\n% Unrecognized host or address, or protocol not running.`;
const unresolvedTrace=(c:Ctx,t:string)=>c.f==='nxos'?`% Invalid host/interface ${t}`:c.f==='eos'?`${t}: Name or service not known\nCannot handle "host" cmdline arg \`${t}' on position 1 (argc 1)`:`Translating "${t}"...domain server (255.255.255.255)\n% Unrecognized host or address, or protocol not running.`;
function trace(c:Ctx,target0:string):R{let target=target0;let vrf:string|undefined;{const vm=target.match(/^vrf (\S+) (?:ip )?(\S+)$/);if(vm){vrf=vm[1];target=vm[2];}}
 if(!c.rt)return ok('% Traceroute needs the network simulation engine (not loaded).');
 const ip=isIp(target)||isIp6(target)?target:c.rt.resolve(c.b,target);
 if(!ip)return ok(unresolvedTrace(c,target));
 const r=(c.rt.traceroute as unknown as (b:Board,f:string,t:string,o?:{vrf?:string})=>ReturnType<NetRuntime["traceroute"]>)(c.b,c.d.id,ip,vrf?{vrf}:undefined);
 if(c.f==='ios'&&isIp6(ip)){const hops=hopsFrom(r.output,r.events,r);return {events:r.events,output:['Type escape sequence to abort.',`Tracing the route to ${ip.toUpperCase()}`,'',...hops.map((h,i)=>`  ${i+1} ${h?`${h.toUpperCase()} ${1+hash(h)%3} msec ${hash(h+'b')%2} msec ${1+hash(h+'c')%2} msec`:'*  *  *'}`)].join('\n')};}
 if(c.f==='ios'&&r.output.length)return {events:r.events,output:r.output.join('\n')};
 const hops=hopsFrom(r.output,r.events,r);
 return {events:r.events,output:[`traceroute to ${ip} (${ip}), 30 hops max, 40 byte packets`,...hops.map((h,i)=>` ${i+1}  ${h?`${h} (${h})  ${(1+hash(h)%9/10).toFixed(3)} ms  ${(1+hash(h+'b')%9/10).toFixed(3)} ms  ${(1+hash(h+'c')%9/10).toFixed(3)} ms`:'* * *'}`)].join('\n')};
}

// ------------------------------------------------------------------ entry
const FLAV_MSG={ios:{inv:"% Invalid input detected at '^' marker.",inc:'% Incomplete command.'},nxos:{inv:"% Invalid command at '^' marker.",inc:"% Incomplete command at '^' marker."},eos:{inv:"% Invalid input",inc:'% Incomplete command'}} as const;
export function runIos(b:Board,d:Device,session:CliSession,raw:string,rt?:NetRuntime):CliResult{
 if(session.mode==='config'&&/^(no )?vlan \d/.test(raw.trim())&&(extOf(d) as NetExt&{vtp?:{mode:string}}).vtp?.mode==='client')return {board:b,session:{...session,history:[...(session.history??[]),raw.trim()].slice(-50)},output:'VTP VLAN configuration not allowed when device is in CLIENT mode.'};
 /* v45 QA P1-9: IOS-only lines are refused on NX-OS like the real parser, with the NX-OS way to do it */
 if(flavorOf(d)==='nxos'&&session.mode!=='user'&&session.mode!=='exec'){const l=raw.trim();const hit=NX_IOS_ONLY.find(([re])=>re.test(l));if(hit){const pr0=prompt(d,session);const tok=l.split(/\s+/);const at=hit[2]??0;const pos=tok.slice(0,at).join(' ').length+(at?1:0);
  return {board:b,session:{...session,history:[...(session.history??[]),l].slice(-50)},output:`${' '.repeat(pr0.length+1+pos)}^\n% Invalid command at '^' marker.\n% Tip: ${hit[1]}`};}}
 /* v49 QA P1-3 (A198/A199): IOS SSH / domain lines on EOS — SSH is on by default and lives under `management ssh`; the domain is `dns domain` */
 if(flavorOf(d)==='eos'&&session.mode!=='user'&&session.mode!=='exec'){const l=raw.trim();const hit=EOS_IOS_ONLY.find(([re])=>re.test(l));if(hit){const pr0=prompt(d,session);const tok=l.split(/\s+/);const at=hit[2]??0;const pos=tok.slice(0,at).join(' ').length+(at?1:0);
  return {board:b,session:{...session,history:[...(session.history??[]),l].slice(-50)},output:`${' '.repeat(pr0.length+1+pos)}^\n% Invalid input\n% Tip: ${hit[1]}`};}}
 // datasheet enforcement: unsupported features are refused like the real OS; licence-gated ones warn
 if(session.mode!=='user'&&session.mode!=='exec'){const g=gateLine(d,raw.trim(),session);if(g?.deny){const pr0=prompt(d,session);return {board:b,session:{...session,history:[...(session.history??[]),raw.trim()].slice(-50)},output:`${' '.repeat(pr0.length+1)}^\n% Invalid input detected at '^' marker.\n% Tip: ${g.deny}`};}
  if(g?.refuse)return {board:b,session:{...session,history:[...(session.history??[]),raw.trim()].slice(-50)},output:g.refuse};
  if(g?.warn){const r=runIos0(b,d,session,raw,rt);return /% /.test(r.output)?r:{...r,output:[r.output,g.warn].filter(Boolean).join('\n')};}}
 const rec=errRecover(b,d,rt);const b1=rec?.board??b;let r0=runIos0(b1,d,session,raw,rt);
 /* IOS parser: a line that fails in a configuration sub-mode is retried at global configuration (and leaves the sub-mode when it works) */
 if(/% Invalid (input|command)/.test(r0.output)&&!['user','exec','config'].includes(session.mode)&&!session.setup&&!session.confirm){
  /* a command the current sub-mode does not know is tried in the enclosing modes, as the IOS / NX-OS / EOS parsers do
     (neighbor → router bgp, address-family → router bgp, vlan (EVPN) → router bgp, then global config) */
  const PARENT:Partial<Record<CliMode,CliMode>>={bgpnbr:'bgp',macvrf:'bgp',pmclass:'policymap',hsrp:'if'};const tries:CliSession[]=[];
  if((session as {af?:string}).af)tries.push({...session,af:undefined} as CliSession);
  const pm=PARENT[session.mode];if(pm)tries.push({...session,mode:pm,nbr:undefined,macvrf:undefined,af:undefined} as CliSession);
  tries.push({mode:'config',port:'',history:session.history});
  for(const t of tries){const g=runIos0(b1,d,t,raw,rt);if(!/% (Invalid|Incomplete|Ambiguous)/.test(g.output)){r0=g;break;}}}if(/% Invalid (input|command)/.test(r0.output)){const reg=notSimulatedMessage(raw.trim());const ns=reg?undefined:notSimulated(raw.trim());if(reg)r0.output+=`\n${reg}`;else if(ns)r0.output+=`\n% Not simulated in Network Atlas: ${ns}`;};const out=rec?.log?(rec.log+(r0.output?'\n'+r0.output:'')):r0.output;let bb=keepBaseline(r0.board??b1,d);{const v0=(extOf(d) as NetExt&{vtp?:{mode:string;revision?:number}}).vtp;const nd=at(bb,d.id);if(v0&&v0.mode==='server'&&nd&&JSON.stringify(extOf(nd).vlans??{})!==JSON.stringify(extOf(d).vlans??{})){const n2=cloneNet(nd) as NetExt&{vtp?:{revision?:number}};n2.vtp={...n2.vtp!,revision:(v0.revision??0)+1};bb=patchDevice(bb,d.id,{net:n2});}}return {...r0,board:bb,output:consoleLog(at(bb,d.id)??d,out)};
}
function runIos0(b:Board,d:Device,session:CliSession,raw:string,rt?:NetRuntime):CliResult{
 const f=flavorOf(d)==='nxos'?'nxos':flavorOf(d)==='eos'?'eos':'ios';
 if(/^\s*!/.test(raw)&&session.mode!=='user'&&session.mode!=='exec')return {board:b,session,output:''}; /* `!` comment lines of a pasted running-config are ignored in configuration modes */
 if((f==='eos'||f==='nxos')&&session.mode!=='user'&&session.mode!=='exec'&&/^(sh(o(w)?)?|ping|traceroute|clear|dir|terminal)\b/i.test(raw.trim())&&!/^show\s*$/.test(raw.trim())){const r=runIos0(b,d,{...session,mode:'exec'},raw,rt);return {...r,session:{...session,history:r.session.history}};} /* EOS and NX-OS accept EXEC commands in configuration modes (no `do` needed) */
 const msgs=FLAV_MSG[f];
 const s:CliSession={...session};
 const line=raw.replace(/\t/g,' ');const trimmed=line.trim();
 const hist=trimmed&&!trimmed.endsWith('?')?[...(s.history??[]),trimmed].slice(-50):s.history;
 const pr=prompt(d,s);
 const done=(r:R):CliResult=>({board:r.board??b,session:{...(r.session??s),history:hist},output:r.output??'',...(r.trace?{trace:r.trace}:{}),...(r.events?{events:r.events}:{})});
 if((s.confirm as string)==='clearctr'){delete s.confirm;if(/^(n|no)$/i.test(trimmed))return done({output:'',session:s});PH.clearCounters(d);return done({session:s,output:`${syslogStamp(d)}%CLEAR-5-COUNTERS: Clear counter on all interfaces by console`});}
 if(s.confirm==='reloadsave'){delete s.confirm;if(/^(y|ye|yes)$/i.test(trimmed)){const r=save({b,d,s,f:flavorOf(d),raw:'',rt} as never);return done({board:r.board,session:{...s,confirm:'reload'},output:'Building configuration...\n[OK]\nProceed with reload? [confirm]'});}if(/^(n|no)$/i.test(trimmed))return done({board:b,session:{...s,confirm:'reload'},output:'Proceed with reload? [confirm]'});if(/^(c|cancel)$/i.test(trimmed))return done({board:b,session:s,output:''});return done({board:b,session:{...s,confirm:'reloadsave'},output:'% Please answer \'yes\' or \'no\'.\nSystem configuration has been modified. Save? [yes/no]: '});}
 if(s.confirm==='reload'){delete s.confirm;if(/^(n|no)$/i.test(trimmed)||(flavorOf(d)==='nxos'&&!/^(y|yes)$/i.test(trimmed)))return done({output:'',session:s});const r=doReload(b,d);const nd=at(r.board,d.id)!;return {board:r.board,session:{mode:'user',port:'',history:s.history,...(needsSetup(nd)?{setup:{step:0,vals:{},wait:true}}:{})} as CliSession,output:r.lines.join('\n'),stream:{lines:r.lines,ms:Math.round(4000/r.lines.length)}};}
 if(s.confirm==='rsa'){delete s.confirm;const bits=trimmed?Number(trimmed):512;if(!(bits>=360&&bits<=4096))return {board:b,session:s,output:'% Value out of range (360-4096)\nHow many bits in the modulus [512]: ',...{}};const r=genKeys(b,d,bits);return {board:r.board,session:{...s,history:s.history},output:r.output};}
 if(s.confirm==='fwgo'||s.confirm==='copytftp'){const r=fwConfirm(FWA,{b,d,s,f:flavorOf(d),raw:line,rt},line);return {board:r.board??b,session:r.session??{...s,confirm:undefined},output:r.output??'',...(r.stream?{stream:r.stream}:{})};}
 if(s.confirm==='conret'){const bn=extOf(d).banner;return {board:b,session:{...s,confirm:'conuser'},output:`${bn?`\n${bn}\n`:''}\nUser Access Verification\n\nUsername: `};}
 if(s.confirm==='conuser'){if(!trimmed)return {board:b,session:s,output:'Username: '};return {board:b,session:{...s,confirm:'conpass',conUser:trimmed},output:'Password: '};}
 if(s.confirm==='conpass'){const user=s.conUser??'';const r=consoleAaa(b,d,user,raw,rt);const base={mode:'user' as CliMode,port:'',history:s.history};
  if(r.ok)return {board:b,session:r.priv>=15?{...base,mode:'exec'}:base,output:'',...(r.events?.length?{events:r.events}:{})};
  return {board:b,session:{...base,confirm:'conuser'},output:'% Authentication failed\n\nUsername: ',...(r.events?.length?{events:r.events}:{})};}
 if(s.confirm==='password'){const n=extOf(d);delete s.confirm;const good=n.enableSecret!==undefined?secretOk({secret:n.enableSecret,secretType:(n as {enableSecretType?:string}).enableSecretType},trimmed):trimmed===n.enablePassword;if(good)return {board:b,session:{mode:'exec',port:'',history:s.history},output:''};const tries=(s.tries??0)+1;if(tries>=3)return {board:b,session:{mode:'user',port:'',history:s.history},output:'% Bad secrets\n'};return {board:b,session:{...s,confirm:'password',tries},output:'Password: '};}
 if(!trimmed)return done({});
 if(rt){const nb=syncSticky(b,d,rt);if(nb!==b){b=nb;d=at(b,d.id)!;}}
 if(/^(\^z|ctrl-z|\x1a)$/i.test(trimmed))return done(s.mode==='user'||s.mode==='exec'?{}:{session:{mode:'exec',port:'',history:s.history},output:f==='ios'?`*${new Date().toISOString().slice(11,23)}: %SYS-5-CONFIG_I: Configured from console by console`:''});
 CUR=d;
 const ctx:Ctx={b,d,s,rt,raw:line,f};
 // `do` from configuration modes
 const inConfig=!['user','exec'].includes(s.mode);
 if(inConfig&&/^do(\s|$)/i.test(trimmed)){
  const rest=trimmed.replace(/^do\s*/i,'');if(!rest)return done({output:caret(pr,line.indexOf(trimmed)+2,msgs.inc)});
  const sub=runIos(b,d,{...s,mode:'exec'},rest,rt);return {...sub,session:{...s,history:hist}};
 }
 // output modifiers: show … | include|exclude|begin|section|count
 const mod=line.replace(/^\s+/,'').match(/^(.*?\S)\s*\|\s*(include|inc|incl|i|exclude|exc|excl|e|begin|beg|b|section|sec|s|count|cou|c|grep|head|last|egrep)\s(.*)$/i)??trimmed.match(/^(.*?\S)\s*\|\s*(include|inc|incl|i|exclude|exc|excl|e|begin|beg|b|section|sec|s|count|cou|c|grep|head|last|egrep)\s*(.*)$/i); /* the pattern keeps trailing spaces (`| include Gi `) */
 if(mod&&/^(sh|sho|show|do\s)/i.test(mod[1])){
  const base=runIos(b,d,{...s},mod[1],rt);const re=(()=>{try{return new RegExp((mod[3]||'.*').replace(/^"|"$/g,''));}catch{return new RegExp(mod[3].replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));}})();
  const lines=base.output.split('\n'),kw=mod[2].toLowerCase(),k=kw==='grep'||kw==='egrep'?'i':kw[0];
  if(kw==='head'||kw==='last'){const nn=Number((mod[3].match(/\d+/)??['10'])[0]);return {...base,output:(kw==='head'?lines.slice(0,nn):lines.slice(-nn)).join('\n'),session:{...base.session,history:hist}};}
  let outL:string[];
  if(k==='i'&&/^-v\s/.test(mod[3]))outL=lines.filter(l=>!new RegExp(mod[3].slice(3).trim().replace(/^"|"$/g,'')).test(l));
  else if(k==='i')outL=lines.filter(l=>re.test(l));else if(k==='e')outL=lines.filter(l=>!re.test(l));
  else if(k==='b'){const i=lines.findIndex(l=>re.test(l));outL=i<0?[]:lines.slice(i);}
  else if(k==='s'){outL=[];let on=false;for(const l of lines){if(!/^\s/.test(l))on=re.test(l);if(on)outL.push(l);}}
  else outL=[`Number of lines which match regexp = ${lines.filter(l=>re.test(l)).length}`];
  return {...base,output:outL.join('\n'),session:{...base.session,history:hist}};
 }
 /* v40: per-port shows render the engine's PortDetail (src/cli/portshow.ts) — the same object as the port hover card */
 if(!inConfig&&/^sh/i.test(trimmed)){const ps=portShow(b,d,rt,trimmed);if(ps!==undefined)return done({output:ps});}
 /* privilege-1 shows (everything except running/startup-config, archive, tech-support, debugging, crypto keys, aaa …) behave
    the same in user EXEC as in privileged EXEC: run them from the privileged grammar so the output is identical */
 const G=s.mode==='user'&&!trimmed.endsWith('?')&&userShowAsExec(trimmed)?execG:grammarFor[s.mode];
 if(trimmed.endsWith('?')){
  const h=G.help(line,helpHide(d,s));
  if('lines' in h)return done({output:h.lines.join('\n')});
  return done({output:errText(h.error,pr,msgs,line)});
 }
 let res=G.parse(line);
 // sub-config modes fall back to global config (IOS lets you jump to `interface …`, `vlan …`, `router …`)
 if(res.kind!=='ok'&&inConfig&&s.mode!=='config'){const alt=confG.parse(line);if(alt.kind==='ok'||(alt.kind!=='invalid'||res.kind==='invalid'&&alt.depth>res.depth))res=alt.kind==='ok'||res.kind==='invalid'?alt:res;}
 if(res.kind!=='ok'&&inConfig&&/^int(e(r(f(a(c(e)?)?)?)?)?)?\s+\S/i.test(trimmed)){CUR=undefined;const name=trimmed.replace(/^\S+\s+(range\s+)?/i,'');return done({output:errText(res,pr,msgs,line),session:{mode:'config',port:'',history:s.history}});} /* the real IOS error only; the coaching line comes from coach.ts */
 if(res.kind==='ok'){const r0=res.run({...ctx},res.args) as R|string;const r:R=typeof r0==='string'?{output:r0}:r0;CUR=undefined;return done(r);}
 CUR=undefined;
 if(res.kind==='invalid'&&res.depth===0&&!inConfig&&trimmed.split(/\s+/).length===1&&f==='ios')return done({output:`Translating "${trimmed}"...domain server (255.255.255.255)\n% Unknown command or computer name, or unable to find computer address`});
 return done({output:errText(res,pr,msgs,line)});
}
function errText(r:ParseResult<Ctx>,pr:string,msgs:{inv:string;inc:string},line:string):string{
 if(r.kind==='ambiguous')return `% Ambiguous command:  "${line.trim().replace(/\?$/,'')}"`;
 if(r.kind==='incomplete')return msgs.inc;
 if(r.kind==='invalid')return caret(pr,r.pos,msgs.inv);
 return '';
}
export function completeIos(d:Device,s:CliSession,raw:string):string{
 CUR=d;
 try{
  const G=grammarFor[s.mode]??execG;
  const fill=(arg:Arg,word:string)=>{if(arg!==ifArg&&arg!==ifxArg&&arg!==rangeArg)return;const w=word.toLowerCase();
   const [,ta,tn]=w.match(/^([a-z-]*)(.*)$/)!;const fits=(nm:string)=>{const [,a,n]=nm.toLowerCase().match(/^([a-z-]*)(.*)$/)!;return a.startsWith(ta)&&n.startsWith(tn);};
   const p=ports(d).find(p=>fits(longIf(d,p))||fits(cliName(d,p)));return p?longIf(d,p):undefined;};
  let out=G.complete(raw,fill);
  if(out===raw&&s.mode!=='config'&&!['user','exec'].includes(s.mode))out=confG.complete(raw,fill);
  if(out===raw)return raw;
  const G2=G.walk(out.trimEnd()) && !('error' in G.walk(out.trimEnd()))?G:confG;
  return G2.expand(out);
 }finally{CUR=undefined;}
}

// ================================================================== round-2 additions
const ifx=(n:NetExt,p:string)=>ifc(n,p) as NonNullable<NetExt['ifaces']>[string]&IfExt;
/** In (config-subif) mode, per-interface features (ACL, NAT) belong to the subinterface, not the parent port. */
const subx=(c:Ctx,n:NetExt):IfExt|undefined=>{if(c.s.mode!=='subif')return;const i=ifc(n,c.s.port);i.sub??={};return (i.sub[c.s.sub!]??={vlan:0,ip:'',mask:''}) as unknown as IfExt;};
const xOf=(d:Device,p:string)=>(extOf(d).ifaces?.[p]??{}) as NonNullable<NetExt['ifaces']>[string]&IfExt;
// ---- EtherChannel
for(const m of ['active','passive','on','desirable','auto'] as const)ifG.add(`channel-group <N> mode ${m}`,(c,a)=>{
 if(c.s.mode!=='if'&&c.s.mode!=='if-range')return ok(caretFor(c,0));
 if(c.f==='nxos'&&(m==='active'||m==='passive')){const e=needFeature(c,'lacp',c.raw.indexOf(m));if(e)return ok(e);}
 if(c.f==='nxos'&&(m==='desirable'||m==='auto'))return ok(caretFor(c,c.raw.indexOf(m)));
 const id=Number(a[0]);const cur=ports(c.d).map(p=>xOf(c.d,p).channelGroup).find(g2=>g2?.id===id);
 const lacp=(x:string)=>x==='active'||x==='passive'?'lacp':x==='on'?'on':'pagp';
 if(cur&&lacp(cur.mode)!==lacp(m))return ok(`Command rejected (Port-channel${id}, ${cur.mode} mode): the port-channel uses ${lacp(cur.mode).toUpperCase()}; add members with a compatible mode.`);
 const created=!extOf(c.d).portChannels?.[String(id)];
 const r=edit(c,n=>{n.portChannels??={};n.portChannels[String(id)]??={};for(const p of targets(c))ifx(n,p).channelGroup={id,mode:m};});
 // members inherit the port-channel's switchport profile (IOS copies Po config to members)
 const first=members(c.d,id)[0];if(first&&r.board&&c.d.portProfiles?.[first]){const pp={...(at(r.board,c.d.id)!.portProfiles??{})};for(const p of targets(c))pp[p]=c.d.portProfiles[first];r.board=patchDevice(r.board,c.d.id,{portProfiles:pp});}
 return {...r,output:created&&c.f==='ios'?`Creating a port-channel interface Port-channel ${id}\n`:''};
});
ifG.add('no channel-group',c=>edit(c,n=>{for(const p of targets(c))delete ifx(n,p).channelGroup;}));
const poShow=(c:Ctx)=>{const groups=new Map<number,{mode:string;ps:string[]}>();for(const p of orderedPorts(c.d)){const g2=xOf(c.d,p).channelGroup;if(g2){const e=groups.get(g2.id)??{mode:g2.mode,ps:[]};e.ps.push(p);groups.set(g2.id,e);}}
 let eng:{id:number;members:{port:string;state:string}[]}[]|undefined;if(c.rt){try{eng=etherChannels(c.b,c.d.id);}catch{eng=undefined;}}
 return [...groups].map(([id,e])=>{const engG=eng?.find(x=>x.id===id);const flags=e.ps.map(p=>{const ef=engG?.members?.find(x=>x.port===p||resolveIf(c.d,x.port)===p)?.state;if(ef)return ef;const st=portStat(c.b,c.d,p).state;if(st==='disabled')return 'D';if(st!=='up')return 'D';const partner=S.neighbors(c.b,c.d).find(nb=>nb.p===p);const pg=partner?(extOf(partner.peer).ifaces?.[partner.peerPort] as {channelGroup?:{id:number;mode:string}}|undefined)?.channelGroup:undefined;if(!pg)return e.mode==='on'?'P':'I';if(e.mode==='passive'&&pg.mode==='passive')return 's';return 'P';});
  const up=flags.includes('P');return {id,mode:e.mode,ps:e.ps,flags,l3:Boolean(extOf(c.d).ifaces?.[e.ps[0]]?.routed)||!isSw(c.d),up};});};
execG.add('show etherchannel summary',c=>{const gs=poShow(c);return ['Flags:  D - down        P - bundled in port-channel','        I - stand-alone s - suspended','        H - Hot-standby (LACP only)','        R - Layer3      S - Layer2','        U - in use      f - failed to allocate aggregator','','        M - not in use, minimum links not met','        u - unsuitable for bundling','        w - waiting to be aggregated','        d - default port','','        A - formed by Auto LAG','','',`Number of channel-groups in use: ${gs.length}`,`Number of aggregators:           ${gs.length}`,'','Group  Port-channel  Protocol    Ports','------+-------------+-----------+-----------------------------------------------',
 ...gs.map(g2=>`${String(g2.id).padEnd(6)} ${`Po${g2.id}(${g2.l3?'R':'S'}${g2.up?'U':'D'})`.padEnd(13)} ${(g2.mode==='active'||g2.mode==='passive'?'LACP':g2.mode==='on'?'-':'PAgP').padEnd(11)} ${g2.ps.map((p,i)=>`${cliName(c.d,p)}(${g2.flags[i]})`).join(' ')}`)].join('\n');});
execG.add('show port-channel summary',c=>{const gs=poShow(c);return ['Flags:  D - Down        P - Up in port-channel (members)','        I - Individual  H - Hot-standby (LACP only)','        s - Suspended   r - Module-removed','        b - BFD Session Wait','        S - Switched    R - Routed','        U - Up (port-channel)','        p - Up in delay-lacp mode (member)','        M - Not in use. Min-links not met','--------------------------------------------------------------------------------','Group Port-       Type     Protocol  Member Ports','      Channel','--------------------------------------------------------------------------------',...gs.map(g2=>`${String(g2.id).padEnd(5)} ${`Po${g2.id}(${g2.l3?'R':'S'}${g2.up?'U':'D'})`.padEnd(11)} Eth      ${(g2.mode==='on'?'NONE':'LACP').padEnd(9)} ${g2.ps.map((p,i)=>`${cliName(c.d,p).replace('Ethernet','Eth')}(${g2.flags[i]})`).join(' ')}`)].join('\n');});
execG.add('show lacp internal',c=>{const gs=poShow(c).filter(g2=>g2.mode==='active'||g2.mode==='passive');return ['Flags:  S - Device is requesting Slow LACPDUs','        F - Device is requesting Fast LACPDUs','        A - Device is in Active mode       P - Device is in Passive mode','',...gs.flatMap(g2=>{const ml=(extOf(c.d).portChannels?.[String(g2.id)] as {minLinks?:number}|undefined)?.minLinks;return [`Channel group ${g2.id}${ml?` (min-links ${ml})`:''}`,'                            LACP port     Admin     Oper    Port        Port','Port      Flags   State     Priority      Key       Key     Number      State',...g2.ps.map((p,i)=>{const fast=(extOf(c.d).ifaces?.[p] as {lacpRate?:string}|undefined)?.lacpRate==='fast';const up=portStat(c.b,c.d,p).state==='up';return `${cliName(c.d,p).padEnd(9)} ${fast?'F':'S'}${g2.mode==='active'?'A':'P'}      ${(up?'bndl':'down').padEnd(9)} 32768         0x${g2.id.toString(16)}       0x${g2.id.toString(16)}     0x${(i+101).toString(16)}       0x${fast?'3F':'3D'}`;}),''];})].join('\n');});
execG.add('show lacp neighbor',c=>{const gs=poShow(c).filter(g2=>g2.mode==='active'||g2.mode==='passive');return ['Flags:  S - Device is requesting Slow LACPDUs','        F - Device is requesting Fast LACPDUs','        A - Device is in Active mode       P - Device is in Passive mode','',...gs.flatMap(g2=>[`Channel group ${g2.id} neighbors`,'','                  LACP port                        Admin  Oper   Port    Port','Port      Flags   Priority  Dev ID          Age    key    Key    Number  State',...g2.ps.map(p=>{const nb=S.neighbors(c.b,c.d).find(x=>x.p===p);const pg=nb?(extOf(nb.peer).ifaces?.[nb.peerPort] as {channelGroup?:{id:number;mode:string}}|undefined)?.channelGroup:undefined;const fr=(extOf(nb?.peer??c.d).ifaces?.[nb?.peerPort??''] as {lacpRate?:string}|undefined)?.lacpRate==='fast';return nb&&pg?`${cliName(c.d,p).padEnd(9)} ${fr?'F':'S'}${pg.mode==='active'?'A':'P'}      32768     ${fmtMac(portStat(c.b,nb.peer,nb.peerPort).mac,'cisco')}  12s    0x0    0x${pg.id.toString(16)}    0x${(ports(nb.peer).indexOf(nb.peerPort)+1).toString(16)}     0x3D`:`${cliName(c.d,p).padEnd(9)} (no LACP partner)`;}),''])].join('\n');});
execG.add('show interfaces port-channel <N>',(c,a)=>{const ms=members(c.d,Number(a[0]));if(!ms.length)return ok(caretFor(c,c.raw.trim().lastIndexOf(' ')+1));const up=ms.some(p=>portStat(c.b,c.d,p).state==='up');const sp=ms.filter(p=>portStat(c.b,c.d,p).state==='up').reduce((t,p)=>t+portStat(c.b,c.d,p).speed,0);
 return ok([`Port-channel${a[0]} is ${up?'up':'down'}, line protocol is ${up?'up (connected)':'down (notconnect)'}`,`  Hardware is EtherChannel, address is ${fmtMac(portStat(c.b,c.d,ms[0]).mac,'cisco')}`,`  MTU 1500 bytes, BW ${(sp||1000)*1000} Kbit/sec, DLY 10 usec,`,`  Full-duplex, ${sp>=1000?sp/1000+'Gb/s':sp+'Mb/s'}, media type is N/A`,`  Members in this channel: ${ms.filter(p=>portStat(c.b,c.d,p).state==='up').map(p=>cliName(c.d,p)).join(' ')}`,'  ARP type: ARPA, ARP Timeout 04:00:00'].join('\n'));});
// ---- spanning-tree root primary/secondary
confG.add('spanning-tree vlan <VLIST> root primary',(c,a)=>edit(c,n=>{n.stpVlan??={};for(const v of stpUsable(c.d,S.expandVlans(a[0])))n.stpVlan[String(v)]=24576;})).add('spanning-tree vlan <VLIST> root secondary',(c,a)=>edit(c,n=>{n.stpVlan??={};for(const v of stpUsable(c.d,S.expandVlans(a[0])))n.stpVlan[String(v)]=28672;}));
// ---- port security (IfaceCfg.portSecurity present = enabled)
type PS=NonNullable<NonNullable<NetExt['ifaces']>[string]['portSecurity']>;
const ps=(c:Ctx,fn:(x:PS)=>void)=>{for(const p of targets(c))if(portProfile(c.d,p).mode!=='access'||needSwitchport(c,p))return ok(`Command rejected: ${longIf(c.d,p)} is a dynamic port.`);return edit(c,n=>{for(const p of targets(c)){const x=ifx(n,p);x.portSecurity??={max:1,violation:'shutdown'};fn(x.portSecurity);}});};
ifG.add('switchport port-security',c=>ps(c,()=>{})).add('no switchport port-security',c=>edit(c,n=>{for(const p of targets(c))delete ifx(n,p).portSecurity;}));
ifG.add('switchport port-security maximum <N>',(c,a)=>ps(c,x=>{x.max=Number(a[0]);}));
ifG.add('switchport port-security mac-address maximum <N>',(c,a)=>c.f!=='eos'?ok(caretFor(c,c.raw.indexOf('mac-address'))):ps(c,x=>{x.max=Number(a[0]);})); /* EOS spelling */
for(const v of ['protect','restrict','shutdown'] as const)ifG.add(`switchport port-security violation ${v}`,c=>ps(c,x=>{x.violation=v;}));
ifG.add('switchport port-security mac-address sticky',c=>ps(c,x=>{x.sticky=true;})).add('switchport port-security mac-address sticky <WORD>',(c,a)=>ps(c,x=>{x.sticky=true;const m=a[0].replace(/[.:-]/g,'').toLowerCase().replace(/(..)(?=.)/g,'$1:');x.macs=[...new Set([...(x.macs??[]),m])];})).add('switchport port-security mac-address <WORD>',(c,a)=>ps(c,x=>{const m=a[0].replace(/[.:-]/g,'').toLowerCase().replace(/(..)(?=.)/g,'$1:');x.macs=[...new Set([...(x.macs??[]),m])];}));
/* v42 vendor-coded optics. IOS-XE / NX-OS: `service unsupported-transceiver` (hidden; accepted with Cisco's support warning) lets
   third-party modules link; `no errdisable detect cause gbic-invalid` stops the err-disable. Arista has no public unlock: the
   key form is accepted only with an Arista-issued key, which a lab cannot have. Flags read by the engine (net/optlink.ts). */
type OptX={serviceUnsupportedTransceiver?:boolean;/** `no errdisable detect cause X` → errdisableDetect[camelCase(X)]=false (engine reads gbicInvalid) */errdisableDetect?:Record<string,boolean>};
const camel=(k:string)=>k.replace(/-(\w)/g,(_,ch:string)=>ch.toUpperCase());
const UNSUP_WARN='Warning: When Cisco determines that a fault or defect can be traced to\nthe use of third-party transceivers installed by a customer or reseller,\nthen, Cisco may withhold support under warranty or a Cisco support\nprogram. In the course of providing support for a Cisco networking\nproduct Cisco may require that the end user install Cisco transceivers\nif Cisco determines that removing third-party parts will assist Cisco\nin diagnosing the cause of a support issue.';
confG.add('service unsupported-transceiver',c=>c.f==='eos'?ok('% Incomplete command'):edit(c,n=>{(n as NetExt&OptX).serviceUnsupportedTransceiver=true;return c.f==='ios'?UNSUP_WARN:undefined;})).add('no service unsupported-transceiver',c=>edit(c,n=>{delete (n as NetExt&OptX).serviceUnsupportedTransceiver;delete (n as {unsupportedXcvrKey?:string}).unsupportedXcvrKey;}));
/* EOS: `service unsupported-transceiver <customer> <key>` — the key is issued by Arista per customer; the lab accepts the learner's (we cannot verify Arista's signature) */
confG.add('service unsupported-transceiver <WORD> <WORD>',(c,a)=>c.f!=='eos'?ok(caretFor(c,c.raw.lastIndexOf(' ')+1)):!/^[0-9a-f]{8,}$/i.test(a[1])?ok('% Invalid unsupported-transceiver key'):edit(c,n=>{const x=n as NetExt&OptX&{unsupportedXcvrKey?:string};x.serviceUnsupportedTransceiver=true;x.unsupportedXcvrKey=`${a[0]} ${a[1]}`;}));
for(const cause of ['gbic-invalid','xcvr-unsupported'])confG.add(`no errdisable detect cause ${cause}`,c=>(cause==='gbic-invalid')===(c.f==='eos')?ok(caretFor(c,c.raw.indexOf(cause))):edit(c,n=>{const x=n as NetExt&OptX;(x.errdisableDetect??={})[camel(cause)]=false;})).add(`errdisable detect cause ${cause}`,c=>edit(c,n=>{const x=n as NetExt&OptX;if(x.errdisableDetect){delete x.errdisableDetect[camel(cause)];if(!Object.keys(x.errdisableDetect).length)delete x.errdisableDetect;}}));
/* Catalyst 9500/9300X: `hw-module breakout <port>` splits a 40/100G QSFP port into 4 × 10/25G (stored like EOS/NX-OS breakout) */
confG.add('hw-module breakout <N>',(c,a)=>{if(c.f!=='ios'||c.d.kind!=='switch')return ok(caretFor(c,0));const head=ports(c.d).find(p=>qsfpHead(c.d,p)&&cliName(c.d,p).endsWith('/'+a[0]));if(!head)return ok(`% Breakout not supported on port ${a[0]}`);
 const leg=c.d.optics?.[head]!=='SR4-40'&&/100|QSFP28/.test(String(portStat({version:1,devices:[c.d],racks:[],cables:[]} as never,c.d,head).connector??''))?'25g':'10g';return edit(c,n=>{const bx=n as BoX;bx.breakout??={};bx.breakout[head]={legs:4,speed:leg};});})
 .add('no hw-module breakout <N>',(c,a)=>{const head=ports(c.d).find(p=>cliName(c.d,p).endsWith('/'+a[0]));return edit(c,n=>{if(head)delete (n as BoX).breakout?.[head];});});
confG.add('errdisable detect cause link-flap',c=>edit(c,n=>{(n as NetExt&{errdisable?:{linkFlap?:boolean}}).errdisable={linkFlap:true};})).add('no errdisable detect cause link-flap',c=>edit(c,n=>{delete (n as NetExt&{errdisable?:unknown}).errdisable;}));
for(const cause of ['psecure-violation','bpduguard','link-flap','gbic-invalid','xcvr-unsupported','all'])confG.add(`errdisable recovery cause ${cause}`,c=>edit(c,n=>{const x=((n as NetExt&{errRec?:{causes:string[];interval?:number}}).errRec??={causes:[]});if(!x.causes.includes(cause))x.causes.push(cause);})).add(`no errdisable recovery cause ${cause}`,c=>edit(c,n=>{const x=(n as NetExt&{errRec?:{causes:string[]}}).errRec;if(x)x.causes=x.causes.filter(y=>y!==cause);}));
confG.add('errdisable recovery interval <N>',(c,a)=>{const v=Number(a[0]);if(!(v>=30&&v<=86400))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return edit(c,n=>{((n as NetExt&{errRec?:{causes:string[];interval?:number}}).errRec??={causes:[]}).interval=v;});});
execG.add('show errdisable recovery',c=>{const x=(extOf(c.d) as NetExt&{errRec?:{causes:string[];interval?:number}}).errRec;const on=(k:string)=>x?.causes.includes(k)||x?.causes.includes('all');const rows=['ErrDisable Reason            Timer Status','-----------------            --------------',...['arp-inspection','bpduguard','gbic-invalid','link-flap','psecure-violation','udld'].map(k=>`${k.padEnd(28)} ${on(k)?'Enabled':'Disabled'}`),'',`Timer interval: ${x?.interval??300} seconds`,''];
 const ed=errDisabledPorts(c);rows.push(ed.length?'Interfaces that will be enabled at the next timeout:':'',...(ed.length?['','Interface       Errdisable reason       Time left(sec)','---------       -----------------       --------------',...ed.filter(e=>on(e.cause)).map(e=>`${S.ifDisplay(c.d,e.port).padEnd(15)} ${e.cause.padEnd(23)} ${Math.max(0,(x?.interval??300)-Math.floor((Date.now()-e.since)/1000))}`)]:[]));return ok(rows.join('\n').trimEnd());});
const psCur=(c:Ctx,p:string,x:PS)=>Math.min(x.max,portStat(c.b,c.d,p).macs.length+(x.macs?.length??0));
const cap=(v:string)=>v[0].toUpperCase()+v.slice(1);
type PsRt={port:string;max:number;current:number;violations:number;action:string;errDisabled:boolean;lastMac?:string;status?:string;static?:string[]};
const psRt=(c:Ctx,p:string):PsRt|undefined=>{const L=(c.rt as unknown as {portSecurity?:(b:Board,id:string)=>PsRt[]})?.portSecurity?.(c.b,c.d.id);return L?.find(x=>x.port===cliName(c.d,p)||x.port===p);};
execG.add('show port-security',c=>{const rows=orderedPorts(c.d).filter(p=>xOf(c.d,p).portSecurity);return ok(['Secure Port  MaxSecureAddr  CurrentAddr  SecurityViolation  Security Action','                (Count)       (Count)          (Count)','---------------------------------------------------------------------------',...rows.map(p=>{const x=xOf(c.d,p).portSecurity!;const r=psRt(c,p);return `${cliName(c.d,p).padStart(11)}  ${String(x.max).padStart(13)}  ${String(r?.current??psCur(c,p,x)).padStart(11)}  ${String(r?.violations??0).padStart(17)}  ${cap(x.violation)}`;}),'---------------------------------------------------------------------------','Total Addresses in System (excluding one mac per port)     : 0','Max Addresses limit in System (excluding one mac per port) : 4096'].join('\n'));});
execG.add('show port-security interface <IF>',(c,a)=>{const x=xOf(c.d,a[0]).portSecurity;const st=portStat(c.b,c.d,a[0]);const r=x?psRt(c,a[0]):undefined;return ok([`Port Security              : ${x?'Enabled':'Disabled'}`,`Port Status                : ${!x?'Secure-down':r?.status??(st.state==='up'?'Secure-up':'Secure-down')}`,`Violation Mode             : ${cap(x?.violation??'shutdown')}`,'Aging Time                 : 0 mins','Aging Type                 : Absolute','SecureStatic Address Aging : Disabled',`Maximum MAC Addresses      : ${x?.max??1}`,`Total MAC Addresses        : ${x?r?.current??psCur(c,a[0],x):0}`,`Configured MAC Addresses   : ${x?.macs?.length??0}`,`Sticky MAC Addresses       : ${x?.sticky?Math.min(x.max,st.macs.length):0}`,`Last Source Address:Vlan   : ${r?.lastMac?`${fmtMac(r.lastMac,'cisco')}:${st.macs[0]?.vlan??1}`:st.macs[0]?`${fmtMac(st.macs[0].mac,'cisco')}:${st.macs[0].vlan}`:'0000.0000.0000:0'}`,`Security Violation Count   : ${r?.violations??0}`].join('\n'));});
// ---- ACLs (NetConfig.acls: {type, rules:[{seq,action,proto?,src,srcWild?,dst?,dstWild?,dport?,log?}]})
type AR=NonNullable<NetExt['acls']>[string]['rules'][number];
const aclParse=(kind:'standard'|'extended',toks:string[]):Omit<AR,'seq'>|null=>{
 const [action,...rest]=toks;if(action!=='permit'&&action!=='deny')return null;
 const addr=(i:number):{a:string;w?:string;n:number}|null=>{const t=rest[i];if(!t)return null;if(t==='any')return {a:'any',n:1};if(t==='host'&&isIp(rest[i+1]??''))return {a:`host ${rest[i+1]}`,n:2};if(isIp(t)&&isIp(rest[i+1]??''))return {a:t,w:rest[i+1],n:2};if(isIp(t))return {a:`host ${t}`,n:1};return null;};
 const log=rest.at(-1)==='log';const r=log?rest.slice(0,-1):[...rest];rest.length=0;rest.push(...r);
 if(kind==='standard'){const a=addr(0);if(!a)return null;return {action,src:a.a,...(a.w?{srcWild:a.w}:{}),...(log?{log}:{})};}
 const proto=rest[0] as AR['proto'];if(!proto||!['ip','icmp','tcp','udp'].includes(proto))return null;const sA=addr(1);if(!sA)return null;let i=1+sA.n;
 if(/^(eq|gt|lt|neq)$/.test(rest[i]??''))i+=2;
 const dA=addr(i);if(!dA)return null;i+=dA.n;let dport:number|undefined;if(rest[i]==='eq'){const pmap:Record<string,number>={www:80,http:80,https:443,ssh:22,telnet:23,domain:53,ftp:21,smtp:25,bootps:67,bootpc:68,snmp:161};dport=/^\d+$/.test(rest[i+1]??'')?Number(rest[i+1]):pmap[rest[i+1]??''];if(dport===undefined)return null;}
 return {action,proto,src:sA.a,...(sA.w?{srcWild:sA.w}:{}),dst:dA.a,...(dA.w?{dstWild:dA.w}:{}),...(dport!==undefined?{dport}:{}),...(log?{log}:{})};};
const ruleText=(r:AR,kind:string)=>{const ad=(a?:string,w?:string)=>!a?'any':w?`${a}, wildcard bits ${w}`:a;const ad2=(a?:string,w?:string)=>!a?'any':w?`${a} ${w}`:a;
 return kind==='standard'?`${r.action} ${ad(r.src,r.srcWild).replace(/^host /,'')}${r.log?' log':''}`:`${r.action} ${r.proto??'ip'} ${ad2(r.src,r.srcWild)} ${ad2(r.dst,r.dstWild)}${r.dport!==undefined?` eq ${({80:'www',443:'443',22:'22',23:'telnet',53:'domain'} as Record<number,string>)[r.dport]??r.dport}`:''}${r.log?' log':''}`;};
/* NX-OS / EOS write addresses as prefixes (10.1.1.0/24, 10.1.1.5/32): the same rule as IOS host / wildcard */
const aclPrefixToks=(toks:string[])=>toks.flatMap(t=>{const m=t.match(/^(\d+\.\d+\.\d+\.\d+)\/(\d+)$/);if(!m)return [t];const l=Number(m[2]);if(l===32)return ['host',m[1]];if(l===0)return ['any'];return [m[1],len(l).split('.').map(x=>255-Number(x)).join('.')];});
const aclAdd=(c:Ctx,name:string,kind:'standard'|'extended',toks0:string[],seq?:number):R=>{const toks=c.f==='ios'?toks0:aclPrefixToks(toks0);const r=aclParse(kind,toks);if(!r)return ok(caretFor(c,Math.max(0,c.raw.indexOf(toks[1]??toks[0]))));return edit(c,n=>{n.acls??={};const a=n.acls[name]??={type:kind,rules:[]};const sq=seq??((a.rules.at(-1)?.seq??0)+10);a.rules=a.rules.filter(x=>x.seq!==sq);a.rules.push({seq:sq,...r});a.rules.sort((x,y)=>x.seq-y.seq);});};
confG.add('access-list <N> <LINE>',(c,a)=>{const id=Number(a[0]);if(!(id>=1&&id<=199||id>=1300&&id<=2699))return ok(caretFor(c,c.raw.indexOf(a[0])));const kind=id<100||id>=1300&&id<2000?'standard':'extended';const toks=a[1].split(/\s+/);if(toks[0]==='remark')return ok();return aclAdd(c,a[0],kind,toks);});
confG.add('no access-list <N>',(c,a)=>edit(c,n=>{if(n.acls)delete n.acls[a[0]];}));
/* NX-OS / EOS: `ip access-list NAME` is a named extended ACL (no standard/extended keyword) */
confG.add('ip access-list <WORD>',(c,a)=>{if(c.f==='ios'||['standard','extended','logging','log-update','resequence','role-based'].includes(a[0]))return ok('% Incomplete command.');const r=edit(c,n=>{n.acls??={};n.acls[a[0]]??={type:'extended',rules:[]};});return {...r,session:{mode:'acl',port:'',acl:a[0],aclKind:'extended',history:c.s.history}};});
for(const k of ['standard','extended'] as const){confG.add(`ip access-list ${k} <WORD>`,(c,a)=>{const r=edit(c,n=>{n.acls??={};n.acls[a[0]]??={type:k,rules:[]};});return {...r,session:{mode:'acl',port:'',acl:a[0],aclKind:k,history:c.s.history}};});confG.add(`no ip access-list ${k} <WORD>`,(c,a)=>edit(c,n=>{if(n.acls)delete n.acls[a[0]];}));}
aclG.add('permit <LINE>',(c,a)=>aclAdd(c,c.s.acl!,c.s.aclKind!,['permit',...a[0].split(/\s+/)])).add('deny <LINE>',(c,a)=>aclAdd(c,c.s.acl!,c.s.aclKind!,['deny',...a[0].split(/\s+/)]));
aclG.add('<N> <LINE>',(c,a)=>aclAdd(c,c.s.acl!,c.s.aclKind!,a[1].split(/\s+/),Number(a[0]))).add('no <N>',(c,a)=>edit(c,n=>{const x=n.acls?.[c.s.acl!];if(x)x.rules=x.rules.filter(r=>r.seq!==Number(a[0]));})).add('remark <LINE>',(c,a)=>edit(c,n=>{const nx=n as NetExt&{aclRemarks?:Record<string,{before:number;text:string}[]>};const acl=n.acls?.[c.s.acl!];const next=Math.max(0,...(acl?.rules??[]).map(r=>r.seq))+10;(nx.aclRemarks??={})[c.s.acl!]=[...(nx.aclRemarks[c.s.acl!]??[]),{before:next,text:a[0]}];}));
for(const dir of ['in','out'] as const){ifG.add(`ip access-group <WORD> ${dir}`,(c,a)=>edit(c,n=>{const k=dir==='in'?'aclIn':'aclOut';const sx=subx(c,n);if(sx){sx[k]=a[0];return;}if(c.s.mode==='svi'){n.svis??={};((n.svis[sviKey(c)]??={}) as IfExt)[k]=a[0];return;}for(const p of targets(c))ifx(n,p)[k]=a[0];}));ifG.add(`no ip access-group <WORD> ${dir}`,c=>edit(c,n=>{const k=dir==='in'?'aclIn':'aclOut';const sx=subx(c,n);if(sx){delete sx[k];return;}if(c.s.mode==='svi'){const sv=n.svis?.[sviKey(c)] as IfExt|undefined;if(sv)delete sv[k];return;}for(const p of targets(c))delete ifx(n,p)[k];}));}
const showAcl=(c:Ctx,only?:string)=>{const raw=(c.rt as unknown as {aclHits?:(b:Board,id:string)=>unknown})?.aclHits?.(c.b,c.d.id)??{};
 /* engine returns [{acl,seq,hits}]; older stubs a {acl:{seq:n}} record */const hits:Record<string,Record<number,number>>=Array.isArray(raw)?raw.reduce((m:Record<string,Record<number,number>>,h:{acl:string;seq:number|'implicit';hits:number})=>{if(typeof h.seq==='number'){(m[h.acl]??={})[h.seq]=h.hits;}return m;},{}):raw as Record<string,Record<number,number>>;
 return Object.entries(extOf(c.d).acls??{}).filter(([k])=>!only||k===only).map(([k,a])=>[`${a.type==='standard'?'Standard':'Extended'} IP access list ${k}`,...a.rules.map(r=>`    ${r.seq} ${ruleText(r,a.type)}${hits[k]?.[r.seq]?` (${hits[k][r.seq]} match${hits[k][r.seq]===1?'':'es'})`:''}`)].join('\n')).join('\n');};
execG.add('show access-lists',c=>ok(showAcl(c))).add('show access-lists <WORD>',(c,a)=>ok(showAcl(c,a[0]))).add('show ip access-lists',c=>ok(showAcl(c))).add('show ip access-lists <WORD>',(c,a)=>ok(showAcl(c,a[0])));
// ---- NAT (NetConfig.nat: {overload?:{acl,iface}, static?:[{inside,outside}]})
for(const side of ['inside','outside'] as const){ifG.add(`ip nat ${side}`,c=>edit(c,n=>{const sx=subx(c,n);if(sx){sx.nat=side;return;}if(c.s.mode==='svi'){n.svis??={};((n.svis[sviKey(c)]??={}) as IfExt).nat=side;return;}for(const p of targets(c))ifx(n,p).nat=side;}));ifG.add(`no ip nat ${side}`,c=>edit(c,n=>{const sx=subx(c,n);if(sx){delete sx.nat;return;}for(const p of targets(c))delete ifx(n,p).nat;}));}
confG.add('ip nat inside source list <WORD> interface <IF> overload',(c,a)=>edit(c,n=>{n.nat={...n.nat,overload:{acl:a[0],iface:a[1]}};}));
confG.add('no ip nat inside source list <WORD> interface <IF> overload',c=>edit(c,n=>{if(n.nat)delete n.nat.overload;}));
/* per-egress NAT (net.natRules, ordered): `route-map NAME interface IF [overload]` / `route-map NAME pool P [overload]` — the
   route-map's `match ip address` + `match interface` (exit interface) pick the rule, so each ISP circuit translates to its own address */
type NatRule={routeMap?:string;acl?:string;iface?:string;pool?:string;overload?:boolean};
const natRule=(c:Ctx,r:NatRule)=>edit(c,n=>{const x=n as NetExt&{natRules?:NatRule[]};const same=(a:NatRule)=>a.routeMap===r.routeMap&&a.acl===r.acl;x.natRules=[...(x.natRules??[]).filter(a=>!same(a)),r];});
const natRuleDel=(c:Ctx,rm:string)=>edit(c,n=>{const x=n as NetExt&{natRules?:NatRule[]};if(x.natRules){x.natRules=x.natRules.filter(a=>a.routeMap!==rm);if(!x.natRules.length)delete x.natRules;}});
for(const ov of [true,false]){const sfx=ov?' overload':'';
 confG.add(`ip nat inside source route-map <WORD> interface <IF>${sfx}`,(c,a)=>{const p=resolveIf(c.d,a[1]);if(!p&&!/^(dialer|tunnel|loopback)\d+$/i.test(a[1]))return ok(caretFor(c,c.raw.lastIndexOf(a[1])));return natRule(c,{routeMap:a[0],iface:p??a[1],...(ov?{overload:true}:{})});})
  .add(`ip nat inside source route-map <WORD> pool <WORD>${sfx}`,(c,a)=>{const pools=((extOf(c.d) as NetExt&{natPools?:{name:string}[]}).natPools??[]).map(x=>x.name);const r=natRule(c,{routeMap:a[0],pool:a[1],...(ov?{overload:true}:{})});return pools.includes(a[1])?r:{...r,output:`%Pool ${a[1]} not found (create it with: ip nat pool ${a[1]} START END netmask MASK)`};})
  .add(`no ip nat inside source route-map <WORD> interface <IF>${sfx}`,(c,a)=>natRuleDel(c,a[0])).add(`no ip nat inside source route-map <WORD> pool <WORD>${sfx}`,(c,a)=>natRuleDel(c,a[0]));}
confG.add('ip nat inside source static <A.B.C.D> <A.B.C.D>',(c,a)=>edit(c,n=>{n.nat??={};n.nat.static=[...(n.nat.static??[]).filter(r=>r.inside!==a[0]),{inside:a[0],outside:a[1]}];}));
ifG.add('ip nat enable',c=>edit(c,n=>{for(const p of targets(c))(ifc(n,p) as {natNvi?:boolean}).natNvi=true;n.nat??={};n.nat.hairpin=Object.values(n.ifaces??{}).filter(x=>(x as {natNvi?:boolean}).natNvi).length>=2;})).add('no ip nat enable',c=>edit(c,n=>{for(const p of targets(c))delete (ifc(n,p) as {natNvi?:boolean}).natNvi;if(n.nat)n.nat.hairpin=Object.values(n.ifaces??{}).filter(x=>(x as {natNvi?:boolean}).natNvi).length>=2;}));
for(const pr of ['tcp','udp'] as const){confG.add(`ip nat inside source static ${pr} <A.B.C.D> <N> interface <IF> <N>`,(c,a)=>{const ip=resolveIf(c.d,a[2]);if(!ip)return ok(caretFor(c,c.raw.indexOf(a[2])));const lp=Number(a[1]),gp=Number(a[3]);if(!(lp>=1&&lp<=65535&&gp>=1&&gp<=65535))return ok('% Invalid port');return edit(c,n=>{n.nat??={};n.nat.forwards=[...(n.nat.forwards??[]).filter(f=>!(f.proto===pr&&f.outsidePort===gp)),{proto:pr,outsidePort:gp,inside:a[0],insidePort:lp,outside:ip}];});})
 .add(`ip nat inside source static ${pr} <A.B.C.D> <N> <A.B.C.D> <N>`,(c,a)=>{const lp=Number(a[1]),gp=Number(a[3]);if(!(lp>=1&&lp<=65535&&gp>=1&&gp<=65535))return ok('% Invalid port');return edit(c,n=>{n.nat??={};n.nat.forwards=[...(n.nat.forwards??[]).filter(f=>!(f.proto===pr&&f.outsidePort===gp)),{proto:pr,outsidePort:gp,inside:a[0],insidePort:lp,outside:a[2]}];});})
 .add(`no ip nat inside source static ${pr} <A.B.C.D> <N> <WORD> <WORD> <N>`,(c,a)=>edit(c,n=>{if(n.nat?.forwards)n.nat.forwards=n.nat.forwards.filter(f=>!(f.proto===pr&&f.inside===a[0]&&f.outsidePort===Number(a[4])));}));}
confG.add('no ip nat inside source static <A.B.C.D> <A.B.C.D>',(c,a)=>edit(c,n=>{if(n.nat?.static)n.nat.static=n.nat.static.filter(r=>r.inside!==a[0]);}));
execG.add('show ip nat translations',c=>{const tr=(c.rt as unknown as {natTranslations?:(b:Board,id:string)=>{proto:string;insideGlobal:string;insideLocal:string;outsideLocal:string;outsideGlobal:string}[]})?.natTranslations?.(c.b,c.d.id)??[];
 return ok(['Pro  Inside global         Inside local          Outside local         Outside global',...(extOf(c.d).nat?.static??[]).map(r=>`---  ${r.outside.padEnd(21)} ${r.inside.padEnd(21)} ---                   ---`),...tr.map(t=>`${t.proto.padEnd(4)} ${t.insideGlobal.padEnd(21)} ${t.insideLocal.padEnd(21)} ${t.outsideLocal.padEnd(21)} ${t.outsideGlobal}`)].join('\n'));});
execG.add('show ip nat statistics',c=>{const n=extOf(c.d) as NetExt&{natRules?:NatRule[]},ins=orderedPorts(c.d).filter(p=>xOf(c.d,p).nat==='inside'),outs=orderedPorts(c.d).filter(p=>xOf(c.d,p).nat==='outside');const st=n.nat?.static?.length??0;
 const tr=((c.rt as unknown as {natTranslations?:(b:Board,id:string)=>{proto:string;insideGlobal:string}[]})?.natTranslations?.(c.b,c.d.id)??[]).filter(t=>t.proto!=='---');const ext=tr.filter(t=>/:\d+$/.test(t.insideGlobal)).length;
 /* translations per egress: the inside global address is the exit interface's address (interface overload) or a pool address */
 const ipOfIf=(p:string)=>n.ifaces?.[p]?.ip;const refs=(ip?:string)=>ip?tr.filter(t=>t.insideGlobal.split(':')[0]===ip).length:0;
 const dyn:string[]=[];let id=0;if(n.nat?.overload){const p=resolveIf(c.d,n.nat.overload.iface)??n.nat.overload.iface;dyn.push(`[Id: ${++id}] access-list ${n.nat.overload.acl} interface ${ports(c.d).includes(p)?longIf(c.d,p):p} refcount ${refs(ipOfIf(p))}`);}
 for(const r of n.natRules??[]){const head=r.routeMap?`route-map ${r.routeMap}`:`access-list ${r.acl}`;if(r.iface){const p=r.iface;dyn.push(`[Id: ${++id}] ${head} interface ${ports(c.d).includes(p)?longIf(c.d,p):p} refcount ${refs(ipOfIf(p))}`);}else dyn.push(`[Id: ${++id}] ${head} pool ${r.pool} refcount ${tr.filter(t=>!outs.some(p=>ipOfIf(p)===t.insideGlobal.split(':')[0])).length}`);}
 return ok([`Total active translations: ${st+tr.length} (${st} static, ${tr.length} dynamic; ${ext} extended)`,'Outside interfaces:',`  ${outs.map(p=>longIf(c.d,p)).join(', ')}`,'Inside interfaces: ',`  ${ins.map(p=>longIf(c.d,p)).join(', ')}`,`Hits: ${tr.length}  Misses: 0`,'Expired translations: 0','Dynamic mappings:',...(dyn.length?['-- Inside Source',...dyn]:[])].join('\n'));});
// ---- MTU
ifG.add('mtu <N>',(c,a)=>Number(a[0])<64||Number(a[0])>9216?ok('% Invalid input: MTU must be 64-9216'):edit(c,n=>{for(const p of targets(c))ifx(n,p).mtu=Number(a[0]);})).add('no mtu',c=>edit(c,n=>{for(const p of targets(c))delete ifx(n,p).mtu;}));
// ---- more show commands
execG.add('show interfaces description',c=>ok(['Interface                      Status         Protocol Description',...orderedPorts(c.d).map(p=>{const st=portStat(c.b,c.d,p);return `${cliName(c.d,p).padEnd(30)} ${(st.state==='disabled'?'admin down':st.state==='up'?'up':'down').padEnd(14)} ${(st.state==='up'?'up':'down').padEnd(8)} ${extOf(c.d).ifaces?.[p]?.description??''}`;}),...Object.entries(extOf(c.d).svis??{}).map(([v,sv])=>`${('Vl'+v).padEnd(30)} ${(sv.shutdown?'admin down':'up').padEnd(14)} ${(sv.shutdown?'down':'up').padEnd(8)} ${sv.description??''}`)].join('\n')));
execG.add('show interfaces status err-disabled',c=>{const ps3=((c.rt as unknown as {portSecurity?:(b:Board,id:string)=>{port:string;errDisabled:boolean}[]})?.portSecurity?.(c.b,c.d.id)??[]).filter(r=>r.errDisabled);const logs=(c.rt?.logs?.(c.b,c.d.id)??[]);
 const bpdu=orderedPorts(c.d).filter(p=>extOf(c.d).ifaces?.[p]?.bpduguard&&logs.some(t=>t.includes('BPDUGUARD')&&t.includes(longIf(c.d,p)))&&!c.d.disabled.includes(p));
 const rows=[...ps3.map(r=>{const p=resolveIf(c.d,r.port);return {n:p?cliName(c.d,p):r.port,why:'psecure-violation',p};}),...bpdu.map(p=>({n:cliName(c.d,p),why:'bpduguard',p}))];
 return ok(['','Port         Name               Status       Reason               Err-disabled Vlans',...rows.map(r=>`${r.n.padEnd(12)} ${(r.p?extOf(c.d).ifaces?.[r.p]?.description??'':'').slice(0,18).padEnd(18)} err-disabled ${r.why.padEnd(20)}`)].join('\n'));});
execG.add('show mac address-table vlan <VLAN>',(c,a)=>ok(S.showMac(c.b,c.d,c.rt).split('\n').filter(l=>!/^\s*\d+\s+\S+\s+\S+/.test(l)||l.trim().startsWith(a[0]+' ')).join('\n')));
execG.add('show mac address-table interface <IF>',(c,a)=>ok(S.showMac(c.b,c.d,c.rt).split('\n').filter(l=>!/^\s*\d+\s+\S+\s+\S+/.test(l)||l.trim().endsWith(' '+cliName(c.d,a[0]))).join('\n')));
execG.add('show vlan id <VLAN>',(c,a)=>{const v=Number(a[0]);const m=S.vlanMembers(c.b,c.d,c.rt);if(!m.has(v))return ok(`VLAN id ${v} not found in current VLAN database`);return ok(['','VLAN Name                             Status    Ports','---- -------------------------------- --------- -------------------------------',`${String(v).padEnd(4)} ${S.vlanName(c.d,v).padEnd(32)} active    ${m.get(v)!.join(', ')}`,'','VLAN Type  SAID       MTU   Parent RingNo BridgeNo Stp  BrdgMode Trans1 Trans2','---- ----- ---------- ----- ------ ------ -------- ---- -------- ------ ------',`${String(v).padEnd(4)} enet  ${String(100000+v).padEnd(10)} 1500  -      -      -        -    -        0      0`].join('\n'));});
execG.add('show ip cef',c=>{const rs=c.rt?c.rt.routes(c.b,c.d.id):S.computeRoutes(c.b,c.d);return ok(['Prefix               Next Hop             Interface',...rs.map(r=>`${`${r.prefix}/${mask2len(r.mask)}`.padEnd(20)} ${(r.code==='L'?'receive':r.code==='C'?'attached':r.nextHop??'').padEnd(20)} ${r.iface?S.ifDisplay(c.d,r.iface):''}`)].join('\n'));});
execG.add('show ip route summary',c=>{const rs=c.rt?c.rt.routes(c.b,c.d.id):S.computeRoutes(c.b,c.d);const cnt=(codes:string[])=>rs.filter(r=>codes.includes(r.code)).length;return ok(['IP routing table name is default (0x0)','IP routing table maximum-paths is 32','Route Source    Networks    Subnets     Replicates  Overhead    Memory (bytes)',`application     0           0           0           0           0`,`connected       0           ${cnt(['C','L'])}           0           ${cnt(['C','L'])*136}         ${cnt(['C','L'])*408}`,`static          ${cnt(['S*'])}           ${cnt(['S'])}           0           ${cnt(['S','S*'])*136}         ${cnt(['S','S*'])*408}`,`ospf ${extOf(c.d).ospf?.pid??1}          0           ${cnt(['O'])}           0           ${cnt(['O'])*136}         ${cnt(['O'])*408}`,`Total           ${cnt(['S*'])}           ${rs.length-cnt(['S*'])}           0           ${rs.length*136}         ${rs.length*408}`].join('\n'));});
execG.add('show spanning-tree blockedports',c=>{const res=c.rt?.stp(c.b);const bl=(res?.ports??[]).filter(r=>r.device===c.d.id&&(r.state==='blocking'||r.role==='alternate'));return ok(['','Name                 Blocked Interfaces List','-------------------- ------------------------------------',...bl.map(r=>`VLAN${String(r.vlan).padStart(4,'0')}             ${cliName(c.d,resolveIf(c.d,r.port)??r.port)}`),'',`Number of blocked ports (segments) in the system : ${bl.length}`].join('\n'));});
execG.add('clear ip ospf process',c=>({session:{...c.s},output:'Reset ALL OSPF processes? [no]: yes'}));
execG.add('show logging',c=>{const u0=uptimeOf(c.d),boot=deviceNow(c.d).getTime()-((u0.days*1440+u0.h*60+u0.m)*60000);const bl=bootSyslog(c.b,c.d);const bootL=bl.map((t,i)=>t.startsWith('%')?syslogStamp(c.d,new Date(boot+(i+1)*137+(t.includes('LINEPROTO')?3000:t.includes('LINK-3')?1500:0)))+t:t);
 const lines=[...bootL,...[...P.envSyslog(c.b,c.d),...(c.rt?.logs?.(c.b,c.d.id)??[])].map(t=>{const m=t.match(SYSLOG_RE);return m?syslogStamp(c.d)+t.slice(t.indexOf(m[1])):/^%/.test(t)?syslogStamp(c.d)+t:t;})];const sl=extOf(c.d).services?.syslog;
 return ok([`Syslog logging: enabled (0 messages dropped, 0 messages rate-limited, 0 flushes, 0 overruns, xml disabled, filtering disabled)`,'','No Active Message Discriminator.','','No Inactive Message Discriminator.','','    Console logging: level debugging, '+lines.filter(l=>/%[A-Z0-9_]+-\d-/.test(l)).length+' messages logged, xml disabled,','                     filtering disabled','    Monitor logging: level debugging, 0 messages logged, xml disabled,','                     filtering disabled','    Buffer logging:  level debugging, '+lines.filter(l=>/%[A-Z0-9_]+-\d-/.test(l)).length+' messages logged, xml disabled,','                    filtering disabled','    Exception Logging: size (4096 bytes)','    Count and timestamp logging messages: disabled','    Persistent logging: disabled','','No active filter modules.','',`    Trap logging: level ${['emergencies','alerts','critical','errors','warnings','notifications','informational','debugging'][sl?.level??6]}, 44 message lines logged`,'        Logging Source-Interface:       VRF Name:',...(sl?.hosts??[]).map(h=>`        Logging to ${h}  (udp port 514, audit disabled,\n              link up),\n              ${lines.length} message lines logged,\n              0 message lines rate-limited,\n              0 message lines dropped-by-MD,\n              xml disabled, sequence number disabled\n              filtering disabled`),'',`Log Buffer (102400 bytes):`,'',...lines].join('\n'));});
/* NX-OS and Arista EOS support `show logging last <N>` (also taught by src/net/faults.ts) */
execG.add('show logging last <WORD>',(c,a)=>{const n=Number(a[0]);if(!Number.isInteger(n)||n<1||n>9999)return ok(caretFor(c,c.raw.lastIndexOf(a[0])));
 const u0=uptimeOf(c.d),boot=deviceNow(c.d).getTime()-((u0.days*1440+u0.h*60+u0.m)*60000);const bl=bootSyslog(c.b,c.d);const bootL=bl.map((t,i)=>t.startsWith('%')?syslogStamp(c.d,new Date(boot+(i+1)*137+(t.includes('LINEPROTO')?3000:t.includes('LINK-3')?1500:0)))+t:t);
 const lines=[...bootL,...[...P.envSyslog(c.b,c.d),...(c.rt?.logs?.(c.b,c.d.id)??[])].map(t=>{const m=t.match(SYSLOG_RE);return m?syslogStamp(c.d)+t.slice(t.indexOf(m[1])):/^%/.test(t)?syslogStamp(c.d)+t:t;})];
 return ok(lines.slice(-n).join('\n')||'(log buffer empty)');});
userG.add('show logging',c=>execG.parse('show logging').kind==='ok'?(execG.parse('show logging') as {run:(c:Ctx,a:string[])=>R}).run(c,[]):ok());
userG.add('show logging last <WORD>',(c,a)=>{const p=execG.parse(`show logging last ${a[0]}`);return p.kind==='ok'?p.run(c,p.args):ok();});

/** Sticky port-security: MACs the switch learned on a sticky port become configuration (IOS adds them to running-config). */
function syncSticky(b:Board,d:Device,rt:NetRuntime):Board{
 const n=extOf(d);const ports2=Object.entries(n.ifaces??{}).filter(([,c])=>c.portSecurity?.sticky);if(!ports2.length)return b;
 let rows:{mac:string;port:string;vlan:number}[]=[];try{rows=rt.macTable(b,d.id);}catch{return b;}
 let changed=false;const nn=cloneNet(d);
 for(const [p] of ports2){const ps2=nn.ifaces![p].portSecurity!;const learned=rows.filter(r=>(r.port===p||resolveIf(d,r.port)===p)).map(r=>r.mac.toLowerCase());const cur=new Set(ps2.macs??[]);for(const m of learned){if(cur.size>=Math.max(1,ps2.max))break;if(!cur.has(m)){cur.add(m);changed=true;}}if(changed)ps2.macs=[...cur];}
 if(!changed)return b;nn.saved=false;return patchDevice(b,d.id,{net:nn});
}

function safe<T>(f:()=>T):T|undefined{try{return f();}catch{return undefined;}}
function shortName(c:Ctx,name:string){const p=resolveIf(c.d,name);if(p)return cliName(c.d,p);return name.replace(/^Loopback/,'Lo').replace(/^Vlan/,'Vl').replace(/^GigabitEthernet/,'Gi').replace(/^TenGigabitEthernet/,'Te');}
function ospfIfDetail(c:Ctx,only?:string){const rows=c.rt?safe(()=>ospfInterfaces(c.b,c.d.id)):undefined;if(!rows)return '%OSPF: No router process is configured';const o=extOf(c.d).ospf!;
 const want=only?(only.startsWith('Vlan')||only.startsWith('Loopback')?only:longIf(c.d,only.split('.')[0])+(only.includes('.')?'.'+only.split('.')[1]:'')):undefined;
 const sel=rows.filter(r=>!want||r.iface===want||resolveIf(c.d,r.iface)===only);if(only&&!sel.length)return `%OSPF: OSPF not enabled on ${want}`;
 return sel.map(r=>[`${r.iface} is up, line protocol is up `,`  Internet Address ${r.ipCidr}, Area ${r.area}, Attached via Network Statement`,`  Process ID ${o.pid}, Router ID ${o.routerId??'0.0.0.0'}, Network Type ${r.state==='P2P'?'POINT_TO_POINT':r.state==='LOOP'?'LOOPBACK':'BROADCAST'}, Cost: ${r.cost}`,`  Transmit Delay is 1 sec, State ${r.state}, Priority ${r.priority}`,...(r.state==='LOOP'?['  Loopback interface is treated as a stub Host']:[`  Timer intervals configured, Hello ${r.helloS}, Dead ${r.deadS}, Wait ${r.deadS}, Retransmit 5`,...(r.passive?['    No Hellos (Passive interface) ']:['    Hello due in 00:00:0'+(hash(r.iface)%9)]),`  Neighbor Count is ${r.neighbors.total}, Adjacent neighbor count is ${r.neighbors.full}`])].join('\n')).join('\n');}

// ------------------------------------------------------------------ grammar introspection (coaching / explain)
/** Parse `line` against a mode's grammar without running it. */
export function iosParse(d:Device,mode:CliMode,line:string):ParseResult<Ctx>['kind']{CUR=d;try{return grammarFor[mode].parse(line).kind;}finally{CUR=undefined;}}
/** Keywords and argument names accepted after `lead` in a mode ('' lead = first word). */
export function iosNext(d:Device,mode:CliMode,lead:string):{kws:string[];args:string[];runnable:boolean}|undefined{CUR=d;try{const w=grammarFor[mode].walk(lead);if('error' in w)return;return {kws:[...w.node.kw.keys()],args:w.node.args.map(a=>a.arg.name),runnable:Boolean(w.node.run)};}finally{CUR=undefined;}}
/** Expand abbreviations (`sh ip int br` → `show ip interface brief`) using the mode's grammar. */
export function iosExpand(d:Device,mode:CliMode,line:string):string{CUR=d;try{return grammarFor[mode].expand(line);}finally{CUR=undefined;}}
export const IOS_MODES:CliMode[]=['user','exec','config','if','subif','svi','loop','po','vlan','router','bgp','dhcp','line','acl'];

// ================================================================== v24: management services (NetConfig.services/users/vty/nameServers/rsaKeyBits/clock)
type Svc=NonNullable<NetExt['services']>;
const svc=(c:Ctx,fn:(sv:Svc,n:NetExt)=>string|void)=>edit(c,n=>{n.services??={};return fn(n.services,n);});
function genKeys(b:Board,d:Device,bits:number){const n=cloneNet(d);n.rsaKeyBits=bits;n.services??={};n.services.ssh={enabled:true,version:n.services.ssh?.version??(bits>=768?2:1)};n.saved=false;const name=`${hostLabel(d)}.${n.domain}`;
 return {board:patchDevice(b,d.id,{net:n}),output:`The name for the keys will be: ${name}\n\n% The key modulus size is ${bits} bits\n% Generating ${bits} bit RSA keys, keys will be non-exportable...\n[OK] (elapsed time was ${bits>=2048?3:1} seconds)\n\n*${new Date().toISOString().slice(11,23)}: %SSH-5-ENABLED: SSH ${bits>=768?'1.99':'1.5'} has been enabled`};}
const rsaGuard=(c:Ctx)=>/^(Switch|Router|Ethernet-switch-\d+|Router-\d+)$/i.test(hostLabel(c.d))?'% Please define a hostname other than Switch.':!extOf(c.d).domain?'% Please define a domain-name first.':'';
confG.add('crypto key generate rsa',c=>{const g2=rsaGuard(c);if(g2)return ok(g2);return {session:{...c.s,confirm:'rsa'},output:`The name for the keys will be: ${hostLabel(c.d)}.${extOf(c.d).domain}\nChoose the size of the key modulus in the range of 360 to 4096 for your\n  General Purpose Keys. Choosing a key modulus greater than 512 may take\n  a few minutes.\n\nHow many bits in the modulus [512]: `};});
confG.add('crypto key generate rsa modulus <N>',(c,a)=>{const g2=rsaGuard(c);if(g2)return ok(g2);const bits=Number(a[0]);if(bits<360||bits>4096)return ok(caretFor(c,c.raw.indexOf(a[0])));return genKeys(c.b,c.d,bits);});
confG.add('crypto key generate rsa general-keys modulus <N>',(c,a)=>{const g2=rsaGuard(c);if(g2)return ok(g2);return genKeys(c.b,c.d,Number(a[0]));});
confG.add('crypto key zeroize rsa',c=>edit(c,n=>{delete n.rsaKeyBits;if(n.services?.ssh)n.services.ssh.enabled=false;return '% All keys will be removed.\n% All router certs issued using these keys will also be removed.\nDo you really want to remove these keys? [yes/no]: yes';}));
confG.add('ip ssh version <N>',(c,a)=>{const v=Number(a[0]);if(v!==1&&v!==2)return ok(caretFor(c,c.raw.indexOf(a[0])));const bits=extOf(c.d).rsaKeyBits??0;if(v===2&&bits<768)return ok('Please create RSA keys to enable SSH (and of atleast 768 bits for SSH v2).');return svc(c,sv=>{sv.ssh={enabled:bits>0,version:v as 1|2};});});
confG.add('ip ssh time-out <N>',(c,a)=>{const v=Number(a[0]);if(!(v>=1&&v<=120))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return edit(c,n=>{n.services={...n.services,ssh:{...(n.services?.ssh??{enabled:false}),timeout:v} as never};});})
 .add('ip ssh authentication-retries <N>',(c,a)=>{const v=Number(a[0]);if(!(v>=0&&v<=5))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return edit(c,n=>{n.services={...n.services,ssh:{...(n.services?.ssh??{enabled:false}),retries:v} as never};});});
confG.add('ip name-server <LINE>',(c,a)=>{const ips=a[0].split(/\s+/);if(ips.some(x=>!isIp(x)))return ok(caretFor(c,c.raw.indexOf(ips.find(x=>!isIp(x))!)));return edit(c,n=>{n.nameServers=[...new Set([...(n.nameServers??[]),...ips])].slice(0,6);});}).add('no ip name-server',c=>edit(c,n=>{delete n.nameServers;}));
confG.add('ip dns server',c=>svc(c,sv=>{sv.dns={enabled:true,records:sv.dns?.records??[]};})).add('no ip dns server',c=>svc(c,sv=>{if(sv.dns)sv.dns.enabled=false;}));
confG.add('ip host <WORD> <A.B.C.D>',(c,a)=>svc(c,sv=>{const recs=(sv.dns?.records??[]).filter(r=>r.name!==a[0]);sv.dns={enabled:sv.dns?.enabled??false,records:[...recs,{name:a[0],type:'A',value:a[1]}]};})).add('no ip host <WORD>',(c,a)=>svc(c,sv=>{if(sv.dns)sv.dns.records=sv.dns.records.filter(r=>r.name!==a[0]);}));
confG.add('ip http server',c=>svc(c,sv=>{sv.http={...sv.http,enabled:true};})).add('no ip http server',c=>svc(c,sv=>{if(sv.http)sv.http.enabled=false;})).add('ip http secure-server',c=>svc(c,sv=>{sv.http={enabled:sv.http?.enabled??false,...sv.http,https:true};})).add('no ip http secure-server',c=>svc(c,sv=>{if(sv.http)sv.http.https=false;}));
const userAdd=(c:Ctx,u:string,priv:number,kind:'secret'|'password',pw:string,typ?:string):R=>{let sec=pw,st:string|undefined;if(typ==='7'){const d0=type7Decode(pw);if(d0===undefined)return ok('Invalid encrypted password');sec=d0;}else if(typ&&typ!=='0'){if(kind==='password')return ok(caretFor(c,c.raw.lastIndexOf(typ)));if(!/^\$\d\$/.test(pw))return ok('ERROR: The secret you entered is not a valid encrypted secret.');st=typ;}
 return edit(c,n=>{n.users=[...(n.users??[]).filter(x=>x.name!==u),{name:u,privilege:priv,secret:sec,...(st?{secretType:st}:{}),...(kind==='password'?{type:'password'}:{})} as NonNullable<NetExt['users']>[number]];});};
confG.add('username <WORD> secret <N> <WORD>',(c,a)=>userAdd(c,a[0],1,'secret',a[2],a[1])).add('username <WORD> privilege <N> secret <N> <WORD>',(c,a)=>Number(a[1])>15?ok(caretFor(c,c.raw.indexOf(a[1]))):userAdd(c,a[0],Number(a[1]),'secret',a[3],a[2]))
 .add('username <WORD> password <N> <WORD>',(c,a)=>userAdd(c,a[0],1,'password',a[2],a[1])).add('username <WORD> privilege <N> password <N> <WORD>',(c,a)=>Number(a[1])>15?ok(caretFor(c,c.raw.indexOf(a[1]))):userAdd(c,a[0],Number(a[1]),'password',a[3],a[2]));
confG.add('username <WORD> secret <WORD>',(c,a)=>userAdd(c,a[0],1,'secret',a[1])).add('username <WORD> password <WORD>',(c,a)=>userAdd(c,a[0],1,'password',a[1]));
confG.add('username <WORD> privilege <N> secret <WORD>',(c,a)=>Number(a[1])>15?ok(caretFor(c,c.raw.indexOf(a[1]))):userAdd(c,a[0],Number(a[1]),'secret',a[2])).add('username <WORD> privilege <N> password <WORD>',(c,a)=>userAdd(c,a[0],Number(a[1]),'password',a[2]));
confG.add('no username <WORD>',(c,a)=>edit(c,n=>{n.users=(n.users??[]).filter(x=>x.name!==a[0]);}));
const ntp=(sv:Svc)=>sv.ntp??={};
confG.add('ntp server <A.B.C.D>',(c,a)=>svc(c,sv=>{const x=ntp(sv);x.servers=[...new Set([...(x.servers??[]),a[0]])];})).add('no ntp server <A.B.C.D>',(c,a)=>svc(c,sv=>{const x=ntp(sv);x.servers=(x.servers??[]).filter(y=>y!==a[0]);}));
confG.add('ntp master',c=>svc(c,sv=>{const x=ntp(sv);x.master=true;x.stratum=8;})).add('ntp master <N>',(c,a)=>svc(c,sv=>{const x=ntp(sv);x.master=true;x.stratum=Number(a[0]);})).add('no ntp master',c=>svc(c,sv=>{const x=ntp(sv);delete x.master;delete x.stratum;}));
const snmp=(sv:Svc)=>sv.snmp??={communities:[]};
const comm=(c:Ctx,name:string,mode:'ro'|'rw')=>svc(c,sv=>{const x=snmp(sv);x.communities=[...(x.communities??[]).filter(y=>y.name!==name),{name,mode}];});
for(const m of ['RO','RW','ro','rw'])confG.add(`snmp-server community <WORD> ${m}`,(c,a)=>comm(c,a[0],m.toLowerCase() as 'ro'|'rw'));
confG.add('snmp-server community <WORD>',(c,a)=>comm(c,a[0],'ro')).add('no snmp-server community <WORD>',(c,a)=>svc(c,sv=>{const x=snmp(sv);x.communities=(x.communities??[]).filter(y=>y.name!==a[0]);}));
confG.add('snmp-server location <LINE>',(c,a)=>svc(c,sv=>{snmp(sv).location=a[0];})).add('snmp-server contact <LINE>',(c,a)=>svc(c,sv=>{snmp(sv).contact=a[0];}));
const sys=(sv:Svc)=>sv.syslog??={};
confG.add('logging host <A.B.C.D>',(c,a)=>svc(c,sv=>{const x=sys(sv);x.hosts=[...new Set([...(x.hosts??[]),a[0]])];})).add('logging <A.B.C.D>',(c,a)=>svc(c,sv=>{const x=sys(sv);x.hosts=[...new Set([...(x.hosts??[]),a[0]])];})).add('no logging host <A.B.C.D>',(c,a)=>svc(c,sv=>{const x=sys(sv);x.hosts=(x.hosts??[]).filter(y=>y!==a[0]);}));
const LEVELS=['emergencies','alerts','critical','errors','warnings','notifications','informational','debugging'];
confG.add('logging trap <WORD>',(c,a)=>{const lv=/^\d$/.test(a[0])?Number(a[0]):LEVELS.indexOf(a[0].toLowerCase());if(lv<0||lv>7)return ok(caretFor(c,c.raw.indexOf(a[0])));return svc(c,sv=>{sys(sv).level=lv;});});
const lg=(c:Ctx,fn:(x:{buffered?:number;console?:boolean;ts?:string})=>void)=>edit(c,n=>{fn(((n as NetExt&{logging?:{buffered?:number;console?:boolean;ts?:string}}).logging??={}));});
confG.add('logging buffered <N>',(c,a)=>{const v=Number(a[0]);if(!(v>=4096&&v<=2147483647))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return lg(c,x=>{x.buffered=v;});}).add('logging console',c=>lg(c,x=>{x.console=true;})).add('no logging console',c=>lg(c,x=>{x.console=false;}));
for(const v of ['datetime msec','datetime','uptime','datetime msec localtime','datetime localtime'])confG.add(`service timestamps log ${v}`,c=>lg(c,x=>{x.ts=v;})).add(`service timestamps debug ${v}`,c=>edit(c,n=>{((n as NetExt&{logging?:{tsDebug?:string}}).logging??={}).tsDebug=v;}));
confG.add('no service timestamps log',c=>lg(c,x=>{x.ts='none';}));
confG.add('clock timezone <WORD> <WORD>',(c,a)=>{const o=Number(a[1]);if(!(o>=-23&&o<=23))return ok(caretFor(c,c.raw.lastIndexOf(a[1])));return edit(c,n=>{n.clock={...n.clock,timezone:a[0],offsetH:o};});}).add('clock timezone <WORD> <WORD> <N>',(c,a)=>edit(c,n=>{n.clock={...n.clock,timezone:a[0],offsetH:Number(a[1])};}));
execG.add('clock set <LINE>',(c,a)=>{if(!/^\d{1,2}:\d{2}:\d{2} \d{1,2} [A-Za-z]{3,} \d{4}$/.test(a[0])&&!/^\d{1,2}:\d{2}:\d{2} [A-Za-z]{3,} \d{1,2} \d{4}$/.test(a[0]))return ok('% Incomplete command.');const tm=parseClockSet(a[0]);if(tm===undefined)return ok('% Invalid input detected');return edit(c,n=>{n.clockSet=a[0];(n as NetExt&{clockSkewMs?:number}).clockSkewMs=tm-Date.now()-(n.clock?.offsetH??0)*3600000;});});
function parseClockSet(v:string):number|undefined{const m=v.match(/^(\d{1,2}):(\d{2}):(\d{2}) (?:(\d{1,2}) ([A-Za-z]{3})\w* |([A-Za-z]{3})\w* (\d{1,2}) )(\d{4})$/);if(!m)return;const mon=MON.findIndex(x=>x.toLowerCase()===(m[5]??m[6]).slice(0,3).toLowerCase());const day=Number(m[4]??m[7]);if(mon<0)return;return Date.UTC(Number(m[8]),mon,day,Number(m[1]),Number(m[2]),Number(m[3]));}
confG.add('banner login <LINE>',(c,a)=>edit(c,n=>{const t=a[0];n.bannerLogin=t.length>1&&t.endsWith(t[0])?t.slice(1,-1):t.replace(/^\^C|\^C$/g,'');})).add('banner exec <LINE>',(c,a)=>edit(c,n=>{const t=a[0];n.bannerExec=t.length>1&&t.endsWith(t[0])?t.slice(1,-1):t.replace(/^\^C|\^C$/g,'');}));
// ---- show
const clockNow=(d:Device)=>{const n=extOf(d);const t=deviceNow(d);return `*${t.toISOString().slice(11,23)} ${n.clock?.timezone??'UTC'} ${t.toUTCString().slice(0,3)} ${t.toUTCString().slice(8,11)} ${t.getUTCDate()} ${t.getUTCFullYear()}`;};
execG.add('show clock',c=>ok(clockNow(c.d))).add('show clock detail',c=>{const x=extOf(c.d).services?.ntp;return ok(`${clockNow(c.d).replace(/^\*/,x?.servers?.length?'':'*')}\nTime source is ${x?.servers?.length?'NTP':x?.master?'NTP (master)':extOf(c.d).clockSet?'user configuration':'hardware calendar'}`);});
userG.add('show clock',c=>ok(clockNow(c.d)));
execG.add('show ip ssh',c=>{const n=extOf(c.d),bits=n.rsaKeyBits;return ok(bits?`SSH Enabled - version ${n.services?.ssh?.version===2?'2.0':'1.99'}\nAuthentication methods:publickey,keyboard-interactive,password\nAuthentication timeout: ${(n.services?.ssh as {timeout?:number}|undefined)?.timeout??120} secs; Authentication retries: ${(n.services?.ssh as {retries?:number}|undefined)?.retries??3}\nMinimum expected Diffie Hellman key size : 2048 bits\nIOS Keys in SECSH format(ssh-rsa, base64 encoded): ${hostLabel(c.d)}.${n.domain}\nssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAAA${btoa(c.d.id).slice(0,40)}...`:`SSH Disabled - version 1.99\n%Please create RSA keys to enable SSH (and of atleast 768 bits for SSH v2).\nAuthentication timeout: ${(n.services?.ssh as {timeout?:number}|undefined)?.timeout??120} secs; Authentication retries: ${(n.services?.ssh as {retries?:number}|undefined)?.retries??3}`);});
/* cli-vendors-5: the planner's Run commands for NX-OS (DHCP relay, SSH) and EOS (SSH, DHCP server) — real on that OS only */
execG.add('show ip dhcp relay',c=>{if(c.f!=='nxos')return ok(caretFor(c,c.raw.indexOf('dhcp')));const h=Object.entries(extOf(c.d).helpers??{}).flatMap(([k,l])=>l.map(ip=>({k,ip})));const nm=(k:string)=>/^Vlan/i.test(k)?k.replace(/^vlan/i,'Vlan'):resolveIf(c.d,k)?cliName(c.d,resolveIf(c.d,k)!):k;
 return ok(['DHCP relay service is enabled','Insertion of option 82 is disabled','Insertion of VPN suboptions is disabled','Insertion of cisco suboptions is disabled','Global smart-relay is disabled','Relay Trusted Functionality is disabled','Relay Trusted Port is Globally disabled','V4 Relay Trusted Port is Globally disabled','','Helper addresses are configured on the following interfaces:',' Interface        Relay Address     VRF Name',' -------------    -------------     --------',...h.map(x=>` ${nm(x.k).padEnd(17)}${x.ip.padEnd(18)}`)].join('\n'));});
execG.add('show ssh server',c=>c.f!=='nxos'?ok(caretFor(c,c.raw.indexOf('server'))):ok('ssh version 2 is enabled\nssh port 22')); /* NX-OS: feature ssh is on by default */
execG.add('show management ssh',c=>c.f!=='eos'?ok(caretFor(c,c.raw.indexOf('management'))):ok(['SSHD status for Default VRF is enabled','SSH connection limit is 50','SSH per host connection limit is 20','FIPS status: disabled'].join('\n')));
execG.add('show dhcp server leases',c=>{if(c.f!=='eos')return ok(caretFor(c,c.raw.indexOf('dhcp')));const t=(ms:number)=>new Date(ms).toISOString().replace('T',' ').slice(0,19).replace(/-/g,'/')+' UTC';
 return ok(bindings(c).map(x=>[x.ip,`End: ${t(Date.now()+86400000)}`,`Last transaction: ${t(Date.now())}`,`MAC address: ${fmtMac(x.mac,'cisco')}`].join('\n')).join('\n\n'));});
execG.add('show ssh',c=>ok(extOf(c.d).rsaKeyBits?'Connection Version Mode Encryption  Hmac         State                 Username\n%No SSHv2 server connections running.':'%No SSHv1 server connections running.\n%No SSHv2 server connections running.'));
execG.add('show users',c=>{const vs=((c.d.net??{}) as {vtySessions?:{line:number;user:string;from:string}[]}).vtySessions??[];return ok(['    Line       User       Host(s)              Idle       Location','*  0 con 0                idle                 00:00:00   ',...vs.map(v=>`   ${String(v.line+1).padStart(2)} vty ${v.line}     ${v.user.padEnd(10)} idle                 00:00:00 ${v.from}`),'','  Interface    User               Mode         Idle     Peer Address'].join('\n'));});userG.add('show users',c=>(execG.parse('show users') as {run:(c:Ctx,a:string[])=>R}).run(c,[]));
execG.add('show ntp status',c=>{const x=extOf(c.d).services?.ntp;const synced=Boolean(x?.servers?.length||x?.master);return ok(synced?`Clock is synchronized, stratum ${x?.master?(x.stratum??8):3}, reference is ${x?.master?'127.127.1.1':x!.servers![0]}\nnominal freq is 250.0000 Hz, actual freq is 250.0000 Hz, precision is 2**10\nntp uptime is 135400 (1/100 of seconds), resolution is 4000\nreference time is E9B3C1F4.4A3D70A4 (${clockNow(c.d).slice(1)})\nclock offset is 0.0000 msec, root delay is 0.00 msec\nroot dispersion is 2.31 msec, peer dispersion is 1.20 msec`:'Clock is unsynchronized, stratum 16, no reference clock\nnominal freq is 250.0000 Hz, actual freq is 250.0000 Hz, precision is 2**10');});
execG.add('show ntp associations',c=>{const x=extOf(c.d).services?.ntp;return ok(['','  address         ref clock       st   when   poll reach  delay  offset   disp',...(x?.master?[`*~127.127.1.1     .LOCL.          ${String((x.stratum??8)-1).padStart(2)}      6     16   377  0.000   0.000  1.204`]:[]),...(x?.servers??[]).map((y,i)=>`${i===0&&!x?.master?'*':'+'}~${y.padEnd(15)} 127.127.1.1      2     22     64   377  1.012  -0.218  2.155`),' * sys.peer, # selected, + candidate, - outlyer, x falseticker, ~ configured'].join('\n'));});
execG.add('show snmp community',c=>{const cm=extOf(c.d).services?.snmp?.communities??[];return ok(cm.map(k=>`\nCommunity name: ${k.name}\nCommunity Index: ${k.name}\nCommunity SecurityName: ${k.name}\nstorage-type: nonvolatile        active\naccess: ${k.mode==='rw'?'read-write':'read-only'}`).join('\n')||'% SNMP agent not enabled');});
execG.add('show ip http server status',c=>{const sv=extOf(c.d).services??{};return ok([`HTTP server status: ${sv.http?.enabled?'Enabled':'Disabled'}`,'HTTP server port: 80','HTTP server active supplementary listener ports: 21111',`HTTP server authentication method: enable`,`HTTP secure server capability: Present`,`HTTP secure server status: ${sv.http?.https?'Enabled':'Disabled'}`,'HTTP secure server port: 443'].join('\n'));});
execG.add('show hosts',c=>{const n=extOf(c.d),h=Object.fromEntries((n.services?.dns?.records??[]).map(r=>[r.name,r.value]));return ok([`Default domain is ${n.domain??'not set'}`,`Name/address lookup uses ${n.noDomainLookup?'static mappings':'domain service'}`,`Name servers are ${n.nameServers?.join(', ')??'255.255.255.255'}`,'','Codes: UN - unknown, EX - expired, OK - OK, ?? - revalidate','       temp - temporary, perm - permanent','       NA - Not Applicable None - Not defined','','Host                      Port  Flags      Age Type   Address(es)',...Object.entries(h).map(([k,ip])=>`${k.padEnd(25)} None  (perm, OK)  0   IP    ${ip}`)].join('\n'));});
type HwLike={psus?:{id:string|number;status:string;watts?:number;pid?:string;serial?:string}[];fans?:{id:string|number;status:string;rpm?:number}[];temps?:{name:string;c:number;status?:string}[];modules?:{name:string;pid?:string;serial?:string;status?:string}[];alarms?:string[]};
const hwOf=(d:Device):HwLike|undefined=>{const x=(d as unknown as {hw?:unknown}).hw;return x&&typeof x==='object'?x as HwLike:undefined;};
execG.add('show power',c=>(execG.parse('show environment power') as {run:(c:Ctx,a:string[])=>R}).run(c,[]));
execG.add('show system mtu',c=>{const m=(extOf(c.d) as NetExt&{systemMtu?:number}).systemMtu??1500;return ok(`Global Ethernet MTU is ${m} bytes.`);});

// ---- ip default-gateway (L2 switch management plane; ignored while ip routing is on)
confG.add('spanning-tree extend system-id',c=>c.d.kind==='switch'?ok():ok(caretFor(c,0))).add('ip forward-protocol nd',()=>ok()).add('no ip forward-protocol nd',()=>ok('% Note: kept enabled (UDP forwarding of helper-addressed broadcasts is always modelled)'));
confG.add('ip default-gateway <A.B.C.D>',(c,a)=>edit(c,n=>{n.defaultGateway=a[0];return n.ipRouting&&c.f==='ios'?'':undefined;})).add('no ip default-gateway',c=>edit(c,n=>{delete n.defaultGateway;})).add('no ip default-gateway <A.B.C.D>',c=>edit(c,n=>{delete n.defaultGateway;}));
const redirects=(c:Ctx)=>{const gw=extOf(c.d).defaultGateway;return `${gw?`Default gateway is ${gw}`:'Default gateway is not set'}\n\nHost               Gateway           Last Use    Total Uses  Interface\nICMP redirect cache is empty`;};
execG.add('show ip redirects',c=>ok(redirects(c)));userG.add('show ip redirects',c=>ok(redirects(c)));

/** Keywords IOS hides from `?` in this context (switchport on routers, encapsulation outside subinterfaces …). */
export function helpHide(d:Device,s:CliSession):(k:string)=>boolean{const f=flavorOf(d);
 const routedIf=s.mode==='subif'||s.mode==='svi'||s.mode==='loop'||!isSw(d)||(s.mode==='if'&&Boolean(extOf(d).ifaces?.[s.port]?.routed));
 return (k:string)=>(routedIf&&(k==='switchport'||k==='spanning-tree')&&s.mode!=='if'||(!isSw(d)&&(k==='switchport'||k==='spanning-tree')))||(k==='encapsulation'&&s.mode!=='subif')||(k==='feature'&&f!=='nxos')||(['transceiver','optic','cable-test','speed','duplex'].includes(k)&&(s.mode==='subif'||s.mode==='svi'||s.mode==='loop'))||(k==='vlan'&&!isSw(d)&&s.mode==='config')||(k==='pvst'&&(f==='eos'||f==='nxos'))||(k==='mstp'&&f!=='eos');} /* `spanning-tree mode ?`: EOS and NX-OS have no pvst (NX-OS refuses it at :1826), only EOS spells MST mstp */
export type IosCand={kws:{k:string;help:string}[];args:{name:string;help:string;arg:Arg;iface:boolean}[];runnable:boolean;global:boolean};
/** Structured view of what may follow `lead` in this mode (falls back to global config inside sub-modes, as IOS does). */
export function iosCandidates(d:Device,s:CliSession,lead:string):IosCand|undefined{CUR=d;try{
 const at2=(G:G)=>{const w=G.walk(lead);return 'error' in w?undefined:w.node;};
 let n=at2(grammarFor[s.mode]),global=false;if(!n&&!['user','exec','config'].includes(s.mode)&&lead.trim()){n=at2(confG);global=Boolean(n);}
 if(!n)return;const hide=lead.trim()?()=>false:helpHide(d,s);
 return {kws:[...n.kw].filter(([k])=>!hide(k)).map(([k,v])=>({k,help:v.help??''})),args:n.args.map(a=>({name:a.arg.name,help:a.arg.help,arg:a.arg,iface:a.arg===ifArg||a.arg===ifxArg||a.arg===rangeArg})),runnable:Boolean(n.run),global};}finally{CUR=undefined;}}

// context-specific help strings (IOS prints different text for the same keyword in different places)
function setHelp(G:G,path:string,text:string){let n=G.root;for(const t of path.split(' ')){const k=n.kw.get(t);if(!k)return;n=k;}n.help=text;}
setHelp(ifG,'switchport mode access','Set trunking mode to ACCESS unconditionally');setHelp(ifG,'switchport mode trunk','Set trunking mode to TRUNK unconditionally');
setHelp(ifG,'switchport mode dynamic','Set trunking mode to dynamically negotiate access or trunk mode');setHelp(ifG,'switchport mode dynamic auto','Set trunking mode dynamic negotiation parameter to AUTO');setHelp(ifG,'switchport mode dynamic desirable','Set trunking mode dynamic negotiation parameter to DESIRABLE');
setHelp(ifG,'switchport trunk','Set trunking characteristics of the interface');setHelp(ifG,'switchport access vlan','Set VLAN when interface is in access mode');
setHelp(ifG,'switchport trunk allowed vlan','Set allowed VLANs when interface is in trunking mode');setHelp(ifG,'switchport trunk native vlan','Set native VLAN when interface is in trunking mode');
setHelp(ifG,'ip','Interface Internet Protocol config commands');setHelp(confG,'ip','Global IP configuration subcommands');setHelp(confG,'interface','Select an interface to configure');
setHelp(confG,'vlan','Vlan commands');setHelp(confG,'router','Enable a routing process');setHelp(confG,'line','Configure a terminal line');setHelp(confG,'username','Establish User Name Authentication');
setHelp(confG,'crypto','Encryption module');setHelp(confG,'ntp','Configure NTP');setHelp(confG,'logging','Modify message logging facilities');setHelp(confG,'snmp-server','Modify SNMP engine parameters');
setHelp(confG,'access-list','Add an access list entry');setHelp(confG,'spanning-tree','Spanning Tree Subsystem');setHelp(confG,'service','Modify use of network based services');setHelp(confG,'clock','Configure time-of-day clock');
setHelp(confG,'no','Negate a command or set its defaults');setHelp(confG,'do','To run exec commands in config mode');setHelp(confG,'end','Exit from configure mode');setHelp(confG,'exit','Exit from configure mode');
setHelp(execG,'show','Show running system information');setHelp(execG,'ping','Send echo messages');setHelp(execG,'traceroute','Trace route to destination');setHelp(execG,'configure','Enter configuration mode');
setHelp(execG,'copy','Copy from one file to another');setHelp(execG,'write','Write running configuration to memory, network, or terminal');setHelp(execG,'disable','Turn off privileged commands');setHelp(execG,'exit','Exit from the EXEC');
// lab additions used by templates
confG.add('login block-for <N> attempts <N> within <N>',(c,a)=>edit(c,n=>{(n as NetExt&{loginBlock?:string}).loginBlock=`${a[0]} attempts ${a[1]} within ${a[2]}`;}),'Set quiet-mode active time period');
confG.add('no login block-for',c=>edit(c,n=>{delete (n as NetExt&{loginBlock?:string}).loginBlock;}));

// ---- running vs startup differences
execG.add('show archive config differences',c=>{const st=extOf(c.d).startup;if(!st)return ok('%Error opening nvram:startup-config (No such file or directory)');const df=configDiff(st,runningConfig(c.d));
 if(!df.length)return ok('!Contextual Config Diffs:\n!No changes were found');return ok(['!Contextual Config Diffs:',...df.map(x=>x.op===' '?x.line:x.line.replace(/^(\s*)/,`$1${x.op}`))].join('\n'));});
execG.add('show archive config differences nvram:startup-config system:running-config',c=>(execG.parse('show archive config differences') as {run:(c:Ctx,a:string[])=>R}).run(c,[]));
execG.add('show running-config diff',c=>{if(c.f!=='nxos')return ok(caretFor(c,c.raw.toLowerCase().indexOf('diff')));const st=extOf(c.d).startup;if(!st)return ok('Startup-config is empty');const df=configDiff(st,runningConfig(c.d));if(!df.length)return ok('');
 return ok(['*** Startup-config','--- Running-config','***************',...df.map(x=>`${x.op==='+'?'+':x.op==='-'?'-':' '} ${x.line}`)].join('\n'));});

// ================================================================== v27: BGP, HSRP
bgpG.add('exit',c=>c.s.af?{session:{...c.s,af:undefined},output:''}:goto(c,'config')).add('end',c=>cfgI(c));bgpNbrG.add('exit',c=>goto(c,'bgp')).add('end',c=>cfgI(c));
type BgpCfg=NonNullable<NetExt['bgp']>;
const bgp=(c:Ctx,fn:(x:BgpCfg)=>string|void)=>edit(c,n=>{if(!n.bgp)return '% BGP not configured';return fn(n.bgp);});
confG.add('router bgp <N>',(c,a)=>{if(c.f==='nxos'){const e=needFeature(c,'bgp',0);if(e)return ok(e);}const asn=Number(a[0]);const cur=extOf(c.d).bgp;if(cur&&cur.asn!==asn)return ok(`BGP is already running; AS is ${cur.asn}`);const r=cur?{}:edit(c,n=>{n.bgp={asn,neighbors:[],networks:[]};});return {...r,session:{mode:'bgp',port:'',history:c.s.history}};});
confG.add('no router bgp <N>',(c,a)=>edit(c,n=>{if(n.bgp?.asn===Number(a[0]))delete n.bgp;}));
bgpG.add('bgp router-id <A.B.C.D>',(c,a)=>bgp(c,x=>{x.routerId=a[0];})).add('router-id <A.B.C.D>',(c,a)=>bgp(c,x=>{x.routerId=a[0];})).add('no bgp router-id',c=>bgp(c,x=>{delete x.routerId;}));
const addNbr=(c:Ctx,ip:string,as:number)=>bgp(c,x=>{x.neighbors=[...x.neighbors.filter(y=>y.ip!==ip),{ip,remoteAs:as}];});
bgpG.add('neighbor <A.B.C.D> remote-as <N>',(c,a)=>addNbr(c,a[0],Number(a[1]))).add('no neighbor <A.B.C.D>',(c,a)=>bgp(c,x=>{x.neighbors=x.neighbors.filter(y=>y.ip!==a[0]);}));
const NOPT:[string,string][]=[['description <LINE>','description'],['update-source <WORD>','updateSource'],['next-hop-self','nextHopSelf'],['send-community','sendCommunity'],['send-community extended','sendCommunityExt'],['maximum-routes <N>','maxRoutes'],['maximum-prefix <N>','maxPrefix'],['ebgp-multihop <N>','ebgpMultihop'],['soft-reconfiguration inbound','softReconfig'],['peer group <WORD>','peerGroup'],['bfd','bfd'],['password <WORD>','password'],['shutdown','shutdown']];
const nbrOpt=(c:Ctx,ip:string,key:string,val:string|number|boolean|undefined)=>bgp(c,x=>{const nb=x.neighbors.find(y=>y.ip===ip) as (Record<string,unknown>&{ip:string})|undefined;if(!nb)return `% Specify remote-as or peer-group commands first`;if(val===undefined)delete nb[key];else nb[key]=val;});
bgpG.add('neighbor <A.B.C.D> timers <N> <N>',(c,a)=>{const k=Number(a[1]),h=Number(a[2]);if(h!==0&&h<3*k)return ok('% Hold time must be 0 or at least 3 × keepalive');return nbrOpt(c,a[0],'timers',{keepalive:k,hold:h} as never);}).add('no neighbor <A.B.C.D> timers',(c,a)=>nbrOpt(c,a[0],'timers',undefined))
 .add('neighbor <A.B.C.D> fall-over bfd',(c,a)=>nbrOpt(c,a[0],'bfd',true)).add('no neighbor <A.B.C.D> fall-over bfd',(c,a)=>nbrOpt(c,a[0],'bfd',undefined));
bgpNbrG.add('timers <N> <N>',(c,a)=>nbrOpt(c,c.s.nbr!,'timers',{keepalive:Number(a[0]),hold:Number(a[1])} as never));
for(const [k,key] of NOPT){bgpG.add(`neighbor <A.B.C.D> ${k}`,(c,a)=>nbrOpt(c,a[0],key,a.length>2?`${a[1]} ${a[2]}`:a[1]!==undefined?(/^\d+$/.test(a[1])?Number(a[1]):a[1]):true));bgpG.add(`no neighbor <A.B.C.D> ${k.replace(/ <[A-Z]+>/g,'')}`,(c,a)=>nbrOpt(c,a[0],key,undefined));bgpNbrG.add(k,(c,a)=>nbrOpt(c,c.s.nbr!,key,a.length>1?`${a[0]} ${a[1]}`:a[0]!==undefined?(/^\d+$/.test(a[0])?Number(a[0]):a[0]):true));}
bgpG.add('neighbor <A.B.C.D>',(c,a)=>c.f==='nxos'?{session:{...c.s,mode:'bgpnbr',nbr:a[0]}}:ok('% Incomplete command.'));
bgpNbrG.add('remote-as <N>',(c,a)=>addNbr(c,c.s.nbr!,Number(a[0]))).add('address-family ipv4 unicast',c=>nbrOpt(c,c.s.nbr!,'afIpv4',true));
const addNet=(c:Ctx,p:string,m:string)=>{if(!isMask(m)||netOf(p,m)!==p)return ok('% Inconsistent address and mask');return bgp(c,x=>{x.networks=[...x.networks.filter(y=>!(y.prefix===p&&y.mask===m)),{prefix:p,mask:m}];});};
bgpG.add('network <A.B.C.D> mask <MASK>',(c,a)=>addNet(c,a[0],a[1])).add('network <CIDR>',(c,a)=>{const [p,l]=a[0].split('/');return addNet(c,p,len(Number(l)));}).add('network <A.B.C.D>',(c,a)=>addNet(c,a[0],len(classfulLen(a[0])))); 
bgpG.add('no network <A.B.C.D> mask <MASK>',(c,a)=>bgp(c,x=>{x.networks=x.networks.filter(y=>!(y.prefix===a[0]&&y.mask===a[1]));}));
bgpG.add('exit-address-family',c=>({session:{...c.s,af:undefined},output:''}));
const bopt=(c:Ctx,fn:(x:BgpCfg&{maxPaths?:number;logNbr?:boolean;noDefIpv4?:boolean;multipathRelax?:boolean;redistribute?:string[]})=>string|void)=>bgp(c,x=>fn(x as never));
bgpG.add('maximum-paths <N>',(c,a)=>{const v=Number(a[0]);const lim=c.f==='eos'?512:c.f==='nxos'?64:32;if(!(v>=1&&v<=lim))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return bopt(c,x=>{x.maxPaths=v;});}).add('maximum-paths <N> ecmp <N>',(c,a)=>bopt(c,x=>{x.maxPaths=Number(a[0]);})).add('no maximum-paths',c=>bopt(c,x=>{delete x.maxPaths;}))
 .add('bgp log-neighbor-changes',c=>bopt(c,x=>{x.logNbr=true;})).add('no bgp log-neighbor-changes',c=>bopt(c,x=>{x.logNbr=false;})).add('no bgp default ipv4-unicast',c=>bopt(c,x=>{x.noDefIpv4=true;})).add('bgp default ipv4-unicast',c=>bopt(c,x=>{delete x.noDefIpv4;}))
 .add('bestpath as-path multipath-relax',c=>bopt(c,x=>{x.multipathRelax=true;})).add('bgp bestpath as-path multipath-relax',c=>bopt(c,x=>{x.multipathRelax=true;}));
for(const r of ['connected','static','ospf <N>','ospf'])bgpG.add(`redistribute ${r}`,(c,a)=>bopt(c,x=>{const k=r.startsWith('ospf')?'ospf':r;x.redistribute=[...new Set([...(x.redistribute??[]),k])];void a;})).add(`no redistribute ${r}`,c=>bopt(c,x=>{const k=r.startsWith('ospf')?'ospf':r;x.redistribute=(x.redistribute??[]).filter(y=>y!==k);}));
type BgpRow={peer:string;remoteAs:number;state:string;upDownS?:number;peerRouterId?:string;pfxRcd?:number;pfxSent?:number};
const bgpRows=(c:Ctx):BgpRow[]=>{const bg=extOf(c.d).bgp;if(!bg)return [];let rows:BgpRow[]|undefined;try{rows=c.rt?(((c.rt as {bgpNeighbors?:(b:typeof c.b,id:string)=>BgpRow[]}).bgpNeighbors?.(c.b,c.d.id))??bgpNeighbors(c.b,c.d.id) as BgpRow[]):undefined;}catch{rows=undefined;}return rows??bg.neighbors.map(x=>({peer:x.ip,remoteAs:x.remoteAs,state:'Idle'}));};
const upT=(sec?:number)=>{const s2=sec??0;return s2<86400?`${String(Math.floor(s2/3600)).padStart(2,'0')}:${String(Math.floor(s2%3600/60)).padStart(2,'0')}:${String(s2%60).padStart(2,'0')}`:`${Math.floor(s2/86400)}d${Math.floor(s2%86400/3600)}h`;};
execG.add('show ip bgp summary',c=>{const bg=extOf(c.d).bgp;if(!bg)return ok('% BGP not active');const rows=bgpRows(c);const rid=bg.routerId??S.ifDisplay(c.d,'')??'0.0.0.0';const rs=(c.rt?c.rt.routes(c.b,c.d.id):[]).filter(r=>r.code==='B');
 if(c.f==='nxos')return ok([`BGP summary information for VRF default, address family IPv4 Unicast`,`BGP router identifier ${bg.routerId??'0.0.0.0'}, local AS number ${bg.asn}`,`BGP table version is ${rs.length+bg.networks.length+1}, IPv4 Unicast config peers ${rows.length}, capable peers ${rows.filter(r=>r.state==='Established').length}`,'','Neighbor        V    AS    MsgRcvd    MsgSent   TblVer  InQ OutQ Up/Down  State/PfxRcd',...rows.map(r=>`${r.peer.padEnd(15)} 4 ${String(r.remoteAs).padStart(5)} ${String((r as {msgRcvd?:number}).msgRcvd??0).padStart(10)} ${String((r as {msgSent?:number}).msgSent??0).padStart(10)} ${String(rs.length).padStart(8)}    0    0 ${upT(r.upDownS).padEnd(8)} ${r.state==='Established'?r.pfxRcd??0:r.state}`)].join('\n'));
 return ok([`BGP router identifier ${bg.routerId??rid}, local AS number ${bg.asn}`,`BGP table version is ${rs.length+bg.networks.length+1}, main routing table version ${rs.length+bg.networks.length+1}`,`${rs.length+bg.networks.length} network entries using ${(rs.length+bg.networks.length)*280} bytes of memory`,'','Neighbor        V           AS MsgRcvd MsgSent   TblVer  InQ OutQ Up/Down  State/PfxRcd',...rows.map(r=>`${r.peer.padEnd(15)} 4 ${String(r.remoteAs).padStart(12)} ${String((r as {msgRcvd?:number}).msgRcvd??0).padStart(7)} ${String((r as {msgSent?:number}).msgSent??0).padStart(7)} ${String(rs.length).padStart(8)}    0    0 ${upT(r.upDownS).padEnd(8)} ${r.state==='Established'?r.pfxRcd??0:r.state}`)].join('\n'));});
execG.add('show bgp summary',c=>(execG.parse('show ip bgp summary') as {run:(c:Ctx,a:string[])=>R}).run(c,[])).add('show bgp ipv4 unicast summary',c=>c.f==='ios'&&!extOf(c.d).bgp?ok('% BGP not active'):(execG.parse('show ip bgp summary') as {run:(c:Ctx,a:string[])=>R}).run(c,[])).add('show ip bgp neighbors',c=>ok(bgpRows(c).map(r=>`BGP neighbor is ${r.peer},  remote AS ${r.remoteAs}, ${r.remoteAs===extOf(c.d).bgp?.asn?'internal':'external'} link\n  BGP version 4, remote router ID ${r.peerRouterId??'0.0.0.0'}\n  BGP state = ${r.state}${r.state==='Established'?`, up for ${upT(r.upDownS)}`:''}`).join('\n\n')));
execG.add('show ip bgp',c=>{const bg=extOf(c.d).bgp;if(!bg)return ok('% BGP not active');const rs=(c.rt?c.rt.routes(c.b,c.d.id):[]).filter(r=>r.code==='B');
 const local=bg.networks.map(x=>({p:`${x.prefix}/${mask2len(x.mask)}`,nh:'0.0.0.0',path:'i',w:32768}));const learned=rs.map(r=>({p:`${r.prefix}/${mask2len(r.mask)}`,nh:r.nextHop??'',path:`${bgpRows(c).find(x=>x.peer===r.nextHop)?.remoteAs??''} i`,w:0}));
 return ok([`BGP table version is ${rs.length+local.length+1}, local router ID is ${bg.routerId??'0.0.0.0'}`,'Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,','              r RIB-failure, S Stale, m multipath, b backup-path, f RT-Filter,','              x best-external, a additional-path, c RIB-compressed,','Origin codes: i - IGP, e - EGP, ? - incomplete',...((bg as {rpki?:unknown}).rpki?['RPKI validation codes: V valid, I invalid, N Not found']:[]) /* A028 */,'','     Network          Next Hop            Metric LocPrf Weight Path',...[...local,...learned].sort((x,y)=>x.p.localeCompare(y.p)).map((x,i,arr)=>`${i>0&&arr[i-1].p===x.p?' *m ':' *> '}${(i>0&&arr[i-1].p===x.p?'':x.p).padEnd(17)}${x.nh.padEnd(20)}     0         ${String(x.w).padStart(5)} ${x.path}`)].join('\n'));});
// ---- HSRP (standby)
type SB=NonNullable<NonNullable<NetExt['ifaces']>[string]['standby']>[string];
const sbEdit=(c:Ctx,grp:string,fn:(x:SB)=>void)=>edit(c,n=>{let tgt:{standby?:Record<string,SB>};if(c.s.mode==='svi'){n.svis??={};tgt=n.svis[sviKey(c)]??={};}else if(c.s.mode==='subif'){return '% HSRP on subinterfaces is not modelled in this lab';}else if(c.s.mode==='if'){tgt=ifc(n,c.s.port);}else return '% Invalid in this mode';tgt.standby??={};const x=tgt.standby[grp]??={};fn(x);});
/* NX-OS has no `standby` (HSRP is the `hsrp N` sub-mode after `feature hsrp`) */
const nxNoStandby=(c:Ctx)=>c.f==='nxos'?ok(caret(prompt(c.d,c.s),0,"% Invalid command at '^' marker.")):undefined;
ifG.add('standby <N> ip <A.B.C.D>',(c,a)=>nxNoStandby(c)??sbEdit(c,a[0],x=>{x.ip=a[1];})).add('standby <N> priority <N>',(c,a)=>nxNoStandby(c)??sbEdit(c,a[0],x=>{x.priority=Number(a[1]);})).add('standby <N> preempt',(c,a)=>nxNoStandby(c)??sbEdit(c,a[0],x=>{x.preempt=true;}));
ifG.add('standby ip <A.B.C.D>',(c,a)=>sbEdit(c,'0',x=>{x.ip=a[0];})).add('standby <N> version <N>',(c,a)=>{if(!['1','2'].includes(a[1]))return ok(caretFor(c,c.raw.lastIndexOf(a[1])));return sbEdit(c,a[0],x=>{(x as SB&{version?:number}).version=Number(a[1]);});}).add('standby version <N>',(c,a)=>{if(!['1','2'].includes(a[0]))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return sbEdit(c,'0',x=>{(x as SB&{version?:number}).version=Number(a[0]);});})
 .add('standby <N> timers <N> <N>',(c,a)=>{const h=Number(a[1]),hd=Number(a[2]);if(!(h>=1&&h<=254&&hd>h&&hd<=255))return ok('% Hold time must be greater than hello time');return sbEdit(c,a[0],x=>{Object.assign(x,{hello:h,hold:hd});});})
 .add('standby <N> authentication <WORD>',(c,a)=>sbEdit(c,a[0],x=>{Object.assign(x,{auth:a[1]});})).add('standby <N> name <WORD>',(c,a)=>sbEdit(c,a[0],x=>{Object.assign(x,{name:a[1]});}));
ifG.add('no standby <N> ip',(c,a)=>sbEdit(c,a[0],x=>{delete x.ip;})).add('no standby <N> ip <A.B.C.D>',(c,a)=>sbEdit(c,a[0],x=>{if(x.ip===a[1])delete x.ip;})).add('no standby <N> priority',(c,a)=>sbEdit(c,a[0],x=>{delete x.priority;})).add('no standby <N> priority <N>',(c,a)=>sbEdit(c,a[0],x=>{delete x.priority;})).add('no standby <N> preempt',(c,a)=>sbEdit(c,a[0],x=>{delete x.preempt;})); /* IOS removes one group setting at a time */
ifG.add('no standby <N>',(c,a)=>edit(c,n=>{const t=c.s.mode==='svi'?n.svis?.[sviKey(c)]:n.ifaces?.[c.s.port];if(t?.standby)delete t.standby[a[0]];}));
/** Elect the HSRP active router per (subnet, group): highest priority among routers whose interface is up, then highest IP. */
export function hsrpState(b:Board,d:Device,rt?:NetRuntime):{iface:string;group:string;vip:string;priority:number;preempt:boolean;state:'Active'|'Standby'|'Init';active:string;standby:string}[]{
 const entries:{dev:Device;iface:string;ip:string;mask:string;group:string;vip:string;priority:number;preempt:boolean;up:boolean}[]=[];
 /* effective priority: configured minus `standby N track OBJ decrement D` for every tracked object the engine reports Down */
 const tsCache=new Map<string,{id:string;up:boolean}[]>();const eff=(x:Device,sb:{priority?:number;track?:{object:number;decrement:number}[]})=>{const base=sb.priority??100;if(!sb.track?.length)return base;const f=(rt as unknown as {trackState?:(b:Board,id:string)=>{id:string;up:boolean}[]})?.trackState;if(!f)return base;let st=tsCache.get(x.id);if(!st){st=f.call(rt,b,x.id);tsCache.set(x.id,st);}return Math.max(0,base-sb.track.filter(t=>st!.some(z=>String(z.id)===String(t.object)&&!z.up)).reduce((a,t)=>a+(t.decrement??10),0));};
 for(const x of b.devices){const n=x.net;if(!n)continue;
  for(const [p,ic] of Object.entries(n.ifaces??{}))for(const [g2,sb] of Object.entries(ic.standby??{}))if(sb.ip&&ic.ip&&ic.mask&&(sb as {proto?:string}).proto!=='varp')entries.push({dev:x,iface:p,ip:ic.ip,mask:ic.mask,group:g2,vip:sb.ip,priority:eff(x,sb),preempt:!!sb.preempt,up:portStatUp(b,x,p)});
  for(const [v,sv] of Object.entries(n.svis??{}))for(const [g2,sb] of Object.entries(sv.standby??{}))if(sb.ip&&sv.ip&&sv.mask&&(sb as {proto?:string}).proto!=='varp') /* VARP / VRR / active-gateway are active-active, not an elected group */entries.push({dev:x,iface:'Vlan'+v,ip:sv.ip,mask:sv.mask,group:g2,vip:sb.ip,priority:eff(x,sb),preempt:!!sb.preempt,up:!sv.shutdown&&deviceUp(x)});}
 const mine=entries.filter(e=>e.dev.id===d.id);
 /* hellos reach only the routers cabled together: the engine's election scope (two sites reusing one VIP plan elect separately) */
 const cc=cableComp(b),scope=cc.get(d.id)??d.id;
 /* the engine's election (priority, preempt, incumbency — A083) decides who is Active; ranking by priority only orders the rest */
 const fa=(rt as {fhrpActive?:(b:Board,id:string)=>{group:string;iface:string}[]}|undefined)?.fhrpActive;const actCache=new Map<string,{group:string;iface:string}[]>();
 const isAct=(o:{dev:Device;iface:string;group:string})=>{if(!fa)return undefined;let l=actCache.get(o.dev.id);if(!l){try{l=fa.call(rt,b,o.dev.id);}catch{l=[];}actCache.set(o.dev.id,l);}return l.some(x=>x.group===o.group&&x.iface===o.iface);};
 return mine.map(e=>{const peers0=entries.filter(o=>(cc.get(o.dev.id)??o.dev.id)===scope&&o.group===e.group&&o.vip===e.vip&&netOf(o.ip,o.mask)===netOf(e.ip,e.mask)&&o.up).sort((x,y)=>y.priority-x.priority||ip2n(y.ip)-ip2n(x.ip));
  const engAct=fa?peers0.find(o=>isAct(o)):undefined;const peers=engAct?[engAct,...peers0.filter(o=>o!==engAct)]:peers0;
  const act=peers[0],stb=peers[1];return {iface:e.iface,group:e.group,vip:e.vip,priority:e.priority,preempt:e.preempt,state:!e.up?'Init':act===e?'Active':'Standby',active:act?act===e?'local':act.ip:'unknown',standby:stb?stb===e?'local':stb.ip:'unknown'};});
}
const portStatUp=(b:Board,x:Device,p:string)=>portStat(b,x,p).state==='up';
const deviceUp=(x:Device)=>x.power!==false;
execG.add('show standby brief',c=>{const rows=hsrpState(c.b,c.d,c.rt);return ok(['                     P indicates configured to preempt.','                     |','Interface   Grp  Pri P State   Active          Standby         Virtual IP',...rows.map(r=>`${S.ifDisplay(c.d,r.iface,false).replace(/^Vlan/,'Vl').padEnd(11)} ${r.group.padStart(3)}  ${String(r.priority).padStart(3)} ${r.preempt?'P':' '} ${r.state.padEnd(7)} ${r.active.padEnd(15)} ${r.standby.padEnd(15)} ${r.vip}`)].join('\n'));});
execG.add('show standby',c=>ok(hsrpState(c.b,c.d,c.rt).map(r=>`${S.ifDisplay(c.d,r.iface)} - Group ${r.group}${sbCfg(c.d,r.iface,r.group)?.version===2?' (version 2)':''}\n  State is ${r.state}\n  Virtual IP address is ${r.vip}\n  Active virtual MAC address is ${sbCfg(c.d,r.iface,r.group)?.version===2?'0000.0c9f.f'+Number(r.group).toString(16).padStart(3,'0'):'0000.0c07.ac'+Number(r.group).toString(16).padStart(2,'0')}\n  Hello time ${sbCfg(c.d,r.iface,r.group)?.hello??3} sec, hold time ${sbCfg(c.d,r.iface,r.group)?.hold??10} sec${sbCfg(c.d,r.iface,r.group)?.auth?`\n  Authentication text, string "${sbCfg(c.d,r.iface,r.group)!.auth}"`:''}\n  Preemption ${r.preempt?'enabled':'disabled'}\n  Active router is ${r.active}\n  Standby router is ${r.standby}\n  Priority ${r.priority} (${(sbCfg(c.d,r.iface,r.group) as {priority?:number}|undefined)?.priority===undefined?'default 100':'configured '+(sbCfg(c.d,r.iface,r.group) as {priority?:number}).priority})${((sbCfg(c.d,r.iface,r.group) as {track?:{object:number;decrement:number}[]}|undefined)?.track??[]).map(t=>{const st=((c.rt as unknown as {trackState?:(b:Board,id:string)=>{id:string;up:boolean}[]})?.trackState?.(c.b,c.d.id)??[]).find(z=>String(z.id)===String(t.object));return `\n    Track object ${t.object} state ${st?(st.up?'Up':'Down'):'Init'} decrement ${t.decrement}`;}).join('')}\n  Group name is "${sbCfg(c.d,r.iface,r.group)?.name??`hsrp-${S.ifDisplay(c.d,r.iface).replace(/^(\w{2})\w*?(\d)/,'$1$2')}-${r.group}`}" (${sbCfg(c.d,r.iface,r.group)?.name?'cfgd':'default'})`).join('\n')));

// ---- NX-OS / EOS management syntax
/* EOS: `username admin role network-admin secret X` (role before the secret) */
confG.add('username <WORD> role <WORD> secret <WORD>',(c,a)=>c.f!=='eos'?ok(caretFor(c,c.raw.indexOf('role'))):userAdd(c,a[0],/admin/.test(a[1])?15:1,'secret',a[2])).add('username <WORD> role <WORD> secret <N> <WORD>',(c,a)=>c.f!=='eos'?ok(caretFor(c,c.raw.indexOf('role'))):userAdd(c,a[0],/admin/.test(a[1])?15:1,'secret',a[3]));
confG.add('username <WORD> password <WORD> role <WORD>',(c,a)=>userAdd(c,a[0],/admin/.test(a[2])?15:1,'secret',a[1])).add('username <WORD> password <N> <WORD> role <WORD>',(c,a)=>userAdd(c,a[0],/admin/.test(a[3])?15:1,'secret',a[2]));
confG.add('ssh key rsa <N>',(c,a)=>{const bits=Number(a[0]);if(bits<1024||bits>4096)return ok(caretFor(c,c.raw.indexOf(a[0])));return edit(c,n=>{n.rsaKeyBits=bits;n.services??={};n.services.ssh={enabled:true,version:2};});});
/* AUDIT-2 A211: NX-OS `logging server <A> [severity 0-7] [use-vrf <vrf>]` (NX-OS 9000 system-management logging chapter) */
const logSrv=(c:Ctx,a:string[],lvl?:string,vrf?:string)=>lvl!==undefined&&!(+lvl>=0&&+lvl<=7)?ok(caretFor(c,c.raw.lastIndexOf(lvl))):svc(c,sv=>{const x=sys(sv) as ReturnType<typeof sys>&{vrfs?:Record<string,string>};x.hosts=[...new Set([...(x.hosts??[]),a[0]])];if(lvl!==undefined)x.level=Number(lvl);if(vrf){x.vrfs={...x.vrfs,[a[0]]:vrf};}});
confG.add('logging server <A.B.C.D>',(c,a)=>logSrv(c,a)).add('logging server <A.B.C.D> <N>',(c,a)=>logSrv(c,a,a[1])).add('logging server <A.B.C.D> use-vrf <WORD>',(c,a)=>logSrv(c,a,undefined,a[1])).add('logging server <A.B.C.D> <N> use-vrf <WORD>',(c,a)=>logSrv(c,a,a[1],a[2]));
for(const g2 of ['network-operator','network-admin'])confG.add(`snmp-server community <WORD> group ${g2}`,(c,a)=>comm(c,a[0],g2==='network-admin'?'rw':'ro'));
confG.add('ntp server <A.B.C.D> use-vrf <WORD>',(c,a)=>svc(c,sv=>{const x=ntp(sv);x.servers=[...new Set([...(x.servers??[]),a[0]])];}));
confG.add('management ssh',c=>{if(c.f!=='eos')return ok(caretFor(c,0));const r=svc(c,sv=>{sv.ssh={enabled:true,version:2};});return {...r,session:{mode:'line',port:'',line:'vty',history:c.s.history}};});


const PORTN:Record<number,string>={80:'www',23:'telnet',53:'domain',25:'smtp',21:'ftp',69:'tftp',161:'snmp',123:'ntp',110:'pop3',514:'syslog',179:'bgp'};
/** ACLs as IOS prints them: numbered `access-list N …` and named `ip access-list standard|extended NAME` blocks. */
/* NX-OS / EOS print `ip access-list NAME` (EOS keeps `standard` for a standard list) with prefixes and sequence numbers: they have no `extended`
   keyword and the guides type what running-config shows (checker, 2026-12-13) */
function aclLines(n:NetExt,f?:Flavor):string[]{if(f==='nxos'||f==='eos')return aclLinesNx(n,f);const L:string[]=[];const named:string[]=[],numbered:string[]=[];
 const addr=(a?:string,w?:string)=>!a||a==='any'?'any':a.startsWith('host ')?a:w&&w!=='0.0.0.0'?`${a} ${w}`:`host ${a}`;
 for(const [name,acl] of Object.entries(n.acls??{})){if(/^ZONE-|^NAT-ZONE$/.test(name))continue;const std=acl.type==='standard';
  const rule=(r:AclRule)=>std?`${r.action} ${!r.src||r.src==='any'?'any':r.src.startsWith('host ')?r.src.slice(5):r.srcWild&&r.srcWild!=='0.0.0.0'?`${r.src} ${r.srcWild}`:r.src}${r.log?' log':''}`
   :`${r.action} ${r.proto??'ip'} ${addr(r.src,r.srcWild)} ${addr(r.dst,r.dstWild)}${r.dport!==undefined?` eq ${PORTN[r.dport]??r.dport}`:''}${r.log?' log':''}`;
  const rules=[...acl.rules].sort((a,b)=>a.seq-b.seq);
  if(/^\d+$/.test(name))numbered.push(...rules.map(r=>`access-list ${name} ${rule(r)}`));
  else named.push(`ip access-list ${acl.type} ${name}`,...rules.map((r,i)=>` ${r.seq!==(i+1)*10?`${r.seq} `:''}${rule(r)}`));}
 if(named.length)L.push('!',...named);if(numbered.length)L.push('!',...numbered);return L;}
function aclLinesNx(n:NetExt,f:'nxos'|'eos'):string[]{const L:string[]=[];const ind=f==='eos'?'   ':'  ';
 const pf=(a?:string,w?:string)=>!a||a==='any'?'any':a.startsWith('host ')?(f==='eos'?a:`${a.slice(5)}/32`):`${a}/${mask2len(w&&w!=='0.0.0.0'?n2ip((~ip2n(w))>>>0):'255.255.255.255')}`;
 for(const [name,acl] of Object.entries(n.acls??{})){if(/^ZONE-|^NAT-ZONE$/.test(name))continue;const std=acl.type==='standard';
  L.push('!',`ip access-list ${std&&f==='eos'?'standard ':''}${name}`,...[...acl.rules].sort((a,b)=>a.seq-b.seq).map(r=>`${ind}${r.seq} ${r.action} ${std?pf(r.src,r.srcWild):`${r.proto??'ip'} ${pf(r.src,r.srcWild)} ${pf(r.dst,r.dstWild)}${r.dport!==undefined?` eq ${PORTN[r.dport]??(r.dport===67?'bootps':r.dport)}`:''}`}${r.log?' log':''}`));}
 return L;}

/** First-hop redundancy lines per vendor (one standby model: HSRP on IOS/NX-OS, VRRP on EOS or `vrrp` on IOS). */
function fhrpLines(f:string,groups?:Record<string,{ip?:string;priority?:number;preempt?:boolean;proto?:'hsrp'|'vrrp'}>):string[]{const L:string[]=[];
 for(const [g,x] of Object.entries(groups??{})){
  if(f==='nxos'&&x.proto==='vrrp'){L.push(`  vrrp ${g}`);if(x.priority!==undefined&&x.priority!==100)L.push(`    priority ${x.priority}`);if(x.preempt===false)L.push('    no preempt');if(x.ip)L.push(`    address ${x.ip}`);L.push((x as {shutdown?:boolean}).shutdown?'    shutdown':'    no shutdown');}
  else if(f==='nxos'){L.push(`  hsrp ${g}`);if(x.priority!==undefined&&x.priority!==100)L.push(`    priority ${x.priority}`);if(x.preempt)L.push('    preempt');if(x.ip)L.push(`    ip ${x.ip}`);}
  else if(f==='eos'||x.proto==='vrrp'){const kw=f==='eos'?'ipv4':'ip';if(x.ip)L.push(` vrrp ${g} ${kw} ${x.ip}`);if(x.priority!==undefined&&x.priority!==100)L.push(` vrrp ${g} ${f==='eos'?'priority-level':'priority'} ${x.priority}`);if(x.preempt===false)L.push(` no vrrp ${g} preempt`);}
  else{if(x.ip)L.push(` standby ${g} ip ${x.ip}`);if(x.priority!==undefined&&x.priority!==100)L.push(` standby ${g} priority ${x.priority}`);if(x.preempt)L.push(` standby ${g} preempt`);}}
 return L;}

// ---- VRRP (IOS `vrrp N ip`, EOS `vrrp N ipv4` / `priority-level`) and NX-OS `hsrp N` sub-mode, all onto the standby model
ifG.add('vrrp <N> ip <A.B.C.D>',(c,a)=>c.f==='ios'?sbEdit(c,a[0],x=>{x.ip=a[1];x.proto='vrrp';}):ok(caretFor(c,c.raw.indexOf('ip'))));
ifG.add('vrrp <N> ipv4 <A.B.C.D>',(c,a)=>c.f==='eos'?sbEdit(c,a[0],x=>{x.ip=a[1];x.proto='vrrp';x.preempt??=true;}):ok(caretFor(c,c.raw.indexOf('ipv4'))));
ifG.add('vrrp <N> priority <N>',(c,a)=>sbEdit(c,a[0],x=>{x.priority=Number(a[1]);x.proto='vrrp';})).add('vrrp <N> priority-level <N>',(c,a)=>c.f==='eos'?sbEdit(c,a[0],x=>{x.priority=Number(a[1]);x.proto='vrrp';}):ok(caretFor(c,c.raw.indexOf('priority-level'))));
ifG.add('vrrp <N> preempt',(c,a)=>sbEdit(c,a[0],x=>{x.preempt=true;x.proto='vrrp';})).add('no vrrp <N> preempt',(c,a)=>sbEdit(c,a[0],x=>{x.preempt=false;}));
ifG.add('no vrrp <N>',(c,a)=>edit(c,n=>{const t=c.s.mode==='svi'?n.svis?.[sviKey(c)]:n.ifaces?.[c.s.port];if(t?.standby)delete t.standby[a[0]];}));
ifG.add('vrrp <N> description <LINE>',(c,a)=>sbEdit(c,a[0],x=>{Object.assign(x,{proto:'vrrp',desc:a[1]});})).add('vrrp <N> timers advertise <N>',(c,a)=>{const v=Number(a[1]);if(!(v>=1&&v<=255))return ok(caretFor(c,c.raw.lastIndexOf(a[1])));return sbEdit(c,a[0],x=>{Object.assign(x,{proto:'vrrp',adv:v});});});
ifG.add('hsrp <N>',(c,a)=>{if(c.f!=='nxos')return ok(caretFor(c,0));const e=needFeature(c,'hsrp',0);if(e)return ok(e);if(c.s.mode!=='svi'&&c.s.mode!=='if')return ok('% HSRP is supported on SVIs and routed ports');const r=sbEdit(c,a[0],()=>{});return {...r,session:{...c.s,mode:'hsrp',hsrp:`${a[0]}|${c.s.mode}`}};});
const hsrpParent=(c:Ctx):Ctx=>{const [g2,prev]=(c.s.hsrp??'0|svi').split('|');void g2;return {...c,s:{...c.s,mode:prev as CliMode}};};
const hsrpGrp=(c:Ctx)=>(c.s.hsrp??'0|svi').split('|')[0];
hsrpG.add('ip <A.B.C.D>',(c,a)=>({...sbEdit(hsrpParent(c),hsrpGrp(c),x=>{x.ip=a[0];}),session:c.s}));
hsrpG.add('priority <N>',(c,a)=>({...sbEdit(hsrpParent(c),hsrpGrp(c),x=>{x.priority=Number(a[0]);}),session:c.s}));
hsrpG.add('preempt',c=>({...sbEdit(hsrpParent(c),hsrpGrp(c),x=>{x.preempt=true;}),session:c.s})).add('no preempt',c=>({...sbEdit(hsrpParent(c),hsrpGrp(c),x=>{x.preempt=false;}),session:c.s}));
hsrpG.add('authentication <LINE>',(c,a)=>({...sbEdit(hsrpParent(c),hsrpGrp(c),x=>{Object.assign(x,{auth:a[0].replace(/^(text|md5 key-string) /,'')});}),session:c.s})).add('timers <N> <N>',(c,a)=>{const h=Number(a[0]),hd=Number(a[1]);if(!(hd>h))return ok('% Hold time must be greater than hello time');return {...sbEdit(hsrpParent(c),hsrpGrp(c),x=>{Object.assign(x,{hello:h,hold:hd});}),session:c.s};}).add('name <WORD>',(c,a)=>({...sbEdit(hsrpParent(c),hsrpGrp(c),x=>{Object.assign(x,{name:a[0]});}),session:c.s}));
/* NX-OS VRRP (`feature vrrp`, interface `vrrp N` sub-mode: address / priority / preempt / shutdown) onto the same standby model, proto 'vrrp' */
ifG.add('vrrp <N>',(c,a)=>{if(c.f!=='nxos')return ok('% Incomplete command.');const e=needFeature(c,'vrrp',0);if(e)return ok(e);if(c.s.mode!=='svi'&&c.s.mode!=='if')return ok('% VRRP is supported on SVIs and routed ports');const r=sbEdit(c,a[0],x=>{x.proto='vrrp';});return {...r,session:{...c.s,mode:'hsrp',hsrp:`${a[0]}|${c.s.mode}`}};})
 .add('no vrrp <N>',(c,a)=>edit(c,n=>{const t=c.s.mode==='svi'?n.svis?.[sviKey(c)]:n.ifaces?.[c.s.port];if(t?.standby)delete t.standby[a[0]];}));
hsrpG.add('address <A.B.C.D>',(c,a)=>({...sbEdit(hsrpParent(c),hsrpGrp(c),x=>{x.ip=a[0];}),session:c.s})).add('shutdown',c=>({...sbEdit(hsrpParent(c),hsrpGrp(c),x=>{Object.assign(x,{shutdown:true});}),session:c.s})).add('no shutdown',c=>({...sbEdit(hsrpParent(c),hsrpGrp(c),x=>{delete (x as {shutdown?:boolean}).shutdown;}),session:c.s}));
hsrpG.add('exit',c=>({session:{...c.s,mode:hsrpParent(c).s.mode,hsrp:undefined},output:''})).add('end',c=>cfgI(c));

// ------------------------------------------------------------------ Arista EOS: MLAG, VARP, EVPN-VXLAN
type EosX={mlag?:{domain?:string;localIf?:string;peerAddr?:string;peerLink?:string;reloadDelay?:number;reloadDelayNonMlag?:number;shutdown?:boolean;heartbeat?:string;hbVrf?:string;dpd?:number};mlagIds?:Record<string,number>;varpMac?:string;
 vxlan?:{src?:string;udp?:number;vlanVni:Record<string,number>;vrfVni:Record<string,number>;flood?:string[];desc?:string};evpn?:{peers:string[];macvrf:Record<string,{rd?:string;rt?:string[];learned?:boolean}>}};
const eosOf=(d:Device):EosX=>((extOf(d) as NetExt&{eos?:EosX}).eos??{});
const eosEdit=(c:Ctx,fn:(x:EosX,n:NetExt)=>string|void)=>edit(c,n=>{const nn=n as NetExt&{eos?:EosX};nn.eos??={};return fn(nn.eos,n);});
const eosOnly=(c:Ctx)=>c.f!=='eos'?ok(caretFor(c,0)):undefined;
confG.add('mlag configuration',c=>eosOnly(c)??{session:{...goto(c,'mlag').session!}}).add('mlag',c=>eosOnly(c)??{session:{...goto(c,'mlag').session!}}).add('no mlag configuration',c=>eosOnly(c)??eosEdit(c,x=>{delete x.mlag;}));
mlagG.add('domain-id <WORD>',(c,a)=>eosEdit(c,x=>{(x.mlag??={}).domain=a[0];})).add('local-interface <WORD>',(c,a)=>eosEdit(c,x=>{(x.mlag??={}).localIf=a[0].replace(/^vlan/i,'Vlan');}))
 .add('peer-address <A.B.C.D>',(c,a)=>eosEdit(c,x=>{(x.mlag??={}).peerAddr=a[0];})).add('peer-link <WORD>',(c,a)=>eosEdit(c,x=>{(x.mlag??={}).peerLink=a[0].replace(/^(port-channel|po)/i,'Port-Channel');}))
 .add('peer-link port-channel <N>',(c,a)=>eosEdit(c,x=>{(x.mlag??={}).peerLink='Port-Channel'+a[0];})).add('local-interface vlan <N>',(c,a)=>eosEdit(c,x=>{(x.mlag??={}).localIf='Vlan'+a[0];}))
 .add('reload-delay mlag <N>',(c,a)=>eosEdit(c,x=>{(x.mlag??={}).reloadDelay=Number(a[0]);})).add('reload-delay non-mlag <N>',(c,a)=>eosEdit(c,x=>{(x.mlag??={}).reloadDelayNonMlag=Number(a[0]);})).add('shutdown',c=>eosEdit(c,x=>{(x.mlag??={}).shutdown=true;})).add('no shutdown',c=>eosEdit(c,x=>{(x.mlag??={}).shutdown=false;}))
 .add('exit',c=>goto(c,'config')).add('end',c=>cfgI(c));
ifG.add('lacp rate fast',c=>edit(c,n=>{for(const p of targets(c))(ifc(n,p) as {lacpRate?:string}).lacpRate='fast';})).add('lacp rate normal',c=>edit(c,n=>{for(const p of targets(c))delete (ifc(n,p) as {lacpRate?:string}).lacpRate;})).add('no lacp rate',c=>edit(c,n=>{for(const p of targets(c))delete (ifc(n,p) as {lacpRate?:string}).lacpRate;}));
ifG.add('port-channel min-links <N>',(c,a)=>{if(c.s.mode!=='po')return ok(caretFor(c,0)+'\n% Tip: min-links is set on the port-channel interface (interface port-channel N).');const v=Number(a[0]);const lim=c.f==='nxos'?32:c.f==='eos'?64:8;if(!(v>=1&&v<=lim))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return edit(c,n=>{n.portChannels??={};((n.portChannels[c.s.port]??={}) as {minLinks?:number}).minLinks=v;});})
 .add('no port-channel min-links',c=>edit(c,n=>{const x=n.portChannels?.[c.s.port] as {minLinks?:number}|undefined;if(x)delete x.minLinks;}));
ifG.add('lacp max-bundle <N>',(c,a)=>{if(c.s.mode!=='po')return ok(caretFor(c,0)+'\n% Tip: max-bundle is set on the port-channel interface (interface port-channel N).');const v=Number(a[0]);if(!(v>=1&&v<=16))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return edit(c,n=>{n.portChannels??={};((n.portChannels[c.s.port]??={}) as {maxBundle?:number}).maxBundle=v;});})
 .add('no lacp max-bundle',c=>edit(c,n=>{const x=n.portChannels?.[c.s.port] as {maxBundle?:number}|undefined;if(x)delete x.maxBundle;}));
ifG.add('lacp min-links <N>',(c,a)=>{if(c.f!=='nxos'||c.s.mode!=='po')return ok(caretFor(c,0));const v=Number(a[0]);return edit(c,n=>{n.portChannels??={};((n.portChannels[c.s.port]??={}) as {minLinks?:number}).minLinks=v;});});
mlagG.add('peer-address heartbeat <A.B.C.D>',(c,a)=>eosEdit(c,x=>{(x.mlag??={}).heartbeat=a[0];})).add('peer-address heartbeat <A.B.C.D> vrf <WORD>',(c,a)=>eosEdit(c,x=>{(x.mlag??={}).heartbeat=a[0];(x.mlag as {hbVrf?:string}).hbVrf=a[1];})).add('no peer-address heartbeat',c=>eosEdit(c,x=>{if(x.mlag)delete x.mlag.heartbeat;}))
 .add('dual-primary detection delay <N> action errdisable all-interfaces',(c,a)=>eosEdit(c,x=>{(x.mlag as {dpd?:number}).dpd=Number(a[0]);}));
ifG.add('mlag <N>',(c,a)=>{if(c.f!=='eos')return ok(caretFor(c,0));if(c.s.mode!=='po')return ok('% mlag is configured on Port-Channel interfaces');return eosEdit(c,x=>{(x.mlagIds??={})[c.s.port]=Number(a[0]);});})
 .add('no mlag',c=>eosEdit(c,x=>{if(x.mlagIds)delete x.mlagIds[c.s.port];}));
// VARP: every MLAG peer answers for the shared virtual gateway (modelled on the shared FHRP group 'varp')
ifG.add('ip virtual-router address <A.B.C.D>',(c,a)=>{if(c.f!=='eos')return ok(caretFor(c,0));if(c.s.mode!=='svi')return ok('% ip virtual-router is configured on VLAN interfaces');const r=sbEdit(c,'varp',x=>{x.ip=a[0];(x as {proto?:string}).proto='varp';});return eosOf(c.d).varpMac?r:{...r,output:(r.output?r.output+'\n':'')+'! Warning: virtual-router mac-address is not configured (ip virtual-router mac-address 00:1c:73:00:00:99)'};})
 .add('no ip virtual-router address <A.B.C.D>',c=>edit(c,n=>{const t=n.svis?.[sviKey(c)];if(t?.standby)delete t.standby.varp;}));
confG.add('ip virtual-router mac-address <WORD>',(c,a)=>eosOnly(c)??eosEdit(c,x=>{x.varpMac=a[0];}));
// VXLAN
const vx=(c:Ctx)=>eosOnly(c)??{...eosEdit(c,x=>{x.vxlan??={vlanVni:{},vrfVni:{}};}),session:{...goto(c,'vxlan').session!}};
confG.add('interface vxlan1',vx).add('interface vxlan 1',vx).add('interface vx1',vx).add('no interface vxlan1',c=>eosEdit(c,x=>{delete x.vxlan;}));
/* EOS: interface Vxlan1 is admin up by default; `shutdown` takes the VTEP down */
vxlanG.add('shutdown',c=>eosEdit(c,x=>{(x.vxlan as {shutdown?:boolean}).shutdown=true;})).add('no shutdown',c=>eosEdit(c,x=>{delete (x.vxlan as {shutdown?:boolean}).shutdown;}));
vxlanG.add('vxlan source-interface <WORD>',(c,a)=>eosEdit(c,x=>{x.vxlan!.src=a[0].replace(/^lo(opback)?/i,'Loopback');})).add('vxlan udp-port <N>',(c,a)=>eosEdit(c,x=>{x.vxlan!.udp=Number(a[0]);}))
 .add('vxlan vlan <N> vni <N>',(c,a)=>{const v=Number(a[0]),vni=Number(a[1]);if(!(vni>=1&&vni<=16777215))return ok('% Invalid VNI (1-16777215)');return eosEdit(c,x=>{const dup=Object.entries(x.vxlan!.vlanVni).find(([k,n2])=>n2===vni&&k!==String(v));if(dup)return `% VNI ${vni} is already mapped to VLAN ${dup[0]}`;x.vxlan!.vlanVni[String(v)]=vni;});})
 .add('no vxlan vlan <N> vni <N>',(c,a)=>eosEdit(c,x=>{delete x.vxlan!.vlanVni[a[0]];})).add('vxlan vrf <WORD> vni <N>',(c,a)=>eosEdit(c,x=>{x.vxlan!.vrfVni[a[0]]=Number(a[1]);}))
 .add('vxlan flood vtep <LINE>',(c,a)=>eosEdit(c,x=>{x.vxlan!.flood=a[0].split(/\s+/).filter(isIp);})).add('description <LINE>',(c,a)=>eosEdit(c,x=>{x.vxlan!.desc=a[0];}))
 .add('vxlan learn-restrict any',c=>eosEdit(c,x=>{(x.vxlan as {learnRestrict?:boolean}).learnRestrict=true;})).add('exit',c=>goto(c,'config')).add('end',c=>cfgI(c));
// BGP EVPN
bgpG.add('address-family evpn',c=>c.f!=='eos'?ok(caretFor(c,c.raw.indexOf('evpn'))):{session:{...c.s,af:'evpn'},output:''}).add('address-family ipv4 unicast',c=>({session:{...c.s,af:'ipv4'},output:''})).add('address-family ipv4',c=>({session:{...c.s,af:'ipv4'},output:''}))
 .add('address-family l2vpn evpn',c=>({session:{...c.s,af:'evpn'},output:''}));
bgpG.add('neighbor <A.B.C.D> activate',(c,a)=>c.s.af==='evpn'?eosEdit(c,x=>{x.evpn??={peers:[],macvrf:{}};if(!x.evpn.peers.includes(a[0]))x.evpn.peers.push(a[0]);}):ok());
bgpG.add('neighbor <A.B.C.D> send-community both',()=>ok()).add('neighbor <A.B.C.D> send-community extended',()=>ok());
bgpG.add('no neighbor <A.B.C.D> activate',(c,a)=>eosEdit(c,x=>{if(x.evpn)x.evpn.peers=x.evpn.peers.filter(p=>p!==a[0]);}));
bgpG.add('vlan <N>',(c,a)=>c.f!=='eos'?ok(caretFor(c,0)):{...eosEdit(c,x=>{x.evpn??={peers:[],macvrf:{}};x.evpn.macvrf[a[0]]??={};}),session:{...c.s,mode:'macvrf',macvrf:a[0]}});
const mv=(c:Ctx,fn:(m:{rd?:string;rt?:string[];learned?:boolean})=>void)=>eosEdit(c,x=>{x.evpn??={peers:[],macvrf:{}};fn(x.evpn.macvrf[c.s.macvrf!]??={});});
macvrfG.add('rd <WORD>',(c,a)=>mv(c,m=>{m.rd=a[0];})).add('route-target both <WORD>',(c,a)=>mv(c,m=>{m.rt=[...new Set([...(m.rt??[]),a[0]])];})).add('route-target import <WORD>',(c,a)=>mv(c,m=>{m.rt=[...new Set([...(m.rt??[]),a[0]])];}))
 .add('route-target export <WORD>',(c,a)=>mv(c,m=>{m.rt=[...new Set([...(m.rt??[]),a[0]])];})).add('redistribute learned',c=>mv(c,m=>{m.learned=true;})).add('exit',c=>({session:{...c.s,mode:'bgp',macvrf:undefined},output:''})).add('end',c=>cfgI(c));
/** Running-config lines for Port-Channels, MLAG, VARP MAC, Vxlan1 and BGP EVPN (inserted in IOS/EOS order). */
function eosInject(d:Device,L:string[]){const f=flavorOf(d),x=eosOf(d),n=extOf(d);
 const at2=(re:RegExp)=>{const i=L.findIndex(l=>re.test(l));return i<0?L.length:i;};
 const pcs=Object.entries(n.portChannels??{});if(pcs.length){const blk:string[]=[];for(const [id,pc] of pcs.sort((a,b)=>+a[0]-+b[0])){const mem=ports(d).filter(p=>xOf(d,p).channelGroup?.id===+id);const pf=mem[0]?d.portProfiles?.[mem[0]]:undefined;
  blk.push(`interface ${f==='eos'?'Port-Channel':f==='nxos'?'port-channel':'Port-channel'}${id}`);if(pc.description)blk.push(` description ${pc.description}`);if(pf?.mode==='trunk')blk.push(' switchport mode trunk',...(pf.allowed.length&&pf.allowed.length<4094?[` switchport trunk allowed vlan ${pf.allowed.join(',')}`]:[]));else if(pf?.mode==='access'&&pf.vlan!==1)blk.push(` switchport access vlan ${pf.vlan}`);
  if(x.mlagIds?.[id]!==undefined)blk.push(`   mlag ${x.mlagIds[id]}`.replace(/^ {3}/,' '));{const ml=(pc as {minLinks?:number}).minLinks;if(ml)blk.push(f==='nxos'?` lacp min-links ${ml}`:` port-channel min-links ${ml}`);}{const mb=(pc as {maxBundle?:number}).maxBundle;if(mb)blk.push(` lacp max-bundle ${mb}`);}if(pc.shutdown)blk.push(' shutdown');blk.push('!');}
  L.splice(at2(/^interface (Ethernet|GigabitEthernet|TenGigabitEthernet|HundredGigE|FortyGigabitEthernet|Twe|Te|Gi|Et|ethernet)/i),0,...blk);}
 if(f!=='eos')return;
 const sv=at2(/^interface (Vlan|vlan)\d/);const after:string[]=[];
 if(x.vxlan){after.push('interface Vxlan1');if(x.vxlan.desc)after.push(`   description ${x.vxlan.desc}`);if((x.vxlan as {shutdown?:boolean}).shutdown)after.push('   shutdown');if(x.vxlan.src)after.push(`   vxlan source-interface ${x.vxlan.src}`);if(x.vxlan.udp)after.push(`   vxlan udp-port ${x.vxlan.udp}`);
  for(const [v,vni] of Object.entries(x.vxlan.vlanVni).sort((a,b)=>+a[0]-+b[0]))after.push(`   vxlan vlan ${v} vni ${vni}`);for(const [vr,vni] of Object.entries(x.vxlan.vrfVni))after.push(`   vxlan vrf ${vr} vni ${vni}`);if(x.vxlan.flood?.length)after.push(`   vxlan flood vtep ${x.vxlan.flood.join(' ')}`);if((x.vxlan as {learnRestrict?:boolean}).learnRestrict)after.push('   vxlan learn-restrict any');after.push('!');}
 // Vxlan1 sorts after Vlan interfaces in EOS; put it before the first non-interface global after the SVIs
 const lastIf=(()=>{let k=-1;L.forEach((l,i)=>{if(/^interface /.test(l))k=i;});if(k<0)return sv;let j=k;while(j<L.length&&L[j]!=='!')j++;return j+1;})();
 const glob:string[]=[];if(x.varpMac)glob.push(`ip virtual-router mac-address ${x.varpMac}`,'!');
 if(x.mlag){glob.push('mlag configuration');if(x.mlag.domain)glob.push(`   domain-id ${x.mlag.domain}`);if(x.mlag.localIf)glob.push(`   local-interface ${x.mlag.localIf}`);if(x.mlag.peerAddr)glob.push(`   peer-address ${x.mlag.peerAddr}`);if(x.mlag.peerLink)glob.push(`   peer-link ${x.mlag.peerLink}`);if(x.mlag.heartbeat)glob.push(`   peer-address heartbeat ${x.mlag.heartbeat}${x.mlag.hbVrf?` vrf ${x.mlag.hbVrf}`:''}`);if(x.mlag.dpd)glob.push(`   dual-primary detection delay ${x.mlag.dpd} action errdisable all-interfaces`);if(x.mlag.reloadDelay)glob.push(`   reload-delay mlag ${x.mlag.reloadDelay}`);if(x.mlag.reloadDelayNonMlag)glob.push(`   reload-delay non-mlag ${x.mlag.reloadDelayNonMlag}`);if(x.mlag.shutdown)glob.push('   shutdown');glob.push('!');}
 L.splice(lastIf,0,...after,...glob);
 // VARP under the SVI: replace the vrrp rendering of group 'varp'
 for(let i=0;i<L.length;i++){const m=L[i].match(/^ vrrp varp ipv4 (\S+)$/);if(m)L[i]=` ip virtual-router address ${m[1]}`;}
 if(x.evpn){const bi=L.findIndex(l=>/^router bgp /.test(l));if(bi>=0){let j=bi+1;while(j<L.length&&L[j]!=='!')j++;const ins:string[]=[];
  for(const [v,m] of Object.entries(x.evpn.macvrf).sort((a,b)=>+a[0]-+b[0])){ins.push(`   !`,`   vlan ${v}`);if(m.rd)ins.push(`      rd ${m.rd}`);for(const rt of m.rt??[])ins.push(`      route-target both ${rt}`);if(m.learned)ins.push('      redistribute learned');}
  if(x.evpn.peers.length)ins.push('   !','   address-family evpn',...x.evpn.peers.map(p=>`      neighbor ${p} activate`));L.splice(j,0,...ins);}}}
const mlagPeer=(c:Ctx):Device|undefined=>{const m=eosOf(c.d).mlag;if(!m?.peerAddr)return;return c.b.devices.find(o=>o.id!==c.d.id&&eosOf(o).mlag?.domain===m.domain&&(()=>{const li=eosOf(o).mlag?.localIf;const v=li?.match(/^Vlan(\d+)$/)?.[1];return v?extOf(o).svis?.[v]?.ip===m.peerAddr:false;})());};
const poUp=(b:Board,d:Device,id:string|undefined)=>{if(!id)return false;const n2=id.replace(/\D/g,'');return ports(d).some(p=>xOf(d,p).channelGroup?.id===+n2&&linkUp(b,d,p));};
execG.add('show mlag',c=>{if(c.f!=='eos')return ok(caretFor(c,5));const m=eosOf(c.d).mlag;if(!m)return ok('MLAG Configuration:\ndomain-id                          :\nlocal-interface                    :\npeer-address                       :      0.0.0.0\npeer-link                          :\n\nMLAG Status:\nstate                              :           Disabled');
 const peer=mlagPeer(c),pl=poUp(c.b,c.d,m.peerLink),li=m.localIf?.match(/^Vlan(\d+)$/)?.[1],liIp=li?extOf(c.d).svis?.[li]?.ip:undefined;const act=!m.shutdown&&!!peer&&pl&&!!liIp;
 const ids=Object.entries(eosOf(c.d).mlagIds??{});const full=ids.filter(([po,id])=>poUp(c.b,c.d,po)&&peer&&Object.entries(eosOf(peer).mlagIds??{}).some(([pp,pid])=>pid===id&&poUp(c.b,peer,pp))).length;
 /* up on one of the two peers only: the same rule `show mlag interfaces` uses (v80: these were counted as Inactive) */
 const part=ids.filter(([po,id])=>poUp(c.b,c.d,po)||(peer&&Object.entries(eosOf(peer).mlagIds??{}).some(([pp,pid])=>pid===id&&poUp(c.b,peer,pp)))).length-full;
 const r=(k:string,v:string)=>`${k.padEnd(35)}:${v.padStart(16)}`;
 return ok(['MLAG Configuration:',r('domain-id',` ${m.domain??''}`),r('local-interface',` ${m.localIf??''}`),r('peer-address',` ${m.peerAddr??''}`),r('peer-link',` ${m.peerLink??''}`),r('peer-config','consistent'),'','MLAG Status:',r('state',m.shutdown?'Disabled':act?'Active':'Inactive'),r('negotiation status',act?'Connected':'Connecting'),r('peer-link status',pl?'Up':'Down'),r('local-int status',liIp?'Up':'Down'),
  ...(m.heartbeat?[r('heartbeat-interval',' 4000'),r('peer-address heartbeat',` ${m.heartbeat}`)]:[]),
  r('system-id',act?fmtMac(macFor((peer!.id<c.d.id?peer!.id:c.d.id)+'mlag','x')).toLowerCase():'00:00:00:00:00:00'),r('dual-primary detection',m.heartbeat?'Configured':'Disabled'),r('dual-primary interface errdisabled','False'),'','MLAG Ports:',r('Disabled','0'),r('Configured','0'),r('Inactive',String(ids.length-full-part)),r('Active-partial',String(part)),r('Active-full',String(full))].join('\n'));});
execG.add('show mlag detail',c=>{if(c.f!=='eos')return ok(caretFor(c,5));const base=runIos0(c.b,c.d,{...c.s,mode:'exec'},'show mlag',c.rt);const m=eosOf(c.d).mlag,peer=mlagPeer(c),pl=poUp(c.b,c.d,m?.peerLink),li=m?.localIf?.match(/^Vlan(\d+)$/)?.[1],liIp=li?extOf(c.d).svis?.[li]?.ip:undefined,act=Boolean(m&&!m.shutdown&&peer&&pl&&liIp);const st=!m||m.shutdown?'Disabled':act?'Active':'Inactive';return ok(`${base.output}\nMLAG Detailed Status:\nState                           :               ${st}\nReload delay                    :          ${m?.reloadDelay??300} seconds\nNon-MLAG reload delay           :          ${m?.reloadDelayNonMlag??300} seconds\nPorts errdisabled               :                False`);});
// NX-OS vPC (`vpc domain <N>`, `show vpc`, `show vpc brief`, `show isis adjacency`)
type NxVpc={domain:number;keepaliveDst?:string;keepaliveSrc?:string;rolePrio?:number;sysPrio?:number;peerLink?:string;members?:Record<string,number>};
const nxVpc=(d:Device)=>(extOf(d) as {nxVpc?:NxVpc}).nxVpc;
for(const cmd of ['show vpc','show vpc brief','show vpc peer-keepalive','show vpc consistency-parameters global'] as const){
 execG.add(cmd,c=>{
  if(c.f!=='nxos')return ok(caretFor(c,5));
  const vp=nxVpc(c.d);
  if(!vp)return ok('Legend:\n                (*) - local vPC is down, forwarding via vPC peer-link\n\nvPC domain id                     : Not configured');
  if(cmd.endsWith('peer-keepalive'))return ok(`vPC keep-alive status             : peer is alive\n--Destination IP                  : ${vp.keepaliveDst??'0.0.0.0'}\n--Source IP                       : ${vp.keepaliveSrc??'0.0.0.0'}`);
  if(cmd.endsWith('global'))return ok('    Legend:\n        Type 1 : vPC will be suspended in case of mismatch\n\nName                        Type  Local Value            Peer Value\n-------------               ----  ---------------------- -----------------------\nSTP Mode                    1     Rapid-PVST             Rapid-PVST\nAllowed VLANs               -     1-3967                 1-3967');
  return ok([`Legend:`,`                (*) - local vPC is down, forwarding via vPC peer-link`,'',`vPC domain id                     : ${vp.domain}`,`Peer status                       : peer adjacency formed ok`,`vPC keep-alive status             : ${vp.keepaliveDst?'peer is alive':'Suspended (Destination IP not reachable)'}`,`Configuration consistency status  : success`,`vPC role                          : ${(vp.rolePrio??100)<=100?'primary':'secondary'}`,`Number of vPCs configured         : ${Object.keys(vp.members??{}).length}`,`Peer-link status`,`id    Port   Status Active vlans`,`--    ----   ------ -------------------------------------------------`,`1     ${(vp.peerLink??'Po1').padEnd(6)} up     1-3967`].join('\n'));
 });
}
execG.add('show isis adjacency',c=>{if(c.f!=='nxos')return ok(caretFor(c,10));const nb=c.rt?.isisNeighbors?.(c.b,c.d.id)??[];return ok(['IS-IS process: CORE VRF: default','IS-IS adjacency database:','Legend: ! - No AF level connectivity','System ID       SNPA            Level  State  Hold Time  Interface',...nb.map(x=>`${x.systemId.padEnd(16)}${x.snpa.padEnd(16)}${x.level.padEnd(7)}${x.state.padEnd(7)}00:00:${String(x.holdTime).padStart(2,'0')}   ${cliName(c.d,resolveIf(c.d,x.iface)??x.iface)}`)].join('\n'));});
confG.add('vpc domain <N>',(c,a)=>{if(c.f!=='nxos')return ok(caretFor(c,0));const e=needFeature(c,'vpc');if(e)return ok(e);const dom=Number(a[0]);const r=edit(c,n=>{const vx=((n as {nxVpc?:NxVpc}).nxVpc??={domain:dom});vx.domain=dom;});return {...r,session:{...c.s,mode:'x',cobj:`vpc:${dom}`}};});
xG.add('peer-keepalive destination <A.B.C.D> source <A.B.C.D>',(c,a)=>!String(c.s.cobj??'').startsWith('vpc:')?ok(caretFor(c,0)):edit(c,n=>{const vx=((n as {nxVpc?:NxVpc}).nxVpc??={domain:1});vx.keepaliveDst=a[0];vx.keepaliveSrc=a[1];}))
 .add('peer-keepalive destination <A.B.C.D> source <A.B.C.D> vrf <WORD>',(c,a)=>!String(c.s.cobj??'').startsWith('vpc:')?ok(caretFor(c,0)):edit(c,n=>{const vx=((n as {nxVpc?:NxVpc}).nxVpc??={domain:1});vx.keepaliveDst=a[0];vx.keepaliveSrc=a[1];}))
 .add('role priority <N>',(c,a)=>!String(c.s.cobj??'').startsWith('vpc:')?ok(caretFor(c,0)):edit(c,n=>{(((n as {nxVpc?:NxVpc}).nxVpc??={domain:1})).rolePrio=Number(a[0]);}))
 .add('system-priority <N>',(c,a)=>!String(c.s.cobj??'').startsWith('vpc:')?ok(caretFor(c,0)):edit(c,n=>{(((n as {nxVpc?:NxVpc}).nxVpc??={domain:1})).sysPrio=Number(a[0]);}))
 .add('peer-switch',c=>!String(c.s.cobj??'').startsWith('vpc:')?ok(caretFor(c,0)):ok(''))
 .add('peer-gateway',c=>!String(c.s.cobj??'').startsWith('vpc:')?ok(caretFor(c,0)):ok(''))
 .add('auto-recovery',c=>!String(c.s.cobj??'').startsWith('vpc:')?ok(caretFor(c,0)):ok(''));
ifG.add('vpc peer-link',c=>c.f!=='nxos'?ok(caretFor(c,0)):edit(c,n=>{(((n as {nxVpc?:NxVpc}).nxVpc??={domain:1})).peerLink=c.s.mode==='po'?`Po${c.s.port}`:cliName(c.d,c.s.port);}))
 .add('vpc <N>',(c,a)=>c.f!=='nxos'?ok(caretFor(c,0)):edit(c,n=>{const vx=((n as {nxVpc?:NxVpc}).nxVpc??={domain:1});(vx.members??={})[c.s.mode==='po'?`Po${c.s.port}`:cliName(c.d,c.s.port)]=Number(a[0]);}));
execG.add('show mlag interfaces',c=>{if(c.f!=='eos')return ok(caretFor(c,5));const peer=mlagPeer(c);const ids=Object.entries(eosOf(c.d).mlagIds??{}).sort((a,b)=>a[1]-b[1]);
 return ok(['                                                                 local/remote','   mlag       desc             state       local       remote          status','---------- ---------------- ----------------- ----------- ------------ ------------',
  ...ids.map(([po,id])=>{const rp=peer?Object.entries(eosOf(peer).mlagIds??{}).find(([,pid])=>pid===id)?.[0]:undefined;const lu=poUp(c.b,c.d,po),ru=!!(peer&&rp&&poUp(c.b,peer,rp));return `${String(id).padStart(7)}    ${(extOf(c.d).portChannels?.[po]?.description??'').padEnd(16)} ${(lu&&ru?'active-full':lu||ru?'active-partial':'inactive').padEnd(17)} ${('Po'+po).padStart(11)} ${(rp?'Po'+rp:'').padStart(12)} ${(lu?'up':'down')}/${ru?'up':'down'}`;})].join('\n'));});
execG.add('show ip virtual-router',c=>{if(c.f!=='eos')return ok(caretFor(c,8));const rows=Object.entries(extOf(c.d).svis??{}).flatMap(([v,sv])=>sv.standby?.varp?.ip?[[v,sv.standby.varp.ip,sv.ip&&!sv.shutdown]]:[]);
 return ok(['IP virtual router is configured with MAC address: '+(eosOf(c.d).varpMac??'00:00:00:00:00:00'),'IP virtual router address subnet routes not enabled','','Interface       Vrf           Virtual IP Address       Protocol       State','--------------- ------------- ------------------------ -------------- ------',...rows.map(([v,ip,up])=>`Vl${String(v).padEnd(13)} default       ${String(ip).padEnd(24)} ${(up?'U':'D').padEnd(14)} ${up?'active':'inactive'}`)].join('\n'));});
const vtepIp=(d:Device):string|undefined=>{const src=eosOf(d).vxlan?.src;const k=src?.match(/^Loopback(\d+)$/)?.[1];return k!==undefined?extOf(d).loopbacks?.[k]?.ip:undefined;};
const remoteVteps=(c:Ctx)=>{const me=eosOf(c.d).vxlan;if(!me)return [];const mine=new Set(Object.values(me.vlanVni));const out:{ip:string;vnis:number[];dev:Device;up:boolean}[]=[];
 const myIp=vtepIp(c.d);for(const o of c.b.devices){if(o.id===c.d.id)continue;const ov=eosOf(o).vxlan;const ip=vtepIp(o);if(!ov||!ip||ip===myIp)continue;const shared=Object.values(ov.vlanVni).filter(v=>mine.has(v));if(!shared.length&&!me.flood?.includes(ip))continue;
  const up=c.rt?c.rt.routes(c.b,c.d.id).some(r=>r.code!=='L'&&ip2n(netOf(ip,r.mask))===ip2n(r.prefix)&&r.prefix!=='0.0.0.0'):false;if(!out.some(x=>x.ip===ip))out.push({ip,vnis:shared,dev:o,up});}
 return out;};
execG.add('show vxlan vtep',c=>{if(c.f!=='eos')return ok(caretFor(c,5));const v=remoteVteps(c).filter(x=>x.up);return ok(['Remote VTEPS for Vxlan1:','','VTEP              Tunnel Type(s)','----------------- --------------',...v.map(x=>`${x.ip.padEnd(17)} flood${eosOf(c.d).evpn?', unicast':''}`),'',`Total number of remote VTEPS:  ${v.length}`].join('\n'));});
execG.add('show vxlan vni',c=>{if(c.f!=='eos')return ok(caretFor(c,5));const x=eosOf(c.d).vxlan;return ok(['VNI to VLAN Mapping for Vxlan1','VNI          VLAN       Source       Interface       802.1Q Tag','------------ ---------- ------------ --------------- ----------',...Object.entries(x?.vlanVni??{}).sort((a,b)=>+a[0]-+b[0]).flatMap(([v,vni])=>ports(c.d).filter(p=>{const pf=c.d.portProfiles?.[p];return pf&&(pf.mode==='access'?pf.vlan===+v:pf.allowed.includes(+v))&&linkUp(c.b,c.d,p);}).slice(0,4).map(p=>`${String(vni).padEnd(12)} ${v.padEnd(10)} static       ${cliName(c.d,p).padEnd(15)} ${c.d.portProfiles?.[p]?.mode==='access'?'untagged':v}`).concat([`${String(vni).padEnd(12)} ${v.padEnd(10)} static       Vxlan1          ${vni}`])),'',...Object.entries(x?.vrfVni??{}).length?['VNI to dynamic VLAN Mapping for Vxlan1',...Object.entries(x!.vrfVni).map(([vr,vni])=>`${String(vni).padEnd(12)} 4097       ${vr}`)]:[]].join('\n'));});
execG.add('show vxlan address-table',c=>{if(c.f!=='eos')return ok(caretFor(c,5));return ok(['          Vxlan Mac Address Table','----------------------------------------------------------------------','','VLAN  Mac Address     Type      Prt  VTEP             Moves   Last Move','----  -----------     ----      ---  ----             -----   ---------','Total Remote Mac Addresses for this criterion: 0'].join('\n'));});
const vxIntf=(c:Ctx)=>{const x=eosOf(c.d).vxlan;if(!x)return ok('% Interface does not exist');const ip=vtepIp(c.d);return ok([`Vxlan1 is ${ip?'up':'down'}, line protocol is ${ip?'up (connected)':'down (notconnect)'}`,'  Hardware is Vxlan',...(x.desc?[`  Description: ${x.desc}`]:[]),`  Source interface is ${x.src??'(none)'} and is ${ip?`active with ${ip}`:'inactive'}`,'  Listening on UDP port '+(x.udp??4789),`  Replication/Flood Mode is headend with Flood List Source: ${eosOf(c.d).evpn?'EVPN':'CLI'}`,`  Remote MAC learning via ${eosOf(c.d).evpn?'EVPN':'Datapath'}`,`  VNI mapping to VLANs`,`  Static VLAN to VNI mapping is ${Object.entries(x.vlanVni).map(([v,n2])=>`[${v}, ${n2}]`).join(' ')}`,...(Object.keys(x.vrfVni).length?[`  Static VRF to VNI mapping is ${Object.entries(x.vrfVni).map(([v,n2])=>`[${v}, ${n2}]`).join(' ')}`]:[]),`  Headend replication flood vtep list is:`,...Object.keys(x.vlanVni).map(v=>`    ${v.padEnd(4)} ${remoteVteps(c).filter(r=>r.up).map(r=>r.ip).join(' ')}`)].join('\n'));};
execG.add('show interfaces vxlan1',vxIntf).add('show interfaces vxlan 1',vxIntf).add('show interfaces vx1',vxIntf);
execG.add('show interface vxlan1',vxIntf).add('show interface vxlan 1',vxIntf).add('show interface vx1',vxIntf);
execG.add('show mlag config-sanity',c=>{if(c.f!=='eos')return ok(caretFor(c,5));const m=eosOf(c.d).mlag;if(!m)return ok('% MLAG is not configured');const peer=mlagPeer(c);
 if(!peer)return ok(['% MLAG peer is not reachable: config-sanity needs an active MLAG peer',`  (peer-address ${m.peerAddr??'-'} on ${m.localIf??'-'}, peer-link ${m.peerLink??'-'})`].join('\n'));
 const glob:string[][]=[];const per:string[][]=[];const P2=eosOf(peer);const nv=(d:Device)=>Object.keys(extOf(d).vlans??{}).sort((a,b)=>+a-+b).join(',');
 if(nv(c.d)!==nv(peer))glob.push(['bridging','vlan','configured',nv(c.d)||'-',nv(peer)||'-']);
 if((eosOf(c.d).varpMac??'')!==(P2.varpMac??''))glob.push(['ip virtual-router','mac-address','',eosOf(c.d).varpMac??'-',P2.varpMac??'-']);
 if(JSON.stringify(eosOf(c.d).vxlan?.vlanVni??{})!==JSON.stringify(P2.vxlan?.vlanVni??{}))glob.push(['vxlan','vlan-vni map','Vxlan1',Object.entries(eosOf(c.d).vxlan?.vlanVni??{}).map(([v,n2])=>`${v}:${n2}`).join(' ')||'-',Object.entries(P2.vxlan?.vlanVni??{}).map(([v,n2])=>`${v}:${n2}`).join(' ')||'-']);
 if((extOf(c.d).stp?.mode??'mstp')!==(extOf(peer).stp?.mode??'mstp'))glob.push(['spanning-tree','mode','',String(extOf(c.d).stp?.mode??'mstp'),String(extOf(peer).stp?.mode??'mstp')]);
 const prof=(d:Device,po:string)=>{const mem=ports(d).find(p=>xOf(d,p).channelGroup?.id===+po);const pf=mem?d.portProfiles?.[mem]:undefined;return pf?pf.mode==='access'?`access ${pf.vlan}`:`trunk ${pf.allowed.length>=4094?'all':pf.allowed.join(',')}`:'-';};
 for(const [po,id] of Object.entries(eosOf(c.d).mlagIds??{})){const rp=Object.entries(P2.mlagIds??{}).find(([,pid])=>pid===id)?.[0];if(!rp){per.push(['interface','mlag',`Port-Channel${po}`,String(id),'not configured']);continue;}const a1=prof(c.d,po),a2=prof(peer,rp);if(a1!==a2)per.push(['interface','switchport',`Port-Channel${po}`,a1,a2]);}
 const tbl=(rows:string[][])=>['Feature                Attribute        Parameter            Local value      Peer value','---------------------- ---------------- -------------------- ---------------- ----------------',...rows.map(r=>`${r[0].padEnd(22)} ${r[1].padEnd(16)} ${r[2].padEnd(20)} ${r[3].slice(0,16).padEnd(16)} ${r[4].slice(0,16)}`)].join('\n');
 return ok([glob.length?`Global configuration inconsistencies:\n${tbl(glob)}`:'No global configuration inconsistencies found.','',per.length?`Interface configuration inconsistencies:\n${tbl(per)}`:'No per interface configuration inconsistencies found.'].join('\n'));});
execG.add('show bgp evpn summary',c=>{if(c.f!=='eos')return ok(caretFor(c,5));const bg=extOf(c.d).bgp;const ev=eosOf(c.d).evpn;if(!bg||!ev)return ok('% BGP EVPN is not configured');const rows=bgpRows(c).filter(r=>ev.peers.includes(r.peer));const rv=remoteVteps(c);
 return ok(['BGP summary information for VRF default',`Router identifier ${bg.routerId??'0.0.0.0'}, local AS number ${bg.asn}`,'Neighbor Status Codes: m - Under maintenance','  Neighbor         V AS           MsgRcvd   MsgSent  InQ OutQ  Up/Down State   PfxRcd PfxAcc',
  ...rows.map(r=>{const est=r.state==='Established';const pfx=est?rv.reduce((a,x)=>a+x.vnis.length,0)+rv.length:0;return `  ${r.peer.padEnd(16)} 4 ${String(r.remoteAs).padEnd(12)} ${String(est?60+(r.upDownS??0)%900:0).padStart(7)} ${String(est?62+(r.upDownS??0)%900:0).padStart(9)} ${'0'.padStart(4)} ${'0'.padStart(4)} ${upT(r.upDownS).padStart(8)} ${(est?'Estab':r.state).padEnd(7)} ${String(pfx).padStart(6)} ${String(pfx).padStart(6)}`;})].join('\n'));});
execG.add('show bgp evpn route-type imet',c=>{if(c.f!=='eos')return ok(caretFor(c,5));const bg=extOf(c.d).bgp;if(!bg)return ok('% BGP is not configured');const me=vtepIp(c.d);const mine=Object.entries(eosOf(c.d).vxlan?.vlanVni??{});
 return ok([`BGP routing table information for VRF default`,`Router identifier ${bg.routerId??'0.0.0.0'}, local AS number ${bg.asn}`,'Route status codes: * - valid, > - active, S - Stale, E - ECMP head, e - ECMP','          Network                Next Hop              Metric  LocPref Weight  Path',
  ...mine.map(([,vni])=>` * >      RD: ${bg.routerId??me}:${vni} imet ${me}\n                                 -                     -       -       0       i`),...remoteVteps(c).filter(r=>r.up).flatMap(r=>r.vnis.map(vni=>` * >      RD: ${extOf(r.dev).bgp?.routerId??r.ip}:${vni} imet ${r.ip}\n                                 ${r.ip.padEnd(21)} -       100     0       ${extOf(r.dev).bgp?.asn===bg.asn?'':`${extOf(r.dev).bgp?.asn??''} `/* an iBGP path does not list our own AS */}i`))].join('\n'));});

// ------------------------------------------------------------------ stored settings: lookup, effects, running-config
type SBX=SB&{version?:number;hello?:number;hold?:number;auth?:string;name?:string;desc?:string;adv?:number};
function sbCfg(d:Device,iface:string,group:string|number):SBX|undefined{const n=extOf(d);const v=iface.match(/^vlan\s*(\d+)$/i)?.[1];
 const t=v?n.svis?.[v]:(()=>{const p=resolveIf(d,iface);return p?n.ifaces?.[p]:undefined;})();return (t?.standby as Record<string,SBX>|undefined)?.[String(group)];}
const errSeen=new Map<string,number>();
function errDisabledPorts(c:Ctx):{port:string;cause:string;since:number}[]{
 const ps3=((c.rt as unknown as {portSecurity?:(b:Board,id:string)=>{port:string;errDisabled:boolean}[]})?.portSecurity?.(c.b,c.d.id)??[]).filter(r=>r.errDisabled);const logs=(c.rt?.logs?.(c.b,c.d.id)??[]);
 const out:{port:string;cause:string;since:number}[]=[];
 for(const r of ps3){const p=resolveIf(c.d,r.port)??r.port;out.push({port:p,cause:'psecure-violation',since:0});}
 for(const p of orderedPorts(c.d))if(extOf(c.d).ifaces?.[p]?.bpduguard&&logs.some(t=>t.includes('BPDUGUARD')&&t.includes(longIf(c.d,p)))&&!c.d.disabled.includes(p))out.push({port:p,cause:'bpduguard',since:0});
 const now=Date.now();for(const e of out){const k=c.d.id+'|'+e.port+'|'+e.cause;if(!errSeen.has(k))errSeen.set(k,now);e.since=errSeen.get(k)!;}
 for(const k of [...errSeen.keys()])if(k.startsWith(c.d.id+'|')&&!out.some(e=>k===c.d.id+'|'+e.port+'|'+e.cause))errSeen.delete(k);
 return out;}
/** errdisable recovery: ports err-disabled for an enabled cause longer than the interval are re-enabled (engine clears the state). */
function errRecover(b:Board,d:Device,rt?:NetRuntime):{board:Board;log:string}|undefined{const x=(extOf(d) as NetExt&{errRec?:{causes:string[];interval?:number}}).errRec;if(!x?.causes.length||!rt)return;
 const c={b,d,rt,s:{mode:'exec',port:''},f:flavorOf(d),raw:''} as unknown as Ctx;const due=errDisabledPorts(c).filter(e=>(x.causes.includes(e.cause)||x.causes.includes('all'))&&Date.now()-e.since>=(x.interval??300)*1000);if(!due.length)return;
 let nb=b;const lines:string[]=[];for(const e of due){try{(rt as unknown as {clearErrDisable?:(dev:string,port:string)=>void}).clearErrDisable?.(d.id,e.port);}catch{/* engine may not expose it */}
  const cur=at(nb,d.id)!;const n=cloneNet(cur);const ic=n.ifaces?.[e.port] as {errDisabled?:boolean}|undefined;if(ic?.errDisabled){delete ic.errDisabled;nb=patchDevice(nb,d.id,{net:n});}
  errSeen.delete(d.id+'|'+e.port+'|'+e.cause);lines.push(`%PM-4-ERR_RECOVER: Attempting to recover from ${e.cause} err-disable state on ${longIf(d,e.port)}`);}
 return {board:nb,log:lines.join('\n')};}
/** Device clock: wall time + `clock set` offset + timezone. */
export function deviceNow(d:Device):Date{const n=extOf(d) as NetExt&{clockSkewMs?:number};return new Date(Date.now()+(n.clockSkewMs??0)+(n.clock?.offsetH??0)*3600000);}
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
/** Syslog timestamp per `service timestamps log …` (IOS-XE default: datetime msec), on the device clock; '*' = not NTP-synchronised. */
export function syslogStamp(d:Device,at?:Date):string{const lgx=(extOf(d) as NetExt&{logging?:{ts?:string}}).logging;const ts=lgx?.ts??'datetime msec';if(ts==='none')return '';
 const sync=Boolean(extOf(d).services?.ntp?.servers?.length);const star=sync?'':'*';
 if(ts==='uptime'){const u=uptimeOf(d);return `${star}${u.days?`${u.days}d`:''}${String(u.h).padStart(2,'0')}:${String(u.m).padStart(2,'0')}:${String(Math.floor(Date.now()/1000)%60).padStart(2,'0')}: `;}
 const t=at??deviceNow(d);const ms=/msec/.test(ts)?'.'+String(t.getUTCMilliseconds()).padStart(3,'0'):'';
 return `${star}${MON[t.getUTCMonth()]} ${String(t.getUTCDate()).padStart(2,' ')} ${t.toISOString().slice(11,19)}${ms}${/localtime/.test(ts)?' '+(extOf(d).clock?.timezone??'UTC'):''}: `;}
const SYSLOG_RE=/^\*?(?:\d\d:\d\d:\d\d(?:\.\d{3})?|[A-Z][a-z]{2} [ \d]\d \d\d:\d\d:\d\d(?:\.\d{3})?(?: \w+)?):\s*(%[A-Z0-9_]+-\d-[A-Z0-9_]+:)/;
/** Console output post-processing: `no logging console` hides syslog lines; timestamps follow service timestamps + device clock. */
function consoleLog(d:Device,out:string):string{if(!out||!/%[A-Z0-9_]+-\d-/.test(out)||/^Log Buffer \(/m.test(out))return out; /* a show logging listing keeps the stamps of when each message was logged */const lgx=(extOf(d) as NetExt&{logging?:{console?:boolean}}).logging;
 return out.split('\n').flatMap(l=>{const m=l.match(SYSLOG_RE);const bare=!m&&/^%[A-Z0-9_]+-\d-[A-Z0-9_]+:/.test(l);if(!m&&!bare)return [l];if(lgx?.console===false)return [];return [bare?syslogStamp(d)+l:syslogStamp(d)+l.slice(l.indexOf(m![1]))];}).join('\n');}
/** Running-config lines for settings stored by the commands above, inserted into their IOS sections. */
function xInject(d:Device,L:string[]){const n=extOf(d) as NetExt&{errRec?:{causes:string[];interval?:number};logging?:{buffered?:number;console?:boolean;ts?:string;tsDebug?:string};aclRemarks?:Record<string,{before:number;text:string}[]>};const f=flavorOf(d);
 const blockEnd=(i:number)=>{let j=i+1;while(j<L.length&&L[j]!=='!'&&!/^\S/.test(L[j]))j++;return j;};
 const hdr=(p:string)=>{const want=`interface ${f==='ios'?longIf(d,p):cliName(d,p)}`;return L.indexOf(want);}; /* name computed once, not per config line */
 for(const [p,c] of Object.entries(n.ifaces??{})){const x=c as IfExt&{nonegotiate?:boolean};const i=hdr(p);if(i<0)continue;const add:string[]=[];if(x.nonegotiate)add.push(' switchport nonegotiate');
  for(const [g,sb] of Object.entries((c.standby??{}) as Record<string,SBX>))add.push(...sbExtra(f,g,sb));if(add.length){const j=blockEnd(i);L.splice(j,0,...add);}}
 for(const [v,sv] of Object.entries(n.svis??{})){const i=L.findIndex(l=>l===`interface ${f==='nxos'?'vlan':'Vlan'}${v}`);if(i<0)continue;const add:string[]=[];for(const [g,sb] of Object.entries((sv.standby??{}) as Record<string,SBX>))add.push(...sbExtra(f,g,sb));
  if(f==='nxos'){for(const [g,sb] of Object.entries((sv.standby??{}) as Record<string,SBX>)){const k=L.findIndex((l,ix)=>ix>i&&l===`  hsrp ${g}`);if(k>=0){const nx:string[]=[];if((sb as {preemptDelay?:number}).preemptDelay)nx.push(`    preempt delay minimum ${(sb as {preemptDelay?:number}).preemptDelay}`);if(sb.auth)nx.push(`    authentication text ${sb.auth}`);if(sb.hello)nx.push(`    timers ${sb.hello} ${sb.hold}`);if(sb.name)nx.push(`    name ${sb.name}`);L.splice(k+1,0,...nx);}}continue;}
  if(add.length){const j=blockEnd(i);L.splice(j,0,...add);}}
 const oi=L.findIndex(l=>/^router ospf /.test(l));const o=n.ospf as (typeof n.ospf&{refBw?:number;logAdj?:string})|undefined;if(oi>=0&&o){const add:string[]=[];if(o.refBw)add.push(` auto-cost reference-bandwidth ${o.refBw}`);if(o.logAdj==='detail')add.push(' log-adjacency-changes detail');else if(o.logAdj==='off')add.push(' no log-adjacency-changes');else if(o.logAdj==='on'&&f!=='ios')add.push(' log-adjacency-changes');L.splice(oi+1+(L[oi+1]?.startsWith(' router-id')?1:0),0,...add);}
 for(const p of n.dhcpPools??[]){const dm=(p as {domain?:string}).domain;if(!dm)continue;const i=L.findIndex(l=>l===`ip dhcp pool ${p.name}`);if(i>=0)L.splice(blockEnd(i),0,` domain-name ${dm}`);}
 const bi=L.findIndex(l=>/^router bgp /.test(l));const bg=n.bgp as (BgpCfg&{maxPaths?:number;logNbr?:boolean;noDefIpv4?:boolean;multipathRelax?:boolean;redistribute?:string[]})|undefined;
 if(bi>=0&&bg){const top:string[]=[];if(bg.logNbr===false)top.push(' no bgp log-neighbor-changes');else if(bg.logNbr&&f!=='ios')top.push(' bgp log-neighbor-changes');if(bg.noDefIpv4)top.push(' no bgp default ipv4-unicast');if(bg.multipathRelax)top.push(f==='nxos'?'  bestpath as-path multipath-relax':' bgp bestpath as-path multipath-relax');
  const af:string[]=[];if(bg.maxPaths)(f==='nxos'?af:top).push(f==='nxos'?`    maximum-paths ${bg.maxPaths}`:` maximum-paths ${bg.maxPaths}${f==='eos'?` ecmp ${bg.maxPaths}`:''}`);for(const r of bg.redistribute??[])(f==='nxos'?af:top).push(f==='nxos'?`    redistribute ${r==='connected'?'direct':r==='ospf'?'ospf '+(n.ospf?.pid??1):r} route-map ALLOW-ALL`:` redistribute ${r}${r==='ospf'?' '+(n.ospf?.pid??1):''}`);
  L.splice(bi+1+(L[bi+1]?.startsWith(' bgp router-id')||L[bi+1]?.startsWith('  router-id')?1:0),0,...top);
  if(af.length){let e=bi+1;while(e<L.length&&L[e]!=='!'&&/^ /.test(L[e]))e++;const ai=L.findIndex((l,ix)=>ix>bi&&ix<e&&l==='  address-family ipv4 unicast');if(ai>=0)L.splice(ai+1,0,...af);else L.splice(e,0,'  address-family ipv4 unicast',...af);}
  for(const nb of bg.neighbors as (Record<string,unknown>&{ip:string})[]){const i=L.findIndex(l=>l===` neighbor ${nb.ip} remote-as ${nb.remoteAs}`||l===`  neighbor ${nb.ip}`);if(i<0)continue;const pre=f==='nxos'?'    ':` neighbor ${nb.ip} `;const add:string[]=[];
   const F:[string,(v:unknown)=>string][]=[['description',v=>`description ${v}`],['updateSource',v=>`update-source ${v}`],['ebgpMultihop',v=>`ebgp-multihop ${v}`],['password',v=>`password 7 ${String(v).split('').map(ch=>ch.charCodeAt(0).toString(16)).join('').toUpperCase()}`],['timers',v=>`timers ${(v as {keepalive:number;hold:number}).keepalive} ${(v as {keepalive:number;hold:number}).hold}`],['bfd',()=>f==='ios'?'fall-over bfd':'bfd'],['nextHopSelf',()=>'next-hop-self'],['sendCommunity',()=>'send-community'],['sendCommunityExt',()=>'send-community extended'],['softReconfig',()=>'soft-reconfiguration inbound'],['maxRoutes',v=>`maximum-routes ${v}`],['maxPrefix',v=>`maximum-prefix ${v}`],['peerGroup',v=>`peer group ${v}`],['shutdown',()=>'shutdown']];
   for(const [k,fn] of F)if(nb[k]!==undefined&&nb[k]!==false)add.push(pre+fn(nb[k]));L.splice(i+1,0,...add);}}
 const g:string[]=[];{const ox=n as NetExt&OptX;if(ox.serviceUnsupportedTransceiver&&(f==='ios'||f==='nxos'))g.push('service unsupported-transceiver');for(const [c,on] of Object.entries(ox.errdisableDetect??{}))if(on===false)g.push(`no errdisable detect cause ${c.replace(/[A-Z]/g,ch=>'-'+ch.toLowerCase())}`);if(f==='eos'&&(ox as {unsupportedXcvrKey?:string}).unsupportedXcvrKey)g.push(`service unsupported-transceiver ${(ox as {unsupportedXcvrKey?:string}).unsupportedXcvrKey}`);
  if(f==='ios')for(const [p,bo] of Object.entries((n as BoX).breakout??{})){const k=cliName(d,p).match(/(\d+)$/)?.[1];if(k)g.push(`hw-module breakout ${k}`);void bo;}}
 if(n.errRec){for(const c of n.errRec.causes)g.push(`errdisable recovery cause ${c}`);if(n.errRec.interval)g.push(`errdisable recovery interval ${n.errRec.interval}`);}
 if(f==='ios'){const lgx=n.logging;if(lgx?.buffered)g.push(`logging buffered ${lgx.buffered}`);if(lgx?.console===false)g.push('no logging console');
  const vi=L.findIndex(l=>/^version /.test(l));if(vi>=0){const tsl=[`service timestamps debug ${lgx?.tsDebug??'datetime msec'}`,lgx?.ts==='none'?'no service timestamps log':`service timestamps log ${lgx?.ts??'datetime msec'}`];for(let k=L.length-1;k>=0;k--)if(/^(no )?service timestamps (log|debug)/.test(L[k]))L.splice(k,1);L.splice(vi+1,0,...tsl);}}
 if(g.length){const at2=L.findIndex(l=>/^ip forward-protocol|^ip route |^router |^interface /.test(l));L.splice(at2<0?L.length-1:at2,0,...g,'!');}
 const ss=(n.services?.ssh as {timeout?:number;retries?:number}|undefined);if(ss&&(ss.timeout||ss.retries!==undefined)){const i=L.findIndex(l=>/^ip ssh version/.test(l));const add=[...(ss.timeout?[`ip ssh time-out ${ss.timeout}`]:[]),...(ss.retries!==undefined?[`ip ssh authentication-retries ${ss.retries}`]:[])];L.splice(i<0?L.length-1:i+1,0,...add);}
 for(const [acl,rs] of Object.entries(n.aclRemarks??{})){const numbered=/^\d+$/.test(acl);for(const r of rs){if(numbered){const i=L.findIndex(l=>l.startsWith(`access-list ${acl} `)&&!l.includes(' remark '));L.splice(i<0?L.length-1:i,0,`access-list ${acl} remark ${r.text}`);}
  else{const h=L.findIndex(l=>new RegExp(`^ip access-list (standard|extended) ${acl}$`).test(l));if(h<0)continue;let j=h+1;while(j<L.length&&/^ /.test(L[j])&&!(Number(L[j].trim().split(' ')[0])>=r.before))j++;L.splice(j,0,` remark ${r.text}`);}}}}
function phys2Inject(d:Device,L:string[]){const n=extOf(d) as NetExt&{lagHash?:string};const f=flavorOf(d);
 {const lv=pendOf(d)?.license??(n as {license?:string}).license;if(f==='ios'&&lv&&lv!=='network-essentials'){const i=L.findIndex(l=>/^(interface|vlan |spanning-tree)/.test(l));L.splice(i<0?L.length-1:i,0,`license boot level ${lv}`,'!');}}
 if(n.lagHash){const ln=f==='nxos'?`port-channel load-balance src-dst ${n.lagHash==='src-dst-mac'?'mac':n.lagHash==='src-dst-ip-l4port'?'ip-l4port':'ip'}`:f==='eos'?`port-channel load-balance fields ${n.lagHash.includes('mac')?'mac src-mac dst-mac':`ip src-ip dst-ip${n.lagHash==='src-dst-ip-l4port'?' src-port dst-port':''}`}`:`port-channel load-balance ${n.lagHash==='src-dst-ip-l4port'?'src-dst-mixed-ip-port':n.lagHash}`;const i=L.findIndex(l=>/^interface /.test(l));L.splice(i<0?L.length-1:i,0,ln,'!');}
 const blockEnd=(i:number)=>{let j=i+1;while(j<L.length&&L[j]!=='!'&&/^ /.test(L[j]))j++;return j;};
 const ospfLines=(x:Record<string,unknown>)=>{const p=f==='nxos'?'  ':' ';const o:string[]=[];if(x.ospfNetwork==='point-to-point')o.push(`${p}ip ospf network point-to-point`);if(x.ospfHello!==undefined)o.push(`${p}ip ospf hello-interval ${x.ospfHello}`);if(x.ospfDead!==undefined)o.push(`${p}ip ospf dead-interval ${x.ospfDead}`);const bt=x.bfdTimers as {tx:number;rx:number;mult:number}|undefined;if(bt)o.push(f==='eos'?`   bfd interval ${bt.tx} min-rx ${bt.rx} multiplier ${bt.mult}`:`${p}bfd interval ${bt.tx} min_rx ${bt.rx} multiplier ${bt.mult}`);if(x.bfd===true)o.push(`${p}ip ospf bfd`);if(x.bfd===false)o.push(`${p}ip ospf bfd disable`);return o;};
 for(const [p,c] of Object.entries(n.ifaces??{})){const add=ospfLines(c as unknown as Record<string,unknown>);if(!add.length)continue;const i=L.findIndex(l=>l===`interface ${f==='ios'?longIf(d,p):cliName(d,p)}`);if(i>=0)L.splice(blockEnd(i),0,...add);}
 for(const [v,sv] of Object.entries(n.svis??{})){const add=ospfLines(sv as unknown as Record<string,unknown>);if(!add.length)continue;const i=L.findIndex(l=>l===`interface ${f==='nxos'?'vlan':'Vlan'}${v}`);if(i>=0)L.splice(blockEnd(i),0,...add);}
 const o=n.ospf as (typeof n.ospf&{bfd?:boolean;spf?:number[]})|undefined;if(o){const oi=L.findIndex(l=>/^router ospf /.test(l));if(oi>=0){const add:string[]=[];if(o.bfd)add.push(f==='ios'?' bfd all-interfaces':f==='nxos'?'  bfd':'   bfd default');if(o.spf)add.push(` timers throttle spf ${o.spf.join(' ')}`);L.splice(oi+1,0,...add);}}
 const ml=(n as NetExt&{eos?:{mlag?:{heartbeatInterval?:number}}}).eos?.mlag?.heartbeatInterval;if(ml){const i=L.findIndex(l=>l==='mlag configuration');if(i>=0)L.splice(i+1,0,`   heartbeat-interval ${ml}`);}}
function sbExtra(f:string,g:string,sb:SBX):string[]{if(f==='nxos')return [];const out:string[]=[];const pd=(sb as {preemptDelay?:number}).preemptDelay;
 if(sb.proto==='vrrp'||f==='eos'){if(pd)out.push(` vrrp ${g} preempt delay minimum ${pd}`);if(sb.desc)out.push(` vrrp ${g} description ${sb.desc}`);if(sb.adv)out.push(` vrrp ${g} timers advertise ${sb.adv}`);return out;}
 if(pd)out.push(` standby ${g} preempt delay minimum ${pd}`);
 if(sb.version===2)out.push(` standby version 2`);if(sb.hello)out.push(` standby ${g} timers ${sb.hello} ${sb.hold}`);if(sb.auth)out.push(` standby ${g} authentication ${sb.auth}`);if(sb.name)out.push(` standby ${g} name ${sb.name}`);return out;}
execG.add('clear counters',c=>({session:{...c.s,confirm:'clearctr' as never},output:'Clear "show interface" counters on all interfaces [confirm]'})).add('clear counters <IFX>',(c,a)=>{const p=resolveIf(c.d,a[0]);if(!p)return ok(caretFor(c,c.raw.lastIndexOf(a[0])));PH.clearCounters(c.d,p);return ok(`Clear "show interface" counters on this interface [confirm]\n${syslogStamp(c.d)}%CLEAR-5-COUNTERS: Clear counter on interface ${longIf(c.d,p)} by console`);});

const dtpOf=(d:Device,p:string)=>(extOf(d).ifaces?.[p] as {dtp?:string}|undefined)?.dtp;
const dtpClear=(c:Ctx,r:R):R=>{if(!r.board)return r;const d=at(r.board,c.d.id)!;if(!targets(c).some(p=>dtpOf(d,p)))return r;const n=cloneNet(d);for(const p of targets(c)){const x=n.ifaces?.[p] as {dtp?:string;dtpAccessVlan?:number}|undefined;if(x){delete x.dtp;delete x.dtpAccessVlan;}}return {...r,board:patchDevice(r.board,c.d.id,{net:n})};};
/** DTP: a dynamic port trunks when the neighbour is desirable, or (for desirable) when the neighbour is auto or a negotiating trunk; otherwise it is an access port. Writes the operational profile the engine forwards with. */
// DTP resolution lives in src/net/dtp.ts (the engine resolves it inside topology; the CLI re-exports it)
export {dtpResolve};

// ------------------------------------------------------------------ IOS IPsec: ISAKMP policies/keys, transform sets, IPsec profiles, crypto maps, VTI tunnels
type IosCrypto={isakmp:Record<string,{enc?:string;hash?:string;auth?:string;group?:number;lifetime?:number}>;keys:Record<string,string>;tsets:Record<string,{enc:string;hash:string;mode?:string}>;
 profiles:Record<string,{tset?:string;pfs?:number;lifetime?:number}>;maps:Record<string,Record<string,{peer?:string;tset?:string;acl?:string;pfs?:number}>>;mapIf:Record<string,string>;
 tunnels:Record<string,{ip?:string;mask?:string;src?:string;dst?:string;mode?:string;profile?:string;shutdown?:boolean;desc?:string;mtu?:number;mss?:number;ospfPid?:number;ospfArea?:number}>};
const cryptoOf=(n:NetExt):IosCrypto=>{const x=n as NetExt&{iosCrypto?:IosCrypto};return x.iosCrypto??={isakmp:{},keys:{},tsets:{},profiles:{},maps:{},mapIf:{},tunnels:{}};};
/** Rebuild NetConfig.vpn.ipsec (the engine's tunnel model) from the IOS crypto objects. */
function cryptoDerive(d:Device,n:NetExt){const c=cryptoOf(n);const pol=Object.entries(c.isakmp).sort((a,b)=>+a[0]-+b[0])[0]?.[1];
 const ike={version:1 as const,enc:(pol?.enc??'des').replace(/\s+/g,''),hash:pol?.hash??'sha',dh:pol?.group??1,lifetime:pol?.lifetime??86400};
 const espOf=(ts?:string,pfs?:number,life?:number)=>{const t=ts?c.tsets[ts]:undefined;return {enc:t?.enc??'none',hash:t?.hash??'none',...(pfs?{pfs}:{}),...(life?{lifetime:life}:{}),...(t?.mode?{mode:t.mode as 'tunnel'|'transport'}:{})};};
 const psk=(peer:string)=>c.keys[peer]??c.keys['0.0.0.0']??'';const out:IpsecTunnel[]=[];
 for(const [k,t] of Object.entries(c.tunnels)){
  if(!t.dst)continue;
  const mode=t.mode??'gre'; // IOS Tunnel interfaces default to GRE/IP (`tunnel mode gre ip`)
  if(mode==='ipsec'&&!t.profile)continue;
  const encap:IpsecTunnel['encap']=mode==='ipsec'?'ipsec':t.profile?'gre-ipsec':'gre';
  const pr=t.profile?c.profiles[t.profile]:undefined;
  const src=t.src?(isIp(t.src)?`ip:${t.src}`:/^lo(?:opback)?\d+$/i.test(t.src)?t.src.replace(/^lo(?:opback)?/i,'Loopback'):resolveIf(d,t.src)??`ip:${t.src}`):'';
  out.push({
   name:`Tunnel${k}`,kind:'vti',encap,local:src,peer:t.dst,
   psk:encap==='gre'?'':psk(t.dst),
   ike:encap==='gre'?{version:1,enc:'none',hash:'none',dh:0}:ike,
   esp:encap==='gre'?{enc:'none',hash:'none'}:espOf(pr?.tset,pr?.pfs,pr?.lifetime),
   localNets:[],remoteNets:[],
   ...(t.ip&&t.mask?{tunnelIp:{ip:t.ip,mask:t.mask}}:{}),
   vendor:'ios',
   ...(t.shutdown?{shutdown:true}:{}),
   ...(t.mtu?{mtu:t.mtu}:{}),
   ...(t.mss?{mss:t.mss}:{}),
   ...(t.ospfArea!==undefined?{ospfArea:t.ospfArea}:{}),
  });
 }
 for(const [port,map] of Object.entries(c.mapIf))for(const [seq,e] of Object.entries(c.maps[map]??{}).sort((a,b)=>+a[0]-+b[0])){if(!e.peer)continue;const acl=e.acl?n.acls?.[e.acl]:undefined;
  const sel=(r:AclRule,which:'src'|'dst')=>{const a=r[which];const w=(r as Record<string,unknown>)[which+'Wild'] as string|undefined;if(!a||a==='any')return {prefix:'0.0.0.0',mask:'0.0.0.0'};if(a.startsWith('host '))return {prefix:a.slice(5),mask:'255.255.255.255'};return {prefix:a,mask:w?w.split('.').map(o=>String(255-Number(o))).join('.'):'255.255.255.255'};};
  const rules=(acl?.rules??[]).filter(r=>r.action==='permit');
  out.push({name:`${map}:${seq}`,kind:'policy',local:port,peer:e.peer,psk:psk(e.peer),ike,esp:espOf(e.tset,e.pfs),localNets:rules.map(r=>sel(r,'src')),remoteNets:rules.map(r=>sel(r,'dst')),vendor:'ios'});}
 n.vpn={...(n.vpn??{}),ipsec:out};}
const cedit=(c:Ctx,fn:(x:IosCrypto,n:NetExt)=>string|void)=>edit(c,n=>{const m=fn(cryptoOf(n),n);cryptoDerive(c.d,n);return m;});
const vpnOnly=(c:Ctx)=>c.f!=='ios'?ok(caretFor(c,0)+(c.f==='eos'||c.f==='nxos'?'\n% Tip: IPsec is not supported on this data-centre switch platform — terminate VPNs on a router or firewall.':'')):undefined;
confG.add('crypto isakmp policy <N>',(c,a)=>vpnOnly(c)??{...cedit(c,x=>{x.isakmp[a[0]]??={};}),session:{...c.s,mode:'isakmp',cobj:a[0]}});
isakmpG.add('encryption <LINE>',(c,a)=>{if(!/^(des|3des|aes( 192| 256)?)$/.test(a[0]))return ok(caretFor(c,c.raw.indexOf(a[0])));return cedit(c,x=>{x.isakmp[c.s.cobj!].enc=a[0].replace(' ','');});})
 .add('hash <WORD>',(c,a)=>{if(!/^(md5|sha|sha256|sha384|sha512)$/.test(a[0]))return ok(caretFor(c,c.raw.indexOf(a[0])));return cedit(c,x=>{x.isakmp[c.s.cobj!].hash=a[0];});}).add('authentication pre-share',c=>cedit(c,x=>{x.isakmp[c.s.cobj!].auth='pre-share';}))
 .add('group <N>',(c,a)=>{if(!['1','2','5','14','15','16','19','20','21','24'].includes(a[0]))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return cedit(c,x=>{x.isakmp[c.s.cobj!].group=Number(a[0]);});})
 .add('lifetime <N>',(c,a)=>{const v=Number(a[0]);if(!(v>=60&&v<=86400))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return cedit(c,x=>{x.isakmp[c.s.cobj!].lifetime=v;});}).add('exit',c=>goto(c,'config')).add('end',c=>cfgI(c));
confG.add('crypto isakmp key <WORD> address <A.B.C.D>',(c,a)=>vpnOnly(c)??cedit(c,x=>{x.keys[a[1]]=a[0];})).add('no crypto isakmp key <WORD> address <A.B.C.D>',(c,a)=>cedit(c,x=>{delete x.keys[a[1]];}))
 .add('crypto isakmp key <WORD> address <A.B.C.D> <A.B.C.D>',(c,a)=>vpnOnly(c)??cedit(c,x=>{x.keys[a[1]]=a[0];})).add('no crypto isakmp policy <N>',(c,a)=>cedit(c,x=>{delete x.isakmp[a[0]];}));
confG.add('crypto ipsec transform-set <WORD> <LINE>',(c,a)=>{const v=vpnOnly(c);if(v)return v;const t=a[1].split(/\s+/);const enc=t.find(w=>/^esp-(aes|3des|des|gcm|256-aes)/.test(w));const gcm=/gcm/.test(enc??'');const keylen=t.find(w=>/^(128|192|256)$/.test(w));const hash=t.find(w=>/^esp-(sha|md5|sha256|sha384|sha512)-hmac$/.test(w));
 if(!enc||(!hash&&!gcm))return ok(caretFor(c,c.raw.lastIndexOf(t.at(-1)!))+'\n% Tip: a transform set needs an ESP cipher and an integrity transform, e.g. crypto ipsec transform-set TS esp-aes 256 esp-sha256-hmac');
 return {...cedit(c,x=>{x.tsets[a[0]]={enc:`${enc.replace(/^esp-/,'').replace('gcm','gcm')}${keylen??''}`,hash:hash?hash.replace(/^esp-|-hmac$/g,''):'gcm'};}),session:{...c.s,mode:'tset',cobj:a[0]}};});
tsetG.add('mode tunnel',c=>cedit(c,x=>{x.tsets[c.s.cobj!].mode='tunnel';})).add('mode transport',c=>cedit(c,x=>{x.tsets[c.s.cobj!].mode='transport';})).add('exit',c=>goto(c,'config')).add('end',c=>cfgI(c));
confG.add('crypto ipsec profile <WORD>',(c,a)=>vpnOnly(c)??{...cedit(c,x=>{x.profiles[a[0]]??={};}),session:{...c.s,mode:'ipsecprof',cobj:a[0]}});
iprofG.add('set transform-set <WORD>',(c,a)=>cedit(c,x=>{if(!x.tsets[a[0]])return `% Transform set ${a[0]} does not exist`;x.profiles[c.s.cobj!].tset=a[0];})).add('set pfs <WORD>',(c,a)=>cedit(c,x=>{const g=Number(a[0].replace('group',''));if(!g)return '% Invalid DH group';x.profiles[c.s.cobj!].pfs=g;}))
 .add('set security-association lifetime seconds <N>',(c,a)=>cedit(c,x=>{x.profiles[c.s.cobj!].lifetime=Number(a[0]);})).add('exit',c=>goto(c,'config')).add('end',c=>cfgI(c));
confG.add('crypto map <WORD> <N> ipsec-isakmp',(c,a)=>vpnOnly(c)??{...cedit(c,x=>{(x.maps[a[0]]??={})[a[1]]??={};}),output:'% NOTE: This new crypto map will remain disabled until a peer\n        and a valid access list have been configured.',session:{...c.s,mode:'cmap',cobj:`${a[0]}|${a[1]}`}});
const cm=(c:Ctx,fn:(e:{peer?:string;tset?:string;acl?:string;pfs?:number},x:IosCrypto)=>string|void)=>cedit(c,x=>{const [m,sq]=c.s.cobj!.split('|');return fn(((x.maps[m]??={})[sq]??={}),x);});
cmapG.add('set peer <A.B.C.D>',(c,a)=>cm(c,e=>{e.peer=a[0];})).add('set transform-set <WORD>',(c,a)=>cm(c,(e,x)=>{if(!x.tsets[a[0]])return `% Transform set ${a[0]} does not exist`;e.tset=a[0];})).add('match address <WORD>',(c,a)=>cm(c,e=>{e.acl=a[0];}))
 .add('set pfs <WORD>',(c,a)=>cm(c,e=>{e.pfs=Number(a[0].replace('group',''))||undefined;})).add('exit',c=>goto(c,'config')).add('end',c=>cfgI(c));
ifG.add('crypto map <WORD>',(c,a)=>{const v=vpnOnly(c);if(v)return v;if(c.s.mode!=='if')return ok('% Crypto maps are applied to physical/routed interfaces');const r=cedit(c,(x,n)=>{if(!x.maps[a[0]])return `% Crypto map ${a[0]} does not exist`;x.mapIf[c.s.port]=a[0];void n;});return r.output?r:{...r,output:`${syslogStamp(c.d)}%CRYPTO-6-ISAKMP_ON_OFF: ISAKMP is ON`};})
 .add('no crypto map',c=>cedit(c,x=>{delete x.mapIf[c.s.port];}));
const tun=(c:Ctx,k:string)=>vpnOnly(c)??{...cedit(c,x=>{x.tunnels[k]??={};}),session:{...c.s,mode:'tunnel',port:'Tunnel'+k,cobj:k}};
confG.add('interface tunnel <N>',(c,a)=>tun(c,a[0])).add('no interface tunnel <N>',(c,a)=>cedit(c,x=>{delete x.tunnels[a[0]];}));
const tu=(c:Ctx,fn:(t:IosCrypto['tunnels'][string],x:IosCrypto)=>string|void)=>cedit(c,x=>fn((x.tunnels[c.s.cobj!]??={}),x));
tunG.add('ip address <A.B.C.D> <MASK>',(c,a)=>tu(c,t=>{t.ip=a[0];t.mask=a[1];})).add('no ip address',c=>tu(c,t=>{delete t.ip;delete t.mask;})).add('tunnel source <WORD>',(c,a)=>tu(c,t=>{if(!isIp(a[0])&&!/^lo(?:opback)?\d+$/i.test(a[0])&&!resolveIf(c.d,a[0]))return `% Invalid interface ${a[0]}`;t.src=/^lo(?:opback)?\d+$/i.test(a[0])?a[0].replace(/^lo(?:opback)?/i,'Loopback'):a[0];}))
 .add('tunnel destination <A.B.C.D>',(c,a)=>tu(c,t=>{t.dst=a[0];})).add('tunnel mode ipsec ipv4',c=>tu(c,t=>{t.mode='ipsec';})).add('tunnel mode gre ip',c=>tu(c,t=>{t.mode='gre';}))
 .add('tunnel protection ipsec profile <WORD>',(c,a)=>tu(c,(t,x)=>{if(!x.profiles[a[0]])return `% IPsec profile ${a[0]} does not exist`;t.profile=a[0];})).add('no tunnel protection',c=>tu(c,t=>{delete t.profile;})).add('description <LINE>',(c,a)=>tu(c,t=>{t.desc=a[0];}))
 .add('ip ospf <N> area <WORD>',(c,a)=>{const ar=/^\d+$/.test(a[1])?+a[1]:isIp(a[1])?a[1].split('.').reduce((acc,o)=>acc*256+Number(o),0):NaN;if(Number.isNaN(ar))return ok(caretFor(c,c.raw.lastIndexOf(a[1])));return edit(c,n=>{const cr=cryptoOf(n);const t=(cr.tunnels[c.s.cobj!]??={});t.ospfPid=+a[0];t.ospfArea=ar;n.ospf??={pid:+a[0],networks:[]};cryptoDerive(c.d,n);});})
 .add('no ip ospf <N> area <WORD>',c=>edit(c,n=>{const cr=cryptoOf(n),t=cr.tunnels[c.s.cobj!];if(t){delete t.ospfArea;delete t.ospfPid;}cryptoDerive(c.d,n);}))
 .add('no ip ospf area <WORD>',c=>edit(c,n=>{const cr=cryptoOf(n),t=cr.tunnels[c.s.cobj!];if(t){delete t.ospfArea;delete t.ospfPid;}cryptoDerive(c.d,n);}))
 .add('no ip ospf area',c=>edit(c,n=>{const cr=cryptoOf(n),t=cr.tunnels[c.s.cobj!];if(t){delete t.ospfArea;delete t.ospfPid;}cryptoDerive(c.d,n);}))
 .add('shutdown',c=>tu(c,t=>{t.shutdown=true;})).add('no shutdown',c=>tu(c,t=>{delete t.shutdown;})).add('ip mtu <N>',(c,a)=>tu(c,t=>{t.mtu=Number(a[0]);})).add('ip tcp adjust-mss <N>',(c,a)=>tu(c,t=>{t.mss=Number(a[0]);}))
 .add('exit',c=>goto(c,'config')).add('end',c=>cfgI(c));
/** `ip route P M <interface> [next-hop]` — Tunnel / Dialer / Serial / Null0 / physical exit interfaces */
const routeIfName=(c:Ctx,tok:string):string|undefined=>{let m=tok.match(/^tu(?:n(?:n(?:e(?:l)?)?)?)?(\d+)$/i);if(m)return 'Tunnel'+m[1];m=tok.match(/^di(?:a(?:l(?:e(?:r)?)?)?)?(\d+)$/i);if(m)return 'Dialer'+m[1];if(/^nu(?:l(?:l)?)?0$/i.test(tok))return 'Null0';const p=resolveIf(c.d,tok);return p?longIf(c.d,p):undefined;};
const addIfRoute=(c:Ctx,a:string[],nh?:string,ad?:number):R=>{const name=routeIfName(c,a[2]);if(!name)return ok(caretFor(c,c.raw.indexOf(a[2],c.raw.indexOf(a[1])+a[1].length)));if(!isMask(a[1])||netOf(a[0],a[1])!==a[0])return ok('%Inconsistent address and mask');
 /* forward references are fine (IOS accepts a route to a Dialer defined later in the config; it stays out of the table until the interface is up) */
 return edit(c,n=>{n.routes=[...(n.routes??[]).filter(r=>!(r.prefix===a[0]&&r.mask===a[1]&&(r.iface===name||(r as {viaIf?:string}).viaIf===name))),
  /^(Tunnel|Dialer|Null0)/.test(name)||/^Serial/.test(name)&&!nh?{prefix:a[0],mask:a[1],nextHop:nh??'0.0.0.0',iface:name,...(ad?{ad}:{})}:{prefix:a[0],mask:a[1],nextHop:nh??'0.0.0.0',...(nh?{}:{iface:name}),viaIf:name,...(ad?{ad}:{})} as never];});};
confG.add('ip route <A.B.C.D> <MASK> <WORD>',(c,a)=>addIfRoute(c,a)).add('ip route <A.B.C.D> <MASK> <WORD> <A.B.C.D>',(c,a)=>addIfRoute(c,a,a[3])).add('ip route <A.B.C.D> <MASK> <WORD> <A.B.C.D> <N>',(c,a)=>addIfRoute(c,a,a[3],Number(a[4])))
 .add('no ip route <A.B.C.D> <MASK> <WORD>',(c,a)=>{const name=routeIfName(c,a[2]);return edit(c,n=>{n.routes=(n.routes??[]).filter(r=>!(r.prefix===a[0]&&r.mask===a[1]&&(r.iface===name||(r as {viaIf?:string}).viaIf===name)));});});
execG.add('show crypto isakmp sa',c=>ok(V.iosIsakmpSa(c.b,c.d,c.rt))).add('show crypto ipsec sa',c=>ok(V.iosIpsecSa(c.b,c.d,c.rt))).add('show crypto session',c=>ok(V.iosCryptoSession(c.b,c.d,c.rt)))
 .add('show crypto map',c=>{const x=(extOf(c.d) as NetExt&{iosCrypto?:IosCrypto}).iosCrypto;return ok(Object.entries(x?.maps??{}).flatMap(([m,es])=>Object.entries(es).map(([sq,e])=>[`Crypto Map IPv4 "${m}" ${sq} ipsec-isakmp`,`        Peer = ${e.peer??'(none)'}`,`        Extended IP access list ${e.acl??'(none)'}`,`        Current peer: ${e.peer??'(none)'}`,`        Security association lifetime: 4608000 kilobytes/3600 seconds`,`        PFS (Y/N): ${e.pfs?'Y':'N'}`,`        Transform sets={ ${e.tset?`${e.tset}:  { ${x!.tsets[e.tset]?.enc} ${x!.tsets[e.tset]?.hash} } ,`:''} }`,`        Interfaces using crypto map ${m}:`,...Object.entries(x!.mapIf).filter(([,mm])=>mm===m).map(([p])=>`                ${longIf(c.d,p)}`)].join('\n'))).join('\n\n')||'');})
 .add('show crypto isakmp policy',c=>{const x=(extOf(c.d) as NetExt&{iosCrypto?:IosCrypto}).iosCrypto;return ok(['Global IKE policy',...Object.entries(x?.isakmp??{}).flatMap(([k,p])=>[`Protection suite of priority ${k}`,`        encryption algorithm:   ${p.enc??'DES - Data Encryption Standard (56 bit keys).'}`,`        hash algorithm:         ${p.hash??'Secure Hash Standard'}`,`        authentication method:  ${p.auth==='pre-share'?'Pre-Shared Key':'Rivest-Shamir-Adleman Signature'}`,`        Diffie-Hellman group:   #${p.group??1}`,`        lifetime:               ${p.lifetime??86400} seconds, no volume limit`])].join('\n'));});
function cryptoInject(d:Device,L:string[]){const x=(extOf(d) as NetExt&{iosCrypto?:IosCrypto}).iosCrypto;if(!x)return;const f=flavorOf(d);if(f!=='ios')return;
 const g:string[]=[];for(const [k,p] of Object.entries(x.isakmp).sort((a,b)=>+a[0]-+b[0])){g.push(`crypto isakmp policy ${k}`);if(p.enc)g.push(` encr ${p.enc.replace(/^aes(\d+)$/,'aes $1')}`);if(p.hash)g.push(` hash ${p.hash}`);if(p.auth)g.push(` authentication ${p.auth}`);if(p.group)g.push(` group ${p.group}`);if(p.lifetime)g.push(` lifetime ${p.lifetime}`);g.push('!');}
 for(const [ip,k] of Object.entries(x.keys))g.push(`crypto isakmp key ${k} address ${ip}`);if(Object.keys(x.keys).length)g.push('!');
 for(const [nm,t] of Object.entries(x.tsets)){g.push(`crypto ipsec transform-set ${nm} esp-${t.enc.replace(/(\d+)$/,' $1')} ${t.hash==='gcm'?'':`esp-${t.hash}-hmac`}`.trimEnd(),` mode ${t.mode??'tunnel'}`,'!');}
 for(const [nm,p] of Object.entries(x.profiles)){g.push(`crypto ipsec profile ${nm}`);if(p.tset)g.push(` set transform-set ${p.tset}`);if(p.pfs)g.push(` set pfs group${p.pfs}`);if(p.lifetime)g.push(` set security-association lifetime seconds ${p.lifetime}`);g.push('!');}
 for(const [m,es] of Object.entries(x.maps))for(const [sq,e] of Object.entries(es).sort((a,b)=>+a[0]-+b[0])){g.push(`crypto map ${m} ${sq} ipsec-isakmp`);if(e.peer)g.push(` set peer ${e.peer}`);if(e.tset)g.push(` set transform-set ${e.tset}`);if(e.pfs)g.push(` set pfs group${e.pfs}`);if(e.acl)g.push(` match address ${e.acl}`);g.push('!');}
 const ii=L.findIndex(l=>/^interface /.test(l));L.splice(ii<0?L.length-1:ii,0,...g);
 const tl:string[]=[];for(const [k,t] of Object.entries(x.tunnels).sort((a,b)=>+a[0]-+b[0])){tl.push(`interface Tunnel${k}`);if(t.desc)tl.push(` description ${t.desc}`);tl.push(t.ip?` ip address ${t.ip} ${t.mask}`:' no ip address');if(t.mtu)tl.push(` ip mtu ${t.mtu}`);if(t.mss)tl.push(` ip tcp adjust-mss ${t.mss}`);if(t.ospfArea!==undefined)tl.push(` ip ospf ${t.ospfPid??1} area ${t.ospfArea}`);if(t.src)tl.push(` tunnel source ${t.src}`);if(t.mode==='ipsec')tl.push(' tunnel mode ipsec ipv4');else if(t.mode==='gre')tl.push(' tunnel mode gre ip');if(t.dst)tl.push(` tunnel destination ${t.dst}`);if(t.profile)tl.push(` tunnel protection ipsec profile ${t.profile}`);if(t.shutdown)tl.push(' shutdown');tl.push('!');}
 const li=L.findIndex(l=>/^interface (Loopback|Vlan)/.test(l)||/^router |^ip route|^ip forward/.test(l));L.splice(li<0?L.length-1:li,0,...tl);
 for(const [p,m] of Object.entries(x.mapIf)){const i=L.indexOf(`interface ${longIf(d,p)}`);if(i<0)continue;let j=i+1;while(j<L.length&&L[j]!=='!'&&/^ /.test(L[j]))j++;L.splice(j,0,` crypto map ${m}`);}
 for(let i=0;i<L.length;i++){const m=L[i].match(/^ip route (\S+) (\S+) 0\.0\.0\.0$/);if(m){const r=(extOf(d).routes??[]).find(z=>z.prefix===m[1]&&z.mask===m[2]&&z.iface);if(r)L[i]=`ip route ${m[1]} ${m[2]} ${r.iface}`;}}}

// ------------------------------------------------------------------ out-of-band management port (net.mgmt) in the management VRF
type Mgmt={ip?:string;mask?:string;gateway?:string;shutdown?:boolean;vrf?:string;description?:string};
const parseCidr=(t:string)=>{const m=t.match(/^(\d+\.\d+\.\d+\.\d+)\/(\d+)$/);if(!m||!isIp(m[1])||+m[2]>32)return undefined;return {ip:m[1],mask:len2mask(+m[2])};};
const mgmtOf=(d:Device)=>(extOf(d) as NetExt&{mgmt?:Mgmt}).mgmt;
const DEF_VRF:Record<string,string>={ios:'Mgmt-vrf',nxos:'management',eos:''};
/** The VRF the mgmt port sits in: IOS-XE Mgmt-vrf (Cat9k) / Mgmt-intf (ISR/CSR), NX-OS management, EOS user-defined (or default). */
const mgmtVrfOf=(c:Ctx)=>{const m=mgmtOf(c.d);if(m?.vrf==='default')return undefined;return m?.vrf??(c.f==='nxos'?'management':c.f==='eos'&&m?.ip?'MGMT':c.f==='ios'&&m?.ip?(c.d.kind==='router'?'Mgmt-intf':'Mgmt-vrf'):undefined);};
const mg=(c:Ctx,fn:(m:Mgmt,n:NetExt)=>string|void)=>edit(c,n=>fn(((n as NetExt&{mgmt?:Mgmt}).mgmt??={}),n));
const vrfDefs=(d:Device)=>(extOf(d) as NetExt&{vrfDefs?:string[]}).vrfDefs??[];
/* EOS Management1 without `vrf X` lives in the default routing table (engine: net.mgmt.vrf 'default') */
const eosDef=(c:Ctx,m:Mgmt)=>{if(c.f==='eos'&&m.vrf===undefined)m.vrf='default';};
mgmtG.add('ip address <A.B.C.D> <MASK>',(c,a)=>{if(!isMask(a[1]))return ok('% Bad mask');return mg(c,m=>{m.ip=a[0];m.mask=a[1];eosDef(c,m);});}).add('ip address <CIDR>',(c,a)=>{const x=parseCidr(a[0]);if(!x)return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return mg(c,m=>{m.ip=x.ip;m.mask=x.mask;eosDef(c,m);});})
 .add('no ip address',c=>mg(c,m=>{delete m.ip;delete m.mask;})).add('shutdown',c=>mg(c,m=>{m.shutdown=true;})).add('no shutdown',c=>mg(c,m=>{delete m.shutdown;})).add('description <LINE>',(c,a)=>mg(c,m=>{m.description=a[0];})).add('no description',c=>mg(c,m=>{delete m.description;}))
 .add('vrf forwarding <WORD>',(c,a)=>{if(c.f!=='ios')return ok(caretFor(c,0));if(!/^Mgmt-(vrf|intf)$/i.test(a[0])&&!vrfDefs(c.d).includes(a[0]))return ok(`% VRF ${a[0]} not configured`);const r=mg(c,m=>{m.vrf=a[0];const had=m.ip;if(had){delete m.ip;delete m.mask;}});return {...r,output:mgmtOf(c.d)?.ip?`% Interface ${cliName(c.d,'Mgmt0')} IPv4 disabled and address(es) removed due to enabling VRF ${a[0]}`:''};})
 .add('vrf member <WORD>',(c,a)=>{if(c.f!=='nxos')return ok(caretFor(c,0));if(a[0]!=='management')return ok('% mgmt0 can only be a member of VRF management');return mg(c,m=>{m.vrf='management';});})
 .add('vrf <WORD>',(c,a)=>{if(c.f!=='eos')return ok(caretFor(c,0));if(a[0]!=='default'&&!vrfDefs(c.d).includes(a[0]))return ok(`% VRF ${a[0]} does not exist (vrf instance ${a[0]})`);return mg(c,m=>{m.vrf=a[0];});})
 .add('speed <WORD>',()=>ok()).add('negotiation auto',()=>ok()).add('exit',c=>goto(c,'config')).add('end',c=>cfgI(c));
confG.add('ip tftp source-interface <IF>',(c,a)=>{if(c.f!=='ios')return ok(caretFor(c,0));const p=resolveIf(c.d,a[0]);if(!p)return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return edit(c,n=>{(n as NetExt&{tftpSource?:string}).tftpSource=p;});})
 .add('no ip tftp source-interface',c=>edit(c,n=>{delete (n as NetExt&{tftpSource?:string}).tftpSource;}))
 .add('ip ftp source-interface <IF>',(c,a)=>{if(c.f!=='ios')return ok(caretFor(c,0));const p=resolveIf(c.d,a[0]);if(!p)return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return edit(c,n=>{(n as NetExt&{ftpSource?:string}).ftpSource=p;});});
confG.add('vrf definition <WORD>',(c,a)=>c.f!=='ios'?ok(caretFor(c,0)):edit(c,n=>{const x=n as NetExt&{vrfDefs?:string[]};x.vrfDefs=[...new Set([...(x.vrfDefs??[]),a[0]])];}))
 .add('vrf instance <WORD>',(c,a)=>c.f!=='eos'?ok(caretFor(c,0)):edit(c,n=>{const x=n as NetExt&{vrfDefs?:string[]};x.vrfDefs=[...new Set([...(x.vrfDefs??[]),a[0]])];}))
 .add('vrf context <WORD>',(c,a)=>{if(c.f!=='nxos')return ok(caretFor(c,0));if(a[0]!=='management')return ok('% Only VRF management is modelled on this lab switch');return {session:{...c.s,mode:'vrfctx',cobj:a[0]},output:''};})
 .add('ip route vrf <WORD> <A.B.C.D> <MASK> <A.B.C.D>',(c,a)=>{if(a[1]!=='0.0.0.0'||a[2]!=='0.0.0.0')return ok('% Only the management default route is modelled in the management VRF');const mv=mgmtVrfOf(c);if(!mv||mv.toLowerCase()!==a[0].toLowerCase())return ok(`% VRF ${a[0]} has no interfaces (configure the management port first)`);return mg(c,m=>{m.gateway=a[3];});})
 .add('ip route vrf <WORD> <CIDR> <A.B.C.D>',(c,a)=>{if(a[1]!=='0.0.0.0/0')return ok('% Only the management default route is modelled in the management VRF');const mv=mgmtVrfOf(c);if(!mv||mv.toLowerCase()!==a[0].toLowerCase())return ok(`% VRF ${a[0]} has no interfaces`);return mg(c,m=>{m.gateway=a[2];});})
 .add('no ip route vrf <WORD> <LINE>',c=>mg(c,m=>{delete m.gateway;}));
vrfctxG.add('ip route <CIDR> <A.B.C.D>',(c,a)=>{if(c.s.cobj==='svl')return ok(caretFor(c,0));if(a[0]!=='0.0.0.0/0')return ok('% Only the default route is modelled in VRF management');return mg(c,m=>{m.gateway=a[1];});}).add('no ip route <CIDR> <A.B.C.D>',c=>mg(c,m=>{delete m.gateway;})).add('exit',c=>goto(c,'config')).add('end',c=>cfgI(c));
function mgmtInject(d:Device,L:string[]){{const x=extOf(d) as NetExt&{tftpSource?:string;ftpSource?:string};const add=[...(x.tftpSource?[`ip tftp source-interface ${longIf(d,x.tftpSource)}`]:[]),...(x.ftpSource?[`ip ftp source-interface ${longIf(d,x.ftpSource)}`]:[])];if(add.length){const i=L.findIndex(l=>/^ip (route|forward|http)|^line /.test(l));L.splice(i<0?L.length-1:i,0,...add);}}
 const m0=mgmtOf(d),mgDis=Boolean(m0?.shutdown)||d.disabled.includes('Mgmt0');
 if(!m0&&!mgDis)return;const m:Mgmt={...(m0??{}),...(mgDis?{shutdown:true}:{})};const f=flavorOf(d);const nm=cliName(d,'Mgmt0');const blk:string[]=[];
 if(f==='nxos'){if(m.gateway){const i=L.findIndex(l=>/^interface /.test(l));L.splice(i<0?L.length-1:i,0,'vrf context management',`  ip route 0.0.0.0/0 ${m.gateway}`,'');}blk.push(`interface ${nm}`,...(m.description?[`  description ${m.description}`]:[]),'  vrf member management',...(m.ip?[`  ip address ${m.ip}/${mask2len(m.mask!)}`]:[]),...(m.shutdown?['  shutdown']:[]));}
 else{blk.push(`interface ${nm}`,...(m.description?[` description ${m.description}`]:[]),...(f==='ios'&&m.vrf?[` vrf forwarding ${m.vrf}`]:f==='eos'&&m.vrf!=='default'?[`   vrf ${m.vrf??'MGMT'}`]:[]),...(m.ip?[f==='ios'?` ip address ${m.ip} ${m.mask}`:`   ip address ${m.ip}/${mask2len(m.mask!)}`]:[f==='ios'?' no ip address':'']).filter(Boolean),...(m.shutdown?[' shutdown']:[]),...(f==='ios'?[' negotiation auto']:[]),'!');}
 const li=L.findIndex(l=>/^interface (Loopback|loopback|Vlan|vlan|Tunnel)/.test(l)||/^router |^ip route|^ip forward|^ip http/.test(l));L.splice(li<0?L.length-1:li,0,...blk);
 if(m.gateway&&f!=='nxos'){const mv=(m.vrf==='default'?undefined:m.vrf)??(f==='ios'?(d.kind==='router'?'Mgmt-intf':'Mgmt-vrf'):f==='eos'?'MGMT':undefined);const line=f==='ios'?`ip route vrf ${mv} 0.0.0.0 0.0.0.0 ${m.gateway}`:mv?`ip route vrf ${mv} 0.0.0.0/0 ${m.gateway}`:`ip route 0.0.0.0/0 ${m.gateway}`;const ri=L.findIndex(l=>/^ip route /.test(l));L.splice(ri<0?Math.max(0,L.length-1):ri,0,line);}
 for(const v of [...new Set([...vrfDefs(d),...(f==='eos'&&m.vrf===undefined?['MGMT']:[])])]){if(f==='eos'){const i=L.findIndex(l=>/^interface /.test(l));L.splice(i<0?L.length-1:i,0,`vrf instance ${v}`,'!');}else if(f==='ios'){const i=L.findIndex(l=>/^interface /.test(l));L.splice(i<0?L.length-1:i,0,`vrf definition ${v}`,' address-family ipv4',' exit-address-family','!');}}}

// ------------------------------------------------------------------ LAG hashing (net.lagHash)
const LAGH:Record<string,string>={'src-mac':'src-mac','dst-mac':'dst-mac','src-dst-mac':'src-dst-mac','src-ip':'src-ip','dst-ip':'dst-ip','src-dst-ip':'src-dst-ip','src-dst-mixed-ip-port':'src-dst-mixed-ip-port','src-dst-port':'src-dst-ip-l4port','src-port':'src-dst-ip-l4port','dst-port':'src-dst-ip-l4port'};
const lagSet=(c:Ctx,h:string)=>edit(c,n=>{(n as NetExt&{lagHash?:string}).lagHash=h;});
confG.add('port-channel load-balance <WORD>',(c,a)=>{if(c.f==='ios'){const h=LAGH[a[0]];if(!h)return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return lagSet(c,h);}if(c.f==='nxos')return ok(caretFor(c,c.raw.lastIndexOf(a[0]))+'\n% Tip: NX-OS: port-channel load-balance src-dst ip | ip-l4port | mac');return ok(caretFor(c,c.raw.lastIndexOf(a[0]))+'\n% Tip: EOS: port-channel load-balance fields ip src-ip dst-ip [src-port dst-port]');})
 .add('port-channel load-balance src-dst <WORD>',(c,a)=>{if(c.f!=='nxos')return ok(caretFor(c,c.raw.indexOf('src-dst')));const h=({ip:'src-dst-ip','ip-l4port':'src-dst-ip-l4port',mac:'src-dst-mac','l4port':'src-dst-ip-l4port'} as Record<string,string>)[a[0]];if(!h)return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return lagSet(c,h);})
 .add('port-channel load-balance fields <LINE>',(c,a)=>{if(c.f!=='eos')return ok(caretFor(c,c.raw.indexOf('fields')));const t=a[0].split(/\s+/);if(t[0]==='mac')return lagSet(c,'src-dst-mac');if(t[0]!=='ip')return ok(caretFor(c,c.raw.lastIndexOf(t[0])));return lagSet(c,t.some(x=>/port/.test(x))?'src-dst-ip-l4port':'src-dst-ip');})
 .add('no port-channel load-balance',c=>edit(c,n=>{delete (n as NetExt&{lagHash?:string}).lagHash;}));
execG.add('show etherchannel load-balance',c=>{const h=(extOf(c.d) as NetExt&{lagHash?:string}).lagHash??'src-dst-ip';return ok(['EtherChannel Load-Balancing Configuration:',`        ${h==='src-dst-ip-l4port'?'src-dst-mixed-ip-port':h}`,'','EtherChannel Load-Balancing Addresses Used Per-Protocol:',`Non-IP: ${/mac|ip/.test(h)?'Source XOR Destination MAC address':'Source MAC address'}`,`  IPv4: ${/l4port|port/.test(h)?'Source XOR Destination IP address and TCP/UDP (layer-4) port number':/ip/.test(h)?'Source XOR Destination IP address':'Source XOR Destination MAC address'}`].join('\n'));})
 .add('show port-channel load-balance',c=>{const h=(extOf(c.d) as NetExt&{lagHash?:string}).lagHash??'src-dst-ip';return ok(['','Port Channel Load-Balancing Configuration for all modules:',`System: ${h==='src-dst-mac'?'source-dest-mac':h==='src-dst-ip-l4port'?'source-dest-port':'source-dest-ip'}`,'',`Port Channel Load-Balancing Addresses Used Per-Protocol:`,`Non-IP: source-dest-mac`,`IP: ${h==='src-dst-ip-l4port'?'source-dest-port source-dest-ip source-dest-mac':'source-dest-ip source-dest-mac'}`].join('\n'));});

// ------------------------------------------------------------------ FHRP preempt delay, OSPF timers + BFD, BGP timers/BFD
ifG.add('standby <N> preempt delay minimum <N>',(c,a)=>sbEdit(c,a[0],x=>{x.preempt=true;(x as SBX&{preemptDelay?:number}).preemptDelay=Number(a[1]);}))
 .add('vrrp <N> preempt delay minimum <N>',(c,a)=>sbEdit(c,a[0],x=>{x.preempt=true;x.proto='vrrp';(x as SBX&{preemptDelay?:number}).preemptDelay=Number(a[1]);}));
hsrpG.add('preempt delay minimum <N>',(c,a)=>({...sbEdit(hsrpParent(c),hsrpGrp(c),x=>{x.preempt=true;(x as SBX&{preemptDelay?:number}).preemptDelay=Number(a[0]);}),session:c.s}));
const ospfIf=(c:Ctx,fn:(x:Record<string,unknown>)=>string|void)=>edit(c,n=>{const tg:Record<string,unknown>[]=c.s.mode==='svi'?[((n.svis??={})[sviKey(c)]??={}) as Record<string,unknown>]:targets(c).map(p=>ifc(n,p) as unknown as Record<string,unknown>);for(const x of tg){const r=fn(x);if(r)return r;}});
ifG.add('ip ospf hello-interval <N>',(c,a)=>{const v=Number(a[0]);if(!(v>=1&&v<=65535))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return ospfIf(c,x=>{x.ospfHello=v;if(x.ospfDead===undefined)x.ospfDeadAuto=true;});})
 .add('ip ospf dead-interval <N>',(c,a)=>{const v=Number(a[0]);if(!(v>=1&&v<=65535))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return ospfIf(c,x=>{x.ospfDead=v;delete x.ospfDeadAuto;});})
 .add('no ip ospf hello-interval',c=>ospfIf(c,x=>{delete x.ospfHello;})).add('no ip ospf dead-interval',c=>ospfIf(c,x=>{delete x.ospfDead;}))
 /* handbook cfg-ospf: point-to-point network type skips the DR/BDR election on a two-router link (engine-protocols-4) */
 .add('ip ospf network point-to-point',c=>ospfIf(c,x=>{x.ospfNetwork='point-to-point';})).add('no ip ospf network',c=>ospfIf(c,x=>{delete x.ospfNetwork;})).add('no ip ospf network point-to-point',c=>ospfIf(c,x=>{delete x.ospfNetwork;}))
 .add('ip ospf bfd',c=>ospfIf(c,x=>{x.bfd=true;})).add('no ip ospf bfd',c=>ospfIf(c,x=>{delete x.bfd;})).add('ip ospf bfd disable',c=>ospfIf(c,x=>{x.bfd=false;}))
 .add('bfd interval <N> min_rx <N> multiplier <N>',(c,a)=>ospfIf(c,x=>{x.bfdTimers={tx:+a[0],rx:+a[1],mult:+a[2]};})).add('bfd interval <N> min-rx <N> multiplier <N>',(c,a)=>ospfIf(c,x=>{x.bfdTimers={tx:+a[0],rx:+a[1],mult:+a[2]};}))
 .add('bfd interval <N> min_rx <N> multiplier <N> ',(c,a)=>ospfIf(c,x=>{x.bfdTimers={tx:+a[0],rx:+a[1],mult:+a[2]};}));
rtrG.add('bfd all-interfaces',c=>osp(c,o=>{(o as {bfd?:boolean}).bfd=true;})).add('no bfd all-interfaces',c=>osp(c,o=>{delete (o as {bfd?:boolean}).bfd;})).add('bfd',c=>osp(c,o=>{(o as {bfd?:boolean}).bfd=true;})).add('bfd default',c=>osp(c,o=>{(o as {bfd?:boolean}).bfd=true;}))
 .add('timers throttle spf <N> <N> <N>',(c,a)=>osp(c,o=>{(o as {spf?:number[]}).spf=a.map(Number);}));
mlagG.add('heartbeat-interval <N>',(c,a)=>{const v=Number(a[0]);if(!(v>=1000&&v<=30000))return ok('% Heartbeat interval must be 1000-30000 ms');return eosEdit(c,x=>{(x.mlag as {heartbeatInterval?:number}).heartbeatInterval=v;});});

// ------------------------------------------------------------------ CoPP: MQC class-map / policy-map / control-plane (IOS-XE) and NX-OS copp profiles → net.copp
type Mqc={cmaps?:Record<string,{any:boolean;match:string[]}>;pmaps?:Record<string,{order:string[];classes:Record<string,{pps?:number;bps?:number}&QosAction>}>};
type Copp={policy?:string;profile?:string;classes?:Record<string,{pps?:number;bps?:number;match:string[]}>};
const mqcOf=(d:Device)=>(extOf(d) as NetExt&{mqc?:Mqc}).mqc??{};
const mqc=(c:Ctx,fn:(m:Mqc,n:NetExt&{mqc?:Mqc;copp?:Copp})=>string|void)=>edit(c,n=>{const x=n as NetExt&{mqc?:Mqc;copp?:Copp};const r=fn((x.mqc??={}),x);coppSync(x);qosSync(x);return r;});
/** net.qosMqc (engine contract) mirrors the typed class-maps / policy-maps */
function qosSync(x:NetExt&{mqc?:Mqc;qosMqc?:{classMaps?:Record<string,QosClassMap>;policyMaps?:Record<string,{classes:{name:string;actions:QosAction}[]}>;mlsQos?:boolean}}){const m=x.mqc??{};const toM=(t:string):QosClassMap['match'][number]=>{const [k,v]=[t.slice(0,t.indexOf(':')),t.slice(t.indexOf(':')+1)];return k==='acl'?{acl:v}:k==='protocol'?{protocol:v}:k==='dscp'?{dscp:v.split(/\s+/).map(z=>/^\d+$/.test(z)?Number(z):z)}:k==='prec'?{precedence:v.split(/\s+/).map(Number)}:k==='cos'?{cos:v.split(/\s+/).map(Number)}:{any:true};};
 const classMaps=Object.fromEntries(Object.entries(m.cmaps??{}).map(([k,v])=>[k,{matchAll:!v.any,match:v.match.map(toM)}]));const policyMaps=Object.fromEntries(Object.entries(m.pmaps??{}).map(([k,v])=>[k,{classes:v.order.map(cl=>{const a={...v.classes[cl]};delete a.pps;delete a.bps;if(v.classes[cl].bps&&!a.police)a.police={cirBps:v.classes[cl].bps!,exceed:'drop'};return {name:cl,actions:a as QosAction};})}]));
 const mls=x.qosMqc?.mlsQos;if(!Object.keys(classMaps).length&&!Object.keys(policyMaps).length&&!mls){delete x.qosMqc;return;}x.qosMqc={classMaps,policyMaps,...(mls?{mlsQos:true}:{})};}
/** net.copp mirrors the policy attached to the control plane (classes resolved with their matches and police rates). */
function coppSync(x:NetExt&{mqc?:Mqc;copp?:Copp}){const pol=x.copp?.policy;if(!pol)return;const pm=x.mqc?.pmaps?.[pol];if(!pm){x.copp={policy:pol,classes:{}};return;}
 const classes:Record<string,{pps?:number;bps?:number;match:string[]}>={};for(const k of pm.order){const cl=pm.classes[k];classes[k]={...(cl.pps!==undefined?{pps:cl.pps}:{}),...(cl.bps!==undefined?{bps:cl.bps}:{}),match:k==='class-default'?[]:[...(x.mqc?.cmaps?.[k]?.match??[])]};}x.copp={policy:pol,classes};}
confG.add('class-map <WORD>',(c,a)=>c.f!=='ios'?ok(caretFor(c,0)):({...mqc(c,m=>{(m.cmaps??={})[a[0]]??={any:false,match:[]};}),session:{...c.s,mode:'classmap',cobj:a[0]}}))
 .add('class-map match-any <WORD>',(c,a)=>c.f!=='ios'?ok(caretFor(c,0)):({...mqc(c,m=>{(m.cmaps??={})[a[0]]={any:true,match:m.cmaps?.[a[0]]?.match??[]};}),session:{...c.s,mode:'classmap',cobj:a[0]}}))
 .add('class-map match-all <WORD>',(c,a)=>c.f!=='ios'?ok(caretFor(c,0)):({...mqc(c,m=>{(m.cmaps??={})[a[0]]={any:false,match:m.cmaps?.[a[0]]?.match??[]};}),session:{...c.s,mode:'classmap',cobj:a[0]}}))
 .add('policy-map <WORD>',(c,a)=>c.f!=='ios'?ok(caretFor(c,0)):({...mqc(c,m=>{(m.pmaps??={})[a[0]]??={order:[],classes:{}};}),session:{...c.s,mode:'policymap',cobj:a[0]}}))
 .add('no class-map <WORD>',(c,a)=>mqc(c,m=>{if(Object.values(m.pmaps??{}).some(p=>p.order.includes(a[0])))return `% Class-map ${a[0]} is being used`;delete m.cmaps?.[a[0]];}))
 .add('no policy-map <WORD>',(c,a)=>mqc(c,(m,n)=>{if(n.copp?.policy===a[0])return `Policy-map ${a[0]} is in use by the control-plane; remove it there first`;delete m.pmaps?.[a[0]];}))
 .add('control-plane',c=>c.f!=='ios'?ok(caretFor(c,0)):{session:{...c.s,mode:'copp'},output:''})
 .add('copp profile <WORD>',(c,a)=>{if(c.f!=='nxos')return ok(caretFor(c,0));if(!['strict','moderate','lenient','dense'].includes(a[0]))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return edit(c,n=>{(n as NetExt&{copp?:Copp}).copp={profile:a[0]};});});
/** protocols the simulator classifies by IP protocol / well-known port (NBAR subset) */
const NBAR=['arp','ip','ipv6','icmp','tcp','udp','http','https','secure-http','dns','domain','ssh','telnet','ftp','tftp','snmp','ntp','smtp','pop3','imap','bgp','ospf','eigrp','rip','dhcp','syslog','rtp','sip','skinny','netflow'];
const DSCP=['default','ef','af11','af12','af13','af21','af22','af23','af31','af32','af33','af41','af42','af43','cs1','cs2','cs3','cs4','cs5','cs6','cs7'];
const cmAdd=(c:Ctx,tok:string)=>mqc(c,m=>{const cm=m.cmaps![c.s.cobj!];if(!cm.match.includes(tok))cm.match.push(tok);});
classmapG.add('match dscp <LINE>',(c,a)=>{const v=a[0].split(/\s+/);const bad=v.find(z=>!DSCP.includes(z.toLowerCase())&&!(/^\d+$/.test(z)&&+z<=63));if(bad)return ok(caretFor(c,c.raw.lastIndexOf(bad)));return cmAdd(c,`dscp:${v.join(' ').toLowerCase()}`);})
 .add('match ip precedence <LINE>',(c,a)=>{const v=a[0].split(/\s+/);if(v.some(z=>!/^[0-7]$/.test(z)))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return cmAdd(c,`prec:${v.join(' ')}`);})
 .add('match precedence <LINE>',(c,a)=>{const v=a[0].split(/\s+/);if(v.some(z=>!/^[0-7]$/.test(z)))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return cmAdd(c,`prec:${v.join(' ')}`);})
 .add('match cos <LINE>',(c,a)=>{const v=a[0].split(/\s+/);if(v.some(z=>!/^[0-7]$/.test(z)))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return cmAdd(c,`cos:${v.join(' ')}`);})
 .add('match any',c=>cmAdd(c,'any:'))
 .add('match access-group <N>',(c,a)=>cmAdd(c,`acl:${a[0]}`)); /* IOS accepts the class before the ACL exists (no match until it does) */
classmapG.add('match access-group name <WORD>',(c,a)=>{return mqc(c,m=>{const cm=m.cmaps![c.s.cobj!];if(!cm.match.includes(`acl:${a[0]}`))cm.match.push(`acl:${a[0]}`);});})
 .add('match protocol <WORD>',(c,a)=>{if(!NBAR.includes(a[0].toLowerCase()))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return mqc(c,m=>{const cm=m.cmaps![c.s.cobj!];if(!cm.match.includes(`protocol:${a[0]}`))cm.match.push(`protocol:${a[0]}`);});})
 .add('match ip dscp <WORD>',(c,a)=>mqc(c,m=>{m.cmaps![c.s.cobj!].match.push(`dscp:${a[0]}`);}))
 .add('no match access-group name <WORD>',(c,a)=>mqc(c,m=>{const cm=m.cmaps![c.s.cobj!];cm.match=cm.match.filter(x=>x!==`acl:${a[0]}`);}))
 .add('exit',c=>goto(c,'config')).add('end',c=>cfgI(c));
pmclassG.add('class <WORD>',(c)=>{const r=runIos0(c.b,c.d,{...c.s,mode:'policymap',cobj:c.s.port,port:''},c.raw.trim(),c.rt);return {board:r.board,session:r.session,output:r.output};}); /* `class X` inside a class switches class, as on IOS */
policymapG.add('class <WORD>',(c,a)=>{if(a[0]!=='class-default'&&!mqcOf(c.d).cmaps?.[a[0]])return ok(`% class-map ${a[0]} not configured`);const pm=c.s.cobj!;return {...mqc(c,m=>{const p=m.pmaps![pm];if(!p.order.includes(a[0])){p.order=[...p.order.filter(x=>x!=='class-default'),a[0],...(p.order.includes('class-default')&&a[0]!=='class-default'?['class-default']:[])];}p.classes[a[0]]??={};}),session:{...c.s,mode:'pmclass',port:pm,cobj:a[0]}};})
 .add('no class <WORD>',(c,a)=>mqc(c,m=>{const p=m.pmaps![c.s.cobj!];p.order=p.order.filter(x=>x!==a[0]);delete p.classes[a[0]];}))
 .add('exit',c=>goto(c,'config')).add('end',c=>cfgI(c));
const pmc=(c:Ctx,fn:(x:{pps?:number;bps?:number})=>void)=>mqc(c,m=>{fn(m.pmaps![c.s.port!].classes[c.s.cobj!]);});
const qa=(c:Ctx,fn:(x:{pps?:number;bps?:number}&QosAction)=>string|void)=>mqc(c,m=>{const pm=m.pmaps![c.s.port!];if(c.s.cobj==='class-default'&&false)return;return fn(pm.classes[c.s.cobj!]);});
const qosQueueing=(x:QosAction)=>x.priorityKbps!==undefined||x.priorityPct!==undefined||x.bandwidthKbps!==undefined||x.bandwidthPct!==undefined||x.bandwidthRemainingPct!==undefined;
pmclassG.add('priority <N>',(c,a)=>qa(c,x=>{x.priorityKbps=+a[0];delete x.priorityPct;}))
 .add('priority percent <N>',(c,a)=>{const v=+a[0];if(!(v>=1&&v<=100))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return qa(c,x=>{if(x.bandwidthKbps||x.bandwidthPct)return '% Must remove "bandwidth" command before issuing "priority"';x.priorityPct=v;delete x.priorityKbps;});})
 .add('priority level <N>',(c)=>qa(c,x=>{x.priorityPct??=10;}))
 .add('bandwidth <N>',(c,a)=>qa(c,x=>{if(x.priorityKbps||x.priorityPct)return '% Must remove "priority" command before issuing "bandwidth"';x.bandwidthKbps=+a[0];delete x.bandwidthPct;delete x.bandwidthRemainingPct;}))
 .add('bandwidth percent <N>',(c,a)=>{const v=+a[0];if(!(v>=1&&v<=100))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return qa(c,x=>{if(x.priorityKbps||x.priorityPct)return '% Must remove "priority" command before issuing "bandwidth"';x.bandwidthPct=v;delete x.bandwidthKbps;delete x.bandwidthRemainingPct;});})
 .add('bandwidth remaining percent <N>',(c,a)=>qa(c,x=>{x.bandwidthRemainingPct=+a[0];delete x.bandwidthKbps;delete x.bandwidthPct;}))
 .add('police cir <N>',(c,a)=>qa(c,x=>{x.police={cirBps:+a[0],exceed:'drop'};}))
 .add('police cir <N> bc <N>',(c,a)=>qa(c,x=>{x.police={cirBps:+a[0],bcBytes:+a[1],exceed:'drop'};}))
 .add('police cir <N> conform-action transmit exceed-action drop',(c,a)=>qa(c,x=>{x.police={cirBps:+a[0],exceed:'drop'};}))
 .add('police cir <N> conform-action transmit exceed-action set-dscp-transmit <WORD>',(c,a)=>qa(c,x=>{x.police={cirBps:+a[0],exceed:'set-dscp-transmit',exceedDscp:/^\d+$/.test(a[1])?+a[1]:a[1]};}))
 .add('police <N> <N> conform-action transmit exceed-action drop',(c,a)=>qa(c,x=>{x.police={cirBps:+a[0],bcBytes:+a[1],exceed:'drop'};}))
 .add('set dscp <WORD>',(c,a)=>{if(!DSCP.includes(a[0].toLowerCase())&&!(/^\d+$/.test(a[0])&&+a[0]<=63))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return qa(c,x=>{x.set={...x.set,dscp:/^\d+$/.test(a[0])?+a[0]:a[0].toLowerCase()};});})
 .add('set ip dscp <WORD>',(c,a)=>qa(c,x=>{x.set={...x.set,dscp:/^\d+$/.test(a[0])?+a[0]:a[0].toLowerCase()};}))
 .add('set cos <N>',(c,a)=>qa(c,x=>{x.set={...x.set,cos:+a[0]};})).add('set precedence <N>',(c,a)=>qa(c,x=>{x.set={...x.set,precedence:+a[0]};})).add('set ip precedence <N>',(c,a)=>qa(c,x=>{x.set={...x.set,precedence:+a[0]};}))
 .add('shape average <N>',(c,a)=>qa(c,x=>{x.shape={averageBps:+a[0]};}))
 /* police sub-mode lines (`police cir N` then ` conform-action …` / ` exceed-action …`, as IOS writes them) */
 .add('conform-action transmit',c=>qa(c,x=>{if(!x.police)return '% Configure `police cir N` first';}))
 .add('exceed-action drop',c=>qa(c,x=>{if(!x.police)return '% Configure `police cir N` first';x.police={...x.police,exceed:'drop'};}))
 .add('exceed-action transmit',c=>qa(c,x=>{if(!x.police)return '% Configure `police cir N` first';x.police={...x.police,exceed:'transmit' as never};}))
 .add('exceed-action set-dscp-transmit <WORD>',(c,a)=>qa(c,x=>{if(!x.police)return '% Configure `police cir N` first';x.police={...x.police,exceed:'set-dscp-transmit',exceedDscp:/^\d+$/.test(a[0])?+a[0]:a[0]};}))
 .add('violate-action drop',c=>qa(c,x=>{if(!x.police)return '% Configure `police cir N` first';}))
 .add('queue-limit <N>',(c,a)=>qa(c,x=>{x.queueLimit=+a[0];})).add('queue-limit <N> packets',(c,a)=>qa(c,x=>{x.queueLimit=+a[0];}))
 .add('fair-queue',c=>qa(c,x=>{x.fairQueue=true;})).add('random-detect',c=>qa(c,x=>{x.randomDetect=true;})).add('random-detect dscp-based',c=>qa(c,x=>{x.randomDetect=true;}))
 .add('no priority',c=>qa(c,x=>{delete x.priorityKbps;delete x.priorityPct;})).add('no bandwidth',c=>qa(c,x=>{delete x.bandwidthKbps;delete x.bandwidthPct;delete x.bandwidthRemainingPct;})).add('no set dscp',c=>qa(c,x=>{if(x.set)delete x.set.dscp;}))
 .add('no police',c=>qa(c,x=>{delete x.police;delete x.pps;delete x.bps;})).add('no shape average',c=>qa(c,x=>{delete x.shape;}));
// service-policy on interfaces, Catalyst `mls qos`
confG.add('mls qos',c=>c.d.kind!=='switch'?ok(caretFor(c,0)):edit(c,n=>{const x=n as NetExt&{qosMqc?:{mlsQos?:boolean}};x.qosMqc={...x.qosMqc,mlsQos:true};}))
 .add('no mls qos',c=>edit(c,n=>{const x=n as NetExt&{qosMqc?:{mlsQos?:boolean}};if(x.qosMqc)delete x.qosMqc.mlsQos;}));
const spIf=(c:Ctx,dir:'in'|'out',name:string|undefined)=>{if(name&&!mqcOf(c.d).pmaps?.[name])return ok(`policy map ${name} not configured`);
 if(name&&dir==='in'){const pm=mqcOf(c.d).pmaps![name];if(Object.values(pm.classes).some(qosQueueing))return ok(`% Queueing actions (priority/bandwidth/shape) are only allowed on output policies; ${name} cannot be attached input`);}
 return edit(c,n=>{const objs:Record<string,unknown>[]=c.s.mode==='svi'?[((n.svis??={})[sviKey(c)]??={}) as Record<string,unknown>]:targets(c).map(p=>ifc(n,p) as unknown as Record<string,unknown>);for(const o of objs){const sp={...(o.servicePolicy as object??{})} as {in?:string;out?:string};if(name)sp[dir]=name;else delete sp[dir];if(sp.in||sp.out)o.servicePolicy=sp;else delete o.servicePolicy;}});};
ifG.add('service-policy input <WORD>',(c,a)=>spIf(c,'in',a[0])).add('service-policy output <WORD>',(c,a)=>spIf(c,'out',a[0])).add('no service-policy input <WORD>',c=>spIf(c,'in',undefined)).add('no service-policy output <WORD>',c=>spIf(c,'out',undefined))
 .add('mls qos trust dscp',c=>c.d.kind!=='switch'?ok(caretFor(c,0)):edit(c,n=>{for(const p of targets(c))(ifc(n,p) as {trust?:string}).trust='dscp';return (n as NetExt&{qosMqc?:{mlsQos?:boolean}}).qosMqc?.mlsQos||flavorOf(c.d)!=='ios'?'':'% Note: `mls qos` is not enabled globally; trust takes effect once it is';}))
 .add('mls qos trust cos',c=>c.d.kind!=='switch'?ok(caretFor(c,0)):edit(c,n=>{for(const p of targets(c))(ifc(n,p) as {trust?:string}).trust='cos';}))
 .add('no mls qos trust',c=>edit(c,n=>{for(const p of targets(c))delete (ifc(n,p) as {trust?:string}).trust;}))
 .add('trust device cisco-phone',()=>ok());
execG.add('show policy-map interface <IF>',(c,a)=>{const p=resolveIf(c.d,a[0]);const o=(p?extOf(c.d).ifaces?.[p]:/^vlan/i.test(a[0])?extOf(c.d).svis?.[a[0].replace(/\D/g,'')]:undefined) as {servicePolicy?:{in?:string;out?:string}}|undefined;if(!o?.servicePolicy)return ok('');
  const ctr=((c.rt as unknown as {qosCounters?:(b:Board,id:string)=>{iface:string;dir:'in'|'out';cls:string;pkts:number;bytes:number;drops:number;rateBps?:number;queueMs?:number}[]}).qosCounters?.(c.b,c.d.id)??[]);
  const L:string[]=[` ${p?longIf(c.d,p):a[0]}`];for(const dir of ['in','out'] as const){const nm=o.servicePolicy[dir];if(!nm)continue;const pm=mqcOf(c.d).pmaps?.[nm];L.push('',`  Service-policy ${dir==='in'?'input':'output'}: ${nm}`);
   for(const cl of pm?.order??[]){const a2=pm!.classes[cl];const k=ctr.find(x=>(x.iface===p||x.iface===a[0]||(p&&(x.iface===cliName(c.d,p)||x.iface===longIf(c.d,p))))&&x.dir===dir&&x.cls===cl);const cm=mqcOf(c.d).cmaps?.[cl];
    L.push('',`    Class-map: ${cl} (${cl==='class-default'?'match-any':cm?.any?'match-any':'match-all'})`,`      ${k?.pkts??0} packets, ${k?.bytes??0} bytes`,`      5 minute offered rate ${Math.round(k?.rateBps??0)} bps, drop rate ${k?.drops&&k.pkts?Math.round((k.rateBps??0)*k.drops/k.pkts):0} bps`,...(cl==='class-default'?['      Match: any ']:(cm?.match??[]).map(t=>`      Match: ${t.replace(/^dscp:/,'dscp ').replace(/^prec:/,'precedence ').replace(/^cos:/,'cos ').replace(/^acl:/,'access-group name ').replace(/^protocol:/,'protocol ').replace(/^any:$/,'any')}`)),
     ...(a2.priorityKbps!==undefined||a2.priorityPct!==undefined?['      Queueing','      Strict Priority',`      Output Queue: Conversation 40`,`      Bandwidth ${a2.priorityPct!==undefined?a2.priorityPct+' (%)':a2.priorityKbps+' (kbps)'} Burst 25000 (Bytes)`,`      (pkts matched/bytes matched) ${k?.pkts??0}/${k?.bytes??0}`,`      (total drops/bytes drops) ${k?.drops??0}/0`]:[]),
     ...(a2.bandwidthKbps!==undefined||a2.bandwidthPct!==undefined||a2.bandwidthRemainingPct!==undefined?['      Queueing',`      queue limit ${a2.queueLimit??64} packets`,`      (queue depth/total drops/no-buffer drops) ${k?.queueMs?Math.max(1,Math.round(k.queueMs*(k.rateBps||1)/8/1000/1500)):0}/${k?.drops??0}/0`,`      bandwidth ${a2.bandwidthRemainingPct!==undefined?'remaining '+a2.bandwidthRemainingPct+'%':a2.bandwidthPct!==undefined?a2.bandwidthPct+'%':a2.bandwidthKbps+' kbps'}`]:[]),
     ...(a2.police?['      police:',`          cir ${a2.police.cirBps} bps, bc ${a2.police.bcBytes??Math.round(a2.police.cirBps/32)} bytes`,`        conformed ${(k?.pkts??0)-(k?.drops??0)} packets; actions:`,'          transmit',`        exceeded ${k?.drops??0} packets; actions:`,`          ${a2.police.exceed==='set-dscp-transmit'?'set-dscp-transmit '+a2.police.exceedDscp:a2.police.exceed}`]:[]),
     ...(a2.set?.dscp!==undefined?['      QoS Set',`        dscp ${a2.set.dscp}`,`          Marker statistics: Disabled`]:[]),...(a2.shape?[`      shape (average) cir ${a2.shape.averageBps}, bc ${Math.round(a2.shape.averageBps/250)}, be ${Math.round(a2.shape.averageBps/250)}`]:[]));}}
  if(!ctr.length)L.push('','  (no traffic counters yet: send traffic through the interface to see matches)');return ok(L.join('\n'));})
 .add('show mls qos',c=>ok(`QoS is ${(extOf(c.d) as NetExt&{qosMqc?:{mlsQos?:boolean}}).qosMqc?.mlsQos?'enabled':'disabled'}\nQoS ip packet dscp rewrite is enabled`))
 .add('show mls qos interface <IF>',(c,a)=>{const p=resolveIf(c.d,a[0]);const t=p?(extOf(c.d).ifaces?.[p] as {trust?:string}|undefined)?.trust:undefined;return ok(`${p?longIf(c.d,p):a[0]}\ntrust state: ${t?'trust '+t:'not trusted'}\ntrust mode: ${t?'trust '+t:'not trusted'}\ntrust enabled flag: ena\nCOS override: dis\ndefault COS: 0`);});
pmclassG.add('police rate <N> pps',(c,a)=>{const v=Number(a[0]);if(!(v>=1&&v<=2000000))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return pmc(c,x=>{x.pps=v;delete x.bps;});})
 .add('police <N> conform-action transmit exceed-action drop',(c,a)=>{const v=Number(a[0]);if(!(v>=8000))return ok('% Rate must be at least 8000 bps');return pmc(c,x=>{x.bps=v;delete x.pps;});})
 .add('police rate <N> bps',(c,a)=>pmc(c,x=>{x.bps=Number(a[0]);delete x.pps;}))
 .add('no police',c=>pmc(c,x=>{delete x.pps;delete x.bps;}))
 .add('exit',c=>({output:'',session:{...c.s,mode:'policymap',cobj:c.s.port,port:''}})).add('end',c=>cfgI(c));
coppG.add('service-policy input <WORD>',(c,a)=>{if(!mqcOf(c.d).pmaps?.[a[0]])return ok(`% policy map ${a[0]} not configured`);return mqc(c,(m,n)=>{n.copp={policy:a[0]};});})
 .add('no service-policy input <WORD>',c=>mqc(c,(m,n)=>{delete n.copp;}))
 .add('exit',c=>goto(c,'config')).add('end',c=>cfgI(c));
execG.add('show policy-map control-plane',c=>{const cp=(extOf(c.d) as NetExt&{copp?:Copp}).copp;if(!cp?.policy)return ok('');const pm=mqcOf(c.d).pmaps?.[cp.policy];const cms=mqcOf(c.d).cmaps??{};
 return ok([' Control Plane','',`  Service-policy input: ${cp.policy}`,'',...(pm?.order??[]).flatMap(k=>{const cl=pm!.classes[k];const cm=cms[k];return [`    Class-map: ${k} (${k==='class-default'?'match-any':cm?.any?'match-any':'match-all'})`,`      0 packets, 0 bytes`,`      5 minute offered rate 0000 bps, drop rate 0000 bps`,...(k==='class-default'?['      Match: any']:(cm?.match??[]).map(x=>`      Match: ${x.startsWith('acl:')?`access-group name ${x.slice(4)}`:x.replace(':',' ')}`)),...(cl.pps!==undefined?['      police:',`          rate ${cl.pps} pps, burst ${Math.max(1,Math.round(cl.pps/4))} packets`,'        conformed 0 packets; actions:','          transmit','        exceeded 0 packets; actions:','          drop']:cl.bps!==undefined?['      police:',`          cir ${cl.bps} bps, bc ${Math.round(cl.bps/32)} bytes`,'        conformed 0 packets, 0 bytes; actions:','          transmit','        exceeded 0 packets, 0 bytes; actions:','          drop']:[]),''];})].join('\n'));})
 .add('show copp status',c=>{if(c.f!=='nxos')return ok(caretFor(c,5));const p=(extOf(c.d) as NetExt&{copp?:Copp}).copp?.profile??'strict';return ok(['Last Config Operation: copp profile '+p,'Last Config Operation Timestamp: '+new Date().toUTCString().slice(5,25),'Last Config Operation Status: Success',`Policy-map attached to the control-plane: copp-system-p-policy-${p}`].join('\n'));})
 .add('show class-map',c=>ok(Object.entries(mqcOf(c.d).cmaps??{}).map(([k,v])=>[` Class Map ${v.any?'match-any':'match-all'} ${k} (id 1)`,...v.match.map(x=>`   Match ${x.startsWith('acl:')?`access-group name ${x.slice(4)}`:x.replace(':',' ')}`),''].join('\n')).join('\n')))
 .add('show policy-map',c=>ok(Object.entries(mqcOf(c.d).pmaps??{}).map(([k,v])=>[`  Policy Map ${k}`,...v.order.flatMap(cl=>[`    Class ${cl}`,...(v.classes[cl].pps!==undefined?[`      police rate ${v.classes[cl].pps} pps`]:v.classes[cl].bps!==undefined?[`      police cir ${v.classes[cl].bps}`]:[])])].join('\n')).join('\n\n')));
function coppInject(d:Device,L:string[]){const x=extOf(d) as NetExt&{mqc?:Mqc;copp?:Copp};const f=flavorOf(d);if(f==='nxos'&&x.copp?.profile){const i=L.findIndex(l=>/^interface /.test(l));L.splice(i<0?L.length-1:i,0,`copp profile ${x.copp.profile}`,'');return;}
 if(f!=='ios')return;const blk:string[]=[];if((x as NetExt&{qosMqc?:{mlsQos?:boolean}}).qosMqc?.mlsQos)blk.push('mls qos','!');for(const [k,v] of Object.entries(x.mqc?.cmaps??{}))blk.push(`class-map ${v.any?'match-any':'match-all'} ${k}`,...v.match.map(m=>` match ${m.startsWith('acl:')?(/^\d+$/.test(m.slice(4))?`access-group ${m.slice(4)}`:`access-group name ${m.slice(4)}`):m.startsWith('protocol:')?`protocol ${m.slice(9)}`:m.startsWith('prec:')?`precedence ${m.slice(5)}`:m.startsWith('cos:')?`cos ${m.slice(4)}`:m==='any:'?'any':`dscp ${m.slice(5)}`}`),'!');
 for(const [k,v] of Object.entries(x.mqc?.pmaps??{}))blk.push(`policy-map ${k}`,...v.order.flatMap(cl=>{const a=v.classes[cl];return [` class ${cl}`,...(a.pps!==undefined?[`  police rate ${a.pps} pps`]:a.bps!==undefined?[`  police ${a.bps} conform-action transmit exceed-action drop`]:[]),
   ...(a.priorityPct!==undefined?[`  priority percent ${a.priorityPct}`]:a.priorityKbps!==undefined?[`  priority ${a.priorityKbps}`]:[]),...(a.bandwidthPct!==undefined?[`  bandwidth percent ${a.bandwidthPct}`]:a.bandwidthKbps!==undefined?[`  bandwidth ${a.bandwidthKbps}`]:a.bandwidthRemainingPct!==undefined?[`  bandwidth remaining percent ${a.bandwidthRemainingPct}`]:[]),
   ...(a.police?[`  police cir ${a.police.cirBps}${a.police.bcBytes?` bc ${a.police.bcBytes}`:''}`,`   conform-action transmit`,`   exceed-action ${a.police.exceed==='set-dscp-transmit'?'set-dscp-transmit '+a.police.exceedDscp:a.police.exceed}`]:[]),...(a.set?.dscp!==undefined?[`  set dscp ${a.set.dscp}`]:[]),...(a.set?.cos!==undefined?[`  set cos ${a.set.cos}`]:[]),...(a.set?.precedence!==undefined?[`  set precedence ${a.set.precedence}`]:[]),...(a.shape?[`  shape average ${a.shape.averageBps}`]:[]),...(a.queueLimit?[`  queue-limit ${a.queueLimit} packets`]:[]),...(a.fairQueue?['  fair-queue']:[]),...(a.randomDetect?['  random-detect']:[])];}),'!');
 if(blk.length){const i=L.findIndex(l=>/^interface /.test(l));L.splice(i<0?L.length-1:i,0,...blk);}
 if(x.copp?.policy){const i=L.findIndex(l=>/^line /.test(l));L.splice(i<0?L.length-1:i,0,'control-plane',` service-policy input ${x.copp.policy}`,'!');}
 const put=(hdr:string,o:{servicePolicy?:{in?:string;out?:string};trust?:string})=>{const add=[...(o.trust&&o.trust!=='none'?[` mls qos trust ${o.trust}`]:[]),...(o.servicePolicy?.in?[` service-policy input ${o.servicePolicy.in}`]:[]),...(o.servicePolicy?.out?[` service-policy output ${o.servicePolicy.out}`]:[])];if(!add.length)return;const i=L.findIndex(l=>l===hdr);if(i<0)return;let j=i+1;while(j<L.length&&/^ /.test(L[j]))j++;L.splice(j,0,...add);};
 for(const p of ports(d)){const o=x.ifaces?.[p];if(o)put(`interface ${longIf(d,p)}`,o as never);}for(const [k,sv] of Object.entries(x.svis??{}))put(`interface Vlan${k}`,sv as never);}

// ------------------------------------------------------------------ IOS-XE redundancy + StackWise Virtual (engine: rt.svl / svlState reads net.svl)
type Svl={domain:number;links:string[];dad?:string[];priority?:number;switchNumber?:number;recoveryExclude?:string[];recoveryReloadDisable?:boolean;pagp?:{trust:number[]}};
/** Changes that real IOS-XE keeps in rommon until `write memory` + `reload`: StackWise Virtual on/off/config and the switch number.
    `net.pendingReload` is set while such a change waits; `net.svl` (what the engine forms the pair from) only changes during reload. */
type Pending={svl?:Svl|null;switchNumber?:number;license?:string};
type NX=NetExt&{svl?:Svl;pendingReload?:Pending;switchNumber?:number;bootedAt?:number};
const svlOf=(d:Device)=>(extOf(d) as NX).svl;
const pendOf=(d:Device)=>(extOf(d) as NX).pendingReload;
/** configuration as typed (running-config): the pending SVL block when one waits for reload, else the active one */
const svlCfgOf=(d:Device):Svl|undefined=>{const p=pendOf(d);return p&&p.svl!==undefined?(p.svl??undefined):svlOf(d);};
const pendSvl=(n:NX)=>{const pr=(n.pendingReload??={});if(pr.svl===undefined)pr.svl=n.svl?structuredClone(n.svl):null;return pr;};
const svlEdit=(c:Ctx,fn:(x:Svl)=>string|void)=>edit(c,n=>{const pr=pendSvl(n as NX);if(!pr.svl)return '% StackWise Virtual is not configured (stackwise-virtual / domain N)';const r=fn(pr.svl);tidyPending(n as NX);return r;});
const tidyPending=(n:NX)=>{tidyPending0(n);flagPending(n);};
const tidyPending0=(n:NX)=>{const pr=n.pendingReload;if(!pr)return;if(pr.svl!==undefined&&JSON.stringify(pr.svl??null)===JSON.stringify(n.svl??null))delete pr.svl;if(pr.switchNumber!==undefined&&pr.switchNumber===(n.svl?.switchNumber??n.switchNumber??1))delete pr.switchNumber;if(pr.license!==undefined&&pr.license===((n as {license?:string}).license??'network-essentials'))delete pr.license;if(!Object.keys(pr).length)delete n.pendingReload;};
/** the engine's flag: an SVL change typed but not yet saved + reloaded keeps the pair from (re)forming */
const flagPending=(n:NX)=>{const x=n as NX&{svlPendingReload?:boolean};const p=n.pendingReload;if(p&&(p.svl!==undefined||p.switchNumber!==undefined))x.svlPendingReload=true;else delete x.svlPendingReload;};
/** reload: apply saved pending rommon settings (an unsaved change is lost, as on the real switch), restart uptime, print the boot. */
function doReload(b:Board,d0:Device):{board:Board;lines:string[]}{const st=bootFromStartup(d0);const d=st.device;const n=cloneNet(d) as NX;const pr=(d0.net as NX|undefined)?.pendingReload;const applied:string[]=[];if(st.lost)applied.push(st.factory?'startup-config was erased: booting with factory defaults':'unsaved running-config changes were discarded; booted from startup-config');
 if(pr&&(d0.net as NX|undefined)?.saved){if(pr.svl!==undefined){if(pr.svl){n.svl={...pr.svl,...(n.svl?.switchNumber||n.switchNumber?{switchNumber:pr.svl.switchNumber??n.svl?.switchNumber??n.switchNumber}:{})};applied.push(`StackWise Virtual domain ${pr.svl.domain} is active`);}else{delete n.svl;applied.push('StackWise Virtual disabled');}}
  if(pr.license!==undefined){(n as {license?:string}).license=pr.license;applied.push(`license boot level ${pr.license} is active`);}
  if(pr.switchNumber!==undefined){n.switchNumber=pr.switchNumber;if(n.svl)n.svl.switchNumber=pr.switchNumber;applied.push(`switch number is now ${pr.switchNumber}`);}delete n.pendingReload;}
 else if(pr){delete n.pendingReload;applied.push('unsaved StackWise Virtual / renumber / licence changes were discarded (write memory before reload)');}
 if(n.saved&&pr)(n as NX&{startupSnap?:unknown}).startupSnap=snapOf({...d,net:n} as Device); /* the chassis saved the applied rommon settings */
 {/* firmware: flash contents / running image are hardware state (survive the reload); the boot variable comes from the configuration the box boots with */
  const hw=fwState(d0),cfg=((n as {firmware?:FwState}).firmware)??{};(n as {firmware?:FwState}).firmware={...hw,boot:st.lost?cfg.boot:hw.boot};const before=runningImage(d0);const sel=bootSelect({...d,net:n} as Device);(n as {firmware?:FwState}).firmware=sel.state;
  if(sel.note)applied.push(sel.note);if(sel.image&&before&&sel.image.file!==before.file)applied.push(`now running ${sel.image.file} (${sel.image.version}); was ${before.version}`);}
 delete (n as NX&{svlPendingReload?:boolean}).svlPendingReload;n.bootedAt=Date.now();const d2={...d,net:n} as Device;const b2=patchDevice(b,d.id,{net:n,portProfiles:d.portProfiles,disabled:d.disabled,name:d.name});
 const up=ports(d2).filter(p=>p!=='Mgmt0'&&!d2.disabled.includes(p)&&portStat(b2,d2,p).state==='up').map(p=>longIf(d2,p));
 const sv=n.svl?{domain:n.svl.domain,switchNumber:n.svl.switchNumber??1,links:n.svl.links}:null;
 return {board:b2,lines:reloadLog(d2,{svl:sv,applied,linksUp:up})};}
const svlCapable=(d:Device)=>d.kind==='switch'&&/c9500|c9600|c94\d\d|c9300x|9500|9600/i.test(String(d.modelKey??d.reference));
const swNum=(d:Device)=>chassisNo(d);
const pendNote=(d:Device)=>{const p=pendOf(d);const L:string[]=[];if(p?.license!==undefined)L.push(`License boot level will change to ${p.license} after reload`);if(p?.switchNumber!==undefined)L.push(`Switch number will change to ${p.switchNumber} after reload`);if(p&&p.svl!==undefined)L.push(p.svl?(svlOf(d)?`StackWise Virtual configuration changes take effect after reload (domain ${p.svl.domain})`:`StackWise Virtual will be enabled after reload (domain ${p.svl.domain})`):'StackWise Virtual will be disabled after reload');if(L.length&&!extOf(d).saved)L.push('(running configuration not saved: write memory before reload or the change is lost)');return L;};
/** CLI name as seen inside the SVL pair: interfaces carry the chassis' switch number (HundredGigE2/0/49 on switch 2). */
const svlIf=(d:Device,p:string)=>longIf(d,p);
const svlRt=(c:Ctx)=>{if(c.rt&&(c.rt as {svl?:unknown}).svl)return (c.rt as unknown as {svl:(b:Board,id:string)=>{formed:boolean;role:'active'|'standby'|'standalone';peer?:string;dualActive?:boolean;recovery?:boolean;reason:string}}).svl(c.b,c.d.id);return undefined;};
confG.add('stackwise-virtual',c=>{if(c.f!=='ios'||!svlCapable(c.d))return ok(caretFor(c,0)+(c.f==='ios'?'\n% StackWise Virtual is supported on Catalyst 9400/9500/9600 (and 9300X)':''));const had=!!svlCfgOf(c.d);
  return {...edit(c,n=>{const pr=pendSvl(n as NX);pr.svl??={domain:1,links:[]};tidyPending(n as NX);}),session:{...c.s,mode:'vrfctx',cobj:'svl'},output:had?'':'Please reload the switch for Stackwise Virtual configuration to take effect\nUpon reboot, the config will be part of running config but not part of start up config.'};})
 .add('no stackwise-virtual',c=>({...edit(c,n=>{const pr=pendSvl(n as NX);pr.svl=null;tidyPending(n as NX);}),output:'Please reload the switch to disable Stackwise Virtual'}));
vrfctxG.add('domain <N>',(c,a)=>{if(c.s.cobj!=='svl')return ok(caretFor(c,0));const v=Number(a[0]);if(!(v>=1&&v<=255))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return svlEdit(c,x=>{x.domain=v;});})
 .add('dual-active detection pagp',c=>c.s.cobj!=='svl'?ok(caretFor(c,0)):svlEdit(c,x=>{x.pagp??={trust:[]};}))
 .add('dual-active detection pagp trust channel-group <N>',(c,a)=>{if(c.s.cobj!=='svl')return ok(caretFor(c,0));const g=Number(a[0]);const po=Object.values(extOf(c.d).ifaces??{}).some(x=>x.channelGroup?.id===g&&/^(auto|desirable)/.test(String(x.channelGroup.mode)));if(!po)return ok(`% Port-channel ${g} must be a PAgP (auto/desirable) EtherChannel to trust it for dual-active detection`);return svlEdit(c,x=>{x.pagp??={trust:[]};if(!x.pagp.trust.includes(g))x.pagp.trust.push(g);});})
 .add('no dual-active detection pagp',c=>svlEdit(c,x=>{delete x.pagp;}))
 .add('dual-active recovery-reload-disable',c=>c.s.cobj!=='svl'?ok(caretFor(c,0)):svlEdit(c,x=>{x.recoveryReloadDisable=true;}))
 .add('no dual-active recovery-reload-disable',c=>svlEdit(c,x=>{delete x.recoveryReloadDisable;}))
 .add('dual-active exclude interface <IF>',(c,a)=>{if(c.s.cobj!=='svl')return ok(caretFor(c,0));const p=resolveIf(c.d,a[0]);if(!p)return ok(caretFor(c,c.raw.lastIndexOf(a[0])));const v=svlCfgOf(c.d);if(v?.links.includes(p)||v?.dad?.includes(p))return ok('% StackWise Virtual link and dual-active-detection ports are always excluded; choose another interface');return svlEdit(c,x=>{x.recoveryExclude=[...new Set([...(x.recoveryExclude??[]),p])];});})
 .add('no dual-active exclude interface <IF>',(c,a)=>{const p=resolveIf(c.d,a[0]);return svlEdit(c,x=>{x.recoveryExclude=(x.recoveryExclude??[]).filter(q=>q!==p);});});
ifG.add('stackwise-virtual link <N>',(c,a)=>{if(!svlCfgOf(c.d))return ok('% Enable StackWise Virtual first (stackwise-virtual / domain N)');if(a[0]!=='1')return ok('% Only StackWise Virtual link 1 is supported');const ps=targets(c);
  if(ps.some(p=>svlCfgOf(c.d)!.dad?.includes(p)))return ok('% Interface is configured for dual-active detection');if(ps.some(p=>extOf(c.d).ifaces?.[p]?.ip||extOf(c.d).ifaces?.[p]?.channelGroup))return ok('% Interface has L3 or EtherChannel configuration; remove it before adding it to the SVL');
  return {...svlEdit(c,x=>{x.links=[...new Set([...x.links,...ps])];}),output:'WARNING: SVL configuration takes effect after the next reload (write memory, then reload).'};})
 .add('no stackwise-virtual link <N>',c=>svlEdit(c,x=>{x.links=x.links.filter(p=>!targets(c).includes(p));}))
 .add('stackwise-virtual dual-active-detection',c=>{if(!svlCfgOf(c.d))return ok('% Enable StackWise Virtual first');if(targets(c).some(p=>svlCfgOf(c.d)!.links.includes(p)))return ok('% Interface is a StackWise Virtual link');return svlEdit(c,x=>{x.dad=[...new Set([...(x.dad??[]),...targets(c)])];});})
 .add('no stackwise-virtual dual-active-detection',c=>svlEdit(c,x=>{x.dad=(x.dad??[]).filter(p=>!targets(c).includes(p));}));
/** privileged EXEC: switch N priority P / switch N renumber M — N is this chassis' or the joined SVL peer's switch number */
const svlTarget=(c:Ctx,n:number):Device|undefined=>{if(swNum(c.d)===n)return c.d;const r=svlRt(c);const peer=r?.formed&&r.peer?at(c.b,r.peer):undefined;return peer&&swNum(peer)===n?peer:undefined;};
const svlPatch=(c:Ctx,d:Device,fn:(n:NX)=>string|void):R=>{const n=cloneNet(d) as NX;const e=fn(n);if(e)return ok(e);n.saved=false;tidyPending(n);return {board:patchDevice(c.b,d.id,{net:n}),output:''};};
execG.add('switch <N> priority <N>',(c,a)=>{if(c.f!=='ios'||c.d.kind!=='switch')return ok(caretFor(c,0));const t=svlTarget(c,Number(a[0]));if(!t)return ok(`% Switch ${a[0]} is not present`);const p=Number(a[1]);if(!(p>=1&&p<=15))return ok(caretFor(c,c.raw.lastIndexOf(a[1])));
  if(!svlCfgOf(t)){const st=stackOf(c.b,c.d.id);if(!st)return ok('% Priority applies to a stack or StackWise Virtual member');}
  const r=svlPatch(c,t,n=>{if(n.svl)n.svl.priority=p;const pr=n.pendingReload;if(pr?.svl)pr.svl.priority=p;else if(!n.svl)return '% StackWise Virtual is not configured on that switch';});return {...r,output:`WARNING: Changing the switch priority may result in a configuration change for that switch.\nDo you want to continue?[y/n]? [yes]: yes\nNew priority ${p} for switch ${a[0]} takes effect at the next active election (reload).`};})
 .add('switch <N> renumber <N>',(c,a)=>{if(c.f!=='ios'||c.d.kind!=='switch')return ok(caretFor(c,0));const t=svlTarget(c,Number(a[0]));if(!t)return ok(`% Switch ${a[0]} is not present`);const m=Number(a[1]);if(!(m>=1&&m<=2))return ok('% StackWise Virtual switch numbers are 1 or 2');
  const r0=svlRt(c);const other=r0?.peer?at(c.b,r0.peer):undefined;if(other&&other.id!==t.id&&r0?.formed&&(pendOf(other)?.switchNumber??swNum(other))===m)return ok(`% Switch number ${m} is already used by ${other.name}`);
  const r=svlPatch(c,t,n=>{(n.pendingReload??={}).switchNumber=m;});return {...r,output:`WARNING: Changing the switch number may result in a configuration change for that switch.\nThe interface configuration associated with the old switch number will remain as a provisioned configuration.\nNew Switch Number will be effective after next reboot. Do you want to continue?[y/n]? [yes]: yes`};});
execG.add('show stackwise-virtual',c=>{if(c.f!=='ios')return ok(caretFor(c,5));const v=svlOf(c.d);if(!v)return ok(['Stackwise Virtual Configuration:','--------------------------------','Stackwise Virtual : Disabled',...(pendNote(c.d).length?['',...pendNote(c.d)]:[])].join('\n'));
  const r=svlRt(c);const peer=r?.peer?at(c.b,r.peer):undefined;const rows=(d:Device)=>{const ls=svlOf(d)?.links??[];return ls.length?ls.map((p,i)=>`${i?'      ':String(swNum(d)).padEnd(6)}  ${i?'                      ':'1'.padEnd(22)}  ${svlIf(d,p)}`):[`${String(swNum(d)).padEnd(6)}  -                       (no SVL ports)`];};
  return ok(['Stackwise Virtual Configuration:','--------------------------------','Stackwise Virtual : Enabled',`Domain Number : ${v.domain}`,'','Switch  Stackwise Virtual Link  Ports','------  ----------------------  ------',...[c.d,...(peer?[peer]:[])].sort((x,y)=>swNum(x)-swNum(y)).flatMap(rows),...(r&&!r.formed?['',`% ${r.reason}`]:[]),...(pendNote(c.d).length?['',...pendNote(c.d)]:[])].join('\n'));})
 .add('show stackwise-virtual link',c=>{if(c.f!=='ios')return ok(caretFor(c,5));if(!svlOf(c.d))return ok('Stackwise Virtual is not configured');const r=svlRt(c);const peer=r?.peer?at(c.b,r.peer):undefined;
  const row=(d:Device)=>(svlOf(d)?.links??[]).map((p,i)=>{const up=portStat(c.b,d,p).state==='up';return `${i?'      ':String(swNum(d)).padEnd(6)}  ${i?'   ':'1  '}     ${svlIf(d,p).padEnd(24)}${(up?'U':'D').padEnd(16)}${up?(r?.formed?'R':'T'):'S'}`;});
  return ok(['Stackwise Virtual Link(SVL) Information:','----------------------------------------','Flags:','------','Link Status','-----------','U-Up D-Down','Protocol Status','---------------','S-Suspended P-Pending E-Error T-Timeout R-Ready','-----------------------------------------------','Switch  SVL     Ports                   Link-Status     Protocol-Status','------  ---     -----                   -----------     ---------------',...[c.d,...(peer?[peer]:[])].sort((x,y)=>swNum(x)-swNum(y)).flatMap(row)].join('\n'));})
 .add('show stackwise-virtual dual-active-detection',c=>{if(c.f!=='ios')return ok(caretFor(c,5));const v=svlOf(c.d);if(!v)return ok('Stackwise Virtual is not configured');const r=svlRt(c);const peer=r?.peer?at(c.b,r.peer):undefined;
  const row=(d:Device)=>(svlOf(d)?.dad??[]).map((p,i)=>`${i?'      ':String(swNum(d)).padEnd(6)}  ${svlIf(d,p).padEnd(32)}${portStat(c.b,d,p).state==='up'?'up':'down'}`);
  const L=['Dual-Active-Detection Configuration:','-------------------------------------','Switch  Dad port                        Status','------  ------------                    ------',...[c.d,...(peer?[peer]:[])].sort((x,y)=>swNum(x)-swNum(y)).flatMap(row)];
  if(!(v.dad?.length))L.push('','No fast-hello dual-active-detection ports are configured'+(v.pagp?.trust.length?` (PAgP trusted port-channels: ${v.pagp.trust.join(', ')})`:''));
  if(v.recoveryExclude?.length)L.push('',`Recovery mode excluded interfaces: ${v.recoveryExclude.map(p=>svlIf(c.d,p)).join(', ')}`);if(v.recoveryReloadDisable)L.push('Recovery reload: disabled (the recovering switch stays up with its ports shut)');
  if(r?.recovery)L.push('',`%  This switch is in RECOVERY MODE: ${r.reason}`);else if(r?.dualActive)L.push('',`%  DUAL-ACTIVE: ${r.reason}`);return ok(L.join('\n'));});
/** Shared redundancy view: stacks / dual supervisors (static), StackWise Virtual pairs (engine). */
function redState(c:Ctx){const sw=c.d.kind==='switch';const r=svlOf(c.d)?svlRt(c):undefined;const st=stackOf(c.b,c.d.id);const mem=st?.members??[];
 const sups=P.inventoryRows(c.b,c.d,(p:string)=>cliName(c.d,p)).filter(x=>/SUP/i.test(x.pid)&&!/BLANK/i.test(x.pid));
 if(r){const peer=r.peer?at(c.b,r.peer):undefined;return {sw,duplex:r.formed,me:`switch ${swNum(c.d)}`,peer:peer?`switch ${swNum(peer)}`:undefined,standby:r.role==='standby',recovery:!!r.recovery,dualActive:!!r.dualActive,note:r.formed?'':r.reason};}
 const duplex=mem.length>1||sups.length>1;return {sw,duplex,me:sw?(mem.length>1?`switch ${mem.find(m=>m.device===c.d.id)?.number??1}`:sups.length>1?'slot 3':'slot 1'):'slot 1',peer:duplex?(mem.length>1?`switch ${mem.find(m=>m.device!==c.d.id&&m.role==='standby')?.number??mem.find(m=>m.device!==c.d.id)!.number}`:'slot 4'):undefined,standby:false,recovery:false,dualActive:false,note:''};}
execG.add('show redundancy',c=>{if(c.f!=='ios')return ok(caretFor(c,5));const u=uptimeOf(c.d).text;const R=redState(c);
 const fwI=runningImage(c.d);const img=`Cisco IOS Software [${fwI?.codename??'Dublin'}], ${fwI?.platform??(R.sw?'Catalyst L3 Switch Software (CAT9K_IOSXE)':'c8000be Software (X86_64_LINUX_IOSD-UNIVERSALK9-M)')}, Version ${shortVer(fwI?.version??'17.12.04')}, RELEASE SOFTWARE (fc5)`;
 const actLoc=R.standby?R.peer:R.me,sbLoc=R.standby?R.me:R.peer;
 const L=['Redundant System Information :','------------------------------',`       Available system uptime = ${u}`,'Switchovers system experienced = 0','              Standby failures = 0','        Last switchover reason = none','',`                 Hardware Mode = ${R.duplex?'Duplex':'Simplex'}`,`    Configured Redundancy Mode = ${R.sw?'sso':'Non-redundant'}`,`     Operating Redundancy Mode = ${R.duplex?'sso':'Non-redundant'}`,'              Maintenance Mode = Disabled',`                Communications = ${R.duplex?'Up':'Down      Reason: Failure'}`,'',
  'Current Processor Information :','-------------------------------',`               Active Location = ${actLoc}`,`        Current Software state = ${R.recovery?'ACTIVE (RECOVERY MODE)':'ACTIVE'}`,`       Uptime in current state = ${u}`,`                 Image Version = ${img}`,'Technical Support: http://www.cisco.com/techsupport','Copyright (c) 1986-2024 by Cisco Systems, Inc.','                          BOOT = bootflash:packages.conf;','        Configuration register = 0x102',''];
 if(R.duplex)L.push('Peer Processor Information :','----------------------------',`              Standby Location = ${sbLoc}`,'        Current Software state = STANDBY HOT',`       Uptime in current state = ${u}`,`                 Image Version = ${img}`,'                          BOOT = bootflash:packages.conf;','        Configuration register = 0x102');
 else L.push(R.sw?`Peer (${R.peer??`slot: ${R.me==='slot 1'?2:1}`}) information is not available because it is in 'DISABLED' state`:'Peer information is not available: this platform has a single route processor');
 if(pendNote(c.d).length)L.push('',...pendNote(c.d));
 if(R.recovery)L.push('','%  Switch is in recovery mode: all interfaces except SVL, dual-active-detection and excluded ports are shut down.');if(R.dualActive)L.push('','%  Dual-active condition: both chassis are active with the same identity.');if(R.note&&!R.recovery&&!R.dualActive)L.push('',`StackWise Virtual: ${R.note}`);
 return ok(L.join('\n'));});
execG.add('show redundancy states',c=>{if(c.f!=='ios')return ok(caretFor(c,5));const R=redState(c);const me=R.standby?'8  -STANDBY HOT':'13 -ACTIVE',pe=R.duplex?(R.standby?'13 -ACTIVE':'8  -STANDBY HOT'):'1  -DISABLED';
 return ok([`       my state = ${me}`,`     peer state = ${pe}`,`           Mode = ${R.duplex?'Duplex':'Simplex'}`,`           Unit = ${R.standby?'Secondary':'Primary'}`,`        Unit ID = ${R.me.replace(/\D+/g,'')||1}`,'','Redundancy Mode (Operational) = '+(R.duplex?'sso':'Non-redundant'),'Redundancy Mode (Configured)  = sso',`Redundancy State              = ${R.duplex?'sso':'Non Redundant'}`,'     Maintenance Mode = Disabled','    Manual Swact = '+(R.duplex?(R.standby?'cannot be initiated from this the standby unit':'enabled'):'cannot be initiated from this the active unit'),' Communications = '+(R.duplex?'Up':'Down      Reason: Simplex mode')].join('\n'));});
execG.add('show hsrp brief',c=>hsrpBrief(c,'nxos'));execG.add('show hsrp',c=>hsrpBrief(c,'nxos'));execG.add('show vrrp brief',c=>hsrpBrief(c,'vrrp'));execG.add('show vrrp',c=>hsrpBrief(c,'vrrp'));
function hsrpBrief(c:Ctx,kind:'nxos'|'vrrp'):R{const rows=hsrpState(c.b,c.d,c.rt);if(kind==='nxos')return ok(['*:IPv6 group   #:group belongs to a bundle','                     P indicates configured to preempt.','                     |','Interface   Grp  Prio P State    Active addr      Standby addr     Group addr',...rows.map(r=>`${S.ifDisplay(c.d,r.iface,false).replace(/^Vlan/,'Vlan').padEnd(12)}${r.group.padEnd(5)}${String(r.priority).padEnd(5)}${r.preempt?'P':' '} ${r.state.padEnd(9)}${(r.state==='Active'?'local':r.active).padEnd(17)}${(r.standby||'unknown').padEnd(17)}${r.vip}`)].join('\n'));
 return ok(['Interface        Id  Ver  Pri  Time   State    VrIps','---------------- --- ---- ---- ------ -------- ----------------',...rows.map(r=>`${S.ifDisplay(c.d,r.iface,false).padEnd(17)}${r.group.padEnd(4)}${'3'.padEnd(5)}${String(r.priority).padEnd(5)}${'3609'.padEnd(7)}${(r.state==='Active'?'Master':'Backup').padEnd(9)}${r.vip}`)].join('\n'));}

// ---- NAT pools (shown in running-config; the engine translates interface overload and static NAT)
type NatX=NetExt&{natPools?:{name:string;start:string;end:string;mask:string}[];natDynamic?:{acl:string;pool:string;overload?:boolean}[]};
confG.add('ip nat pool <WORD> <A.B.C.D> <A.B.C.D> netmask <A.B.C.D>',(c,a)=>edit(c,n=>{const x=n as NatX;x.natPools=[...(x.natPools??[]).filter(p=>p.name!==a[0]),{name:a[0],start:a[1],end:a[2],mask:a[3]}];}));
confG.add('ip nat pool <WORD> <A.B.C.D> <A.B.C.D> prefix-length <N>',(c,a)=>edit(c,n=>{const x=n as NatX;x.natPools=[...(x.natPools??[]).filter(p=>p.name!==a[0]),{name:a[0],start:a[1],end:a[2],mask:len2mask(Number(a[3]))}];}));
confG.add('no ip nat pool <WORD>',(c,a)=>edit(c,n=>{const x=n as NatX;x.natPools=(x.natPools??[]).filter(p=>p.name!==a[0]);}));
for(const ov of [false,true])confG.add(`ip nat inside source list <WORD> pool <WORD>${ov?' overload':''}`,(c,a)=>{const x=extOf(c.d) as NatX;if(!(x.natPools??[]).some(p=>p.name===a[1]))return ok(`%Pool ${a[1]} not found`);return edit(c,n=>{const y=n as NatX;y.natDynamic=[...(y.natDynamic??[]).filter(z=>z.acl!==a[0]),{acl:a[0],pool:a[1],...(ov?{overload:true}:{})}];return 'Lab note: pool-based NAT is shown in the configuration; the simulator translates `interface … overload` and static NAT.';});});

// ---- datasheet enforcement (src/specs): features, licences, reserved VLANs, VLAN count, MTU
const GATES:[RegExp,string][]=[[/^router bgp\b/,'bgp'],[/^router ospf\b/,'ospf'],[/^router eigrp\b/,'eigrp'],[/^router isis\b/,'isis'],[/^router rip\b/,'rip'],[/^standby \d+ ip\b/,'hsrp'],[/^vrrp \d+ ipv?4?\b/,'vrrp'],[/^hsrp \d+/,'hsrp'],
 [/^ip nat (inside|outside|pool)/,'nat'],[/^channel-group \d+ mode (active|passive)/,'lacp'],[/^(ip vrf|vrf definition|vrf context)\b/,'vrf'],[/^feature (bgp|ospf|hsrp|vrrp|lacp|nat|vpc)\b/,'$1'],[/^ipv6 unicast-routing/,'ipv6'],[/^ip dhcp snooping\b/,'dhcp-snooping'],[/^ip dhcp pool\b/,'dhcp']];
const slug=(x:string)=>x.toLowerCase().replace(/\s+/g,'-').replace(/[^a-z0-9-]/g,'');
function gateLine(d:Device,line:string,s:CliSession):{deny?:string;warn?:string;refuse?:string}|undefined{
 const spec=specFor(d);if(!spec)return;const n=extOf(d) as NetExt&{license?:string};
 for(const [re,f0] of GATES){const m=line.match(re);if(!m)continue;const feat=f0.startsWith('$')?(m[1]==='vpc'?'mlag':m[1]):f0;const fs=featureSupport(d,feat);
  if(!fs.supported){if(/not listed|No datasheet/.test(fs.note??''))return;return {deny:`${FEATURES[featureKey(feat)]??feat} isn't supported on ${spec.vendor} ${spec.model}${fs.note?` — ${fs.note}`:''}.`};}
  const lv=licenceOf(d);const need=slug(fs.licence??'');const rank=(x:string)=>/premier/.test(x)?3:/advantage/.test(x)?2:1;const have=/^dna-/.test(need)?lv.addon:lv.level;
  if(fs.licence&&rank(have)<rank(need)){
   /* IOS-XE Catalyst access/distribution with Network Essentials: OSPF is supported for routed access (route-scale limited) — accept with a note, no licence error */
   if(feat==='ospf'&&flavorOf(d)==='ios'&&isSw(d)&&/essentials/.test(lv.level))return /^router ospf\b/.test(line)&&!extOf(d).ospf?{warn:'Note: OSPF in Network Essentials is limited to routed access (up to 1000 routes); full OSPF needs Network Advantage.'}:undefined;
   /* NX-OS / EOS licensing is honour-based (grace period): warn and accept. IOS-XE Smart Licensing enforces the boot level: refuse. */
   if(flavorOf(d)!=='ios')return {warn:`%LICENSE-4-FEATURE_NOT_LICENSED: ${FEATURES[featureKey(feat)]??feat} requires ${fs.licence} (honour-based licensing: enabled, report usage to stay compliant).`};
   /* a feature the running licence does not include is refused, and the session stays where it was */
   return {refuse:`% ${FEATURES[featureKey(feat)]??feat} is not supported with the ${lv.level}${/^dna-/.test(need)?' + '+lv.addon:''} licence (requires ${fs.licence}).\n% Configure 'license boot level ${/^dna-/.test(slug(fs.licence))?'network-advantage addon '+slug(fs.licence):slug(fs.licence)}', save the configuration and reload to enable it.`};}
  return;}
 const vm=line.match(/^vlan ([\d,-]+)$/);if(vm&&isSw(d)){const vs=S.expandVlans(vm[1]);const f=flavorOf(d);const res=spec.reservedVlans??(f==='nxos'?[[3968,4095]]:f==='ios'?[[1002,1005]]:[]);
  /* IOS default media VLANs 1002-1005 exist already: `vlan 1002` (PT / saved configs list them) enters config-vlan and changes nothing */
  const bad=vs.find(v=>!(f==='ios'&&v>=1002&&v<=1005)&&res.some(([a,z])=>v>=a&&v<=z));if(bad!==undefined)return {deny:f==='nxos'?`VLAN ${bad} is reserved for internal use on NX-OS (${res.map(([a,z])=>`${a}-${z}`).join(', ')}).`:`VLAN ${bad} is a reserved default VLAN (${res.map(([a,z])=>`${a}-${z}`).join(', ')}) and cannot be configured.`};
  const have=Object.keys(n.vlans??{}).length,add=vs.filter(v=>!n.vlans?.[String(v)]).length;if(spec.vlansMax&&have+add>spec.vlansMax)return {deny:`VLAN limit reached: ${spec.vendor} ${spec.model} supports ${spec.vlansMax} VLANs (${have} configured).`};}
 const mm=line.match(/^(?:system )?mtu (\d+)$/);if(mm&&spec.jumboMtu&&Number(mm[1])>spec.jumboMtu)return {deny:`MTU ${mm[1]} exceeds the ${spec.vendor} ${spec.model} maximum of ${spec.jumboMtu} bytes.`};
 void s;return;}
/* IOS-XE Smart Licensing: the boot level is read at boot — the new level is pending until `write memory` + `reload` */
const licSet=(c:Ctx,lvl:string)=>{if(c.f!=='ios')return ok(caretFor(c,0));if(!/^(network-advantage|network-essentials|network-premier|dna-advantage|dna-essentials)$/.test(lvl))return ok(caretFor(c,c.raw.indexOf(lvl)));const level=/^dna-/.test(lvl)?lvl.replace('dna-','network-'):lvl;
 return edit(c,n=>{const x=n as NX;(x.pendingReload??={}).license=level;tidyPending(x);return x.pendingReload?.license?`% use 'write memory' and 'reload' for the new license boot level (${level}) to take effect`:'';});};
confG.add('license boot level <WORD>',(c,a)=>licSet(c,a[0])).add('license boot level <WORD> addon <WORD>',(c,a)=>licSet(c,a[0]));
confG.add('system mtu <N>',(c,a)=>{const v=Number(a[0]);if(v<1500||v>9216)return ok(`% Invalid input: system MTU must be 1500-${specFor(c.d)?.jumboMtu??9198}`);return edit(c,n=>{(n as NetExt&{systemMtu?:number}).systemMtu=v;return 'Global Ethernet MTU is set to '+v+' bytes.\nNote: this is the Ethernet payload size, not the total\nEthernet frame size, which includes the Ethernet\nheader/trailer and possibly other tags, such as ISL or\n802.1q tags.';});});
const licText=(c:Ctx)=>[...showLicenseLines({...c.d}),...(pendOf(c.d)?.license?['',`License Level: ${licenceOf(c.d).level}  (next reboot: ${pendOf(c.d)!.license})`,`License boot level will change to ${pendOf(c.d)!.license} after reload${extOf(c.d).saved===false?' (save the configuration first: write memory)':''}`]:[])].join('\n');
for(const k of ['license summary','license usage','license status','license all'])execG.add(`show ${k}`,c=>ok(licText(c)));
execG.add('show platform',c=>ok(showPlatformLines(c.d).join('\n')));execG.add('show module',c=>ok(showPlatformLines(c.d).join('\n')));
// ---- breakout (no-op validations: lanes appear when a breakout cable is fitted)
type BoRec={legs:number;speed:string;/** EOS: lanes per interface */lanes?:number;/** EOS: the speed form typed, printed back by running-config */form?:'forced'|'bare'|'lanes'};
type BoX=NetExt&{breakout?:Record<string,BoRec>};
const qsfpHead=(d:Device,p:string)=>portMedium(d,p)==='fiber'&&/QSFP|OSFP/i.test(String((portStat as unknown as (b:Board,d:Device,p:string)=>{connector?:string})({version:1,devices:[d],racks:[],cables:[]} as never,d,p).connector??''));
/* NX-OS `interface breakout module 1 port 49[-50] map 25g-4x` and EOS `speed forced 25gfull` per lane: the legs exist (and keep their own config) before the breakout cable is fitted */
confG.add('interface breakout module <N> port <WORD> map <WORD>',(c,a)=>{if(c.f!=='nxos')return ok(caretFor(c,0));const m=a[2].match(/^(10g|25g|50g|100g)-([24])x$/);if(!m)return ok(caretFor(c,c.raw.indexOf(a[2])));const [x,y]=a[1].split('-').map(Number);const nums=Array.from({length:(y??x)-x+1},(_,i)=>x+i);
 const slots=nums.map(k=>(resolveIf(c.d,`Ethernet${a[0]}/${k}`)??resolveIf(c.d,`Ethernet${a[0]}/${k}/1`))?.split('/')[0]); /* with the breakout cable already in, the port is listed as its lanes */if(slots.some(p=>!p||!qsfpHead(c.d,p!)))return ok(`ERROR: Invalid port ${a[1]} for breakout (QSFP ports only)`);
 return edit(c,n=>{const bx=n as BoX;bx.breakout??={};for(const p of slots)bx.breakout[p!]={legs:Number(m[2]),speed:m[1]};});});
for(const tail of ['',' map <WORD>'])confG.add(`no interface breakout module <N> port <WORD>${tail}`,(c,a)=>{if(c.f!=='nxos')return ok(caretFor(c,3));const [x,y]=a[1].split('-').map(Number);return edit(c,n=>{const bx=n as BoX;for(let k=x;k<=(y??x);k++){const p=resolveIf(c.d,`Ethernet${a[0]}/${k}/1`)?.split('/')[0]??resolveIf(c.d,`Ethernet${a[0]}/${k}`);if(p)delete bx.breakout?.[p];}});});
/* EOS breakout (Meta fleet Arista configs): a QSFP/OSFP head breaks out when its legs each use fewer lanes than the cage has. Legs of 50G and
   slower are typed as the lane's forced rate (`speed forced 25gfull`, or `speed 25g`, on Et16/1-4); faster legs as rate over lanes per interface
   (`speed 100g-1` × 8 on an 800G OSFP, `speed 100g-2` × 4 on a 400G QSFP-DD, `speed 400g-4` × 2 on an OSFP). `speed <rate>g-<lanes>` is one
   interface's rate over that many lanes: legs = cage lanes ÷ lanes, so `speed 100g-4` on a QSFP28 or `speed 400g-8` on an OSFP is one interface
   (no breakout) and `speed 25g-4` (a 25G interface on four lanes) is refused. Cage rates and lanes: the one table in cageLanes.ts. */
const EOS_LANE=new Set([10,25,50,100,200]),EOS_RATE=new Set([10,25,40,50,100,200,400,800]);
const headCage=(d:Device,p:string)=>cageLanes((portStat as unknown as (b:Board,d:Device,p:string)=>{connector?:string})({version:1,devices:[d],racks:[],cables:[]} as never,d,p).connector);
/** the breakout cable fitted on a head, if any: its legs decide how many legs a forced lane rate makes (a 2 × 100G DAC in a QSFP-DD) */
const fittedBreakout=(b:Board,d:Device,head:string)=>{for(const c of b.cables){const s=c.type?BREAKOUT[c.type]:undefined;if(!s)continue;const h=breakoutHead(b,c);if(h&&h.device===d.id&&h.port===head)return {...s,legRate:cableLegRate(b,c)??s.legRate};}return undefined;};
/** legs and lanes per interface for an EOS speed typed on a head. `-N` typed: N lanes per interface, legs = cage lanes ÷ N. A forced / bare rate
    takes the fewest lanes that carry it, with NRZ (≤ 25G) lanes counted on a 4-lane module's worth (a 4 × 25G or 4 × 10G cable in an 8-lane
    QSFP-DD is 4 legs, not 16), and the fitted breakout cable's legs when its leg rate is the one typed. */
function eosLegs(b:Board,d:Device,head:string,rate:number,typed?:number):{legs:number;lanes:number}|undefined{const c=headCage(d,head);if(!c)return;const lr=laneRates(c);
 if(typed)return [1,2,4,8].includes(typed)&&typed<=c.lanes&&lr.includes(rate/typed)?{legs:c.lanes/typed,lanes:typed}:undefined;
 const per=[1,2,4,8].find(p=>p<=c.lanes&&lr.includes(rate/p));if(!per)return;const cab=fittedBreakout(b,d,head);
 return {legs:cab&&cab.legRate===rate?cab.legs:Math.max(1,(rate/per<=25?Math.min(c.lanes,4):c.lanes)/per),lanes:per};}
const laneOf=(p:string)=>p.includes('/')?Number(p.split('/').pop()):1;
const moveIf=moveLaneConfig; /* cageLanes.ts: shared with the diagnose apply */
type IfCtx=Parameters<Parameters<typeof ifG.add>[1]>[0];
/** undo a head's breakout: lane 1's config back on the head, the session with it */
const eosUnbreak=(c:IfCtx,head:string):R=>{const n=cloneNet(c.d) as BoX;n.saved=false;delete n.breakout?.[head];const x=moveIf(n,c.d,`${head}/1`,head);
 return {board:patchDevice(c.b,c.d.id,{net:n,...x}),session:{...c.s,port:c.s.port===`${head}/1`?head:c.s.port},output:''};};
const eosBreak=(c:IfCtx,rate:number,typed:number|undefined,form:'forced'|'bare'|'lanes'):R=>{const head=c.s.port.split('/')[0],lane=laneOf(c.s.port);
 if(!qsfpHead(c.d,head))return ok(typed&&typed>1?'% Breakout speeds are only valid on QSFP ports':''); /* a fixed-rate SFP port keeps the optic's rate in this lab */
 const r=eosLegs(c.b,c.d,head,rate,typed);if(!r)return ok(`% Speed ${typed?`${rate}g-${typed}`:`${rate}G`} is not supported on ${cliName(c.d,c.s.port)}`);
 const cur=(extOf(c.d) as BoX).breakout?.[head];
 /* a lane past the first is one interface of the breakout: it can restate the layout, never undo or reshape the whole port from there */
 if(lane>1&&(r.legs<lane||(cur&&cur.legs!==r.legs)))return ok(`% ${cliName(c.d,c.s.port)} is lane ${lane} of a ${cur?.legs??r.legs}-way breakout: set the port's speed on ${cliName(c.d,`${head}/1`)}`);
 if(r.legs===1)return cur?eosUnbreak(c,head):ok('');
 const n=cloneNet(c.d) as BoX;n.saved=false;n.breakout??={};n.breakout[head]={legs:r.legs,speed:`${rate}g`,lanes:r.lanes,form};const x=cur?{}:moveIf(n,c.d,head,`${head}/1`);
 return {board:patchDevice(c.b,c.d.id,{net:n,...x}),session:{...c.s,port:c.s.port===head?`${head}/1`:c.s.port},output:''};}; /* the session follows to Et<n>/1: later lines land on lane 1, which running-config prints */
/** EOS `no speed` / `default speed`: on lane 1 (or the head) it joins the lanes again; another lane cannot undo the port's breakout */
const eosNoSpeed=(c:IfCtx):R=>{const head=c.s.port.split('/')[0],lane=laneOf(c.s.port),cur=(extOf(c.d) as BoX).breakout?.[head];
 if(!cur)return edit(c,n=>{for(const p of targets(c))delete ifc(n,p).speed;});
 if(lane>1)return ok(`% ${cliName(c.d,c.s.port)} is lane ${lane} of a ${cur.legs}-way breakout: undo it with \`no speed\` on ${cliName(c.d,`${head}/1`)}`);
 return eosUnbreak(c,head);};
/** the speed line running-config prints on each leg: what was typed, else (diagnose "apply", NX-OS-style records) the line the intent types */
const eosSpeedLine=(d:Device,head:string,bo:BoRec)=>{const g=parseInt(bo.speed);if(bo.form==='forced')return `speed forced ${g}gfull`;if(bo.form==='bare')return `speed ${g}g`;
 if(bo.form==='lanes'&&bo.lanes)return `speed ${g}g-${bo.lanes}`;const c=headCage(d,head);return (c&&eosLegSpeed(c,bo.legs,g))??`speed forced ${g}gfull`;};
ifG.add('speed forced <WORD>',(c,a)=>{const m=a[0].match(/^(\d+)gfull$/);if(!m||c.f!=='eos'||!EOS_RATE.has(Number(m[1])))return ok(caretFor(c,c.raw.indexOf(a[0])));return eosBreak(c,Number(m[1]),undefined,'forced');});
ifG.add('speed <WORD>',(c,a)=>{if(c.f!=='eos')return ok(caretFor(c,c.raw.indexOf(a[0])));const m=a[0].match(/^(\d+)g(?:-(\d))?$/);if(!m)return ok(caretFor(c,c.raw.indexOf(a[0])));const r=Number(m[1]),l=m[2]?Number(m[2]):undefined;
 if(l?(!EOS_LANE.has(r/l)||l>8):!EOS_RATE.has(r))return ok(caretFor(c,c.raw.indexOf(a[0])));return eosBreak(c,r,l,l?'lanes':'bare');});
// ---- stacking (IOS StackWise)
execG.add('show switch',c=>{if(!svlOf(c.d)&&pendOf(c.d)&&!stackOf(c.b,c.d.id)){const mac=fmtMac(macFor(c.d.id,'bridge'),'cisco');return ok([`Switch/Stack Mac Address : ${mac} - Local Mac Address`,'Mac persistency wait time: Indefinite','                                             H/W   Current','Switch#   Role    Mac Address     Priority Version  State','-------------------------------------------------------------------------------------',`*${String(swNum(c.d)).padEnd(8)}Active  ${mac.padEnd(16)}1        V02      Ready`,'',...pendNote(c.d)].join('\n'));}
 if(svlOf(c.d)){const r=svlRt(c);const peer=r?.peer?at(c.b,r.peer):undefined;const mac=(d:Device)=>fmtMac(macFor(d.id,'bridge'),'cisco');
  const role=(d:Device)=>{if(!r)return 'Active';const mine=d.id===c.d.id;const rl=mine?r.role:(r.role==='active'?'standby':'active');return !r.formed&&!mine?(r.dualActive?'Active':'Member'):rl==='standby'?'Standby':'Active';};
  const state=(d:Device)=>{const mine=d.id===c.d.id;if(!r||r.formed)return 'Ready';if(!mine)return r.dualActive?'Ready':'Removed';return r.recovery?'Ready (Recovery)':'Ready';};
  const act=[c.d,...(peer&&r?.formed?[peer]:[])].find(d=>role(d)==='Active')??c.d;const rows=[c.d,...(peer?[peer]:[])].sort((x,y)=>swNum(x)-swNum(y));
  return ok([`Switch/Stack Mac Address : ${mac(act)} - Local Mac Address`,'Mac persistency wait time: Indefinite','                                             H/W   Current','Switch#   Role    Mac Address     Priority Version  State','-------------------------------------------------------------------------------------',...rows.map(d=>`${d.id===c.d.id?'*':' '}${String(swNum(d)).padEnd(8)}${role(d).padEnd(8)}${mac(d).padEnd(16)}${String(svlOf(d)?.priority??1).padEnd(9)}V02      ${state(d)}`),...(r&&!r.formed?['',`% ${r.reason}`]:[]),...(pendNote(c.d).length?['',...pendNote(c.d)]:[])].join('\n'));}
 const st=stackOf(c.b,c.d.id);const ms=st?.members??[{device:c.d.id,number:1,role:'active' as const}];const mac=(id:string)=>fmtMac(portStat(c.b,c.b.devices.find(x=>x.id===id)!,ports(c.b.devices.find(x=>x.id===id)!)[0]).mac,'cisco');
 return ok([`Switch/Stack Mac Address : ${mac(ms[0].device)} - Local Mac Address`,'Mac persistency wait time: Indefinite','                                             H/W   Current','Switch#   Role    Mac Address     Priority Version  State','-------------------------------------------------------------',...ms.map(m=>`${m.device===c.d.id?'*':' '}${String(m.number).padEnd(8)}${(m.role==='active'?'Active':m.role==='standby'?'Standby':'Member').padEnd(8)}${mac(m.device).padEnd(16)}${String(m.role==='active'?15:m.role==='standby'?14:1).padEnd(9)}V01      Ready`)].join('\n'));});
execG.add('show switch stack-ports',c=>{const st=stackOf(c.b,c.d.id);const ms=st?.members??[{device:c.d.id,number:1,role:'active' as const}];const up=(id:string,p:string)=>c.b.cables.some(x=>x.type==='stack-cable'&&((x.a.device===id&&x.a.port===p)||(x.b.device===id&&x.b.port===p)));
 return ok(['  Switch#    Port1       Port2','  -------    -----       -----',...ms.map(m=>`    ${String(m.number).padEnd(9)}${(up(m.device,'Sk1')?'OK':'DOWN').padEnd(12)}${up(m.device,'Sk2')?'OK':'DOWN'}`)].join('\n'));});

function nmOf(c:Ctx){return (p:string)=>c.f==='ios'?S.ifDisplay(c.d,p,false):cliName(c.d,p);}
execG.add('test cable-diagnostics tdr interface <IF>',(c,a)=>ok(`TDR test started on interface ${nmOf(c)(a[0])}\nA TDR test can take a few seconds to run on an interface\nUse 'show cable-diagnostics tdr' to read the TDR results.`));
// Catalyst 9800 IOS-XE Wireless LAN Controller operational & configuration commands
const isWlc=(c:Ctx)=>c.f==='ios'&&/^c9800/i.test(String(c.d.modelKey??''));
execG.add('show wireless summary',c=>{
 if(!isWlc(c))return ok(caretFor(c,5));
 const aps=c.b.devices.filter(x=>x.kind==='ap'&&/^(cw|c9\d|aironet)/i.test(String(x.modelKey??'')));
 const cl=c.b.devices.filter(x=>x.net?.wifi);
 return ok([`Wireless Controller Summary (${pidOf(c.d)})`,'-------------------------------------------------',`Management Interface       : ${Object.values(extOf(c.d).svis??{})[0]?.ip??Object.values(extOf(c.d).ifaces??{})[0]?.ip??'unassigned'}`,`CAPWAP UDP Ports           : 5246 (Control), 5247 (Data)`,`Joined Cisco APs           : ${aps.length}`,`Active Wireless Clients    : ${cl.length}`,`HA SSO State               : Standalone Active`].join('\n'));
});
execG.add('show ap summary',c=>{
 if(!isWlc(c))return ok(caretFor(c,5));
 const aps=c.b.devices.filter(x=>x.kind==='ap'&&/^(cw|c9\d|aironet)/i.test(String(x.modelKey??'')));
 return ok([`Number of APs: ${aps.length}`,'','AP Name              Slots  AP Model         Ethernet MAC       Radio MAC          State        IP Address',...aps.map(a=>`${hostLabel(a).padEnd(21)}3      ${pidOf(a).padEnd(17)}${fmtMac(macFor(a.id,'Cu1'),'cisco').padEnd(19)}${fmtMac(macFor(a.id,'w0'),'cisco').padEnd(19)}Registered   ${a.net?.host?.ip??a.net?.lease?.ip??'0.0.0.0'}`)].join('\n'));
});
execG.add('show wlan summary',c=>{
 if(!isWlc(c))return ok(caretFor(c,5));
 const localWlans=Object.values((extOf(c.d) as {wlcWlans?:Record<string,{id:number;profile:string;ssid:string;vlan:number;security:'open'|'wpa2'|'wpa3';psk?:string;enabled:boolean}>}).wlcWlans??{});
 const apSsids=[...new Map(c.b.devices.filter(x=>x.kind==='ap').flatMap(a=>(a.net?.ssids??[]).map(s=>[s.name,s] as const))).values()];
 const rows=localWlans.length?localWlans.map(w=>`${String(w.id).padEnd(9)}${`${w.profile} / ${w.ssid}`.padEnd(34)}${(w.enabled?'UP':'DOWN').padEnd(10)}VLAN${w.vlan}`):apSsids.map((w,i)=>`${String(i+1).padEnd(9)}${`${w.name} / ${w.name}`.padEnd(34)}UP        VLAN${w.vlan??1}`);
 return ok([`Number of WLANs: ${rows.length}`,'','WLAN ID  Profile Name / SSID               Status    Interface Name',...rows].join('\n'));
});
execG.add('show wireless tag policy summary',c=>!isWlc(c)?ok(caretFor(c,5)):ok('Number of Policy Tags: 1\nPolicy Tag Name                   Description\n--------------------------------  --------------------------------\ndefault-policy-tag                Default Policy Tag'));
execG.add('show wireless tag site summary',c=>!isWlc(c)?ok(caretFor(c,5)):ok('Number of Site Tags: 1\nSite Tag Name                     Description\n--------------------------------  --------------------------------\ndefault-site-tag                  Default Site Tag'));
execG.add('show wireless profile policy summary',c=>!isWlc(c)?ok(caretFor(c,5)):ok('Number of Policy Profiles: 1\nPolicy Profile Name               Status    VLAN\n--------------------------------  --------  --------\ndefault-policy-profile            ENABLED   1'));
for(const mcmd of ['show mobility summary','show wireless mobility summary'] as const)execG.add(mcmd,c=>!isWlc(c)?ok(caretFor(c,5)):ok(`Wireless Mobility Summary (${hostLabel(c.d)})\nMobility Role                   : Mobility Anchor / Controller\nMobility Protocol Port          : 16666\nMobility Group Name             : default`));
type WlcWlan={id:number;profile:string;ssid:string;vlan:number;security:'open'|'wpa2'|'wpa3';psk?:string;enabled:boolean};
const syncWlcToAps=(b:Board,wlc:Device,removedSsid?:string):Board=>{
 const allWls=Object.values((extOf(wlc) as {wlcWlans?:Record<string,WlcWlan>}).wlcWlans??{});
 const managed=new Set([...allWls.map(w=>w.ssid),...(removedSsid?[removedSsid]:[])]);
 const enabledWls=allWls.filter(w=>w.enabled);
 return {...b,devices:b.devices.map(x=>{
  if(!(x.kind==='ap'&&/^(cw|c9\d|aironet)/i.test(String(x.modelKey??''))))return x;
  const prev=x.net?.ssids??[];
  const kept=prev.filter(s=>!managed.has(s.name));
  const next=[...kept,...enabledWls.map(w=>{const old=prev.find(s=>s.name===w.ssid);return {...(old??{}),name:w.ssid,vlan:w.vlan,security:(old?.security?.includes('enterprise')?old.security:w.security),...(w.psk?{psk:w.psk}:{})};})];
  return {...x,net:{...(x.net??{}),ssids:next}} as Device;
 })};
};
const editWlc=(c:Ctx,fn:(w:WlcWlan)=>string|void):R=>{
 const id=String(c.s.cobj??'').slice(5);const n=cloneNet(c.d) as NetExt&{wlcWlans?:Record<string,WlcWlan>};
 const w=n.wlcWlans?.[id];if(!w)return ok('% WLAN profile not found');
 const msg=fn(w);if(typeof msg==='string'&&msg.startsWith('%'))return ok(msg);
 n.saved=false;const b1=patchDevice(c.b,c.d.id,{net:n});return {board:syncWlcToAps(b1,at(b1,c.d.id)!),output:msg||''};
};
confG.add('wlan <WORD> <N> <WORD>',(c,a)=>{
 if(!isWlc(c))return ok(caretFor(c,0));
 const id=a[1],n=cloneNet(c.d) as NetExt&{wlcWlans?:Record<string,WlcWlan>};n.wlcWlans??={};
 n.wlcWlans[id]??={id:+id,profile:a[0],ssid:a[2],vlan:1,security:'wpa2',enabled:false};n.saved=false;
 const b1=patchDevice(c.b,c.d.id,{net:n});return {board:syncWlcToAps(b1,at(b1,c.d.id)!),session:{...c.s,mode:'x',cobj:`wlan:${id}`}};
}).add('no wlan <WORD> <N>',(c,a)=>{if(!isWlc(c))return ok(caretFor(c,3));const n=cloneNet(c.d) as NetExt&{wlcWlans?:Record<string,WlcWlan>};const rem=n.wlcWlans?.[a[1]]?.ssid;delete n.wlcWlans?.[a[1]];const b1=patchDevice(c.b,c.d.id,{net:n});return {board:syncWlcToAps(b1,at(b1,c.d.id)!,rem)};});
xG.add('client vlan <N>',(c,a)=>!String(c.s.cobj??'').startsWith('wlan:')?ok(caretFor(c,0)):editWlc(c,w=>{w.vlan=+a[0];}))
 .add('security wpa psk set-key ascii <N> <WORD>',(c,a)=>!String(c.s.cobj??'').startsWith('wlan:')?ok(caretFor(c,0)):editWlc(c,w=>{if(a[1].length<8)return '% PSK must be at least 8 characters';w.psk=a[1];if(w.security==='open')w.security='wpa2';}))
 .add('security wpa wpa3',c=>!String(c.s.cobj??'').startsWith('wlan:')?ok(caretFor(c,0)):editWlc(c,w=>{w.security='wpa3';}))
 .add('security wpa wpa2',c=>!String(c.s.cobj??'').startsWith('wlan:')?ok(caretFor(c,0)):editWlc(c,w=>{w.security='wpa2';}))
 .add('no security wpa',c=>!String(c.s.cobj??'').startsWith('wlan:')?ok(caretFor(c,0)):editWlc(c,w=>{w.security='open';delete w.psk;}));
execG.add('show wireless client summary',c=>{
 if(!isWlc(c))return ok(caretFor(c,5));
 const assocs=wifiAssociations(c.b),cl=c.b.devices.filter(x=>x.net?.wifi);
 return ok([`Number of Clients: ${cl.length}`,'','MAC Address       AP Name          Status      WLAN  Protocol   Method',
  ...cl.map(x=>{const st=assocs.find(w=>w.client.id===x.id);const apNm=st?.ap?.name??c.b.devices.find(a=>a.id===x.net?.wifi?.ap)?.name??'AP1';const sec=st?.security??'wpa2';const meth=/enterprise/i.test(sec)?'Dot1x':sec==='open'?'Open':'SAE/PSK';return `${fmtMac(macFor(x.id,'Cu1'),'cisco').padEnd(18)}${apNm.slice(0,16).padEnd(17)}${(st?.ap?'Run':'Auth').padEnd(12)}1     11ax(5)    ${meth}`;})].join('\n'));
});

// ---- physical-layer interface settings (FEC, MTU, PoE, storm-control, LLDP/CDP)
function physLines(f:string,c:IfExt):string[]{const L:string[]=[];
 if(c.mtu)L.push(` mtu ${c.mtu}`);
 if(c.fec)L.push(f==='nxos'?` fec ${c.fec==='rs'?'rs-fec':c.fec==='fc'?'fc-fec':c.fec}`:f==='eos'?(c.fec==='off'?' no error-correction encoding':c.fec==='auto'?'':` error-correction encoding ${c.fec==='rs'?'reed-solomon':'fire-code'}`):` fec ${c.fec==='rs'?'cl91':c.fec==='fc'?'cl74':c.fec}`);
 if(c.poe&&f==='ios')L.push(c.poe.mode==='never'?' power inline never':` power inline ${c.poe.mode}${c.poe.max?` max ${Math.round(c.poe.max*1000)}`:''}`);
 for(const k of ['broadcast','multicast','unicast'] as const)if(c.storm?.[k]!==undefined)L.push(` storm-control ${k} level ${c.storm[k]!.toFixed(2)}`);
 if(c.storm?.action)L.push(` storm-control action ${c.storm.action}`);
 if(c.lldp?.tx===false)L.push(' no lldp transmit');if(c.lldp?.rx===false)L.push(' no lldp receive');
 if(c.cdp===false&&f==='ios')L.push(' no cdp enable');
 return L.filter(Boolean);}
const phys=(c:Ctx,fn:(x:IfExt,p:string)=>string|void)=>edit(c,n=>{for(const p of targets(c)){const r=fn(ifx(n,p),p);if(typeof r==='string')return r;}});
const fecOk=(c:Ctx)=>targets(c).every(p=>portMedium(c.d,p)==='fiber'&&(portStat(c.b,c.d,p).speed>=25000||/QSFP|SFP28|OSFP/.test(String(portStat(c.b,c.d,p).connector))));
const fecSet=(v:'rs'|'fc'|'off'|'auto')=>(c:Ctx)=>!fecOk(c)?ok(`% FEC is only configurable on 25G/50G/100G ports (${targets(c).map(p=>cliName(c.d,p)).join(', ')} ${portMedium(c.d,targets(c)[0])==='fiber'?'is 10G or slower':'is BASE-T'}).`):phys(c,x=>{if(v==='auto')delete x.fec;else x.fec=v;});
for(const [kw,v] of [['cl91','rs'],['cl108','rs'],['rs','rs'],['cl74','fc'],['off','off'],['auto','auto']] as const)ifG.add(`fec ${kw}`,c=>c.f==='ios'?fecSet(v)(c):ok(caretFor(c,c.raw.indexOf(kw))));
for(const [kw,v] of [['rs-fec','rs'],['fc-fec','fc'],['off','off'],['auto','auto']] as const)ifG.add(`fec ${kw}`,c=>c.f==='nxos'?fecSet(v)(c):ok(caretFor(c,c.raw.indexOf(kw))));
ifG.add('no fec',c=>phys(c,x=>{delete x.fec;}));
for(const [kw,v] of [['reed-solomon','rs'],['fire-code','fc']] as const)ifG.add(`error-correction encoding ${kw}`,c=>c.f==='eos'?fecSet(v)(c):ok(caretFor(c,0)));
ifG.add('no error-correction encoding',c=>c.f==='eos'?fecSet('off')(c):ok(caretFor(c,3))).add('default error-correction encoding',c=>phys(c,x=>{delete x.fec;}));
const poeOk=(c:Ctx)=>c.f==='ios'&&Boolean(poeSummary(c.b,c.d))&&targets(c).every(p=>portMedium(c.d,p)!=='fiber');
for(const m of ['auto','static'] as const){ifG.add(`power inline ${m}`,c=>poeOk(c)?phys(c,x=>{x.poe={mode:m};}):ok(caretFor(c,c.raw.indexOf('power'))));
 ifG.add(`power inline ${m} max <N>`,(c,a)=>{const mw=Number(a[0]);if(!poeOk(c))return ok(caretFor(c,c.raw.indexOf('power')));if(mw<4000||mw>90000)return ok('% Power value must be between 4000 and 90000 milliwatts');return phys(c,x=>{x.poe={mode:m,max:mw/1000};});});}
/* Arista 720XP / 722XP: `poe priority …` / `poe disabled` */
const poeEos=(c:Ctx)=>c.f==='eos'&&Boolean(poeSummary(c.b,c.d))&&targets(c).every(p=>portMedium(c.d,p)!=='fiber');
for(const pr of ['critical','high','medium','low'])ifG.add(`poe priority ${pr}`,c=>poeEos(c)?phys(c,x=>{x.poe={mode:'auto'};}):ok(caretFor(c,c.raw.indexOf('poe'))));
ifG.add('poe disabled',c=>poeEos(c)?phys(c,x=>{x.poe={mode:'never'};}):ok(caretFor(c,c.raw.indexOf('poe')))).add('no poe disabled',c=>poeEos(c)?phys(c,x=>{x.poe={mode:'auto'};}):ok(caretFor(c,c.raw.indexOf('poe'))));
ifG.add('power inline never',c=>poeOk(c)?phys(c,x=>{x.poe={mode:'never'};}):ok(caretFor(c,c.raw.indexOf('power')))).add('no power inline',c=>phys(c,x=>{delete x.poe;}));
for(const k of ['broadcast','multicast','unicast'] as const){ifG.add(`storm-control ${k} level <WORD>`,(c,a)=>{const v=Number(a[0]);if(!(v>=0&&v<=100))return ok(caretFor(c,c.raw.indexOf(a[0])));return phys(c,x=>{x.storm={...x.storm,[k]:v};});});
 ifG.add(`storm-control ${k} level <WORD> <WORD>`,(c,a)=>{const v=Number(a[0]);if(!(v>=0&&v<=100))return ok(caretFor(c,c.raw.indexOf(a[0])));return phys(c,x=>{x.storm={...x.storm,[k]:v};});});
 ifG.add(`no storm-control ${k} level`,c=>phys(c,x=>{if(x.storm)delete x.storm[k];}));}
for(const a of ['shutdown','trap'] as const)ifG.add(`storm-control action ${a}`,c=>phys(c,x=>{x.storm={...x.storm,action:a};}));
for(const k of ['transmit','receive'] as const){ifG.add(`lldp ${k}`,c=>phys(c,x=>{x.lldp={...x.lldp,[k==='transmit'?'tx':'rx']:true};if(x.lldp.tx!==false&&x.lldp.rx!==false)delete x.lldp;}));ifG.add(`no lldp ${k}`,c=>phys(c,x=>{x.lldp={...x.lldp,[k==='transmit'?'tx':'rx']:false};}));}
ifG.add('cdp enable',c=>phys(c,x=>{delete x.cdp;})).add('no cdp enable',c=>c.f==='ios'?phys(c,x=>{x.cdp=false;}):ok(caretFor(c,3)));
confG.add('lldp run',c=>edit(c,n=>{(n as NetExt&{lldpRun?:boolean}).lldpRun=true;})).add('no lldp run',c=>edit(c,n=>{(n as NetExt&{lldpRun?:boolean}).lldpRun=false;}));
confG.add('cdp enable',c=>c.f!=='nxos'?ok(caretFor(c,4)):edit(c,n=>{delete (n as NetExt&{cdpRun?:boolean}).cdpRun;})).add('no cdp enable',c=>c.f!=='nxos'?ok(caretFor(c,7)):edit(c,n=>{(n as NetExt&{cdpRun?:boolean}).cdpRun=false;})); /* NX-OS global CDP */
confG.add('cdp run',c=>edit(c,n=>{delete (n as NetExt&{cdpRun?:boolean}).cdpRun;})).add('no cdp run',c=>edit(c,n=>{(n as NetExt&{cdpRun?:boolean}).cdpRun=false;}));
// ---- v34: IPv6, OSPFv3, RIP/RIPng, EIGRP, OSPF redistribution/areas (src/cli/v34.ts)
const V34A:V34Api={confG,ifG,execG,xG,rtrG,edit,ok,caretFor,targets,ifc,sviKey,goto,cfgI,extOf,cliName,longIf,resolveIf,ports,linkUp,classful:(ip:string)=>{const o=Number(ip.split('.')[0]);const l=o<128?8:o<192?16:24;return netOf(ip,len2mask(l));},isIp,netOf,maskToWild:(m:string)=>m.split('.').map(x=>255-Number(x)).join('.')} as V34Api;
registerV34(V34A);
const L2A:L2Api={resolveRange:(d:Device,t:string)=>resolveRange(d,t).ports,confG,ifG,execG,xG,vlanG,edit,ok,caretFor,targets,ifc,sviKey,goto,cfgI,extOf,cliName,longIf,resolveIf,ports,linkUp,isIp,expandVlans:S.expandVlans,compress:S.compressVlans,fmtMac} as L2Api;
registerL2(L2A);registerPbr(L2A);
// ---- v45: BGP traffic engineering (src/cli/deep45bgp.ts)
const DA:DeepApi={...L2A,bgpG,rtrG,netOf,len2mask,mask2len} as DeepApi;registerDeepBgp(DA);registerDeepVrf(DA);registerDeepNacMc(DA);registerIsisBfd(DA);registerSaveCfg({...L2A,runningConfig} as never); /* v45 MOP restore points (src/cli/savecfg.ts) */
{const pe=(xG.parse('exit') as {kind:string;run?:(c:Ctx,a:string[])=>R}).run,pns=(xG.parse('no shutdown') as {kind:string;run?:(c:Ctx,a:string[])=>R}).run,ps=(xG.parse('shutdown') as {kind:string;run?:(c:Ctx,a:string[])=>R}).run;
 xG.add('exit',(c,a)=>/^(wlan|vpc):/.test(String(c.s.cobj??''))?goto(c,'config'):pe?pe(c,a):goto(c,'config'))
  .add('no shutdown',(c,a)=>String(c.s.cobj??'').startsWith('wlan:')?editWlc(c,w=>{w.enabled=true;}):pns?pns(c,a):ok(caretFor(c,0)))
  .add('shutdown',(c,a)=>String(c.s.cobj??'').startsWith('wlan:')?editWlc(c,w=>{w.enabled=false;}):ps?ps(c,a):ok(caretFor(c,0)));}
/** NX-OS: every feature the rendered configuration depends on gets its `feature …` line (replaying `show run` on a fresh switch
    must not refuse hsrp / vrrp / interface vlan / LACP / vPC / BGP / OSPF / PIM … lines) */
const NX_FEAT:[RegExp,string][]=[[/^router bgp\b/,'bgp'],[/^router ospf\b|^\s+ip router ospf\b/,'ospf'],[/^router eigrp\b|^\s+ip router eigrp\b/,'eigrp'],[/^\s+hsrp \d+/,'hsrp'],[/^\s+vrrp \d+/,'vrrp'],
 [/^interface [Vv]lan\d+/,'interface-vlan'],[/^\s+channel-group \d+ mode (active|passive)/,'lacp'],[/^vpc domain\b|^\s+vpc (peer-link|\d+)\b/,'vpc'],[/^\s+ip pim sparse-mode|^ip pim rp-address/,'pim'],
 [/^interface nve\d+/,'nv overlay'],[/^\s+vn-segment \d+/,'vn-segment-vlan-based'],[/^\s+dot1x\b|^dot1x\b/,'dot1x'],[/^mpls ldp configuration|^\s+mpls ip$/,'mpls ldp'],[/^\s+ip dhcp relay address|^ip dhcp relay\b/,'dhcp'],[/^\s+bfd\b|^bfd\b/,'bfd'],[/^\s+udld\b/,'udld'],[/^\s+lldp\b|^lldp\b/,'lldp']];
function nxFeatureLines(L:string[]){const have=new Set(L.filter(l=>/^feature /.test(l)).map(l=>l.slice(8)));const need:string[]=[];
 for(const l of L)for(const [re,f] of NX_FEAT)if(re.test(l)&&!have.has(f)&&!need.includes(f))need.push(f);if(!need.length)return;
 const last=L.reduce((k,l,i)=>/^feature /.test(l)?i:k,-1);const at=last>=0?last+1:Math.max(0,L.findIndex(l=>/^hostname /.test(l))+1);
 const all=[...have,...need].sort((a,b)=>a.localeCompare(b));const start=last>=0?L.findIndex(l=>/^feature /.test(l)):at;if(last>=0)L.splice(start,last-start+1,...all.map(x=>`feature ${x}`));else L.splice(at,0,...all.map(x=>`feature ${x}`));}
/** NX-OS running-config spells the shared model the NX-OS way (no enable secret / privilege levels / ip ssh version / pvst) */
function nxosSyntax(L:string[]){for(let i=L.length-1;i>=0;i--){const l=L[i];let m:RegExpMatchArray|null;
 if((m=l.match(/^ip domain name (\S+)$/)))L[i]=`ip domain-name ${m[1]}`;
 else if((m=l.match(/^username (\S+)(?: privilege (\d+))? (?:secret|password)(?: (\d+))? (\S+)$/))){const role=Number(m[2]??1)>=15?'network-admin':'network-operator';L[i]=m[3]&&m[3]!=='0'?`username ${m[1]} password 5 ${m[4]}  role ${role}`:`username ${m[1]} password ${m[4]} role ${role}`;}
 else if(/^spanning-tree mode pvst$/.test(l))L[i]='spanning-tree mode rapid-pvst'; /* NX-OS has Rapid PVST+ (default) and MST only */
 else if(/^(ip ssh version \d|enable (secret|password) .*|service password-encryption)$/.test(l))L.splice(i,1);}}
/** IOS-only configuration lines and their NX-OS equivalents (regex, tip, token index of the caret) */
const EOS_IOS_ONLY:[RegExp,string,number?][]=[
 [/^ip ssh version\b/,'EOS runs SSHv2 by default — SSH settings live under `management ssh` (e.g. `management ssh` / `idle-timeout 60`).',1],
 [/^crypto key generate rsa\b/,'EOS creates its SSH host key automatically — nothing to generate; use `management ssh` for SSH settings.',0],
 [/^ip domain[- ]?name\b|^ip domain name\b/,'EOS sets the DNS domain with `dns domain <name>`.',1],
 [/^ip domain-lookup\b|^no ip domain-lookup\b/,'EOS uses `ip name-server` / `dns domain`; name lookup has no on/off switch.',0],
 [/^line vty\b/,'EOS has no line vty: SSH access is set under `management ssh`, user login under `aaa authentication login`.',0]];
const NX_IOS_ONLY:[RegExp,string,number?][]=[
 [/^logging host\b/,'NX-OS spells it `logging server <address> [severity 0-7] [use-vrf management]`.',1],
 [/^enable (secret|password)\b/,'NX-OS has no enable password — access is role-based: `username <name> password <pw> role network-admin`.',0],
 [/^username \S+ privilege \d+\b/,'NX-OS uses roles, not privilege levels: `username <name> password <pw> role network-admin` (or network-operator).',2],
 [/^username \S+ secret\b/,'On NX-OS: `username <name> password <pw> role network-admin` (stored as a type-5 hash automatically).',2],
 [/^ip ssh version\b/,'NX-OS runs SSHv2 only: `feature ssh` (enabled by default) and `ssh key rsa 2048`.',1],
 [/^crypto key generate rsa\b/,'On NX-OS: `ssh key rsa 2048` (with `no feature ssh` first if a key exists), then `feature ssh`.',0],
 [/^ip domain name\b/,'NX-OS spells it `ip domain-name <name>`.',2],
 [/^spanning-tree mode (pvst|mstp)$/,'NX-OS supports `spanning-tree mode rapid-pvst` (default) or `spanning-tree mode mst`.',2],
 [/^service password-encryption$/,'NX-OS always stores passwords encrypted — no command needed.',0]]; /* IOS `standby` on NX-OS: refused in the interface grammar; the guided recovery prints the `hsrp` equivalent */
/** Real IOS features Network Atlas does not model: refused honestly instead of a misleading "did you mean". */
const NOT_SIM:[RegExp,string][]=[[/^ip nbar\b/,'NBAR deep packet inspection'],[/^(ipv6 multicast-routing|ip msdp|ip pim (bsr|autorp|send-rp))\b/,'IPv6 multicast / MSDP / BSR / Auto-RP (static RP PIM-SM is simulated)'],
 [/^(mpls traffic-eng|mpls te|segment-routing)\b/,'MPLS traffic engineering / segment routing (LDP + L3VPN are simulated)'],[/^(zone security|zone-pair|zone-member|ip inspect)\b/,'IOS zone-based firewall / CBAC (use a firewall device or ACLs)'],
 [/^(ip nhrp|tunnel mode gre multipoint|crypto isakmp profile .* dmvpn)\b/,'DMVPN / NHRP'],[/^(ipv6 nat|nat64)\b/,'NAT64 / IPv6 NAT'],[/^(telephony-service|ephone|ephone-dn|dial-peer|voice)\b/,'CME / IP telephony'],[/^(frame-relay|encapsulation frame-relay)\b/,'Frame Relay'],[/^(ip wccp|ip sla responder)\b/,'WCCP / IP SLA responder'],[/^(crypto pki|crypto ca)\b/,'PKI certificate enrolment'],[/^(ip dhcp relay information|ip dhcp-client)\b/,'DHCP relay information / DHCP client options'],[/^(ip mobile|lisp|otv)\b/,'Mobile IP / LISP / OTV'],[/^(spanning-tree uplinkfast|spanning-tree backbonefast)\b/,'UplinkFast/BackboneFast (rapid-pvst converges without them)']];
function notSimulated(line:string):string|undefined{for(const [re,f] of NOT_SIM)if(re.test(line))return f;return undefined;}
/** Console line AAA (aaa new-model): the list on `line con 0` (`login authentication LIST`) or the `default` login list; undefined = no AAA login on the console. */
export function consoleAuthList(d:Device):string|undefined{const f=flavorOf(d);if(f!=='ios'&&f!=='eos'&&f!=='nxos')return undefined;const n=extOf(d) as NetExt&{aaa?:{newModel?:boolean;login?:Record<string,string[]>};conAuthList?:string};if(!n.aaa?.newModel)return undefined;
 const l=n.conAuthList??'default';return n.aaa.login?.[l]?l:undefined;}
/** Authenticate a console login through the engine (rt.aaaLogin 'console'); without it, walk the method list locally (local / enable / line / none; server groups unreachable). */
function consoleAaa(b:Board,d:Device,user:string,pw:string,rt?:NetRuntime):{ok:boolean;priv:number;events?:SimEvent[]}{const n=extOf(d) as NetExt&{aaa?:{login?:Record<string,string[]>}};const u=(n.users??[]).find(x=>x.name===user);const priv=u?.privilege??1;
 const f=(rt as unknown as {aaaLogin?:(b:Board,dev:string,u:string,p:string,line?:'vty'|'console')=>{ok:boolean;events:SimEvent[]}})?.aaaLogin;
 if(f){const r=f.call(rt,b,d.id,user,pw,'console');return {ok:r.ok,priv,events:r.events};}
 for(const m of n.aaa?.login?.[consoleAuthList(d)??'default']??[]){if(m==='local'){return {ok:secretOk(u as never,pw),priv};}if(m==='none')return {ok:true,priv:1};if(m==='enable')return {ok:pw===(n.enableSecret??n.enablePassword),priv:1};if(m==='line')return {ok:pw===n.lines?.con?.password,priv:1};}
 return {ok:false,priv};}
/** start a reload now (after `install … activate`, `install all`, …): the lines before the boot log, then the boot, then the prompt */
export function reloadResult(c:Ctx,pre:string[]):CliResult{const r=doReload(c.b,c.d);const nd=at(r.board,c.d.id)!;const lines=[...pre,'',...r.lines];return {board:r.board,session:{mode:'user',port:'',history:c.s.history,...(needsSetup(nd)?{setup:{step:0,vals:{},wait:true}}:{})} as CliSession,output:lines.join('\n'),stream:{lines,ms:Math.round(4500/lines.length)}};}
const FWA:FwApi={confG,execG,edit,ok,caretFor,reloadResult:(c,pre)=>reloadResult(c,pre)} as FwApi;
registerFw(FWA);
/** the messages a device logged while it came up (they sit in the log buffer from boot): restart, links that came up,
    the startup-config load — consistent with what is cabled and enabled now */
function bootSyslog(b:Board,d:Device):string[]{if(flavorOf(d)!=='ios')return [];const up=ports(d).filter(p=>p!=='Mgmt0'&&!/^Sk\d/.test(p)&&!d.disabled.includes(p)&&portStat(b,d,p).state==='up');const ver=runningImage(d);
 const L=[`%SYS-5-RESTART: System restarted --`,`Cisco IOS Software [${ver?.codename??'Dublin'}], ${ver?.platform??'Catalyst L3 Switch Software (CAT9K_IOSXE)'}, Version ${shortVer(ver?.version??'17.12.04')}, RELEASE SOFTWARE (fc5)`,'%SYS-6-BOOTTIME: Time taken to reboot after reload =  210 seconds',`%SYS-5-CONFIG_P: Configured programmatically by process iosp_vty_100001_dmi_nesd from console as vty0`];
 for(const p of up)L.push(`%LINK-3-UPDOWN: Interface ${longIf(d,p)}, changed state to up`);for(const p of up)L.push(`%LINEPROTO-5-UPDOWN: Line protocol on Interface ${longIf(d,p)}, changed state to up`);
 for(const [k,sv] of Object.entries(extOf(d).svis??{}))if(!sv.shutdown&&sv.ip)L.push(`%LINEPROTO-5-UPDOWN: Line protocol on Interface Vlan${k}, changed state to up`);
 return L;}
/** NX-OS running-config header: the running image's version and BIOS (src/cli/firmware.ts) */
function nxVer(d:Device):string{return runningImage(d)?.version??'10.3(4a)';}
function nxBios(d:Device):string{return String(runningImage(d)?.rom??'05.47').replace(/^v/,'');}
const PRIV15_SHOW=/^show (running-config|startup-config|archive|tech-support|debugging|crypto (key|pki)|aaa|configuration|history all|parser|privilege|install|platform software|file|flash|bootflash|dir|boot|vtp password|snmp (community|user)|ip ssh client)/;
function userShowAsExec(line:string):boolean{if(!/^sh(o(w)?)?\s/i.test(line))return false;let full='';try{full=execG.expand(line);}catch{return false;}if(!full||PRIV15_SHOW.test(full))return false;return execG.parse(line).kind==='ok';}

/* the engine's syslog ring and event stream stamp lines with this device clock (one clock source) */
import {registerClock} from '../net/hooks.ts';
registerClock({now:deviceNow,stamp:syslogStamp});
