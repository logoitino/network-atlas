/* v41: ONE source of truth for "what do I type on THIS device to do X". commandsFor(device, intent, params) returns the exact
   lines for the device's OS / flavour / model (Catalyst vs ISR/C8300, NX-OS, EOS, Junos set+commit, AOS-CX, FortiOS, PAN-OS,
   NVUE, FBOSS, Opengear, host shells), GUI click paths for controller/web-UI gear (UniFi, Meraki, consumer routers, FTD), or
   unsupported with the reason. Ports are named with portDisplayName(d,p,'cli'). Guides, advisor/coach, liveGuide and port-card
   actions call this instead of hard-coding vendor syntax. isCommandValidFor / checkLines replay lines on the vendor's own parser. */
import {blank,ports,type Board,type Device} from '../board.ts';
import {flavorOf,resolveIf,orderedPorts} from './common.ts';
import {portDisplayName} from '../portNames.ts';
import {featureSupport,licenceOf} from '../specs/index.ts';
import {physicalPortForSlot} from '../physicalPorts.ts';
import {cageLanes,eosBreakoutLines,unbreakLines} from '../cageLanes.ts';
import {stpPriority} from '../net/topology.ts';
import {stpPrioritySet} from '../net/stpSet.ts';
import {exclPairs} from '../net/dhcpPool.ts';

export type Intent=
 |'hostname'|'mgmt-ip'|'save'
 |'vlan'|'access-port'|'trunk-port'|'trunk-allow-add'|'voice-vlan'|'svi'|'interface-ip'|'description'|'shutdown'|'no-shutdown'|'speed-duplex'|'interface-mtu'
 |'ip-routing'|'static-route'|'default-route'|'floating-route'|'ospf'|'ospf-passive-off'|'eigrp'|'rip'|'bgp'
 |'hsrp'|'vrrp'|'varp'|'mlag'|'port-channel'
 |'stp-mode'|'stp-root'|'portfast'|'bpduguard'
 |'dhcp-pool'|'dhcp-relay'|'nat-pat'|'nat-inside'|'nat-outside'|'acl'|'acl-remove'
 |'ssh'|'aaa'|'ntp'|'snmp'|'syslog'
 |'poe'|'port-security'|'errdisable-recover'|'dhcp-snooping-trust'|'interface-breakout'|'service-unsupported-transceiver'|'interface-fec'|'bgp-local-pref'|'bgp-as-prepend'|'bgp-route-reflector'|'bgp-community'|'vrf'|'vrf-interface'|'mpls-ldp'|'l3vpn'|'dot1x-port'|'radius-server'|'multicast-routing'|'pim-sparse'|'igmp-snooping'|'host-igmp-join'|'host-dot1x'|'host-firewall-allow'|'bgp-neighbor'|'dot1x'|'aaa-dot1x'|'pim-rp'|'lldp'|'cdp'|'ssid-psk'
 |'ping'|'traceroute'|'host-ip'|'host-dhcp';
export const INTENTS:Intent[]=['hostname','mgmt-ip','save','vlan','access-port','trunk-port','trunk-allow-add','voice-vlan','svi','interface-ip','description','shutdown','no-shutdown','speed-duplex','interface-mtu',
 'ip-routing','static-route','default-route','floating-route','ospf','ospf-passive-off','eigrp','rip','bgp','hsrp','vrrp','varp','mlag','port-channel','stp-mode','stp-root','portfast','bpduguard',
 'dhcp-pool','dhcp-relay','nat-pat','nat-inside','nat-outside','acl','acl-remove','ssh','aaa','ntp','snmp','syslog','poe','port-security','errdisable-recover','dhcp-snooping-trust','interface-breakout','service-unsupported-transceiver','interface-fec','bgp-local-pref','bgp-as-prepend','bgp-route-reflector','bgp-community','vrf','vrf-interface','mpls-ldp','l3vpn','dot1x-port','radius-server','multicast-routing','pim-sparse','igmp-snooping','host-igmp-join','host-dot1x','host-firewall-allow','bgp-neighbor','dot1x','aaa-dot1x','pim-rp','lldp','cdp','ssid-psk','ping','traceroute','host-ip','host-dhcp'];
/** names other agents already emit (engine diagnose fixes, coach) → canonical intent */
export const INTENT_ALIASES:Record<string,Intent>={mpls:'mpls-ldp',pim:'pim-sparse',accessVlan:'access-port',voiceVlan:'voice-vlan',trunkAllow:'trunk-allow-add',trunkNative:'trunk-port',switchportMode:'trunk-port',createVlan:'vlan',sviIp:'svi',ipRouting:'ip-routing',
 hostGateway:'host-ip',hostIp:'host-ip',hostDhcp:'host-dhcp',dhcpPool:'dhcp-pool',helperAddress:'dhcp-relay',staticRoute:'static-route',ospfNetwork:'ospf',ospfPassiveOff:'ospf-passive-off',interfaceMtu:'interface-mtu',
 bgpNeighbor:'bgp',natInside:'nat-inside',natOutside:'nat-outside',natOverload:'nat-pat',aclPermit:'acl',aclRemove:'acl-remove',channelGroup:'port-channel',stpPortfast:'portfast',errdisableRecover:'errdisable-recover',dhcpSnoopingTrust:'dhcp-snooping-trust',hwBreakout:'interface-breakout',breakout:'interface-breakout',interfaceBreakout:'interface-breakout','unsupported-optics':'service-unsupported-transceiver',allowUnsupportedOptics:'service-unsupported-transceiver',serviceUnsupportedTransceiver:'service-unsupported-transceiver',interfaceFec:'interface-fec',fec:'interface-fec',ssidPsk:'ssid-psk','shutdown:false':'no-shutdown'};

export type IntentParams={hostname?:string;port?:string;ports?:string[];iface?:string;vlan?:number;vlans?:number[];name?:string;native?:number;voiceVlan?:number;mode?:'access'|'trunk'|'auto'|'off'|'fc'|'rs'|'rs544';
 ip?:string;mask?:string;prefix?:string;nextHop?:string;distance?:number;gateway?:string;gw?:string;asn?:number;remoteAs?:number;legs?:number;legSpeed?:number;localPref?:number;prepend?:number[];communities?:string[];peerAs?:number;peer?:string;vrf?:string;rd?:string;rt?:string;mcGroup?:string;radiusIp?:string;radiusKey?:string;eap?:string;rp?:string;fecMode?:'auto'|'off'|'fc'|'rs'|'rs544';customer?:string;key?:string;routerId?:string;area?:string|number;networks?:(string|{network:string;wildcard?:string;mask?:string;area?:string|number})[];wildcard?:string;
 neighbors?:{ip:string;asn?:number}[];group?:number;vip?:string;priority?:number;preempt?:boolean;channel?:number;id?:number;lacp?:'active'|'passive'|'on';stpMode?:'rapid-pvst'|'pvst'|'mst';
 insideIfs?:string[];poolName?:string;network?:string;dns?:string;excluded?:[string,string];helper?:string;server?:string;insideIf?:string;outsideIf?:string;aclName?:string;acl?:string;dir?:'in'|'out';
 rules?:{action:'permit'|'deny';src?:string;dst?:string;proto?:string;dport?:number}[];user?:string;password?:string;domain?:string;community?:string;speed?:number|'auto'|string;duplex?:'full'|'half'|'auto';
 mtu?:number;target?:string;neighbor?:{ip:string;nextHopSelf?:boolean;routeReflectorClient?:boolean;sendCommunity?:boolean|'standard'|'extended'|'both';updateSource?:string};/** several BGP neighbours in one intent (one config block) */peers?:{ip:string;nextHopSelf?:boolean;routeReflectorClient?:boolean;sendCommunity?:boolean|'standard'|'extended'|'both';updateSource?:string}[];rtImport?:string[];rtExport?:string[];address?:string;mab?:boolean;criticalVlan?:number;system?:boolean;dot1x?:boolean|string[];maxMac?:number;enable?:boolean;description?:string;ssid?:string;psk?:string;add?:boolean};
export type IntentResult=
 |{kind:'cli';mode:'config'|'exec'|'shell';lines:string[];body:string[];verify:string[];note?:string;prereq?:{lines:string[];why:string;licence?:string}}
 |{kind:'gui';steps:string[];verify:string[]}
 |{kind:'unsupported';reason:string};

// ------------------------------------------------------------------ helpers
type Fam='ios-sw'|'ios-rt'|'iosxr'|'nxos'|'eos'|'junos-sw'|'junos-rt'|'junos-fw'|'aoscx'|'fos-fw'|'fos-sw'|'panos'|'nvue'|'sonic'|'ciena'|'f5'|'ise'|'netcloud'|'routeros'|'nvos'|'opengear'|'nodegrid'|'ap'|'unifi'|'meraki'|'webui'|'ftd'|'win'|'linux'|'appliance'|'none';
/* leaf module: no imports of appliance / hostShell / manage (they import the guide and UI layers) */
const hostOs=(d:Device)=>d.kind==='workstation'?(/^(g\d-|camera)/i.test(String(d.modelKey??''))?'appliance':'windows'):d.kind==='server'?'linux':'appliance';
export function familyOf(d:Device):Fam{const f=flavorOf(d);const acc=f==='host'?(['workstation','server','phone'].includes(d.kind)?'shell':'none'):'cli';
 if(f==='ios')return d.kind==='router'?'ios-rt':'ios-sw';if(f==='iosxr')return 'iosxr';if(f==='nxos')return 'nxos';if(f==='eos')return 'eos';if(f==='junos')return d.kind==='firewall'?'junos-fw':d.kind==='router'?'junos-rt':'junos-sw';if(f==='aruba')return 'aoscx';
 if(f==='fortios')return d.kind==='switch'?'fos-sw':'fos-fw';if(f==='panos')return 'panos';if(f==='nvue')return 'nvue';if(f==='sonic')return 'sonic';if(f==='ciena')return 'ciena';if(f==='f5')return 'f5';if(f==='ise')return 'ise';if(f==='netcloud')return 'netcloud';if(f==='routeros')return 'routeros';if(f==='nvos')return 'nvos';if(f==='opengear')return 'opengear';if(f==='nodegrid')return 'nodegrid';
 if(f==='ap')return 'ap';if(f==='unifi')return 'unifi';if(f==='meraki')return 'meraki';if(f==='webui')return 'webui';if(f==='ftd')return 'ftd';
 if(f==='host'&&acc==='shell'){const os=hostOs(d);return os==='windows'?'win':os==='linux'?'linux':'appliance';}return 'none';}
const dataPorts=(d:Device)=>orderedPorts(d).filter(p=>/^(Cu|Fo)\d+$/.test(p));
const slot=(d:Device,p?:string)=>p?(ports(d).includes(p)?p:resolveIf(d,p)??p):undefined;
const N=(d:Device,p?:string)=>{const s=slot(d,p);return s&&ports(d).includes(s)?portDisplayName(d,s,'cli'):String(p??'');};
const len=(m:string)=>m.split('.').reduce((a,x)=>a+Number(x).toString(2).replace(/0/g,'').length,0);
const wild=(m:string)=>m.split('.').map(x=>255-Number(x)).join('.');
const netOf=(ip:string,m:string)=>ip.split('.').map((x,i)=>Number(x)&Number(m.split('.')[i])).join('.');
const toMask=(l:number)=>[0,1,2,3].map(i=>Math.max(0,Math.min(8,l-8*i))).map(b=>256-2**(8-b)).map(x=>x===256?0:x).join('.');
function pfx(p?:string,dflt='0.0.0.0/0'):{ip:string;mask:string;len:number}{const s=p??dflt;const [a,b]=s.includes('/')?s.split('/'):s.split(' ');const m=b&&b.includes('.')?b:toMask(Number(b??32));return {ip:a,mask:m,len:len(m)};}
const U=(reason:string):IntentResult=>({kind:'unsupported',reason});

/** resolved params with lab defaults (so every intent produces runnable lines on any model) */
function P(d:Device,p:IntentParams){const dp=dataPorts(d);const port=N(d,p.port??p.iface??p.ports?.[0]??dp[0]);const port2=N(d,p.ports?.[1]??dp[1]??dp[0]);
 const ip=p.ip??'10.10.10.1',mask=p.mask??'255.255.255.0';
 return {...p,port,port2,ports:(p.ports??dp.slice(0,2)).map(x=>N(d,x)),slotPort:slot(d,p.port??p.iface??p.ports?.[0]??dp[0]),vlan:p.vlan??10,name:p.name??`VLAN${String(p.vlan??10).padStart(4,'0')}`,vlans:p.vlans??[p.vlan??10,20],native:p.native??1,voiceVlan:p.voiceVlan??20,
  ip,mask,len:len(mask),net:netOf(p.network&&/^\d+\.\d+\.\d+\.\d+$/.test(p.network)?p.network:ip,mask),nextHop:p.nextHop??p.gateway??p.gw??'10.10.10.254',gw:p.gw??p.gateway??'10.10.10.254',gwGiven:Boolean(p.gw||p.gateway),ospfPid:p.id??1,asn:p.asn??65001,remoteAs:p.remoteAs??p.neighbors?.[0]?.asn??65002,peer:p.neighbors?.[0]?.ip??'10.10.10.2',
  routerId:p.routerId??d.net?.ospf?.routerId??'1.1.1.1',area:p.area??'0',group:p.group??1,vip:p.vip??'10.10.10.254',priority:p.priority??110,channel:p.channel??p.id??1,lacp:p.lacp??'active',stpMode:p.stpMode??'rapid-pvst',
  poolName:p.poolName??p.name??'LAN',dns:p.dns??'8.8.8.8',helper:p.helper??p.server??'10.10.99.10',server:p.server??'10.10.99.10',aclName:p.aclName??p.acl??'WEB',dir:p.dir??'in',user:p.user??'admin',password:p.password??'Lab-Pass1',
  domain:p.domain??'lab.local',community:p.community??'labro',speed:p.speed??1000,duplex:p.duplex??'full',mtu:p.mtu??9000,target:p.target??'10.10.10.254',maxMac:p.maxMac??2,description:p.description??'to-host',ssid:p.ssid??'CORP',psk:p.psk??'Lab-Wifi-Pass1',
  /* the interface address was passed explicitly (FHRP intents never invent one); the irb/SVI's current address for Junos VRRP */
  /* IOS DHCP relay: a router's routed port; on a Catalyst the VLAN's SVI, unless only a port (routed, or `VlanN`) is named */
  iosRelayIf:d.kind==='router'||((p.port??p.iface)&&p.vlan===undefined)?port:`Vlan${p.vlan??10}`,
  ipGiven:Boolean(p.ip),curSvi:(()=>{const v=(d.net?.svis as Record<string,{ip?:string;mask?:string}>|undefined)?.[String(p.vlan??10)];return v?.ip&&v.mask?`${v.ip}/${len(v.mask)}`:undefined;})(),
  hostname:p.hostname??'LAB-SW1',route:(r=>({...r,ip:netOf(r.ip,r.mask)}))(pfx(p.prefix&&!/[/ ]/.test(p.prefix)&&p.mask?`${p.prefix} ${p.mask}`:p.prefix,'192.168.50.0/24')), /* {prefix, mask} (diagnose) or 'a.b.c.d/len'; a bare prefix without a mask is a host route */
  /* OSPF networks: [{network,wildcard,area}] (engine diagnose) or 'a.b.c.d/len' strings; default = the interface subnet */
  onets:(p.networks?.length?p.networks:[{network:p.network??netOf(ip,mask),mask,area:p.area??0}]).map(n=>{if(typeof n==='string'){const q=pfx(n);return {net:q.ip,wild:wild(q.mask),len:q.len,area:String(p.area??0)};}const m=n.mask??(n.wildcard?wild(n.wildcard):'255.255.255.0');return {net:n.network,wild:wild(m),len:len(m),area:String(n.area??p.area??0)};}),
  insideIf:N(d,p.insideIf??dp[1]??dp[0]),outsideIf:N(d,p.outsideIf??dp[0]),
  /* NAT (engine diagnose): inside interfaces, the ACL name, and the inside networks from `networks` or permit `rules` (src 'net wildcard') */
  natGiven:Boolean(p.networks?.length||p.rules?.some(r=>r.action==='permit'&&r.src)),insideIfs:(p.insideIfs?.length?p.insideIfs:[p.insideIf??dp[1]??dp[0]]).map(i=>N(d,i)),natAcl:p.aclName??p.acl??'1',
  natNets:(p.networks?.length?p.networks.map(n=>typeof n==='string'?{net:pfx(n).ip,wild:wild(pfx(n).mask)}:{net:n.network,wild:n.wildcard??wild(n.mask??'255.255.255.0')}):p.rules?.some(r=>r.action==='permit'&&r.src)?p.rules.filter(r=>r.action==='permit'&&r.src).map(r=>{const [a,w]=String(r.src).split(/\s+/);const c=a.includes('/')?pfx(a):undefined;return c?{net:c.ip,wild:wild(c.mask)}:{net:a,wild:w??'0.0.0.0'};}):[{net:netOf(ip,mask),wild:wild(mask)}]),distance:p.distance??250};}
type R=ReturnType<typeof P>;
/** licence / datasheet gate: unsupported on the model, or the licence the feature needs */
function gate(d:Device,feat:string):{unsupported?:string;licence?:string}{const fs=featureSupport(d,feat);if(!fs.supported){if(/not listed|No datasheet/.test(fs.note??''))return {};return {unsupported:`${feat.toUpperCase()} isn't supported on this model${fs.note?` — ${fs.note}`:''}`};}
 if(fs.licence&&flavorOf(d)==='ios'&&d.kind==='switch'){const need=fs.licence.toLowerCase();const have=licenceOf(d).level;const rank=(x:string)=>/premier/.test(x)?3:/advantage/.test(x)?2:1;if(rank(have)<rank(need))return {licence:/premier/.test(need)?'network-premier':'network-advantage'};}return {};}

// ------------------------------------------------------------------ Cisco IOS-XE (Catalyst switch vs ISR/C8300 router)
type DeepIntent='bgp-local-pref'|'bgp-as-prepend'|'bgp-route-reflector'|'bgp-community'|'vrf'|'vrf-interface'|'mpls-ldp'|'l3vpn'|'dot1x-port'|'radius-server'|'multicast-routing'|'pim-sparse'|'igmp-snooping'|'host-igmp-join'|'host-dot1x'|'bgp-neighbor'|'dot1x'|'aaa-dot1x'|'pim-rp'|'host-firewall-allow';
const DEEP=new Set<string>(['bgp-local-pref','bgp-as-prepend','bgp-route-reflector','bgp-community','vrf','vrf-interface','mpls-ldp','l3vpn','dot1x-port','radius-server','multicast-routing','pim-sparse','igmp-snooping','host-igmp-join','host-dot1x','bgp-neighbor','dot1x','aaa-dot1x','pim-rp','host-firewall-allow']);
type BaseIntent=Exclude<Intent,'interface-breakout'|'service-unsupported-transceiver'|'interface-fec'|DeepIntent>;
type Body=string[]|{u:string}|{gui:string[]}|{exec:string[]}|{note:string;body:string[]};
const IF=(n:string,...l:string[])=>[`interface ${n}`,...l.map(x=>` ${x}`),'exit'];
function ios(d:Device,i:BaseIntent,x:R,sw:boolean):Body{
 const noSw=(w:string)=>sw?undefined:{u:`${w} is a switch feature — ${d.kind==='router'?'this ISR/C8300 routes; use a Catalyst switch (or a subinterface for VLANs)':'not on this model'}`};
 switch(i){
  case 'hostname':return [`hostname ${x.hostname}`];
  case 'mgmt-ip':return sw?[...IF('Vlan1',`ip address ${x.ip} ${x.mask}`,'no shutdown'),`ip default-gateway ${x.gw}`]:[...IF(x.port,`ip address ${x.ip} ${x.mask}`,'no shutdown')];
  case 'save':return {exec:['write memory']};
  case 'vlan':return noSw('VLANs')??[`vlan ${x.vlan}`,` name ${x.name}`,'exit'];
  case 'access-port':{const sl=slot(d,x.port),wasR=Boolean(sl&&d.net?.ifaces?.[sl]?.routed);return noSw('Access ports')??[`vlan ${x.vlan}`,'exit',...IF(x.port,...(wasR?['switchport']:[]),'switchport mode access',`switchport access vlan ${x.vlan}`,'no shutdown')];}
  case 'trunk-port':{const sl=slot(d,x.port),wasR=Boolean(sl&&d.net?.ifaces?.[sl]?.routed);return noSw('Trunks')??IF(x.port,...(wasR?['switchport']:[]),'switchport mode trunk',`switchport trunk native vlan ${x.native}`,`switchport trunk allowed vlan ${x.vlans.join(',')}`,'no shutdown');}
  case 'trunk-allow-add':return noSw('Trunks')??IF(x.port,`switchport trunk allowed vlan add ${x.vlan}`);
  case 'voice-vlan':return noSw('Voice VLAN')??[`vlan ${x.voiceVlan}`,'exit',...IF(x.port,'switchport mode access',`switchport access vlan ${x.vlan}`,`switchport voice vlan ${x.voiceVlan}`)];
  case 'svi':return sw?['ip routing',...IF(`Vlan${x.vlan}`,`ip address ${x.ip} ${x.mask}`,'no shutdown')]:[...IF(x.port,'no shutdown'),...IF(`${x.port}.${x.vlan}`,`encapsulation dot1Q ${x.vlan}`,`ip address ${x.ip} ${x.mask}`)];
  case 'interface-ip':return IF(x.port,...(sw&&x.slotPort!=='Mgmt0'?['no switchport']:[]),`ip address ${x.ip} ${x.mask}`,'no shutdown');
  case 'description':return IF(x.port,`description ${x.description}`);
  case 'shutdown':return IF(x.port,'shutdown');case 'no-shutdown':return IF(x.port,'no shutdown');
  case 'speed-duplex':return IF(x.port,`speed ${x.speed}`,`duplex ${x.duplex}`);
  case 'interface-mtu':return sw?[`system mtu ${Math.min(9198,x.mtu)}`]:IF(x.port,`mtu ${Math.min(9216,x.mtu)}`);
  case 'ip-routing':return sw?['ip routing']:{note:'ISR/C8300 routers route by default — nothing to enable',body:[]};
  case 'static-route':return [`ip route ${x.route.ip} ${x.route.mask} ${x.nextHop}`];
  case 'default-route':return [`ip route 0.0.0.0 0.0.0.0 ${x.nextHop}`];
  case 'floating-route':return [`ip route 0.0.0.0 0.0.0.0 ${x.nextHop} ${x.distance}`];
  case 'ospf':return [`router ospf ${x.ospfPid}`,` router-id ${x.routerId}`,...x.onets.map(n=>` network ${n.net} ${n.wild} area ${n.area}`),'exit'];
  case 'ospf-passive-off':return ['router ospf 1',` no passive-interface ${x.port}`,'exit'];
  case 'eigrp':return ['router eigrp 100',` network ${x.net} ${wild(x.mask)}`,' no auto-summary','exit'];
  case 'rip':return ['router rip',' version 2',` network ${x.net}`,' no auto-summary','exit'];
  case 'bgp':return [`router bgp ${x.asn}`,` bgp router-id ${x.routerId}`,` neighbor ${x.peer} remote-as ${x.remoteAs}`,` network ${x.net} mask ${x.mask}`,'exit'];
  /* FHRP intents change only the group (VIP / priority / preempt); the interface address is typed only when explicitly given */
  case 'hsrp':{const ifn=sw?`Vlan${x.vlan}`:x.port;return IF(ifn,...(x.ipGiven?[`ip address ${x.ip} ${x.mask}`]:[]),`standby ${x.group} ip ${x.vip}`,`standby ${x.group} priority ${x.priority}`,`standby ${x.group} preempt`);}
  case 'vrrp':{const ifn=sw?`Vlan${x.vlan}`:x.port;return IF(ifn,...(x.ipGiven?[`ip address ${x.ip} ${x.mask}`]:[]),`vrrp ${x.group} ip ${x.vip}`,`vrrp ${x.group} priority ${x.priority}`);}
  case 'varp':return {u:'VARP (ip virtual-router) is Arista EOS; on Cisco use HSRP or VRRP'};
  case 'mlag':return {u:sw?'Catalyst has no MLAG/vPC — use StackWise Virtual (C9500/C9400) or a cross-stack EtherChannel':'routers have no MLAG'};
  case 'port-channel':return sw?[...x.ports.flatMap(p=>IF(p,`channel-group ${x.channel} mode ${x.lacp}`,'no shutdown')),...IF(`Port-channel${x.channel}`,'switchport mode trunk')]:[...x.ports.flatMap(p=>IF(p,`channel-group ${x.channel} mode ${x.lacp}`,'no shutdown'))];
  case 'stp-mode':return noSw('Spanning tree')??[`spanning-tree mode ${x.stpMode}`];
  case 'stp-root':return noSw('Spanning tree')??[`spanning-tree vlan ${x.vlan} root primary`];
  case 'portfast':return noSw('PortFast')??IF(x.port,'spanning-tree portfast');
  case 'bpduguard':return noSw('BPDU guard')??IF(x.port,'spanning-tree bpduguard enable');
  case 'dhcp-pool':{const h=x.net.split('.');const ex=exclPairs((x.excluded??[]).map(String));const runs=ex.length?ex:[{lo:`${h[0]}.${h[1]}.${h[2]}.1`,hi:`${h[0]}.${h[1]}.${h[2]}.10`}];
   /* IOS: `ip dhcp excluded-address low [high]` — one address or one range per line; exclusions come as runs ('A-B', Apply), IOS 'A B' (the Doctor) or single addresses (B6-1) */
   return [...runs.map(({lo,hi})=>lo===hi?`ip dhcp excluded-address ${lo}`:`ip dhcp excluded-address ${lo} ${hi}`),`ip dhcp pool ${x.poolName}`,` network ${x.net} ${x.mask}`,` default-router ${x.gw}`,` dns-server ${x.dns}`,'exit'];}
  case 'dhcp-relay':return IF(x.iosRelayIf,`ip helper-address ${x.helper}`);
  case 'nat-pat':{if(sw)return {u:'Catalyst switches do not do PAT for the LAN — configure NAT on the router or firewall'};const acl=String(x.natAcl);const nets=x.natNets;
   const aclLines=/^\d+$/.test(acl)?nets.map(n=>`access-list ${acl} permit ${n.net} ${n.wild}`):[`ip access-list standard ${acl}`,...nets.map(n=>` permit ${n.net} ${n.wild}`),'exit'];
   return [...aclLines,...x.insideIfs.flatMap(i=>IF(i,'ip nat inside')),...IF(x.outsideIf,'ip nat outside'),`ip nat inside source list ${acl} interface ${x.outsideIf} overload`];}
  case 'nat-inside':return sw?{u:'NAT runs on the router/firewall'}:IF(x.port,'ip nat inside');
  case 'nat-outside':return sw?{u:'NAT runs on the router/firewall'}:IF(x.port,'ip nat outside');
  case 'acl':return [`ip access-list extended ${x.aclName}`,...(x.rules??[{action:'permit',proto:'tcp',dst:x.target,dport:80}]).map(r=>` ${r.action} ${r.proto??'ip'} ${aclAddr(r.src,'ios')} ${aclAddr(r.dst,'ios')}${r.dport?` eq ${r.dport}`:''}`),'exit',...IF(sw?`Vlan${x.vlan}`:x.port,`ip access-group ${x.aclName} ${x.dir}`)];
  case 'acl-remove':return IF(sw?`Vlan${x.vlan}`:x.port,`no ip access-group ${x.aclName} ${x.dir}`);
  case 'ssh':return [`ip domain name ${x.domain}`,'crypto key generate rsa modulus 2048',`username ${x.user} privilege 15 secret ${x.password}`,'ip ssh version 2','line vty 0 15',' login local',' transport input ssh','exit'];
  case 'aaa':return ['aaa new-model','aaa authentication login default local',`username ${x.user} privilege 15 secret ${x.password}`];
  case 'ntp':return [`ntp server ${x.server}`];case 'snmp':return [`snmp-server community ${x.community} RO`];case 'syslog':return [`logging host ${x.server}`];
  case 'poe':{if(!sw)return {u:'routers do not source PoE'};const g=gate(d,'poe');if(g.unsupported)return {u:g.unsupported};return IF(x.port,'power inline auto');}
  case 'port-security':return noSw('Port security')??IF(x.port,'switchport mode access','switchport port-security',`switchport port-security maximum ${x.maxMac}`,'switchport port-security violation shutdown');
  case 'errdisable-recover':return IF(x.port,'shutdown','no shutdown');
  case 'dhcp-snooping-trust':return noSw('DHCP snooping')??IF(x.port,'ip dhcp snooping trust');
  case 'lldp':return ['lldp run'];case 'cdp':return ['cdp run'];
  case 'ping':return {exec:[`ping ${x.target}`]};case 'traceroute':return {exec:[`traceroute ${x.target}`]};
  case 'ssid-psk':return {u:'wired device — set the SSID on the AP or wireless controller'};
  case 'host-ip':case 'host-dhcp':return {u:'network device — use interface-ip / mgmt-ip'};}
}
// ------------------------------------------------------------------ Cisco NX-OS
function nxos(d:Device,i:BaseIntent,x:R):Body{
 switch(i){
  case 'hostname':return [`hostname ${x.hostname}`];
  case 'mgmt-ip':return [...IF('mgmt0',`ip address ${x.ip}/${x.len}`),'vrf context management',` ip route 0.0.0.0/0 ${x.gw}`,'exit'];
  case 'save':return {exec:['copy running-config startup-config']};
  case 'vlan':return [`vlan ${x.vlan}`,` name ${x.name}`,'exit'];
  case 'access-port':return [`vlan ${x.vlan}`,'exit',...IF(x.port,'switchport','switchport mode access',`switchport access vlan ${x.vlan}`,'no shutdown')];
  case 'trunk-port':return IF(x.port,'switchport','switchport mode trunk',`switchport trunk native vlan ${x.native}`,`switchport trunk allowed vlan ${x.vlans.join(',')}`,'no shutdown');
  case 'trunk-allow-add':return IF(x.port,`switchport trunk allowed vlan add ${x.vlan}`);
  case 'voice-vlan':return {u:'Nexus data-centre switches have no voice VLAN (IP phones attach to Catalyst access switches)'};
  case 'svi':return ['feature interface-vlan',...IF(`Vlan${x.vlan}`,`ip address ${x.ip}/${x.len}`,'no shutdown')];
  case 'interface-ip':return IF(x.port,...(x.slotPort==='Mgmt0'?[]:['no switchport']),`ip address ${x.ip}/${x.len}`,'no shutdown');
  case 'description':return IF(x.port,`description ${x.description}`);case 'shutdown':return IF(x.port,'shutdown');case 'no-shutdown':return IF(x.port,'no shutdown');
  case 'speed-duplex':return IF(x.port,`speed ${x.speed==='auto'?'auto':Number(x.speed)>=10000?x.speed:10000}`);
  case 'interface-mtu':return IF(x.port,`mtu ${Math.min(9216,x.mtu)}`);
  case 'ip-routing':return {note:'NX-OS routes by default — nothing to enable',body:[]};
  case 'static-route':return [`ip route ${x.route.ip}/${x.route.len} ${x.nextHop}`];case 'default-route':return [`ip route 0.0.0.0/0 ${x.nextHop}`];case 'floating-route':return [`ip route 0.0.0.0/0 ${x.nextHop} ${x.distance}`];
  case 'ospf':return ['feature ospf',`router ospf ${x.ospfPid}`,` router-id ${x.routerId}`,'exit',...IF(x.port,'no switchport',`ip address ${x.ip}/${x.len}`,`ip router ospf ${x.ospfPid} area 0.0.0.${x.area}`,'no shutdown')];
  case 'ospf-passive-off':return ['feature ospf','router ospf 1','exit',...IF(x.port,'no switchport',`ip address ${x.ip}/${x.len}`,`ip router ospf 1 area 0.0.0.${x.area}`,'no ip ospf passive-interface')];
  case 'eigrp':case 'rip':return {u:`${i.toUpperCase()} is not offered on this Nexus build — use OSPF or BGP`};
  case 'bgp':return ['feature bgp',`router bgp ${x.asn}`,` router-id ${x.routerId}`,` neighbor ${x.peer}`,`  remote-as ${x.remoteAs}`,'  address-family ipv4 unicast',' exit','exit'];
  case 'hsrp':return ['feature hsrp','feature interface-vlan',...IF(`Vlan${x.vlan}`,...(x.ipGiven?[`ip address ${x.ip}/${x.len}`]:[]),`hsrp ${x.group}`,` ip ${x.vip}`,` priority ${x.priority}`,' preempt','no shutdown')];
  /* AUDIT-2 A282: NX-OS supports VRRP (`feature vrrp`, interface `vrrp N` / `address` / `priority` / `no shutdown`) */
  case 'vrrp':return ['feature vrrp','feature interface-vlan',...IF(`Vlan${x.vlan}`,...(x.ipGiven?[`ip address ${x.ip}/${x.len}`]:[]),`vrrp ${x.group}`,` address ${x.vip}`,` priority ${x.priority}`,' no shutdown')];
  case 'varp':return {u:'VARP is Arista EOS; Nexus uses HSRP (or anycast gateway with VXLAN)'};
  case 'mlag':return ['feature vpc','feature lacp',...x.ports.flatMap(p=>IF(p,'switchport','channel-group 10 mode active','no shutdown')),...IF('port-channel10','switchport','switchport mode trunk','vpc peer-link','no shutdown'),'vpc domain 1',' peer-keepalive destination 192.168.0.2 source 192.168.0.1','exit'];
  case 'port-channel':return ['feature lacp',...x.ports.flatMap(p=>IF(p,'switchport',`channel-group ${x.channel} mode ${x.lacp}`,'no shutdown'))];
  case 'stp-mode':return [`spanning-tree mode ${x.stpMode==='mst'?'mst':'rapid-pvst'}`];case 'stp-root':return [`spanning-tree vlan ${x.vlan} priority 24576`];
  case 'portfast':return IF(x.port,'switchport','spanning-tree port type edge');case 'bpduguard':return IF(x.port,'spanning-tree bpduguard enable');
  case 'dhcp-pool':return {u:'NX-OS has no DHCP server — relay to a server (dhcp-relay)'};
  case 'dhcp-relay':return ['feature dhcp','feature interface-vlan',...IF(`Vlan${x.vlan}`,`ip dhcp relay address ${x.helper}`)];
  case 'nat-pat':case 'nat-inside':case 'nat-outside':return {u:'NAT is done on the edge router/firewall, not the Nexus fabric'};
  case 'acl':return [`ip access-list ${x.aclName}`,...(x.rules??[{action:'permit',proto:'tcp',dst:x.target,dport:80}]).map((r,k)=>` ${(k+1)*10} ${r.action} ${r.proto??'ip'} ${aclAddr(r.src,'nxos')} ${aclAddr(r.dst,'nxos')}${r.dport?` eq ${r.dport}`:''}`),'exit'];
  case 'acl-remove':return IF(x.port,`no ip access-group ${x.aclName} ${x.dir}`);
  case 'ssh':return ['feature ssh',`username ${x.user} password ${x.password} role network-admin`];
  case 'aaa':return [`username ${x.user} password ${x.password} role network-admin`];
  case 'ntp':return [`ntp server ${x.server} use-vrf management`];case 'snmp':return [`snmp-server community ${x.community} group network-operator`];case 'syslog':return [`logging server ${x.server}`];
  case 'poe':return {u:'Nexus switches do not source PoE'};case 'port-security':return {u:'port-security is an access-switch feature (not on this Nexus)'};
  case 'errdisable-recover':return IF(x.port,'shutdown','no shutdown');
  case 'dhcp-snooping-trust':return ['feature dhcp','ip dhcp snooping',...IF(x.port,'ip dhcp snooping trust')];
  case 'lldp':return ['feature lldp'];case 'cdp':return ['cdp enable'];
  case 'ping':return {exec:[`ping ${x.target}`]};case 'traceroute':return {exec:[`traceroute ${x.target}`]};
  case 'ssid-psk':return {u:'wired device'};case 'host-ip':case 'host-dhcp':return {u:'network device — use interface-ip / mgmt-ip'};}
}
// ------------------------------------------------------------------ Arista EOS
function eos(d:Device,i:BaseIntent,x:R):Body{const I=(n:string,...l:string[])=>[`interface ${n}`,...l.map(s=>`   ${s}`),'exit'];
 switch(i){
  case 'hostname':return [`hostname ${x.hostname}`];
  case 'mgmt-ip':return [...I('Management1',`ip address ${x.ip}/${x.len}`),`ip route 0.0.0.0/0 ${x.gw}`];
  case 'save':return {exec:['write memory']};
  case 'vlan':return [`vlan ${x.vlan}`,`   name ${x.name}`,'exit'];
  case 'access-port':{const sl=slot(d,x.port),wasR=Boolean(sl&&d.net?.ifaces?.[sl]?.routed);return [`vlan ${x.vlan}`,'exit',...I(x.port,...(wasR?['switchport']:[]),'switchport mode access',`switchport access vlan ${x.vlan}`,'no shutdown')];}
  case 'trunk-port':{const sl=slot(d,x.port),wasR=Boolean(sl&&d.net?.ifaces?.[sl]?.routed);return I(x.port,...(wasR?['switchport']:[]),'switchport mode trunk',`switchport trunk native vlan ${x.native}`,`switchport trunk allowed vlan ${x.vlans.join(',')}`,'no shutdown');}
  case 'trunk-allow-add':return I(x.port,`switchport trunk allowed vlan add ${x.vlan}`);
  case 'voice-vlan':return {u:'Arista data-centre switches here have no voice VLAN (phones attach to campus access switches)'};
  case 'svi':return ['ip routing',...I(`Vlan${x.vlan}`,`ip address ${x.ip}/${x.len}`,'no shutdown')];
  case 'interface-ip':return I(x.port,...(x.slotPort==='Mgmt0'?[]:['no switchport']),`ip address ${x.ip}/${x.len}`,'no shutdown');
  case 'description':return I(x.port,`description ${x.description}`);case 'shutdown':return I(x.port,'shutdown');case 'no-shutdown':return I(x.port,'no shutdown');
  /* AUDIT-2 A284: EOS supports `speed 10g|25g|auto` / `speed forced 10gfull` on most ports; only some media are fixed-rate */
  case 'speed-duplex':return {u:'EOS sets the rate with `speed 10g|25g|100g|auto` (or `speed forced 10gfull`) on most ports; this lab models the optic\'s rate (or a breakout: speed forced 25gfull on each lane) — fit a module for the rate you need'};
  case 'interface-mtu':return I(x.port,`mtu ${Math.min(9214,x.mtu)}`);
  case 'ip-routing':return ['ip routing'];
  case 'static-route':return [`ip route ${x.route.ip}/${x.route.len} ${x.nextHop}`];case 'default-route':return [`ip route 0.0.0.0/0 ${x.nextHop}`];case 'floating-route':return [`ip route 0.0.0.0/0 ${x.nextHop} ${x.distance}`];
  case 'ospf':return ['ip routing',`router ospf ${x.ospfPid}`,`   router-id ${x.routerId}`,...x.onets.map(n=>`   network ${n.net}/${n.len} area 0.0.0.${n.area}`),'exit'];
  case 'ospf-passive-off':return ['router ospf 1',`   no passive-interface ${x.port}`,'exit'];
  case 'eigrp':return {u:'EIGRP is Cisco-proprietary — Arista runs OSPF or BGP'};case 'rip':return {u:'RIP is not offered on EOS here — use OSPF or BGP'};
  case 'bgp':return ['ip routing',`router bgp ${x.asn}`,`   router-id ${x.routerId}`,`   neighbor ${x.peer} remote-as ${x.remoteAs}`,`   network ${x.net}/${x.len}`,'exit'];
  case 'hsrp':return {u:'HSRP is Cisco-proprietary — on Arista use VRRP or VARP (ip virtual-router)'};
  /* AUDIT A093 (verified in AUDIT-2 against the Arista VRRP chapter): EOS `vrrp N ipv4 A` / `vrrp N priority-level P` (older EOS used `vrrp N ip` / `vrrp N priority`). */
  case 'vrrp':return ['ip routing',...I(`Vlan${x.vlan}`,...(x.ipGiven?[`ip address ${x.ip}/${x.len}`]:[]),`vrrp ${x.group} ipv4 ${x.vip}`,`vrrp ${x.group} priority-level ${x.priority}`)];
  case 'varp':return ['ip routing','ip virtual-router mac-address 00:1c:73:00:00:99',...I(`Vlan${x.vlan}`,...(x.ipGiven?[`ip address ${x.ip}/${x.len}`]:[]),`ip virtual-router address ${x.vip}`)];
  case 'mlag':return ['vlan 4094','exit',...x.ports.flatMap(p=>I(p,'channel-group 10 mode active')),...I(`Port-Channel10`,'switchport mode trunk'),...I('Vlan4094','ip address 10.255.255.1/30'),'mlag configuration','   domain-id MLAG1','   local-interface Vlan4094','   peer-address 10.255.255.2','   peer-link Port-Channel10','exit'];
  case 'port-channel':return x.ports.flatMap(p=>I(p,`channel-group ${x.channel} mode ${x.lacp}`));
  /* EOS modes are mstp (default), rapid-pvst, backup and none: a per-VLAN request is rapid-pvst, never PVST+ */
  case 'stp-mode':return [`spanning-tree mode ${x.stpMode==='mst'?'mstp':'rapid-pvst'}`];case 'stp-root':{const sp=stpPriority(d,x.vlan);return [sp.mst?`spanning-tree mst ${sp.inst} priority 24576`:`spanning-tree vlan-id ${x.vlan} priority 24576`];} /* AUDIT-2 A276: EOS `vlan-id` in rapid-pvst; EOS defaults to MSTP, where per-VLAN priority does nothing, so set the VLAN's MST instance (same rule as the engine) */
  case 'portfast':return I(x.port,'spanning-tree portfast');case 'bpduguard':return I(x.port,'spanning-tree bpduguard enable');
  /* AUDIT-2 A274: EOS has a DHCP server since 4.22.1 (ISC Kea backend, `dhcp server`) — this lab does not model it yet */
  case 'dhcp-pool':return {u:'EOS 4.22.1+ has a DHCP server (`dhcp server`), but this lab does not model it — relay to a server (dhcp-relay) instead'};
  case 'dhcp-relay':return ['ip routing',...I(`Vlan${x.vlan}`,`ip helper-address ${x.helper}`)];
  case 'nat-pat':case 'nat-inside':case 'nat-outside':return {u:'NAT is done on the edge router/firewall, not the Arista fabric'};
  case 'acl':return [`ip access-list ${x.aclName}`,...(x.rules??[{action:'permit',proto:'tcp',dst:x.target,dport:80}]).map((r,k)=>`   ${(k+1)*10} ${r.action} ${r.proto??'ip'} ${aclAddr(r.src,'eos')} ${aclAddr(r.dst,'eos')}${r.dport?` eq ${r.dport}`:''}`),'exit'];
  case 'acl-remove':return I(x.port,`no ip access-group ${x.aclName} ${x.dir}`);
  case 'ssh':case 'aaa':return [`username ${x.user} privilege 15 secret ${x.password}`];
  case 'ntp':return [`ntp server ${x.server}`];case 'snmp':return [`snmp-server community ${x.community} ro`];case 'syslog':return [`logging host ${x.server}`];
  case 'poe':{const g=gate(d,'poe');if(g.unsupported||!/720xp|722xp|poe/i.test(String(d.modelKey)))return {u:g.unsupported??'this Arista model does not source PoE'};return I(x.port,'poe priority high');}
  case 'port-security':return I(x.port,'switchport mode access','switchport port-security',`switchport port-security mac-address maximum ${x.maxMac}`);
  case 'errdisable-recover':return I(x.port,'shutdown','no shutdown');
  case 'dhcp-snooping-trust':return {u:'DHCP snooping is not modelled on EOS here'};
  case 'lldp':return ['lldp run'];case 'cdp':return {u:'Arista does not run CDP — use LLDP'};
  case 'ping':return {exec:[`ping ${x.target}`]};case 'traceroute':return {exec:[`traceroute ${x.target}`]};
  case 'ssid-psk':return {u:'wired device'};case 'host-ip':case 'host-dhcp':return {u:'network device — use interface-ip / mgmt-ip'};}
}
// ------------------------------------------------------------------ Juniper Junos (set-style, committed)
function junos(d:Device,i:BaseIntent,x:R,sw:boolean):Body{const V=`v${x.vlan}`,fw=d.kind==='firewall',mgIf=/^(mx|srx|ptx)/.test(String(d.reference??d.modelKey))?'fxp0':'em0';const unit0=(p:string)=>`set interfaces ${p} unit 0`;
 const noSw=(w:string)=>sw?undefined:{u:fw?`${w} is an EX/QFX switching feature — SRX firewalls operate in flow/routed mode with security zones in this lab`:`${w} is an EX/QFX switching feature — this MX routes (use units with vlan-tagging)`};
 switch(i){
  case 'hostname':return [`set system host-name ${x.hostname}`];
  case 'mgmt-ip':return [`set interfaces ${mgIf} unit 0 family inet address ${x.ip}/${x.len}`];
  case 'save':return {note:'Junos saves on commit — nothing extra',body:[]};
  case 'vlan':return noSw('VLANs')??[`set vlans ${x.name.replace(/\s+/g,'-')} vlan-id ${x.vlan}`];
  /* an access port belongs to exactly one VLAN: delete the old membership first (Junos warns 'statement not found' if there was none) */
  case 'access-port':{const sl=slot(d,x.port),ic0=sl?d.net?.ifaces?.[sl]:undefined,hasInet=Boolean(ic0?.ip||ic0?.routed),rawOa=ic0?.ospfArea as number|{area:number}|undefined,oa=rawOa!==undefined?(typeof rawOa==='number'?rawOa:rawOa.area):undefined;return noSw('Access ports')??[`set vlans ${V} vlan-id ${x.vlan}`,...(hasInet?[`delete ${unit0(x.port).replace(/^set /,'')} family inet`]:[]),...(oa!==undefined?[`delete protocols ospf area ${[24,16,8,0].map(sh=>Math.floor(oa/2**sh)%256).join('.')} interface ${x.port}.0`]:[]),`delete ${unit0(x.port).replace(/^set /,'')} family ethernet-switching vlan`,`${unit0(x.port)} family ethernet-switching interface-mode access`,`${unit0(x.port)} family ethernet-switching vlan members ${V}`];}
  case 'trunk-port':{const sl=slot(d,x.port),ic0=sl?d.net?.ifaces?.[sl]:undefined,hasInet=Boolean(ic0?.ip||ic0?.routed),rawOa=ic0?.ospfArea as number|{area:number}|undefined,oa=rawOa!==undefined?(typeof rawOa==='number'?rawOa:rawOa.area):undefined;return noSw('Trunks')??[...x.vlans.map(v=>`set vlans v${v} vlan-id ${v}`),...(hasInet?[`delete ${unit0(x.port).replace(/^set /,'')} family inet`]:[]),...(oa!==undefined?[`delete protocols ospf area ${[24,16,8,0].map(sh=>Math.floor(oa/2**sh)%256).join('.')} interface ${x.port}.0`]:[]),`delete ${unit0(x.port).replace(/^set /,'')} family ethernet-switching vlan`,`${unit0(x.port)} family ethernet-switching interface-mode trunk`,...x.vlans.map(v=>`${unit0(x.port)} family ethernet-switching vlan members v${v}`),...(x.native!==1?[`set interfaces ${x.port} native-vlan-id ${x.native}`]:[])];}
  case 'trunk-allow-add':return noSw('Trunks')??[`set vlans ${V} vlan-id ${x.vlan}`,`${unit0(x.port)} family ethernet-switching vlan members ${V}`];
  case 'voice-vlan':return noSw('Voice VLAN')??[`set vlans v${x.vlan} vlan-id ${x.vlan}`,`set vlans v${x.voiceVlan} vlan-id ${x.voiceVlan}`,`${unit0(x.port)} family ethernet-switching interface-mode access`,`${unit0(x.port)} family ethernet-switching vlan members v${x.vlan}`,`set switch-options voip interface ${x.port} vlan v${x.voiceVlan}`];
  case 'svi':return noSw('IRB interfaces')??[`set vlans ${V} vlan-id ${x.vlan}`,`set interfaces irb unit ${x.vlan} family inet address ${x.ip}/${x.len}`,`set vlans ${V} l3-interface irb.${x.vlan}`];
  case 'interface-ip':return [...(sw&&x.slotPort!=='Mgmt0'?[`delete ${unit0(x.port).replace(/^set /,'')} family ethernet-switching`]:[]),`${unit0(x.port)} family inet address ${x.ip}/${x.len}`];
  case 'description':return [`set interfaces ${x.port} description "${x.description}"`];
  case 'shutdown':return [`set interfaces ${x.port} disable`];case 'no-shutdown':return [`delete interfaces ${x.port} disable`];
  case 'speed-duplex':return [`set interfaces ${x.port} ether-options speed ${Number(x.speed)>=1000?`${Number(x.speed)/1000}g`:`${x.speed}m`}`];
  case 'interface-mtu':return [`set interfaces ${x.port} mtu ${Math.min(9216,x.mtu)}`];
  case 'ip-routing':return {note:'Junos routes between interfaces/IRBs by default — nothing to enable',body:[]};
  case 'static-route':return [`set routing-options static route ${x.route.ip}/${x.route.len} next-hop ${x.nextHop}`];case 'default-route':return [`set routing-options static route 0.0.0.0/0 next-hop ${x.nextHop}`];
  case 'floating-route':return [`set routing-options static route 0.0.0.0/0 qualified-next-hop ${x.nextHop} preference ${x.distance}`];
  case 'ospf':return [`set routing-options router-id ${x.routerId}`,`${unit0(x.port)} family inet address ${x.ip}/${x.len}`,`set protocols ospf area 0.0.0.${x.area} interface ${x.port}`];
  case 'ospf-passive-off':return [`delete protocols ospf area 0.0.0.${x.area} interface ${x.port} passive`];
  case 'eigrp':return {u:'EIGRP is Cisco-proprietary — Junos runs OSPF, IS-IS or BGP'};case 'rip':return {u:'RIP is not modelled on Junos here — use OSPF'};
  case 'bgp':return [`set routing-options autonomous-system ${x.asn}`,`set protocols bgp group EBGP type external`,`set protocols bgp group EBGP neighbor ${x.peer} peer-as ${x.remoteAs}`];
  case 'hsrp':return {u:'HSRP is Cisco-proprietary — Junos uses VRRP'};
  case 'vrrp':{const nr=noSw('VRRP on IRB');if(nr)return nr;const cur=x.ipGiven?`${x.ip}/${x.len}`:x.curSvi;if(!cur)return {u:`on Junos a VRRP group lives under the irb.${x.vlan} address — configure the interface address first (interface-ip / svi)`};
   return [...(x.ipGiven?[`set vlans ${V} vlan-id ${x.vlan}`,`set vlans ${V} l3-interface irb.${x.vlan}`]:[]),`set interfaces irb unit ${x.vlan} family inet address ${cur} vrrp-group ${x.group} virtual-address ${x.vip}`,`set interfaces irb unit ${x.vlan} family inet address ${cur} vrrp-group ${x.group} priority ${x.priority}`];}
  case 'varp':return {u:'VARP is Arista EOS — Junos uses VRRP'};case 'mlag':return {u:'MC-LAG is not modelled on Junos in this lab — use Virtual Chassis or LACP to one switch'};
  case 'port-channel':return ['set chassis aggregated-devices ethernet device-count 4',...x.ports.map(p=>`set interfaces ${p} ether-options 802.3ad ae${x.channel-1}`),`set interfaces ae${x.channel-1} aggregated-ether-options lacp ${x.lacp==='on'?'active':x.lacp}`];
  case 'stp-mode':return noSw('Spanning tree')??['set protocols rstp'];case 'stp-root':return noSw('Spanning tree')??['set protocols rstp bridge-priority 24k'];
  case 'portfast':return noSw('Edge ports')??[`set protocols rstp interface ${x.port} edge`];case 'bpduguard':return noSw('BPDU protection')??['set protocols rstp bpdu-block-on-edge'];
  case 'dhcp-pool':return [`set access address-assignment pool ${x.poolName} family inet network ${x.net}/${x.len}`,`set access address-assignment pool ${x.poolName} family inet dhcp-attributes router ${x.gw}`,`set access address-assignment pool ${x.poolName} family inet dhcp-attributes name-server ${x.dns}`,`set system services dhcp-local-server group LAN interface irb.${x.vlan}`];
  case 'dhcp-relay':return [`set forwarding-options dhcp-relay server-group SRV ${x.helper}`,`set forwarding-options dhcp-relay group LAN active-server-group SRV`,`set forwarding-options dhcp-relay group LAN interface irb.${x.vlan}`];
  case 'nat-pat':if(fw){const ins=x.insideIfs[0]??x.port,outIf=x.outsideIf??x.port2;return [`set security zones security-zone trust interfaces ${ins}.0`,`set security zones security-zone untrust interfaces ${outIf}.0`,'set security policies from-zone trust to-zone untrust policy allow-out match source-address any','set security policies from-zone trust to-zone untrust policy allow-out match destination-address any','set security policies from-zone trust to-zone untrust policy allow-out match application any','set security policies from-zone trust to-zone untrust policy allow-out then permit','set security nat source rule-set PAT from zone trust','set security nat source rule-set PAT to zone untrust','set security nat source rule-set PAT rule r1 match source-address 0.0.0.0/0','set security nat source rule-set PAT rule r1 then source-nat interface'];}
   return {u:d.modelKey==='mx204'?'an MX204 cannot PAT: its inline NAT is one-to-one only, and port translation needs a services card (MS-MPC / MX-SPC3) it has no slot for — do PAT on an SRX (security nat source) or the firewall'
   :sw?'EX / QFX switches do not do source NAT — configure it on the SRX or the firewall':'source NAT on Juniper runs on SRX (security nat source) or MX services cards — not modelled on this Junos lab model'};
  case 'nat-inside':return fw?[`set security zones security-zone trust interfaces ${x.port}.0`]:{u:sw?'EX / QFX switches do not do source NAT — configure it on the SRX or the firewall':'configure NAT on an SRX firewall (security zones / security nat source)'};
  case 'nat-outside':return fw?[`set security zones security-zone untrust interfaces ${x.port}.0`]:{u:sw?'EX / QFX switches do not do source NAT — configure it on the SRX or the firewall':'configure NAT on an SRX firewall (security zones / security nat source)'};
  /* AUDIT-2 A264: each rule becomes a term matching protocol / port / addresses, then an explicit final discard */
  case 'acl':{const F=`set firewall family inet filter ${x.aclName}`;const rs=x.rules??[{action:'permit' as const,proto:'tcp',dst:x.target,dport:80}];const pfx=(v:string)=>v.includes('/')?v:`${v}/32`;
   return [...rs.flatMap((r,k)=>{const t=`${F} term t${k+1}`;return [...(r.src&&r.src!=='any'?[`${t} from source-address ${pfx(r.src)}`]:[]),...(r.dst&&r.dst!=='any'?[`${t} from destination-address ${pfx(r.dst)}`]:[]),...(r.proto&&r.proto!=='ip'?[`${t} from protocol ${r.proto}`]:[]),...(r.dport?[`${t} from destination-port ${r.dport}`]:[]),`${t} then ${r.action==='permit'?'accept':'discard'}`];}),`${F} term t${rs.length+1} then discard`];}
  case 'acl-remove':return [`delete interfaces irb unit ${x.vlan} family inet filter ${x.dir==='in'?'input':'output'}`];
  case 'ssh':return ['set system services ssh',`set system login user ${x.user} class super-user authentication plain-text-password-value ${x.password}`];
  case 'aaa':return [`set system login user ${x.user} class super-user authentication plain-text-password-value ${x.password}`];
  case 'ntp':return [`set system ntp server ${x.server}`];case 'snmp':return [`set snmp community ${x.community} authorization read-only`];case 'syslog':return [`set system syslog host ${x.server} any info`];
  case 'poe':{if(!sw)return {u:'MX routers do not source PoE'};const g=gate(d,'poe');if(g.unsupported)return {u:g.unsupported};return [`set poe interface ${x.port}`];}
  case 'port-security':return {u:'Junos MAC limiting (switch-options interface mac-limit) is not modelled here'};
  case 'errdisable-recover':return [`set interfaces ${x.port} disable`,`delete interfaces ${x.port} disable`];
  case 'dhcp-snooping-trust':return noSw('DHCP security')??[`set vlans ${V} vlan-id ${x.vlan}`,`set vlans ${V} forwarding-options dhcp-security`,`set vlans ${V} forwarding-options dhcp-security group TRUSTED overrides trusted`,`set vlans ${V} forwarding-options dhcp-security group TRUSTED interface ${x.port}`];
  case 'lldp':return ['set protocols lldp interface all'];case 'cdp':return {u:'Juniper does not run CDP — use LLDP'};
  case 'ping':return {exec:[`ping ${x.target} count 5`]};case 'traceroute':return {exec:[`traceroute ${x.target}`]};
  case 'ssid-psk':return {u:'wired device'};case 'host-ip':case 'host-dhcp':return {u:'network device — use interface-ip / mgmt-ip'};}
}
// ------------------------------------------------------------------ HPE Aruba AOS-CX
function aoscx(d:Device,i:BaseIntent,x:R):Body{const I=(n:string,...l:string[])=>[`interface ${n}`,...l.map(s=>`    ${s}`),'exit'];
 switch(i){
  case 'hostname':return [`hostname ${x.hostname}`];
  case 'mgmt-ip':return I('mgmt','no shutdown',`ip static ${x.ip}/${x.len}`,`default-gateway ${x.gw}`);
  case 'save':return {exec:['write memory']};
  case 'vlan':return [`vlan ${x.vlan}`,`    name ${x.name}`,'exit'];
  case 'access-port':return [`vlan ${x.vlan}`,'exit',...I(x.port,'no shutdown','no routing',`vlan access ${x.vlan}`)];
  case 'trunk-port':return [...x.vlans.map(v=>[`vlan ${v}`,'exit']).flat(),...I(x.port,'no shutdown','no routing',`vlan trunk native ${x.native}`,`vlan trunk allowed ${x.vlans.join(',')}`)];
  case 'trunk-allow-add':return [`vlan ${x.vlan}`,'exit',...I(x.port,`vlan trunk allowed ${x.vlan}`)];
  case 'voice-vlan':return [`vlan ${x.voiceVlan}`,'    voice','exit',...I(x.port,'no routing',`vlan access ${x.vlan}`)];
  case 'svi':return [`vlan ${x.vlan}`,'exit',...I(`vlan ${x.vlan}`,`ip address ${x.ip}/${x.len}`)];
  case 'interface-ip':return x.slotPort==='Mgmt0'?I('mgmt','no shutdown',`ip static ${x.ip}/${x.len}`):I(x.port,'no shutdown','routing',`ip address ${x.ip}/${x.len}`);
  case 'description':return I(x.port,`description ${x.description}`);case 'shutdown':return I(x.port,'shutdown');case 'no-shutdown':return I(x.port,'no shutdown');
  case 'speed-duplex':return I(x.port,`speed ${x.speed==='auto'?'auto':Number(x.speed)>=10000?`${Number(x.speed)/1000}g-full`:`${x.speed}-full`}`);
  case 'interface-mtu':return I(x.port,`mtu ${Math.min(9198,x.mtu)}`);
  case 'ip-routing':return {note:'AOS-CX routes between SVIs/routed ports by default — nothing to enable',body:[]};
  case 'static-route':return [`ip route ${x.route.ip}/${x.route.len} ${x.nextHop}`];case 'default-route':return [`ip route 0.0.0.0/0 ${x.nextHop}`];case 'floating-route':return [`ip route 0.0.0.0/0 ${x.nextHop} distance ${x.distance}`];
  case 'ospf':return [`router ospf ${x.ospfPid}`,`    router-id ${x.routerId}`,`    area 0.0.0.${x.area}`,'exit',...I(x.port,'no shutdown','routing',`ip address ${x.ip}/${x.len}`,`ip ospf ${x.ospfPid} area 0.0.0.${x.area}`)];
  case 'ospf-passive-off':return {u:'OSPF passive interfaces are not modelled on AOS-CX here — an interface with ip ospf … area is active'};
  case 'eigrp':return {u:'EIGRP is Cisco-proprietary — AOS-CX runs OSPF or BGP'};case 'rip':return {u:'RIP is not offered on AOS-CX here — use OSPF'};
  case 'bgp':return [`router bgp ${x.asn}`,`    bgp router-id ${x.routerId}`,`    neighbor ${x.peer} remote-as ${x.remoteAs}`,'exit'];
  case 'hsrp':return {u:'HSRP is Cisco-proprietary — AOS-CX uses VRRP or VSX active-gateway'};
  case 'vrrp':return [...(x.ipGiven?[`vlan ${x.vlan}`,'exit']:[]),'router vrrp enable',...I(`vlan ${x.vlan}`,...(x.ipGiven?[`ip address ${x.ip}/${x.len}`]:[]),`vrrp ${x.group} address-family ipv4`,`    address ${x.vip} primary`,`    priority ${x.priority}`,'    no shutdown','    exit')];
  case 'varp':return [...(x.ipGiven?[`vlan ${x.vlan}`,'exit']:[]),...I(`vlan ${x.vlan}`,...(x.ipGiven?[`ip address ${x.ip}/${x.len}`]:[]),`active-gateway ip mac 12:00:00:00:01:00`,`active-gateway ip ${x.vip}`)];
  case 'mlag':return {u:'VSX pairs need two AOS-CX switches with an ISL — use the VSX wizard steps (inter-switch-link, role, keepalive) on both'};
  case 'port-channel':return [...I(`lag ${x.channel}`,'no shutdown',`lacp mode ${x.lacp==='on'?'active':x.lacp}`),...x.ports.flatMap(p=>I(p,'no shutdown',`lag ${x.channel}`))];
  case 'stp-mode':return ['spanning-tree',`spanning-tree mode ${x.stpMode==='mst'?'mstp':'rpvst'}`]; /* the mode always typed: a bare `spanning-tree` keeps the current one */
  case 'stp-root':{const sp=stpPriority(d,x.vlan);return ['spanning-tree',sp.mst?(sp.inst===0?'spanning-tree priority 6':`spanning-tree instance ${sp.inst} priority 6`):`spanning-tree vlan ${x.vlan} priority 6`];} /* AUDIT-2 A277: under RPVST the root priority is per VLAN (value × 4096); AOS-CX defaults to MSTP, where it is the CIST (`spanning-tree priority`) or the VLAN's instance (task 7, the engine's rule) */
  case 'portfast':return I(x.port,'spanning-tree port-type admin-edge');case 'bpduguard':return I(x.port,'spanning-tree bpdu-guard');
  case 'dhcp-pool':{const h=x.net.split('.');return ['dhcp-server vrf default',`    pool ${x.poolName}`,`        range ${h[0]}.${h[1]}.${h[2]}.100 ${h[0]}.${h[1]}.${h[2]}.200 prefix-len ${x.len}`,`        default-router ${x.gw}`,`        dns-server ${x.dns}`,'        exit','    enable','    exit'];}
  case 'dhcp-relay':return [`vlan ${x.vlan}`,'exit',...I(`vlan ${x.vlan}`,`ip helper-address ${x.helper}`)];
  case 'nat-pat':case 'nat-inside':case 'nat-outside':return {u:'AOS-CX switches do not do NAT — configure it on the gateway/firewall'};
  case 'acl':return [`access-list ip ${x.aclName}`,...(x.rules??[{action:'permit',proto:'tcp',dst:x.target,dport:80}]).map((r,k)=>`    ${(k+1)*10} ${r.action} ${r.proto??'any'} ${r.src??'any'} ${r.dst??'any'}${r.dport?` eq ${r.dport}`:''}`),'exit',...I(x.port,`apply access-list ip ${x.aclName} ${x.dir}`)];
  case 'acl-remove':return [`no access-list ip ${x.aclName}`];
  case 'ssh':return ['ssh server vrf default',`user ${x.user} group administrators password plaintext ${x.password}`];
  case 'aaa':return [`user ${x.user} group administrators password plaintext ${x.password}`];
  case 'ntp':return [`ntp server ${x.server} iburst`,'ntp enable'];case 'snmp':return [`snmp-server community ${x.community}`];case 'syslog':return [`logging ${x.server}`];
  case 'poe':{const g=gate(d,'poe');if(g.unsupported)return {u:g.unsupported};return I(x.port,'power-over-ethernet allocate-by class');}
  case 'port-security':return {u:'AOS-CX port security (port-access) is not modelled here'};
  case 'errdisable-recover':return I(x.port,'shutdown','no shutdown');
  case 'dhcp-snooping-trust':return {u:'DHCPv4 snooping is not modelled on AOS-CX here'};
  case 'lldp':return I(x.port,'lldp transmit','lldp receive');case 'cdp':return {u:'AOS-CX receives CDP but does not transmit it — use LLDP'};
  case 'ping':return {exec:[`ping ${x.target}`]};case 'traceroute':return {exec:[`traceroute ${x.target}`]};
  case 'ssid-psk':return {u:'wired device'};case 'host-ip':case 'host-dhcp':return {u:'network device — use interface-ip / mgmt-ip'};}
}
// ------------------------------------------------------------------ Fortinet FortiOS (FortiGate) / FortiSwitchOS
const fosBlock=(sec:string,edit:string|undefined,sets:string[],subs:string[]=[])=>[`config ${sec}`,...(edit!==undefined?[`    edit ${edit}`,...sets.map(s=>`        set ${s}`),...subs,'    next']:sets.map(s=>`    set ${s}`)),'end'];
function fortios(d:Device,i:BaseIntent,x:R,sw:boolean):Body{const q=(s:string)=>`"${s}"`;
 const noSw=(w:string)=>sw?{u:`${w} is a FortiGate feature — this FortiSwitch is managed by a FortiGate (FortiLink)`}:undefined;
 switch(i){
  case 'hostname':return fosBlock('system global',undefined,[`hostname ${q(x.hostname)}`]);
  case 'mgmt-ip':case 'interface-ip':return sw?fosBlock('system interface',q('internal'),[`ip ${x.ip} ${x.mask}`,'allowaccess ping https ssh']):fosBlock('system interface',q(x.port),[`ip ${x.ip} ${x.mask}`,'allowaccess ping https ssh']);
  case 'save':return {note:'FortiOS saves every change immediately — nothing extra',body:[]};
  case 'vlan':return sw?fosBlock('switch vlan',String(x.vlan),[`description ${q(x.name)}`]):fosBlock('system interface',q(`vlan${x.vlan}`),['vdom "root"',`interface ${q(x.port)}`,`vlanid ${x.vlan}`]);
  case 'svi':return sw?fosBlock('system interface',q(`vlan${x.vlan}`),[`vlanid ${x.vlan}`,'interface "internal"',`ip ${x.ip} ${x.mask}`,'allowaccess ping https ssh']):fosBlock('system interface',q(`vlan${x.vlan}`),['vdom "root"',`interface ${q(x.port)}`,`vlanid ${x.vlan}`,`ip ${x.ip} ${x.mask}`,'allowaccess ping https ssh']);
  case 'access-port':return sw?[...fosBlock('switch vlan',String(x.vlan),[]),...fosBlock('switch interface',q(x.port),[`native-vlan ${x.vlan}`])]:{u:'FortiGate ports are routed — use interface-ip or a VLAN subinterface (svi)'};
  case 'trunk-port':return sw?[...x.vlans.flatMap(v=>fosBlock('switch vlan',String(v),[])),...fosBlock('switch interface',q(x.port),[`native-vlan ${x.native}`,`allowed-vlans ${x.vlans.join(' ')}`])]:{u:'FortiGate ports are routed — trunk VLANs are VLAN subinterfaces (svi)'};
  case 'trunk-allow-add':return sw?[...fosBlock('switch vlan',String(x.vlan),[]),...fosBlock('switch interface',q(x.port),[`allowed-vlans ${x.vlan}`])]:{u:'FortiGate ports are routed'};
  case 'voice-vlan':return sw?[...fosBlock('switch vlan',String(x.voiceVlan),[]),...fosBlock('switch lldp-profile',q('voice'),[],['        config med-network-policy','            edit "voice"','                set status enable',`                set vlan ${x.voiceVlan}`,'            next','        end'])]:{u:'voice VLANs live on the access switch'};
  case 'description':return sw&&x.slotPort==='Mgmt0'?fosBlock('system interface',q('internal'),[`description ${q(x.description)}`]):fosBlock(sw?'switch interface':'system interface',q(x.port),[`description ${q(x.description)}`]);
  case 'shutdown':return sw?fosBlock('switch physical-port',q(x.port),['status down']):fosBlock('system interface',q(x.port),['status down']);
  case 'no-shutdown':return sw?fosBlock('switch physical-port',q(x.port),['status up']):fosBlock('system interface',q(x.port),['status up']);
  case 'speed-duplex':return fosBlock(sw?'switch interface':'system interface',q(x.port),[`speed ${x.speed==='auto'?'auto':`${x.speed}${x.duplex==='half'?'half':'full'}`}`]);
  case 'interface-mtu':return sw?{u:'set the MTU from the FortiGate'}:fosBlock('system interface',q(x.port),['mtu-override enable',`mtu ${Math.min(9216,x.mtu)}`]);
  case 'ip-routing':return {note:'FortiOS routes between interfaces by default (traffic still needs a firewall policy)',body:[]};
  case 'static-route':return fosBlock('router static','0',[`dst ${x.route.ip} ${x.route.mask}`,`gateway ${x.nextHop}`,`device ${q(x.outsideIf)}`]);
  case 'default-route':return fosBlock('router static','0',[`gateway ${x.nextHop}`,`device ${q(x.outsideIf)}`]);
  case 'floating-route':return fosBlock('router static','0',[`gateway ${x.nextHop}`,`device ${q(x.outsideIf)}`,`distance ${Math.min(255,x.distance)}`]);
  case 'ospf':return noSw('OSPF')??['config router ospf',`    set router-id ${x.routerId}`,'    config area','        edit 0.0.0.0','        next','    end','    config network','        edit 1',`            set prefix ${x.net} ${x.mask}`,'            set area 0.0.0.0','        next','    end','end'];
  case 'ospf-passive-off':return noSw('OSPF')??['config router ospf','    unset passive-interface','end'];
  case 'eigrp':return {u:'EIGRP is Cisco-proprietary'};case 'rip':return {u:'RIP on FortiOS is not modelled in this lab — use static routes, OSPF or BGP'};
  case 'bgp':return noSw('BGP')??['config router bgp',`    set as ${x.asn}`,`    set router-id ${x.routerId}`,'    config neighbor',`        edit ${q(x.peer)}`,`            set remote-as ${x.remoteAs}`,'        next','    end','    config network','        edit 1',`            set prefix ${x.net} ${x.mask}`,'        next','    end','end'];
  case 'hsrp':case 'vrrp':case 'varp':case 'mlag':return {u:sw?'FortiSwitch gateway redundancy is configured on the FortiGate':'FortiGate redundancy is an HA cluster (config system ha), not a first-hop protocol'};
  case 'port-channel':return sw?fosBlock('switch trunk',q(`trk${x.channel}`),[`members ${x.ports.map(q).join(' ')}`,`mode lacp-${x.lacp==='passive'?'passive':'active'}`]):fosBlock('system interface',q(`agg${x.channel}`),['vdom "root"','type aggregate',`member ${x.ports.map(q).join(' ')}`]);
  /* a standalone FortiSwitch (as the build plan configures it) runs MSTP: instance "0" (the CIST) carries every VLAN, so its priority
     roots them all; there is no mode to pick. Under FortiLink the FortiGate pushes the same setting (switch-controller managed-switch) */
  case 'stp-mode':return sw?{u:'FortiSwitchOS runs MSTP (no mode to choose); instance 0 carries every VLAN'}:{u:'FortiGate ports are routed — no spanning tree'};
  case 'stp-root':return sw?fosBlock('switch stp instance',q('0'),['priority 24576']):{u:'FortiGate ports are routed — no spanning tree'};
  case 'portfast':return sw?fosBlock('switch interface',q(x.port),['edge-port enabled']):{u:'routed ports have no STP edge mode'};
  case 'bpduguard':return sw?fosBlock('switch interface',q(x.port),['stp-state enabled','edge-port enabled']):{u:'routed ports have no BPDU guard'};
  case 'dhcp-pool':{const h=x.net.split('.');return noSw('DHCP server')??fosBlock('system dhcp server','0',[`interface ${q(x.port)}`,`default-gateway ${x.gw}`,`netmask ${x.mask}`,`dns-server1 ${x.dns}`],['        config ip-range','            edit 1',`                set start-ip ${h[0]}.${h[1]}.${h[2]}.100`,`                set end-ip ${h[0]}.${h[1]}.${h[2]}.200`,'            next','        end']);}
  case 'dhcp-relay':return {u:'DHCP relay on FortiOS (dhcp-relay-service on the interface) is not modelled here — run the DHCP server on the FortiGate'};
  case 'nat-pat':{if(sw)return {u:'FortiSwitch does not do NAT — configure it on the FortiGate'};const given=Boolean(x.natGiven);const objs=x.natNets.map(n=>({name:`LAN-${n.net}`,net:n.net,mask:wild(n.wild)}));
   /* inside networks become address objects the NAT policy matches (FortiOS has no ACL for NAT) */
   return [...(given?['config firewall address',...objs.flatMap(o=>[`    edit "${o.name}"`,`        set subnet ${o.net} ${o.mask}`,'    next']),'end']:[]),...fosBlock('firewall policy','0',['name "lan-to-wan"',`srcintf ${x.insideIfs.map(q).join(' ')}`,`dstintf ${q(x.outsideIf)}`,`srcaddr ${given?objs.map(o=>`"${o.name}"`).join(' '):'"all"'}`,'dstaddr "all"','action accept','schedule "always"','service "ALL"','nat enable'])];}
  case 'nat-inside':case 'nat-outside':return {u:'FortiOS NATs per firewall policy (set nat enable) — use nat-pat'};
  case 'acl':return noSw('Firewall policy')??fosBlock('firewall policy','0',[`name ${q(x.aclName)}`,`srcintf ${q(x.insideIf)}`,`dstintf ${q(x.outsideIf)}`,'srcaddr "all"','dstaddr "all"','action accept','schedule "always"','service "HTTP"']);
  case 'acl-remove':return {u:'on FortiOS remove or disable the firewall policy (config firewall policy → delete N)'};
  case 'ssh':return fosBlock('system interface',q(sw?'internal':x.port),['allowaccess ping https ssh']);
  case 'aaa':return fosBlock('system admin',q(x.user),['accprofile "super_admin"',`password ${x.password}`]);
  case 'ntp':return ['config system ntp','    set ntpsync enable','    set type custom','    config ntpserver','        edit 1',`            set server ${q(x.server)}`,'        next','    end','end'];
  case 'snmp':return fosBlock('system snmp community','1',[`name ${q(x.community)}`]);
  case 'syslog':return fosBlock('log syslogd setting',undefined,['status enable',`server ${q(x.server)}`]);
  case 'poe':return sw?fosBlock('switch interface',q(x.port),['poe-status enable']):{u:'FortiGate ports do not source PoE'};
  case 'port-security':return {u:'FortiSwitch port security is set from the FortiGate (switch-controller)'};
  case 'errdisable-recover':return sw?{u:'bounce the port from the FortiGate'}:[...fosBlock('system interface',q(x.port),['status down']),...fosBlock('system interface',q(x.port),['status up'])];
  case 'dhcp-snooping-trust':return {u:sw?'FortiSwitch DHCP snooping trust is set from the FortiGate (switch-controller) — not modelled here':'routed FortiGate ports do not snoop DHCP'};
  case 'lldp':return sw?fosBlock('switch interface',q(x.port),['lldp-status tx-rx']):fosBlock('system interface',q(x.port),['lldp-transmission enable']);
  case 'cdp':return {u:'Fortinet does not run CDP — use LLDP'};
  case 'ping':return {exec:[`execute ping ${x.target}`]};case 'traceroute':return {exec:[`execute traceroute ${x.target}`]};
  case 'ssid-psk':return sw?{u:'wired device'}:{gui:['FortiGate GUI › WiFi & Switch Controller › SSIDs › Create New',`Name/SSID ${x.ssid}, Security mode WPA2 Personal, Pre-shared key ${x.psk}`,'OK, then assign the SSID to the FortiAP profile']};
  case 'host-ip':case 'host-dhcp':return {u:'network device — use interface-ip'};}
}
// ------------------------------------------------------------------ Palo Alto PAN-OS (set + commit)
function panos(d:Device,i:BaseIntent,x:R):Body{const VR='set network virtual-router default';const eth=(p:string)=>p;
 /* rules reference zones: the inside/outside interfaces must be layer-3 members of trust / untrust (as on a real PA) */
 const zones=(y:R)=>[`set network interface ethernet ${y.insideIf} layer3`,`${VR} interface ${y.insideIf}`,`set zone trust network layer3 ${y.insideIf}`,`set network interface ethernet ${y.outsideIf} layer3`,`${VR} interface ${y.outsideIf}`,`set zone untrust network layer3 ${y.outsideIf}`];
 switch(i){
  case 'hostname':return [`set deviceconfig system hostname ${x.hostname}`];
  case 'mgmt-ip':return [`set deviceconfig system ip-address ${x.ip}`,`set deviceconfig system netmask ${x.mask}`,`set deviceconfig system default-gateway ${x.gw}`];
  case 'save':return {note:'PAN-OS saves on commit — nothing extra',body:[]};
  case 'interface-ip':return x.slotPort==='Mgmt0'?[`set deviceconfig system ip-address ${x.ip}`,`set deviceconfig system netmask ${x.mask}`,...(x.gwGiven?[`set deviceconfig system default-gateway ${x.gw}`]:[])]:[`set network interface ethernet ${eth(x.port)} layer3 ip ${x.ip}/${x.len}`,`${VR} interface ${eth(x.port)}`,`set zone trust network layer3 ${eth(x.port)}`];
  case 'svi':case 'vlan':return [`set network interface ethernet ${eth(x.port)} layer3 units ${eth(x.port)}.${x.vlan} tag ${x.vlan}`,...(i==='svi'?[`set network interface ethernet ${eth(x.port)} layer3 units ${eth(x.port)}.${x.vlan} ip ${x.ip}/${x.len}`]:[]),`${VR} interface ${eth(x.port)}.${x.vlan}`,`set zone trust network layer3 ${eth(x.port)}.${x.vlan}`];
  case 'access-port':case 'trunk-port':case 'trunk-allow-add':case 'voice-vlan':case 'stp-mode':case 'stp-root':case 'portfast':case 'bpduguard':case 'port-security':case 'poe':return {u:'PAN-OS firewall ports are layer-3 here — switching features belong on the access switch'};
  case 'description':return x.slotPort==='Mgmt0'?{u:'PAN-OS MGT has no interface comment statement (use system hostname / login-banner)'}:[`set network interface ethernet ${eth(x.port)} comment "${x.description}"`];
  case 'shutdown':return x.slotPort==='Mgmt0'?{u:'PAN-OS dedicated MGT port is always administratively enabled'}:[`set network interface ethernet ${eth(x.port)} link-state down`];case 'no-shutdown':return x.slotPort==='Mgmt0'?{note:'PAN-OS MGT port is enabled by default',body:[]}:[`set network interface ethernet ${eth(x.port)} link-state up`];
  case 'speed-duplex':return [`set network interface ethernet ${eth(x.port)} link-speed ${x.speed==='auto'?'auto':x.speed}`,`set network interface ethernet ${eth(x.port)} link-duplex ${x.duplex}`];
  /* AUDIT A257/A285: PAN-OS KB 'What is the Maximum MTU Supported in PAN-OS?' — with jumbo frames the default is 9192 and the maximum
     supported MTU is 9216 (AOS-CX 9198: 'Range: 46 to 9198'; EOS 9214; NX-OS 9216) */
  case 'interface-mtu':return [`set network interface ethernet ${eth(x.port)} layer3 mtu ${Math.min(9216,x.mtu)}`];
  case 'ip-routing':return {note:'PAN-OS routes via the virtual router by default',body:[]};
  case 'static-route':return [`${VR} routing-table ip static-route r-${x.route.ip.replace(/\./g,'-')}-${x.route.len} destination ${x.route.ip}/${x.route.len} nexthop ip-address ${x.nextHop}`];
  case 'default-route':return [`${VR} routing-table ip static-route default destination 0.0.0.0/0 nexthop ip-address ${x.nextHop}`];
  case 'floating-route':return [`${VR} routing-table ip static-route backup destination 0.0.0.0/0 nexthop ip-address ${x.nextHop} admin-dist ${Math.max(10,Math.min(240,x.distance))}`] /* PAN-OS admin-dist range 10-240 */;
  case 'ospf':return [`set network interface ethernet ${eth(x.port)} layer3 ip ${x.ip}/${x.len}`,`${VR} interface ${eth(x.port)}`,`${VR} protocol ospf router-id ${x.routerId}`,`${VR} protocol ospf enable yes`,`${VR} protocol ospf area 0.0.0.${x.area} interface ${eth(x.port)} enable yes`];
  case 'ospf-passive-off':return [`set network interface ethernet ${eth(x.port)} layer3 ip ${x.ip}/${x.len}`,`${VR} interface ${eth(x.port)}`,`${VR} protocol ospf enable yes`,`${VR} protocol ospf area 0.0.0.${x.area} interface ${eth(x.port)} enable yes`,`${VR} protocol ospf area 0.0.0.${x.area} interface ${eth(x.port)} passive no`];
  case 'bgp':return [`${VR} protocol bgp enable yes`,`${VR} protocol bgp router-id ${x.routerId}`,`${VR} protocol bgp local-as ${x.asn}`,`${VR} protocol bgp peer-group PEERS peer P1 peer-as ${x.remoteAs}`,`${VR} protocol bgp peer-group PEERS peer P1 peer-address ip ${x.peer}`];
  case 'eigrp':return {u:'EIGRP is Cisco-proprietary'};case 'rip':return {u:'RIP on PAN-OS is not modelled here — use OSPF or BGP'};
  case 'hsrp':case 'vrrp':case 'varp':case 'mlag':return {u:'PAN-OS redundancy is an HA pair (active/passive), not a first-hop protocol'};
  case 'port-channel':return {u:'aggregate ethernet on PAN-OS is not modelled in this lab'};
  case 'dhcp-pool':{const h=x.net.split('.');return [`set network dhcp interface ${eth(x.port)} server ip-pool ${h[0]}.${h[1]}.${h[2]}.100-${h[0]}.${h[1]}.${h[2]}.200`,`set network dhcp interface ${eth(x.port)} server option gateway ${x.gw}`,`set network dhcp interface ${eth(x.port)} server option subnet-mask ${x.mask}`,`set network dhcp interface ${eth(x.port)} server option dns primary ${x.dns}`];}
  case 'dhcp-relay':return {u:'DHCP relay on PAN-OS is not modelled here — serve DHCP from the firewall'};
  case 'nat-pat':return [...zones(x),...(x.natGiven?x.natNets.map(n=>`set address LAN-${n.net} ip-netmask ${n.net}/${32-n.wild.split('.').reduce((a,o)=>a+Number(o).toString(2).replace(/0/g,'').length,0)}`):[]),'set rulebase nat rules outbound from trust','set rulebase nat rules outbound to untrust',`set rulebase nat rules outbound source ${x.natGiven?`[ ${x.natNets.map(n=>`LAN-${n.net}`).join(' ')} ]`:'any'}`,'set rulebase nat rules outbound destination any','set rulebase nat rules outbound service any',`set rulebase nat rules outbound source-translation dynamic-ip-and-port interface-address interface ${eth(x.outsideIf)}`];
  case 'nat-inside':case 'nat-outside':return {u:'PAN-OS NATs by zone in a NAT rule — use nat-pat'};
  case 'acl':return [...zones(x),`set rulebase security rules ${x.aclName} from trust`,`set rulebase security rules ${x.aclName} to untrust`,`set rulebase security rules ${x.aclName} source any`,`set rulebase security rules ${x.aclName} destination ${x.target}`,`set rulebase security rules ${x.aclName} application any`,`set rulebase security rules ${x.aclName} service service-http`,`set rulebase security rules ${x.aclName} action allow`];
  case 'acl-remove':return {u:'remove the rule in the web UI (Policies › Security) — rule deletion is not modelled on this PAN-OS CLI'};
  case 'ssh':return ['set deviceconfig system service disable-ssh no'];case 'aaa':return [`set mgt-config users ${x.user} permissions role-based superuser yes`,`set mgt-config users ${x.user} password ${x.password}`];
  case 'ntp':return [`set deviceconfig system ntp-servers primary-ntp-server ntp-server-address ${x.server}`];case 'snmp':return [`set deviceconfig system snmp-setting access-setting version v2c snmp-community-string ${x.community}`];
  case 'syslog':return [`set shared log-settings syslog SYSLOG server s1 server ${x.server}`];
  case 'errdisable-recover':return [`set network interface ethernet ${eth(x.port)} link-state down`,`set network interface ethernet ${eth(x.port)} link-state up`];
  case 'dhcp-snooping-trust':return {u:'a firewall does not snoop DHCP — trust ports on the access switch'};
  case 'lldp':case 'cdp':return {u:'LLDP on PAN-OS is set per interface in the web UI here; CDP is Cisco-only'};
  case 'ping':return {exec:[`ping host ${x.target}`]};case 'traceroute':return {exec:[`traceroute host ${x.target}`]};
  case 'ssid-psk':return {u:'wired device'};case 'host-ip':case 'host-dhcp':return {u:'network device — use interface-ip'};}
}
// ------------------------------------------------------------------ NVIDIA Cumulus NVUE (nv set … + nv config apply)
function nvue(d:Device,i:BaseIntent,x:R):Body{const S=(s:string)=>`nv set ${s}`;
 switch(i){
  case 'hostname':return [S(`system hostname ${x.hostname}`)];
  case 'mgmt-ip':return [S(`interface eth0 ip address ${x.ip}/${x.len}`),S(`vrf mgmt router static 0.0.0.0/0 via ${x.gw}`)];
  case 'save':return {exec:['nv config save']};
  case 'vlan':return [S(`bridge domain br_default vlan ${x.vlan}`)];
  case 'access-port':return [`nv unset interface ${x.port} router ospf`,`nv unset interface ${x.port} ip routing`,`nv unset interface ${x.port} ip address`,S(`bridge domain br_default vlan ${x.vlan}`),S(`interface ${x.port} bridge domain br_default access ${x.vlan}`)];
  case 'trunk-port':return [`nv unset interface ${x.port} router ospf`,`nv unset interface ${x.port} ip routing`,`nv unset interface ${x.port} ip address`,S(`bridge domain br_default vlan ${x.vlans.join(',')}`),S(`interface ${x.port} bridge domain br_default vlan ${x.vlans.join(',')}`),...(x.native!==1?[S(`interface ${x.port} bridge domain br_default untagged ${x.native}`)]:[])];
  case 'trunk-allow-add':return [S(`bridge domain br_default vlan ${x.vlan}`),S(`interface ${x.port} bridge domain br_default vlan ${x.vlan}`)];
  case 'voice-vlan':return {u:'Spectrum data-centre switches carry no voice VLAN'};
  case 'svi':return [S(`bridge domain br_default vlan ${x.vlan}`),S(`interface vlan${x.vlan} ip address ${x.ip}/${x.len}`)];
  case 'interface-ip':return [`nv unset interface ${x.port} bridge domain br_default`,S(`interface ${x.port} ip address ${x.ip}/${x.len}`)];
  case 'description':return [S(`interface ${x.port} description "${x.description}"`)];
  case 'shutdown':return [S(`interface ${x.port} link state down`)];case 'no-shutdown':return [S(`interface ${x.port} link state up`)];
  case 'speed-duplex':return [S(`interface ${x.port} link speed ${x.speed==='auto'?'auto':`${Number(x.speed)/1000}G`}`)];
  case 'interface-mtu':return [S(`interface ${x.port} link mtu ${Math.min(9216,x.mtu)}`)];
  case 'ip-routing':return {note:'Cumulus Linux routes by default',body:[]};
  case 'static-route':return [S(`vrf default router static ${x.route.ip}/${x.route.len} via ${x.nextHop}`)];case 'default-route':return [S(`vrf default router static 0.0.0.0/0 via ${x.nextHop}`)];
  case 'floating-route':return {u:'NVUE static-route distance is not modelled here — use BGP for a backup path'};
  case 'ospf':return [S('router ospf enable on'),...(x.routerId?[S(`router ospf router-id ${x.routerId}`)]:[]),...x.onets.map(n=>S(`interface ${x.port} router ospf area 0.0.0.${n.area}`))];
  case 'ospf-passive-off':return {u:'OSPF passive-interface on NVUE is not modelled here'};
  case 'eigrp':return {u:'EIGRP is Cisco-proprietary'};case 'rip':return {u:'RIP is not offered on Cumulus — use BGP'};
  case 'bgp':return [S(`router bgp autonomous-system ${x.asn}`),S(`router bgp router-id ${x.routerId}`),S(`vrf default router bgp neighbor ${x.peer} remote-as ${x.remoteAs}`),S(`vrf default router bgp address-family ipv4-unicast network ${x.net}/${x.len}`)];
  /* v49 truth (AUDIT A095): Cumulus Linux supports VRRP (3.7.4+, for non-MLAG segments) and VRR (MLAG pairs, active-active) —
     https://docs.nvidia.com/networking-ethernet-software/cumulus-linux-59/Layer-3/Virtual-Router-Redundancy-Protocol-VRRP/ (`nv set interface swp1 ip vrrp virtual-router 44 address 10.0.0.1`, priority 1-254) */
  case 'hsrp':return {u:'HSRP is Cisco-proprietary — on Cumulus use VRRP (separate routers) or VRR (an MLAG pair)'};
  case 'vrrp':return [...(x.ipGiven?[S(`bridge domain br_default vlan ${x.vlan}`),S(`interface vlan${x.vlan} ip address ${x.ip}/${x.len}`)]:[]),S(`interface vlan${x.vlan} ip vrrp virtual-router ${x.group} address ${x.vip}`),S(`interface vlan${x.vlan} ip vrrp virtual-router ${x.group} priority ${Math.max(1,Math.min(254,x.priority))}`)];
  case 'varp':return [...(x.ipGiven?[S(`bridge domain br_default vlan ${x.vlan}`),S(`interface vlan${x.vlan} ip address ${x.ip}/${x.len}`)]:[]),S(`interface vlan${x.vlan} ip vrr address ${x.vip}/${x.len}`),S(`interface vlan${x.vlan} ip vrr state up`)];
  case 'mlag':case 'port-channel':return {u:'bonds / MLAG on NVUE are not modelled in this lab'};
  case 'stp-mode':return {u:'Cumulus runs RSTP on br_default by default'};case 'stp-root':return [S('bridge domain br_default stp priority 24576')];
  case 'portfast':case 'bpduguard':return {u:'per-port STP edge/BPDU guard on NVUE is not modelled here'};
  case 'dhcp-pool':return {u:'Cumulus switches relay DHCP (dhcp-relay) rather than serving it'};
  case 'dhcp-relay':return [S(`service dhcp-relay default server ${x.helper}`),S(`service dhcp-relay default interface vlan${x.vlan}`)];
  case 'nat-pat':case 'nat-inside':case 'nat-outside':case 'acl':case 'acl-remove':return {u:'NAT / ACLs on NVUE are not modelled in this lab — enforce them on the edge firewall'};
  case 'ssh':return [S('service ssh default')];case 'aaa':return [S(`system aaa user ${x.user} password ${x.password}`),S(`system aaa user ${x.user} role system-admin`)];
  case 'ntp':return [S(`service ntp mgmt server ${x.server}`)];case 'snmp':return [S(`service snmp-server readonly-community ${x.community} access any`),S('service snmp-server enable on')];case 'syslog':return [S(`service syslog mgmt server ${x.server}`)];
  case 'poe':case 'port-security':return {u:'not available on Spectrum data-centre switches'};
  case 'errdisable-recover':return [S(`interface ${x.port} link state down`),S(`interface ${x.port} link state up`)];
  case 'dhcp-snooping-trust':return {u:'DHCP snooping is not modelled on NVUE here'};
  case 'lldp':return [S('service lldp')];case 'cdp':return {u:'Cumulus does not run CDP — use LLDP'};
  case 'ping':return {exec:[`ping -c 5 ${x.target}`]};case 'traceroute':return {exec:[`traceroute ${x.target}`]};
  case 'ssid-psk':return {u:'wired device'};case 'host-ip':case 'host-dhcp':return {u:'network device — use interface-ip / mgmt-ip'};}
}
// ------------------------------------------------------------------ GUI / controller gear, FBOSS, Opengear, hosts
const GUI_APP:Record<string,string>={unifi:'UniFi Network',meraki:'Meraki Dashboard',webui:'the router web page (http://192.168.0.1)',ftd:'Firewall Device Manager (FDM)',nvos:'NVIDIA UFM / NetQ',ap:'the wireless controller'};
function gui(fam:Fam,i:BaseIntent,x:R):Body{const app=GUI_APP[fam]??'the management UI';const G=(...s:string[]):Body=>({gui:[`Open ${app}`,...s]});
 const ctrl=fam==='unifi'||fam==='meraki';
 switch(i){
  case 'hostname':return G(fam==='unifi'?'Devices › select the device › Settings › General › Name':fam==='meraki'?'Switching/Security › Monitor › device › Edit name':'System › Device name',`Set it to ${x.hostname}`,'Apply');
  case 'vlan':case 'svi':return ctrl||fam==='webui'||fam==='ftd'?G(fam==='unifi'?'Settings › Networks › Create New':fam==='meraki'?'Security & SD-WAN › Addressing & VLANs › Add VLAN':fam==='ftd'?'Device › Interfaces › Add sub-interface':'Advanced › Network › LAN › VLAN',`VLAN ID ${x.vlan}, name ${x.name}${i==='svi'?`, gateway ${x.ip}/${x.len}`:''}`,'Save'):{u:'not configurable on this device'};
  case 'access-port':case 'voice-vlan':case 'trunk-port':case 'trunk-allow-add':case 'poe':case 'portfast':case 'port-security':case 'description':case 'shutdown':case 'no-shutdown':case 'speed-duplex':
   return ctrl&&!(fam==='meraki'&&false)?G(fam==='unifi'?'Ports (device › Port Manager) › select the port':'Switching › Switch ports › select the port',
    i==='access-port'?`Native VLAN/Network: ${x.vlan}, Tagged: none`:i==='voice-vlan'?`Native VLAN ${x.vlan}, Voice VLAN ${x.voiceVlan}`:i==='trunk-port'||i==='trunk-allow-add'?`Native VLAN ${x.native}, Tagged VLANs ${x.vlans.join(', ')}`:i==='poe'?'PoE: PoE+ / Auto':i==='portfast'?'STP edge / PortFast: on':i==='port-security'?`MAC limit ${x.maxMac}`:i==='description'?`Name: ${x.description}`:i==='shutdown'?'Port: disabled':i==='no-shutdown'?'Port: enabled':`Link speed ${x.speed} ${x.duplex}`,'Apply'):{u:'this device has no switch ports to configure'};
  case 'dhcp-pool':return ctrl||fam==='webui'||fam==='ftd'?G(fam==='unifi'?'Settings › Networks › the network › DHCP Mode: DHCP Server':fam==='meraki'?'Addressing & VLANs › DHCP':fam==='ftd'?'Device › System settings › DHCP Server':'Advanced › Network › DHCP Server',`Range ${x.net} …, gateway ${x.gw}, DNS ${x.dns}`,'Save'):{u:'not on this device'};
  case 'static-route':case 'default-route':case 'floating-route':return ctrl||fam==='webui'||fam==='ftd'?G(fam==='unifi'?'Settings › Routing › Static Routes › Create':fam==='meraki'?'Addressing & VLANs › Static routes › Add':fam==='ftd'?'Device › Routing › Add static route':'Advanced › Network › Routing › Add',`${i==='static-route'?`${x.route.ip}/${x.route.len}`:'0.0.0.0/0'} via ${x.nextHop}${i==='floating-route'?` distance ${x.distance}`:''}`,'Save'):{u:'not on this device'};
  case 'nat-pat':return ctrl||fam==='webui'||fam==='ftd'?G(fam==='ftd'?'Policies › NAT › Add rule (dynamic, interface PAT on outside)':'NAT is automatic for the WAN — check Internet/WAN settings','Save / Deploy'):{u:'not on this device'};
  case 'acl':return ctrl||fam==='ftd'?G(fam==='unifi'?'Settings › Security › Firewall Rules (or Traffic Rules) › Create':fam==='meraki'?'Security & SD-WAN › Firewall › Add rule':'Policies › Access Control › Add rule',`Allow TCP 80 to ${x.target}`,'Save / Deploy'):{u:'not on this device'};
  case 'ssid-psk':return fam==='unifi'||fam==='meraki'||fam==='ap'||fam==='webui'?G(fam==='unifi'?'Settings › WiFi › Create New':fam==='meraki'?'Wireless › SSIDs › enable + Access control':fam==='webui'?'Wireless › Wireless Settings':'WLANs › Create New',`SSID ${x.ssid}, WPA2/WPA3 Personal, passphrase ${x.psk}`,'Apply'):{u:'not a wireless device'};
  /* UniFi sets the bridge priority per switch, as the build plan's root step does (HANDOFF 8b) */
  case 'stp-root':return fam==='unifi'?G('Devices › select the switch › Settings › Spanning Tree','Priority 24576','Apply'):{u:`${app} does not expose ${i} — it is managed for you (or the device does not support it)`};
  case 'save':return {note:`${app} saves/provisions changes when you apply them`,body:[]};
  case 'ping':case 'traceroute':return G(fam==='unifi'?'Devices › select › Tools (Debug terminal) › ping':fam==='meraki'?'device › Tools › Ping':'Diagnostics › Ping / Traceroute',`Target ${x.target}`);
  default:return {u:`${app} does not expose ${i} — it is managed for you (or the device does not support it)`};}
}
function sonic(_d:Device,i:BaseIntent,x:R):Body{
 switch(i){
  case 'hostname':return [`sudo config hostname ${x.hostname}`];
  case 'mgmt-ip':return [`sudo config interface ip add eth0 ${x.ip}/${x.len} ${x.gw}`];
  case 'save':return {exec:['sudo config save -y']};
  case 'vlan':return [`sudo config vlan add ${x.vlan}`];
  case 'access-port':return [`sudo config interface ip remove ${x.port}`,`sudo config vlan add ${x.vlan}`,`sudo config vlan member add -u ${x.vlan} ${x.port}`,`sudo config interface startup ${x.port}`];
  case 'trunk-port':return [`sudo config interface ip remove ${x.port}`,...x.vlans.map(v=>`sudo config vlan add ${v}`),...x.vlans.map(v=>`sudo config vlan member add ${v===x.native?'-u ':''}${v} ${x.port}`),`sudo config interface startup ${x.port}`];
  case 'trunk-allow-add':return [`sudo config vlan add ${x.vlan}`,`sudo config vlan member add ${x.vlan} ${x.port}`];
  case 'voice-vlan':return {u:'OCP data-centre SONiC switches do not carry voice VLANs'};
  case 'svi':return [`sudo config vlan add ${x.vlan}`,`sudo config interface ip add Vlan${x.vlan} ${x.ip}/${x.len}`];
  case 'interface-ip':return [`sudo config interface ip add ${x.port} ${x.ip}/${x.len}`,`sudo config interface startup ${x.port}`];
  case 'description':return [`sudo config interface description ${x.port} "${x.description}"`];
  case 'shutdown':return [`sudo config interface shutdown ${x.port}`];
  case 'no-shutdown':return [`sudo config interface startup ${x.port}`];
  case 'speed-duplex':return x.speed==='auto'?{u:'SONiC sets explicit lane speeds in Mbps (e.g. 100000 for 100G)'}:[`sudo config interface speed ${x.port} ${Number(x.speed)}`];
  case 'interface-mtu':return [`sudo config interface mtu ${x.port} ${Math.min(9216,x.mtu)}`];
  case 'ip-routing':return {note:'SONiC routes between addressed interfaces and SVIs by default',body:[]};
  case 'static-route':return [`sudo config route add prefix ${x.route.ip}/${x.route.len} nexthop ${x.nextHop}`];
  case 'default-route':return [`sudo config route add prefix 0.0.0.0/0 nexthop ${x.nextHop}`];
  case 'floating-route':return [`vtysh -c "configure terminal" -c "ip route ${x.route.ip}/${x.route.len} ${x.nextHop} ${Math.min(255,x.distance)}"`];
  case 'ospf':return [`vtysh -c "configure terminal" -c "router ospf" -c "ospf router-id ${x.routerId}" -c "network ${x.net}/${x.len} area ${x.area}"`];
  case 'ospf-passive-off':return {u:'FRR OSPF interfaces are active by default unless passive-interface default is set'};
  case 'bgp':return [`vtysh -c "configure terminal" -c "router bgp ${x.asn}" -c "bgp router-id ${x.routerId}" -c "neighbor ${x.peer} remote-as ${x.remoteAs}" -c "address-family ipv4 unicast" -c "network ${x.net}/${x.len}"`];
  case 'port-channel':return [`sudo config portchannel add PortChannel${x.channel}`,...x.ports.map(p=>`sudo config portchannel member add PortChannel${x.channel} ${p}`)];
  case 'aaa':return [`sudo useradd -m -G sudo,docker -s /bin/bash ${x.user}`,`echo "${x.user}:${x.password}" | sudo chpasswd`];
  case 'ssh':return ['sudo systemctl enable ssh'];
  case 'ntp':return [`sudo config ntp add ${x.server}`];
  case 'snmp':return [`sudo config snmp community add ${x.community} ro`];
  case 'syslog':return [`sudo config syslog add ${x.server}`];
  case 'lldp':return ['sudo systemctl restart lldp'];
  case 'errdisable-recover':return [`sudo config interface shutdown ${x.port}`,`sudo config interface startup ${x.port}`];
  case 'ping':return {exec:[`ping -c 4 ${x.target}`]};
  case 'traceroute':return {exec:[`traceroute ${x.target}`]};
  default:return {u:`${i} is not offered on this SONiC data-centre switch`};
 }
}
function iosxr(_d:Device,i:BaseIntent,x:R):Body{
 switch(i){
  case 'hostname':return [`hostname ${x.hostname}`];
  case 'mgmt-ip':return [`interface ${x.port}`,` ipv4 address ${x.ip} ${x.mask}`,' no shutdown','exit'];
  case 'save':return {note:'IOS XR commits directly to active storage on `commit`',body:[]};
  case 'svi':return [`interface ${x.port}`,' no shutdown','exit',`interface ${x.port}.${x.vlan}`,` encapsulation dot1q ${x.vlan}`,` ipv4 address ${x.ip} ${x.mask}`,'exit'];
  case 'interface-ip':return [`interface ${x.port}`,` ipv4 address ${x.ip} ${x.mask}`,' no shutdown','exit'];
  case 'description':return [`interface ${x.port}`,` description ${x.description}`,'exit'];
  case 'shutdown':return [`interface ${x.port}`,' shutdown','exit'];
  case 'no-shutdown':return [`interface ${x.port}`,' no shutdown','exit'];
  case 'interface-mtu':return [`interface ${x.port}`,` mtu ${Math.min(9216,x.mtu)}`,'exit'];
  case 'ip-routing':return {note:'IOS XR routes by default',body:[]};
  case 'static-route':return ['router static',' address-family ipv4 unicast',`  ${x.route.ip}/${x.route.len} ${x.nextHop}`,' exit','exit'];
  case 'default-route':return ['router static',' address-family ipv4 unicast',`  0.0.0.0/0 ${x.nextHop}`,' exit','exit'];
  case 'floating-route':return ['router static',' address-family ipv4 unicast',`  0.0.0.0/0 ${x.nextHop} ${Math.min(254,x.distance)}`,' exit','exit'];
  case 'ospf':return [`router ospf ${x.ospfPid}`,` router-id ${x.routerId}`,` area ${x.area}`,`  interface ${x.port}`,'  exit',' exit','exit'];
  case 'bgp':return [`router bgp ${x.asn}`,` bgp router-id ${x.routerId}`,' address-family ipv4 unicast',`  network ${x.net}/${x.len}`,' exit',` neighbor ${x.peer}`,`  remote-as ${x.remoteAs}`,'  address-family ipv4 unicast','  exit',' exit','exit'];
  case 'aaa':return [`username ${x.user} secret ${x.password}`];
  case 'ssh':return ['ssh server v2'];
  case 'ntp':return [`ntp server ${x.server}`];
  case 'snmp':return [`snmp-server community ${x.community} RO`];
  case 'syslog':return [`logging ${x.server}`];
  case 'ping':return {exec:[`ping ${x.target}`]};
  case 'traceroute':return {exec:[`traceroute ${x.target}`]};
  default:return {u:`${i} is a Layer-2 switch or campus feature — not used on IOS XR core/edge routers`};
 }
}
function ciena(d:Device,i:BaseIntent,x:R):Body{
 const mk=String(d.modelKey??'');
 if(mk==='polatis-7000n')return {u:'Polatis 7000n is an all-optical circuit switch (use `connect OPT-1 OPT-17` / `show cross-connects`)'};
 if(mk==='ciena-rls'){if(i==='shutdown'||i==='no-shutdown')return {exec:[`set interface ${x.port} admin-state ${i==='shutdown'?'disabled':'enabled'}`]};return {u:'Ciena 6500 RLS is an optical ROADM line system — IP/Ethernet features live on router shelves'};}
 if(mk==='ciena-waveserver-5'){if(i==='hostname')return {exec:[`system set host-name ${x.hostname}`]};if(i==='shutdown'||i==='no-shutdown')return {exec:[`port set port ${x.port} state ${i==='shutdown'?'disabled':'enabled'}`]};if(i==='save')return {exec:['configuration save']};return {u:'Waveserver 5 is a DCI optical transponder — IP routing runs on the connected routers'};}
 switch(i){
  case 'hostname':return [`system config hostname ${x.hostname}`];
  case 'vlan':return [`fds fd fd-vlan-${x.vlan} mode vlan vlan-id ${x.vlan} description "${x.name}"`];
  case 'interface-ip':return [`oc-if:interfaces interface ${x.port} ipv4 addresses address ${x.ip} config ip ${x.ip} prefix-length ${x.len}`,`oc-if:interfaces interface ${x.port} config admin-status true`];
  case 'description':return [`oc-if:interfaces interface ${x.port} config description "${x.description}"`];
  case 'shutdown':return [`oc-if:interfaces interface ${x.port} config admin-status false`];
  case 'no-shutdown':return [`oc-if:interfaces interface ${x.port} config admin-status true`];
  case 'interface-mtu':return [`oc-if:interfaces interface ${x.port} config mtu ${Math.min(9216,x.mtu)}`];
  case 'static-route':return [`rib vrf default ipv4 ${x.route.ip}/${x.route.len} next-hop ${x.nextHop}`];
  case 'default-route':return [`rib vrf default ipv4 0.0.0.0/0 next-hop ${x.nextHop}`];
  case 'bgp':return [`bgp instance '${x.asn}' config router-id ${x.routerId}`,`bgp instance '${x.asn}' peer '${x.peer}' config peer-as ${x.remoteAs}`];
  case 'save':return {exec:['configuration save']};
  case 'ping':return {exec:[`ping ip destination ${x.target}`]};
  case 'traceroute':return {exec:[`traceroute ip destination ${x.target}`]};
  default:return {u:`${i} is not modelled on Ciena SAOS 10 in this lab`};
 }
}
function opengear(i:BaseIntent,x:R):Body{if(i==='hostname')return [`ogcli update system/hostname hostname=\\"${x.hostname}\\"`];if(i==='ping')return {exec:[`ping -c 5 ${x.target}`]};
 return {u:'Opengear console servers only configure ports/hostname from this shell (ogcli); network features live on the devices they reach'};}
function nodegrid(i:BaseIntent,x:R):Body{if(i==='hostname')return [`set /settings/system_preferences/ hostname=${x.hostname}`,'commit'];if(i==='ping')return {exec:[`ping -c 4 ${x.target}`]};
 return {u:'ZPE Nodegrid console servers manage serial consoles (`/settings/devices/ttyS1..ttyS48`); network features live on the managed devices'};}
function f5Intent(i:BaseIntent,x:R):Body{
 switch(i){
  case 'hostname':return {exec:[`tmsh modify /sys global-settings hostname ${x.hostname}`]};
  case 'description':return {exec:[`tmsh modify /net interface ${x.port} description "${x.description}"`]};
  case 'shutdown':return {exec:[`tmsh modify /net interface ${x.port} disabled`]};
  case 'no-shutdown':return {exec:[`tmsh modify /net interface ${x.port} enabled`]};
  case 'interface-ip':return {exec:[`tmsh create /net self SELF_${x.port} address ${x.ip}/${x.len} interface ${x.port}`]};
  case 'static-route':return {exec:[`tmsh create /net route ${x.route.ip} network ${x.route.ip}/${x.route.len} gw ${x.nextHop}`]};
  case 'default-route':return {exec:[`tmsh create /net route default gw ${x.nextHop}`]};
  case 'save':return {exec:['tmsh save /sys config']};
  case 'ping':return {exec:[`ping ${x.target}`]};case 'traceroute':return {exec:[`traceroute ${x.target}`]};
  default:return {u:`${i} is not an F5 BIG-IP TMOS LTM/net intent in this lab`};
 }
}
function iseIntent(i:BaseIntent,x:R):Body{
 const mTe=x.port.match(/^(?:TenGigabitEthernet|Te)\s*([67])$/i),mGi=x.port.match(/^(?:GigabitEthernet|Gi)\s*([0-5])$/i);
 const iseIf=mTe?`TenGigabitEthernet ${mTe[1]}`:mGi?`GigabitEthernet ${mGi[1]}`:undefined;
 const noBmc={u:`${x.port} is the Cisco IMC out-of-band BMC port (configured in CIMC/BIOS, not the ADE-OS CLI)`};
 switch(i){
  case 'hostname':return [`hostname ${x.hostname}`];
  case 'host-ip':case 'mgmt-ip':return ['interface GigabitEthernet 0',` ip address ${x.ip} ${x.mask}`,'exit',`ip default-gateway ${x.gw}`];
  case 'interface-ip':return iseIf?[`interface ${iseIf}`,` ip address ${x.ip} ${x.mask}`,'exit',...(x.gwGiven?[`ip default-gateway ${x.gw}`]:[])]:noBmc;
  case 'description':return iseIf?[`interface ${iseIf}`,` description ${x.description}`,'exit']:noBmc;
  case 'shutdown':case 'no-shutdown':return iseIf?[`interface ${iseIf}`,i==='shutdown'?' shutdown':' no shutdown','exit']:noBmc;
  case 'ntp':return [`ntp server ${x.server}`];
  case 'save':return {exec:['write memory']};
  case 'ping':return {exec:[`ping ${x.target}`]};case 'traceroute':return {exec:[`traceroute ${x.target}`]};
  default:return {u:`${i} is not applicable on Cisco SNS-3615 ISE (use ise radius-client / ise user / ise mab)`};
 }
}
function netcloudIntent(i:BaseIntent,x:R):Body{
 switch(i){
  case 'hostname':return {exec:[`set config/system/system_id ${x.hostname}`]};
  case 'description':return {exec:[`set config/interfaces/${x.port}/description "${x.description}"`]};
  case 'shutdown':return {exec:[`set config/interfaces/${x.port}/disabled true`]};
  case 'no-shutdown':return {exec:[`set config/interfaces/${x.port}/disabled false`]};
  case 'interface-ip':return {exec:[x.port==='wan1'?`set config/wan/primary ${x.ip}/${x.len}`:x.port==='lan1'?`set config/lan/ip_address ${x.ip}/${x.len}`:`set config/interfaces/${x.port}/ip_address ${x.ip}/${x.len}`]};
  case 'static-route':return {exec:[`route add ${x.route.ip}/${x.route.len} gw ${x.nextHop}`]};
  case 'default-route':return {exec:[`set config/wan/primary ${x.ip}/${x.len} gw ${x.nextHop}`]};
  case 'save':return {exec:['save']};
  case 'ping':return {exec:[`ping ${x.target}`]};case 'traceroute':return {exec:[`traceroute ${x.target}`]};
  default:return {u:`${i} is not modelled on Cradlepoint NetCloud OS in this lab`};
 }
}
function routerOsIntent(i:BaseIntent,x:R):Body{
 switch(i){
  case 'hostname':return {exec:[`/system identity set name=${x.hostname}`]};
  case 'description':return {exec:[`/interface ethernet set [ find default-name=${x.port} ] comment="${x.description}"`]};
  case 'shutdown':return {exec:[`/interface ethernet set [ find default-name=${x.port} ] disabled=yes`]};
  case 'no-shutdown':return {exec:[`/interface ethernet set [ find default-name=${x.port} ] disabled=no`]};
  case 'interface-ip':return {exec:[`/ip address add address=${x.ip}/${x.len} interface=${x.port}`]};
  case 'static-route':return {exec:[`/ip route add dst-address=${x.route.ip}/${x.route.len} gateway=${x.nextHop}`]};
  case 'default-route':return {exec:[`/ip route add dst-address=0.0.0.0/0 gateway=${x.nextHop}`]};
  case 'floating-route':return {exec:[`/ip route add dst-address=0.0.0.0/0 gateway=${x.nextHop} distance=${x.distance}`]};
  case 'nat-pat':return {exec:[`/ip firewall nat add chain=srcnat out-interface=${x.outsideIf} action=masquerade`]};
  case 'ospf':return {exec:[`/routing ospf instance add name=default router-id=${x.routerId}`,`/routing ospf interface-template add interfaces=${x.port} area=${x.area}`]};
  case 'bgp':return {exec:[`/routing bgp connection add name=peer1 local.as=${x.asn} remote.address=${x.peer} remote.as=${x.remoteAs}`]};
  case 'save':return {exec:['/export']};
  case 'ping':return {exec:[`/ping ${x.target}`]};case 'traceroute':return {exec:[`/tool traceroute ${x.target}`]};
  default:return {u:`${i} is not modelled on MikroTik RouterOS v7 in this lab`};
 }
}
function host(fam:Fam,i:BaseIntent,x:R,d:Device):Body{const nic=fam==='win'?'Ethernet':(hostNic(d)??'eth0');
 if(fam==='appliance')return i==='ping'?{u:'this endpoint has no shell ping'}:{u:'this endpoint is configured from its own web UI / provisioning server'};
 switch(i){
  case 'host-ip':return fam==='win'?[`netsh interface ip set address "${nic}" static ${x.ip} ${x.mask} ${x.gw}`]:[`ip addr add ${x.ip}/${x.len} dev ${nic}`,`ip route add default via ${x.gw}`];
  case 'host-dhcp':return fam==='win'?[`netsh interface ip set address "${nic}" dhcp`,'ipconfig /renew']:[`dhclient ${nic}`];
  case 'ping':return [fam==='win'?`ping ${x.target}`:`ping -c 4 ${x.target}`];case 'traceroute':return [fam==='win'?`tracert ${x.target}`:`traceroute ${x.target}`];
  default:return {u:'end hosts only take addressing (host-ip / host-dhcp) and test (ping / traceroute) steps'};}
}
const hostNic=(d:Device)=>{const p=dataPorts(d).find(q=>!/idrac|ilo|bmc/i.test(portDisplayName(d,q,'cli')));return p?portDisplayName(d,p,'cli'):undefined;};
// ------------------------------------------------------------------ verify commands per family
const VER:Partial<Record<Fam,Partial<Record<Intent|'*',(x:R)=>string[]>>>>={
 'ios-sw':{hostname:()=>['show running-config | include hostname'],'mgmt-ip':()=>['show ip interface brief'],vlan:()=>['show vlan brief'],'access-port':x=>[`show interfaces ${x.port} switchport`],'trunk-port':()=>['show interfaces trunk'],'trunk-allow-add':()=>['show interfaces trunk'],'voice-vlan':x=>[`show interfaces ${x.port} switchport`],
  svi:()=>['show ip interface brief'],'interface-ip':()=>['show ip interface brief'],'ip-routing':()=>['show ip route'],'static-route':()=>['show ip route static'],'default-route':()=>['show ip route'],'floating-route':()=>['show ip route'],ospf:()=>['show ip ospf neighbor','show ip route ospf'],eigrp:()=>['show ip eigrp neighbors'],rip:()=>['show ip route rip'],bgp:()=>['show ip bgp summary'],
  hsrp:()=>['show standby brief'],vrrp:()=>['show vrrp brief'],'port-channel':()=>['show etherchannel summary'],'stp-mode':()=>['show spanning-tree summary'],'stp-root':x=>[`show spanning-tree vlan ${x.vlan}`],portfast:x=>[`show spanning-tree interface ${x.port} detail`],bpduguard:x=>[`show spanning-tree interface ${x.port} detail`],
  'dhcp-pool':()=>['show ip dhcp binding','show ip dhcp pool'],'dhcp-relay':x=>[`show running-config interface ${x.iosRelayIf}`] /* the interface the helper went on (6b: not Vlan10 on a router's routed port) */,'nat-pat':()=>['show ip nat translations','show ip nat statistics'],acl:()=>['show access-lists'],ssh:()=>['show ip ssh'],aaa:()=>['show running-config | section aaa'],ntp:()=>['show ntp associations'],snmp:()=>['show snmp community'],syslog:()=>['show logging'],
  poe:x=>[`show power inline ${x.port}`],'port-security':x=>[`show port-security interface ${x.port}`],'errdisable-recover':()=>['show interfaces status err-disabled'],lldp:()=>['show lldp neighbors'],cdp:()=>['show cdp neighbors'],'*':x=>[`show interfaces ${x.port}`]},
 nxos:{'interface-breakout':()=>['show interface brief'] /* NX-OS renames the port to Ethernet1/1/1-4 after the breakout map */,vlan:()=>['show vlan brief'],'trunk-port':()=>['show interface trunk'],svi:()=>['show ip interface brief'],'interface-ip':()=>['show ip interface brief'],ospf:()=>['show ip ospf neighbors'],bgp:()=>['show ip bgp summary'],hsrp:()=>['show hsrp brief'],mlag:()=>['show vpc'],'port-channel':()=>['show port-channel summary'],'static-route':()=>['show ip route'],'default-route':()=>['show ip route'],'stp-mode':()=>['show spanning-tree summary'],lldp:()=>['show lldp neighbors'],cdp:()=>['show cdp neighbors'],'*':x=>[`show interface ${x.port}`]},
 eos:{'interface-breakout':()=>['show interfaces status'] /* after `speed forced 25gfull` on each lane the port is four lanes: the status table lists each one (6b) */,vlan:()=>['show vlan'],'trunk-port':()=>['show interfaces trunk'],svi:()=>['show ip interface brief'],'interface-ip':()=>['show ip interface brief'],ospf:()=>['show ip ospf neighbor'],bgp:()=>['show ip bgp summary'],vrrp:()=>['show vrrp brief'],varp:()=>['show ip virtual-router'],mlag:()=>['show mlag'],'port-channel':()=>['show port-channel summary'],'static-route':()=>['show ip route'],'default-route':()=>['show ip route'],lldp:()=>['show lldp neighbors'],'*':x=>[`show interfaces ${x.port}`]},
 'junos-sw':{'interface-breakout':()=>['show interfaces terse'] /* channelized lanes appear as xe-…:0-3 */,vlan:()=>['show vlans'],'access-port':()=>['show ethernet-switching table'],'trunk-port':()=>['show ethernet-switching table'],svi:()=>['show interfaces terse irb'],'interface-ip':()=>['show interfaces terse'],'mgmt-ip':()=>['show interfaces terse'],ospf:()=>['show ospf neighbor'],bgp:()=>['show bgp summary'],vrrp:()=>['show vrrp summary'],'port-channel':()=>['show lacp interfaces'],'static-route':()=>['show route protocol static'],'default-route':()=>['show route 0.0.0.0/0'],lldp:()=>['show lldp neighbors'],poe:()=>['show poe interface'],'*':x=>[`show interfaces ${x.port} terse`]},
 aoscx:{vlan:()=>['show vlan'],'access-port':()=>['show vlan'] /* the VLAN table lists each access port under its VLAN (cli-vendors-3: `show vlan port all` is not an established AOS-CX form) */,'default-route':()=>['show ip route'],'trunk-port':()=>['show interface brief'],svi:()=>['show ip interface brief'],ospf:()=>['show ip ospf neighbors'],bgp:()=>['show bgp all summary'],vrrp:()=>['show vrrp brief'],'port-channel':()=>['show lacp aggregates'],'static-route':()=>['show ip route'],'*':x=>[`show interface ${x.port}`]},
 'fos-fw':{'interface-ip':()=>['get system interface physical'],'static-route':()=>['get router info routing-table all'],'default-route':()=>['get router info routing-table all'],'nat-pat':()=>['diagnose sys session list'],ospf:()=>['get router info ospf neighbor'],bgp:()=>['get router info bgp summary'],'*':()=>['get system interface physical']},
 'fos-sw':{'stp-root':()=>['show switch stp instance'] /* prints instance 0's priority back */,'*':()=>['show switch interface']},
 panos:{'interface-ip':()=>['show interface all'],'static-route':()=>['show routing route'],ospf:()=>['show routing protocol ospf neighbor'],bgp:()=>['show routing protocol bgp summary'],'nat-pat':()=>['show session all'],'*':()=>['show interface all']},
 nvue:{bgp:()=>['nv show vrf default router bgp neighbor'],'static-route':()=>['nv show vrf default router rib ipv4 route'],'*':x=>[`nv show interface ${x.port}`]},
 sonic:{vlan:()=>['show vlan brief'],'access-port':()=>['show vlan brief'],'trunk-port':()=>['show vlan brief'],svi:()=>['show ip interfaces'],'interface-ip':()=>['show ip interfaces'],'static-route':()=>['show ip route'],'default-route':()=>['show ip route'],bgp:()=>['show ip bgp summary'],ospf:()=>['show ip ospf neighbor'],'port-channel':()=>['show interfaces portchannel'],lldp:()=>['show lldp table'],'*':x=>[`show interfaces status ${x.port}`]},
 iosxr:{'interface-ip':()=>['show ipv4 interface brief'],svi:()=>['show ipv4 interface brief'],'static-route':()=>['show route static'],'default-route':()=>['show route'],bgp:()=>['show bgp summary'],ospf:()=>['show ospf neighbor'],'*':x=>[`show interfaces ${x.port}`]},
 ciena:{vlan:()=>['fds show'],'interface-ip':()=>['ip interface show'],'static-route':()=>['rib show'],'default-route':()=>['rib show'],bgp:()=>['bgp peer show'],'*':()=>['port show']},
 win:{'*':()=>['ipconfig /all']},linux:{'*':()=>['ip addr','ip route']}};
VER['ios-rt']=VER['ios-sw'];VER['junos-rt']=VER['junos-sw'];
VER['junos-fw']={...VER['junos-sw'],'nat-pat':()=>['show security nat source rule all','show security policies'],'nat-inside':()=>['show security zones'],'nat-outside':()=>['show security zones']};

// ------------------------------------------------------------------ API
/** Exact lines (or GUI steps / unsupported reason) for `intent` on this device's OS / model. */
/* AUDIT-2 A263: an ACL address may be a host or a prefix — IOS wants `host A` / `A wildcard`, EOS and NX-OS take `A/len` */
const aclAddr=(v:string|undefined,f:'ios'|'eos'|'nxos')=>{if(!v||v==='any')return 'any';const m=v.match(/^(\d+\.\d+\.\d+\.\d+)(?:\/(\d+))?$/);if(!m)return v;const len=m[2]===undefined?32:+m[2];
 if(f==='ios'){if(len===32)return `host ${m[1]}`;const w=[0,1,2,3].map(i=>{const bits=Math.max(0,Math.min(8,len-8*i));return 255-((0xff<<(8-bits))&0xff);}).join('.');return `${m[1]} ${w}`;}
 return len===32&&f==='eos'?`host ${m[1]}`:`${m[1]}/${len}`;};
export function commandsFor(d:Device,intentIn:Intent|string,p:IntentParams={},opts:{wrap?:boolean}={}):IntentResult{
 const intent=(intentIn==='aaa'&&p.dot1x!==undefined?'aaa-dot1x':INTENT_ALIASES[intentIn]??intentIn) as Intent;if(!INTENTS.includes(intent))return U(`unknown intent ${intentIn}`); /* engine `aaa {dot1x}` = the 802.1X method list */
 if(intent==='host-firewall-allow'&&p.port!==undefined){const {port:fp,...rest}=p as IntentParams&{port?:unknown};p={...rest,fwPort:fp} as IntentParams;} /* the engine's `port` is a TCP/UDP port here, not an interface */
 const fam=familyOf(d);const x=P(d,p);const wrap=opts.wrap!==false;
 const b:Body=DEEP.has(intent)?deep(d,fam,intent as DeepIntent,p,x):intent==='interface-breakout'||intent==='service-unsupported-transceiver'||intent==='interface-fec'?optics(d,fam,intent,p):((intent:BaseIntent)=>fam==='ios-sw'||fam==='ios-rt'?ios(d,intent,x,fam==='ios-sw'):fam==='iosxr'?iosxr(d,intent,x):fam==='nxos'?nxos(d,intent,x):fam==='eos'?eos(d,intent,x):fam==='junos-sw'||fam==='junos-rt'||fam==='junos-fw'?junos(d,intent,x,fam==='junos-sw'):fam==='aoscx'?aoscx(d,intent,x)
  :fam==='fos-fw'||fam==='fos-sw'?fortios(d,intent,x,fam==='fos-sw'):fam==='panos'?panos(d,intent,x):fam==='nvue'?nvue(d,intent,x):fam==='sonic'?sonic(d,intent,x):fam==='ciena'?ciena(d,intent,x):fam==='f5'?f5Intent(intent,x):fam==='ise'?iseIntent(intent,x):fam==='netcloud'?netcloudIntent(intent,x):fam==='routeros'?routerOsIntent(intent,x):fam==='opengear'?opengear(intent,x):fam==='nodegrid'?nodegrid(intent,x)
  :fam==='win'||fam==='linux'||fam==='appliance'?host(fam,intent,x,d):fam==='none'?{u:'this device has no management interface'}:gui(fam,intent,x))(intent as BaseIntent);
 const verify=verifyFor(d,intent,p);
 if('u' in b)return U(b.u);if('gui' in b)return {kind:'gui',steps:b.gui,verify};
 if('exec' in b)return {kind:'cli',mode:'exec',body:b.exec,lines:wrap?execWrap(fam,b.exec):b.exec,verify};
 const note='note' in b?b.note:undefined;const body=Array.isArray(b)?b:b.body;
 if(fam==='win'||fam==='linux')return {kind:'cli',mode:'shell',body,lines:body,verify};
 /* licence gate (IOS-XE Catalyst): the feature needs a higher boot level — reload-bound prerequisite */
 const FEAT:Partial<Record<Intent,string>>={bgp:'bgp',eigrp:'eigrp',ospf:'ospf',hsrp:'hsrp',vrrp:'vrrp',rip:'rip','bgp-local-pref':'bgp','bgp-as-prepend':'bgp','bgp-route-reflector':'bgp','bgp-community':'bgp',l3vpn:'mpls',vrf:'vrf','vrf-interface':'vrf','mpls-ldp':'mpls','dot1x-port':'dot1x','bgp-neighbor':'bgp',dot1x:'dot1x','aaa-dot1x':'dot1x'};const f=FEAT[intent];let prereq:Extract<IntentResult,{kind:'cli'}>['prereq'];
 if(f&&(fam==='ios-sw'||fam==='ios-rt')){const g=gate(d,f);if(g.unsupported)return U(g.unsupported);if(g.licence&&!(f==='ospf'))prereq={licence:g.licence,why:`${f.toUpperCase()} needs ${g.licence} on this Catalyst — set the boot level, save and reload first`,lines:['enable','configure terminal',`license boot level ${g.licence}`,'end','write memory','reload']};}
 return {kind:'cli',mode:'config',body,lines:wrap&&body.length?cfgWrap(fam,body,d):body,verify,...(note?{note}:{}),...(prereq?{prereq}:{})};}
/* v45 deep networking: BGP traffic engineering, VRF-Lite / MPLS L3VPN, 802.1X + RADIUS, multicast — IOS-XE / NX-OS / EOS syntax;
   Junos and the rest are reported unsupported with the reason until their parsers model these statements. */
function deep(d:Device,fam:Fam,i:DeepIntent,p:IntentParams,x:R):Body{const ios=fam==='ios-sw'||fam==='ios-rt',nx=fam==='nxos',eos=fam==='eos';const host=fam==='win'||fam==='linux';
 const devAsn=(d.net as {bgp?:{asn?:number}}|undefined)?.bgp?.asn;const eng=i==='vrf'&&p.name!==undefined; /* the engine's diagnose fix: {name, rd?, rtImport?, rtExport?} — only what it names */
 const peer=p.peer??p.neighbor?.ip??'192.0.2.2',asn=p.asn??devAsn??65001,vrf=p.vrf??p.name??'CUST-A',rd=p.rd??`${asn}:100`,rtv=p.rt??rd,grp=p.mcGroup??'239.1.1.1';
 if(i==='host-igmp-join')return fam==='win'?{exec:[`iperf.exe -s -u -B ${grp}`]}:fam==='linux'?{exec:[`iperf -s -u -B ${grp}`]}:{u:'only end hosts join a multicast group with iperf here'};
 /* v49: engine fix intent — open the host firewall for a service (ufw on Linux, else firewalld; New-NetFirewallRule on Windows) */
 if(i==='host-firewall-allow'){const pr=String((p as Record<string,unknown>).proto??'tcp').toLowerCase(),pt=(p as Record<string,unknown>).fwPort??(p as Record<string,unknown>).port??80,nm=String((p as Record<string,unknown>).name??`Allow ${pr}${pt?` ${pt}`:''}`),dir=(p as Record<string,unknown>).dir==='out'?'out':'in';
  if(fam==='linux'){const tool=String(((d.net as {hostFirewall?:{tool?:string}}|undefined)?.hostFirewall?.tool)??'ufw');if(pr==='icmp')return {exec:tool==='firewalld'?['sudo firewall-cmd --permanent --add-rich-rule=\'rule family="ipv4" protocol value="icmp" accept\'','sudo firewall-cmd --reload']:tool==='iptables'?['sudo iptables -A INPUT -p icmp -j ACCEPT']:tool==='nftables'?['sudo nft add rule inet filter input ip protocol icmp accept']:['sudo ufw status verbose'],note:'ufw already accepts ICMP echo (ping) in /etc/ufw/before.rules — nothing to open'} as Body;
   return {exec:tool==='firewalld'?[`sudo firewall-cmd --permanent --add-port=${pt}/${pr}`,'sudo firewall-cmd --reload']:tool==='iptables'?[`sudo iptables -A ${dir==='in'?'INPUT':'OUTPUT'} -p ${pr} --dport ${pt} -j ACCEPT`]:tool==='nftables'?[`sudo nft add rule inet filter ${dir==='in'?'input':'output'} ${pr} dport ${pt} accept`]:[`sudo ufw allow ${dir==='out'?'out ':''}${pt}/${pr}`]};}
  if(fam==='win')return {exec:['powershell',pr==='icmp'?`New-NetFirewallRule -DisplayName "${nm}" -Direction ${dir==='in'?'Inbound':'Outbound'} -Protocol ICMPv4 -IcmpType 8 -Action Allow`:`New-NetFirewallRule -DisplayName "${nm}" -Direction ${dir==='in'?'Inbound':'Outbound'} -Protocol ${pr.toUpperCase()} -LocalPort ${pt} -Action Allow`,'exit']};
  return {u:'host firewalls are on Linux / Windows hosts'};}
 if(i==='host-dot1x')return fam==='linux'?{exec:[`nmcli connection modify "Wired connection 1" 802-1x.eap ${p.eap??'peap'} 802-1x.identity ${p.user??'alice'} 802-1x.password ${p.password??'Lab-Pass1'} 802-1x.phase2-auth mschapv2`]}:fam==='win'?{gui:['Control Panel › Network Connections › Ethernet › Properties','Authentication tab › Enable IEEE 802.1X authentication','Choose a network authentication method: Microsoft: Protected EAP (PEAP)','Settings › EAP-MSCHAPv2 › enter your username and password','OK']}:{u:'802.1X supplicants run on end hosts'};
 if(fam==='junos-sw'||fam==='junos-rt'||fam==='junos-fw'){const J=x.port,as=[`set routing-options autonomous-system ${asn}`],pa=p.peerAs??65002;
  const rIpJ=p.radiusIp??(i==='radius-server'?p.ip:undefined)??'10.0.99.20';const radius=[`set access radius-server ${rIpJ} secret "${p.radiusKey??p.key??'Lab-Radius1'}"`,'set access profile DOT1X authentication-order radius',`set access profile DOT1X radius authentication-server ${rIpJ}`];
  const vrfL=[`set routing-instances ${vrf} instance-type vrf`,`set routing-instances ${vrf} route-distinguisher ${rd}`,`set routing-instances ${vrf} vrf-target target:${rtv}`,`set routing-instances ${vrf} vrf-table-label`];
  switch(i){
   case 'bgp-local-pref':return [`set policy-options policy-statement PREFER-IN term t1 then local-preference ${p.localPref??200}`,'set policy-options policy-statement PREFER-IN term t1 then accept',...as,'set protocols bgp group EBGP type external',`set protocols bgp group EBGP neighbor ${peer} peer-as ${pa}`,`set protocols bgp group EBGP neighbor ${peer} import PREFER-IN`];
   case 'bgp-as-prepend':return [`set policy-options policy-statement PREPEND-OUT term t1 then as-path-prepend "${(p.prepend??[asn,asn]).join(' ')}"`,'set policy-options policy-statement PREPEND-OUT term t1 then accept',...as,'set protocols bgp group EBGP type external',`set protocols bgp group EBGP neighbor ${peer} peer-as ${pa}`,`set protocols bgp group EBGP neighbor ${peer} export PREPEND-OUT`];
   case 'bgp-community':return [...(p.communities??[`${asn}:100`]).map(c=>`set policy-options community TAG members ${c}`),'set policy-options policy-statement TAG-OUT term t1 then community add TAG','set policy-options policy-statement TAG-OUT term t1 then accept',...as,'set protocols bgp group IBGP type internal',`set protocols bgp group IBGP neighbor ${peer}`,`set protocols bgp group IBGP neighbor ${peer} export TAG-OUT`];
   case 'bgp-route-reflector':return [...as,'set protocols bgp group RR-CLIENTS type internal',`set protocols bgp group RR-CLIENTS cluster ${p.rd&&/^\d+\.\d+\.\d+\.\d+$/.test(p.rd)?p.rd:'1.1.1.1'}`,`set protocols bgp group RR-CLIENTS neighbor ${peer}`];
   case 'vrf':return p.name!==undefined?[`set routing-instances ${vrf} instance-type vrf`,...(p.rd?[`set routing-instances ${vrf} route-distinguisher ${p.rd}`]:[]),...(p.rtImport??[]).map(r=>`set routing-instances ${vrf} vrf-target import target:${r}`),...(p.rtExport??[]).map(r=>`set routing-instances ${vrf} vrf-target export target:${r}`)]:vrfL;
   case 'bgp-neighbor':{const nbs=p.peers?.length?p.peers:p.neighbor?[p.neighbor]:[];if(!nbs.length)return {u:'bgp-neighbor needs neighbor.ip'};return [...as,...nbs.flatMap((nb,ni)=>{const g=nb.routeReflectorClient?'RR-CLIENTS':'IBGP';return [`set protocols bgp group ${g} type internal`,`set protocols bgp group ${g} neighbor ${nb.ip}`,...(nb.routeReflectorClient?[`set protocols bgp group RR-CLIENTS cluster ${(d.net as {bgp?:{routerId?:string}}|undefined)?.bgp?.routerId??'1.1.1.1'}`]:[]),...(nb.nextHopSelf?['set policy-options policy-statement NHS term t1 then next-hop self','set policy-options policy-statement NHS term t1 then accept',`set protocols bgp group ${g} neighbor ${nb.ip} export NHS`]:[])];})].filter((l,i,a)=>a.indexOf(l)===i);}
   case 'dot1x':return fam!=='junos-sw'?{u:'802.1X port authentication runs on the EX access switch'}:p.port?[`set protocols dot1x authenticator interface ${J}.0 supplicant single`,...(p.mab?[`set protocols dot1x authenticator interface ${J}.0 mac-radius`]:[]),...(p.criticalVlan?[`set protocols dot1x authenticator interface ${J}.0 server-fail vlan-name ${(d.net as {vlans?:Record<string,string>}|undefined)?.vlans?.[String(p.criticalVlan)]??p.criticalVlan}`]:[])]:['set protocols dot1x authenticator authentication-profile-name DOT1X'];
   case 'aaa-dot1x':return [...radius.slice(1),'set protocols dot1x authenticator authentication-profile-name DOT1X'];
   case 'pim-rp':return [`set protocols pim rp static address ${p.address??p.rp??'10.0.0.1'}`];
   case 'vrf-interface':return [...vrfL,`set interfaces ${J} unit 0 family inet address ${x.ip}/${x.len}`,`set routing-instances ${vrf} interface ${J}.0`];
   case 'mpls-ldp':return [`set interfaces ${J} unit 0 family mpls`,`set protocols mpls interface ${J}.0`,`set protocols ldp interface ${J}.0`];
   case 'l3vpn':return [...as,'set protocols bgp group IBGP type internal',`set protocols bgp group IBGP neighbor ${peer}`,'set protocols bgp group IBGP family inet-vpn unicast'];
   case 'dot1x-port':return fam!=='junos-sw'?{u:'802.1X port authentication runs on the EX access switch'}:[...radius,'set protocols dot1x authenticator authentication-profile-name DOT1X',`set protocols dot1x authenticator interface ${J}.0 supplicant single`,`set protocols dot1x authenticator interface ${J}.0 mac-radius`];
   case 'radius-server':return radius;
   case 'multicast-routing':return [`set protocols pim rp static address ${p.rp??'10.0.0.1'}`,'set protocols pim interface all mode sparse'];
   case 'pim-sparse':return [`set protocols pim interface ${p.port&&/^vlan\s*\d+$/i.test(p.port)?`irb.${p.port.replace(/\D/g,'')}`:`${J}.0`} mode sparse`];
   case 'igmp-snooping':return fam!=='junos-sw'?{u:'IGMP snooping is a switch feature'}:['set protocols igmp-snooping vlan all'];}}
 if(host||!(ios||nx||eos))return {u:fam.startsWith('junos')?'not available on this Junos device':'not available on this device'};
 const IFn=x.port,I=(...b:string[])=>[`interface ${IFn}`,...b.map(l=>(ios?' ':nx?'  ':'   ')+l),'exit'];
 const fb=nx?['feature bgp']:[];
 const rIp=p.radiusIp??(i==='radius-server'?p.ip:undefined)??'10.0.99.20',rKey=p.radiusKey??p.key??'Lab-Radius1',rName=i==='radius-server'&&p.name?p.name:'ISE';
 const pimIf=p.port&&/^vlan\s*\d+$/i.test(p.port)?`Vlan${p.port.replace(/\D/g,'')}`:IFn;
 if(i==='pim-sparse'&&fam==='ios-rt'&&/^Vlan/.test(pimIf))return {u:'a router has no VLAN interfaces — enable PIM on its routed port'};
 switch(i){
  case 'bgp-neighbor':{const nbs=p.peers?.length?p.peers:p.neighbor?[p.neighbor]:[];if(!nbs.length)return {u:'bgp-neighbor needs neighbor.ip'};const L=[...fb,`router bgp ${asn}`];for(const nb of nbs){if(nb.updateSource)L.push(` neighbor ${nb.ip} update-source ${nb.updateSource}`);if(nb.nextHopSelf)L.push(` neighbor ${nb.ip} next-hop-self`);if(nb.routeReflectorClient)L.push(` neighbor ${nb.ip} route-reflector-client`);
   if(nb.sendCommunity)L.push(eos?` neighbor ${nb.ip} send-community`:` neighbor ${nb.ip} send-community${nb.sendCommunity===true||nb.sendCommunity==='standard'?'':' '+nb.sendCommunity}`);}L.push('exit');return L;}
  case 'dot1x':return fam==='ios-rt'?{u:'802.1X port authentication runs on the access switch'}:[...(p.system?(nx?['feature dot1x']:['dot1x system-auth-control']):[]),...(p.port||p.mab||p.criticalVlan?I(...(ios?[...(p.criticalVlan?[`authentication event server dead action authorize vlan ${p.criticalVlan}`]:[]),...(p.mab?['mab']:[]),...(!p.mab&&!p.criticalVlan?['authentication port-control auto','dot1x pae authenticator']:[])]:[...(p.mab?[nx?'dot1x mac-auth-bypass':'dot1x mac based authentication']:['dot1x port-control auto'])])):[])];
  case 'aaa-dot1x':return ios?['aaa new-model',`aaa authentication dot1x default ${Array.isArray(p.dot1x)?p.dot1x.join(' '):'group radius'}`,'aaa authorization network default group radius']:{u:'on this platform 802.1X uses the RADIUS servers directly (no AAA method list)'};
  case 'pim-rp':return ios?['ip multicast-routing distributed',`ip pim rp-address ${p.address??p.rp??'10.0.0.1'}`]:nx?['feature pim',`ip pim rp-address ${p.address??p.rp??'10.0.0.1'} group-list 224.0.0.0/4`]:['router pim sparse-mode','   ipv4',`      rp address ${p.address??p.rp??'10.0.0.1'}`,'   exit','exit'];
  case 'bgp-local-pref':return [...fb,'route-map PREFER-IN permit 10',` set local-preference ${p.localPref??200}`,'exit',`router bgp ${asn}`,` neighbor ${peer} remote-as ${p.peerAs??65002}`,` neighbor ${peer} route-map PREFER-IN in`,'exit'];
  case 'bgp-as-prepend':return [...fb,'route-map PREPEND-OUT permit 10',` set as-path prepend ${(p.prepend??[asn,asn]).join(' ')}`,'exit',`router bgp ${asn}`,` neighbor ${peer} remote-as ${p.peerAs??65002}`,` neighbor ${peer} route-map PREPEND-OUT out`,'exit'];
  case 'bgp-community':return [...fb,'route-map TAG-OUT permit 10',` set community ${(p.communities??[`${asn}:100`]).join(' ')} additive`,'exit',`router bgp ${asn}`,` neighbor ${peer} remote-as ${p.peerAs??asn}`,` neighbor ${peer} send-community${eos?'':' both'}`,` neighbor ${peer} route-map TAG-OUT out`,'exit'];
  case 'bgp-route-reflector':return [...fb,`router bgp ${asn}`,` neighbor ${peer} remote-as ${asn}`,` neighbor ${peer} route-reflector-client`,` neighbor ${peer} next-hop-self`,'exit'];
 case 'vrf':if(eng){const imp=p.rtImport??[],exp=p.rtExport??[];return ios?[`vrf definition ${vrf}`,...(p.rd?[` rd ${p.rd}`]:[]),' address-family ipv4',...exp.map(r=>`  route-target export ${r}`),...imp.map(r=>`  route-target import ${r}`),' exit-address-family','exit']:nx?[`vrf context ${vrf}`,...(p.rd?[`  rd ${p.rd}`]:[]),'  address-family ipv4 unicast',...exp.map(r=>`    route-target export ${r}`),...imp.map(r=>`    route-target import ${r}`),'exit','exit']:[`vrf instance ${vrf}`,'exit',`router bgp ${asn}`,` vrf ${vrf}`,...(p.rd?[`  rd ${p.rd}`]:[]),...imp.map(r=>`  route-target import vpn-ipv4 ${r}`),...exp.map(r=>`  route-target export vpn-ipv4 ${r}`),'exit','exit'];}
  return ios?[`vrf definition ${vrf}`,` rd ${rd}`,' address-family ipv4',`  route-target export ${rtv}`,`  route-target import ${rtv}`,' exit-address-family','exit']:nx?[`vrf context ${vrf}`,`  rd ${rd}`,'  address-family ipv4 unicast',`    route-target both ${rtv}`,'exit','exit']:[`vrf instance ${vrf}`,'exit'];
  case 'vrf-interface':return [...(ios?[`vrf definition ${vrf}`,' address-family ipv4',' exit-address-family','exit']:nx?[`vrf context ${vrf}`,'exit']:[`vrf instance ${vrf}`,'exit']),...I(...(fam==='ios-sw'||!ios?['no switchport']:[]),ios?`vrf forwarding ${vrf}`:nx?`vrf member ${vrf}`:`vrf ${vrf}`,ios?`ip address ${x.ip} ${x.mask}`:`ip address ${x.ip}/${x.len}`,'no shutdown')];
  case 'mpls-ldp':return ios?['mpls label protocol ldp','mpls ldp router-id Loopback0 force',...I('mpls ip')]:nx?['feature mpls ldp','mpls ldp configuration','  router-id Lo0','exit',...I('no switchport','mpls ip')]:['mpls ip','mpls ldp','   router-id interface Loopback0','   no shutdown','exit'];
  case 'l3vpn':return ios?[`router bgp ${asn}`,` neighbor ${peer} remote-as ${asn}`,` neighbor ${peer} update-source Loopback0`,' address-family vpnv4',`  neighbor ${peer} activate`,' exit-address-family',`exit`]:{u:nx?'VPNv4 PE on NX-OS needs the MPLS L3VPN licence — use the IOS-XE PE for this lab':'EOS VPN-IPv4 PE is not modelled here — use the IOS-XE PE for this lab'};
  case 'dot1x-port':return fam==='ios-rt'?{u:'802.1X port authentication runs on the access switch'}:ios?['aaa new-model','aaa authentication dot1x default group radius','aaa authorization network default group radius','dot1x system-auth-control',...I('switchport mode access','authentication port-control auto','mab','dot1x pae authenticator')]:nx?['feature dot1x',...I('dot1x port-control auto','dot1x mac-auth-bypass')]:['dot1x system-auth-control',...I('dot1x port-control auto','dot1x mac based authentication')];
  case 'radius-server':return ios?['aaa new-model',`radius server ${rName}`,` address ipv4 ${rIp} auth-port 1812 acct-port 1813`,` key ${rKey}`,'exit']:{u:'set the RADIUS server on the IOS-XE access switch in this lab (NX-OS / EOS radius-server host is not modelled)'};
  case 'multicast-routing':return ios?['ip multicast-routing distributed',`ip pim rp-address ${p.rp??'10.0.0.1'}`]:nx?['feature pim',`ip pim rp-address ${p.rp??'10.0.0.1'} group-list 224.0.0.0/4`]:['router multicast','   ipv4','      routing','   exit','exit','router pim sparse-mode','   ipv4',`      rp address ${p.rp??'10.0.0.1'}`,'   exit','exit'];
  case 'pim-sparse':return fam==='ios-sw'&&!x.port?{u:'enable PIM on the routed / SVI interface'}:[...(nx?['feature pim',...(/^Vlan/.test(pimIf)?['feature interface-vlan']:[])]:[]),...(ios?['ip multicast-routing distributed']:[]),`interface ${pimIf}`,...((nx||eos)&&!/^Vlan/.test(pimIf)?[(nx?'  ':'   ')+'no switchport']:[]),eos?'   pim ipv4 sparse-mode':ios?' ip pim sparse-mode':'  ip pim sparse-mode','exit'];
  case 'igmp-snooping':return fam==='ios-rt'?{u:'IGMP snooping is a switch feature'}:['ip igmp snooping'];}
 return {u:'not modelled'};}
/* v42 optics: breakout a QSFP head into lanes; let a third-party (non-vendor-coded) module link where the NOS allows it */
function optics(d:Device,fam:Fam,i:Intent,p:IntentParams):Body{
 if(i==='interface-fec'){const port=(p.port&&resolveIf(d,p.port))??ports(d).find(q=>/SFP28|SFP56|QSFP|OSFP/.test(String(physicalPortForSlot(d,q)?.connector??'')));if(!port||!/SFP28|SFP56|QSFP|OSFP/.test(String(physicalPortForSlot(d,port)?.connector??'')))return {u:'FEC applies to 25G and faster ports — this model has none'};
  const n=N(d,port),m=(p.fecMode??(['auto','off','fc','rs','rs544'].includes(String(p.mode))?p.mode:'rs')) as 'auto'|'off'|'fc'|'rs'|'rs544';const M=(o:Record<string,string>)=>o[m];
  switch(fam){
   case 'ios-sw':case 'ios-rt':return [`interface ${n}`,` fec ${M({auto:'auto',off:'off',fc:'cl74',rs:'cl91',rs544:'cl119'})}`,'exit'];
   case 'nxos':return [`interface ${n}`,`  fec ${M({auto:'auto',off:'off',fc:'fc-fec',rs:'rs-fec',rs544:'kp-fec'})}`,'exit'];
   case 'eos':return [`interface ${n}`,m==='auto'?'   default error-correction encoding':m==='off'?'   no error-correction encoding':`   error-correction encoding ${m==='fc'?'fire-code':'reed-solomon'}`,'exit'];
   case 'junos-sw':case 'junos-rt':case 'junos-fw':return m==='rs544'||m==='auto'?{u:'Junos picks KP4 / auto FEC from the optic — set fec74, fec91 or none to override'}:[`set interfaces ${n} gigether-options fec ${M({off:'none',fc:'fec74',rs:'fec91'})}`];
   case 'aoscx':return m==='rs544'?{u:'AOS-CX offers cl74-fc / cl91-rs / off / auto'}:[`interface ${n}`,`    fec ${M({auto:'auto',off:'off',fc:'cl74-fc',rs:'cl91-rs'})}`,'    exit'];
   case 'fos-fw':case 'fos-sw':return m==='rs544'?{u:'FortiOS offers cl91-rs-fec / cl74-fc-fec / disable'}:fosBlock('system interface',`"${n}"`,[`forward-error-correction ${M({auto:'auto',off:'disable',fc:'cl74-fc-fec',rs:'cl91-rs-fec'})}`]);
   case 'nvue':return m==='rs544'?{u:'NVUE: rs covers RS-FEC; KP4 is chosen automatically on 400G+'}:[`nv set interface ${n} link fec ${M({auto:'auto',off:'off',fc:'baser',rs:'rs'})}`];
   case 'sonic':return m==='rs544'?{u:'SONiC `rs` selects RS-FEC / KP4 automatically for the port speed'}:[`sudo config interface fec ${n} ${M({auto:'auto',off:'none',fc:'fc',rs:'rs'})}`];
   default:return {u:'FEC is not configurable on this platform'};}}
 if(i==='service-unsupported-transceiver')switch(fam){
  case 'ios-sw':case 'ios-rt':return ['service unsupported-transceiver','no errdisable detect cause gbic-invalid'];
  case 'nxos':return ['service unsupported-transceiver'];
  case 'aoscx':return ['allow-unsupported-transceiver','y'];
  case 'eos':return p.key?[`service unsupported-transceiver ${p.customer??'LAB'} ${p.key}`]:{u:'EOS needs an Arista-issued key: service unsupported-transceiver <customer> <key> (pass customer + key) — otherwise use an Arista-qualified module'};
  case 'junos-sw':case 'junos-rt':case 'junos-fw':return {u:'Junos only raises a minor "unsupported optic" alarm and the link still comes up — nothing to unlock'};
  default:return {u:'this platform does not lock optics to its own vendor coding'};}
 const whole={...d,net:{...d.net,breakout:undefined}} as Device; /* a split port is listed as its lanes only: look it up by the name of the whole port */
 const head=(p.port&&(resolveIf(d,p.port)??resolveIf(whole,p.port)))?.split('/')[0]/* with the cable in, EOS lists the port as its lanes */??ports(d).find(q=>/QSFP|OSFP/.test(String(physicalPortForSlot(d,q)?.connector??'')));
 if(!head||!/QSFP|OSFP/.test(String(physicalPortForSlot(d,head)?.connector??'')))return {u:'no QSFP/OSFP port to break out on this model'};
 const conn=String(physicalPortForSlot(d,head)?.connector??''),cage=cageLanes(conn)!,rate=cage.gbps; /* one cage table (cageLanes.ts): OSFP 800G, QSFP-DD 400G, QSFP56 200G, QSFP28 100G, QSFP+ 40G */
 const legs=p.legs??4,leg=Number(String(p.speed??p.legSpeed??rate/legs).replace(/g$/i,''));const n=N(d,head);const k=n.match(/(\d+)\/(\d+)\/(\d+)$/)??n.match(/()(\d+)\/(\d+)$/);
 if(legs===1){const L=unbreakLines(String(flavorOf(d)),n,(d.net as {breakout?:Record<string,{legs:number;speed:string}>}|undefined)?.breakout?.[head]??{legs:4,speed:`${rate/4}g`},rate);return L.length?fam==='eos'?[L[0],`   ${L[1]}`,'exit']:L:{u:'breakout on this platform is not modelled here'};}
 switch(fam){
  case 'ios-sw':return [`hw-module breakout ${n.match(/(\d+)$/)?.[1]}`];
  case 'nxos':return [`interface breakout module ${k?.[2]||1} port ${k?.[3]??1} map ${leg}g-${legs}x`];
  case 'eos':{const L=eosBreakoutLines(n,cage,legs,leg);return L?L.flatMap(l=>/^interface /.test(l)?[l]:[`   ${l}`,'exit']):{u:`${legs} × ${leg}G does not fit this ${conn} port (${cage.gbps}G over ${cage.lanes} lanes)`};} /* each leg's speed: <=50G legs forced per lane, faster legs as rate over lanes per interface */
  case 'junos-sw':case 'junos-rt':case 'junos-fw':{const j=n.match(/^\w+-(\d+)\/(\d+)\/(\d+)/);return j?[`set chassis fpc ${j[1]} pic ${j[2]} port ${j[3]} channel-speed ${leg}g`]:{u:'port has no FPC/PIC/port address'};}
  case 'nvue':return [`nv set interface ${n} link breakout ${legs}x`];
  case 'sonic':return [`sudo config interface breakout ${n} ${legs}x${leg}G -y`];
  default:return {u:'breakout on this platform is not modelled here'};}}
function cfgWrap(fam:Fam,body:string[],d?:Device):string[]{switch(fam){
 case 'ios-sw':case 'ios-rt':return ['enable','configure terminal',...body,'end'];case 'eos':return ['enable','configure',...body,'end'];case 'nxos':case 'aoscx':return ['configure terminal',...body,'end'];
 case 'iosxr':return ['configure',...body,'commit','end'];case 'ise':return ['configure terminal',...body,'end'];case 'ciena':return !d||d.modelKey==='ciena-8112'?['config',...body,'exit']:body;
 case 'junos-sw':case 'junos-rt':case 'junos-fw':return ['configure',...body,'commit and-quit'];case 'panos':return ['configure',...body,'commit','exit'];case 'nvue':return [...body,'nv config apply'];default:return body;}}
function execWrap(fam:Fam,body:string[]):string[]{return fam==='ios-sw'||fam==='ios-rt'||fam==='eos'?['enable',...body]:body;}
/** show / verify commands for an intent, in this device's syntax */
/** verify commands for the deep (v45) intents, per platform family */
function deepVerify(fam:string,intent:string,p:IntentParams,x:{port?:string}):string[]|undefined{const J=/^junos/.test(fam),N=fam==='nxos',V=fam==='nvue'||fam==='cumulus',A=/aruba|aoscx/.test(fam);const vrf=(p as {name?:string}).name;
 switch(intent){
  case 'bgp-neighbor':case 'bgp-local-pref':case 'bgp-as-prepend':case 'bgp-route-reflector':case 'bgp-community':return J?['show bgp summary','show route protocol bgp']:V?['nv show vrf default router bgp neighbor']:A?['show bgp all summary']:['show ip bgp summary','show ip bgp'];
  case 'vrf':case 'vrf-interface':case 'l3vpn':return J?['show route instance',...(vrf?[`show route table ${vrf}.inet.0`]:[])]:V?['nv show vrf']:['show vrf',...(vrf?[`show ip route vrf ${vrf}`]:[])];
  case 'mpls-ldp':return J?['show ldp neighbor','show route table mpls.0']:['show mpls ldp neighbor','show mpls forwarding-table'];
  case 'radius-server':return J?['show network-access aaa statistics authentication'] /* authd's accept / reject / challenge counters (junos45.ts); the `radius` keyword is the MX subscriber-management form */:N?['show radius-server statistics']:A?['show radius-server detail']:['show radius statistics','show aaa servers'];
  case 'dot1x':case 'dot1x-port':case 'aaa-dot1x':return J?['show dot1x interface']:N?['show dot1x all']:A?['show port-access clients']:['show access-session','show authentication sessions'];
  case 'pim-sparse':case 'multicast-routing':return J?['show pim interfaces','show pim neighbors']:N?['show ip pim interface brief','show ip pim neighbor']:['show ip pim interface',...(x.port?[]:[]),'show ip pim neighbor'];
  case 'pim-rp':return J?['show pim rps']:['show ip pim rp mapping'];}
 return undefined;}
export function verifyFor(d:Device,intentIn:Intent|string,p:IntentParams={}):string[]{const intent=(INTENT_ALIASES[intentIn]??intentIn) as Intent;const fam=familyOf(d);const t=VER[fam];if(!t)return [];const x=P(d,p);if(!t[intent]){const dv=deepVerify(fam,intent,p,x as {port?:string});if(dv)return dv;}return (t[intent]??t['*'])?.(x)??[];}
/** intents this model supports (menus, port-card actions) */
export function intentsFor(d:Device):Intent[]{return INTENTS.filter(i=>commandsFor(d,i).kind!=='unsupported');}

// ------------------------------------------------------------------ validation through each vendor's own parser
export const REFUSED=/(^|\n)\s*(% ?(?!Tip)(Invalid|Incomplete|Ambiguous|Unknown|Bad|Command rejected|Interface .* not found|Not simulated)|-(?:ba)?sh: .*: (?:command )?not found|SHELL PARSER FAILURE|syntax error|error: |Error: |ERROR: |unknown command|Unknown command|command not found|is not recognized|Invalid syntax|Invalid config|Validation Error|command parse error|Command fail|value parse error|entry not found|not a valid|Commit failed|isn't supported on|is not supported with the|Unrecognized command|Invalid input)/;
/** Replay `lines` on a scratch copy of the device (its own CLI / shell) and report every refused line. */
export function checkLines(board:Board|undefined,d:Device,lines:string[]):{ok:boolean;refusals:{line:string;output:string}[]}{
 // lazy import: manage.ts pulls the whole CLI stack
 // eslint-disable-next-line @typescript-eslint/no-require-imports
 const M=MANAGE!;const b0:Board=board?{...board,devices:board.devices.map(x=>x.id===d.id?{...d}:x)}:{...blank(),devices:[{...d}]};let b=b0;const refusals:{line:string;output:string}[]=[];
 const fam=familyOf(d);
 if(fam==='win'||fam==='linux'||fam==='appliance'){let hs={};const rt=M.createNetRuntime();for(const l of lines){const r=M.runHostSession(b,rt,d.id,hs,l);b=r.board;hs=r.session;if(REFUSED.test(r.output))refusals.push({line:l,output:r.output.split('\n').filter(Boolean).slice(-2).join(' / ')});}return {ok:!refusals.length,refusals};}
 let s=M.consoleStartCli(d);if((s as {setup?:unknown}).setup){let r=M.runLiveCli(b,d.id,s,'');b=r.board;s=r.session;r=M.runLiveCli(b,d.id,s,'no');b=r.board;s=r.session;r=M.runLiveCli(b,d.id,s,'');b=r.board;s=r.session;}
 for(const l of lines){const r=M.runLiveCli(b,d.id,s,l);b=r.board;s=r.session;if(REFUSED.test(r.output))refusals.push({line:l,output:r.output.split('\n').filter(Boolean).slice(-2).join(' / ')});
  if((s as {confirm?:string}).confirm){const c=M.runLiveCli(b,d.id,s,(s as {confirm?:string}).confirm==='password'?labEnableSecret(d)??'':'');b=c.board;s=c.session;}}
 return {ok:!refusals.length,refusals};}
/** Is this single line accepted by the device's own parser in the given mode? (config = inside the vendor's config mode) */
export function isCommandValidFor(d:Device,line:string,mode:'exec'|'config'='config'):{ok:boolean;error?:string}{const fam=familyOf(d);
 const seq=mode==='exec'?execWrap(fam,[line]):cfgWrap(fam,[line],d).filter(l=>!/^(end|commit and-quit|commit|exit|nv config apply)$/.test(l));const r=checkLines(undefined,d,seq);return r.ok?{ok:true}:{ok:false,error:r.refusals[0]?.output};}
type ManageApi={runLiveCli:typeof import('../manage.ts').runLiveCli;runHostSession:typeof import('../manage.ts').runHostSession;consoleStartCli:typeof import('../manage.ts').consoleStartCli;createNetRuntime:typeof import('../net/engine.ts').createNetRuntime};
let MANAGE:ManageApi|undefined;
/** wired once by manage.ts (avoids an import cycle: manage → cli → intents) */
export function registerIntentRuntime(api:ManageApi){MANAGE=api;}

/** The first "look around" commands for a device (live guide, port card, quick chips): interface status, neighbours, VLANs /
    trunks — in this device's syntax; [] for gear without a console. */
export function showCommandsFor(d:Device,port?:string):string[]{const fam=familyOf(d);const pn=port?N(d,port):undefined;
 switch(fam){
  case 'ios-sw':return ['show interfaces status',...(pn?[`show interfaces ${pn}`]:[]),'show cdp neighbors','show vlan brief','show interfaces trunk'];
  case 'ios-rt':return ['show ip interface brief',...(pn?[`show interfaces ${pn}`]:[]),'show cdp neighbors','show ip route'];
  case 'nxos':return ['show interface brief',...(pn?[`show interface ${pn}`]:[]),'show lldp neighbors','show vlan brief','show interface trunk'];
  case 'eos':return ['show interfaces status',...(pn?[`show interfaces ${pn}`]:[]),'show lldp neighbors','show vlan','show interfaces trunk'];
  case 'junos-sw':return ['show interfaces terse',...(pn?[`show interfaces ${pn}`]:[]),'show lldp neighbors','show vlans','show ethernet-switching table'];
  case 'junos-rt':return ['show interfaces terse',...(pn?[`show interfaces ${pn}`]:[]),'show lldp neighbors','show route'];
  case 'junos-fw':return ['show interfaces terse',...(pn?[`show interfaces ${pn}`]:[]),'show security zones','show security policies','show route'];
  case 'aoscx':return ['show interface brief',...(pn?[`show interface ${pn}`]:[]),'show lldp neighbor-info','show vlan'];
  case 'fos-fw':return ['get system interface physical','get router info routing-table all','get system status'];
  case 'fos-sw':return ['get system interface physical','show switch interface','get system status'];
  case 'panos':return ['show interface all','show routing route','show arp all'];
  case 'nvue':return ['nv show interface',...(pn?[`nv show interface ${pn}`]:[]),'nv show system','nv show vrf default router rib ipv4 route'];
  case 'sonic':return ['show interfaces status',...(pn?[`show interfaces status ${pn}`]:[]),'show lldp table','show ip route','show ip bgp summary'];
  case 'iosxr':return ['show ipv4 interface brief',...(pn?[`show interfaces ${pn}`]:[]),'show lldp neighbors','show route'];
  case 'ciena':{const mk=String(d.modelKey??'');return mk==='polatis-7000n'?['show system','show cross-connects','show port-power']:mk==='ciena-rls'?['show system','show slots','show optical-power','show alarms']:mk==='ciena-waveserver-5'?['software show','chassis show','port show','ptp show']:['software show','port show','xcvr show','rib show'];}
  case 'opengear':return ['ogcli get ports','ogcli get physifs'];
  case 'nodegrid':return ['show /system/about/','show /settings/devices/'];
  case 'f5':return ['show /sys version','show /net interface','show /ltm virtual','show /ltm pool'];
  case 'ise':return ['show application status ise','show interface','show ise radius-clients','show ise users'];
  case 'netcloud':return ['status wan','status modem','status system','route'];
  case 'routeros':return ['/interface print','/ip address print','/ip route print'];
  case 'win':return ['ipconfig /all','arp -a'];case 'linux':return ['ip -br addr','ip route','ip neigh'];
  default:return [];}}

/** Several intents for one device merged into one typed block (bodies concatenated, wrapped once in the vendor's config mode).
    GUI-only gear returns its click paths; intents the model lacks are listed with the reason. */
export function combineIntents(d:Device,items:{intent:Intent|string;params?:IntentParams}[]):{kind:'cli'|'gui'|'none';lines:string[];steps:string[];unsupported:string[]}{
 const fam=familyOf(d);const cfgBody:string[]=[],execBody:string[]=[],steps:string[]=[],unsupported:string[]=[];
 for(const it of items){const r=commandsFor(d,it.intent,it.params??{});if(r.kind==='cli'){(r.mode==='exec'?execBody:cfgBody).push(...r.body);}else if(r.kind==='gui')steps.push(...r.steps.filter(s=>!steps.includes(s)));else unsupported.push(`${it.intent}: ${r.reason}`);}
 const lines=[...(cfgBody.length?cfgWrap(fam,cfgBody,d):[]),...(execBody.length?execWrap(fam,execBody):[])];
 if(lines.length)return {kind:'cli',lines,steps,unsupported};return {kind:steps.length?'gui':'none',lines:[],steps,unsupported};}
/** Bulk port panel: the selected ports' changes in this device's own syntax. */
export function bulkPortIntents(ports:string[],o:{description?:string;mode?:'access'|'trunk';vlan?:number;vlans?:number[];native?:number;edge?:boolean;speed?:string;admin?:'up'|'down'}):{intent:Intent;params:IntentParams}[]{
 const out:{intent:Intent;params:IntentParams}[]=[];
 for(const port of ports){if(o.description)out.push({intent:'description',params:{port,description:o.description}});
  if(o.mode==='access')out.push({intent:'access-port',params:{port,vlan:o.vlan}});if(o.mode==='trunk')out.push({intent:'trunk-port',params:{port,vlans:o.vlans,...(o.native?{native:o.native}:{})}});
  if(o.edge&&o.mode!=='trunk')out.push({intent:'portfast',params:{port}},{intent:'bpduguard',params:{port}});
  if(o.speed)out.push({intent:'speed-duplex',params:{port,speed:o.speed==='auto'?'auto':Number(o.speed)}});
  if(o.admin)out.push({intent:o.admin==='up'?'no-shutdown':'shutdown',params:{port}});}
 return out;}

/** The Config tab echoes what each form did as IOS lines (Packet Tracer style). On other platforms, re-express those lines through
    the intents so the learner sees THIS device's syntax; lines with no catalogued equivalent are reported, never shown as IOS. */
export function fromIosLines(d:Device,ios:string[]):{lines:string[];untranslated:string[]}{const fam=familyOf(d);
 /* the Config tab's bridge priority line on an IOS switch in MST mode is `spanning-tree mst 0 priority` (net/stpSet.ts; B3 round 1) */
 if(fam==='ios-sw'||fam==='ios-rt')return {lines:ios.flatMap(l=>{const m0=l.match(/^interface ([^\s·]+)\s*·.*$/);if(m0)return [`interface ${m0[1]}`];const m=l.match(/^(no )?spanning-tree vlan 1-4094 priority(?: (\d+))?$/);const r=m&&!m[1]===!!m[2]?stpPrioritySet(d,m[2]?Number(m[2]):undefined):undefined;return r?r.lines:[l];}),untranslated:[]};
 const items:{intent:Intent;params:IntentParams}[]=[];const untranslated:string[]=[];let ifn:string|undefined,vlanCtx:number|undefined,ospf=false,ospfPid='1',ospfRid:string|undefined=d.net?.ospf?.routerId;
 const knownPhysIps:Record<string,string|undefined>=Object.fromEntries(ports(d).map(p=>[p,d.net?.ifaces?.[p]?.ip]));
 const knownLoIps:Record<string,string|undefined>=Object.fromEntries(Object.entries(d.net?.loopbacks??{}).map(([k,l])=>[k,l.ip||undefined]));
 const knownSviIps:Record<string,string|undefined>=Object.fromEntries(Object.entries(d.net?.svis??{}).map(([k,s])=>[k,s.ip]));
 const ip2u=(ip:string)=>ip.split('.').reduce((a,o)=>(a*256+Number(o))>>>0,0);
 const chunks:{kind:'cfg'|'exec'|'raw';lines:string[]}[]=[];const guiStepsSeen=new Set<string>();
 const appendChunk=(kind:'cfg'|'exec'|'raw',ls:string[])=>{if(!ls.length)return;const last=chunks[chunks.length-1];if(last&&last.kind===kind)last.lines.push(...ls);else chunks.push({kind,lines:[...ls]});};
 const flushItems=()=>{
  if(!items.length)return;
  for(const it of items){
   const r=commandsFor(d,it.intent,it.params??{});
   if(r.kind==='cli')appendChunk(r.mode==='exec'?'exec':'cfg',r.body);
   else if(r.kind==='gui')appendChunk('raw',r.steps.filter(s=>!guiStepsSeen.has(s)&&(guiStepsSeen.add(s),true)));
   else untranslated.push(`${it.intent}: ${r.reason}`);
  }
  items.length=0;
 };
 const mask2len=(m:string)=>m.split('.').reduce((a,x)=>a+Number(x).toString(2).replace(/0/g,'').length,0);
 const areaDot=(a:string)=>/^\d+$/.test(a)?[24,16,8,0].map(sh=>Math.floor(Number(a)/2**sh)%256).join('.'):a;
 const pushExtra=(body:string[],exec:string[]=[])=>{flushItems();if(body.length)appendChunk('cfg',body);if(exec.length)appendChunk('raw',exec);};
 const xlateLo=(loNum:string,sub:string):boolean=>{
  let m:RegExpMatchArray|null;
  if(sub==='remove'){
   const oldLoIp=knownLoIps[loNum];delete knownLoIps[loNum];syncFosTableIp(oldLoIp,undefined);
   if(fam==='nxos')pushExtra([`no interface loopback${loNum}`]);
   else if(fam==='eos'||fam==='iosxr'||fam==='aoscx')pushExtra([`no interface ${fam==='aoscx'?`loopback ${loNum}`:`Loopback${loNum}`}`]);
   else if(fam.startsWith('junos'))pushExtra([`delete interfaces lo0 unit ${loNum}`]);
   else if(fam==='panos')pushExtra([`delete network interface loopback units loopback.${loNum}`,`delete network virtual-router default interface loopback.${loNum}`]);
   else if(fam==='fos-fw'||fam==='fos-sw')pushExtra(['config system interface',` delete "loopback${loNum}"`,'end']);
   else if(fam==='sonic')pushExtra([],[`sudo config interface ip remove Loopback${loNum}`]);
   else if(fam==='nvue')pushExtra(['nv unset interface lo']);
   else if(fam==='routeros')pushExtra([],[`/ip address remove [find interface=lo${loNum==='0'?'':loNum}]`]);
   else pushExtra([],[`# Remove Loopback${loNum} in ${vendorLabel(d)}`]);
   return true;
  }
  if((m=sub.match(/^ip address (\S+) (\S+)$/))){
   syncFosTableIp(knownLoIps[loNum],m[1]);knownLoIps[loNum]=m[1];
   const cidr=`${m[1]}/${mask2len(m[2])}`;
   if(fam==='nxos')pushExtra([`interface loopback${loNum}`,`  ip address ${cidr}`,'  exit']);
   else if(fam==='eos')pushExtra([`interface Loopback${loNum}`,`   ip address ${cidr}`,'   exit']);
   else if(fam==='iosxr')pushExtra([`interface Loopback${loNum}`,` ipv4 address ${m[1]} ${m[2]}`,' exit']);
   else if(fam==='aoscx')pushExtra([`interface loopback ${loNum}`,`    ip address ${cidr}`,'    exit']);
   else if(fam.startsWith('junos'))pushExtra([`set interfaces lo0 unit ${loNum} family inet address ${cidr}`]);
   else if(fam==='panos')pushExtra([`set network interface loopback units loopback.${loNum} ip ${cidr}`,`set network virtual-router default interface loopback.${loNum}`]);
   else if(fam==='fos-fw'||fam==='fos-sw')pushExtra(['config system interface',` edit "loopback${loNum}"`,'  set vdom "root"','  set type loopback',`  set ip ${m[1]} ${m[2]}`,'  set allowaccess ping',' next','end']);
   else if(fam==='sonic')pushExtra([],[`sudo config interface ip add Loopback${loNum} ${cidr}`]);
   else if(fam==='nvue')pushExtra([`nv set interface lo ip address ${cidr}`]);
   else if(fam==='routeros')pushExtra([],[`/ip address add address=${cidr} interface=lo${loNum==='0'?'':loNum}`]);
   else pushExtra([],[`# Set Loopback${loNum} IP ${cidr} in ${vendorLabel(d)}`]);
   return true;
  }
  if(sub==='no ip address'){
   syncFosTableIp(knownLoIps[loNum],undefined);delete knownLoIps[loNum];
   if(fam==='nxos'||fam==='eos'||fam==='aoscx')pushExtra([`interface ${fam==='nxos'?`loopback${loNum}`:fam==='aoscx'?`loopback ${loNum}`:`Loopback${loNum}`}`,'  no ip address','  exit']);
   else if(fam==='iosxr')pushExtra([`interface Loopback${loNum}`,' no ipv4 address',' exit']);
   else if(fam.startsWith('junos'))pushExtra([`delete interfaces lo0 unit ${loNum} family inet address`,`set interfaces lo0 unit ${loNum} family inet`]);
   else if(fam==='panos')pushExtra([`delete network interface loopback units loopback.${loNum} ip`]);
   else if(fam==='fos-fw'||fam==='fos-sw')pushExtra(['config system interface',` edit "loopback${loNum}"`,'  unset ip',' next','end']);
   else if(fam==='sonic')pushExtra([],[`sudo config interface ip remove Loopback${loNum}`]);
   else if(fam==='nvue')pushExtra(['nv unset interface lo ip address']);
   else pushExtra([],[`# Clear Loopback${loNum} IP in ${vendorLabel(d)}`]);
   return true;
  }
  if((m=sub.match(/^(no )?description(?: (.+))?$/))){
   const txt=m[1]?'':(m[2]??'');
   if(fam==='nxos'||fam==='eos'||fam==='iosxr'||fam==='aoscx')pushExtra([`interface ${fam==='nxos'?`loopback${loNum}`:fam==='aoscx'?`loopback ${loNum}`:`Loopback${loNum}`}`,txt?`  description ${txt}`:'  no description','  exit']);
   else if(fam.startsWith('junos'))pushExtra([txt?`set interfaces lo0 unit ${loNum} description "${txt}"`:`delete interfaces lo0 unit ${loNum} description`]);
   else if(fam==='fos-fw'||fam==='fos-sw')pushExtra(['config system interface',` edit "loopback${loNum}"`,txt?`  set description "${txt}"`:'  unset description',' next','end']);
   else pushExtra([],[`# Loopback${loNum} description: ${txt||'(cleared)'}`]);
   return true;
  }
  if(sub==='shutdown'||sub==='no shutdown'){
   const off=sub==='shutdown';
   if(fam==='nxos'||fam==='eos'||fam==='iosxr'||fam==='aoscx')pushExtra([`interface ${fam==='nxos'?`loopback${loNum}`:fam==='aoscx'?`loopback ${loNum}`:`Loopback${loNum}`}`,off?'  shutdown':'  no shutdown','  exit']);
   else if(fam.startsWith('junos'))pushExtra([`${off?'set':'delete'} interfaces lo0 unit ${loNum} disable`]);
   else if(fam==='fos-fw'||fam==='fos-sw')pushExtra(['config system interface',` edit "loopback${loNum}"`,`  set status ${off?'down':'up'}`,' next','end']);
   else pushExtra([],[`# Loopback${loNum} ${off?'disabled':'enabled'}`]);
   return true;
  }
  return false;
 };
 const xlateSvi=(v:string,sub:string):boolean=>{
  if(sub==='no ip address'){
   syncFosTableIp(knownSviIps[v],undefined);delete knownSviIps[v];
   if(fam==='nxos')pushExtra(['feature interface-vlan',`interface vlan${v}`,'  no ip address','  exit']);
   else if(fam==='eos'||fam==='aoscx')pushExtra([`interface ${fam==='aoscx'?`vlan ${v}`:`Vlan${v}`}`,'  no ip address','  exit']);
   else if(fam.startsWith('junos'))pushExtra([`delete interfaces irb unit ${v} family inet address`]);
   else if(fam==='nvue')pushExtra([`nv unset interface vlan${v} ip address`]);
   else if(fam==='sonic')pushExtra([],[`sudo config interface ip remove Vlan${v}`]);
   else if(fam==='fos-sw')pushExtra(['config system interface',` edit "vlan${v}"`,`  set vlanid ${v}`,'  set interface "internal"','  unset ip',' next','end']);
   else if(fam==='fos-fw')pushExtra(['config system interface',` edit "vlan${v}"`,'  unset ip',' next','end']);
   else pushExtra([],[`# Clear Vlan${v} IP in ${vendorLabel(d)}`]);
   return true;
  }
  if(sub==='shutdown'||sub==='no shutdown'){
   const off=sub==='shutdown';
   if(fam==='nxos')pushExtra(['feature interface-vlan',`interface vlan${v}`,off?'  shutdown':'  no shutdown','  exit']);
   else if(fam==='eos'||fam==='aoscx')pushExtra([`interface ${fam==='aoscx'?`vlan ${v}`:`Vlan${v}`}`,off?'  shutdown':'  no shutdown','  exit']);
   else if(fam==='sonic')pushExtra([],[`vtysh -c "configure terminal" -c "interface Vlan${v}" -c "${off?'shutdown':'no shutdown'}"`]);
   else if(fam==='fos-sw')pushExtra(['config system interface',` edit "vlan${v}"`,`  set vlanid ${v}`,'  set interface "internal"',`  set status ${off?'down':'up'}`,' next','end']);
   else if(fam==='fos-fw')pushExtra(['config system interface',` edit "vlan${v}"`,`  set status ${off?'down':'up'}`,' next','end']);
   else pushExtra([],[`# Vlan${v} ${off?'disabled':'enabled'} in ${vendorLabel(d)}`]);
   return true;
  }
  const dm=sub.match(/^(no )?description(?: (.+))?$/);
  if(dm){
   const txt=dm[1]?'':(dm[2]??'');
   if(fam==='nxos')pushExtra(['feature interface-vlan',`interface vlan${v}`,txt?`  description ${txt}`:'  no description','  exit']);
   else if(fam==='eos'||fam==='aoscx')pushExtra([`interface ${fam==='aoscx'?`vlan ${v}`:`Vlan${v}`}`,txt?`  description ${txt}`:'  no description','  exit']);
   else if(fam.startsWith('junos'))pushExtra([txt?`set interfaces irb unit ${v} description "${txt}"`:`delete interfaces irb unit ${v} description`]);
   else if(fam==='nvue')pushExtra([txt?`nv set interface vlan${v} description "${txt}"`:`nv unset interface vlan${v} description`]);
   else pushExtra([],[`# Vlan${v} description: ${txt||'(cleared)'}`]);
   return true;
  }
  return false;
 };
  type FosLeaf={settings?:Record<string,string[]>};
  type FosTbl={edits?:Record<string,FosLeaf&{sections?:Record<string,{edits?:Record<string,FosLeaf>}>}>};
  const fosPair=(a?:string[]):[string,string]=>!a?.length?['','']:a.length>=2?[a[0],a[1]]:(()=>{const [ip0,ln0]=a[0].split('/');return ip0&&ln0?[ip0,toMask(Number(ln0))]:['',''];})();
  const rawFosTop=(d.net as {fos?:{sections?:Record<string,FosTbl>}}|undefined)?.fos;
  const fosTable:{id:number;ip:string;mask:string}[]=(()=>{
   if(fam!=='fos-fw')return [];
   const fosNets=rawFosTop?.sections?.['router ospf']?.edits?.['']?.sections?.network?.edits;
   if(fosNets)return Object.entries(fosNets).map(([k,nd])=>{const [ip,mask]=fosPair(nd.settings?.prefix);return {id:Number(k)||1,ip,mask:mask||'255.255.255.255'};});
   const oaNum=(v:unknown)=>typeof v==='number'?v:v&&typeof v==='object'&&'area' in v?Number((v as {area:number}).area):undefined;
   const addedInLog=new Set<string>(),removedBeforeAdd:[string,string][]=[];
   let scanIf:string|undefined,clearedAll=false;const scanPhys={...knownPhysIps},scanLo={...knownLoIps},scanSvi={...knownSviIps};
   const syncScanIp=(oldIp:string|undefined,newIp:string|undefined)=>{
    if(!oldIp||oldIp===newIp)return;
    const oldK=`${oldIp}|255.255.255.255`;
    if(addedInLog.has(oldK)){addedInLog.delete(oldK);if(newIp)addedInLog.add(`${newIp}|255.255.255.255`);}
   };
   for(const rawL of ios){
    const sl=rawL.trim();let sm:RegExpMatchArray|null;
    if(!rawL.startsWith(' '))scanIf=undefined;
    if(/^no router ospf\b/.test(sl)){clearedAll=true;addedInLog.clear();continue;}
    if((sm=sl.match(/^no interface Loopback\s*(\d+)$/i))){syncScanIp(scanLo[sm[1]],undefined);delete scanLo[sm[1]];continue;}
    if((sm=sl.match(/^no interface vlan\s*(\d+)$/i))){syncScanIp(scanSvi[sm[1]],undefined);delete scanSvi[sm[1]];continue;}
    if((sm=sl.match(/^interface ((?:vlan|loopback)\s*\d+|[^\s·]+)(?:\s*·.*)?$/i))){scanIf=sm[1].replace(/\s+/g,'');continue;}
    if(scanIf&&(sl==='no ip address'||sl==='switchport')){const lM=scanIf.match(/^loopback(\d+)$/i),vM=scanIf.match(/^vlan(\d+)$/i);if(lM){syncScanIp(scanLo[lM[1]],undefined);delete scanLo[lM[1]];}else if(vM){syncScanIp(scanSvi[vM[1]],undefined);delete scanSvi[vM[1]];}else{const sp=slot(d,scanIf);if(sp){syncScanIp(scanPhys[sp],undefined);delete scanPhys[sp];}}continue;}
    if(scanIf&&(sm=sl.match(/^ip address (\S+) (\S+)$/))){const lM=scanIf.match(/^loopback(\d+)$/i),vM=scanIf.match(/^vlan(\d+)$/i);if(lM){syncScanIp(scanLo[lM[1]],sm[1]);scanLo[lM[1]]=sm[1];}else if(vM){syncScanIp(scanSvi[vM[1]],sm[1]);scanSvi[vM[1]]=sm[1];}else{const sp=slot(d,scanIf);if(sp){syncScanIp(scanPhys[sp],sm[1]);scanPhys[sp]=sm[1];}}continue;}
    if((sm=sl.match(/^(no )?network (\S+) (\S+) area \S+$/))){const mk=sm[3].split('.').map(o=>String(255-Number(o))).join('.'),key=`${sm[2]}|${mk}`;if(sm[1]){if(!clearedAll&&!addedInLog.has(key)&&!removedBeforeAdd.some(([i,m2])=>`${i}|${m2}`===key))removedBeforeAdd.push([sm[2],mk]);addedInLog.delete(key);}else addedInLog.add(key);continue;}
    if(scanIf&&(sm=sl.match(/^(no )?ip ospf \d+ area \S+$/))){const lM=scanIf.match(/^loopback(\d+)$/i),vM=scanIf.match(/^vlan(\d+)$/i),ipVal=lM?scanLo[lM[1]]:vM?scanSvi[vM[1]]:scanPhys[slot(d,scanIf)??''];if(ipVal){const key=`${ipVal}|255.255.255.255`;if(sm[1]){if(!clearedAll&&!addedInLog.has(key)&&!removedBeforeAdd.some(([i,m2])=>`${i}|${m2}`===key))removedBeforeAdd.push([ipVal,'255.255.255.255']);addedInLog.delete(key);}else addedInLog.add(key);}}
   }
   if(clearedAll)return removedBeforeAdd.map(([ip,mask],idx)=>({id:idx+1,ip,mask}));
   const curDecomp:[string,string][]=[
    ...(d.net?.ospf?.networks??[]).map(x=>[x.net,x.wildcard.split('.').map(o=>String(255-Number(o))).join('.')] as [string,string]),
    ...ports(d).flatMap(p=>{const c=d.net?.ifaces?.[p];return oaNum(c?.ospfArea)!==undefined&&c?.ip?[[c.ip,'255.255.255.255'] as [string,string]]:[];}),
    ...Object.values(d.net?.loopbacks??{}).flatMap(lb=>oaNum((lb as {ospfArea?:unknown}).ospfArea)!==undefined&&lb.ip?[[lb.ip,'255.255.255.255'] as [string,string]]:[]),
   ].filter(([ip,mk])=>!addedInLog.has(`${ip}|${mk}`));
   const pre=[...removedBeforeAdd,...curDecomp.filter(([ip,mk])=>!removedBeforeAdd.some(([ri,rm])=>ri===ip&&rm===mk))];
   return pre.map(([ip,mask],idx)=>({id:idx+1,ip,mask}));
  })();
  function syncFosTableIp(oldIp:string|undefined,newIp:string|undefined){
   if(fam!=='fos-fw'||!oldIp||oldIp===newIp)return;
   for(let idx=fosTable.length-1;idx>=0;idx--){
    if(fosTable[idx].ip===oldIp&&fosTable[idx].mask==='255.255.255.255'){
     if(newIp)fosTable[idx].ip=newIp;else fosTable.splice(idx,1);
    }
   }
  }
  const fosStaticTable:{id:number;ip:string;mask:string;nh:string}[]=(()=>{
   if(fam!=='fos-fw')return [];
   const fosRts=rawFosTop?.sections?.['router static']?.edits;
   if(fosRts)return Object.entries(fosRts).map(([k,nd])=>{const [ip,mask]=nd.settings?.dst?fosPair(nd.settings.dst):['0.0.0.0','0.0.0.0'];return {id:Number(k)||1,ip,mask:mask||'0.0.0.0',nh:nd.settings?.gateway?.[0]??''};});
   const addedR=new Set<string>(),removedR:[string,string,string][]=[];
   for(const rawL of ios){
    const sl=rawL.trim();const sm=sl.match(/^(no )?ip route (\S+) (\S+) (\S+)/);
    if(!sm)continue;const pfxIp=netOf(sm[2],sm[3]),key=`${pfxIp}|${sm[3]}|${sm[4]}`;
    if(sm[1]){if(!addedR.has(key)&&!removedR.some(([i,m2,g])=>`${i}|${m2}|${g}`===key))removedR.push([pfxIp,sm[3],sm[4]]);addedR.delete(key);}else addedR.add(key);
   }
   const curR=(d.net?.routes??[]).map(r=>[r.prefix,r.mask,r.nextHop] as [string,string,string]).filter(([i,m2,g])=>!addedR.has(`${i}|${m2}|${g}`));
   const preR=[...removedR,...curR.filter(([i,m2,g])=>!removedR.some(([ri,rm,rg])=>ri===i&&rm===m2&&rg===g))];
   return preR.map(([ip,mask,nh],idx)=>({id:idx+1,ip,mask,nh}));
  })();
  const fosOspfAdd=(pfxIp:string,pfxMask:string,ad:string):string[]=>{
   const nextId=Math.max(0,...fosTable.map(e=>e.id))+1;
   fosTable.push({id:nextId,ip:pfxIp,mask:pfxMask});
   return ['config router ospf',' config area',`  edit ${ad}`,'  next',' end',' config network','  edit 0',`   set prefix ${pfxIp} ${pfxMask}`,`   set area ${ad}`,'  next',' end','end'];
  };
  const fosOspfDeleteCmds=(pfxIp:string,pfxMask:string):string[]=>{
   const idx=fosTable.findIndex(e=>e.ip===pfxIp&&e.mask===pfxMask);
   if(idx>=0){const [hit]=fosTable.splice(idx,1);return fosTable.length===0?['config router ospf',' config network','  purge',' end','end']:['config router ospf',' config network',`  delete ${hit.id}`,' end','end'];}
   return fosTable.length===0?['config router ospf',' config network','  purge',' end','end']:[];
  };
 const xlatePhysClear=(rawIf:string,sub:string):boolean=>{
  const pn=N(d,rawIf),slP=slot(d,rawIf),isMgmt0=slP==='Mgmt0';
  if(sub==='no ip address'){
   if(slP){syncFosTableIp(knownPhysIps[slP],undefined);delete knownPhysIps[slP];}
   if(fam==='aoscx'&&isMgmt0)pushExtra(['interface mgmt','    ip dhcp','    exit']);
   else if(fam==='nxos'||fam==='eos'||fam==='aoscx')pushExtra([`interface ${pn}`,'  no ip address','  exit']);
   else if(fam==='iosxr')pushExtra([`interface ${pn}`,' no ipv4 address',' exit']);
   else if(fam.startsWith('junos'))pushExtra([`delete interfaces ${pn} unit 0 family inet address`]);
   else if(fam==='panos')pushExtra(isMgmt0?['delete deviceconfig system ip-address','delete deviceconfig system netmask']:[`delete network interface ethernet ${pn} layer3 ip`]);
   else if(fam==='fos-sw'&&isMgmt0)pushExtra(['config system interface',' edit "internal"','  unset ip',' next','end']);
   else if(fam==='fos-fw'||fam==='fos-sw')pushExtra(['config system interface',` edit "${pn}"`,'  unset ip',' next','end']);
   else if(fam==='nvue')pushExtra([`nv unset interface ${pn} ip address`]);
   else if(fam==='sonic')pushExtra([],[`sudo config interface ip remove ${pn}`]);
   else if(fam==='routeros')pushExtra([],[`/ip address remove [find interface=${pn}]`]);
   else if(fam==='netcloud')pushExtra([],[`set config/interfaces/${pn}/ip_address none`]);
   else if(fam==='ise'){const mTe=pn.match(/^(?:TenGigabitEthernet|Te)\s*([67])$/i),mGi=pn.match(/^(?:GigabitEthernet|Gi)\s*([0-5])$/i);if(mTe||mGi)pushExtra([`interface ${mTe?`TenGigabitEthernet ${mTe[1]}`:`GigabitEthernet ${mGi![1]}`}`,' no ip address','exit']);else pushExtra([],[`# Clear ${pn} IP in CIMC BMC web UI (not ADE-OS CLI)`]);}
   else if(fam==='f5')pushExtra([],[`tmsh delete /net self SELF_${pn}`]);
   else pushExtra([],[`# Clear ${pn} IP in ${vendorLabel(d)}`]);
   return true;
  }
  if(sub==='no description'){
   if(fam==='nxos'||fam==='eos'||fam==='iosxr'||fam==='aoscx')pushExtra([`interface ${pn}`,'  no description','  exit']);
   else if(fam.startsWith('junos'))pushExtra([`delete interfaces ${pn} description`]);
   else if(fam==='panos')pushExtra(isMgmt0?[]:[`delete network interface ethernet ${pn} comment`],isMgmt0?[`# PAN-OS MGT has no interface comment statement`]:[]);
   else if(fam==='fos-fw'||(fam==='fos-sw'&&isMgmt0))pushExtra(['config system interface',` edit "${isMgmt0&&fam==='fos-sw'?'internal':pn}"`,'  unset description',' next','end']);
   else if(fam==='fos-sw')pushExtra(['config switch interface',` edit "${pn}"`,'  unset description',' next','end']);
   else if(fam==='nvue')pushExtra([`nv unset interface ${pn} description`]);
   else if(fam==='sonic')pushExtra([],[`sudo config interface description ${pn} ""`]);
   else if(fam==='routeros')pushExtra([],[`/interface ethernet set [find default-name=${pn}] comment=""`]);
   else if(fam==='netcloud')pushExtra([],[`set config/interfaces/${pn}/description ""`]);
   else if(fam==='f5')pushExtra([],[`tmsh modify /net interface ${pn} description ""`]);
   else if(fam==='ise'){const mTe=pn.match(/^(?:TenGigabitEthernet|Te)\s*([67])$/i),mGi=pn.match(/^(?:GigabitEthernet|Gi)\s*([0-5])$/i);if(mTe||mGi)pushExtra([`interface ${mTe?`TenGigabitEthernet ${mTe[1]}`:`GigabitEthernet ${mGi![1]}`}`,' no description','exit']);else pushExtra([],[`# Clear ${pn} description in CIMC BMC web UI (not ADE-OS CLI)`]);}
   else pushExtra([],[`# Clear ${pn} description in ${vendorLabel(d)}`]);
   return true;
  }
  return false;
 };
 const xlateIfOspf=(targetIf:string,neg:boolean,pid:string,area:string)=>{
  const lo=targetIf.match(/^loopback(\d+)$/i),vl=targetIf.match(/^vlan\s*(\d+)$/i);
  const pName=lo?`Loopback${lo[1]}`:vl?`Vlan${vl[1]}`:N(d,targetIf);
  const ad=areaDot(area);
  if(fam==='eos')pushExtra([`router ospf ${pid}`,'   exit',`interface ${pName}`,neg?'   no ip ospf area':`   ip ospf area ${ad}`,'   exit']);
  else if(fam==='nxos')pushExtra(['feature ospf',...(vl?['feature interface-vlan']:[]),`router ospf ${pid}`,'  exit',`interface ${lo?`loopback${lo[1]}`:vl?`vlan${vl[1]}`:pName}`,neg?`  no ip router ospf ${pid} area ${ad}`:`  ip router ospf ${pid} area ${ad}`,'  exit']);
  else if(fam==='iosxr')pushExtra([`router ospf ${pid}`,` area ${area}`,neg?`  no interface ${pName}`:`  interface ${pName}`,'  exit',' exit']);
  else if(fam==='aoscx')pushExtra([`router ospf ${pid}`,`    area ${ad}`,'    exit',`interface ${lo?`loopback ${lo[1]}`:vl?`vlan ${vl[1]}`:pName}`,neg?`    no ip ospf ${pid} area ${ad}`:`    ip ospf ${pid} area ${ad}`,'    exit']);
  else if(fam.startsWith('junos')){const jif=lo?`lo0.${lo[1]}`:vl?`irb.${vl[1]}`:`${pName}.0`;pushExtra([`${neg?'delete':'set'} protocols ospf area ${ad} interface ${jif}`]);}
  else if(fam==='routeros'){const rif=lo?`lo${lo[1]==='0'?'':lo[1]}`:vl?`vlan${vl[1]}`:pName;pushExtra([],[neg?`/routing ospf interface-template remove [find interfaces=${rif}]`:`/routing ospf interface-template add interfaces=${rif} area=${area}`]);}
  else if(fam==='nvue')pushExtra([`${neg?'nv unset':'nv set'} interface ${lo?'lo':vl?`vlan${vl[1]}`:pName} router ospf area ${ad}`]);
  else if(fam==='sonic')pushExtra([],[`vtysh -c "configure terminal" -c "interface ${pName}" -c "${neg?'no ':''}ip ospf area ${ad}"`]);
  else if(fam==='panos'){const pif=lo?`loopback.${lo[1]}`:pName;pushExtra(neg?[`delete network virtual-router default protocol ospf area ${ad} interface ${pif}`]:['set network virtual-router default protocol ospf enable yes',`set network virtual-router default protocol ospf area ${ad} interface ${pif} enable yes`]);}
  else if(fam==='fos-fw'){
   const ifIp=lo?(knownLoIps[lo[1]]??d.net?.loopbacks?.[lo[1]]?.ip):vl?(knownSviIps[vl[1]]??d.net?.svis?.[vl[1]]?.ip):(knownPhysIps[slot(d,targetIf)??'']??d.net?.ifaces?.[slot(d,targetIf)??'']?.ip);
   if(!neg&&ifIp)pushExtra(fosOspfAdd(ifIp,'255.255.255.255',ad));
   else if(neg&&ifIp){
    const delLines=fosOspfDeleteCmds(ifIp,'255.255.255.255');
    if(delLines.length)pushExtra(delLines);
    else pushExtra([],[`# Remove ${ifIp}/32 from config router ospf -> config network in FortiOS`]);
   }else pushExtra([],[`# ${neg?'Disable':'Enable'} OSPF area ${area} on ${pName} in ${vendorLabel(d)}`]);
  }
  else pushExtra([],[`# ${neg?'Disable':'Enable'} OSPF area ${area} on ${pName} in ${vendorLabel(d)}`]);
 };
 for(let li=0;li<ios.length;li++){const raw=ios[li],l=raw.trim();let m:RegExpMatchArray|null;
  if(!raw.startsWith(' ')){ifn=undefined;vlanCtx=undefined;ospf=false;}
  if((m=l.match(/^no interface Loopback\s*(\d+)$/i))){xlateLo(m[1],'remove');continue;}
  if((m=l.match(/^no interface vlan\s*(\d+)$/i))){
   const v=m[1];syncFosTableIp(knownSviIps[v],undefined);delete knownSviIps[v];
   if(fam==='nxos')pushExtra([`no interface vlan${v}`]);
   else if(fam==='eos'||fam==='aoscx')pushExtra([`no interface ${fam==='aoscx'?`vlan ${v}`:`Vlan${v}`}`]);
   else if(fam.startsWith('junos'))pushExtra([`delete interfaces irb unit ${v}`]);
   else if(fam==='nvue')pushExtra([`nv unset interface vlan${v}`]);
   else if(fam==='sonic')pushExtra([],[`sudo config interface ip remove Vlan${v}`]);
   else if(fam==='fos-sw'||fam==='fos-fw')pushExtra(['config system interface',` delete "vlan${v}"`,'end']);
   else pushExtra([],[`# Remove Vlan${v} SVI in ${vendorLabel(d)}`]);
   continue;
  }
  if((m=l.match(/^interface ((?:vlan|loopback)\s*\d+|[^\s·]+)(?:\s*·.*)?$/i))){ifn=m[1].replace(/\s+/g,'');continue;}
  if((m=l.match(/^vlan (\d+)$/))){vlanCtx=Number(m[1]);items.push({intent:'vlan',params:{vlan:vlanCtx}});continue;}
  if((m=l.match(/^name (\S+)$/))&&vlanCtx){items.push({intent:'vlan',params:{vlan:vlanCtx,name:m[1]}});continue;}
  if((m=l.match(/^hostname (\S+)$/))){items.push({intent:'hostname',params:{hostname:m[1]}});continue;}
  if(l==='ip routing'){items.push({intent:'ip-routing',params:{}});continue;}
  if((m=l.match(/^ip route (\S+) (\S+) (\S+)(?: (\d+))?$/))){
   const pfxIp=netOf(m[1],m[2]);
   if(fam==='fos-fw')fosStaticTable.push({id:Math.max(0,...fosStaticTable.map(e=>e.id))+1,ip:pfxIp,mask:m[2],nh:m[3]});
   items.push({intent:m[4]?'floating-route':'static-route',params:{prefix:`${m[1]}/${mask2len(m[2])}`,nextHop:m[3],...(m[4]?{distance:Number(m[4])}:{})}});continue;
  }
  if((m=l.match(/^no ip route (\S+) (\S+) (\S+)$/))){
   const pfxIp=netOf(m[1],m[2]),pLen=mask2len(m[2]),cidr=`${pfxIp}/${pLen}`,nh=m[3];
   if(fam==='eos'||fam==='nxos'||fam==='aoscx')pushExtra([`no ip route ${cidr} ${nh}`]);
   else if(fam==='iosxr')pushExtra(['router static',' address-family ipv4 unicast',`  no ${cidr} ${nh}`,' exit','exit']);
   else if(fam.startsWith('junos'))pushExtra([`delete routing-options static route ${cidr}`]);
   else if(fam==='nvue')pushExtra([`nv unset vrf default router static ${cidr}`]);
   else if(fam==='sonic')pushExtra([],[`sudo config route del prefix ${cidr} nexthop ${nh}`]);
   else if(fam==='routeros')pushExtra([],[`/ip route remove [find dst-address=${cidr} gateway=${nh}]`]);
   else if(fam==='panos'){
    const panLines=(d.net as {panos?:string[]}|undefined)?.panos??[],cEsc=cidr.replace(/\./g,'\\.'),nhEsc=nh.replace(/\./g,'\\.');
    const namesForDst=panLines.map(pl=>pl.match(new RegExp(`^set network virtual-router \\S+ routing-table ip static-route (\\S+) (?:.+ )?destination ${cEsc}(?: |$)`))?.[1]).filter((x):x is string=>Boolean(x));
    const hitWithNh=namesForDst.find(nm=>panLines.some(pl=>new RegExp(`^set network virtual-router \\S+ routing-table ip static-route ${nm.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')} (?:.+ )?nexthop ip-address ${nhEsc}(?: |$)`).test(pl)));
    const hitNm=hitWithNh??namesForDst[0]??`r-${pfxIp.replace(/\./g,'-')}-${pLen}`;
    pushExtra([`delete network virtual-router default routing-table ip static-route ${hitNm}`]);
   }
   else if(fam==='fos-fw'){
    const rIdx=fosStaticTable.findIndex(e=>e.ip===pfxIp&&e.mask===m![2]&&(!e.nh||e.nh===nh));
    if(rIdx>=0){const [hit]=fosStaticTable.splice(rIdx,1);pushExtra(fosStaticTable.length===0?['config router static',' purge','end']:['config router static',` delete ${hit.id}`,'end']);}
    else pushExtra(fosStaticTable.length===0?['config router static',' purge','end']:[],[...(fosStaticTable.length===0?[]:[`# Remove static route ${cidr} via ${nh} in FortiOS`])]);
   }
   else pushExtra([],[`# Remove static route ${cidr} via ${nh} in ${vendorLabel(d)}`]);
   continue;
  }
  if((m=l.match(/^no router ospf(?: (\d+))?$/))){
   const pid=m[1]??'1';
   ospfRid=undefined;fosTable.length=0;
   if(fam==='eos'||fam==='nxos'||fam==='iosxr'||fam==='aoscx')pushExtra([`no router ospf ${pid}`]);
   else if(fam.startsWith('junos'))pushExtra(['delete protocols ospf']);
   else if(fam==='panos')pushExtra(['delete network virtual-router default protocol ospf']);
   else if(fam==='fos-fw')pushExtra(['config router ospf',' unset router-id',' config network','  purge',' end','end']);
   else if(fam==='nvue')pushExtra(['nv unset router ospf']);
   else if(fam==='sonic')pushExtra([],['vtysh -c "configure terminal" -c "no router ospf"']);
   else if(fam==='routeros')pushExtra([],['/routing ospf interface-template remove [find]']);
   else pushExtra([],[`# Disable OSPF in ${vendorLabel(d)}`]);
   continue;
  }
  if((m=l.match(/^router ospf(?:\s+(\d+))?$/))){ospf=true;ospfPid=m[1]??'1';continue;}
  /* the Config tab's bridge priority (B3): the switch's own line from the one place that stores it (net/stpSet.ts) */
  if(!ifn&&(m=l.match(/^(no )?spanning-tree vlan 1-4094 priority(?: (\d+))?$/))&&!m[1]===!!m[2]){const r=stpPrioritySet(d,m[2]?Number(m[2]):undefined);if(r){if(r.gui)pushExtra([],r.lines);else pushExtra(r.lines);continue;}}
  if(ospf&&(m=l.match(/^(no )?router-id(?: (\S+))?$/))){
   const neg=Boolean(m[1]),ridVal=m[2];
   ospfRid=neg?undefined:ridVal;
   if(fam==='eos'||fam==='nxos'||fam==='iosxr'||fam==='aoscx')pushExtra([...(fam==='nxos'?['feature ospf']:[]),`router ospf ${ospfPid}`,neg?'  no router-id':`  router-id ${ridVal}`,'  exit']);
   else if(fam.startsWith('junos'))pushExtra([neg?'delete routing-options router-id':`set routing-options router-id ${ridVal}`]);
   else if(fam==='panos')pushExtra([neg?'delete network virtual-router default protocol ospf router-id':`set network virtual-router default protocol ospf router-id ${ridVal}`]);
   else if(fam==='fos-fw')pushExtra(['config router ospf',neg?' unset router-id':` set router-id ${ridVal}`,'end']);
   else if(fam==='nvue')pushExtra([neg?'nv unset router ospf router-id':`nv set router ospf router-id ${ridVal}`]);
   else if(fam==='sonic')pushExtra([],[`vtysh -c "configure terminal" -c "router ospf" -c "${neg?'no ':''}ospf router-id${neg?'':` ${ridVal}`}"`]);
   else pushExtra([],[`# OSPF router-id ${neg?'cleared':ridVal} in ${vendorLabel(d)}`]);
   continue;
  }
  if(ospf&&(m=l.match(/^(no )?network (\S+) (\S+) area (\S+)$/))){
   const neg=Boolean(m[1]),nwIp=m[2],wildStr=m[3],ar=m[4],ad=areaDot(ar);
   const maskStr=wildStr.split('.').map(o=>String(255-Number(o))).join('.'),pLen=mask2len(maskStr);
   if(fam==='eos')pushExtra(['ip routing',`router ospf ${ospfPid}`,`   ${neg?'no ':''}network ${nwIp}/${pLen} area ${ad}`,'exit']);
   else if(fam==='fos-fw'){
    if(neg){fosTable.length&&(void 0);const delLines=fosOspfDeleteCmds(nwIp,maskStr);if(delLines.length)pushExtra(delLines);else pushExtra([],[`# Remove ${nwIp} ${maskStr} from config router ospf -> config network in FortiOS`]);}
    else pushExtra(fosOspfAdd(nwIp,maskStr,ad));
   }
   else if(fam==='sonic')pushExtra([],[`vtysh -c "configure terminal" -c "router ospf" -c "${neg?'no ':''}network ${nwIp}/${pLen} area ${ad}"`]);
   else{
    const matchIp=(ip?:string)=>Boolean(ip&&/^\d+\.\d+\.\d+\.\d+$/.test(ip)&&((ip2u(ip)^ip2u(nwIp))&(~ip2u(wildStr)>>>0))===0);
    const matchedIfs=[
     ...ports(d).filter(p=>matchIp(knownPhysIps[p])),
     ...Object.keys({...d.net?.loopbacks,...knownLoIps}).filter(k=>matchIp(knownLoIps[k])).map(k=>`Loopback${k}`),
     ...Object.keys({...d.net?.svis,...knownSviIps}).filter(v=>matchIp(knownSviIps[v])).map(v=>`Vlan${v}`),
    ];
    if(matchedIfs.length)for(const mkIf of matchedIfs)xlateIfOspf(mkIf,neg,ospfPid,ar);
    else pushExtra([],[`# OSPF ${neg?'remove ':''}network ${nwIp} ${wildStr} area ${ar}: enable OSPF on matching interfaces in ${vendorLabel(d)}`]);
   }
   continue;
  }
  if(ifn){const vl=ifn.match(/^vlan\s*(\d+)$/i),lo=ifn.match(/^loopback(\d+)$/i);
   if((m=l.match(/^(no )?ip ospf (\d+) area (\S+)$/))){
    if(!lo&&!vl&&!m[1]){
     const pnO=N(d,ifn);let curIfO:string|undefined=ifn,canceledByL2=false;
     for(let k=li+1;k<ios.length;k++){
      const kr=ios[k],kl=kr.trim();
      if(!kr.startsWith(' ')){const im=kl.match(/^interface ((?:vlan|loopback)\s*\d+|[^\s·]+)(?:\s*·.*)?$/i);curIfO=im?im[1].replace(/\s+/g,''):undefined;continue;}
      if(curIfO&&N(d,curIfO)===pnO){
       if(kl==='switchport'||/^switchport (access|trunk)\b/.test(kl))canceledByL2=true;
       else if(kl==='no switchport'||/^ip ospf \d+ area \S+$/.test(kl))canceledByL2=false;
      }
     }
     if(canceledByL2)continue;
    }
    xlateIfOspf(ifn,Boolean(m[1]),m[2],m[3]);continue;
   }
   if(lo&&xlateLo(lo[1],l))continue;
   if(vl&&xlateSvi(vl[1],l))continue;
   if(xlatePhysClear(ifn,l))continue;
   if(l==='shutdown'||l==='no shutdown'){items.push({intent:l==='shutdown'?'shutdown':'no-shutdown',params:{port:ifn}});continue;}
   if((m=l.match(/^description (.+)$/))){items.push({intent:'description',params:{port:ifn,description:m[1]}});continue;}
   if(l==='no switchport'||l==='switchport'){
    const routedOn=l==='no switchport',pn=N(d,ifn);
    if(!routedOn){const slP=slot(d,ifn);if(slP){syncFosTableIp(knownPhysIps[slP],undefined);delete knownPhysIps[slP];}for(let idx=items.length-1;idx>=0;idx--)if(items[idx].intent==='interface-ip'&&N(d,items[idx].params.port)===pn)items.splice(idx,1);}
    else{for(let idx=items.length-1;idx>=0;idx--)if(['access-port','trunk-port','voice-vlan'].includes(items[idx].intent)&&N(d,items[idx].params.port)===pn)items.splice(idx,1);}
    let supersededMode=false,laterL2Vlan=false,curIf:string|undefined=ifn;
    for(let k=li+1;k<ios.length;k++){
     const kr=ios[k],kl=kr.trim();
     if(!kr.startsWith(' ')){const im=kl.match(/^interface ((?:vlan|loopback)\s*\d+|[^\s·]+)(?:\s*·.*)?$/i);curIf=im?im[1].replace(/\s+/g,''):undefined;continue;}
     if(curIf&&N(d,curIf)===pn){
      if(kl==='no switchport'||kl==='switchport'||/^ip address \S+ \S+$/.test(kl)){supersededMode=true;break;}
      if(!routedOn&&/^switchport (access|trunk)\b/.test(kl))laterL2Vlan=true;
     }
    }
    if(supersededMode)continue;
    if(!routedOn&&laterL2Vlan){
     if(fam==='eos'||fam==='nxos')pushExtra([`interface ${pn}`,'  switchport','  exit']);
     else if(fam.startsWith('junos'))pushExtra([`delete interfaces ${pn} unit 0 family inet`]);
     continue;
    }
    if(fam==='eos'||fam==='nxos')pushExtra([`interface ${pn}`,routedOn?'  no switchport':'  switchport','  exit']);
    else if(fam==='aoscx')pushExtra([`interface ${pn}`,routedOn?'    routing':'    no routing','exit']);
    else if(fam.startsWith('junos'))pushExtra(routedOn?[`delete interfaces ${pn} unit 0 family ethernet-switching`,`set interfaces ${pn} unit 0 family inet`]:['set vlans default vlan-id 1',`delete interfaces ${pn} unit 0 family inet`,`set interfaces ${pn} unit 0 family ethernet-switching interface-mode access`,`set interfaces ${pn} unit 0 family ethernet-switching vlan members default`]);
    else if(fam==='nvue')pushExtra(routedOn?[`nv unset interface ${pn} bridge domain br_default`,`nv set interface ${pn} ip routing on`]:[`nv unset interface ${pn} router ospf`,`nv unset interface ${pn} ip routing`,`nv unset interface ${pn} ip address`,'nv set bridge domain br_default vlan 1',`nv set interface ${pn} bridge domain br_default access 1`]);
    else if(fam==='sonic')pushExtra([],[`vtysh -c "configure terminal" -c "interface ${pn}" -c "${routedOn?'no switchport':'switchport'}"`]);
    else pushExtra([],[`# ${pn}: ${routedOn?'routed port':'L2 switchport'} in ${vendorLabel(d)}`]);
    continue;
   }
   if(l==='switchport mode access'||l==='switchport mode trunk')continue;
   if((m=l.match(/^switchport access vlan (\d+)$/))){const pn=N(d,ifn);for(let idx=items.length-1;idx>=0;idx--)if(items[idx].intent==='interface-ip'&&N(d,items[idx].params.port)===pn)items.splice(idx,1);items.push({intent:'access-port',params:{port:ifn,vlan:Number(m[1])}});continue;}
   if((m=l.match(/^switchport trunk allowed vlan ([\d,-]+)$/))){const pn=N(d,ifn);for(let idx=items.length-1;idx>=0;idx--)if(items[idx].intent==='interface-ip'&&N(d,items[idx].params.port)===pn)items.splice(idx,1);items.push({intent:'trunk-port',params:{port:ifn,vlans:m[1].split(',').map(Number).filter(Boolean)}});continue;}
   if((m=l.match(/^switchport trunk native vlan (\d+)$/))){items.push({intent:'trunk-port',params:{port:ifn,native:Number(m[1])}});continue;}
   if((m=l.match(/^switchport voice vlan (\d+)$/))){items.push({intent:'voice-vlan',params:{port:ifn,voiceVlan:Number(m[1])}});continue;}
   if((m=l.match(/^ip address (\S+) (\S+)$/))){if(vl){syncFosTableIp(knownSviIps[vl[1]],m[1]);knownSviIps[vl[1]]=m[1];}else{const slP=slot(d,ifn);if(slP){syncFosTableIp(knownPhysIps[slP],m[1]);knownPhysIps[slP]=m[1];}const pn=N(d,ifn);for(let idx=items.length-1;idx>=0;idx--)if(['access-port','trunk-port','voice-vlan'].includes(items[idx].intent)&&N(d,items[idx].params.port)===pn)items.splice(idx,1);}items.push(vl?{intent:'svi',params:{vlan:Number(vl[1]),ip:m[1],mask:m[2]}}:{intent:'interface-ip',params:{port:ifn,ip:m[1],mask:m[2]}});continue;}
   if((m=l.match(/^ip helper-address (\S+)$/))){items.push({intent:'dhcp-relay',params:{...(vl?{vlan:Number(vl[1])}:{port:ifn}),server:m[1]}});continue;}
   if(l==='spanning-tree portfast'){items.push({intent:'portfast',params:{port:ifn}});continue;}
   if(l==='spanning-tree bpduguard enable'){items.push({intent:'bpduguard',params:{port:ifn}});continue;}
   if((m=l.match(/^speed (\S+)$/))){items.push({intent:'speed-duplex',params:{port:ifn,speed:m[1]==='auto'?'auto':Number(m[1])}});continue;}
   if((m=l.match(/^mtu (\d+)$/))){items.push({intent:'interface-mtu',params:{port:ifn,mtu:Number(m[1])}});continue;}
   if(/^switchport port-security/.test(l)){if(!items.some(x=>x.intent==='port-security'&&x.params.port===ifn))items.push({intent:'port-security',params:{port:ifn}});continue;}}
  untranslated.push(l);}
 flushItems();
 return {lines:chunks.flatMap(ch=>ch.kind==='cfg'?cfgWrap(fam,ch.lines,d):ch.kind==='exec'?execWrap(fam,ch.lines):ch.lines),untranslated};}

/** A short, vendor-worded phrase for prose and status toasts: the key command(s) of the intent on THIS device
    ("no shutdown", "delete interfaces ge-0/0/1 disable", "set status up", or the GUI step). */
export function actionPhrase(d:Device,intent:Intent|string,p:IntentParams={}):string{const r=commandsFor(d,intent,p);
 if(r.kind==='gui')return r.steps.slice(-3).join(' › ');if(r.kind==='unsupported')return '';
 const ctx=/^(interface |exit$|end$|next$|config |edit |configure( terminal)?$|enable$|commit( and-quit)?$|nv config apply$|vlan \d+$)/;
 let key=r.body.map(l=>l.trim()).filter(l=>l&&!ctx.test(l));if(!/shutdown|recover/.test(String(intent))){const k2=key.filter(l=>!/^(no shutdown|no routing|set status up)$/.test(l));if(k2.length)key=k2;}
 /* the line that carries the change goes first: VLAN membership over mode / VLAN creation / clean-up (Junos `delete …`, `set vlans … vlan-id`, `vlan N`) */
 {const aux=/^(delete |set vlans \S+ vlan-id |vlan \d+$|exit$)/;const k3=key.filter(l=>!aux.test(l));if(k3.length)key=k3;const keyFirst=/(vlan members|access vlan|vlan access|bridge domain br_default access|allowed vlan|vlan trunk allowed|native-vlan)/;key=[...key.filter(l=>keyFirst.test(l)),...key.filter(l=>!keyFirst.test(l))];}if(!key.length){const c=r.lines.find(l=>/^commit/.test(l.trim()));return c?'commit':r.note??'';}return key.slice(0,2).join('; ');}
/** "enabled (no shutdown)" / "disabled (set interfaces ge-0/0/1 disable)" — the status-toast wording for a port's admin change on this device. */
export function portAdminPhrase(d:Device,port:string,up:boolean):string{const ph=actionPhrase(d,up?'no-shutdown':'shutdown',{port});return `${up?'enabled':'disabled'}${ph?` (${ph})`:''}`;}
/** Short platform name for headings ("IOS", "Junos", "EOS" …). */
export function vendorLabel(d:Device):string{
 const fam=familyOf(d);if(fam==='ciena'){const mk=String(d.modelKey??'');return mk==='polatis-7000n'?'Polatis OCS':mk==='ciena-rls'?'6500 RLS':mk==='ciena-waveserver-5'?'Waveserver OS':'SAOS 10';}
 const map={'ios-sw':'IOS','ios-rt':'IOS',iosxr:'IOS XR',nxos:'NX-OS',eos:'EOS','junos-sw':'Junos','junos-rt':'Junos','junos-fw':'Junos',aoscx:'AOS-CX','fos-fw':'FortiOS','fos-sw':'FortiSwitchOS',panos:'PAN-OS',nvue:'NVUE',sonic:'SONiC',ciena:'SAOS 10',f5:'F5 TMOS',ise:'Cisco ISE',netcloud:'NetCloud OS',routeros:'RouterOS',nvos:'NVOS',opengear:'Opengear',nodegrid:'Nodegrid',ap:'AP',unifi:'UniFi',meraki:'Meraki',webui:'web UI',ftd:'FTD',win:'Windows',linux:'Linux',appliance:'device',none:'device'} satisfies Record<Fam,string>;
 return map[fam];}

/** The enable secret the lab knows in plain text (a typed `enable secret X`, a lab preset, or `enable password`); undefined when only a hash is stored. */
export function labEnableSecret(d:Device):string|undefined{const n=(d.net??{}) as {enableSecret?:string;enableSecretType?:string;enablePassword?:string};
 if(n.enableSecret&&(!n.enableSecretType||n.enableSecretType==='0')&&!/^\$\d\$/.test(n.enableSecret))return n.enableSecret;return n.enablePassword;}
