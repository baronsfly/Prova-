#!/bin/bash
set -euo pipefail
ROOT="/Users/andreabarone/Documents/Progetto NexA"
WEB="$ROOT/Web"
BRANCH="cursor/layover-hourly-rate-d4a7"
COMMIT="7a907f3d78d8295b39f0ea65f7c5280aa438d8c0"
TMP="$(mktemp -d /tmp/prova-realign.XXXXXX)"

cleanup(){ rm -rf "$TMP"; }
trap cleanup EXIT

cd "$ROOT"
echo "ROOT=$(pwd)"
echo "BEFORE branch=$(git branch --show-current) HEAD=$(git rev-parse HEAD)"

# Keep a remote pointing at the GitHub work so future sync is possible.
if git remote get-url prova >/dev/null 2>&1; then
  git remote set-url prova "https://github.com/baronsfly/Prova-.git"
else
  git remote add prova "https://github.com/baronsfly/Prova-.git"
fi
git fetch --depth 1 prova "$BRANCH"

test -d "$WEB" || { echo "Missing Web/"; exit 1; }

# Sync only the app files that were fixed (not a full wipe of Web).
FILES=(
  index.html
  pilotlog-16.12.js
  pilotlog-16.12.css
  modules/activity-engine.mjs
  modules/payroll-projection.mjs
  modules/roster-planning.mjs
  modules/trip-projection.mjs
)
for f in "${FILES[@]}"; do
  mkdir -p "$WEB/$(dirname "$f")"
  git show "prova/$BRANCH:$f" > "$WEB/$f"
  echo "synced Web/$f"
done

# Optional tests next to Web if a tests folder exists there or under Main.
if [[ -d "$WEB/../Main" ]]; then
  mkdir -p "$ROOT/Main"
fi
mkdir -p "$WEB/tests"
git show "prova/$BRANCH:tests/credit-hours-night.mjs" > "$WEB/tests/credit-hours-night.mjs" || true
git show "prova/$BRANCH:tests/trip-hourly-rate.mjs" > "$WEB/tests/trip-hourly-rate.mjs" || true

# Verify version markers
grep -nE "17\.0\.0-dev\.10|tripHourlyRate|expiryPhotoRotateBtn|dismissRosterSideEditor" \
  "$WEB/index.html" "$WEB/pilotlog-16.12.js" | head -20

git add Web/index.html Web/pilotlog-16.12.js Web/pilotlog-16.12.css \
  Web/modules/activity-engine.mjs Web/modules/payroll-projection.mjs \
  Web/modules/roster-planning.mjs Web/modules/trip-projection.mjs \
  Web/tests/credit-hours-night.mjs Web/tests/trip-hourly-rate.mjs 2>/dev/null || true

if git diff --cached --quiet; then
  echo "NO_CHANGES_STAGED (Web may already match)"
else
  git commit -m "$(cat <<'EOF'
Realign Web with Prova- layover/roster/expiry fixes.

Bring Web to Prova- cursor/layover-hourly-rate-d4a7: hourly rate,
roster date dismiss, expiry share/print/rotate, credit-hours fixes.
EOF
)"
fi

# Refresh Capacitor native shells from Web if available.
if command -v npx >/dev/null 2>&1 && [[ -f "$ROOT/capacitor.config.json" ]]; then
  (cd "$ROOT" && npx cap copy ios && npx cap copy android) || echo "CAP_COPY_WARN"
fi

echo "AFTER branch=$(git branch --show-current) HEAD=$(git rev-parse HEAD)"
echo "VERSION=$(grep -oE '17\.0\.0-dev\.[0-9]+' "$WEB/index.html" | head -1)"
echo "REMOTE_PROVA=$(git remote get-url prova)"
echo "DONE"