#!/bin/zsh
# Pubblica solo la build Web nel branch main del repository GitHub Pages.
set -euo pipefail

project="${0:A:h}"
web="$project/Web"
repo="$project/.pilotlog-v9-web-publication"
expected_remote='https://github.com/baronsfly/Pilotlog-v9.git'
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"

finish() {
  local result=$?
  if (( result != 0 )); then
    print -u2 "\nPubblicazione NexA Web NON riuscita (errore $result). Leggi il messaggio qui sopra."
  fi
  print "\nPremi un tasto per chiudere questa finestra."
  read -k 1 '?'
}
trap finish EXIT

cd -- "$project"
[[ -f Common/index.html && -f scripts/build.mjs ]] || {
  print -u2 'Progetto develop non trovato.'
  exit 1
}
if [[ ! -d "$repo/.git" ]]; then
  [[ ! -e "$repo" ]] || { print -u2 'La cartella di pubblicazione esiste ma non è un repository Git.'; exit 1; }
  print 'Scarico la copia di Pilotlog-v9…'
  git clone --branch main --single-branch "$expected_remote" "$repo"
fi
[[ "$(git -C "$repo" remote get-url origin)" == "$expected_remote" ]] || {
  print -u2 'Il repository Web punta a un indirizzo inatteso.'
  exit 1
}
[[ "$(git -C "$repo" branch --show-current)" == main ]] || {
  print -u2 'La copia Web deve essere sul branch main.'
  exit 1
}
[[ -z "$(git -C "$repo" status --porcelain)" ]] || {
  print -u2 'La copia Web contiene modifiche locali. Risolverle prima di pubblicare.'
  exit 1
}
command -v node >/dev/null && command -v git >/dev/null && command -v rsync >/dev/null || {
  print -u2 'Servono node, git e rsync installati sul Mac.'
  exit 1
}

print 'Aggiorno la copia del repository Web…'
git -C "$repo" pull --ff-only origin main
pending=$(git -C "$repo" rev-list --count origin/main..HEAD)
if (( pending > 0 )); then
  [[ "$pending" == 1 ]] || {
    print -u2 'La copia Web ha più commit locali non inviati: pubblicazione fermata.'
    exit 1
  }
  print 'Invio il commit Web rimasto in attesa dal tentativo precedente…'
  git -C "$repo" push origin main
  print '\nPubblicazione NexA Web riuscita.'
  exit 0
fi
python3 - "$repo" <<'PY'
import json, pathlib, subprocess, sys
repo = pathlib.Path(sys.argv[1])
manifest = repo / 'nexa-build.json'
old = json.loads(manifest.read_text())['files'] if manifest.exists() else set()
tracked = subprocess.check_output(['git', '-C', str(repo), 'ls-files', '-z']).decode().split('\0')
for name in filter(None, tracked):
    config = name in {'CNAME', '.gitignore', '.nojekyll'} or name.startswith('.github/') or name.startswith(('README', 'LICENSE'))
    placeholder = (name == 'modules/.gid' or
                   (pathlib.PurePosixPath(name).name == '.gig' and name.startswith('vendor/')))
    initial_web = not manifest.exists() and name in {'index.html', 'manifest.webmanifest', 'native.js', 'nexa-apple-touch-icon-180.png', 'nexa-icon-192.png', 'nexa-icon-512.png', 'payslip-cloud.mjs', 'payslip-compare.mjs', 'payslips.mjs', 'pilotlog-16.12.css', 'pilotlog-16.12.js', 'sw-16.12.js'}
    if name not in old and name != 'nexa-build.json' and not config and not placeholder and not initial_web:
        raise SystemExit('File inatteso nel repository Web; pubblicazione fermata: ' + name)
PY

print 'Genero la build Web dal Common…'
node scripts/build.mjs web

# Il manifest appartiene al sistema di build esistente. Si copiano solo i file
# da esso elencati e il manifest stesso, mai il resto del progetto Universal.
python3 - "$web" <<'PY'
import json, pathlib, sys
web = pathlib.Path(sys.argv[1])
manifest = json.loads((web / 'nexa-build.json').read_text())['files']
actual = {p.relative_to(web).as_posix() for p in web.rglob('*') if p.is_file()}
if any(p.is_symlink() for p in web.rglob('*')):
    raise SystemExit('La build Web contiene un collegamento simbolico: pubblicazione fermata.')
if actual != set(manifest) | {'nexa-build.json'}:
    raise SystemExit('File estranei o mancanti nella build Web: pubblicazione fermata.')
allowed_root = {'.nojekyll', 'index.html', 'manifest.webmanifest',
                'native.js', 'nexa-build.json', 'nexa-wordmark.png',
                'nexa-icon-192.png', 'nexa-icon-512.png',
                'nexa-apple-touch-icon-180.png', 'nexa-splash-phone.svg',
                'nexa-splash-ipad.svg', 'pilotlog-16.12.js',
                'pilotlog-16.12.css', 'sw-16.12.js', 'payslips.mjs',
                'payslip-cloud.mjs', 'payslip-compare.mjs', 'document-pdf.mjs'}
for name in actual:
    parts = pathlib.PurePosixPath(name).parts
    if any(token in name.lower() for token in ('credential', 'secret', 'password', 'private', '.env', '.sqlite', '.db', '.pem', '.p12', '.key')):
        raise SystemExit('File riservato nella build Web: ' + name)
    if len(parts) == 1 and name in allowed_root:
        continue
    if len(parts) == 2 and parts[0] == 'modules' and parts[1].endswith('.mjs'):
        continue
    if parts[0] == 'vendor' and len(parts) >= 3 and parts[1] in {'licenses', 'ocr', 'pdfjs'} and not any(p.startswith('.') for p in parts[2:]):
        continue
    raise SystemExit('File fuori dalla build Web prevista: ' + name)
PY

print 'Sostituisco i file Web e rimuovo quelli obsoleti…'
rsync -a --delete \
  --exclude='/.git/' \
  --filter='P /.github/***' \
  --filter='P /CNAME' \
  --filter='P /.gitignore' \
  --filter='P /README*' \
  --filter='P /LICENSE*' \
  "$web/" "$repo/"

git -C "$repo" add -A
if git -C "$repo" diff --cached --quiet; then
  print 'Il sito è già aggiornato: nessun nuovo commit necessario.'
  exit 0
fi

print 'Creo un solo commit e invio la build a GitHub…'
git -C "$repo" commit -m "Publish NexA Web $(date '+%Y-%m-%d %H:%M')"
git -C "$repo" push origin main
print '\nPubblicazione NexA Web riuscita.'
