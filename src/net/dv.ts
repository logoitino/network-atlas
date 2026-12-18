/* Distance-vector routing engines: RIP (v1/v2, RIPng) and EIGRP (classic and named mode, EIGRPv6).
   Address-family neutral: prefixes are opaque canonical keys ("10.1.0.0/255.255.255.0" or "2001:db8:1::/64") and the
   caller supplies the family rules (classful summarisation, containment). The caller (topology.ts) finds the speakers'
   interfaces, which of them hear each other's multicast hellos over layer 2, and the routes to originate.

   RIP  — hop count (16 = infinity), updates every 30 s, invalid 180 s, hold-down 180 s, flush 240 s; split horizon;
          v1 is classful (no masks on the wire: subnets cross only interfaces of the same major net with the same mask),
          v2 carries masks; auto-summary at major-net boundaries (v1 always, v2 unless `no auto-summary`); manual
          `ip summary-address rip`; AD 120. Version compatibility (`ip rip send|receive version`).
   EIGRP — DUAL in steady state: composite metric from minimum bandwidth and total delay (classic: K1=K3=1,
          256 × (10⁷/BWkbps + delay/10µs); named mode: 64-bit wide metric, RIB metric = wide ÷ 128), successor = lowest
          metric, feasible distance (FD), feasible successors (reported distance < FD), `variance` for unequal-cost
          load sharing (feasible successors only), equal-cost up to maximum-paths, split horizon, manual summaries with
          a Null0 discard route (AD 5), auto-summary at classful boundaries, stub routers, external routes (D EX, AD
          170), K-value / AS mismatch → no neighbour; hello 5 s / hold 15 s (60/180 s only on multipoint NBMA ≤ T1, not modelled). */

export type DvIface={key:string;dev:string;devName:string;name:string;/** canonical prefix of the connected network */net?:string;/** address on the wire (next hop as seen by neighbours) */addr:string;
 up:boolean;passive:boolean;/** RIP: version sent / accepted */send?:(1|2)[];receive?:(1|2)[];splitHorizon:boolean;bwKbps:number;delayTens:number;
 /** manual summaries advertised out of this interface */summaries:string[];/** classful major net of the interface address (IPv4) */major?:string;/** connected mask key used for RIPv1 */mask?:string};
export type DvOrigin={prefix:string;/** RIP hops (0 = connected) or EIGRP seed (bw, delay) */metric:number;bw?:number;delay?:number;external?:boolean;from?:string;/** interface name for a connected network */iface?:string};
export type DvSpeaker={dev:string;name:string;ifaces:DvIface[];origins:DvOrigin[];autoSummary:boolean;/** RIP version (1/2) */version?:1|2;
 /** EIGRP */asn?:number;k?:number[];variance?:number;maxPaths?:number;wide?:boolean;stub?:('connected'|'summary'|'static'|'receive-only')[];routerId?:string};
export type DvRoute={prefix:string;metric:number;nextHop?:string;iface:string;via:string;external?:boolean;/** EIGRP: FD and RD of this path */fd?:number;rd?:number;summary?:boolean;nullRoute?:boolean};
export type DvAdj={from:DvIface;to:DvIface};
export type Family={major:(prefix:string)=>string|undefined;covers:(sum:string,prefix:string)=>boolean;maskOf:(prefix:string)=>string|undefined};

const INF_RIP=16;
// ------------------------------------------------------------------ RIP
export type RipResult={routes:Map<string,DvRoute[]>;db:Map<string,{prefix:string;metric:number;nextHop?:string;iface?:string;source:'connected'|'learned'|'redistributed'|'summary'}[]>;neighbors:Map<string,{addr:string;iface:string;version:1|2}[]>;
 /** what each RIP interface sends after convergence (the same advert the neighbours learn from: split horizon, classful
     summarisation, manual summaries), metric as IOS puts it on the wire (its own metric + 1) — the hellos capture shows it */
 adverts?:Map<string,{version:1|2;routes:{prefix:string;metric:number}[]}>};
export function runRip(sp:DvSpeaker[],adj:DvAdj[],fam:Family):RipResult{
 const byDev=new Map(sp.map(s=>[s.dev,s] as const));
 type E={metric:number;hops:{nextHop?:string;iface:string;via:string}[];source:'connected'|'learned'|'redistributed'|'summary';ifName?:string};
 const tab=new Map<string,Map<string,E>>();
 for(const s of sp){const t=new Map<string,E>();for(const o of s.origins){const e:E={metric:o.metric,hops:[{iface:o.iface??'',via:s.dev}],source:o.iface!==undefined&&o.metric===0?'connected':'redistributed',ifName:o.iface};const cur=t.get(o.prefix);if(!cur||cur.metric>e.metric)t.set(o.prefix,e);}tab.set(s.dev,t);}
 const neighbors=new Map<string,{addr:string;iface:string;version:1|2}[]>();
 const sendV=(i:DvIface,s:DvSpeaker):(1|2)[]=>i.send??(s.version?[s.version]:[1]);
 const recvV=(i:DvIface,s:DvSpeaker):(1|2)[]=>i.receive??(s.version?[s.version]:[1,2]);
 const links=adj.filter(a=>{const A=byDev.get(a.from.dev),B=byDev.get(a.to.dev);if(!A||!B||!a.from.up||!a.to.up||a.from.passive)return false;return sendV(a.from,A).some(v=>recvV(a.to,B).includes(v));});
 for(const a of links){const A=byDev.get(a.from.dev)!,B=byDev.get(a.to.dev)!;const v=Math.max(...sendV(a.from,A).filter(x=>recvV(a.to,B).includes(x))) as 1|2;const l=neighbors.get(B.dev)??[];if(!l.some(x=>x.addr===a.from.addr))l.push({addr:a.from.addr,iface:a.to.name,version:v});neighbors.set(B.dev,l);}
 /** what A advertises out of interface i (prefix → metric) */
 const advert=(A:DvSpeaker,i:DvIface,v:1|2)=>{const out=new Map<string,number>();
  for(const [p,e] of tab.get(A.dev)!){if(e.metric>=INF_RIP)continue;if(i.splitHorizon&&e.source==='learned'&&e.hops.every(h=>h.iface===i.name))continue;
   let q=p;const mj=fam.major(p);const classful=v===1||A.autoSummary;
   if(classful&&mj&&i.major&&mj!==i.major)q=mj; /* major-net boundary: summarise to the classful network */
   else if(v===1&&i.mask&&fam.maskOf(p)!==i.mask&&q===p)continue; /* RIPv1 carries no mask: a subnet with another mask is lost (no VLSM) */
   const sum=i.summaries.find(s=>fam.covers(s,q)&&s!==q);if(sum)q=sum;
   const m=e.metric;const cur=out.get(q);if(cur===undefined||m<cur)out.set(q,m);}
  return out;};
 for(let round=0;round<40;round++){let changed=false;
  const updates=links.map(a=>{const A=byDev.get(a.from.dev)!,B=byDev.get(a.to.dev)!;const v=Math.max(...sendV(a.from,A).filter(x=>recvV(a.to,B).includes(x))) as 1|2;return {a,B,adv:advert(A,a.from,v)};});
  for(const {a,B,adv} of updates){const t=tab.get(B.dev)!;
   for(const [p,m0] of adv){const m=m0+1;if(m>=INF_RIP)continue;const cur=t.get(p);const hop={nextHop:a.from.addr,iface:a.to.name,via:a.from.dev};
    if(!cur||m<cur.metric){if(cur&&cur.source!=='learned'&&cur.metric<=m)continue;t.set(p,{metric:m,hops:[hop],source:'learned'});changed=true;}
    else if(cur.source==='learned'&&m===cur.metric&&!cur.hops.some(h=>h.nextHop===hop.nextHop)&&cur.hops.length<4){cur.hops.push(hop);changed=true;}}}
  if(!changed)break;}
 const routes=new Map<string,DvRoute[]>(),db=new Map<string,RipResult['db'] extends Map<string,infer V>?V:never>();
 for(const s of sp){const t=tab.get(s.dev)!,r:DvRoute[]=[],d:{prefix:string;metric:number;nextHop?:string;iface?:string;source:'connected'|'learned'|'redistributed'|'summary'}[]=[];
  for(const [p,e] of t){for(const h of e.hops)d.push({prefix:p,metric:e.metric,nextHop:h.nextHop,iface:h.iface||e.ifName,source:e.source});if(e.source!=='learned')continue;for(const h of e.hops)r.push({prefix:p,metric:e.metric,nextHop:h.nextHop,iface:h.iface,via:h.via});}
  routes.set(s.dev,r);db.set(s.dev,d.sort((x,y)=>x.prefix<y.prefix?-1:1));}
 const adverts=new Map<string,{version:1|2;routes:{prefix:string;metric:number}[]}>();
 for(const s of sp)for(const i of s.ifaces){if(!i.up||i.passive)continue;const v=Math.max(...sendV(i,s)) as 1|2;adverts.set(i.key,{version:v,routes:[...advert(s,i,v)].map(([prefix,m])=>({prefix,metric:Math.min(INF_RIP,m+1)})).sort((x,y)=>x.prefix<y.prefix?-1:1)});}
 return {routes,db,neighbors,adverts};}

// ------------------------------------------------------------------ EIGRP
export type EigrpResult={routes:Map<string,DvRoute[]>;neighbors:Map<string,{addr:string;iface:string;holdS:number;asn:number;srttMs:number;q:number}[]>;
 topology:Map<string,{prefix:string;fd:number;successors:{nextHop?:string;iface:string;metric:number;rd:number}[];feasible:{nextHop?:string;iface:string;metric:number;rd:number}[];state:'P'|'A';external?:boolean;summary?:boolean}[]>;
 problems:{dev:string;iface:string;peer:string;reason:string}[]};
/** classic composite (K1=K3=1): 256 × (10⁷/BW + delay[tens of µs]); wide (named): 65536 × (10⁷/BW + delay_ps/10⁶) */
export function eigrpMetric(minBwKbps:number,sumDelayTens:number,wide=false):number{
 if(wide){const tp=65536*1e7/Math.max(1,minBwKbps),lat=65536*sumDelayTens*10;return Math.round(tp+lat);} /* latency = 65536 × delay[ps] ÷ 10⁶; 10 µs = 10⁷ ps */
 return Math.floor(256*(Math.floor(1e7/Math.max(1,minBwKbps))+sumDelayTens));}
export function runEigrp(sp:DvSpeaker[],adj:DvAdj[],fam:Family):EigrpResult{
 const byDev=new Map(sp.map(s=>[s.dev,s] as const));const problems:EigrpResult['problems']=[];
 const kEq=(a?:number[],b?:number[])=>JSON.stringify(a??[1,0,1,0,0])===JSON.stringify(b??[1,0,1,0,0]);
 const links=adj.filter(a=>{const A=byDev.get(a.from.dev),B=byDev.get(a.to.dev);if(!A||!B||!a.from.up||!a.to.up)return false;
  if(a.from.passive||a.to.passive)return false; /* passive: no hellos, no neighbour */
  if(A.asn!==B.asn){problems.push({dev:B.dev,iface:a.to.name,peer:a.from.addr,reason:`AS mismatch (${A.asn} vs ${B.asn})`});return false;}
  if(!kEq(A.k,B.k)){problems.push({dev:B.dev,iface:a.to.name,peer:a.from.addr,reason:'%DUAL-5-NBRCHANGE: K-value mismatch'});return false;}
  if(a.from.net&&a.to.net&&a.from.net!==a.to.net){problems.push({dev:B.dev,iface:a.to.name,peer:a.from.addr,reason:`neighbor ${a.from.addr} not on common subnet for ${a.to.name}`});return false;}
  return true;});
 const neighbors=new Map<string,EigrpResult['neighbors'] extends Map<string,infer V>?V:never>();
 for(const a of links){const B=byDev.get(a.to.dev)!;const l=neighbors.get(B.dev)??[];/* IOS: hello 5 s / hold 15 s on every point-to-point link, T1 serial included; 60/180 s applies only to multipoint NBMA
     interfaces at T1 or slower (Frame Relay), which Atlas does not model */l.push({addr:a.from.addr,iface:a.to.name,holdS:15,asn:B.asn!,srttMs:a.to.bwKbps>=1e6?1:a.to.bwKbps>=1e5?2:20,q:0});neighbors.set(B.dev,l);}
 // per router, per prefix: best vector (minBw, sumDelay) and metric
 type V={bw:number;delay:number;metric:number;external?:boolean;summary?:boolean};
 type P={nextHop?:string;iface:string;via:string;v:V;rd:number};
 const best=new Map<string,Map<string,{v:V;paths:P[];local?:boolean;iface?:string}>>();
 const wide=(s:DvSpeaker)=>!!s.wide;
 for(const s of sp){const t=new Map<string,{v:V;paths:P[];local?:boolean;iface?:string}>();
  for(const o of s.origins){const bw=o.bw??1e6,delay=o.delay??1;const v:V={bw,delay,metric:eigrpMetric(bw,delay,wide(s)),external:o.external};const cur=t.get(o.prefix);if(!cur||cur.v.metric>v.metric)t.set(o.prefix,{v,paths:[],local:true,iface:o.iface});}
  best.set(s.dev,t);}
 // summaries configured on interfaces (and auto-summary) originate a Null0 summary on the summarising router
 const summaryOf=(s:DvSpeaker,i:DvIface,p:string):string|undefined=>{const m=i.summaries.find(x=>fam.covers(x,p)&&x!==p);if(m)return m;if(s.autoSummary){const mj=fam.major(p);if(mj&&i.major&&mj!==i.major&&mj!==p)return mj;}return undefined;};
 const advert=(A:DvSpeaker,i:DvIface)=>{const out=new Map<string,V>();
  if(A.stub?.includes('receive-only'))return out;
  for(const [p,e] of best.get(A.dev)!){if(A.stub&&!e.local&&!e.v.summary)continue; /* stub: only its own networks */
   if(A.stub&&e.local&&e.v.external&&!A.stub.includes('static'))continue;
   if(i.splitHorizon&&!e.local&&e.paths.length&&e.paths.every(x=>x.iface===i.name))continue;
   const sum=summaryOf(A,i,p);const q=sum??p;const v=sum?{...e.v,summary:true}:e.v;const cur=out.get(q);
   if(!cur||v.metric<cur.metric)out.set(q,v);}
  return out;};
 for(let round=0;round<40;round++){let changed=false;
  const ups=links.map(a=>({a,adv:advert(byDev.get(a.from.dev)!,a.from)}));
  const next=new Map<string,Map<string,P[]>>();
  for(const {a,adv} of ups){const B=byDev.get(a.to.dev)!;const m=next.get(B.dev)??new Map<string,P[]>();next.set(B.dev,m);
   for(const [p,v] of adv){const bw=Math.min(v.bw,a.to.bwKbps),delay=v.delay+a.to.delayTens;const nv:V={bw,delay,metric:eigrpMetric(bw,delay,wide(B)),external:v.external,summary:v.summary};
    const l=m.get(p)??[];l.push({nextHop:a.from.addr,iface:a.to.name,via:a.from.dev,v:nv,rd:v.metric});m.set(p,l);}}
  for(const s of sp){const t=best.get(s.dev)!,m=next.get(s.dev)??new Map<string,P[]>();
   for(const [p,cand] of m){const e=t.get(p);if(e?.local)continue;const sorted=[...cand].sort((x,y)=>x.v.metric-y.v.metric||(x.nextHop??'').localeCompare(y.nextHop??''));const b=sorted[0];
    const key=(x:P[])=>x.map(c=>`${c.nextHop}|${c.v.metric}|${c.rd}`).join(';');if(!e||key(e.paths)!==key(sorted)){t.set(p,{v:b.v,paths:sorted});changed=true;}}
   for(const [p,e] of [...t])if(!e.local&&!m.has(p)){t.delete(p);changed=true;}}
  if(!changed)break;}
 const routes=new Map<string,DvRoute[]>(),topology=new Map<string,EigrpResult['topology'] extends Map<string,infer V>?V:never>();
 for(const s of sp){const t=best.get(s.dev)!,r:DvRoute[]=[],top:EigrpResult['topology'] extends Map<string,infer V>?V:never=[];
  // Null0 discard routes for summaries this router advertises
  const sums=new Set<string>();for(const i of s.ifaces)for(const [p] of t){const sm=summaryOf(s,i,p);if(sm)sums.add(sm);}
  for(const sm of sums){if(t.get(sm)?.local)continue;const comps=[...t].filter(([p])=>fam.covers(sm,p)&&p!==sm);if(!comps.length)continue;const mv=Math.min(...comps.map(([,e])=>e.v.metric));
   r.push({prefix:sm,metric:mv,iface:'Null0',via:s.dev,summary:true,nullRoute:true});top.push({prefix:sm,fd:mv,successors:[{iface:'Null0',metric:mv,rd:0}],feasible:[],state:'P',summary:true});}
  for(const [p,e] of t){if(e.local){top.push({prefix:p,fd:e.v.metric,successors:[{iface:e.iface??'Rstatic',metric:e.v.metric,rd:0}],feasible:[],state:'P',external:e.v.external});continue;}
   const fd=e.v.metric,max=s.maxPaths??4,variance=s.variance??1;
   const feas=e.paths.filter(x=>x.rd<fd||x.v.metric===fd);
   const succ=feas.filter(x=>x.v.metric===fd).slice(0,max),extra=variance>1?feas.filter(x=>x.v.metric>fd&&x.v.metric<=variance*fd&&x.rd<fd):[];
   const used=[...succ,...extra].slice(0,max);
   for(const x of used)r.push({prefix:p,metric:x.v.metric,nextHop:x.nextHop,iface:x.iface,via:x.via,external:e.v.external,fd,rd:x.rd,summary:e.v.summary});
   top.push({prefix:p,fd,successors:succ.map(x=>({nextHop:x.nextHop,iface:x.iface,metric:x.v.metric,rd:x.rd})),feasible:e.paths.filter(x=>x.rd<fd&&x.v.metric>fd).map(x=>({nextHop:x.nextHop,iface:x.iface,metric:x.v.metric,rd:x.rd})),state:'P',external:e.v.external,summary:e.v.summary});}
  routes.set(s.dev,r);topology.set(s.dev,top.sort((x,y)=>x.prefix<y.prefix?-1:1));}
 return {routes,neighbors,topology,problems};}

/** EIGRP interface defaults from the port speed (bandwidth kb/s, delay tens of µs) */
export function eigrpIfDefaults(speedMbps:number,name:string):{bw:number;delay:number}{
 if(/^Lo/i.test(name))return {bw:8000000,delay:500};
 if(/^(Se|Serial)/i.test(name))return {bw:1544,delay:2000};
 if(/^Tu/i.test(name))return {bw:100,delay:50000};
 if(speedMbps>=10000)return {bw:speedMbps*1000,delay:1};
 if(speedMbps>=1000)return {bw:1000000,delay:1};
 if(speedMbps>=100)return {bw:100000,delay:10};
 return {bw:10000,delay:100};}
