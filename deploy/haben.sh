#!/bin/sh
# Befehle für Betreiber im Image, etwa: docker compose exec app haben status --json
# (Quelle: apps/web/src/server/modules/betrieb/cli.ts, gebündelt von scripts/container/laufzeit.ts)
# status und export sind eigene Skripte, weil das Modul betrieb Rechnungen, Fristen und Jahresarchive nicht kennt
case "${1:-} ${2:-}" in
  "status "* | "--json status") exec bun /app/apps/web/src/server/modules/instanzstatus/status-cli.ts "$@" ;;
  "export "*)
    shift
    exec bun /app/apps/web/src/server/modules/archiv/vollexport-cli.ts "$@"
    ;;
esac
exec bun /app/apps/web/.output/haben-cli.js "$@"
