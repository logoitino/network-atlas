/* Shared contract for the Layer 2/3 simulation engine, the IOS-style CLI, host command prompts
   and the UI. Configuration lives on Device.net (persisted with the board); runtime state (ARP,
   MAC tables, STP roles, OSPF adjacencies) lives in a NetRuntime the engine owns. */
import type {Board,Endpoint} from '../board.ts';

/** SD-WAN (FortiOS `config system sdwan`; Meraki uplink selection writes the same block): members, performance SLAs and steering rules. */
export type SdwanMember={id:number;/** interface: port key, CLI name or tunnel (phase1 / Tunnel) name */iface:string;gateway?:string;/** lower = preferred (FortiOS priority/cost) */cost?:number;status?:'enable'|'disable'};
export type SdwanSla={id:number;latencyMs?:number;jitterMs?:number;lossPct?:number};
export type SdwanHealthCheck={name:string;/** probe target(s); the first that answers counts */server:string[];protocol?:'ping'|'http'|'dns';members:number[];sla:SdwanSla[];intervalMs?:number;failtime?:number;recoverytime?:number};
export type SdwanRule={id:number;name?:string;/** destination / source prefixes ("10.0.0.0/16", "all") */dst?:string[];src?:string[];proto?:'tcp'|'udp'|'icmp';dport?:[number,number][];dscp?:number[];/** application / internet-service class: voice, video, web, saas, dns, backup */app?:string[];
 /** manual = first live member listed; priority = best quality (metric) among live members; sla = first member (by cost) meeting the SLA; load-balance = hash over members meeting the SLA */
 mode:'manual'|'priority'|'sla'|'load-balance';members:number[];healthCheck?:string;slaIds?:number[];metric?:'latency'|'jitter'|'loss';status?:'enable'|'disable'};
export type Sdwan={enabled:boolean;vendor?:'fortios'|'meraki'|'ios';members:SdwanMember[];healthChecks:SdwanHealthCheck[];rules:SdwanRule[];/** what traffic matching no rule does: routing table (FortiOS implicit rule = source-ip load-balance over members in the default route) */implicit?:'route'|'load-balance'};
/** Policy-based routing (IOS `route-map` + `ip policy route-map`): `set ip next-hop verify-availability A seq track N` picks the first next hop whose track is up. */
export type BgpTableRow={prefix:string;len:number;paths:{nextHop:string;metric:number;localPref:number;weight:number;asPath:number[];origin:'i'|'e'|'?';communities:string[];ibgp:boolean;fromRrClient?:boolean;originator?:string;clusterList?:string[];valid:boolean;best:boolean;multipath?:boolean;reason:string;from?:string;routerId:string;igpMetric:number;local:boolean}[]};
export type RouteMapEntry={seq:number;action:'permit'|'deny';matchAcl?:string[];/** `match interface X` (NAT route-maps: the exit interface) */matchInterface?:string[];setNextHop?:{ip:string;track?:number}[];setIface?:string[];setDefaultNextHop?:string[]};
/** WAN emulation on an interface (netem-style): impairment every packet crossing it sees — for SLA labs */
export type LinkImpair={latencyMs?:number;jitterMs?:number;lossPct?:number};
export type IfaceCfg={
 ip?:string;mask?:string;                 // routed port / router interface / host NIC (dotted quad)
 /** `ip policy route-map NAME` on the ingress interface */policyRouteMap?:string;
 /** WAN emulation (latency / jitter / loss) on this interface */impair?:LinkImpair;
 description?:string;
 speed?:'auto'|'10'|'100'|'1000'|'10000'|'25000'|'40000'|'100000'|'200000'|'400000';
 duplex?:'auto'|'full'|'half';
 routed?:boolean;                         // `no switchport` on an L3 switch
 sub?:Record<string,{vlan:number;ip:string;mask:string;helper?:string[];ipv6?:Ip6If}>; // router-on-a-stick: Gi0/0/0.10 → key '10'
 ospfCost?:number;
 nativeVlan?:number;                      // 802.1Q native VLAN on trunks (default 1)
 portfast?:boolean;bpduguard?:boolean;
 poePriority?:'low'|'high'|'critical';     // power inline priority (budget shortfall sheds low first)
 mtu?:number;                             // interface MTU (bytes)
 helper?:string[];                        // ip helper-address (DHCP relay targets)
 voiceVlan?:number;
 lldp?:boolean;                           // false: `no lldp transmit/receive` on the port (no LLDP-MED policy or power negotiation)
 fec?:'auto'|'rs'|'fc'|'none';            // forward error correction (25G+): RS-FEC CL91/CL108, FC-FEC CL74, off
 poeMaxW?:number;                         // power inline static max / police limit (W)                       // switchport voice vlan N (IP phone tags voice; the PC behind it stays in the access VLAN)
 ospfPriority?:number;
 standby?:Record<string,StandbyGroup>;      // standby N ip/priority/preempt (HSRP)                    // ip ospf priority (default 1, 0 = never DR/BDR)
 channelGroup?:{id:number;mode:'active'|'passive'|'on'|'desirable'|'auto'}; // channel-group N mode M
 lacpRate?:'fast'|'slow';                 // lacp rate fast (1 s PDUs, 3 s timeout) | normal/slow (30 s, 90 s)
 aclIn?:string;aclOut?:string;            // ip access-group NAME in|out
 nat?:'inside'|'outside';                 // ip nat inside|outside
 portSecurity?:{max:number;violation:'shutdown'|'restrict'|'protect';sticky?:boolean;macs?:string[]};
 // ---- v34 contract (CLI stores, engine acts) ----
 /** IPv6 on this interface */ipv6?:Ip6If;
 /** `bandwidth` (kb/s) and `delay` (tens of µs): EIGRP metric inputs; defaults from the port speed */bandwidth?:number;delay?:number;
 /** `ip summary-address eigrp ASN P M` */eigrpSummary?:{asn:number;prefix:string;mask:string}[];
 /** `ip summary-address rip P M` */ripSummary?:{prefix:string;mask:string}[];
 /** `ip hello-interval|hold-time eigrp ASN S` */eigrpTimers?:Record<string,{hello?:number;hold?:number}>;
 /** `no ip split-horizon` (RIP) / `no ip split-horizon eigrp ASN` → false */splitHorizon?:boolean;eigrpSplitHorizon?:Record<string,boolean>;
 /** `ip rip send|receive version 1|2|1 2` */ripVersion?:{send?:(1|2)[];receive?:(1|2)[]};
 /** `ip ospf N area A` (interface-mode OSPF), `ip ospf authentication [message-digest]`, key */ospfArea?:{pid:number;area:number};ospfAuth?:{type:'plain'|'md5';key?:string};
 /** DHCP snooping trust, rate limit (pps), DAI trust, IP Source Guard */dhcpTrust?:boolean;dhcpRateLimit?:number;arpTrust?:boolean;ipVerifySource?:boolean|'port-security';
 /** STP guards per port */guard?:'root'|'loop'|'none';
 /** `lacp port-priority N` */lacpPortPriority?:number;
 /** serial / WAN */encapsulation?:'hdlc'|'ppp'|'frame-relay';clockRate?:number;ppp?:PppCfg;
 /** PPPoE client on an Ethernet port (`pppoe enable group global` + `pppoe-client dial-pool-number N`) */pppoe?:{client?:{dialPool:number}};
 /** QoS: `service-policy input|output NAME`, `mls qos trust dscp|cos` */servicePolicy?:{in?:string;out?:string};trust?:'dscp'|'cos'|'none';
 /** Integrated IS-IS per-interface settings */isis?:{tag?:string;ipv6?:boolean;metric?:number;circuitType?:'level-1'|'level-2-only'|'level-1-2';network?:'point-to-point'|'broadcast';passive?:boolean};
 /** BFD per-interface timers (`bfd interval <tx> min_rx <rx> multiplier <mult>`) */bfd?:boolean;bfdTimers?:{tx?:number;rx?:number;mult?:number};
 /** GLBP groups (`glbp <grp> ip <vip>`) */glbp?:Record<string,StandbyGroup&{loadBalancing?:'round-robin'|'weighted'|'host-dependent';weight?:number}>;
 /** UDLD per-port (`udld port [aggressive]`) */udld?:'normal'|'aggressive'|'disable';
 /** Flexible NetFlow monitor bindings (`ip flow monitor <name> input|output`) */flowMonitors?:{in?:string;out?:string};
 /** VRF membership (`vrf forwarding <name>` / `vrf member <name>`) */vrf?:string;
};
/** IPv6 interface settings (IOS names in comments). Addresses are written as typed (compressed ok). */
export type Ip6Addr={addr:string;len:number;/** `… eui-64` (addr is the /64 prefix) */eui64?:boolean;/** `… link-local` */linkLocal?:boolean;anycast?:boolean};
export type Ip6If={/** `ipv6 enable` (link-local only) */enable?:boolean;addresses?:Ip6Addr[];/** `ipv6 address autoconfig [default]` */autoconfig?:boolean|'default';/** `ipv6 address dhcp` */dhcp?:boolean;
 /** `ipv6 nd …` */nd?:{suppressRa?:boolean;managed?:boolean;other?:boolean;raIntervalS?:number;prefixes?:{prefix:string;len:number;noAutoconfig?:boolean}[]};
 /** `ipv6 dhcp server POOL` / `ipv6 dhcp relay destination X` */dhcpServer?:string;dhcpRelay?:string[];
 /** `ipv6 ospf PID area A [cost N] [priority N]` */ospf?:{pid:number;area:number;cost?:number;priority?:number};
 /** `ipv6 rip NAME enable` */rip?:string;/** `ipv6 eigrp ASN` (classic) — named mode enables every interface */eigrp?:number;
 /** `ipv6 traffic-filter NAME in|out` */aclIn?:string;aclOut?:string;mtu?:number;shutdown?:boolean};
export type Ip6AclRule={seq:number;action:'permit'|'deny';proto:'ipv6'|'icmp'|'tcp'|'udp';/** 'any' | 'host X' | 'P/len' */src:string;dst:string;dport?:number;sport?:number;/** icmp message name or number (echo-request, nd-na …) */icmpType?:string;log?:boolean};
export type Redist={from:'connected'|'static'|'ospf'|'rip'|'eigrp'|'bgp';/** ospf pid / eigrp asn / bgp asn */id?:number;/** RIP hops / OSPF cost / EIGRP bw,delay,rel,load,mtu */metric?:number|[number,number,number,number,number];metricType?:1|2;subnets?:boolean};
export type RipCfg={version?:1|2;/** classful network statements as typed */networks:string[];passive?:string[];/** IOS default true; `no auto-summary` → false */autoSummary?:boolean;defaultOriginate?:boolean;redistribute?:Redist[];
 timers?:{update:number;invalid:number;holddown:number;flush:number};distance?:number};
/** EIGRP instance — classic `router eigrp 10` and named `router eigrp NAME` / `address-family ipv4|ipv6 autonomous-system N` both normalise to this. */
export type EigrpCfg={asn:number;name?:string;family:'ipv4'|'ipv6';routerId?:string;networks?:{net:string;wildcard?:string}[];passive?:string[];/** default false (IOS 15+) */autoSummary?:boolean;variance?:number;maxPaths?:number;
 k?:[number,number,number,number,number];redistribute?:Redist[];stub?:('connected'|'summary'|'static'|'receive-only')[];/** classic `ipv6 router eigrp N` before `no shutdown` */shutdown?:boolean};
export type PppCfg={/** `ppp authentication chap|pap [chap]` (order = preference) */auth?:('pap'|'chap')[];/** `ppp chap hostname/password` */chapHostname?:string;chapPassword?:string;/** `ppp pap sent-username U password P` */papSent?:{user:string;password:string}};
export type QosClassMap={matchAll?:boolean;match:({dscp:(string|number)[]}|{precedence:number[]}|{cos:number[]}|{acl:string}|{protocol:string}|{any:true})[]};
export type QosAction={priorityKbps?:number;priorityPct?:number;bandwidthKbps?:number;bandwidthPct?:number;bandwidthRemainingPct?:number;
 police?:{cirBps:number;bcBytes?:number;exceed:'drop'|'transmit'|'set-dscp-transmit';exceedDscp?:string|number};set?:{dscp?:string|number;cos?:number;precedence?:number};shape?:{averageBps:number};queueLimit?:number;fairQueue?:boolean;randomDetect?:boolean};
export type TrackObj={type:'interface';iface:string;what:'line-protocol'|'ip-routing'}|{type:'ip-sla';sla:number;what:'reachability'|'state'}|{type:'route';prefix:string;mask:string};
export type AclRule={seq:number;action:'permit'|'deny';proto?:'ip'|'icmp'|'tcp'|'udp'|'ospf';src:string;srcWild?:string;dst?:string;dstWild?:string;dport?:number;log?:boolean};
export type Acl={type:'standard'|'extended';rules:AclRule[];stateful?:boolean /*zone-firewall policy: return traffic of permitted sessions passes*/};
export type StaticRoute={prefix:string;mask:string;nextHop:string;ad?:number;/** `ip route … track N`: installed only while the object is up */track?:number;/** route via a tunnel interface (Tunnel0, FortiOS phase1 name, st0.0, wg0) */iface?:string};
export type NetPrefix={prefix:string;mask:string};
export type IpsecTunnel={name:string;kind:'vti'|'policy';/** encapsulation mode on VTI/Tunnel interfaces ('ipsec' default, 'gre' plain GRE, 'gre-ipsec' GRE over IPsec) */encap?:'ipsec'|'gre'|'gre-ipsec';/** interface-mode OSPF area on TunnelN */ospfArea?:number;/** port slot or 'ip:<addr>' */local:string;peer:string;psk:string;ike:{version:1|2;enc:string;hash:string;dh:number|string;lifetime?:number};
 esp:{enc:string;hash:string;pfs?:number|string;lifetime?:number;mode?:'tunnel'|'transport'};localNets:NetPrefix[];remoteNets:NetPrefix[];tunnelIp?:{ip:string;mask:string};vendor?:string;shutdown?:boolean;/** tunnel MTU (default 1438) */mtu?:number;/** ip tcp adjust-mss */mss?:number};
export type WgIface={iface:string;listenPort:number;privateKey:string;publicKey:string;address:{ip:string;mask:string};peers:{name?:string;publicKey:string;endpoint?:string;allowedIps:string[];keepalive?:number}[];/** default 1420 */mtu?:number};
export type HaCfg={mode:'active-passive'|'active-active';group:string;priority:number;preempt?:boolean;hbPorts:string[];monitorPorts?:string[];peerDevice?:string;password?:string;vendor?:string;/** session table sync to the peer (FortiGate session-pickup, PAN-OS HA2) */sessionPickup?:boolean};
/** Server load balancing on a firewall (FortiGate `config firewall vip` `set type server-load-balance`; PAN-OS / FTD have no
    LB — a NAT pool is the nearest equivalent): a virtual IP:port spread over real servers with a health monitor. */
export type LoadBalancer={name:string;vip:string;/** interface the VIP is published on (any when unset) */extIface?:string;proto:'tcp'|'udp';port:number;
 method:'round-robin'|'weighted'|'least-session'|'first-alive'|'source-ip'|'static';servers:{ip:string;port?:number;weight?:number;status?:'active'|'standby'|'disable'}[];
 monitor?:{name?:string;type:'ping'|'tcp'|'http';port?:number;path?:string}};
export type PortForward={name?:string;proto:'tcp'|'udp'|'both';outsidePort:number;outsidePortEnd?:number;inside:string;insidePort?:number;/** outside address or interface; default: the outside interface */outside?:string};
export type IpsCfg={mode:'ids'|'ips';/** signature ids switched off */disabled?:string[]};
export type DhcpPool={name:string;network:string;mask:string;gateway?:string;dns?:string;/** all DNS servers offered (option 6); `dns` = the first */dnsServers?:string[];/** option 15 */domain?:string;/** dynamic range (Kea `pools`, isc-dhcp `range`, dnsmasq `dhcp-range`, Windows scope start/end): only these are leased */range?:{start:string;end:string};excluded?:string[];/** `lease d h m` in minutes; unset = the platform default (one day on IOS). */leaseMin?:number};
export type OspfCfg={pid:number;routerId?:string;networks:{net:string;wildcard:string;area:number}[];passive?:string[];defaultOriginate?:boolean|'always';redistribute?:Redist[];bfd?:boolean;/** `area A stub [no-summary]` / `nssa` / `authentication [message-digest]` */areas?:Record<string,{stub?:boolean;nssa?:boolean;noSummary?:boolean;auth?:'plain'|'md5'}>};
/** HSRP group on an interface/SVI: virtual gateway ip, priority (default 100), preempt. */
export type StandbyGroup={ip?:string;priority?:number;preempt?:boolean;proto?:'hsrp'|'vrrp';/** `standby N track OBJ decrement D` */track?:{object:number;decrement:number}[]};
export type HostCfg={mode:'static'|'dhcp';ip?:string;mask?:string;gateway?:string;dns?:string;
 /** 802.1Q tag the NIC puts on every frame (Windows `Set-NetAdapter -VlanID N`, NIC driver VLAN ID); 0 / unset = untagged */vlanTag?:number;
 /** operating system of a server: 'windows' = Windows Server (PowerShell / Server Manager roles), default 'linux'. Workstations are Windows. */os?:'windows'|'linux'};
/** A DHCP scope served by a host (Linux Kea / isc-dhcpd / dnsmasq, Windows Server DHCP role). Folded into the device's pools. */
export type DhcpScope={name:string;network:string;mask:string;range?:{start:string;end:string};router?:string;dns?:string[];domain?:string;leaseMin?:number;excluded?:string[]};
/** Host firewall (ufw / firewalld / nftables on Linux, Windows Defender Firewall). Stateful: replies to connections the host made, and
    to connections a rule let in, always pass; ICMP errors related to them too. Rules are evaluated in order, first match wins. */
export type HostFwRule={dir:'in'|'out';proto:'tcp'|'udp'|'icmp'|'any';/** one port, 'a-b', or a list '80,443' (tcp/udp) */port?:number|string;
 /** in: the remote source / out: the remote destination — an address or a CIDR (default any) */src?:string;action:'allow'|'deny';name?:string};
export type HostFirewall={enabled?:boolean;/** inbound policy for new connections (default 'allow'; ufw default deny incoming / Windows: block) */default?:'allow'|'deny';
 /** outbound policy (default 'allow') */defaultOut?:'allow'|'deny';rules:HostFwRule[]};
/** host IPv6: Windows/Linux default 'auto' (SLAAC from RA, plus DHCPv6 when the RA's M/O flag asks for it) */
export type Host6Cfg={mode:'auto'|'dhcpv6'|'static'|'off';addr?:string;len?:number;gateway?:string;dns?:string};
export type NetConfig={
 vpn?:{ipsec?:IpsecTunnel[];wireguard?:WgIface[]};
 ha?:HaCfg;
 ips?:IpsCfg;
 portChannels?:Record<string,{minLinks?:number}>;
 radio?:{ch24?:number;ch5?:number;ch6?:number;txDbm?:number;wps?:boolean};
 ifaces?:Record<string,IfaceCfg>;          // keyed by simulator slot (Cu1, Fo1 …)
 hostExtra?:{routes?:StaticRoute[];vlans?:{vlan:number;ip:string;mask:string}[];bond?:{name:string;mode:'active-backup'|'802.3ad'|'balance-rr';members:string[]}}; // Linux host: static routes, 802.1Q sub-interfaces, bonding (modelled active-backup)
 loopbacks?:Record<string,{ip:string;mask:string;description?:string;shutdown?:boolean;ipv6?:Ip6If}>; // interface Loopback N
 svis?:Record<string,{ip?:string;mask?:string;shutdown?:boolean;description?:string;helper?:string[];standby?:Record<string,StandbyGroup>;ipv6?:Ip6If}>; // interface vlan N
 vlans?:Record<string,string>;            // vlan id → name (vlan database)
 /** VLANs deleted with `no vlan N`: ports still assigned to them stay inactive until `vlan N` / `switchport access vlan N` recreates them */
 vlansRemoved?:number[];
 routes?:StaticRoute[];
 ipRouting?:boolean;                      // L3 switch `ip routing`
 /** IOS-XE license tier (`network-essentials` | `network-advantage` | `network-premier`) */license?:string;
 /** VRF definitions (`vrf definition <name>`) */vrfs?:Record<string,{rd?:string;rtImport?:string[];rtExport?:string[];description?:string;routes?:StaticRoute[]}>;
 /** out-of-band management port (board port Mgmt0) in the management VRF */mgmt?:{ip?:string;mask?:string;gateway?:string;shutdown?:boolean};
 ospf?:OspfCfg;
 bgp?:{asn:number;routerId?:string;neighbors:{ip:string;remoteAs:number}[];networks:{prefix:string;mask:string}[]};
 dhcpPools?:DhcpPool[];
 host?:HostCfg;                           // endpoints (PC, server, phone, AP management)
 lease?:{ip:string;mask:string;gateway?:string;dns?:string;/** every DNS server option 6 offered */dnsServers?:string[];domain?:string;server:string};
 stp?:{priority?:number;mode?:'pvst'|'rapid-pvst'|'mst';disabledVlans?:number[]}; // no spanning-tree vlan N
 domain?:string;enableSecret?:string;banner?:string;
 saved?:boolean;                          // copy running-config startup-config
 defaultGateway?:string;                  // ip default-gateway (L2 switch management traffic when ip routing is off)
 setupDone?:boolean;                      // initial configuration dialog answered (CLI)
 startup?:string;                         // saved startup-config text
 features?:string[];                      // NX-OS `feature …`
 helpers?:Record<string,string[]>;        // ip helper-address keyed by port or Vlan10
 dhcpExcluded?:string[];
 enablePassword?:string;servicePwEnc?:boolean;noDomainLookup?:boolean;
 lines?:{con?:{password?:string;login?:boolean};vty?:{password?:string;login?:boolean;transport?:string}};
 stpVlan?:Record<string,number>;          // per-VLAN STP priority
 /** host firewall (Linux / Windows hosts) */hostFirewall?:HostFirewall;
 services?:{dns?:{enabled:boolean;records:{name:string;type:'A'|'CNAME';value:string}[];/** upstream resolvers for names it is not authoritative for (bind `forwarders`, dnsmasq `server=`, Windows DNS forwarders) */forwarders?:string[]};
  /** DHCP server on a host: `enabled:false` stops it; scopes add to dhcpPools */dhcp?:{enabled?:boolean;scopes?:DhcpScope[]};http?:{enabled:boolean;https?:boolean;title?:string};ssh?:{enabled:boolean;version?:1|2};telnet?:{enabled:boolean};
  ntp?:{master?:boolean;stratum?:number;servers?:string[]};
  /** AAA server (RADIUS/TACACS+) */aaa?:{enabled:boolean;radius?:boolean;tacacs?:boolean;clients:{name:string;ip:string;key:string}[];users:{name:string;password:string;privilege?:number;vlan?:number}[];mab?:{mac:string;vlan?:number}[]};
  /** e-mail server */email?:{smtp:boolean;pop3:boolean;domain:string;users:{name:string;password:string}[]};snmp?:{communities?:{name:string;mode:'ro'|'rw'}[];location?:string;contact?:string};syslog?:{server?:boolean;hosts?:string[];level?:number};tftp?:{enabled:boolean};ftp?:{enabled:boolean}};
 /** FortiOS `config system admin` › `set trusthostN <ip> <mask>`: an admin with trusted hosts logs in only from them (FortiOS: an admin without any trusts every address) */
 users?:{name:string;privilege:number;secret?:string;trusthosts?:string[]}[];
 vty?:{transport:('ssh'|'telnet')[];login:'local'|'line'|'none';acl?:string};
 /** The ACL (in `acls`) that limits who may open a management session (SSH / telnet) on NX-OS (`line vty` › `access-class X in`), EOS (`management ssh` ›
     `ip access-group X in`), AOS-CX (`apply access-list ip X control-plane vrf default`) and Junos (`set interfaces lo0 unit 0 family inet filter input X`,
     evaluated for SSH / telnet only). IOS keeps `vty.acl`. (2026-12-13, docs/PLAN-open-items-12-13.md) */
 mgmtAcl?:string;
 ssids?:{name:string;vlan:number;security:'open'|'wpa2'|'wpa3'|'wpa2-enterprise'|'wpa3-enterprise';psk?:string;radiusServer?:string;radiusSecret?:string}[]; // AP: SSID → VLAN map (wlan NAME VLAN)
 wifi?:{ssid:string;psk?:string;ap?:string;user?:string;password?:string}; // wireless client: associate to an AP broadcasting this SSID (instead of a cable)
 nameServers?:string[];                   // ip name-server
 rsaKeyBits?:number;
 lldp?:boolean;                           // false: `no lldp run`
 lldpMed?:{voiceVlan?:number;dscp?:number}; // LLDP-MED network policy advertised to phones (voice VLAN, DSCP)
 errdisable?:{linkFlap?:boolean};         // errdisable detect cause link-flap
 qos?:{pfc?:number[];ecn?:{minKB:number;maxKB:number}}; // RoCE: PFC no-drop priorities and WRED/ECN thresholds                      // crypto key generate rsa modulus N (SSH needs domain + key on IOS)
 clock?:{timezone?:string;offsetH?:number};
 acls?:Record<string,Acl>;                // ip access-list (name or number); src/dst 'any' or 'host A' allowed
 // ---- v34 contract (CLI stores, engine acts) ----
 /** `ipv6 unicast-routing` */ipv6Routing?:boolean;
 /** `ipv6 route P/len [iface] [next-hop] [ad]` */ipv6Routes?:{prefix:string;len:number;nextHop?:string;iface?:string;ad?:number}[];
 /** `ipv6 dhcp pool NAME` */ipv6DhcpPools?:{name:string;addressPrefix?:{prefix:string;len:number};dns?:string[];domain?:string}[];
 /** `ipv6 access-list NAME` */ipv6Acls?:Record<string,{rules:Ip6AclRule[]}>;
 /** `ipv6 router ospf PID` (OSPFv3) */ospfv3?:{pid:number;routerId?:string;passive?:string[];defaultOriginate?:boolean;redistribute?:Redist[]};
 /** `ipv6 router rip NAME` (RIPng) */ripng?:Record<string,{defaultOriginate?:boolean;redistribute?:Redist[];splitHorizon?:boolean}>;
 rip?:RipCfg;eigrp?:EigrpCfg[];
 host6?:Host6Cfg;
 /** DHCP snooping / DAI */dhcpSnooping?:{enabled:boolean;vlans:number[];option82?:boolean};arpInspection?:{vlans:number[];validate?:('src-mac'|'dst-mac'|'ip')[]};
 /** VTP (`vtp mode/domain/password/version`; revision is bumped by the CLI on every VLAN change in server mode) */vtp?:{mode:'server'|'client'|'transparent'|'off';domain?:string;password?:string;version?:1|2|3;revision?:number};
 /** MST (`spanning-tree mode mst`, `spanning-tree mst configuration`) */mst?:{name?:string;revision?:number;instances:Record<string,number[]>;priority?:Record<string,number>};
 /** `spanning-tree portfast default` / `bpduguard default` */stpDefaults?:{portfast?:boolean;bpduguard?:boolean;loopguard?:boolean};
 /** `monitor session N source|destination` */span?:{session:number;sources:({port:string;dir:'rx'|'tx'|'both'}|{vlan:number})[];dest?:string}[];
 /** `mac address-table static M vlan V interface P` / `aging-time S` (0 = never) */staticMacs?:{mac:string;vlan:number;port:string}[];macAging?:number;
 /** `lacp system-priority N` */lacpSystemPriority?:number;
 /** `track N interface X line-protocol` / `track N ip sla M reachability` */track?:Record<string,TrackObj>;
 sdwan?:Sdwan;
 routeMaps?:Record<string,RouteMapEntry[]>;
 /** IOS `ip nat inside source route-map RM interface X overload` / `… list ACL pool P` rules, evaluated in order (per-egress NAT) */
 natRules?:{routeMap?:string;acl?:string;iface?:string;pool?:string;overload?:boolean}[];
 /** `ip sla N` + `icmp-echo X [source-interface Y]` + `frequency S` (+ `ip sla schedule N start-time now life forever`) */ipSla?:Record<string,{type:'icmp-echo';target:string;source?:string;frequencyS?:number;timeoutMs?:number;thresholdMs?:number;scheduled?:boolean}>;
 /** AAA (`aaa new-model`, `aaa authentication login LIST …`, `radius server NAME / address ipv4 X / key K`, `tacacs server …`) */aaa?:{newModel:boolean;login?:Record<string,('group radius'|'group tacacs+'|'local'|'enable'|'line'|'none')[]>;radius?:{name:string;ip:string;key:string}[];tacacs?:{name:string;ip:string;key:string}[]};
 /** `line vty … login authentication LIST` */vtyAuthList?:string;
 /** PPPoE dialer (`interface Dialer N`) */dialers?:Record<string,{pool:number;ip:'negotiated'|string;mask?:string;mtu?:number;ppp?:PppCfg;natOutside?:boolean}>;
 /** PPPoE server (ISP BRAS) */pppoeServer?:{pool:{start:string;end:string};gateway:string;auth?:'pap'|'chap';users?:{name:string;password:string}[]};
 /** MQC */qosMqc?:{classMaps?:Record<string,QosClassMap>;policyMaps?:Record<string,{classes:{name:string;actions:QosAction}[]}>;mlsQos?:boolean};
 /** Integrated IS-IS process (`router isis [TAG]` / `protocols isis`) */isis?:{tag?:string;net?:string;isType?:'level-1'|'level-2-only'|'level-1-2';metricStyle?:'wide'|'narrow';passive?:string[];passiveDefault?:boolean;bfd?:boolean;defaultOriginate?:boolean};
 /** Global UDLD mode (`udld enable|aggressive`) */udld?:'normal'|'aggressive';
 /** Flexible NetFlow (`flow record` / `flow exporter` / `flow monitor`) */netflow?:{records?:Record<string,{matches:string[];collects:string[]}>;exporters?:Record<string,{destination?:string;source?:string;port?:number}>;monitors?:Record<string,{record?:string;exporter?:string}>};
 /** sFlow agent (`sflow run`, `sflow destination <ip>`) */sflow?:{enabled?:boolean;destinations?:{ip:string;port?:number}[];polling?:number;sampleRate?:number};
 /** mail client (desktop app) */mail?:{address:string;user:string;password:string;smtp:string;pop3:string};
 nat?:{loadBalancers?:LoadBalancer[];overload?:{acl:string;iface:string};static?:{inside:string;outside:string}[];/** per-protocol/port destination NAT (port forwarding) */forwards?:PortForward[];/** NAT loopback for inside hosts using the public address */hairpin?:boolean};
};

export type PduKind='ICMPv6'|'NDP'|'DHCPv6'|'RIP'|'EIGRP'|'ISIS'|'BFD'|'GLBP'|'OSPFv3'|'SMTP'|'POP3'|'RADIUS'|'TACACS'|'PPP'|'PPPoE'|'VTP'|'ARP'|'ICMP'|'DHCP'|'OSPF'|'BGP'|'STP'|'LLDP'|'CDP'|'DNS'|'TCP'|'UDP'|'HTTP'|'HTTPS'|'SSH'|'TELNET'|'NTP'|'SNMP'|'SYSLOG'|'TFTP'|'FTP'|'IKE'|'ESP'|'WireGuard'|'HSRP'|'VRRP'|'LACP'|'HA';
export type SimEvent={
 seq:number;time:number;                  // ms since start of the operation
 device:string;                           // where the event happens
 cable?:string;fromPort?:string;toPort?:string;nextDevice?:string;
 kind:PduKind;summary:string;             // e.g. "ICMP echo request 10.0.10.11 → 10.0.20.12 TTL 255"
 layers:{in:string[];out:string[]};       // OSI view, L7→L1, like Packet Tracer's PDU information
 action:'send'|'forward'|'receive'|'reply'|'drop'|'flood'|'learn';
 lastDevice?:string;                      // device the frame arrived from (Packet Tracer "Last Device")
 reason?:string;
 /** Packet Tracer "PDU Formats" view: header fields per layer, outermost first. */
 headers?:{layer:string;fields:[string,string][]}[];
};
export type PingReply={seq:number;from:string;type:'echo-reply'|'unreachable-net'|'unreachable-host'|'unreachable-port'|'admin-prohibited'|'frag-needed'|'ttl-exceeded'|'timeout';ttl?:number;rtt?:number};
export type TraceHop={ttl:number;from?:string;rtts:(number|null)[]};
export type SimResult={events:SimEvent[];ok:boolean;output:string[];
 replies?:PingReply[];                    // ping: one per echo sent (from = real ICMP sender, ttl = TTL as received)
 hops?:TraceHop[];                        // traceroute: one per TTL probed
 reason?:string;                          // ping: what decided the lost echo(es) (the echo/reply drop, not a flood copy) — or a whole-operation cause, e.g. broadcast storm
 /** plain-language explanation of an expected partial result (e.g. the first echo lost to ARP) for the result explainer */
 note?:string;
};
export type ArpEntry={ip:string;mac:string;iface:string;age:number;type:'dynamic'|'static'|'self'};
export type MacEntry={vlan:number;mac:string;port:string;type:'dynamic'|'static'};
export type RouteEntry={code:'C'|'L'|'S'|'O'|'B'|'S*'|'R'|'D'|'D EX'|'O E2'|'O E1'|'O N2'|'R*'|'D*'|'i'|'i L1'|'i L2'|'i*L1';ia?:boolean /*OSPF inter-area*/;prefix:string;mask:string;nextHop?:string;iface?:string;ad:number;metric:number;age?:number /*seconds since the route appeared (runtime clock)*/;/** recursive next hop actually used for forwarding (BGP next hop learned over a loopback session) */via?:string};
export type IpBriefRow={iface:string;ip:string;ok:'YES'|'NO';method:'manual'|'DHCP'|'unset';status:'up'|'down'|'administratively down';protocol:'up'|'down'};
export type StpPortRole={device:string;port:string;vlan:number;role:'root'|'designated'|'alternate'|'disabled';state:'forwarding'|'blocking'|'learning'|'disabled';cost:number;portId?:string /*128.N*/};
export type StpResult={rootBridge:Record<number,string>;ports:StpPortRole[]};

/** Engine surface the CLI and UI depend on (implemented in src/net/engine.ts). */
export interface NetRuntime{
 ping(board:Board,from:string,target:string,opts?:{count?:number;size?:number;source?:string;df?:boolean /*don't-fragment bit*/;/** ping vrf management */vrf?:string;/** initial TTL (Complex PDU); expiry → ICMP time exceeded from that hop */ttl?:number}):SimResult;
 traceroute(board:Board,from:string,target:string):SimResult;
 dhcpRenew(board:Board,device:string):{board:Board;result:SimResult};
 arp(board:Board,device:string):ArpEntry[];
 clearArp(device?:string):void;
 macTable(board:Board,device:string):MacEntry[];
 routes(board:Board,device:string):RouteEntry[];
 ipBrief(board:Board,device:string):IpBriefRow[];
 stp(board:Board):StpResult;
 ospfNeighbors(board:Board,device:string):{routerId:string;neighbor:string;iface:string;state:'FULL'|'2WAY'|'INIT'|'DOWN';role:'DR'|'BDR'|'DROTHER'|'-';priority:number}[];
 resolve(board:Board,nameOrIp:string):string|undefined;  // hostname → IP
 hostAddress(board:Board,device:string):{ip?:string;mask?:string;gateway?:string;dns?:string;mode:'static'|'dhcp'|'unset'};
 logs?(board:Board,device:string):string[];
 syslog?(device:string):string[];             // the device's syslog ring as last computed (show logging)  // IOS-style syslog buffer (newest last)
 clearErrDisable?(device:string,port:string):void;
 // ---- v34 ----
 routes6?(board:Board,device:string):{code:string;prefix:string;len:number;nextHop?:string;iface?:string;ad:number;metric:number}[];
 nd6?(board:Board,device:string):{addr:string;mac:string;iface:string;state:'REACH'|'STALE'|'INCMP';age:number}[];
 ipv6Brief?(board:Board,device:string):{iface:string;up:boolean;status:string;addrs:{addr:string;len:number;scope:string;origin:string;state:string}[]}[];
 hostAddress6?(board:Board,device:string):{mode:string;addrs:{addr:string;len:number;scope:string;origin:string;state:string}[];gateway?:string;dns?:string[];ra?:{router:string;managed:boolean;other:boolean;prefixes:{prefix:string;len:number;auto:boolean}[]};dhcp?:{server:string;pool:string}};
 ospfv3Neighbors?(board:Board,device:string):{routerId:string;nbr:string;nbrRid:string;iface:string;state:'FULL';area:number}[];
 ipv6Problems?(board:Board,device?:string):string[];
 snoopBindings?(board:Board,device:string):{mac:string;ip:string;vlan:number;port:string;iface:string;leaseS:number;type:'dhcp-snooping'}[];
 trackState?(board:Board,device:string):{id:string;up:boolean;what:string;detail:string;changes:number;lastChangeS:number}[];
 snoopStats?(board:Board,device:string):{forwarded:number;untrustedServer:number;daiDropped:number};
 /** typed, vendor-formatted syslog/event stream from real state changes (src/net/events.ts) */
 events?(board:Board,device?:string):import('./events.ts').NetEvent[];
 /** everything about one interface: hover card and show interfaces / transceiver detail / power inline / spanning-tree / port-security / neighbors (src/net/portDetail.ts) */
 portDetail?(board:Board,device:string,port:string):import('./portDetail.ts').PortDetail|undefined;
 /** v45 `show ip bgp [vrf V]`: every path per prefix, attributes, best/multipath and the deciding best-path step */
 /** HSRP/VRRP groups the device is currently active for (engine election: priority, preempt, incumbency) */
 fhrpActive?(board:Board,device:string):{group:string;iface:string}[];
 bgpTable?(board:Board,device:string,vrf?:string):BgpTableRow[];
 /** v45 multicast stream from a host to a group */mcastSend?(board:Board,from:string,group:string,opts?:{count?:number;ttl?:number}):SimResult&{receivers:string[];missed:{host:string;why:string}[]};
 /** v45 `show ip mroute` */mroutes?(board:Board,device:string):import('./mcast.ts').Mroute[];
 /** v45 `show ip igmp groups` */igmpGroups?(board:Board,device:string):{group:string;iface:string;reporter:string;dr:boolean}[];
 /** v45 `show ip igmp snooping groups` */igmpSnoopingGroups?(board:Board,device:string):{vlan:number;group:string;ports:string[]}[];
 /** v45 `show ip pim neighbor` */pimNeighbors?(board:Board,device:string):{iface:string;neighbor:string;neighborName:string;dr:boolean}[];
 /** v45 multicast control-plane problems (no RP, RPF failure, PIM missing …) */mcastIssues?(board:Board):{group:string;device:string;text:string;kind:string}[];
 /** v45 `show access-session`: 802.1X / MAB per port */authSessions?(board:Board,device:string):import('./nac.ts').AuthSession[];
 /** v45 `show ip route vrf V` */vrfRoutes?(board:Board,device:string,vrf:string):RouteEntry[];
 /** v45 `show mpls ldp neighbor` */ldpNeighbors?(board:Board,device:string):{peer:string;peerName:string;routerId:string;iface:string;peerIface:string;state:'Oper'|'Down';reason?:string}[];
 /** v45 `show mpls forwarding-table` */lfib?(board:Board,device:string):{inLabel:number;outLabel:number|'pop'|'untagged';prefix:string;len:number;iface?:string;nextHop?:string;vrf?:string}[];
 /** v45 `show bgp vpnv4 unicast all` */vpnv4Table?(board:Board,device:string):{rd:string;prefix:string;len:number;nextHop:string;label:number;rtExport:string[];vrfsImported:string[];from:string;local:boolean;asPath:number[]}[];
 /** `show route-map`: policy-match packets / bytes per route-map entry (packets the engine forwarded) */
 pbrCounters?(board:Board,device:string):{map:string;seq:number;packets:number;bytes:number}[];
 /** firewall virtual servers (server load balancing): real servers with health-monitor verdict and pinned sessions */
 lbStatus?(board:Board,device:string):{name:string;vip:string;port:number;proto:string;method:string;servers:{ip:string;port:number;weight:number;status:string;up:boolean;why:string;sessions:number}[]}[];
 /** SD-WAN members with measured latency/jitter/loss, health checks with SLA verdicts, and the member each rule picks now */
 sdwanStatus?(board:Board,device:string):{enabled:boolean;members:{id:number;iface:string;gateway?:string;cost:number;alive:boolean;latencyMs?:number;jitterMs?:number;lossPct?:number;detail?:string}[];healthChecks:{name:string;server:string;members:{member:number;iface:string;alive:boolean;latencyMs:number;jitterMs:number;lossPct:number;detail:string;sla:{id:number;pass:boolean}[]}[]}[];rules:{id:number;name:string;mode:string;members:number[];selected?:string;why:string}[]};
 qosCounters?(board:Board,device:string):{iface:string;dir:'in'|'out';cls:string;pkts:number;bytes:number;drops:number;rateBps:number;queueMs?:number}[];
 vtpStatus?(board:Board,device:string):{mode:string;domain?:string;version:number;revision:number;vlans:Record<string,string>;updater?:string;problem?:string};
 pppoeSessions?(board:Board,device:string):{iface:string;dialer:string;state:'UP'|'PADI'|'AUTH-FAIL'|'DOWN';ip?:string;peer?:string;reason?:string}[];
 serialInfo?(board:Board,device:string,port:string):{cable:string;dce:boolean;clockRate?:number;encapsulation:string;lineProtocol:boolean;reason?:string};
 aaaLogin?(board:Board,device:string,user:string,password:string,line?:'vty'|'console'):{ok:boolean;method:string;server?:string;steps:string[];events:SimEvent[]};
 mailSend?(board:Board,from:string,msg:{to:string;subject:string;body:string}):{ok:boolean;summary:string;events:SimEvent[]};
 mailReceive?(board:Board,device:string):{ok:boolean;summary:string;messages:{from:string;to:string;subject:string;body:string}[];events:SimEvent[]};
 ripDatabase?(board:Board,device:string):{routes:{prefix:string;metric:number;nextHop?:string;iface?:string;source:'connected'|'learned'|'redistributed'|'summary'}[];neighbors:{addr:string;iface:string;version:1|2}[]};
 eigrpNeighbors?(board:Board,device:string):{addr:string;iface:string;holdS:number;asn:number;srttMs:number;q:number;handle:number}[];
 eigrpTopology?(board:Board,device:string):{asn:number;entries:{prefix:string;fd:number;successors:{nextHop?:string;iface:string;metric:number;rd:number}[];feasible:{nextHop?:string;iface:string;metric:number;rd:number}[];state:'P'|'A';external?:boolean;summary?:boolean}[];problems:{iface:string;peer:string;reason:string}[]}[]; // shutdown clears port-security / BPDU-guard err-disable
 isisNeighbors?(board:Board,device:string):import('./isis.ts').IsisNeighbor[];
 isisDatabase?(board:Board,device:string):import('./isis.ts').IsisLsp[];
 bfdNeighbors?(board:Board,device:string):import('./isis.ts').BfdNeighbor[];
 protocolHellos?(board:Board,opts?:{protocols?:import('./hellos.ts').HelloProto[]}):SimResult;
}
export type {Endpoint};
