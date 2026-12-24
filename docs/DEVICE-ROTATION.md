# Device quality rotation

Every catalog device belongs to one of 14 groups in `src/deviceRotation.ts`. Each day one group is improved; on day 15 the list starts again. The group comes from the Denver calendar date (`groupForDate(denverDate(new Date()))`, day 1 = 2026-12-18), so a run never needs a saved cursor. `tests/device-rotation.test.ts` fails when a device is added to `src/specs` without a group.

| Day | Group | Devices |
|---|---|---|
| 1 | Cisco campus access switches and network modules | 15 |
| 2 | Cisco Catalyst 9400 chassis, supervisors and line cards | 17 |
| 3 | Cisco Nexus data center and service-provider routers | 15 |
| 4 | Cisco edge, security, core, wireless, voice and Meraki | 14 |
| 5 | Arista fixed data center switches | 9 |
| 6 | Arista modular chassis, modules and campus switches | 15 |
| 7 | Juniper and HPE Aruba switching, routing and wireless | 13 |
| 8 | OCP and NVIDIA AI network switches | 10 |
| 9 | AI and OCP compute, storage and rack power | 8 |
| 10 | Enterprise servers, endpoints, Fortinet and Palo Alto | 11 |
| 11 | UniFi gateways and switches | 14 |
| 12 | UniFi wireless and Protect, home router and fiber ONT | 11 |
| 13 | Optical transport, PON and out-of-band consoles | 8 |
| 14 | Structured cabling, rack accessories and PDUs | 17 |

## What a daily run checks, for each device in the group

Score each item pass / gap, fix the largest learner-visible gaps first, and log what is left for the next cycle. Improve what exists; do not add new devices.

1. **Truth.** Ports, connectors, speeds, PSU and fan bays, rack units, dimensions, airflow and LEDs match the vendor's public datasheet or hardware guide in `source`. Open the source; cite exact URLs for any change; mark anything unverified `approx`.
2. **2D faceplate** (`src/panels.ts`, `src/Faceplate.tsx`). Front and rear: port order, numbering, grouping, labels, console/management/USB, LEDs, PSU/fan positions, proportions. Resolve `faceplate:false` and `faceplateAs` flags where the real layout is documented.
3. **3D model** (`src/chassis.ts`, `src/graphics/`). Proportions from dimensions, cages and jacks where the faceplate puts them, PSUs and fans in the right bays, readable labels at normal zoom, materials that read as the real finish. Front, rear, top and 360°.
4. **Interaction.** Hover and click on each port and part, compatible cables and optics only, hot-swap only for real field-replaceable parts, LED states that follow link, power and faults.
5. **Names everywhere.** `realPortName`, CLI interface names, Diagram labels and port cards agree for the same port.
6. **Proof.** A unit test for every fixed fact, Chromium screenshots of front, rear and 3D at desktop and 390 px, the full unit suite, typecheck, build, and an independent checker GO.

Runs work on the `device-quality` branch, with the latest `main` merged in at the start of each run. Since Dec 24, 2026 every verified run is released the same day: pushed to `main` and published to the live app (see "Always publish live" in AGENTS.md). Ian does not need to approve each one. Unverified work stays on the branch and is finished first in the next run.
