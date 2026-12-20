/* CCIE Enterprise Infrastructure v1.1/v1.2 Learning Matrix:
   Maps every single one of the 16 blueprint technologies to its focused single-protocol Guided Exercise
   so learners can master each protocol in isolation before tackling the 23-node full-stack capstone. */

export type CcieTechItem={
 id:string;
 name:string;
 domain:'IGP & Core'|'Overlay & VPN'|'Switching & FHRP'|'Services, QoS & IPv6';
 blurb:string;
 exerciseId:string;
 secondaryExerciseId?:string;
};

export const CCIE_EI_CAPSTONE_ID='ccie-ei-capstone';
export const CCIE_EI_PRESET_ID='ccie-ei';

export const CCIE_EI_TECHNOLOGIES:readonly CcieTechItem[]=[
 {id:'ospf',name:'OSPF (Area 0 & Area 10)',domain:'IGP & Core',blurb:'Single-area & multi-area ABRs, Type-3 range summarization, and cost tuning.',exerciseId:'ospf-multi-area',secondaryExerciseId:'ospf-single-area'},
 {id:'eigrp',name:'EIGRP (AS 100)',domain:'IGP & Core',blurb:'DUAL neighbours, passive access interfaces, and manual /22 route summarization.',exerciseId:'eigrp-summary-variance',secondaryExerciseId:'eigrp-basics'},
 {id:'bgp',name:'BGP (iBGP / eBGP)',domain:'IGP & Core',blurb:'eBGP ISP peering, iBGP Route Reflectors, Local-Preference, and AS-Path prepending.',exerciseId:'bgp-te-rr',secondaryExerciseId:'ebgp-peering'},
 {id:'mpls-l3vpn',name:'MPLS L3VPN',domain:'Overlay & VPN',blurb:'LDP label switching (`mpls ip`), PE VRF RD/RT, and MP-BGP VPNv4.',exerciseId:'vrf-mpls-l3vpn'},
 {id:'vxlan-evpn',name:'VXLAN EVPN',domain:'Overlay & VPN',blurb:'Cisco IOS-XE `interface nve1` (Loopback 2.2.2.0/24, ASN 65000) & Arista leaf-spine EVPN.',exerciseId:'iosxe-vxlan-evpn',secondaryExerciseId:'vxlan-evpn-leaf-spine'},
 {id:'stp-rstp-mst',name:'STP / RSTP / MST',domain:'Switching & FHRP',blurb:'IEEE 802.1s MST regions, per-instance VLAN load balancing, Rapid-PVST+, PortFast & BPDU Guard.',exerciseId:'mst-vlan-loadbalance',secondaryExerciseId:'stp-root-portfast'},
 {id:'lacp',name:'EtherChannel / LACP',domain:'Switching & FHRP',blurb:'IEEE 802.3ad `mode active` LACP port-channel bundling across access/distribution trunks.',exerciseId:'etherchannel-lacp'},
 {id:'hsrp-vrrp',name:'HSRP / VRRP',domain:'Switching & FHRP',blurb:'Preemptive virtual gateway election and interface/SLA object tracking.',exerciseId:'hsrp-tracking'},
 {id:'vrf',name:'VRF',domain:'IGP & Core',blurb:'VRF-Lite multi-tenant RIB/ARP table segmentation (`vrf definition` & `vrf forwarding`).',exerciseId:'vrf-lite-segmentation'},
 {id:'gre',name:'GRE Tunnel',domain:'Overlay & VPN',blurb:'Point-to-point GRE (`tunnel mode gre ip`, 10.255.255.0/30) carrying multicast OSPF Hellos.',exerciseId:'gre-over-ipsec-ospf'},
 {id:'ipsec',name:'IPsec VPN',domain:'Overlay & VPN',blurb:'IKE/ESP AES-256 route-based IPsec VTI, GRE-over-IPsec profiles, and TCP MSS clamping.',exerciseId:'ipsec-gre-vpn',secondaryExerciseId:'gre-over-ipsec-ospf'},
 {id:'nat-pat',name:'NAT / PAT',domain:'Services, QoS & IPv6',blurb:'Inside/outside interface PAT overload translating RFC 1918 LANs to public WAN addresses.',exerciseId:'nat-pat'},
 {id:'qos',name:'QoS',domain:'Services, QoS & IPv6',blurb:'DiffServ MQC `class-map` (DSCP EF), LLQ `priority percent`, `fair-queue`, and `service-policy`.',exerciseId:'qos-voice'},
 {id:'dhcp',name:'DHCP',domain:'Services, QoS & IPv6',blurb:'IOS DHCP pools, excluded gateway ranges, and `ip helper-address` inter-VLAN relay.',exerciseId:'dhcp-relay'},
 {id:'ipv6',name:'IPv6',domain:'Services, QoS & IPv6',blurb:'Dual-stack addressing, SLAAC + stateless DHCPv6, and multi-area OSPFv3 dynamic routing.',exerciseId:'ipv6-ospfv3-dualstack',secondaryExerciseId:'ipv6-slaac'},
 {id:'multicast',name:'Multicast (PIM)',domain:'Services, QoS & IPv6',blurb:'PIM Sparse-Mode (`ip pim sparse-mode`), Rendezvous Point (`rp-address`), and IGMP joins.',exerciseId:'multicast-pim-igmp'},
];

export const CCIE_EI_EXERCISE_IDS=new Set<string>([
 CCIE_EI_CAPSTONE_ID,
 ...CCIE_EI_TECHNOLOGIES.flatMap(t=>t.secondaryExerciseId?[t.exerciseId,t.secondaryExerciseId]:[t.exerciseId]),
]);
