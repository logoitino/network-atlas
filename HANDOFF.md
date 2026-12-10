# HANDOFF — read this first, update it before you stop

_Last updated: 2026-12-10 13:45 by Claude Code (Opus 5.5) on Ian's Mac._

## Status in one paragraph

**One package** (Ian, 2026-12-10): `~/Downloads/network-atlas/repo` on branch `main` is the only copy we edit; no more versioned folders (see AGENTS.md, "One package, always"). Latest commit: v53 `4fe54e7` (contradiction sweep + glitch fixes + handoff process). Unit tests 1,819 green (the timing test passes alone); tsc clean. Browser: release suite 19/19 green (11:31); the 18 area tests were running at 13:40. **Next:** read their results and fix failures, then open task 6b (next contradiction round), committing each checked piece and running `scripts/package.sh`.

## Claimed right now: other AIs, don't edit these files until the claim is removed

More than one AI works in this repo (Claude Code and Metamate were both active on 2026-12-10). Before editing, add your claim here; remove it when you're done. If a file you need is claimed, work on something else or wait.

| Claimed by | Since | Files | For |
|---|---|---|---|
| _(none — Claude Code released its claims at 13:20)_ | | | |

## Where to continue

1. Read `/tmp/atlas-qa/summary.txt` for the latest browser results. If they are gone, ask Ian to run `scripts/run-browser-suite.sh` from Terminal.app.
2. Pick up the top **Open task** below. Use plan → build → check (see AGENTS.md).

## Done (unreleased — in the working tree, not committed)

| Change | Files | Proof |
|---|---|---|
| macOS build fix: two imports picked the wrong case-colliding file | `src/main.tsx` (`./Hardware.tsx`), `src/ui/ExportDialog.tsx` (`../path/LinkTable.tsx`) | `npm run build` passes; the output hash matched the shipped v52 `deploy/dist` (`index-CMnOV_gW.js`) before later changes |
| Rack-power names no longer contradict the lesson "busbar racks have no PDUs": GB300 power shelf `PDU-n` → `PS-n`, ORv3 power shelf `V3-n` → `PS-n`, ORv3 BBU shelf `V3-n` → `BBU-n` | new `src/deviceNames.ts` (`newDeviceName`, moved out of `Builder.tsx` `hostnameFor`), `src/Builder.tsx` | new `tests/device-names.test.ts` failed before the fix and passes after; full `npm test` 1,768 pass |
| `tests/builder.py` library check: waits for the throttled auto-save before reading `localStorage` (it failed 101/102 on a fast Mac) | `tests/builder.py` | **not yet rerun.** Needs a rebuild, then `scripts/run-browser-suite.sh builder` |
| `dcspace` glitch: in the Data Center 3D view the device card covered the Build steps (01 Add / 02 Connect / 03 Configure) at 1280×900. Cause: `.lab-stage` `has-viewcube` / `has-subbar` (which drop the steps to `top:196px` / `top:248px`) were set in a Builder `useLayoutEffect` that runs only on a Builder render, while the view cube mounts on its own state, so the steps jumped at a random later render; the card's placement never re-ran on a class flip. Fix: those two `.lab-stage` flags now live in `watchStageFlags` (one owner; the `.scene` and `.stage-fill` `has-subbar` toggles stay in Builder), and `placeFloat` also re-places (same 500 ms debounce) on `class` changes of `.lab-stage` / `.scene.full-canvas` (no style, no subtree). Test: 3D waits for `.viewcube`, then for the card's box to hold still 600 ms (cap 5 s); failure messages add the `.lab-stage` className and the stepper/card boxes; the COVERS check is unchanged | `src/ui/stageFlags.ts` (FLAGS), `src/Builder.tsx` (placeFloat comments + class observer; Builder flag effect), `tests/dcspace.py` | `npm test` 1,768 pass / 0 fail, `tsc` and `build` pass, `offline.py` rebuilt. CSS check: the only `has-viewcube` / `has-subbar` selectors key off `.lab-stage` (stageFlags), `.scene`/`.full-canvas` and `.stage-fill` (Builder). **Not yet rerun in a browser:** `scripts/run-browser-suite.sh dcspace configure navigation stacking chassis swap uiaudit apple builder` |
| Agent team, handoff process, repo-local browser runner | `.claude/agents/atlas-*.md`, `AGENTS.md`, `CLAUDE.md`, `HANDOFF.md`, `scripts/run-browser-suite.sh` | — |
| `package-lock.json` registry rewritten to registry.npmjs.org (local install only) | `package-lock.json` | **Revert before committing** if the release machine uses registry.facebook.net (`git checkout package-lock.json`) |
| Menus show the Alt shortcut form (⌥C …): bare letters did nothing — fixed independently test-first in this session, then **superseded by the docs-planner-ui merge** (13/14 stray lines identical to its patch; `tests/ui-glitch-fixes.test.ts` removed, coverage now in `tests/docs-planner-ui.test.ts`) | `src/Builder.tsx`, `src/planner/campus.ts:249` | new tests failed before/passed after at the time; targeted `npm test` 11 pass; `tsc` clean; `npm run build` + `offline.py` rebuilt (rebuild again after the merge) |
| View menu offers one cables-by picker: removed the stale 4-mode 'Color cables by' (Workspace section), keeping the 6-mode 'Colour cables by' that opens the legend and matches the legend select + `highlights.py` | `src/Builder.tsx`, new `tests/ux-polish.test.ts` | test failed before (2 menus) / passes after; docs-planner-ui 8 pass; `tsc` clean; rebuilt |
| Left/right-docked Device tray: fixed both the 1/3 dark void beside the 3D bench AND the Simulation bottom dock shoving halfway into the top-right corner. Root causes in `src/ui/layout/workspace.css`: (1) lines 144–148 excluded only `:not(.map-stage)` from the overlay margin offset, double-offsetting 3D `.stage-fill` and `.bottom-dock` by `--ws-tray`; (2) line 70 used `flex-direction: row` on `.scene.full-canvas`, placing `.bottom-dock` beside the stage instead of below it. Fix: 2-col × 2-row CSS Grid for `ws-tray-left`/`ws-tray-right` (tray spans `1 / -1`, `.stage-fill` in row 1, `.bottom-dock:not(.dock-floating)` in row 2), exclude `.stage-fill`/`.bottom-dock`/`.context-menu`/`.port3d-layer` from overlay margins, publish live `--ws-dock` height from `BottomDock.tsx` so bottom-docked `.ws-rail` and `.guide-pill`/`.live-guide` lift cleanly above Simulation, and measure `.stage-fill` in `openDock('sim')` | `src/ui/layout/workspace.css`, `src/ui/BottomDock.tsx`, `src/Builder.tsx:717`, `tests/ux-polish.test.ts`, `tests/benchvoid.py` | 2 new unit tests failed before / pass after (3/3 in `ux-polish.test.ts`); `npx tsc --noEmit` 0 errors; **build + `offline.py` held** while Ian's `run-browser-suite.sh` (PID 45824) finishes, then rebuild and run `scripts/run-browser-suite.sh benchvoid layout simmode` |

## Open tasks (priority order)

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
6b. **Next contradiction round (found by the v53 notes check, 13:15; all listed as known leftovers in the README):**
   - Verify commands still rejected:
     - `build.ts:204` DC border step `show interfaces terse` on an IOS router.
     - `VERIFY.bgp` falls back to IOS on FortiGate / PA-3220.
     - `VERIFY.nat.junos` `show security nat source summary` on MX204.
     - `intents.ts:650` Junos `show network-access aaa statistics radius`.
     - `intents.ts:512` the IOS dhcp-relay check on a routed port.
     - The EOS breakout verify after `speed 25g-4`.
     - PAN-OS "calls it: commit" in operational mode.
   - The ⌘K palette (`Builder.tsx:2290-2313`) shows bare-letter hints (C, 0, P, G, T, L, O, K) that need ⌥, and labels "P" as "Send test ping" while ⌥P opens the PDU tool.
   - EOS `show spanning-tree summary` defaults to "rapid-pvst mode" (`v34b.ts:89`) while EOS defaults to MSTP.
   - The ConfigTab "Spanning-tree priority" field (`ConfigTab.tsx:93`) writes a hidden `stp.priority`.
   - Arista dual-ISP: the build plan says `mst 0 priority 4096/8192` while the planner guide teaches `mode rapid-pvst` + `vlan-id … 24576/28672`.
   - The moments card after `spanning-tree mode rapid-pvst` says "Bridge priority 32768".
   - Cat8 30 m is five literals (hardware.ts:142, path/budget.ts:27, linkRate.ts:29, cableSpec.ts:54, dc/catalog.ts:220): move it into one constant.
   - 8 non-PoE-skipped PoE switches differ between the power card and the Datasheet tab (e.g. CX 6300M-48P).
   - The `stubDesign` fallback in `studioData.ts` still uses `per(users,25)`.
7. **AOS-CX STP (pre-existing, found by the checker):**
   - `aruba.ts` shows MSTP when no mode is set, while the engine runs PVST for AOS-CX (`stpIsMst` is false). Running-config prints `rpvst` whenever `stpVlan` exists.
   - The AOS-CX make-root intent stores mode `mst`, so the root moves only through the sys-id-ext gap.
   - The Doctor's AOS-CX fix `spanning-tree vlan … priority 24576` is refused (the AOS-CX range is 0–15).
   - Fix the same way as EOS: one mode rule in `stpIsMst`, with the intent and Doctor following it.
8. **Flaky timing test:** `tests/net-interaction-perf.test.ts:43` (a hard 25–80 ms wall-clock bound) fails when the machine is busy, e.g. parallel agents running `npm test`. Consider a relative bound or a retry, since it hides real failures in full runs.
9. ~~Cut v53~~: replaced by the **one-package rule** (AGENTS.md). v53 is committed on `main` (`4fe54e7`), and `scripts/package.sh` refreshes `release/`.

## Known environment facts (Ian's Mac)

- **The one package lives in `~/Downloads/network-atlas/`** (`repo/`, `release/`, `archive/`, `.venv/`). The old name `~/Downloads/network-atlas-v52-source-and-deploy` is a symlink to it, kept so older sessions keep working. `~/work` is not writable.
- Chrome can't launch from Claude Code; Ian runs the suite in Terminal.app.
- Browser suite results: `/tmp/atlas-qa/summary.txt` and `/tmp/atlas-qa/logs/`.

## Session log (newest first, one line each)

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
