---
title: "REST-API: Artikel, Zeiten, Ist-Kosten, Anlagen"
description: >-
  Artikelkatalog, Zeiteinträge samt Abruf aus Kimai, gebuchte Ist-Kosten und Anlagen über die REST-API von
  Haben lesen und pflegen.
---

# Artikel, Zeiten und Kosten

Adresse, Fehler und Grenzen: [Grundlagen](api-grundlagen.md). Rechte: [Einrichten](api.md#einrichten). `HABEN`, `TOKEN` sowie Ändern und Löschen: [Beispiele](api-beispiele.md#beispiele).

## Artikelkatalog

`GET /artikel` listet aktive Artikel, sortiert nach Nummer und Bezeichnung. Mit `q` suchst du nach einem Teil der Nummer oder Bezeichnung. Mit `archived=true` enthält die Liste auch archivierte Artikel. `GET /artikel/{id}` liefert den Artikel zur ID.

Für `POST /artikel` brauchst du eine einzeilige Bezeichnung (`description`), Einheit (`unit`), Einzelpreis in Cent (`unitPrice`) und Steuersatz in Basispunkten (`taxRate`). Die Einheit muss in Haben vorhanden sein. Mit `priceIncludesTax: true` gibst du einen Bruttopreis an.

Du kannst Artikelnummer (`number`), Positionstext (`detail`), Bezeichnung und Text auf Englisch (`descriptionEn`, einzeilig, und `detailEn`), die Vorgaben `arbeitskosten` und `arbeitsanteil` für § 35a EStG, [Pflichtfelder](rechnungen-artikel.md#pflichtfelder) (`requiredFields`, etwa `["Seriennummer"]`, nur mit Artikelnummer) und interne Notiz (`note`) mitsenden.

Bei Erfolg liefert Haben `201`, den angelegten Artikel und seinen API-Pfad im Header `Location`. Auch bei gleicher Artikelnummer legt `POST` einen neuen Artikel an.

`PATCH /artikel/{id}` speichert die gesendeten Felder und liefert den Artikel mit `200` zurück. Für eine Preisänderung genügt etwa `{"unitPrice": 2380}`. Liegt der neue Einzelpreis unter einem festen [Kundenrabatt](rechnungen-artikel.md#rabatte-je-kunde) oder einem festen `arbeitsanteil`, antwortet Haben mit `422`.

Änderst du mit einem anderen `unitPrice` auch `priceIncludesTax`, behält ein gespeicherter Betrag seinen Anteil am Preis (24,00 € von 40,00 € werden 28,56 € von 47,60 €), wenn du keinen neuen `arbeitsanteil` angibst. Speichere für spätere Änderungen die `id` des Artikels. Zum Archivieren öffnest du den [Artikelkatalog](rechnungen-artikel.md#artikelkatalog) in Haben.

## Leistungen und Zeiterfassung

Ein Zeiterfassungsprogramm wie Kimai oder Toggl schickt seine Zeiteinträge mit `POST /leistungen` an Haben; sie stehen dort unter [Zeiteinträge](leistungen.md).

Der Eintrag gehört einem Kunden (`contactId`), hat einen Arbeitstag (`workedOn`), eine Dauer in ganzen Minuten (`minutes`, 1 bis 1440) und optional `description`, `hourlyRateCents`, `project` (freier Text), `billableMinutes` (abrechenbare Dauer, wenn sie von der erfassten abweicht) und `nonBillable` (`true`: erfasst, kommt aber nie in einen Rechnungsentwurf).

Der Kontakt muss ein Kunde und darf nicht archiviert sein, sonst `422`. Ohne Stundensatz nimmt Haben den des Kunden; er bleibt als Kopie am Eintrag. Den Satz am Kunden setzt `PATCH /kontakte/{id}` mit `hourlyRateCents`.

Mit `articleId` hängt der Eintrag an einem [Artikel](leistungen.md#sätze-aus-artikeln) mit der Einheit Std. oder einer eigenen Einheit mit dem Code `HUR` (IDs aus `GET /artikel`): `hourlyRateCents` ist dann sein Nettopreis (ohne Umsatzsteuer der Preis am Artikel) und darf nicht zusammen mit `articleId` mitkommen.

Unbekannte, archivierte und nicht in Stunden rechnende Artikel lehnt Haben mit `422` ab. `articleId: null` nimmt den Artikel vom Eintrag, dann gilt der mitgeschickte Stundensatz, sonst der des Kunden; ohne Angabe bleibt der Artikel. Hat der Eintrag schon einen Artikel und fehlt `articleId`, übergeht Haben `hourlyRateCents` und übernimmt den Rest.

Statt `minutes` geht auch `startTime` und `endTime` (`HH:MM`, Uhrzeit am Arbeitstag, ohne Zeitzone); Haben rechnet die Dauer daraus, eine mitgeschickte `minutes` muss dazu passen. `endTime` liegt nach `startTime` am selben Tag, sonst `400`.

Mit `source` und `externalId` ist der Aufruf wiederholbar: Die Kennung der Zeile in der Quelle steht in `externalId`, der Name der Quelle in `source`. Gibt es die Kennung schon, antwortet Haben mit `200` und dem aktualisierten Eintrag, sonst mit `201`.

Fehlen Stundensatz, `project`, `billableMinutes` oder `nonBillable` im Aufruf, behält ein vorhandener Eintrag seine Werte; `billableMinutes: null` nimmt eine abrechenbare Dauer zurück. Fehlen `startTime` und `endTime`, bleiben die Uhrzeiten bei gleicher Dauer; bei anderer Dauer fallen sie weg, ebenso mit `null` für beide. Den Stundensatz des Kunden liefert `GET /kontakte/{id}` als `hourlyRateCents`.

```sh
curl -X POST "$HABEN/leistungen" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"contactId":"<Kunden-ID>","workedOn":"2026-03-02","minutes":90,"description":"Konzept Datenmodell","source":"kimai","externalId":"4711"}'
```

Gelöscht wird mit `DELETE /leistungen/{id}`, gelesen mit `GET /leistungen/{id}`; `GET /leistungen` mit `contactId`, `articleId`, `from`, `to` und `status` (`offen`, `abgerechnet`, `nicht-abrechenbar`) listet. Jeder Eintrag trägt `invoiceId`, `invoiceNumber` und `invoiceStatus` (`draft` oder `final`) der Rechnung, auf der er steht; `null` heißt offen, auch nach dem Storno der Rechnung.

Ein Eintrag auf einer Rechnung lässt sich nicht löschen (`422`), und ein erneutes `POST` mit seiner Kennung ändert ihn nicht. Einen anderen Kunden für einen Rechnungsentwurf mit Einträgen lehnt `PATCH /rechnungen/{id}` ab (`422`). Abgerechnet wird in Haben unter [Zeiteinträge](leistungen-abrechnen.md#abrechnen).

### Zeitbuchungen aus Kimai holen

Haben ruft Kimai nicht selbst ab; die Brücke ist ein eigenes Skript, das regelmäßig läuft und die beendeten, noch nicht exportierten Zeitbuchungen aus der [REST-API von Kimai](https://www.kimai.org/documentation/rest-api.html) holt (`GET /api/timesheets?active=0&exported=0&full=1`) und jede an Haben schickt:

| Kimai | Haben (`POST /api/v1/leistungen`) |
| --- | --- |
| `id` der Zeitbuchung | `externalId`, dazu `source`: `kimai` |
| Kunde der Zeitbuchung | `contactId`: der Kontakt in Haben, den das Skript über `GET /kontakte?q=<Name oder Kundennummer>` findet |
| Datum von `begin` | `workedOn` |
| Uhrzeit von `begin` und `end` | `startTime` und `endTime`, wenn beide am selben Tag liegen und `end` mindestens eine Minute später |
| `duration` (Sekunden), auf ganze Minuten gerundet, mindestens 1 | ohne `startTime`: `minutes`. Mit `startTime` nur, wenn er von `end` − `begin` abweicht (Pause, Rundung), dann als `billableMinutes`; das ersetzt eine in Haben geänderte abrechenbare Dauer. Fällt die Abweichung später weg, schickt das Skript einmal `billableMinutes: null`, sonst bleibt die alte Dauer am Eintrag |
| `description` | `description` |
| Projekt (mit `full=1` der Name) | `project` |
| `billable` ist `false` | `nonBillable`: `true` |

Ohne `hourlyRateCents` gilt der Satz des Kunden in Haben. Weil `externalId` die Kennung der Zeitbuchung ist, ändert ein erneuter Abruf vorhandene Einträge, statt neue anzulegen. Das Kennzeichen `exported` in Kimai setzt Haben nicht; das kann das Skript tun, sobald `GET /leistungen?status=abgerechnet` einen Eintrag mit `invoiceStatus` `final` liefert.

> [!NOTE]
> Diese Zuordnung folgt der Kimai-Dokumentation und ist noch nicht gegen eine laufende Kimai-Installation ausprobiert; welche Felder die Antwort enthält, zeigt `/api/doc` der eigenen Installation.

## Gebuchte Ist-Kosten

`GET /ist-kosten?from=2026-01-01&to=2026-01-31&kost1=PROJEKT_A` liefert die gebuchten Aufwandszeilen der
[Kostenstellenauswertung](buchhaltung-kostenstellen.md#kostenstellen-auswerten) nach Buchungstag. Wähle **Ist-Kosten › Lesen** am API-Token
(`ist-kosten:lesen`). Das Recht gibt keinen Zugriff auf die Belegansicht, Originaldateien oder Schreibaktionen.

- `from` und `to` zählen einschließlich. Lässt du eine Grenze weg, ist der Zeitraum in diese Richtung offen.
- `kost1` und `kost2` filtern unabhängig nach der bei der Buchung gespeicherten Kennung, auch bei archivierten
  Kostenstellen. Ein leerer Filter wie `kost1=` findet Zeilen ohne KOST1. Ohne den Parameter zählen alle Kennungen.
- Jede Zeile hat eine stabile `id`, eine `entryId`, den `bookingDate` und die gebuchten Kennungen in `costCenters`.
  `amount` ist Soll minus Haben in Cent, `currency` ist EUR. Maßgeblich ist der gebuchte Aufwand. Entwürfe,
  separat gebuchte Vorsteuer und Zahlungen ohne eigenen Aufwand erscheinen hier nicht.
- `documentId` verweist auf den zugehörigen Eingangsbeleg, sofern vorhanden. Gegenbuchungen liefern einen
  vorzeichenbehafteten Betrag mit ihrem eigenen Buchungstag und `reversesEntryId`. Ein neu gebuchter Ersatzbeleg
  nennt den Vorgänger in `replacesDocumentId`.
- Die Antwort enthält `data` und `nextCursor`. Gib den Cursor mit `after` und denselben Filtern zurück, bis
  `nextCursor` gleich `null` ist. Die Reihenfolge ist aufsteigend nach Buchungstag und Zeilen-ID. Starte für
  Nachbuchungen erneut am Anfang des Zeitraums und gleiche anhand von `id` ab.

## Anlagen

Ein Programm für Projekte oder Warenwirtschaft liest das [Anlagenverzeichnis](anlagen.md): was eine Anlage gekostet hat, wie sie abgeschrieben wird und welcher Beleg dazugehört. Anlegen, ändern und abschreiben lässt sich eine Anlage nur in Haben.

- **`GET /anlagen?year=2026`** liefert dieselben Anlagen und Zahlen wie die Seite **Anlagen** für das Jahr. `fiscalYear` ist die Zeile des Jahres: Buchwert am Jahresanfang, Zugang, AfA, Sonder-AfA, Abgang und Restbuchwert am Jahresende. `privateUse` nennt die private Nutzung des Jahres, `pending`, ob im Jahr noch etwas zu buchen ist.

  Eine [Anlage im Bau](anlagen.md#anlage-im-bau) hat `underConstruction: true`: in jedem Jahr vor ihrer Fertigstellung, auch wenn sie inzwischen fertig ist. Dann steht in `account` das Konto im Bau und in `acquisitionDate` der Tag der ersten Kosten; `usefulLifeMonths` und `degressiveRate` sind `null`. `fiscalYear` nennt die Kosten früherer Jahre als Buchwert am Jahresanfang und die des Jahres als Zugang, ohne AfA. `kind` und `method` gelten erst mit der Fertigstellung.

  Ohne `year` gilt das laufende Wirtschaftsjahr. `status=active` zeigt nur Anlagen im Bestand, `status=disposed` nur abgegangene.
- **`GET /anlagen/{id}`** liefert die Stammdaten, den Stand von heute (`status`, `underConstruction`) und den ganzen Abschreibungsplan bis zum Ende der Nutzungsdauer oder bis zum Abgang (`schedule`); im Bau ist er leer. Steht nur noch der Erinnerungswert, reicht der Plan bis zum laufenden Jahr.

    Ein Sammelposten läuft auch nach einem Abgang über seine fünf Jahre weiter ([§ 6 Abs. 2a Satz 3 EStG](https://www.gesetze-im-internet.de/estg/__6.html)). `fiscalYear`, `privateUse` und `pending` liefert nur die Liste.
- **Beleg:** `documentId` nennt den Beleg, aus dem die Anlage beim Buchen entstand. Eine übernommene Anlage hat keinen. `additions` an der Anlage nennt die [nachträglichen Anschaffungskosten](anlagen-beleg.md#nachträgliche-anschaffungskosten) mit ihrem Beleg; `cost` enthält sie.

  Umgekehrt nennt `GET /belege/{id}` in `assetIds` alle Anlagen, die aus dem Beleg entstanden oder durch ihn höhere Kosten bekamen, in der Reihenfolge von `asset` und `furtherAssets`, und in `assetId` die zu `asset`.

    Beim Bearbeiten eines Belegs wählt `assetId` in `asset` oder `furtherAssets` die vorhandene Anlage, dafür braucht das Token zusätzlich `anlagen:lesen`; die übrigen Angaben bleiben Pflicht, Haben ersetzt sie durch die der Anlage.

Bei GmbH und UG sind die Zahlen die des Plans nach Handelsrecht, wie auf der Seite **Anlagen**.

```sh
curl -s "$HABEN/anlagen?year=2026" -H "Authorization: Bearer $TOKEN"
```
