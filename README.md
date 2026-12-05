# Network Atlas v15 · Equipment library with real-panel models

Offline TypeScript / React / Three.js networking practice. The Network Builder and Data Center share a locally saved lab; the separate Guided Exercises still teach uplink and VLAN fault repair. No real device, vendor OS, or production network is contacted.

## Start here

Download `network-atlas-v12.html` and open it locally in Chrome. To move an older workspace into this download, use **Download layout** in the older build, then open that JSON under **More tools → Sample, save and import** in v12. The topology stays beside the workflow on desktop and above it at narrow widths. **Hide tools** gives the stage the whole workspace. **More tools** contains stacking, saved layouts, cable inventory tools, and opt-in hover shortcuts.

**v15:** a searchable **Equipment library** (left of the map) shows a real-panel preview of every model, grouped Switching, Routing, Security, Servers, Wireless & voice, Endpoints and Structured cabling. Added Catalyst C9200L-24P-4X, Catalyst C9500-48Y4C, Juniper EX4300-48P, HPE Aruba CX 6300M, Juniper MX204, Palo Alto PA-3220, FortiGate 100F, Dell PowerEdge R660, HPE ProLiant DL380 Gen11, Dell OptiPlex 7010 Tower, Cisco CW9166I and Aruba AP-635 access points, and the Cisco IP Phone 8841, with per-model rack heights, vendor port names and connector rules (for example, all-SFP28 switches and the MX204 need optics or DAC, not Cat6). 2D, Data Center and 3D are all drawn from one panel definition. PoE power and Wi-Fi radios are assumed, not simulated.

**v14:** the map and 3D scenes are light so dark equipment stands out. Each device is drawn as its real front panel: Catalyst 9300-48P with 48 RJ-45 ports in blocks of 12 plus the 8-port SFP+ module, Nexus/QFX/Aruba with 48 SFP28 + QSFP28 cages, C8300 bays and ports, FPR-1140 ports, R760 rear I/O, Corning 24-LC panel and the Precision laptop with its USB-C Ethernet adapter. Outlined ports are the simulated ones you can cable and configure. In the **3D bench** and **3D racks** views, click a port to open the same port settings card. In **Data Center**, the rack elevation is the same workspace: the same gear, ports, cables and settings, drawn inside racks. Use **+ Rack**, drag gear from the palette or the staging bench into a rack unit, or click **Auto-rack**.

**Fastest way to build (2D map):** drag gear from the **Drag to map** palette onto the map (or click a tile). Drag from one port dot to another: compatible free ports light up and the right cable type is picked automatically; incompatible drops are refused with the reason. Click any device to rename it, change model, power, open 360°/CLI or see its ports; click any port to see its link and apply the suggested access/trunk setting, change optics or cable type, disable it or unplug the cable — right on the map. During wiring practice the next port pair pulses.

The dock steps below remain for guided work and for 3D/rack views.

1. **Add:** Choose a device type and model, place gear, or start the built-in wiring practice on an empty workspace. The practice stages a workstation, access switch, distribution switch and server without prewiring them.
2. **Connect:** In 2D, click a free start port then a far-end port, or choose A and B in the panel in any view. Matching ports light up and the panel shows the connector and cable options. **Create direct link** installs one typed cable between those two ports. Incompatible or used ports cannot be connected. Select an installed link to inspect its two ends, carrier and exact cable, configure either end, or disconnect it.
3. **Configure:** Select a port on the map or in the panel. The tutor explains connected-port state and proposes applicable VLAN profiles; practice teaches access VLAN 20 and matching trunks. You can apply the recommendation, edit manually, or read/run the supported simulated IOS-style commands. Optics, power and port admin state update link status. A model or optic change can leave an installed cable down; it is not silently removed from the workspace.
4. **Verify:** Select the source and destination and run the Layer 2 path check. It reports where forwarding stops, distinguishes tagged from untagged frames, and highlights the path. Changing configuration invalidates the old result.

## Cable models

- **Cat6 or Cat6A:** RJ-45 Ethernet data ports, including the workstation's simulated USB-C Ethernet adapter. In this practice the server uses its data NIC, not its dedicated management jack.
- **OM4 duplex LC:** Compatible SR-equipped ends, or the appropriate segment of a passive LC run. **OS2 duplex LC:** Compatible LR-equipped ends. The simulator checks fiber family and common modeled line rate; a passive run also needs a corresponding far end to report carrier.
- **SFP28 passive DAC:** Copper twinax with integrated plugs, both ends set to DAC on supported SFP28 cages. Try two rack servers using the example SFP28 OCP card at `Fo1`. The 10G SFP+ and illustrative QSFP cages are not silently treated as equivalent.
- The 2D map uses schematic `Cu`/`Fo` aliases for the supported connections. Older type-less layouts and challenge links still load; these retain simplified lab assumptions and are not represented as validated physical cable selections. Inspect model-specific faceplate names in the equipment view. Not all pictured jacks have a simulated interface.

This is a Layer 2 teaching simulator, not a packet capture, a full routing/STP/vendor OS emulator, a real hardware compatibility matrix, or official training/sign-off. Vendor images and devices are illustrative; exact part numbers, airflow, length, power budgets and optical tolerances are outside scope.

## Build and test

Require Node.js 22+ and Python 3. Run `npm ci`, `npm test`, `npm run build`, then `python3 scripts/offline.py`. The script creates `network-atlas-uplink-pilot.html`; `dist/` can be served as a static site. `THIRD-PARTY-NOTICES.txt` is in `dist/` and copied into the offline HTML. No remote or live deployment is configured.

Set `CHROMIUM_EXECUTABLE` to your Chromium binary and install Python Playwright for browser tests. `tests/builder.py` tests visual wiring, device configuration, Layer 2, 3D, portable layouts and narrow-screen flow; `tests/browser.py` covers the separate Guided exercises, WebGL fallback and offline behavior. Older standalone browser scripts are retained as development history; not all use the v12 workflow selectors.
