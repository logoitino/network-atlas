# Plan: the build plan builds the management network, VLAN 99 (Ian, 2026-12-11)

_Ian: "let's build vlan 99 and build phase as its own task if this is your recommendation"._

## What the planner draws (src/planner/campus.ts)

- VLAN 99 MGMT in every campus block (`mgVlan`: UniFi below enterprise manages on VLAN 1, the Default network, instead).
- The block's gateway owns 10.x.99.1 (SVI with the FHRP on a gateway pair; a firewall sub-interface behind router-on-a-stick).
- Every access switch has `interface Vlan99` (.11 upward in commercial / enterprise blocks, .2 upward in small business). **Found by the checker:** the planner gave them no default gateway or route, so nothing outside VLAN 99 could reach them; fixed in `campus.ts` `mgmtGateway` (IOS `ip default-gateway`, other OSes a default static route; UniFi gets its gateway from the controller).
- APs plug into trunks with **native VLAN 99**: the AP is managed (and leases its address) on MGMT; the SSID VLANs are tagged.

## What the build plan does today (src/net/build.ts)

No VLAN 99 in a campus: access switches get no management address (unreachable once built), and APs sit on the data VLAN (native 10).

## Build

1. `inferDesign`: a campus block (not home, not DC) with a CLI-managed access switch or a CLI-managed AP gets VLAN 99 (`k.mgmt`). An all-UniFi block keeps VLAN 1, as the planner does. Trunks, the gateway SVI / sub-interface (with the FHRP) follow from the block's VLAN list.
2. AP ports in a management block: trunk, native 99, tagged data (+ guest).
3. A new step per managed access switch, phase `mgmt`: `Management address on ACC-1: VLAN 99 10.1.99.11/24`. IOS `interface Vlan99` + `ip default-gateway`; NX-OS / EOS / AOS-CX the SVI + a default static route; Junos `irb.99` + static route; FortiSwitch `config system interface` (vlanid 99 on internal) + `config router static`. Addresses .11-.20, then .4-.10 (inside the DHCP exclusion .1-.20); no step past 17 switches in one block. Apply stores exactly what the CLI stores.
4. A DHCP pool B<n>-MGMT for VLAN 99 when the block has APs.
5. `consistent()` knows the management addresses (the plan stays active while it is applied).

## Scope (checker survey, every tier × vendor and scenario × variant)

The generic build gives VLAN 99 to every campus block with a CLI-managed access switch or AP, so it also appears where the scenario planner draws no VLAN 99 (sdwan-branch, multisite-vpn, dr-pair), where it draws another one (app-hosting manages on VLAN 199; the build, which already uses its own 10/20/30/50 numbering there, adds 99 on the FortiGate, the leaves and OOB-SW), and in the capstone (HQ-CORE-1 and the DC leaves, part of the known DC-SPINE-1 gap). Build-plan step counts grow by one per managed access switch (commercial 47→55, enterprise 112→123, campus 90→99, sdwan-branch 35→38, capstone 59→65).

## Tests

- `tests/build-mgmt-vlan.test.ts`: per tier × vendor, from scratch: every managed access switch has its VLAN 99 address and a default route to .1; the gateway owns .1; APs lease in 10.x.99.0/24 on native 99; a PC reaches an access switch's management address; UniFi small business has no VLAN 99; each step's lines typed into the device CLI store what Apply stores.
- `tests/net-build.test.ts` already builds every tier through each device's CLI with zero fallbacks: it must stay green.
- Browser: `builder fullnet guide check cliguide`.
