# Where everything lives

**One action, one home.** Before you add a button or a menu entry, find its row here. If the action already has a home, use that one. If a screen really needs a shortcut to it, it must be one of the allowed repeats below.

## The frame

| Part | It is for | Not for |
|---|---|---|
| **Top bar, tabs** | Places: Network Builder, Data Center, World, Project Studio, Exam Center | Actions |
| **Top bar, Learn ▾** | Everything there is to study, in one list on every screen and on phones (`LEARN_SECTIONS`, `src/ui/navOrder.ts`) | Places, settings, feedback |
| **Top bar, right** | Search, Resume work, Projects, Feedback | |
| **Home** | Choosing your level, recent projects, quick starts | |
| **Trail ("You are here")** | Where you are *inside* the workspace. It starts after the lit tab, which already names the workspace | Repeating the tab's name |
| **Menu bar** | Working on the board in front of you (next table) | Studying, moving between places |
| **Steps 01–04** | Opening the build tools at Add, Connect, Configure or Verify. "Show tools" stands in where the steps are not drawn, and brings back a tool that is not a step (the cable inspector, stacking) | |
| **Device tray** | Gear to put on the board | Ready-made labs |
| **Bottom dock** | CLI, Events, Playback, PDUs, Check results, Test & tools. Its tabs are the way in | Menu entries for each tab |

## The menu bar

| Menu | Holds |
|---|---|
| **File** | New, open, save, import, export, settings |
| **Edit** | Undo, the pointer modes, the selected device |
| **View** | How the board looks, the 2D / 3D view, the panels |
| **Insert** | Gear, cables, racks, notes |
| **Simulate** | Time, pings, scenarios |
| **Analyze** | Check my setup, Health check, paths, instruments, tables |
| **Labs** | Ready-made boards, guided builds, failure and AI labs, activities |
| **Help** | The tour, the first run, walk-throughs, your level, keyboard shortcuts |

## Merged in v85

- **Check my setup** and **Health check** are two tabs of one panel: *What works* and *Health*. The Assistant keeps capacity, suggestions, planning and skills.
- **Exam Center** is in Learn ▾ only at the first-day level, which tucks its tab away.
- **Project Studio** and **Floor Plans** share one switch (`src/ui/studio/StudioSwitch.tsx`), in the same place on both.
- **Materials** has one row of estimate exports. Moving between project steps is the step list and the footer.

## Repeats that are allowed

1. **Keyboard shortcuts.**
2. **Search**: it finds everything, by design.
3. **The right-click menu and the toolbar of the thing you selected.**
4. **The menu bar lists the map's tool buttons**, so the keyboard reaches them.
5. **File ▸ Save & recent projects** opens Projects, because people look for Save in File.

Any other repeat needs a line with its reason in the check's own list.

## Code

- A small helper used in two files goes in `src/shared/` (`num.ts`, `text.ts`, `ports.ts`).
- Something both panels draw is one component.
- Nothing stays that nothing uses.
- `h32chars` and `h32` are not the same: saved passwords use the first. Read the note in `src/shared/text.ts`.

## The checks

| Check | When | What fails |
|---|---|---|
| `tests/one-home.test.ts` | every `npm test` (1 second) | the same action or words twice in the menus, a study entry outside Learn ▾, a helper written twice (even with its names changed), unused code, more repeated CSS than the recorded number |
| `tests/one-home.py` | every browser run (about 8 minutes) | two entries or buttons that *do* the same when pressed, submenus included; two buttons with the same name in one screen's frame; two buttons of one page that save the same file or go to the same place |
| the same run, second half | | anything merged out of reach: at each of the three levels, on a desktop and a phone, the build tools, the health check, the lessons, the exams and the floor plans must open |
| `node scripts/oneHome.mjs` | by hand | lists what the first check sees, including the CSS still to merge |
