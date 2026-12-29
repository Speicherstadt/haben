---
title: "Etsy-Abrechnungen und Zahlungsverlauf buchen"
description: >-
  Etsy in Haben: Monatsabrechnung importieren oder den Zahlungsverlauf über die API abrufen und Gebühren passend zur Gebührenrechnung bündeln.
---

# Etsy

Etsy kommt als monatliche Abrechnung oder als [Zahlungsverlauf über die API](#etsy-zahlungsverlauf-über-die-api) in ein eigenes Konto. Zahlung und Gebühr stehen hier in der Liste immer [einzeln](bank-gebuehren.md).

## Monatsabrechnung importieren

> [!WARNING]
> Importierte Umsätze lassen sich nicht löschen. Hast du den Monat schon abgerufen, importiere ihn nicht noch einmal.

Ein Verkauf wird zum Bruttobetrag. Gebühren, Etsy Ads und Offsite Ads werden je eigene Umsätze, die du der monatlichen [Sammelrechnung](bank-gebuehren.md#sammelrechnung-der-gebühren) zuordnest.

Steuer, die Etsy für den Käufer abführt (etwa Sales Tax), verrechnet Haben mit dem Verkauf derselben Bestellung am selben Tag, sodass er mit dem Betrag der Rechnung ankommt. Findet Haben keinen solchen Verkauf, bleibt die Steuer als eigener Umsatz „Umsatzsteuer“ mit Hinweis stehen; wie sie zu buchen ist, klärst du mit deiner Steuerberatung.

## Etsy-Zahlungsverlauf über die API

Statt der Monatsabrechnung kann Haben den Zahlungsverlauf von Etsy Payments selbst abrufen: nach Zeitplan und mit **Jetzt abrufen**.

> [!WARNING]
> Abgerufene Umsätze lassen sich nicht löschen. Nimm für einen Zeitraum nur einen Weg; hat ein Monat schon Umsätze aus der CSV, weist Haben beim Abruf darauf hin.

### App bei Etsy anlegen (einmalig)

1. Auf [etsy.com/developers](https://www.etsy.com/developers) eine App anlegen und **Keystring** und **Shared Secret** kopieren.
2. Als **Redirect-URI** `<Adresse von Haben>/api/etsy/callback` eintragen, mit genau der Adresse, unter der du Haben im Browser öffnest.
3. Die App braucht die Rechte `transactions_r` und `shops_r`; Etsy fragt sie bei der Freigabe ab.

### In Haben verbinden

1. Unter **Einstellungen › Bank › Konten hinzufügen › Zahlungsdienstleister hinzufügen** Etsy wählen und mit **Weiter** den Abruf über die API öffnen.
2. In der Karte **Etsy Payments** App-Schlüssel und Geheimnis eintragen, **Abruf ab Monat** wählen.
3. Unter **Automatischer Abruf** stündlich, täglich (Vorgabe), wöchentlich oder monatlich wählen, dann **Speichern**.
4. **Verbinden** wählen und bei Etsy freigeben.

Danach steht in der Karte „Verbunden mit“ und der Name des Shops. Gibt es noch kein Etsy-Konto, legt Haben eines mit dem Namen „Etsy“ an.

Nach dem ersten Abruf schreibt ein Shop immer in dasselbe Konto. Ist es beim neuen Verbinden [ausgeschlossen](bank-konto-entfernen.md#fremdes-konto-ausschließen), nimmst du es zuerst wieder auf; ist es ein [Privatkonto](bank-dienstleister-privat.md), stellst du den Zweck zuerst auf „Zahlungsdienstleister“.

**Trennen** hebt die Verbindung auf und behält den Schlüssel, **Zugang entfernen** löscht beides.

### Status auf der Bankseite

Zwischen zwei Abrufen meldet die Kachel des Kontos [auf der Bankseite](bank-konten.md#probleme-und-status) kein „Veraltet“: Der Stand ist der letzte Abruf ohne Fehler, und die Frist ist der gewählte Rhythmus plus sieben Tage (stündlich und täglich 8, wöchentlich 14, monatlich 38 Tage).

Schlägt der Abruf fehl, steht dort „Fehlgeschlagen“, und **Zur Verbindung** führt zur Karte **Etsy Payments** unter **Einstellungen › Bank**.

### Was im Konto ankommt

- **Verkäufe und Erstattungen** einzeln, mit der Bestellnummer im Zweck.
- **Steuer für den Käufer:** Was Etsy abführt (etwa US Sales Tax), verrechnet Haben wie bei der Monatsabrechnung mit dem Verkauf derselben Bestellung am selben Tag; sein Zweck nennt sie („Sales Tax 2,21 € von Etsy abgeführt“).

    Kommt die Steuer mit einem späteren Abruf, bleibt sie als eigener Umsatz stehen, und der Verkauf passt nicht auf den Cent zur Rechnung.

- **Auszahlungen** als Geldtransit, einzeln.
- **Karteneinzug** (Etsy zieht Geld von deiner Karte ein) und **Ausgleich** (Etsy gleicht ein Minus im Guthaben nach einer Erstattung aus) einzeln.

### Gebühren bündeln

Mit **Gebühren bündeln** entsteht je Monat und Art eine Zeile am Monatsletzten, mit denselben Arten wie die Positionen der Gebührenrechnung von Etsy („USt.-Abrechnung“). Zusammen ergeben sie die Summe der Rechnung und lassen sich ihr mit einem Klick zuordnen.

- **Etsy Plus:** Dazu gehören auch das Abo („Etsy-Abo“) und die Gutschriften dazu („Aktionsrabatt“, auf der Rechnung „Promotional discount“).
- **Ohne USt-IdNr. bei Etsy** berechnet Etsy [Umsatzsteuer auf die Gebühren](https://help.etsy.com/hc/en-us/articles/360040584433-How-VAT-Is-Collected-on-Seller-Fees); Haben bündelt sie als eigene Zeile „Umsatzsteuer auf Gebühren (VAT)“.

**Der 5. des Folgemonats:** Etsy korrigiert Gebühren in den ersten Tagen des Folgemonats noch. Haben bündelt einen Monat deshalb erst ab dem 5.; lade auch die Gebührenrechnung erst dann herunter, dann passt sie zu den Sammelzeilen.

Eine Gebühr, die später noch mit dem Datum eines gebündelten Monats kommt, übernimmt Haben nicht und weist darauf hin.

### Bestellnummer an der Rechnung

Damit der Bankabgleich einen Verkauf seiner Rechnung vorschlägt, muss die Etsy-Bestellnummer an der Rechnung stehen:

- als [Bestellnummer oder eigene Auftragsnummer](rechnungen-angaben.md#referenznummern)
- oder über die REST-API als [externe Referenz](api-rechnungen.md#externe-referenz-eine-rechnung-je-bestellung) (`externalSource` `etsy`, `externalId` die Bestellnummer).

Der Betrag muss genau stimmen; bei Käufern in den USA ist das der Betrag ohne die Sales Tax, die Etsy abführt.

### Unbekannte Art

Eine unbekannte Art kommt einzeln mit Hinweis. Kennt eine spätere Version die Art, bleiben diese Umsätze, wie sie sind: Sie fehlen in den Sammelzeilen, und **Alle offenen Gebühren … zuordnen** nimmt sie nicht mit.

Ordne solche Gebühren zuerst einzeln dem Beleg zu und erst dann die übrigen mit dem Knopf.

Ist eine solche Zeile eine Gutschrift, lässt sie sich der Gebührenrechnung nicht zuordnen, und auch die anderen Gutschriften bleiben offen: Buche alle offenen Gutschriften und die Gebühren, die nach dem Erledigen des Belegs übrig sind, als **Kontoführung und Bankgebühren**, dort heben sie sich auf.

### Grenzen

- **Umsatzsteuer auf Gebühren:** noch nicht an einem echten Verlauf geprüft.
- **Rechnungen:** Der Abruf legt keine Rechnungen an Kunden an.
- **Rechte:** Ob Etsy die Rechte für deine App freigibt, entscheidet Etsy.

## Danach

- [Was jeder Import übernimmt](bank-zahlungsdienstleister.md#was-der-import-übernimmt) (nur Zeilen in Euro)
- [Zahlungen und Gebühren zuordnen](bank-gebuehren.md)
- [Auszahlungen und Saldo](bank-auszahlungen.md)
