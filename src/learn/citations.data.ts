/* GENERATED from /tmp/atlas/truth/audit.json (AUDIT-1 + AUDIT-2, pilot f404e26 + v49 working tree, checked 2026-12-09) by mapping each claim location to the Handbook card,
   Why topic or message-catalogue entry it sits in. Regenerate rather than edit by hand; corrections applied in v49 carry `fixed`. */
export const AUDIT_CHECKED='2026-12-09';
export const AUDIT_CLAIMS:AuditClaim[]=[
{
"id": "A001",
"area": "BGP best path, RR, next hop, communities",
"claim": "Best-path step 1: highest weight wins (Cisco-local attribute).",
"targets": [
[
"file",
"src/net/bgp.ts:51"
]
],
"url": "https://www.cisco.com/c/en/us/support/docs/ip/border-gateway-protocol-bgp/13753-25.html",
"quote": "1. Prefer the path with the highest WEIGHT. Note: WEIGHT is a Cisco-specific parameter. It is local to the router on which it is configured.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A002",
"area": "BGP best path, RR, next hop, communities",
"claim": "Locally originated paths get weight 32768.",
"targets": [
[
"file",
"src/net/bgp.ts:85"
]
],
"url": "",
"quote": "Not found in the pages opened (Cisco 13753 does not state it in the fetched copy).",
"tier": "secondary",
"verdict": "unverified",
"fix": "Cite the IOS-XE BGP command reference (\"neighbor weight\") or confirm in CML.",
"owner": "learn"
},
{
"id": "A003",
"area": "BGP best path, RR, next hop, communities",
"claim": "Step 2: highest LOCAL_PREF; default 100 (`bgp default local-preference` changes it).",
"targets": [
[
"file",
"src/net/bgp.ts:52"
],
[
"file",
"src/net/bgp.ts:84"
]
],
"url": "https://www.cisco.com/c/en/us/support/docs/ip/border-gateway-protocol-bgp/13753-25.html",
"quote": "…set with the bgp default local-preference command, or to have a value of 100 by default.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A004",
"area": "BGP best path, RR, next hop, communities",
"claim": "Step 3: locally originated (network / redistribute) beats learned.",
"targets": [
[
"file",
"src/net/bgp.ts:53"
]
],
"url": "https://www.cisco.com/c/en/us/support/docs/ip/border-gateway-protocol-bgp/13753-25.html",
"quote": "3. Prefer the path that was locally originated via a network or aggregate BGP subcommand or through redistribution from an IGP.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A005",
"area": "BGP best path, RR, next hop, communities",
"claim": "Step 4: shortest AS_PATH.",
"targets": [
[
"file",
"src/net/bgp.ts:54"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4271.txt",
"quote": "a) Remove from consideration all routes that are not tied for having the smallest number of AS numbers present in their AS_PATH attributes.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A006",
"area": "BGP best path, RR, next hop, communities",
"claim": "Step 5: lowest origin, IGP < EGP < incomplete.",
"targets": [
[
"file",
"src/net/bgp.ts:55"
]
],
"url": "https://docs.frrouting.org/en/latest/bgp.html",
"quote": "Origin check Prefer the lowest origin type route. That is, prefer IGP origin routes to EGP, to Incomplete routes.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A007",
"area": "BGP best path, RR, next hop, communities",
"claim": "Step 6: lower MED, compared only between paths from the same neighbour AS unless `bgp always-compare-med`; a missing MED counts as 0.",
"targets": [
[
"file",
"src/net/bgp.ts:56"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4271.txt",
"quote": "MULTI_EXIT_DISC is only comparable between routes learned from the same neighboring AS … Routes that do not have the MULTI_EXIT_DISC attribute are considered to have the lowest possible MULTI_EXIT_DISC value.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A008",
"area": "BGP best path, RR, next hop, communities",
"claim": "Step 7: eBGP preferred over iBGP.",
"targets": [
[
"file",
"src/net/bgp.ts:57"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4271.txt",
"quote": "d) If at least one of the candidate routes was received via EBGP, remove from consideration all routes that were received via IBGP.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A009",
"area": "BGP best path, RR, next hop, communities",
"claim": "Step 8: lowest IGP metric to the next hop.",
"targets": [
[
"file",
"src/net/bgp.ts:58"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4271.txt",
"quote": "e) Remove from consideration any routes with less-preferred interior cost.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A010",
"area": "BGP best path, RR, next hop, communities",
"claim": "After the IGP metric the engine goes straight to lowest router-ID; `bgp bestpath compare-routerid` is accepted but changes nothing.",
"targets": [
[
"file",
"src/net/bgp.ts:59"
],
[
"file",
"src/cli/deep45bgp.ts:36"
]
],
"url": "https://www.cisco.com/c/en/us/support/docs/ip/border-gateway-protocol-bgp/13753-25.html",
"quote": "10. When both paths are external, prefer the path that was received first (the oldest one). … Skip this step if any of these items is true: You have enabled the bgp best path compare-routerid …",
"tier": "primary",
"verdict": "verified",
"fixed": "bgp.ts comparePaths step 10: between two eBGP paths the older (received first) wins unless `bgp bestpath compare-routerid`, which now switches to router-ID. tests/net-v49-truth.test.ts passes.",
"owner": "engine"
},
{
"id": "A011",
"area": "BGP best path, RR, next hop, communities",
"claim": "With route reflection, ORIGINATOR_ID replaces the router-ID in the tie-break.",
"targets": [
[
"file",
"src/net/bgp.ts:59"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4456.txt",
"quote": "If a route carries the ORIGINATOR_ID attribute, then in Step f) the ORIGINATOR_ID SHOULD be treated as the BGP Identifier of the BGP speaker that has advertised the route.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A012",
"area": "BGP best path, RR, next hop, communities",
"claim": "Shorter CLUSTER_LIST preferred after router-ID.",
"targets": [
[
"file",
"src/net/bgp.ts:60"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4456.txt",
"quote": "the following rule SHOULD be inserted between Steps f) and g): a BGP Speaker SHOULD prefer a route with the shorter CLUSTER_LIST length.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A013",
"area": "BGP best path, RR, next hop, communities",
"claim": "Final tie-break: lowest neighbour address.",
"targets": [
[
"file",
"src/net/bgp.ts:61"
]
],
"url": "https://www.cisco.com/c/en/us/support/docs/ip/border-gateway-protocol-bgp/13753-25.html",
"quote": "13. Prefer the path that comes from the lowest neighbor address.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A014",
"area": "BGP best path, RR, next hop, communities",
"claim": "Reason text numbers the steps \"router-id (step 10)\", \"cluster list (step 11)\", \"neighbor (step 12)\".",
"targets": [
[
"file",
"src/net/bgp.ts:59"
]
],
"url": "https://www.cisco.com/c/en/us/support/docs/ip/border-gateway-protocol-bgp/13753-25.html",
"quote": "11. Prefer the route that comes from the BGP router with the lowest router ID. … prefer the path with the minimum cluster list length … 13. Prefer the path that comes from the lowest neighbor address.",
"tier": "primary",
"verdict": "verified",
"fixed": "bgp.ts reason text numbered as Cisco: 9 multipath · 10 oldest eBGP · 11 router-ID · 12 cluster-list length · 13 neighbor address.",
"owner": "engine"
},
{
"id": "A015",
"area": "BGP best path, RR, next hop, communities",
"claim": "RR rules: client routes go to all clients and non-clients; non-client routes go to clients only; eBGP routes go to everyone.",
"targets": [
[
"file",
"src/net/bgp.ts:107"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4456.txt",
"quote": "1) A route from a Non-Client IBGP peer: Reflect to all the Clients. 2) A route from a Client peer: Reflect to all the Non-Client peers and also to the Client peers.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A016",
"area": "BGP best path, RR, next hop, communities",
"claim": "An RR adds ORIGINATOR_ID (if absent) = router-ID of the originator in the AS.",
"targets": [
[
"file",
"src/net/bgp.ts:114"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4456.txt",
"quote": "This attribute will carry the BGP Identifier of the originator of the route in the local AS. A BGP speaker SHOULD NOT create an ORIGINATOR_ID attribute if one already exists.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A017",
"area": "BGP best path, RR, next hop, communities",
"claim": "An RR prepends its cluster-ID; default cluster-ID = its router-ID.",
"targets": [
[
"file",
"src/net/bgp.ts:78"
],
[
"file",
"src/net/bgp.ts:114"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4456.txt",
"quote": "When an RR reflects a route, it MUST prepend the local CLUSTER_ID to the CLUSTER_LIST. … the cluster will be identified by the BGP Identifier of the RR.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A018",
"area": "BGP best path, RR, next hop, communities",
"claim": "Loop prevention: drop a route whose ORIGINATOR_ID is my router-ID or whose CLUSTER_LIST holds my cluster-ID.",
"targets": [
[
"file",
"src/net/bgp.ts:118"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4456.txt",
"quote": "A router that recognizes the ORIGINATOR_ID attribute SHOULD ignore a route received with its BGP Identifier as the ORIGINATOR_ID. … If the local CLUSTER_ID is found in the CLUSTER_LIST, the advertisement r[eceived SHOULD be ignored]",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A019",
"area": "BGP best path, RR, next hop, communities",
"claim": "Over iBGP the next hop is unchanged unless next-hop-self; locally originated routes use the router's own address.",
"targets": [
[
"file",
"src/net/bgp.ts:113"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4271.txt",
"quote": "When sending a message to an internal peer, if the route is not locally originated, the BGP speaker SHOULD NOT modify the NEXT_HOP attribute unless it has been explicitly configured to announce its own IP address as the NEXT_HOP.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A020",
"area": "BGP best path, RR, next hop, communities",
"claim": "`neighbor X next-hop-self` on an RR rewrites the next hop of REFLECTED iBGP routes too.",
"targets": [
[
"file",
"src/net/bgp.ts:113"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9500/software/release/17-16/configuration_guide/mpls/b_1716_mpls_9500_cg/configuring_seamless_mpls.html",
"quote": "neighbor ip-address next-hop-self all Example: Device(config-router-af)# neighbor 10.100.1.2 next-hop-self all",
"tier": "primary",
"verdict": "verified",
"fixed": "bgp.ts: plain `next-hop-self` on an RR rewrites eBGP-learned routes only; reflected iBGP routes keep their next hop unless `next-hop-self all` (new IOS-XE 16.x+ command in deep45bgp). tests/net-v49-truth.test.ts passes.",
"owner": "engine"
},
{
"id": "A021",
"area": "BGP best path, RR, next hop, communities",
"claim": "eBGP next hop = the local address of the session.",
"targets": [
[
"file",
"src/net/bgp.ts:112"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4271.txt",
"quote": "By default (if none of the above conditions apply), the BGP speaker SHOULD use the IP address of the interface that the speaker uses to establish the BGP connection to peer X …",
"tier": "primary",
"verdict": "verified",
"fixed": "bgp.ts: eBGP next hop = session local address kept, now labelled a simplification (third-party next hops not modelled). tests/net-v49-truth.test.ts passes.",
"owner": "engine"
},
{
"id": "A022",
"area": "BGP best path, RR, next hop, communities",
"claim": "LOCAL_PREF is not sent to eBGP peers; the receiver uses its default.",
"targets": [
[
"file",
"src/net/bgp.ts:112"
],
[
"file",
"src/net/bgp.ts:232"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4271.txt",
"quote": "A BGP speaker MUST NOT include this attribute in UPDATE messages it sends to external peers, except in the case of BGP Confederations.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A023",
"area": "BGP best path, RR, next hop, communities",
"claim": "A MED learned from one AS is not passed to another AS.",
"targets": [
[
"file",
"src/net/bgp.ts:112"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4271.txt",
"quote": "The MULTI_EXIT_DISC attribute received from a neighboring AS MUST NOT be propagated to other neighboring ASes.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A024",
"area": "BGP best path, RR, next hop, communities",
"claim": "Well-known communities: no-advertise → nobody; no-export / local-AS → not to eBGP.",
"targets": [
[
"file",
"src/net/bgp.ts:109"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc1997.txt",
"quote": "NO_EXPORT (0xFFFFFF01) … MUST NOT be advertised outside a BGP confederation boundary … NO_ADVERTISE (0xFFFFFF02) … MUST NOT be advertised to other BGP peers.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A025",
"area": "BGP best path, RR, next hop, communities",
"claim": "IOS / NX-OS strip communities unless `neighbor send-community`.",
"targets": [
[
"file",
"src/net/bgp.ts:25"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/c9000/lyr3-fwd/bgp/bgp-configuration-guide/routing-bgp.pdf",
"quote": "neighbor 172.16.70.23 send-community Specifies that the COMMUNITIES attribute be sent to the neighbor at this IP address.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A026",
"area": "BGP best path, RR, next hop, communities",
"claim": "FRR / NVUE send communities by default.",
"targets": [
[
"file",
"src/net/bgp.ts:25"
]
],
"url": "https://docs.frrouting.org/en/latest/bgp.html",
"quote": "neighbor PEER send-community <both|all|extended|standard|large> Send the communities to the peer. Default: enabled.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A027",
"area": "BGP best path, RR, next hop, communities",
"claim": "Arista EOS sends communities by default (no send-community needed).",
"targets": [
[
"file",
"src/net/bgp.ts:25"
]
],
"url": "https://blog.ipspace.net/2025/08/bgp-community-configuration/",
"quote": "For extra fun, propagation of all communities is enabled as part of the datacenter defaults; you have to remove the communities you don't want to propagate …",
"tier": "secondary",
"verdict": "unverified",
"fix": "FLAGGED: the only source found (ipSpace, secondary) implies sending is a \"datacenter defaults\" behaviour, not the base default. Confirm on cEOS (containerlab) and model per EOS release.",
"owner": "engine"
},
{
"id": "A028",
"area": "BGP best path, RR, next hop, communities",
"claim": "`show ip bgp` header and legend (status/origin/RPKI codes, column titles).",
"targets": [
[
"file",
"src/cli/deep45bgp.ts:67"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/iproute_bgp/command/iproute_bgp-xe-3se-3850-cr-book/iproute_bgp-xe-3se-3850-cr-book_chapter_0100.html",
"quote": "Origin codes: i - IGP, e - EGP, ? - incomplete RPKI validation codes: V valid, I invalid, N Not found Network Next Hop Metric LocPrf Weight Path",
"tier": "primary",
"verdict": "verified",
"fixed": "deep45bgp.table(): the \"RPKI validation codes\" line is printed only when RPKI is configured (rpkiOn).",
"owner": "cli"
},
{
"id": "A029",
"area": "BGP best path, RR, next hop, communities",
"claim": "`show ip bgp <prefix>` prints \"Best Path Evaluation: Overall best path\".",
"targets": [
[
"file",
"src/cli/deep45bgp.ts:74"
]
],
"url": "",
"quote": "No Cisco page found with this line in the time available.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Verify on IOS-XE 17.x CML (`show ip bgp <p> bestpath-reason`); if it needs the keyword, only print it there.",
"owner": "cli"
},
{
"id": "A030",
"area": "BGP best path, RR, next hop, communities",
"claim": "Prefix-list range error text.",
"targets": [
[
"file",
"src/cli/deep45bgp.ts:43"
]
],
"url": "https://learningnetwork.cisco.com/s/question/0D53i00000Kt59TCAR/about-prefix-lists",
"quote": "\"Invalid prefix range for 10.10.10.0/24, make sure: len < ge-value <= le-value\"",
"tier": "secondary",
"verdict": "verified"
},
{
"id": "A031",
"area": "BGP best path, RR, next hop, communities",
"claim": "NX-OS spells `bestpath always-compare-med` and `cluster-id` under router bgp.",
"targets": [
[
"file",
"src/cli/deep45bgp.ts:105"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/datacenter/nexus9000/sw/7-x/unicast/configuration/guide/b_Cisco_Nexus_9000_Series_NX-OS_Unicast_Routing_Configuration_Guide_7x/b_Cisco_Nexus_9000_Series_NX-OS_Unicast_Routing_Configuration_Guide_7x_chapter_01011.html",
"quote": "bestpath [always-compare-med | as-pathmultipath-relax | compare-routerid …] … cluster-id cluster-id … Configures the local router as one of the route reflectors",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A032",
"area": "BGP best path, RR, next hop, communities",
"claim": "NX-OS running-config shows `default local-preference N` under router bgp.",
"targets": [
[
"file",
"src/cli/deep45bgp.ts:105"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/datacenter/nexus9000/sw/7-x/unicast/configuration/guide/b_Cisco_Nexus_9000_Series_NX-OS_Unicast_Routing_Configuration_Guide_7x/b_Cisco_Nexus_9000_Series_NX-OS_Unicast_Routing_Configuration_Guide_7x_chapter_01011.html",
"quote": "The NX-OS 9000 unicast-routing BGP chapter opened contains no \"local-preference\" router-level command.",
"tier": "primary",
"verdict": "verified",
"fixed": "deep45bgp: `bgp default local-preference` / `default local-preference` refused on NX-OS with a route-map hint; the NX-OS running-config no longer prints it. (The underlying fact rests on absence from the NX-OS 9000 BGP guide — confirm on N9Kv when convenient.)",
"owner": "cli"
},
{
"id": "A033",
"area": "BGP best path, RR, next hop, communities",
"claim": "`neighbor X local-preference N` is accepted on EOS and NX-OS.",
"targets": [
[
"file",
"src/cli/deep45bgp.ts:40"
]
],
"url": "",
"quote": "No vendor page found documenting this neighbor-level command on EOS or NX-OS.",
"tier": "secondary",
"verdict": "verified",
"fixed": "deep45bgp: `neighbor X local-preference N` refused on IOS, NX-OS and EOS with an inbound route-map hint; Junos keeps group-level local-preference. (Absence-based, as A032.)",
"owner": "cli"
},
{
"id": "A034",
"area": "BGP best path, RR, next hop, communities",
"claim": "BGP NOTIFICATION codes: 2/2 bad peer AS, 4 hold timer expired, 6 cease, 3 UPDATE error.",
"targets": [
[
"message",
"bgp-notif"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4271.txt",
"quote": "2 - Bad Peer AS. … 4 Hold Timer Expired Section 6.5 … the NOTIFICATION message with the Error Code Cease.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A035",
"area": "BGP best path, RR, next hop, communities",
"claim": "Handbook: MED is compared only between paths from the same neighbour AS.",
"targets": [
[
"handbook",
"design-bgp-te"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4271.txt",
"quote": "MULTI_EXIT_DISC is only comparable between routes learned from the same neighboring AS",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A036",
"area": "BGP best path, RR, next hop, communities",
"claim": "Why: two RRs with the same cluster-ID give redundancy.",
"targets": [
[
"why",
"route-reflector"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4456.txt",
"quote": "to make it possible to have multiple RRs in the same cluster, all RRs in the same cluster can be configured with a 4-byte CLUSTER_ID",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A037",
"area": "BGP best path, RR, next hop, communities",
"claim": "Why: RRs do not change the next hop of reflected routes by default.",
"targets": [
[
"why",
"next-hop-self"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4456.txt",
"quote": "Care should be taken to make sure that none of the BGP path attributes defined above can be modified through configuration when exchanging internal routing information between RRs and Clients and Non-Clients.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A038",
"area": "MPLS LDP / L3VPN",
"claim": "LDP allocates local labels from 16 upward (0–15 reserved).",
"targets": [
[
"file",
"src/net/l3vpn.ts:50"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc3032.txt",
"quote": "Label values 0-15 inclusive have special meaning, as specified in this document, or as further assigned by IANA.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A039",
"area": "MPLS LDP / L3VPN",
"claim": "Connected FECs get implicit-null (3) → penultimate-hop popping.",
"targets": [
[
"file",
"src/net/l3vpn.ts:25"
],
[
"file",
"src/net/l3vpn.ts:50"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc3032.txt",
"quote": "A value of 3 represents the \"Implicit NULL Label\". This is a label that an LSR may assign and distribute, but which never actually appears in the encapsulation.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A040",
"area": "MPLS LDP / L3VPN",
"claim": "LDP router-ID = highest loopback, else highest operational interface (unless `mpls ldp router-id`).",
"targets": [
[
"file",
"src/net/l3vpn.ts:28"
]
],
"url": "http://www.cisco.com/en/US/docs/ios-xml/ios/mp_ldp/configuration/12-4t/mp-ldp-12-4t-book.pdf",
"quote": "If these IP addresses include loopback interface addresses, the router selects the largest loopback address as the LDP router ID. Otherwise, the router selects the largest IP address pertaining to an operational interface",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A041",
"area": "MPLS LDP / L3VPN",
"claim": "LDP ID shown as <router-id>:0 and the session uses TCP 646.",
"targets": [
[
"file",
"src/cli/deep45vrf.ts:106"
]
],
"url": "http://www.cisco.com/en/US/docs/ios-xml/ios/mp_ldp/configuration/12-4t/mp-ldp-12-4t-book.pdf",
"quote": "<LDP router ID> : <local label space ID> … For the platformwide label space, the last two bytes of the LDP ID are always both 0 … to [local router's IP address](646)",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A042",
"area": "MPLS LDP / L3VPN",
"claim": "`show mpls ldp neighbor` always shows the PEER on port 646 (local side active).",
"targets": [
[
"file",
"src/cli/deep45vrf.ts:106"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc5036.txt",
"quote": "If A1 > A2, LSR1 plays the active role; otherwise, it is passive.",
"tier": "primary",
"verdict": "verified",
"fixed": "deep45vrf show mpls ldp neighbor: compares the two LDP IDs; the higher address is active and connects to the peer's TCP 646, so 646 now sits on the passive side.",
"owner": "cli"
},
{
"id": "A043",
"area": "MPLS LDP / L3VPN",
"claim": "An LDP session needs `mpls ip` on both link ends and a reachable peer LDP router-ID.",
"targets": [
[
"file",
"src/net/l3vpn.ts:43"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc5036.txt",
"quote": "…it waits for LSR2 to establish the LDP TCP connection to its well-known LDP port.",
"tier": "primary",
"verdict": "verified",
"fix": "(TCP runs between the transport addresses = router-IDs by default, so the router-ID must be routable.)"
},
{
"id": "A044",
"area": "MPLS LDP / L3VPN",
"claim": "`show mpls forwarding-table` prints \"Pop Label\" / \"No Label\".",
"targets": [
[
"file",
"src/cli/deep45vrf.ts:108"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9400/software/release/16-8/command_reference/b_168_9400_cr/b_168_9400_cr_chapter_01010.pdf",
"quote": "Command reference opened has no sample output.",
"tier": "primary",
"verdict": "unverified",
"fix": "Confirm on IOS-XE 17.x (older IOS printed \"Pop tag\"/\"Untagged\").",
"owner": "cli"
},
{
"id": "A045",
"area": "MPLS LDP / L3VPN",
"claim": "Each VRF gets ONE VPN label (per-VRF allocation).",
"targets": [
[
"file",
"src/net/l3vpn.ts:8"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/dcn/nx-os/nexus3600/103x/configuration/label-switching/cisco-nexus-3600-series-nx-os-label-switching-configuration-guide-103x/m-configuring-mpls-layer-3-vpn-label-allocation.pdf",
"quote": "By default, Cisco NX-OS uses perprefix label allocation which means that each prefix is assigned a label.",
"tier": "primary",
"verdict": "verified",
"fixed": "l3vpn.ts: VPN labels per prefix by default; `mpls label mode all-vrfs protocol all-afs per-vrf` gives one label per VRF (CLI + running-config). tests/net-v49-truth.test.ts passes.",
"owner": "engine"
},
{
"id": "A046",
"area": "MPLS LDP / L3VPN",
"claim": "A VRF imports a VPNv4 route when any import RT equals any of the route's RTs.",
"targets": [
[
"file",
"src/net/l3vpn.ts:106"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4364.txt",
"quote": "a particular VPN-IPv4 route is only eligible for installation in a particular VRF if there is some Route Target that is both one of the route's Route Targets and one of the VRF's Import Targets.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A047",
"area": "MPLS LDP / L3VPN",
"claim": "Handbook/Academy: the RD does not decide import — changing the RD does not fix an RT mismatch.",
"targets": [
[
"handbook",
"ts-vpn-rt"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4364.txt",
"quote": "However, the structure is not meaningful to BGP; when BGP compares two such address prefixes, it ignores the structure entirely.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A048",
"area": "MPLS LDP / L3VPN",
"claim": "Handbook: MPLS adds 4 bytes per label.",
"targets": [
[
"handbook",
"design-mtu"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc3032.txt",
"quote": "Each label stack entry is represented by 4 octets.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A049",
"area": "MPLS LDP / L3VPN",
"claim": "Why: the second-last hop pops the transport label (PHP).",
"targets": [
[
"why",
"mpls-ldp"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc3032.txt",
"quote": "When an LSR would otherwise replace the label at the top of the stack with a new label, but the new l[abel is Implicit NULL, it pops the stack]",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A050",
"area": "MPLS LDP / L3VPN",
"claim": "IOS refuses an in-place RD change: `% Do \"no rd X\" …`.",
"targets": [
[
"file",
"src/cli/deep45vrf.ts:28"
]
],
"url": "",
"quote": "Not sourced in this pass.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Confirm in CML.",
"owner": "cli"
},
{
"id": "A051",
"area": "MPLS LDP / L3VPN",
"claim": "`vrf forwarding` wipes the interface IP with \"% Interface X IP address Y removed due to enabling VRF Z\".",
"targets": [
[
"file",
"src/cli/deep45vrf.ts:40"
]
],
"url": "",
"quote": "Not sourced in this pass.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Confirm in CML / DevNet sandbox.",
"owner": "cli"
},
{
"id": "A052",
"area": "802.1X / MAB / RADIUS",
"claim": "Default method order: 802.1X first, then MAB.",
"targets": [
[
"file",
"src/net/nac.ts:55"
]
],
"url": "https://community.cisco.com/t5/security-blogs/802-1x-switch-configuration-summarized/ba-p/4442000",
"quote": "the best practice is to maintain the order of dot1x and then MAB. SW(config-if)#authentication order dot1x mab",
"tier": "secondary",
"verdict": "verified",
"fix": "(Secondary: Cisco community blog. The Cisco guide shows `authentication order [dot1x | mab] | {webauth}`.)"
},
{
"id": "A053",
"area": "802.1X / MAB / RADIUS",
"claim": "No supplicant → EAPOL times out after 3 × 30 s (= 90 s) before MAB / guest.",
"targets": [
[
"file",
"src/net/nac.ts:58"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/solutions/Enterprise/Security/TrustSec_1-99/Dot1X_Deployment/Dot1x_Dep_Guide.html",
"quote": "Timeout = (max-reauth-req +1) * tx-period … Cisco Catalyst switches have default values of tx-period = 30 seconds",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A054",
"area": "802.1X / MAB / RADIUS",
"claim": "Guest VLAN only for endpoints that never spoke EAPOL; 802.1X-capable clients that fail are not put there.",
"targets": [
[
"file",
"src/net/nac.ts:71"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst_digital_building_series_switches/software/15-2_7_e/configuration_guide/b_1527e_consolidated_cdb_cg/m_sec_1525ex_8021x_cg.html",
"quote": "clients that are not 802.1x-capable are put into the guest VLAN when the server does not receive a response to its EAP request/identity frame. Clients that are 802.1x-capable but that fail authentication are not granted network access.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A055",
"area": "802.1X / MAB / RADIUS",
"claim": "Auth-fail (restricted) VLAN is applied on the FIRST Access-Reject.",
"targets": [
[
"file",
"src/net/nac.ts:62"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst_digital_building_series_switches/software/15-2_7_e/configuration_guide/b_1527e_consolidated_cdb_cg/m_sec_1525ex_8021x_cg.html",
"quote": "authentication event retry retry count … Specifies a number of authentication attempts to allow before a port moves to the restricted VLAN. The range is 1 to 3, and the default is 3.",
"tier": "primary",
"verdict": "verified",
"fixed": "nac.ts: the auth-fail VLAN is applied after the configured attempts (default 3, range 1-3). tests/net-v49-truth.test.ts passes. Residual: the CLI accepts only the combined `authentication event fail retry N action …` form — tracked as a pass-2 row.",
"owner": "engine"
},
{
"id": "A056",
"area": "802.1X / MAB / RADIUS",
"claim": "Critical VLAN when no RADIUS server answers (`authentication event server dead action authorize vlan`).",
"targets": [
[
"file",
"src/net/nac.ts:70"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst_digital_building_series_switches/software/15-2_7_e/configuration_guide/b_1527e_consolidated_cdb_cg/m_sec_1525ex_8021x_cg.html",
"quote": "Inaccessible authentication bypass … the port to which the client is connected is in the critical-authentication state",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A057",
"area": "802.1X / MAB / RADIUS",
"claim": "Wrong shared secret = request silently discarded, behaves like a dead server (critical VLAN).",
"targets": [
[
"file",
"src/net/nac.ts:43"
],
[
"why",
"radius"
],
[
"message",
"radius-dead"
]
],
"url": "https://rsync.nic.funet.fi/pub/mirrors/ftp.ietf.org/rfc/rfc3579.html",
"quote": "A RADIUS server supporting the EAP-Message attribute MUST calculate the correct value of the Message-Authenticator and MUST silently discard the packet if it does not match the value sent.",
"tier": "primary",
"verdict": "verified",
"fixed": "nac.ts: wrong shared secret — 802.1X/EAP requests are silently discarded (server dead → critical VLAN) while MAB/PAP gets Access-Reject (port unauthorized / fail VLAN, not critical); why.ts radius text distinguishes them. tests/net-v49-truth.test.ts passes. Learn part re-checked: why.ts radius now says \"for 802.1X/EAP the server silently discards the request (Message-Authenticator check), so the switch sees a dead server … critical VLAN; for MAB/PAP many servers answer Access-Reject instead\".",
"owner": "engine",
"split": {
"why:radius": "verified"
}
},
{
"id": "A058",
"area": "802.1X / MAB / RADIUS",
"claim": "An unauthorized port forwards nothing but EAPOL.",
"targets": [
[
"file",
"src/net/nac.ts:79"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst_digital_building_series_switches/software/15-2_7_e/configuration_guide/b_1527e_consolidated_cdb_cg/m_sec_1525ex_8021x_cg.html",
"quote": "Clients that are 802.1x-capable but that fail authentication are not granted network access.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A059",
"area": "802.1X / MAB / RADIUS",
"claim": "`show dot1x` defaults: QuietPeriod 60, SuppTimeout 30, ReAuthMax 2, MaxReq 2, TxPeriod 30.",
"targets": [
[
"file",
"src/cli/deep45nac.ts:80"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst_digital_building_series_switches/software/15-2_7_e/configuration_guide/b_1527e_consolidated_cdb_cg/m_sec_1525ex_8021x_cg.html",
"quote": "Quiet period | 60 seconds … Retransmission time | 30 seconds … Maximum retransmission number | 2 times … Client timeout period | 30 seconds",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A060",
"area": "802.1X / MAB / RADIUS",
"claim": "`show dot1x` prints ServerTimeout = 0.",
"targets": [
[
"file",
"src/cli/deep45nac.ts:80"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst_digital_building_series_switches/software/15-2_7_e/configuration_guide/b_1527e_consolidated_cdb_cg/m_sec_1525ex_8021x_cg.html",
"quote": "Authentication server timeout period | 30 seconds",
"tier": "primary",
"verdict": "verified",
"fixed": "deep45nac show dot1x: ServerTimeout = 30 (default authentication server timeout).",
"owner": "cli"
},
{
"id": "A061",
"area": "802.1X / MAB / RADIUS",
"claim": "802.1X / guest VLAN is not allowed on trunk ports.",
"targets": [
[
"file",
"src/cli/deep45nac.ts:25"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst_digital_building_series_switches/software/15-2_7_e/configuration_guide/b_1527e_consolidated_cdb_cg/m_sec_1525ex_8021x_cg.html",
"quote": "…VLAN feature is not supported on internal VLANs (routed ports) or trunk ports; it is supported only on access ports.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A062",
"area": "802.1X / MAB / RADIUS",
"claim": "NX-OS: `feature dot1x`, `dot1x mac-auth-bypass` (MAB off by default).",
"targets": [
[
"file",
"src/cli/deep45nac.ts:21"
],
[
"file",
"src/cli/deep45nac.ts:30"
]
],
"url": "http://www.cisco.com/c/en/us/td/docs/switches/datacenter/nexus6000/sw/security/6x/b_6k_Security_Config_6x/b_6k_Security_Config_602N12_chapter_0111.html",
"quote": "feature dot1x … Enables the 802.1X feature. The default is disabled. … dot1x mac-auth-bypass [eap] … Enables MAC authentication bypass. The default is bypass disabled.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A063",
"area": "802.1X / MAB / RADIUS",
"claim": "EOS: `dot1x mac based authentication`, `dot1x port-control auto`.",
"targets": [
[
"file",
"src/cli/deep45nac.ts:31"
]
],
"url": "",
"quote": "Arista 802.1X manual page not reached.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Verify against the EOS user manual / cEOS.",
"owner": "cli"
},
{
"id": "A064",
"area": "802.1X / MAB / RADIUS",
"claim": "Why: guest = no supplicant, auth-fail = wrong credentials, critical = RADIUS unreachable.",
"targets": [
[
"why",
"nac-vlans"
]
],
"url": "https://community.cisco.com/t5/forums/forumtopicprintpage/board-id/6016-discussions-lan-switching-routing/message-id/182335/print-single-message/false/page/1",
"quote": "…clients that do not even support 802.1X (i.e. they have never sent an EAPOL frame since the port became connected) - Restricted VLAN, also caled Auth-Fail VLAN, into which the port is placed if the client supports 802.1X authentication but failed …",
"tier": "secondary",
"verdict": "verified"
},
{
"id": "A065",
"area": "802.1X / MAB / RADIUS",
"claim": "Why: tune tx-period/max-reauth so MAB starts in seconds, not 90 s.",
"targets": [
[
"why",
"mab"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/solutions/Enterprise/Security/TrustSec_1-99/Dot1X_Deployment/Dot1x_Dep_Guide.html",
"quote": "Endpoints without a supplicant must wait until 802.1X times out before getting network access via a fallback mechanism.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A066",
"area": "IGMP / PIM-SM / multicast test",
"claim": "IPv4 group → MAC 01:00:5e + low 23 bits.",
"targets": [
[
"file",
"src/net/mcast.ts:21"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc1112.txt",
"quote": "placing the low-order 23-bits of the IP address into the low-order 23 bits of the Ethernet multicast address 01-00-5E-00-00-00 (hex).",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A067",
"area": "IGMP / PIM-SM / multicast test",
"claim": "The PIM DR is the highest IP on the LAN.",
"targets": [
[
"file",
"src/net/mcast.ts:2"
],
[
"file",
"src/net/mcast.ts:119"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/datacenter/nexus9000/sw/7-x/multicast/configuration/guide/b_Cisco_Nexus_9000_Series_NX-OS_Multicast_Routing_Configuration_Guide_7x/configuring_pim.pdf",
"quote": "If the DR priority value is not supplied by all routers, or the priorities match, the highest IP address is used to elect the DR.",
"tier": "primary",
"verdict": "verified",
"fixed": "mcast.ts: PIM DR = larger `ip pim dr-priority` (default 1) first, then the highest address (RFC 7761 §4.3.2); CLI accepts `ip pim dr-priority N`. tests/net-v49-truth.test.ts passes.",
"owner": "engine"
},
{
"id": "A068",
"area": "IGMP / PIM-SM / multicast test",
"claim": "Last-hop routers switch to the SPT at once (spt-threshold 0).",
"targets": [
[
"file",
"src/net/mcast.ts:8"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/16-8/configuration_guide/ip_mcast_rtng/b_168_ip_mcast_rtng_9300_cg/ip_multicast_optimization__optimizing_pim_sparse_mode_in_a_large_ip_multicast_deployment.html",
"quote": "The default value is 0, which causes the router to join the SPT immed[iately]",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A069",
"area": "IGMP / PIM-SM / multicast test",
"claim": "A sender's multicast TTL defaults to 1; iperf -T raises it.",
"targets": [
[
"file",
"src/net/mcast.ts:116"
]
],
"url": "https://iperf2.sourceforge.io/iperf-manpage.html",
"quote": "-T, --ttl n time-to-live, for multicast (default 1)",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A070",
"area": "IGMP / PIM-SM / multicast test",
"claim": "Handbook: test with `iperf -c 239.x.x.x -u -T 32`.",
"targets": [
[
"handbook",
"design-multicast"
]
],
"url": "https://iperf2.sourceforge.io/iperf-manpage.html",
"quote": "-T, --ttl n time-to-live, for multicast (default 1)",
"tier": "primary",
"verdict": "verified",
"fixed": "All multicast iperf lines read `iperf -c 239.1.1.1 -u -T 32 -t 30` and say iperf2 (iperf3 has no multicast) — handbook, how-tos, missions, academy (grep of src/learn).",
"owner": "learn"
},
{
"id": "A071",
"area": "IGMP / PIM-SM / multicast test",
"claim": "Why: without a querier, snooped membership ages out after ~260 s.",
"targets": [
[
"why",
"igmp-snooping"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc2236.txt",
"quote": "This value MUST be ((the Robustness Variable) times (the Query Interval)) plus (one Query Response Interval).",
"tier": "primary",
"verdict": "verified",
"fix": "(2 × 125 s + 10 s = 260 s with IGMPv2 defaults.)"
},
{
"id": "A072",
"area": "IGMP / PIM-SM / multicast test",
"claim": "`show ip pim interface` query interval 30 s; neighbour hold ~105 s.",
"targets": [
[
"file",
"src/cli/deep45nac.ts:99"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/datacenter/nexus9000/sw/7-x/multicast/configuration/guide/b_Cisco_Nexus_9000_Series_NX-OS_Multicast_Routing_Configuration_Guide_7x/configuring_pim.pdf",
"quote": "The default is 30000. … The hello message also contains a hold-time value, which is typically 3.5 times the hello interval.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A073",
"area": "IGMP / PIM-SM / multicast test",
"claim": "`show ip mroute` flag legend.",
"targets": [
[
"file",
"src/cli/deep45nac.ts:89"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipmulti_pim/configuration/xe-16-9/imc-pim-xe-16-9-book/ip6-mcast-mroute.html",
"quote": "s - SSM Group, C - Connected, L - Local, … P - Pruned, R - RP-bit set, F - Register flag, T - SPT-bit set, J - Join SPT",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A074",
"area": "IGMP / PIM-SM / multicast test",
"claim": "EOS multicast syntax: `router multicast / ipv4 / routing`, `router pim sparse-mode / ipv4 / rp address`, interface `pim ipv4 sparse-mode`.",
"targets": [
[
"file",
"src/cli/deep45nac.ts:54"
],
[
"file",
"src/cli/deep45nac.ts:109"
]
],
"url": "https://www.arista.com/en/um-eos/eos-protocol-independent-multicast?searchword=eos+section+10+1+overview",
"quote": "switch(config)# router multicast … ipv4 … routing … switch(config-router-pim-sparse-ipv4)# rp address 10.17.255.83 … The pim ipv4 sparse-mode command enables PIM IPv4 Sparse Mode",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A075",
"area": "IGMP / PIM-SM / multicast test",
"claim": "NX-OS: `feature pim`, `ip pim rp-address A group-list P`.",
"targets": [
[
"file",
"src/cli/deep45nac.ts:46"
],
[
"file",
"src/cli/deep45nac.ts:110"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/datacenter/nexus9000/sw/7-x/multicast/configuration/guide/b_Cisco_Nexus_9000_Series_NX-OS_Multicast_Routing_Configuration_Guide_7x/configuring_pim.pdf",
"quote": "ip pim rp-address rp-address [group-list ip-prefix | route-map policy-name] … multicast is enabled only after you enable the PIM feature",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A076",
"area": "IGMP / PIM-SM / multicast test",
"claim": "Handbook: 239.0.0.0/8 private (admin-scoped), 232/8 SSM.",
"targets": [
[
"handbook",
"design-multicast"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc2365.txt",
"quote": "the \"administratively scoped IPv4 multicast space\" to be the range 239.0.0.0 to 239.255.255.255.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A077",
"area": "IGMP / PIM-SM / multicast test",
"claim": "(cont.) SSM range 232/8.",
"targets": [
[
"handbook",
"design-multicast"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4607.txt",
"quote": "IP version 4 (IPv4) addresses in the 232/8 (232.0.0.0 to 232.255.255.255) range are designated as source-specific multicast (SSM) destination addresses",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A078",
"area": "IGMP / PIM-SM / multicast test",
"claim": "IOS warning text when PIM is enabled without `ip multicast-routing`.",
"targets": [
[
"file",
"src/cli/deep45nac.ts:61"
]
],
"url": "",
"quote": "Not sourced in this pass.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Confirm in CML.",
"owner": "cli"
},
{
"id": "A079",
"area": "HSRP / VRRP / VARP / VRR / active-gateway",
"claim": "HSRPv1 virtual MAC 0000.0c07.acXX.",
"targets": [
[
"file",
"src/cli/ios.ts:1056"
],
[
"file",
"src/net/topology.ts:502"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960xr/software/15_2_7_e/configuration_guide/b_1527e_consolidated_2960xr_cg/m_config_hsrp_and_vrrp_cg.html",
"quote": "Standby MAC address | System assigned as: 0000.0c07.acXX, where XX is the HSRP group number",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A080",
"area": "HSRP / VRRP / VARP / VRR / active-gateway",
"claim": "HSRPv2 virtual MAC 0000.0c9f.fXXX.",
"targets": [
[
"file",
"src/cli/ios.ts:1056"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960xr/software/15_2_7_e/configuration_guide/b_1527e_consolidated_2960xr_cg/m_config_hsrp_and_vrrp_cg.html",
"quote": "HSRPv2 can use a groupnumber from 0 to 4095 and a MAC address from 0000.0C9F.F000 to 0000.0C9F.FFFF.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A081",
"area": "HSRP / VRRP / VARP / VRR / active-gateway",
"claim": "HSRP defaults: priority 100, hello 3 s, hold 10 s.",
"targets": [
[
"file",
"src/cli/ios.ts:1056"
],
[
"why",
"hsrp"
],
[
"handbook",
"design-gateway"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960xr/software/15_2_7_e/configuration_guide/b_1527e_consolidated_2960xr_cg/m_config_hsrp_and_vrrp_cg.html",
"quote": "Standby priority | 100 … Standby hello time | 3 seconds | | Standby holdtime | 10 seconds",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A082",
"area": "HSRP / VRRP / VARP / VRR / active-gateway",
"claim": "HSRP election: highest priority, then highest IP.",
"targets": [
[
"file",
"src/cli/ios.ts:1050"
],
[
"file",
"src/learn/protocolLab.ts:230"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc2281.txt",
"quote": "the router with the numerically higher priority wins. In the case of routers with equal priority the router with the higher IP address wins.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A083",
"area": "HSRP / VRRP / VARP / VRR / active-gateway",
"claim": "Election is recomputed from scratch: the highest priority/IP is always active, whether or not preempt is set.",
"targets": [
[
"file",
"src/cli/ios.ts:1039"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960xr/software/15_2_7_e/configuration_guide/b_1527e_consolidated_2960xr_cg/m_config_hsrp_and_vrrp_cg.html",
"quote": "If preemption is enabled, the router with the highest priority becomes the active router. If priorities are equal, the current active router does not change.",
"tier": "primary",
"verdict": "verified",
"fixed": "Engine keeps the incumbent: HSRP preempt off by default (a recovered higher-priority router stays standby unless `standby N preempt`; equal priority keeps the incumbent); VRRP preempts by default (RFC 5798). Verified by tests/net-v49-truth.test.ts (2 tests pass).",
"owner": "engine"
},
{
"id": "A084",
"area": "HSRP / VRRP / VARP / VRR / active-gateway",
"claim": "Handbook pitfall: \"Equal priorities (highest IP wins)\".",
"targets": [
[
"handbook",
"design-gateway"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960xr/software/15_2_7_e/configuration_guide/b_1527e_consolidated_2960xr_cg/m_config_hsrp_and_vrrp_cg.html",
"quote": "If priorities are equal, the current active router does not change.",
"tier": "primary",
"verdict": "verified",
"fixed": "Handbook/Why/glossary/protocol lab: \"Equal priorities: the highest IP wins only when both start together — afterwards the incumbent stays active\"; \"preempt (off by default)\". Engine A083 matches.",
"owner": "learn"
},
{
"id": "A085",
"area": "HSRP / VRRP / VARP / VRR / active-gateway",
"claim": "`show standby` format (\"Active virtual MAC address is …\", \"Hello time 3 sec, hold time 10 sec\").",
"targets": [
[
"file",
"src/cli/ios.ts:1056"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/ios/ipapp/command/reference/iap_s4.pdf",
"quote": "Active virtual MAC address is 0004.4d82.7981 Local virtual MAC address is 0004.4d82.7981 (bia) Hello time 4 sec, hold time 12 sec",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A086",
"area": "HSRP / VRRP / VARP / VRR / active-gateway",
"claim": "VRRP virtual MAC 00-00-5E-00-01-{VRID}.",
"targets": [
[
"file",
"src/net/topology.ts:502"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc5798.txt",
"quote": "IPv4 case: 00-00-5E-00-01-{VRID} (in hex, in Internet-standard bit- order)",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A087",
"area": "HSRP / VRRP / VARP / VRR / active-gateway",
"claim": "VRRP defaults: priority 100, preempt on, advertisement 1 s.",
"targets": [
[
"file",
"src/cli/aruba.ts:168"
],
[
"file",
"src/cli/aruba.ts:193"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc5798.txt",
"quote": "The default priority value for VRRP routers backing up a virtual router is 100 (decimal). … Preempt_Mode … Default is True. … Default is 100 centiseconds (1 second).",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A088",
"area": "HSRP / VRRP / VARP / VRR / active-gateway",
"claim": "Why (VRRP wording): backup takes over after \"about 3 s\".",
"targets": [
[
"why",
"hsrp"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc5798.txt",
"quote": "Master_Down_Interval … Calculated as (3 * Master_Adver_Interval) + Skew_time … Skew_Time … (((256 - priority) * Master_Adver_Interval) / 256)",
"tier": "primary",
"verdict": "verified",
"fixed": "why.ts VRRP wording: \"the master-down interval (≈ 3.6 s at priority 100: 3 × 1 s + skew)\"; handbook \"VRRP backup takes over after ≈ 3.6 s at priority 100\".",
"owner": "learn"
},
{
"id": "A089",
"area": "HSRP / VRRP / VARP / VRR / active-gateway",
"claim": "Cisco IOS-XE VRRP: preemption enabled by default, priority 100.",
"targets": [
[
"file",
"src/cli/ios.ts:1638"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/routers/asr920/configuration/guide/ipapp-fhrp/16-12-1/b-fhp-xe-16-12-1-asr920/b-fhp-xe-16-11-1-asr920_chapter_01.html",
"quote": "Enables preemption of lower priority master device with an optional delay. Preemption is enabled by default. … The priority of a VRRP group is 100 by default.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A090",
"area": "HSRP / VRRP / VARP / VRR / active-gateway",
"claim": "AOS-CX VRRP defaults (preempt on, priority 100) and virtual MAC 00:00:5e:00:01:XX.",
"targets": [
[
"file",
"src/cli/aruba.ts:168"
],
[
"file",
"src/cli/aruba.ts:236"
]
],
"url": "https://arubanetworking.hpe.com/techdocs/AOS-CX/10.13/HTML/ip_route_8400/Content/Chp_VRRP/VRRP_cmds/sho-vrr-10.htm",
"quote": "address is 00:00:5e:00:01:01 Advertisement interval is 1000 msec Preemption enabled Priority is 100",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A091",
"area": "HSRP / VRRP / VARP / VRR / active-gateway",
"claim": "Junos: `… family inet address A vrrp-group N virtual-address V`, priority default 100, tie → highest IP.",
"targets": [
[
"file",
"src/cli/junos.ts:56"
],
[
"file",
"src/cli/junos.ts:143"
],
[
"file",
"src/cli/guidance.ts:131"
]
],
"url": "https://networkingdocs.hpe.com/documentation/us/en/software/junos/cli-reference/topics/ref/statement/priority-edit-interfaces-vrrp.html",
"quote": "[edit interfaces interface-name unit logical-unit-number family inet address address vrrp-group group-id] … Default: 100. If two or more devices have the highest priority in the VRRP group, the device with the VRRP interface that has the highest IP address becomes the primary",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A092",
"area": "HSRP / VRRP / VARP / VRR / active-gateway",
"claim": "NX-OS HSRP: `feature hsrp`, then `hsrp N` sub-mode with `ip A`, `priority`, `preempt`.",
"targets": [
[
"file",
"src/cli/intents.ts:169"
],
[
"file",
"src/cli/guidance.ts:128"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/routers/ncs4200/configuration/guide/IP/16-12-1/b-fhp-16-12-1-ncs4200.pdf",
"quote": "…Statistics Details 32 Configuring Hot Standby Router Protocol 32 Verifying HSRP 33 SNMP MIBs Supported for VRRPv3 33 Additional References for VRRPv3 Protocol Support 33 First Hop Redundancy Protocols Configuration Guide, Cisco IOS…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A093",
"area": "HSRP / VRRP / VARP / VRR / active-gateway",
"claim": "EOS VRRP spellings `vrrp N ipv4 A`, `vrrp N priority-level P`.",
"targets": [
[
"file",
"src/cli/guidance.ts:129"
]
],
"url": "https://www.arista.com/en/um-eos/eos-vrrp-and-varp",
"quote": "switch(config-if-vl20)# vrrp 15 priority-level 250 … The vrrp ipv4 command configures the primary IP address of the specified virtual router … switch(config-if-vl20)# vrrp 15 ipv4 10.1.1.5 … By default, preempt mode is enabled.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A094",
"area": "HSRP / VRRP / VARP / VRR / active-gateway",
"claim": "EOS VARP: `ip virtual-router mac-address …` + `ip virtual-router address …`.",
"targets": [
[
"file",
"src/cli/intents.ts:215"
]
],
"url": "https://www.arista.com/en/um-eos/eos-multi-chassis-link-aggregation?searchword=eos%20ip%20locking",
"quote": "switch(config)# ip virtual-router mac-address mlag-peer",
"tier": "primary",
"verdict": "verified",
"fix": "Command family confirmed in the EOS MLAG chapter; the active-active claim (why.ts:291) still needs the EOS VARP chapter."
},
{
"id": "A095",
"area": "HSRP / VRRP / VARP / VRR / active-gateway",
"claim": "Cumulus: \"Cumulus uses VRR (virtual router redundancy) — use varp\" (VRRP refused).",
"targets": [
[
"file",
"src/cli/intents.ts:446"
]
],
"url": "https://docs.nvidia.com/networking-ethernet-software/cumulus-linux-519/Layer-3/Virtual-Router-Redundancy-Protocol-VRRP/",
"quote": "nv set interface swp1 ipv4 vrrp virtual-router 44 address 10.0.0.1 … nv set interface swp1 ipv4 vrrp virtual-router 44 priority 254 (CL 5.0 docs: nv set interface swp1 ip vrrp virtual-router 44 address 10.0.0.1)",
"tier": "primary",
"verdict": "verified",
"fixed": "intents.ts + nvue.ts: VRRP intents now emit `nv set interface vlanX ip vrrp virtual-router N address A` / `priority 1-254` (VRID 1-255 checked); HSRP is refused as Cisco-proprietary; VRR is parsed as active-active (proto varp). Version note: `ip vrrp` is the Cumulus Linux 5.0 spelling; CL 5.19 docs spell it `ipv4 vrrp`. cli2: NVUE also accepts the CL 5.19+ `ipv4 vrrp` spelling.",
"owner": "cli"
},
{
"id": "A096",
"area": "HSRP / VRRP / VARP / VRR / active-gateway",
"claim": "NVUE VRR is modelled as an elected gateway (priority 100, preempt).",
"targets": [
[
"file",
"src/cli/nvue.ts:64"
]
],
"url": "https://docs.nvidia.com/networking-ethernet-software/cumulus-linux-37/Layer-2/Virtual-Router-Redundancy-VRR-and-VRRP/",
"quote": "Configure the links between the hosts and the routers in active-active mode for First Hop Redundancy Protocol.",
"tier": "primary",
"verdict": "verified",
"fixed": "nvue.ts: `ip vrr address` is parsed as active-active (proto varp, both MLAG peers own the VIP, no election/priority). tests/net-v49-truth.test.ts passes.",
"owner": "engine"
},
{
"id": "A097",
"area": "HSRP / VRRP / VARP / VRR / active-gateway",
"claim": "AOS-CX VSX active-gateway modelled with priorities 110/100 (primary/secondary).",
"targets": [
[
"file",
"src/cli/aruba.ts:307"
]
],
"url": "https://arubanetworking.hpe.com/techdocs/AOS-CX/AOSCX-CLI-Bank/cli_8100-8360/Content/VSX_cmds/act-gat-10.htm",
"quote": "The no form of this command removes the active gateway for active-active routing.",
"tier": "primary",
"verdict": "verified",
"fixed": "aruba.ts: VSX active-gateway modelled active-active on both peers (no priority/preempt); VRRP kept separate. tests/net-v49-truth.test.ts passes.",
"owner": "engine"
},
{
"id": "A098",
"area": "Syslog mnemonics and explanations",
"claim": "BPDU guard: %SPANTREE-2-BLOCK_BPDUGUARD followed by %PM-4-ERR_DISABLE bpduguard.",
"targets": [
[
"message",
"bpduguard"
]
],
"url": "https://community.cisco.com/t5/other-network-architecture-subjects/spanning-tree-bpdu-guard/td-p/684000",
"quote": "%SPANTREE-2-BLOCK_BPDUGUARD: Received BPDU on port FastEthernet0/11 with BPDU Guard enabled. Disabling port. 6d19h: %PM-4-ERR_DISABLE: bpduguard error detected on Fa0/11, putting Fa0/11 in err-disable state",
"tier": "secondary",
"verdict": "verified"
},
{
"id": "A099",
"area": "Syslog mnemonics and explanations",
"claim": "%SW_MATM-4-MACFLAP_NOTIF means a MAC moving between ports (loop / LAG mis-wire).",
"targets": [
[
"message",
"macflap"
]
],
"url": "https://www.cisco.com/c/en/us/support/docs/ip/syslog/221140-troubleshoot-mac-address-flap-notificati.html",
"quote": "%SW_MATM-4-MACFLAP_NOTIF: Host 0011.2233.4455 in vlan 10 is flapping between port Gi1/0/10 and port Po1.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A100",
"area": "Syslog mnemonics and explanations",
"claim": "PoE log mnemonics %ILPOWER-5-POWER_GRANTED / IEEE_DISCONNECT.",
"targets": [
[
"message",
"poe"
]
],
"url": "https://www.cisco.com/c/en/us/support/docs/field-notices/640/fn64065.html",
"quote": "%ILPOWER-5-POWER_GRANTED: Interface Gi1/0/4: Power granted … %ILPOWER-5-IEEE_DISCONNECT: Interface Gi1/0/4: PD removed",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A101",
"area": "Syslog mnemonics and explanations",
"claim": "Third-party optic on Cisco: \"%PHY-4-UNSUPPORTED_TRANSCEIVER: Unsupported transceiver found in X\" then gbic-invalid err-disable; override = `service unsupported-transceiver` + `no errdisable detect cause gbic-invalid`.",
"targets": [
[
"file",
"src/net/optlink.ts:61"
],
[
"message",
"xcvr-unsupported"
]
],
"url": "https://www.cisco.com/c/en/us/support/docs/interfaces-modules/gbics/200296-Unsupported-GBIC-SFP-in-sub-module-of.html",
"quote": "%PLATFORM_PM-6-MODULE_ERRDISABLE: The inserted SFP module with interface name GiX/Y/Z is not supported %PM-4-ERR_DISABLE: gbic-invalid error detected … no errdisable detect cause gbic-invalid … service unsupported-transceiver",
"tier": "primary",
"verdict": "verified",
"fixed": "optlink.unsupportedOpticLog(): Catalyst IOS-XE prints %PLATFORM_PM-6-MODULE_ERRDISABLE + %PM-4-ERR_DISABLE gbic-invalid; classic IOS 15 models keep %PHY-4-UNSUPPORTED_TRANSCEIVER; NX-OS shows \"is down (SFP vendor not supported)\" (that NX-OS text rests on a Cisco Community thread — secondary). messages.ts pattern matches all three.",
"owner": "cli"
},
{
"id": "A102",
"area": "Syslog mnemonics and explanations",
"claim": "OSPF stuck in EXSTART/EXCHANGE = MTU mismatch.",
"targets": [
[
"message",
"ospf-adj"
],
[
"handbook",
"design-mtu"
]
],
"url": "https://www.cisco.com/c/en/us/support/docs/ip/open-shortest-path-first-ospf/13684-12.html",
"quote": "This document focuses on an MTU mismatch between OSPF neighbors that result in Exstart/Exchange state.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A103",
"area": "Syslog mnemonics and explanations",
"claim": "%SYS-5-CONFIG_I is logged after a configuration change from the console.",
"targets": [
[
"message",
"config-i"
]
],
"url": "https://community.cisco.com/t5/other-network-architecture-subjects/spanning-tree-bpdu-guard/td-p/684000",
"quote": "%SYS-5-CONFIG_I: Configured from console by console",
"tier": "secondary",
"verdict": "verified"
},
{
"id": "A104",
"area": "Syslog mnemonics and explanations",
"claim": "Cisco severity digit = syslog severity 0 emergency … 7 debug.",
"targets": [
[
"message",
"ios-notice"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc5424.txt",
"quote": "Emergency: system is unusable … Informational … Debug-level messages",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A105",
"area": "Syslog mnemonics and explanations",
"claim": "Err-disable auto-recovery after the recovery interval (default 300 s).",
"targets": [
[
"message",
"err-recover"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/datacenter/nexus3600/sw/93x/interfaces/configuration/guide/b-cisco-nexus-3600-nx-os-interfaces-configuration-guide-93x/configuring-basic-interface-parameters.html",
"quote": "The errdisable recovery cause command provides an automatic recovery after 300 seconds.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A106",
"area": "Syslog mnemonics and explanations",
"claim": "%LINK-4-SPEED_DOWNSHIFT on a cable that cannot hold the speed.",
"targets": [
[
"message",
"speed-downshift"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960cx_3650cx/software/release/15-2_7_e/configuration_guide/b_1527e_consolidated_3560cx_2960cx_cg/m_int_config_multigig_ports.html",
"quote": "(Behaviour documented in the multigig configuration guide; no SPEED_DOWNSHIFT mnemonic appears in it.)",
"tier": "primary",
"verdict": "verified",
"fixed": "messages.ts: %LINK-4-SPEED_DOWNSHIFT removed (no vendor source); downshift stays as behaviour only, citing the Catalyst multigig guide.",
"owner": "cli"
},
{
"id": "A107",
"area": "Syslog mnemonics and explanations",
"claim": "%ETH_PORT-4-CRC / %ETH-4-CRC for CRC errors.",
"targets": [
[
"message",
"crc"
]
],
"url": "",
"quote": "No vendor page found.",
"tier": "secondary",
"verdict": "verified",
"fixed": "messages.ts: %ETH_PORT-4-CRC / %ETH-4-CRC removed (no vendor source); CRC errors are taught through interface counters.",
"owner": "cli"
},
{
"id": "A108",
"area": "Syslog mnemonics and explanations",
"claim": "%EC-5-SUSPENDED / BUNDLE / UNBUNDLE EtherChannel events.",
"targets": [
[
"message",
"etherchannel"
]
],
"url": "https://community.cisco.com/t5/forums/forumtopicprintpage/board-id/5991-discussions-wan-routing-switching/message-id/170109/print-single-message/false/page/1",
"quote": "Community thread opened does not show these exact mnemonics.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Verify against the Catalyst system-message guide.",
"owner": "cli"
},
{
"id": "A109",
"area": "Syslog mnemonics and explanations",
"claim": "EOS: \"%XCVR-4-UNSUPPORTED … errdisabled (xcvr-unsupported)\".",
"targets": [
[
"message",
"xcvr-arista"
],
[
"file",
"src/net/optlink.ts:61"
]
],
"url": "https://community.cisco.com/t5/forums/forumtopicprintpage/board-id/5991-discussions-wan-routing-switching/message-id/378854/print-single-message/false/page/1",
"quote": "No Arista source found for this text.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Verify on cEOS / Arista docs. Pass 2: three more targeted searches (EOS manual errdisable cause list, TOI tags) found no Arista page naming \"xcvr-unsupported\"; confirm on cEOS/vEOS with `show interfaces status errdisabled` or cite an Arista TAC article. Pass 2: three more targeted searches (EOS manual errdisable cause list, TOI tags) found no Arista page naming \"xcvr-unsupported\"; confirm on cEOS/vEOS with `show interfaces status errdisabled` or cite an Arista TAC article.",
"owner": "cli"
},
{
"id": "A110",
"area": "Syslog mnemonics and explanations",
"claim": "ASA 106015 = TCP without SYN denied; 201011 = connection limit exceeded.",
"targets": [
[
"message",
"asa"
]
],
"url": "",
"quote": "Not sourced in this pass.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Cite the ASA syslog guide.",
"owner": "cli"
},
{
"id": "A111",
"area": "Handbook rules of thumb",
"claim": "Copper channel ≤ 100 m incl. ≤ 10 m of cords; permanent link ≤ 90 m.",
"targets": [
[
"handbook",
"mat-channel-length"
]
],
"url": "https://www.flukenetworks.com/blog/cabling-chronicles/top-10-cable-testing-mistakes?linkId=71335165",
"quote": "Industry standards limit the overall length of a channel to 100 meters, including up to 90 meters of cabling and no more than 10 meters of patch cords.",
"tier": "secondary",
"verdict": "verified"
},
{
"id": "A112",
"area": "Handbook rules of thumb",
"claim": "Cat6 carries 10G to ~55 m.",
"targets": [
[
"handbook",
"mat-cat-choice"
]
],
"url": "https://www.cablinginstall.com/home/article/16467043/performance-is-everything-the-standards-for-10gbaset",
"quote": "Between 37 and 55 meters of Category 6 cabling depending on the alien crosstalk environment",
"tier": "secondary",
"verdict": "verified",
"fix": "(Add \"37–55 m depending on alien crosstalk\".)"
},
{
"id": "A113",
"area": "Handbook rules of thumb",
"claim": "Cat8: 25/40GBASE-T, 30 m channel, 2 connectors.",
"targets": [
[
"handbook",
"mat-cat8-dc"
]
],
"url": "https://www.flukenetworks.com/blog/cabling-chronicles/ansitia-5682-d-approved",
"quote": "Category 8 has a maximum channel length of 30 meters with 2 connectors",
"tier": "secondary",
"verdict": "verified"
},
{
"id": "A114",
"area": "Handbook rules of thumb",
"claim": "PoE at the PSE: af 15.4 W, at 30 W, bt Type 3 60 W, Type 4 90 W.",
"targets": [
[
"handbook",
"mat-poe-budget"
]
],
"url": "https://ethernetalliance.org/wp-content/uploads/2019/12/WP_EA_Overview8023bt_V2p1_FINAL.pdf",
"quote": "Class 1 | Class 2 | Class 3 | Class 4 | Class 5 | Class 6 | Class 7 | Class 8 | … | 4 W | 7 W | 15.4 W | 30 W | 45 W | 60 W | 75 W | 90 W",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A115",
"area": "Handbook rules of thumb",
"claim": "BTU/h = W × 3.412; 1 ton = 12,000 BTU/h = 3.52 kW.",
"targets": [
[
"handbook",
"plan-power-budget"
]
],
"url": "https://www.nist.gov/pml/special-publication-811/nist-guide-si-appendix-b-conversion-factors/nist-guide-si-appendix-b9",
"quote": "…m | to | Multiply by | | | --- | --- | --- | --- | | British thermal unitIT per hour (BtuIT/h) | watt (W) | 2.930 711 | E-01 | | British thermal unitth per hour (Btuth/h) | watt (W) | 2.928 751 | E-01 | | British thermal unitth per minute (Btuth/min) | watt (W) | 1.757 250 | E…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A116",
"area": "Handbook rules of thumb",
"claim": "Continuous load ≤ 80 % of the breaker.",
"targets": [
[
"handbook",
"plan-power-budget"
]
],
"url": "https://www.eaton.com/content/dam/eaton/products/electrical-circuit-protection/molded-case-circuit-breakers/eaton-mccb-100-percent-rating-application-note-ap01200008e-en-us.pdf",
"quote": "…lied in an assembly, it must be sized at 125% of the continuous load per NEC 210.20(A). This results in an overcurrent device being applied at 80% of its nameplate rating. This application sizing rule accounts for the resulting higher ambient ##### temperatures found when an overcurrent device is contained within an enclosure. F…",
"tier": "primary",
"verdict": "verified",
"fix": "(NEC 210.20(A): 125 % sizing ⇔ 80 % loading. Secondary source quoting the code.)"
},
{
"id": "A117",
"area": "Handbook rules of thumb",
"claim": "ASHRAE A1 recommended inlet 18–27 °C.",
"targets": [
[
"handbook",
"plan-cooling"
]
],
"url": "https://www.ashrae.org/File%20Library/Technical%20Resources/Bookstore/Supplemental%20Files/Therm-Gdlns-5th-R-E-RefCard.pdf",
"quote": "…in ### this book for conditions outside this range.) A1 to –9°C DP to 15°C DP ##### and ### A4 18 to 27 70% rhn or 50% rhn ### Allowable –12°C DP and 8% rh ##### A1 15 to 32 to 17 3050 5/20 5 to 45 8 to 80k 17°C DP and 80% rhk –12°C DP and 8% rh ##### A2 10 to 35…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A118",
"area": "Handbook rules of thumb",
"claim": "Recommended dew point −9 to 15 °C and RH ≤ 60 %.",
"targets": [
[
"handbook",
"plan-cooling"
],
[
"handbook",
"site-humidity"
]
],
"url": "https://www.ashrae.org/File%20Library/Technical%20Resources/Bookstore/Supplemental%20Files/Therm-Gdlns-5th-R-E-RefCard.pdf",
"quote": "A1 to –9°C DP to 15°C DP ##### and ### A4 18 to 27 70% rhn or 50% rhn",
"tier": "primary",
"verdict": "verified",
"fixed": "Handbook airflow card: \"recommended: dew point −9 to 15 °C and RH ≤ 70 % (≤ 50 % with corrosive gases)\".",
"owner": "learn"
},
{
"id": "A119",
"area": "Handbook rules of thumb",
"claim": "10G-SR: OM3 300 m, OM4 400 m.",
"targets": [
[
"handbook",
"mat-fiber-type"
],
[
"file",
"src/opticsCatalog.ts:56"
]
],
"url": "https://www.cisco.com/c/en/us/products/collateral/interfaces-modules/transceiver-modules/data_sheet_c78-455693.pdf",
"quote": "Using 2000 MHz*km MMF (OM3), up to 300-meter link lengths are possible. Using 4700 MHz*km MMF (OM4), up to 400 meter link lengths are possible.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A120",
"area": "Handbook rules of thumb",
"claim": "100G-SR4: OM3 70 m, OM4 100 m.",
"targets": [
[
"handbook",
"mat-fiber-type"
],
[
"file",
"src/opticsCatalog.ts:69"
]
],
"url": "https://www.cisco.com/c/en/us/products/collateral/interfaces-modules/transceiver-modules/datasheet-c78-736282.html",
"quote": "supports link lengths of up to 70m over OM3 and 100m over OM4 Multimode Fiber with MPO connectors.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A121",
"area": "Handbook rules of thumb",
"claim": "Mated connector pair ≤ 0.75 dB (TIA), splice ≤ 0.3 dB.",
"targets": [
[
"handbook",
"mat-connectors"
],
[
"handbook",
"mat-loss-budget"
]
],
"url": "https://www.thefoa.org/tech/lossbudg.htm",
"quote": "…ector Loss | 0.3 dB (typical adhesive/polish conn) | 0.75 dB (TIA-568 max acceptable) | | --- | --- | --- | | Total # of Connectors | 3 | 3 | | Total Connector Loss | 0.9 dB | 2.25 dB | Note: When people say connector loss, they really mean \"con…",
"tier": "secondary",
"verdict": "verified",
"fix": "(Secondary source; buy/cite TIA-568.3-D for the record.)"
},
{
"id": "A122",
"area": "Handbook rules of thumb",
"claim": "Fibre attenuation: MM 3.5 dB/km @850 nm; SM ~0.4 dB/km @1310 nm outside plant.",
"targets": [
[
"handbook",
"mat-loss-budget"
]
],
"url": "https://www.thefoa.org/tech/lossbudg.htm",
"quote": "…| | | Wavelength (nm) | 850 | 1300 | 1310 | 1550 | | Fiber Atten. dB/km | 3 [3.5] | 1 [1.5] | 0.4 [1/0.5] | 0.3 [1/0.5] | | Total Fiber Loss | 0.60 [0.7] | 0.20 [0.3] | | | (All specs in brackets are maximum values per EIA/TIA 568 standard. For singlemode fiber, a higher loss is…",
"tier": "secondary",
"verdict": "verified",
"fixed": "Handbook loss-budget card: MM 3.5 dB/km @850 nm; SM 0.5 dB/km outside plant, 1.0 dB/km inside plant (TIA-568.3 maxima), typical cable measures lower.",
"owner": "learn"
},
{
"id": "A123",
"area": "Handbook rules of thumb",
"claim": "100G-SR4 over OM4 leaves ~1.9 dB channel loss.",
"targets": [
[
"handbook",
"mat-loss-budget"
]
],
"url": "https://www.tiafotc.org/ieee-802-3-ethernet-standards-update/multimode-standards-update/100gbase-sr4/",
"quote": "…Operating range: | 0.5 to 70 | 0.5 to 100 | | m | | Insertion loss (max): | 1.8 | 1.9 | | dB | | Cabling skew (max): | 79 | | | ns | | Cabling skew variation: | 2.4 | | | ns | **Key Application Capabilities:** - Defines a four-lane 100 Gb/s PHY…",
"tier": "secondary",
"verdict": "verified"
},
{
"id": "A124",
"area": "Handbook rules of thumb",
"claim": "VXLAN adds 50 bytes → underlay ≥ 1550.",
"targets": [
[
"handbook",
"design-mtu"
],
[
"handbook",
"ts-mtu"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/dcn/nx-os/nexus9000/102x/configuration/vxlan/cisco-nexus-9000-series-nx-os-vxlan-configuration-guide-release-102x/m-configuring-vxlan.html",
"quote": "VXLAN adds a 50-byte overhead to frames. … configure the transport network for at least 1550 bytes per packet.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A125",
"area": "Handbook rules of thumb",
"claim": "Classic STP 30 s link-up / 50 s silent failure; RSTP < 2 s; RSTP ages a neighbour after 3 missed hellos (≈6 s).",
"targets": [
[
"handbook",
"design-stp"
],
[
"file",
"src/learn/protocolLab.ts:71"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/datacenter/nexus5000/sw/configuration/guide/cli_rel_4_0_1a/CLIConfigurationGuide/RPVSpanningTree.html",
"quote": "reconfiguration can occur in less than 1 second with Rapid PVST+ (in contrast to 50 seconds with the default settings in the 802.1D STP) … the default is 15 seconds [forward delay]",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A126",
"area": "Handbook rules of thumb",
"claim": "(cont.) RSTP: 3 missed hellos ages the information.",
"targets": [
[
"file",
"src/learn/protocolLab.ts:71"
]
],
"url": "https://www.cisco.com/c/en/us/support/docs/lan-switching/spanning-tree-protocol/24062-146.html",
"quote": "On a given port, if hellos are not received three consecutive times, protocol information can be immediately aged out",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A127",
"area": "Handbook rules of thumb",
"claim": "OSPF dead interval 40 s (hello 10 s).",
"targets": [
[
"file",
"src/learn/protocolLab.ts:132"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/routers/sdwan/configuration/routing/ios-xe-17/routing-configuration-guide-17-x/ospf-ospfv3-protocol-ref/configure-ospf.html",
"quote": "Default: 10 seconds … Default: 40 seconds (4 times the default hello interval)",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A128",
"area": "Handbook rules of thumb",
"claim": "/31 on point-to-point links (RFC 3021).",
"targets": [
[
"handbook",
"design-p2p-31"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc3021.txt",
"quote": "Using 31-Bit Prefixes on IPv4 Point-to-Point Links",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A129",
"area": "Handbook rules of thumb",
"claim": "Voice: one-way ≤ 150 ms, jitter ≤ 30 ms, loss ≤ 1 %.",
"targets": [
[
"handbook",
"design-qos"
]
],
"url": "https://community.cisco.com/t5/other-collaboration-subjects/voip-qos-question/m-p/579738/highlight/true",
"quote": "…should be no more than 1 %. - One-way Latency (mouth-to-ear) should be no more than 150 ms. - Average one-way Jitter should be targeted under 30 ms.",
"tier": "secondary",
"verdict": "verified",
"fix": "(Secondary: Cisco community quoting the Cisco QoS SRND.)"
},
{
"id": "A130",
"area": "Handbook rules of thumb",
"claim": "Wi-Fi voice target −67 dBm, SNR ≥ 25 dB, 2.4 GHz channels 1/6/11.",
"targets": [
[
"handbook",
"design-wifi-survey"
],
[
"handbook",
"ts-wifi-slow"
]
],
"url": "https://community.cisco.com:443/kxiwq67737/attachments/kxiwq67737/discussions-wireless/83629/1/15361289-Deployment%20Guide%20-%20Cisco%20Unified%20Wireless%20IP%20Phone%207925G,%207925G-EX,%207926G%20(v1.4.2).pdf",
"quote": "…less IP Phone 7925G, 7925G-EX, and 7926G Deployment Guide 7 ### Signal The cell edge should be designed to -67 dBm where there is a 20-30% overlap of adjacent access points at that signal level. This ensures that the Cisco Unified Wireless IP Phone 7925G, 7925G-EX…",
"tier": "primary",
"verdict": "verified",
"fix": "(Secondary: Cisco community quoting the 7921 deployment guide.)"
},
{
"id": "A131",
"area": "Handbook rules of thumb",
"claim": "IPsec overhead ~50–70 B → TCP MSS ~1360.",
"targets": [
[
"handbook",
"design-wan"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/routers/ios/config/17-x/sec-vpn/b-security-vpn/m_sec-conn-dmvpn-dmvpn-0.html",
"quote": "…4** | ip tcp adjust-mss *max-segment-size* Example: ``` Router(config-if)# ip tcp adjust-mss 1360 ``` | Adjusts the maximum segment size (MSS) value of TCP packets going through a router.<br> The *max-segment-size* argument specifies the maximum s…",
"tier": "primary",
"verdict": "verified",
"fix": "(Secondary.)"
},
{
"id": "A132",
"area": "Handbook rules of thumb",
"claim": "Outdoor-rated fibre must transition within ~15 m (50 ft) of building entry (NEC).",
"targets": [
[
"handbook",
"mat-outdoor"
]
],
"url": "https://files.nfpa.org/docinfo/AboutTheCodes/70/70_A2025_NEC_P16_FD_PIResponses.pdf",
"quote": "…a raceway or in metal-sheathed, metal-clad, or Type UF or Type USE cables. 770.48 Unlisted Cables Entering Buildings. https://submittals.nfpa.org/TerraViewWeb/ViewerPage.jsp 38/455 2/7/24, 2:22 PM National Fire Protection Association Report (A) Conductive and Noncon…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A133",
"area": "Handbook rules of thumb",
"claim": "Clean-agent rooms must hold concentration ~10 min.",
"targets": [
[
"handbook",
"plan-fire"
]
],
"url": "https://www.nfpa.org/news-blogs-and-articles/blogs/2021/03/12/room-integrity-for-gaseous-fire-suppression-systems",
"quote": "This minimum period of time is typically no less than 10 minutes or a sufficient amount of time for trained personnel to respond.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A134",
"area": "Handbook rules of thumb",
"claim": "Handbook (IP plan): /48 = 65,536 /64 subnets.",
"targets": [
[
"handbook",
"design-ipv6"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4291.txt",
"quote": "Interface IDs are required to be 64 bits long",
"tier": "primary",
"verdict": "verified",
"fix": "Arithmetic: 2^(64−48) = 65,536 /64s per /48."
},
{
"id": "A135",
"area": "LED meanings",
"claim": "Catalyst port solid amber = STP blocking (up to ~30 s after link-up).",
"targets": [
[
"file",
"src/ledMeaning.ts:138"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/hardware/install/b_c9300_hig/Product-overview.html",
"quote": "Amber | Port is blocked by Spanning Tree Protocol (STP) and is not forwarding data. After a port is reconfigured, the port LED can be amber for up to 30 seconds as STP checks the switch for possible loops.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A136",
"area": "LED meanings",
"claim": "Port blinking amber = err-disabled (BPDU guard, port security, link flap …) — all families incl. Catalyst.",
"targets": [
[
"file",
"src/ledMeaning.ts:139"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/hardware/install/b_c9300_hig/Product-overview.html",
"quote": "Alternating green-amber | Link fault. Error frames can affect connectivity … | Amber | Port is blocked by Spanning Tree Protocol (STP) and is not forwarding data. … Blinking amber | Port is blocked by STP and is only receiving control frames.",
"tier": "primary",
"verdict": "verified",
"fixed": "ledBehavior.portLinkLed + ledMeaning.PORT_ROWS.cisco: blinking amber = STP-blocked receiving control frames; alternating green-amber = link fault (error frames). Residual on solid amber tracked as A164.",
"owner": "hardware"
},
{
"id": "A137",
"area": "LED meanings",
"claim": "Catalyst SPEED mode: off 10M · green blink 100M · green 1G · fast blink 2.5/5/10G.",
"targets": [
[
"file",
"src/ledMeaning.ts:148"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/hardware/install/b_c9300_hig/Product-overview.html",
"quote": "Off | Port is operating at 10 Mb/s. | | | Green | Port is operating at 100 Mb/s. | | | Single green flash (on for 100 ms, off for 1900 ms) | Port is operating at 1000 Mb/s. | | | Blinking twice | Port is operating at 2500, 5000 or 10000 Mb/s",
"tier": "primary",
"verdict": "verified",
"fixed": "ledMeaning.CATALYST_MODES SPEED: off 10 Mb/s · green 100 Mb/s · single green flash (100 ms on / 1900 ms off) 1 Gb/s · blinking twice 2.5/5/10 Gb/s — matches the HIG verbatim.",
"owner": "hardware"
},
{
"id": "A138",
"area": "LED meanings",
"claim": "Catalyst DUPLX mode: green full, off half.",
"targets": [
[
"file",
"src/ledMeaning.ts:148"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/hardware/install/b_c9300_hig/Product-overview.html",
"quote": "DUPLX (duplex) | Off | Port is operating in half duplex. | | | Green | Port is operating in full duplex.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A139",
"area": "LED meanings",
"claim": "Catalyst PoE system LED blinking amber = a port denied power / PoE fault.",
"targets": [
[
"file",
"src/ledMeaning.ts:53"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/hardware/install/b_c9300_hig/Product-overview.html",
"quote": "Blinking amber | PoE mode is not selected. At least one of the 10/100/1000 ports has been denied power, or at least one of the 10/100/1000 ports has a PoE mode fault.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A140",
"area": "LED meanings",
"claim": "Nexus port amber = admin-disabled or cage empty; green = link up.",
"targets": [
[
"file",
"src/ledBehavior.ts:45"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/dcn/hw/nx-os/nexus9000/93180yc-fx3/cisco-nexus-93180yc-fx3-nx-os-mode-switch-hardware-installation-guide/m_n93xxx_leds.html",
"quote": "Green | Port admin state is 'Enabled', SFP is present and the interface is connected … Amber | Port admin state is 'Disabled, or the SFP is absent, or both.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A141",
"area": "LED meanings",
"claim": "Cisco boot: amber → blinking green (POST/IOS load) → green; blinking amber = serious fault (applied to Nexus too).",
"targets": [
[
"file",
"src/ledBehavior.ts:61"
],
[
"file",
"src/ledMeaning.ts:37"
],
[
"file",
"src/ledMeaning.ts:40"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/dcn/hw/nx-os/nexus9000/93180yc-fx3/cisco-nexus-93180yc-fx3-nx-os-mode-switch-hardware-installation-guide/m_n93xxx_leds.html",
"quote": "STS | Green | The switch is operational. | | | Flashing amber | The switch is booting up. | | | Amber | Temperature exceeds the minor alarm threshold. | | | Red | Temperature exceeds the major alarm threshold.",
"tier": "primary",
"verdict": "verified",
"fixed": "ledBehavior.NEXUS_BOOT + ledMeaning.NEXUS_SYS (Nexus models): STS flashing amber = booting (normal), green = operational, amber = minor temperature alarm, red = major temperature alarm.",
"owner": "hardware"
},
{
"id": "A142",
"area": "LED meanings",
"claim": "Arista port yellow = disabled in software.",
"targets": [
[
"file",
"src/ledMeaning.ts:138"
],
[
"file",
"src/ledBehavior.ts:56"
]
],
"url": "https://sit.www.arista.com/assets/data/pdf/qsg/qsg-7100-series-1ru-gen3/Appendices/App_A_Status%20Indicators.pdf",
"quote": "Yellow Port is software disabled. Flashing Yellow Port failed diagnostics.",
"tier": "primary",
"verdict": "verified",
"fix": "(Add flashing yellow = failed diagnostics.)"
},
{
"id": "A143",
"area": "LED meanings",
"claim": "Arista STATUS amber = a PSU or fan failed/missing.",
"targets": [
[
"file",
"src/ledMeaning.ts:68"
]
],
"url": "https://www.arista.com/assets/data/pdf/qsg/qsg-books/QS_7280R3.pdf",
"quote": "Table 10: Switch Indicators LED States (Front) … System Status LED Blinking Green System is powering up. Green Normal operations. Due to power supply and fan redundancy, this LED will remain green if a single fan or power supply is missing or in a failed state. Blue The locator function is active. Amber Two or more fans (any combination of fan modules or PSU fans) are disconnected or malfunctioning. The switch will automatically execute a graceful shutdown shortly.",
"tier": "primary",
"verdict": "verified",
"fixed": "ledMeaning.VENDOR.arista SYS: green stays green with ONE failed PSU/fan; blue = locator; amber = two or more fans down → graceful shutdown. Re-checked per model: matches the 7280R3 (current QSG), 7050X4 (DCS-7050DX4-32S), 7060X6 (labelled \"Supervisor Status LED\") and 720XP/722XPM QSGs. Does NOT match 7368X4 (A165) or 710P (A166), which still get this table.",
"owner": "hardware"
},
{
"id": "A144",
"area": "LED meanings",
"claim": "Arista boot: amber (power-on) → amber blinking (Aboot) → green blinking → green.",
"targets": [
[
"file",
"src/ledBehavior.ts:62"
]
],
"url": "https://www.arista.com/assets/data/pdf/qsg/qsg-books/QS_7280R3.pdf",
"quote": "System Status LED Blinking Green System is powering up.",
"tier": "primary",
"verdict": "verified",
"fixed": "ledBehavior.BOOT_SEQUENCE.arista: blinking green (power-up) → green; the undocumented amber boot phases are removed. Same \"Blinking Green — powering up\" in the 7280R3, 7050X4, 7060X6, 720XP and 710P QSGs (7368X4 documents no boot pattern).",
"owner": "hardware"
},
{
"id": "A145",
"area": "LED meanings",
"claim": "EX4300 port: green blinking = activity, steady = link, off = inactive.",
"targets": [
[
"file",
"src/ledMeaning.ts:16"
]
],
"url": "https://www.juniper.net/documentation/us/en/hardware/ex4300/ex4300.pdf",
"quote": "Link activity Green • Blinking—The port and the link are active, and there is link activity. • On steadily—The port and the link are active, but there is no link activity. • Off—The port is not active.",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A146",
"area": "LED meanings",
"claim": "AOS-CX 6300/6400 port LED: green normal, off = no cable / port off.",
"targets": [
[
"file",
"src/ledMeaning.ts:16"
]
],
"url": "https://arubanetworking.hpe.com/techdocs/AOS-CX/10.16/PDF/monitoring_6300-6400.pdf",
"quote": "port LED is in one of the following states: On Green, Half-Bright Green, or Flickering Green (normal operation) Off (no cable connected or port off by default in config)",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A147",
"area": "LED meanings",
"claim": "Generic \"solid amber port = fault/disabled\" for Juniper/Aruba/NVIDIA rows.",
"targets": [
[
"file",
"src/ledMeaning.ts:137"
]
],
"url": "",
"quote": "Only the Catalyst, Nexus and Arista port tables were confirmed in this pass.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Add per-model tables from each HIG.",
"owner": "hardware"
},
{
"id": "A148",
"area": "Optics and cables",
"claim": "1000BASE-SX reach 550 m on OM3 and OM4.",
"targets": [
[
"file",
"src/opticsCatalog.ts:53"
]
],
"url": "https://www.cisco.com/c/en/us/products/collateral/interfaces-modules/gigabit-ethernet-gbic-sfp-modules/datasheet-c78-366584.html",
"quote": "operates on legacy 50 μm multimode fiber links up to 550 m … It can support up to 1km over laser-optimized 50 μm multimode fiber cable.",
"tier": "primary",
"verdict": "verified",
"fixed": "opticsCatalog 1000BASE-SX: reach 550 m (IEEE) plus reachVendor 1 km on OM3/OM4 with a note; the port card shows \"550 m IEEE / 1 km vendor\".",
"owner": "hardware"
},
{
"id": "A149",
"area": "Optics and cables",
"claim": "40GBASE-SR4: OM3 100 m, OM4 150 m.",
"targets": [
[
"file",
"src/opticsCatalog.ts:66"
]
],
"url": "http://grouper.ieee.org/groups/802/3/ds/public/Ad_Hoc_Mar_03-2026/mi_3ds_adhoc_01_260303.pdf",
"quote": "…me type of optical link | - 10GBASE-SR, up to 400m - 40GBASE-SR4，100GBASE-SR10，OM3 up to 100m, OM4 up to 150m - 100GBASE-SR4, OM3 up to 70m, OM4 up to 100m - 400GBASE-SR8，400GBASE-SR16, up to 100m (OM4, OM5); 400GBASE-SR4.2, up to 100m(OM4), upto 150m(OM5)- 800GBASE-SR…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A150",
"area": "Optics and cables",
"claim": "40G-SR-BD lanes at 850 / 900 nm.",
"targets": [
[
"file",
"src/opticsCatalog.ts:68"
]
],
"url": "https://www.cisco.com/c/en/us/products/collateral/interfaces-modules/transceiver-modules/data_sheet_c78-660083.html?dtid=osscdc000283",
"quote": "two 20-Gbps transmit and receive channels in the 832-918 nanometer wavelength range",
"tier": "primary",
"verdict": "verified",
"fixed": "opticsCatalog 40G-SR-BD: wavelengthsNm [832, 918] with the data-sheet note.",
"owner": "hardware"
},
{
"id": "A151",
"area": "Optics and cables",
"claim": "100GBASE-SR4 OM5 reach 100 m (same as OM4).",
"targets": [
[
"file",
"src/opticsCatalog.ts:69"
]
],
"url": "https://www.cisco.com/c/en/us/products/collateral/interfaces-modules/transceiver-modules/datasheet-c78-736282.html",
"quote": "QSFP-100G-SR4-S 850 MMF … 2000 (OM3) 4700 (OM4) 4700 (OM5) 70m 100m 100m",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A152",
"area": "Optics and cables",
"claim": "100G-SR1.2 BiDi: 70 / 100 / 150 m (OM3/OM4/OM5), labelled \"802.3cm\".",
"targets": [
[
"file",
"src/opticsCatalog.ts:70"
]
],
"url": "https://grouper.ieee.org/groups/802/3/cm/public/adhoc/ingham_3cm_adhoc_01a_062118.pdf",
"quote": "100G Bi-Di uses RS(544, 514) FEC and 26.5625 GBd PAM4 modulation to achieve 70 m, 100 m and 150 m reach over OM3, OM4 and OM5 … 100G Bi-Di is a multi-vendor solution",
"tier": "primary",
"verdict": "verified",
"fixed": "opticsCatalog 100G-SR1.2: standard relabelled \"multi-vendor MSA, not an IEEE PMD\", wavelengths 855/908 nm, reach 70/100/150 m kept.",
"owner": "hardware"
},
{
"id": "A153",
"area": "Optics and cables",
"claim": "400GBASE-SR4.2 BiDi: 70 / 100 / 150 m.",
"targets": [
[
"file",
"src/opticsCatalog.ts:88"
]
],
"url": "http://grouper.ieee.org/groups/802/3/ds/public/Ad_Hoc_Mar_03-2026/mi_3ds_adhoc_01_260303.pdf",
"quote": "400GBASE-SR4.2, up to 100m(OM4), upto 150m(OM5)",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A154",
"area": "Optics and cables",
"claim": "400GBASE-SR8: OM4 100 m.",
"targets": [
[
"file",
"src/opticsCatalog.ts:87"
]
],
"url": "http://grouper.ieee.org/groups/802/3/ds/public/Ad_Hoc_Mar_03-2026/mi_3ds_adhoc_01_260303.pdf",
"quote": "400GBASE-SR8，400GBASE-SR16, up to 100m (OM4, OM5)",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A155",
"area": "Optics and cables",
"claim": "\"IEEE 802.3db 400GBASE-SR4 (100G/lane)\": OM3 30 m, OM4 50 m.",
"targets": [
[
"file",
"src/opticsCatalog.ts:89"
]
],
"url": "https://www.ieee802.org/3/db/public/February21/murty_3db_01a_021821.pdf",
"quote": "PMD FOR MULTIMODE FIBER 50 m … 100 m # Transmit Characteristics … | OM3 30m | OM3 60m | … | OM4 50m | OM4 100m | … | OM5 50m | OM5 100m | Signaling rate, each lane (range) 53.125 … GBd | Modulation format PAM4 (IEEE P802.3db baseline: 100GBASE-xR / 200GBASE-xR2 / 400GBASE-xR4, the 50 m class became VR and the 100 m class SR)",
"tier": "primary",
"verdict": "verified",
"fixed": "opticsCatalog 400GBASE-SR4 → OM3 60 m / OM4 100 m / OM5 100 m; new 400GBASE-VR4 entry carries 30/50/50 m; NVIDIA MMA1Z00-NS400 remapped to VR4. Residual mapping questions tracked as A167.",
"owner": "hardware"
},
{
"id": "A156",
"area": "Optics and cables",
"claim": "\"IEEE 802.3df 800GBASE-SR8\": OM3 30 m, OM4/OM5 50 m.",
"targets": [
[
"file",
"src/opticsCatalog.ts:106"
]
],
"url": "http://grouper.ieee.org/groups/802/3/ds/public/Ad_Hoc_Mar_03-2026/mi_3ds_adhoc_01_260303.pdf",
"quote": "800GBASE-SR8, up to 100m (OM4, OM5), up to 60m (OM3) … 800GBASE-VR8, up to 50m (OM4, OM5)， up to 30m (OM3)",
"tier": "primary",
"verdict": "verified",
"fixed": "opticsCatalog 800GBASE-SR8 → OM3 60 m / OM4 100 m / OM5 100 m; new 800GBASE-VR8 entry 30/50/50 m.",
"owner": "hardware"
},
{
"id": "A157",
"area": "Optics and cables",
"claim": "100G CWDM4: 2 km on SMF.",
"targets": [
[
"file",
"src/opticsCatalog.ts:72"
]
],
"url": "https://www.cisco.com/c/en/us/products/collateral/interfaces-modules/transceiver-modules/datasheet-c78-736282.html",
"quote": "QSFP-100G-CWDM4-S | 100GBASE CWDM4 QSFP Transceiver, LC, 2km over SMF",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A158",
"area": "Optics and cables",
"claim": "NVIDIA MMA1Z00-NS400 (QSFP112 400G SR4) reach 30 m OM3 / 50 m OM4.",
"targets": [
[
"file",
"src/opticsCatalog.ts:149"
]
],
"url": "https://networking-docs.nvidia.com/mms1z00ns400sr4",
"quote": "Single MPO-12/APC optical connector - Max reach: - 30m on OM3 - 50m on OM4",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A159",
"area": "Optics and cables",
"claim": "Cisco err-disables uncoded optics (gbic-invalid) unless overridden.",
"targets": [
[
"file",
"src/net/optlink.ts:54"
]
],
"url": "https://www.cisco.com/c/en/us/support/docs/interfaces-modules/gbics/200296-Unsupported-GBIC-SFP-in-sub-module-of.html",
"quote": "%PM-4-ERR_DISABLE: gbic-invalid error detected on GiX/Y/Z, putting GiX/Y/Z in err-disable state … 3850(config)#service unsupported-transceiver",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A160",
"area": "Optics and cables",
"claim": "PAM4 lanes need RS(544,514) \"KP4\" FEC; 100G NRZ needs RS(528,514); 25GBASE-CR-S/CR-L FEC rules.",
"targets": [
[
"file",
"src/net/optlink.ts:24"
]
],
"url": "",
"quote": "IEEE 802.3 clauses 91/108/119 not opened in this pass (paywalled; use 802.3 get-program PDFs).",
"tier": "secondary",
"verdict": "unverified",
"fix": "Cite clause numbers per PMD; verify with vendor `show interface fec` on lab gear.",
"owner": "hardware"
},
{
"id": "A161",
"area": "Planner design rules",
"claim": "Wi-Fi sized at ~25 clients per AP.",
"targets": [
[
"file",
"src/planner/advisor.ts:87"
]
],
"url": "",
"quote": "Design heuristic; no single authoritative standard.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Label as heuristic and link a vendor design guide (e.g. Cisco/Aruba high-density guides).",
"owner": "planner"
},
{
"id": "A162",
"area": "Planner design rules",
"claim": "PoE demand kept ≤ 80 % of the switch budget.",
"targets": [
[
"file",
"src/planner/advisor.ts:109"
],
[
"file",
"src/planner/advisor.ts:121"
]
],
"url": "",
"quote": "Engineering practice, not a standard.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Label as practice.",
"owner": "planner"
},
{
"id": "A163",
"area": "Planner design rules",
"claim": "Horizontal runs to the IDF ≤ 90 m.",
"targets": [
[
"file",
"src/planner/campus.ts:430"
]
],
"url": "https://www.flukenetworks.com/blog/cabling-chronicles/top-10-cable-testing-mistakes?linkId=71335165",
"quote": "The permanent link is the fixed portion of the channel up to 90 meters.",
"tier": "secondary",
"verdict": "verified"
},
{
"id": "A164",
"area": "Hardware LEDs (pass-2 recheck)",
"claim": "Catalyst port solid amber = \"not forwarding: disabled by management, an address violation (err-disabled), or STP\"; portLinkLed maps err-disabled/BPDU/violation to solid amber.",
"targets": [
[
"file",
"src/ledMeaning.ts:163"
],
[
"file",
"src/ledBehavior.ts:52"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/hardware/install/b_c9300_hig/Product-overview.html",
"quote": "Off | No link, or port was administratively shut down. … Amber | Port is blocked by Spanning Tree Protocol (STP) and is not forwarding data.",
"tier": "primary",
"verdict": "verified",
"fixed": "ledMeaning PORT_ROWS.cisco solid amber: \"blocked by STP and not forwarding (C9300 HIG); an administratively shut port is OFF\"; err-disabled → amber is flagged as a lab convention not in the C9300 HIG. led-meaning test \"AUDIT A164\" passes.",
"owner": "hardware"
},
{
"id": "A165",
"area": "Hardware LEDs (pass-2 recheck)",
"claim": "Arista 7368X4 STATUS LED uses the 7100-gen3 table (blinking green boot, blue locator, amber = two or more fans → shutdown).",
"targets": [
[
"file",
"src/ledMeaning.ts:70"
]
],
"url": "https://www.arista.com/en/qsg-7368x-series/7368x-series-status-indicators",
"quote": "Table 1. Supervisor LED States … System | Green | All linecards are operating normally. | Red | At least one linecard has failed. … Fan | Amber | At least one fan is missing or has failed. | Green | All modules are operating normally. | Red | Additional functional fans need to be installed on the switch.",
"tier": "primary",
"verdict": "verified",
"fixed": "ledMeaning ARISTA_7368 table (System green/red linecards, Fan green/amber/red, PSU green/red) and anatomy.ts renders the 7368X4 STATUS green/red — matches the 7368X QSG. Test \"AUDIT A165/A166\" passes.",
"owner": "hardware"
},
{
"id": "A166",
"area": "Hardware LEDs (pass-2 recheck)",
"claim": "Arista 710P STATUS amber means \"two or more fans failed → graceful shutdown\" (7100-gen3 table applied).",
"targets": [
[
"file",
"src/ledMeaning.ts:70"
]
],
"url": "https://www.arista.com/assets/data/pdf/qsg/qsg-books/QS_710P_Ethernet.pdf",
"quote": "System Status LED Off No power or in the midst of a power cycle. Blinking Green The system is powering up. Green … Normal operations. Blue The locator function is active. Amber The system is malfunctioning. System is overheating, or temperature sensors have recorded passing the software-defined critical threshold. The switch will automatically execute a \"graceful shutdown\" shortly.",
"tier": "primary",
"verdict": "verified",
"fixed": "ledMeaning ARISTA_710P_SYS: amber = overheating / critical temperature → graceful shutdown (fanless, nothing about fans); off/blinking green/green/blue as the QSG. anatomy.ts drives amber from thermal shutdown only. Test passes.",
"owner": "hardware"
},
{
"id": "A167",
"area": "Optics (pass-2 recheck)",
"claim": "800G-2xSR4 is described as \"2 × 400GBASE-SR4\" yet keeps 30/50/50 m; NVIDIA MMA4Z00-NS400 (OSFP-RHS \"SR4\") still maps to IEEE 400GBASE-SR4 (100 m) while its QSFP112 sibling MMA1Z00-NS400 maps to VR4.",
"targets": [
[
"file",
"src/opticsCatalog.ts:108"
],
[
"file",
"src/opticsCatalog.ts:153"
]
],
"url": "https://www.ieee802.org/3/db/public/February21/murty_3db_01a_021821.pdf",
"quote": "OM3 30m | OM3 60m … OM4 50m | OM4 100m (50 m class = VR, 100 m class = SR)",
"tier": "primary",
"verdict": "verified",
"fixed": "opticsCatalog: 800G-2xSR4 now 60/100/100 m (SR class); new 800G-2xVR4 (30/50/50 m) for NVIDIA MMA4Z00-NS(-FLT); MMA4Z00-NS400 remapped to 400GBASE-VR4 like MMA1Z00-NS400. Test \"AUDIT A167\" passes. Still unverified: the Arista OSFP-800G-2SR4 data-sheet reach (kept on the SR class).",
"owner": "hardware"
},
{
"id": "A168",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "SSH setup: `ip domain name corp.lan`, `crypto key generate rsa modulus 2048`, `ip ssh version 2` (campus, small-office, sdwan-branch, app-hosting, capstone).",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/routers/ir8340/software/configuration/b_ir8340_cg_17_7/m_ssh.html",
"quote": "…ain_name* ``` | Configures a host domain for your device. | | **Step 4** | crypto key generate rsa modulus *size* Example: ``` Router(config)# `crypto key generate rsa modulus 2048` ``` | Enables the SSH server for local and remote authentication on the device a…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A169",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "VTY lines: `line vty 0 4|15` / `login local` / `transport input ssh`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/routers/ir8340/software/configuration/b_ir8340_cg_17_7/m_ssh.html",
"quote": "…one or both of the following: line vty *line_number* [*ending line number*]transport input ssh Example: ``` IR8340(config)# `line vty 1 10` ``` <br>or ``` IR8340(config-line)# `transport input ssh` ``` | (Optional) Configures the virtual termin…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A170",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "Local admin: `username admin privilege 15 secret …`.",
"targets": [],
"url": "",
"quote": "Not found on a saved Cisco page (only a FortiGate rosetta page shows it).",
"tier": "secondary",
"verdict": "unverified",
"fix": "Cite the IOS-XE security command reference (username … privilege … secret).",
"owner": "learn"
},
{
"id": "A171",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "`spanning-tree mode rapid-pvst` + `spanning-tree vlan N priority 4096/24576/28672` for root placement.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/datacenter/nexus5000/sw/configuration/guide/cli_rel_4_0_1a/CLIConfigurationGuide/RPVSpanningTree.html",
"quote": "…ure terminal** | Enters configuration mode. | | Step 2 | switch(config)# **spanning-tree mode rapid-pvst** | Enables Rapid PVST+ on the switch. Rapid PVST+ is the default spanning tree mode.<br>**Note** Changing the spanning tree mode disrupts traffic be…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A172",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "Access ports: `switchport mode access` / `switchport access vlan N`; trunks: `switchport mode trunk`, `switchport trunk allowed vlan …`, `switchport trunk native vlan N`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/dcn/nx-os/nexus9000/102x/configuration/vxlan/cisco-nexus-9000-series-nx-os-vxlan-configuration-guide-release-102x/m-configuring-vxlan.html",
"quote": "…EVPN VXLAN: ``` interface port-channel10 switchport switchport mode trunk switchport trunk allowed vlan 1001-1200 spanning-tree port type edge trunk spanning-tree bpdufilter enable lacp vpc-convergence vpc 10 interface Ethernet1/34 <- The port-channel m…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A173",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "HSRP: `standby N ip A`, `standby N priority P`, `standby N preempt`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960xr/software/15_2_7_e/configuration_guide/b_1527e_consolidated_2960xr_cg/m_config_hsrp_and_vrrp_cg.html",
"quote": "…`]` ip `[` *ip-address* `[` secondary`]]` Example: ``` Switch(config-if)# `standby 1 ip` ``` | Creates (or enable) the HSRP group using its number and virtual IP address.<br>(Optional) group-number- The group number on the interface for…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A174",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "HSRP tracking: `track 1 interface X line-protocol` + `standby N track 1 decrement 20`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/c9000/lyr3-fwd/enhanced-object-tracking/enhanced-object-tracking-configuration-guide/enhanced-object-tracking.pdf",
"quote": "…ct-number \\[decrement priority-decrement\\]\\] Example: Device(config-vlan)# standby 1 track 1 decrement 20 Configures HSRP to track an object and change the hot standby priority based on the state of the object. • (Optional) group-number: Enters the gro…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A175",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "VRRPv3 tracking (IOS-XE): `fhrp version vrrp v3`, `vrrp N address-family ipv4`, `track N decrement D`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipapp_fhrp/configuration/xe-16-11/fhp-xe-16-11-book/vrrs-for-vrrpv3-xe.pdf",
"quote": "…version vrrp v3 4. interface type number 5. ip address ip-address mask 6. vrrp group-id address-family {ipv4 \\| ipv6} 7. address ip-address \\[primary \\| secondary\\] 8. vrrs leader vrrs-leader-name 9. end | DETAILED STEPS | | | --- | --- | | | Command o…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A176",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "LACP: `channel-group N mode active`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/dcn/nx-os/nexus9000/102x/configuration/vxlan/cisco-nexus-9000-series-nx-os-vxlan-configuration-guide-release-102x/m-configuring-vxlan.html",
"quote": "…) switchport switchport mode trunk switchport trunk allowed vlan 1001-1200 channel-group 10 mode active no shutdown ``` - The system nve ipmc command is not applicable to the Cisco Nexus 9200 and 9300-EX platform switches and Cisco Nexus 9500 platform s…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A177",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "OSPF: `router ospf 1`, `router-id`, `network A W area N`, `passive-interface`.",
"targets": [],
"url": "http://www.cisco.com/en/US/docs/ios-xml/ios/mp_ldp/configuration/12-4t/mp-ldp-12-4t-book.pdf",
"quote": "…gswitching ip ! router ospf 100 logadjacencychanges redistribute connected network 10.0.0.1 0.0.0.0 area 100 network 10.0.0.0 0.255.255.255 area 100 network 10.0.0.0 0.255.255.255 area 100 network 10.0.0.0 0.255.255.255 area 100 network 10.0.0.0 0.255.255.…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A178",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "DHCP server: `ip dhcp excluded-address`, `ip dhcp pool`, `network`, `default-router`, `dns-server`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/support/docs/ip/dynamic-address-allocation-resolution/226237-operate-a-robust-ios-xe-dhcp-server.html",
"quote": "…rs, and Cisco Umbrella DNS server addresses are provided. **router(config)#ip dhcp excluded-address 10.10.10.1 10.10.10.62** **ip dhcp pool BIGPOOL** **network 10.10.10.0 255.255.255.0** **default-router 10.10.10.1 dns-server 208.67.222.222 208.67.2…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A179",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "DHCP relay: `ip helper-address A` on the gateway SVI.",
"targets": [],
"url": "",
"quote": "No saved Cisco page shows ip helper-address (only Arista/Aruba pages).",
"tier": "secondary",
"verdict": "unverified",
"fix": "Cite the IOS-XE DHCP relay configuration guide.",
"owner": "learn"
},
{
"id": "A180",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "Static routes incl. floating static `ip route P M NH 250` and tracked `ip route … track N`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/16-9/configuration_guide/ip/b_169_ip_9300_cg/configuring_enhanced_object_tracking.html",
"quote": "…*milliseconds* 6. frequency*seconds* 7. threshold*milliseconds* 8. exit 9. ip sla schedule *operation-number*[life {forever|*seconds*}]start-time*time*|pending|now|after*time*]ageout*seconds*][recurring] 10. track *object-number*rtr *operat…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A181",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "IP SLA: `ip sla 1` / `icmp-echo A source-interface X` / `frequency 5` / `ip sla schedule 1 life forever start-time now`; `track 1 ip sla 1 reachability`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/16-9/configuration_guide/ip/b_169_ip_9300_cg/configuring_enhanced_object_tracking.html",
"quote": "…* 7. threshold*milliseconds* 8. exit 9. ip sla schedule *operation-number*[life {forever|*seconds*}]start-time*time*|pending|now|after*time*]ageout*seconds*][recurring] 10. track *object-number*rtr *operation-number*state reachability 11.…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A182",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "Dual-ISP NAT: `ip nat inside source route-map NAT-PRIMARY interface X overload` with `route-map … match ip address NAT / match interface X`.",
"targets": [],
"url": "",
"quote": "The saved IOS-XE NAT guide shows route-map NAT with a pool (reversible) only; no page with the interface-overload + match interface form.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Cite Cisco \"NAT for dual-homed ISP\" doc / confirm in CML.",
"owner": "learn"
},
{
"id": "A183",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "PAT: `ip nat inside source list NAT interface X overload`, `ip nat inside|outside`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/routers/ios/config/17-x/sec-vpn/b-security-vpn/m_sec-conn-dmvpn-dmvpn-0.html",
"quote": "…established. One example of a PAT configuration on a NAT interface is: ``` ip nat inside source list nat_acl interface FastEthernet0/0/1 overload ``` - When using OSPF point-to-multipoint, you must block the OSPF /32 routes. Add the following on all hub and spoke routers to block these host rou…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A184",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "IPsec VTI: `crypto isakmp policy 10` / `encryption aes 256` / `hash sha256` / `authentication pre-share` / `group 14`; `crypto ipsec transform-set TS esp-aes 256 esp-sha256-hmac`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/support/docs/security-vpn/ipsec-negotiation-ike-protocols/214728-configure-multi-sa-virtual-tunnel-interf.html",
"quote": "…Key Exchange Version 1 (IKEv1) crypto map-based solution: **Router A** ``` crypto isakmp policy 10 encryption aes hash sha256 authentication pre-share group 14 ! crypto isakmp key cisco123 address 192.0.2.2 ! crypto ipsec transform-set TSET esp-aes 256 esp-sha256-hmac ! crypto map CMAP 10 ipsec-isakmp set pe…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A185",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "IPsec profile + VTI: `crypto ipsec profile PROF` / `set transform-set TS` / `set pfs group14`; `tunnel mode ipsec ipv4`, `tunnel protection ipsec profile PROF`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/support/docs/security-vpn/ipsec-negotiation-ike-protocols/214728-configure-multi-sa-virtual-tunnel-interf.html",
"quote": "…cation pre-share group 14 ! crypto isakmp key cisco123 address 192.0.2.2 ! crypto ipsec transform-set TSET esp-aes 256 esp-sha256-hmac ! crypto map CMAP 10 ipsec-isakmp set peer 192.0.2.2 set transform-set TSET match address CACL ! ip access-list extended CACL permit ip 192.168.1.0 0…",
"tier": "primary",
"verdict": "unverified",
"fix": "The opened Cisco multi-SA VTI doc shows the transform-set but its fetched part did not include set pfs group14 / tunnel mode ipsec ipv4 / tunnel protection; cite the IOS-XE VTI guide.",
"owner": "learn"
},
{
"id": "A186",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "`ip tcp adjust-mss 1360` on tunnels.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/routers/ios/config/17-x/sec-vpn/b-security-vpn/m_sec-conn-dmvpn-dmvpn-0.html",
"quote": "…4** | ip tcp adjust-mss *max-segment-size* Example: ``` Router(config-if)# ip tcp adjust-mss 1360 ``` | Adjusts the maximum segment size (MSS) value of TCP packets going through a router.<br> The *max-segment-size* argument specifies the maximum s…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A187",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "DMVPN: `tunnel mode gre multipoint`, `ip nhrp network-id N`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/routers/ios/config/17-x/sec-vpn/b-security-vpn/m_sec-conn-dmvpn-dmvpn-0.html",
"quote": "…l source {*ip-address* | *type* *number* } 10. tunnel key *key-number* 11. tunnel mode gre multipoint 12. Do one of the following: - tunnel protection ipsec profile *name* - tunnel protection psk *key* 13. bandwidth *kbps* 14. ip tcp adjust-mss *max-s…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A188",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "BGP: `router bgp N`, `bgp router-id`, `neighbor A remote-as N`, `neighbor A update-source Lo0`, `network P mask M`.",
"targets": [],
"url": "http://www.cisco.com/c/en/us/td/docs/ios/iproute_bgp/command/reference/irg_book/irg_bgp4.html",
"quote": "…`` ``` redistribute static ``` ``` neighbor 10.4.4.4 remote-as 100 ``` ``` neighbor 10.4.4.4 update-source Loopback 0 ``` ``` !end ``` ``` Router# show ip bgp neighbors 10.4.4.4 | include path ``` ``` Used as bestpath: n/a 0 ``` ``` Used as multipath: n/a…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A189",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "iBGP RR: `neighbor A route-reflector-client`, `neighbor A next-hop-self`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/c9000/lyr3-fwd/bgp/bgp-configuration-guide/routing-bgp.pdf",
"quote": "…GP router configuration mode. Step_4 neighbor{ ip-address\\|peer-group-name}route-reflector-client Example: Device(config-router)# neighbor 172.16.70.24 route-reflector-client Configures the local router as a BGP route reflector and the specified n…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A190",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "MPLS: `mpls ip`, `mpls label protocol ldp`, `mpls ldp router-id Loopback0 force`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/mp_l3_vpns/configuration/xe-3s/asr903/17-1-1/b-mpls-l3-vpns-xe-17-1-asr900/m_mp-bgp-mpls-vpn.html",
"quote": "…vpn1 rd 100:1 route-target export 100:1 route-target import 100:1 ! ip cef mpls ldp router-id Loopback0 force mpls label protocol ldp ! interface Loopback0 ip address 10.0.0.1 255.255.255.255 ! interface GigabitEthernet0/0/0 ip vrf forwarding vpn1 ip address 192.0.2.3 255.255.255.0…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A191",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "L3VPN VRF: `vrf definition` / `rd N:N` / `route-target export|import N:N` / `address-family ipv4`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/mp_l3_vpns/configuration/xe-3s/asr903/17-1-1/b-mpls-l3-vpns-xe-17-1-asr900/m_mp-bgp-mpls-vpn.html",
"quote": "…onfiguration | CE Configuration | | --- | --- | | ``` ip vrf vpn1 rd 100:1 route-target export 100:1 route-target import 100:1 ! ip cef mpls ldp router-id Loopback0 force mpls label protocol ldp ! interface Loopback0 ip address 10.0.0.1 255.255.255.255 ! interface GigabitEthe…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A192",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "Multicast: `ip multicast-routing distributed`, `ip pim sparse-mode`, `ip pim rp-address A`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/routers/ios/config/17-x/ip-multicast/b-ip-multicast/m_imc_basic_cfg-0.html",
"quote": "ip multicast-routing [distributed ] | Enables IP multicast routing. Use the distributed keyword to enabled Multicast Distributed Switching.",
"tier": "primary",
"verdict": "verified",
"fixed": "Steps type plain `ip multicast-routing` on the Catalyst 9300 and the C8300. Both valid: the C9300 17.18 guide shows `ip multicast-routing`, and the IOS-XE 17 router multicast guide documents `ip multicast-routing [distributed]` with the keyword optional (it enables Multicast Distributed Switching).",
"owner": "learn"
},
{
"id": "A193",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "Capstone: `license boot level network-advantage` before multicast routing on a Catalyst.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/17-3/configuration_guide/sys_mgmt/b_173_sys_mgmt_9300_cg/cisco_smart_licensing_client.html",
"quote": "license boot level { network-advantage [ addon dna-advantage ] | network-essentials [ addon dna-essentials ] }",
"tier": "primary",
"verdict": "verified",
"fixed": "Capstone types `license boot level network-advantage addon dna-advantage` on the C9300. The C9300 17.3 guide shows the add-on as optional, so both forms are valid. tests/planner-truth-v49.test.ts (8/8 pass).",
"owner": "learn"
},
{
"id": "A194",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "802.1X: `aaa new-model`, `aaa authentication dot1x default group radius`, `dot1x system-auth-control`, `authentication port-control auto`, `dot1x pae authenticator`, `mab`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst_digital_building_series_switches/software/15-2_7_e/configuration_guide/b_1527e_consolidated_cdb_cg/m_sec_1525ex_8021x_cg.html",
"quote": "…Before globally enabling 802.1x authentication on a switch by entering the dot1x system-auth-control global configuration command, remove the EtherChannel configuration from the interfaces on which 802.1x authentication and EtherChannel are configure…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A195",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "RADIUS: `radius server ISE` / `address ipv4 A auth-port 1812 acct-port 1813` / `key K`; `aaa group server radius` / `server name ISE`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/Denali_16-1/ConfigExamples_Technotes/Techzone_Articles/Example_and_Technotes_Denali_16_1_1/Example_and_Technotes_Denali_16_1_1_chapter_00.html",
"quote": "…login authentication method to call under WLAN. | | radius server ise <br>address ipv4 192.0.2.1 auth-port 1812 acct-port 1813 <br> key ww-wireless | Configures the RADIUS server. The RADIUS server name is: ise | | aaa group server radius ise <br> server name ise | Configures…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A196",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "`authentication order dot1x mab` + `authentication priority dot1x mab`.",
"targets": [],
"url": "https://community.cisco.com/t5/security-blogs/802-1x-switch-configuration-summarized/ba-p/4442000",
"quote": "…t practice is to maintain the order of dot1x and then MAB.** SW(config-if)#authentication order dot1x mab **DOT1X deployment mode** **Monitor mode** **Called also audit mode, the client has full access to the network, regardless if the authentication is s…",
"tier": "secondary",
"verdict": "verified"
},
{
"id": "A197",
"area": "How-to commands — Cisco IOS / IOS-XE",
"claim": "Router `show vlan brief` / `show interfaces trunk` / `show spanning-tree` print \"% VLANs are only modeled on switches.\" etc.",
"targets": [],
"url": "",
"quote": "Lab message (labelled); real IOS-XE on a C8300 rejects these with \"% Invalid input detected at '^' marker.\"",
"tier": "secondary",
"verdict": "verified",
"fixed": "C8300 now prints the real IOS \"% Invalid input detected at '^' marker.\" plus a lab tip. tests/cli-v49-truth2.test.ts (13/13 pass).",
"owner": "cli"
},
{
"id": "A198",
"area": "How-to commands — Arista EOS",
"claim": "EOS SSH step: `crypto key generate rsa modulus 2048` and `ip ssh version 2` (app-hosting, dual-isp-campus, bgp-te, multicast-video, capstone, colo-mmr; 18 steps each).",
"targets": [],
"url": "https://www.arista.com/en/um-eos/eos-user-security",
"quote": "…authentication and keyboard interactive on the switch. ``` switch(config)# management ssh switch(config-mgmt-ssh)# authentication protocol public-key keyboard-interactive ``` #### Configuring a Secure Socket Layer (SSL) Profile for X.509 Authentication You must ad…",
"tier": "primary",
"verdict": "verified",
"fixed": "Re-dumped all how-to steps headless (buildHowTo, every lab × vendor): 0 EOS lines contain `crypto key generate` or `ip ssh version` (was 36); IOS steps keep them (110). src/planner/guide.ts drops them for eos.",
"owner": "learn"
},
{
"id": "A199",
"area": "How-to commands — Arista EOS",
"claim": "EOS `ip domain name corp.lan`.",
"targets": [],
"url": "https://arubanetworking.hpe.com/techdocs/VSG/docs/080-sd-branch-deploy/esp-sd-branch-deploy-060-configuring-access-sw/",
"quote": "…rs and domain name. ``` ip dns host 10.2.120.98 ip dns host 10.2.120.99 ip dns domain-name Example.local ``` ### Configure the Access VLANs In order to provide client devices with network connectivity, access switches must have the sam…",
"tier": "primary",
"verdict": "verified",
"fixed": "Headless re-dump: EOS steps type `dns domain corp.lan` (18), no `ip domain name`; EOS CLI accepts and renders it. tests/cli-v49-truth2.test.ts (13/13 pass)",
"owner": "learn"
},
{
"id": "A200",
"area": "How-to commands — Arista EOS",
"claim": "EOS VRRP: `vrrp N ipv4 A` and `vrrp N priority-level P`.",
"targets": [],
"url": "https://www.arista.com/en/um-eos/eos-vrrp-and-varp",
"quote": "…al router with ***VRID 15*** on ***VLAN 20***. ``` switch(config-if-vl20)# vrrp 15 priority-level 250 switch(config-if-vl20)# ``` The vrrp preempt command controls the preempt mode setting of the specified virtual router. By default, preempt mode is e…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A201",
"area": "How-to commands — Arista EOS",
"claim": "EOS STP root: `spanning-tree mst 0 priority 24576` in the default MSTP, `spanning-tree vlan-id 1,10,20,30,40,99 priority 24576` in rapid-pvst (the dual-ISP how-to).",
"targets": [],
"url": "https://www.arista.com/en/um-eos/eos-spanning-tree-protocol",
"quote": "…tch(config)# spanning-tree mst 4 priority 4096 ``` and ``` switch(config)# spanning-tree vlan-id 3 priority 4096 ``` **Show** commands (such as **show spanning-tree**) displays the RSTP instance as `MST0` (MST instance ***0***). **Example** - This command, while…",
"tier": "primary",
"verdict": "verified",
"fixed": "Re-run 2026-12-13 (hand edit: the generator tools/gencite2.py is not in this repo): EOS root lines follow the mode, as A276: the Arista dual-ISP how-to (rapid-pvst) types `spanning-tree vlan-id 1,10,20,30,40,99 priority 24576` (28672 on the backup); a switch in the default MSTP is rooted with `spanning-tree mst 0 priority 24576`. The claim said `vlan` and VLAN 10 only. Both forms are in the quote above (mst 4 / vlan-id 3 priority 4096). tests/backlog-b5.test.ts",
"owner": "learn"
},
{
"id": "A202",
"area": "How-to commands — Arista EOS",
"claim": "EOS `mtu 9214` on routed/fabric links.",
"targets": [],
"url": "https://www.arista.com/en/um-eos/eos-support-for-layer-3-mtu-on-7280r37500r37800r3?searchword=eos%2034%203%20multicast%20configuration",
"quote": "…on all routable interfaces. The switch supports MTU sizes ranging from ***68*** to ***9214*** bytes. The default MTU size is ***1500*** bytes. The **no mtu** and **default mtu** commands restore the interface MTU to the default value by rem…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A203",
"area": "How-to commands — Arista EOS",
"claim": "EOS OSPF `network A W area N` (wildcard form) and `network P/L area N`.",
"targets": [],
"url": "https://www.arista.com/en/um-eos/eos-open-shortest-path-first-version-2",
"quote": "…egment ***10.1.10.0/24*** to area ***0***. ``` switch(config-router-ospf)# network 10.1.10.0 0.0.0.255 area 0 switch(config-router-ospf)# network 10.1.10.0/24 area 0 ``` In each case, ***running-config*** stores the command in CIDR (prefix) notation. ##### Su…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A204",
"area": "How-to commands — Arista EOS",
"claim": "EOS `ip igmp version 2` on receiver SVIs.",
"targets": [],
"url": "https://www.arista.com/en/um-eos/eos-igmp-and-igmp-snooping",
"quote": "…ace vlan 4***. ``` switch(config)# interface vlan 4 switch(config-if-Vl4)# ip igmp version 3 switch(config-if-Vl4)# ``` #### Startup Query Membership queries are sent at an increased frequency immediately after an interface starts up to quick…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A205",
"area": "How-to commands — Arista EOS",
"claim": "EOS PIM: `router pim sparse-mode` / `rp address A`; interface `pim ipv4 sparse-mode`.",
"targets": [],
"url": "https://www.arista.com/en/um-eos/eos-protocol-independent-multicast?searchword=eos+section+10+1+overview",
"quote": "…stined for a given multicast group are forwarded to the RP for that group. RP addresses in Bidir-PIM must be routable from all sources in the domain but do not have to correspond to any specific physical interface. Multiple groups can…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A206",
"area": "How-to commands — Arista EOS",
"claim": "EOS `ip routing` before any routed config.",
"targets": [],
"url": "https://www.arista.com/en/um-eos/eos-protocol-independent-multicast?searchword=eos+section+10+1+overview",
"quote": "…use PIM: 1. Enable unicast routing in the default VRF. ``` switch(config)# ip routing vrf default ``` 2. Create the non-default VRF if not already created. ``` switch(config)# vrf instance purple ``` 3. Enable enable unicast routing on…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A207",
"area": "How-to commands — Arista EOS",
"claim": "EOS `username admin privilege 15 secret …`.",
"targets": [],
"url": "https://www.arista.com/assets/data/pdf/qsg/qsg-books/QS_7280_1RU_Gen3.pdf",
"quote": "…to the admin username with the username secret command. localhost(config)#username admin secret pxq123 8. Configure a default route to the network gateway. localhost(config)#ip route 0.0.0.0/0 192.0.2.1 9. Assign an IP address (192.0.2.8/24 in t…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A208",
"area": "How-to commands — Arista EOS",
"claim": "EOS `write memory`.",
"targets": [],
"url": "https://www.arista.com/assets/data/pdf/qsg/qsg-books/QS_7280_1RU_Gen3.pdf",
"quote": "…fig-if-Ma1/1)#ip address 192.0.2.8/24 10. Save the configuration by typing write memory or copy running-config startup-config. localhost#copy running-config startup-config When the management port IP address is configured, use this comma…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A209",
"area": "How-to commands — Arista EOS",
"claim": "EOS VXLAN: `interface Vxlan1`, `vxlan source-interface Loopback1`, `vxlan udp-port 4789`.",
"targets": [],
"url": "https://www.arista.com/en/um-eos/eos-vxlan-commands?searchword=eos%20varp",
"quote": "…vxlan flood vtep - vxlan multicast-group decap - vxlan source-interface - vxlan udp-port - vxlan vlan vni ## VXLAN Bridging and Routing Commands - designated-forwarder election hold-time - redistribute attached-host ## VXLAN Display and C…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A210",
"area": "How-to commands — Arista EOS",
"claim": "EOS LLDP: enabled by default; `lldp run` globally.",
"targets": [],
"url": "https://www.arista.com/en/support/advisories-notices/end-of-support/77-support/quick-start-guide/um-eos?start=80",
"quote": "…DP Statistics - Displaying LLDP Information ### Enabling LLDP Globally The lldp run command globally enables LLDP on the Arista switch. Once LLDP is enabled, the switch will transmit advertisements from the ports that are configured to send TLVs. The neighbor inf…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A211",
"area": "How-to commands — Cisco NX-OS",
"claim": "NX-OS syslog step: `logging host 10.99.0.10` (dc-evpn, 14 steps).",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/dcn/nx-os/nexus9000/101x/configuration/system-management/cisco-nexus-9000-series-nx-os-system-management-configuration-guide-101x/m-configuring-system-message-logging.html",
"quote": "…ging server *host* [ *severity-level* [ use-vrf *vrf-name* ]] Example: ``` switch(config)# logging server 192.0.2.253 ``` Example: ``` switch(config)# logging server 2001::3 5 use-vrf red ``` <br>You can specify logging of messages to a particular syslog server in a…",
"tier": "primary",
"verdict": "verified",
"fixed": "Re-dumped all how-to steps headless (buildHowTo, every lab × vendor): NX-OS steps now type `logging server 10.99.0.10` (14), no `logging host`. Open: `use-vrf management` not typed yet (NX-OS emulator refuses it) and NX-OS show running-config still renders `logging host` — CLI. cli2: NX-OS accepts `logging server A [sev] use-vrf management` and running-config prints `logging server` (legacy `logging host` lands as `logging server`). cli3: NX-OS now refuses `logging host` (not an NX-OS command).",
"owner": "learn"
},
{
"id": "A212",
"area": "How-to commands — Cisco NX-OS",
"claim": "NX-OS `snmp-server community dcro RO`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/dcn/nx-os/nexus9000/101x/configuration/system-management/cisco-nexus-9000-series-nx-os-system-management-configuration-guide-101x/m-configuring-snmp.html",
"quote": "…mand snmp-server community*name* { group*group* \\| ro \\| rw } Example: ``` switch(config)# snmp-server community public ro ``` | | **Step 3** | Copy the running configuration to the startup configuration using the command copy running-config startup-config Example: ``` sw…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A213",
"area": "How-to commands — Cisco NX-OS",
"claim": "NX-OS `mtu 9214` on fabric links.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/datacenter/nexus9000/sw/6-x/interfaces/configuration/guide/b_Cisco_Nexus_9000_Series_NX-OS_Interfaces_Configuration_Guide/configuring_basic_interface_parameters.pdf",
"quote": "…efault system jumbo MTU size. On a Layer 3 interface, you can configure an MTU size between 576 and 9216 bytes. Cisco Nexus 9000 Series NX-OS Interfaces Configuration Guide, Release 6.x Configuring Basic Interface Parameters Bandwidth | Note | The global…",
"tier": "primary",
"verdict": "verified",
"fixed": "Re-dumped all how-to steps headless (buildHowTo, every lab × vendor): NX-OS fabric links type `mtu 9216` (26); EOS keeps `mtu 9214` (5).",
"owner": "learn"
},
{
"id": "A214",
"area": "How-to commands — Cisco NX-OS",
"claim": "NX-OS features: `feature bgp|interface-vlan|lacp|ssh|hsrp`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/dcn/nx-os/nexus3600/103x/configuration/label-switching/cisco-nexus-3600-series-nx-os-label-switching-configuration-guide-103x/m-configuring-mpls-layer-3-vpn-label-allocation.pdf",
"quote": "…| | | | switch# configure terminal | | | | switch(config)# | | | Step 2 | feature bgp Enables the BGP feature. | | | | Example: | | | | switch(config)# feature bgp | | | | switch(config)# | | | Step 3 | featureset mpls Enables the MPLS…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A215",
"area": "How-to commands — Cisco NX-OS",
"claim": "NX-OS mgmt: `vrf context management`, `interface mgmt0` / `vrf member management`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/support/docs/switches/nexus-9000-series-switches/221951-configure-and-verify-dhcp-in-a-vxlan-fab.html",
"quote": "…hport mode trunk switchport trunk allowed vlan 1,10 vpc 10 interface mgmt0 vrf member management ip address 10.88.238.194/29 interface loopback0 description UNDERLAY-VERIFICATION ip address 192.168.3.3/32 ip router ospf 1 area 0.0.0.0 ip pim spar…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A216",
"area": "How-to commands — Cisco NX-OS",
"claim": "NX-OS `username netadmin password … role network-admin`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/dcn/mds9000/sw/9x/configuration/fundamentals/cisco-mds-9000-nx-os-fundamentals-configuration-guide-9x/using_the_cisco_nx_os_setup_utility.html",
"quote": "…ring your initial setup, you can create an additional user account (in the network-admin role) besides the administrator's account. | **Note** | User login IDs must contain non-numeric characters. | | --- | --- | 1. Enter the user login I…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A217",
"area": "How-to commands — Cisco NX-OS",
"claim": "NX-OS `ip domain-name dc.lab`.",
"targets": [],
"url": "",
"quote": "Not on a saved NX-OS page.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Cite the NX-OS fundamentals guide.",
"owner": "learn"
},
{
"id": "A218",
"area": "How-to commands — Cisco NX-OS",
"claim": "NX-OS `ntp server A use-vrf management` (intent).",
"targets": [],
"url": "http://www.cisco.com/c/en/us/td/docs/dcn/whitepapers/nexus-clock-management.html",
"quote": "…ration guide for more details. NTP Client Configuration configure terminal ntp server 192.168.10.14 use-vrf management ntp server 192.168.10.15 use-vrf management rtp-arch07-sgbgw# show ntp peer-status Total peers : 2 * - selected for sync, + - peer mode(active), - -…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A219",
"area": "How-to commands — Cisco NX-OS",
"claim": "NX-OS BGP: `router bgp N` / `router-id` / `neighbor A` / `remote-as N` / `address-family ipv4 unicast`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/datacenter/nexus9000/sw/7-x/unicast/configuration/guide/b_Cisco_Nexus_9000_Series_NX-OS_Unicast_Routing_Configuration_Guide_7x/b_Cisco_Nexus_9000_Series_NX-OS_Unicast_Routing_Configuration_Guide_7x_chapter_01011.html",
"quote": "…ption Peer Router A</userinput> switch(config-router-neighbor)# <userinput>address-family ipv4 unicast</userinput> switch(config-router-neighbor-af)# <userinput>copy running-config startup-config</userinput> ``` ## Configure BGP Peer-Policy Templates Y…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A220",
"area": "How-to commands — Cisco NX-OS",
"claim": "NX-OS HSRP: `feature hsrp`, `hsrp N` / `ip A` / `priority` / `preempt`.",
"targets": [],
"url": "https://community.cisco.com/kxiwq67737/attachments/kxiwq67737/5696-discussions-other-data-center/5136/1/l3_hsrp.pdf?inline=true",
"quote": "…gures the HSRP version. Version_1 is the | | | default. | | Example: | | | switch(config-if)# hsrp version 2 | | Cisco Nexus 9000 Series NX-OS Unicast Routing Configuration Guide, Release 6.x ### 17-10 ### Chapter 17 Configuring HSRP ### Configurin…",
"tier": "secondary",
"verdict": "verified"
},
{
"id": "A221",
"area": "How-to commands — Cisco NX-OS",
"claim": "NX-OS `copy running-config startup-config`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/datacenter/nexus3600/sw/93x/interfaces/configuration/guide/b-cisco-nexus-3600-nx-os-interfaces-configuration-guide-93x/configuring-basic-interface-parameters.html",
"quote": "…*interface* 3. description *text* 4. show interface *interface* 5. exit 6. copy running-config startup-config ### DETAILED STEPS | | Command or Action | Purpose | | --- | --- | --- | | **Step 1** | configure terminal Example: ``` switch# `configure terminal`…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A222",
"area": "How-to commands — Cisco NX-OS",
"claim": "NX-OS STP: `spanning-tree mode rapid-pvst`; edge ports `spanning-tree port type edge`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/dcn/nx-os/nexus9000/103x/configuration/layer-2-switching/cisco-nexus-9000-nx-os-layer-2-switching-configuration-guide-103x/m-configuring-stp-extensions.pdf",
"quote": "…e device to which the port is connected. #### SUMMARY STEPS 1. config t 2. spanning-tree port type edge default or spanning-tree port type network default 3. exit 4. (Optional) show spanning-tree summary 5. (Optional) copy running-config startup-config #### DET…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A223",
"area": "How-to commands — Cisco NX-OS",
"claim": "NX-OS DHCP relay: `feature dhcp`, `ip dhcp relay address A` (intent).",
"targets": [],
"url": "https://www.cisco.com/c/en/us/support/docs/switches/nexus-9000-series-switches/221951-configure-and-verify-dhcp-in-a-vxlan-fab.html",
"quote": "…ess 10.10.10.1/24 no ipv6 redirects fabric forwarding mode anycast-gateway ip dhcp relay address 10.10.10.150 ip dhcp relay source-interface loopback100 interface Vlan20 no shutdown vrf member tenant-a no ip redirects ip address 192.168.20.1/24 no ipv6 redire…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A224",
"area": "How-to commands — Juniper Junos",
"claim": "Junos VSTP root: `set protocols vstp vlan VLAN10 bridge-priority 24k|28k`.",
"targets": [],
"url": "http://www.juniper.net:80/documentation/us/en/software/junos/cli-reference/topics/ref/statement/bridge-priority-edit-protocols-stp.html",
"quote": "…t:80/documentation/us/en/software/junos/cli-reference/topics/ref/statement/bridge-priority-edit-protocols-stp.html TITLE: [1171078432138908554] bridge-priority | Junos OS | Hewlett Packard Enterprise (http://www.juniper.net:80/documentation…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A225",
"area": "How-to commands — Juniper Junos",
"claim": "Junos 802.1X: `set protocols dot1x authenticator interface X supplicant single | mac-radius | guest-vlan G | server-reject-vlan G | server-fail vlan-name CRITICAL`.",
"targets": [],
"url": "https://www.juniper.net/documentation/en_US/junos9.3/topics/reference/configuration-statement/dot1x-802-1x.pdf",
"quote": "…iet-period seconds; reauthentication { interval seconds; } retries number; server-fail (deny \\| permit \\| use-cache \\| vlan-id \\| vlan-name); server-reject-vlan (vlan-id \\| vlan-name); server-timeout seconds; supplicant (single \\| single-secu…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A226",
"area": "How-to commands — Juniper Junos",
"claim": "Junos LAG: `set chassis aggregated-devices ethernet device-count N`, `ether-options 802.3ad ae1`, `aggregated-ether-options lacp active`.",
"targets": [],
"url": "https://www.juniper.net/documentation/en_US/junos12.3/topics/task/configuration/chassis-aggregated-devices-configuring.html",
"quote": "…erarchy, and assign the correct number of logical devices by including the device-count statement at the [edit chassis aggregated-devices ethernet] and [edit chassis aggregated-devices sonet] hierarchy levels: [edit chassis] For M Series and T Ser…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A227",
"area": "How-to commands — Juniper Junos",
"claim": "Junos ELS access/trunk: `family ethernet-switching interface-mode access|trunk` / `vlan members …`.",
"targets": [],
"url": "https://www.juniper.net/documentation/en_US/junos12.1x47/topics/reference/configuration-statement/interfaces-edit-vlan-tagging.html",
"quote": "…e-vlan-id can be configured only when either flexible-vlan-tagging mode or interface-mode trunk is configured. | | --- | --- | #### Required Privilege Level interface—To view this statement in the configuration. interface-control—To add this sta…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A228",
"area": "How-to commands — Juniper Junos",
"claim": "Junos IRB gateways: `set vlans V l3-interface irb.N`, `set interfaces irb unit N family inet address A`.",
"targets": [],
"url": "https://supportportal.juniper.net/s/article/SRX-Configuration-example-Multicast-PIM-Sparse-Mode?nocache=https%3A%2F%2Fsupportportal.juniper.net%2Fs%2Farticle%2FSRX-Configuration-example-Multicast-PIM-Sparse-Mode%3Flanguage%3Den_US",
"quote": "…et-switching port-mode trunk vlan members all set vlans CLIENT vlan-id 100 l3-interface irb.100 ` OSPF is used to create routing path between client and server: ` set protocols ospf area 0.0.0.0 interface ge-0/0/10.0 set protocols ospf area…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A229",
"area": "How-to commands — Juniper Junos",
"claim": "Junos VRRP: `… address A vrrp-group N virtual-address V | priority P | preempt`.",
"targets": [],
"url": "https://www.juniper.net/documentation/en_US/junos9.6/topics/reference/configuration-statement/preempt-edit-interfaces-redundancy-group-ni.pdf",
"quote": "…it interfaces interface-name unit unit-number family inet address address (vrrp-group \\| vrrp-inet6-group) group-number\\] or \\[edit logical-systems logical-system-name interfaces interface-name unit unit-number family (inet \\| inet6) a…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A230",
"area": "How-to commands — Juniper Junos",
"claim": "Junos VRRP tracking: `vrrp-group N track interface X priority-cost C`.",
"targets": [],
"url": "",
"quote": "Only the page title (\"Configuring a Logical Interface to Be Tracked\") was fetched.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Cite the Junos vrrp-group track statement.",
"owner": "learn"
},
{
"id": "A231",
"area": "How-to commands — Juniper Junos",
"claim": "Junos OSPF: `set protocols ospf area 0.0.0.0 interface X`.",
"targets": [],
"url": "https://supportportal.juniper.net/s/article/SRX-Configuration-example-Multicast-PIM-Sparse-Mode?nocache=https%3A%2F%2Fsupportportal.juniper.net%2Fs%2Farticle%2FSRX-Configuration-example-Multicast-PIM-Sparse-Mode%3Flanguage%3Den_US",
"quote": "…100 ` OSPF is used to create routing path between client and server: ` set protocols ospf area 0.0.0.0 interface ge-0/0/10.0 set protocols ospf area 0.0.0.0 interface ge-0/0/20.0 set protocols ospf area 0.0.0.0 interface irb.100 ` 2. Enable PIM…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A232",
"area": "How-to commands — Juniper Junos",
"claim": "Junos static + floating: `static route P next-hop NH`; `qualified-next-hop NH preference 250`.",
"targets": [],
"url": "https://supportportal.juniper.net/s/article/Junos-Platform-Conditional-static-routes-based-on-IPsec-tunnel-state",
"quote": "…can be an another IPsec tunnel: ``` set routing-options static route <ip> qualified-next-hop <inside-service-interface of the alternate IPsec tunnel> preference 100 ``` - Or an alternative route through a regular IP route: ``` set routing-opt…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A233",
"area": "How-to commands — Juniper Junos",
"claim": "Junos PIM: `set protocols pim interface X mode sparse`, `set protocols pim rp static address A`.",
"targets": [],
"url": "https://supportportal.juniper.net/s/article/SRX-Configuration-example-Multicast-PIM-Sparse-Mode?nocache=https%3A%2F%2Fsupportportal.juniper.net%2Fs%2Farticle%2FSRX-Configuration-example-Multicast-PIM-Sparse-Mode%3Flanguage%3Den_US",
"quote": "…hose interfaces, when PIM is enabled on the interface. ` set protocols pim rp static address 192.168.1.1 set protocols pim interface ge-0/0/10.0 mode sparse set protocols pim interface ge-0/0/20.0 mode sparse set protocols pim interface irb.1…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A234",
"area": "How-to commands — Juniper Junos",
"claim": "Junos `set protocols igmp interface X version 2`.",
"targets": [],
"url": "https://supportportal.juniper.net/s/article/SRX-Configuration-example-Multicast-PIM-Sparse-Mode?nocache=https%3A%2F%2Fsupportportal.juniper.net%2Fs%2Farticle%2FSRX-Configuration-example-Multicast-PIM-Sparse-Mode%3Flanguage%3Den_US",
"quote": "…0/20.0 mode sparse set protocols pim interface irb.100 mode sparse ` ` set protocols igmp interface irb.100 ` (not required as IGMP is enabled when PIM is configured, but we included this to remind administrators to configure it on the receiver side…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A235",
"area": "How-to commands — Juniper Junos",
"claim": "Junos eBGP: `set protocols bgp group EBGP type external` / `neighbor A peer-as N` / `export EXPORT`; `routing-options autonomous-system`.",
"targets": [],
"url": "http://www.juniper.net:80/documentation/us/en/software/junos/bgp/topics/concept/bgp-route-server-overview.html",
"quote": "…ion: *content_copy* *zoom_out_map* ``` [edit] protocols { bgp { group R0 { type external; route-server-client; family inet { unicast; } peer-as 100; neighbor 10.0.0.1; } } } ``` Show more ## Next-Hop The next-hop attribute must not be modified by imposing nex…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A236",
"area": "How-to commands — Juniper Junos",
"claim": "Junos `commit` / `configure`.",
"targets": [],
"url": "https://www.juniper.net/documentation/us/en/hardware/ex4300/ex4300.pdf",
"quote": "…itches or amber on EX4300-48MP and EX4300-48MP-S switches) switches if you commit a configuration to make it active on the switch and do not also create a rescue configuration to back it up. To save the most recently committed conf…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A237",
"area": "How-to commands — HPE Aruba AOS-CX",
"claim": "AOS-CX RPVST root: `spanning-tree mode rpvst`, `spanning-tree vlan 1,10,20,30,40,99 priority 6` / `spanning-tree vlan 1,10,20,30,40,99 priority 7` (multiplier).",
"targets": [],
"url": "https://arubanetworking.hpe.com/techdocs/AOS-CX/10.13/HTML/l2_bridging_8100-83xx-9300-10000/Content/Chp_stp/rpvst_cmds/spa-tre-vla.htm",
"quote": "…ies the priority for the RPVST instance. Priority value is configured as a multiple of 4096. Range: 0-15. Default: 8 which is 32768. | Examples Creating an RPVST instance for a list of VLANs and configuring various time parameters: switch# **config** switch(config)#…",
"tier": "primary",
"verdict": "verified",
"fixed": "Re-run 2026-12-13 (hand edit: the generator tools/gencite2.py is not in this repo): the Aruba dual-ISP how-to roots VLAN 1 too since HANDOFF 8b, so the lines are `spanning-tree vlan 1,10,20,30,40,99 priority 6` (D-SW1) and `spanning-tree vlan 1,10,20,30,40,99 priority 7` (D-SW2); before, VLAN 1 was missing here. tests/backlog-b5.test.ts"
},
{
"id": "A238",
"area": "How-to commands — HPE Aruba AOS-CX",
"claim": "AOS-CX ports: `vlan access N`, `vlan trunk allowed …`, `vlan trunk native N`.",
"targets": [],
"url": "https://arubanetworking.hpe.com/techdocs/AOS-CX/10.07/HTML/5200-7836/Content/Chp_VLANs/VLAN_cmds/vla-tru-all.htm",
"quote": "…6/Content/Chp_VLANs/VLAN_cmds/vla-tru-all.htm TITLE: [1075511887706775782] vlan trunk allowed (https://arubanetworking.hpe.com/techdocs/AOS-CX/10.07/HTML/5200-7836/Content/Chp_VLANs/VLAN_cmds/vla-tru-all.htm) [1075511887706775782] vlan trunk a…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A239",
"area": "How-to commands — HPE Aruba AOS-CX",
"claim": "AOS-CX VRRP: `router vrrp enable`, `vrrp N address-family ipv4` / `address A primary` / `priority P` / `no shutdown`.",
"targets": [],
"url": "https://arubanetworking.hpe.com/techdocs/AOS-CX/10.14/HTML/ip_route_4100i-6000-6100-6200/Content/Chp_VRRP/VRRP_cmds/pre.htm",
"quote": "…ailable. Examples switch(config)# **interface 1/1/1** switch(config-if)# **vrrp 1 address-family ip** switch(config-if-vrrp)# **preempt** switch(config)# **interface 1/1/1** switch(config-if)# **vrrp 1 address-family ip** switch(config-if-vrrp)#…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A240",
"area": "How-to commands — HPE Aruba AOS-CX",
"claim": "AOS-CX LAG: `interface lag N` / `lacp mode active`; members `lag N`.",
"targets": [],
"url": "https://arubanetworking.hpe.com/techdocs/AOS-CX/10.16/PDF/link_aggregation.pdf",
"quote": "…s 42 ipv6 address 43 lacp fallback 44 lacp fallback-static 45 lacp hash 46 lacp mode 46 lacp port-id 47 lacp port-priority 48 lacp rate 49 lacp system-priority 50 lag 50 show interface 52 show lacp aggregates 53 show lacp configuratio…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A241",
"area": "How-to commands — HPE Aruba AOS-CX",
"claim": "AOS-CX `ip route P/L NH distance 250` for the floating default.",
"targets": [],
"url": "",
"quote": "Not on a saved AOS-CX page.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Cite the AOS-CX IP routing guide (ip route … distance).",
"owner": "learn"
},
{
"id": "A242",
"area": "How-to commands — HPE Aruba AOS-CX",
"claim": "AOS-CX `routing` / `no routing` on interfaces, `write memory`.",
"targets": [],
"url": "https://arubanetworking.hpe.com/techdocs/AOS-CX/10.16/PDF/monitoring_6300-6400.pdf",
"quote": "…terface. switch(config-if)# show run int 1/1/1 interface 1/1/1 no shutdown no routing vlan access 1 app-recognition enable ip flow monitor flowMonv4 in ipv6 flow monitor flowMonv6 in exit ##### A collecting process is not configured wi…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A243",
"area": "How-to commands — HPE Aruba AOS-CX",
"claim": "AOS-CX edge ports: `spanning-tree port-type admin-edge`, `spanning-tree bpdu-guard`.",
"targets": [],
"url": "https://arubanetworking.hpe.com/techdocs/VSG/docs/080-sd-branch-deploy/esp-sd-branch-deploy-060-configuring-access-sw/",
"quote": "…s [511 - 1047] of 1047** no routing vlan access 1 spanning-tree bpdu-guard spanning-tree port-type admin-edge spanning-tree root-guard spanning-tree tcn-guard loop-protect loop-protect action tx disable ``` **Step 3** The final access port configuration shoul…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A244",
"area": "How-to commands — FortiOS",
"claim": "Static route block: `config router static` / `edit N` / `set dst P M` / `set gateway A` / `set device \"wan1\"` / `set distance D`.",
"targets": [],
"url": "https://docs.fortinet.com/document/fortigate/6.2.5/cli-reference/531620",
"quote": "…et status [enable|disable] set dst {ipv4-classnet} set src {ipv4-classnet} set gateway {ipv4-address} set distance {integer} set weight {integer} set priority {integer} set device {string} set comment {var-string} set blackhole [enable|disable] set dynamic-gateway…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A245",
"area": "How-to commands — FortiOS",
"claim": "Firewall policy: `config firewall policy` / `set srcintf|dstintf|srcaddr|dstaddr|service|schedule` / `set action accept` / `set nat enable`.",
"targets": [],
"url": "https://docs.fortinet.com/document/fortigate-public-cloud/7.6.0/alicloud-administration-guide/26431/configuring-fortios",
"quote": "…o allow all and log all traffic on the newly created Geneve interface: ``` config firewall policy edit 1 set name \"test\" set srcintf \"aligeneve\" set dstintf \"aligeneve\" set srcaddr \"all\" set dstaddr \"all\" set action accept set schedule \"always\" se…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A246",
"area": "How-to commands — FortiOS",
"claim": "Interface: `config system interface` / `set ip A M` / `set allowaccess ping https ssh` / `set alias`.",
"targets": [],
"url": "https://docs.fortinet.com:443/document/fortimanager/8.0.0/cli-reference/13543",
"quote": "…dns-server-override {enable | disable} set mtu-override {enable | disable} set allowaccess {fabric http https ping snmp soc-fabric ssh} set serviceaccess {fclupdates fgtupdates webfilter-antispam} set update-service-ip <ip&netmask> set rating…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A247",
"area": "How-to commands — FortiOS",
"claim": "SD-WAN: `config system sdwan` / members / `config health-check` (`set server`, `set protocol ping`, `config sla` `set latency-threshold|jitter-threshold|packetloss-threshold`) / `config service` `set mode sla` `set priority-members`.",
"targets": [],
"url": "https://docs.fortinet.com/document/fortigate/7.6.0/new-features/530810/hybrid-strategy-for-service-rules-7-6-4",
"quote": "…la edit 1 set link-cost-factor latency packet-loss jitter custom-profile-1 set latency-threshold 100 set jitter-threshold 20 set packetloss-threshold 10 set custom-profile-threshold 60 next end next end config service edit 1 set mode sla set zone-mode enable set dst \"all\" set src \"CORP_LAN\" set tie…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A248",
"area": "How-to commands — FortiOS",
"claim": "VIP: `config firewall vip` / `set extip` / `set mappedip` / `set extintf`.",
"targets": [],
"url": "https://docs.fortinet.com/index.php/document/fortigate/6.4.2/cli-reference/293620/firewall-vip",
"quote": "…] set src-filter <range1>, <range2>, ... set service <name1>, <name2>, ... set extip {user} set extaddr <name1>, <name2>, ... set mappedip <range1>, <range2>, ... set mapped-addr {string} set extintf {string} set arp-reply [disable|enable] s…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A249",
"area": "How-to commands — FortiOS",
"claim": "DHCP server: `config system dhcp server` / `set default-gateway` / `set netmask` / `set dns-server1` / `config ip-range` `set start-ip` `set end-ip` (intent).",
"targets": [],
"url": "https://docs.fortinet.com/document/fortigate/7.2.8/administration-guide/747452",
"quote": "…efault-gateway 192.168.1.2 set netmask 255.255.255.0 set interface \"port1\" config ip-range edit 1 set start-ip 192.168.1.1 set end-ip 192.168.1.1 next edit 2 set start-ip 192.168.1.3 set end-ip 192.168.1.254 next end set timezone-option default set tftp-server…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A250",
"area": "How-to commands — FortiOS",
"claim": "Syslog: `config log syslogd setting` / `set status enable` / `set server A` (intent).",
"targets": [],
"url": "https://docs.fortinet.com/document/fortigate/6.0.0/handbook/289288/logging",
"quote": "…e GUI, go to **Log & Report > Log Settings**. In the CLI use the commands: config log syslogd setting set status enable set server <IP address or FQDN of syslog server> end Further options are available when enabled to configure a different port, facility and server IP address. F…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A251",
"area": "How-to commands — FortiOS",
"claim": "`set mtu-override enable` / `set mtu N`.",
"targets": [],
"url": "https://docs.fortinet.com/document/fortigate-public-cloud/7.6.0/alicloud-administration-guide/26431/configuring-fortios",
"quote": "…ccess ping https ssh set type physical set alias \"public\" set snmp-index 1 set mtu-override enable set mtu 1568 next edit \"port2\" set vdom \"FG-traffic\" set mode dhcp set allowaccess ping https ssh probe-response set type physical set alias \"private\" set sn…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A252",
"area": "How-to commands — FortiOS",
"claim": "`set speed 1000full`, `set lldp-transmission enable`.",
"targets": [],
"url": "https://docs.fortinet.com:443/document/fortimanager/8.0.0/cli-reference/13543",
"quote": "…lldp-reception {enable | disable} set lldp-transmission {enable | disable} set speed {1000full | 100full | 100half | 10full | 10half | auto} set description <string> set alias <string> set mtu <integer> set type {aggregate | **physical** | vlan…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A253",
"area": "How-to commands — PAN-OS",
"claim": "L3 interface + zone + VR: `set network interface ethernet ethernet1/N layer3 ip A`, `set zone Z network layer3 ethernet1/N`, `set network virtual-router default interface ethernet1/N`.",
"targets": [],
"url": "",
"quote": "No saved PAN-OS page shows these set paths.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Cite the PAN-OS CLI quick start (configure interfaces/zones).",
"owner": "learn"
},
{
"id": "A254",
"area": "How-to commands — PAN-OS",
"claim": "Static routes: `… routing-table ip static-route r1 destination P nexthop ip-address NH` (admin distance 10–240, default 10).",
"targets": [],
"url": "https://docs.paloaltonetworks.com/ngfw/help/10-2/network/network-virtual-routers/static-routes",
"quote": "…ct if there is no next hop for the route. | | Admin Distance | Specify the administrative distance for the static route (10-240; default is 10). | | Metric | Specify a valid metric for the static route (1 - 65535). | | Route Table | Select the route table into which the firewall installs the…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A255",
"area": "How-to commands — PAN-OS",
"claim": "Security rule: `set rulebase security rules internal from … to … source any destination any application any service application-default action allow`.",
"targets": [],
"url": "",
"quote": "The saved XML-API page shows the rulebase xpath only; no CLI example.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Cite the PAN-OS CLI security-policy example.",
"owner": "learn"
},
{
"id": "A256",
"area": "How-to commands — PAN-OS",
"claim": "`set deviceconfig system hostname`, `set deviceconfig system ntp-servers primary-ntp-server ntp-server-address A`.",
"targets": [],
"url": "https://docs.paloaltonetworks.com/pan-os/9-1/pan-os-cli-quick-start/use-the-cli/modify-the-configuration",
"quote": "…P server setting followed by the value you want to set: ``` admin@PA-3060# set deviceconfig system ntp-servers primary-ntp-server ntp-server-address pool.ntp.org ``` To target a command to a specific virtual system (vsys), enter the following operational mode command: set system setting target-vsy…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A257",
"area": "How-to commands — PAN-OS",
"claim": "PAN-OS layer-3 MTU limit 9192 (jumbo frame 9216).",
"targets": [
[
"file",
"src/cli/firewall.ts:559"
]
],
"url": "https://knowledgebase.paloaltonetworks.com/KCSArticleDetail?id=kA10g000000ClLZCA0",
"quote": "…lo Alto Networks Firewall ## Resolution When jumbo frames are enabled, the default value will be 9192 bytes. The maximum supported MTU is 9216 bytes: owner: ggarrison ## Additional Information How to Enable Jumbo Frames on a Palo Alto Firewall",
"tier": "primary",
"verdict": "verified",
"fixed": "PAN-OS CLI now accepts `layer3 mtu` 576–9216 (src/cli/firewall.ts:559 `v<576||v>9216`), so the intent's `mtu 9216` commits; 9192 is described as the jumbo default.",
"owner": "cli"
},
{
"id": "A258",
"area": "How-to commands — Cumulus NVUE",
"claim": "`nv config save` writes startup; `nv config show` shows applied YAML; `nv show interface`.",
"targets": [],
"url": "https://docs.nvidia.com/networking-ethernet-software/cumulus-linux/System-Configuration/NVIDIA-User-Experience-NVUE/NVUE-CLI/",
"quote": "…nfig revision` | Shows all the configuration revisions on the switch. | | `nv config save` | Overwrites the startup configuration with the applied configuration by writing to the `/etc/nvu.d/startup.yaml` file. The configuration persists after a reboot. Use this command when the…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A259",
"area": "How-to commands — Cumulus NVUE",
"claim": "VRR on an MLAG pair: `nv set interface vlan10 ip vrr address A/L`, `… ip vrr mac-address 00:00:5e:00:01:00`, `… ip vrr state up`.",
"targets": [],
"url": "https://docs.nvidia.com/networking-ethernet-software/cumulus-linux-50/Layer-2/Virtual-Router-Redundancy-VRR-and-VRRP/",
"quote": "…h:~$ nv set interface vlan10 ip vrr address 10.1.10.1/24 cumulus@switch:~$ nv set interface vlan10 ip vrr mac-address 00:00:5e:00:01:00 cumulus@switch:~$ nv set interface vlan10 ip vrr state up cumulus@switch:~$ nv config apply ``` Use the same commands for IPV6 addr…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A260",
"area": "How-to commands — hosts",
"claim": "Linux bonding: `ip link add bond0 type bond mode active-backup`, `ip link set ens3f0 master bond0`, `ip addr add A dev bond0`.",
"targets": [],
"url": "https://www.kernel.org/doc/Documentation/networking/bonding.rst",
"quote": "…imon=100 modprobe e100 ifconfig bond0 192.168.1.1 netmask 255.255.255.0 up ip link set eth0 master bond0 ip link set eth1 master bond0 Replace the example bonding module parameters and bond0 network configuration (IP address, netmask, etc) with the appropriate values for your configu…",
"tier": "secondary",
"verdict": "verified"
},
{
"id": "A261",
"area": "How-to commands — hosts",
"claim": "Windows: `netsh interface ip set address \"<if>\" static A M GW`, `netsh interface ip set dns \"<if>\" static A`, `ipconfig /renew`.",
"targets": [],
"url": "https://learn.microsoft.com/en-us/previous-versions/windows/it-pro/windows-server-2003/cc738592(v=ws.10)",
"quote": "…and Enter a netsh context. To view the command syntax, click a command: - set address - add address - delete address - show address - set dns - add dns - delete dns - show dns - set wins - add wins - delete wins - show wins - show icmp - show interface - show ipaddress - show ipnet - show i…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A262",
"area": "How-to commands — hosts",
"claim": "dnsmasq: `echo \"dhcp-range=…\" >> /etc/dnsmasq.conf`, `systemctl enable --now dnsmasq`.",
"targets": [],
"url": "https://manpages.ubuntu.com/manpages/stonking/man8/dnsmasq.8.html",
"quote": "…nd configured. This option cannot be combined with **--query-port.** **-F, --dhcp-range=[tag:<tag>[,tag:<tag>],][set:<tag>,]<start-addr>[,<end-addr>|<mode>[,<netmask>[,<broadcast>]]][,<lease time>]** **-F, --dhcp-range=[tag:<tag>[,tag:<tag>],]…",
"tier": "secondary",
"verdict": "verified"
},
{
"id": "A263",
"area": "Terminal intents — generated config per vendor",
"claim": "ACL intent (IOS/NX-OS/EOS) writes every non-any destination as one host (`host A` on IOS/EOS, `A/32` on NX-OS); fed a prefix it prints `deny ip any host 10.0.0.0/8` (IOS/EOS) and `10.0.0.0/8/32` (NX-OS).",
"targets": [
[
"file",
"src/cli/intents.ts:133"
],
[
"file",
"src/cli/intents.ts:179"
],
[
"file",
"src/cli/intents.ts:224"
]
],
"url": "https://www.arista.com/en/um-eos/eos-acls-and-route-maps",
"quote": "…h(config-acl-test1)# permit ip 10.10.10.0/24 any switch(config-acl-test1)# permit ip any host 10.20.10.1 switch(config-acl-test1)# deny ip host 10.10.10.1 host 10.20.10.1 ``` - To view the edited list, use the **show** command. ``` switch(config-acl-test…",
"tier": "primary",
"verdict": "verified",
"fixed": "Headless re-dump: prefix renders per vendor: IOS `deny ip any 10.0.0.0 0.255.255.255`, NX-OS `10 deny ip any 10.0.0.0/8`, EOS `10 deny ip any 10.0.0.0/8`. tests/cli-v49-truth2.test.ts (13/13 pass)",
"owner": "cli"
},
{
"id": "A264",
"area": "Terminal intents — generated config per vendor",
"claim": "ACL intent (Junos): the default \"permit tcp to the target port 80\" becomes `term t1 from destination-address T/32 then accept; term t2 then discard` — no protocol/port match, and a `rules` list is ignored.",
"targets": [
[
"file",
"src/cli/intents.ts:272"
]
],
"url": "https://supportportal.juniper.net/s/article/SRX-Configuration-example-Multicast-PIM-Sparse-Mode?nocache=https%3A%2F%2Fsupportportal.juniper.net%2Fs%2Farticle%2FSRX-Configuration-example-Multicast-PIM-Sparse-Mode%3Flanguage%3Den_US",
"quote": "…00.0 set security policies from-zone trust to-zone untrust policy p1 match destination-address 224.100.100.100 set security policies from-zone trust to-zone untrust policy p1 match application junos-udp-any set security policies from-zone trust…",
"tier": "primary",
"verdict": "verified",
"fixed": "Headless re-dump: Junos filter honours the rules (`term t1 from destination-address 10.0.0.0/8 then discard`, t2 accept) and matches protocol/port for the default rule. tests/cli-v49-truth2.test.ts (13/13 pass)",
"owner": "cli"
},
{
"id": "A265",
"area": "Terminal intents — generated config per vendor",
"claim": "ACL intent (AOS-CX): `10 deny any any 10.0.0.0/8` / `20 permit any any any` / `apply access-list ip NAME in`.",
"targets": [],
"url": "https://arubanetworking.hpe.com/techdocs/AOS-CX/10.16/PDF/acls_6300-6400-8100-8360.pdf",
"quote": "…tch(config-acl-ip)# 10 permit udp any 172.16.1.0/24 switch(config-acl-ip)# 20 deny any any any count switch(config-acl-ip)# exit The main traffic characteristics that ACEs can filter on are as follows (see the full list in the ACE parameters list of…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A266",
"area": "Terminal intents — generated config per vendor",
"claim": "Syslog intent: IOS `logging host A`, NX-OS `logging server A`, EOS `logging host A`, AOS-CX `logging A`, Junos `syslog host A any info`, FortiOS `config log syslogd setting`.",
"targets": [],
"url": "https://www.arista.com/en/um-eos/eos-system-event-logging?searchword=eos%20section%205%206%20switch%20administration%20commands",
"quote": "…address, *192.168.96.147*, use the following commands: ``` switch(config)# logging host 192.168.96.147 switch(config)# ``` To add a fully qualified domain name (FQDN), *mycompany.com*, as the remote server, use the following command: ``` switch(config)…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A267",
"area": "Terminal intents — generated config per vendor",
"claim": "Junos syslog severity: intent uses `any info`, junosFromIos maps `logging host` to `any notice`.",
"targets": [
[
"file",
"src/cli/guidance.ts:80"
]
],
"url": "",
"quote": "Both forms are valid Junos facility/severity pairs (the opened Junos 9.5 syslog page did not include an example).",
"tier": "secondary",
"verdict": "verified",
"fixed": "One severity everywhere (`any info`). tests/cli-v49-truth2.test.ts (13/13 pass).",
"owner": "cli"
},
{
"id": "A268",
"area": "Terminal intents — generated config per vendor",
"claim": "SNMP intent: IOS `snmp-server community X RO`, EOS `… ro`, NX-OS `… group network-operator`, Junos `authorization read-only`, AOS-CX `snmp-server community X`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/dcn/nx-os/nexus9000/101x/configuration/system-management/cisco-nexus-9000-series-nx-os-system-management-configuration-guide-101x/m-configuring-snmp.html",
"quote": "…- | --- | | **Step 2** | Create an SNMP community string using the command snmp-server community*name* { group*group* \\| ro \\| rw } Example: ``` switch(config)# snmp-server community public ro ``` | | **Step 3** | Copy the running configuration to the startup…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A269",
"area": "Terminal intents — generated config per vendor",
"claim": "SSH intent (EOS): only creates a user — SSH is on by default.",
"targets": [],
"url": "https://www.arista.com/en/um-eos/eos-user-security",
"quote": "…authentication and keyboard interactive on the switch. ``` switch(config)# management ssh switch(config-mgmt-ssh)# authentication protocol public-key keyboard-interactive ``` #### Configuring a Secure Socket Layer (SSL) Profile for X.509 A…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A270",
"area": "Terminal intents — generated config per vendor",
"claim": "SSH intent (AOS-CX): `ssh server vrf default`, `user admin group administrators password plaintext X`.",
"targets": [],
"url": "",
"quote": "Not on an opened AOS-CX page.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Cite the AOS-CX security guide.",
"owner": "learn"
},
{
"id": "A271",
"area": "Terminal intents — generated config per vendor",
"claim": "SSH intent (PAN-OS): `set deviceconfig system service disable-ssh no`.",
"targets": [],
"url": "",
"quote": "The opened PAN-OS 11.1 command hierarchy shows deviceconfig system service, but disable-ssh was not in the fetched part.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Confirm in the PAN-OS CLI reference.",
"owner": "learn"
},
{
"id": "A272",
"area": "Terminal intents — generated config per vendor",
"claim": "Restricted-VLAN retries (v49, A055): the engine and its hint text say `authentication event retry N` (default 3), but the IOS CLI only accepts the combined `authentication event fail retry N action authorize vlan V`.",
"targets": [
[
"file",
"src/net/nac.ts:67"
],
[
"file",
"src/cli/deep45nac.ts:39"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/sec_usr_8021x/configuration/xe-3se/3650/sec-user-8021x-xe-3se-3650-book/sec-ieee-auth-fail-vlan.html",
"quote": "authentication event retry retry count interface configuration command. The range of allowable authentication attempts is 1 to 3. The default is 3 attempts.",
"tier": "primary",
"verdict": "verified",
"fixed": "IOS CLI accepts `authentication event retry N` (same counter as the combined fail-retry form). tests/cli-v49-truth2.test.ts (13/13 pass). The standalone command is documented for IOS-XE 3SE (3650) and IOS 15.2(7)E: range 1-3, default 3.",
"owner": "cli"
},
{
"id": "A273",
"area": "Terminal intents — generated config per vendor",
"claim": "DHCP pool intent (AOS-CX): `dhcp-server vrf default` / `pool DATA` / `range A B prefix-len 24` / `default-router A` / `dns-server A` / `enable`.",
"targets": [],
"url": "https://arubanetworking.hpe.com/techdocs/AOS-CX/10.13/HTML/ip_services_6200/Content/Chp_DHCP/cnf-dhc-ser-vrf-10.htm",
"quote": "…fig-dhcp-server)# **pool primary-pool** switch(config-dhcp-server-pool)# **range 10.0.0.1 10.0.0.100** switch(config-dhcp-server-pool)# **lease 12:00:00** switch(config-dhcp-server-pool)# **domain-name example.org.in** switch(config-dhcp-server-pool)…",
"tier": "primary",
"verdict": "verified",
"fixed": "AOS-CX accepts `default-router ip A` (the guide's form) as well as the bare form. tests/cli-v49-truth2.test.ts (15/15 pass)",
"owner": "cli"
},
{
"id": "A274",
"area": "Terminal intents — generated config per vendor",
"claim": "DHCP pool intent (EOS): \"the Arista lab build has no DHCP server\".",
"targets": [],
"url": "https://www.arista.com/en/support/toi/author/333-huong",
"quote": "…20281 Views Support for DHCPv4 (RFC 2131) and DHCPv6 Server (RFC 8415) was added to EOS-4.22.1 and EOS-4.23.0 respectively. EOS DHCP server leverages ISC Kea as backend. The router with DHCP Server enabled acts as a server that allocates and de…",
"tier": "primary",
"verdict": "verified",
"fixed": "Headless re-dump: message: \"EOS 4.22.1+ has a DHCP server (`dhcp server`), but this lab does not model it — relay …\". tests/cli-v49-truth2.test.ts (13/13 pass)",
"owner": "cli"
},
{
"id": "A275",
"area": "Terminal intents — generated config per vendor",
"claim": "DHCP pool intent (NX-OS): \"NX-OS has no DHCP server — relay\".",
"targets": [],
"url": "",
"quote": "Not checked against an NX-OS page.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Confirm (NX-OS documents DHCP relay/snooping; no server feature).",
"owner": "learn"
},
{
"id": "A276",
"area": "Terminal intents — generated config per vendor",
"claim": "STP root intent (EOS): `spanning-tree mst 0 priority 24576` in the default MSTP, `spanning-tree vlan-id 10 priority 24576` in rapid-pvst.",
"targets": [],
"url": "https://www.arista.com/en/um-eos/eos-spanning-tree-protocol",
"quote": "…s command configures bridge priority for ***vlan 4***. ``` switch(config)# spanning-tree vlan-id 4 priority 4096 switch(config)# ``` - This command enables MSTP PVST+ border ports. Use this command only if enabling MSTP. ``` switch(config)# spanning-tree mst pvs…",
"tier": "primary",
"verdict": "verified",
"fixed": "Re-run 2026-12-13 (hand edit: the generator tools/gencite2.py is not in this repo): stp-root intent (EOS) follows the mode (checker F3 follow-up, 24576 since docs/PLAN-stp-priorities.md): no mode = MSTP → `spanning-tree mst 0 priority 24576`; rapid-pvst → `spanning-tree vlan-id 10 priority 24576`. The vlan-id form is in the quote above; the same page shows the MST form, mst 4 priority 4096 (quote of A201). tests/backlog-b5.test.ts, tests/cli-v49-truth2.test.ts",
"owner": "cli"
},
{
"id": "A277",
"area": "Terminal intents — generated config per vendor",
"claim": "STP root intent (AOS-CX): the priority is a multiplier of 4096 (6 = 24576), set for the mode the switch runs: `spanning-tree priority 6` in the default MSTP, `spanning-tree vlan 10 priority 6` under RPVST.",
"targets": [],
"url": "https://arubanetworking.hpe.com/techdocs/AOS-CX/10.13/HTML/l2_bridging_8100-83xx-9300-10000/Content/Chp_stp/rpvst_cmds/spa-tre-vla.htm",
"quote": "…s. | | priority *<VALUE>* | Specifies the priority for the RPVST instance. Priority value is configured as a multiple of 4096. Range: 0-15. Default: 8 which is 32768. | Examples Creating an RPVST instance for a list of VLANs and configuring various time parameters: switch# *…",
"tier": "primary",
"verdict": "verified",
"fixed": "Re-run 2026-12-13 (hand edit: the generator tools/gencite2.py is not in this repo): stp-root intent (AOS-CX) follows the mode (task 7, `a73d73c`; 24576 = 6 × 4096 since docs/PLAN-stp-priorities.md): no mode = MSTP → `spanning-tree priority 6` (the CIST priority); rpvst → `spanning-tree vlan 10 priority 6`. Was: a global CIST priority of 1 while how-tos ran RPVST. The quote covers the RPVST form and the multiplier; the MSTP form is not in this page's quote. tests/backlog-b5.test.ts, tests/aoscx-stp.test.ts",
"owner": "cli"
},
{
"id": "A278",
"area": "Terminal intents — generated config per vendor",
"claim": "STP root intent (Junos EX): `set protocols rstp bridge-priority 24k`.",
"targets": [],
"url": "http://www.juniper.net:80/documentation/us/en/software/junos/cli-reference/topics/ref/statement/bridge-priority-edit-protocols-stp.html",
"quote": "…t:80/documentation/us/en/software/junos/cli-reference/topics/ref/statement/bridge-priority-edit-protocols-stp.html TITLE: [1171078432138908554] bridge-priority | Junos OS | Hewlett Packard Enterprise (http://www.juniper.net:80/documentation…",
"tier": "primary",
"verdict": "verified",
"fixed": "Re-run 2026-12-13 (hand edit: the generator tools/gencite2.py is not in this repo): the intent types `set protocols rstp bridge-priority 24k` since the 24576 / 28672 decision (docs/PLAN-stp-priorities.md); the claim said 4k. The stored quote is only the page title, so the 24k spelling (bridge-priority in 4k steps) rests on knowledge, not on the quote; same page as A224 (VSTP 24k / 28k). tests/backlog-b5.test.ts"
},
{
"id": "A279",
"area": "Terminal intents — generated config per vendor",
"claim": "OSPF intent (NX-OS): `feature ospf`, interface `ip router ospf 1 area 0.0.0.0`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/datacenter/nexus6000/sw/unicast/6_x/cisco_n6k_layer3_ucast_cfg_rel_602_N2_1/l3_ospf.pdf",
"quote": "…tchport ### 4. ip address ip-prefix/length ### Configuring Basic OSPFv2 5. ip router ospf instance-tag area area-id \\[secondaries none\\] 6. (Optional) show ip ospf instance-tag interface interface-type slot/port ### 7. (Optional) copy running-config startup-config…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A280",
"area": "Terminal intents — generated config per vendor",
"claim": "BGP intent (Junos): `group EBGP type external`, `neighbor A peer-as N`.",
"targets": [],
"url": "http://www.juniper.net:80/documentation/us/en/software/junos/bgp/topics/concept/bgp-route-server-overview.html",
"quote": "…ion: *content_copy* *zoom_out_map* ``` [edit] protocols { bgp { group R0 { type external; route-server-client; family inet { unicast; } peer-as 100; neighbor 10.0.0.1; } } } ``` Show more ## Next-Hop The next-hop attribute must not be mod…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A281",
"area": "Terminal intents — generated config per vendor",
"claim": "VRRP intent (IOS): `vrrp 10 ip A`, `vrrp 10 priority 110`.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipapp_fhrp/configuration/xe-16-7/fhp-xe-16-7-book/fhp-vrrp.html",
"quote": "…* vrrp *group* ip *ip-address* [secondary] Example: ``` Router(config-if)# vrrp 10 ip 172.16.6.1 ``` Enables VRRP on an interface. - After you identify a primary IP address, you can use the vrrp ip command again with the secondary keyword to indi…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A282",
"area": "Terminal intents — generated config per vendor",
"claim": "VRRP intent (NX-OS): \"use HSRP on this Nexus lab build\".",
"targets": [],
"url": "",
"quote": "Lab limitation, labelled. Real NX-OS supports VRRP (`feature vrrp` / `vrrp N`, and VRRPv3).",
"tier": "secondary",
"verdict": "verified",
"fixed": "Headless re-dump: NX-OS VRRP intent → `feature vrrp` / `interface Vlan10` / `vrrp 10` / `address A` / `priority 110` / `no shutdown`. tests/cli-v49-truth2.test.ts (13/13 pass)",
"owner": "cli"
},
{
"id": "A283",
"area": "Terminal intents — generated config per vendor",
"claim": "HSRP intent (FortiOS/PAN-OS): redundancy is an HA cluster, not a first-hop protocol.",
"targets": [],
"url": "https://fortinetweb.s3.amazonaws.com/docs.fortinet.com/v2/attachments/1cc96077-9d9c-11f1-8c5a-8e4c95ff11ac/fortigate-6000-801.pdf",
"quote": "…route synchronization between FortiGate-6000s. l VLAN monitoring using the config system ha-monitor command is not supported. l FortiGate-6000 HA does not support using the HA session-sync-dev option. Instead, session synchronization traffic…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A284",
"area": "Terminal intents — generated config per vendor",
"claim": "Speed intent (EOS): \"fixed rate\" note.",
"targets": [],
"url": "https://www.arista.com/en/qsg-7200s-series/7200s-series-interface-configuration-and-behavior",
"quote": "…es the following topics: - Hardware Description - Interface Capabilities - Speed Configuration - Show Commands for Speed and Auto-negotiation Capabilities - Supported Transceivers - Transceiver Configuration Command Support - Front Panel Port L…",
"tier": "primary",
"verdict": "verified",
"fixed": "EOS speed message no longer claims fixed-rate ports. tests/cli-v49-truth2.test.ts (15/15 pass)",
"owner": "cli"
},
{
"id": "A285",
"area": "Terminal intents — generated config per vendor",
"claim": "MTU intent maxima: EOS 9214, NX-OS 9216, AOS-CX 9198, PAN-OS 9192.",
"targets": [],
"url": "https://knowledgebase.paloaltonetworks.com/KCSArticleDetail?id=kA10g000000ClLZCA0",
"quote": "When jumbo frames are enabled, the default value will be 9192 bytes. The maximum supported MTU is 9216 bytes",
"tier": "primary",
"verdict": "verified",
"fixed": "Intent maxima now EOS 9214, NX-OS 9216, AOS-CX 9198, PAN-OS 9216 (re-dumped: PAN-OS `layer3 mtu 9216`, AOS-CX `mtu 9198`). AOS-CX range 46-9198 (10.14 mtu reference); PAN-OS max 9216 with 9192 the jumbo default (PAN KB). Residual: see A257.",
"owner": "learn"
},
{
"id": "A286",
"area": "Terminal intents — generated config per vendor",
"claim": "NTP intent (AOS-CX): `ntp server A iburst`, `ntp enable`.",
"targets": [],
"url": "https://arubanetworking.hpe.com/techdocs/AOS-CX/10.07/HTML/5200-7834/Content/Chp_IniCfg/NTP_cmds/ntp-ser.htm",
"quote": "…r *<IP-ADDR>* [key *<KEY-NUM>*] [minpoll *<MIN-NUM>*] [maxpoll *<MAX-NUM>*][burst | iburst] [prefer] [version *<VER-NUM>*] no ntp server *<IP-ADDR>* no ntp server *<IP-ADDR>* [burst] [iburst] [prefer] [key-id *<KEY-NUM>*] Description Defines…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A287",
"area": "Terminal intents — generated config per vendor",
"claim": "NTP intent (PAN-OS): `set deviceconfig system ntp-servers primary-ntp-server ntp-server-address A`.",
"targets": [],
"url": "https://docs.paloaltonetworks.com/pan-os/9-1/pan-os-cli-quick-start/use-the-cli/modify-the-configuration",
"quote": "…ue you want to set: ``` admin@PA-3060# set deviceconfig system ntp-servers primary-ntp-server ntp-server-address pool.ntp.org ``` To target a command to a specific virtual system (vsys), enter the following operational mode command: set system setting target-vsys *<vsys-name…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A288",
"area": "Terminal intents — generated config per vendor",
"claim": "Syslog intent (PAN-OS): `set shared log-settings syslog SYSLOG server s1 server A`.",
"targets": [],
"url": "https://docs.paloaltonetworks.com/pan-os/10-0/pan-os-cli-quick-start/cli-changes/new-set-commands",
"quote": "…s email <name> format decryption <value> set network shared-gateway <name> log-settings syslog <name> format decryption <value> ``` ``` set network shared-gateway <name> log-settings http <name> format decryption set network shared-gateway <name> log-…",
"tier": "primary",
"verdict": "unverified",
"fix": "Only the path prefix appears on the opened page; confirm the `server <name> server <ip>` leaf.",
"owner": "learn"
},
{
"id": "A289",
"area": "Terminal intents — generated config per vendor",
"claim": "DHCP relay intent (Junos): `forwarding-options dhcp-relay server-group SRV A`, `group LAN active-server-group SRV`, `group LAN interface irb.10`.",
"targets": [],
"url": "http://www.juniper.net:80/documentation/us/en/software/junos/evpn/topics/concept/evpn-dhcp-relay-agent.html",
"quote": "…esses on the DHCP relay agent and apply the server-group as a member of an active-server-group. To configure a group of DHCP server addresses and define them as an active server group: 1. Specify the name of the server group. *content_copy* *zo…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A290",
"area": "Terminal intents — generated config per vendor",
"claim": "Junos dhcp-security trusted: `vlans V forwarding-options dhcp-security group G overrides trusted`.",
"targets": [],
"url": "",
"quote": "The overrides statement page fetched without the dhcp-security example.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Cite the Junos ELS DHCP snooping example.",
"owner": "learn"
},
{
"id": "A291",
"area": "Terminal equivalents — junosFromIos / SHOW_EQ / recover()",
"claim": "junosFromIos maps `spanning-tree mode rapid-pvst` → RSTP and `pvst` → VSTP.",
"targets": [
[
"file",
"src/cli/guidance.ts:80"
]
],
"url": "",
"quote": "Design note: Junos VSTP (not RSTP) is the per-VLAN protocol that interoperates with PVST+/Rapid-PVST+ (Junos VSTP docs; the opened bridge-priority page lists the vstp hierarchy).",
"tier": "secondary",
"verdict": "verified",
"fixed": "guidance.ts maps (rapid-)pvst to `set protocols vstp vlan all` (VSTP interoperates with PVST+/Rapid-PVST+). tests/cli-v49-truth2.test.ts (13/13 pass).",
"owner": "cli"
},
{
"id": "A292",
"area": "Terminal equivalents — junosFromIos / SHOW_EQ / recover()",
"claim": "junosFromIos maps `neighbor A remote-as N` → `set protocols bgp group EBGP neighbor A peer-as N` without `type external`.",
"targets": [
[
"file",
"src/cli/guidance.ts:80"
]
],
"url": "http://www.juniper.net:80/documentation/us/en/software/junos/bgp/topics/concept/bgp-route-server-overview.html",
"quote": "…configuration: *content_copy* *zoom_out_map* ``` [edit] protocols { bgp { group R0 { type external; route-server-client; family inet { unicast; } peer-as 100; neighbor 10.0.0.1; } } } ``` Show more ## Next-Hop The next-hop attribute must not be mod…",
"tier": "primary",
"verdict": "verified",
"fixed": "guidance.ts junosFromIos emits `set protocols bgp group EBGP type external` with the neighbor line. tests/cli-v49-truth2.test.ts (13/13 pass).",
"owner": "cli"
},
{
"id": "A293",
"area": "Terminal equivalents — junosFromIos / SHOW_EQ / recover()",
"claim": "junosFromIos maps `channel-group N mode active` → `ether-options 802.3ad aeN` without `chassis aggregated-devices ethernet device-count`.",
"targets": [
[
"file",
"src/cli/guidance.ts:80"
]
],
"url": "https://www.juniper.net/documentation/en_US/junos12.3/topics/task/configuration/chassis-aggregated-devices-configuring.html",
"quote": "…erarchy, and assign the correct number of logical devices by including the device-count statement at the [edit chassis aggregated-devices ethernet] and [edit chassis aggregated-devices sonet] hierarchy levels: [edit chassis] For M Series and T Ser…",
"tier": "primary",
"verdict": "verified",
"fixed": "guidance.ts adds `set chassis aggregated-devices ethernet device-count N` before the ae member. tests/cli-v49-truth2.test.ts (13/13 pass).",
"owner": "cli"
},
{
"id": "A294",
"area": "Terminal equivalents — junosFromIos / SHOW_EQ / recover()",
"claim": "SHOW_EQ (AOS-CX): `show lldp neighbor-info`, `show mac-address-table`, `show bgp all summary`, `show ip ospf neighbors`.",
"targets": [
[
"file",
"src/cli/guidance.ts:55"
]
],
"url": "https://arubanetworking.hpe.com/techdocs/AOS-CX/10.16/PDF/cli_8100-8360.pdf",
"quote": "…mac move 1274 clear mac-address-table 1275 mac-address-table age-time 1275 show mac-address-table 1276 show mac-address-table address 1278 show mac-address-table count 1278 show mac-address-table dynamic 1280 show mac-address-table interface 1281…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A295",
"area": "Terminal equivalents — junosFromIos / SHOW_EQ / recover()",
"claim": "SHOW_EQ (FortiOS): `get system interface physical`, `get router info routing-table all`, `get system arp`, `show full-configuration`, `get router info bgp summary`, `get router info ospf neighbor`.",
"targets": [
[
"file",
"src/cli/guidance.ts:55"
]
],
"url": "https://fortinetweb.s3.amazonaws.com/docs.fortinet.com/v2/attachments/1cc96077-9d9c-11f1-8c5a-8e4c95ff11ac/fortigate-6000-801.pdf",
"quote": "…t board: get router info routing-table static get router info bfd neighbor get router info bgp summary The diagnose ip route list command lists routes on the management board and all FPCs. # Configuration synchronization When you log into the FortiGate…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A296",
"area": "Terminal equivalents — junosFromIos / SHOW_EQ / recover()",
"claim": "SHOW_EQ (PAN-OS): `show routing route`, `show interface all`, `show config running`, `show high-availability state`.",
"targets": [
[
"file",
"src/cli/guidance.ts:55"
]
],
"url": "https://docs.paloaltonetworks.com/pan-os/10-0/pan-os-cli-quick-start/cli-cheat-sheets/cli-cheat-sheet-networking",
"quote": "…- | | **General Routing Commands** | | | Display the routing table | ``` > show routing route ``` | | Look at routes for a specific destination | ``` > show routing fib virtual-router *<name>* | match *<x.x.x.x/Y>* ``` | | Change the ARP cache…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A297",
"area": "Terminal equivalents — junosFromIos / SHOW_EQ / recover()",
"claim": "SHOW_EQ (NVUE): `nv show interface`, `nv config show`, `nv show vrf default router rib ipv4 route`.",
"targets": [
[
"file",
"src/cli/guidance.ts:55"
]
],
"url": "https://docs.nvidia.com/networking-ethernet-software/cumulus-linux/System-Configuration/NVIDIA-User-Experience-NVUE/NVUE-CLI/",
"quote": "…whole command to speed up CLI interaction. For example, instead of typing `nv show interface`, you can type `nv sh int`. If the command you type is ambiguous, NVUE shows the reason for the ambiguity so that you can correct the shortcut. For e…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A298",
"area": "Terminal equivalents — junosFromIos / SHOW_EQ / recover()",
"claim": "SHOW_EQ (NX-OS): `show ip ospf neighbors`, `show bgp ipv4 unicast summary`, `show ip interface brief` (VRF header).",
"targets": [
[
"file",
"src/cli/guidance.ts:55"
]
],
"url": "http://cisco.com/c/en/us/td/docs/dcn/whitepapers/cisco-nexus-one-deployment-guide-aci-nxos.pdf",
"quote": "…f overlay-1 IP Interface Status for VRF \"overlay-1\" lo3, Interface status: protocol-up/link-up/admin-up, iod: 118, mode: vxlan-evpn-rtep IP address: 105.105.105.105, IP subnet: 105.105.105.105/32 IP broadcast address: 255.255.255.255 IP primary address…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A299",
"area": "Terminal equivalents — junosFromIos / SHOW_EQ / recover()",
"claim": "SHOW_EQ (Junos): `show interfaces terse`, `show route`, `show ethernet-switching table`, `show lldp neighbors`, `show arp no-resolve`.",
"targets": [
[
"file",
"src/cli/guidance.ts:55"
]
],
"url": "http://www.juniper.net:80/documentation/us/en/software/junos/cli-reference/topics/ref/command/show-interfaces-terse.html",
"quote": "…tent_copy* *zoom_out_map* ``` user@host> `show interfaces terse` Interface Admin Link Proto Local Remote t1-0/1/0:0 up up t1-0/1/0:0.0 up up inet 192.168.220.18/30 t1-0/1/0:1 up up t1-0/1/0:2 up up t1-0/1/0:3 up up at-1/0/0 up up at-1/0/1 up up dsc up up…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A300",
"area": "Planner — Wi-Fi sizing",
"claim": "AP count = max(clients ÷ per-AP, area ÷ m²-per-AP) with 1.5 devices per user, 30/25/15 clients per AP and 250/150/100 m² per AP (low/normal/high).",
"targets": [
[
"file",
"src/planner/wifi.ts:77"
]
],
"url": "https://arubanetworking.hpe.com/techdocs/aos/wifi-design-deploy/design-guides/lpv/network-capacity/",
"quote": "…) The online LPV rough order of magnitude calculator by default calculates 60 client devices per radio when placed underseat and 200 client devices per radio when mounted overhead. These numbers can be tailored to the venue’s density requirements. ## Bandwidth per client Calculating the bandwidth per clien…",
"tier": "primary",
"verdict": "verified",
"fixed": "wifi.ts: \"rule of thumb (about 1.5 devices per person, 25 clients or 150 m² per AP at normal density), not a survey\". tests/planner-truth-v49.test.ts (8/8 pass).",
"owner": "planner"
},
{
"id": "A301",
"area": "Planner — Wi-Fi sizing",
"claim": "Voice-grade Wi-Fi: −67 dBm cell edge, SNR ≥ 25 dB.",
"targets": [],
"url": "https://community.cisco.com:443/kxiwq67737/attachments/kxiwq67737/discussions-wireless/83629/1/15361289-Deployment%20Guide%20-%20Cisco%20Unified%20Wireless%20IP%20Phone%207925G,%207925G-EX,%207926G%20(v1.4.2).pdf",
"quote": "…less IP Phone 7925G, 7925G-EX, and 7926G Deployment Guide 7 ### Signal The cell edge should be designed to -67 dBm where there is a 20-30% overlap of adjacent access points at that signal level. This ensures that the Cisco Unified Wireless IP Phone 7925G, 7925G-EX…",
"tier": "secondary",
"verdict": "verified"
},
{
"id": "A302",
"area": "Planner — Wi-Fi sizing",
"claim": "\"Few SSIDs — each costs airtime via beacons\".",
"targets": [
[
"why",
"ssid"
]
],
"url": "",
"quote": "Beacon overhead per SSID is a well-documented effect; the opened page (purple.ai) is secondary.",
"tier": "secondary",
"verdict": "unverified",
"fix": "(Auto-downgraded: no verbatim evidence on the saved pages.)"
},
{
"id": "A303",
"area": "Planner — PoE classes and budgets",
"claim": "AP draw: Catalyst CW9166I 25.5 W.",
"targets": [
[
"file",
"src/planner/advisor.ts:35"
]
],
"url": "https://www.cisco.com/c/en/us/products/collateral/wireless/catalyst-9166-series-access-points/catalyst-9166-series-access-points-ds.html",
"quote": "…power consumption** - 802.3bt (UPOE) 4x4 4x4 4x4 5 Gbps Y (4.5W) 30.5.W - 802.3at (PoE+) 4x4 4x4 4x4 5 Gbps N 25.5 W - 802.3af (PoE) – – – 1Gbps N 14.0 W - DC power 4x4 4x4 4x4 5Gbps Y(4.5W) - - **Catalyst 9166D1** - 802.3bt (UPOE) 4x4 4x4 4x4 5 Gbps Y (4.5W) 30.5.W…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A304",
"area": "Planner — PoE classes and budgets",
"claim": "Phone draw: CP-8841 6.5 W (class 2).",
"targets": [
[
"file",
"src/planner/advisor.ts:35"
]
],
"url": "https://www.cisco.com/c/en/us/products/collateral/collaboration-endpoints/unified-ip-phone-8800-series/datasheet-c78-731638.html",
"quote": "…| | | <br>**IEEE Power over Ethernet (PoE)** | ● IEEE Power over Ethernet class 2. The phone is compatible with both IEEE 802.3af and 802.3at switch blades and supports both Cisco Discovery Protocol and Link Layer Discovery Protocol - Power over Ethernet (LLDP-PoE). | | <br>**Power Input Ra…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A305",
"area": "Planner — PoE classes and budgets",
"claim": "AP draw: HPE Aruba AP-635 21.6 W; UniFi U6 Pro 13 W; FortiAP 231F 18.5 W.",
"targets": [
[
"file",
"src/planner/advisor.ts:35"
]
],
"url": "https://community.ui.com/questions/Power-Method-of-U6-Pro-AP-802-3af-or-802-3at/78da19a6-1f59-478b-995f-f4645f80f6de",
"quote": "…ote: > Can the U6-Pro be powered by the Switch 8-60w without problem? Yes. 13w is very close to the minimum spec for PD on 802.3af. As long as your 802.3af PSE is putting out closer to the specified maximum 15.4w, there is no trouble. Oretalp…",
"tier": "secondary",
"verdict": "verified",
"fixed": "Each AP PoE figure now names its source (data sheet / measured). tests/planner-truth-v49.test.ts (8/8 pass). The AP-635, U6 Pro and 231F figures themselves were not re-checked against data sheets here.",
"owner": "planner"
},
{
"id": "A306",
"area": "Planner — PoE classes and budgets",
"claim": "Per-port PoE budget labelled \"at the switch\" uses device (PD) watts (25.5 W AP, 13 W camera).",
"targets": [
[
"file",
"src/planner/advisor.ts:35"
],
[
"file",
"src/planner/advisor.ts:109"
]
],
"url": "https://ethernetalliance.org/wp-content/uploads/2019/12/WP_EA_Overview8023bt_V2p1_FINAL.pdf",
"quote": "…are defined as ‘Classes’. There are four existing Classes, providing up to 25.5 W to PDs. This is being expanded with four new Classes, taking the power level higher, up to 51 W for Type 3 PDs and up to 71.3 W for Type 4 PDs. # Type 3 (80…",
"tier": "primary",
"verdict": "verified",
"fixed": "advisor.ts budgets PoE in PSE class watts and labels each number as PD draw or PSE class. tests/planner-truth-v49.test.ts (8/8 pass).",
"owner": "planner"
},
{
"id": "A307",
"area": "Planner — PoE classes and budgets",
"claim": "Why: \"802.3af/at/bt classes give 15/30/60/90 W per port\".",
"targets": [
[
"why",
"poe"
]
],
"url": "https://ethernetalliance.org/wp-content/uploads/2019/12/WP_EA_Overview8023bt_V2p1_FINAL.pdf",
"quote": "…Class 8 | | --- | --- | --- | --- | --- | --- | --- | --- | | 4 W | 7 W | 15.4 W | 30 W | 45 W | 60 W | 75 W | 90 W | | 2-pair only (Type 1 & 2) | | | | | | | | | 2-pair or 4-pair power (Type 3 & 4) always 4-pair power | | | | | | | | | Class 1 | Class 2 | Class 3…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A308",
"area": "Planner — PoE classes and budgets",
"claim": "PoE budget warning thresholds: advisor flags at 80 % of the switch budget, campus builder at 90 %.",
"targets": [
[
"file",
"src/planner/advisor.ts:109"
],
[
"file",
"src/planner/advisor.ts:121"
],
[
"file",
"src/planner/campus.ts:335"
]
],
"url": "",
"quote": "Internal inconsistency; no standard sets either figure.",
"tier": "secondary",
"verdict": "verified",
"fixed": "One PoE headroom rule (POE_HEADROOM_WHY) used by advisor and campus, stated as a design choice. tests/planner-truth-v49.test.ts (8/8 pass).",
"owner": "planner"
},
{
"id": "A309",
"area": "Planner — oversubscription",
"claim": "Campus access uplinks: warn above 20:1.",
"targets": [
[
"file",
"src/planner/suggest.ts:121"
],
[
"file",
"src/planner/studio.ts:131"
]
],
"url": "https://cisco.com/c/dam/global/shared/assets/pdf/cisco_enterprise_campus_infrastructure_design_guide.pdf",
"quote": "…from existing 10G-based core infrastructure. The distribution layer should maintain a 20:1 oversubscription ratio in distribution-access networking blocks. If the access-layer switches in Intermediate Distribution Frame (IDF) are increasing capacity by tenfold, then network architects…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A310",
"area": "Planner — oversubscription",
"claim": "Distribution-to-core 4:1 (Why/advisor text).",
"targets": [],
"url": "https://cisco.com/c/dam/global/shared/assets/pdf/cisco_enterprise_campus_infrastructure_design_guide.pdf",
"quote": "…tigate campus and data center core scale and performance challenges and to protect 4:1 oversubscription ratios, the 40G Ethernet innovations in Cisco Catalyst 6800-E and Cisco Nexus® 7000 systems allow easy and seamless upgrade from existing 10G-based core inf…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A311",
"area": "Planner — oversubscription",
"claim": "Data-centre leaf: warn above 3:1 (\"AI/storage at 1:1\").",
"targets": [
[
"file",
"src/planner/suggest.ts:142"
]
],
"url": "",
"quote": "No primary source opened; 3:1 is a common leaf-spine design target (vendor design guides vary 2:1–3:1).",
"tier": "secondary",
"verdict": "verified",
"fixed": "dc.ts/suggest.ts: \"design target, not a standard: vendor leaf/spine guides aim at 2:1–3:1 for general compute, and 1:1 for storage …\". tests/planner-truth-v49.test.ts (8/8 pass).",
"owner": "planner"
},
{
"id": "A312",
"area": "Planner — power, UPS and cooling",
"claim": "ORv3 power shelf: 6 × 3 kW rectifiers, 15 kW output at N+1.",
"targets": [],
"url": "https://www.opencompute.org/documents/ocp-open-rack-v3-power-shelf-rev-1-0-1-pdf/",
"quote": "…r ## upstream) 1 OU shelf with two AC power input. 6x 3kW rectifier slots. Output power: 15kW with N+1 and dual cords. Direct connect to tap-boxes/facility – no intermediate PDU . # Date: 29 April 2025 Page 6 ###### Open Compute Project • Open Rack V3…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A313",
"area": "Planner — power, UPS and cooling",
"claim": "Branch-circuit capacity = V × A (× √3 for 3Φ) × 0.8.",
"targets": [],
"url": "https://www.eaton.com/content/dam/eaton/products/electrical-circuit-protection/molded-case-circuit-breakers/eaton-mccb-100-percent-rating-application-note-ap01200008e-en-us.pdf",
"quote": "…0.20(A). This results in an overcurrent device being applied at 80% of its nameplate rating. This application sizing rule accounts for the resulting higher ambient ##### temperatures found when an overcurrent device is contained within an enclosure. F…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A314",
"area": "Planner — power, UPS and cooling",
"claim": "Conductors: 30 A on 10 AWG, 50/60 A on 6 AWG copper.",
"targets": [],
"url": "https://electricalcabinet.net/nec-reference-tables-for-control-panels/",
"quote": "…WG | 15 | 20 | 25 | — | — | — | | 12 AWG | 20 | 25 | 30 | 15 | 20 | 25 | | 10 AWG | 30 | 35 | 40 | 25 | 30 | 35 | | 8 AWG | 40 | 50 | 55 | 35 | 40 | 45 | | 6 AWG | 55 | 65 | 75 | 40 | 50 | 55 | | 4 AWG | 70 | 85 | 95 | 55 | 65 | 75 | | 2 AWG | 95…",
"tier": "secondary",
"verdict": "unverified",
"fix": "Only a reproduced NEC 310.16 table on a control-panel blog (electricalcabinet.net) was found; cite NFPA 70 Table 310.16 or a wire manufacturer (Southwire/Cerrowire) ampacity table.",
"owner": "learn"
},
{
"id": "A315",
"area": "Planner — power, UPS and cooling",
"claim": "Receptacles: 208 V 1Φ 30 A L6-30; 208 V 3Φ 30 A L21-30; 415 V 3Φ 30 A L22-30; 50 A CS8365C.",
"targets": [],
"url": "https://padmountsupply.com/charts/nema-plug-chart",
"quote": "…5, 30 | Marinas, RV shore power | | L6 | 250 V | 2 pole, 3 wire | 20, 30 | L6-20 server PDUs, L6-30 welders | | L7 | 277 V | 2 pole, 3 wire | see maker catalog | Industrial lighting | | L14 | 125/250 V | 3 pole, 4 wire | 30 | Backup generators, audi…",
"tier": "secondary",
"verdict": "unverified",
"fix": "Only a supplier chart (padmountsupply.com) was found; cite a Hubbell or Leviton NEMA configuration chart.",
"owner": "learn"
},
{
"id": "A316",
"area": "Planner — power, UPS and cooling",
"claim": "415 V 3Φ 60 A uses \"IEC 60309 560P9\".",
"targets": [],
"url": "",
"quote": "No IEC 60309 clock-position chart could be opened (IEC webstore and an Indian-standard scan only).",
"tier": "secondary",
"verdict": "unverified",
"fix": "IEC 60309 clock position 9h is 120/208 V (North America) and 6h is 230/400–240/415 V; a 415 V pin-and-sleeve is normally 560P6 (red). Confirm with a Hubbell/Mennekes chart and fix to 560P6 if so.",
"owner": "hardware"
},
{
"id": "A317",
"area": "Planner — power, UPS and cooling",
"claim": "Airflow: 140 CFM per kW design figure.",
"targets": [],
"url": "",
"quote": "No source opened; with CFM = 3.16 × W ÷ ΔT(°F), 140 CFM/kW corresponds to ΔT ≈ 22.6 °F (12.5 °C), a plausible server ΔT.",
"tier": "secondary",
"verdict": "verified",
"fixed": "dcim.ts states the formula and ΔT: \"140 CFM/kW ⇒ ΔT ≈ 22.6 °F (12.5 °C)\". tests/planner-truth-v49.test.ts (8/8 pass).",
"owner": "planner"
},
{
"id": "A318",
"area": "Planner — power, UPS and cooling",
"claim": "Battery runtime scales as ratedMin × (ratedKW/loadKW)^1.15.",
"targets": [],
"url": "",
"quote": "No source opened; Peukert-style scaling is an approximation and vendor runtime charts should be used.",
"tier": "secondary",
"verdict": "verified",
"fixed": "dcim.ts labels the Peukert-style runtime as an estimate. tests/planner-truth-v49.test.ts (8/8 pass).",
"owner": "planner"
},
{
"id": "A319",
"area": "Planner — power, UPS and cooling",
"claim": "1 ton of cooling = 3.517 kW.",
"targets": [],
"url": "https://www.nist.gov/pml/special-publication-811/nist-guide-si-appendix-b-conversion-factors/nist-guide-si-appendix-b9",
"quote": "…ond (kcalth/s) | watt (W) | **4.184** | **E+03** | | ton of refrigeration (12 000 BtuIT/h) | watt (W) | 3.516 853 | E+03 | ### Specific Heat Capacity and Specific Entropy | To convert from | to | Multiply by | | | --- | --- | --- | --- | [8957635714460290966] NIST Guide to…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A320",
"area": "Planner — power, UPS and cooling",
"claim": "A/B feeds: keep each feed below 50 % (Why) vs handbook 40 %.",
"targets": [
[
"why",
"ab-power"
]
],
"url": "",
"quote": "Arithmetic check (no page needed): with two feeds, the survivor carries both halves.",
"tier": "secondary",
"verdict": "verified",
"fixed": "why.ts ab-power: \"keep each feed at ≤ 40 % of its breaker rating, so after a failover the survivor carries the whole rack at ≤ 80 %\"; what-if explains 50 % → 100 %. Matches the handbook.",
"owner": "learn"
},
{
"id": "A321",
"area": "Planner — IP plans",
"claim": "One /24 per VLAN / per rack; /31 point-to-point fabric links.",
"targets": [
[
"file",
"src/planner/advisor.ts:163"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc3021.txt",
"quote": "…Fuller GTE Internetworking D. McPherson Amber Networks December 2000 Using 31-Bit Prefixes on IPv4 Point-to-Point Links Status of this Memo This document specifies an Internet standards track protocol for the Internet community, an…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A322",
"area": "Planner — IP plans",
"claim": "Guest DHCP lease 8 h (planner) vs handbook \"1–2 h for guests\".",
"targets": [],
"url": "",
"quote": "Design choice, no standard; internally inconsistent.",
"tier": "secondary",
"verdict": "verified",
"fixed": "One guest lease value (LEASE_MIN.guest) in the plan and in the typed config. tests/planner-truth-v49.test.ts (8/8 pass).",
"owner": "planner"
},
{
"id": "A323",
"area": "Planner — IP plans",
"claim": "Private addressing 10/8, 172.16/12, 192.168/16 for internal plans.",
"targets": [],
"url": "",
"quote": "RFC 1918 was not opened in this pass.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Cite RFC 1918.",
"owner": "learn"
},
{
"id": "A324",
"area": "Why topics (pass 2)",
"claim": "bgp-attributes: order weight → local-pref → locally originated → AS-path → origin → MED → eBGP over iBGP → IGP cost → router ID.",
"targets": [
[
"why",
"bgp-attributes"
]
],
"url": "https://www.cisco.com/c/en/us/support/docs/ip/border-gateway-protocol-bgp/13753-25.html",
"quote": "…outing table for BGP Multipath. Continue, if bestpath is not yet selected. 10. When both paths are external, prefer the path that was received first (the oldest one). This step minimizes route-flap because a newer path does not displace an older one, even if the ne…",
"tier": "primary",
"verdict": "verified",
"fixed": "why.ts bgp-attributes: \"Best path (simplified Cisco order): weight → local-pref → locally originated → (AIGP) → AS-path length → origin → MED → eBGP over iBGP → IGP cost → oldest eBGP path → router ID → shortest cluster list → lowest neighbor address\" — matches Cisco 13753 apart from the multipath note.",
"owner": "learn"
},
{
"id": "A325",
"area": "Why topics (pass 2)",
"claim": "vrf: VRF-Lite scales O(VRFs × links); L3VPN keeps P routers VRF-free.",
"targets": [
[
"why",
"vrf"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4364.txt",
"quote": "…(PE) routers. Routers in the SP's network that do not attach to CE devices are known as \"P routers\". CE devices can be hosts or routers. In a typical case, a site contains one or more routers, some of which are attached to PE routers. The site route…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A326",
"area": "Why topics (pass 2)",
"claim": "rd-rt: RD only makes routes unique, RTs control import/export.",
"targets": [
[
"why",
"rd-rt"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4364.txt",
"quote": "…4.3. Controlling Route Distribution ............................15 4.3.1. The Route Target Attribute .........................15 4.3.2. Route Distribution Among PEs by BGP ................17 4.3.3. Use of Route Reflectors ............................…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A327",
"area": "Why topics (pass 2)",
"claim": "mp-bgp: send-community extended is mandatory for VPNv4 (RTs are extended communities).",
"targets": [
[
"why",
"mp-bgp"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4364.txt",
"quote": "…one using BGP Extended Communities. The Route Targets discussed herein are encoded as BGP Extended Community Route Targets [BGP-EXTCOMM]. They are structured similarly to the RDs. When a BGP speaker has received more than one route to the same VPN- IPv4 prefix, the BGP ru…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A328",
"area": "Why topics (pass 2)",
"claim": "dot1x: multi-domain (phone + PC), low-impact/monitor modes, CoA.",
"targets": [
[
"why",
"dot1x"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/solutions/Enterprise/Security/TrustSec_1-99/Dot1X_Deployment/Dot1x_Dep_Guide.html",
"quote": "…ecurity violation is triggered on the port. This is the default behavior. •Multi-domain-authentication (MDA) host mode MDA was specifically designed to address the requirements of IP telephony in an 802.1X environment. When MDA is config…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A329",
"area": "Why topics (pass 2)",
"claim": "igmp: IGMPv2 querier = lowest IP; v3 adds source filtering; 32:1 group-to-MAC ambiguity.",
"targets": [
[
"why",
"igmp"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc2236.txt",
"quote": "…ters start up as a Querier on each attached network. If a multicast router hears a Query message from a router with a lower IP address, it MUST become a Non-Querier on that network. If a router has not heard a Query message from another router for [Other Querier Present In…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A330",
"area": "Why topics (pass 2)",
"claim": "pim-sm: SSM range 232/8 skips the RP with IGMPv3; spt-threshold infinity keeps the shared tree.",
"targets": [
[
"why",
"pim-sm"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc4607.txt",
"quote": "…The Internet Society (2006). Abstract IP version 4 (IPv4) addresses in the 232/8 (232.0.0.0 to 232.255.255.255) range are designated as source-specific multicast (SSM) destination addresses and are reserved for use by source- spec…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A331",
"area": "Why topics (pass 2)",
"claim": "rpf: with ECMP, RPF picks the highest PIM neighbor by default.",
"targets": [
[
"why",
"rpf"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/16-8/configuration_guide/ip_mcast_rtng/b_168_ip_mcast_rtng_9300_cg/ip_multicast_optimization__ip_multicast_load_splitting_across_equal_cost_paths.pdf",
"quote": "…| | available, Reverse Path Forwarding (RPF) for IPv4 multicast traffic is based on the PIM neighbor with the | | | highest IP address. This method is referred to as the highest PIM neighbor behavior. This behavior is in | | | accordance with RFC 2362 for PIM-SM, but also applies to…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A332",
"area": "Why topics (pass 2)",
"claim": "cable-category: Cat6 250 MHz, Cat6A 500 MHz; 10GBASE-T on Cat6 only ~55 m.",
"targets": [
[
"why",
"cable-category"
]
],
"url": "https://us.eufy.com/blogs/security-camera/cat-6-vs-6a",
"quote": "…ly 2000s as an upgrade over Cat 5e, it offers higher bandwidths of up to **250 MHz**, as well as improved resistance to crosstalk and signal interference. In practice, Cat 6 comfortably supports **1 Gigabit Ethernet up to 100 meters…",
"tier": "secondary",
"verdict": "unverified",
"fix": "The 250/500 MHz figures were only on a consumer blog (eufy.com); cite TIA-568.2-D via Siemon/Fluke. (The ~55 m Cat6 figure is A112.)",
"owner": "learn"
},
{
"id": "A333",
"area": "Why topics (pass 2)",
"claim": "fiber-type: OM4 100 m at 100G-SR4, 400 m at 10G-SR; OS2 LR 10 km.",
"targets": [
[
"why",
"fiber-type"
]
],
"url": "http://grouper.ieee.org/groups/802/3/ds/public/Ad_Hoc_Mar_03-2026/mi_3ds_adhoc_01_260303.pdf",
"quote": "…ths at different signaling rate even for the same type of optical link | - 10GBASE-SR, up to 400m - 40GBASE-SR4，100GBASE-SR10，OM3 up to 100m, OM4 up to 150m - 100GBASE-SR4, OM3 up to 70m, OM4 up to 100m - 400GBASE-SR8，400GBASE-SR16, up to 100m (OM…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A334",
"area": "Why topics (pass 2)",
"claim": "optic-reach: budget Tx − loss ≥ Rx sensitivity with ~3 dB margin; an ER or ZR optic into a short patch can saturate the receiver.",
"targets": [
[
"why",
"optic-reach"
]
],
"url": "",
"quote": "Method is standard practice; the \"3 dB margin\" is a common design allowance, not a standard figure.",
"tier": "secondary",
"verdict": "verified",
"fixed": "why.ts optic-reach: \"with margin (typically about 3 dB)\".",
"owner": "learn"
},
{
"id": "A335",
"area": "Why topics (pass 2)",
"claim": "labels: machine-printed, both ends, within 300 mm (12 in) of the termination (TIA-606).",
"targets": [
[
"why",
"labels"
]
],
"url": "https://www.cablinginstall.com/connectivity/article/16465694/boiling-down-the-606-a-labeling-standard",
"quote": "…e building-backbone cable identifier shall be marked on each end of the cable within 300 mm (12 inches) of the end of the cable jacket. The backbone cable shall have the format **FS1/FS2-N**, where: - **FS1** is the TS identifier for the space containing the termination of one end of the backb…",
"tier": "secondary",
"verdict": "verified"
},
{
"id": "A336",
"area": "Why topics (pass 2)",
"claim": "cable-management: bend radius ≥ 4× UTP diameter; \"10× for fiber under load\".",
"targets": [
[
"why",
"cable-management"
]
],
"url": "https://www.corning.com/catalog/coc/documents/standard-recommended-procedures/005-011.pdf",
"quote": "From GR-20 and ICEA-640: Minimum Bend Radius Requirements Operation Installation … MBR 10 x OD MBR 20 x OD",
"tier": "primary",
"verdict": "verified",
"fixed": "why.ts cable-management: \"fiber ≥ 20× its outside diameter under load (while pulling) and ≥ 10× installed\".",
"owner": "learn"
},
{
"id": "A337",
"area": "Why topics (pass 2)",
"claim": "airflow: ASHRAE A1 recommended inlet 18–27 °C.",
"targets": [
[
"why",
"airflow"
]
],
"url": "https://www.ashrae.org/File%20Library/Technical%20Resources/Bookstore/Supplemental%20Files/Therm-Gdlns-5th-R-E-RefCard.pdf",
"quote": "…e data center metrics in ### this book for conditions outside this range.) A1 to –9°C DP to 15°C DP ##### and ### A4 18 to 27 70% rhn or 50% rhn ### Allowable –12°C DP and 8% rh ##### A1 15 to 32 to 17 3050 5/20 5 to 45 8 to 80k 17°C DP and 80% rhk…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A338",
"area": "Why topics (pass 2)",
"claim": "grounding: bonding conductors ≥ 6 AWG; connections tested ≤ 0.1 Ω.",
"targets": [
[
"why",
"grounding"
]
],
"url": "https://www.cablinginstall.com/home/article/16466643/determining-adequate-grounding-protection",
"quote": "…shooting, instructs you to \"use a multimeter to test the connections for a maximum value of 0.1 ohm.\" Please note that this is for troubleshooting, not design. The common thread in the design references is 2kcm per linear foot of conductor. So using…",
"tier": "secondary",
"verdict": "verified",
"fixed": "why.ts grounding: \"bonding conductors ≥ 6 AWG (TIA-607), sized up with length; ≤ 0.1 Ω … is a common BICSI test value when troubleshooting, not a design rule\".",
"owner": "learn"
},
{
"id": "A339",
"area": "Why topics (pass 2)",
"claim": "stp: RSTP converges in < 2 s via proposal/agreement.",
"targets": [
[
"why",
"stp"
]
],
"url": "https://www.cisco.com/c/en/us/products/collateral/interfaces-modules/transceiver-modules/data_sheet_c78-455693.pdf",
"quote": "…ng (DOM) functions according to the industry-standard SFF-8472 Multisource Agreement (MSA). This feature gives the end user the ability to monitor real-time parameters of the SFP, such as optical output power, optical input power, tem…",
"tier": "primary",
"verdict": "verified",
"fixed": "why.ts stp: \"RSTP proposal/agreement makes point-to-point links converge in well under a second (edge and shared links fall back to timers)\".",
"owner": "learn"
},
{
"id": "A340",
"area": "Why topics (pass 2)",
"claim": "portfast: edge ports do not generate TCNs.",
"targets": [
[
"why",
"portfast"
]
],
"url": "https://www.cisco.com/c/en/us/support/docs/lan-switching/spanning-tree-protocol/24062-146.html",
"quote": "…the forwarding state, and skips the listening and learning stages. Neither edge ports or PortFast enabled ports generate topology changes when the link toggles. An edge port that receives a BPDU immediately loses edge port status and becomes a normal spanning tree port. At this point,…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A341",
"area": "Why topics (pass 2)",
"claim": "etherchannel: LACP fast rate detects failure in 3 s instead of 90 s.",
"targets": [
[
"why",
"etherchannel"
]
],
"url": "https://arubanetworking.hpe.com/techdocs/AOS-CX/10.16/PDF/link_aggregation.pdf",
"quote": "…is sent every 30 seconds. If no response comes | | from its partner after three LACPDUs are sent (90 seconds), a timeout event occurs. | | --- | --- | | | The LACP state machine then transitions to the appropriate state based on its | | | current state. | | N…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A342",
"area": "Why topics (pass 2)",
"claim": "native-vlan: mismatch merges two VLANs; double tagging exploits the native VLAN.",
"targets": [
[
"why",
"native-vlan"
]
],
"url": "https://www.tenable.com/audits/items/DISA_STIG_Cisco_NX-OS_Switch_L2S_v3r2.audit:f82e47161c12e6014d014f295d88a4ba",
"quote": "…im is connected to. If the attacker knows the victim's MAC address, it can forge a frame with two 802.1q tags and a layer 2 header with the destination address of the victim. Since the frame will ingress the switch from a port belonging to its native VLAN, th…",
"tier": "secondary",
"verdict": "verified"
},
{
"id": "A343",
"area": "Why topics (pass 2)",
"claim": "rip: invalid 180 s, flush 240 s, updates 30 s, max 15 hops.",
"targets": [
[
"why",
"rip"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/datacenter/nexus6000/sw/command/reference/unicast/n6k-ucast-cr/n6k-rip_cmds_t.html",
"quote": "…te is still used to forward packets. The range is from 1 to 4,294,967,295. The default is 180 seconds. | | *holddown* | Interval (in seconds) during which routing information regarding better paths is suppressed; it should be at least three times the…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A344",
"area": "Why topics (pass 2)",
"claim": "ospf: hello/dead 10/40 s; LSA types 1/2/3/5/7.",
"targets": [
[
"why",
"ospf"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc2328.txt",
"quote": "…nds on the interface. Advertised in Hello packets sent out this interface. RouterDeadInterval The number of seconds before the router's neighbors will declare it down, when they stop hearing the router's Hello Packets. Advertised in Hello pack…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A345",
"area": "Why topics (pass 2)",
"claim": "eigrp: \"now an informational RFC but effectively Cisco-only\".",
"targets": [
[
"why",
"eigrp"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc7868.txt",
"quote": "…f 5728** Independent Submission D. Savage Request for Comments: 7868 J. Ng Category: Informational S. Moore ISSN: 2070-1721 Cisco Systems D. Slice, Cumulus Networks, P. Paluch, University of Zilina, R. White, LinkedIn, May 2016 Cisco's Enhanced Int…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A346",
"area": "Why topics (pass 2)",
"claim": "bgp: per-leaf ASNs with eBGP (RFC 7938); default hold time 180 s.",
"targets": [
[
"why",
"bgp"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc7938.txt",
"quote": "…2 5. Routing Protocol Design . . . . . . . . . . . . . . . . . . . 13 5.1. Choosing EBGP as the Routing Protocol . . . . . . . . . . 13 5.2. EBGP Configuration for Clos Topology . . . . . . . . . . 15 5.2.1. EBGP Configuration Guidelines and Example ASN Scheme 1…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A347",
"area": "Why topics (pass 2)",
"claim": "vxlan: VXLAN adds 50 bytes → underlay MTU ≥ 1550.",
"targets": [
[
"why",
"vxlan"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/dcn/nx-os/nexus9000/102x/configuration/vxlan/cisco-nexus-9000-series-nx-os-vxlan-configuration-guide-release-102x/m-configuring-vxlan.html",
"quote": "…nts: - MTU Size in the Transport Network: Due to MAC-to-UDP encapsulation, VXLAN adds a 50-byte overhead to frames. The transport network’s MTU must be increased by 50 bytes to support this. For overlays using a 1500-byte MTU, configure the transport net…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A348",
"area": "Why topics (pass 2)",
"claim": "qos: LLQ with a policer caps EF.",
"targets": [
[
"why",
"qos"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/voice_ip_comm/cust_contact/contact_center/crs/express_11_5/design/guide/uccx_b_soldg-for-unified-ccx/uccx_b_soldg-for-unified-ccx_chapter_0111.pdf",
"quote": "…Rate (CAR). • End-to-end queuing mechanisms, such as Low Latency Queuing (LLQ). Because voice is susceptible to increased latency and jitter on low-speed links, Link Fragmentation and Interleaving (LFI) can also be used to redu…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A349",
"area": "Why topics (pass 2)",
"claim": "ipsec: route-based VTIs scale better; clamp MSS 1360.",
"targets": [
[
"why",
"ipsec"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/routers/ios/config/17-x/sec-vpn/b-security-vpn/m_sec-conn-dmvpn-dmvpn-0.html",
"quote": "…4** | ip tcp adjust-mss *max-segment-size* Example: ``` Router(config-if)# ip tcp adjust-mss 1360 ``` | Adjusts the maximum segment size (MSS) value of TCP packets going through a router.<br> The *max-segment-size* argument specifies the maximum s…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A350",
"area": "Why topics (pass 2)",
"claim": "dhcp: protect with DHCP snooping; relay per gateway; option 82.",
"targets": [
[
"why",
"dhcp"
]
],
"url": "https://www.rfc-editor.org/rfc/rfc3046.txt",
"quote": "…or Comments: 3046 Motorola BCS Category: Standards Track January 2001 DHCP Relay Agent Information Option Status of this Memo This document specifies an Internet standards track protocol for the Internet community, and requests discussion and suggestions…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A351",
"area": "Why topics (pass 2)",
"claim": "floating-static: pair with IP SLA (Cisco) / RPM (Junos) tracking.",
"targets": [
[
"why",
"floating-static"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/16-9/configuration_guide/ip/b_169_ip_9300_cg/configuring_enhanced_object_tracking.html",
"quote": "…*milliseconds* 6. frequency*seconds* 7. threshold*milliseconds* 8. exit 9. ip sla schedule *operation-number*[life {forever|*seconds*}]start-time*time*|pending|now|after*time*]ageout*seconds*][recurring] 10. track *object-number*rtr *operat…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A352",
"area": "Why topics (pass 2)",
"claim": "ecmp: per-flow hashing; resilient hashing limits reshuffles.",
"targets": [
[
"why",
"ecmp"
]
],
"url": "",
"quote": "Not checked against a vendor page.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Cite a vendor ECMP/resilient hashing page.",
"owner": "learn"
},
{
"id": "A353",
"area": "Why topics (pass 2)",
"claim": "nat: per-egress NAT keeps return traffic on the owning provider.",
"targets": [
[
"why",
"nat"
]
],
"url": "",
"quote": "Follows from NAT translation to the egress interface address (Cisco route-map NAT examples, row above).",
"tier": "secondary",
"verdict": "unverified",
"fix": "(Auto-downgraded: no verbatim evidence on the saved pages.)"
},
{
"id": "A354",
"area": "Why topics (pass 2)",
"claim": "dns: low TTLs before migrations; redundant resolvers.",
"targets": [
[
"why",
"dns"
]
],
"url": "",
"quote": "Not checked.",
"tier": "secondary",
"verdict": "unverified"
},
{
"id": "A355",
"area": "Show-command formats — Cisco IOS / IOS-XE",
"claim": "`show version` (C8300): \"Cisco IOS XE Software, Version 17.12.04\", image, uptime, last reload reason.",
"targets": [],
"url": "",
"quote": "The opened C8300 module guide did not include show version output.",
"tier": "secondary",
"verdict": "unverified",
"fix": "Cite a C8300 show version example.",
"owner": "learn"
},
{
"id": "A356",
"area": "Show-command formats — Cisco IOS / IOS-XE",
"claim": "`show ip interface brief` columns Interface / IP-Address / OK? / Method / Status / Protocol.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/cloud-systems-management/network-automation-and-management/terminal-services-gateways/sw-config/tg1100swcfg-xe-17-2-book/m_initconfig_tg.html",
"quote": "…| --- | --- | Example: ``` Current interface summary Interface IP-Address OK? Method Status Protocol GigabitEthernet0/0/0 unassigned YES NVRAM administratively down down GigabitEthernet0/1/0 10.10.10.12 YES DHCP up up GigabitEthernet0/2/0 un…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A357",
"area": "Show-command formats — Cisco IOS / IOS-XE",
"claim": "`show interfaces status` (C9300): Port / Name / Status / Vlan / Duplex / Speed / Type with a-full / a-1000.",
"targets": [],
"url": "https://community.cisco.com/t5/other-network-architecture-subjects/spanning-tree-bpdu-guard/td-p/684000",
"quote": "…nt f0/11 status Port Name Status Vlan Duplex Speed Type Fa0/11 connected 1 a-full a-100 10/100BaseTX SW1-3550#show run int f0/11 Building configuration... Current configuration : 69 bytes ! interface FastEthernet0/11 switchport mode dynamic desirable…",
"tier": "secondary",
"verdict": "verified",
"fixed": "Re-dumped: C9300 prints a-1000 (was a-1G). tests/cli-v49-truth2.test.ts (15/15 pass)",
"owner": "cli"
},
{
"id": "A358",
"area": "Show-command formats — Cisco IOS / IOS-XE",
"claim": "`show ip route` code legend incl. \"m - OMP, n - NAT, Ni - NAT inside, No - NAT outside, Nd - NAT DIA\" (IOS-XE 17).",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/routers/ncs5xx/ncs520/configuration/guide/iproute/17-1-1/b-ipv4-routing-xe-17-1-1-ncs520/m-ipv4-routing-ncs520.html",
"quote": "…e 2 E1 - OSPF external type 1, E2 - OSPF external type 2, m - OMP n - NAT, Ni - NAT inside, No - NAT outside, Nd - NAT DIA i - IS-IS, su - IS-IS summary, L1 - IS-IS level-1, L2 - IS-IS level-2 ia - IS-IS inter area, * - candidate default, U - per-user static route H - NHR…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A359",
"area": "Show-command formats — Cisco IOS / IOS-XE",
"claim": "`show ip arp`: Protocol / Address / Age (min) / Hardware Addr / Type / Interface.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipaddr_arp/configuration/15-s/arp-15-s-book/Configuring-Address-Resolution-Protocol.html",
"quote": "…of the ARP cache. <br>**Example:** ``` Device# `show arp` Protocol Address Age (min) Hardware Addr Type Interface Internet 10.1.1.1 43 001b.53e1.7201 ARPA GigabitEthernet0/0/6 Internet 10.1.1.2 29 0021.d8ab.0b00 ARPA GigabitEthernet0/…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A360",
"area": "Show-command formats — Cisco IOS / IOS-XE",
"claim": "`show cdp neighbors`: Capability Codes legend and Device ID / Local Intrfce / Holdtme / Capability / Platform / Port ID.",
"targets": [],
"url": "https://www.cisco.com/E-Learning/bulk/public/tac/cim/cib/using_cisco_ios_software/cmdrefs/show_cdp_neighbors.htm",
"quote": "…Source Route Bridge S - Switch, H - Host, I - IGMP, r - Repeater Device ID Local Intrfce Holdtme Capability Platform Port ID device1.cisco.com Eth 0/1 122 T S WS-C2900 2/11 device2.cisco.com Eth 0/1 179 R 4500 Eth 0 device3.cisco.com Eth 0/1 155…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A361",
"area": "Show-command formats — Cisco IOS / IOS-XE",
"claim": "`show etherchannel summary`: flags legend, \"Number of channel-groups in use\", Group / Port-channel / Protocol / Ports.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/routers/sdwan/26x-later/interfaces/interfaces-configuration-guide/ether-channels/monitor-configured-etherchannel-using-cli.html",
"quote": "…u - unsuitable for bundling w - waiting to be aggregated d - default port Number of channel-groups in use: 1 Number of aggregators: 1 Group Port-channel Protocol Ports ------+-------------+-----------+----------------------------------------------- 1 Po1(…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A362",
"area": "Show-command formats — Cisco IOS / IOS-XE",
"claim": "`show spanning-tree`: \"Spanning tree enabled protocol rstp\" in Rapid-PVST mode.",
"targets": [],
"url": "https://community.cisco.com/kxiwq67737/attachments/kxiwq67737/6016-discussions-lan-switching-routing/122002/1/11650-spanning_tree_output.txt",
"quote": "…t) **viewing lines [0 - 336] of 336** SF-2950-01#sh spanning-tree VLAN0001 Spanning tree enabled protocol rstp Root ID Priority 32769 Address 0015.fa7f.ffc0 Cost 8 Port 26 (GigabitEthernet0/2) Hello Time 2 sec Max Age 20 sec Forward Delay 15 sec Bridge ID Prio…",
"tier": "secondary",
"verdict": "verified"
},
{
"id": "A363",
"area": "Show-command formats — Cisco IOS / IOS-XE",
"claim": "`show standby`: \"Hello time 3 sec, hold time 10 sec\", virtual MAC 0000.0c07.acXX.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/ios/ipapp/command/reference/iap_s4.pdf",
"quote": "…ress is unknown Local virtual MAC address is 0000 .0c9f .f001 (v2 default) Hello time 3 sec, hold time 10 sec Next hello sent in 1 .804 secs Preemption enabled Active router is unknown Standby router is unknown Priority 20 (configured 20) Group name is \"hsrp-…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A364",
"area": "Show-command formats — Cisco IOS / IOS-XE",
"claim": "`show ip ospf neighbor`: Neighbor ID / Pri / State / Dead Time / Address / Interface.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/support/docs/ip/open-shortest-path-first-ospf/13684-12.html",
"quote": "…mand output for each router is: > ``` > router-6#show ip ospf neighbor > > Neighbor ID Pri State Dead Time Address Interface > 172.16.7.11 1 EXCHANGE/ - 00:00:36 172.16.7.11 Serial2.7 > router-6# > > router-7#show ip ospf neighbor > > Neighbor ID…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A365",
"area": "Show-command formats — Cisco IOS / IOS-XE",
"claim": "`show ip bgp summary`: router identifier line, Neighbor V AS MsgRcvd MsgSent TblVer InQ OutQ Up/Down State/PfxRcd.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/iproute_bgp/command/iproute_bgp-xe-3se-3850-cr-book/iproute_bgp-xe-3se-3850-cr-book_chapter_0100.html",
"quote": "…can interval 15 secs Neighbor V AS MsgRcvd MsgSent TblVer InQ OutQ Up/Down State/PfxRcd 10.100.1.1 4 200 26 22 199 0 0 00:14:23 23 10.200.1.1 4 300 21 51 199 0 0 00:13:40 0 ``` The table below describes the significant fields shown in th…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A366",
"area": "Show-command formats — Cisco IOS / IOS-XE",
"claim": "`show crypto isakmp sa`: dst / src / state / conn-id / status (QM_IDLE).",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/routers/ios/config/17-x/sec-vpn/b-security-vpn/m_sec-conn-dmvpn-dmvpn-0.html",
"quote": "…ow crypto isakmp sa` dst src state conn-id slot 172.17.63.19 172.16.175.76 QM_IDLE 2 0 172.17.63.19 172.17.63.20 QM_IDLE 1 0 172.16.175.75 172.17.63.19 QM_IDLE 3 0 ``` | | **Step 11** | show crypto map <br> This command displays the…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A367",
"area": "Show-command formats — Cisco IOS / IOS-XE",
"claim": "`show power inline`: Available/Used/Remaining, per-port Admin/Oper/Power/Device/Class/Max — CP-8841 class 2 at 6.3 W.",
"targets": [],
"url": "https://community.cisco.com/kxiwq67737/attachments/kxiwq67737/5931-discussions-network-management/139982/1/show%20power%20inline.txt",
"quote": "…off 0.0 n/a n/a 30.0 Gi1/0/3 auto off 0.0 n/a n/a 30.0 Gi1/0/4 auto on 6.3 IP Phone 8841 2 30.0 Gi1/0/5 auto off 0.0 n/a n/a 30.0 Gi1/0/6 auto on 6.3 IP Phone 8841 2 30.0 Gi1/0/7 auto off 0.0 n/a n/a 30.0 Gi1/0/8 auto on 6.3 IP Phone 8841 2 30.0…",
"tier": "secondary",
"verdict": "verified"
},
{
"id": "A368",
"area": "Show-command formats — Cisco IOS / IOS-XE",
"claim": "`show interfaces Gi1/0/1` (C9300): \"is up, line protocol is up (connected)\", Hardware is Gigabit Ethernet, MTU/BW/DLY.",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/dcn/nx-os/nexus9000/106x/configuration/troubleshooting/cisco-nexus-9000-series-nx-os-troubleshooting-guide-106x/m-troubleshooting-ports.html",
"quote": "…re is 10/100/1000 Ethernet, address is 0019.076c.4dd8 (bia 0019.076c.4dd8) MTU 1500 bytes, BW 1000000 Kbit, DLY 10 usec, reliability 255/255, txload 1/255, rxload 1/255 Encapsulation ARPA auto-duplex, auto-speed Beacon is turned off Auto-Negotiation is turned on Input…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A369",
"area": "Show-command formats — Arista EOS",
"claim": "`show interfaces Ethernet1` printed in IOS layout (\"Hardware is Gigabit Ethernet\", \"BW … Kbit/sec, DLY 10 usec\", Encapsulation ARPA, keepalive).",
"targets": [],
"url": "",
"quote": "EOS prints \"Ethernet1 is up, line protocol is up (connected)\", \"Hardware is Ethernet, address is …\", \"Ethernet MTU 9214 bytes, BW 10000000 kbit\", \"Full-duplex, 10Gb/s, auto negotiation: off\" and \"Up N days\" — no DLY/ARPA/keepalive lines (EOS user manual, Ethernet interfaces chapter; the opened TOI tag page did not carry an example).",
"tier": "secondary",
"verdict": "verified",
"fixed": "Re-dumped headless (planned board): EOS `show interfaces Ethernet1` prints \"is up, line protocol is up (connected) / Hardware is Ethernet, address is … / IP MTU 1500 bytes, BW 1000000 kbit / Full-duplex, 1Gb/s, auto negotiation: off / Up 07 hours …\" — no DLY/ARPA/keepalive; bare and stateless views too. tests/cli-v49-truth2.test.ts (15/15 pass). Exact EOS wording still worth one cEOS comparison.",
"owner": "cli"
},
{
"id": "A370",
"area": "Show-command formats — Arista EOS",
"claim": "`show ip arp` printed in IOS layout (Protocol / Age (min) / Type ARPA).",
"targets": [],
"url": "https://arista.my.site.com/AristaCommunity/s/article/Tracing-Packets-to-Build-Troubleshooting-Diagrams?nocache=https%3A%2F%2Farista.my.site.com%2FAristaCommunity%2Fs%2Farticle%2FTracing-Packets-to-Build-Troubleshooting-Diagrams",
"quote": "…gateway of the source and resolve ARP to discover the host MAC ``` switch#show ip arp 10.0.2.2 Address Age (sec) Hardware Addr Interface 10.0.2.2 0:00:25 00ac.00ac.27e4 Vlan2, Ethernet2 ``` ``` ``` - Should the client be attached to another downstream L2 device, follow the client's MAC…",
"tier": "secondary",
"verdict": "verified",
"fixed": "Headless re-dump: EOS `show ip arp` header \"Address  Age (sec)  Hardware Addr  Interface\"; SVI entries name the learned port. tests/cli-v49-truth2.test.ts (13/13 pass)",
"owner": "cli"
},
{
"id": "A371",
"area": "Show-command formats — Arista EOS",
"claim": "`show mac address-table` has no Moves / Last Move columns.",
"targets": [],
"url": "https://www.arista.com/en/support/advisories-notices/security-advisory/19917-security-advisory-0103",
"quote": "…s Table ------------------------------------------------------------------ Vlan Mac Address Type Ports Moves Last Move ---- ----------- ---- ----- ----- --------- 2500 xxxx.xxxx.xxxx DYNAMIC Et2/1 1 0:00:13 ago Total Mac Addresses for this criterion: 1 AND switch>show…",
"tier": "primary",
"verdict": "verified",
"fixed": "Headless re-dump: EOS mac table has Moves / Last Move columns (\"1  0:05:32 ago\"). tests/cli-v49-truth2.test.ts (13/13 pass)",
"owner": "cli"
},
{
"id": "A372",
"area": "Show-command formats — Arista EOS",
"claim": "`show interfaces status`: columns lack Flags / Encapsulation; a 25GBASE-SR optic shows a-1G.",
"targets": [],
"url": "https://www.arista.com/en/qsg-7200s-series/7200s-series-interface-configuration-and-behavior",
"quote": "show interfaces status Port Name Status Vlan Duplex SpeedType Flags Encapsulation Et1/1 connectedrouted full 10G10GBASE-T",
"tier": "primary",
"verdict": "verified",
"fixed": "Re-ran tools/repro_a372.ts (dual-isp-campus/arista D-SW1, show interfaces status, no runtime): Ethernet1/2 \"a-full a-1G 1000BASE-T\", Ethernet3 \"a-full a-10G 10GBASE-T\" — copper SFP modules (T1G/T10G) now named per vendor (EOS 1000BASE-T/10GBASE-T, AOS-CX SFP1GbT); named 25GBASE-SR modules cannot link at 1G (net-v49-truth); generic SR/LR names the standard it runs; Flags/Encapsulation header aligned.",
"owner": "cli"
},
{
"id": "A373",
"area": "Show-command formats — Arista EOS",
"claim": "`show spanning-tree`: \"VLAN0010 … Spanning tree enabled protocol ieee\".",
"targets": [],
"url": "https://www.arista.com/en/um-eos/eos-spanning-tree-protocol",
"quote": "…displays RST instance information. ``` switch(config)# show spanning-tree MST0 Spanning tree enabled protocol rstp <---RSTP mode indicatorRoot ID Priority 32768 Address 001c.730c.1867 This bridge is the root Bridge ID Priority 32768 (priority 32768 sys-id-ext 0) A…",
"tier": "primary",
"verdict": "verified",
"fixed": "Headless re-dump: EOS default prints \"MST0 / Spanning tree enabled protocol mstp\"; rapid-pvst prints \"protocol rapid-pvst\"; no \"ieee\". tests/cli-v49-truth2.test.ts (13/13 pass)",
"owner": "cli"
},
{
"id": "A374",
"area": "Show-command formats — Arista EOS",
"claim": "`show vrrp brief` shows Ver 3 by default.",
"targets": [],
"url": "",
"quote": "EOS default VRRP version not confirmed on an opened page (the VRRP chapter was opened for syntax only).",
"tier": "secondary",
"verdict": "unverified",
"fix": "Check the default (`vrrp N ipv4 version 2|3`).",
"owner": "cli"
},
{
"id": "A375",
"area": "Show-command formats — Arista EOS",
"claim": "`show ip route` header \"VRF: default\" + EOS code legend.",
"targets": [],
"url": "",
"quote": "Not compared against an EOS example.",
"tier": "secondary",
"verdict": "unverified"
},
{
"id": "A376",
"area": "Show-command formats — Cisco NX-OS",
"claim": "`show interface Ethernet1/1`: \"is up, line protocol is up\", \"Hardware is Hundred Gigabit Ethernet\", \"BW 100000000 Kbit/sec\".",
"targets": [],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/datacenter/nexus9000/sw/7-x/nxdb/configuration/guide/b_Configuring_NXDB_for_Nexus_9000_and_Communicating_with_NSXv_Controllers/b_Configuring_NXDB_for_Nexus_9000_and_Communicating_with_NSXv_Controllers_appendix_01001.html",
"quote": "admin state is down, Dedicated Interface Hardware: 1000/10000 Ethernet, address: f8c2.8823.2d90 (bia f8c2.8823.2d90) MTU 1500 bytes, BW 10000000 Kbit, DLY 10 usec reliability 255/255, txload 1/255, rxload 1/255 Encapsulation ARPA, medium is broadcast",
"tier": "primary",
"verdict": "verified",
"fixed": "Re-dumped headless (dc-evpn, N9K-C9336C-FX2, `show interface Ethernet1/1`): \"Ethernet1/1 is up / admin state is up, Dedicated Interface / Hardware: 40000/100000 Ethernet, address: … / Internet Address is … / MTU 1500 bytes, BW 100000000 Kbit , DLY 10 usec / Encapsulation ARPA, medium is broadcast / Port mode is routed\" — Nexus 9000 layout, confirmed by Cisco's Nexus 9000 NXDB guide show-command appendix (\"admin state is down, Dedicated Interface Hardware: 1000/10000 Ethernet, address: … MTU 1500 bytes, BW 10000000 Kbit, DLY 10 usec … Encapsulation ARPA, medium is broadcast\"). Note: the speed list after \"Hardware:\" is the port's capability set and varies by model (a real N9K 100G port prints e.g. \"1000/10000/25000/40000/50000/100000\"); \"40000/100000\" appears in Cisco's NX-OS FEC example. Refined (cli): the \"Hardware:\" list is now the port capability set — a 100G port prints \"1000/10000/25000/40000/50000/100000\", as in a real N9K capture.",
"owner": "cli"
},
{
"id": "A377",
"area": "Show-command formats — Cisco NX-OS",
"claim": "`show ip interface brief`: IP Interface Status for VRF \"default\"(1), protocol-up/link-up/admin-up.",
"targets": [],
"url": "http://cisco.com/c/en/us/td/docs/dcn/whitepapers/cisco-nexus-one-deployment-guide-aci-nxos.pdf",
"quote": "…to 2 hops away <SNIP> aci-bgw1# show ip interface loopback 3 vrf overlay-1 IP Interface Status for VRF \"overlay-1\" lo3, Interface status: protocol-up/link-up/admin-up, iod: 118, mode: vxlan-evpn-rtep IP address: 105.105.105.105, IP subnet: 105.105.105.…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A378",
"area": "Show-command formats — Cisco NX-OS",
"claim": "`show ip route`: VRF header, \"'*' denotes best ucast next-hop\", ubest/mbest lines.",
"targets": [],
"url": "https://community.cisco.com/kxiwq67737/attachments/kxiwq67737/6016-discussions-lan-switching-routing/387236/1/iproute-ospfneighbor-svi3shutdown-nexus02.txt",
"quote": "…x/y]' denotes [preference/metric] '%' in via output denotes VRF 0.0.0.0/0, ubest/mbest: 1/0 *via 192.168.8.9, [1/0], 21w4d, static 10.0.0.0/23, ubest/mbest: 1/0 *via 192.168.0.9, Vlan2, [110/60], 2d03h, ospf-100, inter 10.10.15.0/24, ubest/m…",
"tier": "secondary",
"verdict": "verified"
},
{
"id": "A379",
"area": "Show-command formats — Cisco NX-OS",
"claim": "`show feature`: Feature Name / Instance / State.",
"targets": [],
"url": "",
"quote": "The opened NX-OS page documents the feature command, not show feature output.",
"tier": "secondary",
"verdict": "unverified"
},
{
"id": "A380",
"area": "Show-command formats — Cisco NX-OS",
"claim": "`show spanning-tree` on a routed leaf: \"No spanning tree instance exists.\"",
"targets": [],
"url": "",
"quote": "Not compared.",
"tier": "secondary",
"verdict": "unverified"
},
{
"id": "A381",
"area": "Show-command formats — Junos",
"claim": "`show interfaces terse`: Interface / Admin / Link / Proto / Local / Remote.",
"targets": [],
"url": "http://www.juniper.net:80/documentation/us/en/software/junos/cli-reference/topics/ref/command/show-interfaces-terse.html",
"quote": "…tent_copy* *zoom_out_map* ``` user@host> `show interfaces terse` Interface Admin Link Proto Local Remote t1-0/1/0:0 up up t1-0/1/0:0.0 up up inet 192.168.220.18/30 t1-0/1/0:1 up up t1-0/1/0:2 up up t1-0/1/0:3 up up at-1/0/0 up up at-1/0/1 up up dsc up up…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A382",
"area": "Show-command formats — Junos",
"claim": "`show lacp interfaces`: Role Exp Def Dist Col Syn Aggr Timeout Activity; Receive/Transmit/Mux State.",
"targets": [],
"url": "https://www.juniper.net/documentation/en_US/junos9.1/topics/task/verification/aggregated-ethernet-interfaces-plus-lacp-status.pdf",
"quote": "…0/1/0 Aggregated interface: ae0 LACP state: Role Exp Def Dist Col Syn Aggr Timeout Activity xe-0/1/0 Actor No Yes No No No Yes Fast Active xe-0/1/0 Partner No Yes No No No Yes Fast Passive LACP protocol: Receive State Transmit State Mux Stat…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A383",
"area": "Show-command formats — Junos",
"claim": "`show vlans` (ELS): Routing instance / VLAN name / Tag / Interfaces with default-switch.",
"targets": [],
"url": "https://networkingdocs.hpe.com/documentation/en_US/junos13.2/topics/example/bridging-ex-series-basic-els.html",
"quote": "…ed on the switch. #### Action List all VLANs configured on the switch: ``` Routing instance VLAN name Tag Interfaces default-switch employee-vlan 10 ge-0/0/0.0 ge-0/0/1.0 ge-0/0/2.0 ge-0/0/3.0 ge-0/0/4.0 ge-0/0/5.0 [5264905656695330540] Example: Setting Up Basic Bridging and a VLAN for an EX Serie…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A384",
"area": "Show-command formats — Junos",
"claim": "`show route`: \"inet.0: N destinations, N routes (N active, 0 holddown, 0 hidden)\" and \"*[Static/5]\".",
"targets": [],
"url": "http://www.juniper.net:80/documentation/us/en/software/junos/cli-reference/topics/ref/command/show-route.html",
"quote": "…able-name* | Name of the routing table (for example, inet.0). | | *number* destinations | Number of destinations for which there are routes in the routing table. | | *number* routes | Number of routes in the routing table and total numbe…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A385",
"area": "Show-command formats — Junos",
"claim": "`show chassis hardware`: PIC 0 description \"48 × RJ45 10M/100M/1G 802.3bt-t3 — access\".",
"targets": [],
"url": "",
"quote": "No ELS show chassis hardware example opened.",
"tier": "secondary",
"verdict": "verified",
"fixed": "Headless re-dump: PIC 0 \"48x 10/100/1000 Base-T\" (terse, Juniper style). tests/cli-v49-truth2.test.ts (13/13 pass)",
"owner": "cli"
},
{
"id": "A386",
"area": "Show-command formats — Junos",
"claim": "`show ethernet-switching table`: MAC flags legend and \"Ethernet switching table : N entries, N learned\".",
"targets": [],
"url": "",
"quote": "Not compared against an ELS example.",
"tier": "secondary",
"verdict": "unverified"
},
{
"id": "A387",
"area": "Show-command formats — AOS-CX, PAN-OS, FortiOS",
"claim": "AOS-CX `show interface brief`: Port / Native VLAN / Mode / Type / Enabled / Status / Reason / Speed (Mb/s) / Description.",
"targets": [],
"url": "https://arubanetworking.hpe.com/techdocs/AOS-CX/10.14/HTML/fundamentals_6200/Content/Chp_IfaceCfg/Iface_cmds/sho-int-10.htm",
"quote": "…les Showing information when interface 1/1/1 is configured: MDI mode: MDIX VLAN Mode: native-untagged Native VLAN: 1 Allowed VLAN List: all Rate collection interval: 300 seconds Rates RX TX Total (RX+TX) ------------- -------------------- -------------------- ------…",
"tier": "primary",
"verdict": "unverified",
"fix": "Only the per-interface (non-brief) output was on the opened page. Separately: the lab shows an SFP28SR port at 1000 Mb/s (engine issue, see the EOS row).",
"owner": "cli"
},
{
"id": "A388",
"area": "Show-command formats — AOS-CX, PAN-OS, FortiOS",
"claim": "AOS-CX `show vlan`: DEFAULT_VLAN_1, Status / Reason / Type / Interfaces.",
"targets": [],
"url": "https://arubanetworking.hpe.com/techdocs/AOS-CX/10.16/HTML/l2_bridging_8400/Content/Chp_vlans/vla-sce.htm",
"quote": "…------------------------------------------------------------------------ 1 DEFAULT_VLAN_1 down no_member_port default 4 VLAN4 up ok static lag1 6 VLAN6 up ok static lag3 17 VLAN17 up ok static lag3 25 VLAN25 up ok static lag1 100 VLAN100 u…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A389",
"area": "Show-command formats — AOS-CX, PAN-OS, FortiOS",
"claim": "AOS-CX `show vrrp brief` prints the state as MASTER.",
"targets": [],
"url": "https://arubanetworking.hpe.com/techdocs/AOS-CX/10.13/HTML/ip_route_8400/Content/Chp_VRRP/VRRP_cmds/sho-vrr-10.htm",
"quote": "Address-Family IPv4 State is ACTIVE",
"tier": "primary",
"verdict": "verified",
"fixed": "Headless re-dump: AOS-CX VRRP state prints ACTIVE. tests/cli-v49-truth2.test.ts (13/13 pass)",
"owner": "cli"
},
{
"id": "A390",
"area": "Show-command formats — AOS-CX, PAN-OS, FortiOS",
"claim": "AOS-CX `show lacp aggregates` heartbeat rate default slow.",
"targets": [],
"url": "https://arubanetworking.hpe.com/techdocs/AOS-CX/10.16/PDF/link_aggregation.pdf",
"quote": "…if)# lacp rate fast ##### Resetting the LACP heartbeat request time to the default, which is slow: switch(config)# interface lag 1 switch(config-lag-if)# no lacp rate ##### Another way to set the LACP heartbeat request time to the default, which i…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A391",
"area": "Show-command formats — AOS-CX, PAN-OS, FortiOS",
"claim": "PAN-OS `show routing route`: flags legend (A:active, ?:loose, C:connect …) and \"VIRTUAL ROUTER: default (id 1)\".",
"targets": [],
"url": "https://knowledgebase.paloaltonetworks.com/KCSArticleDetail?id=kA10g000000CluICAS",
"quote": "…spf intra-area, Oo:ospf inter-area, O1:ospf ext-type-1, O2:ospf ext-type-2 VIRTUAL ROUTER: default (id 1) ========== destination nexthop metric flags age interface next-AS ... 10.175.0.0/16 10.175.59.1 10 **A** S ethernet1/2 10.175.0.0/16 192.168.200.99 ?…",
"tier": "primary",
"verdict": "verified"
},
{
"id": "A392",
"area": "Show-command formats — AOS-CX, PAN-OS, FortiOS",
"claim": "PAN-OS `show high-availability state` throws \"ERR TypeError: Cannot read properties of undefined\".",
"targets": [],
"url": "",
"quote": "Reproduced headless: the lab handler throws instead of printing the HA state.",
"tier": "secondary",
"verdict": "verified",
"fixed": "Headless re-dump: prints \"Group 1: Mode: Active-Passive / Local Information / State …\" instead of throwing. tests/cli-v49-truth2.test.ts (13/13 pass)",
"owner": "cli"
},
{
"id": "A393",
"area": "Show-command formats — AOS-CX, PAN-OS, FortiOS",
"claim": "FortiOS `get system status`: Version / Serial-Number / Operation Mode: NAT / Current virtual domain.",
"targets": [],
"url": "https://community.fortinet.com/fortigate-3/technical-tip-explaining-get-system-status-command-output-154964",
"quote": "…Device hostname. Private Encryption: Disable <- Device encryption status. Operation Mode: NAT <- Device mode (NAT/Transparent). Current virtual domain: root <- Device root VDOM status. Max number of virtual domains: 10 <- Device max VDOMs avai…",
"tier": "secondary",
"verdict": "verified"
},
{
"id": "A394",
"area": "Show-command formats — AOS-CX, PAN-OS, FortiOS",
"claim": "FortiOS `get router info routing-table all` code legend.",
"targets": [],
"url": "",
"quote": "Not compared.",
"tier": "secondary",
"verdict": "unverified"
},
{
"id": "A395",
"area": "Show-command formats — Cisco IOS / IOS-XE (QA P2)",
"claim": "`show mpls forwarding-table` on a PE prints every per-prefix VPN label — including CE-learned VRF prefixes — as \"Pop Label  <prefix>[V]  aggregate/<VRF>\".",
"targets": [
[
"file",
"src/net/topology.ts:1181"
],
[
"file",
"src/cli/deep45vrf.ts:111"
]
],
"url": "https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9400/software/release/16-8/command_reference/b_168_9400_cr/b_168_9400_cr_chapter_01010.pdf",
"quote": "…interface 17 Pop label 10.10.0.0/32 0 Et2/0 10.10.0.1 18 Pop label 10.10.10.0/24 0 Et2/0 10.10.0.1 19 Aggregate 10.10.20.0/24[V] 0 20 Pop label 10.10.200.1/32[V] 0 Et2/1 10.10.10.1 21 Aggregate 10.10.1.1/32[V] 0 22 0 192.168.101.101/32[V] \\\\ 0 Et2/1 192.168.101.101 23 0 192.168.101.100/32\\[V\\] \\\\ 0 Et2/1 192.168.101.100 | 25 0 192.168.102.125/32[V] 0 Et2/1 192.168.102.125 !outlabel | | | --- | --- | | value 0 | | | The table b… … 27 No Label 10.0.0.1/32[V] 0 AT1/1/0.1 point2point",
"tier": "primary",
"verdict": "verified",
"fixed": "Re-verified end to end on the v45 L3VPN lab (engine LFIB → IOS CLI, pe2 `show mpls forwarding-table`): CE-learned VRF prefixes print \"20000 No Label 10.2.2.0/24[V] 0 Gi0/0/1 172.16.2.2\"; connected VRF prefixes print \"20001 Aggregate 172.16.2.0/30[V] 0\"; transport labels keep \"Pop Label\" (PHP). Matches the Cisco show mpls forwarding-table reference. net-v49-truth + cli-v49-qa pass in pilot and rel49 (20/20 each); ping across the VPN still succeeds.",
"owner": "engine"
}
];
export type AuditClaim={id:string;area:string;claim:string;targets:['handbook'|'why'|'message'|'file',string][];url:string;quote:string;tier:'primary'|'secondary';verdict:'verified'|'simplified'|'wrong'|'unverified';fixed?:string;fix?:string;owner?:string;pending?:boolean;split?:Record<string,'verified'|'simplified'>};
