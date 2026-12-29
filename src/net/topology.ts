import {patchPartner,ocsPartner} from '../panels.ts';
import {portTitle,portDisplayName} from '../portNames.ts';
import {cassetteInfo,isMpoAdapter,mpoPartner,remapLane,trunkType,evaluatePath,type FiberPathReport} from './fiberPath.ts';
import {portUse} from '../portUse.ts';
import {cableLength as sharedCableLength} from '../path/lengths.ts';
/* Board → simulation topology: logical links (through passive patch panels and stack backplanes),
   L3 interfaces, per-VLAN spanning tree, Layer 2 frame delivery, OSPF/BGP and the routing table.
   Everything here is a pure function of the board (memoised by fingerprint); mutable runtime
   state (MAC/ARP caches) is passed in by the engine. */
import type {Board,Device} from '../board.ts';
import {at,ports as basePorts} from '../board.ts';
import {BREAKOUT,breakoutHead,cableLegRate,isSerialCable,serialDce} from '../cabling.ts';
import {computeBgp,type BgpSession,type BgpPrefix} from './bgp.ts';
import {computeLdp,lspTo,vrfBase,vrfOspf,vpnExchange,pickBest,vrfsOf,type VpnState,type VrfNode} from './l3vpn.ts';
import {breakoutPortName} from '../references.ts';
/* Breakout heads: a QSFP head port carrying a breakout cable becomes one interface per lane ('Fo45/1' … 'Fo45/4');
   the active lane map is set per board (buildCtx / deliver) so every port walk below sees the lanes. */
let LANES=new Map<string,Map<string,string[]>>();
/** device|head port → breakout leg rate (Gb/s) of the cable fitted there */
let LANE_RATE=new Map<string,number>();
const laneCache=new WeakMap<Board,Map<string,Map<string,string[]>>>();
/* per board revision: the lane map depends only on the cables, the devices' hardware (cassette kind) and their ports */
const laneRev=new WeakMap<readonly unknown[],{devices:readonly unknown[];m:Map<string,Map<string,string[]>>}>();
export function breakoutLanes(b:Board):Map<string,Map<string,string[]>>{const h=laneRev.get(b.cables);if(h&&h.devices===b.devices)return h.m;const m=breakoutLanesRaw(b);laneRev.set(b.cables,{devices:b.devices,m});return m;}
function breakoutLanesRaw(b:Board):Map<string,Map<string,string[]>>{const m=new Map<string,Map<string,string[]>>();
 for(const c of b.cables){const bo=c.type?BREAKOUT[c.type]:undefined;if(!bo)continue;const h=breakoutHead(b,c);if(!h)continue;let dm=m.get(h.device);if(!dm)m.set(h.device,dm=new Map());
  dm.set(h.port,Array.from({length:bo.legs},(_,i)=>`${h.port}/${i+1}`));LANE_RATE.set(h.device+'|'+h.port,cableLegRate(b,c)??bo.legRate);}
 // a parallel optic (SR4/DR4/SR8) whose MPO trunk lands on a breakout cassette's rear: each lane is its own interface
 const byId=new Map(b.devices.map(x=>[x.id,x] as [string,Device]));
 for(const c of b.cables){for(const [h,o] of [[c.a,c.b],[c.b,c.a]] as const){if(!/^Mpo\d+$/.test(o.port))continue;const hd=byId.get(h.device),od=byId.get(o.device);if(!hd||!od||hd.kind==='patch'||od.kind!=='patch')continue;
  const use=portUse(b,h),n=use&&use!=='whole'?use.legs:!isMpoAdapter(od)&&cassetteInfo(od)?.breakoutLanes;if(!n)continue;let dm=m.get(hd.id);if(!dm)m.set(hd.id,dm=new Map());dm.set(h.port,Array.from({length:n},(_,i)=>`${h.port}/${i+1}`));
  LANE_RATE.set(hd.id+'|'+h.port,use&&use!=='whole'?use.leg:Math.round(portSpeed(hd,h.port)/n/1000));}} /* the module decides: a 40G SR4 has 10G lanes, also in a 100G cage */
 laneCache.set(b,m);return m;}
const useLanes=(b:Board)=>{LANES=breakoutLanes(b);};
/** Ports of a device with breakout heads expanded into their lane interfaces. */
export function ports(d:Pick<Device,'id'|'kind'|'modelKey'|'reference'>):readonly string[]{const dm=LANES.get((d as Device).id);const base=basePorts(d);if(!dm)return base;return base.flatMap(p=>dm.get(p)??[p]);}
export function portsWithLanes(b:Board,d:Device):readonly string[]{useLanes(b);return ports(d);}
import {linkDetail,deviceOnline,withBoardCache,setFibrePathHook,boardScope,withScope} from '../hardware.ts';
import {portProfile} from '../switching.ts';

import {macFor,portMaxRate,boardCopperRate,noteDevices} from '../portTelemetry.ts';
import {realPortName} from '../references.ts';
import type {PduKind,RouteEntry,SimEvent,StpPortRole,StpResult} from './types.ts';
import {isIp,ip2n,n2ip,netOf,sameNet,wildcardMatch,maskLen,defaultMask} from './ip.ts';
import {type7Decode,flavorOf as cliFlavor} from '../cli/common.ts';
import {runRip,runEigrp,eigrpIfDefaults} from './dv.ts';
import {runIsis,computeBfdNeighbors,type IsisResult} from './isis.ts';
export {computeBfdNeighbors};
import {headers,type Pdu} from './pdu.ts';
import {limitsOf,poePlan,copperCap,specVersion,type PoeGrant} from './limits.ts';
import {linkPhys,copperLength as physCopper,thermalIssues,powerIssues,isDirty,type PhysIssue} from './phys.ts';
import {faultOn,faultsOf} from './faults.ts';
import {specFor} from '../specs/index.ts';
import {rssiAt,wallsOf} from '../world/infra.ts';
import {scopeMemo,scopePeek,setRunKeyHook} from '../hardware.ts';
import {dtpResolve} from './dtp.ts';
import {ipsecOf,wgOf,ipsecMatch,wgMatch} from './vpn.ts';
import type {IpsecTunnel,HaCfg} from './types.ts';

export const BCAST='ff:ff:ff:ff:ff:ff';
export const HOST_KINDS=new Set(['workstation','server','ap','phone']);
/** Provider-owned gear (same rule as planner/guide providerOwned, plus devices in an ISP site): never given configuration or hardening advice. */
export const providerOwned=(d:Device,b?:Board)=>/^(ISP|MPLS-PE|INET\b)/.test(d.name)||/carrier|internet/i.test(d.name)||!!(b&&d.site&&b.sites?.some(s=>s.id===d.site&&s.kind==='isp'));
export const isHostDev=(d:Device)=>HOST_KINDS.has(d.kind);
export type Flavor='ios'|'iosxr'|'nxos'|'junos'|'eos'|'sonic'|'ciena'|'f5'|'netcloud'|'routeros'|'host';
/** Vendor OS by model (mirrors src/cli flavorOf). */
export function flavorOf(d:Device):Flavor{const m=String(d.modelKey??''),r=String(d.reference??'');
 if(/^(wedge|minipack|backpack)/.test(m))return 'sonic';if(/^(asr-?9\d+|cisco-88\d+)/i.test(m))return 'iosxr';if(/^(ciena-(8112|waveserver|rls)|polatis-7000)/i.test(m))return 'ciena';
 if(/^f5-r\d+/i.test(m))return 'f5';if(/^cradlepoint-/i.test(m))return 'netcloud';if(/^mikrotik-/i.test(m))return 'routeros';
 if(r.startsWith('nexus')||/^(n9k|nexus)/.test(m))return 'nxos';
 if(r.startsWith('qfx')||/^(ex|qfx|mx|srx|ptx)\d/.test(m))return 'junos';if(/7368|arista|^dcs-/.test(m))return 'eos';
 return d.kind==='switch'||d.kind==='router'||d.kind==='firewall'?'ios':'host';}
/** SONiC, Junos, Ciena SAOS and NX-OS route natively; IOS/EOS switches need `ip routing`. */
export const isRouterDev=(d:Device)=>d.kind==='router'||d.kind==='firewall'||(d.kind==='switch'&&(!!d.net?.ipRouting||['sonic','ciena','junos','nxos'].includes(flavorOf(d))));
export const pk=(id:string,p:string)=>id+'|'+p;
export const MAX_PATHS=4;
/** BGP maximum-paths: configured value, else 64 on fabric switches (Spectrum/Nexus/Arista/FBOSS fabrics run wide ECMP), else 4. */
export const bgpMaxPaths=(d:Device)=>(d.net?.bgp as {maxPaths?:number}|undefined)?.maxPaths??(d.modelKey?.startsWith('arista-')?1 /* EOS 4.37 manual: the default is one route */:d.kind==='switch'?64:MAX_PATHS);
const mergeHops=(a:Adj[],b:Adj[])=>{const m=[...a];for(const x of b)if(!m.some(y=>y.nbr.key===x.nbr.key))m.push(x);return m.sort((x,y)=>ip2n(x.nbr.ip!)-ip2n(y.nbr.ip!)).slice(0,MAX_PATHS);};

export type Ep={dev:Device;port:string};
export type Link={/** cassette-path evaluation (polarity, reach, loss) when the run crosses MPO cassettes */fiber?:FiberPathReport;id:string;cables:string[];a:Ep;b:Ep;up:boolean;reason:string;speed:number;stack:boolean;/** surviving share of line rate (CRC retransmits, collisions, throttling) */eff?:number;wifi?:{ssid:string;vlan:number};members?:{a:string;b:string;cable:string;aDev?:Device;bDev?:Device;speed?:number;eff?:number}[];channel?:number};
export type MlagInfo={peer:string;domain:string;formed:boolean;primary:boolean;dualPrimary:boolean;peerLinkPorts:Set<string>;mlagPorts:Set<string>};
export type Chan={dev:string;id:number;protocol:'LACP'|'PAgP'|'none';members:{port:string;state:'P'|'I'|'s'|'D'|'H';why?:string}[];layer:'L2'|'L3';up:boolean;peer?:string};
export type L3If={/** HSRP/VRRP virtual interface: its group, the real interface and the election key */fhrp?:{group:string;iface:string;key:string};/** PPP point-to-point peer address (Dialer / Virtual-Access) */pppPeer?:string;key:string;dev:Device;name:string;kind:'nic'|'phys'|'sub'|'svi'|'loop'|'tun';port?:string;vlan?:number;ip?:string;mask?:string;mac:string;up:boolean;admin:boolean;speed:number;cost?:number;helper?:string[];method:'manual'|'DHCP'|'unset';vip?:boolean;/** VRF the interface belongs to (management = OOB mgmt0) — absent: global table */vrf?:string};
export type StpState={role:StpPortRole['role'];state:StpPortRole['state'];cost:number;reason?:string};
export type Adj={me:L3If;nbr:L3If;area:number;state:'FULL'|'2WAY';role:'DR'|'BDR'|'DROTHER'|'-';myRole:'DR'|'BDR'|'DROTHER'|'-';dr:string;bdr:string;priority:number};
export type Vtep={peer:Device;vni:number;vlan:number;remoteVlan:number;src:string;dst:string;mtu:number};
export type Ctx={/** Integrated IS-IS state */isis?:IsisResult;/** PPPoE sessions per client device */pppoe?:Map<string,{iface:string;dialer:string;state:'UP'|'PADI'|'AUTH-FAIL'|'DOWN';ip?:string;peer?:string;server?:string;reason?:string}[]>;/** object tracking: device → track id → state */tracks?:Map<string,Map<string,{up:boolean;what:string;detail:string}>>;/** RIP database / neighbours and EIGRP neighbours / topology per router (DV engines) */rip?:import('./dv.ts').RipResult;eigrp?:Map<number,import('./dv.ts').EigrpResult>;/** merged incremental context: the independent component context that owns each device */partOf?:Map<string,Ctx>;/** routing-input signature (routers' configs, L3 interfaces, router-to-router L2 reachability); undefined = not incremental */l3sig?:string;/** cables of a run whose light goes nowhere (unpatched far position) → reason */deadRuns?:Map<string,string>;/** control-plane CPU per device (storms) */cpu?:Map<string,{pct:number;pps:number;reason:string}>;/** MLAG pair state per member switch */mlag?:Map<string,MlagInfo>;/** VXLAN: per VTEP, the remote VTEPs sharing a VNI over a reachable underlay */vteps?:Map<string,Vtep[]>;b:Board;links:Link[];peer:Map<string,{link:Link;peer:Ep}>;stackPorts:Map<string,string[]>;ifs:Map<string,L3If[]>;macOwners:Map<string,L3If[]>;
 stp:Map<string,StpState>;stpRes:StpResult;vlans:number[];adj:Map<string,Adj[]>;rid:Map<string,string>;rib:Map<string,RouteEntry[]>;bgpUp:Map<string,string[]>;topo:string;sig:string;errDisabled:Set<string>;channels:Chan[];memberUp:Map<string,boolean>;bgpTable?:Map<string,BgpPrefix[]>;/** IGMP snooping filter: allowed egress ports for a multicast MAC in a VLAN (undefined = flood) */l2mcast?:(d:Device,vlan:number,mac:string)=>Set<string>|undefined;/** VRF / MPLS L3VPN state (vpn.ts) */vpn?:import('./l3vpn.ts').VpnState;bgpInfo:Map<string,{peer:string;remoteAs:number;state:'Established'|'Active'|'Idle';peerRouterId:string;pfxRcd:number;pfxSent:number}[]>;pvidMismatch:{dev:string;port:string;native:number;peer:string;peerPort:string;peerNative:number}[];poe:PoeGrant[];phys:PhysIssue[];ribOverflow:Map<string,{limit:number;dropped:RouteEntry[]}>;stpOverflow:Map<string,number[]>};

/** Interface name as IOS/host CLIs print it; faceplate names with prose fall back to Cisco-style names. */
/** Voice VLAN a phone on this port uses: `switchport voice vlan` (or equivalent), else the LLDP-MED network policy the
    switch advertises (Fortinet lldp-profile med-network-policy, Cisco network-policy, Aruba voice VLAN) on an access port with LLDP on. */
export function voiceOf(d:Device,p:string):number|undefined{const c=d.net?.ifaces?.[p];if(c?.voiceVlan)return c.voiceVlan;const med=(d.net as {lldpMed?:{voiceVlan?:number}}|undefined)?.lldpMed;
 const lc=c?.lldp as boolean|{tx?:boolean;rx?:boolean}|undefined,off=lc===false||(typeof lc==='object'&&(lc.tx===false||lc.rx===false));
 if(!med?.voiceVlan||off||(d.net as {lldp?:boolean;lldpRun?:boolean}).lldp===false||(d.net as {lldpRun?:boolean}).lldpRun===false)return;return portProfile(d,p).mode==='access'?med.voiceVlan:undefined;}
export function ifName(d:Device,port:string):string{
 const lm=/^(\w+)\/(\d)$/.exec(port);if(lm&&BREAKOUT_LANE_OK(d,lm[1]))return breakoutPortName(d,lm[1],Number(lm[2]),LANE_RATE.get(d.id+'|'+lm[1]));
 const k=STACK_NO.get(d.id);if(k&&k>1)return ifNameRaw(d,port).replace(/^(\w+?Ethernet|TwentyFiveGigE|HundredGigE)1\//,`$1${k}/`);
 return ifNameRaw(d,port);
}
const BREAKOUT_LANE_OK=(d:Device,head:string)=>basePorts(d).includes(head);
let STACK_NO=new Map<string,number>(),STACK_MASTER=new Map<string,string>();
const stackKey=(d:Device)=>STACK_MASTER.get(d.id)??d.id;
function ifNameRaw(d:Device,port:string):string{
 if(port==='WLAN')return d.kind==='workstation'?'Wi-Fi':'wlan0';
 if(d.kind==='phone')return port==='Cu2'?'Port 2':'Port 1'; /* Cisco IP phones identify their SW / PC jacks as Port 1 / Port 2 in CDP/LLDP (Port ID) */
 let n='';try{n=realPortName(d,port);}catch{n='';}
 if(n&&n.includes(' · '))n=n.split(' · ')[0]; /* jack label: the CLI name is the part before ' · ' (Serial0/1/0 · Smart Serial …) */
 if(n&&!/[\s·()]/.test(n))return n;
 const i=Number(port.slice(2))||1;
 if(d.kind==='switch')return port.startsWith('Fo')?`TenGigabitEthernet1/1/${i}`:`GigabitEthernet1/0/${i}`;
 if(d.kind==='router')return port.startsWith('Fo')?`TenGigabitEthernet0/0/${i+3}`:`GigabitEthernet0/0/${i-1}`;
 return n||portDisplayName(d,port,'cli'); /* never an internal slot id in a message */
}
export const shortIf=(n:string)=>n.replace(/^GigabitEthernet/,'Gi').replace(/^TenGigabitEthernet/,'Te').replace(/^FastEthernet/,'Fa').replace(/^Ethernet/,'Eth').replace(/^Loopback/,'Lo').replace(/^Port-channel/,'Po');

export function hostAddressOf(d:Device):{ip?:string;mask?:string;gateway?:string;dns?:string;mode:'static'|'dhcp'|'unset'}{
 const h=d.net?.host,l=d.net?.lease;
 if(h?.mode==='static')return {ip:isIp(h.ip)?h.ip:undefined,mask:isIp(h.mask)?h.mask:isIp(h.ip)?defaultMask(h.ip):undefined,gateway:h.gateway,dns:h.dns,mode:'static'};
 if(h?.mode==='dhcp'||l){if(l&&isIp(l.ip))return {ip:l.ip,mask:l.mask,gateway:l.gateway,dns:l.dns,mode:'dhcp'};return {mode:'dhcp'};}
 return {mode:'unset'};
}

const portSpeed=(d:Device,p:string)=>{const s=d.net?.ifaces?.[p]?.speed;if(s&&s!=='auto')return Number(s);const ov=limitsOf(d).portSpeedMax?.[p];if(ov)return ov;try{return portMaxRate(d,p)||1000;}catch{return 1000;}};
export const isL2Port=(d:Device,p:string)=>{if(d.kind!=='switch'||p.startsWith('Stack:')||p==='Mgmt0')return false; /* the OOB management port is a routed host port, never switched */const c=d.net?.ifaces?.[p];if(c?.routed)return false;
 // Junos (family inet), SONiC, SAOS and NX-OS: an addressed port with no switchport profile is a routed port.
 if(c?.ip&&!d.portProfiles?.[p]&&['sonic','ciena','junos','nxos'].includes(flavorOf(d)))return false;return true;};
export const nativeOf=(d:Device,p:string)=>d.net?.ifaces?.[p]?.nativeVlan??1;
/** The VLAN an AP treats as untagged: configured, else what its switch port sends untagged (APs learn their management VLAN
    untagged; an SSID mapped to that VLAN is bridged untagged). */
export function apNative(c:Ctx,d:Device):number{const cfg=d.net?.ifaces?.Cu1?.nativeVlan;if(cfg!==undefined)return cfg;const up=ports(d).find(p=>c.peer.get(pk(d.id,p))?.link.up)??'Cu1';const pe=c.peer.get(pk(d.id,up));
 if(!pe||pe.peer.dev.kind!=='switch'||!isL2Port(pe.peer.dev,pe.peer.port))return 1;const pr=portProfile(pe.peer.dev,pe.peer.port);return pr.mode==='access'?pr.vlan:nativeOf(pe.peer.dev,pe.peer.port);}
// ------------------------------------------------------------------ VLAN database (one rule for engine, doctor and CLI)
/** The switch's VLAN database: VLAN 1, the configured `net.vlans`, plus every access / voice VLAN assigned to a port —
    `switchport access vlan N` creates VLAN N (IOS: "% Access VLAN does not exist. Creating vlan N"), so a port assignment
    is never silently inactive. Exceptions, as on real switches: a VLAN deleted with `no vlan N` (`net.vlansRemoved`) stays
    deleted while ports still point at it, and a VTP client cannot create VLANs (its ports wait for the server's database).
    VTP-propagated databases are layered on top by the engine (vtpOf). `auto` marks VLANs created by assignment. */
export type VlanDbEntry={name:string;auto:boolean};
export function vlanDatabase(d:Device):Map<number,VlanDbEntry>{const m=new Map<number,VlanDbEntry>([[1,{name:'default',auto:false}]]);
 const n=d.net;for(const [k,v] of Object.entries(n?.vlans??{})){const id=Number(k);if(id>=1&&id<=4094)m.set(id,{name:v||`VLAN${k.padStart(4,'0')}`,auto:false});}
 const removed=new Set((n as {vlansRemoved?:number[]}|undefined)?.vlansRemoved??[]),client=n?.vtp?.mode==='client';
 if(!client&&d.kind==='switch')for(const p of basePorts(d)){if(!isL2Port(d,p))continue;const pr=portProfile(d,p);const vs=pr.mode==='access'?[pr.vlan,voiceOf(d,p)]:[];
  for(const v of vs)if(v&&!m.has(v)&&!removed.has(v)&&v<=4094&&!(v>=1002&&v<=1005))m.set(v,{name:`VLAN${String(v).padStart(4,'0')}`,auto:true});}
 return new Map([...m].sort((a,b)=>a[0]-b[0]));}
/** Is VLAN `v` — assigned to one of this switch's access ports — in its database? (the fast form of vlanDatabase(d).has(v) for an assigned VLAN) */
export function vlanInDb(d:Device,v:number):boolean{if(d.kind!=='switch'||v===1)return true;const n=d.net;if(n?.vlans?.[String(v)]!==undefined)return true;
 if(n?.vtp?.mode==='client')return true; /* a VTP client's database is the server's: checked against vtpOf where the context is known */
 return !((n as {vlansRemoved?:number[]}|undefined)?.vlansRemoved?.includes(v));}
/** Tag a switch port puts on a frame of `vlan`; undefined = the port does not carry it. */
export function egressTag(d:Device,p:string,vlan:number):number|null|undefined{
 const pr=portProfile(d,p);
 if(pr.mode==='access'){if(!vlanInDb(d,vlan))return undefined; /* access port in a VLAN missing from the database: inactive */return pr.vlan===vlan?null:voiceOf(d,p)===vlan?vlan:undefined;}
 if(!pr.allowed.includes(vlan))return undefined;
 return vlan===nativeOf(d,p)?null:vlan;
}
/** VLAN an arriving frame is classified into; string = drop reason. */
// ------------------------------------------------------------------ VTP
/* VTP over trunks between switches: servers and clients of one domain (and password) converge on the database with the
   highest configuration revision — a client or a server plugged in with a higher revision overwrites the domain, the
   classic VLAN wipe. Transparent switches keep their own database and relay adverts (v2: any domain; v1: own domain).
   A switch with no domain joins the first domain it hears. Equal revisions with different contents do not sync. */
export type VtpRes={domain?:string;revision:number;vlans:Record<string,string>;updater?:string;problem?:string};
const vtpMemo=new WeakMap<Ctx,Map<string,VtpRes>>();
export function vtpOf(c:Ctx):Map<string,VtpRes>{let out=vtpMemo.get(c);if(out)return out;out=new Map();vtpMemo.set(c,out);
 /* a switch without VTP configuration runs the factory default: server mode, null domain, revision 0 — it joins the first domain it hears and takes its VLANs */
 if(!c.b.devices.some(d=>d.kind==='switch'&&d.net?.vtp))return out;
 const vcfg=(d:Device)=>d.net?.vtp??{mode:'server' as const,revision:0};
 const sws=c.b.devices.filter(d=>d.kind==='switch'&&deviceOnline(d));
 const nb=new Map<string,Device[]>();for(const l of c.links){if(!l.up||l.stack)continue;const a=l.a.dev,z=l.b.dev;if(a.kind!=='switch'||z.kind!=='switch')continue;
  if(!isL2Port(a,l.a.port)||!isL2Port(z,l.b.port)||portProfile(a,l.a.port).mode!=='trunk'||portProfile(z,l.b.port).mode!=='trunk')continue;
  nb.set(a.id,[...(nb.get(a.id)??[]),z]);nb.set(z.id,[...(nb.get(z.id)??[]),a]);}
 const mode=(d:Device)=>vcfg(d).mode,dom=new Map<string,string|undefined>(sws.map(d=>[d.id,vcfg(d).domain||undefined]));
 for(let i=0;i<sws.length;i++)for(const d of sws){if(dom.get(d.id)||mode(d)==='transparent'||mode(d)==='off')continue;const n=(nb.get(d.id)??[]).find(x=>dom.get(x.id)&&mode(x)!=='off');if(n)dom.set(d.id,dom.get(n.id));} /* null domain adopts the first domain heard */
 const own=(d:Device)=>({domain:dom.get(d.id),revision:vcfg(d).revision??0,vlans:{...(d.net!.vlans??{})}});
 const seen=new Set<string>();
 for(const s0 of sws){if(seen.has(s0.id)||!['server','client'].includes(mode(s0)))continue;const D=dom.get(s0.id),pw=vcfg(s0).password??'';
  const grp:Device[]=[];const q=[s0];const vis=new Set([s0.id]);
  while(q.length){const x=q.shift()!;if(['server','client'].includes(mode(x))&&dom.get(x.id)===D){if((vcfg(x).password??'')!==pw){out.set(x.id,{...own(x),problem:'MD5 digest checksum mismatch (VTP password differs): advertisements ignored'});continue;}grp.push(x);seen.add(x.id);}
   else if(mode(x)==='transparent'&&!(vcfg(x).version!==2&&dom.get(x.id)!==D)){/* relays */}else if(x!==s0)continue;
   for(const n of nb.get(x.id)??[])if(!vis.has(n.id)&&mode(n)!=='off'){vis.add(n.id);q.push(n);}}
  const best=grp.reduce((m,x)=>(vcfg(x).revision??0)>(vcfg(m).revision??0)?x:m,grp[0]);const br=vcfg(best).revision??0;
  for(const x of grp){const r=vcfg(x).revision??0;if(r<br)out.set(x.id,{domain:D,revision:br,vlans:{...(best.net!.vlans??{})},updater:best.name});else out.set(x.id,{...own(x),...(x!==best&&JSON.stringify(x.net!.vlans??{})!==JSON.stringify(best.net!.vlans??{})?{problem:'same configuration revision, different VLANs: no synchronisation'}:{})});}}
 for(const d of sws)if(!out.has(d.id))out.set(d.id,own(d));
 return out;}
/** PortFast (per port, or `spanning-tree portfast default` on access ports) and BPDU guard (per port, or `bpduguard default` on PortFast ports) */
export const portfastOn=(d:Device,p:string)=>{const ic=d.net?.ifaces?.[p];if(ic?.portfast!==undefined)return !!ic.portfast;return !!d.net?.stpDefaults?.portfast&&portProfile(d,p).mode==='access';};
export const bpduGuardOn=(d:Device,p:string)=>{const ic=d.net?.ifaces?.[p];if(ic?.bpduguard!==undefined)return !!ic.bpduguard;return !!d.net?.stpDefaults?.bpduguard&&portfastOn(d,p);};
/** MST: instance carrying a VLAN (0 = IST) */
export const mstInstance=(d:Device,v:number)=>{const m=d.net?.mst;if(!m)return 0;for(const [k,vs] of Object.entries(m.instances??{}))if(vs.includes(v))return Number(k);return 0;};
/** MST bridge: `spanning-tree mode mst(p)`, or EOS / AOS-CX with no mode — both default to MSTP, as their show / running-config
    print it (checker F3; HANDOFF task 7). On an MST bridge `spanning-tree vlan(-id) N priority` is stored but has no effect: only MST
    instance priorities count. */
export const stpIsMst=(d:Device)=>{const m=d.net?.stp?.mode as string|undefined;if(m==='mst'||m==='mstp')return true;if(m!==undefined)return false;const f=cliFlavor(d);return f==='eos'||f==='aruba';};
/** Bridge priority (without the sys-id-ext) a switch sends for VLAN v: its MST instance's priority on MST bridges (`inst` forces one,
    e.g. the IST at a region boundary), else the per-VLAN PVST priority. The one rule the STP election, show and the Doctor use. */
/** Junos: does some Junos switch on the board run VSTP for VLAN v? A switch running only RSTP takes no part in that VLAN's election
    (its RSTP BPDUs belong to the CST), so its RSTP bridge priority does not count there (B3 checker rounds 1-2) */
export const junosVstpVlan=(b:{devices:Device[]},v:number)=>b.devices.some(s=>s.kind==='switch'&&cliFlavor(s)==='junos'&&s.net?.stpVlan?.[String(v)]!==undefined);
/* `b` (the board) lets the Junos RSTP-only rule apply: the election always passes it, and so do the displays that must agree with it */
export function stpPriority(d:Device,v:number,inst?:number,b?:{devices:Device[]}):{mst:boolean;inst:number;prio:number}{const n=d.net;
 if(stpIsMst(d)){const i=inst??mstInstance(d,v);return {mst:true,inst:i,prio:n?.mst?.priority?.[String(i)]??(i===0?n?.stp?.priority:undefined)??32768};}
 const pv=n?.stpVlan?.[String(v)];if(pv===undefined&&b&&cliFlavor(d)==='junos'&&junosVstpVlan(b,v))return {mst:false,inst:v,prio:32768};
 return {mst:false,inst:v,prio:pv??n?.stp?.priority??32768};}
export const mstRegion=(d:Device)=>{const m=d.net?.mst;return JSON.stringify([m?.name??'',m?.revision??0,Object.entries(m?.instances??{}).sort()]);};
export function classify(d:Device,p:string,tag:number|null):number|string{
 const pr=portProfile(d,p);
 if(pr.mode==='access'){const vv=voiceOf(d,p);if((tag===null||tag===pr.vlan)&&!vlanInDb(d,pr.vlan))return `VLAN ${pr.vlan} is not in ${d.name}'s VLAN database${(d.net as {vlansRemoved?:number[]}|undefined)?.vlansRemoved?.includes(pr.vlan)?' (deleted with no vlan)':d.net?.vtp?.mode==='client'?' (VTP client: the server has not created it)':''} — access port inactive`;return tag===null||tag===pr.vlan?pr.vlan:tag===vv?vv:`802.1Q-tagged frame (VLAN ${tag}) received on access port in VLAN ${pr.vlan}${vv?` (voice VLAN ${vv})`:''}`;}
 const nat=nativeOf(d,p);
 if(tag===null)return pr.allowed.includes(nat)?nat:`untagged frame: native VLAN ${nat} is not in the trunk allowed list`;
 return pr.allowed.includes(tag)?tag:`trunk does not allow VLAN ${tag}`;
}
const carries=(d:Device,p:string,v:number)=>egressTag(d,p,v)!==undefined;
/** VLANs an L2 port could carry — a superset of those where carries() is true (access VLAN + voice VLAN, or the trunk allowed list) */
const carryCand=(d:Device,p:string):number[]=>{const pr=portProfile(d,p);if(pr.mode==='access'){const vv=voiceOf(d,p);return vv!==undefined&&vv!==pr.vlan?[pr.vlan,vv]:[pr.vlan];}return pr.allowed;};
const stpCost=(speed:number)=>speed>=20000?1:speed>=10000?2:speed>=1000?4:speed>=100?19:100;
export const ospfCostOf=(i:L3If)=>i.cost??Math.max(1,Math.floor(((i.dev.net?.ospf as {refBw?:number}|undefined)?.refBw??100)/Math.max(1,i.speed))); // auto-cost reference-bandwidth (Mb/s)

/** Hardware agent hooks (Device.hw, read defensively): all PSUs failed → device down; a removed module takes its ports down. */
export function hwDown(d:Device,port:string):string{const hw=(d as unknown as {hw?:{modules?:{slot?:string;id?:string;removed?:boolean;present?:boolean;ports?:string[]}[]}}).hw;if(!hw)return '';
 // PSU health is applied by hardware.ts deviceOnline()/linkDetail(); only modules listing their ports are handled here.
 const m=hw.modules?.find(x=>(x.removed||x.present===false)&&x.ports?.includes(port));return m?`${portTitle(d,port)} has no carrier (module ${m.slot??m.id??''} removed).`:'';}
/** Wi-Fi association: a client with net.wifi joins a powered AP broadcasting that SSID (PSK checked for WPA2/WPA3).
   Clients spread across APs with the same SSID (fewest clients first), like band/load steering. */
export type WifiAssoc={client:Device;ssid:string;ap?:Device;vlan?:number;security?:string;reason:string;/** RF (sited clients only) */rssi?:number;band?:'2.4'|'5';rateMbps?:number};
/** A device that radiates Wi-Fi: an AP, or a gateway with built-in radios in its datasheet (UniFi UDR7 / Express 7…). */
export const hasRadio=(d:Device)=>d.kind==='ap'||((d.kind==='router'||d.kind==='firewall')&&!!(specFor(d) as {wireless?:unknown}|undefined)?.wireless);
/** The gateway interface an SSID's VLAN lands on: dot1Q sub/SVI for that VLAN, else the inside/LAN interface. */
export function gwIfFor(c:Ctx,d:Device,vlan?:number):L3If|undefined{const own=(c.ifs.get(d.id)??[]).filter(i=>i.ip&&i.kind!=='loop');
 return own.find(i=>(i.kind==='sub'||i.kind==='svi')&&i.vlan===vlan)??own.find(i=>i.kind==='phys'&&(d.net?.ifaces?.[i.port??''] as {nat?:string}|undefined)?.nat==='inside')??own.find(i=>i.kind==='phys'&&(d.net?.dhcpPools??[]).some(p=>isIp(p.network)&&sameNet(i.ip!,p.network,p.mask)))??own.find(i=>i.kind==='phys'&&(d.net?.ifaces?.[i.port??''] as {nat?:string}|undefined)?.nat!=='outside');}
/** DFS channels (radar detection, 60 s channel availability check). */
export const isDfs=(ch?:number)=>ch!==undefined&&ch>=52&&ch<=144;
const apFloor=(b:Board,d:Device)=>{const st=b.sites?.find(x=>x.id===d.site);return st?.zones?.find(z=>z.id===d.zone)?.floor??1;};
/** PHY rate for a 2×2 client by RSSI (80 MHz on 5 GHz, 20 MHz on 2.4 GHz). */
export const rateFor=(rssi:number,band:'2.4'|'5')=>band==='5'?(rssi>=-55?1200:rssi>=-62?866:rssi>=-67?600:rssi>=-72?300:rssi>=-78?150:54):(rssi>=-60?287:rssi>=-70?144:rssi>=-78?72:24);
export type RfPick={ap?:Device;rssi:number;band:'2.4'|'5';rate:number;reason:string;sticky?:boolean};
/** Best AP for a sited client by RSSI: 5 GHz when band steering applies and the signal is ≥ −70 dBm; a client stays on its
    current AP until it drops below −75 dBm (−70 with 802.11k/v assistance); 5 GHz is unavailable on an AP in a DFS CAC. */
/** Port-channel load-balance policy: configured (`port-channel load-balance …`, Linux xmit_hash_policy) or the platform default. */
export type LagHash='src-mac'|'dst-mac'|'src-dst-mac'|'src-ip'|'dst-ip'|'src-dst-ip'|'src-dst-ip-l4port'|'src-dst-mixed-ip-port'|'layer2'|'layer2+3'|'layer3+4';
export function lagHashOf(d:Device):LagHash{const cfg=(d.net as {lagHash?:LagHash}|undefined)?.lagHash;if(cfg)return cfg;
 if(isHostDev(d))return ((d.net?.hostExtra?.bond as {xmitHashPolicy?:LagHash}|undefined)?.xmitHashPolicy)??'layer2';
 const f=flavorOf(d) as string;return f==='ios'?'src-dst-mixed-ip-port':f==='nxos'||f==='eos'||f==='junos'||f==='cumulus'||f==='fboss'||f==='sonic'?'src-dst-ip-l4port':'src-dst-ip';}
/** The bundle member a frame leaves on: hash of the policy's fields (MACs of this L2 segment, IPs, L4 ports) over the sender's
    local members — one flow always rides one member, so it can never exceed that member's speed. */
export function lagMember(l:Link,fromDev:Device,k:{srcMac:string;dstMac:string;srcIp:string;dstIp:string;proto:string;sport:number;dport:number}):number{
 const ms=l.members??[];const local=ms.map((m,i)=>({m,i})).filter(({m})=>(m.aDev??l.a.dev).id===fromDev.id||(m.bDev??l.b.dev).id===fromDev.id);if(!local.length)return 0;
 const h=lagHashOf(fromDev);const L4=h==='src-dst-ip-l4port'||h==='src-dst-mixed-ip-port'||h==='layer3+4';const L3=L4||/ip/.test(h)||h==='layer2+3';const L2=/mac/.test(h)||h==='layer2'||h==='layer2+3';
 const parts:string[]=[];if(L2)parts.push(h==='dst-mac'?'':k.srcMac,h==='src-mac'?'':k.dstMac);if(L3)parts.push(h==='dst-ip'?'':k.srcIp,h==='src-ip'?'':k.dstIp);if(L4&&k.proto!=='icmp')parts.push(k.proto,String(k.sport),String(k.dport));
 let x=0x811c9dc5;for(const ch of parts.join('|')){x^=ch.charCodeAt(0);x=Math.imul(x,16777619)>>>0;}x^=x>>>16;x=Math.imul(x,0x45d9f3b)>>>0;x^=x>>>16; // FNV-1a + avalanche
 return local[(x>>>0)%local.length].i;}
export function rfPick(b:Board,cl:Device,aps:Device[]):RfPick{const w=cl.net!.wifi!;const site=b.sites?.find(x=>x.id===cl.site);const walls=site?wallsOf(site):[];
 const P={x:cl.x,y:cl.y,floor:apFloor(b,cl)};const sig=(a:Device,band:'2.4'|'5')=>Math.round(rssiAt({x:a.x,y:a.y,floor:apFloor(b,a)},P,band,walls));
 const cand=aps.map(a=>{const ss=a.net!.ssids!.find(x=>x.name===w.ssid)! as {bandSteering?:boolean;rrm?:boolean;btm?:boolean};const r=a.net?.radio as {ch5?:number;cacUntil?:number}|undefined;const five=!(r?.cacUntil);
  const r5=five?sig(a,'5'):-120,r24=sig(a,'2.4');const band:'2.4'|'5'=r5>=-70&&ss.bandSteering!==false?'5':r5>=r24+8?'5':'2.4';const rssi=band==='5'?r5:r24;return {a,rssi,band,kv:!!(ss.rrm||ss.btm)};}).filter(x=>x.rssi>=-82);
 if(!cand.length){const best=Math.max(...aps.map(a=>sig(a,'2.4')),-120);return {rssi:best,band:'2.4',rate:0,reason:`out of range: best signal ${best} dBm on SSID "${w.ssid}" (needs about −82 dBm)`};}
 cand.sort((x,y)=>y.rssi-x.rssi);const cur=cand.find(x=>x.a.id===w.ap||x.a.name===w.ap);const thr=cur?.kv?-70:-75;
 const pick=cur&&cur.rssi>=thr?cur:cand[0];return {ap:pick.a,rssi:pick.rssi,band:pick.band,rate:rateFor(pick.rssi,pick.band),reason:'',sticky:!!cur&&pick===cur&&cur!==cand[0]};}
/** memoised on exactly its inputs: Wi-Fi clients, radios (incl. positions) and the sites they stand in (walls / floors) */
const WIFI_MEMO=new Map<string,{client:string;ap?:string;rest:Omit<WifiAssoc,'client'|'ap'>}[]>();
/** Wi-Fi associations, once per board cache scope (a guide pass asks per client) */
export function wifiAssociations(b:Board):WifiAssoc[]{return scopeMemo(b,'net:wifiAssoc',()=>wifiAssociations0(b));}
function wifiAssociations0(b:Board):WifiAssoc[]{const cl=b.devices.filter(d=>d.net?.wifi&&isHostDev(d)&&d.kind!=='ap');if(!cl.length)return [];
 const rad=b.devices.filter(d=>hasRadio(d)),sites=new Set([...cl,...rad].map(d=>d.site).filter((x):x is string=>!!x));
 const hasEnt=cl.some(c=>Boolean(c.net?.wifi?.user))||rad.some(a=>(a.net?.ssids??[]).some(s=>/enterprise/i.test(s.security)));
 const entKey=hasEnt?'|'+JSON.stringify(b.cables)+'|'+JSON.stringify(b.devices.map(d=>({id:d.id,p:deviceOnline(d),dis:d.disabled,ocs:(d.net as {ocsMap?:unknown}|undefined)?.ocsMap,h:d.net?.host,ifs:d.net?.ifaces,aaa:d.net?.services?.aaa,rad:(d.net?.services as {radius?:unknown}|undefined)?.radius}))):'';
 const key=JSON.stringify([...cl,...rad])+'|'+JSON.stringify((b.sites??[]).filter(x=>sites.has(x.id)))+entKey;
 const by=new Map(b.devices.map(d=>[d.id,d] as [string,Device]));const h=WIFI_MEMO.get(key);
 if(h)return h.map(x=>({...x.rest,client:by.get(x.client)!,...(x.ap?{ap:by.get(x.ap)}:{})} as WifiAssoc));
 const r=wifiAssociationsRaw(b);if(WIFI_MEMO.size>256)WIFI_MEMO.clear();WIFI_MEMO.set(key,r.map(({client,ap,...rest})=>({client:client.id,...(ap?{ap:ap.id}:{}),rest})));return r;}
function wifiAssociationsRaw(b:Board):WifiAssoc[]{
 const out:WifiAssoc[]=[],load=new Map<string,number>();
 for(const cl of [...b.devices].filter(d=>d.net?.wifi&&isHostDev(d)&&d.kind!=='ap').sort((x,y)=>x.id<y.id?-1:1)){const w=cl.net!.wifi!;
  if(!deviceOnline(cl)){out.push({client:cl,ssid:w.ssid,reason:`${cl.name} is powered off`});continue;}
  const aps=b.devices.filter(d=>hasRadio(d)&&deviceOnline(d)&&(d.net?.ssids??[]).some(s=>s.name===w.ssid)&&(cl.site&&d.site===cl.site||!w.ap||d.id===w.ap||d.name===w.ap)); /* sited: any AP in range (w.ap = current AP, sticky) */
  if(!aps.length){out.push({client:cl,ssid:w.ssid,reason:`SSID "${w.ssid}" not found — no powered AP${w.ap?` named ${w.ap}`:''} broadcasts it`});continue;}
  const ent=(s:{security:string})=>s.security==='wpa2-enterprise'||s.security==='wpa3-enterprise';
  // Active L1 reachability graph (only across powered devices and active cables/OCS cross-connects) so air-gapped or open OCS paths fail EAP
  const liveReach=(fromId:string,toId:string):boolean=>{
   if(fromId===toId)return true;
   const seen=new Set<string>([fromId]),q=[fromId];
   while(q.length){
    const cur=q.shift()!,cd=at(b,cur);if(!cd||!deviceOnline(cd))continue;
    for(const cb of b.cables){
     const peerSlot=cb.a.device===cur?{myP:cb.a.port,peer:cb.b.device,peerP:cb.b.port}:cb.b.device===cur?{myP:cb.b.port,peer:cb.a.device,peerP:cb.a.port}:undefined;
     if(!peerSlot)continue;
     if(cd.disabled.includes(peerSlot.myP))continue;
     const pd=at(b,peerSlot.peer);if(!pd||!deviceOnline(pd)||pd.disabled.includes(peerSlot.peerP))continue;
     // If peer is a Polatis OCS, step only to the optically cross-connected partner port via ocsPartner
     if(pd.modelKey==='polatis-7000n'){
      const outP=pd.power!==false?ocsPartner(pd as never,peerSlot.peerP):undefined;
      if(!outP)continue;
      const cb2=b.cables.find(k=>k.id!==cb.id&&((k.a.device===pd.id&&k.a.port===outP)||(k.b.device===pd.id&&k.b.port===outP)));
      if(!cb2)continue;
      const far=cb2.a.device===pd.id?cb2.b.device:cb2.a.device;
      if(far===toId)return true;
      if(!seen.has(far)){seen.add(far);q.push(far);}
      continue;
     }
     if(peerSlot.peer===toId)return true;
     if(!seen.has(peerSlot.peer)){seen.add(peerSlot.peer);q.push(peerSlot.peer);}
    }
   }
   return false;
  };
  const eapMatch=(apDev:Device,s:{radiusServer?:string;radiusSecret?:string})=>{
   if(!w.user||!w.password)return undefined;
   const apIp=hostAddressOf(apDev).ip;
   for(const srv of b.devices){
    if(!deviceOnline(srv)||!liveReach(apDev.id,srv.id))continue;
    const rad=srv.net?.services as {radius?:{clients?:{ip:string;key:string}[];users?:{user:string;password:string;vlan?:number}[]};aaa?:{enabled?:boolean;radius?:boolean;clients?:{ip:string;key:string}[];users?:{name:string;password:string;vlan?:number}[]}}|undefined;
    const clients=rad?.radius?rad.radius.clients??[]:(rad?.aaa?.enabled&&rad.aaa.radius!==false?rad.aaa.clients??[]:undefined);
    const users=rad?.radius?(rad.radius.users??[]).map(u=>({name:u.user,password:u.password,vlan:u.vlan})):(rad?.aaa?.enabled&&rad.aaa.radius!==false?rad.aaa.users??[]:undefined);
    if(!clients||!users)continue;
    const srvIp=hostAddressOf(srv).ip??Object.values(srv.net?.ifaces??{}).find(i=>i.ip)?.ip;
    if(s.radiusServer&&srvIp!==s.radiusServer)continue;
    if(s.radiusSecret){
     const clMatch=clients.find(c=>(!apIp||c.ip===apIp||c.ip==='0.0.0.0'||c.ip==='any')&&c.key===s.radiusSecret);
     if(!clMatch)continue;
    }else if(!clients.length)continue;
    const usr=users.find(u=>u.name===w.user&&u.password===w.password);
    if(usr)return usr;
   }
   return undefined;
  };
  const ok=aps.filter(a=>{const s=a.net!.ssids!.find(x=>x.name===w.ssid)!;return s.security==='open'||(ent(s)?Boolean(eapMatch(a,s)):(!!s.psk&&s.psk===w.psk));});
  if(!ok.length){const anyEnt=aps.some(a=>ent(a.net!.ssids!.find(x=>x.name===w.ssid)!));out.push({client:cl,ssid:w.ssid,reason:anyEnt?`802.1X EAP authentication failed on SSID "${w.ssid}": RADIUS server rejected credentials or unreachable`:`authentication failed on SSID "${w.ssid}": wrong pre-shared key (WPA 4-way handshake timed out)`});continue;}
  // RF: a client sited in the world associates by received signal (walls, floors), sticky to its AP until the roam threshold
  const rfc=cl.site?rfPick(b,cl,ok.filter(a=>a.site===cl.site)):undefined;
  if(rfc&&!rfc.ap){out.push({client:cl,ssid:w.ssid,reason:rfc.reason});continue;}
  const ap=rfc?.ap??[...ok].sort((x,y)=>(load.get(x.id)??0)-(load.get(y.id)??0)||(x.id<y.id?-1:1))[0];load.set(ap.id,(load.get(ap.id)??0)+1);
  const s=ap.net!.ssids!.find(x=>x.name===w.ssid)!;const dynVlan=ent(s)?eapMatch(ap,s)?.vlan:undefined;const effVlan=dynVlan??s.vlan;out.push({client:cl,ssid:w.ssid,ap,vlan:effVlan,security:s.security as never,...(rfc?{rssi:rfc.rssi,band:rfc.band,rateMbps:rfc.rate}:{}),reason:`associated to ${ap.name} on SSID "${w.ssid}" (${s.security.toUpperCase()}, VLAN ${effVlan})${rfc?` at ${rfc.rssi} dBm on ${rfc.band} GHz (${rfc.rate} Mb/s)`:''}`});}
 return out;}
const poeCache=new WeakMap<Board,PoeGrant[]>(),physCache=new WeakMap<Board,PhysIssue[]>();
let physOut:PhysIssue[]=[];let errDisPhys=new Set<string>();
const flapDetect=(d:Device)=>!!(d.net as {errdisable?:{linkFlap?:boolean}}|undefined)?.errdisable?.linkFlap;
/** Same physical length the port inspector, BOM and Path Inspector use (src/path/lengths.ts): measured lengthM, rack/tray, zone geometry;
    a copper WAN hand-off counts only its premises cord. */
/* optical/FEC/duplex evaluation of one link: a pure function of the cable, its two end devices, the negotiated speed and the
   cable geometry (racks / sites / deliberate over-length) — memoised on exactly those (boards without sites synthesize a floor
   plan from the whole board, so they are not memoised) */
const PHYS_MEMO=new Map<string,PhysIssue[]>();
function physMemo(b:Board,l:Link,cb:import('../board.ts').Cable):PhysIssue[]{const run=()=>linkPhys(LB??b,l.a,l.b,cb,l.speed,flapDetect,!!l.fiber);const B=LB??b;if(!(B.sites?.length))return run();
 const f=LB&&LBF?LBF:revFps(B),x=l.a.dev,y=l.b.dev,rk=(id?:string)=>id?f.rack.get(id)??'':'',st=(id?:string)=>id?f.site.get(id)??'':'';
 const k=`${intern(f.cab.get(cb.id)??'')}|${l.a.port}|${l.b.port}|${devHash(f,x.id)}|${devHash(f,y.id)}|${l.speed}|${!!l.fiber}|${rk(x.rack)}|${rk(y.rack)}|${st(x.site)}|${st(y.site)}|${f.far.get(cb.id)??0}|${f.restH}`;
 const h=PHYS_MEMO.get(k);if(h)return h.map(i=>({...i}));const v=run();if(PHYS_MEMO.size>20000)PHYS_MEMO.clear();PHYS_MEMO.set(k,v.map(i=>({...i})));return v;}
/** component builds evaluate per-link physics, lengths, thermals and power against the whole board (set while building a component) */
let LB:Board|undefined,LBF:RevFps|undefined,COMP_TP:PhysIssue[]=[],NOMEMO=0,COMP_SEQ=0,ISLAND=0;
const LEN_MEMO=new Map<string,number>();
function copperLength(b:Board,c:import('../board.ts').Cable):number{if(typeof c.lengthM==='number')return c.lengthM;
 // memoised on what the length model reads: the two devices' placement (rack/unit/site/zone), their racks and sites, and a deliberate map over-length
 const x=devOf(b,c.a.device),y=devOf(b,c.b.device);if(!x||!y)return sharedCableLength(b,c).premisesM;const rk=(id?:string)=>{const r=id?b.racks.find(q=>q.id===id):undefined;return r?JSON.stringify(r):'';};const st=(id?:string)=>{const q=id?b.sites?.find(z=>z.id===id):undefined;return q?`${q.x},${q.y},${q.w},${q.h},${q.kind}`:'';};
 const far=x.site&&x.site===y.site?0:Math.round(Math.hypot(x.x-y.x,x.y-y.y)/40);
 const k=`${JSON.stringify(c)}|${x.kind},${x.rack},${x.unit},${x.site??''},${x.zone??''},${x.modelKey??''}|${y.kind},${y.rack},${y.unit},${y.site??''},${y.zone??''},${y.modelKey??''}|${rk(x.rack)}|${rk(y.rack)}|${st(x.site)}|${st(y.site)}|${far>90?far:0}|${b.sites?.length??0}`;
 let v=LEN_MEMO.get(k);if(v===undefined){const L=sharedCableLength(b,c);v=L.premisesM;if(L.synthetic)return v; /* synthesized floor plans depend on the whole board */if(LEN_MEMO.size>20000)LEN_MEMO.clear();LEN_MEMO.set(k,v);}return v;}
/* Per-board indexes so link building stays linear on large boards (2000 devices / 4000 cables). */
type BoardIdx={byEnd:Map<string,import('../board.ts').Cable>;stackCables:Map<string,import('../board.ts').Cable[]>;children:Map<string,Device[]>;byId:Map<string,Device>};
const idxCache=new WeakMap<Board,BoardIdx>();
function idx(b:Board):BoardIdx{let x=idxCache.get(b);if(x)return x;x={byEnd:new Map(),stackCables:new Map(),children:new Map(),byId:new Map()};
 for(const d of b.devices){x.byId.set(d.id,d);if(d.stackOn){const l=x.children.get(d.stackOn)??[];l.push(d);x.children.set(d.stackOn,l);}}
 for(const c of b.cables){for(const e of [c.a,c.b]){const k=e.device+'|'+e.port;if(!x.byEnd.has(k))x.byEnd.set(k,c);}if(c.type==='stack-cable')for(const e of [c.a,c.b]){const l=x.stackCables.get(e.device)??[];l.push(c);x.stackCables.set(e.device,l);}}
 idxCache.set(b,x);return x;}
/** Per link (first cable id): the cassette path evaluation (polarity, mated pairs, loss vs budget). */
export const fiberReports=new Map<string,FiberPathReport>();
let deadRuns=new Map<string,string>();
function buildLinks(b:Board):Link[]{const g=buildLinksSteps(b);for(;;){const r=g.next();if(r.done)return r.value;}}
function* buildLinksSteps(b:Board):Generator<string,Link[],void>{
 fiberReports.clear();serialDown.clear();deadRuns=new Map();physOut=[];errDisPhys=new Set();
 const links:Link[]=[],seen=new Set<string>(),I=idx(b);
 let walked=0;
 for(const c of b.cables){if(++walked%250===0)yield 'links: walking cables';
  if(seen.has(c.id))continue;
  const segs=[c],ends:Ep[]=[];let ok=true;
  // structured fibre: walk from a terminal end so cassette lanes (LC position → MPO fibres → far LC position) are known in order
  const isPatch=(e:{device:string})=>{const pd=at(b,e.device);return pd?.kind==='patch'||pd?.modelKey==='polatis-7000n';};
  if(isPatch(c.a)&&isPatch(c.b))continue; /* panel-to-panel runs (trunks) are walked from the devices at the ends */
  if([c.a,c.b].some(e=>isPatch(e)&&/^Mpo\d+$/.test(e.port))&&[c.a,c.b].some(e=>!isPatch(e)))continue; /* parallel optic → cassette rear: walked lane by lane from the LC side */
  let deadWhy:string|undefined;const crossed:{d:Device;kind:'cassette'|'lc'|'mpo'}[]=[];let remapped=false,bko:{lane:number;lanes:number}|undefined;
  const starts=isPatch(c.a)?[c.b,c.a]:[c.a,c.b];
  for(const [si,start] of starts.entries()){
   let end=start,cur=c,lane:number|undefined,nearType:'A'|'B'|'C'|undefined,lastCas:ReturnType<typeof cassetteInfo>;
   if(si===0){const d=at(b,end.device);if(!d){ok=false;break;}ends.push({dev:d,port:end.port});continue;}
   for(let guard=0;guard<64;guard++){
    const d=at(b,end.device);if(!d){ok=false;break;}
    if(d.kind!=='patch'&&d.modelKey!=='polatis-7000n'){if(lane!==undefined){bko={lane,lanes:lastCas?.breakoutLanes?LANES.get(d.id)?.get(end.port)?.length??lastCas.breakoutLanes:0};ends.push({dev:d,port:`${end.port}/${lane}`});}else ends.push({dev:d,port:end.port});break;}
    let other:string|undefined;const ci=d.kind==='patch'?cassetteInfo(d):undefined;
    if(d.modelKey==='polatis-7000n'){other=d.power!==false?ocsPartner(d as never,end.port):undefined;if(!other){ok=false;break;}crossed.push({d,kind:'lc'});}
    else if(ci){const fm=/^Fo(\d+)$/.exec(end.port),rm=/^Mpo(\d+)$/.exec(end.port);
     if(fm){const n=Number(fm[1]);lane=((n-1)%ci.lcPerCassette)+1;nearType=ci.type;lastCas=ci;other=`Mpo${Math.ceil(n/ci.lcPerCassette)}`;crossed.push({d,kind:'cassette'});}
     else if(rm&&lane!==undefined){const k=Number(rm[1]);const l2=remapLane(lane,ci.lcPerCassette,trunkType(cur),nearType??ci.type,ci.type);if(l2!==lane)remapped=true;other=`Fo${(k-1)*ci.lcPerCassette+l2}`;crossed.push({d,kind:'cassette'});lane=undefined;}
     else{ok=false;break;}}
    else if(isMpoAdapter(d)){other=mpoPartner(end.port);crossed.push({d,kind:'mpo'});}
    else if(d.modelKey==='pon-splitter-1x32'){other=end.port==='Fo1'?b.cables.map(x=>x.a.device===d.id?x.a.port:x.b.device===d.id?x.b.port:'').find(p=>p&&p!=='Fo1'):'Fo1';crossed.push({d,kind:'lc'});}
    // A patch panel joins each adapter to its through-run partner (Fo1↔Fo2, Fo3↔Fo4 …), not to any other port.
    else{other=patchPartner(end.port)??ports(d).find(p=>p!==end.port);crossed.push({d,kind:'lc'});}
    const cand=I.byEnd.get(d.id+'|'+other),next=cand&&cand!==cur?cand:b.cables.find(x=>x!==cur&&((x.a.device===d.id&&x.a.port===other)||(x.b.device===d.id&&x.b.port===other)));
    if(!next||segs.includes(next)){if(!next&&ci&&other)deadWhy=remapped?`no light at the far end: the Type-${trunkType(cur)} trunk on Type-${ci.type} cassettes mirrors the fibre order, so the signal arrives on ${d.name} ${other}, where nothing is patched`:`the light path continues on ${d.name} ${other}, where nothing is patched`;ok=false;break;}
    segs.push(next);cur=next;end=next.a.device===d.id&&next.a.port===other?next.b:next.a;
   }
   if(!ok)break;
  }
  const spd=(e:Ep)=>{const m=/^(.+)\/(\d)$/.exec(e.port);const lr=m?LANE_RATE.get(e.dev.id+'|'+m[1]):undefined;return lr?lr*1000:portSpeed(e.dev,e.port);};
  const fiberRep=crossed.some(x=>x.kind==='cassette')&&ends.length===2?evaluatePath(b,segs,crossed,Math.min(spd(ends[0]),spd(ends[1])),remapped,bko):undefined;
  if(bko&&bko.lanes&&bko.lane>bko.lanes){segs.forEach(x=>{if(x!==segs[segs.length-1])seen.add(x.id);});continue;} /* dark LC: no fibre behind it */
  if(!ok&&deadWhy)for(const x of segs)deadRuns.set(x.id,deadWhy);
  segs.forEach(s=>seen.add(s.id));
  if(!ok||ends.length<2)continue;
  const det=segs.map(s=>linkDetail(LB??b,s)),bad=det.find(x=>!x.up),hw=hwDown(ends[0].dev,ends[0].port)||hwDown(ends[1].dev,ends[1].port);
  if(c.type==='stack-cable')continue; /* stacking cables join members into one logical switch (stack links below) */
  const bo=c.type?BREAKOUT[c.type]:undefined,head=bo?breakoutHead(b,c):undefined;
  if(bo&&head){const lane=`${head.port}/${c.lane??1}`;for(const e of ends)if(e.dev.id===head.device&&e.port===head.port)e.port=lane;}
  if(fiberRep)fiberReports.set(c.id,fiberRep);
  links.push({...(fiberRep?{fiber:fiberRep}:{}),id:c.id,cables:segs.map(s=>s.id),a:ends[0],b:ends[1],up:!bad&&!hw&&!fiberRep?.reason,reason:hw||(bad?bad.reason:fiberRep?.reason?fiberRep.reason:fiberRep&&fiberRep.marginDb<0.5?`${det[0].reason} Low optical margin through the cassettes (${fiberRep.marginDb} dB).`:det[0].reason),...(fiberRep&&!fiberRep.reason&&fiberRep.marginDb<0.5?{eff:0.97}:{}),speed:bo?(cableLegRate(b,c)??bo.legRate)*1000:bko?Math.min(spd(ends[0]),spd(ends[1])):Math.min(portSpeed(ends[0].dev,ends[0].port),portSpeed(ends[1].dev,ends[1].port),segs.length===1?boardCopperRate(b,c,ends[0].dev,ends[0].port,ends[1].dev,ends[1].port)?.mbps??Infinity:Infinity) /* twisted pair: NBASE-T down-shift by category and length */,stack:false});
 }
 yield 'links: copper';
 // copper: category/length auto-negotiation (down-shift; >100 m no link)
 const cabById=new Map(b.cables.map(x=>[x.id,x] as [string,typeof x]));for(const l of links){if(l.cables.length!==1)continue;const cb=cabById.get(l.cables[0]);if(!cb||cb.media!=='copper')continue;const ea=at(b,cb.a.device),eb=at(b,cb.b.device);if(typeof (cb as {lengthM?:number}).lengthM!=='number'&&ea?.site&&eb?.site&&ea.site!==eb.site)continue; /* world map distance between sites is not a cable length (provider circuit) */
  const lenM=copperLength(LB??b,cb),cap=copperCap(cb.type,lenM),cl=physCopper(lenM);
  if(cap.mbps===0&&l.up){l.up=false;l.reason=cap.reason!;}else if(cap.mbps<l.speed){l.speed=cap.mbps;if(cap.reason)l.reason=`${l.reason} ${cap.reason}.`;}
  if(cl.state==='errors'&&l.up){l.eff=(l.eff??1)*cl.eff!;l.reason=`${l.reason} ${cl.reason}.`;physOut.push({kind:'copper',severity:'warning',device:l.a.dev.id,port:l.a.port,peer:l.b.dev.id,cable:cb.id,eff:cl.eff,crcPerMin:300,title:`${lenM} m copper run ${l.a.dev.name}–${l.b.dev.name} beyond 100 m`,detail:`${cl.reason}. The link is up but marginal.`,log:`${ifName(l.a.dev,l.a.port)}: input CRC errors rising (channel ${lenM} m) — see show interfaces counters errors` /* v49 truth A107: no ETH-4-CRC syslog exists; CRC shows in the counters */});}}
 yield 'links: physical layer';
 // physical layer: FEC, speed/duplex negotiation, optical margin and damage, flaps
 for(const l of links){if(!l.up||l.stack||l.wifi||l.cables.length<1)continue;const cb=cabById.get(l.cables[0]);if(!cb)continue;
  if(faultOn(b,'mpo-polarity',cb.id)){l.up=false;l.reason='No light received: Tx is connected to Tx (MPO type A/B polarity or uncrossed LC duplex).';continue;}
  if(faultOn(b,'wavelength-mismatch',cb.id)){l.up=false;l.reason='Optic mismatch: 850 nm SR on one end, 1310 nm LR on the other — no PCS lock.';continue;}
  if(faultOn(b,'unidirectional',cb.id)){const udldOn=(e:{dev:Device;port:string})=>{const m=((e.dev.net?.ifaces?.[e.port] as {udld?:unknown}|undefined)?.udld??(e.dev.net as {udld?:unknown}|undefined)?.udld);return m===true||m==='normal'||m==='aggressive';};const aOn=udldOn(l.a),bOn=udldOn(l.b),udld=aOn||bOn;l.up=false;
   l.reason=udld?'err-disabled by UDLD: unidirectional link detected (the far end never echoes our probes).':'Unidirectional link: one fibre strand is broken, so frames only cross one way (the port may still show up/up; enable UDLD).';if(aOn)errDisPhys.add(pk(l.a.dev.id,l.a.port));if(bOn)errDisPhys.add(pk(l.b.dev.id,l.b.port));continue;}
  for(const x of physMemo(b,l,cb)){physOut.push(x);if(x.down){l.up=false;l.reason=x.title+(x.errDisabled?' (err-disabled)':'')+'.';if(x.errDisabled)errDisPhys.add(pk(x.device,x.port!));}else if(x.eff!==undefined){l.eff=(l.eff??1)*x.eff;l.reason=`${l.reason} ${x.title}.`;}}}
 // serial WAN links: carrier needs the DCE end to supply clock (`clock rate`); line protocol needs the same encapsulation on
 // both ends (HDLC default; PPP), and PPP with PAP/CHAP authentication succeeds only with matching credentials
 for(const l of links){if(!l.up||l.stack||l.wifi||l.cables.length!==1)continue;const cb=cabById.get(l.cables[0]);if(!cb||!isSerialCable(cb.type))continue;const st=serialState(b,cb,l);if(st.reason){l.up=false;l.reason=st.reason;serialDown.set(cb.id,{reason:st.reason,carrier:st.carrier});}}
 yield 'links: thermal';
 // thermal: shutdown takes the device's links down, throttling halves their forwarding rate
 for(const x of (LB?COMP_TP:[...thermalIssues(b),...powerIssues(b)])){physOut.push(x);for(const l of links){if(l.a.dev.id!==x.device&&l.b.dev.id!==x.device)continue;if(x.down&&l.up){l.up=false;l.reason=x.title+'.';}else if(x.eff!==undefined&&l.up){l.eff=(l.eff??1)*x.eff;}}}
 yield 'links: PoE';
 // PoE: class vs port standard and budget; an unpowered PD has no link, a reduced one runs degraded
 const linkAt0=new Map<string,Link>();for(const l of links){linkAt0.set(l.a.dev.id+'|'+l.a.port,l);linkAt0.set(l.b.dev.id+'|'+l.b.port,l);}
 const upEnd=new Map<string,Ep>();for(const l of links)if(l.up){upEnd.set(l.a.dev.id+'|'+l.a.port,l.b);upEnd.set(l.b.dev.id+'|'+l.b.port,l.a);}
 const peerOf=(sw:string,p:string)=>upEnd.get(sw+'|'+p);
 const poe=poePlan(b,peerOf,(sw,p)=>{const l=linkAt0.get(sw+'|'+p);const cb=l?cabById.get(l.cables[0]):undefined;return cb?copperLength(LB??b,cb):2;});poeCache.set(b,poe);physCache.set(b,physOut);
 const linkAt=new Map<string,Link>();for(const l of links){linkAt.set(l.a.dev.id+'|'+l.a.port,l);linkAt.set(l.b.dev.id+'|'+l.b.port,l);}
 for(const g of poe){if(g.grant==='none'){const l=linkAt.get(g.switch+'|'+g.port);if(l&&l.up){l.up=false;l.reason=`No PoE power for ${b.devices.find(d=>d.id===g.device)?.name}: ${g.reason}.`;}}}
 const unpoweredAp=new Set(poe.filter(g=>g.grant==='none').map(g=>g.device)),reducedAp=new Set(poe.filter(g=>g.grant==='reduced').map(g=>g.device));
 for(const w of wifiAssociations(b)){if(!w.ap||unpoweredAp.has(w.ap.id))continue;const cci=faultOn(b,'wifi-interference',w.ap.id);const cabled=ports(w.client).some(p=>upEnd.has(w.client.id+'|'+p));if(cabled)continue;
  links.push({id:`wifi:${w.client.id}`,cables:[],a:{dev:w.client,port:'WLAN'},b:{dev:w.ap,port:`SSID:${w.ssid}`},up:true,reason:`Wi-Fi ${w.reason}${reducedAp.has(w.ap.id)?' (AP in PoE reduced-power mode: fewer radios)':''}`,speed:w.rateMbps?Math.min(w.rateMbps,reducedAp.has(w.ap.id)?600:1200):reducedAp.has(w.ap.id)?600:1200,...(cci?{eff:0.2}:{}),stack:false,wifi:{ssid:w.ssid,vlan:w.vlan!}});}
 {const svlPort=(e:Ep)=>{const sv=svlOf(e.dev);return !!sv&&((sv.links??[]).includes(e.port)||(sv.dad??[]).includes(e.port));};
  for(let i=links.length-1;i>=0;i--){const l=links[i];if(svlPort(l.a)&&svlPort(l.b)&&l.a.dev.id!==l.b.dev.id&&String(svlOf(l.a.dev)!.domain)===String(svlOf(l.b.dev)!.domain))links.splice(i,1);} /* SVL/DAD links carry the control plane, not user traffic */
  for(const d of b.devices){const sv=svlState(b,d);if(!sv.recovery)continue;const keep=new Set([...(svlOf(d)!.recoveryExclude??[])]);for(const l of links)for(const e of [l.a,l.b])if(e.dev.id===d.id&&!keep.has(e.port)&&l.up){l.up=false;l.reason=`${d.name} is in StackWise Virtual recovery mode (dual-active detected): port shut down`;}}}
 for(const d of b.devices)for(const p of stackPeers(b,d))if(d.id<p.id)links.push({id:`stack:${d.id}:${p.id}`,cables:[],a:{dev:d,port:'Stack:'+p.id},b:{dev:p,port:'Stack:'+d.id},up:true,reason:'Stack backplane up.',speed:480000,stack:true});
 return links;
}

/** IPsec configuration match, trying our NAT'd public addresses too (NAT-T: the peer is configured with the address it sees). */
export function tunnelCfgMatch(b:Board,d:Device,t:IpsecTunnel){let m=ipsecMatch(b,d,t);if(!m.reason||!/no IPsec peer configured/.test(m.reason))return m;
 for(const x of b.devices)if(x.id!==d.id&&x.net?.nat)for(const f of Object.values(x.net.ifaces??{}))if((f as {nat?:string;ip?:string}).nat==='outside'&&(f as {ip?:string}).ip){const r=ipsecMatch(b,d,t,(f as {ip:string}).ip);if(!r.reason)return r;}
 return m;}
export type HaRole={role:'active'|'passive'|'standalone';group:string;peer?:string;reason:string;split?:boolean;hb:string[];pickup:boolean};
const haLast=new Map<string,string>(),haFailovers=new Map<string,number>();
/* HSRP / VRRP incumbency (AUDIT A083): the active router per group as the live runtime last saw it. A router that recovers with a
   higher priority takes over only with preempt (HSRP: off by default; VRRP: on by default); with equal priority the incumbent stays.
   Written only by the runtime's live view (recordFhrp) — what-if builds read it but never change it — and reset per runtime. */
const FHRP_HIST=new Map<string,string>();
export function resetFhrpHistory():void{FHRP_HIST.clear();}
/* Boards the app will never edit in place (the CLI hands out a fresh board per edit): identity-keyed runtime caches are safe for them.
   Tests and scripts that mutate a board in place never get marked, so they always take the content-checked path. */
const IMMUTABLE=new WeakSet<Board>();
export const markImmutable=(b:Board)=>{IMMUTABLE.add(b);};
export const isImmutable=(b:Board)=>IMMUTABLE.has(b);
/** Everything outside the board a build reads (HA cluster / SVL latch / HSRP-VRRP incumbency): a context cached for one board object
    stays valid while this is unchanged. Small maps — cheap to compare. */
export function historyKey():string{return JSON.stringify([...haLast])+'|'+JSON.stringify([...svlLatch])+'|'+fhrpHistStr();}
/* the configured winner per group (highest priority, then address, over every member up or down) and whether tracking can move it:
   an incumbent that IS that winner elects exactly like no history at all, so only the other entries need to enter cache keys —
   recording the steady state never invalidates a cached island */
const FHRP_TOP=new Map<string,{dev:string;prio:number;ip:string;tracked:boolean}>();
const fhrpHistStr=(ids?:Set<string>)=>{const xs=[...FHRP_HIST].filter(([k,d])=>(!ids||ids.has(d))&&(FHRP_TOP.get(k)?.dev!==d||FHRP_TOP.get(k)?.tracked));return xs.length?JSON.stringify(xs):'';};
export const haFailoverCount=(g:string)=>haFailovers.get(g)??0;
/** HA election: eligible = powered and every monitored port up; highest priority wins (ties: lowest system MAC);
    without preempt the current active keeps the role; heartbeat links down while both run → split brain (both active). */
/** FHRP groups whose routers cannot hear each other (version / authentication / VRRP advert interval mismatch): every
    partition elects its own active, so two routers answer for the same virtual IP. */
/** The first-hop redundancy protocol a device really runs for a `standby` entry: HSRP is Cisco-only (IOS / IOS-XE / NX-OS);
    EOS, Junos, AOS-CX, Cumulus/SONiC, FortiOS and PAN-OS run VRRP (EOS also VARP, active-active). A board that carries an
    HSRP-style group on such a device is treated as VRRP — the engine never runs HSRP where the platform cannot. */
export function fhrpProtoOf(d:Device,x:{proto?:string}|undefined):'hsrp'|'vrrp'|'varp'|'glbp'{const p=String(x?.proto??'hsrp');if(p==='glbp')return 'glbp';if(p==='varp')return 'varp';if(p==='vrrp')return 'vrrp';
 const f=String(cliFlavor(d));return f==='ios'||f==='nxos'||f==='iosxr'||f==='asa'?'hsrp':'vrrp';}
/** FHRP peers in the same group on the same segment configured with different virtual IPs (IOS %HSRP-4-DIFFVIP1 / VRRP
    address mismatch): one router answers its VIP, the other's is dead — hosts using the dead one lose their gateway on failover. */
export function fhrpVipMismatches(b:Board):{group:string;subnet:string;proto:string;members:{device:string;iface:string;port?:string;vlan?:number;vip:string;priority:number}[]}[]{
 const by=new Map<string,{device:string;iface:string;port?:string;vlan?:number;vip:string;priority:number;proto:string}[]>();
 for(const d of b.devices){const n=d.net;if(!n)continue;const sbs=[...Object.entries(n.svis??{}).map(([v,x])=>({iface:`Vlan${v}`,vlan:Number(v),port:undefined as string|undefined,sb:x.standby,ip:x.ip,mask:x.mask})),...Object.entries(n.ifaces??{}).map(([p,x])=>({iface:p,vlan:undefined as number|undefined,port:p,sb:x.standby,ip:x.ip,mask:x.mask}))];
  for(const e of sbs)for(const [g,x] of Object.entries(e.sb??{})){if(!isIp(x.ip)||!isIp(e.ip)||!isIp(e.mask))continue;const proto=fhrpProtoOf(d,x as {proto?:string});if(proto==='varp')continue;const k=`${proto}|${g}|${netOf(e.ip!,e.mask!)}|${cableComp(b).get(d.id)??d.id}`;
   by.set(k,[...(by.get(k)??[]),{device:d.id,iface:e.iface,...(e.port?{port:e.port}:{}),...(e.vlan!==undefined?{vlan:e.vlan}:{}),vip:x.ip!,priority:(x as {priority?:number}).priority??100,proto}]);}}
 const out:ReturnType<typeof fhrpVipMismatches>=[];for(const [k,l] of by){if(l.length<2||new Set(l.map(x=>x.vip)).size<2)continue;const [proto,g,subnet]=k.split('|');out.push({group:g,subnet,proto,members:l.map(({proto:_p,...r})=>r)});}return out;}
export function fhrpSplits(b:Board):{vip:string;group:string;devices:string[];why:string}[]{const by=new Map<string,{dev:string;sig:string;sigTxt:string}[]>();
 for(const d of b.devices){const n=d.net;if(!n)continue;const sbs=[...Object.entries(n.svis??{}).map(([v,x])=>[`Vlan${v}`,x.standby,x.ip,x.mask] as const),...Object.entries(n.ifaces??{}).map(([p,x])=>[p,x.standby,x.ip,x.mask] as const)];
  for(const [,sb,ip,mask] of sbs)for(const [g,x] of Object.entries(sb??{})){if(!isIp(x.ip)||!isIp(ip)||!isIp(mask))continue;const xx=x as {proto?:string;version?:number;auth?:string;advert?:number;adv?:number;hello?:number};const proto=fhrpProtoOf(d,xx);
   const sig=`${proto}|${proto==='hsrp'?xx.version??1:3}|${xx.auth??(proto==='hsrp'?'cisco':'')}|${proto==='vrrp'?xx.adv??xx.advert??1:0}`;const k=`${g}|${x.ip}|${netOf(ip,mask)}`;
   by.set(k,[...(by.get(k)??[]),{dev:d.id,sig,sigTxt:proto==='hsrp'?`HSRP v${xx.version??1}${xx.auth?' auth':''}`:`VRRP advert ${xx.adv??xx.advert??1}s`}]);}}
 const out:{vip:string;group:string;devices:string[];why:string}[]=[];for(const [k,l] of by){if(new Set(l.map(x=>x.sig)).size<2)continue;const [g,vip]=k.split('|');const parts=l.map(x=>x.sig.split('|'));
  const why=new Set(parts.map(p=>p[1])).size>1?'version mismatch (HSRPv1 multicast 224.0.0.2 vs HSRPv2 224.0.0.102)':new Set(parts.map(p=>p[2])).size>1?'authentication mismatch — hellos are ignored':new Set(parts.map(p=>p[3])).size>1?'VRRP advertisement interval mismatch — adverts are discarded':'protocol mismatch';
  out.push({vip,group:g,devices:l.map(x=>x.dev),why});}return out;}
/** The dedicated management Ethernet port (board port name) and its CLI name per platform. */
export const MGMT_PORT='Mgmt0';
/** Management port settings: `net.mgmt` (IOS/NX-OS/EOS/Junos/AOS-CX CLIs) or the Mgmt0 slot in `ifaces` (NVUE `nv set interface eth0 ip address`,
    `… ip gateway`). Disabled port = shutdown. */
export function mgmtCfg(d:Device):{ip?:string;mask?:string;gateway?:string;shutdown?:boolean;vrf?:string}|undefined{const n=d.net;if(!n)return;
 const m=(n as {mgmt?:{ip?:string;mask?:string;gateway?:string;shutdown?:boolean;vrf?:string}}).mgmt;const f=n.ifaces?.[MGMT_PORT] as {ip?:string;mask?:string;gateway?:string}|undefined;
 if(!m&&!f?.ip)return;return {...(f?.ip?{ip:f.ip,mask:f.mask}:{}),...(f?.gateway?{gateway:f.gateway}:{}),...m,...(d.disabled.includes(MGMT_PORT)?{shutdown:true}:{})};}
/** Is the management port in its own VRF? Yes by default — IOS-XE Mgmt-vrf, NX-OS vrf management, AOS-CX vrf mgmt, Cumulus/SONiC
    mgmt VRF, and the designed separation on Junos (management-instance mgmt_junos) and EOS (vrf MGMT). `net.mgmt.vrf: 'default'`
    puts it in the global table (Junos em0/fxp0 without mgmt_junos, EOS Management1 without a VRF): then its gateway becomes the
    last-resort route of the whole device — the classic leak that drags data-plane traffic into the management network. */
export function mgmtInVrf(d:Device):boolean{const v=mgmtCfg(d)?.vrf;return !(v!==undefined&&/^(default|global|inet\.0)$/i.test(v));}
/** Linux NOSes whose system services (image fetch, NTP, syslog, DNS, SSH client) run in the mgmt VRF by default */
export const mgmtVrfServices=(d:Device)=>['cumulus','sonic','nvos','nvue'].includes(cliFlavor(d) as string);
export function mgmtIfName(d:Device):string{const f=cliFlavor(d) as string;return f==='nxos'?'mgmt0':f==='eos'&&!/7804/.test(String(d.modelKey??''))?'Management1':f==='junos'?(/^(mx|srx|ptx)/.test(String(d.reference??d.modelKey))?'fxp0':'em0'):f==='cumulus'||f==='sonic'||f==='fboss'||f==='nvue'||f==='nvos'?'eth0':f==='iosxr'?(/^asr-?9001/i.test(String(d.modelKey??''))?'MgmtEth0/RSP0/CPU0/0':'MgmtEth0/RP0/CPU0/0'):f==='aruba'||f==='aoscx'||f==='f5'?'mgmt':f==='panos'?'MGT':f==='ios'&&!/^fpr-/.test(String(d.modelKey??''))?(d.kind==='switch'&&d.modelKey!=='c9800-40'?'GigabitEthernet0/0':'GigabitEthernet0'):portDisplayName(d,'Mgmt0','cli');}
/** Devices joined by cables (and stack membership): the reach of any L2 control-plane hello. Memoised per board revision. */
const CC_MEMO=new WeakMap<Board,Map<string,string>>();
export function cableComp(b:Board):Map<string,string>{let m=CC_MEMO.get(b);if(m)return m;const par=new Map<string,string>();for(const d of b.devices)par.set(d.id,d.id);
 const find=(x:string):string=>{let r=x;while(par.get(r)!==r)r=par.get(r)!;while(par.get(x)!==r){const n=par.get(x)!;par.set(x,r);x=n;}return r;};
 const uni=(a:string,z:string)=>{if(!par.has(a)||!par.has(z))return;const x=find(a),y=find(z);if(x!==y)par.set(x,y);};
 /* sites that meet only at an internet POP (devices of an 'isp' site, reached on routed ports) are separate: HSRP/VRRP hellos and
    HA heartbeats never cross the provider's routed core, so two sites reusing one VIP plan elect separately */
 const isp=new Set((b.sites??[]).filter(x=>(x as {kind?:string}).kind==='isp').map(x=>x.id));const byId=isp.size?new Map(b.devices.map(d=>[d.id,d] as const)):undefined;
 const popRouted=(id:string,port:string)=>{const d=byId?.get(id);return !!d&&!!d.site&&isp.has(d.site)&&!isL2Port(d,port);};
 for(const c of b.cables){if(byId&&(popRouted(c.a.device,c.a.port)||popRouted(c.b.device,c.b.port))&&!(byId.get(c.a.device)?.site===byId.get(c.b.device)?.site))continue;uni(c.a.device,c.b.device);}for(const d of b.devices)if(d.stackOn)uni(d.id,d.stackOn);
 m=new Map();for(const d of b.devices)m.set(d.id,find(d.id));CC_MEMO.set(b,m);return m;}
export function haRoles(b:Board,linkUp:(d:Device,p:string)=>boolean):Map<string,HaRole>{const out=new Map<string,HaRole>(),groups=new Map<string,Device[]>();
 /* a cluster is the members cabled together (heartbeat links): two sites using one cluster name are two clusters */
 const cc=cableComp(b);for(const d of b.devices){const h=d.net?.ha as HaCfg|undefined;if(h?.group&&h.mode==='active-passive'){const k=h.group+'\u0001'+(cc.get(d.id)??d.id);groups.set(k,[...(groups.get(k)??[]),d]);}}
 for(const [gk,ms] of groups){const g=gk.split('\u0001')[0];const cfg=(d:Device)=>d.net!.ha as HaCfg;const pickup=(d:Device)=>cfg(d).sessionPickup??(cfg(d).vendor==='unifi'||(cfg(d).vendor==='panos'&&cfg(d).hbPorts.length>=2));
  if(ms.length<2){for(const d of ms)out.set(d.id,{role:'standalone',group:g,reason:'no HA peer found (check group-id / cluster name)',hb:cfg(d).hbPorts,pickup:pickup(d)});continue;}
  const why=(d:Device)=>!deviceOnline(d)?'powered off':(cfg(d).monitorPorts??[]).find(p=>!linkUp(d,p))?`monitored port ${(cfg(d).monitorPorts??[]).find(p=>!linkUp(d,p))} down`:undefined;
  const elig=ms.filter(d=>!why(d)),pw=(x:string|undefined,y:string|undefined)=>x!==undefined&&y!==undefined&&x===y;
  const hbUp=ms.every(d=>cfg(d).hbPorts.some(p=>linkUp(d,p)))&&ms[0]&&cfg(ms[0]).hbPorts.length>0;
  const auth=ms.every(d=>pw(cfg(d).password,cfg(ms[0]).password)||(cfg(d).password===undefined&&cfg(ms[0]).password===undefined));
  const rank=[...elig].sort((x,y)=>cfg(y).priority-cfg(x).priority||(macFor(x.id,'bridge')<macFor(y.id,'bridge')?-1:1));
  let act=rank[0];const last=haLast.get(g);const lastD=elig.find(d=>d.id===last);if(lastD&&act&&lastD.id!==act.id&&!cfg(act).preempt)act=lastD;if(act){if(last&&last!==act.id)haFailovers.set(g,(haFailovers.get(g)??0)+1);haLast.set(g,act.id);}
  const split=elig.length>=2&&(!hbUp||!auth);
  for(const d of ms){const peer=ms.find(x=>x.id!==d.id)?.id;const r=why(d);
   if(r){out.set(d.id,{role:'passive',group:g,peer,reason:`not eligible: ${r}`,hb:cfg(d).hbPorts,pickup:pickup(d)});continue;}
   if(split){out.set(d.id,{role:'active',group:g,peer,split:true,reason:!auth?'HA password mismatch: the peers never form a cluster — both act as primary (split brain)':'heartbeat lost while both units run — both act as primary (split brain)',hb:cfg(d).hbPorts,pickup:pickup(d)});continue;}
   out.set(d.id,{role:d.id===act?.id?'active':'passive',group:g,peer,reason:d.id===act?.id?(lastD&&lastD.id===d.id&&rank[0].id!==d.id?'active (no preempt: keeps the role)':`active (priority ${cfg(d).priority})`):`standby (priority ${cfg(d).priority})`,hb:cfg(d).hbPorts,pickup:pickup(d)});}}
 return out;}
function buildIfs(b:Board,peer:Ctx['peer']){
 const out=new Map<string,L3If[]>();
 const linkUp=(d:Device,p:string)=>!!peer.get(pk(d.id,p))?.link.up;
 for(const d of b.devices){
  const list:L3If[]=[];out.set(d.id,list);
  if(d.kind==='patch')continue;
  const on=deviceOnline(d),cfg=d.net?.ifaces??{};
  const phys=(p:string):L3If=>{const c=cfg[p]??{};return {key:pk(d.id,p),dev:d,name:ifName(d,p),kind:'phys',port:p,ip:isIp(c.ip)?c.ip:undefined,mask:isIp(c.mask)?c.mask:undefined,mac:macFor(d.id,p),up:on&&linkUp(d,p),admin:!d.disabled.includes(p),speed:portSpeed(d,p),cost:c.ospfCost,helper:d.net?.helpers?.[p]??c.helper,method:isIp(c.ip)?'manual':'unset',...((c as {vrf?:string}).vrf?{vrf:(c as {vrf?:string}).vrf}:{})};}; /* `vrf forwarding X` / `ip vrf forwarding X` */
  const subs=(p:string,parent:L3If)=>{for(const [k,s] of Object.entries(cfg[p]?.sub??{}))list.push({...parent,...((s as {vrf?:string}).vrf?{vrf:(s as {vrf?:string}).vrf}:{}),key:pk(d.id,p+'.'+k),name:`${parent.name}.${k}`,kind:'sub',vlan:s.vlan,ip:isIp(s.ip)?s.ip:undefined,mask:isIp(s.mask)?s.mask:undefined,helper:d.net?.helpers?.[p+'.'+k]??d.net?.helpers?.[`${parent.name}.${k}`]??s.helper,method:isIp(s.ip)?'manual':'unset'});};
  if(isHostDev(d)){
   if(d.modelKey==='cisco-sns-3615'){
    const h=hostAddressOf(d);
    for(const p of ports(d)){
     const c=cfg[p]??{},ip=c.ip??(p==='Cu2'?h.ip:undefined),mask=c.mask??(p==='Cu2'?h.mask:undefined);
     if(isIp(ip)&&isIp(mask))list.push({key:pk(d.id,p),dev:d,name:ifName(d,p),kind:'nic',port:p,ip,mask,mac:macFor(d.id,p),up:on&&linkUp(d,p),admin:!d.disabled.includes(p),speed:portSpeed(d,p),method:'manual'});
    }
    if(!list.length){const nic=ports(d).find(p=>linkUp(d,p))??'Cu2';list.push({key:pk(d.id,nic),dev:d,name:ifName(d,nic),kind:'nic',port:nic,ip:h.ip,mask:h.mask,mac:macFor(d.id,nic),up:on&&linkUp(d,nic),admin:!d.disabled.includes(nic),speed:portSpeed(d,nic),method:h.mode==='static'&&h.ip?'manual':'unset'});}
    continue;
   }
   const bond=d.net?.hostExtra?.bond;const nic=bond?.members.length?(bond.members.find(p=>linkUp(d,p))??bond.members[0]):d.kind==='phone'?'Cu1':ports(d).find(p=>linkUp(d,p))??(peer.has(pk(d.id,'WLAN'))?'WLAN':undefined)??ports(d).find(p=>peer.has(pk(d.id,p)))??ports(d)[0];
   // an IP phone learns its voice VLAN from the switch (CDP/LLDP-MED) and tags its own traffic with it
   const sw=d.kind==='phone'?peer.get(pk(d.id,'Cu1'))?.peer:undefined,vv=(()=>{const t=Number((d.net?.host as {vlanTag?:number}|undefined)?.vlanTag);if(t>=1&&t<=4094)return t; /* Windows `Set-NetAdapter -VlanID N`: the NIC tags every frame with N (the switch port must carry N tagged) */return sw&&sw.dev.kind==='switch'?voiceOf(sw.dev,sw.port):undefined;})();
   const h=hostAddressOf(d);
   list.push({key:pk(d.id,nic),dev:d,name:bond?bond.name:ifName(d,nic),kind:'nic',port:nic,...(vv?{vlan:vv}:{}),ip:h.ip,mask:h.mask,mac:macFor(d.id,bond?bond.members[0]:nic),up:on&&linkUp(d,nic),admin:!d.disabled.includes(nic),speed:portSpeed(d,nic),method:h.mode==='static'&&h.ip?'manual':h.ip?'DHCP':'unset'});
   for(const v of d.net?.hostExtra?.vlans??[])if(isIp(v.ip)&&isIp(v.mask))list.push({...list[0],key:pk(d.id,nic+'.'+v.vlan),name:`${list[0].name}.${v.vlan}`,kind:'sub',vlan:v.vlan,ip:v.ip,mask:v.mask,method:'manual'});
   continue;
  }
  for(const [k,l] of Object.entries(d.net?.loopbacks??{}))if(isIp(l.ip)||l.ipv6)list.push({...((l as {vrf?:string}).vrf?{vrf:(l as {vrf?:string}).vrf}:{}),key:pk(d.id,'Loopback'+k),dev:d,name:'Loopback'+k,kind:'loop',ip:isIp(l.ip)?l.ip:undefined,mask:isIp(l.ip)?(isIp(l.mask)?l.mask:'255.255.255.255'):undefined,mac:'',up:on&&!l.shutdown,admin:!l.shutdown,speed:8000000,cost:1,method:'manual'});
  // tunnel interfaces: IPsec VTI / GRE (tunnelIp) and WireGuard (address) — line protocol up only when peer config & source port are up
  const tunSrcUp=(x:Device,loc?:string)=>{if(!loc)return ports(x).some(p=>linkUp(x,p));if(loc.startsWith('ip:')||isIp(loc)){const ip=loc.replace(/^ip:/,'');const owner=Object.entries(x.net?.ifaces??{}).find(([,c])=>c.ip===ip)?.[0];if(owner)return linkUp(x,owner);const lo=Object.values(x.net?.loopbacks??{}).find(l=>l.ip===ip);if(lo)return !lo.shutdown&&ports(x).some(p=>linkUp(x,p));return ports(x).some(p=>linkUp(x,p));}const lm=String(loc).match(/^lo(?:opback)?(\d+)$/i);if(lm)return !x.net?.loopbacks?.[lm[1]]?.shutdown&&ports(x).some(p=>linkUp(x,p));return ports(x).includes(loc)?linkUp(x,loc):true;};
  for(const t of ipsecOf(d))if(t.kind==='vti'&&t.tunnelIp&&isIp(t.tunnelIp.ip)){const m=tunnelCfgMatch(b,d,t);const srcOk=tunSrcUp(d,t.local)&&(!m.peerDev||!m.peerT||tunSrcUp(m.peerDev,m.peerT.local));list.push({key:pk(d.id,'tun:'+t.name),dev:d,name:t.name,kind:'tun',ip:t.tunnelIp.ip,mask:isIp(t.tunnelIp.mask)?t.tunnelIp.mask:'255.255.255.252',mac:'',up:on&&!t.shutdown&&!m.reason&&srcOk,admin:!t.shutdown,speed:1000,cost:1000,method:'manual'});}
  for(const w of wgOf(d))if(isIp(w.address?.ip)){const up=w.peers.some(pp=>!wgMatch(b,d,w,pp).reason);list.push({key:pk(d.id,'tun:'+w.iface),dev:d,name:w.iface,kind:'tun',ip:w.address.ip,mask:isIp(w.address.mask)?w.address.mask:'255.255.255.0',mac:'',up:on&&up,admin:true,speed:1000,cost:1000,method:'manual'});}
  // Mgmt0 is a board port (ports(d)) but its interface is built below in the management VRF, never as a data-plane L3 port.
  if(d.kind==='router'||d.kind==='firewall'){for(const p of ports(d))if(p!==MGMT_PORT){const i=phys(p);list.push(i);subs(p,i);}continue;}
  if(d.kind==='switch'){
   for(const p of ports(d))if(p!==MGMT_PORT&&!isL2Port(d,p)){const i=phys(p);list.push(i);subs(p,i);}
   const members=[d,...backplaneClosure(b,d)];
   for(const [k,s] of Object.entries(d.net?.svis??{})){
    const v=Number(k);if(!Number.isInteger(v))continue;
    const auto=members.some(m=>ports(m).some(p=>isL2Port(m,p)&&linkUp(m,p)&&carries(m,p,v)));
    list.push({...((s as {vrf?:string}).vrf?{vrf:(s as {vrf?:string}).vrf}:{}),key:pk(d.id,'Vlan'+v),dev:d,name:'Vlan'+v,kind:'svi',vlan:v,ip:isIp(s.ip)?s.ip:undefined,mask:isIp(s.mask)?s.mask:undefined,mac:macFor(d.id,'Vlan'+v),up:on&&!s.shutdown&&auto,admin:!s.shutdown,speed:1000,helper:d.net?.helpers?.['Vlan'+v]??d.net?.helpers?.['vlan'+v]??s.helper,method:isIp(s.ip)?'manual':'unset'});
   }
  }
 }
 // HSRP (standby): the highest-priority router whose interface is up owns the virtual IP (extra L3If flagged vip).
 const groups=new Map<string,{i:L3If;prio:number;vip:string;preempt?:boolean;mac?:string}[]>();
 for(const list of out.values())for(const i of [...list]){if(!i.ip||!i.mask||(i.kind!=='phys'&&i.kind!=='svi'))continue;const n=i.dev.net;const sb0=i.kind==='svi'?n?.svis?.[String(i.vlan)]?.standby:n?.ifaces?.[i.port??'']?.standby;const gl0=(i.kind==='svi'?(n?.svis?.[String(i.vlan)] as {glbp?:typeof sb0}|undefined)?.glbp:n?.ifaces?.[i.port??'']?.glbp) as typeof sb0;const sb:NonNullable<typeof sb0>={...(sb0??{}),...Object.fromEntries(Object.entries(gl0??{}).map(([gk,gv])=>[`glbp${gk}`,{...gv,proto:'glbp' as never}]))};
  for(const [g,x] of Object.entries(sb??{})){if(!isIp(x.ip))continue;
   // routers only hear each other with the same protocol + version + authentication (VRRP also discards adverts with another interval)
   const xx=x as {proto?:string;version?:number;auth?:string;advert?:number;adv?:number;hello?:number};const proto=fhrpProtoOf(i.dev,xx),ver=proto==='hsrp'?(xx.version??1):3,auth=xx.auth??(proto==='hsrp'?'cisco':''),adv=proto==='vrrp'?(xx.adv??xx.advert??1):0;
   /* one group per group number on a segment (hellos carry the VIP, but routers elect regardless of it: a mistyped VIP is HSRP-4-DIFFVIP1, not a second group) */const k=`${g}|*|${netOf(i.ip,i.mask)}|${proto}|${ver}|${auth}|${adv}|${cableComp(b).get(i.dev.id)??i.dev.id}`; /* hellos only reach routers cabled together: two sites reusing one VIP plan elect separately */{const top=FHRP_TOP.get(k),pr=x.priority??100;if(!top||pr>top.prio||(pr===top.prio&&ip2n(i.ip)>ip2n(top.ip)))FHRP_TOP.set(k,{dev:i.dev.id,prio:pr,ip:i.ip,tracked:!!top?.tracked||!!(x.track??[]).length});else if((x.track??[]).length)top.tracked=true;}
   if(!i.up)continue; /* configured members (up or not) define the static winner above; only live ones elect */
   const arr=groups.get(k)??[];const dec=(x.track??[]).filter(t=>TRACK_DOWN.has(`${i.dev.id}|${t.object}`)).reduce((s0,t)=>s0+(t.decrement??10),0);arr.push({i,prio:(x.priority??100)-dec,vip:x.ip!,...((x as {preempt?:boolean}).preempt!==undefined?{preempt:(x as {preempt?:boolean}).preempt}:{}),...((x as {mac?:string}).mac?{mac:(x as {mac?:string}).mac}:{})});groups.set(k,arr);}}
 for(const [k,arr] of groups){const [g0,,,proto0]=k.split('|');
  if(proto0==='varp'){for(const m of arr){const vm=(m as {mac?:string}).mac??(m.i.dev.net as {varpMac?:string}|undefined)?.varpMac??'00:1c:73:00:00:99';out.get(m.i.dev.id)!.push({...m.i,key:m.i.key+'#varp'+g0,ip:m.vip,mac:vm.toLowerCase(),vip:true,helper:undefined});}continue;} /* EOS VARP: every MLAG peer answers for the virtual gateway */
  const [g,,,proto,ver]=k.split('|');const ranked=arr.sort((a,b)=>b.prio-a.prio||ip2n(b.i.ip!)-ip2n(a.i.ip!));let win=ranked[0];
  /* incumbency: the router that was active keeps the role unless a higher-priority router preempts (A083) */
  const inc=arr.find(m=>m.i.dev.id===FHRP_HIST.get(k));if(inc&&inc!==win&&!(win.prio>inc.prio&&(win.preempt??proto==='vrrp')))win=inc;const vip=win.vip; /* the active router answers only its own configured VIP */const gn=Number(String(g).replace(/^glbp/,''));
  const vmac=proto==='glbp'?'00:07:b4:00:'+gn.toString(16).padStart(2,'0').slice(-2)+':01':proto==='vrrp'?'00:00:5e:00:01:'+gn.toString(16).padStart(2,'0').slice(-2):ver==='2'?'00:00:0c:9f:f'+(gn>>8&15).toString(16)+':'+(gn&255).toString(16).padStart(2,'0'):'00:00:0c:07:ac:'+gn.toString(16).padStart(2,'0').slice(-2);
  out.get(win.i.dev.id)!.push({...win.i,key:win.i.key+'#hsrp'+g+'.'+proto+ver,ip:vip,mac:vmac,vip:true,helper:undefined,fhrp:{group:g,iface:win.i.kind==='svi'?'Vlan'+win.i.vlan:win.i.port??win.i.name,key:k}});}
 // Out-of-band management port (mgmt0 / Management1 / GigabitEthernet0/0 / em0) in its own management VRF
 for(const d of b.devices){const m=mgmtCfg(d);if(!m||!isIp(m.ip)||!isIp(m.mask))continue;const l=out.get(d.id);if(!l)continue;
  l.push({key:pk(d.id,MGMT_PORT),dev:d,name:mgmtIfName(d),kind:'phys',port:MGMT_PORT,ip:m.ip,mask:m.mask,mac:macFor(d.id,MGMT_PORT),up:deviceOnline(d)&&!m.shutdown&&linkUp(d,MGMT_PORT),admin:!m.shutdown,speed:1000,method:'manual',...(mgmtInVrf(d)?{vrf:'management'}:{})});}
 // HA clusters (FortiGate FGCP, PAN-OS active/passive, UniFi Shadow Mode): only the active member forwards; the passive
 // keeps its data interfaces silent (no ARP, no routing) until it takes over
 for(const [dev,st] of haRoles(b,linkUp))if(st.role==='passive'){const l=out.get(dev);if(l)for(const i of l)if(!(i.port&&st.hb.includes(i.port))&&i.kind!=='loop')i.up=false;}
 return out;
}
/** Stack neighbours: the legacy backplane flag plus StackWise/Virtual-Chassis stacking cables with carrier. */
/** StackWise Virtual (Catalyst 9500/9400): two chassis in one SVL domain joined by up SVL links form one logical switch. */
export type SvlCfg={domain:number|string;/** effective switch number (the CLI writes it when the renumber reload happens) */links:string[];dad?:string[];priority?:number;switchNumber?:number;recoveryExclude?:string[];/** enhanced-PAgP dual-active detection over these trusted channel-group ids */pagp?:{trust?:number[]};/** stay in recovery after the SVL heals until a manual reload */recoveryReloadDisable?:boolean};
/** chassis that entered recovery with recovery-reload disabled: they stay shut until reloaded (power cycle) */
const svlLatch=new Map<string,number|undefined>(); /* device → bootedAt when it entered recovery */
const bootOf=(d:Device)=>(d.net as {bootedAt?:number}|undefined)?.bootedAt;
export const svlOf=(d:Device)=>(d.net as {svl?:SvlCfg}|undefined)?.svl;
export function svlState(b:Board,d:Device):{peer?:Device;formed:boolean;role:'active'|'standby'|'standalone';dualActive?:boolean;recovery?:boolean;reason:string}{
 const me=svlOf(d);if(!me?.links?.length||d.kind!=='switch')return {formed:false,role:'standalone',reason:'StackWise Virtual not configured'};
 if(!deviceOnline(d)){svlLatch.delete(d.id);return {formed:false,role:'standalone',reason:'powered off'};}
 if(svlLatch.has(d.id)&&svlLatch.get(d.id)!==bootOf(d))svlLatch.delete(d.id); /* a CLI reload (new bootedAt) clears recovery */
 const peer=b.devices.find(x=>x.id!==d.id&&x.kind==='switch'&&String(svlOf(x)?.domain)===String(me.domain));if(!peer)return {formed:false,role:'standalone',reason:`no peer in SVL domain ${me.domain}`};
 const pr=(x:Device)=>svlOf(x)?.priority??1,first=pr(d)!==pr(peer)?pr(d)>pr(peer):macFor(d.id,'bridge')<macFor(peer.id,'bridge');
 if(!deviceOnline(peer))return {peer,formed:false,role:'active',reason:`peer ${peer.name} is down — running as a single chassis`};
 // SVL configuration only takes effect after `write memory` + reload on BOTH chassis (CLI sets svlPendingReload until then)
 const pend=(x:Device)=>!!((x.net as {svlPendingReload?:boolean}|undefined)?.svlPendingReload);
 if(pend(d)||pend(peer)){const who=[d,peer].filter(pend).map(x=>x.name).join(' and ');return {formed:false,role:'standalone',peer,reason:`StackWise Virtual configured but not active yet: ${who} must save the configuration and reload`};}
 // the two chassis must have different switch numbers (switch 1 renumber 2 + reload on one of them)
 if((me.switchNumber??1)===(svlOf(peer)!.switchNumber??1))return {peer,formed:false,role:'standalone',reason:`switch number conflict: both chassis are switch ${me.switchNumber??1} — renumber one (switch ${me.switchNumber??1} renumber 2) and reload it`};
 const between=(ports:string[]|undefined,peerPorts:string[]|undefined)=>b.cables.some(c=>{const e=c.a.device===d.id?[c.a,c.b]:c.b.device===d.id?[c.b,c.a]:undefined;return !!e&&e[1].device===peer.id&&(ports??[]).includes(e[0].port)&&(peerPorts??[]).includes(e[1].port)&&linkDetail(b,c).up&&!d.disabled.includes(e[0].port)&&!peer.disabled.includes(e[1].port);});
 const healed=between(me.links,svlOf(peer)!.links);
 if(healed&&svlLatch.has(d.id))return {peer,formed:false,role:'standby',recovery:true,reason:'SVL restored, but recovery reload is disabled: this chassis stays in recovery mode until it is reloaded manually'};
 if(healed)return {peer,formed:true,role:first?'active':'standby',reason:`StackWise Virtual domain ${me.domain} up — one logical switch with ${peer.name}`};
 // enhanced PAgP: a trusted PAgP EtherChannel with members on both chassis to the same neighbour switch relays the active's ID
 const pagpDad=(()=>{const tr=me.pagp?.trust??[],tp=svlOf(peer)!.pagp?.trust??[];if(!tr.length||!tp.length)return false;
  const nbrs=(x:Device,ids:number[])=>new Set(b.cables.flatMap(c=>{const e=c.a.device===x.id?[c.a,c.b]:c.b.device===x.id?[c.b,c.a]:undefined;if(!e)return [];const g=x.net?.ifaces?.[e[0].port]?.channelGroup;
   if(!g||!ids.includes(g.id)||!['desirable','auto'].includes(g.mode)||!linkDetail(b,c).up||x.disabled.includes(e[0].port))return [];const o=at(b,e[1].device);return o&&o.kind==='switch'&&deviceOnline(o)?[o.id]:[];}));
  const a=nbrs(d,tr),z=nbrs(peer,tp);return [...a].some(x=>z.has(x));})();
 // SVL lost while both chassis run: fast-hello DAD tells the old standby to go into recovery mode (all non-excluded ports shut);
 // without DAD both stay active with the same identity (dual-active)
 const fh=between(me.dad,svlOf(peer)!.dad);
 if(fh||pagpDad){const how=fh?'fast-hello':'enhanced PAgP';if(!first&&me.recoveryReloadDisable)svlLatch.set(d.id,bootOf(d));
  return {peer,formed:false,role:first?'active':'standby',recovery:!first,reason:first?`SVL down: dual-active detected via ${how}, ${peer.name} is in recovery mode`:`SVL down: dual-active detected via ${how} — this chassis is in recovery mode (all non-excluded ports shut down)`};}
 return {peer,formed:false,role:'active',dualActive:true,reason:'SVL down and no dual-active detection link: both chassis are active (dual-active) — MEC partners see two different switches'};}
export function stackPeers(b:Board,d:Device):Device[]{const I=idx(b);if(d.kind!=='switch'||!deviceOnline(d))return [];const out:Device[]=[];
 {const sv=svlState(b,d);if(sv.formed&&sv.peer)out.push(sv.peer);}
 // backplane flag (same rule as stacking.ts backplaneNeighbors, indexed)
 if(d.stackOn&&d.stackBackplane){const below=I.byId.get(d.stackOn);if(below&&below.kind==='switch'&&deviceOnline(below))out.push(below);}
 for(const above of I.children.get(d.id)??[])if(above.kind==='switch'&&above.stackBackplane&&deviceOnline(above))out.push(above);
 for(const c of I.stackCables.get(d.id)??[]){const o=c.a.device===d.id?c.b.device:c.b.device===d.id?c.a.device:undefined;if(!o)continue;const od=at(b,o);if(!od||od.kind!=='switch'||!deviceOnline(od)||!linkDetail(b,c).up||out.includes(od))continue;out.push(od);}
 return out;}
export function backplaneClosure(b:Board,d:Device):Device[]{const seen=new Set([d.id]),q=[d],out:Device[]=[];while(q.length){for(const n of stackPeers(b,q.shift()!))if(!seen.has(n.id)){seen.add(n.id);out.push(n);q.push(n);}}return out;}

/* ---------------- Spanning tree (PVST+-style, one instance per VLAN) ---------------- */
type Bridge={rep:Device;members:Device[];mac:string;prio:number};
/** a stack is one bridge: its members and the representative the election names (rootBridge) */
export function stpBridgeOf(b:Board,d:Device):{rep:Device;members:Device[]}{const ms=[d,...backplaneClosure(b,d)].sort((x,y)=>x.id<y.id?-1:1);return {rep:ms.find(m=>!m.stackOn||!ms.some(o=>o.id===m.stackOn))??ms[0],members:ms};}
let stpOverflowOut=new Map<string,number[]>();
function buildStp(b:Board,links:Link[]):{stp:Map<string,StpState>;res:StpResult;vlans:number[]}{
 const sws=b.devices.filter(d=>d.kind==='switch');
 const group=new Map<string,Bridge>();
 for(const d of sws){if(group.has(d.id))continue;const ms=[d,...backplaneClosure(b,d)].sort((x,y)=>x.id<y.id?-1:1);const rep=ms.find(m=>!m.stackOn||!ms.some(o=>o.id===m.stackOn))??ms[0];const br={rep,members:ms,mac:macFor(rep.id,'bridge'),prio:rep.net?.stp?.priority??32768};ms.forEach(m=>group.set(m.id,br));}
 const vset=new Set<number>([1]);
 for(const d of sws){for(const p of ports(d)){if(!isL2Port(d,p))continue;const pr=portProfile(d,p);const vv=voiceOf(d,p);if(vv)vset.add(vv);if(pr.mode==='access')vset.add(pr.vlan);else{pr.allowed.forEach(v=>vset.add(v));}}Object.keys(d.net?.svis??{}).forEach(k=>Number(k)&&vset.add(Number(k)));}
 const vlans=[...vset].sort((x,y)=>x-y);
 // PVST instance limit: per switch, VLANs beyond stpInstances (highest IDs) run without spanning tree
 const over=new Map<string,number[]>();for(const d of sws){const lim=limitsOf(d).stpInstances;if(!lim)continue;
  /* the VLANs this switch carries on any L2 port: each port's candidates checked exactly once (same set as testing every VLAN × port) */
  const has=new Set<number>();for(const p of ports(d)){if(!isL2Port(d,p))continue;for(const v of carryCand(d,p))if(!has.has(v)&&egressTag(d,p,v)!==undefined)has.add(v);}
  const mine=vlans.filter(v=>has.has(v)||!!d.net?.svis?.[String(v)]);if(mine.length>lim)over.set(d.id,mine.slice(lim));}
 stpOverflowOut=over;const off=(d:Device,v:number)=>stpOff(d,v)||!!over.get(d.id)?.includes(v);
 const stp=new Map<string,StpState>(),rows:StpPortRole[]=[],rootBridge:Record<number,string>={},rootMeta:Record<number,RootMeta>={};
 const pid=(d:Device,p:string)=>{const br=group.get(d.id)!;return 128*1000+br.members.indexOf(d)*64+ports(d).indexOf(p)+1;};
 const l2=links.filter(l=>!l.stack&&((l.a.dev.kind==='switch'&&isL2Port(l.a.dev,l.a.port))||(l.b.dev.kind==='switch'&&isL2Port(l.b.dev,l.b.port))));
 /* per VLAN, only the links where at least one switch end could carry it (others contribute nothing for that VLAN); link order kept */
 const byVlan=new Map<number,Link[]>();for(const l of l2){const cs=new Set<number>();for(const e of [l.a,l.b])if(e.dev.kind==='switch'&&isL2Port(e.dev,e.port))for(const v of carryCand(e.dev,e.port))cs.add(v);for(const v of cs){const L=byVlan.get(v);if(L)L.push(l);else byVlan.set(v,[l]);}}
 for(const v of vlans){
  /* several MST regions within a bridged component: the VLAN follows the IST/CST at the boundary; sys-id-ext = MST instance (MST) or VLAN (PVST) */
  /* Junos: a switch running only RSTP takes no part in a VSTP VLAN's election (its RSTP BPDUs belong to the CST), so where some Junos
     switch runs VSTP for v, a Junos switch with no VSTP priority for v bids the default, not its RSTP bridge priority (B3 checker round 1) */
  const swB={devices:sws},bidFor=(multiReg:boolean)=>(br:Bridge):[number,string]=>{const p=stpPriority(br.rep,v,multiReg?0:undefined,swB);return [p.prio+p.inst,br.mac];};
  const cmp=(x:(number|string)[],y:(number|string)[])=>{for(let i=0;i<x.length;i++){if(x[i]<y[i])return -1;if(x[i]>y[i])return 1;}return 0;};
  type E={l:Link;a:Ep;bb:Ep;A:Bridge;B:Bridge;cost:number};
  const edges:E[]=[];
  const set=(e:Ep,s:StpState)=>{stp.set(`${e.dev.id}|${e.port}|${v}`,s);rows.push({portId:`128.${ports(e.dev).indexOf(e.port)+1}`,device:e.dev.id,port:e.port,vlan:v,role:s.role,state:s.state,cost:s.cost});};
  for(const l of byVlan.get(v)??[]){
   const ends=[l.a,l.b] as const;
   for(const [x,y] of [[ends[0],ends[1]],[ends[1],ends[0]]] as const){
    if(!(x.dev.kind==='switch'&&isL2Port(x.dev,x.port))||!carries(x.dev,x.port,v))continue;
    const cost=stpCost(l.speed);
    if(!l.up){const lg=(x.dev.net?.ifaces?.[x.port]?.guard==='loop'||(x.dev.net?.stpDefaults?.loopguard&&x.dev.net?.ifaces?.[x.port]?.guard!=='none'))&&/Unidirectional|one way/i.test(l.reason??'');set(x,lg?{role:'alternate',state:'blocking',cost,reason:`%SPANTREE-2-LOOPGUARD_BLOCK: Loop guard blocking port ${ifName(x.dev,x.port)} on VLAN ${v} (BPDUs stopped arriving: loop-inconsistent)`}:{role:'disabled',state:'disabled',cost,reason:l.reason});continue;}
    if(!(y.dev.kind==='switch'&&isL2Port(y.dev,y.port))){set(x,{role:'designated',state:'forwarding',cost});continue;}
    const mapped=classify(y.dev,y.port,egressTag(x.dev,x.port,v)!);
    if(typeof mapped==='number'&&mapped!==v){set(x,{role:'designated',state:'blocking',cost,reason:`PVID inconsistent: VLAN ${v} arrives as VLAN ${mapped} on ${y.dev.name} (native VLAN mismatch)`});continue;}
    if(mapped!==v){set(x,{role:'designated',state:'forwarding',cost});continue;}
    const back=classify(x.dev,x.port,egressTag(y.dev,y.port,v)??null);
    if(back!==v||!carries(y.dev,y.port,v)){set(x,{role:'designated',state:'forwarding',cost});continue;}
    if(off(x.dev,v)||off(y.dev,v)||group.get(x.dev.id)!.members.some(m=>off(m,v))||group.get(y.dev.id)!.members.some(m=>off(m,v))){set(x,{role:'designated',state:'forwarding',cost,reason:`spanning tree disabled for VLAN ${v}`});continue;}
    if(x===ends[0])edges.push({l,a:x,bb:y,A:group.get(x.dev.id)!,B:group.get(y.dev.id)!,cost});
   }
  }
  // components → root election → root path costs (Dijkstra); root guard: a guarded port that would become a root port
  // (it hears a superior BPDU) goes root-inconsistent and its link leaves the tree, then the election runs again
  const rootGuarded:{e:E;ep:Ep}[]=[];
  for(let pass=0;pass<8;pass++){
  const brs0=[...new Set(edges.flatMap(e=>[e.A,e.B]))],adj0=new Map<Bridge,E[]>();for(const e of edges)for(const x of [e.A,e.B]){const l=adj0.get(x)??[];if(!l.includes(e))l.push(e);adj0.set(x,l);}
  const d0=new Map<Bridge,number>(),r0=new Map<Bridge,Bridge>(),m0=new Map<Bridge,boolean>();
  for(const s0 of brs0){if(r0.has(s0))continue;const comp=[s0],q=[s0];r0.set(s0,s0);while(q.length){const n=q.shift()!;for(const e of adj0.get(n)??[]){const o:Bridge|null=e.A===n?e.B:e.B===n?e.A:null;if(o&&!r0.has(o)){r0.set(o,s0);comp.push(o);q.push(o);}}}
   const mr=new Set(comp.flatMap(b=>b.members).filter(stpIsMst).map(mstRegion)).size>1,bid0=bidFor(mr);
   const root=comp.reduce((m,x)=>cmp(bid0(x),bid0(m))<0?x:m);comp.forEach(x=>{r0.set(x,root);m0.set(x,mr);});const todo=new Set(comp);d0.set(root,0);
   while(todo.size){let u:Bridge|undefined;for(const x of todo)if(d0.has(x)&&(!u||d0.get(x)!<d0.get(u)!))u=x;if(!u)break;todo.delete(u);for(const e of adj0.get(u)??[]){const o:Bridge|null=e.A===u?e.B:e.B===u?e.A:null;if(!o||o===u)continue;const nd=d0.get(u)!+e.cost;if(!d0.has(o)||nd<d0.get(o)!)d0.set(o,nd);}}}
  let removed=false;
  for(const br of brs0){if(r0.get(br)===br)continue;const bid0=bidFor(m0.get(br)??false);let best:{t:(number|string)[];e:E;mp:Ep}|undefined;
   for(const e of adj0.get(br)??[]){if(e.A===e.B)continue;for(const side of ['a','b'] as const){const me=side==='a'?e.A:e.B,o=side==='a'?e.B:e.A,mp=side==='a'?e.a:e.bb,op=side==='a'?e.bb:e.a;if(me!==br||!d0.has(o))continue;const t=[d0.get(o)!+e.cost,...bid0(o),pid(op.dev,op.port),pid(mp.dev,mp.port)];if(!best||cmp(t,best.t)<0)best={t,e,mp};}}
   if(best&&best.mp.dev.net?.ifaces?.[best.mp.port]?.guard==='root'){rootGuarded.push({e:best.e,ep:best.mp});edges.splice(edges.indexOf(best.e),1);removed=true;break;}}
  if(!removed)break;}
  for(const g of rootGuarded){set(g.ep,{role:'alternate',state:'blocking',cost:g.e.cost,reason:`%SPANTREE-2-ROOTGUARD_BLOCK: Root guard blocking port ${ifName(g.ep.dev,g.ep.port)} on VLAN ${v} (superior BPDU received: root-inconsistent)`});const o=g.ep===g.e.a?g.e.bb:g.e.a;set(o,{role:'designated',state:'forwarding',cost:g.e.cost});}
  const brs=[...new Set(edges.flatMap(e=>[e.A,e.B]))],adjE=new Map<Bridge,E[]>();for(const e of edges)for(const x of [e.A,e.B]){const l=adjE.get(x)??[];if(!l.includes(e))l.push(e);adjE.set(x,l);}
  const dist=new Map<Bridge,number>(),rootOf=new Map<Bridge,Bridge>(),multiOf=new Map<Bridge,boolean>();
  for(const s of brs){if(rootOf.has(s))continue;const comp=[s],q=[s];rootOf.set(s,s);while(q.length){const n=q.shift()!;for(const e of adjE.get(n)??[]){const o:Bridge|null=e.A===n?e.B:e.B===n?e.A:null;if(o&&!rootOf.has(o)){rootOf.set(o,s);comp.push(o);q.push(o);}}}
   const mr=new Set(comp.flatMap(b=>b.members).filter(stpIsMst).map(mstRegion)).size>1,bidC=bidFor(mr);
   const root=comp.reduce((m,x)=>cmp(bidC(x),bidC(m))<0?x:m);comp.forEach(x=>{rootOf.set(x,root);multiOf.set(x,mr);});
   const todo=new Set(comp);dist.set(root,0);
   while(todo.size){let u:Bridge|undefined;for(const x of todo)if(dist.has(x)&&(!u||dist.get(x)!<dist.get(u)!))u=x;if(!u)break;todo.delete(u);for(const e of adjE.get(u)??[]){const o:Bridge|null=e.A===u?e.B:e.B===u?e.A:null;if(!o||o===u)continue;const nd=dist.get(u)!+e.cost;if(!dist.has(o)||nd<dist.get(o)!)dist.set(o,nd);}}
  }
  const bid=(br:Bridge)=>bidFor(multiOf.get(br)??false)(br);
  const largest=new Map<Bridge,number>();for(const br of brs)largest.set(rootOf.get(br)!,(largest.get(rootOf.get(br)!)??0)+1);
  const top=[...largest.entries()].sort((x,y)=>y[1]-x[1]||cmp(bid(x[0]),bid(y[0])))[0];
  if(top){rootBridge[v]=top[0].rep.id;const [bp,bm]=bid(top[0]);rootMeta[v]={size:top[1],p:bp,mac:bm,id:top[0].rep.id};}else{const lone=sws.find(d=>ports(d).some(p=>isL2Port(d,p)&&carries(d,p,v)));if(lone){rootBridge[v]=group.get(lone.id)!.rep.id;rootMeta[v]={lone:lone.id,id:rootBridge[v]};}}
  const rootPort=new Map<Bridge,{e:E;side:'a'|'b'}>();
  for(const br of brs){if(rootOf.get(br)===br)continue;let best:{t:(number|string)[];e:E;side:'a'|'b'}|undefined;
   for(const e of adjE.get(br)??[]){if(e.A===e.B)continue;for(const side of ['a','b'] as const){const me=side==='a'?e.A:e.B,o=side==='a'?e.B:e.A,mp=side==='a'?e.a:e.bb,op=side==='a'?e.bb:e.a;if(me!==br)continue;const t=[dist.get(o)!+e.cost,...bid(o),pid(op.dev,op.port),pid(mp.dev,mp.port)];if(!best||cmp(t,best.t)<0)best={t,e,side};}}
   if(best)rootPort.set(br,{e:best.e,side:best.side});}
  for(const e of edges){
   const ta=[dist.get(e.A)!,...bid(e.A),pid(e.a.dev,e.a.port)],tb=[dist.get(e.B)!,...bid(e.B),pid(e.bb.dev,e.bb.port)];
   const desA=cmp(ta,tb)<0;
   for(const side of ['a','b'] as const){const br=side==='a'?e.A:e.B,ep=side==='a'?e.a:e.bb,rp=rootPort.get(br);
    const isRoot=!!rp&&rp.e===e&&rp.side===side,isDes=side==='a'?desA:!desA;
    set(ep,isRoot?{role:'root',state:'forwarding',cost:e.cost}:isDes?{role:'designated',state:'forwarding',cost:e.cost}:{role:'alternate',state:'blocking',cost:e.cost,reason:'Port blocked by STP (alternate role) to prevent a Layer 2 loop'});}
  }
 }
 const res:StpResult={rootBridge,ports:rows};Object.defineProperty(res,'rootMeta',{value:rootMeta,enumerable:false}); /* for merging independent components */
 return {stp,res,vlans};
}
export const stpStateOf=(c:Ctx,d:Device,p:string,v:number):StpState|undefined=>c.stp.get(`${d.id}|${p}|${v}`);
/** VLANs whose forwarding switch links form a loop (spanning tree off): one broadcast becomes a storm. `limited` when
    storm-control on the looped ports caps it (traffic degrades but survives). */
const stormMemo=new WeakMap<Ctx,Map<number,{devices:Set<string>;limited:boolean;pps:number;levelPct:number}>>();
export function stormVlans(c:Ctx):Map<number,{devices:Set<string>;limited:boolean;/** looping broadcast rate per switch (pps) */pps:number;levelPct:number}>{let m=stormMemo.get(c);if(m)return m;m=new Map();
 const fwd=(e:Ep,v:number)=>{const st=stpStateOf(c,e.dev,e.port,v);return isL2Port(e.dev,e.port)&&egressTag(e.dev,e.port,v)!==undefined&&(!st||st.state==='forwarding');};
 for(const v of c.vlans){const ls=c.links.filter(l=>!l.stack&&l.up&&l.a.dev.kind==='switch'&&l.b.dev.kind==='switch'&&fwd(l.a,v)&&fwd(l.b,v));if(ls.length<2)continue;
  const parent=new Map<string,string>(),find=(x:string):string=>{while(parent.has(x)&&parent.get(x)!==x)x=parent.get(x)!;return x;};let hit:Link|undefined;
  for(const l of ls){const a=find(l.a.dev.id),b=find(l.b.dev.id);if(a===b){hit=l;break;}parent.set(a,b);}
  if(!hit)continue;const root=find(hit.a.dev.id),devs=new Set<string>();for(const l of ls)for(const e of [l.a,l.b])if(find(e.dev.id)===root)devs.add(e.dev.id);
  // storm-control level for this VLAN: per-VLAN override (storm.vlans[v]) else the port's broadcast level; the loop keeps
  // circulating at the lowest level on its path (64-byte frames → pps), unlimited = line rate
  const lvl=(e:Ep)=>{const st=(e.dev.net?.ifaces?.[e.port] as {storm?:{broadcast?:number;vlans?:Record<string,number>}}|undefined)?.storm;const dv=(e.dev.net as {storm?:{vlans?:Record<string,{broadcast?:number}>}}|undefined)?.storm?.vlans?.[String(v)]; /* Junos: per-VLAN storm control on the device */
   return st?.vlans?.[String(v)]??dv?.broadcast??st?.broadcast??100;};
  let level=100,spd=0;for(const l of ls)for(const e of [l.a,l.b])if(devs.has(e.dev.id)){level=Math.min(level,lvl(e));spd=Math.max(spd,l.speed);}
  const lim=level<100;const pps=Math.round(level/100*spd*1e6/8/84); /* 64 B frame + 20 B preamble/IFG */
  m.set(v,{devices:devs,limited:lim,pps,levelPct:level});}
 stormMemo.set(c,m);return m;}

/* ---------------- Layer 2 delivery ---------------- */
export type Frame={src:string;dst:string;kind:PduKind;summary:string;l3:string[];pdu?:Pdu;size?:number /*L3 bytes*/};
/** IPv6 frames reach an interface that has IPv6 but no IPv4 address */
const V6KINDS=new Set<PduKind>(['ICMPv6','NDP','DHCPv6','OSPFv3']);
const ip6On=(i:L3If)=>{const n=i.dev.net;const c=(i.kind==='svi'?n?.svis?.[String(i.vlan)]?.ipv6:i.kind==='sub'?n?.ifaces?.[i.port??'']?.sub?.[i.name.split('.').pop()??'']?.ipv6:n?.ifaces?.[i.port??'']?.ipv6) as {enable?:boolean;addresses?:unknown[];autoconfig?:unknown;dhcp?:boolean}|undefined;return !!c&&!!(c.enable||c.addresses?.length||c.autoconfig||c.dhcp);};
/** frames mirrored to a SPAN analyser (cleared by the caller) */
export const spanSeen:{device:string;session:number;summary:string}[]=[];
/** serial links whose line protocol is down (carrier may be up): cable id → why */
export const serialDown=new Map<string,{reason:string;carrier:boolean}>();
const hostName=(d:Device)=>d.name;
/** CHAP/PAP between two PPP ends: does `auth`'s side accept `peer`? */
/** the clear-text a PPP CHAP/PAP check needs: type 0 (plain) or type 7 (reversible); a type 5/8/9 hash cannot be used (IOS) */
const pppClear=(u:{secret?:string;secretType?:string|number}|undefined):string|undefined=>{if(!u||u.secret===undefined)return undefined;const t=u.secretType===undefined?'0':String(u.secretType);
 return t==='0'?u.secret:t==='7'?type7Decode(u.secret):undefined;};
function pppAuth(auth:Device,ac:import('./types.ts').IfaceCfg|undefined,peer:Device,pc:import('./types.ts').IfaceCfg|undefined):string|undefined{
 const methods=ac?.ppp?.auth??[];if(!methods.length)return;const users=auth.net?.users??[];
 const m=methods[0];
 if(m==='chap'){const peerName=pc?.ppp?.chapHostname??hostName(peer);const u=users.find(x=>x.name===peerName);if(!u)return `%PPP-4-AUTH: CHAP failed on ${auth.name}: no username ${peerName} configured`;
  const mine=pppClear(u as never);if(mine===undefined)return `%PPP-4-AUTH: CHAP failed on ${auth.name}: username ${peerName} uses a hashed secret (type ${(u as {secretType?:string|number}).secretType}) — CHAP needs a clear-text or type 7 password`;
  const peerSecret=pc?.ppp?.chapPassword??pppClear((peer.net?.users??[]).find(x=>x.name===(ac?.ppp?.chapHostname??hostName(auth))) as never);if(mine!==(peerSecret??'\u0000'))return `%PPP-4-AUTH: CHAP authentication failed on ${auth.name}: ${peerName}'s secret does not match`;return;}
 const sent=pc?.ppp?.papSent;if(!sent)return `PAP failed on ${auth.name}: ${peer.name} sends no PAP username (ppp pap sent-username)`;const u=users.find(x=>x.name===sent.user);if(!u||pppClear(u as never)!==sent.password)return `%PPP-4-AUTH: PAP authentication failed on ${auth.name} for user ${sent.user}${u&&pppClear(u as never)===undefined?' (hashed secret: PAP needs a clear-text or type 7 password)':''}`;return;}
export function serialState(b:Board,cb:import('../board.ts').Cable,l:Link):{reason?:string;carrier:boolean;dce?:string;clock?:number;encap:[string,string]}{
 const dceEp=serialDce(cb);const ends=[l.a,l.b];const cfg=(e:Ep)=>e.dev.net?.ifaces?.[e.port];
 const enc=(e:Ep)=>cfg(e)?.encapsulation??'hdlc';const encap:[string,string]=[enc(l.a),enc(l.b)];
 const dce=ends.find(e=>dceEp&&e.dev.id===dceEp.device&&e.port===dceEp.port);const clock=dce?cfg(dce)?.clockRate:undefined;
 if(!dce||!clock)return {carrier:false,encap,...(dce?{dce:dce.dev.id}:{}),reason:`no clock on the serial link: the DCE end${dce?` (${dce.dev.name} ${ifName(dce.dev,dce.port)})`:''} needs \`clock rate\` — line protocol down`};
 if(encap[0]!==encap[1])return {carrier:true,encap,dce:dce.dev.id,clock,reason:`encapsulation mismatch: ${encap[0].toUpperCase()} on ${l.a.dev.name}, ${encap[1].toUpperCase()} on ${l.b.dev.name} — line protocol down`};
 if(encap[0]==='ppp'){const r1=pppAuth(l.a.dev,cfg(l.a),l.b.dev,cfg(l.b))??pppAuth(l.b.dev,cfg(l.b),l.a.dev,cfg(l.a));if(r1)return {carrier:true,encap,dce:dce.dev.id,clock,reason:`${r1} — line protocol down (LCP open, authentication failed)`};}
 void b;return {carrier:true,encap,dce:dce.dev.id,clock};}
// ------------------------------------------------------------------ object tracking / IP SLA
let TRACK_DOWN=new Set<string>();
const standbyTracked=(d:Device)=>Object.values(d.net?.ifaces??{}).some(f=>Object.values(f.standby??{}).some(g=>g.track?.length))||Object.values(d.net?.svis??{}).some(f=>Object.values(f.standby??{}).some(g=>g.track?.length));
/** IP SLA icmp-echo reachability: hop-by-hop over the routing tables (owner of the next hop on the connected subnet) */
export function slaReach(c:Ctx,d:Device,target:string,source?:string):{ok:boolean;detail:string}{let cur=d;
 for(let hop=0;hop<16;hop++){if((c.ifs.get(cur.id)??[]).some(i=>i.up&&i.ip===target))return {ok:true,detail:`echo reply from ${target} (${hop} hop${hop===1?'':'s'})`};
  const r=lookupRoute(c,cur,target);if(!r)return {ok:false,detail:`${cur.name}: no route to ${target}`};
  const nh=r.nextHop??target,eg=(c.ifs.get(cur.id)??[]).find(i=>i.name===r.iface&&i.up);if(!eg)return {ok:false,detail:`${cur.name}: exit interface ${r.iface} down`};
  let nxt:Device|undefined;for(const [id,l] of c.ifs){const o=l.find(i=>i.up&&i.ip===nh&&eg.ip&&eg.mask&&sameNet(i.ip,eg.ip,eg.mask));if(o){nxt=c.b.devices.find(x=>x.id===id);break;}}
  if(!nxt)return {ok:false,detail:`${cur.name}: next hop ${nh} does not answer ARP`};if(nxt.id===cur.id)return {ok:false,detail:'routing loop'};cur=nxt;}
 void source;return {ok:false,detail:'TTL exceeded'};}
export function trackStates(c:Ctx):Map<string,Map<string,{up:boolean;what:string;detail:string}>>{const out=new Map<string,Map<string,{up:boolean;what:string;detail:string}>>();
 for(const d of c.b.devices){const tr=d.net?.track;if(!tr)continue;const m=new Map<string,{up:boolean;what:string;detail:string}>();out.set(d.id,m);
  for(const [k,t] of Object.entries(tr)){if(t.type==='interface'){const i=(c.ifs.get(d.id)??[]).find(x=>[x.name,shortIf(x.name),x.port].includes(t.iface));const up=!!i?.up&&(t.what!=='ip-routing'||!!i.ip);m.set(k,{up,what:`interface ${t.iface} ${t.what}`,detail:i?(up?'Up':'Down'):'interface does not exist'});}
   else if(t.type==='route'){const up=(c.rib.get(d.id)??[]).some(r=>r.prefix===t.prefix&&r.mask===t.mask);m.set(k,{up,what:`ip route ${t.prefix} ${t.mask} reachability`,detail:up?'route present':'no route'});}
   else{const sla=d.net?.ipSla?.[String(t.sla)];if(!sla||!sla.scheduled){m.set(k,{up:false,what:`ip sla ${t.sla} ${t.what}`,detail:sla?'operation not scheduled (ip sla schedule … start-time now)':'IP SLA operation does not exist'});continue;}
    const r=slaReach(c,d,sla.target,sla.source);m.set(k,{up:r.ok,what:`ip sla ${t.sla} ${t.what}`,detail:r.ok?`OK — ${r.detail}`:`Timeout — ${r.detail}`});}}}
 return out;}
// ------------------------------------------------------------------ PPPoE (client dialer ↔ BRAS)
/* PADI is broadcast from the client's Ethernet port; the first device with a PPPoE server answers (PADO/PADR/PADS), LCP
   authenticates (PAP/CHAP against the server's users) and IPCP hands out the next pool address. The Dialer interface takes
   the address (/32) and the server a Virtual-Access interface with the gateway; packets then cross the same Ethernet. */
function applyPppoe(c:Ctx){const clients=c.b.devices.filter(d=>d.net?.dialers&&deviceOnline(d));if(!clients.length)return;c.pppoe=new Map();
 const used=new Map<string,number>();
 for(const d of clients){const out:NonNullable<Ctx['pppoe']> extends Map<string,infer V>?V:never=[];c.pppoe.set(d.id,out);
  for(const [k,dl] of Object.entries(d.net!.dialers!)){const name='Dialer'+k;const port=Object.entries(d.net?.ifaces??{}).find(([,f])=>f.pppoe?.client?.dialPool===dl.pool)?.[0];
   if(!port){out.push({iface:'-',dialer:name,state:'DOWN',reason:`no Ethernet interface with pppoe-client dial-pool-number ${dl.pool}`});continue;}
   const eth=(c.ifs.get(d.id)??[]).find(i=>i.port===port&&i.kind==='phys');if(!eth?.up){out.push({iface:ifName(d,port),dialer:name,state:'DOWN',reason:'Ethernet link down'});continue;}
   const heard=deliver(c,null,null,eth,{src:eth.mac,dst:BCAST,kind:'PPPoE',summary:'PPPoE PADI',l3:[]});const srv=heard.find(i=>i.dev.net?.pppoeServer&&deviceOnline(i.dev));
   if(!srv){out.push({iface:ifName(d,port),dialer:name,state:'PADI',reason:'PADI unanswered: no PPPoE access concentrator on this link'});continue;}
   const ps=srv.dev.net!.pppoeServer!;
   if(ps.auth){const users=ps.users??srv.dev.net?.users?.map(u=>({name:u.name,password:pppClear(u as never)??'\u0000hashed'}))??[];
    const cred=ps.auth==='chap'?{user:dl.ppp?.chapHostname??d.name,pass:dl.ppp?.chapPassword}:{user:dl.ppp?.papSent?.user,pass:dl.ppp?.papSent?.password};
    if(!cred.user||!users.some(u=>u.name===cred.user&&u.password===cred.pass)){out.push({iface:ifName(d,port),dialer:name,state:'AUTH-FAIL',server:srv.dev.name,reason:`${ps.auth.toUpperCase()} authentication failed for ${cred.user??'(no username)'}`});continue;}}
   const n=(used.get(srv.dev.id)??0);used.set(srv.dev.id,n+1);const ip=n2ip(ip2n(ps.pool.start)+n);if(ip2n(ip)>ip2n(ps.pool.end)){out.push({iface:ifName(d,port),dialer:name,state:'DOWN',server:srv.dev.name,reason:'IPCP: address pool exhausted'});continue;}
   const dlIf:L3If={key:pk(d.id,name),dev:d,name,kind:'phys',port,ip:dl.ip==='negotiated'?ip:(isIp(dl.ip)?dl.ip:ip),mask:'255.255.255.255',mac:eth.mac,up:true,admin:true,speed:eth.speed,method:'manual',pppPeer:ps.gateway};
   const list=c.ifs.get(d.id)!;list.unshift(dlIf);c.macOwners.set(eth.mac,[dlIf,...(c.macOwners.get(eth.mac)??[])]);
   const vaName='Virtual-Access'+(n+1);const sl=c.ifs.get(srv.dev.id)!;if(!sl.some(i=>i.ip===ps.gateway&&i.port===srv.port)){const va:L3If={key:pk(srv.dev.id,vaName),dev:srv.dev,name:vaName,kind:'phys',port:srv.port,ip:ps.gateway,mask:netMaskOf(ps.pool.start,ps.pool.end),mac:srv.mac,up:true,admin:true,speed:srv.speed,method:'manual'};sl.unshift(va);c.macOwners.set(srv.mac,[va,...(c.macOwners.get(srv.mac)??[])]);}
   out.push({iface:ifName(d,port),dialer:name,state:'UP',ip:dlIf.ip,peer:ps.gateway,server:srv.dev.name});}}}
/** smallest subnet holding a pool range (for the access concentrator's Virtual-Access address) */
const netMaskOf=(a:string,z:string)=>{let len=30;while(len>8&&netOf(a,lenMaskStr(len))!==netOf(z,lenMaskStr(len)))len--;return lenMaskStr(len-1);};
const lenMaskStr=(len:number)=>n2ip(len<=0?0:(0xffffffff<<(32-len))>>>0);
export class Rec{events:SimEvent[]=[];t=0;storm=false;flaps=0;stormEvents=0;
 emit(e:Omit<SimEvent,'seq'|'time'>){this.events.push({seq:this.events.length+1,time:Math.round(this.t*1000)/1000,...e});}}
export type MacStore={lookup(d:Device,vlan:number,mac:string):string|undefined;learn(d:Device,vlan:number,mac:string,port:string):string|undefined;
 /** port-security: decide on a source MAC arriving on a port */secure?(d:Device,port:string,vlan:number,mac:string):'ok'|'protect'|'restrict'|'shutdown';
 /** runtime err-disabled port (e.g. port-security shutdown) */down?(d:Device,port:string):boolean;
 /** storm-control action shutdown */stormShutdown?(d:Device,port:string,level:number):void;
 /** MAC table at capacity: this new address is not learned */full?(d:Device,vlan:number,mac:string):boolean;
 /** ingress filters on an access-layer switch port: a reason string drops the frame (DHCP snooping, DAI, IP Source Guard) */filter?(d:Device,port:string,vlan:number,f:Frame):string|undefined};
const l2line=(f:Frame,tag:number|null)=>`Layer 2: Ethernet II ${f.src} → ${f.dst}${tag!==null?`, 802.1Q tag VLAN ${tag}`:''}`;
export const hopDelay=(l:Link,size=64)=>0.05+8/Math.max(10,l.speed)+(size*8)/(l.speed*1000);
export const STORM_CAP=300;
export const stpOff=(d:Device,v:number)=>!!d.net?.stp?.disabledVlans?.includes(v);
const portLabel0=(d:Device,p:string)=>p.startsWith('Stack:')?'StackPort':p==='CPU'?'CPU':ifName(d,p);

/** Deliver one frame from an L3 interface through the Layer 2 domain; returns the L3 interfaces that accept it. */
/* per-context memo of the port names frame events print (a context is one board content: names cannot change under it) */
const PORT_LABELS=new WeakMap<Ctx,Map<string,string>>();
export function deliver(c:Ctx,mac:MacStore|null,rec:Rec|null,from:L3If,f:Frame):L3If[]{
 useLanes(c.b);
 let PL=PORT_LABELS.get(c);if(!PL){PL=new Map();PORT_LABELS.set(c,PL);}const plm=PL;
 const portLabel=(d:Device,p:string)=>{const k=d.id+'|'+p;let v=plm.get(k);if(v===undefined){v=portLabel0(d,p);plm.set(k,v);}return v;};
 const hm=new Map<number|null,ReturnType<typeof headers>>();
 const recv:L3If[]=[],visited=new Set<string>(),bcast=f.dst===BCAST||f.dst.startsWith('01:')||f.dst.startsWith('33:33:')||f.dst.startsWith('09:00:2b:');let budget=4000; /* IPv6 (33:33:…) and OSI All-IS (09:00:2b:…) multicast flood/accept at L2 */
 const ifs=(d:Device)=>c.ifs.get(d.id)??[];
 const accept=(i:L3If)=>i.up&&(bcast||i.mac===f.dst);
 const H=(tag:number|null)=>{let h=hm.get(tag);if(!h){h=headers(f.pdu,{src:f.src,dst:f.dst,tag});hm.set(tag,h);}return h.map(x=>({...x,fields:x.fields.map(y=>[...y] as typeof y)}));}; /* built once per tag; each event gets its own copy */
 const inLayers=(d:Device,port:string,tag:number|null)=>[...f.l3,l2line(f,tag),`Layer 1: Port ${portLabel(d,port)}`];
 const drop=(d:Device,port:string,reason:string,tag:number|null,last?:string)=>rec?.emit({device:d.id,fromPort:port,...(last?{lastDevice:last}:{}),kind:f.kind,summary:f.summary,layers:{in:inLayers(d,port,tag),out:[]},headers:H(tag),action:'drop',reason});
 const push=(i:L3If)=>{if(!recv.some(x=>x.key===i.key))recv.push(i);};
 const sendOut=(d:Device,port:string,tag:number|null,inL:string[],action:SimEvent['action'],last?:string)=>{
  if(rec?.storm&&++rec.stormEvents>STORM_CAP)return;
  const pe=c.peer.get(pk(d.id,port));
  if(!pe){drop(d,port,`${ifName(d,port)} has no cable connected`,tag,last);return;}
  if(!pe.link.up){drop(d,port,`Interface down: ${pe.link.reason}`,tag,last);return;}
  {const nb=(d.net?.ifaces?.[port] as {nacBlocked?:string}|undefined)?.nacBlocked;if(nb){drop(d,port,nb,tag,last);return;}} /* 802.1X: an unauthorized port sends nothing but EAPOL */
  if(f.size&&d.kind==='switch'&&isL2Port(d,port)){const m=Math.min((d.net?.ifaces?.[port] as {mtu?:number}|undefined)?.mtu??limitsOf(d).mtu??1500,limitsOf(d).jumboMtu??9216);if(f.size>m){drop(d,port,`giant: ${f.size}-byte packet exceeds MTU ${m} on ${ifName(d,port)} (configure jumbo MTU)`,tag,last);return;}}
  if(mac?.down?.(d,port)||mac?.down?.(pe.peer.dev,pe.peer.port)){drop(d,port,'Interface err-disabled (port-security violation)',tag,last);return;}
  let far=pe.peer,mcab=pe.link.cables[0];
  if(pe.link.members){const mine=pe.link.members.filter(m=>(m.aDev??pe.link.a.dev).id===d.id||(m.bDev??pe.link.b.dev).id===d.id);if(mine.length){const P=f.pdu,ipr=P?.ip,pr=ipr?.proto===6?'tcp':ipr?.proto===17?'udp':'icmp'; /* same per-vendor load-balance policy as the traffic simulator */
    const m=pe.link.members[lagMember(pe.link,d,{srcMac:f.src,dstMac:f.dst,srcIp:ipr?.src??'',dstIp:ipr?.dst??'',proto:pr,sport:P?.tcp?.sport??P?.udp?.sport??P?.icmp?.id??0,dport:P?.tcp?.dport??P?.udp?.dport??0})];const aSide=(m.aDev??pe.link.a.dev).id===d.id;
    far={dev:aSide?(m.bDev??pe.link.b.dev):(m.aDev??pe.link.a.dev),port:aSide?m.b:m.a};mcab=m.cable;port=aSide?m.a:m.b;}}
  rec?.emit({device:d.id,...(last?{lastDevice:last}:{}),cable:pe.link.stack?undefined:mcab,fromPort:port,toPort:pe.peer.port,nextDevice:pe.peer.dev.id,kind:f.kind,summary:f.summary,layers:{in:inL,out:[...f.l3,l2line(f,tag),`Layer 1: Port ${portLabel(d,port)}${pe.link.cables.length>1?' (via passive patch panel)':''}`]},headers:H(tag),action});
  if(rec)rec.t+=hopDelay(pe.link);
  arrive(far,tag,pe.link,d.id);
 };
 const arrive=(ep:Ep,tag:number|null,link:Link,last:string)=>{
  if(--budget<0)return;const d=ep.dev,inL=inLayers(d,ep.port,tag);
  if(link.stack||isL2Port(d,ep.port)){
   {const nb=(d.net?.ifaces?.[ep.port] as {nacBlocked?:string}|undefined)?.nacBlocked;if(nb){drop(d,ep.port,nb,tag,last);return;}}
   const v=link.stack?tag!:classify(d,ep.port,tag);
   if(typeof v==='string'){drop(d,ep.port,v,tag,last);return;}
   if(link.stack&&visited.has(d.id+'|'+v))return; /* already switched by this stack member: the ring copy is discarded before learning */
   if(!link.stack){const st=stpStateOf(c,d,ep.port,v);if(st&&st.state!=='forwarding'){drop(d,ep.port,st.reason??`Port ${st.state} by STP`,tag,last);return;}}
   {const sv=stormVlans(c).get(v);if(!bcast&&sv&&!sv.limited&&sv.devices.has(d.id)){ /* broadcasts play out the storm below; unicast is lost in it */if(rec){rec.storm=true;}drop(d,ep.port,`broadcast storm in VLAN ${v}: looped frames saturate the links and the switch CPU (MAC addresses flapping) — frame lost`,tag,last);return;}}
   {const flt=mac?.filter?.(d,ep.port,v,f);if(flt){drop(d,ep.port,flt,tag,last);return;}} /* DHCP snooping / DAI / IP Source Guard */
   if(d.net?.vtp&&v!==1&&v<1002){const db=vtpOf(c).get(d.id);if(db&&!(String(v) in db.vlans)){drop(d,ep.port,`VLAN ${v} is not in ${d.name}'s VLAN database${db.updater?` (VTP: database overwritten by ${db.updater}, revision ${db.revision})`:''} — port inactive`,tag,last);return;}}
   const sec=mac?.secure?.(d,ep.port,v,f.src)??'ok';
   if(sec!=='ok'){drop(d,ep.port,sec==='shutdown'?`%PORT_SECURITY-2-PSECURE_VIOLATION: MAC ${f.src} on ${ifName(d,ep.port)} — port err-disabled`:sec==='restrict'?`port-security restrict: frame from unknown MAC ${f.src} dropped (violation counted)`:`port-security protect: frame from unknown MAC ${f.src} dropped`,tag,last);return;}
   if(mac?.full?.(d,v,f.src)&&rec&&!rec.events.some(e=>e.device===d.id&&/MAC table full/.test(e.reason??'')))rec.emit({device:d.id,lastDevice:last,fromPort:ep.port,kind:f.kind,summary:`%SW_MATM-4-MACTABLE_FULL: ${f.src} not learned in VLAN ${v}`,layers:{in:inL,out:[]},headers:H(tag),action:'learn',reason:'MAC table full: address not learned, frames to it are flooded'});
   // storm-control drops a looped broadcast copy at ingress, before it can re-learn (and flap) the source MAC
   if(bcast&&!link.stack&&visited.has(d.id+'|'+v)){const sc=(d.net?.ifaces?.[ep.port] as {storm?:{broadcast?:number;action?:string}}|undefined)?.storm;if(sc?.broadcast!==undefined&&sc.broadcast<100){if(sc.action==='shutdown')mac?.stormShutdown?.(d,ep.port,sc.broadcast);drop(d,ep.port,`storm-control: broadcast above ${sc.broadcast}% of ${ifName(d,ep.port)} suppressed${sc.action==='shutdown'?' — port err-disabled':''}`,tag,last);return;}}
   const prev=mac?.full?.(d,v,f.src)?undefined:mac?.learn(d,v,f.src,ep.port);
   if(prev&&prev!==ep.port&&rec){rec.flaps++;if(rec.flaps<=5)rec.emit({device:d.id,lastDevice:last,fromPort:ep.port,kind:f.kind,summary:`%SW_MATM-4-MACFLAP_NOTIF: Host ${f.src} in vlan ${v} is flapping between port ${portLabel(d,prev)} and port ${portLabel(d,ep.port)}`,layers:{in:inL,out:[]},headers:H(tag),action:'learn',reason:'MAC address flapping (Layer 2 loop)'});}
   forward(d,v,ep.port,inL,last);return;
  }
  // IP phone: a tiny 3-port switch — SW port (Cu1), PC port (Cu2) and the phone CPU (tagged with the voice VLAN)
  if(d.kind==='phone'){const own=ifs(d).find(i=>i.kind==='nic'),vt=own?.vlan??null;
   const toCpu=()=>{rec?.emit({device:d.id,lastDevice:last,fromPort:ep.port,kind:f.kind,summary:f.summary,layers:{in:inL,out:[]},headers:H(tag),action:'receive'});push(own!);};
   if(ep.port==='Cu1'){if(tag!==null&&tag!==vt){drop(d,ep.port,`phone discards 802.1Q frame for VLAN ${tag}`,tag,last);return;}
    if(tag===vt&&own&&accept(own)){toCpu();if(!bcast||vt!==null)return;}
    if(tag===null&&c.peer.has(pk(d.id,'Cu2'))&&(bcast||own?.mac!==f.dst))sendOut(d,'Cu2',null,inL,bcast?'flood':'forward',last);return;}
   if(tag!==null){drop(d,ep.port,`phone PC port discards 802.1Q-tagged frame (VLAN ${tag})`,tag,last);return;}
   if(vt===null&&own&&accept(own)){toCpu();if(!bcast)return;}
   sendOut(d,'Cu1',null,inL,bcast?'flood':'forward',last);return;}
  // Wi-Fi AP with SSIDs: bridges each SSID to its VLAN on the uplink (tagged unless it is the AP's native VLAN)
  if(d.kind==='ap'&&(d.net?.ssids?.length)){const nat=apNative(c,d),own=ifs(d).find(i=>i.kind==='nic');
   const assoc=c.links.filter(l=>l.wifi&&l.b.dev.id===d.id);
   const toClient=(l:Link)=>{rec?.emit({device:d.id,lastDevice:last,fromPort:l.b.port,toPort:'WLAN',nextDevice:l.a.dev.id,kind:f.kind,summary:f.summary,layers:{in:inL,out:[...f.l3,l2line(f,null),`Layer 1: 802.11ax radio, SSID ${l.wifi!.ssid}`]},headers:H(null),action:bcast?'flood':'forward'});if(rec)rec.t+=hopDelay(l);arrive(l.a,null,l,d.id);};
   const macOf=(l:Link)=>c.ifs.get(l.a.dev.id)?.[0]?.mac;
   if(ep.port.startsWith('SSID:')){const ssid=ep.port.slice(5),s=d.net.ssids.find(x=>x.name===ssid);if(!s){drop(d,ep.port,`SSID ${ssid} is not configured`,null,last);return;}let local=false;
    for(const l of assoc)if(l.wifi!.ssid===ssid&&l.a.dev.id!==last&&(bcast||macOf(l)===f.dst)){toClient(l);if(!bcast)local=true;}
    if(s.vlan===nat&&own&&accept(own)){rec?.emit({device:d.id,lastDevice:last,fromPort:ep.port,kind:f.kind,summary:f.summary,layers:{in:inL,out:[]},headers:H(null),action:'receive'});push(own);if(!bcast)return;}
    if(!local)sendOut(d,'Cu1',s.vlan===nat?null:s.vlan,inL,bcast?'flood':'forward',last);return;}
   const v=tag===null?nat:tag;
   if(v===nat&&own&&accept(own)){rec?.emit({device:d.id,lastDevice:last,fromPort:ep.port,kind:f.kind,summary:f.summary,layers:{in:inL,out:[]},headers:H(tag),action:'receive'});push(own);if(!bcast)return;}
   let any=false;for(const l of assoc)if(l.wifi!.vlan===v&&(bcast||macOf(l)===f.dst)){toClient(l);any=true;}
   if(!any&&!bcast&&!(v===nat&&own?.mac===f.dst))drop(d,ep.port,tag!==null&&!d.net.ssids.some(x=>x.vlan===tag)?`AP has no SSID mapped to VLAN ${tag}`:'no associated client with that MAC',tag,last);return;}
  // a gateway with built-in Wi-Fi: the SSID is bridged straight onto its LAN/VLAN interface
  if(ep.port.startsWith('SSID:')&&link.wifi&&d.kind!=='ap'){const t=gwIfFor(c,d,link.wifi.vlan);if(!t){drop(d,ep.port,'no LAN interface for this SSID',tag,last);return;}
   if(!accept(t)){drop(d,ep.port,'destination MAC does not match this interface (frame ignored)',tag,last);return;}rec?.emit({device:d.id,lastDevice:last,fromPort:ep.port,kind:f.kind,summary:f.summary,layers:{in:inL,out:[]},headers:H(tag),action:'receive'});push(t);return;}
  let cand=ifs(d).filter(i=>i.port===ep.port&&i.kind!=='svi'&&i.kind!=='loop');
  // a frame on any member of a bundle reaches the bundle's interface (bond0 / Port-channel)
  if(!cand.length&&link.members){const mem=(i:L3If)=>link.members!.some(m=>(m.a===i.port&&(m.aDev??link.a.dev).id===d.id)||(m.b===i.port&&(m.bDev??link.b.dev).id===d.id));cand=ifs(d).filter(i=>i.kind!=='svi'&&i.kind!=='loop'&&mem(i));}
  const pickT=(xs:L3If[])=>xs.find(i=>i.mac===f.dst&&i.up)??xs[0]; /* the HSRP/VRRP virtual MAC owns its frames */
  /* a NIC that tags its own frames (IP phone voice VLAN, Windows `-VlanID`) accepts frames tagged with that VLAN; a vlanTag NIC ignores untagged ones */
  const tagsOwn=(i:L3If)=>i.kind==='nic'&&!!(i.dev.net?.host as {vlanTag?:number}|undefined)?.vlanTag;
  const t=tag===null?pickT(cand.filter(i=>(i.kind==='nic'&&!tagsOwn(i))||i.kind==='phys')):pickT(cand.filter(i=>(i.kind==='sub'||i.kind==='nic')&&i.vlan===tag));
  if(!t||(!t.ip&&t.kind!=='nic'&&f.kind!=='PPPoE'&&!(V6KINDS.has(f.kind)&&ip6On(t)))){drop(d,ep.port,tag===null?(cand.some(i=>i.kind==='sub')?'untagged frame: no IP on the physical interface (only dot1Q subinterfaces)':'no IP address on the receiving interface'):isHostDev(d)?`host NIC discards 802.1Q-tagged frame (VLAN ${tag})`:`no subinterface with encapsulation dot1Q ${tag}`,tag,last);return;}
  if(!accept(t)){rec?.emit({device:d.id,lastDevice:last,fromPort:ep.port,kind:f.kind,summary:f.summary,layers:{in:inL,out:[]},headers:H(tag),action:'drop',reason:'destination MAC does not match this interface (frame ignored)'});return;}
  rec?.emit({device:d.id,lastDevice:last,fromPort:ep.port,kind:f.kind,summary:f.summary,layers:{in:inL,out:[]},headers:H(tag),action:'receive'});
  push(t);
  for(const x of cand)if(x.vip&&x!==t&&accept(x))push(x);
 };
 const forward=(d:Device,v:number,inPort:string,inL:string[],last?:string)=>{
  const vk=d.id+'|'+v;
  if(visited.has(vk)&&inPort.startsWith('Stack:'))return; /* a stack ring is one logical switch, not a loop */
  if(visited.has(vk)){
   if(bcast){const sc=(d.net?.ifaces?.[inPort] as {storm?:{broadcast?:number;action?:string}}|undefined)?.storm;
    if(sc?.broadcast!==undefined&&sc.broadcast<100&&!inPort.startsWith('Stack:')){if(sc.action==='shutdown')mac?.stormShutdown?.(d,inPort,sc.broadcast);drop(d,inPort,`storm-control: broadcast above ${sc.broadcast}% of ${ifName(d,inPort)} suppressed${sc.action==='shutdown'?' — port err-disabled':''}`,null,last);return;}}
   if(bcast&&rec){if(!rec.storm){rec.storm=true;rec.emit({device:d.id,lastDevice:last,fromPort:inPort,kind:f.kind,summary:`Broadcast storm in VLAN ${v}`,layers:{in:inL,out:[]},headers:H(null),action:'flood',reason:'broadcast storm: frames loop forever without STP'});}if(rec.stormEvents>STORM_CAP)return;}
   else{drop(d,inPort,'loop suppressed (frame already seen on this switch)',null,last);return;}
  }
  visited.add(vk);
  const svis=ifs(d).filter(i=>i.kind==='svi'&&i.vlan===v),svi=svis.find(i=>inPort!=='CPU'&&accept(i))??svis[0];
  if(inPort!=='CPU')for(const x of svis)if(x!==svi&&x.vip&&accept(x))push(x); // HSRP virtual gateway on the same SVI
  if(svi&&inPort!=='CPU'&&accept(svi)){rec?.emit({device:d.id,...(last?{lastDevice:last}:{}),fromPort:inPort,kind:f.kind,summary:f.summary+` (to ${svi.name})`,layers:{in:inL,out:[]},headers:H(null),action:'receive'});push(svi);if(!bcast)return;}
  // SPAN: a copy of what enters (rx) / leaves (tx) a monitored port or VLAN goes out of the destination port to the analyser;
  // the destination port itself carries no normal traffic
  const spans=d.net?.span??[];const spanDest=new Set(spans.map(x=>x.dest).filter((x):x is string=>!!x));
  const mirror=(port:string,dir:'rx'|'tx')=>{for(const sp of spans){if(!sp.dest)continue;if(!sp.sources.some(x=>'vlan' in x?x.vlan===v:x.port===port&&(x.dir==='both'||x.dir===dir)))continue;
    const pe=c.peer.get(pk(d.id,sp.dest));if(!pe?.link.up)continue;rec?.emit({device:d.id,fromPort:port,toPort:sp.dest,nextDevice:pe.peer.dev.id,kind:f.kind,summary:`SPAN session ${sp.session}: copy of ${f.summary} (${dir} on ${ifName(d,port)}) → ${ifName(d,sp.dest)}`,layers:{in:inL,out:inL},headers:H(null),action:'forward'});
    const an=(c.ifs.get(pe.peer.dev.id)??[]).find(i=>i.port===pe.peer.port);if(an&&isHostDev(an.dev)){spanSeen.push({device:an.dev.id,session:sp.session,summary:f.summary});if(spanSeen.length>500)spanSeen.splice(0,100);}}};
  if(spans.length&&inPort!=='CPU')mirror(inPort,'rx');
  const fwdOk=(p:string)=>{if(p.startsWith('Stack:')||p.startsWith('Vxlan1:'))return true;if(spanDest.has(p))return false;if(!isL2Port(d,p)||egressTag(d,p,v)===undefined)return false;if(spans.length)mirror(p,'tx');const st=stpStateOf(c,d,p,v);return !st||st.state==='forwarding';};
  const ml=c.mlag?.get(d.id);
  let known=!bcast&&mac?mac.lookup(d,v,f.dst):undefined;
  // MLAG MAC sync: a MAC learned behind the peer-link that sits on an MLAG port-channel with a local member is forwarded locally
  if(known&&ml?.formed&&ml.peerLinkPorts.has(known)){const own=c.macOwners.get(f.dst)?.[0]?.dev;if(own){const loc=[...ml.mlagPorts].find(p=>c.peer.get(pk(d.id,p))?.peer.dev.id===own.id&&c.peer.get(pk(d.id,p))!.link.up);if(loc)known=loc;}}
  if(known){if(known===inPort){drop(d,inPort,'filtered: destination MAC is on the ingress port',null,last);return;}if(fwdOk(known)){egress(d,known,v,inL,'forward',last);return;}}
  const outs=[...ports(d).filter(p=>p!==inPort&&c.peer.has(pk(d.id,p))&&fwdOk(p)&&!(ml?.formed&&ml.peerLinkPorts.has(inPort)&&ml.mlagPorts.has(p))), /* MLAG split horizon: frames from the peer-link never go out a dual-homed MLAG port */...(c.stackPorts.get(d.id)??[]).filter(p=>p!==inPort),
   ...(inPort.startsWith('Vxlan1:')?[]:(c.vteps?.get(d.id)??[]).filter(x=>x.vlan===v).map(x=>'Vxlan1:'+x.peer.id))]; /* head-end replication; split horizon: never back into the overlay */
  // a bundle is one logical port: flood out one member per Port-channel (the hashing in sendOut spreads the traffic), never back into the bundle it came from
  {const inL2=c.peer.get(pk(d.id,inPort))?.link,seen=new Set<Link>();for(let i=outs.length-1;i>=0;i--){const lk=c.peer.get(pk(d.id,outs[i]))?.link;if(!lk?.members)continue;if(lk===inL2){outs.splice(i,1);continue;}}
   const keep:string[]=[];for(const p of outs){const lk=c.peer.get(pk(d.id,p))?.link;if(lk?.members){if(seen.has(lk))continue;seen.add(lk);const rep=lk.a.dev.id===d.id?lk.a.port:lk.b.dev.id===d.id?lk.b.port:p;keep.push(outs.includes(rep)?rep:p);}else keep.push(p);}outs.length=0;outs.push(...keep);}
  /* IGMP snooping: IPv4 multicast (01:00:5e, not 224.0.0.x link-local) goes only to member and multicast-router ports (mcast.ts) */
  if(c.l2mcast&&f.dst.startsWith('01:00:5e:')&&!f.dst.startsWith('01:00:5e:00:00:')){const ok=c.l2mcast(d,v,f.dst);if(ok){for(let i=outs.length-1;i>=0;i--)if(!outs[i].startsWith('Stack:')&&!outs[i].startsWith('Vxlan1:')&&!ok.has(outs[i]))outs.splice(i,1);}}
  if(!rec?.storm)for(const p of ports(d))if(p!==inPort&&c.peer.has(pk(d.id,p))&&isL2Port(d,p)&&egressTag(d,p,v)!==undefined&&!fwdOk(p)){const st=stpStateOf(c,d,p,v);drop(d,p,`not flooded out ${ifName(d,p)}: ${st?.reason??'port blocked by STP'}`,null,last);}
  for(const p of outs)egress(d,p,v,inL,'flood',last);
 };
 const overlay=(d:Device,p:string,v:number,inL:string[],action:SimEvent['action'],last?:string)=>{const x=(c.vteps?.get(d.id)??[]).find(e=>e.peer.id===p.slice(7)&&e.vlan===v);if(!x){drop(d,p,'no VTEP for this VNI',null,last);return;}
  if(f.size&&f.size+50>x.mtu){drop(d,'Vxlan1',`VXLAN-encapsulated frame is ${f.size+50} B (+50 B outer Ethernet/IP/UDP/VXLAN) — exceeds the underlay MTU ${x.mtu}; raise the underlay MTU to ≥ ${f.size+50} (typically 9214)`,null,last);return;}
  rec?.emit({device:d.id,...(last?{lastDevice:last}:{}),fromPort:'Vxlan1',toPort:'Vxlan1',nextDevice:x.peer.id,kind:f.kind,summary:`${f.summary} — VXLAN VNI ${x.vni} ${x.src} → ${x.dst} (UDP 4789)`,layers:{in:inL,out:[`Layer 4: UDP 4789 (VXLAN VNI ${x.vni})`,`Layer 3: outer IP ${x.src} → ${x.dst}`,...f.l3]},headers:H(null),action});
  if(rec)rec.t+=0.02;mac?.learn(x.peer,x.remoteVlan,f.src,'Vxlan1:'+d.id);forward(x.peer,x.remoteVlan,'Vxlan1:'+d.id,inL,d.id);};
 const egress=(d:Device,p:string,v:number,inL:string[],action:SimEvent['action'],last?:string)=>p.startsWith('Vxlan1:')?overlay(d,p,v,inL,action,last):sendOut(d,p,p.startsWith('Stack:')?v:egressTag(d,p,v)!,inL,action,last);
 if(!from.up){rec?.emit({device:from.dev.id,kind:f.kind,summary:f.summary,layers:{in:[],out:[...f.l3]},headers:headers(f.pdu),action:'drop',reason:`${from.name} is down`});return recv;}
 if(from.kind==='loop'){rec?.emit({device:from.dev.id,kind:f.kind,summary:f.summary,layers:{in:[],out:[...f.l3]},headers:headers(f.pdu),action:'drop',reason:'a loopback interface has no Layer 2 attachment'});return recv;}
 if(from.kind==='svi')forward(from.dev,from.vlan!,'CPU',[]);
 else if(c.peer.has(pk(from.dev.id,from.port!))||!(hasRadio(from.dev)&&c.links.some(l=>l.wifi&&l.b.dev.id===from.dev.id)))sendOut(from.dev,from.port!,(from.kind==='sub'||from.kind==='nic')&&from.vlan!==undefined?from.vlan:null,[],'send');
 // built-in radios on a gateway: frames from the LAN/VLAN interface also go to its associated Wi-Fi clients
 if(from.dev.kind!=='ap'&&hasRadio(from.dev))for(const l of c.links)if(l.wifi&&l.b.dev.id===from.dev.id&&gwIfFor(c,from.dev,l.wifi.vlan)?.key===from.key){const macOf=c.ifs.get(l.a.dev.id)?.[0]?.mac;if(!bcast&&macOf!==f.dst)continue;
  rec?.emit({device:from.dev.id,toPort:'WLAN',nextDevice:l.a.dev.id,kind:f.kind,summary:f.summary,layers:{in:[],out:[...f.l3,l2line(f,null),`Layer 1: built-in Wi-Fi radio, SSID ${l.wifi.ssid}`]},headers:H(null),action:bcast?'flood':'send'});if(rec)rec.t+=hopDelay(l);arrive(l.a,null,l,from.dev.id);}
 return recv;
}

/* ---------------- VXLAN (EVPN / static flood list): L2 stretch over the routed underlay ---------------- */
type VxCfg={src?:string;udp?:number;vlanVni:Record<string,number>;flood?:string[];shutdown?:boolean};
const vxOf=(d:Device)=>(d.net as {eos?:{vxlan?:VxCfg;evpn?:{peers:string[]}}}|undefined)?.eos;
function buildVteps(c:Ctx):Map<string,Vtep[]>{const out=new Map<string,Vtep[]>();
 const vt=c.b.devices.filter(d=>vxOf(d)?.vxlan&&!vxOf(d)?.vxlan?.shutdown&&deviceOnline(d)).map(d=>{const x=vxOf(d)!,n=x.vxlan!.src?.match(/(\d+)$/)?.[1];const lo=n!==undefined?d.net?.loopbacks?.[n]:undefined;
  const mtu=Math.min(...Object.values(d.net?.ifaces??{}).filter(f=>(f as {ip?:string}).ip).map(f=>(f as {mtu?:number}).mtu??1500),9214);return {d,src:lo&&!lo.shutdown?lo.ip:undefined,x,mtu};}).filter(v=>v.src);
 for(const a of vt)for(const z of vt){if(a===z)continue;const evpnOk=!!(a.x.evpn?.peers.includes(z.src!)&&z.x.evpn?.peers.includes(a.src!)&&(c.bgpUp.get(a.d.id)??[]).includes(z.src!));const ok=(a.x.vxlan!.flood?.includes(z.src!)||evpnOk);if(!ok||!lookupRoute(c,a.d,z.src!))continue;
  for(const [vl,vni] of Object.entries(a.x.vxlan!.vlanVni)){const rv=Object.entries(z.x.vxlan!.vlanVni).find(([,n])=>n===vni)?.[0];if(rv===undefined)continue;
   (out.get(a.d.id)??out.set(a.d.id,[]).get(a.d.id)!).push({peer:z.d,vni,vlan:Number(vl),remoteVlan:Number(rv),src:a.src!,dst:z.src!,mtu:Math.min(a.mtu,z.mtu)});}}
 return out;}

/* ---------------- OSPF, BGP, RIB ---------------- */
export function ospfArea(d:Device,i:L3If):number|undefined{if(!i.ip||!i.up||i.vip)return;const o=d.net?.ospf;if(i.kind==='tun'){const tun=ipsecOf(d).find(t=>t.name===i.name);if(tun?.ospfArea!==undefined&&o)return tun.ospfArea;}if(!o)return;const ic=ifCfgOf(i) as {ospfArea?:number|{pid:number;area:number}}|undefined;if(ic?.ospfArea!==undefined)return typeof ic.ospfArea==='number'?ic.ospfArea:ic.ospfArea.area;for(const n of o.networks??[])if(isIp(n.net)&&isIp(n.wildcard)&&wildcardMatch(i.ip,n.net,n.wildcard))return n.area;}
/** `passive-interface default` is stored as 'default'; `no passive-interface X` under it as '!X'. */
export const isPassive=(d:Device,i:L3If)=>{const L=(d.net?.ospf?.passive??[]).map(p=>p.toLowerCase());const names=[i.name,shortIf(i.name),i.port??'',...(i.kind==='sub'?[`${i.port}.${i.vlan}`]:[])].map(x=>x.toLowerCase()).filter(Boolean);
 if(i.kind==='loop')return true;if(L.some(q=>q.startsWith('!')&&names.includes(q.slice(1))))return false;return L.includes('default')||L.some(q=>names.includes(q));};
/** Is the static next hop inside the subnet of one of the device's own configured interfaces that is down? */
export function staticOnDownIf(c:Ctx,d:Device,nh:string):L3If|undefined{const own=(c.ifs.get(d.id)??[]).filter(i=>i.ip&&i.mask&&!i.vip&&sameNet(nh,i.ip,i.mask));return own.length&&!own.some(i=>i.up)?own[0]:undefined;}
export function routerId(d:Device,ifs:L3If[]):string{const r=d.net?.ospf?.routerId??(d.net as {junosRouterId?:string}|undefined)?.junosRouterId??d.net?.bgp?.routerId;if(isIp(r))return r;const hi=(l:L3If[])=>l.filter(i=>i.ip&&i.up).map(i=>i.ip!).sort((x,y)=>ip2n(y)-ip2n(x))[0];return hi(ifs.filter(i=>i.kind==='loop'))??hi(ifs)??'0.0.0.0';}

/** Control-plane CPU load from looping broadcasts punted to the CPU (ARP, unknown flooding); CoPP polices the punt rate.
    Above 90 % the CPU misses OSPF hellos / BGP keepalives and adjacencies drop. */
type CoppCfg=boolean|{arpPps?:number;policy?:string;profile?:'strict'|'moderate'|'lenient'|'dense';classes?:Record<string,{pps?:number;bps?:number;match?:string[]}>};
/** CoPP policer for punted broadcast/ARP traffic (pps): an MQC class matching ARP / broadcast / class-default (IOS-XE), or the
    NX-OS profile's ARP class; undefined = no CoPP (everything punted reaches the CPU). */
export function coppArpPps(c:CoppCfg|undefined):number|undefined{if(!c)return undefined;if(c===true)return 1000;if(c.arpPps)return c.arpPps;
 if(c.profile)return {strict:400,moderate:800,lenient:1200,dense:1500}[c.profile];
 const cls=Object.entries(c.classes??{});const pick=cls.find(([,x])=>(x.match??[]).some(m=>/arp|broadcast/i.test(m)))??cls.find(([n])=>/default/i.test(n));if(!pick)return cls.length?undefined:1000;
 const x=pick[1];return x.pps??(x.bps?Math.round(x.bps/(84*8)):undefined);}
export function cpuLoad(c:Ctx):Map<string,{pct:number;pps:number;reason:string}>{const out=new Map<string,{pct:number;pps:number;reason:string}>();
 for(const [v,s] of stormVlans(c))for(const id of s.devices){const d=c.b.devices.find(x=>x.id===id)!;const copp=(d.net as {copp?:CoppCfg}|undefined)?.copp;
  const pol=coppArpPps(copp);const punt=pol!==undefined?Math.min(s.pps,pol):s.pps;const cap=(specFor(d) as {cpuPps?:number}|undefined)?.cpuPps??(d.kind==='switch'&&isRouterDev(d)?60000:20000);
  const prev=out.get(id);const pps=(prev?.pps??0)+punt;const pct=Math.min(100,Math.round(pps/cap*100+8));out.set(id,{pct,pps,reason:`broadcast loop in VLAN ${v}${s.limited?` held to ${s.levelPct} % by storm-control`:' (no storm-control)'}: ${pps} pps punted to the CPU${copp?' after CoPP':''}`});}
 return out;}
// ------------------------------------------------------------------ RIP / EIGRP integration
const classful=(ip:string)=>{const m=defaultMask(ip);return `${netOf(ip,m)}/${m}`;};
const famV4:import('./dv.ts').Family={major:(p)=>{const ip=p.split('/')[0];if(!isIp(ip)||ip==='0.0.0.0')return undefined;return classful(ip);},
 covers:(sum,p)=>{const [sn,sm]=sum.split('/'),[pn,pm]=p.split('/');return isIp(sn)&&isIp(pn)&&maskLen(pm)>=maskLen(sm)&&netOf(pn,sm)===sn;},maskOf:(p)=>p.split('/')[1]};
const pfx=(net:string,mask:string)=>`${netOf(net,mask)}/${mask}`;
export const ripOn=(d:Device,i:L3If)=>{const r=d.net?.rip;if(!r||!i.ip||!i.mask||i.vrf)return false;const mj=classful(i.ip);return r.networks.some(n=>isIp(n)&&classful(n)===mj);};
export const eigrpOn=(d:Device,e:import('./types.ts').EigrpCfg,i:L3If)=>{if(e.family!=='ipv4'||e.shutdown||!i.ip||!i.mask||i.vrf)return false;
 return (e.networks??[]).some(n=>isIp(n.net)&&(n.wildcard&&isIp(n.wildcard)?wildcardMatch(i.ip!,n.net,n.wildcard):n.net==='0.0.0.0'||classful(n.net)===classful(i.ip!)));};
export const inList=(L:string[]|undefined,i:L3If)=>{const l=(L??[]).map(x=>x.toLowerCase());const names=[i.name,shortIf(i.name),i.port??'',...(i.kind==='sub'?[`${i.port}.${i.vlan}`]:[])].map(x=>x.toLowerCase()).filter(Boolean);
 if(l.some(q=>q.startsWith('!')&&names.includes(q.slice(1))))return false;return l.includes('default')||l.some(q=>names.includes(q));};
export const ifCfgOf=(i:L3If)=>{const d=i.dev;if(i.kind==='loop')return d.net?.loopbacks?.[i.name.replace(/^Loopback/i,'')] as import('./types.ts').IfaceCfg|undefined;const v=/^Vlan(\d+)$/i.exec(i.name)?.[1];return (v?d.net?.svis?.[v]:i.port?d.net?.ifaces?.[i.port]:undefined) as import('./types.ts').IfaceCfg|undefined;};
/** Peer tunnel L3If key for point-to-point GRE / IPsec VTI tunnels so dynamic routing (OSPF / EIGRP / RIP) forms adjacencies across TunnelN. */
export function peerTunKey(c:Ctx,i:L3If):string|undefined{
 if(i.kind!=='tun'||!i.up||!i.ip||!i.mask)return undefined;
 const t=ipsecOf(i.dev).find(x=>x.kind==='vti'&&x.name===i.name);
 if(!t)return undefined;
 const m=tunnelCfgMatch(c.b,i.dev,t);
 if(m.reason||!m.peerDev||!m.peerT)return undefined;
 const pi=(c.ifs.get(m.peerDev.id)??[]).find(x=>x.kind==='tun'&&x.name===m.peerT!.name&&x.up&&x.ip);
 return pi&&sameNet(i.ip,pi.ip!,i.mask)?pi.key:undefined;
}
/** which DV-enabled router interfaces hear each other's multicast hellos (RIP 224.0.0.9, EIGRP 224.0.0.10) */
function dvHears(c:Ctx,routers:Device[]):Map<string,Set<string>>{const out=new Map<string,Set<string>>();
 for(const d of routers){if(!d.net?.rip&&!(d.net?.eigrp??[]).some(e=>e.family==='ipv4'))continue;
  for(const i of c.ifs.get(d.id)??[]){if(i.kind==='loop'||!i.up||!(ripOn(d,i)||(d.net?.eigrp??[]).some(e=>eigrpOn(d,e,i))))continue;
   if(i.kind==='tun'){const pk2=peerTunKey(c,i);if(pk2)out.set(i.key,new Set([pk2]));continue;}
   const r=deliver(c,null,null,i,{src:i.mac,dst:'01:00:5e:00:00:0a',kind:'EIGRP',summary:'',l3:[]});out.set(i.key,new Set(r.map(x=>x.key)));}}
 return out;}
function routeDv(c:Ctx,routers:Device[],pre:Map<string,RouteEntry[]>,hears:Map<string,Set<string>>):{rip?:import('./dv.ts').RipResult;eigrp?:Map<number,import('./dv.ts').EigrpResult>;add:Map<string,RouteEntry[]>}{
 const add=new Map<string,RouteEntry[]>(),push=(id:string,r:RouteEntry)=>{const l=add.get(id)??[];l.push(r);add.set(id,l);};
 const ifAll=new Map<string,L3If>();for(const d of routers)for(const i of c.ifs.get(d.id)??[])ifAll.set(i.key,i);
 const mkIf=(d:Device,i:L3If,passive:boolean,sumKey:'rip'|number):import('./dv.ts').DvIface=>{const cf=ifCfgOf(i),df=eigrpIfDefaults(i.speed,i.name);
  const sums=sumKey==='rip'?(cf?.ripSummary??[]).map(x=>pfx(x.prefix,x.mask)):(cf?.eigrpSummary??[]).filter(x=>x.asn===sumKey).map(x=>pfx(x.prefix,x.mask));
  return {key:i.key,dev:d.id,devName:d.name,name:i.name,net:pfx(i.ip!,i.mask!),addr:i.ip!,up:i.up,passive,send:cf?.ripVersion?.send,receive:cf?.ripVersion?.receive,
   splitHorizon:sumKey==='rip'?cf?.splitHorizon!==false:cf?.eigrpSplitHorizon?.[String(sumKey)]!==false,bwKbps:cf?.bandwidth??df.bw,delayTens:cf?.delay??df.delay,summaries:sums,major:classful(i.ip!),mask:i.mask};};
 const adjOf=(sps:import('./dv.ts').DvSpeaker[])=>{const k2=new Map<string,import('./dv.ts').DvIface>();for(const s of sps)for(const i of s.ifaces)k2.set(i.key,i);const out:import('./dv.ts').DvAdj[]=[];
  for(const [k,f] of k2)for(const h of hears.get(k)??[]){const t=k2.get(h);if(t&&t.dev!==f.dev)out.push({from:f,to:t});}return out;};
 /** routes of another source redistributed into a protocol */
 const redist=(d:Device,rd:import('./types.ts').Redist[]|undefined,skip:string)=>{const out:{r:RouteEntry;from:string;metric?:import('./types.ts').Redist['metric']}[]=[];
  for(const x of rd??[]){if(x.from===skip)continue;const code=x.from==='connected'?['C']:x.from==='static'?['S','S*']:x.from==='ospf'?['O','O E1','O E2','O N2']:x.from==='rip'?['R']:x.from==='eigrp'?['D','D EX']:['B'];
   for(const r of [...(pre.get(d.id)??[]),...(add.get(d.id)??[])])if(code.includes(r.code)&&!r.ia===!r.ia)out.push({r,from:x.from,metric:x.metric});}
  return out;};
 // ---- EIGRP (per AS), then RIP (which may redistribute EIGRP), then EIGRP again if it redistributes RIP
 const eigrp=new Map<number,import('./dv.ts').EigrpResult>();let rip:import('./dv.ts').RipResult|undefined;
 const runE=(final:boolean)=>{const asns=new Set<number>();for(const d of routers)for(const e of d.net?.eigrp??[])if(e.family==='ipv4'&&!e.shutdown)asns.add(e.asn);
  for(const asn of asns){const sps:import('./dv.ts').DvSpeaker[]=[];
   for(const d of routers){const e=(d.net?.eigrp??[]).find(x=>x.family==='ipv4'&&x.asn===asn&&!x.shutdown);if(!e)continue;
    const ifs=(c.ifs.get(d.id)??[]).filter(i=>i.up&&eigrpOn(d,e,i)).map(i=>mkIf(d,i,i.kind==='loop'||inList(e.passive,i),asn));
    const origins:import('./dv.ts').DvOrigin[]=ifs.map(i=>({prefix:i.net!,metric:0,bw:i.bwKbps,delay:i.delayTens,iface:i.name}));
    for(const x of redist(d,e.redistribute,'eigrp')){const m=x.metric;const exit=(c.ifs.get(d.id)??[]).find(i=>i.name===x.r.iface);const df=exit?eigrpIfDefaults(exit.speed,exit.name):{bw:1e6,delay:1};
     if(Array.isArray(m))origins.push({prefix:pfx(x.r.prefix,x.r.mask),metric:0,bw:m[0],delay:m[1],external:x.from!=='connected'});
     else if(x.from==='connected'||x.from==='static')origins.push({prefix:pfx(x.r.prefix,x.r.mask),metric:0,bw:df.bw,delay:df.delay,external:x.from==='static'});}
    sps.push({dev:d.id,name:d.name,ifaces:ifs,origins,autoSummary:e.autoSummary===true,asn,k:e.k,variance:e.variance,maxPaths:e.maxPaths,wide:!!e.name,stub:e.stub,routerId:e.routerId});}
   const res=runEigrp(sps,adjOf(sps),famV4);eigrp.set(asn,res);
   if(final)for(const [id,l] of res.routes)for(const r of l){const [n,m]=r.prefix.split('/');push(id,{code:r.nullRoute?'D':r.external?'D EX':'D',prefix:n,mask:m,...(r.nextHop?{nextHop:r.nextHop}:{}),iface:r.iface,ad:r.nullRoute?5:r.external?170:90,metric:sps.find(s=>s.wide&&s.dev===id)?Math.round(r.metric/128):r.metric,...(r.fd!==undefined&&r.metric>r.fd?{unequal:true}:{})} as RouteEntry);}}};
 const anyRipRedistE=routers.some(d=>(d.net?.rip?.redistribute??[]).some(x=>x.from==='eigrp')),anyERedistRip=routers.some(d=>(d.net?.eigrp??[]).some(e=>(e.redistribute??[]).some(x=>x.from==='rip')));
 runE(!anyERedistRip);
 if(anyRipRedistE&&!anyERedistRip){/* EIGRP routes already pushed: RIP can redistribute them */}
 if(routers.some(d=>d.net?.rip)){const sps:import('./dv.ts').DvSpeaker[]=[];
  for(const d of routers){const r=d.net?.rip;if(!r)continue;const ifs=(c.ifs.get(d.id)??[]).filter(i=>i.up&&ripOn(d,i)).map(i=>mkIf(d,i,i.kind==='loop'||inList(r.passive,i),'rip'));
   const origins:import('./dv.ts').DvOrigin[]=ifs.map(i=>({prefix:i.net!,metric:0,iface:i.name}));
   for(const x of redist(d,r.redistribute,'rip')){const m=typeof x.metric==='number'?x.metric:x.from==='connected'||x.from==='static'?1:undefined;if(m===undefined||m>=16)continue;origins.push({prefix:pfx(x.r.prefix,x.r.mask),metric:m-1<0?0:m-1,external:true});}
   if(r.defaultOriginate)origins.push({prefix:'0.0.0.0/0.0.0.0',metric:0,external:true});
   sps.push({dev:d.id,name:d.name,ifaces:ifs,origins,autoSummary:r.version===1?true:r.autoSummary!==false,version:r.version});}
  rip=runRip(sps,adjOf(sps),famV4);const ad=(id:string)=>routers.find(d=>d.id===id)?.net?.rip?.distance??120;
  for(const [id,l] of rip.routes)for(const r of l){const [n,m]=r.prefix.split('/');push(id,{code:n==='0.0.0.0'&&m==='0.0.0.0'?'R*':'R',prefix:n,mask:m,nextHop:r.nextHop,iface:r.iface,ad:ad(id),metric:r.metric});}}
 if(anyERedistRip)runE(true);
 return {rip,eigrp,add};}
/** OSPF external routes: an ASBR (`redistribute …` under router ospf) originates type-5 LSAs; every OSPF router installs
    O E2 (metric = seed, default 20; connected/static/RIP/EIGRP/BGP) or O E1 (seed + internal cost) toward the ASBR. */
function ospfExternals(c:Ctx,routers:Device[],pre:Map<string,RouteEntry[]>,spf:Map<string,{dist:Map<string,number>;first:Map<string,Adj[]>}>,devById:Map<string,Device>):Map<string,RouteEntry[]>{
 const out=new Map<string,RouteEntry[]>();
 const asbrs=routers.filter(d=>(d.net?.ospf?.redistribute??[]).length);if(!asbrs.length)return out;
 const lsas:{asbr:string;prefix:string;mask:string;metric:number;type:1|2}[]=[];
 for(const a of asbrs)for(const x of a.net!.ospf!.redistribute!){const codes=x.from==='connected'?['C']:x.from==='static'?['S','S*']:x.from==='rip'?['R','R*']:x.from==='eigrp'?['D','D EX']:x.from==='bgp'?['B']:[];
  for(const r of pre.get(a.id)??[]){if(!codes.includes(r.code)||r.iface==='Null0')continue;if(x.subnets===false&&r.mask!==defaultMask(r.prefix))continue; /* classful only without `subnets` */
   if(x.from==='connected'&&(c.ifs.get(a.id)??[]).some(i=>i.ip&&i.mask&&netOf(i.ip,i.mask)===r.prefix&&ospfArea(a,i)!==undefined))continue; /* already in OSPF */
   lsas.push({asbr:a.id,prefix:r.prefix,mask:r.mask,metric:typeof x.metric==='number'?x.metric:x.from==='bgp'?1:20,type:x.metricType===1?1:2});}}
 for(const d of routers){const sp=spf.get(d.id);if(!sp)continue;const own=new Set((pre.get(d.id)??[]).filter(r=>r.code==='C').map(r=>r.prefix+'/'+r.mask));
  const best=new Map<string,{m:number;cost:number;hops:Adj[];type:1|2}>();
  for(const l of lsas){if(l.asbr===d.id||own.has(l.prefix+'/'+l.mask))continue;const dd=sp.dist.get(l.asbr);const fh=sp.first.get(l.asbr);if(dd===undefined||!fh?.length)continue;
   const m=l.type===1?l.metric+dd:l.metric,k=l.prefix+'/'+l.mask,cur=best.get(k);
   if(!cur||cur.type>l.type||(cur.type===l.type&&(m<cur.m||(m===cur.m&&dd<cur.cost))))best.set(k,{m,cost:dd,hops:[...fh],type:l.type});}
  const l:RouteEntry[]=[];const extAd=cliFlavor(d)==='junos'?150:110;for(const [k,b] of best){const [p,m]=k.split('/');for(const h of b.hops)l.push({code:b.type===1?'O E1':'O E2',prefix:p,mask:m,nextHop:h.nbr.ip,iface:h.me.name,ad:extAd,metric:b.m});}
  if(l.length)out.set(d.id,l);void devById;}
 return out;}
/** Hello/dead seconds this end sends; dead follows Hello x 4 until it is set by hand. */
export const ospfHelloDead=(i:L3If):[number,number]=>{const x=ifCfgOf(i) as {ospfHello?:number;ospfDead?:number}|undefined,h=x?.ospfHello??10;return [h,x?.ospfDead??h*4];};
const ospfTimers=(i:L3If)=>ospfHelloDead(i).join('/');
/** What a router calls an area: both ends of a link must agree. `no-summary` is the ABR's own business and is not compared. */
const areaKind=(d:Device,area:number)=>{const a=d.net?.ospf?.areas?.[String(area)];return a?.nssa?'nssa':a?.stub?'stub':'';};
type RouteHit={vpn?:Ctx['vpn'];bgpTable?:Ctx['bgpTable'];rip?:Ctx['rip'];eigrp?:Ctx['eigrp'];rid:Map<string,string>;adj:Map<string,Adj[]>;rib:Map<string,RouteEntry[]>;ribOverflow:Ctx['ribOverflow'];bgpUp:Map<string,string[]>;bgpInfo:Ctx['bgpInfo']};
const ROUTE_MEMO=new Map<string,RouteHit>();
/** Incremental topology switch (property tests compare it against full rebuilds). */
let INCR=true;export const setIncrementalTopology=(on:boolean)=>{INCR=on;};
function routingKey(c:Ctx,RD:Device[],hears:Map<string,Set<string>>,cpu:Map<string,{pct:number}>):string{const f=scopePeek<RevFps>(c.b,'net:fps');hears=new Map([...hears,['track:',new Set(TRACK_DOWN)]]);const {devices:_d,cables:_c,racks:_r,sites:_s,serviceCables:_v,...rest}=c.b;const parts:string[]=[f?.restH??JSON.stringify(rest)];
 for(const d of RD){parts.push(f?.dev.get(d.id)??JSON.stringify({...d,x:0,y:0}));for(const i of c.ifs.get(d.id)??[])parts.push(`${i.key}|${i.name}|${i.kind}|${i.port}|${i.vlan}|${i.ip}|${i.mask}|${i.up}|${i.admin}|${i.speed}|${i.cost}|${i.vip}|${i.vrf}|${i.mac}|${i.method}`);parts.push('cpu'+(cpu.get(d.id)?.pct??''));}
 for(const [k,v] of hears)parts.push(k+'>'+[...v].sort().join(','));return parts.join('\n');}
function buildRouting(c:Ctx){
 const cpu=cpuLoad(c);c.cpu=cpu;
 // above ~70 % CPU each hello/keepalive is missed with probability p = (CPU−70)/30; the adjacency drops when every hello of a dead
 // interval is lost (OSPF 4 hellos → p⁴, BGP 3 keepalives → p³). Deterministic per pair: the same board always gives the same result.
 const miss=(id:string)=>Math.max(0,Math.min(1,((cpu.get(id)?.pct??0)-70)/30));
 const lost=(a:string,z:string,n:number)=>{const p=1-(1-miss(a))*(1-miss(z));if(p<=0)return false;if(p>=1)return true;const h=(flowHash(a<z?a:z,a<z?z:a,'hello')%10000)/10000;return h<Math.pow(p,n);};
 const busy=(id:string)=>miss(id)>=1;
 const routers=c.b.devices.filter(d=>isRouterDev(d)&&deviceOnline(d));
 // OSPF adjacencies: hellos flooded in each segment; both ends must hear each other.
 const hears=new Map<string,Set<string>>();
 const oif=new Map<string,{i:L3If;area:number}>();
 for(const d of routers)for(const i of c.ifs.get(d.id)!){if(i.vrf)continue;const a=ospfArea(d,i);if(a!==undefined)oif.set(i.key,{i,area:a});}
 for(const {i} of oif.values()){if(isPassive(i.dev,i))continue;if(i.kind==='tun'){const pk2=peerTunKey(c,i);hears.set(i.key,pk2?new Set([pk2]):new Set());continue;}const r=deliver(c,null,null,i,{src:i.mac,dst:'01:00:5e:00:00:05',kind:'OSPF',summary:'',l3:[]});hears.set(i.key,new Set(r.map(x=>x.key)));}
 // routing reuse: the router part (OSPF adjacencies + SPF, statics, BGP) is a pure function of the routers' configs, their L3
 // interfaces, which router interfaces hear each other over L2, CPU load and the board-level fault/config fields
 const dvH=dvHears(c,routers);for(const [k,v] of dvH)hears.set('dv:'+k,v);
 const RD=c.b.devices.filter(d=>isRouterDev(d));const rkey=INCR&&!ISOLATED&&!c.b.devices.some(d=>d.net?.vpn||(d.net as {ospfVrfs?:unknown}|undefined)?.ospfVrfs)?routingKey(c,RD,hears,cpu):undefined;c.l3sig=rkey;const hit=rkey?ROUTE_MEMO.get(rkey):undefined;
 for(const d of (hit?[]:routers))c.rid.set(d.id,routerId(d,c.ifs.get(d.id)!));
 const prio=(i:L3If)=>i.dev.net?.ifaces?.[i.port??'']?.ospfPriority??1;
 const mtuOf=(x:L3If)=>{const v=/^Vlan(\d+)$/i.exec(x.name)?.[1];return (v?(x.dev.net?.svis?.[v] as {mtu?:number}|undefined)?.mtu:x.port?(x.dev.net?.ifaces?.[x.port] as {mtu?:number}|undefined)?.mtu:undefined)??1500;};
 /* RFC 2328 10.5: a Hello is ignored when its Hello or dead interval, or its stub-area flag, differs (v80: the CLI took these settings, the engine did not) */
 const compatible=(i:L3If,me:{i:L3If;area:number},k:string)=>{const o=oif.get(k);return !!o&&ospfTimers(o.i)===ospfTimers(i)&&areaKind(o.i.dev,o.area)===areaKind(i.dev,me.area)&&o.i.dev!==i.dev&&mtuOf(o.i)===mtuOf(i)&&!isPassive(o.i.dev,o.i)&&o.area===me.area&&o.i.mask===i.mask&&sameNet(o.i.ip!,i.ip!,i.mask!)&&!!hears.get(k)?.has(i.key);};
 for(const d of (hit?[]:routers)){
  const adj:Adj[]=[];
  for(const i of c.ifs.get(d.id)!){const me=oif.get(i.key);if(!me||isPassive(d,i))continue;
   const nbrs=[...(hears.get(i.key)??[])].filter(k=>compatible(i,me,k)).map(k=>oif.get(k)!.i);
   /* /31 or /32, or `ip ospf network point-to-point` on this end and every neighbor's (one-sided: the routes still treat the link as broadcast; each end only shows its own type and the Doctor names the mismatch, B5) */
   const p2p=i.kind==='tun'||i.mask==='255.255.255.254'||i.mask==='255.255.255.255'||(ospfP2pCfg(i)&&nbrs.every(ospfP2pCfg));
   // DR/BDR election on broadcast segments: highest priority, then highest router ID; priority 0 never elected.
   const seg=[i,...nbrs].filter(x=>prio(x)>0).sort((x,y)=>prio(y)-prio(x)||ip2n(c.rid.get(y.dev.id)!)-ip2n(c.rid.get(x.dev.id)!));
   const dr=p2p?undefined:seg[0],bdr=p2p?undefined:seg[1];
   const role=(x:L3If)=>p2p?'-' as const:x===dr?'DR' as const:x===bdr?'BDR' as const:'DROTHER' as const;
   for(const n of nbrs){if(lost(d.id,n.dev.id,4))continue; /* CPU overload: every hello of the dead interval missed */const mr=role(i),nr=role(n);adj.push({me:i,nbr:n,area:me.area,state:p2p||mr!=='DROTHER'||nr!=='DROTHER'?'FULL':'2WAY',role:ospfP2pCfg(i)?'-':nr /* a point-to-point interface lists no DR role, even when its neighbour runs broadcast (B5) */,myRole:mr,dr:dr?.ip??'0.0.0.0',bdr:bdr?.ip??'0.0.0.0',priority:prio(n)});}}
  c.adj.set(d.id,adj.sort((x,y)=>ip2n(x.nbr.ip!)-ip2n(y.nbr.ip!)));
 }
 /* stub areas: an internal router gets a default route from its ABR; it hears no external routes, and with `no-summary` on the ABR no other area's either */
 const stubOf=(d:Device):number|undefined=>{const as=[...new Set((oifByDev.get(d.id)??[]).map(x=>x.area))];return as.length===1&&as[0]!==0&&areaKind(d,as[0])==='stub'?as[0]:undefined;};
 const isAbr=(id:string,area:number)=>{const as=new Set((oifByDev.get(id)??[]).map(x=>x.area));return as.size>1&&as.has(area);};
 const spfOf=new Map<string,{dist:Map<string,number>;first:Map<string,Adj[]>}>();const ospfRoutes=new Map<string,RouteEntry[]>(),oifByDev=new Map<string,{i:L3If;area:number}[]>();for(const x of oif.values()){const l=oifByDev.get(x.i.dev.id)??[];l.push(x);oifByDev.set(x.i.dev.id,l);}
 const devById=new Map(c.b.devices.map(d=>[d.id,d] as [string,Device]));
 for(const s of (hit?[]:routers)){
  if(!s.net?.ospf){continue;}
  // Dijkstra keeping up to MAX_PATHS equal-cost first hops (OSPF ECMP, like IOS maximum-paths 4).
  const dist=new Map<string,number>([[s.id,0]]),first=new Map<string,Adj[]>(),done=new Set<string>();spfOf.set(s.id,{dist,first});
  const open=new Set<string>([s.id]);
  for(;;){let u:string|undefined;for(const k of open)if(u===undefined||dist.get(k)!<dist.get(u)!)u=k;if(u===undefined)break;open.delete(u);done.add(u);
   for(const a of c.adj.get(u)??[]){const nd=dist.get(u)!+ospfCostOf(a.me),n=a.nbr.dev.id,fhs=u===s.id?[a]:first.get(u)!;
    if(!dist.has(n)||nd<dist.get(n)!){dist.set(n,nd);first.set(n,[...fhs]);if(!done.has(n))open.add(n);}else if(nd===dist.get(n)&&!done.has(n))first.set(n,mergeHops(first.get(n)!,fhs));}}
  const myAreas=new Set((oifByDev.get(s.id)??[]).map(x=>x.area));
  // ABR Type-3 area range summarization (`area <A> range <P> <M>`): any ABR touching `area` with a matching range summarizes intra-area prefixes into `rg` for routers outside `area`
  const abrRangesFor=(area:number):{prefix:string;mask:string}[]=>{
   const outR:{prefix:string;mask:string}[]=[];
   for(const rtr of routers){
    const rAreas=new Set((oifByDev.get(rtr.id)??[]).map(x=>x.area));
    if(rAreas.size<2||!rAreas.has(area))continue;
    const rgs=(rtr.net?.ospf?.areas?.[String(area)] as {ranges?:{prefix:string;mask:string}[]}|undefined)?.ranges??[];
    for(const rg of rgs)if(isIp(rg.prefix)&&isIp(rg.mask))outR.push({prefix:netOf(rg.prefix,rg.mask),mask:rg.mask});
   }
   return outR;
  };
  const best=new Map<string,{prefix:string;mask:string;metric:number;hops:Adj[];ia?:boolean}>(),own=c.ifs.get(s.id)!.filter(i=>i.ip&&i.up&&i.mask).map(i=>netOf(i.ip!,i.mask!)+'/'+i.mask);
  for(const [t,dd] of dist){if(t===s.id)continue;const fhs=first.get(t)!;
   for(const {i,area} of oifByDev.get(t)??[]){const mk=i.kind==='loop'?'255.255.255.255':i.mask!;let pfx=netOf(i.ip!,mk),msk=mk;
    if(!myAreas.has(area)){const hitRg=abrRangesFor(area).find(rg=>sameNet(pfx,rg.prefix,rg.mask)&&maskLen(rg.mask)<=maskLen(mk));if(hitRg){pfx=hitRg.prefix;msk=hitRg.mask;}}
    const k=pfx+'/'+msk;if(own.includes(k))continue;const m=dd+ospfCostOf(i),prev=best.get(k);
    if(!prev||m<prev.metric)best.set(k,{prefix:pfx,mask:msk,metric:m,hops:[...fhs],...(myAreas.has(area)?{}:{ia:true})});else if(m===prev.metric)prev.hops=mergeHops(prev.hops,fhs);}}
  const stub=stubOf(s),abrs=stub===undefined?[]:[...dist.keys()].filter(t=>t!==s.id&&isAbr(t,stub));
  if(abrs.length){
   if(abrs.every(t=>devById.get(t)?.net?.ospf?.areas?.[String(stub)]?.noSummary))for(const [k,r] of best)if(r.ia)best.delete(k);
   for(const t of abrs){const m=dist.get(t)!+1,prev=best.get('0.0.0.0/0.0.0.0');if(!prev||m<prev.metric)best.set('0.0.0.0/0.0.0.0',{prefix:'0.0.0.0',mask:'0.0.0.0',metric:m,hops:[...first.get(t)!],ia:true});else if(m===prev.metric)prev.hops=mergeHops(prev.hops,first.get(t)!);}
  }
  // default-information originate: an ASBR with a default route (or `always`) advertises 0.0.0.0/0 into OSPF.
  if(!abrs.length)for(const [t,dd] of dist){if(t===s.id)continue;const td=devById.get(t);const o=td?.net?.ospf;if(!o?.defaultOriginate)continue;const hasDef=o.defaultOriginate==='always'||(td!.net!.routes??[]).some(r=>r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0');if(!hasDef||s.net?.ospf?.defaultOriginate&&(s.net.routes??[]).some(r=>r.prefix==='0.0.0.0'))continue;
   const m=dd+1,prev=best.get('0.0.0.0/0.0.0.0');if(!prev||m<prev.metric)best.set('0.0.0.0/0.0.0.0',{prefix:'0.0.0.0',mask:'0.0.0.0',metric:m,hops:[...first.get(t)!]});else if(m===prev.metric)prev.hops=mergeHops(prev.hops,first.get(t)!);}
  const ospfAd=cliFlavor(s)==='junos'?10:110;
  ospfRoutes.set(s.id,[...best.values()].flatMap(r=>r.hops.map(h=>({code:'O' as const,...(r.ia?{ia:true}:{}),prefix:r.prefix,mask:r.mask,nextHop:h.nbr.ip,iface:h.me.name,ad:r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0'&&cliFlavor(s)==='junos'?150:ospfAd,metric:r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0'&&!r.ia?1:r.metric})))); /* external type-2 default: metric 1 (E2), path cost only breaks ties */
 }
 const connected=(d:Device)=>{const r:RouteEntry[]=[];for(const i of c.ifs.get(d.id)!){if(!i.ip||!i.mask||!i.up||i.vip||i.vrf)continue; /* VRF interfaces live in their own table */r.push({code:'C',prefix:netOf(i.ip,i.mask),mask:i.mask,iface:i.name,ad:0,metric:0});if(i.mask!=='255.255.255.255')r.push({code:'L',prefix:i.ip,mask:'255.255.255.255',iface:i.name,ad:0,metric:0});}return r;};
 const viaIf=(list:RouteEntry[],nh:string)=>{let best:RouteEntry|undefined;for(const r of list)if(r.code!=='L'&&sameNet(nh,r.prefix,r.mask)&&(!best||maskLen(r.mask)>maskLen(best.mask)))best=r;return best?.iface;};
 const pre=new Map<string,RouteEntry[]>();
 for(const d of c.b.devices){
  if(d.kind==='patch')continue;if(hit&&isRouterDev(d))continue;
  let list:RouteEntry[]=connected(d);
  if(isHostDev(d)){const ifs=c.ifs.get(d.id)??[],gw=hostAddressOf(d).gateway,gi=isIp(gw)?viaIf(list,gw):undefined,nic=(gi?ifs.find(i=>i.name===gi&&i.up):undefined)??ifs.find(i=>i.ip&&i.up)??ifs[0];if(nic?.ip&&nic.up&&isIp(gw)){list.push({code:'S*',prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:gw,iface:gi??nic.name,ad:1,metric:0});}
   for(const s of d.net?.hostExtra?.routes??[]){if(!isIp(s.nextHop))continue;const iface=viaIf(list,s.nextHop);if(iface)list.push({code:s.mask==='0.0.0.0'?'S*':'S',prefix:netOf(s.prefix,s.mask),mask:s.mask,nextHop:s.nextHop,iface,ad:1,metric:0});}
   pre.set(d.id,list);continue;}
  list=[...list,...(ospfRoutes.get(d.id)??[])];
  if(isRouterDev(d)){
   // IOS: a next hop inside a subnet of one of our own interfaces is resolved only by that interface — if it is down the
   // static is withdrawn (never recursed through the default). Other next hops resolve recursively, order-independent.
   // routes via a tunnel interface (VTI / FortiOS phase1 interface / st0.0 / wg0): installed while the tunnel is up
   for(const s0 of d.net?.routes??[]){const s={...s0,iface:s0.iface??(s0 as {viaIf?:string}).viaIf};if(!s.iface||!isIp(s.prefix)||!isIp(s.mask))continue;
    if(s.track!==undefined&&TRACK_DOWN.has(`${d.id}|${s.track}`))continue;
    const code=s.prefix==='0.0.0.0'&&s.mask==='0.0.0.0'?'S*' as const:'S' as const,nm=s.iface.toLowerCase();
    {const di=(c.ifs.get(d.id)??[]).find(i=>i.pppPeer&&i.name.toLowerCase()===nm);if(di){if(di.up)list.push({code,prefix:netOf(s.prefix,s.mask),mask:s.mask,nextHop:di.pppPeer,iface:di.name,ad:s.ad??1,metric:0});continue;}}
    // static out of an interface (`ip route P M Serial0/1/0` / `… Gi0/0/1 [next-hop]`): point-to-point serial → the peer's address;
    // a broadcast interface without a next hop is treated as directly connected (the router ARPs for each destination; the
    // neighbour answers by proxy-ARP), with a next hop it is installed only while that interface is up
    {const pi=(c.ifs.get(d.id)??[]).find(i=>(i.kind==='phys'||i.kind==='svi'||i.kind==='sub')&&[i.name,shortIf(i.name),i.port??'',i.kind==='sub'?`${i.port}.${i.vlan}`:''].some(n=>n&&n.toLowerCase()===nm));
     if(pi){if(!pi.up||!pi.ip)continue;let nh=isIp(s.nextHop)&&s.nextHop!=='0.0.0.0'?s.nextHop:undefined;
      if(!nh&&/^Se/.test(pi.port??'')){const pe=c.peer.get(pk(d.id,pi.port!));nh=pe?(c.ifs.get(pe.peer.dev.id)??[]).find(i=>i.port===pe.peer.port&&i.ip)?.ip:undefined;}
      list.push({code,prefix:netOf(s.prefix,s.mask),mask:s.mask,...(nh?{nextHop:nh}:{}),iface:pi.name,ad:s.ad??1,metric:0});continue;}}const ti=(c.ifs.get(d.id)??[]).find(i=>i.kind==='tun'&&i.name===s.iface);if(!ti?.up)continue;
    list.push({code:s.prefix==='0.0.0.0'&&s.mask==='0.0.0.0'?'S*':'S',prefix:netOf(s.prefix,s.mask),mask:s.mask,...(isIp(s.nextHop)&&s.nextHop!=='0.0.0.0'?{nextHop:s.nextHop}:{}),iface:ti.name,ad:s.ad??1,metric:0});}
   for(const w of wgOf(d)){const ti=(c.ifs.get(d.id)??[]).find(i=>i.kind==='tun'&&i.name===w.iface);if(!ti?.up)continue;
    for(const pp of w.peers){if(wgMatch(c.b,d,w,pp).reason)continue;for(const a of pp.allowedIps){const [pfx,l]=a.split('/');const n=Number(l??32);if(!isIp(pfx)||n<0||n>32)continue;const m=n===0?'0.0.0.0':n2ip((0xffffffff<<(32-n))>>>0);
     if(list.some(r=>r.code==='C'&&r.prefix===netOf(pfx,m)&&r.mask===m))continue;list.push({code:n===0?'S*':'S',prefix:netOf(pfx,m),mask:m,iface:w.iface,ad:1,metric:0});}}}
   const todo=(d.net?.routes??[]).filter(s=>!s.iface&&isIp(s.prefix)&&isIp(s.mask)&&isIp(s.nextHop)&&!staticOnDownIf(c,d,s.nextHop)&&!(s.track!==undefined&&TRACK_DOWN.has(`${d.id}|${s.track}`)));
   let added=true;const done=new Set<number>();
   while(added){added=false;todo.forEach((s,i)=>{if(done.has(i))return;const pfx=netOf(s.prefix,s.mask);const iface=viaIf(list.filter(r=>!(r.prefix===pfx&&r.mask===s.mask&&r.code!=='C')),s.nextHop);if(!iface)return;
    list.push({code:s.prefix==='0.0.0.0'&&s.mask==='0.0.0.0'?'S*':'S',prefix:pfx,mask:s.mask,nextHop:s.nextHop,iface,ad:s.ad??1,metric:0});done.add(i);added=true;});}}
  {const m=mgmtCfg(d);if(m&&!mgmtInVrf(d)&&isIp(m.gateway)&&!isHostDev(d)){const iface=viaIf(list,m.gateway!);if(iface&&!list.some(r=>r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0'))list.push({code:'S*',prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:m.gateway,iface,ad:254,metric:0});}} /* management port in the default table (Junos em0/fxp0, EOS Management1, FBOSS eth0): its gateway is the last-resort route */
  /* a Layer 2 switch's own way off its management subnet: IOS `ip default-gateway`; EOS takes a static default route with routing off
     (`ip route 0.0.0.0/0 <gw>`, the usual in-band management; docs/PLAN-mgmt-vlan.md). AOS-CX turns routing on with an SVI address when
     typed (aruba.ts); this covers stored states such as planner boards that carry the route without the flag */
  {const dg=d.kind==='switch'&&!isRouterDev(d)?(isIp(d.net?.defaultGateway)?d.net!.defaultGateway!:['eos','aruba'].includes(cliFlavor(d))?(d.net?.routes??[]).find(r=>r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0'&&isIp(r.nextHop))?.nextHop:undefined):undefined;
   if(dg){const iface=viaIf(list,dg);if(iface)list.push({code:'S*',prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:dg,iface,ad:1,metric:0});}}
  pre.set(d.id,list);
 }
 // RIP / EIGRP (distance vector), Integrated IS-IS, and OSPF external routes (redistribution), on top of connected + static + OSPF internal
 if(!hit){const dv=routeDv(c,routers,pre,dvH);c.rip=dv.rip;c.eigrp=dv.eigrp;
  for(const [id,l] of dv.add){const cur=pre.get(id);if(cur)cur.push(...l);}
  if(routers.some(d=>d.net?.isis?.net)){
   const isisH=new Map<string,Set<string>>();
   for(const d of routers){if(!d.net?.isis?.net)continue;
    for(const i of c.ifs.get(d.id)??[]){if(i.kind==='loop'||!i.up)continue;
     const r=deliver(c,null,null,i,{src:i.mac,dst:'01:80:c2:00:00:15',kind:'ISIS',summary:'',l3:[]});isisH.set(i.key,new Set(r.map(x=>x.key)));}}
   const isisRes=runIsis(c.b,routers,c.ifs as never,(ak,bk)=>Boolean(isisH.get(ak)?.has(bk)));
   c.isis=isisRes;
   for(const [id,l] of isisRes.routes){const cur=pre.get(id);if(cur)cur.push(...l);}
  }
  for(const [id,l] of ospfExternals(c,routers.filter(d=>stubOf(d)===undefined),pre,spfOf,devById)){const cur=pre.get(id);if(cur)cur.push(...l);}}
 // ---- VRF tables, LDP and the per-VRF BGP speakers (l3vpn.ts) ----
 const VRFX=(d:Device)=>Object.keys(vrfsOf(d)).length>0||Object.values(d.net?.ifaces??{}).some(f=>(f as {mpls?:boolean;vrf?:string}).mpls||(f as {vrf?:string}).vrf)||Object.values(d.net?.svis??{}).some(f=>(f as {vrf?:string}).vrf)||Object.values(d.net?.loopbacks??{}).some(f=>(f as {vrf?:string}).vrf)||(d.net?.routes??[]).some(r=>(r as {vrf?:string}).vrf);
 const vpnOn=!hit&&routers.some(VRFX);
 const bgpVirt:Device[]=[];const vpre=new Map<string,RouteEntry[]>(),virtIfs=new Map<string,L3If[]>(),realOf=new Map<string,Device>(),vnodes:VrfNode[]=[];
 let vst:VpnState|undefined;
 if(vpnOn){const bestPre=new Map(routers.map(d=>[d.id,pickBest(pre.get(d.id)??[])] as [string,RouteEntry[]]));
  const linkPeer=(i:{dev:Device;port?:string})=>{if(!i.port)return undefined;const pe=c.peer.get(pk(i.dev.id,i.port));if(!pe||!pe.link.up)return undefined;return (c.ifs.get(pe.peer.dev.id)??[]).find(x=>x.port===pe.peer.port&&(x.kind==='phys'));};
  const L=computeLdp(routers,id=>c.ifs.get(id)??[],id=>bestPre.get(id)??[],linkPeer);
  vst={vrfRib:new Map(),vrfBgp:new Map(),lfib:L.lfib,ldp:L.ldp,bind:L.bind,vpnv4:new Map(),vpnLabel:new Map(),issues:[...L.issues],bestPre} as VpnState;
  // VRF names per router: configured VRFs + any VRF an interface or static route names (the OOB management VRF is handled separately)
  const vrfNames=(d:Device)=>[...new Set([...Object.keys(vrfsOf(d)),...(c.ifs.get(d.id)??[]).map(i=>i.vrf).filter((v):v is string=>!!v&&v!=='management'),...(d.net?.routes??[]).map(r=>(r as {vrf?:string}).vrf).filter((v):v is string=>!!v)])].sort();
  const ospfNodes:{d:Device;vrf:string;cfg:import('./types.ts').OspfCfg;ifs:L3If[]}[]=[];
  for(const d of routers)for(const v of vrfNames(d)){vpre.set(d.id+'#'+v,vrfBase(d,v,c.ifs.get(d.id)??[]));const oc=((d.net as {ospfVrfs?:Record<string,import('./types.ts').OspfCfg>}).ospfVrfs??{})[v];if(oc)ospfNodes.push({d,vrf:v,cfg:oc,ifs:c.ifs.get(d.id)??[]});}
  if(ospfNodes.length){const vh=vrfOspf(ospfNodes,i=>deliver(c,null,null,i as L3If,{src:i.mac,dst:'01:00:5e:00:00:05',kind:'OSPF',summary:'',l3:[]}),i=>ospfCostOf(i as L3If));for(const [k,r] of vh)vpre.get(k.replace('|','#'))!.push(...r);}
  for(const d of routers){const g=d.net?.bgp as {vrfs?:Record<string,{neighbors?:unknown[];networks?:unknown[];redistribute?:string[]}>}|undefined;if(!g?.vrfs)continue;
   for(const [v,cfg] of Object.entries(g.vrfs)){const id=d.id+'#'+v;if(!vpre.has(id))vpre.set(id,vrfBase(d,v,c.ifs.get(d.id)??[]));
    const vd={...d,id,name:`${d.name} vrf ${v}`,net:{...d.net,bgp:{...(d.net!.bgp as object),neighbors:cfg.neighbors??[],networks:cfg.networks??[],redistribute:cfg.redistribute??[]}}} as unknown as Device;
    virtIfs.set(id,(c.ifs.get(d.id)??[]).filter(i=>i.vrf===v));realOf.set(id,d);vnodes.push({d,vrf:v,id});vst.vpnLabel.set(id,10000+Object.keys(g.vrfs).sort().indexOf(v));(vd as {_vrf?:string})._vrf=v;bgpVirt.push(vd);}}}
 // eBGP/iBGP between directly connected peers (and loopback iBGP over the IGP); per-VRF speakers peer with CEs on their VRF interfaces
 const bgpRouters=[...(hit?[]:routers).filter(d=>d.net?.bgp),...bgpVirt];
 const bIfs=(id:string)=>virtIfs.get(id)??c.ifs.get(id)!,bPre=(id:string)=>vpre.get(id)??pre.get(id)!,rOf=(id:string)=>realOf.get(id)?.id??id;
 const owner=(ip:string)=>{for(const d of bgpRouters){const virt=virtIfs.has(d.id);for(const i of bIfs(d.id))if(i.ip===ip&&i.up&&(virt||!i.vrf))return {d,i};}};
 const sessions=new Map<string,BgpSession[]>();
 for(const d of bgpRouters){const s:BgpSession[]=[];if(busy(rOf(d.id))){sessions.set(d.id,s);c.bgpUp.set(d.id,[]);continue;} /* keepalives missed under CPU saturation */
  for(const n of d.net!.bgp!.neighbors??[]){if(!isIp(n.ip))continue;const o=owner(n.ip);if(!o||o.d.net!.bgp!.asn!==n.remoteAs||lost(rOf(d.id),rOf(o.d.id),3))continue;if(faultOn(c.b,'bgp-flap',rOf(d.id),rOf(o.d.id)))continue; /* session flapping: down at this instant, routes withdrawn */const direct=viaIf(bPre(d.id).filter(r=>r.code==='C'),n.ip);const ebgp=n.remoteAs!==d.net!.bgp!.asn;
   // the TCP session's source address: update-source interface, else the egress interface toward the neighbour (IGP/static route)
   const us=(n as {updateSource?:string}).updateSource;const usIf=us?bIfs(d.id).find(i=>i.up&&(i.name===us||shortIf(i.name)===us||i.name.toLowerCase()===us.toLowerCase().replace(/^lo(?=\d)/,'loopback')||i.name.replace(/^Loopback/,'lo')===us)):undefined;
   const via=direct??viaIf(bPre(d.id),n.ip);if(!via)continue;
   if(!direct&&ebgp&&!(n as {ebgpMultihop?:number}).ebgpMultihop)continue; /* eBGP to a non-connected address needs ebgp-multihop (TTL 1 otherwise) */
   {type NX={shutdown?:boolean;password?:string;maxPrefix?:number};const me=n as NX,them=(o.d.net!.bgp!.neighbors??[]).find(x=>x.remoteAs===d.net!.bgp!.asn) as NX|undefined;
    if(me.shutdown||them?.shutdown)continue; /* Idle (Admin) */
    if((me.password??'')!==(them?.password??''))continue; /* TCP MD5 signature mismatch: the SYN is dropped */
    if(me.maxPrefix!==undefined&&(o.d.net!.bgp!.networks??[]).length>me.maxPrefix)continue;} /* maximum-prefix exceeded: session torn down (Idle PfxCt) */
   const myIp=usIf?.ip??bIfs(d.id).find(i=>i.name===via)?.ip;
   if(!o.d.net!.bgp!.neighbors?.some(x=>x.ip===myIp&&x.remoteAs===d.net!.bgp!.asn))continue; /* the peer only accepts the session from the address it is configured for */
   s.push({peer:o.d,ip:n.ip,ebgp,iface:direct??via,local:myIp!});}
  sessions.set(d.id,s);c.bgpUp.set(d.id,s.map(x=>x.ip));}
 const cfgNbrs=(d:Device)=>(d.net!.bgp!.neighbors??[]).filter(n=>isIp(n.ip));
 /* path selection, policy, route reflection and next-hop handling (bgp.ts); VPNv4 imports are injected into the importing VRF and re-run */
 const preAll=new Map([...pre,...vpre]);const bRid=(d:Device)=>(d.net!.bgp as {routerId?:string}).routerId??routerId(realOf.get(d.id)??d,c.ifs.get(rOf(d.id))!);
 const bgIn={routers:bgpRouters,sessions,pre:preAll,routerId:bRid,maxPaths:(d:Device)=>bgpMaxPaths(realOf.get(d.id)??d),
  connected:(d:Device,ip:string)=>(virtIfs.get(d.id)??c.ifs.get(d.id)!.filter(i=>!i.vrf)).some(i=>i.ip&&i.mask&&i.up&&sameNet(ip,i.ip,i.mask))};
 let bg=computeBgp(bgIn);
 if(vst&&vnodes.length){const pes=[...new Set(vnodes.map(n=>n.d))];
  const vpnIps=(pe:Device)=>((pe.net!.bgp as {vpnv4?:{neighbors?:string[]}}).vpnv4?.neighbors??[]).filter(isIp);
  const peersOf=(pe:Device)=>pes.filter(q=>q!==pe&&vpnIps(pe).some(ip=>(c.bgpUp.get(pe.id)??[]).includes(ip)&&(c.ifs.get(q.id)??[]).some(i=>i.ip===ip&&!i.vrf))&&vpnIps(q).some(ip=>(c.ifs.get(pe.id)??[]).some(i=>i.ip===ip&&!i.vrf)));
  const peLb=(pe:Device)=>(sessions.get(pe.id)??[]).find(x=>vpnIps(pe).includes(x.ip))?.local;
  for(const pe of pes)for(const ip of vpnIps(pe))if(!(c.bgpUp.get(pe.id)??[]).includes(ip))vst.issues.push({device:pe.id,kind:'vpnv4',text:`${pe.name}: VPNv4 neighbor ${ip} is not an established BGP session (configure it under router bgp with update-source Loopback0 on both PEs)`});
  let sig='';
  /* VPN label allocation (A045): per prefix by default (IOS-XE / NX-OS); one label per VRF with `mpls label mode per-vrf` */
  const ppl=new Map<string,Map<string,{label:number;vrf:string;prefix:string;mask:string}>>();(vst as {ppl?:typeof ppl}).ppl=ppl;
  const labelOf=(n:{d:Device;vrf:string;id:string},p:{prefix:string;mask:string})=>{if(perVrf(n.d))return vst!.vpnLabel.get(n.id)!;let m=ppl.get(n.d.id);if(!m)ppl.set(n.d.id,m=new Map());const k=n.vrf+'|'+p.prefix+'/'+p.mask;let e=m.get(k);if(!e){e={label:20000+m.size,vrf:n.vrf,prefix:p.prefix,mask:p.mask};m.set(k,e);}return e.label;};
  for(let it=0;it<5;it++){const ex=vpnExchange(vnodes,id=>(bg.table.get(id)??[]).flatMap(t=>t.paths.filter(p=>p.best)),peersOf,peLb,labelOf,pe=>bRid(pe));
   for(const [id,ps] of ex.inject){const pe=realOf.get(id)!;for(const p of ps){const l=lspTo(vst,pe,vst.bestPre!.get(pe.id)??[],p.nextHop);if(!l){p.fixedValid=false;p.invalid=`next hop ${p.nextHop} (PE loopback) is not reachable in the IGP`;}else{const r=(vst.bestPre!.get(pe.id)??[]).find(x=>x.code!=='L'&&sameNet(p.nextHop,x.prefix,x.mask));p.igpMetric=r?.metric??0;}}}
   const ns=JSON.stringify([...ex.inject].map(([k,v])=>[k,v.map(p=>[p.prefix,p.mask,p.nextHop,p.asPath,p.fixedValid])]));vst.vpnv4=ex.rows;if(ns===sig)break;sig=ns;bg=computeBgp({...bgIn,inject:ex.inject});}}
 c.bgpTable=new Map([...bg.table].filter(([k])=>!realOf.has(k)));
 for(const d of bgpRouters){const info=cfgNbrs(d).map(n=>{const s=sessions.get(d.id)!.find(x=>x.ip===n.ip),o=owner(n.ip);const k=bg.counts.get(d.id)?.get(n.ip);return s?{peer:n.ip,remoteAs:n.remoteAs,state:'Established' as const,peerRouterId:bRid(s.peer),pfxRcd:k?.rcd??0,pfxSent:k?.sent??0}:{peer:n.ip,remoteAs:n.remoteAs,state:o?'Active' as const:'Idle' as const,peerRouterId:'0.0.0.0',pfxRcd:0,pfxSent:0};});
  if(realOf.has(d.id)){vst!.vrfInfo??=new Map();vst!.vrfInfo.set(d.id.replace('#','|'),info);c.bgpUp.delete(d.id);}else c.bgpInfo.set(d.id,info);}
 for(const d of bgpRouters)if(!realOf.has(d.id))pre.get(d.id)!.push(...(bg.install.get(d.id)??[]));
 if(vst){ // VRF routing tables: base (connected/static/OSPF) + BGP in the VRF (CE-learned) + VPNv4 imports through the LSP
  for(const [id,base] of vpre){const pe=realOf.get(id)??at(c.b,id.split('#')[0])!;const list=[...base,...(bg.install.get(id)??[])];
   for(const t of bg.table.get(id)??[])for(const p of t.paths){if(!p.vpn||!(p.best||p.multipath)||!p.valid)continue;const l=lspTo(vst,pe,vst.bestPre!.get(pe.id)??[],p.nextHop);if(!l)continue;
    list.push({code:'B',prefix:p.prefix,mask:p.mask,nextHop:p.nextHop,iface:l.iface,...(l.nextHop&&l.nextHop!==p.nextHop?{via:l.nextHop}:{}),ad:200,metric:p.med,mpls:{labels:[...l.labels,p.vpnLabel!],pe:p.vpnPe,vpnLabel:p.vpnLabel,...(l.reason?{broken:l.reason}:{})}} as RouteEntry);}
   vst.vrfRib.set(id.replace('#','|'),pickBest(list,bgpMaxPaths(pe)));if(bg.table.has(id))vst.vrfBgp.set(id.replace('#','|'),bg.table.get(id)!);}
  for(const n of vnodes){let t=vst.lfib.get(n.d.id);if(!t)vst.lfib.set(n.d.id,t=new Map());if(perVrf(n.d)){const lb=vst.vpnLabel.get(n.id)!;t.set(lb,{inLabel:lb,outLabel:'pop',prefix:'vrf:'+n.vrf,mask:'',kind:'vpn',vrf:n.vrf});continue;}
   for(const e of (vst as {ppl?:Map<string,Map<string,{label:number;vrf:string;prefix:string;mask:string}>>}).ppl?.get(n.d.id)?.values()??[])if(e.vrf===n.vrf){
    /* A395: what the egress PE does with a per-prefix VPN label — a connected VRF prefix is an aggregate (IP lookup in the VRF), a prefix learned
       from the CE goes straight out unlabelled ("No Label") to the CE-facing interface and next hop */
    const r=(vst.vrfRib.get(`${n.d.id}|${n.vrf}`)??[]).find(x=>x.prefix===e.prefix&&x.mask===e.mask&&x.code!=='L');
    t.set(e.label,r&&r.code!=='C'&&r.iface?{inLabel:e.label,outLabel:'untagged',prefix:e.prefix,mask:e.mask,kind:'vpn',vrf:n.vrf,iface:r.iface,...(r.nextHop?{nextHop:r.nextHop}:{})}:{inLabel:e.label,outLabel:'aggregate',prefix:e.prefix,mask:e.mask,kind:'vpn',vrf:n.vrf});}}
  delete vst.bestPre;c.vpn=vst;}
 // best per prefix by AD then metric (equal-cost entries kept)
 for(const [id,list] of pre){const by=new Map<string,RouteEntry[]>();for(const r of list){const k=r.prefix+'/'+r.mask+(r.code==='L'?'L':'');const cur=by.get(k);if(!cur||r.ad<cur[0].ad||(r.ad===cur[0].ad&&r.metric<cur[0].metric))by.set(k,[r]);else if(r.ad===cur[0].ad&&(r.metric===cur[0].metric||((r as {unequal?:boolean}).unequal&&r.code===cur[0].code))&&r.code!=='C'&&r.code!=='L'&&!cur.some(x=>x.nextHop===r.nextHop)&&cur.length<(r.code==='B'&&at(c.b,id)?bgpMaxPaths(at(c.b,id)!):MAX_PATHS))cur.push(r);}
  let all=[...by.values()].flat();const dv0=at(c.b,id),lim=dv0?limitsOf(dv0).ipv4Routes:undefined;
  if(lim&&all.length>lim){const pri=(r:RouteEntry)=>r.code==='C'||r.code==='L'?0:r.code==='S'||r.code==='S*'?1:2;const ord=[...all].sort((x,y)=>pri(x)-pri(y)||x.ad-y.ad||maskLen(y.mask)-maskLen(x.mask)||ip2n(x.prefix)-ip2n(y.prefix));c.ribOverflow.set(id,{limit:lim,dropped:ord.slice(lim)});all=ord.slice(0,lim);}
  c.rib.set(id,all.sort((x,y)=>ip2n(x.prefix)-ip2n(y.prefix)||maskLen(x.mask)-maskLen(y.mask)||(x.code==='L'?1:0)-(y.code==='L'?1:0)));}
  if(hit){const byKey=new Map<string,L3If>();for(const l of c.ifs.values())for(const i of l)byKey.set(i.key,i);
  for(const [k,v] of hit.rid)c.rid.set(k,v);for(const [k,v] of hit.adj)c.adj.set(k,v.map(a=>({...a,me:byKey.get(a.me.key)??a.me,nbr:byKey.get(a.nbr.key)??a.nbr})));
  for(const [k,v] of hit.rib)c.rib.set(k,v.map(r=>({...r})));for(const [k,v] of hit.ribOverflow)c.ribOverflow.set(k,{limit:v.limit,dropped:v.dropped.map(r=>({...r}))});
  c.rip=hit.rip;c.eigrp=hit.eigrp;c.bgpTable=hit.bgpTable;c.vpn=hit.vpn;for(const [k,v] of hit.bgpUp)c.bgpUp.set(k,[...v]);for(const [k,v] of hit.bgpInfo)c.bgpInfo.set(k,v.map(x=>({...x})));}
 else if(rkey){const ids=new Set(RD.map(d=>d.id)),pick=<T,>(m:Map<string,T>)=>new Map([...m].filter(([k])=>ids.has(k)));
  ROUTE_MEMO.set(rkey,{vpn:c.vpn,bgpTable:c.bgpTable,rip:c.rip,eigrp:c.eigrp,rid:pick(c.rid),adj:pick(c.adj),rib:new Map([...pick(c.rib)].map(([k,v])=>[k,v.map(r=>({...r}))])),ribOverflow:pick(c.ribOverflow),bgpUp:pick(c.bgpUp),bgpInfo:pick(c.bgpInfo)});if(ROUTE_MEMO.size>16)ROUTE_MEMO.delete(ROUTE_MEMO.keys().next().value!);}
 // device order for every per-device table (same as a full build)
 const ord=(m:Map<string,unknown>)=>{const e=c.b.devices.filter(d=>m.has(d.id)).map(d=>[d.id,m.get(d.id)] as [string,unknown]);m.clear();for(const [k,v] of e)m.set(k,v);};
 ord(c.rib as Map<string,unknown>);ord(c.ribOverflow as Map<string,unknown>);ord(c.rid as Map<string,unknown>);ord(c.adj as Map<string,unknown>);ord(c.bgpUp as Map<string,unknown>);ord(c.bgpInfo as Map<string,unknown>);
}
/** Longest-prefix match; equal-cost paths are chosen per flow by a deterministic hash of src/dst. */
/** Management VRF table: the mgmt port's connected subnet + its default gateway (nothing leaks from the global table). */
export function vrfRib(c:Ctx,d:Device,vrf:string):RouteEntry[]{const vt=c.vpn?.vrfRib.get(d.id+'|'+vrf);if(vt)return vt;const out:RouteEntry[]=[];const m=mgmtCfg(d);
 for(const i of c.ifs.get(d.id)??[]){if(i.vrf!==vrf||!i.up||!i.ip||!i.mask)continue;out.push({code:'C',prefix:netOf(i.ip,i.mask),mask:i.mask,iface:i.name,ad:0,metric:0},{code:'L',prefix:i.ip,mask:'255.255.255.255',iface:i.name,ad:0,metric:0});
  if(isIp(m?.gateway)&&sameNet(m!.gateway!,i.ip,i.mask))out.push({code:'S*',prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:m!.gateway,iface:i.name,ad:1,metric:0});}
 return out;}
/* numeric form of a RIB (prefix, mask, length), kept per RIB array and refreshed when the array or an entry changes */
const RIBN=new WeakMap<RouteEntry[],{n:number;keys:RouteEntry[];p:Uint32Array;m:Uint32Array;l:Uint8Array}>();
function ribNum(rib:RouteEntry[]){let e=RIBN.get(rib);if(e&&e.n===rib.length&&e.keys.every((r,i)=>r===rib[i]))return e;const n=rib.length,p=new Uint32Array(n),m=new Uint32Array(n),l=new Uint8Array(n);
 for(let i=0;i<n;i++){const r=rib[i];m[i]=ip2n(r.mask);p[i]=(ip2n(r.prefix)&m[i])>>>0;l[i]=maskLen(r.mask);}e={n,keys:[...rib],p,m,l};RIBN.set(rib,e);return e;}
/** `ip ospf network point-to-point` configured on this L3 interface (physical port or SVI). */
export const ospfP2pCfg=(i:L3If)=>((i.kind==='svi'?i.dev.net?.svis?.[String(i.vlan)]:i.dev.net?.ifaces?.[i.port??'']) as {ospfNetwork?:string}|undefined)?.ospfNetwork==='point-to-point';
export function lookupRoute(c:Ctx,d:Device,ip:string,src='',vrf?:string):RouteEntry|undefined{let best:RouteEntry[]=[];
 const rib=vrf?vrfRib(c,d,vrf):c.rib.get(d.id)??[];const nr=ribNum(rib),x=ip2n(ip);let bl=-1;
 for(let i=0;i<rib.length;i++){if(((x&nr.m[i])>>>0)!==nr.p[i])continue;const r=rib[i],l=nr.l[i];if(l>bl){best=[r];bl=l;}else if(l===bl&&r.code!=='L'&&best[0].code!=='L')best.push(r);}
 return best.length<=1?best[0]:best[flowHash(src,ip,faultsOf(c.b).some(f=>f.cause==='ecmp-polarization')?'':c.rid.get(d.id)??d.name)%best.length];}
/** All equal-cost routes a device holds toward `ip` (the ECMP set). */
export function ecmpRoutes(c:Ctx,d:Device,ip:string):RouteEntry[]{let best:RouteEntry[]=[];
 for(const r of c.rib.get(d.id)??[])if(sameNet(ip,r.prefix,r.mask)){const l=maskLen(r.mask),bl=best.length?maskLen(best[0].mask):-1;if(l>bl)best=[r];else if(l===bl&&r.code!=='L'&&best[0].code!=='L')best.push(r);}
 return best;}
export const flowHash=(src:string,dst:string,salt:string)=>{let h=2166136261;for(const ch of src+'>'+dst+'@'+salt){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;};

/** EtherChannel: bundle compatible member links between the same two devices into one logical link
   (represented by its lowest member slot); negotiate LACP/PAgP/static and suspend inconsistent members. */
function bundleChannels(links:Link[]):{channels:Chan[];memberUp:Map<string,boolean>;mlag:Map<string,MlagInfo>}{
 // channel-group config; a Linux bond is LACP (802.3ad) or a static bundle (balance-rr / balance-xor) towards the switch
 const bondCg=(e:Ep)=>{const bd=e.dev.net?.hostExtra?.bond;if(!bd||!bd.members.includes(e.port))return undefined;const m=bd.mode as string;return m==='802.3ad'?{id:1,mode:'active' as const}:m==='balance-rr'||m==='balance-xor'?{id:1,mode:'on' as const}:undefined;};
 const cg=(e:Ep)=>e.dev.net?.ifaces?.[e.port]?.channelGroup??bondCg(e);
 const proto=(m:string)=>m==='active'||m==='passive'?'LACP' as const:m==='desirable'||m==='auto'?'PAgP' as const:'none' as const;
 const rate=(e:Ep)=>(e.dev.net?.ifaces?.[e.port] as {lacpRate?:string}|undefined)?.lacpRate??(e.dev.net?.hostExtra?.bond?.members.includes(e.port)?'slow':'slow');
 const chans=new Map<string,Chan>(),memberUp=new Map<string,boolean>(),groups=new Map<string,{l:Link;a:Ep;b:Ep}[]>(),why=new Map<Link,string>();
 const chanOf=(e:Ep)=>{const g=cg(e)!,k=e.dev.id+'|'+g.id;let ch=chans.get(k);if(!ch){ch={dev:e.dev.id,id:g.id,protocol:proto(g.mode),members:[],layer:isL2Port(e.dev,e.port)?'L2':'L3',up:false};chans.set(k,ch);}return ch;};
 const state=new Map<Link,'P'|'I'|'s'|'D'|'H'>();
 // ---- MLAG (Arista): peers in one domain with the peer-link up form one LACP system for Port-Channels with the same `mlag <id>`.
 // Primary = lower system MAC. Peer-link down: with a working dual-primary detection heartbeat (peer-address heartbeat) the secondary
 // err-disables its MLAG ports; without it both stay primary and the partner sees two system IDs (it keeps one side, suspends the other).
 type Eos={mlag?:{domain?:string;peerLink?:string;shutdown?:boolean;heartbeat?:string;reloadDelay?:number};mlagIds?:Record<string,number>};
 const eosOf=(d:Device)=>(d.net as {eos?:Eos}|undefined)?.eos;
 const mlagIdOf=(e:Ep)=>{const g=e.dev.net?.ifaces?.[e.port]?.channelGroup;if(!g)return undefined;const ids=eosOf(e.dev)?.mlagIds??{};const hit=Object.entries(ids).find(([k])=>(k.match(/(\d+)$/)?.[1])===String(g.id));return hit?.[1];};
 const mlag=new Map<string,MlagInfo>();
 {const ms=[...new Set(links.flatMap(l=>[l.a.dev,l.b.dev]))].filter(d=>eosOf(d)?.mlag?.domain&&!eosOf(d)!.mlag!.shutdown&&deviceOnline(d));
  for(const a of ms)for(const z of ms){if(a.id>=z.id||eosOf(a)!.mlag!.domain!==eosOf(z)!.mlag!.domain)continue;const pl=(d:Device)=>eosOf(d)!.mlag!.peerLink?.match(/(\d+)$/)?.[1];
   const between=links.filter(l=>!l.stack&&((l.a.dev.id===a.id&&l.b.dev.id===z.id)||(l.a.dev.id===z.id&&l.b.dev.id===a.id)));
   const onPl=(l:Link,d:Device)=>{const e=l.a.dev.id===d.id?l.a:l.b;return !pl(d)||String(e.dev.net?.ifaces?.[e.port]?.channelGroup?.id)===pl(d);};
   const plLinks=between.filter(l=>onPl(l,a)&&onPl(l,z)),formed=plLinks.some(l=>l.up);
   const hb=!!(eosOf(a)!.mlag!.heartbeat&&eosOf(z)!.mlag!.heartbeat);
   const [pri,sec]=macFor(a.id,'bridge')<macFor(z.id,'bridge')?[a,z]:[z,a];const dom=eosOf(a)!.mlag!.domain!;
   const plPorts=(d:Device)=>new Set(plLinks.map(l=>l.a.dev.id===d.id?l.a.port:l.b.port));
   mlag.set(pri.id,{peer:sec.id,domain:dom,formed,primary:true,dualPrimary:!formed&&!hb,peerLinkPorts:plPorts(pri),mlagPorts:new Set()});
   mlag.set(sec.id,{peer:pri.id,domain:dom,formed,primary:false,dualPrimary:!formed&&!hb,peerLinkPorts:plPorts(sec),mlagPorts:new Set()});}}
 const sysKey=(e:Ep)=>{const m=mlag.get(e.dev.id),id=mlagIdOf(e);if(!m||id===undefined)return undefined;m.mlagPorts.add(e.port);return m.formed?`mlag:${m.domain}|m${id}`:undefined;};
 for(const l of links){if(l.stack)continue;const ga=cg(l.a),gb=cg(l.b);if(!ga&&!gb)continue;
  {const sec=[l.a,l.b].find(e=>{const m=mlag.get(e.dev.id);return m&&!m.formed&&!m.primary&&!m.dualPrimary&&mlagIdOf(e)!==undefined;});
   if(sec){mlag.get(sec.dev.id)!.mlagPorts.add(sec.port);l.up=false;l.reason=`MLAG peer-link down, peer still alive (dual-primary detection heartbeat up): secondary ${sec.dev.name} err-disables its MLAG interfaces`;state.set(l,'D');continue;}}
  if(!ga||!gb){state.set(l,!l.up?'D':ga?.mode==='active'||gb?.mode==='active'?'s':'I');if(l.up&&(ga?.mode==='active'||gb?.mode==='active'))why.set(l,'no LACPDUs from the partner (it is not running LACP) — member suspended');continue;}
  const pa=proto(ga.mode),pb=proto(gb.mode);let st:'P'|'I'|'s'|'D'='P';
  if(!l.up)st='D';else if(pa!==pb){st='s';why.set(l,`protocol mismatch (${ga.mode} vs ${gb.mode})`);}else if(pa==='LACP'&&ga.mode==='passive'&&gb.mode==='passive')st='I';else if(pa==='PAgP'&&ga.mode==='auto'&&gb.mode==='auto')st='I';
  // a degraded member: LACPDUs ride the same errored link — with fast timers (1 s, 3 s timeout) CRC loss or flaps time the partner out
  // and the member is suspended; with slow timers (30 s / 90 s) it usually stays bundled and silently drops the traffic hashed onto it
  if(st==='P'&&pa==='LACP'){const flap=/flap/i.test(l.reason),crc=(l.eff??1)<1;const fast=rate(l.a)==='fast'||rate(l.b)==='fast';
   if(flap||(crc&&fast)){st='s';why.set(l,flap?'link flapping: LACPDUs lost, partner timed out (member suspended)':`CRC errors: LACPDUs lost with fast timers (3 s timeout) — member suspended`);}}
  state.set(l,st);
  if(st==='P'){let a=l.a,b=l.b;let ka=sysKey(a)??stackKey(a.dev)+'|'+ga.id,kb=sysKey(b)??stackKey(b.dev)+'|'+gb.id;if(ka>kb){[a,b]=[b,a];[ka,kb]=[kb,ka];}
   const k=ka+'>'+kb;groups.set(k,[...(groups.get(k)??[]),{l,a,b}]);}}
 // dual primary: the LACP partner of an MLAG pair sees two system IDs and keeps only the bundle towards one of them
 for(const [k,ls] of groups){const sides=[...new Set(ls.map(x=>x.b.dev.id))].concat([...new Set(ls.map(x=>x.a.dev.id))]);void sides;}
 // members whose group already bundles towards another device are suspended
 const peerOfGroup=new Map<string,string>();
 for(const [k,ls] of [...groups.entries()].sort((x,y)=>y[1].length-x[1].length||(x[0]<y[0]?-1:1))){const [ka,kb]=k.split('>');
  for(const [mine,peer] of [[ka,kb],[kb,ka]]){const prev=peerOfGroup.get(mine);if(prev&&prev!==peer.split('|')[0]){ls.forEach(x=>{state.set(x.l,'s');why.set(x.l,[...mlag.values()].some(m=>m.dualPrimary)?'LACP partner system ID differs (MLAG dual primary: no peer-link, no heartbeat) — member suspended':'members connect to different partners — suspended');});groups.delete(k);break;}peerOfGroup.set(mine,peer.split('|')[0]);}}
 for(const ls of groups.values()){
  ls.sort((x,y)=>x.a.dev.id<y.a.dev.id?-1:x.a.dev.id>y.a.dev.id?1:ports(x.a.dev).indexOf(x.a.port)-ports(y.a.dev).indexOf(y.a.port));
  const sig=(e:Ep)=>JSON.stringify([e.dev.portProfiles?.[e.port]??null,nativeOf(e.dev,e.port),isL2Port(e.dev,e.port)]);const ref=ls[0];
  const ok0=ls.filter(x=>x.l.speed===ref.l.speed&&sig(x.a)===sig(ref.a)&&sig(x.b)===sig(ref.b));
  for(const x of ls)if(!ok0.includes(x)){state.set(x.l,'s');why.set(x.l,'speed or switchport configuration differs from the other members');}
  // LACP: the side with the better system ID (lacp system-priority, then MAC) picks the active members by port priority (lower wins), then port number
  {const sid=(d:Device):[number,string]=>[d.net?.lacpSystemPriority??32768,macFor(d.id,'')];const sa=sid(ref.a.dev),sb=sid(ref.b.dev),decA=sa[0]<sb[0]||(sa[0]===sb[0]&&sa[1]<=sb[1]);
   const pp=(e:Ep)=>e.dev.net?.ifaces?.[e.port]?.lacpPortPriority??32768;ok0.sort((x,y)=>{const ex=decA?x.a:x.b,ey=decA?y.a:y.b;return pp(ex)-pp(ey)||ports(ex.dev).indexOf(ex.port)-ports(ey.dev).indexOf(ey.port);});}
  const mb=(d:Device)=>((d.net?.portChannels?.[String(cg(ref.a)?.id??'')] as {maxBundle?:number}|undefined)?.maxBundle);
  const maxM=Math.min(limitsOf(ref.a.dev).lagMembersMax??Infinity,limitsOf(ref.b.dev).lagMembersMax??Infinity,mb(ref.a.dev)??Infinity,mb(ref.b.dev)??Infinity),ok=ok0.slice(0,maxM);
  for(const x of ok0.slice(maxM)){state.set(x.l,'H');links.splice(links.indexOf(x.l),1);} /* LACP hot-standby: beyond the active-member limit */
  // min-links: the Port-channel stays down until enough members bundle
  const ml=Math.max(...[ref.a,ref.b].map(e=>{const g=cg(e);return (e.dev.net?.portChannels?.[String(g?.id)]?.minLinks)??1;}));
  if(ok.length<ml){for(const x of ok){state.set(x.l,'D');why.set(x.l,`Port-channel below min-links (${ok.length}/${ml}) — kept down`);x.l.up=false;x.l.reason=`Port-channel${cg(ref.a)!.id} down: ${ok.length} of the required ${ml} members (min-links)`;}continue;}
  const po:Link={...ref.l,a:ref.a,b:ref.b,id:`po:${ref.a.dev.id}:${cg(ref.a)!.id}`,cables:ok.flatMap(x=>x.l.cables),speed:ok.reduce((t,x)=>t+x.l.speed,0),eff:Math.min(...ok.map(x=>x.l.eff??1)),
   members:ok.map(x=>({a:x.a.port,b:x.b.port,cable:x.l.cables[0],aDev:x.a.dev,bDev:x.b.dev,speed:x.l.speed,eff:x.l.eff??1})),channel:cg(ref.a)!.id,reason:`Port-channel${cg(ref.a)!.id} up (${ok.length} member${ok.length>1?'s':''} bundled${new Set(ok.map(x=>x.b.dev.id)).size>1||new Set(ok.map(x=>x.a.dev.id)).size>1?' across an MLAG pair':''}).`};
  for(const x of ok)links.splice(links.indexOf(x.l),1);links.push(po);
  for(const x of ok){chanOf(x.a).peer=x.b.dev.id;chanOf(x.b).peer=x.a.dev.id;chanOf(x.a).up=true;chanOf(x.b).up=true;}}
 for(const [l,st] of state){for(const e of [l.a,l.b]){if(!cg(e))continue;chanOf(e).members.push({port:e.port,state:st,...(why.get(l)?{why:why.get(l)}:{})});memberUp.set(pk(e.dev.id,e.port),st==='P'||st==='H'||(st==='I'&&l.up));}
  if(st==='s'&&links.includes(l)){l.up=false;l.reason=`EtherChannel member suspended: ${why.get(l)??'mode or config mismatch'} (%EC-5-SUSPENDED)`;}}
 for(const ch of chans.values())ch.members.sort((x,y)=>x.port<y.port?-1:1);
 return {channels:[...chans.values()],memberUp,mlag};
}

const memo=new Map<string,Ctx>();
/** Stack member numbers (1 = active): members ordered by bridge MAC, like the StackWise election default. */
function stackNumbers(b:Board):Map<string,number>{const out=new Map<string,number>(),done=new Set<string>();
 // StackWise Virtual: each chassis keeps its own configured switch number (after the reload that applies it), paired or not
 for(const d of b.devices){const sv=svlOf(d);if(d.kind!=='switch'||!sv?.links?.length)continue;done.add(d.id);out.set(d.id,sv.switchNumber??1);
  const st=svlState(b,d);if(st.formed&&st.peer){const act=st.role==='active'?d:st.peer;STACK_MASTER.set(d.id,act.id);}}
 for(const d of b.devices){if(d.kind!=='switch'||done.has(d.id))continue;const ms=[d,...backplaneClosure(b,d)];ms.forEach(m=>done.add(m.id));if(ms.length<2)continue;
  ms.sort((x,y)=>macFor(x.id,'bridge')<macFor(y.id,'bridge')?-1:1).forEach((m,i)=>{out.set(m.id,i+1);STACK_MASTER.set(m.id,ms[0].id);});}
 return out;}
/* Address domains: overlapping private space across NAT boundaries is normal. A domain is everything reachable over
   up links without crossing a NAT inside/outside boundary (an interface marked `ip nat outside` is its own side). */
const domCache=new WeakMap<Ctx,{ofPort:(d:Device,p:string)=>string;find:(k:string)=>string}>();
const natOutside=(d:Device,p:string)=>(d.net?.ifaces?.[p] as {nat?:string}|undefined)?.nat==='outside';
function domains(c:Ctx){let x=domCache.get(c);if(x)return x;const par=new Map<string,string>();
 const find=(k:string):string=>{let r=k;while(par.has(r)&&par.get(r)!==r)r=par.get(r)!;let y=k;while(par.has(y)&&par.get(y)!==r){const n=par.get(y)!;par.set(y,r);y=n;}return r;};
 /* a VRF interface belongs to that VRF's address space (VRF-Lite / L3VPN customers may reuse the same addresses) */
 const portVrf=(d:Device,p:string)=>{const f=d.net?.ifaces?.[p] as {vrf?:string;sub?:Record<string,{vrf?:string}>}|undefined;if(f?.vrf)return f.vrf;const subs=Object.values(f?.sub??{});return subs.length&&subs.every(x=>x.vrf&&x.vrf===subs[0].vrf)?subs[0].vrf:undefined;};
 const ofPort=(d:Device,p:string)=>{if(natOutside(d,p))return `${d.id}|out|${p}`;const v=portVrf(d,p);return v?`${d.id}|vrf|${v}`:`${d.id}|in`;};
 for(const l of c.links){if(!l.up)continue;const A=find(ofPort(l.a.dev,l.a.port)),B=find(ofPort(l.b.dev,l.b.port));if(A!==B)par.set(A,B);}
 x={ofPort,find};domCache.set(c,x);return x;}
/** Address domain of an interface (NAT boundaries split domains; disconnected sites are separate). */
export function domainOf(c:Ctx,i:L3If):string{const D=domains(c);let out=false;const n=i.dev.net;
 if(i.kind==='svi')out=(n?.svis?.[String(i.vlan)] as {nat?:string}|undefined)?.nat==='outside';
 else if(i.kind==='sub'&&i.port){const parent=n?.ifaces?.[i.port] as {nat?:string;sub?:Record<string,{vlan?:number;nat?:string}>}|undefined;const sb=Object.values(parent?.sub??{}).find(s=>s.vlan===i.vlan);out=(sb?.nat??parent?.nat)==='outside';}
 else if(i.port)out=natOutside(i.dev,i.port);
 if(i.vrf&&i.vrf!=='management'&&!out)return D.find(`${i.dev.id}|vrf|${i.vrf}`);
 return D.find(out&&i.port?`${i.dev.id}|out|${i.port}`:`${i.dev.id}|in`);}
/** The interface owning `ip`, preferring one in `near`'s address domain, then its site, then any (up first). */
/* every interface address → its owners, in interface order, once per context (ownerNear runs per BGP peer / ARP target) */
const IP_OWNERS=new WeakMap<Ctx,{ifs:Ctx['ifs'];m:Map<string,L3If[]>}>();
const ipOwners=(c:Ctx,ip:string):L3If[]=>{let x=IP_OWNERS.get(c);if(!x||x.ifs!==c.ifs){const m=new Map<string,L3If[]>();for(const l of c.ifs.values())for(const i of l)if(i.ip){const a=m.get(i.ip);if(a)a.push(i);else m.set(i.ip,[i]);}x={ifs:c.ifs,m};IP_OWNERS.set(c,x);}return x.m.get(ip)??[];};
export function ownerNear(c:Ctx,ip:string,near?:L3If|Device):L3If|undefined{const all:L3If[]=ipOwners(c,ip);if(all.length<2||!near)return all.find(i=>i.up)??all[0];
 const nearIf='key' in near?near:(c.ifs.get(near.id)??[]).find(i=>i.ip)??(c.ifs.get(near.id)??[])[0],dom=nearIf?domainOf(c,nearIf):undefined,site=('key' in near?near.dev:near).site;
 const rank=(i:L3If)=>(dom&&domainOf(c,i)===dom?0:2)+(site&&i.dev.site===site?0:1);return [...all].sort((x,y)=>rank(x)-rank(y)||Number(y.up)-Number(x.up))[0];}
export type StackInfo={id:string;members:{device:string;number:number;role:'active'|'standby'|'member'}[];ring:'full'|'half'|'none';via:'cable'|'backplane'|'mixed'};
/** The stack this device belongs to (undefined when standalone). Member 1 = active, 2 = standby (lowest bridge MACs). */
export function stackOf(b:Board,deviceId:string):StackInfo|undefined{const d=at(b,deviceId);if(!d||d.kind!=='switch')return;const ms=[d,...backplaneClosure(b,d)];if(ms.length<2)return;
 const nums=stackNumbers(b);const ord=[...ms].sort((x,y)=>(nums.get(x.id)??0)-(nums.get(y.id)??0));
 const cables=b.cables.filter(c=>c.type==='stack-cable'&&ms.some(m=>m.id===c.a.device)&&linkDetail(b,c).up).length,bp=ms.some(m=>m.stackBackplane);
 const svlRole=(m:Device)=>{const st=svlOf(m)?.links?.length?svlState(b,m):undefined;return st?.formed?st.role:undefined;}; /* SVL: active by priority, not by number */
 const act=ord.find(m=>svlRole(m)==='active')??ord[0];
 return {id:act.id,members:ord.map((m,i)=>({device:m.id,number:nums.get(m.id)??i+1,role:svlRole(m)==='active'||(!svlRole(m)&&i===0)?'active':svlRole(m)==='standby'||(!svlRole(m)&&i===1)?'standby':'member'})),ring:cables>=ms.length&&ms.length>2?'full':cables>=ms.length-1&&cables?'half':'none',via:cables&&bp?'mixed':cables?'cable':'backplane'};}
/** Stack member number (1-based) of a switch, or 1 when standalone — the leading digit of its port names (Gi2/0/1). */
export function stackMemberNumber(b:Board,deviceId:string):number{{const d=at(b,deviceId);const sv=d?svlOf(d):undefined;if(sv?.links?.length)return sv.switchNumber??1;}return stackOf(b,deviceId)?.members.find(m=>m.device===deviceId)?.number??1;}
/* Multi-hop runs: the engine's verdict for the whole run (through LC panels, cassettes and MPO trunks) is what every cable of the
   run reports. Disabled while a context is being built (the build itself evaluates the raw cables). */
let BUILDING=0,ISOLATED=0;
/** Content key for topology caches. Map positions (device x/y) never change the network — except a deliberate over-length run
    (a cable whose ends were dragged > 90 m apart, src/path/lengths.ts), which is kept as its own term. */
export function topoKey(b:Board):string{return scopeMemo(b,'net:topoKey',()=>topoKeyRaw(b));}
/** Per-revision content strings of every board object (devices without map x/y unless the position matters for RF), the
    building block of every topology cache key. Computed once per board revision. */
export type RevFps={/** per-device content hash, filled lazily */dh?:Map<string,string>;restH:string;dev:Map<string,string>;cab:Map<string,string>;rack:Map<string,string>;site:Map<string,string>;far:Map<string,number>;rest:string;svc:string};
/** map position matters for Wi-Fi RF (sited clients and radios) */
const rfPositioned=(d:Device)=>!!d.net?.wifi||d.kind==='ap'||!!(d.net?.ssids?.length);
export function revFps(b:Board):RevFps{return scopeMemo(b,'net:fps',()=>{const dev=new Map<string,string>(),cab=new Map<string,string>(),rack=new Map<string,string>(),site=new Map<string,string>(),far=new Map<string,number>();
 for(const d of b.devices)dev.set(d.id,JSON.stringify(stripDev(d)));for(const c of b.cables)cab.set(c.id,JSON.stringify(c));for(const r of b.racks)rack.set(r.id,JSON.stringify(r));for(const x of b.sites??[])site.set(x.id,JSON.stringify(x));
 for(const c of b.cables){const a=devOf(b,c.a.device),z=devOf(b,c.b.device);if(!a||!z||(a.site&&a.site===z.site))continue;const m=Math.round(Math.hypot(a.x-z.x,a.y-z.y)/40);if(m>90)far.set(c.id,m);}
 const {devices:_d,cables:_c,racks:_r,sites:_s,serviceCables:_sc,...rest}=b;const rs=JSON.stringify(rest);return {dev,cab,rack,site,far,rest:rs,restH:bigHash(rs),svc:JSON.stringify(b.serviceCables??null)};});}
/** the content a device contributes to topology keys: map x/y zeroed unless RF needs it, and without the saved startup-config
    (text + saved flag), which never changes forwarding — a `write memory` keeps every topology cache */
const stripDev=(d:Device):Device=>{const x=rfPositioned(d)?d:{...d,x:0,y:0};const n=d.net as {startup?:unknown;saved?:unknown;startupSnap?:unknown}|undefined;if(n&&('startup' in n||'saved' in n||'startupSnap' in n)){const {startup:_s,saved:_v,startupSnap:_n,...rest}=n;void _s;void _v;void _n;return {...x,net:rest} as Device;}return x;}; /* startupSnap: the CLI's copy of the saved config, taken at the first change — never forwarding state */
/* Interning: a content string ↦ a small integer, so cache keys hold numbers instead of kilobytes of JSON (native string hashing
   once per string object instead of re-hashing concatenated keys). Ids are never reused — after a reset the same content gets a
   new id, which can only cause a cache miss, never a false hit. */
const INTERN=new Map<string,number>();let INTERN_N=0;
const intern=(s:string)=>{let n=INTERN.get(s);if(n===undefined){if(INTERN.size>40000)INTERN.clear();n=++INTERN_N;INTERN.set(s,n);}return n;};
const devHash=(f:RevFps,id:string)=>{const m=f.dh??=new Map();let h=m.get(id);if(h===undefined){h='i'+intern(f.dev.get(id)??'');m.set(id,h);}return h;};
function topoKeyRaw(b:Board):string{
 /* composed from the revision strings (interned): rest of the board, every device (stripDev), cable, rack, site, service cable and
    deliberate over-length run, each in board order — the same information as one JSON pass, without re-serialising */
 const f=revFps(b);if(f.dev.size===b.devices.length&&f.cab.size===b.cables.length&&f.rack.size===b.racks.length&&f.site.size===(b.sites??[]).length)
  return ['T2',intern(f.rest),b.devices.map(d=>intern(f.dev.get(d.id)!)).join(','),b.cables.map(c=>intern(f.cab.get(c.id)!)+(f.far.has(c.id)?'~'+f.far.get(c.id):'')).join(','),b.racks.map(r=>intern(f.rack.get(r.id)!)).join(','),(b.sites??[]).map(x=>intern(f.site.get(x.id)!)).join(','),intern(f.svc)].join('|');
 /* duplicate ids (malformed boards): one JSON pass (map x/y zeroed except where RF needs it) + deliberate over-length runs */
 const far:string[]=[];for(const c of b.cables){const a=devOf(b,c.a.device),z=devOf(b,c.b.device);if(!a||!z||(a.site&&a.site===z.site))continue;const m=Math.round(Math.hypot(a.x-z.x,a.y-z.y)/40);if(m>90)far.push(c.id+':'+m);}
 /* the saved startup-config (text + saved flag) never changes forwarding: a `write memory` keeps the topology cache */
 return JSON.stringify({...b,devices:b.devices.map(stripDev)})+(far.length?'|far:'+far.join(','):'');}
/* per cables-array index of the passive-panel components (run sub-boards), rebuilt when the array changes */
const compIdx=new WeakMap<readonly unknown[],{n:number;devices:readonly unknown[];byEnd:Map<string,Board['cables']>}>();
/** The cables of one physical run (the cable plus everything reachable through passive panels) and the devices they touch. */
type CableT=Board['cables'][number];
function runIdx(b:Board){let ix=compIdx.get(b.cables);if(!ix||ix.n!==b.cables.length||ix.devices!==b.devices){const byEnd=new Map<string,CableT[]>();for(const c of b.cables)for(const e of [c.a,c.b]){const k=e.device;const l=byEnd.get(k);if(l)l.push(c);else byEnd.set(k,[c]);}ix={n:b.cables.length,devices:b.devices,byEnd};compIdx.set(b.cables,ix);}
 return ix!;}
/** cables and device ids joined to a cable through passive panels */
function runCables(b:Board,cableId:string):{cabs:Set<CableT>;devs:Set<string>}|undefined{const ix=runIdx(b) as {byId?:Map<string,CableT>;byEnd:Map<string,CableT[]>};
 if(!ix.byId)ix.byId=new Map(b.cables.map(c=>[c.id,c] as [string,CableT]));const c0=ix.byId.get(cableId);if(!c0)return;const byEnd=ix.byEnd;
 const cabs=new Set<CableT>([c0]),devs=new Set<string>(),q:CableT[]=[c0];
 while(q.length){const c=q.pop()!;for(const e of [c.a,c.b]){if(devs.has(e.device))continue;devs.add(e.device);const pd=devOf(b,e.device);if(pd?.kind!=='patch'&&pd?.modelKey!=='polatis-7000n')continue;for(const n of byEnd.get(e.device)??[])if(!cabs.has(n)){cabs.add(n);q.push(n);}}}
 return {cabs,devs};}
function runSubBoard(b:Board,cableId:string):Board|undefined{const r=runCables(b,cableId);if(!r)return;const {cabs,devs}=r;
 const ds=b.devices.filter(d=>devs.has(d.id)),racks=new Set(ds.map(d=>d.rack).filter(Boolean)),sites=new Set(ds.map(d=>d.site).filter(Boolean));
 return {...b,devices:ds,cables:b.cables.filter(c=>cabs.has(c)),racks:b.racks.filter(r=>racks.has(r.id)),...(b.sites?{sites:b.sites.filter(x=>sites.has(x.id))}:{}),serviceCables:(b.serviceCables??[]).filter(c=>devs.has(c.a.device)||devs.has(c.b.device))} as Board;}
const runMemo=new Map<string,{c:Ctx;sub:Board}>();
/** Topology of one run, built in isolation (no global memo churn, stack/lane globals restored afterwards). */
/** component id of a cable: the cables joined through passive panels share one (min cable id), per cables-array revision */
const compOf=(b:Board,cableId:string):string=>{const ix=runIdx(b) as {comp?:Map<string,string>};const m=ix.comp??=new Map();
 const hit=m.get(cableId);if(hit)return hit;const r=runCables(b,cableId);if(!r)return cableId;let id=cableId;for(const c of r.cabs)if(c.id<id)id=c.id;for(const c of r.cabs)m.set(c.id,id);return id;};
const RUNKEY=new WeakMap<RevFps,Map<string,string|undefined>>();
setRunKeyHook((b,c)=>{const sf=scopePeek<RevFps>(b,'net:fps');const f=sf??(LB&&LBF?LBF:undefined); /* inside a component build the whole board's revision strings describe the same device objects; otherwise only inside an analysis scope that already has them */if(!f)return undefined;
 const memo=(k:string,fn:()=>string|undefined)=>{if(sf)return scopeMemo(b,k,fn);let m=RUNKEY.get(f);if(!m)RUNKEY.set(f,m=new Map());if(m.has(k))return m.get(k);const v=fn();m.set(k,v);return v;}; /* per board revision */
 return memo('net:runkey:'+compOf(b,c.id),()=>{const r=runCables(b,c.id);if(!r)return undefined;const parts:string[]=[(b as {fiberGrade?:string}).fiberGrade??''];
 for(const x of r.cabs){parts.push(JSON.stringify(x));const a=devOf(b,x.a.device),z=devOf(b,x.b.device);if(a&&z&&!(a.site&&a.site===z.site)){const m=Math.round(Math.hypot(a.x-z.x,a.y-z.y)/40);if(m>90)parts.push('far'+m);}}
 for(const id of r.devs){const d=devOf(b,id);if(!d)continue;parts.push(f?devHash(f,id)+(rfPositioned(d)?'@'+d.x+','+d.y:''):JSON.stringify(rfPositioned(d)?d:{...d,x:0,y:0}));if(d.rack)parts.push(f?.rack.get(d.rack)??JSON.stringify(b.racks.find(k=>k.id===d.rack)??null));if(d.site)parts.push(f?.site.get(d.site)??JSON.stringify((b.sites??[]).find(k=>k.id===d.site)??null));}
 return bigHash(parts.join('\n'));});});
function runCtx(b:Board,cableId:string):Ctx|undefined{return scopeMemo(b,'net:run:'+compOf(b,cableId),()=>runCtxRaw(b,cableId));} /* one build per panel component per analysis scope / pinned board */
function runCtxRaw(b:Board,cableId:string):Ctx|undefined{const sub=runSubBoard(b,cableId);if(!sub)return;const key=topoKey(sub)+'|'+((b as {fiberGrade?:string}).fiberGrade??'')+JSON.stringify((b as {netFaults?:unknown}).netFaults??null);
 const hit=runMemo.get(key);if(hit&&(hit.sub.devices.every((d,i)=>d===sub.devices[i])||topoKeyRaw(hit.sub)===topoKeyRaw(sub)))return hit.c; /* cached objects must still hold this content */const saved=[LANES,LANE_RATE,STACK_MASTER,STACK_NO] as const;ISOLATED++;BUILDING++;
 try{const c=withBoardCache(sub,()=>buildCtxInner(sub));runMemo.set(key,{c,sub});if(runMemo.size>256)runMemo.delete(runMemo.keys().next().value!);return c;}
 finally{ISOLATED--;BUILDING--;[LANES,LANE_RATE,STACK_MASTER,STACK_NO]=saved as unknown as [typeof LANES,typeof LANE_RATE,typeof STACK_MASTER,typeof STACK_NO];}}
export type LinkState={up:boolean;reason:string;speedMbps:number;eff?:number;fiber?:FiberPathReport;ends?:[{device:string;port:string},{device:string;port:string}];cables:string[]};
/** Who hears a broadcast (ARP/DHCP) sent from `nic`, memoised per topology revision. Hosts on untagged access ports of the same
    switch + VLAN (no storm-control / port-security / voice VLAN on the port) share one flood. */
const bcastMemo=new WeakMap<Ctx,Map<string,L3If[]>>();
export function broadcastFrom(c:Ctx,nic:L3If,kind:'ARP'|'DHCP'='ARP'):L3If[]{
 {const pc=c.partOf?.get(nic.dev.id);if(pc)return broadcastFrom(pc,nic,kind);} /* merged context: a flood never leaves its component, whose (cached) context answers it */
let m=bcastMemo.get(c);if(!m){m=new Map();bcastMemo.set(c,m);}
 const pe=nic.port?c.peer.get(nic.dev.id+'|'+nic.port):undefined;let key=`${nic.key}|${nic.ip??''}|${kind}`;
 if(isHostDev(nic.dev)&&pe&&pe.link.up&&!pe.link.wifi&&pe.peer.dev.kind==='switch'&&isL2Port(pe.peer.dev,pe.peer.port)){const pr=portProfile(pe.peer.dev,pe.peer.port),ic=pe.peer.dev.net?.ifaces?.[pe.peer.port] as {storm?:unknown;portSecurity?:unknown}|undefined;
  if(pr.mode==='access'&&!ic?.storm&&!ic?.portSecurity&&!voiceOf(pe.peer.dev,pe.peer.port))key=`sw:${pe.peer.dev.id}|${pr.vlan}|${kind}`;}
 const h=m.get(key);if(h)return h;
 // across revisions: a flood is a function of its L2 island (devices, up links, interfaces, STP / err-disable state) only
 const isl=INCR?islandsOf(c).get(nic.dev.id):undefined,gk=isl!==undefined?isl+'#'+key:undefined;
 if(gk){const g=FLOOD_MEMO.get(gk);if(g){const ix=ifIndex(c);const r=g.map(k=>ix.get(k)).filter((x):x is L3If=>!!x);m.set(key,r);return r;}}
 const r=nic.up?deliver(c,null,null,nic,{src:nic.mac,dst:BCAST,kind,summary:'',l3:[]}):[];m.set(key,r);
 if(gk){FLOOD_MEMO.set(gk,r.map(i=>i.key));if(FLOOD_MEMO.size>20000)FLOOD_MEMO.clear();}return r;}
const FLOOD_MEMO=new Map<string,string[]>();
const ifIdx=new WeakMap<Ctx,Map<string,L3If>>();
const ifIndex=(c:Ctx)=>{let m=ifIdx.get(c);if(!m){m=new Map();for(const l of c.ifs.values())for(const i of l)m.set(i.key,i);ifIdx.set(c,m);}return m;};
const islandMemo=new WeakMap<Ctx,Map<string,string>>();
/** L2 islands: devices joined by up links that carry frames at layer 2 (an L2 switch port, an AP, Wi-Fi, stacking) — a broadcast never
    leaves its island. Each device maps to its island's content key (members, links, interfaces, STP and err-disable state). */
function islandsOf(c:Ctx):Map<string,string>{let out=islandMemo.get(c);if(out)return out;out=new Map();
 const par=new Map<string,string>(),f=(x:string):string=>{let r=x;while(par.has(r)&&par.get(r)!==r)r=par.get(r)!;let y=x;while(par.has(y)&&par.get(y)!==r){const n=par.get(y)!;par.set(y,r);y=n;}return r;};
 for(const d of c.b.devices)par.set(d.id,d.id);
 const l2=(e:Ep)=>(e.dev.kind==='switch'&&isL2Port(e.dev,e.port))||e.dev.kind==='ap'||e.port.startsWith('SSID:')||e.port==='WLAN';
 const up=c.links.filter(l=>l.up);for(const l of up)if(l.stack||l.wifi||l2(l.a)||l2(l.b)){const a=f(l.a.dev.id),z=f(l.b.dev.id);if(a!==z)par.set(a,z);}
 const fp=revFps(c.b),mem=new Map<string,string[]>();for(const d of c.b.devices){const r=f(d.id);const x=mem.get(r);if(x)x.push(d.id);else mem.set(r,[d.id]);}
 const stpBy=new Map<string,string[]>();for(const [k,v] of c.stp){const id=k.slice(0,k.indexOf('|'));const x=stpBy.get(id);const t=k+':'+v.state+v.role;if(x)x.push(t);else stpBy.set(id,[t]);}
 const linkBy=new Map<string,string[]>();for(const l of up){const r=f(l.a.dev.id);const t=`${l.id}|${l.a.dev.id}:${l.a.port}|${l.b.dev.id}:${l.b.port}|${l.stack}|${l.wifi?l.wifi.ssid+l.wifi.vlan:''}|${l.channel??''}|${(l.members??[]).map(m=>m.a+m.b).join(',')}`;const x=linkBy.get(r);if(x)x.push(t);else linkBy.set(r,[t]);}
 const err=[...c.errDisabled];
 for(const [r,ids] of mem){if(ids.length===1&&!linkBy.has(r)){out.set(ids[0],'solo:'+fp.dev.get(ids[0])+[...(c.ifs.get(ids[0])??[])].map(i=>`${i.key}|${i.ip}|${i.mask}|${i.up}|${i.vlan}|${i.mac}`).join(';'));continue;}
  const parts=[fp.restH];for(const id of ids){parts.push(fp.dev.get(id)??'');for(const i of c.ifs.get(id)??[])parts.push(`${i.key}|${i.ip}|${i.mask}|${i.up}|${i.vlan}|${i.kind}|${i.mac}|${i.vip}`);parts.push((stpBy.get(id)??[]).join(','));parts.push(err.filter(k=>k.startsWith(id+'|')).join(','));}
  parts.push((linkBy.get(r)??[]).join(';'));const key=parts.join('\n');for(const id of ids)out.set(id,key);}
 islandMemo.set(c,out);return out;}
/** Interaction-time link state for one cable (plug / move / unplug): evaluates only that cable's physical run — the engine's
    L1 verdict (carrier, optics, reach, loss, polarity, cassettes, FEC/speed, dirty connectors) without a full topology rebuild. */
export function linkStateOf(b:Board,cableId:string):LinkState|undefined{BUILDING++;try{const c=runCtx(b,cableId);if(!c)return;
 const l=c.links.find(x=>x.cables.includes(cableId)||x.id===cableId);
 if(!l){const why=c.deadRuns?.get(cableId);return {up:false,reason:why??'run is incomplete: no active port at one end',speedMbps:0,cables:[cableId]};}
 const strip=(p:string)=>p.replace(/\/\d$/,'');return {up:l.up,reason:l.reason,speedMbps:l.up?l.speed:0,...(l.eff!==undefined?{eff:l.eff}:{}),...(l.fiber?{fiber:l.fiber}:{}),ends:[{device:l.a.dev.id,port:strip(l.a.port)},{device:l.b.dev.id,port:strip(l.b.port)}],cables:l.cables};}
 finally{BUILDING--;}}
const runIndex=new WeakMap<Ctx,Map<string,Link[]>>();
const runsOf=(c:Ctx,id:string)=>{let m=runIndex.get(c);if(!m){m=new Map();for(const l of c.links)if(l.cables.length>1||l.fiber)for(const x of l.cables)m.set(x,[...(m.get(x)??[]),l]);runIndex.set(c,m);}return m.get(id);};
/* device lookup for the hook: a per-devices-array id map (the hook runs on every linkDetail) */
const devIdx=new WeakMap<readonly Device[],Map<string,Device>>();
const devOf=(b:Board,id:string)=>{let m=devIdx.get(b.devices);if(!m||m.size!==b.devices.length){m=new Map(b.devices.map(d=>[d.id,d] as [string,Device]));devIdx.set(b.devices,m);}return m.get(id);};
setFibrePathHook((b,cb)=>{if(BUILDING)return;const pa=devOf(b,cb.a.device),pb=devOf(b,cb.b.device);
 if(pa?.kind!=='patch'&&pb?.kind!=='patch'){ // a plain fibre cable: only a dirty connector changes the per-cable verdict
  if(!(pa&&isDirty(pa,cb.a.port))&&!(pb&&isDirty(pb,cb.b.port)))return;const l=runCtx(b,cb.id)?.links.find(x=>x.cables.includes(cb.id));if(!l)return;
  const why=l.reason.match(/(Loss of signal|Link flapping|Low optical margin)[^.]*\.?/)?.[0]??'';return l.up?{up:true,reason:why,crc:/margin|flap/i.test(why)}:{up:false,reason:l.reason,dark:/Loss of signal/.test(l.reason)};}
 const cx=scopePeek<Ctx>(b,'net:ctx')??runCtx(b,cb.id);if(!cx)return;const ls=runsOf(cx,cb.id);if(!ls?.length){const why=cx.deadRuns?.get(cb.id);return {up:false,reason:why??'run is incomplete: the light path through the panel does not reach an active port at both ends',dark:true};}
 const up=ls.find(l=>l.up);if(up){const f=up.fiber;return {up:true,reason:f&&f.marginDb<0.5?`Low optical margin through the cassettes (${f.marginDb} dB): CRC errors.`:'',lossDb:f?.lossDb,crc:!!f&&f.marginDb<0.5};}
 const l=ls[0];return {up:false,reason:l.reason,lossDb:l.fiber?.lossDb,dark:!!l.fiber&&(!l.fiber.polarityOk||/exceeds|dark|pair-wise/.test(l.reason))};});
/** Ordered cables and terminal ends of the multi-hop run through a cable (trace card). */
export function fibreRunOf(b:Board,cableId:string):{cables:string[];ends:[{device:string;port:string},{device:string;port:string}]}|undefined{const l=runsOf(buildCtx(b),cableId)?.[0];if(!l)return;
 const strip=(p:string)=>p.replace(/\/\d$/,'');return {cables:l.cables,ends:[{device:l.a.dev.id,port:strip(l.a.port)},{device:l.b.dev.id,port:strip(l.b.port)}]};}
export function buildCtx(b:Board):Ctx{noteDevices(b);return withBoardCache(b,()=>scopeMemo(b,'net:ctx',()=>{const r=dtpResolve(b);return buildCtxRaw(r);}));} /* DTP: dynamic ports take their negotiated mode first */ /* one build per board per scope: the signature JSON is the expensive part */
function buildCtxRaw(b:Board):Ctx{
 BUILDING++;try{return buildCtxInner(b);}finally{BUILDING--;}}
function buildCtxInner(b:Board):Ctx{const g=buildCtxSteps(b);for(;;){const r=g.next();if(r.done)return r.value;}}
/** Topology build in stages (signature → links → interfaces → spanning tree → routing) for idle-time scheduling. The finished
    context is memoised exactly like buildCtx, so a later buildCtx(b) is a cache hit. */
export function buildCtxIncremental(b0:Board):{next():{done:boolean;stage?:string;value?:Ctx}}{
 const b=dtpResolve(b0);const hit=scopePeek<Ctx>(b0,'net:ctx');if(hit)return {next:()=>({done:true,value:hit})};
 const g=buildCtxSteps(b);let saved:[typeof LANES,typeof LANE_RATE,typeof STACK_MASTER,typeof STACK_NO]|undefined,fin:Ctx|undefined;
 return {next(){if(fin)return {done:true,value:fin};BUILDING++;if(saved)[LANES,LANE_RATE,STACK_MASTER,STACK_NO]=saved;
  try{const r=withBoardCache(b,()=>g.next());saved=[LANES,LANE_RATE,STACK_MASTER,STACK_NO];if(r.done){fin=r.value;scopeMemo(b0,'net:ctx',()=>fin!);return {done:true,value:fin};}return {done:false,stage:r.value};}
  finally{BUILDING--;}}};}
/** A cached context now serves an equal-content board made of other objects (a dragged device, a reloaded board): point its device
    references at this board's objects so identity checks (link end === board device) keep holding. */
function rebind(c:Ctx,b:Board){if(c.b===b)return;c.b=b;fixRefs(c,new Map(b.devices.map(d=>[d.id,d] as [string,Device])));}
function fixRefs(c:Ctx,by:Map<string,Device>){const fix=(d:Device)=>by.get(d.id)??d;
 const ep=(e:Ep)=>{const n=fix(e.dev);if(n!==e.dev)e.dev=n;};
 for(const l of c.links){ep(l.a);ep(l.b);if(l.members)for(const m of l.members as {aDev?:Device;bDev?:Device}[]){if(m.aDev)m.aDev=fix(m.aDev);if(m.bDev)m.bDev=fix(m.bDev);}}
 for(const v of c.peer.values())ep(v.peer);for(const l of c.ifs.values())for(const i of l){const n=fix(i.dev);if(n!==i.dev)i.dev=n;}
 for(const l of c.vteps?.values()??[])for(const v of l)v.peer=fix(v.peer);}
/* ---------- incremental topology by independent components ----------
   Devices that cannot influence each other's topology (no cable path, not in one stack / SVL / HA / MLAG / FHRP group, not sharing
   Wi-Fi RF) form independent components. Each component's context is cached on its own content (members, their cables, racks,
   sites, board-level fields, HA/SVL latch state, and the whole-board inputs evaluated for it: thermal/power issues and — on boards
   without sites — the synthesized floor plan). A new revision rebuilds only the components whose key changed and merges the rest.
   Boards with VXLAN or VPN (cross-component control planes) and small boards take the full build. */
const COMP_MEMO=new Map<string,{cx:Ctx;devs:Device[]}>(),TP_MEMO=new Map<string,PhysIssue[]>();
const bigHash=(s:string)=>{let h1=0x811c9dc5,h2=0x9e3779b1;for(let i=0;i<s.length;i++){const ch=s.charCodeAt(i);h1=Math.imul(h1^ch,16777619);h2=Math.imul(h2^ch,2246822519);h2^=h2>>>15;}return (h1>>>0).toString(36)+'.'+(h2>>>0).toString(36)+'.'+s.length;};
export const componentStats={built:0,reused:0,components:0};
function* buildByComponents(b:Board,sig:string):Generator<string,Ctx|undefined,void>{
 if(!INCR||ISOLATED||NOMEMO||b.devices.length<200)return; /* small boards: one full build is cheaper than per-component bookkeeping */
 const f=revFps(b);
 for(const d of b.devices){const s=f.dev.get(d.id)!;if(s.includes('"vxlan"')||s.includes('"vpn"')||s.includes('"wireguard"')||wgOf(d).length)return;}
 const par=new Map<string,string>();const find=(x:string):string=>{let r=x;while(par.get(r)!==r)r=par.get(r)!;while(par.get(x)!==r){const n=par.get(x)!;par.set(x,r);x=n;}return r;};
 const uni=(a:string,z:string)=>{const x=find(a),y=find(z);if(x!==y)par.set(x,y);};
 for(const d of b.devices)par.set(d.id,d.id);
 for(const c of b.cables)if(par.has(c.a.device)&&par.has(c.b.device))uni(c.a.device,c.b.device);
 let red:string|undefined;
 /* radio couples devices only within a site (a sited client associates with APs of its own site, wifiAssociations);
    an unsited Wi-Fi client may join any AP, so then every radio device is one component */
 const rfSite=new Map<string,string>();let rfUnsited=false;
 for(const d of b.devices){if(d.stackOn&&par.has(d.stackOn))uni(d.id,d.stackOn);const s=f.dev.get(d.id)!;
  if(s.includes('"svl"')||s.includes('"mlag"')){if(red)uni(red,d.id);else red=d.id;} /* HSRP/VRRP and HA clusters elect within their cabled component (cableComp), so they need no global coupling */
  if(rfPositioned(d)||hasRadio(d)){const k=d.site??'';if(!d.site&&rfPositioned(d)&&!hasRadio(d))rfUnsited=true;const r0=rfSite.get(k);if(r0)uni(r0,d.id);else rfSite.set(k,d.id);}}
 if(rfUnsited){const rs=[...rfSite.values()];for(let i=1;i<rs.length;i++)uni(rs[0],rs[i]);}
 const groups=new Map<string,Device[]>();for(const d of b.devices){const r=find(d.id);const g=groups.get(r);if(g)g.push(d);else groups.set(r,[d]);}
 if(groups.size<4)return;
 const devH='D'+b.devices.map(d=>devHash(f,d.id)).join(',');
 // thermal (rack airflow, DCIM halls) and PSU issues need the whole board: memoised on every device, rack and site
 const tpKey=[f.restH,devH,[...f.rack.values()].join(),[...f.site.values()].join(),f.svc].join('|');let tp0=TP_MEMO.get(tpKey);if(!tp0){tp0=[...thermalIssues(b),...powerIssues(b)];TP_MEMO.clear();TP_MEMO.set(tpKey,tp0);}
 const tp=tp0.map(x=>({...x})),tpIdx=new Map<string,number[]>();tp.forEach((x,i)=>{const l=tpIdx.get(x.device);if(l)l.push(i);else tpIdx.set(x.device,[i]);});
 const gdev=b.sites?.length?'':devH; /* synthesized floor plan: lengths depend on every device */
 const cabBy=new Map<string,Board['cables']>();for(const c of b.cables){const e=par.has(c.a.device)?c.a.device:par.has(c.b.device)?c.b.device:undefined;if(!e)continue;const r=find(e);const l=cabBy.get(r);if(l)l.push(c);else cabBy.set(r,[c]);}
 const rackById=new Map(b.racks.map(r=>[r.id,r] as const)),siteById=new Map((b.sites??[]).map(x=>[x.id,x] as const)),svc=b.serviceCables??[],svcBy=new Map<string,number[]>();svc.forEach((x,i)=>{const o=x as unknown as {a?:{device?:string};b?:{device?:string}};for(const id of new Set([o.a?.device,o.b?.device]))if(id){const l=svcBy.get(id);if(l)l.push(i);else svcBy.set(id,[i]);}});
 const parts:{cx:Ctx;devs:Device[]}[]=[];let built=0;componentStats.components=groups.size;
 for(const [r,devs] of groups){
  const ids=new Set(devs.map(d=>d.id)),cabs=cabBy.get(r)??[],mine=devs.flatMap(d=>tpIdx.get(d.id)??[]).sort((x,y)=>x-y).map(i=>tp[i]);
  const racks=[...new Set(devs.map(d=>d.rack).filter((x):x is string=>!!x))],sites=[...new Set(devs.map(d=>d.site).filter((x):x is string=>!!x))];
  const sv=[...new Set(devs.flatMap(d=>svcBy.get(d.id)??[]))].sort((x,y)=>x-y).map(i=>svc[i]);
  const ha=devs.map(d=>{const g=(d.net?.ha as {group?:string}|undefined)?.group;return g&&haLast.has(g)?g+'='+JSON.stringify(haLast.get(g)):'';}).join(',');
  const latch=devs.filter(d=>svlLatch.has(d.id)).map(d=>d.id+'='+JSON.stringify(svlLatch.get(d.id))).join(',');
  const fh=fhrpHistStr(ids);
  const key=[specVersion(),f.restH,gdev,ha,latch,fh,devs.map(d=>devHash(f,d.id)).join(','),cabs.map(c=>intern(f.cab.get(c.id)??'')+'@'+(f.far.get(c.id)??'')).join(','),racks.map(x=>f.rack.get(x)).join(),sites.map(x=>f.site.get(x)).join(),JSON.stringify(sv),JSON.stringify(mine)].join('\u0001');
  let e=COMP_MEMO.get(key);
  // reuse only while the cached objects still hold this content (an earlier board edited in place must not leak in)
  if(e&&!e.devs.every((d,i)=>d===devs[i]||JSON.stringify(stripDev(d))===f.dev.get(devs[i].id)))e=undefined;
  if(!e){const sub:Board={...b,devices:devs,cables:cabs,racks:racks.map(x=>rackById.get(x)).filter((x):x is Board['racks'][number]=>!!x),sites:sites.map(x=>siteById.get(x)).filter((x):x is NonNullable<Board['sites']>[number]=>!!x),serviceCables:sv};
   let cx:Ctx|undefined=devs.length>=200&&!(globalThis as {__ATLAS_NO_ISLANDS?:boolean}).__ATLAS_NO_ISLANDS?yield* buildIslands(b,f,sub,devs,cabs,tp,tpIdx,svc,svcBy,gdev,mine):undefined;
   if(!cx){const save=[LB,LBF,COMP_TP] as const;LB=b;LBF=f;COMP_TP=mine;NOMEMO++;
   if(devs.length<60){try{cx=withBoardCache(sub,()=>buildCtxInner(sub));}finally{[LB,LBF,COMP_TP]=save;NOMEMO--;}}
   else{ /* a big component (sites joined through a shared internet POP …) builds in its own stages, so an idle slice never
           carries the whole component: the module state it needs is re-established around every step */
    [LB,LBF,COMP_TP]=save;NOMEMO--;const g=buildCtxSteps(sub),sc=boardScope(sub);let r:IteratorResult<string,Ctx>;
    for(;;){const sv=[LB,LBF,COMP_TP] as const;LB=b;LBF=f;COMP_TP=mine;NOMEMO++;try{r=withScope(sc,()=>g.next());}finally{[LB,LBF,COMP_TP]=sv;NOMEMO--;}
     if(r.done){cx=r.value;break;}yield 'component:'+r.value;}}}
   e={cx:cx!,devs:[...devs]};built++;componentStats.built++;if(built%50===0)yield 'components';}
  else {COMP_MEMO.delete(key);e.devs=[...devs];componentStats.reused++;}
  COMP_MEMO.set(key,e);parts.push({cx:e.cx,devs});}
 while(COMP_MEMO.size>Math.max(512,groups.size*3))COMP_MEMO.delete(COMP_MEMO.keys().next().value!);
 yield 'merge';
 return mergeCtx(b,sig,parts);}
/* Islands: a big component whose sites meet only at an internet POP (devices of an 'isp' site, every POP port toward a site
   routed) is built per island for Layer 1/2 — links, interfaces, spanning tree, all local to a site — and each island is cached on
   its own content (its devices, cables, and stub copies of the POP devices it touches). Layer 3 (routing, tracking) then runs once
   on the merged component, exactly as for a one-piece build. Anything that could couple islands below Layer 3 (a switched POP
   port, passive panels at the POP, stacks or SVL/MLAG at the POP, unsited radios) falls back to the one-piece build. */
const ISLAND_MEMO=new Map<string,{cx:Ctx;devs:Device[]}>();
function* buildIslands(b:Board,f:RevFps,sub:Board,devs:Device[],cabs:Board['cables'],tp:PhysIssue[],tpIdx:Map<string,number[]>,svc:NonNullable<Board['serviceCables']>,svcBy:Map<string,number[]>,gdev:string,mineAll:PhysIssue[]):Generator<string,Ctx|undefined,void>{
 const siteKind=new Map((b.sites??[]).map(x=>[x.id,(x as {kind?:string}).kind] as const));
 const hub=new Set(devs.filter(d=>d.site&&siteKind.get(d.site)==='isp').map(d=>d.id));if(!hub.size||hub.size===devs.length)return undefined;
 const inG=new Set(devs.map(d=>d.id)),byId=new Map(devs.map(d=>[d.id,d] as const));
 for(const d of devs){if(hub.has(d.id)&&(d.stackOn||d.kind==='patch'))return undefined;if(d.stackOn&&hub.has(d.stackOn))return undefined;const s=f.dev.get(d.id)!;if(s.includes('"svl"')||s.includes('"mlag"'))return undefined;if(rfPositioned(d)&&!hasRadio(d)&&!d.site)return undefined;}
 for(const c of cabs){if(!inG.has(c.a.device)||!inG.has(c.b.device))continue;const ha=hub.has(c.a.device),hb=hub.has(c.b.device);if(ha===hb)continue;
  if(c.type==='stack-cable')return undefined;const [h,hp,o]=ha?[byId.get(c.a.device)!,c.a.port,byId.get(c.b.device)!]:[byId.get(c.b.device)!,c.b.port,byId.get(c.a.device)!];
  if(o.kind==='patch'||isL2Port(h,hp))return undefined;}
 // islands: cable components without the POP, plus stacks and same-site radio coupling (as for components)
 const par=new Map<string,string>();const find=(x:string):string=>{let r=x;while(par.get(r)!==r)r=par.get(r)!;while(par.get(x)!==r){const n=par.get(x)!;par.set(x,r);x=n;}return r;};
 const uni=(a:string,z:string)=>{const x=find(a),y=find(z);if(x!==y)par.set(x,y);};
 for(const d of devs)if(!hub.has(d.id))par.set(d.id,d.id);
 for(const c of cabs)if(par.has(c.a.device)&&par.has(c.b.device))uni(c.a.device,c.b.device);
 const rfSite=new Map<string,string>();for(const d of devs){if(hub.has(d.id))continue;if(d.stackOn&&par.has(d.stackOn))uni(d.id,d.stackOn);if(rfPositioned(d)||hasRadio(d)){const k=d.site??'';const r0=rfSite.get(k);if(r0)uni(r0,d.id);else rfSite.set(k,d.id);}}
 const groups=new Map<string,Device[]>();for(const d of devs){if(hub.has(d.id))continue;const r=find(d.id);const g=groups.get(r);if(g)g.push(d);else groups.set(r,[d]);}
 if(groups.size<2)return undefined;
 const owned:Device[][]=[...groups.values(),devs.filter(d=>hub.has(d.id))];
 const rackById=new Map(b.racks.map(r=>[r.id,r] as const)),siteById=new Map((b.sites??[]).map(x=>[x.id,x] as const));
 const parts:{cx:Ctx;devs:Device[];own:Set<string>}[]=[];
 for(const own of owned){const ownIds=new Set(own.map(d=>d.id)),isHub=hub.has(own[0].id);
  /* the island's cables: its own, plus every boundary cable to the POP; its stubs: the devices on the far side of those cables */
  const ic=cabs.filter(c=>{const a=ownIds.has(c.a.device),z=ownIds.has(c.b.device);if(a&&z)return true;if(!a&&!z)return false;const o=a?c.b.device:c.a.device;return inG.has(o)&&(isHub?!hub.has(o):hub.has(o));});
  const all=new Set(ownIds);for(const c of ic){all.add(c.a.device);all.add(c.b.device);}
  const idevs=devs.filter(d=>all.has(d.id));
  const racks=[...new Set(idevs.map(d=>d.rack).filter((x):x is string=>!!x))],sites=[...new Set(idevs.map(d=>d.site).filter((x):x is string=>!!x))];
  const sv=[...new Set(idevs.flatMap(d=>svcBy.get(d.id)??[]))].sort((x,y)=>x-y).map(i=>svc[i]);
  const mine=idevs.flatMap(d=>tpIdx.get(d.id)??[]).sort((x,y)=>x-y).map(i=>tp[i]);
  const ha=idevs.map(d=>{const g=(d.net?.ha as {group?:string}|undefined)?.group;return g&&haLast.has(g)?g+'='+JSON.stringify(haLast.get(g)):'';}).join(',');
  const latch=idevs.filter(d=>svlLatch.has(d.id)).map(d=>d.id+'='+JSON.stringify(svlLatch.get(d.id))).join(',');
  const key=['I',specVersion(),f.restH,gdev,ha,latch,fhrpHistStr(new Set(idevs.map(d=>d.id))),idevs.map(d=>(ownIds.has(d.id)?'':'s')+devHash(f,d.id)).join(','),ic.map(c=>intern(f.cab.get(c.id)??'')+'@'+(f.far.get(c.id)??'')).join(','),racks.map(x=>f.rack.get(x)).join(),sites.map(x=>f.site.get(x)).join(),JSON.stringify(sv),JSON.stringify(mine)].join('\u0001');
  let e=ISLAND_MEMO.get(key);
  if(e&&!e.devs.every((d,i)=>d===idevs[i]||JSON.stringify(stripDev(d))===f.dev.get(idevs[i].id)))e=undefined;
  if(!e){const isub:Board={...b,devices:idevs,cables:ic,racks:racks.map(x=>rackById.get(x)).filter((x):x is Board['racks'][number]=>!!x),sites:sites.map(x=>siteById.get(x)).filter((x):x is NonNullable<Board['sites']>[number]=>!!x),serviceCables:sv};
   const g=buildCtxSteps(isub),sc=boardScope(isub);let r:IteratorResult<string,Ctx>;let cx:Ctx;
   for(;;){const sv0=[LB,LBF,COMP_TP] as const;LB=b;LBF=f;COMP_TP=mine;NOMEMO++;ISLAND++;try{r=withScope(sc,()=>g.next());}finally{[LB,LBF,COMP_TP]=sv0;NOMEMO--;ISLAND--;}
    if(r.done){cx=r.value;break;}if(idevs.length>=60)yield 'island:'+r.value;}
   e={cx,devs:[...idevs]};componentStats.built++;}
  else {ISLAND_MEMO.delete(key);e.devs=[...idevs];componentStats.reused++;}
  ISLAND_MEMO.set(key,e);parts.push({cx:e.cx,devs:idevs,own:ownIds});}
 while(ISLAND_MEMO.size>2048)ISLAND_MEMO.delete(ISLAND_MEMO.keys().next().value!);
 yield 'island merge';
 /* the merged component, then its Layer 3 in the same module state a one-piece build of `sub` runs in */
 const sv0=[LB,LBF,COMP_TP] as const;LB=b;LBF=f;COMP_TP=mineAll;NOMEMO++;let cx:Ctx;
 try{cx=withScope(boardScope(sub),()=>{const m=mergeCtx(sub,'island:'+(++COMP_SEQ),parts,true);routingTail(m);return m;});}finally{[LB,LBF,COMP_TP]=sv0;NOMEMO--;}
 return cx;}
function mergeCtx(b:Board,sig:string,ps:{cx:Ctx;devs:Device[];own?:Set<string>}[],islands=false):Ctx{
 useLanes(b);STACK_MASTER=new Map();STACK_NO=stackNumbers(b);
 const by=new Map(b.devices.map(d=>[d.id,d] as [string,Device]));const parts=ps.map(p=>p.cx);
 for(const p of ps)if(p.cx.b.devices.some((d,i)=>d!==p.devs[i])){fixRefs(p.cx,by);p.cx.b={...p.cx.b,devices:p.devs};} /* share this board's device objects */
 const devIdx=new Map(b.devices.map((d,i)=>[d.id,i] as const)),cabIdx=new Map(b.cables.map((c,i)=>[c.id,i] as const));
 // links in full-build order: cable runs (cable order), Wi-Fi associations (client id), stack backplanes (device order), port-channels (first member)
 const cat=(l:Link)=>l.id.startsWith('po:')?3:l.id.startsWith('stack:')?2:l.id.startsWith('wifi:')?1:0;
 const num=(l:Link)=>{const k=cat(l);return k===0?cabIdx.get(l.id)??1e9:k===2?devIdx.get(l.a.dev.id)??1e9:k===3?Math.min(...l.cables.map(x=>cabIdx.get(x)??1e9)):0;};
 const tagged=parts.flatMap((p,pi)=>p.links.map((l,li)=>({l,pi,li,k:cat(l),n:num(l)})));
 tagged.sort((x,y)=>x.k-y.k||(x.k===1?(x.l.id<y.l.id?-1:x.l.id>y.l.id?1:0):x.n-y.n)||x.pi-y.pi||x.li-y.li);
 let links=tagged.map(t=>t.l);
 /* islands share their boundary links (both copies are computed from the same run): keep one, in full-build order */
 if(islands){const seen=new Set<string>();links=links.filter(l=>{if(seen.has(l.id))return false;seen.add(l.id);return true;});}
 const partOf=new Map<string,Ctx>();for(const p of ps)for(const d of p.devs)if(!p.own||p.own.has(d.id))partOf.set(d.id,p.cx);
 /* an island also holds stub copies of its neighbours: per-device results come only from the island that owns the device */
 const ownerIs=(cx:Ctx,dev:string)=>!islands||partOf.get(dev)===cx;
 const byDev=<T,>(get:(p:Ctx)=>Map<string,T>|undefined)=>{const m=new Map<string,T>();for(const d of b.devices){const p=partOf.get(d.id);const v=p?get(p)?.get(d.id):undefined;if(v!==undefined)m.set(d.id,v);}return m;};
 const merge=<K,V>(get:(p:Ctx)=>Map<K,V>|undefined)=>{const m=new Map<K,V>();for(const p of parts)for(const [k,v] of get(p)??[])m.set(k,v);return m;};
 const ifs=byDev(p=>p.ifs),macOwners=new Map<string,L3If[]>();for(const list of ifs.values())for(const i of list)if(i.mac)macOwners.set(i.mac,[...(macOwners.get(i.mac)??[]),i]);
 const vset=new Set<number>();for(const p of parts)for(const v of p.vlans)vset.add(v);const vlans=[...vset].sort((x,y)=>x-y);
 // spanning tree: root of the largest bridged component per VLAN (ties: lowest bridge ID); otherwise the first switch carrying it
 const rootBridge:Record<number,string>={},rootMeta:Record<number,RootMeta>={};
 for(const v of vlans){let best:RootMeta|undefined,lone:{i:number;id:string;m:RootMeta}|undefined;
  for(const p of parts){const m=(p.stpRes as {rootMeta?:Record<number,RootMeta>}).rootMeta?.[v];if(!m)continue;
   if(m.size!==undefined){if(!best||m.size>best.size!||(m.size===best.size&&(m.p!<best.p!||(m.p===best.p&&m.mac!<best.mac!))))best=m;}
   else if(m.lone){const i=devIdx.get(m.lone)??1e9;if(!lone||i<lone.i)lone={i,id:m.id,m};}}
  if(best){rootBridge[v]=best.id;rootMeta[v]=best;}else if(lone){rootBridge[v]=lone.id;rootMeta[v]=lone.m;}}
 const rows=vlans.flatMap(v=>parts.flatMap(p=>p.stpRes.ports.filter(r=>r.vlan===v&&ownerIs(p,r.device))));
 const errDisabled=new Set<string>();for(const p of parts)for(const k of p.errDisabled)errDisabled.add(k);

 const poe=parts.flatMap(p=>p.poe.filter(g=>ownerIs(p,g.switch))).map((g,i)=>({g,i})).sort((x,y)=>(devIdx.get(x.g.switch)??0)-(devIdx.get(y.g.switch)??0)||x.i-y.i).map(x=>x.g);
 const devOfKey=(k:string)=>k.slice(0,k.indexOf('|'));
 const ownMerge=<V,>(get:(p:Ctx)=>Map<string,V>|undefined)=>{const m=new Map<string,V>();for(const p of parts)for(const [k,v] of get(p)??[])if(ownerIs(p,devOfKey(k)))m.set(k,v);return m;};
 let peer:Ctx['peer'],stackPorts:Ctx['stackPorts'];
 if(islands){({peer,stackPorts}=peerMaps(links));}else{peer=merge(p=>p.peer);stackPorts=merge(p=>p.stackPorts);}
 const c:Ctx={deadRuns:merge(p=>p.deadRuns),mlag:byDev(p=>p.mlag),b,links,peer,stackPorts,ifs,macOwners,stp:islands?ownMerge(p=>p.stp):merge(p=>p.stp),
  stpRes:Object.defineProperty({rootBridge,ports:rows},'rootMeta',{value:rootMeta,enumerable:false}) as StpResult,vlans,adj:byDev(p=>p.adj),rid:byDev(p=>p.rid),rib:byDev(p=>p.rib),bgpUp:byDev(p=>p.bgpUp),topo:'',sig,errDisabled,channels:parts.flatMap(p=>p.channels.filter(ch=>ownerIs(p,ch.dev))),
  memberUp:islands?ownMerge(p=>p.memberUp):merge(p=>p.memberUp),bgpInfo:byDev(p=>p.bgpInfo),pvidMismatch:parts.flatMap(p=>p.pvidMismatch.filter(m=>ownerIs(p,m.dev))),poe,phys:parts.flatMap(p=>p.phys.filter(x=>ownerIs(p,x.device))),ribOverflow:byDev(p=>p.ribOverflow),stpOverflow:islands?new Map([...parts.flatMap(p=>[...(p.stpOverflow??new Map())].filter(([k])=>ownerIs(p,k)))]):merge(p=>p.stpOverflow),
  cpu:byDev(p=>p.cpu),vteps:new Map(),tracks:merge(p=>p.tracks),pppoe:merge(p=>p.pppoe)};
 c.partOf=islands?undefined:partOf; /* an island is not a closed broadcast domain view of the routed whole: floods run on this context */
 c.l3sig=parts.every(p=>p.l3sig!==undefined)?parts.map(p=>bigHash(p.l3sig!)).join(','):undefined;
 if(!NOMEMO)c.topo=links.map(l=>l.id+(l.up?'1':'0')).join()+'|'+JSON.stringify(b.devices.filter(d=>d.kind==='switch').map(d=>[d.id,d.vlan,d.portProfiles,d.net?.ifaces,d.net?.stp]))+'|'+rows.filter(p=>p.state!=='forwarding').map(p=>p.device+p.port+p.vlan).join();
 fiberReports.clear();for(const l of links)if(l.fiber)fiberReports.set(l.id,l.fiber);
 deadRuns=c.deadRuns!;poeCache.set(b,poe);physCache.set(b,c.phys);
 return c;}
/** VPN labels per VRF instead of per prefix (`mpls label mode per-vrf`, A045) */
const perVrf=(d:Device)=>!!(d.net as {mplsLabelPerVrf?:boolean}|undefined)?.mplsLabelPerVrf;
type RootMeta={size?:number;p?:number;mac?:string;id:string;lone?:string};
/* HA election without preempt depends on who was active before (HA clusters, SVL latch, HSRP/VRRP incumbency) */
const sigOf=(b:Board)=>specVersion()+'|'+topoKey(b)+(haLast.size?'|ha:'+JSON.stringify([...haLast]):'')+(svlLatch.size?'|svl:'+[...svlLatch.keys()].join(','):'')+(FHRP_HIST.size?'|fhrp:'+fhrpHistStr():'');
/** The live runtime records which router is active per HSRP/VRRP group (incumbency for the next build). The context it was built
    from is also correct under the recorded history (electing with the winners as incumbents re-elects them), so it is memoised
    under the new signature too — recording never forces a rebuild. */
export function recordFhrp(c:Ctx):void{const next=new Map<string,string>();for(const list of c.ifs.values())for(const i of list){const f=(i as {fhrp?:{key:string}}).fhrp;if(i.vip&&f)next.set(f.key,i.dev.id);}
 if(next.size===FHRP_HIST.size&&[...next].every(([k,v])=>FHRP_HIST.get(k)===v))return;
 FHRP_HIST.clear();for(const [k,v] of next)FHRP_HIST.set(k,v);if(!INCR||ISOLATED)return;const sg=sigOf(c.b);if(!memo.has(sg)){if(memo.size>24)memo.delete(memo.keys().next().value!);memo.set(sg,c);}}
/** port → link / far end, and each device's stack ports, from the link list (shared by the full build and island merges) */
function peerMaps(links:Link[]):{peer:Ctx['peer'];stackPorts:Ctx['stackPorts']}{const peer:Ctx['peer']=new Map(),stackPorts:Ctx['stackPorts']=new Map();
 for(const l of links){if(l.members)for(const m of l.members){const ad=m.aDev??l.a.dev,bd=m.bDev??l.b.dev;peer.set(pk(ad.id,m.a),{link:l,peer:{dev:bd,port:m.b}});peer.set(pk(bd.id,m.b),{link:l,peer:{dev:ad,port:m.a}});}
  peer.set(pk(l.a.dev.id,l.a.port),{link:l,peer:l.b});if(!l.wifi)peer.set(pk(l.b.dev.id,l.b.port),{link:l,peer:l.a});if(l.stack){for(const e of [l.a,l.b])stackPorts.set(e.dev.id,[...(stackPorts.get(e.dev.id)??[]),e.port]);}}
 return {peer,stackPorts};}
/** Layer 3 on top of a built Layer 1/2 context: PPPoE, routing, VXLAN, then object tracking's second pass. */
function routingTail(c:Ctx):void{const b=c.b,links=c.links;
 applyPppoe(c);buildRouting(c);c.vteps=buildVteps(c);
 // object tracking (interface / IP SLA / route): HSRP/VRRP `track … decrement` and `ip route … track` act on it — a second pass
 // re-runs the gateway election and routing with the tracked objects that are down
 {const tr=trackStates(c);c.tracks=tr;const down=new Set<string>();for(const [id,m] of tr)for(const [k,v] of m)if(!v.up)down.add(id+'|'+k);
  if(down.size&&b.devices.some(d=>(d.net?.routes??[]).some(r=>r.track!==undefined)||standbyTracked(d))){TRACK_DOWN=down;try{
   const ifs2=buildIfs(b,c.peer);c.ifs=ifs2;c.macOwners=new Map();for(const list of ifs2.values())for(const i of list)if(i.mac)c.macOwners.set(i.mac,[...(c.macOwners.get(i.mac)??[]),i]);
   for(const l of links)if(l.wifi&&l.b.dev.kind!=='ap'){const t=gwIfFor(c,l.b.dev,l.wifi.vlan);if(t)t.up=true;}
   c.adj=new Map();c.rid=new Map();c.rib=new Map();c.bgpUp=new Map();c.bgpInfo=new Map();c.ribOverflow=new Map();applyPppoe(c);buildRouting(c);c.vteps=buildVteps(c);}finally{TRACK_DOWN=new Set();}}}}
function* buildCtxSteps(b:Board):Generator<string,Ctx,void>{
 useLanes(b);STACK_MASTER=new Map();STACK_NO=stackNumbers(b);
/* a component sub-build (NOMEMO) never consults the memo and its sig / topo strings are never read (mergeCtx makes the board's own): skip the whole-board JSON */
 const sig=NOMEMO?`component#${++COMP_SEQ}`:sigOf(b); /* HA election without preempt depends on who was active before */yield 'signature';let hit=ISOLATED||NOMEMO||!INCR?undefined:memo.get(sig);if(hit&&hit.b===b)return hit;
 // same content on a different board object: reuse only if the cached board's own objects still have that content (an earlier board edited in place must not leak into this one)
 /* fast path: the cached board holds the very same device/cable objects, whose content is what `sig` was just computed from */
 const same=(x:readonly unknown[],y:readonly unknown[])=>x===y||(x.length===y.length&&x.every((v,i)=>v===y[i]));
 if(hit&&!(same(hit.b.devices,b.devices)&&same(hit.b.cables,b.cables)&&same(hit.b.serviceCables??[],b.serviceCables??[]))){const hk=topoKeyRaw(hit.b);if(!sig.endsWith(hk)&&!sig.includes(hk+'|'))hit=undefined;}if(hit){rebind(hit,b);return hit;}
 {const m=yield* buildByComponents(b,sig);if(m){if(memo.size>24)memo.delete(memo.keys().next().value!);memo.set(sig,m);return m;}}
 const links=yield* buildLinksSteps(b);const peer=new Map<string,{link:Link;peer:Ep}>(),stackPorts=new Map<string,string[]>(),errDisabled=new Set<string>();
 yield 'links';const {channels,memberUp,mlag}=bundleChannels(links);
 // BPDU guard: a guarded port that hears BPDUs from a switch port goes err-disabled.
 for(const l of links){if(l.stack||!l.up)continue;for(const [x,y] of [[l.a,l.b],[l.b,l.a]] as const){
  if(!bpduGuardOn(x.dev,x.port)||!(y.dev.kind==='switch'&&isL2Port(y.dev,y.port)&&deviceOnline(y.dev)))continue;
  const pr=portProfile(y.dev,y.port),vl=pr.mode==='access'?[pr.vlan]:pr.allowed;if(vl.every(v=>stpOff(y.dev,v)))continue;
  l.up=false;l.reason=`%SPANTREE-2-BLOCK_BPDUGUARD: Received BPDU on port ${ifName(x.dev,x.port)} with BPDU Guard enabled. Disabling port (err-disabled).`;errDisabled.add(pk(x.dev.id,x.port));}}
 {const pm=peerMaps(links);for(const [k,v] of pm.peer)peer.set(k,v);for(const [k,v] of pm.stackPorts)stackPorts.set(k,v);}
 const ifs=buildIfs(b,peer),macOwners=new Map<string,L3If[]>();
for(const list of ifs.values())for(const i of list)if(i.mac)macOwners.set(i.mac,[...(macOwners.get(i.mac)??[]),i]);
 yield 'interfaces';const s=buildStp(b,links);
 /* a port-channel is ONE spanning-tree port: every member takes the bundle's state (the STP graph carries one link per bundle),
    otherwise a blocked bundle would still flood out its other members and loop */
 for(const ch of channels){const ms=ch.members.map(m=>m.port);for(const v of s.vlans){const st=ms.map(p=>s.stp.get(`${ch.dev}|${p}|${v}`)).find(Boolean);if(!st)continue;for(const p of ms){const k=`${ch.dev}|${p}|${v}`;if(!s.stp.has(k))s.stp.set(k,st);}}}
 // a gateway's LAN is a bridge that includes its radios: the LAN interface is up while Wi-Fi clients are associated
 for(const l of links)if(l.wifi&&l.b.dev.kind!=='ap'){const t=gwIfFor({ifs} as Ctx,l.b.dev,l.wifi.vlan);if(t)t.up=true;}
 const c:Ctx={deadRuns,mlag,b,links,peer,stackPorts,ifs,macOwners,stp:s.stp,stpRes:s.res,vlans:s.vlans,adj:new Map(),rid:new Map(),rib:new Map(),bgpUp:new Map(),topo:'',sig,errDisabled,channels,memberUp,bgpInfo:new Map(),pvidMismatch:[],poe:poeCache.get(b)??[],phys:physCache.get(b)??[],ribOverflow:new Map(),stpOverflow:stpOverflowOut};
 for(const l of links){if(l.stack||!l.up)continue;const [x,y]=[l.a,l.b];if(x.dev.kind!=='switch'||y.dev.kind!=='switch'||!isL2Port(x.dev,x.port)||!isL2Port(y.dev,y.port))continue;const px=portProfile(x.dev,x.port),py=portProfile(y.dev,y.port);if(px.mode==='trunk'&&py.mode==='trunk'&&nativeOf(x.dev,x.port)!==nativeOf(y.dev,y.port))c.pvidMismatch.push({dev:x.dev.id,port:x.port,native:nativeOf(x.dev,x.port),peer:y.dev.id,peerPort:y.port,peerNative:nativeOf(y.dev,y.port)});}
 // PVST+ detects the mismatch from the SSTP BPDU's PVID TLV and blocks the port in both VLANs (%SPANTREE-2-RECV_PVID_ERR) instead of leaking frames
 for(const m of c.pvidMismatch){for(const [dv,pt] of [[m.dev,m.port],[m.peer,m.peerPort]] as const){const d=at(b,dv);if(!d||stpIsMst(d))continue;
   for(const v of [m.native,m.peerNative]){if(stpOff(d,v))continue;{const row=c.stpRes.ports.find(r=>r.device===dv&&r.port===pt&&r.vlan===v);if(row){row.state='blocking';row.role='alternate';}}c.stp.set(`${dv}|${pt}|${v}`,{role:'alternate',state:'blocking',cost:0,reason:`PVID inconsistent: native VLAN ${m.native} on one end, ${m.peerNative} on the other (%SPANTREE-2-BLOCK_PVID_LOCAL) — port blocked in VLAN ${v}`});}}}
 if(!NOMEMO)c.topo=links.map(l=>l.id+(l.up?'1':'0')).join()+'|'+JSON.stringify(b.devices.filter(d=>d.kind==='switch').map(d=>[d.id,d.vlan,d.portProfiles,d.net?.ifaces,d.net?.stp]))+'|'+s.res.ports.filter(p=>p.state!=='forwarding').map(p=>p.device+p.port+p.vlan).join();
 yield 'spanning tree';
 if(ISLAND)return c; /* an island of a larger routed component: Layer 3 runs once on the merged whole (routingTail) */
 routingTail(c);
 if(memo.size>24)memo.delete(memo.keys().next().value!); /* room for the per-site views the build planner inspects */
 if(!ISOLATED&&!NOMEMO)memo.set(sig,c);return c;
}
