---
title: "Jahresaufstellung: Belegverzeichnis"
description: >-
  Wie das Blatt Kennungen an Belege vergibt und welche Referenz und welchen Kurztext jeder Eintrag im
  Verzeichnis trägt.
---

# Belegverzeichnis

Das Belegverzeichnis der [Jahresaufstellung](pauschalen-aufstellung.md) nennt zu jeder Zeile den Beleg.

## Kennungen

Kennungen `A` bis `Z`, dann `AA`, `AB` … vergibt es je **Quelldokument** in der Reihenfolge des ersten Auftretens auf dem Blatt.

Alle Belege derselben Quelldatei (gleicher `sha256`) tragen dieselbe Kennung, unabhängig von Rolle, Periode, Kostenart und Rechnungsnummer; eine Buchung ohne Beleg hat ihre eigene.

Einträge ohne Datum sortiert es nach ihrer Referenz, der Block „Ohne Zahlung“ behält dagegen die Eingabereihenfolge. Zahlungsdatum und Kennung stehen in eigenen Spalten, damit sie nicht aneinanderkleben.

## Referenz und Kurztext

Die **Referenz** ist die erste vorhandene dieser Angaben:

1. der vollständige Dateiname (`documents.filename`),
2. die Rechnungsnummer,
3. „Beleg vom {Belegdatum}“ (aus dem Belegdatum, sonst dem wirksamen Datum der ersten Zeile).

Fehlen alle drei, steht „Beleg ohne Datum“.

Der Kurztext ist „Lieferant · Rolle“ (bei einer Vorlage der Vorlagenname, bei einem gewöhnlichen Beleg die Positionsbeschreibung, bei einem Abrechnungsbeleg der Buchungstext). Fehlt einer der beiden Teile, steht nur der vorhandene, fehlen beide, „–“.

Die Fläche je Beleg kommt aus der Entnahme; hat ein Beleg zwei Räume, bleibt sie leer und wird im Kopf als „ohne Fläche“ gezählt.

## Mehrere Belege aus einer Datei

Ein zusammengelegter Eintrag zeigt die aussagekräftigste verfügbare Dokumentreferenz: den ersten Dateinamen der Datei in der Reihenfolge ihres Auftretens auf dem Blatt, sonst die erste Rechnungsnummer, sonst die Referenz der ersten Zeile („Beleg vom …“) ([#3600](https://github.com/Speicherstadt/haben/issues/3600)).

Der **Kurztext** nennt die Gruppen und Rollen der Belege einer Datei ([#3745](https://github.com/Speicherstadt/haben/issues/3745)):

- **Ohne Vorlage** führt Haben mehrere unterschiedliche Gruppenbezeichnungen jeweils einmal auf. Bei nur einer bleibt es beim Buchungstext des Belegs. Bei mehreren Gutschriften oder Nachzahlungen steht dort etwa „Gutschriften für Frischwasser und Abwasser“ oder „Nachzahlungen für Frischwasser und Abwasser“.
- **Mit Vorlage** geht der Vorlagenname den Gruppen dieses Belegs vor. Enthält die Datei nur Abschläge aus Vorlagen, bleibt es beim ersten Namen.
- **Bei mehreren Rollen** verbindet Haben die erste und zweite mit „einschließlich“, jede weitere mit „sowie“. Dabei fasst es die Zeiträume zusammen, etwa „Abschlag Wasser 2025/26 und 2026/27 einschließlich Gutschriften für Frischwasser und Abwasser“.

Haben erkennt Vorauszahlung, Abschlag und Miete am Vorlagennamen, Gutschrift und Nachzahlung am Anfang des Buchungstexts.
