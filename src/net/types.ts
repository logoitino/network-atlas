/* Shared contract for the Layer 2/3 simulation engine, the IOS-style CLI, host command prompts
   and the UI. Configuration lives on Device.net (persisted with the board); runtime state (ARP,
   MAC tables, STP roles, OSPF adjacencies) lives in a NetRuntime the engine owns. */
import type {Board,Endpoint} from '../board.ts';

export type IfaceCfg={
 ip?:string;mask?:string;                 // routed port / router interface / host NIC (dotted quad)
 description?:string;
 speed?:'auto'|'10'|'100'|'1000'|'10000'|'25000'|'40000'|'100000'|'200000'|'400000';
 duplex?:'auto'|'full'|'half';
 routed?:boolean;                         // `no switchport` on an L3 switch
 sub?:Record<string,{vlan:number;ip:string;mask:string;helper?:string[]}>; // router-on-a-stick: Gi0/0/0.10 → key '10'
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
};
export type AclRule={seq:number;action:'permit'|'deny';proto?:'ip'|'icmp'|'tcp'|'udp';src:string;srcWild?:string;dst?:string;dstWild?:string;dport?:number;log?:boolean};
export type Acl={type:'standard'|'extended';rules:AclRule[];stateful?:boolean /*zone-firewall policy: return traffic of permitted sessions passes*/};
export type StaticRoute={prefix:string;mask:string;nextHop:string;ad?:number;/** route via a tunnel interface (Tunnel0, FortiOS phase1 name, st0.0, wg0) */iface?:string};
export type NetPrefix={prefix:string;mask:string};
export type IpsecTunnel={name:string;kind:'vti'|'policy';/** port slot or 'ip:<addr>' */local:string;peer:string;psk:string;ike:{version:1|2;enc:string;hash:string;dh:number|string;lifetime?:number};
 esp:{enc:string;hash:string;pfs?:number|string;lifetime?:number};localNets:NetPrefix[];remoteNets:NetPrefix[];tunnelIp?:{ip:string;mask:string};vendor?:string;shutdown?:boolean;/** tunnel MTU (default 1438) */mtu?:number;/** ip tcp adjust-mss */mss?:number};
export type WgIface={iface:string;listenPort:number;privateKey:string;publicKey:string;address:{ip:string;mask:string};peers:{name?:string;publicKey:string;endpoint?:string;allowedIps:string[];keepalive?:number}[];/** default 1420 */mtu?:number};
export type HaCfg={mode:'active-passive'|'active-active';group:string;priority:number;preempt?:boolean;hbPorts:string[];monitorPorts?:string[];peerDevice?:string;password?:string;vendor?:string;/** session table sync to the peer (FortiGate session-pickup, PAN-OS HA2) */sessionPickup?:boolean};
export type PortForward={name?:string;proto:'tcp'|'udp'|'both';outsidePort:number;outsidePortEnd?:number;inside:string;insidePort?:number;/** outside address or interface; default: the outside interface */outside?:string};
export type IpsCfg={mode:'ids'|'ips';/** signature ids switched off */disabled?:string[]};
export type DhcpPool={name:string;network:string;mask:string;gateway?:string;dns?:string;excluded?:string[]};
export type OspfCfg={pid:number;routerId?:string;networks:{net:string;wildcard:string;area:number}[];passive?:string[];defaultOriginate?:boolean|'always'};
/** HSRP group on an interface/SVI: virtual gateway ip, priority (default 100), preempt. */
export type StandbyGroup={ip?:string;priority?:number;preempt?:boolean;proto?:'hsrp'|'vrrp'};
export type HostCfg={mode:'static'|'dhcp';ip?:string;mask?:string;gateway?:string;dns?:string};
export type NetConfig={
 vpn?:{ipsec?:IpsecTunnel[];wireguard?:WgIface[]};
 ha?:HaCfg;
 ips?:IpsCfg;
 portChannels?:Record<string,{minLinks?:number}>;
 radio?:{ch24?:number;ch5?:number;ch6?:number;txDbm?:number};
 ifaces?:Record<string,IfaceCfg>;          // keyed by simulator slot (Cu1, Fo1 …)
 hostExtra?:{routes?:StaticRoute[];vlans?:{vlan:number;ip:string;mask:string}[];bond?:{name:string;mode:'active-backup'|'802.3ad'|'balance-rr';members:string[]}}; // Linux host: static routes, 802.1Q sub-interfaces, bonding (modelled active-backup)
 loopbacks?:Record<string,{ip:string;mask:string;description?:string;shutdown?:boolean}>; // interface Loopback N
 svis?:Record<string,{ip?:string;mask?:string;shutdown?:boolean;description?:string;helper?:string[];standby?:Record<string,StandbyGroup>}>; // interface vlan N
 vlans?:Record<string,string>;            // vlan id → name (vlan database)
 routes?:StaticRoute[];
 ipRouting?:boolean;                      // L3 switch `ip routing`
 /** out-of-band management port (board port Mgmt0) in the management VRF */mgmt?:{ip?:string;mask?:string;gateway?:string;shutdown?:boolean};
 ospf?:OspfCfg;
 bgp?:{asn:number;routerId?:string;neighbors:{ip:string;remoteAs:number}[];networks:{prefix:string;mask:string}[]};
 dhcpPools?:DhcpPool[];
 host?:HostCfg;                           // endpoints (PC, server, phone, AP management)
 lease?:{ip:string;mask:string;gateway?:string;dns?:string;server:string};
 stp?:{priority?:number;mode?:'pvst'|'rapid-pvst';disabledVlans?:number[]}; // no spanning-tree vlan N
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
 services?:{dns?:{enabled:boolean;records:{name:string;type:'A'|'CNAME';value:string}[]};http?:{enabled:boolean;https?:boolean;title?:string};ssh?:{enabled:boolean;version?:1|2};telnet?:{enabled:boolean};
  ntp?:{master?:boolean;stratum?:number;servers?:string[]};snmp?:{communities?:{name:string;mode:'ro'|'rw'}[];location?:string;contact?:string};syslog?:{server?:boolean;hosts?:string[];level?:number};tftp?:{enabled:boolean};ftp?:{enabled:boolean}};
 users?:{name:string;privilege:number;secret?:string}[];
 vty?:{transport:('ssh'|'telnet')[];login:'local'|'line'|'none';acl?:string};
 ssids?:{name:string;vlan:number;security:'open'|'wpa2'|'wpa3';psk?:string}[]; // AP: SSID → VLAN map (wlan NAME VLAN)
 wifi?:{ssid:string;psk?:string;ap?:string}; // wireless client: associate to an AP broadcasting this SSID (instead of a cable)
 nameServers?:string[];                   // ip name-server
 rsaKeyBits?:number;
 lldp?:boolean;                           // false: `no lldp run`
 lldpMed?:{voiceVlan?:number;dscp?:number}; // LLDP-MED network policy advertised to phones (voice VLAN, DSCP)
 errdisable?:{linkFlap?:boolean};         // errdisable detect cause link-flap
 qos?:{pfc?:number[];ecn?:{minKB:number;maxKB:number}}; // RoCE: PFC no-drop priorities and WRED/ECN thresholds                      // crypto key generate rsa modulus N (SSH needs domain + key on IOS)
 clock?:{timezone?:string;offsetH?:number};
 acls?:Record<string,Acl>;                // ip access-list (name or number); src/dst 'any' or 'host A' allowed
 nat?:{overload?:{acl:string;iface:string};static?:{inside:string;outside:string}[];/** per-protocol/port destination NAT (port forwarding) */forwards?:PortForward[];/** NAT loopback for inside hosts using the public address */hairpin?:boolean};
};

export type PduKind='ARP'|'ICMP'|'DHCP'|'OSPF'|'BGP'|'STP'|'LLDP'|'DNS'|'TCP'|'UDP'|'HTTP'|'HTTPS'|'SSH'|'TELNET'|'NTP'|'SNMP'|'SYSLOG'|'TFTP'|'FTP'|'IKE'|'ESP'|'WireGuard'|'HSRP'|'VRRP'|'LACP'|'HA';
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
 reason?:string;                          // whole-operation failure cause, e.g. broadcast storm
};
export type ArpEntry={ip:string;mac:string;iface:string;age:number;type:'dynamic'|'static'|'self'};
export type MacEntry={vlan:number;mac:string;port:string;type:'dynamic'|'static'};
export type RouteEntry={code:'C'|'L'|'S'|'O'|'B'|'S*';ia?:boolean /*OSPF inter-area*/;prefix:string;mask:string;nextHop?:string;iface?:string;ad:number;metric:number;age?:number /*seconds since the route appeared (runtime clock)*/;/** recursive next hop actually used for forwarding (BGP next hop learned over a loopback session) */via?:string};
export type IpBriefRow={iface:string;ip:string;ok:'YES'|'NO';method:'manual'|'DHCP'|'unset';status:'up'|'down'|'administratively down';protocol:'up'|'down'};
export type StpPortRole={device:string;port:string;vlan:number;role:'root'|'designated'|'alternate'|'disabled';state:'forwarding'|'blocking'|'learning'|'disabled';cost:number;portId?:string /*128.N*/};
export type StpResult={rootBridge:Record<number,string>;ports:StpPortRole[]};

/** Engine surface the CLI and UI depend on (implemented in src/net/engine.ts). */
export interface NetRuntime{
 ping(board:Board,from:string,target:string,opts?:{count?:number;size?:number;source?:string;df?:boolean /*don't-fragment bit*/;/** ping vrf management */vrf?:string}):SimResult;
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
 clearErrDisable?(device:string,port:string):void; // shutdown clears port-security / BPDU-guard err-disable
}
export type {Endpoint};
