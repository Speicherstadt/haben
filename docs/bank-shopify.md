---
title: "Shopify Payments abgleichen"
description: >-
  Shopify Payments in Haben: den Transaktionen-Export importieren, Gebühren zuordnen und die Auszahlungen auf der Bank als Geldtransit verbinden.
---

# Shopify Payments

Shopify Payments kommt als Export der Transaktionen in ein eigenes Konto; einen Abruf gibt es nicht. [Konto anlegen und importieren](bank-zahlungsdienstleister.md#konto-anlegen-und-importieren) geht wie bei den anderen Dienstleistern.

## Auszahlungen im Export

> [!WARNING]
> Importierte Umsätze lassen sich nicht löschen.

Shopify nennt Auszahlungen nicht als eigene Zeile: Haben bildet je ausgezahlter Transaktion einen Auszahlungsteil am Auszahlungstag, mit der Auszahlungs-ID im Verwendungszweck; jeder Teil kommt genau einmal an.

Den Eingang auf der Bank verbindet Haben mit allen Teilen derselben Auszahlungs-ID, wenn sie zusammen genau den Eingang ergeben. Fehlt ein Teil noch, etwa weil der Export des Vormonats fehlt, gibt es keinen Vorschlag ([Auszahlungen](bank-auszahlungen.md#auszahlungen)).

## Danach

- [Was jeder Import übernimmt](bank-zahlungsdienstleister.md#was-der-import-übernimmt) (nur abgeschlossene Zeilen in Euro)
- [Zahlungen und Gebühren zuordnen](bank-gebuehren.md)
- [Auszahlungen und Saldo](bank-auszahlungen.md)
