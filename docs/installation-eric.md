---
title: "ERiC einbinden, auch auf arm64"
description: >-
  Die ELSTER-Bibliothek ERiC in Haben einbinden: herunterladen, in den Container bringen und was auf Rechnern
  mit arm64 gilt.
---

# ERiC einbinden

ERiC ist die Bibliothek der Finanzverwaltung für ELSTER. Sie ist kostenlos, darf aber nicht mit Haben weitergegeben werden. Deshalb lädt Haben sie auf deinen Wunsch direkt von `download.elster.de` auf deinen Server, nur den Teil für Linux x86_64 (rund 300 MB). Mit dem Download stimmst du den [Nutzungsbedingungen von ERiC](https://www.elster.de/elsterweb/entwickler/infoseite/eric) zu.

| Weg | So geht's |
| --- | --- |
| Per Knopf | **Einstellungen › ELSTER › ERiC**: Version prüfen, den Nutzungsbedingungen zustimmen, **Herunterladen und einrichten**. Der Download läuft im Hintergrund; danach prüft und sendet Haben ohne Neustart über ERiC |
| Beim Start | `ERIC_AUTO_INSTALL=ja` in `.env` bzw. `haben.env`. Fehlt ERiC, lädt der Container es vor dem Start der App; schlägt das fehl, startet die App trotzdem (simuliert) |
| Auf der Kommandozeile | `docker compose exec app bun /app/packages/elster/src/install-cli.ts --lizenz-akzeptiert [Version]` bzw. `podman exec haben-app …` |

- **Prüfsumme:** Mit `ERIC_SHA256` legst du die erwartete Prüfsumme fest, etwa die einer Installation, der du schon vertraust; weicht der Download ab, installiert Haben ihn nicht.
- **Speicher:** ERiC landet im Volume `eric` bzw. `haben-eric`; während der Installation braucht es kurz rund 800 MB frei.
- **Version:** Die Version, die Haben vorschlägt, ist die zuletzt bekannte; die aktuelle steht auf der Infoseite. Die Finanzverwaltung stellt alte Versionen nach einiger Zeit ab, und Vordrucke eines neuen Jahres brauchen meist eine neue Version. Dann die neue Versionsnummer eintragen und erneut laden.
- **Hersteller-ID und Datenschutzhinweise:** Zum Prüfen und Übermitteln brauchst du zusätzlich eine eigene Hersteller-ID; ERiC nimmt die frühere Test-Hersteller-ID nicht mehr an. Vor der ersten Nutzung bestätigst du außerdem unter **Einstellungen › ELSTER › ERiC** die Datenschutzhinweise der Finanzverwaltung, wie es der ERiC-Lizenzvertrag verlangt. Siehe [ELSTER einrichten](einrichtung-elster.md), dort auch, wer bei Haben als Hersteller gilt.

Lieber von Hand? Entpacke das Paket auf dem Host nach `/opt/eric`, sodass `/opt/eric/lib/libericapi.so` und `/opt/eric/lib/plugins/` existieren (bei älteren ERiC-Versionen `lib/plugins2/`), und binde es ein. `ERIC_HOME` hat Vorrang vor dem heruntergeladenen ERiC.

| | Compose | Quadlet |
| --- | --- | --- |
| Verzeichnis mounten | in `compose.override.yml` beim Dienst `app` unter `volumes` `- /opt/eric:/opt/eric:ro` eintragen (Beispiel in der [Beispiel-Override-Datei](installation-docker.md#beispiel-override-datei)) | in `haben-app.container` die Zeile `Volume=/opt/eric:/opt/eric:ro` einkommentieren |
| Variable | `ERIC_HOME=/opt/eric` in `.env` | `ERIC_HOME=/opt/eric` in `haben.env` einkommentieren |
| Neu starten | `docker compose up -d` | `systemctl --user daemon-reload && systemctl --user restart haben-app` |

Ohne ERiC prüft und sendet Haben nur simuliert; die Oberfläche zeigt „Senden ist noch nicht eingerichtet“, und nichts geht an das Finanzamt.

Ob ERiC lädt, zeigt `docker compose exec app haben eric pruefen` bzw. `podman exec haben-app haben eric pruefen`, etwa nach einem Update von Haben oder ERiC und nach dem Einbinden von Hand. Der Befehl braucht weder Zertifikat noch Netz und sendet nichts: ERiC prüft eine erfundene Voranmeldung und die Anfragen an das Postfach.

- **Ausgabe:** Version und Pfad von ERiC, ob ERiC die Hersteller-ID annimmt, und je Prüfung der Code von ERiC. Fehlt die Bibliothek, das Plugin der Voranmeldung oder die Hersteller-ID, nennt er genau das.
- **Für Skripte:** `--json` gibt dasselbe als JSON aus; der Exit-Code ist nur 0, wenn alles durchläuft.

## ELSTER auf arm64

Die x86_64-Laufzeit lohnt sich erst mit eigener Hersteller-ID: ERiC verlangt sie schon fürs Prüfen, zum Senden kommt die Zertifikatsdatei dazu ([ELSTER einrichten](einrichtung-elster.md#was-du-brauchst)).

ERiC gibt die Finanzverwaltung nur als fertige Bibliothek heraus, für Server nur für Linux x86_64; selbst übersetzen lässt sie sich nicht.

Auf einem arm64-Server (Raspberry Pi, Ampere, Jetson) läuft Haben trotzdem nativ: Emuliert wird nur der kurzlebige Kindprozess, der für jede Prüfung und Übermittlung ERiC lädt. `ERIC_WORKER_COMMAND` startet ihn mit QEMU als x86_64-Prozess, mit Bun und den Bibliotheken aus dem amd64-Image derselben Haben-Version.

Das ist deutlich langsamer, rund 25 Sekunden je Aufruf statt einer. Für gelegentliche Meldungen reicht das; nach 120 Sekunden bricht Haben einen Aufruf ab.

1. **QEMU besorgen:** ein statisch gebautes `qemu-x86_64` (User-Mode) ab Version 9; mit 8.2 stürzt Bun schon beim Start ab. Debian ab 13 hat es im Paket `qemu-user` (`/usr/bin/qemu-x86_64`), Alpine ab 3.20 im Paket `qemu-x86_64`, ältere Systeme wie Ubuntu 24.04 nur 8.2 in `qemu-user-static`.

   Das Programm aus dem Debian-Paket läuft auch dort, z. B. mit `apt-get download qemu-user` in einem Container mit `debian:trixie` und `dpkg-deb -x`.
2. **Laufzeit anlegen:** auf dem Host als root, mit derselben Version wie das App-Image. Das Skript kommt vom Tag dieser Version, damit Skript und App zusammenpassen:

    ```sh
    VERSION=x.y.z   # Version deines App-Images
    curl -O https://raw.githubusercontent.com/Speicherstadt/haben/v$VERSION/deploy/eric-x86_64/einrichten.sh
    sudo QEMU=/pfad/zu/qemu-x86_64 sh einrichten.sh $VERSION /opt/haben-x86_64
    ```

    Das Skript startet QEMU zuerst in einem leeren chroot: Nur ein statisch gebautes QEMU läuft dort, wie später im Container. Dann lädt es das amd64-Image von Haben, entpackt es nach `/opt/haben-x86_64/root` (rund 730 MB), kopiert QEMU daneben und legt `worker.sh` an, den Befehl für `ERIC_WORKER_COMMAND`.

3. **In der App einbinden** und neu starten:

    | | Compose | Quadlet |
    | --- | --- | --- |
    | Verzeichnis mounten | in `compose.override.yml` beim Dienst `app` unter `volumes` `- /opt/haben-x86_64:/opt/haben-x86_64:ro` eintragen (Beispiel in der [Beispiel-Override-Datei](installation-docker.md#beispiel-override-datei); der [Compose-Generator](compose-generator.md) erzeugt Mount und Variable) | in `haben-app.container` die Zeile `Volume=/opt/haben-x86_64:/opt/haben-x86_64:ro` einkommentieren |
    | Variable | `ERIC_WORKER_COMMAND=/opt/haben-x86_64/worker.sh` in `.env` | `ERIC_WORKER_COMMAND=/opt/haben-x86_64/worker.sh` in `haben.env` einkommentieren |
    | Neu starten | `docker compose up -d` | `systemctl --user daemon-reload && systemctl --user restart haben-app` |

4. **ERiC laden** wie oben unter [ERiC einbinden](#eric-einbinden); mit `ERIC_WORKER_COMMAND` bietet Haben den Download auch auf arm64 an. Danach zeigt `haben eric pruefen`, ob ERiC unter QEMU lädt; ohne `ERIC_WORKER_COMMAND` endet er auf arm64 mit „ERiC gibt es nur für Linux x86_64: auf arm64 ERIC_WORKER_COMMAND setzen (ELSTER auf arm64).“

Ausprobiert sind so bisher Prüfen und Postfach mit echtem ERiC. **Eine echte Übermittlung an ELSTER unter QEMU hat noch niemand getestet.** Der Weg ist derselbe wie beim Prüfen, nur mit Zertifikat und Netz. Prüfe deine erste Meldung danach im ELSTER-Portal.

Nach jedem Update von Haben `einrichten.sh` mit der neuen Version wiederholen. `worker.sh` vergleicht beide Versionen und startet nicht, wenn sie verschieden sind; Haben zeigt dann „x86_64-Laufzeit für ERiC ist Version …“ an.
