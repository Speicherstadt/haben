#!/usr/bin/env bash
# Start des Datenbank-Containers von Haben: hebt einen Datenbestand einer älteren PostgreSQL-Version
# mit pg_upgrade auf die Version des Images und startet dann wie das offizielle postgres-Image.
#
# Wo die Daten liegen:
# - Volume unter /var/lib/postgresql/data (compose.yml und Quadlet von Haben): je Version
#   <Version>/docker im Volume. Mit postgres:16 lagen die Daten direkt im Volume; das erste Upgrade
#   räumt sie nach 16/docker.
# - Volume unter /var/lib/postgresql (Vorgabe des postgres-Images ab 18): je Version <Version>/docker.
#
# Der alte Bestand bleibt unverändert erhalten (pg_upgrade --copy) und liegt danach in
# <alte Version>/docker. Schlägt das Upgrade fehl, bleibt alles, wie es war: Das alte Image (etwa
# postgres:16) startet mit demselben Volume wie vorher.
#
# Der neue Bestand entsteht in <Version>/unfertig und heißt erst docker, wenn er vollständig ist. Endet der Container
# vorher, beginnt der nächste Start von vorn.
set -Eeuo pipefail

log() { echo "haben-db: $*" >&2; }

# Nur beim Start des Servers, nicht bei `docker run … haben-db psql` und Ähnlichem
if [ "${1:-postgres}" != postgres ] && [ "${1:0:1}" != - ]; then
  exec docker-entrypoint.sh "$@"
fi

if grep -q ' /var/lib/postgresql/data ' /proc/self/mountinfo; then
  base=/var/lib/postgresql/data
else
  base=/var/lib/postgresql
fi
# Das äußere Volume darf bei verlorener Konfiguration nie als leere, unverschlüsselte Datenbank starten.
case "${HABEN_DB_LOCK:-false}" in
  true)
    ulimit -c 0
    flock --no-fork --nonblock "$base" bun /opt/haben-db/sperre.ts "$base"
    base="$base/.haben-luks/daten"
    if ! mountpoint -q "$base"; then
      log "Verschlüsseltes Datenverzeichnis fehlt."
      exit 1
    fi
    ;;
  false)
    if [ -e "$base/.haben-luks" ] || [ -L "$base/.haben-luks" ]; then
      log "Verschlüsseltes Volume braucht HABEN_DB_LOCK=true."
      exit 1
    fi
    ;;
  *) log "HABEN_DB_LOCK muss true oder false sein."; exit 1 ;;
esac
export PGDATA="$base/$PG_MAJOR/docker"

# Neuester Bestand einer Version vor $1: direkt im Volume (alte Anordnung) oder in <Version>/docker
find_old() {
  local d v best="" best_v=0
  for d in "$base" "$base"/*/docker; do
    [ -s "$d/PG_VERSION" ] || continue
    v="$(cat "$d/PG_VERSION")"
    [[ "$v" =~ ^[0-9]+$ ]] || continue
    if [ "$v" -lt "$1" ] && [ "$v" -gt "$best_v" ]; then
      best="$d"
      best_v="$v"
    fi
  done
  [ -n "$best" ] && echo "$best_v $best"
}

# Alles im Volume liest, schreibt und löscht postgres. Dort können Links liegen, root folgte ihnen hinaus.
as_pg() { gosu postgres "$@"; }

upgrade() {
  local old_v="$1" old="$2"
  local oldbin="/usr/lib/postgresql/$old_v/bin" newbin="/usr/lib/postgresql/$PG_MAJOR/bin"
  local su="${POSTGRES_USER:-postgres}"
  if [ ! -x "$oldbin/pg_ctl" ]; then
    log "In $old liegt eine Datenbank von PostgreSQL $old_v; dieses Image aktualisiert erst ab $(ls /usr/lib/postgresql | sort -n | head -n 1)."
    log "Bitte zuerst über ein älteres Image von haben-db gehen oder aus dem Backup wiederherstellen."
    exit 1
  fi
  log "Aktualisiere die Datenbank von PostgreSQL $old_v ($old) auf $PG_MAJOR ($PGDATA) …"
  local new="$base/$PG_MAJOR" output
  local partial="$new/unfertig"
  # Ein abgebrochener früherer Versuch kommt zuerst weg: Hat er das Volume gefüllt, startet der alte Server nicht.
  # Darf postgres den Ordner der Version noch nicht betreten, folgt das unten nach dem chown.
  as_pg rm -rf "$partial" 2> /dev/null || true

  local work
  work="$(mktemp -d)"
  chown postgres:postgres "$work"

  # Alten Server einmal kurz starten: holt einen nicht sauber beendeten Lauf nach (pg_upgrade braucht
  # einen sauber heruntergefahrenen Bestand) und liefert Kodierung und Locale für den neuen Cluster.
  # Nur über einen Socket im Arbeitsverzeichnis erreichbar, nicht über das Netz.
  as_pg "$oldbin/pg_ctl" -D "$old" -w -l "$work/alt.log" \
    -o "-c listen_addresses='' -c unix_socket_directories='$work'" start > /dev/null \
    || { as_pg cat "$work/alt.log" >&2; log "Der Server von PostgreSQL $old_v startet nicht; nichts geändert."; exit 1; }
  local locale_col="daticulocale"
  [ "$old_v" -lt 17 ] || locale_col="datlocale"
  local info
  info="$(as_pg "$oldbin/psql" -X -A -t -F '|' -h "$work" -U "$su" -d template1 -c \
    "SELECT pg_encoding_to_char(encoding), datcollate, datctype, datlocprovider, coalesce($locale_col, '')
       FROM pg_database WHERE datname = 'template0'")" \
    || { as_pg "$oldbin/pg_ctl" -D "$old" -w -m fast stop > /dev/null; log "Abfrage am alten Server fehlgeschlagen; nichts geändert."; exit 1; }
  as_pg "$oldbin/pg_ctl" -D "$old" -w -m fast stop > /dev/null
  local enc collate ctype provider loc
  IFS='|' read -r enc collate ctype provider loc <<< "$info"

  local args=(--username="$su" --encoding="$enc" --lc-collate="$collate" --lc-ctype="$ctype")
  case "$provider" in
    i) args+=(--locale-provider=icu --icu-locale="$loc") ;;
    b) args+=(--locale-provider=builtin --builtin-locale="$loc") ;;
  esac
  # Prüfsummen wie im alten Bestand; postgres:16 legte ohne an, initdb ab 18 legt mit an
  if as_pg "$oldbin/pg_controldata" "$old" | grep -q '^Data page checksum version: *0$'; then
    args+=(--no-data-checksums)
  fi

  # Den Ordner der Version legt root an, weil das Volume selbst root gehören kann.
  [ -d "$new" ] || mkdir "$new"
  chown -h postgres:postgres "$new"
  discard_new() { as_pg rm -rf "$partial"; rmdir "$new" 2> /dev/null || true; }
  # In $PGDATA liegt hier höchstens ein Rest ohne PG_VERSION
  if ! as_pg rm -rf "$partial" "$PGDATA" || ! as_pg mkdir -m 700 "$partial"; then
    log "$partial lässt sich nicht anlegen; der alte Bestand ist unverändert."
    exit 1
  fi
  if ! output="$(as_pg "$newbin/initdb" -D "$partial" "${args[@]}")"; then
    echo "$output" >&2
    discard_new
    log "initdb fehlgeschlagen; der alte Bestand ist unverändert."
    exit 1
  fi

  if ! (cd "$work" && as_pg "$newbin/pg_upgrade" --copy \
      --old-bindir="$oldbin" --new-bindir="$newbin" \
      --old-datadir="$old" --new-datadir="$partial" \
      --username="$su" --socketdir="$work"); then
    # Die Protokolle legt pg_upgrade im neuen Cluster ab
    as_pg find "$partial" -path '*pg_upgrade_output.d*' -name '*.log' -exec tail -n 30 {} + >&2 2> /dev/null || true
    # Das Ende eines Protokolls ist oft nur der fehlgeschlagene Befehl; die Ursache steht davor
    as_pg find "$partial" -path '*pg_upgrade_output.d*' -name '*.log' -exec grep -h -E '(error|ERROR|FATAL):' {} + >&2 2> /dev/null || true
    discard_new
    log "pg_upgrade fehlgeschlagen; der alte Bestand in $old ist unverändert."
    log "Zurück geht es mit dem bisherigen Image (etwa postgres:$old_v) und demselben Volume."
    exit 1
  fi

  # Zugriffsregeln und ALTER SYSTEM des alten Bestands übernehmen; postgresql.conf ist die neue.
  local f
  for f in pg_hba.conf pg_ident.conf postgresql.auto.conf; do
    if [ -f "$old/$f" ] && as_pg test -r "$old/$f"; then
      as_pg install -m 600 "$old/$f" "$partial/$f"
    elif [ -e "$old/$f" ]; then
      log "$f im alten Bestand ist für postgres nicht lesbar und wird nicht übernommen."
    fi
  done
  # Der Inhalt muss vor dem Namen auf der Platte sein und der Name, bevor jemand bucht: Nach einem Stromausfall hieße der
  # Bestand sonst wieder unfertig, und der nächste Start löschte ihn.
  as_pg sync -f "$partial"
  as_pg mv -T "$partial" "$PGDATA"
  as_pg sync "$new"
  as_pg rm -rf "$work" || log "$work bleibt liegen."
}

# Der neue Bestand ist fertig, ein Fehler hier hält den Start nicht auf.
finish() {
  local old_v="$1" old="$2"
  # Alte Anordnung: den alten Bestand aus der Wurzel des Volumes nach <alte Version>/docker räumen, damit er neben dem
  # neuen liegt statt um ihn herum. Ordner anderer Versionen bleiben stehen, ebenso fremde wie lost+found: Sie
  # gehören nicht postgres, und im neuen Bestand gibt es sie nicht.
  # PG_VERSION zuletzt und nur, wenn alles andere umgezogen ist: Solange es hier liegt, macht der nächste Start weiter.
  if [ "$old" = "$base" ]; then
    local dest="$base/$old_v/docker" e rest=0
    if ! as_pg mkdir -p "$dest" || ! as_pg test -w "$dest" || [ -e "$dest/PG_VERSION" ]; then
      log "Der alte Bestand lässt sich nicht nach $dest verschieben und bleibt in $old."
      return
    fi
    for e in "$old"/* "$old"/.[!.]*; do
      [ -e "$e" ] || [ -L "$e" ] || continue
      case "${e##*/}" in [1-9][0-9] | PG_VERSION) continue ;; esac
      if [ -d "$e" ] && [ ! -L "$e" ] && [ ! -e "$PGDATA/${e##*/}" ] && [ "$(stat -c %U "$e")" != postgres ]; then continue; fi
      as_pg mv "$e" "$dest/" || { log "$e bleibt liegen."; rest=1; }
    done
    as_pg chmod 700 "$dest" || log "Die Rechte von $dest lassen sich nicht auf 700 setzen."
    if [ "$rest" = 1 ] || ! as_pg mv "$old/PG_VERSION" "$dest/"; then
      log "Upgrade auf PostgreSQL $PG_MAJOR fertig, der alte Bestand ist aber erst zum Teil nach $dest verschoben."
      log "Der nächste Start macht weiter. Was im Weg ist, steht in den Meldungen darüber."
      return
    fi
    old="$dest"
  fi
  log "Upgrade auf PostgreSQL $PG_MAJOR fertig. Der alte Bestand liegt unverändert in $old;"
  log "läuft Haben einwandfrei, kann er weg: rm -rf $(dirname "$old") im Container"
  log "(siehe docs/installation-updates.md, Abschnitt PostgreSQL-Update)."
}

# Frühere Fassungen bauten den neuen Bestand gleich in <Version>/docker auf, nach einem Abbruch galt er als fertig. Meldet,
# ob der Bestand $2 der Version $1 so einer ist. Erkennbar an den Protokollen, die pg_upgrade erst nach Erfolg löscht
# (https://www.postgresql.org/docs/current/pgupgrade.html, --retain), oder daran, dass eigene Datenbanken ganz fehlen; ihre
# Nummern beginnen bei 16384 (FirstNormalObjectId in src/include/access/transam.h).
warn_partial() {
  local v="$1" older own='/base/[1-9][0-9][0-9][0-9][0-9]*'
  # Ist der nächstältere Bestand selbst halb, fehlen die Datenbanken in beiden; dann zählt einer davor.
  while older="$(find_old "$v")"; do
    v="${older%% *}" older="${older#* }"
    if [ -e "$2/pg_upgrade_output.d" ] || { compgen -G "$older$own" && ! compgen -G "$2$own"; } > /dev/null; then
      log "In $2 liegt vermutlich der Rest eines abgebrochenen Upgrades, es können Daten fehlen."
      log "Der alte Bestand liegt in $older. Was zu tun ist: docs/installation-updates.md, Abschnitt PostgreSQL-Update."
      return
    fi
  done
  return 1
}

if [ "$(id -u)" = 0 ] && found="$(find_old "$PG_MAJOR")"; then
  old_v="${found%% *}" old="${found#* }"
  if [ -s "$PGDATA/PG_VERSION" ]; then
    # In einem halben Bestand kann inzwischen gebucht sein, deshalb nur der Hinweis
    if ! warn_partial "$PG_MAJOR" "$PGDATA" && [ "$old" = "$base" ]; then finish "$old_v" "$old"; fi
  else
    if warn_partial "$old_v" "$old"; then
      log "Das Upgrade auf PostgreSQL $PG_MAJOR beginnt erst danach; nichts geändert."
      exit 1
    fi
    upgrade "$old_v" "$old"
    finish "$old_v" "$old"
  fi
fi

exec docker-entrypoint.sh "$@"
