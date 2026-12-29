---
title: "Amazon Settlement Report importieren oder abrufen"
description: >-
  Amazon-Abrechnungen in Haben: Settlement Report importieren oder über die SP-API holen, auch in GBP, PLN und SEK, mit Vortrag und Kursdifferenz.
---

# Amazon

Amazon-Umsätze kommen aus dem Settlement Report im Format V2 aus Seller Central, als Datei oder [über die SP-API](#amazon-abrechnungen-über-die-sp-api). [Konto anlegen und importieren](bank-zahlungsdienstleister.md#konto-anlegen-und-importieren) geht wie bei den anderen Dienstleistern.

## Konto und Marktplatz

> [!WARNING]
> Importierte Umsätze lassen sich nicht löschen.

Ein Amazon-Konto gehört zu genau einem Marktplatz; beim Anlegen ist er Pflicht, eine Abrechnung eines anderen lehnt Haben ab. Ohne gewähltes Konto nimmt Haben das des Marktplatzes, auch ein [privat genutztes](bank-dienstleister-privat.md); gibt es mehrere, wählst du eines.

Übernommen werden die Euro-Marktplätze (Amazon.de, .fr, .it, .es, .nl, .com.be, .ie) und, [umgerechnet](#amazoncouk-pl-und-se), Amazon.co.uk, .pl und .se.

## Was im Konto ankommt

Je Bestellung entstehen der Erlös brutto und die einbehaltene Gebühr. Steht die Bestellnummer als [Bestellnummer oder eigene Auftragsnummer](rechnungen-angaben.md#referenznummern) an der Rechnung, schlägt der Bankabgleich sie vor.

Wie der Erlös zu kontieren ist (Marktplatz, Lieferland, OSS), klärst du mit deiner Steuerberatung.

## Amazon.co.uk, .pl und .se

Diese Abrechnungen in GBP, PLN und SEK bucht Haben in Euro zum Umsatzsteuer-Umrechnungskurs des BMF des Monats, in dem die Mitte des Zeitraums liegt; ein Kurs je Abrechnung, wie beim App Store. Der Zweck nennt Originalbetrag und Kurs.

Fehlt der Kurs, übernimmt Haben nichts und nennt Währung und Monat. Nach dem Eintragen unter **Einstellungen › Fremdwährung** importierst du die Datei erneut, der Abruf über die SP-API holt sie von selbst nach. Andere Währungen lehnt Haben ab.

## Saldo und Sonderzeilen

### Vortrag

`Payable to Amazon` ist der Saldo früherer Abrechnungen, kein Umsatz; ein leeres Konto bucht ihn einmal als „Vortrag“.

Importierst du eine ältere Abrechnung nach einer jüngeren, bleiben ihre Umsätze zuordenbar, und die Hilfsbuchung „Vortrag schon gebucht“ hebt ihre Summe auf, weil die jüngere deren Saldo schon enthält. Die Hilfsbuchung legt Haben selbst an: Bei Amazon gibt es dazu keine Zeile, und sie gehört zu keiner Rechnung.

So steht das Konto in jeder Reihenfolge auf dem Gesamtsaldo der jüngsten Abrechnung, bis auf die Kursdifferenz. Der Abruf lädt nach Zeitraum, älteste zuerst; die Hilfsbuchung entsteht dort nur, wenn schon eine jüngere Abrechnung aus einer Datei im Konto liegt.

### Negativer Saldo

Amazon verrechnet einen negativen Gesamtsaldo mit künftigen Erlösen. Haben bucht dann keine Auszahlung und weist darauf hin.

Ein positiver Saldo wird als Euro-Auszahlung gebucht (mit einem Vortrag zu anderem Kurs bleibt die Kursdifferenz im Konto stehen).

### Ausgleich zwischen Marktplätzen

„Ausgleich gegen Amazon.de“ schlägt Haben als Geldtransit zum Amazon-Konto dieses Marktplatzes vor, sofern es genau eins gibt; das gilt auch in Euro. Weitere Sonderzeilen heißen „Kartenzahlung“ (`Successful Charge`) und „Reserve“ (`Current/Previous Reserve Amount`).

### Kursdifferenz

Die Euro-Auszahlung auf der Bank weicht ab, weil Amazon mit eigenem Kurs wechselt. Haben ordnet sie nicht dem Bankeingang zu und bucht die Differenz nicht; das gibt es nur beim Ausgleich einer Rechnung oder eines Belegs in Fremdwährung.

Wie du sie führst, klärst du mit deiner Steuerberatung (üblich: SKR03 2660 Ertrag, 2150 Aufwand; SKR04 4840 Ertrag, 6880 Aufwand).

## Amazon-Abrechnungen über die SP-API

Statt jeden Settlement Report in Seller Central herunterzuladen, kann Haben die Abrechnungen über die Selling Partner API von Amazon holen: **Amazon Datenabruf** lädt alle neuen Reports und legt jeden im Amazon-Konto seines Marktplatzes ab.

Der Knopf steht im Abschnitt **Amazon-Abrechnungen**, im Seitenkopf der Bankseite, wenn das Amazon-Konto gewählt ist, und an den Amazon-Zeilen unter **Einstellungen › Bank**.

### App bei Amazon anlegen (einmalig)

1. Im [Solution Provider Portal](https://solutionproviderportal.amazon.com) als privater Entwickler registrieren.
2. Eine private App mit der Rolle **Finance and Accounting** anlegen.
3. Sie mit **Authorize** für dein Verkäuferkonto selbst autorisieren ([Self Authorization](https://developer-docs.amazon.com/sp-api/docs/self-authorization)). Dabei zeigt Amazon das Refresh-Token; Client-ID und Client-Secret stehen bei der App.

Amazon schaltet eine Autorisierung ab, wenn sie länger als 365 Tage weder genutzt noch erneuert wurde ([Authorizations FAQ](https://developer-docs.amazon.com/sp-api/docs/selling-partner-authorizations-faq)); dann autorisierst du die App neu und trägst das neue Refresh-Token ein.

### In Haben verbinden

> [!WARNING]
> Abgerufene Umsätze lassen sich nicht löschen.

1. Im Weg **Über die SP-API** legt **Verbindungen › Konten hinzufügen › Zahlungsdienstleister hinzufügen › Amazon** das Konto mit Marktplatz an und führt in den Abschnitt **Amazon-Abrechnungen** unter **Einstellungen › Bank**.
2. Dort trägst du Client-ID, Client-Secret und Refresh-Token ein und wählst **Speichern**.

Haben prüft den Zugang beim Speichern und nennt, wenn Amazon ihn ablehnt oder die Rolle fehlt. Leer gelassene Felder behalten den gespeicherten Wert.

Übernommen werden Abrechnungen in Euro, GBP, PLN und SEK (Amazon.co.uk, .pl, .se, [umgerechnet](#amazoncouk-pl-und-se)); andere Währungen meldet Haben als Fremdwährung.

### Automatischer Abruf

Im Abschnitt **Amazon-Abrechnungen** stellst du ein, ob Haben **täglich** (Vorgabe), **wöchentlich** oder **alle 14 Tage** nachsieht, und ab welcher Stunde. Der Zeitplan ist nach dem Einrichten **aus**; erst **Zeitplan aktiv** schaltet ihn ein.

Amazon erzeugt die Reports selbst; anfordern lässt sich keiner. Der Abschnitt zeigt letzten und nächsten Abruf sowie den letzten Fehler.

**Status auf der Bankseite:** Bei eingeschaltetem Zeitplan meldet die Kachel des Kontos [auf der Bankseite](bank-konten.md#probleme-und-status) kein „Veraltet“, bis das Intervall plus sieben Tage ohne gelungene Prüfung vergangen sind (täglich 8, wöchentlich 14, alle 14 Tage 21 Tage).

Eine Prüfung ohne neue Abrechnung zählt mit, ein Fehler nicht. Bei ausgeschaltetem Zeitplan gilt die Frist von sieben Tagen, und **Zur Verbindung** führt zum Abschnitt **Amazon-Abrechnungen**.

### Was ein Abruf tut

> [!WARNING]
> Amazon hält Reports nur 90 Tage ab ihrer Erzeugung bereit ([Settlement Reports](https://developer-docs.amazon.com/sp-api/docs/report-type-values-settlement)). Ältere Abrechnungen kommen über den Dateiimport.

- **Neue Reports:** Haben lädt jeden, liest Marktplatz und Währung daraus und übernimmt ihn wie beim Dateiimport.
- **Kein Konto für den Marktplatz:** Eine Hinweiszeile nennt die Marktplätze; nach dem Anlegen holt der nächste Abruf die Abrechnung.
- **Zwei Konten für denselben Marktplatz:** Haben übernimmt nichts und meldet es; importiere die Abrechnung als Datei in das richtige Konto.
- **Externe Quelle am Amazon-Konto:** Haben übernimmt dort keine Abrechnung, denn ein Konto bekommt Umsätze nur aus einer Quelle.

### Während der Abruf läuft

**Amazon Datenabruf** läuft im Hintergrund; eine Statuszeile zeigt die Phase und, wenn Amazon drosselt, die ungefähre Restzeit.

- **Seite schließen:** Die Seite darf zu, die Meldungen stehen beim nächsten Öffnen von Bank oder Verbindungen oben.
- **Abbrechen** beendet den Abruf sofort; Übernommenes bleibt.
- **Vorzeitiges Ende,** etwa durch einen Neustart des Servers: Der nächste Abruf macht weiter. Doppelt übernommen wird nichts.

### Datei und Abruf zusammen

Über **⋯ › Datei importieren** beim Amazon-Konto unter **Bank** importierst du eine Abrechnung in das gewählte Amazon-Konto. Ohne eingerichteten Datenabruf ist es der Knopf **Datei importieren**.

Abruf und Dateiimport lesen denselben Report gleich und erkennen schon vorhandene Umsätze; mit einer Datei lässt sich so auch ein Abruf korrigieren.

### Grenzen

Die Originaldatei legt Haben nicht im Archiv ab; sie bleibt in Seller Central abrufbar. Ob Amazon die Rolle für eine private App freigibt, entscheidet Amazon.

## Danach

- [Was jeder Import übernimmt](bank-zahlungsdienstleister.md#was-der-import-übernimmt) (nur Euro, Amazon rechnet GBP, PLN und SEK um)
- [Zahlungen und Gebühren zuordnen](bank-gebuehren.md)
- [Auszahlungen und Saldo](bank-auszahlungen.md)
