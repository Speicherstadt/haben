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
projekt="haben-db-$(openssl rand -hex 8)"
DB_UNLOCK_DIR="$labor/tls"
mkdir "$DB_UNLOCK_DIR"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=db' -addext 'subjectAltName=DNS:db' \
  -keyout "$DB_UNLOCK_DIR/tls.key" -out "$DB_UNLOCK_DIR/tls.crt" 2>/dev/null
openssl rand -hex 32 > "$DB_UNLOCK_DIR/token"
printf 'Authorization: Bearer %s\n' "$(cat "$DB_UNLOCK_DIR/token")" > "$labor/auth"
openssl rand 32 > "$labor/db-key"
openssl rand 92 > "$labor/plaetze"
cat "$labor/db-key" "$labor/plaetze" > "$labor/init"

# Steht im Container vor den echten Programmen im Suchpfad.
cat > "$labor/stoerung" <<'SH'
#!/bin/sh
name=${0##*/}
case "$name $*" in
  "losetup --find")
    frei=$(/usr/sbin/losetup --find)
    if [ ! -e /tmp/belegt ]; then
      geraet=${frei%% *}
      truncate -s 1M /tmp/fremd
      [ -e "$geraet" ] || mknod "$geraet" b 7 "${geraet#/dev/loop}"
      /usr/sbin/losetup "$geraet" /tmp/fremd
      echo "$geraet" > /tmp/belegt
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
# resize2fs braucht SYS_RESOURCE beim Vergrößern des eingehängten Dateisystems.
printf 'services:\n  db:\n    image: ${PROBE_IMAGE}\n    restart: "no"\n    cap_add: [SYS_RESOURCE]\n' > "$labor/test.yml"
{
  cat "$labor/test.yml"
  printf '    volumes:\n'
  for name in losetup cryptsetup mkfs.ext4; do printf '      - %s/stoerung:/usr/local/sbin/%s:ro\n' "$labor" "$name"; done
} > "$labor/stoerung.yml"
compose() {
  docker compose -p "$projekt" --env-file /dev/null -f compose.yml -f compose.db-sperre.yml -f "$labor/$variante.yml" "$@"
}
loop_freigeben() { compose exec -T db sh -c '/usr/sbin/losetup --detach "$(cat /tmp/belegt)" && rm /tmp/belegt'; }
aufraeumen() {
  if [ "$?" -ne 0 ]; then compose logs --tail 15 db; fi
  loop_freigeben 2>/dev/null || true
  docker rm -f "$projekt-fremd" > /dev/null 2>&1 || true
  compose down -v
  rm -r "$labor"
}
trap aufraeumen EXIT

starten() {
  compose up --pull never --wait --wait-timeout 60 db
  ip=$(docker inspect -f '{{range.NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$(compose ps -q db)")
}
anfrage() {
  curl --silent --max-time 60 --noproxy '*' --cacert "$DB_UNLOCK_DIR/tls.crt" --resolve "db:5433:$ip" -H "@$labor/auth" \
    -o "$labor/antwort" -w '%{http_code}' "https://db:5433/$1" "${@:2}" || true
}
erwarte() {
  if [ "$2" != "$3" ]; then echo "$1: $2 statt $3"; exit 1; fi
}
offenes_mapping() { grep -s '^haben-' /sys/block/dm-*/dm/name; }
# Richtet das Volume ein und bricht den Dienst an der Stelle ab, an der die Störung ihn anhält.
einrichten_und_abbrechen() {
  : > "$labor/status"
  anfrage initialisieren --data-binary "@$labor/init" > "$labor/status" &
  for _ in {1..120}; do
    if [ -s "$labor/status" ] || compose exec -T db test -e /tmp/angehalten; then break; fi
    sleep 0.25
  done
  if [ -s "$labor/status" ] || ! compose exec -T db test -e /tmp/belegt; then
    echo "Das erste Einrichten scheitert am belegten Loop-Gerät (HTTP $(cat "$labor/status"))."
    exit 1
  fi
  loop_freigeben
  compose kill -s SIGKILL db
  wait
  if ! offenes_mapping > /dev/null; then echo "Der Abbruch hat kein Mapping hinterlassen, der Lauf prüft nichts."; exit 1; fi
}

variante=stoerung
starten
# Bun zählt eine Verbindung ohne Handshake erst nach rund einer Sekunde.
docker run -d --name "$projekt-fremd" --network "${projekt}_default" --entrypoint bash "$PROBE_IMAGE" \
  -c 'for _ in {1..40}; do exec {fd}<>/dev/tcp/db/5433; done; sleep 2; echo offen; sleep 300' > /dev/null
for _ in {1..50}; do if docker logs "$projekt-fremd" | grep -q offen; then break; fi; sleep 0.1; done
erwarte "Fremde Verbindungen" "$(docker logs "$projekt-fremd" 2>&1)" offen
if ! compose exec -T db haben-db-bereit; then echo "Fremde Verbindungen halten die Bereitschaftsprobe auf."; exit 1; fi
erwarte "plaetze trotz fremder Verbindungen" "$(anfrage plaetze)" 404

einrichten_und_abbrechen

# Neuer Container ohne die Störungen, auf demselben Volume
variante=test
starten
if offenes_mapping; then echo "Nach dem Neustart ist das alte Mapping noch offen."; exit 1; fi
erwarte plaetze "$(anfrage plaetze)" 200
cmp "$labor/plaetze" "$labor/antwort"
erwarte entsperren "$(anfrage entsperren --data-binary "@$labor/db-key")" 204
for _ in {1..60}; do if compose exec -T db pg_isready -h 127.0.0.1 -q -U haben; then break; fi; sleep 0.5; done
erwarte Postgres "$(compose exec -T db psql -U haben -Atc 'select 1')" 1
echo "Entsperrt trotz fremder Verbindungen, belegtem Loop-Gerät und SIGKILL vor der Freigabe."

# Ohne Schlüsselplätze ist das Volume nicht zu entsperren. Der Dienst endet, das alte Mapping bleibt nicht zurück.
docker rm -f "$projekt-fremd" > /dev/null
compose down -v
variante=stoerung
starten
compose exec -T db touch /tmp/dateisystem-anhalten
einrichten_und_abbrechen
variante=test
compose up --pull never -d db
erwarte "Start ohne Schlüsselplätze" "$(timeout 30 docker wait "$(compose ps -aq db)")" 1
if ! compose logs db | grep -q 'Schlüsselplätze fehlen'; then echo "Der Start nennt die fehlenden Schlüsselplätze nicht."; exit 1; fi
if offenes_mapping; then echo "Nach SIGKILL beim Anlegen des Dateisystems bleibt das Mapping offen."; exit 1; fi
echo "Kein Mapping nach SIGKILL beim Anlegen des Dateisystems."
