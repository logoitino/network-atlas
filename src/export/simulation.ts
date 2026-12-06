/* Single source of truth: what the Network Atlas simulator models, partly models, or does not model.
   Report / design pack / advisor text read their limitation lists from here so they never contradict the engine.
   Keep in step with src/net (topology.ts, engine.ts, traffic.ts, limits.ts, phys.ts). */
export type SimStatus='simulated'|'partial'|'not-simulated';
export type SimFeature={id:string;area:string;feature:string;status:SimStatus;detail:string};
export const SIMULATION:SimFeature[]=[
 {id:'phys',area:'Physical',feature:'Link state, cable/optic compatibility, reach and loss budgets, speed negotiation per optic',status:'simulated',detail:'A link comes up only with a compatible cable and matching optics within reach; the port runs at the optic/cable speed.'},
 {id:'poe',area:'Physical',feature:'PoE budgets and powered-device classes',status:'simulated',detail:'Per-port class/watts from model data; switch budget, cable voltage drop and power-cycling.'},
 {id:'power',area:'Facilities',feature:'Rack power (A/B feeds, PSUs) and thermal headroom',status:'simulated',detail:'Typical/maximum draw from datasheets or illustrative estimates.'},
 {id:'l2',area:'Switching',feature:'VLANs, 802.1Q trunks, STP/RSTP (root, blocking), LACP EtherChannel',status:'simulated',detail:'Frames follow trunks/access ports; loops are blocked by STP; bundles need matching LACP.'},
 {id:'l3',area:'Routing',feature:'Static routes, OSPF, eBGP, ECMP, inter-VLAN routing (SVIs, router-on-a-stick)',status:'simulated',detail:'Routing tables are computed from the configuration; equal-cost paths are load-shared.'},
 {id:'fhrp',area:'Routing',feature:'First-hop redundancy (HSRP / VRRP standby groups)',status:'simulated',detail:'The highest-priority live router owns the virtual gateway address; it moves when that router or its interface fails.'},
 {id:'nat',area:'Security',feature:'NAT/PAT and static NAT',status:'simulated',detail:''},
 {id:'acl',area:'Security',feature:'ACLs and zone firewall policy (stateful)',status:'simulated',detail:'Interface ACLs and compiled zone policies decide every packet.'},
 {id:'svc',area:'Services',feature:'DHCP (pools, relay), DNS, NTP/syslog/SNMP/SSH configuration',status:'simulated',detail:'DHCP leases and DNS answers are simulated; NTP/syslog/SNMP are configuration and reachability, not protocol traffic.'},
 {id:'wifi',area:'Wireless',feature:'Wi-Fi association (SSID → VLAN, WPA2/WPA3 passphrase)',status:'simulated',detail:'Clients join an AP broadcasting the SSID and land in its VLAN.'},
 {id:'rf',area:'Wireless',feature:'Wi-Fi RF: coverage, signal (RSSI), interference, roaming (802.11r/k/v)',status:'not-simulated',detail:'Signal is a fixed nominal value; plan coverage with a predictive or on-site survey.'},
 {id:'traffic',area:'Performance',feature:'Throughput and link utilisation',status:'partial',detail:'Flow-level estimates over the computed paths; no packet-level queueing or TCP dynamics.'},
 {id:'qos',area:'Performance',feature:'QoS marking, queueing and policing',status:'not-simulated',detail:'DSCP values are labels on test flows only; priority queues and shaping have no effect.'},
 {id:'fwha',area:'Security',feature:'Firewall high availability (active/passive clusters, session sync)',status:'not-simulated',detail:'HA settings can be stored, but failover between firewall members is not simulated; redundancy here comes from two independent firewalls with ECMP.'},
 {id:'ipv6',area:'Routing',feature:'IPv6',status:'not-simulated',detail:'The lab is IPv4-only.'},
 {id:'mcast',area:'Routing',feature:'Multicast routing (PIM, IGMP snooping effects)',status:'not-simulated',detail:''},
];
/** Plain-English limitation lines (partial + not simulated). */
export function limitationLines():string[]{return SIMULATION.filter(f=>f.status!=='simulated').map(f=>`${f.feature}: ${f.status==='partial'?'partly simulated':'not simulated'}${f.detail?` — ${f.detail}`:''}`);}
/** Plain-English list of what the simulator does model. */
export function simulatedLines():string[]{return SIMULATION.filter(f=>f.status==='simulated').map(f=>f.feature);}
