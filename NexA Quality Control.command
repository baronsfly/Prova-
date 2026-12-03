#!/bin/zsh
cd -- "${0:A:h}" || exit 1

log=$(mktemp -t nexa-quality) || exit 1
trap 'rm -f -- "$log"' EXIT
npm run quality | tee "$log"
codes=("${pipestatus[@]}")

# The runner prints its own report directory after writing the report.
summary=$(tail -n 1 "$log")
directory=${summary#* }
case "${summary%% *}" in
  PASS|WARNING|FAIL)
    report="$directory/index.html"
    if [[ "${directory:h}" == "$PWD/QualityReports" && -f "$report" ]]; then
      print -r -- "Report: $report"
      if ! open "$report" && ! open -a Safari "$report" && ! open -a 'Google Chrome' "$report"; then
        print -ru2 -- "Apertura automatica non riuscita. Apri questo file dal Finder:"
        print -ru2 -- "$report"
        [[ -t 0 ]] && read -r '?Premi Invio per chiudere.'
      fi
      exit "${codes[1]}"
    fi
    ;;
esac
print -ru2 -- "Nessun report disponibile per questa esecuzione."
exit 1
