---
title: "Buchungssätze für Belege und ihre Zahlung"
description: >-
  Was Haben beim Buchen und Bezahlen eines Eingangsbelegs bucht, auch bei § 13b, Erwerb, privat oder bar
  bezahlt und ohne Vorsteuerabzug.
---

# Buchungssätze für Belege

Was Haben bei anderen Vorgängen bucht, steht unter [Buchungssätze](buchhaltung-buchungssaetze.md).

## Beleg buchen

Beim Buchen eines Eingangsbelegs. Beschreibung: `Beleg <Rechnungsnummer> · <Lieferant>`. Die Beträge je Satz kommen vom Beleg, Haben rechnet die Steuer nicht nach.

Gebucht wird auf das Belegdatum. Abweichend davon:

- **§ 13b und innergemeinschaftlicher Erwerb:** auf den Tag, an dem die Steuer entsteht ([§ 13b als Leistungsempfänger](umsatzsteuer-vorsteuer.md#-13b-als-leistungsempfänger), [Innergemeinschaftlicher Erwerb](umsatzsteuer-vorsteuer.md#innergemeinschaftlicher-erwerb)).
- **EU-Leistung nach dem Belegmonat:** auf das Belegdatum, siehe [§ 13b mit Leistung nach dem Belegmonat](#-13b-mit-leistung-nach-dem-belegmonat).

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | --- | --- |
| Aufwandskonto der Kategorie | Aufwandskonto der Kategorie | netto je Satz | |
| 1576 / 1571 Vorsteuer | 1406 / 1401 Vorsteuer | Steuer je Satz | |
| Zahlung „Bank“: 1600 Verbindlichkeiten | Zahlung „Bank“: 3300 Verbindlichkeiten | | brutto |
| Zahlung „privat“: 1890 Privateinlagen (GmbH, UG: 0730 Gesellschafter-Verrechnungskonto) | Zahlung „privat“: 2180 Privateinlagen (GmbH, UG: 3510) | | brutto |
| Zahlung „Kasse“: 1000 Kasse | Zahlung „Kasse“: 1600 Kasse | | brutto |

Ein [eigener Steuersatz](belege-betraege.md#eigener-steuersatz) und 16 % oder 5 % aus dem zweiten Halbjahr 2020 gehen auf „Abziehbare Vorsteuer“ (SKR03 1570, SKR04 1400). Mit Buchungsdatum bis 2023 gehen 16 % und 5 % auf 1575/1568 bzw. 1405/1403.

Ein privat oder bar aus der [Kasse](kasse.md) bezahlter Beleg ist damit erledigt, außer bei der [Zahlung zum Beleg](#zahlung-zum-beleg).

Ein über die Bank zu zahlender bleibt als Verbindlichkeit offen, bis die Zahlung im Bankabgleich zugeordnet ist. Gutschriften (negative Beträge) drehen die Seiten.

### Ohne Vorsteuerabzug

Ohne Vorsteuerabzug entfällt die Vorsteuerzeile: Der Bruttobetrag je Satz geht mit dem Steuerschlüssel `keineVSt` auf das Aufwandskonto. Das betrifft:

- Kleinunternehmer und steuerfreie Umsätze nach § 4 UStG,
- die Wahl am Beleg,
- den Steuersatz nicht abziehbarer Geschenke.

Ob mit oder ohne Vorsteuerabzug gebucht wurde, speichert Haben am Beleg (`documents.vorsteuer_abzug`, den angewandten Anteil in `documents.vorsteuer_anteil`). So stimmen Voranmeldung und EÜR auch nach einem späteren Wechsel.

## Zahlung zum Beleg

Die eigene Buchung der Zahlung:

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | --- | --- |
| 1600 Verbindlichkeiten | 3300 Verbindlichkeiten | Zahlbetrag | |
| Zahlung „privat“: 1890 Privateinlagen (GmbH, UG: 0730 Gesellschafter-Verrechnungskonto) | Zahlung „privat“: 2180 Privateinlagen (GmbH, UG: 3510) | | Zahlbetrag |
| Zahlung „Kasse“: 1000 Kasse | Zahlung „Kasse“: 1600 Kasse | | Zahlbetrag |

### Steuertag vor dem Belegdatum

Liegt der Tag, an dem die Steuer entsteht, vor dem Belegdatum (§ 13b, Erwerb) und ist der Beleg privat oder bar bezahlt, bucht Haben ihn wie einen über die Bank bezahlten gegen Verbindlichkeiten.

Die Zahlung ist eine eigene Buchung zum Belegdatum, Herkunft „Zahlung zum Beleg“.

### Privat bezahlt an einem späteren Tag

Ein privat bezahlter Beleg mit einem **Bezahlt am** nach dem Belegdatum wird zweimal gebucht ([Belege bezahlen](belege-bezahlen.md#bezahlung)):

1. Der Beleg gegen Verbindlichkeiten, am Belegdatum, bei § 13b und Erwerb an dem Tag, an dem die Steuer entsteht.
2. Die Zahlung an die Privateinlage (GmbH, UG: Gesellschafter-Verrechnungskonto) am Tag **Bezahlt am**, Herkunft „Zahlung zum Beleg“.

In der EÜR (Einzelunternehmen, GbR) zählt die Ausgabe im Jahr der Zahlung (§ 11 Abs. 2 Satz 1 EStG).

### Bar, Storno und DATEV

- **Bar bezahlt** hängt die Zeile im [Kassenbuch](kasse.md) an der Buchung „Zahlung zum Beleg“.
- **Storno:** Ein Storno nimmt Belegbuchung und Zahlung zurück, die Zahlung nie vor ihrem eigenen Datum.
- **Ausnahme DATEV:** Mit [DATEV-Personenkonten](exporte-personenkonten.md#personenkonten) und ohne Lieferanten aus den Kontakten bleibt es im Fall des früheren Steuertags bei einer Buchung zum Belegdatum, auch mit Sammelkreditor.

    Ohne ihn würde der Export eine getrennte Buchung auf Verbindlichkeiten ablehnen; der Sammelkreditor ist eine Einstellung des Exports und ändert das Journal nicht.

    Ein abweichendes **Bezahlt am** bucht weiter getrennt wie über die Bank; der Export verlangt dann den Lieferanten aus den Kontakten oder den Sammelkreditor.

## § 13b mit Leistung nach dem Belegmonat

Eine EU-Leistung nach § 13b, die in einem Monat nach dem Belegmonat ausgeführt wird, bucht Haben über die Bank zum Belegdatum mit geparkter Steuer ([§ 13b als Leistungsempfänger](umsatzsteuer-vorsteuer.md#-13b-als-leistungsempfänger)).

Aufwand und ein privater Teil auf den Entnahmen tragen dabei keinen Steuerschlüssel. Die Bemessungsgrundlage für Kz 46 trägt erst die Umbuchung an 1787/3837.

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | --- | --- |
| Aufwandskonto der Kategorie | Aufwandskonto der Kategorie | netto | |
| 1548 Vorsteuer in Folgeperiode abziehbar (`VSt13b`) | 1434 Vorsteuer in Folgeperiode abziehbar (`VSt13b`) | abziehbare Steuer | |
| 1725 Umsatzsteuer in Folgeperiode fällig (`RC13bEU`) | 3865 Umsatzsteuer in Folgeperiode fällig (`RC13bEU`) | | Steuer |
| 1600 Verbindlichkeiten | 3300 Verbindlichkeiten | | netto |

### Die Umbuchung

Gebucht wird zum letzten Tag des Monats der Leistung (Herkunft „Vorsteuerfreigabe“, Beschreibung `Steuer nach § 13b zur Ausführung: <Lieferant> · <Nummer>`).

Liegt er in einem späteren Jahr als der Tag des Buchens, wird erst an diesem Tag gebucht. Bei einer Zahlung oder Verrechnung davor steht die Umbuchung anteilig in deren Buchung.

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | --- | --- |
| 1725 | 3865 | Steuer | |
| 1787 Umsatzsteuer nach § 13b (`RC13bEU`, Bemessungsgrundlage für Kz 46) | 3837 | | Steuer |
| 1577 Vorsteuer nach § 13b (`VSt13b`) | 1407 | abziehbare Steuer | |
| 1548 (`VSt13b`) | 1434 | | abziehbare Steuer |

### Teilleistungen

Mit **Teilleistungen je Monat** steht die Belegbuchung zum Belegdatum, spätestens zum Ende des Monats, in dem die erste Teilleistung endet. Je Monat folgt eine solche Umbuchung zum Monatsende über den Anteil dieses Monats.

Ändert eine Zahlung, Ausbuchung, Aufhebung oder Verrechnung, was in einem späteren Monat noch entsteht, kehrt Haben die Umbuchung dieses Monats in ihrem eigenen Monat um und bucht sie neu. Bar oder privat bezahlt bringt eine Umbuchung zum Belegdatum den Rest.

### Nicht abziehbarer und privater Teil

Den nicht abziehbaren Teil der Steuer (anteiliger Abzug, ohne Vorsteuerabzug die ganze Steuer) bucht Haben als eigene Zeile mit `keineVSt` auf das Aufwandskonto.

Den privaten Teil von Netto und Steuer bucht es auf die Entnahmen; die Umbuchung betrifft sie nicht. Ohne Vorsteuerabzug entfallen die Zeilen auf 1548/1434 und 1577/1407.

## Zahlung eines Belegs

Beim Zuordnen eines Bankumsatzes zu einem gebuchten Beleg, gebucht auf den Buchungstag. Beschreibung: `Zahlung Beleg <Nummer> · <Lieferant>`.

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | --- | --- |
| 1600 Verbindlichkeiten | 3300 Verbindlichkeiten | Zahlbetrag | |
| 1200 Bank | 1800 Bank | | Zahlbetrag |
