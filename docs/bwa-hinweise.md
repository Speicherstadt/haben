---
title: "BWA: Kennzahlen und Unvollständiges"
description: >-
  Die Quoten über der BWA mit ihren Formeln und die Hinweise, die zeigen, was im Zeitraum noch fehlt.
---

# Kennzahlen und Hinweise

## Kennzahlen

Über der Tabelle stehen **Kennzahlen** für den Zeitraum, mit Vergleich darunter der Wert im Vergleichszeitraum. Die Formeln folgen der DATEV-Musterauswertung BWA:

| Kennzahl | EÜR-Jahre (Form 43) | Bilanzjahre (Form 01) |
| --- | --- | --- |
| Rohertragsquote | (Summe der Erlöse − Material − Fremdleistungen) / Summe der Erlöse | Rohertrag / Gesamtleistung |
| Personalkostenquote | Personalkosten / Summe der Erlöse | Personalkosten / Gesamtleistung |
| Kostenquote | Summe der Kosten / Summe der Erlöse | Gesamtkosten / Gesamtleistung |
| Umsatzrendite | (Summe der Erlöse − Summe der Kosten − Buchwert der Anlagenabgänge − Zinsen und sonstige Aufwendungen) / Summe der Erlöse | Vorläufiges Ergebnis / Gesamtleistung |
| Aufschlag | – | Rohertrag / Material- und Wareneinkauf, nur wenn Material gebucht ist |

Die Umsatzrendite in EÜR-Jahren rechnet ohne Umsatzsteuer und Vorsteuer, denn die schwanken mit den Zahlungen an das Finanzamt. Ist der Nenner 0 oder negativ, steht „–“.

## Unvollständiges

Über der Tabelle weist die BWA auf **Unvollständiges** im Zeitraum hin, mit einem Knopf dorthin, wo es sich beheben lässt:

- offene Ausgaben und Zahlungseingänge auf dem Konto, ungebuchte Belege ohne Vorlagegrundlage (nicht abgelegt, nicht in eine Vorlage übernommen) und, nur in Bilanzjahren, Rechnungsentwürfe, gezählt wie in der [Vorprüfung der Voranmeldung](umsatzsteuer-abgeben.md#vorprüfung);
- „Umsätze vom Konto … nur bis TT.MM.“, wenn die Umsätze eines Kontos vor dem Ende des Zeitraums aufhören. Als Ende zählt der letzte Auszug oder Umsatz, außerdem:
    - beim [Abruf](bank-verbindungen-api.md) von Stripe, PayPal und eBay und beim [Abruf von Etsy](bank-etsy.md#etsy-zahlungsverlauf-über-die-api) der Tag vor dem letzten gelungenen Abruf;
    - bei [Google Play und dem App Store](bank-app-stores.md), die nur einmal im Monat buchen, erwartet die BWA den Bericht des letzten abgeschlossenen Monats; im laufenden Monat steht kein Hinweis.

        Fehlt er, auch weil der Monat keine Verkäufe hatte, erscheint der Hinweis, bis ein späterer Bericht kommt (beim App Store nach gelungenem Abruf höchstens drei Monate lang, siehe unten);
    - beim App Store zählt zusätzlich, was der Abruf lückenlos an seinen bisherigen Stand anschließend geholt hat. Einen Monat ohne Bericht gibt er nach drei Monaten auf:

        - Der Hinweis kann auch mit Bericht erscheinen, solange der Abruf fehlschlägt oder auf einen älteren Monat ohne Bericht wartet, denn Apples Fiskalmonat kann einige Tage vor dem Monatsende enden.
        - Wählst du später einen späteren ersten Berichtsmonat, rechnet Haben die Monate davor nicht als geholt: Der Hinweis bleibt, bis ein Bericht eines späteren Monats kommt. Holen lässt sich das Fehlende nur, indem du den ersten Berichtsmonat wieder früher wählst.
        - Ohne bisherigen Stand (neuer Zugang, andere Vendor-Nummer, Update von einer Version ohne diese Prüfung) gilt der gewählte erste Monat als Anfang; was davor fehlt, erkennt Haben nicht.

Der Knopf **Zu den Belegen** zeigt genau die offenen Belege, die der Hinweis zählt: mit Belegdatum im Zeitraum und ohne Datum, ohne Vorlagegrundlagen.

Jeder Hinweis sagt, was dadurch fehlen kann; ein offener Umsatz kann auch eine Einlage, Entnahme, ein Geldtransit oder eine Tilgung sein. Die Hinweise gelten für den Zeitraum, nicht für die kumulierte Spalte und den Vergleich.

## Grenzen der Hinweise

Ein Konto ohne Import meldet die BWA nicht, ebenso wenig Lücken mitten im Zeitraum, ein [stillgelegtes Konto](bank-konto-entfernen.md#konto-stilllegen) oder ein Konto, das mehr als 3 Monate vor dem Zeitraum endet.
