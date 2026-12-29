---
title: "Bankkonto einstellen: Name, Zweck und Sachkonto"
description: >-
  Name, Zweck und Sachkonto eines Kontos in Haben ändern: was Geschäfts-, Steuer-, Rücklagen- und Privatkonto
  bewirken.
---

# Name, Zweck und Sachkonto

Hier stellst du ein, wofür ein Konto da ist und worauf es bucht.

## Name und Zweck { #name-und-zweck }

**⋯ › Name und Zweck …** beim gewählten Konto oder an der Zeile unter **Verbindungen** ändert Name, Zweck und bis zur ersten Buchung das [Sachkonto](#sachkonto), bei einer [Kreditkarte](bank-kreditkarte.md) die letzten vier Ziffern (eine noch fehlende IBAN trägst du hier einmal nach), beim Zahlungsdienstleister auch den [Anfangsbestand](bank-auszahlungen.md#saldo-und-anfangsbestand), bei einem Bankkonto ohne Salden im Auszug [seinen](bank-von-hand.md#anfangsbestand).

Der Name ist nur Anzeige: Spätere Importe findet Haben weiter über die IBAN, bei einer Kreditkarte ohne IBAN über das gewählte Konto.

Welche IBAN auf Rechnungen steht, bestimmen die Firmendaten oder ein [weiteres Zahlungskonto](rechnungen-zahlungswege.md#zahlungskonto).

## Zweck

Der Zweck sagt Haben, wofür ein Konto dient, etwa ein Steuerkonto, auf das du die Umsatzsteuer zurücklegst:

| Zweck | Wirkung |
| --- | --- |
| Geschäftskonto (Standard) | sein Kontostand steht in der Übersicht |
| Steuerkonto | Vorschläge und Übersicht für deine Steuern, siehe [Steuerkonto](#steuerkonto) |
| Rücklagen- oder Sparkonto | Überträge zu und von eigenen Konten bekommen „Geldtransit“ als Vorschlag; im Einzelunternehmen zählt sein Stand für die [Steuer-Rücklage](liquiditaet-ruecklage.md#steuer-rücklage) |
| Kreditkarte | eigenes Konto im Kontenrahmen statt der Bank ([Kreditkarte](bank-kreditkarte.md)) |
| Privatkonto | Geschäftsvorfälle dort bucht Haben gegen Entnahme bzw. Einlage, siehe [Privatkonto](#privatkonto) |

### Steuerkonto

- Vorbelegung für [Bankverbindung ändern](finanzamt.md#bankverbindung-ändern).
- Lastschriften und Erstattungen der Umsatzsteuer bekommen „Umsatzsteuer-Voranmeldung (Zahlung oder Erstattung)“ als Vorschlag.
- Die Übersicht zeigt den Stand neben der noch offenen Zahllast, auch aus abgelaufenen Zeiträumen ohne Voranmeldung, und warnt, wenn er nicht reicht.
- Im Einzelunternehmen zählt sein Stand für die [Steuer-Rücklage](liquiditaet-ruecklage.md#steuer-rücklage).

### Privatkonto

Geschäftsvorfälle dort bucht Haben gegen Entnahme bzw. Einlage ([Privates Konto](bank-privatkonto.md#privates-konto-geschäftsvorfälle-gegen-entnahme-und-einlage)). Überweisungen deiner anderen Konten dorthin oder von dort bekommen „Privat“ als Vorschlag.

Umsätze importierst du nur, wenn du sie buchen willst, denn ungebuchte stehen unter „offen“, bis du sie [kennzeichnest](bank-privatkonto.md#privates-konto-umsätze-ohne-buchungsart).

## Sachkonto

Ohne eigene Wahl bucht Haben alle Bankkonten außer den privaten und den [Kreditkarten](bank-kreditkarte.md) auf die Bank (SKR03 1200, SKR04 1800).

- **Eigenes Sachkonto:** Führst du je Bankkonto ein eigenes, etwa wie deine Steuerberatung, wählst du im Feld **Sachkonto** beim Anlegen (**Konto ohne Abruf anlegen**) oder unter **Name und Zweck** eins der weiteren Bankkonten: SKR03 1201 bis 1288, SKR04 1801 bis 1888.
    - Quelle: DATEV-Kontenrahmen [SKR03](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11174%20SKR03%20BilrUg.pdf#page=6) und [SKR04](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11175%20SKR04%20BilrUg.pdf#page=6): Bank, weitere Bankkonten. 1289 bzw. 1889 hält DATEV für eine eigene Funktion frei.
    - Jedes gehört zu höchstens einem Konto; die Auswahl bietet nur freie an.
- **Ändern** lässt sich das Sachkonto nur, solange kein Umsatz des Kontos zugeordnet ist und es keinen Anfangsbestand hat, weder aus einem [Umzug](sevdesk-zahlungen.md#anfangsbestand-der-bankkonten) noch [von Hand](bank-von-hand.md#anfangsbestand).

    Danach ist das Feld gesperrt; Haben bucht nichts um. Ein gebuchtes Konto mit eigenem Sachkonto lässt sich auch nicht mehr auf den Zweck „Privatkonto“ stellen.
- **Privates Konto:** Es hat kein Sachkonto.
