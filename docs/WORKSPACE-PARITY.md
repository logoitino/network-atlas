# Workspace and 3D parity verification

World, Network Builder and Data Center share one board. A change of view must not clone gear, change its ID, reset config, or infer a new room from camera position. A device assigned to a house or hall is the same device in its cutaway, topology and rack views. Unassigned gear stays outside until assigned; a newly mounted device takes the located rack's building and room.

## Checks for each release

- **Identity and navigation:** two houses and two data centers; exercise World 2D and 3D → Builder 2D/3D and DC elevations/3D/floor → World. Use both a building and an individual device. Check selected ID, site, room, rack, links/config, visible framing, correct breadcrumb, and the return pose. Include empty and unassigned sites, upper floors, reload, and quick successive switches. `workspace-handoff`, `world-sites`, `world-zoom`, `world-context`, `world-tour`, `contextswitch`.
- **Build and verify:** for each device family and applicable surface, add/move, open front and rear, choose two eligible ports, cable/replug/remove, configure, save, run a check, and compare the result and guidance. Use an AP, workstation, router, modular switch, patch panel, optics, PDU and racked gear; all share a board, but some have different controls. `builder`, `configure`, `hardware`, `swap`, `cords`, `dccabmenu`, `camera3d`, `simmode`.
- **Guides and UI:** test the first-time recommended action; hints, manual and assisted changes; the observable check; device focus while in 3D; return to the path without losing completion. Verify desktop and narrow layouts, keyboard, reduced motion, WebGL fallback, open trays and guides. `guidedcurriculum`, `guide`, `world-context`, `benchvoid`, `apple`, `uiaudit`.

World is a geography/floor/room view, not a replacement for device faceplates. Keep room placement available in World; use the shared inspector/console/port tools for equipment work around the map, bench and racks. A port-specific **Show me** still falls back to the 2D faceplate when the 3D view cannot identify the exact port. Do not describe this checklist as full app parity or as visual proof until the relevant browser cases have been run. Record their viewport, surface, outcome and remaining gaps.

## Next learning slice

Use the same house and same board for a visual packet walk: predict who answers ARP, reveal the frame's source and destination, then send the IP packet and explain what changes at a router. Follow with a wrong-mask or wrong-gateway fault and ask the learner to prove the repair without hints. Add this as a follow-on to Day one's repair, not as a separate onboarding route. The campus and data-center variants should use the same predict → observe → fix → prove sequence, with different failures and the relevant device views.
