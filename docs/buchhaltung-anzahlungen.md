---
title: "Anzahlungen vor Leistung bei GmbH und UG"
description: >-
  Wie Haben Anzahlungen bei GmbH und UG bucht: Verbindlichkeit bis zur Leistung, Erlös mit der Schlussleistung,
  offene Posten und Ausnahmen.
---

# Anzahlungen vor Leistung

Bei GmbH und UG erzeugt eine neu festgeschriebene reine Anzahlungsanforderung vor Leistung keine Journalbuchung. Erst die Zahlung wird gebucht, der Erlös erst mit der Schlussleistung.

## So läuft es

1. **Anforderung:** festschreiben, noch keine Buchung.
2. **Zahlung:** Der Nettoanteil steht auf **1710 in SKR03** beziehungsweise **3250 in SKR04**, „Erhaltene Anzahlungen auf Bestellungen“.
3. **Schlussleistung:** Die erste tatsächlich erbrachte löst die Anzahlungsverbindlichkeit auf und realisiert den vollen Nettoerlös im Leistungszeitraum.

1710 bzw. 3250 laufen ohne Umsatzsteuerautomatik (AM), die Umsatzsteuer wird getrennt geführt. Schritt 3 gilt bei Ist ebenso wie bei Soll und auch bei einem Schlussrest von null.

Beispiel: 357 € Zahlung im Dezember für 300 € netto Anzahlung und 1.000 € netto Gesamtleistung im Januar ergeben 300 € erhaltene Anzahlungen im Dezember und 1.000 € Erlös im Januar.

## Schlussrechnung stornieren oder ersetzen

Ein bloßes Schlussrechnungsstorno nimmt die Leistung nicht zurück. Ein eindeutig zugeordneter, betragsgleicher Ersatz erzeugt keinen weiteren Erlös. Belegbezug, Zahlungsübernahme und Grenzen des Ersatzes stehen unter [Abschlags- und Schlussrechnung](rechnungen-abschlaege.md#schlussrechnung-ersetzen).

## Offene Posten

Die offenen Posten trennen im neuen Verfahren:

- **Unbilanzierte Anzahlungsanforderungen:** vor Leistung angefordert, aber noch nicht bezahlt; sie zählen nicht zum bilanzierten Forderungssaldo.
- **Bilanzierte Forderungen:** bereits realisierte, noch offene Ansprüche. Zwischen Papierstorno und Ersatz bleibt der Schlussrest als **Ersatzrechnung offen** enthalten.
- **Erstattungen aus Anzahlungen:** Rückzahlungsansprüche aus bezahlten Anforderungen vor Leistung, getrennt von den Forderungen.

Der [Abgleich](buchhaltung-abgleich.md#anzahlungsbestände) vergleicht Forderungen und erhaltene Nettoanzahlungen derselben neuen Belegketten mit den datierten Nebenbüchern.

Die Restlaufzeiten zum 31. Dezember verwenden denselben Stichtagsstand. Unbilanzierte Anforderungen bleiben draußen, ein fortbestehender Schlussrest und seine damalige Fälligkeit bleiben enthalten. Erst später datierte Zahlungen oder Ersatzbelege ändern den früheren Stand nicht.

## Wofür das neue Verfahren gilt

Das neue Bilanzverfahren gilt bei GmbH und UG für neue Anforderungen, ihre Folgebelege und [geeignete normale Rechnungen](rechnungen-abschlaege.md#vorauszahlung-auf-normale-rechnungen).

- **Bestehendes bleibt:** Festgeschriebene Belege, Buchungen, Siegel und abgeschlossene Jahre werden nicht umgerechnet; ihre Korrekturen behalten das bisherige Verfahren.
- **Einzelunternehmen:** Die EÜR bleibt zahlungsbezogen.
- **Fremdwährung:** Es gelten die [Grenzen bei Rechnungen](rechnungen-ausland.md#rechnungen-in-fremdwährung).

## Ausbuchen und Skonto

Eine noch unbilanzierte Anzahlungsanforderung lässt sich vor der Schlussleistung nicht als Forderungsausfall ausbuchen. Storniere dafür die Anforderung; ein Preisnachlass gehört in die Schlussrechnung. Skonto zusammen mit einer tatsächlichen Zahlung bleibt möglich ([bestätigte Grenze in #750](https://github.com/Speicherstadt/haben/issues/750#issuecomment-6850907108)).

## Steuerzeitpunkt und Buchungen

Steuerzeitpunkt und Leistungsjahr nach einem Verfahrenswechsel folgen weiterhin [§ 13 Abs. 1 Nr. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13.html) und dem unter [Rechnungen](rechnungen-abschlaege.md#wann-die-umsatzsteuer-entsteht) beschriebenen Ablauf.

- **Konten:** Haben verwendet die vorhandenen Konten für nicht fällige und fällige Umsatzsteuer; die Umbuchungen tragen ihre Bemessungsgrundlage.
- **Spätere Zuordnung:** Wird eine frühere Zahlung erst später zugeordnet oder eine Zuordnung aufgehoben, entstehen ergänzende Differenzbuchungen zu den betroffenen Tagen.

    Bestehende Buchungen bleiben erhalten.
- **Kassenbuch und Zahlungsnebenbücher** erhalten keine zweite Geldbewegung für die Erlösrealisierung.
- **[DATEV-Export](exporte-datev.md#datev-export-für-die-steuerberatung):** Er übernimmt die Kontenbewegungen und hebt die Steuerautomatik auf, damit die separat gebuchte Steuer nicht nochmals berechnet wird.

## Grundlagen

Kontierung und Ablauf folgen der [Maintainerentscheidung zu #750](https://github.com/Speicherstadt/haben/issues/750#issuecomment-6837873675). Grundlage für die Erlösrealisierung sind [§ 252 Abs. 1 Nr. 4 und 5 HGB](https://www.gesetze-im-internet.de/hgb/__252.html), der Bilanzausweis steht in [§ 266 Abs. 3 C.3 HGB](https://www.gesetze-im-internet.de/hgb/__266.html).
