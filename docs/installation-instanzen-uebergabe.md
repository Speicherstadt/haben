---
title: "Instanzen übergeben, mit SSO und löschen"
description: >-
  Export zur Übergabe, das Werkzeug aktualisieren, Instanzen mit SSO, eine Instanz löschen und das
  Firmenportal regelmäßig abgleichen.
---

# Übergeben, SSO und löschen

Die Befehle laufen im Checkout des [Werkzeugs](installation-instanzen-werkzeug.md); mit Quadlets gelten [diese Unterschiede](installation-instanzen-werkzeug.md#mit-podman-quadlets).

## Export zur Übergabe

Sichere zuerst die Schlüssel und das Backup an einem zweiten Ort. Für das Instanzen-Werkzeug müssen App und Datenbank laufen. Bei der Übergabe bleibt die App im Nur-Lese-Modus erreichbar. Wenn du stattdessen von Hand mit `haben export` arbeitest, halte die App für die Übergabe an.

Die App muss den Nur-Lese-Modus in `haben status --json` bestätigen und `haben export` unterstützen. Bei älteren Instanzen brauchst du auch die aktuelle `deploy/compose.yml` für `HABEN_READONLY`. Einen Hinweis für die Nutzer kannst du vor dem Sperren mit `HABEN_READONLY_HINWEIS` in der `.env` hinterlegen.

Das Werkzeug prüft die feste App-Version vor dem Neustart. Für den Export müssen die Compose-Dateien zu den laufenden Containern passen und Datenbank und Belege in den üblichen Volumes liegen. Plane während der Übergabe keine Updates oder manuellen Änderungen ein.

Sperren, Entsperren, Export und Löschen schließen für dieselbe Instanz auch gleichzeitige Aufrufe von `update`, `firmen`, `backup-zeit` und den Abgleich von `portal` aus. Nach einem Abbruch prüfst du, ob noch ein Befehl läuft, bevor du ein zurückgebliebenes leeres Verzeichnis `.betrieb-firma1` unter der Basis entfernst.

1. `bun deploy/instanzen/haben-instanzen.ts sperren firma1` lässt den Kunden weiter lesen. Mit `entsperren firma1` erlaubst du wieder Änderungen.
2. `bun deploy/instanzen/haben-instanzen.ts export firma1 ~/uebergabe-firma1` braucht ein leeres Verzeichnis außerhalb der Instanz. Der Benutzer mit der ID 1000 im Container muss dort schreiben dürfen. Die Dateien haben den Modus `0600`. Starte das Werkzeug mit der ID 1000 oder als root, damit es die Archive auf dem Host lesen kann.

    Als root legst du das Verzeichnis vorher mit `install -d -m 700 -o 1000 <verzeichnis>` an, sonst gehört es root und der Container kann nicht schreiben. Die Archive sind **unverschlüsselt**. Das Werkzeug prüft mit `unzip` (mit ZipInfo) jedes ZIP und vergleicht die SHA-256-Prüfsummen. Fehlen Belege, nennt sie `FEHLER.txt` im Archiv.
3. Übergib die Archive verschlüsselt. Lass das Verzeichnis bis zum Löschen unverändert. Nach dem Entsperren, einem Containerwechsel oder geänderten Einstellungen musst du erneut sperren und exportieren.
4. Erst danach löscht `bun deploy/instanzen/haben-instanzen.ts loeschen firma1 --ja` die Container, Datenvolumes, das Instanzverzeichnis und den Eintrag im gemeinsamen Caddy. Der Befehl prüft die Archive erneut. Er ist für Instanzen aus `neu` mit der üblichen Volume-Aufteilung gedacht. Zusätzliche Dateien im Verzeichnis musst du vorher sichern und verschieben.

Export und Backup-Repository bleiben erhalten. Die `.env` mit `RESTIC_PASSWORD`, `ENCRYPTION_KEY` und `STORAGE_ENCRYPTION_KEY` löscht der Befehl: Ohne deine Kopie der Schlüssel ist das Backup wertlos. Kläre vorher, wer die Daten für die [Aufbewahrung](exporte-aufbewahrung.md#aufbewahrung) behält. Das lokale Backup-Volume belegt weiter den Projektnamen. Bei eigenem Proxy entfernst du Block und Netz [von Hand](#instanz-löschen).

## Werkzeug aktualisieren

Wechsle im Checkout zum letzten Release-Tag, danach bringt `update` die Instanzen auf diesen Tag. Ihre `compose.yml` bleibt dabei, bis du sie aus `deploy/` neu kopierst.

```sh
cd ~/haben-werkzeug
RELEASE=$(curl -fsSL -o /dev/null -w '%{url_effective}' https://github.com/Speicherstadt/haben/releases/latest)
TAG=${RELEASE##*/}
git fetch --depth 1 origin "refs/tags/$TAG" && git switch --detach FETCH_HEAD
```

Auch der gemeinsame Caddy behält seine `proxy/compose.yml` und sein `proxy/Caddyfile`. Fehlt in `compose.yml` unter `ports` die Zeile `- "443:443/udp"`, bleibt der Browser bei HTTP/2.

Für HTTP/3 trägst du die Zeile ein, setzt in `Caddyfile` vor `import sites/*.caddy` die globalen Optionen vom Anfang von `deploy/Caddyfile` (`servers { 0rtt off }`, braucht Caddy 2.11) und hebst den Caddy auf die Version des Checkouts an; alle Instanzen sind dabei einige Sekunden nicht erreichbar:

```sh
bun deploy/instanzen/haben-instanzen.ts update --caddy
```

## Mit SSO

Jede Instanz ist ein eigener Client beim Anmeldedienst und bekommt eigene Gruppen, `haben-<name>-inhaber`, `haben-<name>-steuerberatung` und `haben-<name>-vertrieb` (nur nötig für [Angebote und Rechnungen](steuerberatung.md#angebote-und-rechnungen)). Teilten sich Instanzen dieselben Gruppennamen, wäre jedes Mitglied der Inhaber-Gruppe Inhaber in allen Firmen.

Bei App-Rollen verwendest du die Gruppennamen als Rollenwerte. Für das Firmenportal legst du in dessen App-Registrierung die Inhaber-Rollen der einzelnen Firmen mit denselben Werten an und weist sie den jeweiligen Inhabern zu.

Nach `neu` nennt das Werkzeug die Gruppen und die Redirect-URI `https://<domain>/api/auth/callback/oidc`. Richte für jede Instanz eine eigene `client_id` und ein eigenes Secret ein (siehe [Authelia konfigurieren](installation-sso.md#authelia-konfigurieren)). Mit `pass show haben/firma1 | bun … --oidc-client-secret-stdin` gibst du das Secret aus dem Passwortmanager weiter.

## Instanz löschen

> [!WARNING]
> `docker compose down -v` entfernt alle Volumes der Instanz: Datenbank, Belege und, solange `RESTIC_REPOSITORY` nicht auf ein zweites System zeigt, auch das Backup. Sichere vorher den Jahresexport jedes Jahres, auf einmal mit [`haben export`](installation-fuer-andere.md#alle-jahre-exportieren), und ein Backup an einem zweiten Ort ([Repository auf einem zweiten System](installation-backup-ziel.md#repository-auf-einem-zweiten-system)).
>
> Bücher und Aufzeichnungen bewahrst du 10 Jahre auf, Buchungsbelege 8 Jahre (§ 147 Abs. 3 AO, siehe [Aufbewahrung](exporte-aufbewahrung.md#aufbewahrung)).

1. Im Verzeichnis der Instanz `docker compose down -v`, dann das Verzeichnis löschen. Liegen exportierte Archive darin, verschiebe sie vorher.
2. `bun deploy/instanzen/haben-instanzen.ts entfernen <name>`: entfernt ihren Eintrag und ihr Netz aus dem gemeinsamen Caddy, ohne ihn neu aufzubauen. Mit `--eigener-proxy` nimmst du stattdessen Block und Netz aus deinem Proxy, baust ihn neu auf und löschst das Netz mit `docker network rm haben-proxy-<name>`.

## Firmenportal regelmäßig abgleichen

Damit eine neue Farbe, ein neues Logo oder, falls eingeschaltet, der Stand bei [überfälligen Rechnungen und Fristen](installation-firmenportal.md#überfällige-rechnungen-und-nächste-frist) ohne Zutun im [Firmenportal](installation-firmenportal.md#firmenportal) erscheint, lässt du `portal` etwa stündlich laufen, mit cron (`crontab -e` als der Nutzer, der Docker bedienen darf):

```sh
0 * * * * cd ~/haben-werkzeug && ~/.bun/bin/bun deploy/instanzen/haben-instanzen.ts portal > /dev/null
```

Oder mit einem systemd-Timer, `~/.config/systemd/user/haben-portal.service` und `haben-portal.timer`, danach `systemctl --user enable --now haben-portal.timer` (und `loginctl enable-linger`):

```ini
# haben-portal.service
[Service]
Type=oneshot
WorkingDirectory=%h/haben-werkzeug
ExecStart=%h/.bun/bin/bun deploy/instanzen/haben-instanzen.ts portal

# haben-portal.timer
[Timer]
OnCalendar=hourly
Persistent=true

[Install]
WantedBy=timers.target
```

cron und systemd kennen den `PATH` deiner Shell nicht, deshalb der volle Pfad zu `bun`, und `HABEN_INSTANZEN` kommt dort nicht an: Liegen die Instanzen nicht unter `~/haben`, hängst du `--basis <pfad>` an. Fehler schreibt `portal` auf die Fehlerausgabe; sie stehen in der Mail von cron bzw. in `journalctl --user -u haben-portal`.
