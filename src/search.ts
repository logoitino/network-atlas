/* Shared pure-TypeScript search & ranking engine across all Network Atlas screens:
   Guided Exercises (67), CCIE EI 16-technology track, Day-One Guided Lessons (12), Learning Path chapters,
   Built-in Lab Topologies, Protocol Labs (16), Troubleshooting Academy tickets, Career Path levels,
   Skill Drill decks, Certification Exam Center, How-To guides, Missions, and Field Handbook. */
import type {Exercise} from './exercises/types.ts';
import {EXERCISES} from './exercises/index.ts';
import {CCIE_EI_TECHNOLOGIES,type CcieTechItem} from './exercises/ccieTrack.ts';
import {EXERCISE_SKILLS,SKILLS} from './exercises/skills.ts';
import {DAY_ONE,LADDER,type LadderItem} from './learn/dayOne.ts';
import {VISUAL_TOPICS,requestVisualTopic} from './learn/visualLab.ts';
import {LAB_PRESETS,type LabPreset} from './labs.ts';
import {PROTOCOL_LAB} from './learn/protocolLab.ts';
import {TICKETS,type Ticket} from './learn/academy.ts';
import {CAREER_LEVELS,type CareerLevel} from './learn/career.ts';
import {DRILL_DECKS} from './learn/drills.ts';
import {ALL_EXAM_ITEMS,EXAM_TRACKS,type ExamItem,type ExamTrackId} from './learn/examCenter.ts';
import {MNEMONIC_CARDS} from './learn/memoryArcade.ts';
import {OPTICS_LESSONS,requestOpticsLesson} from './learn/opticsGuide.ts';
import {howToCards} from './learn/howtos.ts';
import {MISSIONS} from './learn/mission.ts';
import {handbook as studioHandbook} from './ui/studio/studioData.ts';
import {isMac} from './ui/keys.ts';

/** Domain synonym & protocol alias table so learners find items whether they type acronyms, IEEE standards, or plain English. */
const SYNONYMS:Record<string,string[]>={
 lacp:['etherchannel','port-channel','802.3ad','lag','bundle','channel-group'],
 etherchannel:['lacp','port-channel','802.3ad','lag','channel-group'],
 '802.3ad':['lacp','etherchannel','port-channel'],
 trunk:['802.1q','dot1q','native vlan','subinterface'],
 dot1q:['802.1q','trunk','router-on-a-stick','vlan'],
 '802.1q':['dot1q','trunk','vlan'],
 stp:['spanning tree','spanning-tree','rstp','mst','mstp','pvst','portfast','bpdu','802.1d','802.1w','802.1s'],
 rstp:['stp','spanning tree','rapid-pvst','802.1w'],
 mst:['mstp','802.1s','spanning tree','stp','instance'],
 fhrp:['hsrp','vrrp','glbp','standby','virtual gateway','first-hop'],
 hsrp:['fhrp','standby','vrrp','gateway'],
 vrrp:['fhrp','hsrp','gateway'],
 glbp:['fhrp','hsrp','gateway'],
 vpn:['ipsec','gre','tunnel','ike','isakmp','esp','wireguard','vti'],
 gre:['tunnel','ipsec','vpn','protocol 47'],
 ipsec:['vpn','ike','isakmp','esp','vti','gre'],
 evpn:['vxlan','nve','nve1','vni','vtep','l2vpn','leaf-spine'],
 vxlan:['evpn','nve','nve1','vni','vtep'],
 dot1x:['802.1x','radius','ise','nac','mab','wpa3'],
 '802.1x':['dot1x','radius','ise','nac'],
 nat:['pat','overload','masquerade','snat'],
 pat:['nat','overload'],
 acl:['access-list','firewall','filter','permit','deny'],
 svi:['interface vlan','inter-vlan','layer 3 switch','ip routing'],
 ipv6:['slaac','ospfv3','dhcpv6','ndp','link-local','dual-stack'],
 slaac:['ipv6','autoconfig','router advertisement'],
 ospf:['ospfv2','ospfv3','area 0','abr','lsa','spf'],
 isis:['is-is','clns','iso','net 49'],
 'is-is':['isis','clns','level-2'],
 mpls:['ldp','l3vpn','vpnv4','label','vrf'],
 vrf:['vrf-lite','l3vpn','multi-tenant','route-target'],
 multicast:['pim','pim-sm','igmp','rp-address','mroute','239.'],
 pim:['multicast','igmp','rp-address','sparse-mode'],
 qos:['dscp','llq','class-map','policy-map','priority','voice'],
 dhcp:['helper-address','relay','pool','ipconfig','lease'],
 wifi:['wireless','wlan','ssid','wpa2','wpa3','access point','wlc'],
 sonic:['ocp','vtysh','frr','wedge','minipack','clos'],
};

function escRe(s:string):string{return s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');}

/** Score `query` against `primary` (title/name) and `secondary` (summary/tags/commands). Returns -1 when any token fails to match. */
export function matchSearch(query:string,primary:string,secondary=''):number{
 const qq=query.trim().toLowerCase();
 if(!qq)return 0;
 const p=primary.toLowerCase(),sec=secondary.toLowerCase();
 if(p===qq)return 1200;
 const tokens=qq.split(/\s+/).filter(Boolean);
 let total=p.startsWith(qq)?450:(qq.length>=4&&p.includes(qq))?180:0;
 for(const tok of tokens){
  const alts=[tok,...(SYNONYMS[tok]??[])];
  let best=-1;
  for(const cand of alts){
   const isOrig=cand===tok,short=cand.length<=3;
   const wb=short?new RegExp(`(^|[^a-z0-9])${escRe(cand)}($|[^a-z0-9])`):new RegExp(`(^|[^a-z0-9])${escRe(cand)}`);
   if(p===cand)best=Math.max(best,isOrig?320:200);
   else if(!short&&p.startsWith(cand))best=Math.max(best,isOrig?240:150);
   else if(wb.test(p))best=Math.max(best,isOrig?195:130);
   else if(!short&&p.includes(cand))best=Math.max(best,isOrig?130:85);
   else if(wb.test(sec))best=Math.max(best,isOrig?75:50);
   else if(!short&&sec.includes(cand))best=Math.max(best,isOrig?45:30);
  }
  if(best<0)return -1;
  total+=best;
 }
 return total-Math.min(25,p.length/8);
}

/** Rank and filter arbitrary items using `matchSearch`, preserving original order when `query` is blank. */
export function rankByQuery<T>(items:readonly T[],query:string,primary:(item:T)=>string,secondary?:(item:T)=>string):T[]{
 const q=query.trim();
 if(!q)return [...items];
 return items
  .map((item,idx)=>({item,idx,s:matchSearch(q,primary(item),secondary?secondary(item):'')}))
  .filter(x=>x.s>=0)
  .sort((a,b)=>b.s-a.s||a.idx-b.idx)
  .map(x=>x.item);
}

const ccieByEx=new Map<string,string>();
for(const t of CCIE_EI_TECHNOLOGIES){
 ccieByEx.set(t.exerciseId,`${ccieByEx.get(t.exerciseId)??''} ccie ei ${t.name} ${t.domain} ${t.blurb}`);
}

function exerciseSearchBlob(e:Exercise):string{
 const sk=(EXERCISE_SKILLS[e.id]??[]).map(k=>`${k} ${SKILLS[k]?.label??''}`).join(' ');
 const tasks=e.tasks.map(t=>`${t.title} ${t.hint??''} ${t.why??''}`).join(' ');
 return [e.id,e.level,e.track,e.summary,e.concept??'',(e.objectives??[]).join(' '),sk,ccieByEx.get(e.id)??'',tasks].join(' ');
}

export function searchExercises(query:string,list:readonly Exercise[]=EXERCISES):Exercise[]{
 return rankByQuery(list,query,e=>e.title,exerciseSearchBlob);
}

export function searchCcieTechnologies(query:string,list:readonly CcieTechItem[]=CCIE_EI_TECHNOLOGIES):CcieTechItem[]{
 return rankByQuery(list,query,t=>t.name,t=>{
  const ex=EXERCISES.find(e=>e.id===t.exerciseId);
  return `${t.domain} ${t.blurb} ccie ei ${ex?`${ex.title} ${ex.summary}`:''}`;
 });
}

export function searchDayOne(query:string){
 return rankByQuery(DAY_ONE,query,l=>`Lesson ${l.n}: ${l.title}`,l=>`${l.intro} ${l.win} ${l.terms.join(' ')} ${l.steps.map(s=>`${s.title} ${s.why}`).join(' ')}`);
}

export function searchLadderStages(query:string){
 const q=query.trim();
 if(!q)return LADDER.map(st=>({...st,matchedItems:st.items}));
 return LADDER.map(st=>{
  const stageHit=matchSearch(q,st.title,`${st.blurb} ${st.proof}`)>=120;
  const matchedItems=stageHit?st.items:rankByQuery(st.items,q,i=>i.title,i=>`${st.title} ${i.kind} ${i.ref}`);
  return {...st,matchedItems};
 }).filter(st=>st.matchedItems.length>0);
}

export function searchLabs(query:string,list:readonly LabPreset[]=LAB_PRESETS):LabPreset[]{
 return rankByQuery(list,query,l=>l.label,l=>`${l.id} ${l.sub??''} ${l.message}`);
}

export function searchProtocolLabs(query:string){
 return rankByQuery(PROTOCOL_LAB,query,x=>x.title,x=>`${x.id} ${x.goal} ${x.story.beginner} ${x.options.map(o=>o.label).join(' ')}`);
}

export function searchTickets(query:string,list:readonly Ticket[]=TICKETS):Ticket[]{
 return rankByQuery(list,query,t=>t.title,t=>`${t.id} ${t.tier} ${t.symptom} ${t.reporter}`);
}

export function searchCareerLevels(query:string,list:readonly CareerLevel[]=CAREER_LEVELS):CareerLevel[]{
 return rankByQuery(list,query,l=>`Level ${l.n}: ${l.title}`,l=>`${l.role} ${l.summary} ${l.objectives.map(o=>`${o.label} ${o.why}`).join(' ')} ${l.concepts.map(c=>c.label).join(' ')} ${l.drill.title}`);
}

export function searchDrillDecks(query:string){
 return rankByQuery(DRILL_DECKS,query,d=>d.title,d=>`${d.id} ${d.layer} ${d.summary} ${d.lab.label}`);
}

export function searchExamBank(query:string,trackId?:ExamTrackId):ExamItem[]{
 const pool=trackId?ALL_EXAM_ITEMS.filter(x=>x.track===trackId):ALL_EXAM_ITEMS;
 return rankByQuery(pool,query,x=>`${x.domain} · ${x.q}`,x=>`${x.id} ${x.track} ${x.exhibit??''} ${(x.choices??[]).join(' ')} ${x.explain}`);
}

export type QuickSearchHit={
 id:string;
 category:'Guided exercise'|'Guided lesson'|'Lab topology'|'Protocol lab'|'How-to guide'|'Exam track'|'Memory hook'|'Optics lesson';
 title:string;
 sub:string;
 action:
  |{kind:'exercise';id:string}
  |{kind:'dayone';lessonId:string;title:string}
  |{kind:'lab';labId:string;name:string}
  |{kind:'protolab';scenario:string}
  |{kind:'howto';scenarioId:string;title:string}
  |{kind:'exams';trackId:ExamTrackId}
  |{kind:'arcade'}
  |{kind:'optics';lessonId?:string};
};

/** Fast unified search results for the Start Screen & quick-jump bars (returns top ranked labs, lessons, exercises & guides). */
export function searchStartHub(query:string,limit=12):QuickSearchHit[]{
 const q=query.trim();
 if(!q)return [];
 const candidates:{hit:QuickSearchHit;keywords:string}[]=[
  ...DAY_ONE.map(l=>({
   hit:{id:`d1-${l.id}`,category:'Guided lesson' as const,title:`Day 1 · Lesson ${l.n}: ${l.title}`,sub:l.intro,action:{kind:'dayone' as const,lessonId:l.id,title:l.title}},
   keywords:`day one lesson ${l.n} guided lesson beginner ${l.terms.join(' ')} ${l.win}`,
  })),
  ...EXERCISES.map(e=>({
   hit:{id:`ex-${e.id}`,category:'Guided exercise' as const,title:e.title,sub:`${e.level} · ${e.track} · ~${e.minutes} min — ${e.summary}`,action:{kind:'exercise' as const,id:e.id}},
   keywords:exerciseSearchBlob(e),
  })),
  ...LAB_PRESETS.map(l=>({
   hit:{id:`lab-${l.id}`,category:'Lab topology' as const,title:l.label,sub:l.sub??l.message,action:{kind:'lab' as const,labId:l.id,name:l.label}},
   keywords:`load lab topology preset ${l.id} ${l.sub??''} ${l.message}`,
  })),
  ...PROTOCOL_LAB.map(p=>({
   hit:{id:`plab-${p.id}`,category:'Protocol lab' as const,title:p.title,sub:p.goal,action:{kind:'protolab' as const,scenario:p.id}},
   keywords:`protocol lab compare ${p.id} ${p.options.map(o=>o.label).join(' ')}`,
  })),
  ...howToCards().map(h=>({
   hit:{id:`ht-${h.id}`,category:'How-to guide' as const,title:`How to: ${h.title}`,sub:`${h.level} · ~${h.minutes} min`,action:{kind:'howto' as const,scenarioId:h.id,title:h.title}},
   keywords:`how to guide build ${h.id} ${h.level}`,
  })),
  ...EXAM_TRACKS.map(t=>({
   hit:{id:`exm-${t.id}`,category:'Exam track' as const,title:`${t.code} — ${t.title}`,sub:t.subtitle,action:{kind:'exams' as const,trackId:t.id}},
   keywords:`exam certification quiz ${t.code} ${t.level} ${t.domains.map(d=>d.title).join(' ')}`,
  })),
  ...MNEMONIC_CARDS.map(m=>({
   hit:{id:`ma-${m.id}`,category:'Memory hook' as const,title:`Mnemonic: ${m.title}`,sub:m.hook,action:{kind:'arcade' as const}},
   keywords:`memory arcade mnemonic game fun remember ${m.category} ${m.hookSub}`,
  })),
  ...OPTICS_LESSONS.map(l=>({
   hit:{id:`op-${l.id}`,category:'Optics lesson' as const,title:`Optics: ${l.title}`,sub:l.idea,action:{kind:'optics' as const,lessonId:l.id}},
   keywords:`optics modules transceiver fiber fibre cable sfp qsfp ${l.points.join(' ')}`,
  })),
 ];
 return rankByQuery(candidates,q,c=>c.hit.title,c=>`${c.hit.category} ${c.hit.sub} ${c.keywords}`).slice(0,limit).map(c=>c.hit);
}

export type GlobalPaletteHandlers={
 openExercise:(id:string)=>void;
 openDayOne:(lessonId:string,title:string)=>void;
 openLab:(labId:string,label:string)=>void;
 openProtocolLab:(scenarioId?:string)=>void;
 openHowTo:(scenarioId:string,title:string)=>void;
 openMission:(missionId:string,title:string)=>void;
 openAcademy:(ticketId?:string)=>void;
 openDrill:(deckId?:string)=>void;
 openHandbook:(cardId?:string)=>void;
 openExams:(trackId?:ExamTrackId)=>void;
 openLearnPath:()=>void;
 openCoach:(tab?:'ask'|'ccna',query?:string)=>void;
 goWorkspace:(page:'career'|'exercises'|'guided'|'world'|'plans'|'network'|'datacenter'|'studio'|'exams'|'arcade'|'optics'|'visuals')=>void;
 openProjects:()=>void;
 openStart:()=>void;
 openLiveOps?:(tab?:'cli'|'json'|'collector')=>void;
};

/** Complete learning, lab & workspace items shared by CommandPalette on EVERY screen (both inside Builder and on shell pages). */
export function globalLearningPaletteItems(H:GlobalPaletteHandlers){
 const hbCards=(()=>{try{return studioHandbook.cards();}catch{return [];}})();
 return [
  // Workspaces & top-level screens
  {id:'ws-exercises',group:'Go to',label:'Guided exercises catalog (all 67 hands-on labs)',hint:'Learn ▾ ▸ Guided exercises',run:()=>H.goWorkspace('exercises')},
  {id:'ws-network',group:'Go to',label:'Network Builder',hint:'workspace',run:()=>H.goWorkspace('network')},
  {id:'ws-world',group:'Go to',label:'World — the 3D city & floor plans',hint:'workspace',run:()=>H.goWorkspace('world')},
  {id:'ws-plans',group:'Go to',label:'Plans — blueprint takeoff & cabling',hint:'workspace',run:()=>H.goWorkspace('plans')},
  {id:'ws-dc',group:'Go to',label:'Data Center — racks, power, cooling & optics',hint:'workspace',run:()=>H.goWorkspace('datacenter')},
  {id:'ws-studio',group:'Go to',label:'Project Studio — scope, BOM estimating, logistics & PDF export',hint:'workspace',run:()=>H.goWorkspace('studio')},
  {id:'ws-exams',group:'Go to',label:'Certification Exam Center (CCNA, CCNP & Arista)',hint:`${ALL_EXAM_ITEMS.length} questions`,run:()=>H.openExams()},
  {id:'ws-projects',group:'Go to',label:'Projects — save, open .atlas.json & recent projects',hint:isMac?'⌘S':'Ctrl S',run:()=>H.openProjects()},
  {id:'ws-start',group:'Go to',label:'Start screen — choose experience level',hint:'Home',run:()=>H.openStart()},

  // Live Ops (Operations side — strictly separated from Learn!)
  ...(H.openLiveOps?[
   {id:'lo-discover',group:'Live Ops',label:'Live Ops: Discover & Map Real Network (CLI / Collector JSON)',hint:'Auvik-style auto-map',run:()=>H.openLiveOps!('cli')},
   {id:'lo-collector',group:'Live Ops',label:'Live Ops: Download Read-Only Atlas Collector (SNMP / SSH)',hint:'atlas-collector.py',run:()=>H.openLiveOps!('collector')},
  ]:[]),

  // Learning hubs
  {id:'ws-visuals',group:'Learn',label:'Visual Lab — Access/Trunk/Native VLAN, NAT, STP, HSRP, ACL',hint:'6 interactive frame & config animations',run:()=>H.goWorkspace('visuals')},
  ...VISUAL_TOPICS.map(t=>({id:`vl-${t.id}`,group:'Learn',label:`Visual Lab: ${t.title}`,hint:`${t.category} · synced frame & CLI`,run:()=>{requestVisualTopic(t.id);H.goWorkspace('visuals');}})),
  {id:'ws-arcade',group:'Learn',label:'Memory Arcade — mnemonics, Match Blitz & CLI Rosetta games',hint:'16 hooks · 3 recall games',run:()=>H.goWorkspace('arcade')},
  {id:'ws-optics',group:'Learn',label:'Optics & Fiber — modules, cables and speeds',hint:'12 short lessons · which module?',run:()=>H.goWorkspace('optics')},
  {id:'l-path',group:'Learn',label:'Guided lessons & Learning path (Day one → Expert)',hint:'12 Day-one lessons · 8 chapters',run:()=>H.openLearnPath()},
  {id:'a-career',group:'Learn',label:'Career path (Home network → AI Data Center)',hint:'Learn ▾ ▸ Career path',run:()=>H.goWorkspace('career')},
  {id:'l-plab',group:'Learn',label:'Protocol Lab — which protocol and why?',hint:'16 side-by-side comparisons',run:()=>H.openProtocolLab()},
  {id:'l-drills',group:'Learn',label:'Skill drills — unlimited repetition',hint:'8 adaptive decks',run:()=>H.openDrill()},
  {id:'l-ac',group:'Learn',label:'Troubleshooting Academy',hint:'live incident tickets',run:()=>H.openAcademy()},
  {id:'l-hb',group:'Learn',label:'Field Handbook — tips from home to data center',hint:'reference cards',run:()=>H.openHandbook()},
  {id:'l-ask',group:'Learn',label:'Ask Network Atlas — BGP, Home/Enterprise build & Q&A',hint:'Interactive tutor',run:()=>H.openCoach('ask')},
  {id:'l-ccna',group:'Learn',label:'CCNA 200-301 Study Plan (24 lessons, labs + flashcards)',hint:'Study plan',run:()=>H.openCoach('ccna')},

  // All 12 Day-One Guided Lessons
  ...DAY_ONE.map(l=>({
   id:`d1-${l.id}`,
   group:'Guided lessons',
   label:`Day 1 · Lesson ${l.n}: ${l.title}`,
   hint:`Guided lesson · ${l.terms.slice(0,3).join(', ')}`,
   run:()=>H.openDayOne(l.id,l.title),
  })),

  // All 67 Guided Exercises (including all 16 CCIE EI labs + 23-node capstone)
  ...EXERCISES.map(e=>({
   id:`ex-${e.id}`,
   group:'Guided exercises',
   label:e.title,
   hint:`${e.level} · ${e.track} · ~${e.minutes} min · ${e.summary.slice(0,70)}`,
   run:()=>H.openExercise(e.id),
  })),

  // All Built-in Loadable Labs
  ...LAB_PRESETS.map(l=>({
   id:`lab-${l.id}`,
   group:'Labs',
   label:`Load lab: ${l.label}`,
   hint:l.sub??'Ready-to-explore topology',
   run:()=>H.openLab(l.id,l.label),
  })),

  // All 16 Protocol Lab Comparisons
  ...PROTOCOL_LAB.map(p=>({
   id:`plab-${p.id}`,
   group:'Protocol Lab',
   label:`Compare: ${p.title}`,
   hint:p.goal,
   run:()=>H.openProtocolLab(p.id),
  })),

  // How-to Build Guides & Missions
  ...howToCards().map(h=>({
   id:`h-${h.id}`,
   group:'How-to guides',
   label:`How to: ${h.title}`,
   hint:`${h.level} · ${h.minutes} min`,
   run:()=>H.openHowTo(h.id,h.title),
  })),
  ...MISSIONS.map(m=>({
   id:`mi-${m.id}`,
   group:'Missions',
   label:`Mission: ${m.title}`,
   hint:`${m.level} · ${m.minutes} min`,
   run:()=>H.openMission(m.id,m.title),
  })),

  // Troubleshooting Academy Tickets
  ...TICKETS.map(t=>({
   id:`tk-${t.id}`,
   group:'Troubleshooting Academy',
   label:`Ticket: ${t.title}`,
   hint:`${t.tier} · ${t.symptom.slice(0,68)}`,
   run:()=>H.openAcademy(t.id),
  })),

  // Skill Drill Decks & Exam Tracks
  ...DRILL_DECKS.map(d=>({
   id:`dr-${d.id}`,
   group:'Skill Drills',
   label:`Drill: ${d.title}`,
   hint:d.summary,
   run:()=>H.openDrill(d.id),
  })),
  ...EXAM_TRACKS.map(t=>({
   id:`exam-${t.id}`,
   group:'Exams',
   label:`Exam: ${t.code} — ${t.title}`,
   hint:t.subtitle,
   run:()=>H.openExams(t.id),
  })),

  // Memory Arcade Mnemonic Hooks
  ...MNEMONIC_CARDS.map(m=>({
   id:`ma-${m.id}`,
   group:'Memory Arcade',
   label:`Mnemonic: ${m.title}`,
   hint:m.hook,
   run:()=>H.goWorkspace('arcade'),
  })),

  // Optics & Fiber lessons
  ...OPTICS_LESSONS.map(l=>({id:`op-${l.id}`,group:'Optics & Fiber',label:`Optics: ${l.title}`,hint:l.idea,run:()=>{requestOpticsLesson(l.id);H.goWorkspace('optics');}})),

  // Field Handbook Reference Cards
  ...hbCards.map(c=>({
   id:`hb-${c.id}`,
   group:'Field Handbook',
   label:c.title,
   hint:`${c.phase} · ${c.level}`,
   run:()=>H.openHandbook(c.id),
  })),
 ];
}

export type {LadderItem};
