---
title: "PayPal, Stripe und eBay über die API verbinden"
description: >-
  So verbindest du PayPal, Stripe und eBay in Haben: Zugang prüfen, Zeitraum und Abrufrhythmus wählen, Konflikte klären und Zugänge neu eintragen.
---

# Verbindungen über die API

PayPal, Stripe und eBay ruft Haben über deren Schnittstelle ab. Die Abrechnungen von Amazon holt Haben getrennt davon ([Amazon-Abrechnungen über die SP-API](bank-amazon.md#amazon-abrechnungen-über-die-sp-api)).

## Verbindung anlegen

> [!WARNING]
> Abgerufene Umsätze lassen sich nicht löschen. Hast du schon Exporte importiert, wähle **Abruf ab** nach dem letzten Tag des Exports.

Verbunden wird unter **Verbindungen** mit **Konten hinzufügen › Zahlungsdienstleister hinzufügen**; **Über die API** führt durch die Schritte:

1. **Zugang:** eintragen, was der Anbieter braucht, und **Zugang prüfen**. Was das ist, steht bei [PayPal](bank-paypal.md#paypal-umsätze-über-die-api), [Stripe](bank-stripe.md#stripe-umsätze-über-die-api) und [eBay](bank-ebay.md#ebay-umsätze-über-die-api).

    Haben zeigt die Kennung des Kontos beim Anbieter; ist es schon verbunden, nennt Haben die Verbindung und geht nicht weiter.

2. **Name und Zeitraum:** einen **Namen** vergeben, etwa „Shop DE“, dazu **Konto in Haben**, **Abruf ab** und **Automatischer Abruf** (stündlich, täglich oder wöchentlich). **Speichern und abrufen** legt die Verbindung an.
3. **Erster Abruf:** läuft sofort; das Ergebnis mit neuen Umsätzen, Meldungen und Konflikten steht im selben Schritt.

## Danach

Die Verbindung steht als Zeile unter **Einstellungen › Bank**:

- **Pfeil** (**Jetzt abrufen**) holt die Umsätze sofort.
- **⋯ › Bearbeiten …** ändert Zugang und Einstellungen.
- **⋯ › Bankgutschriften nachholen …** gibt es nur bei [PayPal](bank-paypal.md#bankgutschriften-nachholen).
- **⋯ › Verbindung entfernen** löscht den Zugang. Übernommene Umsätze bleiben im Konto stehen.
- **Zugang ändern** steht an der Zeile und im Hinweis unter den Kacheln, wenn ein Abruf fehlschlägt.

Jeder Abruf steht danach im [Abrufprotokoll](bank-konten.md#verbindungen), auch wenn er nichts Neues fand. Zugangsdaten aller Anbieter liegen verschlüsselt in der Datenbank. Schon Übernommenes erkennt Haben bei jedem Abruf wieder.

## Konflikte und unbekannte Arten

Liefert ein Anbieter eine übernommene Bewegung mit anderem Betrag, Tag oder anderer Art, nimmt Haben den Abruf nicht an und zeigt den Konflikt zum Klären, mit denselben zwei Wegen wie beim [Bankabruf](bank-abruf.md#konflikt-klären).

Eine Art, die Haben nicht einordnet, übernimmt es mit Hinweis; der Zeitraum gilt dann nicht als vollständig abgerufen.

## Welches Konto eine Verbindung füllt

- **Mehrere Verbindungen** beim selben Anbieter gehen, etwa zwei Stripe-Konten; jede schreibt in ihr eigenes Konto.
- **„Automatisch“** unter **Konto in Haben**: Haben nimmt das älteste freie, nicht [stillgelegte](bank-konto-entfernen.md#konto-stilllegen) Konto des Anbieters oder legt eines mit dem Namen der Verbindung an.

    Ein [privat genutztes Konto](bank-dienstleister-privat.md) wählst du selbst aus. [Testdaten von Stripe](bank-stripe.md#stripe-testschlüssel) nehmen nie ein freies Konto.

- **Nach dem ersten Abruf** schreibt dasselbe Konto beim Anbieter immer in dasselbe Konto in Haben, auch nach Entfernen und neu Verbinden.
- **Neun Verrechnungskonten** sieht Haben für Zahlungsdienstleister vor, über alle Anbieter zusammen. Sind alle vergeben, lehnt Haben eine Verbindung ab, die ein neues Konto braucht.

    Ein ausgeschlossenes Konto behält seines, ein privates braucht keines.

## Zugang nicht mehr lesbar

Läuft Haben mit einem neuen `HABEN_ENCRYPTION_KEY`, etwa nach einer Wiederherstellung ohne den alten, kann es die gespeicherten Zugänge nicht mehr lesen. Der Abruf schlägt dann fehl, und unter **Einstellungen › Bank** steht an der Verbindung, dass du den Zugang vollständig neu eintragen musst.

Konto, Einstellungen und Umsätze bleiben, und der Abruf macht dort weiter, wo er aufgehört hat.

- **PayPal, Stripe:** **Zugang ändern** an der Zeile.
- **eBay:** ebenfalls **Zugang ändern**, dort die Angaben der App eintragen, dann weiter wie beim [Einrichten](bank-ebay.md#ebay-umsätze-über-die-api) ab **Mit eBay verbinden**.
- **Google Play, App Store, Amazon:** im Abschnitt unter **Stores und Marktplätze**.
- **Etsy:** in der Karte **Etsy Payments** das gemeinsame Geheimnis eintragen, **Speichern**, dann **Verbinden**.

    Lass dabei App-Schlüssel und **Abruf ab Monat** unverändert, sonst beginnt der Abruf wieder ab diesem Monat.
