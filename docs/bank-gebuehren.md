---
title: "Zahlungen und Gebühren von PayPal und Stripe buchen"
description: >-
  Kundenzahlungen beim Zahlungsdienstleister brutto zuordnen, Gebühren mitbuchen oder über die monatliche Sammelrechnung mit Vorsteuer und § 13b erfassen.
---

# Zahlungen und Gebühren zuordnen

Zahlungen im Konto eines [Zahlungsdienstleisters](bank-zahlungsdienstleister.md) ordnest du wie auf der Bank den Rechnungen zu, mit dem vollen Bruttobetrag. Der Erlös und bei Ist-Versteuerung die Umsatzsteuer zählen damit am Tag der Zahlung beim Dienstleister, nicht erst bei der Auszahlung.

In der **Übersicht** erscheinen Umsätze eines Dienstleisters, die seit über zwei Wochen offen sind.

## Zuordnen

**Zahlung und Gebühr stehen in der Liste in einer Zeile** (PayPal, Stripe, Shopify Payments, eBay, Amazon), solange beide ganz offen sind. Bei Etsy und auf einem [privat genutzten Konto](bank-dienstleister-privat.md) stehen sie immer einzeln.

- **Ohne Häkchen** (Vorgabe) bleibt die Gebühr offen und erscheint nach dem Zuordnen als eigene Zeile.

    Das Kästchen **Gebühr mitbuchen** ist aus, weil die Gebühren von Stripe und Shopify meist unter § 13b fallen und einen Beleg brauchen; ohne ihn fehlte die Steuer in der Voranmeldung.

- **Mit Häkchen** ordnet **Zuordnen und Gebühr buchen** beides zu: die Zahlung brutto, die Gebühr als Nebenkosten des Geldverkehrs ohne Steuer.

    Das passt bei steuerfreien Gebühren wie denen von PayPal. Für Vorsteuer oder § 13b wählst du unter **Steuer der Gebühr** den gebuchten Beleg der Gebühr.

Bei PayPal bucht Haben die Gebühren auf Wunsch [von selbst](bank-paypal.md#paypal-gebühren-automatisch-buchen). Gebühren, die du nicht mit der Zahlung buchst, buchst du **ohne Rechnung** als Kontoführung und Bankgebühren, oder du ordnest sie der monatlichen [Sammelrechnung](#sammelrechnung-der-gebühren) des Dienstleisters zu.

## Worauf gebucht wird

Gebucht wird statt auf die Bank auf das Verrechnungskonto des Dienstleisters oder, wenn gewählt, auf sein Bank-Sachkonto. Ist alles zugeordnet, steht es auf null, sobald das Guthaben ausgezahlt ist.

## Sammelrechnung der Gebühren

Stellt der Dienstleister die Gebühren monatlich in Rechnung (mit Umsatzsteuer oder als § 13b):

1. Die Rechnung unter [Belege](belege.md) hochladen und buchen. Stehen Gebühren verschiedener Art darauf, etwa Transaktionsgebühren und Werbung, [teilst du den Beleg auf](belege-kategorien.md#mehrere-kategorien-auf-einem-beleg).
2. Im Konto des Dienstleisters eine Gebühr wählen. Passt der Beleg genau, steht er schon als Vorschlag da, sonst wählst du ihn in der Auswahl.

    Steht ein anderer Vorschlag da, öffnet sie **Rechnung oder Beleg wählen** am Pfeil neben dem Hauptknopf.

3. Am Pfeil unter **Rest oder Gebühren buchen** **Alle offenen Gebühren aus … diesem Beleg zuordnen** wählen.

Das ordnet die offenen Gebühren des Monats dem Beleg zu, bis er erledigt ist; Vorsteuer bzw. § 13b laufen einmal über den Beleg. Fehlt die Rechnung noch, bleiben die Gebühren offen.

Gutschriften des Monats gehen nur mit, wenn Gebühren und Gutschriften zusammen genau den offenen Betrag des Belegs ergeben; sonst bleiben sie offen.

## Zahlungen automatisch zuordnen

Unter **⋯ › Name und Zweck …** schaltest du je Konto **Eindeutige Zahlungseingänge automatisch zuordnen** ein. Haben bucht dann nach jedem Abruf oder Import und einmal je Stunde Zahlungen von Kunden, bei denen nichts zu entscheiden ist, brutto wie beim Bestätigen von Hand.

Es gelten die [Bedingungen der Bankkonten](bank-automatik.md#eindeutige-zahlungseingänge-automatisch-zuordnen) mit diesen Abweichungen.

### Bestellnummer

Statt der Rechnungsnummer reicht die ganze [**Bestellnummer**](bank-vorschlaege.md) der Rechnung, wenn sie an keiner anderen festgeschriebenen, nicht stornierten Rechnung steht und nicht deren Nummer ist, auch nicht bei einer bezahlten.

Sie braucht mindestens fünf Buchstaben oder Ziffern, darunter eine Ziffer; `#1042` reicht nicht, und `4500012345` zählt nicht in „4500012345-20“.

### Rechnungsnummer nur aus Ziffern

Eine **Rechnungsnummer nur aus Ziffern** zählt, wenn sie als Rechnung dasteht („Rechnung 1001“, „Invoice #1001“) oder allein in einem Feld des Umsatzes. „Bestellung 1001“, `WC-1001` und `#1001` meinen eine Bestellung.

Mit Trennzeichen wie `2026-001` reicht sie genau so geschrieben auch am Anfang eines Feldes („2026-001 Webdesign“).

### Was du selbst zuordnest

- Die **Gebühr** bucht **Eindeutige Zahlungseingänge automatisch zuordnen** nicht. Du buchst sie [wie beim Zuordnen](#zuordnen), bei PayPal auf Wunsch [von selbst](bank-paypal.md#paypal-gebühren-automatisch-buchen).
- Erstattungen, Rückbuchungen, Auszahlungen und [von Hand eingetragene](bank-von-hand.md) Umsätze ordnest du selbst zu.
- Ebenso die Monatsumsätze von Google Play und App Store und die aus einer Fremdwährung umgerechneten Verkäufe von Amazon.co.uk, .pl und .se.
