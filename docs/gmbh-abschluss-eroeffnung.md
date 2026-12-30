---
title: "Saldenvortrag und Eröffnung bei GmbH und UG"
description: >-
  Wie Haben Bestandskonten über den Jahreswechsel vorträgt und du die Bestände aus der alten Buchhaltung mit
  einer Eröffnungsbuchung übernimmst.
---

# Saldenvortrag und Eröffnung (GmbH und UG)

Wo diese Seite 1. Januar und 31.12. nennt, gelten bei einem abweichenden [Wirtschaftsjahr](einrichtung-rechtsform.md#wirtschaftsjahr) dessen erster und letzter Tag. Ausnahme: Verlustvorträge stehen immer zum 31.12., zum Schluss des Veranlagungszeitraums (§ 10d Abs. 4 EStG, § 10a GewStG).

## Saldenvortrag

Eine GmbH oder UG bilanziert: Ihre Bestandskonten laufen über den Jahreswechsel weiter. Haben trägt deshalb in der Saldenliste, im Kontenblatt und in den Kacheln der Seite **Konten** zum 1. Januar vor:

- **Bestandskonten** (Anlagen, Bank, Kasse, Forderungen, Verbindlichkeiten, Steuern, Eigenkapital, Gesellschafter) mit ihrem Saldo aus allen Vorjahren.
- **Erfolgskonten** (Erlöse und Aufwand) beginnen bei null. Ihr Ergebnis aus den Vorjahren steht als Gewinnvortrag (Saldo im Haben) bzw. Verlustvortrag vor Verwendung (im Soll) im Eigenkapital, bis eine Buchung es verwendet, etwa für eine Ausschüttung.

| Konto | SKR03 | SKR04 |
| --- | --- | --- |
| Gewinnvortrag vor Verwendung | 0860 | 2970 |
| Verlustvortrag vor Verwendung | 0868 | 2978 |

Die Summe aller Vorträge ist null wie im Journal. Bestandskonten sind nach DATEV im SKR04 die Klassen 0 bis 3, im SKR03 die Klassen 0, 1 und 7 sowie 3970 bis 3989.

Die Klasse 9 trägt ebenfalls vor, ebenso Debitoren und Kreditoren (10000 bis 99999) aus einem [Belegimport](belegimport.md#zahlungen-journal-und-eür).

- **Berechnet, nicht gebucht:** Bucht jemand nachträglich ins Vorjahr (eine Rechnung vom 31.12., eine Abschlussbuchung), stimmt der Vortrag sofort wieder.
- **Kontenrahmen:** Vorgetragen wird im Kontenrahmen der Firmendaten; bei GmbH und UG ist er deshalb ab der ersten Buchung fest. Im Einzelunternehmen mit EÜR beginnt jedes Jahr bei null.
- **DATEV:** Den DATEV-Export betrifft der Vortrag nicht; den Saldenvortrag in DATEV übernimmt die Steuerberatung aus dem Vorjahr.

## Eröffnungsbuchung

Beginnt die Buchhaltung der GmbH nicht in Haben, übernimmst du die Bestände der bisherigen Buchhaltung mit **Buchung erfassen › Eröffnungsbuchung**.

Sie steht am 1. Januar des ersten Jahres in Haben und bucht nur Bestandskonten, dazu den Kontostand der Bank und 9000 Saldenvorträge, zum Beispiel:

| | SKR03 | SKR04 |
| --- | --- | --- |
| Bank an Saldenvorträge | 1200 an 9000 | 1800 an 9000 |
| Saldenvorträge an Gezeichnetes Kapital, Gewinnvortrag, Gesellschafter, [Darlehen](bank-darlehen.md) | 9000 an 0800, 0860, 0730, 0640 | 9000 an 2900, 2970, 3510, 3160 |

> [!IMPORTANT]
> Gibt es vor dem 1. Januar schon Buchungen in Haben, lehnt Haben eine Eröffnung ab; die Salden trägt es dann selbst vor. Eine stornierte [Buchung mit vertipptem Jahr](umsatzsteuer-abgeben.md#buchung-mit-vertipptem-jahr) zählt nicht.
>
> Umgekehrt lässt sich nach einer Eröffnung nichts mehr davor buchen, auch kein rückdatierter Beleg, sonst zählten die übernommenen Salden doppelt.

### Was du dazu übernimmst

- **Offene Rechnungen und Belege** übernimmst du einzeln über den [Umzug](umzug-offene-posten.md#schritt-3-offene-posten-übernehmen) (Forderung bzw. Verbindlichkeit an 9000).
- **Anlagen** über das [Anlagenverzeichnis](anlagen-uebernehmen.md), die Kasse über das Kassenbuch.
- **Bankbestände aus sevDesk:** Den im Umzug bestätigten [Anfangsbestand der Bankkonten](sevdesk-zahlungen.md#anfangsbestand-der-bankkonten) schlägt Haben unter dem Formular der Eröffnungsbuchung vor.

Sind alle Bestände übernommen, ist 9000 ausgeglichen.

### Eröffnung aus dem DATEV-Stapel

Liegt der Buchungsstapel der bisherigen Buchhaltung im Archiv, schlägt Haben auf derselben Seite die ganze Eröffnung aus der Schlussbilanz des letzten Stapeljahres vor und bucht sie nach deiner Bestätigung ([Eröffnung aus dem DATEV-Stapel](umzug-gmbh.md#eröffnung-aus-dem-datev-stapel-gmbh-und-ug)).

Danach lehnt Haben eine weitere Eröffnung von Hand ab.
