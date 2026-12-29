---
title: "Angebot: Varianten, Zahlungsplan und Anhänge"
description: >-
  Optionale und alternative Positionen, laufende Leistungen, Artikelbilder, Zahlungsplan, PDF-Anhänge wie AGB und Angebote in Fremdwährung.
---

# Varianten, Zahlungsplan und Anhänge

Das kommt beim [Angebot](angebote.md) zu den Feldern der Rechnung hinzu.

## Angebote in Fremdwährung

Für Kunden im Ausland trägst du bei **Währung** den Code ein, z. B. `CHF`, und die Preise in dieser Währung, wie bei der [Rechnung in Fremdwährung](rechnungen-ausland.md#rechnungen-in-fremdwährung).

PDF, Vorschau und Auftragsbestätigung zeigen die Beträge in dieser Währung; der Lieferschein trägt keine Preise.

- Ein Angebot trägt **keinen Kurs**: Es wird nicht gebucht. Den Kurs nimmt die Rechnung daraus nach dem Monat der Leistung, wie jede Rechnung in Fremdwährung.
- **Zahlungsplan nur ohne deutsche Umsatzsteuer:** Aus jeder Zeile entsteht eine Abschlagsrechnung, und eine Anzahlung vor Leistung mit deutscher Umsatzsteuer gibt es in Fremdwährung nicht ([Abschläge in Fremdwährung](rechnungen-abschlaege.md#abschläge-in-fremdwährung)).

    Mit deutscher Steuer rechnest du über alles ab oder teilst die Leistung als Teilleistung ab.
- Bei **Ist-Versteuerung** geht ein Angebot in Fremdwährung nur ohne deutsche Umsatzsteuer, also an Unternehmen im Ausland. Mit deutscher Umsatzsteuer lehnt Haben es beim Festschreiben ab, mit demselben Grund wie die Rechnung daraus.
- Liste und Seite des Angebots zeigen den Betrag in seiner Währung; die Zeile über der Liste summiert je Währung, ohne Umrechnung.

## Optionale und alternative Positionen

Wie in Lexware Office bietest du Wahlmöglichkeiten an:

- **Optional** ist eine Zusatzleistung, die der Kunde dazu bestellen kann, etwa eine Schulung.
- Eine **Alternative** ist eine andere Variante der Position darüber, ihrer Hauptposition, etwa „Website mit Shop“ statt „Website“. Der Kunde nimmt genau eine Variante.

So legst du sie an:

- **Alternative hinzufügen** unter einer Position legt eine Alternative an; sie trägt die Nummer der Hauptposition mit Buchstaben, etwa 1a. Eingerückt und mit einer Linie davor steht sie unter ihrer Hauptposition. Sie wandert mit ihrer Hauptposition.

    Mehrere Alternativen tauschst du untereinander am Griff vor ihrer Nummer.
- **Optionale Position hinzufügen** daneben legt eine optionale Position an; ebenso **Optionale Position** am Pfeil von **Position hinzufügen**.
- Im Menü `⋯` der Position stellst du um: **Als optional anbieten** und zurück mit **Als feste Position anbieten**, auch bei einer Alternative.

    Folgen ihr weitere Alternativen, wählst du: Sie rückt als feste Position hinter die Hauptposition und deren Alternativen, oder sie bleibt an ihrer Stelle und die folgenden Alternativen gehören dann zu ihr.

    Mindestens eine Position muss zur Summe zählen.

Beide zählen nicht zur Angebotssumme, auch nicht für Gesamtrabatt und Zahlungsplan. Im PDF steht darüber „Optional“ bzw. „Alternative zu Pos. 1“ und unter dem Betrag „nicht in der Angebotssumme“.

Auf dem festgeschriebenen Angebot hältst du unter **Auswahl des Kunden** fest, was er nimmt: optionale Positionen per Haken, je Hauptposition eine Variante. Rechnung, Abschläge, Auftragsbestätigung und Lieferschein übernehmen nur die gewählten Positionen, ohne Auswahl die Hauptpositionen.

Überschrift und Zwischensumme einer Hauptposition gehen auf die gewählte Alternative über, ihre [Textzeile](rechnungen-gliederung.md#überschriften-textzeilen-zwischensummen-und-paketpreise) nicht: Gilt der Text für beide, trage ihn auch an der Alternative ein.

Sobald eine Rechnung zum Angebot festgeschrieben ist, ist die Auswahl fest; nach dem Storno dieser Rechnung lässt sie sich wieder ändern.

## Laufende Leistungen

Einmaliges und Wiederkehrendes stehen in einem Angebot, etwa eine Website und der monatliche Pflegevertrag. Wähle im Menü `⋯` der Position **Als laufende Leistung anbieten**.

- Laufende Positionen haben ihre eigene Summe, die wie die Angebotssumme positiv sein muss. Zur Angebotssumme zählen sie nicht, auch nicht für Gesamtrabatt und Zahlungsplan.
- Für alle gilt ein **Intervall**. **Mindestlaufzeit** und **Kündigungsfrist** sind freiwillig und stehen im PDF unter der laufenden Summe.
- Eine laufende Position hat keinen Positionsrabatt (trag den Preis abzüglich Rabatt ein) und ist weder optional noch Alternative. Laufende Leistungen gibt es nur in Euro.
- Auftragsbestätigung und Lieferschein enthalten nur die einmaligen Positionen.
- Ein Angebot kann auch nur laufende Leistungen haben: Dann gibt es keine Angebotssumme, Rechnung oder Auftragsbestätigung, nur die wiederkehrende Rechnung.

So rechnest du sie ab: [Angebot mit laufenden Leistungen](angebote-abrechnen.md#angebot-mit-laufenden-leistungen).

## Artikelbilder

Hat ein Artikel ein [Bild](rechnungen-artikel.md#artikelbild), kommt es beim Einfügen mit in die Position. Im Editor siehst du es klein an der Position, in Vorschau und PDF unter der Bezeichnung, höchstens 4 cm breit und 3 cm hoch, auch im Hochformat.

- **Bild ausblenden** im Menü `⋯` der Position nimmt es vom Angebot, **Bild einblenden** holt es zurück.
- Ein neues Bild am Artikel gilt für Positionen, die du danach einfügst. Entwürfe und festgeschriebene Angebote behalten ihres, auch wenn du das Bild am Artikel löschst.
- Rechnung, Auftragsbestätigung und Lieferschein aus dem Angebot zeigen keine Bilder.
- Ein [eigenes Layout](belegvorlagen-felder.md#felder) zeigt Bilder erst, wenn es das Feld `image` der Position setzt.
- Die sichtbaren Bilder eines Angebots sind zusammen höchstens 10 MB groß; sind es mehr, blende einige aus.

## Zahlungsplan

Bei größeren Aufträgen legst du im Abschnitt **Zahlungsplan** fest, in welchen Teilen abgerechnet wird, z. B.:

| Nr. | Bezeichnung | Anteil | Fällig bei |
| --- | --- | --- | --- |
| 1 | Anzahlung | 30 % | Auftragserteilung |
| 2 | Abschlag | 40 % | Lieferung |
| 3 | Schlussrechnung | Rest | Abnahme |

- Je Zahlung ein **Prozentsatz** des Angebotsbetrags oder ein **fester Betrag** im Preismodus des Angebots.
- Die letzte Zahlung ist immer der **Rest**; ihn rechnet die Schlussrechnung ab. Höchstens 12 Zahlungen.
- Die **Fälligkeit** ist Text, etwa „Lieferung“.
- **Vorlage übernehmen** setzt einen Plan aus den [Vorlagen](einrichtung-vorgaben.md#vorlagen-für-den-zahlungsplan) ein, ab Werk 30/40/30 und 50/50.
- Der Plan steht im Angebots-PDF unter den Summen; mit **Zahlungsplan auch in der Auftragsbestätigung** auch dort. Auf einer [Bestätigung über eine Teilmenge](auftragsbestaetigungen.md#positionen-und-teilmengen-bestätigen) fehlt er, wenn er feste Beträge hat.

Bei mehreren Steuersätzen teilt sich jede Zahlung anteilig auf: Bei 7.000 € zu 19 % und 3.000 € zu 7 % ergeben 30 % also 2.100 € und 900 €.

Ist das Angebot angenommen, rechnet die [Liquiditätsvorschau](liquiditaet-abschlaege.md#abschläge-aus-zahlungsplänen) mit den noch nicht festgeschriebenen Abschlägen.

## Anhänge

PDF-Dateien wie AGB, Widerrufsbelehrung oder eine Leistungsbeschreibung hängst du im Entwurf an, genau wie [an einer Rechnung](rechnungen-versenden.md#zusätzliche-anhänge), höchstens zehn je Angebot. Beim Versand wählst du, welche mitgehen.

- Was mit fast jedem Angebot mitgeht, hinterlegst du einmal als [Standardanhang](einrichtung-vorgaben.md#standardanhänge-für-angebote). Neue Angebote haben ihn dann schon; bestehende Entwürfe bekommen ihn nicht.
- Mit dem Festschreiben sind die Anhänge gesperrt.
- In die Rechnung aus dem Angebot gehen sie nicht über.
