# Network Atlas v53 · One truth everywhere

Offline TypeScript / React / Three.js networking practice. The Network Builder and Data Center share a locally saved lab; the separate Guided Exercises still teach uplink and VLAN fault repair. No real device, vendor OS, or production network is contacted.

## v86 — Scan a network and map it

Ian: "Is there a way we can add a scanner to map out the network?" and "Yes build and scan my home network".

- **Where:** File ▸ Discover & map live network (Live Ops)… ▸ **Scan a Network**. A web page cannot scan a network, so a small Python script does it from a computer that is on it. Run with no options, it shows the network it found and asks before it scans.
- **What it does:** one ping per address, a connect-and-close on a short list of well-known ports of the devices that are there, and what devices announce about themselves (mDNS, UPnP). No logins, nothing changed. About a minute for a home network.
- **What it refuses:** public addresses, more than 1,024 addresses, a network the computer is not on, running over a VPN, and running with nobody to ask.
- **The map:** each device with what it probably is and why ("Printer: it offers printing"). A scan sees who is there, not the cables or the Wi-Fi, so the devices hang off a stand-in that says so, and the links are not counted as seen.
- **Scan again** to see what is new, missing, at a new address, or offering something new. The live page cannot keep your work between visits, so an earlier scan file can be opened to compare with.
- **Switches and routers that allow read-only SNMP** tell their model, addresses and neighbors, and the neighbors are followed inside the range only. The community no longer shows in the list of running programs.
- **Private by design:** full hardware addresses and passwords never reach the file, and anything in a name that looks like a hardware address or is marked as a serial number is taken out. `--no-names` leaves device names out too.
- **Code:** `src/import/collectorScript.ts` (the script), `scanFacts.ts` (what a device is, comparing scans), `ouiData.ts` (makers, from the IEEE list). Tests: `tests/network-scan.test.ts`, `tests/network-scan.py`.

## v85 — One home for everything

The app had grown two Learn menus, labs in three places, three buttons for the same PDF, and two health checks. Now each action has one place, and a check keeps it that way.

- **Learn ▾ is the one list of what to study**, on every screen and now on phones too. The menu bar's second Learn menu became a short **Help** menu.
- **Labs holds every ready-made lab and guided build.** They are no longer also in File and in the device tray.
- **Health check joined Check my setup** as its second tab.
- **The four steps open the build tools**, so Show tools appears only where the steps do not fit.
- **Project Studio:** one switch between Studio and Floor Plans, one set of estimate exports, one way to the next step.
- **The trail** starts inside the workspace instead of repeating the lit tab. The dock's Simulation tab is now **Playback**, so it is not confused with the Simulation mode.
- **Code:** small helpers that were copied across files live once in `src/shared/`; unused functions, tables and imports are gone.
- **The checks:** `tests/one-home.test.ts` reads the code on every test run. `tests/one-home.py` presses every menu entry and button and fails when two do the same thing. Rules: `docs/UI-STRUCTURE.md`.

## v84 — Live Ops: Auvik-Style Network Discovery & Auto-Map (Dec 31, 2026)

Ian: "i want this application to be like auvik where it can map a network by allowing auvik to gain access… build a good relation between our new auvik side of the platform which uses the network builder tool but may need separation from the whole learning side of things."

- **Clean Operations vs. Learning Separation (`File ▸ Live Ops: Discover & Map Network…`, `File ▸ Import ▸ Live Ops…`, and `⌘K` `Live Ops` group — never mixed into `Learn ▾`):**
  - Discovered real networks tag the workspace with `board.liveOps` (persisted across reload, `.atlas.json` save/open, and `Ctrl+Z` undo), activating a calm **Live Ops status bar** (`LIVE OPS · <Site> · N devices · M links · Read-Only Twin`, with **Re-import**, **Collector**, and **Exit Live Ops**) while suppressing learning guides/banners so engineers get an uncluttered Operations view powered by Network Builder's 2D/3D map, Data Center rack elevation, and bottom vendor CLI dock.
- **Multi-Vendor Live Discovery & Auto-Map Engine (`src/import/liveDiscovery.ts`):**
  - Parses real **Cisco IOS/IOS-XE/NX-OS**, **Arista EOS**, **Juniper Junos**, and **HPE Aruba AOS-CX** CLI outputs (`show cdp/lldp neighbors detail`, `show version`, `show vlan brief`, `show ip interface brief`, `show running-config`, Junos `set` lines) **AND** `network-atlas-collector-v1` JSON snapshots—plus 1-click sample office & multi-vendor campus captures.
  - Deduplicates bidirectional LLDP/CDP links, materializes neighbor-only devices, maps models onto Network Atlas's real hardware catalog, auto-places devices in clean **Edge/FW → Core → Access → AP/Server** tiers, and builds a 100% valid, immediately simulatable digital-twin `Board`.
- **Standalone Strictly Read-Only `atlas-collector.py` (`src/import/collectorScript.ts`):**
  - Downloadable or copyable directly from Tab 3 (`Get Atlas Collector (Read-Only)`): runs on a laptop or jumpbox *inside* an authorized lab/client network (never from the browser), requires `--confirm-authorized`, supports read-only **SNMPv2c** (`snmpwalk` over `LLDP-MIB`, `CISCO-CDP-MIB`, `IP-MIB`) and read-only **SSH `show`** collection, and writes `discovered-network.atlas-collector.json` to drop straight into Network Atlas.

## v83 — Visual Lab: Interactive Frame, Topology & Config Studio (Dec 30, 2026)

Ian shared an animated visual explainer (`Video 1.mp4`: "Access vs Trunk vs Native VLAN — where does the VLAN tag go?") showing an animated topology synchronized with a live expanding Ethernet frame strip and a live line-highlighted switch configuration window.

- **Visual Lab (`#visuals`, `Learn ▾ ▸ Visual Lab — Access/Trunk, NAT, STP, HSRP, ACL`, and `⌘K` search):** brings that exact synchronized visual-learning experience interactively to Network Atlas across **6 networking fundamentals**:
  1. **Access vs Trunk vs Native VLAN** (`ACCESS` | `TRUNK` | `NATIVE` | `MISMATCH!`): watch frames glide untagged on access links, watch the 4-byte **`802.1Q VLAN 10/20/30`** header slide open on the trunk and strip at SW2, watch Native VLAN 99 cross untagged, and trigger **`MISMATCH!`** (`SW1 native 99` vs `SW2 native 1`) to see traffic jump into VLAN 1 (`SW2 puts it in VLAN 1 ✕`).
  2. **L2 Switching vs L3 Routing (MAC vs IP):** `ARP REQUEST / REPLY` and `ACROSS ROUTER (L3)` showing L2 MAC headers rewriting at `R1` while L3 IPs stay locked end-to-end.
  3. **NAT / PAT Overload:** `OUTBOUND PAT`, `RETURN TRAFFIC`, and `NO NAT (DROPPED!)` showing private `10.60.10.10:51422` translating to public `198.51.100.2:1024` (and ISP dropping untranslated RFC 1918 replies).
  4. **Spanning Tree (RSTP) Loop Prevention:** `ROOT ELECTION`, `AMBER BLK PORT`, and `LINK FAILOVER` (`BLK → FWD`).
  5. **HSRP / VRRP Gateway Redundancy:** `NORMAL (ACTIVE)`, `SW1 FAILS!` (`CORE-SW2` takes over `.1` & virtual MAC), and `PREEMPT RECOVERY`.
  6. **TCP 3-Way Handshake & Extended ACL:** `SYN → SYN-ACK → ACK` and `GUEST ACL DENY ✕` showing first-match top-down ACL evaluation.
- **Multi-vendor live config sync:** switch the synchronized config terminal between **Cisco IOS**, **Arista EOS**, **Juniper Junos**, and **HPE Aruba AOS-CX**—every step highlights the exact driving CLI lines for that vendor, with Play/Pause, Prev/Next step, `0.75× / 1× / 1.5×` speed, Copy config, and one-click **"Practice … in Live Bootcamp →"** handoff directly to the matching Bootcamp module.

## v82 — Dark mode (Dec 30, 2026)

James Reid in #network-atlas-feedback: "Dark mode would also be a nice feature." Ian: yes.

- **File ▸ Settings ▸ Appearance:** Light (the default), Dark, or Same as my computer. Also `Learn ▾ ▸ Appearance` on every screen, and "Dark mode" in the command palette. The choice is set before the first paint and kept wherever the browser lets the page save. The live app runs in a frame that may not save, so there it opens in light each time, and Settings says so.
- **How it works:** stylesheets keep their plain light colours. The build (`scripts/darkTheme.mjs`) writes each as `var(--d-…, light colour)`, and only the dark look gives those names a value, so the light look cannot change. A colour added later gets its dark partner by itself; exceptions go in `src/ui/dark.css`. Drawings with colours in the component use `paper()` (`src/ui/theme.ts`).
- **Everything follows:** maps, World (the city turns to night unless you chose a time of day), Data Center, floor plans, the diagram and the 3D views. Hardware, cable and LED colours stay true; the UniFi console stays white like the real one. Exports and printed pages stay on white paper.
- **Checks:** `tests/dark-theme.test.ts` (the light look equals the source, colour for colour), `tests/dark-mode.py`, and `ATLAS_THEME=dark python3 tests/readable-text.py`.

## v81 — Readable text everywhere (Dec 29, 2026)

James Reid in #network-atlas-feedback: "Text for each step in the learning path is incredibly hard to read." Ian: make the lesson names seen first, and fix every text that is hard to read, especially in the pop-up menus.

- **Learning path:** the lessons come first in each chapter as numbered rows, the next one is marked `Start here` / `Up next`, and "What you'll prove" follows them.
- **Cause:** the app's base button is light text on dark. A light panel that cleared a button's background without setting its colour got near-white words on white, and the base hover colour overrode panels that did set theirs. The hover colour now yields (`:where`), and light panels set their own quiet-text colour.
- **Pop-ups and menus** are nearly opaque, so the map no longer shows through the words. Pale greys, disabled buttons, VLAN / protocol / OSI colours (`src/ui/readableInk.ts`) and the Memory Arcade page were fixed the same way.
- **`tests/readable-text.py`** opens every screen, presses every button on it once, and opens the menu entries (not file pickers, exports or printing) at 1440 and 390 px. It also covers World buildings from the city to the inside, running traffic, two lessons and the first questions of two exams, and (1440 px only) the right-click menu and device panels. It fails if any text is under 4.5:1 (3:1 for large text and controls that are off), at rest or under the pointer, and also if a screen could not be opened. It does not judge text drawn inside pictures of hardware.

## v80.1 — Multi-Brand Live Bootcamp Bench: Cisco CCNA, Arista ACE-A, Juniper JNCIA-Junos & HPE Aruba ACSA (Dec 29, 2026)

Ian: "For Cisco bootcamps in networking ccna and ccnp, is it possible to have some sort of dynamic like that where all devices are in front of the users and each fundamental of networking is being taught they go step by step in configuring and learning the different aspects of the fundamentals in the bootcamp setting? And add don’t just limit it to Cisco but also if the user just wants a specific brand focus for their certification…"

- **Live Bootcamp Bench (`Learn ▾ ▸ Live Bootcamp Bench — CCNA, Arista, Juniper, Aruba`):** puts ONE persistent 11-device enterprise rack (`ISP`, `R1/R2`, `CORE-SW1/2`, `ACC-SW1/2`, `SRV-1`, `PC-1/2/3`) live in front of the learner from Module 1 through the final module—layering each networking fundamental onto the same gear instead of wiping the board between exercises.
- **4 Brand-Focused Associate Certification Tracks (`src/bootcamp/`):**
  - **Cisco CCNA 200-301** (IOS-XE · HSRP · 10 modules: CLI/SSH → VLANs → 802.1Q Trunks → LACP → Rapid PVST+/PortFast/BPDU Guard → SVIs → HSRP + live failover → OSPF Area 0 → Edge WAN + NAT/PAT failover → Extended Guest ACL & NTP/Syslog)
  - **Arista ACE-A** (Arista EOS · VRRP · 9 modules in real EOS syntax)
  - **Juniper JNCIA-Junos** (Junos `set`/`commit` · VRRP · 9 modules in real Junos syntax)
  - **HPE Aruba ACSA** (ArubaOS-CX · VRRP · 9 modules in real AOS-CX syntax)
- **Bootcamp Instructor Panel (`BootcampPanel.tsx`) & Reload-Safe Progress (`board.bootcamp`):**
  - **Learn & Build** (concept brief, why, key facts, Device #1 **By hand** + twin #2 **Load & tweak**, live check ticks, optional Apply device/module),
  - **Commands** (full brand-native explained commands per device with Open CLI, Load & tweak, Run section & Copy),
  - **Verify** (live end-to-end ping, `CORE-SW1`-off HSRP/VRRP failover, `R1`-off WAN failover, and Guest ACL block tests),
  - **"Start at any module"** checkpointing (pre-configures earlier modules cleanly as baseline so learners can start at Module 1 or jump straight to HSRP/VRRP, OSPF, or ACLs), plus **Switch brand (`⇄`)** anytime.

## v79 — 4-Site Remote WAN Ring, Bidirectional SD-WAN Failover & Guide Load-and-Tweak (Dec 29, 2026)

Release 2 of Ian’s real-world hands-on builds request ("let’s build an sdwan network or let’s build a ring for our 4 remote locations … load commands from an already configured switch and tweak it"):

- **New scenario: 4-Site Remote WAN Ring (`remote-ring`, `src/planner/scenarios/ring.ts`):** four remote locations (`Site A North`, `Site B East`, `Site C South`, `Site D West`) wired in a closed single-mode fiber ring (`A ↔ B ↔ C ↔ D ↔ A`) with `/30` WAN links, Loopback0 router-IDs (`10.255.5.1–.4`), OSPF Area 0, passive LAN interfaces, opposite-side primary & DR servers (`Site A` + `Site C`, ECMP), and multi-vendor builds (**Cisco IOS-XE**, **Arista EOS**, **Juniper Junos**). Includes live ring-break and router-loss failover drills proving traffic reroutes automatically around the surviving arc.
- **Bidirectional SD-WAN failover fixed (`src/net/topology.ts`, `src/planner/scenarios/sdwan.ts`, `src/learn/howtos.ts`):** `tunSrcUp` now checks the actual physical interface owning an IP-sourced tunnel (`tunnel source <ip>`) instead of "any port up", and `HQ-FW` tracks each branch’s primary tunnel with IP SLA so cutting `BR1-FW ↔ ISP-A` or powering off `ISP-A` fails over cleanly in both directions over `Tunnel2` / `ISP-B`. Added a live ISP-A failover drill to the SD-WAN guide.
- **Load & tweak across multi-site How-To guides (`src/ui/configClone.ts`, `GuidePanel2`, `HowToLibrary`):** `suggestCloneSource` pairs sibling devices (`SITEB/C/D-RTR → SITEA-RTR`, `BR2-FW → BR1-FW`, `SITE2-RTR → SITE1-RTR`, `CORE-2 → CORE-1`, `D-SW2 → D-SW1`, etc.) and surfaces **Load & tweak from `<peer>`** on both the **Commands** tab and **Steps** cards once the template device is configured, with OSPF local-site subnet tweak/conflict checks. Featured **4-Site Remote WAN Ring** and **SD-WAN** right at the top of the Real-world builds library.
- **DC-FW ACL check tightened (`src/places/handsOn.ts`):** verifies target destination subnet and port (e.g. TCP 443 → `10.21.50.0`) so wrong ports or open-to-`any` rules stay red.

## v78 — Real-world hands-on builds, explained Commands tab & Clone-and-Tweak CLI (Dec 28, 2026)

Ian: "I want the user to be guided to build [the bank / airport / real-life situations] from scratch so it becomes muscle memory … full commands for each device and what they accomplish … how they can load commands from an already configured switch and tweak it to match its department and needs."

- **Unified "Real-world builds & how-to guides" library** (`Learn ▾ ▸ Real-world builds — Bank, Airport, SD-WAN…` and `Learn ▸ How-to guides…`): brings the 3D Real Places (**Downtown bank**, **City hospital**, **City airport**) together with all 17 multi-vendor architecture builds (**SD-WAN**, Multi-site VPN, Dual-ISP, BGP TE, MPLS L3VPN, EVPN, AI Pod, Complete network build, Capstone, etc.).
- **Build from scratch (Hands-on) mode on Bank, Hospital, and Airport** (`src/places/handsOn.ts`, `PlacePanel`): each stage stages the switches/routers/firewalls unconfigured on the 2D map with live checks (`VLANs`, `Trunk uplinks`, `LACP`, `SVIs & HSRP`, `OSPF`, `NAT`, `DHCP`, `IPsec tunnels`, `ACLs`). Guides **Device #1 by hand** for muscle memory (`EDGE-1`, `CORE-1`, first department switch) and **Load & tweak** for twins and extra department switches (`EDGE-2`, `CORE-2`, remaining floor/department switches). **Quick tour** (one-click 3D auto-build) stays right beside it.
- **Full explained `Commands` tab per device** (`src/learn/deviceCommands.ts`, `DeviceCommandsView`): added to `PlacePanel` (**Build / Rooms / Test / Commands**) and to all 17 How-To guides in `GuidePanel2` (**Steps / Commands**). Groups every device's vendor-true configuration (IOS/IOS-XE, Junos `set`, EOS, NX-OS, FortiOS, PAN-OS, Aruba) by networking job with what each section and command line accomplishes in plain words, plus **Open CLI**, **Load & tweak**, **Run section**, and **Copy**.
- **"Load & tweak from another device" inside the bottom CLI** (`src/ui/configClone.ts`, `LiveManage`): in `Paste config`, pick any already-configured peer (`Load from:`) to pull its clean config script, inspect **What to change** (hostname, Loopback0/router-ID, SVI/routed/tunnel IPs, HSRP/STP priority, department access VLAN, duplicate DHCP pools), and get live **pre-paste conflict warnings** before running lines.

## v77 — the CLI at the bottom, opened by a click (Dec 27, 2026)

Ian: "the cli is by default pinned down at the bottom and opened to cli when the user clicks on different network devices … make sure we're not removing functionality … good amount of tabs … nice and tidy."

- **One bar across the whole window**, under the device tray and the Configure panel. At rest it is 36 px. A click on a switch, router, firewall or access point opens its CLI there; a computer or server gets its Command Prompt / Terminal, one session with its Desktop tab (output, login and `--More--` page; each keeps its own half-typed line).
- **Tabs, reorganised, none removed:** CLI first, then Events, Simulation, PDUs / Scenarios, Check results, Test & tools. Inside the CLI: one tab per device (a clicked device is a preview, a used one stays; sessions and half-typed lines are kept) and four tools, one row at a time: Quick commands, Ports, Paste config, Device.
- **A click never takes the keyboard:** Delete and the arrow keys still act on the map. Enter on the selected device, a click in the CLI or a CLI button starts typing. Drags, double-clicks, armed tools, held cables and Simulation mode do not open it.
- **View ▸ CLI**: at the bottom (default), or in the side panel with a second console at the bottom (the arrangement before v77, whole), and "Open the CLI when I click a device". × hides the bar, Ctrl/⌘ J brings it back. Phones keep the full-screen CLI and have no bar; View ▸ Bottom dock opens every tab there, as before.
- The map refits when the panel opens or closes, also after a trip to the Data Center, unless the learner chose the camera; then the clicked device is only kept in view. The Configure panel scrolls as a whole while the panel is open.
- **Also fixed:** a double-click on a device in the 2D map opens its 360° view again (the drag capture swallowed it); the floating device card no longer lands a tray's width to the right of the free spot it chose; a press during the opening fit no longer leaves the map half-fitted.

### v77.4 (Dec 28, 2026)

- Undoing past **New workspace** or another lab after deleting everything brings the previous lab back fitted (`hist.orphan`), instead of leaving devices off the starting view or in the other lab's camera.
- **File ▸ Restore previous workspace** fits the restored lab too, and carries its swap flag into Undo / Redo.
- Repaired `tests/device-quality-days2-5.py`: waits for the map and device box to stand still after resizing back from phone width, clicks the chassis faceplate clear of ports, and verifies the opened dialog matches the device.

### v77.3 (Dec 28, 2026)

- Phones: a computer's Desktop opened from one of its ports is the full-height sheet too.
- Undoing and redoing the first device on an empty map leaves the camera where it was.

### v77.2 (Dec 27, 2026)

- Fit shows every device of every lab, with its name: names keep their size on screen, so the fit leaves room for them; the tall GB300 racks fit too; nothing lies under the tool rail. The four sample boards open fitted as well.
- One Undo after loading a lab goes back to the board before, fitted; it took two (the lab's own tidy was a step). Undo of an ordinary step, however big, keeps the camera. Jumping to another lab in the change history fits it too.
- Phones: the guide card opened from its **Guide** button stands above the device's toolbar. The CLI sheet has a real terminal (it was three lines), its tips below, readable tabs with **Done** always in reach, and in Safari the device's card on top again. A computer's Desktop (command prompt, IP settings, browser) is a sheet of the same size; it opened under the device tray, below the fold. **Done** goes back to the map. The welcome-back card starts below the tool rail.
- Desktop: the selection toolbar no longer hops while panels open or close; closing Configure draws the wider map in the same frame; dragging the bottom panel taller keeps a fitted map fitted; the guide card starts past the tool rail; opened by hand, it stays open for the next device.
- Tried on an iPhone 17 Pro simulator (iOS 26.2, WebKit) with real taps and the on-screen keyboard, in the same engine at 1440×900, and in an Android 14 WebView.

### v77.1 (Dec 27, 2026)

- A lab opens on the Fit view: the opening fit could frame the spots the gear was sliding away from, and left devices below the map's edge.
- Phones: the guide card makes room for a device's toolbar, and its **Guide** pill sits above the device tray instead of behind it.
- A password half typed in a PC prompt that is then closed goes away when the login ends. A CLI bar closed with × stays closed when a page loaded narrow is widened.

## v76 — real places: a bank, a hospital and an airport (Dec 26, 2026)

Ian asked for whatever a competitor's reel ("Let's build a network for a bank") shows that Atlas did not have. The buildings, room plans, addressing and wording are our own.

- **Three places, built step by step** (`src/places/`): start screen, **Labs ▸ Build a real place**, the empty World and Search. Each opens as an empty 3D building and grows in nine steps to 170–220 devices, with a device counter. The design is made once; a step patches only what it adds, so a learner's own edits stay.
- **Buildings that look the part**: columns, an ambulance bay and helipad, a terminal with a tower and aircraft; rooms furnished for their use. The guide tours the rooms in 3D.
- **Rooms tied to VLANs**: each room carries its VLAN and colour in 3D; the guide says what it may and may not reach, read from the device's own list.
- **Plain questions**: "Can a guest reach the vault?" sends real traffic, draws the way in 3D or on the map, stops where it was stopped and names the exact line. **Analyze ▸ Ask** does it on any map.
- **Break something**: switch off EDGE-1 or CORE-1 and ask again; OSPF and HSRP find the other way.
- **Add many devices at once** (Insert, a switch's menu, Search): named, cabled, in a VLAN, addressed by DHCP, in rings around the switch.
- The 2D map zooms out further on boards of 121 to 400 devices, so all of it fits. A running-config no longer prints a `transceiver dac…` line its own CLI refuses. The multi-site plan text said IKEv2 where the lab types IKEv1. The diagnosis no longer calls a passive OSPF interface a fault when the two routers are neighbors over another link, and no longer crashes on a tunnel whose far side is gone.

## v75 — Breakout mode and the cable must agree
Released 2026-12-25, together with v74. Follows from the two breakout-mode items left open in v74 (Ian, Dec 25: "Let's do it"). 2,573 unit tests and all 98 browser scripts pass.
- **A normal cable in a split port** is now a down link, as on a real switch, and the reason gives the command that joins the port again (`no hw-module breakout`, `no interface breakout …`, `no speed`, `delete chassis … channel-speed`, `nv unset … link breakout`, SONiC `1x100G`). Automatic turns the mode off for you; in Manual, you do.
- **A breakout cassette** (fiber enclosure, MPO trunk on the back) now needs breakout mode on the port at the other end of the trunk, also through an MPO adapter panel. Automatic sets it when you plug the trunk or change the cassette. The lanes run at the speed of the module, so a 40G SR4 gives 10G lanes.
- **Saved boards (`LAYOUT_REV` 5):** the mode is matched to the cable when an old board opens, so links that were up stay up, and a note on the map says what was changed.

## v74 — Typing that keeps up, and big labs that stay smooth
Follows from the open list of v73 (Ian, Dec 25: "Fix open"). Released together with v75.
- **CLI typing (`setLineAndCaret` in `src/ui/cliKit.tsx`):** letters typed right after Ctrl+U, Ctrl+W, Ctrl+A or Ctrl+E came out in the wrong order on a slow computer ("w clocksho"), because the cursor moved a moment too late. It now moves before the next key arrives, in every terminal of the app.
- **Modules Automatic fitted (`Device.autoOptics`):** Automatic remembers which modules it put in. Once the cable is gone, such a module makes room for the next cable, so a port last used at 40G no longer holds the next 100G link at 40G. A module you chose yourself always stays.
- **Very large worlds:** the freeze when you open a CLI in a world of 2,000 devices is about half as long, and changing a port on a core switch is quicker. Device names are placed in short steps, cable routes are kept when only a port changes, and power cords are looked up once.
- **Rack elevation:** a big pod beside the docked tray opens as simple silhouettes (3,100 shapes instead of 22,500). Faceplates come back when you zoom in.

## v73 — Breakouts at the right speed, light at the rated reach, and five more browser tests that run
Released 2026-12-25. Follows from the open list of v72 (Ian: "Let's fix them"). 2,564 unit tests pass and 94 of 98 browser scripts pass; `bigworld`, `zoom`, `camera3d` and `cli-direct-terminal` fail, as they did on the version before.
- **Breakout speeds (`src/cabling.ts`, `src/liveGuide.ts`, `src/net/optlink.ts`):** the module sets the speed of the legs, not the harness. A 40G SR4 feeds 10G ports, a 100G SR4 feeds 25G ports, a 400G DR4 feeds 100G ports. A leg of another speed is refused with the module to use. Automatic cabling picks the right one, so a 100G port can now feed 10G ports.
- **Breakout mode:** the lab asked the wrong device for it when the slow end was a switch, and not at all when it was a server. Now the fast port needs it, as on a real switch. Automatic cabling and Quick link set it and say so; by hand, you do. NX-OS, Junos and EOS take the command with the cable already in.
- **Light levels:** every module now links cleanly at the reach it is rated for, on every fiber it is rated for. This fixes 100G ZR4 at 80 km, 40G SR4 at 150 m, 200G SR4 at 100 m, 10G SR at 400 m from a 25G port, and 400ZR / 800ZR on long spans. Past what a coherent module can do alone, the lab assumes optical amplifiers in the line and says so. 25G BiDi pairs and other matching modules of different types no longer show "no light" while the link is up.
- **Saved boards (`LAYOUT_REV` 4):** old boards with a breakout keep their links; the map says what was set.
- **Workspaces that would not open:** changing a module on a cabled port, or some cables on OCP switches, could make the saved workspace refuse to open after a reload. It now opens, and the cable shows as a down link with the reason. A workspace lost this way is restored from its recovery copy.
- **Phone and map:** the Project Studio heading no longer runs off a phone screen; ports no longer disappear by chance when a mid-size lab is fitted to the window.
- **Open layout JSON** reads the file that Download layout saves. It used to refuse it.
- **Lesson and table** on splitting a port now teach both splits.

## v72 — Optics & Fiber lessons, and modules you can fit by hand
Released 2026-12-23 after Ian's approval. 2,521 unit tests pass and 40 of 45 browser tests pass; `cable-ux`, `builder`, `navigation`, `diagram` and `portcard` fail, as they did on the version before. Open lab errors are listed in `HANDOFF.md`.
- **Automatic or Manual fitting (`src/fitMode.ts`, `src/fitting.ts`, `src/ui/optics/`):** Automatic works as before: plug a cable and the right modules are fitted. In Manual a cable does not go into an empty cage. The module picker opens with the modules that cage takes, the suggested one and why, what was ruled out and why, and the cable to plug next. Nothing here decides compatibility itself: `acceptsCable`, `plugCable` and `opticsForPort` still do. "Automatic connection" and Quick link stay automatic in both modes.
- **Modules tab in the device tray:** click a module and then a cage, or drag it. Only modules that fit a cage on the board are listed. The port card and the port menu open the same picker.
- **Guides:** a cabling step lists its modules and cables and ticks them from the board. How-to and build guides start with their links in place, so a cabling step now offers "Connect them myself": it unplugs that step's links and "Do it for me" puts back whatever is left.
- **Optics & Fiber (`#optics`, Learn menu, search):** 12 short lessons with a quick check and sources, a "Which module?" chooser by speed and distance, the module catalogue, and the library's devices by speed. Tables are read from the simulator's own data.
- **Fixed:** near-white headings and names in the inspector (since v69); the "?" explain button, the Copy/Restore section in Projects and the "Check my setup" result were off screen, squashed or hidden (the `explain`, `clipboard` and `check` browser tests).

## v71 — Learning Path Auto-Progress on Live `ping` & Day-One Lesson 10 Unsaved Router Fix
Resolved both Learning Path (`Day one → Expert`) issues reported by James Reid in `#network-atlas-feedback`:
- **Live `ping` / `tracert` / `traceroute` Auto-Progresses Active `onDemand` Verification Steps (`src/learn/howto.ts`, `src/ui/GuidePanel2.tsx`, `src/ui/commandBus.ts`, `src/ui/DesktopTab.tsx`, `src/LiveManage.tsx`, `src/ui/BottomDock.tsx`, `src/ui/buildGuideHowTo.ts`, `src/learn/dayOne.ts`, `src/Builder.tsx`):** Subscribed `GuidePanel2` to post-execution `onCommand(deviceId, line, output)` via `commandMatchesVerifyStep` + `probeOutputSucceeded` so running a succeeding `ping` / `tracert` / `traceroute` probe in **Desktop ▸ Command Prompt / Terminal**, **Device CLI**, **Bottom Dock Console**, **`Type it in the shell`**, or **Quick Ping / Simple PDU** (on completion in Realtime or at playback end in Simulation mode) automatically completes the active `onDemand` verification step (Day-One Lessons **4, 5, 6, 8, 11, and 12** and on-demand CLI verify steps) and awards hands-on learner credit (`by you`) without forcing a redundant click on **Check** — while rejecting wrong-IP pings, loopback/hostname/SVI self-pings, unrecognized OS flags, and 100%-loss / TTL-expired probes (`tests/dayone-ping-save-feedback.test.ts`, `tests/dayone-ping-save-feedback.py`).
- **Day-One Lesson 10 (`Save your work and what's next`) Starts Unsaved at `0 of 1 done` (`src/learn/dayOne.ts`, `src/learn/howto.ts`, `src/Builder.tsx`, `src/ui/GuidePanel2.tsx`):** Added `keepUnsaved` on `day1-save` so `Builder.replace()` (including project backup restores while Lesson 10 is open) preserves `R1`'s intentional unsaved running-config changes (`r1.net.saved === false`) instead of normalizing startup-config via `asSaved()`. Lesson 10 now opens at **`0 of 1 done`** on `Save the router's configuration` (never pre-completed at `"1 of 1 done · 0 by you"`), transitions to **`1 of 1 done · 1 by you`** when the learner runs `copy running-config startup-config` or `write memory`, and resets `R1` cleanly on **Start over** and **Practice again ↻**.

> **Correction (2026-12-23):** the v71 release note listed only the browser tests that passed. `check` and `clipboard` were failing at that time. Both had been failing since at least v69 (not caused by v71); fixed in v72.

## v70 — Full Brand & Model CLI Command Fulfillment Across All 24 CLI Flavors & 177 Device Specs
Fulfilled operational, configuration, hardware/DOM, security, wireless, optical, OOB serial, and AI/GPU host CLI command sets across **every brand and model in Network Atlas (`177` datasheet specs / `132` standalone models / `24` active CLI flavors)**, backed by a deterministic 3,400+ command fulfillment harness:
> **Correction (2026-12-23):** "every" was too strong. The harness runs a hand-picked command list per model (3,437 runs, none refused); it does not compare against each vendor's full command reference, so commands outside those lists may still be missing. The v70 release note also left out that the `explain` browser test was failing. It had been failing since at least v69, and is fixed in v72.
- **Cisco IOS / IOS-XE, Catalyst 9800 WLC, Cisco NX-OS & Arista EOS (`src/cli/ios.ts`, `src/cli/show.ts`, `src/cli/v34b.ts`, `src/cli/intents.ts`):** Fixed an uncaught `TypeError` crash on `show ip ospf database` when OSPF is unconfigured and eliminated an $O(N^3)$ bottleneck in `showIpIntBrief` on 240-port modular chassis (`C9407R`, `Nexus 9508` — `9.5s → <5ms`); added IOS-XE `show switch detail`, `show interfaces switchport`, `show mac address-table count`, `show processes cpu|memory [sorted]`, `show line`, `show storm-control`, `show monitor session all` + `monitor session` SPAN config, and `show platform software status control-processor brief`; added Catalyst 9800 WLC `wlan <profile> <id> <ssid>` submode (`client vlan`, `security wpa psk|wpa2|wpa3`, `no shutdown`) rendered in `show running-config` and pushing live SSIDs to joined Cisco `CW9166I` APs plus `show wireless tag policy|site summary`, `show wireless profile policy summary`, and `show [wireless] mobility summary`; added NX-OS `vpc domain <id>` (`peer-keepalive`, `role priority`, `system-priority`, interface `vpc peer-link` / `vpc <id>`, `show running-config` & `mlag` intent), `show vpc [brief|peer-keepalive|consistency-parameters global]`, 2-word `feature nv overlay` / `feature mpls ldp` / `nv overlay evpn`, `show isis adjacency`, `show system resources`, and `show hostname`; and added Arista EOS `show mlag detail`, `show hostname`, and `show extensions`.
- **Cisco IOS XR, Juniper Junos / EVO, HPE Aruba AOS-CX, SONiC & NVIDIA Cumulus NVUE / NVOS (`src/cli/{iosxr,junos,aruba,sonic,nvue,appliance}.ts`):** Expanded IOS XR (`ASR 9001`, `ASR 9902`, `Cisco 8808`) with candidate `vrf`, `mpls ldp`, and `router hsrp|vrrp` submodes (`show commit changes diff` + `show running-config`) plus `show environment`, `show redundancy`, `show route summary|ipv6`, `show bgp vpnv4|l2vpn evpn|ipv6`, `show ospf database`, `show mpls ldp|forwarding`, `show l2vpn xconnect`, `show vrf all`, `show ntp status`, `show processes cpu`, `show memory summary`, and `show users`; expanded Junos / Junos EVO (`EX`, `QFX`, `MX`, `PTX`, `SRX`) with `show system users|processes|storage|memory|ntp|boot-messages`, `show chassis fpc|routing-engine`, `show interfaces descriptions`, `show route summary|forwarding-table|table inet6.0`, `show bgp neighbor`, `show ospf database`, `show mpls lsp`, `show ldp|rsvp neighbor`, `show evpn instance`, `show ipv6 neighbors`, and `show firewall`; expanded HPE Aruba AOS-CX (`CX 6100/6300M/8325`) with `router isis`, `ipv6 address`, `bfd`, `vrf`, and `show module|inventory|interface status|interface description|lacp interfaces|vsx status|ipv6|cdp neighbor-info|isis|bfd|vrf|access-list|capacities|clock|user-list`; expanded SONiC (`Wedge 100BF/400/400C`, `Minipack/2/3`, `OMP800`) with `docker ps|stats`, `show ipv6 bgp summary`, `show ndp|vrf|acl table|acl rule|pfc counters|queue counters|watermark|ntp|clock|uptime|users|processes|reboot-cause|services|environment`, and `sudo config vrf|acl|sflow`; and expanded NVIDIA Cumulus NVUE (`SN5600`) & NVOS (`Quantum-X800 Q3400`, `GB300 NVSwitch`) with `nv show system cpu|memory|reboot`, `nv show platform transceiver`, `nv show bridge domain`, `nv show vrf|router ospf|isis|bfd|qos pfc|evpn|lldp|service|acl`, and InfiniBand `ibstat` / `ibswitches` / `ibhosts` / `ibnetdiscover` / `perfquery`.
- **Palo Alto PAN-OS, Fortinet FortiOS / FortiSwitchOS, Cisco FTD, F5 TMOS, Cisco ISE, Cradlepoint NetCloud, MikroTik RouterOS v7, Ciena Optical, OOB Console & Host / AI GPU Shells (`src/cli/{firewall,ftd,platforms,ciena,opengear,complete,coach,assist,terminalKeys}.ts`, `src/hostShell.ts`, `src/manage.ts`):** Added PAN-OS `show system resources|disk-space|software status`, `show interface hardware|logical|management`, `show routing summary|fib|protocol bfd`, `show mac|lldp|vlan|zone|session info|vpn tunnel|ntp|clock|jobs|counter global`; FortiOS `get system session status|ntp|dns`, `get hardware nic`, `get router info routing-table summary`, `get router info isis|bfd neighbor`, `get vpn ike gateway`, `get firewall policy`, `diagnose sys top|ip arp list|netlink interface list|firewall iprope list`, and FortiSwitchOS `get switch interface|vlan` + `diagnose switch trunk|mclag|poe`; Cisco FTD CLISH `show cpu|memory|disk|ntp|time|clock|processes|failover|access-control-config|ipv6|arp|vpn-sessiondb` + `?` help + interactive `expert` Linux shell (`snort -V`, `pmtool status`); F5 BIG-IP `tmsh` `show /sys cpu|memory|clock|license|performance|failover|connection`, `show /cm sync-status`, `show /net vlan|arp|trunk|lldp-neighbors`, `show /ltm node|monitor|persistence`, `list /sys|/auth`, and interactive `bash` (`bigstart status`); Cisco ISE 3.3 `show ise sessions|posture|trustsec` + ADE-OS `show clock|cpu|memory|disks|inventory|udi|ports|repository|backup|restore|crypto`; Cradlepoint NetCloud `status vpn|bgp|ospf|dhcp|firewall|gps|wifi|ntp` + `devices|interfaces|wan|lan|dns|lldp|log|uptime|version`; MikroTik RouterOS v7 `/system clock|health|license|package|ntp`, `/user`, `/log`, `/interface ethernet|bridge|vlan|bonding|vrrp|wireguard|gre`, `/ip neighbor|dhcp-server|pool|firewall filter|mangle|connection|service`, `/ipv6`, `/routing bgp|ospf|isis|bfd`, and `/export` sync; model-scoped completion trees across Ciena SAOS 10 / Waveserver 5 / 6500 RLS (`show shelf|amp|osc|ntp|users`) / Polatis 7000n OCS (`show version|inventory|ports|alarms`), Opengear `ogcli` + `pmshell -l`, ZPE Nodegrid, and UniFi / Aruba / FortiAP / Cisco APs; Linux `route -n`, `arp -a`, `ss -tulnp`, `uptime`, `free -h`, `df -h`, `lscpu`, `lspci`, embedded phone/camera shells, and NVIDIA GB300 / Grand Teton `nvidia-smi`, `nvidia-smi topo -m`, `ibstat`, `ibv_devinfo`, and `nvsm show health` (`src/cliParityAudit.ts`, `tests/all-brands-cli-fulfillment.test.ts`).

## v69 — Progressive Workspace & Learn Menus, Floor Plans Inside Project Studio & Blank-Canvas Auto-Tuck
Streamlined workspace navigation, `Learn ▾`, `Project Studio`, and `Build workflow` so learners progress naturally without losing work or having panels block the canvas:
- **Progressive Top Workspace Bar & `Plans` Inside `Project Studio` (`src/ui/navOrder.ts`, `src/motion/workspaceHistory.ts`, `src/main.tsx`, `src/ui/studio/ProjectStudio.tsx`, `src/plans/PlansView.tsx`):** Reordered the top workspace bar left-to-right from core lab to scale-out and certification (`Learn ▾` → **`Network Builder`** → `Data Center` → `World` → `Project Studio` → `Exam Center`), moving **Floor Plans (`#plans`)** into **Project Studio** (`Studio` ↔ `Floor Plans` rail switcher, `Step 1 · Plan` `Floor Plans & Takeoff` launcher, `Project Studio ▸ Plans` breadcrumb, and `← Project Studio` return pill).
- **4-Stage Progressive `Learn ▾` Menu (`src/ui/navOrder.ts`, `src/main.tsx`):** Grouped all 14 learning tools into four clear stages: `01 · Start & Guided Path`, `02 · Hands-On Labs & Practice`, `03 · Memorize & Reference`, and `04 · Certify & Settings`.
- **Blank-Canvas Auto-Tuck Without Cancelling + Clarified `Build workflow` (`src/Builder.tsx`, `src/motion/boxSelect.ts`, `src/ui/GuidePanel2.tsx`, `src/builder-workflow.css`):** Clicking blank space in `Network Builder` (`2D map`, `Diagram`, `Data Center`, or `3D`) now automatically minimizes/tucks away open menus and drawers (`Build workflow`, Device/Port Inspector & CLI, floating `BottomDock`, `GuidePanel2` to its slim progress rail, `Mission` to a slim rail while keeping `MissionGuide` mounted, `Guided exercises`, `Academy`, `Protocol Lab`, `Skill drills`, `CCNA study plan`, `Career path`, `Assistant`, `Traffic generator`, `Path inspector`, `Inspect tables`, etc.) **without cancelling any state**, surfacing a 1-click `↶ <Panel>` resume pill at the top-right of the canvas. Also fixed dark-on-dark heading contrast inside `#builder-workflow`, un-buried `Stack devices` & `Cable inspector`, and linked `Start wiring practice` + `Guided exercises` directly under `Labs` (`tests/progressive-menus.test.ts`, `tests/progressive-menus.py`).

## v68 — Direct-Click Interactive CLI Terminal, Real-Life `--More--` Pager & Synced Prompt Bar
Every CLI console in Network Atlas now behaves like a real hardware terminal when clicked directly, while keeping the bottom prompt bar (`Explain`, `Execute`, and `Next:` suggested commands) synchronized in real time:
- **Click & Type Directly Inside Any CLI Screen (`src/ui/cliKit.tsx`, `src/LiveManage.tsx`, `src/ui/BottomDock.tsx`, `src/ui/DesktopTab.tsx`, `src/main.tsx`):** Clicking anywhere inside the dark CLI terminal (Device Inspector `CLI` / `Live manage` across all 24 CLI flavors, Bottom Dock `Console`, Host `Desktop ▸ Command Prompt / Terminal / Device Shell`, and Classic Lab `Console`) focuses a live inline prompt right inside the terminal while preserving drag-to-select text copy (`Ctrl/⌘+C`). Everything typed in the terminal mirrors live into the prompt bar underneath (and vice versa), so **Explain**, **Execute**, quick telemetry chips, and **Next:** suggested command buttons work seamlessly from either surface.
- **Real-Life `--More--` Paging & Terminal Keybindings (`src/cli/terminalKeys.ts`, `src/Builder.tsx`):** At `--More--`, **Space** / **PageDown** advances a full screenful (`23` lines by default), **Enter** / **ArrowDown** advances **1 line**, **q** / **Esc** / **Ctrl+C** quits immediately, and modifier/copy keys (`Shift`, `Ctrl`, `Alt`, `⌘C`) never abort `--More--` (also fixed `Builder.tsx`'s canvas Spacebar-pan guard so Spacebar is never swallowed inside docked consoles or drawers). Added immediate **`?`** context help (prints matching options while preserving your partial command on the prompt line), `Ctrl+C` interrupt, `Ctrl+Z` exit-to-exec, and readline shortcuts (`Ctrl+A`, `Ctrl+E`, `Ctrl+U`, `Ctrl+W`, `Ctrl+L`).
- **Multi-Vendor Paging Controls (`src/manage.ts`, `src/cli/{iosxr,junos,aruba,sonic,firewall}.ts`):** Added `| no-more`, IOS XR & SONiC `vtysh` `terminal length <0..512>`, Junos `set cli screen-length <0..512>`, HPE Aruba AOS-CX `no page` / `page`, PAN-OS `set cli pager off` / `on`, FortiOS `config system console` → `set output standard` / `more`, and remote `--More--` paging over host `ssh`/`telnet` sessions (`tests/cli-direct-terminal.test.ts`, `tests/cli-direct-terminal.py`).

## v67 — Walk-me-through guided mode for every guide step
Between Hint and Do-it-for-me: each step now offers **Walk me through**, which reveals that step's answer (what to type, where to click), navigates to and highlights its target, then carries the learner step-by-step with ← Back / Next step → through the guide — auto-advancing as steps check out. It never applies anything itself, so walked steps keep full learner credit (`src/learn/walkthrough.ts`, `src/ui/useGuide.ts` `reveal`, `src/ui/GuidePanel2.tsx`, `tests/walkthrough.test.ts`). (Different from the v30 procedures "Walk me through it" hands-on walkthroughs, which track physical procedure steps for career Hands-on badges.)

## Diagram preview — move, connect and inspect on the logical board

- Every board device appears by default, including patch panels and power equipment. Tilted, high-contrast symbols show the type at a glance. Group similar devices is optional; click a group to expand it.
- Drop equipment directly onto the Diagram, drag one device or a selection, or use Hand/Space to pan and touch to pinch-zoom. Tidy and manual placement affect the logical layout only, leaving the 2D map intact.
- Select a cable to highlight it, or choose actual compatible ports to connect equipment. Patch segments and service cords are selectable without treating them as routed network hops.

## v66 — Daily All-Device CLI↔UI Excellence Plan, Multi-Vendor CLI→UI Sync & Memory Arcade (`#arcade`)
Systematic 177-device CLI↔Engine↔UI parity plus a dedicated new recall & games workspace:
- **Continuous 14-Day All-Device CLI↔Engine↔UI Plan & Audit Harness (`docs/DAILY-EXCELLENCE-PLAN.md`, `src/cliParityAudit.ts`, `tests/cli-ui-parity.test.ts`):** Pairs the 14 daily hardware cohorts (`177` total specs / `129` selectable models across `24` active CLI flavors) with automated status, `ConfigTab` → vendor CLI translation (`fromIosLines`), and `runLiveCli` → `Device` state parity checks (`0` gaps across all `129` selectable models).
- **Multi-Vendor CLI ↔ Logical Engine ↔ UI Sync (`src/cli/firewall.ts`, `src/cli/platforms.ts`, `src/cli/iosxr.ts`, `src/cli/intents.ts`, `src/ui/ConfigTab.tsx`, `src/ui/InterfacesTable.tsx`):** Fixed two-way FortiOS `set/unset description` & `set/unset status`, PAN-OS `comment`/`link-state` on `commit`/`delete`, MikroTik RouterOS `/interface ethernet set` `comment=`/`disabled=`, F5 TMOS `modify /sys global-settings hostname` & `modify /net interface`, Cradlepoint NetCloud `route add` & leading `/config/...`, `vendorLabel` across F5/ISE/NetCloud/RouterOS, and IOS-XR interface port hints; upgraded `InterfacesTable` and `ConfigTab` so CLI-configured **Loopbacks**, **SVIs**, **Port-Channels**, **GRE/IPsec Tunnels**, **VXLAN (`Vxlan1` / `nve1`)**, **Interface-mode OSPF**, **BGP**, **EIGRP**, **IS-IS**, **RIP**, **VRFs**, **HSRP/VRRP/GLBP**, and **IPv6** appear live in the UI Inspector.
- **Memory Arcade (`#arcade` — `src/learn/memoryArcade.ts`, `src/ui/MemoryArcade.tsx`, `src/ui/memory-arcade.css`):** A dedicated learning & recall workspace (`Learn ▾ ▸ Memory Arcade` & `⌘K` Universal Search) featuring **16 Visual Memory Hooks & Mnemonics** (with 1-click quick checks and direct lab launches), **Match Blitz** (6-pair memory/speed-match across 5 decks), **Sequence Builder** (OSI, OSPF states, BGP best-path, AD, DHCP DORA, STP), and **CLI Rosetta Reflex** (multi-vendor command translation).

## v65 — Universal & per-screen search across all screens, labs & guided lessons
Finding any lab, guided lesson, protocol comparison, device, CLI command, or study topic now takes a couple of keystrokes from anywhere in Network Atlas:
- **Universal Top-Bar Search & `Ctrl/⌘ K` on every screen (`src/search.ts`, `src/CommandPalette.tsx`, `src/main.tsx`, `src/Builder.tsx`):** A persistent **Search (`⌘K` / `Ctrl K`)** button in the top workspace bar (plus `Search all (⌘K)` on the Start Screen) and `Ctrl/⌘ K` shortcut now open the Spotlight Command Palette in place across **every screen** (Start Screen, Guided Exercises catalog, Classic Lab, World, Plans, Network Builder, Data Center, Project Studio, and Certification Exam Center), indexing all **67 Guided Exercises**, **12 Day-One Guided Lessons**, **built-in Lab Topologies**, **16 Protocol Labs**, **How-to Guides**, **Missions**, **Troubleshooting Academy Tickets**, **Skill Drills**, **Exam Tracks**, **Field Handbook Cards**, and live **Board Devices/Ports/VLANs**, with category scope chips (`All`, `Exercises & Lessons`, `Labs`, `Guides & Reference`, `Board & Actions`) and protocol/standard synonym matching (`802.3ad` ↔ LACP, `dot1q` ↔ 802.1Q trunk, `fhrp` ↔ HSRP, `evpn` ↔ VXLAN).
- **Dedicated fast inline search inside every screen (`src/ui/SearchBar.tsx`, `src/ui/search.css`):** Added instant inline search bars (with match counts, `Esc` clear, `Enter`-to-open, and sandbox-safe markup) to **Guided Exercises** (both the full-page catalog with difficulty pills and the in-Builder Exercise panel), **Guided Lessons & Learning Path** (`LearnPath` auto-expanding matching chapters + `GuidePanel2` step filter), **Start Screen** (live quick-finder across labs, lessons & exercises), **Projects** (searchable built-in lab library + recent projects), **Protocol Lab**, **Troubleshooting Academy**, **Career Path**, **Skills**, **Skill Drills**, **CCNA Study Plan**, **Certification Exam Center** (topic/keyword question filter), **Project Studio** (Design / Materials / Build / Execute phase filter), and **Data Center** (`Cable schedule` filter).

## v64 — CCIE Enterprise Infrastructure v1.2: 16 singled-out protocol labs & 23-node full-stack lab
Every technology in the CCIE Enterprise Infrastructure v1.1/v1.2 reference architecture can now be practiced both **one protocol at a time** in focused Guided Exercises and **all together** in the 23-node full-stack topology:
- **16 singled-out CCIE EI protocol exercises (`src/exercises/ccieTrack.ts`, `src/ui/LabGuide.tsx` `CCIE EI` filter & catalog track, `67` Guided Exercises total):** Direct 1-to-1 focused labs for **OSPF (Area 0 & Area 10)**, **EIGRP (AS 100 summarization & passive interfaces)**, **BGP (iBGP/eBGP)**, **MPLS L3VPN**, **VXLAN EVPN (Cisco IOS-XE `interface nve1` & Arista EOS)**, **STP / RSTP / MST (`mst-vlan-loadbalance`)**, **EtherChannel / LACP**, **HSRP / VRRP**, **VRF (`vrf-lite-segmentation`)**, **GRE Tunnel (`gre-over-ipsec-ospf`)**, **IPsec VPN**, **NAT / PAT**, **QoS (LLQ DSCP EF)**, **DHCP (pools & relay)**, **IPv6 (SLAAC, DHCPv6 & multi-area OSPFv3 `ipv6-ospfv3-dualstack`)**, and **Multicast (PIM-SM)**.
- **GRE, GRE-over-IPsec & Cisco IOS-XE VXLAN EVPN engines (`src/net/vpn.ts`, `topology.ts`, `engine.ts`, `src/cli/ios.ts`, `isisBfd.ts`):** Point-to-point GRE (`tunnel mode gre ip`, IP protocol 47, 1476 B transport MTU, `tunnel source Loopback0`) and GRE-over-IPsec (`tunnel protection ipsec profile`) now form live **OSPF / EIGRP / RIP** adjacencies and forward host traffic across `TunnelN`; Catalyst 9000 switches support `l2vpn evpn`, `vlan configuration <V> / member vni <VNI>`, `interface nve1`, `show nve peers`, `show nve vni`, and `show bgp l2vpn evpn summary`.
- **23-node CCIE Enterprise Infrastructure v1.2 preset & capstone (`src/cciePreset.ts`, `src/exercises/ccie-ei-capstone.ts`):** Available ready-to-explore under **File ▸ Load lab ▸ CCIE Enterprise Infrastructure v1.2 (23-node)** (`ISP-R1`, `WAN-R1/R2`, `FW-1/FW-2`, `CORE-R1..R4`, `DISTR-R1..R4`, `ACCESS-SW1..SW4`, `PC1..PC4`, `Linux-Server`, `Win-Server`, VLANs 10–60) and as a 5-tier multi-fault troubleshooting capstone.

## v63 — Project Studio cost estimating, product links, custom sourcing & PDF/CSV exports
Project Studio (`Materials`, `Build`, and `Handover`) now covers end-to-end project cost estimating, vendor product sourcing, logistics tracking, and client/handover document exports:
- **Cost estimating & unit economics (`src/ui/studio/estimating.ts`):** Integer-cents estimating engine rolling up Materials & Equipment (planned vs ordered quantity basis, cabling slack/waste %, and optics spare %), Field Labor (auto-summed from Build phase hours + Work register crew hours and direct costs, or manual override × hourly rate), Shipping/Freight, Sales Tax %, Contingency %, and optional Client Markup %, plus per-user (`$/user`) and per-drop (`$/drop`) KPIs, category cost shares, and automatic Go-Live lead-time schedule risk warnings.
- **Exact vendor pricing, clickable product links & custom items (`ConstructionLogistics.tsx`, `logistics.ts`, `constructionBackup.ts`):** Every planned material line shows a realistic catalog reference estimate until overridden with an exact vendor unit price (`$`), and accepts a validated clickable `http(s)://` product URL, Vendor, SKU / part #, Lead time (days), PO #, Carrier tracking #, Staging location, and notes. `+ Add product / cost line` adds custom hardware, rentals, permits, or services that flow into both the Estimator and `Materials receiving` (`Order all planned` / `Receive all ordered` bulk actions + status/link filters), with full portable backup/restore parity.
- **Dependency-free PDF, CSV, TSV, Markdown, JSON & ZIP exports (`src/export/pdf.ts`, `ProjectStudio.tsx`):** Pure PDF 1.4 vector report generator producing multi-page US Letter executive estimates, category breakdowns, itemized BOMs with clickable `/Subtype /Link` product URLs, receiving status, and the Construction Work & Risk Register — downloadable standalone (`.pdf`, `.csv`, `.tsv`, `.md`, `.json`), copyable for Google Sheets / Excel (with restricted-viewer fallback), and bundled inside `Export project pack (.zip)`.

## v62 — Complete network-engineering principles, protocols, appliances & vendor CLIs
Every core principle, protocol, rule, and hardware class of network engineering is now simulated, configured with its real brand/model CLI, and practiced end-to-end:
- **Four new real-world appliances (`177` catalog models total):** **F5 BIG-IP r2800** (`f5-r2800`, TMOS `tmsh` L4–L7 Load Balancer / ADC with `/net self`, `/ltm pool`, `/ltm virtual`, SNAT Automap, and active HTTP/TCP/ICMP health-monitor failover), **Cisco SNS-3615 Identity Services Engine** (`cisco-sns-3615`, ISE 3.3 ADE-OS CLI for 802.1X RADIUS NADs, EAP users, MAB endpoints, and TACACS+ device admin), **Cradlepoint E3000-C18B 5G Enterprise Router** (`cradlepoint-e3000`, NetCloud OS CLI with 5G Sub-6 RF RSRP/SINR status and floating cellular WAN failover), and **MikroTik CCR2004-16G-2S+** (`mikrotik-ccr2004-16g-2s`, RouterOS v7 `/ip address`, `/ip route`, `/ip firewall nat`, `/routing ospf|bgp|isis`, `/export`).
- **New protocol engines & multi-vendor CLIs:** **Integrated IS-IS** (ISO 10589 / RFC 1195 / RFC 5305: ISO NET parsing, Level-1 intra-area vs Level-2 inter-area adjacency rules, wide metrics Dijkstra SPF, L1→L2 route propagation, ATT-bit L1 default route, IEEE 802.3 + LLC `0xFE/0xFE` IIH frames in `Capture protocol hellos`, AD 115 on IOS/EOS/NX-OS/IOS-XR/SONiC/RouterOS vs preference 15/18 on Junos), **BFD** (RFC 5880 sub-second silent-fault convergence across OSPF, IS-IS and BGP), **GLBP** (`0007.b400.XXYY` AVG/AVF gateway load sharing), **UDLD** (`udld aggressive` one-way fiber detection), **Flexible NetFlow / IPFIX & sFlow**, **WPA2/WPA3-Enterprise** 802.1X wireless authentication against RADIUS/ISE, and interface-mode `ip ospf <pid> area <area>` adjacency support.
- **Expanded hands-on curriculum (`60` Guided Exercises, `16` Protocol Lab scenarios, `320` Exam Center items):** 12 new CLI-verified Guided Exercises (`ospf-multi-area`, `isis-sp-core`, `bgp-te-rr`, `vxlan-evpn-leaf-spine`, `vrf-mpls-l3vpn`, `ipsec-gre-vpn`, `ise-dot1x-nac`, `dai-arp-security`, `multicast-pim-igmp`, `load-balancer-vip`, `wan-5g-bfd-failover`, `wlc-wpa3-enterprise`), 4 new Protocol Lab side-by-side comparisons (`ospf-vs-isis`, `bfd-timers`, `lb-vs-single-server`, `public-vs-ipsec-vti`), 10 new `Why` principle cards (including Longest Prefix Match vs Administrative Distance across Cisco/Arista/Junos), 17 glossary entries, 5 Field Handbook engineering-rules cards, 4 Advanced Bootcamp modules (`ADVANCED_BOOTCAMP_MODULES`), and 10 new CCNP ENCOR/ENARSI questions.

## v61 — Unified single-URL build: Project Studio construction, Resume work & Clipboard, and daily device-quality rotation
All Dec 17–18 work now lives in one unified `main` build served from the single permanent team URL (`2224816004774405`):
- **Project Studio blueprint views & construction logistics** (`src/ui/studio/BlueprintStudio.tsx`, `Blueprint3D.tsx`, `ConstructionLogistics.tsx`, `blueprint.ts`, `logistics.ts`, `constructionBackup.ts`): reverse-contrast blueprint tracing, concave 3D floor extrusion, material receiving (untracked / ordered / short / received), work & blocker registers, and portable backup/handover ZIP export.
- **Resume work & sandbox-safe Clipboard** (`src/ui/ResumeWork.tsx`, `recentWork.ts`, `CopyButton.tsx`, `clipboard.ts`): top-bar **Resume** menu reopens recent Configure, CLI, Desktop and bottom-dock Console targets on the active board without losing in-progress work, and every Copy button across guides, templates, projects and feedback confirms real clipboard writes or selects text cleanly inside restricted iframe viewers.
- **Daily device-quality rotation** (`src/deviceRotation.ts`, `docs/DEVICE-ROTATION.md`): all 177 catalog models grouped into 14 daily quality groups keyed by `America/Denver` calendar date, guarded by `tests/device-rotation.test.ts`.

## v60 — Vendor-true CLIs & SONiC open-networking migration
Every catalog model now runs the real-world CLI, prompt, interface naming and firmware workflow of its actual brand and model:
- **SONiC on all OCP open switches** (`wedge100s-32x`, `wedge400`, `wedge400c`, `minipack`, `minipack2`, `minipack3`, `backpack`): `admin@<host>:~$` bash prompt, `show interfaces status`, `show interfaces transceiver eeprom`, `show ip interfaces`, `show ip route`, `show ip bgp summary`, `show vlan brief`, `show mac`, `show lldp table`, `show platform summary`, `show runningconfiguration all`, `sudo config …`, `sonic-installer`, and interactive / `-c` FRRouting `vtysh`, with standard SONiC `Ethernet<lane>` port names (`Ethernet0`, `Ethernet4`, …; `Ethernet128`… on 400G QSFP-DD; `Ethernet0`, `Ethernet8`… on 800G OSFP). No catalog switch uses FBOSS, and Meta-internal CLI commands, config paths, kernel strings, Tupperware hostnames, site codes, hardware codenames and Phabricator IDs are removed (while internal feedback links stay active during internal piloting).
- **Cisco IOS XR** (`asr9001`, `asr9902`, `cisco-8808`): node-prefixed `RP/0/RSP0/CPU0:<host>#` / `RP/0/RP0/CPU0:<host>#` prompts, 4-tuple interfaces (`TenGigE0/0/0/0`, `FortyGigE0/0/1/0`, `HundredGigE0/0/0/16`, `FourHundredGigE0/0/0/0`), two-stage candidate configuration (`configure` → `commit` / `abort` / `show commit changes diff`), `ipv4 address`, `router static`, `router ospf`, `router bgp`, `show ipv4 interface brief`, `show route`, `show bgp summary`, `show platform`.
- **Ciena SAOS 10 / Waveserver OS / 6500 RLS & Polatis 7000n OCS** (`ciena-8112`, `ciena-waveserver-5`, `ciena-rls`, `polatis-7000n`): real SAOS 10 (`software show`, `chassis show`, `port show`, `xcvr show`, `pon olt show`, `fds show`, `rib show`, TDS `config`), Waveserver 5 coherent WaveLogic `ptp show` / `service show`, 6500 RLS `show slots` / `show optical-power` / `show roadm connections`, and Polatis DirectLight optical cross-connect `show cross-connects` / `show port-power` / `connect`.
- **ZPE Systems Nodegrid OS** (`zpe-nodegrid-t48r`): `[admin@<host> /]#`, `show /system/about/`, `show /settings/devices/`, `set /settings/devices/ttyS<N>/ …` + `commit`, and `connect ttyS<N>` live serial bridging across all 48 `Ser1..Ser48` console ports.
- **Model-level CLI & port-map fidelity**: FortiSwitchOS (`fs-148f-poe`) `diagnose switch physical-ports summary|poe summary` / `diagnose switch mac-address list` / `get switch lldp neighbors-summary` / `config switch physical-port`; Juniper SRX1500 stateful `security zones` / `security policies` / `security nat` + `show security …` and `ptx10008` Junos Evolved firmware; Catalyst 9800-40 WLC `show wireless|ap|wlan summary`; `modelKey` port resolution for `nexus-93180yc-fx3`, `qfx5120-48y`, `cx-8325-jl625a` and `usw-flex-2.5g-8-poe`; embedded appliance shell on UniFi Protect cameras (`g5-bullet`, `g5-dome`); and `none` CLI/firmware on passive rack panels and blanks.

## v59 — Packet Tracer parity, batch 2b: watch the network talk to itself
Simulate → Capture protocol hellos plays one round of the protocols' own frames: spanning-tree BPDUs with the root bridge and path cost, CDP and LLDP announcements, HSRP and VRRP hellos from the routers that hold the gateway, RIP updates with their routes, and EIGRP and OSPF hellos. Each one is built from the same facts the CLI shows, and a device that does not take a frame drops it and says why. `show spanning-tree` now reports the full root path cost on multi-hop paths, and EIGRP hold time is 15 seconds on point-to-point links.

## v58 — Packet Tracer parity, batch 2: inbound, outbound and Challenge me
Open any event in Simulation: Inbound PDU Details shows the frame as it arrived, Outbound PDU Details shows it as it left, with a plain list of what this device changed (TTL, MAC addresses, VLAN tag, NAT). IPv6 frames now show their IPv6 and ICMPv6 headers. Challenge me asks what the device does with the PDU and which layer decided, then explains — a router that routes a packet is answered “forwards it”, even though the simulator logs that hop as a receive and a send. The Diagram view uses the same port chooser as the map, and the Simulation filters fold behind Edit filters so the event list has room.

## v57 — Packet Tracer parity, batch 1: choose the port, see the link light
With a cable in hand, click a device and its ports are listed — the best free port first, and every port says why it can or cannot take this cable; the second device lists its own, and the link is made on the two ports you chose. Every cable end now has a link light: green forwarding, amber held by spanning tree, red no link. The plan for the rest of Packet Tracer is in `docs/PT-PARITY.md`.

## v56 — the device library on the left, and every panel says what it is working on
On a wide desktop the device library docks on the left, beside the map, with Configure on the right and the dock below. Each open panel names its device in its header, and the device on the map wears the same colour with a tag (Configure, CLI, Desktop, Console). Point at either side to light up the other. Learn ▸ Take the guided tour walks through it.

## v55 — Plans: construction drawings for the network build
Upload a floor plan (PDF or image), calibrate it, trace rooms and walls, stamp outlets, APs, cameras and telecom rooms, draw trays, conduit and cable runs, review markups, read the takeoff and the TIA checks, then Build in World to get the building, rooms, switches and labelled cables with real lengths.

## v54 — a new context puts the tools away

- **A new exercise, board, build or project puts away open tools.** Opening the exercise panel (⌥G, Learn ▸ Guided exercises) or starting an exercise (from the panel or the catalog), loading a lab, File ▸ New workspace / Open layout, a Project Studio design, a how-to, a mission, a walk-through or the data-center guide closes the bottom dock's Test & tools instrument (the cable certifier and the rest), the tool panels (Path, Failure lab, AI job, Traffic, OSI, Assistant, …) and any armed tool (a held cable, Automatic cable, a ping or inspect tool, a held optic, a swap). Starting an exercise or opening its panel also closes the How-to library, the learning panel (Academy, Learning path, Handbook) and the Career path, which sit on the same side; the exercise panel opens in front (an exercise that uses the traffic generator opens it again). Reopening the panel while you are still working an exercise (started on this board, no other lab, file or project since; closing the panel with × doesn't end it) only uncovers it: your dock, instrument and half-plugged cable stay. Loading another lab, file or project closes the old exercise's panel, the way its × does. In Simulation mode the Simulation dock stays.
- **Switching views clears armed tools.** World / Data Center / Network Builder put down armed tools (a held cable or optic, Automatic cable, a ping or inspect tool) and close the Path, Failure lab and AI job panels; the dock and its instrument stay.
- A dock left open on Test & tools comes back closed after a reload or a trip to another page (the instrument isn't saved, so it used to come back as an empty picker over the new screen).
- **The toolbox you open is in front.** Opening any panel (Path, Failure lab, AI job, UniFi, Assistant, Traffic, OSI, History, Explain, Inspect, procedures, How-to, the learning panel, Career path) closes every other one. Opening an instrument or a dock tab closes the tool panels. Right-side panels end above a docked bottom dock, so a panel and the dock's instrument are both visible. A popped-out dock is minimized when a panel opens and comes back where it was; the Simulation dock in Simulation mode stays.
- Closing the Academy for another tool keeps its running ticket: reopen it and the ticket, timer and command count are still there.
- Rules: `src/ui/contextSwitch.ts`; tests: `tests/context-switch.test.ts` (unit) and `tests/contextswitch.py` (browser).
- **One root pair, as in real campuses.** Every spanning-tree root the app designs or recommends is 24576, with 28672 for the backup: the values Cisco's `root primary` / `root secondary` set. This covers the build plan, the planner, the Studio suggestion, the "make root" step on every vendor, the Doctor and the spanning-tree lesson, each in its own spelling (AOS-CX `priority 6` / `7`, Junos `24k` / `28k`). The build plan and planner used 4096 / 8192 before (`tests/stp-priorities.test.ts`).
- **An all-Arista (or all-Nexus) campus is built as a campus.** The build plan used to treat any network whose switches are mostly Arista, Nexus or SONiC as a data-centre fabric, even with PCs, phones and access points on it, and planned an eBGP fabric. Now that rule applies only when there are no user devices (a management PC on the out-of-band switch doesn't count); servers-only networks and bare leaf/spine fabrics are still data centres (`tests/build-design.test.ts`).
- **BGP traffic-engineering lab: INET comes set up, like the two ISPs.** INET (AS 64999, 8.8.8.8, the rest of the internet) is the provider's, so the from-scratch lab no longer factory-resets it. The guide no longer asks you to rack, console into, configure or save it, or to cable the providers' own peering links (Cisco build guide 45 → 38 steps, how-to 50 → 43), and the label, firmware and PSU-failover steps leave it out. Before, the Builder's next steps took the blank router for one of your edges and repeated its NAT step forever (`tests/bgpte-build.test.ts`).
- **ISP cable steps name the real medium.** "ISP fiber drop" (OLT, ONT, PON light) is only for a PON drop to an ONT; other fibre circuits say "ISP fiber handoff" (optic levels), and a Cat6 circuit into your firewall or router says "ISP handoff". The providers' own peering cables get no step and aren't on your label list.
- The build plan roots spanning tree on the switch behind a router-on-a-stick (the small-business ACC-1), as the planner designs it, with a backup root where the block has a second switch cabled to the gateway or a core partner (commercial UniFi CORE-2, the app-hosting and colo leaf pairs).
- **FortiSwitch and UniFi get a typed root.** FortiSwitch: `config switch stp instance` › `edit "0"` › `set priority 24576` (MSTP instance 0 covers every VLAN; the CLI parses it, prints it and refuses values that aren't steps of 4096); UniFi: Devices › the switch › Settings › Spanning Tree › Priority. The planner notes, the "make root" shortcut (verified with `show switch stp instance` on FortiSwitch) and the Doctor's fix speak each OS (the Doctor no longer offers the IOS per-VLAN line to FortiSwitch, Junos or UniFi). The app-hosting leaves are described as what the lab builds, a trunked peer link with VRRP, not MLAG.
- **The planners pin the roots the build pins** (`tests/build-8b-roots.test.ts` compares a from-scratch build with the plan on the data-centre tier and every scenario lab): data-centre rack pairs (root on the active gateway, backup on the other leaf) and the OOB switch, app-hosting LEAF-1/2, colo CAGE-LEAF-1/2, the capstone HQ core; the dual-ISP and full-build distribution pairs root VLAN 1 too (the dual-ISP notes teach `spanning-tree vlan 1,10-40,99 root primary`). Routed SONiC Clos rack switches get no spanning-tree line (they run none).
- **A server-distribution pair is built as one gateway pair** (enterprise and campus DC-DIST-1/2, the commercial core pair's servers): one server VLAN with a shared gateway, a Layer 2 LACP trunk between the two, the backup root on the second, as the planner draws it. The build used to route that link and give each switch its own server subnet.
- **The build plan builds the management network (VLAN 99)**, as the planner draws it (`docs/PLAN-mgmt-vlan.md`, `tests/build-mgmt-vlan.test.ts`): every campus block with a CLI-managed access switch or AP carries VLAN 99, its gateway owns 10.<block>.99.1 (with the HSRP/VRRP pair where there is one), each access switch gets a new "Management address" step (`interface Vlan99` .11 upward and `ip default-gateway` on IOS, a default static route on EOS / AOS-CX / Junos / FortiSwitch), and APs are managed on native VLAN 99 with a MGMT DHCP pool. UniFi below enterprise keeps the Default network (VLAN 1), as the planner does. The planner's own access switches get their management gateway too (before, they had an address nothing outside VLAN 99 could reach), and its guides teach it (`ip default-gateway`, or the default static route). The engine lets an EOS switch with routing off answer off its subnet through that static default route, as real EOS does. The generic build adds VLAN 99 to every campus block, including labs whose own plan draws none (sdwan-branch, multisite-vpn, dr-pair) or another (app-hosting's VLAN 199).
- **Cameras are isolated and logins are limited, as real networks do** (`docs/PLAN-followups-12-12.md`): the build gives the camera VLAN CAMERAS-IN (its gateway and the server VLAN, where the recorder lives; FortiGate and PAN-OS by policy), as the planner does. IOS devices in the build and the plan accept SSH only from the management and server networks (`access-class MGMT-SSH`); a refused login names the list and gives the exact lines to admit your PC, or use the console. The Doctor no longer calls a small office with two access switches "redundant" (no false single-point warnings on Juniper / Aruba); the explainer reads FortiOS / FortiSwitchOS config lines; the coach gives EOS its own management route; FBOSS steps describe agent config; the colo cross-connect step speaks colo; NX-OS roots VLANs 1-3967.
- **Logins are limited on every OS that models a login list, and users are kept out of the management VLAN** (`docs/PLAN-open-items-12-13.md`, `tests/open-items-12-13.test.ts`). Only the management and server networks may SSH in: IOS `access-class` on the VTY lines, NX-OS `line vty` › `access-class`, EOS `management ssh` › `ip access-group`, AOS-CX `apply access-list ip … control-plane vrf default`, Junos a filter on `lo0`, FortiOS trusted hosts on the admin account (plan and build alike; the data-centre builds now restrict too). Since 2026-12-14 PAN-OS gets `set deviceconfig system permitted-ip`, which limits only its MGT (management) interface: the lab reaches a firewall on its data interfaces, which this leaves open (a data interface is limited only by the permitted-ip list of the interface management profile typed on it). A typed FTD `configure ssh-access-list` limits SSH to the FTD's Management interface only (`configure network ipv4 manual` puts that interface's address on the management port); SSH to an FTD data interface is refused with the reason (Firepower Device Manager or FMC enables it, which the lab does not model); the build and plan do not configure FTD. UniFi has no per-device SSH source list, so it is never restricted. On EOS, AOS-CX, Junos and FortiOS a refused login times out (the box drops it) instead of being reset. On each gateway `PROTECT-MGMT`, inbound on the interfaces that serve users (a policy on FortiGate / PAN-OS; not on UniFi gateways), keeps users out of VLAN 99 altogether; servers, VLAN 99 itself and the internet's replies to the APs pass. Every refusal, a ping or an SSH, names the list and gives that device's own lines to admit one host, above the deny (Junos gets `insert … before term`, now in the lab's Junos; the FTD gets its Firepower Device Manager rule).
- **Firewalls keep what you built when you type on them** (`docs/PLAN-backlog-12-13.md`, `tests/backlog-b1.test.ts`): a PAN-OS commit or FortiOS edit on a firewall built with Apply or by a planner keeps its DHCP pools, OSPF and default route, admins, HA and its guest / camera / management isolation in both directions; a later Apply that adds, changes or removes something wins over the stored config; deleting every policy stays a lockdown; a new interface is denied until a policy names it. The build's typed PAN-OS and FortiOS lines commit and give the same network as Apply.
- **Backlog cleared (2026-12-13):** the Config tab's spanning-tree priority stores what that OS's line stores; the `stp-root-access` drill is a line you can see and undo, and the Doctor judges each VLAN against its own gateway; one DHCP exclusion reader for every OS display and lease; the app-hosting FortiGates are a real HA pair and the build joins them; plan and build restrict the same devices' logins in sdwan-branch, multisite-vpn and dr-pair; one Cat8 reach; PoE power card = Datasheet tab; an MX204 is taught as unable to PAT; one-sided OSPF point-to-point is shown per end and named by the Doctor; citations A201/A237/A276-A278 match what the app types.
- **Smaller fixes from the same list:** under reduced motion the dock, the Check sheet and the Mission guide no longer slide in; a camera you place yourself (a UniFi G5 with its own name) goes in VLAN 40; NX-OS `spanning-tree vlan 1-4094 priority …` keeps only the usable VLANs, as a Nexus does, and every running-config prints one compressed line per priority (`spanning-tree vlan 1-3967 priority 24576`, not one line per VLAN); in Simulation mode a lab load keeps the dock on PDUs / Scenarios too; NX-OS and EOS access lists are typed in their own syntax (`ip access-list NAME`, prefixes), AOS-CX VLAN interfaces use `routed-in`.
- **Cameras are built in VLAN 40 (CAMERAS)** with their own DHCP pool, as every campus planner puts them; the colo meet-me-room fibre step (one per carrier) says to check the cross-connect at the panel, with the edge router's own optics command (Junos `show interfaces diagnostics optics`).
- **AOS-CX runs MSTP when no mode is set**, as real AOS-CX does. The engine, `show spanning-tree`, the running-config, the Doctor and the guides now agree on this, and every taught line is one AOS-CX accepts (priorities 0–15, × 4096) (`tests/aoscx-stp.test.ts`).
- **Every verify command the app teaches runs on that device's own CLI** (`tests/verify-cmds.test.ts` runs every build-plan step's verify across every planner scenario and vendor variant):
  - The DC border step verifies with the border router's own command (`show ip interface brief` on IOS, not Junos `show interfaces terse`).
  - BGP verifies per OS: PAN-OS `show routing protocol bgp summary` (the legacy routing engine the lab models), FortiOS `get router info bgp summary`, AOS-CX `show bgp all summary`. FortiOS BGP is now modelled (`config router bgp`, neighbours, networks, the summary), with real lines in the build step and the BGP intent.
  - A Junos MX edge no longer gets SRX `set security nat …` (MX has no `security nat`; the MX204 has inline NAT only). Its NAT step explains this instead of teaching lines the CLI refuses.
  - Junos 802.1X verifies with `show network-access aaa statistics authentication`.
  - The IOS DHCP-relay check reads the interface the helper went on (router port, L3 port or SVI).
  - After a breakout the verify lists the four lanes (`show interfaces status` on EOS, `show interface brief` on NX-OS, `show interfaces terse` on Junos).
  - `write memory` on PAN-OS or Junos in operational mode points to `configure`, then `commit`.
- **Spanning-tree mode, one rule everywhere** (`src/net/stpMode.ts`, on the engine's `stpIsMst`): `show spanning-tree summary`, the running-config and the port detail data name the mode the engine runs. EOS with no mode reads `mstp`; NX-OS reads rapid-pvst (its default). EOS and NX-OS never offer `spanning-tree mode pvst` in `?`, and EOS refuses it at the token, as real EOS does. The coach no longer calls `mode mstp` "PVST+". The Arista dual-ISP summary says `ip default-gateway` for the IOS access switches, matching their running-config.
- **Project Studio's quick estimate sizes APs with the planner's rule** (clients and floor area), not one per 25 users.
- **⌘K palette hints show ⌥/Alt** (⌥C, ⌥0, ⌥P, ⌥G, ⌥T, ⌥L, ⌥O, ⌥K), the keys that actually work.

## v53 — one truth everywhere

A five-area contradiction sweep: each auditor's findings went to a skeptic, then fixes were built test-first and checked by an independent checker. **35 confirmed contradictions, 34 fixed; known leftovers are listed in `HANDOFF.md`.** Details: `docs/CONTRADICTIONS-2026-12-10.md`.

- **Spanning tree, the way real gear does it:**
  - `spanning-tree vlan N priority` moves only VLAN N's root on Rapid-PVST switches (IOS, EOS in rapid-pvst).
  - Arista EOS defaults to MSTP, where a per-VLAN priority does nothing. The engine, `show spanning-tree` / `show spanning-tree root`, the Doctor fix, the stp-root intent, the build plan and the Arista planner configs use `spanning-tree mst 0 priority`, unless the Arista gateways sit above access switches that run Rapid PVST+ (IOS / NX-OS), as in the Arista dual-ISP campus: there they type `spanning-tree mode rapid-pvst` and `spanning-tree vlan-id 1-4094 priority`.
  - Junos `show spanning-tree bridge|interface` work.
  - Known gaps: the change card after a mode change, and the Configure tab's priority field.
- **Protocols:**
  - With equal-cost paths, RPF picks the highest-addressed PIM neighbour (and `show ip rpf` agrees).
  - `ip ospf network point-to-point` is accepted, and a link with it on both ends skips the DR election.
  - The 802.1X timeout follows the tx-period you set.
  - The gateway step names HSRP, VRRP or VSX active gateway, whichever that vendor configures.
- **Commands taught for the right vendor:**
  - How-to drills give Junos/AOS-CX commands on Junos/AOS-CX gear.
  - The PSU failover step names each OS's own command.
  - The verify commands and did-you-mean equivalents the sweep flagged now run on that vendor's CLI.
  - New, real handlers: IOS `show ip route rip`; NX-OS `show ip dhcp relay`, `show ssh server`, `show ip pim interface brief`; EOS `show management ssh`, `show dhcp server leases`; Junos `show vrrp`, `show pim interfaces`, `show dhcp server binding`; AOS-CX `show bgp all summary`, `show dhcp-server leases`; FortiOS `get system arp|admin`, `get router info ospf neighbor`; PAN-OS `show routing protocol ospf neighbor|bgp summary` (legacy routing engine).
- **Optics and cabling from one table:**
  - Optic and twinax reach comes from `QSFP_OPTICS` for tooltips, catalogue, link budget, Capacity, DC plan and the link engine: passive DAC 5 m at 100G and 7 m at 40G, 100G AOC 100 m, 400G VR4 / 800G VR8 50 m on OM4.
  - Cat8 is 30 m at every speed everywhere.
  - Ordinary fibre cords bend to 25 mm (7.5 mm only for bend-insensitive drop).
  - GPON is drawn and labelled UPC at the OLT and APC in the plant.
  - 400G-SR8 is MPO-16 APC.
- **Data-center power:**
  - GB300 power shelves are N+N across feeds A/B, with usable capacity of one feed.
  - Cooling limits come from one table.
  - PDU STATUS and the power-shelf ALM LED follow the facility panel's alarms.
  - Metered PDU 60 A breaker: 17.3 kW continuous = 80 % of 21.6 kVA.
  - Datasheet watts replace illustrative ones where a datasheet gives them, except on PoE switches.
  - Lift cards no longer say both "never by hand" and "two-person lift".
  - New power shelves are named `PS-n` and BBU shelves `BBU-n`, never `PDU-n`: busbar racks have no PDUs.
- **Planner and UI:**
  - One Wi-Fi rule: 25 clients per AP at 1.5 devices per person.
  - Assistant PoE uses PSE class watts within 80 %.
  - The menu bar shows the ⌥ shortcuts that actually work.
  - Project Studio's More options shows growth, floor area (ft²/m², with Wi-Fi), UPS and servers (data-center scales).
  - The start screen doors promise what they do.
  - Multi-site summaries count every site.
  - One "Colour cables by" picker.
  - TRUTH counts recounted: 395 claims, 349 verified, 46 not yet verifiable.
- **Glitches fixed:**
  - In the Data Center 3D view the device card no longer lands on the Build steps when the view cube appears (`tests/dcspace.py`).
  - The build on macOS no longer picks the wrong case-colliding file.
  - `tests/builder.py` waits for the throttled auto-save.
- **For whoever works on this next:**
  - `HANDOFF.md` holds the live state, open tasks and file claims, and `AGENTS.md` the rules.
  - An agent team lives in `.claude/agents/` (planner, builder, checker, contradiction auditor).
  - `scripts/run-browser-suite.sh` runs the Playwright release suite (or the tests you name).

## v52 — floor area in your units

- **Square feet for US readers:** Project Studio's Wi-Fi access-point reasons (materials list, AP check and its fix) and the floor-area reason now read in ft² when the browser's region is the US (e.g. "25 clients or 1,615 ft² per AP"), and in m² everywhere else. A saved `atlas.units` setting ('us' or 'metric') overrides the locale. Plans keep their values in m², and the audited wording is unchanged for metric readers, so exports, tests and the fact-check record stay the same (`src/planner/units.ts`, `tests/planner-units.test.ts`, `tests/studio-units.py`).

## v51 — space used wisely, calmer panels

- **Data Center fills the workspace:** no dark void in the floor plan, 3D hall or rack views; a centred "Construct a data center" sheet with a live preview of the hall (rows, containment, CRAHs, PDUs) that folds to a slim bar.
- **Device header in the right panel's flow** (above Add → Connect → Configure → Verify, never covering it); where there is no panel, a compact device card finds a clear spot on the stage.
- **Right panel uses its height:** sections open by default while they fit; the ones you close stay closed.
- **City data centers:** racks spread evenly along their hall rows; the first right-click after a tour works; Configure no longer opens a second card beside the panel.
- **Bottom dock:** Esc from the map minimizes it once nothing else is pending; a popped-out dock comes back where you left it after a reload.

## v50 — configure from any view, steady 3D data center, polish

- **Configure from any view:** 2D map, Diagram, 3D bench/racks, Data Center (floor plan, 3D hall cabinet menu listing the rack's devices) and the 3D city share one right-click menu and one selection; Configure / CLI / Port / Explain open the same panel everywhere and the selection carries across views.
- **Configure panel:** always opens on an explicit Configure (even if minimized before); sticky device header (name, role icon, vendor + model, site/room, management IP, status dot, selection colour; click to find it on the map); "CLI — <device>" tab titles; ⌘K "Configure · <device>".
- **Right-click menus open at the pointer** and flip at screen edges instead of sliding away.
- **3D data center no longer glitches while panning:** depth precision tied to zoom, pose-fitted shadows, stable transparency order, zoom-only reveal; mid-pan frames match frames at rest (tests/world-stability.py).
- **World fills the workspace** (no dark column when the device tray is docked left); city site cards avoid the view cube and panels.
- **Accuracy and polish:** real edge routers in Build a complete network (Juniper MX204, Arista 7280SR3, Cisco C8300); Optics lab leaves show their real faceplates; Dual ISP labs use RFC 5737 documentation prefixes; SRV-2 address and DHCP/DNS steps split; Linux settings saved with NetworkManager.

## v49 — fact-checked teaching, shape-following highlights, Build a complete network

- **Fact-checked against real-world sources** (`docs/TRUTH-v49.md`): 395 high-risk claims audited against vendor documentation, RFCs, IEEE standards and datasheets — 349 verified, 0 wrong, 0 simplified, 46 not yet verifiable (paywalled standards or lab-only output). 86 corrections, including HSRP preempt default, BGP RR next-hop-self / oldest-path / step numbers, Cumulus VRR and Aruba active-gateway active-active, 802.1X MAB key reject and retries, PIM DR priority, per-prefix VPN labels, Catalyst/Nexus/Arista LED tables, 400G/800G SR vs VR reach, EOS SSH/show formats, NX-OS logging/MTU/feature lines, Junos equivalents, PoE PSE budgets, iperf2 multicast, ASHRAE 2021, fibre bend radius. Citations on Handbook cards, Why topics and messages; in-app "Verified · source" / "Simplified" badges; `tests/truth.test.ts` gate.
- **Highlights that follow the shape:** ports get a translucent fill over their own aperture (never neighbours), devices an outline on their own body (2D and 3D silhouettes), cables a band along their path, buildings an outline of their footprint and roof, 2D sites a rounded hull. View ▸ Highlights… (thickness 1–6 px, transparency, port style, glow, default / high-contrast / colour-blind themes, live preview). View ▸ Colour cables by type / VLAN / subnet / VRF / speed / link status with a colour-blind-safe legend, dash patterns and trunk styling; city WAN links follow.
- **Build a complete network** (Learn menu / ⌘K): a 12-device lab (edge router, firewall with outside/inside/DMZ, distribution pair, access switch, DMZ web server, inside DHCP/DNS server) built device by device — cabling, switches, router, firewall, servers (network side), verify & drills — at Guided, Hints or Solo level, with a reason for every line and coaching for every refused command and failed check. Variants: Cisco / Arista / Juniper edge, FortiGate or Palo Alto firewall, Linux or Windows Server.
- **Servers and firewalls:** Linux nmcli / netplan / resolvectl / dig / systemctl roles (isc-dhcp, Kea, dnsmasq, BIND) / ufw / firewalld / iptables / nft; Windows PowerShell (addressing, NIC teaming, VLAN, firewall rules) and Windows Server DHCP/DNS/IIS roles; host DHCP/DNS services and host firewalls enforced by the engine; FortiOS address ranges/groups, custom services, IP pools, debug flow; PAN-OS ranges, groups, logs; ping to published VIPs when allowed.

## v48 — faster big worlds, smoother tours, cleaner labels

- **2000-device worlds rebuild ~2.3× faster** (270–350 ms per edit): sites joined only through the ISP POP's routed ports are built and cached as separate islands; faster STP and patch-panel handling.
- **Bug fix:** HSRP/VRRP gateway elections no longer cross the internet between sites — sites that reuse one VIP plan each keep their own active gateway.
- **Design tour:** no lag on big boards (stops frame and pulse instead of multi-selecting, pulses end and clear, advice bulbs stop after 3 beats), framing stays clear of the Mission Guide panel, small sets don't over-zoom.
- **Labels after World → Builder:** site plates and outline borders are obstacles, names stay over their own device, outlines leave room for names.

## v47 — polished tours, labels and Studio

- **Design tour:** every stop is visible — 2D pulses the stop's devices (and lights the cables of a path), each stop highlights its own role (Physical, Switching, Routing, Services, Security), and World tours work on boards with no buildings ("Outside any building" group, plus "Turn them into sites").
- **Planned names** ("Router → EDGE-A") on 2D labels and 3D tags, never clipped by the advice bulb.
- **Labels:** 2D device names stay attached to their own device (bounded nudge, leader line), site plates keep a constant on-screen size and slide clear of other buildings' devices, the ISP POP gets its own area after the World → Builder hand-off, and the multi-select bar never covers a site frame.
- **Project Studio:** More options shows one list, each field with the planner's reason or "Your choice."; boards opened from storage are loaded safely.
- **Junos:** `show interfaces terse <name>` matches the interface exactly.

## v46 — Mission Guide for the hardest setups, the Apple way

- **Mission Guide** (Learn ▸ Guide me through a difficult setup…, ⌘K "Mission: …"; `src/learn/mission.ts`, `src/ui/MissionGuide.tsx`): 8 missions (EVPN-VXLAN fabric, dual-ISP campus, BGP TE, MPLS L3VPN, 802.1X/RADIUS, multicast, AI pod, capstone) as milestones with a goal, why, smallest next step, live engine checkpoint and lesson; vendor picker; adaptive help when stuck (nudge → hint → show me → do it); "Why isn't it working?" names the fix that unblocks most and walks the packet hop by hop; "Walk me through this design" tours any board with camera focus.
- **Engine** (`src/net/mission.ts`): `rootCauses` (layer-first, verified by applying fixes), `milestoneStatus` (fast cached checkpoints), `explainPath` (layered packet narration incl. ARP, VLAN tags, lookups, ACL, NAT, MPLS).
- **Apple-style UX** (`/tmp/atlas/qa46/APPLE.md`): calm mode, one primary action per context, tight type scale, translucent panels, spring motion with popovers growing from their control, success ticks, undo instead of confirms, ⌘K/Ctrl+K command palette, labelled controls, a click interrupts any camera glide.
- **Tactile 3D** (`src/graphics/{tactile,sounds}.ts`): optics and plugs seat with a spring and glint, real link-negotiation LED timing, rack settle, one spring camera curve, double-click a port to fly in, optional UI sounds (off by default), port card headline + one primary action.
- **World:** continuous city → building → room → Builder shot, calm labels, tour hooks (`src/world/tour.ts`), outlines ring whole buildings, arcs end on walls.
- **Terminal** (`src/cli/guidance.ts`, `src/ui/cliGuide.tsx`): ghost-text completion (Tab), "Most useful next" `?` help, did-you-mean and other-vendor equivalents, mode breadcrumbs, Ctrl+Z exits to exec.
- **Labs:** capstone "Enterprise HQ + DC + WAN" (36 devices); vendor variants for BGP TE, multicast, 802.1X and dual-ISP; `missionPlan`; Project Studio 3-input quick design.
- **Tests:** adds apple.py, cliguide.py, world-tour.py, map-labels.py and engine/learn mission suites.

## v45 — realistic 3D graphics, deep networking, Project Studio + Field Handbook

- **City graphics:** procedural textured homes, offices and data centers (roofs, chimneys, solar, HVAC, cooling towers, generators, fences); streets with lane markings, sidewalks, crosswalks, streetlights, trees and parks; soft shadows; a Daylight / Dusk / Night switch (warm window glow, lit streetlights); animated WAN data pulses (idle-pausing, reduced-motion aware); warmer cutaway interiors.
- **3D hardware graphics:** procedural studio environment (`src/graphics/studioEnv.ts`), PBR finishes (`src/graphics/pbr.ts`: brushed aluminium, powder coat, stainless, gold contacts), rack U numbers, cage nuts, perforated side panels, contact shadows, LED glow halos at table blink rates, satin cable sheen, comet packet traces, a 360° studio stage (`src/graphics/studioStage.ts`).
- **Deep networking** (engine `src/net/{bgp,l3vpn,nac,mcast,diagnose45}.ts`; CLI `src/cli/{deep45bgp,deep45vrf,deep45nac,junos45}.ts` for IOS-XE, NX-OS, EOS, Junos):
  - **BGP traffic engineering:** full best-path order with the deciding step, route reflectors, next-hop-self, local-pref, MED, AS-path prepend, communities.
  - **VRF-Lite and MPLS L3VPN:** per-VRF tables, LDP label push/swap/pop in Simulation, VPNv4 RD/RT.
  - **802.1X / MAB / RADIUS:** real RADIUS exchange, dynamic/guest/fail/critical VLANs.
  - **Multicast:** IGMP snooping, PIM-SM with RP and SPT switchover.
  - New syslogs, Check my setup faults with vendor-correct Type it fixes.
- **New labs, guides and training:** BGP traffic engineering, Service-provider MPLS L3VPN, Campus 802.1X NAC, Live multicast video (presets, how-tos, drills); 4 Protocol Lab comparisons; 5 Academy tickets; 15 new Why topics.
- **Project Studio** (new workspace, File ▸ New project…): Plan → Design (checks: PoE, run lengths, rack space/power/weight/heat, UPS, cooling, oversubscription, IP plan, Wi-Fi AP count, single points of failure) → Materials → Build (phased tasks, checklists, hours, critical path) → Execute (MOPs with vendor-correct backup, change, verify and rollback, runnable on the live board) → Handover (project pack zip) (`src/planner/studio.ts`, `src/ui/studio/*`).
- **Field Handbook** (Learn ▸ Field Handbook): 152 tips-and-tricks cards from home to AI pod, with materials, site factors, design, execution, troubleshooting and rules of thumb; contextual "Pro tip" chips in the tray, inspector, port card, guide steps, DC floor plan and Studio (`src/learn/handbook.ts`).
- **Also:** campus/branch Wi-Fi sized by one shared rule; DC high-redundancy leaf pairs with dual-homed servers; NX-OS `feature` lines and VRRP; real config save/rollback on 7 platforms.

## v44 — city building outlines, consistent UI, seamless transitions

- **City view building outlines:**
  - Every building's devices have a colour-coded outline and a floating name plate ("Smith House · 9 devices", "DC-East · 214 devices") that scales by zoom (pin → outline + plate → rooms + device tags).
  - Hovering a building highlights its outline and lists its devices; devices in no building sit in a dashed "Outside any building" outline; inter-building WAN links connect edge-to-edge with labels.
  - Moving devices between buildings via the Site picker (World cards and the Builder inspector's new Site row) or dragging a tag onto another building; undoable.
  - 2D map in Network Builder shows labelled outlines around each building's devices.
- **Consistent UI system** (`src/ui/system.css`, `/tmp/atlas/qa44/CONSISTENCY.md`):
  - One button scale (24/28/32/34 px), one corner radius, primary/secondary/ghost/danger variants, uniform focus ring, disabled look and loading spinner; uniform 28×28 close buttons; uniform 15 px panel titles; shared form/error/help/unit/dirty and empty/loading/error styles.
  - Every destructive edit gets the shared Undo button; tooltips show shortcuts ("Name (Key)").
- **Seamless transitions and one breadcrumb:**
  - Single `withViewTransition` path across all view changes (including View menu and browser back), preserving selection and 2D camera, with no top-bar or tray shift; global reduced-motion rule.
  - World ↔ Builder morphs the city building plate into its 2D outline (`atlas-site`), with one unified breadcrumb (`World › site · room › Network Builder › view › device › port › panel`) and 720 ms eased city moves.
- **Tests:** 31 browser suites (adds `world-sites.py`; `uiaudit.py` runs `_consistency.py`).

## v43 (includes v42) — tools, optics, learn from every issue

- **Select vs Hand:**
  - Select (V): window/crossing box select, group move, a selection bar (align, duplicate, copy/paste, delete), keyboard shortcuts, undo.
  - Hand (H) or holding Space: pure pan.
  - Works in 2D, rack, Diagram, the DC floor plan (row moves by tile, with refusals) and 3D (box select, shared selection).
- **Optics and cables:**
  - Catalogue (src/opticsCatalog.ts): 75 types from 1G to 1.6T and 230 PNs (Cisco, Arista, Juniper, NVIDIA, HPE, Coherent, Innolight, Eoptolink, generic). Distinct 2D/3D faces (connector, pull-tab colour, WDM bands, OSFP fins, PN) and a module picker.
  - Vendor coding: errdisable gbic-invalid / xcvr-unsupported / Aruba, with real overrides.
  - Link rules (src/net/optlink.ts): PMD interop, per-PMD FEC, breakout configuration required (IOS-XE/NX-OS/EOS/Junos/NVUE), cage classes (QSFP112, QSFP-DD800, OSFP-RHS), power class, reach.
  - Diagnose fixes for these faults.
  - Breakout fan-outs in 2D and 3D; MPO polarity and gender on the cable card.
  - GB300 CX8 NICs are flat-top OSFP-RHS; BF3 is QSFP112.
- **FHRP per vendor:** HSRP on Cisco; VRRP or VARP elsewhere, in the engine, planner and event logs. The dual-ISP lab can use Cisco, Arista, Juniper or Aruba and rebuilds from factory on all four.
- **Troubleshooting Academy:**
  - Curated and random incidents (src/net/incident.ts), including intermittent faults.
  - Socratic coach, hint ladder, scoring, post-incident review with time-to-identify.
  - Lessons journal, spaced-repetition drills, XP/streaks/badges, mentor voice.
- **Explain everything:**
  - Per-vendor message catalogue (src/cli/messages.ts, explainLine).
  - Explain this on console lines, events, toasts, statuses and checks.
  - Events view on rt.events (per-vendor syslog).
  - "This light means…" on every LED (src/ledMeaning.ts), with live reasons; LED colours and blink rates match the tables.
- **Engine and CLI fixes:**
  - STP with default priorities treats a port-channel as one port.
  - planNetwork back under 300 ms.
  - Junos VSTP, qualified-next-hop, LAG and AOS-CX routing round-trip.
- **Tests:** 31 browser suites (adds selecttools, dcselect, explain, academy).

## v41 — vendor-correct commands, why it fails, clearer 3D cables

- **One command source** (`src/cli/intents.ts`, `commandsFor(device, intent)`): 55 intents across 102 models. Each one either replays with zero refusals on the model's own CLI, gives GUI steps, or is marked unsupported with a reason.
  - Every suggestion producer uses it. The audit (tests/suggestions-vendor.test.ts) finds 0 invalid of 954 blocks.
  - Toasts and prose are vendor-worded, and Save all saves per device.
- **Check my setup** (toolbar ✓, Analyze, C), from `src/net/diagnose.ts`:
  - Diagnosis: diagnoseGoal, inferGoals and checkSetup return the first cause L1→up with a level-aware why, evidence, Show me, and vendor-correct fix commands (Type it / Do it for me / Re-check). Goals blocked only by an ACL show as "Blocked on purpose?".
  - Goals: "I expect…" goals live in board.goals.
  - Where it shows: in guides, "Why it failed" appears under each failed step. The path and failing hop are drawn in 2D, the Diagram and 3D.
- **3D cables:** Real, Slim, Ghost and Indicators modes, with faceplate occlusion fade.
- **v40 QA fixes:**
  - Port card: shows in the 360° view; Esc closes pinned cards; tall cards are capped.
  - PA-3220: HSCI and rear corrected.
  - Cable length: one truth plus TDR.
  - Learn: Day-one win card and Next lesson; Why chips differ by level.
  - City tooltip shows the model name.
  - SD-WAN spoke-to-spoke.
- **Tests:** 26 browser suites (adds check, hwcard).

## v40 — real devices, port detail, teach the why, 3D and city polish

- **Device accuracy:** three audits against vendor guides (about 90 models), with P0/P1 fixed. Examples: FortiGate 100F combo ports as one interface; PA-3220 HA ports and LEDs; Nexus 93180/9508; C9500/C9200 service ports; Aruba/Juniper/Arista part numbers and faces; MX204 order; UniFi/OCP/NVIDIA/Dell/HPE details. PoE standards, port LED states, and fan/PSU handle colours by airflow are now per model.
- **Port card:** hover, pin (P) and deep views in 2D, rack, Diagram, 3D bench/racks, 360° view and the DC hall.
  - Content: link negotiation, media, FEC, optics DOM with thresholds, STP/BPDU, PoE class/budget, CDP/LLDP, full counters, and quick actions (shut, VLAN, cable test, locate, CLI).
  - The engine `portDetail` also drives IOS/NX-OS/EOS/Junos port show commands (golden tests). MACs use vendor OUIs, and MTU defaults follow each vendor.
- **Teach the why:** Why chips (physical and network, level-aware); Protocol Lab (8 measured "which protocol and why" scenarios); Day-one path (10 lessons); a progression ladder.
- **First-day experience:** a start screen with three doors, progressive disclosure, and a next-step pill.
- **Motion:** shared motion tokens and view transitions.
- **3D:** silhouette glow instead of boxes. Cables are interactive: hover card, pin, trace, unplug/re-plug, swap type, label, keyboard.
- **City view:** semantic zoom into buildings (cutaway rooms with real devices), "Open in Network Builder", and "Back to city".
- **Tests:** 24 browser suites (adds portcard, onboarding, world-zoom).

## v39 — diagram view, smooth 3D, polished UI

- **Diagram view** (View ▸ Diagram):
  - Drawing: Cisco-style logical diagram with port pills at both ends and routed subnets at link midpoints; interface IPs (.1 or full); SVI callouts with HSRP/VRRP VIP and active/standby; host IP, gateway and DHCP; NAT outside and ISP addresses.
  - VLANs: per interface (access/voice VLAN, trunk VLANs and native), host "VLAN via switch port", VLAN colours, legend, highlight filter and IP plan table; EtherChannel rings; role tags.
  - Layout and use: tiered auto-layout with saved drag positions; click to configure; Simulation paths; SVG/PNG/print export, also in the design packs.
  - Data from `src/diagram/facts.ts` (diagramFacts).
- **New lab "Dual ISP · HSRP · EtherChannel campus"** (the owner's reference topology):
  - Dual ISP and per-egress NAT on both circuits (route-map NAT); routed distribution; SVIs .254/.253 with HSRP VIP .1; LACP trunk; dual-uplinked access; VLAN 10–40.
  - A how-to guide with failover drills, plus a guided exercise.
- **Per-egress NAT** in engine and CLI: `ip nat inside source route-map … interface … overload`, `match interface`, show ip nat.
- **3D:**
  - Pan and orbit stay under the cursor with a gentle coast; orbit pivots on what's under the cursor; zoom settles.
  - F/Home fit the visible area beside panels; double-click flies to a device (Enter or a second double-click opens 360°); trackpad pan and pinch.
  - Camera collision with racks; render on demand; label fading; selection and hover outlines; public camera get/setPose.
  - DC hall: no idle rebuilds, camera and walk position kept, eased walking with sliding collision.
- **UI:**
  - Accessible Settings dialog (DialogShell); full keyboard menubar (WAI-ARIA); context-aware shortcuts sheet.
  - Overlay and overlap fixes; type-scale tokens; 390 px tray fixes; view changes no longer mark the board modified.
- **Tests:** 21 browser suites (adds diagram.py, uiaudit.py, camera3d.py).

## v38 — real port names, flexible workspace, how-to guides

- **Real port names everywhere:**
  - One helper (`src/portNames.ts` `portDisplayName`) is the single source for faceplate, CLI, cable label and message names; internal ids (Cu1/Fo1/Sk1…) never reach the UI, guarded by tests/port-names.test.ts and tests/portnames.py.
  - Catalog names filled in: StackPort, Juniper VC ports, idrac/eno, PoE In, NIC1, WAN/LAN, Outlet n, PSU n, the phone's SW/PC.
- **Flexible workspace:**
  - The device tray, tool rail and Configure window dock left/right/top/bottom or float, with snap zones while dragging; resize from any border; maximize/restore.
  - The layout persists; View ▸ Workspace and keyboard move/resize; phones keep bottom sheets.
- **One guide panel everywhere** (career levels, planner builds, how-to guides, DC guide):
  - Docks or floats; per step: goal/why, hint ladder, commands with Copy/Type-it, Show me (highlights devices, ports, rack units, menus, tabs and DC views), Walk me through (reveals the answer and steps through the guide without doing the work), Do it for me, checks that tick from the board.
  - Honest "done by you".
- **How-to library** (Learn ▸ How-to guides): home, small office, SD-WAN branch, app hosting, campus, multi-site VPN, DC leaf-spine EVPN/VXLAN, AI pod, colo/MMR, DR pair. Every device is placed, cabled, powered and configured per vendor; all 10 rebuild from factory through their own guide.
- **Data-center guide:**
  - Simple (23 steps) and Expert (76 steps).
  - Covers TIA-942 spaces (ER, MMR, MDA/MDF, HDA/IDF), structural, power chain, cooling, fire/EPO, network, cross-connects, commissioning L1–L5, and expert checks.
  - Exportable design package (File ▸ Export).
- **Engine and CLI:**
  - SD-WAN steering: health checks and SLA rules for FortiOS, IOS-XE PBR with IP SLA, and the Meraki page.
  - WAN impairment control.
  - FortiGate server load balancing with stateful VIP return and ARP for VIP addresses.
  - EOS/NX-OS replay fixes.
- **Tests:** 18 browser suites (adds layout.py, portnames.py, guide.py, wan.py).

## v37 — whole-app polish (74-item audit as beginner, student and DC engineer)

- **Consistency and accuracy:**
  - One VLAN database for CLI, engine, doctor and PT export: access assignment auto-creates, deleted VLANs show Inactive, 1002–1005 are defaults.
  - TIA-606 identifiers everywhere (`FS.CAB-UU:PORT` with real port names), distinct on every port.
  - Server port names have a single source; real inventory PIDs; EOS route format; boot log buffer; Press RETURN before the setup dialog.
- **Guides:** honest "done by you"; a level-complete card with Next level; a level-scoped device tray with Show all; plain wording for home gear; built-in activities for every exercise; "Go to device" opens the console or Desktop.
- **Planner:** High redundancy builds dual border/edge plus an HA firewall pair; racks come with A/B PDUs and corded PSUs; the BOM counts seated optics plus spares; racks numbered by row.
- **DC:** one shared rack layout for the floor plan, 3D racks and elevation; overhead routes; readable elevation (order, names, tray band, Front/Rear); bring-up cords every PSU inlet type.
- **UX:**
  - Side-panel CLI wraps, follows output and works on mobile.
  - Status never covers the map; hold-to-drag with Undo move in dense labs; right-click anywhere on a device.
  - Mobile layout fixes; keyboard navigation (Alt+arrows, Shift+F10); US spelling; ≥24 px controls.
  - Guide cards avoid devices; the map refits when the dock opens.
- **Engine:** DC from-scratch builds (firewall AS, PAN-OS BGP, intrazone allow); Wi-Fi clients placed near their AP; ARP first-ping explained; Verify the path (L3 traceroute or L2).
- **Packet Tracer:** laptops stay laptops; names survive round trips; deleted VLANs aren't exported.

## v36 — smooth zoom, accurate cabling, field instruments

- **Smooth zoom and pan everywhere:**
  - Input: a non-passive wheel, so ctrl+wheel and pinch never zoom the page; pinch scales by event size; sideways swipes pan; zoom is cursor-anchored (≈1 px drift).
  - Gestures move one transform layer. React commits once on settle, and all other updates (worker results, logs, timers, Simulation playback, map animations) wait.
  - Render cost: zoom-tier render caches; label sizing via a CSS variable; DC elevation silhouettes at fit (~3k nodes instead of 20k) with culling; on-demand 3D rendering with an adaptive pixel ratio; the ViewCube is outside React.
  - The DC floor plan and 3D hall share the same camera rules.
- **Engine Web Worker:** analysis, doctor/advice, port states and LEDs, traffic, capacity, path and planner run off the main thread through a patch protocol with versioned results (inlined for the offline file). CLI and interactive calls stay synchronous.
- **Cabling accuracy:**
  - Speeds: mGig/NBASE-T downshift by cable and length; passive DAC length limits.
  - Modules: copper in SFP cages needs a copper module; QSFP28↔SFP28 needs a QSA; real LR4/CWDM4 modules; empty cages never link and every lab, planner board and exercise seats its optics explicitly.
  - C13–C20 jumper; 400G-SR8 MPO-16 APC; outdoor fiber rules; console and power refusals that explain why.
  - 3D bench cables route up rack channels and along overhead trays with bend radius.
- **Field test instruments** (Test & tools tab, right-click ▸ Test with):
  - Copper: certifier (wiremap, length, NEXT/RL/IL vs TIA-568.2-D), crimp/punch-down (T568A/B and mistakes that change link state), tone & probe.
  - Fiber: light source/power meter (TIA-568.3-D), VFL, OTDR.
  - TIA-606 label maker.
- **Tests:** 14 browser suites (adds zoom.py and instruments.py).

## v35 — CLI and firmware

- **Terminal behaviour (inspector CLI and dock Console):**
  - Typing: Enter on an empty line answers `[confirm]`/setup prompts; the cursor is in the command box on open.
  - Pasted configs run line by line, plus a "Paste config…" block.
  - Tab completion replaces only the last word, cycles, and lists on double Tab, on every vendor.
  - `--More--` paging follows `terminal length`; the log keeps 5,000 lines; quick commands are vendor-correct.
  - The dock Console keeps a session per device.
- **Correct firmware per model (src/cli/firmware.ts):**
  - Real image file, version, train and feature set for each model: C9200 lite vs C9300 universal, NX-OS nxos64-cs, EOS trains, Junos per platform (EX4300 tops out at 21.4), AOS-CX trains per family, FortiOS, FortiSwitchOS, PAN-OS, FTD, Cumulus, FBOSS, AP and Opengear.
  - The boot log, `show version`, `dir`, `show boot` and install state agree; uptime resets on reload.
- **Real upgrade workflows:**
  - IOS-XE install mode (add/activate/commit/rollback) and bundle mode (`boot system`); NX-OS `install all`; EOS `boot system`; Junos `request system software add`; AOS-CX primary/secondary banks; FortiOS `execute restore image`; PAN-OS download/install; Cumulus `nv action fetch/install`.
  - Transfers go over the simulated network to a server's TFTP/FTP files, with `verify /md5`. Servers can hold published firmware images (Services ▸ Add firmware image…).
  - Platform and train compatibility checks.
- **Management plane:** device-originated traffic uses the management port and management VRF (Mgmt-vrf, management, MGMT, mgmt_junos, Cumulus eth0), with vendor-correct VRF options on transfers and `ip tftp source-interface`.
- **More CLIs and fixes:**
  - Opengear CM8148 console server (`ogcli`, `pmshell`): a serial port cabled to a device's console opens that device's real console, with baud-rate mismatch realism.
  - Controller-managed CW9166I guidance; AOS-10 AP-635 running-config.
  - Console AAA logout returns to the login prompt.
  - Clean CLI port names across the catalog (Arista 710P, QFX5120, FPR1140, APs, Juniper rear ports); FTD `show conn`; NVUE RIB.

## v34.1 — refinement

- Quick toolbar placement is verified with the bottom dock open: Inter-VLAN and Campus labs at 1440×900 and 1280×720, 30 selections, never overlapping a device, label, dock, guide rail, tool rail or tray. Guarded by the new `toolbar_clear` check in tests/builder.py.

## v34 — what's new

- **Behaviors (engine + CLI, IOS-first, Junos/EOS/NX-OS where real):**
  - IPv6 end to end: SLAAC/RA, DHCPv6 (stateful, stateless, relay, server-hosted), DAD, NDP, ICMPv6 ping/traceroute, static routes, OSPFv3, RIPng, EIGRPv6, IPv6 ACLs.
  - RIP v1/v2 and EIGRP (classic, named, stub, DUAL, variance, summaries), with real redistribution (O E1/E2, D EX).
  - Port-security violations (protect/restrict/shutdown); DHCP snooping, DAI and IP Source Guard; VTP (domain, password, revision, the classic wipe); MST; root/loop/BPDU guards; SPAN; static MACs and aging; LACP priority and max-bundle.
  - IP SLA and object tracking (HSRP decrement, tracked statics); AAA with RADIUS/TACACS+ servers (vty/console logins, `test aaa`).
  - Email (SMTP/POP3); serial WAN on C8300 NIM-2T/4T (HDLC/PPP, PAP/CHAP, DCE clocking); PPPoE dialer and provider PPPoE server; QoS MQC with real marking, policing, priority queueing and counters.
  - Interface static routes with proxy ARP; one MTU/fragmentation rule; ping TTL/size/DF on IOS, Windows and Linux.
  - Servers serve DHCP and DNS; type 7/9 secrets; honest "% Not simulated in Network Atlas" messages; "did you mean" only when the suggestion parses.
- **Where am I / what's going on:**
  - Simulation shows every packet type, grouped, with "N hidden" counts and correct app results.
  - A mode ribbon and clock; a bottom dock with Events log, Simulation, PDUs/Scenarios (Packet Tracer-style list, Complex PDU), Console and Check results.
  - Breadcrumb, selection chip, "N unsaved · not exported" chip, notification bell, legend counts.
- **Organization:** menus File · Edit · View · Insert · Simulate · Analyse · Labs · Learn; Learn ▾ holds Career, Guided exercises and Procedures; server Services panel (HTTP/DHCP/DHCPv6/DNS/TFTP/FTP/SYSLOG/NTP/AAA/EMAIL); provider PPPoE server form; File ▸ Settings.
- **Learning:** Activities (instructions, initial/answer network, scored checks, author mode); 9 new exercises (RIP, EIGRP, IPv6 SLAAC, VTP, DHCP snooping, HSRP tracking, QoS voice, PPP CHAP, PPPoE); Desktop Email app; Failure lab commands run on every platform, with real-gear-only commands listed separately.
- **Packet Tracer import/export:**
  - Packet Tracer XML, mapped clean-room onto our board. Configs are replayed through our CLI, server services are mapped, and every import gets a report card. Every built-in lab round-trips.
  - Optional built-in .pkt/.pka decoder, off by default (File ▸ Settings): verified on a genuine Packet Tracer 9.0 file; never opens or bypasses activity passwords. Cisco® Packet Tracer is a trademark of Cisco Systems; Network Atlas is not affiliated with or endorsed by Cisco.
  - A single feature registry (`src/features.ts`) drives the coverage table and "not simulated" messages.

## v33.1 — consolidation

- One current build: everything from earlier versions is included in this build; older Drive builds were removed.
- Removed source files the app and tests no longer use: `cableLayout.ts`, `cableRouting.ts`, `ui/rtStub.ts`, the `path/demo.tsx`, `world/demo.tsx` and `dc/preview/` dev previews, and `net/faultTargets.ts` (superseded by `faults.ts`). Its single-PSU rule moved into `faults.ts`, so "PSU failure" is only offered on single-PSU devices.

## v33 — what's new (polish; no new devices or features)

- **Learner journey:**
  - Home level starts honestly ("Already placed, powered, cabled…").
  - Wi-Fi clients are never told to plug in a cable; laptops join by hand in a new Desktop → Wi-Fi app (scan, signal, security, passphrase, Forget; netsh/nmcli scans).
  - Real home ISP edge: ISP fibre → ONT PON, ONT LAN → router WAN; checked from the router status page, ipconfig and ping.
  - Guide steps tick from real board state: DHCP leases, Wi-Fi association, live verify pings, and "Verify it's blocked" that can't pass on a broken network.
  - Badges need hands-on, verified work; any "Do it for me" counts as assisted, and auto-finish is "guided".
  - Pro install extras are optional on small builds; a glossary gives first-use one-liners; terminology and US spelling are consistent; tutor cards are shorter with Details.
- **Coherent designs:** a home is either a full UniFi stack or a consumer router + unmanaged switch; the guest network is isolated. IOS-XE licences are real: OSPF on Essentials is allowed, BGP needs Network Advantage, and the licence change waits for save + reload (the guide step does it).
- **Mystery faults:** symptoms only, honest health score, and only faults that can apply to the board.
- **UI consistency:**
  - Panels: one panel at a time, Escape closes it; the guide folds to a rail beside the inspector; the quick toolbar never covers gear.
  - CLI: a full-height CLI with a "Tips & next steps" chip.
  - Text and labels: "Send test ping" replaces "Add simple PDU"; button sizes and radii come from tokens; colours meet WCAG AA; labels avoid names; port LEDs sit on their jacks; amber negotiation rings.
  - Undo: Ctrl+Z covers planner builds, lab loads and map notes; R rotates.
  - Phone: menu sheet, bottom-sheet tray and guide, 44 px touch targets, full-width map.
- **Data center:** power cords in the rack rear view (inlet → outlet, feed A/B, nearest outlet; tests/cords.py). Facility tab opens from power gear. Bring-up Tier wording; racks fit on load; trays follow the rows; clearance markings are hatched; PDU names are consistent.
- **CLI:** Junos/EOS on tray devices are tested end to end, with mode tips, EOS-style ping/ip brief, config-mode show, and Linux NOSes queuing the first packet.
- **Tests:** 970 unit tests + 12 browser suites (adds tests/cords.py).

## v32 — what's new (performance & feel; no new devices or features)

- **Drags that stay smooth on big boards:** dragging moves a lifted copy on its own layer and writes the board once on drop. This covers single drags, multi-select (light copies), undo/redo glides and tidy. Enterprise device drag went from 617 ms to 16.7 ms median with 0 long tasks. Hover is CSS-only, the CSS drop-shadow filters are gone, off-screen devices are culled, and a zoomed-out view shows outlines. Saves are throttled and flushed on release.
- **Engine never blocks interaction:** one plug updates its link state in ~1 ms (`linkStateOf`). Positions don't invalidate topology. Doctor, advisor and build plan run in ≤10–25 ms idle slices (`runAnalysisIdle`) with partial results. Topology rebuilds only the components a change touches; a property test checks it matches a full rebuild. Full analysis runs ~90 ms on enterprise and ~78 ms on a 400-rack DC.
- **Motion feel:** every animation is critically damped (no overshoot) on four tokens (press 80, hover 120, UI 180, settle 220 ms). Press and hover feedback is instant; cable re-route feedback appears in under one frame.
- **2D cable placement:** cables route around every chassis body in clear channels, leave jacks straight, and bundle on lanes. Labels are placed with leader lines; device names are prioritised and fade when blocked. Power and console cords run on their own lanes. Every lab loads with 0 cables crossing a device. DC labs open in rack columns.
- **3D:** parts are batched per device and rack, with LOD (far devices drawn as painted faces), render on demand, an AABB picking index, and shaders warmed up without relinks. GB300 pod rack draw calls went from 1,378 to 328. Bench cables leave ports straight, run in side lanes and on floor runs around gear, bundle, and rebuild incrementally. Swap bench poses and camera glides share the 2D springs.
- **Data center:** floor pan and zoom use compositor transforms; heat map and particles draw on canvases; cabinet drag is ghost-only with a no-overshoot snap; telemetry and calc are cached. Smooth at 400 racks, and 400 positions now build 400 racks. The cabinet palette is always visible. 3D hall LOD; raceway drops aligned over cabinet rears.

## v31 — what's new (no new devices; perfecting the current ones)

- **Faceplates down to the pixel:** one real-millimetre jack table for all faces (RJ-45 11.7×13.5 mm opening, SFP, QSFP, OSFP), re-spaced to vendor pitch so every jack is true size. Per-model rear jacks only; no phantom console, ground or inlets. LED and serial labels are placed clear of ports.
- **Model fixes:** C9300/C9300X front order per Cisco (beacon, SYST, ACTV, STCK, SPED, PoE, MODE, console, USB); C8300 I/O side; MX204 et-0/0/0–3 + xe-0/1/0–7 at their real sizes; MX204/PA-3220/100F console on the front; FortiGate 100F built-in PSUs; EX4300 rear per Juniper; SN5600/7060X6 belly-to-belly OSFP; landscape line-card cages; UniFi DC inputs per model; model-family PSU defaults.
- **Real plugs, 2D and 3D:** plug bodies at every zoom (RJ-45 boot and latch flipped by row, SFP bails, DAC/AOC heads, LC uniboot/duplex, MPO). Power cords seated with retention clips, routed from rear inlets. 360° view shows every cord. Desk PCs drop to a floor box. Vendor pull-tab colours come from one table.
- **3D movement:** one camera rig for every 3D view. Orbit, pan, zoom-to-cursor that stops at the surface (never inside a chassis or below the floor), F/double-click framing, view cube, keys and pinch, part focus. 3D bench with racks, PDUs in side channels, desks.
- **Lighting & colour:** studio key/fill/rim with ACES tone mapping, lifted dark finishes, and role-colour edges in 2D/3D that keep the real chassis colour.
- **More room for devices:** the canvas takes 81–96% of the screen in every view (was 47–77%). One top row of menus, a folded tool rail, the tray as the only add path, and collapsible panels.
- **Non-network devices:** a Facility panel (Setpoints · Monitoring · Supply · Alarms) replaces config/CLI for PDUs, power and BBU shelves, UPS, CRAH, CDU, chillers, generators, switchgear, RPP and busway. Setpoints drive the physics (hall supply-air reset, fan cube law, CDU flow/dew point, UPS ECO/transfer time, generator auto-start). The console server keeps its CLI. The 80 % continuous rule is applied to PDU feeds.
- **Exercises & labs:** an automated audit runs every exercise's model answer; wording, port names, cable names and UI paths now match the app. Labs get sized A/B PDUs. ORv3 busbar racks are recognised by the guide. Vendor-correct health tips. Real hostnames in prompts and LLDP. Reload with Save prompts, a boot sequence and startup-config replay.
- **Tests:** the seven legacy browser suites are ported and join the release suite (11 suites).

## v30 — what's new

- **3D realism:** every model's 3D is generated from its real faceplate, with bezels, ears, vents, handles, labels and rear PSU/fan details. LEDs in 3D match 2D. NVIDIA Q3400 internals follow the user manual (8 PSUs, 10 fans). Server fronts. Part drags need a hold so orbiting never pulls a live part.
- **Passive rack hardware:** Panduit NM1/NM2 horizontal and PatchRunner 2 vertical managers, tool-less blanking panels, a vented cantilever shelf (desktop units sit on it), Cat6A shielded panels with ground bar, Cat6 punch-down, MPO cassettes with real rear Mpo1–4 slots, MPO adapter panels. MPO gender and keying are enforced.
- **Cables:** 3D routing through managers with rounded bends, service loops and velcro straps. The 3D held plug seats in the port. A Trace card follows the run end to end through patch panels, with "Route via manager" saved with the board. You can carry cables in 3D. Custom MPO trunk lengths run 1–300 m.
- **Fibre physics:** loss is checked per mated pair and per km with a design grade (TIA-568.3 max / standard / low-loss). IEEE channel budgets and reach per PHY and fibre grade come from TIA-TSB-6000 sources; 3 values are marked unverified. MPO cassette paths with polarity methods A/B/C, mirrored-port mapping, and breakout cassettes (SR4 → 4×LC). Hands-on end-face scope and clean; a dirty connector adds 0.75 dB. The verdict drives port state, DOM, CLI, trace and cable panel alike.
- **Engine:** ping and traceroute follow per-vendor LAG hashing; failover convergence is felt in pings; CPU overload causes gradual hello loss; OSPF SPF backs off. StackWise Virtual covers pairing after save and reload, MEC, fast-hello and PAgP dual-active detection, recovery mode, and renumbering. The advisor caches per site.
- **CLI:** StackWise Virtual config and shows; real reload with Save prompts and a vendor boot sequence. Startup-config replay: unsaved changes are lost on reload, and erase gives factory defaults with the setup dialog.
- **Guidance:** interactive "Walk me through it" for all 30 procedures. Each step highlights its port, PSU bay, rack U, menu or cable and auto-advances when the simulator sees it done. Hands-on badges per career level. 8 new procedures (managers, blanking, shelf, keystone panel, MPO cassette, trace, fan thermal window, UniFi firmware). Passive items get placement checklists. One guide at a time.
- **Data center 3D hall:** perforated doors, containment doors, ladder rack, fibre raceway, busway tap-offs, and floor tiles (25 % / 56 %) that change airflow. Walk mode, "Watch it get built" in 3D, IR thermography and tray fill. 60 fps on software rendering via merging and adaptive resolution.
- **Polish:** model-based hostnames from the tray (C9300-48P-1…), undo glide, rack elevation fit, planner label boxes measured from the real rendering, and a favicon.

## v29 — what's new

- **No shortcuts:** a 92-item realism audit; each fake or no-op was made real or removed. WireGuard and IPsec site-to-site tunnels (handshake only when keys and proposals match; overhead; routes), IDS/IPS signatures with per-signature disables, per-port forwarding and NAT loopback, dynamic NAT pools, firewall/UniFi Shadow Mode HA with session pickup, MLAG election and heartbeat, LACP timers and min-links, per-flow LAG hashing, Linux 802.3ad bonding, DTP, native VLAN, HSRP/VRRP/BGP/OSPF/BFD timers driving real failover times, storm control with CPU load and CoPP, mgmt0 out-of-band management in a management VRF, Wi-Fi association over RF with roaming (11r/k/v, band steering), PSU capacity, thermal shutdown and line-card power denial.
- **CLI:** every accepted no-op command now takes effect or is refused as on the real OS. Show inventory/environment/counters/log timestamps reflect the hardware and traffic. Vendor VPN/HA/NAT/IPS config: IOS, FortiOS, PAN-OS, Junos, AOS-CX VRRP/VSX, UniFi. FBOSS config sessions with commit. `show redundancy`, StackWise Virtual config. A UniFi first-run wizard.
- **Devices exact to datasheets:** weight, depth, RU and rail kit for every model (lift rule ≥18 kg team, ≥55 kg mechanical). Corrected 7804R4, C9200, USW-Pro-Max-24, PA-3220 2U, 710P. No fake rear ports or fan trays. Q3400 144×800G, vendor breakout names, server internals and fronts, real Mgmt0 jacks, verified C16 inlets with C15 cords, APC AP8868 0U PDU, rack cabinets with rail spans.
- **Cables & optics:** stock SKU lengths (patch to 50 m, DAC, AOC) with an order plan; duplex A-to-B/A-to-A, MPO gender, TIA-598 colours, bend radius enforced and warned, per-lane DOM, vendor pull-tab colours, 40G DAC type, TIA-606 labels at both ends and "Label all cables".
- **Drag-and-drop & motion:** true-scale device ghost with spring settle and keyboard carry. A connector head with a hanging cable, compatible-port highlights with reasons, seat pulse and real negotiation time. Rack U rails, cage nuts, depth/weight/lift preview, depth refusal, slide-in, 0U PDU side channels with feed checks and nearest-outlet cords. Hands-on swaps (optic bail, PSU lever, fan timer, line-card ejectors, inspect-and-clean gate, last-PSU warning) in 2D and 3D. Optics tray. One-layer pan at 60 fps; panel motion with reduced-motion support.
- **Guidance:** a Procedures library of 21 real procedures with board checks, contextual coach marks, one guidance surface at a time. Data-center power-before-cabling guide. Career levels with procedure objectives. "Do the rest for me" now completes every step with reasons. Path tool assumptions banner. World empty states (2D and 3D).
- **Data center:** cabinet drag with true footprints and clearances, "Watch it get built" timeline, airflow/recirculation and coolant animation from the model, coach panel, real cabinet loads, out-of-band management built through Mgmt0.

## v28 — what's new

- **Career path** (first tab): Home → Small business → Commercial → Enterprise → Data center → AI pod. Live objectives, failure drill, quiz, badge; Start level loads the unconfigured build + build guide; completing objectives unlocks the next level.
- **New devices, full treatment** (faceplates front/rear, LEDs, PSU/fan bays with airflow, anatomy, 3D, datasheet, firmware): Arista 7060X6-64PE, 7050DX4-32S, 7050CX4-24D8, 7280CR3A-32D4, 720XP-48ZC2, 722XPM-48ZY8, 710P-16P, 7804R4 chassis; Cisco Nexus 9508; UniFi UDM-Pro-Max, UCG-Ultra/Max, UDR7, Express 7, USW-Pro-Max-24/48-PoE, USW-Enterprise-24-PoE, USW-Pro-Aggregation, Flex/Lite, U7 Pro/Pro Max/Pro Wall/Outdoor, UNVR/UNVR-Pro, G5 cameras; rack PDUs and an Opengear console server.
- **Modules**: swappable Catalyst 9300/9300X network modules, C9400 supervisors/line cards, Nexus 9508 and 7804R4 line cards. **Optics**: copper SFP, 25G BiDi, CWDM/DWDM tunable, 40G, 100G single-λ, 400G ZR+, breakout optics, 400/800G AEC/AOC. **Cables**: Cat6A S/FTP, slim Cat6, Cat8.1, MPO-12/24 trunks with polarity A/B/C (selectable), MPO-LC harnesses, 400/800G breakouts, AEC, armoured OSP, console and power cords (PDU outlets, A/B feeds).
- **Firmware**: Arista EOS MLAG, VARP, EVPN-VXLAN (with VXLAN and MLAG forwarding); UniFi Network controller (networks, Wi-Fi incl. 6 GHz/WPA3, port profiles, zone firewall, port forwards, WAN failover/load-balance) compiled into the simulation, UniFi shells; physical show commands per vendor.
- **Failure lab**: 29 real causes (dirty fibre, polarity, MTU black hole, STP loop, DHCP exhaustion, OSPF MTU, NAT exhaustion, microbursts, PFC storm, Wi-Fi interference, clock drift, PoE, thermal, PSU/feed loss…) with symptoms, per-vendor detection, root cause and fix; Mystery mode hides the cause everywhere until revealed.
- **Performance**: per-flow throughput/latency/jitter/loss with the limiting factor; path tool TCP limit, bufferbloat, Wi-Fi airtime, overlays (VXLAN/IPsec/WireGuard) and failure risks per hop.
- **Bring it alive**: build-guide commissioning (survey, receiving, labelling, fibre inspection, certification, firmware, burn-in, failover tests, acceptance, handover); DC **Bring-up** mode (11 stages) and DC failure factors (recirculation, bypass, dew point, harmonics, breaker coordination, battery aging, generator start failure, flow imbalance, ASHRAE excursions). UniFi and Arista planner options.

## v27 — what's new

- **World** workspace: many networks in one city — homes, small businesses, commercial towers, enterprise campuses with branches, data centers and an ISP POP. Semantic zoom city → building → floor → device (2D and 3D city), inter-site WAN with NAT, per-site health with reasons. Home/commercial infrastructure: demarc/ONT, wall plates, IDFs per floor, risers, ceiling APs with channel plan, Wi-Fi heat maps (2.4/5/6 GHz, wall materials), PoE/UPS/cooling per closet, what-if walls and AP moves.
- **Data-center construction** (Data Center → View → Data hall floor plan): halls, row pairs with containment, cages, CRAH/CDU, RPP/busway, trays and raceways, Tier I–IV, grounding, fire/VESDA, security, MMR with diverse entrances, AI rows with liquid cooling; cabling (TIA-942 spaces, MPO polarity, cassettes, TIA-606 labels, pull list), plant auto-sizing, and **Monitor** (DCIM): power per PSU/feed/phase, inlet temps, CDU/coolant, UPS runtime, PUE, time playback and fault injection, power path, power plan. One-page DC summary export.
- **Real device specs**: datasheet panel for every model (ports, PoE per PSU, tables, MTU, licences, feature chips, compare); engine enforces limits live; PSU part numbers, efficiency, airflow (with mismatch warnings); NVIDIA GB300 NVL72, Spectrum-X SN5600, Quantum-X800; patch panels, cassettes, cable construction specs; 400G/800G optics.
- **From scratch everywhere**: "Build unconfigured — guide me from scratch" for every tier with a step-by-step build guide (rack → power → cable → console → base → L2 → L3 → services → endpoints → verify → save), typed into each device's own CLI (IOS, NX-OS, EOS, Junos, AOS-CX, FortiOS, PAN-OS, FTD, NVUE) with real results; "Do the rest for me". Advisor walks factory-fresh networks to healthy.
- **ISP → user path engineering**: right-click → Trace path & cable lengths: every hop with real port names, cable length breakdown, reach per speed, optical/GPON budgets, PoE voltage drop, latency, bottleneck, oversubscription, SPOFs, one-click fixes; Lengths & reach table with CSV.
- **Device behaviour**: FEC/duplex/speed mismatch, low optical margin → errors/flaps, PoE never/static caps, LLDP-MED voice VLAN on any vendor, storm-control, thermal → fan → throttle/shutdown, AI fabric (RoCE lossless/PFC/ECN, NVLink domains) with the **AI job simulator**; physical-layer CLI (environment, transceiver DOM, TDR, PoE, error counters) per vendor.
- Labs: GB300 NVL72 AI rack and GB300 AI pod (144 GPUs). Capacity tab and equipment recommendations per need.

## Start here

Download `network-atlas-v12.html` and open it locally in Chrome. To move an older workspace into this download, use **Download layout** in the older build, then open that JSON under **More tools → Sample, save and import** in v12. The topology stays beside the workflow on desktop and above it at narrow widths. **Hide tools** gives the stage the whole workspace. **More tools** contains stacking, saved layouts, cable inventory tools, and opt-in hover shortcuts.

**v26 (guidance & smoothness):** A next-best-action advisor that takes a beginner from an empty canvas to a working ping and web page (cable → gateway → addresses → web server → verify), shown as one Next step card at the top of the inspector (Do it in the CLI / Apply for me / Run check / Not now), lightbulb badges on devices that need attention, and a pulsing recommended far-end port while holding a cable. A quick-action toolbar floats above the selected device. Teaching moments explain every change (OSI layer, what and why, concept, a Try next button and an optional quick check), docked in the inspector. Learning levels (Beginner / Intermediate / Expert) set how much guidance appears. Welcome back resumes the device and tab you were on, or your exercise. Guided tour (Learn menu), expanded shortcuts sheet, gentle transitions with reduced-motion support, one guide at a time, confirmation before undoing a whole lab.

**v25 (configuring):** Undo/redo for every change (Ctrl+Z / Ctrl+Shift+Z) and a Change history you can jump back through. Shift/Ctrl-click ports to configure several at once (or pick Free/Copper/Fiber), generating real CLI. Config tab: All interfaces table (filter, status, mode/VLAN, description, IP, select-and-edit), used-ports nav, Quick setup templates (17 baselines with validated fields and a command preview), speeds limited to what a port supports, VLAN-exists hints, labelled router-on-a-stick sub-interfaces, and the router "Port status" toggle fixed. Unsaved-changes bar with a running-vs-startup diff and Save. CLI: autocomplete dropdown with real ports/VLANs/IPs, syntax highlighting, pasted configs skip the setup dialog, NX-OS interface ranges, safe recovery after a failed interface line, `show archive config differences`, `show running-config diff`. Unconfigured switch ports now sit in VLAN 1 like real gear; Health flags VLANs missing from uplink trunks. Copy settings between devices; configuration search in the command palette; descriptions in port tooltips; one consistent Linux prompt and real NIC names.

**v24:** Device anatomy for every model (front/rear parts with what/why, live LED meanings, PSU/fan bays you can insert, remove or fail, modules, beacon; also clickable in 3D/360°), hardware state that drives power, temperature and `show environment/inventory/power`. Layer 4–7 services (DNS, HTTP/HTTPS, SSH, Telnet, NTP, SNMP, syslog, TFTP, FTP) with realistic TCP/TLS/UDP exchanges, ACL and NAT effects; Config → Services; PC Web Browser, nslookup/curl/ssh; SSH/Telnet remote sessions between devices. OSI layers panel (O) built from live configuration, showing exactly where a flow stops. Vendor boot logs and the IOS initial configuration dialog; `ip default-gateway`. Health check adds security findings. Project details & export (Ctrl+E): part-numbered BOM with optics/modules/PSUs and power, IP plan, cabling schedule with labels, every device config, topology and rack drawings, and a printable design report, as a ZIP. Guided exercises are a numbered learning path with a new "Zero to network" stage (8 activities, 36 total).

**v23:** One Assistant panel (L; health K) with Health (0–100 score from ~30 diagnostic checks across physical, switching, routing, services, security, design and power, each with why it matters, a one-line lesson, one-click fix and equivalent CLI; "Fix all"; problem badge on the rail), Suggestions, Plan a network and My skills (15 skills with mastery levels, top-3 recommendations respecting prerequisites, a 6-stage learning path, saved progress). Exercises show "What you'll learn" and adaptively offer the hint then the answer after repeated failed attempts; the catalog follows the learning path. CLI coaching: one "% Tip:" under IOS errors (wrong mode, likely typo, missing argument, other-vendor syntax; `no tips` to turn off), a "Next:" row of context-aware commands and an Explain button. Graphics: 40-item visual QA pass (third-level menus, contrast, rail overflow, CLI tables, one-line status bar, fit leaves room for panels, readable names when zoomed out, cable labels above devices, larger labelled simulation envelopes, denser tray); 3D runs ~6× faster (merged meshes, contact shadows, ACES tone mapping, label declutter drawn on top with leader lines, fit-to-scene camera presets, lit exercise focus with caption above the ring).

**v22:** Every device has a role colour and icon (router, firewall, core/L3, switch, fabric, rack switch, server, GPU, storage, PC, laptop, AP, phone, camera, patch panel, power, internet) on the 2D map, tray and 3D labels. Cables are coloured by real jacket colour (TIA-598 fibre colours) or by VLAN, speed or link status, in 2D and 3D, with a legend. Guided exercises go 3D: "Show in 3D" flies the camera to the task's device and port with a ring, arrow and caption (click again for a close-up); cabling tasks show a ghost cable in the correct colour; new cables animate from port to port; X-ray mode shows seated optics. Every task has a focus, cabling tasks a ghost; four new physical activities (rack and stack, optics 101, patch-panel structured cabling, ORv3 sled install) for 28 exercises in total. Patch panels now carry every through-run pair (LC 01–24).

**v21:** Network planner (L): context-aware suggestions for the current network (30 rule families, each with a why) and a guided designer for home, small business, commercial/branch, enterprise campus and data center (Meta OCP spine/leaf or Cisco/Juniper/Aruba) that produces a rationale, bill of materials, VLAN/IP plan, cabling with reasons, config steps and self-checks, then builds the network on the map fully cabled, configured and laid out (DC gear rack-mounted). Connection explainer: enlarged labelled connector drawings (RJ-45, LC, MPO, SFP/QSFP optics, DAC/AOC, power) with why this port/cable/module, specs (IEEE clause, wavelength, reach, jacket colour), alternatives, install tips and link warnings; plug tags (SR/LR/CWDM4/DAC/C6…) on faceplates and cable labels on hover. Desktop menu bar (File, Edit, View, Insert, Tools, Simulation, Learn) containing every tool, and right-click menus for devices, ports, cables, the map and 3D. Hover pop-ups auto-hide after ~2.5 s.

**v20:** Guided exercises now run inside the Network Builder as a floating, draggable activity panel (G): 24 Packet-Tracer-style activities (cabling, switch basics, VLANs, trunks, STP, EtherChannel, router-on-a-stick, L3 SVIs, DHCP relay, static routes, NAT/PAT, OSPF, extended ACLs, port security, three troubleshooting labs, traffic bottleneck and voice quality, rack power/airflow, ORv3 rack build, Meta RSW bring-up, ECMP plane failure, FBOSS dark optic) with live auto-checks, progress, hints, model answers, "Run it" and "Do it for me"; the Guided exercises tab is a catalog that opens them in the builder. Traffic generator (T): steady-state flows with fair sharing, oversubscription loss, queueing latency/jitter, ECMP/ACL-aware paths, link-load colouring and moving traffic, counters in tooltips and CLIs. Engine: EtherChannel (LACP/PAgP/static), ACLs with hit counts, NAT/PAT, port security with err-disable, syslog buffer (LINK/LINEPROTO/OSPF ADJCHG/CDP native VLAN/EtherChannel/psecure), vendor-correct routing defaults (NX-OS/Junos/FBOSS), DHCP relay from the CLI. CLIs gained show logging, ACL/NAT/port-security/EtherChannel commands, OSPF interface/database views, many IOS/NX-OS/Junos/FBOSS show commands, netsh and ip addr/route on hosts, and consoles print live syslog. Data center: rack power (A/B PDUs, ORv3 power shelf + BBU hold-up), heat and airflow warnings, rear view, device power draw, rows with hot/cold aisles, blanking panels, PDUs and power cords in 3D. Saves are compact and never silently lost (recovery copy), limits raised to 250 devices / 1000 cables.

**v19:** a real simulation engine (src/net): VLANs, 802.1Q trunks with native VLAN, MAC learning, rapid-PVST spanning tree (root election, blocked ports, storms when disabled, PortFast/BPDU guard), ARP, ICMP with correct TTLs and unreachables, DHCP (DORA, excluded addresses, ip helper-address relay), router-on-a-stick, L3-switch SVIs, loopbacks, static and default routes, OSPF with DR/BDR and ECMP, simple eBGP, traceroute. Vendor CLIs by model (src/cli): Cisco IOS-XE (user/privileged/config modes, abbreviations, ? help, caret errors, | include/section, show run/ip route/ospf/vlan/spanning-tree/arp/mac/dhcp…, copy run start), NX-OS, Junos (set/delete/commit/rollback), Arista EOS and Meta FBOSS (fboss2 show port/route/arp/bgp/transceiver). Hosts get a Windows Command Prompt or Linux terminal (src/hostShell.ts). Meta/OCP hardware: Wedge 100S-32X, Wedge 400, Minipack, Minipack2, Backpack, Arista 7368X4, Yosemite V3, Tioga Pass, Grand Teton, Bryce Canyon, ORv3 power and battery shelves, 21-inch Open Rack V3 racks with OpenU, QSFP28/56/DD optics (CWDM4, SR4, PSM4, FR4, DR4, DAC, AOC) and MPO cabling; every faceplate port is now simulated (up to 128 per chassis). Workspace: Packet-Tracer-style bottom device tray (categories, Connections incl. Automatic, Labs), slim tool rail (Select/Pan/Inspect/Delete/Note/Add simple PDU), Realtime vs Simulation with a docked event list, OSI-layer and PDU-format views and moving envelopes, device tabs Physical/Config/CLI/Desktop (Config writes the same config as the CLI and echoes the IOS commands), Inspect tables, notes, structured overhead-tray cabling in the Data Center, and ready labs (Meta F16-style pod, campus, inter-VLAN routing). Behaviour and hardware details are simulated teaching models, not certified replicas; FBOSS naming and some Meta hardware details are illustrative and labelled as such.

**v18:** every simulated port now has live, simulated telemetry derived from the board — negotiated speed/duplex (from both connectors), MTU, mode, cable type and approximate length, PoE class and draw (C9300-48P, C9200L-24P-4X, EX4300-48P, CX 6300M with example budgets powering APs and phones), optical DOM (Tx/Rx dBm against warning/alarm thresholds, temperature, voltage, laser bias; LOS when the far optic is wrong or dark), counters and utilization, the LLDP neighbour (through patch panels) and the MAC addresses learned behind each switch port. Hover a port for a tooltip; click it for a tabbed deep dive (Link · Optics · Traffic · Neighbors · PoE). Device cards show temperature, uptime, PoE budget and a clickable port matrix laid out like the faceplate. Faceplates (2D and 3D, all models) draw each jack like the real part — RJ-45 shields with contacts and latch, SFP/QSFP cages with spring fingers, link/activity LEDs per port, plugged RJ-45 boots and fibre LC connectors in the cable colour, optics with SR beige / LR blue bails, DAC shells — plus status-LED legends, PoE badges and port numbers that appear as you zoom in (press **F** to zoom to the selected device, **0** to fit). The faceplate label is now the port name everywhere (e.g. TenGigabitEthernet1/1/1 on the C9300 uplink module). New CLI: `show interfaces <port>`, `show interfaces <port> transceiver detail`, `show power inline`, `show mac address-table`. **Ctrl/⌘ K** opens a command palette to jump to any device or port, hold a cable, add a model or run an action; **?** lists shortcuts. All telemetry values are simulated teaching values.

**v17:** a **Live guide** (bottom-right, in 2D maps and both 3D views) watches what you are on — nothing, a hovered or selected device, or a port — and suggests the next step with a one-click fix (power on, reseat PSU, enable port, seat the right optic, apply the access VLAN or trunk, trace a path) plus the matching practice commands; **Run in CLI** opens the device console and runs them for you. Hovering a device shows a read-only status summary (model, power/PSUs, links up, VLANs, what still needs setting up). Clicking a device opens the Inspector with a **Setup checklist** (powered on, redundant power, cabled, links up, ports configured, reaches a peer) and one-click fixes, then the device controls; clicking a port adds its suggested commands. The equipment library now starts with a **Cables** tray — Cat6, Cat6A, OM4 LC, OS2 LC and SFP28 DAC: drag one onto a port (or click it, then click a port), then click the far-end port. Ports that can't take that cable dim, wrong drops explain why, and the matching SR/LR optic or DAC plug is seated automatically. Esc puts the cable back. Works in 3D too (click the cable, then click ports).

**v16:** clicking a device or port opens the **Inspector** in the side dock (Settings, CLI and 360° tabs) instead of a floating card, so nothing covers the gear you are configuring; it opens even when tools are hidden and closes again with **Done** or Escape. Arrange in both workspaces: drags snap to a grid and to neighbouring devices with pink alignment guides; Shift-click or Shift-drag a box to select several devices, drag them together, or use **Align tops / Same row / Align left / Distribute**; **Tidy layout** glides gear into rows by role (edge → core/distribution → access → servers → endpoints) with one-click **Undo layout**. In Data Center, a live slot preview shows exactly which U a dragged device will occupy (green) or why it can't go there (red). Cables and outlines stay crisp at any zoom, the dragged or selected device is drawn on top, and hovering a device highlights its cables. Motion respects reduced-motion settings.

**v15:** a searchable **Equipment library** (left of the map) shows a real-panel preview of every model, grouped Switching, Routing, Security, Servers, Wireless & voice, Endpoints and Structured cabling. Added Catalyst C9200L-24P-4X, Catalyst C9500-48Y4C, Juniper EX4300-48P, HPE Aruba CX 6300M, Juniper MX204, Palo Alto PA-3220, FortiGate 100F, Dell PowerEdge R660, HPE ProLiant DL380 Gen11, Dell OptiPlex 7010 Tower, Cisco CW9166I and Aruba AP-635 access points, and the Cisco IP Phone 8841, with per-model rack heights, vendor port names and connector rules (for example, all-SFP28 switches and the MX204 need optics or DAC, not Cat6). 2D, Data Center and 3D are all drawn from one panel definition. PoE power and Wi-Fi radios are assumed, not simulated.

**v14:** the map and 3D scenes are light so dark equipment stands out. Each device is drawn as its real front panel: Catalyst 9300-48P with 48 RJ-45 ports in blocks of 12 plus the 8-port SFP+ module, Nexus/QFX/Aruba with 48 SFP28 + QSFP28 cages, C8300 bays and ports, FPR-1140 ports, R760 rear I/O, Corning 24-LC panel and the Precision laptop with its USB-C Ethernet adapter. Outlined ports are the simulated ones you can cable and configure. In the **3D bench** and **3D racks** views, click a port to open the same port settings card. In **Data Center**, the rack elevation is the same workspace: the same gear, ports, cables and settings, drawn inside racks. Use **+ Rack**, drag gear from the palette or the staging bench into a rack unit, or click **Auto-rack**.

**Fastest way to build (2D map):** drag gear from the **Drag to map** palette onto the map (or click a tile). Drag from one port dot to another: compatible free ports light up and the right cable type is picked automatically; incompatible drops are refused with the reason. Click any device to rename it, change model, power, open 360°/CLI or see its ports; click any port to see its link and apply the suggested access/trunk setting, change optics or cable type, disable it or unplug the cable — right on the map. During wiring practice the next port pair pulses.

The dock steps below remain for guided work and for 3D/rack views.

1. **Add:** Choose a device type and model, place gear, or start the built-in wiring practice on an empty workspace. The practice stages a workstation, access switch, distribution switch and server without prewiring them.
2. **Connect:** In 2D, click a free start port then a far-end port, or choose A and B in the panel in any view. Matching ports light up and the panel shows the connector and cable options. **Create direct link** installs one typed cable between those two ports. Incompatible or used ports cannot be connected. Select an installed link to inspect its two ends, carrier and exact cable, configure either end, or disconnect it.
3. **Configure:** Select a port on the map or in the panel. The tutor explains connected-port state and proposes applicable VLAN profiles; practice teaches access VLAN 20 and matching trunks. You can apply the recommendation, edit manually, or read/run the supported simulated IOS-style commands. Optics, power and port admin state update link status. A model or optic change can leave an installed cable down; it is not silently removed from the workspace.
4. **Verify:** Select the source and destination and run the Layer 2 path check. It reports where forwarding stops, distinguishes tagged from untagged frames, and highlights the path. Changing configuration invalidates the old result.

## Cable models

- **Cat6 or Cat6A:** RJ-45 Ethernet data ports, including the workstation's simulated USB-C Ethernet adapter. In this practice the server uses its data NIC, not its dedicated management jack.
- **OM4 duplex LC:** Compatible SR-equipped ends, or the appropriate segment of a passive LC run. **OS2 duplex LC:** Compatible LR-equipped ends. The simulator checks fiber family and common modeled line rate; a passive run also needs a corresponding far end to report carrier.
- **SFP28 passive DAC:** Copper twinax with integrated plugs, both ends set to DAC on supported SFP28 cages. Try two rack servers using the example SFP28 OCP card at `Fo1`. The 10G SFP+ and illustrative QSFP cages are not silently treated as equivalent.
- The 2D map uses schematic `Cu`/`Fo` aliases for the supported connections. Older type-less layouts and challenge links still load; these retain simplified lab assumptions and are not represented as validated physical cable selections. Inspect model-specific faceplate names in the equipment view. Not all pictured jacks have a simulated interface.

This is a Layer 2 teaching simulator, not a packet capture, a full routing/STP/vendor OS emulator, a real hardware compatibility matrix, or official training/sign-off. Vendor images and devices are illustrative; exact part numbers, airflow, length, power budgets and optical tolerances are outside scope.

## Build and test

Require Node.js 22+ and Python 3. Run `npm ci`, `npm test`, `npm run build`, then `python3 scripts/offline.py`. The script creates `network-atlas-uplink-pilot.html`; `dist/` can be served as a static site. `THIRD-PARTY-NOTICES.txt` is in `dist/` and copied into the offline HTML. No remote or live deployment is configured.

Set `CHROMIUM_EXECUTABLE` to your Chromium binary and install Python Playwright for browser tests. `tests/builder.py` tests visual wiring, device configuration, Layer 2, 3D, portable layouts and narrow-screen flow; `tests/browser.py` covers the separate Guided exercises, WebGL fallback and offline behavior. The release suite is `tests/builder.py`, `browser.py`, `tour.py`, `swap.py`, `chassis.py`, `hardware.py`, `manage.py`, `navigation.py`, `stacking.py`, `switching.py`, `toolbox.py` and `cords.py` (power cords in the rack rear view: PSU inlet → PDU A/B outlets, nearest-outlet drop, Esc cancels); run each with `python3 tests/<name>.py` after building the offline HTML. `tests/instruments.py` checks the field instruments (right-click a cable → Test with ▸ by media; certifier PASS, a crimped split pair FAILs NEXT, undo, OTDR events). `tests/layout.py` checks the workspace layout (dock / float the tray, tools and configure window, snap zones, resize, keyboard move, persistence, Reset, phone sheets); `tests/portnames.py` scans visible text, tooltips and aria-labels for internal port ids; `tests/guide.py` checks the guide panel (How-to library → Start, Show me, Do it for me, float / dock / rail, phone sheet); `tests/wan.py` checks Meraki SD-WAN & traffic shaping, WAN emulation and the data-center design package export. `tests/zoom.py` checks the 2D map camera: the map owns its wheel (ctrl+wheel / pinch never page-zooms), cursor-anchored proportional zoom, sideways swipe pans, one commit per gesture, gliding zoom buttons, pan + wheel composing, and rack-elevation culling.
