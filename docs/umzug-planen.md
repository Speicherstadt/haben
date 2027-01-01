---
title: "Wann umziehen: Zeitpunkt, Bank und Voraussetzungen"
description: >-
  Warum der Umzug zum Jahreswechsel am einfachsten ist, was beim Wechsel unter dem Jahr zu beachten ist und
  was vorher eingerichtet sein muss.
---

# Umzug planen

## Wann umziehen: am besten zum Jahreswechsel

Am einfachsten ist der Wechsel zum **1. Januar**. Das Jahr davor schließt du im alten Programm ab (EÜR und Voranmeldungen kommen dann vollständig aus einem System), und in Haben beginnt das neue Jahr ohne Altlasten:

- **Bank:** Ein neu verbundenes Konto ruft Haben ab dem 1. Januar des laufenden Jahres ab ([Bank](bank-abruf.md)). Verbindest du im Januar, beginnen die Umsätze genau am Jahresanfang, ohne Überschneidung mit dem alten Programm.
- **Offene Posten** übernimmst du zum 31. Dezember ([Schritt 3](umzug-offene-posten.md)), **Anlagen** mit dem Restbuchwert zum 1. Januar ([Anlagen](anlagen-uebernehmen.md#übernahme-aus-einer-anderen-buchhaltung), [CSV-Import](csv-import-anlagen.md#anlagen)).
- **Das alte Programm** brauchst du danach nur noch für den Abschluss des alten Jahres.

Ein Wechsel **unter dem Jahr** geht auch, ist aber aufwendiger: Die Monate vor dem Wechsel stehen im alten Programm, die danach in Haben, und für die EÜR musst du beides zusammenführen.

Beim Verbinden der Bank trägst du unter **Umsätze abrufen ab** den ersten Tag in Haben ein ([Bank](bank-verbinden.md)); Umsätze ab diesem Tag, die der Abruf nicht mehr liefert, importierst du als Datei ([Datei und Abruf mischen](bank-dubletten.md#datei-und-abruf-mischen)).

Umsätze bis zum [Stichtag](umzug-offene-posten.md#stichtag) gehören nicht in den Bankabgleich, weder per Abruf noch als Datei: Sie sind im alten Programm gebucht, und jede Zuordnung buchte sie in Haben noch einmal.

Verbinde die Bank deshalb erst nach dem Stichtag, denn ein Abruf kann nicht in der Zukunft beginnen. Die Kontoauszüge bis zum Stichtag legst du als PDF in [Schritt 4](umzug-exporte.md#schritt-4-exporte-ablegen) ab.

> [!CAUTION]
> Willst du Haben vorher ausprobieren, nimm dafür eine eigene Instanz und starte die echte Buchhaltung zum Jahreswechsel neu: Importierte Bankumsätze und Buchungen lassen sich nicht löschen.

## Voraussetzungen

- Firmendaten, Kontenrahmen und Versteuerungsart (Ist oder Soll) sind in Haben eingerichtet, wie im alten Programm ([Firmendaten](einrichtung-firmendaten.md), [Rechtsform](einrichtung-rechtsform.md), [Versteuerung](einrichtung-versteuerung.md)). Die Versteuerungsart bestimmt, wie offene Posten gebucht und wie die Umsatzsteuer im Abgleich gerechnet wird.
- Für einen Abruf über eine API braucht der Server HTTPS-Zugriff auf den Anbieter; welche Adresse, steht auf der Seite des Programms.
