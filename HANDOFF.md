# HANDOFF — read this first, update it before you stop

_Last updated: 2026-12-11 (morning, ~07:22) by Metamate on Ian's Mac._

**18:50 (Claude Code):** Ian's browser run (18:19–18:34) of `contextswitch simmode instruments builder altkeys toolbox cliguide guide switching portcard studio configure fullnet check`: **13/14 passed**, so task 0 and 6b are browser-proven. `configure` failed in the 3D city (`tests/configure.py:113`: no `.w3d-label` for the busiest site; it passed at 13:50). That is in the World 3D code, which has Metamate's uncommitted 16:42 World changes: **Metamate, please check it.** Task 8 is done (`4d2e76c`: `tests/timing.ts` `budget()`, `ATLAS_TIME_SCALE=3` for parallel runs, in AGENTS.md). **19:10:** the task 0 follow-up (one toolbox in front) is committed as `8dd3f1e` (checker GO after two NO-GO rounds), and `release/` was rebuilt from it at 19:10 (the HTML/dist also hold 54 uncommitted files from the other AIs). **Ian, from Terminal:** `scripts/run-browser-suite.sh contextswitch simmode instruments toolbox explain academy builder altkeys guide check configure uiaudit apple swap` (contextswitch cases G–N are new and have never run).

## 2026-12-11 — 3D service cords and rebuild cleanup (Codex)

Power and console sockets now work in the 3D rack workspace and Network Builder bench, including vertical rack PDU outlets. Click a connected service socket to select its cord; click a free socket to carry a compatible lead and click its far-end socket to connect. The cable card now handles service cords, with accurate Connected / No power status, labels, compatible type changes, tracing, unplug and replug. Refused replug attempts keep the cord and action intact. Carried leads, ghosts, focus highlights and live rack-drag previews use actual front/rear service sockets. Unplug/reconnect preserves the original cord ID, label, age, length, routing metadata and endpoint orientation while keeping engine PSU-feed updates.

Service cords join Ghost/Indicators, cable picking, sheaths and endpoint markers. Bench hardware rebuilds remove the old cable cache before rebuilding; cleanup releases owned tubes and instance buffers while preserving shared labels, split boots, heads and retention clips. World socket positions are included in data cable cache keys so moving a rack also moves its other devices' connected cables. Removal fades have independent geometry and survive cache cleanup. Details: `docs/3D-RACKING.md`.

Proof: final independent checker **GO**, focused suites **29/29**, final combined `ATLAS_TIME_SCALE=3 npm test -- --test-concurrency=4` **1,926/1,926**, and fresh `tsc --noEmit` clean. Earlier combined failures in the concurrent STP/learning edits were corrected by their owners and rechecked green. `tests/3dcords.py` and the expanded `tests/rackmanipulation.py` parse; browser runtime remains pending because Chrome launch from this environment failed before app execution in the previous session. Ian runs from Terminal after packaging: `scripts/run-browser-suite.sh 3dcords rackmanipulation camera3d chassis cords`. No browser gesture pass is claimed. Packaging follows this checked commit with `scripts/package.sh`; `../release/BUILD.txt` identifies the revision and concurrent uncommitted source included in HTML/dist. Other agents' STP/learning changes are preserved and excluded from this commit; this handoff commit adds only this session note.

## 2026-12-10 — 3D racking (Codex)

Direct manipulation in the 3D Data Center rack workspace: grab a device body, snap to another U/rack or release outside the rack face to stage it off-rack. Preview rejects overlapping slots, incompatible rack standards and bad multi-U fits; release saves one undoable edit and inherits the destination site/room. Escape, pointer cancellation and window blur restore placement. Connected data and actual console/power cables follow live sockets, including selected cable sheaths/markers and Indicators boots. Unrelated cable batches remain intact; the moving device's illustrative automatic PSU lines hide during the grab. Rack placement stays fixed at its U instead of using the old offset settling animation. Ports, component clicks, part gestures and Hand/box tools keep their existing ownership. 0U equipment retains its side-channel mounting controls.

Front/rear parity: the opposite face now uses its own shared 2D panel specification for extras, jack hardware, LED legends and printed decals in rack/bench/detail-hall/360° meshes. The hall overview opens the rack elevation for manipulation; World buildings continue to open their original workspace. See `docs/3D-RACKING.md`.

Proof: independent atlas-checker **GO** after resolving stale cable FX, component clicks, power illustration, breakout cleanup and extra-pointer issues. New/focused tests **14/14**; final combined worktree unit suite **1,882/1,882**, `tsc --noEmit`, Vite and offline build green. `tests/rackmanipulation.py` parses, but runtime launch failed **before app execution** with Chrome `MachPortRendezvousServer ... Permission denied`, logged in `/tmp/atlas-qa/logs/rackmanipulation.log`. Ian runs from Terminal: `scripts/run-browser-suite.sh rackmanipulation camera3d chassis cords`. No runtime gesture pass is claimed. Existing hardware/world/curriculum/toolbox edits are preserved and excluded from this commit. Packaging uses `scripts/package.sh` after this checked commit; `../release/BUILD.txt` records its exact revision and the pre-existing uncommitted files included in HTML/dist.

## Status in one paragraph

**One package** (Ian, 2026-12-10): `~/Downloads/network-atlas/repo` on branch `main` is the only copy we edit; no more versioned folders (see AGENTS.md, "One package, always"). **The folder move is done** (13:32): the v52 drop is in `archive/v52/`, and the first `release/` was built from `6240d39` at 13:31 (`release/BUILD.txt`). Latest commits: `cb001a9` (timing tests), then `c11db1e` (task 0, toolbox dismiss, v54). `release/` built 15:36 from `c11db1e` (its HTML/dist also hold Metamate's 26 uncommitted, green files). Unit tests 1,832 green on committed work; tsc clean. (Metamate's uncommitted Ciena/PON work may make the live tree's `npm test` red: not ours.) Browser: release suite 19/19 green twice (11:31, 13:50; `/tmp/atlas-qa/summary-release19-*.txt`). The 18 area tests (`fullnet check guide cliguide academy explain hwcard portcard instruments camera3d dcselect diagram altkeys onboarding studio highlights …`) **have not been run yet**. Task 6b (verify commands, STP mode text, palette hints) is committed after it (checker GO). **Now:** Ian runs `scripts/run-browser-suite.sh contextswitch simmode instruments builder altkeys toolbox cliguide guide switching portcard studio configure fullnet check` (task 0 + 6b browser proof; never run yet), then the 18 area tests. Next code work: task 7 and the 6b leftovers, both waiting for Metamate to commit their files (`topology.ts`, `ConfigTab.tsx`, `moments.ts`, `power.ts`, `hardware.ts`). Task 0 (toolbox dismiss) is committed: `c11db1e`.

**07:43 handoff (Metamate):** Ian's 2026-12-10 22:20 Terminal run confirmed **4/5 green** (`configure`, `swap`, `world-zoom`, `world-tour`) plus desktop 1440×900 `workspace-handoff` green; phone 390×844 `workspace-handoff` caught `.world-arrival-mobile` sitting under `.tool-rail`. Fixed in `src/builder-workflow.css` (drop pill to `top: 56px` under `.full-canvas:is(.has-rail,.has-subbar)`, `z-index: 21`, reserve `.viewcube` width `calc(100% - 160px)` when `.has-viewcube`, gate `.lab-stage.has-stepper .viewcube` behind `@media (min-width:861px)`, and keep phone 3D `.scene-subbar` full-width & single-row) with regression test in `tests/ux-polish.test.ts`; `npm test` **1,887/1,887**, `tsc --noEmit` 0 errors, build green.

**21:57 handoff (Metamate):** Committed both checked slices cleanly on `main` (`532104e` hardware batch, `2b97191` guided curriculum + World transitions + 5 browser fixes) and refreshed `../release/`. Next learning slice: visual ARP + Ethernet frame + IP packet / default gateway walk on the same house board.

## Claimed right now: other AIs, don't edit these files until the claim is removed

More than one AI works in this repo (Claude Code and Metamate were both active on 2026-12-10). Before editing, add your claim here; remove it when you're done. If a file you need is claimed, work on something else or wait.

| Claimed by | Since | Files | For |
|---|---|---|---|
| Codex | 2026-12-11 | `src/RackScene.tsx`, `src/sceneCableAnchors.ts`, `src/cableView.ts`, service-cord hooks in `src/Builder.tsx`, new scene-cord helpers/tests, `docs/3D-RACKING.md` | 3D power/console socket and cord interaction; preserve Metamate UI work; handoff edits limited to this row/new session note |
| Metamate | 2026-12-10 ~22:23 | `HANDOFF.md`, `src/builder-workflow.css`, `tests/ux-polish.test.ts` | Fix phone `.world-arrival-mobile` overlap under `.tool-rail` (`workspace-handoff.py:57`) |

## Where to continue

1. Read `/tmp/atlas-qa/summary.txt` for the latest browser results. If they are gone, ask Ian to run `scripts/run-browser-suite.sh` from Terminal.app.
2. Pick up the top **Open task** below. Use plan → build → check (see AGENTS.md).

## Done (unreleased — in the working tree, not committed)

| Change | Files | Proof |
|---|---|---|
| *(none — working tree clean on `main`)* | — | — |

## Open tasks (priority order)

0. **TOP PRIORITY: Ian's toolbox-dismiss request (2026-12-10).** In his words: "when i hit on exercise, it doesn't automatically exit out of toolboxes that i have open. for example, i open up the cable tester toolbox and i then later choose to open up an exercise, it doesn't want to pull up the exercise but it keeps the screen on the toolbox … all toolbox exits/minimize/cancels after opening up a different exercise, start a new build, project etc". Wanted: every context switch (an exercise/lab/mission/how-to start, File › New workspace or new build, loading a preset, opening Project Studio, World/DC/Builder navigation) dismisses every open toolbox (the dock's Test & tools instruments, tool panels, armed tools like a pending cable or probe) and shows the new screen. Opening a different toolbox brings it forward. Prove it test-first: a unit test on a `.ts` module and a browser test (open the cable tester, start an exercise, assert the exercise is visible and no tool panel covers it).
   - **Built and committed (checker GO after 4 rounds; see Done):** `src/ui/contextSwitch.ts` + `dismissToolboxes` / `openExercisePanel` / `exLive` in Builder.tsx; unit 13/13. **Still to prove in a browser:** Ian runs `scripts/run-browser-suite.sh contextswitch simmode instruments builder altkeys toolbox`. If `contextswitch` fails, read `/tmp/atlas-qa/logs/contextswitch.log`: the test was only py_compiled, so a selector may need adjusting.
   - **Browser-proven** in Ian's 18:19 run (`contextswitch` passed, with `simmode instruments toolbox altkeys guide`).
   - **Follow-up, one toolbox in front: DONE, committed `8dd3f1e`** (checker: NO-GO with 7 findings, then NO-GO on the tray lift and the Traffic cap, then GO). Plan and Ian's calls: `docs/PLAN-toolbox-front.md`. Rules: `frontFor` / `minimizeWin` / `restoreWin` in `src/ui/contextSwitch.ts`. Any panel closes every other one (strict v33 rule; Explain, Inspect, UniFi, How-to and the learning host joined the list; the v44 pair is folded in). An instrument or a dock tab opened from outside the dock closes the tool panels; from inside the dock (its own picker) nothing closes. Panels end above a docked dock and a bottom device tray (`--ws-dock`, `--ws-below`). A floating dock is minimized for a new panel and restored to where it was; the Simulation dock in Simulation mode stays. The Academy closes like any panel, keeps its running ticket and keeps counting commands (module-level `kept` / `track` in `Academy.tsx`); any board switch except its own forgets the ticket. `.osi-panel` → `.osi-lens`. Proof: unit 22/22; clean copy 1,875/1,875, tsc, vite build. **Browser not yet run** (Ian, see Status).
   - Low, from the checker (not blocking): the bottom tray resizes up to 380 px, but Explain / Assistant / OSI / History / Traffic keep fixed bottom constants (140–170 px). Past ~130 px of tray they cover the dock's top edge (Traffic slides under it past 144 px). Fix: move those constants to `--ws-below`, re-deriving each one (they already allow for the default 78 px tray).
   - Still open: in Simulation mode with the dock on PDUs / Scenarios (not the Simulation tab), a lab load closes the dock.
1. **Contradiction sweep:** **34 of 35 fixed and merged** into `repo/` (1,803/1,803 unit tests, tsc clean, `dist/` and the offline HTML rebuilt at 09:47). Details are in `docs/CONTRADICTIONS-2026-12-10.md`; the patches are in `/tmp/atlas-patches/`.
   - **Checker NO-GO (10:05), now fixed (10:30):**
     - F1 / F2: Capacity and DC plan read the engine reach table.
     - F3: EOS with no mode is MST in the engine too (`stpIsMst` / `stpPriority` in topology.ts). The Doctor gives `spanning-tree mst 0 priority 24576` on MST cores.
     - F4: `stpInstance` / `stpRoot` use per-VLAN or MST priority.
     - F5: generic PSU text names the commands per OS; `psuShow` is exported.
     - F6: handbook derives from COOLING_TYPES.
     - F7: the OSPF P2P display uses the engine rule.
     - F9: the peak artefact assertion was dropped.
     - Follow-up: the EOS `stp-root` intent now uses `spanning-tree mst <inst> priority 4096` on MSTP, and keeps `vlan-id` in rapid-pvst (A276 test covers both). lineWhy explains the mst line.
     - The final checker pass is running.
   - **Second checker NO-GO (11:00), fixed (11:12):**
     - N1: the Arista dual-ISP pair runs rapid-pvst; the guide/Mission type the mode first. guide.ts now drops only `spanning-tree mode mstp` on EOS.
     - N2: Arista campus/commercial use `spanning-tree mst 0 priority` (visible in running-config).
     - N3: the moments card handles MST.
     - N5: `show spanning-tree root` uses `prio+inst`.
     - N6: the suggest root-pinned check uses `stpPriority`.
     - N7: the how-to root fix is per OS.
     - AOC texts read the reach table.
     - `build.ts` `l2Cli` EOS root line follows the mode.
     - **Third checker (11:25): one blocker, B1, now fixed (11:33).** `build.ts` l2 step Apply wrote a hidden `stp.priority`. It now stores what its CLI line stores (EOS MST → `mst.priority['0']`; IOS/NX-OS/EOS-pvst → `stpVlan`; Junos/AOS-CX → `stp.priority`). Test `checker B1` in net-build.test.ts was proven red without the fix.
     - **Non-blocking, from the third checker (all pre-existing):**
       - `dualisp.ts:211` Arista summary says the IOS access switches use `ip route 0.0.0.0/0`; their running-config has `ip default-gateway`, and the test's `ciscoOnly` list forbids the right phrase.
       - The `stp-root-access` drill can't be fixed as taught. The fault sets a hidden access `stp.priority=0`; the how-to (4096) and the Doctor (24576) fixes leave A-SW1 root; the Doctor text says "elected by lowest MAC".
       - The moments card for `mode rapid-pvst` + `vlan-id` on an MST core says "Bridge priority 32768", with no mention of the mode change.
       - EOS has no `pvst` mode, but `ios.ts:342`, the `stp-mode` intent and the guide can produce it.
       - `coach.ts:149-150` calls `mode mstp` "PVST+".
       - ConfigTab's "Spanning-tree priority" field writes the hidden `stp.priority` (same class as B1).
     - **From the B1 GO (non-blocking):**
       - Junos Apply stores `{priority}` while the CLI commit also stores `mode:'rapid-pvst'` (no visible difference).
       - FBOSS (DC meta-ocp) l2 steps fall through to IOS lines, which bash rejects: the whole step is invalid on FBOSS.
     - **N4 open:** citation A276's "fixed" note (`src/learn/citations.data.ts`, generated from audit.json by tools/gencite2.py, not in this repo) still says the EOS intent types `vlan-id`. Regenerate it with a note covering both modes.
   - **Known side effects:**
     - The app-hosting preset's VLAN 199 root moved from OOB-SW to LEAF-2: EOS now advertises its MST0 priority.
     - F7 means one-sided `ip ospf network point-to-point` shows BROADCAST. Real IOS would show P2P on that end. Modelling the network-type mismatch is the proper fix.
   - **Open from builders:**
     - AOS-CX may have the same mode split EOS had: `aruba.ts` treats no mode as MSTP, the engine treats it as PVST.
     - SwapBench can't name the device's own PSU command: it needs the caller in Builder.tsx to pass `psuShow(d)`.
     - The DC plan treats `qsfpdd-4x100g-aoc` as a structured trunk.
   - **Browser run to do (Ian, Terminal):** `scripts/run-browser-suite.sh builder dcspace browser tour swap chassis hardware manage navigation stacking switching toolbox cords apple studio-units world-stability dccabmenu configure uiaudit diagram hwcard explain dcselect camera3d cliguide guide academy portcard instruments altkeys onboarding studio fullnet check highlights`
   - **Notes only:**
     - F8: `defaultModule('SR4-400','NVIDIA')` is now the Generic SR4; the NVIDIA parts moved to VR4-400.
     - F10: the power.ts datasheet overlay also changed 93180YC-FX3 to 325/600 W, FortiGate-100F max 39.1 W, UDM-Pro PSU 50 W, UNVR max 100 W, UNVR-Pro PSU 200 W, UX7 max 22 W.
     - PAN-OS `show routing protocol …` is the legacy routing engine; ARE uses `show advanced-routing …`.
   - **Skipped:** dc-power-hardware-7 (Arista 7804R4: 8 vs 6 PSU slots). It needs the 7800R4 datasheet's power-supply table.
   - **Decisions for Ian:**
     - The GB300 pod now warns "not N+N at peak", because the illustrative tray watts (143.1 kW) exceed one feed's 4 × 33 kW.
     - Cat8 is 30 m at all rates (the conservative reading of citation A113).
     - The 400G 3 m DAC SKU was removed.
   - **Unfixed leftovers:** citation A295 still lists FortiOS `get router info bgp summary`, which `recover()` no longer offers; 800G SR8/VR8 connector polish is unproven.
   - Worktrees `../wt/*` were removed at 10:15 after merging; the patches are kept in `/tmp/atlas-patches/`.
2. ~~`dcspace` failure~~: **verified fixed**. It passed in Ian's 11:20 run at 1280/1440/1840 (`/tmp/atlas-qa/summary-release19-1131.txt`).
3. ~~Rebuild and rerun `builder`~~: **verified fixed**. It passed end to end in the same run (316 s).
4. ~~Finish the browser results~~: done. `configure`, `uiaudit`, `dccabmenu` and 14 others pass.
5. **Rest of the browser suite:** there are about 60 `tests/*.py` files; the release list covers 19. Run the others (`world-*`, `studio`, `academy`, `mission`-related, …) and triage.
6. **TRUTH-v49 open rows:** 46 claims are "N" (recounted from `src/learn/citations.data.ts` on 2026-12-10; the doc said 43) (not yet verifiable) and need lab confirmation (CML, cEOS, N9Kv). The list is in `docs/TRUTH-v49.md`. Ian has a CML package in ~/Downloads (`cml2_f_2.10.1-21_amd64-23-pkg.zip`).
6b. **Next contradiction round: mostly done (committed in the 6b commit; see Done).** Fixed: all 7 verify commands (6 fully; the MX204 NAT step now teaches no lines and explains why, because Junos NAT isn't modelled), the ⌘K palette hints (⌥ form; "Send test ping" was right: ⌥P *is* the test-ping tool, internally called `pdu`), EOS `show spanning-tree summary` and every other mode display (`src/net/stpMode.ts`), EOS/NX-OS `pvst` offered or accepted, `coach.ts` "PVST+", the Arista dual-ISP plan vs guide (now rapid-pvst + `vlan-id` on EOS gateways above IOS/NX-OS access), the dual-ISP `ip default-gateway` summary, and the `stubDesign` AP rule. **Still open:**
   - Blocked on Metamate's uncommitted files (do after they commit): the ConfigTab "Spanning-tree priority" field (`ConfigTab.tsx:93`) writes a hidden `stp.priority`; the moments card after `spanning-tree mode rapid-pvst` says "Bridge priority 32768" (`learn/moments.ts`); Cat8 30 m in five literals (hardware.ts, path/budget.ts, linkRate.ts, cableSpec.ts, dc/catalog.ts); the 8 PoE switches where the power card and the Datasheet tab differ (power.ts).
   - **Needs a source or a lab:** is `speed 25g-4` real EOS syntax? It's taught in `intents.ts` and simulated in `ios.ts` (~:1731), and `tests/verify-cmds.test.ts` 6b-6 uses it. Two checkers and a builder believe EOS breaks out with `speed 25g` per lane (or `100g-4`-style lane forms). Check the EOS manual or cEOS before changing it.
   - **Decision for Ian:** the generic build plan pins roots at 4096/8192, while the dual-ISP preset uses 24576/28672. Mode, command family and root order now agree for every vendor; only the numbers differ.
   - Cosmetic: FortiOS `get router info bgp summary` prints "N BGP AS-PATH entries" using the neighbour count.
   - Junos NAT on MX (inline NAT or `services nat`) is not modelled; the MX204 NAT step teaches nothing until it is.
7. **AOS-CX STP (pre-existing, found by the checker):**
   - `aruba.ts` shows MSTP when no mode is set, while the engine runs PVST for AOS-CX (`stpIsMst` is false). Running-config prints `rpvst` whenever `stpVlan` exists.
   - The AOS-CX make-root intent stores mode `mst`, so the root moves only through the sys-id-ext gap.
   - The Doctor's AOS-CX fix `spanning-tree vlan … priority 24576` is refused (the AOS-CX range is 0–15).
   - Fix the same way as EOS: one mode rule in `stpIsMst`, with the intent and Doctor following it.
8. **Flaky timing tests: DONE** (`cb001a9` stalls, `4d2e76c` overload). Every wall-clock bound goes through `tests/timing.ts` `budget(ms)`: strict by default; `ATLAS_TIME_SCALE=3 npm test` when runs share the machine (AGENTS.md). Load-average scaling was rejected: on Ian's Mac loadavg sits at 100–200 (security agents), so it would always loosen every bound. History:
   - **Fixed:** `exercises.test.ts:43`, `net-interaction-perf.test.ts` (idle analysis) and `planner.test.ts:91` now assert on the fastest of up to 3 runs. The idle-analysis retries replug a *different* cable, because re-analysing the same board hits warm WeakMap caches (≈2 ms vs ≈15 ms cold) and would hide a slow cold path (checker NO-GO, then GO after the fix; a /tmp copy with tiny thresholds proves a slow cold path still fails).
   - **Still open:** with two full `npm test` runs at once (≈2× oversubscribed on 10 cores), real contention still trips hard bounds. Seen: planner enterprise 311–391 ms vs 300, and `net-traffic.test.ts:21` ECMP < 30 ms. About 20 tests have wall-clock bounds (`grep -n performance.now tests/*.test.ts`). Proposed fix: a shared `tests/timing.ts` `budget(ms)` that scales by `os.loadavg()[0]/os.cpus().length` when that ratio is above 1. Until then, don't run two full suites at the same time; run a single file to confirm a timing failure.
9. ~~Cut v53~~: replaced by the **one-package rule** (AGENTS.md). v53 is committed on `main` (`4fe54e7`), and `scripts/package.sh` refreshes `release/`.

## Known environment facts (Ian's Mac)

- **The one package lives in `~/Downloads/network-atlas/`** (`repo/`, `release/`, `archive/`, `.venv/`). The old name `~/Downloads/network-atlas-v52-source-and-deploy` is a symlink to it, kept so older sessions keep working. `~/work` is not writable.
- Chrome can't launch from Claude Code; Ian runs the suite in Terminal.app.
- Browser suite results: `/tmp/atlas-qa/summary.txt` and `/tmp/atlas-qa/logs/`.

## Session log (newest first, one line each)

- 2026-12-10 19:10 (Claude Code): Task 0 follow-up committed (`8dd3f1e`) after checker GO (rounds: 7 findings → tray lift + Traffic cap → GO), and `release/` rebuilt. Codex committed its rack work as `ef191d5` at 18:37 meanwhile; no overlap. Claim removed.
- 2026-12-10 ~18:50 (Claude Code): Metamate's claim gone, so HANDOFF synced (task 8 done, browser results: 13/14, `configure` World 3D failure handed to Metamate). Built the task 0 follow-up (one toolbox in front) with Ian's four calls; unit + clean-copy proof green; checker running. Codex holds the rack hook in Builder.tsx: its two lines are kept out of my patch.

- 2026-12-10 ~16:30 (Claude Code): Task 6b: two worktree builders (verify commands; STP mode text + stubDesign) and the ⌘K palette hints done by hand. Checker: code GO, docs NO-GO (README known-gaps / build-plan line, HANDOFF), plus NX-OS `?` offering pvst and Junos/AOS-CX reading as pvst. All fixed test-first, then committed. Metamate's uncommitted hardware work (24 files) left untouched; 6b leftovers in their files wait.
- 2026-12-10 afternoon (Claude Code): HANDOFF caught up with the folder move. Task 8: timing tests best-of-3 with cold retries (`cb001a9`, checker GO after a NO-GO on warm-cache retries). Task 0 (Ian's toolbox dismiss): planner → builder → checker (4 rounds: menu-name selector, learning panels covering the exercise panel, mid-exercise ⌥G, stale `exState` → `exLive`, old exercise panel over a new lab) → GO, committed. Browser proof pending (Ian). Metamate is concurrently adding Ciena/PON hardware (their claim row).
- 2026-12-10 15:24 (Metamate): Added **26 public-datasheet / OCP network devices + XGS-PON optics** (`XGSPON-OLT`/`XGSPON-ONU`): Ciena optical & XGS-PON (8112, 3803-MTL, 1×32 passive splitter with end-to-end carrier, 6500 RLS, Waveserver 5), OCP fabric (Wedge 400C, Arista 7060DX4-32/Darwin, Minipack3/Montblanc, Arista 7388X5/Elbert, Arista 7808R3), and UCO/EAG/SCU MPOE/BDF/MDF/IDF/FacNet/OOB/WAN gear (ZPE Nodegrid T48R, Juniper QFX10002-72Q/MX304/SRX1500/PTX10008, Cisco ASR 9902/9001/C9800-40/C9500-32C/8808, Arista 720XP-48TXH/7010TX-48/7050SX3-48YC8/7304X3, Polatis 7000n OCS, 4U MPOE FAP/OSE). Verified **1,833/1,833** unit tests green, `tsc` 0 errors, `dist/` + `network-atlas-uplink-pilot.html` rebuilt; released claim in HANDOFF.md (left uncommitted because Claude Code's Task 0 is in the working tree).
- 2026-12-10 (Metamate): Found and fixed BOTH bugs from Ian's screenshots (`workspace.css`, `BottomDock.tsx`, `Builder.tsx`): (1) 3D bench 1/3 black band on left-docked tray was double-offset `margin-left: var(--ws-tray)` hitting `.stage-fill` (`:not(.map-stage)` missed 3D views); (2) Simulation dock shoved to top-right was `flex-direction: row` on `.scene.full-canvas` putting `.bottom-dock` beside the stage. Replaced with a 2-col × 2-row CSS grid for left/right trays, excluded flow/pointer layers from overlay margins, and published `--ws-dock` from `BottomDock` so the bottom tool rail and Guide pill lift cleanly above Simulation. Unit tests 3/3 + `tsc` clean; held `npm run build` + `offline.py` because Ian's `run-browser-suite.sh` is running — rebuild after it finishes, then run `benchvoid layout simmode`.
- 2026-12-10 (Metamate): New bug from Ian's screenshot: dark band over ~1/3 of the 3D bench left (band color #10191F, razor-straight full-height edge — not the pale scene bg/fog, so DOM gap or unlit geometry). Wrote diagnostic `tests/benchvoid.py` (BARE frac + canvas/host rects + elementFromPoint + meshes on single + pod NVL72 labs); needs Ian's Terminal run: `scripts/run-browser-suite.sh benchvoid`.
- 2026-12-10 (Metamate): Release browser suite **19/19 green** (11:39 run): `builder` and `dcspace` fixes confirmed in-browser — both former failures now pass. Unit tree functionally fully green (1,806/1,808 + 146/146 solo). Remaining: checker verdict on the combined sweep diff, then v53 on Ian's word.
- 2026-12-10 (Metamate): Independent full-suite rerun after all 5 merges: **1,806/1,808** — the 2 failures are timing-threshold only (`mgmt-address/gateway slow on solved board 22.9 ms ≥ 20 ms` in exercises.test.ts:43; `longest unit 70.2 ms` in net-interaction-perf; that file passes 3/3 alone). Zero functional failures. Follow-up: both files pass 146/146 alone — tree functionally fully green. A browser suite is running (11:22, fresh logs) — no rebuilds until it finishes.
- 2026-12-10 (Metamate): Apple-polish pass: View's duplicate 'Color cables by' menu removed (one picker, per v34 IA), test-first in `tests/ux-polish.test.ts`; `tsc`/build/offline green. The doctor.ts:213 'per 25 users' follow-up is already gone (no occurrence in src/). Remaining UX merges (cli-vendors, dc-power-hardware, optics-cabling patches) are the agent team's lane — not touched.
- 2026-12-10 (Metamate): UI-glitch session collided with the agent team's merge: my identical test-first fixes (menu ⌥ shortcuts, home AP reason) were taken as the builder's stray writes, reverted (STRAY-*), and merged canonically in docs-planner-ui 8/8 — verified my rows now say superseded, ran the c4ec1ed-diff check (all files explained), rebuilt dist+offline after the merge.
- 2026-12-10 13:45: Ian: "merge everything together, keep editing one package until it's perfect". Committed all work as v53 on new branch `main` (`4fe54e7`, including Metamate's bench/dock fixes). Added `scripts/package.sh`. AGENTS.md now has the one-package rule. Folder move to `~/Downloads/network-atlas/` happens after the browser run.
- 2026-12-10 13:20: v53 README notes fact-checked by the checker (no wrong numbers; 7 overclaims reworded). New leftovers recorded as open task 6b. Open tasks 2 and 3 are verified done.
- 2026-12-10 13:00: All 19 release browser tests green. Rebuilt with B1. Drafted README v53 notes (checker verifying). Ian is running the 18 area tests.
- 2026-12-10 11:40: Three checker rounds on the EOS default-MSTP ripple closed. Final focused check **GO**. 1,817/1,817 unit tests. B1 is not in dist yet: rebuild after Ian's 11:20 browser run, then rerun `fullnet check guide`.
- 2026-12-10: Merged **dc-power-hardware** (7/8), **cli-vendors** (6/6) and **optics-cabling** (8/8). All five patches applied cleanly in sequence. 1,803/1,803 unit tests. Rebuilt dist + offline HTML. Checker running on the combined sweep diff (`git diff c4ec1ed`).
- 2026-12-10: Merged **docs-planner-ui** (8/8: AP rule derived from `src/planner/wifi.ts` everywhere; Assistant PoE uses the planner's PSE-class/80 % rule; menu shortcuts show ⌥ (Alt), as the handler needs; Studio More options shows growth, floor area (ft²/m²), UPS, servers; TRUTH/README counts 395/349/46; start-screen doors promise what they do; multi-site summary counts all sites; home AP text names no Wi-Fi generation). It denies the stray main-repo writes, but 13 of 14 stray lines match its patch, so the source is unclear. The main repo was verified clean before the merge. `src/net/doctor.ts:213` "one per 25 users" was then fixed to "one per 25 clients, as the planner sizes normal density" (the doctor counts associated clients). After the merge: 1,780/1,781 unit tests; the one failure was the `net-interaction-perf` timing test under load (it passes 3/3 alone).
- 2026-12-10: Merged **engine-protocols** (5/5 fixed: per-VLAN STP priority, ECMP RPF highest PIM neighbour, gateway step names HSRP/VRRP/active-gateway per vendor, `ip ospf network point-to-point`, 802.1X timeout follows tx-period) into `repo/` with `git apply`. **Correction:** the "stray" main-repo writes (Builder.tsx menus, planner/campus.ts, tests/ui-glitch-fixes.test.ts) came from a concurrent **Metamate** session, not the docs-planner-ui builder. They were reverted, then merged canonically via docs-planner-ui (see Metamate's own log lines). **After every merge, check `git diff --stat c4ec1ed` for files no patch explains.**
- 2026-12-10: Checker returned **GO** on the pre-sweep changes (names, macOS imports, builder.py wait, dcspace fix, docs). Fixed its two doc findings in AGENTS.md (throttle wording, lockfile note). Optional hardening if the dcspace rerun shows a one-frame jump: a double requestAnimationFrame in placeFloat (checker F3).
- 2026-12-10: Contradiction sweep (10 agents): 35 confirmed, written to docs/CONTRADICTIONS-2026-12-10.md. Five parallel builders are fixing them in worktrees. The checker is reviewing the earlier changes (names, dcspace, docs).

- 2026-12-10: Fixed the dcspace card-over-steps glitch (stage flags moved to stageFlags.ts, card re-places on stage class flips, dcspace.py waits for the 3D card to settle). Unit tests 1,768 green; browser rerun pending.
- 2026-12-10: Set up v52 on Ian's Mac. Fixed the macOS import casing. Unit tests green. Browser suite in Terminal: builder (test race, fixed) and dcspace (open) fail. Fixed the power-shelf names. Created the agent team and this handoff. Started the contradiction sweep.
