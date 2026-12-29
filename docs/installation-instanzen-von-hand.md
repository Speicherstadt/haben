---
title: "Mehrere Instanzen von Hand einrichten"
description: >-
  Weitere Instanzen von Hand einrichten, was dabei zu beachten ist und wie du zwischen den Firmen wechselst,
  auch mit SSO je Person.
---

# Von Hand

Ohne das [Werkzeug](installation-instanzen-werkzeug.md) legst du je Instanz ein Verzeichnis selbst an:

```
haben-firma1/
  compose.yml              # unverändert aus deploy/
  compose.override.yml     # aus deploy/compose.override.example.yml
  .env
haben-firma2/
  …
```

Je Instanz unterscheiden sich drei Dinge:

| Wo | Was | Beispiel |
| --- | --- | --- |
| `.env` | `COMPOSE_PROJECT_NAME`: trennt Container, Netz und Volumes der Instanzen | `COMPOSE_PROJECT_NAME=haben-firma1` |
| `.env` | eigene `DOMAIN`, eigenes `DB_PASSWORD`, eigenes Passwort der App-Rolle in `DATABASE_URL`, eigene Schlüssel (`AUTH_SECRET`, `ENCRYPTION_KEY`, `RESTIC_PASSWORD`) | `DOMAIN=firma1.example.de` |
| `compose.override.yml` | eigenes Netz zum Proxy und eigener Name darin: `DEIN_PROXY_NETZ` und den Alias `haben-app` ersetzen | `name: haben-proxy-firma1`, `aliases: [haben-firma1]` |

Die Schlüssel jeder Instanz sicherst du zusätzlich an einem zweiten Ort, siehe [Backup und Wiederherstellen](installation-backup.md#backup-und-wiederherstellen).

Der mitgelieferte Caddy belegt Port 80 und 443 und kann nur einmal laufen. Jede Instanz nutzt deshalb die `compose.override.yml` aus [Eigener Reverse Proxy](installation-reverse-proxy.md#eigener-reverse-proxy), und ein gemeinsamer Proxy verteilt die Subdomains, etwa mit Caddy (Header wie in den [Beispielen](installation-reverse-proxy.md#beispiele)):

```
firma1.example.de {
	request_body {
		max_size 50MB
	}
	reverse_proxy haben-firma1:3000
}
firma2.example.de {
	request_body {
		max_size 50MB
	}
	reverse_proxy haben-firma2:3000
}
```

Leg je Instanz ein Netz an (`docker network create haben-proxy-firma1`) und trag alle in der Compose-Datei des Proxys ein:

```yaml
services:
  caddy:
    networks: [haben-proxy-firma1, haben-proxy-firma2]
networks:
  haben-proxy-firma1:
    external: true
  haben-proxy-firma2:
    external: true
```

Starten, aktualisieren und sichern machst du im Verzeichnis der jeweiligen Instanz wie unter [Docker Compose](installation-docker.md#docker-compose); die Volumes heißen dann `haben-firma1_belege` usw. Teilen sich mehrere Instanzen ein restic-Repository, braucht jede in `.env` ein eigenes `BACKUP_HOST` (z. B. `BACKUP_HOST=haben-firma1`), sonst räumt das Aufräumen der einen die Stände der anderen ab und `restore latest` nimmt den falschen Stand.

## Weitere Punkte

- **ERiC** lädt jede Instanz einzeln (entpackt rund 1,3 GB). Um Platz zu sparen, entpackst du es einmal nach `/opt/eric` und bindest es überall mit `ERIC_HOME` ein ([ERiC einbinden](installation-eric.md#eric-einbinden)), mit dem Werkzeug über `--eric-home /opt/eric`. Ob ein gemeinsames ERiC als Weitergabe gilt, wenn du Instanzen [für andere betreibst](installation-fuer-andere.md#für-andere-betreiben), ist nicht geklärt.
- **Einrichtungscode:** Haben erzeugt bei jedem Start einen neuen und schreibt ihn ins Log. Soll er einen Neustart überstehen, etwa weil ihn der Kunde schon kennt, trägst du `HABEN_SETUP_CODE=…` (mindestens 8 Zeichen) in die `.env` der Instanz ein und startest mit `docker compose up -d` neu. Er gilt, bis das erste Konto angelegt ist.
- **Arbeitsspeicher:** Mit `HABEN_AOT=ja` in ihrer `.env` braucht eine Instanz weniger, siehe [Weniger Arbeitsspeicher](installation-konfiguration.md#weniger-arbeitsspeicher).
- **Hersteller-ID:** Für deine eigenen Instanzen nimmst du dieselbe ID. Für andere kommen Pflichten dazu, siehe [Für andere betreiben](installation-fuer-andere.md#für-andere-betreiben).

## Firma wechseln

Mit `HABEN_FIRMEN` kennt jede Instanz die übrigen: Ein Klick auf den Firmennamen oben links klappt die anderen Firmen auf, am Handy die Zeile **Firma wechseln** im Menü.

Ein Klick auf eine Firma öffnet ihre Instanz unter der eigenen Adresse; Daten wandern dabei nicht, jede Instanz hat ihre eigene Anmeldung. Das Dropdown sieht nur der Inhaber; andere [Rollen](steuerberatung.md) erfahren nicht, welche anderen Firmen es gibt.

```dotenv
HABEN_FIRMEN='Studio Nord|https://nord.example.de;Werkstatt Süd|https://werkstatt.example.de'
```

- **Format:** je Firma `Name|Adresse`, getrennt durch `;`, in jeder Instanz dieselbe Liste samt ihr selbst.
- **Anführungszeichen** um die Liste nur in der `.env` von Compose. In `haben.env` der Quadlets und in den Feldern von Synology, TrueNAS, Unraid oder Coolify ohne, sonst lehnt die App die Liste ab.
- **Grenzen:** nur `https://` mit Domain ohne Pfad, Namen bis 60 Zeichen, jede Adresse und jeder Name einmal, höchstens 50 Firmen; sonst startet die App nicht und nennt den Fehler im Log.
- **Nach einer Änderung** startest du die App jeder Instanz neu (`docker compose up -d`). Mit dem Werkzeug erledigt `firmen` beides, aber nur ohne Gruppen und ohne Firmenportal; sonst bricht es ab und ändert nichts.

### Mit SSO je Person

Mit [SSO](installation-sso.md) kann hinter der Adresse die Inhaber-Gruppe der Firma stehen. Dann sieht jede Person nur die Firmen, in deren Gruppe sie beim Anmeldedienst ist, und ein Klick meldet sie dort an, mit bestehender Sitzung beim Anmeldedienst meist ohne Rückfrage:

```dotenv
HABEN_FIRMEN='Studio Nord|https://nord.example.de|haben-nord-inhaber|#1D4ED8;Werkstatt Süd|https://werkstatt.example.de|haben-werkstatt-inhaber'
```

- **Gruppe:** `OIDC_GROUP_INHABER` der jeweiligen Instanz, ohne Leerzeichen und jede nur einmal. Gruppen brauchen `OIDC_ONLY=true`, sonst startet die App nicht. Einträge ohne Gruppe sieht jeder Inhaber.
- **Alle Gruppen:** Der Anmeldedienst muss jeder Instanz auch die Gruppen der anderen Firmen nennen. Bei Microsoft Entra ID mit App-Rollen legst du dafür in jeder App-Registrierung die Inhaber-Rollen aller Firmen an und weist sie dort den Inhabern der jeweiligen Firma zu ([Einrichtung der Rollen](installation-sso.md#scopes-und-andere-anbieter)).
- **Farbe (optional):** `#RRGGBB` für die Kachel vor dem Namen. Hilft, wenn Firmen mit demselben Buchstaben anfangen.
- **Änderungen** an Gruppen und neue Firmen in der Liste wirken bei der nächsten Anmeldung sofort, sonst mit der nächsten Prüfung nach 15 Minuten ([Höchstens 15 Minuten alte Berechtigungen](installation-sso.md#höchstens-15-minuten-alte-berechtigungen)).
- **Datenschutz:** An der Sitzung stehen nur die Adressen der eigenen Firmen, keine Gruppen; die übrigen Firmen schickt der Server nicht an den Browser.
