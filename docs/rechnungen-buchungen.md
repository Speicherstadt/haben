---
title: "Buchungen und Konten für Rechnungen"
description: >-
  Wie Haben Ausgangsrechnungen bucht: Beispiele für Soll- und Ist-Versteuerung, Erlöskonten in SKR03 und SKR04 und Steuerschlüssel.
---

# Buchungen

So bucht Haben eine [Rechnung](rechnungen.md).

Beispiel: bereits erbrachte Leistung, Rechnung über 1.000,00 € netto zu 19 %.

## Soll-Versteuerung

Nach vereinbarten Entgelten:

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 1400 Forderungen | 1200 Forderungen | 1.190,00 | |
| 8400 Erlöse 19 % | 4400 Erlöse 19 % | | 1.000,00 |
| 1776 Umsatzsteuer 19 % | 3806 Umsatzsteuer 19 % | | 190,00 |

## Ist-Versteuerung

Nach vereinnahmten Entgelten: Die Steuer landet zunächst auf „Umsatzsteuer nicht fällig“ und wird erst mit dem Zahlungseingang fällig (siehe [Bank](bank.md)).

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 1400 Forderungen | 1200 Forderungen | 1.190,00 | |
| 8400 Erlöse 19 % | 4400 Erlöse 19 % | | 1.000,00 |
| 1766 USt nicht fällig 19 % | 3816 USt nicht fällig 19 % | | 190,00 |

## Andere Sätze und Storno

Für 7 % gelten die Konten 8300/1771/1761 (SKR03) bzw. 4300/3801/3811 (SKR04), für regulär besteuerte Umsätze zu 0 % das Erlöskonto 8290 bzw. 4290 „Erlöse 0 % USt“ ohne Steuerzeile, mit dem Steuerschlüssel `USt0` (Kz 87).

Rechnungen zu 0 %, die schon auf 8200 bzw. 4200 mit `frei` stehen, bleiben so; ihr Storno und ihre Korrektur buchen auf 8290 bzw. 4290 mit `USt0`.

Storno und Rechnungskorrektur haben negative Beträge; dabei tauschen Soll und Haben die Seiten.

## Steuer des Verbrauchslands (One-Stop-Shop)

Weist eine Rechnung an Privatkunden in der EU die Umsatzsteuer des Verbrauchslands aus, bucht Haben Entgelt und Steuer auf eigene Konten:

| Umsatzsteuer | Erlöse SKR03 | Steuer SKR03 | Erlöse SKR04 | Steuer SKR04 | Steuerschlüssel |
| --- | --- | --- | --- | --- | --- |
| Ware (Fernverkauf) | 8320 | 1767 | 4320 | 3817 | `OSS` (Kz 45) |
| Digitale Leistung | 8331 | 1728 | 4331 | 3798 | `OSS` (Kz 45) |

In die Voranmeldung geht nur das Entgelt (Kz 45); die Steuer meldest du im One-Stop-Shop (§ 18j UStG). Bei Ist-Versteuerung bucht Haben die Steuer genauso mit der Rechnung und bei der Zahlung nicht um. Konten nach den DATEV-Kontenrahmen 2026 ([SKR03](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11174%20SKR03%20BilrUg.pdf#page=27), S. 10, 11 und 27; [SKR04](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11175%20SKR04%20BilrUg.pdf#page=15), S. 13 und 15).

## Ohne Steuerausweis

Rechnungen ohne Steuerausweis gehen ohne Steuerzeile auf eigene Erlöskonten:

| Umsatzsteuer | Konto SKR03 | Konto SKR04 | Steuerschlüssel |
| --- | --- | --- | --- |
| EU: Dienstleistung, Kunde schuldet die Steuer (Reverse Charge) | 8336 | 4336 | `RC` (Kz 21) |
| Inland: Bauleistung, Kunde schuldet die Steuer (Reverse Charge) | 8337 | 4337 | `RC13bBau` (Kz 60) |
| Nicht-EU-Ausland: Dienstleistung, ohne deutsche Umsatzsteuer | 8338 | 4338 | `Drittland` (Kz 45) |
| EU: Dienstleistung ohne Reverse Charge | 8339 | 4339 | `NichtSteuerbar` (Kz 45) |
| EU: Ware, steuerfrei (innergemeinschaftliche Lieferung) | 8125 | 4125 | `IGL` (Kz 41) |
| Nicht-EU-Ausland: Ware, steuerfrei (Ausfuhrlieferung) | 8120 | 4120 | `Ausfuhr` (Kz 43) |
| Inland: Steuerfreie Leistung, z. B. Heilbehandlung oder Unterricht | 8100 | 4100 | `Steuerfrei` (Kz 48) |
| Inland: Steuerfrei mit Vorsteuerabzug, z. B. für die Luftfahrt | 8150 | 4150 | `SteuerfreiVSt` (Kz 43) |
| Inland: Kleinunternehmer, ohne Umsatzsteuer | 8192 | 4184 | `KU` (Kz 48 nach dem [Leistungstag](umsatzsteuer-ohne-steuer.md#umsätze-ohne-steuer-kz-21-41-43-45-48-und-60)) |
| Inland: Schadensersatz oder Mahnkosten, nicht steuerbar | 2742 | 4970 | ohne |

Für Buchungsjahre bis 2024 steht statt 8192 bzw. 4184 das Konto 8195 bzw. 4185 ([Neue Ausgabe des Kontenrahmens](buchhaltung-kontenrahmen.md#neue-ausgabe-des-kontenrahmens)).

Schadensersatz und Mahnkosten nach den DATEV-Kontenrahmen 2026 ([SKR03](https://www.datev.de/dnlexom/v2/content/files/st63581358731_de.pdf), S. 17; [SKR04](https://www.datev.de/dnlexom/v2/content/files/st63581360395_de.pdf), S. 18).

Beim [Verkauf aus dem Anlagevermögen](rechnungen-steuerhinweise.md#verkauf-aus-dem-anlagevermögen) gelten für vier Fälle eigene Verkaufskonten ([Anlagen](anlagen-abgang.md#verkauf)):

| Fall | SKR03 | SKR04 |
| --- | --- | --- |
| Zu 19 % | 8820 | 4845 |
| Ausfuhr | 8827 | 4844 |
| Innergemeinschaftliche Lieferung | 8828 | 4848 |
| Kleinunternehmer | 8829 | 4849 |

Sonst geht der Erlös auf das Erlöskonto oben. Steuerschlüssel und Umsatzsteuerkonto bleiben dieselben.

> [!IMPORTANT]
> Gleiche die Kontenzuordnung vor dem Echtbetrieb mit deiner Steuerberatung ab.

Zahlungen vor dem Leistungstag: [Vorauszahlung auf normale Rechnungen](rechnungen-abschlaege.md#vorauszahlung-auf-normale-rechnungen) und [Abschlags- und Schlussrechnung](rechnungen-abschlaege.md#abschlags--und-schlussrechnung).
