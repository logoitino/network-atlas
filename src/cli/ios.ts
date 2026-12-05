/* Cisco IOS-XE / NX-OS / Arista EOS command line (Packet Tracer-style behaviour). */
import {medium,ports,type Board,type Device,type PortProfile} from '../board.ts';
import {portOptic,portTransceiverLabel,linkDetail,type OpticKind} from '../hardware.ts';
import {cableLabel,cableMaterial} from '../board.ts';
import {endpointConnectorText,portSupportsSfp28Dac} from '../physicalPorts.ts';
import {diagnosePath,portProfile,type Hop} from '../switching.ts';
import {stackChain} from '../stacking.ts';
import {portStat,poeSummary,fmtMac,hash} from '../portTelemetry.ts';
import type {NetRuntime,SimEvent} from '../net/types.ts';
import {Grammar,ARGS,type Arg,type ParseResult} from './parser.ts';
import {type IfExt,orderedPorts,cliName,longIf,resolveIf,resolveRange,cloneNet,extOf,patchDevice,flavorOf,hostLabel,isMask,netOf,mask2len,inSubnet,ip2n,n2ip,isIp,hopsFrom,pingTally,cableOn,at,deviceModelLabel,type NetExt,type Flavor} from './common.ts';
import * as S from './show.ts';
import {typeCol} from './show.ts';

export type CliMode='user'|'exec'|'config'|'if'|'if-range'|'subif'|'svi'|'loop'|'po'|'acl'|'vlan'|'router'|'dhcp'|'line';
export type CliSession={mode:CliMode;port:string;ports?:string[];sub?:string;vlan?:number;vlans?:number[];pool?:string;line?:'con'|'vty';history?:string[];confirm?:'reload'|'password';tries?:number;acl?:string;aclKind?:'standard'|'extended';candidate?:string[]};
export type CliResult={board:Board;session:CliSession;output:string;trace?:{links:string[];hops:Hop[];message:string};events?:SimEvent[]};
type Ctx={b:Board;d:Device;s:CliSession;rt?:NetRuntime;raw:string;f:Flavor};
type R={board?:Board;session?:CliSession;output?:string;trace?:CliResult['trace'];events?:SimEvent[]};

const HELP:Record<string,string>={
 show:'Show running system information',enable:'Turn on privileged commands',disable:'Turn off privileged commands',configure:'Enter configuration mode',terminal:'Configure from the terminal',exit:'Exit from the EXEC',end:'Exit from configure mode',ping:'Send echo messages',traceroute:'Trace route to destination',copy:'Copy from one file to another',write:'Write running configuration to memory, network, or terminal',reload:'Halt and perform a cold restart',clear:'Reset functions',erase:'Erase a filesystem',
 'running-config':'Current operating configuration','startup-config':'Contents of startup configuration',ip:'IP information',interface:'Select an interface to configure',interfaces:'Interface status and configuration',brief:'Brief summary of IP status and configuration',route:'IP routing table',arp:'ARP table',mac:'MAC configuration','mac-address-table':'MAC forwarding table','address-table':'MAC forwarding table',vlan:'VTP VLAN status',status:'Show interface line status',trunk:'Show interface trunk information',transceiver:'Show interface transceiver',detail:'Show detailed information','spanning-tree':'Spanning tree topology',ospf:'OSPF information',neighbor:'Neighbor list',dhcp:'Show items in the DHCP database',binding:'DHCP address bindings',pool:'DHCP pools information',cdp:'CDP information',lldp:'LLDP information',neighbors:'neighbor entries',version:'System hardware and software status',inventory:'Show the physical inventory',environment:'Environmental monitoring',power:'Show power information',inline:'Inline power information',clock:'Display the system clock',history:'Display the session command history',stack:'Stack topology',protocols:'IP routing protocol process parameters and statistics',
 hostname:'Set system\'s network name',secret:'Assign the privileged level secret',password:'Assign the terminal connection password',banner:'Define a login banner',motd:'Set Message of the Day banner',name:'Ascii name of the VLAN',range:'interface range command',routing:'Enable IP routing',router:'Enable a routing process',network:'Enable routing on an IP network',area:'Set the OSPF area ID','router-id':'router-id for this OSPF process','passive-interface':'Suppress routing updates on an interface','default-router':'Default routers','dns-server':'DNS servers','excluded-address':'Prevent DHCP from assigning certain addresses',mode:'Set the interface mode',priority:'Set the bridge priority for the spanning tree',portfast:'Spanning tree portfast options',bpduguard:'Don\'t accept BPDUs on this interface',line:'Configure a terminal line',console:'Primary terminal line',vty:'Virtual terminal',login:'Enable password checking',transport:'Define transport protocols for line',input:'Define which protocols to use when connecting to the terminal server',description:'Interface specific description',shutdown:'Shutdown the selected interface',no:'Negate a command or set its defaults',speed:'Configure speed operation.',duplex:'Configure duplex operation.',switchport:'Set switching mode characteristics',access:'Set access mode characteristics of the interface',allowed:'Set allowed VLAN characteristics when interface is in trunking mode',native:'Set trunking native characteristics when interface is in trunking mode',add:'add VLANs to the current list',remove:'remove VLANs from the current list',all:'all VLANs',address:'Set the IP address of an interface','helper-address':'Specify a destination address for UDP broadcasts',encapsulation:'Set encapsulation type for an interface',dot1q:'IEEE 802.1Q Virtual LAN',do:'To run exec commands in config mode',memory:'Write to NV memory',repeat:'specify repeat count',feature:'Enable a feature',cost:'Interface cost',
 'cable-test':'Run a simulated TDR cable test',default:'default',full:'Force full duplex operation',half:'Force half-duplex operation',auto:'Enable AUTO duplex configuration',rapid:'',pvst:'Per-Vlan spanning tree mode','rapid-pvst':'Per-Vlan rapid spanning tree mode',enablekw:'',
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
 if(/^(po|port|port-|port-c\w*)$/i.test(t[i])&&/^\d+$/.test(t[i+1]??''))return {tokens:2,value:'Port-channel'+t[i+1]};
 if(/^(lo|loo|loop|loopb|loopba|loopbac|loopback)$/i.test(t[i])&&/^\d+$/.test(t[i+1]??''))return {tokens:2,value:'Loopback'+t[i+1]};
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
const members=(d:Device,id:number)=>ports(d).filter(p=>(extOf(d).ifaces?.[p] as IfExt|undefined)?.channelGroup?.id===id);
const isSw=(d:Device)=>d.kind==='switch';
const goto=(c:Ctx,mode:CliMode,extra:Partial<CliSession>={}):R=>({session:{mode,port:'',history:c.s.history,...extra}});
const needSwitchport=(c:Ctx,p:string)=>!isSw(c.d)||extOf(c.d).ifaces?.[p]?.routed;
function setProfiles(c:Ctx,fn:(cur:PortProfile,p:string)=>PortProfile|string):R{
 const pp={...(c.d.portProfiles??{})};
 for(const p of targets(c)){if(needSwitchport(c,p))return ok(isSw(c.d)?'% Command rejected: interface is not a switchport. Use "switchport" first.':caretFor(c,0));const r=fn(portProfile(c.d,p),p);if(typeof r==='string')return ok(r);pp[p]=r;}
 const n=cloneNet(c.d);n.saved=false;return {board:patchDevice(c.b,c.d.id,{portProfiles:pp,net:n})};
}
const caretFor=(c:Ctx,pos:number)=>caret(prompt(c.d,c.s),pos);
const ensureVlan=(n:NetExt,v:number)=>{n.vlans??={};if(!n.vlans[String(v)]){n.vlans[String(v)]=`VLAN${String(v).padStart(4,'0')}`;return true;}return false;};
const needFeature=(c:Ctx,feat:string,pos=0)=>c.f==='nxos'&&!(extOf(c.d).features??[]).includes(feat)?caret(prompt(c.d,c.s),pos,'% Invalid command at \'^\' marker.'):'';
function syncExcluded(n:NetExt){
 for(const pool of n.dhcpPools??[]){const ex:string[]=[];for(const e of n.dhcpExcluded??[]){const [a,z]=e.split('-');for(let x=ip2n(a);x<=ip2n(z??a)&&ex.length<512;x++){const ip=n2ip(x);if(pool.network&&pool.mask&&inSubnet(ip,pool.network,pool.mask))ex.push(ip);}}pool.excluded=ex.length?ex:undefined;}
}

export function prompt(d:Device,s:CliSession):string{
 const h=flavorOf(d)==='nxos'&&!d.name?'switch':hostLabel(d);
 const sub:Record<CliMode,string>={user:'>',exec:'#',config:'(config)#',if:'(config-if)#','if-range':'(config-if-range)#',subif:'(config-subif)#',svi:'(config-if)#',loop:'(config-if)#',po:'(config-if)#',acl:s.aclKind==='extended'?'(config-ext-nacl)#':'(config-std-nacl)#',vlan:'(config-vlan)#',router:'(config-router)#',dhcp:'(dhcp-config)#',line:'(config-line)#'};
 if(flavorOf(d)==='eos'&&s.mode==='if')return `${h}(config-if-${cliName(d,s.port).replace('Ethernet','Et')})#`;
 return h+sub[s.mode];
}

// ------------------------------------------------------------------ running-config
export function runningConfig(d:Device):string{
 const n=extOf(d),f=flavorOf(d),L:string[]=[];
 const intro=f==='nxos'?['!Command: show running-config',`!Running configuration last done at: ${new Date().toUTCString()}`,'','version 10.3(3) Bios:version 05.47',`hostname ${hostLabel(d)}`,...(n.features??[]).map(x=>`feature ${x}`),'']:f==='eos'?['! Command: show running-config',`! device: ${hostLabel(d)} (${deviceModelLabel(d)}, EOS-4.31.2F)`,'!',`hostname ${hostLabel(d)}`,'!']:['Building configuration...','','Current configuration : ####','!','version 17.9','service timestamps debug datetime msec','service timestamps log datetime msec',n.servicePwEnc?'service password-encryption':'no service password-encryption','!',`hostname ${hostLabel(d)}`,'!'];
 L.push(...intro);
 if(n.enableSecret)L.push(`enable secret 9 $9$${(hash(n.enableSecret)>>>0).toString(36)}$${(hash(n.enableSecret+'s')>>>0).toString(36)}${(hash('x'+n.enableSecret)>>>0).toString(36)}`);
 if(n.enablePassword)L.push(`enable password ${n.servicePwEnc?'7 '+(hash(n.enablePassword)>>>0).toString(16).toUpperCase():n.enablePassword}`);
 if(f==='ios')L.push('!','no aaa new-model');
 if(n.ipRouting&&isSw(d)&&f!=='nxos')L.push('ip routing');
 if(n.noDomainLookup)L.push('no ip domain lookup');if(n.domain)L.push(`ip domain name ${n.domain}`);
 for(const e of n.dhcpExcluded??[])L.push(`ip dhcp excluded-address ${e.replace('-',' ')}`);
 for(const p of n.dhcpPools??[]){L.push('!',`ip dhcp pool ${p.name}`);if(p.network)L.push(` network ${p.network} ${p.mask}`);if(p.gateway)L.push(` default-router ${p.gateway}`);if(p.dns)L.push(` dns-server ${p.dns}`);}
 L.push('!');
 if(isSw(d)){L.push(`spanning-tree mode ${n.stp?.mode??(f==='eos'?'mstp':f==='ios'?'rapid-pvst':'pvst')}`,'spanning-tree extend system-id');for(const v of ((n.stp??{}) as {disabledVlans?:number[]}).disabledVlans??[])L.push(`no spanning-tree vlan ${v}`);for(const [v,p] of Object.entries(n.stpVlan??{}))L.push(`spanning-tree vlan ${v} priority ${p}`);L.push('!');
  for(const [v,nm] of Object.entries(n.vlans??{}).sort((a,b)=>Number(a[0])-Number(b[0]))){L.push(`vlan ${v}`,` name ${nm}`,'!');}}
 for(const p of ports(d)){
  const c=n.ifaces?.[p]??{},pf=d.portProfiles?.[p];
  L.push(`interface ${f==='ios'?longIf(d,p):cliName(d,p)}`);
  if(c.description)L.push(` description ${c.description}`);
  if(isSw(d)&&!c.routed){
   if(f==='nxos')L.push(' switchport');
   if(pf?.mode==='access'){if(pf.vlan!==1)L.push(` switchport access vlan ${pf.vlan}`);L.push(' switchport mode access');}
   if(pf?.mode==='trunk'){if(c.nativeVlan&&c.nativeVlan!==1)L.push(` switchport trunk native vlan ${c.nativeVlan}`);L.push(` switchport trunk allowed vlan ${S.compressVlans(pf.allowed)}`,' switchport mode trunk');}
  }else if(isSw(d))L.push(' no switchport');
  if(c.ip)L.push(f==='nxos'||f==='eos'?` ip address ${c.ip}/${mask2len(c.mask!)}`:` ip address ${c.ip} ${c.mask}`);else if(!isSw(d)||c.routed)L.push(' no ip address');
  for(const h of n.helpers?.[p]??[])L.push(` ip helper-address ${h}`);
  if(c.ospfCost)L.push(` ip ospf cost ${c.ospfCost}`);
  if(c.speed&&c.speed!=='auto')L.push(` speed ${c.speed}`);if(c.duplex&&c.duplex!=='auto')L.push(` duplex ${c.duplex}`);
  if(c.portfast)L.push(' spanning-tree portfast');if(c.bpduguard)L.push(' spanning-tree bpduguard enable');
  if(medium(p)==='fiber'&&d.optics?.[p])L.push(` transceiver ${String(portOptic(d,p)).toLowerCase()}`);
  if(d.disabled.includes(p))L.push(' shutdown');else if(f==='nxos')L.push(' no shutdown');
  L.push('!');
  for(const [k,s] of Object.entries(c.sub??{}))L.push(`interface ${f==='ios'?longIf(d,p):cliName(d,p)}.${k}`,` encapsulation dot1Q ${s.vlan}`,...(s.ip?[` ip address ${s.ip} ${s.mask}`]:[]),'!');
 }
 for(const [k,l] of Object.entries(n.loopbacks??{}).sort((a,b)=>Number(a[0])-Number(b[0]))){L.push(`interface ${f==='nxos'?'loopback':'Loopback'}${k}`);if(l.description)L.push(` description ${l.description}`);L.push(l.ip?(f==='ios'?` ip address ${l.ip} ${l.mask}`:` ip address ${l.ip}/${mask2len(l.mask)}`):' no ip address');if(l.shutdown)L.push(' shutdown');L.push('!');}
 if(isSw(d)){const svis={...(n.svis??{})};if(f==='ios'&&!svis['1'])svis['1']={shutdown:true};
  for(const [v,s] of Object.entries(svis).sort((a,b)=>Number(a[0])-Number(b[0]))){L.push(`interface ${f==='nxos'?'vlan':'Vlan'}${v}`);if(s.description)L.push(` description ${s.description}`);L.push(s.ip?(f==='ios'?` ip address ${s.ip} ${s.mask}`:` ip address ${s.ip}/${mask2len(s.mask!)}`):' no ip address');for(const h of n.helpers?.['Vlan'+v]??[])L.push(` ip helper-address ${h}`);if(s.shutdown)L.push(' shutdown');else if(f==='nxos')L.push(' no shutdown');L.push('!');}}
 if(n.ospf){L.push(`router ospf ${n.ospf.pid}`);if(n.ospf.routerId)L.push(` router-id ${n.ospf.routerId}`);for(const p of n.ospf.passive??[])L.push(` passive-interface ${ports(d).includes(p)?(f==='ios'?longIf(d,p):cliName(d,p)):p}`);for(const x of n.ospf.networks)L.push(` network ${x.net} ${x.wildcard} area ${x.area}`);L.push('!');}
 if(f==='ios')L.push('ip forward-protocol nd','ip http server','ip http secure-server');
 for(const r of n.routes??[])L.push(f==='ios'?`ip route ${r.prefix} ${r.mask} ${r.nextHop}${r.ad&&r.ad!==1?' '+r.ad:''}`:`ip route ${r.prefix}/${mask2len(r.mask)} ${r.nextHop}`);
 L.push('!');
 if(n.banner)L.push(`banner motd ^C${n.banner}^C`,'!');
 if(f==='ios'){const con=n.lines?.con,vty=n.lines?.vty;L.push('line con 0',...(con?.password?[` password ${con.password}`]:[]),...(con?.login?[' login']:[]),' stopbits 1','line vty 0 4',...(vty?.password?[` password ${vty.password}`]:[]),vty?.login===false?' no login':' login',` transport input ${vty?.transport??'ssh'}`,'line vty 5 15',' login',' transport input ssh','!');}
 L.push('end');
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
   if(c.f==='nxos')return [`!Command: show running-config interface ${nm}`,`!Running configuration last done at: ${new Date().toUTCString()}`,'',`version 10.3(3) Bios:version 05.47`,'',...body].join('\n');
   return ['Building configuration...','',`Current configuration : ${body.join('\n').length+1} bytes`,'!',...body,'end'].join('\n');});
  sh('startup-config',c=>{const t=extOf(c.d).startup;return t?`Using ${t.length} out of 33554432 bytes\n${t.replace(/^Building configuration\.\.\.\n\nCurrent configuration : \d+ bytes\n/,'')}`:'startup-config is not present';});
 }
 sh('ip interface brief',c=>S.showIpIntBrief(c.b,c.d,c.rt));
 sh('ip route',c=>S.showIpRoute(c.b,c.d,c.rt));
 for(const [kw,codes] of [['static',['S','S*']],['connected',['C','L']],['ospf',['O']]] as const)sh(`ip route ${kw}`,c=>S.showIpRoute(c.b,c.d,c.rt,r=>(codes as readonly string[]).includes(r.code)));
 sh('ip route <A.B.C.D>',(c,a)=>S.routeDetail(c.b,c.d,c.rt,a[0]));
 sh('ip ospf interface brief',c=>S.ospfIfBrief(c.b,c.d));sh('ip ospf database',c=>S.ospfDatabase(c.b,c.d,c.rt));
 sh('spanning-tree root',c=>S.stpRoot(c.b,c.d,c.rt));sh('spanning-tree summary',c=>S.stpSummary(c.b,c.d));
 sh('etherchannel summary',()=>'Flags:  D - down        P - bundled in port-channel\n        I - stand-alone s - suspended\n        H - Hot-standby (LACP only)\n        R - Layer3      S - Layer2\n        U - in use      f - failed to allocate aggregator\n\n        M - not in use, minimum links not met\n        u - unsuitable for bundling\n        w - waiting to be aggregated\n        d - default port\n\n\nNumber of channel-groups in use: 0\nNumber of aggregators:           0\n\nGroup  Port-channel  Protocol    Ports\n------+-------------+-----------+-----------------------------------------------');
 sh('ip ospf neighbors',c=>ospfNb(c));
 sh('ip arp',c=>S.showArp(c.b,c.d,c.rt));sh('arp',c=>S.showArp(c.b,c.d,c.rt));
 sh('mac address-table',c=>S.showMac(c.b,c.d,c.rt));sh('mac address-table dynamic',c=>S.showMac(c.b,c.d,c.rt));sh('mac-address-table',c=>S.showMac(c.b,c.d,c.rt));
 sh('vlan',c=>S.showVlanBrief(c.b,c.d));sh('vlan brief',c=>S.showVlanBrief(c.b,c.d));
 sh('interfaces status',c=>isSw(c.d)?S.showIntStatus(c.b,c.d):caret(prompt(c.d,c.s),c.raw.toLowerCase().lastIndexOf(' st')+1));sh('interfaces trunk',c=>S.showTrunk(c.b,c.d));
 sh('interface brief',c=>c.f==='nxos'?S.showIntBriefNx(c.b,c.d):S.showIntStatus(c.b,c.d));
 sh('interfaces transceiver',c=>transceivers(c));sh('interfaces diagnostics optics',c=>transceivers(c));
 sh('interfaces <IF>',(c,a)=>showIf(c,a[0]));sh('interfaces',c=>ports(c.d).map(p=>showIf(c,p)).join('\n'));
 sh('interfaces <IF> transceiver',(c,a)=>dom(c,a[0]));sh('interfaces <IF> transceiver detail',(c,a)=>dom(c,a[0]));
 sh('interfaces <IF> switchport',(c,a)=>{const pr=portProfile(c.d,a[0]);return [`Name: ${cliName(c.d,a[0])}`,`Switchport: ${needSwitchport(c,a[0])?'Disabled':'Enabled'}`,`Administrative Mode: ${pr.mode==='trunk'?'trunk':'static access'}`,`Operational Mode: ${pr.mode==='trunk'?'trunk':'static access'}`,'Administrative Trunking Encapsulation: dot1q',`Access Mode VLAN: ${pr.mode==='access'?`${pr.vlan} (${S.vlanName(c.d,pr.vlan)})`:'1 (default)'}`,`Trunking Native Mode VLAN: ${extOf(c.d).ifaces?.[a[0]]?.nativeVlan??1} (default)`,`Trunking VLANs Enabled: ${pr.mode==='trunk'?S.compressVlans(pr.allowed):'ALL'}`].join('\n');});
 sh('spanning-tree',c=>S.showSpanningTree(c.b,c.d,c.rt));sh('spanning-tree vlan <VLAN>',(c,a)=>S.showSpanningTree(c.b,c.d,c.rt,Number(a[0])));
 sh('ip ospf neighbor',c=>ospfNb(c));
 sh('ip ospf',c=>{const o=extOf(c.d).ospf;return o?` Routing Process "ospf ${o.pid}" with ID ${o.routerId??highestIp(c.d)??'0.0.0.0'}\n Start time: 00:00:12.345, Time elapsed: 1d02h\n Supports only single TOS(TOS0) routes\n Number of areas in this router is ${new Set(o.networks.map(x=>x.area)).size}. ${new Set(o.networks.map(x=>x.area)).size} normal 0 stub 0 nssa`:'%OSPF: No router process is configured';});
 sh('ip protocols',c=>{const o=extOf(c.d).ospf;return o?[`*** IP Routing is NSF aware ***`,'',`Routing Protocol is "ospf ${o.pid}"`,'  Outgoing update filter list for all interfaces is not set','  Incoming update filter list for all interfaces is not set',`  Router ID ${o.routerId??highestIp(c.d)??'0.0.0.0'}`,'  Routing for Networks:',...o.networks.map(x=>`    ${x.net} ${x.wildcard} area ${x.area}`),...(o.passive?.length?['  Passive Interface(s):',...o.passive.map(p=>`    ${S.ifDisplay(c.d,p)}`)]:[]),'  Distance: (default is 110)'].join('\n'):'';});
 sh('ip dhcp binding',c=>dhcpBinding(c));sh('ip dhcp pool',c=>dhcpPool(c));
 sh('cdp neighbors',c=>S.showCdp(c.b,c.d));sh('cdp neighbors detail',c=>S.showCdp(c.b,c.d,true));
 sh('lldp neighbors',c=>S.showLldp(c.b,c.d));sh('lldp neighbors detail',c=>S.showLldp(c.b,c.d,true));
 sh('version',c=>S.showVersion(c.b,c.d));sh('inventory',c=>S.showInventory(c.b,c.d));sh('environment',c=>S.showEnvironment(c.b,c.d));sh('environment all',c=>S.showEnvironment(c.b,c.d));sh('system power',c=>S.showEnvironment(c.b,c.d));
 sh('power inline',c=>powerInline(c));
 sh('clock',()=>{const t=new Date();return `*${t.toLocaleTimeString('en-US',{hour12:false,timeZone:'UTC'})}.${String(t.getMilliseconds()).padStart(3,'0')} UTC ${t.toUTCString().slice(0,3)} ${t.toUTCString().slice(8,11)} ${t.getUTCDate()} ${t.getUTCFullYear()}`;});
 sh('history',c=>(c.s.history??[]).slice(-20).map(h=>`  ${h}`).join('\n'));
 sh('stack',c=>stackOut(c));sh('switch',c=>stackOut(c));sh('virtual-chassis',c=>stackOut(c));
 sh('ethernet-switching table',c=>S.showMac(c.b,c.d,c.rt));
}
const highestIp=(d:Device)=>{const ips=[...Object.values(extOf(d).ifaces??{}).map(x=>x.ip),...Object.values(extOf(d).svis??{}).map(x=>x.ip)].filter((x):x is string=>Boolean(x));return ips.sort((a,b)=>ip2n(b)-ip2n(a))[0];};
function addExecCommon(G:G){
 G.add('ping <HOST>',(c,a)=>ping(c,a[0],5)).add('ping <HOST> repeat <N>',(c,a)=>ping(c,a[0],Math.min(100,Number(a[1])||5))).add('ping ip <HOST>',(c,a)=>ping(c,a[0],5)).add('ping <HOST> count <N>',(c,a)=>ping(c,a[0],Math.min(100,Number(a[1])||5))).add('ping <HOST> source <WORD>',(c,a)=>ping(c,a[0],5,a[1])).add('ping <HOST> repeat <N> source <WORD>',(c,a)=>ping(c,a[0],Math.min(100,Number(a[1])||5),a[2]));
 G.add('traceroute <HOST>',(c,a)=>trace(c,a[0])).add('traceroute ip <HOST>',(c,a)=>trace(c,a[0]));
 G.add('exit',c=>({session:{mode:'user',port:'',history:c.s.history},output:''})).add('logout',c=>({session:{mode:'user',port:'',history:c.s.history},output:''}));
 G.add('terminal length <N>',()=>ok()).add('terminal monitor',()=>ok());
}
const userG=g();addShow(userG,false);addExecCommon(userG);userG.add('enable',c=>{const n=extOf(c.d);if(n.enableSecret||n.enablePassword)return {session:{...c.s,confirm:'password',tries:0},output:'Password: '};return goto(c,'exec');});
const execG=g();addShow(execG,true);addExecCommon(execG);
execG.add('enable',()=>ok()).add('disable',c=>goto(c,'user')).add('configure terminal',c=>({...goto(c,'config'),output:'Enter configuration commands, one per line.  End with CNTL/Z.'})).add('configure',c=>({...goto(c,'config'),output:'Configuring from terminal, memory, or network [terminal]? \nEnter configuration commands, one per line.  End with CNTL/Z.'}));
const save=(c:Ctx):R=>{const n=cloneNet(c.d);n.saved=true;n.startup=runningConfig(c.d);return {board:patchDevice(c.b,c.d.id,{net:n}),output:c.f==='nxos'?'[########################################] 100%\nCopy complete, now saving to disk (please wait)...\nCopy complete.':'Destination filename [startup-config]? \nBuilding configuration...\n[OK]'};};
execG.add('copy running-config startup-config',save).add('write memory',c=>({...save(c),output:'Building configuration...\n[OK]'})).add('write',c=>({...save(c),output:'Building configuration...\n[OK]'}));
execG.add('erase startup-config',c=>{const n=cloneNet(c.d);delete n.startup;n.saved=false;return {board:patchDevice(c.b,c.d.id,{net:n}),output:'Erasing the nvram filesystem will remove all configuration files! Continue? [confirm]\n[OK]\nErase of nvram: complete'};});
execG.add('write erase',c=>{const n=cloneNet(c.d);delete n.startup;return {board:patchDevice(c.b,c.d.id,{net:n}),output:'Erasing the nvram filesystem will remove all configuration files! Continue? [confirm]\n[OK]\nErase of nvram: complete'};});
execG.add('reload',c=>({session:{...c.s,confirm:'reload'},output:(extOf(c.d).saved?'':'\nSystem configuration has been modified. Save? [yes/no]: no\n')+'Proceed with reload? [confirm]'}));
execG.add('clear arp-cache',c=>{c.rt?.clearArp(c.d.id);return ok();}).add('clear ip arp',c=>{c.rt?.clearArp(c.d.id);return ok();});

// ---- global config
const confG=g();
confG.add('end',c=>goto(c,'exec')).add('exit',c=>goto(c,'exec'));
confG.add('hostname <WORD>',(c,a)=>({board:patchDevice(c.b,c.d.id,{name:a[0].slice(0,40),net:{...cloneNet(c.d),saved:false}})}));
confG.add('no hostname',c=>({board:patchDevice(c.b,c.d.id,{name:c.f==='nxos'?'switch':c.d.kind==='router'?'Router':'Switch'})}));
confG.add('enable secret <LINE>',(c,a)=>edit(c,n=>{n.enableSecret=a[0].replace(/^[05]\s+/,'');})).add('no enable secret',c=>edit(c,n=>{delete n.enableSecret;}));
confG.add('enable password <LINE>',(c,a)=>edit(c,n=>{n.enablePassword=a[0];})).add('no enable password',c=>edit(c,n=>{delete n.enablePassword;}));
confG.add('banner motd <LINE>',(c,a)=>edit(c,n=>{const t=a[0],dl=t[0];n.banner=t.length>1&&t.endsWith(dl)?t.slice(1,-1):t.replace(/^\^C|\^C$/g,'');})).add('no banner motd',c=>edit(c,n=>{delete n.banner;}));
confG.add('service password-encryption',c=>edit(c,n=>{n.servicePwEnc=true;})).add('no service password-encryption',c=>edit(c,n=>{n.servicePwEnc=false;}));
confG.add('ip domain-name <WORD>',(c,a)=>edit(c,n=>{n.domain=a[0];})).add('ip domain name <WORD>',(c,a)=>edit(c,n=>{n.domain=a[0];})).add('no ip domain-lookup',c=>edit(c,n=>{n.noDomainLookup=true;})).add('no ip domain lookup',c=>edit(c,n=>{n.noDomainLookup=true;})).add('ip domain-lookup',c=>edit(c,n=>{delete n.noDomainLookup;}));
confG.add('vlan <VLIST>',(c,a)=>{if(!isSw(c.d))return ok(caretFor(c,0));const e=needFeature(c,'',0);void e;const vs=S.expandVlans(a[0]);const r=edit(c,n=>{for(const v of vs)ensureVlan(n,v);});return {...r,session:{mode:'vlan',port:'',vlan:vs[0],vlans:vs,history:c.s.history}};});
confG.add('no vlan <VLIST>',(c,a)=>edit(c,n=>{for(const v of S.expandVlans(a[0]))if(n.vlans)delete n.vlans[String(v)];}));
confG.add('interface <IFX>',(c,a)=>enterIf(c,a[0]));
confG.add('interface vlan <VLAN>',(c,a)=>enterIf(c,'Vlan'+a[0],1));
confG.add('interface range <IFR>',(c,a)=>({session:{mode:'if-range',port:'',ports:a[0].split(','),history:c.s.history}}));
confG.add('no interface vlan <VLAN>',(c,a)=>edit(c,n=>{if(n.svis)delete n.svis[a[0]];}));
confG.add('no interface <IFX>',(c,a)=>{const [p,sub]=a[0].split('.');if(a[0].startsWith('Loopback'))return edit(c,n=>{if(n.loopbacks)delete n.loopbacks[a[0].slice(8)];});if(a[0].startsWith('Vlan'))return edit(c,n=>{if(n.svis)delete n.svis[a[0].slice(4)];});if(!sub)return ok('% Physical interfaces cannot be deleted.');return edit(c,n=>{const s=n.ifaces?.[p]?.sub;if(s)delete s[sub];});});
confG.add('ip routing',c=>edit(c,n=>{n.ipRouting=true;})).add('no ip routing',c=>edit(c,n=>{n.ipRouting=false;}));
const addRoute=(c:Ctx,a:string[]):R=>{const [p,m,nh,ad]=a;if(!isMask(m))return ok('%Inconsistent address and mask');if(netOf(p,m)!==p)return ok('%Inconsistent address and mask');return edit(c,n=>{n.routes=(n.routes??[]).filter(r=>!(r.prefix===p&&r.mask===m&&r.nextHop===nh));n.routes.push({prefix:p,mask:m,nextHop:nh,...(ad?{ad:Number(ad)}:{})});});};
confG.add('ip route <A.B.C.D> <MASK> <A.B.C.D>',addRoute).add('ip route <A.B.C.D> <MASK> <A.B.C.D> <N>',addRoute);
confG.add('ip route <CIDR> <A.B.C.D>',(c,a)=>{const [p,l]=a[0].split('/');return addRoute(c,[p,len(Number(l)),a[1]]);});
confG.add('no ip route <A.B.C.D> <MASK> <A.B.C.D>',(c,a)=>edit(c,n=>{const before=(n.routes??[]).length;n.routes=(n.routes??[]).filter(r=>!(r.prefix===a[0]&&r.mask===a[1]&&r.nextHop===a[2]));if(n.routes.length===before)return '%No matching route to delete';}));
confG.add('no ip route <A.B.C.D> <MASK>',(c,a)=>edit(c,n=>{n.routes=(n.routes??[]).filter(r=>!(r.prefix===a[0]&&r.mask===a[1]));}));
confG.add('router ospf <PID>',(c,a)=>{const e=needFeature(c,'ospf');if(e)return ok(e);const pid=Number(a[0]);const r=extOf(c.d).ospf?.pid===pid?{}:edit(c,n=>{if(n.ospf&&n.ospf.pid!==pid)return;n.ospf??={pid,networks:[]};});if(extOf(c.d).ospf&&extOf(c.d).ospf!.pid!==pid)return ok(`% Lab supports one OSPF process (ospf ${extOf(c.d).ospf!.pid} exists)`);return {...r,session:{mode:'router',port:'',history:c.s.history}};});
confG.add('no router ospf <PID>',(c,a)=>edit(c,n=>{if(n.ospf?.pid===Number(a[0]))delete n.ospf;}));
confG.add('feature <WORD>',(c,a)=>c.f!=='nxos'?ok(caretFor(c,0)):edit(c,n=>{n.features=[...new Set([...(n.features??[]),a[0].toLowerCase()])];})).add('no feature <WORD>',(c,a)=>c.f!=='nxos'?ok(caretFor(c,3)):edit(c,n=>{n.features=(n.features??[]).filter(x=>x!==a[0].toLowerCase());}));
confG.add('ip dhcp pool <WORD>',(c,a)=>{const r=edit(c,n=>{n.dhcpPools??=[];if(!n.dhcpPools.some(p=>p.name===a[0]))n.dhcpPools.push({name:a[0],network:'',mask:''});});return {...r,session:{mode:'dhcp',port:'',pool:a[0],history:c.s.history}};});
confG.add('no ip dhcp pool <WORD>',(c,a)=>edit(c,n=>{n.dhcpPools=(n.dhcpPools??[]).filter(p=>p.name!==a[0]);}));
confG.add('ip dhcp excluded-address <A.B.C.D>',(c,a)=>edit(c,n=>{n.dhcpExcluded=[...new Set([...(n.dhcpExcluded??[]),a[0]])];syncExcluded(n);})).add('ip dhcp excluded-address <A.B.C.D> <A.B.C.D>',(c,a)=>ip2n(a[1])<ip2n(a[0])?ok('% Invalid address range'):edit(c,n=>{n.dhcpExcluded=[...new Set([...(n.dhcpExcluded??[]),`${a[0]}-${a[1]}`])];syncExcluded(n);}));
confG.add('no ip dhcp excluded-address <A.B.C.D>',(c,a)=>edit(c,n=>{n.dhcpExcluded=(n.dhcpExcluded??[]).filter(x=>x!==a[0]);syncExcluded(n);})).add('no ip dhcp excluded-address <A.B.C.D> <A.B.C.D>',(c,a)=>edit(c,n=>{n.dhcpExcluded=(n.dhcpExcluded??[]).filter(x=>x!==`${a[0]}-${a[1]}`);syncExcluded(n);}));
for(const m of ['pvst','rapid-pvst'] as const)confG.add(`spanning-tree mode ${m}`,c=>edit(c,n=>{n.stp={...n.stp,mode:m};}));
confG.add('spanning-tree vlan <VLIST> priority <PRIO>',(c,a)=>Number(a[1])%4096?ok('% Bridge Priority must be in increments of 4096.\n% Allowed values are:\n  0     4096  8192  12288 16384 20480 24576 28672\n  32768 36864 40960 45056 49152 53248 57344 61440'):edit(c,n=>{n.stpVlan??={};for(const v of S.expandVlans(a[0]))n.stpVlan[String(v)]=Number(a[1]);if(S.expandVlans(a[0]).includes(1)||!n.stp?.priority)n.stp={...n.stp,priority:Number(a[1])};}));
const stpDis=(c:Ctx,vs:number[],dis:boolean)=>edit(c,n=>{const st=(n.stp??={}) as NonNullable<NetExt['stp']>&{disabledVlans?:number[]};const cur=new Set(st.disabledVlans??[]);for(const v of vs)dis?cur.add(v):cur.delete(v);st.disabledVlans=[...cur].sort((x,y)=>x-y);if(!st.disabledVlans.length)delete st.disabledVlans;});
confG.add('no spanning-tree vlan <VLIST>',(c,a)=>stpDis(c,S.expandVlans(a[0]),true)).add('spanning-tree vlan <VLIST>',(c,a)=>stpDis(c,S.expandVlans(a[0]),false));
confG.add('no spanning-tree vlan <VLIST> priority',(c,a)=>edit(c,n=>{for(const v of S.expandVlans(a[0]))if(n.stpVlan)delete n.stpVlan[String(v)];}));
confG.add('line console <LINE0>',c=>goto(c,'line',{line:'con'})).add('line vty <LINE0> <LINE1>',c=>goto(c,'line',{line:'vty'}));
confG.add('stack backplane on',c=>stackBp(c,true)).add('stack backplane off',c=>stackBp(c,false));
const len=(l:number)=>n2ip(l===0?0:0xffffffff-(2**(32-l)-1));

// ---- interface (physical / range / subif / svi)
const ifG=g();
const sviKey=(c:Ctx)=>String(c.s.vlan);
ifG.add('exit',c=>goto(c,'config')).add('end',c=>goto(c,'exec'));
ifG.add('description <LINE>',(c,a)=>edit(c,n=>{if(c.s.mode==='loop'){const l=n.loopbacks?.[c.s.port];if(l)l.description=a[0];return;}if(c.s.mode==='svi'){n.svis??={};(n.svis[sviKey(c)]??={}).description=a[0];}else for(const p of targets(c))ifc(n,p).description=a[0];}));
ifG.add('no description',c=>edit(c,n=>{if(c.s.mode==='svi'){if(n.svis?.[sviKey(c)])delete n.svis[sviKey(c)].description;}else for(const p of targets(c))delete ifc(n,p).description;}));
const shut=(c:Ctx,down:boolean):R=>{
 if(c.s.mode==='svi')return edit(c,n=>{n.svis??={};(n.svis[sviKey(c)]??={}).shutdown=down||undefined;});
 if(c.s.mode==='loop')return edit(c,n=>{const l=n.loopbacks?.[c.s.port];if(l)l.shutdown=down||undefined;});
 const ts=targets(c);const disabled=down?[...new Set([...c.d.disabled,...ts])]:c.d.disabled.filter(x=>!ts.includes(x));
 const t=new Date().toISOString().slice(11,23);
 const msgs=ts.flatMap(p=>{const was=!c.d.disabled.includes(p),hasCable=Boolean(cableOn(c.b,c.d.id,p));
  if(down)return was?[`%LINK-5-CHANGED: Interface ${longIf(c.d,p)}, changed state to administratively down`,...(hasCable?[`%LINEPROTO-5-UPDOWN: Line protocol on Interface ${longIf(c.d,p)}, changed state to down`]:[])]:[];
  if(was)return [];const nb=patchDevice(c.b,c.d.id,{disabled:c.d.disabled.filter(x=>x!==p)});const up=portStat(nb,at(nb,c.d.id)!,p).state==='up';
  return [`%LINK-3-UPDOWN: Interface ${longIf(c.d,p)}, changed state to ${up?'up':'down'}`,...(up?[`%LINEPROTO-5-UPDOWN: Line protocol on Interface ${longIf(c.d,p)}, changed state to up`]:[])];});
 return {board:patchDevice(c.b,c.d.id,{disabled,net:{...cloneNet(c.d),saved:false}}),output:c.f==='ios'?msgs.map(m=>`*${t}: ${m}`).join('\n'):''};
};
ifG.add('shutdown',c=>shut(c,true)).add('no shutdown',c=>shut(c,false));
for(const sp of ['10','100','1000','10000','25000','40000','100000','auto'] as const)ifG.add(`speed ${sp}`,c=>edit(c,n=>{for(const p of targets(c))ifc(n,p).speed=sp;}));
ifG.add('no speed',c=>edit(c,n=>{for(const p of targets(c))delete ifc(n,p).speed;}));
for(const dp of ['auto','full','half'] as const)ifG.add(`duplex ${dp}`,c=>edit(c,n=>{for(const p of targets(c))ifc(n,p).duplex=dp;}));
ifG.add('no duplex',c=>edit(c,n=>{for(const p of targets(c))delete ifc(n,p).duplex;}));
ifG.add('switchport',c=>edit(c,n=>{for(const p of targets(c))delete ifc(n,p).routed;}));
ifG.add('no switchport',c=>!isSw(c.d)?ok(caretFor(c,3)):edit(c,n=>{for(const p of targets(c))ifc(n,p).routed=true;}));
ifG.add('switchport mode access',c=>setProfiles(c,cur=>({mode:'access',vlan:cur.mode==='access'?cur.vlan:1})));
ifG.add('switchport mode trunk',c=>setProfiles(c,cur=>({mode:'trunk',allowed:cur.mode==='trunk'?cur.allowed:Array.from({length:4094},(_,i)=>i+1)})));
ifG.add('no switchport mode',c=>setProfiles(c,cur=>({mode:'access',vlan:cur.mode==='access'?cur.vlan:1})));
ifG.add('switchport access vlan <VLAN>',(c,a)=>{const v=Number(a[0]);let created=false;const r=setProfiles(c,()=>({mode:'access',vlan:v}));if(!r.board)return r;const d2=at(r.board,c.d.id)!;const n=cloneNet(d2);created=ensureVlan(n,v);return {board:patchDevice(r.board,c.d.id,{net:n}),output:created&&c.f==='ios'?`% Access VLAN does not exist. Creating vlan ${v}`:''};});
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
ifG.add('switchport trunk encapsulation dot1q',()=>ok()).add('switchport nonegotiate',()=>ok());
const setIp=(c:Ctx,ip:string,mask:string):R=>{
 if(!isMask(mask))return ok('% Bad mask 0x'+ip2n(mask).toString(16).toUpperCase()+' for address '+ip);
 if(netOf(ip,mask)===ip&&mask2len(mask)<31&&c.s.mode!=='loop')return ok(`% ${ip} overlaps with network address`);
 if(c.s.mode==='if'&&isSw(c.d)&&!extOf(c.d).ifaces?.[c.s.port]?.routed)return ok(caretFor(c,0).replace("% Invalid input detected at '^' marker.","% Invalid input detected at '^' marker.\n(Lab hint: use \"no switchport\" first to make this a routed port.)"));
 if(c.s.mode==='if-range')return ok(caretFor(c,0));
 return edit(c,n=>{
  if(c.s.mode==='svi'){n.svis??={};const s=n.svis[sviKey(c)]??={};s.ip=ip;s.mask=mask;return;}
  if(c.s.mode==='loop'){n.loopbacks??={};n.loopbacks[c.s.port]={...(n.loopbacks[c.s.port]??{}),ip,mask};return;}
  if(c.s.mode==='subif'){const i=ifc(n,c.s.port);i.sub??={};const s=i.sub[c.s.sub!];if(!s||!s.vlan)return '% Configuring IP routing on a LAN subinterface is only allowed if that\nsubinterface is already configured as part of an IEEE 802.10, IEEE 802.1Q,\nor ISL vLAN.';s.ip=ip;s.mask=mask;return;}
  const i=ifc(n,c.s.port);i.ip=ip;i.mask=mask;});
};
ifG.add('ip address <A.B.C.D> <MASK>',(c,a)=>setIp(c,a[0],a[1]));
ifG.add('ip address <CIDR>',(c,a)=>{const [ip,l]=a[0].split('/');return setIp(c,ip,len(Number(l)));});
ifG.add('no ip address',c=>edit(c,n=>{if(c.s.mode==='loop'){const l=n.loopbacks?.[c.s.port];if(l){l.ip='';l.mask='';}}else if(c.s.mode==='svi'){const s=n.svis?.[sviKey(c)];if(s){delete s.ip;delete s.mask;}}else if(c.s.mode==='subif'){const s=n.ifaces?.[c.s.port]?.sub?.[c.s.sub!];if(s){s.ip='';s.mask='';}}else for(const p of targets(c)){const i=ifc(n,p);delete i.ip;delete i.mask;}}));
const hk=(c:Ctx)=>c.s.mode==='svi'?'Vlan'+c.s.vlan:c.s.mode==='subif'?`${c.s.port}.${c.s.sub}`:c.s.port;
const helperSync=(n:NetExt,k:string)=>{const list=n.helpers?.[k]??[];const v=k.match(/^Vlan(\d+)$/);if(v){n.svis??={};const sv=n.svis[v[1]]??={};sv.helper=list.length?list:undefined;return;}const [p,sb]=k.split('.');if(sb){const x=n.ifaces?.[p]?.sub?.[sb];if(x)x.helper=list.length?list:undefined;return;}ifc(n,p).helper=list.length?list:undefined;};
ifG.add('ip helper-address <A.B.C.D>',(c,a)=>edit(c,n=>{n.helpers??={};n.helpers[hk(c)]=[...new Set([...(n.helpers[hk(c)]??[]),a[0]])];helperSync(n,hk(c));}));
ifG.add('no ip helper-address <A.B.C.D>',(c,a)=>edit(c,n=>{if(n.helpers?.[hk(c)])n.helpers[hk(c)]=n.helpers[hk(c)].filter(x=>x!==a[0]);helperSync(n,hk(c));}));
ifG.add('ip router ospf <PID> area <AREA>',(c,a)=>{if(c.f!=='nxos')return ok(caretFor(c,3));const e=needFeature(c,'ospf',0);if(e)return ok(e);return edit(c,n=>{const ip=c.s.mode==='svi'?n.svis?.[sviKey(c)]?.ip:c.s.mode==='loop'?n.loopbacks?.[c.s.port]?.ip:n.ifaces?.[c.s.port]?.ip;if(!ip)return '% Configure an IP address on the interface first (lab).';n.ospf??={pid:Number(a[0]),networks:[]};const area=isIp(a[1])?ip2n(a[1]):Number(a[1]);n.ospf.networks=n.ospf.networks.filter(x=>x.net!==ip);n.ospf.networks.push({net:ip,wildcard:'0.0.0.0',area});if(c.s.mode==='if'){const x=ifc(n,c.s.port) as IfExt;x.ospfArea=area;x.ospfPid=Number(a[0]);}});});
ifG.add('ip ospf cost <N>',(c,a)=>edit(c,n=>{for(const p of targets(c))ifc(n,p).ospfCost=Number(a[0]);})).add('no ip ospf cost',c=>edit(c,n=>{for(const p of targets(c))delete ifc(n,p).ospfCost;}));
ifG.add('spanning-tree portfast',c=>edit(c,n=>{for(const p of targets(c))ifc(n,p).portfast=true;return c.f==='ios'?'%Warning: portfast should only be enabled on ports connected to a single\n host. Connecting hubs, concentrators, switches, bridges, etc... to this\n interface  when portfast is enabled, can cause temporary bridging loops.\n Use with CAUTION':'';})).add('no spanning-tree portfast',c=>edit(c,n=>{for(const p of targets(c))delete ifc(n,p).portfast;}));
ifG.add('spanning-tree bpduguard enable',c=>edit(c,n=>{for(const p of targets(c))ifc(n,p).bpduguard=true;})).add('no spanning-tree bpduguard enable',c=>edit(c,n=>{for(const p of targets(c))delete ifc(n,p).bpduguard;})).add('no spanning-tree bpduguard',c=>edit(c,n=>{for(const p of targets(c))delete ifc(n,p).bpduguard;}));
ifG.add('encapsulation dot1q <VLAN>',(c,a)=>c.s.mode!=='subif'?ok(caretFor(c,0)):edit(c,n=>{const i=ifc(n,c.s.port);i.sub??={};const cur=i.sub[c.s.sub!];i.sub[c.s.sub!]={vlan:Number(a[0]),ip:cur?.ip??'',mask:cur?.mask??''};}));
for(const o of ['sr','lr','dac','empty'])for(const kw of ['transceiver','optic'])ifG.add(`${kw} ${o}`,c=>optic(c,o));
ifG.add('cable-test',c=>cableTest(c)).add('diag cable-diagnostic',c=>cableTest(c)).add('test cable-diagnostics tdr',c=>cableTest(c));

// ---- vlan / router / dhcp / line
const vlanG=g();vlanG.add('exit',c=>goto(c,'config')).add('end',c=>goto(c,'exec'));
vlanG.add('name <WORD>',(c,a)=>edit(c,n=>{n.vlans??={};for(const v of c.s.vlans??[c.s.vlan!])n.vlans[String(v)]=a[0].slice(0,32);})).add('no name',c=>edit(c,n=>{for(const v of c.s.vlans??[c.s.vlan!])if(n.vlans)n.vlans[String(v)]=`VLAN${String(v).padStart(4,'0')}`;}));
const rtrG=g();rtrG.add('exit',c=>goto(c,'config')).add('end',c=>goto(c,'exec'));
const osp=(c:Ctx,fn:(o:NonNullable<NetExt['ospf']>)=>string|void)=>edit(c,n=>{if(!n.ospf)return '% OSPF process not configured';return fn(n.ospf);});
rtrG.add('network <A.B.C.D> <WILD> area <AREA>',(c,a)=>osp(c,o=>{const area=isIp(a[2])?ip2n(a[2]):Number(a[2]);o.networks=o.networks.filter(x=>!(x.net===a[0]&&x.wildcard===a[1]));o.networks.push({net:a[0],wildcard:a[1],area});}));
rtrG.add('no network <A.B.C.D> <WILD> area <AREA>',(c,a)=>osp(c,o=>{o.networks=o.networks.filter(x=>!(x.net===a[0]&&x.wildcard===a[1]));}));
rtrG.add('router-id <A.B.C.D>',(c,a)=>{const r=osp(c,o=>{o.routerId=a[0];});return {...r,output:r.output||'% OSPF: Reload or use "clear ip ospf process" command, for this to take effect'};}).add('no router-id',c=>osp(c,o=>{delete o.routerId;}));
rtrG.add('passive-interface <IFX>',(c,a)=>osp(c,o=>{o.passive=[...new Set([...(o.passive??[]),a[0]])];})).add('no passive-interface <IFX>',(c,a)=>osp(c,o=>{o.passive=(o.passive??[]).filter(x=>x!==a[0]);}));
rtrG.add('passive-interface default',c=>osp(c,o=>{o.passive=[...ports(c.d)];}));
rtrG.add('default-information originate',()=>ok()).add('auto-cost reference-bandwidth <N>',()=>ok()).add('log-adjacency-changes',()=>ok());
const dhcpG=g();dhcpG.add('exit',c=>goto(c,'config')).add('end',c=>goto(c,'exec'));
const pool=(c:Ctx,fn:(p:NonNullable<NetExt['dhcpPools']>[number])=>string|void)=>edit(c,n=>{const p=n.dhcpPools?.find(x=>x.name===c.s.pool);if(!p)return '% Pool removed';const r=fn(p);syncExcluded(n);return r;});
dhcpG.add('network <A.B.C.D> <MASK>',(c,a)=>isMask(a[1])?pool(c,p=>{p.network=netOf(a[0],a[1]);p.mask=a[1];}):ok('% Invalid mask'));
dhcpG.add('network <A.B.C.D> <SLASH>',(c,a)=>pool(c,p=>{p.mask=len(Number(a[1].slice(1)));p.network=netOf(a[0],p.mask);}));
dhcpG.add('network <CIDR>',(c,a)=>{const [ip,l]=a[0].split('/');return pool(c,p=>{p.mask=len(Number(l));p.network=netOf(ip,p.mask);});});
dhcpG.add('default-router <A.B.C.D>',(c,a)=>pool(c,p=>{p.gateway=a[0];})).add('no default-router',c=>pool(c,p=>{delete p.gateway;}));
dhcpG.add('dns-server <A.B.C.D>',(c,a)=>pool(c,p=>{p.dns=a[0];})).add('no dns-server',c=>pool(c,p=>{delete p.dns;}));
dhcpG.add('no network',c=>pool(c,p=>{p.network='';p.mask='';})).add('domain-name <WORD>',()=>ok()).add('lease <N>',()=>ok());
const lineG=g();lineG.add('exit',c=>goto(c,'config')).add('end',c=>goto(c,'exec'));
const lin=(c:Ctx,fn:(l:NonNullable<NonNullable<NetExt['lines']>['con']>&{transport?:string})=>void)=>edit(c,n=>{n.lines??={};const k=c.s.line??'con';fn((n.lines[k]??={}) as never);});
lineG.add('password <WORD>',(c,a)=>lin(c,l=>{l.password=a[0];})).add('no password',c=>lin(c,l=>{delete l.password;}));
lineG.add('login',c=>lin(c,l=>{l.login=true;})).add('no login',c=>lin(c,l=>{l.login=false;})).add('login local',c=>lin(c,l=>{l.login=true;}));
lineG.add('transport input <WORD>',(c,a)=>lin(c,l=>{l.transport=a[0];})).add('exec-timeout <N> <N>',()=>ok()).add('logging synchronous',()=>ok());

const grammarFor:Record<CliMode,G>={user:userG,exec:execG,config:confG,if:ifG,'if-range':ifG,subif:ifG,svi:ifG,loop:ifG,po:ifG,acl:aclG,vlan:vlanG,router:rtrG,dhcp:dhcpG,line:lineG};

// ------------------------------------------------------------------ handlers needing more code
function ospfNb(c:Ctx){const ns=(c.rt?.ospfNeighbors(c.b,c.d.id)??[]) as {routerId:string;neighbor:string;iface:string;state:string;role?:string;priority?:number;address?:string}[];
 const role=(x:typeof ns[number])=>x.state.includes('/')?x.state:`${x.state}/${x.role??(x.state==='FULL'?'DR':'-')}`;
 const ifn=(x:typeof ns[number])=>S.ifDisplay(c.d,resolveIf(c.d,x.iface)??x.iface,c.f!=='nxos');
 if(c.f==='nxos')return [` OSPF Process ID ${extOf(c.d).ospf?.pid??1} VRF default`,` Total number of neighbors: ${ns.length}`,' Neighbor ID     Pri State            Up Time  Address         Interface',...ns.map(x=>` ${x.routerId.padEnd(15)} ${String(x.priority??1).padStart(3)} ${role(x).padEnd(16)} 01:12:44 ${(x.address??x.neighbor).padEnd(15)} ${ifn(x)}`)].join('\n');
 return ['','Neighbor ID     Pri   State           Dead Time   Address         Interface',...ns.map(x=>`${x.routerId.padEnd(15)} ${String(x.priority??1).padStart(3)}   ${role(x).padEnd(15)} 00:00:3${hash(x.routerId)%10}    ${(x.address??x.neighbor).padEnd(15)} ${ifn(x)}`)].join('\n');}
function enterIf(c:Ctx,v:string,errPos=0):R{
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
function optic(c:Ctx,o:string):R{const p=c.s.port;
 if(!p||!ports(c.d).includes(p)||medium(p)!=='fiber')return ok(`${p||'This interface'} is not a transceiver slot.`);
 const nextOp=(o==='empty'?'empty':o.toUpperCase()) as OpticKind;
 if(nextOp==='DAC'&&!portSupportsSfp28Dac(c.d,p))return ok(`Cannot select SFP28 DAC at ${p}: ${endpointConnectorText(c.d,p)}. Use a 25 Gb/s SFP28-capable slot.`);
 return {board:patchDevice(c.b,c.d.id,{optics:{...c.d.optics,[p]:nextOp}}),output:`${p} transceiver set to ${portTransceiverLabel(c.d,p,nextOp)}.`};}
function cableTest(c:Ctx):R{const p=c.s.port;const cb=cableOn(c.b,c.d.id,p);
 if(!cb)return ok(`Simulated Cable Diagnostic (${p}): No cable attached.`);
 const det=linkDetail(c.b,cb),cont=cb.type==='sfp28-dac'||(!cb.type&&medium(p)==='fiber'&&portOptic(c.d,p)==='DAC')?'Twinax electrical':cableMaterial(cb)==='fiber'?'Optical':'Copper pair';
 return ok(`Simulated Cable Diagnostic (${p} · ${cableLabel(cb)}): ${det.up?`${cont} continuity OK · Termination nominal`:det.reason}`);}
function transceivers(c:Ctx){const d=c.d,b=c.b;const f=ports(d).filter(p=>medium(p)==='fiber');if(!f.length)return 'No transceiver cages on this workstation.';
 return 'Simulated transceiver diagnostics:\n'+f.map(p=>{const op=portOptic(d,p),label=portTransceiverLabel(d,p);const cb=cableOn(b,d.id,p),up=cb?linkDetail(b,cb).up:false;if(op==='empty'||(!d.optics?.[p]&&!cb))return `${p.padEnd(6)} empty cage (no module installed)`;
  if(op==='DAC')return `${p.padEnd(6)} ${label} · Optical DOM: N/A · ${!cb?'unplugged':up?'twinax link OK':'no twinax carrier'}`;
  return `${p.padEnd(6)} ${label} · TX: ${d.disabled.includes(p)?'-40.0 dBm (off)':'-2.1 dBm'} · RX: ${!cb?'-40.0 dBm (unplugged)':up?'-2.9 dBm (ok)':'-40.0 dBm (LOS / mismatch)'}`;}).join('\n');}
function dom(c:Ctx,p:string){const d=c.d,st=portStat(c.b,d,p);if(!st.dom)return `${cliName(d,p)}: transceiver ${medium(p)==='fiber'?portTransceiverLabel(d,p):'not present (RJ-45 port)'} has no digital optical monitoring.`;
 const D=st.dom,f=(v:number,hi:number,hw:number,lw:number,la:number)=>v>=hi?'++':v>=hw?'+ ':v<=la?'--':v<=lw?'- ':'  ',n=cliName(d,p).padEnd(9),num=(v:number,w=17)=>v.toFixed(1).padStart(6).padEnd(w);
 const rx=D.rx<=-30?-40:D.rx,biasHi=D.wavelength===850?12:85;
 const sec=(title:string,unit:string,row:string,th:string)=>['',`                              High Alarm  High Warn  Low Warn   Low Alarm`,`           ${title.padEnd(19)}Threshold   Threshold  Threshold  Threshold`,`Port       ${('('+unit+')').padEnd(19)}(${unit})${' '.repeat(Math.max(1,11-unit.length-2))}(${unit})${' '.repeat(Math.max(1,10-unit.length-2))}(${unit})${' '.repeat(Math.max(1,10-unit.length-2))}(${unit})`,'---------  -----------------  ----------  ---------  ---------  ---------',`${n}  ${row}${th}`];
 return ['ITU Channel not available (Wavelength not available),','Transceiver is internally calibrated.','mA: milliamperes, dBm: decibels (milliwatts), NA or N/A: not applicable.','++ : high alarm, +  : high warning, -  : low warning, -- : low alarm.','A2D readouts (if they differ), are reported in parentheses.','The threshold values are calibrated.',
  ...sec('Temperature','Celsius',num(D.temp),'   75.0        70.0        0.0       -5.0'),
  ...sec('Voltage','Volts',D.volt.toFixed(2).padStart(6).padEnd(17),'   3.63        3.46       3.13       2.97'),
  ...sec('Current','mA',num(D.bias),`   ${biasHi.toFixed(1).padStart(4)}        ${(biasHi-1).toFixed(1).padStart(4)}        ${(D.wavelength===850?2:10).toFixed(1).padStart(4)}       ${(D.wavelength===850?1:5).toFixed(1).padStart(4)}`),
  ...sec('Optical Transmit Power','dBm',(D.tx.toFixed(1).padStart(6)+' '+f(D.tx,3.4,2.4,D.lowWarn,D.lowAlarm)).padEnd(17),`    3.4         2.4      ${D.lowWarn.toFixed(1).padStart(5)}      ${D.lowAlarm.toFixed(1).padStart(5)}`),
  ...sec('Optical Receive Power','dBm',(rx.toFixed(1).padStart(6)+' '+f(rx,3.4,2.4,D.lowWarn,D.lowAlarm)).padEnd(17),`    3.4         2.4      ${D.lowWarn.toFixed(1).padStart(5)}      ${D.lowAlarm.toFixed(1).padStart(5)}`)].join('\n');}
function showIf(c:Ctx,p:string){const d=c.d,st=portStat(c.b,d,p),C=st.counters,cfg=extOf(d).ifaces?.[p];const line=st.state==='up'?'up':st.state==='disabled'?'administratively down':'down',proto=st.state==='up'?'up (connected)':'down (notconnect)';
 const up=st.state==='up',inR=up?180+hash(p+'i')%420:0,outR=up?240+hash(p+'o')%560:0,isSwp=isSw(d)&&!cfg?.routed;
 const last=!cableOn(c.b,d.id,p)?'never':`00:${String(hash(d.id+p)%60).padStart(2,'0')}:${String(hash(p+d.id)%60).padStart(2,'0')}`;
 return [`${longIf(d,p)} is ${line}, line protocol is ${c.f==='ios'&&isSw(d)?proto:up?'up':'down'}`,`  Hardware is ${st.connector==='RJ45'?'Gigabit Ethernet':typeCol(d,p)}, address is ${fmtMac(st.mac,'cisco')} (bia ${fmtMac(st.mac,'cisco')})`,
  ...(cfg?.description?[`  Description: ${cfg.description}`]:[]),...(cfg?.ip?[`  Internet address is ${cfg.ip}/${mask2len(cfg.mask!)}`]:[]),
  `  MTU ${st.mtu} bytes, BW ${up&&st.speed?st.speed*1000:1000000} Kbit/sec, DLY 10 usec,`,'     reliability 255/255, txload 1/255, rxload 1/255','  Encapsulation ARPA, loopback not set','  Keepalive set (10 sec)',
  `  ${up?`Full-duplex, ${st.speedLabel.replace(' Gb/s','Gb/s').replace(' Mb/s','Mb/s')}`:'Auto-duplex, Auto-speed'}, media type is ${typeCol(d,p)}`,
  '  input flow-control is off, output flow-control is unsupported ','  ARP type: ARPA, ARP Timeout 04:00:00',`  Last input ${up?'00:00:0'+hash(p)%9:'never'}, output ${up?'00:00:01':'never'}, output hang never`,`  Last clearing of "show interface" counters never`,
  '  Input queue: 0/2000/0/0 (size/max/drops/flushes); Total output drops: 0','  Queueing strategy: fifo','  Output queue: 0/40 (size/max)',
  `  5 minute input rate ${inR} bits/sec, ${up?1:0} packets/sec`,`  5 minute output rate ${outR} bits/sec, ${up?1:0} packets/sec`,
  `     ${up?C.inPkts%9000+120:0} packets input, ${up?(C.inPkts%9000+120)*78:0} bytes, 0 no buffer`,`     Received ${up?C.inPkts%400+20:0} broadcasts (${up?C.inPkts%300+10:0} multicasts)`,'     0 runts, 0 giants, 0 throttles ',`     ${st.state==='down'?C.inErr:0} input errors, ${C.crc} CRC, 0 frame, 0 overrun, 0 ignored`,
  `     ${up?C.outPkts%12000+300:0} packets output, ${up?(C.outPkts%12000+300)*92:0} bytes, 0 underruns`,'     0 output errors, 0 collisions, 0 interface resets',
  ...(isSwp?[]:[]),...(st.poe&&st.poe.status==='delivering'?[`  PoE: delivering ${st.poe.watts} W, class ${st.poe.cls} to ${st.poe.device}`]:[]),...(c.f==='ios'?[]:[`  Last link flapped ${last}`])].join('\n');}
function powerInline(c:Ctx){const ps=poeSummary(c.b,c.d);if(!ps)return `% ${c.d.name} does not supply PoE.`;const d=c.d;
 return ['Module   Available     Used     Remaining','          (Watts)     (Watts)    (Watts)','------   ---------   --------   ---------',`1          ${ps.budget.toFixed(1).padStart(6)}   ${ps.used.toFixed(1).padStart(8)}   ${(ps.budget-ps.used).toFixed(1).padStart(9)}`,'','Interface  Admin  Oper       Power   Device              Class Max','                             (Watts)                            ','---------- ------ ---------- ------- ------------------- ----- ----',
  ...ps.rows.map(s=>`${cliName(d,s.port).padEnd(10)} auto   ${(s.poe!.status==='delivering'?'on':'off').padEnd(10)} ${s.poe!.watts.toFixed(1).padStart(7)} ${(s.poe!.device||'n/a').slice(0,19).padEnd(19)} ${(s.poe!.cls?String(s.poe!.cls):'n/a').padEnd(5)} 30.0`),'','(Simulated lab ports only. Budget is an example for this model.)'].join('\n');}
function dhcpPool(c:Ctx){const n=extOf(c.d);return (n.dhcpPools??[]).map(p=>{if(!p.network)return `\nPool ${p.name} :\n Utilization mark (high/low)    : 100 / 0\n Subnet size (first/next)       : 0 / 0 \n Total addresses                : 0\n Leased addresses               : 0`;
 const total=2**(32-mask2len(p.mask))-2,leased=bindings(c).filter(x=>inSubnet(x.ip,p.network,p.mask)).length,first=n2ip(ip2n(p.network)+1),last=n2ip(ip2n(p.network)+total);
 return [``,`Pool ${p.name} :`,' Utilization mark (high/low)    : 100 / 0',' Subnet size (first/next)       : 0 / 0 ',` Total addresses                : ${total}`,` Leased addresses               : ${leased}`,' Pending event                  : none',' 1 subnet is currently in the pool :',' Current index        IP address range                    Leased addresses',` ${n2ip(ip2n(first)+leased).padEnd(20)} ${first.padEnd(16)} - ${last.padEnd(16)}  ${leased}`].join('\n');}).join('\n');}
function bindings(c:Ctx){const pools=extOf(c.d).dhcpPools??[];return c.b.devices.filter(x=>x.id!==c.d.id&&x.net?.lease&&pools.some(p=>p.network&&inSubnet(x.net!.lease!.ip,p.network,p.mask))).map(x=>({ip:x.net!.lease!.ip,mac:portStat(c.b,x,ports(x)[0]).mac}));}
function dhcpBinding(c:Ctx){const exp=new Date(Date.now()+86400000);const ts=exp.toLocaleString('en-US',{month:'short',day:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true}).replace(',','');
 const n=extOf(c.d);const ifFor=(ip:string)=>{for(const [v,sv] of Object.entries(n.svis??{}))if(sv.ip&&sv.mask&&inSubnet(ip,sv.ip,sv.mask))return `Vlan${v}`;for(const p of ports(c.d)){const x=n.ifaces?.[p];if(x?.ip&&x.mask&&inSubnet(ip,x.ip,x.mask))return longIf(c.d,p);for(const [k,sb] of Object.entries(x?.sub??{}))if(sb.ip&&inSubnet(ip,sb.ip,sb.mask))return `${longIf(c.d,p)}.${k}`;}return 'Unknown';};
 const cid=(m:string)=>{const h=('01'+m.replace(/:/g,''));return h.replace(/^(.{4})(.{4})(.{4})(.{2})$/,'$1.$2.$3.$4');};
 return ['Bindings from all pools not associated with VRF:','IP address      Client-ID/              Lease expiration        Type       State      Interface','                Hardware address/','                User name',...bindings(c).map(x=>`${x.ip.padEnd(15)} ${cid(x.mac).padEnd(23)} ${ts.padEnd(23)} Automatic  Active     ${ifFor(x.ip)}`)].join('\n');}

function srcIp(c:Ctx,src?:string):string|undefined{
 if(!src)return;if(isIp(src))return src;const n=extOf(c.d);
 const lo=src.match(/^(?:lo|loopback)\s*(\d+)$/i);if(lo)return n.loopbacks?.[lo[1]]?.ip||undefined;
 const v=src.match(/^vlan\s*(\d+)$/i);if(v)return n.svis?.[v[1]]?.ip;const p=resolveIf(c.d,src);return p?n.ifaces?.[p]?.ip:undefined;
}
type Rep={from?:string;kind?:string;ttl?:number;type?:string};
function ping(c:Ctx,target:string,count:number,source?:string):R{
 if(!c.rt){
  const q=target.toLowerCase(),t=c.b.devices.find(x=>x.id!==c.d.id&&(x.name.toLowerCase()===q||x.name.toLowerCase().includes(q)||x.id.toLowerCase()===q));
  if(!t)return ok(isIp(target)?`Type escape sequence to abort.\nSending ${count}, 100-byte ICMP Echos to ${target}, timeout is 2 seconds:\n${'.'.repeat(count)}\nSuccess rate is 0 percent (0/${count})`:`Translating "${target}"...domain server (255.255.255.255)\n% Unrecognized host or address, or protocol not running.`);
  const res=diagnosePath(c.b,c.d.id,t.id);const good=res.hops.length>0&&res.hops.every(h=>h.ok);
  return {output:`${good?'!!!!!':'.....'} Success rate is ${good?100:0} percent (${good?5:0}/5) to ${t.name}\n${res.message}`,trace:res};
 }
 const src=srcIp(c,source);if(source&&!src)return ok(`% Invalid source interface - ${source}`);
 const ip=isIp(target)?target:c.rt.resolve(c.b,target);
 if(!ip)return ok(`Translating "${target}"...domain server (255.255.255.255)\n% Unrecognized host or address, or protocol not running.`);
 const r=c.rt.ping(c.b,c.d.id,ip,{count,...(src?{source:src}:{})});
 if(c.f==='ios'&&r.output.length)return {events:r.events,output:(src?r.output.map(l=>l.startsWith('Sending')?l+`\nPacket sent with a source address of ${src} `:l):r.output).join('\n')};
 const reps=(r as {replies?:Rep[]}).replies;const t=pingTally(r.events,c.d.id,count,r.ok);const good=reps?reps.filter(x=>!x.kind||x.kind==='reply'||x.type==='echo-reply').length:t.replies;
 if(c.f==='nxos'){const rs=(reps??[]) as (Rep&{rtt?:number;seq?:number})[];const lines=Array.from({length:count},(_,i)=>{const x=rs[i];if(!x)return `Request ${i} timed out`;if(x.type==='echo-reply')return `64 bytes from ${ip}: icmp_seq=${i} ttl=${x.ttl??254} time=${(x.rtt??1).toFixed(3)} ms`;if(x.type&&x.type.startsWith('unreachable'))return `From ${x.from}: icmp_seq=${i} Destination ${x.type==='unreachable-host'?'Host':'Net'} Unreachable`;return `Request ${i} timed out`;});
  const ok2=rs.filter(x=>x.type==='echo-reply'),rt2=ok2.map(x=>x.rtt??1),mn=Math.min(...rt2),mx=Math.max(...rt2),avg=rt2.reduce((a2,b2)=>a2+b2,0)/(rt2.length||1);
  return {events:r.events,output:[`PING ${ip} (${ip})${src?` from ${src}`:''}: 56 data bytes`,...lines,'',`--- ${ip} ping statistics ---`,`${count} packets transmitted, ${ok2.length} packets received, ${((count-ok2.length)/count*100).toFixed(2)}% packet loss`,...(ok2.length?[`round-trip min/avg/max = ${mn.toFixed(3)}/${avg.toFixed(3)}/${mx.toFixed(3)} ms`]:[])].join('\n')};}
 return {events:r.events,output:r.output.join('\n')||[`Type escape sequence to abort.`,`Sending ${count}, 100-byte ICMP Echos to ${ip}, timeout is 2 seconds:`,t.marks,`Success rate is ${Math.round(good/count*100)} percent (${good}/${count})`].join('\n')};
}
function trace(c:Ctx,target:string):R{
 if(!c.rt)return ok('% Traceroute needs the network simulation engine (not loaded).');
 const ip=isIp(target)?target:c.rt.resolve(c.b,target);
 if(!ip)return ok(`Translating "${target}"...domain server (255.255.255.255)\n% Unrecognized host or address, or protocol not running.`);
 const r=c.rt.traceroute(c.b,c.d.id,ip);
 if(c.f==='ios'&&r.output.length)return {events:r.events,output:r.output.join('\n')};
 const hops=hopsFrom(r.output,r.events,r);
 return {events:r.events,output:[`traceroute to ${ip} (${ip}), 30 hops max, 40 byte packets`,...hops.map((h,i)=>` ${i+1}  ${h?`${h} (${h})  ${(1+hash(h)%9/10).toFixed(3)} ms  ${(1+hash(h+'b')%9/10).toFixed(3)} ms  ${(1+hash(h+'c')%9/10).toFixed(3)} ms`:'* * *'}`)].join('\n')};
}

// ------------------------------------------------------------------ entry
const FLAV_MSG={ios:{inv:"% Invalid input detected at '^' marker.",inc:'% Incomplete command.'},nxos:{inv:"% Invalid command at '^' marker.",inc:"% Incomplete command at '^' marker."},eos:{inv:"% Invalid input",inc:'% Incomplete command'}} as const;
export function runIos(b:Board,d:Device,session:CliSession,raw:string,rt?:NetRuntime):CliResult{
 const f=flavorOf(d)==='nxos'?'nxos':flavorOf(d)==='eos'?'eos':'ios';
 const msgs=FLAV_MSG[f];
 const s:CliSession={...session};
 const line=raw.replace(/\t/g,' ');const trimmed=line.trim();
 const hist=trimmed&&!trimmed.endsWith('?')?[...(s.history??[]),trimmed].slice(-50):s.history;
 const pr=prompt(d,s);
 const done=(r:R):CliResult=>({board:r.board??b,session:{...(r.session??s),history:hist},output:r.output??'',...(r.trace?{trace:r.trace}:{}),...(r.events?{events:r.events}:{})});
 if(s.confirm==='reload'){delete s.confirm;if(/^(n|no)$/i.test(trimmed))return done({output:'',session:s});return done({session:{mode:'user',port:'',history:s.history},output:`\n%SYS-5-RELOAD: Reload requested by console. Reload Reason: Reload Command.\n\nInitializing Hardware ...\n\nRestricted Rights Legend ...\n\n${extOf(d).banner?extOf(d).banner+'\n\n':''}Press RETURN to get started!`});}
 if(s.confirm==='password'){const n=extOf(d);delete s.confirm;const good=trimmed===(n.enableSecret??n.enablePassword);if(good)return {board:b,session:{mode:'exec',port:'',history:s.history},output:''};const tries=(s.tries??0)+1;if(tries>=3)return {board:b,session:{mode:'user',port:'',history:s.history},output:'% Bad secrets\n'};return {board:b,session:{...s,confirm:'password',tries},output:'Password: '};}
 if(!trimmed)return done({});
 if(/^(\^z|ctrl-z|\x1a)$/i.test(trimmed))return done(s.mode==='user'||s.mode==='exec'?{}:{session:{mode:'exec',port:'',history:s.history}});
 CUR=d;
 const ctx:Ctx={b,d,s,rt,raw:line,f};
 // `do` from configuration modes
 const inConfig=!['user','exec'].includes(s.mode);
 if(inConfig&&/^do(\s|$)/i.test(trimmed)){
  const rest=trimmed.replace(/^do\s*/i,'');if(!rest)return done({output:caret(pr,line.indexOf(trimmed)+2,msgs.inc)});
  const sub=runIos(b,d,{...s,mode:'exec'},rest,rt);return {...sub,session:{...s,history:hist}};
 }
 // output modifiers: show … | include|exclude|begin|section|count
 const mod=trimmed.match(/^(.*?\S)\s*\|\s*(include|inc|incl|i|exclude|exc|excl|e|begin|beg|b|section|sec|s|count|cou|c)\s*(.*)$/i);
 if(mod&&/^(sh|sho|show|do\s)/i.test(mod[1])){
  const base=runIos(b,d,{...s},mod[1],rt);const re=(()=>{try{return new RegExp(mod[3]||'.*');}catch{return new RegExp(mod[3].replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));}})();
  const lines=base.output.split('\n'),k=mod[2].toLowerCase()[0];
  let outL:string[];
  if(k==='i')outL=lines.filter(l=>re.test(l));else if(k==='e')outL=lines.filter(l=>!re.test(l));
  else if(k==='b'){const i=lines.findIndex(l=>re.test(l));outL=i<0?[]:lines.slice(i);}
  else if(k==='s'){outL=[];let on=false;for(const l of lines){if(!/^\s/.test(l))on=re.test(l);if(on)outL.push(l);}}
  else outL=[`Number of lines which match regexp = ${lines.filter(l=>re.test(l)).length}`];
  return {...base,output:outL.join('\n'),session:{...base.session,history:hist}};
 }
 const G=grammarFor[s.mode];
 if(trimmed.endsWith('?')){
  const routedIf=s.mode==='subif'||s.mode==='svi'||s.mode==='loop'||!isSw(d)||(s.mode==='if'&&Boolean(extOf(d).ifaces?.[s.port]?.routed));
  const hide=(k:string)=>(routedIf&&(k==='switchport'||k==='spanning-tree')&&s.mode!=='if'||(!isSw(d)&&(k==='switchport'||k==='spanning-tree')))||(k==='encapsulation'&&s.mode!=='subif')||(k==='feature'&&f!=='nxos')||(['transceiver','optic','cable-test','speed','duplex'].includes(k)&&(s.mode==='subif'||s.mode==='svi'||s.mode==='loop'))||(k==='vlan'&&!isSw(d)&&s.mode==='config');
  const h=G.help(line,hide);
  if('lines' in h)return done({output:h.lines.join('\n')});
  return done({output:errText(h.error,pr,msgs,line)});
 }
 let res=G.parse(line);
 // sub-config modes fall back to global config (IOS lets you jump to `interface …`, `vlan …`, `router …`)
 if(res.kind!=='ok'&&inConfig&&s.mode!=='config'){const alt=confG.parse(line);if(alt.kind==='ok'||(alt.kind!=='invalid'||res.kind==='invalid'&&alt.depth>res.depth))res=alt.kind==='ok'||res.kind==='invalid'?alt:res;}
 if(res.kind==='ok'){const r=res.run({...ctx},res.args) as R;CUR=undefined;return done(r);}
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
   const slot=ports(d).find(p=>p.toLowerCase().startsWith(w));if(slot)return slot;
   const [,ta,tn]=w.match(/^([a-z-]*)(.*)$/)!;const fits=(nm:string)=>{const [,a,n]=nm.toLowerCase().match(/^([a-z-]*)(.*)$/)!;return a.startsWith(ta)&&n.startsWith(tn);};
   const p=ports(d).find(p=>fits(longIf(d,p))||fits(cliName(d,p)));return p?longIf(d,p):undefined;};
  let out=G.complete(raw,fill);
  if(out===raw&&s.mode!=='config'&&!['user','exec'].includes(s.mode))out=confG.complete(raw,fill);
  if(out===raw)return raw;
  const G2=G.walk(out.trimEnd()) && !('error' in G.walk(out.trimEnd()))?G:confG;
  return G2.expand(out);
 }finally{CUR=undefined;}
}
