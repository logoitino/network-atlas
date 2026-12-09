/* v45: BGP traffic engineering on IOS-XE / NX-OS / EOS — route reflectors, local-preference, MED, AS-path prepend, weight,
   communities (standard / additive / lists), prefix-lists, as-path lists, `network … route-map`, `bgp default local-preference`,
   `bgp always-compare-med`, `bgp cluster-id`; `show ip bgp [prefix]` with the engine's best-path reason (rt.bgpTable).
   NetConfig shapes agreed with the engine (v45): bgp.neighbors[].{routeReflectorClient,routeMapIn,routeMapOut,weight,
   nextHopSelf,sendCommunity,updateSource}, routeMaps[].{match,set}, prefixLists, communityLists, asPathLists. */
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
export type DeepApi={confG:Any;ifG:Any;execG:Any;xG:Any;bgpG:Any;rtrG:Any;edit:Any;ok:Any;caretFor:Any;targets:Any;ifc:Any;sviKey:Any;goto:Any;cfgI:Any;extOf:Any;cliName:Any;longIf:Any;resolveIf:Any;ports:Any;isIp:Any;netOf:Any;len2mask:Any;mask2len:Any};
export type BgpPath={multipath?:boolean;local?:boolean;nextHop:string;metric?:number;localPref?:number;weight?:number;asPath:number[];origin:'i'|'e'|'?';communities?:string[];ibgp?:boolean;fromRrClient?:boolean;originator?:string;clusterList?:string[];valid?:boolean;best?:boolean;reason?:string;from?:string;routerId?:string;igpMetric?:number};
export type BgpRow={prefix:string;len:number;paths:BgpPath[]};
const COMM=/^(\d+:\d+|internet|no-export|no-advertise|local-AS|none)$/;
const cur=(c:Any):{name:string;seq:number}|undefined=>{const m=/^rmap:(.+):(\d+)$/.exec(String(c.s.cobj??''));return m?{name:m[1],seq:Number(m[2])}:undefined;};
export function bgpTableOf(c:Any,vrf?:string):BgpRow[]|undefined{const f=(c.rt as Any)?.bgpTable;if(!f)return undefined;try{return f.call(c.rt,c.b,c.d.id,vrf) as BgpRow[];}catch{return undefined;}}

export function registerDeepBgp(A:DeepApi){const {bgpG,xG,confG,execG,edit,ok,caretFor}=A;
 const bgp=(c:Any,fn:(x:Any)=>string|void)=>edit(c,(n:Any)=>{if(!n.bgp)return '% BGP not active';return fn(n.bgp);});
 const nbr=(c:Any,ip:string,fn:(nb:Any)=>string|void)=>bgp(c,(x:Any)=>{const vrf=/^vrf:(.+)$/.exec(String(c.s.af??''))?.[1];const list=vrf?(x.vrfs?.[vrf]?.neighbors??[]):x.neighbors;const nb=list.find((y:Any)=>y.ip===ip);if(!nb)return '% Specify remote-as or peer-group commands first';return fn(nb);});
 const vpnNoop=(c:Any)=>c.s.af==='vpnv4'?ok():undefined; /* VPNv4 activation implies send-community extended (IOS adds it under the AF itself) */
 const ipOk=(c:Any,ip:string)=>A.isIp(ip)?undefined:ok(caretFor(c,c.raw.indexOf(ip)));
 // ---- neighbor policy
 bgpG.add('neighbor <A.B.C.D> route-reflector-client',(c:Any,a:string[])=>ipOk(c,a[0])??nbr(c,a[0],nb=>{nb.routeReflectorClient=true;}))
  .add('no neighbor <A.B.C.D> route-reflector-client',(c:Any,a:string[])=>nbr(c,a[0],nb=>{delete nb.routeReflectorClient;}))
  .add('neighbor <A.B.C.D> route-map <WORD> in',(c:Any,a:string[])=>nbr(c,a[0],nb=>{nb.routeMapIn=a[1];})).add('neighbor <A.B.C.D> route-map <WORD> out',(c:Any,a:string[])=>nbr(c,a[0],nb=>{nb.routeMapOut=a[1];}))
  .add('no neighbor <A.B.C.D> route-map <WORD> in',(c:Any,a:string[])=>nbr(c,a[0],nb=>{delete nb.routeMapIn;})).add('no neighbor <A.B.C.D> route-map <WORD> out',(c:Any,a:string[])=>nbr(c,a[0],nb=>{delete nb.routeMapOut;}))
  .add('neighbor <A.B.C.D> weight <N>',(c:Any,a:string[])=>{const w=+a[1];if(!(w>=0&&w<=65535))return ok(caretFor(c,c.raw.lastIndexOf(a[1])));return nbr(c,a[0],nb=>{nb.weight=w;});}).add('no neighbor <A.B.C.D> weight',(c:Any,a:string[])=>nbr(c,a[0],nb=>{delete nb.weight;}))
  .add('neighbor <A.B.C.D> send-community',(c:Any,a:string[])=>vpnNoop(c)??nbr(c,a[0],nb=>{nb.sendCommunity=nb.sendCommunity==='extended'||nb.sendCommunity==='both'?'both':'standard';delete nb.sendCommunityExt;}))
  .add('neighbor <A.B.C.D> send-community standard',(c:Any,a:string[])=>vpnNoop(c)??nbr(c,a[0],nb=>{nb.sendCommunity=nb.sendCommunity==='extended'||nb.sendCommunity==='both'?'both':'standard';}))
  .add('neighbor <A.B.C.D> send-community extended',(c:Any,a:string[])=>vpnNoop(c)??nbr(c,a[0],nb=>{nb.sendCommunity=nb.sendCommunity==='standard'||nb.sendCommunity==='both'||nb.sendCommunity===true?'both':'extended';delete nb.sendCommunityExt;}))
  .add('neighbor <A.B.C.D> send-community both',(c:Any,a:string[])=>vpnNoop(c)??nbr(c,a[0],nb=>{nb.sendCommunity='both';delete nb.sendCommunityExt;}))
  .add('no neighbor <A.B.C.D> send-community',(c:Any,a:string[])=>nbr(c,a[0],nb=>{delete nb.sendCommunity;delete nb.sendCommunityExt;}))
  .add('neighbor <A.B.C.D> next-hop-self',(c:Any,a:string[])=>nbr(c,a[0],nb=>{nb.nextHopSelf=true;delete nb.nextHopSelfAll;})).add('no neighbor <A.B.C.D> next-hop-self',(c:Any,a:string[])=>nbr(c,a[0],nb=>{delete nb.nextHopSelf;delete nb.nextHopSelfAll;}))
  /* IOS-XE 16.x+: also rewrite reflected iBGP routes (A020) */.add('neighbor <A.B.C.D> next-hop-self all',(c:Any,a:string[])=>nbr(c,a[0],nb=>{nb.nextHopSelf=true;nb.nextHopSelfAll=true;}))
  .add('neighbor <A.B.C.D> update-source <WORD>',(c:Any,a:string[])=>nbr(c,a[0],nb=>{nb.updateSource=a[1];}))
  // ---- global best-path knobs
  /* A032: NX-OS has no router-level default local-preference in its BGP configuration guide — refused there (route-map instead) */
  .add('bgp default local-preference <N>',(c:Any,a:string[])=>c.f==='nxos'?ok(`${inv(c,0)}\n% Tip: NX-OS sets local preference per neighbor with an inbound route-map (set local-preference N)`):bgp(c,x=>{x.defaultLocalPref=+a[0];}))
  .add('default local-preference <N>',(c:Any)=>ok(`${inv(c,0)}${c.f==='nxos'?'\n% Tip: NX-OS sets local preference with an inbound route-map (set local-preference N)':''}`)).add('no bgp default local-preference',(c:Any)=>bgp(c,x=>{delete x.defaultLocalPref;}))
  .add('bgp always-compare-med',(c:Any)=>bgp(c,x=>{x.alwaysCompareMed=true;})).add('no bgp always-compare-med',(c:Any)=>bgp(c,x=>{delete x.alwaysCompareMed;}))
  .add('bgp cluster-id <A.B.C.D>',(c:Any,a:string[])=>bgp(c,x=>{x.clusterId=a[0];})).add('no bgp cluster-id',(c:Any)=>bgp(c,x=>{delete x.clusterId;}))
  .add('bgp bestpath compare-routerid',(c:Any)=>bgp(c,x=>{x.compareRouterId=true;})).add('no bgp bestpath compare-routerid',(c:Any)=>bgp(c,x=>{delete x.compareRouterId;}))
  .add('network <A.B.C.D> mask <MASK> route-map <WORD>',(c:Any,a:string[])=>bgp(c,x=>{const e=x.networks.find((y:Any)=>y.prefix===a[0]&&y.mask===a[1]);if(e)e.routeMap=a[2];else x.networks.push({prefix:a[0],mask:a[1],routeMap:a[2]});}))
  .add('network <CIDR> route-map <WORD>',(c:Any,a:string[])=>{const [p,l]=a[0].split('/');const m=A.len2mask(+l);return bgp(c,x=>{const e=x.networks.find((y:Any)=>y.prefix===p&&y.mask===m);if(e)e.routeMap=a[1];else x.networks.push({prefix:p,mask:m,routeMap:a[1]});});});
 // EOS / NX-OS spell some of these differently
 /* v49 truth (AUDIT A033): no vendor page documents `neighbor X local-preference N` on IOS, NX-OS or EOS — local preference is set with an inbound
    route-map (`set local-preference N`); refused on every platform with that hint (Junos keeps its documented group-level `local-preference`). */
 bgpG.add('neighbor <A.B.C.D> local-preference <N>',(c:Any)=>ok(`${inv(c,c.raw.indexOf('local-preference'))}\n% Tip: set local preference with a route-map applied inbound: route-map PREFER permit 10 / set local-preference N, then neighbor X route-map PREFER in`));
 // ---- prefix-lists, community-lists, as-path lists
 const plist=(c:Any,name:string,seq:number|undefined,action:string,spec:string)=>{const m=/^(\d+\.\d+\.\d+\.\d+)\/(\d+)(?: ge (\d+))?(?: le (\d+))?$/.exec(spec);if(!m||+m[2]>32)return ok(caretFor(c,c.raw.lastIndexOf(spec.split(' ')[0])));
  const ge=m[3]?+m[3]:undefined,le=m[4]?+m[4]:undefined;if((ge!==undefined&&(ge<=+m[2]||ge>32))||(le!==undefined&&(le<(ge??+m[2])||le>32)))return ok('% Invalid prefix range for '+spec+', make sure: len < ge-value <= le-value');
  if(A.netOf(m[1],A.len2mask(+m[2]))!==m[1])return ok(`% Inconsistent address and mask`);
  return edit(c,(n:Any)=>{n.prefixLists??={};const l=n.prefixLists[name]??=[];const sq=seq??((l.at(-1)?.seq??0)+5);const i=l.findIndex((e:Any)=>e.seq===sq);const e={seq:sq,action,prefix:`${m[1]}/${m[2]}`,...(ge!==undefined?{ge}:{}),...(le!==undefined?{le}:{})};if(i>=0)l[i]=e;else{l.push(e);l.sort((x:Any,y:Any)=>x.seq-y.seq);}});};
 for(const act of ['permit','deny']){confG.add(`ip prefix-list <WORD> seq <N> ${act} <LINE>`,(c:Any,a:string[])=>plist(c,a[0],+a[1],act,a[2])).add(`ip prefix-list <WORD> ${act} <LINE>`,(c:Any,a:string[])=>plist(c,a[0],undefined,act,a[1]));
  confG.add(`ip community-list standard <WORD> ${act} <LINE>`,(c:Any,a:string[])=>{const vs=a[1].split(/\s+/);const bad=vs.find(v=>!COMM.test(v));if(bad)return ok(caretFor(c,c.raw.lastIndexOf(bad)));return edit(c,(n:Any)=>{n.communityLists??={};(n.communityLists[a[0]]??=[]).push({action:act,communities:vs});});})
   .add(`ip community-list <N> ${act} <LINE>`,(c:Any,a:string[])=>{const vs=a[1].split(/\s+/);const bad=vs.find(v=>!COMM.test(v));if(bad||!(+a[0]>=1&&+a[0]<=99))return ok(caretFor(c,c.raw.lastIndexOf(bad??a[0])));return edit(c,(n:Any)=>{n.communityLists??={};(n.communityLists[a[0]]??=[]).push({action:act,communities:vs});});})
   .add(`ip as-path access-list <N> ${act} <LINE>`,(c:Any,a:string[])=>{try{new RegExp(a[1].replace(/_/g,'(^|$|[ ,{}()])'));}catch{return ok('% Invalid regular expression');}return edit(c,(n:Any)=>{n.asPathLists??={};(n.asPathLists[a[0]]??=[]).push({action:act,regex:a[1]});});});}
 confG.add('no ip prefix-list <WORD>',(c:Any,a:string[])=>edit(c,(n:Any)=>{if(n.prefixLists)delete n.prefixLists[a[0]];})).add('no ip community-list standard <WORD>',(c:Any,a:string[])=>edit(c,(n:Any)=>{if(n.communityLists)delete n.communityLists[a[0]];}))
  .add('no ip as-path access-list <N>',(c:Any,a:string[])=>edit(c,(n:Any)=>{if(n.asPathLists)delete n.asPathLists[a[0]];}));
 // ---- route-map match / set for BGP
 const entry=(c:Any,fn:(e:Any)=>string|void)=>{const k=cur(c);if(!k)return ok(caretFor(c,0));return edit(c,(n:Any)=>{n.routeMaps??={};const l=n.routeMaps[k.name]??=[];let e=l.find((x:Any)=>x.seq===k.seq);if(!e){e={seq:k.seq,action:'permit'};l.push(e);}return fn(e);});};
 const M=(c:Any,k:string,v:string)=>entry(c,e=>{(e.match??={})[k]=v;}),S=(c:Any,fn:(s:Any)=>string|void)=>entry(c,e=>fn(e.set??={}));
 xG.add('match ip address prefix-list <WORD>',(c:Any,a:string[])=>M(c,'prefixList',a[0])).add('no match ip address prefix-list',(c:Any)=>entry(c,e=>{if(e.match)delete e.match.prefixList;}))
  .add('match community <WORD>',(c:Any,a:string[])=>M(c,'community',a[0])).add('match as-path <N>',(c:Any,a:string[])=>M(c,'asPath',a[0]))
  .add('set local-preference <N>',(c:Any,a:string[])=>{const v=+a[0];if(!(v>=0&&v<=4294967295))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return S(c,s=>{s.localPref=v;});}).add('no set local-preference',(c:Any)=>S(c,s=>{delete s.localPref;}))
  .add('set metric <N>',(c:Any,a:string[])=>S(c,s=>{s.med=+a[0];})).add('no set metric',(c:Any)=>S(c,s=>{delete s.med;}))
  .add('set weight <N>',(c:Any,a:string[])=>{const v=+a[0];if(!(v<=65535))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return S(c,s=>{s.weight=v;});})
  .add('set as-path prepend <LINE>',(c:Any,a:string[])=>{const t=a[0].split(/\s+/);if(t[0]==='last-as'){const k=+(t[1]??1);return S(c,s=>{s.asPathPrependLastAs=k;});}const bad=t.find(x=>!/^\d+$/.test(x)||+x>4294967295);if(bad)return ok(caretFor(c,c.raw.lastIndexOf(bad)));return S(c,s=>{s.asPathPrepend=t.map(Number);});})
  .add('no set as-path prepend',(c:Any)=>S(c,s=>{delete s.asPathPrepend;delete s.asPathPrependLastAs;}))
  .add('set community <LINE>',(c:Any,a:string[])=>{const t=a[0].split(/\s+/);const add=t.at(-1)==='additive';const vs=add?t.slice(0,-1):t;const bad=vs.find(v=>!COMM.test(v));if(bad||!vs.length)return ok(caretFor(c,c.raw.lastIndexOf(bad??'community')));return S(c,s=>{s.community=vs;if(add)s.communityAdditive=true;else delete s.communityAdditive;});})
  .add('no set community',(c:Any)=>S(c,s=>{delete s.community;delete s.communityAdditive;}))
  .add('set origin igp',(c:Any)=>S(c,s=>{s.origin='i';})).add('set origin incomplete',(c:Any)=>S(c,s=>{s.origin='?';}));
 // ---- shows
 const inv=(c:Any,pos:number)=>{const t=caretFor(c,pos);return c.f==='nxos'?t.replace("% Invalid input detected at '^' marker.","% Invalid command at '^' marker."):c.f==='eos'?t.replace("% Invalid input detected at '^' marker.",'% Invalid input'):t;};
 const rpkiOn=(c:Any)=>Boolean(A.extOf(c.d).bgp?.rpki);
 const asp=(p:BgpPath)=>[...p.asPath.map(String),p.origin].join(' ');
 const table=(c:Any,rows:BgpRow[],rid:string)=>{const L=[`BGP table version is ${rows.length+1}, local router ID is ${rid}`,'Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,','              r RIB-failure, S Stale, m multipath, b backup-path, f RT-Filter,','              x best-external, a additional-path, c RIB-compressed,','              t secondary path, L long-lived-stale,','Origin codes: i - IGP, e - EGP, ? - incomplete',...(rpkiOn(c)?['RPKI validation codes: V valid, I invalid, N Not found']:[]) /* A028: shown only when RPKI is configured (Cisco BGP command reference) */,'','     Network          Next Hop            Metric LocPrf Weight Path'];
  for(const r of rows)r.paths.forEach((p,i)=>{const st=`${p.valid===false?' ':'*'}${p.best?'>':p.multipath?'m':' '}${p.ibgp?'i':' '}`;L.push(` ${st}${(i===0?`${r.prefix}/${r.len}`:'').padEnd(17)}${p.nextHop.padEnd(20)}${String(p.metric??0).padStart(6)} ${(p.localPref!==undefined&&p.ibgp?String(p.localPref):p.localPref!==undefined&&p.localPref!==100?String(p.localPref):'').padStart(6)} ${String(p.weight??0).padStart(6)} ${asp(p)}`);});
  return L.join('\n');};
 const entryView=(c:Any,r:BgpRow,vrf?:string)=>{const best=r.paths.findIndex(p=>p.best);const L=[`BGP routing table entry for ${r.prefix}/${r.len}, version ${r.paths.length+3}`,`Paths: (${r.paths.length} available, ${best>=0?`best #${best+1}`:'no best path'}, table ${vrf??'default'})`];
  for(const p of r.paths){L.push('  Refresh Epoch 1',`  ${p.asPath.length?p.asPath.join(' '):'Local'}${p.fromRrClient?', (Received from a RR-client)':''}`,`    ${p.nextHop}${p.valid===false?' (inaccessible)':p.igpMetric!==undefined&&p.ibgp?` (metric ${p.igpMetric})`:''} from ${p.from??p.nextHop} (${p.routerId??p.from??p.nextHop})`,
   `      Origin ${p.origin==='i'?'IGP':p.origin==='e'?'EGP':'incomplete'}, metric ${p.metric??0}, localpref ${p.localPref??100}${p.weight?`, weight ${p.weight}`:''}, ${p.valid===false?'':'valid, '}${p.local||(!p.asPath.length&&!p.ibgp)?'sourced, local':p.ibgp?'internal':'external'}${p.multipath&&!p.best?', multipath':''}${p.best?', best':''}`,
   ...(p.communities?.length?[`      Community: ${p.communities.join(' ')}`]:[]),...(p.originator?[`      Originator: ${p.originator}, Cluster list: ${(p.clusterList??[]).join(' ')}`]:[]),
   ...(p.valid===false?[]:p.reason?[`      Best Path Evaluation: ${p.best?'Overall best path':p.reason}`]:[]),'      rx pathid: 0, tx pathid: '+(p.best?'0x0':'0'));}
  return L.join('\n');};
 const eosEntry=(r:BgpRow,rid:string,asn:number):string=>[`BGP routing table information for VRF default`,`Router identifier ${rid}, local AS number ${asn}`,`BGP routing table entry for ${r.prefix}/${r.len}`,` Paths: ${r.paths.length} available`,
  ...r.paths.flatMap(p=>[`  ${p.asPath.length?p.asPath.join(' '):'Local'}`,`    ${p.nextHop}${p.valid===false?' (inaccessible)':''} from ${p.from??p.nextHop} (${p.routerId??p.nextHop})`,`      Origin ${p.origin==='i'?'IGP':p.origin==='e'?'EGP':'INCOMPLETE'}, metric ${p.metric??0}, localpref ${p.localPref??100}, weight ${p.weight??0}, ${p.valid===false?'invalid':'valid'}, ${p.ibgp?'internal':'external'}${p.best?', best':''}`,
   ...(p.communities?.length?[`      Community: ${p.communities.join(' ')}`]:[]),...(p.originator?[`      Originator: ${p.originator}, Cluster list: ${(p.clusterList??[]).join(' ')}`]:[]),...(p.valid===false?['      Not best: next hop is unreachable (inaccessible)']:!p.best&&p.reason?[`      Not best: ${p.reason}`]:[])])].join('\n');
 const findRow=(rows:BgpRow[],ip:string,len?:number)=>{const n=ip.split('.').map(Number).reduce((a,o)=>a*256+o,0);const cand=rows.filter(r=>{const m=r.len?2**32-2**(32-r.len):0;const p=r.prefix.split('.').map(Number).reduce((a,o)=>a*256+o,0);return len!==undefined?r.prefix===ip&&r.len===len:(n-(n%2**(32-r.len)))===p&&(m>=0);}).sort((x,y)=>y.len-x.len);return cand[0];};
 const showPrefix=(c:Any,ip:string,len?:number)=>{const bg=A.extOf(c.d).bgp;if(!bg)return ok('% BGP not active');const rows=bgpTableOf(c);if(!rows)return ok('% Network not in table');const r=findRow(rows,ip,len);if(!r)return ok('% Network not in table');
  return ok(c.f==='eos'?eosEntry(r,bg.routerId??'0.0.0.0',bg.asn):entryView(c,r));};
 const prev=execG.parse('show ip bgp');const oldShow=prev&&(prev as Any).run;
 execG.add('show ip bgp',(c:Any,a:string[])=>{const bg=A.extOf(c.d).bgp;const rows=bg?bgpTableOf(c):undefined;if(!bg||!rows)return oldShow?oldShow(c,a):ok('% BGP not active');return ok(table(c,rows,bg.routerId??'0.0.0.0'));})
  .add('show ip bgp <A.B.C.D>',(c:Any,a:string[])=>showPrefix(c,a[0])).add('show ip bgp <A.B.C.D> <MASK>',(c:Any,a:string[])=>showPrefix(c,a[0],A.mask2len(a[1])))
  .add('show ip bgp <CIDR>',(c:Any,a:string[])=>{const [p,l]=a[0].split('/');return showPrefix(c,p,+l);}).add('show bgp ipv4 unicast <CIDR>',(c:Any,a:string[])=>{const [p,l]=a[0].split('/');return showPrefix(c,p,+l);})
  .add('show ip prefix-list',(c:Any)=>ok(Object.entries(A.extOf(c.d).prefixLists??{}).flatMap(([nm,l]:[string,Any])=>[`ip prefix-list ${nm}: ${l.length} entries`,...l.map((e:Any)=>`   seq ${e.seq} ${e.action} ${e.prefix}${e.ge?` ge ${e.ge}`:''}${e.le?` le ${e.le}`:''}`)]).join('\n')))
  .add('show ip community-list',(c:Any)=>ok(Object.entries(A.extOf(c.d).communityLists??{}).flatMap(([nm,l]:[string,Any])=>[`${/^\d+$/.test(nm)?'Community standard list':'Named Community standard list'} ${nm}`,...l.map((e:Any)=>`    ${e.action} ${e.communities.join(' ')}`)]).join('\n')))
  .add('show ip as-path-access-list',(c:Any)=>ok(Object.entries(A.extOf(c.d).asPathLists??{}).flatMap(([nm,l]:[string,Any])=>[`AS path access list ${nm}`,...l.map((e:Any)=>`    ${e.action} ${e.regex}`)]).join('\n')));
}

/** running-config: lists before the route-maps, BGP match/set clauses inside each route-map entry, neighbor policy lines */
export function deepBgpInject(A:DeepApi,d:Any,L:string[],f:string){const n=A.extOf(d);const glob:string[]=[];
 for(const [nm,l] of Object.entries(n.prefixLists??{}) as [string,Any[]][])for(const e of l)glob.push(`ip prefix-list ${nm} seq ${e.seq} ${e.action} ${e.prefix}${e.ge?` ge ${e.ge}`:''}${e.le?` le ${e.le}`:''}`);
 for(const [nm,l] of Object.entries(n.communityLists??{}) as [string,Any[]][])for(const e of l)glob.push(/^\d+$/.test(nm)?`ip community-list ${nm} ${e.action} ${e.communities.join(' ')}`:`ip community-list standard ${nm} ${e.action} ${e.communities.join(' ')}`);
 for(const [nm,l] of Object.entries(n.asPathLists??{}) as [string,Any[]][])for(const e of l)glob.push(`ip as-path access-list ${nm} ${e.action} ${e.regex}`);
 if(glob.length){const i=L.findIndex(l=>/^route-map |^line |^end$/.test(l));L.splice(i<0?L.length:i,0,...glob,'!');}
 // route-map BGP clauses
 for(const [nm,list] of Object.entries(n.routeMaps??{}) as [string,Any[]][])for(const e of list){const hdr=L.findIndex(l=>l===`route-map ${nm} ${e.action} ${e.seq}`);const lines:string[]=[];
  if(e.match?.prefixList)lines.push(` match ip address prefix-list ${e.match.prefixList}`);if(e.match?.community)lines.push(` match community ${e.match.community}`);if(e.match?.asPath)lines.push(` match as-path ${e.match.asPath}`);
  const s=e.set??{};if(s.localPref!==undefined)lines.push(` set local-preference ${s.localPref}`);if(s.med!==undefined)lines.push(` set metric ${s.med}`);if(s.weight!==undefined)lines.push(` set weight ${s.weight}`);
  if(s.asPathPrepend?.length)lines.push(` set as-path prepend ${s.asPathPrepend.join(' ')}`);if(s.asPathPrependLastAs)lines.push(` set as-path prepend last-as ${s.asPathPrependLastAs}`);if(s.community?.length)lines.push(` set community ${s.community.join(' ')}${s.communityAdditive?' additive':''}`);if(s.origin)lines.push(` set origin ${s.origin==='i'?'igp':'incomplete'}`);
  if(!lines.length)continue;if(hdr>=0){let j=hdr+1;while(j<L.length&&L[j].startsWith(' '))j++;L.splice(j,0,...lines);}else{const i=L.findIndex(l=>/^line |^end$/.test(l));L.splice(i<0?L.length:i,0,`route-map ${nm} ${e.action} ${e.seq}`,...lines,'!');}}
 // BGP neighbor policy + global knobs
 const bg=n.bgp;if(!bg)return;const bi=L.findIndex(l=>/^router bgp /.test(l));if(bi<0)return;let end=bi+1;while(end<L.length&&L[end]!=='!'&&/^ /.test(L[end]))end++;
 const ind=(L.slice(bi+1,end).find(l=>/^\s+neighbor /.test(l))?.match(/^(\s+)/)?.[1])??(f==='eos'?'   ':' ');const top:string[]=[];if(bg.defaultLocalPref!==undefined&&f!=='nxos')top.push(`${ind}bgp default local-preference ${bg.defaultLocalPref}`); /* A032: no NX-OS equivalent */if(bg.alwaysCompareMed)top.push(f==='nxos'?'  bestpath always-compare-med':`${ind}bgp always-compare-med`);if(bg.clusterId)top.push(f==='nxos'?`  cluster-id ${bg.clusterId}`:`${ind}bgp cluster-id ${bg.clusterId}`);if(bg.compareRouterId)top.push(`${ind}bgp bestpath compare-routerid`);
 const nb:string[]=[];for(const x of bg.neighbors as Any[]){const pre=f==='nxos'?'    ':`${ind}neighbor ${x.ip} `;const add=(s:string)=>{if(f==='nxos'){const i=L.findIndex((l,ix)=>ix>bi&&ix<end&&l===`  neighbor ${x.ip}`);if(i<0)return;let j=i+1;while(j<end&&L[j].startsWith('    '))j++;L.splice(j,0,`      ${s}`);end++;}else nb.push(pre+s);};
  for(let i=end-1;i>bi;i--)if(/send-community/.test(L[i])&&L[i].includes(` ${x.ip} `)){L.splice(i,1);end--;}
  if(f==='nxos'&&x.sendCommunity){const i0=L.findIndex((l,ix)=>ix>bi&&ix<end&&l===`  neighbor ${x.ip}`);if(i0>=0)for(let i=i0+1;i<end&&L[i].startsWith('   ');)if(/^\s+send-community/.test(L[i])){L.splice(i,1);end--;}else i++;}
  if(x.routeReflectorClient)add('route-reflector-client');if(x.routeMapIn)add(`route-map ${x.routeMapIn} in`);if(x.routeMapOut)add(`route-map ${x.routeMapOut} out`);if(x.weight!==undefined)add(`weight ${x.weight}`);
  if(x.sendCommunity)add(f==='eos'?'send-community':x.sendCommunity==='standard'||x.sendCommunity===true?'send-community':x.sendCommunity==='extended'?'send-community extended':'send-community both');}
 const nets:string[]=[];for(const x of bg.networks as Any[])if(x.routeMap){const i=L.findIndex((l,ix)=>ix>bi&&ix<end&&(l.trim()===`network ${x.prefix} mask ${x.mask}`||l.trim()===`network ${x.prefix}/${A.mask2len(x.mask)}`));if(i>=0)L[i]=`${L[i]} route-map ${x.routeMap}`;else nets.push(f==='ios'?` network ${x.prefix} mask ${x.mask} route-map ${x.routeMap}`:`${ind}network ${x.prefix}/${A.mask2len(x.mask)} route-map ${x.routeMap}`);}
 {const ni=L.findIndex((l,ix)=>ix>bi&&ix<end&&/^\s+(network|redistribute|maximum-paths|address-family)/.test(l));const at=ni<0?end:ni;L.splice(at,0,...nb);L.splice(end+nb.length,0,...nets);}L.splice(bi+1+(/router-id/.test(L[bi+1]??'')?1:0),0,...top);}
