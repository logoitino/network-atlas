#!/usr/bin/env bash
# Publish the current committed main build of Network Atlas to:
#   1) ~/Downloads/network-atlas/release/ (via scripts/package.sh)
#   2) MetaHub internal remote (git push internal main)
#   3) Live team Meta Artifact (updates the same permanent URL in place)
#
# Usage:
#   scripts/publish.sh              # requires clean tracked git status
#   scripts/publish.sh --skip-push  # rebuild + update live URL without git push
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RELEASE_HTML="$(cd "$ROOT/.." && pwd)/release/network-atlas.html"
ARTIFACT_ID="2224816004774405"
ARTIFACT_URL="https://artifacts.internalmeta.com/a/${ARTIFACT_ID}"
SKIP_PUSH=0

for arg in "$@"; do
  case "$arg" in
    --skip-push) SKIP_PUSH=1 ;;
    -h|--help)
      sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

cd "$ROOT"

# Refuse if tracked files have uncommitted edits (untracked .DS_Store is ignored)
if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "Error: uncommitted changes in tracked files. Commit first so source and live release stay in sync." >&2
  git status --short >&2
  exit 1
fi

echo "==> 1/3 Building release package..."
scripts/package.sh

if [ ! -f "$RELEASE_HTML" ]; then
  echo "Error: expected $RELEASE_HTML after scripts/package.sh" >&2
  exit 1
fi

if [ "$SKIP_PUSH" -eq 0 ]; then
  echo "==> 2/3 Pushing main to MetaHub remote (internal)..."
  git push internal main
else
  echo "==> 2/3 Skipping git push (--skip-push)"
fi

echo "==> 3/3 Updating live team Meta Artifact (${ARTIFACT_ID}) in place..."
SHA="$(git rev-parse --short HEAD)"
meta artifacts.artifact update \
  --id="$ARTIFACT_ID" \
  --file="file://${RELEASE_HTML}" \
  --idempotency-key="network-atlas-${SHA}-$(date +%s)"

echo ""
echo "Published commit ${SHA} live at: ${ARTIFACT_URL}"
