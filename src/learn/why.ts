/* v40 "Why layer": a concise reason for every build practice — physical (cabling, fiber, patch panels, labels, A/B power,
   cable management, airflow, grounding, optic reach) and network (VLANs, trunks, STP, HSRP, EtherChannel, NAT, ACLs,
   routing choices) — at three depths, each with "What if you didn't". Guides, how-tos, career steps, the port card and the
   inspector ask `whyForStep` / `whyForPort` / `whyForDevice` for chips; `whyFor(topic, level)` gives the text.
   Beginner: plain words, one idea. Intermediate: the mechanism. Expert: the protocol detail and the trade-off. */
import type {Board,Device} from '../board.ts';
import {ports} from '../board.ts';
import type {LearnerLevel} from './levels.ts';
import {vendorize} from './vendorText.ts';
import {flavorOf} from '../cli/common.ts';
import {citesFor,type Cite} from './citations.ts';

export type WhyTopic=
 |'cable-category'|'fiber-type'|'optic-reach'|'patch-panel'|'labels'|'ab-power'|'cable-management'|'airflow'|'grounding'|'console'|'poe'|'rack-placement'
 |'vlan'|'trunk'|'native-vlan'|'stp'|'portfast'|'hsrp'|'etherchannel'|'nat'|'acl'|'dhcp'|'dhcp-relay'|'dns'|'ssh'|'svi'|'router-on-a-stick'
 |'network'|'switch'|'router'|'firmware'|'verify'|'static-route'|'default-route'|'floating-static'|'rip'|'ospf'|'eigrp'|'bgp'|'ecmp'|'vxlan'|'ssid'|'guest-isolation'|'qos'|'ipsec'|'sdwan'|'save-config'|'ip-address'|'gateway'|'arp'
 |'bgp-attributes'|'route-reflector'|'next-hop-self'|'vrf'|'rd-rt'|'mpls-ldp'|'mp-bgp'|'dot1x'|'mab'|'radius'|'nac-vlans'|'igmp'|'igmp-snooping'|'pim-sm'|'rpf'
 |'isis'|'bfd'|'load-balancer'|'wpa-enterprise'|'udld'|'netflow'|'glbp'|'cellular-wan'|'administrative-distance'|'longest-prefix-match';
type Depth={why:string;whatIf:string};
export type WhyEntry={topic:WhyTopic;title:string;kind:'physical'|'network';beginner:Depth;intermediate:Depth;expert:Depth;/** glossary term / exercise to open for more */more?:string;
 /** sources for the facts in this topic (truth audit) */cite?:Cite[]};
const W=(topic:WhyTopic,title:string,kind:WhyEntry['kind'],b:[string,string],i:[string,string],e:[string,string],more?:string):WhyEntry=>({topic,title,kind,beginner:{why:b[0],whatIf:b[1]},intermediate:{why:i[0],whatIf:i[1]},expert:{why:e[0],whatIf:e[1]},...(more?{more}:{})});

export const WHY:WhyEntry[]=[
 W('isis','Why Integrated IS-IS in service-provider & DC cores','network',
  ['IS-IS is a fast link-state routing protocol like OSPF, but it sends its hellos straight over Ethernet without needing IP first.','Without an IGP like IS-IS or OSPF, BGP and MPLS loopbacks cannot reach each other across the core.'],
  ['In IS-IS, each router belongs wholly to one area (area borders sit on links, not inside ABR routers), and IS-IS carries IPv4 and IPv6 as extensible TLVs inside one CLNS session.','Using narrow metrics caps link cost at 63 — always enable `metric-style wide` so traffic engineering and high-speed links work accurately.'],
  ['ISO 10589 / RFC 1195 / RFC 5305: IIH PDUs run over IEEE 802.3 + LLC (0xFE/0xFE) immune to IP spoofing; Level-2 forms one contiguous backbone across any area IDs (49.xxxx), while Level-1 stays intra-area (AD 115 on Cisco/EOS/SONiC, preference 15/18 on Junos).','Mismatched point-to-point vs broadcast circuit types or mismatched Level-1 area IDs silently prevent adjacency formation.'],'isis-sp-core'),
 W('bfd','Why Bidirectional Forwarding Detection (BFD)','network',
  ['BFD sends tiny, rapid heartbeat packets so two routers notice a broken path in a fraction of a second instead of waiting half a minute.','Without BFD, a fault behind a switch or media converter leaves physical link-light up until a 40 s OSPF or 180 s BGP timer expires.'],
  ['RFC 5880 runs one lightweight forwarding-plane session (e.g. 50 ms × 3 = 150 ms) shared by OSPF, IS-IS, BGP and static routes, tearing down all client protocols immediately on three missed echoes.','Tuning hello timers under 1 second inside OSPF and BGP separately burns control-plane CPU; BFD offloads detection to one session.'],
  ['Hardware/linecard-offloaded BFD achieves ~150 ms detection independent of routing-engine CPU spikes; combine with LFA / TI-LFA or BGP PIC Edge for <50–200 ms end-to-end failover.','Aggressive timers (e.g. 10 ms × 3) over software-switched paths or congested WAN tunnels cause false-positive flaps.'],'wan-5g-bfd-failover'),
 W('load-balancer','Why an L4/L7 Load Balancer instead of DNS round-robin','network',
  ['A load balancer checks which web servers are healthy and sends visitors only to the working ones.','With plain DNS round-robin, half your visitors keep hitting a crashed server until DNS caches expire.'],
  ['An ADC (F5 BIG-IP, HAProxy, NGINX) owns a Virtual Server IP (VIP), actively probes pool members over HTTP/TCP, balances sessions (round-robin, least-connections), and uses SNAT Automap so replies return symmetrically.','Forgetting SNAT when backend servers have a different default gateway causes asymmetric return traffic and TCP resets.'],
  ['L4 load balancing forwards TCP/UDP segments at wire speed; L7 full-proxy (TMOS TMM) terminates client TCP/TLS, inspects HTTP headers/cookies, and pools backend connections independently.','Health monitors checking only ICMP ping miss hung application workers — monitor real HTTP status codes on the application port.'],'load-balancer-vip'),
 W('wpa-enterprise','Why WPA2/WPA3-Enterprise (802.1X) instead of a shared Wi-Fi password','network',
  ['Everyone logs into Wi-Fi with their own username or certificate instead of sharing one password that leaves with the first former employee.','When one shared PSK leaks or someone leaves the company, you have to rekey every laptop, phone and printer on the SSID.'],
  ['WPA3-Enterprise pairs 802.1X EAP authentication (against Cisco ISE / FreeRADIUS) with unique per-session encryption keys and optional dynamic VLAN assignment per user role.','Pointing the AP or WLC at RADIUS with a mismatched shared secret locks out every wireless user at once.'],
  ['EAP-TLS (mutual X.509 certificates) or PEAP-MSCHAPv2 negotiates a unique Pairwise Master Key (PMK) per client via RADIUS Access-Accept, eliminating offline PSK dictionary attacks and enabling CoA (Change of Authorization).','Skipping server-certificate validation on supplicants exposes PEAP inner credentials to evil-twin rogue APs.'],'wlc-wpa3-enterprise'),
 W('udld','Why UniDirectional Link Detection (UDLD)','physical',
  ['Fiber uses one strand to send and one strand to receive; if only one breaks, UDLD shuts the port before a dangerous network loop starts.','A one-way fiber lets a switch stop hearing STP BPDUs while still transmitting frames — unblocking a backup port and causing a broadcast storm.'],
  ['UDLD echoes Layer-2 probes bearing neighbor device/port IDs; in `udld aggressive` mode, losing echoes triggers 8 rapid retries and err-disables the port cleanly.','On real hardware, enable UDLD on both ends of every fiber link (leaving `udld port disable` on a fiber uplink leaves it unprotected).'],
  ['Combine `udld aggressive` on fiber trunks with `spanning-tree guard loop` so neither physical one-way strands nor software BPDU stalls can transition an Alternate port to Forwarding.','Mispatched single-strand Rx/Tx fibers across three switches immediately trip UDLD err-disable (`%PM-4-ERR_DISABLE: udld`).'],'dai-arp-security'),
 W('netflow','Why NetFlow / IPFIX and sFlow telemetry','network',
  ['SNMP tells you a link is 95 % full; NetFlow and sFlow tell you WHICH host and application are filling it.','With interface counters alone you can see congestion, but you are blind to the top talkers, ports, or DDoS sources causing it.'],
  ['Flexible NetFlow aggregates 5-tuple IP flows (src/dst IP, src/dst port, protocol, DSCP, bytes) on routers; sFlow statistically samples 1-in-N frames in switch ASIC hardware at line rate.','Exporting unsampled 1:1 flows from 100G/400G switches overwhelms collectors and management bandwidth.'],
  ['Configure a Flow Record (key + non-key fields), Flow Exporter (collector IP + UDP 2055/4739), and Flow Monitor bound to ingress interfaces; on DC switches run hardware sFlow (UDP 6343) alongside streaming gNMI telemetry.','Monitoring both ingress and egress on every internal hop double-counts every flow at the collector.']),
 W('glbp','Why GLBP alongside HSRP and VRRP','network',
  ['HSRP and VRRP leave the backup router idle until a failure; GLBP lets up to four gateway routers share outbound traffic at the same time.','With single-group HSRP, half your WAN edge routers sit idle for LAN-to-WAN traffic unless you split VLANs manually.'],
  ['One Active Virtual Gateway (AVG) answers ARP for the virtual IP with up to four different virtual MACs (`0007.b400.XXYY`), steering hosts across Active Virtual Forwarders (AVFs).','GLBP is Cisco-proprietary — in multi-vendor networks use VRRP (RFC 5798) or ECMP/VARP instead.'],
  ['If an AVF fails, another AVF inherits its virtual MAC transparently so hosts need not re-ARP; weighting tracks upstream interfaces to stop handing a degraded AVF’s MAC to new ARP requests.','Stateful firewalls parallel to GLBP drop return flows unless state is synced or traffic stays symmetric.']),
 W('cellular-wan','Why 5G / LTE cellular WAN diversity','physical',
  ['A backhoe cutting the street trench severs two fiber ISPs in the same conduit at once — 5G cellular takes the air instead of the trench.','Two "redundant" wired ISPs that share the same building MPOE or street duct fail together during one dig.'],
  ['An enterprise cellular router (Cradlepoint E3000) keeps a floating default route (e.g. AD 50) over 5G NR / LTE and monitors primary fiber with WAN Verify / IP SLA probes.','Putting cellular at the same Administrative Distance (1) as fiber ECMP-splits bulk traffic onto metered cellular plans.'],
  ['Check RSRP (≥ -90 dBm good), RSRQ (≥ -12 dB) and SINR (≥ 15 dB) before mounting external antennas outside metal telecom closets; deal with CGNAT (100.64.0.0/10) by initiating outbound IPsec VTI tunnels from the branch.','Mounting a 5G router inside a subterranean concrete MDF yields RSRP < -115 dBm and unusable upload throughput.'],'wan-5g-bfd-failover'),
 W('longest-prefix-match','Why Longest Prefix Match always beats Administrative Distance and Metric','network',
  ['A router always trusts the most specific street address (/28) over a broad city-wide direction (/16), no matter which routing protocol taught it.','Expecting OSPF (AD 110) on 10.0.0.0/16 to beat RIP (AD 120) on 10.0.1.0/24 is the #1 routing-table misconception.'],
  ['Forwarding lookup order is strictly: (1) Longest Prefix Match (/32 down to /0) in the FIB; Administrative Distance and Metric ONLY decide which route wins for the EXACT SAME prefix/length in the RIB.','Summarizing routes to /16 while a backup link still advertises /24s silently pulls all traffic onto the backup link!'],
  ['TCAM/FIB longest-prefix trie lookup runs in hardware on installed routes; RIB competition (`Connected 0 < Static 1 < eBGP 20 < EIGRP 90 < OSPF 110 < IS-IS 115 < RIP 120 < iBGP 200` on Cisco; Junos `OSPF 10 < IS-IS L1 15 < IS-IS L2 18 < BGP 170`) happens earlier when building the FIB.','Floating static routes (`ip route 0.0.0.0 0.0.0.0 NH 250`) only work when their prefix length matches the primary default (`/0 === /0`).']),
 W('administrative-distance','Why Administrative Distance differs across vendors','network',
  ['When two routing protocols offer routes to the exact same network, Administrative Distance is the trustworthiness score (lower wins).','Redistributing between two protocols without checking their ADs can make routers prefer the roundabout path and form routing loops.'],
  ['Cisco IOS defaults: Connected 0, Static 1, eBGP 20, Internal EIGRP 90, OSPF 110, IS-IS 115, RIP 120, External EIGRP 170, iBGP 200. Raising a static route’s AD above your IGP creates a floating backup route.','Assuming every vendor uses Cisco’s AD table breaks multi-vendor designs (e.g. Junos gives OSPF 10, IS-IS 15/18, and both eBGP & iBGP 170!).'],
  ['AD is purely local to the router and never carried in routing updates. Juniper Junos calls it Route Preference (Direct 0, Static 5, OSPF internal 10, IS-IS L1 15, IS-IS L2 18, OSPF external 150, BGP 170); factory Arista EOS defaults BGP to 200/200 unless `distance bgp 20 200 200` is configured (this lab uses 20/200 on IOS/EOS/NX-OS).','Mutual redistribution between OSPF (110) and EIGRP external (170) without route tags feeds suboptimal routes back into the originating domain.']),
 // ---------------------------------------------------------------- v45 deep protocols
 W('bgp-attributes','Why local-preference, AS-path prepend and MED','network',
  ['You can tell your own routers which internet provider to use for going out, and politely ask the internet to come back in through the other one.','Without it the routers pick an exit by a tie-breaker — often the expensive or slower link — and you cannot choose.'],
  ['Local-preference (higher wins, shared inside your AS by iBGP) picks your outbound exit; AS-path prepend makes one path look longer to the outside, steering inbound traffic; MED hints to one neighbor AS which of your links to prefer.','Prepend on the wrong side or local-pref set outbound does nothing; MED is ignored when the paths come from different provider ASes.'],
  ['Best path (simplified Cisco order): weight → local-pref → locally originated → (AIGP) → AS-path length → origin → MED (same neighbor AS unless always-compare-med) → eBGP over iBGP → IGP cost to next hop → oldest eBGP path → router ID → shortest cluster list → lowest neighbor address. Outbound is yours to decide (local-pref); inbound is only influenced (prepend, MED, communities like provider local-pref).','Providers often override customer prepends with their own local-pref; heavy prepending (>3) rarely helps and widens convergence; inconsistent MED across routers causes path oscillation.'],'bgp-te'),
 W('route-reflector','Why route reflectors','network',
  ['Instead of every router talking to every other router, they all talk to one or two "reflector" routers that pass the news along.','With many routers, everyone would need a connection to everyone else — dozens of sessions that are easy to get wrong.'],
  ['iBGP does not pass routes learned from one iBGP peer to another (split horizon), so it needs a full mesh: n(n−1)/2 sessions. A route reflector re-advertises client routes to other clients; two RRs with the same cluster ID give redundancy.','Without an RR or full mesh some routers silently never learn routes; two RRs with different cluster IDs reflect each other\'s updates and double the table.'],
  ['RRs add ORIGINATOR_ID and CLUSTER_LIST to prevent loops; they reflect only their best path, so clients can lose path diversity (add-path / optimal route reflection fix it). Put RRs out of the forwarding path, peer on loopbacks, and keep clients dual-homed to both RRs.','An RR in the data path with a sub-optimal IGP view hides better exits; a single RR is a single point of failure for the control plane.'],'bgp-te'),
 W('next-hop-self','Why next-hop-self on iBGP','network',
  ['The border router says "send it to me" instead of pointing at the provider\'s address that the inside routers don\'t know.','Inside routers learn the internet routes but cannot use them — the next hop is unreachable, so the routes stay unused.'],
  ['eBGP routes keep the provider\'s address as next hop when passed over iBGP. If the IGP does not carry that link, the next hop is unresolved and the route is not installed; next-hop-self rewrites it to the border router\'s loopback, which the IGP knows.','show ip bgp marks the path without ">" and the routing table has no entry, even though the session is up.'],
  ['Alternatives: redistribute or passive-include the eBGP link in the IGP; with RRs, set next-hop-self on the border routers (RRs do not change the next hop for reflected routes by default). Peer on loopbacks with update-source so a single link failure does not drop iBGP.','Setting next-hop-self on an RR for reflected routes pulls traffic through the RR; forgetting update-source breaks loopback peering.'],'bgp-te'),
 W('vrf','Why VRFs','network',
  ['A VRF gives each customer their own private copy of the router\'s map, so two customers can even use the same addresses without mixing.','Customers with the same private addresses would collide, and one could reach the other\'s network.'],
  ['A VRF is a separate routing and forwarding table on the same router; interfaces join one VRF. VRF-Lite does it hop by hop (every router and link needs the VRF); MPLS L3VPN carries VRFs across a core that knows nothing about them.','Without VRFs overlapping prefixes overwrite each other in one table, and an ACL becomes the only — fragile — separation.'],
  ['VRF-Lite scales O(VRFs × links) in config and needs per-VRF routing on every hop; L3VPN keeps P routers VRF-free (labels only) and adds a VRF only on the PE that hosts the customer. Shared services use route-target import/export between VRFs (extranet).','Leaking with static routes between VRFs bypasses policy; route leaks without NAT for overlapping space create black holes.'],'mpls-l3vpn'),
 W('rd-rt','Why route distinguishers and route targets','network',
  ['One number makes each customer\'s routes unique in the shared table; another number decides which customer\'s VRF receives them.','Routes from two customers with the same addresses would look identical, or end up in the wrong customer\'s network.'],
  ['The RD is prepended to the prefix (RD:prefix = a VPNv4 route) so identical prefixes stay distinct in MP-BGP; the route-target is an extended community: export tags routes leaving a VRF, import pulls matching routes into a VRF.','An import RT that matches nothing leaves the VRF empty at the far side — sessions are up, routes are in BGP, but the customer cannot reach the other site.'],
  ['RD only makes routes unique (it never controls import); RTs build the topology: full mesh (same RT), hub-and-spoke (spokes export SPOKE, import HUB), extranet (import a second RT). Unique RD per PE per VRF gives multipath and faster convergence with RRs.','Same RD on two PEs with an RR hides the second path; asymmetric RTs create one-way reachability.'],'mpls-l3vpn'),
 W('mpls-ldp','Why MPLS and LDP in the core','network',
  ['The core routers forward by short labels instead of reading every customer\'s address, so they never need the customers\' routes.','Every core router would have to know every customer\'s routes — and customers with the same addresses could not share it.'],
  ['LDP gives each prefix (the PE loopbacks) a label per hop; the ingress PE pushes a transport label (to the egress PE) and a VPN label (for the VRF). P routers swap the top label; the second-last hop pops it (PHP).','A core link without mpls ip / LDP breaks the label-switched path: VPN traffic is dropped at that hop although IP routing looks fine.'],
  ['LDP follows the IGP; enable LDP-IGP sync so traffic is not black-holed while LDP comes up, and advertise PE loopbacks as /32. Label stack: transport (LDP/RSVP/SR) + service (VPN). Segment routing replaces LDP with IGP-advertised labels.','A summarised PE loopback breaks the LSP end to end; MTU must grow by 4 bytes per label or large packets drop.'],'mpls-l3vpn'),
 W('mp-bgp','Why MP-BGP VPNv4 between PEs','network',
  ['The edge routers tell each other which customer networks are behind them, tagged with which customer they belong to.','The far edge router would not know where a customer\'s other site is.'],
  ['MP-BGP carries VPNv4 routes (RD:prefix + RT + VPN label) between PE loopbacks; core routers do not run BGP at all. PE–CE routing (eBGP, OSPF or static) feeds each VRF.','Forgetting address-family vpnv4 activate: the iBGP session is up but no customer routes are exchanged.'],
  ['Use route reflectors for VPNv4 at scale; send-community extended is mandatory (RTs are extended communities); PE–CE eBGP with as-override or allowas-in when customer sites reuse one AS.','Without send-community extended routes arrive without RTs and are imported nowhere.'],'mpls-l3vpn'),
 W('dot1x','Why 802.1X on access ports','network',
  ['A port only lets a computer in after it proves who it is — like a badge reader for the network jack.','Anyone who plugs into a wall jack is on the network.'],
  ['The switch (authenticator) relays EAP between the PC (supplicant) and a RADIUS server; until authentication succeeds only EAPoL is allowed. RADIUS can return a VLAN, ACL or SGT for the user.','Without it, a visitor\'s laptop or a rogue device lands in the staff VLAN.'],
  ['EAP-TLS (certificates) is the strong choice, PEAP/MSCHAPv2 the common one; multi-domain mode allows a phone (voice domain) and a PC (data domain); low-impact / monitor modes let you deploy without breaking users; CoA lets the server change a session later.','Closed mode without a fallback strands printers and phones; no critical VLAN means a RADIUS outage locks everyone out.'],'dot1x-nac'),
 W('mab','Why MAC Authentication Bypass','network',
  ['Printers and phones cannot type a password, so the switch checks their hardware address against an approved list instead.','Devices without 802.1X would be stuck in the guest VLAN or blocked.'],
  ['After 802.1X times out (or in parallel, by order/priority), the switch sends the device MAC to RADIUS as username/password; a known MAC is authorized, often into a device VLAN.','MAB is spoofable: alone it is identification, not authentication — pair it with profiling and a restrictive VLAN/ACL.'],
  ['Tune tx-period/max-reauth so MAB starts in seconds, not 90 s; order dot1x mab with priority dot1x lets a PC that later starts its supplicant upgrade from MAB; profiling (CDP/LLDP/DHCP) improves MAB decisions.','A MAC copied from a printer label gets the printer\'s access; long 802.1X timers delay MAB devices past their DHCP timeout.'],'dot1x-nac'),
 W('radius','Why RADIUS (and the shared key)','network',
  ['The switch asks a central server "is this person allowed?" — one place to manage everyone.','Every switch would need its own list of users, and changes would never be in sync.'],
  ['RADIUS (UDP 1812/1813) carries the authentication request from the switch (NAS) to the server; a shared secret signs and protects the exchange, and the server must list the switch as a client.','A wrong key or a switch not listed as a client: for 802.1X/EAP the server silently discards the request (Message-Authenticator check), so the switch sees a dead server and ports fall to the critical VLAN; for MAB/PAP many servers answer Access-Reject instead, so ports fail authentication.'],
  ['Use two servers with dead-criteria and deadtime; source RADIUS from a fixed interface/IP the server knows; RADIUS encrypts only the password attribute — use RadSec/IPsec on untrusted paths; TACACS+ is for device administration, RADIUS for network access.','No dead-server detection means each request waits for every timeout before failing over — users see 30+ s logins.'],'dot1x-nac'),
 W('nac-vlans','Why guest, auth-fail and critical VLANs','network',
  ['Devices that fail the check still get somewhere safe (a guest network), and if the server is down, staff are not locked out.','A failed login or a server outage would leave the port completely dead.'],
  ['Guest VLAN: no supplicant at all; auth-fail VLAN: wrong credentials; critical VLAN: RADIUS unreachable — the switch authorizes locally until the server returns (and re-authenticates then).','No critical VLAN: a RADIUS outage is a campus outage; guest VLAN with internal access defeats NAC.'],
  ['Critical VLAN with voice critical (so phones keep working) and re-authentication on server-alive; guest/auth-fail VLANs internet-only via ACL/firewall; in closed mode prefer dACLs over VLAN changes for faster, DHCP-safe policy.','Changing VLAN after DHCP leaves the client with the old address until it renews — use short leases or dACLs.'],'dot1x-nac'),
 W('igmp','Why IGMP joins','network',
  ['A TV or PC tells the network "I want this channel", and only then does the video come to it.','Video would either reach nobody or be sent everywhere.'],
  ['Hosts send IGMP membership reports for a group; the last-hop router (the DR) learns there is a receiver and joins the tree toward the source. Leaves (IGMPv2) or timeouts stop the stream.','A host that never joins sees nothing even though the stream is running.'],
  ['IGMPv2 has a querier per LAN (lowest IP) that refreshes membership; v3 adds source filtering (SSM). Group → MAC mapping (01:00:5e + low 23 bits) is 32:1 ambiguous, so switches may forward overlapping groups.','No querier on a LAN: snooping tables age out and streams stop after a few minutes.'],'multicast-video'),
 W('igmp-snooping','Why IGMP snooping','network',
  ['The switch listens to which ports asked for the video and sends it only there, instead of to every port.','Every device on the switch receives the video stream, wasting bandwidth and slowing everyone down.'],
  ['The switch snoops IGMP reports and keeps a per-VLAN table of member ports plus multicast-router ports; the group is forwarded only to those. Without snooping, multicast is flooded like broadcast.','One HD stream flooded to 48 ports is 48 × the traffic; Wi-Fi APs in the VLAN suffer most.'],
  ['Snooping needs a querier in the VLAN (a router or ip igmp snooping querier) to keep tables alive; mrouter ports are learned from PIM hellos/queries; fast-leave on single-host ports stops the stream immediately.','Snooping without a querier: membership ages out and receivers drop after ~260 s.'],'multicast-video'),
 W('pim-sm','Why PIM sparse mode and a rendezvous point','network',
  ['Routers build a delivery tree only toward the places that asked for the video, meeting first at an agreed router (the RP).','Without it, multicast either stays on one LAN or floods everywhere.'],
  ['Receivers\' routers send (*,G) joins toward the RP; the source\'s router registers to the RP; the RP joins toward the source, then last-hop routers switch to the shortest-path (S,G) tree.','No RP configured (or different RPs on different routers): joins go nowhere and nobody receives.'],
  ['PIM uses the unicast table for RPF; static RP vs Auto-RP/BSR; anycast RP with MSDP for redundancy; SSM (232/8) skips the RP entirely with IGMPv3. spt-threshold 0 switches immediately; infinity keeps traffic on the shared tree.','An RP that is not on the unicast path adds latency; register suppression failures cause duplicate packets.'],'multicast-video'),
 W('rpf','Why the RPF check','network',
  ['A router only accepts the video if it arrives on the port it would use to send traffic back to the source — this stops loops.','Copies could circle forever and multiply.'],
  ['Reverse path forwarding: multicast is accepted only on the interface that the unicast route to the source (or RP) uses. If that interface does not run PIM, the join cannot go out and the RPF check fails.','Unicast routing and PIM disagree (PIM missing on the RPF interface): the tree breaks there even though pings work.'],
  ['RPF follows the unicast RIB (or a separate multicast RIB / static mroute); asymmetric unicast routing moves the RPF interface; ECMP picks the highest PIM neighbor by default.','Enabling PIM on only some links: RPF points at the link without PIM and the stream stops at that router.'],'multicast-video'),
 // ---------------------------------------------------------------- physical
 W('cable-category','Why this cable category','physical',
  ['A better cable carries more data without errors. Cat6 is the safe choice for a normal office.','A cheap or old cable may work slowly, drop out, or not reach the far desk.'],
  ['Cat5e is rated for 1 Gb/s to 100 m; Cat6A for 10 Gb/s to 100 m; PoE adds heat, which thicker conductors handle better.','You pull cable once and keep it for 15 years: under-spec cable caps every future upgrade (2.5/5/10G, Wi-Fi 7 APs).'],
  ['Category sets bandwidth (250 MHz Cat6, 500 MHz Cat6A) and alien-crosstalk margin; 10GBASE-T needs Cat6A for 100 m, Cat6 only ~55 m; PoE++ bundles derate with temperature (TIA TSB-184-A).','Marginal channels pass link-up but fail certification (NEXT/RL), causing CRC errors under load and PoE heating at high bundle counts.'],'patch-panel-cabling'),
 W('fiber-type','Why this fiber type','physical',
  ['Fiber uses light, so it goes much farther than copper and ignores electrical noise.','Copper stops at 100 m; between buildings or floors it would not even link.'],
  ['Multimode (OM3/OM4, aqua) is cheap for short runs inside a building; single-mode (OS2, yellow) for kilometres and future speeds.','Mixing multimode optics with single-mode fiber (or the reverse) gives no light or a flapping link.'],
  ['OM4 reaches 100 m at 100G-SR4 / 400 m at 10G-SR; OS2 with LR optics 10 km. Single-mode cost moved to the optics, so new campus backbones go OS2 for 400G/800G headroom.','A wavelength or fiber-type mismatch shows as Rx power far below the receiver sensitivity in the DOM readings.'],'optics-101'),
 W('optic-reach','Why this optic','physical',
  ['The optic is the little light module in the port; it must match the distance and the fiber.','Wrong optic = no link, even with a perfect cable.'],
  ['SR for short multimode runs, LR for single-mode up to 10 km, DAC copper for a few metres inside a rack (cheapest, lowest power).','A DAC across the room will not reach; an LR optic on multimode overloads or fails.'],
  ['Budget the link: transmit power − fiber loss (dB/km) − connector/splice loss must stay above receiver sensitivity with margin (typically about 3 dB); DAC/AOC trade reach for cost and power per port.','Over budget the link flaps with FEC errors; too hot (a 40–80 km ER or ZR optic on a short patch) can saturate the receiver — use an attenuator.'],'optics-101'),
 W('patch-panel','Why a patch panel','physical',
  ['The long cable from each desk ends on a panel; short patch cords connect the panel to the switch.','Without it, every move means re-running long cables and the rack becomes a tangle.'],
  ['The permanent link (wall to panel) is tested once and never touched; changes happen with patch cords. This is TIA-568 structured cabling.','Plugging horizontal cable straight into switches stresses the solid core and makes swaps risky.'],
  ['Structured cabling separates permanent links (certified channel) from equipment cords; cross-connect vs inter-connect is a choice between flexibility and density.','Direct terminations void cable certification and make MACs (moves/adds/changes) a cutover event.'],'patch-panel-cabling'),
 W('labels','Why label both ends','physical',
  ['A label tells you where the other end goes, without tracing the cable.','At 2 a.m. with something broken, an unlabeled cable means guessing — and unplugging the wrong one.'],
  ['TIA-606-C labels give every end a unique, readable identifier (space.rack-U:port), the same on both ends.','Unlabeled plant turns every change into a trace job and hides wrong patches.'],
  ['TIA-606-C class 2+ identifiers map to the cable database; labels must survive heat and be machine-printed, both ends identical, within 300 mm of the termination.','Outages from mis-patched cables are the most common human-error cause in DC incident reviews.'],'trace-cable'),
 W('ab-power','Why two power feeds (A and B)','physical',
  ['Each power supply plugs into a different power strip, fed by a different circuit.','If one circuit trips, a device on one feed goes dark.'],
  ['PSU 1 → PDU A, PSU 2 → PDU B, each feed sized to carry the whole rack alone (N+N).','Both cords on the same PDU means one breaker takes the device down; overloaded feeds trip together on failover.'],
  ['A/B feeds from separate UPS paths give concurrent maintainability (Tier III); keep each feed at ≤ 40 % of its breaker rating, so after a failover the survivor carries the whole rack at ≤ 80 % (continuous-load derating).','A rack loaded to 50 % per feed puts the survivor at 100 % on failover — over the 80 % continuous limit — and above that both feeds trip in sequence (cascade).'],'dc-rack-power'),
 W('cable-management','Why cable managers and dressing','physical',
  ['Neat cables are easier to follow, and they don\'t block the air or the devices.','A cable mess hides problems and gets yanked by accident.'],
  ['Horizontal managers between panel and switch, vertical managers at the sides, Velcro (not zip ties), service loops, bend radius respected.','Tight zip ties crush pairs; cables across fans block airflow; no service loop makes repairs impossible.'],
  ['Bend radius ≥ 4× diameter (UTP); fiber ≥ 20× its outside diameter under load (while pulling) and ≥ 10× installed; route power and data on opposite sides; managers sized at 40 % fill for growth.','Bend and crush damage shows as intermittent RL/NEXT failures and fiber macrobend loss.'],'cable-managers'),
 W('airflow','Why front-to-back airflow and blanks','physical',
  ['Cold air goes in the front of every device and hot air out the back. Blank panels stop the hot air sneaking around.','Hot air loops back into the fronts and devices overheat or slow down.'],
  ['All devices in a rack must breathe the same way (port-side intake/exhaust to match the aisle); blanks and brush grommets seal gaps.','One reversed switch blows exhaust into the cold aisle; missing blanks raise inlet temperatures by several degrees.'],
  ['Hot/cold aisle containment with every U sealed keeps supply-return ΔT high; ASHRAE A1 recommends 18–27 °C inlet. Bypass and recirculation are the main PUE losses.','Recirculation forces lower setpoints for the whole room — the cooling plant pays for every missing blank.'],'blanking'),
 W('grounding','Why grounding and bonding','physical',
  ['A ground wire gives stray electricity a safe path, protecting people and equipment.','A fault could make the rack itself electrified, or damage devices.'],
  ['Every rack bonds to the room busbar (TGB/SBB), which bonds to the building\'s main busbar (TMGB) — TIA-607-C.','Ungrounded racks pick up noise and are a shock hazard; lightning and faults find a path through your equipment.'],
  ['Equalised potential across racks avoids ground loops on shielded cabling; bonding conductors ≥ 6 AWG (TIA-607), sized up with length; ≤ 0.1 Ω across a connection is a common BICSI test value when troubleshooting, not a design rule.','Shielded cabling without bonding becomes an antenna; potential differences damage interfaces.'],'grounding'),
 W('console','Why a console cable','physical',
  ['A new device has no network settings yet; the console cable talks to it directly.','Without it you cannot set up a factory-new device, or fix one whose network config is broken.'],
  ['Out-of-band access: 9600 8N1 over rollover or USB-C works even when the network is down.','A typo in the management config can lock you out remotely — console is the recovery path.'],
  ['Console servers per row give OOB access to every console for ZTP failures, ROMMON recovery and break-glass.','Without OOB, a fabric outage needs a truck roll to fix the very devices you can\'t reach.'],'console-in'),
 W('poe','Why PoE','physical',
  ['The same cable carries data and power to phones, cameras and Wi-Fi access points.','Every phone and AP would need a power socket nearby.'],
  ['802.3af/at/bt classes give 15/30/60/90 W per port; the switch budget must cover every device.','An overloaded budget leaves the last devices unpowered or rebooting.'],
  ['Plan the power budget with headroom and per-class allocation vs actual draw (LLDP-MED negotiation); heat rises in large PoE bundles.','Over-budget switches shed ports by priority — pick which ones die first.']),
 W('rack-placement','Why this rack position','physical',
  ['Heavy things go low, patch panels near the switch they serve.','Top-heavy racks tip; long patch cords tangle.'],
  ['Servers and UPS at the bottom, network at the top near the cable trays, panel next to its switch with a manager between.','Bad placement means long, crossing cords and a rack that blocks airflow.'],
  ['Elevation drives cord lengths, weight distribution and airflow zoning; reserve U for growth and keep the network row aligned to tray drops.','Re-racking later needs a maintenance window.'],'rack-mount'),
 // ---------------------------------------------------------------- network
 W('network','Why connect devices into a network','network',
  ['Connected devices can share files, printers and the internet instead of each working alone.','Every computer is an island: you carry files on a USB stick and each needs its own printer and internet line.'],
  ['A network is shared infrastructure: one internet connection, one file server, one printer — reached by every device through switches and routers.','Duplicated resources and no central management, backup or security.'],
  ['Design starts from what must talk to what (flows), then failure domains, addressing and policy; the topology follows the requirements.','Ad-hoc growth produces flat, fragile networks that are hard to secure and troubleshoot.']),
 W('switch','Why a switch','network',
  ['A switch lets many devices plug into one place and talk to each other.','Without one, you could only connect two computers with a single cable.'],
  ['A switch learns which device (MAC address) is on which port and forwards frames only there, so devices don\'t hear each other\'s traffic.','A hub (or no switch) shares the bandwidth and floods everything everywhere.'],
  ['Switching is layer 2: MAC learning, VLAN separation, STP loop prevention and line-rate forwarding in hardware.','Without VLANs and STP a switched network becomes one large, fragile broadcast domain.']),
 W('router','Why a router','network',
  ['A router connects different networks — like your home to the internet.','Your network could talk to itself but never reach the internet or another office.'],
  ['Routers forward packets between subnets using a routing table; each network has its own address range and the router is the gateway.','Without routing, every device must sit in one subnet — no separation and no internet.'],
  ['Layer-3 boundaries contain broadcasts and failures, enable policy (ACLs/NAT) and scale with summarisation and dynamic routing.','A single flat layer-2 network does not scale past a few hundred hosts.']),
 W('ip-address','Why every device needs an IP address','network',
  ['An IP address is like a street address: it lets other devices send data to this one.','Without it, the device is on the cable but nobody can reach it.'],
  ['Address + subnet mask decide which devices are local (same network) and which need the router.','Wrong mask = devices that think they\'re local but aren\'t, and pings that half work.'],
  ['Addressing plans summarise per site/VLAN (one /16 per site, /24 per VLAN) so routing stays small and ACLs stay readable.','Ad-hoc addressing makes summarisation impossible and every new site a routing-table event.']),
 W('gateway','Why a default gateway','network',
  ['The gateway is the door out of your local network — usually the router.','Without it, you can talk to neighbours but not to the internet or other networks.'],
  ['Hosts send anything outside their subnet to the gateway\'s MAC; the gateway routes it on.','A wrong gateway sends traffic to a device that can\'t route — local works, everything else fails.'],
  ['Make the gateway redundant (HSRP/VRRP virtual IP) so a router failure does not strand hosts that cache one MAC.','A single physical gateway is a single point of failure for the whole VLAN.']),
 W('arp','Why ARP (IP to MAC address)','network',
  ['Ethernet delivers frames on your local network by hardware (MAC) address, not IP. ARP asks the local network "who has this IP?" so your PC knows which MAC to send the frame to.','Without an ARP reply, your PC cannot build an Ethernet frame and the packet never leaves the port.'],
  ['ARP (RFC 826) resolves an IPv4 next hop on the same broadcast domain to a 48-bit MAC address. For remote subnets, a host ARPs for its default gateway — never for the distant server — because routers rewrite the Layer-2 header at every hop.','A wrong gateway IP means ARP asks for an address nobody owns: local pings work, while routed traffic fails with no ARP reply (Destination host unreachable).'],
  ['ARP broadcasts stay within a Layer-2 domain (with proxy ARP under RFC 1027, a router answers locally with its own MAC rather than forwarding the broadcast). Use gratuitous ARP on failover to update stale neighbor caches, and Dynamic ARP Inspection (DAI) backed by DHCP snooping to protect Layer-2 access segments from spoofing.','Unchecked ARP spoofing redirects VLAN traffic through an attacker (MITM), stale caches blackhole failover traffic, and oversized L2 domains burn CPU on broadcast floods.']),
 W('vlan','Why VLANs','network',
  ['A VLAN splits one switch into separate groups, like walls between rooms.','Everyone shares one big room: guests see staff PCs, and a problem anywhere is felt everywhere.'],
  ['Each VLAN is its own broadcast domain and subnet; traffic between VLANs must go through a router or firewall, where you apply policy.','Flat networks spread broadcasts and malware, and you cannot filter staff from guests or cameras.'],
  ['VLAN per function/security zone keeps L2 failure domains small and maps cleanly to firewall zones and QoS trust boundaries.','Large L2 domains amplify STP events and ARP/ND storms.'],'vlans-access'),
 W('trunk','Why a trunk between switches','network',
  ['One cable can carry many VLANs if each frame wears a tag saying which VLAN it belongs to.','You would need one cable per VLAN between switches.'],
  ['802.1Q trunks tag frames with a VLAN ID; allow only the VLANs that need to cross.','A missing VLAN on the allowed list cuts those users off on the far switch — a classic outage.'],
  ['Prune allowed VLANs to limit flooding and STP scope; set a dedicated unused native VLAN and match it on both ends.','Allow-all trunks extend every failure domain everywhere.'],'trunk-native'),
 W('native-vlan','Why the native VLAN must match','network',
  ['One VLAN on a trunk travels without a tag; both ends must agree which one.','Traffic from one VLAN pops out in another on the far side.'],
  ['A native VLAN mismatch merges two VLANs and CDP warns about it; use an unused VLAN as native.','VLAN leaking breaks DHCP and security boundaries.'],
  ['Mismatch enables VLAN hopping (double tagging); tag the native VLAN or park it on an unused ID.','Security boundary bypass through double-tagged frames.'],'ts-trunk-vlans'),
 W('stp','Why spanning tree','network',
  ['Spare cables between switches are good for backup, but they make loops. Spanning tree switches off the spare until it\'s needed.','A loop floods the network in seconds and everything stops.'],
  ['STP elects a root bridge and blocks redundant ports; choose the root (distribution) so traffic takes sensible paths.','A random root (an old access switch) sends traffic the long way; no STP = broadcast storm.'],
  ['RSTP proposal/agreement makes point-to-point links converge in well under a second (edge and shared links fall back to timers, so allow up to a few seconds); root placement and per-VLAN priorities shape forwarding; BPDU guard protects edges.','Root on access, or a rogue switch winning the election, reroutes the campus.'],'stp-root-portfast'),
 W('portfast','Why PortFast and BPDU guard on edge ports','network',
  ['PC ports can start working immediately because a PC never makes a loop.','PCs wait ~30 seconds for a link and DHCP times out on boot.'],
  ['PortFast skips listening/learning on access ports; BPDU guard shuts the port if a switch is plugged in.','Without BPDU guard, someone\'s desk switch can become the root or create a loop.'],
  ['Edge ports don\'t generate TCNs, so MAC tables aren\'t flushed whenever a PC reboots.','Constant topology changes flush CAM tables and cause flooding.'],'stp-root-portfast'),
 W('hsrp','Why HSRP (a shared gateway)','network',
  ['Two routers share one gateway address, so if one breaks, the other answers and PCs don\'t notice.','If the single gateway breaks, every PC on that network loses the internet until someone fixes it.'],
  ['The active router owns the virtual IP and MAC; the standby takes over after the hold time (10 s default). Priority decides who becomes active, and only with preempt (off by default) does a higher priority take the role back.','No preempt: after a repair the backup keeps the role. Equal priorities: the highest IP wins only when both start together — afterwards the incumbent stays active.'],
  ['Tune hello/hold (1/3 s) or use BFD for sub-second detection; track uplinks to decrement priority; align HSRP active with the STP root to avoid traffic tromboning.','Default 10 s hold drops calls; misaligned active/root doubles inter-switch traffic.'],'hsrp-tracking'),
 W('etherchannel','Why EtherChannel (LACP)','network',
  ['Two cables are bundled into one bigger, sturdier link.','Spanning tree would block one of the two cables — you pay for two and use one.'],
  ['LACP bundles members into one logical port: STP sees one link, traffic spreads across members, a member failure costs bandwidth, not connectivity.','Mismatched member settings suspend ports; static "on" mode can loop if one side isn\'t bundled.'],
  ['Load balancing hashes on src/dst MAC/IP/L4 ports per flow; choose the hash to avoid polarisation; LACP fast rate detects failures in 3 s instead of 90 s.','A single elephant flow can\'t exceed one member\'s speed.'],'etherchannel-lacp'),
 W('nat','Why NAT','network',
  ['Your home has one public internet address; NAT lets every device share it.','Private addresses (192.168.x.x) can\'t travel on the internet — nothing would get out.'],
  ['PAT rewrites each inside address and port to the outside address and a unique port, and translates replies back.','No NAT = no internet for private hosts; wrong inside/outside marking = translations never happen.'],
  ['Per-egress NAT (one translation rule per outside interface) keeps return traffic on the provider that owns the address; NAT state also breaks protocols with embedded addresses without ALGs.','Bound to one circuit, NAT fails when that provider dies even if the route moved.'],'nat-pat'),
 W('acl','Why an ACL','network',
  ['An ACL is a list of allowed and blocked traffic, like a guest list at the door.','Everyone can reach everything — guests can open your file server.'],
  ['Rules are checked top-down and end with an implicit deny; place extended ACLs close to the source.','A rule in the wrong order (or the wrong direction) blocks good traffic or lets bad traffic through.'],
  ['Stateful zone policy beats stateless ACLs for return traffic; object groups keep rules maintainable; log denies to see what you broke.','Stateless ACLs need return-traffic rules that open more than intended.'],'acl-extended'),
 W('dhcp','Why DHCP','network',
  ['DHCP hands out addresses automatically, so nobody types them by hand.','Every device needs a person to set an address, and duplicates happen.'],
  ['A pool per VLAN with gateway and DNS options; exclude statically assigned addresses.','Overlapping pools or a missing exclusion create duplicate IPs.'],
  ['Centralise with a relay on each gateway ({{dhcp-relay|a DHCP relay per gateway}}) and protect with DHCP snooping; size leases to device churn.','A rogue DHCP server can redirect a whole VLAN.'],'dhcp-relay'),
 W('dhcp-relay','Why a DHCP relay','network',
  ['The DHCP server lives in another network; the relay passes the requests along.','Clients shout for an address but nobody in their network answers.'],
  ['DHCP discovers are broadcasts that don\'t cross routers; the relay on the gateway ({{dhcp-relay|a DHCP relay}}) forwards them as unicast with the gateway address (giaddr) so the server picks the right pool.','A helper on the wrong SVI or no pool for that giaddr = no address.'],
  ['Relay agent information (option 82) carries port/switch identity for policy; redundant helpers point at two servers.','Single helper = single point of failure for every new lease.'],'dhcp-relay'),
 W('dns','Why DNS','network',
  ['DNS turns names into addresses, like a phone book.','You would have to remember every server\'s numbers.'],
  ['Clients ask their configured DNS server; records map names to addresses.','A wrong DNS server makes "the internet down" while IP pings work.'],
  ['Split-horizon views, low TTLs before migrations, and redundant resolvers decide failover speed.','High TTLs pin clients to dead addresses after a failover.'],'name-things'),
 W('ssh','Why SSH instead of Telnet','network',
  ['SSH scrambles what you type, so nobody can read your password on the wire.','With Telnet, anyone capturing traffic sees your password.'],
  ['SSH v2 needs a hostname, domain, RSA key and local users; restrict VTY lines to SSH.','Telnet left enabled is an open door; without per-user local accounts everyone shares one password.'],
  ['AAA with TACACS+/RADIUS, per-user authorization and accounting, management ACLs on the VTYs, management VRF.','Shared local admin accounts make audits and revocation impossible.'],'secure-ssh'),
 W('svi','Why an SVI (layer-3 switch)','network',
  ['The switch itself becomes the gateway for each VLAN.','Traffic between VLANs would have to go out to a separate router and back.'],
  ['One VLAN interface per VLAN ({{svi|a VLAN interface with the gateway address|vlan=10}}) with routing enabled ({{ip-routing|IP routing on}}): inter-VLAN routing at switch speed.','Without routing enabled ({{ip-routing|IP routing}}) the VLAN interfaces answer pings but nothing routes between them.'],
  ['Routing at distribution keeps L2 domains small and lets you summarise upstream; pair with HSRP for redundancy.','Centralised router-on-a-stick becomes the bottleneck at campus scale.'],'l3-switch-svi'),
 W('router-on-a-stick','Why router-on-a-stick','network',
  ['One router port carries several VLANs, each to its own little "virtual port".','You would need one router port per VLAN.'],
  ['One 802.1Q-tagged subinterface per VLAN on a trunk; fine for small sites.','All inter-VLAN traffic crosses one link twice — it caps throughput.'],
  ['OK for branches; at scale move routing to an L3 switch (SVIs) so east-west traffic stays local.','Hairpinning doubles utilisation on the trunk.'],'router-on-a-stick'),
 W('static-route','Why a static route','network',
  ['You tell the router the way to a network by hand.','The router doesn\'t know that network exists, so it drops the traffic.'],
  ['Simple, predictable, no protocol overhead — great for small networks and stub sites.','Every change must be made by hand on every router; a failed link is not routed around.'],
  ['Use statics at the edge (default to the ISP, stubs) and floating statics (higher AD) for backup; anything meshed wants a protocol.','Statics scale as O(routers × prefixes) and never converge on their own.'],'static-routes'),
 W('default-route','Why a default route','network',
  ['"If you don\'t know where to send it, send it here" — usually toward the internet.','Any address the router doesn\'t know about gets dropped.'],
  ['0.0.0.0/0 matches everything; longer matches still win.','No default on the edge = no internet; a default pointing the wrong way creates loops.'],
  ['Originate the default route from the edge into the IGP conditionally, so a dead uplink withdraws it.','An unconditional default blackholes traffic when the ISP is down.'],'static-routes'),
 W('floating-static','Why a floating static route','network',
  ['A backup route that waits quietly until the main one disappears.','When the main link dies, traffic has nowhere to go.'],
  ['Same prefix with a higher administrative distance (e.g. 10): installed only if the better route leaves the table.','Equal distances load-share instead of standing by; a route that never leaves (interface stays up) never fails over.'],
  ['Pair with probe-based tracking (IP SLA on Cisco, RPM on Junos) so failures beyond the next hop also remove the primary.','Without tracking, an upstream failure keeps the primary installed — a blackhole.'],'dual-isp-campus'),
 W('rip','Why RIP (and why not)','network',
  ['Routers tell their neighbours which networks they know, counting hops.','Without any routing, routers only know the networks plugged straight into them.'],
  ['Distance-vector, hop count ≤ 15, updates every 30 s; easy to configure, slow to converge.','On a bigger network, RIP takes minutes to recover from a failure and can\'t see link speed.'],
  ['Count-to-infinity mitigated by split horizon/poison reverse/hold-down; invalid 180 s, flush 240 s; acceptable only for tiny or legacy networks.','Minutes-long blackholes after silent failures; 15-hop limit.'],'rip-v2'),
 W('ospf','Why OSPF','network',
  ['Routers share maps of the whole network, so each can work out the best path itself — and quickly find another when a link breaks.','Without a routing protocol, every path change is manual.'],
  ['Link-state: every router floods link-state updates and runs SPF; cost follows bandwidth; areas keep it scalable; open standard (any vendor).','Statics everywhere don\'t reroute; RIP is slow and ignores bandwidth.'],
  ['LSA types 1/2 (intra-area), 3 (summary), 5/7 (external); SPF throttling (start/hold/max), hello/dead 10/40 s or BFD; area design and summarisation bound LSDB size.','Flat single-area designs with hundreds of routers recompute SPF on every flap.'],'ospf-single-area'),
 W('eigrp','Why EIGRP','network',
  ['Like OSPF, it finds paths automatically, and it often has a backup path ready instantly.','Without it (or another protocol) you would type every route by hand and fix them yourself when links break.'],
  ['Advanced distance-vector (DUAL): keeps feasible successors so failover can be immediate; Cisco-centric.','Multi-vendor networks can\'t run it everywhere.'],
  ['Composite metric (bandwidth, delay), feasibility condition guarantees loop-free backups, stub routing limits queries; now an informational RFC but effectively Cisco-only.','Query storms without stubs/summaries in large designs.'],'eigrp-basics'),
 W('bgp','Why BGP','network',
  ['BGP is how different organisations (your ISPs, the internet) exchange routes — and how big data centers route between racks.','Your providers would not know where your network is, and you could not choose which provider your traffic uses.'],
  ['Path-vector between autonomous systems; policy (local-pref, AS-path, MED) decides paths, not just distance; eBGP between orgs, iBGP inside.','With two ISPs and statics you can\'t control inbound traffic or announce your own addresses; an IGP at 100+ leaves floods too much state.'],
  ['Per-leaf ASNs with eBGP (RFC 7938) give simple failure domains and ECMP; BFD for sub-second detection; communities and prefix filters for policy and safety.','Without filters you can leak routes between providers; default 180 s hold time without BFD is slow.'],'dc-ecmp-plane-failure'),
 W('ecmp','Why ECMP','network',
  ['Several equally good paths are used at the same time, like several lanes on a highway.','One path carries everything while the others sit idle.'],
  ['Routers hash each flow onto one of the equal-cost next hops; a path failure removes just that next hop.','Without ECMP a single uplink is the bottleneck and the failure domain.'],
  ['Hash polarisation (same hash at every tier) concentrates traffic; resilient hashing limits flow reshuffles on member changes.','Polarised hashes leave links idle and others congested.'],'dc-ecmp-plane-failure'),
 W('vxlan','Why VXLAN/EVPN','network',
  ['It lets a VLAN stretch across a big routed data center.','You\'d need one huge layer-2 network, with all its risks.'],
  ['VXLAN tunnels L2 over the routed underlay (VNI ↔ VLAN); EVPN (BGP) distributes MAC/IP reachability instead of flooding.','Stretching VLANs with trunks recreates big STP domains.'],
  ['Symmetric IRB with L3VNIs, anycast gateways, ARP suppression; underlay MTU ≥ 1550 (VXLAN adds 50 bytes).','Underlay MTU too small silently drops large frames.']),
 W('ssid','Why separate SSIDs mapped to VLANs','network',
  ['Each Wi-Fi name leads to its own network: one for you, one for guests.','Guests join your main network and see your devices.'],
  ['SSID → VLAN mapping on the AP; WPA2/WPA3 per SSID.','A wrong mapping drops wireless users into the wrong subnet.'],
  ['Few SSIDs (each costs airtime via beacons); use 802.1X with dynamic VLANs for per-user policy where available.','Too many SSIDs waste 10–20 % airtime.']),
 W('guest-isolation','Why guest isolation','network',
  ['Guests can use the internet but can\'t see your computers.','A visitor\'s laptop with malware can reach your PCs and printers.'],
  ['Guest VLAN/network with a policy: internet only, no RFC1918 destinations; client isolation on the AP.','Guest-to-LAN reachability is the most common SMB security gap.'],
  ['Isolate at L2 (client isolation/PVLAN) and L3 (zone policy); rate-limit and captive portal for accountability.','Isolation only at L3 still lets guests attack each other.']),
 W('qos','Why QoS for voice','network',
  ['Voice packets get to skip the queue, so calls stay clear when the link is busy.','Big downloads make calls choppy.'],
  ['Classify (DSCP EF), queue (LLQ priority), and police; trust markings only at the edge you control.','Without priority queuing, voice waits behind bulk traffic and jitter ruins calls.'],
  ['LLQ with a policer caps EF to avoid starving others; shape to the provider rate so queuing happens where your policy is.','Queueing in the provider\'s cloud ignores your markings.'],'qos-voice'),
 W('ipsec','Why IPsec tunnels','network',
  ['A private, scrambled tunnel across the internet between your sites.','Site-to-site traffic would cross the internet in the clear.'],
  ['IKE agrees keys; ESP encrypts; VTIs make the tunnel a routable interface.','Mismatched proposals keep the tunnel down; MTU/MSS problems hang large transfers.'],
  ['Route-based VTIs with dynamic routing scale better than policy-based selectors; clamp MSS (1360) for the ESP overhead.','Policy-based meshes explode in selector count.'],'sdwan-branch'),
 W('sdwan','Why SD-WAN','network',
  ['Use two internet links together and send each kind of traffic over whichever is better right now.','One link carries everything; when it gets bad, calls suffer until someone changes the config.'],
  ['Health checks measure latency/jitter/loss per path; rules steer classes (voice, SaaS) onto paths meeting their SLA.','Routing alone only reacts to a link being down, not to it being bad.'],
  ['Per-application SLA steering with probes, FEC/duplication for voice, local breakout; policy routing plus probe tracking is the manual approximation.','PBR can\'t measure jitter or compare paths; it only flips on reachability.']),
 W('firmware','Why upgrade firmware before go-live','network',
  ['New devices often ship with old software; updating first fixes known bugs and security holes.','You go live with bugs that were fixed long ago — and have to take an outage later to upgrade.'],
  ['Stage the approved release (verify the image hash), install, reload, then configure: one maintenance window instead of two.','Mixed versions behave differently (features, CLI, defaults) and complicate troubleshooting.'],
  ['Standardise on a golden release per platform; install mode/ISSU where supported; check the release notes for field notices before upgrading.','Unvetted releases bring regressions; unpatched releases carry PSIRT vulnerabilities.'],'firmware-upgrade'),
 W('verify','Why test before you call it done','network',
  ['A quick test (like a ping) proves it really works before people depend on it.','Users find the problem for you — usually at the worst time.'],
  ['Verify each path and each policy: what must work (reach) and what must be blocked; test failover by actually failing things.','Untested backups and blocks are assumptions, not features.'],
  ['Acceptance tests (reachability matrix, failover with timings, burn-in) are the handover evidence; automate them so they can be re-run after every change.','Without a baseline you cannot tell a regression from normal behaviour.']),
 W('save-config','Why save the configuration','network',
  ['Changes live in memory until you save them.','A power cut erases everything you configured.'],
  ['Saving ({{save|saving the running configuration}}) writes the config used at boot.','The device boots with yesterday\'s config after a reload.'],
  ['Archive configs off-box (TFTP/SCP, Git) and use commit-confirm/rollback on platforms that support it.','No off-box backup = rebuild from memory after hardware replacement.']),
];
for(const w of WHY){const cs=citesFor('why',w.topic);if(cs.length)w.cite=cs;}
const BY=new Map(WHY.map(w=>[w.topic,w]));
export const whyEntry=(t:WhyTopic)=>BY.get(t);
/** The why / what-if text for a topic at a learner level (expert falls back to intermediate, etc.). */
/** The first-hop redundancy protocol a device runs: HSRP on Cisco IOS/NX-OS, VARP on an Arista MLAG pair, VRRP elsewhere. */
export function fhrpOf(d?:Device):'HSRP'|'VRRP'|'VARP'|undefined{if(!d||!['switch','router','firewall'].includes(d.kind))return;let f='';try{f=flavorOf(d);}catch{return;}
 if(f==='eos')return (d.net as {eos?:{mlag?:unknown}}|undefined)?.eos?.mlag?'VARP':'VRRP';return f==='ios'||f==='nxos'?'HSRP':'VRRP';}
/** Rewrite HSRP wording for VRRP / VARP (roles: active → master, standby → backup; VARP: both switches answer). */
export function fhrpWords(t:string,p:'HSRP'|'VRRP'|'VARP'):string{if(p==='HSRP')return t;
 const r=p==='VARP'?t.replace(/The active router owns the virtual IP and MAC; the standby takes over after the hold time \(10 s default\)\. Priority decides who becomes active, and only with preempt \(off by default\) does a higher priority take the role back\./,'Both switches own the virtual IP and MAC and answer for it at the same time (active-active over MLAG); if one fails the other is already forwarding.')
  .replace(/No preempt: after a repair the backup keeps the role\. Equal priorities: the highest IP wins only when both start together — afterwards the incumbent stays active\./,'Different virtual MACs or addresses on the two switches: hosts flip between them and ARP breaks.')
  :t.replace(/the hold time \(10 s default\)/,'the master-down interval (≈ 3.6 s at priority 100: 3 × 1 s + skew)').replace(/only with preempt \(off by default\) does a higher priority take the role back/,'VRRP preempts by default, so a higher priority takes the role back').replace(/\bTune hello\/hold \(1\/3 s\)/,'Tune the advertisement interval');
 return r.replace(/HSRP active/g,p==='VARP'?'the VARP gateway':'VRRP master').replace(/\bactive router\b/g,p==='VARP'?'gateway':'master').replace(/\bthe standby\b/g,p==='VARP'?'the other switch':'the backup').replace(/\bwho is active\b/g,'who is master').replace(/\bHSRP\b/g,p);}
export function whyFor(t:WhyTopic,level:LearnerLevel='beginner',device?:Device,o:{fhrp?:'HSRP'|'VRRP'|'VARP'}={}):{topic:WhyTopic;title:string;why:string;whatIf:string;kind:WhyEntry['kind'];level:LearnerLevel;/** one-line, level-specific teaser for the collapsed chip */teaser:string;more?:string;/** sources (truth audit) */cite?:Cite[]}|undefined{
 const w0=BY.get(t);if(!w0)return;const proto=o.fhrp??fhrpOf(device)??'HSRP';
 const w=proto==='HSRP'?w0:{...w0,title:fhrpWords(w0.title,proto),beginner:{why:fhrpWords(w0.beginner.why,proto),whatIf:fhrpWords(w0.beginner.whatIf,proto)},intermediate:{why:fhrpWords(w0.intermediate.why,proto),whatIf:fhrpWords(w0.intermediate.whatIf,proto)},expert:{why:fhrpWords(w0.expert.why,proto),whatIf:fhrpWords(w0.expert.whatIf,proto)}};
 const d0=w[level]??w.intermediate;const d={why:vendorize(d0.why,device),whatIf:vendorize(d0.whatIf==='—'?w.intermediate.whatIf:d0.whatIf,device)};const whatIf=d.whatIf;
 const first=d.why.split(/(?<=[.:;])\s/)[0];const teaser=first.length>90?first.slice(0,87).replace(/\s+\S*$/,'')+'…':first;
 return {topic:t,title:w.title,why:d.why,whatIf,kind:w.kind,level,teaser,...(w.more?{more:w.more}:{}),...(w0.cite?{cite:w0.cite}:{})};
}

// ---------------------------------------------------------------- detection
const RULES:[RegExp,WhyTopic][]=[
 [/local-preference|local-pref|as-path prepend|\bprepend\b|\bMED\b|set metric|best[- ]path/i,'bgp-attributes'],[/route-reflector|\broute reflector|cluster-id|\bRR-\d/i,'route-reflector'],[/next-hop-self/i,'next-hop-self'],
 [/route-target|\brd \d|route distinguisher|\bRT\b/i,'rd-rt'],[/vpnv4|MP-BGP|address-family ipv4 vrf/i,'mp-bgp'],[/mpls ip|\bLDP\b|\bMPLS\b|label/i,'mpls-ldp'],[/\bvrf\b|VRF/i,'vrf'],
 [/\bmab\b|\bMAB\b|MAC authentication/i,'mab'],[/radius|RADIUS|aaa /i,'radius'],[/guest vlan|critical|auth-fail|authentication event/i,'nac-vlans'],[/dot1x|802\.1X|authentication port-control|EAP/i,'dot1x'],
 [/igmp snooping|snoop/i,'igmp-snooping'],[/\bIGMP\b|igmp join|join-group/i,'igmp'],[/\bRPF\b|reverse path/i,'rpf'],[/\bpim\b|PIM|rendezvous|\bRP\b|multicast-routing/i,'pim-sm'],
 [/\bstandby \d+|\bHSRP\b|\bvrrp\b/i,'hsrp'],[/channel-group|EtherChannel|\bLACP\b|port-channel/i,'etherchannel'],[/spanning-tree (vlan .* root|mode)|\broot (primary|secondary)\b|\bSTP\b/i,'stp'],
 [/portfast|bpduguard/i,'portfast'],[/native vlan/i,'native-vlan'],[/switchport mode trunk|trunk allowed|\btrunk\b/i,'trunk'],[/switchport access vlan|\bvlan \d+\b|\bVLANs?\b/i,'vlan'],
 [/ip nat|\bNAT\b|\bPAT\b|masquerade/i,'nat'],[/access-list|ip access-group|\bACL\b|firewall policy|zone/i,'acl'],[/ip helper-address|relay/i,'dhcp-relay'],[/ip dhcp pool|\bDHCP\b|ipconfig \/renew/i,'dhcp'],
 [/ip dns|ip name-server|nslookup|\bDNS\b/i,'dns'],[/ip ssh|transport input ssh|crypto key generate/i,'ssh'],[/interface vlan|\bSVI\b|ip routing/i,'svi'],[/encapsulation dot1q/i,'router-on-a-stick'],
 [/router ospf|\bOSPF\b/i,'ospf'],[/router eigrp|\bEIGRP\b/i,'eigrp'],[/router rip|\bRIP\b/i,'rip'],[/router bgp|\bBGP\b|\beBGP\b|\biBGP\b/i,'bgp'],[/maximum-paths|\bECMP\b/i,'ecmp'],[/vxlan|\bvni\b|evpn/i,'vxlan'],
 [/ip route 0\.0\.0\.0 0\.0\.0\.0 \S+ \d+|floating|backup default/i,'floating-static'],[/ip route 0\.0\.0\.0|default route|default-gateway/i,'default-route'],[/ip route /i,'static-route'],
 [/crypto|ipsec|phase1|tunnel protection|\bVPN\b/i,'ipsec'],[/system sdwan|SD-WAN|ip sla|route-map .*verify-availability/i,'sdwan'],[/policy-map|service-policy|\bDSCP\b|priority percent|\bQoS\b/i,'qos'],
 [/firmware|software upgrade|image|release/i,'firmware'],[/^verify|\bverify\b|acceptance|burn-in/i,'verify'],[/\bSSID\b|Wi-Fi|wlan/i,'ssid'],[/guest/i,'guest-isolation'],[/copy running-config|write memory|\bsave\b/i,'save-config'],[/ip address|static address|get an address/i,'ip-address'],[/\barp\b|arp -a|show ip arp/i,'arp'],
 [/\bCat ?6A?\b|\bCat ?5e\b|copper|horizontal/i,'cable-category'],[/\bOM[34]\b|\bOS2\b|fiber|fibre|\bMPO\b|\bLC\b/i,'fiber-type'],[/optic|transceiver|\bSFP|\bQSFP|\bDAC\b|\bAOC\b/i,'optic-reach'],
 [/patch panel|keystone|patch cord/i,'patch-panel'],[/label/i,'labels'],[/\bPDU\b|\bPSU\b|A\/B|power feed|power cord/i,'ab-power'],[/cable manager|dress|velcro/i,'cable-management'],
 [/blank|airflow|containment|hot aisle|cold aisle/i,'airflow'],[/ground|bond|TMGB|TGB|SBB/i,'grounding'],[/console/i,'console'],[/\bPoE\b/i,'poe'],[/mount|rack unit|\bU\d+\b|rails?/i,'rack-placement'],
];
/** Topics a piece of text is about (in the order the rules list them, deduplicated). */
export function topicsIn(text:string):WhyTopic[]{const out:WhyTopic[]=[];for(const [re,t] of RULES)if(re.test(text)&&!out.includes(t))out.push(t);return out;}
const PHASE_TOPICS:Record<string,WhyTopic[]>={firmware:['firmware'],verify:['verify'],acceptance:['verify'],failover:['verify'],burnin:['verify'],survey:['rack-placement'],receiving:['rack-placement'],handover:['labels'],base:['ssh'],l3:['static-route'],services:['dhcp'],rack:['rack-placement'],power:['ab-power'],cable:['cable-category'],label:['labels'],inspect:['fiber-type'],certify:['cable-category'],console:['console'],save:['save-config'],l2:['vlan'],endpoints:['ip-address']};
/** Why chips for a guide step: the most specific topics from its title and lines (max `n`), then its phase's default. */
export function whyForStep(step:{topics?:WhyTopic[];title:string;phase?:string;target?:unknown;/** the how-to's gateway protocol (set by the vendor variant) */fhrp?:'HSRP'|'VRRP'|'VARP';why?:string;cli?:string[];ui?:string[];do?:{cli?:{lines:string[];device?:string};ui?:string[];physical?:string[]}},level:LearnerLevel='beginner',n=2,board?:Board){
 const devId=step.do?.cli?.device??(step.target&&typeof step.target==='object'&&'deviceId' in (step.target as object)?(step.target as {deviceId?:string}).deviceId:undefined);const dev=devId?board?.devices.find(x=>x.id===devId):undefined;
 const text=[step.title,...(step.cli??[]),...(step.ui??[]),...(step.do?.cli?.lines??[]),...(step.do?.ui??[]),...(step.do?.physical??[])].join('\n');
 const t=[...(step.topics??[])];for(const x of topicsIn(text))if(!t.includes(x))t.push(x);for(const p of PHASE_TOPICS[step.phase??'']??[])if(!t.includes(p))t.push(p);
 return t.slice(0,n).map(x=>whyFor(x,level,dev,step.fhrp?{fhrp:step.fhrp}:{})!).filter(Boolean);
}
/** Why chips for a port (port card): trunk / access VLAN / EtherChannel member / routed / optic / PoE / console. */
export function whyForPort(b:Board,deviceId:string,port:string,level:LearnerLevel='beginner'){
 const d=b.devices.find(x=>x.id===deviceId);if(!d)return [];const t:WhyTopic[]=[];const i=d.net?.ifaces?.[port] as {channelGroup?:unknown;ip?:string;nat?:string;standby?:unknown;routed?:boolean}|undefined;const prof=d.portProfiles?.[port];
 if(i?.channelGroup)t.push('etherchannel');if(prof?.mode==='trunk')t.push('trunk');else if(prof?.mode==='access')t.push('vlan');
 if(i?.nat)t.push('nat');if(i?.standby)t.push('hsrp');if(i?.ip&&!prof)t.push('ip-address');
 const c=b.cables.find(x=>(x.a.device===deviceId&&x.a.port===port)||(x.b.device===deviceId&&x.b.port===port));
 if(c){const ty=String(c.type??'');if(/^(om|os)/.test(ty)||c.media==='fiber')t.push('fiber-type','optic-reach');else if(/dac|aoc/.test(ty))t.push('optic-reach');else if(/cat/.test(ty))t.push('cable-category');if(c.label===undefined)t.push('labels');}
 if(/^Con/i.test(port))t.push('console');if(/^Pwr/i.test(port))t.push('ab-power');
 return [...new Set(t)].slice(0,3).map(x=>whyFor(x,level,d)!).filter(Boolean);
}
/** Why chips for a device in the inspector (what its role demands physically and logically). */
export function whyForDevice(b:Board,d:Device,level:LearnerLevel='beginner'){
 const t:WhyTopic[]=[];const n=d.net;
 if((typeof d.psus==='number'?d.psus:Array.isArray(d.psus)?d.psus.length:0)>=2||(d.hw?.psus?.length??0)>=2)t.push('ab-power');if(d.rack)t.push('airflow');
 if(n?.ospf)t.push('ospf');if(n?.isis)t.push('isis');if(n?.bgp)t.push('bgp');if(n?.eigrp)t.push('eigrp');if(n?.rip)t.push('rip');if(n?.nat?.loadBalancers?.length)t.push('load-balancer');else if(n?.nat)t.push('nat');if((n?.routes??[]).length)t.push('static-route');
 if(Object.values(n?.svis??{}).some(s=>s.standby))t.push('hsrp');if(Object.keys(n?.vlans??{}).length)t.push('vlan');if(n?.stp)t.push('stp');
 if(d.kind==='patch')t.push('patch-panel','labels');if(d.kind==='workstation'||d.kind==='server')t.push('ip-address','gateway');void ports;
 return [...new Set(t)].slice(0,3).map(x=>whyFor(x,level,d)!).filter(Boolean);
}
