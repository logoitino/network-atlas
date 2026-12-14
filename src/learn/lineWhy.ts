/* v49 "Build a complete network": a one-line reason for every configuration line a guide shows, in plain words, for every
   vendor the app speaks (IOS / NX-OS / EOS / AOS-CX, Junos `set`, FortiOS `config … set`, PAN-OS `set`, Linux `ip`, Windows
   `netsh`). Specific reasons first; otherwise the line's Why topic (why.ts); structural lines (configure, end, exit, next)
   say what they do. Pure. */
import type {LearnerLevel} from './levels.ts';
import {topicsIn,whyFor} from './why.ts';

type R=[RegExp,string];
const STRUCT:R[]=[
 [/^(enable)$/,'Enter privileged mode — configuration needs it.'],[/^(configure|configure terminal|conf t)$/,'Enter configuration mode.'],[/^(end)$/,'Leave configuration mode.'],
 [/^(exit|quit)$/,'Go back up one configuration level.'],[/^next$/,'FortiOS: finish this entry and move to the next one.'],[/^commit( and-quit)?$/,'Apply the candidate configuration — Junos/PAN-OS change nothing until you commit.'],
 [/^(write( memory)?|copy running-config startup-config|wr)$/,'Save the running configuration so it survives a reload.'],[/^exit-address-family$/,'Leave the address-family block.'],
];
const LINES:R[]=[
 // host networking (before the router rules: `ip route add default` is a host's gateway, not a router's static route)
 [/^ip route add default|^route add 0\.0\.0\.0/,'The server\'s default gateway — the SVI or firewall interface for its VLAN.'],
 [/^ip -br addr|^ip addr show|^ip a$/,'List the interfaces and their addresses — confirm the address landed on the right one.'],[/^resolvectl status/,'Show which DNS servers each interface uses.'],[/^ss -tlnp/,'List the listening TCP ports and which program owns each — proves the service is up.'],
 [/^cat \/proc\/net\/bonding/,'Show the bond’s mode and each member’s link state.'],
 [/^nmcli con(nection)? add type bond/,'NetworkManager: create the bond as a saved connection, so it survives a reboot.'],[/^nmcli con(nection)? add type ethernet .*(master|port-type bond)/,'NetworkManager: enslave this NIC to the bond (saved).'],
 [/^nmcli con(nection)? mod(ify)? .*ipv4/,'NetworkManager: the bond’s static address, gateway and DNS — saved, unlike `ip addr`.'],[/^nmcli con(nection)? up/,'Activate the saved connection now.'],[/^nmcli (device|dev) status|^nmcli con(nection)? show/,'Check NetworkManager’s view of the interfaces.'],
 [/^netplan (apply|try)/,'Apply the netplan file (persistent configuration on Ubuntu).'],
 // FortiOS / PAN-OS / Junos specifics
 [/^config system global$/,'FortiOS: global system settings (the hostname lives here).'],[/^config router static$/,'FortiOS: the static routing table.'],
 [/^set dst 0\.0\.0\.0 0\.0\.0\.0$/,'The default route — every destination not known locally.'],[/^set dst /,'The destination network of this static route.'],[/^set device /,'Which interface the route (or rule) leaves by.'],[/^set gateway /,'The next hop for this route.'],
 [/^config firewall vip$/,'FortiOS virtual IP: publish an inside server on a public address (destination NAT).'],[/^set extip /,'The public address the internet connects to.'],[/^set mappedip /,'The real (DMZ) address the firewall translates it to.'],[/^set extintf /,'The outside interface the published traffic arrives on.'],[/^set (extport|mappedport|portforward)/,'Publish only this port, not the whole address.'],
 [/^set name "?[\w-]+-(out|in)"?$|^set name "?[\w-]+-to-[\w-]+"?$/,'A clear rule name (source → destination) — it shows in every log line.'],
 [/^set (interfaces \S+ description|interfaces \S+ unit \d+ description)/,'Label the interface so the next engineer knows what it connects to.'],
 [/^set network profiles interface-management-profile \S+ ping yes|^set network interface .* interface-management-profile /,'PAN-OS: a management profile lets this interface answer ping (and only what the profile lists) — without one the firewall’s address ignores pings, so hosts could not ping their gateway.'],
 [/^set network interface ethernet \S+ layer3 units \S+ tag \d+/,'PAN-OS: an 802.1Q sub-interface — this unit carries the VLAN with this tag.'],[/^set network interface ethernet \S+ layer3 units \S+ ip /,'PAN-OS: the sub-interface’s address — the gateway for that VLAN.'],
 [/^set network dhcp interface \S+ server ip-pool/,'PAN-OS: the addresses this interface’s DHCP server leases.'],[/^set network dhcp interface \S+ server option gateway/,'PAN-OS: the default gateway handed to DHCP clients.'],[/^set network dhcp interface \S+ server option dns/,'PAN-OS: the DNS server handed to DHCP clients.'],[/^set network dhcp interface \S+ server (?:option )?lease/,'PAN-OS: how long a DHCP lease lasts — `option lease timeout <minutes>`, or `option lease unlimited` to give each client its address permanently.'],
 [/^set mgt-config users \S+ (password|phash)/,'PAN-OS: the admin’s password (PAN-OS stores and shows only its hash, phash).'],
 [/^set deviceconfig system hostname/,'PAN-OS: the firewall’s name.'],[/^set network interface ethernet \S+ layer3 ip/,'PAN-OS: give this layer-3 interface its address.'],[/^set network interface ethernet \S+ layer3/,'PAN-OS: make this a layer-3 (routed) interface.'],
 [/^set network virtual-router .*static-route .*0\.0\.0\.0\/0|^set network virtual-router .*destination 0\.0\.0\.0\/0/,'PAN-OS: the default route toward the edge router.'],[/^set network virtual-router .*static-route/,'PAN-OS: a static route in the virtual router.'],[/^set network virtual-router \S+ interface/,'PAN-OS: put the interface in the virtual router so it can route.'],
 [/^interface [Pp]ort-?channel ?\d+$|^interface Port-Channel\d+$/,'Select the bundle (port-channel) interface — settings here apply to all its members.'],[/^interface [Vv]lan ?\d+$/,'A VLAN interface (SVI) — the routed gateway for that VLAN.'],
 [/^interface (\S+) ?$|^interface \S+$/,'Select the interface to configure — the lines below apply to it.'],
 // DHCP / DNS server roles (specific first)
 [/^ip helper-address/,'Relay DHCP: a host’s DHCP request is a broadcast and broadcasts stop at the gateway, so the SVI forwards it as unicast to the central DHCP server — one server for every VLAN instead of a DHCP pool on every switch.'],
 [/^powershell$/,'Start PowerShell — the Windows commands below are PowerShell cmdlets.'],
 [/^Install-WindowsFeature DHCP/i,'Install the Windows DHCP Server role.'],[/^Install-WindowsFeature DNS/i,'Install the Windows DNS Server role.'],[/^Install-WindowsFeature Web-Server/i,'Install IIS, the Windows web server.'],
 [/^Add-DhcpServerv4Scope|dhcp-range=/i,'A DHCP scope: the address range handed out in one VLAN (the relay tells the server which VLAN a request came from).'],
 [/^Set-DhcpServerv4OptionValue|dhcp-option=\S*,3,|dhcp-option=\S*,6,/i,'DHCP options: the gateway (option 3) and DNS server (option 6) every client in that scope receives.'],
 [/^Add-DhcpServerInDC/i,'Authorize the DHCP server in Active Directory so it is allowed to answer.'],
 [/^Add-DnsServerPrimaryZone/i,'Create the internal DNS zone (corp.lab) this server answers for.'],[/^Add-DnsServerResourceRecordA|host-record=|address=\//i,'A DNS record: a name users type, pointing at a server’s address.'],
 [/^(Add-DnsServerForwarder|Set-DnsServerForwarder)|^server=\d/i,'Forward names this server does not own to an upstream resolver, so internet names still resolve.'],
 [/^apt(-get)? install/,'Install the package that provides the service.'],[/^echo .*>> \/etc\//,'Add the setting to the service’s configuration file.'],
 [/^Get-Service W3SVC/i,'Check the IIS web service (W3SVC) is running.'],
 [/^Get-NetFirewallProfile/i,'Check that the firewall profiles are on and block inbound by default.'],[/^Get-NetLbfoTeam/i,'Check the NIC team: both members present and up.'],[/^Get-NetIPAddress/i,'Check the address landed on the right interface.'],
 [/^New-NetFirewallRule .*ICMPv4/i,'Allow ping (ICMP echo) in — Windows blocks it by default, and monitoring and troubleshooting rely on it.'],
 [/^New-NetFirewallRule/i,'Windows Defender Firewall: allow only this inbound traffic — everything else stays blocked by the profile default.'],
 [/^line con 0$/,'Configure the console port (local access settings).'],[/^no switchport$/,'Make this switch port a routed (layer-3) interface.'],
 [/^shutdown$/,'Keep this interface disabled (unused ports stay shut so nothing can be plugged in unnoticed).'],
 [/^license boot level/,'Pick the licence level — the features below (routing, FHRP) need it; it takes effect after a reload.'],[/^reload$/,'Restart so the new licence level is active.'],
 [/^no$/,'Answer “no” to the setup dialog — you configure by hand.'],
 // identity, access, management
 [/^(hostname|set hostname|set system host-name)\b/,'Give the device its name — it appears in the prompt, logs and neighbour tables.'],
 [/^enable secret\b/,'Protect privileged mode with a hashed password.'],[/^no service password-encryption$/,'Disable type-7 password obfuscation (passwords stay in clear text in the config — keep enabled in production).'],[/^service password-encryption$/,'Hide passwords typed in clear in the configuration (weak type-7 obfuscation only).'],
 [/^username .* (secret|password)|^set system login user|^user .* password|^set admin|^config system admin/,'A named local admin account — used for SSH and as a fallback when AAA is down.'],
 [/^(ip )?domain[- ]name|^dns domain|^set system domain-name/,'A domain name is needed to generate the SSH key and to resolve short names.'],
 [/^crypto key generate rsa/,'Create the RSA key pair SSH needs.'],[/^ip ssh version 2/,'Allow only SSH version 2 (v1 is broken).'],[/^feature ssh/,'NX-OS: turn on the SSH feature.'],
 [/^line vty|^transport input ssh|^set allowaccess .*ssh|^set system services ssh/,'Allow remote management by SSH only — Telnet sends passwords in clear.'],
 [/^login local/,'Check logins against the local user accounts.'],[/^exec-timeout|^set admintimeout|^idle-timeout/,'Log idle sessions out so an unattended console is not left open.'],
 [/^aaa new-model/,'Turn on AAA so logins and port authentication can use RADIUS/TACACS+.'],[/^(radius server|set system radius-server|aaa group server)/,'Point the device at the RADIUS server that decides who may log in or connect.'],
 [/^ntp server|^set system ntp|^config system ntp|^set ntpsync/,'Sync the clock — logs, certificates and troubleshooting all depend on correct time.'],
 [/^logging (host|server)|^set system syslog|^config log syslogd/,'Send logs to a central server so you can see what happened after a failure.'],
 [/^snmp-server|^set snmp|^config system snmp/,'Let the monitoring system read interface counters and health.'],
 [/^(ip )?default-gateway/,'The gateway the switch uses for its own management traffic.'],
 // switching
 [/^vlan \d+$|^set vlans .* vlan-id|^vlan \d+ name/,'Create the VLAN — a separate broadcast domain for one group of devices.'],[/^name \S+/,'Name the VLAN so everyone knows what it is for.'],
 [/^switchport mode access|^vlan access|interface-mode access/,'An access port carries one VLAN — for a single end device.'],
 [/^switchport access vlan|^set .*vlan members/,'Put this port in its VLAN.'],[/^switchport voice vlan/,'Phones tag their traffic in the voice VLAN; the PC behind them stays in the data VLAN.'],
 [/^switchport mode trunk|^vlan trunk|interface-mode trunk/,'A trunk carries several VLANs between switches, tagged with 802.1Q.'],
 [/^switchport trunk allowed vlan|^vlan trunk allowed/,'Only carry the VLANs this link needs — smaller broadcast and spanning-tree domains.'],
 [/^switchport trunk native vlan|^vlan trunk native/,'Untagged frames on the trunk land in this VLAN — use an unused one, the same on both ends.'],
 [/^switchport nonegotiate/,'Stop DTP: the port will not try to negotiate a trunk on its own.'],
 /* B3: the undo forms the stp-root-access drill and the Doctor teach: before, `no spanning-tree vlan-id …` read as a VLAN tag line */
 [/^no spanning-tree (vlan(-id)? \S+ |mst \d+ |instance \d+ )?priority$|^delete protocols (rstp|vstp \S+ \S+) bridge-priority$/,'Take this switch’s bridge priority back to the default (32768), so it stops winning the root election.'],
 [/^no spanning-tree instance \d+( vlan \S+)?$/,'Move these VLANs back to the CIST (MST instance 0), which every switch in the region shares.'],
 [/^spanning-tree mode/,'Choose the spanning-tree version — rapid versions converge in seconds instead of 30–50 s.'],
 [/^spanning-tree vlan .* (root|priority)|^spanning-tree vlan-id|^spanning-tree mst \d+ (root|priority)|^spanning-tree (instance \d+ )?priority \d+$|^set protocols (rstp|vstp|mstp) .*bridge-priority|^set priority \d{4,5}$/,'Make this switch the spanning-tree root, so traffic takes the paths you designed.'], /* `set priority 24576`: FortiSwitch STP instance 0 (HANDOFF 8b); a FortiGate HA priority is 0-255, the HA rule below */
 [/^spanning-tree portfast|edge$/,'Edge port: skip the 30 s listening/learning wait for end devices.'],
 [/^spanning-tree bpduguard|bpdu-block|bpdu-guard/,'Shut this port if a switch is plugged in — protects against loops and rogue roots.'],
 [/^switchport port-security/,'Limit how many devices (MAC addresses) may use this port.'],
 [/^channel-group|^lacp mode|^lag \d+|802\.3ad|^interface port-channel/,'Bundle parallel links with LACP so both carry traffic and spanning tree does not block one.'],
 [/^interface (Vlan|vlan)\s?\d+|^set interfaces irb/,'A VLAN interface (SVI) — the routed gateway for that VLAN.'],
 [/^ip routing$/,'Turn on routing between VLAN interfaces.'],
 [/^ip dhcp snooping/,'Only trusted ports may answer DHCP — stops rogue DHCP servers.'],[/^ip dhcp snooping trust/,'This port faces the real DHCP server: trust its replies.'],
 // routing
 [/^interface\s/,'Select the interface to configure.'],[/^description\s|^set description|^set alias/,'Label the interface so the next engineer knows what it connects to.'],
 [/^no ip address$/,'Remove any IP address on this interface (for example, on a trunk or routed parent interface whose subinterfaces carry the IPs).'],
 [/^(ip address|set ip|ipv4 address)\s|^set interfaces .* family inet address/,'Give the interface its address and subnet.'],
 [/^no shutdown$|^delete interfaces .* disable$|^set status up$/,'Enable the interface — many ports start administratively down.'],
 [/^encapsulation dot1q/,'Tag this subinterface with its VLAN — one physical link carries several networks (router-on-a-stick).'],
 [/^ip route 0\.0\.0\.0|^set routing-options static route 0\.0\.0\.0|^set gateway|^config router static/,'Default route: send everything not known locally toward the next hop to the internet.'],
 [/^ip route\s|^set routing-options static route/,'A static route to a network that is not directly connected.'],
 [/^router ospf|^set protocols ospf|^network .* area/,'Run OSPF so routers learn each other\'s networks and reroute around failures.'],
 [/^router-id/,'A fixed router ID keeps the protocol stable when interfaces change.'],
 [/^router bgp|^neighbor .* remote-as|^set protocols bgp/,'BGP to the provider: exchange routes with another autonomous system.'],
 [/^passive-interface/,'Do not send routing hellos on user-facing interfaces.'],
 [/^ip nat (inside|outside)$/,'Mark which side of the router is private (inside) and which faces the internet (outside).'],
 [/^ip nat inside source|^set nat|nat enable|^set nat-ip|^config firewall ippool/,'Translate private addresses to the public one so hosts can reach the internet (PAT).'],
 [/^ip dhcp pool|^network \d+\.\d+\.\d+\.\d+ \d+\.\d+|^config system dhcp server|^default-router|^dns-server/,'Hand out addresses, gateway and DNS to the hosts automatically (DHCP server).'],
 [/^ip dhcp excluded-address/,'Keep the gateway and static addresses out of the DHCP pool.'],[/^ip helper-address/,'Forward DHCP requests from this VLAN to the central DHCP server (relay).'],
 [/^(ip )?access-list|^permit |^deny |^ip access-group|^access-class/,'Filter traffic: only the flows you allow pass; everything else hits the implicit deny.'],
 // firewall
 [/^config system interface$/,'FortiOS: open the interface table.'],[/^edit "?\S+"?$/,'Select (or create) this entry.'],
 [/^set role (lan|wan|dmz)|^set zone|^set network zone|^config system zone/,'Put the interface in a security zone — policies are written between zones.'],
 [/^config firewall policy|^set rulebase security rules|^set srcintf|^set dstintf|^set from |^set to /,'A security policy: which zone may talk to which, for what — the firewall denies everything else.'],
 [/^set action accept|^set action allow/,'Allow the matched traffic.'],[/^set action deny/,'Block the matched traffic.'],[/^set (srcaddr|dstaddr|source|destination) /,'Which addresses the rule matches.'],
 [/^set service|^set application/,'Which services or applications the rule matches.'],[/^set schedule/,'When the rule applies (always).'],
 [/^set logtraffic|^set log-end|^set log-setting/,'Log the sessions this rule allows — you will need them when something breaks.'],
 [/^set nat enable|^set nat-type/,'Source NAT for traffic leaving through this policy.'],[/^config firewall address|^set address|^set subnet/,'An address object — name a network once, reuse it in many rules.'],
 [/^config system ha|^set group-name|^set mode a-p|^set priority/,'High availability: two firewalls share one identity; the standby takes over if the active fails.'],
 [/^set allowaccess/,'Which management protocols this interface answers (keep it to ping/https/ssh on trusted sides).'],
 // servers
 [/^ip addr add|^netsh interface ip set address|^New-NetIPAddress|^nmcli .* ipv4\.addresses/,'Give the server its address and subnet.'],
 [/^ip route add default|^netsh .* gateway|^route add 0\.0\.0\.0/,'The server\'s default gateway — the SVI or firewall interface for its VLAN.'],
 [/^ip link add .* type vlan|^netsh .* vlan|vlan-id/,'Tag the server\'s traffic with its VLAN (the switch port is a trunk).'],
 [/^ip link add .* type bond|master bond|^New-NetLbfoTeam|team/,'Bond two NICs: the server stays online if one link or switch fails.'],
 [/^ip link set .* up$/,'Bring the interface up.'],[/resolv\.conf|^netsh .* set dns|nameserver|^Set-DnsClientServerAddress/,'The DNS servers the host asks to turn names into addresses.'],
 [/dnsmasq|dhcp-range|^Add-DhcpServer|^Install-WindowsFeature DHCP/,'This server runs the DHCP (and DNS) service for the network.'],
 [/^(ufw|firewall-cmd|iptables|nft|netsh advfirewall|New-NetFirewallRule)\b/,'Host firewall: allow only the services this server offers.'],
 [/^systemctl (enable|restart|start)/,'Start the service now and at every boot.'],
 [/^(ping|traceroute|tracert|curl|nslookup)\b/,'Verify: prove the path works before you move on.'],
];
/** One-line reason for a configuration line, or undefined for a blank. */
export function lineWhy(line:string,level:LearnerLevel='beginner'):string|undefined{
 const t=line.trim();if(!t||t==='!'||t==='#')return;
 for(const [re,why] of [...STRUCT,...LINES])if(re.test(t))return why;
 const tp=topicsIn(t)[0];if(tp){const w=whyFor(tp,level);if(w)return w.teaser;}
 if(/^show |^display |^get /.test(t))return 'Look at the current state to confirm the change.';
 return 'Part of this step’s configuration.';
}
/** Reasons for a whole block, with context: `exit` after `powershell` leaves PowerShell, after `config …` (FortiOS) `end` closes the block. */
export function blockWhy(lines:string[],level:LearnerLevel='beginner'):string[]{const out:string[]=[];let ps=false,fos=0;
 for(const l of lines){const t=l.trim();if(/^powershell$/i.test(t)){ps=true;out.push(lineWhy(t,level)??'');continue;}
  if(ps&&/^exit$/i.test(t)){ps=false;out.push('Leave PowerShell and return to the command prompt.');continue;}
  if(/^config /.test(t)){fos++;}else if(fos&&t==='end'){fos--;out.push('FortiOS: close this configuration block and save it.');continue;}
  out.push(lineWhy(t,level)??'');}
 return out;}
/** Every line of a step with its reason (blank lines dropped). */
export const linesWithWhy=(lines:string[],level:LearnerLevel='beginner')=>{const keep=lines.filter(l=>l.trim()&&l.trim()!=='!');const w=blockWhy(keep,level);return keep.map((text,i)=>({text,why:w[i]}));};
