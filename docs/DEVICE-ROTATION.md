# Daily quality rotation

`src/deviceRotation.ts` holds a 24-day cycle: 14 device days, 4 module days and a 6-day exam section (modules and exams added Dec 24, 2026 at Ian's request). Each day one slot is improved; on day 25 the list starts again. Run `node --experimental-strip-types scripts/rotation.ts` for today's slot and its measured gaps. The group comes from the Denver calendar date (`groupForDate(denverDate(new Date()))`, day 1 = 2026-12-18), so a run never needs a saved cursor. `tests/device-rotation.test.ts` fails when a device is added to `src/specs` without a group.

| Day | Group | Devices |
|---|---|---|
| 1 | Cisco campus access switches and network modules | 17 |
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
| 15 | **Modules:** uplink, extension and WAN interface modules (campus switches, edge routers) | 7 hosts |
| 16 | **Modules:** supervisors, line cards and fabric modules (modular chassis) | 15 hosts |
| 17 | **Modules:** optics and cables, 1G to 100G, and PON | |
| 18 | **Modules:** optics and cables, 200G to 1.6T, breakouts, coherent | |
| 19 | **Exam:** CCNA 200-301 | |
| 20 | **Exam:** CCNP ENCOR 350-401 | |
| 21 | **Exam:** CCNP ENARSI 300-410 | |
| 22 | **Exam:** Arista ACE-A | |
| 23 | **Exam:** Arista ACE-P | |
| 24 | **Exam:** Exam Center (timer, scoring, review, pause and resume, phone layout) | |
| 25 | **Learning:** exercises, first steps, services, racking and cabling | 13 |
| 26 | **Learning:** exercises, switching and first routing | 13 |
| 27 | **Learning:** exercises, advanced routing and WAN | 14 |
| 28 | **Learning:** exercises, services and security | 13 |
| 29 | **Learning:** exercises, troubleshooting, traffic and data center | 14 |
| 30 | **Learning:** Day one, build guides, Protocol Lab, Academy, drills, Memory Arcade | 6 |
| 31 | **Learning:** new exam track CCNA v2.0, live before February 3, 2027 | 1 |

## Finish line: get it right, then leave it alone

Ian, Dec 24, 2026: updates should "get to a point … at a perfected stage. This way we're not just fixing things that don't need fixing."

- **Units.** Every device, every module host, every optic speed, every exam track and the Exam Center is one unit in `docs/PERFECTED.json`. `scripts/rotation.ts` lists only the units that are not perfected; when a day's units are all done it moves to the next day with work.
- **Perfected** means every check for that kind of unit passes, with proof, and the independent checker says GO on that commit. The checks are fixed (`CHECKS` in `scripts/perfected.ts`); do not add new ones to find more to do. (`situations` and `no-giveaway` were added on Dec 29, 2026, before any exam unit was signed off, because Ian asked for them.) Record it with `scripts/rotation.ts sign`.
- **Check first, then fix.** Go through the checks before editing anything. If they all pass, sign the unit off with no change to the app. That is a good result, not an empty run.
- **Only fix a failed check, with evidence:** a vendor page that disagrees, a failing test, a screenshot that shows a defect, or a user's report. No restyling, rewording, refactoring or "improving" something that passes.
- **If a check cannot pass today,** record exactly what is wrong with `scripts/rotation.ts open`; the next pass works on those points only. A fact no vendor document gives, after a real search, is marked approximate in the app, listed under `--limits`, and does not block the sign-off.
- **A perfected unit is left alone.** It is checked again only if its data changed (the script says so) or someone reports a real problem.
- **When everything is perfected** the run is maintenance only: run the checks, change nothing, publish nothing unless one fails.

| Unit | Checks |
|---|---|
| Device | truth, faceplate, model3d, interaction, names, proof |
| Module host | scope, facts, fit, works, old-saves, proof |
| Optic speed | scope, facts, fit, works, proof |
| Exam track | blueprint, existing, coverage, original, situations, no-giveaway, blind-check, proof |
| Exercise | story, truth, works, help, check-yourself, keyboard-phone, proof |
| Lessons | truth, works, next-step, keyboard-phone, proof |
| New exam track | blueprint, coverage, original, situations, no-giveaway, blind-check, proof |
| Exam Center | timed, study, scoring, review, resume, keyboard-phone, proof |

## Device days: what a run checks, for each device in the group

Score each item pass / gap, fix the gaps, largest learner-visible first, then sign the device off or record what is open. Do not add new devices.

1. **Truth.** Ports, connectors, speeds, PSU and fan bays, rack units, dimensions, airflow and LEDs match the vendor's public datasheet or hardware guide in `source`. Open the source; cite exact URLs for any change; mark anything unverified `approx`.
2. **2D faceplate** (`src/panels.ts`, `src/Faceplate.tsx`). Front and rear: port order, numbering, grouping, labels, console/management/USB, LEDs, PSU/fan positions, proportions. Resolve `faceplate:false` and `faceplateAs` flags where the real layout is documented.
3. **3D model** (`src/chassis.ts`, `src/graphics/`). Proportions from dimensions, cages and jacks where the faceplate puts them, PSUs and fans in the right bays, readable labels at normal zoom, materials that read as the real finish. Front, rear, top and 360°.
4. **Interaction.** Hover and click on each port and part, compatible cables and optics only, hot-swap only for real field-replaceable parts, LED states that follow link, power and faults.
5. **Names everywhere.** `realPortName`, CLI interface names, Diagram labels and port cards agree for the same port.
6. **Proof.** A unit test for every fixed fact, Chromium screenshots of front, rear and 3D at desktop and 390 px, the full unit suite, typecheck, build, and an independent checker GO.

## Module days: add and correct modules

New modules may be added on these days, for chassis and cages the app already has. New devices may not.

1. **Fix the scope once.** The first time a host or optic speed comes up, write its finite list in `docs/MODULE-SCOPE.md` from the vendor's current data sheet: for a host, the modules that sheet offers for this exact model and that the lab can simulate (say which are left out and why); for optics, the standard types that fit cages in the app. The unit is done when that list is done. Do not extend it later unless Ian asks.
2. **Work the gaps** from `scripts/rotation.ts`: modules the device's own spec lists but its bays cannot take come first. Finish a few completely rather than many halfway.
3. **Every module needs** the exact part number, port count, connectors, speeds, power and weight from the vendor's datasheet or hardware guide; the hosts and slots it really fits, and what it needs (supervisor, software, licence); a `MODULE_CARDS` entry, its bay option, a spec record, and its key in this day's `devices` list. Optics also need reach, fibre, connector, FEC, cage and a real part number per vendor.
4. **It must work, not just show:** seat and remove it in the 360° view and the swap bench, hot-swap only where the vendor allows it, right port names in the CLI, port cards and Diagram, links that come up at the right speed, and a refusal that says why for a module that does not fit. Automatic and manual fitting (v72) both offer it correctly.
5. **Old saves keep working.** The default card must keep today's ports and slot ids. If it cannot, raise `LAYOUT_REV` with a migration step and an old-save test.
6. The proof list for device days applies.

## Exam days: one track, then the Exam Center

1. **Read the vendor's current official exam topics** for the track first. Correct the domain names, weights, time and passing information if they changed, and cite the page.
2. **Check the questions already there:** one clearly correct answer (or exactly the stated number), an explanation that proves it, plausible wrong answers, and commands and output that match the real CLI. Fix wrong or unclear ones before adding any.
3. **Add questions only up to the finish line:** a 120-question bank with every domain at its blueprint weight (`scripts/rotation.ts` lists the shortfall), about 10 to 20 a day. A domain at the line gets none. Favour exhibits, choose-several and matching, not only single choice.
4. **Original work only.** Never copy, paraphrase or look up real exam questions or dumps. Write each one from vendor documentation and open the page that proves the answer. No claim of being official or of guaranteeing a pass.
5. **Never rename, reuse or delete a question id:** paused exams, history and "seen" lists on learners' machines refer to them.
6. **`no-giveaway`:** answer positions and lengths must not give the answer away; the right answer may be the longest choice in at most 40% of one-choice questions (`scripts/rotation.ts` measures it). Fix it by making the wrong choices as specific as the right one, never by changing which choice is right, and never by reordering or removing choices: a paused exam stores their positions.
   **`situations`:** new questions follow the writing rules in `docs/LEARNING-PLAN.md`. Link a question to a lab in the app when one exists.
7. **Exam Center day:** timed and study modes, scoring, review, pause and resume, backtracking rules, keyboard use, and the 390 px layout, each in Chromium.
8. **Proof:** unit tests, `tests/exam-center.py`, the full suite, and an independent checker that answers the questions without seeing the key, then compares. For the sign-off it must have answered every question in the track once, with no disagreement left.

## Learning days: exercises and lessons

The goal, the checks and the writing rules are in `docs/LEARNING-PLAN.md`.

Runs work on the `device-quality` branch, with the latest `main` merged in at the start of each run. Since Dec 24, 2026 every verified run is released the same day: pushed to `main` and published to the live app (see "Always publish live" in AGENTS.md). Ian does not need to approve each one. Unverified work stays on the branch and is finished first in the next run.
