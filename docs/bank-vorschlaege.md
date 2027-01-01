---
title: "Wie Haben Rechnungen und Belege vorschlägt"
description: >-
  Gründe für einen Vorschlag im Bankabgleich, welcher Umsatz welchen Posten bekommt und Zahllast oder Erstattung der
  Voranmeldung.
---

# Vorschläge

Für den offenen Teil eines Umsatzes sucht Haben unter den offenen Posten derselben Richtung: für Eingänge festgeschriebene Rechnungen, für Ausgänge gebuchte Belege mit Bezahlung über das Geschäftskonto und Rechnungskorrekturen, dazu abgegebene [Voranmeldungen](#voranmeldung-zahllast-und-erstattung).

Rechts erscheint der beste Treffer als **Vorschlag**, alle Gründe stehen hinter dem Fragezeichen daneben. Vorgeschlagen wird ein Posten, wenn der Betrag stimmt, eine Nummer oder Referenz im Verwendungszweck steht oder mehrere schwächere Gründe zusammenkommen, etwa IBAN und Name. Ein passender Name allein reicht nicht.

## Gründe

Die Gründe, wie angezeigt:

- **Betrag stimmt exakt**, auch mit Skonto in der Frist ([Skonto auf eigene Rechnungen](bank-skonto.md#skonto-auf-eigene-rechnungen)) oder mit einer offenen Korrektur der Rechnung;
- **Betrag passt bis auf eine Kursdifferenz**, nur bei Fremdwährung ([Kursdifferenz](bank-skonto.md#kursdifferenz-bei-fremdwährung));
- **Rechnungsnummer im Verwendungszweck**, ohne Leer- und Trennzeichen gesucht: `2026-034` findet auch `2026034`; ebenso die Nummer einer Korrektur;
- **Verwendungszweck der Rechnung**, bei einer [Rechnung aus einem Fremdsystem](rechnungen-fremdsystem.md#rechnungen-aus-einem-fremdsystem) mit eigenem Verwendungszweck (BT-83), etwa „Kd 4711 Best 2026-1042“; nicht, wenn mehrere offene Rechnungen denselben nennen;
- **Bestellnummer im Verwendungszweck**: Zahlungsdienstleister wie Etsy nennen die Bestellnummer der Plattform (`Payment for Order #1234567890`). Sie zählt, wenn sie als externe Referenz, Bestellnummer des Kunden oder Auftragsnummer an der Rechnung steht, und nur bei exaktem Betrag, denn Gebühren nennen dieselbe Nummer;
- **Überweisung aus Haben**, nur bei Belegen ([Überweisungen aus Haben](bank-lastschriften.md#überweisungen-aus-haben));
- **IBAN bekannt vom Kontakt** bzw. **IBAN des Lieferanten**: Es zählen alle aktiven [Bankverbindungen](kontakte-bankdaten.md#bankverbindungen).

    Eine IBAN aus einer E-Rechnung zählt erst, wenn du sie am Beleg bestätigt oder im Kontakt gespeichert hast: Eine ausgetauschte Bankverbindung soll nicht vertrauenswürdig aussehen ([Abweichende IBAN in der E-Rechnung](belege-iban.md#abweichende-iban-in-der-e-rechnung));
- **Name passt**: gemeinsame Wörter ab drei Buchstaben, ohne Rechtsformen wie GmbH; bei einem [Sammelkontakt](rechnungen-fremdsystem-kunden.md#empfänger) mit den Wörtern des Empfängers;
- **Auf das Konto der Rechnung**, wenn die Rechnung auf ein [weiteres Zahlungskonto](rechnungen-zahlungswege.md#zahlungskonto) lautet;
- **Datum passt (± 5 Tage)**, nur bei Belegen;
- **Teilbetrag des offenen Betrags**.

## Wer gewinnt bei mehreren Treffern

Bei Gleichstand gewinnt unter Belegen der, dessen Datum oder Fälligkeit näher am Buchungstag liegt, bei gleichem Abstand der, der nicht nach der Zahlung datiert, danach der ältere. Belege stehen vor Rechnungen, Rechnungskorrekturen und Voranmeldungen; unter diesen gewinnt der ältere Posten.

Ein Posten, dessen offenen Betrag ein Umsatz genau trifft, ohne Skonto und Korrektur, steht nur bei diesem Umsatz als Vorschlag. Hast du zweimal 13,50 € mit der Karte gezahlt, bekommt so jede Zahlung ihren eigenen Beleg.

Gibt es nur einen Beleg, zeigt die andere Zahlung ihren nächsten Treffer, eine [Buchung ohne Rechnung](bank-vorschlaege-ohne-rechnung.md) oder keinen Vorschlag. Von Hand kannst du den Posten trotzdem wählen.

Den Posten bekommt der Umsatz mit den besseren Gründen, bei Gleichstand der mit dem näheren Belegdatum, danach der ältere. Bei Rechnungen steht bei Gleichstand eine Zahlung vor dem Rechnungsdatum hinter jeder späteren.

Passen mehrere Belege, vom Datum abgesehen, gleich gut zu mehreren Umsätzen, bekommt der ältere Umsatz den älteren Beleg, außer die Zahlungen lägen dadurch zusammen weiter von ihren Belegen entfernt.

Haben vergleicht dafür alle offenen Umsätze, auch auf anderen Konten und außerhalb des Filters. Ein Bankumsatz, der mit dem PayPal-Konto [dieselbe Referenz](bank-paypal.md#abgleich-über-die-referenz) nennt, zählt nicht mit: Er ist Geldtransit, der Posten bleibt für die Zahlung im PayPal-Konto.

Nennt ein Umsatz die Nummer oder Referenz, geht er vor und behält seinen Vorschlag, auch wenn ein zweiter dieselbe nennt. Eine Teilzahlung und eine Zahlung mit Skonto oder Kursdifferenz behalten ihn, wenn ihre Gründe besser sind. Passt zu einem Umsatz ein solcher Posten besser als ein genauer, steht er vorn, und der genaue bleibt für andere frei.

## Voranmeldung: Zahllast und Erstattung

Jede gesendete oder [vermerkte](umsatzsteuer-abgeben.md#abgabe-außerhalb-von-haben-vermerken) Voranmeldung ist ein offener Posten, die Zahllast als Ausgang, ein Überschuss als Eingang ([Zahlung an das Finanzamt](umsatzsteuer-zahlung.md#zahlung-an-das-finanzamt)), bei einer [außerhalb von Haben bezahlten Anmeldung](umsatzsteuer-zahlung.md#schon-außerhalb-von-haben-bezahlt) erst ab der ersten zugeordneten Zahlung mit Bezug.

Vorgeschlagen wird sie nur, wenn die Gegenpartei das Finanzamt ist (Finanzamt, Finanzkasse, Landeshauptkasse …) oder der Verwendungszweck die Umsatzsteuer nennt, und nie, wenn er eine andere Steuer oder die Sondervorauszahlung nennt.

Gründe:

- **Betrag stimmt exakt**;
- **Zahllast und … Säumniszuschlag** (§ 240 AO): Der Umsatz ist um genau den Säumniszuschlag höher; zugeordnet wird nur die Zahllast;
- **Zeitraum im Verwendungszweck** („USt 10/26“, „10.2026“, „Okt. 2026“, „Q3/26“, „III/26“; ein Datum zählt nicht); er unterscheidet zwei Zeiträume mit gleicher Zahllast;
- **Finanzamt als Gegenpartei**;
- **Teilbetrag des offenen Betrags**.

Gebucht wird wie „Umsatzsteuer-Voranmeldung (Zahlung oder Erstattung)“ (SKR03 1780, SKR04 3820), mit dem Bezug auf die Voranmeldung. In der EÜR zählt die Zahlung am Buchungstag, außer um den Jahreswechsel ([Vorauszahlung um den Jahreswechsel](auswertungen-jahreswechsel.md#umsatzsteuer-vorauszahlung-um-den-jahreswechsel)). Auf einem Konto mit dem Zweck **privat** bucht Haben gegen Entnahme bzw. Einlage ([Privates Konto](bank-privatkonto.md#privates-konto-geschäftsvorfälle-gegen-entnahme-und-einlage)).
