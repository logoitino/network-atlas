/* Packet Tracer parity batch 2b: the control plane as frames you can watch. Packet Tracer shows STP BPDUs, CDP, HSRP, RIP,
   EIGRP and OSPF hellos ticking through Simulation mode; Atlas computes those protocols directly, so this module sends ONE
   round of them as real simulated frames, built from the same state the CLI reports (the spanning-tree roles and root, the
   CDP/LLDP neighbour each side lists, the HSRP/VRRP election, the RIP adverts the neighbours learn from, the EIGRP and OSPF
   interfaces) — so a frame never says something `show` would contradict.
   Link-local layer 2 frames (BPDU, CDP, LLDP) go one hop and are consumed by the neighbour; routing-protocol hellos are
   multicast (or, RIPv1, broadcast) IP delivered over layer 2 like any other frame (switches flood them, STP-blocked ports
   drop them), and a device that receives one but does not take it drops it, saying why. */
import type {Board,Device} from '../board.ts';
import {at} from '../board.ts';
import type {SimEvent,SimResult,PduKind} from './types.ts';
import {headers,type Pdu} from './pdu.ts';
import {deliver,Rec,pk,egressTag,isL2Port,isRouterDev,stpPriority,stpIsMst,stpOff,mstRegion,stpBridgeOf,ripOn,eigrpOn,inList,ifCfgOf,fhrpProtoOf,cableComp,peerTunKey,type Ctx,type L3If} from './topology.ts';
import {stpModeOf} from './stpMode.ts';
import {discoveryOn} from './phys.ts';
import {portStat,macFor} from '../portTelemetry.ts';
import {orderedPorts,longIf,hostLabel,flavorOf} from '../cli/common.ts';
import {netOf,ip2n} from './ip.ts';
import {portProfile} from '../switching.ts';

export type HelloProto='STP'|'CDP'|'LLDP'|'HSRP'|'VRRP'|'RIP'|'EIGRP'|'OSPF'|'ISIS';
export const HELLO_PROTOS:HelloProto[]=['STP','CDP','LLDP','HSRP','VRRP','RIP','EIGRP','OSPF','ISIS'];
/** a round can be large on a data-center board; each protocol keeps at most this many frames sent (the output says so) */
export const HELLO_CAP=160;
/** what the far side's port card / `show cdp neighbors detail` shows about the sender (net/portDetail neighbor) */
export type NeighborView={protocol:'CDP'|'LLDP';deviceId:string;platform:string;capabilities:string[];portId:string;mgmtIp?:string;nativeVlan?:number;version?:string};
export type HelloDeps={neighborOf?:(device:string,port:string)=>NeighborView|undefined;trackDown?:(device:string,object:number)=>boolean};

const mcastMac=(ip:string)=>{const o=ip.split('.').map(Number);return `01:00:5e:${(o[1]&0x7f).toString(16).padStart(2,'0')}:${o[2].toString(16).padStart(2,'0')}:${o[3].toString(16).padStart(2,'0')}`;};
const BCAST_MAC='ff:ff:ff:ff:ff:ff';
const portIdx=(d:Device,p:string)=>orderedPorts(d).indexOf(p)+1;
const isHostish=(d:Device)=>!isRouterDev(d)&&d.kind!=='switch';
/** the box's management address, as `show lldp neighbors detail` prints it (cli/show ipAny) */
const ipAny=(x:Device)=>{const n=x.net as {host?:{ip?:string};lease?:{ip?:string};svis?:Record<string,{ip?:string}>;ifaces?:Record<string,{ip?:string}>}|undefined;return n?.host?.ip??n?.lease?.ip??Object.values(n?.svis??{}).find(s=>s.ip)?.ip??Object.values(n?.ifaces??{}).find(s=>s.ip)?.ip;};
/** LLDP capabilities, as `show lldp neighbors` prints them (cli/show showLldp) */
const lldpCaps=(x:Device)=>x.kind==='router'?'Router':x.kind==='switch'?'Bridge'+(x.net?.ipRouting?', Router':''):x.kind==='phone'?'Bridge, Telephone':x.kind==='ap'?'WLAN Access Point':'Station';
/** single-instance IEEE RSTP (Junos, Cumulus, NVOS, SONiC) vs Cisco-style per-VLAN PVST+ (IOS, NX-OS, EOS, AOS-CX rapid-pvst) */
const singleRstp=(d:Device)=>['junos','nvue','nvos','sonic'].includes(String(flavorOf(d)));

/** Root path cost, message age and root of one bridge for one VLAN: the cost of its root port plus its upstream bridge's,
    hop by hop until a bridge with no root port — the root of this bridge's own piece of the network. */
export function stpRootWalk(c:Ctx,id:string,v:number):{cost:number;age:number;root:string}{
 /* a stack is one bridge: its root port may sit on any member, and the root is named by the stack's representative */
 let cost=0,age=0,cur=id;const seen=new Set<string>();
 for(;;){const d=at(c.b,cur);if(!d)break;const br=stpBridgeOf(c.b,d);if(br.members.some(m=>seen.has(m.id))||seen.size>256){cur=br.rep.id;break;}br.members.forEach(m=>seen.add(m.id));
  const ids=new Set(br.members.map(m=>m.id)),rp=c.stpRes.ports.find(x=>ids.has(x.device)&&x.vlan===v&&x.role==='root');const pe=rp&&c.peer.get(pk(rp.device,rp.port));
  if(!rp||!pe){cur=br.rep.id;break;}
  cost+=rp.cost;age++;cur=pe.peer.dev.id;}
 return {cost,age,root:cur};}

export function protocolHellos(c:Ctx,b:Board,opts:{protocols?:HelloProto[]}={},deps:HelloDeps={}):SimResult{
 const want=new Set(opts.protocols??HELLO_PROTOS),rec=new Rec(),out:string[]=[],count=new Map<HelloProto,number>(),cut=new Set<HelloProto>();
 /** room for one more frame of this protocol? (once full, the next one marks it cut) */
 const room=(p:HelloProto)=>{if((count.get(p)??0)>=HELLO_CAP){cut.add(p);return false;}return true;};
 const sent=(p:HelloProto,n=1)=>count.set(p,(count.get(p)??0)+n);
 /** one hop, consumed at the far end (BPDU / CDP / LLDP): a send at this port, then the neighbour's receive or drop */
 const oneHop=(P:HelloProto,kind:PduKind,d:Device,p:string,pdu:Pdu,l2:{src:string;dst:string;tag:number|null},summary:string,arrive:(peer:Device,peerPort:string)=>{action:'receive'|'drop';reason?:string})=>{
  const pe=c.peer.get(pk(d.id,p));if(!pe||!pe.link.up||pe.link.stack||!room(P))return;
  const hs=headers(pdu,l2),l2line=`Layer 2: ${pdu.llc?'IEEE 802.3 + LLC':'Ethernet II'} ${l2.src} → ${l2.dst}${l2.tag!==null?` (802.1Q VLAN ${l2.tag})`:''}`;
  rec.emit({device:d.id,cable:pe.link.cables[0],fromPort:p,toPort:pe.peer.port,nextDevice:pe.peer.dev.id,kind,summary,layers:{in:[],out:[l2line,`Layer 1: Port ${longIf(d,p)}`]},headers:hs.map(h=>({...h,fields:h.fields.map(f=>[...f] as [string,string])})),action:'send'});rec.t+=0.05;
  const r=arrive(pe.peer.dev,pe.peer.port);
  rec.emit({device:pe.peer.dev.id,lastDevice:d.id,fromPort:pe.peer.port,kind,summary,layers:{in:[l2line,`Layer 1: Port ${longIf(pe.peer.dev,pe.peer.port)}`],out:[]},headers:hs,action:r.action,...(r.reason?{reason:r.reason}:{})});rec.t+=0.05;sent(P);};
 /** multicast / broadcast IP hello delivered over layer 2. `judge` says why a receiver does not take it (null = it does);
    a host never runs these protocols: its network card has not joined the group (or nothing listens on the port). */
 const flood=(P:HelloProto,from:L3If,src:string,dstIp:string,pdu:Pdu,summary:string,l3:string[],judge:(i:L3If)=>string|null)=>{
  if(!room(P))return;
  if(from.kind==='tun'){
   const ptk=peerTunKey(c,from);if(!ptk)return;
   const peerIf=[...c.ifs.values()].flat().find(x=>x.key===ptk);if(!peerIf)return;
   const hs=headers(pdu,{src:'00:00:00:00:00:00',dst:'00:00:00:00:00:00',tag:null});
   const tunL=[...l3,`Tunnel encapsulation: ${from.name} → ${peerIf.dev.name} ${peerIf.name}`];
   rec.emit({device:from.dev.id,fromPort:from.name,toPort:peerIf.name,nextDevice:peerIf.dev.id,kind:P as PduKind,summary:`${summary} (over ${from.name})`,layers:{in:[],out:tunL},headers:hs,action:'send'});rec.t+=0.05;
   const why=judge(peerIf);
   rec.emit({device:peerIf.dev.id,lastDevice:from.dev.id,fromPort:peerIf.name,kind:P as PduKind,summary:`${summary} (over ${peerIf.name})`,layers:{in:tunL,out:[]},headers:hs,action:why?'drop':'receive',...(why?{reason:why}:{})});rec.t+=0.05;
   sent(P,1);return;
  }
  const dst=dstIp.includes(':')?dstIp:dstIp==='255.255.255.255'?BCAST_MAC:mcastMac(dstIp);
  const start=rec.events.length,heard=deliver(c,null,rec,from,{src,dst,kind:P as PduKind,summary,l3,pdu});let n=0;
  for(let k=start;k<rec.events.length;k++){const e=rec.events[k];
   /* the frame starts here: deliver() floods multicast out of the origin as it would at a switch; at its own source it is a send */
   if(e.device===from.dev.id&&!e.lastDevice&&(e.action==='flood'||e.action==='forward')){rec.events[k]={...e,action:'send'};n++;continue;}
   if(e.action!=='receive')continue;const d=at(b,e.device);
   /* every real interface the device heard it on (an HSRP active router also holds the virtual-IP interface there) */
   const mine=heard.filter(x=>x.dev.id===e.device&&!x.vip),verdicts=mine.map(judge);
   const why=!d?`not running ${P}`:isHostish(d)?(dstIp==='255.255.255.255'?`${d.name} does not run ${P}: nothing listens on UDP ${pdu.udp?.dport}, so the frame is discarded`:`${d.name} has not joined ${dstIp} (the ${P} group), so its network card discards the frame`):!mine.length?`${d.name} does not run ${P} here`:verdicts.includes(null)?null:verdicts[0];
   if(why)rec.events[k]={...e,action:'drop',reason:why};}
  sent(P,Math.max(1,n));rec.t+=0.05;};

 // ---------------- STP: every designated, forwarding port sends a BPDU per spanning-tree instance
 if(want.has('STP')){
  const once=new Set<string>(),iv=new Map<string,number>();
  const instVlan=(d:Device,mst:boolean)=>{let v=iv.get(d.id);if(v===undefined){v=Math.min(...c.stpRes.ports.filter(x=>x.device===d.id&&(!mst||stpPriority(d,x.vlan,undefined,b).inst===0)).map(x=>x.vlan));iv.set(d.id,v);}return v;};
  for(const r of c.stpRes.ports){if(cut.has('STP'))break;if(r.role!=='designated'||r.state!=='forwarding')continue;const d=at(b,r.device);if(!d)continue;
   /* a VLAN with spanning tree switched off sends no BPDUs (`no spanning-tree vlan N`) */
   if(stpOff(d,r.vlan)||/spanning tree disabled|disabled for VLAN/i.test(c.stp.get(`${d.id}|${r.port}|${r.vlan}`)?.reason??''))continue;
   const mst=stpIsMst(d),single=!mst&&singleRstp(d),pvst=!mst&&!single,mode=stpModeOf(d);
   if(mst||single){ /* one BPDU per port: the IST (MST0) / the single RSTP instance, read from the lowest VLAN the engine ran it on
      for this switch (the VLAN `show spanning-tree` reads on these OSes, cli/show stpInstance) */
    if(r.vlan!==instVlan(d,mst))continue;const k=d.id+'|'+r.port;if(once.has(k))continue;once.add(k);}
   const tag=pvst?egressTag(d,r.port,r.vlan):null;if(tag===undefined)continue;
   const walk=stpRootWalk(c,d.id,r.vlan),root=at(b,walk.root)??d;
   /* bridge priority as each CLI prints it: PVST+ adds the VLAN (sys-id-ext), MST0 uses the instance-0 priority, single RSTP none */
   const prio=(x:Device)=>mst?stpPriority(x,r.vlan,0).prio:single?stpPriority(x,r.vlan,undefined,b).prio:stpPriority(x,r.vlan,undefined,b).prio+r.vlan;
   const ver:0|2|3=mst?3:single||mode==='rapid-pvst'?2:0,flags=ver===0?0:0x3C; /* RSTP/MSTP designated forwarding: role 11 + learning + forwarding */
   const portId=flavorOf(d)==='junos'?`128:${orderedPorts(d).indexOf(r.port)+490}`:`128.${portIdx(d,r.port)}`;
   const pdu:Pdu={llc:pvst?{dsap:0xaa,ssap:0xaa,ctrl:3,snap:{oui:'0x00000C',pid:0x010B,name:'PVST+'},len:ver===0?50:51}:{dsap:0x42,ssap:0x42,ctrl:3,len:ver===3?105:ver===2?39:38},
    /* MSTP inside one region: the CIST root is reached at external cost 0 and the walked cost is the internal (IST) cost */
    stp:{version:ver,type:ver===0?0:2,flags,rootPrio:prio(root),rootMac:macFor(root.id,''),cost:mst&&stpIsMst(root)&&mstRegion(root)===mstRegion(d)?0:walk.cost,...(mst?{internalCost:stpIsMst(root)&&mstRegion(root)===mstRegion(d)?walk.cost:0}:{}),bridgePrio:prio(d),bridgeMac:macFor(d.id,''),portId,msgAge:walk.age,...(pvst?{pvstVlan:r.vlan}:{})}};
   const inst=mst?'MST0':single?'RSTP':`VLAN ${r.vlan}`;
   oneHop('STP','STP',d,r.port,pdu,{src:macFor(d.id,r.port),dst:pvst?'01:00:0c:cc:cc:cd':'01:80:c2:00:00:00',tag},`STP BPDU ${inst} from ${d.name} ${longIf(d,r.port)}: root ${pdu.stp!.rootPrio}/${pdu.stp!.rootMac}, cost ${walk.cost}`,
    (peer,pp)=>peer.kind==='switch'&&isL2Port(peer,pp)?{action:'receive'}:{action:'drop',reason:`${peer.name} does not run spanning tree on this port, so it discards the BPDU`});}
 }

 // ---------------- CDP and LLDP: every up link where the neighbour would list this device
 if(want.has('CDP')||want.has('LLDP'))for(const d of b.devices){
  for(const p of orderedPorts(d)){const doC=want.has('CDP')&&!cut.has('CDP'),doL=want.has('LLDP')&&!cut.has('LLDP');if(!doC&&!doL)break;
   const pe=c.peer.get(pk(d.id,p));if(!pe||!pe.link.up||pe.link.stack)continue;const peer=pe.peer.dev,pp=pe.peer.port;
   const seen=portStat(b,peer,pp).neighbor;if(!seen||seen.device!==d.id)continue;
   const pr=d.kind==='switch'&&isL2Port(d,p)?portProfile(d,p):undefined,vlan=pr?(pr.mode==='access'?pr.vlan:d.net?.ifaces?.[p]?.nativeVlan??1):undefined;
   /* CDP: exactly what the far side's `show cdp neighbors detail` prints about this sender (its port card's neighbour) */
   /* cheap test first (both ends Cisco, CDP on): the port card's neighbour is costly to build on a big data-center board */
   const cisco=(m:string|undefined)=>/cisco|catalyst|nexus/i.test(m??'');
   const nv=doC&&cisco(seen.model)&&cisco(portStat(b,d,p).neighbor?.model)&&discoveryOn('cdp',peer,pp,d,p)?deps.neighborOf?.(peer.id,pp):undefined;
   if(doC&&nv?.protocol==='CDP'&&discoveryOn('cdp',peer,pp,d,p)){
    const pdu:Pdu={llc:{dsap:0xaa,ssap:0xaa,ctrl:3,snap:{oui:'0x00000C',pid:0x2000,name:'CDP'},len:300},cdp:{deviceId:nv.deviceId,platform:nv.platform,portId:nv.portId,caps:nv.capabilities.join(' '),...(nv.mgmtIp?{addr:nv.mgmtIp}:{}),...(nv.nativeVlan!==undefined?{nativeVlan:nv.nativeVlan}:{}),...(nv.version?{software:nv.version}:{})}};
    oneHop('CDP','CDP',d,p,pdu,{src:macFor(d.id,p),dst:'01:00:0c:cc:cc:cc',tag:null},`CDP from ${nv.deviceId} ${nv.portId} (${nv.platform})`,()=>({action:'receive'}));}
   /* LLDP from network gear where it runs, with the fields `show lldp neighbors detail` prints on the far side */
   if(doL&&['switch','router','firewall','ap','phone'].includes(d.kind)&&discoveryOn('lldp',peer,pp,d,p)){const mg=ipAny(d);
    const pdu:Pdu={etherType:{code:0x88cc,name:'LLDP'},lldp:{chassis:macFor(d.id,''),portId:longIf(d,p),sysName:hostLabel(d),caps:lldpCaps(d),...(mg?{mgmt:mg}:{}),...(vlan!==undefined?{pvid:vlan}:{})}};
    oneHop('LLDP','LLDP',d,p,pdu,{src:macFor(d.id,p),dst:'01:80:c2:00:00:0e',tag:null},`LLDP from ${hostLabel(d)} ${longIf(d,p)}`,()=>({action:'receive'}));}}}

 // ---------------- HSRP / VRRP: the active router and the standby send hellos (HSRP); only the VRRP master advertises
 if(want.has('HSRP')||want.has('VRRP')){
  type X={ip?:string;priority?:number;version?:number;auth?:string;hello?:number;hold?:number;adv?:number;advert?:number;track?:{object:number;decrement:number}[]};
  type M={i:L3If;g:string;x:X;proto:'hsrp'|'vrrp';active:boolean;prio:number};
  const groups=new Map<string,M[]>(),cc=cableComp(b);
  for(const [,list] of c.ifs)for(const i of list){if(!i.ip||!i.mask||!i.up||i.vip||(i.kind!=='phys'&&i.kind!=='svi'))continue;const n=i.dev.net;const sb=(i.kind==='svi'?n?.svis?.[String(i.vlan)]?.standby:n?.ifaces?.[i.port??'']?.standby) as Record<string,X>|undefined;
   for(const [g,x] of Object.entries(sb??{})){const proto=fhrpProtoOf(i.dev,x as {proto?:string});if(proto==='varp'||proto==='glbp'||!x.ip)continue;
    const nm=i.kind==='svi'?'Vlan'+i.vlan:i.port??i.name,active=(c.ifs.get(i.dev.id)??[]).some(v=>v.vip&&v.fhrp?.group===g&&v.fhrp.iface===nm);
    /* effective priority as `show standby` prints it: configured minus each tracked object that is down */
    const prio=Math.max(0,(x.priority??100)-(x.track??[]).filter(t=>deps.trackDown?.(i.dev.id,t.object)).reduce((s,t)=>s+(t.decrement??10),0));
    const k=`${g}|${x.ip}|${netOf(i.ip,i.mask)}|${proto}|${cc.get(i.dev.id)??i.dev.id}`;const a=groups.get(k)??[];a.push({i,g,x,proto,active,prio});groups.set(k,a);}}
  for(const [,ms] of groups){const act=ms.find(m=>m.active);if(!act)continue;
   /* the standby is the best of the rest by priority, then highest interface IP (the order `show standby` ranks them) */
   const rest=ms.filter(m=>m!==act).sort((a,b)=>b.prio-a.prio||ip2n(b.i.ip!)-ip2n(a.i.ip!));
   const senders=act.proto==='vrrp'?[act]:[act,...rest.slice(0,1)];
   /* a device with no HSRP/VRRP group anywhere never joined the group address: its interface discards the frame at layer 2 */
   const fhrpAny=(d:Device)=>Object.values(d.net?.ifaces??{}).some(x=>Object.keys((x as {standby?:object}).standby??{}).length)||Object.values(d.net?.svis??{}).some(x=>Object.keys(x.standby??{}).length);
   const judge=(P:HelloProto,gn:number,dstIp:string)=>(i:L3If)=>ms.some(o=>o.i.key===i.key)?null:!fhrpAny(i.dev)?`${i.dev.name} has not joined ${dstIp} (the ${P} group), so its network card discards the frame`:`${i.dev.name} is not in ${P} group ${gn} on this segment, so it discards the ${P==='HSRP'?'hello':'advertisement'}`;
   for(const m of senders){const P:HelloProto=m.proto==='vrrp'?'VRRP':'HSRP';if(!want.has(P)||cut.has(P))continue;const gn=Number(m.g),vip=m.x.ip!;
    if(m.proto==='hsrp'){const v2=(m.x.version??1)===2,dstIp=v2?'224.0.0.102':'224.0.0.2',vmac=v2?'00:00:0c:9f:f'+(gn>>8&15).toString(16)+':'+(gn&255).toString(16).padStart(2,'0'):'00:00:0c:07:ac:'+gn.toString(16).padStart(2,'0').slice(-2);
     const st=m===act?'Active':'Standby';
     const pdu:Pdu={ip:{src:m.i.ip!,dst:dstIp,ttl:1,proto:17,len:20+8+20},udp:{sport:1985,dport:1985,len:28},hsrp:{version:v2?2:1,state:st,priority:m.prio,group:gn,auth:m.x.auth??'cisco',vip,hello:m.x.hello??3,hold:m.x.hold??10}};
     flood(P,m.i,m===act?vmac:m.i.mac,dstIp,pdu,`HSRP hello ${m.i.dev.name} ${m.i.name}: group ${gn} ${st}, priority ${m.prio}, virtual IP ${vip}`,[`Layer 4: UDP 1985 → 1985`,`Layer 3: IP Src ${m.i.ip} Dest ${dstIp} TTL 1`],judge(P,gn,dstIp));}
    else{const vmac='00:00:5e:00:01:'+gn.toString(16).padStart(2,'0').slice(-2),f=String(flavorOf(m.i.dev));
     /* VRRP version: as configured, else the OS default (AOS-CX v3; Junos, EOS and classic IOS `vrrp N ip` v2) */
     const ver=(m.x.version===3||m.x.version===2?m.x.version:f==='aruba'?3:2) as 2|3,adv=m.x.adv??m.x.advert??1;
     const pdu:Pdu={ip:{src:m.i.ip!,dst:'224.0.0.18',ttl:255,proto:112,len:20+(ver===3?12:16)},vrrp:{version:ver,vrid:gn,priority:m.prio,interval:adv,vip}};
     flood(P,m.i,vmac,'224.0.0.18',pdu,`VRRPv${ver} advertisement ${m.i.dev.name} ${m.i.name}: VRID ${gn} master, priority ${m.prio}, virtual IP ${vip}`,[`Layer 3: IP Src ${m.i.ip} Dest 224.0.0.18 protocol 112 TTL 255`],judge(P,gn,'224.0.0.18'));}}}
 }

 // ---------------- RIP: a response (update) out of every RIP interface that is not passive — the same advert neighbours learn from
 if(want.has('RIP')&&c.rip)for(const d of b.devices){const r=d.net?.rip;if(!r||!isRouterDev(d))continue;
  for(const i of c.ifs.get(d.id)??[]){if(cut.has('RIP'))break;if(!i.up||i.vip||i.kind==='loop'||!ripOn(d,i)||inList(r.passive,i))continue;
   const ad=c.rip.adverts?.get(i.key);if(!ad)continue;const v2=ad.version===2;
   /* IOS split horizon also keeps the interface's own network out of the updates it sends there (the neighbour is connected to it) */
   const own=`${netOf(i.ip!,i.mask!)}/${i.mask}`,sh=ifCfgOf(i)?.splitHorizon!==false;
   const entries=ad.routes.filter(e=>!(sh&&e.prefix===own)).slice(0,25).map(e=>{const [ip,mask]=e.prefix.split('/');return {ip,...(v2?{mask}:{}),metric:e.metric};});
   const dstIp=v2?'224.0.0.9':'255.255.255.255',ttl=v2?2:1;
   const pdu:Pdu={ip:{src:i.ip!,dst:dstIp,ttl,proto:17,len:20+8+4+20*entries.length},udp:{sport:520,dport:520,len:8+4+20*entries.length},rip:{version:v2?2:1,entries}};
   /* a RIP router takes the update when that version is one its interface accepts (`ip rip receive version`, else the process
      version, else 1 and 2) — passive interfaces still listen */
   const judge=(x:L3If)=>{const rr=x.dev.net?.rip;if(!rr||!ripOn(x.dev,x))return `${x.dev.name} does not run RIP on ${x.name}, so it ${v2?'has not joined 224.0.0.9 and discards the update':'ignores the update (nothing listens on UDP 520)'}`;
    const acc=ifCfgOf(x)?.ripVersion?.receive??(rr.version?[rr.version]:[1,2]);return acc.includes(ad.version)?null:`${x.dev.name} ignores this RIPv${ad.version} update: ${x.name} accepts only version ${acc.join(' and ')} (debug: "ignored v${ad.version} packet … (illegal version)")`;};
   flood('RIP',i,i.mac,dstIp,pdu,`RIPv${v2?2:1} update ${d.name} ${i.name} → ${dstIp}: ${entries.length} route${entries.length===1?'':'s'}`,[`Layer 4: UDP 520 → 520`,`Layer 3: IP Src ${i.ip} Dest ${dstIp} TTL ${ttl}`],judge);}}

 // ---------------- EIGRP: a hello out of every EIGRP interface that is not passive
 if(want.has('EIGRP')&&c.eigrp)for(const d of b.devices){if(!isRouterDev(d))continue;
  for(const e of d.net?.eigrp??[]){if(e.family!=='ipv4'||e.shutdown)continue;
   for(const i of c.ifs.get(d.id)??[]){if(cut.has('EIGRP'))break;if(!i.up||i.vip||i.kind==='loop'||!eigrpOn(d,e,i)||inList(e.passive,i))continue;
    const pdu:Pdu={ip:{src:i.ip!,dst:'224.0.0.10',ttl:2,proto:88,len:20+20+12+8},eigrp:{asn:e.asn,k:e.k??[1,0,1,0,0],hold:15,...(e.name?{k6:0}:{})}};
    const judge=(x:L3If)=>{const cfgs=(x.dev.net?.eigrp??[]).filter(o=>o.family==='ipv4'&&!o.shutdown);const same=cfgs.find(o=>o.asn===e.asn&&eigrpOn(x.dev,o,x));
     if(same)return inList(same.passive,x)?`${x.name} is passive in EIGRP AS ${e.asn}: EIGRP neither sends nor processes hellos there, so no neighbour forms`:null;
     return cfgs.length?`${x.dev.name} runs EIGRP, but not AS ${e.asn} on ${x.name}, so it ignores the hello (no neighbour forms)`:`${x.dev.name} does not run EIGRP, so it has not joined 224.0.0.10 and discards the hello`;};
    flood('EIGRP',i,i.mac,'224.0.0.10',pdu,`EIGRP hello ${d.name} ${i.name} → 224.0.0.10: AS ${e.asn}, hold 15 s`,[`Layer 3: IP Src ${i.ip} Dest 224.0.0.10 protocol 88 TTL 2`],judge);}}}

 // ---------------- OSPF: one hello per OSPF interface that has a neighbour (DR/BDR as elected)
 if(want.has('OSPF')){const done=new Set<string>();
  for(const [id,list] of c.adj)for(const a of list){if(cut.has('OSPF'))break;if(done.has(a.me.key))continue;done.add(a.me.key);const rid=c.rid.get(id)!;
   const pdu:Pdu={ip:{src:a.me.ip!,dst:'224.0.0.5',ttl:1,proto:89,len:64},ospf:{rid,area:a.area,dr:a.dr,bdr:a.bdr,priority:a.me.dev.net?.ifaces?.[a.me.port??'']?.ospfPriority??1}};
   const judge=(x:L3If)=>(c.adj.get(x.dev.id)??[]).some(o=>o.me.key===x.key)?null:`${x.dev.name} has no OSPF neighbour on ${x.name} (OSPF does not run there), so it discards the hello`;
   flood('OSPF',a.me,a.me.mac,'224.0.0.5',pdu,`OSPF Hello ${a.me.ip} → 224.0.0.5 area ${a.area} (RID ${rid}, DR ${a.dr}, BDR ${a.bdr})`,[`Layer 3: IP Src ${a.me.ip} Dest 224.0.0.5 protocol 89 TTL 1, OSPF Hello area ${a.area}`],judge);}}

 // ---------------- IS-IS: ISO 10589 IIH over IEEE 802.3 + LLC (0xFE/0xFE CLNS, no IP header)
 if(want.has('ISIS')&&c.isis){
  const sentKeys=new Set<string>();
  for(const [id,list] of c.isis.neighbors){
   const d=at(b,id);if(!d)continue;
   for(const n of list){
    if(cut.has('ISIS'))break;
    if(!n.port)continue;
    const sk=`${d.id}|${n.port}|${n.level}`;if(sentKeys.has(sk))continue;sentKeys.add(sk);
    const dstMac=n.p2p?'09:00:2b:00:00:05':n.level==='L1'?'01:80:c2:00:00:14':'01:80:c2:00:00:15';
    const pdu:Pdu={llc:{dsap:0xfe,ssap:0xfe,ctrl:0x03,len:27}};
    const me=(c.ifs.get(d.id)??[]).find(x=>x.port===n.port&&!x.vip);
    const sum=`IS-IS ${n.level} IIH ${d.name} (${d.net?.isis?.net}) → ${dstMac} on ${n.iface} (hold ${n.holdTime} s)`;
    if(me)flood('ISIS',me,me.mac,dstMac,pdu,sum,[`Layer 2: IEEE 802.3 + LLC DSAP/SSAP 0xFE CLNS IS-IS ${n.level} IIH (${d.net?.isis?.net})`],(x:L3If)=>x.dev.net?.isis&&x.port&&x.dev.net?.ifaces?.[x.port]?.isis?null:`${x.dev.name} does not run CLNS / IS-IS on ${x.name}`);
    else oneHop('ISIS','ISIS',d,n.port,pdu,{src:macFor(d.id,n.port),dst:dstMac,tag:null},sum,(peer)=>c.isis?.neighbors.has(peer.id)?{action:'receive'}:{action:'drop',reason:`${peer.name} does not run CLNS / IS-IS`});
   }
  }
 }

 for(const p of HELLO_PROTOS)if(want.has(p)){const n=count.get(p)??0;out.push(`${p}: ${n} frame${n===1?'':'s'} sent${cut.has(p)?` (stopped at ${HELLO_CAP}; more ports send them)`:''}`);}
 return {events:rec.events as SimEvent[],ok:true,output:out};
}
