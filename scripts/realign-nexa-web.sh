#!/bin/bash
set -euo pipefail
ROOT="/Users/andreabarone/Documents/Progetto NexA"
WEB="$ROOT/Web"
BRANCH="cursor/layover-hourly-rate-d4a7"
TMP="$(mktemp -d /tmp/prova-realign.XXXXXX)"
trap 'rm -rf "$TMP"' EXIT

cd "$ROOT"
echo "ROOT=$(pwd)"
echo "BEFORE branch=$(git branch --show-current 2>/dev/null || echo none) HEAD=$(git rev-parse HEAD 2>/dev/null || echo none)"

if git remote get-url prova >/dev/null 2>&1; then
  git remote set-url prova "https://github.com/baronsfly/Prova-.git"
else
  git remote add prova "https://github.com/baronsfly/Prova-.git"
fi
git fetch --depth 1 prova "$BRANCH"
TIP=$(git rev-parse "prova/$BRANCH")
echo "PROVA_TIP=$TIP"

test -d "$WEB" || { echo "Missing Web/"; exit 1; }

# Extract full Prova- tree then copy app files into Web (preserve local-only Web extras).
git archive "prova/$BRANCH" | tar -x -C "$TMP"
# Core web app files
for f in index.html pilotlog-16.12.js pilotlog-16.12.css native.js document-pdf.mjs \
  payslips.mjs payslip-cloud.mjs payslip-compare.mjs sw-16.12.js manifest.webmanifest; do
  if [[ -f "$TMP/$f" ]]; then cp "$TMP/$f" "$WEB/$f"; echo "synced Web/$f"; fi
done
# modules directory (merge/overwrite from Prova-)
if [[ -d "$TMP/modules" ]]; then
  mkdir -p "$WEB/modules"
  cp -R "$TMP/modules/." "$WEB/modules/"
  echo "synced Web/modules/"
fi
# vendor if present
if [[ -d "$TMP/vendor" ]]; then
  mkdir -p "$WEB/vendor"
  cp -R "$TMP/vendor/." "$WEB/vendor/"
  echo "synced Web/vendor/"
fi
# tests used for the new fixes
mkdir -p "$WEB/tests"
for f in credit-hours-night.mjs trip-hourly-rate.mjs; do
  if [[ -f "$TMP/tests/$f" ]]; then cp "$TMP/tests/$f" "$WEB/tests/$f"; echo "synced Web/tests/$f"; fi
done

echo "---- markers ----"
grep -nE "17\.0\.0-dev\.10|tripHourlyRate|expiryPhotoRotateBtn|dismissRosterSideEditor" \
  "$WEB/index.html" "$WEB/pilotlog-16.12.js" | head -30 || true

cd "$ROOT"
git add -A Web
if git diff --cached --quiet; then
  echo "NO_CHANGES_STAGED"
else
  git commit -m "Realign Web with Prova- cursor/layover-hourly-rate-d4a7 ($TIP)"
fi

if command -v npx >/dev/null 2>&1 && [[ -f "$ROOT/capacitor.config.json" ]]; then
  (cd "$ROOT" && npx --yes cap copy ios && npx --yes cap copy android) || echo "CAP_COPY_WARN"
fi

echo "AFTER branch=$(git branch --show-current) HEAD=$(git rev-parse HEAD)"
echo "VERSION=$(grep -oE '17\.0\.0-dev\.[0-9]+' "$WEB/index.html" | head -1)"
echo "REMOTE_PROVA=$(git remote get-url prova)"
echo "PROVA_EQUALS_WEB_MARKERS=check_above"
echo "DONE"
