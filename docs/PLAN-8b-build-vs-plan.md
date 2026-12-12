# Plan: the build plan and the planners agree (HANDOFF 8b, all items)

_Planned and built 2026-12-11 by Claude Code; Ian: "do all"._

## Survey (from-scratch build vs plan, every tier, scenario and vendor; `tests/.probe` scripts, not committed)

| Gap | Boards | Decision (real-world first) |
|---|---|---|
| FortiSwitch / UniFi root not typed | small business unifi/mixed (ACC-1), commercial unifi (CORE-1/2), small-office | Type it: FortiSwitchOS `config switch stp instance` / `edit "0"` / `set priority 24576`; UniFi Settings › Spanning Tree › Priority. FortiSwitch CLI parses and prints it. |
| Backup root behind a firewall/router | commercial unifi CORE-2, app-hosting LEAF-2, colo CAGE-LEAF-2 | Build: second switch cabled to the gateway, else the root's neighbour that fans out to other switches. A switch hanging only off the root (small business ACC-2) gets none. |
| Planner leaves the build's roots to MAC | data-centre tier + dc-evpn / ai-pod leaf pairs and MGMT-SW-1, app-hosting, colo, capstone HQ-CORE-1 | Planner pins them (root on the active gateway). Not on FBOSS RSWs: FBOSS runs no STP, so the build stops typing one too. |
| Capstone DC-SPINE-1 | capstone | **Left (known gap):** the generic build reads the routed EVPN spine as the leaves' L2 gateway; the plan (routed /31s, anycast gateway) is right. |
| VLAN 1 not rooted | dual-ISP, full-build | Planner stores VLAN 1; the notes teach `spanning-tree vlan 1,10-40,99 root primary` (and the other OS spellings). |
| DC-DIST pair routed in the build, bridged in the plan | enterprise, campus (and the commercial core servers) | The plan is the real design (a shared server VLAN needs an L2 link for the FHRP): the build's peer-link rule now applies in a campus too. |
| Cameras in VLAN 10 | every campus tier with CAM-n hosts | Build: VLAN 40 CAMERAS with a pool. |
| colo MMR-PANEL wording | colo-mmr | Fibre ending on a patch panel: "Carrier fiber to the MMR-PANEL", check the cross-connect at the panel. |
| VLAN 99 management network | every campus planner | **Not built:** it needs a new build phase (switch management SVIs, AP management) across every campus plan. Proposed to Ian separately. |

## Tests

- `tests/build-8b-roots.test.ts` (10): FortiSwitch CLI; FortiSwitch/UniFi build steps and Apply; FortiSwitch lines accepted by the CLI; planner notes; the FortiSwitch make-root intent; DC planner pairs; scenario roots; both-ways comparison on the DC tier and every scenario lab; lineWhy; Doctor fix on FortiSwitch/Junos.
- `tests/build-8b-design.test.ts` (3): DC-DIST pair; cameras; colo wording.
- `tests/stp-priorities.test.ts` test 6: no known gaps left.
