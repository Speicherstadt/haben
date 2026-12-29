#!/usr/bin/env bash
# Nur in einer eigenen Linux-Test-VM. Der Container kann auf Loop- und Device-Mapper-Geräte zugreifen.
# tests/db-sperre.sh <lokales Image> mit einem frisch aus deploy/db gebauten Image.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
export DOMAIN=probe.invalid DB_PASSWORD
DB_PASSWORD=$(openssl rand -hex 24)
export DB_DM_MAJOR DB_UNLOCK_DIR
DB_DM_MAJOR=$(awk '$2 == "device-mapper" {print $1}' /proc/devices)
: "${DB_DM_MAJOR:?dm_crypt fehlt}"
export PROBE_IMAGE=${1:?Name des Testimages fehlt}
labor=$(mktemp -d /dev/shm/haben-db-XXXXXXXX)
dienst=db
DB_UNLOCK_DIR="$labor/tls"
printf 'services:\n  db:\n    image: ${PROBE_IMAGE}\n    restart: "no"\n' > "$labor/test.yml"
projekt="haben-db-$(openssl rand -hex 8)"
compose() {
  docker compose -p "$projekt" --env-file /dev/null -f compose.yml -f compose.db-sperre.yml -f "$labor/test.yml" "$@"
}
aufraeumen() {
  if [ "$?" -ne 0 ]; then compose logs --tail 15 db; fi
  compose down -v
  rm -r "$labor"
}
trap aufraeumen EXIT
. tests/db-sperre-ablauf.sh

starten() {
  compose up --pull never --wait --wait-timeout 60 db
  ip=$(docker inspect -f '{{range.NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$(compose ps -q db)")
}
toeten() { compose kill -s SIGKILL db; }
im_container() { compose exec -T db "$@"; }

ablauf_pruefen
