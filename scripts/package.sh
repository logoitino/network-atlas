#!/bin/zsh
# Refresh the ONE Network Atlas package. There are no versioned download folders any more:
# release/ (next to repo/) always holds the latest build of what is in repo/.
#   network-atlas.html        single-file offline app (double-click to open)
#   dist/                     static web build (serve with any static server)
#   network-atlas.bundle      full git history (git clone network-atlas.bundle)
#   network-atlas-source.zip  source at the last commit
#   BUILD.txt                 commit, date, and whether the working tree had uncommitted edits
set -e
REPO=${0:A:h:h}; OUT=${REPO:h}/release
cd "$REPO"
if ps aux | grep -Eq "[p]ython[^ ]*[[:space:]].*tests/[^[:space:]]+\.py"; then echo "A browser test run is going; wait for it to finish (a rebuild would mix versions)."; exit 1; fi
npm run build
python3 scripts/offline.py
mkdir -p "$OUT"; rm -rf "$OUT/dist"
cp -R dist "$OUT/dist"
cp network-atlas-uplink-pilot.html "$OUT/network-atlas.html"
git bundle create "$OUT/network-atlas.bundle" --all
git archive --format=zip -o "$OUT/network-atlas-source.zip" HEAD
DIRTY=$(git status --short | wc -l | tr -d ' ')
{ echo "commit: $(git log -1 --format='%h %s')"; echo "built:  $(date '+%Y-%m-%d %H:%M %Z')"; echo "uncommitted files in the build: $DIRTY"; } > "$OUT/BUILD.txt"
cat "$OUT/BUILD.txt"
[[ $DIRTY == 0 ]] || echo "Note: the HTML/dist include $DIRTY uncommitted file(s); the bundle and zip hold only committed work."
echo "Package refreshed: $OUT"
