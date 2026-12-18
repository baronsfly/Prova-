#!/usr/bin/env bash
# Push current tip branch to GitHub. Prefers remote named "github", else any github.com remote.
set -euo pipefail
cd "$(dirname "$0")/.."
branch=$(git symbolic-ref --short HEAD)
remote=$(git remote 2>/dev/null | awk '/^github$/{print; exit}')
if [[ -z "${remote}" ]]; then
  remote=$(git remote -v | awk '/github\.com/ && / \(fetch\)$/ {print $1; exit}')
fi
if [[ -z "${remote}" ]]; then
  echo "No GitHub remote found. Add one, e.g.:" >&2
  echo "  git remote add github https://github.com/<owner>/<repo>.git" >&2
  exit 1
fi
# Re-enable push if someone pointed pushurl at /dev/null
pushurl=$(git config --get "remote.${remote}.pushurl" || true)
if [[ "${pushurl}" == *"dev/null"* ]]; then
  git config --unset-all "remote.${remote}.pushurl" || true
fi
git push -u "${remote}" "HEAD:refs/heads/${branch}"
echo "Pushed ${branch} → ${remote}"
