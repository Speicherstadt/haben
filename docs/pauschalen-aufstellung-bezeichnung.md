---
title: "Jahresaufstellung: Bezeichnung der Zeilen"
description: >-
  Woher die Zeilen ihren Namen bekommen und wann Haben sie als Strom, Frischwasser oder Abwasser
  bezeichnet.
---

# Bezeichnung der Zeilen

Die **Bezeichnung** einer Zeile kommt aus der ersten nicht-leeren Beschreibung der Arbeitszimmer-Positionen der Gruppe; fehlt sie, aus dem Namen des Dauerbelegs, sonst aus dem Lieferanten, zuletzt aus „Aufwendungen für das häusliche Arbeitszimmer“.

Die Beschreibung beschriftet die Gruppe je Satz und Kostenstelle; die Gruppen entstehen aus Satz und Kostenstelle, nicht aus der Beschreibung. Feld und Platzhalter stehen unter [Dauerbelege › Platzhalter](belege-dauerbelege.md#platzhalter).

## Abrechnungen über gemischte Kosten

Bei einem Abrechnungsbeleg über gemischte Kostenarten (Betriebskosten und Heizung) richtet sich die Bezeichnung nicht nach einer einzelnen Kostenposition, deren Reihenfolge aus der Auslesung stammt. Die Buchung trägt den Saldo und heißt nach seiner Richtung:

- bei negativem Saldo „Gutschrift Betriebskosten und Heizung“,
- bei positivem Saldo „Nachzahlung Betriebskosten und Heizung“.

Fehlt der Saldo, entscheidet das Vorzeichen des Betrags; bei 0 bleibt die erste Positionsbeschreibung stehen.

## Wasser

Enthält jede nicht-leere Kostenbeschreibung `wasser`, hat Wasser Vorrang vor Strom. Kommt `wasser` ausschließlich in `abwasser` vor, heißt der Buchungstext „Gutschrift Abwasser“ oder „Nachzahlung Abwasser“, etwa bei „Abwasser Grundpreis“. Sonst lautet die Kostenart „Frischwasser“, etwa bei „Wasser/Abwasser“ oder „Wasser Grundpreis“.

## Strom

Strom ist es, wenn jede **nicht-leere** Beschreibung ein Wort der Strom-Liste nennt: `strom`, `arbeitspreis`, `grundpreis`, `messstellenbetrieb`, `zählerwechsel`, `netzentgelt`, `leistungspreis`, `kwh`.

Außerdem darf weder eine Beschreibung noch der Dateiname oder Lieferant des Belegs ein anderes Versorgungsgut oder einen anderen Brennstoff nennen. Dann heißt es „Gutschrift Strom“ oder „Nachzahlung Strom“.

Ein „Strom“ im Dateinamen schließt nicht aus; geprüft werden `filename` und `supplierName` nur gegen die Ausschlussliste.

Die Ausschlussliste ist abschließend: `gas`, `wasser`, `heizöl`, `heizung`, `fernwärme`, `nahwärme`, `heizkosten`, `dampf`, `pellets`, `holz`, `kohle`, `briketts`; `abwasser` deckt `wasser` ab. „Arbeitspreis Gas“ und „Arbeitspreis Pellets“ bleiben deshalb gemischte Abrechnungen.

Koks, Hackschnitzel oder Erdöl stehen nicht auf der Liste; sie gelten nur dann als Strom, wenn jede Beschreibung zusätzlich ein Wort aus `STROM_WORTE` enthält, sonst bleibt es bei „Betriebskosten und Heizung“.

Die Suche erkennt auch Wortteile und ignoriert Groß- und Kleinschreibung. Steht auf einem Wasserbeleg als einzige Position „Grundpreis“ und enthalten weder Dateiname noch Lieferant ein Wort der Ausschlussliste, ordnet Haben ihn dem Strom zu.

## Je Steuersatz

Je Satz gilt bei einer einzelnen Art die erste nicht-leere Beschreibung seiner Posten, etwa „Gutschrift Frischwasser“ (7 %) und „Gutschrift Abwasser“ (0 %). Ein Posten, der nur „Wasser“ heißt, trägt den Art-Text „Frischwasser“.

Eine Beschreibung, die die Art nicht selbst nennt („Grundpreis“ oder „Arbeitspreis“ bei Strom), tritt hinter den Art-Text zurück. Fehlt eine solche Beschreibung, bleibt der Art-Text.

Ohne Richtung (Saldo 0) gilt keine Ein-Art-Benennung: Dann bleibt es bei der ersten nicht-leeren Positionsbeschreibung des Belegs ([#3577](https://github.com/Speicherstadt/haben/issues/3577), [#3616](https://github.com/Speicherstadt/haben/issues/3616), [#3668](https://github.com/Speicherstadt/haben/issues/3668), [#3725](https://github.com/Speicherstadt/haben/issues/3725)).
