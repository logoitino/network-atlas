/* Failover timing: how long each redundancy mechanism takes to notice a failure and move traffic (hello/hold, dead
   intervals, heartbeat thresholds, BFD), and what happens when the failed box returns (preempt delay, MLAG reload-delay).
   Pure functions over the board; the runtime turns them into a timeline (rt.fail) and the performance report lists them. */
import type {Board,Device} from '../board.ts';
import {at} from '../board.ts';
import {deviceOnline} from '../hardware.ts';
import type {HaCfg} from './types.ts';
import {buildCtx,haRoles,isRouterDev,fhrpProtoOf} from './topology.ts';
import {isIp,netOf,ip2n} from './ip.ts';

export type ConvItem={kind:'hsrp'|'vrrp'|'glbp'|'ha'|'mlag'|'ospf'|'isis'|'bgp'|'rip'|'eigrp';scope:string;active:string;backup?:string;
 /** time from the failure of `active` until traffic flows through `backup` (ms) */failoverMs:number;
 /** when `active` returns: time until it carries traffic again (preempt delay / reload-delay), undefined = it stays backup */recoverMs?:number;detail:string};

type Sb={ip?:string;priority?:number;preempt?:boolean;proto?:string;version?:number;hello?:number;hold?:number;adv?:number;advert?:number;preemptDelay?:number;delay?:number};
function fhrp(b:Board):ConvItem[]{const by=new Map<string,{d:Device;x:Sb;ip:string}[]>();
 for(const d of b.devices){const n=d.net;if(!n||!deviceOnline(d))continue;
  const list=[...Object.entries(n.svis??{}).map(([,x])=>[{...(x.standby??{}),...Object.fromEntries(Object.entries((x as {glbp?:Record<string,Sb>}).glbp??{}).map(([gk,gv])=>[`glbp${gk}`,{...gv,proto:'glbp'}]))},x.ip,x.mask] as const),...Object.entries(n.ifaces??{}).map(([,x])=>[{...(x.standby??{}),...Object.fromEntries(Object.entries(x.glbp??{}).map(([gk,gv])=>[`glbp${gk}`,{...gv,proto:'glbp'}]))},x.ip,x.mask] as const)];
  for(const [sb,ip,mask] of list)for(const [g,x] of Object.entries(sb??{})){if(!isIp((x as Sb).ip)||!isIp(ip)||!isIp(mask))continue;const k=`${g}|${(x as Sb).ip}|${netOf(ip!,mask!)}`;by.set(k,[...(by.get(k)??[]),{d,x:x as Sb,ip:ip!}]);}}
 const out:ConvItem[]=[];for(const [k,l] of by){if(l.length<2)continue;const [g,vip]=k.split('|');const s=[...l].sort((a,z)=>(z.x.priority??100)-(a.x.priority??100)||ip2n(z.ip)-ip2n(a.ip));const act=s[0],bk=s[1];
  const fp=fhrpProtoOf(act.d,act.x),gn=g.replace(/^glbp/,'');
  if(fp==='vrrp'){const adv=act.x.adv??act.x.advert??1,prio=bk.x.priority??100,skew=(256-prio)*adv/256,down=3*adv+skew;
   out.push({kind:'vrrp',scope:`VRRP ${gn} (${vip})`,active:act.d.id,backup:bk.d.id,failoverMs:Math.round(down*1000),recoverMs:act.x.preempt===false?undefined:Math.round((act.x.preemptDelay??0)*1000+adv*1000),
    detail:`master-down interval = 3 × ${adv} s advert + ${skew.toFixed(2)} s skew = ${down.toFixed(2)} s`});}
  else if(fp==='glbp'){const hello=bk.x.hello??act.x.hello??3,hold=bk.x.hold??act.x.hold??10;
   out.push({kind:'glbp',scope:`GLBP ${gn} (${vip})`,active:act.d.id,backup:bk.d.id,failoverMs:hold*1000,recoverMs:act.x.preempt?Math.round((act.x.preemptDelay??act.x.delay??0)*1000+hello*1000):undefined,
    detail:`AVG failover after ${hold} s hold time (hello ${hello} s)${act.x.preempt?'; preempt enabled':''}`});}
  else{const hello=bk.x.hello??act.x.hello??3,hold=bk.x.hold??10; /* the standby times out on the hold time it learned/configured */
   out.push({kind:'hsrp',scope:`HSRP ${gn} (${vip})`,active:act.d.id,backup:bk.d.id,failoverMs:hold*1000,recoverMs:act.x.preempt?Math.round((act.x.preemptDelay??act.x.delay??0)*1000+hello*1000):undefined,
    detail:`standby declares the active dead after the ${hold} s hold time (hello ${hello} s)${act.x.preempt?'; preempt takes the role back on return':'; no preempt: the returning router stays standby'}`});}}
 return out;}
function ha(b:Board):ConvItem[]{const roles=haRoles(b,()=>true);const out:ConvItem[]=[];const seen=new Set<string>();
 for(const [id,r] of roles){if(r.role!=='active'||seen.has(r.group)||!r.peer)continue;seen.add(r.group);const d=at(b,id)!;const h=d.net!.ha as HaCfg&{hbInterval?:number;hbLost?:number};
  const [iv,lost,label]=h.vendor==='fortios'?[h.hbInterval??0.2,h.hbLost??6,'FGCP heartbeat']:h.vendor==='panos'?[1,3,'HA1 heartbeat']:[1,3,'Shadow Mode heartbeat'];
  out.push({kind:'ha',scope:`HA ${r.group}`,active:id,backup:r.peer,failoverMs:Math.round(iv*lost*1000+(r.pickup?0:0)),recoverMs:h.preempt?Math.round(iv*lost*1000):undefined,
   detail:`${label} every ${iv} s, failover after ${lost} missed${r.pickup?'; sessions are synchronised so established flows survive':'; no session sync: established flows must reconnect'}`});}
 return out;}
function mlag(b:Board):ConvItem[]{const c=buildCtx(b);const out:ConvItem[]=[];const seen=new Set<string>();
 for(const [id,m] of c.mlag??[]){if(seen.has(m.domain))continue;seen.add(m.domain);const d=at(b,id)!;const x=(d.net as {eos?:{mlag?:{reloadDelay?:number;heartbeatInterval?:number}}}).eos?.mlag??{};
  const rd=x.reloadDelay??300;
  out.push({kind:'mlag',scope:`MLAG ${m.domain}`,active:m.primary?id:m.peer,backup:m.primary?m.peer:id,failoverMs:500, /* LACP members on the dead peer go down with carrier; the survivor keeps forwarding */
   recoverMs:rd*1000,detail:`the surviving peer keeps forwarding on its own members (carrier loss, < 1 s); a peer that reloads holds its MLAG ports down for reload-delay ${rd} s so its tables and the peer-link converge first`});}
 return out;}
/** OSPF SPF throttle (ms): the first run after a quiet period waits `start`; each further run within the back-off window waits
    hold, 2×hold, 4×hold … capped at `max` (IOS-XE defaults 50 / 200 / 5000). */
export function spfDelay(spf:{start?:number;hold?:number;max?:number}|undefined,recentRuns:number):number{const st=spf?.start??50,h=spf?.hold??200,mx=spf?.max??5000;return recentRuns<=0?st:Math.min(mx,h*Math.pow(2,recentRuns-1));}
function routing(b:Board,runs:(dev:string)=>number=()=>0):ConvItem[]{const c=buildCtx(b);const out:ConvItem[]=[];
 for(const d of b.devices){if(!isRouterDev(d))continue;const o=d.net?.ospf as {hello?:number;dead?:number;bfd?:boolean}|undefined;
  const spf=spfDelay((d.net?.ospf as {spf?:{start?:number;hold?:number;max?:number}}|undefined)?.spf,runs(d.id)); /* timers throttle spf start/hold/max (ms) */
  for(const a of c.adj.get(d.id)??[]){if(a.nbr.dev.id<d.id)continue;const ic=d.net?.ifaces?.[a.me.port??''] as {ospfHello?:number;ospfDead?:number;bfd?:boolean;bfdTimers?:{tx?:number;rx?:number;mult?:number}}|undefined;
   const dead=ic?.ospfDead??o?.dead??(ic?.ospfHello??o?.hello??10)*4,bfd=ic?.bfd||o?.bfd;
   out.push({kind:'ospf',scope:`OSPF ${d.name} ↔ ${a.nbr.dev.name}`,active:d.id,backup:a.nbr.dev.id,failoverMs:bfd?bfdMs(ic?.bfdTimers)+spf:dead*1000+spf,
    detail:bfd?`BFD (${bfdTxt(ic?.bfdTimers)}) tears the adjacency down; SPF runs after ${spf} ms`:`only if the link stays up (failure behind a switch/media converter): the dead interval ${dead} s expires; a direct link-down is detected at once`});}
  for(const n of d.net?.bgp?.neighbors??[]){const t=(n as {timers?:{keepalive?:number;hold?:number}|string;bfd?:boolean;bfdTimers?:{tx?:number;rx?:number;mult?:number}});const tm=typeof t.timers==='string'?{hold:Number(t.timers.split(/\s+/)[1])||180}:t.timers;const hold=tm?.hold??180;const peer=b.devices.find(x=>[...(c.ifs.get(x.id)??[])].some(i=>i.ip===n.ip));if(!peer||peer.id<d.id)continue;
   out.push({kind:'bgp',scope:`BGP ${d.name} ↔ ${peer.name}`,active:d.id,backup:peer.id,failoverMs:t.bfd?bfdMs(t.bfdTimers):hold*1000,detail:t.bfd?`BFD (${bfdTxt(t.bfdTimers)}) drops the session`:`hold time ${hold} s when the failure does not take the interface down (fast-external-fallover covers direct links)`});}}
 // RIP: no neighbour state — a silent failure is noticed only when updates stop: invalid (180 s) → hold-down (180 s) →
 // flush (240 s after the last update); a direct link-down removes the route at once and the alternative arrives with the
 // next periodic update (≤ 30 s, triggered updates help). EIGRP: hold time (15 s on point-to-point links) for a silent
 // failure; with a feasible successor the switch-over is immediate, otherwise DUAL queries the neighbours (~1 s).
 if(c.rip)for(const [id,ns] of c.rip.neighbors){const d=b.devices.find(x=>x.id===id);if(!d)continue;const t=d.net?.rip?.timers??{update:30,invalid:180,holddown:180,flush:240};
  for(const n of ns){const peer=b.devices.find(x=>[...(c.ifs.get(x.id)??[])].some(i=>i.ip===n.addr));if(!peer||peer.id<d.id)continue;
   out.push({kind:'rip',scope:`RIP ${d.name} ↔ ${peer.name}`,active:d.id,backup:peer.id,failoverMs:t.flush*1000,detail:`silent failure: routes age out (invalid ${t.invalid} s, hold-down ${t.holddown} s, flushed at ${t.flush} s); a direct link-down is removed at once and the alternative arrives with the next update (≤ ${t.update} s)`});}}
 for(const [asn,res] of c.eigrp??[])for(const [id,ns] of res.neighbors){const d=b.devices.find(x=>x.id===id);if(!d)continue;
  for(const n of ns){const peer=b.devices.find(x=>[...(c.ifs.get(x.id)??[])].some(i=>i.ip===n.addr));if(!peer||peer.id<d.id)continue;
   const viaPeer=(res.topology.get(id)??[]).filter(t=>t.successors.some(s=>s.nextHop===n.addr)),fs=viaPeer.every(t=>t.feasible.length>0||t.successors.length>1);
   out.push({kind:'eigrp',scope:`EIGRP ${asn} ${d.name} ↔ ${peer.name}`,active:d.id,backup:peer.id,failoverMs:n.holdS*1000+(fs?0:1000),detail:`silent failure: hold time ${n.holdS} s; ${viaPeer.length?fs?'feasible successors are ready, so the switch-over is immediate':'no feasible successor: DUAL goes active and queries its neighbours (~1 s)':'no routes depend on this neighbour'}`});}}
 for(const d of b.devices)for(const n of c.isis?.neighbors.get(d.id)??[]){if(n.neighborId<d.id)continue;const ic=d.net?.ifaces?.[n.port??''];const bfd=Boolean(ic?.bfd||d.net?.isis?.bfd);
  out.push({kind:'isis',scope:`IS-IS ${d.name} ↔ ${n.systemId}`,active:d.id,backup:n.neighborId,failoverMs:bfd?bfdMs(ic?.bfdTimers)+50:n.holdTime*1000+50,detail:bfd?`BFD (${bfdTxt(ic?.bfdTimers)}) tears down the IS-IS adjacency; PRC/SPF runs in ~50 ms`:`IS-IS IIH hold time ${n.holdTime} s expires on silent fault`});}
 return out;}
const bfdMs=(x?:{tx?:number;rx?:number;mult?:number})=>Math.max(x?.tx??50,x?.rx??50)*(x?.mult??3);
const bfdTxt=(x?:{tx?:number;rx?:number;mult?:number})=>`${Math.max(x?.tx??50,x?.rx??50)} ms × ${x?.mult??3}`;
export function convergenceOf(b:Board,opts:{spfRuns?:(dev:string)=>number}={}):ConvItem[]{return [...fhrp(b),...ha(b),...mlag(b),...routing(b,opts.spfRuns)];}

export type FailTimeline={tMs:number;device?:string;event:string}[];
/** What happens when `device` fails at t = 0 (and optionally returns at recoverAtS): timeline, worst outage, lost 1/s pings. */
export function failTimeline(b:Board,device:string,recoverAtS?:number,spfRuns?:(dev:string)=>number):{items:ConvItem[];timeline:FailTimeline;outageMs:number;lostPings:number}{
 const items=convergenceOf(b,{spfRuns}).filter(x=>x.active===device||x.backup===device);const d=at(b,device);const tl:FailTimeline=[{tMs:0,device,event:`${d?.name??device} fails (power/link lost)`}];let outage=0;
 for(const x of items){if(x.active===device){outage=Math.max(outage,x.failoverMs);tl.push({tMs:x.failoverMs,device:x.backup,event:`${x.scope}: ${at(b,x.backup!)?.name} takes over (${x.detail})`});}
  else tl.push({tMs:0,device:x.active,event:`${x.scope}: peer ${d?.name} lost — ${at(b,x.active)?.name} keeps forwarding`});}
 if(recoverAtS!==undefined){const t0=recoverAtS*1000;tl.push({tMs:t0,device,event:`${d?.name} back online`});
  for(const x of items){if(x.active!==device)continue;if(x.kind==='mlag')tl.push({tMs:t0+(x.recoverMs??0),device,event:`${x.scope}: reload-delay over — MLAG ports up again (${Math.round((x.recoverMs??0)/1000)} s)`});
   else if(x.recoverMs!==undefined)tl.push({tMs:t0+x.recoverMs,device,event:`${x.scope}: ${d?.name} preempts and is active again`});else tl.push({tMs:t0,device,event:`${x.scope}: ${d?.name} stays backup (no preempt)`});}}
 tl.sort((a,z)=>a.tMs-z.tMs);return {items,timeline:tl,outageMs:outage,lostPings:Math.ceil(outage/1000)};}
