# Network Atlas — rules for any AI working here

**Read `HANDOFF.md` first.** It holds the latest state, the open tasks, and exactly where to continue. Update it before you stop, every time, even after a short session. The next AI may be on another machine with none of your context.

**More than one AI may be working here at the same time** (on 2026-12-10, Claude Code and Metamate edited the same files at once). Before editing any file, check the **Claimed right now** table in HANDOFF.md. Don't touch claimed files. Add your own claim (who, since when, files, why) before you start, and remove it when you finish. Never rebuild `dist/` while a browser test run is going: check with `ps aux | grep "tests/.*\.py"`.

## The goal (from Ian, the owner)

> Continue perfecting the app to make it not glitch, and continue the Apple way of doing things to perfection. Continue to build so this app will be the future of training and creating new network engineers.

In practice:
- **No glitches.** Nothing overlaps, flickers, jumps, loses work or contradicts itself.
- **Apple-level polish.** One primary action per context, calm motion, clear words.
- **Accuracy.** Every teaching claim must be true for the vendor, OS and mode shown (`docs/TRUTH-v49.md`, `tests/truth.test.ts`).
- **Never contradict.** If the app teaches X anywhere, it must do X everywhere.

## Commands

```
npm ci                       # the committed lockfile uses registry.facebook.net; off the Meta network, rewrite to registry.npmjs.org locally and don't commit that
npm test                     # unit tests (node:test); all must pass
ATLAS_TIME_SCALE=3 npm test  # when another npm test may be running (parallel agents): scales the wall-clock bounds (tests/timing.ts); confirm a timing-only failure by rerunning that one file alone
npx tsc --noEmit             # typecheck
npm run build                # tsc + vite build → dist/
python3 scripts/offline.py   # single-file network-atlas-uplink-pilot.html
scripts/run-browser-suite.sh [names…]   # Playwright browser suite → /tmp/atlas-qa/summary.txt + logs/
```

## Facts that will bite you

- **Case-insensitive macOS:** `src/hardware.ts` vs `src/Hardware.tsx`, and `src/path/linkTable.ts` vs `LinkTable.tsx`. Always import with the file extension (`./Hardware.tsx`), or the wrong file loads on a Mac.
- **No browser inside Claude Code on Ian's Mac.** Chrome dies at launch (`mach_port_rendezvous … Permission denied`), even with the sandbox off and even through the Playwright MCP. Ian runs `scripts/run-browser-suite.sh` in Terminal.app; you read `/tmp/atlas-qa/summary.txt` and `/tmp/atlas-qa/logs/<test>.log`.
- **Don't rebuild while Ian's browser suite is running.** It tests `dist/` and the offline HTML, and a rebuild mid-run mixes versions.
- **Auto-save throttle:** after more than 4 saves in one second, the next board change is saved 500 ms later (the `[board]` effect next to `flushSave` in `Builder.tsx`). Gestures also flush 40 ms after pointerup/keyup, and saves happen at once on blur, tab hide and unload. Browser tests that read `localStorage` straight after rapid edits must wait for the save.
- **`src/Builder.tsx` is about 500 KB of TSX, and node tests can't import JSX.** Put testable logic in `.ts` modules (example: `src/deviceNames.ts`).
- **One action, one home:** `docs/UI-STRUCTURE.md` says where every button, menu entry and shared helper belongs. `tests/one-home.test.ts` and `tests/one-home.py` fail on a repeat.
- **Style:** dense one-line TypeScript, with comments that explain *why*. Match it.

## Team (Claude Code agents in `.claude/agents/`)

| Agent | Role |
|---|---|
| `atlas-planner` | Read-only. Turns one open task into a testable plan and lists every place that states the same fact. |
| `atlas-builder` | Test-first implementation of one plan, then updates HANDOFF.md. |
| `atlas-checker` | Read-only, independent. Reruns the proof, reviews the diff and contradictions, returns GO / NO-GO. |
| `atlas-contradiction-auditor` | Read-only sweep of one area for the app contradicting itself, its docs or its tests. |

Loop: **plan → build → check → update HANDOFF.md.** Nothing counts as done without a checker GO and a green `npm test`. Browser tests are run by Ian from Terminal.

## One package, always (Ian's rule since 2026-12-10)

There are **no more versioned download folders**. Network Atlas is one package that we keep editing until it is perfect:

```
~/Downloads/network-atlas/
  repo/       the code: git, branch `main`, every change is committed here
  release/    the latest build, refreshed by `scripts/package.sh`
              (network-atlas.html, dist/, network-atlas.bundle, network-atlas-source.zip, BUILD.txt)
  archive/    old versioned drops, kept for reference only; never edit them
  .venv/      Python Playwright for the browser suite
```

- **Work in `repo/` on `main`.** Commit each finished, checked piece of work (checker GO and green `npm test`), with a message that says what changed and how it was proven.
- **Do not fix what is not broken** (Ian, Dec 24, 2026). Work toward the finish line in docs/DEVICE-ROTATION.md: check first, fix only a failed check or a reported problem, with evidence, then sign the unit off in docs/PERFECTED.json and leave it alone.
- **Always publish live** (Ian, Dec 24, 2026: "any updates should be published live all to the main network atlas"). Every verified update goes to `main` and then, in place, to the one live app, `https://artifacts.internalmeta.com/a/2224816004774405`, without a separate approval. Verified = typecheck, build, full unit suite, browser checks, and an independent checker GO on that exact commit. Re-read `base_version_id` and pass it as `--if-match`; if the live file holds something that is not in `main`, stop and tell Ian. Download the served file, compare its SHA-256, open old saves in it, and note the commit and artifact version in HANDOFF.md. No previews, no second link, no sharing changes. Unverified work never goes live.
- **After committing, run `scripts/package.sh`** so `release/` matches. Never while a browser run is going; the script refuses.
- **Milestone notes go at the top of `README.md`** as `## vNN — …` (v53 is the first milestone of the single package). A milestone is a heading in the changelog, not a new folder.
- **Pushing to MetaHub and publishing to the live app are standing permissions** (rule above). Sharing anywhere else, or with anyone else, only when Ian asks.
