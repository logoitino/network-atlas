# Packet Tracer parity — what Network Atlas has, what it is adding

Goal (Ian, 2026-12-18): every functional part of Cisco Packet Tracer, adopted into Network Atlas's own navigation, look and
feel, held to an Apple-like standard — **adding and improving only, never removing an existing function**.

## Roadmap (one batch at a time; each batch: plan → failing test → build → independent checker GO → private preview → Ian's "Approve")

| Batch | What | Status |
|---|---|---|
| 1 | **Port chooser** on the 2D map (pick a cable, click a device → its ports, best free first, every row says why; second device the same) · **link lights** green/amber (STP)/red at every cable end, explained in the legend | live (`9ad2e57`) |
| 2 | PDU **Inbound / Outbound** detail tabs with "what this device changed" (TTL, MAC rewrite, VLAN tag, NAT) · headers for every PDU the simulator sends that had none (IPv6, ICMPv6, NDP with the solicited-node MAC; EtherType 0x86DD) · **Challenge me** (what does it do, which layer decided) · Diagram view on the shared port chooser · Simulation filters fold behind **Edit filters** so the event list keeps its room | live (`0e8a242`) |
| 2b | **Capture protocol hellos** (Simulate menu, Simulation panel, empty list): one round of STP BPDUs (PVST+/Rapid-PVST+ per VLAN, MST0, single IEEE RSTP on Junos/Cumulus/SONiC; root, cost and age walked to the root), CDP (what the far side's CDP detail shows), LLDP (0x88CC), HSRP (active + standby, RFC 2281 codes) / VRRP (master only, v2/v3), RIP updates (the engine's own adverts), EIGRP and OSPF hellos — L2 hellos go one hop, L3 hellos cross switches, a receiver that does not take one drops it with the reason | live (`61a4ea6`) |
| 3 | **Complex PDU** full fields (source IP/port, TOS/DSCP, sequence, TCP/UDP/DHCP/ARP) · **constant delay** | planned |
| 4 | **Activity runtime** (countdown timer, feature locks, seeded variables) · **Activity Wizard editor** (add/edit/delete/weight items) · Instructions window | planned |
| 5 | **Straight-through vs crossover** with `mdix auto` · device families: **hub**, **cloud/WAN emulation**, printer, tablet, smartphone, TV | planned |
| 6 | Desktop apps: **Terminal over a rollover cable**, IPv6 in IP Configuration, Text Editor, PPPoE Dialer, Firewall GUI, Traffic Generator · Config: RIP page, startup-config load/erase/export · **Attributes** tab | planned |
| 7 | Logical-map **drawing tools** (line, rectangle, ellipse, freeform, resize) · **Cluster** · Navigation minimap · tiled background | planned |
| 8 | Server services: editable HTTP pages, IoT, NetFlow collector · router **modules only when powered off** + module catalogue | planned |
| 9 | Optional **distance-enforced cable failure** · physical-workspace chain (intercity → city → building → closet → rack) | planned |
| 10 | Web-native substitutes: two-board **multiuser** in one tab, device **scripting** in a Web Worker, simulated **SDN controller** REST console | planned |

Also: the Diagram view keeps its own port picker today; batch 2 moves it onto the same chooser so both views read the same.

**Sandbox limits** (the live viewer is an `allow-scripts` iframe): no downloads, no `<form>`, no reliable localStorage, no sockets.
Substitutes are listed in section 3 of the inventory below.

---

# Network Atlas vs Packet Tracer 8.x: parity matrix (read-only, HEAD `de29fc6`)

**Short answer:** The simulation core is close to Packet Tracer. Realtime/Simulation mode, the event list, filters, scenarios, Complex PDU, Inspect, the CLI with save/reload, server services and an assessed activity all exist. The biggest gaps are the activity runtime (timer, locks and variables are stored but nothing uses them), PDU detail depth (no separate inbound/outbound tabs, no BPDU/CDP/IPv6 headers, no "Challenge me"), PC apps beyond five, the cable and device families, and the drawing/cluster tools.


## 1. Matrix

### A. Workspaces & modes
| Item | Status | Evidence | What's missing |
|---|---|---|---|
| Logical workspace | HAVE | Network Builder map, `Builder.tsx` (cable render `:2224`) | — |
| Physical workspace | PARTIAL | World `world/sites.ts:167 layoutWorld`, `world/place.ts:26 placeDevices`, DC Floor `dc/DcFloor.tsx`, Plans `src/plans/*` | No intercity → city → building → closet → rack → table chain like PT's. It has site, floor, room and rack instead. |
| Cable length limits by distance | PARTIAL | `path/lengths.ts:112 cableLength`; `hardware.ts:143 cableReachM`, `:157` | The link fails only on a *measured* `lengthM`; "estimates never decide" (`hardware.ts:157`). Moving a device farther away never breaks the link. |
| Realtime / Simulation | HAVE | `ui/SimPanel.tsx:17 ModeSwitch`; `Builder.tsx:2740` Simulate menu | — |
| Play / pause / back / forward / speed | HAVE | `SimPanel.tsx:57-62` (buttons, speed range) | Step back only moves a cursor through events that were computed up front. |
| Event List (time, last device, at device, type colour) | HAVE | `SimPanel.tsx:72`, `PDU_COLOR :14` | — |
| Event List filters | HAVE | `KIND_GROUPS SimPanel.tsx:12`, Show all/none `:66` | No ACL-style "Edit filters"; filters aren't saved. |
| Reset simulation | HAVE | `SimPanel.tsx:57` | — |
| Constant delay | MISSING | no match for `constant delay` | — |
| Info / PDU details | HAVE | `PduDetail SimPanel.tsx:85` | — |

### B. PDUs
| Item | Status | Evidence | What's missing |
|---|---|---|---|
| Add Simple PDU (envelope, source then destination) | HAVE | "Send test ping (envelope tool, P)" `SimPanel.tsx:71`, `Builder.tsx:2500` | — |
| Add Complex PDU | PARTIAL | `ui/BottomDock.tsx:134 ComplexSpec`, `:136` dialog, `COMPLEX_PROTOS :135` | It has protocol, source device, destination, port, TTL, size and a periodic interval. It lacks source IP and source port, TOS/DSCP and sequence number, and offers only 11 protocols (no TCP/UDP raw, DHCP or ARP). |
| Scenarios and the user-created PDU list | HAVE | `PduTable BottomDock.tsx:118`; new/delete `Builder.tsx:3817-3818`; fire/edit/delete `:2506/2517/2524`; periodic timer `:2515` | Rows show no per-PDU colour column. |
| Inspect window, OSI Model tab | HAVE | `PduDetail` tabs `SimPanel.tsx:92`; `net/osi.ts:29 osiView` | — |
| Inbound/Outbound PDU Details | HAVE (batch 2) | `src/net/pduView.ts pduSides/fieldChanges`, `PduDetail` tabs in `src/ui/SimPanel.tsx`; IPv6/ICMPv6/NDP headers in `net/pdu.ts` | STP BPDU, CDP/LLDP, HSRP, RIP/EIGRP are not sent as simulated frames yet (batch 2b) |
| "Challenge me" | HAVE (batch 2) | `src/learn/pduChallenge.ts challengesFor` | — |

### C. Device dialogs
| Item | Status | Evidence | What's missing |
|---|---|---|---|
| Physical: power switch | HAVE | `hardware.ts:204`, `exercises/cable-small-office.ts:38` | — |
| Physical: modules only when powered off | PARTIAL | Modules exist (`exercises/ppp-chap.ts:5` NIM-2T); PSU and fan swap `Builder.tsx:1117` | No power-off rule for router modules (every part is modelled as hot-swap, `Hardware.tsx:32`). No module catalogue with a description per module. |
| Config tab GUI | PARTIAL | Sections `ui/ConfigTab.tsx:37-43` (Settings, Static, OSPF, DHCP, ACL, NAT, VLAN database, per interface, SVIs); save startup `:99` | No RIP page. No load, erase or export of startup config in the GUI. |
| CLI | HAVE | `cli/ios.ts` modes `:122`; `?` help text `:63`; tab completion `cli/complete.ts:41`; copy run start / wr / erase `:305-308`; reload `:309` + `doReload :1649` boots from startup, so unsaved config is lost | No config-register / ROMMON password recovery. |
| Desktop: IP Configuration | PARTIAL | `DesktopTab.tsx:86 IpConfig` (static and DHCP) | No IPv6 fields in the GUI (`ipconfig` does show v6, `hostShell.ts:73`). |
| Desktop: Command Prompt | HAVE | ping, tracert, arp `hostShell.ts:116`, nslookup, ssh/telnet, ftp, netstat, route (help list `:135`) | — |
| Desktop: Web Browser, Email, Wi-Fi | HAVE | `DesktopTab.tsx:28-34` | — |
| Desktop: Terminal (console over rollover) | PARTIAL | The dock Console `BottomDock.tsx:159 DockConsole`; a `console-rollover` cable type exists | No PC Terminal app that needs a rollover cable to the device. |
| Desktop: PPPoE dialer, text editor, firewall GUI, VPN client, Traffic Generator, MIB browser, IP Communicator | MISSING as apps | PPPoE exists only as an exercise (`exercises/pppoe-dialer.ts`). A host firewall exists through the shell (`hostFirewall.ts`, `/^firewall` in hostShell). Traffic flows exist in `ui/TrafficPanel.tsx`. | — |
| Attributes tab | MISSING | — | — |
| Server Services | PARTIAL | `ServerServices.tsx:15` lists HTTP/HTTPS, DHCP, DHCPv6, DNS, TFTP, FTP, SYSLOG, NTP, AAA (RADIUS/TACACS `:31`), EMAIL | HTTP lets you edit only the page title (`:67`), not HTML files. No IoT, VM management, RADIUS EAP or NetFlow (refused, `ios.ts:1906`). |

### D. Devices & cabling
| Item | Status | Evidence | What's missing |
|---|---|---|---|
| Device library | PARTIAL | `board.ts:14 catalog` and `MapCards.tsx:27 libraryGroups`: switch, router, firewall, server, workstation, AP, phone, patch, power | No hub, WAN emulation/cloud, printer, TV, tablet, smartphone, IoT, custom-made or multiuser devices. PT import skips them (`interop/pt/import.ts:55`). |
| Automatic connection type | HAVE | `autoCable Builder.tsx:810` | — |
| Click a device → choose its port (both ends) | HAVE (batch 1) | `src/cablePortChoices.ts portChoices`, `src/ui/PortChooser.tsx`; the Diagram view keeps its own list (`diagram-port-list`) until batch 2 | — |
| Straight/crossover | MISSING | `cabling.ts:14` has Cat5e–Cat8 only | Every copper link behaves as if auto-MDIX. You can't teach a wrong crossover. |
| Console/rollover | HAVE | `cableSpec.ts:84` | — |
| Fibre | HAVE | many types, `cabling.ts:14` | — |
| Serial DCE/DTE + clock rate | HAVE | `net/topology.ts:719 serialState`, `cli/v34b.ts:183` | — |
| Phone, coax, octal cables | MISSING | — | — |
| Link lights | HAVE (batch 1) | `src/net/linkLights.ts endLight`, Builder `lightLayer`, legend "Link lights" | — |
| Custom Made Devices / templates | MISSING | `templates.ts` holds config templates, not device templates | — |

### E. Protocols engine
| Protocol | Status | Evidence |
|---|---|---|
| ARP, ICMP, DHCP + relay | HAVE | `engine.ts` runtime `:105`; `ip helper-address ios.ts:442` |
| DNS, HTTP/S, TFTP/FTP, SMTP/POP3, Telnet/SSH, SNMP, Syslog, NTP | HAVE | `engine.ts:949-972` L7 app requests; `net/mailClient.ts`; `ios.ts:977/982/985` |
| CDP/LLDP | HAVE | `ios.ts:271 showCdp` |
| STP/RSTP/PVST/MST | HAVE | `topology.ts:191 stpIsMst`, `:679 stpStateOf`, `net/stpMode.ts` |
| VTP / DTP | HAVE | `topology.ts:162 vtpOf`, `net/dtp.ts:17` |
| EtherChannel LACP/PAgP | HAVE | `net/topology.ts:79 Chan` |
| Port security | HAVE | `ios.ts:815`; Inspect `rt.portSecurity` |
| VLANs, trunks, native, ROAS, SVI | HAVE | `topology.ts:125 nativeOf`, `ios.ts:462 encapsulation dot1q` |
| Static, RIP, EIGRP | HAVE | `net/dv.ts:30 runRip`, `:70 runEigrp` |
| OSPF single and multi-area | HAVE | `topology.ts:935 ospfArea`, `ios.ts:343` |
| BGP | HAVE | `net/bgp.ts:84 computeBgp` |
| HSRP (+VRRP) | HAVE | `ios.ts:1103`, `topology.ts:430` |
| ACL standard/extended/named | HAVE | `ios.ts:864`; `aclHits engine.ts:110` |
| NAT/PAT | HAVE | `ios.ts:875`; `engine.ts:372-381` |
| IPv6 (SLAAC, OSPFv3, static) | HAVE | `net/ipv6.ts:1`, `engine.ts:643 ospfv3Neighbors` |
| PPP/CHAP | HAVE | `topology.ts:715` |
| GRE / IPsec site-to-site | HAVE | `ios.ts:1424`, `:1417`; `net/vpn.ts:24 ipsecMatch` |
| QoS | HAVE | `net/qos.ts:25/33`, `ios.ts:1592` |
| Multicast (PIM-SM, static RP) | HAVE | `net/mcast.ts:35` |
| Frame Relay | MISSING (refused honestly) | `ios.ts:1906 NOT_SIM` |
| ZFW | MISSING (refused) | same list; firewall devices stand in |
| ASA basics | PARTIAL | FTD/FortiOS/PAN-OS CLIs (`cli/ftd.ts`, `cli/fwvendors.ts`); no ASA OS |
| Wireless SSID/WPA2 | HAVE | `net/wifiClient.ts:9`, `topology.ts:259` |
| Wireless WLC/CAPWAP | MISSING | only an Aruba/UniFi controller UI (`net/mgmt.ts:27`, `UnifiController.tsx`) |
| VoIP/CME | MISSING (refused) | `ios.ts:1906` telephony-service/ephone; phones get only a voice VLAN (`topology.ts:90`) |

### F. Authoring & assessment
| Item | Status | Evidence | What's missing |
|---|---|---|---|
| Answer and initial networks | HAVE | `learn/activity.ts:116 authorActivity` | — |
| Assessment tree with points | HAVE | `activity.ts:34`, `:87 assessmentTree`; `ActivityPanel.tsx` Tree | No author UI to edit, add or delete items; they are only generated. |
| Connectivity tests | HAVE | `ActivityCheck` reach/service `activity.ts:28-30` | — |
| Instructions | PARTIAL | Pages in the dock panel `ActivityPanel.tsx:25` | No separate Instructions window. The light markdown is shown as raw text. |
| Variables / seeds | PARTIAL (code with nothing calling it) | `activity.ts:143 instantiate` is never called outside the module | — |
| Timer | PARTIAL | Only shows "N min" (`ActivityPanel.tsx:24`); no countdown | — |
| Lock / hide features | MISSING in practice | `lock` type `activity.ts:45`; nothing reads it | — |
| Feedback, Check Results % | HAVE | `checkActivity :79`, `ActivityPanel` score and percent | — |
| Saving `.pka` | HAVE | `.activity.json` export; `.pkt/.pka` codec `interop/pt/pkt/codec.ts:80/98` (an opt-in setting, `interop/menu.ts`) | — |

### G. Workspace tools
| Item | Status | Evidence | What's missing |
|---|---|---|---|
| Select, Delete, multi-select | HAVE | `Builder.tsx` | — |
| Inspect tool | HAVE | `ui/InspectPanel.tsx`: IP, ARP, MAC, EtherChannel, NAT, ACL hits, port security, routes, log | — |
| Place Note | HAVE | `board.ts:45 BoardNote` | — |
| Draw line/rectangle/ellipse/freeform; resize shape | MISSING on the logical map | Plans has markups only | — |
| Cluster | MISSING | — | — |
| Viewport / Navigation panel | PARTIAL | World only | No minimap in Network Builder. |
| Tiled background | MISSING | — | — |
| Palette / legend | HAVE | `Builder.tsx:3803` | — |
| Undo/redo | HAVE | `Builder.tsx:1014` | — |
| Print / Export | HAVE | Print to PDF via a new tab `Builder.tsx:2320`; `export/svg.ts:36 topologySVG`, `export/index.ts:90 designPack` | — |

### H. Files & sharing
| Item | Status | Evidence |
|---|---|---|
| Save/open, recent | HAVE | File menu `Builder.tsx:2709` (`.atlas.json`, "Save & recent projects…") |
| Open PT `.pkt` / XML | HAVE | `interop/pt/import.ts:47-49`, `export.ts:57` |
| Export image/PDF | HAVE | above |
| Multiuser | MISSING | — |
| User profile name | PARTIAL | Project author only (`activity.ts:41 author`) |

### I. Extras
IoT programming and the registration server, device scripting (Python/JS) and an SDN controller REST API are all **MISSING**. They exist only as CCNA quiz text (`learn/ccna.ts:94`, `:401`). Cyber-ops basics are **PARTIAL**: port security, DHCP snooping, 802.1X (`net/nac.ts:35`) and a firewall exercise; no packet-capture or attack tooling.

## 2. Top 12 to build (ranked by CCNA lab frequency × how visible the gap is)

1. **Make the activity runtime real (timer, locks, variables).** In `learn/activity.ts`, add `activityClock(a, startedAt, now)` and `lockedFeature(a, f)`. Call `instantiate()` in `startActivity`. `ActivityPanel.tsx` shows a countdown and locks Check results at zero. `Builder.tsx` gates CLI and topology edits through `lockedFeature`. Unit tests in `tests/activity.test.ts`: the countdown math, `lock.cli` refusing an edit, and variables substituted for the same seed. Browser test: a new `tests/activity-run.py` that loads a timed, locked activity, checks the CLI is refused and the timer reaches zero.
2. **Show link lights at each cable end, with amber for STP blocking.** New `src/net/linkLights.ts` exporting `endLight(board, cable, end)` → green/amber/red, built from `linkStateOf` plus `stpStateOf`. Draw small dots near both ends at `Builder.tsx:2224`, and in `diagram/DiagramSvg.tsx` too. Unit test in `tests/link-lights.test.ts`: a triangle of switches gives one amber end, a shutdown port gives red. Browser test: extend `tests/simmode.py`, or a new `link-lights.py` that counts `.end-light.amber`.
3. **Split PDU details into inbound and outbound tabs and add the missing headers.** Have the engine store `headersIn` and `headersOut` on each `SimEvent` (TTL decremented and MAC rewrite are what differ). In `net/pdu.ts`, add STP BPDU, CDP, LLDP, IPv6, ICMPv6, HSRP, RIP, EIGRP and HTTP headers. `PduDetail` gets three tabs. Unit tests in a new `tests/pdu-headers.test.ts`: TTL in = TTL out + 1 at a router, the source MAC is rewritten, BPDU fields are present. Browser test: extend `simmode.py`.
4. **Fill in Complex PDU.** Add source IP and source port, TOS/DSCP, sequence number, TCP/UDP and DHCP to `ComplexSpec` (`BottomDock.tsx:134`) and `fireSpec` (`Builder.tsx:2506`). Pass DSCP through to `net/qos.ts classifyQos`. Unit test: a spec carries DSCP into the PDU headers, and an ACL on the source port denies it. Browser test: `simmode.py`.
5. **"Challenge me".** New `src/learn/pduChallenge.ts` with `challengeFor(event)`: a question on which layer decides and what happens next (forward, drop, ARP), with distractors, built from `osiView` and the event's `action`. Add a button in `PduDetail`. Unit test: the answer always matches `e.action`. Browser test: answer correctly and wrongly.
6. **Straight-through vs crossover (with auto-MDIX on or off).** Add `cat5e-crossover` and `cat6-crossover` to `cabling.ts` and an `mdix` port setting. `topology.ts` link-up checks for a "same-class devices on a straight cable with MDIX off" problem, and `ios.ts` accepts `mdix auto`. Unit tests in `cable-ux.test.ts`: PC-to-PC straight with MDIX off is down; crossover is up. Browser test: `cable-ux.py`.
7. **Hub, Cloud/WAN emulation, printer, laptop, tablet and smartphone.** Add kinds in `board.ts:14 catalog` and `MapCards.tsx:27`. Add a hub flood path in `topology.ts deliver` (one collision domain, no MAC table). The cloud reuses the ISP node. Stop skipping these in `interop/pt/import.ts:55`. Unit test: a frame through a hub reaches every port, and a PT import keeps the hub. Browser test: `builder.py` drags in a hub.
8. **Activity Wizard editor.** An author view in `ActivityPanel.tsx` that adds, edits, deletes and re-weights items, with a picker for check kind, device and path. Pure helpers `addItem`, `editItem`, `moveItem` in `activity.ts`. Unit tests: round-trip through `exportActivity`/`importActivity`, and the points total. Browser test: a new `activity-author.py`.
9. **IPv6 on the Desktop IP Configuration page and a RIP page in Config.** IPv6 address/prefix length, gateway, and an auto-config toggle in `IpConfig` (`DesktopTab.tsx:86`) that write `net.host.v6`. A `rip` section in `ConfigTab.tsx:38` that writes what `router rip` (`cli/v34.ts:65`) stores. Unit tests: the GUI and the CLI store identical config (`net-ipv6.test.ts`, plus a rip test). Browser test: `configure.py`.
10. **PC Terminal app over a rollover cable.** A new Terminal tab in `DesktopTab.tsx` that finds a `console-rollover` cable from the PC to a device and hosts `DockConsole`'s session. Without the cable it says so, like PT. Unit test: a pure `consoleTarget(board, pc)`. Browser test: `consolepath.py`, or extend `cliguide.py`.
11. **Drawing tools on the logical map (rectangle, ellipse, line, freeform, resize) plus Cluster.** Add a `shapes` field and `clusters` (a list of device ids, collapse/expand) to `board.ts`, parsed like `notes`. Draw them in `Builder.tsx` as `BoardNote` is drawn, and undo works through the existing stack. Unit tests: the parse round-trip and that a collapsed cluster keeps its cables. Browser test: a new `shapes.py`.
12. **Distance-based cable failure plus constant delay.** When there's no measurement, let `cableReachM` judge an estimate from geometry (`path/lengths.ts` "geometry" tone) with a clear warning badge, behind an "enforce distance" option so the "estimates never decide" truth in `hardware.ts:157` stays true by default. Add a Constant delay toggle in `SimPanel` that sets equal per-hop time. Unit test: a 150 m geometry copper link goes down only when enforcement is on. Browser test: `world-sites.py`.

## 3. What can't work in a sandboxed iframe (`allow-scripts` only), and the web-native substitute

- **Multiuser across two machines** needs sockets or WebRTC, which aren't available. Substitutes: two boards in one tab joined by a virtual "Multiuser cloud" (`MAX_DEVICES` permitting), or export one site as a file and import it as a remote node.
- **Downloads (Save, Export, `.pka`)**: `a.download` is blocked without `allow-downloads` (used in `ActivityPanel.tsx:28`). Substitutes: copy to clipboard if it's allowed, otherwise a selectable text box with the JSON or base64. The project already opens a new tab for Print (`Builder.tsx:2320`); that may also be blocked by the popup rule, so keep the in-page fallback.
- **localStorage**: it throws on a fresh load (`ui/workspaceLoad.ts`). Substitutes: keep work in memory and offer an explicit "copy my work code" / "paste to resume" step.
- **Forms**: `<form>` submit is blocked without `allow-forms`. The app already uses plain inputs with click handlers. Keep it that way, including in the Complex PDU and activity dialogs.
- **Real TFTP/FTP/SSH/HTTP to outside hosts, a real MIB browser against live gear, IoT registration from real devices, REST calls from outside to an SDN controller**: there is no network. Substitute everything in the engine, which is already how DNS, HTTP and mail work. A simulated controller REST API should be a JS object reachable from an in-app "Postman" or Python-like console.
- **Device scripting (Python)**: run it in a Web Worker. JS in a worker works today (`net/worker/`); Python needs Pyodide bundled into the offline file (large) or a small Blockly-to-JS layer instead.
- **Reading a `.pka` with a password**: not a sandbox limit. It's refused on purpose (`interop/menu.ts`), and that should stay.