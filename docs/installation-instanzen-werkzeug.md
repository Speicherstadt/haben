---
title: "Instanzen mit dem Werkzeug anlegen"
description: >-
  Instanzen mit dem Werkzeug von Haben anlegen, aktualisieren und prüfen, auch mit Podman Quadlets und mit
  Ausgabe für Programme.
---

# Mit dem Werkzeug

`deploy/instanzen/haben-instanzen.ts` verwaltet die Instanzen auf deinem Server. Es läuft mit [Bun](https://bun.com) direkt aus einem Checkout des Repositorys, ohne `bun install`, und braucht Docker mit Compose 2.23 oder neuer (oder [Podman](#mit-podman-quadlets)):

```sh
RELEASE=$(curl -fsSL -o /dev/null -w '%{url_effective}' https://github.com/Speicherstadt/haben/releases/latest)
TAG=${RELEASE##*/}
git clone --depth 1 --branch "$TAG" https://github.com/Speicherstadt/haben.git ~/haben-werkzeug
cd ~/haben-werkzeug
bun deploy/instanzen/haben-instanzen.ts neu firma1 firma1.example.de
bun deploy/instanzen/haben-instanzen.ts neu firma2 firma2.example.de
```

Jede Instanz bekommt eine feste Version: das neueste Release laut GitHub, bei einem Checkout auf einem Release-Tag diesen Tag, mit `--version x.y.z` eine bestimmte. Sie steht als `image:` je Dienst in `compose.override.yml`.

Ein `docker compose up -d` startet so immer diese Version, auch wenn auf dem Server schon ein neueres Image liegt; eine neue Version mit ihren Migrationen kommt nur mit `update`, nach dem Backup.

Danach liegt unter `~/haben` (anders mit `--basis` oder `HABEN_INSTANZEN`):

```
~/haben/
  proxy/                   # gemeinsamer Caddy für alle Instanzen, eine Datei je Domain in sites/
  firma1/
    compose.yml            # unverändert aus deploy/
    compose.override.yml   # feste Version, eigener Caddy aus, eigenes Netz zum Proxy, ohne FinTS
    .env                   # eigene Schlüssel, Rechte 600
  firma2/
    …
  firmenportal/            # nur nach portal
```

| Befehl | Was es tut |
| --- | --- |
| `neu <name> <domain>` | Legt Verzeichnis, `.env` mit eigenen Zufallswerten und den Eintrag im gemeinsamen Caddy an, startet Datenbank und App mit [getrennten Datenbankrollen](installation-konfiguration.md#getrennte-datenbankrollen) und nennt den Einrichtungscode. Die Images der Version lädt es vorher. Der Name besteht aus a–z, 0–9 und `-` |
| `update [<name> …] [--neueste \| --version x.y.z]` | Aktualisiert die genannten Instanzen in alphabetischer Reihenfolge, ohne Namen alle. Beispiel für eine Testinstanz mit fester Version ist `update firma1 --version 1.2.3`. Ein unbekannter Name bricht vor der ersten Änderung ab |
| `update --caddy` | Hebt den gemeinsamen Caddy auf die feste Version dieses Checkouts an; alle Instanzen sind dabei einige Sekunden nicht erreichbar |
| `status` | Je Instanz laufende und eingetragene Version, Erreichbarkeit, ERiC, Speicher und letzte erfolgreiche Sicherung. Nennt eine Instanz oder der gemeinsame Caddy ein Image von Haben oder Caddy ohne feste Version, etwa `latest`, warnt es; `update` bzw. `update --caddy` trägt eine ein |
| `liste` | Name, Domain und Verzeichnis |
| `sperren <name>`, `entsperren <name>` | Schaltet den Nur-Lese-Modus der laufenden Instanz ein oder aus. Nur die App startet neu |
| `export <name> <verzeichnis>` | Schreibt und prüft die [Jahresarchive](exporte-jahresarchiv.md#jahresexport) aller Jahre mit Daten |
| `loeschen <name> --ja` | Löscht die gesperrte Instanz nach dem [Export zur Übergabe](installation-instanzen-uebergabe.md#export-zur-übergabe). Das Backup bleibt erhalten |
| `entfernen <name>` | Räumt nach dem Löschen einer Instanz den gemeinsamen Caddy auf, siehe [Instanz löschen](installation-instanzen-uebergabe.md#instanz-löschen) |
| `firmen [<name> …]` | Schreibt die Liste für [Firma wechseln](installation-instanzen-von-hand.md#firma-wechseln) in die `.env` der Instanzen und startet laufende Apps neu |
| `backup-zeit <name> HH:MM` | Ändert die Uhrzeit des täglichen Backups einer Instanz (`BACKUP_TIME` in der `.env`) und startet nur den Dienst `backup` neu; App und Datenbank laufen weiter. Läuft die Instanz nicht, ändert er nur die `.env`. Warum man die Zeiten verteilt, steht unter [Uhrzeit des Backups ändern](installation-backup.md#uhrzeit-des-backups-ändern) |
| `portal [<domain> --oidc-…]` | Richtet beim ersten Aufruf das [Firmenportal](installation-firmenportal.md#firmenportal) ein und gleicht es danach mit den Instanzen mit SSO ab, auf Wunsch samt [überfälligen Rechnungen und nächster Frist](installation-firmenportal.md#überfällige-rechnungen-und-nächste-frist) |

Bei `update` folgen auf das Backup die neue Version in `compose.override.yml`, das Laden der Images und `up -d`. Das Werkzeug wartet auf eine gesunde App. Gestoppte Instanzen überspringt es. Lässt sich die Version nicht laden, steht wieder die alte in der Datei. Beim ersten Fehler hält es an ([Update zurücknehmen](installation-updates.md#update-zurücknehmen)).

Vor `update` wechselst du im Checkout zum letzten Release-Tag, siehe [Werkzeug aktualisieren](installation-instanzen-uebergabe.md#werkzeug-aktualisieren).

Eine ältere Version als die einer ausgewählten laufenden Instanz lehnt das Werkzeug vorab ab. Das gilt auch, wenn weder die App noch die Dateien eine feste Version nennen. Nur bei `latest` nimmt es dann ohne Versionsangabe das neueste Release.

Alle Optionen nennt `bun deploy/instanzen/haben-instanzen.ts --help`. Die wichtigsten für `neu`:

| Option | Wirkung |
| --- | --- |
| `--version x.y.z`, `--neueste` | trägt diese Version bzw. das neueste Release fest ein, siehe oben; ohne beide gilt `--neueste` |
| `--hersteller-id ID` | setzt `ELSTER_HERSTELLER_ID`; ohne bleibt sie leer |
| `--fints-produkt-id NR` | setzt eine [eigene Registrierungsnummer für FinTS](installation-fints.md#eigene-nummer). Ohne die Option bleibt FinTS aus, weil der Abruf für andere eine [Registrierung bei der BaFin](installation-fints.md#kontoabruf-über-fints) braucht |
| `--firmenname NAME` | Name dieser Instanz in der Liste von `firmen` (Vorgabe: der Name der Instanz) |
| `--betreiber-name NAME`, `--betreiber-support-url URL`, `--betreiber-impressum-url URL`, `--betreiber-datenschutz-url URL` | „Betrieben von NAME“ mit Links in Navigation und Anmeldeseite, siehe [Für andere betreiben](installation-fuer-andere.md#für-andere-betreiben) |
| `--backup-zeit HH:MM` | setzt `BACKUP_TIME`, die Uhrzeit des täglichen Backups (Vorgabe 03:15), siehe [Uhrzeit des Backups ändern](installation-backup.md#uhrzeit-des-backups-ändern) |
| `--eric-home PFAD` | bindet ein von Hand entpacktes ERiC ein, siehe [Weitere Punkte](installation-instanzen-von-hand.md#weitere-punkte) |
| `--eigener-proxy` | kein gemeinsamer Caddy: legt nur das Netz `haben-proxy-<name>` an und gibt den Block für deinen Proxy aus. Trag das Netz in die Compose-Datei deines Proxys ein wie unter [Von Hand](installation-instanzen-von-hand.md#von-hand) und leite an `haben-<name>:3000` weiter |
| `--sso --oidc-issuer URL --oidc-client-id ID` | nur [Single Sign-on](installation-sso.md), siehe [Mit SSO](installation-instanzen-uebergabe.md#mit-sso). Das Clientsecret kommt mit `--oidc-client-secret-file PFAD` oder `--oidc-client-secret-stdin`, nie als Argument |
| `--oidc-groups-claim NAME` | setzt `OIDC_GROUPS_CLAIM` bei `neu --sso` und beim ersten `portal`. Die Vorgabe ist `groups`. Für [App-Rollen in Microsoft Entra ID](installation-sso.md#scopes-und-andere-anbieter) verwende `--oidc-groups-claim roles` |
| `--nicht-starten` | legt nur die Dateien an, etwa um `.env` vor dem Start zu ergänzen; das Werkzeug nennt die Befehle für den ersten Start |

`AUTH_SECRET`, `ENCRYPTION_KEY` und `RESTIC_PASSWORD` jeder Instanz sicherst du zusätzlich an einem zweiten Ort, siehe [Backup und Wiederherstellen](installation-backup.md#backup-und-wiederherstellen). Weitere Einstellungen trägst du in die `.env` der Instanz ein und startest sie mit `docker compose up -d` in ihrem Verzeichnis neu; das Werkzeug liest die Werte nur aus dieser Datei, nicht aus der Shell.

Jede Instanz hat ein eigenes Netz zum Proxy, damit keine App eine andere am Proxy vorbei erreicht. `neu` und `entfernen` lassen die übrigen Instanzen dabei erreichbar. Entsteht der Caddy-Container neu, etwa nach einem neuen Image oder einem Neustart von Docker, sind alle Instanzen einige Sekunden nicht erreichbar.

`update`, `status` und `liste` erfassen auch Instanzen, die du [von Hand](installation-instanzen-von-hand.md#von-hand) angelegt hast. `update` trägt auch bei ihnen die Version in `compose.override.yml` ein und legt die Datei an, wenn sie fehlt.

## Mit Podman Quadlets

Mit `--quadlets` bei der ersten Instanz laufen alle Instanzen dieser Basis rootless unter Podman und `systemd --user` statt unter Docker. Danach erkennt das Werkzeug das selbst; beides unter einer Basis geht nicht.

```sh
loginctl enable-linger
bun deploy/instanzen/haben-instanzen.ts neu firma1 firma1.example.de --quadlets
```

Es braucht Podman 5.0 oder neuer und die Ports 80 und 443 für einen normalen Nutzer ([Freigabe](installation.md#voraussetzungen)). Läuft auf dem Server schon ein Caddy, etwa `haben-caddy` einer einzelnen Installation oder der einer anderen Basis, nimm `--eigener-proxy`. Die einzelne Installation bleibt unberührt, das Werkzeug übernimmt sie aber nicht.

| Was | Wo |
| --- | --- |
| Einstellungen | `~/haben/firma1/haben.env` und `backup.env`. Werte ohne Anführungszeichen; danach `systemctl --user restart haben-firma1-app` |
| Units | `haben-firma1-*` in `~/.config/containers/systemd`, der Timer des Backups in `~/.config/systemd/user` |
| Schlüssel | Podman-Secrets `haben-firma1-*`, nicht in Dateien. Anzeigen: `podman secret inspect --showsecret haben-firma1-encryption-key` |
| Protokoll | `journalctl --user -u haben-firma1-app` |
| Ports 80 und 443 | `haben-proxy-caddy.socket` in `~/.config/systemd/user` |

Die Befehle sind dieselben, mit diesen Unterschieden:

- `portal` gibt es nur mit Compose. Das [Firmenportal](installation-firmenportal.md#firmenportal) richtest du von Hand ein, ebenfalls mit Compose.
- Ein Name darf nicht `app`, `db`, `backup`, `caddy`, `migration` oder `system` heißen, nicht darauf enden (`x-db`) und nicht mit `proxy-` beginnen.
- `export` braucht weder root noch die Benutzer-ID 1000. Geänderte Units liest du vorher mit `systemctl --user daemon-reload` ein und startest die App neu.
- `loeschen` lässt neben dem Backup auch das Secret `haben-<name>-restic-password` stehen, alle anderen Secrets der Instanz löscht es, auch selbst angelegte wie `haben-<name>-storage-key`. Das Backup nützt dir nur zusammen mit deiner Kopie der Schlüssel.
- `backup-zeit` und `--backup-zeit` ändern den Timer, nicht `BACKUP_TIME`.
- `update` ändert in den Units nur die Version. Neues aus den Vorlagen in `deploy/quadlet` überträgst du selbst.
- In den übrigen Anleitungen für Quadlets, etwa zum [Zurücknehmen eines Updates](installation-updates.md#update-zurücknehmen), heißt `haben-…` hier `haben-<name>-…` und `~/.config/haben` hier `~/haben/<name>`. Der gemeinsame Caddy heißt `haben-proxy-caddy`, sein Caddyfile liegt in `~/haben/proxy`. Statt `:latest` nimmst du in den Befehlen die Version aus `Image=` der Unit. Zum Aktualisieren nimmst du den Befehl `update`.
- Einen gemeinsamen Caddy aus 0.20.0 lässt das Werkzeug, wie er ist. Er zeigt Haben [für alle Besucher dieselbe Adresse](installation-probleme.md#netz-und-reverse-proxy), bis du ihn umstellst.
- [Von Hand](installation-instanzen-von-hand.md#von-hand) angelegte Quadlets erfasst das Werkzeug nicht.

## Ausgabe für Programme

`neu`, `status` und `liste` liefern mit `--json` ein Objekt mit `schema: 1` auf der Standardausgabe. Meldungen gehen an die Fehlerausgabe. Prüfe den Exit-Code, bei Fehlern ist er ungleich 0.

- `neu` liefert `name`, `domain`, `verzeichnis`, `version`, `gestartet` und `einrichtungscode` (ohne Code `null`). Halte den Code geheim. Ist die App gestartet, aber das Startprotokoll nicht lesbar, liefert das Werkzeug `gestartet: true`, `einrichtungscode: null` und Exit-Code 1. Prüfe dann im Instanzverzeichnis `docker compose logs app`, mit Quadlets `journalctl --user -u haben-<name>-app`.
- `liste` liefert unter `instanzen` je Instanz `name`, `domain` und `verzeichnis`.
- `status` ergänzt je Instanz `zustand` (`laeuft`, `gestoppt`, `neustart` oder `fehler`), die Version `eingetragen`, `erreichbar`, `httpStatus` und unter `app` die Antwort von `haben status --json`. Ohne Antwort steht dort `null`. Scheitert eine Abfrage bei Docker oder Podman, bekommst du trotzdem die übrigen Ergebnisse.
