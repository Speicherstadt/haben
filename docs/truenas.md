---
title: "Haben auf TrueNAS SCALE installieren"
description: >-
  Haben auf TrueNAS SCALE als eigene App aus einer YAML-Datei: Adresse eintragen, installieren, HTTPS über einen
  Reverse Proxy. Die Schlüssel erzeugt die App selbst.
---

# TrueNAS SCALE

Haben läuft auf TrueNAS SCALE als eigene App aus einer Datei,
`deploy/truenas/compose.yml` aus dem [letzten Release](https://github.com/Speicherstadt/haben/releases/latest), mit denselben
Images wie mit [Docker Compose](installation-docker.md#docker-compose): App, Datenbank und das tägliche Backup, dazu der kurze
Dienst `schluessel`, der beim ersten Start die Schlüssel erzeugt. Du änderst darin nur eine Zeile, die Adresse.

## Voraussetzungen

- TrueNAS SCALE 24.10 oder neuer; ältere Versionen nutzen für Apps noch Kubernetes statt Docker.
- Ein Reverse Proxy mit HTTPS und eine Domain, etwa die App Nginx Proxy Manager aus dem Katalog. Ohne HTTPS
  funktionieren Passkeys und die Installation als App nicht.

## App installieren

1. **Apps › Discover Apps › Custom App › Install via YAML**, Name `haben`.
2. Im [letzten Release](https://github.com/Speicherstadt/haben/releases/latest) auf den Tag klicken und
   `deploy/truenas/compose.yml` öffnen. Über **Raw** den Inhalt kopieren und einfügen.
   Für einen festen Stand ersetze `latest` in den Haben-Images durch die Versionsnummer des Tags ohne `v`.
   In der Zeile `BETTER_AUTH_URL` deine Adresse eintragen, mit `https://`, etwa
   `BETTER_AUTH_URL: https://haben.example.de`. Passkeys hängen an dieser Adresse; später nicht mehr ändern.
3. Speichern. Der erste Start lädt die Images, das dauert ein paar Minuten.

Ist Port 3000 schon belegt, änderst du die linke Zahl in `3000:3000` und nimmst sie auch im Proxy.

Optional richtest du [getrennte Datenbankrollen](installation-konfiguration.md#getrennte-datenbankrollen) ein; das Passwort des Eigentümers steht als `db-passwort` im Volume `schluessel`. Trag beide Adressen oben in der Vorlage unter `x-datenbank` ein: Dann kann nur noch root diese Datei lesen, die App nicht mehr. Stehen sie bei dir noch unter `app.environment`, übernimm die aktuelle Vorlage.

## Schlüssel sichern

**Apps › haben › Workloads**: Das Log des Containers `haben-schluessel` zeigt `ENCRYPTION_KEY` und `RESTIC_PASSWORD`.
Trag beide in deinen Passwortmanager ein, bevor du weitermachst.

Sichere dort auch `BETTER_AUTH_SECRET`: In einer Shell des laufenden App-Containers liest du den Wert mit
`cat /run/haben/auth-secret` aus.

> [!IMPORTANT]
> Ohne diese drei Werte sind Backup und gespeicherte Zugangsdaten nach dem Verlust des Servers verloren, siehe [Backup und Wiederherstellen](installation-backup.md#backup-und-wiederherstellen).

## Reverse Proxy

Im Proxy einen Eintrag für deine Domain anlegen, Ziel `IP-DES-SERVERS`, Port `3000`, mit einem Let's-Encrypt-Zertifikat.
Er muss Uploads bis 50 MB annehmen; die Einträge für Nginx Proxy Manager
und andere stehen unter [Eigener Reverse Proxy](installation-reverse-proxy.md#beispiele). Port 3000 gibst du im Router nicht frei.

Trag die Adresse, mit der dein Proxy bei Haben ankommt, in der Vorlage bei `HABEN_TRUSTED_PROXIES` ein, bei mehreren mit Komma getrennt. Nur ihm glaubt Haben
dann, von welcher Adresse eine Anfrage kommt. Bleibt das Feld leer, kann jedes Gerät in deinem privaten Netz eine andere
Adresse vorgeben und die Grenze der Anmeldeversuche umgehen. Eine falsche Adresse fällt nicht auf, aber alle teilen sich dann einen Zähler.

## Konto anlegen

Im Log des Containers `haben-app` steht nach „Listening on …“ der Einrichtungscode. Ruf deine Adresse auf, gib ihn ein und
leg dein Konto an; weiter geht es in [Erste Schritte](einrichtung.md). ERiC für ELSTER lädst du unter
**Einstellungen › ELSTER › ERiC** per Knopf herunter, siehe [ERiC einbinden](installation-eric.md#eric-einbinden).

## Backup

Der Container `haben-backup` sichert jeden Tag in das Volume `backups` auf demselben Server ([Backup und Wiederherstellen](installation-backup.md#backup-und-wiederherstellen)). Gegen den Verlust des Servers trägst du in der App (**Edit**) bei `RESTIC_REPOSITORY` ein zweites System
ein, für S3 dazu `AWS_ACCESS_KEY_ID` und `AWS_SECRET_ACCESS_KEY` (bei Cloudflare R2 auch `AWS_DEFAULT_REGION`), siehe
[Repository auf einem zweiten System](installation-backup-ziel.md#repository-auf-einem-zweiten-system).

Ein Backup von Hand, etwa vor einem Update: in der Shell des Containers `haben-backup` (**Workloads**) `backup.sh`
ausführen.

Zum Wiederherstellen in **System › Shell**:

```sh
sudo docker stop haben-app
sudo docker exec -it haben-backup restore.sh latest
sudo docker start haben-app
```

Was dabei passiert, steht unter [Wiederherstellen](installation-wiederherstellen.md#wiederherstellen).

## Updates

Erst ein Backup von Hand wie oben, dann unter **Apps › haben** mit **Update** bzw. **Pull Images** die aktuellen Images
holen. Migrationen laufen beim Start der App, siehe [Updates](installation-updates.md#updates).
