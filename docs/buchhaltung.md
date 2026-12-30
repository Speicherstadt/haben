---
title: "Buchhaltung in Haben: so wird gebucht"
description: >-
  Wie Haben bucht: doppelte Buchführung im Hintergrund, Konten nach SKR03 und SKR04, unveränderbar nach GoBD.
  Alle Themen im Überblick.
---

# Buchhaltung in Haben

Haben bucht im Hintergrund selbst, sobald etwas passiert. Diese Seiten sind für dich, wenn du deine Buchungen nachvollziehen willst, und für Steuerberatungen.

## So gehst du vor

1. **Kontenrahmen prüfen:** SKR03 oder SKR04 in den Firmendaten, abgestimmt mit der Steuerberatung ([Kontenrahmen](buchhaltung-kontenrahmen.md)).
2. **Versteuerung festlegen:** [Ist oder Soll](buchhaltung-versteuerung.md), vor der ersten Rechnung.
3. **Arbeiten:** Rechnungen, Belege und Bank buchen. Was dabei entsteht, steht unter [Buchungssätze](buchhaltung-buchungssaetze.md).
4. **Kontrollieren:** unter [Buchungen](buchhaltung-buchungen.md) und [Konten](buchhaltung-konten.md) nachsehen.
5. **Unveränderbarkeit prüfen:** [Änderungsprotokoll prüfen](buchhaltung-siegel.md#so-prüfst-du) und den [Abgleich](buchhaltung-abgleich.md) ansehen.

## Grundsätze

- **Beträge in Cent.** Alle Geldbeträge sind ganze Cent, Steuersätze Basispunkte (1900 = 19 %). Es gibt keine Gleitkommarechnung mit Geld. Rechnungen runden die Steuer je Steuersatz auf die Summe der Positionen, nicht je Position.
- **Doppelte Buchführung im Hintergrund.** Jede Buchung im Journal hat mindestens zwei Zeilen, je Zeile Konto, Soll oder Haben und Steuerschlüssel.

    Reine Meldebuchungen können nur eine Zeile ohne Betrag mit Steuerschlüssel und Bemessungsgrundlage enthalten.
- **Aus dem Journal.** Haben rechnet die Voranmeldung und die EÜR aus dem Journal ([Wie die Kennzahlen entstehen](umsatzsteuer-kennzahlen.md#wie-die-kennzahlen-entstehen)). Ein [Abgleich](buchhaltung-abgleich.md) prüft das Journal gegen gespeicherte Daten wie Rechnungen, gesendete Anmeldungen und Kontoauszüge.
- **Festschreibung ab Entstehung.** Eine Buchung wird im selben Schritt angelegt und festgeschrieben, in dem der Vorgang passiert. Soll muss gleich Haben sein; eine nicht festgeschriebene Buchung lehnt die Datenbank ab.
- **Korrektur nur per Gegenbuchung.** Festgeschriebene Buchungen, Rechnungen, Belege und gesendete Voranmeldungen lassen sich nicht ändern oder löschen. Eine Rechnung wird storniert oder korrigiert, eine Zahlungszuordnung per Gegenzeile und Gegenbuchung aufgehoben, eine Voranmeldung berichtigt.
- **Ein Kontenrahmen je Buchung.** Jede Buchung speichert den Kontenrahmen, mit dem sie entstanden ist, und das ist immer der aus den Firmendaten.

    Ein Wechsel in den Einstellungen gilt nur für künftige Buchungen. Er ist nur möglich, solange es im laufenden Jahr noch keine Buchung gibt, bei GmbH und UG nur vor der ersten Buchung überhaupt.

## Wobei brauchst du Hilfe?

<div class="grid cards" markdown>

- :material-shield-check-outline: **[Unveränderbarkeit](buchhaltung-unveraenderbar.md)**

    Was gesperrt ist, Änderungsprotokoll.

- :material-file-certificate-outline: **[Hash-Kette und Siegel](buchhaltung-siegel.md)**

    Prüfen, Befunde, Prüfwert.

- :material-chart-box-outline: **[Abgleich](buchhaltung-abgleich.md)**

    Was Haben gegen das Journal prüft.

- :material-bank-outline: **[Konten und Saldenliste](buchhaltung-konten.md)**

    Kacheln, Kontenblatt, CSV.

- :material-book-edit-outline: **[Manuell buchen](buchhaltung-manuell.md)**

    Umbuchen, Sachentnahme, Storno.

- :material-account-cash-outline: **[Kostenstellen](buchhaltung-kostenstellen.md)**

    Kosten je Fahrzeug oder Projekt.

</div>

Außerdem: [Kontenrahmen](buchhaltung-kontenrahmen.md), [Aufwandskonten](buchhaltung-aufwandskonten.md), [Eigene Konten](buchhaltung-eigene-konten.md), [Steuerschlüssel](buchhaltung-steuerschluessel.md), [Buchungen](buchhaltung-buchungen.md), [Anzahlungen](buchhaltung-anzahlungen.md), [Sphären](buchhaltung-sphaeren.md), [Mehrere Betriebe](buchhaltung-betriebe.md), [Verfahrensdokumentation](verfahrensdokumentation.md).

Eröffnung, Jahresabschluss, Hinterlegung, Körperschaft- und Gewerbesteuer, Gewinnausschüttung und E-Bilanz für GmbH und UG stehen unter [Abschluss für GmbH und UG](gmbh-abschluss.md).

## Was Haben nicht bucht

- **Gebäude.**
- **Wege zwischen Wohnung und Betriebsstätte** mit einem Fahrzeug im Betriebsvermögen. Mit dem Privatfahrzeug gibt es die [Entfernungspauschale](pauschalen-wege.md#wege-zwischen-wohnung-und-betriebsstätte).
- **Sachentnahmen** nur als [freie Buchung](buchhaltung-manuell.md#sachentnahme), nicht als Kleinunternehmer.
- **Dreiecksgeschäfte, Konsignationslager und innergemeinschaftliches Verbringen.**
- **Einfuhrumsatzsteuer** nur aus dem Bescheid des Zolls als Beleg ([Belege](belege-einfuhr.md)).
- **Innergemeinschaftliche Lieferungen und Erwerbe** nur mit den Grenzen unter [Rechnungen](rechnungen-grenzen.md#grenzen-bei-rechnungen) und [Belege aus dem Ausland](belege-ausland.md#grenzen).
- **§ 13b als Leistungsempfänger** nur für sonstige Leistungen ausländischer Unternehmer.
- **Lohn** nur aus der [Lohnabrechnung](lohn-buchung.md#buchung), mit deren Grenzen (als Sachbezug nur der [Dienstwagen](lohn-dienstwagen.md), kein Zuschuss zur privaten Krankenversicherung, keine Beiträge zur Berufsgenossenschaft).
- **Fremdwährung** nur für Belege und Rechnungen (siehe [Belege](belege-fremdwaehrung.md) und [Rechnungen](rechnungen-ausland.md#rechnungen-in-fremdwährung)), nicht für Bank- und Verrechnungskonten.
- **Abschluss im Einzelunternehmen:** keine Abschlussbuchungen und Saldenvorträge zum Jahreswechsel (außer für übernommene offene Posten).
- **Abschluss in GmbH und UG:** Haben trägt die Salden [vor](gmbh-abschluss-eroeffnung.md#saldenvortrag-und-eröffnung-gmbh-und-ug), einzelne Abschlussbuchungen lassen sich [manuell](buchhaltung-manuell.md) erfassen.

> [!NOTE]
> Haben ersetzt keine Steuerberatung. Arbeitet die Steuerberatung mit den Daten weiter, bekommt sie das Journal aus dem Jahresexport; die Kontenzuordnung sollte einmal mit ihr abgestimmt werden.
