/* Full explained per-device command book (v78): turns any device's vendor-true running config into
   job-grouped sections, each with what it accomplishes, a plain-English explanation per line, and
   a clean pasteable script that executes directly in the live CLI. */
import {ports,type Device} from '../board.ts';
import {runningConfig} from '../cli/ios.ts';
import {junosSet} from '../cli/junos.ts';
import {panosCommitted} from '../cli/firewall.ts';
import {explainCommand} from '../cli/coach.ts';
import {cliName,flavorOf,type Flavor} from '../cli/common.ts';

export type CommandSectionId='identity'|'vlans'|'interfaces'|'gateways'|'tunnels'|'routing'|'security'|'services'|'other';
export type ExplainedLine={cmd:string;explain:string;indent:number};
export type CommandSection={id:CommandSectionId;title:string;accomplishes:string;lines:ExplainedLine[];/** runnable CLI lines for this section alone */script:string[]};
export type DeviceCommandBook={deviceId:string;deviceName:string;flavor:Flavor;/** true for GUI-managed firewalls (e.g. Cisco FTD via FMC/FDM) whose CLI is read-only for data-plane policy */guiManaged?:boolean;/** optional platform caveat shown above sections */note?:string;sections:CommandSection[];/** full runnable config script (or CLISH verify script when guiManaged) */script:string[];/** raw running-config text */raw:string};

const META:Record<CommandSectionId,{title:string;accomplishes:string}>={
 identity:{title:'1. Identity, routing & management',accomplishes:'Names the device, turns on L3 forwarding where needed, and sets management access.'},
 vlans:{title:'2. VLANs & Spanning Tree',accomplishes:'Creates the layer-2 broadcast domains and sets Spanning Tree root priorities to keep loops out.'},
 interfaces:{title:'3. Physical ports, trunks & port-channels',accomplishes:'Sets port roles (access vs. trunk), routed uplinks, LACP bundles, descriptions and link state.'},
 gateways:{title:'4. Loopbacks, SVIs & gateway redundancy',accomplishes:'Gives each VLAN its default gateway IP and pairs switches with HSRP/VRRP so losing one does not drop users.'},
 tunnels:{title:'5. Encrypted tunnels & WAN overlays',accomplishes:'Builds IPsec/GRE tunnels across the provider so remote buildings and data centers talk privately.'},
 routing:{title:'6. Dynamic routing, static routes & NAT',accomplishes:'Learns paths automatically across links (OSPF/BGP), sets default routes, and translates private IPs for the internet.'},
 security:{title:'7. Access lists & firewall rules',accomplishes:'Enforces who may talk to whom—blocking guests or sensitive VLANs from reaching restricted servers.'},
 services:{title:'8. DHCP & device services',accomplishes:'Hands out IP addresses automatically to endpoints and configures console/VTY access.'},
 other:{title:'9. Additional configuration',accomplishes:'Vendor-specific settings and system policies on this device.'},
};
const ORDER:CommandSectionId[]=['identity','vlans','interfaces','gateways','tunnels','routing','security','services','other'];

const NOISE=/^(!|Building configuration|Current configuration|Last configuration|version |service timestamps|(?:no )?service password-encryption|no aaa new-model|ip forward-protocol nd|end$|#)/i;
const iosLike=(f:Flavor)=>f==='ios'||f==='nxos'||f==='eos'||f==='aruba'||f==='iosxr';

/** Wrap raw config-mode lines in the device's real configuration-mode envelope. */
export function wrapConfigScript(flavor:Flavor,lines:readonly string[]):string[]{
 const body=lines.filter(l=>l.trim()&&l.trim()!=='!');
 if(!body.length)return [];
 if(flavor==='ftd')return [...body];
 if(flavor==='ios'||flavor==='eos')return ['enable','configure terminal',...body,'end'];
 if(iosLike(flavor))return ['configure terminal',...body,'end'];
 if(flavor==='junos'||flavor==='panos')return ['configure',...body,'commit','exit'];
 return [...body];
}

/** True when an IOS/EOS/NX-OS interface block only sets defaults (no IP, no trunk, no custom VLAN, no description, no routing/ACL/NAT/channel/shutdown). */
function isBlankInterfaceBlock(block:string[]):boolean{
 if(block.length<=1)return true;
 const head=block[0].trim();
 if(/^interface\s+(Loopback|Vlan|Tunnel|Port-channel|Vxlan|vlan|loopback)/i.test(head))return false;
 const meaningful=block.slice(1).map(l=>l.trim()).filter(l=>l&&l!=='!'&&!/^(no ip address|switchport$|switchport mode access|no shutdown|transceiver\s+\S+)$/i.test(l));
 return meaningful.length===0;
}

/** Classify a top-level config block into a networking job section. */
function classifyBlock(head:string,flavor:Flavor):CommandSectionId{
 const h=head.trim();
 if(flavor==='fortios'){
  if(/^config system (global|admin|dns|ntp)/i.test(h))return 'identity';
  if(/^config system (interface|sdwan|zone)/i.test(h))return 'interfaces';
  if(/^config vpn /i.test(h))return 'tunnels';
  if(/^config router /i.test(h))return 'routing';
  if(/^config firewall /i.test(h))return 'security';
  if(/^config system dhcp/i.test(h))return 'services';
  return 'other';
 }
 if(flavor==='junos'){
  if(/^set system /i.test(h))return 'identity';
  if(/^set vlans |^set protocols (rstp|mstp|vstp)/i.test(h))return 'vlans';
  if(/^set interfaces (irb|lo0)/i.test(h))return 'gateways';
  if(/^set interfaces (gr-|st0)/i.test(h))return 'tunnels';
  if(/^set interfaces /i.test(h))return 'interfaces';
  if(/^set (protocols (ospf|bgp|isis|static|evpn)|routing-options)/i.test(h))return 'routing';
  if(/^set (firewall|security) /i.test(h))return 'security';
  return 'other';
 }
 if(flavor==='panos'){
  if(/^set deviceconfig /i.test(h))return 'identity';
  if(/^set network interface tunnel/i.test(h))return 'tunnels';
  if(/^set network interface /i.test(h))return 'interfaces';
  if(/^set network virtual-router /i.test(h))return 'routing';
  if(/^set (rulebase|zone|address|service) /i.test(h))return 'security';
  return 'other';
 }
 if(/^interface\s+(Loopback|loopback|Vlan|vlan)\b/i.test(h))return 'gateways';
 if(/^interface\s+(Tunnel|Vxlan)|^crypto\s+/i.test(h))return 'tunnels';
 if(/^interface\s+/i.test(h))return 'interfaces';
 if(/^(vlan\s+\d+|spanning-tree\b)/i.test(h))return 'vlans';
 if(/^(router\s+|ip route\b|ipv6 route\b|ip nat\b|ip prefix-list|route-map|ip sla\b|track\s+\d+)/i.test(h))return 'routing';
 if(/^(ip access-list|access-list|ipv6 access-list|zone-pair|class-map|policy-map)/i.test(h))return 'security';
 if(/^(ip dhcp|line\s+(con|vty)|ip ssh|ip http|management\s+)/i.test(h))return 'services';
 if(/^(hostname|ip routing|ipv6 unicast-routing|ip default-gateway|enable |username |ip domain|dns domain|no ip domain|ip name-server|ip host |feature |vrf |ntp |logging |snmp-|lldp |cdp |no lldp|no cdp)/i.test(h))return 'identity';
 return 'other';
}

/** Context-aware plain-English explanation of one configuration line (covers sub-mode lines cleanly). */
export function explainConfigLine(d:Device,rawLine:string,parentHeader=''):string{
 const t=rawLine.trim(),p=parentHeader.trim();
 let m:RegExpMatchArray|null;
 // IOS / EOS / NX-OS / Aruba / FTD-diag
 if((m=t.match(/^hostname\s+(\S+)/i)))return `Sets this device's name to ${m[1]} so prompts, logs and neighbour tables identify it.`;
 if(/^ip routing$/i.test(t))return 'Turns on Layer-3 IPv4 routing so this switch can forward packets between VLANs and routed links.';
 if(/^ipv6 unicast-routing$/i.test(t))return 'Enables IPv6 forwarding between interfaces.';
 if((m=t.match(/^ip default-gateway\s+(\S+)/i)))return `Points management traffic at default gateway ${m[1]} so admins can reach this switch from other subnets.`;
 if(/^enable secret\b/i.test(t))return 'Protects privileged EXEC (#) mode with a hashed password.';
 if(/^enable password\b/i.test(t))return 'Sets a password for entering privileged EXEC (#) mode.';
 if((m=t.match(/^username\s+(\S+)\s+privilege\s+(\d+)/i)))return `Creates local login account "${m[1]}" at privilege level ${m[2]}.`;
 if((m=t.match(/^(?:ip domain[- ]name|dns domain)\s+(\S+)/i)))return `Sets the DNS domain to ${m[1]} (required before generating SSH keys).`;
 if((m=t.match(/^crypto key generate rsa modulus\s+(\d+)/i)))return `Generates a ${m[1]}-bit RSA host key so SSH v2 can actually accept encrypted logins.`;
 if(/^no ip domain[- ]lookup$/i.test(t))return 'Stops mistyped console commands from pausing while trying DNS lookups.';
 if((m=t.match(/^feature\s+(\S+)/i)))return `Turns on the NX-OS "${m[1]}" protocol module.`;
 if((m=t.match(/^spanning-tree mode\s+(\S+)/i)))return `Runs ${m[1].toUpperCase()} Spanning Tree to prevent switching loops with fast failover.`;
 if((m=t.match(/^spanning-tree\s+(?:vlan(?:-id)?)\s+(\S+)\s+priority\s+(\d+)/i)))return `Sets Spanning Tree priority ${m[2]} for VLAN(s) ${m[1]} (lower priority wins the root bridge role).`;
 if(/^spanning-tree extend system-id$/i.test(t))return 'Encodes each VLAN ID inside the Spanning Tree bridge ID (standard on modern switches).';
 if((m=t.match(/^vlan\s+(\d+)$/i)))return /^router bgp/i.test(p)?`Configures EVPN MAC-VRF settings for VLAN ${m[1]} inside BGP.`:`Creates Layer-2 VLAN ${m[1]} in the switch's VLAN database.`;
 if((m=t.match(/^name\s+(\S.*)$/i))&&/^vlan\s+/i.test(p))return `Labels this VLAN "${m[1]}" so engineers know which department or role it serves.`;
 if((m=t.match(/^interface\s+(Loopback|loopback)(\S+)/i)))return `Configures virtual Loopback${m[2]}—an always-up address used for router-IDs and management.`;
 if((m=t.match(/^interface\s+(Vlan|vlan)(\d+)/i)))return `Configures the Layer-3 Switched Virtual Interface (SVI) that acts as gateway for VLAN ${m[2]}.`;
 if((m=t.match(/^interface\s+(Tunnel\S+)/i)))return `Configures virtual ${m[1]} to carry routed traffic across an encrypted WAN overlay.`;
 if((m=t.match(/^interface\s+(Vxlan\S+)/i)))return `Configures VXLAN tunnel endpoint interface ${m[1]} for data-center Layer-2/3 overlay traffic.`;
 if((m=t.match(/^interface\s+(Port-channel\S+)/i)))return `Configures logical aggregate ${m[1]} that bundles member uplinks together.`;
 if((m=t.match(/^interface\s+(\S+)/i)))return `Enters interface configuration for port ${m[1]}.`;
 if((m=t.match(/^description\s+(.+)$/i)))return `Documents what is connected here: "${m[1]}".`;
 if(/^no switchport$/i.test(t))return 'Turns this switch port into a routed Layer-3 link instead of a Layer-2 switchport.';
 if(/^switchport$/i.test(t))return 'Sets this port as a Layer-2 switchport.';
 if(/^switchport mode trunk$/i.test(t))return 'Configures an 802.1Q trunk to carry tagged traffic for multiple VLANs between switches or APs.';
 if(/^switchport mode access$/i.test(t))return 'Locks this port to a single untagged VLAN for an endpoint or server.';
 if(/^switchport nonegotiate$/i.test(t))return 'Disables Dynamic Trunking Protocol (DTP) frames so the trunk mode stays fixed.';
 if((m=t.match(/^switchport access vlan\s+(\d+)/i)))return `Places devices plugged into this port on VLAN ${m[1]}.`;
 if((m=t.match(/^switchport voice vlan\s+(\d+)/i)))return `Tags IP desk-phone traffic on VLAN ${m[1]} while keeping a PC behind it on the data VLAN.`;
 if((m=t.match(/^switchport trunk allowed vlan\s+(.+)/i)))return `Permits only VLANs ${m[1]} across this trunk link.`;
 if((m=t.match(/^switchport trunk native vlan\s+(\d+)/i)))return `Sets untagged native VLAN ${m[1]} on this trunk (e.g., AP management).`;
 if((m=t.match(/^channel-group\s+(\d+)\s+mode\s+(\S+)/i)))return `Bundles this port into Port-channel ${m[1]} using ${m[2]==='active'?'LACP active negotiation':m[2]}.`;
 if((m=t.match(/^ip address\s+(\S+)(?:\s+(\S+))?/i)))return m[2]?`Assigns IPv4 address ${m[1]} with mask ${m[2]} to this interface.`:`Assigns IPv4 address ${m[1]} to this interface.`;
 if(/^no ip address$/i.test(t))return 'Leaves this interface without an IPv4 address.';
 if((m=t.match(/^standby\s+(\d+)\s+ip\s+(\S+)/i)))return `Joins HSRP group ${m[1]} sharing virtual gateway IP ${m[2]} with the twin switch.`;
 if((m=t.match(/^standby\s+(\d+)\s+priority\s+(\d+)/i)))return `Sets HSRP priority ${m[2]} (default 100)—higher priority becomes the active gateway.`;
 if((m=t.match(/^standby\s+(\d+)\s+preempt/i)))return `Lets this switch reclaim the active HSRP gateway role automatically once it recovers.`;
 if((m=t.match(/^standby\s+(\d+)\s+track\s+(.+)/i)))return `Lowers HSRP priority if tracked uplink/object "${m[2]}" fails so the backup takes over.`;
 if((m=t.match(/^vrrp\s+(\d+)\s+ip\s+(\S+)/i)))return `Joins VRRP group ${m[1]} sharing virtual gateway IP ${m[2]}.`;
 if((m=t.match(/^vrrp\s+(\d+)\s+priority\s+(\d+)/i)))return `Sets VRRP priority ${m[2]}—higher priority becomes the active gateway.`;
 if((m=t.match(/^ip nat\s+(inside|outside)/i)))return `Marks this interface on the ${m[1]} side of Network Address Translation (NAT).`;
 if((m=t.match(/^ip access-group\s+(\S+)\s+(in|out)/i)))return `Applies access list ${m[1]} to filter traffic moving ${m[2]==='in'?'into':'out of'} this interface.`;
 if((m=t.match(/^ip ospf cost\s+(\d+)/i)))return `Sets OSPF link cost to ${m[1]} (higher cost makes this link a backup path).`;
 if((m=t.match(/^ip ospf\s+(\d+)\s+area\s+(\S+)/i)))return `Enables OSPF process ${m[1]} directly on this interface in area ${m[2]}.`;
 if((m=t.match(/^ip helper-address\s+(\S+)/i)))return `Relays DHCP broadcasts from this VLAN to central DHCP server ${m[1]}.`;
 if(/^spanning-tree portfast/i.test(t))return 'Brings this access port up immediately without waiting through Spanning Tree listening/learning.';
 if(/^spanning-tree bpduguard/i.test(t))return 'Protects this access port by shutting it down if an unauthorized switch sends BPDUs.';
 if(/^shutdown$/i.test(t))return 'Administratively disables this interface.';
 if(/^no shutdown$/i.test(t))return 'Brings this interface up administratively.';
 if((m=t.match(/^vxlan source-interface\s+(\S+)/i)))return `Uses ${m[1]} as the VTEP source address for VXLAN encapsulated packets.`;
 if((m=t.match(/^vxlan udp-port\s+(\d+)/i)))return `Uses standard UDP port ${m[1]} for VXLAN encapsulation.`;
 if((m=t.match(/^vxlan vlan\s+(\d+)\s+vni\s+(\d+)/i)))return `Maps local VLAN ${m[1]} onto VXLAN Network Identifier (VNI) ${m[2]}.`;
 if((m=t.match(/^vxlan flood vtep\s+(.+)/i)))return `Replicates broadcast/unknown traffic to remote VTEP peer(s) ${m[1]}.`;
 if((m=t.match(/^tunnel source\s+(\S+)/i)))return `Anchors outer tunnel packets to local interface or public IP ${m[1]}.`;
 if((m=t.match(/^tunnel destination\s+(\S+)/i)))return `Sends encrypted outer tunnel packets to remote peer ${m[1]}.`;
 if((m=t.match(/^tunnel mode\s+(.+)/i)))return `Encapsulates inner traffic using ${m[1]}.`;
 if((m=t.match(/^tunnel protection ipsec profile\s+(\S+)/i)))return `Encrypts all packets over this tunnel using IPsec profile ${m[1]}.`;
 if((m=t.match(/^ip tcp adjust-mss\s+(\d+)/i)))return `Clamps TCP maximum segment size to ${m[1]} bytes so encrypted packets do not fragment or black-hole.`;
 if((m=t.match(/^ip mtu\s+(\d+)/i)))return `Sets IP MTU to ${m[1]} bytes on this interface to leave headroom for tunnel headers.`;
 if((m=t.match(/^crypto isakmp policy\s+(\d+)/i)))return `Defines IKE Phase-1 negotiation policy ${m[1]} for authenticating and keying IPsec peers.`;
 if((m=t.match(/^encryption\s+(.+)/i))&&/^crypto isakmp/i.test(p))return `Uses ${m[1].toUpperCase()} encryption to protect IKE Phase-1 negotiation.`;
 if((m=t.match(/^hash\s+(\S+)/i))&&/^crypto isakmp/i.test(p))return `Verifies IKE Phase-1 message integrity with ${m[1].toUpperCase()}.`;
 if(/^authentication pre-share$/i.test(t))return 'Authenticates the remote VPN peer with a pre-shared key.';
 if((m=t.match(/^group\s+(\d+)/i))&&/^crypto isakmp/i.test(p))return `Uses Diffie-Hellman group ${m[1]} for key exchange.`;
 if((m=t.match(/^crypto isakmp key\s+\S+\s+address\s+(\S+)/i)))return `Sets the shared IPsec authentication key for remote peer ${m[1]}.`;
 if((m=t.match(/^crypto ipsec transform-set\s+(\S+)/i)))return `Defines encryption and integrity algorithms for IPsec Phase-2 traffic (${m[1]}).`;
 if((m=t.match(/^mode\s+(tunnel|transport)/i))&&/^crypto ipsec/i.test(p))return `Encapsulates the entire IP packet in IPsec ${m[1]} mode.`;
 if((m=t.match(/^crypto ipsec profile\s+(\S+)/i)))return `Packages the IPsec transform-set into reusable profile ${m[1]} for tunnel interfaces.`;
 if((m=t.match(/^set transform-set\s+(\S+)/i)))return `Binds IPsec transform-set ${m[1]} to this profile.`;
 if((m=t.match(/^set pfs\s+(\S+)/i)))return `Enables Perfect Forward Secrecy (${m[1]}) so each Phase-2 rekey derives fresh key material.`;
 if((m=t.match(/^router ospf\s+(\d+)/i)))return `Starts OSPF dynamic routing process ${m[1]}.`;
 if((m=t.match(/^(?:bgp\s+)?router-id\s+(\S+)/i)))return `Sets unique routing protocol identifier ${m[1]} so neighbours identify this device cleanly.`;
 if((m=t.match(/^network\s+(\S+)\s+(\S+)\s+area\s+(\S+)/i)))return `Advertises subnets matching ${m[1]} (wildcard ${m[2]}) in OSPF area ${m[3]} and forms adjacencies there.`;
 if((m=t.match(/^passive-interface\s+(\S+)/i)))return `Advertises ${m[1]}'s subnet in OSPF without sending routing hellos toward end users.`;
 if(/^default-information originate/i.test(t))return 'Advertises a default route (0.0.0.0/0) into OSPF so internal switches find the internet through this router.';
 if((m=t.match(/^router bgp\s+(\d+)/i)))return `Starts BGP routing in Autonomous System ${m[1]}.`;
 if((m=t.match(/^neighbor\s+(\S+)\s+remote-as\s+(\d+)/i)))return `Peers over BGP with neighbour ${m[1]} in AS ${m[2]}.`;
 if((m=t.match(/^neighbor\s+(\S+)\s+activate/i)))return `Activates BGP neighbour ${m[1]} inside this address-family.`;
 if((m=t.match(/^address-family\s+(.+)/i)))return `Enters BGP address-family "${m[1]}" to advertise those routes.`;
 if((m=t.match(/^rd\s+(\S+)/i)))return `Assigns Route Distinguisher ${m[1]} to keep this tenant/VLAN's EVPN routes unique.`;
 if((m=t.match(/^route-target\s+(.+)/i)))return `Tags EVPN routes with route-target "${m[1]}" so matching leaves import them.`;
 if((m=t.match(/^ip route\s+0\.0\.0\.0\s+0\.0\.0\.0\s+(\S+)(.*)$/i)))return `Sends all unknown/internet-bound traffic to next-hop ${m[1]}${m[2].trim()?` (${m[2].trim()})`:''}.`;
 if((m=t.match(/^ip route\s+(\S+)\s+(\S+)\s+(\S+)(.*)$/i)))return `Adds a static route for ${m[1]} ${m[2]} via ${m[3]}${m[4].trim()?` (${m[4].trim()})`:''}.`;
 if((m=t.match(/^ip nat inside source list\s+(\S+)\s+interface\s+(\S+)\s+overload/i)))return `Translates private hosts matched by ACL ${m[1]} onto ${m[2]}'s public IP (PAT/NAT overload).`;
 if((m=t.match(/^ip sla\s+(\d+)$/i)))return `Defines active reachability probe IP SLA ${m[1]} to monitor WAN link health.`;
 if((m=t.match(/^icmp-echo\s+(\S+)/i)))return `Pings ${m[1]} continuously to verify this uplink is actually passing traffic.`;
 if((m=t.match(/^frequency\s+(\d+)/i))&&/^ip sla/i.test(p))return `Runs the health probe every ${m[1]} seconds.`;
 if((m=t.match(/^ip sla schedule\s+(\d+)/i)))return `Starts IP SLA probe ${m[1]} immediately and keeps it running continuously.`;
 if((m=t.match(/^track\s+(\d+)\s+ip sla\s+(\d+)/i)))return `Creates tracked object ${m[1]} tied to IP SLA ${m[2]} so static routes fail over automatically if the probe drops.`;
 if((m=t.match(/^ip access-list\s+(extended|standard)\s+(\S+)/i)))return `Creates ${m[1]} IPv4 access list "${m[2]}" (evaluated top-to-bottom; unmatched traffic is denied).`;
 if((m=t.match(/^(?:\d+\s+)?(permit|deny)\s+(\S+)(?:\s+(.+))?$/i))){const verb=/^deny$/i.test(m[1])?'Denies':'Permits';return m[3]?`${verb} ${m[2].toUpperCase()} traffic matching "${m[3]}".`:`${verb} traffic from ${m[2]}.`;}
 if((m=t.match(/^ip dhcp excluded-address\s+(.+)/i)))return `Reserves static/gateway address range ${m[1]} so DHCP never hands it out.`;
 if((m=t.match(/^ip dhcp pool\s+(\S+)/i)))return `Creates DHCP scope "${m[1]}" to hand out leases automatically.`;
 if((m=t.match(/^network\s+(\S+)\s+(\S+)$/i))&&/^ip dhcp pool/i.test(p))return `Hands out addresses from subnet ${m[1]} (mask ${m[2]}).`;
 if((m=t.match(/^default-router\s+(\S+)/i)))return `Tells DHCP clients to use ${m[1]} as their default gateway.`;
 if((m=t.match(/^dns-server\s+(.+)/i)))return `Gives DHCP clients DNS server ${m[1]}.`;
 if((m=t.match(/^line\s+(vty|con)\s+(.+)/i)))return `Configures ${m[1]==='vty'?'remote SSH/Telnet':'local console'} access lines ${m[2]}.`;
 if((m=t.match(/^management\s+(\S+)/i)))return `Configures management ${m[1].toUpperCase()} access rules on this switch.`;
 if((m=t.match(/^transport input\s+(.+)/i)))return `Restricts remote logins on these lines to ${m[1]}.`;
 if(/^login local$/i.test(t))return 'Requires a locally configured username and password to log in.';
 if(/^login$/i.test(t))return 'Enables login authentication on these terminal lines.';
 if((m=t.match(/^stopbits\s+(\d+)/i)))return `Sets serial console framing to ${m[1]} stop bit${m[1]==='1'?'':'s'}.`;
 if((m=t.match(/^vrf\s+(?:definition|instance|context)\s+(\S+)/i)))return `Creates Virtual Routing and Forwarding (VRF) table "${m[1]}" to isolate its routes.`;
 if((m=t.match(/^(?:ip )?vrf\s+(?:forwarding|member)\s+(\S+)/i)))return `Binds this interface into VRF "${m[1]}".`;
 if(/^mpls ip$/i.test(t))return 'Turns on MPLS label switching on this routed link.';
 if((m=t.match(/^mpls ldp router-id\s+(\S+)/i)))return `Uses ${m[1]} as the stable MPLS LDP router-ID.`;
 if((m=t.match(/^ipv6 address\s+(\S+)/i)))return `Assigns IPv6 address ${m[1]} to this interface.`;
 if((m=t.match(/^ip pim\s+(.+)/i)))return `Enables PIM multicast routing (${m[1]}) on this interface.`;
 if((m=t.match(/^ntp server\s+(\S+)/i)))return `Synchronizes the device clock with NTP time server ${m[1]}.`;
 if((m=t.match(/^logging\s+(?:host|server)\s+(\S+)/i)))return `Ships system logs (syslog) to collector ${m[1]}.`;
 if((m=t.match(/^snmp-server community\s+(\S+)\s+(\S+)/i)))return `Configures SNMP community "${m[1]}" with ${m[2].toUpperCase()} access for monitoring.`;
 if(/^aaa new-model$/i.test(t))return 'Enables AAA (Authentication, Authorization, Accounting) framework.';
 if(/^dot1x system-auth-control$/i.test(t))return 'Turns on 802.1X network access control globally on the switch.';
 if((m=t.match(/^radius server\s+(\S+)/i)))return `Defines RADIUS authentication server "${m[1]}".`;
 if((m=t.match(/^switchport trunk encapsulation\s+(\S+)/i)))return `Uses ${m[1].toUpperCase()} VLAN tagging on this trunk port.`;
 if(/^exit-address-family$/i.test(t))return 'Leaves the current address-family sub-mode.';
 if(/^exit$/i.test(t))return 'Returns up one configuration sub-mode level.';
 // Junos `set …`
 if((m=t.match(/^set system host-name\s+(\S+)/i)))return `Sets this Junos device's hostname to ${m[1]}.`;
 if((m=t.match(/^set system domain-name\s+(\S+)/i)))return `Sets the Junos DNS domain name to ${m[1]}.`;
 if(/^set system services ssh$/i.test(t))return 'Enables SSH v2 remote management on this Junos device.';
 if((m=t.match(/^set system login user\s+(\S+)\s+class\s+(\S+)/i)))return `Creates local Junos login account "${m[1]}" with "${m[2]}" privileges.`;
 if((m=t.match(/^set interfaces\s+(\S+)\s+unit\s+\S+\s+family inet address\s+(\S+)/i)))return `Assigns IPv4 address ${m[2]} to Junos interface ${m[1]}.`;
 if((m=t.match(/^set interfaces\s+(\S+)\s+description\s+(.+)/i)))return `Labels Junos interface ${m[1]} with description ${m[2]}.`;
 if((m=t.match(/^set routing-options router-id\s+(\S+)/i)))return `Sets unique Junos routing router-ID ${m[1]}.`;
 if((m=t.match(/^set routing-options static route\s+(\S+)\s+next-hop\s+(\S+)/i)))return `Routes ${m[1]} via next-hop ${m[2]} in Junos.`;
 if((m=t.match(/^set protocols (ospf|bgp|isis|rstp|mstp|vstp)\s+(.+)/i)))return `Configures Junos ${m[1].toUpperCase()} setting: ${m[2]}.`;
 if((m=t.match(/^set vlans\s+(\S+)\s+vlan-id\s+(\d+)/i)))return `Creates Junos VLAN "${m[1]}" with 802.1Q tag ${m[2]}.`;
 if((m=t.match(/^set security zones security-zone\s+(\S+)\s+interfaces\s+(\S+)/i)))return `Assigns interface ${m[2]} to Junos security zone "${m[1]}".`;
 // FortiOS `config / edit / set / next / end`
 if((m=t.match(/^config\s+(.+)/i)))return `Opens FortiOS "${m[1]}" configuration table.`;
 if((m=t.match(/^edit\s+(.+)/i)))return `Selects or creates FortiOS entry ${m[1]} inside this table.`;
 if(/^next$/i.test(t))return 'Saves this FortiOS entry and returns to the enclosing table.';
 if(/^end$/i.test(t))return 'Commits and exits this FortiOS configuration block.';
 if((m=t.match(/^set hostname\s+"?([^"]+)"?/i)))return `Sets this FortiGate's hostname to ${m[1]}.`;
 if((m=t.match(/^set ip\s+(\S+)\s+(\S+)/i)))return `Assigns IPv4 address ${m[1]} (mask ${m[2]}) to this FortiGate interface.`;
 if((m=t.match(/^set allowaccess\s+(.+)/i)))return `Permits management protocols (${m[1]}) on this FortiGate interface.`;
 if((m=t.match(/^set (srcintf|dstintf)\s+(.+)/i)))return `Matches traffic ${m[1]==='srcintf'?'arriving from':'leaving via'} interface(s) ${m[2]}.`;
 if((m=t.match(/^set (srcaddr|dstaddr)\s+(.+)/i)))return `Matches ${m[1]==='srcaddr'?'source':'destination'} address object(s) ${m[2]}.`;
 if((m=t.match(/^set action\s+(\S+)/i)))return `Sets firewall policy verdict to "${m[1]}".`;
 if((m=t.match(/^set nat\s+(enable|disable)/i)))return `${m[1]==='enable'?'Enables':'Disables'} outbound source NAT on traffic matching this policy.`;
 if((m=t.match(/^set gateway\s+(\S+)/i)))return `Forwards matching traffic to next-hop gateway ${m[1]}.`;
 if((m=t.match(/^set dst\s+(\S+)\s+(\S+)/i)))return `Matches destination prefix ${m[1]} (mask ${m[2]}).`;
 if((m=t.match(/^set remote-gw\s+(\S+)/i)))return `Sets remote IPsec VPN gateway peer to ${m[1]}.`;
 if((m=t.match(/^set psksecret\s+/i)))return 'Sets the pre-shared key used to authenticate this IPsec tunnel.';
 if((m=t.match(/^set schedule\s+(.+)/i)))return `Applies this rule during schedule ${m[1]}.`;
 if((m=t.match(/^set service\s+(.+)/i)))return `Matches TCP/UDP service(s) ${m[1]}.`;
 if((m=t.match(/^set description\s+(.+)/i)))return `Documents this entry as ${m[1]}.`;
 if((m=t.match(/^set name\s+(.+)/i)))return `Names this FortiOS rule or object ${m[1]}.`;
 if((m=t.match(/^set accprofile\s+(.+)/i)))return `Assigns admin permission profile ${m[1]}.`;
 if((m=t.match(/^set password\s+/i)))return 'Sets the encrypted password for this account.';
 if((m=t.match(/^set trusthost\d+\s+(.+)/i)))return `Restricts admin login to trusted subnet ${m[1]}.`;
 if((m=t.match(/^set (?:interface|proposal|dhgrp|subnet)\s+(.+)/i)))return `Sets FortiOS parameter "${t}".`;
 // PAN-OS `set …`
 if((m=t.match(/^set deviceconfig system hostname\s+(\S+)/i)))return `Sets this Palo Alto firewall's hostname to ${m[1]}.`;
 if((m=t.match(/^set network interface\s+\S+\s+(\S+)\s+.*ip\s+(\S+)/i)))return `Assigns IPv4 address ${m[2]} to PAN-OS interface ${m[1]}.`;
 if((m=t.match(/^set zone\s+(\S+)\s+network layer3\s+(.+)/i)))return `Places interface(s) ${m[2]} into PAN-OS Layer-3 security zone "${m[1]}".`;
 if((m=t.match(/^set rulebase security rules\s+(\S+)\s+(.+)/i)))return `Defines PAN-OS security policy rule "${m[1]}": ${m[2]}.`;
 if((m=t.match(/^set rulebase nat rules\s+(\S+)\s+(.+)/i)))return `Defines PAN-OS NAT rule "${m[1]}": ${m[2]}.`;
 if((m=t.match(/^set network virtual-router\s+\S+\s+routing-table ip static-route\s+(\S+)\s+(.+)/i)))return `Adds PAN-OS static route "${m[1]}": ${m[2]}.`;
 if((m=t.match(/^set address\s+(\S+)\s+ip-netmask\s+(\S+)/i)))return `Creates PAN-OS address object "${m[1]}" for ${m[2]}.`;
 // Fall back to the CLI coach when it recognises the command cleanly
 try{
  const c=explainCommand(d,t);
  if(c&&!/is not a command this/i.test(c))return c;
 }catch{/* ignore */}
 return p?`Sets "${t}" under ${p}.`:`Applies "${t}" on this device.`;
}

/** Build an accurate, zero-error book for Cisco FTD (Firepower Threat Defense):
    real FTD data-plane interfaces, OSPF & ACLs are configured in FMC/FDM (Configure tab), while CLISH is used to verify. */
function buildFtdBook(d:Device):DeviceCommandBook{
 const n=d.net??{};
 const sections:CommandSection[]=[];
 const fdmLines:ExplainedLine[]=[];
 for(const p of ports(d)){
  const c=n.ifaces?.[p];if(!c?.ip)continue;
  const nm=cliName(d,p);
  fdmLines.push({cmd:`Device ▸ Interfaces ▸ ${nm} → ${c.ip} / ${c.mask}${c.description?` (${c.description})`:''}`,indent:0,explain:`Configure IPv4 address ${c.ip} on ${nm} in FDM (the Configure tab in this lab).`});
  if(c.aclIn)fdmLines.push({cmd:`Policies ▸ Access Control ▸ Apply "${c.aclIn}" inbound on ${nm}`,indent:1,explain:`Bind access rule "${c.aclIn}" to filter inbound traffic on ${nm}.`});
 }
 if(n.loopbacks?.['0']?.ip)fdmLines.push({cmd:`Device ▸ Routing ▸ Loopback0 → ${n.loopbacks['0'].ip}/32`,indent:0,explain:'Give the firewall a stable Loopback0 address for OSPF router-ID and management.'});
 if(n.ospf)fdmLines.push({cmd:`Device ▸ Routing ▸ OSPF process ${n.ospf.pid??1} (router-id ${n.ospf.routerId??'auto'})`,indent:0,explain:'Enable OSPF so this firewall exchanges routes with the edge router.'});
 for(const r of n.routes??[])fdmLines.push({cmd:`Device ▸ Routing ▸ Static Route ${r.prefix} ${r.mask} via ${r.nextHop}`,indent:0,explain:`Forward ${r.prefix} via next-hop ${r.nextHop}.`});
 if(n.nat?.overload)fdmLines.push({cmd:`Policies ▸ NAT ▸ Dynamic PAT outbound on ${cliName(d,n.nat.overload.iface)}`,indent:0,explain:'Translate internal private addresses onto the outside interface public IP.'});
 for(const [aclName,acl] of Object.entries(n.acls??{})){
  if(aclName==='NAT'||/^ZONE-|^NAT-ZONE$/.test(aclName))continue;
  for(const r of acl.rules)fdmLines.push({cmd:`Policies ▸ Access Control ▸ ${aclName}: ${r.action.toUpperCase()} ${r.proto??'ip'} ${r.src??'any'} → ${r.dst??'any'}${r.dport?` port ${r.dport}`:''}`,indent:1,explain:`${r.action==='deny'?'Denies':'Permits'} ${(r.proto??'ip').toUpperCase()} traffic matching this rule.`});
 }
 if(fdmLines.length){
  sections.push({
   id:'interfaces',title:'1. Configure in FDM / FMC (Configure tab)',
   accomplishes:'Cisco Firepower Threat Defense (FTD) configures interfaces, routing, NAT and access rules in FMC/FDM—its CLISH console is read-only for data-plane policy.',
   lines:fdmLines,script:[],
  });
 }
 const verifyCmds:[string,string][]=[
  ['show interface ip brief','Checks that every configured FTD interface has the right IP and is up.'],
  ['show route','Confirms OSPF and static routes are installed in the LINA routing table.'],
  ['show access-control-config','Inspects the active Access Control Policy rules enforced by the firewall.'],
  ...(n.nat?.overload?[['show nat','Verifies outbound dynamic PAT / NAT translation rules.'] as [string,string]]:[]),
  ['show running-config','Displays the read-only LINA running configuration rendered from policy.'],
 ];
 const vScript=verifyCmds.map(([c])=>c);
 sections.push({
  id:'services',title:'2. Verify in FTD CLISH console',
  accomplishes:'Real Cisco FTD CLISH verification commands to confirm interfaces, routing and policies after configuring in FDM.',
  lines:verifyCmds.map(([cmd,explain])=>({cmd,explain,indent:0})),
  script:vScript,
 });
 return {
  deviceId:d.id,deviceName:d.name,flavor:'ftd',guiManaged:true,
  note:'Cisco Firepower Threat Defense (FTD) is configured from FMC / FDM (open the Configure tab in Network Atlas). Its CLISH console is read-only for data-plane policy — use the CLISH verify commands below to confirm your setup.',
  sections,script:vScript,raw:vScript.join('\n'),
 };
}

/** Emit runnable lines for an IOS/EOS/NX-OS block without ever popping out of global config mode. */
function iosBlockToScript(block:string[],flavor:Flavor):string[]{
 const head=block[0].trim();
 const out:string[]=[head];
 let inBgpVlan=false,inArubaVrrp=false;
 for(let i=1;i<block.length;i++){
  const cmd=block[i].trim();
  if(/^router bgp\b/i.test(head)&&flavor==='eos'){
   if(/^vlan\s+\d+$/i.test(cmd)){if(inBgpVlan)out.push('exit');inBgpVlan=true;out.push(` ${cmd}`);continue;}
   if(inBgpVlan&&!/^(rd |route-target |redistribute )/i.test(cmd)){out.push('exit');inBgpVlan=false;}
  }
  if(/^interface vlan\b/i.test(head)&&flavor==='aruba'){
   if(/^vrrp \d+ address-family ipv4$/i.test(cmd)){if(inArubaVrrp)out.push('exit');inArubaVrrp=true;out.push(` ${cmd}`);continue;}
   if(inArubaVrrp&&!/^(address |priority |no preempt|preempt|timers |version |shutdown|no shutdown)/i.test(cmd)){out.push('exit');inArubaVrrp=false;}
  }
  out.push(` ${cmd}`);
 }
 if(inBgpVlan||inArubaVrrp)out.push('exit');
 const last=out[out.length-1]?.trim().toLowerCase()??'';
 // Single-line sub-mode openers (e.g. `vrf instance MGMT` on EOS, `vrf context management` on NX-OS) still enter a sub-mode and need `exit`
 const opensSubMode=/^(vrf (instance|context|definition)|interface |router |vlan \d|ip access-list |ip dhcp pool |line |crypto (isakmp policy|ipsec (transform-set|profile))|management |ip sla \d)/i.test(head);
 if((block.length>1||opensSubMode)&&last!=='exit')out.push('exit');
 return out;
}

const CLOUD_MANAGED=new Set<Flavor>(['meraki','unifi','webui']);

/** Build the grouped, plain-English command book for a device (live or target). */
export function deviceCommandBook(d:Device,opts:{includeUnused?:boolean}={}):DeviceCommandBook{
 const flavor=flavorOf(d);
 if(flavor==='ftd')return buildFtdBook(d);
 if(CLOUD_MANAGED.has(flavor)){
  const label=flavor==='meraki'?'Cisco Meraki Dashboard':flavor==='unifi'?'UniFi Network controller':'its web interface';
  const n=d.net??{};
  const guiLines:ExplainedLine[]=[];
  for(const p of ports(d)){const c=n.ifaces?.[p];if(c?.ip)guiLines.push({cmd:`Configure ▸ Interfaces ▸ ${cliName(d,p)} → ${c.ip} / ${c.mask}`,indent:0,explain:`Configure IPv4 address ${c.ip} in ${label}.`});}
  for(const s of n.ssids??[])guiLines.push({cmd:`Configure ▸ Wi-Fi ▸ SSID "${s.name}" (VLAN ${s.vlan}, ${s.security.toUpperCase()})`,indent:0,explain:`Broadcast wireless network "${s.name}" on VLAN ${s.vlan}.`});
  if(n.sdwan?.enabled)guiLines.push({cmd:`Configure ▸ SD-WAN & traffic shaping ▸ ${n.sdwan.members.length} uplinks, ${n.sdwan.rules.length} rule(s)`,indent:0,explain:'Manage SD-WAN uplink selection and health checks in the dashboard.'});
  if(!guiLines.length)guiLines.push({cmd:`Open the Configure tab on ${d.name}`,indent:0,explain:`All settings on ${d.name} are managed through ${label} rather than CLI.`});
  return {
   deviceId:d.id,deviceName:d.name,flavor,guiManaged:true,
   note:`${d.name} is managed from ${label} (open the Configure tab in Network Atlas) — it has no configuration CLI.`,
   sections:[{id:'interfaces',title:`1. Configure in ${label}`,accomplishes:`${d.name} has no configuration CLI; use the Configure tab to apply these settings.`,lines:guiLines,script:[]}],
   script:[],raw:'',
  };
 }
 let raw='';
 try{
  raw=flavor==='junos'?junosSet(d).join('\n')
   :flavor==='panos'?panosCommitted(d).join('\n')
   :runningConfig(d);
 }catch{raw='';}
 const rawLines=raw.split(/\r?\n/);

 // Group into top-level blocks (an unindented header plus any indented sub-commands; FortiOS config..end blocks).
 const blocks:string[][]=[];
 if(flavor==='fortios'){
  let cur:string[]=[],depth=0;
  for(const l of rawLines){
   const t=l.trim();if(!t||t.startsWith('#'))continue;
   if(/^config\s+/i.test(t))depth++;
   cur.push(l);
   if(/^end$/i.test(t)){depth=Math.max(0,depth-1);if(depth===0){blocks.push(cur);cur=[];}}
  }
  if(cur.length)blocks.push(cur);
 }else if(flavor==='junos'||flavor==='panos'){
  for(const l of rawLines){const t=l.trim();if(!t||t.startsWith('#'))continue;blocks.push([t]);}
 }else{
  let cur:string[]=[];
  const flush=()=>{if(cur.length){blocks.push(cur);cur=[];}};
  for(const l of rawLines){
   const t=l.trim();
   // Indented `!` inside `vrf definition` / `router bgp` is a visual separator inside the SAME block — never split the block on it!
   if(/^\s+!$/.test(l))continue;
   if(!t||t==='!'||NOISE.test(t)){flush();continue;}
   // Physical optics (`transceiver sr`, `transceiver t1g`) are seated hardware modules, not real IOS/EOS CLI commands
   if(/^transceiver\s+\S+$/i.test(t))continue;
   const indented=/^\s+/.test(l);
   if(indented&&cur.length){cur.push(l);}
   else{flush();cur=[l];}
  }
  flush();
 }

 const buckets=new Map<CommandSectionId,string[][]>();
 for(const b of blocks){
  if(!opts.includeUnused&&iosLike(flavor)&&/^interface\s+/i.test(b[0])&&isBlankInterfaceBlock(b))continue;
  if(!opts.includeUnused&&iosLike(flavor)&&/^interface\s+Vlan1$/i.test(b[0].trim())&&b.slice(1).every(x=>/^(no ip address|shutdown)$/i.test(x.trim())))continue;
  const sec=classifyBlock(b[0],flavor);
  buckets.set(sec,[...(buckets.get(sec)??[]),b]);
 }

 // Place / planner boards can populate `net.vpn.ipsec` directly without `net.iosCrypto`:
 // synthesize the real IOS VTI blocks so the Commands tab and Clone-and-Tweak script match what the live CLI runs.
 const vtis=(d.net?.vpn?.ipsec??[]).filter(t=>t.kind==='vti');
 if(flavor==='ios'&&vtis.length&&!(buckets.get('tunnels')?.some(b=>/^interface\s+Tunnel/i.test(b[0].trim())))){
  const tBlocks:string[][]=[];
  const first=vtis[0];
  const ikeEnc=first.ike.enc.replace(/(\d+)$/,' $1');
  const espEnc=first.esp.enc.replace(/(\d+)$/,' $1');
  tBlocks.push(['crypto isakmp policy 10',` encryption ${ikeEnc}`,` hash ${first.ike.hash}`,' authentication pre-share',` group ${first.ike.dh}`]);
  for(const t of vtis)tBlocks.push([`crypto isakmp key ${t.psk} address ${t.peer}`]);
  tBlocks.push([`crypto ipsec transform-set VTI-TS esp-${espEnc}${first.esp.hash==='gcm'?'':` esp-${first.esp.hash}-hmac`}`,` mode ${first.esp.mode??'tunnel'}`]);
  tBlocks.push(['crypto ipsec profile VTI-PROF',' set transform-set VTI-TS',...(first.esp.pfs?[` set pfs group${first.esp.pfs}`]:[])]);
  for(const t of vtis){
   const tb=[`interface ${t.name}`];
   if(t.tunnelIp)tb.push(` ip address ${t.tunnelIp.ip} ${t.tunnelIp.mask}`);
   if(t.mtu)tb.push(` ip mtu ${t.mtu}`);
   if(t.mss)tb.push(` ip tcp adjust-mss ${t.mss}`);
   if(t.ospfArea!==undefined)tb.push(` ip ospf ${d.net?.ospf?.pid??1} area ${t.ospfArea}`);
   tb.push(` tunnel source ${t.local.replace(/^ip:/,'')}`);
   tb.push(t.encap==='gre'||t.encap==='gre-ipsec'?' tunnel mode gre ip':' tunnel mode ipsec ipv4');
   tb.push(` tunnel destination ${t.peer}`);
   if(t.encap!=='gre')tb.push(' tunnel protection ipsec profile VTI-PROF');
   tBlocks.push(tb);
  }
  buckets.set('tunnels',[...(buckets.get('tunnels')??[]),...tBlocks]);
 }

 // On Cisco IOS, `running-config` never prints RSA host keys, yet SSH v2 stays disabled until `crypto key generate rsa` runs.
 // Emit it right after `ip domain name` when the target device enables SSH with an RSA key so pasting enables real SSH logins!
 if(flavor==='ios'&&d.net?.rsaKeyBits&&(d.net.services?.ssh?.enabled||d.net.vty?.transport?.includes('ssh'))){
  const idList=buckets.get('identity')??[];
  if(!idList.some(b=>/^crypto key generate rsa/i.test(b[0]))){
   const domIdx=idList.findIndex(b=>/^ip domain[- ]name\b/i.test(b[0]));
   const keyBlk=[`crypto key generate rsa modulus ${d.net.rsaKeyBits}`];
   const nextId=[...idList];
   nextId.splice(domIdx>=0?domIdx+1:nextId.length,0,keyBlk);
   buckets.set('identity',nextId);
  }
 }

 const sections:CommandSection[]=[];
 const allBody:string[]=[];
 for(const id of ORDER){
  const list0=buckets.get(id);if(!list0?.length)continue;
  // Dependency ordering inside sections so pasting top-to-bottom never hits forward-reference errors:
  // - IOS routing: `ip sla` -> `track` -> `router` -> `ip route` -> `ip nat`
  // - FortiOS security: `address` / `addrgrp` / `service` / `vip` -> `policy`
  const list=[...list0];
  if(id==='routing'&&iosLike(flavor)){
   const rk=(b:string[])=>/^ip sla\b/i.test(b[0])?0:/^track\s+/i.test(b[0])?1:/^router\s+/i.test(b[0])?2:/^ip route\b/i.test(b[0])?3:4;
   list.sort((a,b)=>rk(a)-rk(b));
  }else if(id==='security'&&flavor==='fortios'){
   const rk=(b:string[])=>/^config firewall (address|addrgrp|service|vip)/i.test(b[0])?0:/^config firewall policy/i.test(b[0])?2:1;
   list.sort((a,b)=>rk(a)-rk(b));
  }
  const lines:ExplainedLine[]=[];
  const body:string[]=[];
  for(const b of list){
   const head=b[0].trim();
   for(let i=0;i<b.length;i++){
    const l=b[i],indent=/^\s+/.test(l)?1:0,cmd=l.trim();
    lines.push({cmd,indent,explain:explainConfigLine(d,cmd,i>0?head:'')});
   }
   if(iosLike(flavor))body.push(...iosBlockToScript(b,flavor));
   else body.push(...b.map(l=>l.trim()));
  }
  allBody.push(...body);
  sections.push({id,title:META[id].title,accomplishes:META[id].accomplishes,lines,script:wrapConfigScript(flavor,body)});
 }
 const note=undefined;
 return {deviceId:d.id,deviceName:d.name,flavor,note,sections,script:wrapConfigScript(flavor,allBody),raw};
}
