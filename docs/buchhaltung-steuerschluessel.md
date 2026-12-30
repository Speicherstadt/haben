---
title: "Steuerschlüssel und Kennzahlen"
description: >-
  Welcher Steuerschlüssel zu welchem Satz und welcher Kennzahl der Voranmeldung gehört, und welche Buchungszeilen
  keinen Schlüssel tragen.
---

# Steuerschlüssel und Kennzahlen

Erlös-, Aufwands- und Steuerzeilen tragen einen Steuerschlüssel. Forderungen, Verbindlichkeiten, Bank, Privat- und Saldenvortragskonten bleiben ohne; ebenso die Zeilen der Eröffnungsbuchungen.

## Alle Schlüssel

| Schlüssel | Satz | Kennzahl der Voranmeldung | Bedeutung |
| --- | --- | --- | --- |
| `USt19` | 19 % | 81 | Umsatzsteuer 19 % |
| `USt7` | 7 % | 86 | Umsatzsteuer 7 % |
| `USt0` | 0 % | 87 | Photovoltaik nach § 12 Abs. 3 UStG, regulär besteuerte Rechnung zu 0 % |
| `frei` | 0 % | – | Ohne Umsatzsteuer und ohne Kennzahl: freie Buchung, übernommene und ältere Rechnungen |
| `RC` | 0 % | 21 | Reverse Charge, Leistung im EU-Ausland |
| `RC13bBau` | 0 % | 60 | Bauleistung im Inland als Leistender, Kunde schuldet die Steuer (§ 13b Abs. 2 Nr. 4 UStG) |
| `Drittland` | 0 % | 45 | Nicht steuerbar, Leistungsort im Drittland |
| `Steuerfrei` | 0 % | 48 (auch bei Ist nach dem Leistungstag, ohne Anzahlungen, siehe [Umsätze ohne Steuer](umsatzsteuer-ohne-steuer.md#umsätze-ohne-steuer-kz-21-41-43-45-48-und-60)) | Steuerfrei ohne Vorsteuerabzug |
| `KU` | 0 % | – (Kz 48 siehe [Umsätze ohne Steuer](umsatzsteuer-ohne-steuer.md#umsätze-ohne-steuer-kz-21-41-43-45-48-und-60)) | Kleinunternehmer § 19 UStG |
| `VSt19` | 19 % | 66 | Vorsteuer 19 % |
| `VSt7` | 7 % | 66 | Vorsteuer 7 % |
| `VSt16` / `VSt5` | 16 % / 5 % | 66 | Vorsteuer 16 % und 5 % im 2. Halbjahr 2020 (§ 28 UStG) |
| `VStAndere` | 0,01 bis 25 % | 66 | Vorsteuer zu einem [eigenen Steuersatz](belege-betraege.md#eigener-steuersatz), etwa dem Durchschnittssatz nach § 24 UStG |
| `keineVSt` | 0 % | – | Ohne Vorsteuer, auch für Belege ohne Vorsteuerabzug |
| `IGL` | 0 % | 41 | Steuerfreie innergemeinschaftliche Lieferung |
| `Ausfuhr` | 0 % | 43 (wie Kz 48) | Steuerfreie Ausfuhrlieferung |
| `SteuerfreiVSt` | 0 % | 43 (wie Kz 48) | Steuerfrei mit Vorsteuerabzug nach § 4 Nr. 2 bis 7 UStG |
| `OSS` | Satz des Verbrauchslands | 45 (nur das Entgelt) | Privatkunde im EU-Ausland, Steuer des Verbrauchslands im One-Stop-Shop (§ 18j UStG) |
| `RC13bEU` | 19 % / 7 % | 46 / 47 | Steuerschuld als Leistungsempfänger, Leistung eines Unternehmers aus dem EU-Ausland (§ 13b Abs. 1 UStG) |
| `RC13bDrittland` | 19 % / 7 % | 84 / 85 | Steuerschuld als Leistungsempfänger, Leistung eines Unternehmers aus dem Drittland (§ 13b Abs. 2 Nr. 1 UStG) |
| `RC13bInland` | 19 % / 7 % | 84 / 85 | Steuerschuld als Leistungsempfänger, Bauleistung eines Unternehmers im Inland (§ 13b Abs. 2 Nr. 4 UStG) |
| `VSt13b` | 19 % / 7 % | 67 | Vorsteuer aus § 13b |
| `IGE19` / `IGE7` | 19 % / 7 % | 89 / 93 | Innergemeinschaftlicher Erwerb |
| `VStIGE` | 19 % / 7 % | 61 | Vorsteuer aus innergemeinschaftlichem Erwerb |
| `EUSt` | – | 62 | Entstandene Einfuhrumsatzsteuer (Bescheid des Zolls, auch als Position eines Sammelbelegs) |

## Wie daraus die Voranmeldung wird

Diese Zuordnung ergibt die Kennzahlen der Voranmeldung. Was die einzelnen Vorgänge beitragen und wie Kz 83 entsteht, steht unter [Wie die Kennzahlen entstehen](umsatzsteuer-kennzahlen.md#wie-die-kennzahlen-entstehen) und [Rundung und Kz 83](umsatzsteuer-rundung.md#rundung-und-kz-83).

Umsätze zu 0 % mit dem Schlüssel `frei` meldet Haben nicht; die Vorprüfung weist darauf hin ([Kz 87](umsatzsteuer-kennzahlen.md#umsatzsteuer-kz-81-86-und-87)).
