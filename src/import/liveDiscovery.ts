/** v84: Live Network Discovery & Auto-Map Engine (Auvik-style Phase 1).
 *  Parses real multi-vendor CLI outputs (Cisco IOS/IOS-XE/NX-OS, Arista EOS, Juniper Junos, HPE Aruba AOS-CX)
 *  AND `network-atlas-collector-v1` JSON snapshots from `atlas-collector.py`, deduplicates bidirectional
 *  LLDP/CDP links, maps hardware to Network Atlas's real catalog, assigns clean tiered topology coordinates,
 *  and produces a 100% valid, immediately simulatable Network Atlas `Board`. */

import {parseBoard,ports,type Board,type CableType,type Device,type Kind,type PortProfile} from '../board.ts';
import type {NetConfig} from '../net/types.ts';
import {seatCabledOptics} from '../opticsSeat.ts';
import {markSaved} from '../planner/index.ts';
import {Kit} from '../planner/kit.ts';

export type DiscoveredVendor='cisco'|'arista'|'juniper'|'aruba'|'fortinet'|'paloalto'|'ubiquiti'|'generic';
export type DiscoveredRole='router'|'firewall'|'core-switch'|'switch'|'ap'|'server'|'workstation';

export type DiscoveredNeighbor={
 localPort:string;
 remoteDevice:string;
 remotePort:string;
 remotePlatform?:string;
 remoteIp?:string;
 protocol:'lldp'|'cdp';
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
 links:{a:string;pa:string;b:string;pb:string;protocol:'lldp'|'cdp'}[];
 vlans:number[];
 subnets:string[];
 warnings:string[];
 board:Board;
};

const M24='255.255.255.0';

function cidrToMask(prefixLen:number):string{
 const n=Math.max(0,Math.min(32,prefixLen));
 const bits=n===0?0:(0xffffffff<<(32-n))>>>0;
 return [(bits>>>24)&255,(bits>>>16)&255,(bits>>>8)&255,bits&255].join('.');
}

function cleanName(raw:string):string{
 return raw.trim().replace(/^["']|["']$/g,'').split('.')[0].replace(/[^A-Za-z0-9._-]/g,'').slice(0,36)||'DEVICE';
}

function normPortKey(p:string):string{
 return p.trim().toLowerCase()
  .replace(/^tengigabitethernet/,'te')
  .replace(/^gigabitethernet/,'gi')
  .replace(/^fastethernet/,'fa')
  .replace(/^ethernet/,'eth')
  .replace(/^twentyfivegige/,'twe')
  .replace(/\s+/g,'');
}

function inferVendorFromText(text:string):DiscoveredVendor{
 const t=text.toLowerCase();
 if(/arista|dcs-7|ccs-7|eos\b/.test(t))return 'arista';
 if(/juniper|junos|ex4400|ex2300|mx204|srx\d|set system host-name/.test(t))return 'juniper';
 if(/aruba|aos-cx|cx-?8325|cx-?6100|cx-?6300|vlan trunk allowed/.test(t))return 'aruba';
 if(/fortigate|fortios|fg-\d/.test(t))return 'fortinet';
 if(/palo alto|pan-os|pa-\d/.test(t))return 'paloalto';
 if(/ubiquiti|unifi|udm-?pro|usw-/.test(t))return 'ubiquiti';
 if(/cisco|ios|catalyst|nexus|c9300|c9200|c8300|isr|n9k|switchport/.test(t))return 'cisco';
 return 'generic';
}

function inferRole(name:string,model:string|undefined,rawText:string,sviCount:number):DiscoveredRole{
 const t=`${name} ${model??''}`.toLowerCase();
 if(/\b(fw|firewall|srx|fortigate|pa-\d|asa|ftd|udm)\b/.test(t))return 'firewall';
 if(/\b(ap-|ap\d|cw9166|wifi|wlan|access.?point)\b/.test(t))return 'ap';
 if(/\b(srv|server|db-|app-|web-|nas|host)\b/.test(t))return 'server';
 if(/\b(pc-|pc\d|laptop|workstation|client)\b/.test(t))return 'workstation';
 if(/\b(c8300|isr|asr|mx204|router|isp|wan|edge|gw|r\d)\b/.test(t)&&!/sw/.test(t))return 'router';
 if(/\b(core|dist|spine|aggr|cx-?8325|7280|n9k)\b/.test(t)||sviCount>=2)return 'core-switch';
 if(/interface vlan\d+[\s\S]*?ip address/i.test(rawText)&&!/acc/i.test(name))return 'core-switch';
 return 'switch';
}

/** Map a discovered vendor + model + role onto Network Atlas's real 177-model hardware catalog. */
export function matchHardwareModel(d:Pick<DiscoveredDevice,'vendor'|'model'|'role'>):{kind:Kind;modelKey?:Device['modelKey'];reference?:Device['reference'];label:string;matched:boolean}{
 const m=(d.model??'').toLowerCase();
 if(d.role==='ap')return {kind:'ap',modelKey:'cw9166i',label:'Cisco Catalyst CW9166I AP',matched:true};
 if(d.role==='server')return {kind:'server',modelKey:'r660',label:'Dell PowerEdge R660 Server',matched:true};
 if(d.role==='workstation')return {kind:'workstation',label:'Workstation',matched:true};
 if(/srx/i.test(m)||(d.vendor==='juniper'&&d.role==='firewall'))return {kind:'firewall',modelKey:'srx1500',label:'Juniper SRX1500',matched:true};
 if(/forti|fg-/i.test(m)||d.vendor==='fortinet')return {kind:'firewall',modelKey:'fortigate-100f',label:'Fortinet FortiGate 100F',matched:true};
 if(/pa-\d|palo/i.test(m)||d.vendor==='paloalto')return {kind:'firewall',modelKey:'pa-3220',label:'Palo Alto PA-3220',matched:true};
 if(/udm/i.test(m)||d.vendor==='ubiquiti')return {kind:'firewall',modelKey:'udm-pro-max',label:'Ubiquiti UDM-Pro-Max',matched:true};
 if(/mx204/i.test(m)||(d.vendor==='juniper'&&d.role==='router'))return {kind:'router',modelKey:'mx204',label:'Juniper MX204',matched:true};
 if(/c8300|isr|asr/i.test(m)||d.role==='router')return {kind:'router',modelKey:'c8300-2n2s-4t2x',label:'Cisco Catalyst C8300',matched:true};
 if(d.role==='firewall')return {kind:'firewall',modelKey:'fpr-1140',label:'Cisco Firepower 1140',matched:true};
 if(/7280/i.test(m)||(d.vendor==='arista'&&d.role==='core-switch'))return {kind:'switch',modelKey:'arista-7280sr3-48yc8',label:'Arista 7280SR3-48YC8',matched:true};
 if(/7050|720|arista/i.test(m)||d.vendor==='arista')return {kind:'switch',modelKey:'arista-720xp-48zc2',label:'Arista 720XP-48ZC2',matched:true};
 if(/ex4400/i.test(m)||(d.vendor==='juniper'&&d.role==='core-switch'))return {kind:'switch',modelKey:'ex4400-48p',label:'Juniper EX4400-48P',matched:true};
 if(/ex2300/i.test(m)||d.vendor==='juniper')return {kind:'switch',modelKey:'ex2300-48p',label:'Juniper EX2300-48P',matched:true};
 if(/8325/i.test(m)||(d.vendor==='aruba'&&d.role==='core-switch'))return {kind:'switch',reference:'cx-8325-jl625a',label:'HPE Aruba CX 8325',matched:true};
 if(/6100|6300|aruba/i.test(m)||d.vendor==='aruba')return {kind:'switch',modelKey:'cx6100-48g',label:'HPE Aruba CX 6100-48G',matched:true};
 if(/n9k|nexus/i.test(m))return {kind:'switch',reference:'nexus-93180yc-fx3',label:'Cisco Nexus 93180YC-FX3',matched:true};
 if(/c9200/i.test(m))return {kind:'switch',modelKey:'c9200l-24p-4x',label:'Cisco Catalyst 9200L-24P',matched:true};
 if(/c9300|catalyst|cisco/i.test(m)||d.vendor==='cisco')return {kind:'switch',modelKey:'c9300-48p',label:'Cisco Catalyst 9300-48P',matched:true};
 return {kind:'switch',modelKey:'c9300-48p',label:'Generic L2/L3 Switch (Catalyst 9300)',matched:false};
}

/** Split pasted multi-device CLI text into per-device chunks cleanly. */
function splitDeviceChunks(raw:string):string[]{
 const text=raw.replace(/\r\n?/g,'\n').trim();
 if(!text)return [];
 // Explicit `# --- DEVICE: ... ---` or `=== DEVICE: ... ===` markers first
 if(/^(?:#\s*---\s*DEVICE|===\s*DEVICE)/im.test(text)){
  return text.split(/^(?=(?:#\s*---\s*DEVICE|===\s*DEVICE))/im).map(s=>s.trim()).filter(Boolean);
 }
 // Otherwise split whenever a new `hostname <x>` or `set system host-name <x>` starts a new device block
 const lines=text.split('\n');
 const chunks:string[][]=[];
 let cur:string[]=[];
 let seenHost=false;
 for(const ln of lines){
  const isHost=/^\s*(?:hostname\s+\S+|set system host-name\s+\S+)/i.test(ln);
  if(isHost&&seenHost&&cur.length>2){
   chunks.push(cur);
   cur=[ln];
  }else{
   if(isHost)seenHost=true;
   cur.push(ln);
  }
 }
 if(cur.length)chunks.push(cur);
 return chunks.map(c=>c.join('\n').trim()).filter(Boolean);
}

function parseVlanListSpec(spec:string):number[]{
 const out:number[]=[];
 for(const part of spec.split(',')){
  const t=part.trim();
  const r=t.match(/^(\d+)\s*-\s*(\d+)$/);
  if(r){
   const a=Number(r[1]),b=Number(r[2]);
   for(let v=Math.max(1,a);v<=Math.min(4094,b)&&out.length<64;v++)out.push(v);
  }else if(/^\d+$/.test(t)){
   const v=Number(t);
   if(v>=1&&v<=4094)out.push(v);
  }
 }
 return [...new Set(out)];
}

/** Parse one device's CLI bundle (`show version`, `show cdp/lldp neighbors detail`, `show vlan`, `show ip int brief`, `show running-config`, or Junos `set` lines). */
function parseCliChunk(chunk:string,idx:number):DiscoveredDevice{
 const vendor=inferVendorFromText(chunk);
 let name='';
 const hm=chunk.match(/^\s*hostname\s+(\S+)/im)
  ??chunk.match(/^\s*set system host-name\s+(\S+)/im)
  ??chunk.match(/^#\s*---\s*DEVICE:\s*([^\s(]+)/im)
  ??chunk.match(/^([A-Za-z0-9._-]+)[#>]\s*show\b/im);
 name=cleanName(hm?.[1]??`DEVICE-${idx+1}`);

 // Model detection from `show version` / Cisco / Arista / Juniper / Aruba banners
 let model:string|undefined;
 const mm=chunk.match(/(?:Model\s+Number|Hardware|Product\s+Name|Model)\s*[:=]\s*([^\n,]+)/i)
  ??chunk.match(/\b(C9300\S*|C9200\S*|C8300\S*|N9K-\S+|ISR\d+\S*|DCS-\d+\S*|CCS-\d+\S*|EX4400\S*|EX2300\S*|MX204|SRX\d+\S*|CX-?8325\S*|CX-?6100\S*|CX-?6300\S*|FortiGate-?\S*|PA-\d+\S*|UDM-\S+)/i);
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

 // 1. Parse `show cdp neighbors detail` blocks
 const cdpBlocks=chunk.split(/-------------------------+/).slice(1);
 for(const blk of cdpBlocks){
  const devM=blk.match(/Device ID:\s*(\S+)/i);
  const intM=blk.match(/Interface:\s*([^,\n]+),\s*Port ID \(outgoing port\):\s*(\S+)/i);
  if(devM&&intM){
   const platM=blk.match(/Platform:\s*([^,\n]+)/i);
   const ipM=blk.match(/IP(?:v4)?\s+address:\s*(\d+\.\d+\.\d+\.\d+)/i);
   neighbors.push({
    localPort:intM[1].trim(),
    remoteDevice:cleanName(devM[1]),
    remotePort:intM[2].trim(),
    remotePlatform:platM?.[1].trim(),
    remoteIp:ipM?.[1],
    protocol:'cdp',
   });
  }
 }

 // 2. Parse `show lldp neighbors detail` blocks (Cisco / Arista / Aruba)
 const lldpBlocks=chunk.split(/(?=^(?:Local Intf|Local Port|Interface)\s*[:=]|^-------------------------+)/im);
 for(const blk of lldpBlocks){
  if(/Device ID:/i.test(blk))continue; // already parsed as CDP
  const sysM=blk.match(/System Name\s*[:=]\s*(\S+)/i);
  const locM=blk.match(/(?:Local Intf|Local Port|Interface)\s*[:=]\s*(\S+)/i);
  const remM=blk.match(/(?:Port id|Remote Port ID|Neighbor Port-ID)\s*[:=]\s*(\S+)/i);
  if(sysM&&locM&&remM){
   const descM=blk.match(/System Description\s*[:=]\s*([^\n]+)/i);
   const ipM=blk.match(/(?:Management Address(?:es)?|IP)\s*[:=]?\s*(\d+\.\d+\.\d+\.\d+)/i);
   neighbors.push({
    localPort:locM[1].trim().replace(/,$/,''),
    remoteDevice:cleanName(sysM[1]),
    remotePort:remM[1].trim().replace(/,$/,''),
    remotePlatform:descM?.[1].trim(),
    remoteIp:ipM?.[1],
    protocol:'lldp',
   });
  }
 }

 // 3. Parse Juniper tabular `show lldp neighbors` lines
 const lines=chunk.split('\n');
 for(const ln of lines){
  const jm=ln.match(/^\s*((?:ge|xe|et)-\d+\/\d+\/\d+)\s+\S+\s+[0-9a-f:]{11,17}\s+(\S+)\s+(\S+)\s*$/i);
  if(jm){
   neighbors.push({
    localPort:jm[1],
    remoteDevice:cleanName(jm[3]),
    remotePort:jm[2],
    protocol:'lldp',
   });
  }
 }

 // 4. Parse `show vlan brief` / `vlan <id>` / `interface ...` / `ip route` / `router ospf` / Junos `set` lines
 let curIf:DiscoveredInterface|null=null;
 let curVlan:number|null=null;
 let inOspf=false;
 for(const rawLine of lines){
  const t=rawLine.trim();
  if(!t||t.startsWith('!')||t.startsWith('#')){
   if(t==='!'){curIf=null;curVlan=null;inOspf=false;}
   continue;
  }
  // Tabular `show vlan brief`: `10   STAFF   active   Gi1/0/1, Gi1/0/2`
  const vb=t.match(/^(\d{1,4})\s+([A-Za-z0-9_-]{2,32})\s+(?:active|act\/unsup)\b/i);
  if(vb){
   const vid=Number(vb[1]);
   if(vid>=1&&vid<=4094&&vid!==1002&&vid!==1003&&vid!==1004&&vid!==1005)vlans[vid]=vb[2];
   continue;
  }
  // Tabular `show ip interface brief`: `Vlan10   10.60.10.1   YES manual up up`
  const ib=t.match(/^((?:Vlan|Loopback|GigabitEthernet|TenGigabitEthernet|FastEthernet|Ethernet|Gi|Te|Fa|Eth|1\/1\/)\S*)\s+(\d+\.\d+\.\d+\.\d+)\s+(?:YES|NO|up|down)/i);
  if(ib){
   const x=getIf(ib[1]);
   if(!x.ip){x.ip=ib[2];x.mask=M24;}
   continue;
  }
  // Junos `set` syntax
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

  // IOS / EOS / Aruba config blocks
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
   }else if((m=t.match(/^switchport trunk allowed vlan\s+(?:add\s+)?([\d,-]+)/i))){
    curIf.mode='trunk';curIf.allowedVlans=parseVlanListSpec(m[1]);
   }else if((m=t.match(/^switchport trunk native vlan\s+(\d+)/i))){
    curIf.nativeVlan=Number(m[1]);
   }else if((m=t.match(/^description\s+(.+)$/i))){
    curIf.description=m[1].trim();
   }
  }
 }

 const ifaceArr=[...ifaces.values()];
 const sviCount=ifaceArr.filter(x=>/^vlan\d+$/i.test(x.name)&&x.ip).length;
 const mgmtIp=ifaceArr.find(x=>/vlan99|mgmt|loopback0/i.test(x.name)&&x.ip)?.ip??ifaceArr.find(x=>x.ip)?.ip;
 const role=inferRole(name,model,chunk,sviCount);

 return {
  name,vendor,model,role,mgmtIp,vlans,interfaces:ifaceArr,routes,
  ospf:ospfRid||ospfNets.length?{routerId:ospfRid,networks:ospfNets}:undefined,
  neighbors,
 };
}

function tierOf(role:DiscoveredRole):number{
 if(role==='firewall'||role==='router')return 0;
 if(role==='core-switch')return 1;
 if(role==='switch')return 2;
 return 3;
}

/** Pick a valid unused physical port on `dev`, preferring a port matching `hint` when possible. */
function pickBoardPort(dev:Device,used:Set<string>,hint:string,wantFiber:boolean):string|undefined{
 const all=ports(dev).filter(p=>!/^(Console|Mgmt|OOB|USB|Aux)/i.test(p)&&!used.has(p));
 if(!all.length)return undefined;
 const nk=normPortKey(hint);
 const exact=all.find(p=>normPortKey(p)===nk);
 if(exact){used.add(exact);return exact;}
 // Match trailing port number if same family
 const num=hint.match(/(\d+)$/)?.[1];
 if(num){
  const byNum=all.find(p=>p.endsWith(`/${num}`)||p.endsWith(num));
  if(byNum&&(!wantFiber||/^(Te|Xe|Et|SFP|Fo|Hu|1\/1\/49|Ethernet49)/i.test(byNum))){used.add(byNum);return byNum;}
 }
 if(wantFiber){
  const fib=all.find(p=>/^(Te|Xe|SFP|QSFP|Fo|Hu|Et|Ethernet4[9]|1\/1\/4[9]|1\/1\/5)/i.test(p));
  if(fib){used.add(fib);return fib;}
 }
 const first=all[0];
 used.add(first);
 return first;
}

function cablePrefsForPorts(a:Device,pa:string,b:Device,pb:string):CableType[]{
 const isFib=(d:Device,p:string)=>/^(Te|Xe|SFP|QSFP|Fo|Hu|1\/1\/49|1\/1\/5|Ethernet49)/i.test(p)||d.reference==='cx-8325-jl625a'||d.modelKey==='arista-7280sr3-48yc8'||d.modelKey==='mx204';
 return isFib(a,pa)&&isFib(b,pb)?['om4-lc-lc','os2-lc-lc','sfp28-dac','cat6-ethernet']:['cat6-ethernet','om4-lc-lc','os2-lc-lc','sfp28-dac'];
}

/** Convert parsed devices into a clean, deduplicated, tiered, simulatable Network Atlas `Board` tagged for Live Ops mode. */
export function buildDiscoveredBoard(inputDevices:DiscoveredDevice[],opts?:{siteName?:string;source?:string;collectedAt?:string}):DiscoveryResult{
 if(!inputDevices.length){
  return {ok:false,error:'No devices found in the input. Paste show cdp/lldp neighbors detail, show running-config, or an Atlas Collector JSON snapshot.',devices:[],links:[],vlans:[],subnets:[],warnings:[],board:{version:1,devices:[],cables:[],racks:[]}};
 }

 // Merge duplicate device names & materialize neighbor-only devices (inferred)
 const devMap=new Map<string,DiscoveredDevice>();
 for(const d of inputDevices){
  const key=cleanName(d.name);
  const existing=devMap.get(key);
  if(!existing){
   devMap.set(key,{...d,name:key,vlans:{...d.vlans},interfaces:[...d.interfaces],routes:[...d.routes],neighbors:[...d.neighbors]});
  }else{
   Object.assign(existing.vlans,d.vlans);
   existing.interfaces.push(...d.interfaces);
   existing.routes.push(...d.routes);
   existing.neighbors.push(...d.neighbors);
   if(!existing.model&&d.model)existing.model=d.model;
   if(!existing.mgmtIp&&d.mgmtIp)existing.mgmtIp=d.mgmtIp;
  }
 }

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
     routes:[],neighbors:[],inferred:true,
    });
   }
  }
 }

 // Deduplicate bidirectional neighbor links (A:p1 <-> B:p2 == B:p2 <-> A:p1)
 const linkSet=new Set<string>();
 const links:{a:string;pa:string;b:string;pb:string;protocol:'lldp'|'cdp'}[]=[];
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

 // Tiered auto-layout (Core/Edge top -> Core Switches -> Access Switches -> APs/Servers/PCs bottom)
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

 // Build real Network Atlas Board using Kit
 const k=new Kit();
 const idByName=new Map<string,string>();
 const usedPorts=new Map<string,Set<string>>();
 const warnings:string[]=[];
 const allVlans=new Set<number>();
 const subnets=new Set<string>();

 for(const d of allDevs){
  const hw=matchHardwareModel(d);
  if(!hw.matched)warnings.push(`${d.name}: unrecognized model "${d.model??'unknown'}" — mapped to ${hw.label}.`);
  const xy=pos.get(d.name)??{x:240,y:240};
  const id=k.add(hw.kind,d.name,xy.x,xy.y,{
   ...(hw.modelKey?{modelKey:hw.modelKey}:{}),
   ...(hw.reference?{reference:hw.reference}:{}),
  });
  idByName.set(d.name,id);
  usedPorts.set(d.name,new Set());

  // Apply discovered VLANs, SVIs, routes, OSPF, and host IP onto real NetConfig
  const dev=k.d(id);
  const net:NetConfig=k.net(id);
  if(dev.kind==='workstation'||dev.kind==='server'||dev.kind==='ap'){
   const firstIp=d.mgmtIp??d.interfaces.find(x=>x.ip)?.ip;
   if(firstIp){
    const gw=firstIp.split('.').slice(0,3).join('.')+'.1';
    net.host={mode:'static',ip:firstIp,mask:M24,gateway:gw};
    subnets.add(firstIp.split('.').slice(0,3).join('.')+'.0/24');
   }
  }else{
   for(const [vidStr,vname] of Object.entries(d.vlans)){
    const vid=Number(vidStr);
    if(vid>=1&&vid<=4094){
     allVlans.add(vid);
     (net.vlans??={})[String(vid)]=vname;
    }
   }
   for(const inf of d.interfaces){
    const sviM=inf.name.match(/^vlan\s*(\d+)$/i);
    if(sviM&&inf.ip){
     const vid=Number(sviM[1]);
     allVlans.add(vid);
     (net.vlans??={})[String(vid)]??=`VLAN${vid}`;
     (net.svis??={})[String(vid)]={ip:inf.ip,mask:inf.mask??M24};
     subnets.add(inf.ip.split('.').slice(0,3).join('.')+'.0/24');
    }else if(inf.ip&&!/^IP-/i.test(inf.name)){
     subnets.add(inf.ip.split('.').slice(0,3).join('.')+'.0/24');
    }
   }
   if(d.routes.length)net.routes=d.routes.map(r=>({...r}));
   if(d.ospf&&(d.ospf.routerId||d.ospf.networks.length)){
    net.ospf={pid:1,routerId:d.ospf.routerId,networks:d.ospf.networks.map(w=>({...w}))};
   }
  }
 }

 // Wire all deduplicated discovered links and map trunk/access/routed port configs onto actual board ports!
 const appliedLinks:{a:string;pa:string;b:string;pb:string;protocol:'lldp'|'cdp'}[]=[];
 for(const lk of links){
  const idA=idByName.get(lk.a),idB=idByName.get(lk.b);
  if(!idA||!idB)continue;
  const devA=k.d(idA),devB=k.d(idB);
  const wantFiber=(devA.kind==='switch'&&devB.kind==='switch')||(devA.kind==='router'&&devB.kind==='switch');
  const pA=pickBoardPort(devA,usedPorts.get(lk.a)!,lk.pa,wantFiber);
  const pB=pickBoardPort(devB,usedPorts.get(lk.b)!,lk.pb,wantFiber);
  if(!pA||!pB){
   warnings.push(`Link ${lk.a} ↔ ${lk.b}: ran out of free ports on one side.`);
   continue;
  }
  const prefs=cablePrefsForPorts(devA,pA,devB,pB);
  let wired:{pa:string;pz:string};
  try{
   wired=k.link(idA,idB,prefs,{pa:pA,pz:pB});
  }catch{
   try{
    wired=k.link(idA,idB,['om4-lc-lc','os2-lc-lc','cat6-ethernet','sfp28-dac']);
   }catch{
    warnings.push(`Link ${lk.a} ↔ ${lk.b}: no compatible free ports found.`);
    continue;
   }
  }
  const realA=wired.pa,realB=wired.pz;
  usedPorts.get(lk.a)!.add(realA);
  usedPorts.get(lk.b)!.add(realB);
  appliedLinks.push({a:lk.a,pa:realA,b:lk.b,pb:realB,protocol:lk.protocol});

  // Transfer matching interface IP / trunk / access profile from parsed CLI onto the wired board port
  const applyPortCfg=(src:DiscoveredDevice,boardDev:Device,origHint:string,mappedPort:string,peerDev:Device)=>{
   const inf=src.interfaces.find(x=>normPortKey(x.name)===normPortKey(origHint));
   if(inf?.ip&&inf.mode==='routed'){
    Object.assign(k.iface(boardDev.id,mappedPort),{ip:inf.ip,mask:inf.mask??M24,routed:true,description:inf.description??`to ${peerDev.name}`});
   }else if(boardDev.kind==='switch'){
    // Never put portProfiles on non-switch devices (`parseBoard` enforces switch-only!)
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
 }

 const rawBoard=seatCabledOptics(markSaved(k.b));
 rawBoard.liveOps={
  siteName:(opts?.siteName?.trim()||'Discovered Network').slice(0,120),
  source:(opts?.source?.trim()||'cli-capture').slice(0,60),
  collectedAt:opts?.collectedAt||new Date().toISOString().slice(0,19)+'Z',
  readOnly:true,
  deviceCount:allDevs.length,
  linkCount:appliedLinks.length,
 };
 let validBoard:Board;
 try{
  validBoard=parseBoard(JSON.stringify(rawBoard));
 }catch(e){
  return {ok:false,error:`Discovered board failed validation: ${(e as Error).message}`,devices:allDevs,links:appliedLinks,vlans:[...allVlans].sort((a,b)=>a-b),subnets:[...subnets].sort(),warnings,board:{version:1,devices:[],cables:[],racks:[]}};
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

/** Main entry point: auto-detects Collector JSON (`network-atlas-collector-v1`) OR multi-vendor CLI capture text. */
export function parseDiscoveryInput(raw:string,siteName?:string):DiscoveryResult{
 const trimmed=raw.trim();
 if(!trimmed){
  return {ok:false,error:'Paste CLI output or drop a Collector JSON file to discover a network.',devices:[],links:[],vlans:[],subnets:[],warnings:[],board:{version:1,devices:[],cables:[],racks:[]}};
 }

 if(trimmed.startsWith('{')){
  let obj:unknown;
  try{obj=JSON.parse(trimmed);}catch(e){
   return {ok:false,error:`Invalid JSON: ${(e as Error).message}`,devices:[],links:[],vlans:[],subnets:[],warnings:[],board:{version:1,devices:[],cables:[],racks:[]}};
  }
  const snap=obj as Partial<CollectorSnapshot>;
  if(snap.schema!=='network-atlas-collector-v1'){
   return {ok:false,error:`Expected JSON with "schema": "network-atlas-collector-v1" (got "${String(snap.schema??'none')}").`,devices:[],links:[],vlans:[],subnets:[],warnings:[],board:{version:1,devices:[],cables:[],racks:[]}};
  }
  if(snap.rawCli&&(!snap.devices||!snap.devices.length)){
   return parseDiscoveryInput(snap.rawCli,siteName);
  }
  const devs:DiscoveredDevice[]=(snap.devices??[]).map(d=>{
   const vlans:Record<number,string>={};
   for(const [k,v] of Object.entries(d.vlans??{}))vlans[Number(k)]=v;
   const ifaces:DiscoveredInterface[]=(d.interfaces??[]).map(x=>({
    name:x.name,ip:x.ip,mask:x.mask,vlan:x.vlan,
    mode:x.mode==='access'||x.mode==='trunk'||x.mode==='routed'?x.mode:undefined,
    allowedVlans:x.allowedVlans,nativeVlan:x.nativeVlan,description:x.description,
   }));
   const vendor=inferVendorFromText(`${d.vendor??''} ${d.model??''}`);
   const role=(['router','firewall','core-switch','switch','ap','server','workstation'].includes(d.role??'')
    ?d.role as DiscoveredRole:inferRole(d.name,d.model,'',ifaces.filter(x=>/^vlan/i.test(x.name)&&x.ip).length));
   return {
    name:cleanName(d.name),vendor,model:d.model,role,mgmtIp:d.mgmtIp,vlans,interfaces:ifaces,
    routes:d.routes??[],
    ospf:d.ospf?{routerId:d.ospf.routerId,networks:d.ospf.networks??[]}:undefined,
    neighbors:d.neighbors??[],
   };
  });
  return buildDiscoveredBoard(devs,{siteName:siteName||'Collector Snapshot',source:snap.source??'collector-json',collectedAt:snap.collectedAt});
 }

 const chunks=splitDeviceChunks(trimmed);
 const parsedDevs=chunks.map((c,i)=>parseCliChunk(c,i));
 return buildDiscoveredBoard(parsedDevs,{siteName:siteName||'CLI Discovery Snapshot',source:'cli-capture'});
}

/* ============================================================================
 * Built-in Sample Discovery Captures (1-click Auvik-style demo inside dialog)
 * ========================================================================== */
export const SAMPLE_OFFICE_CLI=`# --- DEVICE: EDGE-R1 (Cisco C8300) ---
hostname EDGE-R1
Model Number : C8300-2N2S-4T2X
interface GigabitEthernet0/0/0
 description Uplink to CORE-SW1
 ip address 10.50.250.1 255.255.255.252
!
router ospf 1
 router-id 10.255.50.1
 network 10.50.250.0 0.0.0.3 area 0
!
-------------------------
Device ID: CORE-SW1.corp.local
IP address: 10.50.99.1
Platform: Arista DCS-7280SR3-48YC8
Interface: GigabitEthernet0/0/0,  Port ID (outgoing port): Ethernet49/1

# --- DEVICE: CORE-SW1 (Arista EOS) ---
hostname CORE-SW1
Hardware: Arista DCS-7280SR3-48YC8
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
interface Ethernet49/1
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
 switchport access vlan 10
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
   interfaces:[{name:'ge-0/0/1',ip:'10.80.250.1',mask:'255.255.255.252',mode:'routed'}],
   neighbors:[
    {localPort:'ge-0/0/1',remoteDevice:'CORE-SW1',remotePort:'1/1/49',protocol:'lldp'},
    {localPort:'ge-0/0/2',remoteDevice:'CORE-SW2',remotePort:'xe-0/2/0',protocol:'lldp'},
   ],
  },
  {
   name:'CORE-SW1',vendor:'aruba',model:'CX-8325',role:'core-switch',mgmtIp:'10.80.99.2',
   vlans:{'10':'CORP','20':'SERVERS','30':'WIFI','99':'MGMT'},
   interfaces:[
    {name:'Vlan10',ip:'10.80.10.2',mask:'255.255.255.0'},
    {name:'Vlan20',ip:'10.80.20.2',mask:'255.255.255.0'},
    {name:'Vlan99',ip:'10.80.99.2',mask:'255.255.255.0'},
    {name:'1/1/49',ip:'10.80.250.2',mask:'255.255.255.252',mode:'routed'},
    {name:'1/1/1',mode:'trunk',allowedVlans:[10,20,30,99]},
   ],
   neighbors:[
    {localPort:'1/1/2',remoteDevice:'CORE-SW2',remotePort:'xe-0/2/1',protocol:'lldp'},
    {localPort:'1/1/1',remoteDevice:'ACC-FL1',remotePort:'Te1/1/1',protocol:'lldp'},
   ],
  },
  {
   name:'CORE-SW2',vendor:'juniper',model:'EX4400-48P',role:'core-switch',mgmtIp:'10.80.99.3',
   vlans:{'10':'CORP','20':'SERVERS','30':'WIFI','99':'MGMT'},
   interfaces:[
    {name:'Vlan10',ip:'10.80.10.3',mask:'255.255.255.0'},
    {name:'Vlan20',ip:'10.80.20.3',mask:'255.255.255.0'},
    {name:'Vlan99',ip:'10.80.99.3',mask:'255.255.255.0'},
   ],
   neighbors:[
    {localPort:'xe-0/2/2',remoteDevice:'ACC-FL2',remotePort:'Ethernet49',protocol:'lldp'},
   ],
  },
  {
   name:'ACC-FL1',vendor:'cisco',model:'C9300-48P',role:'switch',mgmtIp:'10.80.99.11',
   vlans:{'10':'CORP','30':'WIFI','99':'MGMT'},
   interfaces:[{name:'Vlan99',ip:'10.80.99.11',mask:'255.255.255.0'}],
   neighbors:[{localPort:'Gi1/0/1',remoteDevice:'DB-SRV1',remotePort:'eth0',remotePlatform:'Dell Server',remoteIp:'10.80.20.10',protocol:'lldp'}],
  },
  {
   name:'ACC-FL2',vendor:'arista',model:'CCS-720XP-48ZC2',role:'switch',mgmtIp:'10.80.99.12',
   vlans:{'10':'CORP','30':'WIFI','99':'MGMT'},
   interfaces:[{name:'Vlan99',ip:'10.80.99.12',mask:'255.255.255.0'}],
   neighbors:[{localPort:'Ethernet1',remoteDevice:'AP-FLOOR2',remotePort:'eth0',remotePlatform:'Cisco CW9166I AP',remoteIp:'10.80.30.20',protocol:'lldp'}],
  },
 ],
},null,2);
