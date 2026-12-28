---
title: "Auszahlungen und Saldo beim Zahlungsdienstleister"
description: >-
  Auszahlungen von PayPal, Shopify und anderen als Geldtransit mit der Bank verbinden und den Anfangsbestand eintragen, damit der Saldo stimmt.
---

# Auszahlungen und Saldo

Zahlt ein [Zahlungsdienstleister](bank-zahlungsdienstleister.md) dein Guthaben auf die Bank aus, verbindest du beide Seiten als Geldtransit. Außer bei einem [privat genutzten Konto](bank-dienstleister-privat.md): Dort sind Auszahlungen kein Geldtransit.

## Auszahlungen

- **Im Konto des Dienstleisters** schlägt Haben bei einer Auszahlung „Geldtransit“ vor und sucht auf den Bankkonten den Eingang über denselben Betrag (± 5 Tage), dessen Gegenpartei der Dienstleister ist.

    **Beide Seiten als Geldtransit buchen** ordnet beide zu.

- **Auf der Bank** erkennt Haben einen Umsatz von „PayPal …“ nur mit Gegenstück im PayPal-Konto als Geldtransit: einen Eingang mit der Auszahlung, eine Lastschrift mit der Bankgutschrift.

    Ohne Gegenstück ist eine mit PayPal bezahlte Rechnung kein Geldtransit.

- **PayPal über die Referenz:** Tragen beide Seiten [dieselbe Kennung](bank-paypal.md#abgleich-über-die-referenz), schlägt Haben genau dieses Paar vor, noch vor Betrag und Datum.
- **Gegenbuchung selbst wählen:** Ein Konto „Anderer Zahlungsdienstleister“ hat kein Muster für die Gegenpartei, Haben schlägt dort keine Gegenbuchung vor. Wie du sie wählst: [Vorschläge ohne Rechnung und Geldtransit](bank-vorschlaege-ohne-rechnung.md).
- **Shopify Payments:** Haben verbindet den Eingang auf der Bank mit allen Teilen derselben Auszahlungs-ID, wenn sie zusammen genau den Eingang ergeben.

    Fehlt ein Teil noch, etwa weil der Export des Vormonats fehlt, gibt es keinen Vorschlag.

Liegt der Eingang auf einem Privatkonto, bucht Haben ihn als Privatentnahme ([Privates Konto](bank-privatkonto.md#privates-konto-geschäftsvorfälle-gegen-entnahme-und-einlage)); im Konto des Dienstleisters bleibt es beim Geldtransit.

In der **Übersicht** erscheint auch ein Geldtransit ohne Gegenseite: Bleibt auf dem Geldtransitkonto ein Saldo stehen, fehlt zu einem Übertrag oder einer Auszahlung die andere Seite.

## Saldo und Anfangsbestand

Ein Dienstleister nennt beim Import keinen Kontostand. Ohne Anfangsbestand ist der Saldo die Summe der importierten Umsätze, und die Kachel nennt „Summe seit …“.

1. Unter **⋯ › Name und Zweck …** den **Anfangsbestand** eintragen: den Stand beim Anbieter am Ende des **Stichtags**, etwa aus seinem Kontoauszug.
2. Als Stichtag ist der Tag vor dem ersten Umsatz vorgeschlagen.

Der Saldo ist dann dieser Stand plus die Umsätze danach, auf der Kachel des Kontos und in der [Liquiditätsvorschau](liquiditaet.md). Ein beim [Umzug aus sevDesk](sevdesk.md#anfangsbestand-der-bankkonten) bestätigter Anfangsbestand gilt ebenso.

Haben bucht dabei nichts: Für die EÜR braucht es keine Buchung.

Bei GmbH und UG gehört das Guthaben in die [Eröffnung](gmbh-abschluss.md#saldenvortrag-und-eröffnung-gmbh-und-ug); den Anfangsbestand aus sevDesk schlägt Haben dort vor, einen von Hand eingetragenen buchst du selbst.
