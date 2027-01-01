# Network Atlas — Continuous Daily Excellence Plan (All 179 Devices · CLI ↔ Engine ↔ UI · UX & Learning)

> **Text must be readable.** A pass that touches a screen, a panel or a colour runs `python3 tests/readable-text.py` (about 30 minutes; `ATLAS_ONLY=<text>` for one screen) and it must say `all text is readable`. Run it again with `ATLAS_THEME=dark` for the dark look. Write plain light colours: the build makes the dark ones. A light panel sets both the background and the text colour of its buttons.


> **Every action has one home.** Before adding a button, a menu entry or a helper, read `docs/UI-STRUCTURE.md`. Every pass runs `tests/one-home.test.ts` (part of `npm test`) and `python3 tests/one-home.py`. They must say `each action has one home`. Merge a repeat; add an exception only with its reason.

This plan turns ongoing improvement of Network Atlas into a deterministic, measurable daily loop across **every device in the catalog (`179` specs in `src/specs/index.ts`, grouped into 14 device days in `src/deviceRotation.ts`, followed by 4 module days, a 6-day exam section and 7 learning days)**, **every vendor CLI OS (`24` active CLI flavors across `129` selectable models)**, **two-way UI reflection**, and **Apple-grade UX & memorable learning**.

---

## 1. The 4 Non-Negotiable Quality Gates (Checked Every Day)

Every daily pass picks today's deterministic device group via `groupForDate(denverDate(new Date()))` (`src/deviceRotation.ts`) plus any open items in the Feedback & Fix Tracker (`1PPuSrH0FOAQbCt8HVch6pUqYWL-dfeMKvEIKCLm9Vik`) and runs `auditAllSelectableModels()` (`src/cliParityAudit.ts`):

1. **Vendor-True CLI Execution (Zero Failing Valid Syntax, Zero Silent No-Ops):**
   - Every real-world command documented or suggested for that brand/model (`src/cli/intents.ts`, `src/ui/quickCommands.ts`, `src/cli/complete.ts`, `ConfigTab` *Equivalent CLI commands*) must execute cleanly through `runLiveCli` (`src/manage.ts`) with **zero** false syntax rejections and **zero** silent no-ops that print nothing while discarding the setting.
   - When an invalid interface or parameter is typed, the CLI must stay in the proper configuration mode and return a vendor-accurate error naming valid interfaces/options on that exact chassis.

2. **Logical Engine Consequence (`src/net/engine.ts`):**
   - Every configuration change (`ip address`, `ipv6 address`, `shutdown` / `disable` / `link-state down`, `vlan`, `switchport mode access|trunk`, `channel-group` / LACP, `ip route`, `router ospf` + interface-mode OSPF, `router bgp`, `router eigrp`, `router isis`, `vrf`, `standby` / `vrrp` / `glbp`, `ip nat`, `access-list`, firewall zones/policies, tunnels/IPsec, VXLAN `nve1`) must immediately affect live forwarding, neighbor state machines, `ping` / `traceroute`, and Simulation frames.

3. **Immediate Two-Way UI Reflection (CLI ↔ UI Parity):**
   - **CLI → UI:** Anything configured in the CLI must appear immediately in the visual UI:
     - **2D / 3D / Diagram Canvas:** Hostname labels, green/amber/red port link LEDs (`d.disabled`, STP blocking, carrier), VLAN/link badges, and hover `DeviceSummary` / `PortTip`.
     - **Configure Inspector (`src/ui/ConfigTab.tsx` & `src/ui/InterfacesTable.tsx`):** Physical port status/description/IP/VLAN/OSPF area, **Logical & Virtual Interfaces** (`Loopback`, `Vlan` SVIs, `Port-channel` LAGs, `Tunnel` GRE/IPsec, `Vxlan1` / `nve1` VXLAN), **OSPF** (both `network` statements and interface-mode OSPF), and **Dynamic Protocols & Control Plane** (`BGP`, `EIGRP`, `IS-IS`, `RIP`, `VRFs`, `HSRP/VRRP/GLBP`, `IPv6`).
   - **UI → CLI:** Every control in `ConfigTab` must update `Device` state AND echo valid, copy-pasteable vendor commands in `Equivalent CLI commands (<vendor>)` that replay cleanly through `runLiveCli`.

4. **Apple-Grade UX & Sticky Learning (`Memory Arcade` + Guided Practice):**
   - Strictly maintain the 6-step type scale (`11/12/13/15/18/22px`), `24/28/32/34px` button scale (`tests/_consistency.py`), zero `<form>` tags (`sandbox="allow-scripts"` safe), `390×844` phone zero horizontal scroll, unbroken `← Back / Forward / Home` workspace history, `Search` (`⌘K`) discoverability, and visual mnemonics / recall games in **Memory Arcade (`#arcade`)**.

---

## 2. The 31-Day Device + Module + Exam + Learning Cycle

Each day combines one deterministic hardware/CLI cohort (`src/deviceRotation.ts`) with one paired UX/Learning focus so the entire 179-device catalog and every screen is audited and improved every cycle. Days 15–18 add and correct modules, days 19–24 are the exam section, days 25–31 are learning days (`docs/LEARNING-PLAN.md`); their checklists are in `docs/DEVICE-ROTATION.md`:

| Cycle Day | Device Cohort (`src/deviceRotation.ts`) | Models | CLI & Logical Focus | Paired UX & Learning Focus |
|---:|---|---:|---|---|
| **Day 1** | `cisco-campus-access` — Catalyst 9200/9300 + NM modules | 15 | IOS-XE VLANs, trunks, Voice VLAN, LACP, PortFast/BPDU Guard, 802.1X, PoE | `ConfigTab` & `InterfacesTable` CLI↔UI sync; Memory Arcade Switching hooks |
| **Day 2** | `cisco-catalyst-9400` — C9407R chassis, sups & line cards | 17 | Modular slot/port numbering (`Gi1/0/1..Gi7/0/48`), StackWise Virtual, dual-sup HA | 360° chassis slot inspection, hot-swap UX & port-chooser clarity |
| **Day 3** | `cisco-dc-sp` — Nexus 9300/9508 & ASR 9000 / 8808 | 15 | NX-OS `feature` gates, vPC/VXLAN EVPN; IOS-XR candidate `commit`, 4-tuple ports, MPLS/IS-IS | Candidate-diff clarity, VRF/EVPN inspector visibility & SP routing mnemonics |
| **Day 4** | `cisco-edge-wireless` — C8300, FPR-1140, C9500, C9800, Meraki, Cradlepoint, MikroTik | 14 | IOS-XE WAN/GRE/IPsec/NAT, FTD clish/diag, WLC WLANs, NetCloud 5G, RouterOS v7 | Wireless/WAN failover visualization & multi-vendor CLI Rosetta cards |
| **Day 5** | `arista-fixed-dc` — Arista 7050/7060/7280 leaf-spine | 9 | EOS MLAG, VARP, BGP EVPN VXLAN (`interface Vxlan1`), `show bgp evpn`, breakout lanes | Leaf-spine Diagram layout, ECMP path highlighting & DC fabric drills |
| **Day 6** | `arista-modular-campus` — Arista 7800R4/7300X & 720XP/710P PoE | 15 | EOS modular linecards, campus PoE, MSTP, sFlow, route-maps & prefix-lists | Bulk Port Configuration UX (`BulkPortPanel`) & STP/MST visual root badges |
| **Day 7** | `juniper-aruba` — QFX/EX/MX/SRX/PTX & HPE Aruba CX/AP | 13 | Junos `set`/`delete`/`commit`/`rollback`, zones/NAT on SRX, VSTP/IRB; AOS-CX `routing`/VLANs | Candidate vs running config teaching moments & Junos/IOS AD comparison |
| **Day 8** | `meta-ai-network` — SONiC OCP (`wedge400`, `minipack3`) & NVIDIA (`sn5600`, `q3400`) | 10 | SONiC `sudo config` + FRR `vtysh` BGP unnumbered/clos; Cumulus NVUE `nv set`/`nv config apply`; NVOS | AI job all-reduce visualizer, RoCEv2/ECN cues & optics lane breakout UX |
| **Day 9** | `ai-compute-power` — AI/OCP compute trays, storage & ORV3 power/BBU | 8 | Linux NIC (`ip addr`, `ethtool`, `lldpctl`), BMC/OOB, rack power/thermal budgets | Data Center rack elevation, PDU A/B balance & liquid/airflow overlays |
| **Day 10** | `servers-security-endpoints` — Dell/HPE servers, workstations, FortiGate/FortiSwitch, PA-3220, F5, ISE | 11 | FortiOS `config system interface`/policies, PAN-OS `set`/`commit`, F5 `tmsh` LTM/self-IP, ISE RADIUS/MAB | Server services (`DHCP/DNS/HTTP/AAA`), host Desktop apps & firewall session trace |
| **Day 11** | `unifi-gateways-switches` — UDM/UCG/UDR/UX7 & USW PoE/Aggregation | 14 | UniFi OS shell (`info`, `swctrl`, `set-inform`, `ip a/route`) ↔ UniFi Network Controller GUI sync | Controller-managed adoption flow, Port Manager UX & small-business templates |
| **Day 12** | `unifi-wireless-home` — U6/U7 APs, UNVR, Protect cameras, Archer AX55, Fiber ONT | 11 | Wi-Fi 6/7 channels/bands (`iwconfig`, `wlanconfig`), WPA2/WPA3-Enterprise, home NAT/WPS | RF coverage rings, client roaming feedback & Day-One beginner onboarding |
| **Day 13** | `optical-oob` — Ciena 8112/Waveserver/6500 RLS, Polatis 7000n OCS, Opengear, Nodegrid | 8 | SAOS 10, Waveserver coherent dBm/OSNR, Polatis Layer-0 `connect`, OOB serial `ttyS1..48` (`ssh`/`pmshell`) | Optical link-budget trace, Layer-0 cross-connect visualization & console cabling |
| **Day 14** | `cabling-rack-power` — Patch panels, cassettes, cable managers, shelves & rack PDUs | 17 | Structured cabling pass-through trace, TIA-568/606 labeling, MPO polarity, PDU outlet switching | Plans ↔ World ↔ Data Center takeoff, Project Studio BOM/PDF estimating & full regression sweep |

---

## 3. Single-URL & Daily Verification Workflow

1. **Automated Parity & Fulfillment Harness:** Run `node --experimental-strip-types --test tests/cli-ui-parity.test.ts tests/all-brands-cli-fulfillment.test.ts` alongside the full unit suite (`npm test`) on every change. `auditAllSelectableModels()` and `auditAllBrandsAndModels()` (`src/cliParityAudit.ts`) execute 3,400+ brand-and-model commands & `quickCommands` across all `132` standalone models (`129` `applianceModels` + `3` `references`) and all `179` `SPECS`; any failing command, `quickCommands` button, `explainCommand`, `autocompleteCli`, or `ConfigTab` translation fails CI immediately.
2. **Independent Sign-Off:** Every milestone requires `npx tsc --noEmit`, `npm run build && python3 scripts/offline.py`, headless Chromium Playwright suites (desktop `1440×900`, phone `390×844` `no_hscroll`, and `<iframe sandbox="allow-scripts">`), `atlas-checker` **GO**, and `atlas-contradiction-auditor` **0 contradictions**.
3. **One Permanent URL:** Never create separate preview Artifact URLs. All verified updates publish in place, the same day and without a separate approval, to `main` and `https://artifacts.internalmeta.com/a/2224816004774405`.
