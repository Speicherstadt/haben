---
title: "Bankumsatz einer Rechnung oder einem Beleg zuordnen"
description: >-
  Zuordnen Schritt für Schritt, Teilzahlungen, Splitbuchung mit Gebühr eines Zahlungsdienstleisters und Aufteilen auf
  mehrere Posten.
---

# Zuordnen

So verbindest du einen Umsatz mit einer Rechnung, einem Beleg oder einem anderen offenen Posten.

## Schritt für Schritt

1. Umsatz links anklicken. Ohne Auswahl ist der erste offene Umsatz gewählt.
2. Rechts den **Vorschlag** prüfen, oder am Pfeil neben **Zuordnen** mit **Rechnung oder Beleg wählen** einen anderen offenen Posten nehmen, auch eine Voranmeldung.
3. **Betrag** prüfen. Vorbelegt ist der kleinere Wert aus offenem Umsatz und offenem Posten.
4. **Zuordnen** klicken. Ist der Umsatz damit ganz zugeordnet, springt die Auswahl zum nächsten offenen Umsatz.

Tastatur: **Enter** ordnet zu, solange der Fokus nicht in einem Eingabefeld, auf einem Knopf oder Link liegt. **J** springt zum nächsten, **K** zum vorigen Umsatz. Auf der Zeile des gewählten Umsatzes bestätigt **Enter** seinen Vorschlag ([Vorschläge bestätigen](bank-umsatzliste.md#vorschläge-bestätigen)).

Unter **Zugeordnet** führt „Buchung vom …“ zur Buchung im [Journal](buchhaltung-buchungen.md); das Auge **Vorschau** zeigt den Beleg bzw. das PDF der Rechnung.

## Teilzahlungen und mehrere Zuordnungen

Ein Umsatz kann auf mehrere Posten verteilt werden: Betrag verringern, zuordnen, dann für den Rest den nächsten Posten wählen. Rechts steht dann „Noch offen: …“, in der Liste „Teilweise“. Umgekehrt kann eine Rechnung über mehrere Zahlungen bezahlt werden; sie steht bis zum vollen Betrag als „Teilbezahlt“ bzw. „Überfällig“ in der [Rechnungsliste](rechnungen-liste.md#rechnungsliste-und-status).

Mehr als den offenen Teil von Umsatz und Posten ordnet Haben nicht zu. Hat sich der offene Betrag inzwischen geändert, etwa in einem zweiten Tab, lehnt Haben **Zuordnen** und **Buchen** ab und nennt den neuen.

Beim ersten Zahlungseingang auf eine Rechnung merkt sich Haben die IBAN der Gegenseite am Kontakt, wenn dort noch keine Bankverbindung steht. Das gilt nicht bei einer [Zuordnung ohne Klick](bank-automatik.md#eindeutige-zahlungseingänge-automatisch-zuordnen) und nicht bei Kontakten, die auch Lieferant sind: An deren IBAN gehen deine Überweisungen. Spätere Zahlungen bekommen dadurch den Grund „IBAN bekannt vom Kontakt“.

Zahlt ein Kunde später von einer IBAN, die sein Kontakt nicht kennt, steht das unter **Zugeordnet**. Mit **Im Kontakt speichern** nimmst du sie als weitere oder bevorzugte [Bankverbindung](kontakte-bankdaten.md#bankverbindungen) auf; geprüft hast du sie vorher über einen bekannten Weg. Das Angebot fehlt bei einem Sammelkontakt, bei abgetretenen Forderungen, bei Rechnungen verschiedener Kunden und bei der IBAN eines eigenen Kontos.

## Aufteilen (Splitbuchung)

Zahlungsdienstleister behalten ihre Gebühr ein und zahlen weniger als den Rechnungsbetrag aus. Steuerlich gilt trotzdem das Bruttoprinzip: Die Rechnung ist voll bezahlt (voller Erlös, bei Ist-Versteuerung die volle Umsatzsteuer), die Gebühr ist eine Ausgabe. Dafür teilst du den Umsatz auf.

**Rest als Gebühr:** Ist die gewählte Rechnung höher als der offene Umsatz, steht am Pfeil neben **Zuordnen** unter **Rest ausbuchen** der Knopf **Voll zuordnen, Rest … als Gebühr**. Er ordnet die Rechnung mit ihrem vollen offenen Betrag zu und bucht die Differenz als Kontoführung und Bankgebühren (Nebenkosten des Geldverkehrs, 4970 bzw. 6855).

Beispiel: Rechnung über 4.760,00 €, PayPal zahlt 4.700,00 € aus.

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 1200 Bank | 1800 Bank | 4.760,00 | |
| 1400 Forderungen | 1200 Forderungen | | 4.760,00 |
| 4970 Nebenkosten des Geldverkehrs | 6855 Nebenkosten des Geldverkehrs | 60,00 | |
| 1200 Bank | 1800 Bank | | 60,00 |

Auf der Bank bleiben 4.700,00 €, die Rechnung steht auf „Bezahlt“. Bei Ist-Versteuerung kommt die Umbuchung der Umsatzsteuer auf den vollen Rechnungsbetrag dazu (siehe [Buchungen](bank.md#buchungen)).

**Frei aufteilen:** Mit **Aufteilen** verteilst du den offenen Teil eines Umsatzes auf bis zu 20 Teile, jeden mit einem Ziel (Rechnung, gebuchter Beleg oder eine Art aus **Direkt buchen**) und einem Betrag: Eingänge positiv, Gebühren und Ausgänge negativ. Auch ein gebuchter Gebührenbeleg in einer Auszahlung geht; so laufen Vorsteuer bzw. § 13b über den Beleg.

**Aufteilen und buchen** geht, wenn die Teile genau den offenen Betrag ergeben.

Teile einer Aufteilung hebst du nur gemeinsam auf (**Aufteilung aufheben**): Allein ergäbe ein Teil nicht mehr den Umsatz.
