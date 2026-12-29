---
title: "Jahresaufstellung des Arbeitszimmers"
description: >-
  Das PDF für die Steuerberatung: wo du es abrufst, was auf den Seiten steht und wie die Abzugsmethode darauf
  genannt ist.
---

# Jahresaufstellung für den Steuerberater

In der [Jahreserklärung](jahreserklaerung-euer.md) steht an der Anlage EÜR der Abruf **Jahresaufstellung des Arbeitszimmers (PDF)**. Die Datei heißt `Jahresaufstellung-Arbeitszimmer-<Jahr>-<Firma>.pdf`, mit dem heutigen Namen aus den Firmendaten.

Der Abruf erscheint, sobald das Jahr Aufwendungen (bezahlt oder ohne Zahlung) oder eine Pauschale auf dem Arbeitszimmer hat ([#2934](https://github.com/Speicherstadt/haben/issues/2934)).

## Aufbau mit datierten Zeilen

Mit datierten Zeilen im Jahr kommt das Blatt als kompakte 3-Seiten-Form. **Seite 1** trägt:

- unter der Überschrift **Steuerpflichtiger** (Firmenname) und **Anschrift des Betriebs** (aus `company.strasse`, `company.plz`, `company.ort`, leere Teile entfallen),
- die Kopfzeile mit Zeitraum, Quelldokumenten, Buchungsvorgängen und Buchungspositionen,
- den betrieblichen Anteil netto mit Fläche und Flächenanteil,
- die gewählte Abzugsmethode, Konto und Kennzahl der Anlage EÜR,
- die Jahresübersicht nach Kostenart, die Zeile zur Anlage EÜR, den USt-Hinweis,
- das Belegverzeichnis und den Umfang der Aufstellung.

Danach folgen je eine Seite für Januar bis Juni und Juli bis Dezember mit den Zeilen je Monat, Monatssummen und der „Summe Halbjahr“. Reicht Seite 1 nicht, läuft das Verzeichnis auf die nächste Seite und die Halbjahre rücken nach.

## Ohne datierte Zeilen

Ein Jahr nur mit Pauschale oder nur mit Belegen ohne Zahlung hat keine datierten Zeilen. Dann fehlen:

- die beiden Halbjahresseiten,
- der Block „Betrieblicher Anteil netto“, die Jahresübersicht, die Zeile zur Anlage EÜR und der USt-Hinweis.

Die Kontenzeile lautet nur „Anlage EÜR E6003101“ ohne Kontonummer. Bei reiner Pauschale fehlt auch das Belegverzeichnis.

## Ohne Zahlung

Belege ohne Zahlung stehen am Ende in einer eigenen Tabelle „Ohne Zahlung“, erste Spalte „–“.

Das Blatt rechnet nichts nach: Die Jahrespauschale steht erst dann auf dem Blatt, wenn sie gebucht ist, und wird nie zu den tatsächlichen Kosten addiert.

## Kopfzeile und Jahresübersicht

Die **Kopfzeile** nennt den Zeitraum und drei Zahlen: „Januar bis Dezember 2026 · {n} Quelldokumente · {n} Buchungsvorgänge · {n} Buchungspositionen“.

- **Quelldokument:** die Quelldatei. Belege mit demselben `sha256` in `documents` zählen zusammen, unabhängig von Rolle, Periode, Kostenart und Rechnungsnummer. Die Spalte `documents.sha256` ist `notNull`, einen Fallback auf den Dateinamen gibt es nicht.
- **Buchungsvorgang:** ein Beleg (je Monatsausprägung eines Dauerbelegs einer, ein gewöhnlicher Beleg einer).
- **Buchungsposition:** eine Zeile auf dem Blatt.

Die **Jahresübersicht** sortiert sachlich nach Kostenart: Miete, Betriebskosten und Heizung, Gutschrift Betriebskosten und Heizung, Nachzahlung Betriebskosten und Heizung, Strom (Abschlag, Nachzahlung, Gutschrift), Wasser (Frischwasser, Gutschrift Frischwasser, Abwasser, Gutschrift Abwasser), danach die übrigen alphabetisch. Die Summenzeile bleibt unten.

## Abzugsmethode und Sätze

Die Abzugsmethode nennt das Blatt ausdrücklich.

- **Tatsächliche Aufwendungen:** „Tatsächliche Aufwendungen gemäß § 4 Abs. 5 Satz 1 Nr. 6b EStG. Die Jahrespauschale wird nicht in Anspruch genommen.“
- **Jahrespauschale:** „Jahrespauschale nach § 4 Abs. 5 Satz 1 Nr. 6b EStG; tatsächliche Aufwendungen werden nicht angesetzt.“
- **Beides gebucht:** Stattdessen steht der Trenn-Satz „Jahrespauschale und tatsächliche Kosten stehen anstelle voneinander …“ über den Blöcken. Sonst steht dort kein Satz, denn die Pauschale wird erst gezeigt, wenn sie gebucht ist.

Für Jahre vor 2023 sagt ein Hinweis, dass es die Jahrespauschale erst ab 2023 gibt und das Blatt nur die tatsächlichen Aufwendungen zeigt.

Der Umfang der Aufstellung zitiert das Gesetz: Aufwendungen für das häusliche Arbeitszimmer sind nach § 4 Abs. 7 EStG „einzeln und getrennt von den sonstigen Betriebsausgaben aufzuzeichnen“. Den Block „Ohne Zahlung“ nennt er nur, wenn es Belege ohne Zahlung gibt.

Den Abschluss bildet der Satz „Der Nachweis der räumlichen und persönlichen Voraussetzungen für den Betriebsausgabenabzug erfolgt gesondert.“

## Mehr zum Blatt

[Zahlen und Spalten](pauschalen-aufstellung-zahlen.md), [Belegverzeichnis](pauschalen-aufstellung-belege.md), [Bezeichnung der Zeilen](pauschalen-aufstellung-bezeichnung.md).
