/* Pure, board-derived feature views: ACL evaluation, NAT config lookup, EtherChannel, OSPF interface/LSDB
   and BGP neighbor tables. The runtime (engine.ts) adds clocks, counters and logs on top. */
import {uptimeOf} from '../cli/common.ts';
import {hash} from '../portTelemetry.ts';
import type {Board,Device} from '../board.ts';
import {at} from '../board.ts';
import type {Acl,AclRule} from './types.ts';
import {buildCtx,ospfArea,isPassive,ospfCostOf,ospfHelloDead,ospfP2pCfg,shortIf,ifName,type Ctx,type L3If} from './topology.ts';
import {isIp,ip2n,netOf,wildcardMatch,maskLen} from './ip.ts';

export type AclPkt={src:string;dst:string;proto:'icmp'|'tcp'|'udp';dport?:number};
const addrMatch=(ip:string,spec:string|undefined,wild:string|undefined,standard:boolean)=>{
 if(!spec||spec==='any')return true;const s=spec.trim();
 if(s.startsWith('host '))return ip===s.slice(5).trim();
 if(!isIp(s))return false;return wildcardMatch(ip,s,isIp(wild)?wild:standard?'0.0.0.0':'0.0.0.0');};
/** First matching ACE wins; no match = implicit deny. */
export function evalAcl(acl:Acl,p:AclPkt):{permit:boolean;seq:number|'implicit';rule?:AclRule}{
 for(const r of [...acl.rules].sort((a,b)=>a.seq-b.seq)){
  const std=acl.type==='standard';
  if(!std&&r.proto&&r.proto!=='ip'&&r.proto!==p.proto)continue;
  if(!addrMatch(p.src,r.src,r.srcWild,std))continue;
  if(!std&&!addrMatch(p.dst,r.dst,r.dstWild,false))continue;
  if(!std&&r.dport!==undefined&&r.dport!==p.dport)continue;
  return {permit:r.action==='permit',seq:r.seq,rule:r};}
 return {permit:false,seq:'implicit'};}
type IfExtra={aclIn?:string;aclOut?:string;nat?:'inside'|'outside'};
/** ACL/NAT settings of an L3 interface (physical, subinterface or SVI). */
export function ifExtra(i:L3If):IfExtra{const n=i.dev.net;if(!n)return {};
 if(i.kind==='svi')return (n.svis?.[String(i.vlan)] as IfExtra|undefined)??{};
 if(i.kind==='sub'){const parent=n.ifaces?.[i.port!]??{};const sub=Object.values(parent.sub??{}).find(s=>s.vlan===i.vlan) as IfExtra|undefined;return {...(sub??{}),nat:sub?.nat??parent.nat};}
 if(i.port)return n.ifaces?.[i.port]??{};return {};}
export function aclCheck(i:L3If,dir:'in'|'out',p:AclPkt):{permit:boolean;acl?:string;seq?:number|'implicit';reason?:string}{
 const name=dir==='in'?ifExtra(i).aclIn:ifExtra(i).aclOut;if(!name)return {permit:true};
 const acl=i.dev.net?.acls?.[name];if(!acl)return {permit:true,acl:name};       // IOS: a missing ACL permits everything
 const r=evalAcl(acl,p);
 return {permit:r.permit,acl:name,seq:r.seq,...(r.permit?{}:{reason:`denied by ACL ${name} ${r.seq==='implicit'?'implicit deny':`line ${r.seq}`} on ${shortIf(i.name)} ${dir}`})};}

export type EtherChannelRow={id:number;protocol:'LACP'|'PAgP'|'none';members:{port:string;name:string;state:'P'|'I'|'s'|'D'|'H'}[];layer:'L2'|'L3';up:boolean;peer?:string};
export function etherChannels(board:Board,device:string):EtherChannelRow[]{const c=buildCtx(board),d=at(board,device);if(!d)return [];
 return c.channels.filter(ch=>ch.dev===device).sort((a,b)=>a.id-b.id).map(ch=>({id:ch.id,protocol:ch.protocol,layer:ch.layer,up:ch.up,...(ch.peer?{peer:ch.peer}:{}),members:ch.members.map(m=>({...m,name:shortIf(ifName(d,m.port))}))}));}

export type OspfIfRow={iface:string;area:number;ipCidr:string;cost:number;state:'DR'|'BDR'|'DROTHER'|'P2P'|'LOOP'|'DOWN';neighbors:{full:number;total:number};helloS:number;deadS:number;priority:number;passive:boolean};
export function ospfInterfaces(board:Board,device:string):OspfIfRow[]{const c=buildCtx(board),d=at(board,device);if(!d?.net?.ospf)return [];
 const out:OspfIfRow[]=[];const adj=c.adj.get(device)??[];
 for(const i of c.ifs.get(device)??[]){if(!i.ip||!i.mask)continue;const area=ospfArea(d,{...i,up:true});if(area===undefined)continue;
  const mine=adj.filter(a=>a.me.key===i.key),prio=d.net.ifaces?.[i.port??'']?.ospfPriority??1,passive=isPassive(d,i);
  /* each end shows its own network type, as IOS does: `ip ospf network point-to-point` here prints POINT_TO_POINT even when the
     neighbour stays broadcast (a mismatch the Doctor names, l3:ospf-nettype); /31 and /32 follow the engine's rule (topology.ts).
     The engine still runs that one-sided link as broadcast with a DR for its routes (B5; was checker F7: both ends showed BROADCAST) */
  const p2p=i.mask==='255.255.255.254'||i.mask==='255.255.255.255'||ospfP2pCfg(i);
  const state=i.kind==='loop'?'LOOP':!i.up?'DOWN':p2p?'P2P':mine[0]?.myRole&&mine[0].myRole!=='-'?mine[0].myRole:prio>0?'DR':'DROTHER';
  out.push({iface:i.name,area,ipCidr:`${i.ip}/${maskLen(i.mask)}`,cost:ospfCostOf(i),state:state as OspfIfRow['state'],neighbors:{full:mine.filter(a=>a.state==='FULL').length,total:mine.length},helloS:ospfHelloDead(i)[0],deadS:ospfHelloDead(i)[1],priority:prio,passive});}
 return out;}

export type OspfLsa={type:'router'|'network';linkId:string;advRouter:string;seq:string;links?:number;age:number};
/** Router LSAs for every router in this router's OSPF domain + network LSAs for DR segments with FULL neighbors. */
export function ospfDatabase(board:Board,device:string,ageS=0):OspfLsa[]{const c=buildCtx(board);if(!c.adj.has(device)||!at(board,device)?.net?.ospf)return [];
 const seen=new Set([device]),q=[device];while(q.length){for(const a of c.adj.get(q.shift()!)??[])if(!seen.has(a.nbr.dev.id)){seen.add(a.nbr.dev.id);q.push(a.nbr.dev.id);}}
 const out:OspfLsa[]=[],nets=new Map<string,OspfLsa>();
 for(const id of [...seen]){const rid=c.rid.get(id)!,d=at(board,id)!;const links=(c.ifs.get(id)??[]).filter(i=>i.ip&&i.up&&ospfArea(d,i)!==undefined).length+(c.adj.get(id)??[]).filter(a=>a.me.mask==='255.255.255.254').length;
  out.push({type:'router',linkId:rid,advRouter:rid,seq:'0x8000000'+(1+links%9),links,age:ageS%3600});
  for(const a of c.adj.get(id)??[])if(a.myRole==='DR'&&a.state==='FULL'&&!nets.has(a.me.ip!))nets.set(a.me.ip!,{type:'network',linkId:a.me.ip!,advRouter:rid,seq:'0x80000001',age:ageS%3600});}
 return [...out.sort((x,y)=>ip2n(x.linkId)-ip2n(y.linkId)),...[...nets.values()].sort((x,y)=>ip2n(x.linkId)-ip2n(y.linkId))];}

export type BgpNeighborRow={peer:string;remoteAs:number;state:'Established'|'Active'|'Idle';upDownS:number;peerRouterId:string;pfxRcd:number;pfxSent:number;/** messages since the session came up: OPEN + keepalives every 60 s + one UPDATE per prefix (+ End-of-RIB) */msgRcvd?:number;msgSent?:number};
/** a session up when first looked at has been up since shortly after the router booted (deterministic per peer) */
export const bgpUpSince=(d:Device|undefined,peer:string)=>{if(!d)return 0;const u=uptimeOf(d);const boot=u.days*86400+u.h*3600+u.m*60;return Math.max(0,boot-45-(hash(d.id+'|'+peer)%40));};
export function bgpNeighbors(board:Board,device:string,upDown:(peer:string,up:boolean)=>number=(peer,up)=>up?bgpUpSince(board.devices.find(x=>x.id===device),peer):0):BgpNeighborRow[]{const c:Ctx=buildCtx(board);
 return (c.bgpInfo.get(device)??[]).map(n=>{const up=upDown(n.peer,n.state==='Established');const est=n.state==='Established';const ka=Math.floor(up/60);return {...n,upDownS:up,msgRcvd:est?2+ka+n.pfxRcd+1:0,msgSent:est?2+ka+n.pfxSent+1:0};});}
export const prefixOf=(ip:string,mask:string)=>`${netOf(ip,mask)}/${maskLen(mask)}`;
export type {Device};
