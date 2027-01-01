---
title: "Häufige Probleme beim Betrieb"
description: >-
  Lösungen für häufige Fehler beim Betrieb von Haben: Start und Umgebungsvariablen, Anmeldung, ERiC und ELSTER, Netz und Reverse Proxy, Belege mit KI und Backup.
---

# Häufige Probleme

## Start und Server-Log

**Die App zeigt nur einen Fehler, im Log steht ein Zod-Fehler zu einer Variablen.** Die Umgebung besteht die Prüfung beim Start nicht. Häufig: `ELSTER_HERSTELLER_ID` hat nicht genau fünf Ziffern, `HABEN_ENCRYPTION_KEY` ist nicht genau 32 Byte base64 oder `BETTER_AUTH_SECRET` ist kürzer als 32 Zeichen.

**„Interner Fehler (Fehler-ID 3f9a1c07). Details stehen im Server-Log.“** Haben ist auf einen Fehler gestoßen, den es nicht erwartet hat.

Die Zeile im Log trägt dieselbe Fehler-ID: Mit `docker compose logs app | grep -A 20 3f9a1c07` bzw. `journalctl --user -u haben-app | grep -A 20 3f9a1c07` findest du sie, im Textformat mit Fehlermeldung und Stack in den Zeilen darunter. Beides gehört in ein Issue, wenn du den Fehler meldest.

**Quadlets starten erst nach 90 Sekunden.** Sie warten auf `network-online.target`, und kein Dienst des Systems fordert es an. Einmal als root: `systemctl add-wants multi-user.target network-online.target && systemctl start network-online.target`.

**`haben-app` startet nicht, Fehler beim Mount von `/opt/eric`.** Podman bricht ab, wenn das Quellverzeichnis eines Bind-Mounts fehlt. Lege ERiC dort ab oder lass die `Volume`-Zeile auskommentiert.

**„DATABASE_URL fehlt“ oder Verbindungsfehler beim Start.** Prüfe die Adresse und das Passwort der darin genannten Datenbankrolle. Bei Quadlets enthält `haben-database-url` den App-Zugang; bei getrennten Rollen enthält `haben-migration-database-url` den Eigentümerzugang mit dem Passwort aus `haben-db-password`. Beachte: Postgres übernimmt `POSTGRES_PASSWORD` nur beim ersten Anlegen des Volumes. Ein später geändertes Secret ändert das Passwort in der Datenbank nicht.

## Anmeldung

**Passkey-Anmeldung schlägt fehl.** Meist passt `BETTER_AUTH_URL` nicht zur aufgerufenen Adresse (anderer Hostname, `http` statt `https`, Port). Mit Passwort anmelden geht unabhängig davon. Anmeldeversuche begrenzt Haben je Client-Adresse ([Anmeldung](architektur-anmeldung.md#anmeldung)).

<a id="passkeys-und-domain"></a>**Nach einem Umzug auf eine andere Domain gehen die Passkeys nicht mehr.** Passkeys hängen am Hostnamen aus `BETTER_AUTH_URL`. Melde dich mit E-Mail und Passwort an, lege unter **Einstellungen › Sicherheit** neue Passkeys an und entferne die alten: Sie zählen sonst für die zwei Passkeys von **Nur mit Passkey anmelden** mit.

Einschalten lässt sich das erst wieder nach einer Anmeldung mit Passkey an der neuen Domain.

<a id="kein-passkey-geht-mehr"></a>**Nur mit Passkey anmelden ist eingeschaltet, und kein Passkey geht mehr.** Setz bei gestoppter App ein neues Passwort für den Inhaber; das lässt die Anmeldung mit Passwort wieder zu, hebt eine Sperre auf und beendet alle Sitzungen:

```sh
docker compose stop app
docker compose exec db psql -U haben -tAc "select id, email from \"user\" where role = 'inhaber'"
docker compose run --rm --no-deps -T --entrypoint bun app apps/web/src/server/db/local-owner.ts --konto <Konto-ID> --uebernehmen --passwort-stdin < /geschuetzt/passwort
docker compose start app
```

Bei mehreren Inhabern zeigt die Abfrage alle; nimm die Konto-ID zur richtigen E-Mail. Die Datei enthält nur das neue Passwort mit mindestens 12 Zeichen. Quadlet wie unter [Zurück zum Standardmodus](installation-sso.md#zurück-zum-standardmodus). Für die Steuerberatung und für Angebote und Rechnungen lässt ein Inhaber das Passwort unter **Zugänge** wieder zu oder schickt einen [Link für ein neues](steuerberatung.md#neues-passwort).

**„Haben ist bereits eingerichtet.“** Der Einrichtungscode gilt nur für das erste Konto. Jedes weitere, auch ein [weiterer Inhaber](steuerberatung.md#weitere-inhaber), entsteht nur über einen [Einladungslink](steuerberatung.md#einladen); das gilt auch für die API.

## ERiC und ELSTER

**Die Oberfläche meldet „Senden ist noch nicht eingerichtet“.** Unter **Einstellungen › ELSTER › ERiC** herunterladen. Hast du ERiC von Hand eingebunden, ist `ERIC_HOME` in der App nicht gesetzt; prüfe `.env` bzw. `haben.env` und starte die App neu.

**Der ERiC-Download scheitert.** Die Meldung steht unter **Einstellungen › ELSTER › ERiC**. „Gibt es nicht (mehr)“ heißt: Die Version ist zu alt oder vertippt; die aktuelle steht auf der Infoseite. Der Server muss `download.elster.de` per HTTPS erreichen und während der Installation rund 800 MB im Volume `eric` bzw. `haben-eric` frei haben (siehe [ERiC einbinden](installation-eric.md#eric-einbinden)).

**ERiC ist eingerichtet, aber Prüfen oder Senden scheitert sofort.** Bei einem von Hand eingebundenen ERiC prüfe, ob unter `ERIC_HOME` die Dateien `lib/libericapi.so` und `lib/plugins/` (ältere Versionen: `lib/plugins2/`) liegen und ob das Paket für Linux x86_64 ist. Ein Absturz der Bibliothek beendet nur den Kindprozess; die App zeigt die Meldung an. Details stehen in den ERiC-Logs unter `ERIC_LOG_DIR`.

**Auf arm64: „ERiC-Prozess abgestürzt“ mit `ERIC_WORKER_COMMAND`.**

- **„x86_64-Laufzeit für ERiC ist Version …“ steht dabei:** `einrichten.sh` mit der Version der App wiederholen.
- **„QEMU internal SIGSEGV“:** QEMU ist älter als Version 9.
- **„MemoryExhaustion“:** kommt, wenn der Worker ohne `worker.sh` direkt mit QEMU gestartet wird.
- **Exit-Code 127:** Der Pfad in `ERIC_WORKER_COMMAND` stimmt nicht oder das Verzeichnis ist nicht gemountet.

Siehe [ELSTER auf arm64](installation-eric.md#elster-auf-arm64).

**Echtübermittlung ist ausgegraut.** Es fehlt `ELSTER_HERSTELLER_ID`. Siehe [ELSTER einrichten](einrichtung-elster.md).

## Netz und Reverse Proxy

**Die Vorschau von Rechnungen, Angeboten, Auftragsbestätigungen, Lieferscheinen oder Dateien im Archiv bleibt leer oder zeigt „Verbindung abgelehnt“.** Die Vorschau ist ein eingebettetes Fenster (iframe) auf derselben Adresse. Setzt der Reverse Proxy `X-Frame-Options DENY`, verbietet das auch diese Einbettung. Stell den Header auf `SAMEORIGIN` um, so steht es im mitgelieferten `Caddyfile` und in `compose.yml`; vor fremden Seiten schützt die App selbst.

**Eine Änderung am `Caddyfile` wirkt nicht (Quadlets).** Editoren und `sed -i` legen eine neue Datei an, der Bind-Mount zeigt weiter auf die alte; `caddy reload` reicht deshalb nicht. Starte den Container neu: `systemctl --user restart haben-caddy`.

**Alle Besucher haben dieselbe Adresse (Quadlets bis 0.20.0).** Podman nimmt die Verbindungen für `PublishPort` ohne root mit einem eigenen Prozess an, und Haben zählt die Anmeldeversuche aller Besucher zusammen. Mit `haben-caddy.socket` öffnet systemd die Ports. So stellst du um, beim [Werkzeug](installation-instanzen-werkzeug.md#mit-podman-quadlets) heißen die Units `haben-proxy-caddy` und das Caddyfile liegt in `~/haben/proxy`:

1. `deploy/quadlet/haben-caddy.socket` aus dem aktuellen Release nach `~/.config/systemd/user/` legen, beim Werkzeug als `haben-proxy-caddy.socket`. Er öffnet 80 und 443 auf allen Adressen. Stehen in deiner `haben-caddy.container` bei `PublishPort=` andere Ports oder eine Adresse wie `127.0.0.1:443:443`, trag sie vorher bei `ListenStream=` und `ListenDatagram=` ein (`ListenStream=127.0.0.1:443`), sonst ist Caddy danach von außen erreichbar. Die Reihenfolge der drei Zeilen bleibt.
2. `haben-caddy.container` und `Caddyfile` kopieren, für den Weg zurück. Dann in `haben-caddy.container` alle Zeilen `PublishPort=` löschen und unter `[Unit]` `Requires=haben-caddy.socket`, `After=haben-caddy.socket` und `StartLimitIntervalSec=0` eintragen, unter `[Service]` `RestartSec=2`.
3. Im `Caddyfile` alles vor dem Block deiner Domain (beim Werkzeug vor `import sites/*.caddy`) durch das ersetzen, was in `deploy/Caddyfile` vor `haben.example.de {` steht. Eigene globale Optionen übernehmen. Der neue Anfang braucht Caddy 2.11: ohne das Werkzeug einmal `podman pull docker.io/library/caddy:2`.
4. `systemctl --user daemon-reload`, dann `systemctl --user restart haben-caddy`. Haben ist dabei einige Sekunden nicht erreichbar.

Zurück geht es mit den beiden Kopien, `systemctl --user daemon-reload`, `systemctl --user stop haben-caddy.socket haben-caddy` und `systemctl --user start haben-caddy`.

**`ECONNREFUSED` bei einer Domain auf demselben Server (Quadlets).** Mit `haben-caddy.socket` erreicht Haben andere Domains hinter demselben Caddy nicht über die öffentliche Adresse des Servers, etwa eine eigene Anmeldung mit Authelia. Trag die Domain in `haben-app.container` ein, `AddHost=auth.example.de:host-gateway`, dann `systemctl --user daemon-reload` und `systemctl --user restart haben-app`. Das braucht Podman 5.3 oder neuer, mit einem älteren startet `haben-app` danach nicht. Die Domain zeigt dann auf eine interne Adresse: Mit `HABEN_NUR_OEFFENTLICHE_ZIELE=true` und für eine KI-Adresse aus den Einstellungen sperrt Haben sie.

**„download.elster.de nicht erreichbar: …“, obwohl der Server ins Internet kommt.** In Klammern steht der Grund; dieselben Gründe nennt Haben auch für Enable Banking. `ECONNREFUSED` oder `ETIMEDOUT` deuten auf eine Firewall oder einen Proxy, ein Zertifikatsfehler auf einen TLS-Proxy mit eigener CA.

`EAI_AGAIN` oder `ENOTFOUND` heißt: Der Container löst keine Namen auf, bei Podman meist, weil sich nach dem Start die DNS-Server des Hosts geändert haben.

1. Prüfen: `podman exec haben-app bun -e 'require("dns").promises.lookup("download.elster.de").then(console.log,console.error)'` (Compose: `docker compose exec app bun -e …`).
2. Sofort: `podman network reload --all` (rootful) bzw. die Container neu starten.
3. Dauerhaft: in `haben.network` einen festen DNS-Server eintragen, etwa deinen Router (`DNS=192.168.178.1`), Container stoppen, `podman network rm haben` und neu starten.

## Belege mit KI auslesen

**Belege werden nicht automatisch ausgelesen.** Ohne Zugang in den Einstellungen, `ANTHROPIC_API_KEY` oder `EXTRACTION_BASE_URL` liest Haben nur E-Rechnungen. Ist eins davon gesetzt, steht der Grund eines Fehlers am Beleg. Welcher Anbieter gilt, zeigt **Einstellungen › KI-Assistenten und API**.

**„Der KI-Dienst unter … ist nicht erreichbar.“** Der Container erreicht den eigenen Dienst nicht. Meist steht `localhost` in `EXTRACTION_BASE_URL` (im Container ist das der Container selbst) oder der Dienst lauscht nur auf `127.0.0.1`. Siehe [Den Dienst aus dem Container erreichen](installation-ki.md#den-dienst-aus-dem-container-erreichen).

**„Der KI-Dienst kennt das Modell … nicht.“** Das Modell ist beim Dienst nicht geladen (`ollama pull …`), der Name ist anders geschrieben als beim Anbieter (bei OpenRouter etwa mit Präfix wie `qwen/…`) oder die Basis-URL endet nicht auf `/v1` (bei OpenRouter `/api/v1`).

**„Die Antwort des KI-Dienstes passt nicht zum Belegschema.“** Das Modell hat kein gültiges JSON mit den Belegfeldern geliefert. Erneut auslesen hilft manchmal; sonst ein größeres oder ein anderes Vision-Modell wählen. Der Beleg wird nicht gebucht, die Felder füllst du von Hand aus.

## Backup

**`systemctl --user enable haben-backup.timer` findet die Unit nicht.** Der Timer gehört nach `~/.config/systemd/user/`, nicht ins Quadlet-Verzeichnis; `haben-backup.container` dagegen ins Quadlet-Verzeichnis, daraus erzeugt Podman `haben-backup.service`. Danach `systemctl --user daemon-reload`.

## Weitere Hilfe

Nicht dabei? Frag im Forum `#hilfe` auf [Discord](https://discord.gg/CT2GQytSYH) oder unter [Q&A in den Discussions](https://github.com/Speicherstadt/haben/discussions/categories/q-a), wenn die Antwort für andere auffindbar bleiben soll; ist es ein Fehler in Haben, wird daraus ein Issue.

Weiter: [Erste Schritte](einrichtung.md) · [Entwicklung](entwicklung.md) · [Zurück zur Übersicht](ueberblick.md)
