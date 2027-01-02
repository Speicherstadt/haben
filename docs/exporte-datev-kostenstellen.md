---
title: "DATEV-Stapel: Umlage und Kostenstellen"
description: >-
  Warum der Stapel bei Umlagen und einseitigen Kostenstellen zusätzliche Sätze gegen das Verrechnungskonto
  enthält, mit Beispielen.
---

# Kostenstellen im Buchungsstapel

Ein DATEV-Buchungssatz kann eine Kostenstelle nicht für jede Seite einzeln führen. Deshalb bildet Haben manche Buchungen mit mehreren Sätzen gegen das Verrechnungskonto (SKR03 1590, SKR04 1370) ab.

> [!IMPORTANT]
> Stimm diese Abbildungen vor der ersten Übergabe mit deiner Steuerberatung ab.

## Umlage des Sammelpostens

Eine [Umlage](buchhaltung-sphaeren.md#kosten-des-sammelpostens-umlegen) bucht im Journal nur zwischen Kostenstellen um, das Aufwandskonto bleibt dasselbe. Ein DATEV-Buchungssatz hat aber nur ein Feld für KOST1 ([Buchungsstapel](https://developer.datev.de/de/file-formats/details/datev-format/format-description/booking-batch), Feld 37) und kann nicht zugleich den Sammelposten entlasten und eine Sphäre belasten.

Im Stapel stehen deshalb je umgelegter Aufwandszeile mindestens zwei Sätze gegen das Verrechnungskonto: einer für den Sammelposten und einer je Zielkostenstelle.

Beispiel im SKR03: 200 € vom Sammelposten `9`, davon 70 % auf Kostenstelle `1` und 30 % auf `3`:

| Soll | Haben | Betrag | KOST1 |
| --- | --- | --- | --- |
| 1590 | 4900 | 200 € | 9 |
| 4900 | 1590 | 140 € | 1 |
| 4900 | 1590 | 60 € | 3 |

Das Verrechnungskonto ist danach wieder ausgeglichen, und der Aufwand auf 4900 bleibt insgesamt gleich.

## Kostenstelle nur auf einer Seite

KOST1 und KOST2 eines Satzes gelten für Konto und Gegenkonto ([Buchungsstapel](https://developer.datev.de/de/file-formats/details/datev-format/format-description/booking-batch), Felder 37 und 38). Gegen Forderung, Verbindlichkeit, Bank oder Steuer stört das nicht, denn je Kostenstelle zählen nur Aufwand und Ertrag.

Träfe aber ein Aufwands- oder Ertragskonto mit Kostenstelle auf eines ohne, stünde auch dessen Betrag bei ihr. Der Stapel macht daraus zwei Sätze gegen das Verrechnungskonto. Die Kategorie **Hardware** zählt dabei als Aufwand. Das kommt vor bei

- einer Korrektur, die Erlös von einer Kostenstelle auf keine umhängt oder eine nachträgt,
- einer Rechnung oder einem Beleg mit einer Minusposition,
- einer Schlussrechnung, deren Anzahlung einen anderen Steuersatz hat.

Eine [manuelle Buchung](buchhaltung-manuell.md) teilt der Stapel auch, wenn Soll und Haben auf anderen Konten verschiedene Kostenstellen tragen oder du einen Betrag auf demselben Konto umhängst.

Beispiel im SKR03 bei Soll-Versteuerung: Eine Korrektur nimmt 1.000 € zu 19 % bei `PV` zurück und stellt 900 € ohne Kostenstelle ein:

| Soll | Haben | Betrag | KOST1 |
| --- | --- | --- | --- |
| 8400 | 1590 | 900 € | PV |
| 1590 | 8400 | 900 € | |
| 8400 | 1400 | 100 € | PV |
| 1776 | 1400 | 19 € | |
