# Network Atlas · Uplink Recovery pilot

A repository-ready, browser-first prototype built with TypeScript, React, Three.js and Vite. It is separate from Network Atlas v10; v10 remains available and supplies the other labs. One exercise is migrated here, not the whole product.

## Try it

Open the standalone HTML in Chrome, or deploy the contents of `dist/` to a private static site. The normal build serves browser assets; the offline build inlines the same code and styles. There is no backend, analytics, server-side session or live device connection. The case uses documentation addresses and an illustrative switch with synthetic optical evidence.

1. Trace the failed ARP request in 2D.
2. Open 3D hardware, inspect the highlighted uplink, then enter simulated maintenance and install SR in place of LR. Power on the chassis.
3. Open Console and run `show interfaces status` or `show interfaces transceiver detail`.
4. Trace again. Current console evidence followed by a successful ARP request and reply is required to finish. This proves local reachability within the teaching model, not working Internet service.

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
