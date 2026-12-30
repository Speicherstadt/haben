---
title: "REST-API: Beispiele und Regeln für Entwürfe"
description: >-
  Beispiele für Anfragen an die REST-API von Haben mit curl, vom Kontakt bis zum Rechnungsentwurf, und der
  Ablauf für Bestellungen.
---

# Beispiele

Adresse, Fehler und Grenzen: [Grundlagen](api-grundlagen.md). Rechte: [Einrichten](api.md#einrichten).

Die Beispiele nehmen an, dass Adresse und Token in Variablen stehen:

```sh
HABEN=https://haben.example.de/api/v1
TOKEN=hb_…
```

Kontakt zu einer E-Mail-Adresse suchen (`q` sucht in Name, E-Mail und Kundennummer):

```sh
curl -s "$HABEN/kontakte?q=anna@example.com" -H "Authorization: Bearer $TOKEN"
```

Jeder Kontakt nennt seine Rollen als `isCustomer` und `isSupplier`. `role=kunde` listet nur Kunden, `role=lieferant` nur Lieferanten; wer beides ist, steht in beiden Listen. Der Filter lässt sich mit `q`, `archived`, `limit` und `offset` verbinden, `total` zählt die gefilterten Treffer; ein anderer Wert ergibt `400`. So füllt ein Werkzeug die Auswahl eines Kunden, ohne an der Kundennummer zu raten:

```sh
curl -s "$HABEN/kontakte?role=kunde" -H "Authorization: Bearer $TOKEN"
```

Kontakt anlegen; nur `name` ist Pflicht, `land` ist ohne Angabe `DE`, die Kundennummer vergibt Haben, wenn unter Einstellungen ein Format steht:

```sh
curl -s -X POST "$HABEN/kontakte" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name": "Anna Muster", "strasse": "Lindenweg 3", "plz": "10115", "ort": "Berlin", "email": "anna@example.com"}'
```

Rechnungsentwurf zu einer Etsy-Bestellung, zwei Becher zu je 24,00 € netto mit 19 %. Nicht genannte Felder nehmen die Vorgaben aus den Firmendaten (Format, ohne Vorgabe am Kontakt Zahlungsziel und Umsatzsteuer) und Einleitung und Hinweis aus dem [Standard-Textbaustein für Rechnungen](rechnungen-texte.md#standard-je-belegart), Format, Sprache, [Zahlungsziel](rechnungen-zahlung.md#zahlungsziel-vom-kunden), Skonto, [Umsatzsteuer](rechnungen-umsatzsteuer.md#umsatzsteuer-vom-kunden), [Zahlungskonto](rechnungen-zahlungswege.md#zahlungskonto) und [Markenprofil](beleggestaltung-marken.md#markenprofile) wie im Rechnungseditor vom Kontakt (sein Standardformat, mit Leitweg-ID XRechnung), das Datum ist heute:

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

Felder je Position, alle optional:

- `detail`: Text unter der Bezeichnung (BT-154); `itemNumber`: Artikelnummer (BT-155, bis 50 Zeichen).
- `customFields`: Angaben zu den [Pflichtfeldern](rechnungen-artikel.md#pflichtfelder) des Artikels mit genau dieser `itemNumber`, auch in Groß- und Kleinschreibung, etwa `{"Seriennummer": "ABC123"}`, je Wert eine Zeile bis 500 Zeichen. Haben schreibt sie als Zeile „Seriennummer: ABC123“ ans Ende von `detail` und liefert sie dort zurück; eine Zeile, die du selbst in `detail` schreibst, zählt genauso.

  Fehlt eine Angabe, entsteht der Entwurf trotzdem, das [Festschreiben](api-festschreiben.md#festschreiben-und-versenden) antwortet mit `422` und nennt Position und Feld.
- `arbeitskosten: true` kennzeichnet Arbeits-, Maschinen- und Fahrtkosten; ihr Anteil steht dann unter den Summen und in BT-22 ([§ 35a EStG](rechnungen-steuerhinweise.md#arbeits--maschinen--und-fahrtkosten--35a-estg)). Ohne Feld gilt `false`.
- `arbeitsanteil`: nur dieser Teil der Position ist Arbeit, `{ "kind": "prozent", "value": 6000 }` für 60 % oder `{ "kind": "betrag", "value": 2400 }` für 24,00 € je Einheit, höchstens der Einzelpreis und in derselben Preisart. Nur mit `arbeitskosten: true`, sonst `400` (bei `/artikel` und `/auftragsbestaetigungen` `422`). Ohne Feld oder mit `null` zählt die ganze Position.
- `kaution: true` (nur Rechnungsentwürfe, nicht Angebote und wiederkehrende Rechnungen): [Kaution](rechnungen-positionen.md#kaution) mit `taxRate` 0. Sie steckt in `gross`, nicht in `net` und `tax`. Skonto geht damit nicht: Sende `"skonto": []`, wenn der Entwurf, der Kontakt oder die Firmendaten eines haben, sonst lehnt Haben ab. Ohne Feld gilt `false`.
- `heading` (Überschrift über der Position, leer = keine), `textAfter` (Textzeile nach der Position, bis 2000 Zeichen, leer = keine; im XML ein Hinweis zur Rechnung), `subtotalAfter` (Zwischensumme danach) und `hidePrice` (Einzelpreis, Betrag und Rabatt im PDF leer, im XML eine Pauschale) gliedern die Positionen, ohne die Summen zu ändern ([Überschriften, Textzeilen, Zwischensummen und Paketpreise](rechnungen-gliederung.md#überschriften-textzeilen-zwischensummen-und-paketpreise)).

  Ohne Feld gilt `""` bzw. `false`.

Den Haken, die Positionen nach Überschriften zu nummerieren, kennt die API nicht: Über sie angelegte Belege zählen 1, 2, 3, ein `PATCH` lässt den in Haben gesetzten Haken stehen.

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

Skonto steht in `skonto` als Liste von Stufen, Frist in Tagen ab dem Rechnungsdatum und Satz in Basispunkten: `"skonto": [{ "days": 10, "percent": 200 }]` für 2 % in 10 Tagen, `[]` für keins. Ohne Angabe gilt das Skonto des Kontakts, sonst das aus den Firmendaten, ohne Stufen über das Zahlungsziel der Rechnung hinaus; bei Fremdwährung und bei Lastschrift keins (siehe [Skonto](rechnungen-zahlung.md#skonto)).

Endpreise inklusive Umsatzsteuer, wie in Shops üblich, gehen mit `"priceMode": "brutto"`; dann ist `unitPrice` der Bruttopreis in Cent. Einheiten sind `Std.`, `Tag`, `Monat`, `Stk.`, `Psch.`, `km` und die [eigenen Einheiten](rechnungen-artikel.md#eigene-einheiten), mit ihrer Bezeichnung als Text.

`PATCH` ändert nur die genannten Felder bearbeitbarer Entwürfe. Mit einem neuen `contactId` kommt auch dessen [Markenprofil](beleggestaltung-marken.md#markenprofile) und mit ihm dessen Kopf- und Fußtext, solange `intro` und `note` noch dem Standard entsprechen, und dessen Kostenstellen, solange du keine anderen gewählt hast. `lines` ersetzt alle Positionen; die neuen bekommen die Kostenstellen, die der Entwurf vorgibt.

Hat eine Position andere, eine archivierte oder ein [eigenes Erlöskonto](buchhaltung-eigene-konten.md#eigene-erlöskonten), liefert `lines` den Status `422`; bearbeite sie in Haben. An Rechnungen enthält REST weder Kostenstellen noch Erlöskonten.

Ohne `lines` bleiben die Positionen. Ihre Kostenstellen wechseln nur mit dem Markenprofil, mit `variant`, denn eine Abschlagsrechnung vor der Leistung trägt keine, und mit `replacesInvoiceId`: Eine Ersatzrechnung hat immer die der ersetzten Rechnung, auch mit neuen `lines`; `null` bringt die des Markenprofils zurück. Ihre Erlöskonten kommen ebenfalls von der ersetzten Rechnung; mit `null` entfallen sie.

Ändert gleichzeitig jemand denselben Entwurf, in Haben oder über die API, bleiben dessen Änderungen an den übrigen Feldern erhalten. Ändert sich der Entwurf während des Aufrufs mehrmals, kommt `409`, und nichts ist gespeichert; schick die Anfrage dann noch einmal. Für `PATCH /kontakte/{id}` gilt dasselbe.

Ein neuer Entwurf bekommt die Kostenstellen seines [Markenprofils](beleggestaltung-marken.md#umsatz-je-marke), mit `replacesInvoiceId` die der ersetzten Rechnung, Position für Position. Bei eingeschalteten [Sphären](buchhaltung-sphaeren.md) braucht jede Position mit Erlös eine KOST1 mit Sphäre. Kommt sie nicht vom Markenprofil, wähle sie nach dem Anlegen in Haben. Bis dahin liefert das [Festschreiben](api-festschreiben.md#festschreiben-und-versenden) den Status `422` und nennt die Positionen in `issues`.

Ohne `skonto` passt sich das Skonto des Entwurfs an: Stufen über ein neues Zahlungsziel hinaus entfallen, bei Fremdwährung und bei Lastschrift entfällt es ganz. Beispiel:

```sh
curl -s -X PATCH "$HABEN/rechnungen/5f3e…" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"serviceFrom": "2026-11-02", "serviceTo": "2026-11-02"}'
```

Entwurf löschen (antwortet `204`), etwa wenn die Bestellung storniert wurde, bevor du die Rechnung festgeschrieben hast:

```sh
curl -s -X DELETE "$HABEN/rechnungen/5f3e…" -H "Authorization: Bearer $TOKEN"
```

Ist die Rechnung schon festgeschrieben, antworten Ändern und Löschen mit `409`. Korrigiert wird dann in Haben per Storno ([Stornieren und korrigieren](rechnungen-korrigieren.md)). Ob eine Rechnung bezahlt ist, zeigen `listStatus`, `paid` und `open` aus dem Bankabgleich.

## Ablauf für Bestellungen

1. Neue Bestellungen von der Plattform holen (Trigger oder Zeitplan).
2. `GET /kontakte?q=<E-Mail>`; ist `total` 0, den Kontakt mit `POST /kontakte` anlegen.
3. `POST /rechnungen` mit `contactId`, `externalSource`, `externalId` und den Positionen. Läuft der Abruf doppelt, kommt `200` mit der vorhandenen Rechnung statt eines Duplikats. Stornierte Bestellungen schickst du nicht mehr: Derselbe Aufruf legt dann eine [neue Rechnung](api-rechnungen.md#externe-referenz-eine-rechnung-je-bestellung) an, und ein Dienst, der Schritt 4 selbst erledigt, schreibt sie fest und versendet sie.
4. In Haben die Entwürfe prüfen und festschreiben, auch [mehrere gemeinsam](rechnungen-freigeben.md#mehrere-entwürfe-gemeinsam-freigeben), dann wie gewohnt versenden. Oder der Dienst entscheidet selbst: Ist die Bestellung bezahlt (oder das Token darf auch [unbezahlte Entwürfe](api-festschreiben.md#unbezahlte-entwürfe) festschreiben), ruft er mit einem eigenen Token `POST /rechnungen/{id}/festschreiben` mit `{"senden": true}` auf ([Festschreiben und versenden](api-festschreiben.md#festschreiben-und-versenden)).
