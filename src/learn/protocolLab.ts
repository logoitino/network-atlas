/* v40 Protocol Lab — "Which protocol and why?". Small hands-on scenarios (3–8 devices) with one goal each; the learner
   tries the options side by side on the same starting board and the engine measures every run: does it work, which path,
   how many config lines, how many routes learned, what happens after a failure (works? how fast — link-down and silent
   failure, from the engine's own timer model src/net/convergence.ts), and what it costs to scale. A verdict card explains
   why the recommended option fits the goal and when the others are the right answer; each scenario ends with a quiz.
   Pure: boards come from the exercise kit, configuration is typed through the real CLI (runLiveCli). */
import type {Board} from '../board.ts';
import {board,dev,host,wire,reach,patch,setHost} from '../exercises/kit.ts';
import {runLiveCli,initialCli} from '../manage.ts';
import {createNetRuntime,routesFor,stpFor} from '../net/engine.ts';
import {convergenceOf,type ConvItem} from '../net/convergence.ts';
import type {QuizQuestion} from './quiz.ts';
import type {LearnerLevel} from './levels.ts';
import type {WhyTopic} from './why.ts';

export type LabProto='static'|'floating-static'|'rip'|'ospf'|'isis'|'bfd'|'eigrp'|'ebgp'|'ibgp'|'none'|'hsrp'|'stp'|'lacp'|'routing'|'pbr'|'bgp-policy'|'nac'|'multicast'|'lb'|'vpn';
export type LabOption={id:string;label:string;proto:LabProto;/** CLI per device (typed in order, privileged, inside configure terminal) */cli:Record<string,string[]>;/** board edits that are not CLI (host gateway) */prep?:(b:Board)=>Board;
 /** how config grows when the network grows — shown in the comparison */scale:string;topic?:WhyTopic;
 /** the configuration a board-level `prep` stands for, per device (counted as config lines and shown as the option's config) */equiv?:Record<string,string[]>|(()=>Record<string,string[]>)};
export type LabFailure={label:string;apply:(b:Board)=>Board;/** 'link' = a cable cut (the routers see link-down); 'node' = a device dies (neighbours notice by timers) */kind:'link'|'node'};
export type LabScenario={id:string;title:string;goal:string;story:Record<LearnerLevel,string>;devices:number;setup:()=>Board;probes:{from:string;to:string;label:string}[];failure?:LabFailure;
 options:LabOption[];recommended:string;verdict:Record<LearnerLevel,string>;whenOthers:Record<string,string>;quiz:QuizQuestion[];/** an extra measured column (capacity, delay, ECMP paths …) */extra?:(b:Board)=>{label:string;value:string};
 /** projected numbers at a bigger size (DC fabric) */project?:{label:string;rows:{option:string;value:string}[]};
 /** extra goal the run must meet besides the probes (a path, who must be kept out …): fails with its reason */must?:(b:Board)=>{ok:boolean;why:string};
 /** a scenario-specific route count instead of "routes learned" (e.g. routes on the P router) */learnedOf?:{label:string;count:(b:Board)=>number}};
export type LabResult={option:string;label:string;proto:LabProto;works:boolean;failed:string[];path:string[];lines:number;learned:number;errors:string[];
 after?:{works:boolean;path:string[];linkDown:string;silent:string};extra?:{label:string;value:string};scale:string};

const P30='255.255.255.252',M24='255.255.255.0';
const R=(id:string,name:string,x:number,y:number,ifaces:Record<string,{ip:string;mask?:string}>,o={})=>dev(id,'router',name,x,y,{net:{ifaces:Object.fromEntries(Object.entries(ifaces).map(([p,v])=>[p,{ip:v.ip,mask:v.mask??P30}]))},...o});
const cat6='cat6-ethernet' as const;
/** Type configuration lines at a device (privileged, inside configure terminal); returns the board and any refused lines. */
export function typeAt(b:Board,id:string,lines:string[]):{board:Board;errors:string[]}{
 let s=initialCli;const errors:string[]=[];const rt=createNetRuntime();
 for(const l of ['configure terminal',...lines,'end']){const r=runLiveCli(b,id,s,l,rt);b=r.board;s=r.session;if(/% ?(Invalid|Incomplete|Ambiguous|Unknown)/i.test(r.output))errors.push(`${id}: ${l.trim()} → ${r.output.trim().split('\n')[0]}`);}
 return {board:b,errors};
}
export function applyOption(b:Board,o:LabOption):{board:Board;errors:string[];lines:number}{
 let bb=o.prep?o.prep(b):b;const errors:string[]=[];let lines=0;
 for(const [id,ls] of Object.entries(o.cli)){const r=typeAt(bb,id,ls);bb=r.board;errors.push(...r.errors);lines+=ls.filter(l=>l.trim()&&!/^(exit|!)$/.test(l.trim())).length;}
 const eq=typeof o.equiv==='function'?o.equiv():o.equiv;for(const ls of Object.values(eq??{}))lines+=ls.filter(l=>l.trim()&&!/^(exit|!|end)$/.test(l.trim())).length;
 return {board:bb,errors,lines};
}
/** The configuration an option stands for (typed CLI plus what its board change represents), per device. */
export const optionConfig=(o:LabOption):Record<string,string[]>=>{const eq=typeof o.equiv==='function'?o.equiv():o.equiv;const out:Record<string,string[]>={...o.cli};for(const [k,v] of Object.entries(eq??{}))out[k]=[...(out[k]??[]),...v];return out;};
/** Routers an echo request crosses (device names, in order). */
export function pathOf(b:Board,from:string,ip:string):string[]{
 try{const r=createNetRuntime().ping(b,from,ip,{count:2}) as {events?:{device:string;kind?:string;summary?:string}[]};const out:string[]=[];
  for(const e of r.events??[]){if(e.kind!=='ICMP'||!/echo request/i.test(e.summary??''))continue;const d=b.devices.find(x=>x.id===e.device);if(!d||!(d.kind==='router'||d.kind==='firewall'||(d.kind==='switch'&&d.net?.ipRouting)))continue;
   if(out.at(-1)===d.name)continue;if(out.includes(d.name))break;out.push(d.name);}
  return out;}catch{return [];}
}
const LEARNED=new Set(['O','R','D','B','D EX','O E2','O E1','O N2','R*','D*','i','i L1','i L2','i*L1']);
const learnedRoutes=(b:Board)=>b.devices.filter(d=>d.kind==='router'||d.net?.ipRouting).reduce((n,d)=>n+routesFor(b,d.id).filter(r=>LEARNED.has(r.code)).length,0);
const fmtMs=(ms:number)=>ms<1000?`${ms} ms`:`${Math.round(ms/100)/10} s`;
/** Failover after `failure` for an option: link-down and silent-failure times from the engine's timer model. */
function timing(o:LabOption,b:Board,f:LabFailure,worksAfter:boolean):{linkDown:string;silent:string}{
 const kinds:Record<string,ConvItem['kind'][]>={ospf:['ospf'],isis:['isis'],bfd:['ospf','isis','bgp'],eigrp:['eigrp'],rip:['rip'],ebgp:['bgp'],ibgp:['bgp'],hsrp:['hsrp','vrrp']};
 const items=(()=>{try{return convergenceOf(b);}catch{return [];}})().filter(x=>(kinds[o.proto]??[]).includes(x.kind));const silentMs=items.length?Math.max(...items.map(x=>x.failoverMs)):undefined;
 if(!worksAfter)return {linkDown:'never — until someone reconfigures it',silent:'never'};
 switch(o.proto){
  case 'static':case 'routing':case 'pbr':return {linkDown:'only if a backup route exists',silent:'never — a static route cannot see a fault beyond the cable'};
  case 'floating-static':return {linkDown:'< 1 s (the primary leaves with the interface)',silent:'never — the link stays up, so the primary stays installed (add IP SLA tracking)'};
  case 'rip':return {linkDown:'≤ 30 s (next periodic update)',silent:silentMs?fmtMs(silentMs)+' (routes age out)':'up to 240 s'};
  case 'ospf':return {linkDown:'< 1 s (link-down + SPF)',silent:silentMs?fmtMs(silentMs)+' (dead interval)':'40 s'};
  case 'isis':return {linkDown:'< 1 s (link-down + PRC/SPF)',silent:silentMs?fmtMs(silentMs)+' (IIH holdtime)':'30 s'};
  case 'bfd':return {linkDown:'< 200 ms (BFD + SPF)',silent:silentMs?fmtMs(silentMs)+' (BFD 50 ms × 3)':'200 ms'};
  case 'lb':return {linkDown:'< 3 s (active HTTP monitor)',silent:'< 3 s (HTTP health monitor marks dead pool member offline)'};
  case 'vpn':return {linkDown:'< 1 s (tunnel reroute)',silent:'10–30 s (IKE DPD)'};
  case 'eigrp':return {linkDown:'< 1 s (feasible successor)',silent:silentMs?fmtMs(silentMs)+' (hold time)':'15 s'};
  case 'ebgp':case 'ibgp':return {linkDown:'< 1 s (directly connected session drops)',silent:silentMs?fmtMs(silentMs)+' (hold time; BFD makes it < 1 s)':'180 s'};
  case 'hsrp':return {linkDown:silentMs?fmtMs(silentMs)+' (hold time)':'10 s',silent:silentMs?fmtMs(silentMs):'10 s'};
  case 'none':return {linkDown:'never',silent:'never'};
  case 'lacp':return {linkDown:'< 1 s (member removed from the bundle)',silent:'3 s with LACP fast rate (90 s slow)'};
  case 'stp':{const rapid=b.devices.some(d=>/rapid/.test(String((d.net?.stp as {mode?:string}|undefined)?.mode??'')));return rapid?{linkDown:'< 2 s (RSTP)',silent:'≈ 6 s (3 missed hellos)'}:{linkDown:'30 s (listening 15 s + learning 15 s)',silent:'50 s (max age 20 s + 30 s)'};}
 }
 return {linkDown:'—',silent:'—'};
}
/** Run one option on a fresh copy of the scenario and measure it. */
export function runOption(s:LabScenario,optionId:string):LabResult{
 const o=s.options.find(x=>x.id===optionId);if(!o)throw new Error(`Unknown option ${optionId}`);
 const a=applyOption(s.setup(),o),b=a.board;
 const failed=s.probes.filter(p=>!reach(b,p.from,p.to)).map(p=>p.label);if(s.must){const m=s.must(b);if(!m.ok)failed.push(m.why);}
 const res:LabResult={option:o.id,label:o.label,proto:o.proto,works:!failed.length,failed,path:pathOf(b,s.probes[0].from,s.probes[0].to),lines:a.lines,learned:s.learnedOf?s.learnedOf.count(b):learnedRoutes(b),errors:a.errors,scale:o.scale,...(s.extra?{extra:s.extra(b)}:{})};
 if(s.failure){const fb=s.failure.apply(b);const ok=s.probes.every(p=>reach(fb,p.from,p.to))&&(!s.must||s.must(fb).ok);res.after={works:ok,path:pathOf(fb,s.probes[0].from,s.probes[0].to),...timing(o,b,s.failure,ok)};}
 return res;
}
export function compare(s:LabScenario):LabResult[]{return s.options.map(o=>runOption(s,o.id));}
/** The verdict card: recommended option, why (at the learner's depth), when the others fit, plus the measured evidence. */
export function verdict(s:LabScenario,results:LabResult[],level:LearnerLevel='beginner'){
 const rec=results.find(r=>r.option===s.recommended);
 const evidence=rec?[rec.works?'works':'does not work',rec.after?`after "${s.failure!.label}": ${rec.after.works?`still works (link-down ${rec.after.linkDown})`:'broken'}`:'',`${rec.lines} config lines`].filter(Boolean).join(' · '):'';
 return {recommended:s.options.find(o=>o.id===s.recommended)!.label,why:s.verdict[level],evidence,whenOthers:s.options.filter(o=>o.id!==s.recommended).map(o=>({label:o.label,when:s.whenOthers[o.id]??''}))};
}

// ================================================================ scenarios
const rLan=(n:number)=>`10.${n}.0.1`;
// 1 ── two offices
const twoOffices:LabScenario={id:'two-offices',title:'Two offices must reach each other',goal:'PC1 (office 1) reaches PC2 (office 2) over one link between the routers.',devices:4,
 story:{beginner:'Two offices, one cable between their routers. Each router only knows its own office — how do we tell them about the other one?',intermediate:'Two stub sites joined by one point-to-point link: the routers need a route to the remote LAN.',expert:'Two stub networks, a single path: compare manual routes with a dynamic protocol where nothing can fail over anyway.'},
 setup:()=>board([R('r1','R1',300,240,{Cu1:{ip:'10.0.12.1'},Cu2:{ip:rLan(1),mask:M24}}),R('r2','R2',800,240,{Cu1:{ip:'10.0.12.2'},Cu2:{ip:rLan(2),mask:M24}}),
  host('pc1','PC1',200,440,'10.1.0.10',M24,rLan(1)),host('pc2','PC2',900,440,'10.2.0.10',M24,rLan(2))],
  [wire('l12','r1','Cu1','r2','Cu1',cat6),wire('p1','pc1','Cu1','r1','Cu2',cat6),wire('p2','pc2','Cu1','r2','Cu2',cat6)]),
 probes:[{from:'pc1',to:'10.2.0.10',label:'PC1 → PC2'}],
 options:[
  {id:'static',label:'Static routes',proto:'static',topic:'static-route',scale:'+1 line on every router for every new network',cli:{r1:['ip route 10.2.0.0 255.255.255.0 10.0.12.2'],r2:['ip route 10.1.0.0 255.255.255.0 10.0.12.1']}},
  {id:'rip',label:'RIP v2',proto:'rip',topic:'rip',scale:'+1 network line per new subnet on its router; slow, hop-count only',cli:{r1:['router rip','version 2','no auto-summary','network 10.0.0.0'],r2:['router rip','version 2','no auto-summary','network 10.0.0.0']}},
  {id:'ospf',label:'OSPF',proto:'ospf',topic:'ospf',scale:'0 lines elsewhere when a site adds a subnet inside 10.0.0.0/8',cli:{r1:['router ospf 1','router-id 1.1.1.1','network 10.0.0.0 0.255.255.255 area 0'],r2:['router ospf 1','router-id 2.2.2.2','network 10.0.0.0 0.255.255.255 area 0']}},
 ],
 recommended:'static',
 verdict:{beginner:'With just two offices and one cable, two hand-written routes are the simplest thing that works — there is no other path to find.',
  intermediate:'Static routes: two lines, no protocol traffic, nothing to secure. A dynamic protocol adds nothing when there is a single path and only two networks.',
  expert:'Single path, two prefixes: statics win on simplicity and determinism. Move to an IGP once there are alternate paths or more than a handful of prefixes to maintain.'},
 whenOthers:{rip:'Only on tiny legacy networks — it works, but it is slow and blind to link speed.',ospf:'As soon as a third site or a second path appears: it learns new subnets and reroutes by itself.'},
 quiz:[{q:'Two offices, one link between them. Why are static routes enough?',choices:['Statics are faster than OSPF','There is only one path and two networks, so nothing needs to be discovered or rerouted','OSPF does not work on two routers'],answer:1,explain:'A routing protocol earns its keep when there are paths to choose or many networks to learn.'},
  {q:'Office 2 adds a new subnet. With static routes, what changes?',choices:['Nothing','A route must be added on R1 by hand','R2 tells R1 automatically'],answer:1,explain:'Statics never learn — each new network is a manual change on every other router.'}]};

// 2 ── branch must survive a link failure
const triangle=()=>board([R('r1','R1',300,200,{Cu1:{ip:'10.0.13.1'},Cu2:{ip:'10.0.12.1'},Cu3:{ip:rLan(1),mask:M24}}),R('r2','R2',600,420,{Cu1:{ip:'10.0.12.2'},Cu2:{ip:'10.0.23.1'}}),
  R('r3','R3',900,200,{Cu1:{ip:'10.0.13.2'},Cu2:{ip:'10.0.23.2'},Cu3:{ip:rLan(3),mask:M24}}),host('pc1','PC1',150,420,'10.1.0.10',M24,rLan(1)),host('pc3','PC3',1050,420,'10.3.0.10',M24,rLan(3))],
 [wire('l13','r1','Cu1','r3','Cu1',cat6),wire('l12','r1','Cu2','r2','Cu1',cat6),wire('l23','r2','Cu2','r3','Cu2',cat6),wire('p1','pc1','Cu1','r1','Cu3',cat6),wire('p3','pc3','Cu1','r3','Cu3',cat6)]);
const cutCable=(id:string)=>(b:Board):Board=>({...b,cables:b.cables.filter(c=>c.id!==id)});
const branch:LabScenario={id:'branch-failover',title:'A branch must survive a link failure',goal:'PC1 keeps reaching PC3 when the direct R1–R3 link is cut (the R2 path is the backup).',devices:5,
 story:{beginner:'There is a short road and a long road between two offices. When the short road is closed, will traffic find the long one by itself?',intermediate:'A triangle: primary direct link, backup via R2. Compare how each option reacts when the primary fails.',expert:'Triangle with an asymmetric cost backup: compare static, floating static, RIP, OSPF and EIGRP on link-down and silent-failure detection.'},
 setup:triangle,probes:[{from:'pc1',to:'10.3.0.10',label:'PC1 → PC3'}],failure:{label:'cut the R1–R3 link',kind:'link',apply:cutCable('l13')},
 options:[
  {id:'static',label:'Static routes (direct link only)',proto:'static',topic:'static-route',scale:'every path is a manual route; no failover',cli:{r1:['ip route 10.3.0.0 255.255.255.0 10.0.13.2'],r3:['ip route 10.1.0.0 255.255.255.0 10.0.13.1']}},
  {id:'floating',label:'Static + floating backup',proto:'floating-static',topic:'floating-static',scale:'two routes per destination per router (plus the backup router); grows fast',cli:{r1:['ip route 10.3.0.0 255.255.255.0 10.0.13.2','ip route 10.3.0.0 255.255.255.0 10.0.12.2 10'],r2:['ip route 10.1.0.0 255.255.255.0 10.0.12.1','ip route 10.3.0.0 255.255.255.0 10.0.23.2'],r3:['ip route 10.1.0.0 255.255.255.0 10.0.13.1','ip route 10.1.0.0 255.255.255.0 10.0.23.1 10']}},
  {id:'rip',label:'RIP v2',proto:'rip',topic:'rip',scale:'one network statement per router; minutes to recover from silent faults',cli:Object.fromEntries(['r1','r2','r3'].map(r=>[r,['router rip','version 2','no auto-summary','network 10.0.0.0']]))},
  {id:'ospf',label:'OSPF',proto:'ospf',topic:'ospf',scale:'one network statement per router; reroutes in under a second on link-down',cli:Object.fromEntries(['r1','r2','r3'].map((r,i)=>[r,['router ospf 1',`router-id ${i+1}.${i+1}.${i+1}.${i+1}`,'network 10.0.0.0 0.255.255.255 area 0']]))},
  {id:'eigrp',label:'EIGRP',proto:'eigrp',topic:'eigrp',scale:'one network statement per router; Cisco only',cli:Object.fromEntries(['r1','r2','r3'].map(r=>[r,['router eigrp 100','network 10.0.0.0 0.255.255.255','no auto-summary']]))},
 ],
 recommended:'ospf',
 verdict:{beginner:'OSPF routers share a map of every road, so when the short road closes they pick the long one in under a second — nobody has to do anything.',
  intermediate:'OSPF learns both paths, prefers the direct link by cost, and reroutes on link-down in well under a second; it is an open standard, so it works across vendors.',
  expert:'OSPF: sub-second on link-down (SPF throttle 50 ms), 40 s dead interval on silent failures unless you add BFD; EIGRP matches it with a feasible successor but is Cisco-only; floating statics only cover local link-down.'},
 whenOthers:{static:'Never for a site that needs to survive failures — it has no second path.',floating:'Small, stable sites with one backup and no silent-failure risk (or with IP SLA tracking).',rip:'Legacy only: it does reroute, but slowly.',eigrp:'All-Cisco networks that want instant failover via feasible successors.'},
 quiz:[{q:'Why does the floating static route fail over on a cable cut but not on a provider fault behind a media converter?',choices:['Floating routes only work on Cisco','The primary route stays installed while its interface stays up','The backup has a lower distance'],answer:1,explain:'Without tracking, a static route only disappears when its interface goes down.'},
  {q:'OSPF and EIGRP both reroute in under a second here. Why pick OSPF?',choices:['It needs fewer lines','It is an open standard that every vendor runs','It never needs tuning'],answer:1,explain:'EIGRP is effectively Cisco-only; OSPF lets you mix vendors.'}]};

// 3 ── two ISPs
const isps=()=>board([R('e','EDGE',600,260,{Cu1:{ip:'198.51.100.2'},Cu2:{ip:'203.0.113.2'},Cu3:{ip:rLan(1),mask:M24}}),
  R('i1','ISP-1',300,80,{Cu1:{ip:'198.51.100.1'}},{net:{ifaces:{Cu1:{ip:'198.51.100.1',mask:P30}},loopbacks:{'0':{ip:'8.8.8.8',mask:'255.255.255.255'}}}}),
  R('i2','ISP-2',900,80,{Cu1:{ip:'203.0.113.1'}},{net:{ifaces:{Cu1:{ip:'203.0.113.1',mask:P30}},loopbacks:{'0':{ip:'8.8.8.8',mask:'255.255.255.255'}}}}),
  host('pc1','PC1',600,460,'10.1.0.10',M24,rLan(1))],
 [wire('w1','e','Cu1','i1','Cu1',cat6),wire('w2','e','Cu2','i2','Cu1',cat6),wire('p1','pc1','Cu1','e','Cu3',cat6)]);
const twoIsps:LabScenario={id:'two-isps',title:'Connect to two ISPs',goal:'PC1 reaches the internet (8.8.8.8) and keeps it when ISP-1 fails; the providers must know how to reach your network.',devices:4,
 story:{beginner:'Two internet providers for safety. How does the router know which one to use, and how do the providers know where you are?',intermediate:'Dual-homed edge: outbound default routes, inbound reachability of your prefix, and failover.',expert:'Multihoming without and with BGP: statics need the providers to route your block; eBGP announces it yourself and gives you inbound/outbound policy.'},
 setup:isps,probes:[{from:'pc1',to:'8.8.8.8',label:'PC1 → 8.8.8.8'}],failure:{label:'cut the link to ISP-1',kind:'link',apply:cutCable('w1')},
 options:[
  {id:'floating',label:'Default + floating default',proto:'floating-static',topic:'floating-static',scale:'each provider must also add a static route to your network (a ticket per change)',
   cli:{e:['ip route 0.0.0.0 0.0.0.0 198.51.100.1','ip route 0.0.0.0 0.0.0.0 203.0.113.1 10'],i1:['ip route 10.1.0.0 255.255.255.0 198.51.100.2'],i2:['ip route 10.1.0.0 255.255.255.0 203.0.113.2']}},
  {id:'ebgp',label:'eBGP to both ISPs',proto:'ebgp',topic:'bgp',scale:'announce new prefixes yourself; per-provider policy (prepend, local-pref)',
   cli:{e:['router bgp 65001','neighbor 198.51.100.1 remote-as 64501','neighbor 203.0.113.1 remote-as 64502','network 10.1.0.0 mask 255.255.255.0'],
    i1:['router bgp 64501','neighbor 198.51.100.2 remote-as 65001','network 8.8.8.8 mask 255.255.255.255'],i2:['router bgp 64502','neighbor 203.0.113.2 remote-as 65001','network 8.8.8.8 mask 255.255.255.255']}},
 ],
 recommended:'ebgp',
 verdict:{beginner:'With BGP your router tells both providers "my network is here", and hears from them where the internet is — if one provider disappears, the other path is already known.',
  intermediate:'eBGP announces your prefix to both providers (inbound reachability without tickets), learns their routes, and withdraws a dead path on its own; policy decides which provider is primary.',
  expert:'eBGP with provider-independent space gives inbound control (AS-path prepend, communities) and outbound policy (local-pref); BFD cuts the 180 s hold time for silent failures; always filter what you announce.'},
 whenOthers:{floating:'Small sites on provider-assigned addresses with NAT behind each circuit — cheap, but inbound traffic and silent faults are out of your control.'},
 quiz:[{q:'With static defaults to two ISPs, what must each ISP do for return traffic to reach you?',choices:['Nothing','Configure a static route to your network on their side','Run OSPF with you'],answer:1,explain:'Without BGP, the provider has to route your block to you by hand — or you NAT behind each provider\'s address.'},
  {q:'Which BGP attribute is the usual way to prefer one provider for outbound traffic?',choices:['MED','Local preference','Weight on the provider router'],answer:1,explain:'Local-pref is set inside your AS and decides your outbound exit.'}]};

// 4 ── a campus of 40 subnets
const ring=()=>{const pos=[[300,160],[900,160],[900,460],[300,460]];
 const ifs=(n:number)=>{const l=(n+3)%4,r=n;return {Cu1:{ip:`10.255.${r}.1`},Cu2:{ip:`10.255.${l}.2`}};};
 const d=[0,1,2,3].map(n=>R(`r${n+1}`,`R${n+1}`,pos[n][0],pos[n][1],ifs(n),{net:{ifaces:Object.fromEntries(Object.entries(ifs(n)).map(([p,v])=>[p,{ip:v.ip,mask:P30}])),loopbacks:Object.fromEntries(Array.from({length:10},(_,k)=>[String(k),{ip:`10.${n+1}${k}.0.1`,mask:M24}]))}}));
 return board(d,[0,1,2,3].map(n=>wire(`l${n}`,`r${n+1}`,'Cu1',`r${(n+1)%4+1}`,'Cu2',cat6)));};
const staticRing=():Record<string,string[]>=>Object.fromEntries([0,1,2,3].map(n=>[`r${n+1}`,[...[0,1,2,3].filter(m=>m!==n).flatMap(m=>Array.from({length:10},(_,k)=>`ip route 10.${m+1}${k}.0.0 255.255.255.0 10.255.${n}.2`)),
  ...[0,1,2,3].filter(m=>m!==n&&m!==(n+3)%4).map(m=>`ip route 10.255.${m}.0 255.255.255.252 10.255.${n}.2`)]]));
const campus40:LabScenario={id:'campus-40',title:'A campus of 40 subnets',goal:'Every router reaches all 40 subnets (10 per building), and keeps reaching them when one ring link fails.',devices:4,
 story:{beginner:'Four buildings, ten networks each. Writing every route by hand means a lot of typing — and what happens when a link breaks?',intermediate:'A four-router ring with 40 prefixes: measure the config effort of statics vs a link-state protocol, and the failover.',expert:'Config scales O(routers × prefixes) with statics vs O(routers) with an IGP; summarisation per building keeps the LSDB and routing tables small.'},
 setup:ring,probes:[{from:'r1',to:'10.30.0.1',label:'R1 → building 3 subnet'},{from:'r1',to:'10.49.0.1',label:'R1 → building 4 subnet'}],failure:{label:'cut the R1–R2 link',kind:'link',apply:cutCable('l0')},
 options:[
  {id:'static',label:'Static routes',proto:'static',topic:'static-route',scale:'32 routes per router here (30 subnets + 2 transit links); 99+ per router at 100 subnets — every new subnet touches every router',cli:staticRing()},
  {id:'ospf',label:'OSPF (one network line)',proto:'ospf',topic:'ospf',scale:'unchanged when a building adds subnets; summarise per building as it grows',cli:Object.fromEntries([0,1,2,3].map(n=>[`r${n+1}`,['router ospf 1',`router-id ${n+1}.${n+1}.${n+1}.${n+1}`,'network 10.0.0.0 0.255.255.255 area 0']]))},
 ],
 recommended:'ospf',
 verdict:{beginner:'OSPF needs three lines per router instead of thirty, finds every network by itself, and goes the other way round the ring when a link breaks.',
  intermediate:'Compare the line counts: statics grow with every subnet on every router, and they never reroute. OSPF advertises the loopbacks and reconverges round the ring on link-down.',
  expert:'With 40 prefixes, statics are an operational liability (O(n²) changes, no failover); OSPF with per-building summarisation (area border ranges) keeps LSAs and RIB size bounded as subnets grow.'},
 whenOthers:{static:'A stub building with one uplink: a default route toward the core is enough.'},
 quiz:[{q:'How many static routes would R1 need if each building had 25 subnets?',choices:['25','75','100'],answer:1,explain:'Three other buildings × 25 subnets = 75 routes — on every router.'},
  {q:'What keeps OSPF small in a large campus?',choices:['More routers','Areas and summarisation','Longer hello timers'],answer:1,explain:'Summarising each building at the area border hides its internal subnets from the rest of the campus.'}]};

// 5 ── a DC fabric (small, measured) + projection to 100 leaves
const fabric=()=>{const sp=[{id:'s1',x:400},{id:'s2',x:800}],lf=[{id:'l1',x:200},{id:'l2',x:470},{id:'l3',x:730},{id:'l4',x:1000}];
 const d=[...sp.map((s,i)=>R(s.id,`SPINE-${i+1}`,s.x,120,Object.fromEntries(lf.map((_,j)=>[`Cu${j+1}`,{ip:`10.${i+1}.${j+1}.1`}])))),
  ...lf.map((l,j)=>R(l.id,`LEAF-${j+1}`,l.x,380,{Cu1:{ip:`10.1.${j+1}.2`},Cu2:{ip:`10.2.${j+1}.2`},Cu3:{ip:`172.16.${j+1}.1`,mask:M24}})),
  ...lf.map((l,j)=>dev(`srv${j+1}`,'server',`SRV-${j+1}`,l.x,540,{net:{host:{mode:'static',ip:`172.16.${j+1}.10`,mask:M24,gateway:`172.16.${j+1}.1`}}}))];
 return board(d,[...sp.flatMap((s,i)=>lf.map((l,j)=>wire(`${s.id}${l.id}`,s.id,`Cu${j+1}`,l.id,`Cu${i+1}`,cat6))),...lf.map((l,j)=>wire(`h${j+1}`,`srv${j+1}`,'Cu1',l.id,'Cu3',cat6))]);};
const fabricBgp=():Record<string,string[]>=>({
 ...Object.fromEntries([1,2].map(i=>[`s${i}`,['router bgp 65000',`bgp router-id ${i}.${i}.${i}.${i}`,...[1,2,3,4].map(j=>`neighbor 10.${i}.${j}.2 remote-as ${65100+j}`),'maximum-paths 4']])),
 ...Object.fromEntries([1,2,3,4].map(j=>[`l${j}`,['router bgp '+(65100+j),`bgp router-id 10.0.0.${j}`,`neighbor 10.1.${j}.1 remote-as 65000`,`neighbor 10.2.${j}.1 remote-as 65000`,`network 172.16.${j}.0 mask 255.255.255.0`,'maximum-paths 4']]))});
const fabricOspf=():Record<string,string[]>=>Object.fromEntries([...[1,2].map(i=>`s${i}`),...[1,2,3,4].map(j=>`l${j}`)].map((r,k)=>[r,['router ospf 1',`router-id 10.0.1.${k+1}`,'network 0.0.0.0 255.255.255.255 area 0']]));
const ecmpPaths=(b:Board)=>{const r=routesFor(b,'l1').filter(x=>x.prefix.startsWith('172.16.4.'));return {label:'Paths LEAF-1 → LEAF-4',value:`${r.length} equal-cost`};};
const dcFabric:LabScenario={id:'dc-fabric',title:'A data-center fabric with 100 leaves',goal:'Every leaf reaches every other leaf over both spines (ECMP) — measured on 2 spines × 4 leaves, projected to 100 leaves.',devices:10,
 story:{beginner:'Big data centers have hundreds of racks. Each rack switch (leaf) connects to every spine. Which protocol keeps that simple when it grows?',intermediate:'Leaf–spine with ECMP: compare a single OSPF area with eBGP (one AS per leaf) — both work here, the difference is at scale.',expert:'RFC 7938: eBGP per leaf gives small failure domains, simple policy and no flooding domain; a flat OSPF area floods every link change to every router and runs SPF everywhere.'},
 setup:fabric,probes:[{from:'srv1',to:'172.16.4.10',label:'SRV-1 (LEAF-1) → SRV-4 (LEAF-4)'}],failure:{label:'cut SPINE-1 – LEAF-4',kind:'link',apply:cutCable('s1l4')},extra:ecmpPaths,
 options:[
  {id:'ospf',label:'OSPF, one area',proto:'ospf',topic:'ospf',scale:'every leaf link is an LSA flooded to all routers; each flap runs SPF on every router',cli:fabricOspf()},
  {id:'ebgp',label:'eBGP, one AS per leaf',proto:'ebgp',topic:'bgp',scale:'2 sessions per leaf; a flap only changes paths through that link',cli:fabricBgp()},
 ],
 recommended:'ebgp',
 verdict:{beginner:'Both work on six switches. At 100 racks, BGP keeps each rack\'s news to itself, while OSPF tells every switch about every cable change.',
  intermediate:'Both give two equal-cost paths and fast failover here. At 100 leaves, OSPF floods every link-state change to ~100 routers and recomputes SPF everywhere; eBGP only sends path updates for affected prefixes.',
  expert:'eBGP-only fabrics (RFC 7938): per-leaf ASNs prevent path hunting, allowas/AS-path filtering is simple, BFD gives sub-second failover, and the control plane scales with sessions, not with the LSDB.'},
 whenOthers:{ospf:'Small fabrics (a few leaves) or as the underlay for an EVPN overlay where operators already run OSPF.'},
 project:{label:'Projected at 2 spines × 100 leaves',rows:[{option:'OSPF, one area',value:'≈ 300 LSAs in every router\'s database; one link flap → SPF on all 102 routers'},{option:'eBGP, one AS per leaf',value:'200 sessions; one link flap → updates for that leaf\'s prefixes only'}]},
 quiz:[{q:'Why do large DC fabrics prefer eBGP over a single OSPF area?',choices:['BGP is faster on every link','Failures stay local and nothing floods the whole fabric','OSPF cannot do ECMP'],answer:1,explain:'Link-state flooding and SPF everywhere is what does not scale; both do ECMP.'},
  {q:'What gives each leaf its own failure domain in an eBGP fabric?',choices:['A private ASN per leaf','One OSPF area per leaf','Static routes'],answer:0,explain:'Per-leaf ASNs make each leaf an independent BGP speaker (RFC 7938).'}]};

// 6 ── gateway redundancy: HSRP vs none
const gw=()=>board([dev('sw','switch','SW1',600,420),R('r1','R1',400,240,{Cu1:{ip:'10.0.10.2',mask:M24},Cu2:{ip:'10.0.1.2'}}),R('r2','R2',800,240,{Cu1:{ip:'10.0.10.3',mask:M24},Cu2:{ip:'10.0.2.2'}}),
  R('isp','ISP',600,60,{Cu1:{ip:'10.0.1.1'},Cu2:{ip:'10.0.2.1'}},{net:{ifaces:{Cu1:{ip:'10.0.1.1',mask:P30},Cu2:{ip:'10.0.2.1',mask:P30}},loopbacks:{'0':{ip:'8.8.8.8',mask:'255.255.255.255'}},routes:[{prefix:'10.0.10.0',mask:M24,nextHop:'10.0.1.2'},{prefix:'10.0.10.0',mask:M24,nextHop:'10.0.2.2',ad:5}]}}),
  host('pc1','PC1',600,560,'10.0.10.11',M24,'10.0.10.2')],
 [wire('a','r1','Cu1','sw','Cu1',cat6),wire('b','r2','Cu1','sw','Cu2',cat6),wire('p','pc1','Cu1','sw','Cu3',cat6),wire('u1','r1','Cu2','isp','Cu1',cat6),wire('u2','r2','Cu2','isp','Cu2',cat6)]);
const defaults={r1:['ip route 0.0.0.0 0.0.0.0 10.0.1.1'],r2:['ip route 0.0.0.0 0.0.0.0 10.0.2.1']};
const gateway:LabScenario={id:'gateway',title:'Keep the gateway when a router dies',goal:'PC1 keeps reaching 8.8.8.8 when R1 loses power.',devices:5,
 story:{beginner:'Your PC knows one "door" out of the network. If that router dies, does the PC find the other door?',intermediate:'Two routers on the LAN; hosts have a single default gateway. Compare a plain gateway with HSRP.',expert:'First-hop redundancy: hosts cache one gateway MAC; HSRP moves a virtual IP/MAC to the standby after the hold time.'},
 setup:gw,probes:[{from:'pc1',to:'8.8.8.8',label:'PC1 → 8.8.8.8'}],failure:{label:'power off R1',kind:'node',apply:b=>patch(b,'r1',d=>({...d,power:false}))},
 options:[
  {id:'none',label:'One gateway (R1)',proto:'none',topic:'gateway',scale:'nothing to add — and nothing protects you',cli:defaults},
  {id:'hsrp',label:'HSRP virtual gateway .1',proto:'hsrp',topic:'hsrp',scale:'3 lines per VLAN per router',prep:b=>setHost(b,'pc1',{mode:'static',ip:'10.0.10.11',mask:M24,gateway:'10.0.10.1'}),
   cli:{r1:[...defaults.r1,'interface GigabitEthernet0/0/0','standby 1 ip 10.0.10.1','standby 1 priority 110','standby 1 preempt'],r2:[...defaults.r2,'interface GigabitEthernet0/0/0','standby 1 ip 10.0.10.1','standby 1 preempt']}},
 ],
 recommended:'hsrp',
 verdict:{beginner:'With HSRP both routers share the door\'s address. When R1 dies, R2 opens the same door after a few seconds and the PC never has to change anything.',
  intermediate:'HSRP: the standby takes the virtual IP and MAC after the hold time (10 s default, tunable to ~1 s); hosts keep their single gateway setting.',
  expert:'Tune hello/hold (1/3 s) or use BFD; track uplinks; align the HSRP active router with the STP root; VRRP is the open-standard equivalent.'},
 whenOthers:{none:'Only where an outage until repair is acceptable (a lab, a single-router branch).'},
 quiz:[{q:'Why doesn\'t PC1 just switch to R2 by itself without HSRP?',choices:['PCs only know one gateway address and cache its MAC','R2 is slower','R2 blocks PCs'],answer:0,explain:'Hosts have one default gateway; HSRP moves that address between routers.'},
  {q:'What decides which HSRP router is active?',choices:['The lowest IP','Priority, then the highest IP at election time; preempt (off by default) lets a higher priority take it back later','Whichever booted first, always'],answer:1,explain:'Priority and IP decide the first election; without preempt the incumbent keeps the role, so configure preempt on the intended primary.'}]};

// 7 ── two switches, two links: STP vs LACP
const twoLinks=()=>board([dev('sw1','switch','SW1',350,260),dev('sw2','switch','SW2',850,260),host('pc1','PC1',250,460,'10.0.0.11',M24),host('pc2','PC2',950,460,'10.0.0.12',M24)],
 [wire('x1','sw1','Cu1','sw2','Cu1',cat6),wire('x2','sw1','Cu2','sw2','Cu2',cat6),wire('p1','pc1','Cu1','sw1','Cu3',cat6),wire('p2','pc2','Cu1','sw2','Cu3',cat6)]);
const forwardingLinks=(b:Board)=>{const st=stpFor(b).ports.filter(p=>p.device==='sw1'&&['Cu1','Cu2'].includes(p.port));const bundled=['Cu1','Cu2'].every(p=>(b.devices.find(d=>d.id==='sw1')?.net?.ifaces?.[p] as {channelGroup?:unknown}|undefined)?.channelGroup);
 const fwd=bundled?2:2-st.filter(p=>p.state==='blocking').length;return {label:'Links carrying traffic',value:`${fwd} of 2 (${fwd} Gb/s)`};};
const lacpStp:LabScenario={id:'lacp-vs-stp',title:'Two links between two switches',goal:'Use both cables between SW1 and SW2, and keep PC1 ↔ PC2 working when one cable is cut.',devices:4,
 story:{beginner:'Two cables between the same two switches. Spanning tree will switch one off to avoid a loop — can we use both?',intermediate:'Parallel links: STP blocks one; LACP bundles both into one logical port.',expert:'STP sees parallel links as a loop and blocks n−1 of them; LACP presents one port-channel so all members forward with per-flow hashing.'},
 setup:twoLinks,probes:[{from:'pc1',to:'10.0.0.12',label:'PC1 → PC2'}],failure:{label:'cut one switch-to-switch cable',kind:'link',apply:b=>{const st=stpFor(b).ports.find(p=>p.device==='sw1'&&['Cu1','Cu2'].includes(p.port)&&p.state==='forwarding');return cutCable(st?.port==='Cu2'?'x2':'x1')(b);}},extra:forwardingLinks,
 options:[
  {id:'stp',label:'Spanning tree only',proto:'stp',topic:'stp',scale:'every extra link is blocked — bought, cabled, idle',cli:{sw1:[],sw2:[]}},
  {id:'lacp',label:'LACP EtherChannel',proto:'lacp',topic:'etherchannel',scale:'add members to the bundle (up to 8)',cli:{sw1:['interface range GigabitEthernet1/0/1 - 2','channel-group 1 mode active'],sw2:['interface range GigabitEthernet1/0/1 - 2','channel-group 1 mode active']}},
 ],
 recommended:'lacp',
 verdict:{beginner:'LACP glues the two cables into one bigger link: both carry traffic, and if one is cut the other keeps going without a pause.',
  intermediate:'Spanning tree blocks one link (half the capacity) and takes 30 s with classic STP to unblock it; LACP forwards on both and only loses capacity when a member fails.',
  expert:'Port-channel: per-flow hashing (src/dst IP/L4), LACP fast for 3 s detection, member mismatch suspends ports instead of looping; one elephant flow still maxes out at one member.'},
 whenOthers:{stp:'STP must stay on as a safety net everywhere — it is the reason a stray cable doesn\'t melt the network; it just shouldn\'t be your capacity plan.'},
 quiz:[{q:'Why does spanning tree block one of two parallel links?',choices:['To save power','Two paths between the same switches form a loop','The second link is slower'],answer:1,explain:'Without blocking, broadcasts would circle forever.'},
  {q:'Can one file transfer use both members of an EtherChannel at once?',choices:['Yes, always','No — each flow hashes to one member','Only with STP'],answer:1,explain:'Load is spread per flow, so many flows share the bundle but one flow uses one member.'}]};

// 8 ── send voice over the better link (PBR)
const voice=()=>board([R('br','BRANCH',400,260,{Cu1:{ip:'10.0.1.1'},Cu2:{ip:'10.0.2.1'},Cu3:{ip:rLan(1),mask:M24}}),
  R('hq','HQ',900,260,{Cu1:{ip:'10.0.1.2'},Cu2:{ip:'10.0.2.2'},Cu3:{ip:rLan(9),mask:M24}},{net:{ifaces:{Cu1:{ip:'10.0.1.2',mask:P30},Cu2:{ip:'10.0.2.2',mask:P30},Cu3:{ip:rLan(9),mask:M24}},routes:[{prefix:'10.1.0.0',mask:M24,nextHop:'10.0.1.1'}]}}),
  host('pc1','PC1',250,460,'10.1.0.10',M24,rLan(1)),host('ph1','PHONE-1',450,460,'10.1.0.20',M24,rLan(1)),host('srv','CALL-SRV',1050,460,'10.9.0.10',M24,rLan(9))],
 [wire('a','br','Cu1','hq','Cu1',cat6),wire('b','br','Cu2','hq','Cu2',cat6),wire('p1','pc1','Cu1','br','Cu3',cat6),wire('p2','ph1','Cu1','br','Cu3',cat6),wire('s','srv','Cu1','hq','Cu3',cat6)].filter((w,i)=>i!==3).concat([]));
const voiceBoard=()=>{let b=voice();b=board([...b.devices,dev('sw','switch','SW1',350,560)],[...b.cables.filter(c=>c.id!=='p1'),wire('p1','pc1','Cu1','sw','Cu1',cat6),wire('p2','ph1','Cu1','sw','Cu2',cat6),wire('up','sw','Cu3','br','Cu3',cat6)]);
 return patch(b,'br',d=>{const i=d.net!.ifaces!.Cu1 as {impair?:{latencyMs:number;jitterMs:number;lossPct:number}};i.impair={latencyMs:120,jitterMs:40,lossPct:2};return d;});};
const voiceExtra=(b:Board)=>{const p=pathOf(b,'ph1','10.9.0.10'),bad=(()=>{try{const r=createNetRuntime().ping(b,'ph1','10.9.0.10',{count:1}) as {events?:{device:string;fromPort?:string}[]};return (r.events??[]).some(e=>e.device==='br'&&e.fromPort==='Cu1');}catch{return false;}})();
 return {label:'Voice path',value:`${p.join(' → ')} via ${bad?'link A (120 ms, 2 % loss)':'link B (clean)'}`};};
const voicePath:LabScenario={id:'voice-better-link',title:'Send voice over the better link',goal:'Calls from PHONE-1 avoid the congested link A (120 ms, 40 ms jitter, 2 % loss); normal traffic may stay on it.',devices:6,
 story:{beginner:'Two links to headquarters: one is slow and choppy. Can we put phone calls on the good one and leave the rest alone?',intermediate:'Destination-based routing sends everything the same way; policy-based routing (PBR) picks the next hop by source/class; SD-WAN measures the links and steers automatically.',expert:'PBR with set ip next-hop verify-availability + IP SLA is static steering; SD-WAN health checks compare latency/jitter/loss per member and move classes when SLAs are missed.'},
 setup:voiceBoard,probes:[{from:'ph1',to:'10.9.0.10',label:'PHONE-1 → CALL-SRV'},{from:'pc1',to:'10.9.0.10',label:'PC1 → CALL-SRV'}],extra:voiceExtra,
 options:[
  {id:'routing',label:'Plain routing (default via link A)',proto:'routing',topic:'static-route',scale:'one route; every class shares the bad link',cli:{br:['ip route 10.9.0.0 255.255.255.0 10.0.1.2']}},
  {id:'pbr',label:'PBR: phone traffic via link B',proto:'pbr',topic:'sdwan',scale:'an ACL + route-map per class; no measurement — you decide which link is "better"',
   cli:{br:['ip route 10.9.0.0 255.255.255.0 10.0.1.2','ip access-list extended VOICE','permit ip host 10.1.0.20 any','exit','route-map VOICE-PATH permit 10','match ip address VOICE','set ip next-hop 10.0.2.2','exit','interface GigabitEthernet0/0/2','ip policy route-map VOICE-PATH']}},
 ],
 recommended:'pbr',
 verdict:{beginner:'Policy-based routing sends the phone\'s traffic down the clean link while everything else keeps using the normal route.',
  intermediate:'PBR overrides the routing table for matching traffic. It is static: if link B degrades, nothing moves calls back — that is what SD-WAN health checks add.',
  expert:'PBR + IP SLA (verify-availability) handles reachability, not quality; SD-WAN (FortiOS config system sdwan, Meraki uplink selection) measures latency/jitter/loss and steers per class — see the SD-WAN how-to.'},
 whenOthers:{routing:'Fine when both links are equally good or only one class of traffic matters.'},
 quiz:[{q:'What does PBR decide that the routing table cannot?',choices:['The next hop based on who sent the traffic (or its class)','The fastest link automatically','The VLAN'],answer:0,explain:'Routing looks only at the destination; PBR can match source, ports or DSCP.'},
  {q:'Link B gets congested at noon. Which design moves calls back to link A by itself?',choices:['PBR','SD-WAN with SLA health checks','A static route'],answer:1,explain:'SD-WAN measures each path continuously; PBR only knows what you configured.'}]};

// ================================================================ v45 deep protocols (boards from the planner scenarios)
import {planScenario} from '../planner/index.ts';
import {portDisplayName} from '../portNames.ts';
import {ports} from '../board.ts';
import {runHostCommand} from '../hostShell.ts';
const byName=(b:Board,n:string)=>b.devices.find(d=>d.name===n);
const idOf=(b:Board,n:string)=>byName(b,n)?.id??n;
// 9 ── BGP: which attribute steers outbound vs inbound?
/** The bgp-te design without its traffic-engineering route-maps: the lab adds them option by option. */
export const bgpBase=()=>{const b=structuredClone(planScenario('bgp-te').board);
 for(const d of b.devices){const n=d.net as {routeMaps?:unknown;bgp?:{neighbors?:{routeMapIn?:string;routeMapOut?:string}[]}}|undefined;if(n?.routeMaps)delete n.routeMaps;for(const x of n?.bgp?.neighbors??[]){delete x.routeMapIn;delete x.routeMapOut;}}
 return b;};
const lpB=['route-map ISP-B-IN permit 10','set local-preference 200','exit','router bgp 65010','neighbor 198.51.100.1 route-map ISP-B-IN in'];
const prependA=['route-map ISP-A-OUT permit 10','set as-path prepend 65010 65010 65010','exit','router bgp 65010','neighbor 192.0.2.1 route-map ISP-A-OUT out'];
const medA=['route-map ISP-A-MED permit 10','set metric 500','exit','router bgp 65010','neighbor 192.0.2.1 route-map ISP-A-MED out'];
const bgpDirs=(b:Board)=>{const o=pathOf(b,idOf(b,'HOST-1'),'8.8.8.8'),i=pathOf(b,idOf(b,'INET'),'203.0.113.10');return {o,i,out:o.includes('EDGE-B')?'ISP-B':o.includes('EDGE-A')?'ISP-A':'—',inn:i.includes('ISP-B')?'ISP-B':i.includes('ISP-A')?'ISP-A':'—'};};
const bgpAttrs:LabScenario={id:'bgp-attributes',title:'Which BGP attribute steers outbound vs inbound?',goal:'Make ISP-B the primary provider in BOTH directions: HOST-1 leaves through ISP-B and the internet comes back through ISP-B.',devices:9,
 story:{beginner:'You pay more for ISP-A and want ISP-B used normally. Leaving your network is your decision; how the rest of the internet comes back is not — you can only ask nicely.',intermediate:'Outbound and inbound are steered by different attributes: local-preference inside your AS, AS-path prepend (or MED) toward the outside world.',expert:'Local-pref is non-transitive and decides your exit; prepend lengthens AS_PATH as seen by other ASes; MED is only compared between paths from the same neighbor AS.'},
 setup:bgpBase,probes:[{from:'host-1',to:'8.8.8.8',label:'HOST-1 → 8.8.8.8'}],
 must:b=>{const d=bgpDirs(b);return d.out==='ISP-B'&&d.inn==='ISP-B'?{ok:true,why:''}:{ok:false,why:`out via ${d.out}, in via ${d.inn}`};},
 extra:b=>{const d=bgpDirs(b);return {label:'Out / in',value:`out ${d.out} · in ${d.inn}`};},
 options:[
  {id:'none',label:'Defaults only',proto:'bgp-policy',topic:'bgp',scale:'tie-breakers decide (oldest path, lowest router ID) — not your design',cli:{}},
  {id:'lp',label:'Local-pref 200 on ISP-B routes',proto:'bgp-policy',topic:'bgp-attributes',scale:'one route-map on one edge decides the exit for the whole AS',cli:{'edge-b':lpB}},
  {id:'prepend',label:'AS-path prepend toward ISP-A',proto:'bgp-policy',topic:'bgp-attributes',scale:'one route-map; the internet sees a longer path via ISP-A',cli:{'edge-a':prependA}},
  {id:'med',label:'MED 500 toward ISP-A',proto:'bgp-policy',topic:'bgp-attributes',scale:'only meaningful to a provider you reach over several links',cli:{'edge-a':medA}},
  {id:'both',label:'Local-pref (out) + prepend (in)',proto:'bgp-policy',topic:'bgp-attributes',scale:'two route-maps: one per direction',cli:{'edge-b':lpB,'edge-a':prependA}},
 ],
 recommended:'both',
 verdict:{beginner:'Leaving is your choice: local-preference tells all your routers "use ISP-B". Coming back is the internet\'s choice: prepending makes the ISP-A path look longer, so the world picks ISP-B. You need both.',
  intermediate:'Local-pref changes only outbound (it never leaves your AS); prepend changes only inbound (it is what other ASes see). MED did nothing here because ISP-A and ISP-B are different ASes — MED is compared only between paths from the same neighbor AS.',
  expert:'Outbound: local-pref (or weight per router). Inbound: prepend, MED (same neighbor AS only), or provider communities that set local-pref inside the provider — the strongest tool, because local-pref beats AS-path length there. Watch for providers overriding prepends.'},
 whenOthers:{none:'Never in production: the exit becomes whatever the tie-breakers pick.',lp:'When you only care about outbound (e.g. cheaper transit for uploads) — inbound stays on the provider the world prefers.',prepend:'When you only need inbound steering — your own exit is unchanged.',med:'When you have two links to the SAME provider and want it to prefer one of them.'},
 quiz:[{q:'Which attribute decides which provider YOUR traffic leaves through?',choices:['AS-path prepend','Local-preference','MED'],answer:1,explain:'Local-pref is shared inside your AS by iBGP and the highest wins: it picks your exit.'},
  {q:'Why did MED toward ISP-A not move inbound traffic?',choices:['MED only works with OSPF','MED is compared only between paths from the same neighbor AS','MED must be higher to be preferred'],answer:1,explain:'The internet compares a path via ISP-A with one via ISP-B — different neighbor ASes — so MED is never consulted (and lower MED wins anyway).'}]};
// 10 ── 802.1X vs MAB vs an open port
const nacBase=()=>{const b=structuredClone(planScenario('dot1x-nac').board);const acc=byName(b,'ACC-1')!,cfg=acc.net!.ifaces!;const free=['Cu6','Cu7','Cu8','Cu9'].find(p=>!b.cables.some(c=>(c.a.device===acc.id&&c.a.port===p)||(c.b.device===acc.id&&c.b.port===p)))??'Cu8';
 const tpl=Object.values(cfg).find(i=>(i as {auth?:unknown}).auth) as {auth?:unknown}|undefined;cfg[free]={...(cfg[free]??{}),noShut:true,...(tpl?.auth?{auth:structuredClone(tpl.auth)}:{})} as never;
 const r=host('rogue','ROGUE-LAPTOP',(acc.x??600)+260,(acc.y??300)+200,'',M24,'');(r.net!.host as {mode:string}).mode='dhcp';
 return {...b,devices:[...b.devices,r],cables:[...b.cables,wire('rogue-w','rogue','Cu1',acc.id,free,cat6)]} as Board;};
const nacEdit=(f:(a:Record<string,unknown>)=>Record<string,unknown>|undefined)=>(b:Board):Board=>{const x=structuredClone(b);const acc=byName(x,'ACC-1')!;for(const i of Object.values(acc.net!.ifaces!) as {auth?:Record<string,unknown>}[]){if(!i.auth)continue;const n=f(i.auth);if(n)i.auth=n;else delete i.auth;}return x;};
/** Every DHCP host asks again (after the port's VLAN changed), as a real client does when its link re-authenticates. */
const renewAll=(b:Board):Board=>{let x=b;const rt=createNetRuntime();for(const d of b.devices)if((d.net?.host as {mode?:string}|undefined)?.mode==='dhcp'){try{x=runHostCommand(x,rt,d.id,'ipconfig /renew').board;}catch{/* keep */}}return x;};
const NAC_AAA=['aaa new-model','radius server RADIUS-1',' address ipv4 10.0.99.20 auth-port 1812 acct-port 1813',' key ********','aaa group server radius NAC',' server name RADIUS-1','aaa authentication dot1x default group NAC','aaa authorization network default group NAC'];
const nacPorts=()=>['Gi1/0/2','Gi1/0/3','Gi1/0/4','Gi1/0/5','Gi1/0/6'];
const nacWho=(b:Board)=>{const ids=['pc-1','pc-2','phone-1','prn-1','rogue'];const srv='10.0.50.10';return ids.map(id=>({id,name:b.devices.find(d=>d.id===id)?.name??id,ok:reach(b,id,srv)}));};
const nacModes:LabScenario={id:'nac-modes',title:'802.1X vs MAB vs an open port',goal:'Staff (PC-1) reaches the server; the phone and printer work; a wrong password (PC-2) and an unknown laptop (ROGUE-LAPTOP) do not get in.',devices:9,
 story:{beginner:'A visitor plugs a laptop into a free wall jack. Should it get the same network as staff? How do printers that cannot log in get on?',intermediate:'Compare an open port, MAC-only (MAB) and 802.1X with MAB fallback on the same access switch and RADIUS server.',expert:'Closed-mode 802.1X with MAB fallback, auth-fail/guest VLAN 900 and critical VLAN 950 vs MAB-only (spoofable identity) vs no NAC.'},
 setup:nacBase,probes:[{from:'pc-1',to:'10.0.50.10',label:'PC-1 → SRV-1'}],
 must:b=>{const w=nacWho(b);const bad=w.filter(x=>(x.id==='rogue'||x.id==='pc-2')&&x.ok).map(x=>`${x.name} got in`);return bad.length?{ok:false,why:bad.join(', ')}:{ok:true,why:''};},
 extra:b=>({label:'Reaches the server',value:nacWho(b).map(x=>`${x.name} ${x.ok?'✓':'✕'}`).join(' · ')}),
 options:[
  {id:'open',label:'Open ports (no NAC)',proto:'nac',topic:'dot1x',scale:'nothing to manage — and nothing stops anyone',cli:{},prep:b=>{const x=nacEdit(()=>undefined)(b);const acc=byName(x,'ACC-1')!;const ports=Object.keys(nacBase().devices.find(d=>d.name==='ACC-1')!.net!.ifaces!).filter(p=>(nacBase().devices.find(d=>d.name==='ACC-1')!.net!.ifaces![p] as {auth?:unknown}).auth);const roleVlan=(p:string)=>{const c=x.cables.find(k=>(k.a.device===acc.id&&k.a.port===p)||(k.b.device===acc.id&&k.b.port===p));const d=c?x.devices.find(v=>v.id===(c.a.device===acc.id?c.b.device:c.a.device)):undefined;return d?.kind==='phone'?20:/PRN/.test(d?.name??'')?40:10;};
   acc.portProfiles={...(acc.portProfiles??{}),...Object.fromEntries(ports.map(p=>[p,{mode:'access' as const,vlan:roleVlan(p)}]))};return renewAll(x);},equiv:()=>({'acc-1':nacPorts().flatMap(p=>[`interface ${p}`,' switchport mode access',` switchport access vlan ${p==='Gi1/0/4'?20:p==='Gi1/0/5'?40:10}`])})},
  {id:'mab',label:'MAB only',proto:'nac',topic:'mab',scale:'every device MAC listed on RADIUS; a copied MAC gets in',cli:{},prep:b=>renewAll(nacEdit(a=>({...a,dot1x:false,mab:true,order:['mab'],priority:['mab']}))(b)),equiv:()=>({'acc-1':[...NAC_AAA,...nacPorts().flatMap(p=>[`interface ${p}`,' authentication port-control auto',' authentication order mab',' mab',' authentication event fail action authorize vlan 900'])],'radius-1':['mab 002a.6aca.b256 vlan 20','mab f8bc.124d.66fa vlan 40']})},
  {id:'dot1x',label:'802.1X with MAB fallback',proto:'nac',topic:'dot1x',scale:'users in the directory, devices in the MAB list; one policy on RADIUS for every switch',cli:{},prep:renewAll,equiv:()=>({'acc-1':[...NAC_AAA,'dot1x system-auth-control',...nacPorts().flatMap(p=>[`interface ${p}`,' authentication port-control auto',' authentication order dot1x mab',' authentication priority dot1x mab',' dot1x pae authenticator',' mab',' authentication event fail action authorize vlan 900',' authentication event no-response action authorize vlan 900',' authentication event server dead action authorize vlan 950'])],'radius-1':['user alice password ******** vlan 10','mab 002a.6aca.b256 vlan 20','mab f8bc.124d.66fa vlan 40']})},
 ],
 recommended:'dot1x',
 verdict:{beginner:'802.1X asks every computer to prove who it is; printers and phones that cannot log in are checked by their hardware address (MAB). Unknown or wrong logins end up in a guest network — not in yours.',
  intermediate:'Open ports let the rogue laptop straight in; MAB-only locked out PC-1 (it has a supplicant, but nobody asked it) and trusts any copied MAC; 802.1X + MAB authorizes each device the right way and drops failures into VLAN 900.',
  expert:'Closed mode with order dot1x mab, priority dot1x; auth-fail/guest VLANs internet-only; critical VLAN (and voice critical) for RADIUS outages; move to EAP-TLS and profiling to harden MAB.'},
 whenOthers:{open:'Lab benches or a fully physically-secured room — never user-facing jacks.',mab:'Device-only networks (cameras, badge readers) where no device has a supplicant — combine with profiling and a restrictive VLAN.'},
 quiz:[{q:'Why is MAB alone weaker than 802.1X?',choices:['It is slower','A MAC address can be copied, so it identifies rather than authenticates','It needs a RADIUS server'],answer:1,explain:'MAB trusts the MAC address; 802.1X checks a credential or certificate.'},
  {q:'RADIUS is down. Which setting keeps staff working?',choices:['Guest VLAN','Critical VLAN (server-dead action)','Auth-fail VLAN'],answer:1,explain:'The critical VLAN authorizes ports locally while no RADIUS server answers.'}]};
// 11 ── flooding vs IGMP snooping
const mcBase=(snoop:boolean)=>()=>{const b=board([dev('sw','switch','SW1',600,200,{modelKey:'c9300-48p',net:{igmpSnooping:snoop} as never}),host('cam','CAMERA',300,420,'10.0.0.5',M24,'10.0.0.1'),
  ...[1,2,3,4].map(i=>host(`tv${i}`,`TV-${i}`,400+i*140,440,`10.0.0.${10+i}`,M24,'10.0.0.1'))],[wire('w0','cam','Cu1','sw','Cu1',cat6),...[1,2,3,4].map(i=>wire(`w${i}`,`tv${i}`,'Cu1','sw',`Cu${i+1}`,cat6))]);
 for(const id of ['tv1','tv2']){const d=b.devices.find(x=>x.id===id)!;(d.net!.host as {igmpJoins?:string[]}).igmpJoins=['239.1.1.1'];}return b;};
const mcSeen=(b:Board)=>{try{const r=createNetRuntime().mcastSend!(b,'cam','239.1.1.1',{count:1});const seen=new Set(r.events.filter(e=>/^tv\d$/.test(e.device)).map(e=>e.device));return {receivers:r.receivers,seen:[...seen]};}catch{return {receivers:[],seen:[]};}};
const mcSnoop:LabScenario={id:'igmp-snooping',title:'Flooding vs IGMP snooping',goal:'TV-1 and TV-2 joined channel 239.1.1.1 and must get it; TV-3 and TV-4 did not join and must not be burdened with it.',devices:6,
 story:{beginner:'One camera streams video. Two TVs want it, two do not. Should the switch send the video to every TV anyway?',intermediate:'Without snooping a switch treats multicast like broadcast; with snooping it learns member ports from IGMP reports.',expert:'Snooping builds per-VLAN group → port tables (plus mrouter ports); without it a 5 Mb/s stream costs 5 Mb/s on every port of the VLAN.'},
 setup:mcBase(false),probes:[{from:'cam',to:'10.0.0.11',label:'CAMERA → TV-1 (unicast)'}],
 must:b=>{const m=mcSeen(b);const extra=m.seen.filter(x=>x==='tv3'||x==='tv4');return m.receivers.length===2&&!extra.length?{ok:true,why:''}:{ok:false,why:extra.length?`stream also floods to ${extra.map(x=>x.toUpperCase().replace('TV','TV-')).join(', ')}`:'joined TVs miss the stream'};},
 extra:b=>{const m=mcSeen(b);return {label:'Stream reaches',value:`${m.seen.length} of 4 TVs (${m.receivers.length} joined)`};},
 options:[
  {id:'flood',label:'No snooping (flood)',proto:'multicast',topic:'igmp',scale:'every stream × every port in the VLAN',cli:{},equiv:{sw:['no ip igmp snooping']}},
  {id:'snoop',label:'IGMP snooping',proto:'multicast',topic:'igmp-snooping',scale:'each stream only on ports that joined (plus router ports)',cli:{},prep:b=>({...b,devices:b.devices.map(d=>d.id==='sw'?{...d,net:{...d.net,igmpSnooping:true} as never}:d)}),equiv:{sw:['ip igmp snooping','ip igmp snooping querier']}},
 ],
 recommended:'snoop',
 verdict:{beginner:'With snooping the switch listens to which TVs asked for the channel and sends the video only to them. Without it, every TV gets the video whether it wants it or not.',
  intermediate:'Snooping cut the stream from 4 ports to the 2 that joined; the unicast path is identical either way. Keep a querier in the VLAN so the tables stay fresh.',
  expert:'Snooping is on by default on most switches; it needs a querier (PIM router or snooping querier) and mrouter-port learning; fast-leave on single-host ports; watch the 32:1 group-to-MAC overlap.'},
 whenOthers:{flood:'Only a tiny VLAN with one or two hosts — or for troubleshooting a snooping bug.'},
 quiz:[{q:'Without IGMP snooping, which ports get a multicast stream?',choices:['Only joined ports','Every port in the VLAN','Only the router port'],answer:1,explain:'A switch without snooping floods multicast like broadcast.'},
  {q:'What keeps snooping tables from timing out?',choices:['A querier sending periodic queries','Spanning tree','DHCP snooping'],answer:0,explain:'Hosts answer queries with reports; without a querier memberships age out.'}]};

// 12 ── VRF-Lite vs MPLS L3VPN
const vpnBase=()=>structuredClone(planScenario('mpls-l3vpn').board);

/** The MPLS L3VPN configuration the planner types on the provider routers (PE-1, P-1, PE-2), minus the device baseline. */
const l3vpnCfg=():Record<string,string[]>=>{const p=planScenario('mpls-l3vpn');const out:Record<string,string[]>={};for(const s of p.buildGuide??[]){if(!s.cli||!s.device||['console','base','firmware','save'].includes(s.phase))continue;const d=p.board.devices.find(x=>x.id===s.device);if(!d||!/^(PE|P)-\d+$/.test(d.name))continue;(out[d.id]??=[]).push(...s.cli.filter(l=>!/^(enable|configure terminal|end|exit|write memory|copy run|no service|description|no shutdown|no ip address)/.test(l.trim())));}
 /* drop interface headers left with nothing under them (unused ports) */
 for(const k of Object.keys(out))out[k]=out[k].filter((l,i,a)=>!(/^interface /.test(l.trim())&&(i+1>=a.length||/^interface /.test(a[i+1].trim())||!/^\s/.test(a[i+1]))));return out;};

/** The provider chain PE-1 → P… → PE-2 (device + the ports facing the previous and next hop). */
function coreChain(b:Board):{id:string;name:string;prev?:string;next?:string}[]{
 const core=b.devices.filter(d=>/^(PE|P)-\d+$/.test(d.name)),ids=new Set(core.map(d=>d.id));const start=byName(b,'PE-1'),end=byName(b,'PE-2');if(!start||!end)return [];
 const adj=(id:string)=>b.cables.filter(c=>(c.a.device===id&&ids.has(c.b.device))||(c.b.device===id&&ids.has(c.a.device))).map(c=>c.a.device===id?{peer:c.b.device,port:c.a.port,peerPort:c.b.port}:{peer:c.a.device,port:c.b.port,peerPort:c.a.port});
 const prev=new Map<string,{from:string;port:string;peerPort:string}>();const q=[start.id];const seen=new Set(q);
 while(q.length){const x=q.shift()!;for(const e of adj(x))if(!seen.has(e.peer)){seen.add(e.peer);prev.set(e.peer,{from:x,port:e.peerPort,peerPort:e.port});q.push(e.peer);}}
 const path:string[]=[];for(let x:string|undefined=end.id;x;x=prev.get(x)?.from)path.unshift(x);if(path[0]!==start.id)return [];
 return path.map((id,k)=>({id,name:b.devices.find(d=>d.id===id)!.name,...(k>0?{prev:prev.get(id)!.port}:{}),...(k<path.length-1?{next:prev.get(path[k+1])!.peerPort}:{})}));
}
/** Turn the L3VPN design into VRF-Lite: no MPLS/LDP/BGP in the core, both VRFs on EVERY hop, one link per VRF per hop, per-VRF
    static routes everywhere. Works for any chain length; returns the board and the configuration it stands for. */
function vrfLitePlan(b0:Board):{board:Board;cfg:Record<string,string[]>}{
 const b=structuredClone(b0);const M30='255.255.255.252';const chain=coreChain(b);const cfg:Record<string,string[]>={};const line=(id:string,...l:string[])=>(cfg[id]??=[]).push(...l);
 type N={ldp?:unknown;bgp?:unknown;ospf?:unknown;vrfs?:Record<string,object>;ifaces:Record<string,Record<string,unknown>>;routes?:unknown[]};const n=(id:string)=>b.devices.find(d=>d.id===id)!.net as unknown as N;
 const dev=(id:string)=>b.devices.find(d=>d.id===id)!;const ifn=(id:string,p:string)=>portDisplayName(dev(id),p,'cli');
 const used=(id:string)=>new Set(b.cables.flatMap(c=>[c.a.device===id?c.a.port:undefined,c.b.device===id?c.b.port:undefined]).filter(Boolean) as string[]);
 const free=(id:string)=>ports(dev(id)).find(p=>!used(id).has(p))!;
 for(const h of chain){const x=n(h.id);delete x.ldp;delete x.bgp;delete x.ospf;for(const f of Object.values(x.ifaces))delete f.mpls;x.vrfs={RED:{},BLUE:{}};x.routes=[];line(h.id,'vrf definition RED',' address-family ipv4','vrf definition BLUE',' address-family ipv4');}
 // RED keeps the existing core links; BLUE gets a parallel link per hop
 const red:{a:string;b:string}[]=[],blue:{a:string;b:string}[]=[];
 for(let k=0;k<chain.length-1;k++){const A=chain[k],Z=chain[k+1];const ia=n(A.id).ifaces[A.next!],iz=n(Z.id).ifaces[Z.prev!];ia.vrf='RED';iz.vrf='RED';red.push({a:String(ia.ip),b:String(iz.ip)});
  line(A.id,`interface ${ifn(A.id,A.next!)}`,' vrf forwarding RED',` ip address ${ia.ip} ${M30}`);line(Z.id,`interface ${ifn(Z.id,Z.prev!)}`,' vrf forwarding RED',` ip address ${iz.ip} ${M30}`);
  const pa=free(A.id),pz=free(Z.id);const ipa=`10.1.${12+k}.1`,ipz=`10.1.${12+k}.2`;n(A.id).ifaces[pa]={ip:ipa,mask:M30,vrf:'BLUE',noShut:true};n(Z.id).ifaces[pz]={ip:ipz,mask:M30,vrf:'BLUE',noShut:true};
  b.cables.push(wire(`vl-blue-${k+1}`,A.id,pa,Z.id,pz,cat6));blue.push({a:ipa,b:ipz});
  line(A.id,`interface ${ifn(A.id,pa)}`,' vrf forwarding BLUE',` ip address ${ipa} ${M30}`);line(Z.id,`interface ${ifn(Z.id,pz)}`,' vrf forwarding BLUE',` ip address ${ipz} ${M30}`);}
 // the CE behind each PE, per VRF: the other address of the PE's VRF interface (/30)
 const ceOf=(pe:string,vrf:string)=>{const f=Object.values(n(pe).ifaces).find(i=>i.vrf===vrf&&String(i.ip??'').startsWith('172.'));if(!f)return '';const o=String(f.ip).split('.').map(Number);o[3]=o[3]%4===1?o[3]+1:o[3]-1;return o.join('.');};
 const R=(id:string,vrf:string,pfx:string,nh:string)=>{(n(id).routes as unknown[]).push({prefix:pfx,mask:M24,nextHop:nh,vrf});line(id,`ip route vrf ${vrf} ${pfx} 255.255.255.0 ${nh}`);};
 chain.forEach((h,k)=>{for(const [vrf,links] of [['RED',red],['BLUE',blue]] as const){
  R(h.id,vrf,'10.1.0.0',k===0?ceOf(h.id,vrf):links[k-1].a);R(h.id,vrf,'10.2.0.0',k===chain.length-1?ceOf(h.id,vrf):links[k].b);}});
 for(const nm of ['RED-CE-1','RED-CE-2','BLUE-CE-1','BLUE-CE-2']){const c=byName(b,nm);if(!c)continue;const cn=n(c.id);delete cn.bgp;const up=Object.values(cn.ifaces).find(i=>String(i.ip??'').startsWith('172.'));
  if(up){const gw=String(up.ip).replace(/\.(\d+)$/,(_m,x:string)=>`.${Number(x)%4===2?Number(x)-1:Number(x)+1}`);cn.routes=[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:gw}];line(c.id,`ip route 0.0.0.0 0.0.0.0 ${gw}`);}}
 return {board:b,cfg};
}
const toVrfLite=(b:Board)=>vrfLitePlan(b).board;
const isCore=(b:Board,id:string)=>/^(PE|P)-\d+$/.test(b.devices.find(d=>d.id===id)?.name??'');const pRouters=(b:Board)=>b.devices.filter(d=>/^P-\d+$/.test(d.name));
const vpnState=(b:Board)=>{const ps=pRouters(b);const pVrfs=Math.max(0,...ps.map(p=>Object.keys(((p.net as {vrfs?:object}|undefined)?.vrfs)??{}).length));const pRoutes=ps.reduce((k,p)=>k+(((p.net as {routes?:{vrf?:string}[]}|undefined)?.routes)??[]).filter(r=>r.vrf).length,0);
 return {pVrfs,pRoutes,pCount:ps.length,coreLinks:b.cables.filter(c=>isCore(b,c.a.device)&&isCore(b,c.b.device)).length};};
const vrfLab:LabScenario={id:'vrf-lite-vs-l3vpn',title:'VRF-Lite vs MPLS L3VPN',goal:'RED and BLUE both use 10.1.0.0/24 and 10.2.0.0/24; each must reach its own far site and never the other customer’s.',devices:11,
 story:{beginner:'Two customers chose the same addresses. How can one network carry both without mixing them up?',intermediate:'VRF-Lite keeps the customers apart hop by hop; MPLS L3VPN keeps them apart only at the edges and carries labels through the core.',expert:'VRF-Lite: VRF × hop × link state and per-VRF routing everywhere. L3VPN: VRFs on PEs, RD/RT + VPNv4 between PEs, LDP labels in a VRF-unaware P core.'},
 setup:vpnBase,probes:[{from:'red-pc-1',to:'10.2.0.10',label:'RED-PC-1 → RED site 2'},{from:'blue-pc-1',to:'10.2.0.10',label:'BLUE-PC-1 → BLUE site 2'}],
 must:b=>{const r=pathOf(b,'red-pc-1','10.2.0.10'),u=pathOf(b,'blue-pc-1','10.2.0.10');const bad=[...(r.includes('RED-CE-2')?[]:['RED does not land on RED-CE-2']),...(u.includes('BLUE-CE-2')?[]:['BLUE does not land on BLUE-CE-2'])];return bad.length?{ok:false,why:bad.join(', ')}:{ok:true,why:''};},
 learnedOf:{label:'Routes on the P routers',count:b=>{const rt=createNetRuntime();return pRouters(b).reduce((tot,p)=>{const g=routesFor(b,p.id).filter(r=>!['C','L'].includes(r.code)).length;const v=Object.keys(((p.net as {vrfs?:object}|undefined)?.vrfs)??{}).reduce((n,vr)=>{try{return n+(rt.vrfRoutes?.(b,p.id,vr)??[]).filter(r=>!['C','L'].includes(r.code)).length;}catch{return n;}},0);return tot+g+v;},0);}},
 extra:b=>{const s=vpnState(b);return {label:'Core state',value:`P routers (${s.pCount}): ${s.pVrfs} VRFs each, ${s.pRoutes} customer routes · ${s.coreLinks} core links`};},
 options:[
  {id:'vrf-lite',label:'VRF-Lite (VRFs on every hop)',proto:'routing',topic:'vrf',scale:'every new customer: a VRF on every router, a link or subinterface on every hop, routes on every router',cli:{},prep:toVrfLite,equiv:()=>vrfLitePlan(vpnBase()).cfg},
  {id:'l3vpn',label:'MPLS L3VPN',proto:'routing',topic:'mpls-ldp',scale:'every new customer: a VRF on the PEs that host it — the core does not change',cli:{},equiv:()=>l3vpnCfg()},
 ],
 recommended:'l3vpn',
 project:{label:'At 50 customers across 10 core routers',rows:[{option:'VRF-Lite',value:'50 VRFs on all 10 routers, 50 links/subinterfaces per hop, ~1,000+ per-VRF routes to maintain'},{option:'MPLS L3VPN',value:'50 VRFs only on the PEs that host them; P routers keep 0 VRFs and only loopback labels'}]},
 verdict:{beginner:'Both work for two customers. With VRF-Lite every router in the middle must know every customer; with MPLS only the edge routers do, so adding customer number 50 changes nothing in the core.',
  intermediate:'VRF-Lite needed both VRFs, a second link per hop and per-VRF static routes on every P router; L3VPN left the P routers with no customer state at all. VRF-Lite is fine inside one site or between two routers; L3VPN scales across a provider core.',
  expert:'VRF-Lite config is O(VRFs × hops) and needs per-VRF routing (static/OSPF/BGP per VRF) everywhere; L3VPN is O(VRFs × PEs) with RT-based topologies (hub-and-spoke, extranet) for free, at the cost of MPLS/LDP and MP-BGP. EVPN-VXLAN gives the same separation over an IP fabric.'},
 whenOthers:{'vrf-lite':'Small: separating guest and staff on one firewall–switch pair, or a handful of VRFs across two or three routers you own end to end.'},
 quiz:[{q:'Which routers need customer VRFs in an MPLS L3VPN?',choices:['Every router in the path','Only the PE routers that connect the customer','Only the P routers'],answer:1,explain:'The P core forwards on labels and holds no customer routes.'},
  {q:'What does the route-target decide?',choices:['Which VRFs import a route','Which label is used','The OSPF area'],answer:0,explain:'RD makes routes unique; RT export/import decides which VRFs install them.'}]};

// 13 ── OSPF vs Integrated IS-IS in a backbone core
const isisVsOspf:LabScenario={id:'ospf-vs-isis',title:'OSPF vs Integrated IS-IS in a provider core',goal:'Connect two edge LANs across a 3-router triangle backbone that survives a core fiber cut cleanly.',devices:5,
 story:{beginner:'Two big link-state protocols power core networks: OSPF and IS-IS. Try both on the same 3-router core.',intermediate:'Compare OSPF Area 0 (IP protocol 89) with Level-2 Integrated IS-IS (CLNS Layer-2 IIH + wide metrics) on the exact same triangle.',expert:'OSPF puts area boundaries inside ABR routers and needs OSPFv2 + OSPFv3 for dual-stack; IS-IS puts area borders on links, runs over L2 LLC immune to IP spoofing, and carries IPv4/IPv6/SR TLVs in one instance.'},
 setup:()=>board([host('pc1','WEST-HOST',100,260,'10.1.0.10',M24,'10.1.0.1'),
  R('r1','CORE-1',360,260,{Cu1:{ip:'10.1.0.1',mask:M24},Cu2:{ip:'172.16.12.1'},Cu3:{ip:'172.16.13.1'}}),
  R('r2','CORE-2',660,120,{Cu1:{ip:'172.16.12.2'},Cu2:{ip:'172.16.23.1'}}),
  R('r3','CORE-3',660,400,{Cu1:{ip:'172.16.13.2'},Cu2:{ip:'172.16.23.2'},Cu3:{ip:'10.3.0.1',mask:M24}}),
  host('pc3','EAST-HOST',940,400,'10.3.0.10',M24,'10.3.0.1')],[
  wire('w0','pc1','Cu1','r1','Cu1',cat6),wire('w12','r1','Cu2','r2','Cu1',cat6),wire('w13','r1','Cu3','r3','Cu1',cat6),wire('w23','r2','Cu2','r3','Cu2',cat6),wire('w4','r3','Cu3','pc3','Cu1',cat6)]),
 probes:[{from:'pc1',to:'10.3.0.10',label:'WEST-HOST → EAST-HOST'}],
 failure:{label:'Direct CORE-1 ↔ CORE-3 fiber cut',kind:'link',apply:b=>({...b,cables:b.cables.filter(c=>c.id!=='w13')})},
 options:[
  {id:'ospf',label:'OSPFv2 Area 0',proto:'ospf',topic:'ospf',scale:'ubiquitous in enterprise campuses; IPv6 needs a separate OSPFv3 process',cli:{
   r1:['router ospf 1','router-id 1.1.1.1','passive-interface Gi0/0/0','network 10.1.0.0 0.0.0.255 area 0','network 172.16.0.0 0.0.255.255 area 0'],
   r2:['router ospf 1','router-id 2.2.2.2','network 172.16.0.0 0.0.255.255 area 0'],
   r3:['router ospf 1','router-id 3.3.3.3','passive-interface Gi0/0/2','network 10.3.0.0 0.0.0.255 area 0','network 172.16.0.0 0.0.255.255 area 0']}},
  {id:'isis',label:'Integrated IS-IS Level-2 (wide metrics)',proto:'isis',topic:'isis',scale:'single CLNS session carries IPv4 + IPv6 + Segment Routing TLVs; Level-2 spans multiple area IDs seamlessly',cli:{
   r1:['router isis CORE','net 49.0001.0000.0000.0001.00','is-type level-2-only','metric-style wide','passive-interface Gi0/0/0','exit','interface Gi0/0/0','ip router isis CORE','interface Gi0/0/1','ip router isis CORE','isis network point-to-point','interface Gi0/0/2','ip router isis CORE','isis network point-to-point'],
   r2:['router isis CORE','net 49.0001.0000.0000.0002.00','is-type level-2-only','metric-style wide','exit','interface Gi0/0/0','ip router isis CORE','isis network point-to-point','interface Gi0/0/1','ip router isis CORE','isis network point-to-point'],
   r3:['router isis CORE','net 49.0002.0000.0000.0003.00','is-type level-2-only','metric-style wide','passive-interface Gi0/0/2','exit','interface Gi0/0/0','ip router isis CORE','isis network point-to-point','interface Gi0/0/1','ip router isis CORE','isis network point-to-point','interface Gi0/0/2','ip router isis CORE']}},
 ],
 recommended:'isis',
 verdict:{beginner:'Both protocols route around the cut automatically! Enterprises usually choose OSPF because everyone knows IP; service providers choose IS-IS because it scales cleanly and carries IPv4 and IPv6 together.',
  intermediate:'Notice CORE-3 is in area 49.0002 while CORE-1/2 are in 49.0001 — Level-2 IS-IS still forms one seamless backbone across area boundaries on links, and IIH hellos run over Layer 2 without IP.',
  expert:'IS-IS TLV extensibility (RFC 5305 wide metrics, RFC 5120 multi-topology IPv6, Segment Routing IS-IS extensions) and L2-encapsulated control plane make Level-2 IS-IS the dominant SP and hyperscale underlay IGP.'},
 whenOthers:{ospf:'Enterprise campuses and branches where engineers already standardize on OSPFv2/OSPFv3 and single-protocol IPv4 tooling.'},
 quiz:[{q:'Where does an area boundary sit in IS-IS compared with OSPF?',choices:['Inside an ABR router like OSPF','On the link between two routers (each router belongs wholly to one area)','Inside a BGP Route Reflector'],answer:1,explain:'In IS-IS an entire router has one area ID in its ISO NET, so area borders fall on links.'},
  {q:'Why do operators enable `metric-style wide` in IS-IS?',choices:['Narrow metrics cap interface cost at 63; wide metrics (RFC 5305) allow 24-bit costs and TE TLVs','To enable RIP redistribution','To disable authentication'],answer:0,explain:'Original ISO 10589 narrow metrics only allow 6-bit link metrics (max 63).'}]};

// 14 ── Default hello/dead timers vs BFD sub-second failover
const bfdLab:LabScenario={id:'bfd-timers',title:'Default OSPF timers (40 s) vs BFD (150 ms)',goal:'Detect a silent mid-span fault on the primary WAN path and converge onto the backup router in under a quarter of a second.',devices:6,
 story:{beginner:'When a switch or ISP box in the middle freezes without dropping your link light, OSPF waits 40 seconds before switching paths. BFD catches it in 0.15 seconds.',intermediate:'Compare default OSPF 10 s / 40 s timers against hardware-paced BFD (50 ms × 3 = 150 ms) on the exact same redundant core.',expert:'RFC 5880 BFD shares one forwarding-plane session across OSPF, IS-IS and BGP, cutting silent-failure blackholes from 40–180 s to ~150–200 ms without control-plane hello churn.'},
 setup:()=>board([host('pc1','HQ-APP',100,260,'10.10.0.10',M24,'10.10.0.1'),
  R('r1','HQ-1',360,260,{Cu1:{ip:'10.10.0.1',mask:M24},Cu2:{ip:'172.16.1.1'},Cu3:{ip:'172.16.2.1'}}),
  R('r2','TRANSIT-A',640,120,{Cu1:{ip:'172.16.1.2'},Cu2:{ip:'172.16.3.1'}}),
  R('r3','TRANSIT-B',640,400,{Cu1:{ip:'172.16.2.2'},Cu2:{ip:'172.16.4.1'}}),
  R('r4','DC-EDGE',920,260,{Cu1:{ip:'172.16.3.2'},Cu2:{ip:'172.16.4.2'},Cu3:{ip:'10.20.0.1',mask:M24}}),
  host('srv','DC-DB',1160,260,'10.20.0.10',M24,'10.20.0.1')],[
  wire('w0','pc1','Cu1','r1','Cu1',cat6),wire('w1','r1','Cu2','r2','Cu1',cat6),wire('w2','r1','Cu3','r3','Cu1',cat6),wire('w3','r2','Cu2','r4','Cu1',cat6),wire('w4','r3','Cu2','r4','Cu2',cat6),wire('w5','r4','Cu3','srv','Cu1',cat6)]),
 probes:[{from:'pc1',to:'10.20.0.10',label:'HQ-APP → DC-DB'}],
 failure:{label:'Silent freeze on TRANSIT-A (link light stays up)',kind:'node',apply:b=>({...b,devices:b.devices.map(d=>d.id==='r2'?{...d,power:false}:d)})},
 extra:b=>{const c=convergenceOf(b).find(x=>x.kind==='ospf');return {label:'Silent-fault convergence',value:c?fmtMs(c.failoverMs):'—'};},
 options:[
  {id:'ospf-default',label:'OSPF default timers (10 s / 40 s)',proto:'ospf',topic:'ospf',scale:'low CPU, 40 s blackhole on silent faults',cli:{
   r1:['router ospf 1','network 10.10.0.0 0.0.0.255 area 0','network 172.16.0.0 0.0.255.255 area 0'],
   r2:['router ospf 1','network 172.16.0.0 0.0.255.255 area 0'],
   r3:['interface Gi0/0/0','ip ospf cost 50','exit','router ospf 1','network 172.16.0.0 0.0.255.255 area 0'],
   r4:['router ospf 1','network 10.20.0.0 0.0.0.255 area 0','network 172.16.0.0 0.0.255.255 area 0']}},
  {id:'ospf-bfd',label:'OSPF + BFD (50 ms × 3)',proto:'bfd',topic:'bfd',scale:'one lightweight BFD session per link shared by OSPF, IS-IS and BGP (~200 ms failover)',cli:{
   r1:['interface Gi0/0/1','bfd interval 50 min_rx 50 multiplier 3','interface Gi0/0/2','bfd interval 50 min_rx 50 multiplier 3','exit','router ospf 1','bfd all-interfaces','network 10.10.0.0 0.0.0.255 area 0','network 172.16.0.0 0.0.255.255 area 0'],
   r2:['interface Gi0/0/0','bfd interval 50 min_rx 50 multiplier 3','interface Gi0/0/1','bfd interval 50 min_rx 50 multiplier 3','exit','router ospf 1','bfd all-interfaces','network 172.16.0.0 0.0.255.255 area 0'],
   r3:['interface Gi0/0/0','ip ospf cost 50','bfd interval 50 min_rx 50 multiplier 3','interface Gi0/0/1','bfd interval 50 min_rx 50 multiplier 3','exit','router ospf 1','bfd all-interfaces','network 172.16.0.0 0.0.255.255 area 0'],
   r4:['interface Gi0/0/0','bfd interval 50 min_rx 50 multiplier 3','interface Gi0/0/1','bfd interval 50 min_rx 50 multiplier 3','exit','router ospf 1','bfd all-interfaces','network 10.20.0.0 0.0.0.255 area 0','network 172.16.0.0 0.0.255.255 area 0']}},
 ],
 recommended:'ospf-bfd',
 verdict:{beginner:'With BFD enabled, HQ-1 notices TRANSIT-A stopped answering in 150 ms instead of 40 seconds — voice calls and database queries stay alive.',
  intermediate:'Default OSPF dropped 40 seconds of traffic during the silent fault; BFD (50 ms × 3 + 50 ms SPF = 200 ms) cut the outage 200× without cranking OSPF LSA timers.',
  expert:'Always pair BFD (`bfd interval 50 min_rx 50 multiplier 3` + `bfd all-interfaces` / `neighbor ... fall-over bfd`) on Ethernet/DWDM handoffs where L1 link-down will not propagate end to end.'},
 whenOthers:{'ospf-default':'Direct back-to-back dark fiber with no intermediate media converters or switches (where L1 LOS triggers immediate interface down), or low-end CPE without BFD offload.'},
 quiz:[{q:'Why use BFD instead of setting OSPF hello=1s dead=3s and BGP keepalive=1s hold=3s separately?',choices:['BFD runs one lightweight forwarding-plane session shared by all routing protocols and detects sub-second failures (~150 ms)','OSPF does not have a dead timer','BFD replaces IP addresses'],answer:0,explain:'One hardware-assisted BFD session notifies OSPF, IS-IS, BGP and static routes simultaneously in milliseconds.'}]};

// 15 ── Single server vs L4/L7 Load Balancer with health checks
const lbLab:LabScenario={id:'lb-vs-single-server',title:'Single web server vs L4/L7 Load Balancer (VIP + health checks)',goal:'Keep http://203.0.113.10 serving live HTTP pages even when WEB-1 crashes.',devices:6,
 story:{beginner:'If your website runs on one server and it crashes, the site is down. Put an F5 load balancer in front of two servers so visitors never notice a crash.',intermediate:'Compare a direct NAT port-forward to WEB-1 against an F5 BIG-IP Virtual Server (VIP 203.0.113.10:80) with an HTTP health monitor across WEB-1 and WEB-2.',expert:'Active L7 HTTP health monitors detect process hangs (not just NIC link-down) and drain failed pool members while SNAT Automap ensures symmetric return routing.'},
 setup:()=>board([host('cl','VISITOR',100,260,'203.0.113.50',M24,'203.0.113.1'),
  dev('sw1','switch','EXT-SW',320,260,{modelKey:'c9300-48p'}),
  dev('adc','firewall','BIGIP-1',560,260,{modelKey:'f5-r2800',net:{ifaces:{Fo1:{ip:'203.0.113.1',mask:M24,routed:true},Fo2:{ip:'10.20.1.1',mask:M24,routed:true}}}}),
  dev('sw2','switch','DMZ-SW',800,260,{modelKey:'c9300-48p'}),
  dev('srv1','server','WEB-1',1060,160,{modelKey:'r660',net:{host:{mode:'static',ip:'10.20.1.11',mask:M24,gateway:'10.20.1.1'},services:{http:{enabled:true,title:'WEB-1'}}}}),
  dev('srv2','server','WEB-2',1060,360,{modelKey:'r660',net:{host:{mode:'static',ip:'10.20.1.12',mask:M24,gateway:'10.20.1.1'},services:{http:{enabled:true,title:'WEB-2'}}}})],[
  wire('w0','cl','Cu1','sw1','Cu1',cat6),wire('w1','sw1','Fo1','adc','Fo1','om4-lc-lc'),wire('w2','adc','Fo2','sw2','Fo1','om4-lc-lc'),wire('w3','sw2','Cu1','srv1','Cu2',cat6),wire('w4','sw2','Cu2','srv2','Cu2',cat6)]),
 probes:[{from:'cl',to:'10.20.1.12',label:'Backend reachability'}],
 must:b=>{const r=createNetRuntime().request(b,'cl',{app:'http',target:'203.0.113.10'});return r.app.ok?{ok:true,why:''}:{ok:false,why:'HTTP VIP 203.0.113.10 failed'};},
 failure:{label:'WEB-1 crashes',kind:'node',apply:b=>({...b,devices:b.devices.map(d=>d.id==='srv1'?{...d,power:false}:d)})},
 extra:b=>{const r1=createNetRuntime().request(b,'cl',{app:'http',target:'203.0.113.10'}),r2=createNetRuntime().request({...b,devices:b.devices.map(d=>d.id==='srv1'?{...d,power:false}:d)},'cl',{app:'http',target:'203.0.113.10'});return {label:'HTTP VIP after WEB-1 crash',value:r1.app.ok&&r2.app.ok?'✓ 200 OK (served by WEB-2)':'✕ 503 / timeout'};},
 options:[
  {id:'single-vip',label:'VIP pinned to WEB-1 only (no pool redundancy)',proto:'lb',topic:'load-balancer',scale:'1 server = single point of failure and 1× capacity',cli:{},prep:b=>{let x=b,s=initialCli;for(const l of ['tmsh create /ltm pool SINGLE members add { 10.20.1.11:80 } monitor http','tmsh create /ltm virtual VS_WEB destination 203.0.113.10:80 ip-protocol tcp pool SINGLE source-address-translation { type automap }']){const r=runLiveCli(x,'adc',s,l);x=r.board;s=r.session;}return x;},equiv:{adc:['tmsh create /ltm pool SINGLE members add { 10.20.1.11:80 } monitor http','tmsh create /ltm virtual VS_WEB destination 203.0.113.10:80 pool SINGLE']}},
  {id:'active-pool',label:'F5 LTM Pool (WEB-1 + WEB-2) + HTTP monitor',proto:'lb',topic:'load-balancer',scale:'add N servers to WEB_POOL without changing client DNS or firewall rules',cli:{},prep:b=>{let x=b,s=initialCli;for(const l of ['tmsh create /ltm pool WEB_POOL members add { 10.20.1.11:80 10.20.1.12:80 } monitor http load-balancing-mode round-robin','tmsh create /ltm virtual VS_WEB destination 203.0.113.10:80 ip-protocol tcp pool WEB_POOL source-address-translation { type automap }']){const r=runLiveCli(x,'adc',s,l);x=r.board;s=r.session;}return x;},equiv:{adc:['tmsh create /ltm pool WEB_POOL members add { 10.20.1.11:80 10.20.1.12:80 } monitor http load-balancing-mode round-robin','tmsh create /ltm virtual VS_WEB destination 203.0.113.10:80 pool WEB_POOL source-address-translation { type automap }']}},
 ],
 recommended:'active-pool',
 verdict:{beginner:'When WEB-1 powered off, the F5 load balancer noticed its HTTP health check failed and sent every visitor to WEB-2 automatically.',
  intermediate:'Pinning the VIP to one server failed as soon as WEB-1 died; the two-member pool doubled capacity in normal operation and survived WEB-1’s outage with zero client DNS change.',
  expert:'Always pair multi-member pools with application-layer health monitors (`/healthz` 200 OK) and SNAT Automap (or inline default-gateway routing) so return TCP segments traverse the ADC state table.'},
 whenOthers:{'single-vip':'Lab/staging targets where downtime during maintenance is acceptable.'},
 quiz:[{q:'Why does an F5 BIG-IP virtual server often enable `source-address-translation { type automap }` (SNAT)?',choices:['So backend servers send reply packets back through the BIG-IP even when the BIG-IP is not their default gateway','To encrypt DNS','To disable health checks'],answer:0,explain:'SNAT rewrites the client source IP to the BIG-IP internal Self-IP, guaranteeing symmetric return traffic.'}]};

// 16 ── Unencrypted public routing vs IPsec VTI encrypted tunnel
const ipsecLab:LabScenario={id:'public-vs-ipsec-vti',title:'Public routing vs Site-to-Site IPsec VTI over an untrusted ISP',goal:'Carry private 10.10.0.0/24 ↔ 10.20.0.0/24 branch traffic across an ISP that drops RFC 1918 addresses and encrypt it in transit.',devices:5,
 story:{beginner:'You cannot send private 10.x.x.x office packets straight onto the public internet — ISPs drop them and anyone could read them. An IPsec tunnel wraps them in an encrypted public envelope.',intermediate:'Compare static routes toward the ISP (which has no RFC 1918 routes) against a route-based IPsec VTI (`Tunnel0`, `tunnel mode ipsec ipv4`, AES-256 + SHA-256 + MSS clamping).',expert:'Route-based IPsec VTI encapsulates private packets inside ESP (IP protocol 50) between public WAN endpoints and clamps TCP MSS (`ip tcp adjust-mss 1360`) to avoid ESP fragmentation.'},
 setup:()=>board([host('hpc','HQ-PC',100,260,'10.10.0.10',M24,'10.10.0.1'),
  dev('hq','router','HQ-RTR',360,260,{net:{ifaces:{Cu1:{ip:'10.10.0.1',mask:M24},Cu2:{ip:'198.51.100.2',mask:P30}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'198.51.100.1'}]}}),
  dev('isp','router','PUBLIC-ISP',640,260,{net:{ifaces:{Cu1:{ip:'198.51.100.1',mask:P30},Cu2:{ip:'203.0.113.1',mask:P30}}}}),
  dev('br','router','BR-RTR',920,260,{net:{ifaces:{Cu1:{ip:'203.0.113.2',mask:P30},Cu2:{ip:'10.20.0.1',mask:M24}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'203.0.113.1'}]}}),
  host('bpc','BR-PC',1180,260,'10.20.0.10',M24,'10.20.0.1')],[
  wire('w1','hpc','Cu1','hq','Cu1',cat6),wire('w2','hq','Cu2','isp','Cu1',cat6),wire('w3','isp','Cu2','br','Cu1',cat6),wire('w4','br','Cu2','bpc','Cu1',cat6)]),
 probes:[{from:'hpc',to:'10.20.0.10',label:'HQ-PC (10.10.0.10) → BR-PC (10.20.0.10)'}],
 options:[
  {id:'plain-isp',label:'Plain default route to ISP (no tunnel)',proto:'static',topic:'static-route',scale:'zero crypto config — and completely broken across the public internet',cli:{
   hq:['ip route 10.20.0.0 255.255.255.0 198.51.100.1'],br:['ip route 10.10.0.0 255.255.255.0 203.0.113.1']}},
  {id:'ipsec-vti',label:'Route-based IPsec VTI (AES-256 + SHA-256)',proto:'vpn',topic:'acl',scale:'clean virtual interface (`Tunnel0`) ready for static routes, OSPF or BGP per branch',cli:{
   hq:['crypto isakmp policy 10','encryption aes 256','hash sha256','authentication pre-share','group 14','exit','crypto isakmp key VpnKey!2026 address 203.0.113.2','crypto ipsec transform-set TS esp-aes 256 esp-sha256-hmac','exit','crypto ipsec profile PROF','set transform-set TS','set pfs group14','exit','interface Tunnel0','ip address 10.255.255.1 255.255.255.252','ip mtu 1400','ip tcp adjust-mss 1360','tunnel source Gi0/0/1','tunnel destination 203.0.113.2','tunnel mode ipsec ipv4','tunnel protection ipsec profile PROF','exit','ip route 10.20.0.0 255.255.255.0 Tunnel0'],
   br:['crypto isakmp policy 10','encryption aes 256','hash sha256','authentication pre-share','group 14','exit','crypto isakmp key VpnKey!2026 address 198.51.100.2','crypto ipsec transform-set TS esp-aes 256 esp-sha256-hmac','exit','crypto ipsec profile PROF','set transform-set TS','set pfs group14','exit','interface Tunnel0','ip address 10.255.255.2 255.255.255.252','ip mtu 1400','ip tcp adjust-mss 1360','tunnel source Gi0/0/0','tunnel destination 198.51.100.2','tunnel mode ipsec ipv4','tunnel protection ipsec profile PROF','exit','ip route 10.10.0.0 255.255.255.0 Tunnel0']}},
 ],
 recommended:'ipsec-vti',
 verdict:{beginner:'PUBLIC-ISP dropped the raw 10.20.0.10 packet immediately because private addresses do not exist on the internet. IPsec VTI wrapped it inside an encrypted public packet (198.51.100.2 → 203.0.113.2) and delivered it safely.',
  intermediate:'Route-based IPsec VTI gives you a real routed `Tunnel0` interface (no brittle crypto-map ACL matrices) with AES-256 confidentiality, SHA-256 integrity, and `ip tcp adjust-mss 1360` to prevent fragmentation.',
  expert:'Prefer IPsec VTI (`tunnel mode ipsec ipv4`) over legacy crypto maps so you can run BGP/OSPF + BFD directly over Tunnel interfaces; use DMVPN or SD-WAN when scaling past ~20–30 spoke sites.'},
 whenOthers:{'plain-isp':'Only on a private leased dark-fiber or MPLS L3VPN circuit where the provider explicitly routes your private prefixes (and even then, MACsec/IPsec is still needed for confidentiality).'},
 quiz:[{q:'Why do engineers configure `ip mtu 1400` and `ip tcp adjust-mss 1360` on an IPsec VTI Tunnel interface?',choices:['ESP + outer IP headers add ~50–80 bytes of overhead, so clamping TCP MSS prevents mid-path DF fragmentation drops','To speed up IKE Phase 1','To allow broadcast ARP'],answer:0,explain:'Clamping TCP SYN MSS ensures end hosts send segments that fit inside 1500 bytes even after ESP encryption headers are added.'}]};

export const PROTOCOL_LAB:LabScenario[]=[twoOffices,branch,twoIsps,gateway,lacpStp,campus40,voicePath,dcFabric,bgpAttrs,vrfLab,nacModes,mcSnoop,isisVsOspf,bfdLab,lbLab,ipsecLab];
export const labScenario=(id:string)=>PROTOCOL_LAB.find(s=>s.id===id);
/** All quiz questions of the lab, in order (the end-of-lab quiz). */
export const labQuiz=():QuizQuestion[]=>PROTOCOL_LAB.flatMap(s=>s.quiz);
/** Comparison table rows for the UI: one row per option, the measured columns, the recommended one flagged. */
export function comparisonTable(s:LabScenario,results:LabResult[]){
 const cols=['Works',...(s.failure?[`After: ${s.failure.label}`,'Recovers (link down)','Recovers (silent fault)']:[]),'Config lines',s.learnedOf?.label??'Routes learned',...(s.extra?[results[0]?.extra?.label??'']:[]),'Path','As it grows'];
 const rows=results.map(r=>({option:r.label,recommended:r.option===s.recommended,cells:[r.works?'✓':`✕ ${r.failed.join(', ')}`,...(r.after?[r.after.works?'✓ still works':'✕ broken',r.after.linkDown,r.after.silent]:[]),String(r.lines),String(r.learned),...(r.extra?[r.extra.value]:[]),r.path.join(' → ')||'—',r.scale]}));
 return {cols,rows};
}
/** The board for "Try on the map": the scenario's starting board with one option configured (or none). */
export function labBoard(scenarioId:string,optionId?:string):Board{const s=labScenario(scenarioId);if(!s)throw new Error(`Unknown scenario ${scenarioId}`);const b=s.setup();const o=optionId?s.options.find(x=>x.id===optionId):undefined;return o?applyOption(b,o).board:b;}
