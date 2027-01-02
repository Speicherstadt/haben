---
title: "DATEV-Stapel: Aufbau und Konten"
description: >-
  Format, Kopfdaten, Belegfeld, Buchungstext und die Konten mit BU-Schlüssel, die der Buchungsstapel aus Haben
  verwendet.
---

# Aufbau des Buchungsstapels

Der Buchungsstapel ist eine CSV-Datei im EXTF-Format.

## Datei und Kopfdaten

- **Format:** EXTF, Formatkategorie 21, Version 13, Windows-1252, Dateiname `EXTF_Buchungsstapel_<Jahr>.csv` (für ein Quartal `…-Q1.csv`, für einen Monat `…-03.csv`).
- **Kopfdaten:** Berater- und Mandantennummer (von der Kanzlei), WJ-Beginn ist der erste Tag des Wirtschaftsjahres aus den Firmendaten, Sachkontenlänge 4, Kontenrahmen SKR03 bzw. SKR04 wie in Haben.

    Die Konten stehen wie im Journal, mit dem Konto ihres Buchungsjahres ([Neue Ausgabe des Kontenrahmens](buchhaltung-kontenrahmen.md#neue-ausgabe-des-kontenrahmens)).

## Buchungssätze

Aus den Buchungen im Journal bildet Haben Buchungssätze „Konto an Gegenkonto“. Bei [Mit Steuerschlüssel](exporte-datev.md#mit-steuerschlüssel-schlüssel-und-ausnahmen) prüft Haben die Salden je Konto und Voranmeldungszeitraum, bevor es Sammelkonten durch [Personenkonten](exporte-personenkonten.md) ersetzt.

Auf den ursprünglichen Konten stimmen nach der Steuerberechnung im DATEV-Import von Haben die Summen mit der [Saldenliste](buchhaltung-konten.md) überein.

In diesen Fällen können die Summen in Soll und Haben bei gleichem Saldo abweichen:

- beim Verrechnungskonto (SKR03 1590, SKR04 1370), über das eine [Umlage](exporte-datev-kostenstellen.md#umlage-des-sammelpostens) und [wegen der Kostenstelle geteilte Sätze](exporte-datev-kostenstellen.md#kostenstelle-nur-auf-einer-seite) laufen,
- bei einer nach KOST1 geteilten Steuer mit gegenläufigen Teilen,
- bei **Mit Steuerschlüssel**, wenn Haben die Steuerumbuchung mit der Rechnung oder dem Beleg zusammenfasst. Dann entfallen die gegenläufigen Zeilen auf dem Zwischenkonto und eine zugehörige, am selben Tag vollständig stornierte Steuerfreigabe samt Storno.

## Felder

- **Belegfeld 1:** die Rechnungs- bzw. Belegnummer, bei Zahlungen die der bezahlten Rechnung bzw. des Belegs; darüber gleicht DATEV offene Posten aus.

    DATEV erlaubt dort nur Ziffern, Buchstaben und `$ & % * + - /`, höchstens 36 Zeichen ([ASCII-Import: Feldbeschreibungen](https://apps.datev.de/help-center/documents/1003221), Dok.-Nr. 1003221, Feld 11).

    Haben macht aus dem Punkt `-` (`RE.2026.001` wird `RE-2026-001`), lässt andere Zeichen weg und kürzt; ergeben zwei Nummern dasselbe Belegfeld, nennt die Seite beide.
- **Buchungstext:** wie im Journal, auf 60 Zeichen gekürzt. Hat eine Direktbuchung eine [Notiz](bank-direkt-buchen.md#eigenes-konto-und-notiz), folgt sie nach „ · “.

    Reicht der Platz nicht, weicht zuerst das Ende des Journaltexts, bis noch 30 Zeichen davon stehen, dann das Ende der Notiz.
- **Festschreibung:** gesetzt, wie in Haben.
- **Kostenstellen:** `KOST1` und `KOST2` aus dem Journal ([Kostenstellen](buchhaltung-kostenstellen.md)), nicht an Zeilen auf Umsatz- und Vorsteuerkonten; eine nach KOST1 geteilte Steuer geht als eine Zeile hinaus.

    Trägt nur eine Seite eines Satzes eine Kostenstelle, teilt der Export ihn bei Bedarf ([Kostenstelle nur auf einer Seite](exporte-datev-kostenstellen.md#kostenstelle-nur-auf-einer-seite)).
- **GbR:** Einlagen und Entnahmen stehen auf den Sammelkonten Privateinlagen und Privatentnahmen; die Beteiligtennummer steht nur im Journal des Jahresarchivs und in der [Feststellung](gbr-kapitalkonten.md#feststellung-für-die-gbr).

## Konten bei getrennten Zeilen

Konten und BU-Schlüssel für die Auswahl **Getrennte Zeilen** (DATEV-Kontenrahmen SKR03 und SKR04, gültig für 2026):

| Buchung | SKR03 | SKR04 | BU-Schlüssel |
| --- | --- | --- | --- |
| Erlöse 19 % und 7 % | 8400, 8300 | 4400, 4300 | 40 |
| [Sonstige betriebliche Erträge](bank-kategorie.md) 19 % / 7 %, direkt gebucht: eine Zeile mit dem Bruttobetrag | 8603 | 4830 | 3 / 2 ([Steuerschlüssel](https://apps.datev.de/help-center/documents/0907055)) |
| [Eigenes Erlöskonto](buchhaltung-eigene-konten.md#eigene-erlöskonten) | eigene Nummer | eigene Nummer | wie an der Elternkategorie |
| [Eigenes Zins- oder Privatkonto](buchhaltung-eigene-konten.md#eigene-zins--und-privatkonten) | eigene Nummer | eigene Nummer | keiner |
| Sachentnahme | 8910, 8915 | 4620, 4610 (früher auch 4630) | 40 |
| Private Kfz-Nutzung mit Umsatzsteuer | 8921 | 4645 | 40 |
| [Entnahme](anlagen-abgang.md#entnahme) und [Verkauf](anlagen-abgang.md#verkauf) einer Anlage mit 19 % | 8820, 8801 | 4845, 6885 | 40 |
| [Sachbezug Dienstwagen](lohn-dienstwagen.md#buchung-und-umsatzsteuer) aus dem Lohn mit 19 % | 8611 | 4947 | 40 |
| Kfz-Nutzung ohne Umsatzsteuer | 8924 | 4639 | keiner |
| Sachbezug Dienstwagen ohne Umsatzsteuer (Kleinunternehmer) | 8614 | 4949 | keiner |
| Entnahme ohne Umsatzsteuer, Verkauf als Kleinunternehmer | 8829, 8800 | 4849, 6889 | keiner |
| Steuerfreie Verkäufe nach § 4 Nr. 1a und 1b UStG | 8827, 8828 | 4844, 4848 | keiner (die Automatik ordnet nur die Kennzahl zu) |
| Steuer- und Bestandskonten: Umsatzsteuer nicht fällig, Zwischenkonto Vorsteuer, Umsatzsteuer in Folgeperiode fällig | 1766, 1761, 1548, 1725 | 3816, 3811, 1434, 3865 | keiner (sie tragen die gebuchte Steuer selbst) |

Ein Verkauf zu 7 %, steuerfrei nach § 4 Nr. 2 bis 7 und Nr. 8 ff., nach § 13b, ins Drittland oder nicht steuerbar geht auf das normale Erlöskonto, damit DATEV die Kennzahl zuordnet.
