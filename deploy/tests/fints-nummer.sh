#!/bin/bash
# Registrierungsnummer für FinTS im Image (#2423): Mit dem Build-Secret liegt sie als Datei im Image und sonst
# nirgends, ohne das Secret gibt es die Datei nicht, und ein Wert, der keine Nummer sein kann, bricht den Build ab.
# Nur eine erfundene Nummer. Aufruf: fints-nummer.sh [Image ohne Secret], ohne Angabe baut das Skript es selbst.
set -euo pipefail
cd "${BASH_SOURCE[0]%/*}/../.."
nummer=HABENTESTNUMMER012345678
datei=/app/fints-produkt-id
# HABEN_COMMIT je Build verschieden: Ein Secret geht nicht in den Schlüssel des Build-Caches ein (Containerfile)
bauen() { docker buildx build --quiet --load -f Containerfile --build-arg "HABEN_COMMIT=fints-$1" -t "haben:fints-$1" "${@:2}" . > /dev/null; }

ohne=${1:-}
if [ -z "$ohne" ]; then
  bauen ohne
  ohne=haben:fints-ohne
fi
docker run --rm --entrypoint sh "$ohne" -c "test ! -e $datei"

FINTS_TEST=$nummer bauen mit --secret id=fints_produkt_id,env=FINTS_TEST
# Der Server läuft als bun und muss die Datei lesen können; sie endet ohne Zeilenumbruch
test "$(docker run --rm --entrypoint cat haben:fints-mit "$datei")" = "$nummer"
# Angriff: Die Nummer steht weder im Verlauf der Schichten noch in Umgebung oder Labels
verlauf=$(docker history --no-trunc haben:fints-mit)
angaben=$(docker inspect haben:fints-mit)
if [[ "$verlauf$angaben" == *"$nummer"* ]]; then
  echo 'Die Registrierungsnummer steht in docker history oder docker inspect.' >&2
  exit 1
fi

if FINTS_TEST='keine nummer' bauen falsch --secret id=fints_produkt_id,env=FINTS_TEST 2> /dev/null; then
  echo 'Ein Wert, der keine Registrierungsnummer sein kann, hat den Build nicht abgebrochen.' >&2
  exit 1
fi

# Zwei Zeilen ergäben zusammengeklebt eine falsche Nummer
if FINTS_TEST=$'HABENTEST01\nHABENTEST02' bauen zeilen --secret id=fints_produkt_id,env=FINTS_TEST 2> /dev/null; then
  echo 'Ein Secret mit zwei Zeilen hat den Build nicht abgebrochen.' >&2
  exit 1
fi
