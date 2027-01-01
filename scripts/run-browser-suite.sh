#!/bin/zsh
# Browser release suite for Network Atlas. Run from Terminal.app: Chrome cannot start inside a Claude Code session on Ian's Mac.
#   scripts/run-browser-suite.sh               # the full release list below
#   scripts/run-browser-suite.sh builder dcspace   # just these tests
# Needs: npm run build && python3 scripts/offline.py first (tests load dist/ and network-atlas-uplink-pilot.html),
# Python Playwright (PY=<python with playwright>, default ../.venv/bin/python then python3) and Google Chrome.
REPO=${0:A:h:h}
cd "$REPO" || exit 1
export CHROMIUM_EXECUTABLE=${CHROMIUM_EXECUTABLE:-"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"}
export ATLAS_QA_DIR=${ATLAS_QA_DIR:-/tmp/atlas-qa}
mkdir -p "$ATLAS_QA_DIR/logs"
PY=${PY:-"$REPO/../.venv/bin/python"}; [[ -x $PY ]] || PY=python3
TESTS=(builder browser tour swap chassis hardware manage navigation stacking switching toolbox cords apple studio-units world-stability dcspace dccabmenu configure uiaudit contextswitch one-home)
(( $# )) && TESTS=("$@")
SUMMARY="$ATLAS_QA_DIR/summary.txt"; : > "$SUMMARY"
for t in $TESTS; do
  s=$(date +%s)
  timeout 1500 "$PY" tests/$t.py > "$ATLAS_QA_DIR/logs/$t.log" 2>&1
  rc=$?
  echo "$t rc=$rc $(( $(date +%s)-s ))s  $(tail -1 "$ATLAS_QA_DIR/logs/$t.log" | cut -c1-140)" | tee -a "$SUMMARY"
done
echo "Summary: $SUMMARY  Logs: $ATLAS_QA_DIR/logs/"
