# Dark mode (asked for by James Reid, 2026-12-29) — not started

Light stays the default (Ian's standing preference is a light, calm look). Dark would be a choice in File ▸ Settings: Light, Dark, Same as my computer.

**Why it is its own project:** the panels' colours are written directly into about 6,200 lines of CSS and in inline styles, not in shared names. A quick colour inversion would bring back the exact problem James reported.

1. **Name the colours.** Surface, raised surface, line, ink, quiet ink, primary, good / warn / problem. Replace the direct colours file by file; the light look must not change (screenshots before and after).
2. **Dark values** for those names, with the map, World, Data Center and Plans canvases drawn on dark paper. Real hardware, cable and LED colours stay true.
3. **The switch** in Settings, remembered on the device, applied before the first paint.
4. **Proof:** `tests/readable-text.py` run in both looks, plus the printed diagram and exports, which stay light.
