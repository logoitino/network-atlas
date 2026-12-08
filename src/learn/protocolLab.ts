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

export type LabProto='static'|'floating-static'|'rip'|'ospf'|'eigrp'|'ebgp'|'ibgp'|'none'|'hsrp'|'stp'|'lacp'|'routing'|'pbr';
export type LabOption={id:string;label:string;proto:LabProto;/** CLI per device (typed in order, privileged, inside configure terminal) */cli:Record<string,string[]>;/** board edits that are not CLI (host gateway) */prep?:(b:Board)=>Board;
 /** how config grows when the network grows — shown in the comparison */scale:string;topic?:WhyTopic};
export type LabFailure={label:string;apply:(b:Board)=>Board;/** 'link' = a cable cut (the routers see link-down); 'node' = a device dies (neighbours notice by timers) */kind:'link'|'node'};
export type LabScenario={id:string;title:string;goal:string;story:Record<LearnerLevel,string>;devices:number;setup:()=>Board;probes:{from:string;to:string;label:string}[];failure?:LabFailure;
 options:LabOption[];recommended:string;verdict:Record<LearnerLevel,string>;whenOthers:Record<string,string>;quiz:QuizQuestion[];/** an extra measured column (capacity, delay, ECMP paths …) */extra?:(b:Board)=>{label:string;value:string};
 /** projected numbers at a bigger size (DC fabric) */project?:{label:string;rows:{option:string;value:string}[]}};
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
 return {board:bb,errors,lines};
}
/** Routers an echo request crosses (device names, in order). */
export function pathOf(b:Board,from:string,ip:string):string[]{
 try{const r=createNetRuntime().ping(b,from,ip,{count:2}) as {events?:{device:string;kind?:string;summary?:string}[]};const out:string[]=[];
  for(const e of r.events??[]){if(e.kind!=='ICMP'||!/echo request/i.test(e.summary??''))continue;const d=b.devices.find(x=>x.id===e.device);if(!d||!(d.kind==='router'||d.kind==='firewall'||(d.kind==='switch'&&d.net?.ipRouting)))continue;
   if(out.at(-1)===d.name)continue;if(out.includes(d.name))break;out.push(d.name);}
  return out;}catch{return [];}
}
const LEARNED=new Set(['O','R','D','B','D EX','O E2','O E1','O N2','R*','D*']);
const learnedRoutes=(b:Board)=>b.devices.filter(d=>d.kind==='router'||d.net?.ipRouting).reduce((n,d)=>n+routesFor(b,d.id).filter(r=>LEARNED.has(r.code)).length,0);
const fmtMs=(ms:number)=>ms<1000?`${ms} ms`:`${Math.round(ms/100)/10} s`;
/** Failover after `failure` for an option: link-down and silent-failure times from the engine's timer model. */
function timing(o:LabOption,b:Board,f:LabFailure,worksAfter:boolean):{linkDown:string;silent:string}{
 const kinds:Record<string,ConvItem['kind'][]>={ospf:['ospf'],eigrp:['eigrp'],rip:['rip'],ebgp:['bgp'],ibgp:['bgp'],hsrp:['hsrp','vrrp']};
 const items=(()=>{try{return convergenceOf(b);}catch{return [];}})().filter(x=>(kinds[o.proto]??[]).includes(x.kind));const silentMs=items.length?Math.max(...items.map(x=>x.failoverMs)):undefined;
 if(!worksAfter)return {linkDown:'never — until someone reconfigures it',silent:'never'};
 switch(o.proto){
  case 'static':case 'routing':case 'pbr':return {linkDown:'only if a backup route exists',silent:'never — a static route cannot see a fault beyond the cable'};
  case 'floating-static':return {linkDown:'< 1 s (the primary leaves with the interface)',silent:'never — the link stays up, so the primary stays installed (add IP SLA tracking)'};
  case 'rip':return {linkDown:'≤ 30 s (next periodic update)',silent:silentMs?fmtMs(silentMs)+' (routes age out)':'up to 240 s'};
  case 'ospf':return {linkDown:'< 1 s (link-down + SPF)',silent:silentMs?fmtMs(silentMs)+' (dead interval)':'40 s'};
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
 const failed=s.probes.filter(p=>!reach(b,p.from,p.to)).map(p=>p.label);
 const res:LabResult={option:o.id,label:o.label,proto:o.proto,works:!failed.length,failed,path:pathOf(b,s.probes[0].from,s.probes[0].to),lines:a.lines,learned:learnedRoutes(b),errors:a.errors,scale:o.scale,...(s.extra?{extra:s.extra(b)}:{})};
 if(s.failure){const fb=s.failure.apply(b);const ok=s.probes.every(p=>reach(fb,p.from,p.to));res.after={works:ok,path:pathOf(fb,s.probes[0].from,s.probes[0].to),...timing(o,b,s.failure,ok)};}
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
  {q:'What decides which HSRP router is active?',choices:['The lowest IP','Priority, then the highest IP; preempt lets the higher priority take it back','Whichever booted first, always'],answer:1,explain:'Priority + preempt make the choice deterministic.'}]};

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

export const PROTOCOL_LAB:LabScenario[]=[twoOffices,branch,twoIsps,gateway,lacpStp,campus40,voicePath,dcFabric];
export const labScenario=(id:string)=>PROTOCOL_LAB.find(s=>s.id===id);
/** All quiz questions of the lab, in order (the end-of-lab quiz). */
export const labQuiz=():QuizQuestion[]=>PROTOCOL_LAB.flatMap(s=>s.quiz);
/** Comparison table rows for the UI: one row per option, the measured columns, the recommended one flagged. */
export function comparisonTable(s:LabScenario,results:LabResult[]){
 const cols=['Works',...(s.failure?[`After: ${s.failure.label}`,'Recovers (link down)','Recovers (silent fault)']:[]),'Config lines','Routes learned',...(s.extra?[results[0]?.extra?.label??'']:[]),'Path','As it grows'];
 const rows=results.map(r=>({option:r.label,recommended:r.option===s.recommended,cells:[r.works?'✓':`✕ ${r.failed.join(', ')}`,...(r.after?[r.after.works?'✓ still works':'✕ broken',r.after.linkDown,r.after.silent]:[]),String(r.lines),String(r.learned),...(r.extra?[r.extra.value]:[]),r.path.join(' → ')||'—',r.scale]}));
 return {cols,rows};
}
/** The board for "Try on the map": the scenario's starting board with one option configured (or none). */
export function labBoard(scenarioId:string,optionId?:string):Board{const s=labScenario(scenarioId);if(!s)throw new Error(`Unknown scenario ${scenarioId}`);const b=s.setup();const o=optionId?s.options.find(x=>x.id===optionId):undefined;return o?applyOption(b,o).board:b;}
