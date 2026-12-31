/** v83: Visual Lab — Synchronized Interactive Topology + Expanding Packet/Frame Inspector + Live Vendor Config Studio.
 *  Inspired by Video 1.mp4 ("Access vs Trunk vs Native VLAN — Where does the VLAN tag go?"),
 *  generalized into 6 interactive networking fundamentals modules with verified Cisco IOS, Arista EOS, Juniper Junos & HPE Aruba AOS-CX configs. */

export type VisualVendor='cisco'|'arista'|'juniper'|'aruba';

export const VISUAL_VENDORS:{id:VisualVendor;label:string;fileExt:string}[]=[
 {id:'cisco',label:'Cisco IOS',fileExt:'cfg'},
 {id:'arista',label:'Arista EOS',fileExt:'cfg'},
 {id:'juniper',label:'Juniper Junos',fileExt:'set'},
 {id:'aruba',label:'HPE Aruba AOS-CX',fileExt:'cfg'},
];

export type VisualTopicId='vlan-tags'|'l2-vs-l3'|'nat-pat'|'stp-loop'|'fhrp-failover'|'tcp-acl';

export type FrameField={
 id:string;
 label:string;
 sub?:string;
 tone:'dst'|'src'|'tag'|'ip'|'type'|'data'|'nat'|'tcp'|'err';
 emphasis?:boolean;
};

export type VisualNode={
 id:string;
 label:string;
 sub?:string;
 kind:'vlan-chip'|'switch'|'router'|'host'|'cloud'|'server';
 x:number;
 y:number;
 tone?:'cyan'|'amber'|'violet'|'coral'|'slate'|'green'|'red';
};

export type VisualLink={
 id:string;
 from:string;
 to:string;
 label?:string;
 style?:'solid'|'trunk'|'dashed';
};

export type VisualStep={
 id:string;
 headline:string;
 headlineTone?:'info'|'ok'|'warn'|'danger';
 caption:string;
 path:string[];
 focusHop:number;
 packetLabel:string;
 packetSub?:string;
 packetTone:'cyan'|'amber'|'violet'|'coral'|'green'|'red';
 /** optional stage alert banner rendered cleanly beneath the SVG (never overlapping nodes) */
 stageAlert?:{text:string;tone:'ok'|'warn'|'danger'};
 nodeOverrides?:Record<string,{sub?:string;tone?:'cyan'|'amber'|'violet'|'coral'|'slate'|'green'|'red';down?:boolean}>;
 linkOverrides?:Record<string,{label?:string;tone?:'active'|'amber'|'danger'|'cut'|'muted'}>;
 frameCaption:string;
 frameFields:FrameField[];
 framePill:{text:string;tone:'cyan'|'gold'|'coral'|'green'|'red'};
 /** optional alternate frame shown while the moving packet is still on hop < focusHop (e.g. untagged on access link before hitting SW1 trunk!) */
 preHopFrame?:{frameCaption:string;frameFields:FrameField[];framePill:{text:string;tone:'cyan'|'gold'|'coral'|'green'|'red'}};
 /** optional vendor-specific frame/status overrides (e.g. Cisco HSRPv2 virtual MAC 0000.0c9f.f00a vs VRRP 0000.5e00.010a) */
 vendorOverrides?:Partial<Record<VisualVendor,{frameFields?:FrameField[];framePill?:{text:string;tone:'cyan'|'gold'|'coral'|'green'|'red'};statusNote?:string}>>;
 highlightLines:Record<VisualVendor,number[]>;
 highlightTone?:'info'|'ok'|'warn'|'danger';
 statusNote:string;
};

export type VisualMode={
 id:string;
 label:string;
 tone?:'cyan'|'green'|'amber'|'red';
 steps:VisualStep[];
};

export type VisualTopic={
 id:VisualTopicId;
 title:string;
 subtitle:string;
 category:'Switching'|'Routing'|'Security & HA';
 configHost:string;
 /** device model key used by unit tests to verify every runnable vendor config executes with zero CLI refusals */
 cliModels:Record<VisualVendor,string>;
 /** vendors whose tab intentionally displays an explanatory hardware note instead of runnable CLI (e.g., L3 switches that do not run NAT) */
 nonRunnable?:Partial<Record<VisualVendor,boolean>>;
 practice?:{kind:'bootcamp';trackId:'cisco-ccna';moduleIdx:number;label:string};
 nodes:VisualNode[];
 links:VisualLink[];
 configs:Record<VisualVendor,string[]>;
 modes:VisualMode[];
};

const ETH_UNTAGGED:FrameField[]=[
 {id:'dst',label:'Dst MAC',sub:'6B',tone:'dst'},
 {id:'src',label:'Src MAC',sub:'6B',tone:'src'},
 {id:'type',label:'Type',sub:'0x0800',tone:'type'},
 {id:'data',label:'Data',sub:'Payload',tone:'data'},
];

const ethTagged=(vlan:number):FrameField[]=>[
 {id:'dst',label:'Dst MAC',sub:'6B',tone:'dst'},
 {id:'src',label:'Src MAC',sub:'6B',tone:'src'},
 {id:'tag',label:'802.1Q',sub:`VLAN ${vlan} · 4B`,tone:'tag',emphasis:true},
 {id:'type',label:'Type',sub:'0x0800',tone:'type'},
 {id:'data',label:'Data',sub:'Payload',tone:'data'},
];

/* ============================================================================
 * 1. ACCESS vs TRUNK vs NATIVE VLAN (Video 1.mp4 — exact interactive edition!)
 * ========================================================================== */
const VLAN_TOPIC:VisualTopic={
 id:'vlan-tags',
 title:'Access vs Trunk vs Native VLAN',
 subtitle:'Where does the 802.1Q VLAN tag go—and why does a Native VLAN mismatch break isolation?',
 category:'Switching',
 configHost:'SW1',
 cliModels:{cisco:'c9300-48p',arista:'arista-720xp-48zc2',juniper:'ex4400-48p',aruba:'cx-8325-jl625a'},
 practice:{kind:'bootcamp',trackId:'cisco-ccna',moduleIdx:2,label:'Practice Trunks & VLANs in Live Bootcamp'},
 nodes:[
  {id:'v10-l',label:'VLAN 10',kind:'vlan-chip',x:72,y:46,tone:'cyan'},
  {id:'v20-l',label:'VLAN 20',kind:'vlan-chip',x:72,y:112,tone:'amber'},
  {id:'v30-l',label:'VLAN 30',kind:'vlan-chip',x:72,y:178,tone:'violet'},
  {id:'v99-l',label:'VLAN 99',kind:'vlan-chip',x:72,y:244,tone:'coral'},
  {id:'sw1',label:'SW1',sub:'native 99',kind:'switch',x:316,y:145,tone:'cyan'},
  {id:'sw2',label:'SW2',sub:'native 99',kind:'switch',x:604,y:145,tone:'cyan'},
  {id:'v10-r',label:'VLAN 10',kind:'vlan-chip',x:848,y:46,tone:'cyan'},
  {id:'v20-r',label:'VLAN 20',kind:'vlan-chip',x:848,y:112,tone:'amber'},
  {id:'v30-r',label:'VLAN 30',kind:'vlan-chip',x:848,y:178,tone:'violet'},
  {id:'v99-r',label:'VLAN 99',kind:'vlan-chip',x:848,y:244,tone:'coral'},
 ],
 links:[
  {id:'l-v10',from:'v10-l',to:'sw1',label:'Access port'},
  {id:'l-v20',from:'v20-l',to:'sw1'},
  {id:'l-v30',from:'v30-l',to:'sw1'},
  {id:'l-v99',from:'v99-l',to:'sw1'},
  {id:'l-trunk',from:'sw1',to:'sw2',label:'802.1Q TRUNK',style:'trunk'},
  {id:'r-v10',from:'sw2',to:'v10-r'},
  {id:'r-v20',from:'sw2',to:'v20-r'},
  {id:'r-v30',from:'sw2',to:'v30-r'},
  {id:'r-v99',from:'sw2',to:'v99-r'},
 ],
 configs:{
  cisco:[
   'vlan 10,20,30,99',
   'interface GigabitEthernet1/0/1',
   ' switchport mode access',
   ' switchport access vlan 10',
   ' spanning-tree portfast',
   '!',
   'interface TenGigabitEthernet1/1/1',
   ' switchport mode trunk',
   ' switchport trunk native vlan 99',
   ' switchport trunk allowed vlan 10,20,30,99',
  ],
  arista:[
   'vlan 10,20,30,99',
   'interface Ethernet1',
   ' switchport mode access',
   ' switchport access vlan 10',
   ' spanning-tree portfast',
   '!',
   'interface Ethernet49',
   ' switchport mode trunk',
   ' switchport trunk native vlan 99',
   ' switchport trunk allowed vlan 10,20,30,99',
  ],
  juniper:[
   'set vlans VLAN10 vlan-id 10',
   'set vlans VLAN20 vlan-id 20',
   'set vlans VLAN30 vlan-id 30',
   'set vlans VLAN99 vlan-id 99',
   'set interfaces ge-0/0/0 unit 0 family ethernet-switching interface-mode access',
   'set interfaces ge-0/0/0 unit 0 family ethernet-switching vlan members VLAN10',
   'set protocols rstp interface ge-0/0/0 edge',
   'set interfaces xe-0/2/0 unit 0 family ethernet-switching interface-mode trunk',
   'set interfaces xe-0/2/0 native-vlan-id 99',
   'set interfaces xe-0/2/0 unit 0 family ethernet-switching vlan members VLAN10',
   'set interfaces xe-0/2/0 unit 0 family ethernet-switching vlan members VLAN20',
   'set interfaces xe-0/2/0 unit 0 family ethernet-switching vlan members VLAN30',
   'set interfaces xe-0/2/0 unit 0 family ethernet-switching vlan members VLAN99',
  ],
  aruba:[
   'vlan 10,20,30,99',
   'interface 1/1/1',
   ' no routing',
   ' vlan access 10',
   ' spanning-tree port-type admin-edge',
   '!',
   'interface 1/1/49',
   ' no routing',
   ' vlan trunk native 99',
   ' vlan trunk allowed 10,20,30,99',
  ],
 },
 modes:[
  {
   id:'access',
   label:'ACCESS',
   tone:'cyan',
   steps:[
    {
     id:'acc-1',
     headline:'Access port: one VLAN only',
     headlineTone:'info',
     caption:'An access port belongs to a single VLAN (VLAN 10). The PC sends an ordinary Ethernet frame—it knows nothing about VLANs.',
     path:['v10-l','sw1'],
     focusHop:0,
     packetLabel:'10',
     packetTone:'cyan',
     linkOverrides:{'l-v10':{tone:'active'}},
     frameCaption:'ETHERNET FRAME ON ACCESS LINK (PC → SW1)',
     frameFields:ETH_UNTAGGED,
     framePill:{text:'UNTAGGED · PC → SW1',tone:'cyan'},
     highlightLines:{cisco:[2,3],arista:[2,3],juniper:[5],aruba:[2,3]},
     highlightTone:'info',
     statusNote:'mode=access · vlan=10 · tag=none',
    },
    {
     id:'acc-2',
     headline:'Frames stay untagged',
     headlineTone:'info',
     caption:'SW1 classifies the frame into VLAN 10 inside its switch fabric only. On the copper wire to the PC, zero 802.1Q bytes are added.',
     path:['v10-l','sw1'],
     focusHop:0,
     packetLabel:'10',
     packetTone:'cyan',
     linkOverrides:{'l-v10':{tone:'active'}},
     frameCaption:'ETHERNET FRAME ON ACCESS LINK (STAYS UNTAGGED)',
     frameFields:ETH_UNTAGGED,
     framePill:{text:'UNTAGGED · PC → SW1',tone:'cyan'},
     highlightLines:{cisco:[4],arista:[4],juniper:[6],aruba:[4]},
     highlightTone:'info',
     statusNote:'access · tag=none · assigned to VLAN 10 internally',
    },
    {
     id:'acc-3',
     headline:'Built for PCs, phones, printers',
     headlineTone:'ok',
     caption:'PortFast / admin-edge skips the 30-second STP listening/learning wait so workstations get DHCP right when plugged in.',
     path:['v10-l','sw1'],
     focusHop:0,
     packetLabel:'10',
     packetTone:'cyan',
     linkOverrides:{'l-v10':{tone:'active'}},
     frameCaption:'ETHERNET FRAME ON ACCESS LINK (EDGE PORT ACTIVE)',
     frameFields:ETH_UNTAGGED,
     framePill:{text:'UNTAGGED · EDGE PORT',tone:'green'},
     highlightLines:{cisco:[5],arista:[5],juniper:[7],aruba:[5]},
     highlightTone:'ok',
     statusNote:'vlan=10 · edge port=on · immediate forwarding',
    },
   ],
  },
  {
   id:'trunk',
   label:'TRUNK',
   tone:'green',
   steps:[
    {
     id:'trk-1',
     headline:'SW1 adds an 802.1Q tag',
     headlineTone:'ok',
     caption:'Before sending VLAN 10 onto the 802.1Q trunk, SW1 inserts a 4-byte 802.1Q tag right between Src MAC and Type.',
     path:['v10-l','sw1','sw2'],
     focusHop:1,
     packetLabel:'10',
     packetSub:'TAG 10',
     packetTone:'cyan',
     linkOverrides:{'l-v10':{tone:'active'},'l-trunk':{tone:'active'}},
     preHopFrame:{frameCaption:'ETHERNET FRAME ON ACCESS LINK (UNTAGGED UNTIL SW1)',frameFields:ETH_UNTAGGED,framePill:{text:'UNTAGGED · PC → SW1',tone:'cyan'}},
     frameCaption:'ETHERNET FRAME ON 802.1Q TRUNK (4-BYTE TAG INSERTED)',
     frameFields:ethTagged(10),
     framePill:{text:'TAGGED · SW1 → SW2',tone:'gold'},
     highlightLines:{cisco:[7,8],arista:[7,8],juniper:[8],aruba:[7,8]},
     highlightTone:'ok',
     statusNote:'mode=trunk · 802.1Q tag=10 added on trunk egress',
    },
    {
     id:'trk-2',
     headline:'SW2 reads the tag and strips it',
     headlineTone:'ok',
     caption:'SW2 reads VLAN 10 from the 802.1Q header, strips the 4-byte tag before the access port, and delivers a clean untagged frame to the PC.',
     path:['sw1','sw2','v10-r'],
     focusHop:1,
     packetLabel:'10',
     packetTone:'cyan',
     linkOverrides:{'l-trunk':{tone:'active'},'r-v10':{tone:'active'}},
     preHopFrame:{frameCaption:'ETHERNET FRAME ON 802.1Q TRUNK (CARRYING VLAN 10 TAG)',frameFields:ethTagged(10),framePill:{text:'TAGGED · SW1 → SW2',tone:'gold'}},
     frameCaption:'ETHERNET FRAME ON EGRESS ACCESS LINK (TAG STRIPPED)',
     frameFields:ETH_UNTAGGED,
     framePill:{text:'UNTAGGED · SW2 → VLAN 10 PC',tone:'cyan'},
     highlightLines:{cisco:[10],arista:[10],juniper:[10],aruba:[10]},
     highlightTone:'ok',
     statusNote:'SW2 stripped 802.1Q tag · delivered untagged to VLAN 10',
    },
    {
     id:'trk-3',
     headline:'The tag keeps VLANs apart (VLAN 20)',
     headlineTone:'ok',
     caption:'Multiple VLANs share one physical trunk. Tagging VLAN 20 guarantees SW2 forwards it ONLY to VLAN 20 ports.',
     path:['v20-l','sw1','sw2','v20-r'],
     focusHop:1,
     packetLabel:'20',
     packetSub:'TAG 20',
     packetTone:'amber',
     linkOverrides:{'l-v20':{tone:'active'},'l-trunk':{tone:'active'},'r-v20':{tone:'active'}},
     preHopFrame:{frameCaption:'ETHERNET FRAME ON ACCESS LINK (UNTAGGED)',frameFields:ETH_UNTAGGED,framePill:{text:'UNTAGGED · ACCESS LINK',tone:'cyan'}},
     frameCaption:'ETHERNET FRAME ON 802.1Q TRUNK (VLAN 20 TAGGED)',
     frameFields:ethTagged(20),
     framePill:{text:'TAGGED · VLAN 20 ON TRUNK',tone:'gold'},
     highlightLines:{cisco:[10],arista:[10],juniper:[11],aruba:[10]},
     highlightTone:'ok',
     statusNote:'allowed=10,20,30,99 · carrying VLAN 20 tagged',
    },
    {
     id:'trk-4',
     headline:'The tag keeps VLANs apart (VLAN 30)',
     headlineTone:'ok',
     caption:'VLAN 30 rides the exact same fiber trunk with an 802.1Q VLAN 30 tag—zero bleed between Staff (10), Servers (20), and Guest (30).',
     path:['v30-l','sw1','sw2','v30-r'],
     focusHop:1,
     packetLabel:'30',
     packetSub:'TAG 30',
     packetTone:'violet',
     linkOverrides:{'l-v30':{tone:'active'},'l-trunk':{tone:'active'},'r-v30':{tone:'active'}},
     preHopFrame:{frameCaption:'ETHERNET FRAME ON ACCESS LINK (UNTAGGED)',frameFields:ETH_UNTAGGED,framePill:{text:'UNTAGGED · ACCESS LINK',tone:'cyan'}},
     frameCaption:'ETHERNET FRAME ON 802.1Q TRUNK (VLAN 30 TAGGED)',
     frameFields:ethTagged(30),
     framePill:{text:'TAGGED · VLAN 30 ON TRUNK',tone:'gold'},
     highlightLines:{cisco:[10],arista:[10],juniper:[12],aruba:[10]},
     highlightTone:'ok',
     statusNote:'allowed=10,20,30,99 · carrying VLAN 30 tagged',
    },
   ],
  },
  {
   id:'native',
   label:'NATIVE',
   tone:'amber',
   steps:[
    {
     id:'nat-1',
     headline:'Native VLAN crosses untagged',
     headlineTone:'warn',
     caption:'One VLAN on an 802.1Q trunk is designated the Native VLAN (here VLAN 99). SW1 sends VLAN 99 frames across the trunk with NO 802.1Q tag.',
     path:['v99-l','sw1','sw2'],
     focusHop:1,
     packetLabel:'99',
     packetTone:'coral',
     linkOverrides:{'l-v99':{tone:'amber'},'l-trunk':{tone:'amber'}},
     frameCaption:'ETHERNET FRAME ON 802.1Q TRUNK (NATIVE VLAN 99 = UNTAGGED)',
     frameFields:ETH_UNTAGGED,
     framePill:{text:'NO TAG · NATIVE VLAN 99',tone:'coral'},
     highlightLines:{cisco:[9],arista:[9],juniper:[9],aruba:[9]},
     highlightTone:'warn',
     statusNote:'native=99 · tag=none · untagged on trunk',
    },
    {
     id:'nat-2',
     headline:'Matching native VLAN lands in VLAN 99',
     headlineTone:'ok',
     caption:'Because SW2 is also set to native 99, it assigns every untagged trunk frame straight back into VLAN 99.',
     path:['sw1','sw2','v99-r'],
     focusHop:1,
     packetLabel:'99',
     packetTone:'coral',
     linkOverrides:{'l-trunk':{tone:'amber'},'r-v99':{tone:'amber'}},
     frameCaption:'ETHERNET FRAME DELIVERED TO VLAN 99 ON SW2',
     frameFields:ETH_UNTAGGED,
     framePill:{text:'NO TAG · NATIVE VLAN 99 ✓',tone:'green'},
     highlightLines:{cisco:[9],arista:[9],juniper:[9],aruba:[9]},
     highlightTone:'ok',
     statusNote:'SW1 native=99 · SW2 native=99 ✓ · clean match',
    },
   ],
  },
  {
   id:'mismatch',
   label:'MISMATCH!',
   tone:'red',
   steps:[
    {
     id:'mis-1',
     headline:'Mismatch? Traffic jumps VLANs!',
     headlineTone:'danger',
     caption:'SW1 has native VLAN 99, so it puts VLAN 99 onto the trunk UNTAGGED. Watch what happens when SW2 is left at default native VLAN 1…',
     path:['v99-l','sw1','sw2'],
     focusHop:1,
     packetLabel:'99',
     packetTone:'coral',
     nodeOverrides:{sw2:{sub:'native 1 ✕',tone:'red'}},
     linkOverrides:{'l-v99':{tone:'amber'},'l-trunk':{tone:'danger'}},
     frameCaption:'ETHERNET FRAME ON TRUNK (UNTAGGED FROM SW1 NATIVE 99)',
     frameFields:ETH_UNTAGGED,
     framePill:{text:'SAME FRAME · NO TAG ON WIRE',tone:'red'},
     highlightLines:{cisco:[9],arista:[9],juniper:[9],aruba:[9]},
     highlightTone:'danger',
     statusNote:'SW1 native=99 · SW2 native=1 ✕ · mismatch warning',
    },
    {
     id:'mis-2',
     headline:'Mismatch? Traffic jumps VLANs!',
     headlineTone:'danger',
     caption:'SW2 receives the untagged frame and assumes it belongs to its OWN native VLAN (VLAN 1)! Traffic silently leaps from VLAN 99 into VLAN 1.',
     path:['sw1','sw2'],
     focusHop:0,
     packetLabel:'1',
     packetTone:'red',
     stageAlert:{text:'SW2 puts it in VLAN 1 ✕ — native VLAN mismatch lets traffic hop VLANs!',tone:'danger'},
     nodeOverrides:{sw2:{sub:'native 1 ✕',tone:'red'}},
     linkOverrides:{'l-trunk':{tone:'danger'}},
     frameCaption:'ETHERNET FRAME ON TRUNK (VLAN HOPPING BUG)',
     frameFields:[
      {id:'dst',label:'Dst MAC',sub:'6B',tone:'dst'},
      {id:'src',label:'Src MAC',sub:'6B',tone:'src'},
      {id:'type',label:'Type',sub:'0x0800',tone:'type'},
      {id:'data',label:'Data',sub:'Now in VLAN 1!',tone:'err',emphasis:true},
     ],
     framePill:{text:'SAME FRAME · WRONG VLAN',tone:'red'},
     highlightLines:{cisco:[9],arista:[9],juniper:[9],aruba:[9]},
     highlightTone:'danger',
     statusNote:'SW1 native=99 · SW2 native=1 ✕ · CDP/LLDP native VLAN mismatch!',
    },
   ],
  },
 ],
};

/* ============================================================================
 * 2. ARP & L2 SWITCHING vs L3 ROUTING ("What changes at each hop?")
 * ========================================================================== */
const L2L3_TOPIC:VisualTopic={
 id:'l2-vs-l3',
 title:'L2 Switching vs L3 Routing (MAC vs IP)',
 subtitle:'Watch Layer-2 MAC addresses rewrite at the router while Layer-3 IP addresses stay locked end-to-end.',
 category:'Routing',
 configHost:'R1',
 cliModels:{cisco:'c8300-2n2s-4t2x',arista:'arista-7280sr3-48yc8',juniper:'mx204',aruba:'cx-8325-jl625a'},
 practice:{kind:'bootcamp',trackId:'cisco-ccna',moduleIdx:5,label:'Practice Inter-VLAN Routing in Live Bootcamp'},
 nodes:[
  {id:'pc1',label:'PC-1',sub:'10.60.10.10\nAA:10',kind:'host',x:92,y:145,tone:'cyan'},
  {id:'sw1',label:'SW1',sub:'L2 Switch',kind:'switch',x:334,y:145,tone:'slate'},
  {id:'r1',label:'R1',sub:'.10.1 | .20.1',kind:'router',x:586,y:145,tone:'amber'},
  {id:'srv1',label:'SRV-1',sub:'10.60.20.10\nBB:20',kind:'server',x:828,y:145,tone:'green'},
 ],
 links:[
  {id:'l-pc-sw',from:'pc1',to:'sw1',label:'VLAN 10'},
  {id:'l-sw-r1',from:'sw1',to:'r1',label:'LAN · R1:00'},
  {id:'l-r1-srv',from:'r1',to:'srv1',label:'SRV · R1:01'},
 ],
 configs:{
  cisco:[
   'interface GigabitEthernet0/0/0',
   ' description LAN VLAN 10 Gateway',
   ' ip address 10.60.10.1 255.255.255.0',
   ' no shutdown',
   '!',
   'interface GigabitEthernet0/0/1',
   ' description Server VLAN 20 Gateway',
   ' ip address 10.60.20.1 255.255.255.0',
   ' no shutdown',
  ],
  arista:[
   'interface Ethernet1',
   ' no switchport',
   ' ip address 10.60.10.1/24',
   '!',
   'interface Ethernet2',
   ' no switchport',
   ' ip address 10.60.20.1/24',
  ],
  juniper:[
   'set interfaces xe-0/1/0 unit 0 family inet address 10.60.10.1/24',
   'set interfaces xe-0/1/1 unit 0 family inet address 10.60.20.1/24',
   'commit',
  ],
  aruba:[
   'interface 1/1/1',
   ' routing',
   ' ip address 10.60.10.1/24',
   ' no shutdown',
   'interface 1/1/2',
   ' routing',
   ' ip address 10.60.20.1/24',
   ' no shutdown',
  ],
 },
 modes:[
  {
   id:'l3-hop',
   label:'ACROSS ROUTER (L3)',
   tone:'amber',
   steps:[
    {
     id:'hop-1',
     headline:'Hop 1: PC-1 targets its gateway MAC, NOT SRV-1’s MAC',
     headlineTone:'info',
     caption:'10.60.20.10 is on a different subnet, so PC-1 sets Dst MAC = R1’s LAN MAC (R1:00) while keeping Dst IP = 10.60.20.10.',
     path:['pc1','sw1','r1'],
     focusHop:1,
     packetLabel:'→ R1:00',
     packetTone:'cyan',
     linkOverrides:{'l-pc-sw':{tone:'active'},'l-sw-r1':{tone:'active'}},
     frameCaption:'FRAME ON HOP 1 (PC-1 → SW1 → R1)',
     frameFields:[
      {id:'dst',label:'Dst MAC',sub:'R1:00 (GW)',tone:'dst',emphasis:true},
      {id:'src',label:'Src MAC',sub:'AA:10 (PC-1)',tone:'src'},
      {id:'sip',label:'Src IP',sub:'10.60.10.10',tone:'ip'},
      {id:'dip',label:'Dst IP',sub:'10.60.20.10',tone:'ip'},
      {id:'data',label:'Data',sub:'ICMP Echo',tone:'data'},
     ],
     framePill:{text:'L2 = GATEWAY MAC · L3 = END-TO-END IP',tone:'cyan'},
     highlightLines:{cisco:[1,3],arista:[1,3],juniper:[1],aruba:[1,3]},
     highlightTone:'info',
     statusNote:'SW1 forwards unchanged at L2 · R1 strips L2 header on ingress',
    },
    {
     id:'hop-2',
     headline:'Hop 2: R1 rewrites L2 MACs; L3 IPs stay untouched!',
     headlineTone:'ok',
     caption:'R1 looks up 10.60.20.10 in its routing table, decrements TTL, and builds a BRAND-NEW L2 header (Src=R1:01, Dst=BB:20). The IPs NEVER change.',
     path:['r1','srv1'],
     focusHop:0,
     packetLabel:'R1:01 → BB:20',
     packetTone:'green',
     stageAlert:{text:'L2 MACs rewritten at router · L3 IPs unchanged end-to-end ✓',tone:'ok'},
     linkOverrides:{'l-r1-srv':{tone:'active'}},
     frameCaption:'FRAME ON HOP 2 (R1 → SRV-1)',
     frameFields:[
      {id:'dst',label:'Dst MAC',sub:'BB:20 (SRV-1)',tone:'tag',emphasis:true},
      {id:'src',label:'Src MAC',sub:'R1:01 (R1)',tone:'tag',emphasis:true},
      {id:'sip',label:'Src IP',sub:'10.60.10.10',tone:'ip'},
      {id:'dip',label:'Dst IP',sub:'10.60.20.10',tone:'ip'},
      {id:'data',label:'Data',sub:'TTL - 1',tone:'data'},
     ],
     framePill:{text:'NEW L2 HEADER · SAME L3 IP HEADER',tone:'gold'},
     highlightLines:{cisco:[6,8],arista:[5,7],juniper:[2],aruba:[5,7]},
     highlightTone:'ok',
     statusNote:'R1 decremented TTL & rewrote L2 MACs for 10.60.20.0/24',
    },
   ],
  },
  {
   id:'arp',
   label:'ARP REQUEST / REPLY',
   tone:'cyan',
   steps:[
    {
     id:'arp-1',
     headline:'ARP Broadcast: "Who has 10.60.10.1?"',
     headlineTone:'info',
     caption:'Before PC-1 can send anything off-subnet, it broadcasts an ARP Request to FF:FF:FF:FF:FF:FF asking for its gateway’s MAC.',
     path:['pc1','sw1','r1'],
     focusHop:0,
     packetLabel:'ARP REQ',
     packetTone:'amber',
     linkOverrides:{'l-pc-sw':{tone:'amber'},'l-sw-r1':{tone:'amber'}},
     frameCaption:'ARP REQUEST FRAME (L2 BROADCAST)',
     frameFields:[
      {id:'dst',label:'Dst MAC',sub:'FF:FF:FF:FF:FF:FF',tone:'tag',emphasis:true},
      {id:'src',label:'Src MAC',sub:'AA:10',tone:'src'},
      {id:'type',label:'Type',sub:'0x0806 ARP',tone:'type'},
      {id:'data',label:'Target IP',sub:'Who has 10.60.10.1?',tone:'data'},
     ],
     framePill:{text:'BROADCAST · FLOODED IN VLAN 10 ONLY',tone:'gold'},
     highlightLines:{cisco:[3],arista:[3],juniper:[1],aruba:[3]},
     highlightTone:'warn',
     statusNote:'SW1 floods FF:FF:FF:FF:FF:FF within VLAN 10 · R1 stops broadcasts',
    },
    {
     id:'arp-2',
     headline:'ARP Unicast Reply: "10.60.10.1 is at R1:00"',
     headlineTone:'ok',
     caption:'R1 replies directly (unicast) with its LAN MAC. PC-1 caches 10.60.10.1 → R1:00 in its ARP table and sends the packet.',
     path:['r1','sw1','pc1'],
     focusHop:1,
     packetLabel:'ARP REPLY',
     packetTone:'green',
     linkOverrides:{'l-sw-r1':{tone:'active'},'l-pc-sw':{tone:'active'}},
     frameCaption:'ARP REPLY FRAME (UNICAST BACK TO PC-1)',
     frameFields:[
      {id:'dst',label:'Dst MAC',sub:'AA:10 (PC-1)',tone:'dst'},
      {id:'src',label:'Src MAC',sub:'R1:00 (GW)',tone:'tag',emphasis:true},
      {id:'type',label:'Type',sub:'0x0806 ARP',tone:'type'},
      {id:'data',label:'Answer',sub:'10.60.10.1 = R1:00',tone:'data'},
     ],
     framePill:{text:'UNICAST REPLY · ARP CACHE UPDATED',tone:'green'},
     highlightLines:{cisco:[1,3],arista:[1,3],juniper:[1],aruba:[1,3]},
     highlightTone:'ok',
     statusNote:'PC-1 ARP table: 10.60.10.1 -> R1:00 (resolved)',
    },
   ],
  },
 ],
};

/* ============================================================================
 * 3. NAT / PAT OVERLOAD ("How private 10.x reaches the internet")
 * ========================================================================== */
const NAT_TOPIC:VisualTopic={
 id:'nat-pat',
 title:'NAT / PAT Overload (Private → Public IP)',
 subtitle:'Watch R1 translate RFC 1918 10.60.10.10:51422 into its public WAN IP—and see why ISP drops packets without NAT.',
 category:'Routing',
 configHost:'R1',
 cliModels:{cisco:'c8300-2n2s-4t2x',arista:'arista-7280sr3-48yc8',juniper:'srx1500',aruba:'cx-8325-jl625a'},
 nonRunnable:{arista:true,aruba:true},
 practice:{kind:'bootcamp',trackId:'cisco-ccna',moduleIdx:8,label:'Practice Edge NAT/PAT in Live Bootcamp'},
 nodes:[
  {id:'pc1',label:'PC-1',sub:'10.60.10.10\n(Private)',kind:'host',x:110,y:145,tone:'cyan'},
  {id:'r1',label:'R1 Edge',sub:'in .10.1\nout 198.51.100.2',kind:'router',x:460,y:145,tone:'amber'},
  {id:'isp',label:'ISP / 8.8.8.8',sub:'Public Internet',kind:'cloud',x:810,y:145,tone:'green'},
 ],
 links:[
  {id:'l-in',from:'pc1',to:'r1',label:'Inside LAN'},
  {id:'l-out',from:'r1',to:'isp',label:'Outside WAN'},
 ],
 configs:{
  cisco:[
   'access-list 1 permit 10.60.0.0 0.0.255.255',
   '!',
   'interface GigabitEthernet0/0/0',
   ' ip address 10.60.10.1 255.255.255.0',
   ' ip nat inside',
   'interface GigabitEthernet0/0/1',
   ' ip address 198.51.100.2 255.255.255.252',
   ' ip nat outside',
   '!',
   'ip nat inside source list 1 interface GigabitEthernet0/0/1 overload',
  ],
  arista:[
   '! Note: Arista EOS data-center switches route L3 at line rate',
   '! and do not run IOS-style edge NAT/PAT overload in Network Atlas.',
   '! Deploy NAT/PAT on a border router or firewall (Cisco IOS-XE,',
   '! Juniper SRX, Palo Alto, or FortiGate) at the internet edge.',
  ],
  juniper:[
   'set security nat source rule-set LAN-TO-ISP from zone trust',
   'set security nat source rule-set LAN-TO-ISP to zone untrust',
   'set security nat source rule-set LAN-TO-ISP rule PAT match source-address 10.60.0.0/16',
   'set security nat source rule-set LAN-TO-ISP rule PAT then source-nat interface',
   'commit',
  ],
  aruba:[
   '! Note: HPE Aruba AOS-CX switches do not perform NAT/PAT.',
   '! Edge NAT/PAT overload runs on a dedicated edge router or firewall',
   '! (e.g., Cisco IOS-XE, Juniper SRX, Palo Alto, or FortiGate).',
  ],
 },
 modes:[
  {
   id:'outbound',
   label:'OUTBOUND PAT',
   tone:'green',
   steps:[
    {
     id:'nat-out-1',
     headline:'Inside LAN: packet carries private RFC 1918 source IP',
     headlineTone:'info',
     caption:'PC-1 opens HTTPS to 8.8.8.8:443 from private IP 10.60.10.10 and ephemeral source port 51422.',
     path:['pc1','r1'],
     focusHop:0,
     packetLabel:'10.60.10.10:51422',
     packetTone:'cyan',
     linkOverrides:{'l-in':{tone:'active'}},
     frameCaption:'IP PACKET ON INSIDE LINK (BEFORE PAT)',
     frameFields:[
      {id:'sip',label:'Src IP:Port',sub:'10.60.10.10:51422',tone:'ip',emphasis:true},
      {id:'dip',label:'Dst IP:Port',sub:'8.8.8.8:443',tone:'dst'},
      {id:'data',label:'Data',sub:'HTTPS Request',tone:'data'},
     ],
     framePill:{text:'PRIVATE RFC 1918 · INSIDE LOCAL',tone:'cyan'},
     vendorOverrides:{
      arista:{statusNote:'Arista EOS switch note: L3 switches route packets; edge NAT runs on a border router/firewall.'},
      aruba:{statusNote:'Aruba AOS-CX switch note: AOS-CX switches do not do NAT; edge NAT runs on a border router/firewall.'},
     },
     highlightLines:{cisco:[3,5],arista:[1,2],juniper:[1],aruba:[1]},
     highlightTone:'info',
     statusNote:'Packet arrived on inside LAN · matched private 10.60.0.0/16',
    },
    {
     id:'nat-out-2',
     headline:'R1 rewrites Src IP → public 198.51.100.2 & records PAT port',
     headlineTone:'ok',
     caption:'R1 swaps Src IP to its public outside IP (198.51.100.2:1024) and stores the mapping so thousands of PCs can share ONE public IP.',
     path:['r1','isp'],
     focusHop:0,
     packetLabel:'198.51.100.2:1024',
     packetTone:'green',
     stageAlert:{text:'PAT Table: 10.60.10.10:51422 ↔ 198.51.100.2:1024 ✓',tone:'ok'},
     linkOverrides:{'l-out':{tone:'active'}},
     frameCaption:'IP PACKET ON OUTSIDE LINK (TRANSLATED BY PAT)',
     frameFields:[
      {id:'sip',label:'Src IP:Port',sub:'198.51.100.2:1024',tone:'nat',emphasis:true},
      {id:'dip',label:'Dst IP:Port',sub:'8.8.8.8:443',tone:'dst'},
      {id:'data',label:'Data',sub:'HTTPS Request',tone:'data'},
     ],
     framePill:{text:'TRANSLATED · INSIDE GLOBAL (OVERLOAD)',tone:'gold'},
     vendorOverrides:{
      arista:{statusNote:'Arista EOS switch note: deploy NAT/PAT on a border router or firewall.'},
      aruba:{statusNote:'Aruba AOS-CX switch note: deploy NAT/PAT on a border router or firewall.'},
     },
     highlightLines:{cisco:[8,10],arista:[3,4],juniper:[3,4],aruba:[2,3]},
     highlightTone:'ok',
     statusNote:'PAT entry created · ISP sees routable public IP 198.51.100.2',
    },
   ],
  },
  {
   id:'return',
   label:'RETURN TRAFFIC',
   tone:'cyan',
   steps:[
    {
     id:'nat-ret-1',
     headline:'ISP replies to 198.51.100.2:1024 → R1 translates back to PC-1',
     headlineTone:'ok',
     caption:'8.8.8.8 replies to 198.51.100.2:1024. R1 matches port 1024 in its PAT table and rewrites Dst IP back to 10.60.10.10:51422.',
     path:['isp','r1','pc1'],
     focusHop:1,
     packetLabel:'→ 10.60.10.10:51422',
     packetTone:'green',
     linkOverrides:{'l-out':{tone:'active'},'l-in':{tone:'active'}},
     frameCaption:'RETURN PACKET AFTER REVERSE-PAT ON R1',
     frameFields:[
      {id:'sip',label:'Src IP:Port',sub:'8.8.8.8:443',tone:'dst'},
      {id:'dip',label:'Dst IP:Port',sub:'10.60.10.10:51422',tone:'nat',emphasis:true},
      {id:'data',label:'Data',sub:'HTTPS Reply ✓',tone:'data'},
     ],
     framePill:{text:'MATCHED PORT 1024 → DELIVERED TO PC-1',tone:'green'},
     highlightLines:{cisco:[10],arista:[3,4],juniper:[4],aruba:[2,3]},
     highlightTone:'ok',
     statusNote:'Reverse PAT succeeded · PC-1 receives reply cleanly',
    },
   ],
  },
  {
   id:'no-nat',
   label:'NO NAT (DROPPED!)',
   tone:'red',
   steps:[
    {
     id:'nat-drop-1',
     headline:'Without NAT: ISP has no route back to 10.60.10.10!',
     headlineTone:'danger',
     caption:'Private RFC 1918 addresses are never routed on the public internet. Without NAT/PAT on R1, the reply is blackholed at the ISP.',
     path:['pc1','r1','isp'],
     focusHop:1,
     packetLabel:'10.60.10.10 ✕',
     packetTone:'red',
     stageAlert:{text:'ISP drops RFC 1918 private 10.60.10.10 — no public return route ✕',tone:'danger'},
     nodeOverrides:{isp:{sub:'No route to 10.60/16 ✕',tone:'red'}},
     linkOverrides:{'l-out':{tone:'danger'}},
     frameCaption:'UNTRANSLATED PACKET ON PUBLIC WAN LINK',
     frameFields:[
      {id:'sip',label:'Src IP',sub:'10.60.10.10 (PRIVATE!)',tone:'err',emphasis:true},
      {id:'dip',label:'Dst IP',sub:'8.8.8.8',tone:'dst'},
      {id:'data',label:'Result',sub:'Return dropped ✕',tone:'err'},
     ],
     framePill:{text:'UNROUTABLE PRIVATE IP · NO RETURN PATH',tone:'red'},
     highlightLines:{cisco:[10],arista:[3,4],juniper:[4],aruba:[2,3]},
     highlightTone:'danger',
     statusNote:'Missing NAT overload · ISP drops RFC 1918 return traffic',
    },
   ],
  },
 ],
};

/* ============================================================================
 * 4. SPANNING TREE (RSTP) LOOP PREVENTION ("Why is that port amber?")
 * ========================================================================== */
const STP_TOPIC:VisualTopic={
 id:'stp-loop',
 title:'Spanning Tree (RSTP) Loop Prevention',
 subtitle:'See how Root Bridge election turns one redundant uplink amber (BLK) to prevent broadcast storms—and flips to green on failover.',
 category:'Switching',
 configHost:'CORE-SW1',
 cliModels:{cisco:'c9300-48p',arista:'arista-720xp-48zc2',juniper:'ex4400-48p',aruba:'cx-8325-jl625a'},
 practice:{kind:'bootcamp',trackId:'cisco-ccna',moduleIdx:4,label:'Practice STP Root Bridge in Live Bootcamp'},
 nodes:[
  {id:'c1',label:'CORE-SW1',sub:'Priority 24576\nROOT',kind:'switch',x:196,y:76,tone:'green'},
  {id:'c2',label:'CORE-SW2',sub:'Priority 28672\nBackup',kind:'switch',x:724,y:76,tone:'cyan'},
  {id:'a1',label:'ACC-SW1',sub:'Priority 32768',kind:'switch',x:460,y:230,tone:'amber'},
 ],
 links:[
  {id:'l-core',from:'c1',to:'c2',label:'DP ↔ RP (FWD)'},
  {id:'l-left',from:'c1',to:'a1',label:'Root Port (FWD)'},
  {id:'l-right',from:'c2',to:'a1',label:'Alternate (BLK)'},
 ],
 configs:{
  cisco:[
   'spanning-tree mode rapid-pvst',
   'spanning-tree vlan 10,20,30,99 priority 24576',
   '! On CORE-SW2: priority 28672 (backup root)',
   'interface GigabitEthernet1/0/1',
   ' spanning-tree portfast',
   ' spanning-tree bpduguard enable',
  ],
  arista:[
   'spanning-tree mode rapid-pvst',
   'spanning-tree vlan-id 10,20,30,99 priority 24576',
   '! On CORE-SW2: priority 28672 (backup root)',
   'interface Ethernet1',
   ' spanning-tree portfast',
   ' spanning-tree bpduguard enable',
  ],
  juniper:[
   'set protocols rstp bridge-priority 24k',
   'set protocols rstp interface ge-0/0/0 edge',
   'set protocols rstp bpdu-block-on-edge',
   'commit',
  ],
  aruba:[
   'spanning-tree',
   'spanning-tree priority 6',
   '! AOS-CX priority 6 = 6 * 4096 = 24576 (backup = 7)',
   'interface 1/1/1',
   ' spanning-tree port-type admin-edge',
   ' spanning-tree bpdu-guard',
  ],
 },
 modes:[
  {
   id:'election',
   label:'ROOT ELECTION',
   tone:'green',
   steps:[
    {
     id:'stp-1',
     headline:'Lowest Bridge Priority (24576) wins Root Bridge',
     headlineTone:'ok',
     caption:'All switches exchange BPDUs every 2 seconds. CORE-SW1 advertises priority 24576 (beating 28672 and default 32768), winning Root Bridge.',
     path:['c1','a1'],
     focusHop:0,
     packetLabel:'BPDU 24576',
     packetTone:'green',
     linkOverrides:{'l-core':{tone:'active'},'l-left':{tone:'active'},'l-right':{tone:'amber'}},
     frameCaption:'802.1D / 802.1W RSTP BPDU FRAME',
     frameFields:[
      {id:'dst',label:'Dst MAC',sub:'01:80:C2:00:00:00',tone:'dst'},
      {id:'root',label:'Root ID',sub:'24576 · CORE-SW1',tone:'tag',emphasis:true},
      {id:'cost',label:'Path Cost',sub:'4 (1G) / 2 (10G)',tone:'ip'},
      {id:'flags',label:'RSTP',sub:'Proposal / Agreement',tone:'data'},
     ],
     framePill:{text:'CORE-SW1 ELECTED ROOT BRIDGE ✓',tone:'green'},
     highlightLines:{cisco:[1,2],arista:[1,2],juniper:[1],aruba:[1,2]},
     highlightTone:'ok',
     statusNote:'Root=CORE-SW1 (24576) · Backup=CORE-SW2 (28672)',
    },
   ],
  },
  {
   id:'blk',
   label:'AMBER BLK PORT',
   tone:'amber',
   steps:[
    {
     id:'stp-2',
     headline:'ACC-SW1 blocks its higher-cost uplink to break the L2 loop',
     headlineTone:'warn',
     caption:'ACC-SW1 reaches Root directly in 1 hop via CORE-SW1 (Root Port = Green FWD). Its longer path via CORE-SW2 is set to Alternate Blocking (Amber BLK).',
     path:['c2','a1'],
     focusHop:0,
     packetLabel:'BLK',
     packetTone:'amber',
     stageAlert:{text:'Amber BLK breaks the broadcast storm while keeping the cable ready as backup ✓',tone:'warn'},
     linkOverrides:{'l-core':{tone:'active'},'l-left':{tone:'active'},'l-right':{label:'Alternate · AMBER BLK',tone:'amber'}},
     frameCaption:'SPANNING TREE PORT ROLES ON ACC-SW1',
     frameFields:[
      {id:'rp',label:'Uplink → CORE-SW1',sub:'Root Port · FWD',tone:'nat'},
      {id:'alt',label:'Uplink → CORE-SW2',sub:'Alternate · BLK',tone:'tag',emphasis:true},
      {id:'edge',label:'PC Ports',sub:'Edge · FWD',tone:'dst'},
     ],
     framePill:{text:'LOOP-FREE TOPOLOGY · BACKUP READY',tone:'gold'},
     highlightLines:{cisco:[2,5,6],arista:[2,5,6],juniper:[1,2,3],aruba:[2,5,6]},
     highlightTone:'warn',
     statusNote:'ACC-SW1: uplink 1 = FWD (Root Port) · uplink 2 = BLK (Alternate)',
    },
   ],
  },
  {
   id:'failover',
   label:'LINK FAILOVER',
   tone:'red',
   steps:[
    {
     id:'stp-3',
     headline:'Primary fiber cut → RSTP flips Amber BLK → Green FWD!',
     headlineTone:'ok',
     caption:'When CORE-SW1 ↔ ACC-SW1 breaks, RSTP immediately promotes ACC-SW1’s Alternate port to Root Port (Forwarding) in under a second.',
     path:['c1','c2','a1'],
     focusHop:1,
     packetLabel:'BLK → FWD!',
     packetTone:'green',
     stageAlert:{text:'RSTP failover: Alternate port promoted to Forwarding (<1s) ✓',tone:'ok'},
     linkOverrides:{'l-left':{label:'LINK CUT ✕',tone:'cut'},'l-core':{tone:'active'},'l-right':{label:'NEW Root Port (FWD)',tone:'active'}},
     frameCaption:'RSTP FAST CONVERGENCE ON LINK FAILURE',
     frameFields:[
      {id:'cut',label:'Uplink 1',sub:'DOWN (Cut ✕)',tone:'err'},
      {id:'new',label:'Uplink 2 → CORE-SW2',sub:'BLK → FWD (<1s)',tone:'nat',emphasis:true},
      {id:'tcn',label:'RSTP Sync',sub:'MAC tables flushed',tone:'ip'},
     ],
     framePill:{text:'CONVERGED VIA CORE-SW2 · ZERO LOOP',tone:'green'},
     highlightLines:{cisco:[1],arista:[1],juniper:[1],aruba:[1]},
     highlightTone:'ok',
     statusNote:'RSTP promoted Alternate port to Forwarding automatically',
    },
   ],
  },
 ],
};

/* ============================================================================
 * 5. HSRP / VRRP GATEWAY REDUNDANCY ("How .1 survives a dead switch")
 * ========================================================================== */
const FHRP_TOPIC:VisualTopic={
 id:'fhrp-failover',
 title:'HSRP / VRRP Gateway Redundancy',
 subtitle:'Watch PC-1 keep sending to virtual gateway 10.60.10.1 even when CORE-SW1 loses power.',
 category:'Security & HA',
 configHost:'CORE-SW1',
 cliModels:{cisco:'c9300-48p',arista:'arista-720xp-48zc2',juniper:'ex4400-48p',aruba:'cx-8325-jl625a'},
 practice:{kind:'bootcamp',trackId:'cisco-ccna',moduleIdx:6,label:'Practice HSRP/VRRP Failover in Live Bootcamp'},
 nodes:[
  {id:'pc1',label:'PC-1',sub:'GW: 10.60.10.1\n(VIP)',kind:'host',x:108,y:145,tone:'cyan'},
  {id:'c1',label:'CORE-SW1',sub:'Active · Prio 110\n(.2)',kind:'switch',x:460,y:66,tone:'green'},
  {id:'c2',label:'CORE-SW2',sub:'Standby · Prio 100\n(.3)',kind:'switch',x:460,y:226,tone:'slate'},
  {id:'srv1',label:'SRV-1',sub:'10.60.20.10',kind:'server',x:812,y:145,tone:'green'},
 ],
 links:[
  {id:'l-pc-c1',from:'pc1',to:'c1',label:'Primary → .1'},
  {id:'l-pc-c2',from:'pc1',to:'c2',label:'Backup → .1',style:'dashed'},
  {id:'l-c1-s',from:'c1',to:'srv1'},
  {id:'l-c2-s',from:'c2',to:'srv1',style:'dashed'},
 ],
 configs:{
  cisco:[
   'vlan 10',
   'interface Vlan10',
   ' ip address 10.60.10.2 255.255.255.0',
   ' standby version 2',
   ' standby 10 ip 10.60.10.1',
   ' standby 10 priority 110',
   ' standby 10 preempt',
  ],
  arista:[
   'vlan 10',
   'interface Vlan10',
   ' ip address 10.60.10.2/24',
   ' vrrp 10 ipv4 10.60.10.1',
   ' vrrp 10 priority-level 110',
   ' vrrp 10 preempt',
  ],
  juniper:[
   'set vlans VLAN10 vlan-id 10',
   'set vlans VLAN10 l3-interface irb.10',
   'set interfaces irb unit 10 family inet address 10.60.10.2/24 vrrp-group 10 virtual-address 10.60.10.1',
   'set interfaces irb unit 10 family inet address 10.60.10.2/24 vrrp-group 10 priority 110',
   'set interfaces irb unit 10 family inet address 10.60.10.2/24 vrrp-group 10 preempt',
   'commit',
  ],
  aruba:[
   'vlan 10',
   'router vrrp enable',
   'interface vlan 10',
   ' ip address 10.60.10.2/24',
   ' vrrp 10 address-family ipv4',
   '  address 10.60.10.1 primary',
   '  priority 110',
   '  preempt',
   '  no shutdown',
  ],
 },
 modes:[
  {
   id:'normal',
   label:'NORMAL (ACTIVE)',
   tone:'green',
   steps:[
    {
     id:'fhrp-1',
     headline:'CORE-SW1 (Priority 110) owns Virtual IP 10.60.10.1',
     headlineTone:'ok',
     caption:'Both switches share VIP 10.60.10.1 and one virtual MAC. Higher priority (110 vs 100) makes CORE-SW1 Active; CORE-SW2 listens for hellos.',
     path:['pc1','c1','srv1'],
     focusHop:0,
     packetLabel:'→ VIP .1',
     packetTone:'green',
     linkOverrides:{'l-pc-c1':{tone:'active'},'l-c1-s':{tone:'active'},'l-pc-c2':{tone:'muted'},'l-c2-s':{tone:'muted'}},
     frameCaption:'FRAME TO VIRTUAL GATEWAY 10.60.10.1 (NORMAL)',
     frameFields:[
      {id:'dst',label:'Dst MAC',sub:'0000.0c9f.f00a (HSRPv2)',tone:'tag',emphasis:true},
      {id:'gw',label:'Next Hop',sub:'10.60.10.1 (VIP)',tone:'nat'},
      {id:'owner',label:'Active Owner',sub:'CORE-SW1 (Prio 110)',tone:'dst'},
      {id:'data',label:'Data',sub:'PC-1 → SRV-1',tone:'data'},
     ],
     vendorOverrides:{
      arista:{frameFields:[{id:'dst',label:'Dst MAC',sub:'0000.5e00.010a (VRRP)',tone:'tag',emphasis:true},{id:'gw',label:'Next Hop',sub:'10.60.10.1 (VIP)',tone:'nat'},{id:'owner',label:'Master',sub:'CORE-SW1 (Prio 110)',tone:'dst'},{id:'data',label:'Data',sub:'PC-1 → SRV-1',tone:'data'}],framePill:{text:'CORE-SW1 MASTER · CORE-SW2 BACKUP',tone:'green'},statusNote:'VRRP VIP=10.60.10.1 · Master=CORE-SW1 (110) · Backup=CORE-SW2 (100)'},
      juniper:{frameFields:[{id:'dst',label:'Dst MAC',sub:'0000.5e00.010a (VRRP)',tone:'tag',emphasis:true},{id:'gw',label:'Next Hop',sub:'10.60.10.1 (VIP)',tone:'nat'},{id:'owner',label:'Master',sub:'CORE-SW1 (Prio 110)',tone:'dst'},{id:'data',label:'Data',sub:'PC-1 → SRV-1',tone:'data'}],framePill:{text:'CORE-SW1 MASTER · CORE-SW2 BACKUP',tone:'green'},statusNote:'VRRP VIP=10.60.10.1 · Master=CORE-SW1 (110) · Backup=CORE-SW2 (100)'},
      aruba:{frameFields:[{id:'dst',label:'Dst MAC',sub:'0000.5e00.010a (VRRP)',tone:'tag',emphasis:true},{id:'gw',label:'Next Hop',sub:'10.60.10.1 (VIP)',tone:'nat'},{id:'owner',label:'Master',sub:'CORE-SW1 (Prio 110)',tone:'dst'},{id:'data',label:'Data',sub:'PC-1 → SRV-1',tone:'data'}],framePill:{text:'CORE-SW1 MASTER · CORE-SW2 BACKUP',tone:'green'},statusNote:'VRRP VIP=10.60.10.1 · Master=CORE-SW1 (110) · Backup=CORE-SW2 (100)'},
     },
     framePill:{text:'CORE-SW1 ACTIVE · CORE-SW2 STANDBY',tone:'green'},
     highlightLines:{cisco:[4,5,6],arista:[4,5],juniper:[3,4],aruba:[2,6,7,9]},
     highlightTone:'ok',
     statusNote:'VIP=10.60.10.1 · Active=CORE-SW1 (110) · Standby=CORE-SW2 (100)',
    },
   ],
  },
  {
   id:'fail',
   label:'SW1 FAILS!',
   tone:'red',
   steps:[
    {
     id:'fhrp-2',
     headline:'CORE-SW1 dies → CORE-SW2 takes over .1 automatically!',
     headlineTone:'ok',
     caption:'Hold timer expires when CORE-SW1 stops sending hellos. CORE-SW2 claims VIP 10.60.10.1 & the SAME virtual MAC—PC-1 never changes its gateway!',
     path:['pc1','c2','srv1'],
     focusHop:0,
     packetLabel:'→ VIP .1 (SW2)',
     packetTone:'amber',
     stageAlert:{text:'CORE-SW2 is now ACTIVE for 10.60.10.1 — zero PC changes needed ✓',tone:'ok'},
     nodeOverrides:{c1:{sub:'POWER OFF ✕',tone:'red',down:true},c2:{sub:'ACTIVE · Took over .1 ✓',tone:'green'}},
     linkOverrides:{'l-pc-c1':{tone:'cut'},'l-c1-s':{tone:'cut'},'l-pc-c2':{label:'ACTIVE → .1',tone:'active'},'l-c2-s':{tone:'active'}},
     frameCaption:'FRAME TO SAME VIRTUAL GATEWAY 10.60.10.1 (FAILOVER)',
     frameFields:[
      {id:'dst',label:'Dst MAC',sub:'0000.0c9f.f00a (SAME!)',tone:'tag',emphasis:true},
      {id:'gw',label:'Next Hop',sub:'10.60.10.1 (VIP)',tone:'nat'},
      {id:'owner',label:'New Active',sub:'CORE-SW2 (GARP sent)',tone:'nat',emphasis:true},
      {id:'data',label:'Data',sub:'Zero PC changes ✓',tone:'data'},
     ],
     vendorOverrides:{
      arista:{frameFields:[{id:'dst',label:'Dst MAC',sub:'0000.5e00.010a (SAME!)',tone:'tag',emphasis:true},{id:'gw',label:'Next Hop',sub:'10.60.10.1 (VIP)',tone:'nat'},{id:'owner',label:'New Master',sub:'CORE-SW2 (GARP sent)',tone:'nat',emphasis:true},{id:'data',label:'Data',sub:'Zero PC changes ✓',tone:'data'}]},
      juniper:{frameFields:[{id:'dst',label:'Dst MAC',sub:'0000.5e00.010a (SAME!)',tone:'tag',emphasis:true},{id:'gw',label:'Next Hop',sub:'10.60.10.1 (VIP)',tone:'nat'},{id:'owner',label:'New Master',sub:'CORE-SW2 (GARP sent)',tone:'nat',emphasis:true},{id:'data',label:'Data',sub:'Zero PC changes ✓',tone:'data'}]},
      aruba:{frameFields:[{id:'dst',label:'Dst MAC',sub:'0000.5e00.010a (SAME!)',tone:'tag',emphasis:true},{id:'gw',label:'Next Hop',sub:'10.60.10.1 (VIP)',tone:'nat'},{id:'owner',label:'New Master',sub:'CORE-SW2 (GARP sent)',tone:'nat',emphasis:true},{id:'data',label:'Data',sub:'Zero PC changes ✓',tone:'data'}]},
     },
     framePill:{text:'FAILOVER COMPLETE · PC-1 STILL ONLINE',tone:'gold'},
     highlightLines:{cisco:[4,5],arista:[4],juniper:[3],aruba:[5,6,9]},
     highlightTone:'warn',
     statusNote:'CORE-SW1 offline · CORE-SW2 promoted to Active (VIP 10.60.10.1)',
    },
   ],
  },
  {
   id:'preempt',
   label:'PREEMPT RECOVERY',
   tone:'cyan',
   steps:[
    {
     id:'fhrp-3',
     headline:'Preempt lets CORE-SW1 reclaim Active when power returns',
     headlineTone:'info',
     caption:'Without preempt, CORE-SW2 would stay Active forever. With preempt enabled, higher-priority CORE-SW1 (110) smoothly reclaims .1 on boot.',
     path:['pc1','c1','srv1'],
     focusHop:0,
     packetLabel:'Preempt → SW1',
     packetTone:'cyan',
     linkOverrides:{'l-pc-c1':{tone:'active'},'l-c1-s':{tone:'active'},'l-pc-c2':{tone:'muted'},'l-c2-s':{tone:'muted'}},
     frameCaption:'PREEMPT HANDOFF BACK TO PRIMARY CORE-SW1',
     frameFields:[
      {id:'prio',label:'Priority',sub:'110 > 100',tone:'tag',emphasis:true},
      {id:'pre',label:'Preempt',sub:'Enabled ✓',tone:'nat'},
      {id:'owner',label:'Active Owner',sub:'CORE-SW1 Restored',tone:'dst'},
     ],
     framePill:{text:'PRIMARY CORE RESTORED VIA PREEMPT',tone:'cyan'},
     highlightLines:{cisco:[6,7],arista:[5,6],juniper:[4,5],aruba:[7,8]},
     highlightTone:'info',
     statusNote:'CORE-SW1 (110) preempted CORE-SW2 (100) · normal traffic path',
    },
   ],
  },
 ],
};

/* ============================================================================
 * 6. TCP 3-WAY HANDSHAKE & FIREWALL ACL ("Why did Guest get blocked?")
 * ========================================================================== */
const TCP_ACL_TOPIC:VisualTopic={
 id:'tcp-acl',
 title:'TCP 3-Way Handshake & Extended ACL',
 subtitle:'Step through SYN / SYN-ACK / ACK on Staff VLAN 10—then see top-down ACL evaluation block Guest VLAN 30 from Servers.',
 category:'Security & HA',
 configHost:'CORE-SW1',
 cliModels:{cisco:'c9300-48p',arista:'arista-720xp-48zc2',juniper:'ex4400-48p',aruba:'cx-8325-jl625a'},
 practice:{kind:'bootcamp',trackId:'cisco-ccna',moduleIdx:9,label:'Practice Guest ACL Isolation in Live Bootcamp'},
 nodes:[
  {id:'staff',label:'PC-1 (Staff)',sub:'10.60.10.10',kind:'host',x:108,y:58,tone:'cyan'},
  {id:'guest',label:'PC-3 (Guest)',sub:'10.60.30.10',kind:'host',x:108,y:236,tone:'coral'},
  {id:'core',label:'CORE-SW1',sub:'Vlan30:\nGUEST-ONLY',kind:'switch',x:460,y:147,tone:'amber'},
  {id:'srv',label:'SRV-1',sub:'10.60.20.10:443',kind:'server',x:812,y:147,tone:'green'},
 ],
 links:[
  {id:'l-stf',from:'staff',to:'core',label:'VLAN 10 (no ACL)'},
  {id:'l-gst',from:'guest',to:'core',label:'VLAN 30 (acl in)'},
  {id:'l-srv',from:'core',to:'srv',label:'VLAN 20'},
 ],
 configs:{
  cisco:[
   'vlan 10,20,30',
   'interface Vlan10',
   ' ip address 10.60.10.1 255.255.255.0',
   'interface Vlan20',
   ' ip address 10.60.20.1 255.255.255.0',
   'ip access-list extended GUEST-ONLY',
   ' 10 deny ip 10.60.30.0 0.0.0.255 10.60.20.0 0.0.0.255',
   ' 20 deny ip 10.60.30.0 0.0.0.255 10.60.10.0 0.0.0.255',
   ' 30 permit ip any any',
   'interface Vlan30',
   ' ip address 10.60.30.1 255.255.255.0',
   ' ip access-group GUEST-ONLY in',
  ],
  arista:[
   'vlan 10,20,30',
   'interface Vlan10',
   ' ip address 10.60.10.1/24',
   'interface Vlan20',
   ' ip address 10.60.20.1/24',
   'ip access-list GUEST-ONLY',
   ' 10 deny ip 10.60.30.0/24 10.60.20.0/24',
   ' 20 deny ip 10.60.30.0/24 10.60.10.0/24',
   ' 30 permit ip any any',
   'interface Vlan30',
   ' ip address 10.60.30.1/24',
   ' ip access-group GUEST-ONLY in',
  ],
  juniper:[
   'set vlans VLAN10 vlan-id 10 l3-interface irb.10',
   'set interfaces irb unit 10 family inet address 10.60.10.1/24',
   'set vlans VLAN20 vlan-id 20 l3-interface irb.20',
   'set interfaces irb unit 20 family inet address 10.60.20.1/24',
   'set firewall family inet filter GUEST-ONLY term NO-SRV from source-address 10.60.30.0/24',
   'set firewall family inet filter GUEST-ONLY term NO-SRV from destination-address 10.60.20.0/24',
   'set firewall family inet filter GUEST-ONLY term NO-SRV then discard',
   'set firewall family inet filter GUEST-ONLY term NO-STAFF from source-address 10.60.30.0/24',
   'set firewall family inet filter GUEST-ONLY term NO-STAFF from destination-address 10.60.10.0/24',
   'set firewall family inet filter GUEST-ONLY term NO-STAFF then discard',
   'set firewall family inet filter GUEST-ONLY term ALLOW-NET then accept',
   'set vlans VLAN30 vlan-id 30 l3-interface irb.30',
   'set interfaces irb unit 30 family inet address 10.60.30.1/24',
   'set interfaces irb unit 30 family inet filter input GUEST-ONLY',
   'commit',
  ],
  aruba:[
   'vlan 10,20,30',
   'interface vlan 10',
   ' ip address 10.60.10.1/24',
   'interface vlan 20',
   ' ip address 10.60.20.1/24',
   'access-list ip GUEST-ONLY',
   ' 10 deny any 10.60.30.0/24 10.60.20.0/24',
   ' 20 deny any 10.60.30.0/24 10.60.10.0/24',
   ' 30 permit any any any',
   'interface vlan 30',
   ' ip address 10.60.30.1/24',
   ' apply access-list ip GUEST-ONLY in',
  ],
 },
 modes:[
  {
   id:'handshake',
   label:'3-WAY HANDSHAKE',
   tone:'cyan',
   steps:[
    {
     id:'tcp-1',
     headline:'Step 1: SYN — PC-1 proposes starting sequence number 100',
     headlineTone:'info',
     caption:'PC-1 (VLAN 10) routes straight through Vlan10 → Vlan20 (no ACL on Vlan10) with the TCP SYN flag set to synchronize sequence numbers.',
     path:['staff','core','srv'],
     focusHop:1,
     packetLabel:'SYN seq=100',
     packetTone:'cyan',
     linkOverrides:{'l-stf':{tone:'active'},'l-srv':{tone:'active'}},
     frameCaption:'TCP HEADER — STEP 1 (SYN)',
     frameFields:[
      {id:'ip',label:'IP',sub:'10.60.10.10 → .20.10',tone:'ip'},
      {id:'ports',label:'Ports',sub:'51422 → 443',tone:'dst'},
      {id:'flags',label:'Flags',sub:'[SYN]',tone:'tcp',emphasis:true},
      {id:'seq',label:'Seq / Ack',sub:'seq=100 · ack=0',tone:'tag'},
     ],
     framePill:{text:'1/3 · CLIENT SYN SENT (VLAN 10 → 20)',tone:'cyan'},
     highlightLines:{cisco:[2,3,4,5],arista:[2,3,4,5],juniper:[2,4],aruba:[2,3,4,5]},
     highlightTone:'info',
     statusNote:'Vlan10 → Vlan20 routed without Guest ACL · TCP state: SYN-SENT',
    },
    {
     id:'tcp-2',
     headline:'Step 2: SYN-ACK — SRV-1 acknowledges 101 and sends seq=500',
     headlineTone:'info',
     caption:'SRV-1 confirms it received seq 100 (ack=101) and advertises its own initial sequence number (seq=500).',
     path:['srv','core','staff'],
     focusHop:0,
     packetLabel:'SYN,ACK 101',
     packetTone:'amber',
     linkOverrides:{'l-srv':{tone:'active'},'l-stf':{tone:'active'}},
     frameCaption:'TCP HEADER — STEP 2 (SYN, ACK)',
     frameFields:[
      {id:'ip',label:'IP',sub:'10.60.20.10 → .10.10',tone:'ip'},
      {id:'ports',label:'Ports',sub:'443 → 51422',tone:'dst'},
      {id:'flags',label:'Flags',sub:'[SYN, ACK]',tone:'tcp',emphasis:true},
      {id:'seq',label:'Seq / Ack',sub:'seq=500 · ack=101',tone:'tag'},
     ],
     framePill:{text:'2/3 · SERVER SYN-ACK SENT',tone:'gold'},
     highlightLines:{cisco:[4,5,2,3],arista:[4,5,2,3],juniper:[4,2],aruba:[4,5,2,3]},
     highlightTone:'info',
     statusNote:'TCP state: SYN-RECEIVED · waiting for client ACK',
    },
    {
     id:'tcp-3',
     headline:'Step 3: ACK — Session ESTABLISHED (data flows!)',
     headlineTone:'ok',
     caption:'PC-1 confirms SRV-1’s sequence (ack=501). Both endpoints enter ESTABLISHED and begin TLS/HTTPS transfer.',
     path:['staff','core','srv'],
     focusHop:1,
     packetLabel:'ACK · ESTAB',
     packetTone:'green',
     stageAlert:{text:'TCP 3-Way Handshake ESTABLISHED — encrypted HTTPS data now flows ✓',tone:'ok'},
     linkOverrides:{'l-stf':{tone:'active'},'l-srv':{tone:'active'}},
     frameCaption:'TCP HEADER — STEP 3 (ACK → ESTABLISHED)',
     frameFields:[
      {id:'ip',label:'IP',sub:'10.60.10.10 → .20.10',tone:'ip'},
      {id:'ports',label:'Ports',sub:'51422 → 443',tone:'dst'},
      {id:'flags',label:'Flags',sub:'[ACK]',tone:'nat',emphasis:true},
      {id:'seq',label:'Seq / Ack',sub:'seq=101 · ack=501',tone:'tag'},
     ],
     framePill:{text:'3/3 · ESTABLISHED ✓',tone:'green'},
     highlightLines:{cisco:[2,3,4,5],arista:[2,3,4,5],juniper:[2,4],aruba:[2,3,4,5]},
     highlightTone:'ok',
     statusNote:'TCP ESTABLISHED · reliable ordered stream active',
    },
   ],
  },
  {
   id:'guest-deny',
   label:'GUEST ACL DENY ✕',
   tone:'red',
   steps:[
    {
     id:'acl-deny-1',
     headline:'Rule 10 matches top-down: Guest → Servers DENIED!',
     headlineTone:'danger',
     caption:'ACLs evaluate top-to-bottom and stop at the FIRST match. On Vlan30 inbound, Rule 10 blocks 10.60.30.0/24 → 10.60.20.0/24 before Rule 30 (permit any) is ever reached!',
     path:['guest','core'],
     focusHop:0,
     packetLabel:'DENIED ✕',
     packetTone:'red',
     stageAlert:{text:'Dropped at Vlan30 inbound ACL (Rule 10) — Guest cannot reach Servers ✕',tone:'danger'},
     nodeOverrides:{core:{sub:'Rule 10 HIT: DENY ✕',tone:'red'}},
     linkOverrides:{'l-gst':{tone:'danger'},'l-srv':{tone:'muted'}},
     frameCaption:'PACKET BLOCKED AT CORE-SW1 VLAN 30 INBOUND ACL',
     frameFields:[
      {id:'sip',label:'Src IP',sub:'10.60.30.10 (Guest)',tone:'err',emphasis:true},
      {id:'dip',label:'Dst IP',sub:'10.60.20.10 (SRV-1)',tone:'err',emphasis:true},
      {id:'rule',label:'ACL Match',sub:'Rule 10: DENY ✕',tone:'err'},
     ],
     framePill:{text:'DROPPED BY RULE 10 · FIRST-MATCH WINS',tone:'red'},
     highlightLines:{cisco:[7,12],arista:[7,12],juniper:[5,6,7,14],aruba:[7,12]},
     highlightTone:'danger',
     statusNote:'Rule 10 matched · packet discarded · internet (Rule 30) still allowed',
    },
   ],
  },
 ],
};

export const VISUAL_TOPICS:readonly VisualTopic[]=[
 VLAN_TOPIC,
 L2L3_TOPIC,
 NAT_TOPIC,
 STP_TOPIC,
 FHRP_TOPIC,
 TCP_ACL_TOPIC,
];

export function visualTopicById(id:string|undefined):VisualTopic{
 return VISUAL_TOPICS.find(t=>t.id===id)??VISUAL_TOPICS[0];
}

let pendingTopic:VisualTopicId|undefined;
let lastTopic:VisualTopicId='vlan-tags';
export function requestVisualTopic(id?:VisualTopicId){
 pendingTopic=id;
 if(id){
  lastTopic=id;
  try{if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('atlas:visual-topic',{detail:id}));}catch{/* non-DOM */}
 }
}
export function consumeVisualTopic():VisualTopicId{const t=pendingTopic??lastTopic;pendingTopic=undefined;return t;}
export function setLastVisualTopic(id:VisualTopicId){lastTopic=id;}
