---
title: "Anlage verkaufen, entnehmen, verschrotten"
description: >-
  Abgang eintragen, Restbuchwert buchen, Verkauf als Rechnung stellen oder die Anlage ins Privatvermögen
  nehmen, samt Umsatzsteuer und EÜR.
---

# Abgang

Wird eine Anlage verkauft, entnommen oder verschrottet, trägst du auf der Seite der Anlage unter **Abgang** das Datum ein. Haben schreibt bis einschließlich des Abgangsmonats ab und bucht den verbleibenden Buchwert als Aufwand:

```
4832 Abschreibungen auf Kfz                    1.500,00   an  0320 Pkw   1.500,00
2310 Anlagenabgänge Sachanlagen
     (Restbuchwert bei Buchverlust)           16.500,00   an  0320 Pkw  16.500,00
```

> [!IMPORTANT]
> Der Abgang lässt sich nur in ein Jahr legen, für das die AfA noch nicht gebucht ist; ist sie gebucht, sind Datum und Entnahme gesperrt.

## Schutzrechte

Bei einem [gewerblichen Schutzrecht](anlagen-abschreibung.md#gewerbliche-schutzrechte) geht der Restbuchwert auf 2311 (SKR04 6896). Eine Entnahme gibt es nicht.

Den Verkauf stellst du wie unten als Rechnung. Haben bucht den Erlös dabei auf die Konten für Sachanlagen, weil die Rechnung die Anlage nicht kennt; wer bilanziert, lässt beim Abschluss auf „Erlöse aus Verkäufen immaterieller Vermögensgegenstände“ umbuchen (SKR03 8837, bei Buchverlust 8817; SKR04 4850 bzw. 6890).

## Verkauf

1. Den Verkaufserlös stellst du als [Rechnung](rechnungen-steuerhinweise.md#verkauf-aus-dem-anlagevermögen) mit **Verkauf aus dem Anlagevermögen: Ja** und der Umsatzsteuer, die für den Verkauf gilt.
2. Den Abgang trägst du zusätzlich an der Anlage ein; die Rechnung kennt die Anlage nicht.

Haben bucht den Erlös auf „Erlöse aus Verkäufen Sachanlagevermögen … (bei Buchgewinn)“ (DATEV-Kontenrahmen 2026), Steuerschlüssel und Umsatzsteuer wie bei jeder Rechnung:

| Umsatzsteuer der Rechnung | SKR03 | SKR04 |
| --- | --- | --- |
| 19 % | 8820 | 4845 |
| Ausfuhr (§ 4 Nr. 1a UStG) | 8827 | 4844 |
| innergemeinschaftliche Lieferung (§ 4 Nr. 1b UStG) | 8828 | 4848 |
| Kleinunternehmer | 8829 | 4849 |
| 7 %, steuerfrei nach § 4 Nr. 2 bis 7 und Nr. 8 ff., § 13b, Drittland, nicht steuerbar | das Erlöskonto der Rechnung wie ohne das Feld | ebenso |

### Buchgewinn oder Buchverlust

Die Konten „bei Buchgewinn“ nimmt Haben immer, weil die Rechnung den Restbuchwert nicht kennt; für die EÜR ist das gleich.

Wer bilanziert und mit Verlust verkauft, lässt beim Abschluss auf die Konten „bei Buchverlust“ umbuchen (SKR03 8801, 8807, 8808, 8800; SKR04 6885, 6884, 6888, 6889).

### In der EÜR

Der Erlös steht mit der Zahlung in Zeile 19 „Veräußerung oder Entnahme von Anlagevermögen“, der Restbuchwert getrennt als Ausgabe ([amtliche Anleitung EÜR 2025, Zeile 19](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_euer_ufa_77_2025)).

Als Kleinunternehmer zählt er nicht in Zeile 12 und nicht im [Gesamtumsatz](auswertungen-gesamtumsatz.md#gesamtumsatz-nach--19-ustg) ([§ 19 Abs. 2 Satz 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__19.html)).

## Entnahme

Im Einzelunternehmen und in der GbR; in GmbH und UG wäre es eine verdeckte Gewinnausschüttung, die Haben nicht abbildet. Nimmst du eine Anlage ins Privatvermögen, wählst du unter **Art des Abgangs** „Entnahme ins Privatvermögen“ und trägst ein:

| Feld | Bedeutung |
|---|---|
| Entnahmewert netto | Was der Gegenstand zum Zeitpunkt der Entnahme im Einkauf kosten würde ([§ 10 Abs. 4 Satz 1 Nr. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__10.html), UStAE 10.6 Abs. 1). Für die EÜR gilt der Teilwert ([§ 6 Abs. 1 Nr. 4 Satz 1 EStG](https://www.gesetze-im-internet.de/estg/__6.html)), bei gebrauchten beweglichen Gegenständen in der Regel derselbe Betrag. |
| Beim Kauf Vorsteuer gezogen | Auch bei teilweisem Abzug. Vorbelegt aus dem Anschaffungsbeleg, bei [mehreren Anlagegütern](anlagen-beleg.md#mehrere-anlagegüter-auf-einer-rechnung) aus den Positionen der Anlage, bei übernommenen Anlagen aus. |

### Umsatzsteuer

Sie fällt im Monat der Entnahme an, bei Ist- und Soll-Versteuerung gleich ([§ 13 Abs. 1 Nr. 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13.html): Sie entsteht mit Ablauf des Voranmeldungszeitraums, in dem entnommen wird):

| Beim Kauf | Voranmeldung |
|---|---|
| mit Vorsteuer, regelbesteuert | 19 % auf den Entnahmewert in Kz 81 ([§ 3 Abs. 1b Satz 1 Nr. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__3.html)) |
| mit Vorsteuer, als Kleinunternehmer (vor dem Wechsel gekauft) | ab 2025 Entnahmewert in Kz 48, steuerfrei nach § 19 Abs. 1 UStG ([Umsätze ohne Steuer](umsatzsteuer-ohne-steuer.md#umsätze-ohne-steuer-kz-21-41-43-45-48-und-60)); im [Gesamtumsatz](auswertungen-gesamtumsatz.md#gesamtumsatz-nach--19-ustg) zählt er nicht (UStAE 19.2 Abs. 4) |
| ohne Vorsteuer | nicht steuerbar (§ 3 Abs. 1b Satz 2 UStG), keine Kennzahl |

In der **EÜR** steht der Entnahmewert als „Veräußerung oder Entnahme von Anlagevermögen“ (Zeile 19), die Umsatzsteuer darauf als „Umsatzsteuer auf unentgeltliche Wertabgaben“ (Zeile 17), der Restbuchwert wie bei jedem Abgang ([amtliche Anleitung EÜR 2025, Zeilen 17 und 19](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_euer_ufa_77_2025)).

### Buchung der Entnahme

Mit **AfA … buchen** bucht Haben zum Abgangsdatum zusätzlich die Entnahme auf „Erlöse aus Verkäufen Sachanlagevermögen“.

Ist der Entnahmewert mindestens so hoch wie der Restbuchwert, ist es ein Buchgewinn, sonst ein Buchverlust; der Restbuchwert folgt derselben Unterscheidung. Beispiel mit 800 € Entnahmewert und 450 € Restbuchwert:

```
1800 Privatentnahmen                    952,00   an  8820 Erlöse aus Verkäufen
                                                          Sachanlagevermögen 19 % USt   800,00
                                                     1776 Umsatzsteuer 19 %             152,00
2315 Anlagenabgänge Sachanlagen
     (Restbuchwert bei Buchgewinn)      450,00   an  0490 Sonstige BGA                  450,00
```

| | SKR03 Erlös / Restbuchwert | SKR04 Erlös / Restbuchwert |
|---|---|---|
| mit Umsatzsteuer, Buchgewinn | 8820 / 2315 | 4845 / 4855 |
| mit Umsatzsteuer, Buchverlust | 8801 / 2310 | 6885 / 6895 |
| ohne Umsatzsteuer (Kleinunternehmer oder ohne Vorsteuer beim Kauf), Buchgewinn | 8829 / 2315 | 4849 / 4855 |
| ohne Umsatzsteuer, Buchverlust | 8800 / 2310 | 6889 / 6895 |

### Grenzen der Entnahme

Haben versteuert eine Entnahme immer mit 19 % und mit einem Wert für Umsatzsteuer und EÜR. Mit der Steuerberatung klärst du die Werte,

- wenn für den Gegenstand der ermäßigte Satz gilt ([§ 12 Abs. 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__12.html)),
- oder wenn nur ein später eingebauter Bestandteil mit Vorsteuer belastet war (dann zählt nur dessen Restwert, UStAE 10.6 Abs. 2).
