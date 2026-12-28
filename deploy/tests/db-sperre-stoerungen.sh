#!/usr/bin/env bash
# Entsperren unter Störung: Ein fremder Container hält Verbindungen offen, ein anderer Prozess belegt das gerade gefundene
# Loop-Gerät, und SIGKILL trifft den Dienst, bevor die Freigabe des Mappings vorgemerkt ist oder während er das Dateisystem
# anlegt.
# Nur in einer eigenen Linux-Test-VM, wie db-sperre.sh.
# tests/db-sperre-stoerungen.sh <lokales Image> mit einem frisch aus deploy/db gebauten Image.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
export PROBE_IMAGE=${1:?Name des Testimages fehlt}
export DOMAIN=probe.invalid DB_PASSWORD=probe DB_DM_MAJOR DB_UNLOCK_DIR
DB_DM_MAJOR=$(awk '$2 == "device-mapper" {print $1}' /proc/devices)
: "${DB_DM_MAJOR:?dm_crypt fehlt}"
labor=$(mktemp -d /dev/shm/haben-db-XXXXXXXX)
dienst=db
projekt="haben-db-$(openssl rand -hex 8)"
DB_UNLOCK_DIR="$labor/tls"
variante=stoerung

# Steht im Container vor den echten Programmen im Suchpfad.
cat > "$labor/stoerung" <<'SH'
#!/bin/sh
name=${0##*/}
case "$name $*" in
  "losetup --find")
    frei=$(/usr/sbin/losetup --find)
    if [ ! -e /tmp/belegt ]; then
      geraet=${frei%% *}
      /usr/sbin/mke2fs -q /tmp/fremd 1M
      [ -e "$geraet" ] || mknod "$geraet" b 7 "${geraet#/dev/loop}"
      /usr/sbin/losetup "$geraet" /tmp/fremd
      # Eingehängt bleibt das Gerät belegt und wird mit dem Container frei, auch wenn der Dienst an der Störung scheitert.
      mkdir -p /mnt/fremd
      mount "$geraet" /mnt/fremd
      /usr/sbin/losetup --detach "$geraet"
      touch /tmp/belegt
    fi
    echo "$frei"
    exit
    ;;
  "cryptsetup close --deferred "*)
    touch /tmp/angehalten
    sleep 300
    ;;
  "mkfs.ext4 "*)
    if [ -e /tmp/dateisystem-anhalten ]; then
      touch /tmp/angehalten
      sleep 300
    fi
    ;;
esac
exec "/usr/sbin/$name" "$@"
SH
chmod 755 "$labor/stoerung"
printf 'services:\n  db:\n    image: ${PROBE_IMAGE}\n    restart: "no"\n' > "$labor/test.yml"
{
  cat "$labor/test.yml"
  printf '    volumes:\n'
  for name in losetup cryptsetup mkfs.ext4; do printf '      - %s/stoerung:/usr/local/sbin/%s:ro\n' "$labor" "$name"; done
} > "$labor/stoerung.yml"
compose() {
  docker compose -p "$projekt" --env-file /dev/null -f compose.yml -f compose.db-sperre.yml -f "$labor/$variante.yml" "$@"
}
loop_freigeben() { im_container sh -c 'umount /mnt/fremd && rm /tmp/belegt'; }
aufraeumen() {
  if [ "$?" -ne 0 ]; then compose logs --tail 15 db; fi
  docker rm -f -v "$projekt-fremd" > /dev/null 2>&1 || true
  compose down -v
  rm -r "$labor"
}
trap aufraeumen EXIT
. tests/db-sperre-ablauf.sh

starten() {
  compose up --pull never --wait --wait-timeout 60 db
  ip=$(docker inspect -f '{{range.NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$(compose ps -q db)")
}
im_container() { compose exec -T db "$@"; }
erwarte() {
  if [ "$2" != "$3" ]; then echo "$1: $2 statt $3"; exit 1; fi
}
offenes_mapping() { grep -s '^haben-' /sys/block/dm-*/dm/name; }
# Richtet das Volume ein und bricht den Dienst an der Stelle ab, an der die Störung ihn anhält.
einrichten_und_abbrechen() {
  : > "$labor/fehler"
  anfrage 204 initialisieren -H "@$labor/auth" --data-binary "@$labor/init" > "$labor/fehler" 2>&1 &
  for _ in {1..120}; do
    if [ -s "$labor/fehler" ] || im_container test -e /tmp/angehalten; then break; fi
    sleep 0.25
  done
  if ! im_container test -e /tmp/angehalten || ! im_container test -e /tmp/belegt; then
    echo "Das erste Einrichten scheitert am belegten Loop-Gerät: $(cat "$labor/fehler")"
    exit 1
  fi
  loop_freigeben
  compose kill -s SIGKILL db
  wait
  if ! offenes_mapping > /dev/null; then echo "Der Abbruch hat kein Mapping hinterlassen, der Lauf prüft nichts."; exit 1; fi
}

starten
# Bun zählt eine Verbindung ohne Handshake erst nach rund einer Sekunde.
docker run -d --name "$projekt-fremd" --network "${projekt}_default" --entrypoint bash "$PROBE_IMAGE" \
  -c 'for _ in {1..40}; do exec {fd}<>/dev/tcp/db/5433; done; sleep 2; echo offen; sleep 300' > /dev/null
for _ in {1..50}; do if docker logs "$projekt-fremd" | grep -q offen; then break; fi; sleep 0.1; done
erwarte "Fremde Verbindungen" "$(docker logs "$projekt-fremd" 2>&1)" offen
# 1539 ist der Port 5433, 01 eine bestehende Verbindung. Die übrigen hat der Dienst schon geschlossen.
erwarte "Offene fremde Verbindungen" "$(docker exec "$projekt-fremd" grep -c ':1539 01 ' /proc/net/tcp)" 4
if ! im_container haben-db-bereit; then echo "Fremde Verbindungen halten die Bereitschaftsprobe auf."; exit 1; fi
anfrage 404 plaetze -H "@$labor/auth"

einrichten_und_abbrechen

# Neuer Container ohne die Störungen, auf demselben Volume
# Mit den anonymen Volumes des alten Containers, das Volume mit dem Abbild bleibt.
compose rm -f -v db
variante=test
starten
if offenes_mapping; then echo "Nach dem Neustart ist das alte Mapping noch offen."; exit 1; fi
anfrage 200 plaetze -H "@$labor/auth"
cmp "$labor/plaetze" "$labor/antwort"
anfrage 204 entsperren -H "@$labor/auth" --data-binary "@$labor/db-key"
erwarte Postgres "$(sql 'select 1')" 1
echo "Entsperrt trotz fremder Verbindungen, belegtem Loop-Gerät und SIGKILL vor der Freigabe."

# Ohne Schlüsselplätze ist das Volume nicht zu entsperren. Der Dienst endet, das alte Mapping bleibt nicht zurück.
docker rm -f -v "$projekt-fremd" > /dev/null
compose down -v
variante=stoerung
starten
im_container touch /tmp/dateisystem-anhalten
einrichten_und_abbrechen
# Mit den anonymen Volumes des alten Containers, das Volume mit dem Abbild bleibt.
compose rm -f -v db
variante=test
compose up --pull never -d db
erwarte "Start ohne Schlüsselplätze" "$(timeout 30 docker wait "$(compose ps -aq db)")" 1
if ! compose logs db | grep -q 'Schlüsselplätze fehlen'; then echo "Der Start nennt die fehlenden Schlüsselplätze nicht."; exit 1; fi
if offenes_mapping; then echo "Nach SIGKILL beim Anlegen des Dateisystems bleibt das Mapping offen."; exit 1; fi
echo "Kein Mapping nach SIGKILL beim Anlegen des Dateisystems."
