/* Multicast (v45): IGMPv2 membership, IGMP snooping and PIM sparse mode with a static RP.
   - Hosts join groups (net.host.igmpJoins). On each LAN the PIM routers hear the reports; the DR (highest dr-priority, then highest address) is the
     last-hop router. Switches snoop: a group's frames go only to member ports and multicast-router ports (ports toward PIM /
     querier interfaces); unknown groups go to mrouter ports only. `igmpSnooping:false` floods.
   - PIM-SM: neighbors are PIM interfaces that hear each other's hellos. Each last-hop DR sends a (*,G) join hop by hop toward
     the RP along the unicast RPF path (every RPF interface must run PIM and face a PIM neighbor). A source's first-hop DR
     registers to the RP, the RP joins (S,G) toward the source, and the last-hop routers switch to the shortest-path tree
     (spt-threshold 0) with (S,G) joins toward the source; the data plane follows (S,G) state with an RPF check at each router.
   Deterministic, built from the ctx; the engine calls it for mcastSend / show commands. */
import type {Device} from '../board.ts';
import type {SimEvent,PduKind} from './types.ts';
import {type Ctx,type L3If,Rec,deliver,lookupRoute,ecmpRoutes,isRouterDev,isHostDev} from './topology.ts';
import {portProfile} from '../switching.ts';
import {isIp,ip2n,sameNet} from './ip.ts';

export type Mroute={source:'*'|string;group:string;rp?:string;incoming:string;rpfNbr?:string;outgoing:string[];flags:string};
export type McastState={pimNbrs:Map<string,{iface:string;neighbor:string;neighborName:string;dr:boolean;/** the neighbor's advertised DR priority (hello option 19) */drPriority?:number}[]>;igmp:Map<string,{group:string;iface:string;reporter:string;dr:boolean}[]>;
 snoop:Map<string,{vlan:number;group:string;ports:string[]}[]>;mrouterPorts:Map<string,Set<string>>;mroutes:Map<string,Mroute[]>;issues:{group:string;device:string;text:string;kind:string}[];
 /** l2 filter for deliver */filter:(d:Device,vlan:number,mac:string)=>Set<string>|undefined};
const K:PduKind='UDP';
export const groupMac=(g:string)=>{const n=ip2n(g)&0x7fffff;return `01:00:5e:${((n>>16)&0x7f).toString(16).padStart(2,'0')}:${((n>>8)&0xff).toString(16).padStart(2,'0')}:${(n&0xff).toString(16).padStart(2,'0')}`;};
export const isMcast=(g:string)=>isIp(g)&&(ip2n(g)>>>28)===14;
const joinsOf=(d:Device)=>((d.net?.host as {igmpJoins?:string[]}|undefined)?.igmpJoins??[]).filter(isMcast);
const mrOn=(d:Device)=>isRouterDev(d)&&!!(d.net as {multicastRouting?:boolean}|undefined)?.multicastRouting;
function ifCfg(i:L3If):{pim?:string}|undefined{const n=i.dev.net;if(!n)return;if(i.kind==='svi')return n.svis?.[String(i.vlan)] as never;if(i.kind==='loop')return (n.loopbacks as Record<string,unknown>|undefined)?.[i.name.replace(/^Loopback/,'')] as never;
 if(i.kind==='sub'&&i.port){const k=i.name.split('.').pop()!;return (n.ifaces?.[i.port] as {sub?:Record<string,unknown>}|undefined)?.sub?.[k] as never;}return i.port?n.ifaces?.[i.port] as never:undefined;}
/** PIM DR election (RFC 7761 §4.3.2, AUDIT A067): the larger `ip pim dr-priority` (default 1) wins, then the highest address */
const drPrio=(i:L3If)=>{const v=Number((ifCfg(i) as {pimDrPriority?:number}|undefined)?.pimDrPriority??1);return Number.isFinite(v)?v:1;};
const drRank=(a:L3If,b:L3If)=>drPrio(b)-drPrio(a)||ip2n(b.ip!)-ip2n(a.ip!);
export const pimOn=(i:L3If)=>mrOn(i.dev)&&!!i.ip&&i.up&&/sparse/.test(String(ifCfg(i)?.pim??''));
export function rpFor(d:Device,g:string):string|undefined{const r=(d.net as {pimRp?:{address:string;groups?:string|string[]}}|undefined)?.pimRp;if(!r||!isIp(r.address))return undefined;
 const gs=r.groups===undefined?[]:Array.isArray(r.groups)?r.groups:[r.groups];if(!gs.length)return r.address;
 return gs.some(x=>{const [p,l]=x.split('/');const len=Number(l??32);const m=len===0?0:(0xffffffff<<(32-len))>>>0;return ((ip2n(g)&m)>>>0)===((ip2n(p)&m)>>>0);})?r.address:undefined;}

export function computeMcast(c:Ctx,sources:Map<string,string>):McastState{
 const allIfs=[...c.ifs.values()].flat();const owner=(ip:string)=>allIfs.find(i=>i.ip===ip&&i.up);
 const hearCache=new Map<string,L3If[]>();const hears=(i:L3If)=>{let h=hearCache.get(i.key);if(!h){const rec=new Rec();h=deliver(c,null,rec,i,{src:i.mac,dst:'01:00:5e:00:00:0d',kind:K,summary:'hello',l3:[]});hearCache.set(i.key,h);(hearCache as Map<string,unknown>).set('ev:'+i.key,rec.events);}return h;};
 const evOf=(i:L3If)=>{hears(i);return (hearCache as Map<string,unknown>).get('ev:'+i.key) as SimEvent[];};
 const routers=c.b.devices.filter(mrOn);const pimIfs=routers.flatMap(d=>(c.ifs.get(d.id)??[]).filter(pimOn));
 // PIM neighbors + DR per segment
 const pimNbrs=new Map<string,{iface:string;neighbor:string;neighborName:string;dr:boolean;drPriority?:number}[]>();const drOf=new Map<string,L3If>();
 for(const i of pimIfs){const seg=hears(i).filter(o=>o.dev.id!==i.dev.id&&pimOn(o)&&o.mask===i.mask&&sameNet(o.ip!,i.ip!,i.mask!));const dr=[i,...seg].sort(drRank)[0];drOf.set(i.key,dr);
  const L=pimNbrs.get(i.dev.id)??[];for(const o of seg)L.push({iface:i.name,neighbor:o.ip!,neighborName:o.dev.name,dr:dr.key===o.key,drPriority:drPrio(o)});pimNbrs.set(i.dev.id,L);}
 // IGMP membership: the PIM routers on the host's LAN; the DR acts
 const igmp=new Map<string,{group:string;iface:string;reporter:string;dr:boolean}[]>();const members=new Map<string,{lhr:L3If;hosts:L3If[]}[]>(); /* group → LHR interfaces */
 const hostNic=(d:Device)=>(c.ifs.get(d.id)??[]).find(i=>i.kind==='nic'&&i.ip);
 const issues:McastState['issues']=[];
 for(const h of c.b.devices.filter(d=>isHostDev(d)&&joinsOf(d).length)){const nic=hostNic(h);if(!nic)continue;const lan=hears(nic).filter(pimOn);
  for(const g of joinsOf(h)){if(!lan.length){issues.push({group:g,device:h.id,kind:'no-pim-lan',text:`${h.name} joined ${g} but no router on its LAN runs PIM (ip pim sparse-mode on the gateway interface) — the IGMP report is ignored`});continue;}
   const dr=lan.sort(drRank)[0];for(const r of lan){const L=igmp.get(r.dev.id)??[];const e=L.find(x=>x.group===g&&x.iface===r.name);if(e)e.reporter=nic.ip!;else L.push({group:g,iface:r.name,reporter:nic.ip!,dr:r.key===dr.key});igmp.set(r.dev.id,L);}
   const M=members.get(g)??[];const m=M.find(x=>x.lhr.key===dr.key);if(m)m.hosts.push(nic);else M.push({lhr:dr,hosts:[nic]});members.set(g,M);}}
 // snooping: member ports and mrouter ports per switch/VLAN, learned from where the reports / router hellos enter each switch
 const vlanOfFlood=(ev:SimEvent[])=>{for(const e of ev){const d=c.b.devices.find(x=>x.id===e.nextDevice);if(d?.kind==='switch'&&e.toPort){const q=portProfile(d,e.toPort);return q.mode==='access'?q.vlan:(d.net?.ifaces?.[e.toPort] as {nativeVlan?:number}|undefined)?.nativeVlan??1;}}return undefined;};
 const snoopOn=(d:Device)=>d.kind==='switch'&&(d.net as {igmpSnooping?:boolean}|undefined)?.igmpSnooping!==false;
 const memPorts=new Map<string,Set<string>>(),mrPorts=new Map<string,Set<string>>();const add=(m:Map<string,Set<string>>,k:string,p:string)=>{let s=m.get(k);if(!s)m.set(k,s=new Set());s.add(p);};
 for(const i of allIfs.filter(x=>isRouterDev(x.dev)&&mrOn(x.dev)&&pimOn(x)&&x.kind!=='loop')){const ev=evOf(i);const v=i.kind==='svi'?i.vlan:vlanOfFlood(ev);if(v===undefined)continue;for(const e of ev){const d=c.b.devices.find(x=>x.id===e.nextDevice);if(d&&snoopOn(d)&&e.toPort)add(mrPorts,`${d.id}|${v}`,e.toPort);}}
 for(const h of c.b.devices.filter(d=>isHostDev(d)&&joinsOf(d).length)){const nic=hostNic(h);if(!nic)continue;const ev=evOf(nic);const v=vlanOfFlood(ev);if(v===undefined)continue;
  for(const e of ev){const d=c.b.devices.find(x=>x.id===e.nextDevice);if(!d||!snoopOn(d)||!e.toPort)continue;for(const g of joinsOf(h))add(memPorts,`${d.id}|${v}|${groupMac(g)}`,e.toPort);}}
 const snoop=new Map<string,{vlan:number;group:string;ports:string[]}[]>();
 for(const h of c.b.devices.filter(d=>isHostDev(d)&&joinsOf(d).length))for(const g of joinsOf(h))for(const [k,ps] of memPorts){const [dev,v,mac]=k.split('|');if(mac!==groupMac(g))continue;const L=snoop.get(dev)??[];const e=L.find(x=>x.vlan===Number(v)&&x.group===g);if(e)e.ports=[...new Set([...e.ports,...ps])].sort();else L.push({vlan:Number(v),group:g,ports:[...ps].sort()});snoop.set(dev,L);}
 const filter=(d:Device,vlan:number,mac:string)=>{if(!snoopOn(d))return undefined;const s=new Set<string>([...(mrPorts.get(`${d.id}|${vlan}`)??[]),...(memPorts.get(`${d.id}|${vlan}|${mac}`)??[])]);return s;};
 // PIM trees
 const mroutes=new Map<string,Mroute[]>();
 const entry0=(d:Device,s:'*'|string,g:string,init:Partial<Mroute>)=>{const L=mroutes.get(d.id)??[];let e=L.find(x=>x.source===s&&x.group===g);if(!e){e={source:s,group:g,incoming:'',outgoing:[],flags:s==='*'?'S':'T',...init};L.push(e);mroutes.set(d.id,L);}return e;};
 /** hop-by-hop join from `from` (adding oif `oif`) toward `target`; returns why it failed */
 const join=(from:Device,oif:string,target:string,s:'*'|string,g:string,rp?:string):string|undefined=>{const why=join0(from,oif,target,s,g,rp,false);if(why)return why;join0(from,oif,target,s,g,rp,true);return undefined;};
 /** RPF route toward `target`: with several equal-cost routes, the one whose next hop is the highest-addressed PIM neighbor on a PIM interface
     (IOS default without `ip multicast multipath`, Why "rpf" / citation A331) — not the unicast flow hash. Falls back to the unicast choice so failures still name it. */
 const rpfRoute=(cur:Device,target:string)=>{const es=ecmpRoutes(c,cur,target);if(es.length<2)return lookupRoute(c,cur,target);const own=c.ifs.get(cur.id)??[];
  const ok=es.filter(r=>{const iif=own.find(i=>i.name===r.iface),nh=r.via??r.nextHop,up=nh?owner(nh):undefined;return !!(iif&&pimOn(iif)&&nh&&up&&pimOn(up)&&hears(iif).some(x=>x.key===up.key));});
  return ok.length?ok.sort((x,y)=>ip2n((y.via??y.nextHop)!)-ip2n((x.via??x.nextHop)!))[0]:lookupRoute(c,cur,target);};
 const join0=(from:Device,oif:string,target:string,s:'*'|string,g:string,rp:string|undefined,commit:boolean):string|undefined=>{let cur=from,o=oif;const seen=new Set<string>();
  const entry=(d:Device,s2:'*'|string,g2:string,init:Partial<Mroute>):Mroute=>commit?entry0(d,s2,g2,init):{source:s2,group:g2,incoming:'',outgoing:[],flags:'',...init};
  for(let k=0;k<64;k++){if(seen.has(cur.id))return `RPF loop at ${cur.name}`;seen.add(cur.id);const own=c.ifs.get(cur.id)??[];
   if(own.some(i=>i.ip===target)){const e=entry(cur,s,g,{rp,incoming:'Null'});if(!e.outgoing.includes(o))e.outgoing.push(o);if(s==='*')e.flags='S';return undefined;}
   const direct=own.find(i=>i.up&&i.ip&&i.mask&&i.kind!=='loop'&&sameNet(target,i.ip,i.mask));
   if(direct){if(!pimOn(direct))return `${cur.name} ${direct.name} (toward ${target}) does not run PIM`;const e=entry(cur,s,g,{rp,incoming:direct.name});e.incoming=direct.name;if(o!==direct.name&&!e.outgoing.includes(o))e.outgoing.push(o);if(s!=='*')e.flags='FT';return undefined;}
   const r=rpfRoute(cur,target);if(!r)return `${cur.name} has no route to ${target} (RPF)`;const iif=own.find(i=>i.name===r.iface);if(!iif)return `${cur.name}: RPF interface ${r.iface} missing`;
   if(!pimOn(iif))return `RPF failure on ${cur.name}: ${iif.name} toward ${target} does not run PIM (ip pim sparse-mode)`;const nh=r.via??r.nextHop;if(!nh)return `${cur.name}: no RPF neighbor toward ${target}`;
   const up=owner(nh);if(!up||!pimOn(up)||!hears(iif).some(x=>x.key===up.key))return `RPF failure on ${cur.name}: no PIM neighbor at ${nh} on ${iif.name}`;
   const e=entry(cur,s,g,{rp,incoming:iif.name,rpfNbr:nh});e.incoming=iif.name;e.rpfNbr=nh;if(o!==iif.name&&!e.outgoing.includes(o))e.outgoing.push(o);
   cur=up.dev;o=up.name;}
  return 'join did not converge';};
 const sharedOk=new Map<string,boolean>();
 for(const [g,M] of members)for(const m of M){const rp=rpFor(m.lhr.dev,g);const e0=entry0(m.lhr.dev,'*',g,{rp,incoming:''});e0.flags='SC';if(!e0.outgoing.includes(m.lhr.name))e0.outgoing.push(m.lhr.name);
  if(!rp){issues.push({group:g,device:m.lhr.dev.id,kind:'no-rp',text:`${m.lhr.dev.name} has no RP for ${g} (ip pim rp-address) — the (*,G) join cannot be sent`});e0.incoming='Null';continue;}
  if(!owner(rp)){issues.push({group:g,device:m.lhr.dev.id,kind:'rp-unknown',text:`RP ${rp} for ${g} is not an address of any router`});continue;}
  const why=join(m.lhr.dev,m.lhr.name,rp,'*',g,rp);sharedOk.set(`${g}|${m.lhr.key}`,!why);if(why)issues.push({group:g,device:m.lhr.dev.id,kind:'join',text:`(*,${g}) join from ${m.lhr.dev.name} toward RP ${rp} failed: ${why}`});}
 // sources: register to the RP, SPT joins from each last-hop DR toward the source
 const spt=new Map<string,string|undefined>();
 for(const [g,srcHost] of sources){const h=c.b.devices.find(d=>d.id===srcHost);const nic=h?hostNic(h):undefined;if(!nic)continue;const S=nic.ip!;const lan=hears(nic).filter(pimOn);
  if(!lan.length){issues.push({group:g,device:srcHost,kind:'no-pim-lan',text:`no PIM router on the source LAN of ${h!.name} — the stream never leaves its VLAN`});continue;}
  const fhr=lan.sort(drRank)[0];const rp=rpFor(fhr.dev,g);
  if(!rp){issues.push({group:g,device:fhr.dev.id,kind:'no-rp',text:`first-hop router ${fhr.dev.name} has no RP for ${g}: it cannot register the source`});continue;}
  const reg=lookupRoute(c,fhr.dev,rp)||(c.ifs.get(fhr.dev.id)??[]).some(i=>i.ip===rp);if(!reg){issues.push({group:g,device:fhr.dev.id,kind:'register',text:`${fhr.dev.name} has no route to RP ${rp} — PIM register cannot reach it`});continue;}
  const fe=entry0(fhr.dev,S,g,{rp,incoming:fhr.name});fe.flags='FT';
  /* the RP joins (S,G) toward the source for every interface on its shared tree */
  const rpDev=owner(rp)?.dev;let rpOk=false;if(rpDev){const re=(mroutes.get(rpDev.id)??[]).find(x=>x.source==='*'&&x.group===g);if(re&&re.outgoing.length){rpOk=true;for(const o of re.outgoing){const w=join(rpDev,o,S,S,g,rp);if(w){rpOk=false;issues.push({group:g,device:rpDev.id,kind:'rp-join',text:`RP ${rpDev.name}: (${S},${g}) join toward the source failed: ${w}`});}}}}
  for(const m of members.get(g)??[]){if(!sharedOk.get(`${g}|${m.lhr.key}`)||!rpOk)continue; /* without the shared tree the last-hop router never sees the source, so it never switches to the SPT */
   if(m.lhr.dev.id===fhr.dev.id&&m.lhr.key===fhr.key)continue;
   const why=join(m.lhr.dev,m.lhr.name,S,S,g,rp);spt.set(`${g}|${m.lhr.key}`,why);
   if(why){issues.push({group:g,device:m.lhr.dev.id,kind:'spt',text:`(${S},${g}) SPT join from ${m.lhr.dev.name} failed: ${why} — staying on the shared tree`});
    /* stay on the RP tree: (S,G,rpt) forwarding along this receiver's shared path */
    let cur:Device|undefined=m.lhr.dev,o=m.lhr.name;for(let k=0;k<64&&cur;k++){const se=(mroutes.get(cur.id)??[]).find(x=>x.source==='*'&&x.group===g);if(!se)break;const e=entry0(cur,S,g,{rp,incoming:se.incoming,rpfNbr:se.rpfNbr});if(!e.incoming)e.incoming=se.incoming;if(o!==e.incoming&&!e.outgoing.includes(o))e.outgoing.push(o);e.flags=e.flags.replace('T','')+'R';if(se.incoming==='Null'||!se.rpfNbr)break;const up=owner(se.rpfNbr);if(!up)break;cur=up.dev;o=up.name;}}
   const se=(mroutes.get(m.lhr.dev.id)??[]).find(x=>x.source===S&&x.group===g);if(se&&!se.flags.includes('C'))se.flags+='C';}}
 return {pimNbrs,igmp,snoop,mrouterPorts:mrPorts,mroutes,issues,filter};}

export type McastRun={events:SimEvent[];receivers:string[];missed:{host:string;why:string}[];output:string[];ok:boolean};
/** Send `count` packets of a stream from a host to a group and follow it: L2 (snooping) on each LAN, (S,G) RPF + OIL at each router. */
export function runMcast(c:Ctx,st:McastState,src:Device,g:string,count=1,ttl0=32):McastRun{const rec=new Rec();const nic=(c.ifs.get(src.id)??[]).find(i=>i.kind==='nic'&&i.ip);const out:string[]=[];
 if(!nic)return {events:[],receivers:[],missed:[],output:[`% ${src.name} has no IP address`],ok:false};const S=nic.ip!;const mac=groupMac(g);
 const got=new Set<string>();const seenR=new Set<string>();
 const l3=[`Layer 3: IPv4 ${S} → ${g} (multicast, TTL ${ttl0})`,'Layer 4: UDP 5004 → 5004 (RTP stream)'];
 const frame=(from:L3If)=>({src:from.mac,dst:mac,kind:K,summary:`Multicast ${S} → ${g}`,l3});
 const prev=c.l2mcast;c.l2mcast=st.filter;
 try{
  const lan=(from:L3If,ttl:number)=>{const r=deliver(c,null,rec,from,frame(from));
   for(const i of r){if(i.dev.id===from.dev.id)continue;
    if(isHostDev(i.dev)){if(joinsOf(i.dev).includes(g)){got.add(i.dev.id);rec.emit({device:i.dev.id,kind:K,summary:`${i.dev.name} receives ${g} (member)`,layers:{in:l3,out:[]},headers:[],action:'receive'});}
     else rec.emit({device:i.dev.id,kind:K,summary:`${i.dev.name} discards ${g}: not a member (flooded — IGMP snooping is off on the path)`,layers:{in:l3,out:[]},headers:[],action:'drop',reason:'not a member of the group'});continue;}
    if(!mrOn(i.dev))continue;const k=i.dev.id;const e=(st.mroutes.get(k)??[]).find(x=>x.source===S&&x.group===g);
    if(!e){if(!seenR.has(k+'|no'))rec.emit({device:k,kind:K,summary:`${i.dev.name}: no (${S}, ${g}) state on ${i.name}`,layers:{in:l3,out:[]},headers:[],action:'drop',reason:pimOn(i)?`no multicast forwarding state for (${S}, ${g}) — not on the tree`:`${i.name} does not run PIM`});seenR.add(k+'|no');continue;}
    if(e.incoming!==i.name){rec.emit({device:k,kind:K,summary:`${i.dev.name}: RPF check failed for ${S} — arrived on ${i.name}, RPF interface is ${e.incoming||'(none)'}`,layers:{in:l3,out:[]},headers:[],action:'drop',reason:'RPF failure'});continue;}
    if(seenR.has(k))continue;seenR.add(k);if(ttl<=1){rec.emit({device:k,kind:K,summary:`${i.dev.name}: TTL expired — the sender's multicast TTL (${ttl0}) does not reach this far (iperf -T sets it; the default is 1)`,layers:{in:l3,out:[]},headers:[],action:'drop',reason:'multicast TTL expired'});continue;}
    rec.emit({device:k,kind:K,summary:`${i.dev.name}: (${S}, ${g}) iif ${e.incoming} → OIL ${e.outgoing.join(', ')||'(empty — pruned)'}`,layers:{in:l3,out:l3},headers:[],action:'forward'});
    for(const o of e.outgoing){const oi=(c.ifs.get(k)??[]).find(x=>x.name===o);if(oi&&oi.up)lan(oi,ttl-1);}}};
  for(let n=0;n<Math.max(1,count);n++)lan(nic,ttl0);
 }finally{c.l2mcast=prev;}
 const wanted=c.b.devices.filter(d=>isHostDev(d)&&d.id!==src.id&&joinsOf(d).includes(g));const missed=wanted.filter(d=>!got.has(d.id)).map(d=>({host:d.id,why:st.issues.filter(x=>x.group===g).map(x=>x.text).join('; ')||'stream did not reach its LAN'}));
 out.push(`Stream ${S} → ${g}: ${got.size}/${wanted.length} member(s) received${missed.length?` — missed: ${missed.map(m=>c.b.devices.find(d=>d.id===m.host)!.name).join(', ')}`:''}`);
 return {events:rec.events,receivers:[...got],missed,output:out,ok:wanted.length>0&&missed.length===0};}
