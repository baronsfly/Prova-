#!/bin/zsh
set -eu
cd -- "${0:A:h}"
[[ "$(git rev-parse --show-toplevel)" == "$PWD" ]] || exit 1
git diff --cached --quiet || { echo "Indice già modificato. Controllare git diff --cached prima di procedere."; exit 1; }
[[ -f Common/index.html && -f Common/src/native.js && -f Common/modules/core-records.mjs ]] || exit 1
[[ -z "$(git ls-files -- Web)" ]] && { echo "Web già fuori indice. Nessuna modifica."; exit 0; }
# Never stage deleted Main files, private settings, reports, or checkpoints.
files=(Common scripts/build.mjs package.json package-lock.json .gitignore THIRD_PARTY.md quality tests playwright.config.mjs 'NexA Quality Control.command' 'NexA Single Build Git.command' Desktop/package.json Desktop/main.js Desktop/preload.js Desktop/desktop-entry.js Desktop/roster-portal.js IOS/App/App.xcodeproj/project.pbxproj Android/app/build.gradle)
git add --dry-run -- "${files[@]}" >/dev/null
git add -- "${files[@]}"
git rm -qr --cached -- Web
git diff --cached --quiet -- Main || exit 1
[[ -z "$(git ls-files -- Web)" && -n "$(git ls-files -- Common/index.html)" ]] || exit 1
echo "Common in indice. Web escluso. Nessun commit, nessun invio."
git diff --cached --shortstat
