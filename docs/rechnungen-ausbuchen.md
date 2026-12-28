---
title: "Offene Rechnung ausbuchen: Ausfall und Skonto"
description: >-
  Den Rest einer Rechnung als Forderungsausfall oder gewährtes Skonto ausbuchen: Buchung, Umsatzsteuer, offene Korrekturen und ältere Fehler.
---

# Rechnung ausbuchen

Wenn du einen Rest nicht mehr bekommst, buchst du ihn auf der Seite der [Rechnung](rechnungen.md) aus.

## Rest ausbuchen

Ist eine festgeschriebene Rechnung noch offen, steht auf ihrer Seite **Rest ausbuchen** mit dem offenen Betrag. Dort buchst du einen Rest aus, den du nicht mehr bekommst: **Forderungsausfall** (uneinbringlich, etwa bei Insolvenz) oder **Skonto gewährt**, mit Datum und Betrag.

Haben mindert Erlöse und Umsatzsteuer anteilig je Steuersatz (§ 17 UStG) und bucht

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 8730 Gewährte Skonti bzw. 2400 Forderungsverluste | 4730 bzw. 6930 | netto | |
| Umsatzsteuer (bei Ist: nicht fällig) | | Steuer | |
| 1732 Erhaltene Kautionen | 3550 Erhaltene Kautionen | Kaution anteilig | |
| 1400 Forderungen | 1200 Forderungen | | brutto |

### Was du dabei wissen solltest

- Bei Soll mindert die Ausbuchung die Voranmeldung des Monats, in dem du ausbuchst; bei Ist zählt ohnehin nur, was bezahlt wurde.
- Ausbuchungen stehen unter **Ausbuchungen** und lassen sich dort aufheben.

    Eine Ausbuchung zusammen mit einer Zahlung im Bankabgleich hebst du dort mit der Zuordnung auf, eine mit einer Bareinnahme mit deren Storno im Kassenbuch.
- Zahlt der Kunde später doch, hebst du die Ausbuchung auf und ordnest die Zahlung zu.

    Haben bucht die Aufhebung am Tag, an dem du sie vornimmst; bei Soll ist die Steuer im Monat des Zahlungseingangs zu berichtigen (§ 17 Abs. 2 Nr. 1 Satz 2 UStG). Hebe die Ausbuchung deshalb im Monat der Zahlung auf.
- Mit [Kaution](rechnungen-positionen.md#kaution) gibt es kein Skonto; ein Forderungsausfall mindert Leistung und Kaution anteilig.
- Stornorechnungen lassen sich nicht ausbuchen.
- Hat sich der ausbuchbare Betrag inzwischen geändert, etwa in einem zweiten Tab, lehnt Haben **Ausbuchen** ab und nennt den neuen.

### Offene Korrektur

Steht eine festgeschriebene Korrektur noch offen (nicht erstattet, nicht verrechnet), lässt sich höchstens der offene Betrag abzüglich der Korrektur ausbuchen, denn die Korrektur hat das Entgelt schon gemindert (§ 17 Abs. 1 und Abs. 2 Nr. 1 UStG).

Beispiel: Rechnung 119,00 €, offene Korrektur −11,90 €, ausbuchbar 107,10 €; **Rest ausbuchen** zeigt dann „Nach Korrekturen“. Danach verrechnest du Rechnung und Korrektur.

Gleicht die Korrektur den Rest ganz aus, verrechnest du nur. Den Fall im Bankabgleich beschreibt [Rest ausbuchen im Bankabgleich](bank-skonto.md#rest-ausbuchen-skonto-und-forderungsausfall).

Bei mehreren Steuersätzen verteilt sich die Ausbuchung nach den Entgelten, die nach der Korrektur übrig sind, ob sie offen, verrechnet oder erstattet ist.

Beispiel: Rechnung über 1.000,00 € zu 19 % und 100,00 € zu 7 % netto, 595,00 € bezahlt, danach eine Korrektur von −50,00 € netto zu 7 %.

2 % Skonto auf 1.243,50 € sind 24,87 €:

- zu 19 %: 20,00 € und 3,80 € Umsatzsteuer,
- zu 7 %: 1,00 € und 0,07 € Umsatzsteuer.

Eine erstattete Korrektur zählt dabei nicht mit, wenn sie einen Steuersatz hat, den die Rechnung nicht hat.

Ebenso, wenn du mehr erstattet hast, als der Kunde bezahlt hat, und insgesamt mehr ausbuchst, als die Rechnung nach der Korrektur beträgt.

Bei Ist steht die Teilzahlung in der Voranmeldung noch nach der vollen Rechnung aufgeteilt. Das gleicht erst die nächste Zahlung nach der Verrechnung aus: Verrechne die Korrektur also, bevor du die Restzahlung zuordnest.

Buchst du den ganzen Rest aus, bleibt es bei der alten Aufteilung.

### Korrektur erstattet, bei Ist

Buche Skonto oder Forderungsausfall vor der Restzahlung oder zusammen mit ihr, im Bankabgleich mit **Rest … als Skonto** oder **Rest … als Forderungsausfall**.

Eine einzeln gebuchte Zahlung verteilt Haben nach der vollen Rechnung auf Steuersätze und [Kostenstellen](buchhaltung-kostenstellen-steuer.md#zahlungen-skonto-und-ausfälle). Eine Ausbuchung danach berichtigt das nicht, und der Abgleich im Journal nennt es nicht.

Ist es schon passiert, hebst du beide auf und buchst sie zusammen neu ([So hebst du auf und buchst neu](rechnungen-verrechnen.md#so-hebst-du-auf-und-buchst-neu)).

### Fehler aus älteren Versionen

Ältere Versionen haben eine Ausbuchung nach einer Korrektur oft falsch auf die Steuersätze verteilt, vor allem nach einer Teilzahlung, einer Erstattung oder mit einem neuen Steuersatz der Korrektur.

Haben ändert sie nicht von selbst. Der [Abgleich im Journal](buchhaltung-abgleich.md) nennt sie als „(Ausbuchung nach der Korrektur): Entgelt zu …“.

Bei Ist meldet erst die nächste Zahlung die Umsatzsteuer falsch; danach nennt er stattdessen die Zahlungen des Jahres als „(Zahlung nach der Ausbuchung): Entgelt zu …“.

Zum Berichtigen hebst du die Ausbuchung und alle Zahlungen danach auf und buchst sie in derselben Reihenfolge neu ([So hebst du auf und buchst neu](rechnungen-verrechnen.md#so-hebst-du-auf-und-buchst-neu)).

Ältere Versionen haben Skonto und Forderungsausfall nach einer erstatteten Korrektur, bei Ist auch die Zahlung dazu, falsch auf die [Kostenstellen](buchhaltung-kostenstellen-steuer.md#zahlungen-skonto-und-ausfälle) verteilt, wenn die Korrektur die Position einer Kostenstelle ganz oder teilweise zurückgenommen oder umgehängt hat.

Der Abgleich nennt das nicht. Zum Berichtigen hebst du die Ausbuchung auf, bei Ist auch die Zahlung, und buchst neu, bei Ist beides in einem Schritt ([So hebst du auf und buchst neu](rechnungen-verrechnen.md#so-hebst-du-auf-und-buchst-neu)).
