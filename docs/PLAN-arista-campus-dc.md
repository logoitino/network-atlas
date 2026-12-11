# Plan: an all-Arista (or all-Nexus) campus is a campus, not a data centre (HANDOFF 8b)

_Planned 2026-12-11 by Claude Code; Ian: "go"._

## Problem

`src/net/build.ts` `design()` (~line 58) decides campus vs data centre. A board is a DC when 2+ "fabric" switches make up at least half the switches, and either every endpoint is a server (`serverOnly`) or every fabric switch runs a DC flavour (`DC_FLAV` = FBOSS, NX-OS, EOS). The flavour rule ignores endpoints, so an all-EOS campus with PCs, phones and APs (planner `commercial` and `enterprise` with vendor `arista`) is built as an eBGP fabric: every switch is Layer 3, there's a `build:bgp:*` step on each, and no campus STP root. The same would happen to an all-Nexus campus.

## Survey (2026-12-11, every planner tier × vendor, scenario × vendor, lab preset)

| Board | Mode today | Endpoints |
|---|---|---|
| data-center tier, every vendor | dc | servers only |
| `meta-pod` lab | dc | servers only |
| commercial / enterprise, vendor arista | **dc (wrong)** | workstations, phones, APs, servers |
| everything else | campus / none | mixed |

So every real DC is caught by `serverOnly`. The flavour rule is only needed for a fabric drawn with no endpoints yet (switches only).

## Fix

Use the flavour rule only when the board has no user endpoints (any host that isn't a server). A switches-only EOS/NX-OS/FBOSS fabric stays a DC; any PC, phone, AP, printer or camera makes it a campus.

## Tests

- Unit: the design mode for commercial/enterprise × arista is `campus`; data-center tier (every vendor), `meta-pod`, and a switches-only EOS leaf/spine stay `dc`. An all-Nexus campus (IOS planner board with Nexus swapped in, or a small hand-made board) is `campus`.
- Remove `commercial/arista` and `enterprise/arista` from `KNOWN_GAPS` in `tests/stp-priorities.test.ts` test 6: the from-scratch build must pin the planned roots.
- `tests/net-build.test.ts` builds every tier through each device's CLI; the Arista campus plan must build cleanly too (VRRP, MSTP root `spanning-tree mst 0 priority`, trunks).
- Browser: `fullnet check guide cliguide studio`.
