---
title: "Lohn abrechnen, festschreiben und stornieren"
description: >-
  Den Monat abrechnen, Entwurf prüfen, festschreiben und stornieren, mit Entgeltabrechnung als PDF und
  Lohnkonto je Jahr.
---

# Monat abrechnen

Schon vor dem Abrechnen steht bei [Stufe A und B](lohn.md#was-haben-abrechnet), was voraussichtlich brutto und netto herauskommt.

1. Monat und Jahr rechts im Kopf wählen (‹ und › blättern nach Monaten).
2. Den **Zahltag** eintragen.
3. **Monat abrechnen** klicken.

Für jeden Mitarbeiter der Stufen A und B, der im ganzen Monat beschäftigt ist und noch keine Abrechnung hat, entsteht ein Entwurf. Ein geänderter Zahltag gilt auch für die bearbeitbaren Entwürfe des Monats.

Frühere Entwürfe sozialversicherungspflichtig Beschäftigter und festgeschriebene Abrechnungen behalten ihren Zahltag. Wer sich nicht rechnen lässt, bekommt keinen Entwurf; der Grund steht an seinem Namen:

| Grund | Bedeutung |
| --- | --- |
| nicht hinterlegt | Für das Jahr fehlen die Werte für Minijobs oder der Programmablaufplan, ohne dass das BMF eine Übergangsregel erlassen hat |
| nicht unterstützt | Ein Fall, den Haben [nicht unterstützt](lohn.md#was-haben-abrechnet), etwa ein Teilmonat |
| ungültig | Eine Angabe passt nicht, etwa ein Minijob über der Verdienstgrenze des jeweiligen Jahres oder ein Monat außerhalb der Beschäftigung |

Im Entwurf kannst du für diesen Monat ein anderes Entgelt eintragen und **Neu berechnen**. Mit [Dienstwagen](lohn-dienstwagen.md) ist das Entgelt der Barlohn; den Sachbezug rechnet Haben hinzu.

## Prüfen und festschreiben

Der Entwurf zeigt Brutto, Steuern, den Anteil zur Sozialversicherung, Netto, Auszahlung und was der Arbeitgeber zusätzlich trägt; mit [Dienstwagen](lohn-dienstwagen.md) steht der Sachbezug zwischen Netto und Auszahlung als Abzug. **Entwurf ansehen (PDF)** zeigt die Entgeltabrechnung mit dem Vermerk „Entwurf“ im Kopf und groß und schräg über jeder Seite, wie bei [Rechnungsentwürfen](rechnungen-entwurf.md#entwurf-als-pdf).

Ändern sich danach die Stammdaten, rechnest du den Entwurf neu; ein Entwurf lässt sich nach einer Rückfrage auch löschen.

**Festschreiben** (mit einer Rückfrage im Dialog) setzt das PDF, speichert es mit der Abrechnung und sperrt beides. Haben lehnt das Festschreiben ab,

- solange Anschrift oder Steuer-ID fehlen, im Minijob zusätzlich Versicherungsnummer, Personengruppe oder Beitragsgruppen,
- wenn die Stammdaten seit dem Entwurf geändert sind;
- wenn die Rechnung jetzt ein anderes Ergebnis ergäbe, etwa weil sich das Bundesland in den Firmendaten geändert hat (Kirchensteuersatz, Pflegeversicherung in Sachsen) oder Haben nach einem Update anders rechnet.

Im letzten Fall rechnest du den Entwurf neu.

Mit dem Festschreiben bucht Haben die Abrechnung ins Journal (siehe [Buchung](lohn-buchung.md#buchung)). Lässt sie sich nicht buchen, etwa weil das Jahr abgeschlossen ist, bleibt sie ein Entwurf.

Festgeschriebene Abrechnungen sind wie Rechnungen und Buchungen in der Datenbank gesperrt und versiegelt; jede Änderung an Stammdaten, Lohnlauf und Abrechnung steht im Änderungsprotokoll (siehe [GoBD](buchhaltung-unveraenderbar.md)).

## Storno und Korrektur

Eine festgeschriebene Abrechnung der Stufe A oder B korrigierst du mit **Stornieren**. Haben

- hält das Storno mit Tag und Grund in einer eigenen, versiegelten Zeile fest und lässt die Abrechnung selbst unverändert,
- bucht gegen,
- legt einen neuen Entwurf für denselben Monat an, wenn sich der Lohn mit den aktuellen Stammdaten berechnen lässt. Der neue Entwurf verweist auf die stornierte Abrechnung; gebucht wird er erst, wenn du ihn festschreibst.

## Entgeltabrechnung

Das PDF ist die Abrechnung in Textform nach § 108 Abs. 1 GewO und als Bescheinigung nach § 108 Abs. 3 Satz 1 GewO gekennzeichnet (§ 1 Abs. 4 EntgBV). Es enthält die Angaben aus § 1 der Entgeltbescheinigungsverordnung:

- Arbeitgeber, Beschäftigter mit Anschrift und Geburtsdatum, Versicherungsnummer, Beginn und im letzten Monat Ende der Beschäftigung, Abrechnungszeitraum mit Steuer- und SV-Tagen;
- Steuerklasse, Kinderfreibeträge, Kirchensteuermerkmal und Steuer-ID; Beitragsgruppenschlüssel, Einzugsstelle, Kennziffer der Pflegeversicherung;
- jeden Bezug mit Art und Wirkung auf Steuer-, SV- und Gesamtbrutto, die Bruttoentgelte, die gesetzlichen Abzüge, Netto und Auszahlungsbetrag;
- mit [Dienstwagen](lohn-dienstwagen.md) den Sachbezug als Bezug und, weil er nicht ausgezahlt wird, als Abzug zwischen Netto und Auszahlungsbetrag (§ 1 Abs. 2 Nr. 6 und 7 EntgBV);
- zur Information, was der Arbeitgeber zusätzlich trägt.

Rechnet Haben die Lohnsteuer eines Jahres [vorläufig](lohn.md#was-haben-abrechnet), steht das als Vermerk im PDF.

Das Kirchensteuermerkmal darf der Beschäftigte schwärzen (§ 2 Abs. 2 EntgBV).

Die Datei heißt `Entgeltabrechnung-<Jahr>-<Monat>-<Nachname>-<Vorname>-<Firma>.pdf`, mit dem heutigen Namen aus den Firmendaten; ein Entwurf endet auf `-Entwurf.pdf`, ohne die Firma.

## Lohnkonto

Für jeden Mitarbeiter und jedes Jahr führt Haben das Lohnkonto (§ 41 Abs. 1 EStG) aus den festgeschriebenen Abrechnungen, als **PDF** oder **CSV** in der Mitarbeiterliste und auf der Seite des Mitarbeiters. Es enthält die Angaben nach § 4 LStDV:

- Name, Geburtstag, Wohnung;
- die Besteuerungsmerkmale, je Abrechnung, so ist eine Änderung im Jahr zu sehen;
- je Lohnzahlung Tag, Zeitraum, Arbeitslohn, Lohnsteuer, Soli, Kirchensteuer, pauschal besteuerte Bezüge mit Pauschsteuer und die Beiträge zur Sozialversicherung;
- den Sachbezug für den [Dienstwagen](lohn-dienstwagen.md) als „davon“ neben dem Bruttoarbeitslohn (§ 4 Abs. 2 Nr. 3 LStDV); der Rest ist Barlohn. PDF und CSV vermerken dazu, dass er laufend je Lohnzahlungszeitraum und ohne Nutzungsentgelt erfasst ist. Einen Abgabeort nennt das Lohnkonto nicht.

Die Spalte der Arbeitgeberbeiträge enthält Anteile und Umlagen, die Pauschsteuer steht nur in ihrer eigenen Spalte. Ein Storno steht mit negativen Beträgen am Tag des Stornos.

Die Datei heißt `Lohnkonto-<Jahr>-<Nachname>-<Vorname>-<Firma>.pdf` bzw. `.csv`, mit dem heutigen Namen aus den Firmendaten.

Aufbewahren musst du das Lohnkonto bis zum Ablauf des sechsten Kalenderjahres nach der letzten Lohnzahlung (§ 41 Abs. 1 Satz 9 EStG); das PDF nennt das Datum.
