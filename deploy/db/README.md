# haben-db

Datenbank für [Haben](https://github.com/Speicherstadt/haben), die selbst gehostete Buchhaltung: das offizielle Image `postgres:19`, dazu die Programme der älteren PostgreSQL-Versionen ab 16.

Findet der Container beim Start im Volume einen Datenbestand einer älteren Version, hebt er ihn mit `pg_upgrade --copy` auf die Version des Images an und startet danach wie `postgres`. Ein Update auf ein neues PostgreSQL ist damit nur noch ein neues Image:

- Der alte Bestand bleibt unverändert erhalten und liegt danach in `<alte Version>/docker` im Volume, der neue in `<neue Version>/docker`.
- Schlägt das Upgrade fehl, bricht der Container ab und lässt alles, wie es war; das bisherige Image startet mit demselben Volume wie vorher.
- Kodierung, Locale, Prüfsummen, `pg_hba.conf` und Einstellungen aus `ALTER SYSTEM` übernimmt der neue Bestand vom alten.

Das Volume gehört nach `/var/lib/postgresql/data` (wie bei den älteren postgres-Images und in Habens `compose.yml` und Quadlet) oder nach `/var/lib/postgresql` (Vorgabe von `postgres` ab 18). Umgebungsvariablen wie beim offiziellen Image (`POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`).

- Compose: Dienst `db` in [`deploy/compose.yml`](https://github.com/Speicherstadt/haben/blob/main/deploy/compose.yml).
- Podman Quadlets: [`haben-db.container`](https://github.com/Speicherstadt/haben/blob/main/deploy/quadlet/haben-db.container).
- Anleitung und Aufräumen danach: [Updates › PostgreSQL-Update](https://haben.app/installation-updates.html#postgresql-update).

Die Tags folgen Haben (`:latest`, `:0.2`, `:0.2.0`, `:next`).

## Verschlüsselte Datenbank im Testbetrieb

Diese Stufe von [#3450](https://github.com/Speicherstadt/haben/issues/3450) ist ab Werk aus. Erprobe sie nur mit einem leeren Testvolume auf einem eigenen Linux-Testrechner. Der normale Start bleibt unverändert. Eine bestehende Datenbank lehnt der Testbetrieb ab. Die App kann den Schlüssel noch nicht liefern.

Datenverzeichnis und WAL liegen in einem LUKS2-Abbild auf dem Volume. Wer nur das Volume oder einen Snapshot davon besitzt, sieht den Inhalt der Datenbank ohne den Schlüssel nicht. Root auf dem laufenden Host kann die geöffnete Datenbank lesen. Belegdateien, getrennt gespeicherte Protokolle und Backups liegen außerhalb des Abbilds. Der Schutz des Dumps mit dem Kundenschlüssel folgt in einer eigenen Stufe.

Für Compose ergänzt [compose.db-sperre.yml](https://github.com/Speicherstadt/haben/blob/main/deploy/compose.db-sperre.yml) den Dienst `db` um `SYS_ADMIN` und `SYS_RESOURCE`, ein gelockertes AppArmor-Profil und Zugriff auf Loop- und Device-Mapper-Geräte des Hosts. Das kommt einem privilegierten Container nahe. `DB_DM_MAJOR` ist die Nummer von `device-mapper` in `/proc/devices`. `DB_UNLOCK_DIR` enthält die drei Dateien für den internen TLS-Port. Veröffentliche den Port nicht.

Für die Podman Quadlets siehe [unten](#mit-podman-quadlets).

Im Helm-Chart ist `postgresql.unlockSecret` der Name eines vorhandenen Secrets mit denselben Dateien. Dieser Wert setzt eine interne Datenbank, `networkPolicy.enabled` und einen Cluster voraus, der die Richtlinie durchsetzt und einen privilegierten Datenbank-Pod zulässt. An Port 5433 darf nur der App-Pod dieser Installation.

- `tls.crt` und `tls.key` sind Zertifikat und privater Schlüssel für den Dienstnamen der Datenbank. Der Client muss Zertifikat und Namen prüfen.
- `token` enthält das gemeinsame Geheimnis für den Port, erzeugt mit `openssl rand -hex 32`. Der Client sendet es als Bearer-Token über TLS. Es ist vom Datenbankschlüssel unabhängig.

Nach dem Start wartet der Dienst auf Port 5433. Nur die Bereitschaftsprobe `GET /bereit` braucht kein Token. `GET /plaetze` liefert die verpackten Schlüsselplätze oder bei einem leeren Volume HTTP 404. Nur dort akzeptiert `POST /initialisieren` 32 zufällige Bytes als Datenbankschlüssel gefolgt von den bereits verpackten Schlüsselplätzen (höchstens 8192 Bytes). Danach nimmt `POST /entsperren` genau die 32 Bytes an. Die Anfragen brauchen `Content-Length`. Beim Erfolg schließt der Port und Postgres startet. Zertifikat und Anfragen mit OpenSSL und curl zeigt [db-sperre-ablauf.sh](https://github.com/Speicherstadt/haben/blob/main/deploy/tests/db-sperre-ablauf.sh).

Von einer Adresse nimmt der Port höchstens vier Verbindungen zugleich an, insgesamt 256. Eine Verbindung ohne vollständige Anfrage endet nach zehn Sekunden.

Das Abbild wächst beim Entsperren mit dem Volume. Beim Einhängen merkt der Dienst die [Freigabe nach dem letzten Zugriff](https://manpages.debian.org/trixie/cryptsetup-bin/cryptsetup-close.8.en.html) vor. Bricht vorher etwas ab:

- **Harter Abbruch vor dem Vormerken:** Auf dem bisherigen Knoten kann ein offenes Mapping bleiben. Beim nächsten Start auf demselben Knoten schließt Haben es nur, wenn es genau zum Loop-Gerät des Abbilds gehört. Kann `dmsetup` nicht starten oder bricht die Prüfung ab, bleibt Postgres gestoppt.
- **Das erste Einrichten schlägt fehl:** Der Dienst löscht das Angefangene, der nächste Start beginnt mit dem leeren Volume.
- **Harter Abbruch beim ersten Einrichten:** Die Schlüsselplätze können fehlen. Der Dienst startet dann nicht und braucht ein neues, leeres Volume.

In einer Wegwerf-VM mit Docker Compose, OpenSSL, curl und geladenem `dm_crypt` prüft der erste Lauf den ersten Start, falsche Zugangsdaten, SIGKILL, das Wachsen des Abbilds und das Wiederlesen einer bestätigten Buchung, der zweite offene Verbindungen, ein belegtes Loop-Gerät und SIGKILL beim Einrichten. Beide verwenden ein eigenes Compose-Projekt und entfernen dessen Volume anschließend.

```sh
docker build -t haben-db:probe -f deploy/db/Containerfile deploy/db
deploy/tests/db-sperre.sh haben-db:probe
deploy/tests/db-sperre-stoerungen.sh haben-db:probe
```

### Mit Podman Quadlets

Rootless geht der Testbetrieb nicht: Loop- und Device-Mapper-Geräte öffnet der Kernel nur für root auf dem Host. Dafür laufen alle Quadlets unter root, denn eine rootless App findet eine Datenbank unter root nicht über ihren Namen und kann nicht auf deren Dienst warten.

Nötig ist Podman 5.0 oder neuer, ältere Versionen übergehen das Drop-in.

Richte die Testinstanz in einer Root-Shell (`sudo -i`) nach [Podman Quadlets](https://haben.app/installation-quadlets.html#podman-quadlets) ein, mit diesen Unterschieden:

- Die Quadlets liegen in `/etc/containers/systemd/`, `haben-backup.timer` und `haben-caddy.socket` in `/etc/systemd/system/`. `%h` und `~` sind `/root`.
- `systemctl` und `journalctl` laufen ohne `--user`. `loginctl enable-linger` und die Freigabe der Ports unter 1024 entfallen.

Vor dem ersten Start von `haben-db` kommen das Drop-in [haben-db-sperre.conf](https://github.com/Speicherstadt/haben/blob/main/deploy/quadlet/haben-db-sperre.conf) und die drei Dateien für den TLS-Port als Secrets dazu. `$RAW` ist die Adresse aus der Anleitung:

```sh
modprobe dm_crypt
major=$(awk '$2 == "device-mapper" {print $1}' /proc/devices)
dropin=/etc/containers/systemd/haben-db.container.d/sperre.conf
curl -f --create-dirs -Lo "$dropin" "$RAW/quadlet/haben-db-sperre.conf"
sed -i "s/DM_MAJOR:/$major:/" "$dropin"
podman secret create haben-db-unlock-cert tls.crt   # ausgestellt auf haben-db
podman secret create haben-db-unlock-key tls.key
podman secret create haben-db-unlock-token token
systemctl daemon-reload
systemctl cat haben-db | grep HABEN_DB_LOCK=true
```

Liefert die letzte Zeile nichts, fehlt das Drop-in. Starte `haben-db` dann nicht, Postgres liefe unverschlüsselt.

Nach dem Start von `haben-db` steht im Log „wartet auf den Datenbankschlüssel“. Lege `haben_app` erst an, wenn Postgres läuft, und starte dann `haben-app`. Solange die Datenbank gesperrt ist, auch nach einem Neustart des Hosts, startet die App nicht und gibt nach einigen Versuchen auf; nach dem Entsperren hilft `systemctl start haben-app`. Auch das tägliche Backup schlägt so lange fehl.

Die Nummer von `device-mapper` kann sich mit einem Neustart ändern. Scheitert das Entsperren danach, trag die Nummer aus `/proc/devices` im Drop-in ein, dann `systemctl daemon-reload` und `systemctl restart haben-db`. Fehlen nach einem harten Abbruch des ersten Einrichtens die Schlüsselplätze, lösche das Volume vor dem neuen Versuch: `systemctl stop haben-db`, dann `podman volume rm haben-db`.

Das Drop-in gibt `haben-db` `SYS_ADMIN`, `SYS_RESOURCE` und `MKNOD`, schaltet AppArmor und SELinux für diesen Container ab und öffnet alle Loop- und Device-Mapper-Geräte des Hosts. Gegenüber rootless gibst du damit auf:

- **Trennung vom Host:** Root in `haben-db` ist mit diesen Rechten root auf dem Host. Wer aus `haben-backup` oder `haben-caddy` ausbricht, ist es auch.
- **Eigene Nutzer-IDs:** Die App läuft auf dem Host als Nutzer mit der ID 1000, oft der erste angelegte, Postgres mit der ID 999. Wer dort dieselbe ID hat, liest den `HABEN_ENCRYPTION_KEY` der App oder die geöffnete Datenbank mit.
- **Abgeschottetes Netz:** Jeder Nutzer des Hosts und ohne Firewall auch andere Rechner im selben Netz erreichen die Container über ihre Adresse. Vor 5432 und 5433 stehen nur Datenbankpasswort und Token. Port 3000 der App hat kein HTTPS, und wer ihn direkt erreicht, umgeht mit gefälschtem `X-Forwarded-For` die Grenze für Anmeldeversuche.
- **Firewall wie bisher:** Verbindungen der Container gelten als weitergeleitet, nicht als eingehend. Regeln wie `ufw allow 3000` wirken darauf nicht; prüfe von außen, welche Ports offen sind. Nur die Ports von Caddy öffnet systemd auf dem Host, dafür gelten solche Regeln. Ein aktives `ufw` sperrt die Container voneinander und nach außen ab, bis es diese Regeln kennt:

  ```sh
  bridge=$(podman network inspect haben --format '{{.NetworkInterface}}')
  ufw allow in on "$bridge" to any port 53                       # Namen der Container
  ufw route allow in on "$bridge"                                # Verbindungen nach außen
  ufw allow 80,443/tcp                                           # Caddy
  ufw allow 443/udp                                              # Caddy, HTTP/3
  ```

Das [Werkzeug für Instanzen](https://haben.app/installation-instanzen-werkzeug.html#mit-podman-quadlets) kennt den Testbetrieb nicht.

Wie für Compose gibt es einen Lauf für eine Wegwerf-VM. Er legt die Quadlets mit ihren festen Namen an, entfernt sie danach und bricht ab, wenn es dort schon eine Installation gibt.

```sh
sudo podman build -t localhost/haben-db:probe -f deploy/db/Containerfile deploy/db
sudo deploy/tests/db-sperre-quadlet.sh localhost/haben-db:probe
```
