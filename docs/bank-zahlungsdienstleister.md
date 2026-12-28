---
title: "PayPal, Stripe und andere Zahlungsdienstleister"
description: >-
  Zahlungsdienstleister als eigenes Konto anlegen: Export oder Abruf je Anbieter, dazu Gebühren, Auszahlungen und Saldo in Haben abgleichen.
---

# Zahlungsdienstleister

PayPal, Stripe, Shopify Payments, eBay, Etsy, Amazon, SumUp, Google Play oder der App Store führen ein eigenes Guthaben. Kunden zahlen dorthin, der Dienstleister behält Gebühren ein, zieht Erstattungen und Rückbuchungen ab und zahlt den Rest gesammelt auf dein Bankkonto aus.

Eine Auszahlung auf der Bank entspricht dann vielen Rechnungen abzüglich vieler Gebühren. Dafür legst du den Dienstleister als eigenes Konto an; für den Abruf von PayPal, Stripe, eBay und Etsy legt Haben es selbst an ([Verbindungen über die API](bank-verbindungen-api.md)).

## Dein Anbieter

| Anbieter | Export beim Anbieter | Abruf |
| --- | --- | --- |
| [PayPal](bank-paypal.md) | Aktivitäten als CSV | [über die API](bank-paypal.md#paypal-umsätze-über-die-api) |
| [Stripe](bank-stripe.md) | Saldenverlauf mit [zwei zusätzlichen Spalten](bank-stripe.md#export-von-stripe) | [über die API](bank-stripe.md#stripe-umsätze-über-die-api) |
| [Shopify Payments](bank-shopify.md) | Transaktionen | – |
| [eBay](bank-ebay.md) | Transaktionsbericht im Verkäufer-Cockpit Pro | [über die API](bank-ebay.md#ebay-umsätze-über-die-api) |
| [Etsy](bank-etsy.md) | Monatliche Abrechnungen | [Zahlungsverlauf über die API](bank-etsy.md#etsy-zahlungsverlauf-über-die-api) |
| [Amazon](bank-amazon.md) | Settlement Report im Format V2 im Seller Central | [über die SP-API](bank-amazon.md#amazon-abrechnungen-über-die-sp-api) |
| [Google Play, App Store](bank-app-stores.md) | kein Import | [Finanzberichte](bank-app-stores.md) |
| SumUp, **Anderer Zahlungsdienstleister** | kein Import, die Einrichtung legt nur das Konto an; Umsätze [von Hand](bank-von-hand.md) | – |

## Konto anlegen und importieren

> [!WARNING]
> Importierte und abgerufene Umsätze lassen sich nicht löschen. Nimm für einen Zeitraum nur einen Weg: Exportdatei oder Abruf.

1. Unter **Einstellungen › Bank** **Konten hinzufügen › Zahlungsdienstleister hinzufügen** wählen, dann den Anbieter in der Combobox suchen und übernehmen.

    Die Wahl führt direkt zur Einrichtung. Unter jedem Anbieter steht, wie seine Umsätze kommen. Bei manchen fragt [der erste Schritt nach dem Weg](#export-oder-abruf-wählen).

2. **Konto:** einen Namen, bei **Amazon** den Marktplatz; gibt es schon ein Konto des Anbieters, lässt es sich wählen.
3. **Datei:** Der Schritt sagt, wo der Export beim Anbieter liegt. Haben legt das Konto an und importiert die gewählten Dateien; **Nur Konto anlegen, Datei später** legt es ohne Datei an.
4. Neue Exporte importierst du unter **Bank** beim gewählten Konto über **Datei importieren**; bei Google Play, App Store und SumUp fehlt der Punkt.

    Ohne Export und ohne Abruf trägst du die Umsätze über **⋯ › Umsatz eintragen …** [von Hand](bank-von-hand.md) ein.

### Export oder Abruf wählen

- **PayPal, Stripe, eBay:** über die API ([Verbindungen über die API](bank-verbindungen-api.md)) oder **Mit Exportdatei**.
- **Etsy:** über die [Verbindung unter **Einstellungen › Bank**](bank-etsy.md#etsy-zahlungsverlauf-über-die-api) oder mit Datei.
- **Amazon:** mit Exportdatei oder [über die SP-API](bank-amazon.md#amazon-abrechnungen-über-die-sp-api).

### Welches Konto ein Export annimmt

Ein Export geht nur in das Konto desselben Anbieters, nicht in ein Bankkonto und nicht in ein Konto, das Haben über die API abruft; Amazon nimmt beides an. Ein Konto „Anderer Zahlungsdienstleister“ nimmt jeden Export an, außer einer Amazon-Abrechnung.

### Verrechnungskonto

Das Konto hat keine IBAN, aber ein eigenes Verrechnungskonto: SKR03 1361 bis 1369, SKR04 1461 bis 1469, je Dienstleister eine Nummer.

Im Feld **Sachkonto** wählst du stattdessen ein Bank-Sachkonto (SKR03 1201 bis 1288, SKR04 1801 bis 1888), wenn deine Steuerberatung das Guthaben wie ein Bankkonto führt; ob das passt, klärst du mit ihr. Wie bei Bankkonten lässt es sich unter **Name und Zweck** bis zur ersten Buchung ändern ([Sachkonto](bank-konto-einstellungen.md#sachkonto)).

## Was der Import übernimmt

Jede Zeile des Exports wird zu bis zu zwei Umsätzen: dem Bruttobetrag (Kundenzahlung, Erstattung, Auszahlung) und der einbehaltenen Gebühr. Nur abgeschlossene Zeilen in Euro werden übernommen; die übrigen meldet Haben.

Was je Anbieter dazukommt, etwa bei [Amazon in fremder Währung](bank-amazon.md#amazoncouk-pl-und-se), steht auf seiner Seite.

## Danach

<div class="grid cards" markdown>

- :material-file-document-edit-outline: **[Zahlungen und Gebühren](bank-gebuehren.md)**

    Zuordnen, automatisch buchen, Sammelrechnung.

- :material-bank-outline: **[Auszahlungen und Saldo](bank-auszahlungen.md)**

    Geldtransit und Anfangsbestand.

- :material-api: **[Verbindungen über die API](bank-verbindungen-api.md)**

    PayPal, Stripe und eBay abrufen.

- :material-account-cash-outline: **[Privat genutztes Konto](bank-dienstleister-privat.md)**

    PayPal privat und für den Betrieb.

</div>
