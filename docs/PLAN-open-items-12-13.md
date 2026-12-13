# Plan: the open items from the 8b / VLAN 99 / follow-ups work (Ian, 2026-12-13)

_Ian: "let's do all". On VLAN 99 he chose "Block, and teach allow": the gateway lets only the management and server networks reach VLAN 99, and a refused ping explains why and how to admit one host, as the SSH refusal does._

## Small items (built, tests in `tests/open-items-12-13.test.ts`)

1. Reduced motion: the dock, the Check sheet and the Mission guide slid in anyway (`src/ui/apple.css`); now in the reduced-motion list, and the test checks every slide-in is.
2. A camera placed by hand keeps its model name: the build (`isCam`) and the role icon (`roles.ts`) also know a UniFi G5 (`g5-bullet` / `g5-dome`), so it lands in VLAN 40.
3. NX-OS `spanning-tree vlan 1-4094 priority …`: real NX-OS accepts it and keeps only the usable VLANs (a Nexus 9000 reserves 3968-4095), so the lab now does the same (`stpUsable`, also `root primary/secondary`). The running-config printed one line per VLAN (3,967 lines after the build's `1-3967`); every OS now prints one compressed list per priority, as IOS / NX-OS / EOS do (`spanning-tree vlan 1-3967 priority 24576`). The Arista dual-ISP how-to now teaches that one line.
4. PAN-OS gateway behind router-on-a-stick (no board had it): a test board (small business with a PA-3220) proves the cameras zone and isolation.
5. Simulation mode: a lab load kept the dock only on the Simulation tab; PDUs / Scenarios (the captured frames and scenarios) stays too now (`contextSwitch.ts simKeeps`).

## Management logins on every OS (the IOS `access-class MGMT-SSH` follow-up)

Stored state (one rule for the engine): IOS keeps `vty.acl`; NX-OS, EOS, AOS-CX and Junos store the ACL name in `net.mgmtAcl` (the ACL itself in `net.acls`, as their ACL parsers already do); FortiOS stores trusted hosts per admin (`users[].trusthosts`). The engine's SSH / telnet check (`engine.ts`, the vty access-class refusal) reads `vty.acl ?? mgmtAcl`, and for FortiOS the union of the admins' trusted hosts (an admin without any trusts every address, as FortiOS does).

| OS | Who may log in (typed) | Shown in |
|---|---|---|
| IOS | `ip access-list standard MGMT-SSH` / `permit 10.1.99.0 0.0.0.255` / `line vty 0 4` / `access-class MGMT-SSH in` (done) | running-config |
| NX-OS | `ip access-list MGMT-SSH` / `10 permit ip 10.1.99.0/24 any` / `line vty` / `access-class MGMT-SSH in` | running-config |
| EOS | `ip access-list standard MGMT-SSH` / `10 permit 10.1.99.0/24` / `management ssh` / `ip access-group MGMT-SSH in` | running-config |
| AOS-CX | `access-list ip MGMT-SSH` / `10 permit tcp 10.1.99.0/255.255.255.0 any eq 22` / `900 deny tcp any any eq 22` / `1000 permit any any any` / `apply access-list ip MGMT-SSH control-plane vrf default` (a control-plane list filters everything the CPU receives: OSPF, VSX and pings must still pass; checker) | show running-config |
| Junos | `set firewall family inet filter MGMT-SSH term SSH-ALLOWED from source-address 10.1.99.0/24` + `from protocol tcp` + `from destination-port ssh` + `then accept`; `term SSH-OTHERS from protocol tcp` + `from destination-port ssh` + `then discard`; `term REST then accept`; `set interfaces lo0 unit 0 family inet filter input MGMT-SSH` | show configuration |
| FortiOS | `config system admin` / `edit "admin"` / `set trusthost1 10.1.99.0 255.255.255.0` / `next` / `end` | show full-configuration |

The refusal teaches the device's own lines to admit one host (IOS `permit host IP`; NX-OS `permit ip IP/32 any`; EOS `permit host IP`; AOS-CX `<seq> permit tcp IP any eq 22` above the SSH deny; Junos `… term SSH-ALLOWED from source-address IP/32` + `commit`; FortiOS the next free `trusthostN IP 255.255.255.255`).

Build (`build.ts mgmtCli` + Apply, B1: Apply stores what the lines store) and planner (`secureMgmt`) restrict every CLI OS above, from the same networks. Junos limit: the lo0 filter is evaluated for SSH / telnet only (its REST term accepts everything else).

## Plan and build restrict the same devices

Both restrict a device when its board has a management or server network to permit, and permit those networks: the build from its design (VLAN 99 / 50 blocks), the planner from its VLAN names. The labs where they differed are re-surveyed after the change and either aligned or listed with the reason.

## VLAN 99: who may reach it (Ian: block, teach allow)

Each management block's gateway puts `PROTECT-MGMT` **inbound on its user VLANs** (data, voice): `deny ip any <each management /24>` (seq 100 up), then `permit ip any any` (seq 1000). Guests and cameras already reach only what GUEST-IN / CAMERAS-IN allow; servers and VLAN 99 itself are not filtered, so servers manage the switches and the internet's replies to the APs pass. (A first version filtered *outbound* on VLAN 99; it also dropped those replies, since these ACLs are stateless: the career test caught the APs losing the internet.) IOS / EOS / NX-OS `ip access-group PROTECT-MGMT in` on the SVI (or the router-on-a-stick sub-interface); Junos `filter input` on the irb; AOS-CX `apply access-list ip PROTECT-MGMT routed-in`; FortiGate leaves VLAN 99 out of its inter-VLAN policy and adds servers ↔ VLAN 99; PAN-OS puts VLAN 99 in its own `mgmt` zone with servers ↔ mgmt rules. Apply stores the list on FortiGate / PAN-OS too (the engine enforces it), and their config display shows it as `users-internal` (FortiOS) / zone rules (PAN-OS), so a later edit keeps it. The planner draws the same on its gateways.

A refused ping or SSH names the list and gives the gateway's own lines that admit this host **above the deny**: IOS / EOS / NX-OS / AOS-CX a lower sequence number (10, 20 …); Junos a new term plus `insert … before term t100` (`insert` added to the lab's Junos); FortiOS an address and a policy (no explicit deny to pass); PAN-OS an address and a rule from the host's zone to the VLAN 99 zone; FTD the Firepower Device Manager access rule (its diagnostic CLI is read-only). Tests that pinged a switch from a PC now ping from a server and prove the PC is refused.

## After checker round 1 (NO-GO, 2026-12-13)

- NX-OS / EOS running-configs (and so the planner guides) print their own ACL syntax (`ip access-list NAME`, prefixes, sequence numbers; EOS keeps `standard`); AOS-CX prints `routed-in` under `interface vlan`.
- The planner puts PROTECT-MGMT on every gateway interface that serves users (SVI, sub-interface, or a router's LAN port), not only VLANs 10 / 20: left out are VLAN 99, networks with servers and no user host, uplinks (/30 and smaller), the outside interface and interfaces with their own list. Dual-ISP PC3 / PC4 and the capstone branch PCs are kept out now (the dual-ISP server shares VLAN 40 with PC4, so it is kept out too, as its MGMT-SSH already did).
- The OSI lens shows a dropped login or a PROTECT-MGMT refusal as blocked at Layer 4 (it said "Server reached").
- ~~Plan and build still put PROTECT-MGMT on different gateways where they design different gateways: small-office (plan FW-1, build ACC-1), capstone (…), colo-mmr (plan CAGE-LEAF-1/2, build none). Login lists match everywhere except sdwan-branch, multisite-vpn, dr-pair (the build adds VLAN 99 where those plans draw none) and dot1x-nac, full-build/arista (no generic build plan).~~ Closed by backlog B2 (below), except the capstone (part of the known DC-SPINE-1 gap) and dot1x-nac, full-build/arista (no generic build plan).
- Junos: the lab orders filter terms by the number in their name, so it admits the host even without the taught `insert` line; real Junos matches in configured order, which is why the teaching includes `insert … before term t100`.
- Pre-existing, the same at HEAD (found by the checker; not changed here): on an Apply-built PAN-OS firewall a later CLI commit drops the DHCP pools (hosts lose their leases), and a second typed session cuts all traffic; the PAN-OS typed sub-interface lines fail commit validation; a FortiOS edit moves the DHCP range start from .21 to .2. NX-OS answering a refused login with a reset (like IOS) is unverified.

## After checker round 2 (NO-GO, 2026-12-13)

- A network with a DHCP pool counts as serving users (DHCP users have no address when the plan is made): full-build VLAN 10 (SRV-2 static, PC-1 by DHCP) is protected; before, PC-1 still reached VLAN 99 (so SRV-2, in the same network, is kept out too, as the dual-ISP server). ~~Pre-existing, logged: the full-build login list allows only 10.0.99.0, because SRV-1's VLAN 60 isn't named as a server network.~~ Answered by backlog B2 (below): VLAN 60 is the DMZ, and it stays out on purpose.
- A router port cabled to another router, firewall or Layer 3 switch is a transit link and gets no PROTECT-MGMT, whatever its mask (dual-ISP R1 / R2 towards the distribution pair, full-build EDGE-RTR towards FW-1).
- Known effect: where a RADIUS server sits in VLAN 99 (dot1x-nac, capstone RADIUS-1 at 10.x.99.20), users can no longer reach it directly; 802.1X still works, because the switch, not the PC, talks to RADIUS.
- Known effect: a FortiGate with no FortiOS tree (small-business Juniper / Aruba plans) holds PROTECT-MGMT in state only; its running-config shows no list, and a gateway rebuilt from the guide blocks users with its zone policy instead (the planner stores GUEST-IN the same way).

## Backlog B2: management access, plan vs build (2026-12-13, `tests/backlog-b2.test.ts`)

- **Server networks by their hosts** (`src/planner/index.ts secureMgmt`): the planner admits a /24 a gateway owns whose hosts are all servers (no user host, no DHCP pool), as the build does (build.ts puts every server, and only servers, in VLAN 50). Before, only a VLAN named SERVERS counted. New in the plans: sdwan-branch HQ-SERVERS, the dr-pair app / database networks, the multisite HQ LAN (its only host is the file / DNS server), app-hosting APP / DB / SVC, the capstone DC server network. A network shared with users stays out (dual-ISP VLAN 40, full-build VLAN 10).
- **A DMZ is never a management source**: full-build SRV-1 sits in the DMZ (VLAN 60), published to the internet, and FW-1 lets the DMZ start nothing towards the inside except DNS to SRV-2, so admitting it would teach a login that is both bad practice and blocked. Known by the firewall zone (`ZONE-dmz`), a description, or the server's VLAN named DMZ (a FortiGate names its zones after ports). So the full-build plan still admits only 10.0.99.0, and its management note says why. The build has no DMZ (it puts SRV-1 in VLAN 50 beside SRV-2), so its list admits 10.1.50.0: a design difference, not a rule difference. The same rule leaves the app-hosting DMZ (10.20.110.0) out.
- **sdwan-branch, multisite-vpn, dr-pair**: the smallest true change was the rule above, nothing else. Those plans do draw networks where the admins' servers live (HQ servers; the app and database networks), so the plan now restricts the same devices the build does, and a branch PC is refused with its OS's admit line while an HQ server logs in. The build still adds VLAN 99 there (the plans draw none); drawing VLAN 99 in three more planners, or teaching the generic build to leave it out of single-switch branches, would change far more and neither is more true. A consequence that stays: the build's branch gateways (sdwan BR1-FW / BR2-FW, multisite SITEn-RTR) carry PROTECT-MGMT for their VLAN 99, which the plans don't have.
- **PROTECT-MGMT placement**: small-office (FW-1, VLANs 10 / 20) and colo-mmr (no user network, so none) already agree in plan and build at a9c9a91, for every vendor; the round-1 text above predates checker round 2. `tests/backlog-b2.test.ts` item 4 locks it (green before and after this change, so it shows no red).
- **Still open: PAN-OS, FTD and UniFi login lists.** Not modelled, because the vendor syntax could not be opened from a source in this session (web access is blocked by policy there): PAN-OS (`set deviceconfig system permitted-ip …` for the MGT port, or `permitted-ip` on an interface management profile for in-band management), FTD (`configure ssh-access-list …`, and whether FDM allows SSH on data interfaces), and whether UniFi Network has any per-device SSH allow list. Nothing in the app claims any of them restricts logins: `RESTRICT_OS`, the build's mgmt step and the plan's note name only IOS / NX-OS / EOS / AOS-CX / Junos / FortiOS. Do this with the PAN-OS / FTD admin guides open.
