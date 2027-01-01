---
title: "REST-API: Grundlagen, Fehler und Sicherheit"
description: >-
  Adresse, Anmeldung, Format, Einheiten, Listen und Grenzen der REST-API, die Form der Fehlermeldungen mit
  Statuscodes und die Sicherheit.
---

# Grundlagen

- **Adresse:** `https://<deine Adresse>/api/v1`. Die Version steht im Pfad. Innerhalb von `v1` kommen höchstens Felder und Endpunkte dazu, bei [Bankumsätzen](api-bankumsaetze.md) auch Arten in `kind` und bei eingelieferten Ausgangsrechnungen Werte in `herkunft`; ein Client sollte Unbekanntes in Antworten deshalb übergehen. Was nicht mehr dazu passt, kommt als `v2`.
- **Anmeldung:** Header `Authorization: Bearer hb_…`. Die Sitzung aus dem Browser reicht der API nicht, das Cookie zählt dort nicht.
- **Format:** JSON mit `Content-Type: application/json`, höchstens 1 MB je Anfrage. Nur das Hochladen von Belegen, von Rechnungen aus einem anderen Programm, von Anhängen an Rechnungsentwürfe und von [Kontoauszügen](api-kontoauszuege.md) nimmt `multipart/form-data`, mit der Grenze des Uploads unter Belege (20 MB je Datei) und höchstens 100 Feldern.
- **Einheiten wie überall in Haben:** Beträge in ganzen Cent (`5712` = 57,12 €), Steuersätze in Basispunkten (`1900` = 19 %, `700` = 7 %, `0`), Mengen in Tausendsteln (`1000` = 1 Stück, `1500` = 1,5 Stunden), Datum als `JJJJ-MM-TT`.
- **Fremdwährung:** Bei Rechnungen sind `net`, `tax` und `gross` in Euro umgerechnet, die Einzelpreise und ein Gesamtrabatt als Betrag stehen in der Währung der Rechnung; bei Angeboten stehen die Beträge in der Währung des Angebots.

  Auch bei Eingangsbelegen sind `net`, `tax` und `gross` in Euro umgerechnet; die Einzelansicht nennt in `amounts` und `lines` daneben die Beträge laut Beleg, und `PATCH` nimmt sie [in der Währung des Belegs](api-buchen.md).
- **Listen** haben `limit` (1 bis 500, Vorgabe 100) und meist `offset`. Diese Listen antworten mit `{ "data": […], "total": …, "limit": …, "offset": … }`. Die [Ist-Kosten](api-leistungen.md#gebuchte-ist-kosten) verwenden einen Cursor.
- **Grenze:** 120 Anfragen je Minute und Token, darüber `429` mit `Retry-After: 60`. Werkzeuge über MCP und die API zählen zusammen, das [Adressbuch](adressbuch.md#adressbuch-am-handy) hat eine eigene Grenze von 300.
- **Protokoll:** Jeder Aufruf steht ohne Inhalte unter **Letzte Aufrufe** (z. B. `POST /rechnungen`), 90 Tage lang. Was die API anlegt oder ändert, steht im Änderungsprotokoll mit dem Token als Akteur: seiner ID und seinem Namen (`api:5b1d0c4e-…:Shop-Automation`). Über die ID bleiben zwei Tokens mit gleichem Namen unterscheidbar, etwa nach Widerruf und Neuanlage; ältere Einträge tragen nur den Namen (`api:Shop-Automation`).

## Fehler

Jeder Fehler hat dieselbe Form, mit einer deutschen Meldung, bei ungültigen Eingaben und einem Teil der fachlichen Ablehnungen auch einer Liste je Feld:

```json
{
  "error": {
    "code": "validation_failed",
    "message": "Ungültige Eingabe. lines.0.taxRate: Ungültige Option: erwartet eine von 1900|700|0",
    "issues": [{ "path": "lines.0.taxRate", "message": "Ungültige Option: erwartet eine von 1900|700|0" }]
  }
}
```

| Status | `code` | Bedeutung |
| --- | --- | --- |
| 400 | `validation_failed`, `invalid_json`, `invalid_multipart` | Eingabe ungültig, unbekanntes Feld, kein JSON oder kein gültiges Formular |
| 401 | `unauthorized` | Kein, ein falsches, abgelaufenes oder widerrufenes Token, oder der Zugang ist ausgeschaltet |
| 403 | `forbidden` | Dem Token fehlt das genannte Recht oder die Instanz ist im [Nur-Lese-Modus](installation-konfiguration.md) für Änderungen gesperrt |
| 404 | `not_found` | Unbekannter Pfad oder Datensatz |
| 405 | `method_not_allowed` | Methode gibt es hier nicht; `Allow` nennt die erlaubten |
| 409 | `conflict` | Die Rechnung oder das Angebot ist festgeschrieben, Gesamtrabatt oder Zahlungsplan eines Angebotsentwurfs passen nicht zu den neuen Positionen, ein Angebot für eine Rechnung ist Entwurf, abgelehnt, durch eine neue Revision ersetzt oder schon abgerechnet, das PDF einer Rechnung oder eines Angebots wird angefragt, solange sie Entwurf sind, oder ein Entwurf, den nur Haben selbst bearbeitet (Storno, Korrektur, aus einem Angebot, einer Auftragsbestätigung oder [Lieferscheinen](lieferscheine.md#rechnung-aus-lieferscheinen)), eine Rechnung zur Auftragsbestätigung oder aus Lieferscheinen soll über die API ersetzt werden, oder der Entwurf oder Kontakt wurde während des Aufrufs mehrmals geändert; bei Belegen: dieselbe Datei liegt mit einer anderen oder ohne Referenz schon vor, `existingId` nennt den Beleg; bei Kontoauszügen: dieselbe Datei liegt an einem anderen Konto, `existingId` nennt den Auszug; beim [Ändern und Buchen](api-buchen.md) eines Belegs: die `version` ist nicht mehr aktuell, der Beleg wird gerade ausgelesen, ist schon gebucht (beim Buchen: mit einem anderen Stand) oder eine mögliche Dublette ist nicht bestätigt; bei Mandaten: die Referenz ist vergeben |
| 413, 415 | `payload_too_large`, `unsupported_media_type` | Body größer als 1 MB (Datei-Upload: Datei größer als 20 MB) oder nicht als JSON (Datei-Upload: nicht als `multipart/form-data`, oder die Datei ist beim Beleg kein PDF, Bild oder E-Rechnungs-XML, bei der Rechnung aus einem anderen Programm kein PDF und keine E-Rechnung in XML, beim Anhang kein PDF, beim Kontoauszug kein PDF, JPEG oder PNG) |
| 422 | `unprocessable` | Fachlich abgelehnt, etwa ein unbekannter Kontakt oder ein [Gesamtrabatt](api-abschlaege.md#gesamtrabatt) über der Summe der Positionen oder [Abschläge](api-abschlaege.md#abschlags--und-schlussrechnung), die sich nicht abziehen lassen |
| 429 | `rate_limited` | Zu viele Anfragen |
| 500 | `internal_error` | Fehler im Server; die Meldung nennt eine Fehler-ID, die Details stehen nur unter ihr im [Server-Log](installation-probleme.md) |

## Sicherheit

- Der Zugang ist standardmäßig aus. Tokens laufen nach 30, 90 oder 365 Tagen ab und lassen sich einzeln widerrufen. Gespeichert ist nur ihr SHA-256-Hash.
- Jedes Token hat nur die Rechte, die du ihm gibst. Keines kann stornieren oder etwas an ELSTER schicken, und keines sieht Zertifikat, Passwörter, API-Schlüssel oder Steuer-ID. Gebucht wird über die API nur beim [Festschreiben](api-festschreiben.md#festschreiben-und-versenden) mit `rechnungen:festschreiben`, das von Hand angelegte Entwürfe nicht anfasst, und beim [Buchen von Belegen](api-buchen.md) mit `belege:buchen`, nur mit der gelesenen `version`.
    - `rechnungen:extern` liefert Ausgangsrechnungen nur zum Übernehmen ein, [meldet den Versand](api-festschreiben.md#versand-melden) der über die API eingelieferten und liest nur den Stand der Einträge zum Übernehmen (auch aus Postfach, Belegen und dem Hochladen) und den [Nummernkreis](api-weitere-rechnungen.md#nummernkreise), nicht `GET /rechnungen`.
    - `belege:anlegen` kann Belege nur hinzufügen, nicht ändern, löschen oder herunterladen; `belege:bearbeiten` ändert ungebuchte Belege und bucht nichts. Dateien von Belegen gibt nur `belege:dateien` heraus, mit allem, was darin steht.
    - `bank:importieren` liefert nur in Quellen, die du am Konto freigegeben hast, und liest keine Umsätze.
    - `bank:lesen` liest die Umsätze aller nicht ausgeschlossenen Konten mit Gegenpartei und Verwendungszweck, auch die privater Konten; es ordnet nichts zu und bucht nichts.
    - `kontoauszuege:anlegen` legt [Kontoauszüge](api-kontoauszuege.md#was-das-token-sieht) nur als Entwurf an und liest keine Umsätze.
    - `uebersicht:lesen` liest nur, was die [Übersicht](api-uebersicht.md) nennt, keine PDFs und keine einzelnen Bankumsätze.
    - Die Mandate eines Kunden mit Kontoinhaber und IBAN liest nur `mandate:lesen` oder `mandate:schreiben`; das PDF einer Rechnung per Lastschrift (`rechnungen:lesen`) nennt die IBAN ihres Mandats. Kein Token ändert oder löscht ein Mandat.
- Die API meldet sich nur mit dem Token an, nie mit dem Sitzungscookie. Eine fremde Webseite, die du im selben Browser öffnest, kann sie deshalb nicht in deinem Namen aufrufen.
- Ein Token ist so viel wert wie seine Rechte. Halte es in den Zugangsdaten deines Werkzeugs, nicht im Klartext in Skripten oder Workflows, und erreichst du Haben aus dem Internet, dann nur über HTTPS.
- Jedes Token hat einen verantwortlichen Inhaber; wird er [gesperrt oder entfernt](steuerberatung.md#sperren-und-entfernen) oder verliert er im SSO-Modus die Inhaberrolle, deaktiviert Haben seine Tokens, siehe [Tokens nach Gruppenentzug](installation-sso.md#tokens-nach-gruppenentzug).

[Zurück zur REST-API](api.md)
