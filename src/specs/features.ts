/* Feature vocabulary and per-family feature sets. Licence names follow each vendor's public licensing guide;
   entries marked approx:true are best-effort where the datasheet does not state the tier explicitly. */
import type {FeatureEntry} from './types.ts';
export const Y=(note?:string,approx?:boolean):FeatureEntry=>({s:'yes',...(note?{note}:{}),...(approx?{approx}:{})});
export const N=(note?:string):FeatureEntry=>({s:'no',...(note?{note}:{})});
export const L=(licence:string,note?:string,approx?:boolean):FeatureEntry=>({s:'licence',licence,...(note?{note}:{}),...(approx?{approx}:{})});

/** Canonical feature keys with display labels. */
export const FEATURES:Record<string,string>={
 static:'Static routing',rip:'RIP',ospf:'OSPFv2',ospfv3:'OSPFv3',eigrp:'EIGRP',isis:'IS-IS',bgp:'BGP',vrf:'VRF / VRF-lite',pbr:'Policy-based routing',
 hsrp:'HSRP',vrrp:'VRRP',vxlan:'VXLAN',evpn:'BGP EVPN',mpls:'MPLS',macsec:'MACsec',dot1x:'802.1X',mab:'MAB','port-security':'Port security',
 'dhcp-snooping':'DHCP snooping',dai:'Dynamic ARP inspection',ipsg:'IP source guard',qos:'QoS',ptp:'PTP (IEEE 1588)',netflow:'NetFlow / IPFIX',sflow:'sFlow',
 lldp:'LLDP',cdp:'CDP','perpetual-poe':'Perpetual PoE','fast-poe':'Fast PoE',stacking:'Stacking',mlag:'MLAG / multi-chassis LAG',nat:'NAT',ipsec:'IPsec VPN',
 'ssl-vpn':'SSL / remote-access VPN',ips:'IPS',appid:'Application ID',url:'URL filtering',svi:'SVIs / inter-VLAN routing',lacp:'LACP',stp:'Spanning tree',
 ipv6:'IPv6',dhcp:'DHCP server',poe:'PoE (power sourcing)','zone-firewall':'Zone-based firewall',wireguard:'WireGuard VPN','ids-ips':'IDS/IPS',roce:'RoCEv2',pfc:'PFC (802.1Qbb)',ecn:'ECN',etsdcbx:'ETS / DCBX','adaptive-routing':'Adaptive routing',sharp:'SHARP in-network compute',nvlink:'NVLink',infiniband:'InfiniBand','subnet-manager':'InfiniBand subnet manager',
};
/** Aliases → canonical key (lower-case input). */
export const FEATURE_ALIASES:Record<string,string>={
 'ospfv2':'ospf','ospf':'ospf','vrf-lite':'vrf','vrf lite':'vrf','vxlan/evpn':'vxlan','bgp-evpn':'evpn','evpn':'evpn','802.1x':'dot1x','dot1x':'dot1x',
 'portsecurity':'port-security','port security':'port-security','dhcp snooping':'dhcp-snooping','arp inspection':'dai','ip source guard':'ipsg','source guard':'ipsg',
 'netflow':'netflow','ipfix':'netflow','vpc':'mlag','vsx':'mlag','mclag':'mlag','mc-lag':'mlag','stackwise virtual':'mlag','svl':'mlag','multi-chassis lag':'mlag',
 'stackwise':'stacking','stack':'stacking','vsf':'stacking','virtual chassis':'stacking','stackwise-80':'stacking','stackwise-480':'stacking',
 'app-id':'appid','application id':'appid','avc':'appid','url filtering':'url','url-filtering':'url','web filtering':'url','ssl vpn':'ssl-vpn','sslvpn':'ssl-vpn',
 'remote access vpn':'ssl-vpn','anyconnect':'ssl-vpn','globalprotect':'ssl-vpn','ipsec':'ipsec','vpn':'ipsec','pat':'nat','inter-vlan routing':'svi','ip routing':'svi',
 'routing':'static','static route':'static','static routes':'static','perpetual poe':'perpetual-poe','power over ethernet':'poe','poe+':'poe','upoe':'poe','upoe+':'poe','pse':'poe','zbf':'zone-firewall','zone based firewall':'zone-firewall','zone firewall':'zone-firewall','wg':'wireguard','ids':'ips','ids/ips':'ips','idps':'ips','rdma':'roce','rocev2':'roce','priority flow control':'pfc','802.1qbb':'pfc','explicit congestion notification':'ecn','ar':'adaptive-routing','adaptive routing':'adaptive-routing','sharpv4':'sharp','sharp':'sharp','nvlink 5':'nvlink','nvswitch':'nvlink','ib':'infiniband','sm':'subnet-manager','ufm':'subnet-manager','fast poe':'fast-poe','1588':'ptp','ieee 1588':'ptp',
};

const L2BASE:Record<string,FeatureEntry>={lldp:Y(),lacp:Y(),stp:Y('RSTP / MSTP'),qos:Y(),dot1x:Y(),mab:Y(),'port-security':Y(),'dhcp-snooping':Y(),dai:Y(),ipsg:Y(),ipv6:Y()};
const NO_SEC:Record<string,FeatureEntry>={nat:N(),ipsec:N(),'ssl-vpn':N(),ips:N(),appid:N(),url:N()};
const MLAG_CAT=N('Catalyst has no MLAG/vPC. Use cross-stack EtherChannel inside a StackWise stack, or StackWise Virtual (2 chassis) on C9500/C9400.');

export const FS_C9200L:Record<string,FeatureEntry>={...L2BASE,...NO_SEC,cdp:Y(),svi:Y(),static:Y(),rip:Y('Network Essentials'),
 ospf:L('Network Advantage','Network Essentials includes OSPF routed access only (limited routes); full OSPF needs Network Advantage'),ospfv3:L('Network Advantage'),
 eigrp:L('Network Advantage'),isis:L('Network Advantage'),bgp:N('Not supported on C9200/C9200L (basic BGP exists only on C9200CX from IOS XE 17.13.1)'),
 vrf:N('C9200L supports 1 virtual network — no VRF-lite'),pbr:L('Network Advantage',undefined,true),hsrp:Y(),vrrp:Y(undefined,true),vxlan:N('No VXLAN/SD-Access fabric edge on C9200L'),evpn:N(),mpls:N(),
 macsec:Y('AES-128 MACsec'),ptp:N(),netflow:Y('Flexible NetFlow, 16,000 flows'),sflow:N(),'perpetual-poe':Y(),'fast-poe':Y(),stacking:Y('StackWise-80, up to 8 C9200L (same licence level)'),mlag:MLAG_CAT,dhcp:Y()};
export const FS_C9300:Record<string,FeatureEntry>={...L2BASE,...NO_SEC,cdp:Y(),svi:Y(),static:Y(),rip:Y('Network Essentials'),
 ospf:L('Network Advantage','Network Essentials includes OSPF routed access; full OSPF needs Network Advantage'),ospfv3:L('Network Advantage'),eigrp:L('Network Advantage'),
 isis:L('Network Advantage'),bgp:L('Network Advantage'),vrf:L('Network Advantage'),pbr:L('Network Advantage',undefined,true),hsrp:Y(),vrrp:Y(undefined,true),
 vxlan:L('Network Advantage','BGP EVPN VXLAN; SD-Access fabric additionally needs DNA Advantage'),evpn:L('Network Advantage'),mpls:L('Network Advantage'),
 macsec:Y('AES-256 MACsec (256-bit keys need Network Advantage)',true),ptp:Y('IEEE 1588 on supported models',true),netflow:Y('Flexible NetFlow'),sflow:N(),
 'perpetual-poe':Y(),'fast-poe':Y(),stacking:Y('StackWise-480, up to 8 members'),mlag:MLAG_CAT,nat:L('Network Advantage','Static/dynamic NAT on IOS XE 17.x',true),dhcp:Y()};
export const FS_C9300X:Record<string,FeatureEntry>={...FS_C9300,stacking:Y('StackWise-1T, up to 8 members (mixes with C9300 at 480 Gbps)'),
 ipsec:L('Network Advantage + DNA Advantage','Hardware IPsec (AES-256) up to 100G on C9300X',true)};
export const FS_C9500:Record<string,FeatureEntry>={...FS_C9300,'perpetual-poe':N('No PoE'),'fast-poe':N('No PoE'),dot1x:Y(),
 stacking:N('No front-panel stacking; pair two chassis with StackWise Virtual'),mlag:L('Network Advantage','StackWise Virtual (2 chassis) with Multichassis EtherChannel — not MLAG/vPC')};
const NXOS_LIC='NX-OS Essentials';
export const FS_NXOS:Record<string,FeatureEntry>={...L2BASE,...NO_SEC,cdp:Y(),svi:Y(),static:Y(),rip:L(NXOS_LIC,undefined,true),ospf:L(NXOS_LIC,'Was LAN_ENTERPRISE_SERVICES_PKG'),
 ospfv3:L(NXOS_LIC),eigrp:L(NXOS_LIC),isis:L(NXOS_LIC),bgp:L(NXOS_LIC),vrf:L(NXOS_LIC,'1,000 VRFs shipping (16,000 max)'),pbr:L(NXOS_LIC,undefined,true),
 hsrp:Y('490 HSRP groups'),vrrp:Y(),vxlan:L(NXOS_LIC,'VXLAN BGP EVPN fabric',true),evpn:L(NXOS_LIC,undefined,true),mpls:L('NX-OS Advantage','MPLS / segment routing',true),
 macsec:Y('MACsec on select ports',true),ptp:Y('IEEE 1588 boundary clock'),netflow:Y('NetFlow + streaming telemetry'),sflow:Y(),stacking:N('NX-OS does not stack; use vPC'),
 mlag:Y('vPC (virtual port channel) between two switches'),nat:Y('1,023 NAT entries (hardware)'),'perpetual-poe':N('No PoE'),'fast-poe':N('No PoE'),
 dot1x:Y(),dai:Y(),ipsg:Y()};
export const FS_EOS:Record<string,FeatureEntry>={...L2BASE,...NO_SEC,svi:Y(),static:Y(),rip:Y(undefined,true),ospf:L('EOS Enhanced (E) licence',undefined,true),ospfv3:L('EOS Enhanced (E) licence',undefined,true),
 isis:L('EOS Enhanced (E) licence',undefined,true),bgp:L('EOS Enhanced (E) licence',undefined,true),eigrp:N('Cisco-proprietary; not in EOS'),vrf:Y(),pbr:Y(),hsrp:N('EOS uses VRRP / VARP'),vrrp:Y('VRRP and VARP anycast gateway'),
 vxlan:Y('VXLAN with BGP EVPN'),evpn:L('EOS Enhanced (E) licence',undefined,true),mpls:Y('MPLS on supported platforms',true),macsec:N('Not on this model',),ptp:Y(undefined,true),netflow:Y('IPFIX'),sflow:Y(),
 stacking:N('No stacking; use MLAG'),mlag:Y('MLAG (64 ports per MLAG)'),nat:Y('Line-rate static/dynamic NAT'),cdp:N('LLDP only'),'perpetual-poe':N('No PoE'),'fast-poe':N('No PoE')};
export const FS_JUNOS_EX:Record<string,FeatureEntry>={...L2BASE,...NO_SEC,svi:Y('IRB / RVI'),static:Y(),rip:Y(),ospf:L('Enhanced Feature Licence (EFL)'),ospfv3:L('Enhanced Feature Licence (EFL)'),
 isis:L('Advanced Feature Licence (AFL)'),bgp:L('Advanced Feature Licence (AFL)'),eigrp:N('Cisco-proprietary'),vrf:L('Enhanced Feature Licence (EFL)','Virtual routers',true),pbr:Y('Filter-based forwarding'),
 hsrp:N('Junos uses VRRP'),vrrp:L('Enhanced Feature Licence (EFL)'),vxlan:N(undefined),evpn:N(),mpls:L('Advanced Feature Licence (AFL)',undefined,true),macsec:Y('MACsec on supported ports',true),
 ptp:N(),netflow:N('sFlow only'),sflow:Y(),stacking:Y('Virtual Chassis'),mlag:Y('MC-LAG between two EX4300s (Virtual Chassis is the usual design)',true),cdp:N('LLDP only'),'perpetual-poe':Y(undefined,true),'fast-poe':Y(undefined,true)};
export const FS_AOSCX:Record<string,FeatureEntry>={...L2BASE,...NO_SEC,svi:Y(),static:Y(),rip:N(),ospf:Y('No feature licence on AOS-CX'),ospfv3:Y(),bgp:Y(),isis:N(undefined),eigrp:N('Cisco-proprietary'),
 vrf:Y('256 VRFs'),pbr:Y(),hsrp:N('AOS-CX uses VRRP'),vrrp:Y(),vxlan:Y('VXLAN with BGP EVPN'),evpn:Y(),mpls:N(),macsec:Y('MACsec on supported ports',true),ptp:N(),netflow:Y('IPFIX',true),sflow:Y(),
 stacking:Y('VSF, up to 10 members'),mlag:N('VSX is on CX 6400/8xxx; 6300 uses VSF stacking'),cdp:Y('CDP receive',true),'perpetual-poe':Y(undefined,true),'fast-poe':Y(undefined,true),nat:N()};
export const FS_AOSCX_6100:Record<string,FeatureEntry>={...L2BASE,...NO_SEC,svi:Y('Inter-VLAN routing, static routes only'),static:Y(),rip:N(),ospf:N('CX 6100 is an access switch: static routing only'),ospfv3:N(),bgp:N(),isis:N(),eigrp:N(),
 vrf:N(),pbr:N(),hsrp:N(),vrrp:N(),vxlan:N(),evpn:N(),mpls:N(),macsec:N(),ptp:N(),netflow:N(),sflow:Y(),stacking:N('No VSF stacking on CX 6100'),mlag:N(),cdp:Y(undefined,true),'perpetual-poe':N(undefined),'fast-poe':N()};
export const FS_AOSCX_8325:Record<string,FeatureEntry>={...FS_AOSCX,stacking:N('No stacking; pair with VSX'),mlag:Y('VSX (Virtual Switching Extension) active-active pair'),'perpetual-poe':N('No PoE'),'fast-poe':N('No PoE')};
export const FS_FORTISWITCH:Record<string,FeatureEntry>={...L2BASE,...NO_SEC,svi:Y('Layer 3 static routing',true),static:Y(undefined,true),ospf:N('Layer 2 switch (FortiLink-managed)'),bgp:N(),eigrp:N(),isis:N(),rip:N(),
 vrf:N(),pbr:N(),hsrp:N(),vrrp:N(),vxlan:N(),evpn:N(),mpls:N(),macsec:N(),stacking:N('Managed as one fabric from FortiGate via FortiLink, no stacking'),mlag:N('MCLAG is a FortiSwitch 4xx-and-above feature; 1xx models use FortiLink trunks to the FortiGate'),
 sflow:Y(),netflow:N(),cdp:N(),'perpetual-poe':N(),'fast-poe':N()};
export const FS_UNIFI_SW:Record<string,FeatureEntry>={lldp:Y('LLDP-MED'),lacp:Y(),stp:Y('STP & RSTP'),qos:Y('DSCP'),'port-security':Y('MAC-based port restriction'),'dhcp-snooping':Y(undefined,true),dot1x:Y(undefined,true),
 svi:Y('Inter-VLAN routing (local networks)'),static:Y('Static routing (local networks)'),ospf:N(),bgp:N(),eigrp:N(),rip:N(),isis:N(),vrf:N(),vxlan:N(),mpls:N(),hsrp:N(),vrrp:N(),stacking:N(),mlag:N(),macsec:N(),...NO_SEC};
export const FS_IOSXE_ROUTER:Record<string,FeatureEntry>={lldp:Y(),cdp:Y(),lacp:Y(),qos:Y('8,000 queues'),ipv6:Y(),static:Y(),rip:Y(),ospf:L('Network Essentials',undefined,true),ospfv3:L('Network Essentials',undefined,true),eigrp:L('Network Essentials',undefined,true),
 isis:L('Network Essentials',undefined,true),bgp:L('Network Essentials',undefined,true),vrf:Y(),pbr:Y(),hsrp:Y(),vrrp:Y(),mpls:L('Network Advantage',undefined,true),vxlan:N('Not a campus fabric edge'),evpn:N(),
 nat:Y('1.2M NAT sessions (8 GB)'),ipsec:Y('Above 250 Mb/s aggregate encryption needs the HSECK9 licence'),'ssl-vpn':N('No SSL-VPN head-end'),ips:L('DNA Advantage','Snort IPS (UTD container)',true),
 url:L('DNA Advantage','URL filtering (UTD)',true),appid:Y('NBAR2'),netflow:Y('Flexible NetFlow'),svi:N('Router: use subinterfaces (router-on-a-stick)'),stacking:N(),mlag:N(),dhcp:Y(),stp:N('Routed ports')};
export const FS_JUNOS_MX:Record<string,FeatureEntry>={lldp:Y(),lacp:Y(),qos:Y('Hierarchical QoS'),ipv6:Y(),static:Y(),rip:Y(),ospf:Y(),ospfv3:Y(),isis:Y(),bgp:Y(),vrf:Y('Routing instances / L3VPN'),pbr:Y('Filter-based forwarding'),
 hsrp:N('VRRP'),vrrp:Y(),mpls:Y('MPLS, RSVP, LDP, SR'),vxlan:Y(),evpn:Y(),eigrp:N(),nat:Y('Inline static NAT (one-to-one); NAPT / CGNAT needs a services card',true) /* B5 checker round 1: no CGNAT claim without a card */,ipsec:Y('IPsec on supported line cards or a services card',true) /* model-neutral: MX304 / PTX spread this card (B5 checker round 2) */,netflow:Y('Inline J-Flow / IPFIX'),stacking:N(),mlag:Y('MC-LAG',true),
 ips:N(),appid:N(),url:N(),'ssl-vpn':N(),svi:Y('IRB'),stp:Y()};
export const FS_FTD:Record<string,FeatureEntry>={static:Y(),ospf:Y(),ospfv3:Y(),bgp:Y(),eigrp:Y('Via FlexConfig / 7.x',true),rip:N(undefined),isis:N(),vrf:Y('Virtual routers (FTD 6.6+)',true),pbr:Y(),hsrp:N(),vrrp:N(),
 nat:Y(),ipsec:Y('Site-to-site'),'ssl-vpn':L('Cisco Secure Client (AnyConnect) licence'),ips:L('Threat (IPS) licence'),url:L('URL Filtering licence'),appid:Y('AVC (base)'),netflow:Y('NetFlow Secure Event Logging',true),
 lacp:Y('EtherChannel'),lldp:N(),svi:N(),stacking:N(),mlag:N(),ipv6:Y(),qos:Y('Rate limiting',true),dhcp:Y()};
export const FS_PANOS:Record<string,FeatureEntry>={static:Y(),ospf:Y(),ospfv3:Y(),bgp:Y(),rip:Y(),eigrp:N(),isis:N(),vrf:Y('Virtual routers / VSYS'),pbr:Y(),nat:Y(),ipsec:Y(),'ssl-vpn':L('GlobalProtect subscription','Portal/gateway base; HIP checks, IPv6, mobile need the subscription'),
 ips:L('Threat Prevention subscription'),url:L('Advanced URL Filtering subscription'),appid:Y('App-ID (base)'),lacp:Y('Aggregate Ethernet'),lldp:Y(),hsrp:N(),vrrp:N('HA pair instead'),svi:Y('VLAN interfaces'),stacking:N(),mlag:N(),ipv6:Y(),qos:Y(),dhcp:Y()};
export const FS_FORTIOS:Record<string,FeatureEntry>={static:Y(),ospf:Y(),ospfv3:Y(),bgp:Y(),rip:Y(),isis:Y(),eigrp:N(),vrf:Y('VDOMs and VRFs'),pbr:Y(),nat:Y(),ipsec:Y('2,000 gateway-to-gateway tunnels'),'ssl-vpn':Y('1 Gb/s SSL-VPN'),
 ips:L('FortiGuard IPS service'),url:L('FortiGuard Web Filtering service'),appid:Y('Application Control'),lacp:Y(),lldp:Y(),vrrp:Y(),hsrp:N(),svi:Y('VLAN interfaces'),stacking:N(),mlag:N(),ipv6:Y(),qos:Y(),dhcp:Y(),vxlan:Y()};
export const FS_UNIFI_GW:Record<string,FeatureEntry>={'zone-firewall':Y('Zone-based firewall (Network 9.x)'),wireguard:Y('WireGuard server/client'),static:Y(),ospf:Y(),bgp:Y(),nat:Y(),ipsec:Y('Site-to-site'),'ssl-vpn':Y('OpenVPN / WireGuard / Teleport'),ips:Y('3.5 Gb/s IDS/IPS'),url:Y('Content filtering'),appid:Y('Traffic identification'),
 lacp:Y(),svi:Y('VLAN/subnet segmentation'),dhcp:Y(),qos:Y(),eigrp:N(),isis:N(),rip:N(),vrf:N(),hsrp:N(),vrrp:N(),stacking:N(),mlag:N(),mpls:N()};
export const FS_HOME_ROUTER:Record<string,FeatureEntry>={nat:Y(),dhcp:Y(),static:Y(undefined,true),'ssl-vpn':Y('OpenVPN / PPTP / WireGuard server',true),ipsec:N(),ospf:N(),bgp:N(),eigrp:N(),rip:N(),vrf:N(),hsrp:N(),vrrp:N(),stacking:N(),mlag:N(),lacp:N(),
 ips:N('TP-Link HomeShield basic protection only',),url:Y('Parental controls',true),appid:N(),svi:N(),qos:Y('Device QoS',true),ipv6:Y()};
export const FS_FBOSS:Record<string,FeatureEntry>={bgp:Y('BGP (Meta fabric control plane)'),static:Y(),ecmp:Y('Wide ECMP'),lldp:Y(),lacp:Y(),ipv6:Y('IPv6-first fabric'),ospf:{s:'no',note:'Production Meta fabrics run BGP only (no OSPF)',lab:'The lab planner uses OSPF as a stand-in because the simulator does not compute BGP routes'},eigrp:N(),hsrp:N(),vrrp:N(),stp:N('Routed L3 fabric — no spanning tree'),
 stacking:N(),mlag:N('Routed fabric; no MLAG'),vxlan:N(undefined),mpls:N(undefined),nat:N(),qos:Y(),sflow:Y(undefined,true),svi:{s:'no',note:'Routed point-to-point ports, no SVIs',lab:'Lab boards may use SVIs/ip routing as a stand-in for routed ports'}};
export const FS_ENDPOINT:Record<string,FeatureEntry>={lldp:Y(undefined,true),dot1x:Y('802.1X supplicant',true),ipv6:Y(),dhcp:N('DHCP client')};
export const FS_PHONE:Record<string,FeatureEntry>={lldp:Y('LLDP-MED'),cdp:Y(),dot1x:Y('802.1X supplicant'),qos:Y('802.1p/DSCP voice marking'),ipv6:Y()};
export const FS_AP:Record<string,FeatureEntry>={lldp:Y(),qos:Y('WMM'),dot1x:Y('WPA2/WPA3-Enterprise'),ipv6:Y()};
