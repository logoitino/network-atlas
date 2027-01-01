/** v84: Live Network Discovery & Auto-Map Engine (Auvik-style Phase 1).
 *  Parses real multi-vendor CLI outputs (Cisco IOS/IOS-XE/NX-OS, Arista EOS, Juniper Junos, HPE Aruba AOS-CX)
 *  AND `network-atlas-collector-v1` JSON snapshots from `atlas-collector.py`, deduplicates bidirectional
 *  LLDP/CDP links, matches exact ports FIRST via `cliName`, replays real vendor configs through `runLiveCli`
 *  (stripping credentials/passwords, honoring `no ip routing`, reporting any dropped config blocks),
 *  and produces a 100% valid, immediately simulatable Network Atlas `Board` tagged for Live Ops mode. */

import {carrier,parseBoard,ports,type Board,type CableType,type Device,type Kind,type PortProfile} from '../board.ts';
import {cliName,flavorOf} from '../cli/common.ts';
import {consoleStartCli,runLiveCli} from '../manage.ts';
import {createNetRuntime} from '../net/engine.ts';
import type {NetConfig} from '../net/types.ts';
import {seatCabledOptics} from '../opticsSeat.ts';
import {markSaved} from '../planner/index.ts';
import {isApplianceModel} from '../references.ts';
import {Kit} from '../planner/kit.ts';
import {STAND_IN,identify,mapName,parseSeen,type Draw,type ScanEntry,type Seen} from './scanFacts.ts';

export type DiscoveredVendor='cisco'|'arista'|'juniper'|'aruba'|'fortinet'|'paloalto'|'ubiquiti'|'generic';
export type DiscoveredRole='router'|'firewall'|'core-switch'|'switch'|'ap'|'server'|'workstation';

export type DiscoveredNeighbor={
 localPort:string;
 remoteDevice:string;
 remotePort:string;
 remotePlatform?:string;
 remoteIp?:string;
 /** 'assumed': a range scan sees who is there, not how they are connected */
 protocol:'lldp'|'cdp'|'assumed';
};

export type DiscoveredInterface={
 name:string;
 ip?:string;
 mask?:string;
 vlan?:number;
 mode?:'access'|'trunk'|'routed';
 allowedVlans?:number[];
 nativeVlan?:number;
 description?:string;
 /** parsed transceiver hint (e.g. 'lr', 'er', 'zr', 'sr') so single-mode links get OS2 fiber */
 transceiver?:string;
};

export type DiscoveredDevice={
 name:string;
 vendor:DiscoveredVendor;
 model?:string;
 role:DiscoveredRole;
 mgmtIp?:string;
 vlans:Record<number,string>;
 interfaces:DiscoveredInterface[];
 routes:{prefix:string;mask:string;nextHop:string}[];
 ospf?:{routerId?:string;networks:{net:string;wildcard:string;area:number}[]};
 neighbors:DiscoveredNeighbor[];
 /** clean config-only lines extracted from this device's own CLI capture (credentials stripped) */
 rawConfigLines?:string[];
 /** true if `no ip routing` was explicitly present in own config */
 explicitNoRouting?:boolean;
 /** true if `ip routing` was explicitly present in own config */
 explicitRouting?:boolean;
 /** top-level config statements omitted/unsupported so preview warns transparently */
 droppedBlocks?:string[];
 /** true if any password/secret lines were stripped for privacy */
 credsStripped?:boolean;
 /** v86 range scan: the facts seen, what it probably is, and what it is drawn as */
 seen?:Seen;
 what?:string;
 maker?:string;
 why?:string;
 draw?:Draw;
 /** the stand-in for the cables and Wi-Fi a range scan cannot see */
 standIn?:boolean;
 /** true when device was only seen in another device's CDP/LLDP table (no own config pasted) */
 inferred?:boolean;
};

export type CollectorSnapshot={
 schema:'network-atlas-collector-v1';
 collectedAt?:string;
 source?:string;
 rawCli?:string;
 devices:Array<{
  name:string;
  mgmtIp?:string;
  vendor?:string;
  model?:string;
  role?:string;
  vlans?:Record<string,string>;
  interfaces?:Array<{name:string;ip?:string;mask?:string;vlan?:number;mode?:string;allowedVlans?:number[];nativeVlan?:number;description?:string}>;
  routes?:Array<{prefix:string;mask:string;nextHop:string}>;
  ospf?:{routerId?:string;networks?:{net:string;wildcard:string;area:number}[]};
  neighbors?:DiscoveredNeighbor[];
 }>;
};

export type DiscoveryResult={
 ok:boolean;
 error?:string;
 devices:DiscoveredDevice[];
 links:{a:string;pa:string;b:string;pb:string;protocol:DiscoveredNeighbor['protocol']}[];
 vlans:number[];
 subnets:string[];
 warnings:string[];
 board:Board;
};

const M24='255.255.255.0';
const EMPTY_BOARD:Board={version:1,devices:[],cables:[],racks:[]};

function fail(error:string):DiscoveryResult{
 return {ok:false,error,devices:[],links:[],vlans:[],subnets:[],warnings:[],board:EMPTY_BOARD};
}

function cidrToMask(prefixLen:number):string{
 const n=Math.max(0,Math.min(32,prefixLen));
 const bits=n===0?0:(0xffffffff<<(32-n))>>>0;
 return [(bits>>>24)&255,(bits>>>16)&255,(bits>>>8)&255,bits&255].join('.');
}

/** Normalize a hostname: preserve IPv4 addresses whole (never cut 192.168.10.1 -> "192"!),
 *  strip NX-OS serial parentheses `N9K-B(FDO24190123)` -> `N9K-B`, and strip FQDN domain suffixes. */
function cleanName(raw:unknown):string{
 if(typeof raw!=='string')return '';
 let s=raw.trim().replace(/^["']|["']$/g,'');
 s=s.replace(/\([^)]*\)$/,'').trim();
 if(/^\d{1,3}(?:\.\d{1,3}){3}$/.test(s))return s;
 s=s.split('.')[0];
 return s.replace(/[^A-Za-z0-9._-]/g,'').slice(0,36);
}

/** Normalize port names across vendor abbreviations (`GigabitEthernet1/0/1` === `Gi1/0/1`, `Ethernet49/1` === `Et49/1`). */
function normPortKey(p:string):string{
 return p.trim().toLowerCase().replace(/^["']|["']$/g,'')
  .replace(/^tengigabitethernet/,'te')
  .replace(/^twentyfivegige/,'twe')
  .replace(/^fortygigabitethernet/,'fo')
  .replace(/^hundredgige/,'hu')
  .replace(/^gigabitethernet/,'gi')
  .replace(/^fastethernet/,'fa')
  .replace(/^ethernet/,'eth')
  .replace(/^et(\d)/,'eth$1')
  .replace(/\.0$/,'')
  .replace(/\s+/g,'');
}

function inferVendorFromText(text:string):DiscoveredVendor{
 const t=text.toLowerCase();
 if(/arista|dcs-7|ccs-7|\beos\b/.test(t))return 'arista';
 if(/juniper|junos|ex4400|ex2300|mx204|srx\d|set system host-name|set interfaces (?:ge|xe|et|irb)/.test(t))return 'juniper';
 if(/aruba|aos-cx|cx-?8325|cx-?6100|cx-?6300|vlan trunk allowed|router vrrp enable/.test(t))return 'aruba';
 if(/fortigate|fortios|fg-\d/.test(t))return 'fortinet';
 if(/palo alto|pan-os|pa-\d/.test(t))return 'paloalto';
 if(/ubiquiti|unifi|udm-?pro|usw-/.test(t))return 'ubiquiti';
 if(/cisco|ios|catalyst|nexus|c9300|c9200|c8300|isr|n9k|switchport/.test(t))return 'cisco';
 return 'generic';
}

function inferRole(name:string,model:string|undefined,ownText:string,sviCount:number):DiscoveredRole{
 const t=`${name} ${model??''}`.toLowerCase();
 if(/\b(fw|firewall|srx|fortigate|pa-\d|asa|ftd|udm)\b/.test(t))return 'firewall';
 if(/\b(ap-|ap\d|cw9166|wifi|wlan|access.?point)\b/.test(t))return 'ap';
 if(/\b(srv|server|db-|app-|web-|nas)\b/.test(t))return 'server';
 if(/\b(pc-|pc\d|laptop|workstation|client)\b/.test(t))return 'workstation';
 if(/\b(c8300|isr|asr|mx204|router|isp|wan|edge|gw|r\d)\b/.test(t)&&!/sw/.test(t))return 'router';
 if(/\b(core|dist|spine|aggr|cx-?8325|7280|n9k)\b/.test(t)||sviCount>=2)return 'core-switch';
 if(/interface vlan\d+[\s\S]*?ip address/i.test(ownText)&&!/acc/i.test(name))return 'core-switch';
 return 'switch';
}

/** Map a discovered vendor + model + role onto Network Atlas's real 177-model hardware catalog.
 *  Always match explicit hardware model strings FIRST before generic role fallbacks. */
export function matchHardwareModel(d:Pick<DiscoveredDevice,'vendor'|'model'|'role'|'draw'>):{kind:Kind;modelKey?:Device['modelKey'];reference?:Device['reference'];label:string;matched:boolean}{
 if(d.draw)return {...d.draw,matched:true};
 const m=(d.model??'').toLowerCase();
 if(d.role==='ap')return {kind:'ap',modelKey:'cw9166i',label:'Cisco Catalyst CW9166I AP',matched:true};
 if(d.role==='server')return {kind:'server',modelKey:'r660',label:'Dell PowerEdge R660 Server',matched:true};
 if(d.role==='workstation')return {kind:'workstation',label:'Workstation',matched:true};
 if(/srx/i.test(m))return {kind:'firewall',modelKey:'srx1500',label:'Juniper SRX1500',matched:true};
 if(/forti|fg-/i.test(m))return {kind:'firewall',modelKey:'fortigate-100f',label:'Fortinet FortiGate 100F',matched:true};
 if(/pa-\d|palo/i.test(m))return {kind:'firewall',modelKey:'pa-3220',label:'Palo Alto PA-3220',matched:true};
 if(/udm|dream machine/i.test(m))return {kind:'router',modelKey:'udm-pro-max',label:'Ubiquiti UDM-Pro-Max',matched:true};
 if(/mx204/i.test(m))return {kind:'router',modelKey:'mx204',label:'Juniper MX204',matched:true};
 if(/c8300|isr|asr/i.test(m))return {kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300',matched:true};
 if(/7280/i.test(m))return {kind:'switch',modelKey:'arista-7280sr3-48yc8',label:'Arista 7280SR3-48YC8',matched:true};
 if(/7050|720/i.test(m))return {kind:'switch',modelKey:'arista-720xp-48zc2',label:'Arista 720XP-48ZC2',matched:true};
 if(/ex4400/i.test(m))return {kind:'switch',modelKey:'ex4400-48p',label:'Juniper EX4400-48P',matched:true};
 if(/ex2300/i.test(m))return {kind:'switch',modelKey:'ex2300-48p',label:'Juniper EX2300-48P',matched:true};
 if(/8325/i.test(m))return {kind:'switch',reference:'cx-8325-jl625a',label:'HPE Aruba CX 8325',matched:true};
 if(/6300/i.test(m))return {kind:'switch',modelKey:'cx6300m-48p',label:'HPE Aruba CX 6300M-48P',matched:true};
 if(/6100/i.test(m))return {kind:'switch',modelKey:'cx6100-48g',label:'HPE Aruba CX 6100-48G',matched:true};
 if(/n9k|nexus/i.test(m))return {kind:'switch',reference:'nexus-93180yc-fx3',label:'Cisco Nexus 93180YC-FX3',matched:true};
 if(/c9200/i.test(m))return {kind:'switch',modelKey:'c9200l-24p-4x',label:'Cisco Catalyst 9200L-24P',matched:true};
 if(/c9300/i.test(m))return {kind:'switch',modelKey:'c9300-48p',label:'Cisco Catalyst 9300-48P',matched:true};
 if(d.vendor==='juniper'&&d.role==='firewall')return {kind:'firewall',modelKey:'srx1500',label:'Juniper SRX1500',matched:true};
 if(d.vendor==='fortinet')return {kind:'firewall',modelKey:'fortigate-100f',label:'Fortinet FortiGate 100F',matched:true};
 if(d.vendor==='paloalto')return {kind:'firewall',modelKey:'pa-3220',label:'Palo Alto PA-3220',matched:true};
 if(d.vendor==='ubiquiti'&&(d.role==='switch'||d.role==='core-switch'))return {kind:'switch',modelKey:'usw-pro-24-poe',label:'Ubiquiti UniFi Switch Pro 24 PoE',matched:true};
 if(d.vendor==='ubiquiti')return {kind:'router',modelKey:'udm-pro-max',label:'Ubiquiti UDM-Pro-Max',matched:true};
 if(d.vendor==='juniper'&&d.role==='router')return {kind:'router',modelKey:'mx204',label:'Juniper MX204',matched:true};
 if(d.role==='firewall')return {kind:'firewall',modelKey:'fpr-1140',label:'Cisco Firepower 1140',matched:true};
 if(d.vendor==='arista'&&d.role==='core-switch')return {kind:'switch',modelKey:'arista-7280sr3-48yc8',label:'Arista 7280SR3-48YC8',matched:true};
 if(d.vendor==='arista')return {kind:'switch',modelKey:'arista-720xp-48zc2',label:'Arista 720XP-48ZC2',matched:true};
 if(d.vendor==='juniper'&&d.role==='core-switch')return {kind:'switch',modelKey:'ex4400-48p',label:'Juniper EX4400-48P',matched:true};
 if(d.vendor==='juniper')return {kind:'switch',modelKey:'ex2300-48p',label:'Juniper EX2300-48P',matched:true};
 if(d.vendor==='aruba'&&d.role==='core-switch')return {kind:'switch',reference:'cx-8325-jl625a',label:'HPE Aruba CX 8325',matched:true};
 if(d.vendor==='aruba')return {kind:'switch',modelKey:'cx6100-48g',label:'HPE Aruba CX 6100-48G',matched:true};
 if(d.role==='router')return {kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300',matched:true};
 if(d.vendor==='cisco')return {kind:'switch',modelKey:'c9300-48p',label:'Cisco Catalyst 9300-48P',matched:true};
 return {kind:'switch',modelKey:'c9300-48p',label:'Generic L2/L3 Switch (Catalyst 9300)',matched:false};
}

/** Reject arbitrary prose like "hello world" or "vlan 10 is for staff" — require a real CLI line or structured show output. */
function hasNetworkSignal(chunk:string):boolean{
 return /(?:^\s*(?:hostname\s+[A-Za-z0-9._-]+\s*$|Hostname\s*:\s*\S+|set system host-name\s+\S+|interface\s+(?:Vlan|Loopback|Port-channel|Gigabit|TenGigabit|FastEthernet|Ethernet|Gi|Te|Fa|Eth|1\/1\/|ge-|xe-|et-)|vlan\s+[\d,-]+\s*$|router\s+(?:ospf|bgp|vrrp|eigrp|isis)\b|ip route\s+\d|ip routing\s*$|no ip routing\s*$|set\s+(?:interfaces|vlans|protocols|routing-options|security|firewall)\s+|switchport\s+(?:mode|access|trunk)\b|spanning-tree\s+|(?:ip\s+)?access-list\s+)|Device ID\s*:|System Name\s*[:=]|Local (?:Intf|Port|Interface)\b|LOCAL-PORT\s+CHASSIS-ID|Model\s+Number\s*[:=]|^(?:[A-Za-z0-9._-]+@)?[A-Za-z0-9._-]+[#>]\s*(?:show|terminal|no page|enable)\b|\S+\s+uptime\s+is\s+)/im.test(chunk);
}

/** Fail-closed secret/credential detector across IOS, EOS, NX-OS, Junos & Aruba AOS-CX.
 *  Matches ANY line containing a password, secret, key, PSK, SNMP community/user, auth credential, priv key,
 *  or URL `user:pass@` — with a short explicit safe list — stripped BEFORE config replay AND NEVER echoed in warnings! */
const SECRET_SAFE_RE=/^\s*(?:crypto\s+key\s+generate\s+rsa\b|(?:no\s+)?service\s+password-encryption\b|ip\s+ssh\b|login\s+local\b|transport\s+input\b|private-vlan\b|switchport\s+private-vlan\b|set\s+system\s+services\s+ssh\b)/i;
const SECRET_LINE_RE=/(?:^|\s)(?:snmp-server\s+(?:community|host|user)\b|snmpv3\s+user\b|set\s+snmp\s+(?:community|v3)\b)|:\/\/[^/\s:@]+:[^/\s@]+@|\b(?:password|passwd|secret|chap-secret|key-string|pre-shared-key|shared-secret|passphrase|psk|community|authentication-key|message-digest-key|simple-password|encrypted-password|plain-text-password|ascii-text|auth|priv)\b\s+\S+|(?:^|\s)key\s+(?:0|5|6|7|8|9|md5|sha|ascii|hex)?\s*\S+|\b(?:standby|vrrp|glbp)\b.*\bauthentication\b/i;

function isSecretLine(line:string):boolean{
 return SECRET_LINE_RE.test(line)&&!SECRET_SAFE_RE.test(line);
}

/** Inner device splitter: splits multi-device pastes OR multi-device uploaded files on
 *  `hostname`, `set system host-name`, Juniper `Hostname:`, or prompt-name changes (`SW-A#` -> `SW-B#`, `admin@SW-A>` -> `admin@SW-B>`). */
function splitInnerDevices(section:string):string[]{
 const lines=section.split('\n');
 const chunks:string[][]=[];
 let cur:string[]=[];
 let curName='';
 let seenExplicitHost=false;
 for(const ln of lines){
  const hm=ln.match(/^\s*(?:hostname\s+(\S+)|set system host-name\s+(\S+)|Hostname\s*:\s*(\S+))/i);
  const pm=ln.match(/^(?:[A-Za-z0-9._-]+@)?([A-Za-z][A-Za-z0-9._-]{1,35})[#>]\s*(?:show|terminal|no page|enable)/i);
  const nextName=hm?cleanName(hm[1]??hm[2]??hm[3]):pm?cleanName(pm[1]):'';
  const isNewExplicit=Boolean(hm&&/^(?:\s*hostname\s+|\s*set system host-name\s+)/i.test(ln));
  if(nextName&&curName&&nextName!==curName&&cur.length>=2){
   chunks.push(cur);
   cur=[ln];
   curName=nextName;
   seenExplicitHost=isNewExplicit;
  }else if(isNewExplicit&&seenExplicitHost&&cur.length>=3){
   chunks.push(cur);
   cur=[ln];
   curName=nextName;
   seenExplicitHost=true;
  }else{
   if(nextName&&!curName)curName=nextName;
   if(isNewExplicit)seenExplicitHost=true;
   cur.push(ln);
  }
 }
 if(cur.length)chunks.push(cur);
 return chunks.map(c=>c.join('\n').trim()).filter(Boolean);
}

/** Split pasted multi-device CLI text OR uploaded multi-switch files into per-device chunks cleanly. */
function splitDeviceChunks(raw:string):string[]{
 const text=raw.replace(/\r\n?/g,'\n').trim();
 if(!text)return [];
 if(/^(?:#\s*---\s*DEVICE|===\s*DEVICE)/im.test(text)){
  const sections=text.split(/^(?=(?:#\s*---\s*DEVICE|===\s*DEVICE))/im).map(s=>s.trim()).filter(Boolean);
  return sections.flatMap(s=>splitInnerDevices(s));
 }
 return splitInnerDevices(text);
}

/** Parse VLAN range lists like `10,20,30-35` or `2-500` without truncating at 64. */
function parseVlanListSpec(spec:string):number[]{
 const out:number[]=[];
 for(const part of spec.split(',')){
  const t=part.trim();
  const r=t.match(/^(\d+)\s*-\s*(\d+)$/);
  if(r){
   const a=Math.max(1,Number(r[1])),b=Math.min(4094,Number(r[2]));
   for(let v=a;v<=b;v++)out.push(v);
  }else if(/^\d+$/.test(t)){
   const v=Number(t);
   if(v>=1&&v<=4094)out.push(v);
  }
 }
 return [...new Set(out)];
}

/** Separate a device's OWN header/config/interface/vlan outputs from its CDP/LLDP neighbor output.
 *  Crucial: exits neighbor mode on ANY new prompt (`SW1#show ...`) or table header (`VLAN Name Status`, `Interface IP-Address`)
 *  so `show ip interface brief` & `show vlan brief` run AFTER `show lldp/cdp` are ALWAYS kept in `ownText`! */
function splitOwnVsNeighborText(chunk:string):{ownText:string;neighborText:string}{
 const lines=chunk.split('\n');
 const own:string[]=[];
 const nbr:string[]=[];
 let inNbr=false;
 for(const ln of lines){
  const t=ln.trim();
  // Prompt running a non-neighbor `show` command immediately returns to ownText (handles `SW1#show` AND Juniper `admin@SW1> show`)!
  const promptShow=t.match(/^(?:[A-Za-z0-9._-]+@)?[A-Za-z0-9._-]+[#>]\s*show\s+(.+)$/i);
  if(promptShow){
   inNbr=/^(?:lldp|cdp)\b/i.test(promptShow[1]);
   if(inNbr)nbr.push(ln);else own.push(ln);
   continue;
  }
  if(/^(?:-------------------------+|LLDP Neighbor Information|LOCAL-PORT\s+CHASSIS-ID|Local Interface\s+Parent Interface|Interface\s+\S+\s+detected\s+\d+\s+LLDP|Local Intf\s*:|Local Port(?:\s+id)?\s*:|Chassis id\s*:|Device ID\s*:)/i.test(t)){
   inNbr=true;
  }else if(inNbr&&/^(?:Total entries displayed|VLAN\s+Name\s+Status|Interface\s+IP-Address|Interface\s+Address|Proto\s+Local|Hostname\s*:|Model\s*:|set\s+|hostname\s+\S+|set system host-name\s+\S+|interface\s+(?:Vlan|Loopback|Port-channel|Gigabit|TenGigabit|Ethernet|1\/1\/|ge-|xe-)|vlan\s+[\d,-]+\s*$|router\s+(?:ospf|bgp|vrrp)|(?:no\s+)?ip\s+routing|\d{1,4}\s+[A-Za-z0-9_-]{2,32}\s+(?:active|act\/unsup)\b|(?:Vlan|Loopback|GigabitEthernet|TenGigabitEthernet|FastEthernet|Ethernet|Gi|Te|Fa|Eth|1\/1\/)\S*\s+\d+\.\d+\.\d+\.\d+\s+(?:YES|NO|up|down))/i.test(t)){
   inNbr=false;
  }
  if(inNbr)nbr.push(ln);else own.push(ln);
 }
 return {ownText:own.join('\n'),neighborText:nbr.join('\n')};
}

/** Extract clean replayable config lines from `ownText`, stripping ALL credentials/passwords/keys/communities
 *  and reporting EVERY unsupported top-level config block (ignoring `show version` prose & routine boilerplate). */
function extractConfigLines(ownText:string,vendor:DiscoveredVendor):{lines:string[];dropped:string[];credsStripped:boolean}{
 const rawLines=ownText.split('\n');
 const dropped=new Set<string>();
 let credsStripped=false;
 if(vendor==='juniper'){
  const kept:string[]=[];
  for(const l of rawLines){
   const t=l.trim();
   if(!/^set\s+/i.test(t))continue;
   if(isSecretLine(t)){credsStripped=true;continue;}
   kept.push(t);
  }
  return {lines:kept,dropped:[],credsStripped};
 }

 const BOILERPLATE_RE=/^(?:service\s+(?:timestamps|password-encryption|compress-config|pad|tcp-keepalives)|ip\s+forward-protocol|no\s+ip\s+(?:http|domain[- ]lookup|source-route)|no\s+aaa\s+new-model|no\s+service\s+|boot-(?:start|end)-marker|version\s+\d|end$|exit$|Building configuration|Current configuration|Last configuration|Using \d+ out of|transceiver\s+|hardware\s+|mac address-table|errdisable\s+recovery|line\s+con\s+0|line\s+aux\s+0|clock\s+timezone|system\s+mtu|spanning-tree\s+extend\s+system-id)/i;
 const SHOW_OUTPUT_RE=/^(?:Model\s+Number|Hardware|Product\s+Name|Model\s*[:=]|Hostname\s*[:=]|Total entries|show\s+|VLAN\s+Name|Interface\s+IP-Address|Interface\s+Address|Port\s+Name\s+Status|----+$|====+$|\S+\s+uptime\s+is\b|Cisco\s+|Arista\s+|HPE\s+|Juniper\s+|Junos:|Copyright|ROM:|System image|Processor|Compiled|Installed|Kernel\s+uptime|Switch\s+Ports|------|\*\s+\d+|Physical|Interface\s+Admin|LOCAL-PORT|LLDP\s+Neighbor|CDP\s+Neighbor|Technical\s+Support:|Last\s+reload|Serial\s+number:|System\s+serial|License|Uptime:|Memory:|Flash:|Ethernet\s+interfaces|Virtual\s+Ethernet|Software\s+image)/i;

 const out:string[]=[];
 let inBlock=false;
 let skippingBlock=false;
 let inShowNonConfig=false;
 for(const raw of rawLines){
  const t=raw.trim();
  if(!t||t.startsWith('#'))continue;
  const pShow=t.match(/^(?:[A-Za-z0-9._-]+@)?[A-Za-z0-9._-]+[#>]\s*(?:show\s+(.+)|terminal|no page|enable)\b/i);
  if(pShow){
   inBlock=false;skippingBlock=false;
   inShowNonConfig=Boolean(pShow[1]&&!/^(?:running-config|run\b|startup-config|configuration\b)/i.test(pShow[1]));
   continue;
  }
  if(/^Building configuration|^Current configuration|^hostname\s+\S+/i.test(t))inShowNonConfig=false;
  if(SHOW_OUTPUT_RE.test(t)){
   if(/^(?:Cisco IOS|Arista DCS|HPE ArubaOS|Cisco Nexus)/i.test(t))inShowNonConfig=true;
   continue;
  }
  if(/^\d{1,4}\s+[A-Za-z0-9_-]{2,32}\s+(?:active|act\/unsup)\b/i.test(t))continue;
  if(/^(?:Vlan|Loopback|GigabitEthernet|TenGigabitEthernet|FastEthernet|Ethernet|Gi|Te|Fa|Eth|1\/1\/|ge-|xe-|irb)\S*\s+\d+\.\d+\.\d+\.\d+\s+(?:YES|NO|up|down)/i.test(t))continue;
  if(t==='!'){inBlock=false;skippingBlock=false;inShowNonConfig=false;out.push('!');continue;}

  // Security: strip EVERY credential, password, PSK, OSPF/HSRP/GLBP auth key, SNMP community/user & URL user:pass!
  if(isSecretLine(t)){
   credsStripped=true;
   continue;
  }

  const isIndented=raw.startsWith(' ')||raw.startsWith('\t');
  if(!isIndented){
   if(BOILERPLATE_RE.test(t)){inBlock=false;skippingBlock=true;continue;}
   const isSupportedTop=/^(?:hostname|ip domain|dns domain|ip ssh|crypto key|vlan\s+[\d,-]+|interface\s+|router\s+(?:ospf|bgp|vrrp)|(?:no\s+)?ip routing|ip route\s+|ip default-gateway|ip nat\s+|ip dhcp (?:pool|excluded-address)|ip access-list|access-list|spanning-tree|ntp |logging |line vty|vrrp |no\s+spanning-tree|no\s+ip\s+route)/i.test(t);
   if(isSupportedTop){
    inShowNonConfig=false;
    inBlock=true;skippingBlock=false;
    out.push(raw);
   }else if(!inShowNonConfig&&/^[a-z][a-z0-9-]+(?:\s+\S+)+$/i.test(t)&&!/^(?:%|Error|Invalid|Unrecognized|Note:|Tip:)/i.test(t)&&!/:$/.test(t.split(/\s+/)[0])){
    // Report EVERY unsupported top-level config statement (EIGRP, IS-IS, VRF, IPv6, object-group, monitor session, etc.), skipping show-version `Key: Value` prose!
    inBlock=false;skippingBlock=true;
    const kw=t.split(/\s+/).slice(0,2).join(' ');
    dropped.add(kw);
   }else{
    inBlock=false;skippingBlock=false;
   }
  }else if(inBlock&&!skippingBlock){
   out.push(raw);
  }
 }
 return {lines:out,dropped:[...dropped],credsStripped};
}

/** Parse one device's CLI bundle (`show version`, `show cdp/lldp`, Aruba/Juniper/EOS/NX-OS LLDP, `show vlan`, `show ip int brief`, `show running-config`, Junos `set`). */
function parseCliChunk(chunk:string,idx:number):DiscoveredDevice|null{
 if(!hasNetworkSignal(chunk))return null;
 const {ownText,neighborText}=splitOwnVsNeighborText(chunk);
 // Strip `# --- DEVICE: ... ---` wrapper comment before detecting vendor so a collector `--vendor` hint never overrides real device output!
 const ownBody=ownText.replace(/^#\s*---\s*DEVICE:[^\n]*\n?/im,'');
 const vendor=inferVendorFromText(ownBody)||inferVendorFromText(ownText||chunk);

 // Hostname priority: 1) explicit hostname / set system host-name / Juniper `Hostname:`,
 // 2) `<Name> uptime is ...` (ignoring Nexus "Kernel uptime is ..."),
 // 3) CLI prompt `SW1#` or Juniper `admin@SW1>`, 4) `# --- DEVICE: <ip/name> ---` marker last!
 const uptimeM=ownText.match(/^\s*([A-Za-z][A-Za-z0-9._-]{1,35})\s+uptime\s+is\b/im);
 const validUptime=uptimeM&&!/^(?:kernel|system|switch|router|device|chassis)$/i.test(uptimeM[1])?uptimeM[1]:undefined;
 const hm=ownText.match(/^\s*hostname\s+(\S+)/im)
  ??ownText.match(/^\s*set system host-name\s+(\S+)/im)
  ??ownText.match(/^\s*Hostname\s*:\s*(\S+)/im)
  ??(validUptime?[null,validUptime]:null)
  ??chunk.match(/^(?:[A-Za-z0-9._-]+@)?([A-Za-z][A-Za-z0-9._-]{1,35})[#>]\s*(?:show|terminal|no page|enable)/im)
  ??ownText.match(/^#\s*---\s*DEVICE:\s*([^\s(]+)/im)
  ??chunk.match(/^#\s*---\s*DEVICE:\s*([^\s(]+)/im);
 const name=cleanName(hm?.[1])||`DEVICE-${idx+1}`;

 let model:string|undefined;
 const mm=ownText.match(/(?:Model\s+Number|Hardware|Product\s+Name|Model)\s*[:=]\s*([^\n,]+)/i)
  ??ownText.match(/\b(C9300\S*|C9200\S*|C8300\S*|N9K-\S+|ISR\d+\S*|DCS-\d+\S*|CCS-\d+\S*|EX4400\S*|EX2300\S*|MX204|SRX\d+\S*|CX-?8325\S*|CX-?6100\S*|CX-?6300\S*|FortiGate-?\S*|PA-\d+\S*|UDM-\S+)/i);
 if(mm)model=mm[1].trim();

 const vlans:Record<number,string>={};
 const ifaces=new Map<string,DiscoveredInterface>();
 const getIf=(n:string)=>{
  const k=n.trim();
  let x=ifaces.get(k);
  if(!x){x={name:k};ifaces.set(k,x);}
  return x;
 };
 const routes:{prefix:string;mask:string;nextHop:string}[]=[];
 const ospfNets:{net:string;wildcard:string;area:number}[]=[];
 let ospfRid:string|undefined;
 const neighbors:DiscoveredNeighbor[]=[];

 const srcNbr=neighborText||chunk;

 // 1. Cisco / NX-OS `show cdp neighbors detail`
 const cdpBlocks=srcNbr.split(/-------------------------+/).filter(b=>/Device ID\s*:/i.test(b));
 for(const blk of cdpBlocks){
  const devM=blk.match(/Device ID\s*:\s*(\S+)/i);
  const intM=blk.match(/Interface\s*:\s*([^,\n]+),\s*Port ID \(outgoing port\)\s*:\s*(\S+)/i);
  if(devM&&intM){
   const platM=blk.match(/Platform\s*:\s*([^,\n]+)/i);
   const ipM=blk.match(/IP(?:v4)?\s+address\s*:\s*(\d+\.\d+\.\d+\.\d+)/i);
   const remName=cleanName(devM[1]);
   if(remName){
    neighbors.push({localPort:intM[1].trim(),remoteDevice:remName,remotePort:intM[2].trim(),remotePlatform:platM?.[1].trim(),remoteIp:ipM?.[1],protocol:'cdp'});
   }
  }
 }

 // 2. Arista EOS real-world `Interface Ethernet1 detected 1 LLDP neighbors:` format
 const eosBlocks=srcNbr.split(/(?=^Interface\s+\S+\s+detected\s+\d+\s+LLDP)/im).filter(b=>/^Interface\s+\S+\s+detected/im.test(b));
 for(const blk of eosBlocks){
  const locM=blk.match(/^Interface\s+(\S+)\s+detected/im);
  const remM=blk.match(/(?:^|\n)\s*-?\s*Port ID\s*:\s*"?([^\s"\n]+)"?/i);
  const sysM=blk.match(/System Name\s*:\s*"?([^\s"\n]+)"?/i);
  if(locM&&remM&&sysM){
   const descM=blk.match(/System Description\s*:\s*\n?\s*"?([^\n"]+)"?/i);
   const ipM=blk.match(/Management Address\s*:\s*(\d+\.\d+\.\d+\.\d+)/i);
   const remName=cleanName(sysM[1]);
   if(remName){
    neighbors.push({localPort:locM[1],remoteDevice:remName,remotePort:remM[1],remotePlatform:descM?.[1].trim(),remoteIp:ipM?.[1],protocol:'lldp'});
   }
  }
 }

 // 3. Cisco / Arista / NX-OS / Aruba `show lldp neighbors detail` & `show lldp neighbor-info detail`
 //    IMPORTANT: split on dashed dividers; else on `^Chassis id:` (NX-OS format where Chassis id opens the block before Port id & Local Port id!);
 //    else on `^Local Intf:`/`^Local Port:`/`^Port :` (Aruba/Cisco format). Match remote `Port id:` at line start so `Local Port id:` is NEVER misread!
 const lldpBlocks=/-------------------------+/.test(srcNbr)
  ?srcNbr.split(/-------------------------+/)
  :/^Chassis id\s*:/im.test(srcNbr)&&/^Local Port id\s*:/im.test(srcNbr)
  ?srcNbr.split(/(?=^Chassis id\s*:)/im)
  :srcNbr.split(/(?=^(?:Local Intf|Local Port|Port)\s*[:=])/im);
 for(const blk of lldpBlocks){
  if(/Device ID\s*:/i.test(blk)||/^Interface\s+\S+\s+detected/im.test(blk))continue;
  const sysM=blk.match(/(?:Neighbor\s+)?System[- ]Name\s*[:=]\s*"?([^\s"\n]+)"?/i);
  const locM=blk.match(/^(?:Local Intf|Local Port(?:\s+id)?|Port)\s*[:=]\s*"?([^\s,"\n]+)"?/im);
  const remM=blk.match(/^(?:\s*-?\s*)(?:Neighbor\s+|Remote\s+)?Port[- ]?id\s*[:=]\s*"?([^\s,"\n]+)"?/im);
  if(sysM&&locM&&remM){
   const descM=blk.match(/(?:Neighbor\s+)?System[- ]Description\s*[:=]\s*\n?\s*"?([^\n"]+)"?/i);
   const ipM=blk.match(/(?:Management Address(?:es)?|IP)\s*[:=]?\s*(\d+\.\d+\.\d+\.\d+)/i);
   const remName=cleanName(sysM[1]);
   if(remName){
    neighbors.push({localPort:locM[1].trim().replace(/,$/,''),remoteDevice:remName,remotePort:remM[1].trim().replace(/,$/,''),remotePlatform:descM?.[1].trim(),remoteIp:ipM?.[1],protocol:'lldp'});
   }
  }
 }

 // 4. Tabular LLDP: Juniper (`ge-0/0/0  -  02:ad:...  ge-0/0/0  ACC-SW1`) AND Aruba (`1/1/1  02:0d:...  Te0/0/5  R1`)
 for(const ln of srcNbr.split('\n')){
  const jm=ln.match(/^\s*((?:ge|xe|et)-\d+\/\d+\/\d+)\s+\S+\s+[0-9a-f:.-]{11,17}\s+(\S+)\s+(\S+)\s*$/i);
  if(jm){
   const remName=cleanName(jm[3]);
   if(remName)neighbors.push({localPort:jm[1],remoteDevice:remName,remotePort:jm[2],protocol:'lldp'});
   continue;
  }
  const am=ln.match(/^\s*(\d+\/\d+\/\d+)\s+[0-9a-f:.-]{11,17}\s+(\S+)\s+(\S+)\s*$/i);
  if(am){
   const remName=cleanName(am[3]);
   if(remName)neighbors.push({localPort:am[1],remoteDevice:remName,remotePort:am[2],protocol:'lldp'});
  }
 }

 // 5. Parse own VLANs, interfaces, routes, routing flag & OSPF summary from `ownText`
 let curIf:DiscoveredInterface|null=null;
 let curVlan:number|null=null;
 let inOspf=false;
 let explicitNoRouting=false;
 let explicitRouting=false;
 for(const rawLine of ownText.split('\n')){
  const t=rawLine.trim();
  if(!t||t.startsWith('!')||t.startsWith('#')){
   if(t==='!'){curIf=null;curVlan=null;inOspf=false;}
   continue;
  }
  if(/^no ip routing$/i.test(t)){explicitNoRouting=true;explicitRouting=false;continue;}
  if(/^ip routing$/i.test(t)){explicitRouting=true;explicitNoRouting=false;continue;}

  const vb=t.match(/^(\d{1,4})\s+([A-Za-z0-9_-]{2,32})\s+(?:active|act\/unsup)\b/i);
  if(vb){
   const vid=Number(vb[1]);
   if(vid>=1&&vid<=4094&&vid!==1002&&vid!==1003&&vid!==1004&&vid!==1005)vlans[vid]=vb[2];
   continue;
  }
  const ib=t.match(/^((?:Vlan|Loopback|GigabitEthernet|TenGigabitEthernet|FastEthernet|Ethernet|Gi|Te|Fa|Eth|1\/1\/)\S*)\s+(\d+\.\d+\.\d+\.\d+)\s+(?:YES|NO|up|down)/i);
  if(ib){
   const x=getIf(ib[1]);
   if(!x.ip){x.ip=ib[2];x.mask=M24;}
   continue;
  }
  if(t.startsWith('set ')){
   let m;
   if((m=t.match(/^set vlans (\S+) vlan-id (\d+)/i))){vlans[Number(m[2])]=m[1];continue;}
   if((m=t.match(/^set interfaces irb unit (\d+) family inet address (\d+\.\d+\.\d+\.\d+)\/(\d+)/i))){
    const x=getIf(`Vlan${m[1]}`);x.ip=m[2];x.mask=cidrToMask(Number(m[3]));continue;
   }
   if((m=t.match(/^set interfaces (\S+) unit 0 family inet address (\d+\.\d+\.\d+\.\d+)\/(\d+)/i))){
    const x=getIf(m[1]);x.ip=m[2];x.mask=cidrToMask(Number(m[3]));x.mode='routed';continue;
   }
   if((m=t.match(/^set routing-options static route (\d+\.\d+\.\d+\.\d+)\/(\d+) next-hop (\d+\.\d+\.\d+\.\d+)/i))){
    routes.push({prefix:m[1],mask:cidrToMask(Number(m[2])),nextHop:m[3]});continue;
   }
   if((m=t.match(/^set routing-options router-id (\d+\.\d+\.\d+\.\d+)/i))){ospfRid=m[1];continue;}
   continue;
  }

  let m;
  if((m=t.match(/^vlan\s+([\d,-]+)$/i))){
   const list=parseVlanListSpec(m[1]);
   for(const v of list)vlans[v]??=`VLAN${v}`;
   curVlan=list.length===1?list[0]:null;
   curIf=null;inOspf=false;
   continue;
  }
  if(curVlan&&(m=t.match(/^name\s+(\S+)/i))){vlans[curVlan]=m[1];continue;}
  if((m=t.match(/^interface\s+(.+)$/i))){
   curIf=getIf(m[1].trim().replace(/^vlan\s+(\d+)$/i,'Vlan$1'));
   curVlan=null;inOspf=false;
   continue;
  }
  if((m=t.match(/^router ospf\b/i))){inOspf=true;curIf=null;curVlan=null;continue;}
  if((m=t.match(/^ip route\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)/i))){
   routes.push({prefix:m[1],mask:m[2],nextHop:m[3]});continue;
  }
  if((m=t.match(/^ip route\s+(\d+\.\d+\.\d+\.\d+)\/(\d+)\s+(\d+\.\d+\.\d+\.\d+)/i))){
   routes.push({prefix:m[1],mask:cidrToMask(Number(m[2])),nextHop:m[3]});continue;
  }

  if(inOspf){
   if((m=t.match(/^router-id\s+(\d+\.\d+\.\d+\.\d+)/i)))ospfRid=m[1];
   else if((m=t.match(/^network\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)\s+area\s+(\d+)/i))){
    ospfNets.push({net:m[1],wildcard:m[2],area:Number(m[3])});
   }
   continue;
  }
  if(curIf){
   if((m=t.match(/^ip address\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)/i))){
    curIf.ip=m[1];curIf.mask=m[2];if(!/^vlan/i.test(curIf.name))curIf.mode='routed';
   }else if((m=t.match(/^ip address\s+(\d+\.\d+\.\d+\.\d+)\/(\d+)/i))){
    curIf.ip=m[1];curIf.mask=cidrToMask(Number(m[2]));if(!/^vlan/i.test(curIf.name))curIf.mode='routed';
   }else if(/^switchport mode trunk$/i.test(t)||/^vlan trunk\b/i.test(t)){
    curIf.mode='trunk';
    const al=t.match(/vlan trunk allowed\s+([\d,-]+)/i);
    if(al)curIf.allowedVlans=parseVlanListSpec(al[1]);
    const nv=t.match(/vlan trunk native\s+(\d+)/i);
    if(nv)curIf.nativeVlan=Number(nv[1]);
   }else if((m=t.match(/^(?:switchport access vlan|vlan access)\s+(\d+)/i))){
    curIf.mode='access';curIf.vlan=Number(m[1]);
   }else if((m=t.match(/^switchport trunk allowed vlan\s+(add\s+)?([\d,-]+)/i))){
    curIf.mode='trunk';
    const added=parseVlanListSpec(m[2]);
    curIf.allowedVlans=m[1]?[...new Set([...(curIf.allowedVlans??[]),...added])]:added;
   }else if((m=t.match(/^switchport trunk native vlan\s+(\d+)/i))){
    curIf.nativeVlan=Number(m[1]);
   }else if((m=t.match(/^description\s+(.+)$/i))){
    curIf.description=m[1].trim();
   }else if((m=t.match(/^transceiver\s+(\S+)/i))){
    curIf.transceiver=m[1].trim().toLowerCase();
   }
  }
 }

 const ifaceArr=[...ifaces.values()];
 const sviCount=ifaceArr.filter(x=>/^vlan\d+$/i.test(x.name)&&x.ip).length;
 const mgmtIp=ifaceArr.find(x=>/vlan99|mgmt|loopback0/i.test(x.name)&&x.ip)?.ip??ifaceArr.find(x=>x.ip)?.ip;
 const role=inferRole(name,model,ownText,sviCount);
 const extracted=extractConfigLines(ownText,vendor);

 return {
  name,vendor,model,role,mgmtIp,vlans,interfaces:ifaceArr,routes,
  ospf:ospfRid||ospfNets.length?{routerId:ospfRid,networks:ospfNets}:undefined,
  neighbors,rawConfigLines:extracted.lines,
  explicitNoRouting,explicitRouting,
  droppedBlocks:extracted.dropped,
  credsStripped:extracted.credsStripped,
 };
}

function tierOf(role:DiscoveredRole):number{
 if(role==='firewall'||role==='router')return 0;
 if(role==='core-switch')return 1;
 if(role==='switch')return 2;
 return 3;
}

/** Find an exact `cliName` or internal slot match on `dev` without consuming it yet (used for 2-pass exact-first port placement!). */
function findExactBoardPort(dev:Device,used:Set<string>,hint:string):string|undefined{
 const all=ports(dev).filter(p=>!/^(Console|Mgmt|OOB|USB|Aux|iDRAC|iLO|BMC)/i.test(p)&&!used.has(p));
 const nk=normPortKey(hint);
 const nameOf=(p:string)=>{try{return cliName(dev,p);}catch{return p;}};
 return all.find(p=>normPortKey(nameOf(p))===nk||normPortKey(p)===nk);
}

/** Fallback port picker used ONLY in Pass 2 after every exact-matching link has already claimed its true port! */
function pickFallbackBoardPort(dev:Device,used:Set<string>,hint:string,wantFiber:boolean):string|undefined{
 const all=ports(dev).filter(p=>!/^(Console|Mgmt|OOB|USB|Aux|iDRAC|iLO|BMC)/i.test(p)&&!used.has(p));
 if(!all.length)return undefined;
 const nameOf=(p:string)=>{try{return cliName(dev,p);}catch{return p;}};
 const num=hint.match(/(\d+)$/)?.[1];
 if(num){
  const byNum=all.find(p=>{
   const cn=nameOf(p);
   return (cn.endsWith(`/${num}`)||cn.endsWith(num))&&(!wantFiber||/^(Te|Xe|Et|SFP|Fo|Hu|1\/1\/49|Ethernet49)/i.test(cn)||/^Fo/i.test(p));
  });
  if(byNum)return byNum;
 }
 if(wantFiber){
  const fib=all.find(p=>/^Fo|^SFP|^QSFP/i.test(p)||/^(Te|Xe|SFP|QSFP|Fo|Hu|Ethernet49|1\/1\/49)/i.test(nameOf(p)));
  if(fib)return fib;
 }
 return all[0];
}

function cablePrefsForPorts(a:Device,pa:string,b:Device,pb:string,hintA?:string,hintB?:string):CableType[]{
 const isSmf=(h?:string)=>Boolean(h&&/(?:^|-)(?:lr|er|zr|lx|smf|os2|fr|dr)/i.test(h));
 if(isSmf(hintA)||isSmf(hintB))return ['os2-lc-lc','om4-lc-lc','sfp28-dac','cat6-ethernet'];
 const isFib=(d:Device,p:string)=>{
  const cn=(()=>{try{return cliName(d,p);}catch{return p;}})();
  return /^Fo|^SFP|^QSFP/i.test(p)||/^(Te|Xe|SFP|QSFP|Fo|Hu|1\/1\/49|1\/1\/5|Ethernet49)/i.test(cn)||d.reference==='cx-8325-jl625a'||d.modelKey==='arista-7280sr3-48yc8'||d.modelKey==='mx204';
 };
 return isFib(a,pa)&&isFib(b,pb)?['om4-lc-lc','os2-lc-lc','sfp28-dac','cat6-ethernet']:['cat6-ethernet','om4-lc-lc','os2-lc-lc','sfp28-dac'];
}

/** Replay a device's real vendor CLI config lines through `runLiveCli` (ignoring benign PortFast/SYS notices; naming skipped lines clearly). */
function replayDeviceCli(board:Board,devId:string,lines:string[]):{board:Board;skippedLines:string[]}{
 const dev=board.devices.find(d=>d.id===devId);
 if(!dev||!lines.length||dev.kind==='workstation'||dev.kind==='server'||dev.kind==='ap')return {board,skippedLines:[]};
 const fl=flavorOf(dev);
 const rt=createNetRuntime();
 let b=board,sess=consoleStartCli(dev);
 const skippedLines:string[]=[];
 const run=(cmd:string)=>{
  const r=runLiveCli(b,devId,sess,cmd,rt);
  b=r.board;sess=r.session;
  const out=r.output.trim();
  const benign=/^(?:%SYS-5-CONFIG_I|%Warning:\s*portfast|%SSH-5-ENABLED|The name for the keys|% The key modulus|% Generating|%?\s*(?:OSPF:\s*)?Reload or use "clear ip ospf process")/i.test(out);
  if(!benign&&/(invalid|incomplete|unknown|syntax error|refused|not recognized|error:|% )/i.test(out)){
   // Never leak a secret line into preview warnings even as a fallback!
   if(!isSecretLine(cmd))skippedLines.push(cmd.trim());
  }
 };
 if(fl==='junos'){
  run('configure');
  for(const raw of lines){
   const t=raw.trim();
   if(!t||t.startsWith('#')||/^set system host-name\b/i.test(t))continue;
   run(t);
  }
  run('commit');
 }else{
  run('enable');
  run('configure terminal');
  const backToConfig=()=>{let n=0;while(sess.mode!=='config'&&sess.mode!=='exec'&&sess.mode!=='user'&&++n<=4)run('exit');};
  for(const raw of lines){
   const t=raw.trim();
   if(!t||t.startsWith('!')){
    if(t==='!')backToConfig();
    continue;
   }
   if(/^hostname\b/i.test(t))continue;
   if(/^(interface |vlan |router |ip access-list |access-list |spanning-tree|ip nat |ip dhcp |ip route |(?:no )?ip routing|ip default-gateway|ntp |logging |line vty)/i.test(t)&&!raw.startsWith(' ')&&!raw.startsWith('\t')){
    backToConfig();
   }
   run(t);
  }
  run('end');
 }
 return {board:b,skippedLines};
}

/** the range a scan covered */
export type ScanInfo={range:string;gateway?:string;prefix:number;triedSnmp?:boolean;by?:string};
const STAND_IN_PORTS=44;

/** A range scan knows who is there, not the cables. Every device without a known link hangs off a stand-in switch that says so,
 *  and the router stands above it. Real links (LLDP / CDP from devices that could be read) stay as they are. */
function addStandIns(devs:Map<string,DiscoveredDevice>,links:readonly {a:string;b:string}[]):DiscoveredNeighbor[][]{
 const linked=new Set(links.flatMap(l=>[l.a,l.b])),all=[...devs.values()],loose=all.filter(d=>!linked.has(d.name)).sort((a,b)=>Number(Boolean(b.seen?.gateway))-Number(Boolean(a.seen?.gateway)));
 if(!loose.length||all.length<2)return [];
 // one member of each already connected group joins too, so the map is one network
 const up=new Map<string,string>(),root=(x:string):string=>{const p=up.get(x);return p===undefined||p===x?x:root(p);};
 for(const l of links){for(const x of [l.a,l.b])if(!up.has(x))up.set(x,x);up.set(root(l.a),root(l.b));}
 const join=[...loose,...[...new Set([...linked].map(root))].map(r=>all.find(d=>root(d.name)===r&&(d.role==='core-switch'||d.role==='switch'||d.role==='router'))??devs.get(r)!)];
 const out:DiscoveredNeighbor[][]=[];
 for(let i=0;i<join.length;i+=STAND_IN_PORTS){const n=i/STAND_IN_PORTS,name=STAND_IN+(n?`-${n+1}`:'');
  const nbs:DiscoveredNeighbor[]=join.slice(i,i+STAND_IN_PORTS).map((d,k)=>({localPort:`Gi1/0/${k+1}`,remoteDevice:d.name,remotePort:d.draw?.kind==='router'?'LAN':'NIC1',protocol:'assumed'}));
  if(n)nbs.push({localPort:'Gi1/0/48',remoteDevice:n>1?`${STAND_IN}-${n}`:STAND_IN,remotePort:'Gi1/0/47',protocol:'assumed'}); // one after the other, so the map stays one network
  devs.set(name,{name,vendor:'cisco',role:'core-switch',vlans:{},interfaces:[],routes:[],neighbors:nbs,standIn:true,what:'Stand-in',why:'a scan cannot see cables or Wi-Fi',explicitNoRouting:true,draw:{kind:'switch',modelKey:'c9300-48p',label:'a stand-in for the wiring'}});out.push(nbs);}
 return out;
}

/** Convert parsed devices into a clean, deduplicated, tiered, simulatable Network Atlas `Board` tagged for Live Ops mode. */
export function buildDiscoveredBoard(inputDevices:DiscoveredDevice[],opts?:{siteName?:string;source?:string;collectedAt?:string;scan?:ScanInfo}):DiscoveryResult{
 if(!inputDevices.length){
  return fail('No recognized network devices found. Paste show cdp/lldp neighbors detail, show running-config, or an Atlas Collector JSON snapshot.');
 }

 const devMap=new Map<string,DiscoveredDevice>();
 for(const d of inputDevices){
  const key=cleanName(d.name);
  if(!key)continue;
  const existing=devMap.get(key);
  if(!existing){
   devMap.set(key,{
    ...d,name:key,vlans:{...d.vlans},interfaces:[...d.interfaces],routes:[...d.routes],neighbors:[...d.neighbors],
    rawConfigLines:d.rawConfigLines?[...d.rawConfigLines]:undefined,
    droppedBlocks:d.droppedBlocks?[...d.droppedBlocks]:undefined,
   });
  }else{
   Object.assign(existing.vlans,d.vlans);
   existing.interfaces.push(...d.interfaces);
   existing.routes.push(...d.routes);
   existing.neighbors.push(...d.neighbors);
   if(d.rawConfigLines?.length)existing.rawConfigLines=[...(existing.rawConfigLines??[]),...d.rawConfigLines];
   if(d.droppedBlocks?.length)existing.droppedBlocks=[...new Set([...(existing.droppedBlocks??[]),...d.droppedBlocks])];
   if(d.credsStripped)existing.credsStripped=true;
   if(d.explicitNoRouting){existing.explicitNoRouting=true;existing.explicitRouting=false;}
   if(d.explicitRouting){existing.explicitRouting=true;existing.explicitNoRouting=false;}
   if(!existing.model&&d.model)existing.model=d.model;
   if(!existing.mgmtIp&&d.mgmtIp)existing.mgmtIp=d.mgmtIp;
   if(existing.inferred&&!d.inferred)existing.inferred=false;
  }
 }
 if(!devMap.size)return fail('No valid device names found in the capture.');

 // Materialize neighbor-only devices (inferred)
 for(const d of [...devMap.values()]){
  for(const nb of d.neighbors){
   const rName=cleanName(nb.remoteDevice);
   if(!rName||rName===d.name)continue;
   if(!devMap.has(rName)){
    const v=inferVendorFromText(`${nb.remotePlatform??''} ${rName}`);
    const role=inferRole(rName,nb.remotePlatform,'',0);
    devMap.set(rName,{
     name:rName,vendor:v,model:nb.remotePlatform,role,mgmtIp:nb.remoteIp,
     vlans:{},interfaces:nb.remoteIp?[{name:'Mgmt0',ip:nb.remoteIp,mask:M24}]:[],
     routes:[],neighbors:[],inferred:true,...(opts?.scan?{what:'Not contacted',why:`named by ${d.name}`}:{}),
    });
   }
  }
 }

 // Deduplicate bidirectional neighbor links
 const linkSet=new Set<string>();
 const links:{a:string;pa:string;b:string;pb:string;protocol:DiscoveredNeighbor['protocol']}[]=[];
 const readLinks=()=>{
 for(const d of devMap.values()){
  for(const nb of d.neighbors){
   const bName=cleanName(nb.remoteDevice);
   if(!bName||bName===d.name||!devMap.has(bName))continue;
   const sideA=`${d.name}|${normPortKey(nb.localPort)}`;
   const sideB=`${bName}|${normPortKey(nb.remotePort)}`;
   const pairKey=sideA<sideB?`${sideA}--${sideB}`:`${sideB}--${sideA}`;
   if(linkSet.has(pairKey))continue;
   linkSet.add(pairKey);
   links.push({a:d.name,pa:nb.localPort,b:bName,pb:nb.remotePort,protocol:nb.protocol});
  }
 }
 };

 readLinks();
 if(opts?.scan&&addStandIns(devMap,links).length)readLinks();

 // Tiered auto-layout
 const allDevs=[...devMap.values()];
 const tiers:DiscoveredDevice[][]=[[],[],[],[]];
 for(const d of allDevs)tiers[tierOf(d.role)].push(d);
 const tierY=[100,310,520,730];
 const pos=new Map<string,{x:number;y:number}>();
 tiers.forEach((row,ti)=>{
  row.sort((a,b)=>a.name.localeCompare(b.name));
  const spacing=360;
  const totalW=(row.length-1)*spacing;
  const startX=Math.max(160,Math.round(680-totalW/2));
  row.forEach((d,i)=>pos.set(d.name,{x:startX+i*spacing,y:tierY[ti]}));
 });

 // a range scan: the router on top, the stand-in under it, everything else in rows below
 if(opts?.scan){
  const top=allDevs.filter(d=>!d.standIn&&tierOf(d.role)===0),mid=allDevs.filter(d=>d.standIn||tierOf(d.role)===1||d.role==='switch'&&!d.standIn),low=allDevs.filter(d=>!top.includes(d)&&!mid.includes(d)).sort((a,b)=>ipOrder(a.mgmtIp)-ipOrder(b.mgmtIp));
  const wide=low.some(d=>!['workstation','ap'].includes(matchHardwareModel(d).kind))?600:300,cols=Math.max(3,Math.ceil(Math.sqrt(low.length*720/wide))),per=(n:number)=>Math.max(5,Math.ceil(Math.sqrt(n*0.85))); // rows wrap: fifty switches in one row run off the board
  const mid0=Math.max(1200,Math.round(Math.max(cols*wide,Math.min(top.length,per(top.length))*560,Math.min(mid.length,per(mid.length))*760)/2));
  const rows=(list:DiscoveredDevice[],y:number,w:number,n:number,tall:number)=>{for(let i=0;i<list.length;i+=n){const r=list.slice(i,i+n);r.forEach((d,k)=>pos.set(d.name,{x:Math.round(mid0+(k-(r.length-1)/2)*w),y:y+(i/n)*tall}));}return y+Math.max(1,Math.ceil(list.length/n))*tall;};
  rows(low,rows(mid,rows(top,100,560,per(top.length),240),760,per(mid.length),260),wide,cols,230);
 }
 const scanMask=opts?.scan?cidrToMask(opts.scan.prefix):M24;

 const k=new Kit();
 const idByName=new Map<string,string>();
 const usedPorts=new Map<string,Set<string>>();
 const warnings:string[]=[];
 const allVlans=new Set<number>();
 const subnets=new Set<string>();
 let anyCredsStripped=false;

 for(const d of allDevs){
  if(d.credsStripped)anyCredsStripped=true;
  if(d.droppedBlocks?.length)warnings.push(`${d.name}: skipped unsupported config block(s): ${d.droppedBlocks.join(', ')}.`);
  let hw=matchHardwareModel(d);
  if(hw.modelKey&&!isApplianceModel(hw.kind,hw.modelKey))hw={kind:'switch',modelKey:'c9300-48p',label:'Generic L2/L3 Switch (Catalyst 9300)',matched:false}; // one odd drawing must not keep the whole file from opening
  if(!hw.matched)warnings.push(`${d.name}: unrecognized model "${d.model??'unknown'}" — mapped to ${hw.label}.`);
  const xy=pos.get(d.name)??{x:240,y:240};
  const id=k.add(hw.kind,d.name,xy.x,xy.y,{
   ...(hw.modelKey?{modelKey:hw.modelKey}:{}),
   ...(hw.reference?{reference:hw.reference}:{}),
  });
  idByName.set(d.name,id);
  usedPorts.set(d.name,new Set());

  const dev=k.d(id);
  if(opts?.scan){dev.x=xy.x;dev.y=xy.y;} // a long list of devices needs more room than a planned design
  const net:NetConfig=k.net(id);
  if(dev.kind==='workstation'||dev.kind==='server'||dev.kind==='ap'){
   const firstIp=d.mgmtIp??d.interfaces.find(x=>x.ip)?.ip;
   if(firstIp){
    const gw=opts?.scan?.gateway||firstIp.split('.').slice(0,3).join('.')+'.1';
    net.host={mode:'static',ip:firstIp,mask:scanMask,gateway:gw};
    subnets.add(opts?.scan?.range??firstIp.split('.').slice(0,3).join('.')+'.0/24');
   }
  }else{
   for(const [vidStr,vname] of Object.entries(d.vlans)){
    const vid=Number(vidStr);
    if(vid>=1&&vid<=4094){allVlans.add(vid);(net.vlans??={})[String(vid)]=vname;}
   }
   let sviCount=0;
   for(const inf of d.interfaces){
    const sviM=inf.name.match(/^vlan\s*(\d+)$/i);
    if(sviM&&inf.ip){
     const vid=Number(sviM[1]);
     sviCount++;
     allVlans.add(vid);
     (net.vlans??={})[String(vid)]??=`VLAN${vid}`;
     (net.svis??={})[String(vid)]={ip:inf.ip,mask:inf.mask??M24};
     subnets.add(inf.ip.split('.').slice(0,3).join('.')+'.0/24');
    }else if(inf.ip&&!/^IP-/i.test(inf.name)){
     subnets.add(inf.ip.split('.').slice(0,3).join('.')+'.0/24');
    }
   }
   // Honor real config routing state! NEVER force `ipRouting=true` when `no ip routing` or a config without `ip routing` was captured!
   const hasCfg=Boolean(d.rawConfigLines&&d.rawConfigLines.length>0);
   if(d.explicitNoRouting){
    net.ipRouting=false;
   }else if(d.explicitRouting){
    net.ipRouting=true;
   }else if(!hasCfg&&(sviCount>=2||d.role==='core-switch')){
    net.ipRouting=true;
   }
   if(d.routes.length)net.routes=d.routes.map(r=>({...r}));
   if(d.ospf&&(d.ospf.routerId||d.ospf.networks.length)){
    net.ospf={pid:1,routerId:d.ospf.routerId,networks:d.ospf.networks.map(w=>({...w}))};
   }
  }
 }
 if(opts?.scan){
  const read=allDevs.filter(d=>d.seen&&!d.what).length,answered=allDevs.filter(d=>d.seen&&(!d.what||d.seen.how.includes('snmp'))).length,named=allDevs.filter(d=>d.inferred).length,quiet=allDevs.filter(d=>d.seen&&d.seen.how.length===1&&d.seen.how[0]==='arp').length;
  warnings.unshift(`A scan sees who is there, not the cables or the Wi-Fi: the links through “${STAND_IN}” are drawn so you can work with the map, they were not seen.`);
  if(opts.scan.triedSnmp)warnings.push(!answered?'No device answered SNMP with that community, so all of them were only seen.':`${answered} device(s) answered SNMP. ${read?`${read} of them are network gear: their model, addresses and neighbors were read.`:'None of them is network gear, so they were only seen.'}`);
  if(named)warnings.push(`${named} device(s) were only named by another device and not contacted.`);
  if(quiet)warnings.push(`${quiet} device(s) were there but did not answer a ping. Phones do that while they sleep.`);
 }
 if(anyCredsStripped)warnings.unshift('Credentials/passwords were stripped on import and are not stored in the board.');

 // TWO-PASS LINK PLACEMENT:
 // Pass 1 places ALL exact-matching links first so a guessed port can NEVER steal another link's real port!
 const appliedLinks:{a:string;pa:string;b:string;pb:string;protocol:DiscoveredNeighbor['protocol']}[]=[];
 const deferred:typeof links=[];

 const wireOne=(lk:typeof links[number],allowFallback:boolean)=>{
  const idA=idByName.get(lk.a),idB=idByName.get(lk.b);
  if(!idA||!idB)return;
  const devA=k.d(idA),devB=k.d(idB);
  const exA=findExactBoardPort(devA,usedPorts.get(lk.a)!,lk.pa);
  const exB=findExactBoardPort(devB,usedPorts.get(lk.b)!,lk.pb);
  if(!allowFallback&&(!exA||!exB)){deferred.push(lk);return;}
  const wantFiber=(devA.kind==='switch'&&devB.kind==='switch')||(devA.kind==='router'&&devB.kind==='switch');
  const pA=exA??pickFallbackBoardPort(devA,usedPorts.get(lk.a)!,lk.pa,wantFiber);
  const pB=exB??pickFallbackBoardPort(devB,usedPorts.get(lk.b)!,lk.pb,wantFiber);
  if(!pA||!pB){warnings.push(`Link ${lk.a} ↔ ${lk.b}: ran out of free data ports.`);return;}
  const hintA=devMap.get(lk.a)?.interfaces.find(x=>normPortKey(x.name)===normPortKey(lk.pa))?.transceiver;
  const hintB=devMap.get(lk.b)?.interfaces.find(x=>normPortKey(x.name)===normPortKey(lk.pb))?.transceiver;
  const prefs=cablePrefsForPorts(devA,pA,devB,pB,hintA,hintB);
  let wired:{pa:string;pz:string};
  let fellBack=lk.protocol!=='assumed'&&(!exA||!exB);
  try{
   wired=k.link(idA,idB,prefs,{pa:pA,pz:pB});
  }catch{
   if(!allowFallback){deferred.push(lk);return;}
   fellBack=lk.protocol!=='assumed';
   try{wired=k.link(idA,idB,['om4-lc-lc','os2-lc-lc','cat6-ethernet','sfp28-dac']);}
   catch{warnings.push(`Link ${lk.a} ↔ ${lk.b}: no compatible free ports found.`);return;}
  }
  const realA=wired.pa,realB=wired.pz;
  usedPorts.get(lk.a)!.add(realA);
  usedPorts.get(lk.b)!.add(realB);
  if(fellBack&&devA.kind!=='workstation'&&devA.kind!=='server'&&devA.kind!=='ap'&&devB.kind!=='workstation'&&devB.kind!=='server'&&devB.kind!=='ap'){
   const cnA=(()=>{try{return cliName(devA,realA);}catch{return realA;}})();
   const cnB=(()=>{try{return cliName(devB,realB);}catch{return realB;}})();
   if(normPortKey(cnA)!==normPortKey(lk.pa)||normPortKey(cnB)!==normPortKey(lk.pb)){
    warnings.push(`Port remap: ${lk.a} ${lk.pa}→${cnA} ↔ ${lk.b} ${lk.pb}→${cnB}`);
   }
  }
  appliedLinks.push({a:lk.a,pa:realA,b:lk.b,pb:realB,protocol:lk.protocol});

  const applyPortCfg=(src:DiscoveredDevice,boardDev:Device,origHint:string,mappedPort:string,peerDev:Device)=>{
   const inf=src.interfaces.find(x=>normPortKey(x.name)===normPortKey(origHint));
   if(inf?.ip&&inf.mode==='routed'){
    Object.assign(k.iface(boardDev.id,mappedPort),{ip:inf.ip,mask:inf.mask??M24,routed:true,description:inf.description??`to ${peerDev.name}`});
   }else if(boardDev.kind==='switch'){
    if(inf?.mode==='trunk'||(peerDev.kind==='switch'&&!inf?.mode)){
     const allowed=inf?.allowedVlans?.length?inf.allowedVlans:(allVlans.size?[...allVlans]:[1,10,20]);
     (boardDev.portProfiles??={})[mappedPort]={mode:'trunk',vlan:inf?.nativeVlan??1,allowed} as PortProfile;
    }else if(inf?.mode==='access'&&inf.vlan){
     (boardDev.portProfiles??={})[mappedPort]={mode:'access',vlan:inf.vlan,allowed:[inf.vlan]} as PortProfile;
    }
   }
  };
  applyPortCfg(devMap.get(lk.a)!,k.d(idA),lk.pa,realA,k.d(idB));
  applyPortCfg(devMap.get(lk.b)!,k.d(idB),lk.pb,realB,k.d(idA));
 };

 for(const lk of links)wireOne(lk,false);
 for(const lk of deferred)wireOne(lk,true);

 // Replay each device's real CLI config lines through `runLiveCli`
 let workingBoard=k.b;
 for(const d of allDevs){
  if(!d.rawConfigLines?.length)continue;
  const devId=idByName.get(d.name);
  if(!devId)continue;
  const rep=replayDeviceCli(workingBoard,devId,d.rawConfigLines);
  workingBoard=rep.board;
  if(rep.skippedLines.length>0){
   const preview=rep.skippedLines.slice(0,3).join('; ');
   warnings.push(`${d.name}: skipped ${rep.skippedLines.length} CLI line(s) (${preview}${rep.skippedLines.length>3?'…':''}).`);
  }
  // Enforce explicit `no ip routing` even after replay
  if(d.explicitNoRouting){
   const fd=workingBoard.devices.find(x=>x.id===devId);
   if(fd?.net)fd.net.ipRouting=false;
  }
 }
 for(const dv of workingBoard.devices){
  for(const vidStr of Object.keys(dv.net?.vlans??{})){const v=Number(vidStr);if(v>=1&&v<=4094)allVlans.add(v);}
  for(const s of Object.values(dv.net?.svis??{})){if(s.ip)subnets.add(s.ip.split('.').slice(0,3).join('.')+'.0/24');}
 }

 let rawBoard=seatCabledOptics(markSaved(workingBoard));
 // Auto-heal fiber mode mismatch (e.g. LR single-mode optics discovered after CLI replay on an OM4 link -> swap to OS2!),
 // and explicitly warn if any discovered link is STILL down!
 const downAfterSeat=rawBoard.cables.filter(c=>!carrier(rawBoard,c));
 if(downAfterSeat.length){
  let swapped=false;
  const nextCables=rawBoard.cables.map(c=>{
   if(carrier(rawBoard,c))return c;
   if(c.type==='om4-lc-lc'){swapped=true;return {...c,type:'os2-lc-lc' as CableType};}
   if(c.type==='os2-lc-lc'){swapped=true;return {...c,type:'om4-lc-lc' as CableType};}
   return c;
  });
  if(swapped){
   const healed=seatCabledOptics({...rawBoard,cables:nextCables});
   rawBoard={...rawBoard,devices:healed.devices,cables:rawBoard.cables.map((orig,i)=>carrier(healed,healed.cables[i])?healed.cables[i]:orig)};
   rawBoard=seatCabledOptics(rawBoard);
  }
  for(const c of rawBoard.cables){
   if(!carrier(rawBoard,c)){
    const da=rawBoard.devices.find(x=>x.id===c.a.device)?.name??c.a.device;
    const db=rawBoard.devices.find(x=>x.id===c.b.device)?.name??c.b.device;
    warnings.push(`Link down after import: ${da} ↔ ${db} (check optics/media or shutdown state).`);
   }
  }
 }
 rawBoard.liveOps={
  siteName:(opts?.siteName?.trim()||'Discovered Network').slice(0,120),
  source:(opts?.source?.trim()||'cli-capture').slice(0,60),
  collectedAt:opts?.collectedAt||new Date().toISOString().slice(0,19)+'Z',
  readOnly:true,
  deviceCount:allDevs.filter(d=>!d.standIn&&!(opts?.scan&&d.inferred)).length,
  linkCount:appliedLinks.filter(l=>l.protocol!=='assumed').length,
  ...(opts?.scan?{scan:{range:opts.scan.range,...(opts.scan.by?{by:opts.scan.by}:{}),devices:allDevs.filter(d=>!d.standIn).map(scanEntry)}}:{}),
 };
 let validBoard:Board;
 try{
  validBoard=parseBoard(JSON.stringify(rawBoard));
 }catch(e){
  return fail(`Discovered board failed validation: ${(e as Error).message}`);
 }
 return {
  ok:true,
  devices:allDevs,
  links:appliedLinks,
  vlans:[...allVlans].sort((a,b)=>a-b),
  subnets:[...subnets].sort(),
  warnings,
  board:validBoard,
 };
}

const ipOrder=(ip?:string)=>(ip??'').split('.').reduce((a,o)=>a*256+(Number(o)||0),0);
const scanEntry=(d:DiscoveredDevice):ScanEntry=>({name:d.name,ip:d.mgmtIp??'',what:d.what??(d.role==='core-switch'?'Switch':d.role[0].toUpperCase()+d.role.slice(1)),ports:d.seen?.ports??[],...(d.seen?.id?{id:d.seen.id}:{}),...(d.maker?{maker:d.maker}:{}),...(d.why?{why:d.why}:{}),...(d.inferred?{mentioned:true}:d.what?{}:{read:true,...(drawnExactly(d)?{exact:true}:{})})});
/** the drawing is the model the device says it is, not the nearest thing in the catalog */
const drawnExactly=(d:DiscoveredDevice)=>{const m=(d.model??'').toLowerCase(),label=matchHardwareModel(d).label.toLowerCase(),ports=/-(\d{1,2}[a-z]+)/.exec(m)?.[1];if(ports&&!label.includes(ports))return false; // a 24-port switch is not the 48-port one
 return /udm.?pro.?max/.test(m)||(label.match(/\d{3,4}/g)??[]).some(n=>m.includes(n));};
/** the range block of a scan file, or undefined when the file is an older collector snapshot */
function readScanInfo(v:unknown):ScanInfo|undefined{
 const o=v as {range?:unknown;gateway?:unknown;triedSnmp?:unknown;by?:unknown}|null;if(!o||typeof o!=='object'||typeof o.range!=='string')return undefined;
 const m=/^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/.exec(o.range);if(!m||Number(m[2])>32)return undefined;
 return {range:o.range,prefix:Number(m[2]),...(typeof o.gateway==='string'&&/^\d{1,3}(\.\d{1,3}){3}$/.test(o.gateway)?{gateway:o.gateway}:{}),...(o.triedSnmp===true?{triedSnmp:true}:{}),...(typeof o.by==='string'&&/^\w{1,20}$/.test(o.by)?{by:o.by}:{})};
}

/** Main entry point: auto-detects Collector JSON (`network-atlas-collector-v1`) OR multi-vendor CLI capture text.
 *  Strictly defensive: never throws on malformed JSON or arbitrary text! */
export function parseDiscoveryInput(raw:string,siteName?:string):DiscoveryResult{
 try{
  const trimmed=(typeof raw==='string'?raw:'').trim();
  if(!trimmed){
   return fail('Paste CLI output or drop a Collector JSON file to discover a network.');
  }

  if(trimmed.startsWith('{')||trimmed.startsWith('[')){
   let obj:unknown;
   try{obj=JSON.parse(trimmed);}catch(e){
    return fail(`Invalid JSON: ${(e as Error).message}`);
   }
   if(!obj||typeof obj!=='object'||Array.isArray(obj)){
    return fail('Expected a JSON object with "schema": "network-atlas-collector-v1".');
   }
   const snap=obj as Record<string,unknown>;
   if(snap.schema!=='network-atlas-collector-v1'){
    return fail(`Expected JSON with "schema": "network-atlas-collector-v1" (got "${String(snap.schema??'none')}").`);
   }
   if(typeof snap.rawCli==='string'&&snap.rawCli.trim()&&(!Array.isArray(snap.devices)||!snap.devices.length)){
    return parseDiscoveryInput(snap.rawCli,siteName);
   }
   if(!Array.isArray(snap.devices)){
    return fail('Invalid Collector JSON: "devices" must be an array.');
   }
   const scan=readScanInfo(snap.scan),taken=new Set<string>();
   const devs:DiscoveredDevice[]=[];
   for(let i=0;i<snap.devices.length;i++){
    const d=snap.devices[i];
    if(!d||typeof d!=='object'||Array.isArray(d))return fail(`Invalid Collector JSON: devices[${i}] must be an object.`);
    const rec=d as Record<string,unknown>;
    const seen=scan?parseSeen(rec.seen):undefined,ip=typeof rec.mgmtIp==='string'?rec.mgmtIp:'';
    let name=seen&&typeof rec.name==='string'?mapName(rec.name)||ip:cleanName(rec.name);
    for(let k=1;seen&&k<=4&&taken.has(name.toLowerCase());k++)name=`${mapName(String(rec.name))||'device'}-${ip.split('.').slice(-k).join('-')}`; // two phones may both be called iPhone
    taken.add(name.toLowerCase());
    if(!name)return fail(`Invalid Collector JSON: devices[${i}] is missing a valid string "name".`);
    const vlans:Record<number,string>={};
    if(rec.vlans!==undefined){
     if(!rec.vlans||typeof rec.vlans!=='object'||Array.isArray(rec.vlans))return fail(`Invalid Collector JSON: devices[${i}].vlans must be an object.`);
     for(const [k,v] of Object.entries(rec.vlans as Record<string,unknown>)){
      const vid=Number(k);
      if(Number.isInteger(vid)&&vid>=1&&vid<=4094&&typeof v==='string')vlans[vid]=v;
     }
    }
    const ifaces:DiscoveredInterface[]=[];
    if(rec.interfaces!==undefined){
     if(!Array.isArray(rec.interfaces))return fail(`Invalid Collector JSON: devices[${i}].interfaces must be an array.`);
     for(const x of rec.interfaces){
      if(!x||typeof x!=='object'||Array.isArray(x))continue;
      const ir=x as Record<string,unknown>;
      if(typeof ir.name!=='string'||!ir.name.trim())continue;
      ifaces.push({
       name:ir.name.trim(),
       ip:typeof ir.ip==='string'?ir.ip:undefined,
       mask:typeof ir.mask==='string'?ir.mask:undefined,
       vlan:typeof ir.vlan==='number'?ir.vlan:undefined,
       mode:ir.mode==='access'||ir.mode==='trunk'||ir.mode==='routed'?ir.mode:undefined,
       allowedVlans:Array.isArray(ir.allowedVlans)?ir.allowedVlans.filter((v):v is number=>typeof v==='number'):undefined,
       nativeVlan:typeof ir.nativeVlan==='number'?ir.nativeVlan:undefined,
       description:typeof ir.description==='string'?ir.description:undefined,
      });
     }
    }
    const routes:{prefix:string;mask:string;nextHop:string}[]=[];
    if(rec.routes!==undefined){
     if(!Array.isArray(rec.routes))return fail(`Invalid Collector JSON: devices[${i}].routes must be an array.`);
     for(const r of rec.routes){
      if(!r||typeof r!=='object'||Array.isArray(r))continue;
      const rr=r as Record<string,unknown>;
      if(typeof rr.prefix==='string'&&typeof rr.mask==='string'&&typeof rr.nextHop==='string'){
       routes.push({prefix:rr.prefix,mask:rr.mask,nextHop:rr.nextHop});
      }
     }
    }
    let ospf:DiscoveredDevice['ospf'];
    if(rec.ospf!==undefined){
     if(!rec.ospf||typeof rec.ospf!=='object'||Array.isArray(rec.ospf))return fail(`Invalid Collector JSON: devices[${i}].ospf must be an object.`);
     const or=rec.ospf as Record<string,unknown>;
     const nets=Array.isArray(or.networks)?or.networks.filter((w):w is {net:string;wildcard:string;area:number}=>Boolean(w&&typeof w==='object'&&typeof (w as Record<string,unknown>).net==='string'&&typeof (w as Record<string,unknown>).wildcard==='string'&&typeof (w as Record<string,unknown>).area==='number')):[];
     ospf={routerId:typeof or.routerId==='string'?or.routerId:undefined,networks:nets};
    }
    const neighbors:DiscoveredNeighbor[]=[];
    if(rec.neighbors!==undefined){
     if(!Array.isArray(rec.neighbors))return fail(`Invalid Collector JSON: devices[${i}].neighbors must be an array.`);
     for(const nb of rec.neighbors){
      if(!nb||typeof nb!=='object'||Array.isArray(nb))return fail(`Invalid Collector JSON: devices[${i}].neighbors entries must be objects.`);
      const nr=nb as Record<string,unknown>;
      if(typeof nr.localPort!=='string'||!nr.localPort.trim()||typeof nr.remoteDevice!=='string'||!nr.remoteDevice.trim()||typeof nr.remotePort!=='string'||!nr.remotePort.trim()){
       return fail(`Invalid Collector JSON: devices[${i}].neighbors entry requires string localPort, remoteDevice and remotePort.`);
      }
      neighbors.push({
       localPort:nr.localPort.trim(),
       remoteDevice:nr.remoteDevice.trim(),
       remotePort:nr.remotePort.trim(),
       remotePlatform:typeof nr.remotePlatform==='string'?nr.remotePlatform:undefined,
       remoteIp:typeof nr.remoteIp==='string'?nr.remoteIp:undefined,
       protocol:nr.protocol==='cdp'?'cdp':'lldp',
      });
     }
    }
    const model=typeof rec.model==='string'?rec.model:undefined;
    const vendor=inferVendorFromText(`${typeof rec.vendor==='string'?rec.vendor:''} ${model??''}`);
    const role=(typeof rec.role==='string'&&['router','firewall','core-switch','switch','ap','server','workstation'].includes(rec.role)
     ?rec.role as DiscoveredRole:inferRole(name,model,'',ifaces.filter(x=>/^vlan/i.test(x.name)&&x.ip).length));
    if(seen&&!neighbors.length&&!ifaces.length){ // only seen, never read
     const who=identify(typeof rec.name==='string'?rec.name:'',seen),gw=Boolean(seen.gateway);
     devs.push({name,vendor:'generic',model:who.model,role:who.draw.kind==='router'?'router':who.draw.kind==='ap'?'ap':'workstation',mgmtIp:ip||undefined,vlans:{},
      interfaces:gw&&ip&&scan?[{name:'LAN',ip,mask:cidrToMask(scan.prefix),mode:'routed'}]:[],routes:[],neighbors:[],seen,what:who.what,maker:who.maker,why:who.why,draw:who.draw});
     continue;
    }
    devs.push({
     ...(seen?{seen}:{}),
     name,vendor,model,role,
     mgmtIp:typeof rec.mgmtIp==='string'?rec.mgmtIp:undefined,
     vlans,interfaces:ifaces,routes,ospf,neighbors,
    });
   }
   // a switch may know a device by another name than the one it announces: the address says they are one
   if(scan){const byIp=new Map(devs.filter(d=>d.mgmtIp).map(d=>[d.mgmtIp!,d.name])),known=new Set(devs.map(d=>d.name));for(const d of devs)for(const n of d.neighbors){const same=n.remoteIp?byIp.get(n.remoteIp):undefined;if(same&&!known.has(cleanName(n.remoteDevice)))n.remoteDevice=same;}}
   return buildDiscoveredBoard(devs,{
    siteName:siteName||(scan?`Scan of ${scan.range}`:'Collector Snapshot'),
    source:typeof snap.source==='string'?snap.source:'collector-json',
    collectedAt:typeof snap.collectedAt==='string'?snap.collectedAt:undefined,
    ...(scan?{scan}:{}),
   });
  }

  const chunks=splitDeviceChunks(trimmed);
  const parsedDevs=chunks.map((c,i)=>parseCliChunk(c,i)).filter((d):d is DiscoveredDevice=>Boolean(d));
  if(!parsedDevs.length){
   return fail('No recognized network CLI output found. Paste show cdp/lldp neighbors detail, show running-config, or an Atlas Collector JSON snapshot.');
  }
  return buildDiscoveredBoard(parsedDevs,{siteName:siteName||'CLI Discovery Snapshot',source:'cli-capture'});
 }catch(e){
  return fail(`Could not parse discovery input: ${(e as Error).message}`);
 }
}

/* ============================================================================
 * Built-in Sample Discovery Captures (1-click Auvik-style demo inside dialog)
 * ========================================================================== */
export const SAMPLE_OFFICE_CLI=`# --- DEVICE: EDGE-R1 (Cisco C8300) ---
hostname EDGE-R1
Model Number : C8300-2N2S-4T2X
interface TenGigabitEthernet0/0/4
 description Uplink to CORE-SW1
 ip address 10.50.250.1 255.255.255.252
 no shutdown
!
router ospf 1
 router-id 10.255.50.1
 network 10.50.250.0 0.0.0.3 area 0
!
-------------------------
Device ID: CORE-SW1.corp.local
IP address: 10.50.99.1
Platform: Arista DCS-7280SR3-48YC8
Interface: TenGigabitEthernet0/0/4,  Port ID (outgoing port): Ethernet48

# --- DEVICE: CORE-SW1 (Arista EOS) ---
hostname CORE-SW1
Hardware: Arista DCS-7280SR3-48YC8
ip routing
vlan 10
 name STAFF
vlan 20
 name SERVERS
vlan 99
 name MGMT
interface Vlan10
 ip address 10.50.10.1/24
interface Vlan20
 ip address 10.50.20.1/24
interface Vlan99
 ip address 10.50.99.1/24
interface Ethernet48
 no switchport
 ip address 10.50.250.2/30
interface Ethernet1
 switchport mode trunk
 switchport trunk allowed vlan 10,20,99
interface Ethernet2
 switchport mode trunk
 switchport trunk allowed vlan 10,20,99
router ospf 1
 router-id 10.255.50.11
 network 10.50.0.0 0.0.255.255 area 0
!
Local Intf: Ethernet1
Port id: TenGigabitEthernet1/1/1
System Name: ACC-SW1
System Description: Cisco IOS Software C9300-48P
Management Addresses: 10.50.99.11
-------------------------
Local Intf: Ethernet2
Port id: TenGigabitEthernet1/1/1
System Name: ACC-SW2
System Description: Cisco IOS Software C9300-48P
Management Addresses: 10.50.99.12

# --- DEVICE: ACC-SW1 (Cisco C9300) ---
hostname ACC-SW1
Model Number : C9300-48P
vlan 10,20,99
interface Vlan99
 ip address 10.50.99.11 255.255.255.0
interface TenGigabitEthernet1/1/1
 switchport mode trunk
 switchport trunk allowed vlan 10,20,99
interface GigabitEthernet1/0/1
 switchport mode access
 switchport access vlan 10
interface GigabitEthernet1/0/2
 switchport mode access
 switchport access vlan 20
!
-------------------------
Device ID: AP-LOBBY
IP address: 10.50.10.20
Platform: Cisco CW9166I Access Point
Interface: GigabitEthernet1/0/1,  Port ID (outgoing port): Eth0
-------------------------
Device ID: APP-SRV1
IP address: 10.50.20.10
Platform: Linux Server
Interface: GigabitEthernet1/0/2,  Port ID (outgoing port): eth0
`;

export const SAMPLE_COLLECTOR_JSON=JSON.stringify({
 schema:'network-atlas-collector-v1',
 collectedAt:'2026-12-31T20:45:00Z',
 source:'snmpv2c-sample',
 devices:[
  {
   name:'HQ-FW1',vendor:'juniper',model:'SRX1500',role:'firewall',mgmtIp:'10.80.99.1',
   interfaces:[
    {name:'xe-0/0/16',ip:'10.80.250.1',mask:'255.255.255.252',mode:'routed'},
    {name:'xe-0/0/17',ip:'10.80.250.5',mask:'255.255.255.252',mode:'routed'},
   ],
   neighbors:[
    {localPort:'xe-0/0/16',remoteDevice:'CORE-SW1',remotePort:'1/1/1',protocol:'lldp'},
    {localPort:'xe-0/0/17',remoteDevice:'CORE-SW2',remotePort:'xe-0/2/0',protocol:'lldp'},
   ],
  },
  {
   name:'CORE-SW1',vendor:'aruba',model:'CX-8325',role:'core-switch',mgmtIp:'10.80.99.2',
   vlans:{'10':'CORP','20':'SERVERS','30':'WIFI','99':'MGMT'},
   interfaces:[
    {name:'Vlan10',ip:'10.80.10.1',mask:'255.255.255.0'},
    {name:'Vlan20',ip:'10.80.20.1',mask:'255.255.255.0'},
    {name:'Vlan99',ip:'10.80.99.2',mask:'255.255.255.0'},
    {name:'1/1/1',ip:'10.80.250.2',mask:'255.255.255.252',mode:'routed'},
    {name:'1/1/2',mode:'trunk',allowedVlans:[10,20,30,99]},
    {name:'1/1/3',mode:'trunk',allowedVlans:[10,20,30,99]},
   ],
   neighbors:[
    {localPort:'1/1/2',remoteDevice:'CORE-SW2',remotePort:'xe-0/2/1',protocol:'lldp'},
    {localPort:'1/1/3',remoteDevice:'ACC-FL1',remotePort:'Te1/1/1',protocol:'lldp'},
   ],
  },
  {
   name:'CORE-SW2',vendor:'juniper',model:'EX4400-48P',role:'core-switch',mgmtIp:'10.80.99.3',
   vlans:{'10':'CORP','20':'SERVERS','30':'WIFI','99':'MGMT'},
   interfaces:[
    {name:'Vlan30',ip:'10.80.30.1',mask:'255.255.255.0'},
    {name:'Vlan99',ip:'10.80.99.3',mask:'255.255.255.0'},
    {name:'xe-0/2/0',ip:'10.80.250.6',mask:'255.255.255.252',mode:'routed'},
    {name:'xe-0/2/2',mode:'trunk',allowedVlans:[10,20,30,99]},
   ],
   neighbors:[
    {localPort:'xe-0/2/2',remoteDevice:'ACC-FL2',remotePort:'Ethernet49',protocol:'lldp'},
   ],
  },
  {
   name:'ACC-FL1',vendor:'cisco',model:'C9300-48P',role:'switch',mgmtIp:'10.80.99.11',
   vlans:{'10':'CORP','20':'SERVERS','30':'WIFI','99':'MGMT'},
   interfaces:[
    {name:'Vlan99',ip:'10.80.99.11',mask:'255.255.255.0'},
    {name:'Te1/1/1',mode:'trunk',allowedVlans:[10,20,30,99]},
    {name:'Gi1/0/1',mode:'access',vlan:20},
   ],
   neighbors:[{localPort:'Gi1/0/1',remoteDevice:'DB-SRV1',remotePort:'eth0',remotePlatform:'Dell Server',remoteIp:'10.80.20.10',protocol:'lldp'}],
  },
  {
   name:'ACC-FL2',vendor:'arista',model:'CCS-720XP-48ZC2',role:'switch',mgmtIp:'10.80.99.12',
   vlans:{'10':'CORP','20':'SERVERS','30':'WIFI','99':'MGMT'},
   interfaces:[
    {name:'Vlan99',ip:'10.80.99.12',mask:'255.255.255.0'},
    {name:'Ethernet49',mode:'trunk',allowedVlans:[10,20,30,99]},
    {name:'Ethernet1',mode:'access',vlan:30},
   ],
   neighbors:[{localPort:'Ethernet1',remoteDevice:'AP-FLOOR2',remotePort:'eth0',remotePlatform:'Cisco CW9166I AP',remoteIp:'10.80.30.20',protocol:'lldp'}],
  },
 ],
},null,2);
