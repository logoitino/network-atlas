/* Procedural Skill Drills (unlimited repetition across all core networking layers, protocols, setups & builds).
   Every rep generates fresh subnets, VLANs, ASNs, priorities, optics, or faults from a deterministic PRNG so learners
   build true muscle memory instead of memorizing one static answer, backed by multi-angle feedback (Why, Verify CLI,
   Common trap, and a direct link to the matching hands-on lab on the map). Pure — unit-tested in tests/skill-drills.test.ts. */

export type DrillDeckId='subnetting'|'vlans'|'arp-l2'|'routing'|'redundancy'|'services'|'security'|'physical-dc';

export interface DrillLabLink{
 label:string;
 kind:'dayone'|'protolab'|'exercise'|'academy';
 ref:string;
}

export interface DrillDeck{
 id:DrillDeckId;
 title:string;
 layer:string;
 summary:string;
 lab:DrillLabLink;
}

export interface DrillQuestion{
 id:string;
 deck:DrillDeckId;
 rep:number;
 angle:string;
 prompt:string;
 choices:[string,string,string,string];
 answer:number;
 why:string;
 verifyCmd:string;
 trap:string;
}

export interface DeckRecord{attempts:number;correct:number;streak:number;bestStreak:number;lastRep?:number}
export type DrillProgress=Record<DrillDeckId,DeckRecord>;
export type MasteryLevel='new'|'practicing'|'solid'|'mastered';
export type DrillVendor='cisco'|'arista'|'juniper'|'aruba';
export const DRILL_VENDORS:{id:DrillVendor;label:string}[]=[
 {id:'cisco',label:'Cisco IOS'},
 {id:'arista',label:'Arista EOS'},
 {id:'juniper',label:'Junos'},
 {id:'aruba',label:'Aruba AOS-CX'},
];

export const DRILL_DECKS:DrillDeck[]=[
 {id:'subnetting',title:'IPv4 Subnetting & CIDR',layer:'L3',summary:'Network IDs, broadcasts, usable host counts, prefix sizing & same-subnet checks.',lab:{label:'Practice subnetting on map',kind:'dayone',ref:'repair'}},
 {id:'vlans',title:'VLANs, 802.1Q Trunks & Inter-VLAN',layer:'L2/L3',summary:'Access vs trunk tagging, native VLAN, allowed VLAN lists & Router-on-a-Stick/SVI.',lab:{label:'Build VLANs & trunks live',kind:'exercise',ref:'trunk-native'}},
 {id:'arp-l2',title:'ARP, Frames & Default Gateway',layer:'L2/L3',summary:'MAC rewrite vs IP preservation per hop, ARP broadcasts & gateway troubleshooting.',lab:{label:'Walk ARP & gateway live',kind:'dayone',ref:'arp-gateway'}},
 {id:'routing',title:'Routing: LPM, AD, Static, OSPF & BGP',layer:'L3',summary:'Longest prefix match, Administrative Distance, OSPF areas/cost & BGP path steering.',lab:{label:'Compare routing protocols',kind:'protolab',ref:'branch-failover'}},
 {id:'redundancy',title:'STP, LACP & HSRP / VRRP',layer:'L2/L3',summary:'Root election (24576/28672), PortFast/BPDU Guard, LACP negotiation & virtual gateways.',lab:{label:'Compare LACP vs STP live',kind:'protolab',ref:'lacp-vs-stp'}},
 {id:'services',title:'DHCP, DNS, NAT/PAT & IPv6',layer:'L3–L7',summary:'DORA & DHCP relay, PAT overloading, DNS lookups & IPv6 /64 SLAAC + link-local.',lab:{label:'Configure DHCP relay live',kind:'exercise',ref:'dhcp-relay'}},
 {id:'security',title:'ACLs, Wildcards, SSH & L2 Security',layer:'L2–L4',summary:'Standard vs extended ACL placement, implicit deny, wildcards, DAI & DHCP snooping.',lab:{label:'Practice ACL filtering live',kind:'exercise',ref:'acl-extended'}},
 {id:'physical-dc',title:'Fiber Optics, PoE, Cabling & DC Power',layer:'L1',summary:'SMF LR vs MMF SR, XGS-PON wavelengths, 100 m copper limit, PoE budgets & A+B feeds.',lab:{label:'Troubleshoot fiber & optics',kind:'exercise',ref:'ts-fiber-down'}},
];

/** Recommended Skill Drill decks for every Project Studio scale so projects teach the exact protocols they deploy. */
export const PROJECT_DRILL_DECKS:Record<'home'|'soho'|'branch'|'campus'|'datacenter'|'ai-pod',DrillDeckId[]>={
 home:['subnetting','arp-l2','services'],
 soho:['subnetting','vlans','services','security'],
 branch:['vlans','routing','services','security'],
 campus:['vlans','routing','redundancy','security'],
 datacenter:['routing','redundancy','physical-dc','security'],
 'ai-pod':['routing','physical-dc','redundancy'],
};

const DRILL_STORAGE_KEY='atlas.drills.v1';

export function emptyDrillProgress():DrillProgress{
 return Object.fromEntries(DRILL_DECKS.map(d=>[d.id,{attempts:0,correct:0,streak:0,bestStreak:0,lastRep:0}])) as DrillProgress;
}

export function loadDrillProgress():DrillProgress{
 const base=emptyDrillProgress();
 try{
  const raw=JSON.parse(localStorage.getItem(DRILL_STORAGE_KEY)??'null') as Partial<DrillProgress>|null;
  if(!raw||typeof raw!=='object')return base;
  for(const d of DRILL_DECKS){
   const r=raw[d.id];
   if(r&&typeof r.attempts==='number'&&typeof r.correct==='number')base[d.id]={attempts:Math.max(0,r.attempts),correct:Math.max(0,r.correct),streak:Math.max(0,r.streak??0),bestStreak:Math.max(0,r.bestStreak??0),lastRep:Math.max(0,Math.floor(r.lastRep??0))};
  }
 }catch{/* ignore storage errors */}
 return base;
}

export function saveDrillProgress(p:DrillProgress):void{
 try{localStorage.setItem(DRILL_STORAGE_KEY,JSON.stringify(p));}catch{/* ignore private mode */}
}

export function recordDrillAttempt(p:DrillProgress,deck:DrillDeckId,ok:boolean,rep?:number):DrillProgress{
 const cur=p[deck]??{attempts:0,correct:0,streak:0,bestStreak:0,lastRep:0};
 const streak=ok?cur.streak+1:0;
 const lastRep=rep!==undefined?Math.max(0,Math.floor(rep)+1):(cur.lastRep??0)+1;
 return {...p,[deck]:{attempts:cur.attempts+1,correct:cur.correct+(ok?1:0),streak,bestStreak:Math.max(cur.bestStreak,streak),lastRep}};
}

/** Pick the next deck for adaptive Mixed Review: prioritizes unmastered / lowest-accuracy decks while rotating cleanly. */
export function pickMixedDeck(p:DrillProgress,step:number):DrillDeckId{
 const scored=DRILL_DECKS.map((d,idx)=>{
  const st=deckStats(p,d.id);
  const weight=st.mastery==='new'?0:st.mastery==='practicing'?1:st.mastery==='solid'?2:3;
  return {id:d.id,weight,accuracy:st.accuracy,attempts:st.attempts,idx};
 }).sort((a,b)=>a.weight-b.weight||a.accuracy-b.accuracy||a.attempts-b.attempts||a.idx-b.idx);
 // Rotate across the top 4 weakest decks (or all 8 once everything is mastered) so reps stay varied
 const pool=scored.filter(x=>x.weight<3);
 const active=pool.length>=2?pool.slice(0,Math.min(4,pool.length)):scored;
 return active[Math.abs(Math.floor(step))%active.length].id;
}

/** Authentic vendor-specific CLI verification command for each (deck, mode = rep % 4, vendor). */
const VENDOR_VERIFY:Record<DrillDeckId,Record<DrillVendor,[string,string,string,string]>>={
 subnetting:{
  cisco:['show ip interface brief  |  ip addr','show ip route connected','show ip arp  |  arp -a','show ip interface brief'],
  arista:['show ip interface brief  |  ip addr','show ip route connected','show ip arp  |  arp -a','show ip interface brief'],
  juniper:['show interfaces terse  |  ip addr','show route protocol direct','show arp  |  arp -a','show interfaces terse'],
  aruba:['show ip interface brief  |  ip addr','show ip route connected','show arp  |  arp -a','show ip interface brief'],
 },
 vlans:{
  cisco:['show interfaces trunk  |  show vlan brief','show interfaces trunk  |  show cdp neighbors detail','show ip interface brief  |  show ip route','show interfaces Gi1/0/5 switchport'],
  arista:['show interfaces trunk  |  show vlan','show interfaces trunk  |  show lldp neighbors detail','show ip interface brief  |  show ip route','show interfaces Ethernet1 switchport'],
  juniper:['show vlans  |  show ethernet-switching interfaces','show lldp neighbors detail  |  show vlans','show interfaces terse irb  |  show route','show ethernet-switching interfaces'],
  aruba:['show vlan  |  show interface brief','show lldp neighbor-info detail  |  show vlan','show ip interface brief  |  show ip route','show interface 1/1/5'],
 },
 'arp-l2':{
  cisco:['show ip arp  |  arp -a','show ip route  |  ipconfig / ip route','show mac address-table  |  show ip arp','show mac address-table dynamic'],
  arista:['show ip arp  |  arp -a','show ip route  |  ipconfig / ip route','show mac address-table  |  show ip arp','show mac address-table dynamic'],
  juniper:['show arp  |  arp -a','show route  |  ipconfig / ip route','show ethernet-switching table  |  show arp','show ethernet-switching table'],
  aruba:['show arp  |  arp -a','show ip route  |  ipconfig / ip route','show mac-address-table  |  show arp','show mac-address-table dynamic'],
 },
 routing:{
  cisco:['show ip route','show ip route','show ip ospf neighbor  |  show ip ospf interface','show ip bgp  |  show ip bgp summary'],
  arista:['show ip route','show ip route','show ip ospf neighbor  |  show ip ospf interface','show ip bgp  |  show ip bgp summary'],
  juniper:['show route','show route','show ospf neighbor  |  show ospf interface','show bgp summary  |  show route protocol bgp'],
  aruba:['show ip route','show ip route','show ip ospf neighbors  |  show ip ospf interface','show bgp all summary'],
 },
 redundancy:{
  cisco:['show spanning-tree root  |  show spanning-tree summary','show spanning-tree interface Gi1/0/1 detail','show etherchannel summary','show standby brief  |  show vrrp brief'],
  arista:['show spanning-tree root  |  show spanning-tree','show spanning-tree interface Ethernet1 detail','show port-channel summary','show vrrp brief  |  show ip virtual-router'],
  juniper:['show spanning-tree bridge','show spanning-tree interface','show lacp interfaces','show vrrp summary'],
  aruba:['show spanning-tree  |  show spanning-tree summary root','show spanning-tree detail','show lacp aggregates','show vrrp'],
 },
 services:{
  cisco:['show ip dhcp binding  |  show running-config interface','show ip nat translations  |  show ip nat statistics','nslookup example.com  |  dig example.com','show ipv6 interface brief  |  show ipv6 neighbors'],
  arista:['show ip dhcp relay  |  show running-config interface Vlan10','show ip nat translation','nslookup example.com  |  dig example.com','show ipv6 interface brief  |  show ipv6 neighbors'],
  juniper:['show dhcp relay binding','show security nat source summary','nslookup example.com  |  dig example.com','show ipv6 neighbors  |  show interfaces terse'],
  aruba:['show dhcp-relay  |  show running-config interface vlan 10','show ip route  |  show running-config','nslookup example.com  |  dig example.com','show ipv6 interface brief  |  show ipv6 neighbors'],
 },
 security:{
  cisco:['show access-lists  |  show ip interface','show ip interface','show access-lists','show ip dhcp snooping  |  show ip arp inspection'],
  arista:['show ip access-lists  |  show ip interface','show ip interface','show ip access-lists','show dhcp snooping  |  show arp inspection'],
  juniper:['show firewall  |  show configuration firewall','show interfaces detail','show firewall','show dhcp-security binding'],
  aruba:['show access-list all','show access-list hitcounts ip <name>','show access-list all','show dhcpv4-snooping  |  show arp inspection'],
 },
 'physical-dc':{
  cisco:['show interfaces transceiver detail','show port xcvr  |  show pon onu status','show power inline','show cable-diagnostics tdr interface <if>  |  show environment power'],
  arista:['show interfaces transceiver detail','show port xcvr  |  show pon onu status','show poe','show interfaces phy detail  |  show environment power'],
  juniper:['show interfaces diagnostics optics','show port xcvr  |  show pon onu status','show poe controller','show chassis environment'],
  aruba:['show interface transceiver detail','show port xcvr  |  show pon onu status','show power-over-ethernet','show environment power-supply'],
 },
};

export function verifyForVendor(deck:DrillDeckId,rep:number,vendor:DrillVendor):string{
 return VENDOR_VERIFY[deck][vendor][Math.abs(Math.floor(rep))%4];
}

export function deckStats(p:DrillProgress,deck:DrillDeckId):DeckRecord&{accuracy:number;mastery:MasteryLevel}{
 const r=p[deck]??{attempts:0,correct:0,streak:0,bestStreak:0};
 const accuracy=r.attempts?Math.round((r.correct/r.attempts)*100):0;
 const mastery:MasteryLevel=r.attempts===0?'new':r.attempts>=5&&accuracy>=85?'mastered':r.attempts>=3&&accuracy>=70?'solid':'practicing';
 return {...r,accuracy,mastery};
}

/** Deterministic fast PRNG (Mulberry32) so every (deck, rep) generates reproducible, fresh procedural problems. */
function rng(seed:number){
 let a=seed>>>0;
 return ()=>{a|=0;a=(a+0x6D2B79F5)|0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return ((t^(t>>>14))>>>0)/4294967296;};
}
const hashStr=(s:string)=>{let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return h>>>0;};
const pick=<T,>(r:()=>number,arr:readonly T[]):T=>arr[Math.floor(r()*arr.length)%arr.length];

/** Shuffle 4 unique choices deterministically and return the choices tuple + correct answer index. */
function pack(r:()=>number,correct:string,distractors:[string,string,string]):{choices:[string,string,string,string];answer:number}{
 const list=[{t:correct,ok:true},...distractors.map(t=>({t,ok:false}))];
 for(let i=list.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[list[i],list[j]]=[list[j],list[i]];}
 return {choices:list.map(x=>x.t) as [string,string,string,string],answer:list.findIndex(x=>x.ok)};
}

// ------------------------------------------------------------------ 1. IPv4 Subnetting & CIDR
function genSubnet(rep:number,r:()=>number):DrillQuestion{
 const mode=rep%4;
 const a=pick(r,[10,172,192]),b=a===192?168:a===172?16+Math.floor(r()*12):Math.floor(r()*200)+1,c=Math.floor(r()*220)+1;
 if(mode===0){
  const prefix=pick(r,[25,26,27,28,29,30]);
  const block=1<<(32-prefix),usable=block-2,maskOct=256-block;
  const maxBlocks=Math.floor(240/block);
  const net=Math.floor(r()*maxBlocks)*block,host=net+1+Math.floor(r()*usable),bc=net+block-1;
  const ip=`${a}.${b}.${c}.${host}`;
  const correct=`${a}.${b}.${c}.${net} (broadcast .${bc}, ${usable} usable)`;
  const altNet=net===0?block:net-block,altBc=altNet+block-1;
  const wrong1=`${a}.${b}.${c}.${altNet} (broadcast .${altBc}, ${usable} usable)`;
  const wrong2=`${a}.${b}.${c}.0 (broadcast .255, 254 usable)`;
  const wrong3=`${a}.${b}.${c}.${net+1} (broadcast .${bc}, ${block} usable)`;
  return {id:`sub-${rep}`,deck:'subnetting',rep,angle:'Network & broadcast ID',
   prompt:`A host is configured with ${ip}/${prefix} (255.255.255.${maskOct}). What are its network ID, broadcast, and usable host count?`,
   ...pack(r,correct,[wrong1,wrong2,wrong3]),
   why:`/${prefix} leaves ${32-prefix} host bits -> block size 2^${32-prefix} = ${block}. Multiples of ${block} put .${host} inside .${net}–.${bc}, with ${block} − 2 = ${usable} usable host addresses.`,
   verifyCmd:'show ip interface brief  |  ipconfig / ip addr',
   trap:'Forgetting to subtract 2 (network ID and broadcast) or assuming every IPv4 subnet starts at .0.'};
 }
 if(mode===1){
  const target=pick(r,[12,25,50,110,200,500]);
  const bits=Math.ceil(Math.log2(target+2)),prefix=32-bits,usable=(1<<bits)-2;
  const correct=`/${prefix} (${usable} usable hosts)`;
  const d1=`/${prefix+1} (${Math.max(2,(1<<(bits-1))-2)} usable hosts)`;
  const d2=`/${prefix-1} (${(1<<(bits+1))-2} usable hosts)`;
  const d3=`/${Math.min(30,prefix+2)} (${Math.max(2,(1<<Math.max(2,bits-2))-2)} usable hosts)`;
  return {id:`sub-${rep}`,deck:'subnetting',rep,angle:'VLSM prefix sizing',
   prompt:`A new office VLAN needs ${target} usable IPv4 host addresses (including the gateway). Which smallest CIDR prefix fits without wasting half the block?`,
   ...pack(r,correct,[d1,d2,d3]),
   why:`We need 2^h − 2 ≥ ${target}. With h = ${bits} host bits, 2^${bits} − 2 = ${usable} ≥ ${target}, so 32 − ${bits} = /${prefix}.`,
   verifyCmd:'show ip route connected',
   trap:`Picking /${prefix+1} forgets to reserve 2 addresses for the network ID and broadcast — or forgets the default gateway takes 1 usable IP.`};
 }
 if(mode===2){
  const prefix=pick(r,[26,27,28]),block=1<<(32-prefix),netA=Math.floor(r()*3)*block,netB=netA+block;
  const h1=netA+2,h2=netB+2;
  const correct=`Different subnets (.${netA}/${prefix} vs .${netB}/${prefix}) — traffic must pass through a router`;
  return {id:`sub-${rep}`,deck:'subnetting',rep,angle:'Same-subnet check',
   prompt:`PC1 is ${a}.${b}.${c}.${h1}/${prefix} and PC2 is ${a}.${b}.${c}.${h2}/${prefix} on the same switch. How does PC1 send a packet to PC2?`,
   ...pack(r,correct,[
    `Same subnet — PC1 ARPs directly for PC2's MAC address`,
    `Same subnet — the switch rewrites the destination IP to .${netB}`,
    `Blocked — /${prefix} subnets can only be used on point-to-point router links`,
   ]),
   why:`With block size ${block}, .${h1} is in .${netA}–.${netA+block-1} while .${h2} is in .${netB}–.${netB+block-1}. PC1's mask check sees a remote subnet and ARPs for its default gateway instead of PC2.`,
   verifyCmd:'arp -a  |  show ip arp',
   trap:'Seeing the first three octets match and assuming two hosts are in the same subnet without checking the prefix length.'};
 }
 const p30Base=Math.floor(r()*60)*4;
 return {id:`sub-${rep}`,deck:'subnetting',rep,angle:'Point-to-point /30 & /31',
  prompt:`A WAN link uses ${a}.${b}.${c}.${p30Base}/30. Which pair of addresses are the two usable router interface IPs?`,
  ...pack(r,`.${p30Base+1} and .${p30Base+2}`,[`.${p30Base} and .${p30Base+1}`,`.${p30Base+1} and .${p30Base+3}`,`.${p30Base+2} and .${p30Base+3}`]),
  why:`A /30 block has 4 addresses: .${p30Base} is the network ID, .${p30Base+3} is the broadcast, leaving .${p30Base+1} and .${p30Base+2} for the two router endpoints (RFC 3021 /31 uses 2 IPs with no broadcast).`,
  verifyCmd:'show ip interface brief',
  trap:'Assigning the network ID (.0, .4, .8…) or broadcast (.3, .7, .11…) to a router interface on a /30.'};
}

// ------------------------------------------------------------------ 2. VLANs, 802.1Q Trunks & Inter-VLAN
function genVlans(rep:number,r:()=>number):DrillQuestion{
 const mode=rep%4,v1=pick(r,[10,20,30,40]),v2=v1+10,nat=pick(r,[99,100,999]);
 if(mode===0)return {id:`vl-${rep}`,deck:'vlans',rep,angle:'802.1Q trunk allowed list',
  prompt:`SW1 and SW2 share an 802.1Q trunk carrying VLANs ${v1} and ${v2}. Users in VLAN ${v2} on SW2 cannot reach their gateway on SW1, while VLAN ${v1} works. What is the likeliest trunk fault?`,
  ...pack(r,`VLAN ${v2} is missing from the trunk's allowed VLAN list (or doesn't exist in SW2's VLAN database)`,[
   `The trunk is using 802.1Q instead of ISL`,
   `VLAN ${v2} ports need to be configured as trunk ports toward PCs`,
   `The native VLAN must equal ${v2} for frames to cross the trunk`,
  ]),
  why:`802.1Q trunks only forward VLANs that are BOTH created locally and permitted in the trunk's allowed list on both ends.`,
  verifyCmd:'show interfaces trunk  |  show vlan brief',
  trap:'Adding "switchport trunk allowed vlan 20" without the "add" keyword — which overwrites and drops all previously allowed VLANs!'};
 if(mode===1)return {id:`vl-${rep}`,deck:'vlans',rep,angle:'Native VLAN mismatch',
  prompt:`Switch A has native VLAN ${nat} on Gi0/1 trunk, while Switch B leaves native VLAN 1 on the far end. What happens to untagged frames crossing that trunk?`,
  ...pack(r,`Untagged frames leak between VLAN ${nat} and VLAN 1 (VLAN hopping / CDP mismatch warning)`,[
   `The physical link goes err-disabled immediately`,
   `All tagged VLANs stop forwarding until native VLANs match`,
   `802.1Q automatically negotiates both sides to VLAN ${nat}`,
  ]),
  why:`802.1Q sends native-VLAN frames untagged, so each switch drops arriving untagged frames into its own local native VLAN — silently bridging VLAN ${nat} to VLAN 1.`,
  verifyCmd:'show interfaces trunk  |  show cdp neighbors detail',
  trap:'Leaving native VLAN 1 on trunks or mismatching it across ends — best practice is a dedicated unused native VLAN matched on both sides.'};
 if(mode===2)return {id:`vl-${rep}`,deck:'vlans',rep,angle:'Inter-VLAN routing (SVI vs ROAS)',
  prompt:`You want hosts in VLAN ${v1} (10.${v1}.0.0/24) to reach servers in VLAN ${v2} (10.${v2}.0.0/24) through a Layer 3 core switch without an external router. What do you configure?`,
  ...pack(r,`Enable ip routing and create SVI interface Vlan${v1} (.1) and interface Vlan${v2} (.1)`,[
   `Put both VLANs on the same access port`,
   `Configure switchport trunk allowed vlan ${v1},${v2} on each host port`,
   `Enable PortFast on both VLANs`,
  ]),
  why:`VLANs isolate Layer 2 broadcast domains; moving packets between them requires a Layer 3 gateway per VLAN — either SVIs on an L3 switch (with ip routing) or 802.1Q subinterfaces on a router.`,
  verifyCmd:'show ip interface brief  |  show ip route',
  trap:'Creating SVIs on an L3 switch while forgetting "ip routing", or having no active port/trunk carrying that VLAN so the SVI stays down/down.'};
 return {id:`vl-${rep}`,deck:'vlans',rep,angle:'Access vs trunk tagging',
  prompt:`A standard Windows PC plugs into switch port Gi1/0/5 assigned to VLAN ${v1}. How should Gi1/0/5 be configured?`,
  ...pack(r,`Access port in VLAN ${v1} (switch strips/adds tags transparently; PC sees untagged frames)`,[
   `802.1Q trunk port with VLAN ${v1} tagged`,
   `Routed L3 port (no switchport) with VLAN ${v1}`,
   `Dynamic desirable DTP trunk port`,
  ]),
  why:`End hosts normally expect untagged Ethernet frames. Access ports tag inbound frames internally into VLAN ${v1} and send untagged frames back to the PC.`,
  verifyCmd:'show interfaces Gi1/0/5 switchport',
  trap:'Leaving end-user ports as dynamic/trunk — exposes trunks to rogue switches and breaks standard NICs that drop 802.1Q tags.'};
}

// ------------------------------------------------------------------ 3. ARP, Ethernet Frames & Default Gateway
function genArp(rep:number,r:()=>number):DrillQuestion{
 const mode=rep%4,netA=pick(r,[10,20,30]),netB=netA+50;
 if(mode===0)return {id:`arp-${rep}`,deck:'arp-l2',rep,angle:'Hop-by-hop MAC vs IP headers',
  prompt:`PC1 (10.${netA}.0.10/24) pings SRV1 (10.${netB}.0.50/24) through R1. In the Ethernet frame leaving PC1 toward R1, what are the Destination MAC and Destination IP?`,
  ...pack(r,`Dst MAC = R1's LAN interface MAC · Dst IP = 10.${netB}.0.50 (SRV1)`,[
   `Dst MAC = SRV1's MAC · Dst IP = 10.${netB}.0.50`,
   `Dst MAC = R1's LAN interface MAC · Dst IP = 10.${netA}.0.1 (R1)`,
   `Dst MAC = FF:FF:FF:FF:FF:FF · Dst IP = 10.${netB}.0.50`,
  ]),
  why:`IP addresses stay end-to-end (PC1 -> SRV1) across routers, while Layer 2 Ethernet MAC headers are rewritten at every Layer 3 hop (first hop = R1's gateway MAC).`,
  verifyCmd:'arp -a  |  show ip arp',
  trap:'Thinking PC1 puts SRV1\'s MAC in the frame or rewrites the destination IP to the gateway IP.'};
 if(mode===1)return {id:`arp-${rep}`,deck:'arp-l2',rep,angle:'Wrong default gateway fault',
  prompt:`PC1 (10.${netA}.0.10/24) has default gateway 10.${netA}.0.254, while R1's actual LAN IP is 10.${netA}.0.1. PC1 can ping R1 at 10.${netA}.0.1, but pings to 10.${netB}.0.50 fail. Why?`,
  ...pack(r,`PC1 ARPs for 10.${netA}.0.254 to reach remote subnets, gets no ARP reply, and drops the packet`,[
   `R1 blocks ICMP from .10 by default`,
   `The switch MAC table only learns one IP per port`,
   `PC1's /24 mask prevents it from reaching 10.${netA}.0.1`,
  ]),
  why:`Pinging 10.${netA}.0.1 is local (PC1 ARPs directly for .1), so it works! Remote subnets trigger ARP for the configured default gateway (.254), which nobody owns.`,
  verifyCmd:'ipconfig / ip route  |  arp -a',
  trap:'Assuming the gateway is fine just because pinging the router\'s IP directly succeeds.'};
 if(mode===2)return {id:`arp-${rep}`,deck:'arp-l2',rep,angle:'ARP broadcast scope',
  prompt:`PC1 sends an ARP Request ("Who has 10.${netA}.0.1?") on VLAN ${netA}. How far does that ARP Request travel?`,
  ...pack(r,`Flooded to all ports in VLAN ${netA} (broadcast domain) and stopped by routers at the Layer 3 boundary`,[
   `Forwarded by R1 into VLAN ${netB} so every router learns PC1's MAC`,
   `Unicasted directly from PC1 to the switch CPU only`,
   `Sent across the WAN link to the ISP`,
  ]),
  why:`ARP Requests use Ethernet destination FF:FF:FF:FF:FF:FF (L2 broadcast). Switches flood broadcasts within the same VLAN; routers do not forward L2 broadcasts across interfaces.`,
  verifyCmd:'show mac address-table  |  show ip arp',
  trap:'Confusing switch broadcast flooding (within one VLAN) with Layer 3 routing across subnets.'};
 return {id:`arp-${rep}`,deck:'arp-l2',rep,angle:'Switch MAC learning',
  prompt:`A switch receives a frame from PC1 (MAC AA:11) on port Gi0/1 destined for PC2 (MAC BB:22), whose MAC is not yet in the MAC table. What does the switch do?`,
  ...pack(r,`Records AA:11 -> Gi0/1 in the MAC table and floods the frame out all other ports in the same VLAN`,[
   `Drops the frame until PC2 sends an ARP Request`,
   `Sends an ICMP Unreachable back to PC1`,
   `Floods the frame out every port including Gi0/1 and every other VLAN`,
  ]),
  why:`Switches ALWAYS learn the SOURCE MAC on the ingress port, then forward by DESTINATION MAC (unknown unicast = flood within the same VLAN except ingress port).`,
  verifyCmd:'show mac address-table dynamic',
  trap:'Thinking switches learn from the destination MAC or flood frames back out the port they arrived on.'};
}

// ------------------------------------------------------------------ 4. Routing: LPM, AD, Static, OSPF & BGP
function genRouting(rep:number,r:()=>number):DrillQuestion{
 const mode=rep%4,x=Math.floor(r()*40)+10;
 if(mode===0)return {id:`rt-${rep}`,deck:'routing',rep,angle:'Longest Prefix Match vs AD',
  prompt:`A router has three routes matching 10.${x}.4.25: (1) Static 10.${x}.0.0/16 [AD 1], (2) OSPF 10.${x}.4.0/24 [AD 110], (3) eBGP 10.${x}.4.16/28 [AD 20]. Which route forwards the packet?`,
  ...pack(r,`eBGP 10.${x}.4.16/28 — Longest Prefix Match (/28) ALWAYS wins before Administrative Distance`,[
   `Static 10.${x}.0.0/16 — lowest Administrative Distance (1) always wins`,
   `OSPF 10.${x}.4.0/24 — OSPF is preferred over BGP inside a campus`,
   `Equal-cost load balancing across all three routes`,
  ]),
  why:`Forwarding ALWAYS picks the most specific matching prefix first (/28 > /24 > /16). Administrative Distance ONLY compares competing routes for the EXACT same prefix and length.`,
  verifyCmd:`show ip route 10.${x}.4.25`,
  trap:'Picking Static just because AD 1 < AD 20 — AD is a RIB installation tie-breaker for identical prefixes, NEVER a forwarding override over a longer mask!'};
 if(mode===1)return {id:`rt-${rep}`,deck:'routing',rep,angle:'Administrative Distance tie-break',
  prompt:`A Cisco IOS/NX-OS router learns the EXACT same prefix 10.${x}.20.0/24 from OSPF (cost 20), eBGP (AS path length 3), and a floating static route (AD 150). Which enters the routing table?`,
  ...pack(r,`eBGP (AD 20) — lowest Administrative Distance wins for an identical prefix`,[
   `OSPF (AD 110) — lower metric (20) beats eBGP`,
   `Floating static (AD 150) — static routes always beat dynamic protocols`,
   `Both OSPF and eBGP install as ECMP`,
  ]),
  why:`For identical prefix + mask (10.${x}.20.0/24), the router picks the source with lowest AD: eBGP (20) < OSPF (110) < floating static (150). Metrics are never compared across different protocols.`,
  verifyCmd:`show ip route 10.${x}.20.0`,
  trap:'Comparing OSPF cost directly against BGP AS-path length or assuming a floating static still has AD 1.'};
 if(mode===2)return {id:`rt-${rep}`,deck:'routing',rep,angle:'OSPF adjacency requirements',
  prompt:`Two routers on a shared link are stuck in OSPF INIT/EXSTART or fail to form a neighbor relationship. Which parameter MUST match on both ends to form an OSPF adjacency?`,
  ...pack(r,`Area ID, subnet/mask, Hello/Dead timers, authentication, and matching MTU (for Full state)`,[
   `OSPF Process ID and identical Router ID`,
   `Exact same interface bandwidth and OSPF cost`,
   `Identical BGP AS number`,
  ]),
  why:`OSPF process ID is locally significant and Router IDs MUST be unique; Area ID, subnet mask, timers, stub flags, and auth must match (and MTU mismatch stalls in EXSTART/EXCHANGE).`,
  verifyCmd:'show ip ospf neighbor  |  show ip ospf interface',
  trap:'Thinking OSPF Process ID must match across routers — it is local only, whereas duplicate Router IDs break adjacencies!'};
 return {id:`rt-${rep}`,deck:'routing',rep,angle:'BGP outbound vs inbound steering',
  prompt:`Your dual-homed AS 65${100+x} connects to ISP-A and ISP-B. You want ALL internal routers to prefer ISP-B for OUTBOUND internet traffic. Which BGP attribute do you raise on routes learned from ISP-B?`,
  ...pack(r,`Local Preference (e.g., set local-preference 200 inbound from ISP-B — higher wins AS-wide)`,[
   `MED (set metric 200 outbound to ISP-B)`,
   `AS-Path Prepend (prepend 65${100+x} three times inbound from ISP-B)`,
   `Origin code set to incomplete`,
  ]),
  why:`Local Preference (default 100, higher preferred) is propagated to all iBGP peers inside your AS to control outbound exit. AS-Path Prepend influences INBOUND traffic from external ASes.`,
  verifyCmd:'show ip bgp  |  show ip bgp summary',
  trap:'Using AS-Path Prepend to control outbound traffic or forgetting that higher Local-Pref wins (unlike lower metric/MED).'};
}

// ------------------------------------------------------------------ 5. STP, LACP & First-Hop Redundancy
function genRedundancy(rep:number,r:()=>number):DrillQuestion{
 const mode=rep%4;
 if(mode===0)return {id:`rd-${rep}`,deck:'redundancy',rep,angle:'STP root bridge election',
  prompt:`Three switches run RSTP: SW-Core (priority 24576, MAC 0011.2222.3333), SW-Dist (priority 28672, MAC 0000.1111.2222), and SW-Acc (default 32768, MAC 0000.0000.0001). Which becomes Root Bridge?`,
  ...pack(r,`SW-Core — lowest Bridge Priority (24576) wins before MAC address is ever compared`,[
   `SW-Acc — lowest MAC address (0000.0000.0001) wins`,
   `SW-Dist — 28672 is the standard primary root priority`,
   `Highest priority (32768) becomes Root Bridge`,
  ]),
  why:`STP Bridge ID = Priority + MAC. Lowest priority ALWAYS wins first (24576 = primary root, 28672 = secondary backup root); MAC breaks ties only when priorities are equal.`,
  verifyCmd:'show spanning-tree root  |  show spanning-tree summary',
  trap:'Leaving all switches at default 32768 so the oldest access switch with the lowest MAC accidentally becomes Root Bridge!'};
 if(mode===1)return {id:`rd-${rep}`,deck:'redundancy',rep,angle:'PortFast + BPDU Guard',
  prompt:`A user's workstation takes 30+ seconds to get a DHCP address after plugging into an access switch port. What should you enable on end-host access ports — and what protects against accidental switch loops?`,
  ...pack(r,`Enable PortFast (edge port) for immediate forwarding + BPDU Guard to err-disable if a rogue switch plugs in`,[
   `Disable spanning-tree globally on the VLAN`,
   `Configure the host port as a root-guard trunk`,
   `Change the port to half-duplex 100 Mbps`,
  ]),
  why:`PortFast skips Listening/Learning delays on access ports connected to single hosts, while BPDU Guard immediately shuts down (err-disables) the port if a BPDU arrives from a stray switch.`,
  verifyCmd:'show spanning-tree interface Gi1/0/1 detail',
  trap:'Enabling PortFast on inter-switch links (risks transient L2 loops) or omitting BPDU Guard on edge ports.'};
 if(mode===2)return {id:`rd-${rep}`,deck:'redundancy',rep,angle:'LACP mode negotiation',
  prompt:`Two switches have two parallel cables configured for an 802.3ad LACP Port-Channel. Switch A is set to LACP "passive" and Switch B is set to LACP "passive". What happens?`,
  ...pack(r,`The bundle NEVER forms — at least one side must be "active" to initiate LACP PDUs`,[
   `LACP forms normally because both modes match`,
   `Both links forward simultaneously without LACP`,
   `Switch A promotes itself to active automatically`,
  ]),
  why:`LACP "active" initiates negotiation; "passive" only responds. Valid LACP pairs are active+active or active+passive (never passive+passive, and never mix LACP with static "on").`,
  verifyCmd:'show etherchannel summary  |  show port-channel summary',
  trap:'Configuring passive+passive or pairing mode "on" with LACP "active", leaving ports suspended or blocked by STP.'};
 const vl=pick(r,[10,20,30]);
 return {id:`rd-${rep}`,deck:'redundancy',rep,angle:'HSRP / VRRP virtual gateway',
  prompt:`D-SW1 (10.${vl}.0.254, HSRP priority 110, preempt) and D-SW2 (10.${vl}.0.253, priority 100) share virtual IP 10.${vl}.0.1. What default gateway should hosts in VLAN ${vl} use?`,
  ...pack(r,`10.${vl}.0.1 (the shared virtual IP so failover to D-SW2 is transparent to hosts)`,[
   `10.${vl}.0.254 (D-SW1's physical SVI address)`,
   `10.${vl}.0.253 (D-SW2's physical SVI address)`,
   `Both .254 and .253 entered as primary and secondary DNS`,
  ]),
  why:`Hosts point at the HSRP/VRRP virtual IP (.1) and virtual MAC. When the Active router fails, the Standby takes over .1 seamlessly without changing host configs.`,
  verifyCmd:'show standby brief  |  show vrrp brief',
  trap:'Pointing DHCP default-router at D-SW1\'s physical IP (.254) instead of the virtual IP (.1) — breaking failover when D-SW1 goes down!'};
}

// ------------------------------------------------------------------ 6. DHCP, DNS, NAT/PAT & IPv6
function genServices(rep:number,r:()=>number):DrillQuestion{
 const mode=rep%4,vl=pick(r,[10,20,30,40]);
 if(mode===0)return {id:`sv-${rep}`,deck:'services',rep,angle:'DHCP relay (ip helper-address)',
  prompt:`Clients in VLAN ${vl} (10.${vl}.0.0/24) must get IP addresses from a central DHCP server at 10.99.0.10 in VLAN 99. Why don't DHCP Discover messages reach 10.99.0.10 by default, and what fixes it?`,
  ...pack(r,`DHCP Discover is an L2/L3 broadcast stopped by routers — add "ip helper-address 10.99.0.10" on VLAN ${vl}'s gateway interface`,[
   `Add a static route to 255.255.255.255 on the client PC`,
   `Enable Proxy ARP on the DHCP server`,
   `Put 10.99.0.10 as the VLAN ${vl} native VLAN`,
  ]),
  why:`DHCP Discover goes to 255.255.255.255. Configuring ip helper-address on the client VLAN's L3 gateway relays it as unicast to 10.99.0.10 with giaddr set to VLAN ${vl}'s gateway IP so the server picks the right pool.`,
  verifyCmd:`show running-config interface Vlan${vl}  |  show ip dhcp binding`,
  trap:'Putting ip helper-address on the server VLAN instead of the CLIENT VLAN\'s gateway interface!'};
 if(mode===1)return {id:`sv-${rep}`,deck:'services',rep,angle:'PAT (NAT Overload)',
  prompt:`An office with 120 RFC 1918 hosts (10.${vl}.0.0/24) shares ONE public IPv4 address (203.0.113.2) to browse the internet. How does the edge router keep all 120 sessions separate?`,
  ...pack(r,`PAT (NAT overload) translates private IPs to 203.0.113.2 AND assigns unique source TCP/UDP port numbers per flow`,[
   `Static 1:1 NAT rotates the public IP every second`,
   `DNS assigns each PC its own public IPv4 address`,
   `BGP advertises 10.${vl}.0.0/24 directly to the public internet`,
  ]),
  why:`PAT maps each (inside local IP, inside port) to (203.0.113.2, unique outside port) in a translation table so return packets demultiplex cleanly back to the exact host.`,
  verifyCmd:'show ip nat translations  |  show ip nat statistics',
  trap:'Forgetting "ip nat inside" / "ip nat outside" on interfaces or omitting "overload" when sharing one public IP.'};
 if(mode===2)return {id:`sv-${rep}`,deck:'services',rep,angle:'DNS vs IP connectivity triage',
  prompt:`A user reports "the internet is down." From their PC, "ping 8.8.8.8" succeeds with 12 ms RTT, but "ping example.com" fails with "could not find host." Where is the fault?`,
  ...pack(r,`DNS resolution (wrong DNS server IP, unreachable UDP/53, or missing DNS record) — IP routing & NAT are working`,[
   `Layer 1 patch cable is unplugged`,
   `The default gateway is wrong`,
   `STP is blocking the access switch uplink`,
  ]),
  why:`Reaching 8.8.8.8 by IP proves L1, VLAN, ARP, default gateway, routing, and NAT all work. Failing only by hostname isolates the fault cleanly to DNS.`,
  verifyCmd:'nslookup example.com  |  dig example.com',
  trap:'Restarting switches or blaming ISP routing before testing raw IP vs hostname resolution.'};
 return {id:`sv-${rep}`,deck:'services',rep,angle:'IPv6 Link-Local & SLAAC',
  prompt:`An IPv6 host boots on a /64 LAN (2001:db8:${vl}::/64) using SLAAC. Which address prefix does it automatically form for local link communication and as its router's next-hop gateway?`,
  ...pack(r,`fe80::/10 (Link-Local — mandatory on every IPv6 interface and used for NDP & default gateway next-hops)`,[
   `169.254.0.0/16 (APIPA)`,
   `fc00::/7 (Unique Local only)`,
   `2000::/3 cannot use a link-local next hop`,
  ]),
  why:`Every IPv6 interface automatically generates an fe80::/10 link-local address used for Neighbor Discovery (NDP, replacing ARP), Router Advertisements, and routing next-hops.`,
  verifyCmd:'show ipv6 interface brief  |  show ipv6 neighbors',
  trap:'Thinking IPv6 uses ARP or forgetting that routers advertise SLAAC prefixes via ICMPv6 Router Advertisements (RAs) on /64 subnets.'};
}

// ------------------------------------------------------------------ 7. Security, ACLs & L2 Protection
function genSecurity(rep:number,r:()=>number):DrillQuestion{
 const mode=rep%4,vl=pick(r,[10,20,30]);
 if(mode===0)return {id:`sc-${rep}`,deck:'security',rep,angle:'ACL implicit deny & ordering',
  prompt:`You write an extended ACL to block Telnet (TCP 23) from 10.${vl}.0.0/24 to 10.99.0.10: "deny tcp 10.${vl}.0.0 0.0.0.255 host 10.99.0.10 eq 23", then apply it inbound — and ALL traffic stops! Why?`,
  ...pack(r,`Every ACL ends with an invisible "deny ip any any" — you must add an explicit "permit ip any any" after the deny line`,[
   `Wildcard 0.0.0.255 blocks every subnet in 10.0.0.0/8`,
   `Extended ACLs can only be applied outbound`,
   `TCP port 23 is used by DNS and ARP`,
  ]),
  why:`ACLs evaluate top-down and stop at the first match; if nothing matches, the implicit deny at the end drops every packet. Always permit desired traffic explicitly.`,
  verifyCmd:'show access-lists  |  show ip interface',
  trap:'Applying a deny-only ACL on a remote router without "permit ip any any" — and locking yourself out of SSH!'};
 if(mode===1)return {id:`sc-${rep}`,deck:'security',rep,angle:'ACL placement rule',
  prompt:`Where should you place an EXTENDED ACL blocking Guest VLAN ${vl} from reaching Server VLAN 50 on TCP/445, versus a STANDARD ACL (source IP only)?`,
  ...pack(r,`Extended ACL closest to the SOURCE (Guest SVI inbound); Standard ACL closest to the DESTINATION`,[
   `Extended ACL closest to the DESTINATION; Standard ACL closest to the SOURCE`,
   `Both must always be placed on the ISP WAN interface`,
   `Placement makes no difference to other traffic`,
  ]),
  why:`Extended ACLs match source + destination + port, so placing them near the source drops unwanted traffic immediately without wasting bandwidth. Standard ACLs only match source IP, so placing them near the source would block that user from everything.`,
  verifyCmd:'show ip interface Vlan' + vl,
  trap:'Putting a standard ACL inbound on the user\'s gateway and accidentally blocking them from the internet, DNS, and printers too.'};
 if(mode===2){
  const prefix=pick(r,[24,25,26,27,28]),hostBits=32-prefix,wild=(1<<hostBits)-1,mask=256-(1<<hostBits);
  const d1=`255.255.255.${mask} (same as the subnet mask)`;
  const d2=`0.0.0.${wild===63?31:63}`;
  const d3=`0.0.0.${wild===255?127:wild+1}`;
  return {id:`sc-${rep}`,deck:'security',rep,angle:'Wildcard mask calculation',
   prompt:`Which Cisco/Arista ACL wildcard mask matches a /${prefix} subnet (255.255.255.${mask})?`,
   ...pack(r,`0.0.0.${wild} (255.255.255.255 minus 255.255.255.${mask})`,[d1,d2,d3]),
   why:`Wildcard bits are the exact inverse of the subnet mask (0 = must match, 1 = don't care): 255 − ${mask} = ${wild} -> 0.0.0.${wild} covers ${1<<hostBits} addresses (/${prefix}).`,
   verifyCmd:'show access-lists',
   trap:`Typing the subnet mask (255.255.255.${mask}) instead of the wildcard mask or being off by 1 (${wild===255?'254 instead of 255':`${wild+1} instead of ${wild}`}).`};
 }
 return {id:`sc-${rep}`,deck:'security',rep,angle:'L2 DHCP Snooping + DAI',
  prompt:`A rogue laptop plugs into an office jack and answers DHCP requests with itself as default gateway (man-in-the-middle). Which L2 switch features stop rogue DHCP and ARP spoofing?`,
  ...pack(r,`DHCP Snooping (trust only legitimate uplink ports) + Dynamic ARP Inspection (DAI) validated against the snooping binding table`,[
   `PortFast alone`,
   `Enabling Telnet on VTY lines`,
   `Setting native VLAN to 1`,
  ]),
  why:`DHCP Snooping drops DHCP Offers on untrusted access ports and builds an IP-to-MAC-to-port binding table that DAI uses to drop forged ARP packets.`,
  verifyCmd:'show ip dhcp snooping  |  show ip arp inspection',
  trap:'Enabling DHCP Snooping without marking the uplink toward the real DHCP server as "ip dhcp snooping trust" — blocking real leases!'};
}

// ------------------------------------------------------------------ 8. Layer 1, Fiber Optics, PoE & Data Center
function genPhysical(rep:number,r:()=>number):DrillQuestion{
 const mode=rep%4;
 if(mode===0)return {id:`ph-${rep}`,deck:'physical-dc',rep,angle:'SMF LR vs MMF SR optic match',
  prompt:`Switch A has a 10GBASE-LR (1310 nm single-mode) SFP+ optic and Switch B has a 10GBASE-SR (850 nm multi-mode) SFP+ optic connected over yellow OS2 fiber. Why does the link stay down?`,
  ...pack(r,`Wavelength and fiber-mode mismatch (1310 nm SMF LR cannot talk to 850 nm MMF SR) — both ends must match optic standard & fiber type`,[
   `Yellow OS2 fiber only supports 1 Gbps`,
   `OSPF must be configured before optical carrier comes up`,
   `Swap Tx and Rx polarity and 850 nm will link with 1310 nm`,
  ]),
  why:`Optical link-up requires matching wavelength, modulation, and fiber mode on both ends: SR (850 nm) pairs with SR over aqua OM3/OM4 MMF; LR (1310 nm) pairs with LR over yellow OS2 SMF.`,
  verifyCmd:'show interfaces transceiver detail  |  show interfaces diagnostics optics',
  trap:'Swapping a patch cord without checking whether the transceiver is SR (850 nm MMF) vs LR (1310 nm SMF) or checking Rx optical power (dBm).'};
 if(mode===1)return {id:`ph-${rep}`,deck:'physical-dc',rep,angle:'XGS-PON vs GPON wavelengths',
  prompt:`On a Ciena/PON fiber plant, an XGS-PON OLT optic (1577 nm downstream / 1270 nm upstream) is plugged into a passive 1×32 splitter serving a legacy GPON ONU (1490 nm / 1310 nm). Will the GPON ONU register on that XGS-PON wavelength?`,
  ...pack(r,`No — XGS-PON (1577/1270 nm) and GPON (1490/1310 nm) use separate wavelengths so they coexist on the same splitter without interfering, requiring matching XGS-PON ONU or Combo OLT`,[
   `Yes — XGS-PON auto-negotiates down to 1490 nm on a standard XGS-PON optic`,
   `No — passive splitters only work with multi-mode OM4 fiber`,
   `Yes — any SC/APC fiber automatically converts wavelengths`,
  ]),
  why:`ITU-T G.9807.1 XGS-PON intentionally sits on 1577/1270 nm (separate from GPON 1490/1310 nm) so both can coexist over one OS2 splitter via WDM/Combo OLTs — but a pure XGS-PON optic only links with an XGS-PON ONU.`,
  verifyCmd:'show port xcvr  |  show pon onu status',
  trap:'Assuming any SC/APC PON optic links with any ONT — always verify GPON vs XGS-PON vs Combo wavelength plan.'};
 if(mode===2)return {id:`ph-${rep}`,deck:'physical-dc',rep,angle:'PoE power budget & IEEE 802.3 PSE classes',
  prompt:`A 24-port access switch has a 370 W PoE budget. You plan to connect 12 Wi-Fi 6E APs (802.3at Class 4, 30 W PSE reserved each) and 4 IP cameras (802.3af Class 3, 15.4 W PSE reserved each). What happens?`,
  ...pack(r,`Total PSE allocation is 421.6 W > 370 W budget — the last devices plugged in will be denied PoE power even though ports remain free`,[
   `All 16 devices power up at full class allocation because 16 < 24 ports`,
   `The switch automatically doubles its PoE budget using Cat6A`,
   `Only 802.3af devices count against the PoE budget`,
  ]),
  why:`Switch PoE budgets are spent in PSE class watts (accounting for cable loss above PD draw): 12 × 30 W = 360 W plus 4 × 15.4 W = 61.6 W = 421.6 W, exceeding 370 W by 51.6 W. Always sum PSE class watts and keep ≥20% headroom.`,
  verifyCmd:'show power inline',
  trap:'Summing PD wattage instead of PSE class watts (30 W Class 4 / 15.4 W Class 3), or buying a switch by port count without checking its total PoE watt budget.'};
 return {id:`ph-${rep}`,deck:'physical-dc',rep,angle:'TIA-568 horizontal copper limit & A+B DC power',
  prompt:`A ceiling AP sits 118 m of cable path away from the IDF closet over Cat6A copper, AND a DC rack server has dual PSUs plugged into the same PDU strip. What two physical rules are violated?`,
  ...pack(r,`Copper channel exceeds the 100 m TIA-568 limit (90 m permanent link + 10 m patch) AND dual PSUs lack A+B feed diversity`,[
   `Cat6A supports 300 m so only the PDU matters`,
   `Dual PSUs must always plug into the same PDU to match phase`,
   `Fiber is limited to 100 m while Cat6A reaches 550 m`,
  ]),
  why:`Ethernet over twisted-pair copper is capped at 100 m total channel (use fiber + closer IDF beyond 90 m permanent link); dual-PSU rack gear must connect PSU-1 to Feed A PDU and PSU-2 to Feed B PDU so losing one feed never drops the box.`,
  verifyCmd:'show cable-diagnostics tdr interface <if>  |  show environment power',
  trap:'Plugging both redundant PSUs into the same A-side rack PDU (single point of failure) or stretching horizontal copper past 90 m.'};
}

/** Generate a fresh procedural rep for a given drill deck and repetition index. */
export function generateDrill(deck:DrillDeckId,rep:number):DrillQuestion{
 const r=rng(hashStr(`${deck}:${rep}`));
 switch(deck){
  case 'subnetting':return genSubnet(rep,r);
  case 'vlans':return genVlans(rep,r);
  case 'arp-l2':return genArp(rep,r);
  case 'routing':return genRouting(rep,r);
  case 'redundancy':return genRedundancy(rep,r);
  case 'services':return genServices(rep,r);
  case 'security':return genSecurity(rep,r);
  case 'physical-dc':return genPhysical(rep,r);
 }
}
