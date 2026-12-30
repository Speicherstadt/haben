#!/usr/bin/env bash
# Upgrade eines älteren Bestands durch haben-db, in beiden Anordnungen des Volumes. Der Bestand gehört postgres und enthält
# Links auf Pfade außerhalb. Der Start als root darf darüber weder lesen noch schreiben noch löschen.
# tests/db-upgrade.sh <lokales Image> [<Fall> …] mit einem frisch aus deploy/db gebauten Image. Braucht nur Docker.
set -euo pipefail
image=${1:?Name des Testimages fehlt}
probe="haben-db-upgrade-$$"
neu=$(docker run --rm --entrypoint printenv "$image" PG_MAJOR)
# versioniert: Bestand in <Version>/docker, das Volume gehört root, dazu der Rest eines abgebrochenen Upgrades in
# einem Ordner, den nur root betreten darf.
# wurzel: direkt im Volume wie mit postgres:16, dazu zwei Ordner, die root gehören. Ohne eigene Datenbank, das ist kein halber Bestand.
# verweis: wie wurzel, dazu ein Link mit dem Namen des Ordners, in den der alte Bestand umzieht.
# ziel: Bestand in <Version>/docker, dazu ein Link mit dem Namen des Ordners für den neuen Bestand.
# umzug: wie verweis, der Link zeigt aber auf einen Ordner, in dem es den Unterordner schon gibt.
# vorhanden: wie wurzel, der Ordner für den alten Bestand ist schon da, gehört root und ist für alle schreibbar.
# fehlschlag: Bestand in <Version>/docker, das Volume gehört root und hat noch keinen Ordner der neuen Version. Eine Spalte,
# die pg_upgrade ablehnt, lässt den ersten Start scheitern; danach startet der alte Bestand, und der zweite Start hebt ihn an.
# abbruch-…: Der Container endet mitten im Upgrade, der zweite Start muss alles fertig machen. leer: der neue Bestand hat noch
# keine Datenbank, schema: noch keine Daten, einstellungen: noch nicht alle Einstellungen, umzug: wie wurzel, beim Verschieben,
# voll: wie leer, der halbe neue Bestand füllt dabei das Volume.
# umzug-fehler, umzug-version: wie wurzel, beim Verschieben scheitert einmal pg_wal, das hier root gehört, oder PG_VERSION. Der
# nächste Start holt es nach.
# doppelt: wie wurzel, im Ordner für den alten Bestand liegt aber schon einer. Beide bleiben, wo sie sind.
# halb: wie wurzel, daneben liegt schon ein halber neuer Bestand von einem früheren haben-db. Der Start meldet ihn nur.
# Beiseitegeschoben wie in der Doku, gelingt das Upgrade aus dem alten, und er bleibt liegen.
# kette: wie halb, der neue Bestand stammt aber aus einem halben einer Version dazwischen. Liegt der neue beiseite, hält der Start
# an, bis auch der dazwischen beiseite liegt.
faelle=("${@:2}")
[ $# -gt 1 ] || faelle=(versioniert wurzel verweis umzug umzug-fehler umzug-version vorhanden doppelt ziel fehlschlag
  abbruch-initdb abbruch-leer abbruch-schema abbruch-einstellungen abbruch-umzug abbruch-voll halb kette)
labor=$(mktemp -d)
mkdir -p "$labor/fremd/docker"
echo unverändert | tee "$labor/fremd/protokoll" > "$labor/fremd/docker/datei"
chmod 755 "$labor/fremd" "$labor/fremd/docker"
chmod 600 "$labor/fremd/protokoll"
# Steht im Container vor den Programmen des Upgrades und hält sie beim ersten Start an der Stelle an, die der Fall nennt.
cat > "$labor/halt" << 'SH'
#!/bin/bash
halt() { touch /tmp/angehalten; sleep infinity; }
if [ "$1" != -V ] && [ ! -e /tmp/angehalten ]; then
  case "$FALL ${0##*/} $*" in
    "abbruch-initdb initdb "*) "$0.echt" "$@" & until [ -s "$2/PG_VERSION" ]; do :; done; kill -STOP $!; halt ;;
    "abbruch-leer pg_upgrade "* | "abbruch-voll pg_upgrade "*) halt ;;
    "abbruch-schema pg_restore "*_dump_?????.custom*) "$0.echt" "$@"; halt ;;
    "abbruch-einstellungen install "*/postgresql.auto.conf) halt ;;
    "abbruch-umzug mv "*/pg_wal" "*) halt ;;
    "umzug-fehler mv "*/pg_wal" "* | "umzug-version mv "*/PG_VERSION" "*) touch /tmp/angehalten; exit 1 ;;
  esac
fi
exec "$0.echt" "$@"
SH
chmod 755 "$labor/halt"
aufraeumen() {
  rm -r "$labor"
  docker rm -fv "${faelle[@]/#/$probe-}" "$probe-halter" > /dev/null 2>&1 || true
  docker volume rm -f "${faelle[@]/#/$probe-}" > /dev/null
}
trap aufraeumen EXIT

bestand_anlegen() {
  if [ "$1" = abbruch-voll ]; then
    # Kleines Volume im Arbeitsspeicher. Es besteht nur, solange ein Container es eingehängt hat.
    docker volume create --opt type=tmpfs --opt device=tmpfs --opt o=size=400m "$probe-$1" > /dev/null
    docker run -d --name "$probe-halter" -v "$probe-$1:/daten" --entrypoint sleep "$image" infinity > /dev/null
  fi
  docker run --rm -i -v "$probe-$1:/daten" --entrypoint bash "$image" -s "$1" << 'SH'
set -euo pipefail
version=$(ls /usr/lib/postgresql | sort -n | head -n 1)
bestand=/daten
case "$1" in versioniert | ziel | fehlschlag | abbruch-[!u]*) bestand=/daten/$version/docker ;; esac
mkdir -p "$bestand"
chown postgres:postgres "$bestand"
case "$1" in versioniert | fehlschlag | abbruch-[!u]*) ;; *) chown postgres:postgres /daten ;; esac
cd "$bestand"
gosu postgres "/usr/lib/postgresql/$version/bin/initdb" --no-sync -D . -U haben > /dev/null
gosu postgres bash -euc '
  echo "max_connections = 77" >> postgresql.auto.conf
  mv pg_hba.conf eigene.conf; echo "# eigene Regel" >> eigene.conf; ln -s eigene.conf pg_hba.conf
  ln -sf /etc/shadow pg_ident.conf'
server() { gosu postgres "/usr/lib/postgresql/$version/bin/pg_ctl" -D . -w -o "-c listen_addresses='' -c unix_socket_directories=/tmp" "$1" > /dev/null; }
case "$1" in halb | kette | abbruch-*)
  server start
  createdb -h /tmp -U haben haben
  psql -h /tmp -U haben -qc "CREATE TABLE probe AS SELECT generate_series(1, 1000) AS x"
  server stop ;;
esac
case "$1" in
  versioniert)
    mkdir -p "/daten/$PG_MAJOR/"{docker,unfertig}/rest
    chown -R postgres:postgres "/daten/$PG_MAJOR"
    chown root:root "/daten/$PG_MAJOR"
    chmod 700 "/daten/$PG_MAJOR"
    # Läuft als postgres, während der alte Server für das Upgrade kurz startet.
    gosu postgres tee -a postgresql.auto.conf > /dev/null << 'CONF'
archive_mode = on
archive_command = 'for d in /tmp/tmp.*/; do ln -sf /opt/fremd/protokoll "$d/initdb.log"; mkdir -p "$d/fest/x"; chmod 500 "$d/fest"; done; true'
CONF
    ;;
  wurzel) mkdir -m 700 lost+found sicherung ;;
  umzug-fehler) chown root:root pg_wal; chmod 777 pg_wal ;;
  verweis) gosu postgres ln -s /opt/haben-db "$version" ;;
  vorhanden) mkdir -p "$version/docker"; chmod 777 "$version" "$version/docker" ;;
  doppelt) gosu postgres bash -c 'mkdir -p "$0/docker" && cp PG_VERSION "$0/docker/" && echo eigener > "$0/docker/postgresql.conf"' "$version" ;;
  umzug) gosu postgres ln -s /opt/fremd "$version" ;;
  ziel) gosu postgres ln -s /opt/fremd "/daten/$PG_MAJOR" ;;
  halb | kette)
    halbe=("$PG_MAJOR")
    [ "$1" = halb ] || halbe+=($((PG_MAJOR - 1)))
    for v in "${halbe[@]}"; do
      install -d -o postgres -g postgres "/daten/$v"
      gosu postgres "/usr/lib/postgresql/$v/bin/initdb" --no-sync -D "/daten/$v/docker" -U haben > /dev/null
    done ;;
  fehlschlag)
    server start
    psql -h /tmp -U haben -d postgres -qc "CREATE TABLE probe AS SELECT 'vorher' AS x, 'now'::regproc AS y"
    server stop
    # Läuft als postgres neben dem Upgrade weiter und legt einen Link zwischen die Protokolle von pg_upgrade.
    gosu postgres tee -a postgresql.auto.conf > /dev/null << CONF
archive_mode = on
archive_command = 'mkdir /tmp/schleife && setsid sh -c "until ln -s /etc/shadow /var/lib/postgresql/data/$PG_MAJOR/unfertig/pg_upgrade_output.d/x.log; do sleep 0.01; done" > /dev/null 2>&1 & true'
CONF
    ;;
esac
SH
}
fremd_liste() { docker cp -q "$probe-$1:/opt/fremd" - | tar --numeric-owner -tvf -; }
starten() {
  docker create --name "$probe-$1" -v "$probe-$1:/var/lib/postgresql/data" -e POSTGRES_USER=haben -e POSTGRES_PASSWORD=probe -e FALL="$1" \
    --entrypoint bash "$image" -c '
      case "$FALL" in abbruch-* | umzug-fehler | umzug-version)
        cp -n /usr/bin/mv /usr/bin/install /usr/local/sbin/
        for p in "/usr/lib/postgresql/$PG_MAJOR/bin/"{initdb,pg_upgrade,pg_restore} /usr/local/sbin/{mv,install}; do
          [ -e "$p.echt" ] || { /usr/bin/mv "$p" "$p.echt" && ln -s /opt/halt "$p"; }
        done ;;
      esac
      exec haben-db-entrypoint postgres' > /dev/null
  docker cp -q "$labor/fremd" "$probe-$1:/opt/fremd"
  docker cp -q "$labor/halt" "$probe-$1:/opt/halt"
  fremd_liste "$1" > "$labor/$1"
  docker start "$probe-$1" > /dev/null
  case "$1" in abbruch-*) abbrechen "$1" ;; esac
  warten "$1"
}
abbrechen() {
  for _ in {1..400}; do
    if docker exec "$probe-$1" test -e /tmp/angehalten 2> /dev/null; then
      [ "$1" != abbruch-voll ] || docker exec -u postgres "$probe-$1" sh -c "cat /dev/zero > /var/lib/postgresql/data/$neu/unfertig/fuellung" 2> /dev/null || true
      docker kill "$probe-$1" > /dev/null
      docker start "$probe-$1" > /dev/null
      return
    fi
    sleep 0.2
  done
}
warten() {
  for _ in {1..240}; do
    if docker exec "$probe-$1" pg_isready -q -h 127.0.0.1 -U haben 2> /dev/null; then return; fi
    if [ "$(docker inspect -f '{{.State.Running}}' "$probe-$1")" != true ]; then return; fi
    sleep 0.5
  done
}
# Der Weg aus docs/installation-updates.md, Abschnitt PostgreSQL-Update
beiseite() {
  docker stop "$probe-$1" > /dev/null
  docker run --rm -v "$probe-$1:/var/lib/postgresql/data" "$image" mv "/var/lib/postgresql/data/$2/docker" "/var/lib/postgresql/data/$2/halb"
  docker start "$probe-$1" > /dev/null
  warten "$1"
  if ! docker run --rm -v "$probe-$1:/daten" --entrypoint test "$image" -s "/daten/$2/halb/PG_VERSION"; then echo "Der beiseitegeschobene Bestand liegt nicht mehr in $2/halb."; return 1; fi
}
pruefen() {
  if ! docker cp -q "$probe-$1:/opt/fremd/docker/datei" - > /dev/null; then echo "Das Upgrade hat außerhalb des Volumes gelöscht."; return 1; fi
  if [ "$(fremd_liste "$1")" != "$(cat "$labor/$1")" ]; then echo "Das Upgrade hat Besitzer oder Rechte außerhalb des Volumes geändert."; return 1; fi
  # Der neue Bestand hat hier keinen Platz im Volume. Das Upgrade endet, der alte Bestand bleibt.
  if [ "$1" = ziel ]; then
    docker run --rm -v "$probe-$1:/daten" --entrypoint bash "$image" -c 'test -s "/daten/$(ls /usr/lib/postgresql | sort -n | head -n 1)/docker/PG_VERSION"'
    return
  fi
  if [ "$1" = fehlschlag ]; then
    if ! docker logs "$probe-$1" 2>&1 | grep 'pg_upgrade fehlgeschlagen' > /dev/null; then echo "Das Upgrade ist nicht bis pg_upgrade gekommen."; return 1; fi
    if docker logs "$probe-$1" 2>&1 | grep '^root:' > /dev/null; then echo "Eine Datei, die nur root lesen darf, steht im Log."; return 1; fi
    docker run --rm -i -v "$probe-$1:/daten" --entrypoint bash "$image" << 'SH' || return 1
set -euo pipefail
version=$(ls /usr/lib/postgresql | sort -n | head -n 1)
if [ -e "/daten/$PG_MAJOR" ]; then echo "Der halbe neue Bestand liegt noch im Volume."; exit 1; fi
gosu postgres "/usr/lib/postgresql/$version/bin/pg_ctl" -D "/daten/$version/docker" -w -o "-c listen_addresses='' -c unix_socket_directories=/tmp" start > /dev/null
psql -h /tmp -U haben -d postgres -qc "ALTER TABLE probe DROP COLUMN y"
gosu postgres "/usr/lib/postgresql/$version/bin/pg_ctl" -D "/daten/$version/docker" -w stop > /dev/null
SH
    docker start "$probe-$1" > /dev/null
    warten "$1"
    if [ "$(docker exec "$probe-$1" psql -h 127.0.0.1 -U haben -d postgres -Atc 'SELECT x FROM probe')" != vorher ]; then echo "Nach dem Fehlschlag gelingt das Upgrade nicht mehr."; return 1; fi
  fi
  if [ "$1" = halb ]; then
    # Ohne eigene Datenbank, dann nur noch mit den Protokollen eines abgebrochenen pg_upgrade, dann ohne beides
    if ! docker exec "$probe-$1" test -s /var/lib/postgresql/data/PG_VERSION; then echo "Neben dem halben Bestand ist der alte umgezogen."; return 1; fi
    docker exec "$probe-$1" createdb -h 127.0.0.1 -U haben haben
    docker exec -u postgres "$probe-$1" mkdir "/var/lib/postgresql/data/$neu/docker/pg_upgrade_output.d"
    for meldungen in 2 2; do
      docker restart "$probe-$1" > /dev/null
      warten "$1"
      if [ "$(docker logs "$probe-$1" 2>&1 | grep -c 'abgebrochenen Upgrades')" != "$meldungen" ]; then echo "Der halbe Bestand ist nicht so oft gemeldet wie erwartet."; return 1; fi
      docker exec -u postgres "$probe-$1" rm -rf "/var/lib/postgresql/data/$neu/docker/pg_upgrade_output.d"
    done
    beiseite "$1" "$neu" || return 1
  fi
  if [ "$1" = kette ]; then
    if ! docker logs "$probe-$1" 2>&1 | grep "data/$neu/docker .* abgebrochenen Upgrades" > /dev/null; then echo "Der Bestand aus dem halben ist nicht gemeldet."; return 1; fi
    beiseite "$1" "$neu" || return 1
    if ! docker logs "$probe-$1" 2>&1 | grep "data/$((neu - 1))/docker .* abgebrochenen Upgrades" > /dev/null; then echo "Der halbe Bestand ist nicht gemeldet."; return 1; fi
    if ! docker run --rm -v "$probe-$1:/daten" --entrypoint test "$image" -s /daten/PG_VERSION -a ! -e "/daten/$neu/docker"; then echo "Trotz des halben Bestands hat das Upgrade begonnen."; return 1; fi
    beiseite "$1" "$((neu - 1))" || return 1
  fi
  if [ "$1" = wurzel ]; then
    docker restart "$probe-$1" > /dev/null
    warten "$1"
    if docker logs "$probe-$1" 2>&1 | grep 'abgebrochenen Upgrades' > /dev/null; then echo "Ein gesunder Bestand ohne eigene Datenbank gilt als halb."; return 1; fi
  fi
  if [ "$1" = umzug-fehler ] || [ "$1" = umzug-version ]; then
    if ! docker exec "$probe-$1" pg_isready -q -h 127.0.0.1 -U haben; then echo "Nach dem gescheiterten Verschieben läuft die neue Datenbank nicht."; return 1; fi
    if docker logs "$probe-$1" 2>&1 | grep 'liegt unverändert in' > /dev/null; then echo "Der alte Bestand ist unvollständig verschoben und gilt trotzdem als unverändert."; return 1; fi
    docker restart "$probe-$1" > /dev/null
    warten "$1"
    if ! docker logs "$probe-$1" 2>&1 | grep 'liegt unverändert in' > /dev/null; then echo "Der zweite Start hat das Verschieben nicht beendet."; return 1; fi
  fi
  docker exec -i "$probe-$1" bash -s "$1" << 'SH'
version=$(ls /usr/lib/postgresql | sort -n | head -n 1)
fehler=0
melde() { echo "$1"; fehler=1; }
cd "/var/lib/postgresql/data/$PG_MAJOR/docker" || exit 1
[ "$(ls -A -I halb ..)" = docker ] || melde "Neben dem neuen Bestand liegen Reste des Upgrades."
case "$1" in abbruch-* | umzug-fehler | umzug-version) [ -e /tmp/angehalten ] || melde "Das Upgrade ist nicht bis zum Abbruch gekommen." ;; esac
case "$1" in halb | kette | abbruch-*)
  [ "$(psql -h 127.0.0.1 -U haben -d haben -Atc 'SELECT count(*) FROM probe' 2>&1)" = 1000 ] || melde "Nach dem Abbruch fehlen Daten." ;;
esac
if grep -q '^root:' pg_ident.conf; then melde "Eine Datei, die nur root lesen darf, liegt im neuen Bestand."; fi
if [ "$(stat -c %U /opt/haben-db)" != root ] || [ -e /opt/haben-db/docker ] || [ "$(cat /opt/fremd/protokoll)" != unverändert ]; then melde "Das Upgrade hat Pfade außerhalb des Volumes geändert."; fi
grep -q 'eigene Regel' pg_hba.conf || melde "pg_hba.conf ist nicht übernommen."
[ "$(stat -c '%U %a %F' pg_hba.conf postgresql.auto.conf | sort -u)" = "postgres 600 regular file" ] || melde "Rechte der übernommenen Dateien stimmen nicht."
[ "$(psql -h 127.0.0.1 -U haben -d postgres -Atc 'show max_connections')" = 77 ] || melde "Einstellungen aus ALTER SYSTEM sind nicht übernommen."
case "$1" in verweis | umzug | vorhanden) ;;
doppelt) [ "$(cat "../../$version/docker/postgresql.conf")" = eigener ] && [ -s ../../PG_VERSION ] && [ -d ../../base ] || melde "Zwei alte Bestände sind vermischt." ;;
*)
  [ "$(stat -c '%U %a' "../../$version/docker")" = "postgres 700" ] || melde "Der alte Bestand liegt nicht in $version/docker."
  [ -s "../../$version/docker/PG_VERSION" ] && [ -d "../../$version/docker/base" ] && [ -d "../../$version/docker/pg_wal" ] \
    && [ ! -e ../../PG_VERSION ] && [ ! -e ../../base ] && [ ! -e ../../pg_wal ] \
    || melde "Der alte Bestand ist unvollständig verschoben." ;;
esac
if [ "$1" = wurzel ]; then
  [ -d ../../lost+found ] && [ -d ../../sicherung ] || melde "Ein Ordner von root ist verschoben."
  [ "$(readlink "../../$version/docker/pg_hba.conf")" = eigene.conf ] || melde "Ein Link aus dem alten Bestand ist nicht mit umgezogen."
  if compgen -G "/tmp/tmp.*" > /dev/null; then melde "Der Arbeitsordner des Upgrades liegt noch in /tmp."; fi
fi
exit "$fehler"
SH
}
for fall in "${faelle[@]}"; do
  (bestand_anlegen "$fall" 2> /dev/null && starten "$fall" && pruefen "$fall" && touch "$labor/$fall.gut") > "$labor/$fall.log" 2>&1 &
done
wait
fehler=0
for fall in "${faelle[@]}"; do
  if [ -e "$labor/$fall.gut" ]; then echo "$fall: in Ordnung"; else echo "$fall: fehlgeschlagen"; cat "$labor/$fall.log"; docker logs --tail 8 "$probe-$fall"; fehler=1; fi
done
exit "$fehler"
