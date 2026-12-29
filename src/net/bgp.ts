/* BGP path selection and policy (v45): adj-RIB-in per session, inbound/outbound route-maps (prefix-lists, community and
   AS-path lists; set local-pref / MED / weight / AS-path prepend / communities / next hop), iBGP split horizon with
   route reflection (clients / non-clients, ORIGINATOR_ID and CLUSTER_LIST loop prevention), next-hop handling (eBGP
   next hop = peer address, unchanged across iBGP unless next-hop-self), well-known communities (no-export, no-advertise,
   local-AS) and the full best-path order with the reason each path won or lost. Pure and deterministic: the topology
   build calls computeBgp with the sessions it established and the pre-BGP routing tables, and installs what it returns. */
import {bgpUpSince} from './features.ts';
import type {Device} from '../board.ts';
import type {RouteEntry,RouteMapEntry} from './types.ts';
import {ip2n,maskLen,sameNet,isIp} from './ip.ts';
import {flavorOf} from '../cli/common.ts';

export type Origin='i'|'e'|'?';
export type BgpPath={/** seconds since the path was received (the session's uptime): older wins step 10 between eBGP paths */age?:number;prefix:string;mask:string;nextHop:string;/** session the path arrived on (undefined = locally originated) */from?:string;fromAs?:number;
 asPath:number[];origin:Origin;localPref:number;med:number;weight:number;communities:string[];ibgp:boolean;local:boolean;
 fromRrClient?:boolean;originator?:string;clusterList?:string[];routerId:string;igpMetric:number;valid:boolean;invalid?:string;/** validity decided by the caller (VPNv4 imports resolve through the LSP) */fixedValid?:boolean;/** imported from VPNv4 */vpn?:boolean;vpnLabel?:number;vpnPe?:string;best?:boolean;multipath?:boolean;reason?:string;iface?:string};
export type BgpPrefix={prefix:string;len:number;mask:string;paths:BgpPath[]};
export type BgpSession={peer:Device;ip:string;ebgp:boolean;iface:string;/** the local address the peer has configured for us (next-hop-self / eBGP next hop) */local:string};
type Nbr={ip:string;remoteAs:number;routeReflectorClient?:boolean;routeMapIn?:string;routeMapOut?:string;weight?:number;nextHopSelf?:boolean;sendCommunity?:string};
type BgpX={asn:number;routerId?:string;neighbors?:Nbr[];networks?:{prefix:string;mask:string;routeMap?:string}[];redistribute?:string[];defaultLocalPref?:number;clusterId?:string;alwaysCompareMed?:boolean;compareRouterId?:boolean};
type RM=RouteMapEntry&{match?:{prefixList?:string;community?:string;asPath?:string};set?:{localPref?:number;med?:number;weight?:number;asPathPrepend?:number[];community?:string[];communityAdditive?:boolean;nextHop?:string}};
const bgpOf=(d:Device)=>d.net!.bgp as unknown as BgpX;
const nbrOf=(d:Device,ip:string)=>(bgpOf(d).neighbors??[]).find(n=>n.ip===ip);
const WK=new Set(['no-export','no-advertise','local-as','internet']);
/** IOS / NX-OS strip communities unless `send-community`; EOS, Junos, FRR/NVUE send them by default */
const sendsCommunity=(d:Device,n?:Nbr)=>{if(n?.sendCommunity)return true;const f=String(flavorOf(d));return !(f==='ios'||f==='nxos'||f==='iosxr');};

// ------------------------------------------------------------------ policy
function prefixListOk(d:Device,name:string,prefix:string,mask:string):boolean|undefined{const L=(d.net as {prefixLists?:Record<string,{seq:number;action:'permit'|'deny';prefix:string;ge?:number;le?:number}[]>}|undefined)?.prefixLists?.[name];if(!L)return undefined;
 const len=maskLen(mask);for(const e of [...L].sort((a,b)=>a.seq-b.seq)){const [p,l0]=e.prefix.split('/');const pl=Number(l0??32);const pm=pl===0?0:(0xffffffff<<(32-pl))>>>0;
  if(((ip2n(prefix)&pm)>>>0)!==((ip2n(p)&pm)>>>0)||len<pl)continue;const ge=e.ge??(e.le!==undefined?pl:pl),le=e.le??(e.ge!==undefined?32:pl);if(len<ge||len>le)continue;return e.action==='permit';}return false;}
function communityOk(d:Device,ref:string,comms:string[]):boolean{const lists=(d.net as {communityLists?:Record<string,{action:'permit'|'deny';communities:string[]}[]>}|undefined)?.communityLists;const L=lists?.[ref];
 const norm=(s:string)=>s.toLowerCase();if(!L)return ref.split(/[\s,]+/).every(c=>comms.map(norm).includes(norm(c)));
 for(const e of L)if(e.communities.every(c=>comms.map(norm).includes(norm(c))))return e.action==='permit';return false;}
function asPathOk(d:Device,ref:string,path:number[]):boolean{const lists=(d.net as {asPathLists?:Record<string,{action:'permit'|'deny';regex:string}[]>}|undefined)?.asPathLists;const L=lists?.[ref]??[{action:'permit' as const,regex:ref}];
 const s=` ${path.join(' ')} `;const toRe=(r:string)=>new RegExp(r.replace(/_/g,'(?:^|$|[ ,{}()])').replace(/^\^/,'^ ?').replace(/\$$/,' ?$'));for(const e of L){let ok=false;try{ok=toRe(e.regex).test(s.trim()===''?'':s.trim())||toRe(e.regex).test(s);}catch{ok=false;}if(ok)return e.action==='permit';}return false;}
function aclOk(d:Device,name:string,prefix:string):boolean{const a=d.net?.acls?.[name];if(!a)return false;for(const r of a.rules){const w=r.srcWild??'0.0.0.0';const m=w.split('.').map(x=>255-Number(x)).join('.');if(r.src==='any'||((ip2n(prefix)&ip2n(m))>>>0)===((ip2n(r.src)&ip2n(m))>>>0))return r.action==='permit';}return false;}
/** Apply a route-map to a path: undefined = denied (first matching entry permit → sets, deny → drop; no match → implicit deny). */
export function applyRouteMap(d:Device,name:string|undefined,p:BgpPath,dir:'in'|'out',myAs:number):BgpPath|undefined{if(!name)return p;const rm=d.net?.routeMaps?.[name] as RM[]|undefined;if(!rm)return p; /* an undefined route-map permits (IOS: a missing map denies — modelled as permit with a doctor warning) */
 for(const e of [...rm].sort((a,b)=>a.seq-b.seq)){const m=e.match??{};let ok=true;
  if(m.prefixList!==undefined)ok&&=prefixListOk(d,m.prefixList,p.prefix,p.mask)??false;if(m.community!==undefined)ok&&=communityOk(d,m.community,p.communities);if(m.asPath!==undefined)ok&&=asPathOk(d,m.asPath,p.asPath);
  if(e.matchAcl?.length)ok&&=e.matchAcl.some(a=>aclOk(d,a,p.prefix));if(!ok)continue;if(e.action==='deny')return undefined;
  const s=e.set??{};const q={...p,asPath:[...p.asPath],communities:[...p.communities]};if(s.localPref!==undefined)q.localPref=s.localPref;if(s.med!==undefined)q.med=s.med;if(s.weight!==undefined&&dir==='in')q.weight=s.weight;
  if(s.asPathPrepend?.length)q.asPath=dir==='in'?[...s.asPathPrepend,...q.asPath]:[...s.asPathPrepend,...q.asPath];void myAs;
  if(s.community)q.communities=s.communityAdditive?[...new Set([...q.communities,...s.community])]:[...s.community];if(s.nextHop&&isIp(s.nextHop))q.nextHop=s.nextHop;return q;}
 return undefined;}

// ------------------------------------------------------------------ best path
const ORIGIN_RANK:Record<Origin,number>={i:0,e:1,'?':2};
/** compare two valid paths; <0 → a better. Returns the decisive step for the explanation. */
/* Cisco's numbering (https://www.cisco.com/c/en/us/support/docs/ip/border-gateway-protocol-bgp/13753-25.html): 1 weight · 2 local-pref ·
   3 locally originated · 4 AS-path · 5 origin · 6 MED · 7 eBGP over iBGP · 8 IGP metric · 9 multipath · 10 oldest eBGP path ·
   11 router-id · 12 cluster-list length · 13 neighbor address (AUDIT A010, A014) */
export function comparePaths(a:BgpPath,b:BgpPath,alwaysMed=false,compareRid=false):{cmp:number;step:string}{
 if(a.weight!==b.weight)return {cmp:b.weight-a.weight,step:`weight ${Math.max(a.weight,b.weight)} > ${Math.min(a.weight,b.weight)} (step 1)`};
 if(a.localPref!==b.localPref)return {cmp:b.localPref-a.localPref,step:`local-pref ${Math.max(a.localPref,b.localPref)} > ${Math.min(a.localPref,b.localPref)} (step 2)`};
 if(a.local!==b.local)return {cmp:a.local?-1:1,step:'locally originated (step 3)'};
 if(a.asPath.length!==b.asPath.length)return {cmp:a.asPath.length-b.asPath.length,step:`shorter AS-path ${Math.min(a.asPath.length,b.asPath.length)} < ${Math.max(a.asPath.length,b.asPath.length)} (step 4)`};
 if(a.origin!==b.origin)return {cmp:ORIGIN_RANK[a.origin]-ORIGIN_RANK[b.origin],step:`origin ${ORIGIN_RANK[a.origin]<ORIGIN_RANK[b.origin]?a.origin:b.origin} beats ${ORIGIN_RANK[a.origin]<ORIGIN_RANK[b.origin]?b.origin:a.origin} (IGP < EGP < incomplete, step 5)`};
 const sameAs=(a.asPath[0]??-1)===(b.asPath[0]??-1);if((alwaysMed||sameAs)&&a.med!==b.med)return {cmp:a.med-b.med,step:`lower MED ${Math.min(a.med,b.med)} < ${Math.max(a.med,b.med)} (step 6)`};
 if(a.ibgp!==b.ibgp)return {cmp:a.ibgp?1:-1,step:'eBGP preferred over iBGP (step 7)'};
 if(a.igpMetric!==b.igpMetric)return {cmp:a.igpMetric-b.igpMetric,step:`lower IGP metric to the next hop ${Math.min(a.igpMetric,b.igpMetric)} < ${Math.max(a.igpMetric,b.igpMetric)} (step 8)`};
 const ra=a.originator??a.routerId,rb=b.originator??b.routerId;
 /* step 10: between two external paths keep the one received first (the oldest), unless `bgp bestpath compare-routerid` (or the
    router-ids are equal) — route flaps then never move traffic between equally good exits */
 if(!a.ibgp&&!b.ibgp&&!a.local&&!b.local&&!compareRid&&ra!==rb&&(a.age??0)!==(b.age??0))return {cmp:(b.age??0)-(a.age??0),step:`oldest eBGP path (received first) (step 10)`};
 if(ra!==rb)return {cmp:ip2n(ra)-ip2n(rb),step:`lower router-id ${ip2n(ra)<ip2n(rb)?ra:rb} (step 11)`};
 if((a.clusterList?.length??0)!==(b.clusterList?.length??0))return {cmp:(a.clusterList?.length??0)-(b.clusterList?.length??0),step:'shorter cluster list (step 12)'};
 return {cmp:ip2n(a.from??'0.0.0.0')-ip2n(b.from??'0.0.0.0'),step:`lower neighbor address ${ip2n(a.from??'0.0.0.0')<ip2n(b.from??'0.0.0.0')?a.from:b.from} (step 13)`};}
/** Rank the paths of one prefix, mark best (+ multipath up to maxPaths) and give every path its reason. */
export function selectBest(paths:BgpPath[],maxPaths:number,alwaysMed=false,compareRid=false):BgpPath[]{const valid=paths.filter(p=>p.valid);
 const ord=[...valid].sort((a,b)=>comparePaths(a,b,alwaysMed,compareRid).cmp);const best=ord[0];
 for(const p of paths){p.best=false;p.multipath=false;if(!p.valid){p.reason=`invalid: ${p.invalid}`;continue;}if(p===best){p.reason=ord.length>1?`best: ${comparePaths(best,ord[1],alwaysMed,compareRid).step}`:'best: only valid path';continue;}p.reason=`lost: ${comparePaths(best,p,alwaysMed,compareRid).step}`;}
 if(best){best.best=true;let n=1;for(const p of ord.slice(1)){if(n>=maxPaths)break;const s=comparePaths(best,p,alwaysMed,compareRid).step;if(/step (1|2|3|4|5|6|7|8)\)/.test(s))continue; /* only paths equal through IGP metric share the load */if(p.ibgp!==best.ibgp)continue;p.multipath=true;p.reason=`multipath (equal through step 8)`;n++;}}
 return paths;}

// ------------------------------------------------------------------ propagation
export type BgpInput={routers:Device[];sessions:Map<string,BgpSession[]>;pre:Map<string,RouteEntry[]>;routerId:(d:Device)=>string;maxPaths:(d:Device)=>number;
 /** connected networks of a device (next hop directly reachable) */connected:(d:Device,ip:string)=>boolean;
 /** extra paths per router (VPNv4 imports into a VRF) */inject?:Map<string,BgpPath[]>};
export type BgpOutput={table:Map<string,BgpPrefix[]>;install:Map<string,RouteEntry[]>;counts:Map<string,Map<string,{rcd:number;sent:number}>>};
const key=(p:{prefix:string;mask:string})=>p.prefix+'/'+p.mask;

export function computeBgp(inp:BgpInput):BgpOutput{const {routers,sessions,pre}=inp;
 const rid=new Map(routers.map(d=>[d.id,inp.routerId(d)] as [string,string]));
 const clusterOf=(d:Device)=>bgpOf(d).clusterId??rid.get(d.id)!;
 const isRR=(d:Device)=>(bgpOf(d).neighbors??[]).some(n=>n.routeReflectorClient);
 /** IGP route used to reach a next hop (longest match among non-BGP routes) */
 const igp=(d:Device,nh:string):RouteEntry|undefined=>{let best:RouteEntry|undefined;for(const r of pre.get(d.id)??[])if(r.code!=='B'&&r.code!=='L'&&sameNet(nh,r.prefix,r.mask)&&(!best||maskLen(r.mask)>maskLen(best.mask)))best=r;return best;};
 // locally originated paths (network statements need an exact RIB match; redistribute connected|static|ospf → origin incomplete)
 const local=new Map<string,Map<string,BgpPath>>();
 for(const d of routers){const g=bgpOf(d),m=new Map<string,BgpPath>(),me=rid.get(d.id)!;const lp=g.defaultLocalPref??100;
  const mk=(prefix:string,mask:string,origin:Origin,metric:number):BgpPath=>({prefix,mask,nextHop:'0.0.0.0',asPath:[],origin,localPref:lp,med:metric,weight:32768,communities:[],ibgp:false,local:true,routerId:me,igpMetric:0,valid:true});
  for(const n of g.networks??[]){if(!isIp(n.prefix)||!isIp(n.mask))continue;const r=(pre.get(d.id)??[]).find(x=>x.prefix===n.prefix&&x.mask===n.mask&&x.code!=='L');if(!r)continue;let p:BgpPath|undefined=mk(n.prefix,n.mask,'i',r.metric??0);if(n.routeMap)p=applyRouteMap(d,n.routeMap,p,'in',g.asn);if(p)m.set(key(p),p);}
  const rd=g.redistribute??[];if(rd.length)for(const r of pre.get(d.id)??[]){const ok=(rd.includes('connected')&&r.code==='C')||(rd.includes('static')&&(r.code==='S'||r.code==='S*'))||(rd.includes('ospf')&&/^O/.test(r.code));if(ok&&!m.has(key(r)))m.set(key(r),mk(r.prefix,r.mask,'?',r.metric??0));}
  local.set(d.id,m);}
 // adj-RIB-in: router → session ip → prefix → path (after inbound policy)
 const ribIn=new Map<string,Map<string,Map<string,BgpPath>>>();for(const d of routers)ribIn.set(d.id,new Map((sessions.get(d.id)??[]).map(s=>[s.ip,new Map()] as [string,Map<string,BgpPath>])));
 const bestOf=new Map<string,Map<string,BgpPath>>();
 const decide=(d:Device)=>{const all=new Map<string,BgpPath[]>();const push=(p:BgpPath)=>{const k=key(p);const a=all.get(k);if(a)a.push(p);else all.set(k,[p]);};
  for(const p of local.get(d.id)!.values())push({...p});for(const m of ribIn.get(d.id)!.values())for(const p of m.values())push({...p});for(const p of inp.inject?.get(d.id)??[])push({...p});
  const out=new Map<string,BgpPath>();const tab:BgpPrefix[]=[];
  for(const [,ps] of all){for(const p of ps){if(p.local){p.valid=true;continue;}if(p.fixedValid!==undefined){p.valid=p.fixedValid;continue;}const ig=inp.connected(d,p.nextHop)?undefined:igp(d,p.nextHop);const conn=inp.connected(d,p.nextHop);
    p.igpMetric=conn?0:ig?.metric??0;p.valid=conn||!!ig;if(!p.valid)p.invalid=`next hop ${p.nextHop} is not reachable (no IGP route${p.ibgp?' — the eBGP next hop is carried unchanged into iBGP; use next-hop-self or advertise the link':''})`;}
   selectBest(ps,inp.maxPaths(d),!!bgpOf(d).alwaysCompareMed,!!bgpOf(d).compareRouterId);const b=ps.find(p=>p.best);if(b)out.set(key(b),b);tab.push({prefix:ps[0].prefix,mask:ps[0].mask,len:maskLen(ps[0].mask),paths:ps});}
  bestOf.set(d.id,out);return tab;};
 const tables=new Map<string,BgpPrefix[]>();
 for(let round=0;round<24;round++){let changed=false;
  for(const d of routers)tables.set(d.id,decide(d));
  for(const d of routers){const g=bgpOf(d),me=rid.get(d.id)!,rr=isRR(d);
   for(const s of sessions.get(d.id)??[]){const n=nbrOf(d,s.ip);const peer=s.peer,pg=bgpOf(peer);const toClient=!!n?.routeReflectorClient;/* the peer's side of THIS session (parallel links between two routers are separate sessions) */const rs=(sessions.get(peer.id)??[]).find(x=>x.peer.id===d.id&&x.ip===s.local)??(sessions.get(peer.id)??[]).find(x=>x.peer.id===d.id&&x.local===s.ip);if(!rs)continue;
    const exp=new Map<string,BgpPath>();
    for(const b of bestOf.get(d.id)!.values()){
     // iBGP split horizon and route reflection
     if(!s.ebgp&&b.ibgp){if(!rr)continue;const fromClient=!!b.fromRrClient;if(!fromClient&&!toClient)continue;}
     if(b.from===s.ip)continue; /* never back to the peer it came from */
     const cm=b.communities.map(x=>x.toLowerCase());if(cm.includes('no-advertise'))continue;if(s.ebgp&&(cm.includes('no-export')||cm.includes('local-as')))continue;
     if(s.ebgp&&b.asPath.includes(pg.asn))continue; /* the peer would drop it anyway (AS loop) */
     let p:BgpPath={...b,vpn:undefined,vpnLabel:undefined,vpnPe:undefined,fixedValid:undefined,invalid:undefined,asPath:[...b.asPath],communities:sendsCommunity(d,n)?[...b.communities]:[],clusterList:b.clusterList?[...b.clusterList]:undefined};
     /* eBGP next hop = the local address of the session (RFC 4271 §5.1.3 default). Simplification (AUDIT A021): the "third-party"
        next hop on a shared subnet is not modelled. */
     if(s.ebgp){p=applyRouteMap(d,n?.routeMapOut,p,'out',g.asn)!;if(!p)continue;p.asPath=[g.asn,...p.asPath];p.nextHop=s.local;p.localPref=pg.defaultLocalPref??100;p.med=(n?.routeMapOut&&p.med!==b.med)?p.med:(b.local?b.med:0);p.weight=0;p.originator=undefined;p.clusterList=undefined;}
     else{p=applyRouteMap(d,n?.routeMapOut,p,'out',g.asn)!;if(!p)continue;
      /* next-hop-self rewrites eBGP-learned (and local) routes only; a reflected iBGP route keeps its next hop unless `next-hop-self all` (A020) */
      if(b.local||(n?.nextHopSelf&&(!b.ibgp||(n as {nextHopSelfAll?:boolean}).nextHopSelfAll)))p.nextHop=s.local;p.weight=0;
      if(b.ibgp&&rr){p.originator=b.originator??b.routerId;p.clusterList=[clusterOf(d),...(b.clusterList??[])];}}
     p.local=false;exp.set(key(p),p);}
    // receive side (peer): inbound loop checks, policy, attributes
    const pn=nbrOf(peer,rs.ip);const inMap=ribIn.get(peer.id)!.get(rs.ip)!;const next=new Map<string,BgpPath>();
    for(const [k,p0] of exp){if(s.ebgp&&p0.asPath.includes(pg.asn))continue;const prid=rid.get(peer.id)!;if(!s.ebgp&&(p0.originator===prid||(p0.clusterList??[]).includes(clusterOf(peer))))continue;
     let p:BgpPath|undefined={...p0,from:rs.ip,fromAs:s.ebgp?g.asn:pg.asn,ibgp:!s.ebgp,routerId:me,fromRrClient:!!pn?.routeReflectorClient,weight:pn?.weight??0,iface:rs.iface,best:false,multipath:false,age:bgpUpSince(peer,rs.ip)}; /* received when the session came up: its age orders equal eBGP paths (step 10) */
     if(s.ebgp)p.localPref=pg.defaultLocalPref??100;
     p=applyRouteMap(peer,pn?.routeMapIn,p,'in',pg.asn);if(p)next.set(k,p);}
    const sig=(m:Map<string,BgpPath>)=>JSON.stringify([...m].map(([k,p])=>[k,p.nextHop,p.asPath,p.localPref,p.med,p.weight,p.communities,p.originator,p.clusterList,p.origin]));
    if(sig(next)!==sig(inMap)){ribIn.get(peer.id)!.set(rs.ip,next);changed=true;}}}
  if(!changed)break;}
 for(const d of routers)tables.set(d.id,decide(d));
 // install best (+multipath) into the routing table; counts per session
 const install=new Map<string,RouteEntry[]>(),counts=new Map<string,Map<string,{rcd:number;sent:number}>>();
  const bgpAd=(rtr:Device,ibgp:boolean)=>{const mk=String(rtr.modelKey??rtr.reference??'').toLowerCase();if(/^(ex|qfx|mx|srx|ptx)\d/.test(mk))return 170;if(mk.startsWith('arista-'))return 200;/* EOS 4.37 manual, `distance bgp`: external, internal and local all default to 200 */return ibgp?200:20;};
  for(const d of routers){const L:RouteEntry[]=[];for(const t of tables.get(d.id)!)for(const p of t.paths){if(!(p.best||p.multipath)||p.local||p.vpn)continue;const conn=inp.connected(d,p.nextHop);const ig=conn?undefined:igp(d,p.nextHop);
   L.push({code:'B',prefix:p.prefix,mask:p.mask,nextHop:p.nextHop,iface:conn?p.iface:ig?.iface??p.iface,ad:bgpAd(d,Boolean(p.ibgp)),metric:p.med,...(!conn&&ig?.nextHop?{via:ig.nextHop}:{})} as RouteEntry);}
  install.set(d.id,L);const cm=new Map<string,{rcd:number;sent:number}>();for(const s of sessions.get(d.id)??[]){const rcd=ribIn.get(d.id)!.get(s.ip)?.size??0;const back=(sessions.get(s.peer.id)??[]).find(x=>x.peer.id===d.id&&x.ip===s.local);const sent=back?ribIn.get(s.peer.id)!.get(back.ip)?.size??0:0;cm.set(s.ip,{rcd,sent});}counts.set(d.id,cm);}
 return {table:tables,install,counts};}
void WK;
