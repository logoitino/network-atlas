# Network Atlas v49 — truth report

Built 2026-12-09 from `audit.json` (AUDIT-1 + AUDIT-2) and the pilot working tree (base `f404e26` plus the v49 corrections). The method is in METHOD.md.

**Verdicts:**
- **V:** verified against an opened source, with verbatim text.
- **S:** simplified.
- **W:** wrong.
- **N:** not verifiable yet.

A claim corrected in v49 and re-verified in the working tree counts as V here. Its original verdict is kept in `audit.json` (`status: "fixed"`).

## Headline

- **395 claims audited** (A001–A395). Current: **V 349 · S 0 · W 0 · N 46** (88 % verified).
- **Recounted 2026-12-10 from `src/learn/citations.data.ts`** (the data the app badges from; `tests/docs-planner-ui.test.ts` keeps this headline in step). Since the first build of this report, A314, A315 and A332 are N in the data (each had only a secondary source: a reproduced NEC table, a supplier plug chart, a consumer blog), and A395 (QA P2, verified) was added.
- **86 corrections landed in v49 and re-verified.** They split by owner as: cli 34, learn 19, hardware 14, engine 11, planner 8.
- **No wrong claims open.** All 24 W rows from both passes are fixed and re-verified.
- **Truth gate (`tests/truth.test.ts`): green.** 20 of 20 truth tests pass. In the full suite, 1,679 of 1,684 tests pass; the 5 that failed are timing tests, and all of them pass on a rerun of their files (36 of 36).

## Counts by area (current verdicts)

| Area | V | S | W | N | Total |
|---|---|---|---|---|---|
| How-to commands | 86 | 0 | 0 | 9 | 95 |
| Routing (BGP/OSPF/MPLS/VPN) | 45 | 0 | 0 | 6 | 51 |
| Show-command formats | 33 | 0 | 0 | 8 | 41 |
| Terminal intents & equivalents | 32 | 0 | 0 | 5 | 37 |
| Why topics | 27 | 0 | 0 | 4 | 31 |
| Planner rules | 20 | 0 | 0 | 7 | 27 |
| Handbook numbers | 24 | 0 | 0 | 0 | 24 |
| FHRP (HSRP/VRRP/VARP) | 19 | 0 | 0 | 0 | 19 |
| Hardware LEDs | 15 | 0 | 0 | 1 | 16 |
| NAC / 802.1X | 13 | 0 | 0 | 1 | 14 |
| Optics & cabling | 13 | 0 | 0 | 1 | 14 |
| Multicast | 12 | 0 | 0 | 1 | 13 |
| Syslog & messages | 10 | 0 | 0 | 3 | 13 |
| **All** | **349** | **0** | **0** | **46** | **395** |

## Deltas since pass 1

| | Pass 1 (AUDIT-1, 163 claims) | Same 163 claims now | Whole audit now |
|---|---|---|---|
| V | 112 | 148 | 349 |
| S | 18 | 0 | 0 |
| W | 13 | 0 | 0 |
| N | 20 | 15 | 46 |

- **Pass-1 wrong rows:** all 13 are fixed and re-verified.
- **Pass-1 simplified rows:** 18 of 18 are fixed or labelled.
- **Pass-1 unverifiable rows:** 5 of 20 are now resolved.
- **Pass 2 added 231 claims** (A164–A394): the how-to commands for 8 vendors, terminal intents and equivalents, planner rules, the remaining Why topics and the most-used show outputs. QA P2 added A395.
- **Secondary sources:** 8 of the 28 pass-1 secondary verdicts now cite a primary source and 1 partly; 18 remain secondary (paywalled TIA/NEC text, or vendor pages that would not open).

## What remains

### Wrong (open)

None.

### Simplified (open), with in-app label status

None open: every simplified claim from both passes is fixed, or labelled in the app and re-verified.

### Not verifiable yet (open)

| ID | Owner | Claim | Why / next step |
|---|---|---|---|
| A002 | learn | Locally originated paths get weight 32768. | Cite the IOS-XE BGP command reference ("neighbor weight") or confirm in CML. |
| A027 | engine | Arista EOS sends communities by default (no send-community needed). | FLAGGED: the only source found (ipSpace, secondary) implies sending is a "datacenter defaults" behaviour, not the base default. Confirm on cEOS (containerlab) and model per EOS release. |
| A029 | cli | `show ip bgp <prefix>` prints "Best Path Evaluation: Overall best path". | Verify on IOS-XE 17.x CML (`show ip bgp <p> bestpath-reason`); if it needs the keyword, only print it there. |
| A044 | cli | `show mpls forwarding-table` prints "Pop Label" / "No Label". | Confirm on IOS-XE 17.x (older IOS printed "Pop tag"/"Untagged"). |
| A050 | cli | IOS refuses an in-place RD change: `% Do "no rd X" …`. | Confirm in CML. |
| A051 | cli | `vrf forwarding` wipes the interface IP with "% Interface X IP address Y removed due to enabling VRF Z". | Confirm in CML / DevNet sandbox. |
| A063 | cli | EOS: `dot1x mac based authentication`, `dot1x port-control auto`. | Verify against the EOS user manual / cEOS. |
| A078 | cli | IOS warning text when PIM is enabled without `ip multicast-routing`. | Confirm in CML. |
| A108 | cli | %EC-5-SUSPENDED / BUNDLE / UNBUNDLE EtherChannel events. | Verify against the Catalyst system-message guide. |
| A109 | cli | EOS: "%XCVR-4-UNSUPPORTED … errdisabled (xcvr-unsupported)". | Verify on cEOS / Arista docs. Pass 2: three more targeted searches (EOS manual errdisable cause list, TOI tags) found no Arista page naming "xcvr-unsupported"; confirm on cEOS/vEOS with `show interfaces status errdisable |
| A110 | cli | ASA 106015 = TCP without SYN denied; 201011 = connection limit exceeded. | Cite the ASA syslog guide. |
| A147 | hardware | Generic "solid amber port = fault/disabled" for Juniper/Aruba/NVIDIA rows. | Add per-model tables from each HIG. |
| A160 | hardware | PAM4 lanes need RS(544,514) "KP4" FEC; 100G NRZ needs RS(528,514); 25GBASE-CR-S/CR-L FEC rules. | Cite clause numbers per PMD; verify with vendor `show interface fec` on lab gear. |
| A161 | planner | Wi-Fi sized at ~25 clients per AP. | Label as heuristic and link a vendor design guide (e.g. Cisco/Aruba high-density guides). |
| A162 | planner | PoE demand kept ≤ 80 % of the switch budget. | Label as practice. |
| A170 | learn | Local admin: `username admin privilege 15 secret …`. | Cite the IOS-XE security command reference (username … privilege … secret). |
| A179 | learn | DHCP relay: `ip helper-address A` on the gateway SVI. | Cite the IOS-XE DHCP relay configuration guide. |
| A182 | learn | Dual-ISP NAT: `ip nat inside source route-map NAT-PRIMARY interface X overload` with `route-map … match ip address NAT / match interface X`. | Cite Cisco "NAT for dual-homed ISP" doc / confirm in CML. |
| A185 | learn | IPsec profile + VTI: `crypto ipsec profile PROF` / `set transform-set TS` / `set pfs group14`; `tunnel mode ipsec ipv4`, `tunnel protection ipsec prof | The opened Cisco multi-SA VTI doc shows the transform-set but its fetched part did not include set pfs group14 / tunnel mode ipsec ipv4 / tunnel protection; cite the IOS-XE VTI guide. |
| A217 | learn | NX-OS `ip domain-name dc.lab`. | Cite the NX-OS fundamentals guide. |
| A230 | learn | Junos VRRP tracking: `vrrp-group N track interface X priority-cost C`. | Cite the Junos vrrp-group track statement. |
| A241 | learn | AOS-CX `ip route P/L NH distance 250` for the floating default. | Cite the AOS-CX IP routing guide (ip route … distance). |
| A253 | learn | L3 interface + zone + VR: `set network interface ethernet ethernet1/N layer3 ip A`, `set zone Z network layer3 ethernet1/N`, `set network virtual-rout | Cite the PAN-OS CLI quick start (configure interfaces/zones). |
| A255 | learn | Security rule: `set rulebase security rules internal from … to … source any destination any application any service application-default action allow`. | Cite the PAN-OS CLI security-policy example. |
| A270 | learn | SSH intent (AOS-CX): `ssh server vrf default`, `user admin group administrators password plaintext X`. | Cite the AOS-CX security guide. |
| A271 | learn | SSH intent (PAN-OS): `set deviceconfig system service disable-ssh no`. | Confirm in the PAN-OS CLI reference. |
| A275 | learn | DHCP pool intent (NX-OS): "NX-OS has no DHCP server — relay". | Confirm (NX-OS documents DHCP relay/snooping; no server feature). |
| A288 | learn | Syslog intent (PAN-OS): `set shared log-settings syslog SYSLOG server s1 server A`. | Only the path prefix appears on the opened page; confirm the `server <name> server <ip>` leaf. |
| A290 | learn | Junos dhcp-security trusted: `vlans V forwarding-options dhcp-security group G overrides trusted`. | Cite the Junos ELS DHCP snooping example. |
| A302 | — | "Few SSIDs — each costs airtime via beacons". | (Auto-downgraded: no verbatim evidence on the saved pages.) |
| A314 | learn | Conductors: 30 A on 10 AWG, 50/60 A on 6 AWG copper. | Only a reproduced NEC 310.16 table on a control-panel blog (electricalcabinet.net) was found; cite NFPA 70 Table 310.16 or a wire manufacturer (Southwire/Cerrowire) ampacity table. |
| A315 | learn | Receptacles: 208 V 1Φ 30 A L6-30; 208 V 3Φ 30 A L21-30; 415 V 3Φ 30 A L22-30; 50 A CS8365C. | Only a supplier chart (padmountsupply.com) was found; cite a Hubbell or Leviton NEMA configuration chart. |
| A316 | hardware | 415 V 3Φ 60 A uses "IEC 60309 560P9". | IEC 60309 clock position 9h is 120/208 V (North America) and 6h is 230/400–240/415 V; a 415 V pin-and-sleeve is normally 560P6 (red). Confirm with a Hubbell/Mennekes chart and fix to 560P6 if so. |
| A323 | learn | Private addressing 10/8, 172.16/12, 192.168/16 for internal plans. | Cite RFC 1918. |
| A332 | learn | cable-category: Cat6 250 MHz, Cat6A 500 MHz; 10GBASE-T on Cat6 only ~55 m. | The 250/500 MHz figures were only on a consumer blog (eufy.com); cite TIA-568.2-D via Siemon/Fluke. (The ~55 m Cat6 figure is A112.) Shown as "Not yet verified" on the cable-category Why topic. |
| A352 | learn | ecmp: per-flow hashing; resilient hashing limits reshuffles. | Cite a vendor ECMP/resilient hashing page. |
| A353 | — | nat: per-egress NAT keeps return traffic on the owning provider. | (Auto-downgraded: no verbatim evidence on the saved pages.) |
| A354 | — | dns: low TTLs before migrations; redundant resolvers. |  |
| A355 | learn | `show version` (C8300): "Cisco IOS XE Software, Version 17.12.04", image, uptime, last reload reason. | Cite a C8300 show version example. |
| A374 | cli | `show vrrp brief` shows Ver 3 by default. | Check the default (`vrrp N ipv4 version 2\|3`). |
| A375 | — | `show ip route` header "VRF: default" + EOS code legend. |  |
| A379 | — | `show feature`: Feature Name / Instance / State. |  |
| A380 | — | `show spanning-tree` on a routed leaf: "No spanning tree instance exists." |  |
| A386 | — | `show ethernet-switching table`: MAC flags legend and "Ethernet switching table : N entries, N learned". |  |
| A387 | cli | AOS-CX `show interface brief`: Port / Native VLAN / Mode / Type / Enabled / Status / Reason / Speed (Mb/s) / Description. | Only the per-interface (non-brief) output was on the opened page. Separately: the lab shows an SFP28SR port at 1000 Mb/s (engine issue, see the EOS row). |
| A394 | — | FortiOS `get router info routing-table all` code legend. |  |

### Needs lab confirmation (CML / cEOS / N9Kv / a real device)

These rows rest on documentation that could not settle the point, or on a command's absence from a manual, or the doc wording was approximated. One run on the named platform closes each.

| ID | Status | Claim | What to run |
|---|---|---|---|
| A002 | N | Locally originated paths get weight 32768. | Cite the IOS-XE BGP command reference ("neighbor weight") or confirm in CML. |
| A027 | N | Arista EOS sends communities by default (no send-community needed). | FLAGGED: the only source found (ipSpace, secondary) implies sending is a "datacenter defaults" behaviour, not the base default. Confirm on cEOS (containerlab) and model per EOS release. |
| A029 | N | `show ip bgp <prefix>` prints "Best Path Evaluation: Overall best path". | Verify on IOS-XE 17.x CML (`show ip bgp <p> bestpath-reason`); if it needs the keyword, only print it there. |
| A044 | N | `show mpls forwarding-table` prints "Pop Label" / "No Label". | Confirm on IOS-XE 17.x (older IOS printed "Pop tag"/"Untagged"). |
| A050 | N | IOS refuses an in-place RD change: `% Do "no rd X" …`. | Confirm in CML. |
| A051 | N | `vrf forwarding` wipes the interface IP with "% Interface X IP address Y removed due to enabling VRF Z". | Confirm in CML / DevNet sandbox. |
| A063 | N | EOS: `dot1x mac based authentication`, `dot1x port-control auto`. | Verify against the EOS user manual / cEOS. |
| A078 | N | IOS warning text when PIM is enabled without `ip multicast-routing`. | Confirm in CML. |
| A109 | N | EOS: "%XCVR-4-UNSUPPORTED … errdisabled (xcvr-unsupported)". | Verify on cEOS / Arista docs. Pass 2: three more targeted searches (EOS manual errdisable cause list, TOI tags) found no Arista page naming "xcvr-unsupported"; confirm on cEOS/vEOS with `show interfac |
| A182 | N | Dual-ISP NAT: `ip nat inside source route-map NAT-PRIMARY interface X overload` with `route-map … match ip address NAT / match interface X`. | Cite Cisco "NAT for dual-homed ISP" doc / confirm in CML. |
| A271 | N | SSH intent (PAN-OS): `set deviceconfig system service disable-ssh no`. | Confirm in the PAN-OS CLI reference. |
| A032 | fixed (confirm) | NX-OS running-config shows `default local-preference N` under router bgp. | deep45bgp: `bgp default local-preference` / `default local-preference` refused on NX-OS with a route-map hint; the NX-OS running-config no longer prints it. (The underlying fact rests on absence from  |
| A033 | fixed (confirm) | `neighbor X local-preference N` is accepted on EOS and NX-OS. | deep45bgp: `neighbor X local-preference N` refused on IOS, NX-OS and EOS with an inbound route-map hint; Junos keeps group-level local-preference. (Absence-based, as A032.) |
| A369 | fixed (confirm) | `show interfaces Ethernet1` printed in IOS layout ("Hardware is Gigabit Ethernet", "BW … Kbit/sec, DLY 10 usec", Encapsulation ARPA, keepali | Re-dumped headless (planned board): EOS `show interfaces Ethernet1` prints "is up, line protocol is up (connected) / Hardware is Ethernet, address is … / IP MTU 1500 bytes, BW 1000000 kbit / Full-dupl |

## Sources and files

- **AUDIT-1.md / AUDIT-2.md:** every claim, with location, verdict, source URL, verbatim evidence, fix and owner. AUDIT-2 §6 lists each re-verified correction.
- **audit.json:** machine-readable rows with closures (`status`, `fixed`, `recheck`) and upgrades.
- **src/learn/citations.data.ts:** regenerated from audit.json by `/tmp/aud/gencite.py` (= `tools/gencite2.py`), so closures survive regeneration.
- **sources/:** about 400 saved pages, opened through `meta mase.browse`. Every V, S and W quote was machine-checked against these pages.