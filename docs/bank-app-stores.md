---
title: "Google Play und App Store abrechnen"
description: >-
  Finanzberichte von Google Play und App Store automatisch abrufen, Auszahlungen als Geldtransit buchen und Rechnungsentwürfe mit Reverse Charge erhalten.
---

# Google Play und App Store

Google und Apple verkaufen deine Apps im eigenen Namen (als Kommissionär, § 3 Abs. 11a UStG) und rechnen monatlich mit dir ab: Dein Entgelt ist, was nach Provision und Steuer übrig bleibt.

Haben holt die Finanzberichte dafür selbst ab, legt sie unverändert unter **Archiv** ab (Art „Finanzbericht eines App-Stores“) und übernimmt je Monat diesen Auszahlungsanspruch als Umsatz in das Zahlungsdienstleister-Konto des Stores.

## Einrichten

> [!WARNING]
> Abgerufene Umsätze lassen sich nicht löschen.

### Zugang bei Google und Apple

- **Google Play:** Lege in der Google Cloud ein Servicekonto mit JSON-Schlüssel an. Lade seine E-Mail-Adresse in der Play Console unter Nutzer und Berechtigungen mit „Finanzdaten ansehen“ für alle Apps ein; Rollen am Bucket der Berichte gibt es nicht.
- **App Store:** In App Store Connect unter Benutzer und Zugriff › Integrationen einen **Team-Schlüssel** mit der Rolle Finanzen anlegen (persönliche Schlüssel sehen keine Finanzberichte).

    Trage Issuer ID, Key ID, die Datei `AuthKey_….p8` und die Vendor-Nummer (Zahlungen und Finanzberichte) ein.

### In Haben verbinden

1. Unter **Verbindungen › Konten hinzufügen › Zahlungsdienstleister hinzufügen**, **Google Play** bzw. **App Store** wählen: Die Einrichtung legt das Konto an (oder nimmt ein vorhandenes) und führt zum Abschnitt unter **Einstellungen › Bank**.
2. Unter **Einstellungen › Bank › Stores und Marktplätze › Google Play und App Store** den [Zugang](#zugang-bei-google-und-apple) eintragen; solange er fehlt, führt **Abruf einrichten** am Konto dorthin.

    Haben prüft ihn beim Speichern mit einem Abruf. Die Berichte nimmt Haben nur über den Abruf an, nicht als Datei.

    „Berichte ab Monat“ ist der erste Berichtsmonat, den Haben holt. Wählst du später einen späteren Monat, holt Haben die Monate dazwischen nicht, und die [BWA](bwa-hinweise.md) weist mit „nur bis“ darauf hin.

3. Haben ruft die Berichte etwa täglich ab. Mit **Jetzt abrufen** startest du den Abruf sofort.

Auch ohne neuen Monatsbericht hält ein erfolgreicher Abruf das Konto [auf der Bankseite](bank-konten.md#probleme-und-status) aktuell.

## Was Haben übernimmt

- **Google Play:** den Einnahmenbericht, nicht die geschätzten Verkäufe; je Monat einen Umsatz am Monatsletzten über die Summe aller Zeilen, eine Korrekturdatei als eigenen Umsatz.

    Haben übernimmt nur Berichte in Euro; eine andere Auszahlungswährung stellst du im Zahlungsprofil von Google um. Quellen: [Berichte herunterladen und exportieren](https://support.google.com/googleplay/android-developer/answer/6135870), [Einnahmenbericht auswerten](https://support.google.com/googleplay/android-developer/answer/2482017).

- **App Store:** je Fiskalmonat und Währung einen Umsatz über den Anteil des Entwicklers. Apples Fiskalmonat reicht einige Tage in den Nachbarmonat; Haben führt ihn unter dem Kalendermonat, den er überwiegend abdeckt.

    Fremdwährung rechnet Haben mit dem [Umsatzsteuer-Umrechnungskurs](einrichtung-vorgaben.md#fremdwährung) dieses Monats um (§ 16 Abs. 6 UStG). Fehlt der Kurs noch, kommt die Währung erst, wenn er vorliegt. Quellen: [Download Finance Reports](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-financereports), [Financial report fields](https://developer.apple.com/help/app-store-connect/reference/reporting/financial-report-fields/).

Jeder Monatsumsatz kommt genau einmal ins Konto. Jeder Bericht kommt genau einmal ins Archiv und lässt sich danach weder ändern noch löschen; lässt er sich nicht lesen, bleibt er im Archiv und Haben meldet es beim Abruf.

## Auszahlung auf die Bank

Keiner der Berichte nennt die Zahlung auf dein Bankkonto. Kommt sie an, zeigt Haben beim Eingang auf der Bank **Auszahlung von Google Play** bzw. **App Store** mit den offenen Monatsumsätzen; vorgewählt sind die ältesten, die zum Betrag passen.

Erkannt wird sie an der Gegenpartei, etwa „Google Payment Ireland“ bzw. „Apple Distribution Intl Ltd“, bei Apple auch an einem Verwendungszweck mit „DEVELOPER PROCEEDS,APPLE“.

**Als Auszahlung buchen** legt im Konto des Stores die Auszahlung an und bucht sie dort als Geldtransit, auf dem Geschäftskonto ebenfalls als Geldtransit, auf einem [Privatkonto](bank-privatkonto.md#privates-konto-geschäftsvorfälle-gegen-entnahme-und-einlage) als Privatentnahme. In der GbR wählst du dort den **Gesellschafter**, dem die Entnahme zugerechnet wird.

- **Google:** Enthält eine Auszahlung älteres Guthaben, trage es als [Anfangsbestand](bank-auszahlungen.md#saldo-und-anfangsbestand) im Google-Play-Konto ein. Bei einem Eingang nach dem Stichtag darf die Summe der gewählten Monatsbeträge den Eingang um höchstens den noch verfügbaren Anfangsbestand unterschreiten.
- **Apple** zahlt alle Währungen gesammelt zu eigenen Kursen. Die Abweichung legt Haben als Umsatz „Kursdifferenz“ an und bucht sie als Kursertrag (SKR03 2660, SKR04 4840) bzw. Kursaufwand (SKR03 2150, SKR04 6880).

    Eine Abweichung über 10 % nimmt Haben nicht an; dann fehlt meist ein Monat in der Auswahl, oder es ist einer zu viel. Fehlt für einen gewählten Monat noch ein Umrechnungskurs, trage ihn unter **Einstellungen › Fremdwährung** ein und rufe die Berichte erneut ab.

Jeder Monat lässt sich nur einer Auszahlung zuordnen. Hebst du den Geldtransit auf, bleibt die Auszahlung im Konto des Stores stehen und lässt sich wieder mit dem Eingang verbinden.

## Rechnung an die Store-Gesellschaft

Im Kommissionsmodell erbringst du deine Leistung an den Store, nicht an die Käufer ([EuGH C-101/24 Xyrality](https://curia.europa.eu/juris/liste.jsf?num=C-101/24)). Sitzt die Gesellschaft im EU-Ausland, ist die Leistung dort steuerbar (§ 3a Abs. 2 UStG) und die Gesellschaft schuldet die Steuer: Reverse Charge, Kz 21 und [Zusammenfassende Meldung](umsatzsteuer-zm.md#zusammenfassende-meldung).

Eine Gutschrift stellen Google und Apple dir dafür nicht aus. Haben legt deshalb je Monat (bei Apple je Monat und Währung) einen Rechnungsentwurf an:

1. Unter **Kontakte** die Gesellschaft mit Anschrift und USt-IdNr. anlegen, wie sie in deinem Vertrag bzw. Zahlungsprofil steht. Bei Google ist das in der Regel Google Commerce Ltd, bei Apple für die meisten Länder Apple Distribution International Ltd, beide Irland.

    Der Kontakt braucht die Rolle **Kunde**; hast du ihn nur als Lieferanten angelegt, setze zusätzlich den Haken **Kunde**.

2. Unter **Einstellungen › Bank › Stores und Marktplätze › Google Play und App Store** bei **Store-Gesellschaft für die Rechnungsentwürfe** diesen Kontakt wählen.

    Ab dann legt jeder Abruf für neu übernommene Monate einen Entwurf an; **Rechnungsentwürfe für alle Monate anlegen** holt das für ältere nach.

3. Den Entwurf unter **Rechnungen** prüfen und festschreiben, dann im Konto des Stores dem Monatsumsatz zuordnen.

### Was im Entwurf steht

- **Betrag:** der Auszahlungsanspruch des Monats.
- **Steuer:** 0 % mit Reverse Charge bei einer Gesellschaft im EU-Ausland (auch in Monaco, siehe [Umsatzsteuer](umsatzsteuer-zm.md#zusammenfassende-meldung)), bei einer außerhalb der EU nicht steuerbar (Drittland, Kz 45).
- **Sprache und Zeitraum:** Englisch, mit dem Berichtszeitraum als Leistungszeitraum.
- **Zahlungsziel:** das [Zahlungsziel](rechnungen-zahlung.md#zahlungsziel-vom-kunden) des Kontakts, sonst das aus den Firmendaten, und kein Skonto.
- **Fremdwährung:** der Kurs des Monatsumsatzes, damit Rechnung und Umsatz in Euro übereinstimmen.

Ein gelöschter Entwurf kommt beim Abruf nicht wieder. Ist die Rechnung eines Monats storniert, legt Haben für ihn keinen neuen Entwurf an, auch nicht für alle Monate auf einmal.

Keinen Entwurf gibt es ohne gewählten Kontakt, für einen Monat ohne positiven Betrag und als Kleinunternehmer (das klärst du mit deiner Steuerberatung).

## Grenzen

- **Andere Apple-Gesellschaften:** Apple verkauft in manchen Ländern über andere Gesellschaften als Apple Distribution International; Haben legt alle Entwürfe an den einen gewählten Kontakt an. Prüfe sie vor dem Festschreiben gegen deinen Vertrag.
- **Kz 21** zählt Haben nach dem Rechnungsdatum, nicht nach dem Monat der Leistung ([Umsätze ohne Steuer](umsatzsteuer-ohne-steuer.md#umsätze-ohne-steuer-kz-21-41-43-45-48-und-60)); ein Entwurf vom Abruf Anfang des Folgemonats landet damit einen Monat später.
- **Buchung:** Wie der Monatsumsatz zu buchen ist, klärst du mit deiner Steuerberatung.
