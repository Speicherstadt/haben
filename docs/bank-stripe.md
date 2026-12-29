---
title: "Stripe-Umsätze importieren oder abrufen"
description: >-
  Stripe in Haben: Saldenverlauf als CSV importieren oder mit eingeschränktem Schlüssel über die API abrufen, mit Metadaten im Verwendungszweck.
---

# Stripe

Stripe-Umsätze kommen als CSV-Export oder [über die API](#stripe-umsätze-über-die-api) in ein eigenes Konto. [Konto anlegen](bank-zahlungsdienstleister.md#konto-anlegen-und-importieren) und [Zahlungen zuordnen](bank-gebuehren.md) gehen wie bei den anderen Dienstleistern.

## Export von Stripe

> [!WARNING]
> Importierte Umsätze lassen sich nicht löschen. Hast du den Zeitraum schon abgerufen, importiere ihn nicht noch einmal.

Exportiere den Saldenverlauf („Balance history“) und wähle in den Spalten zusätzlich `customer_name` und `customer_email`, sonst haben Zahlungen ohne Beschreibung keinen Namen.

## Stripe-Umsätze über die API

Statt des CSV-Exports „Balance history“ kann Haben die Umsätze von Stripe selbst abrufen: nach Zeitplan und mit **Jetzt abrufen**. Der Export bleibt der Weg für Zeiträume vor dem ersten Abruf.

> [!WARNING]
> Abgerufene Umsätze lassen sich nicht löschen. Stelle **Abruf ab** auf den Tag nach dem letzten Tag des Exports: Nur mit dem aktuellen Export (Spalten `reporting_category` und `description`) erkennt Haben Zahlungen aus Abruf und Export als dieselben, beim älteren entstünden sie doppelt.

### Einrichten

1. **Bei Stripe (einmalig):** Im [Dashboard](https://dashboard.stripe.com/apikeys) unter **Entwickler › API-Schlüssel** einen **eingeschränkten Schlüssel** anlegen, nur mit Lesezugriff auf **Guthaben** und **Konto**, alles andere auf „Keiner“.

    - Ein geheimer Schlüssel (`sk_…`) geht auch, gibt Haben aber mehr Rechte, als es braucht.
    - Mit zusätzlichem Lesezugriff auf Zahlungen und Erstattungen kommen Name des Kunden, Bezug von Erstattungen und Streitfällen und Metadaten dazu, aber nur bei neuen Umsätzen.

2. **In Haben:** Eine [Verbindung](bank-verbindungen-api.md) mit Anbieter **Stripe** anlegen: den Schlüssel eintragen und prüfen, später **Abruf ab** wählen.

Haben nimmt nur Schlüssel des Livemodus an, damit Testdaten nicht in den Bankabgleich kommen; für Entwicklungsumgebungen siehe [Testschlüssel](#stripe-testschlüssel).

### Was im Konto ankommt

Dieselben Umsätze wie beim Export: Zahlungen brutto und ihre Gebühr als eigene Zeile, Erstattungen, Streitfälle mit Streitgebühr, Stripe-Rechnungen und Auszahlungen als Geldtransit, auch noch nicht verfügbares Guthaben.

Der Name des Kunden steht bei Zahlungen, Erstattungen und Streitfällen, soweit Stripe ihn kennt, sonst seine E-Mail-Adresse.

### Metadaten im Verwendungszweck

Legt dein Shop eigene Angaben (Metadaten) an der Zahlung ab, kannst du ihre Schlüssel im Feld **Metadaten im Verwendungszweck** eintragen, durch Komma getrennt, etwa `invoice_number` (beim Schritt **Zugang** oder später unter **⋯ › Bearbeiten …**).

- **Ersetzt den Zweck:** Ihre Werte ersetzen bei Zahlungen, Erstattungen und Streitfällen den Verwendungszweck neuer Umsätze, zum Beispiel „RE-2026-0117“. Ist darunter die Rechnungs- oder Bestellnummer, zählt sie bei den [Vorschlägen](bank-vorschlaege.md).
- **Charge:** Haben liest die Metadaten der Zahlung (Charge). Was dein Shop nur an der Checkout-Sitzung setzt, muss er zusätzlich als `payment_intent_data.metadata` mitgeben ([Stripe: Metadaten](https://docs.stripe.com/metadata)).
- **Ohne Eintrag oder ohne Wert** gilt der Zweck des Exports, ebenso bei Auszahlungen, Gebühren und Transfers.
- **Dauerhaft:** Wähle nur, was dort dauerhaft stehen darf, denn Bankumsätze lassen sich nicht ändern.
- **Recht fehlt:** Darf der Schlüssel Zahlungen nicht lesen, sagt das schon **Zugang prüfen**; ergänze das Recht vor dem ersten Abruf.

### Grenzen

- **Nur Euro;** andere Währungen meldet Haben und übernimmt sie nicht.
- **Kein Saldo:** Einen Saldo liefert Stripe nicht, deshalb gibt es keine Saldenprüfung.
- **Livemodus:** Der Abruf ist noch nicht an einem Konto im Livemodus geprüft.

## Stripe-Testschlüssel

Nur für Entwicklung und Vorführung: Mit [`STRIPE_ALLOW_TEST_KEYS`](installation-konfiguration.md)`=true` auf dem Server nimmt Haben auch `rk_test_…` und `sk_test_…` an, auch aus einer Sandbox.

> [!WARNING]
> **Setze die Variable nie in einer Instanz mit echten Büchern.** Haben behandelt die Testumsätze wie echte: Sie erscheinen im Bankabgleich und in Auswertungen, und löschen lassen sie sich nicht mehr.

- **Testdaten:** Konto und Verbindung tragen das Merkmal **Testdaten**. Hat das Konto Umsätze, behält es das Merkmal auch ohne Verbindung.
- **Eigenes Konto:** Testdaten kommen immer in ein eigenes Konto; Haben legt es beim ersten Verbinden an. Dateien nimmt es nicht an.
- **Kein Wechsel:** Eine Verbindung wechselt nicht zwischen Testmodus und Livemodus. Lege für den anderen Schlüssel eine eigene an.
- **Ohne die Variable** ruft Haben mit einem gespeicherten Testschlüssel nichts mehr ab.

## Danach

- [Was jeder Import übernimmt](bank-zahlungsdienstleister.md#was-der-import-übernimmt) (nur abgeschlossene Zeilen in Euro)
- [Zahlungen und Gebühren zuordnen](bank-gebuehren.md)
- [Auszahlungen und Saldo](bank-auszahlungen.md)
