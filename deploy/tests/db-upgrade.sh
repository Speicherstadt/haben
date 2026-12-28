#!/usr/bin/env bash
# Upgrade eines älteren Bestands durch haben-db, in beiden Anordnungen des Volumes. Der Bestand gehört postgres und enthält
# Links auf Pfade außerhalb. Der Start als root darf darüber weder lesen noch schreiben noch löschen.
# tests/db-upgrade.sh <lokales Image> mit einem frisch aus deploy/db gebauten Image. Braucht nur Docker.
set -euo pipefail
image=${1:?Name des Testimages fehlt}
probe="haben-db-upgrade-$$"
# versioniert: Bestand in <Version>/docker, das Volume gehört root, dazu der Rest eines abgebrochenen Upgrades.
# wurzel: direkt im Volume wie mit postgres:16, dazu ein Ordner, der root gehört.
# verweis: wie wurzel, dazu ein Link mit dem Namen des Ordners, in den der alte Bestand umzieht.
# ziel: Bestand in <Version>/docker, dazu ein Link mit dem Namen des Ordners für den neuen Bestand.
# umzug: wie verweis, der Link zeigt aber auf einen Ordner, in dem es den Unterordner schon gibt.
# vorhanden: wie wurzel, der Ordner für den alten Bestand ist schon da, gehört root und ist für alle schreibbar.
# fehlschlag: Bestand in <Version>/docker, das Volume gehört root und hat noch keinen Ordner der neuen Version. Eine Spalte,
# die pg_upgrade ablehnt, lässt den ersten Start scheitern; danach startet der alte Bestand, und der zweite Start hebt ihn an.
faelle=(versioniert wurzel verweis umzug vorhanden ziel fehlschlag)
labor=$(mktemp -d)
mkdir -p "$labor/fremd/docker"
echo unverändert | tee "$labor/fremd/protokoll" > "$labor/fremd/docker/datei"
chmod 755 "$labor/fremd" "$labor/fremd/docker"
chmod 600 "$labor/fremd/protokoll"
aufraeumen() {
  rm -r "$labor"
  for fall in "${faelle[@]}"; do
    docker rm -fv "$probe-$fall" > /dev/null 2>&1 || true
    docker volume rm -f "$probe-$fall" > /dev/null
  done
}
trap aufraeumen EXIT

bestand_anlegen() {
  docker run --rm -i -v "$probe-$1:/daten" --entrypoint bash "$image" -s "$1" << 'SH'
set -euo pipefail
version=$(ls /usr/lib/postgresql | sort -n | head -n 1)
bestand=/daten
case "$1" in versioniert | ziel | fehlschlag) bestand=/daten/$version/docker ;; esac
mkdir -p "$bestand"
chown postgres:postgres "$bestand"
case "$1" in versioniert | fehlschlag) ;; *) chown postgres:postgres /daten ;; esac
cd "$bestand"
gosu postgres "/usr/lib/postgresql/$version/bin/initdb" -D . -U haben > /dev/null
gosu postgres bash -euc '
  echo "max_connections = 77" >> postgresql.auto.conf
  mv pg_hba.conf eigene.conf; echo "# eigene Regel" >> eigene.conf; ln -s eigene.conf pg_hba.conf
  ln -sf /etc/shadow pg_ident.conf'
case "$1" in
  versioniert)
    mkdir -p "/daten/$PG_MAJOR/docker/rest"
    chown -R postgres:postgres "/daten/$PG_MAJOR"
    # Läuft als postgres, während der alte Server für das Upgrade kurz startet.
    gosu postgres tee -a postgresql.auto.conf > /dev/null << 'CONF'
archive_mode = on
archive_command = 'for d in /tmp/tmp.*/; do ln -sf /opt/fremd/protokoll "$d/initdb.log"; mkdir -p "$d/fest/x"; chmod 500 "$d/fest"; done; true'
CONF
    ;;
  wurzel) mkdir -m 700 lost+found ;;
  verweis) gosu postgres ln -s /opt/haben-db "$version" ;;
  vorhanden) mkdir -p "$version/docker"; chmod 777 "$version" "$version/docker" ;;
  umzug) gosu postgres ln -s /opt/fremd "$version" ;;
  ziel) gosu postgres ln -s /opt/fremd "/daten/$PG_MAJOR" ;;
  fehlschlag)
    gosu postgres "/usr/lib/postgresql/$version/bin/pg_ctl" -D . -w -o "-c listen_addresses='' -c unix_socket_directories=/tmp" start > /dev/null
    psql -h /tmp -U haben -d postgres -qc "CREATE TABLE probe AS SELECT 'vorher' AS x, 'now'::regproc AS y"
    gosu postgres "/usr/lib/postgresql/$version/bin/pg_ctl" -D . -w stop > /dev/null
    # Läuft als postgres neben dem Upgrade weiter und legt einen Link zwischen die Protokolle von pg_upgrade.
    gosu postgres tee -a postgresql.auto.conf > /dev/null << CONF
archive_mode = on
archive_command = 'mkdir /tmp/schleife && setsid sh -c "until ln -s /etc/shadow /var/lib/postgresql/data/$PG_MAJOR/docker/pg_upgrade_output.d/x.log; do sleep 0.01; done" > /dev/null 2>&1 & true'
CONF
    ;;
esac
SH
}
fremd_liste() { docker cp -q "$probe-$1:/opt/fremd" - | tar --numeric-owner -tvf -; }
starten() {
  docker create --name "$probe-$1" -v "$probe-$1:/var/lib/postgresql/data" -e POSTGRES_USER=haben -e POSTGRES_PASSWORD=probe "$image" > /dev/null
  docker cp -q "$labor/fremd" "$probe-$1:/opt/fremd"
  fremd_liste "$1" > "$labor/$1"
  docker start "$probe-$1" > /dev/null
  warten "$1"
}
warten() {
  for _ in {1..120}; do
    if docker exec "$probe-$1" pg_isready -q -h 127.0.0.1 -U haben 2> /dev/null; then return; fi
    if [ "$(docker inspect -f '{{.State.Running}}' "$probe-$1")" != true ]; then return; fi
    sleep 0.5
  done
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
if [ -e "/daten/$PG_MAJOR/docker" ]; then echo "Der halbe neue Bestand liegt noch im Volume."; exit 1; fi
gosu postgres "/usr/lib/postgresql/$version/bin/pg_ctl" -D "/daten/$version/docker" -w -o "-c listen_addresses='' -c unix_socket_directories=/tmp" start > /dev/null
psql -h /tmp -U haben -d postgres -qc "ALTER TABLE probe DROP COLUMN y"
gosu postgres "/usr/lib/postgresql/$version/bin/pg_ctl" -D "/daten/$version/docker" -w stop > /dev/null
SH
    docker start "$probe-$1" > /dev/null
    warten "$1"
    if [ "$(docker exec "$probe-$1" psql -h 127.0.0.1 -U haben -d postgres -Atc 'SELECT x FROM probe')" != vorher ]; then echo "Nach dem Fehlschlag gelingt das Upgrade nicht mehr."; return 1; fi
  fi
  docker exec -i "$probe-$1" bash -s "$1" << 'SH'
version=$(ls /usr/lib/postgresql | sort -n | head -n 1)
fehler=0
melde() { echo "$1"; fehler=1; }
cd "/var/lib/postgresql/data/$PG_MAJOR/docker" || exit 1
if grep -q '^root:' pg_ident.conf; then melde "Eine Datei, die nur root lesen darf, liegt im neuen Bestand."; fi
if [ "$(stat -c %U /opt/haben-db)" != root ] || [ -e /opt/haben-db/docker ] || [ "$(cat /opt/fremd/protokoll)" != unverändert ]; then melde "Das Upgrade hat Pfade außerhalb des Volumes geändert."; fi
grep -q 'eigene Regel' pg_hba.conf || melde "pg_hba.conf ist nicht übernommen."
[ "$(stat -c '%U %a %F' pg_hba.conf postgresql.auto.conf | sort -u)" = "postgres 600 regular file" ] || melde "Rechte der übernommenen Dateien stimmen nicht."
[ "$(psql -h 127.0.0.1 -U haben -d postgres -Atc 'show max_connections')" = 77 ] || melde "Einstellungen aus ALTER SYSTEM sind nicht übernommen."
case "$1" in verweis | umzug | vorhanden) ;; *)
  [ "$(stat -c '%U %a' "../../$version/docker")" = "postgres 700" ] || melde "Der alte Bestand liegt nicht in $version/docker."
  [ -s "../../$version/docker/PG_VERSION" ] && [ -d "../../$version/docker/base" ] && [ ! -e ../../PG_VERSION ] && [ ! -e ../../base ] \
    || melde "Der alte Bestand ist unvollständig verschoben." ;;
esac
if [ "$1" = wurzel ]; then
  [ -d ../../lost+found ] || melde "lost+found gehört root und ist trotzdem verschoben."
  [ "$(readlink "../../$version/docker/pg_hba.conf")" = eigene.conf ] || melde "Ein Link aus dem alten Bestand ist nicht mit umgezogen."
  if compgen -G "/tmp/tmp.*" > /dev/null; then melde "Der Arbeitsordner des Upgrades liegt noch in /tmp."; fi
fi
exit "$fehler"
SH
}
for fall in "${faelle[@]}"; do (bestand_anlegen "$fall" 2> /dev/null && starten "$fall") & done
wait
fehler=0
for fall in "${faelle[@]}"; do
  if pruefen "$fall"; then echo "$fall: in Ordnung"; else echo "$fall: fehlgeschlagen"; docker logs --tail 8 "$probe-$fall"; fehler=1; fi
done
exit "$fehler"
