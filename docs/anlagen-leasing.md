---
title: "Gemietete und geleaste Fahrzeuge privat"
description: >-
  Die Listenpreismethode gilt auch für gemietete und geleaste Fahrzeuge. So erfasst und buchst du die private
  Nutzung in Haben.
---

# Gemietete und geleaste Fahrzeuge

Die Listenpreismethode gilt auch für ein Fahrzeug, das du mietest oder least und zu mehr als 50 % betrieblich fährst (BMF-Schreiben vom 18.11.2009, BStBl I S. 1326, Rz. 1). Es steht nicht im Anlagenverzeichnis.

## So erfasst du es

Im Einzelunternehmen und in der GbR erfasst du es unter **Anlagen › Gemietete und geleaste Fahrzeuge › Fahrzeug erfassen**:

| Feld | Bedeutung |
|---|---|
| Leasing ab | Erster Tag der Nutzung, auch bei Miete. Danach richtet sich der Vorschlag für den Satz: Bei Leasing zählt der Beginn, nicht die Erstzulassung (BMF-Schreiben vom 05.11.2021, BStBl I S. 2205, Rdnr. 21). |
| Leasing bis | Leer, solange du es nutzt; wie die anderen Tage bis zum 31.12.2100 |
| In Haben ab | Leer, wenn Haben ab **Leasing ab** rechnen soll. Lief das Leasing schon vor deinem ersten Jahr in Haben oder hast du die Privatnutzung bisher selbst als [freie Buchung](buchhaltung-manuell.md) gebucht: der Monatserste, ab dem Haben rechnet. Ohne das Feld verlangt Haben beim Buchen erst die Jahre davor, und von Hand Gebuchtes zählt doppelt. Der Satz bleibt nach **Leasing ab**. |
| Bruttolistenpreis, Antrieb, Satz je Monat | Wie beim [Firmenwagen](anlagen-firmenwagen.md#private-nutzung-von-firmenwagen). Bei Miete und Leasing nennt der Hinweis am Satz nur die Bedingung für Plug-in-Hybride. |
| Umsatzsteuer auf die Privatnutzung | An, wenn du die Vorsteuer aus Raten und laufenden Kosten voll ziehst (UStAE 15.23 Abs. 7 Satz 4). Teilst du sie nach der Nutzung auf, fällt keine Umsatzsteuer an: dann aus (Satz 3). Als Kleinunternehmer gilt die Wahl für Monate mit [Regelbesteuerung](einrichtung-kleinunternehmer.md#wechsel-zur-regelbesteuerung). |

## So wird gerechnet und gebucht

- **Rechnung:** Entnahme, Umsatzsteuer, Kz 81, EÜR und [BWA](bwa-abschreibungen.md#abschreibungen) wie beim [Firmenwagen](anlagen-firmenwagen.md). Der erste und der letzte Monat zählen voll.
- **Als Kleinunternehmer** rechnet Haben ohne Umsatzsteuer: Ohne Vorsteuer aus den Raten ist die Privatnutzung nicht steuerbar (UStAE 3.4 Abs. 2 Satz 1). Anders als beim gekauften Firmenwagen trägst du nichts in Kz 48 ein.
- **Buchung:** unter **Anlagen** mit **AfA und Privatnutzung … buchen**, ohne offene AfA mit **Privatnutzung … buchen**. Gebucht wird je Monat zum Monatsende wie beim Firmenwagen.

## Nach der ersten Buchung

Listenpreis, Antrieb, Satz, Umsatzsteuer, Beginn und **In Haben ab** stehen dann fest. **Leasing bis** lässt sich nur noch in ein Jahr legen, das nicht gebucht ist. Löschen geht nur ohne Buchung.

## Raten und laufende Kosten

Du buchst sie weiter als Beleg (etwa „Kfz: Leasing“), ohne Privatanteil: Die Privatnutzung steckt schon in der Entnahme.

Teilst du die Vorsteuer auf, trägst du an diesen Belegen den betrieblichen Anteil unter **Abziehbare Vorsteuer in %** ein ([Anteiliger Vorsteuerabzug](belege-buchen.md#anteiliger-vorsteuerabzug)).

Im [Jahresexport](exporte-jahresarchiv.md#jahresexport) liegt `anlagen/fahrzeuge.csv`.

## Batterieabschlag

Den [Batterieabschlag](anlagen-firmenwagen.md#batterieabschlag) rechnet Haben nur für Fahrzeuge im Anlagenverzeichnis. Für Miete und Leasing gelten dieselben Voraussetzungen, wobei statt der Anschaffung der Vertragsbeginn zählt (BMF-Schreiben vom 05.11.2021, Rdnr. 7, 11 und 21).

Klär die Entnahme dann mit deiner Steuerberatung. `anlagen/anlagenverzeichnis.csv` im Jahresexport nennt ihn nicht, nur die geminderte Entnahme.

## Fahrräder

Ein gemietetes oder geleastes Fahrrad gehört nicht hierher: Hier rechnet Haben eine Entnahme wie beim Firmenwagen, die es beim [Fahrrad](anlagen-fahrrad.md) nicht gibt.
