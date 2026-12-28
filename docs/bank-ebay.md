---
title: "eBay-Umsätze importieren oder abrufen"
description: >-
  eBay in Haben: Transaktionsbericht importieren oder das Verkäuferkonto über die API verbinden, mit Gebühren, Erstattungen und Auszahlungen.
---

# eBay

eBay-Umsätze kommen als Transaktionsbericht aus dem Verkäufer-Cockpit Pro oder [über die API](#ebay-umsätze-über-die-api) in ein eigenes Konto. [Konto anlegen](bank-zahlungsdienstleister.md#konto-anlegen-und-importieren) und [Zahlungen zuordnen](bank-gebuehren.md) gehen wie bei den anderen Dienstleistern.

## Transaktionsbericht importieren

> [!WARNING]
> eBay hält die Daten nur 90 Tage vor: Lade den Bericht mindestens jedes Quartal herunter. Importierte Umsätze lassen sich nicht löschen.

Eine Bestellung oder Rückerstattung wird zum Transaktionsbetrag und zu den einbehaltenen Gebühren. Steuer, die eBay selbst abführt (Spalte „Von eBay eingezogene Steuer“), zählt weder zum Erlös noch zu den Gebühren.

Welche Spalten der Bericht enthält, stellst du bei eBay ein. Haben braucht mindestens Datum, Typ, Nettobetrag und Auszahlung Nr., für die Trennung der Gebühren den Transaktionsbetrag (inkl. Kosten).

## eBay-Umsätze über die API

> [!WARNING]
> Abgerufene Umsätze lassen sich nicht löschen. Wechselst du vom Export zum Abruf, ist der gewählte Starttag die Grenze zwischen beiden.

Unter **Verbindungen › Konten hinzufügen › Zahlungsdienstleister hinzufügen › eBay › Über die API** verbindest du dein Verkäuferkonto ([alle Schritte](bank-verbindungen-api.md)).

1. Im [eBay Developer Portal](https://developer.ebay.com/my/keys) ein freigeschaltetes Live- oder Sandbox-Keyset bereitstellen. Dafür verlangt eBay eine öffentliche Meldestelle für Kontolöschungen ([eBay-Kontolöschungs-Meldungen](bank-ebay-kontoloeschungen.md)).
2. Als akzeptierte OAuth-Rückleitung die HTTPS-Adresse von Haben mit `/api/zahlungsdienstleister/callback` hinterlegen ([eBay-Vorgaben für die Rückleitung](https://developer.ebay.com/api-docs/static/oauth-redirect-uri.html)).

    Den zugehörigen **RuName** sowie **Client-ID** und **Client Secret** in Haben eintragen und die passende Umgebung wählen.

3. **Mit eBay verbinden** und anschließend **Bei eBay freigeben** wählen. Haben benötigt den Finances-Zugang und die öffentliche Kennung deines Verkäuferkontos.
4. Nach der Rückleitung **Zugang prüfen** wählen, danach Name, Konto, Startdatum und Abrufrhythmus festlegen.

### Was der Abruf übernimmt

Der Abruf übernimmt Zahlungen und einbehaltene Gebühren getrennt, außerdem Erstattungen mit rückvergüteten Gebühren, Rückbelastungen, sonstige Gebühren und abgeschlossene Auszahlungen.

Käuferdaten und Freitexte verwirft Haben. Unbekannte Arten, ausstehende Bewegungen, Fremdwährungen und Beträge unter einem Cent hält Haben mit Hinweis zur Prüfung zurück.

[eBay liefert Finanzdaten](https://developer.ebay.com/api-docs/sell/finances/release-notes.html#v1.17.3) bis zu fünf Jahre zurück.

### Freigabe erneuern

Die Verkäuferfreigabe hat eine eigene Ablaufzeit. Vorher erscheint eine Aufgabe in der Übersicht und bei eingerichteter Erinnerung eine E-Mail.

Zum Erneuern unter **Einstellungen › Bank › eBay › Bearbeiten** erneut **Mit eBay verbinden** wählen.

## Danach

- [Was jeder Import übernimmt](bank-zahlungsdienstleister.md#was-der-import-übernimmt) (nur abgeschlossene Zeilen in Euro)
- [Zahlungen und Gebühren zuordnen](bank-gebuehren.md)
- [Auszahlungen und Saldo](bank-auszahlungen.md)
