# Plan: one toolbox in front (task 0 follow-up)

_Planned 2026-12-10 by atlas-planner (Claude Code). **Built 2026-12-10 evening** with Ian's calls below; the line numbers are from planning time. Changes from this plan, after the checker: every panel (Traffic, Inspect, Assistant, Explain, OSI, History too) ends above a docked dock; an instrument picked inside the dock keeps the panels; "from the dock" is a click or Enter/Space there, not a shortcut; the Academy keeps its ticket (and keeps counting commands) while closed, and a new board forgets it. Case M was dropped: Explain from an Events line opens the Explain card (ExplainLayer), not this panel._

Ian's request, the part still open: "toolboxes automatically minimize or exit and shows … whatever the next toolbox i open". Context switches (exercise, lab, new, project…) are done (`c11db1e`, `src/ui/contextSwitch.ts`). This plan covers tool to tool.

## What already exists

- v33 one-at-a-time effect (Builder.tsx ~916-953): opening any of `fail, path, planner, traffic, osi, history, proc, ai, career` closes the rest. The same list feeds the Esc stack (~1077). So Traffic then OSI already works.
- v44 (~800-802): the How-to library and the learning host close each other.
- Instruments: one at a time inside the dock (`openInstrument`).

## Gaps (from the CSS)

- `.path-host` (z 12, `bottom:10px`, builder-workflow.css ~1040) covers the docked bottom dock (z 7, ~1588). Path / Failure lab / AI job / UniFi start at x≈70 and cover the whole stage at 1280 and at 1440 with the Configure column, so they sit on top of Test & tools. A floating dock (system.css ~113, z 40) covers everything.
- Explain (z 9, ~700) and OSI (z 9, ~850) share the top-left box with Inspect (z 7) and History. Explain and Inspect are not in the v33 list, so opening OSI while Explain is open leaves OSI hidden under it.
- UniFi, How-to and the learning host are path-host panels outside the v33 list. Opening How-to or UniFi while Path is open draws them underneath.
- Pre-existing bug: the Esc exception (~1077) and `system.css:44` use `.osi-panel`, but the class is `.osi-lens`.

## Rule table (new `frontFor` in `src/ui/contextSwitch.ts`, pure)

| Opened | Puts away | Leaves |
|---|---|---|
| any tool panel (path, failureLab, aiJob, unifi, planner, traffic, osi, history, explain, inspect, proc) | every other tool panel; the learning panels (how-to, learn host, career), since z 12 would hide the new panel; a **floating** dock is **minimized** | exercise panel, Configure, a docked dock, the Simulation tab in Simulation mode, a floating dock when the panel was opened from inside it (Explain from an Events line) |
| instrument, or a dock tab opened from outside the dock | every tool panel | learning panels (lifted above the dock with CSS), exercise panel, Configure |
| the same tool again | nothing | everything |

## Build steps

1. `contextSwitch.ts`: `FRONT_PANELS`, `frontFor(opened,{dockOpen,dockMode,dockTab,simMode,fromDock}) → {close[],minimizeDock}`.
2. Builder v33 effect: close `frontFor(top).close` via `closeTool` (plus closers for howto/learn/career/proc); make it `useLayoutEffect` so no frame shows both panels; add `explain`, `inspect`, `unifi`, `howto`, `learn` to `panelFlags` (with `esc:false` for the Academy and for panels that handle Esc themselves); delete the v44 effects.
3. `bringDockFront()` in `openInstrument` and `openDock` (every outside caller goes through these two); read the dock mode from `[data-dock-mode]`.
4. `BottomDock.tsx`: a `minimize` counter prop, mirroring `restore`.
5. CSS: `.path-host{bottom:calc(10px + var(--ws-dock,0px))}`; same term in `pathHostStyle` and the `.lab-guide` max-height.

## Tests

- Unit (`tests/context-switch.test.ts`): no tool puts itself away; pairs are mutual; `frontFor('osi')` closes explain and inspect; an instrument closes the path-host panels but not the learning panels; a floating dock is minimized, a docked one isn't, `fromDock` isn't, the sim tab in Simulation mode isn't; no result ever contains guideOpen, workflow or `sim`. Source checks for the wiring.
- Browser (`tests/contextswitch.py`, at 1440×900 and 1280×800): G) Path, then right-click a cable ▸ Test with ▸ certifier, so the certifier is uncovered; H) How-to, then the certifier; I) Explain, then ⌥O, so OSI is in front (and the reverse); J) Traffic, then OSI; K) popped-out certifier, then Path minimizes the dock, but a floating Simulation dock in Simulation mode stays; L) running exercise, then the certifier; M) Explain from an Events line in a floating dock leaves the dock.
- Guarding tests: explain, uiaudit, simmode, toolbox, instruments, contextswitch, configure, swap, apple.

## Ian's decisions (2026-12-10, "let's do it")

Answered: 1 lift, 2 minimize (restored to where it was), 3 close the Academy but keep its running ticket, 4 the strict rule. The original questions:

1. The docked dock vs the right-side panels: lift the panels above the dock so both show (proposed), or close them.
2. A floating dock when a panel opens: minimize it (proposed), or raise the panel above it.
3. An Academy ticket in progress is local state (`Academy.tsx:20`), so closing the panel loses it: keep it open and raise tools above it, or close it.
4. Keep the strict v33 rule (Traffic closes the Assistant even where they don't overlap at 1440), or close only panels that share a screen area.
