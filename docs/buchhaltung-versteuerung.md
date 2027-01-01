---
title: "Ist- und Soll-Versteuerung in Haben"
description: >-
  Wann die Umsatzsteuer bei Ist und Soll fällig wird, wie Haben sie bucht, was beim Wechsel zum Jahresanfang gilt
  und was mit Zahlungen und Stornos passiert.
---

# Ist- und Soll-Versteuerung

Die Versteuerungsart legst du unter Einstellungen fest. Sie bestimmt, wann die Umsatzsteuer fällig wird.

> [!IMPORTANT]
> Die Versteuerungsart sollte vor der ersten Rechnung feststehen und nur in Absprache mit der Steuerberatung geändert werden.

## Wann die Umsatzsteuer fällig wird

### Soll: mit der Leistung

Die Rechnungsbuchung geht direkt auf das Konto „Umsatzsteuer“. Maßgeblich ist der [Leistungstag](umsatzsteuer-kennzahlen.md#leistungstag-bei-soll-versteuerung).

Die Ausnahmen stehen unter [Anzahlungen vor Leistung](buchhaltung-anzahlungen.md) und [Vorauszahlung auf normale Rechnungen](rechnungen-abschlaege.md#vorauszahlung-auf-normale-rechnungen).

### Ist: mit dem Zahlungseingang

Die Rechnungsbuchung geht auf „Umsatzsteuer nicht fällig“. Beim Zahlungseingang bucht Haben den Steueranteil der Zahlung auf „Umsatzsteuer“ um, bei Teilzahlungen anteilig. Die Voranmeldung zählt nach Buchungstag des Zahlungseingangs.

- **Bemessungsgrundlage:** Die Umbuchung trägt die des bezahlten Anteils (im Journal-Export als Bemessungsgrundlage), wie bei DATEV der Steuerschlüssel am Zahlungseingang ([DATEV-Dok. 1080673](https://help-center.apps.datev.de/documents/1080673)).
- **0 %, steuerfrei, Ausfuhr:** Den Anteil zu 0 % sowie Zahlungen auf steuerfreie Rechnungen und Ausfuhrlieferungen trägt die Forderungszeile mit Steuerschlüssel und Bemessungsgrundlage.
- **Kz 43 und 48** meldet die Voranmeldung trotzdem im [Zeitraum der Leistung](umsatzsteuer-ohne-steuer.md#umsätze-ohne-steuer-kz-21-41-43-45-48-und-60).

Rundet der Steueranteil eines Satzes auf 0,00 € (kleine Raten, Restzahlungen von wenigen Cent), steht seine Bemessungsgrundlage an einer Umsatzsteuerzeile ohne Betrag. Der DATEV-Export lässt solche Zeilen weg.

Reverse Charge, Bauleistungen nach § 13b (Kz 60), innergemeinschaftliche Lieferung und Drittland zählen mit der Rechnung, ihre Zahlung trägt nichts.

## Vorsteuer

Die Vorsteuer zählt bei Ist und Soll nach Belegdatum. Abweichend davon:

- **§ 13b und innergemeinschaftlicher Erwerb:** im Monat der Entstehung ([§ 13b als Leistungsempfänger](umsatzsteuer-vorsteuer.md#-13b-als-leistungsempfänger)).
- **Leistungsdatum nach dem Belegdatum:** im Monat der Ausführung oder einer Zahlung davor.
- **Erhaltene Gutschrift mit „erstattet bereits Bezahltes“:** erst, wenn sie ausgeglichen ist, anteilig im Monat des Ausgleichs.

    Ohne die Angabe zählt sie nach Belegdatum (§ 17 Abs. 1 Satz 2 und Satz 8 UStG, siehe [Umsatzsteuer](umsatzsteuer-vorsteuer.md#vorsteuer-kz-66)).

## Nach einem Wechsel

Haben sperrt den Wechsel der Versteuerung, solange Rechnungen offen sind oder es im laufenden Jahr schon Buchungen gibt (siehe [Erste Schritte](einrichtung-versteuerung.md#wann-sich-die-einstellungen-ändern-lassen)).

Die EÜR ist unabhängig von der Versteuerung immer eine Zufluss-Abfluss-Rechnung (siehe [Auswertungen](auswertungen-euer.md)).

### Welches Verfahren ein Jahr rechnet

Voranmeldungen und Umsatzsteuererklärung rechnen ein Jahr nach der Versteuerung, nach der es gebucht ist, nicht nach der aktuellen Einstellung.

Maßgeblich ist, was beim Anlegen der ersten Buchung des Jahres eingestellt war. Das steht im Änderungsprotokoll der Firmendaten. Ohne Buchung im Jahr gilt die aktuelle Einstellung.

Stellst du zum Jahreswechsel um, rechnen die Monate des Vorjahres also weiter nach dem alten Verfahren. Das gilt auch für die Umsatzsteuererklärung dafür, die du erst im neuen Jahr abgibst.

Spätere Zahlungen und Ausbuchungen auf diese Rechnungen verwenden dasselbe Verfahren. Ursprüngliche Buchungen und gespeicherte Erklärungen bleiben erhalten.

### Zahlungen auf alte Rechnungen

Zahlungen auf eine Ausgangsrechnung, Rücklastschriften, Skonto und Forderungsausfälle folgen der Versteuerung des Rechnungsjahres, auch nach einem Wechsel zum Jahresanfang. Das gilt für Bank und Kasse und für die Voranmeldung.

- Bereits nach Soll versteuerte Umsätze werden mit einer späteren Zahlung nicht nochmals versteuert.
- Bei zuvor nach Ist versteuerten Umsätzen bleibt die Zahlung maßgeblich ([§ 20 UStG](https://www.gesetze-im-internet.de/ustg_1980/__20.html), [UStAE 13.6 Abs. 3](https://usth.bundesfinanzministerium.de/usth/2024/A-Umsatzsteuergesetz/IV-Steuer-und-Vorsteuer/Paragraf-13/ae-13-6.html)).

## Storno und Rechnungskorrektur

Auch Storno und Rechnungskorrektur behalten das Verfahren der ursprünglichen Rechnung ([§ 17 UStG](https://www.gesetze-im-internet.de/ustg_1980/__17.html)). Schon vereinnahmtes Entgelt mindern sie erst mit der Erstattung, siehe [Bereits bezahlte Rechnung](rechnungen-korrigieren.md#bereits-bezahlte-rechnung).

Wurde der Zahlungseingang bereits durch eine Rücklastschrift zurückgenommen, mindert ein anschließendes Storno die Steuer nicht nochmals. Das gilt auch für Zahlungen und Ausbuchungen auf die Korrektur und für das Storno einer Korrektur.
