# Plan: clear the backlog (Ian, 2026-12-13: "do all of it until we're at a comfortable no tasks left spot")

Every open item in HANDOFF.md, grouped into five batches that touch mostly separate files. Each batch is built test-first in its own worktree, checked by an independent checker (atlas-checker rules), then merged on `main`.
Items that need a lab, a source we can't reach, or Ian's call are listed at the end with the reason, so nothing stays silently open.

## B1 Firewalls (PAN-OS / FortiOS) — `src/cli/firewall.ts`, firewall parts of `src/net/build.ts`
1. Apply-built PAN-OS firewall: a later CLI commit drops the DHCP pools (hosts lose leases).
2. A second typed PAN-OS session cuts all traffic.
3. The PAN-OS typed sub-interface lines (build plan) fail commit validation.
4. A FortiOS edit moves the DHCP range start from .21 to .2.
5. FortiOS `get router info bgp summary` prints "N BGP AS-PATH entries" from the neighbour count.
6. Citation A295: SHOW_EQ (FortiOS) lists `get router info bgp summary`, which `recover()` no longer offers: make them agree.

## B2 Management access, plan vs build — `src/net/mgmtAccess.ts`, `engine.ts`, `build.ts` (mgmt steps), `src/planner/*`
1. PAN-OS and FTD login lists (real syntax, sourced); UniFi: say why there is none. **Done 2026-12-14** (`9040612` + its NO-GO fix): PAN-OS MGT `permitted-ip` (MGT interface only; data interfaces by their management profile's list), FTD `ssh-access-list` (Management interface only), UniFi has none; see `docs/PLAN-open-items-12-13.md` B2.
2. The full-build login list names no server network (SRV-1's VLAN 60).
3. Plan vs build login lists: sdwan-branch, multisite-vpn, dr-pair (build adds VLAN 99, plans draw none).
4. PROTECT-MGMT placement: small-office (plan FW-1, build ACC-1), colo-mmr (plan CAGE-LEAF-1/2, build none). Capstone stays the known DC-SPINE-1 gap.

## B3 Spanning tree leftovers — `ConfigTab.tsx`, `learn/moments.ts`, drills, `cli/aruba.ts`, `build.ts` (l2 Apply), presets
1. ConfigTab "Spanning-tree priority" writes a hidden `stp.priority` (B1 rule: store what the typed line stores).
2. Moments card after `spanning-tree mode rapid-pvst` on an MST core says "Bridge priority 32768".
3. The `stp-root-access` drill can't be fixed as taught.
4. Junos Apply stores `{priority}`; the CLI commit also stores `mode:'rapid-pvst'`.
5. AOS-CX `no spanning-tree instance N vlan …` / `no spanning-tree instance N priority` aren't parsed.
6. `campus` and `gb300-pod` presets pin no root (root follows random MACs).
7. AOS-CX gateways above IOS/NX-OS access (MSTP over Rapid PVST+): prove or fix.

## B4 Hardware, optics, power, layout — `hardware.ts`, `path/budget.ts`, `linkRate.ts`, `cableSpec.ts`, `dc/catalog.ts`, `power.ts`, SwapBench, intents, CSS
1. Cat8 30 m written in five literals: one source.
2. Eight PoE switches where the power card and the Datasheet tab differ.
3. SwapBench names the device's own PSU command (`psuShow(d)`).
4. The DC plan treats `qsfpdd-4x100g-aoc` as a structured trunk.
5. Arista 7804R4 power-supply slots (8 vs 6; skipped item dc-power-hardware-7): source it.
6. EOS `speed 25g-4`: real syntax or not (source), fix the teaching if not.
7. 800G SR8 / VR8 connector polish. **Done 2026-12-14**: MPO-16 APC (VR8 per a secondary summary citing the Arista 800G Optics FAQ; SR8 follows it), and the 800G twin-port 2xSR4 / 2xVR4 and 400G-VR4 use the new APC multimode trunk `mpo12-om4-apc`.
8. Bottom tray up to 380 px: Explain / Assistant / OSI / History / Traffic use fixed bottoms; move them to `--ws-below`.

## B5 Learning text, guides, engine — `citations.data.ts`, `guide.ts`, `build.ts` (design), OSPF engine
1. Citations A276 / A277 and the entries near them (EOS 24576, AOS-CX 6, Junos 24k) describe output the app no longer produces: rewrite the notes (the generator is not in this repo; note that in the file's history).
2. colo-mmr: the fibre handoff on MMR-PANEL says "your edge's optic"; say "check the cross-connect at the panel".
3. 8b OOB edge case: an OOB switch with a data uplink and a management PC makes an EOS/NX-OS DC count as campus.
4. OSPF network-type mismatch (one side `ip ospf network point-to-point`): model what real IOS shows on each end.
5. Junos NAT on MX204: source whether it can do PAT; keep "not modelled" with the true reason, or model it. **Done** (B5, 2026-12-13, from knowledge; 2026-12-14 a secondary summary citing Juniper's MX inline NAT pages agrees: inline NAT is static 1:1 only, NAPT needs an MS-MPC / MS-MIC services card, which the fixed MX204 has no slot for).

## Not done here, with the reason
- TRUTH-v49 "N" claims (46): need a lab (CML, cEOS, N9Kv). Ian has the CML package; needs a VM.
- The rest of the browser suite (~40 `tests/*.py` never run): Ian runs them from Terminal.
- Decisions already taken and recorded (GB300 N+N warning, Cat8 30 m, no 400G 3 m DAC): unchanged unless Ian says otherwise.

## Outcome (2026-12-13)

All six batches (B6 was added for bugs the B1 checker found: DHCP exclusion readers, the app-hosting HA pair, its build step) passed an independent checker and are merged on `main`; HANDOFF.md item 8c has the summary and the still-open list. Closed beyond the plan: PAN-OS / FortiOS stored configs now follow a later Apply (adds, changes, removals) and keep a deliberate lockdown; PAN-OS access lists translate per class and per service (a reply never matches a port entry, so a port permit whose reply the other list drops is denied); CAMERAS-IN's DHCP entry permits only the broadcast.
Not done, with the reason (as of 2026-12-13): B2 item 1 (PAN-OS / FTD login lists) and B4 items 5-7 needed vendor sources, and web tools were blocked by the org hook all session; the TRUTH-v49 lab claims need a lab. Since closed (2026-12-14): B2 item 1 and B4 item 7 from secondary summaries citing the vendor pages, B4 items 5-6 from Meta-internal sources (HANDOFF.md 8c).
