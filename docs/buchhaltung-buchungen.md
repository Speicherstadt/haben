---
title: "Die Seite „Buchungen“: das Journal"
description: >-
  Das Journal in Haben lesen: was eine Zeile zeigt, wie du filterst und wie du von der Buchung zum Vorgang und
  zurück kommst.
---

# Die Seite „Buchungen“

Unter **Buchungen** steht das Journal je Monat, neueste zuerst.

## Eine Zeile lesen

Jede Buchung ist eine Zeile:

- **Datum und Herkunft** (siehe [Herkunft](#herkunft)).
- **Buchungstext.**
- **Soll- und Habenkonto**, jeweils das größte. Weitere Konten stehen als „+n“ daneben.
- **Betrag und Steuerschlüssel.**

Steuer, für die kein Geld fließt, zählt nicht zum Betrag; sie steht in den aufgeklappten Zeilen. Das ist bei Ist die fällig werdende Umsatzsteuer einer Zahlung, bei § 13b und innergemeinschaftlichem Erwerb die selbst geschuldete Steuer.

Die Summe unter der Liste zählt die gezeigten Beträge, sie ist deshalb nicht die Summe aller Soll-Zeilen.

Aufgeklappt zeigt jede Buchung alle Zeilen mit Soll, Haben und Steuerschlüssel. Filtern lässt sich nach Text, Herkunft und dem Anfang der Kontonummer. Ein Klick auf eine Kontonummer öffnet das [Kontenblatt](buchhaltung-konten.md#kontenblatt) des Monats.

## Herkunft

| Herkunft | Bedeutung |
| --- | --- |
| „Rechnung“, „Beleg“, „Verrechnung“, „Bank“, „Anlage“, „Kasse“, „Ausbuchung“, „Lohn“ | der jeweilige Vorgang |
| „Fahrzeug“ | ein [gemietetes oder geleastes](anlagen-leasing.md#gemietete-und-geleaste-fahrzeuge) |
| „Fahrtenbuch“ | der [Privatanteil](fahrtenbuch.md#privatanteil-buchen) |
| „Pauschale“, „Arbeitszimmer“ | Pauschale; Arbeitszimmer ist die [Jahrespauschale](pauschalen-arbeitszimmer.md#arbeitszimmer-jahrespauschale) |
| „Vorsteuerfreigabe“ | Vorsteuer oder § 13b-Steuer, die erst später fällig wird, siehe [unten](#vorsteuerfreigabe) |
| „Zahlung zum Beleg“ | [bar oder privat bezahlt, früher gebucht](buchhaltung-buchungssaetze-belege.md#zahlung-zum-beleg) |
| „Manuell“ | [von Hand](buchhaltung-manuell.md) erfasst |
| „Import“ | aus dem [Datenimport](belegimport.md) |
| „Eröffnung“, „Ausschüttung“ | nur in GmbH und UG |
| „Gegenbuchung“ | eine Gegenbuchung |

### Vorsteuerfreigabe

Dazu gehören:

- Vorsteuer eines Belegs mit Leistungsdatum nach dem Belegdatum ([Vorsteuer (Kz 66)](umsatzsteuer-vorsteuer.md#vorsteuer-kz-66)),
- Steuer nach § 13b mit Leistung nach dem Belegmonat ([§ 13b als Leistungsempfänger](umsatzsteuer-vorsteuer.md#-13b-als-leistungsempfänger)).

## Zum Vorgang und zurück

### Von der Buchung zum Vorgang

Ein Klick auf die Herkunft öffnet den Vorgang:

- „Bank“: den Umsatz im [Bankabgleich](bank.md),
- „Pauschale“ und „Arbeitszimmer“: die Pauschalen des Jahres,
- „Import“: den Beleg im Archiv, wenn die Buchung auf einen [verweist](belegimport.md#paketformat).

Bei der Steuerberatung stehen „Bank“, „Anlage“, „Fahrzeug“, „Fahrtenbuch“ und „Import“ nur als Text, weil sie diese Seiten nicht öffnen kann.

### Vom Vorgang zur Buchung

Ein Klick auf „Buchung vom …“ öffnet die Buchung im Journal:

- Eine festgeschriebene **Rechnung** nennt unter **Angaben** bei **Im Journal** ihre Buchungen.
- Ein gebuchter **Beleg** nennt hinter „Im Journal:“ seine Buchung und die der [Vorsteuerfreigabe](umsatzsteuer-vorsteuer.md#vorsteuer-kz-66) bzw. der [Zahlung zum Beleg](buchhaltung-buchungssaetze-belege.md#zahlung-zum-beleg).
- Eine **Zuordnung** im Bankabgleich nennt ihre Buchung unter **Zugeordnet**.
- Ein **übernommener Beleg** im Archiv nennt bei **Im Journal** die Buchungen, die mit `beleg` auf ihn [verweisen](belegimport.md#paketformat).

Gegenbuchungen, etwa nach der Aufhebung einer Zuordnung oder dem Storno eines Belegs, stehen daneben als „Gegenbuchung vom …“. Eine Bankzahlung führt von der Rechnung und vom gebuchten Beleg unter **Zahlungen** auf ihren Umsatz, dort steht ihre Buchung.

## Woher Buchungen kommen

Gebucht wird über:

- Rechnungen, Belege, Bank, Kasse, Anlagen, Pauschalen, Ausbuchungen und Lohnabrechnungen,
- [manuelle Buchungen](buchhaltung-manuell.md),
- in einer GmbH oder UG zusätzlich die [Eröffnung](gmbh-abschluss-eroeffnung.md#saldenvortrag-und-eröffnung-gmbh-und-ug) und [Ausschüttungen](gmbh-abschluss-ausschuettung.md#gewinnausschüttung-gmbh-und-ug).

Was Haben bei jedem Vorgang bucht, steht unter [Buchungssätze](buchhaltung-buchungssaetze.md).

## Namen der Bankkonten

Hat ein Konto aus **Bank** ein eigenes [Sachkonto](bank-konto-einstellungen.md#sachkonto), ein Verrechnungskonto oder die [Kreditkartenabrechnung](bank-kreditkarte.md), steht sein Name hinter der Bezeichnung, etwa „1201 Bank (Rücklage)“.

- Das gilt in Buchungen, Saldenliste, Kontenblatt, bei der manuellen Buchung und in der Schnellsuche, nach dem Umbenennen auch an alten Buchungen.
- Die Bank 1200 bzw. 1800, CSV und DATEV-Export bleiben ohne Namen.
- Ein [ausgeschlossenes Konto](bank-konto-entfernen.md#fremdes-konto-ausschließen) behält seinen Namen, wenn aufgehobene Buchungen von ihm im Journal stehen.
