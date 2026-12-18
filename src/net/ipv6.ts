/* IPv6 end to end (v34): dual-stack interfaces, link-local (EUI-64), SLAAC from router advertisements, DHCPv6
   (stateless O-flag / stateful M-flag, relay), duplicate address detection, NDP neighbour discovery, ICMPv6 echo /
   unreachable / time-exceeded, static routes, OSPFv3 (`ipv6 ospf PID area A`), RIPng and EIGRPv6 (shared DV engine),
   IPv6 ACLs (`ipv6 traffic-filter`, implicit ND permits before the implicit deny), host IPv6 (Windows / Linux).

   Layer 2 is the same as IPv4: link segments are found with the engine's frame delivery (VLANs, trunks, STP, port
   security all apply) and every forwarded packet crosses the switches as a real frame. */
import type {Device} from '../board.ts';
import type {Ip6If,Ip6AclRule,Host6Cfg,SimEvent} from './types.ts';
import {deliver,isHostDev,isRouterDev,shortIf,type Ctx,type L3If,type Rec,type MacStore} from './topology.ts';
import {macFor} from '../portTelemetry.ts';
import {headers} from './pdu.ts';
import {runRip,runEigrp,eigrpIfDefaults,type DvSpeaker,type DvAdj,type DvIface,type Family} from './dv.ts';

// ------------------------------------------------------------------ address arithmetic
export function v6parse(s:string):number[]|undefined{s=s.trim().toLowerCase().split('%')[0];if(!/^[0-9a-f:.]+$/.test(s)||!s.includes(':'))return;
 const dbl=s.split('::');if(dbl.length>2)return;const part=(x:string)=>x?x.split(':'):[];const a=part(dbl[0]),b=dbl.length===2?part(dbl[1]):[];
 const conv=(l:string[])=>{const out:number[]=[];for(const h of l){if(h.includes('.')){const q=h.split('.').map(Number);if(q.length!==4||q.some(x=>!(x>=0&&x<=255)))return;out.push((q[0]<<8)|q[1],(q[2]<<8)|q[3]);continue;}if(!/^[0-9a-f]{1,4}$/.test(h))return;out.push(parseInt(h,16));}return out;};
 const A=conv(a),B=conv(b);if(!A||!B)return;if(dbl.length===1)return A.length===8?A:undefined;const fill=8-A.length-B.length;if(fill<1)return;return [...A,...Array(fill).fill(0),...B];}
export const isV6=(s:unknown):s is string=>typeof s==='string'&&!!v6parse(s);
export function v6fmt(h:number[]):string{let best=-1,bl=0;for(let i=0;i<8;){if(h[i]!==0){i++;continue;}let j=i;while(j<8&&h[j]===0)j++;if(j-i>bl&&j-i>=2){best=i;bl=j-i;}i=j;}
 const hx=h.map(x=>x.toString(16));if(best<0)return hx.join(':');return `${hx.slice(0,best).join(':')}::${hx.slice(best+bl).join(':')}`;}
export const v6norm=(s:string)=>{const h=v6parse(s);return h?v6fmt(h):s.toLowerCase();};
export function v6net(addr:string,len:number):string{const h=v6parse(addr)!;const o=h.map((x,i)=>{const bits=Math.max(0,Math.min(16,len-i*16));return bits===16?x:bits===0?0:x&((0xffff<<(16-bits))&0xffff);});return v6fmt(o);}
export const v6in=(addr:string,prefix:string,len:number)=>{const a=v6parse(addr);if(!a)return false;return v6net(addr,len)===v6net(prefix,len);};
export const isLinkLocal=(a:string)=>/^fe[89ab]/i.test(v6norm(a));
export const isMulticast6=(a:string)=>/^ff/i.test(v6norm(a));
/** modified EUI-64 interface identifier from a MAC (insert FFFE, flip the universal/local bit) */
export function eui64(mac:string):number[]{const b=mac.replace(/[^0-9a-f]/gi,'').match(/../g)!.map(x=>parseInt(x,16));b[0]^=0x02;return [(b[0]<<8)|b[1],(b[2]<<8)|0xff,(0xfe<<8)|b[3],(b[4]<<8)|b[5]];}
export const withIid=(prefix:string,iid:number[])=>{const p=v6parse(prefix)!;return v6fmt([...p.slice(0,4),...iid]);};
export const solicitedNode=(a:string)=>{const h=v6parse(a)!;return v6fmt([0xff02,0,0,0,0,1,0xff00|(h[6]&0xff),h[7]]);};
/** the Ethernet multicast MAC a solicited-node group maps to (33:33 + the address's low 32 bits: ff + its low 24) */
export const solicitedMac=(a:string)=>{const h=v6parse(a);if(!h)return '33:33:ff:00:00:00';const b=[0xff,h[6]&0xff,h[7]>>8,h[7]&0xff];return '33:33:'+b.map(x=>x.toString(16).padStart(2,'0')).join(':');};
const famV6:Family={major:()=>undefined,covers:(s,p)=>{const [sn,sl]=s.split('/'),[pn,pl]=p.split('/');return Number(pl)>=Number(sl)&&v6net(pn,Number(sl))===v6net(sn,Number(sl));},maskOf:(p)=>p.split('/')[1]};

// ------------------------------------------------------------------ model
export type V6Addr={addr:string;len:number;scope:'link-local'|'global'|'unique-local';origin:'manual'|'eui64'|'link-local'|'slaac'|'dhcpv6';state:'PREFERRED'|'DUPLICATE'};
export type V6If={key:string;l3:L3If;dev:Device;name:string;up:boolean;cfg?:Ip6If;addrs:V6Addr[];ll?:string;segment:string[];ra?:V6Ra};
export type V6Ra={router:string;routerIf:string;prefixes:{prefix:string;len:number;auto:boolean}[];managed:boolean;other:boolean;lifetimeS:number};
export type V6Route={code:'C'|'L'|'S'|'O'|'OI'|'OE2'|'R'|'D'|'EX'|'ND';prefix:string;len:number;nextHop?:string;iface?:string;ad:number;metric:number};
export type V6Host={mode:Host6Cfg['mode'];addrs:V6Addr[];gateway?:string;dns?:string[];ra?:V6Ra;dhcp?:{server:string;pool:string}};
export type V6Model={ifs:Map<string,V6If[]>;byKey:Map<string,V6If>;owner:Map<string,V6If>;rib:Map<string,V6Route[]>;hosts:Map<string,V6Host>;
 ospf:Map<string,{routerId:string;nbr:string;nbrRid:string;iface:string;state:'FULL';area:number}[]>;ripng?:ReturnType<typeof runRip>;eigrp?:Map<number,ReturnType<typeof runEigrp>>;problems:{dev:string;msg:string}[]};

const cfgOf=(i:L3If):Ip6If|undefined=>{const n=i.dev.net;if(!n)return;
 if(i.kind==='svi')return n.svis?.[String(i.vlan)]?.ipv6 as Ip6If|undefined;
 if(i.kind==='loop')return (n.loopbacks?.[i.name.replace(/^Loopback/,'')] as {ipv6?:Ip6If}|undefined)?.ipv6;
 if(i.kind==='sub')return (n.ifaces?.[i.port??'']?.sub?.[String(i.name.split('.').pop())] as {ipv6?:Ip6If}|undefined)?.ipv6;
 return n.ifaces?.[i.port??'']?.ipv6;};
export const host6Of=(d:Device):Host6Cfg=>d.net?.host6??{mode:'auto'};
const v6on=(i:L3If)=>{if(isHostDev(i.dev))return i.kind==='nic'&&host6Of(i.dev).mode!=='off';const c=cfgOf(i);return !!c&&!c.shutdown&&!!(c.enable||c.addresses?.length||c.autoconfig||c.dhcp);};
const scopeOf=(a:string):V6Addr['scope']=>isLinkLocal(a)?'link-local':/^f[cd]/i.test(v6norm(a))?'unique-local':'global';
/** any IPv6 configuration on the board (hosts alone only have link-locals) */
export const v6Configured=(b:import('../board.ts').Board)=>b.devices.some(d=>!!d.net&&(d.net.ipv6Routing||d.net.host6?.mode==='static'||d.net.host6?.mode==='dhcpv6'||Object.values(d.net.ifaces??{}).some(f=>f.ipv6)||Object.values(d.net.svis??{}).some(f=>f.ipv6)||Object.values(d.net.loopbacks??{}).some(f=>f.ipv6)));
const memo=new WeakMap<Ctx,V6Model>();
export function v6Of(c:Ctx):V6Model{let m=memo.get(c);if(!m){m=build(c);memo.set(c,m);}return m;}

function build(c:Ctx):V6Model{
 const ifs=new Map<string,V6If[]>(),byKey=new Map<string,V6If>(),problems:{dev:string;msg:string}[]=[];
 for(const [id,list] of c.ifs){const out:V6If[]=[];for(const i of list){if(i.vip||!v6on(i))continue;const cf=cfgOf(i);const addrs:V6Addr[]=[];
   const typedLl=cf?.addresses?.find(a=>a.linkLocal);const ll=i.kind==='loop'&&!typedLl?undefined:typedLl?v6norm(typedLl.addr):i.mac?withIid('fe80::',eui64(i.mac)):undefined;
   if(ll)addrs.push({addr:ll,len:64,scope:'link-local',origin:typedLl?'manual':'link-local',state:'PREFERRED'});
   if(isHostDev(i.dev)){const h=host6Of(i.dev);if(h.mode==='static'&&isV6(h.addr))addrs.push({addr:v6norm(h.addr),len:h.len??64,scope:scopeOf(h.addr),origin:'manual',state:'PREFERRED'});}
   const hwMac=i.mac||macFor(i.dev.id,'base'); /* loopbacks / tunnels take the router's base MAC for EUI-64 (IOS) */
   for(const a of cf?.addresses??[]){if(a.linkLocal||!isV6(a.addr))continue;const ad=a.eui64?withIid(v6net(a.addr,64),eui64(hwMac)):v6norm(a.addr);addrs.push({addr:ad,len:a.len,scope:scopeOf(ad),origin:a.eui64?'eui64':'manual',state:'PREFERRED'});}
   const v:V6If={key:i.key,l3:i,dev:i.dev,name:i.name,up:i.up,cfg:cf,addrs,ll,segment:[]};out.push(v);byKey.set(i.key,v);}
  ifs.set(id,out);}
 // link segments: which IPv6 interfaces hear each other's all-nodes multicast over layer 2
 // computed on first use: a board without IPv6 configuration never pays for it (every host still has its link-local address)
 for(const v of byKey.values()){let seg:string[]|undefined;Object.defineProperty(v,'segment',{configurable:true,enumerable:true,get:()=>{if(!seg){seg=[];if(v.up&&v.l3.kind!=='loop'){const r=deliver(c,null,null,v.l3,{src:v.l3.mac,dst:'33:33:00:00:00:01',kind:'NDP',summary:'',l3:[]});seg=r.map(x=>x.key).filter(k=>k!==v.key&&byKey.has(k));}}return seg;}});}
 const any6=c.b.devices.some(d=>!!d.net&&(d.net.ipv6Routing||d.net.host6?.mode==='static'||d.net.host6?.mode==='dhcpv6'||Object.values(d.net.ifaces??{}).some(f=>f.ipv6)||Object.values(d.net.svis??{}).some(f=>f.ipv6)||Object.values(d.net.loopbacks??{}).some(f=>f.ipv6)));
 const dad=()=>{if(!any6)return;for(const v of byKey.values())for(const a of v.addrs){if(a.state!=='PREFERRED')continue;for(const k of v.segment){const o=byKey.get(k)!;if(o.key<v.key&&o.addrs.some(x=>x.addr===a.addr&&x.state==='PREFERRED')){a.state='DUPLICATE';problems.push({dev:v.dev.id,msg:`%IPV6_ND-4-DUPLICATE: Duplicate address ${a.addr} on ${v.name}`});}}}};
 dad();
 // router advertisements
 for(const v of any6?byKey.values():[]){const d=v.dev;if(!v.up||isHostDev(d)||!d.net?.ipv6Routing||v.cfg?.nd?.suppressRa||!v.ll||v.l3.kind==='loop')continue;
  const pf=(v.cfg?.nd?.prefixes?.length?v.cfg.nd.prefixes.map(p=>({prefix:v6net(p.prefix,p.len),len:p.len,auto:!p.noAutoconfig&&p.len===64})):v.addrs.filter(a=>a.scope!=='link-local'&&a.state==='PREFERRED').map(a=>({prefix:v6net(a.addr,a.len),len:a.len,auto:a.len===64})));
  v.ra={router:v.ll,routerIf:v.key,prefixes:pf,managed:!!v.cfg?.nd?.managed,other:!!v.cfg?.nd?.other,lifetimeS:1800};}
 // SLAAC / DHCPv6 clients (hosts and router interfaces with `autoconfig` / `dhcp`)
 const hosts=new Map<string,V6Host>();let dhcpIx=0;
 /* a host (server) with DHCPv6 pools answers SOLICITs on its own link (services.dhcpv6 not switched off): the pool whose prefix
    covers the link (or the only pool) serves; on-link SOLICITs go to ff02::1:2, so any server on the segment hears them */
 const hostPool=(o:V6If)=>{if(!isHostDev(o.dev)||(o.dev.net?.services as {dhcpv6?:{enabled?:boolean}}|undefined)?.dhcpv6?.enabled===false)return undefined;const ps=o.dev.net?.ipv6DhcpPools??[];if(!ps.length)return undefined;
  const g=o.addrs.find(a=>a.scope!=='link-local'&&a.state==='PREFERRED');return ps.find(p=>p.addressPrefix&&g&&v6in(g.addr,p.addressPrefix.prefix,p.addressPrefix.len))??(ps.length===1?ps[0]:undefined);};
 const dhcpFrom=(v:V6If):{addr?:string;dns?:string[];server:string;pool:string}|undefined=>{
  for(const k of v.segment){const o=byKey.get(k)!;const sv=o.cfg?.dhcpServer;const pool=sv?(o.dev.net?.ipv6DhcpPools??[]).find(p=>p.name===sv):hostPool(o);
   if(pool){const ap=pool.addressPrefix;return {...(ap?{addr:withIid(ap.prefix,[0,0,0,0x1000+(++dhcpIx)])}:{}),dns:pool.dns,server:o.ll??o.dev.name,pool:pool.name};}
   for(const r of o.cfg?.dhcpRelay??[]){const srv=[...byKey.values()].find(x=>x.addrs.some(a=>a.addr===v6norm(r)));const p2=srv?.cfg?.dhcpServer?(srv.dev.net?.ipv6DhcpPools??[]).find(p=>p.name===srv.cfg!.dhcpServer):srv?(srv.dev.net?.ipv6DhcpPools??[])[0]:undefined;
    if(p2){const ap=p2.addressPrefix;return {...(ap?{addr:withIid(ap.prefix,[0,0,0,0x1000+(++dhcpIx)])}:{}),dns:p2.dns,server:v6norm(r),pool:p2.name};}}}
  return undefined;};
 for(const v of [...byKey.values()].sort((a,b)=>a.key<b.key?-1:1)){const host=isHostDev(v.dev);if(!any6){if(host)hosts.set(v.dev.id,{mode:host6Of(v.dev).mode,addrs:v.addrs});continue;}const mode=host?host6Of(v.dev).mode:v.cfg?.autoconfig?'auto':v.cfg?.dhcp?'dhcpv6':undefined;
  const ra=v.segment.map(k=>byKey.get(k)!.ra).find(Boolean);const h:V6Host={mode:(mode??'off') as V6Host['mode'],addrs:v.addrs,ra};
  if(mode==='auto'&&ra){for(const p of ra.prefixes)if(p.auto&&v.l3.mac)v.addrs.push({addr:withIid(p.prefix,eui64(v.l3.mac)),len:64,scope:scopeOf(p.prefix),origin:'slaac',state:'PREFERRED'});
   if(host||v.cfg?.autoconfig==='default')h.gateway=ra.router;}
  if((mode==='dhcpv6')||(mode==='auto'&&ra&&(ra.managed||ra.other))){const r=dhcpFrom(v);if(r){if(r.addr&&(mode==='dhcpv6'||ra?.managed))v.addrs.push({addr:r.addr,len:128,scope:scopeOf(r.addr),origin:'dhcpv6',state:'PREFERRED'});h.dns=r.dns;h.dhcp={server:r.server,pool:r.pool};if(mode==='dhcpv6'&&ra&&host)h.gateway=ra.router;}}
  if(host){const hc=host6Of(v.dev);if(hc.mode==='static'){if(hc.gateway)h.gateway=v6norm(hc.gateway);if(hc.dns)h.dns=[hc.dns];}hosts.set(v.dev.id,h);}}
 dad();
 const owner=new Map<string,V6If>();for(const v of byKey.values())for(const a of v.addrs)if(a.state==='PREFERRED'&&a.scope!=='link-local'&&!owner.has(a.addr))owner.set(a.addr,v);
 // ---- routing
 const rib=new Map<string,V6Route[]>();
 const devs=c.b.devices.filter(d=>ifs.get(d.id)?.length);
 const connected=(d:Device):V6Route[]=>{const r:V6Route[]=[];for(const v of ifs.get(d.id)??[]){if(!v.up)continue;for(const a of v.addrs){if(a.scope==='link-local'||a.state!=='PREFERRED')continue;
  if(a.len<128)r.push({code:'C',prefix:v6net(a.addr,a.len),len:a.len,iface:v.name,ad:0,metric:0});r.push({code:'L',prefix:a.addr,len:128,iface:v.name,ad:0,metric:0});}}return r;};
 const pre=new Map<string,V6Route[]>();for(const d of devs)pre.set(d.id,connected(d));
 const routers=devs.filter(d=>isRouterDev(d)&&d.net?.ipv6Routing);
 for(const d of devs){if(isHostDev(d)){const h=hosts.get(d.id);const nic=(ifs.get(d.id)??[])[0];if(h?.gateway&&nic?.up)pre.get(d.id)!.push({code:'ND',prefix:'::',len:0,nextHop:h.gateway,iface:nic.name,ad:isLinkLocal(h.gateway)?2:1,metric:0});continue;}
  // routers learn a default from RAs only with `ipv6 address autoconfig default`
  for(const v of ifs.get(d.id)??[])if(v.cfg?.autoconfig==='default'){const ra=v.segment.map(k=>byKey.get(k)!.ra).find(Boolean);if(ra)pre.get(d.id)!.push({code:'ND',prefix:'::',len:0,nextHop:ra.router,iface:v.name,ad:2,metric:0});}
  for(const s of d.net?.ipv6Routes??[]){if(!isV6(s.prefix))continue;const cn=pre.get(d.id)!.filter(r=>r.code==='C');let iface=s.iface?(ifs.get(d.id)??[]).find(v=>v.name===s.iface||shortIf(v.name)===s.iface||v.l3.port===s.iface)?.name:undefined;
   if(s.nextHop&&!isLinkLocal(s.nextHop)&&!iface)iface=cn.find(r=>v6in(s.nextHop!,r.prefix,r.len))?.iface??(cn.length?undefined:undefined);
   if(s.nextHop&&isLinkLocal(s.nextHop)&&!iface){problems.push({dev:d.id,msg:`ipv6 route ${s.prefix}/${s.len}: a link-local next hop needs an exit interface`});continue;}
   const recursive=s.nextHop&&!isLinkLocal(s.nextHop)&&!iface;if(iface&&!(ifs.get(d.id)??[]).find(v=>v.name===iface)?.up)continue;
   pre.get(d.id)!.push({code:'S',prefix:v6net(s.prefix,s.len),len:s.len,...(s.nextHop?{nextHop:v6norm(s.nextHop)}:{}),...(iface?{iface}:{}),ad:s.ad??1,metric:0,...(recursive?{}:{})});}}
 // OSPFv3
 const rid=(d:Device)=>d.net?.ospfv3?.routerId??[...(c.ifs.get(d.id)??[])].filter(i=>i.ip&&i.up).sort((a,b)=>(a.kind==='loop'?0:1)-(b.kind==='loop'?0:1)||(b.ip!<a.ip!?-1:1))[0]?.ip;
 const ospf=new Map<string,V6Model['ospf'] extends Map<string,infer V>?V:never>();
 {const sp=routers.filter(d=>d.net?.ospfv3);for(const d of sp)if(!rid(d))problems.push({dev:d.id,msg:'%OSPFv3-4-NORTRID: OSPFv3 process '+d.net!.ospfv3!.pid+' could not pick a router-id, please configure manually'});
  const on=(v:V6If)=>!!v.cfg?.ospf&&v.dev.net?.ospfv3?.pid===v.cfg.ospf.pid&&!!rid(v.dev)&&v.up;
  const passive=(v:V6If)=>(v.dev.net?.ospfv3?.passive??[]).some(p=>[v.name,shortIf(v.name),v.l3.port,'default'].includes(p))||v.l3.kind==='loop';
  const adj=new Map<string,{me:V6If;nbr:V6If;cost:number}[]>();
  for(const d of sp)for(const v of ifs.get(d.id)??[]){if(!on(v)||passive(v))continue;for(const k of v.segment){const o=byKey.get(k)!;if(!on(o)||passive(o)||o.cfg!.ospf!.area!==v.cfg!.ospf!.area)continue;
   const l=adj.get(d.id)??[];l.push({me:v,nbr:o,cost:v.cfg!.ospf!.cost??Math.max(1,Math.floor(100/Math.max(1,v.l3.speed)))});adj.set(d.id,l);
   const n=ospf.get(d.id)??[];n.push({routerId:rid(d)!,nbr:o.ll??'',nbrRid:rid(o.dev)!,iface:v.name,state:'FULL',area:v.cfg!.ospf!.area});ospf.set(d.id,n);}}
  for(const s of sp){if(!rid(s))continue;const dist=new Map([[s.id,0]]),first=new Map<string,{me:V6If;nbr:V6If}[]>(),done=new Set<string>();
   for(;;){let u:string|undefined;for(const [k,dd] of dist)if(!done.has(k)&&(u===undefined||dd<dist.get(u)!))u=k;if(u===undefined)break;done.add(u);
    for(const a of adj.get(u)??[]){const n=a.nbr.dev.id,nd=dist.get(u)!+a.cost,fh=u===s.id?[{me:a.me,nbr:a.nbr}]:first.get(u)!;if(!dist.has(n)||nd<dist.get(n)!){dist.set(n,nd);first.set(n,[...fh]);}else if(nd===dist.get(n)&&!done.has(n))first.set(n,[...first.get(n)!,...fh.filter(x=>!first.get(n)!.some(y=>y.nbr.key===x.nbr.key))]);}}
   const myAreas=new Set((ifs.get(s.id)??[]).filter(on).map(v=>v.cfg!.ospf!.area));const own=new Set(pre.get(s.id)!.map(r=>r.prefix+'/'+r.len));
   const best=new Map<string,{m:number;hops:{me:V6If;nbr:V6If}[];ia:boolean}>();
   for(const [t,dd] of dist){if(t===s.id)continue;for(const v of ifs.get(t)??[]){if(!on(v))continue;for(const a of v.addrs){if(a.scope==='link-local'||a.state!=='PREFERRED')continue;const len=v.l3.kind==='loop'?128:a.len;const p=v6net(a.addr,len),k=p+'/'+len;if(own.has(k))continue;
    const m=dd+(v.cfg!.ospf!.cost??Math.max(1,Math.floor(100/Math.max(1,v.l3.speed))));const cur=best.get(k);if(!cur||m<cur.m)best.set(k,{m,hops:first.get(t)!,ia:!myAreas.has(v.cfg!.ospf!.area)});}}}
   for(const [k,b] of best){const [p,l]=k.split('/');for(const h of b.hops)pre.get(s.id)!.push({code:b.ia?'OI':'O',prefix:p,len:Number(l),nextHop:h.nbr.ll,iface:h.me.name,ad:110,metric:b.m});}}}
 // RIPng / EIGRPv6 on the shared DV engine (next hop = the neighbour's link-local address)
 const dvIf=(v:V6If,passive:boolean,asn?:number):DvIface=>{const df=eigrpIfDefaults(v.l3.speed,v.name);const ic=v.l3.port?v.dev.net?.ifaces?.[v.l3.port]:undefined;
  const g=v.addrs.find(a=>a.scope!=='link-local'&&a.state==='PREFERRED');return {key:v.key,dev:v.dev.id,devName:v.dev.name,name:v.name,net:g?`${v6net(g.addr,g.len)}/${g.len}`:undefined,addr:v.ll??'',up:v.up,passive,splitHorizon:asn===undefined?true:ic?.eigrpSplitHorizon?.[String(asn)]!==false,bwKbps:ic?.bandwidth??df.bw,delayTens:ic?.delay??df.delay,summaries:[]};};
 const adjOf=(sps:DvSpeaker[]):DvAdj[]=>{const k2=new Map<string,DvIface>();for(const s of sps)for(const i of s.ifaces)k2.set(i.key,i);const out:DvAdj[]=[];for(const [k,f] of k2)for(const h of byKey.get(k)?.segment??[]){const t=k2.get(h);if(t&&t.dev!==f.dev)out.push({from:{...f,net:undefined},to:{...t,net:undefined}});}return out;};
 const prefixes=(v:V6If)=>v.addrs.filter(a=>a.scope!=='link-local'&&a.state==='PREFERRED').map(a=>`${v6net(a.addr,a.len)}/${a.len}`);
 let ripng:V6Model['ripng'];
 if(routers.some(d=>d.net?.ripng)){const sps:DvSpeaker[]=[];for(const d of routers){const procs=Object.keys(d.net?.ripng??{});if(!procs.length)continue;const name=procs[0],pc=d.net!.ripng![name];
   const vs=(ifs.get(d.id)??[]).filter(v=>v.up&&v.cfg?.rip===name);const ifl=vs.map(v=>({...dvIf(v,v.l3.kind==='loop'),splitHorizon:pc.splitHorizon!==false}));
   const origins=vs.flatMap(v=>prefixes(v).map(p=>({prefix:p,metric:0,iface:v.name})));if(pc.defaultOriginate)origins.push({prefix:'::/0',metric:0,iface:''});
   for(const x of pc.redistribute??[])for(const r of pre.get(d.id)!)if((x.from==='static'&&r.code==='S')||(x.from==='connected'&&r.code==='C'))origins.push({prefix:`${r.prefix}/${r.len}`,metric:typeof x.metric==='number'?Math.max(0,x.metric-1):0,iface:''});
   sps.push({dev:d.id,name:d.name,ifaces:ifl,origins,autoSummary:false,version:2});}
  ripng=runRip(sps,adjOf(sps),famV6);
  for(const [id,l] of ripng.routes)for(const r of l){const [p,len]=r.prefix.split('/');pre.get(id)?.push({code:'R',prefix:p,len:Number(len),nextHop:r.nextHop,iface:r.iface,ad:120,metric:r.metric+1});}} /* RIPng counts the incoming interface: a neighbour's connected net is metric 2 */
 const eigrp=new Map<number,ReturnType<typeof runEigrp>>();
 {const asns=new Set<number>();for(const d of routers)for(const e of d.net?.eigrp??[])if(e.family==='ipv6'&&!e.shutdown)asns.add(e.asn);
  for(const asn of asns){const sps:DvSpeaker[]=[];
   for(const d of routers){const e=(d.net?.eigrp??[]).find(x=>x.family==='ipv6'&&x.asn===asn&&!x.shutdown);if(!e)continue;if(!(e.routerId??rid(d))){problems.push({dev:d.id,msg:`EIGRPv6 ${asn}: no router-id (configure eigrp router-id)`});continue;}
    const vs=(ifs.get(d.id)??[]).filter(v=>v.up&&(e.name?true:v.cfg?.eigrp===asn));const pas=(v:V6If)=>v.l3.kind==='loop'||(e.passive??[]).some(p=>[v.name,shortIf(v.name),v.l3.port,'default'].includes(p));
    const ifl=vs.map(v=>dvIf(v,pas(v),asn));sps.push({dev:d.id,name:d.name,ifaces:ifl,origins:vs.flatMap(v=>prefixes(v).map(p=>{const i=ifl.find(x=>x.key===v.key)!;return {prefix:p,metric:0,bw:i.bwKbps,delay:i.delayTens,iface:v.name};})),autoSummary:false,asn,k:e.k,variance:e.variance,maxPaths:e.maxPaths,wide:!!e.name,stub:e.stub});}
   const res=runEigrp(sps,adjOf(sps),famV6);eigrp.set(asn,res);
   for(const [id,l] of res.routes)for(const r of l){const [p,len]=r.prefix.split('/');pre.get(id)?.push({code:r.external?'EX':'D',prefix:p,len:Number(len),...(r.nextHop?{nextHop:r.nextHop}:{}),iface:r.iface,ad:r.nullRoute?5:r.external?170:90,metric:sps.find(s=>s.wide&&s.dev===id)?Math.round(r.metric/128):r.metric});}}}
 for(const [id,list] of pre){const by=new Map<string,V6Route[]>();for(const r of list){const k=r.prefix+'/'+r.len+(r.code==='L'?'L':'');const cur=by.get(k);if(!cur||r.ad<cur[0].ad||(r.ad===cur[0].ad&&r.metric<cur[0].metric))by.set(k,[r]);else if(r.ad===cur[0].ad&&r.metric===cur[0].metric&&cur.length<4&&!cur.some(x=>x.nextHop===r.nextHop))cur.push(r);}
  rib.set(id,[...by.values()].flat().sort((a,b)=>a.prefix<b.prefix?-1:a.prefix>b.prefix?1:a.len-b.len));}
 for(const d of c.b.devices)if(isRouterDev(d)&&!d.net?.ipv6Routing&&(ifs.get(d.id)??[]).some(v=>v.addrs.some(a=>a.scope!=='link-local'))&&(d.net?.ipv6Routes?.length||d.net?.ospfv3||d.net?.ripng||(d.net?.eigrp??[]).some(e=>e.family==='ipv6')))problems.push({dev:d.id,msg:'IPv6 routing configured but `ipv6 unicast-routing` is off: the router does not forward IPv6 or send RAs'});
 return {ifs,byKey,owner,rib,hosts,ospf,ripng,eigrp,problems};}

// ------------------------------------------------------------------ ACLs
export function acl6Allows(d:Device,name:string|undefined,p:{src:string;dst:string;proto:'icmp'|'tcp'|'udp';icmpType?:string;dport?:number}):{ok:boolean;rule?:Ip6AclRule}{
 if(!name)return {ok:true};const acl=d.net?.ipv6Acls?.[name];if(!acl)return {ok:true}; /* IOS: a missing ACL filters nothing */
 const m=(spec:string,a:string)=>{const s=spec.trim().toLowerCase();if(s==='any')return true;if(s.startsWith('host '))return v6norm(s.slice(5))===v6norm(a);const [pp,l]=s.split('/');return isV6(pp)&&v6in(a,pp,Number(l??128));};
 for(const r of [...acl.rules].sort((x,y)=>x.seq-y.seq)){if(r.proto!=='ipv6'&&r.proto!==p.proto)continue;if(!m(r.src,p.src)||!m(r.dst,p.dst))continue;if(r.dport!==undefined&&r.dport!==p.dport)continue;if(r.icmpType&&p.proto==='icmp'&&r.icmpType!==p.icmpType)continue;return {ok:r.action==='permit',rule:r};}
 if(p.proto==='icmp'&&(p.icmpType==='nd-na'||p.icmpType==='nd-ns'))return {ok:true}; /* implicit permit icmp any any nd-na / nd-ns */
 return {ok:false};}

// ------------------------------------------------------------------ forwarding
export type Nd6Cache=Map<string,Map<string,{mac:string;iface:string;state:'REACH'|'STALE'|'INCMP';age:number}>>;
export type Ping6Result={replies:{seq:number;from:string;type:'echo-reply'|'unreachable-net'|'unreachable-host'|'admin-prohibited'|'ttl-exceeded'|'timeout';hops?:number}[];events:SimEvent[];output:string[];hops?:{ttl:number;from?:string}[]};
function lookup(m:V6Model,dev:string,dst:string):V6Route[]{let best:V6Route[]=[];let bl=-1;for(const r of m.rib.get(dev)??[]){if(r.code==='L')continue;if(r.len<bl)continue;if(!v6in(dst,r.prefix,r.len))continue;if(r.len>bl){best=[r];bl=r.len;}else best.push(r);}return best;}
const ownsAddr=(m:V6Model,dev:string,a:string)=>(m.ifs.get(dev)??[]).some(v=>v.addrs.some(x=>x.addr===a&&x.state==='PREFERRED'));
/** one direction of a packet from `from` to `dst`; returns where it ends */
function walk(c:Ctx,m:V6Model,mac:MacStore|null,rec:Rec|null,nd:Nd6Cache,from:string,src:string,dst:string,hopLimit:number,kind:'echo-request'|'echo-reply'):
 {ok:boolean;at:string;type?:Ping6Result['replies'][number]['type'];by?:string;byIf?:string;reason?:string;hops:number}{
 let cur=from,inIf:V6If|undefined,hl=hopLimit,hops=0;const dev=(id:string)=>c.b.devices.find(d=>d.id===id)!;
 const emit=(e:Omit<SimEvent,'seq'|'time'>)=>{if(rec){rec.emit(e);rec.t+=0.5;}};
 for(let guard=0;guard<64;guard++){const d=dev(cur);
  if(ownsAddr(m,cur,dst)||(isLinkLocal(dst)&&(m.ifs.get(cur)??[]).some(v=>v.ll===dst))){emit({device:cur,kind:'ICMPv6',summary:`ICMPv6 ${kind} ${src} → ${dst} received`,layers:{in:[`Layer 3: IPv6 Src ${src} Dst ${dst} Hop Limit ${hl}`],out:[]},action:'receive'});return {ok:true,at:cur,hops};}
  if(guard>0){if(isHostDev(d))return {ok:false,at:cur,type:'unreachable-host',reason:`${d.name} is a host: it does not forward IPv6`,hops};
   if(!d.net?.ipv6Routing)return {ok:false,at:cur,type:'unreachable-net',reason:`${d.name}: ipv6 unicast-routing is off — the packet is dropped`,hops};
   if(inIf){const a=acl6Allows(d,inIf.cfg?.aclIn,{src,dst,proto:'icmp',icmpType:kind});if(!a.ok){emit({device:cur,kind:'ICMPv6',summary:`ICMPv6 ${kind} denied by ipv6 traffic-filter ${inIf.cfg?.aclIn} in on ${inIf.name}`,layers:{in:[],out:[]},action:'drop',reason:a.rule?`deny (seq ${a.rule.seq})`:'implicit deny'});return {ok:false,at:cur,type:'admin-prohibited',by:cur,reason:`denied by ipv6 access-list ${inIf.cfg?.aclIn} (in, ${inIf.name})`,hops};}}
   hl--;if(hl<=0){emit({device:cur,kind:'ICMPv6',summary:`ICMPv6 time exceeded (hop limit) at ${d.name}`,layers:{in:[],out:[]},action:'drop'});return {ok:false,at:cur,type:'ttl-exceeded',by:cur,byIf:inIf?.key,hops};}}
  // route lookup
  let egress:V6If|undefined,nh=dst;
  if(isLinkLocal(dst)){egress=guard===0?(m.ifs.get(cur)??[]).find(v=>v.up&&v.segment.some(k=>m.byKey.get(k)!.ll===dst)):undefined;if(!egress)return {ok:false,at:cur,type:'unreachable-host',reason:'link-local destination is not on any attached link',hops};}
  else{const rs=lookup(m,cur,dst);if(!rs.length)return {ok:false,at:cur,type:'unreachable-net',by:cur,reason:`${d.name}: no route to ${dst}`,hops};const r=rs[0];
   if(r.nextHop){nh=r.nextHop;if(!r.iface){const rr=lookup(m,cur,nh).find(x=>x.code==='C');if(!rr)return {ok:false,at:cur,type:'unreachable-net',by:cur,reason:`${d.name}: next hop ${nh} unresolved`,hops};egress=(m.ifs.get(cur)??[]).find(v=>v.name===rr.iface);}}
   if(!egress)egress=(m.ifs.get(cur)??[]).find(v=>v.name===r.iface);}
  if(!egress||!egress.up)return {ok:false,at:cur,type:'unreachable-net',by:cur,reason:`${d.name}: exit interface down`,hops};
  if(guard>0||!isHostDev(d)){const a=acl6Allows(d,egress.cfg?.aclOut,{src,dst,proto:'icmp',icmpType:kind});if(!a.ok){emit({device:cur,kind:'ICMPv6',summary:`ICMPv6 ${kind} denied by ipv6 traffic-filter ${egress.cfg?.aclOut} out on ${egress.name}`,layers:{in:[],out:[]},action:'drop'});return {ok:false,at:cur,type:'admin-prohibited',by:cur,reason:`denied by ipv6 access-list ${egress.cfg?.aclOut} (out, ${egress.name})`,hops};}}
  // neighbour discovery on the egress link
  const tgt=egress.segment.map(k=>m.byKey.get(k)!).find(v=>v.ll===nh||v.addrs.some(a=>a.addr===nh&&a.state==='PREFERRED'));
  const cache=nd.get(cur)??new Map();nd.set(cur,cache);
  if(!tgt){cache.set(nh,{mac:'',iface:egress.name,state:'INCMP',age:0});emit({device:cur,kind:'NDP',summary:`NDP neighbor solicitation for ${nh} (to ${solicitedNode(nh)}) — no answer`,layers:{in:[],out:[`Layer 3: ICMPv6 type 135 target ${nh}`]},action:'drop',reason:'address unreachable'});return {ok:false,at:cur,type:'unreachable-host',by:cur,reason:`${d.name}: ${nh} does not answer neighbor solicitation (address unreachable)`,hops};}
  if(!cache.get(nh)||cache.get(nh)!.state==='INCMP'){emit({device:cur,kind:'NDP',summary:`NDP NS ${egress.ll??''} → ${solicitedNode(nh)} who has ${nh}?`,layers:{in:[],out:[`Layer 3: ICMPv6 type 135 target ${nh}`]},headers:headers({ip6:{src:egress.ll??'::',dst:solicitedNode(nh),hl:255,next:58},icmp6:{type:135,code:0,target:nh,lla:egress.l3.mac}},{src:egress.l3.mac,dst:solicitedMac(nh),tag:null}),action:'send'});
   emit({device:tgt.dev.id,kind:'NDP',summary:`NDP NA ${nh} is at ${tgt.l3.mac}`,layers:{in:[],out:[`Layer 3: ICMPv6 type 136 target ${nh}`]},headers:headers({ip6:{src:nh,dst:egress.ll??'::',hl:255,next:58},icmp6:{type:136,code:0,target:nh,lla:tgt.l3.mac}},{src:tgt.l3.mac,dst:egress.l3.mac,tag:null}),action:'reply'});
   cache.set(nh,{mac:tgt.l3.mac,iface:egress.name,state:'REACH',age:0});const back=nd.get(tgt.dev.id)??new Map();nd.set(tgt.dev.id,back);if(egress.ll&&!back.has(egress.ll))back.set(egress.ll,{mac:egress.l3.mac,iface:tgt.name,state:'STALE',age:0});}
  // the frame crosses layer 2 (switches, VLANs, STP, port security) for real
  const heard=deliver(c,mac,rec,egress.l3,{src:egress.l3.mac,dst:tgt.l3.mac,kind:'ICMPv6',pdu:{ip6:{src,dst,hl,next:58},icmp6:{type:kind==='echo-request'?128:129,code:0}},summary:`ICMPv6 ${kind} ${src} → ${dst} Hop Limit ${hl}`,l3:[`Layer 3: IPv6 Src ${src} Dst ${dst} Hop Limit ${hl}`,'Layer 4: ICMPv6 '+(kind==='echo-request'?'type 128':'type 129')]});
  if(!heard.some(x=>x.key===tgt.key))return {ok:false,at:cur,type:'timeout',reason:'frame lost at layer 2',hops};
  inIf=tgt;cur=tgt.dev.id;hops++;}
 return {ok:false,at:cur,type:'timeout',hops};}

export function ping6(c:Ctx,mac:MacStore|null,rec:Rec|null,nd:Nd6Cache,fromId:string,target:string,count=4,opts:{hopLimit?:number}={}):Ping6Result{
 const m=v6Of(c),out:string[]=[],replies:Ping6Result['replies']=[];const d=c.b.devices.find(x=>x.id===fromId);const events=()=>rec?.events??[];
 if(!d)return {replies,events:events(),output:['% Unknown device']};
 const dst=v6norm(target);
 if(dst==='::1'){for(let s=0;s<count;s++)replies.push({seq:s,from:'::1',type:'echo-reply'});return {replies,events:events(),output:[`Reply from ::1: time<1ms`]};}
 const mine=m.ifs.get(fromId)??[];if(!mine.length)return {replies,events:events(),output:[`% IPv6 is not enabled on ${d.name}`]};
 // source address selection (RFC 6724, IOS): the egress interface's global address for the route to the destination
 const rt0=isLinkLocal(dst)?undefined:lookup(m,fromId,dst)[0];const viaNh=rt0?.nextHop&&!rt0.iface?lookup(m,fromId,rt0.nextHop).find(x=>x.code==='C'):undefined;
 const egName=rt0?.iface??viaNh?.iface;const srcIf=(egName?mine.find(v=>v.name===egName):undefined)??mine.find(v=>v.up&&v.l3.kind!=='loop')??mine[0];
 const glob=(v:V6If)=>v.addrs.find(a=>a.scope!=='link-local'&&a.state==='PREFERRED')?.addr;
 const g=isLinkLocal(dst)?srcIf.ll:glob(srcIf)??mine.filter(v=>v.l3.kind!=='loop').map(glob).find(Boolean)??mine.map(glob).find(Boolean);
 const src=g??srcIf.ll??'::';if(ownsAddr(m,fromId,dst)){for(let s=0;s<count;s++)replies.push({seq:s,from:dst,type:'echo-reply'});return {replies,events:events(),output:[`Reply from ${dst}: time<1ms`]};}
 const hl=opts.hopLimit??(d.kind==='workstation'?128:64);
 for(let s=0;s<count;s++){const f=walk(c,m,mac,rec,nd,fromId,src,dst,hl,'echo-request');
  if(!f.ok){const ing=f.byIf?m.byKey.get(f.byIf):undefined;const by=f.by?(ing?.addrs.find(a=>a.scope!=='link-local'&&a.state==='PREFERRED')?.addr??(m.ifs.get(f.by)??[]).flatMap(v=>v.addrs).find(a=>a.scope!=='link-local')?.addr??f.by):dst;replies.push({seq:s,from:by,type:f.type??'timeout',hops:f.hops});out.push(f.reason??'Request timed out.');continue;}
  const back=walk(c,m,mac,rec,nd,f.at,dst,src,64,'echo-reply');
  if(!back.ok){replies.push({seq:s,from:dst,type:back.type==='admin-prohibited'?'admin-prohibited':'timeout'});out.push(`reply lost: ${back.reason??'timeout'}`);continue;}
  replies.push({seq:s,from:dst,type:'echo-reply',hops:f.hops});}
 const ok=replies.filter(r=>r.type==='echo-reply').length;
 out.unshift(`Pinging ${dst} from ${src}:`);out.push(`Success rate is ${Math.round(ok/count*100)} percent (${ok}/${count})`);
 return {replies,events:events(),output:out};}

export function traceroute6(c:Ctx,nd:Nd6Cache,fromId:string,target:string,max=30):Ping6Result{const hops:{ttl:number;from?:string}[]=[];const m=v6Of(c);
 for(let ttl=1;ttl<=max;ttl++){const r=ping6(c,null,null,nd,fromId,target,1,{hopLimit:ttl});const x=r.replies[0];
  if(x?.type==='echo-reply'){hops.push({ttl,from:v6norm(target)});break;}
  if(x?.type==='ttl-exceeded'){hops.push({ttl,from:x.from});continue;}
  hops.push({ttl,...(x&&x.type!=='timeout'?{from:x.from}:{})});if(x&&x.type!=='timeout')break;}
 void m;return {replies:[],events:[],output:hops.map(h=>`${String(h.ttl).padStart(2)}  ${h.from??'*'}`),hops};}
