---
title: "Lohnsteuer-Anmeldung per ELSTER"
description: >-
  Anmeldungszeitraum, Kennzahlen, Berichtigung, nicht unterstützte Fälle, Abgabe ohne Hersteller-ID und
  Zahlung der Lohnsteuer.
---

# Lohnsteuer-Anmeldung

Für Zahltage im Jahr 2025 kannst du die Lohnsteuer-Anmeldung in Haben nicht senden. Nachgeholte Abrechnungen mit diesen Zahltagen erzeugen keinen Eintrag in der [Fristenliste](fristen.md) für die Anmeldung.

Die einbehaltene Lohnsteuer meldest du dem Finanzamt bis zum 10. nach Ablauf jedes Anmeldungszeitraums an und zahlst sie (§ 41a Abs. 1 EStG).

Unter **Personal › Lohn › Lohnsteuer-Anmeldung** rechnet Haben die Anmeldung aus den festgeschriebenen Abrechnungen, prüft und sendet sie wie unter [Abgabe an ELSTER](elster-direkt.md#direkt-aus-haben); danach ist die [Frist](fristen.md) erledigt.

## Anmeldungszeitraum

Der Zeitraum richtet sich nach der Lohnsteuer des Vorjahres (§ 41a Abs. 2 EStG):

| Lohnsteuer des Vorjahres | Anmeldungszeitraum |
| --- | --- |
| höchstens 1.080 € | Kalenderjahr |
| mehr als 1.080 €, höchstens 5.000 € | Kalendervierteljahr |
| mehr als 5.000 € | Kalendermonat |

Die Pauschsteuer im Minijob zählt dabei nicht mit; sie geht an die Minijob-Zentrale.

- **Vorschlag:** Haben schlägt den Zeitraum vor und nennt den Grund.

    Bestand der Betrieb nicht das ganze Vorjahr, rechnet es die Lohnsteuer auf ein Jahr um (§ 41a Abs. 2 Satz 3 und 4 EStG); ohne Grundlage gilt der Kalendermonat (§ 41a Abs. 2 Satz 1 EStG).
- **Beginn des Betriebs:** die erste Buchung in Haben. Beginnen deine Buchungen mit einer [Eröffnungsbuchung](gmbh-abschluss-eroeffnung.md#saldenvortrag-und-eröffnung-gmbh-und-ug), bestand er schon vorher. Eine stornierte Eröffnung und die Eröffnungsbilanz beim [Wechsel von der EÜR zur Bilanz](einrichtung-rechtsform.md#gewinnermittlung-eür-oder-bilanz) zählen nicht.

    Das Gründungsdatum zählt hier auch nicht, denn das Gesetz stellt auf die Betriebsstätte ab, nicht auf das Unternehmen (§ 41a Abs. 2 Satz 3 und 4 EStG).
- **Festlegen:** Maßgeblich ist, was das Finanzamt festlegt: Unter **Anmeldungszeitraum** stellst du ihn je Jahr ein. Passt eine schon gesendete Anmeldung nicht zum neuen Zeitraum, lehnt Haben die Änderung ab.

## Was in die Anmeldung geht

Haben ordnet jede festgeschriebene, nicht stornierte Abrechnung nach ihrem **Zahltag** dem Anmeldungszeitraum zu, denn angemeldet wird die bei der Lohnzahlung einbehaltene Lohnsteuer (§ 41a Abs. 1 Satz 1, § 38 Abs. 3 EStG).

Getrennt wird nach dem Jahr, in dem der Abrechnungsmonat endet (§ 38a Abs. 1 Satz 2 EStG): Bei monatlicher Anmeldung steht der Dezemberlohn 2025 mit Zahltag am 5. Januar 2026 in der Januar-Anmeldung 2026 in der Spalte „Vorjahr“.

| Kz | Inhalt |
| --- | --- |
| 42 | Lohnsteuer, aufgeteilt nach Vorjahr und laufendem Jahr (Folgejahr bleibt leer) |
| 48 | Verbleiben, hier gleich Kz 42 |
| 49 | Solidaritätszuschlag, aufgeteilt wie Kz 42 |
| 61 | Evangelische Kirchensteuer (Merkmale ev, lt, rf) |
| 62 | Römisch-katholische Kirchensteuer |
| 63 | Alt-katholische Kirchensteuer |
| 83 | Gesamtbetrag |
| 86 | Zahl der Arbeitnehmer: jeder Mitarbeiter mit einer Abrechnung im Zeitraum einmal, auch Minijobber |

Die **Pauschsteuer von 2 % im Minijob** gehört nicht in die Lohnsteuer-Anmeldung: Sie geht mit den Beiträgen an die Minijob-Zentrale (§ 40a Abs. 6 EStG).

Der Minijobber zählt aber als Arbeitnehmer (Kz 86); laut Vordruck gehören die an die Knappschaft-Bahn-See gemeldeten geringfügig Beschäftigten dazu. Hat ein Zeitraum nur Minijobber, ist die Anmeldung eine mit 0 € und der Zahl der Arbeitnehmer.

Die Lohnsteuer-Anmeldung 2027 braucht ERiC ab Version 45; mit einem älteren lehnt Haben sie mit einem Hinweis ab.

## Berichtigung

Nach der ersten Echtübermittlung geht jede weitere als **berichtigte Anmeldung** (Kz 10) mit allen Werten des Zeitraums.

- Haben vergleicht die zuletzt gesendeten Kennzahlen mit den aktuellen Abrechnungen: Nach einem [Storno](lohn-abrechnung.md#storno-und-korrektur) weichen sie ab, die Frist ist wieder offen, und die Seite bietet die Berichtigung an.
- Schreibst du die neue Abrechnung mit denselben Werten fest, gibt es nichts zu berichtigen.
- Gesendete Anmeldungen bleiben in der Datenbank unverändert (nur anhängen) und stehen im Änderungsprotokoll.

## Nicht unterstützt

Haben meldet diese Fälle als Fehler, statt falsch anzumelden:

- Lohn des Vorjahres mit Zahltag später als drei Wochen nach Jahresende und Lohn des Folgejahres, der im Voraus gezahlt ist: Beides ist ein sonstiger Bezug (R 39b.2 Abs. 2 Satz 2 Nr. 8 LStR), Lohn anderer Jahre ebenso.
- Alt-katholische Kirchensteuer in Bremen, Mecklenburg-Vorpommern, Sachsen, Sachsen-Anhalt und Thüringen: Dort sieht die Anmeldung Kz 63 nicht vor.
- Pauschale Lohnsteuer (Kz 41, 44), pauschale Kirchensteuer (Kz 47), der Förderbetrag zur betrieblichen Altersversorgung (Kz 45, 90) und die Kürzung für Handelsschiffe (Kz 33): Solche Bezüge rechnet Haben nicht ab.
- Echt senden vor Ablauf des Zeitraums.

Die Steuernummer ist die aus den Firmendaten; meldet das Finanzamt die Lohnsteuer unter einer eigenen Steuernummer der Betriebsstätte an, gibst du in Mein ELSTER ab.

## Ohne Hersteller-ID: Mein ELSTER

Ohne eigene Hersteller-ID zeigt die Seite eine **Ausfüllliste**: jedes Feld mit Bezeichnung, Kennzahl und dem Wert so, wie du ihn in Mein ELSTER eintippst, aus denselben Daten, die Haben senden würde.

1. In Mein ELSTER das Formular Lohnsteuer-Anmeldung des Jahres öffnen.
2. Den Zeitraum wählen und die Werte eintragen.
3. Prüfen und dort senden.

Haben erfährt davon nichts; die Frist bleibt offen (siehe [Abgabe an ELSTER](elster-mein-elster.md#über-mein-elster)).

## Zahlen

Die Lohnsteuer zahlst du mit Soli und Kirchensteuer in einer Summe, den Gesamtbetrag Kz 83.

Im [Bankabgleich](bank-direkt-buchen.md) ordnest du die Zahlung als „Lohnsteuer-Anmeldung (Zahlung oder Erstattung)“ zu; eine Lastschrift des Finanzamts über genau den Gesamtbetrag einer übermittelten Anmeldung schlägt Haben so vor.
