---
title: "Backup auf einem zweiten System ablegen"
description: >-
  Das restic-Repository auf ein zweites System legen: per SFTP oder rclone für WebDAV, OneDrive und SMB, und
  das Ziel gegen Löschen schützen.
---

# Repository auf einem zweiten System

> [!IMPORTANT]
> Bewahre `RESTIC_PASSWORD` und die Schlüssel getrennt vom Server auf, sonst nützt das Repository auf dem zweiten System nichts, siehe [Backup und Wiederherstellen](installation-backup.md#backup-und-wiederherstellen).

Ohne `RESTIC_REPOSITORY` liegt das Backup im Volume `backups` bzw. `haben-backups` auf demselben Server. Das hilft gegen ein missglücktes Update, aber nicht gegen einen Plattenschaden, einen verlorenen Server oder ein versehentliches `docker compose down -v`, das die Volumes samt Backup löscht. Für den Ernstfall gehört das Repository auf ein zweites System. restic kennt dafür unter anderem:

| Ziel | `RESTIC_REPOSITORY` | Dazu |
| --- | --- | --- |
| SFTP | `sftp:backup@example.de:/srv/restic/haben` | SSH-Schlüssel einhängen: in `compose.override.yml` bei `backup` und `restore` `~/.ssh:/root/.ssh:ro` unter `volumes` eintragen ([SFTP Schritt für Schritt](#sftp-schritt-für-schritt)) bzw. `Volume=%h/.ssh:/root/.ssh:ro` in `haben-backup.container`. Der Host muss in `known_hosts` stehen |
| S3 (AWS, Hetzner, Backblaze …) | `s3:https://fsn1.your-objectstorage.com/bucket/haben` | `AWS_ACCESS_KEY_ID` und `AWS_SECRET_ACCESS_KEY` |
| Cloudflare R2 | `s3:https://<konto-id>.eu.r2.cloudflarestorage.com/<bucket>/haben` | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` und `AWS_DEFAULT_REGION=auto`. Den Bucket legst du mit der Jurisdiktion EU an; nur dann gehört der Endpunkt mit `.eu.` dazu und die Daten bleiben in der EU. Ohne die Region signiert restic mit `us-east-1` |
| restic REST-Server | `rest:https://nutzer:passwort@backup.example.de/haben` | Sonderzeichen im Passwort prozentkodieren, etwa `/` als `%2F`, `#` als `%23`, `$` als `%24` |
| rclone (WebDAV, OneDrive, SMB und weitere) | `rclone:<abschnitt>:<pfad>` | rclone-Konfiguration als Datei einhängen ([Ziel über rclone](#ziel-über-rclone-für-webdav-onedrive-und-smb)); ohne Datei geht auch `rclone::<typ>,<parameter>:<pfad>`, dann stehen die Zugangsdaten aber im Klartext in der `.env` |

Das Protokoll des Backup-Containers und Haben nennen Ziel und Fehlermeldungen ohne Nutzer und Passwort.

Mit Compose trägst du die Werte in `.env` ein, mit den Quadlets in `~/.config/haben/backup.env`, zum Beispiel:

```sh
RESTIC_REPOSITORY=s3:https://fsn1.your-objectstorage.com/bucket/haben
AWS_ACCESS_KEY_ID=…
AWS_SECRET_ACCESS_KEY=…
```

`AWS_DEFAULT_REGION` ist optional.

## Ziel über rclone für WebDAV, OneDrive und SMB

restic kennt nur wenige Ziele selbst. Für alles andere ruft es `rclone` auf, und rclone deckt [über 70 Speicher](https://rclone.org/overview/) ab: WebDAV (Nextcloud, HiDrive, Strato), OneDrive, Google Drive, Dropbox, Box, pCloud, SMB und weitere. Das Backup-Image bringt rclone mit; Haben baut die Typen nicht nach, sondern liest nur die rclone-Konfiguration. Was rclone kann, kann damit auch das Backup.

1. **Konfiguration anlegen**, auf einem Rechner mit Browser; OneDrive und Google Drive brauchen den Anmeldedialog dort:

    ```sh
    rclone config
    ```

    Abschnitt anlegen, Typ wählen, Zugangsdaten eintragen. Ergebnis ist eine Datei `~/.config/rclone/rclone.conf`. Ohne Dialog geht es auch, etwa für eine Nextcloud:

    ```sh
    rclone config create webdav webdav url=https://cloud.example.de/remote.php/dav/files/<nutzer> vendor=nextcloud user=<nutzer> pass=<App-Passwort>
    ```

    Das Passwort speichert rclone dabei verschleiert.

2. **Datei zum Server**, mit Rechten 600:

    ```sh
    install -m 600 rclone.conf /root/haben/rclone.conf
    ```

3. **Datei in den Container einhängen.** Compose: die Datei in `compose.override.yml` bei `backup` und `restore` einhängen, damit sie beim nächsten Herunterladen von `compose.yml` erhalten bleibt:

    ```yaml
    services:
      backup:
        volumes:
          - /root/haben/rclone.conf:/var/lib/haben-backup/rclone.conf:ro
      restore:
        volumes:
          - /root/haben/rclone.conf:/var/lib/haben-backup/rclone.conf:ro
    ```

    **Ziele mit Anmeldung (OneDrive, Google Drive, Box, Dropbox): Verzeichnis einhängen, keine einzelne Datei.** rclone erneuert dort den Token und schreibt die Konfiguration neu; in eine einzeln eingehängte Datei kann es das nicht, und das Ziel ist beim nächsten Lauf tot. Hänge ein Verzeichnis ein und nenne den Pfad in der `.env`:

    ```yaml
    services:
      backup:
        volumes:
          - /root/haben/rclone:/var/lib/haben-backup/rclone
      restore:
        volumes:
          - /root/haben/rclone:/var/lib/haben-backup/rclone
    ```

    ```sh
    RCLONE_CONFIG=/var/lib/haben-backup/rclone/rclone.conf
    ```

    WebDAV, SMB und SFTP schreiben nichts zurück; dort reicht die einzelne Datei.

    Auf anderen Plattformen:

    | Plattform | Einhängen |
    | --- | --- |
    | Quadlets | `Volume=%h/haben/rclone.conf:/var/lib/haben-backup/rclone.conf:ro` in `haben-backup.container`, mit Anmeldung `Volume=%h/haben/rclone:/var/lib/haben-backup/rclone`; danach `systemctl --user daemon-reload` |
    | Unraid | die Datei als zusätzlichen Pfad `/var/lib/haben-backup/rclone.conf` mit Zugriffsart „Nur lesen“ |
    | Helm | `backup.extraVolumes` und `backup.extraVolumeMounts`, für WebDAV und SMB aus einem Secret mit `subPath: rclone.conf`, mit Anmeldung ein PVC |

    Liegt die Datei nicht unter `/var/lib/haben-backup/rclone.conf`, setzt du `RCLONE_CONFIG` auf ihren Pfad.

4. **Ziel eintragen:** `RESTIC_REPOSITORY=rclone:<abschnitt>:<pfad>`. Der Abschnitt ist der Name in eckigen Klammern der Konfiguration, der Pfad der Ordner im Ziel, den Haben anlegt, etwa `rclone:onedrive:haben`. Ohne Konfigurationsdatei geht auch eine Verbindungszeichenkette wie `rclone::webdav,url='https://dav.example/haben':haben` (rclone-Doku, „Connection strings“); dann stehen die Zugangsdaten aber im Klartext in der `.env`.

5. **Starten** mit `docker compose up -d` bzw. `systemctl --user daemon-reload && systemctl --user start haben-backup.timer`, für einen Lauf sofort `systemctl --user start haben-backup`. Fehlt die Konfiguration oder der Abschnitt darin, meldet der Container das beim Start.

> [!IMPORTANT]
> Die rclone-Konfiguration ist ein Geheimnis: bei OneDrive steht ein OAuth-Token darin, bei WebDAV das Passwort. Verschleiert ist keine Verschlüsselung, wer die Datei liest, kommt an den Zugang. Deshalb Rechte 600, nicht ins Repository, und nicht in eine Sicherung, die jeder lesen kann.

Grenzen: restic legt viele kleine Objekte an. Bei OneDrive drosselt Microsoft gern, und `restic forget --prune` wird dort zäh, weil es Objekte liest, umbenennt und löscht. Für ein Repository von wenigen hundert Megabyte ist das unkritisch; wer mehr sichern will, nimmt S3 (nativ, ohne rclone) oder ein zweites System per SFTP.

## SFTP Schritt für Schritt

Am Beispiel Docker Compose; die Befehle laufen als der Benutzer, der `docker compose` startet.

1. **Schlüssel anlegen:** `ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519`. Den öffentlichen Teil (`~/.ssh/id_ed25519.pub`) beim Anbieter des Ziels für den SFTP- bzw. SSH-Zugang hinterlegen.
2. **Host in `known_hosts` eintragen:** `ssh-keyscan -t ed25519 <host> >> ~/.ssh/known_hosts`, danach einmal `ssh <benutzer>@<host>`; das muss ohne Passwortabfrage klappen.
3. **Einhängen:** in [`compose.override.yml`](installation-docker.md#docker-compose) bei `backup` und `restore`:

    ```yaml
    services:
      backup:
        volumes:
          - ~/.ssh:/root/.ssh:ro
      restore:
        volumes:
          - ~/.ssh:/root/.ssh:ro
    ```

    Zeigt `~` auf dem Server nicht auf das richtige Verzeichnis, etwa auf einem NAS, den vollen Pfad nehmen, zum Beispiel `/share/homes/<benutzer>/.ssh:/root/.ssh:ro`.

4. **In `.env`:** `RESTIC_REPOSITORY=sftp:<benutzer>@<host>:/pfad/zum/backup`. Heißt der Schlüssel nicht `id_ed25519` oder `id_rsa`, eine `~/.ssh/config` mit `Host <host>` und `IdentityFile ~/.ssh/<name>` anlegen.
5. **Übernehmen und testen:** `docker compose up -d`, damit der Container mit Einhängung und neuer Variable startet, dann einmal `docker compose exec backup backup.sh`. Beim ersten Lauf legt es das Repository an.

## Ziel gegen Löschen schützen

Wer den Server übernommen hat, kommt mit dessen Zugangsdaten auch an das Backup. Er kann ältere Stände löschen oder durch gefälschte ersetzen, und der [Test-Restore](installation-wiederherstellen.md#test-restore) vergleicht dann mit falschen Werten. Dagegen hilft ein Ziel, das alte Daten unabhängig vom Server behält:

- **S3 mit Versionen:** Schalte im Bucket die Versionierung ein und gib dem Server einen Zugangsschlüssel, der Versionen nicht endgültig löschen und den Bucket nicht umstellen darf. Löschen setzt dann nur eine Markierung, die Daten bleiben als ältere Version erhalten.
- **S3 mit Object Lock:** [Object Lock](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html) sperrt jede Version zusätzlich für eine Frist ab dem Hochladen. Trag die Frist als Standard am Bucket ein, restic setzt selbst keine, und nimm den Modus „Compliance“: Dann löscht bis zum Ablauf niemand, auch du nicht.

    Im Modus „Governance“ kann ein Zugang mit passendem Recht die Sperre aufheben. restic lädt vorhandene Daten nicht neu hoch. Für ältere Stände ist die Frist also irgendwann vorbei, dann schützt nur noch das fehlende Recht zum Löschen.
- **NAS oder eigener Server:** Lass das Zielsystem selbst Snapshots seines Dateisystems anlegen (etwa mit ZFS oder Btrfs), die der Zugang des Backups nicht löschen darf.

So bleiben die echten Stände erhalten. Den Austausch bemerkt der Test-Restore trotzdem nicht. Vergleiche nach einem Verdacht deshalb die älteren Versionen oder die zweite Kopie von einem anderen Rechner aus.

Das Aufräumen nach der Aufbewahrung macht weiter das tägliche Backup. Wie lange Gelöschtes am Ziel wiederherstellbar bleibt, legst du dort fest, bei S3 mit einer Lebenszyklus-Regel für ältere Versionen. Nimm eine Frist, in der dir ein Einbruch sicher auffällt, zum Beispiel 90 Tage.

Ein rest-server mit `--append-only` geht nicht als direktes Ziel. Er verbietet das Löschen, und sobald ein Stand nach der Aufbewahrung wegfallen soll, gilt jedes Backup als fehlgeschlagen. Für eine zweite Kopie eignet er sich: Ein anderer Rechner überträgt die Stände mit `restic copy`. Aufräumen solltest du dort nur von einem [getrennten, gut gesicherten Rechner](https://restic.readthedocs.io/en/stable/060_forget.html#security-considerations-in-append-only-mode) aus.
