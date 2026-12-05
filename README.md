# Network Atlas · Guided Troubleshooting pilot

A repository-ready, browser-first prototype built with TypeScript, React, Three.js and Vite. It includes two complete exercises, alongside the separate v10 offline app that supplies the other labs. The full catalog and Data Center/Fiber labs have not migrated.

## Try it

Open the standalone HTML in Chrome, or deploy the contents of `dist/` to a private static site. The normal build serves browser assets; the offline build inlines the same code and styles. There is no backend, analytics, server-side session or live device connection. The case uses documentation addresses and an illustrative switch with synthetic optical evidence.

1. Trace the failed ARP request in 2D.
2. Open 3D hardware, inspect the highlighted uplink, then enter simulated maintenance and install SR in place of LR. Power on the chassis.
3. Open Console and run `show interfaces status` or `show interfaces transceiver detail`.
4. Trace again. Current console evidence followed by a successful ARP request and reply is required to finish. This proves local reachability within the teaching model, not working Internet service.

In **VLAN mismatch**, run the same trace with both physical links up. Inspect the highlighted Gi1/0/1, compare `show vlan brief` with the VLAN 10 SVI, and use `configure terminal`, `interface Gi1/0/1`, `switchport access vlan 10`, and `end`. Verify membership with `show vlan brief`, then retrace. The modeled trunk is already correct. For a second fault during practice, select `interface Te1/1/1` in configuration mode and change its `switchport trunk allowed vlan` list. `show interfaces trunk` reports the modeled allowed list. The lab does not implement spanning tree, actual VLAN tagging on a wire, or inter-VLAN routing.

## Free-build workspaces

The build opens directly in **Network Builder**. The lab bar switches between the builder, Data Center, and Guided exercises. A deployed or locally opened page can be bookmarked with `#network`, `#datacenter`, or `#guided`. Use **Toolbox** to reveal or hide controls without leaving the lab. In free-build modes, **Cable inspector** reports carrier, endpoint names, port state, and configured VLAN roles; **Open device** jumps to the port settings. In guided mode, the same dock keeps the tutor and maintenance controls together. Press Escape while working inside a toolbox to close it and restore focus.

**Network Builder** and **Data Center** run in a full-viewport lab stage with floating overlay toolboxes (`Devices`, `Stack`, `Cables`, `Path check`, `Cable inspector`, and `Guide`) plus a **Hover Quick-Tools** bar whenever you hover over any device in 2D, 3D Bench, Rack Elevations, or 3D Racks (`Live manage`, `3D view`, `Quick link`, `Stack +1`, `Power`, `Delete`). Delete equipment from the hover bar, the top bar, the `Delete`/`Backspace` key, or the live console—with one-click **Undo delete** in the status bar. Open **Live manage** (or double-click any device in 2D) for a live interactive CLI (`show interfaces status`, `show interfaces transceiver`, `show lldp neighbors`, `show vlan brief`, `show stack`, `conf t`, `int`, `shut`/`no shut`, `switchport`, `transceiver`, `ping` with `Tab` completion) and clickable port matrix that update the 2D/3D network immediately. Press `Escape` or click **Hide tools** at any time for an unobstructed full-screen 2D/3D view. Use **Stack** (or **Stack +1 on top**) to physically stack devices on the lab bench or contiguously in a Data Center rack; stacked switches can enable a rear stack backplane ring.

**Network Builder** begins blank. Add devices, drag them around, or use arrow keys on a focused device. In **Cables**, choose two different devices, ports, and a matching medium. **Path check** highlights active same-VLAN links between the selected endpoints; it never treats routers/firewalls or end devices as Layer 2 transit.

**Data Center** uses the same devices and cables. Add a 6–48U rack, select a device, and apply its starting unit. Overlapping equipment and incompatible slots are rejected. Rack elevations show placement, and the orbitable 3D view shows mounted devices and cables where both endpoints are rack-mounted. Off-rack devices are still visible in Network Builder.

Switch ports support access VLANs and tagged trunks with an allowed list. In a blank workspace, load **VLAN trunk challenge**, open Path check, and test from the workstation to the rack server. Compare the untagged access hop with the tagged trunk hop. Fix the receiving switch's Fo1 allowed list to include VLAN 10, then retrace. This same-VLAN model intentionally rejects inconsistent access VLANs and mixed access/trunk links instead of emulating VLAN leakage, native VLAN, STP, or inter-VLAN routing. Importing an older v3 layout leaves unconfigured ports in their device's default VLAN.

For any device (switch, router, 2U server, firewall, patch panel, or workstation), click **3D view** in its hover toolbar, double-click it in 2D/3D, or click **Inspect 3D chassis** to open a full **360° Hardware Inspector** (`Angled`, `Front`, `Left side`, `Right side`, `Rear`, `Top`, `Bottom`, `Port close-up`, and continuous `360° spin`). In 2D, drag empty grid space to pan freely without walls and scroll to zoom (`Fit map` / `Reset view`). In 3D, orbit a full 360° sphere without polar limits, toggle **Pan mode** (or use right-drag, Shift-drag, or `WASD` keys) to slide sideways/forward freely, and rotate devices in place with **Turn 45°**. The Cisco Nexus N9K-C93180YC-FX3, Juniper QFX5120-48Y, and HPE Aruba CX 8325-48Y8C JL625A use original Three.js meshes with documented cage, fan and PSU counts. Click ports, SFP28 transceivers, fan trays, or PSU bays directly in 3D (or via the slot strip) to focus the camera, swap `25G-SR` / `25G-LR` / `SFP28 DAC` / empty cages with slide-in motion, unseat/seat dual PSUs and fan trays, and see live optical carrier and tutor guidance. Exact dimensions, hardware revisions, miscellaneous I/O positions, hot-swap safety, and part compatibility are not certified. The viewer links to the public vendor references.

The builder supports 6 schematic device types, up to 60 devices, 12 racks, and 160 cables in a workspace. There is no arbitrary routing or real vendor OS in free build. Guided exercises still have their own CLI and tutor. Layouts save locally when browser storage permits. Use **Sample, save and import** to load a sample into a blank workspace or export versioned JSON for backup. Import validates device types, coordinates, rack units, port occupancy, and cable media before explicitly replacing the local workspace; it never uploads your layout.

## Develop and verify

Requires Node.js 22+ and Python 3 for optional offline/browser packaging.

```sh
npm ci
npm run dev
npm test
npm run build
python3 scripts/offline.py
# After installing Playwright for Python and its Chromium browser:
python3 tests/browser.py
```

`CHROMIUM_EXECUTABLE` may point to an existing Chromium executable. The browser test serves `dist/` on loopback and runs the offline HTML too. The 3D scene uses WebGL 2; controls remain usable without it. CSS and Three motion respect reduced motion.

## Architecture

- `src/model.ts`: pure topology/port state transitions, CLI adapter, and tutor derived from evidence. A hardware or admin change invalidates old evidence.
- `src/main.tsx`: shared state for the 2D topology, console, and tutor. Trace timers do not change device configuration.
- `src/Hardware.tsx`: original procedural switch geometry, named uplink mesh and selection marker, eased camera presets and optic seating animation. It reads state from the same model; it does not decide link validity.
- `tests/`: pure model and Chromium workflow checks. The pilot does not emulate hardware, Cisco IOS, or a full certification network.

Use `git clone network-atlas-pilot.git.bundle atlas-pilot` to continue from the local Git history included in the handoff, or use the bundled source snapshot. No remote repository or hosted deployment has been created.
