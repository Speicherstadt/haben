---
title: "Buchungssätze der Lohnabrechnung"
description: >-
  Welche Konten in SKR03 und SKR04 eine festgeschriebene Lohnabrechnung bucht, mit Rechenbeispiel, Minijob,
  Storno und Wirkung in der EÜR.
---

# Buchung der Lohnabrechnung

Beim Festschreiben einer [Lohnabrechnung](lohn-buchung.md#buchung) bucht Haben auf den letzten Tag des abgerechneten Monats, ohne Steuerschlüssel außer am Erlös aus dem [Sachbezug](#mit-dienstwagen). Beschreibung: `Lohn <Monat> · <Name>`.

Die Konten stehen so im DATEV-Kontenrahmen 2026 (SKR03 Art.-Nr. 11174, SKR04 Art.-Nr. 11175; `LOHN_KONTEN` in `packages/core/src/lohn-buchung.ts`).

## Konten

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | --- | --- |
| 4120 Gehälter, 4124 Geschäftsführergehälter der GmbH-Gesellschafter bzw. 4195 Löhne für Minijobs | 6020, 6024 bzw. 6035 | Brutto | |
| 4130 Gesetzliche soziale Aufwendungen bzw. im Minijob 4144 Soziale Abgaben für Minijobber | 6110 bzw. 6171 | Anteile des Arbeitgebers, Umlagen U1, U2, Insolvenzgeld | |
| 4194 Pauschale Steuer für Minijobber | 6036 | Pauschsteuer 2 % | |
| 1740 Verbindlichkeiten aus Lohn und Gehalt | 3720 | | Auszahlung |
| 1741 Verbindlichkeiten aus Lohn- und Kirchensteuer | 3730 | | Lohnsteuer, Soli, Kirchensteuer |
| 1742 Verbindlichkeiten im Rahmen der sozialen Sicherheit | 3740 | | Anteile beider Seiten, Umlagen, im Minijob die Pauschsteuer |

## Beispiel

Nachbuchung einer früheren Abrechnung eines sozialversicherungspflichtig Beschäftigten mit 4.000,00 € im Oktober 2026, SKR04. Angenommen sind Steuerklasse I ohne Kinderfreibetrag, vier Kinder unter 25 in der Pflegeversicherung, Zusatzbeitrag 3,1 % und Umlagen 1,6 % und 0,44 %.

| Konto | Soll | Haben |
| --- | --- | --- |
| 6020 Gehälter | 4.000,00 | |
| 6110 Gesetzliche soziale Aufwendungen | 937,60 | |
| 3720 Verbindlichkeiten aus Lohn und Gehalt | | 2.640,17 |
| 3730 Verbindlichkeiten aus Lohn- und Kirchensteuer | | 539,83 |
| 3740 Verbindlichkeiten im Rahmen der sozialen Sicherheit | | 1.757,60 |

> [!WARNING]
> Achtung bei 3730: Im SKR04 ist das die Lohnsteuer, im SKR03 „Erhaltene Skonti“.

## Mit Dienstwagen

Mit [Dienstwagen](lohn-dienstwagen.md) geht der Sachbezug auf ein eigenes Konto, das Lohnkonto der Beschäftigungsart bekommt den Barlohn (`LOHN_SACHBEZUG_KONTEN`). Der Sachbezug ist zugleich ein Erlös mit Steuerschlüssel USt 19 %, die Steuer aus dem Sachbezug herausgerechnet; als Kleinunternehmer ohne Steuer. Die Auszahlung ist das Netto ohne den Sachbezug. Ein Storno tauscht die Seiten und behält Steuerschlüssel und Bemessung.

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | --- | --- |
| 4153 Sachzuwendungen und Dienstleistungen an Gesellschafter-Geschäftsführer | 6073 | Sachbezug Dienstwagen | |
| 8611 Verrechnete sonstige Sachbezüge aus Fahrzeug-Gestellung 19 % USt | 4947 | | Sachbezug ohne Umsatzsteuer, Steuerschlüssel USt 19 % |
| 1776 Umsatzsteuer 19 % | 3806 | | herausgerechnete Umsatzsteuer, Steuerschlüssel USt 19 % |
| 8614 Verrechnete sonstige Sachbezüge ohne Umsatzsteuer | 4949 | | als Kleinunternehmer der ganze Sachbezug |

Beispiel Gesellschafter-Geschäftsführerin mit 5.500,00 € Barlohn und Dienstwagen zu 50.000,00 € Listenpreis im Oktober 2026 (Sachbezug 500,00 €, Steuerklasse I, evangelisch in Bremen mit 9 % Kirchensteuer, Zusatzbeitrag 2,9 %, kinderlos), SKR03:

| Konto | Soll | Haben |
| --- | --- | --- |
| 4124 Geschäftsführergehälter der GmbH-Gesellschafter | 5.500,00 | |
| 4153 Sachzuwendungen und Dienstleistungen an Gesellschafter-Geschäftsführer | 500,00 | |
| 1740 Verbindlichkeiten aus Lohn und Gehalt | | 4.094,64 |
| 1741 Verbindlichkeiten aus Lohn- und Kirchensteuer | | 1.405,36 |
| 8611 Verrechnete sonstige Sachbezüge aus Fahrzeug-Gestellung 19 % USt | | 420,17 |
| 1776 Umsatzsteuer 19 % | | 79,83 |

In der E-Bilanz gehen die Sachzuwendungen auf die Sachbezüge unter Löhne und Gehälter (`staff.salaries.inKind`), der Erlös auf den Sachbezug aus Kfz-Gestellung unter den sonstigen Erträgen (`otherOpRevenue.ownConsumption.nonCashBenefitsCompCar`). Die Konten für den Sachbezug führt kein Nebenbuch.

## Storno und Zahlung

Bei Geschäftsführern und Minijobs ist ein Storno der Abrechnung eine Gegenbuchung am selben Tag. Bezahlt werden die Verbindlichkeiten im [Bankabgleich](buchhaltung-buchungssaetze-bank.md).

## Minijobs und Berufsgenossenschaft

Für Minijobs nennt der DATEV-Kontenrahmen 2026 eigene Konten (4195, 4194, 4144 bzw. 6035, 6036, 6171), nicht die allgemeinen Aushilfslöhne (4190 bzw. 6030). Die E-Bilanz fragt Löhne für Minijobs getrennt ab.

Beiträge zur Berufsgenossenschaft (4138 bzw. 6120) bucht die Lohnabrechnung nicht; sie kommen jährlich mit dem Bescheid.

## In der EÜR

In der EÜR eines Einzelunternehmens zählt nicht diese Buchung, sondern die Zahlung: Lohn, Lohnsteuer und Beiträge sind am Tag der Zuordnung im Bankabgleich „Ausgaben für eigenes Personal“ (Anlage EÜR, Kennzahl E6001801).
