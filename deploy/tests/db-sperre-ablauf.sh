# Gemeinsamer Ablauf für db-sperre.sh und db-sperre-quadlet.sh, wird von ihnen eingebunden. db-sperre-stoerungen.sh nutzt
# daraus Schlüssel, Zertifikat und Anfragen. Vorher gesetzt sein müssen
# labor (leeres Verzeichnis im Arbeitsspeicher) und dienst (Name der Datenbank im Netz und im Zertifikat). Dazu liefert
# jedes Skript drei Funktionen:
#   starten       startet die Datenbank, wartet auf die Bereitschaftsprobe und setzt ip
#   toeten        beendet den Container mit SIGKILL
#   im_container  führt einen Befehl im Container aus
tls="$labor/tls"
mkdir "$tls"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=$dienst" -addext "subjectAltName=DNS:$dienst" \
  -keyout "$tls/tls.key" -out "$tls/tls.crt" 2>/dev/null
openssl rand -hex 32 > "$tls/token"
printf 'Authorization: Bearer %s\n' "$(cat "$tls/token")" > "$labor/auth"
openssl rand 32 > "$labor/db-key"
openssl rand 32 > "$labor/falsch"
openssl rand 92 > "$labor/plaetze"
cat "$labor/db-key" "$labor/plaetze" > "$labor/init"

gesperrt_starten() {
  starten
  if im_container pg_isready -q -U haben; then echo "Postgres ist vorzeitig erreichbar."; exit 1; fi
}
anfrage() {
  local erwartet=$1 pfad=$2 status
  shift 2
  status=$(curl --silent --show-error --max-time 60 --noproxy '*' --cacert "$tls/tls.crt" --resolve "$dienst:5433:$ip" \
    -o "$labor/antwort" -w '%{http_code}' "https://$dienst:5433/$pfad" "$@")
  if [ "$status" != "$erwartet" ]; then echo "$pfad lieferte $status statt $erwartet."; exit 1; fi
}
sql() {
  for _ in {1..60}; do
    if im_container pg_isready -h 127.0.0.1 -q -U haben; then
      im_container psql -U haben -v ON_ERROR_STOP=1 -Atc "$1"
      return
    fi
    sleep 1
  done
  echo "Postgres ist nach dem Entsperren nicht bereit." >&2
  return 1
}

ablauf_pruefen() {
  local daten=/var/lib/postgresql/data/.haben-luks/daten groesse
  gesperrt_starten
  # Belegt Platz neben dem Volume. Beim zweiten Entsperren ist er wieder frei, und das Dateisystem im Abbild muss wachsen.
  im_container fallocate -l 512M /ballast
  anfrage 403 plaetze
  anfrage 404 plaetze -H "@$labor/auth"
  anfrage 409 entsperren -H "@$labor/auth" --data-binary "@$labor/db-key"
  anfrage 204 initialisieren -H "@$labor/auth" --data-binary "@$labor/init"
  sql "create table probe as select 'Testbuchung' as wert"
  groesse=$(im_container stat -f -c %b "$daten")
  im_container rm /ballast
  toeten
  gesperrt_starten
  anfrage 200 plaetze -H "@$labor/auth"
  cmp "$labor/plaetze" "$labor/antwort"
  anfrage 409 initialisieren -H "@$labor/auth" --data-binary "@$labor/init"
  anfrage 403 entsperren -H "@$labor/auth" --data-binary "@$labor/falsch"
  anfrage 204 entsperren -H "@$labor/auth" --data-binary "@$labor/db-key"
  test "$(sql 'select wert from probe')" = Testbuchung
  if [ "$(im_container stat -f -c %b "$daten")" -le "$groesse" ]; then echo "Das Dateisystem im Abbild ist nicht gewachsen."; exit 1; fi
  echo "Datenbank nach SIGKILL gesperrt, Testbuchung nach dem Entsperren vorhanden, Dateisystem gewachsen."
}
