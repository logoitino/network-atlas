# Plan: one root/backup priority pair, 24576 / 28672 (Ian's decision, 2026-12-11)

_Ian: "let's do your recommendation that will fix the issue but also make it close to how the real world"._

## Decision

Every place the app *designs* or *recommends* a spanning-tree root uses Cisco's `root primary` / `root secondary` values: **24576 for the root and 28672 for the backup root**, on every vendor and mode. Real campus designs use these (they are what `root primary/secondary` sets, and they leave room below for a deliberate override). The Doctor, the dual-ISP and full-build presets and IOS `root primary/secondary` already use them. Vendor spellings:

| OS | Root (24576) | Backup (28672) |
|---|---|---|
| IOS / NX-OS | `spanning-tree vlan … priority 24576` (or `root primary`) | `… 28672` (or `root secondary`) |
| EOS rapid-pvst / MSTP | `spanning-tree vlan-id … priority 24576` / `spanning-tree mst 0 priority 24576` | `28672` |
| AOS-CX | `spanning-tree vlan … priority 6` (rpvst) / `spanning-tree priority 6` (MSTP) | `7` |
| Junos | `bridge-priority 24k` | `28k` |
| Cumulus | `stp priority 24576` | `28672` |

## Where the old 4096 / 8192 pair lives (to change)

- `src/net/build.ts:236`: the build plan's gateway pair (`stpPrio`), plus its `why` text.
- `src/planner/campus.ts:310, 372, 377, 402, 635, 643`: the planned roots and their rationale/config text.
- `src/planner/suggest.ts:133`: "Set priority 4096 on …".
- `src/cli/intents.ts` stp-root (NX-OS 178, EOS 225, Junos 274, AOS-CX 322, Cumulus 466): the "make this switch the root" shortcut (IOS already says `root primary`).
- `src/cli/coach.ts:38`: example `spanning-tree vlan 10 priority 4096`.
- `src/exercises/stp-root-portfast.ts:20-23`: the lesson asks for 4096 (ASW1 sits at 28672; 24576 still wins).

## Left alone

- Exercise *setup* boards that pre-set 4096 (traffic-bottleneck, etherchannel-lacp): board state, not a recommendation.
- Typed CLI inputs in tests: 4096 stays a valid priority.
- The `stp-root-access` drill: since backlog B3 (2026-12-13) the fault is a typed priority-0 line the learner can see and undo; the Doctor and how-tos remove it first, then pin 24576 on the gateway.

## Tests

- A unit test that collects every recommended root/backup priority (the build plan for each vendor, the campus planner for each vendor/size, the suggestion, the stp-root intent per OS, the Doctor) and asserts {24576, 28672} only, in each OS's spelling.
- Rebuild proof: boards rebuilt from the guides still elect the planned roots.
- Browser: `fullnet check guide cliguide academy` (they type the guides).
