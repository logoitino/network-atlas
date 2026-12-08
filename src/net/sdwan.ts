/* SD-WAN path steering and policy-based routing (v38).
   - FortiOS `config system sdwan` (Meraki uplink selection writes the same NetConfig.sdwan block): members (WAN ports and
     IPsec overlays), performance-SLA health checks (latency / jitter / packet loss measured by probes sent out of each
     member) and service rules that pick a member per traffic class — manual, best quality, lowest-cost SLA, load-balance.
   - IOS-XE `route-map` + `ip policy route-map` with `set ip next-hop verify-availability A n track T` (IP SLA / track):
     the Cisco way to steer a class onto a WAN path and fail over.
   Both decide the egress of forwarded packets before the routing table, in the packet engine and in the traffic model, so
   Simulation, Path and the performance report agree. Probe metrics come from the topology: per-hop forwarding delay, the
   provider hop, WAN emulation on interfaces (`impair`), dead underlays / tunnels. All deterministic. */
import type {Device} from '../board.ts';
import type {RouteEntry,Sdwan,SdwanHealthCheck,SdwanMember,SdwanRule,SdwanSla,LinkImpair} from './types.ts';
import {lookupRoute,ownerNear,flowHash,shortIf,type Ctx,type L3If} from './topology.ts';
import {isIp,sameNet,maskLen} from './ip.ts';
import {evalAcl} from './features.ts';
import {tunnelFor} from './traffic.ts';

export type SteerPkt={/** packet size (bytes) for policy-match counters */bytes?:number;src:string;dst:string;proto?:'tcp'|'udp'|'icmp';dport?:number;sport?:number;dscp?:number;app?:string};
export type MemberHealth={member:number;iface:string;alive:boolean;latencyMs:number;jitterMs:number;lossPct:number;detail:string};
export type CheckResult={name:string;server:string;members:(MemberHealth&{sla:{id:number;pass:boolean}[]})[]};
export type Steer={route:RouteEntry;why:string;rule?:string;member?:number};

const r1=(x:number)=>Math.round(x*10)/10;
/** FNV's low bits barely change between similar keys: finalise before taking a modulus */
const mix=(h:number)=>{h^=h>>>16;h=Math.imul(h,0x45d9f3b);h^=h>>>16;return h>>>0;};
const WAN_ONE_WAY_MS=8; /* a probe that crosses a provider (ISP/internet) router: metro + transit, one way */
const HOP_MS=0.05;

function memberIf(c:Ctx,d:Device,m:{iface:string}):L3If|undefined{const l=c.ifs.get(d.id)??[];const k=m.iface.toLowerCase();
 return l.find(i=>i.name.toLowerCase()===k||shortIf(i.name).toLowerCase()===k||(i.port??'').toLowerCase()===k);}
const impairOf=(i:L3If|undefined):LinkImpair|undefined=>i?.port?(i.dev.net?.ifaces?.[i.port] as {impair?:LinkImpair}|undefined)?.impair:undefined;
const isProvider=(d:Device)=>/\b(isp|internet|carrier|provider)\b/i.test(d.name);

/** One probe toward `target` leaving `d` through `first` (an interface, optionally with a next hop). Walks the routed path —
    tunnels included: an overlay member only works while its underlay reaches the peer — adding the delay and impairment of
    every interface crossed. Latency/jitter are round-trip (both directions see the same path). */
export function probeVia(c:Ctx,d:Device,first:L3If|undefined,target:string,gateway?:string,depth=0):{ok:boolean;latencyMs:number;jitterMs:number;lossPct:number;detail:string}{
 let lat=0,jit2=0,keep=1;const add=(i?:L3If)=>{const x=impairOf(i);if(!x)return;lat+=x.latencyMs??0;jit2+=(x.jitterMs??0)**2;keep*=1-Math.min(100,x.lossPct??0)/100;};
 const done=(ok:boolean,detail:string)=>({ok:ok&&keep>0,latencyMs:r1(2*lat),jitterMs:r1(Math.sqrt(2*jit2)),lossPct:r1((1-keep*keep)*100),detail:ok&&keep<=0?`100 % loss on the path (${detail})`:detail});
 if(depth>3)return done(false,'tunnel nesting too deep');
 let cur=d,eg:L3If|undefined=first,nh=gateway;
 for(let hop=0;hop<24;hop++){
  if(hop>0||!eg){if((c.ifs.get(cur.id)??[]).some(i=>i.up&&i.ip===target))return done(true,`reply from ${target} after ${hop} hop${hop===1?'':'s'}`);
   const r=lookupRoute(c,cur,target);if(!r)return done(false,`${cur.name}: no route to ${target}`);eg=(c.ifs.get(cur.id)??[]).find(i=>i.name===r.iface);nh=r.nextHop;}
  if(!eg||!eg.up)return done(false,`${cur.name}: ${eg?.name??'exit interface'} is down`);
  if(eg.kind==='tun'){const tv=tunnelFor(c,cur,eg.ip??'',target,eg.name);if(!tv)return done(false,`${cur.name}: ${eg.name} has no tunnel peer`);if(tv.reason)return done(false,`${tv.label} down: ${tv.reason}`);
   const u=probeVia(c,cur,undefined,tv.outerDst,undefined,depth+1); /* the outer packet follows the routing table */
   if(!u.ok)return done(false,`${tv.label}: underlay to ${tv.outerDst} fails — ${u.detail}`);
   lat+=u.latencyMs/2;jit2+=(u.jitterMs**2)/2;keep*=Math.sqrt(1-u.lossPct/100);lat+=0.1; /* encryption */
   cur=tv.peer;eg=undefined;nh=undefined;continue;}
  add(eg);lat+=HOP_MS;
  const to=nh??(eg.ip&&eg.mask&&sameNet(target,eg.ip,eg.mask)?target:undefined);if(!to)return done(false,`${cur.name}: ${eg.name} has no next hop toward ${target}`);
  const o=ownerNear(c,to,eg);if(!o||!o.up)return done(false,`${cur.name}: next hop ${to} does not answer ARP on ${eg.name}`);
  add(o);if(isProvider(o.dev)&&!isProvider(cur))lat+=WAN_ONE_WAY_MS;
  if(o.dev.id===cur.id)return done(false,'routing loop');cur=o.dev;eg=undefined;nh=undefined;}
 return done(false,'TTL exceeded');}

const HEALTH=new WeakMap<Ctx,Map<string,CheckResult[]>>();
/** Every health check of a device with each member's measured latency / jitter / loss and SLA verdicts (memoised per context). */
export function sdwanHealth(c:Ctx,d:Device):CheckResult[]{let m=HEALTH.get(c);if(!m){m=new Map();HEALTH.set(c,m);}const hit=m.get(d.id);if(hit)return hit;
 const sw=d.net?.sdwan;const out:CheckResult[]=[];m.set(d.id,out);if(!sw?.enabled)return out;
 for(const hc of sw.healthChecks){const res:CheckResult={name:hc.name,server:hc.server.join(' '),members:[]};
  for(const id of hc.members){const mem=sw.members.find(x=>x.id===id);if(!mem)continue;res.members.push({...measure(c,d,mem,hc),sla:[]});}
  for(const x of res.members)x.sla=hc.sla.map(s=>({id:s.id,pass:x.alive&&slaPass(x,s)}));out.push(res);}
 return out;}
const slaPass=(x:{latencyMs:number;jitterMs:number;lossPct:number},s:SdwanSla)=>(s.latencyMs===undefined||x.latencyMs<=s.latencyMs)&&(s.jitterMs===undefined||x.jitterMs<=s.jitterMs)&&(s.lossPct===undefined||x.lossPct<=s.lossPct);
function measure(c:Ctx,d:Device,mem:SdwanMember,hc:SdwanHealthCheck):MemberHealth{const i=memberIf(c,d,mem);
 const base={member:mem.id,iface:i?.name??mem.iface};
 if(mem.status==='disable')return {...base,alive:false,latencyMs:0,jitterMs:0,lossPct:100,detail:'member disabled'};
 if(!i)return {...base,alive:false,latencyMs:0,jitterMs:0,lossPct:100,detail:`interface ${mem.iface} does not exist`};
 let last:ReturnType<typeof probeVia>|undefined;
 for(const s of hc.server){if(!isIp(s))continue;const p=probeVia(c,d,i,s,mem.gateway??gatewayOf(c,d,i));last=p;if(p.ok)return {...base,alive:p.lossPct<100,latencyMs:p.latencyMs,jitterMs:p.jitterMs,lossPct:p.lossPct,detail:p.detail};}
 return {...base,alive:false,latencyMs:0,jitterMs:0,lossPct:100,detail:last?.detail??'no health-check server'};}
/** default next hop of a WAN member: the gateway of a route out of it (static default / DHCP), else none (point-to-point) */
function gatewayOf(c:Ctx,d:Device,i:L3If):string|undefined{if(i.kind==='tun')return undefined;const rs=(c.rib.get(d.id)??[]).filter(r=>r.iface===i.name&&r.nextHop).sort((a,b)=>maskLen(a.mask)-maskLen(b.mask));
 return rs[0]?.nextHop??(d.net?.routes??[]).find(r=>r.nextHop&&i.ip&&i.mask&&sameNet(r.nextHop,i.ip,i.mask))?.nextHop;}

const APP_PORTS:Record<string,{proto?:'tcp'|'udp';ports?:[number,number][];dscp?:number[]}>={voice:{proto:'udp',ports:[[5060,5061],[16384,32767]],dscp:[46]},video:{dscp:[34,36,38]},web:{proto:'tcp',ports:[[80,80],[443,443]]},saas:{proto:'tcp',ports:[[443,443]]},dns:{ports:[[53,53]]},backup:{proto:'tcp',ports:[[873,873],[10000,10000]]},ssh:{proto:'tcp',ports:[[22,22]]}};
const inPfx=(ip:string,list?:string[])=>!list?.length||list.some(x=>{if(x==='all'||x==='any'||x==='0.0.0.0/0')return true;const [n,l]=x.split('/');if(!isIp(n))return false;const len=Number(l??32);const mask=len===0?'0.0.0.0':[0,1,2,3].map(k=>{const b=Math.max(0,Math.min(8,len-8*k));return 256-2**(8-b);}).join('.');return sameNet(ip,n,mask);});
function ruleMatches(r:SdwanRule,p:SteerPkt):boolean{if(r.status==='disable')return false;
 if(!inPfx(p.dst,r.dst)||!inPfx(p.src,r.src))return false;if(r.proto&&p.proto!==r.proto)return false;
 if(r.dport?.length&&!(p.dport!==undefined&&r.dport.some(([a,z])=>p.dport!>=a&&p.dport!<=z)))return false;
 if(r.dscp?.length&&!(p.dscp!==undefined&&r.dscp.includes(p.dscp)))return false;
 if(r.app?.length&&!r.app.some(a=>{if(p.app)return p.app===a;const k=APP_PORTS[a];if(!k)return false;if(k.dscp&&p.dscp!==undefined&&k.dscp.includes(p.dscp))return true;return !!k.ports&&(!k.proto||k.proto===p.proto)&&p.dport!==undefined&&k.ports.some(([x,y])=>p.dport!>=x&&p.dport!<=y);}))return false;
 return true;}

/** SD-WAN member choice for a forwarded packet on `d` (undefined: no SD-WAN rule applies → routing table). */
export function sdwanSteer(c:Ctx,d:Device,p:SteerPkt):Steer|undefined{const sw=d.net?.sdwan as Sdwan|undefined;if(!sw?.enabled)return;
 /* rules only steer traffic the routing table would send into the SD-WAN zone (a member): replies toward the LAN, connected
    networks and other interfaces are routed normally (FortiOS checks the route to the destination over the members) */
 {const rt=lookupRoute(c,d,p.dst);const mem=new Set(sw.members.map(m=>memberIf(c,d,m)?.name).filter(Boolean));if(rt&&(rt.code==='C'||rt.code==='L'||!mem.has(rt.iface)))return;}
 const rule=[...sw.rules].sort((a,b)=>a.id-b.id).find(r=>ruleMatches(r,p));
 const checks=sdwanHealth(c,d);const hcOf=(name?:string)=>name?checks.find(x=>x.name===name):checks[0];
 const healthOf=(id:number,name?:string)=>hcOf(name)?.members.find(x=>x.member===id);
 const live=(id:number,name?:string)=>{const h=healthOf(id,name);if(h)return h.alive;const mem=sw.members.find(x=>x.id===id);const i=mem&&memberIf(c,d,mem);return !!i?.up&&mem?.status!=='disable';};
 const routeFor=(id:number,why:string,rn?:string):Steer|undefined=>{const mem=sw.members.find(x=>x.id===id);const i=mem&&memberIf(c,d,mem);if(!mem||!i)return;
  const gw=mem.gateway??gatewayOf(c,d,i);return {route:{code:'S',prefix:p.dst,mask:'255.255.255.255',...(gw?{nextHop:gw}:{}),iface:i.name,ad:1,metric:0},why,...(rn?{rule:rn}:{}),member:id};};
 const nm=(id:number)=>{const mem=sw.members.find(x=>x.id===id);return mem?(memberIf(c,d,mem)?.name??mem.iface):`member ${id}`;};
 const fmt=(h?:MemberHealth)=>h?(h.alive?`${h.latencyMs} ms, ${h.jitterMs} ms jitter, ${h.lossPct} % loss`:`dead: ${h.detail}`):'no health check';
 if(!rule){if((sw.implicit??'route')==='route')return;
  const ok=sw.members.filter(m=>live(m.id)).map(m=>m.id);if(!ok.length)return;const pick=ok[flowHash(p.src,p.dst,d.id)%ok.length];return routeFor(pick,`SD-WAN implicit rule: source-ip load-balance → ${nm(pick)}`);}
 const rn=rule.name??`rule ${rule.id}`,hc=rule.healthCheck,ms=rule.members.filter(id=>sw.members.some(m=>m.id===id));
 const cost=(id:number)=>sw.members.find(m=>m.id===id)?.cost??0;
 const meets=(id:number)=>{const h=healthOf(id,hc);if(!h||!h.alive)return false;const slas=hcOf(hc)?.members.find(x=>x.member===id)?.sla??[];const want=rule.slaIds?.length?slas.filter(s=>rule.slaIds!.includes(s.id)):slas;return want.every(s=>s.pass);};
 let pick:number|undefined,why='';
 if(rule.mode==='manual'){pick=ms.find(id=>live(id,hc));why=pick!==undefined?`manual: ${nm(pick)}${pick!==ms[0]?` (${nm(ms[0])} is down)`:''}`:'';}
 else if(rule.mode==='priority'){const key=rule.metric??'latency';const al=ms.filter(id=>live(id,hc));
  const v=(id:number)=>{const h=healthOf(id,hc);return !h?Infinity:key==='latency'?h.latencyMs:key==='jitter'?h.jitterMs:h.lossPct;};
  pick=al.sort((a,b)=>v(a)-v(b)||cost(a)-cost(b)||ms.indexOf(a)-ms.indexOf(b))[0];why=pick!==undefined?`best quality (${key}): ${nm(pick)} — ${fmt(healthOf(pick,hc))}`:'';}
 else if(rule.mode==='sla'){const order=[...ms].sort((a,b)=>cost(a)-cost(b)||ms.indexOf(a)-ms.indexOf(b));pick=order.find(meets);
  if(pick!==undefined)why=`lowest-cost SLA: ${nm(pick)} meets the SLA (${fmt(healthOf(pick,hc))})${pick!==order[0]?`; ${nm(order[0])} misses it (${fmt(healthOf(order[0],hc))})`:''}`;
  else{pick=order.find(id=>live(id,hc));if(pick!==undefined)why=`no member meets the SLA — using the highest-priority live member ${nm(pick)} (${fmt(healthOf(pick,hc))})`;}}
 else{const ok=ms.filter(meets);const pool=ok.length?ok:ms.filter(id=>live(id,hc));if(pool.length){pick=pool[mix(flowHash(`${p.src}:${p.sport??0}`,`${p.dst}:${p.dport??0}`,d.id))%pool.length];why=`load-balance over ${pool.map(nm).join(' + ')} → ${nm(pick)}`;}}
 if(pick===undefined)return; /* every member of the rule is dead: FortiOS skips the rule and the routing table decides */
 return routeFor(pick,`SD-WAN ${rn}: ${why}`,rn);}

/** IOS policy-based routing on the ingress interface: the first matching route-map entry sets the next hop. */
/** `show route-map` policy-match counters (packets / bytes per entry), counted by the packet engine only */
const PBR_HITS=new Map<string,{packets:number;bytes:number}>();
export function pbrCounters(devId:string):{map:string;seq:number;packets:number;bytes:number}[]{return [...PBR_HITS].filter(([k])=>k.startsWith(devId+'|')).map(([k,v])=>{const [,map,seq]=k.split('|');return {map,seq:Number(seq),...v};});}
export function pbrSteer(c:Ctx,d:Device,inIf:L3If|undefined,p:SteerPkt,trackUp:(dev:string,obj:number)=>boolean,count=false):Steer|undefined{
 const name=inIf?.port?(d.net?.ifaces?.[inIf.port] as {policyRouteMap?:string}|undefined)?.policyRouteMap:inIf?.kind==='svi'?(d.net?.svis?.[String(inIf.vlan)] as {policyRouteMap?:string}|undefined)?.policyRouteMap:undefined;
 if(!name)return;const rm=d.net?.routeMaps?.[name];if(!rm)return;
 for(const e of [...rm].sort((a,b)=>a.seq-b.seq)){
  const hit=!e.matchAcl?.length||e.matchAcl.some(a=>{const acl=d.net?.acls?.[a];return !!acl&&evalAcl(acl,{src:p.src,dst:p.dst,proto:p.proto??'icmp',dport:p.dport}).permit;});
  if(!hit)continue;if(count){const k=`${d.id}|${name}|${e.seq}`,v=PBR_HITS.get(k)??{packets:0,bytes:0};v.packets++;v.bytes+=p.bytes??0;PBR_HITS.set(k,v);}
  if(e.action==='deny')return; /* deny entry: normal routing */
  const own=c.ifs.get(d.id)??[];
  for(const nh of e.setNextHop??[]){if(nh.track!==undefined&&!trackUp(d.id,nh.track))continue;const i=own.find(x=>x.up&&x.ip&&x.mask&&sameNet(nh.ip,x.ip,x.mask));if(!i)continue;
   return {route:{code:'S',prefix:p.dst,mask:'255.255.255.255',nextHop:nh.ip,iface:i.name,ad:1,metric:0},why:`policy route-map ${name} seq ${e.seq}: next hop ${nh.ip}${nh.track!==undefined?` (track ${nh.track} up)`:''}`};}
  for(const ifn of e.setIface??[]){const i=memberIf(c,d,{iface:ifn});if(i?.up)return {route:{code:'S',prefix:p.dst,mask:'255.255.255.255',iface:i.name,ad:1,metric:0},why:`policy route-map ${name} seq ${e.seq}: out ${i.name}`};}
  if(e.setDefaultNextHop?.length&&!lookupRoute(c,d,p.dst)){for(const g of e.setDefaultNextHop){const i=own.find(x=>x.up&&x.ip&&x.mask&&sameNet(g,x.ip,x.mask));if(i)return {route:{code:'S',prefix:p.dst,mask:'255.255.255.255',nextHop:g,iface:i.name,ad:1,metric:0},why:`policy route-map ${name} seq ${e.seq}: default next hop ${g}`};}}
  return; /* matched, but no next hop is available: falls back to the routing table (IOS) */}
 return;}

/** The forwarding decision both engines ask first: PBR on the ingress interface, then SD-WAN rules. */
export function steer(c:Ctx,d:Device,inIf:L3If|undefined,p:SteerPkt,trackUp:(dev:string,obj:number)=>boolean,count=false):Steer|undefined{
 if(!inIf)return undefined; /* forwarded traffic only (locally originated packets follow the routing table) */
 return pbrSteer(c,d,inIf,p,trackUp,count)??sdwanSteer(c,d,p);}

/** Traffic-model choice of a virtual server's real server (the packet engine keeps per-connection state; flows use a stable
    hash per flow, weights respected): healthy = reachable from the firewall and, for a tcp/http monitor, the service on. */
export function lbChoose(c:Ctx,d:Device,lb:import('./types.ts').LoadBalancer,key:string):{ip:string;port:number}|undefined{
 const svcOn=(ip:string,port:number)=>{const sv=[...c.ifs.values()].flat().find(i=>i.ip===ip&&i.up)?.dev;const h=(sv?.net?.services as {http?:{enabled?:boolean;https?:boolean}}|undefined)?.http;
  if(!sv)return false;if(port===80||port===443)return h?(!!h.enabled&&(port===80||!!h.https)):sv.kind==='server';return true;};
 const ok=lb.servers.filter(s=>s.status!=='disable').filter(s=>{const r=slaReachLite(c,d,s.ip);return r&&(!lb.monitor||lb.monitor.type==='ping'||svcOn(s.ip,lb.monitor.port??s.port??lb.port));});
 let pool=ok.filter(s=>(s.status??'active')==='active');if(!pool.length)pool=ok.filter(s=>s.status==='standby');if(!pool.length)return;
 const ws=lb.method==='weighted'?pool.flatMap(s=>Array(Math.max(1,s.weight??1)).fill(s)):pool;const s=lb.method==='first-alive'?pool[0]:ws[mix(flowHash(key,lb.vip,d.id))%ws.length];return {ip:s.ip,port:s.port??lb.port};}
function slaReachLite(c:Ctx,d:Device,ip:string):boolean{const own=c.ifs.get(d.id)??[];const i=own.find(x=>x.up&&x.ip&&x.mask&&sameNet(ip,x.ip,x.mask));if(i){const o=ownerNear(c,ip,i);return !!o?.up;}
 const r=lookupRoute(c,d,ip);if(!r)return false;const eg=own.find(x=>x.name===r.iface&&x.up);return !!eg;}
