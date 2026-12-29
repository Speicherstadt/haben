---
title: "Eigene Konten anlegen"
description: >-
  Eigene Ausgabe-, Erlös-, Zins- und Privatkonten in Haben anlegen: welche Nummern gehen, wo du sie wählst
  und was nach einem Wechsel gilt.
---

# Eigene Konten

Die Konten der Kategorien reichen nicht immer. Willst du Software, Fahrzeuge oder Umsatzarten in der Buchführung getrennt sehen, lege unter **Einstellungen › Eigene Konten** ein eigenes Konto an.

Etwa „4999 Software: Entwicklung“ oder „8410 Erlöse Workshops“. Für [Erlöse](#eigene-erlöskonten) sowie [Zinsen und Privat](#eigene-zins--und-privatkonten) gelten andere Elternkategorien und Nummern.

## Ausgabekonto anlegen

| Angabe | Bedeutung |
| --- | --- |
| Elternkategorie | Eine Ausgabekategorie. Das eigene Konto zählt für Umsatzsteuer, EÜR und Bilanz wie sie ([Ausnahmen](#nicht-als-elternkategorie)). |
| Kontonummer | Vier Ziffern in der Aufwandsklasse, im selben Bereich wie das Konto der Elternkategorie ([Regeln](#welche-nummern-gehen)). |
| Name | Bis 80 Zeichen; er lässt sich später ändern. |

### Nicht als Elternkategorie

Nicht zur Wahl stehen:

- Anlagen, Hardware und Einfuhrumsatzsteuer,
- Wareneinkauf, Bezugsnebenkosten, Zölle und Einfuhrabgaben, Fremdleistung,
- Kontoführung, Kfz-Steuer und nicht abziehbare Geschenke.

### Welche Nummern gehen

Die Nummer hat genau vier Ziffern in der Aufwandsklasse des Kontenrahmens (SKR03 4000 bis 4999, SKR04 6000 bis 6999), **im selben Bereich wie das Konto der Elternkategorie**.

Der Grund: Die Steuerberatung bekommt im DATEV-Export die eigene Nummer und legt sie nach dem Kontenrahmen aus.

Läge sie in einem anderen Bereich, zählte das Konto dort als andere Art Aufwand. Ein Konto mit der Elternkategorie Software im Bereich Personalaufwand lehnt Haben ab.

Haben lehnt außerdem eine Nummer ab, die es selbst belegt (Konten der Kategorien, Bank, Erlöse, Steuer, Lohn, Privat, Anlagen). Ebenso eine, auf die im Journal schon gebucht ist.

### Hinzurechnung der Gewerbesteuer

Eine Nummer, die Haben nur für die Hinzurechnung der Gewerbesteuer und die E-Bilanz kennt, geht unter einer Elternkategorie, wenn sie in Hinzurechnung, E-Bilanz und BWA genauso zählt wie deren Konto.

- **Beispiel:** SKR03 4810 bzw. SKR04 6498 „Mietleasing bewegliche Wirtschaftsgüter für technische Anlagen und Maschinen“ geht unter „Leasing für Geräte“.

    Nicht aber unter „Kfz: Leasing“, das in der BWA bei den Fahrzeugkosten steht.
- **[Unterkonten der Hinzurechnung](gmbh-abschluss-steuern.md#körperschaft--und-gewerbesteuer-gmbh-und-ug):** SKR03 4571 bzw. SKR04 6561 geht unter „Kfz: Leasing“, etwa ein Konto je Fahrzeug.

    Unter „Kfz: Laden, Tanken, Wartung“ lehnt Haben es ab.

### Ändern, archivieren, löschen

- **Ändern:** Nummer und Elternkategorie lassen sich nach dem Anlegen nicht mehr ändern. Bei einem Tippfehler das Konto löschen und neu anlegen.
- **Archivieren** nimmt das Konto aus der Auswahl; Belege, Dauerbelege, Rechnungen und Darlehen darauf behalten es.
- **Löschen** geht nur, solange kein Beleg, kein Dauerbeleg, keine Rechnungsposition, kein Darlehen, keine Bankzuordnung und keine Buchung darauf zeigt.

## Ausgabekonto wählen

- **Am Beleg** steht ein eigenes Konto in der Auswahl der Kategorie einer Position direkt unter seiner Kategorie. Wählst du die Kategorie selbst, gilt ihr Konto.
- **Am [Dauerbeleg](belege-dauerbelege.md)** wählst du es genauso an der Position; jeder Beleg zum Termin trägt es dann schon.
- **Im [Bankabgleich](bank-kategorie.md)** wählst du es im Feld **Eigenes Konto**, wenn du eine Ausgabe oder Einnahme ohne Beleg direkt auf eine Kategorie buchst.

Gebucht wird dann auf die Nummer des eigenen Kontos. Betrag, Steuer und Gegenbuchung bleiben wie bei der Kategorie.

In den Listen der Belege und Dauerbelege steht das Konto unter der Kategorie. In `belege.csv` des Jahresarchivs steht es in der Spalte **Eigenes Konto** (bei mehreren Kategorien oder einem Privatanteil je Position, mit „–“ ohne eigenes Konto).

### Storno und Wechsel des Kontenrahmens

Ein Storno bucht das eigene Konto zurück, **Neu erfassen** übernimmt es.

Ein eigenes Konto gilt nur im Kontenrahmen, in dem es angelegt ist. Nach einem Wechsel lässt sich ein Beleg ohnehin nicht mehr stornieren, und Haben schlägt das Konto auch nicht mehr vor.

Ein Dauerbeleg legt seine Belege danach nur mit der Kategorie an, bis du an der Position ein Konto des neuen Kontenrahmens wählst. Beim Öffnen weist Haben darauf hin, bis du gespeichert hast.

## Eigene Erlöskonten

Ein eigenes Erlöskonto teilt die Erlöse eines Steuersatzes auf, etwa Workshops und Beratung zu 19 %. In Voranmeldung, EÜR, BWA und Bilanz zählt es wie seine Elternkategorie.

### Welche Erlösnummern gehen

| Elternkategorie | SKR03 | SKR04 |
| --- | --- | --- |
| Erlöse 19 % USt | 8401 bis 8419, 8449, 8519 | 4401 bis 4419, 4449, 4569 |
| Erlöse 7 % USt | 8301 bis 8309, 8334 | 4301 bis 4309, 4334 |
| Steuerfreie Erlöse (§ 4 Nr. 8–29 UStG) | 8101 bis 8105, 8110, 8160, 8165, 8514 | 4101 bis 4105, 4110, 4160, 4165, 4564 |
| Erlöse als Kleinunternehmer (§ 19 UStG) | 8000 bis 8099, 8201 bis 8289, 8291 bis 8299, 8350 bis 8399, 8450 bis 8499, 8510, 8520 bis 8570 | 4000 bis 4099, 4201 bis 4289, 4291 bis 4299, 4350 bis 4399, 4450 bis 4499, 4510 bis 4560, 4570 |
| Sonstige betriebliche Erträge | 8605, 8615 bis 8624 | 4831, 4835 |

Andere Nummern lehnt Haben ab, weil DATEV sie anders auslegt.

Zu 19 %, 7 % und steuerfrei gehen nur Konten, an denen DATEV selbst die Steuer und die Kennzahl der Voranmeldung führt (DATEV-Kontenrahmen SKR03 und SKR04 für 2026, Art.-Nr. 11174 und 11175).

### Erlöskonto an der Rechnung wählen

Unter den Positionen **Erlöskonten** öffnen und je Position das Konto wählen; ohne Wahl gilt das Standardkonto. Zur Wahl stehen die Konten, die zu Steuerbehandlung und Steuersatz der Position passen.

Bei einer Anzahlung wählst du das Konto an den Positionen der Schlussrechnung. Konten unter „Sonstige betriebliche Erträge“ gibt es nur im Bankabgleich.

### Storno und Korrektur

- Ein Storno bucht auf dieselben Konten zurück.
- An einer Korrektur und an der Kopie einer Rechnung steht das Konto der ursprünglichen Position; ein archiviertes übernimmt die Kopie nicht.
- Nach einem Wechsel des Kontenrahmens bucht ein Storno auf das Standardkonto, auch das Aufheben einer direkten Buchung im Bankabgleich.
- Beim [Rechnungsaustausch](rechnungen-korrigieren.md#rechnung-für-dieselbe-leistung-austauschen) bleibt das Konto fest.

### Ohne eigenes Konto

Kein eigenes Konto gibt es für Nullsteuersatz, § 13b, Leistungen ins Drittland, Ausfuhr, innergemeinschaftliche Lieferung und Steuerbefreiungen mit Vorsteuerabzug.

Für sie führt DATEV die Kennzahl der Voranmeldung nur an einem bestimmten Konto; auf einer eigenen Nummer fehlte sie im Import der Steuerberatung.

Ebenso nicht: andere nicht steuerbare Umsätze und der [Verkauf aus dem Anlagevermögen](rechnungen-steuerhinweise.md#verkauf-aus-dem-anlagevermögen).

**Noch nicht möglich:** eigene Erlöskonten in Angeboten, Serienrechnungen, Bareinnahmen und über die REST-API.

## Eigene Zins- und Privatkonten

Damit trennst du etwa die Zinsen je Bank oder das Haushaltsgeld von den übrigen Entnahmen. In EÜR, BWA, Bilanz und Gewerbesteuer zählt das Konto wie seine Elternkategorie, bei den Entnahmen und Einlagen der Anlage EÜR auch.

### Zins- und Privatnummern

| Elternkategorie | SKR03 | SKR04 | Wo du es wählst |
| --- | --- | --- | --- |
| Zinsen für kurzfristige Verbindlichkeiten | 2100 bis 2101, 2118 | 7300 bis 7301, 7318 | [Darlehen](bank-darlehen.md) für den laufenden Betrieb mit Restlaufzeit bis 1 Jahr, Bank: Verzugszinsen an Lieferanten |
| Zinsen für langfristige Verbindlichkeiten | 2100 bis 2101, 2121 bis 2122 | 7300 bis 7301, 7321 bis 7322 | übrige Darlehen für den laufenden Betrieb, auch ohne Angabe der Restlaufzeit |
| Zinserträge | 2651 bis 2652, 2680 bis 2681 | 7101 bis 7102, 7110 bis 7114, 7120 bis 7128 | Bank: Zinserträge |
| Privatentnahmen | 1801 bis 1809 | 2101 bis 2129 | Bank: Privat, bei einem Ausgang |
| Privateinlagen | 1891 bis 1899 | 2181 bis 2199 | Bank: Privat, bei einem Eingang |

Die Nummern stammen aus dem DATEV-Kontenrahmen SKR03 und SKR04 für 2026 (Art.-Nr. 11174 und 11175). Andere lehnt Haben ab, weil DATEV sie anders auslegt.

### Grenzen

- **Eigene Privatkonten** gibt es nur im Einzelunternehmen. In der GbR trennt Haben Entnahmen und Einlagen [je Gesellschafter](gbr-kapitalkonten.md), GmbH und UG haben kein Privat.
- **Zinsen zur Finanzierung von Anlagevermögen** (2126 bzw. 7326) haben kein eigenes Konto. Sie stehen in einer eigenen Zeile der Anlage EÜR.

    Auf einer anderen Nummer landeten sie bei der Steuerberatung unter den übrigen Schuldzinsen.
- **Nach einem Wechsel des Kontenrahmens** bucht Haben auf das eingebaute Konto, auch beim Aufheben einer älteren Buchung.

**Noch nicht möglich** sind eigene Privatkonten:

- für den Privatanteil an Belegen und für privat bezahlte Belege,
- für Pauschalen, die private Nutzung und Entnahme von Anlagen,
- in der Kasse,
- für Spenden, private Steuern und Erstattungszinsen nach § 233a AO,
- auf einem privaten Bankkonto.
