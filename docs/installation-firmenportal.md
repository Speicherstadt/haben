---
title: "Firmenportal: alle Firmen auf einer Seite"
description: >-
  Das Firmenportal zeigt alle Instanzen auf einer Seite: einrichten, Anmeldung, die Firmenliste aus einer Datei und
  auf Wunsch überfällige Rechnungen und die nächste Frist je Firma.
---

# Firmenportal

Mit [SSO](installation-sso.md) braucht der Wechsel zwischen den Firmen keine [Liste in jeder Instanz](installation-instanzen-von-hand.md#firma-wechseln): Das Firmenportal (Image `tristanteu/haben-firmenportal`) läuft unter einer eigenen Adresse. Wer sich dort anmeldet, sieht die Firmen, in deren Inhaber-Gruppe er beim Anmeldedienst ist, und wechselt mit einem Klick dorthin; die Instanz meldet beim selben Anmeldedienst meist ohne Rückfrage an.

In Haben steht dann in der Navigation die Zeile **Zum Firmenportal**. Nennt `HABEN_FIRMEN` andere Firmen, die die Person sehen darf, ist sie stattdessen der letzte Eintrag im [Dropdown](installation-instanzen-von-hand.md#firma-wechseln). Ob jemand eine Firma sieht, entscheiden die Gruppen beim Anmeldedienst, ohne Neustart der Instanzen.

Das Firmenportal hat keine Datenbank und fragt keine Instanz ab. Es kennt Namen, Adressen, Gruppen, Farbe und Logo der Firmen, aber keine Beträge, Kundennamen oder Rechnungsnummern, nur auf Wunsch die [Anzahl überfälliger Rechnungen und die nächste Frist](#überfällige-rechnungen-und-nächste-frist). Die Sitzung der angemeldeten Person gilt 15 Minuten; danach fragt es den Anmeldedienst erneut.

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

## Überfällige Rechnungen und nächste Frist

Auf Wunsch steht unter jeder Firma, wie viele Rechnungen überfällig sind, welche Frist als nächste ansteht und von wann der Stand ist. Das sieht nur, wer die Firma im Firmenportal sieht.

Die Angaben liest das Firmenportal aus einer Datei neben `compose.yml`. Aktualisiere zuerst die Instanzen, mit dem Werkzeug vorher auch [das Werkzeug](installation-instanzen-uebergabe.md#werkzeug-aktualisieren); ältere liefern keine Angaben.

1. Ergänze in `compose.yml` unter `volumes` die Zeile `- ./anstehend:/anstehend:ro`; in neuen Vorlagen steht sie schon auskommentiert da.
2. Trage in die `.env` des Firmenportals `PORTAL_ANSTEHEND_FILE=/anstehend/firmen.json` ein.
3. Lass die Datei schreiben, mit dem [Werkzeug](installation-instanzen-werkzeug.md#mit-dem-werkzeug) durch `portal`, sonst durch ein [eigenes Skript](#datei-ohne-werkzeug-schreiben).
4. Starte das Firmenportal mit `docker compose pull && docker compose up -d`, erst jetzt: Fehlt das Verzeichnis `anstehend/`, legt Docker es als root an.

Danach lässt du `portal` oder dein Skript [etwa stündlich laufen](installation-instanzen-uebergabe.md#firmenportal-regelmäßig-abgleichen). Neue Angaben gelten nach wenigen Sekunden, ohne Neustart.

- **Alte Angaben:** Sind sie älter als 24 Stunden, blendet das Firmenportal sie aus. Antwortet eine Instanz nicht, behält `portal` ihren letzten Stand.
- **Welche Frist:** die früheste offene unter [Fristen](fristen.md), auch eine überfällige. Es fehlen Vorauszahlungen zur Einkommen-, Körperschaft- und Gewerbesteuer, weil Haben nicht weiß, ob sie festgesetzt oder schon bezahlt sind, und Kündigungstage von Verträgen, weil deren Name den Vertragspartner nennen kann.
- **Datei fehlt oder ist fehlerhaft:** Die Firmen stehen ohne Angaben da, bei einem einzelnen fehlerhaften Eintrag nur diese eine. Der Grund steht im Log (`docker compose logs firmenportal`).
- **Abschalten:** Halte ein eigenes Skript an, lösche `PORTAL_ANSTEHEND_FILE` aus der `.env` und die Zeile `- ./anstehend:/anstehend:ro` aus `compose.yml`, starte mit `docker compose up -d` und lösche das Verzeichnis `anstehend/`.

### Datei ohne Werkzeug schreiben

In der Datei steht je Adresse der Firma, wie sie in `PORTAL_FIRMEN` steht, was `haben status --json` in ihrer Instanz unter `anstehend` nennt:

```json
{
  "https://nord.example.de": {
    "stand": "2027-01-05T13:00:00.000Z",
    "ueberfaelligeRechnungen": 3,
    "naechsteFrist": { "name": "Umsatzsteuer-Voranmeldung Dezember 2026", "tag": "2027-01-11" }
  }
}
```

`naechsteFrist` ist `null`, wenn keine Frist offen ist. Für Instanzen in den Verzeichnissen `nord` und `werkstatt` neben dem des Firmenportals genügt dieses Skript, aufgerufen im Verzeichnis des Firmenportals, auch von cron (es braucht `jq`). Eine Instanz, die nicht antwortet, steht bis zum nächsten Lauf ohne Angaben da. Bekommt eine Firma die Adresse einer anderen, rufst du das Skript gleich auf, sonst stehen dort noch deren Angaben:

```sh
mkdir -p anstehend
for firma in nord werkstatt; do
  (cd "../$firma" && timeout -k 5 60 docker compose exec -T app haben status --json) |
    jq --arg adresse "https://$firma.example.de" '{($adresse): .anstehend}'
done | jq -s 'add // {}' > anstehend/firmen.neu
chmod 755 anstehend && chmod 644 anstehend/firmen.neu && mv anstehend/firmen.neu anstehend/firmen.json
```
