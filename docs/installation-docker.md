---
title: "Haben mit Docker Compose installieren"
description: >-
  Haben mit Docker Compose installieren: Dateien holen, Secrets und Variablen setzen, starten, mit Beispiel
  für eine Override-Datei.
---

# Docker Compose

Lies zuerst [Voraussetzungen](installation.md#voraussetzungen), [Image](installation.md#image) und [Öffentlich betreiben](installation.md#öffentlich-betreiben).

> [!WARNING]
> Docker mit root-Rechten trägt veröffentlichte Ports an `ufw` vorbei ein ([Docker: Packet filtering and firewalls](https://docs.docker.com/engine/network/packet-filtering-firewalls/)): Sie sind von außen erreichbar, auch wenn die Firewall sie sperrt. `compose.yml` veröffentlicht nur Caddy auf 80 und 443; einen eigenen Port in `compose.override.yml` bindest du an `127.0.0.1`, etwa `127.0.0.1:3000:3000`.

Die Downloadbefehle laden alle Vorlagen aus dem letzten veröffentlichten Release. Die Standardkonfiguration verwendet den Image-Tag `latest`. Für eine feste Version `x.y.z` setzt du für die Vorlagen `TAG=vx.y.z`, bevor du `RAW` bildest. In `compose.override.yml` setzt du die Image-Tags von `app`, `db`, `backup` und `restore` ebenfalls auf `x.y.z`.

> [!TIP]
> `.env` und `compose.override.yml` erzeugt auch der [Compose-Generator](compose-generator.md) im Browser.

```sh
mkdir haben && cd haben
RELEASE=$(curl -fsSL -o /dev/null -w '%{url_effective}' https://github.com/Speicherstadt/haben/releases/latest)
TAG=${RELEASE##*/}
RAW=https://raw.githubusercontent.com/Speicherstadt/haben/$TAG/deploy
curl -fLO "$RAW/compose.yml"
curl -fLo .env "$RAW/compose.env.example"
chmod 600 .env   # enthält Passwörter und Schlüssel, nur für dich lesbar
```

In `.env` trägst du ein:

| Variable | Inhalt |
| --- | --- |
| `DOMAIN` | Domain ohne `https://`, z. B. `haben.example.de`. Caddy holt dafür das Zertifikat, die App nutzt `https://DOMAIN` als `BETTER_AUTH_URL` |
| `DB_PASSWORD` | Datenbank-Passwort, nur Buchstaben und Ziffern, weil es in der Verbindungs-URL steht: `openssl rand -hex 24`. Leer nur mit [Secrets als Dateien](installation-konfiguration.md#secrets-als-dateien) |
| `DATABASE_URL` | App-Verbindung aus der Vorlage: `APP_PASSWORT_EINTRAGEN` durch ein zweites Passwort (`openssl rand -hex 24`) ersetzen |
| `MIGRATION_DATABASE_URL` | Eigentümerverbindung aus der Vorlage; `${DB_PASSWORD}` übernimmt Compose aus der Zeile darüber |
| `AUTH_SECRET` | `openssl rand -base64 32`, zusätzlich an einem zweiten Ort sichern |
| `ENCRYPTION_KEY` | `openssl rand -base64 32`, zusätzlich an einem zweiten Ort sichern |
| `RESTIC_PASSWORD` | Verschlüsselt das Backup: `openssl rand -base64 32`, ebenfalls an einem zweiten Ort sichern |
| `RESTIC_REPOSITORY` | optional: Backup auf einem zweiten System statt im Volume `backups`, siehe [Repository auf einem zweiten System](installation-backup-ziel.md#repository-auf-einem-zweiten-system) |
| alle weiteren | optional: Backup unter [Backup und Wiederherstellen](installation-backup.md#backup-und-wiederherstellen), SSO unter [Single Sign-on](installation-sso.md), der Rest unter [Umgebungsvariablen](installation-konfiguration.md#umgebungsvariablen) |

```sh
docker compose up -d --wait db
docker compose exec db createuser -U haben --login --no-superuser --no-createdb --no-createrole --pwprompt haben_app
# Zweimal das App-Passwort aus DATABASE_URL eingeben; die Rolle nur einmal anlegen.
docker compose up -d
docker compose logs -f app   # „Migrationen angewendet“, „Einrichtungscode …“, dann „Listening on …“
```

Den Einrichtungscode aus dem Log brauchst du beim ersten Aufruf, um das Konto anzulegen (siehe [Konto anlegen](einrichtung-konto.md#konto-anlegen)).

Die Caddy-Konfiguration steckt in `compose.yml` selbst (mit Sicherheits-Headern und Upload-Grenze wie im `Caddyfile`). ERiC lädst du unter **Einstellungen › ELSTER › ERiC** herunter oder mit `ERIC_AUTO_INSTALL=ja` in `.env` beim Start, siehe [ERiC einbinden](installation-eric.md#eric-einbinden).

Der Dienst `backup` sichert Datenbank und Belege jeden Tag um 03:15 Uhr, siehe [Backup und Wiederherstellen](installation-backup.md#backup-und-wiederherstellen).

**Updates:** `docker compose exec backup backup.sh && docker compose pull && docker compose up -d`. Migrationen laufen beim Start der App, siehe [Updates](installation-updates.md#updates).

**Abweichungen** von `compose.yml`, etwa ein [eigener Proxy](installation-reverse-proxy.md#eigener-reverse-proxy), zusätzliche Mounts, `extra_hosts` oder eine feste Version, gehören in eine `compose.override.yml` daneben: Compose liest sie automatisch mit, und `compose.yml` lässt sich bei Updates neu herunterladen. Gibt es die Datei schon, kommen neue Einträge unter die vorhandenen Dienste.

## Beispiel-Override-Datei

Lade das Beispiel mit dem Release-Tag deiner `compose.yml` und übernimm nur die Einträge für deine Einrichtung.

```sh
TAG=vx.y.z
curl -fLO "https://raw.githubusercontent.com/Speicherstadt/haben/$TAG/deploy/compose.override.example.yml"
```
