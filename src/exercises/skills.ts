/* Skills, mastery and learning path for the guided exercises. Pure functions over a Progress record the UI
   persists (best score, completion, hints/answers used, time). Mastery: answers shown and many hints lower a
   score; a skill is "unlocked" once at least one exercise of every prerequisite skill is completed. */
import type {ExerciseTask} from './types.ts';

export type SkillId='hardware'|'management'|'services-l7'|'cabling'|'optics'|'racking'|'switching'|'vlans'|'stp'|'etherchannel'|'routing'|'ospf'|'services'|'security'|'troubleshooting'|'traffic'|'datacenter'|'power';
export type Skill={label:string;description:string;prereqs:SkillId[];icon:string};

/** Icons are 24×24 single-path SVG `d` strings (stroke or fill, currentColor). */
export const SKILLS:Record<SkillId,Skill>={
 hardware:{label:'Hardware',description:'Know a device\'s parts: power, PSUs, fans, ports and status LEDs.',prereqs:[],icon:'M3 6h18v8H3zM6 10h2M10 10h2M17 9.5a1 1 0 1 0 0 .01M6 17h12M9 14v3M15 14v3'},
 management:{label:'Management',description:'First boot, management addresses and secure remote access.',prereqs:['hardware'],icon:'M4 5h16v11H4zM8 20h8M12 16v4M7 9l3 2-3 2M12 13h4'},
 'services-l7':{label:'Application services',description:'DNS, NTP, syslog, SNMP and web: the services users and operators rely on.',prereqs:['management'],icon:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18'},
 cabling:{label:'Cabling',description:'Choose and plug the right copper or fiber cable; read link lights.',prereqs:[],icon:'M4 7h4v4H4zM16 13h4v4h-4zM8 9h3a2 2 0 0 1 2 2v2a2 2 0 0 0 2 2h1'},
 racking:{label:'Rack & stack',description:'Plan rack elevations, count U, mount gear without overlaps.',prereqs:[],icon:'M5 3h14v18H5zM5 8h14M5 13h14M5 18h14M8 5.5h2M8 10.5h2M8 15.5h2'},
 optics:{label:'Optics',description:'Pick DAC, SR or LR by distance and match optics and fiber at both ends.',prereqs:['cabling'],icon:'M3 12h6M15 12h6M9 9h6v6H9zM12 4v3M12 17v3'},
 switching:{label:'Switch basics',description:'Navigate the CLI, secure and save a switch, manage ports.',prereqs:['cabling'],icon:'M3 8h18v8H3zM6 12h1M9 12h1M12 12h1M15 12h1M18 12h1'},
 vlans:{label:'VLANs & trunks',description:'Split broadcast domains, assign access ports, carry VLANs on 802.1Q trunks.',prereqs:['switching'],icon:'M4 6h7v5H4zM13 6h7v5h-7zM4 13h7v5H4zM13 13h7v5h-7z'},
 stp:{label:'Spanning tree',description:'Control the root bridge, find blocked ports, protect edge ports.',prereqs:['vlans'],icon:'M12 3v5M12 8l-6 6M12 8l6 6M6 14v4M18 14v4M4 18h4M16 18h4'},
 etherchannel:{label:'EtherChannel',description:'Bundle parallel links with LACP into one logical port.',prereqs:['stp'],icon:'M3 9h18M3 12h18M3 15h18M7 6v12M17 6v12'},
 routing:{label:'IP routing',description:'Gateways, inter-VLAN routing, static and default routes.',prereqs:['vlans'],icon:'M12 3l3 3h-2v4h-2V6H9zM3 14h6v6H3zM15 14h6v6h-6zM12 10v2M6 14v-2h12v2'},
 ospf:{label:'OSPF',description:'Dynamic routing: neighbors, router-IDs, learned and ECMP routes.',prereqs:['routing'],icon:'M5 5a2 2 0 1 0 0 .01M19 5a2 2 0 1 0 0 .01M12 19a2 2 0 1 0 0 .01M7 5h10M6 7l5 10M18 7l-5 10'},
 services:{label:'Network services',description:'DHCP pools and relay, NAT/PAT to the internet.',prereqs:['routing'],icon:'M4 5h16v6H4zM4 13h16v6H4zM7 8h.01M7 16h.01M11 8h6M11 16h6'},
 security:{label:'Security',description:'Access lists and switch port security.',prereqs:['routing'],icon:'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6zM9 12l2 2 4-4'},
 troubleshooting:{label:'Troubleshooting',description:'Work bottom-up from Layer 1 to routing to find and fix faults.',prereqs:['vlans','routing'],icon:'M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM14.5 14.5L20 20M8 10h4'},
 traffic:{label:'Traffic & capacity',description:'Read utilization, loss and jitter; size links and paths.',prereqs:['routing'],icon:'M3 20h18M6 16v-4M10 16V8M14 16v-6M18 16V5'},
 power:{label:'Power & cooling',description:'A/B feeds, N+1, busbar and BBU hold-up, airflow and blanking.',prereqs:['racking'],icon:'M13 2L5 13h6l-1 9 8-11h-6z'},
 datacenter:{label:'Data center fabric',description:'OCP RSW/FSW Clos fabric, ORv3 racks, ECMP and SONiC operations.',prereqs:['optics','racking'],icon:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6zM10 7h4M7 10v4M17 10v4M10 17h4'},
};
export const SKILL_IDS=Object.keys(SKILLS) as SkillId[];

export const EXERCISE_SKILLS:Record<string,SkillId[]>={
 'meet-your-switch':['hardware'],
 'first-boot':['management'],
 'mgmt-address':['management'],
 'secure-ssh':['management'],
 'name-things':['services-l7'],
 'time-and-logs':['services-l7','management'],
 'web-page':['services-l7'],
 'seven-layers':['services-l7','troubleshooting'],
 'rack-and-stack':['racking'],
 'cable-small-office':['cabling'],
 'optics-101':['optics','cabling'],
 'patch-panel-cabling':['cabling','optics'],
 'switch-basics':['management','security'],
 'ipv6-slaac':['routing','services'],'rip-v2':['routing'],'eigrp-basics':['routing'],'vtp-basics':['vlans'],'dhcp-snooping':['security','services'],'hsrp-tracking':['routing'],'dual-isp-campus':['routing','etherchannel','troubleshooting'],'qos-voice':['traffic'],'ppp-chap':['routing','security'],'pppoe-dialer':['services','routing'],
 'vlans-access':['vlans'],
 'trunk-native':['vlans','switching'],
 'stp-root-portfast':['stp'],
 'etherchannel-lacp':['etherchannel'],
 'router-on-a-stick':['routing','vlans'],
 'l3-switch-svi':['routing'],
 'static-routes':['routing'],
 'ospf-single-area':['ospf'],
 'ebgp-peering':['routing'],
 'dhcp-relay':['services'],
 'nat-pat':['services'],
 'acl-extended':['security'],
 'firewall-zones':['security','services'],
 'port-security':['security','switching'],
 'ts-trunk-vlans':['troubleshooting','vlans'],
 'ts-host-gateway':['troubleshooting','routing'],
 'ts-fiber-down':['troubleshooting','optics'],
 'traffic-bottleneck':['traffic'],
 'traffic-voice':['traffic','routing'],
 'dc-rack-power':['power','datacenter'],
 'orv3-sled-install':['datacenter','power'],
 'dc-orv3-rack':['datacenter','power'],
 'dc-rsw-bringup':['datacenter','optics'],
 'dc-ecmp-plane-failure':['datacenter','traffic'],
 'dc-fboss-dark-optic':['datacenter','troubleshooting'],
 'ospf-multi-area':['ospf','routing'],
 'isis-sp-core':['routing'],
 'bgp-te-rr':['routing'],
 'vxlan-evpn-leaf-spine':['datacenter','switching'],
 'vrf-mpls-l3vpn':['routing'],
 'ipsec-gre-vpn':['security','routing'],
 'ise-dot1x-nac':['security','switching'],
 'dai-arp-security':['security','switching'],
 'multicast-pim-igmp':['routing','traffic'],
 'load-balancer-vip':['services','services-l7'],
 'wan-5g-bfd-failover':['routing','troubleshooting'],
 'wlc-wpa3-enterprise':['security','optics'],
 'gre-over-ipsec-ospf':['security','routing','ospf'],
 'iosxe-vxlan-evpn':['switching','vlans','routing'],
 'mst-vlan-loadbalance':['stp','vlans'],
 'vrf-lite-segmentation':['routing','security'],
 'ipv6-ospfv3-dualstack':['routing','ospf'],
 'eigrp-summary-variance':['routing'],
 'ccie-ei-capstone':['troubleshooting','routing','security'],
};

/** Exercises written but waiting on simulator features (kept in sync with PENDING in index.ts by a test). */
export const PENDING_IDS=new Set<string>([]);
const ALL_PATH:{stage:string;exercises:string[]}[]=[
 {stage:'Zero to network',exercises:['meet-your-switch','first-boot','mgmt-address','secure-ssh','switch-basics','name-things','time-and-logs','web-page','seven-layers']},
 {stage:'Foundations',exercises:['rack-and-stack','cable-small-office','optics-101','patch-panel-cabling']},
 {stage:'Switching',exercises:['vlans-access','trunk-native','stp-root-portfast','etherchannel-lacp','vtp-basics','mst-vlan-loadbalance','iosxe-vxlan-evpn']},
 {stage:'Routing',exercises:['router-on-a-stick','l3-switch-svi','static-routes','rip-v2','eigrp-basics','ppp-chap','ospf-single-area','ebgp-peering','hsrp-tracking','ospf-multi-area','eigrp-summary-variance','ipv6-ospfv3-dualstack','isis-sp-core','bgp-te-rr','vrf-lite-segmentation','vrf-mpls-l3vpn','multicast-pim-igmp','dual-isp-campus','wan-5g-bfd-failover']},
 {stage:'Services & security',exercises:['dhcp-relay','ipv6-slaac','dai-arp-security','pppoe-dialer','nat-pat','acl-extended','port-security','dhcp-snooping','load-balancer-vip','ipsec-gre-vpn','gre-over-ipsec-ospf','firewall-zones','ise-dot1x-nac','wlc-wpa3-enterprise']},
 {stage:'Troubleshooting',exercises:['ts-trunk-vlans','ts-host-gateway','ts-fiber-down','traffic-bottleneck','traffic-voice','qos-voice','ccie-ei-capstone']},
 {stage:'Data center',exercises:['orv3-sled-install','dc-rack-power','dc-orv3-rack','dc-rsw-bringup','vxlan-evpn-leaf-spine','dc-ecmp-plane-failure','dc-fboss-dark-optic']},
];
/** Ordered stages; every mapped exercise appears exactly once. */
const PATH=ALL_PATH.map(s=>({stage:s.stage,exercises:s.exercises.filter(id=>!PENDING_IDS.has(id))})).filter(s=>s.exercises.length);
export function learningPath():{stage:string;exercises:string[]}[]{return PATH.map(s=>({stage:s.stage,exercises:[...s.exercises]}));}
const ORDER=PATH.flatMap(s=>s.exercises);

export type ExerciseProgress={best:number;completedAt?:number;hintsUsed:number;answersShown:number;timeS:number};
export type Progress={exercises:Record<string,ExerciseProgress>};
/** Exercise updates own only their entry; the same store also holds career and learning history. */
export function recordExerciseProgress<T extends Progress>(cur:T,id:string,p:Omit<ExerciseProgress,'completedAt'>&{completed:boolean},now=Date.now()):Omit<T,'exercises'>&Progress{
 const prev=cur.exercises[id];return {...cur,exercises:{...cur.exercises,[id]:{best:Math.max(prev?.best??0,p.best),completedAt:prev?.completedAt??(p.completed?now:undefined),hintsUsed:Math.max(prev?.hintsUsed??0,p.hintsUsed),answersShown:Math.max(prev?.answersShown??0,p.answersShown),timeS:Math.max(prev?.timeS??0,p.timeS)}}};
}
export type SkillLevel=0|1|2|3;
export const LEVEL_LABEL:Record<SkillLevel,string>={0:'new',1:'learning',2:'practiced',3:'mastered'};

/** One exercise's contribution (0–1): best score, discounted for answers shown (−20 % each, floor 40 %) and hints (−5 % each, floor 70 %). */
export function exerciseScore(e:ExerciseProgress|undefined):number{
 if(!e)return 0;
 const best=Math.min(1,Math.max(0,e.best||0));
 const ans=Math.max(0.4,1-0.2*Math.max(0,e.answersShown||0)),hint=Math.max(0.7,1-0.05*Math.max(0,e.hintsUsed||0));
 return best*ans*hint;
}
const exercisesFor=(s:SkillId)=>ORDER.filter(id=>EXERCISE_SKILLS[id]?.includes(s));

export function mastery(p:Progress):Record<SkillId,{level:SkillLevel;score:number;done:number;total:number}>{
 const out={} as Record<SkillId,{level:SkillLevel;score:number;done:number;total:number}>;
 for(const s of SKILL_IDS){
  const ids=exercisesFor(s),total=ids.length;
  const done=ids.filter(id=>p.exercises[id]?.completedAt!==undefined).length;
  const score=total?Math.round(ids.reduce((a,id)=>a+exerciseScore(p.exercises[id]),0)/total*1000)/1000:0;
  const level:SkillLevel=done===0&&score===0?0:score>=0.85&&done===total?3:score>=0.5?2:1;
  out[s]={level,score,done,total};
 }
 return out;
}

/** A skill is unlocked once every prerequisite skill has at least one completed exercise (a prerequisite with no available exercise yet counts as met). */
export function unlocked(p:Progress,m=mastery(p)):Record<SkillId,boolean>{
 return Object.fromEntries(SKILL_IDS.map(s=>[s,SKILLS[s].prereqs.every(q=>m[q].done>0||m[q].total===0)])) as Record<SkillId,boolean>;
}
const completed=(p:Progress,id:string)=>p.exercises[id]?.completedAt!==undefined;

/** Up to 3 suggestions. Never a completed exercise while any exercise is still open; once everything is done, review the weakest. */
export function recommend(p:Progress):{exercise:string;reason:string}[]{
 const m=mastery(p),u=unlocked(p,m),open=ORDER.filter(id=>!completed(p,id));
 if(!open.length){
  return ORDER.map(id=>({id,s:exerciseScore(p.exercises[id]),e:p.exercises[id]})).sort((a,b)=>a.s-b.s||ORDER.indexOf(a.id)-ORDER.indexOf(b.id)).slice(0,3)
   .map(({id,e})=>({exercise:id,reason:e&&e.answersShown>0?`Review: you used the model answer ${e.answersShown} time${e.answersShown===1?'':'s'} — try it unaided.`:'Review: your weakest completed exercise — repeat it from memory.'}));
 }
 const ready=open.filter(id=>EXERCISE_SKILLS[id].every(s=>u[s]));
 const weakest=(id:string)=>Math.min(...EXERCISE_SKILLS[id].map(s=>m[s].score));
 // Inside a stage (the stage of the most recently completed exercise still has open work): its next exercise comes first.
 const last=Object.entries(p.exercises).filter(([id,e])=>e.completedAt!==undefined&&ORDER.includes(id)).sort((a,b)=>(b[1].completedAt??0)-(a[1].completedAt??0))[0]?.[0];
 const stage=last?PATH.find(st=>st.exercises.includes(last)):undefined;
 const nextInStage=stage?.exercises.find(id=>!completed(p,id));
 const lead=nextInStage?[{exercise:nextInStage,reason:`Next in ${stage!.stage}.`}]:[];
 const ranked=ready.filter(id=>id!==nextInStage).map(id=>({id,w:weakest(id),started:(p.exercises[id]?.best??0)>0}))
  .sort((a,b)=>Number(b.started)-Number(a.started)||a.w-b.w||ORDER.indexOf(a.id)-ORDER.indexOf(b.id));
 const out=[...lead,...ranked.slice(0,3-lead.length).map(({id,started})=>{const s=EXERCISE_SKILLS[id].reduce((x,y)=>m[y].score<m[x].score?y:x);
  return {exercise:id,reason:started?`Finish what you started — ${SKILLS[s].label} is ${LEVEL_LABEL[m[s].level]}.`:m[s].level===0?`Start ${SKILLS[s].label}: ${SKILLS[s].description}`:`Builds your weakest unlocked skill: ${SKILLS[s].label} (${LEVEL_LABEL[m[s].level]}).`};})];
 for(const id of open){
  if(out.length>=3)break;if(out.some(o=>o.exercise===id))continue;
  const need=[...new Set(EXERCISE_SKILLS[id].flatMap(s=>SKILLS[s].prereqs).filter(q=>m[q].done===0&&m[q].total>0))];
  out.push({exercise:id,reason:need.length?`Coming up — first complete a ${need.map(q=>SKILLS[q].label).join(' and ')} exercise.`:'Next on your learning path.'});
 }
 return out;
}

/** How much help to offer after `failedChecks` unsuccessful checks of this task. */
export function adaptiveHint(task:ExerciseTask,failedChecks:number):'none'|'nudge'|'hint'|'answer'{
 const n=Math.max(0,Math.floor(failedChecks||0));
 if(n<1)return 'none';
 if(n<2)return 'nudge';
 if(n<4)return task.hint?'hint':'nudge';
 return task.solution?.length?'answer':task.hint?'hint':'nudge';
}
