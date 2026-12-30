---
title: "Kontenrahmen SKR03 und SKR04 in Haben"
description: >-
  Welche Bestands- und Steuerkonten Haben nach SKR03 und SKR04 bucht, was sich mit jeder neuen DATEV-Ausgabe
  ändert und was du abstimmst.
---

# Kontenrahmen

Haben bucht nach SKR03 oder SKR04. Die Aufwandskonten stehen unter [Aufwandskonten der Belegkategorien](buchhaltung-aufwandskonten.md), eigene Nummern unter [Eigene Konten](buchhaltung-eigene-konten.md).

> [!IMPORTANT]
> Die Konten sind sorgfältig gewählt, aber nicht von einer Steuerberatung abgenommen. Sie sollten vor dem Echtbetrieb mit der Steuerberatung abgeglichen werden, besonders wenn diese mit den Daten weiterarbeitet.

## Wechsel des Kontenrahmens

Ein Wechsel zum Jahreswechsel gilt nur für künftige Buchungen. Ein noch offenes Zwischenkonto zieht nicht mit:

- SKR03 1548 bzw. SKR04 1434 einer [Gutschrift „erstattet bereits Bezahltes“](belege-buchen.md#gutschrift-für-schon-bezahltes),
- oder einer Vorsteuer, deren Umbuchung auf ihren Tag im neuen Jahr wartet ([Vorsteuer (Kz 66)](umsatzsteuer-vorsteuer.md#vorsteuer-kz-66)), bei § 13b auch SKR03 1725 / SKR04 3865.

Der Altsaldo bleibt im alten Rahmen stehen. Die Umbuchung bucht im neuen Rahmen (bei der Vorsteuer etwa 1406 an 1434, bei der Gutschrift 1434 an 1406). Sie findet den geparkten Betrag trotzdem und bucht ihn nicht ein zweites Mal um.

Eine Rechnung mit [vertipptem Jahr](umsatzsteuer-abgeben.md#buchung-mit-vertipptem-jahr) stornierst du vor dem Wechsel, danach geht es oft nicht mehr.

## Neue Ausgabe des Kontenrahmens

DATEV gibt SKR03 und SKR04 jedes Jahr neu heraus; Konten kommen dazu, andere fallen weg. Haben richtet sich nach dem Buchungsjahr.

### Neue und bestehende Buchungen

- **Neue Buchungen** stehen auf dem Konto, das im Jahr des Buchungsdatums galt, auch ein Nachtrag für ein früheres Jahr.

    So passt der [DATEV-Export](exporte-datev.md#datev-export-für-die-steuerberatung) des Jahres zum Kontenrahmen der Steuerberatung.
- **Selbst angegebene Konten** (manuelle und freie Buchung, Datenimport, Eröffnung) übernimmt Haben unverändert.
- **Bestehende Buchungen** bucht Haben nie um. Sie zählen in EÜR, BWA und E-Bilanz wie auf dem heutigen Konto.
- **Storno:** Im selben Jahr bucht es auf dasselbe Konto zurück. Ein Storno in einem späteren Jahr und eine Stornorechnung nehmen das Konto ihres eigenen Jahres.

Die früheren Nummern bleiben für [eigene Konten](buchhaltung-eigene-konten.md) gesperrt.

### Konten, die sich geändert haben

| Zweck | SKR03 | SKR04 | Buchungsjahre |
| --- | --- | --- | --- |
| [Homeoffice-Tagespauschale](pauschalen-homeoffice.md#homeoffice-tagespauschale) | 4287 | 6347 | ab 2025 |
| | 4288 | 6348 | bis 2024 |
| [Arbeitszimmer-Jahrespauschale](pauschalen-arbeitszimmer.md#arbeitszimmer-jahrespauschale) | 4288 | 6348 | ab 2023 |
| Erlöse als Kleinunternehmer § 19 UStG | 8195 | 4185 | bis 2024 |
| | 8192 | 4184 | ab 2025 |
| Vorsteuer 16 % und 5 % (2. Halbjahr 2020, [Eigener Steuersatz](belege-betraege.md#eigener-steuersatz)) | 1575 / 1568 | 1405 / 1403 | bis 2023 |
| | 1570 | 1400 | ab 2024 |

Quellen: DATEV, [Programmänderungen zum Kontenrahmen 2025](https://apps.datev.de/myupdates/product-change/details/rel.1037625.productversion_i20241002140543480010133), [Kontenerläuterung zu 8195 bzw. 4185](https://wissensplattform.apps.datev.de/research/document/5360713), [Dok.-Nr. 1029365](https://apps.datev.de/knowledge/help/documents/1029365) (Kap. 4.1, Konten für 16 % und 5 %).

### Mit der Steuerberatung abstimmen

Stimme ab, was im DATEV-Stapel nicht zum Kontenrahmen des Jahres passt. Es sind diese vier Fälle:

#### Homeoffice-Pauschalen auf 4288 bzw. 6348

Betroffen sind alle für 2024 und, gebucht bis einschließlich Version 0.15.1, auch die für 2025 und 2026.

DATEV führt das Konto seit 2024 als häusliches Arbeitszimmer und ein Konto der Tagespauschale erst ab 2025. Haben zählt dort nur die Pauschalen als Tagespauschale.

Seit #2391 bucht Haben das Arbeitszimmer selbst auf 4288. Alte Homeoffice-Buchungen bleiben auf dem Konto und zählen weiter als Tagespauschale, weil ihre Herkunft das entscheidet.

#### Kleinunternehmererlöse für 2025 und 2026 auf 8195 bzw. 4185

Betroffen sind Buchungen vor Version 0.9.0. DATEV führt das Konto 2025 nur noch für den Vorjahresvergleich und hat es 2026 gelöscht.

Im Kontenrahmen 2026 sind die Nummern reserviert (Kennzeichen R, [SKR03, Seite 26](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11174%20SKR03%20BilrUg.pdf#page=26), [SKR04, Seite 15](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11175%20SKR04%20BilrUg.pdf#page=15)) und erst mit einer eigenen Kontenfunktion bebuchbar.

#### Kleinunternehmererlöse für 2024 und früher auf 8192 bzw. 4184

Betroffen sind Buchungen mit Version 0.9.0 bis 0.15.1: Der Kontenrahmen dieser Jahre führt das Konto noch nicht.

#### Sachentnahmen 7 % im SKR04 auf 4630

Haben buchte sie eine Zeit lang dorthin statt auf 4610. Bei DATEV ist 4630 die Verwendung von Gegenständen zu 7 %.

Hintergrund: [Entscheidung zum Kontenrahmen je Jahr](adr/kontenrahmen-ausgaben.md).

## Bestands- und Steuerkonten

| Zweck | SKR03 | SKR04 |
| --- | --- | --- |
| Bank (alle Bankkonten ohne eigenes [Sachkonto](bank-konto-einstellungen.md#sachkonto)) | 1200 | 1800 |
| Weitere Bankkonten, je Bankkonto wählbar | 1201–1288 | 1801–1888 |
| Kasse ([Kassenbuch](kasse.md)) | 1000 | 1600 |
| Forderungen aus Lieferungen und Leistungen | 1400 | 1200 |
| Verbindlichkeiten aus Lieferungen und Leistungen | 1600 | 3300 |
| Erlöse 19 % USt | 8400 | 4400 |
| Erlöse 7 % USt | 8300 | 4300 |
| Erlöse 0 % USt (Photovoltaik, § 12 Abs. 3 UStG) | 8290 | 4290 |
| Erlöse (ohne USt) | 8200 | 4200 |
| Erlöse aus im anderen EU-Land steuerpflichtigen sonstigen Leistungen (Reverse Charge) | 8336 | 4336 |
| Erlöse aus im anderen EU-Land steuerpflichtigen Lieferungen bzw. elektronischen Dienstleistungen ([One-Stop-Shop](rechnungen-buchungen.md#steuer-des-verbrauchslands-one-stop-shop)) | 8320 bzw. 8331 | 4320 bzw. 4331 |
| Erlöse aus Leistungen, für die der Leistungsempfänger die Steuer nach § 13b UStG schuldet (Bauleistung im Inland) | 8337 | 4337 |
| Erlöse aus im Drittland steuerbaren Leistungen | 8338 | 4338 |
| Steuerfreie innergemeinschaftliche Lieferungen § 4 Nr. 1b UStG | 8125 | 4125 |
| Steuerfreie Umsätze § 4 Nr. 1a UStG (Ausfuhr) | 8120 | 4120 |
| Sonstige steuerfreie Umsätze (z. B. § 4 Nr. 2 bis 7 UStG), mit Vorsteuerabzug | [8150](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11174%20SKR03%20BilrUg.pdf#page=26) | [4150](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11175%20SKR04%20BilrUg.pdf#page=14) |
| Steuerfreie Umsätze § 4 Nr. 8 ff. UStG | 8100 | 4100 |
| Erlöse als Kleinunternehmer § 19 UStG | 8192 | 4184 |
| Erlöse aus Verkäufen Sachanlagevermögen (bei Buchgewinn): 19 %, Ausfuhr, innergemeinschaftliche Lieferung, Kleinunternehmer ([Verkauf einer Anlage](anlagen-abgang.md#verkauf)) | 8820, 8827, 8828, 8829 | 4845, 4844, 4848, 4849 |
| Umsatzsteuer 19 % | 1776 | 3806 |
| Umsatzsteuer 7 % | 1771 | 3801 |
| Umsatzsteuer nicht fällig 19 % | 1766 | 3816 |
| Umsatzsteuer nicht fällig 7 % | 1761 | 3811 |
| Umsatzsteuer des anderen EU-Lands auf Lieferungen bzw. elektronische Dienstleistungen | 1767 bzw. 1728 | 3817 bzw. 3798 |
| Vorsteuer 19 % | 1576 | 1406 |
| Vorsteuer 7 % | 1571 | 1401 |
| Abziehbare Vorsteuer: [eigener Steuersatz](belege-betraege.md#eigener-steuersatz), ab Buchungsjahr 2024 auch 16 % und 5 % | 1570 | 1400 |
| Vorsteuer 16 % / 5 % (2. Halbjahr 2020), bis Buchungsjahr 2023 | 1575 / 1568 | 1405 / 1403 |
| Umsatzsteuer nach § 13b UStG bzw. Vorsteuer daraus (Leistungsempfänger) | 1787 bzw. 1577 | 3837 bzw. 1407 |
| Umsatzsteuer aus innergemeinschaftlichem Erwerb 19 % / 7 % | 1774 / 1772 | 3804 / 3802 |
| Abziehbare Vorsteuer aus innergemeinschaftlichem Erwerb 19 % / 7 % | 1574 / 1572 | 1404 / 1402 |
| Umsatzsteuer-Vorauszahlungen | 1780 | 3820 |
| Sondervorauszahlung bei [Dauerfristverlängerung](umsatzsteuer-dauerfrist.md#dauerfristverlängerung) (Umsatzsteuer-Vorauszahlung 1/11) | 1781 | 3830 |
| Umsatzsteuerverbindlichkeiten Vorjahr bzw. frühere Jahre ([Steuerzahlungen](bank-steuern-darlehen.md)) | 1790 bzw. 1791 | 3841 bzw. 3845 |
| Privatentnahmen | 1800 | 2100 |
| Privatsteuern (Einkommen-, Kirchensteuer, Soli des Inhabers vom Geschäftskonto) | 1810 | 2150 |
| Privateinlagen | 1890 | 2180 |
| Gesellschafter-Verrechnungskonto (nur GmbH, UG): Verbindlichkeiten gegenüber Gesellschaftern | 0730 | 3510 |
| Einbehaltene Kapitalertragsteuer, Soli und Kirchensteuer auf [Ausschüttungen](gmbh-abschluss-ausschuettung.md#gewinnausschüttung-gmbh-und-ug) (nur GmbH, UG) | 1746 | 3760 |
| Geldtransit | 1360 | 1460 |
| Verrechnungskonten der Zahlungsdienstleister (PayPal, Stripe, eBay …) und [Kreditkarten](bank-kreditkarte.md) | 1361–1369 | 1461–1469 |
| Kreditkartenabrechnung, wenn eine [Karte](bank-kreditkarte.md) sie nutzt | 1730 | 3610 |
| Nebenkosten des Geldverkehrs | 4970 | 6855 |
| Versicherungsentschädigungen und Schadenersatzleistungen ([nicht steuerbare Einnahme](bank-kategorie.md)) | 2742 | 4970 |
| [Sonstige betriebliche Erträge](bank-kategorie.md), auch Karten-Cashback, [Spende und Zuschuss](bank-kategorie.md#spende-und-zuschuss) | 8603 | 4830 |
| Gewährte Skonti | 8730 | 4730 |
| Erhaltene Skonti | 3730 | 5730 |
| Forderungsverluste | 2400 | 6930 |
| Erträge bzw. Aufwendungen aus der Währungsumrechnung (Kursdifferenzen bei Fremdwährung) | 2660 bzw. 2150 | 4840 bzw. 6880 |
| Saldenvorträge Sachkonten | 9000 | 9000 |

### Gleiche Nummer, andere Bedeutung

Achtung: Dieselbe Nummer steht in SKR03 und SKR04 für Verschiedenes.

| Nummer | SKR03 | SKR04 |
| --- | --- | --- |
| 1200 | Bank | Forderungen |
| 1800 | Privatentnahme | Bank |
| 4830 | Abschreibungen auf Sachanlagen | Sonstige betriebliche Erträge |
| 4970 | Nebenkosten des Geldverkehrs | Schadenersatzleistungen |

Kleinunternehmererlöse bis zum Buchungsjahr 2024 stehen auf 8195 bzw. 4185 ([Neue Ausgabe des Kontenrahmens](#neue-ausgabe-des-kontenrahmens)).

### Bei GmbH und UG

In einer GmbH oder UG (siehe [Rechtsform](einrichtung-rechtsform.md#rechtsform-einzelunternehmen-ek-gbr-gmbh-oder-ug)) bucht Haben auf das Gesellschafter-Verrechnungskonto, überall wo im Einzelunternehmen Privateinlage oder Privatentnahme stünde:

- beim vom Gesellschafter ausgelegten Beleg,
- bei Bankumsätzen „Gesellschafter (Verrechnungskonto)“,
- bei Kassenbuchungen vom und an den Gesellschafter.

Privatanteile, Privatnutzung von Firmenwagen und Fahrrädern und Pauschalen gibt es dort nicht.
