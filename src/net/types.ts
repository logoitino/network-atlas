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
 helper?:string[];                        // ip helper-address (DHCP relay targets)
 ospfPriority?:number;                    // ip ospf priority (default 1, 0 = never DR/BDR)
};
export type StaticRoute={prefix:string;mask:string;nextHop:string;ad?:number};
export type DhcpPool={name:string;network:string;mask:string;gateway?:string;dns?:string;excluded?:string[]};
export type OspfCfg={pid:number;routerId?:string;networks:{net:string;wildcard:string;area:number}[];passive?:string[]};
export type HostCfg={mode:'static'|'dhcp';ip?:string;mask?:string;gateway?:string;dns?:string};
export type NetConfig={
 ifaces?:Record<string,IfaceCfg>;          // keyed by simulator slot (Cu1, Fo1 …)
 loopbacks?:Record<string,{ip:string;mask:string;description?:string;shutdown?:boolean}>; // interface Loopback N
 svis?:Record<string,{ip?:string;mask?:string;shutdown?:boolean;description?:string;helper?:string[]}>; // interface vlan N
 vlans?:Record<string,string>;            // vlan id → name (vlan database)
 routes?:StaticRoute[];
 ipRouting?:boolean;                      // L3 switch `ip routing`
 ospf?:OspfCfg;
 bgp?:{asn:number;routerId?:string;neighbors:{ip:string;remoteAs:number}[];networks:{prefix:string;mask:string}[]};
 dhcpPools?:DhcpPool[];
 host?:HostCfg;                           // endpoints (PC, server, phone, AP management)
 lease?:{ip:string;mask:string;gateway?:string;dns?:string;server:string};
 stp?:{priority?:number;mode?:'pvst'|'rapid-pvst';disabledVlans?:number[]}; // no spanning-tree vlan N
 domain?:string;enableSecret?:string;banner?:string;
 saved?:boolean;                          // copy running-config startup-config
 startup?:string;                         // saved startup-config text
 features?:string[];                      // NX-OS `feature …`
 helpers?:Record<string,string[]>;        // ip helper-address keyed by port or Vlan10
 dhcpExcluded?:string[];
 enablePassword?:string;servicePwEnc?:boolean;noDomainLookup?:boolean;
 lines?:{con?:{password?:string;login?:boolean};vty?:{password?:string;login?:boolean;transport?:string}};
 stpVlan?:Record<string,number>;          // per-VLAN STP priority
};

export type PduKind='ARP'|'ICMP'|'DHCP'|'OSPF'|'BGP'|'STP'|'LLDP'|'DNS';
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
export type PingReply={seq:number;from:string;type:'echo-reply'|'unreachable-net'|'unreachable-host'|'unreachable-port'|'ttl-exceeded'|'timeout';ttl?:number;rtt?:number};
export type TraceHop={ttl:number;from?:string;rtts:(number|null)[]};
export type SimResult={events:SimEvent[];ok:boolean;output:string[];
 replies?:PingReply[];                    // ping: one per echo sent (from = real ICMP sender, ttl = TTL as received)
 hops?:TraceHop[];                        // traceroute: one per TTL probed
 reason?:string;                          // whole-operation failure cause, e.g. broadcast storm
};
export type ArpEntry={ip:string;mac:string;iface:string;age:number;type:'dynamic'|'static'|'self'};
export type MacEntry={vlan:number;mac:string;port:string;type:'dynamic'|'static'};
export type RouteEntry={code:'C'|'L'|'S'|'O'|'B'|'S*';prefix:string;mask:string;nextHop?:string;iface?:string;ad:number;metric:number};
export type IpBriefRow={iface:string;ip:string;ok:'YES'|'NO';method:'manual'|'DHCP'|'unset';status:'up'|'down'|'administratively down';protocol:'up'|'down'};
export type StpPortRole={device:string;port:string;vlan:number;role:'root'|'designated'|'alternate'|'disabled';state:'forwarding'|'blocking'|'learning'|'disabled';cost:number};
export type StpResult={rootBridge:Record<number,string>;ports:StpPortRole[]};

/** Engine surface the CLI and UI depend on (implemented in src/net/engine.ts). */
export interface NetRuntime{
 ping(board:Board,from:string,target:string,opts?:{count?:number;size?:number;source?:string}):SimResult;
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
}
export type {Endpoint};
