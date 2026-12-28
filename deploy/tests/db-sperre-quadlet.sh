#!/usr/bin/env bash
# Wie db-sperre.sh, mit den Quadlets unter root (#3905). Nur in einer eigenen Linux-Test-VM mit Podman ab 5.0.
# sudo tests/db-sperre-quadlet.sh <lokales Image> mit einem frisch aus deploy/db gebauten Image.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
image=${1:?Name des Testimages fehlt}
units=/etc/containers/systemd
if [ "$(id -u)" != 0 ]; then echo "Rootless geht nicht, bitte als root starten."; exit 1; fi
major=$(awk '$2 == "device-mapper" {print $1}' /proc/devices)
: "${major:?dm_crypt fehlt}"
# Die Vorlagen haben feste Namen, und das Aufräumen löscht sie. Eine vorhandene Installation bleibt unberührt.
if compgen -G "$units/haben*" > /dev/null || podman volume exists haben-db || podman network exists haben ||
  podman container exists haben-db || grep -q '^haben-' <<< "$(podman secret ls --format '{{.Name}}')"; then
  echo "Auf diesem Host gibt es schon Quadlets, Daten oder Secrets von Haben."
  exit 1
fi
labor=$(mktemp -d /dev/shm/haben-db-XXXXXXXX)
dienst=haben-db
secrets=(haben-db-password haben-db-unlock-cert haben-db-unlock-key haben-db-unlock-token)
aufraeumen() {
  if [ "$?" -ne 0 ]; then journalctl -u haben-db -n 15 --no-pager -o cat; fi
  systemctl stop haben-db haben-db-volume haben-network || true
  rm -rf "$units"/haben.network "$units"/haben-db.volume "$units"/haben-db.container "$units"/haben-db.container.d "$labor"
  systemctl daemon-reload
  podman volume rm -f haben-db
  podman network rm -f haben
  podman secret rm -i "${secrets[@]}"
}
trap aufraeumen EXIT
. tests/db-sperre-ablauf.sh

openssl rand -hex 24 | tr -d '\n' | podman secret create haben-db-password -
podman secret create haben-db-unlock-cert "$tls/tls.crt"
podman secret create haben-db-unlock-key "$tls/tls.key"
podman secret create haben-db-unlock-token "$tls/token"
mkdir -p "$units/haben-db.container.d"
cp quadlet/haben.network quadlet/haben-db.volume quadlet/haben-db.container "$units/"
sed "s/DM_MAJOR:/$major:/" quadlet/haben-db-sperre.conf > "$units/haben-db.container.d/sperre.conf"
printf '[Container]\nImage=%s\n' "$image" > "$units/haben-db.container.d/test.conf"
systemctl daemon-reload

starten() {
  systemctl start haben-db
  ip=$(podman inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' haben-db)
}
# systemd startet den Container von selbst neu (Restart=always). Erst mit dem neuen Lauf gilt der alte als beendet.
toeten() {
  local lauf
  lauf=$(systemctl show -p InvocationID --value haben-db)
  podman kill -s KILL haben-db
  for _ in {1..60}; do
    if [ "$(systemctl show -p InvocationID --value haben-db)" != "$lauf" ]; then return; fi
    sleep 0.5
  done
  echo "systemd startet haben-db nach SIGKILL nicht neu."
  return 1
}
im_container() { podman exec haben-db "$@"; }

ablauf_pruefen
systemctl stop haben-db
if grep -s '^haben-' /sys/block/dm-*/dm/name; then echo "Nach dem Stop ist noch ein Mapping offen."; exit 1; fi
