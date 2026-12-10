@AGENTS.md

@HANDOFF.md

## Claude Code specifics

- Use the agent team for any non-trivial change: `atlas-planner` → `atlas-builder` → `atlas-checker`. Give the checker the diff, not the builder's conclusions. Use `atlas-contradiction-auditor` after touching teaching text, names, numbers or rules.
- Run independent agents in parallel. Run builders on overlapping files one at a time.
- Before ending a session, update `HANDOFF.md`: Status, Done (unreleased), Open tasks, Next step.
