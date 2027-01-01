---
title: "Installation mit Docker Compose oder Podman"
description: >-
  Haben selbst hosten: welcher Weg passt, Voraussetzungen, Image und öffentlicher Betrieb, mit Anleitungen für
  Compose, Quadlets und Proxy.
---

# Installation

Was du nach der Installation in der Oberfläche einrichtest, steht in [Erste Schritte](einrichtung.md). Keinen eigenen Server oder keine eigene IT? Dann hosten wir es für dich bei [Haben Cloud](gehostet.md#haben-cloud), oder ein IT-Dienstleister aus dem [Partnerprogramm](gehostet.md#partnerprogramm) richtet es dir ein.

## Überblick

Haben läuft als vier Container in einem eigenen Netz:

| Container (Compose / Quadlet) | Image | Aufgabe |
| --- | --- | --- |
| `db` / `haben-db` | `tristanteu/haben-db:latest` | Datenbank (`postgres:19`, hebt ältere Bestände beim Start selbst an, siehe [PostgreSQL-Update](installation-updates.md#postgresql-update)), Volume `db` bzw. `haben-db` |
| `app` / `haben-app` | `tristanteu/haben:latest` | Die App auf Port 3000, Belegdateien im Volume `belege` bzw. `haben-belege`, ERiC im Volume `eric` bzw. `haben-eric`, ERiC-Logs im Volume `eric-log` bzw. `haben-eric-log` |
| `backup` / `haben-backup` | `tristanteu/haben-backup:latest` | Tägliches Backup von Datenbank und Belegen mit restic, Repository im Volume `backups` bzw. `haben-backups` oder auf einem zweiten System, siehe [Repository auf einem zweiten System](installation-backup-ziel.md#repository-auf-einem-zweiten-system) |
| `caddy` / `haben-caddy` | `caddy:2` | TLS und Reverse Proxy auf Port 80/443, Zertifikate im Volume `caddy` bzw. `haben-caddy`. Läuft bei dir schon ein Reverse Proxy, entfällt er, siehe [Eigener Reverse Proxy](installation-reverse-proxy.md#eigener-reverse-proxy) |

### Welcher Weg passt?

| Du hast | Nimm |
| --- | --- |
| Einen eigenen Linux-Server oder VPS | **[Podman Quadlets](installation-quadlets.md#podman-quadlets)** (empfohlen) |
| Ein NAS oder ein Panel | Die Vorlage für [Synology](synology.md), [TrueNAS SCALE](truenas.md), [Unraid](unraid.md), [Coolify](coolify.md) oder die Anleitung für [Plesk](plesk.md) |
| Mehrere Instanzen auf einem Server | Das [Werkzeug für Instanzen](installation-instanzen-werkzeug.md#mit-dem-werkzeug), mit Docker Compose oder [Podman Quadlets](installation-instanzen-werkzeug.md#mit-podman-quadlets) |
| Einen Kubernetes-Cluster | Das Helm-Chart für [Kubernetes](kubernetes.md) |
| Docker schon im Einsatz, oder nur zum Ausprobieren | [Docker Compose](installation-docker.md#docker-compose) |

Beide Wege sind für den Betrieb gedacht. Auf einem eigenen Server empfehlen wir die Quadlets:

- **Rootless:** Die Container gehören einem normalen Nutzer, nicht einem Dienst mit root-Rechten wie bei Docker. Zugangsdaten liegen als Podman Secrets, nicht in einer `.env`.
- **Firewall:** Rootless Podman hält sich an die Firewall des Servers, Docker mit root-Rechten nicht (siehe [Docker Compose](installation-docker.md#docker-compose)).

Compose und Quadlets holen die Dateien per `curl`; das Repository brauchst du nur für das Werkzeug für mehrere Instanzen. Die `compose.yml` im Wurzelverzeichnis des Repositorys ist die [Entwicklungsumgebung](entwicklung-umgebung.md#mit-docker-compose), nicht für den Betrieb.

<a id="getrennte-datenbankrollen"></a><a id="umgebungsvariablen"></a><a id="datenablage"></a><a id="backup-und-wiederherstellen"></a><a id="repository-auf-einem-zweiten-system"></a><a id="wiederherstellen"></a><a id="updates"></a><a id="postgresql-update"></a><a id="eric-einbinden"></a><a id="elster-auf-arm64"></a><a id="ki-auslesung-anthropic"></a><a id="ki-auslesung-über-openai-kompatible-schnittstelle"></a><a id="kontoabruf-enable-banking"></a><a id="single-sign-on-mit-openid-connect"></a><a id="häufige-probleme"></a>Eigene Seiten haben [Konfiguration](installation-konfiguration.md), [Anbindungen](installation-anbindungen.md), [Single Sign-on](installation-sso.md), [Backup und Updates](installation-backup.md), [Überwachung](installation-ueberwachung.md) und [häufige Probleme](installation-probleme.md).

## Anleitungen

<div class="grid cards" markdown>

- :material-rocket-launch-outline: **[Podman Quadlets](installation-quadlets.md)**

    Mit systemd betreiben.

- :material-server-outline: **[Docker Compose](installation-docker.md)**

    Installieren und starten.

- :material-shield-check-outline: **[Eigener Reverse Proxy](installation-reverse-proxy.md)**

    nginx, Traefik, Cloudflare.

</div>

## Voraussetzungen

- Ein Linux-Server (x86_64, wenn du ERiC nutzen willst; auf arm64 geht ELSTER emuliert, siehe [ELSTER auf arm64](installation-eric.md#elster-auf-arm64)) mit Docker und Compose 2.23 oder neuer, oder mit Podman und systemd. Die Quadlets sind für den Betrieb als normaler Nutzer (rootless) geschrieben, die Pfade nutzen `%h` bzw. `~/.config`.
- Eine Domain, die auf den Server zeigt, und erreichbare Ports 80 und 443. Caddy holt das TLS-Zertifikat selbst. Gib Port 443 in der Firewall auch für UDP frei: Darüber spricht Caddy HTTP/3, das auf dem Handy und in schlechten Netzen schneller lädt.

    Ist UDP gesperrt, bleibt es ohne Fehler bei HTTP/2. 0-RTT von HTTP/3 schaltet der mitgelieferte Caddy ab (`servers { 0rtt off }`, ab Caddy 2.11): Solche Anfragen ließen sich wiederholen, und eine Anfrage an Haben kann buchen oder an ELSTER senden.

    Hast du schon einen Reverse Proxy (Apache, nginx, Nginx Proxy Manager, Traefik, HAProxy, Caddy), nutzt du den, siehe [Eigener Reverse Proxy](installation-reverse-proxy.md#eigener-reverse-proxy).
- HTTPS ist Pflicht: Passkeys und die [Installation als App](einrichtung-oberflaeche.md#als-app-installieren) funktionieren nur über eine sichere Verbindung. <a id="passkeys-und-domain"></a>Passkeys hängen an der Domain aus `BETTER_AUTH_URL`; nach einem Umzug auf eine andere Domain siehe [Häufige Probleme](installation-probleme.md#passkeys-und-domain).
- Für ELSTER ERiC für Linux x86_64; Haben lädt es auf Wunsch selbst herunter (siehe [ERiC einbinden](installation-eric.md#eric-einbinden)). Auf arm64 (Raspberry Pi, Ampere, Jetson) zusätzlich ein statisches QEMU ab Version 9 und rund 750 MB Platz, siehe [ELSTER auf arm64](installation-eric.md#elster-auf-arm64).

> [!NOTE]
> Nur Podman: Rootless Podman darf Ports unter 1024 standardmäßig nicht öffnen. Entweder du senkst die Grenze (`sysctl net.ipv4.ip_unprivileged_port_start=80`) oder du trägst in `haben-caddy.socket` andere Ports ein und leitest weiter. Damit die Dienste ohne angemeldete Sitzung laufen, braucht der Nutzer außerdem `loginctl enable-linger`. Meldet `systemctl is-active network-online.target` „inactive“, [warten Quadlets bei jedem Start bis zu 90 Sekunden](installation-probleme.md#start-und-server-log).

## Image

Das fertige Image gibt es für amd64 und arm64 auf Docker Hub und in der GitHub Container Registry:

| Image | Inhalt |
| --- | --- |
| `docker.io/tristanteu/haben:latest` | Letzte veröffentlichte Version (Standard in Compose und Quadlet) |
| `docker.io/tristanteu/haben:x.y` | Neuester Patch der Version `x.y` |
| `docker.io/tristanteu/haben:x.y.z` | Feste Version, wenn du Updates selbst steuern willst |
| `docker.io/tristanteu/haben:next` | Neuester Release Candidate (`:x.y.z-rc.1` usw.) zum Testen, nur mit Backup |
| `docker.io/tristanteu/haben:edge` | Stand von `main`, nur zum Ausprobieren |
| `ghcr.io/speicherstadt/haben:…` | Dieselben Tags bei GitHub |
| `docker.io/tristanteu/haben-backup:…` / `ghcr.io/speicherstadt/haben-backup:…` | Backup-Container, dieselben Tags wie die App |
| `docker.io/tristanteu/haben-db:…` / `ghcr.io/speicherstadt/haben-db:…` | Datenbank-Container, dieselben Tags wie die App |

ERiC ist nicht enthalten, weil es nicht weitergegeben werden darf. Haben lädt es auf deinen Wunsch direkt von der Finanzverwaltung in das Volume `eric` (siehe [ERiC einbinden](installation-eric.md#eric-einbinden)), oder du mountest es selbst. ERiC gibt es nur für Linux x86_64: Auf arm64 (z. B. Raspberry Pi) läuft alles außer der ELSTER-Übermittlung.

Selbst bauen geht auch, zum Beispiel für einen eigenen Stand. Dafür brauchst du das Repository; danach in `compose.override.yml` beim Dienst `app` (mit Secrets als Dateien auch bei `migrate`) `image: haben` bzw. in `haben-app.container` `Image=localhost/haben:latest` eintragen:

```sh
git clone https://github.com/Speicherstadt/haben.git && cd haben
podman build -t haben -f Containerfile --build-arg HABEN_COMMIT="$(git rev-parse HEAD)" .   # oder docker build
```

`HABEN_COMMIT` setzt den Commit, den `haben status` hinter der Version zeigt. Zum Bauen braucht der Rechner Zugriff auf `packages.wolfi.dev` und `cgr.dev`. Ein eigener Build hat keine Registrierungsnummer für FinTS; die [eigene](installation-fints.md#eigene-nummer) trägst du als `FINTS_PRODUKT_ID` ein.

Die App läuft als Nutzer `bun` (ID 1000) in einem schreibgeschützten Container; beschreibbar sind nur `/tmp` und die Volumes unter `/var/lib/haben` und `/run/haben-export`. Schreibt etwas Eigenes außerhalb davon, hängst du dafür ein Volume ein, statt den Schreibschutz abzuschalten. Ob die App bereit ist, meldet [`/api/health`](installation-ueberwachung.md#health).

## Öffentlich betreiben

Läuft Haben auf einem Server im Internet, liegen Rechnungen, Belege und Bankdaten hinter einer einzigen Anmeldung. Diese Schritte gehören dazu, sie ändern nichts an Haben selbst:

- **Einrichtung sofort abschließen.** Bis das erste Konto angelegt ist, steht `/setup` jedem offen, der den Einrichtungscode kennt, und der steht im Log. Beschränke den Zugriff auf Port 443 (TCP und UDP) bis dahin auf deine Adresse (Firewall des Anbieters, etwa die Cloud Firewall bei Hetzner, oder eine Regel im Reverse Proxy), und öffne ihn erst danach für alle.
- **Nur 80 und 443 freigeben** (443 auch über UDP für HTTP/3). Datenbank und App veröffentlichen keine Ports; das sollte so bleiben. SSH nur mit Schlüssel, Anmeldung per Passwort abschalten, Sicherheitsupdates des Betriebssystems automatisch einspielen.
- **Ein langes, nur hier verwendetes Passwort und Passkeys.** Solange die Anmeldung mit Passwort offen ist, entscheidet ihre Güte; sichere sie zusätzlich mit einer [Authenticator-App](einrichtung-konto.md#anmeldung-mit-authenticator-app) ab (Passkeys benötigen keinen weiteren Code), oder schalte die Passwort-Anmeldung ab zwei Passkeys je Zugang ab ([Nur mit Passkey anmelden](einrichtung-konto.md#konto-anlegen)).

    Fehlversuche begrenzt Haben je IP-Adresse. Für den Dauerbetrieb im Internet lohnt zusätzlich ein Werkzeug wie fail2ban oder CrowdSec, das wiederholte Fehlschläge auf `/api/auth/sign-in/` am Proxy sperrt.
- **Getrennte Datenbankrollen** einrichten, falls die Installation noch mit einer einzigen Rolle läuft: Dann kann die App selbst die GoBD-Sperren nicht abschalten, auch nicht nach einer Lücke im Code. Siehe [Getrennte Datenbankrollen](installation-konfiguration.md#getrennte-datenbankrollen).
- **Speicher begrenzen**, damit eine Überlast nur die App trifft und nicht die Datenbank auf demselben Rechner. Mit Compose etwa in einer `compose.override.yml` neben der `compose.yml`:

  ```yaml
  services:
    app:
      mem_limit: 2g
  ```

  Für einen großen Umzug (Sicherungen oder Exporte von mehreren hundert MB) setzt du die Grenze vorübergehend höher: Der Import hält die Dateien beim Entpacken im Speicher. Dasselbe hilft, wenn Haben bei einem langen Dokument, etwa einem Kassenbuch mit mehreren tausend Zeilen, zu wenig Arbeitsspeicher meldet.

- **Backup auf ein zweites System** (`RESTIC_REPOSITORY`, siehe [Repository auf einem zweiten System](installation-backup-ziel.md#repository-auf-einem-zweiten-system)), nicht nur in das Volume auf demselben Server. `AUTH_SECRET`, `ENCRYPTION_KEY` und `RESTIC_PASSWORD` zusätzlich im Passwortmanager ablegen.
- **Keine `robots.txt` mit `Disallow` anlegen.** Haben hält sich selbst aus Suchmaschinen heraus. Eine gesperrte Adresse ruft ein Crawler nicht ab, sieht das `noindex` nie und kann sie trotzdem aufnehmen.
- **Updates bewusst einspielen.** Ein `pull` holt mit `latest` jede neue Version; mach vorher ein Backup, siehe [Updates](installation-updates.md#updates).

## Mehrere Instanzen

<a id="mit-dem-werkzeug"></a><a id="von-hand"></a><a id="weitere-punkte"></a><a id="firma-wechseln"></a><a id="firmenportal"></a><a id="für-andere-betreiben"></a>Mehrere Firmen auf einem Server, das Firmenportal und den Betrieb für andere beschreibt [Mehrere Instanzen](installation-instanzen.md).
