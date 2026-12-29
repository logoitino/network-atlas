/* Context-aware bridge between Network Builder / Data Center and the Certification Exam Center (#exams).
   Inspects the active device's live running configuration (strictly typed against NetConfig & Device),
   cables, and role to surface immediately relevant CCNA & CCNP exam questions right beside the user's work,
   and manages clean Builder -> Exam Center handoff. Pure. */
import {EXERCISE_SKILLS,type SkillId} from '../exercises/skills.ts';
import {loadSeenExamIds} from './examState.ts';
import type {Board,Device} from '../board.ts';
import {ALL_EXAM_ITEMS,type ExamItem,type ExamTrackId} from './examCenter.ts';

export interface ExamTopicMatch{
 topic:string;
 label:string;
 reason:string;
}

export interface ExamFocusHandoff{
 topics:string[];
 label:string;
 deviceName?:string;
 /** Practise exactly these questions (what was missed), instead of the topics. */
 itemIds?:string[];
 /** How many questions; 12 when not given. */
 max?:number;
}

const TOPIC_LABELS:Record<string,string>={
 bgp:'BGP & Dual-ISP Policy',
 ospf:'OSPF Routing',
 hsrp:'HSRP / VRRP Gateway Redundancy',
 acl:'ACLs & Traffic Filtering',
 nat:'NAT & PAT Overload',
 dhcp:'DHCP & Relay',
 ipv6:'IPv6 & SLAAC',
 trunk:'802.1Q Trunks & Native VLAN',
 vlan:'VLANs & Inter-VLAN SVIs',
 stp:'Spanning Tree (STP / RSTP)',
 etherchannel:'LACP EtherChannel',
 security:'L2/SSH Security & AAA',
 wireless:'Wireless & WLC / WPA3',
 optics:'Fiber Optics & Transceivers',
 qos:'QoS & Voice Priority',
 services:'NTP, Syslog & SNMP',
 routing:'Routing, LPM & Static Routes',
 subnetting:'IPv4 Subnetting & Addressing',
 arp:'ARP & Default Gateway',
 hardware:'PoE, Power & Hardware',
};

/** Inspect a device (and its board links) to rank the most relevant CCNA/CCNP exam topics the learner is working on right now. */
export function detectDeviceExamTopics(board:Board,device?:Device):ExamTopicMatch[]{
 const out:ExamTopicMatch[]=[];
 const push=(topic:string,reason:string)=>{
  if(!out.some(x=>x.topic===topic))out.push({topic,label:TOPIC_LABELS[topic]??topic,reason});
 };

 if(device){
  const n=device.net;
  const ifaces=Object.values(n?.ifaces??{});
  const svis=Object.values(n?.svis??{});
  const loopbacks=Object.values(n?.loopbacks??{});
  const profiles=Object.values(device.portProfiles??{});
  const links=board.cables.filter(c=>c.a.device===device.id||c.b.device===device.id);

  if(n?.bgp)push('bgp',`${device.name} is running BGP`);
  if(n?.ospf||n?.ospfv3)push('ospf',`${device.name} is running OSPF`);
  if(ifaces.some(x=>x.standby&&Object.keys(x.standby).length>0)||svis.some(x=>x.standby&&Object.keys(x.standby).length>0))
   push('hsrp',`${device.name} has FHRP (HSRP/VRRP) configured`);
  if((n?.acls&&Object.keys(n.acls).length>0)||(n?.ipv6Acls&&Object.keys(n.ipv6Acls).length>0))
   push('acl',`${device.name} has Access Control Lists`);
  if(n?.nat)push('nat',`${device.name} is running NAT / PAT`);
  if(
   (n?.dhcpPools&&n.dhcpPools.length>0)||
   (n?.ipv6DhcpPools&&n.ipv6DhcpPools.length>0)||
   (n?.helpers&&Object.keys(n.helpers).length>0)||
   ifaces.some(x=>Boolean(x.helper)||Object.values(x.sub??{}).some(sb=>Boolean(sb.helper)))||
   svis.some(x=>Boolean(x.helper))
  )push('dhcp',`${device.name} handles DHCP pools or relay`);
  if(
   n?.ipv6Routing||n?.host6||n?.ospfv3||n?.ripng||
   (n?.ipv6Routes&&n.ipv6Routes.length>0)||
   ifaces.some(x=>Boolean(x.ipv6))||svis.some(x=>Boolean(x.ipv6))||loopbacks.some(x=>Boolean(x.ipv6))
  )push('ipv6',`${device.name} has IPv6 configured`);
  if(n?.portChannels&&Object.keys(n.portChannels).length>0)push('etherchannel',`${device.name} has EtherChannel bundles`);
  if(profiles.some(p=>p.mode==='trunk'))push('trunk',`${device.name} carries 802.1Q trunk ports`);
  if((n?.vlans&&Object.keys(n.vlans).length>0)||svis.length>0)push('vlan',`${device.name} uses VLANs / SVIs`);
  if(n?.stp||(n?.stpVlan&&Object.keys(n.stpVlan).length>0)||n?.mst||n?.stpDefaults)
   push('stp',`${device.name} has Spanning Tree configured`);
  if(n?.dhcpSnooping||n?.vty||ifaces.some(x=>Boolean(x.portSecurity)))
   push('security',`${device.name} uses SSH / L2 security controls`);
  if((n?.ssids&&n.ssids.length>0)||device.kind==='ap')push('wireless',`${device.name} serves Wi-Fi / wireless`);
  if(n?.routes&&n.routes.length>0)push('routing',`${device.name} has static routes`);
  if(links.some(c=>c.media==='fiber'))push('optics',`${device.name} has fiber optic uplinks`);

  // Role-based fallbacks so even an unconfigured device surfaces relevant foundational exam questions
  if(device.kind==='switch'){push('vlan','Switch VLAN fundamentals');push('stp','Switch loop prevention');push('trunk','Switch trunking');}
  else if(device.kind==='router'){push('routing','Router forwarding & LPM');push('ospf','Dynamic routing');push('nat','WAN edge NAT/PAT');}
  else if(device.kind==='firewall'){push('acl','Firewall filtering & ACLs');push('nat','Edge NAT/PAT');push('security','Security hardening');}
  else if(device.kind==='ap'){push('wireless','Wi-Fi channels & WPA3');push('hardware','PoE power budget');}
  else if(device.kind==='workstation'||device.kind==='server'||device.kind==='phone'){push('arp','Host ARP & default gateway');push('subnetting','IPv4 subnetting & mask');push('dhcp','DHCP lease assignment');}
  else if(device.kind==='patch'||device.kind==='power'){push('optics','Structured cabling & fiber');push('hardware','Rack power & PoE');}
 }

 if(!out.length){
  push('routing','Core routing fundamentals');
  push('vlan','VLAN & switching basics');
  push('subnetting','IPv4 subnetting');
 }
 return out.slice(0,5);
}

/** Return the top matching CCNA & CCNP exam questions for the active device (preferring single-choice for compact inline cards unless singleOnly=false). */
export function suggestExamItemsForDevice(
 board:Board,
 device?:Device,
 opts:{max?:number;singleOnly?:boolean}={},
):{matches:ExamTopicMatch[];items:ExamItem[]}{
 const max=opts.max??6;
 const matches=detectDeviceExamTopics(board,device);
 const topicRank=new Map(matches.map((m,i)=>[m.topic,i]));
 const pool=ALL_EXAM_ITEMS.filter(it=>(!opts.singleOnly||it.format==='single')&&topicRank.has(it.topic));
 const sorted=[...pool].sort((a,b)=>{
  const ra=topicRank.get(a.topic)??99,rb=topicRank.get(b.topic)??99;
  if(ra!==rb)return ra-rb;
  return Number(Boolean(b.exhibit))-Number(Boolean(a.exhibit));
 });
 return {matches,items:sorted.slice(0,max)};
}

/** Return all CCNA & CCNP items matching a topic list (used when jumping from Network Builder into Exam Center). */
export function examItemsForTopics(topics:readonly string[],max=12):ExamItem[]{
 const set=new Set(topics);
 const matched=ALL_EXAM_ITEMS.filter(it=>set.has(it.topic));
 // questions with a situation teach the most, and ones not asked lately come before repeats (a drill used to be the same first 12 every time)
 const seen=new Set([...new Set(matched.map(it=>it.track))].flatMap(t=>loadSeenExamIds(t)));
 return [...matched].sort((a,b)=>Number(seen.has(a.id))-Number(seen.has(b.id))||Number(Boolean(b.situation))-Number(Boolean(a.situation))).slice(0,Math.max(1,max));
}

// One-shot handoff store: Network Builder Inspector / Search -> Exam Center (#exams)
let pendingFocus:ExamFocusHandoff|null=null;
export function requestExamFocus(f:ExamFocusHandoff):void{pendingFocus=f;}
export function consumeExamFocus():ExamFocusHandoff|null{const out=pendingFocus;pendingFocus=null;return out;}

let pendingTrack:ExamTrackId|null=null;
const trackSubs=new Set<(id:ExamTrackId)=>void>();
export function requestExamTrack(id:ExamTrackId):void{
 if(trackSubs.size>0){pendingTrack=null;for(const fn of trackSubs)fn(id);}
 else pendingTrack=id;
}
export function consumeExamTrack():ExamTrackId|null{const out=pendingTrack;pendingTrack=null;return out;}
export function subscribeExamTrack(fn:(id:ExamTrackId)=>void):()=>void{trackSubs.add(fn);return()=>{trackSubs.delete(fn);};}

const SKILL_TOPICS:Partial<Record<SkillId,string[]>>={hardware:['hardware'],management:['security','services'],'services-l7':['services'],cabling:['cabling','optics'],optics:['optics'],racking:['hardware'],power:['hardware'],switching:['vlan','trunk'],vlans:['vlan','trunk'],stp:['stp'],etherchannel:['etherchannel'],routing:['routing'],ospf:['ospf'],services:['dhcp','nat'],security:['acl','security'],troubleshooting:['routing','trunk'],traffic:['qos'],datacenter:['vxlan','hardware']};
/** What an exercise is about, where its skills are wider or its questions sit under a broader topic: topics, or words the question must contain. */
const EXERCISE_TOPICS:Record<string,string[]|RegExp>={
 'meet-your-switch':['hardware','cabling'],'first-boot':/\bSSH\b|Telnet|VTY/i,'mgmt-address':/\bSSH\b|Telnet|VTY|gateway's address|same subnet/i,'secure-ssh':/\bSSH\b|Telnet|VTY|TACACS/i,'switch-basics':/\bSSH\b|VTY|access switch|MAC address/i,
 'name-things':/\bDNS\b/,'time-and-logs':/\bNTP\b|syslog/i,'web-page':/\bDNS\b|HTTPS?\b|\bTCP\b/,'seven-layers':/\bOSI\b|Layer [1-4]\b|\bTCP\b/,'rack-and-stack':['hardware','cabling'],
 'vtp-basics':/\bVTP\b|trunk/i,'mst-vlan-loadbalance':['stp'],'iosxe-vxlan-evpn':['vxlan'],'router-on-a-stick':['vlan','trunk'],'l3-switch-svi':/\bSVI|Layer 3 switch|interface Vlan/i,'rip-v2':['routing'],'eigrp-basics':['eigrp'],'eigrp-summary-variance':['eigrp'],'ppp-chap':['routing'],
 'ebgp-peering':['bgp'],'bgp-te-rr':['bgp'],'dual-isp-campus':['bgp','nat'],'hsrp-tracking':['hsrp','fhrp'],'isis-sp-core':/IS-IS|Router.ID|link-state/i,'ipv6-ospfv3-dualstack':['ipv6','ospf'],'vrf-lite-segmentation':['vrf'],'vrf-mpls-l3vpn':['mpls','vrf'],'multicast-pim-igmp':/multicast packet|IGMP|\bPIM\b/i,'wan-5g-bfd-failover':/\bBFD\b|floating|IP SLA/i,'pppoe-dialer':['nat','routing'],
 'ipv6-slaac':['ipv6'],'dai-arp-security':/\bARP\b/,'port-security':/port security/i,'dhcp-snooping':/snooping|ARP Inspection/i,'load-balancer-vip':['load-balancing'],'ipsec-gre-vpn':['vpn','ipsec'],'gre-over-ipsec-ospf':['vpn'],'firewall-zones':['acl','nat'],'ise-dot1x-nac':/802\.1X|RADIUS|\bISE\b/i,'wlc-wpa3-enterprise':['wireless'],
 'ts-host-gateway':['arp'],'ts-fiber-down':['optics','cabling'],'traffic-bottleneck':/QoS|queue|How fast|oversubscription/i,'traffic-voice':/voice|VoIP|\bEF\b/i,'qos-voice':/voice|VoIP|\bEF\b/i,'ccie-ei-capstone':['ospf','bgp','stp','vpn'],
 'orv3-sled-install':['hardware','optics'],'dc-rack-power':['hardware'],'dc-orv3-rack':['hardware','optics'],'dc-rsw-bringup':['optics','hardware'],'dc-fboss-dark-optic':['optics','cabling'],'vxlan-evpn-leaf-spine':['vxlan'],
};
const EASY_FIRST=['ccna-200-301','ccnp-encor-350-401','ccnp-enarsi-300-410','arista-ace-a','arista-ace-p'];
/** Up to `max` questions to end an exercise with: those that send the learner to it, then its subject. Fewer when only a few fit. */
export function examItemsForExercise(ex:{id:string;level:string},max=5):string[]{
 const about=EXERCISE_TOPICS[ex.id]??(EXERCISE_SKILLS[ex.id]??[]).flatMap(s=>SKILL_TOPICS[s]??[]),dc=(EXERCISE_SKILLS[ex.id]??[]).includes('datacenter'),easy=ex.level==='Starter'||ex.level==='Core';
 const own=(i:ExamItem)=>i.labLink?.kind==='exercise'&&i.labLink.ref===ex.id,fits=(i:ExamItem)=>Array.isArray(about)?about.includes(i.topic):about.test([i.q,...(i.answer!==undefined?[i.choices![i.answer]]:(i.answers??[]).map(k=>i.choices![k])),...(i.pairs??[]).flatMap(p=>[p.left,p.right])].join(' ')) /* the question and its answer; a word in a wrong choice does not make it the subject */;
 const seen=new Set([...new Set(ALL_EXAM_ITEMS.map(i=>i.track))].flatMap(t=>loadSeenExamIds(t))),level=(i:ExamItem)=>easy?EASY_FIRST.indexOf(i.track):0;
 return ALL_EXAM_ITEMS.filter(i=>own(i)||(fits(i)&&(dc||!i.track.startsWith('arista-'))))
  .sort((a,b)=>Number(own(b))-Number(own(a))||Number(seen.has(a.id))-Number(seen.has(b.id))||level(a)-level(b)||Number(Boolean(b.situation))-Number(Boolean(a.situation))||(Array.isArray(about)?about.indexOf(a.topic)-about.indexOf(b.topic):0)).slice(0,max).map(i=>i.id);
}
