---
title: "Firmenportal: alle Firmen auf einer Seite"
description: >-
  Das Firmenportal zeigt alle Instanzen auf einer Seite: einrichten, Anmeldung, Kennzahlen und die Firmenliste
  aus einer Datei.
---

# Firmenportal

Mit [SSO](installation-sso.md) braucht der Wechsel zwischen den Firmen keine [Liste in jeder Instanz](installation-instanzen-von-hand.md#firma-wechseln): Das Firmenportal (Image `tristanteu/haben-firmenportal`) läuft unter einer eigenen Adresse. Wer sich dort anmeldet, sieht die Firmen, in deren Inhaber-Gruppe er beim Anmeldedienst ist, und wechselt mit einem Klick dorthin; die Instanz meldet beim selben Anmeldedienst meist ohne Rückfrage an.

In Haben steht dann in der Navigation die Zeile **Zum Firmenportal**. Nennt `HABEN_FIRMEN` andere Firmen, die die Person sehen darf, ist sie stattdessen der letzte Eintrag im [Dropdown](installation-instanzen-von-hand.md#firma-wechseln). Ob jemand eine Firma sieht, entscheiden die Gruppen beim Anmeldedienst, ohne Neustart der Instanzen.

Das Firmenportal hat keine Datenbank und hält keine Buchhaltungsdaten. Es kennt nur Namen, Adressen, Gruppen, Farbe und Logo der Firmen und für 15 Minuten die Sitzung der angemeldeten Person; danach fragt es den Anmeldedienst erneut.

**Abmelden** meldet auch beim Anmeldedienst ab, wenn er das anbietet (Keycloak ja, Authelia nicht). Die Grenze für Anmeldeversuche zählt wie in Haben je Client-Adresse aus `X-Forwarded-For` ([Eigener Reverse Proxy](installation-reverse-proxy.md#eigener-reverse-proxy)).

Einrichten:

1. **Client beim Anmeldedienst:** ein eigener vertraulicher Client wie für eine Instanz ([Authelia konfigurieren](installation-sso.md#authelia-konfigurieren)), mit `client_id: haben-firmenportal` und `redirect_uris: [https://firmenportal.example.de/callback]`. Bietet der Anmeldedienst eine Abmeldung an, trägst du zusätzlich `https://firmenportal.example.de/?abgemeldet=dienst` als Rückweg nach dem Abmelden ein (Keycloak: „Valid post logout redirect URIs“).
2. **Firmenportal starten:** Mit dem [Werkzeug](installation-instanzen-werkzeug.md#mit-dem-werkzeug) übernimmt `portal firmenportal.example.de --oidc-issuer … --oidc-client-id haben-firmenportal --oidc-client-secret-stdin` diesen und den nächsten Schritt; danach genügt `portal` ohne Angaben.

    Von Hand kopierst du `deploy/firmenportal/compose.yml` und `deploy/firmenportal/firmenportal.env.example` (als `.env`) in ein eigenes Verzeichnis, legst daneben ein Verzeichnis `logos/` an (auch ohne Logos), trägst die Werte ein und startest mit `docker compose up -d`. Es lauscht auf `127.0.0.1:3010`; dein Reverse Proxy leitet die Adresse des Firmenportals dorthin.
3. **In jeder Instanz:** `HABEN_FIRMENPORTAL_URL=https://firmenportal.example.de` in die `.env` und die App neu starten. Ohne `OIDC_ONLY=true` lehnt Haben das beim Start ab. `HABEN_FIRMEN` darf daneben stehen, am besten [mit Gruppen](installation-instanzen-von-hand.md#mit-sso-je-person); eine Firma ohne Gruppe sähe jeder Inhaber, deshalb leert `portal` jede Liste, in der ein Eintrag keine Gruppe hat.

```dotenv
PORTAL_FIRMEN='Studio Nord|https://nord.example.de|haben-nord-inhaber|#1D4ED8|nord.png;Werkstatt Süd|https://werkstatt.example.de|haben-werkstatt-inhaber'
```

| Feld | Inhalt |
| --- | --- |
| Name, Adresse | wie bei [Firma wechseln](installation-instanzen-von-hand.md#firma-wechseln) |
| Gruppe | `OIDC_GROUP_INHABER` der Instanz, beim Werkzeug `haben-<name>-inhaber`. Jede Gruppe nur einmal, sonst startet das Firmenportal nicht |
| Farbe (optional) | `#RRGGBB`; ohne steht der Anfangsbuchstabe in der Farbe des Firmenportals |
| Logo (optional) | Dateiname wie `nord.png` (Kleinbuchstaben, Ziffern, `-`, `_`, Endung `.png` oder `.jpg`) in `logos/`, PNG oder JPEG bis 1 MB, am besten quadratisch. Fehlt die Datei, steht der Anfangsbuchstabe da |

Farbe und Logo sind das [Zeichen in der Navigation](einrichtung-firmendaten.md#zeichen-in-der-navigation) der Instanz; `portal` holt beide selbst.

Ohne Werkzeug nennt `docker compose exec -T app haben status --json` unter `zeichen` die Farbe und das Format des Logos, und `haben kennzeichen` schreibt das Logo nach stdout, erst in eine Zwischendatei: `docker compose exec -T app haben kennzeichen > logo.neu && mv logo.neu ../firmenportal/logos/nord.png` (Endung wie das Format).

Nach einer Änderung an `PORTAL_FIRMEN` startest du das Firmenportal mit `docker compose up -d` neu (`restart` liest die `.env` nicht neu), nach neuen Logos genügt `docker compose restart`. Eine Obergrenze für die Zahl der Firmen gibt es nicht; für sehr viele eignet sich eine Datei besser, denn Linux begrenzt die Länge einer Umgebungsvariable.

## Firmenliste aus einer Datei

Kommen oft Firmen dazu, legst du die Liste in eine Datei. Änderungen daran gelten nach wenigen Sekunden, ohne Neustart.

1. Lege neben `compose.yml` das Verzeichnis `firmen/` mit der Datei `firmen.txt` an, eine Firma je Zeile, mit denselben Feldern und ohne Anführungszeichen. Der Container muss beides lesen können (`chmod 755 firmen && chmod 644 firmen/firmen.txt`).

    ```text
    Studio Nord|https://nord.example.de|haben-nord-inhaber|#1D4ED8|nord.png
    Werkstatt Süd|https://werkstatt.example.de|haben-werkstatt-inhaber
    ```

2. Ergänze in `compose.yml` unter `volumes` die Zeile `- ./firmen:/firmen:ro`; in neuen Vorlagen steht sie schon auskommentiert da. Binde das Verzeichnis ein, nicht nur die Datei: Viele Editoren legen beim Speichern eine neue Datei an, der Container sähe dann weiter die alte.
3. Ersetze in der `.env` die Zeile `PORTAL_FIRMEN` durch `PORTAL_FIRMEN_FILE=/firmen/firmen.txt` und starte mit `docker compose pull && docker compose up -d`. Ein älteres Image kennt die Datei nicht und zeigte keine Firma.

- **Fehler in der Datei:** Es gilt weiter die letzte gültige Liste, der Grund steht im Log (`docker compose logs firmenportal`). Beim Start gibt es noch keine, dann startet das Firmenportal nicht.
- **Schreibt ein Skript die Datei,** dann erst eine Zwischendatei im selben Verzeichnis und `mv firmen.neu firmen.txt`. Sonst kann das Firmenportal eine halb geschriebene Liste lesen.
- **Angemeldete Personen** meldet das Firmenportal beim nächsten Aufruf neu an, meist ohne Rückfrage, wenn sich Namen, Adressen, Gruppen oder die Reihenfolge ändern.
- **Logos** neuer Firmen lädt es mit der Liste; lege das Bild deshalb vor dem Eintrag in `logos/` ab. Tauschst du nur ein Bild aus, genügt `docker compose restart`.
- **Mit dem Werkzeug** bleibst du bei `PORTAL_FIRMEN`: `portal` schreibt die Variable selbst und bricht ab, wenn die `.env` eine Datei nennt.
