/* Context-aware live Pop Quizzes shown while doing any practical exercise or build guide in GuidePanel2.
   Matches the active step's text/topic against CCNA + core QUIZ pools, rotates cleanly on "Next question",
   and always supports "Show me the answer" when the learner is unsure. */
import {QUIZ,type QuizQuestion} from './quiz.ts';
import {CCNA_QUESTIONS} from './ccna.ts';

export interface PopQuizItem{
 id:string;
 topic:string;
 q:string;
 choices:string[];
 answer:number;
 explain:string;
 verifyCmd?:string;
}

const POP_KEY='atlas.popquiz.v1';

export function loadPopQuizEnabled():boolean{
 try{return localStorage.getItem(POP_KEY)!=='0';}catch{return true;}
}

export function savePopQuizEnabled(on:boolean):void{
 try{localStorage.setItem(POP_KEY,on?'1':'0');}catch{/* private mode */}
}

const TOPIC_RULES:[RegExp,string][]=[
 [/\bbgp\b|remote-as|local-pref|as-path|ebgp|ibgp/i,'bgp'],
 [/\bospf\b|area\s*0|router-id/i,'ospf'],
 [/\bhsrp\b|\bvrrp\b|standby|virtual gateway/i,'hsrp'],
 [/\bacl\b|access-list|access-group|wildcard/i,'acl'],
 [/\bdhcp\b|helper-address|lease|pool/i,'dhcp'],
 [/\bnat\b|\bpat\b|overload|inside|outside/i,'nat'],
 [/\bipv6\b|slaac|fe80|ndp/i,'ipv6'],
 [/\barp\b|default gateway|mac address/i,'arp'],
 [/\btrunk\b|802\.1q|native vlan|allowed vlan/i,'trunk'],
 [/\bvlan\b|switchport access|svi\b/i,'vlan'],
 [/\bstp\b|spanning-tree|portfast|bpdu|root bridge/i,'stp'],
 [/\blacp\b|etherchannel|port-channel|channel-group/i,'etherchannel'],
 [/port-security|snooping|\bssh\b|transport input|enable secret/i,'security'],
 [/optic|sfp|qsfp|fiber|fibre|os2|om4|wavelength|pon\b/i,'optics'],
 [/cable|patch|cat6|rj-45|plug|connect/i,'cabling'],
 [/power|psu|pdu|rack|poe\b|led\b/i,'hardware'],
 [/shutdown|no shut|interface|up\/down/i,'interfaces'],
 [/subnet|cidr|\/24|\/26|\/30|mask|ip address|ping/i,'subnetting'],
 [/route|routing|next-hop|static/i,'routing'],
 [/\bqos\b|dscp|voice|ntp|syslog|snmp/i,'qos'],
 [/wi-?fi|wireless|802\.11|capwap|wlc|wpa[23]|ssid|channel\s*1/i,'wireless'],
 [/rest\b|json|yaml|yang|netconf|ansible|sd-wan|sdn|controller|api/i,'automation'],
];

const EXTRA_QUIZ:Record<string,PopQuizItem[]>={
 bgp:[
  {id:'pq-bgp-1',topic:'bgp',q:'Why does a dual-homed enterprise run eBGP to two ISPs instead of static routes?',choices:['BGP encrypts internet packets','BGP dynamically withdraws/reroutes your public prefix on ISP failure and lets you steer traffic policy','Static routes cannot carry HTTPS','BGP replaces ARP on LANs'],answer:1,explain:'eBGP lets your AS advertise its own public prefixes to multiple providers, fail over automatically when an ISP link drops, and control outbound/inbound path policy.',verifyCmd:'show ip bgp summary'},
  {id:'pq-bgp-2',topic:'bgp',q:'Which transport protocol and TCP port does BGP use to establish neighbor sessions?',choices:['UDP port 520','TCP port 179','IP protocol 89','UDP port 1985'],answer:1,explain:'BGP establishes reliable peering sessions over TCP port 179 (eBGP between different ASNs; iBGP within the same AS).',verifyCmd:'show ip bgp summary'},
 ],
 ospf:[
  {id:'pq-ospf-1',topic:'ospf',q:'In OSPF, which area is the mandatory backbone that all other areas connect to?',choices:['Area 1','Area 0','Area 51','Area 255'],answer:1,explain:'OSPF requires Area 0 (backbone) to prevent inter-area routing loops; all non-backbone areas connect to Area 0.',verifyCmd:'show ip ospf neighbor'},
 ],
 hsrp:[
  {id:'pq-hsrp-1',topic:'hsrp',q:'If the primary HSRP router (priority 110) reboots and comes back online, why might it remain Standby instead of taking back Active?',choices:['HSRP preempt is disabled by default — you must configure "standby <group> preempt"','Priority 110 is lower than default 100','HSRP only allows one failover per day','Standby routers ignore higher priority even with preempt'],answer:0,explain:'By default HSRP preemption is OFF; without "standby <group> preempt", the recovered higher-priority router stays Standby until the current Active fails.',verifyCmd:'show standby brief'},
 ],
 ipv6:[
  {id:'pq-ipv6-1',topic:'ipv6',q:'What prefix length is standard for an Ethernet LAN subnet using IPv6 SLAAC?',choices:['/32','/48','/64','/126'],answer:2,explain:'SLAAC (RFC 4862) requires a /64 subnet prefix so hosts can form a 64-bit interface identifier from Router Advertisements.',verifyCmd:'show ipv6 interface brief'},
 ],
};

function poolForTopic(topic:string):PopQuizItem[]{
 const out:PopQuizItem[]=[];
 const add=(item:PopQuizItem)=>{if(!out.some(x=>x.q===item.q))out.push(item);};
 for(const q of CCNA_QUESTIONS){
  if(q.topic===topic||(topic==='subnetting'&&q.topic==='subnetting')||(topic==='vlan'&&q.topic==='trunk')||(topic==='qos'&&q.topic==='services'))
   add({id:q.id,topic:q.topic,q:q.q,choices:[...q.choices],answer:q.answer,explain:q.explain,verifyCmd:q.verifyCmd});
 }
 for(const x of EXTRA_QUIZ[topic]??[])add(x);
 const qKey=topic==='subnetting'?'ip-addressing':topic;
 const base:QuizQuestion[]=QUIZ[qKey]??[];
 base.forEach((q,i)=>add({id:`qz-${qKey}-${i}`,topic:qKey,q:q.q,choices:[...q.choices],answer:q.answer,explain:q.explain}));
 return out;
}

/** Pick a context-relevant pop quiz for the learner's current practical step; `offset` rotates through questions cleanly. */
export function popQuizForStep(step:{id:string;phase:string;title:string;detail?:string;why?:string;do?:{summary?:string;cli?:{lines?:readonly string[]}}},offset=0):PopQuizItem{
 const text=`${step.title} ${step.detail??''} ${step.why??''} ${step.do?.summary??''} ${(step.do?.cli?.lines??[]).join(' ')} ${step.phase}`;
 const matched:string[]=[];
 for(const [re,topic] of TOPIC_RULES)if(re.test(text)&&!matched.includes(topic))matched.push(topic);
 const pool:PopQuizItem[]=[];
 for(const t of matched)for(const q of poolForTopic(t))if(!pool.some(x=>x.q===q.q))pool.push(q);
 // Fallback to general CCNA fundamentals if a step is generic (e.g., "Save config")
 if(!pool.length)for(const q of CCNA_QUESTIONS)pool.push({id:q.id,topic:q.topic,q:q.q,choices:[...q.choices],answer:q.answer,explain:q.explain,verifyCmd:q.verifyCmd});
 const idx=Math.abs(Math.floor(offset))%pool.length;
 return pool[idx];
}
