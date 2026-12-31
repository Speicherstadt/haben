---
title: "Bankimport und Abgleich: Umsätze automatisch zuordnen"
description: >-
  Kontoumsätze über Enable Banking oder FinTS abrufen oder als Datei (etwa CAMT oder CSV) importieren und
  Rechnungen, Belegen oder Buchungen zuordnen – mit Vorschlägen.
---

# Bankimport und Abgleich

Unter **Bank** holst du Kontoumsätze und ordnest jeden einer Rechnung, einem Beleg oder einer direkten Buchung zu. Haben schlägt passende offene Posten mit Begründung vor. Jede Zuordnung erzeugt sofort eine festgeschriebene Buchung.

<img src="screenshot-bank.png#only-light" alt="Bankabgleich mit Umsatzliste links und rechts dem ausgewählten Zahlungseingang, dem Vorschlag Rechnung 2026-003 und dem Bild der Rechnung" width="900">
<img src="screenshot-bank-dunkel.png#only-dark" alt="Bankabgleich mit Umsatzliste links und rechts dem ausgewählten Zahlungseingang, dem Vorschlag Rechnung 2026-003 und dem Bild der Rechnung" width="900">

## In vier Schritten

> [!WARNING]
> Abgerufene und importierte Umsätze lassen sich nicht löschen. Bevor du für dasselbe Konto Datei und Abruf nutzt, lies [Datei und Abruf mischen](bank-dubletten.md#datei-und-abruf-mischen).

1. **Konto verbinden oder anlegen:** [Bank verbinden](bank-verbinden.md) oder ein Konto ohne Abruf anlegen.
2. **Umsätze holen:** [automatisch abrufen](bank-abruf.md) über Enable Banking, FinTS oder Vivid, als [Datei importieren](bank-import.md) oder [von Hand eintragen](bank-von-hand.md).
3. **Zuordnen:** Die offenen Umsätze durchgehen und [zuordnen](bank-zuordnen.md) oder [direkt buchen](bank-direkt-buchen.md).
    Eindeutige Zahlungseingänge, Rücklastschriften und Umbuchungen zwischen deinen Konten bucht Haben auf Wunsch [automatisch](bank-automatik.md).
4. **Kontoauszug ablegen:** Den Auszug, etwa als PDF, zu seinen Umsätzen [hochladen und festschreiben](bank-kontoauszuege.md).

## Wobei brauchst du Hilfe?

<div class="grid cards" markdown>

- :material-bank-outline: **[Konten und Status](bank-konten.md)**

    Kacheln, Saldo, Status und Verbindungen.

- :material-chart-box-outline: **[Umsatzliste](bank-umsatzliste.md)**

    Suchen, filtern und Vorschläge bestätigen.

- :material-file-document-edit-outline: **[Zuordnen](bank-zuordnen.md)**

    Teilzahlungen, Gebühren, Aufteilen.

- :material-receipt-text-outline: **[Vorschläge](bank-vorschlaege.md)**

    Wann Haben welchen Posten vorschlägt.

- :material-book-edit-outline: **[Buchungsregeln](bank-buchungsregeln.md)**

    Wiederkehrende Zahlungen erkennen und eine Buchung vorschlagen.

- :material-rocket-launch-outline: **[Automatisch zuordnen](bank-automatik.md)**

    Eindeutige Eingänge, Rücklastschriften und Umbuchungen.

- :material-book-edit-outline: **[Direkt buchen](bank-direkt-buchen.md)**

    Umsätze ohne Rechnung oder Beleg.

- :material-account-cash-outline: **[Zahlungsdienstleister](bank-zahlungsdienstleister.md)**

    PayPal, Stripe, Shopify Payments, eBay, Etsy, Amazon, SumUp, Google Play und App Store.

- :material-file-certificate-outline: **[Steuerzahlungen](bank-steuern-darlehen.md)**

    Zahlungen an Finanzamt und Gemeinde, Erstattungen.

- :material-domain: **[Darlehen](bank-darlehen.md)**

    Auszahlung, Tilgung und Zinsen.

- :material-file-document-edit-outline: **[Aufheben und verrechnen](bank-aufheben.md)**

    Falsche Zuordnung zurücknehmen.

- :material-bank-outline: **[Abruf und Konflikte](bank-abruf.md)**

    Was abgerufen wird und was bei Fehlern hilft.

- :material-receipt-text-outline: **[Zahlung weicht ab](bank-skonto.md)**

    Skonto, Ausfall, Kursdifferenz.

</div>

## Buchungen

Gebucht wird mit dem Buchungsdatum des Bankumsatzes. Die Buchungssätze für Zahlungseingang (bei Ist-Versteuerung mit der Umbuchung der Steuer), Zahlung eines Belegs und direkte Buchungen stehen unter [Buchungssätze](buchhaltung-buchungssaetze.md#zahlungseingang-auf-eine-rechnung).

Statt der Bank steht dort ein eigenes [Sachkonto](bank-konto-einstellungen.md#sachkonto), beim Zahlungsdienstleister sein Verrechnungskonto, auf einem privaten Konto Entnahme bzw. Einlage. Bezahlt der Kunde bar, erfasst du das im [Kassenbuch](kasse-rechnung.md#rechnung-bar-bezahlt); der Bankabgleich sieht danach nur noch den offenen Rest.

> [!IMPORTANT]
> Gleiche die Konten vor dem Echtbetrieb mit deiner Steuerberatung ab.

## Grenzen

- **FinTS:** ohne chipTAN optisch (Flickercode; wähle dafür chipTAN manuell).
- **Kreditkarten** ruft Haben nicht ab. Ohne Abruf kommen die Umsätze per Datei oder [von Hand](bank-von-hand.md).
- **Nur Euro:** Bankkonten, Zahlungsdienstleister und Kursdifferenzen nur in Euro; Zeilen in anderen Währungen übernimmt Haben nicht und meldet sie.
    - Ausnahmen sind der App Store ([Google Play und App Store](bank-app-stores.md)) und Amazon.co.uk, .pl und .se.
    - Haben rechnet sie mit dem Umsatzsteuer-Umrechnungskurs in Euro um ([Amazon.co.uk, .pl und .se](bank-amazon.md#amazoncouk-pl-und-se)).
- **SumUp und andere Zahlungsdienstleister** lassen sich anlegen, aber noch nicht importieren.
- **Sachkonto:** Umbuchen kann Haben es nicht, wenn das Konto schon gebucht hat.
