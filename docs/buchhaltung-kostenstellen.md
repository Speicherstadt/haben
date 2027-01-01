---
title: "Kostenstellen: KOST1 und KOST2 nutzen"
description: >-
  Kostenstellen in Haben anlegen, an Belegen, Rechnungen und Anlagen wählen und Erträge und Aufwendungen je
  Kostenstelle auswerten.
---

# Kostenstellen

Mit Kostenstellen trennst du etwa die Kosten je Fahrzeug oder Projekt. Beide DATEV-Felder, KOST1 und KOST2, stehen im Journal und im DATEV-Buchungsstapel.

## So gehst du vor

1. Unter **Einstellungen › Eigene Konten › Kostenstellen** KOST1 oder KOST2 wählen.
2. **Kennung** und **Namen** anlegen, etwa `KFZ_A` für Fahrzeug A.
3. Am Eingangsbeleg in der Spalte **Kostenstelle** jeder Position oder an der Anlage wählen.
4. Unter **Auswertungen › Kostenstellen** [auswerten](#kostenstellen-auswerten).

## Kennungen

Die Kennung ist je DATEV-Feld eindeutig und hat 1 bis 36 Zeichen aus `A–Z`, `0–9`, Unterstrichen oder Leerzeichen ([DATEV-Buchungsstapel, Felder 37 und 38](https://developer.datev.de/de/file-formats/details/datev-format/format-description/booking-batch)).

DATEV-Feld und Kennung bleiben fest. Den Namen kannst du ändern. Archivierte Kostenstellen bleiben in alten Buchungen sichtbar und stehen für neue Zuordnungen nicht zur Auswahl.

## Kostenstelle wählen

### Eingangsbeleg und Anlage

Eine neue Position übernimmt die Kostenstelle der vorigen. So können zwei Positionen mit demselben Sachkonto auf verschiedene Fahrzeuge entfallen. KOST1 und KOST2 wählst du, sobald Kostenstellen für diese Felder angelegt sind.

Beide Felder stehen auch im [Anlagenformular](anlagen.md#so-gehst-du-vor). Beim Anlegen aus einem Eingangsbeleg übernimmt die Anlage die Zuordnung der Belegposition.

Haben verteilt die ausgewiesene Vorsteuer anteilig auf die Zeilen. Bei einer Rechnung über 119 € mit 19 % Vorsteuer ergeben 60 € und 40 € netto zwei Bruttoteile von 71,40 € und 47,60 €.

Eine Teilzahlung mindert den offenen Posten um den gezahlten Betrag. Eine Gegenbuchung übernimmt die Kennungen ihrer ursprünglichen Buchung.

### Weitere Stellen

- **[Direktbuchungen im Bankabgleich](bank-direkt-buchen.md)** und **[Bareinnahmen ohne Rechnung](kasse-bareinnahme.md#bareinnahme-ohne-rechnung):** KOST1 und KOST2.
- **[Manuelle Buchung](buchhaltung-manuell.md):** KOST1 und KOST2 je Zeile, ohne Vorauswahl.
- **[Pauschalen](pauschalen.md#buchung-und-storno):** nur KOST1.
- **[Rechnungen aus einem Fremdsystem](rechnungen-fremdsystem.md#kostenstellen):** KOST1 und KOST2 wählst du beim Übernehmen einmal für die ganze Rechnung.

### Wenn der Beleg offen bleibt

Würden entgegengesetzte Beträge für einen DATEV-Satz unterschiedliche Kostenstellen tragen, bleibt der Beleg als Entwurf offen. Korrigiere in diesem Fall die Zuordnung vor dem Buchen. Ein Storno scheitert daran nicht: Rechnung und Korrekturen nimmt Haben einzeln zurück.

Wie Haben Umsatz- und Vorsteuer auf die Kostenstellen verteilt, steht unter [Kostenstellen und Steuer](buchhaltung-kostenstellen-steuer.md).

## Kostenstellen auswerten

Unter **Auswertungen › Kostenstellen** siehst du Erträge und Aufwendungen je Kombination aus KOST1 und KOST2.

- **Filter:** **KOST1** und **KOST2** gelten gemeinsam, jeweils auch als **Ohne Kostenstelle**. Sobald einer gesetzt ist, stehen darunter die zugehörigen Buchungen.
- **Zeitraum:** Jahr, Monat, **Alle Zeiträume** oder **Von–bis**.
- **Herunterladen:** **CSV** (im [Format der Exporte](exporte-inhalt.md#csv-format)) und **PDF** enthalten die gezeigte Auswahl mit den Summen und allen ihren Buchungen.
- **Markenprofil:** Hat es Kostenstellen, siehst du hier den [Umsatz je Marke](beleggestaltung-marken.md#umsatz-je-marke).

Das **Ergebnis** ist die Differenz zwischen Ertrag und Aufwand beziehungsweise zwischen Einnahmen und Ausgaben.

Zahlungen der Umsatzsteuer an das Finanzamt, auch für Leistungen nach § 13b UStG, stehen in der EÜR unter **Ohne Kostenstelle**. Eine Kostenstelle an der Gebühr ordnet nur den zugehörigen Aufwand zu.

## Welches Datum zählt

Unter **Auswertung nach** wählst du, welches Datum einer Buchung über den Zeitraum entscheidet:

| Auswahl | Es zählt |
| --- | --- |
| **Buchungsdatum** | das Datum der Buchung im Journal |
| **EÜR-Datum** | das in der EÜR wirksame Datum, bei Rechnungen und Belegen das der Zahlung |
| **Belegdatum** | das Datum der Rechnung oder des Belegs |
| **Leistungsdatum** | der letzte Tag der Leistung, ohne Angabe das Belegdatum |

Über **Alle Zeiträume** ergeben Buchungs-, Beleg- und Leistungsdatum dieselben Summen. Enthält der Zeitraum ein Bilanzjahr, fehlt **EÜR-Datum** in der Auswahl.

### Beleg- und Leistungsdatum

- Skonto, Kursdifferenzen, Ausbuchungen und Verrechnungen zählen mit ihrer Rechnung oder ihrem Beleg, auch wenn sie später gebucht sind.
- [Storno und Korrektur](#storno-und-korrektur-im-bericht) haben eigene Regeln.
- Ein Leistungszeitraum wird nicht aufgeteilt: Der ganze Betrag zählt am letzten Tag.
- Eine Anzahlung zählt beim Leistungsdatum nach ihrem eigenen Leistungs- oder Rechnungsdatum, bei Bilanzierung mit der Leistung der Schlussrechnung.
- Bei Bilanzierung zählt nur, was gebucht ist. Storno und Ersatz einer Schlussrechnung ändern nichts.

    Die Korrektur einer noch nicht abgerechneten Anzahlung mindert die Anzahlung, ohne eigenes Datum.
- Buchungen ohne Rechnung oder Beleg zählen nach Buchungsdatum, etwa Abschreibungen, Löhne, Pauschalen, Direktbuchungen und Buchungen von Hand.

### Storno und Korrektur im Bericht

- **Rechnung:** Beim Leistungsdatum zählen Storno und Korrektur wie die ursprüngliche Rechnung, beim Belegdatum mit ihrem eigenen Datum.
- **Beleg:** Das Storno zählt beim Leistungsdatum immer mit dem Beleg.

    Beim Belegdatum zählt es ebenfalls mit ihm.

    Hat Haben es an einem anderen Tag gebucht als den Beleg, etwa bei Barzahlung oder in einem schon gemeldeten Zeitraum, zählt es an diesem Tag.

### EÜR-Datum

Teilzahlungen übernehmen die anteiligen Kostenstellen der gebuchten Rechnung oder des Belegs.

Gibt eine [verrechnete Rechnungskorrektur](rechnungen-verrechnen.md#verrechnen-ohne-zahlung) einem Umsatz eine Kostenstelle oder nimmt sie ihm eine, wechselt der schon bezahlte Teil am Tag der Verrechnung die Kostenstelle. Der Rest zählt mit der Zahlung an der neuen.

Nimmt die Korrektur eine Position ganz oder zum Teil zurück, verteilt sich mit der nächsten Zahlung nach der Verrechnung auch das schon Bezahlte auf das, was von der Rechnung bleibt.

- Eine Position der Korrektur ohne Kostenstelle mindert dabei nur Umsatz ohne Kostenstelle.
- Hat die Rechnung davon zu wenig oder keinen, bleibt unter **Ohne Kostenstelle** ein Minus, in der EÜR je Betrieb beim [ersten Betrieb](buchhaltung-betriebe.md).
- Bei Soll gilt diese Aufteilung spätestens, wenn die Rechnung erledigt ist. Kommt bei Ist keine Zahlung mehr, bleibt das Bezahlte verteilt wie vor der Verrechnung.

Umsatz- und Vorsteuer aus Rechnungen, Belegen, Direktbuchungen, manuellen Buchungen und Bareinnahmen erscheinen dabei unter KOST1 bei ihrer Kostenstelle statt unter **Ohne Kostenstelle**, unter KOST2 weiter dort.

Jahreswerte ohne Zahlungsdatum erscheinen nur, soweit der Zeitraum ganze Jahre enthält. Ohne Filter entspricht die Summe im ganzen Jahr der EÜR.
