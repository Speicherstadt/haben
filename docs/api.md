---
title: "REST-API für Kontakte, Artikel, Rechnungsentwürfe, Angebote, Aufträge, Lieferscheine und Bankumsätze"
description: >-
  Kontakte, Artikel, Rechnungs-, Angebots- und Lieferscheinentwürfe aus eigenen Werkzeugen über die REST-API in Haben
  pflegen, Auftragsbestätigungen festschreiben und Bankumsätze liefern.
  Mit OpenAPI-Beschreibung.
---

# REST-API

Über die REST-API legen eigene Werkzeuge und Automationen Kontakte, Rechnungs- und Angebotsentwürfe und festgeschriebene Auftragsbestätigungen in Haben an, etwa eine Automation, die Bestellungen aus Etsy oder eBay holt. Haben bekommt dafür keine eigene Bestellverwaltung: Die Bestellung bleibt auf der Plattform, Haben schreibt die Rechnung dazu. Schreibt ein anderes Programm die Rechnung selbst, liefert es sie [zum Übernehmen](#ausgangsrechnungen-aus-einem-fremdsystem) ein. Ebenso liefern eigene Werkzeuge, Dokumentenarchive und Skripte Eingangsbelege an Haben, die dort unter **Belege** als „Zu prüfen“ landen.

Die Oberfläche einer solchen Automation kannst du als [eigene Seite](eigene-seiten.md) ins Menü von Haben hängen.

Die API **bucht nichts und schreibt keine Rechnung fest**, mit einer Ausnahme. Ein Entwurf aus der API ist ein Entwurf wie jeder andere: Du prüfst ihn in Haben und schreibst ihn dort mit einem Klick fest, denn erst mit dem Festschreiben bekommt die Rechnung ihre Nummer, ihr PDF und ihre Buchung. Die Ausnahme ist ein Token mit dem Recht `rechnungen:festschreiben`: Es schreibt bereits bezahlte Entwürfe der einen Quelle fest, die du beim Anlegen wählst, damit entsteht auch ihre Buchung, und versendet sie auf Wunsch per E-Mail ([Festschreiben und versenden](#festschreiben-und-versenden)). [Auftragsbestätigungen](#auftragsbestätigungen) bekommen dagegen direkt Nummer und PDF, ohne Buchung. Storno, Korrektur und alles, was an ELSTER geht, bleiben ein Klick in Haben. Ein Beleg aus der API wird erst gebucht, wenn du ihn in Haben geprüft hast.

| Bereich | Was die API kann |
| --- | --- |
| Kontakte | auflisten und suchen, lesen, anlegen, ändern (nicht löschen: Kontakte sind versioniert) |
| Rechnungen | alle lesen, auch festgeschriebene, mit [PDF](#pdf-festgeschriebener-rechnungen-und-angebote); Entwürfe anlegen, ändern und löschen, solange sie Entwurf sind, und ihnen [PDFs anhängen](#anhänge-an-rechnungsentwürfen); bereits bezahlte Entwürfe einer freigegebenen Quelle [festschreiben und versenden](#festschreiben-und-versenden) |
| Ausgangsrechnungen aus einem Fremdsystem | [PDF einliefern](#ausgangsrechnungen-aus-einem-fremdsystem), auch ein Storno als E-Rechnung; übernommen und gebucht wird in Haben |
| Wiederkehrende Rechnungen | [Vorlagen lesen, anlegen, ändern und löschen](#wiederkehrende-rechnungen); an jeder Rechnung steht, aus welcher Vorlage sie entstand |
| Angebote | alle lesen, auch festgeschriebene, mit [PDF](#pdf-festgeschriebener-rechnungen-und-angebote), der Antwort des Kunden und der Rechnung daraus; [Entwürfe](#angebotsentwürfe) anlegen, ändern und löschen, solange sie Entwurf sind; aus einem festgeschriebenen Angebot einen [Rechnungsentwurf](#rechnung-aus-einem-angebot) anlegen |
| Auftragsbestätigungen | [festschreiben, suchen, lesen und PDF herunterladen](#auftragsbestätigungen) |
| Lieferscheine | [Entwürfe zu einer Auftragsbestätigung anlegen, ändern und löschen, alle lesen und PDF herunterladen](#lieferscheine); festgeschrieben wird in Haben |
| Belege | hochladen (landen als „Zu prüfen“), auflisten und lesen, ob sie schon geprüft und gebucht sind; nicht ändern oder löschen |
| Artikel | Katalogartikel auflisten, suchen, lesen, anlegen und ändern |
| Leistungen | Zeiteinträge je Kunde auflisten, lesen, anlegen (mit Kennung wiederholbar) und löschen, etwa aus Kimai |
| Bank | Umsätze in eine am Konto freigegebene Quelle liefern und die Quellen mit ihrem Stand lesen; keine Umsätze lesen, nichts zuordnen |

Die vollständige Beschreibung als OpenAPI 3.1 liefert Haben selbst unter `https://<deine Adresse>/api/v1/openapi.json`, ohne Token. Werkzeuge wie Swagger UI, Bruno oder Postman lesen sie ein.

## Einrichten

1. **Einstellungen › KI-Assistenten und API** öffnen und **Zugang für KI-Assistenten und API einschalten**.
2. Unter **API-Tokens** einen Namen vergeben (z. B. „Shop-Automation“), die Gültigkeit wählen und unter **Rechte** nur ankreuzen, was das Werkzeug braucht. Für Bestellungen sind das meist „Kontakte lesen, anlegen und ändern“ und „Rechnungen lesen, Entwürfe anlegen, ändern und löschen“; den Haken bei „KI-Assistent (MCP)“ nimmst du dann heraus.
3. **Token anlegen** und das Token sofort kopieren: Haben speichert nur seinen SHA-256-Hash und zeigt es nie wieder an.

Es sind dieselben Tokens wie für die [KI-Assistenten](ki-assistenten.md); was ein Token darf, sagen allein seine Rechte. Anlegen und widerrufen kann sie nur der Inhaber, nicht der [Zugang der Steuerberatung](steuerberatung.md). Jedes Werkzeug sollte sein eigenes Token bekommen. **Widerrufen** sperrt es sofort, den Zugang ausschalten sperrt alle auf einmal.

| Recht | Erlaubt |
| --- | --- |
| `kontakte:lesen` | `GET /kontakte`, `GET /kontakte/{id}` |
| `kontakte:schreiben` | dazu `POST /kontakte`, `PATCH /kontakte/{id}` |
| `rechnungen:lesen` | `GET /rechnungen`, `GET /rechnungen/{id}`, `GET /rechnungen/{id}/pdf`, `GET /rechnungen/{id}/anhaenge`, `GET /rechnungen/wiederkehrend`, `GET /rechnungen/wiederkehrend/{id}` |
| `rechnungen:entwuerfe` | dazu `POST /rechnungen`, `PATCH /rechnungen/{id}`, `DELETE /rechnungen/{id}`, `POST /rechnungen/{id}/anhaenge`, `DELETE /rechnungen/{id}/anhaenge/{anhangId}`, `POST /angebote/{id}/rechnung` |
| `rechnungen:festschreiben` | alles von `rechnungen:lesen`, dazu `POST /rechnungen/{id}/festschreiben` (nur Entwürfe der gewählten Quelle) |
| `rechnungen:extern` | `POST /rechnungen/extern`, `GET /rechnungen/extern/{id}` |
| `rechnungen:vorlagen-anlegen` | `POST /rechnungen/wiederkehrend` |
| `rechnungen:vorlagen-bearbeiten` | `PATCH /rechnungen/wiederkehrend/{id}`, `DELETE /rechnungen/wiederkehrend/{id}` |
| `angebote:lesen` | `GET /angebote`, `GET /angebote/{id}`, `GET /angebote/{id}/pdf` |
| `angebote:entwuerfe` | dazu `POST /angebote`, `PATCH /angebote/{id}`, `DELETE /angebote/{id}` |
| `auftragsbestaetigungen:lesen` | `GET /auftragsbestaetigungen`, `GET /auftragsbestaetigungen/{id}`, `GET /auftragsbestaetigungen/{id}/pdf` |
| `auftragsbestaetigungen:anlegen` | dazu `POST /auftragsbestaetigungen` |
| `lieferscheine:lesen` | `GET /lieferscheine`, `GET /lieferscheine/{id}`, `GET /lieferscheine/{id}/pdf` |
| `lieferscheine:entwuerfe` | dazu `POST /lieferscheine`, `PATCH` und `DELETE /lieferscheine/{id}` |
| `belege:lesen` | `GET /belege`, `GET /belege/{id}` |
| `belege:anlegen` | dazu `POST /belege` |
| `artikel:lesen` | `GET /artikel`, `GET /artikel/{id}` |
| `artikel:schreiben` | dazu `POST /artikel`, `PATCH /artikel/{id}` |
| `leistungen:lesen` | `GET /leistungen`, `GET /leistungen/{id}` |
| `leistungen:schreiben` | dazu `POST /leistungen`, `DELETE /leistungen/{id}` |
| `bank:importieren` | `GET /bankquellen`, `POST /bankimporte` |
| `haben:lesen` | nur die Werkzeuge über [MCP](ki-assistenten.md), nicht die REST-API |

„Dazu“ bedeutet, dass das Recht auch die Lesezugriffe der Zeile darüber erlaubt. Ein Token ohne das nötige Recht bekommt `403`.

Bei `rechnungen:festschreiben` wählst du unter **Quelle zum Festschreiben** die `externalSource`, etwa `ebay`. Zur Wahl stehen nur Quellen, aus denen es schon Rechnungen gibt; lege also zuerst mit einem anderen Token einen Entwurf an. Gib dem Festschreiben ein eigenes Token, getrennt vom Token für die Entwürfe: So kannst du es einzeln widerrufen.

## Grundlagen

- **Adresse:** `https://<deine Adresse>/api/v1`. Die Version steht im Pfad. Innerhalb von `v1` kommen höchstens Felder und Endpunkte dazu; ein Client sollte unbekannte Felder in Antworten deshalb übergehen. Was nicht mehr dazu passt, kommt als `v2`.
- **Anmeldung:** Header `Authorization: Bearer hb_…`. Die Sitzung aus dem Browser reicht der API nicht, das Cookie zählt dort nicht.
- **Format:** JSON mit `Content-Type: application/json`, höchstens 1 MB je Anfrage. Nur das Hochladen von Belegen und von Anhängen an Rechnungsentwürfe nimmt `multipart/form-data`, mit der Grenze des Uploads unter Belege (20 MB je Datei).
- **Einheiten wie überall in Haben:** Beträge in ganzen Cent (`5712` = 57,12 €), Steuersätze in Basispunkten (`1900` = 19 %, `700` = 7 %, `0`), Mengen in Tausendsteln (`1000` = 1 Stück, `1500` = 1,5 Stunden), Datum als `JJJJ-MM-TT`. Bei Fremdwährung sind `net`, `tax` und `gross` in Euro umgerechnet, die Einzelpreise stehen in der Währung der Rechnung.
- **Listen** haben `limit` (1 bis 500, Vorgabe 100) und `offset` und antworten mit `{ "data": […], "total": …, "limit": …, "offset": … }`.
- **Grenze:** 120 Anfragen je Minute und Token, darüber `429` mit `Retry-After: 60`. Werkzeuge über MCP und die API zählen zusammen.
- **Protokoll:** Jeder Aufruf steht ohne Inhalte unter **Letzte Aufrufe** (z. B. `POST /rechnungen`), 90 Tage lang. Was die API anlegt oder ändert, steht im Änderungsprotokoll mit dem Token als Akteur: seiner ID und seinem Namen (`api:5b1d0c4e-…:Shop-Automation`). Über die ID bleiben zwei Tokens mit gleichem Namen unterscheidbar, etwa nach Widerruf und Neuanlage; ältere Einträge tragen nur den Namen (`api:Shop-Automation`).

### Fehler

Jeder Fehler hat dieselbe Form, mit einer deutschen Meldung und bei ungültigen Eingaben einer Liste je Feld:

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
| 403 | `forbidden` | Dem Token fehlt das Recht; die Meldung nennt es |
| 404 | `not_found` | Unbekannter Pfad oder Datensatz |
| 405 | `method_not_allowed` | Methode gibt es hier nicht; `Allow` nennt die erlaubten |
| 409 | `conflict` | Die Rechnung oder das Angebot ist festgeschrieben, Gesamtrabatt oder Zahlungsplan eines Angebotsentwurfs passen nicht zu den neuen Positionen, ein Angebot für eine Rechnung ist Entwurf, abgelehnt oder schon abgerechnet, das PDF einer Rechnung oder eines Angebots wird angefragt, solange sie Entwurf sind, oder ein Entwurf, den nur Haben selbst bearbeitet (Storno, Korrektur, Abschlag, Schlussrechnung, aus einem Angebot); bei Belegen: dieselbe Datei liegt mit einer anderen oder ohne Referenz schon vor, `existingId` nennt den Beleg |
| 413, 415 | `payload_too_large`, `unsupported_media_type` | Body größer als 1 MB (Beleg, Anhang: Datei größer als 20 MB) oder nicht als JSON (Beleg, Anhang: nicht als `multipart/form-data`, oder die Datei ist beim Beleg kein PDF, Bild oder E-Rechnungs-XML, beim Anhang kein PDF) |
| 422 | `unprocessable` | Fachlich abgelehnt, etwa ein unbekannter Kontakt |
| 429 | `rate_limited` | Zu viele Anfragen |
| 500 | `internal_error` | Fehler im Server; die Meldung nennt eine Fehler-ID, die Details stehen nur unter ihr im [Server-Log](installation-probleme.md) |

## Bereits bezahlte Rechnungen

Für `POST /rechnungen` und `PATCH /rechnungen/{id}` setzt du `paymentMethod` auf `bereits_bezahlt` und gibst `paidVia` (Zahlungsdienstleister oder `bar`) und `paidOn` (Datum als `JJJJ-MM-TT`) an. Das Zahlungsdatum darf vor dem Rechnungsdatum liegen. Bei `PATCH` bleiben ausgelassene Zahlungsangaben erhalten. Mit `paymentMethod: "ueberweisung"` entfernst du den Vermerk. Ohne Angabe gilt bei neuen Entwürfen Überweisung.

Die Antwort enthält die drei Felder. `paid`, `open` und `listStatus` folgen weiter der tatsächlichen Zahlungszuordnung. Siehe [Bereits bezahlt](rechnungen-zahlung.md#bereits-bezahlt).

## Rechnungen mit Lastschrift

Mit `paymentMethod: "lastschrift"` legen `POST /rechnungen` und `PATCH /rechnungen/{id}` einen Entwurf an, den Haben später am Fälligkeitstag einzieht ([Lastschrift](rechnungen-zahlung.md#lastschrift)). Das Mandat gibst du in `sepaMandateId` an. Ohne Angabe nimmt Haben das einzige Mandat des Kunden, das am Fälligkeitstag der Rechnung gilt; hat der Kunde keins oder mehrere, antwortet die API mit `422` und nennt den Grund, bei mehreren auch ihre IDs. Ein genanntes Mandat muss zum Kunden der Rechnung gehören, sonst `422`. Wie im Editor gehen Lastschrift und Skonto nicht zusammen: Ohne `skonto` bleibt es leer, eine Stufe in `skonto` lehnt die API mit `422` ab. Wechselt bei `PATCH` der Kunde und nennst du kein Mandat, gilt wieder das einzige gültige Mandat des neuen Kunden. Mit `paymentMethod: "ueberweisung"` entfällt das Mandat.

Die Antwort enthält `paymentMethod` und `sepaMandateId`. Festschreiben und Versenden bleiben in Haben; `POST /rechnungen/{id}/festschreiben` gilt weiter nur für bereits bezahlte Entwürfe.

## Bestell-, Auftrags- und Lieferscheinnummer

Ein Rechnungsentwurf nimmt `buyerOrderReference` (Bestellnummer des Kunden, BT-13), `sellerOrderReference` (eigene Auftragsnummer, BT-14) und `despatchAdviceReference` (Lieferscheinnummer, BT-16) an, je bis 100 Zeichen, leer = keine. Sie stehen im PDF und in der E-Rechnung an ihrem eigenen Feld ([Rechnungen](rechnungen.md#bestellnummer-auftrag-und-lieferschein)). `PATCH` ohne diese Felder behält sie. Die externe Referenz (unten) bleibt davon getrennt; soll die Bestellnummer der Plattform auf der Rechnung stehen, schick sie zusätzlich als `sellerOrderReference` oder `buyerOrderReference`.

Am Kontakt steht `lieferanschriften`: die gespeicherten [Lieferanschriften](kontakte.md#lieferanschriften), je mit `name`, `adresszusatz`, `strasse`, `plz`, `ort`, `land` und `vorgabe` (höchstens eine `true`). `POST /kontakte` und `PATCH /kontakte/{id}` setzen die ganze Liste (höchstens 50), ein `PATCH` ohne das Feld behält sie. Ein Entwurf aus der API nimmt die Vorgabe nicht von selbst; die gewählte Anschrift geht als `deliveryAddress` mit.

`deliveryAddress` setzt an Rechnungs- und Angebotsentwürfen eine abweichende [Lieferanschrift](rechnungen.md#lieferanschrift): `name` (Empfänger), `adresszusatz` (optional), `strasse`, `plz`, `ort` und `land` (ISO 3166-1, etwa `DE`). Eine deutsche PLZ hat fünf Ziffern; sonst antwortet die API mit `400` und nennt das Feld, etwa `deliveryAddress.plz`. `null` entfernt sie, `PATCH` ohne das Feld behält sie. Die Antwort nennt sie mit leerem `adresszusatz`, wenn keiner eingetragen ist, ohne abweichende Lieferanschrift `null`.

`propertyRetention: true` ergänzt den festen [Aufbewahrungshinweis für private Grundstücksleistungen](rechnungen.md#aufbewahrungshinweis-bei-grundstücksleistungen) im PDF und in BT-22 der E-Rechnung. Beim Anlegen ist die Vorgabe `false`; ein `PATCH` ohne Feld behält die Auswahl, `false` schaltet sie aus. Die Antwort liefert den gespeicherten Wahrheitswert. Festgeschriebene Rechnungen bleiben unveränderlich.

## Umsatzsteuer und Gesamtumsatz

`taxTreatment` bestimmt die [Umsatzsteuer-Behandlung](rechnungen.md#umsatzsteuer-auf-der-rechnung). `taxDetails` hält die ausdrücklich geprüfte Zuordnung für den ganzen Beleg fest. Beispiel für Unterricht nach § 4 Nr. 21 UStG:

```json
{
  "taxTreatment": "steuerfrei",
  "taxDetails": {
    "exemption": { "number": "21" },
    "ancillary": null,
    "foreignPlace": null,
    "assetDisposal": false
  }
}
```

- `exemption`: Vorschrift mit `number` und gegebenenfalls `letter`, etwa `{ "number": "14", "letter": "a" }`. Für eine zugeordnete Vorschrift entsteht der Befreiungshinweis daraus; ein alter Freitext wird nicht als Vorschrift ausgewertet.
- `ancillary`: `true` oder `false` für einen Hilfsumsatz, `null` für ungeklärt. Das betrifft die Zählung bestimmter Befreiungen im [Gesamtumsatz nach § 19 UStG](auswertungen.md#gesamtumsatz-nach--19-ustg).
- `foreignPlace`: `null` oder der tatsächliche Leistungsort mit Ländercode und bestätigter Behandlung, etwa `{ "country": "AT", "noForeignVat": true }`. Für ein [umsatzsteuerliches Sondergebiet](umsatzsteuer-sondergebiete.md) ist `postalCode` optional, etwa `{ "country": "DE", "postalCode": "27498", "noForeignVat": true }` für Helgoland. Die Kundenanschrift ersetzt diese ausdrückliche Prüfung nicht; änderst du den Ort, bestätigst du die Behandlung neu. `eu_sonstige` setzt einen anderen EU-Leistungsort ohne auszuweisende ausländische Umsatzsteuer voraus; ausländische Steuersätze, OSS und § 19a sind nicht enthalten.
- `assetDisposal`: `true` beim Verkauf eines Wirtschaftsguts des Anlagevermögens, sonst `false`.

Ohne `taxDetails` wird beim Anlegen `null` gespeichert; ein `PATCH` ohne Feld behält die gespeicherte Zuordnung, `null` hebt sie auf. Fehlende Angaben bleiben in der Gesamtumsatz-Auswertung ungeklärt. Beim Festschreiben gelten dieselben Prüfungen wie im Editor, einschließlich der Kleinunternehmer-Sperren.

## Rechnungsaustausch

Ein normaler Rechnungsentwurf kann in `replacesInvoiceId` die ID einer früheren festgeschriebenen Rechnung nennen. `PATCH` ohne das Feld behält den Bezug, `null` entfernt ihn. Beim Festschreiben in Haben muss die frühere Rechnung storniert sein. Kunde, Leistung, Steuerbehandlung, Währung, Kurs und Beträge je Steuersatz müssen übereinstimmen. Haben übernimmt ein hinterlegtes Angebot des Vorgängers. Bereits erfasste Zahlungen bleiben an der ursprünglichen Rechnung.

## Externe Referenz: eine Rechnung je Bestellung

Ein Rechnungsentwurf kann eine externe Referenz tragen: `externalSource` ist die Plattform (Kleinbuchstaben, Ziffern, `.`, `-`, `_`, etwa `etsy` oder `ebay`), `externalId` die Bestellnummer dort. Beide gibt es nur zusammen, und zusammen sind sie eindeutig.

- **Kein Duplikat:** Schickt ein Workflow dieselbe Bestellung ein zweites Mal, legt Haben nichts an, sondern antwortet mit `200` und der vorhandenen Rechnung, unverändert. Neu angelegt heißt `201`. Das gilt auch, wenn zwei Anfragen gleichzeitig kommen; ein eindeutiger Index in der Datenbank sichert es ab.
- **Rechnung zur Bestellung finden:** `GET /rechnungen?externalSource=etsy&externalId=3141592653`.
- **Die Referenz gehört zum Vorgang:** Sie lässt sich nach dem Anlegen nicht ändern. Wird der Entwurf gelöscht, ist sie wieder frei. Nach dem Festschreiben ist sie Teil der Rechnung, gesperrt und versiegelt wie die übrigen Felder ([Hash-Kette und Siegel](buchhaltung.md#manipulationserkennung-hash-kette-und-siegel)); dieselbe Bestellung liefert dann weiter diese Rechnung. Ein Storno trägt keine Referenz.

## Beispiele

Die Beispiele nehmen an, dass Adresse und Token in Variablen stehen:

```sh
HABEN=https://haben.example.de/api/v1
TOKEN=hb_…
```

Kontakt zu einer E-Mail-Adresse suchen (`q` sucht in Name, E-Mail und Kundennummer):

```sh
curl -s "$HABEN/kontakte?q=anna@example.com" -H "Authorization: Bearer $TOKEN"
```

Kontakt anlegen; nur `name` ist Pflicht, `land` ist ohne Angabe `DE`, die Kundennummer vergibt Haben, wenn unter Einstellungen ein Format steht:

```sh
curl -s -X POST "$HABEN/kontakte" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name": "Anna Muster", "strasse": "Lindenweg 3", "plz": "10115", "ort": "Berlin", "email": "anna@example.com"}'
```

Rechnungsentwurf zu einer Etsy-Bestellung, zwei Becher zu je 24,00 € netto mit 19 %. Nicht genannte Felder nehmen die Vorgaben aus den Firmendaten (Zahlungsziel, Format, Kleinunternehmer) und Einleitung und Hinweis aus dem [Standard-Textbaustein für Rechnungen](rechnungen.md#standard-je-belegart), Format, Sprache, Skonto und [Zahlungskonto](rechnungen-zahlung.md#zahlungskonto) wie im Rechnungseditor vom Kontakt (sein Standardformat, mit Leitweg-ID XRechnung), das Datum ist heute:

```sh
curl -s -X POST "$HABEN/rechnungen" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{
  "contactId": "8b0c…",
  "externalSource": "etsy",
  "externalId": "3141592653",
  "note": "Danke für deine Bestellung!",
  "lines": [
    { "description": "Keramikbecher handgemacht", "quantity": 2000, "unit": "Stk.", "unitPrice": 2400, "taxRate": 1900 }
  ]
}'
```

Je Position nimmt die API optional `detail` (Text unter der Bezeichnung, BT-154), `itemNumber` (Artikelnummer, BT-155, bis 50 Zeichen) und `arbeitskosten` an. `arbeitskosten: true` kennzeichnet Arbeits-, Maschinen- und Fahrtkosten; ihr Anteil steht dann unter den Summen und in BT-22 ([§ 35a EStG](rechnungen.md#arbeits--maschinen--und-fahrtkosten--35a-estg)). Ohne Feld gilt `false`. Die Positionen gliedern `heading` (Überschrift über der Position, leer = keine), `subtotalAfter` (Zwischensumme danach) und `hidePrice` (Einzelpreis, Betrag und Rabatt im PDF leer, im XML eine Pauschale); Summen ändern sie nicht ([Überschriften, Zwischensummen und Paketpreise](rechnungen.md#überschriften-zwischensummen-und-paketpreise)). Ohne Feld gilt `""` bzw. `false`. Den Haken, die Positionen nach Überschriften zu nummerieren, kennt die API nicht: Über sie angelegte Belege zählen 1, 2, 3, ein `PATCH` lässt den in Haben gesetzten Haken stehen.

Die Antwort enthält Summen, Positionen und `url`, den Link auf den Entwurf in Haben:

```json
{
  "id": "5f3e…",
  "status": "draft",
  "listStatus": "entwurf",
  "number": null,
  "net": 4800,
  "tax": 912,
  "gross": 5712,
  "externalSource": "etsy",
  "externalId": "3141592653",
  "url": "https://haben.example.de/rechnungen/5f3e…",
  "lines": [{ "position": 1, "description": "Keramikbecher handgemacht", "quantity": 2000, "unit": "Stk.", "unitPrice": 2400, "taxRate": 1900, "net": 4800, "detail": "", "itemNumber": "" }]
}
```

Skonto steht in `skonto` als Liste von Stufen, Frist in Tagen ab dem Rechnungsdatum und Satz in Basispunkten: `"skonto": [{ "days": 10, "percent": 200 }]` für 2 % in 10 Tagen, `[]` für keins. Ohne Angabe gilt das Skonto des Kontakts, sonst das aus den Firmendaten, ohne Stufen über das Zahlungsziel hinaus; bei Fremdwährung und bei Lastschrift keins (siehe [Skonto](rechnungen-zahlung.md#skonto)).

Endpreise inklusive Umsatzsteuer, wie in Shops üblich, gehen mit `"priceMode": "brutto"`; dann ist `unitPrice` der Bruttopreis in Cent. Einheiten sind `Std.`, `Tag`, `Monat`, `Stk.`, `Psch.`, `km` und die [eigenen Einheiten](rechnungen.md#eigene-einheiten), mit ihrer Bezeichnung als Text.

Entwurf ändern, nur die genannten Felder; `lines` ersetzt alle Positionen. Ohne `skonto` passt sich das Skonto des Entwurfs an: Stufen über ein neues Zahlungsziel hinaus entfallen, bei Fremdwährung und bei Lastschrift entfällt es ganz. Beispiel:

```sh
curl -s -X PATCH "$HABEN/rechnungen/5f3e…" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"serviceFrom": "2026-11-02", "serviceTo": "2026-11-02"}'
```

Entwurf löschen (antwortet `204`), etwa wenn die Bestellung storniert wurde, bevor du die Rechnung festgeschrieben hast:

```sh
curl -s -X DELETE "$HABEN/rechnungen/5f3e…" -H "Authorization: Bearer $TOKEN"
```

Ist die Rechnung schon festgeschrieben, antworten Ändern und Löschen mit `409`. Korrigiert wird dann in Haben per Storno ([Rechnungen](rechnungen.md)). Ob eine Rechnung bezahlt ist, zeigen `listStatus`, `paid` und `open` aus dem Bankabgleich.

## Ablauf für Bestellungen

1. Neue Bestellungen von der Plattform holen (Trigger oder Zeitplan).
2. `GET /kontakte?q=<E-Mail>`; ist `total` 0, den Kontakt mit `POST /kontakte` anlegen.
3. `POST /rechnungen` mit `contactId`, `externalSource`, `externalId` und den Positionen. Läuft der Abruf doppelt, kommt `200` mit der vorhandenen Rechnung statt eines Duplikats.
4. In Haben die Entwürfe prüfen und festschreiben, dann wie gewohnt versenden. Oder der Dienst entscheidet selbst: Ist die Bestellung bezahlt, ruft er mit einem eigenen Token `POST /rechnungen/{id}/festschreiben` mit `{"senden": true}` auf ([Festschreiben und versenden](#festschreiben-und-versenden)).

## Festschreiben und versenden

`POST /rechnungen/{id}/festschreiben` mit dem Body `{}` schreibt einen Entwurf fest, `{"senden": true}` schickt ihn danach mit der Vorlage an die E-Mail-Adresse des Kunden. Haben macht dabei dasselbe wie **Direkt festschreiben** einer [wiederkehrenden Rechnung](rechnungen.md#wiederkehrende-rechnungen): Nummer, PDF, E-Rechnung und Buchung entstehen wie beim Festschreiben von Hand. Der Versand steht an der Rechnung unter **Per E-Mail**.

Festgeschrieben wird nur ein Entwurf, der

- die `externalSource` des Tokens trägt, sonst `403`; ohne externe Referenz `422`,
- die Zahlungsart `bereits_bezahlt` hat ([Bereits bezahlte Rechnungen](#bereits-bezahlte-rechnungen)), sonst `422`; das gilt auch für eine schon in Haben festgeschriebene Rechnung, die versendet werden soll,
- keinen Hinweis hat, der im Editor das Festschreiben verhindert. Sonst kommt `422` mit den Hinweisen in `issues`. Als `422` kommt auch die Rückfrage zur Kleinunternehmergrenze, die ein Token nicht bestätigen kann.

Mit `senden` braucht Haben einen [E-Mail-Zugang](einrichtung-email.md) und am Kontakt eine E-Mail-Adresse. Fehlt eins davon, kommt `422`, und nichts wird festgeschrieben. Bei `422` bleibt der Entwurf unverändert.

Die Antwort `200` ist die Rechnung wie bei `GET /rechnungen/{id}`, dazu `festgeschrieben` (`false`, wenn sie schon vorher festgeschrieben war) und `versand.status`:

| `versand.status` | Bedeutung |
| --- | --- |
| `nicht_verlangt` | ohne `senden` |
| `gesendet` | jetzt per E-Mail gegangen |
| `schon_gesendet` | ging schon früher erfolgreich, keine zweite Mail |
| `fehlgeschlagen` | festgeschrieben, die Mail nicht; `versand.fehler` nennt den Grund |

Der Aufruf lässt sich gefahrlos wiederholen: Eine festgeschriebene Rechnung bekommt keine zweite Nummer, und eine Mail geht nur, solange noch keine erfolgreich gegangen ist. Nach `fehlgeschlagen` holt derselbe Aufruf den Versand nach.

## PDF festgeschriebener Rechnungen und Angebote

`GET /rechnungen/{id}/pdf` und `GET /angebote/{id}/pdf` liefern das gespeicherte PDF: bei eigenen Rechnungen und Angeboten das beim Festschreiben erzeugte, bei übernommenen Rechnungen das aus dem alten Programm. Bei ZUGFeRD steckt das XML im PDF; das XML einer XRechnung liefert die API nicht. Für Rechnungen gilt das auch für Storno und Korrektur.

```sh
curl -sf -o rechnung.pdf "$HABEN/rechnungen/5f3e…/pdf" -H "Authorization: Bearer $TOKEN"
```

- **Antwort:** `200` mit `Content-Type: application/pdf`, als Download unter dem Namen wie im Anhang der E-Mail (in der Sprache der Rechnung, etwa `Rechnung-<Nummer>.pdf` oder `Invoice-<Nummer>.pdf`, bei Angeboten `Angebot-<Nummer>.pdf`).
- **Entwurf:** `409`; das PDF entsteht erst beim Festschreiben. Die Vorschau eines Entwurfs gibt es nur in Haben.

## Anhänge an Rechnungsentwürfen

Ein Werkzeug, das Entwürfe anlegt, kann ihnen PDF-Dateien mitgeben, etwa einen Leistungsnachweis oder einen unterschriebenen Prüfbericht. Es sind dieselben [zusätzlichen Anhänge](rechnungen.md#zusätzliche-anhänge) wie im Editor: Sie stehen dort unter **Anhänge**, und beim Versand per E-Mail wählst du in Haben, welche mitgehen. `POST /rechnungen/{id}/festschreiben` mit `senden` schickt die Rechnung ohne sie.

```sh
curl -s -X POST "$HABEN/rechnungen/5f3e…/anhaenge" -H "Authorization: Bearer $TOKEN" -F "datei=@Pruefbericht-2026-09.pdf"
```

- **Nur am Entwurf:** Ist die Rechnung festgeschrieben, antwortet die API mit `409`.
- **Datei:** eine PDF je Anfrage im Feld `datei`, höchstens 20 MB, höchstens zehn je Rechnung (der elfte `422`). Haben erkennt den Typ am Inhalt: Ein anderes Format ergibt `415`, eine leere Datei `400`, eine zu große `413`. Der Dateiname aus dem Upload steht in der E-Mail und im Archiv.
- **Antwort:** `201` mit `id`, `filename`, `size`, `sha256` und `createdAt`. Hängt dieselbe Datei schon an der Rechnung, kommt `200` mit dem vorhandenen Anhang; ein wiederholter Aufruf verdoppelt also nichts.
- **Lesen und entfernen:** `GET /rechnungen/{id}/anhaenge` listet alle Anhänge, auch die in Haben angehängten und auch nach dem Festschreiben. `DELETE /rechnungen/{id}/anhaenge/{anhangId}` entfernt einen am Entwurf (`204`); gehört der Anhang nicht zu dieser Rechnung, kommt `404`.

## Ausgangsrechnungen aus einem Fremdsystem

Schreibt ein anderes Programm deine Rechnungen mit eigener Nummer und eigenem PDF, etwa ein Shop oder eine Praxissoftware, liefert es das PDF mit `POST /rechnungen/extern` ein. Die Datei wartet dann in Haben auf der Seite **Rechnungen** unter **Zu übernehmen**, mit dem Namen des Tokens als Quelle; übernommen und gebucht wird dort mit demselben Formular wie beim Hochladen ([Rechnungen aus einem Fremdsystem](rechnungen.md#rechnungen-aus-einem-fremdsystem)).

```sh
curl -s -X POST "$HABEN/rechnungen/extern" -H "Authorization: Bearer $TOKEN" -F "datei=@Rechnung-SHOP-1042.pdf" \
  -F 'angaben={"number":"SHOP-1042","issueDate":"2026-11-30","dueDate":"2026-12-14","contactId":"7d1e…","taxes":[{"rate":1900,"net":10000,"tax":1900}]}'
```

- **Datei:** ein PDF je Anfrage im Feld `datei` oder `file`, höchstens 20 MB; ein anderes Format ergibt `415`. Steckt eine E-Rechnung (ZUGFeRD) darin, liest Haben die Angaben daraus.
- **Angaben** (optional, JSON im Feld `angaben`) füllen das Formular für ein PDF ohne E-Rechnung vor: `number`, `issueDate`, `dueDate`, `serviceFrom`, `serviceTo`, `contactId`, `taxTreatment` und `taxes` mit `rate` in Basispunkten (0, 700 oder 1900), `net` und `tax` in Cent, jeden Satz einmal. Unbekannte Felder oder ungültige Werte ergeben `400`, ein unbekannter Kunde `422` wie bei Entwürfen. Bei einer E-Rechnung gilt die Datei; was sie nicht nennt (Fälligkeit, Leistungszeitraum, ein Kunde, der zu einem Kontakt passt), kommt aus den Angaben. Was die Angaben anders nennen, steht in `hinweise`.
- **Storno:** Ein Storno einer übernommenen Rechnung kommt auf demselben Weg, als E-Rechnung mit Bezug auf die Rechnung (BT-25) und ohne `angaben` (sonst `422`). `art` ist dann `storno`, `storniert` nennt die Rechnung, sobald Haben sie kennt.
- **Antwort:** `201` mit `id`, `status` (`offen`), `art` (`rechnung`, `storno` oder ohne E-Rechnung `unbekannt`), `hinweise` und `url`. Dieselbe Datei ein zweites Mal ergibt `200` mit dem vorhandenen Eintrag, auch wenn er schon übernommen oder verworfen ist.
- **Stand:** `GET /rechnungen/extern/{id}` sagt, ob die Datei noch wartet (`offen`), übernommen ist (`uebernommen`, mit `invoiceId`; die Rechnung selbst liest `GET /rechnungen/{id}` mit `rechnungen:lesen`) oder verworfen (`verworfen`).

## Wiederkehrende Rechnungen

`GET /rechnungen/wiederkehrend` listet alle Vorlagen, aktive zuerst, dann nach dem nächsten Termin; `contactId` und `status` grenzen die Liste ein. `GET /rechnungen/wiederkehrend/{id}` liefert eine Vorlage. Beide nennen Kunde, Positionen, Intervall, nächsten Termin (`nextDate`), Enddatum, letzte Ausführung (`lastRunAt`) und `status`: `aktiv`, `pausiert` oder `beendet` (Enddatum erreicht). Jede Rechnung aus einer Vorlage trägt `recurringId` und den Termin `recurringDate`; `GET /rechnungen?recurringId=…` listet alle Rechnungen einer Vorlage.

`POST /rechnungen/wiederkehrend` legt eine [Vorlage](rechnungen.md#wiederkehrende-rechnungen) für einen vorhandenen Kunden an. Beispiel für einen monatlichen Termin:

```json
{
  "name": "Monatlicher Service",
  "contactId": "00000000-0000-4000-8000-000000000000",
  "nextDate": "2027-01-31",
  "recurrence": "P1M",
  "lines": [
    { "description": "Servicepauschale", "quantity": 1000, "unit": "Stk.", "unitPrice": 5000, "taxRate": 1900 }
  ]
}
```

`recurrence` ist das Intervall als Dauer nach ISO 8601: `P1W`, `P2W` oder `P4W` für jede, jede zweite oder vierte Woche, `P1M`, `P2M`, `P3M` oder `P6M` für Monate und `P1Y` für jährlich. Die Antwort `201 Created` enthält die ID und unter `url` den Link zur Vorlage. Öffne die pausierte Vorlage in Haben, prüfe die Daten und aktiviere sie dort. Nach der Aktivierung legt Haben zu jedem Termin einen Rechnungsentwurf an. Pro erfolgreichem Aufruf entsteht eine Vorlage.

`PATCH /rechnungen/wiederkehrend/{id}` ändert eine pausierte Vorlage. Sende die Felder, die du ändern willst, etwa `{"name":"Neuer Name"}`. `lines` ersetzt alle Positionen, `"endDate": null` entfernt das Enddatum. Je nach Steuerbehandlung leitet Haben die Preisart und den Befreiungshinweis ab. Ablaufmodus und E-Mail-Versand stellst du in Haben ein. Die Antwort `200 OK` enthält `id`, `active: false` und `url`. Für eine aktive Vorlage meldet Haben `409 Conflict`.

`DELETE /rechnungen/wiederkehrend/{id}` löscht eine Vorlage und antwortet mit `204 No Content`. Solange eine daraus erzeugte Rechnung oder ein Entwurf vorhanden ist, meldet Haben `409 Conflict`. Fehlt die Vorlage, antworten alle Endpunkte mit `{id}` mit `404 Not Found`.

## Angebote

`GET /angebote` listet alle Angebote, Entwürfe zuerst, dann nach Nummer absteigend; `status` (`draft` oder `final`), `contactId` und `number` grenzen die Liste ein. Mit `number` prüft etwa eine Auftragsverwaltung die Angebotsnummer an einem Auftrag. `GET /angebote/{id}` liefert das Angebot mit Positionen.

`listStatus` ist der Stand wie in der Angebotsliste: `entwurf`, `offen`, `abgelaufen` (nach `validUntil`), `angenommen`, `abgelehnt` oder `abgerechnet`, sobald es eine nicht stornierte Rechnung über das ganze Angebot gibt, also die Rechnung aus dem Angebot oder die Schlussrechnung (`invoiceId`, `invoiceNumber`, auch als Entwurf). Abschlagsrechnungen zählen dabei nicht: Nach einem Abschlag bleibt das Angebot `angenommen` und `invoiceId` leer. Optionale Positionen und Alternativen tragen `kind` (`optional` oder `alternative`) und zählen nicht zu `net`, `tax` und `gross`; welche davon der Kunde gewählt hat, steht in `choices` (Positionsnummern). Rabatte sind wie bei Rechnungen in den Beträgen enthalten, aber nicht einzeln ausgewiesen.

Die Antwort des Kunden, Abschlags- und Schlussrechnungen bleiben ein Klick in [Angebote](angebote.md); die Rechnung über alles legt auch die API an ([Rechnung aus einem Angebot](#rechnung-aus-einem-angebot)). `url` führt zur Seite des Angebots.

### Angebotsentwürfe

Mit `angebote:entwuerfe` legt `POST /angebote` einen Entwurf an, etwa aus einer Kalkulation oder einer Notiz, die ein KI-Assistent ausgelesen hat. Pflicht sind nur die Positionen (`lines`), aufgebaut wie bei der Rechnung. `kind` (`optional` oder `alternative`) macht eine Position zur [Wahlmöglichkeit](angebote.md#optionale-und-alternative-positionen); ohne `kind` zählt sie zur Summe. Was fehlt, nimmt die Vorgaben eines neuen Angebots in Haben: `issueDate` heute, `validUntil` 30 Tage nach dem Angebotsdatum, Einleitung und Hinweis aus den [Standard-Textbausteinen](rechnungen.md#standard-je-belegart) für Angebote, die Steuer aus den Firmendaten, die Sprache des Kunden und die [Standardanhänge](angebote.md#anhänge). `contactId` muss ein Kunde sein.

Mit `externalSource` (z. B. `desk`) und `externalId` (stabile Vorgangs-ID) legst du je Referenz ein Angebot an. Beide Felder gehören zusammen. Beim Anlegen antwortet Haben mit `201`. Wiederholungen liefern mit `200` dasselbe Angebot in seinem aktuellen Stand zurück, auch nach dem Festschreiben. Beide Antworten haben einen `Location`-Header. Eine Wiederholung ändert das Angebot nicht. Wurde der Entwurf bewusst gelöscht, kann die Referenz erneut verwendet werden. Ohne Referenz legt jeder Aufruf einen eigenen Entwurf an.

`PATCH /angebote/{id}` ändert nur die genannten Felder, `lines` ersetzt alle Positionen. Rabatte, Zahlungsplan, Ansprechpartner und Zahlungskonto setzt nur Haben: Ein Gesamtrabatt, ein Zahlungsplan und das Zahlungskonto bleiben bei einem `PATCH` stehen, Positionsrabatte gehen mit den alten Positionen, und wechselt der Kunde, entfällt der Ansprechpartner und es gilt das bevorzugte Zahlungskonto des neuen Kunden. Passen Gesamtrabatt oder Zahlungsplan nicht zu den neuen Positionen, etwa ein fester Rabatt über der neuen Summe, antwortet die API mit `409`, und der Entwurf bleibt, bis du sie in Haben anpasst. `DELETE /angebote/{id}` löscht den Entwurf mit seinen Anhängen. Ein festgeschriebenes Angebot lässt sich über die API weder ändern noch löschen (`409`).

### Rechnung aus einem Angebot

`POST /angebote/{id}/rechnung` legt aus einem festgeschriebenen Angebot einen Rechnungsentwurf an, wie **Rechnung erstellen** am Angebot in Haben; was er übernimmt, steht unter [Antwort und Rechnung](angebote.md#antwort-und-rechnung). Das Datum ist heute, und das Angebot gilt danach als angenommen. Die Antwort `201` ist die Rechnung wie bei `GET /rechnungen/{id}`, mit `quoteId`. Der Body ist ein JSON-Objekt, `{}` genügt; alle Felder sind freiwillig:

- `choices`: die gewählten optionalen und alternativen Positionen, als Nummern der Positionen im Angebot; ohne sie gilt die in Haben gespeicherte Auswahl.
- `lines`: Zusatzzeilen nach den Positionen des Angebots, aufgebaut wie bei der Rechnung. Ein Gesamtrabatt des Angebots gilt auch für sie.
- `lineDetails`: Text je Position, etwa Seriennummern, die erst beim Ausliefern feststehen: `[{"position": 1, "detail": "Seriennummern: A123, A124"}]`. `position` ist das Feld `position` der Zeile aus `GET /angebote/{id}`, wie bei `choices`, nicht die Nummer im PDF (dort mit Gruppen etwa „2.1“). Haben hängt den Text in einer neuen Zeile an `detail` der Position an; der Text aus dem Angebot bleibt.
- `deliveryAddress`: die [Lieferanschrift](rechnungen.md#lieferanschrift) dieser Rechnung, aufgebaut wie bei Rechnungsentwürfen. Fehlt das Feld, gilt die des Angebots; `null` heißt wie Rechnungsanschrift. Der Lieferschein zur festgeschriebenen Rechnung zeigt sie.
- `externalSource` und `externalId`: wie bei `POST /rechnungen`. Gibt es die Referenz schon, kommt diese Rechnung mit `200` unverändert zurück.

Ist das Angebot Entwurf, abgelehnt oder schon abgerechnet, oder hat es festgeschriebene Abschlagsrechnungen, antwortet Haben mit `409`; die Schlussrechnung legst du dann in Haben an. Mit `422` lehnt Haben ab:

- eine Auswahl, die nicht zu den Positionen passt,
- Zusatzzeilen, mit denen die Rechnung mehr als 200 Positionen hätte oder der Gesamtrabatt des Angebots über der Summe läge,
- `lineDetails` für eine Position, die nicht zum Auftrag gehört (unbekannt oder nicht gewählt), oder mit der ihr Text länger als 2000 Zeichen würde; hier nennt `issues` das Feld, etwa `lineDetails.0.position`.

Den Entwurf änderst du in Haben. Festgeschrieben und versendet wird er wie jeder Entwurf aus der API: in Haben, ein bereits bezahlter mit externer Referenz auch über [Festschreiben und versenden](#festschreiben-und-versenden).

## Auftragsbestätigungen

`POST /auftragsbestaetigungen` legt eine festgeschriebene Auftragsbestätigung mit eigener Nummer und PDF an. Pflicht sind `externalSource` und `externalId` im Format der [externen Referenz](#externe-referenz-eine-rechnung-je-bestellung): die Plattform in Kleinbuchstaben, Ziffern, `.`, `-` und `_` (höchstens 40 Zeichen), die Bestellnummer bis 100 Zeichen. Für einen Auftrag ohne Angebot sende die ID eines vorhandenen Kunden als `contactId` und die Positionen als `lines`. Rabatte gehen als `lines[].discount` und `discount`, je `{ "kind": "prozent", "value": 1000 }` (Basispunkte) oder `{ "kind": "betrag", "value": 5000 }` (Cent), gerechnet wie im [Editor](rechnungen.md#rabatte). Mit `buyerOrderReference` kannst du die Bestellnummer zusätzlich auf das PDF setzen.

Wenn Haben die bestätigte Auswahl eines angenommenen Angebots übernehmen soll, sende `quoteId` statt `contactId` und `lines`; Lieferanschrift und Rabatte kommen dann aus dem Angebot. Das optionale `issueDate` ist ohne Angabe das heutige Datum.

Ein unbekanntes Feld, etwa `deliveryAddress`, lehnt Haben mit `400` ab. Mit `422` antwortet es, wenn das Angebot nicht angenommen ist, `issueDate` vor dem Tag der Annahme liegt oder in den Firmendaten eine Angabe für den Beleg fehlt.

Beim ersten Aufruf kommt `201 Created`, bei späteren und parallelen Aufrufen für dieselbe Referenz `200 OK` mit der vorhandenen, unveränderten Bestätigung. Beide Antworten liefern `Location`, die Bestätigungsnummer, `pdfUrl` und `url`, die Seite der Bestätigung in Haben.

Mit `GET /auftragsbestaetigungen?externalSource=testshop&externalId=TEST-001` findest du die Bestätigung zur Bestellung. `GET /auftragsbestaetigungen/{id}` liest ihre Angaben mit Einleitung (`intro`), Schlusstext (`note`), Bestellnummer des Kunden (`buyerOrderReference`) und Leistungszeitraum, dazu je Position unter `lines` Artikelnummer (`itemNumber`), Netto (`net`), die bestätigte (`confirmed`), gelieferte (`delivered`), in Lieferschein-Entwürfen stehende (`inDrafts`) und offene Menge (`open`) und unter `references` das Angebot, alle nicht stornierten Rechnungen dazu (`invoices`, auch Abschläge und Entwürfe) und die Lieferscheine. Als geliefert zählen nur festgeschriebene Lieferscheine. Rufe das gespeicherte PDF unter `pdfUrl` mit demselben oder einem Token mit Leserecht ab. Der Download hat den Medientyp `application/pdf`.

## Lieferscheine

Eine Integration, die die Auslieferung führt, legt je Paket einen [Lieferschein](angebote.md#lieferscheine) zu einer festgeschriebenen Auftragsbestätigung an. `POST /lieferscheine` legt einen Entwurf an; festgeschrieben wird er in Haben.

- `orderConfirmationId`: die Auftragsbestätigung.
- `lines`: je Position `position` (wie `lines[].position` aus `GET /auftragsbestaetigungen/{id}`), `quantity` in Tausendsteln und optional `detail`, ein Text, den Haben in einer neuen Zeile an den Positionstext der Bestätigung hängt, etwa Seriennummern. Nicht genannte Positionen stehen nicht auf dem Lieferschein. Ohne `lines` nimmt der Entwurf jede Position mit ihrer offenen Menge.
- `deliveryDate`, `issueDate` und `note`; ohne Angabe wie beim Anlegen in Haben.
- `deliveryAddress` wie bei Rechnungsentwürfen; fehlt das Feld, gilt die der Bestätigung, `null` heißt wie Rechnungsanschrift.
- `externalSource` und `externalId`: Ein zweiter Aufruf mit derselben Kombination liefert den vorhandenen Lieferschein mit `200`, auch festgeschrieben.

Mehr als offen ist erlaubt: Die Antwort kommt mit `201` und nennt die Position unter `warnings` mit der Restmenge. Eine unbekannte Auftragsbestätigung, eine unbekannte oder doppelte Position und ein `detail`, mit dem der Text der Position länger als 2000 Zeichen würde, ergeben `422`; `issues` nennt das Feld. `PATCH` ändert nur die genannten Felder eines Entwurfs, `lines` ersetzt alle Positionen; `DELETE` löscht ihn. Ein festgeschriebener Lieferschein bleibt, wie er ist: `PATCH` und `DELETE` geben `409`. `GET /lieferscheine` filtert nach `orderConfirmationId`, `status` (`draft`, `final`) und externer Referenz. Jeder Lieferschein nennt unter `url` seine Seite in Haben.

## Artikelkatalog

`GET /artikel` listet aktive Artikel, sortiert nach Nummer und Bezeichnung. Mit `q` suchst du nach einem Teil der Nummer oder Bezeichnung. Mit `archived=true` enthält die Liste auch archivierte Artikel. `GET /artikel/{id}` liefert den Artikel zur ID.

Für `POST /artikel` brauchst du eine einzeilige Bezeichnung (`description`), Einheit (`unit`), Einzelpreis in Cent (`unitPrice`) und Steuersatz in Basispunkten (`taxRate`). Die Einheit muss in Haben vorhanden sein. Mit `priceIncludesTax: true` gibst du einen Bruttopreis an. Du kannst Artikelnummer (`number`), Positionstext (`detail`), Bezeichnung und Text auf Englisch (`descriptionEn`, einzeilig, und `detailEn`), die Vorgabe `arbeitskosten` für § 35a EStG und interne Notiz (`note`) mitsenden. Bei Erfolg liefert Haben `201`, den angelegten Artikel und seinen API-Pfad im Header `Location`. Auch bei gleicher Artikelnummer legt `POST` einen neuen Artikel an.

`PATCH /artikel/{id}` speichert die gesendeten Felder und liefert den Artikel mit `200` zurück. Für eine Preisänderung genügt etwa `{"unitPrice": 2380}`. Speichere für spätere Änderungen die `id` des Artikels. Zum Archivieren öffnest du den [Artikelkatalog](rechnungen.md#artikelkatalog) in Haben.

## Leistungen und Zeiterfassung

Ein Zeiterfassungsprogramm wie Kimai oder Toggl schickt seine Zeiteinträge mit `POST /leistungen` an Haben; sie stehen dort unter [Zeiteinträge](leistungen.md). Der Eintrag gehört einem Kunden (`contactId`), hat einen Arbeitstag (`workedOn`), eine Dauer in ganzen Minuten (`minutes`, 1 bis 1440) und optional `description`, `hourlyRateCents`, `project` (freier Text), `billableMinutes` (abrechenbare Dauer, wenn sie von der erfassten abweicht) und `nonBillable` (`true`: erfasst, kommt aber nie in einen Rechnungsentwurf). Der Kontakt muss ein Kunde und darf nicht archiviert sein, sonst `422`. Ohne Stundensatz nimmt Haben den des Kunden; er bleibt als Kopie am Eintrag. Den Satz am Kunden setzt `PATCH /kontakte/{id}` mit `hourlyRateCents`.

Mit `source` und `externalId` ist der Aufruf wiederholbar: Die Kennung der Zeile in der Quelle steht in `externalId`, der Name der Quelle in `source`. Gibt es die Kennung schon, antwortet Haben mit `200` und dem aktualisierten Eintrag, sonst mit `201`. Fehlen Stundensatz, `project`, `billableMinutes` oder `nonBillable` im Aufruf, behält ein vorhandener Eintrag seine Werte; `billableMinutes: null` nimmt eine abrechenbare Dauer zurück. Den Stundensatz des Kunden liefert `GET /kontakte/{id}` als `hourlyRateCents`.

```sh
curl -X POST "$HABEN/leistungen" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"contactId":"<Kunden-ID>","workedOn":"2026-03-02","minutes":90,"description":"Konzept Datenmodell","source":"kimai","externalId":"4711"}'
```

Gelöscht wird mit `DELETE /leistungen/{id}`, gelesen mit `GET /leistungen/{id}`; `GET /leistungen` mit `contactId`, `from`, `to` und `status` (`offen`, `abgerechnet`, `nicht-abrechenbar`) listet. Jeder Eintrag trägt `invoiceId`, `invoiceNumber` und `invoiceStatus` (`draft` oder `final`) der Rechnung, auf der er steht; `null` heißt offen, auch nach dem Storno der Rechnung. Ein Eintrag auf einer Rechnung lässt sich nicht löschen (`422`), und ein erneutes `POST` mit seiner Kennung ändert ihn nicht. Einen anderen Kunden für einen Rechnungsentwurf mit Einträgen lehnt `PATCH /rechnungen/{id}` ab (`422`). Abgerechnet wird in Haben unter [Zeiteinträge](leistungen.md#abrechnen).

### Zeitbuchungen aus Kimai holen

Haben liefert dafür kein Skript mit und ruft Kimai nicht selbst ab. Die Brücke ist ein eigenes Skript, das regelmäßig läuft, etwa per Cron, und beide APIs aufruft.

Kimai hat eine eigene [REST-API](https://www.kimai.org/documentation/rest-api.html): Anmeldung mit `Authorization: Bearer <Kimai-Token>` (das Token aus dem Profil in Kimai, nicht das Passwort), Basis `https://<deine Kimai-Adresse>/api`, die vollständige Beschreibung unter `/api/doc` der eigenen Installation. Die Zeitbuchungen holt `GET /api/timesheets`; laut Quelltext von Kimai nimmt die Liste unter anderem `begin` und `end` (lokale Zeit, `JJJJ-MM-TTThh:mm:ss`), `customer`, `project`, `exported` (0 oder 1), `billable` (0 oder 1), `active` (0 = beendet), `modified_after` (UTC), `size` (höchstens 500) und `page`; `full=1` liefert Kunde und Projekt mit Namen statt nur mit ID.

Das Skript holt die beendeten, noch nicht exportierten Zeitbuchungen (`active=0`, `exported=0`) und schickt jede an Haben:

| Kimai | Haben (`POST /api/v1/leistungen`) |
| --- | --- |
| `id` der Zeitbuchung | `externalId`, dazu `source`: `kimai` |
| Kunde der Zeitbuchung | `contactId`: der Kontakt in Haben, den das Skript über `GET /kontakte?q=<Name oder Kundennummer>` findet |
| Datum von `begin` | `workedOn` |
| `duration` (Sekunden) | `minutes`: auf ganze Minuten gerundet, mindestens 1 |
| `description` | `description` |
| Projekt (mit `full=1` der Name) | `project` |
| `billable` ist `false` | `nonBillable`: `true` |

`hourlyRateCents` lässt das Skript weg: Dann gilt der Satz des Kunden in Haben. Weil die Kennung der Zeitbuchung `externalId` ist, ändert ein erneuter Abruf, etwa nach `modified_after`, vorhandene Einträge statt neue anzulegen. Wer eine Zeitbuchung in Kimai nachträglich ändert, schickt sie noch einmal.

Kimai merkt sich, was schon abgerechnet ist, mit dem Kennzeichen `exported`. Haben setzt es nicht, auch nicht beim [Abrechnen](leistungen.md#abrechnen). Wer es nutzen will, lässt es das Skript setzen, sobald ein Eintrag auf einer festgeschriebenen Rechnung steht: `GET /leistungen?status=abgerechnet` liefert ihn mit `source` `kimai`, `externalId` und `invoiceStatus` `final`. `PATCH /api/timesheets/{id}/export` schaltet das Kennzeichen um; das Skript ruft es deshalb nur für Zeitbuchungen auf, die `GET /api/timesheets?exported=0` noch liefert, sonst nähme der nächste Lauf es wieder zurück. Diese Abfrage läuft ohne `modified_after`, sonst fehlten darin die Zeitbuchungen, die sich seit diesem Zeitpunkt nicht geändert haben.

> [!NOTE]
> Diese Zuordnung folgt der Kimai-Dokumentation und dem Quelltext von Kimai. Sie ist noch nicht gegen eine laufende Kimai-Installation ausprobiert; welche Felder die Antwort genau enthält, zeigt `/api/doc` der eigenen Installation.

## Belege

Ein Dokumentenarchiv, ein Scanner mit eigenem Skript oder ein Werkzeug, das Rechnungen aus einem Postfach oder Kundenportal holt, schickt Eingangsbelege mit `POST /belege` an Haben. Der Beleg geht denselben Weg wie ein Upload unter **Belege**:

- **Formate und Größe** wie beim Upload: PDF, JPEG, PNG, WebP, HEIC und E-Rechnungs-XML (XRechnung, ZUGFeRD), höchstens 20 MB. Haben erkennt das Format am Inhalt, nicht am Dateinamen. Genau eine Datei je Anfrage, im Feld `datei` oder `file` (für Werkzeuge mit festem Feldnamen wie [Paperless-ngx](#paperless-ngx)); beide zugleich lehnt die API mit `400` ab.
- **Auslesen:** Eine E-Rechnung liest Haben sofort, die Antwort enthält dann schon Lieferant, Nummer, Datum und Beträge. Andere PDFs und Fotos liest die [KI-Auslesung](belege.md#ki-auslesung) im Hintergrund, wenn sie eingerichtet ist, der Reihe nach ([Warteschlange](belege.md#warteschlange-und-grenzen)); bis dahin steht `extractionStatus` auf `wartet` und dann auf `laeuft`.
- **Nichts wird gebucht.** Der Beleg steht unter Belege als „Zu prüfen“ (`status: "neu"`). Kategorie, Zahlungsweg und Buchen bleiben in Haben.
- **Anzeigename:** Schickt die Quelle die Datei unter einem festen Namen und kennt den richtigen daneben, gibt sie ihn im Feld `dateiname` mit (optional, höchstens 200 Zeichen); Haben nimmt ihn statt des Namens aus dem Upload, lässt Pfadanteile und Steuerzeichen weg und ergänzt die Endung des erkannten Formats, wenn der Name auf keine der angenommenen endet. Bleibt kein Name übrig (leer oder nur `.pdf`), gilt der aus dem Upload.
- **Vorbelegen** lässt sich nur eine Notiz (`note`). Lieferant, Nummer, Datum und Beträge nimmt die API bewusst nicht an: Sie kommen aus der E-Rechnung oder der Auslesung, die sie sonst überschriebe, und geprüft werden sie ohnehin in Haben.

Hochladen, mit einer Referenz auf das Dokument im Archiv:

```sh
curl -s -X POST "$HABEN/belege" -H "Authorization: Bearer $TOKEN" \
  -F datei=@rechnung.pdf -F externalSource=archiv -F externalId=4711 -F "note=Aus dem Dokumentenarchiv"
```

Die Antwort ist der Beleg mit `url`, dem Link auf seine Seite in Haben, und `issues`, was vor dem Buchen noch fehlt:

```json
{
  "id": "0c9a…",
  "filename": "rechnung.pdf",
  "status": "neu",
  "booked": false,
  "extractionStatus": "fertig",
  "extractedBy": "zugferd",
  "supplierName": "Hetzner Online GmbH",
  "invoiceNumber": "R0018834512",
  "documentDate": "2026-09-30",
  "gross": 3856,
  "externalSource": "archiv",
  "externalId": "4711",
  "issues": ["Kategorie fehlt"],
  "url": "https://haben.example.de/belege/0c9a…"
}
```

**Kein Beleg doppelt.** `externalSource` (Kleinbuchstaben, Ziffern, `.`, `-`, `_`, etwa `archiv` oder `scanner`) und `externalId` (die Kennung des Dokuments dort) gibt es nur zusammen, und zusammen sind sie eindeutig, auch bei gleichzeitigen Anfragen. Dazu kommt wie beim Upload in Haben die Prüfung über den Inhalt der Datei (SHA-256): Jede Datei gibt es nur einmal.

| Anfrage | Antwort |
| --- | --- |
| Neue Datei, neue oder keine Referenz | `201` mit dem neuen Beleg |
| Referenz gibt es schon (mit derselben oder einer anderen Datei) | `200` mit dem vorhandenen Beleg, unverändert |
| Dieselbe Datei ohne Referenz | `200` mit dem vorhandenen Beleg, wie der Upload in Haben „schon vorhanden“ meldet |
| Dieselbe Datei mit einer anderen Referenz, oder der Beleg wurde ohne Referenz hochgeladen | `409` mit `existingId`; die Referenz bleibt frei |

Das `409` hat einen Grund: Ein Werkzeug merkt sich zu jedem Dokument den Beleg in Haben. Bekäme es für ein zweites Dokument mit derselben Datei den Beleg des ersten, stimmte diese Zuordnung nicht mehr; so sieht es, dass die Datei schon da ist, und unter welchem Beleg.

Stand abfragen, etwa ob ein Beleg schon geprüft und gebucht ist:

```sh
curl -s "$HABEN/belege?externalSource=archiv&externalId=4711" -H "Authorization: Bearer $TOKEN"
curl -s "$HABEN/belege?status=neu" -H "Authorization: Bearer $TOKEN"
curl -s "$HABEN/belege/0c9a…" -H "Authorization: Bearer $TOKEN"
```

`status` ist `neu` („Zu prüfen“) oder `gebucht`, `booked` und `bookedAt` sagen dasselbe als Wahrheitswert und Zeitpunkt. Ein stornierter Beleg bleibt `gebucht`; `cancelledOn` nennt dann das Datum der Gegenbuchung (sonst `null`; siehe [Stornieren](belege.md#stornieren-und-neu-erfassen)), und in der Einzelansicht zeigt `replacedById` auf seine Neuerfassung, `replacesId` umgekehrt von der Neuerfassung auf den stornierten Beleg ([Stornieren und neu erfassen](belege.md#stornieren-und-neu-erfassen)). Ein gebuchter Beleg ist gesperrt und versiegelt, mit seiner Referenz ([Hash-Kette und Siegel](buchhaltung.md#manipulationserkennung-hash-kette-und-siegel)); dieselbe Referenz liefert dann weiter diesen Beleg. Löschst du einen ungebuchten Beleg in Haben, ist seine Referenz wieder frei. Die Datei selbst gibt die API nicht heraus, und ändern oder löschen lässt sich ein Beleg nur in Haben.

Die Einzelansicht nennt die Beträge je Steuersatz in `amounts` und die Kontierung in `lines`: je Position Kategorie (`privatentnahme` für einen Privatanteil, `null`, solange nicht zugeordnet), Beschreibung, Satz, Netto und Anteil an der Steuer des Satzes ([Entscheidung](adr/belege-positionen.md)). `category` ist die eine Kategorie der Positionen ohne Privatanteil, bei mehreren `null`. Ein gebuchter Beleg aus der Zeit vor den Positionen hat eine Position je Satz; einen Privatanteil zeigt `lines` bei ihm nicht.

### Paperless-ngx

Paperless-ngx schickt neue Dokumente mit einem Workflow ohne eigenen Code an Haben. Die Workflow-Aktion „Webhook“ hängt die Datei fest im Feld `file` an (`execute_webhook_action` in `src/documents/workflows/actions.py` von Paperless-ngx); Haben nimmt sie dort wie im Feld `datei` an.

- **Auslöser:** „Dokument hinzugefügt“, gefiltert etwa auf einen Tag oder Dokumenttyp wie „Eingangsrechnung“.
- **Aktion „Webhook“:** URL `https://<haben>/api/v1/belege`, Header `Authorization: Bearer <Token>` (Token mit `belege:anlegen`), Parameter statt JSON-Body, „Dokument anhängen“ an.
- **Parameter:** `externalSource` = `paperless`, `externalId` = `{{ doc_id }}`, `note` = `Paperless: {{ doc_title }} ({{ correspondent }}) {{ doc_url }}`, `dateiname` = `{{ doc_title | replace("/", "-") }}`. Die Platzhalter rendert Paperless mit Jinja, also in doppelten geschweiften Klammern.

Für `dateiname` gilt:

- `{{ doc_title }}` ist der Titel des Dokuments, wenn der Workflow läuft; benennt Paperless das Dokument später um, behält der Beleg in Haben seinen Namen. `replace` ersetzt Schrägstriche im Titel, die Haben sonst als Pfad wegließe.
- `{{ filename }}`, der Name der abgelegten Datei ohne Endung, ist beim Auslöser „Dokument hinzugefügt“ noch leer, weil Paperless die Datei erst nach den Workflows ablegt. Er passt zum Auslöser „Dokument aktualisiert“. [Platzhalter in Paperless-ngx](https://github.com/paperless-ngx/paperless-ngx/blob/v3.4.2/docs/usage.md#workflow-placeholders)
- Ohne den Parameter heißt der Beleg wie die Datei, unter der Paperless das Dokument aufgenommen hat, beim Einwurf über den Consume-Ordner also etwa `document.pdf`; die Webhook-Aktion schickt den ursprünglichen Dateinamen, nicht den aktuellen (#1904).

Ein endgültig fehlgeschlagener Webhook wird später nicht automatisch nachgeholt. Bei einem abgelaufenen oder widerrufenen Token antwortet Haben mit `401`. Ein Token gilt höchstens ein Jahr; trage vor dem Datum, das unter **API-Tokens** bei „gültig bis“ steht, ein neues in den Header des Workflows ein. Behebe die Ursache und sende die Dokumente erneut, etwa über den Auslöser „Dokument aktualisiert“ mit einem Tag als Filter für die betroffenen Dokumente. [Workflow-Auslöser in Paperless-ngx](https://github.com/paperless-ngx/paperless-ngx/blob/v3.4.2/docs/usage.md#workflow-trigger-types)

Verwende beim Nachversand dieselben Werte für `externalSource` und `externalId`. So erkennt Haben einen bereits angelegten Beleg (siehe oben). Die Platzhalter im Header ersetzt Paperless nicht; das Token steht dort im Klartext, also nur ein Token mit `belege:anlegen`.

## Bankumsätze

Ein eigener Dienst, der Zahlungen bei einem Anbieter abholt, liefert sie mit `POST /bankimporte` als Umsätze an Haben. Die Lieferung folgt dem Importvertrag aus [#306](https://github.com/Speicherstadt/haben/issues/306) (Schema `BankImport` in der OpenAPI-Beschreibung). Haben legt die Umsätze an; zugeordnet wird wie bei jedem Import im Bankabgleich.

1. **Quelle freigeben:** in Haben unter **Geld › Verbindungen** an der Zeile des Kontos [Externe Quelle hinzufügen](bank.md#externe-quelle). Anbieter und Kennung dort sind `provider` und `externalAccountId` jeder Lieferung. Ein Token allein legt keine Quelle an; ohne Freigabe antwortet die API mit `404`.
2. **Token** mit dem Recht „Bankumsätze in freigegebene Quellen liefern“ (`bank:importieren`).
3. **Liefern** wie unten.

Jede Bewegung hat eine feste Kennung beim Anbieter (`sourceEventId`) und eine Komponente: `main` für den Betrag, `fee` für die Gebühr, die der Anbieter einbehält. Ein Netto liefert der Dienst nicht, sonst zählte die Gebühr doppelt. Beträge in Cent, nur Euro; eine Bewegung in anderer Währung oder vor dem Stichtag übernimmt Haben nicht und nennt sie in `warnings`.

- **Gebühren und Auszahlungen:** Die Gebühr wird ein eigener Umsatz mit „Gebühr“ vorn im Verwendungszweck, eine Auszahlung (`kind: "payout"`) schlägt der Abgleich als Geldtransit zum Eingang auf der Bank vor. Bezug einer Erstattung (`relatedEventId`) und Bestellung (`orderId`) stehen im Verwendungszweck.
- **Wiederholen:** Dieselbe Lieferung (gleicher `idempotencyKey`, gleicher Inhalt) noch einmal gibt das bisherige Ergebnis mit `200` zurück, ohne etwas anzulegen; derselbe Schlüssel mit anderem Inhalt ist ein Konflikt. Bekannte Bewegungen in einem überlappenden Fenster überspringt Haben.
- **Seiten:** höchstens 1.000 Bewegungen je Lieferung. Mehr kommen als Teile desselben Abrufs: gleiche `part.fetchId`, `part.index` ab 0, beim letzten `part.last: true`. Erst mit allen Teilen gilt der Zeitraum als vollständig; Ereignisse unter `unsupported` halten ihn offen, außer mit `final: true` (Endzustand wie storniert oder abgelehnt).
- **Konflikt:** Kommt eine schon übernommene Bewegung mit anderem Betrag, Tag oder anderer Art, überschreibt Haben nichts, antwortet mit `409` und nimmt aus der Quelle nichts mehr an, bis du ihn am Konto mit **Klären** löst ([Externe Quelle](bank.md#externe-quelle)).
- **Stand:** `GET /bankquellen` nennt je Quelle Stichtag, bis wann vollständig geliefert ist (`checkpoint`) und offene Konflikte.

Eine Zahlung mit Gebühr liefern (erfundene Daten):

```sh
curl -s -X POST "$HABEN/bankimporte" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d @lieferung.json
```

```json
{
  "contractVersion": 1,
  "provider": "haben-ebay",
  "externalAccountId": "verkaeufer-beispiel",
  "idempotencyKey": "finanzen-2026-10-teil-0",
  "fetchedAt": "2026-11-01T06:00:00+01:00",
  "coverage": { "from": "2026-10-01", "to": "2026-10-31" },
  "part": { "fetchId": "finanzen-2026-10", "index": 0, "last": true },
  "movements": [
    {
      "sourceEventId": "SALE-0001", "component": "main", "kind": "payment", "bookingDate": "2026-10-03",
      "amount": 4999, "currency": "EUR", "counterpartyName": "Erika Beispiel", "purpose": "Bestellung 01-00000-00001",
      "references": { "orderId": "01-00000-00001", "payoutId": "PAYOUT-0001" }
    },
    {
      "sourceEventId": "SALE-0001", "component": "fee", "kind": "payment", "bookingDate": "2026-10-03",
      "amount": -1006, "currency": "EUR", "purpose": "Gebühren zu Bestellung 01-00000-00001",
      "references": { "orderId": "01-00000-00001", "payoutId": "PAYOUT-0001" }
    }
  ]
}
```

Die Antwort (`201`):

```json
{ "replay": false, "added": 2, "skipped": 0, "checkpoint": "2026-10-31", "complete": true, "reason": null, "warnings": [] }
```

| Status | Bedeutung |
| --- | --- |
| 201 | Angenommen, Umsätze angelegt |
| 200 | Dieselbe Lieferung kam schon; nichts neu angelegt |
| 404 | Quelle nicht freigegeben |
| 409 | Konflikt mit einer übernommenen Bewegung (`issues` nennt sie), ein noch offener Konflikt der Quelle oder derselbe Schlüssel mit anderem Inhalt |
| 413 | Mehr als 1.000 Bewegungen |
| 422 | Verstoß gegen den Vertrag, etwa andere Version, ungültiges Feld oder ein Fenster, das nach dem Abruf endet; `issues` nennt den Grund |

## Sicherheit

- Der Zugang ist standardmäßig aus. Tokens laufen nach 30, 90 oder 365 Tagen ab und lassen sich einzeln widerrufen. Gespeichert ist nur ihr SHA-256-Hash.
- Jedes Token hat nur die Rechte, die du ihm gibst. Keines kann stornieren oder etwas an ELSTER schicken, und keines sieht Zertifikat, Passwörter, API-Schlüssel oder Steuer-ID. Gebucht wird über die API nur beim Festschreiben: Das kann nur ein Token mit `rechnungen:festschreiben`, und nur für bereits bezahlte Entwürfe der einen Quelle, die du beim Anlegen gewählt hast, die es auch versenden darf; von Hand angelegte Entwürfe fasst es nicht an. Ein Token mit `rechnungen:extern` liefert Ausgangsrechnungen nur zum Übernehmen ein und liest nur deren Stand, nicht `GET /rechnungen`. Ein Token mit `belege:anlegen` kann Belege nur hinzufügen, nicht ändern, löschen oder herunterladen. Ein Token mit `bank:importieren` liefert nur in Quellen, die du am Konto freigegeben hast, und liest keine Umsätze.
- Die API meldet sich nur mit dem Token an, nie mit dem Sitzungscookie. Eine fremde Webseite, die du im selben Browser öffnest, kann sie deshalb nicht in deinem Namen aufrufen.
- Ein Token ist so viel wert wie seine Rechte. Halte es in den Zugangsdaten deines Werkzeugs, nicht im Klartext in Skripten oder Workflows, und erreichst du Haben aus dem Internet, dann nur über HTTPS.
- Im SSO-Modus hat jedes Token einen verantwortlichen Inhaber; verliert er die Inhaberrolle, deaktiviert Haben seine Tokens, siehe [Tokens nach Gruppenentzug](installation-sso.md#tokens-nach-gruppenentzug).

[Zurück zur Übersicht](ueberblick.md)
