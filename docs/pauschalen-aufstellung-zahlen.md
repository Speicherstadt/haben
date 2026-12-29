---
title: "Jahresaufstellung: Datum, Spalten, Sonderfälle"
description: >-
  Nach welchem Datum die Zeilen stehen, was die Spalten bedeuten, wie § 13b zählt und wann Zeilen mit 0 €
  erscheinen.
---

# Zahlen und Spalten der Aufstellung

## Nach welchem Datum

Die Zeilen stehen am **wirksamen Zahlungsdatum nach § 11 Abs. 2 EStG**, nicht am Buchungsdatum. Dafür nutzt das Blatt dieselben Ereignisse wie die Anlage EÜR:

- Ein Beleg auf Ziel zählt im Jahr seiner Zahlung.
- Eine Teilzahlung trägt je Ereignis ihren anteiligen Betrag; die Spalten teilen sich kumulativ im Verhältnis der gebuchten Anteile.
- Eine Verrechnung zählt am Tag der Aufrechnung.
- Ein Zahlungsstorno steht mit umgekehrtem Vorzeichen am Tag der Gegenbuchung.

Ausnahme sind direkt gebuchte Zeilen ohne offenen Posten (privat bezahlt, Kasse, manuell, Import): Sie stehen an ihrem Buchungstag. Ein privat bezahlter Beleg mit abweichendem **Bezahlt am** steht an diesem Zahltag.

### Ohne Zahlung, Raten, Nachlass

Ein Beleg ohne Zahlung steht ohne Datum im Block „Ohne Zahlung“ und zählt in keine Summe; das Blatt erscheint auch dann, wenn das Jahr nur solche Belege oder nur eine Pauschale hat. Ein Belegstorno (offener Posten null) zählt gar nicht.

Zahlt jemand denselben Beleg in Raten über mehrere Kalenderjahre, führt jedes Jahresblatt den Stand des vorigen fort.

Die Blätter ergeben zusammen in jeder Spalte den Beleg, und jede Rate steht mit dem Betrag darin, mit dem sie in der Anlage EÜR zählt.

Ein [Nachlass eines Dritten](bank-skonto.md#nachlass-eines-dritten) steht als eigene Zeile mit negativem Betrag und ohne Umsatzsteuer am Tag der Ausbuchung: Er mindert den Aufwand, die Umsatzsteuer des Belegs bleibt.

## Spalten

Die Spalten je Zeile sind **Zahlungsdatum**, **ID**, **Buchung**, **Betr. netto**, **USt betr.**, **Betr. brutto**, **Privat brutto** und **Gesamt**.

- **USt betr.** ist die Umsatzsteuer auf den betrieblichen Anteil, nicht der abziehbare Teil.
- **Betr. brutto** ist Netto plus USt.
- **Privat brutto** ist die Entnahme brutto.
- **Gesamt** ist beides zusammen.

Der **USt-Hinweis** unter der Jahresübersicht sagt, was die Spalte „USt betr.“ zeigt: die Umsatzsteuer auf den betrieblichen Anteil. Ob sie abziehbar ist, richtet sich nach § 15 UStG.

Bei einem Mischbeleg zeigt „USt betr.“ nur die Umsatzsteuer der Arbeitszimmer-Position, auch wenn die Vorsteuer der Buchung die des ganzen Belegs ist.

Bei einer Abrechnung über einen Zeitraum zeigt die Zeile auf dem Blatt den gebuchten Saldo mit seinem privaten Anteil, nicht die Aufstellung der Kosten; Netto und USt sind dann die des betrieblichen Anteils am Saldo.

## Zeile zur Anlage EÜR

Unter der Jahresübersicht steht **In Anlage EÜR, Kennzahl E6003101, berücksichtigte tatsächliche Aufwendungen: … €**.

Sie nennt die Zeile E6003101 der Anlage EÜR desselben Laufs (ohne Vorsteuerabzug brutto, § 9b Abs. 1 EStG). Ohne EÜR-Figur gilt die Summe von `betrieblich` der Zeilen des Jahres.

Für 2023 trägt E6003101 außerdem die verbleibende Tagespauschale, weil es dafür kein eigenes Feld gab; die Zeile folgt dieser Faltung und der Abgleich-Hinweis nennt sie.

Ist zusätzlich die Jahrespauschale gebucht, steht sie als eigener Block daneben.

Mit datierten Zeilen nennen Kontenzeile und Zeile zur Anlage EÜR dann E6005102, „als nicht abziehbar ausgewiesene tatsächliche Aufwendungen“; die verbleibende Tagespauschale 2023 steht bei der Pauschale in E6003101 und nicht in dieser Zeile.

Ein Anteil, der als Miete gebucht ist, steht in der Zeile der Miete und deshalb nicht auf dem Blatt.

Der Hinweis dazu („Ein Anteil, der als Miete für Geschäftsräume gebucht ist, steht in der Zeile E6003201 …“) steht nur dann darauf, wenn die Anlage EÜR des Jahres in der Figur `miete` (Zeile E6003201) einen von 0 abweichenden Betrag hat.

## § 13b und Erwerb aus der EU

Bei § 13b UStG und innergemeinschaftlichem Erwerb zählt in E6003101 auch ohne Vorsteuerabzug nur das Netto. Die Steuer steht auf dem Blatt in „USt betr.“.

In der Anlage EÜR zählt sie erst, wenn du sie ans Finanzamt zahlst, und dann bei der gezahlten Umsatzsteuer ([Belege aus dem Ausland](belege-ausland.md#voranmeldung-und-eür), [Anleitung zur Anlage EÜR 2026, Zeilen 58 und 59](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Einkommensteuer/2026-09-01-anlage-EUER-2026.pdf?__blob=publicationFile&v=3#page=20)).

## Zeilen mit 0 € und Hinweise

Trägt eine Buchungszeile einen Betrag, der zu keiner Position des Belegs eindeutig gehört, nennt das Blatt die Zeile in einem Hinweis.

Das sind zwei Positionen mit demselben Betrag ohne Satz im Steuerschlüssel, oder die nicht abziehbare Vorsteuer bei teilweisem Vorsteuerabzug (§ 15 Abs. 4 UStG). Bei § 13b UStG und innergemeinschaftlichem Erwerb gibt es diese Hinweise nicht.

- **Mehrdeutige Zeile:** Netto und USt stehen mit 0,00 €, der gebuchte Betrag unter „Betr. brutto“.
- **Nicht abziehbare Vorsteuer:** Alle Spalten stehen mit 0,00 €, weil der Betrag zusätzlich gebucht ist und sonst in „Betr. brutto“ und „Gesamt“ doppelt zählte. Er steht allein in der Zeile zur Anlage EÜR und wird im Hinweis genannt.
- **Privatanteil:** Auch er steht in diesen Hinweiszeilen mit 0,00 €; die Summe privat des Blattes kann deshalb zu niedrig sein, wenn solche Zeilen eine Entnahme tragen.

## Belege aus dem Altbestand

Ein Beleg aus dem Altbestand (vor [#1975](https://github.com/Speicherstadt/haben/issues/1975) gebucht, ohne gespeicherte Positionen) zählt mit Kategorie, Privatanteil und Beträgen des Belegs; das Blatt nimmt dieselben Werte wie das Journal.

Eine eigenständige Position `privatentnahme` ohne Verweis auf eine Arbeitszimmer-Position (etwa eine privat gekaufte Sache auf demselben Beleg) steht nicht unter „Privat brutto“: Sie gehört zu keiner Aufwandszeile des Arbeitszimmers und bucht nur auf SKR03 1800, SKR04 2100.

Nicht auf dem Blatt erscheint ein Altbestandsbeleg

- mit 100 % Privatanteil: Das Journal bucht ihn ganz auf SKR03 1800, SKR04 2100 und nichts auf das Arbeitszimmerkonto,
- dessen betrieblicher Anteil auf 0 Cent rundet (etwa 1 Cent netto zu 0 % bei 50 % Privatanteil). Das Journal bucht dann nur die Entnahme auf 1800/2100.

    Das Blatt führt seine Zeilen aber nach dem Arbeitszimmerkonto und hat für diesen Beleg keine.
