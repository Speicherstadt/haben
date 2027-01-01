---
title: "Haben aktualisieren und Updates zurücknehmen"
description: >-
  Haben aktualisieren, ein Update zurücknehmen, PostgreSQL auf eine neue Hauptversion bringen und das Update
  auf das Journal.
---

# Updates

## Updates

**Dauerbelege aus Versionen vor 0.17.0:** Ist an einer Vorlage noch ein Privatanteil in Prozent gespeichert, starte Haben einmal mit Version 0.17.0 oder 0.18.0 (Version fest eintragen wie unter [Update zurücknehmen](#update-zurücknehmen)).

Beim Start stellt diese Version den Privatanteil auf eine Entnahmezeile um. Danach kannst du auf die aktuelle Version aktualisieren. Das gilt auch beim Einspielen eines Backups aus der Zeit vor 0.17.0.

Welche Version die neueste ist, zeigt **Einstellungen › Prüfung und Betrieb › Version**. Vor jedem Update ein Backup machen; nur damit lässt sich das Update zurücknehmen, siehe [Update zurücknehmen](#update-zurücknehmen).

Die Migrationen laufen beim Start der App; schlägt eine fehl, startet sie nicht, und der Grund steht im Log. Mit [Secrets als Dateien](installation-konfiguration.md#secrets-als-dateien) migriert vorher der Dienst `migrate`, der Grund steht dann in `docker compose logs migrate`. Mit Compose:

```sh
docker compose exec backup backup.sh   # Stand vor dem Update sichern
docker compose pull && docker compose up -d
```

Mit den Quadlets:

```sh
# Stand vor dem Update sichern. Scheitert das Backup, bleibt die alte Version
systemctl --user start haben-backup &&
podman pull docker.io/tristanteu/haben:latest docker.io/tristanteu/haben-db:latest docker.io/tristanteu/haben-backup:latest &&
systemctl --user restart haben-db haben-app
```

Für die Jahresarchive im Backup braucht eine ältere Installation einmal [ein weiteres Volume](installation-backup.md#jahresarchive-ohne-haben-lesen).

- **Automatisch:** Haben aktualisiert sich nicht selbst, außer du [richtest es mit Quadlets ein](#automatische-updates-mit-quadlets). Installationen mit Quadlets bis 0.20.0 [können es noch ohne Backup tun](#installationen-bis-0200).
- **Fester Stand:** Lade die Quadlet-Vorlagen mit `TAG=vx.y.z` und setze `Image=` in `haben-app.container`, `haben-db.container` und `haben-backup.container` jeweils auf den Image-Tag `x.y.z`.
- **Selbst gebautes Image:** `git pull`, `podman build -t haben -f Containerfile .` und `systemctl --user restart haben-app`.

Ein Update tauscht nur die Images. Lädst du neue Quadlet-Dateien wie `haben-app.container`, hole auch die `.volume`-Dateien, auf die sie verweisen (etwa `haben-eric-log.volume`), und führe danach `systemctl --user daemon-reload` und `systemctl --user restart haben-db haben-app` aus, mit Backup vorher. Eine neue `haben-caddy.container` braucht auch `haben-caddy.socket` und den neuen Anfang des `Caddyfile`, siehe [Alle Besucher haben dieselbe Adresse](installation-probleme.md#netz-und-reverse-proxy).

### Automatische Updates mit Quadlets

> [!WARNING]
> Neue Versionen kommen dann ungefragt, auch solche mit Hinweisen in der Release-Notiz, die du vorher lesen solltest. Scheitert eine Migration, steht Haben, bis du eingreifst.

Podman aktualisiert nur Container mit `AutoUpdate=registry` und macht selbst kein Backup. Mit diesen Schritten läuft es vor jedem Update:

1. Das Backup zur Bedingung machen und das Update hinter das tägliche Backup um 03:15 legen:

    ```sh
    mkdir -p ~/.config/systemd/user/podman-auto-update.{service,timer}.d
    cat > ~/.config/systemd/user/podman-auto-update.service.d/haben-backup.conf <<'EOF'
    [Unit]
    Requires=haben-backup.service
    After=haben-backup.service

    [Service]
    # podman auto-update erfasst nur laufende Container, das Backup läuft bloß kurz
    ExecStartPre=/usr/bin/podman pull docker.io/tristanteu/haben-backup:latest
    EOF
    cat > ~/.config/systemd/user/podman-auto-update.timer.d/haben-backup.conf <<'EOF'
    [Timer]
    OnCalendar=
    OnCalendar=*-*-* 04:00:00
    EOF
    ```

    Das Backup hebt je Tag nur den letzten Stand auf. Liefe das Update vor dem täglichen Backup, wäre der Stand davor am selben Tag wieder gelöscht. Hast du die [Uhrzeit des Backups](installation-backup.md#uhrzeit-des-backups-ändern) geändert, nimm eine spätere am selben Tag.

2. In `haben-app.container` und `haben-db.container` unter `Image=` die Zeile `AutoUpdate=registry` eintragen.
3. Beides übernehmen und den Timer einschalten:

    ```sh
    systemctl --user daemon-reload
    systemctl --user start haben-backup && systemctl --user restart haben-db haben-app
    systemctl --user enable podman-auto-update.timer
    systemctl --user restart podman-auto-update.timer
    ```

Der Timer sichert und prüft täglich, auch wenn es nichts Neues gibt. Scheitert das Backup, fällt das Update aus, auch für andere Container dieses Nutzers. Von Hand startest du beides mit `systemctl --user start podman-auto-update`, denn `podman auto-update` allein macht kein Backup.

#### Installationen bis 0.20.0

Sie haben `AutoUpdate=registry` schon in beiden Dateien. Zeigt `systemctl --user is-enabled podman-auto-update.timer` „enabled“, aktualisiert Podman bisher ohne Backup. Hol dann Schritt 1 und 3 nach, oder lösche die beiden Zeilen und führe die ersten beiden Befehle aus Schritt 3 aus.

### PostgreSQL-Update

Die Datenbank läuft im Image `tristanteu/haben-db` (aus `deploy/db`): das offizielle `postgres:19` plus die Programme der älteren Versionen ab 16.

Findet der Container beim Start im Volume noch einen Datenbestand einer älteren Version, hebt er ihn mit `pg_upgrade` an und startet danach normal. Ein Update auf ein neues Postgres ist damit ein normales Update wie oben, mit Backup vorher. Das Upgrade dauert bei einer Buchhaltung meist unter einer Minute; im Log steht es so:

```text
haben-db: Aktualisiere die Datenbank von PostgreSQL 16 (/var/lib/postgresql/data) auf 19 (/var/lib/postgresql/data/19/docker) …
haben-db: Upgrade auf PostgreSQL 19 fertig. Der alte Bestand liegt unverändert in /var/lib/postgresql/data/16/docker;
```

Im Volume liegt danach je Version ein Verzeichnis, `16/docker` mit dem alten und `19/docker` mit dem neuen Bestand. `pg_upgrade` kopiert, der alte Bestand bleibt also unverändert erhalten und braucht noch einmal so viel Platz wie die Datenbank. Läuft Haben einwandfrei, kann er weg:

```sh
docker compose exec db rm -rf /var/lib/postgresql/data/16   # Compose
podman exec haben-db rm -rf /var/lib/postgresql/data/16     # Quadlets
```

Schlägt das Upgrade fehl, bricht der Container mit der Meldung von `pg_upgrade` ab und lässt alles, wie es war: Mit dem bisherigen Image (`image: postgres:16` beim Dienst `db` in `compose.override.yml`, `Image=docker.io/library/postgres:16` im Quadlet) startet die alte Datenbank wieder. Endet der Container mitten im Upgrade, beginnt es beim nächsten Start von vorn.

Ältere Fassungen von `haben-db` hielten nach einem solchen Abbruch den halben neuen Bestand für fertig: Haben startet dann nicht, oder es fehlen Daten. Das aktuelle Image meldet das beim Start:

```text
haben-db: In /var/lib/postgresql/data/19/docker liegt vermutlich der Rest eines abgebrochenen Upgrades, es können Daten fehlen.
haben-db: Der alte Bestand liegt in /var/lib/postgresql/data/16/docker. Was zu tun ist: docs/installation-updates.md, Abschnitt PostgreSQL-Update.
```

Nur bei dieser Meldung gehst du so vor. Nennt sie eine ältere Version als die des Images, etwa 18, startet die Datenbank erst danach wieder; nimm dann in den Befehlen diese Version statt 19.

- **Haben läuft nicht, oder es fehlen Daten:** Schieb den halben Bestand beiseite, dann läuft das Upgrade aus dem alten noch einmal. Dafür muss noch einmal so viel Platz frei sein, wie die Datenbank braucht. Was seit dem Abbruch gebucht wurde, fehlt danach in Haben und liegt nur noch in `19/halb`. Backups aus dieser Zeit bekommen einen [anderen Tag](installation-wiederherstellen.md#wenn-der-vergleich-abweicht).

    ```sh
    # Compose
    docker compose stop app db
    docker compose run --rm db mv /var/lib/postgresql/data/19/docker /var/lib/postgresql/data/19/halb
    docker compose up -d

    # Quadlets
    systemctl --user stop haben-app haben-db
    podman run --rm -v haben-db:/var/lib/postgresql/data docker.io/tristanteu/haben-db:latest mv /var/lib/postgresql/data/19/docker /var/lib/postgresql/data/19/halb
    systemctl --user start haben-app

    # Kubernetes
    kubectl -n haben scale deploy/haben --replicas=0
    kubectl -n haben exec haben-db-0 -- mv /var/lib/postgresql/19/docker /var/lib/postgresql/19/halb
    kubectl -n haben delete pod haben-db-0
    kubectl -n haben scale deploy/haben --replicas=1
    ```

    - **Unraid:** `haben` und `haben-db` stoppen, `/mnt/user/appdata/haben/db/19/docker` in `halb` umbenennen, erst `haben-db` starten, dann `haben`.
    - **Kubernetes, wenn der Pod der Datenbank nicht läuft:** `sts/haben-db` auf 0 setzen, den Claim `haben-db` zum Umbenennen in einen Hilfs-Pod einhängen, den Hilfs-Pod löschen und `sts/haben-db` wieder auf 1 setzen.

    Läuft Haben danach einwandfrei und fehlt nichts, was du seit dem Abbruch gebucht hast, kann `19/halb` weg.

- **Alle Daten sind da**, etwa weil du danach ein Backup eingespielt hast: Lösch auf demselben Weg nur `/var/lib/postgresql/data/19/docker/pg_upgrade_output.d` (in Kubernetes ohne `data/`), dann entfällt die Meldung.

Steht in deiner `compose.yml` bzw. `haben-db.container` noch `postgres:16` (Installationen bis Haben 0.2), ändert ein Update der Images daran nichts: Setz das Image des Dienstes `db` auf `tristanteu/haben-db:latest` oder hol die Datei einmal neu, mit Backup vorher.

### Update auf das Journal

Wer vor Version 0.7.0 gebucht hat, bei dem prüft Haben beim ersten Start nach dem Update einmal, ob die gesendeten Voranmeldungen, Zusammenfassenden Meldungen und Jahreserklärungen mit dem Journal übereinstimmen (wie der [Abgleich im Journal](buchhaltung-abgleich.md)).

Belege mit § 13b oder innergemeinschaftlichem Erwerb und Zahlungen auf Ausgangsrechnungen bei Ist, die vor dem Update gebucht wurden, liest Haben dabei mit der Bemessungsgrundlage, die eine heutige Buchung trüge; die gebuchten Zeilen bleiben unverändert, und eine Zahlung, die davon abweicht, meldet die Prüfung.

Stimmt alles, ändert sich nichts. **Bei einer Abweichung startet Haben nicht**; im Log stehen Jahr, Zeitraum und Befund mit beiden Beträgen, die Daten bleiben unverändert. Dann gibt es zwei Wege:

- **Auf der bisherigen Version bleiben**, bis das Jahr erklärt ist: das Image auf die letzte Version vor dem Update festsetzen (`tristanteu/haben:x.y.z`, mit Secrets als Dateien auch beim Dienst `migrate`; die Version nennt die Release-Notiz). Eine Berichtigung eines solchen Jahres geht nur mit dieser Version.
- **Die Abweichung übernehmen:** `HABEN_ABWEICHUNG_UEBERNEHMEN=2026` setzen (mehrere Jahre mit Komma) und neu starten. Gesendete Meldungen bleiben, wie sie sind; alles Offene rechnet aus dem Journal, und eine [berichtigte Voranmeldung](umsatzsteuer-abgeben.md#berichtigte-anmeldung) in diesem Jahr beginnt mit den gesendeten Werten. Die Befunde stehen im Änderungsprotokoll.

> [!WARNING]
> Kläre das vorher mit deiner Steuerberatung. Ergibt das Journal für ein gemeldetes Jahr etwas anderes, prüfe, ob die damals gemeldeten Werte unrichtig waren.
>
> Kann es dadurch zu einer Verkürzung von Steuern kommen oder ist es dazu gekommen und läuft die Festsetzungsfrist noch, ist das unverzüglich anzuzeigen und die Voranmeldung bzw. Erklärung zu berichtigen ([§ 153 Abs. 1 Satz 1 Nr. 1 AO](https://www.gesetze-im-internet.de/ao_1977/__153.html)).

## Update zurücknehmen

1. Vor dem Update ein Backup machen (`docker compose exec backup backup.sh` bzw. `systemctl --user start haben-backup`), wie unter [Updates](#updates).
2. Geht nach dem Update etwas schief: die vorherige Version fest eintragen, in `compose.override.yml` beim Dienst `app` und, mit [Secrets als Dateien](installation-konfiguration.md#secrets-als-dateien), auch beim Dienst `migrate` etwa `image: tristanteu/haben:x.y.z` (der [Compose-Generator](compose-generator.md) setzt den Tag für alle Dienste, die er erzeugt), im Quadlet `Image=docker.io/tristanteu/haben:x.y.z`.

    Bei einer Instanz aus dem [Werkzeug](installation-instanzen-werkzeug.md#mit-dem-werkzeug) stehen die Zeilen `image:` für `app`, `db`, `backup` und `restore` dort, sobald `neu` oder `update` sie eingetragen hat; du änderst bei allen vier die Version. `update --version` nimmt keine ältere Version, weil die Datenbank dann schon migriert ist.
3. Den Stand von vor dem Update einspielen, wie unter [Wiederherstellen](installation-wiederherstellen.md#wiederherstellen). Die Snapshot-ID zeigt `restore.sh` ohne Argument; `latest` passt nur, wenn seit dem Update kein Backup mehr lief.
4. Die App starten (`docker compose up -d` bzw. `systemctl --user daemon-reload && systemctl --user start haben-app`).
5. Backups, die seit dem Update entstanden sind, passen nicht mehr zur eingespielten Datenbank. Gib ihnen einen anderen Tag, siehe [Wenn der Vergleich abweicht](installation-wiederherstellen.md#wenn-der-vergleich-abweicht).

    Hast du auch das Backup-Image auf eine ältere Version gesetzt, fehlt seinen Ständen womöglich der Prüfwert. Nach dem nächsten Update meldet der Test-Restore sie als „Ohne Prüfwert“, wenn ältere Stände einen haben. Auch sie bekommen dann einen anderen Tag.

Nur das alte Image ohne das alte Backup reicht nicht: Die alte Version startet dann mit einer Datenbank, die schon migriert ist.
