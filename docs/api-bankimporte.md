---
title: "REST-API: Bankumsätze liefern"
description: >-
  Umsätze aus eigenen Werkzeugen über die REST-API in eine am Konto freigegebene Quelle liefern und den Stand
  der Quellen lesen.
---

# Bankimporte

Adresse, Fehler und Grenzen: [Grundlagen](api-grundlagen.md). Rechte: [Einrichten](api.md#einrichten). `HABEN`, `TOKEN` sowie Ändern und Löschen: [Beispiele](api-beispiele.md#beispiele).

## Bankumsätze

Ein eigener Dienst, der Zahlungen bei einem Anbieter abholt, liefert sie mit `POST /bankimporte` als Umsätze an Haben. Die Lieferung folgt dem Importvertrag aus [#306](https://github.com/Speicherstadt/haben/issues/306) (Schema `BankImport` in der OpenAPI-Beschreibung). Haben legt die Umsätze an; zuordnen musst du sie im Bankabgleich, auch auf einem Konto mit [automatischer Zuordnung](bank-automatik.md#eindeutige-zahlungseingänge-automatisch-zuordnen).

1. **Quelle freigeben:** in Haben unter **Einstellungen › Bank** an der Zeile des Kontos [Externe Quelle hinzufügen](bank-verbinden.md#externe-quelle). Anbieter und Kennung dort sind `provider` und `externalAccountId` jeder Lieferung. Ein Token allein legt keine Quelle an; ohne Freigabe antwortet die API mit `404`.
2. **Token** mit dem Recht „Bankumsätze importieren“ unter **Weitere Rechte** (`bank:importieren`).
3. **Liefern** wie unten.

Jede Bewegung hat eine feste Kennung beim Anbieter (`sourceEventId`) und eine Komponente: `main` für den Betrag, `fee` für die Gebühr, die der Anbieter einbehält. Ein Netto liefert der Dienst nicht, sonst zählte die Gebühr doppelt. Beträge in Cent, nur Euro; eine Bewegung in anderer Währung oder vor dem Stichtag übernimmt Haben nicht und nennt sie in `warnings`.

- **Gebühren und Auszahlungen:** Die Gebühr wird ein eigener Umsatz mit „Gebühr“ vorn im Verwendungszweck, eine Auszahlung (`kind: "payout"`) schlägt der Abgleich als Geldtransit zum Eingang auf der Bank vor. Bezug einer Erstattung (`relatedEventId`) und Bestellung (`orderId`) stehen im Verwendungszweck.
- **Wiederholen:** Dieselbe Lieferung (gleicher `idempotencyKey`, gleicher Inhalt) noch einmal gibt das bisherige Ergebnis mit `200` zurück, ohne etwas anzulegen; derselbe Schlüssel mit anderem Inhalt ist ein Konflikt. Bekannte Bewegungen in einem überlappenden Fenster überspringt Haben.
- **Seiten:** höchstens 1.000 Bewegungen je Lieferung, mehr als Teile desselben Abrufs (`part`); erst mit allen Teilen gilt der Zeitraum als vollständig.
- **Längen:** Verwendungszweck höchstens 2.000 Zeichen, `reason` 1.000, alle anderen Texte 500; sonst `422` mit dem Feld in `issues`.
- **Konflikt:** Kommt eine schon übernommene Bewegung verändert wieder, überschreibt Haben nichts, antwortet mit `409` und sperrt die Quelle, bis du den Konflikt am Konto mit **Klären** löst ([Externe Quelle](bank-verbinden.md#externe-quelle)).
- **Stand:** `GET /bankquellen` nennt je Quelle Stichtag, bis wann vollständig geliefert ist (`checkpoint`) und offene Konflikte.
- **Zurücklesen:** Mit `bank:lesen` nennt [`GET /bankumsaetze`](api-bankumsaetze.md) zu jedem gelieferten Umsatz dieselben Kennungen und was ihm zugeordnet ist.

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
| 409 | Konflikt mit einer übernommenen Bewegung (`issues` nennt sie mit den gelieferten Werten, die bisherigen stehen in Haben), ein noch offener Konflikt der Quelle oder derselbe Schlüssel mit anderem Inhalt |
| 413 | Mehr als 1.000 Bewegungen |
| 422 | Verstoß gegen den Vertrag, etwa andere Version, ungültiges Feld oder ein Fenster, das nach dem Abruf endet; `issues` nennt den Grund |
