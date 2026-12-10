/* VRF-Lite and MPLS L3VPN (v45).
   - VRF routing tables per router: VRF connected / static (`ip route vrf A …`) / OSPF in the VRF (`router ospf N vrf A`,
     between VRF interfaces) / BGP in the VRF (PE–CE eBGP, `address-family ipv4 vrf A`).
   - LDP: sessions between directly connected routers with `mpls ip` on both ends whose LDP router-ids are reachable in the
     IGP; each LSR binds a local label to every IGP prefix (implicit-null for its connected prefixes → penultimate-hop
     popping), so the LFIB holds swap / pop / untagged per label.
   - MP-BGP VPNv4: PEs with `bgp.vpnv4.neighbors` (an established iBGP session) export each VRF's routes with the VRF's RD
     and export route-targets and a VPN label — per prefix by default (Cisco IOS-XE / NX-OS), per VRF with `mpls label mode per-vrf` (AUDIT A045); a remote VRF imports a route when one of its import RTs matches.
     Imported routes resolve through the LSP to the remote PE loopback: the ingress PE pushes [transport, VPN] labels, P
     routers swap, the penultimate hop pops the transport label and the egress PE pops the VPN label into its VRF.
   Pure and deterministic; the topology build calls these with the global routing tables already computed. */
import type {Device} from '../board.ts';
import type {RouteEntry,OspfCfg} from './types.ts';
import {isIp,ip2n,netOf,sameNet,wildcardMatch,maskLen} from './ip.ts';
import type {BgpPath,BgpPrefix} from './bgp.ts';

type L3IfLike={key:string;dev:Device;name:string;kind:string;port?:string;ip?:string;mask?:string;mac:string;up:boolean;vip?:boolean;vrf?:string;cost?:number;speed:number};
export type LdpNbr={peer:string;peerName:string;routerId:string;iface:string;peerIface:string;state:'Oper'|'Down';reason?:string};
export type LfibEntry={inLabel:number;/** VPN labels on the egress PE: 'aggregate' = connected VRF prefix (per-VRF lookup), 'untagged' = CE-learned prefix forwarded to the CE */outLabel:number|'pop'|'untagged'|'aggregate';prefix:string;mask:string;iface?:string;nextHop?:string;nhDev?:string;kind:'transport'|'vpn';vrf?:string};
export type Vpnv4Row={rd:string;prefix:string;len:number;nextHop:string;label:number;rtExport:string[];vrfsImported:string[];from:string;local:boolean;asPath:number[]};
export type VrfCfg={rd?:string;rtImport?:string[];rtExport?:string[];description?:string};
export type VpnState={vrfRib:Map<string,RouteEntry[]>;vrfBgp:Map<string,BgpPrefix[]>;lfib:Map<string,Map<number,LfibEntry>>;ldp:Map<string,LdpNbr[]>;
 /** label each LSR advertised for a FEC: dev → "prefix/mask" → label (3 = implicit-null) */bind:Map<string,Map<string,number>>;vpnv4:Map<string,Vpnv4Row[]>;vpnLabel:Map<string,number>;issues:{device:string;kind:string;text:string}[];
 /** BGP neighbors of each VRF instance (`show bgp vrf A summary`), key dev|vrf */vrfInfo?:Map<string,{peer:string;remoteAs:number;state:string;peerRouterId:string;pfxRcd:number;pfxSent:number}[]>;/** build scratch */bestPre?:Map<string,RouteEntry[]>};
export const IMPLICIT_NULL=3;
export const vrfsOf=(d:Device)=>((d.net as {vrfs?:Record<string,VrfCfg>}|undefined)?.vrfs)??{};
const mplsOn=(d:Device,port?:string)=>!!port&&!!((d.net?.ifaces?.[port] as {mpls?:boolean}|undefined)?.mpls);
export const ldpRouterId=(d:Device,ifs:L3IfLike[]):string|undefined=>{const want=(d.net as {ldp?:{routerId?:string}}|undefined)?.ldp?.routerId;
 const byName=want?ifs.find(i=>i.ip&&(i.name===want||i.name.toLowerCase()===want.toLowerCase().replace(/^lo(?=\d)/,'loopback')||i.ip===want)):undefined;
 return byName?.ip??ifs.filter(i=>i.kind==='loop'&&i.ip&&!i.vrf).map(i=>i.ip!).sort((a,b)=>ip2n(b)-ip2n(a))[0]??ifs.filter(i=>i.ip&&!i.vrf).map(i=>i.ip!).sort((a,b)=>ip2n(b)-ip2n(a))[0];};
const fec=(r:{prefix:string;mask:string})=>r.prefix+'/'+r.mask;
const best=(rib:RouteEntry[],ip:string)=>{let b:RouteEntry|undefined;for(const r of rib)if(r.code!=='L'&&r.code!=='B'&&sameNet(ip,r.prefix,r.mask)&&(!b||maskLen(r.mask)>maskLen(b.mask)))b=r;return b;};

// ------------------------------------------------------------------ LDP
export function computeLdp(routers:Device[],ifsOf:(id:string)=>L3IfLike[],rib:(id:string)=>RouteEntry[],linkPeer:(i:L3IfLike)=>L3IfLike|undefined):Pick<VpnState,'ldp'|'bind'|'lfib'>&{issues:VpnState['issues']}{
 const ldp=new Map<string,LdpNbr[]>(),bind=new Map<string,Map<string,number>>(),lfib=new Map<string,Map<number,LfibEntry>>(),issues:VpnState['issues']=[];
 const lsr=routers.filter(d=>Object.values(d.net?.ifaces??{}).some(f=>(f as {mpls?:boolean}).mpls));
 const rid=new Map(lsr.map(d=>[d.id,ldpRouterId(d,ifsOf(d.id))] as [string,string|undefined]));
 // sessions: both link ends `mpls ip`, each LDP router-id reachable through the IGP (the TCP session runs between them)
 for(const d of lsr){const L:LdpNbr[]=[];for(const i of ifsOf(d.id)){if(!i.up||!i.ip||i.vrf||!mplsOn(d,i.port))continue;const o=linkPeer(i);if(!o||!lsr.includes(o.dev)||!mplsOn(o.dev,o.port))continue;
  const r=rid.get(o.dev.id);const reach=r?best(rib(d.id),r):undefined;const ok=!!r&&!!reach;
  L.push({peer:o.dev.id,peerName:o.dev.name,routerId:r??'0.0.0.0',iface:i.name,peerIface:o.name,state:ok?'Oper':'Down',...(ok?{}:{reason:`LDP router-id ${r??'(none)'} of ${o.dev.name} is not reachable in the IGP (advertise its loopback)`})});
  if(!ok)issues.push({device:d.id,kind:'ldp',text:`${d.name} ${i.name}: LDP session to ${o.dev.name} down — router-id ${r??'(none)'} not reachable`});}
  ldp.set(d.id,L);}
 /* one end of a core link without `mpls ip` (both routers otherwise run MPLS): no LDP session on that link */
 for(const d of lsr)for(const i of ifsOf(d.id)){if(!i.up||!i.ip||i.vrf||mplsOn(d,i.port))continue;const o=linkPeer(i);if(o&&lsr.includes(o.dev)&&mplsOn(o.dev,o.port))issues.push({device:d.id,kind:'ldp-missing',text:`${d.name} ${i.name} toward ${o.dev.name} has no \`mpls ip\`: no LDP session on that link — labelled traffic toward ${o.dev.name} is forwarded untagged`});}
 for(const d of routers)if(!lsr.includes(d)&&Object.values(d.net?.ifaces??{}).length&&ifsOf(d.id).some(i=>{const o=i.up?linkPeer(i):undefined;return !!o&&lsr.includes(o.dev)&&mplsOn(o.dev,o.port);}))
  issues.push({device:d.id,kind:'ldp-missing',text:`${d.name} has no \`mpls ip\` on its core links: labelled traffic is dropped there`});
 // bindings: local label per IGP FEC (implicit-null for connected)
 for(const d of lsr){const m=new Map<string,number>();const fs=rib(d.id).filter(r=>r.code!=='L'&&r.code!=='B').sort((a,b)=>ip2n(a.prefix)-ip2n(b.prefix)||maskLen(a.mask)-maskLen(b.mask));let n=16;
  for(const r of fs){if(m.has(fec(r)))continue;m.set(fec(r),r.code==='C'?IMPLICIT_NULL:n++);}bind.set(d.id,m);}
 // LFIB: in = my label, out = the label my IGP next hop (an LDP neighbor on that interface) advertised
 for(const d of lsr){const t=new Map<number,LfibEntry>();const nb=ldp.get(d.id)!.filter(x=>x.state==='Oper');
  for(const r of rib(d.id)){if(r.code==='L'||r.code==='B'||r.code==='C')continue;const lab=bind.get(d.id)!.get(fec(r));if(lab===undefined||lab===IMPLICIT_NULL||t.has(lab))continue;
   const nhIp=r.nextHop;const via=nb.find(x=>x.iface===r.iface);const peerBind=via?bind.get(via.peer)?.get(fec(r)):undefined;
   const out:LfibEntry['outLabel']=!via||peerBind===undefined?'untagged':peerBind===IMPLICIT_NULL?'pop':peerBind;
   t.set(lab,{inLabel:lab,outLabel:out,prefix:r.prefix,mask:r.mask,iface:r.iface,nextHop:nhIp,...(via?{nhDev:via.peer}:{}),kind:'transport'});}
  lfib.set(d.id,t);}
 return {ldp,bind,lfib,issues};}
/** transport labels an LSR pushes toward a FEC address (a remote PE loopback): [] = PHP (next hop pops), undefined = no LSP */
export function lspTo(st:Pick<VpnState,'lfib'|'bind'|'ldp'>,d:Device,rib:RouteEntry[],ip:string):{labels:number[];iface?:string;nextHop?:string;reason?:string}|undefined{
 const r=best(rib,ip);if(!r)return undefined;if(r.code==='C')return {labels:[],iface:r.iface,nextHop:ip};
 const nb=(st.ldp.get(d.id)??[]).find(x=>x.iface===r.iface&&x.state==='Oper');if(!nb)return {labels:[],iface:r.iface,nextHop:r.nextHop,reason:`no LDP neighbor on ${r.iface} toward ${ip} (mpls ip missing or LDP down)`};
 const pb=st.bind.get(nb.peer)?.get(fec(r));if(pb===undefined)return {labels:[],iface:r.iface,nextHop:r.nextHop,reason:`${nb.peerName} has no label for ${r.prefix}/${maskLen(r.mask)}`};
 return {labels:pb===IMPLICIT_NULL?[]:[pb],iface:r.iface,nextHop:r.nextHop};}

// ------------------------------------------------------------------ VRF tables (connected, static, OSPF in the VRF)
export function vrfBase(d:Device,vrf:string,ifs:L3IfLike[]):RouteEntry[]{const out:RouteEntry[]=[];
 for(const i of ifs){if(i.vrf!==vrf||!i.up||!i.ip||!i.mask||i.vip)continue;out.push({code:'C',prefix:netOf(i.ip,i.mask),mask:i.mask,iface:i.name,ad:0,metric:0},{code:'L',prefix:i.ip,mask:'255.255.255.255',iface:i.name,ad:0,metric:0});}
 for(const r of (d.net?.routes??[]) as (RouteEntry&{vrf?:string;nextHop?:string;iface?:string;ad?:number})[]){if(r.vrf!==vrf||!isIp(r.prefix)||!isIp(r.mask))continue;
  const nh=r.nextHop&&isIp(r.nextHop)?ifs.find(i=>i.vrf===vrf&&i.up&&i.ip&&i.mask&&sameNet(r.nextHop!,i.ip,i.mask)):undefined;const viaIf=r.iface?ifs.find(i=>i.vrf===vrf&&i.up&&(i.name===r.iface||i.port===r.iface)):undefined;
  if(!nh&&!viaIf)continue;out.push({code:r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0'?'S*':'S',prefix:r.prefix,mask:r.mask,...(r.nextHop?{nextHop:r.nextHop}:{}),iface:(nh??viaIf)!.name,ad:r.ad??1,metric:0});}
 return out;}
/** OSPF inside VRFs: every (router, VRF) with `router ospf N vrf V` is a node; adjacencies form between VRF interfaces that hear
    each other at Layer 2 (same area, subnet and MTU); each node advertises its covered VRF networks. */
export function vrfOspf(nodes:{d:Device;vrf:string;cfg:OspfCfg;ifs:L3IfLike[]}[],hears:(i:L3IfLike)=>L3IfLike[],cost:(i:L3IfLike)=>number):Map<string,RouteEntry[]>{
 const K=(d:Device,v:string)=>d.id+'|'+v;const byKey=new Map(nodes.map(n=>[K(n.d,n.vrf),n] as [string,typeof n]));
 const covered=(n:typeof nodes[number],i:L3IfLike)=>{if(i.vrf!==n.vrf||!i.ip||!i.up)return undefined;for(const x of n.cfg.networks??[])if(isIp(x.net)&&isIp(x.wildcard)&&wildcardMatch(i.ip,x.net,x.wildcard))return x.area;return undefined;};
 const passive=(n:typeof nodes[number],i:L3IfLike)=>(n.cfg.passive??[]).some(p=>[i.name,i.port].includes(p));
 const edges=new Map<string,{to:string;cost:number;iface:string;nh:string}[]>();
 for(const n of nodes){const E:{to:string;cost:number;iface:string;nh:string}[]=[];for(const i of n.ifs){const a=covered(n,i);if(a===undefined||passive(n,i)||i.kind==='loop')continue;
   for(const o of hears(i)){if(o.dev.id===n.d.id||!o.vrf||!o.ip||!o.mask||o.mask!==i.mask||!sameNet(o.ip,i.ip!,i.mask!))continue;const m=byKey.get(K(o.dev,o.vrf));if(!m||covered(m,o)!==a||passive(m,o))continue;E.push({to:K(o.dev,o.vrf),cost:cost(i),iface:i.name,nh:o.ip});}}
  edges.set(K(n.d,n.vrf),E);}
 const out=new Map<string,RouteEntry[]>();
 for(const n of nodes){const src=K(n.d,n.vrf);const dist=new Map<string,{d:number;first?:{iface:string;nh:string}}>([[src,{d:0}]]);const q=[src];
  while(q.length){q.sort((a,b)=>dist.get(a)!.d-dist.get(b)!.d);const u=q.shift()!;for(const e of edges.get(u)??[]){const nd=dist.get(u)!.d+e.cost;const cur=dist.get(e.to);if(!cur||nd<cur.d){dist.set(e.to,{d:nd,first:u===src?{iface:e.iface,nh:e.nh}:dist.get(u)!.first});q.push(e.to);}}}
  const R:RouteEntry[]=[];const mine=new Set(n.ifs.filter(i=>i.vrf===n.vrf&&i.ip&&i.mask).map(i=>netOf(i.ip!,i.mask!)+'/'+i.mask));
  for(const [k,v] of dist){if(k===src||!v.first)continue;const m=byKey.get(k)!;for(const i of m.ifs){if(covered(m,i)===undefined||!i.mask)continue;const net=netOf(i.ip!,i.mask);if(mine.has(net+'/'+i.mask))continue;
    const metric=v.d+(i.kind==='loop'?1:cost(i));const prev=R.find(r=>r.prefix===net&&r.mask===i.mask);if(prev&&prev.metric<=metric)continue;if(prev)R.splice(R.indexOf(prev),1);
    R.push({code:'O',prefix:i.kind==='loop'?i.ip!:net,mask:i.kind==='loop'?'255.255.255.255':i.mask,nextHop:v.first.nh,iface:v.first.iface,ad:110,metric});}}
  out.set(src,R);}
 return out;}
/** best route per prefix (lowest AD, then metric; equal-cost kept) — the same rule as the global table */
export function pickBest(list:RouteEntry[],maxPaths=4):RouteEntry[]{const by=new Map<string,RouteEntry[]>();for(const r of list){const k=r.prefix+'/'+r.mask+(r.code==='L'?'L':'');const cur=by.get(k);
  if(!cur||r.ad<cur[0].ad||(r.ad===cur[0].ad&&r.metric<cur[0].metric))by.set(k,[r]);else if(r.ad===cur[0].ad&&r.metric===cur[0].metric&&r.code!=='C'&&r.code!=='L'&&!cur.some(x=>x.nextHop===r.nextHop)&&cur.length<maxPaths)cur.push(r);}
 return [...by.values()].flat().sort((x,y)=>ip2n(x.prefix)-ip2n(y.prefix)||maskLen(x.mask)-maskLen(y.mask)||(x.code==='L'?1:0)-(y.code==='L'?1:0));}

// ------------------------------------------------------------------ VPNv4 export / import
export type VrfNode={d:Device;vrf:string;id:string};
/** export each VRF node's own (CE-learned or local) best paths; import into every other PE's VRF whose import RTs match. */
export function vpnExchange(nodes:VrfNode[],bestPaths:(id:string)=>BgpPath[],vpnPeers:(pe:Device)=>Device[],peLoopback:(pe:Device)=>string|undefined,label:(n:VrfNode,p:BgpPath)=>number,rid:(pe:Device)=>string):{inject:Map<string,BgpPath[]>;rows:Map<string,Vpnv4Row[]>}{
 const inject=new Map<string,BgpPath[]>(),rows=new Map<string,Vpnv4Row[]>();const cfg=(n:VrfNode)=>vrfsOf(n.d)[n.vrf]??{};
 for(const n of nodes){const c=cfg(n);const exp=c.rtExport??[];const lb=peLoopback(n.d);
  for(const p of bestPaths(n.id)){if((p as BgpPath&{vpn?:boolean}).vpn)continue; /* imported routes are never re-exported */const L=label(n,p);
   const row:Vpnv4Row={rd:c.rd??'',prefix:p.prefix,len:maskLen(p.mask),nextHop:lb??'0.0.0.0',label:L,rtExport:exp,vrfsImported:[],from:n.d.name,local:true,asPath:[...p.asPath]};
   for(const m of nodes){if(m.d.id===n.d.id)continue;if(!vpnPeers(n.d).includes(m.d))continue;const imp=cfg(m).rtImport??[];if(!imp.some(rt=>exp.includes(rt)))continue;if(!lb)continue;
    row.vrfsImported.push(`${m.d.name}:${m.vrf}`);
    const q:BgpPath&{vpn?:boolean;vpnLabel?:number;vpnPe?:string}={...p,asPath:[...p.asPath],communities:[...p.communities],nextHop:lb,from:lb,ibgp:true,local:false,weight:0,routerId:rid(n.d),fixedValid:true,igpMetric:0,best:false,multipath:false,vpn:true,vpnLabel:L,vpnPe:n.d.id,iface:undefined} as BgpPath&{vpn?:boolean;vpnLabel?:number;vpnPe?:string};
    const a=inject.get(m.id)??[];a.push(q);inject.set(m.id,a);
    const rr=rows.get(m.d.id)??[];rr.push({...row,local:false,vrfsImported:[m.vrf]});rows.set(m.d.id,rr);}
   const mine=rows.get(n.d.id)??[];mine.push(row);rows.set(n.d.id,mine);}}
 return {inject,rows};}
void ip2n;
