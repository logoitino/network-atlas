/* v46 Mission Guide engine support:
   - rootCauses: the faults that block the most expectations, dependency-aware (fix one → which goals pass), ordered L1 → policy;
   - milestoneStatus: cheap checkpoint predicates reusing the runtime (cached per board revision and check);
   - explainPath: a layered narration of one packet's journey (ARP, VLANs, gateway, routing decision, ACL/zone policy, NAT,
     MPLS labels, delivery) built from the real simulation events plus each hop's own lookup. */
import type {Board,Device} from '../board.ts';
import type {NetRuntime,SimEvent,RouteEntry} from './types.ts';
import {createNetRuntime} from './engine.ts';
import {buildCtx,lookupRoute,isHostDev,isRouterDev,hostAddressOf,ifName,type Ctx,type L3If} from './topology.ts';
import {checkSetup,inferGoals,diagnoseGoal,type Goal,type Fault,type Diagnosis} from './diagnose.ts';
import {lspTo} from './l3vpn.ts';
import {aclCheck} from './features.ts';
import {isIp,maskLen,sameNet,ip2n} from './ip.ts';
import {at} from '../board.ts';
import {portProfile} from '../switching.ts';

// ------------------------------------------------------------------ goal ids
export function goalId(g:Goal):string{const t=(x:string|{ip:string})=>typeof x==='string'?x:x.ip;switch(g.kind){
 case 'reach':return `reach:${g.from}>${t(g.to)}${g.port?`:${g.port}`:''}${g.expect==='block'?':block':''}`;case 'internet':return `internet:${g.host}`;case 'getDhcp':return `getDhcp:${g.host}`;
 case 'vlanMember':return `vlan:${g.host}:${g.vlan}`;case 'redundancy':return `redundancy:${g.from}>${t(g.to)}`;case 'routeLearned':return `route:${g.device}:${g.prefix}`;
 case 'neighborUp':return `neighbor:${g.device}:${g.protocol}${g.peer?`:${g.peer}`:''}`;case 'wifiJoin':return `wifi:${g.client}`;case 'linkUp':return `link:${g.a.device}${g.a.port?'.'+g.a.port:''}>${g.b.device}${g.b.port?'.'+g.b.port:''}`;
 case 'protocol':return `protocol:${g.area}`;}}

// ------------------------------------------------------------------ root causes
export type RootCause={id:string;title:string;layer:Fault['layer'];blocks:string[];confidence:number;why:Fault['why'];targets:Fault['targets'];fix?:Fault['fix'];evidence:string[]};
const LAYER_RANK:Record<Fault['layer'],number>={power:0,physical:1,datalink:2,network:3,transport:4,service:5,policy:6};
export function rootCauses(b:Board,rt?:NetRuntime,opts:{verify?:number}={}):RootCause[]{
 const diags=checkSetup(b,rt);const failing=diags.filter(d=>!d.ok);if(!failing.length)return [];
 // group failing goals by their first fault (same id = same root)
 const by=new Map<string,{f:Fault;goals:Diagnosis[]}>();for(const d of failing){let f=d.faults[0];if(!f)continue;if(f.fix&&/^Likely fixed by the step above/.test(f.fix.label)){const {fix:_x,...rest}=f;void _x;f=rest as Fault;} /* checkSetup's borrowed fix is not this fault's own */const k=f.id;const e=by.get(k);if(e)e.goals.push(d);else by.set(k,{f,goals:[d]});}
 const cands=[...by.values()].sort((x,y)=>LAYER_RANK[x.f.layer]-LAYER_RANK[y.f.layer]||y.goals.length-x.goals.length);
 const out:RootCause[]=[];const budget=opts.verify??6;let verified=0;
 for(const {f,goals} of cands){const own=goals.map(d=>goalId(d.goal));let blocks=own,conf=f.fix?.apply?0.6:0.3;
  /* the fix stands in for "this is the root": apply it and see which failing goals now pass (consequences included) */
  if(f.fix?.apply&&verified<budget){verified++;try{const nb=f.fix.apply(b);const pass=failing.filter(d=>diagnoseGoal(nb,undefined,d.goal).ok).map(d=>goalId(d.goal));if(pass.length){blocks=[...new Set([...pass])];conf=1;}else conf=0.4;}catch{conf=0.3;}}
  out.push({id:f.id,title:f.title,layer:f.layer,blocks,confidence:conf,why:f.why,targets:f.targets,...(f.fix?{fix:f.fix}:{}),evidence:f.evidence});}
 /* a fault whose goals are all unblocked by an earlier (lower-layer) fix is a consequence, not a root: drop it */
 const kept:RootCause[]=[];const covered=new Set<string>();
 for(const r of out.sort((x,y)=>LAYER_RANK[x.layer]-LAYER_RANK[y.layer]||y.blocks.length-x.blocks.length||(x.title<y.title?-1:1))){const own=by.get(r.id)!.goals.map(d=>goalId(d.goal));if(own.every(g=>covered.has(g))&&kept.some(k=>k.confidence===1))continue;kept.push(r);if(r.confidence===1)for(const g of r.blocks)covered.add(g);}
 return kept;}

// ------------------------------------------------------------------ milestones
export type Check={id:string}&(
 |{kind:'linkUp';a:{device:string;port?:string};b:{device:string;port?:string}}
 |{kind:'neighborUp';device:string;proto:'ospf'|'bgp'|'eigrp'|'ldp'|'pim'|'hsrp'|'vrrp'|'lacp'|'stp';peer?:string}
 |{kind:'reach';from:string;to:string;vrf?:string}
 |{kind:'routePresent';device:string;prefix:string;vrf?:string;protocol?:'ospf'|'bgp'|'static'|'connected'|'eigrp'|'rip'}
 |{kind:'labelPath';from:string;to:string}
 |{kind:'authorized';host:string}
 |{kind:'mcastReceives';host:string;group:string;source?:string}
 |{kind:'bgpBest';device:string;prefix:string;via:string;vrf?:string});
export type CheckResult={id:string;ok:boolean;detail:string};
const MS=new WeakMap<Board,Map<string,CheckResult>>();let MRT:ReturnType<typeof createNetRuntime>|undefined;
const CODE:Record<string,RegExp>={ospf:/^O/,bgp:/^B/,static:/^S/,connected:/^C/,eigrp:/^D/,rip:/^R/};
export function milestoneStatus(b:Board,checks:Check[],rt0?:NetRuntime):CheckResult[]{let cache=MS.get(b);if(!cache){cache=new Map();MS.set(b,cache);}
 const rt=(rt0??(MRT??=createNetRuntime())) as ReturnType<typeof createNetRuntime>;let c:Ctx|undefined;const ctx=()=>c??=buildCtx(b);
 const N=(id:string)=>at(b,id)?.name??id;const ipOf=(x:string)=>isIp(x)?x:(()=>{const d=at(b,x);if(!d)return undefined;if(isHostDev(d))return hostAddressOf(d).ip;return (ctx().ifs.get(d.id)??[]).find(i=>i.kind==='loop'&&i.ip)?.ip??(ctx().ifs.get(d.id)??[]).find(i=>i.ip&&i.up)?.ip;})();
 return checks.map(ch=>{const key=JSON.stringify(ch);const hit=cache!.get(key);if(hit)return hit;let r:CheckResult;
  try{switch(ch.kind){
   case 'linkUp':{const ls=ctx().links.filter(l=>((l.a.dev.id===ch.a.device&&l.b.dev.id===ch.b.device)||(l.a.dev.id===ch.b.device&&l.b.dev.id===ch.a.device))&&(!ch.a.port||[l.a.port,l.b.port].includes(ch.a.port))&&(!ch.b.port||[l.a.port,l.b.port].includes(ch.b.port)));
    const up=ls.find(l=>l.up);r={id:ch.id,ok:!!up,detail:up?`${N(ch.a.device)} ↔ ${N(ch.b.device)} up`:ls.length?`down: ${ls[0].reason??'no carrier'}`:`no cable between ${N(ch.a.device)} and ${N(ch.b.device)}`};break;}
   case 'neighborUp':{const C=ctx();const peerIp=ch.peer?ipOf(ch.peer):undefined;const peerDev=ch.peer&&!isIp(ch.peer)?ch.peer:undefined;let ok=false,detail='';
    const owns=(dev:string|undefined,ip:string)=>!!dev&&(C.ifs.get(dev)??[]).some(i=>i.ip===ip);
    switch(ch.proto){
     case 'ospf':{const L=(C.adj.get(ch.device)??[]).filter(a=>a.state==='FULL'||a.state==='2WAY');const m=L.filter(a=>!ch.peer||a.nbr.dev.id===peerDev||a.nbr.ip===peerIp);ok=m.length>0;detail=ok?`OSPF ${m[0].state} with ${m[0].nbr.dev.name} on ${m[0].me.name}`:`no OSPF adjacency${ch.peer?` with ${N(ch.peer)}`:''}`;break;}
     case 'bgp':{const L=(C.bgpInfo.get(ch.device)??[]);const m=L.filter(x=>!ch.peer||x.peer===peerIp||owns(peerDev,x.peer));const e=m.find(x=>x.state==='Established');ok=!!e;detail=e?`BGP Established with ${e.peer}`:m.length?`BGP ${m[0].peer} ${m[0].state}`:'no such BGP neighbor';break;}
     case 'ldp':{const L=(C.vpn?.ldp.get(ch.device)??[]).filter(x=>!ch.peer||x.peer===peerDev||x.routerId===peerIp);const e=L.find(x=>x.state==='Oper');ok=!!e;detail=e?`LDP Oper with ${e.peerName} (${e.routerId})`:L[0]?.reason??'no LDP session';break;}
     case 'pim':{const L=(rt.pimNeighbors?.(b,ch.device)??[]).filter(x=>!ch.peer||x.neighbor===peerIp||owns(peerDev,x.neighbor));ok=L.length>0;detail=ok?`PIM neighbor ${L[0].neighbor} on ${L[0].iface}`:'no PIM neighbor';break;}
     case 'eigrp':{const res=C.eigrp;const L=[...(res?.values()??[])].flatMap(x=>((x as unknown as {neighbors?:Map<string,{ip:string;iface:string}[]>}).neighbors?.get(ch.device))??[]);const m=L.filter(x=>!ch.peer||x.ip===peerIp);ok=m.length>0;detail=ok?`EIGRP neighbor ${m[0].ip}`:'no EIGRP neighbor';break;}
     case 'hsrp':case 'vrrp':{const own=(C.ifs.get(ch.device)??[]).filter(i=>i.vip);ok=own.length>0||((at(b,ch.device)?.net?.svis&&Object.values(at(b,ch.device)!.net!.svis!).some(s=>s.standby&&Object.keys(s.standby).length)))===true;detail=own.length?`active for ${own.map(i=>i.ip).join(', ')}`:ok?'standby (configured, peer active)':'no first-hop redundancy group';break;}
     case 'lacp':{const L=C.channels.filter(x=>x.dev===ch.device);const u=L.find(x=>x.up);ok=!!u;detail=u?`Po${u.id} bundled`:L.length?`Po${L[0].id} down`:'no port-channel';break;}
     case 'stp':{ok=Object.keys(C.stpRes.rootBridge).length>0;detail=ok?`STP root(s) elected: ${[...new Set(Object.values(C.stpRes.rootBridge))].map(N).join(', ')}`:'no STP';break;}}
    r={id:ch.id,ok,detail};break;}
   case 'reach':{const ip=ipOf(ch.to);if(!ip){r={id:ch.id,ok:false,detail:`${N(ch.to)} has no address`};break;}rt.ping(b,ch.from,ip,{count:1,...(ch.vrf?{vrf:ch.vrf}:{})});const p=rt.ping(b,ch.from,ip,{count:2,...(ch.vrf?{vrf:ch.vrf}:{})});
    const last=[...p.events].reverse().find(e=>e.action==='drop');r={id:ch.id,ok:p.ok,detail:p.ok?`${N(ch.from)} reaches ${ip}`:last?`${at(b,last.device)?.name??last.device}: ${last.reason??'dropped'}`:p.output.slice(-1)[0]??'no reply'};break;}
   case 'routePresent':{const [pfx,len]=ch.prefix.split('/');const rib=ch.vrf?rt.vrfRoutes!(b,ch.device,ch.vrf):rt.routes(b,ch.device);const m=rib.filter(x=>x.prefix===pfx&&(len===undefined||maskLen(x.mask)===Number(len))&&(!ch.protocol||CODE[ch.protocol].test(x.code)));
    r={id:ch.id,ok:m.length>0,detail:m.length?`${m[0].code} ${m[0].prefix}/${maskLen(m[0].mask)}${m[0].nextHop?` via ${m[0].nextHop}`:''}${ch.vrf?` (VRF ${ch.vrf})`:''}`:`${N(ch.device)} has no ${ch.protocol?ch.protocol.toUpperCase()+' ':''}route to ${ch.prefix}${ch.vrf?` in VRF ${ch.vrf}`:''}`};break;}
   case 'labelPath':{const C=ctx();const v=C.vpn;const from=at(b,ch.from);const ip=ipOf(ch.to);if(!v||!from||!ip){r={id:ch.id,ok:false,detail:'no MPLS in this network'};break;}
    // walk the LSP: every LSR on the way must hold an LFIB entry until the penultimate hop pops
    const rib=(id:string)=>C.rib.get(id)??[];const first=lspTo(v,from,rib(from.id),ip);if(!first){r={id:ch.id,ok:false,detail:`${from.name} has no route to ${ip}`};break;}
    if(first.reason){r={id:ch.id,ok:false,detail:first.reason};break;}const hops=[`${from.name} push [${first.labels.join(', ')||'implicit-null'}]`];let cur=first.nextHop?C.links&&[...C.ifs.values()].flat().find(i=>i.ip===first.nextHop)?.dev:undefined;let lab=first.labels[0];let ok=true;
    for(let k=0;k<32&&cur&&lab!==undefined;k++){const e=v.lfib.get(cur.id)?.get(lab);if(!e){ok=false;hops.push(`${cur.name}: no LFIB entry for ${lab}`);break;}hops.push(`${cur.name} ${e.outLabel==='pop'?`pop ${lab}`:e.outLabel==='untagged'?`untagged ${lab}`:`swap ${lab}→${e.outLabel}`}`);if(e.kind==='vpn')break; /* reached the egress PE's VPN label */if(e.outLabel==='untagged'){ok=false;break;}if(e.outLabel==='pop'||e.outLabel==='aggregate')break;lab=e.outLabel;cur=[...C.ifs.values()].flat().find(i=>i.ip===e.nextHop)?.dev;}
    r={id:ch.id,ok,detail:hops.join(' → ')};break;}
   case 'authorized':{const C=ctx();let sw:Device|undefined,port:string|undefined;for(const l of C.links){if(l.a.dev.id===ch.host&&l.b.dev.kind==='switch'){sw=l.b.dev;port=l.b.port;}else if(l.b.dev.id===ch.host&&l.a.dev.kind==='switch'){sw=l.a.dev;port=l.a.port;}if(sw)break;}
    const s=sw?rt.authSessions?.(b,sw.id).find(x=>x.port===port):undefined;r={id:ch.id,ok:!!s&&(s.status==='authorized'||s.status==='force-authorized'),detail:s?`${s.status} (${s.method})${s.vlan!==undefined?` VLAN ${s.vlan}`:''} — ${s.reason}`:'the host is not on an authenticating port'};break;}
   case 'mcastReceives':{if(ch.source){const x=rt.mcastSend!(b,ch.source,ch.group);const ok=x.receivers.includes(ch.host);r={id:ch.id,ok,detail:ok?`${N(ch.host)} receives ${ch.group}`:x.missed.find(m=>m.host===ch.host)?.why??'not a member'};break;}
    const joined=((at(b,ch.host)?.net?.host as {igmpJoins?:string[]}|undefined)?.igmpJoins??[]).includes(ch.group);const iss=(rt.mcastIssues?.(b)??[]).filter(x=>x.group===ch.group);
    r={id:ch.id,ok:joined&&!iss.length,detail:!joined?`${N(ch.host)} has not joined ${ch.group}`:iss.length?iss[0].text:`${N(ch.host)} joined; (*,${ch.group}) reaches the RP`};break;}
   case 'bgpBest':{const [pfx,len]=ch.prefix.split('/');const t=rt.bgpTable!(b,ch.device,ch.vrf).find(x=>x.prefix===pfx&&(len===undefined||x.len===Number(len)));const best=t?.paths.find(p=>p.best);
    const viaIp=isIp(ch.via)?ch.via:undefined,viaAs=/^\d+$/.test(ch.via)?Number(ch.via):undefined,viaDev=!viaIp&&viaAs===undefined?ch.via:undefined;
    const owns=(ip?:string)=>!!ip&&!!viaDev&&(ctx().ifs.get(viaDev)??[]).some(i=>i.ip===ip);
    const ok=!!best&&(best.nextHop===viaIp||best.from===viaIp||(viaAs!==undefined&&best.asPath[0]===viaAs)||owns(best.nextHop)||owns(best.from));
    r={id:ch.id,ok,detail:best?`best via ${best.nextHop} [${best.asPath.join(' ')}] — ${best.reason}`:`no BGP path for ${ch.prefix}`};break;}}}
  catch(e){r={id:ch.id,ok:false,detail:`check failed: ${String((e as Error).message??e)}`};}
  cache!.set(key,r!);return r!;});}

// ------------------------------------------------------------------ explain path
export type PathStep={n:number;device:string;deviceName:string;layer:'L1'|'L2'|'L3'|'L4'|'ARP'|'NAT'|'MPLS'|'policy'|'service';text:string;port?:string;nextDevice?:string;ok:boolean};
const routeText=(r:RouteEntry)=>{const proto:Record<string,string>={C:'directly connected',L:'local',S:'static','S*':'static default',O:'OSPF',B:'BGP',D:'EIGRP',R:'RIP'};const p=proto[r.code]??proto[r.code.replace(/\s.*$/,'')]??(r.code.startsWith('O')?'OSPF':r.code);
 return `${r.code} ${r.prefix}/${maskLen(r.mask)} (${p}${r.code!=='C'&&r.code!=='L'?`, AD ${r.ad}, metric ${r.metric}`:''})${r.nextHop?` via ${r.nextHop}`:''}${r.iface?` out ${r.iface}`:''}`;};
export function explainPath(b:Board,from:string,to:string,opts:{vrf?:string}={},rt0?:NetRuntime):{ok:boolean;summary:string;steps:PathStep[]}{
 const rt=(rt0??createNetRuntime()) as ReturnType<typeof createNetRuntime>;const c=buildCtx(b);const src=at(b,from);if(!src)return {ok:false,summary:`unknown device ${from}`,steps:[]};
 const dst=isIp(to)?to:(()=>{const d=at(b,to);return d?(isHostDev(d)?hostAddressOf(d).ip:(c.ifs.get(d.id)??[]).find(i=>i.ip&&i.up)?.ip):undefined;})();if(!dst)return {ok:false,summary:`${to} has no address`,steps:[]};
 rt.ping(b,from,dst,{count:1,...(opts.vrf?{vrf:opts.vrf}:{})});const p=rt.ping(b,from,dst,{count:1,...(opts.vrf?{vrf:opts.vrf}:{})});
 const steps:PathStep[]=[];const N=(id:string)=>at(b,id)?.name??id;const push=(s:Omit<PathStep,'n'|'deviceName'>)=>steps.push({...s,n:steps.length+1,deviceName:N(s.device)});
 // host decision: same subnet → ARP the destination, else the default gateway
 if(isHostDev(src)){const a=hostAddressOf(src);if(a.ip&&a.mask){const local=sameNet(dst,a.ip,a.mask);push({device:src.id,layer:'L3',text:local?`${src.name} (${a.ip}/${maskLen(a.mask)}): ${dst} is on my subnet — send directly`:`${src.name} (${a.ip}/${maskLen(a.mask)}): ${dst} is off-subnet — send to my default gateway ${a.gateway??'(none!)'}`,ok:local||!!a.gateway});}}
 const reqEvents:SimEvent[]=[];for(const e of p.events){if(/echo reply/i.test(e.summary))break;reqEvents.push(e);} /* the request leg */
 const ingress=new Map<string,string>();let delivered=false;const toCpu=new Set<string>();const heldNat=new Map<string,string[]>(); /* an L3 device that took the frame to its own interface (SVI / routed port) routes it next */
 const macOf=(ip:string|undefined)=>ip?[...c.ifs.values()].flat().find(i=>i.ip===ip&&i.up&&i.mac)?.mac:undefined;
 const dotted=(m:string)=>{const h=m.toLowerCase().replace(/[^0-9a-f]/g,'');return `${h.slice(0,4)}.${h.slice(4,8)}.${h.slice(8,12)}`;};
 const pk=(e:SimEvent)=>{const m=/(\d+\.\d+\.\d+\.\d+) → (\d+\.\d+\.\d+\.\d+)/.exec(e.summary);return m?{s:m[1],d:m[2]}:undefined;};
 for(const e of reqEvents){const d=at(b,e.device);if(!d)continue;const np=e.nextDevice;const inP=ingress.get(d.id)??(e.action==='receive'||e.action==='drop'?e.fromPort:undefined);
  if(np&&e.toPort)ingress.set(np,e.toPort); /* the far end's ingress port */
  if(e.action==='receive'&&isRouterDev(d)&&!isHostDev(d)&&!/received$/.test(e.summary))toCpu.add(d.id);
  if(e.kind==='ARP'){push({device:d.id,layer:'ARP',text:`${d.name}: ${e.summary}`,port:e.fromPort,nextDevice:np,ok:e.action!=='drop'});continue;}
  if(/^MPLS/.test(e.summary)){push({device:d.id,layer:'MPLS',text:`${d.name}: ${e.summary}`,port:e.fromPort,ok:true});continue;}
  if(/^NAT|translat/i.test(e.summary)&&e.action!=='drop'){const L=heldNat.get(d.id)??[];L.push(`${d.name}: ${e.summary} (inside → outside: after the routing decision)`);heldNat.set(d.id,L);continue;}
  if(e.action==='drop'){push({device:d.id,layer:/ACL|access-list|denied|prohibited|policy|802\.1X/i.test(e.reason??'')?'policy':/VLAN|trunk|STP|blocked|native/i.test(e.reason??'')?'L2':/ARP/i.test(e.reason??'')?'ARP':/link|carrier|cable|down/i.test(e.reason??'')?'L1':'L3',text:`${d.name}: dropped${inP?` on ${ifName(d,inP)}`:''} — ${e.reason??e.summary}`,port:inP,ok:false});break;}
  if(e.action==='send'&&isHostDev(d)&&np){{const a=hostAddressOf(d);const nh=a.ip&&a.mask&&sameNet(dst,a.ip,a.mask)?dst:a.gateway;const m=macOf(nh);if(m)push({device:d.id,layer:'ARP',text:`${d.name}: ARP — who has ${nh}? → ${nh} is at ${dotted(m)} (cached afterwards; the frame's destination MAC)`,ok:true});}push({device:d.id,layer:'L1',text:`${d.name} sends the frame out ${ifName(d,e.fromPort!)} to ${N(np)} ${ifName(at(b,np)!,e.toPort!)}`,port:e.fromPort,nextDevice:np,ok:true});continue;}
  if(d.kind==='switch'&&e.action!=='send'&&np&&e.fromPort&&!toCpu.has(d.id)){const qi=inP?portProfile(d,inP):undefined,q=portProfile(d,e.fromPort);
   push({device:d.id,layer:'L2',text:`${d.name}: in ${inP?ifName(d,inP):'?'}${qi?.mode==='access'?` (access VLAN ${qi.vlan})`:qi?.mode==='trunk'?' (802.1Q trunk)':''}, ${e.action==='flood'?'flooded':'switched'} out ${ifName(d,e.fromPort)}${q.mode==='trunk'?' (802.1Q tagged)':q.mode==='access'?` (access VLAN ${q.vlan})`:''} to ${N(np)}`,port:e.fromPort,nextDevice:np,ok:true});continue;}
  if(isRouterDev(d)&&(e.action==='send'||toCpu.has(d.id))&&np){toCpu.delete(d.id);const x=pk(e);const own=c.ifs.get(d.id)??[];
   const inIf=inP?own.find(i=>i.port===inP&&i.kind!=='svi')??own.find(i=>i.kind==='svi'&&i.vlan!==undefined&&/\(to (Vlan\d+)\)/.exec(reqEvents.find(z=>z.device===d.id&&z.action==='receive')?.summary??'')?.[1]===i.name):undefined;
   const vrf=opts.vrf??inIf?.vrf;const r=lookupRoute(c,d,dst,x?.s??'',vrf);
   if(inIf){const a=aclCheck(inIf,'in',{src:x?.s??'',dst,proto:'icmp'});if(a.acl)push({device:d.id,layer:'policy',text:`${d.name}: access list ${a.acl} in on ${inIf.name} — ${a.permit?'permits':'denies'} the packet${a.seq!==undefined?` (line ${a.seq})`:''}`,ok:a.permit});}
   push({device:d.id,layer:'L3',text:`${d.name}: ${inIf?`arrived on ${inIf.name}${vrf?` (VRF ${vrf})`:''}; `:''}routing lookup for ${dst} → ${r?routeText(r):'(policy route)'}; TTL decremented; next ${N(np)}`,port:e.fromPort,nextDevice:np,ok:true});
   {const nh=r?(r.via??r.nextHop??dst):undefined;const m=macOf(nh);if(m&&!(r as {mpls?:unknown}|undefined)?.mpls)push({device:d.id,layer:'ARP',text:`${d.name}: next hop ${nh} is at ${dotted(m)} (ARP cache) — new Ethernet header, source MAC = its own interface`,ok:true});}
   const eg=own.find(i=>i.name===r?.iface);if(eg){const a=aclCheck(eg,'out',{src:x?.s??'',dst,proto:'icmp'});if(a.acl)push({device:d.id,layer:'policy',text:`${d.name}: access list ${a.acl} out on ${eg.name} — ${a.permit?'permits':'denies'}${a.seq!==undefined?` (line ${a.seq})`:''}`,ok:a.permit});}
   for(const t of heldNat.get(d.id)??[])push({device:d.id,layer:'NAT',text:t,ok:true});heldNat.delete(d.id);
   continue;}
  if(e.action==='receive'&&/received$/.test(e.summary)&&!delivered){delivered=true;push({device:d.id,layer:'L3',text:`${d.name}: delivered — ${dst} is its own address; it answers with an echo reply`,ok:true});}}
 // ingress ACLs at each router on the way (the events show permits only implicitly)
 const ok=p.ok;const last=steps[steps.length-1];
 const summary=ok?`${src.name} → ${dst}: ${steps.filter(s=>s.layer==='L3'&&/routing lookup/.test(s.text)).length} routed hop(s)${steps.some(s=>s.layer==='MPLS')?', across an MPLS core':''}${steps.some(s=>s.layer==='NAT')?', translated by NAT':''} — reply received`:`${src.name} → ${dst} fails at ${last?.deviceName??src.name}: ${last?.text.replace(/^[^:]+: /,'')??'no route'}`;
 if(!ok&&last?.ok)push({device:last.device,layer:'L3',text:`no reply: ${p.output.slice(-1)[0]??'request timed out'}`,ok:false});
 void ip2n;void (null as unknown as L3If);return {ok,summary,steps};}
void inferGoals;
