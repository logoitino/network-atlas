/* Network Atlas simulation engine: deterministic packet-level L2/L3 behaviour behind NetRuntime. */
import {poolsOf,hostFwOf,fwDecide,fwName,ruleText} from './hostsvc.ts';
import type {DhcpPool} from './types.ts';
import type {Board,Device} from '../board.ts';
import {classifyQos,dscpOf} from './qos.ts';
import {portDetail} from './portDetail.ts';
import {makeEvent,vendorOfDevice,type NetEvent} from './events.ts';
import {HOOKS} from './hooks.ts';
import {fhrpProtoOf,fhrpVipMismatches,recordFhrp,resetFhrpHistory,historyKey,isImmutable} from './topology.ts';
const fmtBridge=(id:string)=>{const m=macFor(id,'bridge').replace(/:/g,'');return `${m.slice(0,4)}.${m.slice(4,8)}.${m.slice(8,12)}`;};
import {steer,sdwanHealth,sdwanSteer,pbrCounters} from './sdwan.ts';
import {secretOk,flavorOf as cliFlavor} from '../cli/common.ts';
import {MGMT_PORT,mgmtVrfServices,slaReach,computeBfdNeighbors} from './topology.ts';
import type {LoadBalancer} from './types.ts';
import {vtpOf,serialDown,serialState} from './topology.ts';
import {isSerialCable,serialDce} from '../cabling.ts';
import {ping6,traceroute6,v6Of,isV6,v6norm,type Nd6Cache} from './ipv6.ts';
import {at,ports as catalogPorts} from '../board.ts';
import {portProfile} from '../switching.ts';
import {uptimeOf} from '../cli/common.ts';
import {deviceOnline} from '../hardware.ts';
import {hash,macFor} from '../portTelemetry.ts';
import type {PingReply,TraceHop,ArpEntry,IpBriefRow,MacEntry,NetRuntime,PduKind,RouteEntry,SimEvent,SimResult,StpResult} from './types.ts';
import {isIp,ip2n,n2ip,netOf,sameNet,broadcastOf,maskLen} from './ip.ts';
import {headers,type Pdu} from './pdu.ts';
import {protocolHellos,stpRootWalk,type HelloProto,type NeighborView} from './hellos.ts';
import type {EtherChannelRow,OspfIfRow,OspfLsa,BgpNeighborRow} from './features.ts';
export {etherChannels,ospfInterfaces,ospfDatabase,bgpNeighbors,evalAcl,aclCheck} from './features.ts';
export {osiView,type OsiLayer} from './osi.ts';
import {limitsOf} from './limits.ts';
import {ipsecOf,wgOf,ipsecMatch,wgMatch,localIpOf,espOverhead,policyMatches,inPrefixList} from './vpn.ts';
import type {IpsecTunnel,WgIface,HaCfg} from './types.ts';
import {faultOn,faultsOf,liveFaults,catalogEntry,injectFault,clearFault,detectFor,symptomOf,symptomLogs,setFaultHidden,FAULT_CATALOG,type Cause,type FaultTarget} from './faults.ts';
import {aiJob,type AiJobOpts,type AiJobResult} from './ai.ts';
import {performanceReport,type PerfReport} from './perf.ts';
import {simulateTraffic,type Flow,type TrafficResult} from './traffic.ts';
import {thermals,type Thermal} from './phys.ts';
import {aclCheck,ifExtra,evalAcl,etherChannels as ecView,ospfInterfaces as ospfIfView,ospfDatabase as ospfDbView,bgpNeighbors as bgpView,bgpUpSince} from './features.ts';
import {portsWithLanes,ownerNear} from './topology.ts';
import {svlState} from './topology.ts';
import {failTimeline,type ConvItem,type FailTimeline} from './convergence.ts';
import {vrfRib,wifiAssociations,isDfs,haRoles,haFailoverCount,BCAST,buildCtx,deliver,egressTag,flavorOf,hostAddressOf,ifName,isHostDev,isL2Port,isRouterDev,lookupRoute,Rec,shortIf,type Ctx,type L3If,type MacStore} from './topology.ts';
export {buildCtx,hostAddressOf,ifName,isHostDev,isRouterDev,stackOf,stackMemberNumber,type StackInfo} from './topology.ts';

type Pkt={/** MPLS label stack, top first */labels?:number[];/** VRF the next IP lookup uses (set when the egress PE pops the VPN label) */vrfCtx?:string;src:string;dst:string;ttl:number;proto:'icmp'|'udp'|'tcp';type:number;code:number;size:number;seq:number;kind:PduKind;df?:boolean;label?:string;ident?:number;sport?:number;dport?:number;orig?:{src:string;dst:string;proto:'icmp'|'udp'|'tcp';ident?:number;sport?:number;dport?:number};tcp?:{seq:number;ack:number;flags:string;window:number;mss?:number};l7?:{layer:string;fields:[string,string][]}};
/** IP MTU of an interface: `ip mtu` / `mtu` on the port, SVI or subinterface, else the platform default (hosts: NIC MTU) */
const ifMtu=(i:L3If):number=>{const d=i.dev,lim=limitsOf(d);const v=/^Vlan(\d+)$/i.exec(i.name)?.[1];
 const cf=(i.kind==='svi'&&v?d.net?.svis?.[v]:i.kind==='sub'?d.net?.ifaces?.[i.port??'']?.sub?.[String(i.vlan)]:i.port?d.net?.ifaces?.[i.port]:undefined) as {mtu?:number}|undefined;
 const parent=i.kind==='sub'&&i.port?(d.net?.ifaces?.[i.port] as {mtu?:number}|undefined)?.mtu:undefined;const host=isHostDev(d)?(d.net as {mtu?:number}|undefined)?.mtu:undefined;
 return Math.min(cf?.mtu??parent??host??lim.mtu??1500,lim.jumboMtu??9216);};
type Out={localDf?:number;status:'delivered'|'dropped';pkt:Pkt;dev?:Device;inIf?:L3If;reason?:string;hostArp?:boolean;err?:{pkt:Pkt;from:Device};hops:number};
type Style='win'|'linux'|'ios';
const hex16=(n:number)=>'0x'+(n&0xffff).toString(16).padStart(4,'0');
/* The internet: a node named ISP/Internet (or owning 8.8.8.8 / 1.1.1.1) is a public DNS resolver and answers
   ICMP/HTTP(S) for every public name, at a deterministic address in a virtual 151.101.0.0/16 "web" block. */
const PUB_NET='151.101.0.0',PUB_MASK='255.255.0.0',INTERNAL_TLD=/\.(lan|local|corp|home|internal|arpa|localdomain|intranet)$/i;
/** syslog-diff snapshots per topology context (shared by runtimes; see snapOf) */
type LogSnapT=Map<string,{links:Map<string,boolean>;adj:Set<string>;cfg:string;chans:Map<number,boolean>;cond:Set<string>;vips:Map<string,string>;stp:Map<number,string>;bgp:Map<string,string>;
  /** v45 */bgpWhy:Map<string,string>;vrfBgp:Map<string,string>;ldp:Map<string,string>;auth:Map<string,{status:string;method:string;vlan?:number;mac:string;cfgVlan?:number}>;radDead:Set<string>;pimNbr:Set<string>;pimDr:Map<string,string>}>;
const SNAP_MEMO=new WeakMap<Ctx,LogSnapT>();
export const isInternetNode=(c:Ctx,d:Device)=>(d.kind==='router'||d.kind==='firewall'||d.kind==='server')&&(/\b(internet|isp)\b/i.test(d.name)||(c.ifs.get(d.id)??[]).some(i=>i.ip==='8.8.8.8'||i.ip==='1.1.1.1'));
export const publicIpFor=(name:string)=>{const h=hash(name.toLowerCase().replace(/\.$/,''));return `151.101.${1+h%254}.${1+(h>>>8)%254}`;};
const isPublicName=(n:string)=>/^[a-z0-9-]+(\.[a-z0-9-]+)+\.?$/i.test(n)&&!INTERNAL_TLD.test(n.replace(/\.$/,''));
const round3=(n:number)=>Math.round(n*1000)/1000;
const HOST_ARP_AGE=300_000,IOS_ARP_AGE=14_400_000;
/* a FortiGate held in state (planner-built, no FortiOS tree) shows `allowaccess ping` only on its outside port (firewall.ts decompileFos), so it offers
   no admin login at that port's address, from outside or inside, and drops the SYN unanswered (B2 checker round 2). A FortiGate with a tree enforces
   each interface's allowaccess through its zone ACLs already */
const fosNoAdmin=(d:Device,addr:string)=>{const n=d.net;if(!n||cliFlavor(d)!=='fortios'||(n as {fos?:unknown}).fos)return false;const outs=Object.entries(n.ifaces??{}).filter(([,c])=>c.nat==='outside').map(([p])=>p);if(!outs.length&&n.nat?.overload?.iface)outs.push(n.nat.overload.iface);
 return outs.some(p=>n.ifaces?.[p]?.ip===addr);}; /* every outside port (sdwan-branch/fortinet branch firewalls have two circuits; checker round 3) */
const isWinPc=(d:Device)=>d.kind==='workstation'&&!/^(g\d-|camera)/i.test(String(d.modelKey??''));
const initTtl=(d:Device)=>isWinPc(d)?128:isHostDev(d)||['junos','sonic'].includes(flavorOf(d))?64:255;
const styleOf=(d:Device):Style=>isWinPc(d)?'win':isHostDev(d)?'linux':'ios';
const pduOf=(p:Pkt):Pdu=>({ip:{src:p.src||'0.0.0.0',dst:p.dst,ttl:p.ttl,proto:p.proto==='udp'?17:p.proto==='tcp'?6:1,len:20+8+p.size},...(p.l7?{l7:p.l7}:{}),...(p.proto==='tcp'?{tcp:{sport:p.sport??0,dport:p.dport??0,...(p.tcp??{seq:0,ack:0,flags:'ACK',window:65535})}}:p.proto==='udp'?{udp:{sport:p.sport??67,dport:p.dport??67}}:{icmp:{type:p.type,code:p.code,id:p.ident??hash(p.src+p.dst)%65536,seq:p.seq}})});
const ipLines=(p:Pkt)=>p.proto==='tcp'?[...(p.label?[`Layer 7: ${p.label}`]:[]),`Layer 4: TCP Src Port ${p.sport} Dst Port ${p.dport}, ${p.tcp?.flags??''} seq ${p.tcp?.seq??0} ack ${p.tcp?.ack??0}`,`Layer 3: IP header Src ${p.src} Dest ${p.dst} TTL ${p.ttl}`]:p.proto==='udp'&&p.sport!==undefined?[`Layer 7: ${p.label??'UDP data'}`,`Layer 4: UDP Src Port ${p.sport} Dst Port ${p.dport}`,`Layer 3: IP header Src ${p.src} Dest ${p.dst} TTL ${p.ttl}`]:p.proto==='udp'?[`Layer 7: ${p.label??'UDP data'}`,`Layer 4: UDP`,`Layer 3: IP header Src ${p.src} Dest ${p.dst} TTL ${p.ttl}`]:[`Layer 3: IP header Src ${p.src} Dest ${p.dst} TTL ${p.ttl}, ICMP type ${p.type}${p.code?` code ${p.code}`:''}`];
const icmpName=(p:Pkt)=>p.proto==='tcp'?`TCP ${p.tcp?.flags??''}${p.label?` ${p.label}`:''}`:p.proto==='udp'?(p.label??'UDP'):p.type===8?'ICMP echo request':p.type===0?'ICMP echo reply':p.type===11?'ICMP time exceeded':p.type===3?(p.code===0?'ICMP destination net unreachable':p.code===1?'ICMP destination host unreachable':p.code===3?'ICMP port unreachable':p.code===4?'ICMP fragmentation needed (DF set)':p.code===13?'ICMP destination unreachable — administratively prohibited (type 3 code 13)':`ICMP destination unreachable (code ${p.code})`):`ICMP type ${p.type}`;

export type AppRequest={app:'dns'|'http'|'https'|'ssh'|'telnet'|'ntp'|'snmp'|'syslog'|'tftp'|'ftp';target:string;name?:string;user?:string;password?:string;/** Complex PDU: client TTL, payload bytes per data segment, don't-fragment */ttl?:number;size?:number;df?:boolean};
export type AppResult={ok:boolean;summary:string;details?:Record<string,string>;session?:{device:string;user:string}};
export type FwSession={dev:string;proto:string;src:string;dst:string;sport?:number;dport?:number;ingress:string;t:number;fp:string;acl:string};
export type VpnSa={name:string;peer:string;state:'up'|'down'|'connecting';reason?:string;ikeSpi?:string;inSpi?:string;outSpi?:string;natT?:boolean;overhead?:number;mtu?:number;pktsEnc:number;pktsDec:number;bytesEnc:number;bytesDec:number;upSince?:number};
export type WgPeerState={iface:string;publicKey:string;endpoint?:string;latestHandshakeS?:number;reason?:string;rx:number;tx:number};
import {computeMcast,runMcast,isMcast,pimOn,type McastState} from './mcast.ts';
import {computeNac,applyNac,authOf,hasAuthPorts,type AuthSession} from './nac.ts';
import {mgmtGate,mgmtRefusal,mgmtIps,vlanTeach,PROTECT_MGMT_ACL} from './mgmtAccess.ts';
export type NetRuntimeX=NetRuntime&{syslog(device:string):string[];
 /** IPsec security associations of a device (show crypto ipsec sa / diagnose vpn tunnel list / show vpn ipsec-sa) */vpnSas(board:Board,device:string):VpnSa[];
 /** WireGuard peers (wg show) */wgPeers(board:Board,device:string):WgPeerState[];
 /** StackWise Virtual state (show stackwise-virtual) */svl(board:Board,device:string):{formed:boolean;role:'active'|'standby'|'standalone';peer?:string;dualActive?:boolean;recovery?:boolean;reason:string};
 /** control-plane CPU (show processes cpu): broadcast storms punted to the CPU */cpu(board:Board,device:string):{pct:number;pps:number;reason:string};
 /** device failure at t=0 (optionally back after recoverAfterS): failover timeline from hello/hold, dead intervals, heartbeats, reload-delay */fail(board:Board,device:string,opts?:{recoverAfterS?:number}):{board:Board;items:ConvItem[];timeline:FailTimeline;outageMs:number;lostPings:number;events:SimEvent[]};
 /** move a Wi-Fi client and re-evaluate its association (RSSI, sticky threshold, 802.11r/k/v) */roam(board:Board,client:string,to:{x:number;y:number}):{board:Board;from?:string;to?:string;rssiBefore?:number;rssiAfter?:number;band?:string;rateMbps?:number;roamed:boolean;method:string;timeMs:number;note:string};
 /** radar detected on an AP's DFS channel: channel change (CSA) or a 60 s CAC on another DFS channel */radar(board:Board,ap:string,opts?:{toDfs?:boolean}):{board:Board;detected:boolean;from?:number;to?:number;cacS?:number;moved:string[];reason:string};
 /** HA cluster state (get system ha status / show high-availability state) */haStatus(board:Board,device:string):{role:'primary'|'secondary'|'standalone';peer?:string;state:'in-sync'|'out-of-sync'|'down';reason?:string;sessionSync?:boolean;failovers?:number};
 /** inject a failure cause (see FAULT_CATALOG) — returns the changed board; hidden → mystery mode */inject(board:Board,f:{cause:Cause;target:FaultTarget;hidden?:boolean}):Board;
 /** clear one fault (id or cause+target) or all */clear(board:Board,which?:string|{cause:Cause;target?:FaultTarget}):Board;
 faults(board:Board):{id:string;cause:Cause;target:FaultTarget;hidden:boolean;title:string;symptom:string;detect:{vendor:string;commands:string[]}}[];
 /** hide (mystery) or reveal a fault */reveal(board:Board,id:string,hidden?:boolean):Board;
 /** interface error counters per minute (CRC, late collisions, flaps, output drops, PFC pauses) */counters(board:Board,device:string,port?:string):{inputErrors:number;crc:number;lateCollisions:number;linkFlaps:number;outputDrops:number;pfcPauseRx:number;unidirectional:boolean};
 /** per-flow throughput/latency/jitter/loss with the limiting factor and suggestions */performance(board:Board,flows?:Flow[]):PerfReport;
 /** traffic simulation that also writes IDS/IPS events into the inspecting devices' logs */traffic(board:Board,flows:Flow[]):TrafficResult;
 /** RoCEv2 collective job over the AI fabric (board optional after the runtime has seen one). */aiJob(board:Board|AiJobOpts,opts?:AiJobOpts):AiJobResult;
 /** inlet / fan / ASIC temperature and thermal state of a device. */thermal(board:Board,device:string):Thermal|undefined;clearErrDisable(device:string,port:string):void;fwSessions(device:string):FwSession[];request(board:Board,from:string,req:AppRequest):SimResult&{app:AppResult};ospfHellos(board:Board):SimResult;
 /** PT parity batch 2b: one round of control-plane hellos (STP, CDP, LLDP, HSRP, VRRP, RIP, EIGRP, OSPF) as simulated frames */protocolHellos(board:Board,opts?:{protocols?:HelloProto[]}):SimResult;
 /** root path cost, message age and root of a bridge in one VLAN, walked root port by root port (BPDU, show spanning-tree) */stpRootPath(board:Board,device:string,vlan:number):{cost:number;age:number;root:string};clock():number;logs(board:Board,device:string):string[];
 etherChannels(board:Board,device:string):EtherChannelRow[];ospfInterfaces(board:Board,device:string):OspfIfRow[];ospfDatabase(board:Board,device:string):OspfLsa[];bgpNeighbors(board:Board,device:string):BgpNeighborRow[];
 aclHits(board:Board,device:string):{acl:string;seq:number|'implicit';hits:number}[];natTranslations(board:Board,device:string):{proto:string;insideGlobal:string;insideLocal:string;outsideLocal:string;outsideGlobal:string}[];
 portSecurity(board:Board,device:string):{port:string;max:number;current:number;violations:number;action:'shutdown'|'restrict'|'protect';errDisabled:boolean}[]};
export function createNetRuntime():NetRuntimeX{
 resetFhrpHistory(); /* HSRP/VRRP incumbency belongs to one live network (A083) */
 let clock=0,topo='';const lastUnreach=new Map<string,number>();
 const fwSess=new Map<string,FwSession>();
 const conns=new Map<string,Map<string,number>>(),macFullLogged=new Set<string>(),connFullLogged=new Map<string,number>();
 const aclHits=new Map<string,number>(),natTable=new Map<string,{kind?:'pat'|'pool'|'fwd'|'hairpin';client?:string;clientPort?:number;proto:string;insideLocal:string;insideGlobal:string;outsideLocal:string;outsideGlobal:string;localPort:number;globalPort:number}[]>();
 const secCfg=new Map<string,string>(),secLast=new Map<string,string>();const secMacs=new Map<string,Set<string>>(),secDown=new Set<string>(),secViol=new Map<string,number>(),bpduDown=new Set<string>();
 const clearErr=(dev:string,port:string)=>{const k=dev+'|'+port;secDown.delete(k);secMacs.delete(k);bpduDown.delete(k);};
 const logRing=new Map<string,string[]>(),routeSeen=new Map<string,number>(),bgpSeen=new Map<string,{up:boolean;t:number}>();
 const onlineSeen=new Map<string,boolean>();let lastSnap:LogSnapT|undefined;let lastSig='';
 const stamp=()=>{const t=clock,ms=t%1000,s=Math.floor(t/1000),h=Math.floor(s/3600)%24,m=Math.floor(s/60)%60,sec=s%60;return `*Mar  1 ${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}.${String(ms).padStart(3,'0')}`;};
 const evRing:{dev:string;t:number;msg:string;seq:number;wall?:number;stamp?:string}[]=[];let evSeq=0,evOff=0; /* event time = runtime clock + the time state changes take to settle (never feeds back into the engine) */ /* typed event stream (events.ts renders it per vendor) */
 const log=(dev:string,msg:string)=>{let r=logRing.get(dev);if(!r)logRing.set(dev,r=[]);
  /* one clock: the device's own (as the console prints it), when the CLI layer is loaded; else the runtime uptime clock */
  const dv=HOOKS.clock&&lastBoard?at(lastBoard,dev):undefined;evOff+=3;let wall:number|undefined,st:string;
  if(dv&&HOOKS.clock){const w=HOOKS.clock.now(dv);wall=w.getTime();st=HOOKS.clock.stamp(dv,w);}else st=`${stamp()}: `;
  r.push(`${st}${msg}`);if(r.length>200)r.splice(0,r.length-200);evRing.push({dev,t:clock+evOff,msg,seq:++evSeq,...(wall!==undefined?{wall,stamp:st}:{})});if(evRing.length>2000)evRing.splice(0,evRing.length-2000);};
 const macs=new Map<string,Map<string,{port:string;t:number}>>();
 const arps=new Map<string,Map<string,{mac:string;iface:string;t:number}>>();
 let lastBoard:Board|undefined;
 /** 802.1X / MAB: resolve every authenticating port with real RADIUS exchanges on a pre-auth network (all such ports
     closed), then forward on the network those outcomes produce (nac.ts). Cached per board revision. */
 const NAC=new WeakMap<Board,{eff:Board;sessions:Map<string,AuthSession[]>}>();
 const nacResolve=(b0:Board)=>{let n=NAC.get(b0);if(n)return n;
  const pending=new Map<string,AuthSession[]>();for(const d of b0.devices){const ps=Object.keys(d.net?.ifaces??{}).filter(p=>{const a=authOf(d,p);return !!a&&a.control!==undefined&&a.control!=='force-authorized';});if(ps.length)pending.set(d.id,ps.map(p=>({port:p,mac:'',method:'none' as const,status:'unauthorized' as const,reason:'authentication in progress'})));}
  const c0=buildCtx(applyNac(b0,pending));const ownerOf=(ip:string)=>{for(const [id,l] of c0.ifs)if(l.some(i=>i.ip===ip))return at(c0.b,id);return undefined;};
  const sessions=computeNac(b0,{
   reach:(sw,ip)=>{const w=new Rec();const d=at(c0.b,sw.id)!;const o=sendIp(c0,w,d,{src:'',dst:ip,ttl:255,proto:'udp',type:0,code:0,size:120,seq:0,kind:'RADIUS',sport:1645,dport:1812},true);
    if(o.status!=='delivered')return {ok:false,why:o.reason??'request lost'};const r=sendIp(c0,w,o.dev!,{src:ip,dst:o.pkt.src,ttl:64,proto:'udp',type:0,code:0,size:60,seq:0,kind:'RADIUS',sport:1812,dport:1645},true);
    return r.status==='delivered'&&r.dev?.id===sw.id?{ok:true,src:o.pkt.src}:{ok:false,why:`no reply (${r.reason??'lost on the way back'})`,src:o.pkt.src};},
   owner:ownerOf,
   endpoint:(sw,p)=>{const pe=c0.peer.get(sw.id+'|'+p);if(!pe||!pe.link.up||!isHostDev(pe.peer.dev))return undefined;const nic=(c0.ifs.get(pe.peer.dev.id)??[]).find(i=>i.kind==='nic');return {dev:pe.peer.dev,mac:nic?.mac??''};},
   accessVlan:(sw,p)=>{const q=portProfile(sw,p);return q.mode==='access'?q.vlan:undefined;}});
  n={eff:applyNac(b0,sessions),sessions};NAC.set(b0,n);return n;};
 /** multicast state per context and active sources (a source exists once it has sent) */
 const mcastSrc=new Map<string,string>();const MC=new WeakMap<Ctx,{sig:string;st:McastState}>();
 const mcastOf=(c:Ctx)=>{const sig=JSON.stringify([...mcastSrc].filter(([,h])=>c.b.devices.some(d=>d.id===h)));const m=MC.get(c);if(m&&m.sig===sig)return m.st;
  const st=computeMcast(c,new Map([...mcastSrc].filter(([,h])=>c.b.devices.some(d=>d.id===h))));MC.set(c,{sig,st});return st;};
 /* one context per board revision: the CLI command, the log read and the event stream of one edit all ask for the same board object —
    reuse it while nothing outside the board that a build reads has changed (HA / incumbency history); ARP seeding re-runs only when the
    clock moved or the ARP cache was cleared */
 let CTX_LAST:{b0:Board;c:Ctx;hist:string;clock:number;arpEpoch:number}|undefined;let arpEpoch=0;const hwOf=new Map<string,string>();
 const ctxOf=(b0:Board):Ctx=>{const L=CTX_LAST;if(L&&L.b0===b0&&isImmutable(b0)&&L.hist===historyKey()){lastBoard=b0;const c=L.c;
   if(L.clock!==clock||L.arpEpoch!==arpEpoch){seedProtocolArp(c);L.clock=clock;L.arpEpoch=arpEpoch;}return c;}
  const c=ctxOf0(b0);CTX_LAST={b0,c,hist:historyKey(),clock,arpEpoch};return c;};
 const ctxOf0=(b0:Board):Ctx=>{const b=hasAuthPorts(b0)?nacResolve(b0).eff:b0;lastBoard=b0;const c=buildCtx(b);
  for(const d of b.devices)for(const p of d.disabled)if(secDown.has(d.id+'|'+p)||bpduDown.has(d.id+'|'+p)||secMacs.has(d.id+'|'+p))clearErr(d.id,p); // shutdown → no shutdown recovers
  /* the same device ids on different hardware (another vendor variant of a scenario, a model swap): learned MAC / ARP state belongs to
     the old hardware's addresses — start clean (v49 QA cross-variant "destination MAC does not match") */
  {let changed=false;for(const d of b.devices){const k=`${d.kind}|${d.modelKey??''}`;const o=hwOf.get(d.id);if(o!==k){if(o!==undefined)changed=true;hwOf.set(d.id,k);}}if(changed){arps.clear();macs.clear();arpEpoch++;}}
  for(const k of c.errDisabled)bpduDown.add(k);if(c.topo!==topo){topo=c.topo;macs.clear();}seedProtocolArp(c);diffLogs(c);recordFhrp(c);return c;};
 /** Syslog from board-version diffs: link/protocol, OSPF adjacency, EtherChannel, config, CDP/STP conditions. */
 type LogSnap=LogSnapT;
 /** The state the syslog diff compares, per device. Pure for a context while no port is err-disabled by this runtime, so
     fresh runtimes on the same board revision (planner verification) share one snapshot. */
 const snapOf=(c:Ctx):LogSnap=>{const pure=!secDown.size&&!bpduDown.size;if(pure){const h=SNAP_MEMO.get(c);if(h)return h;}
  const snap:LogSnap=new Map();const vipMis=fhrpVipMismatches(c.b);
  /* board-wide facts indexed once per snapshot (each device below reads only its own share) */
  const grp=<T,>(xs:Iterable<T>,keys:(x:T)=>(string|undefined)[])=>{const m=new Map<string,T[]>();for(const x of xs)for(const k of new Set(keys(x)))if(k){const l=m.get(k);if(l)l.push(x);else m.set(k,[x]);}return m;};
  const allFaults=faultsOf(c.b),cabById=new Map(c.b.cables.map(k=>[k.id,k] as const));
  const hid=allFaults.filter(f=>f.hidden),hidIds=new Set(hid.flatMap(f=>{const cb=f.target.cable?cabById.get(f.target.cable):undefined;return [f.target.device,cb?.a.device,cb?.b.device,...(f.target.rack?c.b.devices.filter(x=>x.rack===f.target.rack).map(x=>x.id):[])].filter((x):x is string=>!!x);}));
  const faultsBy=grp(allFaults,f=>{const cb=f.target.cable?cabById.get(f.target.cable):undefined;return [f.target.device,cb?.a.device,cb?.b.device,...(f.target.rack?c.b.devices.filter(x=>x.rack===f.target.rack).map(x=>x.id):[])];});
  const physBy=grp(c.phys,x=>[x.device,x.peer]),poeBy=grp(c.poe,g=>[g.switch]),pvidBy=grp(c.pvidMismatch,m=>[m.dev,m.peer]),chanBy=grp(c.channels,ch=>[ch.dev]);
  const errBy=grp(c.errDisabled,k=>[k.slice(0,k.indexOf('|'))]),vipBy=grp(vipMis,mm=>mm.members.map(m=>m.device));
  const rootBy=grp(Object.entries(c.stpRes.rootBridge),([,rb])=>[rb]),stpRootPorts=grp(c.stpRes.ports.filter(r=>r.role==='root'),r=>[r.device]);
  let ifByIp:Map<string,L3If>|undefined;const ifIp=(ip:string)=>{if(!ifByIp){ifByIp=new Map();for(const l of c.ifs.values())for(const i of l)if(i.ip&&!ifByIp.has(i.ip))ifByIp.set(i.ip,i);}return ifByIp.get(ip);};
  let ifByIpNoVrf:Map<string,L3If>|undefined;const ifIpNoVrf=(ip:string)=>{if(!ifByIpNoVrf){ifByIpNoVrf=new Map();for(const l of c.ifs.values())for(const i of l)if(i.ip&&!i.vrf&&!ifByIpNoVrf.has(i.ip))ifByIpNoVrf.set(i.ip,i);}return ifByIpNoVrf.get(ip);};
  const authOn=!!lastBoard&&hasAuthPorts(lastBoard);
  for(const d of c.b.devices){if(d.kind==='patch'||isHostDev(d))continue;
   const links=new Map<string,boolean>();for(const p of catalogPorts(d)){const pe=c.peer.get(d.id+'|'+p);links.set(p,(c.memberUp.get(d.id+'|'+p)??(!!pe?.link.up&&!c.errDisabled.has(d.id+'|'+p)))&&!secDown.has(d.id+'|'+p)&&!bpduDown.has(d.id+'|'+p));}
   const adj=new Set((c.adj.get(d.id)??[]).filter(a=>a.state==='FULL'||a.state==='2WAY').map(a=>`${c.rid.get(a.nbr.dev.id)}|${a.nbr.ip}|${a.me.name}`));
   const chans=new Map((chanBy.get(d.id)??[]).map(ch=>[ch.id,ch.up] as [number,boolean]));
   const cond=new Set<string>();
   for(const m of pvidBy.get(d.id)??[]){if(m.dev===d.id)cond.add(`%CDP-4-NATIVE_VLAN_MISMATCH: Native VLAN mismatch discovered on ${shortIf(ifName(d,m.port))} (${m.native}), with ${at(c.b,m.peer)?.name} ${shortIf(ifName(at(c.b,m.peer)!,m.peerPort))} (${m.peerNative}).`);
    if(m.dev===d.id||m.peer===d.id){const port=m.dev===d.id?m.port:m.peerPort,mine=m.dev===d.id?m.native:m.peerNative,their=m.dev===d.id?m.peerNative:m.native;cond.add(`%SPANTREE-2-RECV_PVID_ERR: Received BPDU with inconsistent peer vlan id ${their} on ${ifName(d,port)} VLAN${String(mine).padStart(4,'0')}.`);cond.add(`%SPANTREE-2-BLOCK_PVID_LOCAL: Blocking ${ifName(d,port)} on VLAN${String(mine).padStart(4,'0')}. Inconsistent local vlan.`);}}
   for(const k of errBy.get(d.id)??[])if(k.startsWith(d.id+'|')){const p=k.split('|')[1];cond.add(`%SPANTREE-2-BLOCK_BPDUGUARD: Received BPDU on port ${ifName(d,p)} with BPDU Guard enabled. Disabling port.`);cond.add(`%PM-4-ERR_DISABLE: bpduguard error detected on ${shortIf(ifName(d,p))}, putting ${shortIf(ifName(d,p))} in err-disable state`);}
   // mystery faults: physical-layer diagnoses on the fault's links stay hidden; devices print symptom-level lines only
   for(const x of physBy.get(d.id)??[])if((x.device===d.id||x.peer===d.id)&&!(hidIds.has(x.device)||hidIds.has(x.peer??'')))cond.add(x.log);
   for(const f of faultsBy.get(d.id)??[]){const cb=f.target.cable?cabById.get(f.target.cable):undefined;const mine=f.target.device===d.id||(cb&&(cb.a.device===d.id||cb.b.device===d.id))||(f.target.rack&&d.rack===f.target.rack);if(!mine)continue;
    /* a PoE fault targeted at the switch names the port of a powered device (phone / AP / camera), never a placeholder */
    const poePd=f.cause==='poe-overload'&&!f.target.port&&!cb?c.b.cables.map(k=>k.a.device===d.id?{p:k.a.port,o:k.b.device}:k.b.device===d.id?{p:k.b.port,o:k.a.device}:undefined).find(x=>x&&['phone','ap','workstation'].includes(at(c.b,x.o)?.kind??'')&&(at(c.b,x.o)?.kind!=='workstation'||/g\d-|cam/i.test(String(at(c.b,x.o)?.modelKey??''))))?.p:undefined;
    const port=f.target.port??poePd??(cb?(cb.a.device===d.id?cb.a.port:cb.b.port):undefined),pn=port?ifName(d,port):undefined;
    if(f.hidden)for(const l of symptomLogs(f,d.name,pn))cond.add(l);else cond.add(catalogEntry(f.cause).log(d.name,pn??port));}
   for(const g of poeBy.get(d.id)??[])if(g.switch===d.id){const n=ifName(d,g.port);if(g.cycling)cond.add(`%ILPOWER-3-CONTROLLER_PORT_ERR: Controller port error, Interface ${shortIf(n)}: Power Controller reports power Imax error detected (${g.reason})`);else if(g.grant==='none')cond.add(`%ILPOWER-5-ILPOWER_POWER_DENY: Interface ${shortIf(n)}: inline power denied. Reason: ${g.reason}`);else if(g.grant==='reduced')cond.add(`%ILPOWER-5-POWER_GRANTED: Interface ${shortIf(n)}: Power granted in reduced mode (${g.reason})`);}
   /* HSRP peers with different VIPs: the non-active router logs DIFFVIP1 against the active one's address */
   for(const mm of vipBy.get(d.id)??[])if(mm.proto==='hsrp'){const me=mm.members.filter(m=>m.device===d.id);const act=mm.members.find(m=>(c.ifs.get(m.device)??[]).some(i=>i.vip&&i.ip===m.vip));if(!act)continue;for(const m of me)if(m.vip!==act.vip)cond.add(`%HSRP-4-DIFFVIP1: ${m.iface.startsWith('Vlan')?m.iface:shortIf(ifName(d,m.iface))} Grp ${mm.group} active routers virtual IP address ${act.vip} is different to the locally configured address ${m.vip}`);}
   const ro=c.ribOverflow.get(d.id);if(ro)cond.add(`%IPRT-3-RIB_LIMIT: IPv4 routing table limit of ${ro.limit} routes reached; ${ro.dropped.length} route(s) not installed (e.g. ${ro.dropped[0].prefix}/${maskLen(ro.dropped[0].mask)})`);
   const so=c.stpOverflow.get(d.id);if(so)cond.add(`%SPANTREE-2-INSTANCE_LIMIT: Spanning-tree instance limit reached; VLAN ${so.join(',')} run without spanning tree`);
   for(const ch of chanBy.get(d.id)??[])if(ch.dev===d.id)for(const m of ch.members)if(m.state==='H')cond.add(`%EC-5-STANDBY: Interface ${shortIf(ifName(d,m.port))} is in hot-standby: Port-channel${ch.id} already has its maximum active members`);
   /* HSRP/VRRP: which groups this device is active for (the engine gives the VIP interface to the active router) */
   const vips=new Map<string,string>();for(const i of c.ifs.get(d.id)??[])if(i.vip&&i.ip){const host=i.kind==='svi'?`Vlan${i.vlan}`:i.port?shortIf(ifName(d,i.port))+(i.kind==='sub'?`.${i.vlan}`:''):i.name;
    const sb=(i.kind==='svi'?(d.net?.svis?.[String(i.vlan)] as {standby?:Record<string,{ip?:string;proto?:string}>}|undefined):i.port?(i.kind==='sub'?d.net?.ifaces?.[i.port]?.sub?.[String(i.vlan)]:d.net?.ifaces?.[i.port]) as {standby?:Record<string,{ip?:string;proto?:string}>}|undefined:undefined)?.standby;
    const g=Object.entries(sb??{}).find(([,x])=>x.ip===i.ip);const pr=fhrpProtoOf(d,g?.[1]);if(pr!=='varp')vips.set(`${host}|${g?.[0]??'1'}|${pr}`,i.ip); /* VARP is active-active: no state machine, no state-change log */}
   /* STP per VLAN: this switch's root port (or "root" when it is the root bridge) */
   const stp=new Map<number,string>();if(d.kind==='switch'){for(const [v] of rootBy.get(d.id)??[])stp.set(Number(v),'root');for(const r of stpRootPorts.get(d.id)??[])stp.set(r.vlan,r.port);}
   const bgp=new Map<string,string>((c.bgpInfo.get(d.id)??[]).map(x=>[x.peer,x.state] as [string,string]));
   /* why a configured BGP neighbor is not up: wrong AS (OPEN rejected) or the session timed out / the interface went down */
   const bgpWhy=new Map<string,string>();for(const n of (d.net?.bgp?.neighbors??[])){if(bgp.get(n.ip)==='Established')continue;const o=ifIpNoVrf(n.ip);
    const oas=o?.dev.net?.bgp?.asn;if(o&&oas!==undefined&&oas!==n.remoteAs)bgpWhy.set(n.ip,'wrong-as');else{const me=(c.ifs.get(d.id)??[]).find(i=>i.ip&&i.mask&&sameNet(n.ip,i.ip,i.mask));bgpWhy.set(n.ip,me&&!me.up?'flap':'hold');}}
   for(const [ip,w] of bgpWhy)if(w==='wrong-as'){const n=(d.net?.bgp?.neighbors??[]).find(x=>x.ip===ip)!;const real=ifIp(ip)?.dev.net?.bgp?.asn;cond.add(`%BGP-3-NOTIFICATION: sent to neighbor ${ip} passive 2/2 (peer in wrong AS) 2 bytes ${(real??0).toString(16).toUpperCase().padStart(4,'0')}`);void n;}
   const vrfBgp=new Map<string,string>();for(const [k,L] of c.vpn?.vrfInfo??[]){const [dev,vrf]=k.split('|');if(dev!==d.id)continue;for(const x of L)vrfBgp.set(`${vrf}|${x.peer}`,x.state);}
   const ldp=new Map<string,string>((c.vpn?.ldp.get(d.id)??[]).map(x=>[x.routerId,x.state] as [string,string]));
   const auth=new Map<string,{status:string;method:string;vlan?:number;mac:string;cfgVlan?:number}>();const radDead=new Set<string>();
   if(authOn&&lastBoard){const lb=lastBoard;const ses=nacResolve(lb).sessions.get(d.id)??[];const d0=at(lb,d.id)??d;for(const x of ses){if(x.cause==='no-endpoint')continue;const q=portProfile(d0,x.port);auth.set(x.port,{status:x.status,method:x.method,vlan:x.vlan,mac:x.mac,cfgVlan:q.mode==='access'?q.vlan:undefined});
     for(const t of x.tries??[])if(!t.ok&&/unreachable|discards|no RADIUS client/.test(t.why??''))radDead.add(t.ip);}
    for(const x of ses)for(const t of x.tries??[])if(t.ok)radDead.delete(t.ip);}
   const pimNbr=new Set<string>(),pimDr=new Map<string,string>();
   if(isRouterDev(d)&&(d.net as {multicastRouting?:boolean}|undefined)?.multicastRouting){const st=mcastOf(c);for(const x of st.pimNbrs.get(d.id)??[])pimNbr.add(`${x.iface}|${x.neighbor}`);
    for(const i of (c.ifs.get(d.id)??[]).filter(pimOn)){const nb=(st.pimNbrs.get(d.id)??[]).find(x=>x.iface===i.name&&x.dr);pimDr.set(i.name,nb?.neighbor??i.ip!);}}
   snap.set(d.id,{bgpWhy,vrfBgp,ldp,auth,radDead,pimNbr,pimDr,vips,stp,bgp,links,adj,cfg:JSON.stringify(d.net??{},(k,v)=>k==='startup'||k==='saved'?undefined:v),chans,cond}); /* saving (startup-config) is not a configuration change */
  }
  if(pure)SNAP_MEMO.set(c,snap);return snap;};
 /** 802.1X / MAB session logs: start, method result, VLAN assignment, authorization result */
 const authLogs=(d:Device,port:string,a:{status:string;method:string;vlan?:number;mac:string;cfgVlan?:number},was?:{status:string}):void=>{const n=shortIf(ifName(d,port));const mac=dotted(a.mac);const id=(hash(d.id+'|'+port)>>>0).toString(16).toUpperCase().padStart(8,'0')+'0000000A'+(hash(port)%4096).toString(16).toUpperCase().padStart(4,'0').slice(0,4)+'1234'.slice(0,4);
  const meth=a.method==='mab'?'mab':'dot1x';const tail=`for client (${mac}) on Interface ${n} AuditSessionID ${id}`;void was;
  if(a.status==='force-authorized'||a.status==='disabled')return;
  log(d.id,`%SESSION_MGR-5-START: Starting '${meth}' ${tail}`);
  if(a.status==='authorized'){log(d.id,`%${meth==='mab'?'MAB':'DOT1X'}-5-SUCCESS: Authentication successful ${tail}`);if(a.vlan!==undefined&&a.vlan!==a.cfgVlan)log(d.id,`%AUTHMGR-5-VLANASSIGN: VLAN ${a.vlan} assigned to Interface ${n} AuditSessionID ${id}`);log(d.id,`%SESSION_MGR-5-SUCCESS: Authorization succeeded ${tail}`);return;}
  if(a.status==='guest'||a.status==='auth-fail'||a.status==='critical'){if(a.status!=='critical')log(d.id,`%${meth==='mab'?'MAB':'DOT1X'}-5-FAIL: Authentication failed ${tail}`);if(a.vlan!==undefined)log(d.id,`%AUTHMGR-5-VLANASSIGN: VLAN ${a.vlan} assigned to Interface ${n} AuditSessionID ${id}`);return;}
  log(d.id,`%${meth==='mab'?'MAB':'DOT1X'}-5-FAIL: Authentication failed ${tail}`);log(d.id,`%SESSION_MGR-5-FAIL: Authorization failed or unapplied ${tail} Failure Reason: Authc fail. Authc failure reason: Cred Fail.`);}; /* an Access-Reject (802.1X credentials, unknown MAB MAC, or a garbled MAB password from a wrong shared secret) is a credential failure */
 const dotted=(m:string)=>{const h=m.toLowerCase().replace(/[^0-9a-f]/g,'').padStart(12,'0');return `${h.slice(0,4)}.${h.slice(4,8)}.${h.slice(8,12)}`;};
 const diffLogs=(c:Ctx)=>{const sig=c.sig;if(sig===lastSig)return;lastSig=sig;const snap=snapOf(c);if(lastSnap)evOff+=1000+(evSeq%7)*137; /* each change lands a moment after the previous one */
  for(const d of c.b.devices){const cur=snap.get(d.id);if(!cur)continue;const {links,adj,chans,cond}=cur;
   /* a powered-off box logs nothing; one that comes back prints its restart */const on=deviceOnline(d);const wasOn=lastSnap?onlineSeen.get(d.id):undefined;onlineSeen.set(d.id,on);
   if(!on){const pv=lastSnap?.get(d.id);if(wasOn!==false&&pv)for(const m of cond)if(!pv.cond.has(m))log(d.id,m); /* the dying-gasp lines (PSU / feed failure) go out as the box drops */continue;}
   if(wasOn===false){log(d.id,'%SYS-5-RESTART: System restarted --');lastSnap?.delete(d.id);}

   const prev=lastSnap?.get(d.id);
   for(const [p,up] of links){const was=prev?.links.get(p);if(prev&&was!==undefined&&was!==up){const n=ifName(d,p);log(d.id,!up&&d.disabled.includes(p)&&vendorOfDevice(d)==='ios'?`%LINK-5-CHANGED: Interface ${n}, changed state to administratively down`:`%LINK-3-UPDOWN: Interface ${n}, changed state to ${up?'up':d.disabled.includes(p)?'administratively down':'down'}`); /* IOS: admin shutdown = LINK-5-CHANGED */log(d.id,`%LINEPROTO-5-UPDOWN: Line protocol on Interface ${n}, changed state to ${up?'up':'down'}`);}}
   const pid=d.net?.ospf?.pid??1;
   for(const a of adj)if(!prev?.adj.has(a)&&prev){const [rid,ip,ifn]=a.split('|');log(d.id,`%OSPF-5-ADJCHG: Process ${pid}, Nbr ${rid} on ${ifn} from LOADING to FULL, Loading Done`);void ip;}
   for(const a of prev?.adj??[])if(!adj.has(a)){const [rid,,ifn]=a.split('|');const me=(c.ifs.get(d.id)??[]).find(i=>i.name===ifn);log(d.id,`%OSPF-5-ADJCHG: Process ${pid}, Nbr ${rid} on ${ifn} from FULL to DOWN, Neighbor Down: ${me&&!me.up?'Interface down or detached':'Dead timer expired'}`);}
   for(const [id,up] of chans){const was=prev?.chans.get(id);if(prev&&was!==up)log(d.id,up?`%EC-5-BUNDLE: Interface Po${id} bundled (members active)`:`%EC-5-UNBUNDLE: Interface Po${id} left the port-channel`);}
   if(prev&&prev.cfg!==cur.cfg)log(d.id,'%SYS-5-CONFIG_I: Configured from console by console');
   if(prev){for(const [k] of cur.vips)if(!prev.vips.has(k)){const [ifn,g,pr]=k.split('|');log(d.id,pr==='vrrp'?`%VRRP-6-STATECHANGE: ${ifn} Grp ${g} state Backup -> Master`:`%HSRP-5-STATECHANGE: ${ifn} Grp ${g} state Standby -> Active`);} /* rendered per platform in events.ts */
    for(const [k] of prev.vips)if(!cur.vips.has(k)){const [ifn,g,pr]=k.split('|');log(d.id,pr==='vrrp'?`%VRRP-6-STATECHANGE: ${ifn} Grp ${g} state Master -> Backup`:`%HSRP-5-STATECHANGE: ${ifn} Grp ${g} state Active -> Speak`);}
    for(const [v,rp] of cur.stp){const was=prev.stp.get(v);if(was===undefined||was===rp)continue;log(d.id,rp==='root'?`%SPANTREE-5-ROOTCHANGE: Root Changed for vlan ${v}: New Root Port is local (this bridge is now root). New Root Mac Address is ${fmtBridge(d.id)}`:`%SPANTREE-5-ROOTCHANGE: Root Changed for vlan ${v}: New Root Port is ${shortIf(ifName(d,rp))}. New Root Mac Address is ${fmtBridge(c.stpRes.rootBridge[v]??'')}`);log(d.id,`%SPANTREE-5-TOPOTRAP: Topology Change Trap for vlan ${v}`);}
    for(const [pe,stt] of cur.bgp){const was=prev.bgp.get(pe);if(was!==undefined&&was!==stt){if(stt==='Established')log(d.id,`%BGP-5-ADJCHANGE: neighbor ${pe} Up`);else if(was==='Established'){const why=cur.bgpWhy.get(pe);
      if(why==='flap')log(d.id,`%BGP-5-ADJCHANGE: neighbor ${pe} Down Interface flap`); /* fast-external-fallover */
      else if(why==='hold'){log(d.id,`%BGP-3-NOTIFICATION: sent to neighbor ${pe} 4/0 (hold time expired) 0 bytes`);log(d.id,`%BGP-5-ADJCHANGE: neighbor ${pe} Down BGP Notification sent`);}
      else log(d.id,`%BGP-5-ADJCHANGE: neighbor ${pe} Down ${stt==='Active'?'BGP Notification sent':'Peer closed the session'}`);}}}
    for(const [k,stt] of cur.vrfBgp){const was=prev.vrfBgp.get(k);if(was===stt)continue;const [vrf,pe]=k.split('|');if(stt==='Established')log(d.id,`%BGP-5-ADJCHANGE: neighbor ${pe} vpn vrf ${vrf} Up`);else if(was==='Established')log(d.id,`%BGP-5-ADJCHANGE: neighbor ${pe} vpn vrf ${vrf} Down BGP Notification sent`);}
    for(const [k,was] of prev.vrfBgp)if(!cur.vrfBgp.has(k)&&was==='Established'){const [vrf,pe]=k.split('|');log(d.id,`%BGP-5-ADJCHANGE: neighbor ${pe} vpn vrf ${vrf} Down Neighbor deleted`);}
    {let n=0;for(const [rid,stt] of cur.ldp){n++;const was=prev.ldp.get(rid);if(stt==='Oper'&&was!=='Oper')log(d.id,`%LDP-5-NBRCHG: LDP Neighbor ${rid}:0 (${n}) is UP`);if(stt!=='Oper'&&was==='Oper')log(d.id,`%LDP-5-NBRCHG: LDP Neighbor ${rid}:0 (${n}) is DOWN (Session KeepAlive Timer expired)`);}
     for(const [rid,was] of prev.ldp)if(!cur.ldp.has(rid)&&was==='Oper')log(d.id,`%LDP-5-NBRCHG: LDP Neighbor ${rid}:0 (${++n}) is DOWN (Session KeepAlive Timer expired)`);}
    for(const k of cur.pimNbr)if(!prev.pimNbr.has(k)){const [ifn,nb]=k.split('|');log(d.id,`%PIM-5-NBRCHG: neighbor ${nb} UP on interface ${ifn}`);}
    for(const k of prev.pimNbr)if(!cur.pimNbr.has(k)){const [ifn,nb]=k.split('|');log(d.id,`%PIM-5-NBRCHG: neighbor ${nb} DOWN on interface ${ifn} non DR`);}
    for(const [ifn,dr] of cur.pimDr){const was=prev.pimDr.get(ifn);if(was!==undefined&&was!==dr)log(d.id,`%PIM-5-DRCHG: DR change from neighbor ${was} to ${dr} on interface ${ifn}`);}}
   /* RADIUS liveness and 802.1X / MAB sessions (IOS-XE 16+ session manager), also at first sight: clients authenticate as the switch comes up */
   for(const ip of cur.radDead)if(!prev?.radDead.has(ip))log(d.id,`%RADIUS-4-RADIUS_DEAD: RADIUS server ${ip}:1812,1813 is not responding.`);
   for(const ip of prev?.radDead??[])if(!cur.radDead.has(ip))log(d.id,`%RADIUS-4-RADIUS_ALIVE: RADIUS server ${ip}:1812,1813 is being marked alive.`);
   for(const [port,a] of cur.auth){const was=prev?.auth.get(port);if(was&&was.status===a.status&&was.method===a.method&&was.vlan===a.vlan&&was.mac===a.mac)continue;authLogs(d,port,a,was);}
   for(const m of cond)if(!prev?.cond.has(m))log(d.id,m);
  }
  lastSnap=snap;};
 /** OSPF adjacencies and BGP sessions exchange unicast packets, so both ends already hold ARP entries for each other. */
 const seedProtocolArp=(c:Ctx)=>{
  const pair=(me:L3If,nbr:L3If)=>{if(me.ip&&nbr.ip&&me.up&&nbr.up){arpPut(me.dev,nbr.ip,nbr.mac,me.name);arpPut(nbr.dev,me.ip,me.mac,nbr.name);}};
  for(const list of c.adj.values())for(const a of list)pair(a.me,a.nbr);
  for(const [id,peers] of c.bgpUp){const mine=c.ifs.get(id)??[];for(const ip of peers){const me=mine.find(i=>i.ip&&i.mask&&i.up&&sameNet(i.ip,ip,i.mask));if(!me)continue;
   const nbr=ownerNear(c,ip,me);if(nbr&&nbr.up&&nbr.dev.id!==me.dev.id)pair(me,nbr);}}
 };
 /* DHCP snooping binding table per switch: key mac|vlan → binding (learned from ACKs crossing the switch; leases already on the
    board count as bindings on the port the host is cabled to, as if restored by the binding database agent) */
 const snoopDb=new Map<string,Map<string,{mac:string;ip:string;vlan:number;port:string;leaseS:number}>>();
 const snoopOn=(d:Device,v:number)=>{const s=d.net?.dhcpSnooping;return d.kind==='switch'&&!!s?.enabled&&(s.vlans??[]).includes(v);};
 const bindingFor=(c:Ctx,d:Device,port:string,vlan:number,match:(x:{mac:string;ip:string})=>boolean)=>{for(const x of snoopDb.get(d.id)?.values()??[])if(x.port===port&&x.vlan===vlan&&match(x))return x;
  const pe=c.peer.get(d.id+'|'+port);const h=pe?.peer.dev;if(h&&isHostDev(h)&&h.net?.host?.mode==='dhcp'&&h.net.lease){const nic=(c.ifs.get(h.id)??[])[0];const x={mac:nic?.mac??'',ip:h.net.lease.ip};if(match(x))return {...x,vlan,port,leaseS:86400};}return undefined;};
 /** a host (server) runs a DHCP server when it has pools and the service is not switched off (Services panel) */
 /** the management VRF's name as the device's CLI spells it */
 const mgmtVrfName=(d:Device)=>{const f=flavorOf(d) as string;return f==='ios'?'Mgmt-vrf':f==='nxos'?'management':f==='aoscx'||f==='aruba'||f==='nvue'||f==='cumulus'||f==='sonic'?'mgmt':f==='eos'?'MGMT':f==='junos'?'mgmt_junos':'management';};
 const dhcpServes=(d:Device)=>poolsOf(d).length>0&&(d.net?.services as {dhcp?:{enabled?:boolean}}|undefined)?.dhcp?.enabled!==false&&deviceOnline(d);
 const snoopStat=new Map<string,Record<string,number>>();const snoopCount=(id:string,k:string)=>{const m=snoopStat.get(id)??{};m[k]=(m[k]??0)+1;snoopStat.set(id,m);};
 /** `show ip dhcp snooping statistics` / `show ip arp inspection statistics` */
 function snoopStats(_b:Board,id:string){const m=snoopStat.get(id)??{};return {forwarded:m.forwarded??0,untrustedServer:m.untrustedServer??0,daiDropped:m.daiDropped??0};}
 const nmac=(m:string)=>m.toLowerCase().replace(/[^0-9a-f]/g,'');
 const macStore=(c:Ctx):MacStore=>({
  filter(d,port,vlan,f){if(d.kind!=='switch')return;const ic=d.net?.ifaces?.[port];
   if(f.kind==='DHCP'&&snoopOn(d,vlan))snoopCount(d.id,'forwarded');
   if(f.kind==='DHCP'&&f.pdu?.dhcp?.op===2&&snoopOn(d,vlan)&&!ic?.dhcpTrust){snoopCount(d.id,'untrustedServer');log(d.id,`%DHCP_SNOOPING-5-DHCP_SNOOPING_UNTRUSTED_PORT: DHCP_SNOOPING drop message on untrusted port, message type: DHCP${f.pdu.dhcp.msg}, MAC sa: ${f.src}`);return `DHCP snooping: DHCP${f.pdu.dhcp.msg} from a server arrived on untrusted port ${ifName(d,port)} (VLAN ${vlan}) — dropped`;}
   const dai=d.net?.arpInspection;if(f.kind==='ARP'&&f.pdu?.arp&&dai&&(dai.vlans??[]).includes(vlan)&&!ic?.arpTrust){const a=f.pdu.arp;
    if(!bindingFor(c,d,port,vlan,x=>x.ip===a.sip&&nmac(x.mac)===nmac(a.smac))){snoopCount(d.id,'daiDropped');log(d.id,`%SW_DAI-4-DHCP_SNOOPING_DENY: 1 Invalid ARPs (${a.op===1?'Req':'Res'}) on ${shortIf(ifName(d,port))}, vlan ${vlan}.([${a.smac}/${a.sip}/${a.tmac}/${a.tip}])`);return `Dynamic ARP Inspection: ARP from ${a.sip} (${a.smac}) has no DHCP snooping binding on ${ifName(d,port)} — dropped`;}}
   if(ic?.ipVerifySource&&f.pdu?.ip&&f.pdu.ip.src!=='0.0.0.0'&&!ic.dhcpTrust){const src=f.pdu.ip.src,ps=ic.ipVerifySource==='port-security';
    if(!bindingFor(c,d,port,vlan,x=>x.ip===src&&(!ps||nmac(x.mac)===nmac(f.src))))return `IP Source Guard: source ${src}${ps?` / ${f.src}`:''} is not bound to ${ifName(d,port)} — dropped`;}
   return undefined;},
  lookup(d,vlan,mac){{const st=(d.net?.staticMacs??[]).find(x=>x.vlan===vlan&&nmac(x.mac)===nmac(mac));if(st)return st.port;}const m=macs.get(d.id),e=m?.get(vlan+'|'+mac);if(!e)return;
   {const ag=d.net?.macAging;if(ag&&ag>0&&clock-e.t>ag*1000){m!.delete(vlan+'|'+mac);return;}} /* mac address-table aging-time */if(e.port.startsWith('Vxlan1:'))return (c.vteps?.get(d.id)??[]).some(x=>x.peer.id===e.port.slice(7)&&x.vlan===vlan)?e.port:(m!.delete(vlan+'|'+mac),undefined);if(!e.port.startsWith('Stack:')){const pe=c.peer.get(d.id+'|'+e.port);if(!pe?.link.up||!isL2Port(d,e.port)||egressTag(d,e.port,vlan)===undefined){m!.delete(vlan+'|'+mac);return;}}return e.port;},
  secure(d,port,vlan,mac){const cfg=d.net?.ifaces?.[port]?.portSecurity;if(!cfg)return 'ok';const k=d.id+'|'+port;
   // static (configured) secure MACs always come from the configuration (any notation); learned ones are kept per runtime and reset when the config changes
   const nm=(x:string)=>x.toLowerCase().replace(/[^0-9a-f]/g,''),me=nm(mac),stat=new Set((cfg.macs??[]).map(nm)),fp=JSON.stringify(cfg);
   let set=secMacs.get(k);if(!set||secCfg.get(k)!==fp){set=new Set();secMacs.set(k,set);secCfg.set(k,fp);}
   if(stat.has(me)||set.has(me))return 'ok';if(stat.size+set.size<Math.max(1,cfg.max||1)){set.add(me);return 'ok';}
   const n=ifName(d,port);if(cfg.violation==='protect')return 'protect'; /* protect: dropped silently — no counter, no log */
   secViol.set(k,(secViol.get(k)??0)+1);secLast.set(k,mac);log(d.id,`%PORT_SECURITY-2-PSECURE_VIOLATION: Security violation occurred, caused by MAC address ${mac} on port ${n}.`);if(cfg.violation==='restrict')return 'restrict';
   secDown.add(k);log(d.id,`%PM-4-ERR_DISABLE: psecure-violation error detected on ${shortIf(n)}, putting ${shortIf(n)} in err-disable state`);void vlan;return 'shutdown';},
  stormShutdown(d,port,level){const k=d.id+'|'+port;if(secDown.has(k))return;secDown.add(k);const n=ifName(d,port);log(d.id,`%STORM_CONTROL-3-SHUTDOWN: A packet storm was detected on ${n} (broadcast above ${level}%). The interface has been disabled.`);log(d.id,`%PM-4-ERR_DISABLE: storm-control error detected on ${shortIf(n)}, putting ${shortIf(n)} in err-disable state`);},
  down(d,port){const k=d.id+'|'+port;if(d.disabled.includes(port)){clearErr(d.id,port);return false;}return secDown.has(k)||bpduDown.has(k);},
  full(d,vlan,mac){const lim=limitsOf(d).macTable;if(!lim)return false;const m=macs.get(d.id);if(!m||m.has(vlan+'|'+mac)||m.size<lim)return false;
   if(!macFullLogged.has(d.id)){macFullLogged.add(d.id);log(d.id,`%SW_MATM-4-MACTABLE_FULL: MAC address table is full (${lim} entries); new addresses are not learned and their frames are flooded`);}return true;},
  learn(d,vlan,mac,port){if(mac===BCAST)return;if((d.net?.staticMacs??[]).some(x=>x.vlan===vlan&&nmac(x.mac)===nmac(mac)))return; /* a static entry is never overwritten */let m=macs.get(d.id);if(!m)macs.set(d.id,m=new Map());const prev=m.get(vlan+'|'+mac)?.port;m.set(vlan+'|'+mac,{port,t:clock});return prev;},
 });
 const arpGet=(c:Ctx,d:Device,ip:string)=>{const m=arps.get(d.id),e=m?.get(ip);if(!e)return;const age=isHostDev(d)?HOST_ARP_AGE:IOS_ARP_AGE;
  if(clock-e.t>age||!(c.macOwners.get(e.mac)??[]).some(i=>i.up&&((e as {proxy?:boolean}).proxy||i.ip===ip||(ifExtra(i).nat==='outside'&&natPoolsOf(i.dev).some(p=>ip2n(ip)>=ip2n(p.start)&&ip2n(ip)<=ip2n(p.end)))))){m!.delete(ip);return;}return e;}; /* proxy-ARP entries for NAT pool addresses stay valid */
 const arpPut=(d:Device,ip:string,mac:string,iface:string,proxy=false)=>{let m=arps.get(d.id);if(!m)arps.set(d.id,m=new Map());const o=m.get(ip) as {mac:string;iface:string;t:number;proxy?:boolean}|undefined;if(o&&o.t===clock&&o.mac===mac&&o.iface===iface&&!!o.proxy===proxy)return; /* unchanged entry, same instant */m.set(ip,{mac,iface,t:clock,...(proxy?{proxy:true}:{})});};
 const ifsOf=(c:Ctx,d:Device)=>c.ifs.get(d.id)??[];

 const hit=(d:Device,acl:string,seq:number|'implicit'|undefined)=>{const k=`${d.id}|${acl}|${seq}`;aclHits.set(k,(aclHits.get(k)??0)+1);const r=d.net?.acls?.[acl]?.rules.find(x=>x.seq===seq);if(r?.log)log(d.id,`%SEC-6-IPACCESSLOGP: list ${acl} ${r.action==='permit'?'permitted':'denied'} ${r.proto??'ip'} hit`);};
 const natEvent=(rec:Rec,d:Device,pkt:Pkt,which:'src'|'dst',from:string,to:string)=>rec.emit({device:d.id,kind:pkt.kind,summary:`NAT: ${which==='src'?'inside local':'inside global'} ${from} → ${which==='src'?'inside global':'inside local'} ${to}`,layers:{in:ipLines(pkt),out:ipLines({...pkt,[which]:to})},headers:[{layer:'NAT',fields:which==='src'?[['Inside local',from],['Inside global',to],['Outside local',pkt.dst],['Outside global',pkt.dst]]:[['Inside global',from],['Inside local',to],['Outside local',pkt.src],['Outside global',pkt.src]]},...headers(pduOf({...pkt,[which]:to}))],action:'forward'});
 function arpResolve(c:Ctx,rec:Rec,eg:L3If,ip:string):{mac?:string;fresh:boolean}{
  const hit=arpGet(c,eg.dev,ip);if(hit)return {mac:hit.mac,fresh:false};
  const req={src:eg.mac,dst:BCAST,kind:'ARP' as const,summary:`ARP request: who has ${ip}? tell ${eg.ip}`,l3:[`Layer 3: ARP Request Sender ${eg.ip} (${eg.mac}) Target ${ip}`],pdu:{arp:{op:1 as const,smac:eg.mac,sip:eg.ip!,tmac:'00:00:00:00:00:00',tip:ip}}};
  const reqRecv=deliver(c,macStore(c),rec,eg,req);if(rec.storm){rec.emit({device:eg.dev.id,kind:'ARP',summary:`ARP for ${ip} lost in broadcast storm`,layers:{in:[],out:req.l3},headers:headers(req.pdu),action:'drop',reason:'broadcast storm: frames loop forever without STP'});return {fresh:true};}
  const got=reqRecv.find(i=>i.ip===ip&&i.up&&i.dev.id!==eg.dev.id)??reqRecv.find(i=>i.up&&i.dev.id!==eg.dev.id&&ifExtra(i).nat==='outside'&&natPoolsOf(i.dev).some(p=>ip2n(ip)>=ip2n(p.start)&&ip2n(ip)<=ip2n(p.end)))
   ??reqRecv.find(i=>i.up&&i.dev.id!==eg.dev.id&&(i.dev.net?.nat?.loadBalancers??[]).some(l=>l.vip===ip&&(!l.extIface||[i.name,i.port,shortIf(i.name)].includes(l.extIface)))) /* FortiGate answers ARP for a VIP's external IP (arp-reply enable) */
   ??reqRecv.find(i=>i.up&&i.dev.id!==eg.dev.id&&!isHostDev(i.dev)&&i.ip&&i.mask&&sameNet(ip,i.ip,i.mask)&&(((i.dev.net?.nat?.forwards??[]).some(f=>f.outside===ip))||(i.dev.net?.nat?.static??[]).some(x=>x.outside===ip))) /* VIP / static-NAT external addresses on the external interface's subnet (FortiGate arp-reply, IOS static NAT alias) */
   /* proxy ARP (IOS default `ip proxy-arp`): a router answers for an address it routes out of another interface */
   ??reqRecv.find(i=>i.up&&i.ip&&i.dev.id!==eg.dev.id&&isRouterDev(i.dev)&&(i.dev.net?.ifaces?.[i.port??''] as {proxyArp?:boolean}|undefined)?.proxyArp!==false&&(()=>{const r=lookupRoute(c,i.dev,ip);return !!r&&r.iface!==i.name;})()); /* IOS answers ARP for NAT pool addresses in the outside subnet */
  if(!got){rec.emit({device:eg.dev.id,kind:'ARP',summary:`ARP request for ${ip} unanswered`,layers:{in:[],out:req.l3},action:'drop',reason:`ARP timeout: no reply from ${ip} on ${eg.name}`});return {fresh:true};}
  arpPut(got.dev,eg.ip!,eg.mac,got.name);
  const back=deliver(c,macStore(c),rec,got,{src:got.mac,dst:eg.mac,kind:'ARP',summary:`ARP reply: ${ip} is at ${got.mac}`,l3:[`Layer 3: ARP Reply Sender ${ip} (${got.mac}) Target ${eg.ip}`],pdu:{arp:{op:2,smac:got.mac,sip:ip,tmac:eg.mac,tip:eg.ip!}}});
  if(rec.storm)return {fresh:true};
  if(!back.some(i=>i.key===eg.key))return {fresh:true};
  arpPut(eg.dev,ip,got.mac,eg.name,got.ip!==ip);
  return {mac:got.mac,fresh:true};
 }

 // ---------------- site-to-site VPN: SA state (config match + underlay probe) and per-SA counters
 const haHist=new Map<string,{last:string;failovers:number}>();
 /** failover windows opened by rt.fail (sim clock, ms): the backup does not forward until its timer fires */
 const spfRuns=new Map<string,number[]>();
 const outages:{start:number;end:number;backups:Set<string>;failed:string;why:string}[]=[];
 const saStats=new Map<string,{enc:number;dec:number;bEnc:number;bDec:number;up?:number}>();
 const vpnMemo=new WeakMap<Ctx,Map<string,VpnPath>>();
 type VpnPath={dev:Device;name:string;kind:'ipsec'|'wireguard';peer?:Device;peerIfName?:string;outerSrc?:string;outerDst?:string;port:number;overhead:number;mtu:number;reason?:string;natT?:boolean;allowIn:(src:string)=>boolean;sa:string;peerSa?:string};
 function vpnPaths(c:Ctx,d:Device):VpnPath[]{let m=vpnMemo.get(c);if(!m)vpnMemo.set(c,m=new Map());const out:VpnPath[]=[];
  for(const t of ipsecOf(d)){const k=`${d.id}|ipsec|${t.name}`;let v=m.get(k);if(!v){m.set(k,{dev:d,name:t.name,kind:'ipsec',port:500,overhead:0,mtu:1500,reason:'negotiating',allowIn:()=>false,sa:k});v=ipsecPath(c,d,t,k);m.set(k,v);}out.push(v);}
  for(const w of wgOf(d))for(const pe of w.peers){const k=`${d.id}|wg|${w.iface}|${pe.publicKey}`;let v=m.get(k);if(!v){m.set(k,{dev:d,name:w.iface,kind:'wireguard',port:w.listenPort,overhead:60,mtu:w.mtu??1420,reason:'negotiating',allowIn:()=>false,sa:k});v=wgPath(c,d,w,pe,k);m.set(k,v);}out.push(v);}
  return out;}
 const vpnProbe=(c:Ctx,d:Device,src:string,dst:string,port:number)=>sendIp(c,new Rec(),d,{src,dst,ttl:64,proto:'udp',type:0,code:0,size:120,seq:1,kind:'IKE',label:'tunnel probe',sport:port,dport:port} as Pkt,true);
 function ipsecPath(c:Ctx,d:Device,t:IpsecTunnel,k:string):VpnPath{const greOnly=t.encap==='gre';const base={dev:d,name:t.name,kind:'ipsec' as const,port:500,allowIn:()=>false,sa:k,...(greOnly?{greOnly:true}:{})};
  let m=ipsecMatch(c.b,d,t);const local=m.localIp??localIpOf(d,t.local);
  // Underlay reachability probe (IKE UDP 500 or GRE outer IP), NAT included
  if(local&&!t.shutdown){const o=vpnProbe(c,d,local,t.peer,500);if(o.status!=='delivered'||!o.dev)return {...base,overhead:0,mtu:1500,reason:`${greOnly?'GRE':'IKE'}: peer ${t.peer} unreachable (${o.reason??'no reply'})`};
   if(o.pkt.src!==local)m=ipsecMatch(c.b,d,t,o.pkt.src);}
  if(m.reason)return {...base,overhead:0,mtu:1500,reason:m.reason};
  const oh=espOverhead(t,!!m.natT),p=m.peerT!;
  return {...base,peer:m.peerDev,peerIfName:p.kind==='vti'?p.name:undefined,outerSrc:local,outerDst:t.peer,port:m.natT?4500:500,overhead:oh,mtu:t.mtu??(greOnly?1476:1500-oh),natT:m.natT,
   allowIn:(src:string)=>p.kind==='policy'?p.remoteNets.some(n=>sameNet(src,n.prefix,n.mask)):true,peerSa:`${m.peerDev!.id}|ipsec|${p.name}`};}
 function wgPath(c:Ctx,d:Device,w:WgIface,pe:WgIface['peers'][number],k:string):VpnPath{const base={dev:d,name:w.iface,kind:'wireguard' as const,port:w.listenPort,overhead:60,mtu:w.mtu??1420,allowIn:()=>false,sa:k};
  const m=wgMatch(c.b,d,w,pe);if(m.reason)return {...base,reason:m.reason};
  const local=localIpOf(d);const dst=m.endpoint??localIpOf(m.peerDev!);if(!local||!dst)return {...base,reason:'no underlay address'};
  // the initiator must reach the responder's endpoint (a roaming side without an endpoint is reached at the address it is seen from)
  const o=m.endpoint?vpnProbe(c,d,local,dst,m.port??w.listenPort):vpnProbe(c,m.peerDev!,localIpOf(m.peerDev!)??'',localIpOf(d)??'',w.listenPort);
  if(o.status!=='delivered')return {...base,reason:`handshake did not complete: UDP ${m.port??w.listenPort} to ${dst} ${o.reason??'lost'}`};
  return {...base,peer:m.peerDev,peerIfName:m.peerIf!.iface,outerSrc:local,outerDst:dst,port:m.port??w.listenPort,allowIn:(src:string)=>inPrefixList(src,m.peerEntry!.allowedIps),peerSa:`${m.peerDev!.id}|wg|${m.peerIf!.iface}|${w.publicKey}`};}
 /** Choose the VPN path for a routed packet: policy-based IPsec by selectors, else a tunnel egress interface. */
 function vpnFor(c:Ctx,d:Device,pkt:Pkt,eg?:L3If):VpnPath|undefined{const ps=vpnPaths(c,d);
  const pol=ipsecOf(d).find(t=>policyMatches(t,pkt.src||undefined,pkt.dst));if(pol)return ps.find(p=>p.kind==='ipsec'&&p.name===pol.name);
  if(eg?.kind==='tun'){const wg=wgOf(d).find(w=>w.iface===eg.name);if(wg){const pe=wg.peers.find(x=>inPrefixList(pkt.dst,x.allowedIps));return pe?ps.find(p=>p.sa===`${d.id}|wg|${wg.iface}|${pe.publicKey}`):undefined;}
   return ps.find(p=>p.kind==='ipsec'&&p.name===eg.name);}
  return undefined;}
 const spi=(s:string)=>'0x'+(hash(s)>>>0).toString(16).padStart(8,'0');
 /** Session/NAT table owner: an HA cluster with session pickup shares one table (it survives failover); otherwise per unit. */
 const nk=(d:Device)=>{const h=d.net?.ha as HaCfg|undefined;if(!h?.group)return d.id;const pick=h.sessionPickup??(h.vendor==='unifi'||(h.vendor==='panos'&&h.hbPorts.length>=2));return pick?`ha:${h.group}`:d.id;};
 type NatPool={name:string;start:string;end:string;mask:string};type NatDyn={acl:string;pool:string;overload?:boolean};
 /* FortiOS `config firewall ippool` used by the outbound policy (nat.overload.pool): its addresses are ARP-answered on the outside like an IOS pool */
 type OvlPool={name:string;start:string;end:string;type?:string};const ovlPoolOf=(d:Device):OvlPool|undefined=>{const p=(d.net?.nat?.overload as {pool?:OvlPool}|undefined)?.pool;return p&&isIp(p.start)?{...p,end:isIp(p.end)?p.end:p.start}:undefined;};
 const natPoolsOf=(d:Device):NatPool[]=>{const base=((d.net as {natPools?:NatPool[]}|undefined)?.natPools)??[];const o=ovlPoolOf(d);return o?[...base,{name:o.name,start:o.start,end:o.end,mask:'255.255.255.255'}]:base;};
 const natDynamicOf=(d:Device):NatDyn[]=>((d.net as {natDynamic?:NatDyn[]}|undefined)?.natDynamic)??[];
 /** the NAT block, present also when only rules / dynamic pools are configured (no overload or statics) */
 const natCfgOf=(d:Device):NonNullable<NonNullable<Device['net']>['nat']>|undefined=>d.net?.nat??(d.net?.natRules?.length||natDynamicOf(d).length?{}:undefined);
 /** IOS `ip nat inside source route-map RM interface X|pool P [overload]` / `… list ACL interface X`: the first rule whose
     route-map (match ip address ACL, match interface = the packet's exit interface) or ACL matches picks the translation —
     per-egress NAT for dual ISPs: when one provider is gone, routing leaves by the other and its rule translates */
 function natRulePick(d:Device,eg:L3If,own:L3If[],p:{src:string;dst:string;proto:Pkt['proto'];dport?:number}):{glob?:string;rule?:string}{
  const isIf=(i:L3If,n:string)=>[i.name,shortIf(i.name),i.port].some(x=>x&&x.toLowerCase()===n.toLowerCase());
  const aclOk=(names?:string[])=>!names?.length||names.some(a=>{const acl=d.net?.acls?.[a];return !!acl&&evalAcl(acl,{src:p.src,dst:p.dst,proto:p.proto,dport:p.dport}).permit;});
  for(const r of d.net?.natRules??[]){
   if(r.routeMap){const rm=d.net?.routeMaps?.[r.routeMap];if(!rm)continue;const e=[...rm].sort((a,z)=>a.seq-z.seq).find(x=>aclOk(x.matchAcl)&&(!x.matchInterface?.length||x.matchInterface.some(n=>isIf(eg,n))));if(!e||e.action==='deny')continue;}
   else if(r.acl&&!aclOk([r.acl]))continue;
   if(r.iface){const oi=own.find(i=>isIf(i,r.iface!)&&i.ip&&i.up);if(!oi)continue;return {glob:oi.ip,rule:r.routeMap??r.acl};}
   if(r.pool){const pl=natPoolsOf(d).find(x=>x.name===r.pool);if(!pl)continue;return {glob:pl.start,rule:r.routeMap??r.acl};}}
  return {};}
 /** Port forward (destination NAT) matching a packet that arrived on an outside interface. */
 const fwdMatch=(d:Device,inIf:L3If,pkt:Pkt)=>(d.net?.nat?.forwards??[]).find(f=>(f.proto==='both'||f.proto===pkt.proto)&&pkt.dport!==undefined&&pkt.dport>=f.outsidePort&&pkt.dport<=(f.outsidePortEnd??f.outsidePort)&&(f.outside?(f.outside===pkt.dst||f.outside===inIf.name||f.outside===inIf.port||shortIf(inIf.name)===f.outside):pkt.dst===inIf.ip));
 // ---------------------------------------------------------------- server load balancing (FortiGate VIP type server-load-balance)
 // a new connection to VIP:port is given a real server by the method; the session pins it (replies are translated back to
 // the VIP); servers failing the health monitor (reachability, and the service listening for tcp/http) are skipped
 const lbSess=new Map<string,{dev:string;lb:string;client:string;cport:number;server:string;sport:number;vip:string;vport:number;proto:string}>();
 const lbRR=new Map<string,number>();
 const lbOf=(d:Device):LoadBalancer[]=>d.net?.nat?.loadBalancers??[];
 const portApp=(p:number):AppName|undefined=>(Object.entries(PORT) as [AppName,[string,number]][]).find(([,v])=>v[1]===p)?.[0];
 const lbHealthMemo=new WeakMap<Ctx,Map<string,{up:boolean;why:string}>>();
 function lbHealth(c:Ctx,d:Device,lb:LoadBalancer,s:LoadBalancer['servers'][number]):{up:boolean;why:string}{let m=lbHealthMemo.get(c);if(!m){m=new Map();lbHealthMemo.set(c,m);}const k=`${d.id}|${lb.name}|${s.ip}|${s.port??''}`;const hit=m.get(k);if(hit)return hit;
  let r:{up:boolean;why:string};
  if(s.status==='disable')r={up:false,why:'disabled'};
  else{const reach=slaReach(c,d,s.ip);const mon=lb.monitor;
   if(!reach.ok)r={up:false,why:`${mon?`monitor ${mon.name??mon.type}`:'unreachable'}: ${reach.detail}`};
   else if(mon&&mon.type!=='ping'){const sv=[...c.ifs.values()].flat().find(i=>i.ip===s.ip&&i.up)?.dev;const port=mon.port??s.port??lb.port;const app=portApp(port);
    r=sv&&app&&!listening(sv,app)?{up:false,why:`monitor ${mon.name??mon.type}: ${s.ip}:${port} refuses the connection (no ${app.toUpperCase()} service)`}:{up:true,why:`monitor ${mon.name??mon.type} OK`};}
   else r={up:true,why:mon?`monitor ${mon.name??'ping'} OK`:'reachable'};}
  m.set(k,r);return r;}
 function lbPick(c:Ctx,d:Device,lb:LoadBalancer,client:string,cport:number):{server?:LoadBalancer['servers'][number];why:string}{
  const st=lb.servers.map(s=>({s,h:lbHealth(c,d,lb,s)}));let pool=st.filter(x=>x.h.up&&(x.s.status??'active')==='active');let standby=false;
  if(!pool.length){pool=st.filter(x=>x.h.up&&x.s.status==='standby');standby=true;}
  if(!pool.length)return {why:`no healthy real server (${st.map(x=>`${x.s.ip}: ${x.h.why}`).join('; ')})`};
  const down=st.filter(x=>!x.h.up).map(x=>x.s.ip);const note=(down.length?`; ${down.join(', ')} failed the health check`:'')+(standby?'; active servers down — standby in use':'');
  const key=`${d.id}|${lb.name}`;let pick=pool[0];
  if(lb.method==='round-robin'){const n=lbRR.get(key)??0;pick=pool[n%pool.length];lbRR.set(key,n+1);}
  else if(lb.method==='weighted'){const tot=pool.reduce((a,x)=>a+(x.s.weight??1),0);const n=(lbRR.get(key)??0)%tot;lbRR.set(key,(lbRR.get(key)??0)+1);let acc=0;for(const x of pool){acc+=x.s.weight??1;if(n<acc){pick=x;break;}}}
  else if(lb.method==='least-session'){const cnt=(ip:string)=>[...lbSess.values()].filter(x=>x.dev===d.id&&x.lb===lb.name&&x.server===ip).length;pick=[...pool].sort((a,b)=>cnt(a.s.ip)-cnt(b.s.ip))[0];}
  else if(lb.method==='source-ip'||lb.method==='static'){pick=pool[hash(client)%pool.length];}
  void cport;return {server:pick.s,why:`${pick.h.why}${note}`};}
 /** `diagnose firewall vip realserver list` / `get firewall vip`: real servers with health and the sessions each holds */
 function lbStatus(b:Board,id:string){const d=at(b,id);if(!d)return [];const c=ctxOf(b);return lbOf(d).map(lb=>({name:lb.name,vip:lb.vip,port:lb.port,proto:lb.proto,method:lb.method,servers:lb.servers.map(s=>{const h=lbHealth(c,d,lb,s);return {ip:s.ip,port:s.port??lb.port,weight:s.weight??1,status:s.status??'active',up:h.up,why:h.why,sessions:[...lbSess.values()].filter(x=>x.dev===d.id&&x.lb===lb.name&&x.server===s.ip).length};})}));}
 /** Route one IP packet hop by hop from `dev` until it is delivered, dropped, or provokes an ICMP error. */
 /* host firewall (net.hostFirewall): stateful per host — a connection the host made, or one a rule let in, keys its replies */
 const hostFwSess=new Set<string>();
 const hostFwCheck=(h:Device,dir:'in'|'out',p:Pkt):string|undefined=>{if(!isHostDev(h))return;const f=hostFwOf(h);if(!f)return;
  const remote=dir==='in'?p.src:p.dst,rport=dir==='in'?p.sport:p.dport,lport=dir==='in'?p.dport:p.sport;const key=`${h.id}|${p.proto}|${remote}|${rport??''}|${lport??''}`;
  if(p.proto==='icmp'){if(p.type!==8)return; /* echo replies and ICMP errors belong to a connection: related, always allowed */}
  else if(hostFwSess.has(key))return; /* established */
  const v=fwDecide(f,dir,{proto:p.proto,type:p.type,remote,port:dir==='in'?p.dport:p.dport});
  if(v.action==='deny')return `denied by ${fwName(h)} on ${h.name}: ${ruleText(v.by,dir,f)} — ${p.proto==='icmp'?'ICMP echo':`${p.proto.toUpperCase()} ${dir==='in'?p.dport:p.dport}`} ${dir==='in'?`from ${remote}`:`to ${remote}`}`;
  if(p.proto!=='icmp'){if(hostFwSess.size>5000)hostFwSess.clear();hostFwSess.add(key);}return;};
 function sendIp(c:Ctx,rec:Rec,dev:Device,pkt0:Pkt,warm=false):Out{
  let cur=dev,inIf:L3If|undefined,pkt={...pkt0},hops=0;
  const drop=(reason:string,extra:Partial<Out>={}):Out=>{rec.emit({device:cur.id,kind:pkt.kind,summary:`${icmpName(pkt)} ${pkt.src} → ${pkt.dst}`,layers:{in:ipLines(pkt),out:[]},headers:headers(pduOf(pkt)),action:'drop',reason});return {status:'dropped',pkt,dev:cur,reason,hops,...extra};};
  const icmpErr=(type:number,code:number,reason:string):Out=>{const src=pkt.vrfCtx&&inIf?.vrf!==pkt.vrfCtx?(ifsOf(c,cur).find(i=>i.vrf===pkt.vrfCtx&&i.ip&&i.up)?.ip??inIf?.ip):inIf?.ip; /* a labelled packet that expires at the egress PE is answered from the VRF */if(!src||(pkt.proto==='icmp'&&(pkt.type===3||pkt.type===11)))return drop(reason);
   // IOS default `ip icmp rate-limit unreachable 500`: at most one unreachable per 500 ms per router.
   if(type===3&&!isHostDev(cur)){const last=lastUnreach.get(cur.id);if(last!==undefined&&clock-last<500)return drop(reason+' (ICMP unreachable rate-limited)');lastUnreach.set(cur.id,clock);}
   return drop(reason,{err:{from:cur,pkt:{src,dst:pkt.src,ttl:255,proto:'icmp',type,code,size:56,seq:pkt.seq,kind:'ICMP',ident:pkt.ident,orig:{src:pkt.src,dst:pkt.dst,proto:pkt.proto,ident:pkt.ident,sport:pkt.sport,dport:pkt.dport}}}});};
  {const v=hostFwCheck(dev,'out',pkt);if(v)return drop(v);}
  for(let step=0;step<300;step++){
   if(!deviceOnline(cur))return drop(`${cur.name} is powered off`);
   const own=ifsOf(c,cur);
   // ---- MPLS: label switching by the LFIB (swap / penultimate-hop pop / untagged); the egress PE pops the VPN label into its VRF
   if(pkt.labels?.length&&!isHostDev(cur)){const L0=pkt.labels;const top=L0[0];const t=c.vpn?.lfib.get(cur.id);const e=t?.get(top);const stk=(l:number[])=>l.length?`[${l.join(', ')}]`:'(none)';
    if(!e)return drop(`MPLS: ${cur.name} has no LFIB entry for label ${top}${!t||!t.size?' — MPLS/LDP is not enabled on this router (mpls ip on its core interfaces)':' — no LDP binding for the FEC'}; labelled packet dropped`);
    if(e.kind==='vpn'){const restV=L0.slice(1);pkt={...pkt,labels:restV,vrfCtx:e.vrf};rec.emit({device:cur.id,kind:pkt.kind,summary:`MPLS pop VPN label ${top} → IP lookup in VRF ${e.vrf} for ${pkt.dst}`,layers:{in:[`MPLS label stack ${stk(L0)}`,...ipLines(pkt)],out:ipLines(pkt)},headers:headers(pduOf(pkt)),action:'forward'});
     if(restV.length)return drop(`MPLS: unexpected label ${restV[0]} under VPN label ${top}`);}
    else{if(pkt.ttl<=1){const back=inIf?.ip;const errPkt={src:back??'',dst:pkt.src,ttl:255,proto:'icmp' as const,type:11,code:0,size:56,seq:pkt.seq,kind:'ICMP' as PduKind,ident:pkt.ident,labels:[...L0],orig:{src:pkt.src,dst:pkt.dst,proto:pkt.proto,ident:pkt.ident,sport:pkt.sport,dport:pkt.dport}};
       /* RFC 3032 §2.3.2: the LSR builds the time-exceeded with the received label stack and switches it on down the LSP; the egress PE routes it back in the VRF */
       return back?drop(`TTL exceeded in the LSP at ${cur.name} (label ${top}) — ICMP time exceeded sent on along the LSP`,{err:{from:cur,pkt:errPkt as Pkt}}):drop('TTL exceeded in transit (MPLS)');}
     const rest=L0.slice(1);const out:number[]=e.outLabel==='pop'||e.outLabel==='aggregate'?rest:e.outLabel==='untagged'?[]:[e.outLabel,...rest];
     const eg=own.find(i=>i.name===e.iface);if(!eg||!eg.up)return drop(`MPLS: outgoing interface ${e.iface} for label ${top} is down`);
     rec.emit({device:cur.id,kind:pkt.kind,summary:e.outLabel==='pop'?`MPLS pop ${top} (penultimate hop for ${e.prefix}) → ${e.iface}`:e.outLabel==='untagged'?`MPLS untagged: label ${top} removed, ${e.prefix} has no downstream label → IP forward out ${e.iface}`:`MPLS swap ${top} → ${e.outLabel} → ${e.iface}`,layers:{in:[`MPLS label stack ${stk(L0)}`,...ipLines(pkt)],out:[`MPLS label stack ${stk(out)}`,...ipLines(pkt)]},headers:headers(pduOf(pkt)),action:'forward'});
     pkt={...pkt,labels:out,ttl:pkt.ttl-1};hops++;rec.t+=0.1;
     const nh=e.nextHop??pkt.dst;const ar=arpResolve(c,rec,eg,nh);if(!ar.mac)return drop(`ARP incomplete for MPLS next hop ${nh}`);
     const nxt=deliver(c,macStore(c),rec,eg,{src:eg.mac,dst:ar.mac,kind:pkt.kind,summary:`MPLS ${stk(out)} ${pkt.src} → ${pkt.dst}`,l3:ipLines(pkt),pdu:pduOf(pkt),size:pkt.size+28+4*out.length}).find(i=>i.mac===ar.mac);
     if(!nxt)return {status:'dropped',pkt,dev:cur,reason:'frame lost in the Layer 2 path',hops};cur=nxt.dev;inIf=nxt;rec.t+=0.02;continue;}}
   // asymmetric routing: the outbound packet took another path, so a stateful firewall sees replies with no session
   if(inIf&&cur.kind==='firewall'&&faultOn(c.b,'asymmetric-routing',cur.id)&&((pkt.proto==='icmp'&&pkt.type===0)||(pkt.proto==='tcp'&&(pkt as {flags?:string}).flags!=='SYN'&&ifExtra(inIf).nat==='outside')))return drop(`${cur.name}: no session for this reply (asymmetric routing — the request left by another path); TCP/ICMP out of state, denied`);
   if(inIf&&!isHostDev(cur)&&pkt.proto!=='icmp'&&pkt.dport!==undefined){const lb=lbOf(cur).find(l=>l.vip===pkt.dst&&l.proto===pkt.proto&&l.port===pkt.dport&&(!l.extIface||[inIf!.name,inIf!.port,shortIf(inIf!.name)].includes(l.extIface)));
    if(lb){const k=`${cur.id}|${pkt.proto}|${pkt.src}|${pkt.sport}|${lb.vip}|${lb.port}`;let ss=lbSess.get(k);
     if(!ss){const pk0=lbPick(c,cur,lb,pkt.src,pkt.sport??0);if(!pk0.server)return drop(`virtual server ${lb.name} (${lb.vip}:${lb.port}): ${pk0.why}`);ss={dev:cur.id,lb:lb.name,client:pkt.src,cport:pkt.sport??0,server:pk0.server.ip,sport:pk0.server.port??lb.port,vip:lb.vip,vport:lb.port,proto:pkt.proto};lbSess.set(k,ss);
      rec.emit({device:cur.id,kind:pkt.kind,summary:`virtual server ${lb.name}: ${lb.method} → ${ss.server}:${ss.sport} (${pk0.why})`,layers:{in:ipLines(pkt),out:ipLines(pkt)},headers:headers(pduOf(pkt)),action:'forward'});}
     natEvent(rec,cur,pkt,'dst',`${pkt.dst}:${pkt.dport}`,`${ss.server}:${ss.sport}`);pkt={...pkt,dst:ss.server,dport:ss.sport};}}
   if(inIf&&!isHostDev(cur)){
    const nat=natCfgOf(cur);
    // ICMP errors (TTL exceeded / unreachable) carry the original header: NAT matches and rewrites it via the embedded packet
    if(nat&&ifExtra(inIf).nat==='outside'&&pkt.proto==='icmp'&&(pkt.type===3||pkt.type===11)&&pkt.orig){const o=pkt.orig,st=nat.static?.find(x=>x.outside===pkt.dst),gp=o.proto==='icmp'?o.ident:o.sport;
     const e=st?undefined:(natTable.get(nk(cur))??[]).find(x=>x.insideGlobal===pkt.dst&&x.outsideGlobal===o.dst&&x.proto===o.proto&&(gp===undefined||x.globalPort===gp));const to=st?.inside??e?.insideLocal;
     if(to){natEvent(rec,cur,pkt,'dst',pkt.dst,to);const lp=e?.localPort;pkt={...pkt,dst:to,...(e&&o.proto==='icmp'?{ident:lp}:{}),orig:{...o,src:to,...(e?o.proto==='icmp'?{ident:lp}:{sport:lp}:{})}};}}
    else if(nat&&ifExtra(inIf).nat==='outside'&&pkt.proto!=='icmp'&&fwdMatch(cur,inIf,pkt)){const fw=fwdMatch(cur,inIf,pkt)!,ip0=pkt.dport!-fw.outsidePort,to=fw.inside,tp=(fw.insidePort??fw.outsidePort)+ip0;
     let t=natTable.get(nk(cur));if(!t)natTable.set(nk(cur),t=[]);if(!t.some(x=>x.kind==='fwd'&&x.insideLocal===to&&x.localPort===tp&&x.outsideGlobal===pkt.src&&x.proto===pkt.proto))t.push({kind:'fwd',proto:pkt.proto,insideLocal:to,insideGlobal:pkt.dst,outsideLocal:pkt.src,outsideGlobal:pkt.src,localPort:tp,globalPort:pkt.dport!});
     natEvent(rec,cur,pkt,'dst',`${pkt.dst}:${pkt.dport}`,`${to}:${tp}`);pkt={...pkt,dst:to,dport:tp};}
    else if(nat&&ifExtra(inIf).nat==='outside'){const st=nat.static?.find(x=>x.outside===pkt.dst),gp=pkt.proto==='icmp'?pkt.ident:pkt.dport,dyn=st?undefined:(natTable.get(nk(cur))??[]).find(e=>e.insideGlobal===pkt.dst&&e.outsideGlobal===pkt.src&&e.proto===pkt.proto&&(gp===undefined||e.globalPort===gp));
     const to=st?.inside??dyn?.insideLocal;if(to){natEvent(rec,cur,pkt,'dst',pkt.dst,to);pkt={...pkt,dst:to,...(dyn?pkt.proto==='icmp'?{ident:dyn.localPort}:{dport:dyn.localPort}:{})};}}
    const a=aclCheck(inIf,'in',{src:pkt.src,dst:pkt.dst,proto:pkt.proto,dport:pkt.dport});if(a.acl)hit(cur,a.acl,a.seq);
    const sAcl=a.acl?cur.net?.acls?.[a.acl]:undefined;
    if(sAcl?.stateful){const fp=JSON.stringify(sAcl.rules);if(a.permit&&!faultOn(c.b,'asymmetric-routing',cur.id))fwSess.set(`${nk(cur)}|${pkt.proto}|${pkt.src}|${pkt.dst}`,{dev:cur.id,proto:pkt.proto,src:pkt.src,dst:pkt.dst,sport:pkt.sport,dport:pkt.dport,ingress:inIf.name,t:clock,fp,acl:a.acl!});
     else{const rv=fwSess.get(`${nk(cur)}|${pkt.proto}|${pkt.dst}|${pkt.src}`),o=pkt.proto==='icmp'&&(pkt.type===3||pkt.type===11)?pkt.orig:undefined,rel=o?fwSess.get(`${nk(cur)}|${o.proto}|${o.src}|${o.dst}`):undefined;
      const isReply=!!rv&&(pkt.proto==='icmp'?pkt.type===0:pkt.proto==='tcp'?pkt.tcp?.flags!=='SYN'&&(rv.sport===undefined||pkt.dport===rv.sport):(rv.sport===undefined||pkt.dport===rv.sport)&&(rv.dport===undefined||pkt.sport===rv.dport));
      if(!((isReply&&(rv!.fp===''||rv!.fp===JSON.stringify(cur.net?.acls?.[rv!.acl]?.rules)))||rel))return icmpErr(3,13,a.reason!);}}
    else if(!a.permit)return icmpErr(3,13,a.reason!);
    /* permitted on an interface without a stateful zone ACL, on a firewall that has them: the connection still opens a session,
       so its return traffic (e.g. a VIP / load-balanced server's SYN-ACK entering a stateful DMZ zone) is matched to it */
    else if(!faultOn(c.b,'asymmetric-routing',cur.id)&&!(pkt.proto==='tcp'&&pkt.tcp?.flags&&pkt.tcp.flags!=='SYN'&&fwSess.has(`${nk(cur)}|${pkt.proto}|${pkt.dst}|${pkt.src}`))&&Object.values(cur.net?.acls??{}).some(x=>x.stateful))fwSess.set(`${nk(cur)}|${pkt.proto}|${pkt.src}|${pkt.dst}`,{dev:cur.id,proto:pkt.proto,src:pkt.src,dst:pkt.dst,sport:pkt.sport,dport:pkt.dport,ingress:inIf.name,t:clock,fp:'',acl:''});
   }
   // NAT loopback (hairpin): an inside host uses the public address of a forwarded service
   if(inIf&&!isHostDev(cur)&&cur.net?.nat?.hairpin&&ifExtra(inIf).nat==='inside'&&pkt.proto!=='icmp'){const outIf=own.find(i=>i.ip===pkt.dst&&ifExtra(i).nat==='outside');const fw=outIf?fwdMatch(cur,outIf,pkt):undefined;
    const hin=inIf;if(fw&&hin.ip){const tp=(fw.insidePort??fw.outsidePort)+(pkt.dport!-fw.outsidePort);let t=natTable.get(nk(cur));if(!t)natTable.set(nk(cur),t=[]);const prev=t.find(x=>x.kind==='hairpin'&&x.client===pkt.src&&x.clientPort===pkt.sport&&x.outsideGlobal===pkt.dst&&x.proto===pkt.proto&&x.insideLocal===fw.inside);let sp=prev?.globalPort??pkt.sport??1024;if(!prev)while(t.some(x=>x.kind==='hairpin'&&x.insideGlobal===hin.ip&&x.globalPort===sp))sp++; /* one translation per connection: later segments reuse it */
     if(!prev)t.push({kind:'hairpin',client:pkt.src,clientPort:pkt.sport,proto:pkt.proto,insideLocal:fw.inside,insideGlobal:hin.ip,outsideLocal:pkt.dst,outsideGlobal:pkt.dst,localPort:tp,globalPort:sp});
     const h0dst=pkt.dst;natEvent(rec,cur,pkt,'dst',`${pkt.dst}:${pkt.dport}`,`${fw.inside}:${tp} (hairpin, source ${hin.ip})`);pkt={...pkt,src:hin.ip,sport:sp,dst:fw.inside,dport:tp};
     /* the translated leg (firewall LAN address → server) is a session of its own: the server's reply re-enters the stateful zone ACL */if(Object.values(cur.net?.acls??{}).some(x=>x.stateful)){const pub=h0dst;for(const dd of [pkt.dst,pub])fwSess.set(`${nk(cur)}|${pkt.proto}|${pkt.src}|${dd}`,{dev:cur.id,proto:pkt.proto,src:pkt.src,dst:dd,sport:pkt.sport,dport:dd===pub?fw.outsidePort:pkt.dport,ingress:hin.name,t:clock,fp:'',acl:''});}}}
   // replies to a hairpinned connection: undo both translations
   if(inIf&&!isHostDev(cur)&&pkt.proto!=='icmp'){const h=(natTable.get(nk(cur))??[]).find(x=>x.kind==='hairpin'&&x.insideGlobal===pkt.dst&&x.globalPort===pkt.dport&&x.insideLocal===pkt.src&&x.proto===pkt.proto);
    if(h){natEvent(rec,cur,pkt,'src',`${pkt.src}:${pkt.sport}`,`${h.outsideGlobal}:${pkt.sport}`);const fw=(cur.net?.nat?.forwards??[]).find(f=>f.inside===h.insideLocal);pkt={...pkt,src:h.outsideGlobal,sport:fw?fw.outsidePort+(pkt.sport!-(fw.insidePort??fw.outsidePort)):pkt.sport,dst:h.client!,dport:h.clientPort};}}
   if((inIf&&!isHostDev(cur)&&pkt.proto==='icmp'&&ifExtra(inIf).nat==='outside'&&(cur.net?.nat?.forwards??[]).some(f=>f.outside===pkt.dst)&&!(cur.net?.nat?.static??[]).some(x=>x.outside===pkt.dst))|| /* a port-forward VIP maps only its ports: ICMP to the extip is answered by the firewall itself (when the policy let it in) */
      own.some(i=>i.ip===pkt.dst&&(i.up||!inIf)&&(!inIf||!(pkt.vrfCtx??inIf.vrf)||(i.vrf??'')===(pkt.vrfCtx??inIf.vrf)||isHostDev(cur)))||(isInternetNode(c,cur)&&sameNet(pkt.dst,PUB_NET,PUB_MASK))){if(inIf){const v=hostFwCheck(cur,'in',pkt);if(v)return drop(v);}rec.emit({device:cur.id,kind:pkt.kind,summary:`${icmpName(pkt)} ${pkt.src} → ${pkt.dst} received`,layers:{in:ipLines(pkt),out:[]},headers:headers(pduOf(pkt)),action:'receive'});return {status:'delivered',pkt,dev:cur,inIf,hops};}
   if(inIf){
    if(!isRouterDev(cur))return drop(isHostDev(cur)?'packet not addressed to this host (hosts do not route)':`${cur.name} is not routing (no ip routing)`);
    if(pkt.ttl<=1)return icmpErr(11,0,'TTL exceeded in transit');
    pkt={...pkt,ttl:pkt.ttl-1};hops++;rec.t+=0.12;
   }
   let eg:L3If|undefined,nh:string;
   if(isHostDev(cur)){
    eg=own.find(i=>i.ip&&i.mask&&sameNet(pkt.dst,i.ip,i.mask))??own[0];if(!eg?.ip&&!own.some(i=>i.ip))return drop('no IP address configured (static or DHCP lease)');
    const gw=hostAddressOf(cur).gateway;const hr=(cur.net?.hostExtra?.routes??[]).filter(r=>isIp(r.prefix)&&isIp(r.mask)&&sameNet(pkt.dst,r.prefix,r.mask)).sort((a,z)=>ip2n(z.mask)-ip2n(a.mask))[0];
    if(eg.ip&&eg.mask&&sameNet(pkt.dst,eg.ip,eg.mask))nh=pkt.dst;else if(hr){nh=hr.nextHop;eg=own.find(i=>i.ip&&i.mask&&sameNet(nh,i.ip,i.mask))??eg;}else if(isIp(gw)){nh=gw;eg=own.find(i=>i.ip&&i.mask&&sameNet(gw,i.ip,i.mask))??eg;}else return drop('no default gateway configured for an off-subnet destination');
    if(!eg.ip)return drop('no IP address configured (static or DHCP lease)');
    if(!eg.up)return drop(`${eg.name} link down (${eg.admin?'no carrier':'administratively down'})`);
   }else{
    const vrf=pkt.vrfCtx??inIf?.vrf??(cur===dev?own.find(i=>i.vrf&&i.ip===(pkt.src||pkt0.src))?.vrf:undefined); /* management VRF: own table, no leaking */
    // policy routing first: IOS route-map on the ingress interface, then SD-WAN service rules (forwarded traffic only)
    const st=!vrf&&inIf?steer(c,cur,inIf,{src:pkt.src||pkt0.src,dst:pkt.dst,proto:pkt.proto,dport:pkt.dport,sport:pkt.sport,dscp:(pkt as {dscp?:number}).dscp,bytes:pkt.size+28},(dv,o)=>c.tracks?.get(dv)?.get(String(o))?.up??false,true):undefined;
    if(st)rec.emit({device:cur.id,kind:pkt.kind,summary:`${icmpName(pkt)} ${pkt.src} → ${pkt.dst}: ${st.why}`,layers:{in:ipLines(pkt),out:ipLines(pkt)},headers:headers(pduOf(pkt)),action:'forward'});
    const r=st?.route??lookupRoute(c,cur,pkt.dst,pkt.src||pkt0.src,vrf);
    const pv=pkt.kind!=='IKE'?vpnFor(c,cur,pkt,r?own.find(i=>i.name===r.iface):undefined):undefined;
    if(pv){ // ---- encapsulate/encrypt into the tunnel, carry across the underlay, decapsulate at the peer
     const isGreOnly=Boolean((pv as {greOnly?:boolean}).greOnly);
     const label=pv.kind==='wireguard'?`WireGuard ${pv.name}`:isGreOnly?`GRE ${pv.name}`:`IPsec ${pv.name}`;
     if(pv.reason)return drop(`${label}: ${pv.kind==='wireguard'?'no handshake':isGreOnly?'tunnel down':'no security association'} — ${pv.reason}`);
     if(!pkt.src){const ti=r?own.find(i=>i.name===r.iface):undefined;pkt={...pkt,src:(ti?.ip??own.find(i=>i.ip&&i.up&&i.kind!=='loop')?.ip)??''};}
     const len=pkt.size+28;
     if(len>pv.mtu){if(pkt.df){if(!inIf)return drop(`Packet needs to be fragmented but DF set (${len} bytes > tunnel MTU ${pv.mtu} on ${pv.name})`,{localDf:pv.mtu});return icmpErr(3,4,`fragmentation needed and DF set: ${len} bytes > tunnel MTU ${pv.mtu} on ${pv.name} (+${pv.overhead} B encapsulation)`);}
      rec.emit({device:cur.id,kind:pkt.kind,summary:`${len}-byte packet fragmented before tunnel encapsulation (tunnel MTU ${pv.mtu})`,layers:{in:ipLines(pkt),out:ipLines(pkt)},headers:headers(pduOf(pkt)),action:'forward'});}
     const outer:Pkt={src:pv.outerSrc!,dst:pv.outerDst!,ttl:64,proto:'udp',type:0,code:0,size:Math.min(len,pv.mtu)+pv.overhead-28,seq:pkt.seq,kind:pv.kind==='wireguard'?'WireGuard':isGreOnly?'ICMP':'ESP',label:`${label}: ${pkt.src} → ${pkt.dst} ${isGreOnly?'encapsulated':'encrypted'}`,sport:pv.port,dport:pv.port,df:true} as Pkt;
     rec.emit({device:cur.id,kind:pkt.kind,summary:`${icmpName(pkt)} ${pkt.src} → ${pkt.dst} ${isGreOnly?'encapsulated into':'encrypted into'} ${label} (outer ${pv.outerSrc} → ${pv.outerDst}${isGreOnly?', IP proto 47 GRE':`, UDP ${outer.dport}${pv.natT?' NAT-T':''}`}, +${pv.overhead} B)`,layers:{in:ipLines(pkt),out:[isGreOnly?'Layer 3.5: GRE (IP protocol 47)':`Layer 4: UDP ${outer.dport} (${pv.kind==='wireguard'?'WireGuard transport data':'ESP'})`,`Layer 3: outer IP ${pv.outerSrc} → ${pv.outerDst}`]},headers:headers(pduOf(pkt)),action:'forward'});
     const st=saStats.get(pv.sa)??{enc:0,dec:0,bEnc:0,bDec:0};st.enc++;st.bEnc+=outer.size+28;st.up??=clock;saStats.set(pv.sa,st);
     const o=sendIp(c,rec,cur,outer,true);
     if(o.status!=='delivered'||o.dev?.id!==pv.peer?.id)return drop(`${label}: ${isGreOnly?'GRE':'encrypted'} packet lost in the underlay (${o.reason??'not delivered to the peer'})`);
     if(!pv.allowIn(pkt.src))return {...drop(`${label}: ${pv.peer!.name} drops the packet — source ${pkt.src} is outside the peer's allowed networks`),dev:pv.peer};
     {const pt=ipsecOf(pv.peer!).find(x=>pv.peerSa?.endsWith('|'+x.name)) as (IpsecTunnel&{aclIn?:string})|undefined;const acl=pt?.aclIn?pv.peer!.net?.acls?.[pt.aclIn]:undefined; /* zone policy on the tunnel interface (FortiOS/PAN-OS) */
      if(acl&&!evalAcl(acl,{src:pkt.src,dst:pkt.dst,proto:pkt.proto,dport:pkt.dport}).permit)return {...drop(`${label}: packet denied by ${pt!.aclIn} on ${pv.peer!.name} (tunnel zone policy)`),dev:pv.peer};}
     if(pv.peerSa){const ps=saStats.get(pv.peerSa)??{enc:0,dec:0,bEnc:0,bDec:0};ps.dec++;ps.bDec+=outer.size+28;ps.up??=clock;saStats.set(pv.peerSa,ps);}
     cur=pv.peer!;inIf=(c.ifs.get(cur.id)??[]).find(i=>i.kind==='tun'&&i.name===pv.peerIfName)??{key:`${cur.id}|vpn:${pv.name}`,dev:cur,name:`${pv.kind==='wireguard'?'wg':isGreOnly?'GRE':'IPsec'} ${pv.name}`,kind:'tun',mac:'',up:true,admin:true,speed:1000,method:'manual'};
     rec.emit({device:cur.id,kind:pkt.kind,summary:`${icmpName(pkt)} ${pkt.src} → ${pkt.dst} ${isGreOnly?'decapsulated':'decrypted'} from ${label}`,layers:{in:ipLines(pkt),out:[]},headers:headers(pduOf(pkt)),action:'forward'});
     hops+=o.hops;continue;}
    if(!r)return icmpErr(3,0,`no route to ${pkt.dst} in the ${vrf?`VRF ${vrf} `:''}routing table`);
    if(pkt.vrfCtx)pkt={...pkt,vrfCtx:undefined};
    {const m=(r as {mpls?:{labels:number[];pe?:string;vpnLabel?:number;broken?:string}}).mpls; /* L3VPN ingress PE: push [transport, VPN] */
     if(m){const lab=m.broken?[m.vpnLabel!]:m.labels;pkt={...pkt,labels:lab};rec.emit({device:cur.id,kind:pkt.kind,summary:`MPLS push [${lab.join(', ')}] — VRF ${vrf} route ${r.prefix}/${maskLen(r.mask)} via PE ${at(c.b,m.pe??'')?.name??r.nextHop} (${lab.length>1?`transport ${lab[0]}, VPN ${lab[lab.length-1]}`:m.broken?`VPN label only — ${m.broken}`:`VPN ${lab[0]}, PE is the next hop (implicit-null)`})`,layers:{in:ipLines(pkt),out:[`MPLS label stack [${lab.join(', ')}]`,...ipLines(pkt)]},headers:headers(pduOf(pkt)),action:'forward'});}}
    eg=own.find(i=>i.name===r.iface);if(!eg||!eg.up||!eg.ip)return drop(`egress interface ${r.iface} is down`);
    if(eg.kind==='loop')return drop(`${pkt.dst} is not reachable out of ${eg.name} (loopback)`);
    nh=r.via??r.nextHop??pkt.dst;
   }
   if(!pkt.src)pkt.src=eg.ip!;
   let egMtu=1500;{ // MTU: L3 packet length = payload + IP/ICMP headers; DF set → drop / ICMP frag-needed, else fragment
    const mtu=ifMtu(eg),len=pkt.size+28;egMtu=mtu;
    if(len>mtu){if(pkt.df){if(!inIf)return drop(`Packet needs to be fragmented but DF set (${len} bytes > MTU ${mtu} on ${eg.name})`,{localDf:mtu});
      if(!isHostDev(cur)&&faultOn(c.b,'mtu-blackhole',cur.id))return drop(`packet of ${len} bytes > MTU ${mtu} with DF set dropped; ICMP 'fragmentation needed' is filtered (PMTUD black hole)`);
      if(!isHostDev(cur))return icmpErr(3,4,`fragmentation needed and DF set: ${len} bytes > MTU ${mtu} on ${eg.name}`);}
     else rec.emit({device:cur.id,kind:pkt.kind,summary:`IP packet of ${len} bytes fragmented into ${Math.ceil((len-20)/(mtu-20))} fragments for MTU ${mtu} on ${eg.name}`,layers:{in:ipLines(pkt),out:ipLines(pkt)},headers:headers(pduOf(pkt)),action:'forward'});}}
   if(inIf&&cur.kind==='firewall'){ // connection table capacity (maxSessions)
    const lim=limitsOf(cur).maxSessions;if(lim){let t=conns.get(cur.id);if(!t)conns.set(cur.id,t=new Map());for(const [k,ts] of t)if(clock-ts>30000)t.delete(k);
     const port=pkt.proto==='icmp'?pkt.ident:pkt.proto==='tcp'||pkt.proto==='udp'?(pkt.sport??0)+(pkt.dport??0):0,key=`${pkt.proto}|${[pkt.src,pkt.dst].sort().join('|')}|${port}`;
     if(!t.has(key)&&t.size>=lim){if(connFullLogged.get(cur.id)!==clock){connFullLogged.set(cur.id,clock);log(cur.id,`%ASA-3-201011: Connection limit exceeded ${t.size}/${lim} for input packet from ${pkt.src} to ${pkt.dst} on interface ${inIf.name}`);}return drop(`connection limit exceeded (${t.size}/${lim} sessions on ${cur.name})`);}
     t.set(key,clock);}}
   if(!inIf&&!faultOn(c.b,'asymmetric-routing',cur.id)&&Object.values(cur.net?.acls??{}).some(x=>x.stateful))fwSess.set(`${nk(cur)}|${pkt.proto}|${pkt.src}|${pkt.dst}`,{dev:cur.id,proto:pkt.proto,src:pkt.src,dst:pkt.dst,sport:pkt.sport,dport:pkt.dport,ingress:'local',t:clock,fp:'',acl:''});
   if(!isHostDev(cur)&&pkt.proto!=='icmp'&&lbOf(cur).length){const ss=[...lbSess.values()].find(x=>x.dev===cur.id&&x.server===pkt.src&&x.sport===pkt.sport&&x.client===pkt.dst&&x.cport===pkt.dport&&x.proto===pkt.proto);
    if(ss){natEvent(rec,cur,pkt,'src',`${pkt.src}:${pkt.sport}`,`${ss.vip}:${ss.vport}`);pkt={...pkt,src:ss.vip,sport:ss.vport};}}
   if(!isHostDev(cur)){
    const nat=natCfgOf(cur);
    if(nat&&inIf&&ifExtra(inIf).nat==='inside'&&ifExtra(eg).nat==='outside'){
     const rv=pkt.proto!=='icmp'?(natTable.get(nk(cur))??[]).find(x=>x.kind==='fwd'&&x.insideLocal===pkt.src&&x.localPort===pkt.sport&&x.outsideGlobal===pkt.dst&&x.proto===pkt.proto):undefined;
     if(rv){natEvent(rec,cur,pkt,'src',`${pkt.src}:${pkt.sport}`,`${rv.insideGlobal}:${rv.globalPort}`);pkt={...pkt,src:rv.insideGlobal,sport:rv.globalPort};}
     const st=rv?undefined:nat.static?.find(x=>x.inside===pkt.src);let glob=rv?undefined:st?.outside;
     // dynamic pool NAT (ip nat inside source list ACL pool NAME [overload])
     if(!rv&&!glob&&!cur.net?.natRules?.length&&!nat.overload||(!rv&&!glob&&nat.overload&&!evalAcl(cur.net?.acls?.[nat.overload.acl]??{type:'standard',rules:[]} as never,{src:pkt.src,dst:pkt.dst,proto:pkt.proto}).permit)){
      for(const dn of natDynamicOf(cur)){const acl=cur.net?.acls?.[dn.acl];const pl=natPoolsOf(cur).find(p=>p.name===dn.pool);if(!acl||!pl||!evalAcl(acl,{src:pkt.src,dst:pkt.dst,proto:pkt.proto}).permit)continue;
       let t=natTable.get(nk(cur));if(!t)natTable.set(nk(cur),t=[]);const lp=(pkt.proto==='icmp'?pkt.ident:pkt.sport)??hash(pkt.src+pkt.dst)%65536;
       if(dn.overload){glob=pl.start;break;}
       const mine=t.find(x=>x.kind==='pool'&&x.insideLocal===pkt.src);let g=mine?.insideGlobal;
       if(!g){const used=new Set(t.filter(x=>x.kind==='pool').map(x=>x.insideGlobal));for(let n=ip2n(pl.start);n<=ip2n(pl.end);n++){const a=n2ip(n);if(!used.has(a)){g=a;break;}}}
       if(!g){log(cur.id,`%IOSXE-6-PLATFORM: NAT pool ${pl.name} exhausted — no free address for ${pkt.src}`);return drop(`NAT pool ${pl.name} exhausted (${ip2n(pl.end)-ip2n(pl.start)+1} addresses all in use) — ${pkt.src} cannot be translated`);}
       if(!t.some(x=>x.kind==='pool'&&x.insideLocal===pkt.src&&x.outsideGlobal===pkt.dst&&x.proto===pkt.proto&&x.localPort===lp))t.push({kind:'pool',proto:pkt.proto,insideLocal:pkt.src,insideGlobal:g,outsideLocal:pkt.dst,outsideGlobal:pkt.dst,localPort:lp,globalPort:lp});
       natEvent(rec,cur,pkt,'src',pkt.src,g);pkt={...pkt,src:g};break;}}
     if(!rv&&!glob&&!st&&cur.net?.natRules?.length){const pk=natRulePick(cur,eg,own,{src:pkt.src,dst:pkt.dst,proto:pkt.proto,dport:pkt.dport});if(pk.glob)glob=pk.glob;}
     if(!glob&&nat.overload){const acl=cur.net?.acls?.[nat.overload.acl];if(acl&&evalAcl(acl,{src:pkt.src,dst:pkt.dst,proto:pkt.proto}).permit){const oi=own.find(i=>i.name===nat.overload!.iface||shortIf(i.name)===nat.overload!.iface||i.port===nat.overload!.iface)??eg;glob=oi.ip;
       /* FortiOS IP pool: SNAT to the pool — overload / fixed-port-range / port-block-allocation share its first address (PAT);
          one-to-one gives each inside host its own address (exhausted → dropped) */
       const op=ovlPoolOf(cur);if(op){if(op.type==='one-to-one'){let t=natTable.get(nk(cur));if(!t)natTable.set(nk(cur),t=[]);const tt=t;const mine=tt.find(x=>x.kind==='pool'&&x.insideLocal===pkt.src&&ip2n(x.insideGlobal)>=ip2n(op.start)&&ip2n(x.insideGlobal)<=ip2n(op.end));let g=mine?.insideGlobal;
         if(!g){const used=new Set(tt.filter(x=>x.kind==='pool').map(x=>x.insideGlobal));for(let n=ip2n(op.start);n<=ip2n(op.end);n++){const a=n2ip(n);if(!used.has(a)){g=a;break;}}}
         if(!g)return drop(`IP pool ${op.name} exhausted (one-to-one: ${ip2n(op.end)-ip2n(op.start)+1} addresses all in use) — ${pkt.src} cannot be translated`);
         const lp=(pkt.proto==='icmp'?pkt.ident:pkt.sport)??hash(pkt.src+pkt.dst)%65536;if(!tt.some(x=>x.kind==='pool'&&x.insideLocal===pkt.src&&x.outsideGlobal===pkt.dst&&x.proto===pkt.proto&&x.localPort===lp))tt.push({kind:'pool',proto:pkt.proto,insideLocal:pkt.src,insideGlobal:g,outsideLocal:pkt.dst,outsideGlobal:pkt.dst,localPort:lp,globalPort:lp});
         natEvent(rec,cur,pkt,'src',pkt.src,g);pkt={...pkt,src:g};glob=undefined;}
        else glob=op.start;}}}
     if(glob){let port:number|undefined;if(!st){let t=natTable.get(nk(cur));if(!t)natTable.set(nk(cur),t=[]);const lp=(pkt.proto==='icmp'?pkt.ident:pkt.sport)??hash(pkt.src+pkt.dst)%65536;
       // PAT: keep the inside port when it is free on the global address, else allocate the next free one
       let e=t.find(x=>x.insideLocal===pkt.src&&x.localPort===lp&&x.outsideGlobal===pkt.dst&&x.proto===pkt.proto&&x.insideGlobal===glob);
       if(!e&&faultOn(c.b,'nat-exhaustion',cur.id))return drop(`NAT: no free PAT port on ${cur.name} (pool exhausted) — new translation refused`);
       if(!e){let gp=lp;while(t.some(x=>x.insideGlobal===glob&&x.globalPort===gp&&x.proto===pkt.proto))gp=gp>=65535?1024:gp+1;e={proto:pkt.proto,insideLocal:pkt.src,insideGlobal:glob,outsideLocal:pkt.dst,outsideGlobal:pkt.dst,localPort:lp,globalPort:gp};t.push(e);}port=e.globalPort;}
      natEvent(rec,cur,pkt,'src',pkt.src,glob);pkt={...pkt,src:glob,...(port!==undefined?pkt.proto==='icmp'?{ident:port}:{sport:port}:{})};}}
    const a=aclCheck(eg,'out',{src:pkt.src,dst:pkt.dst,proto:pkt.proto,dport:pkt.dport});if(a.acl)hit(cur,a.acl,a.seq);
    if(!a.permit)return inIf?icmpErr(3,13,a.reason!):drop(a.reason!);
   }
   if(eg.mask!=='255.255.255.254'&&eg.mask!=='255.255.255.255'&&nh===broadcastOf(eg.ip!,eg.mask!))return drop('directed broadcast not forwarded');
   const ar=arpResolve(c,rec,eg,nh);
   if(!ar.mac){if(isHostDev(cur))return drop(`ARP timeout: ${nh} did not answer`,{hostArp:true});return inIf?icmpErr(3,1,`ARP incomplete for next hop ${nh}`):drop(`ARP incomplete for next hop ${nh}`);}
   if(ar.fresh&&!isHostDev(cur)&&!warm&&!/^Se/.test(eg.port??'')&&!eg.pppPeer&&['ios','nxos','ftd'].includes(flavorOf(cur) as string))return drop(`ARP for ${nh} was unresolved: packet dropped while ARP completes (IOS behaviour)`); /* Linux-based NOSes (EOS, Junos, Cumulus, SONiC, FBOSS, FortiOS, PAN-OS) queue the packet until ARP resolves */
   {const q=qosHit(cur,eg,'out',pkt);if(q)return drop(q);} /* MQC on the egress interface: count, police */
   const f={src:eg.mac,dst:ar.mac,kind:pkt.kind,summary:`${icmpName(pkt)} ${pkt.src} → ${pkt.dst} TTL ${pkt.ttl}`,l3:ipLines(pkt),pdu:pduOf(pkt),size:pkt.df?pkt.size+28:Math.min(pkt.size+28,egMtu)};
   const nxt=deliver(c,macStore(c),rec,eg,f).find(i=>i.mac===ar.mac);
   if(!nxt)return {status:'dropped',pkt,dev:cur,reason:'frame lost in the Layer 2 path',hops};
   {const im=isHostDev(nxt.dev)?ifMtu(nxt):Math.min(limitsOf(nxt.dev).jumboMtu??9216,9216),len=f.size??pkt.size+28;if(len>im){ /* hosts receive up to their NIC MTU (MRU = MTU); routers accept up to the hardware maximum whatever `ip mtu` says (IOS-XE) — `mtu` limits what they send */rec.emit({device:nxt.dev.id,kind:pkt.kind,summary:`${len}-byte packet exceeds the MTU ${im} of ${nxt.name}: received as a giant and dropped`,layers:{in:ipLines(pkt),out:[]},headers:headers(pduOf(pkt)),action:'drop',reason:`MTU mismatch: ${len} bytes > ${im} on ${nxt.dev.name} ${nxt.name} (input giant — no ICMP is sent)`});
     return {status:'dropped',pkt,dev:nxt.dev,reason:`MTU mismatch: ${len}-byte packet dropped as a giant on ${nxt.dev.name} ${nxt.name} (MTU ${im})`,hops};}} /* ingress MTU: a frame larger than the receiving interface's MTU is an input error (giant), silently dropped */
   {const q=qosHit(nxt.dev,nxt,'in',pkt);if(q)return {status:'dropped',pkt,dev:nxt.dev,reason:q,hops};}
   cur=nxt.dev;inIf=nxt;rec.t+=0.02;
  }
  return drop('hop limit exceeded');
 }

 const logFlaps=(rec:Rec)=>{for(const e of rec.events)if(/MACFLAP/.test(e.summary))log(e.device,e.summary);};
 const jitter=(...k:(string|number)[])=>(hash(k.join('|'))%9)*0.011;
 function srcFor(c:Ctx,d:Device,source?:string):string|undefined{if(!source)return;const i=ifsOf(c,d).find(x=>x.ip&&(x.ip===source||x.name.toLowerCase()===source.toLowerCase()||shortIf(x.name).toLowerCase()===source.toLowerCase()||x.port===source));return i?.ip;}

 /** One probe: send, let the destination answer, carry any ICMP error back. */
 function probe(c:Ctx,rec:Rec,d:Device,dst:string,ttl:number,seq:number,size:number,src?:string,df=false):{mtu?:number;kind:'reply'|'ttl'|'unreach'|'hostArp'|'timeout'|'fail'|'localDf';from?:string;rtt:number;ttl?:number;code?:number;reason?:string}{
  const t0=rec.t,o=sendIp(c,rec,d,{src:src??'',dst,ttl,proto:'icmp',type:8,code:0,size,seq,kind:'ICMP',ident:hash(d.id)%65536,df});
  if(o.localDf)return {kind:'localDf',rtt:0,mtu:o.localDf,reason:o.reason};
  // IOS drops only the first echo while ARP resolves; the ARP requests every later hop sends for that packet's
  // successors complete in the same window, so warm the rest of the path (both directions) silently.
  if(o.status!=='delivered'&&/while ARP completes/.test(o.reason??'')){const w=new Rec(),f=sendIp(c,w,d,{src:src??'',dst,ttl:255,proto:'icmp',type:8,code:0,size,seq,kind:'ICMP',ident:hash(d.id)%65536,df},true);
   if(f.status==='delivered'&&f.dev&&f.dev.id!==d.id)sendIp(c,w,f.dev,{src:dst,dst:f.pkt.src,ttl:255,proto:'icmp',type:0,code:0,size,seq,kind:'ICMP',ident:f.pkt.ident},true);}
  if(o.status==='delivered'&&o.dev){
   if(o.dev.id===d.id)return {kind:'reply',from:dst,rtt:rec.t-t0+0.02,ttl};
   rec.t+=0.06;const r=sendIp(c,rec,o.dev,{src:dst,dst:o.pkt.src,ttl:initTtl(o.dev),proto:'icmp',type:0,code:0,size,seq,kind:'ICMP',ident:o.pkt.ident});
   if(r.status==='delivered'&&r.dev?.id===d.id)return {kind:'reply',from:dst,rtt:rec.t-t0+0.06+jitter(d.id,dst,seq),ttl:r.pkt.ttl};
   return {kind:'timeout',rtt:0,reason:r.reason};
  }
  if(o.err){const e=sendIp(c,rec,o.err.from,o.err.pkt);if(e.status==='delivered'&&e.dev?.id===d.id)return {kind:o.err.pkt.type===11?'ttl':'unreach',...(o.err.pkt.code===4?{mtu:Number(/MTU (\d+)/.exec(o.reason??'')?.[1]??1500)}:{}),from:o.err.pkt.src,code:o.err.pkt.code,ttl:e.pkt.ttl,rtt:rec.t-t0+jitter(d.id,dst,seq),reason:o.reason};}
  if(o.hostArp)return {kind:'hostArp',rtt:0,reason:o.reason};
  if(o.dev?.id===d.id&&o.hops===0&&/no IP address|link down|no default gateway/.test(o.reason??''))return {kind:'fail',rtt:0,reason:o.reason};
  return {kind:'timeout',rtt:0,reason:o.reason};
 }

 const resolveIn=(b:Board,n:string):string|undefined=>{if(isIp(n))return n;const q=String(n).trim().toLowerCase(),d=b.devices.find(x=>x.name.toLowerCase()===q||x.name.toLowerCase().replace(/\s+/g,'-')===q||x.id===n);if(!d)return;
  const c=buildCtx(b),list=ifsOf(c,d);return (list.find(i=>i.ip&&i.up)??list.find(i=>i.ip))?.ip;};

 const nd6:Nd6Cache=new Map();
 /** IPv6: ping / traceroute over the IPv6 model (NDP, RA/SLAAC, DHCPv6, OSPFv3/RIPng/EIGRPv6, IPv6 ACLs) */
 function ping6x(b:Board,from:string,target:string,count:number):SimResult{const c=ctxOf(b),rec=new Rec();const r=ping6(c,macStore(c),rec,nd6,from,target,count);
  return {events:r.events,ok:r.replies.some(x=>x.type==='echo-reply'),output:r.output,replies:r.replies.map(x=>({seq:x.seq,from:x.from,type:x.type==='unreachable-net'?'unreachable-net':x.type==='unreachable-host'?'unreachable-host':x.type,...(x.type==='echo-reply'?{ttl:64-(x.hops??0),rtt:1}:{})}))};}
 function routes6(b:Board,id:string){return v6Of(ctxOf(b)).rib.get(id)??[];}
 function nd6Table(b:Board,id:string){ctxOf(b);return [...(nd6.get(id)??new Map()).entries()].map(([addr,e])=>({addr,...e}));}
 function ipv6Brief(b:Board,id:string){const m=v6Of(ctxOf(b));return (m.ifs.get(id)??[]).map(v=>({iface:v.name,up:v.up,status:v.l3.admin?(v.up?'up':'down'):'administratively down',addrs:v.addrs.map(a=>({...a}))}));}
 function hostAddress6(b:Board,id:string){const m=v6Of(ctxOf(b));const h=m.hosts.get(id);const v=(m.ifs.get(id)??[])[0];return {mode:h?.mode??'off',addrs:(v?.addrs??[]).map(a=>({...a})),...(h?.gateway?{gateway:h.gateway}:{}),...(h?.dns?{dns:h.dns}:{}),...(h?.ra?{ra:{router:h.ra.router,managed:h.ra.managed,other:h.ra.other,prefixes:h.ra.prefixes}}:{}),...(h?.dhcp?{dhcp:h.dhcp}:{})};}
 function ospfv3Neighbors(b:Board,id:string){return v6Of(ctxOf(b)).ospf.get(id)??[];}
 function ipv6Problems(b:Board,id?:string){const p=v6Of(ctxOf(b)).problems;return id?p.filter(x=>x.dev===id).map(x=>x.msg):p.map(x=>x.msg);}
 let lastWhy:string|undefined;
 function ping(b:Board,from:string,target:string,opts:{count?:number;size?:number;source?:string;df?:boolean;vrf?:string;ttl?:number}={}):SimResult{
  if(isV6(target))return ping6x(b,from,target,opts.count??(at(b,from)?.kind==='workstation'?4:5));
  clock+=1000;const d=at(b,from),rec=new Rec();
  if(!d)return {events:[],ok:false,output:['% Unknown device']};
  const st=styleOf(d),ip=resolveIn(b,target);
  if(!deviceOnline(d))return {events:[],ok:false,output:[`${d.name} is powered off.`]};
  if(!ip)return {events:[],ok:false,output:[st==='win'?`Ping request could not find host ${target}. Please check the name and try again.`:st==='linux'?`ping: ${target}: Name or service not known`:'% Unrecognized host or address, or protocol not running.']};
  const c=ctxOf(b),count=Math.max(1,Math.min(opts.count??(st==='ios'?5:4),100)),size=opts.size??(st==='win'?32:st==='linux'?56:100),payload=st==='win'||st==='linux'?size:Math.max(8,size-28); /* Windows -l / Linux -s give the ICMP payload; IOS-style `size` is the whole datagram (IP + ICMP headers included) */
  const src=opts.vrf?(ifsOf(c,d).find(i=>i.vrf===opts.vrf&&i.ip)?.ip??''):srcFor(c,d,opts.source);if(opts.vrf&&!src)return {events:[],ok:false,output:[`% VRF ${opts.vrf} has no usable interface (configure the management port address)`]};const out:string[]=[],named=!isIp(target);
  if(st==='win')out.push('',`Pinging ${named?`${target} [${ip}]`:ip} with ${size} bytes of data:`);
  else if(st==='linux')out.push(`PING ${named?target:ip} (${ip}) ${size}(${size+28}) bytes of data.`);
  else out.push('Type escape sequence to abort.',`Sending ${count}, ${size}-byte ICMP Echos to ${ip}, timeout is 2 seconds:`);
  const rtts:number[]=[],replies:PingReply[]=[];let marks='',received=0,errors=0;
  for(let s=1;s<=count;s++){
   if(s>1){const gap=st==='ios'?300:1000;clock+=gap;rec.t=Math.max(rec.t,(s-1)*gap);}
   if(s===1)lastWhy=undefined;
   const ev0=rec.events.length;let p=probe(c,rec,d,ip,opts.ttl??initTtl(d),s,payload,src,!!opts.df);
   // failover in progress (rt.fail): until the backup's timer fires (hold time, dead interval, heartbeat) it does not forward for the failed unit
   {const w=outages.find(o=>clock>=o.start&&clock<o.end);if(w&&p.kind!=='timeout'){const via=rec.events.slice(ev0).find(e=>w.backups.has(e.device));if(via){rec.emit({device:via.device,kind:'ICMP',summary:`echo ${s} lost: failover in progress`,layers:{in:[],out:[]},action:'drop',reason:`${w.why} — ${Math.ceil((w.end-clock)/1000)} s until takeover`});p={kind:'timeout',rtt:0,reason:w.why} as typeof p;}}}
   if(p.kind!=='reply'&&(p as {reason?:string}).reason)lastWhy=(p as {reason?:string}).reason;
   if(p.kind==='localDf'){replies.push({seq:s,from:'',type:'frag-needed'});marks+='M';if(st==='win')out.push('Packet needs to be fragmented but DF set.');else if(st==='linux')out.push(`ping: local error: message too long, mtu=${p.mtu}`);continue;}
   if(p.kind==='unreach'&&p.code===4){errors++;replies.push({seq:s,from:p.from!,type:'frag-needed',ttl:p.ttl});marks+='M';if(st==='win')out.push('Packet needs to be fragmented but DF set.');else if(st==='linux')out.push(`From ${p.from} icmp_seq=${s} Frag needed and DF set (mtu = ${p.mtu})`);continue;}
   replies.push(p.kind==='reply'?{seq:s,from:ip,type:'echo-reply',ttl:p.ttl,rtt:round3(p.rtt)}:p.kind==='ttl'?{seq:s,from:p.from!,type:'ttl-exceeded',ttl:p.ttl,rtt:round3(p.rtt)}:p.kind==='unreach'?{seq:s,from:p.from!,type:p.code===1?'unreachable-host':p.code===3?'unreachable-port':p.code===13?'admin-prohibited':'unreachable-net',ttl:p.ttl,rtt:round3(p.rtt)}:p.kind==='hostArp'?{seq:s,from:ifsOf(c,d)[0]?.ip??'',type:'unreachable-host'}:{seq:s,from:'',type:'timeout'});
   if(p.kind==='reply'){rtts.push(p.rtt);received++;marks+='!';
    if(st==='win')out.push(`Reply from ${ip}: bytes=${size} time${p.rtt<1?'<1ms':`=${Math.round(p.rtt)}ms`} TTL=${p.ttl}`);
    else if(st==='linux')out.push(`${size+8} bytes from ${ip}: icmp_seq=${s} ttl=${p.ttl} time=${p.rtt.toFixed(p.rtt<10?2:1)} ms`);}
   else if(p.kind==='ttl'||p.kind==='unreach'){errors++;marks+=p.kind==='ttl'?'&':'U';const msg=p.kind==='ttl'?'TTL expired in transit.':p.code===1?'Destination host unreachable.':p.code===13?'Communication administratively prohibited.':'Destination net unreachable.';
    if(st==='win'){received++;out.push(`Reply from ${p.from}: ${msg}`);}else if(st==='linux')out.push(`From ${p.from} icmp_seq=${s} ${p.kind==='ttl'?'Time to live exceeded':p.code===1?'Destination Host Unreachable':p.code===13?'Packet filtered':'Destination Net Unreachable'}`);}
   else if(p.kind==='hostArp'){errors++;marks+='.';const me=ifsOf(c,d)[0]?.ip;if(st==='win'){received++;out.push(`Reply from ${me}: Destination host unreachable.`);}else if(st==='linux')out.push(`From ${me} icmp_seq=${s} Destination Host Unreachable`);}
   else if(p.kind==='fail'){marks+='.';if(st==='win')out.push('PING: transmit failed. General failure.');else if(st==='linux'){out.push(`ping: connect: Network is unreachable`);break;}}
   else{marks+='.';if(st==='win')out.push('Request timed out.');}
  }
  const n=rtts.length,mn=n?Math.min(...rtts):0,mx=n?Math.max(...rtts):0,avg=n?rtts.reduce((a,b)=>a+b,0)/n:0;
  if(st==='win'){const lost=count-received;out.push('',`Ping statistics for ${ip}:`,`    Packets: Sent = ${count}, Received = ${received}, Lost = ${lost} (${Math.round(lost*100/count)}% loss),`);
   if(n)out.push('Approximate round trip times in milli-seconds:',`    Minimum = ${Math.round(mn)}ms, Maximum = ${Math.round(mx)}ms, Average = ${Math.round(avg)}ms`);}
  else if(st==='linux'){const mdev=n?Math.sqrt(rtts.reduce((a,b)=>a+(b-avg)**2,0)/n):0;out.push('',`--- ${named?target:ip} ping statistics ---`,`${count} packets transmitted, ${n} received,${errors?` +${errors} errors,`:''} ${Math.round((count-n)*100/count)}% packet loss, time ${(count-1)*1000+Math.round(mx)}ms`);
   if(n)out.push(`rtt min/avg/max/mdev = ${mn.toFixed(3)}/${avg.toFixed(3)}/${mx.toFixed(3)}/${mdev.toFixed(3)} ms`);}
  else{out.push(marks,`Success rate is ${Math.round(n*100/count)} percent (${n}/${count})${n?`, round-trip min/avg/max = ${Math.max(1,Math.round(mn))}/${Math.max(1,Math.round(avg))}/${Math.max(1,Math.round(mx))} ms`:''}`);}
  {const mv=n<count?rec.events.find(e=>e.action==='drop'&&new RegExp(`denied by ACL ${PROTECT_MGMT_ACL}\\b`).test(e.reason??'')):undefined;const gw=mv?at(b,mv.device):undefined;const me0=src??(isHostDev(d)?hostAddressOf(d).ip:ifsOf(c,d)[0]?.ip);
   if(gw&&me0)out.push('',vlanTeach(gw,me0,ip));} /* the management VLAN refused it: why, and how to admit this host (Ian, 2026-12-13) */
  logFlaps(rec);
  // result explainer: a timeout at the start of an otherwise good run is the ARP resolution, not a fault
  const arpLoss=n>0&&n<count&&rec.events.filter(e=>e.action==='drop'&&/while ARP completes/.test(e.reason??'')).map(e=>at(b,e.device)?.name??e.device);
  const note=arpLoss&&arpLoss.length?`${count-n===1?'The first echo was':`${count-n} echoes were`} lost while ${[...new Set(arpLoss)].join(' and ')} resolved the next hop's MAC address with ARP (a cold ARP cache drops the packet that triggers the request, as on real Cisco gear) — the rest got through, so the path works. Ping again: no loss now the cache is warm.`:undefined;
  /* the failure that decided the last lost echo (not the flood copies a switch did not send out of blocked ports) */
  const why=rec.storm?'broadcast storm: frames loop forever without STP':n<count?lastWhy:undefined;
  return {events:rec.events,ok:n>0,output:out,replies,...(note?{note}:{}),...(why?{reason:why}:{})};
 }

 function traceroute(b:Board,from:string,target:string):SimResult{
  if(isV6(target)){const r=traceroute6(ctxOf(b),nd6,from,target);return {events:[],ok:!!r.hops?.some(h=>h.from===v6norm(target)),output:r.output,hops:(r.hops??[]).map(h=>({ttl:h.ttl,...(h.from?{from:h.from}:{}),rtts:h.from?[1,1,1]:[null,null,null]}))};}
  clock+=1000;const d=at(b,from),rec=new Rec();
  if(!d)return {events:[],ok:false,output:['% Unknown device']};
  const st=styleOf(d),ip=resolveIn(b,target);
  if(!deviceOnline(d))return {events:[],ok:false,output:[`${d.name} is powered off.`]};
  if(!ip)return {events:[],ok:false,output:[st==='win'?`Unable to resolve target system name ${target}.`:st==='linux'?`${target}: Name or service not known`:'% Unrecognized host or address, or protocol not running.']};
  const c=ctxOf(b),max=30,out:string[]=[];let ok=false;
  if(st==='win')out.push('',`Tracing route to ${isIp(target)?ip:`${target} [${ip}]`} over a maximum of ${max} hops`,'');
  else if(st==='linux')out.push(`traceroute to ${target} (${ip}), ${max} hops max, 60 byte packets`);
  else out.push('Type escape sequence to abort.',`Tracing the route to ${ip}`,'VRF info: (vrf in name/id, vrf out name/id)');
  let stars=0;const hops:TraceHop[]=[];
  for(let ttl=1;ttl<=max;ttl++){
   const ps=[0,1,2].map(k=>{clock+=50;return probe(c,rec,d,ip,ttl,ttl*3+k,st==='win'?32:60);});
   const hit=ps.find(p=>p.from),hop=hit?.from;hops.push({ttl,...(hop?{from:hop}:{}),rtts:ps.map(p=>p.from?round3(p.rtt):null)});
   const tm=(p:typeof ps[number])=>p.from?(st==='win'?(p.rtt<1?'<1 ms':`${Math.round(p.rtt)} ms`).padStart(7):st==='linux'?`${p.rtt.toFixed(3)} ms`:`${Math.round(p.rtt)} msec`):(st==='win'?'      *':'*');
   const flag=hit?.kind==='unreach'?(st==='ios'?' !N':st==='linux'?' !N':''):'';
   if(!hop)stars++;else stars=0;
   if(st==='win')out.push(`${String(ttl).padStart(3)} ${ps.map(tm).join(' ')}  ${hop?(hit!.kind==='unreach'?`${hop} reports: Destination ${hit!.code===1?'host':'net'} unreachable.`:hop):'Request timed out.'}`);
   else if(st==='linux')out.push(`${String(ttl).padStart(2)}  ${hop?`${hop} (${hop})  ${ps.map(tm).join('  ')}${flag}`:'* * *'}`);
   else out.push(`${String(ttl).padStart(3)} ${hop?`${hop} ${ps.map(tm).join(' ')}${flag}`:' *  *  * '}`);
   if(ps.some(p=>p.kind==='reply')){ok=true;break;}
   if(hit?.kind==='unreach'||ps.some(p=>p.kind==='fail'))break;
   if(stars>=4&&ttl>=4){out.push(st==='ios'?'  (trace stopped: no responses for 4 consecutive hops)':'  (trace stopped after 4 silent hops)');break;}
  }
  if(st==='win')out.push('','Trace complete.');
  return {events:rec.events,ok,output:out,hops,...(rec.storm?{reason:'broadcast storm: frames loop forever without STP'}:{})};
 }

 function dhcpRenew(b:Board,id:string):{board:Board;result:SimResult}{
  clock+=1000;const d=at(b,id),rec=new Rec();
  const fail=(m:string[]):{board:Board;result:SimResult}=>({board:b,result:{events:rec.events,ok:false,output:m}});
  if(!d)return fail(['% Unknown device']);
  if(!isHostDev(d))return fail([`${d.name} is not a DHCP client (hosts only).`]);
  if(d.net?.host?.mode==='static')return fail([`${d.name} has a static IP configuration; set it to DHCP first.`]);
  if(!deviceOnline(d))return fail([`${d.name} is powered off.`]);
  const c=ctxOf(b),nic=ifsOf(c,d)[0];
  if(!nic?.up)return fail([`DHCP failed: ${nic?.name??'NIC'} has no link (check the cable, power and port state).`]);
  const cli={...nic,ip:'0.0.0.0'},xid=(hash(d.id)%0xffffff).toString(16);
  const dpdu=(m:string,src:string,dst:string,yi='0.0.0.0',si='0.0.0.0',gi='0.0.0.0'):Pdu=>({ip:{src,dst,ttl:src==='0.0.0.0'?128:255,proto:17,len:328},udp:m==='DISCOVER'||m==='REQUEST'?{sport:68,dport:67}:{sport:67,dport:68},dhcp:{op:m==='DISCOVER'||m==='REQUEST'?1:2,xid,ciaddr:'0.0.0.0',yiaddr:yi,siaddr:si,giaddr:gi,chaddr:nic.mac,msg:m}});
  const dhcpL=(m:string,src:string,dst:string)=>[`Layer 7: DHCP ${m} xid 0x${xid} chaddr ${nic.mac}`,'Layer 4: UDP Src Port 68 Dst Port 67',`Layer 3: IP header Src ${src} Dest ${dst}`];
  const disc=deliver(c,macStore(c),rec,cli,{src:nic.mac,dst:BCAST,kind:'DHCP',summary:'DHCPDISCOVER',l3:dhcpL('DISCOVER','0.0.0.0','255.255.255.255'),pdu:dpdu('DISCOVER','0.0.0.0','255.255.255.255')}).filter(i=>i.ip&&i.mask&&i.dev.id!==d.id&&(!isHostDev(i.dev)||dhcpServes(i.dev)));
  type Off={server:Device;relay:L3If;pool:DhcpPool;serverIp:string};
  /* a host DHCP server behind its own firewall needs UDP 67 open (ufw allow 67/udp, Windows: DHCP Server rule) */
  const fwBlocks67=(srv:Device,remote:string)=>{if(!isHostDev(srv))return;const f=hostFwOf(srv);if(!f)return;const v=fwDecide(f,'in',{proto:'udp',remote,port:67});return v.action==='deny'?`${fwName(srv)} on ${srv.name} drops DHCP (UDP 67): ${ruleText(v.by,'in',f)}`:undefined;};
  let off:Off|undefined;const notes:string[]=[];
  if((c.b as {netFaults?:{cause:string}[]}).netFaults?.some(f=>f.cause==='rogue-dhcp')){const heard=deliver(c,null,null,cli,{src:nic.mac,dst:BCAST,kind:'DHCP',summary:'',l3:[]}); /* second flood only to find an injected rogue server */const rg=heard.find(i=>i.dev.id!==d.id&&faultOn(c.b,'rogue-dhcp',i.dev.id));
   if(rg&&!deliver(c,macStore(c),null,rg,{src:rg.mac,dst:nic.mac,kind:'DHCP',summary:'DHCPOFFER (rogue)',l3:[],pdu:{dhcp:{op:2,xid,ciaddr:'0.0.0.0',yiaddr:'0.0.0.0',siaddr:'0.0.0.0',chaddr:nic.mac,msg:'OFFER'}}}).some(i=>i.key===nic.key)){rec.emit({device:rg.dev.id,kind:'DHCP',summary:`Rogue DHCPOFFER from ${rg.dev.name} dropped by DHCP snooping`,layers:{in:[],out:[]},action:'drop',reason:'untrusted port'});}
   else if(rg){const rip=rg.ip&&rg.ip!=='0.0.0.0'?rg.ip:'192.168.0.1';off={server:rg.dev,relay:{...rg,ip:rip},pool:{name:'ROGUE',network:'192.168.0.0',mask:'255.255.255.0',gateway:'192.168.0.1',dns:'192.168.0.1'} as never,serverIp:rip};}}
  for(const r of off?[]:disc.sort((x,y)=>x.key<y.key?-1:1)){
   const pool=poolsOf(r.dev).find(p=>isIp(p.network)&&isIp(p.mask)&&p.mask===r.mask&&netOf(r.ip!,r.mask!)===netOf(p.network,p.mask));
   if(pool){const fb=fwBlocks67(r.dev,'0.0.0.0');if(fb){notes.push(fb);rec.emit({device:r.dev.id,kind:'DHCP',summary:'DHCPDISCOVER dropped',layers:{in:dhcpL('DISCOVER','0.0.0.0','255.255.255.255'),out:[]},action:'drop',reason:fb});continue;}off={server:r.dev,relay:r,pool,serverIp:r.ip!};break;}
   for(const h of r.helper??[]){if(!isIp(h))continue;
    const relay=(seq:number)=>sendIp(c,rec,r.dev,{src:r.ip!,dst:h,ttl:255,proto:'udp',sport:67,dport:67,type:0,code:0,size:300,seq,kind:'DHCP',label:`DHCP DISCOVER relayed by ${r.name} giaddr ${r.ip}`});
    let o=relay(1);if(o.status!=='delivered'&&/while ARP completes/.test(o.reason??'')){rec.t+=1000;o=relay(2);} // client retransmits DISCOVER
    if(o.status!=='delivered'||!o.dev){notes.push(`relay ${r.dev.name} ${r.name} → ${h} failed: ${o.reason}`);continue;}
    const sp=(isHostDev(o.dev)&&!dhcpServes(o.dev)?[]:poolsOf(o.dev)).find(p=>isIp(p.network)&&isIp(p.mask)&&sameNet(r.ip!,p.network,p.mask));
    // the OFFER goes back to giaddr: without a route from the server to the client network it is lost (v80)
    if(sp&&o.dev!==r.dev&&isRouterDev(o.dev)&&!routesFor(c.b,o.dev.id).some(x=>x.code!=='L'&&sameNet(r.ip!,x.prefix,x.mask))){notes.push(`${o.dev.name} has no route back to giaddr ${r.ip}`);continue;}
    if(sp){off={server:o.dev,relay:r,pool:sp,serverIp:h};break;}notes.push(`${o.dev.name} has no pool for giaddr ${r.ip}`);}
   if(off)break;
  }
  if(!off){rec.emit({device:d.id,kind:'DHCP',summary:'DHCPDISCOVER unanswered',layers:{in:[],out:dhcpL('DISCOVER','0.0.0.0','255.255.255.255')},action:'drop',reason:disc.length?'No DHCP pool matches the receiving interface subnet and no ip helper-address relays it':'No DHCP server reachable in this broadcast domain'});
   return fail([`DHCPDISCOVER sent on ${nic.name} (${nic.mac})`,'DHCP request failed: no DHCPOFFER received.',disc.length?'Reason: no pool matches the gateway interface subnet (and no ip helper-address).':'Reason: no DHCP server or relay reachable in this VLAN.',...notes]);}
  // deterministic allocation: lowest free address, preferring the client's existing lease
  const p=off.pool,used=new Set<string>();
  for(const x of b.devices){if(x.id!==d.id&&x.net?.lease?.ip)used.add(x.net.lease.ip);if(x.net?.host?.ip)used.add(x.net.host.ip);for(const f of Object.values(x.net?.ifaces??{})){if(f.ip)used.add(f.ip);for(const s of Object.values(f.sub??{}))used.add(s.ip);}for(const s of Object.values(x.net?.svis??{}))if(s.ip)used.add(s.ip);}
  if(p.gateway)used.add(p.gateway);
  // IOS keeps `ip dhcp excluded-address` globally: it applies to every pool, including pools created later
  const excl=(ip:string)=>[...(p.excluded??[]),...(off.server.net?.dhcpExcluded??[])].some(e=>{const [a,z]=e.trim().split(/\s*-\s*|\s+/); /* 'A-B' or IOS-style 'A B' (ip dhcp excluded-address A B) */if(!isIp(a))return false;return z&&isIp(z)?ip2n(ip)>=ip2n(a)&&ip2n(ip)<=ip2n(z):ip===a;});
  const base=ip2n(netOf(p.network,p.mask)),bc=ip2n(broadcastOf(p.network,p.mask));
  const prev=d.net?.lease?.ip;let ip:string|undefined=prev&&sameNet(prev,p.network,p.mask)&&!used.has(prev)&&!excl(prev)?prev:undefined;
  /* a dynamic range (Kea pools / isc-dhcp range / dnsmasq dhcp-range / Windows scope) bounds what is leased */
  const lo=p.range&&isIp(p.range.start)?Math.max(base+1,ip2n(p.range.start)):base+1,hi=p.range&&isIp(p.range.end)?Math.min(bc-1,ip2n(p.range.end)):bc-1;
  if(ip&&(ip2n(ip)<lo||ip2n(ip)>hi))ip=undefined;
  for(let n=lo;!ip&&n<=hi&&n-lo<70000;n++){const s=n2ip(n);if(!used.has(s)&&!excl(s))ip=s;}
  if(!ip)return fail([`DHCP request failed: pool ${p.name} is exhausted.`]);
  const lease={ip,mask:p.mask,...(p.gateway?{gateway:p.gateway}:{}),...(p.dns?{dns:p.dns}:{}),...(p.dnsServers&&p.dnsServers.length>1?{dnsServers:[...p.dnsServers]}:{}),...(p.domain?{domain:p.domain}:{}),server:off.serverIp};
  const relayed=off.relay.dev.id!==off.server.id;
  for(const [m,dir] of [['OFFER','in'],['REQUEST','out'],['ACK','in']] as const){
   const fr=dir==='in'?off.relay:cli,to=dir==='in'?{src:off.relay.mac,dst:nic.mac}:{src:nic.mac,dst:BCAST};
   const got=deliver(c,macStore(c),rec,fr,{...to,kind:'DHCP',summary:`DHCP${m} ${ip}${relayed&&dir==='in'?` (relayed from ${off.serverIp})`:''}`,l3:dhcpL(m,dir==='in'?off.relay.ip!:'0.0.0.0',dir==='in'?ip:'255.255.255.255'),pdu:dpdu(m,dir==='in'?off.relay.ip!:'0.0.0.0',dir==='in'?ip:'255.255.255.255',m==='REQUEST'?'0.0.0.0':ip,off.serverIp,relayed?off.relay.ip!:'0.0.0.0')});
   if(dir==='in'&&!got.some(i=>i.key===nic.key)){const why=rec.events.filter(e=>e.action==='drop').at(-1)?.reason;return fail([`DHCPDISCOVER sent on ${nic.name} (${nic.mac})`,`DHCP request failed: no DHCP${m} received.`,...(why?[`Reason: ${why}`]:[])]);}
  }
  // DHCP snooping: every snooping switch on the path binds the lease to the client's port
  for(const sw of b.devices){if(sw.kind!=='switch')continue;const v=c.peer.get(d.id+'|'+(nic.port??''))?.peer;const vl=(()=>{const pe=c.peer.get(d.id+'|'+(nic.port??''));const p=pe&&pe.peer.dev.kind==='switch'?portProfile(pe.peer.dev,pe.peer.port):undefined;return p?.mode==='access'?p.vlan:1;})();void v;
   if(!snoopOn(sw,vl))continue;const port=macStore(c).lookup(sw,vl,nic.mac);if(!port||sw.net?.ifaces?.[port]?.dhcpTrust)continue;let m=snoopDb.get(sw.id);if(!m)snoopDb.set(sw.id,m=new Map());m.set(nic.mac+'|'+vl,{mac:nic.mac,ip,vlan:vl,port,leaseS:86400});}
  arpPut(off.relay.dev,ip,nic.mac,off.relay.name);
  const board:Board={...b,devices:b.devices.map(x=>x.id===d.id?{...x,net:{...x.net,host:{...(x.net?.host??{}),mode:'dhcp'},lease}}:x)};
  return {board,result:{events:rec.events,ok:true,output:[`DHCPDISCOVER on ${nic.name} (${nic.mac})`,`DHCPOFFER of ${ip} from ${off.serverIp}${relayed?` via relay ${off.relay.ip}`:''} (pool ${p.name})`,`DHCPREQUEST for ${ip}`,`DHCPACK: ${ip} ${p.mask}${p.gateway?` gateway ${p.gateway}`:''}${p.dns?` DNS ${p.dns}`:''}`,'DHCP request successful.']}};
 }

 /** `show ip dhcp snooping binding` */
 function snoopBindings(b:Board,id:string){const d=at(b,id);if(!d)return [];const c=ctxOf(b);const out=[...(snoopDb.get(id)?.values()??[])].map(x=>({...x,iface:shortIf(ifName(d,x.port)),type:'dhcp-snooping' as const}));
  for(const p of catalogPorts(d)){const v=(()=>{const pr=portProfile(d,p);return pr.mode==='access'?pr.vlan:undefined;})();if(v===undefined||!snoopOn(d,v)||d.net?.ifaces?.[p]?.dhcpTrust)continue;const x=bindingFor(c,d,p,v,()=>true);if(x&&!out.some(o=>o.mac===x.mac))out.push({...x,iface:shortIf(ifName(d,p)),type:'dhcp-snooping'});}
  return out;}
 function vtpStatus(b:Board,id:string){const d=at(b,id);const v=d?.net?.vtp;const r=vtpOf(ctxOf(b)).get(id);return {mode:v?.mode??'server',...(r?.domain??v?.domain?{domain:r?.domain??v?.domain}:{}),version:v?.version??1,revision:r?.revision??v?.revision??0,vlans:r?.vlans??(d?.net?.vlans??{}),...(r?.updater?{updater:r.updater}:{}),...(r?.problem?{problem:r.problem}:{})};}
 /** `show controllers serial` / `show interfaces serial`: DCE/DTE, clock, encapsulation, line protocol */
 function serialInfo(b:Board,id:string,port:string){const c=ctxOf(b);const d=at(b,id);const pe=c.peer.get(id+'|'+port);const cb=pe?b.cables.find(x=>x.id===pe.link.cables[0]):undefined;
  if(!d||!cb||!isSerialCable(cb.type))return {cable:'none',dce:false,encapsulation:d?.net?.ifaces?.[port]?.encapsulation??'hdlc',lineProtocol:false,reason:'no cable attached'};
  const dce=serialDce(cb);const st=serialState(b,cb,pe!.link);const mine=dce?.device===id&&dce.port===port;
  return {cable:cb.type==='serial-v35'?`V.35 ${mine?'DCE':'DTE'} cable`:`Smart Serial ${mine?'DCE':'DTE'}`,dce:mine,...(mine&&d.net?.ifaces?.[port]?.clockRate?{clockRate:d.net.ifaces[port].clockRate}:{}),encapsulation:d.net?.ifaces?.[port]?.encapsulation??'hdlc',lineProtocol:!st.reason&&pe!.link.up,...(st.reason?{reason:st.reason}:{})};}
 /** `show track` */
 const trackSeen=new Map<string,{up:boolean;changes:number;since:number}>();
 function trackState(b:Board,id:string){const c=ctxOf(b);return [...(c.tracks?.get(id)??new Map())].map(([k,v])=>{const key=id+'|'+k,p=trackSeen.get(key);const e=p?(p.up!==v.up?{up:v.up,changes:p.changes+1,since:clock}:p):{up:v.up,changes:0,since:clock};trackSeen.set(key,e);return {id:k,...v,changes:e.changes,lastChangeS:Math.round((clock-e.since)/1000)};});}
 // ---------------------------------------------------------------- AAA (RADIUS / TACACS+) and e-mail (SMTP / POP3)
 const ipRetry=(c:Ctx,rec:Rec,src:Device,p:Pkt)=>{let o=sendIp(c,rec,src,p);for(let k=0;k<12&&o.status!=='delivered'&&/while ARP completes/.test(o.reason??'');k++){rec.t+=1;o=sendIp(c,rec,src,p);}return o;};
 const srcIpFor=(c:Ctx,d:Device,dst:string)=>{const r=lookupRoute(c,d,dst);return (ifsOf(c,d).find(i=>i.name===r?.iface&&i.ip)??ifsOf(c,d).find(i=>i.ip&&i.up))?.ip??'';};
 /** Login through the device's AAA method list (aaa new-model): RADIUS/TACACS+ servers are real services on server hosts —
     reachability (routing, ACLs), the NAS entry (client IP + shared key) and the user database all decide. ERROR (no answer)
     moves to the next server / method; a REJECT ends the attempt (IOS). Without aaa new-model: line / local login. */
 function aaaLogin(b:Board,id:string,user:string,password:string,line:'vty'|'console'='vty'){clock+=1000;const d=at(b,id),rec=new Rec();const steps:string[]=[];
  if(!d)return {ok:false,method:'none',steps:['% Unknown device'],events:[]};const c=ctxOf(b),n=d.net??{};
  const local=()=>{const u=(n.users??[]).find(x=>x.name===user);if(!u)return false;return u.secret!==undefined?secretOk(u as never,password):((u as {password?:string}).password??'')===password;};
  if(!n.aaa?.newModel){const ok=local();steps.push(`login local: ${ok?'accepted':'% Login invalid'}`);return {ok,method:'local',steps,events:rec.events};}
  const listName=line==='vty'?(n.vtyAuthList??'default'):'default';const methods=n.aaa.login?.[listName]??n.aaa.login?.default??['local'];
  for(const m of methods){
   if(m==='none'){steps.push('method none: accepted');return {ok:true,method:'none',steps,events:rec.events};}
   if(m==='local'){const ok=local();steps.push(`method local: ${ok?'accepted':'rejected (unknown user or wrong password)'}`);return {ok,method:'local',steps,events:rec.events};}
   if(m==='enable'){const ok=!!n.enableSecret&&n.enableSecret===password;steps.push(`method enable: ${ok?'accepted':'rejected'}`);return {ok,method:'enable',steps,events:rec.events};}
   if(m==='line'){const pw=line==='vty'?n.lines?.vty?.password:n.lines?.con?.password;const ok=!!pw&&pw===password;steps.push(`method line: ${ok?'accepted':'rejected'}`);return {ok,method:'line',steps,events:rec.events};}
   const rad=m==='group radius',servers=(rad?n.aaa.radius:n.aaa.tacacs)??[];if(!servers.length){steps.push(`${m}: no servers configured`);continue;}
   for(const sv of servers){const kind:PduKind=rad?'RADIUS':'TACACS';const src=srcIpFor(c,d,sv.ip);
    const o=ipRetry(c,rec,d,{src,dst:sv.ip,ttl:255,proto:rad?'udp':'tcp',sport:rad?1645:11000,dport:rad?1812:49,type:0,code:0,size:120,seq:1,kind,label:rad?`RADIUS Access-Request user ${user}`:`TACACS+ START authentication user ${user}`} as Pkt);
    if(o.status!=='delivered'||!o.dev){steps.push(`${rad?'RADIUS':'TACACS+'} ${sv.name} (${sv.ip}): no response — ${o.reason??'unreachable'}`);continue;}
    const srv=o.dev,svc=srv.net?.services?.aaa;
    if(!svc?.enabled||(rad&&svc.radius===false)||(!rad&&!svc.tacacs)){steps.push(`${sv.name} (${sv.ip}): no ${rad?'RADIUS':'TACACS+'} service — ${rad?'ICMP port unreachable':'TCP RST'}`);continue;}
    const nas=svc.clients.find(x=>x.ip===src);if(!nas){steps.push(`${sv.name}: ${src} is not a configured client (NAS) — request silently discarded`);continue;}
    if(nas.key!==sv.key){steps.push(`${sv.name}: shared key mismatch — ${rad?'bad Request Authenticator, discarded':'packet decryption failed'}`);continue;}
    const u=svc.users.find(x=>x.name===user&&x.password===password);
    const back=ipRetry(c,rec,srv,{src:sv.ip,dst:src,ttl:64,proto:rad?'udp':'tcp',sport:rad?1812:49,dport:rad?1645:11000,type:0,code:0,size:40,seq:1,kind,label:rad?(u?'RADIUS Access-Accept':'RADIUS Access-Reject'):(u?'TACACS+ REPLY PASS':'TACACS+ REPLY FAIL')} as Pkt);
    if(back.status!=='delivered'){steps.push(`${sv.name}: reply lost — ${back.reason}`);continue;}
    steps.push(`${rad?'RADIUS':'TACACS+'} ${sv.name}: ${u?'Access-Accept':'Access-Reject'}`);return {ok:!!u,method:m,server:sv.name,steps,events:rec.events};}
   steps.push(`${m}: every server failed to answer — next method`);}
  steps.push('% Authentication failed (no method left)');return {ok:false,method:'none',steps,events:rec.events};}
 const mailboxes=new Map<string,{from:string;to:string;subject:string;body:string}[]>();
 function mailSend(b:Board,from:string,msg:{to:string;subject:string;body:string}){clock+=1000;const d=at(b,from),rec=new Rec();const cfg=d?.net?.mail;
  if(!d||!cfg)return {ok:false,summary:'Mail client not configured (address, SMTP server)',events:rec.events};const c=ctxOf(b);const ip=resolveIn(b,cfg.smtp);if(!ip)return {ok:false,summary:`Cannot resolve SMTP server ${cfg.smtp}`,events:rec.events};
  const o=ipRetry(c,rec,d,{src:srcIpFor(c,d,ip),dst:ip,ttl:initTtl(d),proto:'tcp',sport:49200,dport:25,type:0,code:0,size:60,seq:1,kind:'SMTP',label:`SMTP MAIL FROM:<${cfg.address}> RCPT TO:<${msg.to}>`,tcp:{seq:1,ack:0,flags:'SYN',window:64240}} as Pkt);
  if(o.status!=='delivered'||!o.dev)return {ok:false,summary:`SMTP: cannot connect to ${ip}:25 — ${o.reason??'unreachable'}`,events:rec.events};
  const em=o.dev.net?.services?.email;if(!em?.smtp)return {ok:false,summary:`SMTP: ${ip} refused the connection (TCP RST, port 25 closed)`,events:rec.events};
  if(!em.domain?.trim())return {ok:false,summary:`550 5.1.2 <${msg.to}>: mail domain not set on ${o.dev.name} — set the server's e-mail domain (Services › EMAIL) before it accepts mail`,events:rec.events};
  const [rcpt,dom]=msg.to.toLowerCase().split('@');if(dom!==em.domain.toLowerCase()||!em.users.some(u=>u.name.toLowerCase()===rcpt))return {ok:false,summary:`550 5.1.1 <${msg.to}>: Recipient address rejected: user unknown`,events:rec.events};
  const back=ipRetry(c,rec,o.dev,{src:ip,dst:o.pkt.src,ttl:64,proto:'tcp',sport:25,dport:49200,type:0,code:0,size:40,seq:1,kind:'SMTP',label:'SMTP 250 OK: queued',tcp:{seq:1,ack:2,flags:'SYN, ACK',window:65535}} as Pkt);
  if(back.status!=='delivered')return {ok:false,summary:`SMTP: reply lost — ${back.reason}`,events:rec.events};
  const k=o.dev.id+'|'+rcpt;mailboxes.set(k,[...(mailboxes.get(k)??[]),{from:cfg.address,to:msg.to,subject:msg.subject,body:msg.body}]);
  return {ok:true,summary:`250 OK: message to ${msg.to} queued on ${o.dev.name}`,events:rec.events};}
 function mailReceive(b:Board,id:string){clock+=1000;const d=at(b,id),rec=new Rec();const cfg=d?.net?.mail;
  if(!d||!cfg)return {ok:false,summary:'Mail client not configured',messages:[],events:rec.events};const c=ctxOf(b);const ip=resolveIn(b,cfg.pop3);if(!ip)return {ok:false,summary:`Cannot resolve POP3 server ${cfg.pop3}`,messages:[],events:rec.events};
  const o=ipRetry(c,rec,d,{src:srcIpFor(c,d,ip),dst:ip,ttl:initTtl(d),proto:'tcp',sport:49300,dport:110,type:0,code:0,size:60,seq:1,kind:'POP3',label:`POP3 USER ${cfg.user}`,tcp:{seq:1,ack:0,flags:'SYN',window:64240}} as Pkt);
  if(o.status!=='delivered'||!o.dev)return {ok:false,summary:`POP3: cannot connect to ${ip}:110 — ${o.reason??'unreachable'}`,messages:[],events:rec.events};
  const em=o.dev.net?.services?.email;if(!em?.pop3)return {ok:false,summary:`POP3: ${ip} refused the connection (port 110 closed)`,messages:[],events:rec.events};
  const u=em.users.find(x=>x.name===cfg.user);if(!u||u.password!==cfg.password)return {ok:false,summary:'-ERR authentication failed',messages:[],events:rec.events};
  const back=ipRetry(c,rec,o.dev,{src:ip,dst:o.pkt.src,ttl:64,proto:'tcp',sport:110,dport:49300,type:0,code:0,size:200,seq:1,kind:'POP3',label:'POP3 +OK',tcp:{seq:1,ack:2,flags:'ACK',window:65535}} as Pkt);
  if(back.status!=='delivered')return {ok:false,summary:`POP3: reply lost — ${back.reason}`,messages:[],events:rec.events};
  const k=o.dev.id+'|'+cfg.user.toLowerCase();const msgs=mailboxes.get(k)??[];mailboxes.delete(k);return {ok:true,summary:`+OK ${msgs.length} message${msgs.length===1?'':'s'}`,messages:msgs,events:rec.events};}
 /** `show pppoe session` */
 function pppoeSessions(b:Board,id:string){return ctxOf(b).pppoe?.get(id)??[];}
 // ---------------------------------------------------------------- live MQC counters: every simulated packet that crosses an
 // interface with a service-policy is classified and counted (show policy-map interface); police drops when the class's
 // recent rate (30 s window on the runtime clock) is above its CIR. Zero until traffic crosses.
 const qosLive=new Map<string,{iface:string;dir:'in'|'out';cls:string;pkts:number;bytes:number;drops:number;win:{t:number;b:number}[]}>();
 function qosHit(d:Device,i:L3If,dir:'in'|'out',pkt:Pkt):string|undefined{if(!i.port)return;const pol=d.net?.ifaces?.[i.port]?.servicePolicy?.[dir];if(!pol)return;
  const cl=classifyQos(d,pol,{dscp:(pkt as {dscp?:number}).dscp??0,proto:pkt.proto,dport:pkt.dport,src:pkt.src,dst:pkt.dst});if(!cl)return;
  const k=`${d.id}|${i.port}|${dir}|${cl.cls}`;let e=qosLive.get(k);if(!e)qosLive.set(k,e={iface:i.port,dir,cls:cl.cls,pkts:0,bytes:0,drops:0,win:[]});
  const len=pkt.size+28+14;e.win=e.win.filter(x=>clock-x.t<30000);const rate=(e.win.reduce((t,x)=>t+x.b,0)+len)*8/30;
  const pc=cl.actions.police;if(pc&&pc.exceed==='drop'&&rate>pc.cirBps){e.drops++;return `QoS: police ${pc.cirBps} b/s on ${ifName(d,i.port)} ${dir} (class ${cl.cls}) — exceeding packet dropped`;}
  if(cl.actions.set?.dscp!==undefined)(pkt as {dscp?:number}).dscp=dscpOf(cl.actions.set.dscp);
  e.pkts++;e.bytes+=len;e.win.push({t:clock,b:len});return;}
 /** `show policy-map interface`: the live counters (actual simulated packets); with `flows`, the traffic generator's model instead */
 function qosCounters(b:Board,id:string,flows?:Flow[]){const d=at(b,id);if(!d)return [];
  if(flows)return (performanceReport(b,flows).qos??[]).filter(x=>x.device===id).map(x=>({iface:shortIf(ifName(d,x.iface)),dir:x.dir,cls:x.cls,pkts:x.pkts,bytes:x.bytes,drops:x.drops,rateBps:x.rateBps,...(x.queueMs!==undefined?{queueMs:x.queueMs}:{})}));
  const out:{iface:string;dir:'in'|'out';cls:string;pkts:number;bytes:number;drops:number;rateBps:number}[]=[];
  for(const [p,f] of Object.entries(d.net?.ifaces??{}))for(const dir of ['in','out'] as const){const pol=f.servicePolicy?.[dir];if(!pol)continue;const pm=d.net?.qosMqc?.policyMaps?.[pol];
   const names=[...new Set([...(pm?.classes??[]).map(c=>c.name),'class-default'])];
   for(const cls of names){const e=qosLive.get(`${id}|${p}|${dir}|${cls}`);const win=(e?.win??[]).filter(x=>clock-x.t<30000);out.push({iface:shortIf(ifName(d,p)),dir,cls,pkts:e?.pkts??0,bytes:e?.bytes??0,drops:e?.drops??0,rateBps:Math.round(win.reduce((t,x)=>t+x.b,0)*8/30)});}}
  return out;}
 /** `diagnose sys sdwan health-check` / `service` (FortiOS), Meraki uplink status: members, measured SLA metrics and the member each rule picks now */
 function sdwanStatus(b:Board,id:string){const d=at(b,id);const sw=d?.net?.sdwan;if(!d||!sw)return {enabled:false,members:[],healthChecks:[],rules:[]};const c=ctxOf(b);const hc=sdwanHealth(c,d);
  const rules=[...sw.rules].sort((a,z)=>a.id-z.id).map(r=>{const dst=(r.dst?.find(x=>x!=='all'&&x!=='any')??'8.8.8.8/32').split('/')[0];const src=(r.src?.find(x=>x!=='all')??'10.0.0.1/32').split('/')[0];
   const s0=sdwanSteer(c,d,{src,dst,...(r.proto?{proto:r.proto}:{}),...(r.dport?.[0]?{dport:r.dport[0][0]}:{}),...(r.dscp?.[0]!==undefined?{dscp:r.dscp[0]}:{}),...(r.app?.[0]?{app:r.app[0]}:{})});
   const mine=s0&&s0.rule===(r.name??`rule ${r.id}`);return {id:r.id,name:r.name??`rule ${r.id}`,mode:r.mode,members:r.members,selected:mine?s0!.route.iface:undefined,why:mine?s0!.why:'no live member — the routing table forwards this traffic'};});
  return {enabled:sw.enabled,members:sw.members.map(m=>{const h=hc.flatMap(x=>x.members).find(x=>x.member===m.id);return {id:m.id,iface:h?.iface??m.iface,gateway:m.gateway,cost:m.cost??0,alive:h?h.alive:true,...(h?{latencyMs:h.latencyMs,jitterMs:h.jitterMs,lossPct:h.lossPct,detail:h.detail}:{})};}),healthChecks:hc,rules};}
 function arp(b:Board,id:string):ArpEntry[]{const d=at(b,id);if(!d)return [];const c=ctxOf(b),out:ArpEntry[]=[];
  if(!isHostDev(d)&&!['sonic','junos'].includes(flavorOf(d)))for(const i of ifsOf(c,d))if(i.ip&&i.up&&i.kind!=='loop')out.push({ip:i.ip,mac:i.mac,iface:shortIf(i.name),age:0,type:'self'});
  for(const [ip] of [...(arps.get(d.id)??new Map())]){const e=arpGet(c,d,ip);if(e)out.push({ip,mac:e.mac,iface:shortIf(e.iface),age:Math.floor((clock-e.t)/60000),type:'dynamic'});}
  return out.sort((x,y)=>ip2n(x.ip)-ip2n(y.ip));}
 function macTable(b:Board,id:string):MacEntry[]{const d=at(b,id);if(!d||d.kind!=='switch')return [];const c=ctxOf(b),ms=macStore(c),out:MacEntry[]=[];
  for(const i of ifsOf(c,d))if(i.kind==='svi')out.push({vlan:i.vlan!,mac:i.mac,port:'CPU',type:'static'});
  for(const x of d.net?.staticMacs??[])out.push({vlan:x.vlan,mac:x.mac,port:x.port,type:'static'});
  for(const k of [...(macs.get(d.id)?.keys()??[])]){const [v,m]=[Number(k.split('|')[0]),k.split('|')[1]];const p=ms.lookup(d,v,m);if(p)out.push({vlan:v,mac:m,port:p.startsWith('Stack:')?`StackPort(${at(b,p.slice(6))?.name??'member'})`:p.startsWith('Vxlan1:')?`Vx1 (${at(b,p.slice(7))?.name??'VTEP'})`:shortIf(ifName(d,p)),type:'dynamic'});}
  return out.sort((x,y)=>x.vlan-y.vlan||(x.mac<y.mac?-1:1));}
 function ipBrief(b:Board,id:string):IpBriefRow[]{const d=at(b,id);if(!d||d.kind==='patch')return [];const c=ctxOf(b),on=deviceOnline(d),rows:IpBriefRow[]=[];
  const l3=ifsOf(c,d);
  for(const port of portsWithLanes(b,d)){
   const i=l3.find(x=>x.port===port&&(x.kind==='phys'||x.kind==='nic'));
   const admin=!d.disabled.includes(port),up=on&&!!c.peer.get(d.id+'|'+port)?.link.up;
   const mem=c.memberUp.get(d.id+'|'+port),status=!admin?'administratively down':(mem??up)&&!c.errDisabled.has(d.id+'|'+port)&&!secDown.has(d.id+'|'+port)&&!bpduDown.has(d.id+'|'+port)?'up':'down';
   const pe0=c.peer.get(d.id+'|'+port);const sd=pe0?serialDown.get(pe0.link.cables[0]??''):undefined;const st2=admin&&on&&sd?.carrier?'up':status; /* serial: carrier up, line protocol down */
   rows.push({iface:i?.name??ifName(d,port),ip:i?.ip??'unassigned',ok:'YES',method:i?.method??'unset',status:st2,protocol:status==='up'?'up':'down'});
   for(const s of l3.filter(x=>x.kind==='sub'&&x.port===port))rows.push({iface:s.name,ip:s.ip??'unassigned',ok:'YES',method:s.method,status,protocol:status==='up'?'up':'down'});
  }
  for(const s of l3.filter(x=>x.kind==='loop'))rows.push({iface:s.name,ip:s.ip!,ok:'YES',method:'manual',status:!s.admin?'administratively down':on?'up':'down',protocol:s.up?'up':'down'});
  for(const s of l3.filter(x=>x.kind==='svi'))rows.push({iface:s.name,ip:s.ip??'unassigned',ok:'YES',method:s.method,status:!s.admin?'administratively down':on?'up':'down',protocol:s.up?'up':'down'});
  for(const s of l3.filter(x=>x.kind==='tun'))rows.push({iface:s.name,ip:s.ip??'unassigned',ok:'YES',method:'manual',status:!s.admin?'administratively down':on?'up':'down',protocol:s.up?'up':'down'});
  return rows;}
 /** RIP database (show ip rip database) and neighbours */
 function ripDatabase(b:Board,id:string){const c=ctxOf(b);return {routes:c.rip?.db.get(id)??[],neighbors:c.rip?.neighbors.get(id)??[]};}
 /** EIGRP neighbours (show ip eigrp neighbors) / topology (show ip eigrp topology): per AS */
 function eigrpNeighbors(b:Board,id:string){const c=ctxOf(b);return [...(c.eigrp??[])].flatMap(([asn,r])=>(r.neighbors.get(id)??[]).map((n,h)=>({...n,asn,handle:h})));}
 function eigrpTopology(b:Board,id:string){const c=ctxOf(b);return [...(c.eigrp??[])].map(([asn,r])=>({asn,entries:r.topology.get(id)??[],problems:r.problems.filter(p=>p.dev===id)}));}
 function ospfNeighbors(b:Board,id:string){const c=ctxOf(b);return (c.adj.get(id)??[]).map(a=>({routerId:c.rid.get(a.nbr.dev.id)??'0.0.0.0',neighbor:a.nbr.ip!,iface:a.me.name,state:a.state,role:a.role,priority:a.priority}));}
 function ospfHellos(b:Board):SimResult{const c=ctxOf(b),rec=new Rec();
  for(const [id,list] of c.adj)for(const a of list){const pdu:Pdu={ip:{src:a.me.ip!,dst:'224.0.0.5',ttl:1,proto:89,len:64},ospf:{rid:c.rid.get(id)!,area:a.area,dr:a.dr,bdr:a.bdr,priority:a.me.dev.net?.ifaces?.[a.me.port??'']?.ospfPriority??1}};
   rec.emit({device:id,nextDevice:a.nbr.dev.id,fromPort:a.me.port,toPort:a.nbr.port,kind:'OSPF',summary:`OSPF Hello ${a.me.ip} → 224.0.0.5 area ${a.area} (RID ${c.rid.get(id)}, DR ${a.dr}, BDR ${a.bdr})`,layers:{in:[],out:[`Layer 3: IP Src ${a.me.ip} Dest 224.0.0.5 protocol 89, OSPF Hello area ${a.area}`,`Layer 2: Ethernet II ${a.me.mac} → 01:00:5e:00:00:05`,`Layer 1: Port ${a.me.name}`]},headers:headers(pdu,{src:a.me.mac,dst:'01:00:5e:00:00:05',tag:a.me.kind==='sub'?a.me.vlan!:null}),action:'send'});rec.t+=0.1;}
  return {events:rec.events,ok:true,output:[]};}
 /* ---------------- L4–L7 application transactions ---------------- */
 type AppName='dns'|'http'|'https'|'ssh'|'telnet'|'ntp'|'snmp'|'syslog'|'tftp'|'ftp';
 type AppReq={app:AppName;target:string;name?:string;user?:string;password?:string;ttl?:number;size?:number;df?:boolean;/** `vrf management` / `vrf Mgmt-vrf` / `vrf mgmt`, or 'default' to force the global table */vrf?:string};
 type AppOut={ok:boolean;summary:string;details?:Record<string,string>;session?:{device:string;user:string}};
 const PORT:Record<AppName,[proto:'tcp'|'udp',port:number]>={dns:['udp',53],http:['tcp',80],https:['tcp',443],ssh:['tcp',22],telnet:['tcp',23],ntp:['udp',123],snmp:['udp',161],syslog:['udp',514],tftp:['udp',69],ftp:['tcp',21]};
 const svc=(d:Device)=>d.net?.services;
 /** Is something listening on (app) at this device? Servers run HTTP/SSH by default (like Packet Tracer / Linux); network gear only what is configured. */
 function listening(d:Device,app:AppName):boolean{const s=svc(d),server=d.kind==='server';
  switch(app){case 'dns':return !!s?.dns?.enabled;case 'http':return s?.http?s.http.enabled:server;case 'https':return s?.http?!!(s.http.enabled&&s.http.https):server;
   case 'ssh':return s?.ssh?s.ssh.enabled:(server&&(d.net?.host as {os?:string}|undefined)?.os!=='windows')||(!isHostDev(d)&&(!!d.net?.vty?.transport?.includes('ssh')||(!!d.net?.domain&&(d.net?.rsaKeyBits??0)>=360)));
   case 'telnet':return s?.telnet?s.telnet.enabled:!isHostDev(d)&&!!(d.net?.vty||d.net?.lines?.vty);
   case 'ntp':return !!s?.ntp?.master;case 'snmp':return !!s?.snmp?.communities?.length;case 'syslog':return !!s?.syslog?.server;case 'tftp':return !!s?.tftp?.enabled;case 'ftp':return !!s?.ftp?.enabled;}}
 let sportNow=0;const sportOf=()=>sportNow;
 function request(b:Board,from:string,req:AppReq):SimResult&{app:AppOut}{
  clock+=1000;const d=at(b,from),rec=new Rec();const out:string[]=[];
  const done=(app:AppOut,extra:string[]=[]):SimResult&{app:AppOut}=>{if(d)for(const [k,x] of lbSess)if(x.cport===sportOf()&&ifsOf(ctxOf(b),d).some(i=>i.ip===x.client))lbSess.delete(k); /* the connection closes: its load-balancer session goes */return {events:rec.events,ok:app.ok,output:[...out,...extra,app.summary],app};};
  if(!d)return done({ok:false,summary:'% Unknown device'});if(!deviceOnline(d))return done({ok:false,summary:`${d.name} is powered off.`});
  const K=req.app.toUpperCase() as PduKind,c=ctxOf(b),[proto,dport]=PORT[req.app],sport=49152+hash(from+req.app+req.target)%16384;
  sportNow=sport;
  // one IP packet each way through the real forwarding path (ARP, routing, ACL with ports, NAT)
  // clients retransmit when a reply is dropped while a router on the return path completes ARP
  // each hop that has to ARP drops one attempt (IOS); a multi-hop path can need one retransmission per cold hop
  const arpRetry=(src:Device,p:Pkt)=>{let o=sendIp(c,rec,src,p);for(let k=0;k<12&&o.status!=='delivered'&&/while ARP completes/.test(o.reason??'');k++){rec.t+=1;o=sendIp(c,rec,src,p);}return o;};
  const sendR=arpRetry;
  // device-originated traffic: the management VRF when asked for (`vrf management`), or by default on Linux NOSes whose
  // services run in the mgmt VRF (Cumulus/SONiC) when the destination is only reachable there; the packet leaves Mgmt0/eth0
  // with the management address as its source and is routed with the management table (connected + gateway)
  const mgmtIf=ifsOf(c,d).find(i=>i.port===MGMT_PORT&&i.vrf==='management'&&i.ip&&i.up);
  const wantMgmt=(dst:string)=>{if(!mgmtIf||isHostDev(d))return false;const v=req.vrf?.toLowerCase();
   if(v!==undefined)return !/^(default|global)$/.test(v);
   return mgmtVrfServices(d)&&!!lookupRoute(c,d,dst,'','management');};
  if(req.vrf&&!/^(default|global)$/i.test(req.vrf)&&!mgmtIf)return done({ok:false,summary:`% VRF ${req.vrf} has no usable interface (configure the management port address)`});
  const xmit=(src:Device,p:Pkt)=>arpRetry(src,src===d&&!p.src&&wantMgmt(p.dst)?{...p,src:mgmtIf!.ip!}:p);
  const mgmtHint=(dst:string)=>!req.vrf&&mgmtIf&&!wantMgmt(dst)&&lookupRoute(c,d,dst,'','management')?` — ${dst} is reachable only in the management VRF (${mgmtVrfName(d)}): use the vrf option`:'';
  const errText0=(o:Out)=>{if(o.err){const e=sendIp(c,rec,o.err.from,o.err.pkt);if(e.status==='delivered')return o.err.pkt.code===13?`administratively prohibited by ${o.reason?.replace(/^denied by /,'')} (ICMP type 3 code 13 from ${o.err.pkt.src})`:o.err.pkt.type===11?`TTL expired at ${o.err.pkt.src}`:`destination unreachable from ${o.err.pkt.src}`;}return o.reason??'no response';};
  const errText=(o:Out)=>errText0(o)+mgmtHint(o.pkt.dst);
  const ip0=(x:Device)=>(ifsOf(c,x).find(i=>i.ip&&i.up&&i.kind!=='loop')??ifsOf(c,x).find(i=>i.ip))?.ip;
  // ---- name resolution (DNS over UDP 53 via the configured server; hosts file fallback when none is configured)
  const dnsServer=(x:Device)=>isHostDev(x)?hostAddressOf(x).dns:x.net?.nameServers?.[0];
  const dnsQuery=(name:string,server:string):{ip?:string;why?:string}=>{
   const q:Pkt={src:'',dst:server,ttl:initTtl(d),proto:'udp',sport,dport:53,type:0,code:0,size:40,seq:1,kind:'DNS',label:`DNS query A ${name}`,l7:{layer:'DNS',fields:[['Transaction ID',hex16(hash(name+sport))],['Flags','0x0100 (standard query, recursion desired)'],['Questions','1'],['Query',`${name} type A class IN`]]}};
   const o=xmit(d,q);if(o.status!=='delivered'||!o.dev)return {why:errText(o)};const sv=o.dev;
   if(!listening(sv,'dns')&&!isInternetNode(c,sv)){const r=sendIp(c,rec,sv,{src:server,dst:o.pkt.src,ttl:initTtl(sv),proto:'icmp',type:3,code:3,size:56,seq:1,kind:'ICMP'});return {why:`${server} has no DNS service (ICMP port unreachable${r.status==='delivered'?'':', lost'})`};}
   // authoritative records, then (internet node) public answers, then (DNS proxy) forward to the configured name-server
   const answer=(at:Device,nm:string,depth:number):string|undefined=>{const recs=svc(at)?.dns?.records??[];let cur=nm.toLowerCase(),hop=0;while(hop++<8){const r=recs.find(x=>x.name.toLowerCase()===cur);if(!r)break;if(r.type==='A')return r.value;cur=r.value.toLowerCase();}
    if(isInternetNode(c,at)&&isPublicName(cur))return publicIpFor(cur);
    const up=[...(svc(at)?.dns?.forwarders??[]),...(at.net?.nameServers??[])].find(x=>isIp(x)&&!(c.ifs.get(at.id)??[]).some(i=>i.ip===x));if(!up||depth>2||!svc(at)?.dns?.enabled)return;
    const sp=33000+hash(at.id+nm)%20000,retry=arpRetry,fw=retry(at,{src:'',dst:up,ttl:initTtl(at),proto:'udp',sport:sp,dport:53,type:0,code:0,size:40,seq:1,kind:'DNS',label:`DNS query A ${nm} (forwarded by ${at.name})`,l7:{layer:'DNS',fields:[['Flags','0x0100 (standard query, recursion desired)'],['Query',`${nm} type A class IN`],['Forwarder',at.name]]}});
    if(fw.status!=='delivered'||!fw.dev||(!listening(fw.dev,'dns')&&!isInternetNode(c,fw.dev)))return;const a2=answer(fw.dev,nm,depth+1);
    const back=retry(fw.dev,{src:up,dst:fw.pkt.src,ttl:initTtl(fw.dev),proto:'udp',sport:53,dport:fw.pkt.sport??sp,type:0,code:0,size:60,seq:1,kind:'DNS',label:a2?`DNS response ${nm} A ${a2}`:`DNS response ${nm} NXDOMAIN`,l7:{layer:'DNS',fields:[['Flags',a2?'0x8180 (response, no error)':'0x8183 (response, NXDOMAIN)'],...(a2?[['Answer',`${nm} A ${a2}`] as [string,string]]:[])]}});
    return back.status==='delivered'?a2:undefined;};
   const ans=answer(sv,name,0);
   const resp=sendR(sv,{src:server,dst:o.pkt.src,ttl:initTtl(sv),proto:'udp',sport:53,dport:o.pkt.sport??sport,type:0,code:0,size:60,seq:1,kind:'DNS',label:ans?`DNS response ${name} A ${ans}`:`DNS response ${name} NXDOMAIN`,l7:{layer:'DNS',fields:[['Transaction ID',hex16(hash(name+sport))],['Flags',ans?'0x8180 (response, no error)':'0x8183 (response, NXDOMAIN)'],['Answers',ans?'1':'0'],...(ans?[['Answer',`${name} A ${ans} TTL 3600`] as [string,string]]:[])]}});
   if(resp.status!=='delivered')return {why:'DNS response lost: '+resp.reason};return ans?{ip:ans}:{why:`NXDOMAIN: ${name} does not exist`};};
  if(req.app==='dns'){const server=isIp(req.target)?req.target:dnsServer(d);const name=req.name??(isIp(req.target)?'':req.target);if(!server)return done({ok:false,summary:'No DNS server configured.'});if(!name)return done({ok:false,summary:'No name to resolve.'});
   const r=dnsQuery(name,server);return done(r.ip?{ok:true,summary:`${name} → ${r.ip} (from ${server})`,details:{name,address:r.ip,server}}:{ok:false,summary:`DNS lookup for ${name} failed: ${r.why}`,details:{name,server}});}
  let dst=req.target;
  if(!isIp(dst)){const server=dnsServer(d);if(server){const r=dnsQuery(dst,server);if(!r.ip)return done({ok:false,summary:`Could not resolve ${dst}: ${r.why}`});out.push(`Resolved ${dst} → ${r.ip} via DNS ${server}`);dst=r.ip;}
   else{const ip=resolveIn(b,dst);if(!ip)return done({ok:false,summary:`Unknown host ${dst} (no DNS server configured)`});out.push(`Resolved ${dst} → ${ip} (local hosts table; no DNS server configured)`);dst=ip;}}
  const label=(s:string)=>`${req.app.toUpperCase()} ${s}`;
  if(proto==='udp'){
   const L7:Record<string,[string,[string,string][]]>={ntp:['NTP mode 3 (client) request',[['LI/VN/Mode','0/4/3 (client)'],['Stratum','0'],['Poll','6']]],snmp:[`SNMP get-request community "${req.password??'public'}" sysName.0`,[['Version','2c'],['Community',req.password??'public'],['PDU','get-request'],['OID','1.3.6.1.2.1.1.5.0 (sysName)']]],syslog:[`Syslog <189> %SYS-5-CONFIG_I from ${d.name}`,[['Facility/Severity','local7.notice (189)'],['Message',`%SYS-5-CONFIG_I: Configured from console by console (${d.name})`]]],tftp:[`TFTP RRQ "${req.name??'startup-config'}" octet`,[['Opcode','1 (RRQ)'],['Filename',req.name??'startup-config'],['Mode','octet']]]};
   const [lab,fields]=L7[req.app];const o=xmit(d,{src:'',dst,ttl:initTtl(d),proto:'udp',sport:req.app==='ntp'?123:req.app==='syslog'?514:sport,dport,type:0,code:0,size:80,seq:1,kind:K,label:lab,l7:{layer:req.app.toUpperCase(),fields}});
   if(o.status!=='delivered'||!o.dev)return done({ok:false,summary:`${req.app.toUpperCase()} to ${dst} failed: ${errText(o)}`});const sv=o.dev,reply=(lab2:string,f:[string,string][])=>sendR(sv,{src:dst,dst:o.pkt.src,ttl:initTtl(sv),proto:'udp',sport:dport,dport:o.pkt.sport??sport,type:0,code:0,size:80,seq:1,kind:K,label:lab2,l7:{layer:req.app.toUpperCase(),fields:f}});
   if(!listening(sv,req.app)){if(req.app==='snmp'){return done({ok:false,summary:`SNMP: no response from ${dst} (agent not configured)`});}sendIp(c,rec,sv,{src:dst,dst:o.pkt.src,ttl:initTtl(sv),proto:'icmp',type:3,code:3,size:56,seq:1,kind:'ICMP'});return done({ok:false,summary:`${req.app.toUpperCase()}: ${dst} port ${dport}/udp unreachable (no ${req.app} service)`});}
   if(req.app==='syslog')return done({ok:true,summary:`Syslog message delivered to ${dst}:514 (UDP, no acknowledgement)`,details:{server:dst}});
   if(req.app==='ntp'){const st=svc(sv)!.ntp!.stratum??8;const r=reply(`NTP mode 4 (server) stratum ${st}`,[['LI/VN/Mode','0/4/4 (server)'],['Stratum',String(st)],['Reference ID',st===1?'GPS':ip0(sv)??'']]);return done(r.status==='delivered'?{ok:true,summary:`Clock synchronized to ${dst}, stratum ${st+1} (server stratum ${st})`,details:{server:dst,stratum:String(st)}}:{ok:false,summary:'NTP response lost: '+r.reason});}
   if(req.app==='snmp'){const com=svc(sv)!.snmp!.communities!.find(x=>x.name===(req.password??'public'));if(!com)return done({ok:false,summary:`SNMP: no response from ${dst} (wrong community — agent drops the request and sends an authenticationFailure trap)`});
    const r=reply(`SNMP get-response sysName.0 = ${sv.name}`,[['PDU','get-response'],['Error status','noError(0)'],['sysName.0',sv.name]]);return done(r.status==='delivered'?{ok:true,summary:`SNMP sysName.0 = ${sv.name} (community ${com.name}, ${com.mode})`,details:{sysName:sv.name,sysLocation:svc(sv)!.snmp!.location??'',sysContact:svc(sv)!.snmp!.contact??''}}:{ok:false,summary:'SNMP response lost'});}
   const r=reply(`TFTP DATA block 1`,[['Opcode','3 (DATA)'],['Block','1']]);return done(r.status==='delivered'?{ok:true,summary:`TFTP: received ${req.name??'startup-config'} from ${dst}`}:{ok:false,summary:'TFTP data lost'});}
  // ---- TCP: three-way handshake, then the application exchange
  const isn=hash(from+dst+sport)>>>1,ssn=hash(dst+from+dport)>>>1;let cseq=isn,sseq=ssn;
  const tx=(src:Device,from_:string,to:string,sp:number,dp:number,flags:string,lab?:string,l7?:{layer:string;fields:[string,string][]},len=0,mss?:number)=>{const cl=src===d,dlen=cl&&len>0&&req.size?req.size:len;const p:Pkt={src:from_,dst:to,ttl:cl&&req.ttl?req.ttl:initTtl(src),proto:'tcp',sport:sp,dport:dp,tcp:{seq:src===d?cseq:sseq,ack:src===d?sseq:cseq,flags,window:src===d?64240:65535,...(mss?{mss}:{})},type:0,code:0,size:40+dlen,seq:1,kind:K,label:lab,l7,...(cl&&req.df?{df:true}:{})};
   const o=src===d?xmit(src,p):sendR(src,p);if(src===d)cseq+=len||(flags.includes('SYN')||flags.includes('FIN')?1:0);else sseq+=len||(flags.includes('SYN')||flags.includes('FIN')?1:0);return o;};
  const ev0=rec.events.length;const syn=tx(d,'',dst,sport,dport,'SYN',undefined,undefined,0,1460);if(syn.status!=='delivered'||!syn.dev){
   /* refused on the way in by the management VLAN's filter: say why and how to admit this host (src/net/mgmtAccess.ts) */
   const mv=rec.events.slice(ev0).find(e=>e.action==='drop'&&new RegExp(`denied by ACL ${PROTECT_MGMT_ACL}\\b`).test(e.reason??''));const gw=mv?at(b,mv.device):undefined;const src0=(isHostDev(d)?hostAddressOf(d).ip:undefined)??syn.pkt.src;
   return done({ok:false,summary:`${req.app.toUpperCase()} to ${dst}:${dport} failed: ${errText(syn)}${gw&&src0?`\n${vlanTeach(gw,src0,dst)}`:''}`});}
  // the server sees the (possibly NAT/hairpin-translated) source `me`; the client keeps sending from its own address, so every
  // later segment matches the same NAT/firewall session as the SYN
  const mine=(isHostDev(d)?hostAddressOf(d).ip:undefined)??syn.pkt.src;
  /* the server answers from its own address and port as the SYN reached it (after any VIP / port-forward / load-balancer DNAT); the
     firewall's session translates the reply back to the public address */
  const sv=syn.dev,me=syn.pkt.src,rsp=syn.pkt.sport??sport,sAddr=syn.pkt.dst||dst,sPort=syn.pkt.dport??dport,back=(flags:string,lab?:string,l7?:{layer:string;fields:[string,string][]},len=0,mss?:number)=>tx(sv,sAddr,me,sPort,rsp,flags,lab,l7,len,mss);
  const pubWeb=isInternetNode(c,sv)&&(req.app==='http'||req.app==='https')&&sameNet(dst,PUB_NET,PUB_MASK);
  if((req.app==='ssh'||req.app==='telnet')&&fosNoAdmin(sv,sAddr))return done({ok:false,summary:'% Connection timed out; remote host not responding'}); /* no answer, no trusted-host advice: the outside port offers no admin login to anyone */
  /* FTD: the CLI's ssh-access-list covers only the Management interface; SSH on a data interface is turned on from FDM (System Settings › Management
     Access › Data Interfaces) or FMC, which the lab does not model, so a session to a data address is refused with that reason (not an IOS key message) */
  if((req.app==='ssh'||req.app==='telnet')&&cliFlavor(sv)==='ftd'&&sv.net&&!mgmtIps(sv.net).includes(sAddr)){back('RST, ACK');return done({ok:false,summary:`% Connection refused by remote host (${sAddr} is a data interface of ${sv.name}: SSH there is enabled from Firepower Device Manager or FMC, which this lab does not model. The FTD CLI's ssh-access-list covers only the Management interface${mgmtIps(sv.net)[0]?` (${mgmtIps(sv.net)[0]})`:'; give it an address with configure network ipv4 manual'}).)`});}
  if(!listening(sv,req.app)&&!pubWeb){back('RST, ACK');return done({ok:false,summary:`% Connection refused by remote host (${dst} port ${dport}/tcp closed — TCP RST)`});}
  {const g=req.app==='ssh'||req.app==='telnet'?mgmtGate(sv,sAddr):undefined; /* sAddr: the box's own address the SYN reached (PAN-OS / FTD lists cover only their management interface) */if(g&&!evalAcl(g.acl,{src:me,dst,proto:'tcp',dport}).permit){if(!g.drop)back('RST, ACK');
   return done({ok:false,summary:mgmtRefusal(sv,g,req.app as 'ssh'|'telnet',me)});}} /* who may log in, per OS (src/net/mgmtAccess.ts): teach how to open it, not only that it is shut (Ian, 2026-12-12) */
  const sa=back('SYN, ACK',undefined,undefined,0,1460);if(sa.status!=='delivered')return done({ok:false,summary:'SYN-ACK lost: '+sa.reason});tx(d,mine,dst,sport,dport,'ACK');out.push(`TCP connection established ${me}:${sport} → ${dst}:${dport}`);
  if(req.app==='http'||req.app==='https'){
   if(req.app==='https'&&(faultOn(c.b,'ntp-drift',d.id)||faultOn(c.b,'ntp-drift',sv.id)))return done({ok:false,summary:`TLS handshake failed: certificate is not yet valid (clock skew of about 7 hours on ${faultOn(c.b,'ntp-drift',d.id)?d.name:sv.name})`});
   if(req.app==='https'){tx(d,mine,dst,sport,dport,'PSH, ACK','TLS 1.3 ClientHello',{layer:'TLS',fields:[['Record','Handshake'],['Type','ClientHello'],['Version','TLS 1.3'],['SNI',req.target]]},220);back('PSH, ACK','TLS 1.3 ServerHello + Certificate',{layer:'TLS',fields:[['Type','ServerHello'],['Cipher','TLS_AES_128_GCM_SHA256'],['Certificate',`CN=${sv.name}`]]},1400);out.push('TLS 1.3 session established (TLS_AES_128_GCM_SHA256)');}
   const title=pubWeb?`${isIp(req.target)?dst:req.target} (public web)`:svc(sv)?.http?.title??`${sv.name} — It works!`;tx(d,mine,dst,sport,dport,'PSH, ACK',`HTTP GET / HTTP/1.1`,{layer:'HTTP',fields:[['Request','GET / HTTP/1.1'],['Host',req.target],['User-Agent','AtlasBrowser/1.0']]},120);
   const r=back('PSH, ACK','HTTP/1.1 200 OK',{layer:'HTTP',fields:[['Status','200 OK'],['Content-Type','text/html'],['Title',title]]},900);tx(d,mine,dst,sport,dport,'FIN, ACK');back('FIN, ACK');tx(d,mine,dst,sport,dport,'ACK');
   return done(r.status==='delivered'?{ok:true,summary:`HTTP/1.1 200 OK — "${title}"`,details:{status:'200',title,server:dst,secure:String(req.app==='https')}}:{ok:false,summary:'HTTP response lost: '+r.reason});}
  if(req.app==='ssh'||req.app==='telnet'){
   const ios=!isHostDev(sv),vty=sv.net?.vty??(sv.net?.lines?.vty?{transport:(sv.net.lines.vty.transport??'ssh telnet').split(/\s+/).filter(x=>x==='ssh'||x==='telnet') as ('ssh'|'telnet')[],login:sv.net.lines.vty.login===false?'none' as const:'line' as const}:undefined);
   if(ios&&vty&&!vty.transport.includes(req.app)){back('RST, ACK');return done({ok:false,summary:`% Connection refused by remote host (transport input does not include ${req.app})`});}
   if(req.app==='ssh'){if(ios&&cliFlavor(sv)!=='ftd'&&(!sv.net?.domain||(sv.net?.rsaKeyBits??0)<768)&&svc(sv)?.ssh?.version!==1){ /* an FTD makes its own host key: no `ip domain-name` / RSA step */back('RST, ACK');return done({ok:false,summary:`% Connection refused: SSH v2 needs ip domain-name and an RSA key of at least 768 bits on ${sv.name}`});}
    back('PSH, ACK','SSH-2.0-Cisco-1.25',{layer:'SSH',fields:[['Protocol','SSH-2.0'],['Software',ios?'Cisco-1.25':'OpenSSH_9.6']]},20);tx(d,mine,dst,sport,dport,'PSH, ACK','SSH-2.0-AtlasSSH',{layer:'SSH',fields:[['Protocol','SSH-2.0']]},20);
    back('PSH, ACK','SSH key exchange (curve25519-sha256, aes128-ctr)',{layer:'SSH',fields:[['KEX','curve25519-sha256'],['Cipher','aes128-ctr'],['Host key',`ssh-rsa ${sv.net?.rsaKeyBits??2048} bits`]]},600);}
   else{back('PSH, ACK','Telnet IAC negotiation + Username:',{layer:'Telnet',fields:[['Options','WILL ECHO, WILL SUPPRESS-GO-AHEAD'],['Data','User Access Verification']]},40);out.push('Warning: Telnet sends the username and password in clear text.');}
   const login=vty?.login??(isHostDev(sv)?'local':'line'),users=sv.net?.users??[];let ok=false,why='';
   if(login==='none')ok=true;else if(login==='local'){const u=users.find(x=>x.name===req.user);ok=!!u&&(u.secret===undefined||secretOk(u as never,req.password??''));why=u?'% Authentication failed (wrong password)':`% Authentication failed (no local user "${req.user??''}")`;if(isHostDev(sv)&&!users.length){ok=!!req.user;why='% Permission denied';}}
   else{const pw=sv.net?.lines?.vty?.password;if(!pw){why='% Password required, but none set';}else{ok=pw===req.password;why='% Bad passwords';}}
   tx(d,mine,dst,sport,dport,'PSH, ACK',`${req.app.toUpperCase()} authentication (user ${req.user??'-'})`,{layer:req.app==='ssh'?'SSH':'Telnet',fields:[['Method',req.app==='ssh'?'password (encrypted)':'cleartext'],['User',req.user??''],...(req.app==='telnet'?[['Password',req.password??''] as [string,string]]:[])]},60);
   if(!ok){back('FIN, ACK');return done({ok:false,summary:why});}
   back('PSH, ACK',`${req.app.toUpperCase()} session open: ${sv.name}${ios?'>':'$'}`,{layer:req.app==='ssh'?'SSH':'Telnet',fields:[['Result','success'],['Prompt',`${sv.name}${ios?'>':'$'}`]]},30);
   return done({ok:true,summary:`${req.app==='ssh'?'SSH':'Telnet'} session to ${sv.name} (${dst}) as ${req.user??'(line password)'}`,details:{server:dst,encrypted:String(req.app==='ssh')},session:{device:sv.id,user:req.user??''}});}
  // FTP
  back('PSH, ACK','FTP 220 Service ready',{layer:'FTP',fields:[['Reply','220 (vsFTPd) ready']]},30);tx(d,mine,dst,sport,dport,'PSH, ACK',`FTP USER ${req.user??'anonymous'}`,{layer:'FTP',fields:[['Command',`USER ${req.user??'anonymous'}`]]},20);
  const u=(sv.net?.users??[]).find(x=>x.name===req.user),okF=req.user===undefined||req.user==='anonymous'?true:!!u&&(u.secret===undefined||secretOk(u as never,req.password??''));
  back('PSH, ACK',okF?'FTP 230 Login successful':'FTP 530 Login incorrect',{layer:'FTP',fields:[['Reply',okF?'230 Login successful.':'530 Login incorrect.']]},30);
  return done(okF?{ok:true,summary:`FTP: logged in to ${dst} as ${req.user??'anonymous'}`,session:{device:sv.id,user:req.user??'anonymous'}}:{ok:false,summary:'530 Login incorrect.'});
 }
 const self:NetRuntimeX=({
  protocolHellos:(b:Board,opts?:{protocols?:HelloProto[]})=>{const c=ctxOf(b);const ts=new Map<string,{id:string;up:boolean}[]>();
   return protocolHellos(c,b,opts,{neighborOf:(id,p)=>portDetail(b,self,id,p)?.neighbor as NeighborView|undefined,trackDown:(id,o)=>{let l=ts.get(id);if(!l){l=trackState(b,id) as {id:string;up:boolean}[];ts.set(id,l);}return l.some(z=>String(z.id)===String(o)&&!z.up);}});},
  stpRootPath:(b:Board,id:string,v:number)=>stpRootWalk(ctxOf(b),id,v),
  ping,traceroute,dhcpRenew,arp,macTable,ipBrief,ospfNeighbors,ospfHellos,snoopStats,sdwanStatus,lbStatus,portDetail:(b:Board,id:string,p:string)=>portDetail(b,self,id,p),pbrCounters:(_b:Board,id:string)=>pbrCounters(id),qosCounters,pppoeSessions,aaaLogin,mailSend,mailReceive,trackState,serialInfo,vtpStatus,snoopBindings,routes6,nd6:nd6Table,ipv6Brief,hostAddress6,ospfv3Neighbors,ipv6Problems,ripDatabase,eigrpNeighbors,eigrpTopology,
  isisNeighbors:(b:Board,id:string)=>(ctxOf(b).isis?.neighbors.get(id)??[]).map(x=>({...x})),
  isisDatabase:(b:Board,id:string)=>(ctxOf(b).isis?.lsdb.get(id)??[]).map(x=>({...x,prefixes:[...x.prefixes],neighbors:[...x.neighbors]})),
  bfdNeighbors:(b:Board,id:string)=>{const c=ctxOf(b);const d=at(b,id);if(!d)return [];const reach=new Map<string,Set<string>>();for(const x of b.devices)for(const i of c.ifs.get(x.id)??[]){if(i.kind==='loop'||!i.up)continue;const r=deliver(c,null,null,i,{src:i.mac,dst:'ff:ff:ff:ff:ff:ff',kind:'BFD',summary:'',l3:[]});reach.set(i.key,new Set(r.map(z=>z.key)));}return computeBfdNeighbors(b,d,c.ifs as never,(ak,bk)=>Boolean(reach.get(ak)?.has(bk)));},
  clearArp(id?:string){arpEpoch++;if(id)arps.delete(id);else arps.clear();},
  routes:(b,id)=>{ctxOf(b);return routesFor(b,id).map(r=>{const k=`${id}|${r.code}|${r.prefix}|${r.mask}|${r.nextHop??''}`;let t=routeSeen.get(k);if(t===undefined){t=clock;routeSeen.set(k,t);}return {...r,age:Math.floor((clock-t)/1000)};});},
  clearErrDisable:(id:string,port:string)=>clearErr(id,port),
  request,
  syslog:(id:string)=>[...(logRing.get(id)??[])],
  /** v45 multicast: send a stream from a host to a group (IGMP snooping + PIM-SM trees, RPF checks); remembers the source for (S,G) state */
  mcastSend:(b:Board,from:string,group:string,opts:{count?:number;ttl?:number}={})=>{const c=ctxOf(b);const d=at(b,from);if(!d||!isMcast(group))return {events:[],ok:false,output:[`% ${group} is not an IPv4 multicast group (224.0.0.0/4)`],receivers:[],missed:[]};
   mcastSrc.set(group,from);const st=mcastOf(c);const r=runMcast(c,st,at(c.b,from)??d,group,opts.count??1,opts.ttl??32);return {events:r.events,ok:r.ok,output:r.output,receivers:r.receivers,missed:r.missed};},
  mroutes:(b:Board,id:string)=>(mcastOf(ctxOf(b)).mroutes.get(id)??[]).map(m=>({...m,outgoing:[...m.outgoing]})),
  igmpGroups:(b:Board,id:string)=>(mcastOf(ctxOf(b)).igmp.get(id)??[]).map(x=>({...x})),
  igmpSnoopingGroups:(b:Board,id:string)=>(mcastOf(ctxOf(b)).snoop.get(id)??[]).map(x=>({...x,ports:[...x.ports]})),
  pimNeighbors:(b:Board,id:string)=>(mcastOf(ctxOf(b)).pimNbrs.get(id)??[]).map(x=>({...x})),
  mcastIssues:(b:Board)=>mcastOf(ctxOf(b)).issues.map(x=>({...x})),
  /** `show access-session` / `show authentication sessions`: per port method, status, VLAN, server and why */
  authSessions:(b:Board,id:string)=>hasAuthPorts(b)?(nacResolve(b).sessions.get(id)??[]).map(x=>({...x,...(x.tries?{tries:x.tries.map(t=>({...t}))}:{})})):[],
  vrfRoutes:(b:Board,id:string,vrf:string)=>{const c=ctxOf(b);const d=at(b,id);return d?vrfRib(c,d,vrf).map(r=>({...r})):[];},
  ldpNeighbors:(b:Board,id:string)=>(ctxOf(b).vpn?.ldp.get(id)??[]).map(x=>({...x})),
  lfib:(b:Board,id:string)=>[...(ctxOf(b).vpn?.lfib.get(id)?.values()??[])].sort((x,y)=>x.inLabel-y.inLabel).map(e=>({inLabel:e.inLabel,outLabel:e.outLabel,prefix:e.prefix,len:e.mask?maskLen(e.mask):0,...(e.iface?{iface:e.iface}:{}),...(e.nextHop?{nextHop:e.nextHop}:{}),...(e.vrf?{vrf:e.vrf}:{})})),
  vpnv4Table:(b:Board,id:string)=>(ctxOf(b).vpn?.vpnv4.get(id)??[]).map(r=>({...r,rtExport:[...r.rtExport],vrfsImported:[...r.vrfsImported],asPath:[...r.asPath]})),
  /** `show ip bgp`: every path per prefix with its attributes, which one won and why (bgp.ts best-path order) */
  /** HSRP/VRRP groups this device is active for in the live view (election with incumbency and preempt, A083) */
  fhrpActive:(b:Board,id:string)=>{const c=ctxOf(b);return (c.ifs.get(id)??[]).flatMap(i=>i.vip&&i.fhrp?[{group:i.fhrp.group,iface:i.fhrp.iface}]:[]);},
  bgpTable:(b:Board,id:string,vrf?:string)=>{const c=ctxOf(b);const t=vrf?c.vpn?.vrfBgp.get(id+'|'+vrf):c.bgpTable?.get(id);return (t??[]).map(x=>({prefix:x.prefix,len:x.len,paths:x.paths.map(p=>({nextHop:p.nextHop,metric:p.med,localPref:p.localPref,weight:p.weight,asPath:[...p.asPath],origin:p.origin,communities:[...p.communities],ibgp:p.ibgp,...(p.fromRrClient?{fromRrClient:true}:{}),...(p.originator?{originator:p.originator}:{}),...(p.clusterList?.length?{clusterList:[...p.clusterList]}:{}),valid:p.valid,best:!!p.best,...(p.multipath?{multipath:true}:{}),reason:p.reason??'',...(p.from?{from:p.from}:{}),routerId:p.routerId,igpMetric:p.igpMetric,local:p.local}))}));},
  /** the typed, vendor-formatted event stream (every device, or one) — refreshes the engine's view of `b` first */
  events:(b:Board,id?:string)=>{ctxOf(b);const out:NetEvent[]=[];for(const r of evRing){if(id&&r.dev!==id)continue;const d=at(b,r.dev);if(!d)continue;const e=makeEvent(d,r.t,r.msg,r.seq,r.wall,r.stamp);if(e)out.push(e);}return out;},
  svl:(b:Board,id:string)=>{const d=at(b,id);if(!d)return {formed:false,role:'standalone' as const,reason:'unknown device'};const x=svlState(b,d);return {formed:x.formed,role:x.role,peer:x.peer?.id,dualActive:x.dualActive,recovery:x.recovery,reason:x.reason};},
  cpu:(b:Board,id:string)=>{const c=ctxOf(b);const x=c.cpu?.get(id);return x?{pct:x.pct,pps:x.pps,reason:x.reason}:{pct:6,pps:0,reason:'idle'};},
  fail:(b:Board,id:string,opts:{recoverAfterS?:number}={})=>{
   // SPF back-off: runs within the throttle window (max wait × 2) escalate the next SPF delay
   const recent=(dev:string)=>{const mx=((at(b,dev)?.net?.ospf as {spf?:{max?:number}}|undefined)?.spf?.max)??5000;return (spfRuns.get(dev)??[]).filter(t=>clock-t<mx*2).length;};
   const r=failTimeline(b,id,opts.recoverAfterS,recent);for(const x of r.items)if(x.kind==='ospf')for(const dv of [x.active,x.backup!])spfRuns.set(dv,[...(spfRuns.get(dv)??[]),clock]);
   for(const x of r.items)if(x.active===id&&x.backup)outages.push({start:clock,end:clock+x.failoverMs,backups:new Set([x.backup]),failed:id,why:`${x.scope}: ${x.detail}`});
   const board:Board={...b,devices:b.devices.map(d=>d.id===id?{...d,power:opts.recoverAfterS!==undefined}:d)};
   for(const x of r.items){if(x.active!==id||!x.backup)continue;const msg=x.kind==='hsrp'?`%HSRP-5-STATECHANGE: ${x.scope} state Standby -> Active (after ${x.failoverMs/1000} s hold)`:x.kind==='vrrp'?`%VRRP-6-STATECHANGE: ${x.scope} state Backup -> Master (master-down ${x.failoverMs/1000} s)`:x.kind==='ha'?`HA: ${x.scope} failover — this unit is now primary (${x.failoverMs} ms)`:x.kind==='mlag'?`%MLAG-4-PEER_DOWN: ${x.scope} peer lost, forwarding on local members`:x.kind==='ospf'?`%OSPF-5-ADJCHG: ${x.scope} from FULL to DOWN, Neighbor Down: Dead timer expired`:`%BGP-5-ADJCHANGE: ${x.scope} Down - BGP Notification sent, hold time expired`;log(x.backup,msg);}
   const kindOf=(e:string):PduKind=>/^HSRP/.test(e)?'HSRP':/^VRRP/.test(e)?'VRRP':/^OSPF/.test(e)?'OSPF':/^BGP/.test(e)?'BGP':/^MLAG/.test(e)?'LACP':/^HA/.test(e)?'HA':'ICMP';
   const events:SimEvent[]=r.timeline.map((t,i)=>({seq:i,time:t.tMs,device:t.device??id,kind:kindOf(t.event),summary:t.event,layers:{in:[],out:[`Convergence: ${t.event}`]},action:i===0?'drop':'send'}));
   return {board,...r,events};},
  roam:(b:Board,id:string,to:{x:number;y:number})=>{const before=wifiAssociations(b).find(w=>w.client.id===id);
   const moved:Board={...b,devices:b.devices.map(d=>d.id===id?{...d,x:to.x,y:to.y,net:{...d.net,wifi:{...d.net!.wifi!,...(before?.ap?{ap:before.ap.id}:{})}}} as Device:d)};
   const after=wifiAssociations(moved).find(w=>w.client.id===id);const roamed=!!after?.ap&&after.ap.id!==before?.ap?.id;
   const ss=after?.ap?.net?.ssids?.find(x=>x.name===after.ssid) as {ft?:boolean;security?:string;rrm?:boolean;btm?:boolean}|undefined;const ent=/enterprise|802\.1x|eap/i.test(String(ss?.security??''));
   const method=!roamed?'none':ss?.ft?'FT (802.11r) fast transition':ent?'full 802.1X/EAP authentication':'WPA2/3-PSK 4-way handshake';const timeMs=!roamed?0:ss?.ft?40:ent?450:120;
   const board:Board={...moved,devices:moved.devices.map(d=>d.id===id&&after?.ap?{...d,net:{...d.net,wifi:{...d.net!.wifi!,ap:after.ap.id}}} as Device:d)};
   if(roamed)log(after!.ap!.id,`%DOT11-6-ROAMED: ${at(b,id)?.name} roamed from ${before?.ap?.name??'(none)'} (${before?.rssi??'?'} dBm) to ${after!.ap!.name} (${after!.rssi} dBm) using ${method} in ${timeMs} ms`);
   return {board,from:before?.ap?.id,to:after?.ap?.id,rssiBefore:before?.rssi,rssiAfter:after?.rssi,band:after?.band,rateMbps:after?.rateMbps,roamed,method,timeMs,
    note:!after?.ap?after?.reason??'not associated':roamed?(timeMs>100?`${timeMs} ms gap: a voice call hears a glitch; enable 802.11r (fast transition) for roams under 50 ms`:'seamless for voice'):(before?.ap&&(after?.rssi??0)<-70?`sticky client: stays on ${after?.ap?.name} at ${after?.rssi} dBm (no 802.11k/v steering)`:'no roam needed')};},
  radar:(b:Board,apId:string,opts:{toDfs?:boolean}={})=>{const ap=at(b,apId);const r=(ap?.net?.radio??{}) as {ch5?:number;cacUntil?:number};const ch=r.ch5??36;
   if(!ap||!isDfs(ch))return {board:b,detected:false,reason:`radar detection only applies on DFS channels (52–144); ${ap?.name??apId} is on channel ${ch}`,moved:[] as string[]};
   const to=opts.toDfs?(ch===100?52:100):36;const before=wifiAssociations(b);
   const board:Board={...b,devices:b.devices.map(d=>d.id===apId?{...d,net:{...d.net,radio:{...r,ch5:to,...(isDfs(to)?{cacUntil:60}:{cacUntil:undefined})}}} as Device:d)};
   const after=wifiAssociations(board);const moved=before.filter(x=>x.ap?.id===apId&&x.band==='5').map(x=>{const y=after.find(z=>z.client.id===x.client.id);return `${x.client.name}: ${y?.ap?`${y.ap.name} ${y.band} GHz`:'disconnected'}`;});
   log(apId,`%DOT11-4-RADAR_DETECTED: radar on channel ${ch} — ${isDfs(to)?`moving to DFS channel ${to}: 60 s channel availability check, 5 GHz off`:`channel switch announcement to ${to}`}`);
   return {board,detected:true,from:ch,to,cacS:isDfs(to)?60:0,moved,reason:isDfs(to)?'5 GHz radio silent for the 60 s CAC: clients fall back to 2.4 GHz or neighbouring APs':'clients follow the channel switch announcement (802.11h)'};},
  haStatus:(b:Board,id:string)=>{const c=ctxOf(b);const d=at(b,id);if(!d)return {role:'standalone' as const,state:'down' as const,reason:'unknown device'};const roles=haRoles(b,(x,p)=>!!c.peer.get(x.id+'|'+p)?.link.up);const r=roles.get(id);
   if(!r||r.role==='standalone')return {role:'standalone' as const,state:'down' as const,reason:r?.reason??'HA not configured'};
   const g={failovers:haFailoverCount(r.group)};
   return {role:r.role==='active'?'primary' as const:'secondary' as const,peer:r.peer,state:r.split?'out-of-sync' as const:r.reason.startsWith('not eligible')?'down' as const:'in-sync' as const,reason:r.reason,sessionSync:r.pickup,failovers:g.failovers};},
  vpnSas:(b:Board,id:string)=>{const d=at(b,id);if(!d)return [];const c=ctxOf(b);return vpnPaths(c,d).filter(p=>p.kind==='ipsec').map(p=>{const st=saStats.get(p.sa);const t=ipsecOf(d).find(x=>x.name===p.name)!;
   return {name:p.name,peer:t.peer,state:p.reason?(p.reason==='negotiating'?'connecting' as const:'down' as const):'up' as const,...(p.reason?{reason:p.reason}:{}),...(p.reason?{}:{ikeSpi:spi(p.sa+'ike'),inSpi:spi(p.sa+'in'),outSpi:spi(p.sa+'out'),natT:!!p.natT,overhead:p.overhead,mtu:p.mtu}),pktsEnc:st?.enc??0,pktsDec:st?.dec??0,bytesEnc:st?.bEnc??0,bytesDec:st?.bDec??0,...(st?.up!==undefined?{upSince:st.up}:{})};});},
  wgPeers:(b:Board,id:string)=>{const d=at(b,id);if(!d)return [];const c=ctxOf(b);return vpnPaths(c,d).filter(p=>p.kind==='wireguard').map(p=>{const pk2=p.sa.split('|').at(-1)!;const st=saStats.get(p.sa);
   return {iface:p.name,publicKey:pk2,...(p.outerDst&&!p.reason?{endpoint:`${p.outerDst}:${p.port}`}:{}),...(!p.reason?{latestHandshakeS:Math.max(1,Math.round((clock-(st?.up??clock))/1000))%120}:{}),...(p.reason?{reason:p.reason}:{}),rx:st?.bDec??0,tx:st?.bEnc??0};});},
  inject:(b:Board,f:{cause:Cause;target:FaultTarget;hidden?:boolean})=>{const r=injectFault(b,f.cause,f.target);return f.hidden?setFaultHidden(r,faultsOf(r).at(-1)!.id,true):r;},
  clear:(b:Board,which?:string|{cause:Cause;target?:FaultTarget})=>clearFault(b,which),
  faults:(b:Board)=>liveFaults(b).map(f=>({id:f.id,cause:f.cause,target:f.target,hidden:!!f.hidden,title:f.hidden?'Mystery fault':catalogEntry(f.cause).title,symptom:symptomOf(b,f),detect:detectFor(b,f)})),
  reveal:(b:Board,id:string,hidden=false)=>setFaultHidden(b,id,hidden),
  counters:(b:Board,id:string,port?:string)=>{const c=ctxOf(b);const ph=c.phys.filter(x=>(x.device===id||x.peer===id)&&(!port||x.port===port||c.b.cables.find(k=>k.id===x.cable&&((k.a.device===id&&k.a.port===port)||(k.b.device===id&&k.b.port===port)))));
   const crc=ph.reduce((t,x)=>t+(x.crcPerMin??0),0),late=ph.some(x=>x.kind==='duplex'&&x.device===id)?240:0,flaps=ph.filter(x=>x.kind==='flap').length*12;
   const drops=faultOn(b,'microburst',id)?1800:0,pause=faultOn(b,'pfc-storm',id)?1e6:0;return {inputErrors:crc+late,crc,lateCollisions:late,linkFlaps:flaps,outputDrops:drops,pfcPauseRx:pause,unidirectional:faultsOf(b).some(f=>f.cause==='unidirectional'&&c.b.cables.some(k=>k.id===f.target.cable&&(k.a.device===id||k.b.device===id)))};},
  performance:(b:Board,flows?:Flow[])=>performanceReport(b,flows),
  traffic:(b:Board,flows:Flow[])=>{ctxOf(b);const r=simulateTraffic(b,flows);for(const e of r.security){const d=at(b,e.device);const f=flows.find(x=>x.id===e.flow);log(e.device,`%IPS-${e.severity==='high'?2:4}-SIGNATURE: [1:${e.sid}:1] ${e.name} [Classification: ${e.severity}] {${(f?.proto??'').toUpperCase()}} ${f?.src??''} -> ${f?.dst??''}${f?.dport?':'+f.dport:''} — ${e.action==='blocked'?'dropped (IPS)':'alert only (IDS)'} on ${d?.name??e.device}`);}return r;},
  aiJob:(x:Board|AiJobOpts,y?:AiJobOpts)=>{const b='devices' in x?x:lastBoard,o='devices' in x?y!:x;if(!b)throw new Error('aiJob: no board yet (pass the board as the first argument)');return aiJob(b,o);},
  thermal:(b:Board,id:string)=>thermals(b).get(id),
  logs:(b,id)=>{const c=ctxOf(b);const d=at(b,id);if(d&&isHostDev(d))return faultsOf(c.b).filter(f=>f.target.device===id).flatMap(f=>f.hidden?symptomLogs(f,d.name,f.target.port):[catalogEntry(f.cause).log(d.name,f.target.port)]); /* host/AP event log */return [...(logRing.get(id)??[])];},
  etherChannels:(b:Board,id:string)=>{ctxOf(b);return ecView(b,id);},
  ospfInterfaces:(b:Board,id:string)=>{ctxOf(b);return ospfIfView(b,id);},
  ospfDatabase:(b:Board,id:string)=>{ctxOf(b);return ospfDbView(b,id,Math.floor(clock/1000));},
  bgpNeighbors:(b:Board,id:string)=>{ctxOf(b);const dv=at(b,id);return bgpView(b,id,(peer,up)=>{const k=id+'|'+peer,e=bgpSeen.get(k);
   /* a session already up when first seen has been up since shortly after the router booted (deterministic per peer); a change starts the clock at 0 */
   if(!e){const since=up?bgpUpSince(dv,peer):0;bgpSeen.set(k,{up,t:clock-since*1000});return since;}
   if(e.up!==up){bgpSeen.set(k,{up,t:clock});return 0;}return Math.floor((clock-e.t)/1000);});},
  fwSessions:(id:string)=>[...fwSess.values()].filter(x=>x.dev===id),
  aclHits:(b:Board,id:string)=>{const d=at(b,id),out:{acl:string;seq:number|'implicit';hits:number}[]=[];for(const [name,acl] of Object.entries(d?.net?.acls??{})){for(const r of acl.rules)out.push({acl:name,seq:r.seq,hits:aclHits.get(`${id}|${name}|${r.seq}`)??0});out.push({acl:name,seq:'implicit',hits:aclHits.get(`${id}|${name}|implicit`)??0});}return out;},
  natTranslations:(b:Board,id:string)=>{const d=at(b,id);return [...(d?.net?.nat?.static??[]).map(s=>({proto:'---',insideGlobal:s.outside,insideLocal:s.inside,outsideLocal:'---',outsideGlobal:'---'})),...(natTable.get(d?nk(d):id)??[]).map(e=>({proto:e.proto,insideGlobal:`${e.insideGlobal}:${e.globalPort}`,insideLocal:`${e.insideLocal}:${e.localPort}`,outsideLocal:`${e.outsideLocal}:${e.globalPort}`,outsideGlobal:`${e.outsideGlobal}:${e.globalPort}`}))];},
  portSecurity:(b:Board,id:string)=>{const d=at(b,id);return Object.entries(d?.net?.ifaces??{}).filter(([,c])=>c.portSecurity).map(([p,c])=>({port:shortIf(ifName(d!,p)),max:c.portSecurity!.max,current:(c.portSecurity!.macs?.length??0)+(secMacs.get(id+'|'+p)?.size??0),violations:secViol.get(id+'|'+p)??0,action:c.portSecurity!.violation,errDisabled:secDown.has(id+'|'+p),...(secLast.has(id+'|'+p)?{lastMac:secLast.get(id+'|'+p)}:{}),status:secDown.has(id+'|'+p)?'Secure-shutdown':'Secure-up',static:c.portSecurity!.macs??[]}));},stp:b=>stpFor(b),resolve:(b,n)=>resolveIn(b,n),
  hostAddress:(b,id)=>{const d=at(b,id);return d?hostAddressOf(d):{mode:'unset'};},
  clock:()=>clock,
 }) as NetRuntimeX;
 return self;
}
/* Stateless helpers (no runtime caches needed). */
export const routesFor=(b:Board,id:string):RouteEntry[]=>buildCtx(b).rib.get(id)??[];
export const stpFor=(b:Board):StpResult=>buildCtx(b).stpRes;
export const ospfNeighborsFor=(b:Board,id:string)=>createNetRuntime().ospfNeighbors(b,id);
export function resolveName(b:Board,n:string):string|undefined{return createNetRuntime().resolve(b,n);}
export {isL2Port};
export type {SimEvent};
